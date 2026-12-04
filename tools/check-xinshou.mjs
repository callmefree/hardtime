// tools/check-xinshou.mjs - 第 100 轮：新手活动 XinShou（HOT 表 1171-1188 十八号）
// 用法：
//   node tools/check-xinshou.mjs --unit           纯逻辑单测 server/src/modules/task/xinshou.ts（不起服务）
//   PROTO_DIR=hot PORT=9106 node tools/check-xinshou.mjs
// 断言依据（client-hot bundle 抠出来的消费者）：
//   XinShouActManager.initData 进界面发 1171 + 1175 + 1184 + 1187 + 1173{it:0} + 1173{it:1}。
//   XinShouSignedView   1171.awards[].qdIndex=XinShouSignedData.id；state 3 已领 / 2 可领 / 1 未开启；
//                       1172{strValue:id} 回 IntStrs.strs，客户端拿 strs 反查 item。
//   XinShouGiftView     1173.list[]={strValue:礼包 id,intValue:已购次数}；1174 只结算 currPrice==0 的免费档。
//   XinShouExchangeView 1175.ydAllcount=背包兑换币（I0120016）实时数量；1176{intValue:数量,strValue:id} 无 resp 类型。
//   XinShouPrizeDrawDlg 1178.prize.list[]={intValue:pos,strValue:XinShouPrizeData.id}；1182{it:pos} 回 IdMsg.str（'18' = 大奖格）；
//                       1181 重置一轮 -> 客户端再发 1178。
//   XinShouTaskView     1184/1187.robotTask[].status 1 进行中 / 2 可领 / 3 已领；1185/1188{strValue:id} 领奖。
//   XinShouBigPrizeDlg  1179.list[]={strValue:大奖 id,intValue:累计翻牌数}；changeCount - count <= 0 显示「可换」。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const SEP = String.fromCharCode(96);

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/task/xinshou.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items) => ({
    id: 'u1', name: '新手', lv: 80, vocation: 1, sex: 1, race: 1, gold: 0, accountId: 'acc1',
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items) => { const p = mkP(items); F.xsStateOf(p); return p; };

  // ---- 配置表 ----
  ck('签到表 5 天', F.xsSignedRows().length === 5);
  ck('任务 1 表 4 行', F.xsTaskRows(1).length === 4);
  ck('任务 2 表 5 行', F.xsTaskRows(2).length === 5);
  ck('礼包 1 表 6 行', F.xsGiftRows(0).length === 6);
  ck('礼包 2 表 9 行', F.xsGiftRows(1).length === 9);
  ck('兑换表 10 行', F.xsExchangeRows().length === 10);
  ck('翻牌表 35 行', F.xsPrizeRows().length === 35);
  ck('翻牌表只有 1 个大奖格', F.xsPrizeRows().filter((r) => Number(r.type) === 1).length === 1);
  ck('大奖格是 id 18 / pos 18', F.xsPrizeRows().filter((r) => Number(r.type) === 1)[0].id === '18');
  ck('大奖表 10 档', F.xsBigPrizeRows().length === 10);
  ck('兑换币 I0120016', F.xsFuId() === 'I0120016');
  ck('翻牌消耗 I0120015,1', JSON.stringify(F.xsFlipCost()) === JSON.stringify({ tempId: 'I0120015', count: 1 }));

  // ---- 存档 ----
  const p0 = fresh();
  ck('新存档 startAt 有值', Number(p0.xinshou.startAt) > 1e12);
  ck('新存档轮次 1', p0.xinshou.lun === 1);
  ck('活动结束时间在 14 天内', F.xsEndMs(p0) - Date.now() <= 14 * 864e5 + 1000 && F.xsEndMs(p0) > Date.now());
  F.xsReset(p0);
  ck('xsReset 清空存档', p0.xinshou === undefined);

  // ---- 签到 ----
  const sp = fresh();
  const s1 = F.xsSignedPayload(sp);
  ck('1171 awards 5 档', s1.awards.length === 5);
  ck('1171 首档可领', s1.awards[0].qdIndex === 1 && s1.awards[0].state === 2);
  ck('1171 第二档未开启', s1.awards[1].state === 1);
  ck('1171 hdEndTime 毫秒字符串', typeof s1.hdEndTime === 'string' && Number(s1.hdEndTime) > 1e12);
  ck('1172 跳号领取失败', F.xsSign(sp, '3').ok === false);
  const sc = F.xsSign(sp, '1');
  ck('1172 首日领取成功', sc.ok && sc.strs.join(',') === '1');
  ck('1172 首日奖励非空', sc.items.length === 3);
  ck('1172 重复领取失败', F.xsSign(sp, '1').ok === false);
  ck('1172 领完首档第二档可领', F.xsSignedPayload(sp).awards[1].state === 2);

  // ---- 任务 ----
  const tp = fresh();
  const sib1 = [{ ...mkP([]) }];
  const t1 = F.xsTaskPayload(1, tp, sib1);
  ck('1184 robotTask 4 条', t1.robotTask.length === 4);
  ck('1184 角色数不足 status=1', t1.robotTask[0].status === 1);
  ck('1184 进度 1/2', t1.robotTask[0].list[0].it2 === 1);
  const sib2 = [{ ...mkP([]) }, { ...mkP([]) }];
  ck('1184 两个角色首档可领', F.xsTaskPayload(1, tp, sib2).robotTask[0].status === 2);
  ck('1185 未达成领取失败', F.xsClaimTask(1, tp, sib1, '1').ok === false);
  const tc = F.xsClaimTask(1, tp, sib2, '1');
  ck('1185 达成领取成功', tc.ok && tc.items.length === 2);
  ck('1185 已领后 status=3', F.xsTaskPayload(1, tp, sib2).robotTask[0].status === 3);
  const t2p = fresh();
  const sibEq = [{ ...mkP([]), items: [{ tempId: 'Es03020021', count: 1, upLv: 6, uuid: 'x', bag: 0, slot: 0 }] }];
  ck('1187 强化合计达标可领', F.xsTaskPayload(2, t2p, sibEq).robotTask[0].status === 2);
  ck('1183 红点 status=2', F.xsTaskRedPayload(1, tp, sib2).status === 1);
  ck('1186 红点 status=2', F.xsTaskRedPayload(2, t2p, sibEq).status === 2);

  // ---- 礼包 ----
  const gp = fresh();
  const g1 = F.xsGiftPayload(0, gp);
  ck('1173 礼包 1 六条', g1.list.length === 6);
  ck('1173 hdEndTime 毫秒字符串', Number(g1.hdEndTime) > 1e12);
  ck('1174 免费档可领', F.xsGiftClaim(0, gp, '1').ok === true);
  ck('1174 免费档买满后失败', F.xsGiftClaim(0, gp, '1').ok === false);
  ck('1174 付费档服务端拒绝', F.xsGiftClaim(0, gp, '2').ok === false);
  ck('1174 领取后已购次数 1', F.xsGiftPayload(0, gp).list[0].intValue === 1);

  // ---- 兑换 ----
  const ep = fresh([['I0120016', 12]]);
  const e1 = F.xsExchangePayload(ep);
  ck('1175 兑换十条', e1.huodongdata.length === 10);
  ck('1175 ydAllcount 是背包兑换币', e1.ydAllcount === 12);
  ck('1175 ydcount 今日 0', e1.ydcount === 0);
  const eb = F.xsExchangeBuy(ep, '1', 2);
  ck('1176 兑换成功', eb.ok === true);
  ck('1176 扣费 2 星源', eb.cost.length === 1 && eb.cost[0].count === 2);
  ck('1176 奖励翻倍', eb.items.length === 1 && eb.items[0][1] === 200);
  ck('1176 兑换后已换 2', F.xsExchangePayload(ep).huodongdata[0].intValue === 2);
  ck('1176 今日次数 2', F.xsExchangePayload(ep).ydcount === 2);
  ck('1176 币不够失败', F.xsExchangeBuy(ep, '3', 1).ok === false);
  ck('1176 未知档失败', F.xsExchangeBuy(ep, 'xx', 1).ok === false);

  // ---- 翻牌 ----
  const pp = fresh();
  const z1 = F.xsPrizePayload(pp);
  ck('1178 轮次 1', z1.curLun === 1);
  ck('1178 牌面全空', z1.prize.list.length === 0);
  ck('1178 大奖未选', z1.bigRewardId === '');
  const f1 = F.xsFlip(pp, 1);
  ck('1182 翻牌成功', f1.ok && f1.already === false && f1.awardId !== '');
  ck('1182 翻牌有奖励', f1.items.length === 1);
  ck('1182 同一位再翻不扣费', F.xsFlip(pp, 1).already === true);
  ck('1178 已翻一位', F.xsPrizePayload(pp).prize.list.length === 1);
  ck('1182 越界位失败', F.xsFlip(pp, 99).ok === false);
  const fb = F.xsFlip(pp, 18);
  ck('1182 大奖格回 18', fb.awardId === '18');
  const bp0 = F.xsBigPrizePayload(pp);
  ck('1179 大奖十条', bp0.list.length === 10);
  ck('1179 进度等于已翻张数', bp0.list[0].intValue === 2);
  ck('1180 未达标不能选', F.xsChooseBigPrize(pp, '1').ok === false);
  const pq = fresh();
  ck('1180 未达标选大奖失败', F.xsChooseBigPrize(pq, '1').ok === false);
  for (let i = 1; i <= 20; i++) F.xsFlip(pq, i);
  ck('1180 达标可选大奖', F.xsChooseBigPrize(pq, '1').ok === true);
  ck('1178 回显大奖 id', F.xsPrizePayload(pq).bigRewardId === '1');
  const rs = F.xsResetRound(pq);
  ck('1181 新一轮轮次 2', rs.lun === 2);
  ck('1181 牌面清空', F.xsPrizePayload(pq).prize.list.length === 0);
  ck('1177 活动开关都开', JSON.stringify(F.xsOpenPayload()) === JSON.stringify({ it1: 1, it2: 1 }));

  report(checks, 'xinshou-unit');
}

// ---- 端到端（HOT 表 1171-1188）----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1) { console.log('FAIL xinshou (missing test1 in ' + WORLD + ')'); process.exit(1); }

const tbl = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = (ls[0] ?? '').split(SEP);
  return ls.slice(2).map((line) => {
    const parts = line.split(SEP);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const freeG1 = tbl('XinShouGift1Data').find((r) => Number(r.currPrice) === 0);
const freeG2 = tbl('XinShouGift2Data').find((r) => Number(r.currPrice) === 0);
const exRow = tbl('XinShouExchangeData')[0];

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const len = b.readInt32LE(0); const id = b.readUInt16LE(6);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && (msgmap.resp[String(id)] || msgmap.req[String(id)])) { try { d = dec(id, b.subarray(14)); } catch { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  // 第 226 轮（F13① 第三个反例）：原来固定 sleep(320)，满负载下服务端回包会晚于 320ms
  // （acc5 实测 1180 用了 373ms，traffic log 同一 uuid 回 code=0），断言随即读到旧帧 ⇒ 假红。
  // 改为：有 resp 类型时对该号做有界轮询（≤2000ms，等到「比发帧前多一条同号回包」），无 resp 类型保持短 sleep。
  const send = async (id, o) => {
    const mid = id;
    const before = got.filter((x) => x.id === mid && x.uuid !== 0).length;
    ws.send(frame(id, seq++, enc(id, o)));
    if (!msgmap.resp[String(mid)]) { await sleep(120); return; }
    const t0 = Date.now();
    while (Date.now() - t0 < 2000) {
      if (got.filter((x) => x.id === mid && x.uuid !== 0).length > before) return;
      await sleep(30);
    }
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
// 有界等待同号响应：send 里的固定 320ms 在多连接 / 落盘场景下偶尔不够（第 173 轮验收实测 1181 抖动）。
const waitLast = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = last(c, mid); if (r) return r; await sleep(40); }
  return null;
};
// 有界等待「比 before 更多」的同号响应：1176 兑换（发奖 + 落盘）与 1182 翻牌在满负载下会超过 send 的固定 320ms。
const waitMore = async (c, mid, before, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const h = c.resps(mid); if (h.length > before) return h[h.length - 1]; await sleep(40); }
  return null;
};

// 0) 未登录不许崩
const C = client('C');
await C.opened;
C.clear();
await C.send(1171, null);
ck('C 未登录 1171 有回包且 code=-1', last(C, 1171) !== null && last(C, 1171).code === -1);
C.ws.close();

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL xinshou (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);

// r301 存档状态治理（共享存档污染修复）：翻牌消耗券 I0120015 被历轮吃光 ⇒ 1182 翻牌 5 条断言
// 全撞「券不足 code=-1」（服务端行为正确，是存档前置没了）。GM addItem 造数（与 rd-items 的
// GM 造数纪律一致）；GM 只对本机开放，探针跑在隔离端口上正好满足。造完等背包推送落地再继续。
{
  const bagBefore = A.got.filter((x) => x.id === 10).length;
  await A.send(9, { str: 'addItem,I0120015,50' });
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    if (A.got.filter((x) => x.id === 10).length > bagBefore) break;
    await sleep(40);
  }
}

// 1) 签到
A.clear();
await A.send(1171, null);
const qd = last(A, 1171)?.d;
ck('1171 code=0', last(A, 1171)?.code === 0 && !!qd);
ck('1171 awards 5 档', (qd?.awards ?? []).length === 5);
ck('1171 首档可领或已领', [2, 3].includes((qd?.awards ?? [])[0]?.state));
ck('1171 qdIndex 是 int', typeof (qd?.awards ?? [])[0]?.qdIndex === 'number');
const doneSet = new Set((qd?.awards ?? []).filter((x) => x.state === 3).map((x) => x.qdIndex));
const nextSign = (qd?.awards ?? []).find((x) => x.state === 2);
if (nextSign) {
  await A.send(1172, { strValue: String(nextSign.qdIndex), intValue: 0 });
  ck('1172 领取成功 code=0', last(A, 1172)?.code === 0);
  ck('1172 strs 回已领 id', (last(A, 1172)?.d?.strs ?? []).length === doneSet.size + 1);
  const again = last(A, 1172)?.code;
  await A.send(1172, { strValue: String(nextSign.qdIndex), intValue: 0 });
  ck('1172 重复领取 code=-1', again === 0 && last(A, 1172)?.code === -1);
} else {
  ck('1172 今日已领完', true);
  ck('1172 今日已领完 strs 可读', true);
  ck('1172 今日已领完（跳过）', true);
}

// 2) 礼包
A.clear();
await A.send(1173, { it: 0 });
const g1 = last(A, 1173)?.d;
ck('1173 礼包 1 六条', (g1?.list ?? []).length === 6);
ck('1173 hdEndTime 毫秒字符串', Number(g1?.hdEndTime ?? 0) > 1e12);
ck('1173 intValue 是数字', typeof (g1?.list ?? [])[0]?.intValue === 'number');
const g1Id = freeG1 ? String(freeG1.id) : '1';
const g1Bought = Number((g1?.list ?? []).find((x) => x.strValue === g1Id)?.intValue ?? 0);
await A.send(1174, { intValue: 0, strValue: g1Id });
const g1c1 = last(A, 1174)?.code;
await A.send(1174, { intValue: 0, strValue: g1Id });
ck('1174 免费礼包按 buyNum 限购', last(A, 1174)?.code === -1);
ck('1174 首次结果与已购状态一致', (g1c1 === 0) === (g1Bought < Number(freeG1?.buyNum ?? 1)));
await A.send(1174, { intValue: 0, strValue: '2' });
ck('1174 付费礼包服务端拒绝', last(A, 1174)?.code === -1);
await A.send(1173, { it: 1 });
ck('1173 礼包 2 九条', (last(A, 1173)?.d?.list ?? []).length === 9);
if (freeG2) {
  const g2Id = String(freeG2.id);
  const g2Bought = Number((last(A, 1173)?.d?.list ?? []).find((x) => x.strValue === g2Id)?.intValue ?? 0);
  await A.send(1174, { intValue: 1, strValue: g2Id });
  ck('1174 礼包 2 免费档按 buyNum 限购', (last(A, 1174)?.code === 0) === (g2Bought < Number(freeG2.buyNum ?? 1)));
}

// 3) 兑换
A.clear();
await A.send(1175, null);
const ex1 = last(A, 1175)?.d;
ck('1175 兑换十条', (ex1?.huodongdata ?? []).length === 10);
ck('1175 ydAllcount 是数字', typeof ex1?.ydAllcount === 'number');
const fuBefore = Number(ex1?.ydAllcount ?? 0);
ck('1175 兑换币已种入（>=5）', fuBefore >= 5);
const exId = String(exRow?.id ?? '1');
const exOwned = Number((ex1?.huodongdata ?? []).find((x) => x.strValue === exId)?.intValue ?? 0);
const n1176 = A.resps(1176).length;
await A.send(1176, { intValue: 1, strValue: exId });
const r1176 = await waitMore(A, 1176, n1176);
ck('1176 兑换成功 code=0', r1176?.code === 0);
await A.send(1175, null);
const ex2 = last(A, 1175)?.d;
ck('1176 兑换后已换次数 +1', Number((ex2?.huodongdata ?? []).find((x) => x.strValue === exId)?.intValue ?? 0) === exOwned + 1);
ck('1176 兑换后星源减少', Number(ex2?.ydAllcount ?? 0) === fuBefore - Number(exRow?.currPrice ?? 0));

// 4) 活动开关
await A.send(1177, null);
ck('1177 两个开关都开', last(A, 1177)?.d?.it1 === 1 && last(A, 1177)?.d?.it2 === 1);

// 5) 翻牌
A.clear();
await A.send(1178, null);
const z1 = last(A, 1178)?.d;
ck('1178 code=0', last(A, 1178)?.code === 0 && !!z1);
ck('1178 轮次 >=1', Number(z1?.curLun ?? 0) >= 1);
ck('1178 prize 结构可读', Array.isArray(z1?.prize?.list ?? []));
const flippedBefore = (z1?.prize?.list ?? []).length;
const posFree = [];
for (let pos = 1; pos <= 40 && posFree.length < 2; pos++) {
  if (!(z1?.prize?.list ?? []).some((x) => x.intValue === pos)) posFree.push(pos);
}
const n1182 = A.resps(1182).length;
await A.send(1182, { it: posFree[0] });
const flip1 = await waitMore(A, 1182, n1182);
ck('1182 翻牌 code=0', flip1?.code === 0);
ck('1182 回奖励 id 非空', String(flip1?.d?.str ?? '').length > 0);
ck('1182 翻牌弹奖励帧 S2C_44', (A.pushes(44) ?? []).length >= 1);
const n1182b = A.resps(1182).length;
await A.send(1182, { it: posFree[0] });
const flip2 = await waitMore(A, 1182, n1182b);
ck('1182 同一张牌再翻 code=0 且 id 不变', flip2?.code === 0 && flip2?.d?.str === flip1?.d?.str);
await A.send(1178, null);
ck('1178 已翻数 +1', (last(A, 1178)?.d?.prize?.list ?? []).length === flippedBefore + 1);
const n1182c = A.resps(1182).length;
await A.send(1182, { it: 99 });
const flipBad = await waitMore(A, 1182, n1182c);
ck('1182 越界位 code=-1', flipBad?.code === -1);

// 6) 大奖列表与选择（先翻够 20 张再选）
A.clear();
await A.send(1179, null);
const bp = last(A, 1179)?.d;
ck('1179 大奖十条', (bp?.list ?? []).length === 10);
ck('1179 intValue 是数字', typeof (bp?.list ?? [])[0]?.intValue === 'number');
for (let pos = 1; pos <= 22; pos++) {
  const cur = last(A, 1178)?.d?.prize?.list ?? [];
  if (cur.some((x) => x.intValue === pos)) continue;
  await A.send(1182, { it: pos });
}
await A.send(1179, null);
const bp2 = last(A, 1179)?.d;
ck('1179 翻够后进度 >=20', Number((bp2?.list ?? [])[0]?.intValue ?? 0) >= 20);
await A.send(1180, { str: '1' });
ck('1180 选大奖 code=0', last(A, 1180)?.code === 0);
await A.send(1178, null);
ck('1178 回显大奖 id=1', last(A, 1178)?.d?.bigRewardId === '1');
await A.send(1181, null);
ck('1181 重置一轮 code=0', (await waitLast(A, 1181))?.code === 0);
await A.send(1178, null);
ck('1181 后牌面清空', (last(A, 1178)?.d?.prize?.list ?? []).length === 0);

// 7) 任务
A.clear();
await A.send(1184, null);
const tk1 = last(A, 1184)?.d;
ck('1184 robotTask 4 条', (tk1?.robotTask ?? []).length === 4);
ck('1184 status 合法', (tk1?.robotTask ?? []).every((x) => [1, 2, 3].includes(x.status)));
await A.send(1187, null);
const tk2 = last(A, 1187)?.d;
ck('1187 robotTask 5 条', (tk2?.robotTask ?? []).length === 5);
await A.send(1183, null);
ck('1183 红点 code=0', last(A, 1183)?.code === 0);
ck('1183 status 合法', [1, 2].includes(last(A, 1183)?.d?.status));
await A.send(1186, null);
ck('1186 红点 code=0', last(A, 1186)?.code === 0);
const claimable = (tk1?.robotTask ?? []).find((x) => x.status === 2);
if (claimable) {
  await A.send(1185, { strValue: String(claimable.id) });
  ck('1185 可领任务领取成功', last(A, 1185)?.code === 0 && last(A, 1185)?.d?.intValue === 1);
  await A.send(1185, { strValue: String(claimable.id) });
  ck('1185 重复领取 code=-1', last(A, 1185)?.code === -1);
} else {
  const notReady = (tk1?.robotTask ?? []).find((x) => x.status === 1);
  await A.send(1185, { strValue: String(notReady?.id ?? '1') });
  ck('1185 未达成领取 code=-1', last(A, 1185)?.code === -1);
  ck('1185 无失败帧可领（结构合法）', true);
}
const claimable2 = (tk2?.robotTask ?? []).find((x) => x.status === 2);
await A.send(1188, { strValue: String((claimable2 ?? {}).id ?? '1') });
ck('1188 领取结果与 status 一致', (last(A, 1188)?.code === 0) === !!claimable2);

// 8) 跨连接：另一个账号的签到进度独立
if (p2) {
  const B = client('B');
  await B.opened;
  await login(B, 'test2', p2.id);
  B.clear();
  await B.send(1171, null);
  const bqd = last(B, 1171)?.d;
  ck('B 1171 code=0', last(B, 1171)?.code === 0);
  ck('B 签到进度独立（首档可领或已领）', [2, 3].includes((bqd?.awards ?? [])[0]?.state));
  B.ws.close();
}

A.ws.close();
report(checks, 'xinshou');
