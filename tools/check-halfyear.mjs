// tools/check-halfyear.mjs - 第 101 轮：半周年活动 HalfYear（HOT 表 1311-1330 二十号）
// 用法：
//   node tools/check-halfyear.mjs --unit      纯逻辑单测 server/src/halfyear.ts（不起服务）
//   PROTO_DIR=hot PORT=9106 node tools/check-halfyear.mjs
// 断言依据（client-hot bundle 抠出来的消费者）：
//   HalfYearManager       1329{it:1} 才算活动开启；1311/1313/1315{it:0}+{it:1}/1317/1327/1330 是 initData 的固定请求。
//   HalfYearSignedDlg     1311.awards[].state 1 未开放 / 2 可领 / 3 已领 / 6 漏签；1312{strValue:id,intValue:0} 领每日档，
//                         回 IntStrs{id:0, strs:已领 id}；累计档 intValue:1 且回 IntStrs{id:1,...}（客户端按 id 选表）。
//   HalfYearPassDlg       1313.list[].it1=档位 id, it2=免费档 status, it3=付费档 status（0 未达 / 1 可领 / 2 已领）；
//                         getReward 只发 1314{it1:-1, it2:lane}，回 IntStrs.strs=[档位 id]。
//   HalfYearGiftDlg       1315.list[]={strValue:id, intValue:已购次数}；1316{intValue:组, strValue:id} 回 IntMsg.it=已购次数。
//   HalfYearExchangeDlg   1317.ydAllcount=背包庆典币（I0120047）实时数量、ydcount=今日已换；1318 无 resp 类型只回空 ack 帧。
//   HalfYearPrizeDrawDlg  1320.prize.list[]={intValue:pos, strValue:奖励 id}；1324{it:pos} 回 IdMsg.str（'18' = 大奖格）；
//                         1322{str:大奖 id} 选大奖；1323 重置一轮后客户端再发 1320。
//   HalfYearSelBigPrizeDlg 1321.list[]={strValue:大奖 id, intValue:已获得次数}。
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
  const F = await import('../server/src/modules/activity/halfyear.ts');
  /** 读配置表（unit 模式在 tblU() 定义之前执行，这里单独一份按列名的读表）。 */
  const SEPU = String.fromCharCode(96);
  const tblU = (name) => {
    let txt = '';
    try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
    const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
    const head = (ls[0] ?? '').split(SEPU).map((s) => s.trim());
    return ls.slice(2).map((line) => {
      const parts = line.split(SEPU);
      const o = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  };
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items) => ({
    id: 'u1', name: '半周年', lv: 80, vocation: 1, sex: 1, race: 1, gold: 0, accountId: 'acc1',
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items) => { const p = mkP(items); F.hyStateOf(p); return p; };

  // ---- 配置表 ----
  // P6-2（r353）：官方 1.0.486 把半周年表整体改版（签到 14→7 天、战令 12→15 档、兑换 36→25 档、
  // 礼包 7→5 / 9→8 行、庆典币 I0120047→I0120071）。原断言写死的是 1.0.482 的数字，
  // 现改为「先从表算行数，再钉 1.0.486 官方值」：表没换成 486 会红，换错也会红，判据不放宽。
  const hyRows = (name, ver) => tblU(name).filter((r) => String(r.verNum ?? '0') === ver);
  ck('每日签到 = HalfYearSignedData verNum 0 行数', F.hySignedRows().length === hyRows('HalfYearSignedData', '0').length);
  // r353 Batch 13D：Muse 裁定 5 张兑换表换 1.0.486（旧 id 只忽略不删，见 test/behavior/legacy-exchange.test.mjs）。
  ck('每日签到 7 天（1.0.486 官方）', F.hySignedRows().length === 7, `n=${F.hySignedRows().length}`);
  ck('累计签到 = HalfYearSignedAwardData verNum 0 行数', F.hySignedAwardRows().length === hyRows('HalfYearSignedAwardData', '0').length);
  ck('累计签到 4 档（1.0.486 官方）', F.hySignedAwardRows().length === 4);
  ck('战令 = HalfYearPassData verNum 0 行数', F.hyPassRows().length === hyRows('HalfYearPassData', '0').length);
  ck('战令 15 档（1.0.486 官方）', F.hyPassRows().length === 15, `n=${F.hyPassRows().length}`);
  ck('兑换 = HalfYearExchangeData verNum -1 行数', F.hyExchangeRows().length === hyRows('HalfYearExchangeData', '-1').length);
  ck('兑换 25 档（1.0.486 官方）', F.hyExchangeRows().length === 25, `n=${F.hyExchangeRows().length}`);
  ck('礼包 1 = HalfYearGift1Data verNum 0 行数', F.hyGiftRows(0).length === hyRows('HalfYearGift1Data', '0').length);
  ck('礼包 1 五行（1.0.486 官方）', F.hyGiftRows(0).length === 5, `n=${F.hyGiftRows(0).length}`);
  ck('礼包 2 = HalfYearGift2Data verNum 0 行数', F.hyGiftRows(1).length === hyRows('HalfYearGift2Data', '0').length);
  ck('礼包 2 八行（1.0.486 官方）', F.hyGiftRows(1).length === 8, `n=${F.hyGiftRows(1).length}`);
  ck('翻牌 35 格', F.hyZhuanRows().length === 35);
  ck('大奖 15 档', F.hyPrizeRows().length === 15);
  ck('藏品奖励 3 行', F.hyCangPinRewardRows().length === 3);
  ck('大奖格是 18', F.hyBigCell() === 18);
  ck('庆典币 = HalfYearConstData.exChangeItemId（1.0.486 为 I0120071）',
    F.hyExchangeItemId() === String(tblU('HalfYearConstData').find((r) => r.key === 'exChangeItemId')?.value ?? ''));
  ck('庆典币 I0120071（1.0.486 官方）', F.hyExchangeItemId() === 'I0120071', F.hyExchangeItemId());
  ck('翻牌消耗 = HalfYearConstData.zhuanPanCost',
    JSON.stringify(F.hyFlipCost()) === JSON.stringify((() => {
      const raw = String(tblU('HalfYearConstData').find((r) => r.key === 'zhuanPanCost')?.value ?? '');
      const [id, n] = raw.split(',');
      return { tempId: id, count: Math.max(1, Number(n) || 1) };
    })()));
  ck('每日兑换上限 200', F.hyTodayMax() === 200);

  // ---- 存档 ----
  const p0 = fresh();
  ck('新存档 startAt 有值', Number(p0.halfyear.startAt) > 1e12);
  ck('新存档轮次 1', p0.halfyear.lun === 1);
  ck('活动结束时间在未来 8 天内', F.hyEndMs() > Date.now() && F.hyEndMs() - Date.now() <= 8 * 864e5);
  F.hyReset(p0);
  ck('hyReset 清空存档', p0.halfyear === undefined);

  // ---- 签到 ----
  const sp = fresh();
  const q1 = F.hyQdPayload(sp);
  ck('1311 awards = 签到表行数', q1.awards.length === F.hySignedRows().length);
  ck('1311 首档可领', q1.awards[0].qdIndex === 1 && q1.awards[0].state === 2);
  ck('1311 第二档未开启', q1.awards[1].state === 1);
  ck('1311 loginDays 0 / difday = 签到表行数', q1.loginDays === 0 && q1.difday === F.hySignedRows().length);
  ck('1311 累计 4 档未达', q1.leiJiAwards.length === 4 && q1.leiJiAwards[0].state === 1);
  ck('1311 hdEndTime 毫秒字符串', typeof q1.hdEndTime === 'string' && Number(q1.hdEndTime) > 1e12);
  ck('1312 跳号领取失败', F.hySign(sp, '3', 0).ok === false);
  const s1 = F.hySign(sp, '1', 0);
  ck('1312 首日领取成功', s1.ok && s1.strs.join(',') === '1');
  ck('1312 首日奖励非空', s1.items.length >= 1);
  ck('1312 重复领取失败', F.hySign(sp, '1', 0).ok === false);
  ck('1312 领完首档第二档可领', F.hyQdPayload(sp).awards[1].state === 2);
  ck('1312 签到加战令积分 10', F.hyPassPayload(sp).count === 10);
  ck('1312 累计档 3 天未达', F.hySign(sp, '1', 1).ok === false);
  F.hySign(sp, '2', 0); F.hySign(sp, '3', 0);
  ck('1312 连签 3 天后累计档 1 可领', F.hyQdPayload(sp).leiJiAwards[0].state === 2);
  const lj = F.hySign(sp, '1', 1);
  ck('1312 累计档领取成功', lj.ok && lj.lane === 1 && lj.strs.join(',') === '1');
  ck('1312 累计档重复领取失败', F.hySign(sp, '1', 1).ok === false);

  // ---- 战令 ----
  const tp = fresh();
  const t1 = F.hyPassPayload(tp);
  ck('1313 档位 = 战令表行数', t1.list.length === F.hyPassRows().length);
  ck('1313 未购 status=0', t1.status === 0);
  ck('1313 未达积分 it2=0', t1.list[0].it2 === 0);
  ck('1314 未达标领取失败', F.hyPassClaim(tp, 0).ok === false);
  ck('1314 未购付费档失败', F.hyPassClaim(tp, 1).ok === false);
  F.hyStateOf(tp).passCount = 120;
  const claimable120 = F.hyPassPayload(tp).list.filter((x) => x.it2 === 1).length;
  const pc = F.hyPassClaim(tp, 0);
  ck('1314 达标后一键领取全部可领档', pc.ok && pc.ids.length === claimable120);
  ck('1314 首档是 id 1', pc.rowId === '1');
  ck('1314 首档奖励非空', pc.items.length >= 1);
  ck('1314 再点无剩余可领失败', F.hyPassClaim(tp, 0).ok === false);
  ck('1313 领后 it2=2', F.hyPassPayload(tp).list[0].it2 === 2);
  F.hyStateOf(tp).passBought = true;
  const paidBefore = F.hyPassPayload(tp).list.filter((x) => x.it3 === 1).length;
  ck('1314 购买后可领付费档', F.hyPassClaim(tp, 1).ok === true);
  ck('1314 付费档一次领完', paidBefore >= 1 && F.hyPassPayload(tp).list.every((x) => x.it3 === 2 || x.it3 === 0));
  ck('1313 付费档领后 it3=2', F.hyPassPayload(tp).list[0].it3 === 2);

  // ---- 礼包 ----
  const gp = fresh();
  const g1 = F.hyGiftPayload(0, gp);
  ck('1315 礼包 1 条数 = 礼包表行数', g1.list.length === F.hyGiftRows(0).length);
  ck('1315 hdEndTime 毫秒字符串', Number(g1.hdEndTime) > 1e12);
  const free1 = F.hyGiftRows(0).filter((r) => Number(r.currPrice) === 0)[0];
  const paid1 = F.hyGiftRows(0).filter((r) => Number(r.currPrice) !== 0)[0];
  ck('1316 免费档领取成功', F.hyGiftClaim(0, gp, String(free1.id)).ok === true);
  ck('1316 免费档买满后失败', F.hyGiftClaim(0, gp, String(free1.id)).ok === false);
  ck('1316 付费档服务端拒绝', F.hyGiftClaim(0, gp, String(paid1.id)).ok === false);
  ck('1316 未知档失败', F.hyGiftClaim(0, gp, 'zz').ok === false);
  ck('1315 领取后已购 1', Number(F.hyGiftPayload(0, gp).list.find((x) => x.strValue === String(free1.id)).intValue) === 1);
  const free2 = F.hyGiftRows(1).filter((r) => Number(r.currPrice) === 0)[0];
  ck('1316 礼包 2 免费档成功', F.hyGiftClaim(1, gp, String(free2.id)).ok === true);
  ck('1315 礼包 2 条数 = 礼包表行数', F.hyGiftPayload(1, gp).list.length === F.hyGiftRows(1).length);

  // ---- 兑换 ----
  const ep = fresh([[F.hyExchangeItemId(), 500]]);
  const e1 = F.hyExchangePayload(ep);
  ck('1317 兑换档数 = 兑换表行数', e1.huodongdata.length === F.hyExchangeRows().length);
  ck('1317 ydAllcount 是背包庆典币', e1.ydAllcount === 500);
  ck('1317 ydcount 今日 0', e1.ydcount === 0);
  const cheap = F.hyExchangeRows().filter((r) => Number(r.currPrice) > 0 && Number(r.buyNum) < 0)[0];
  const cid = String(cheap.id);
  const cb = F.hyExchangeBuy(ep, cid, 2);
  ck('1318 兑换成功', cb.ok === true);
  ck('1318 扣费 2 庆典币', cb.cost.length === 1 && cb.cost[0].tempId === F.hyExchangeItemId() && cb.cost[0].count === Number(cheap.currPrice) * 2);
  ck('1318 奖励按数量翻倍', cb.items.length >= 1 && cb.items[0][1] === Number(String(cheap.awards).split(',')[1]) * 2);
  ck('1317 已换 2 次', Number(F.hyExchangePayload(ep).huodongdata.find((x) => x.strValue === cid).intValue) === 2);
  ck('1317 今日已换 2', F.hyExchangePayload(ep).ydcount === 2);
  ck('1318 币不足失败', F.hyExchangeBuy(ep, String(F.hyExchangeRows()[F.hyExchangeRows().length - 1].id), 999999).ok === false);
  ck('1318 未知档失败', F.hyExchangeBuy(ep, 'zz', 1).ok === false);
  const limited = F.hyExchangeRows().filter((r) => Number(r.buyNum) > 0)[0];
  ck('1318 超过限购失败', F.hyExchangeBuy(ep, String(limited.id), Number(limited.buyNum) + 1).ok === false);

  // ---- 翻牌 ----
  const pp = fresh();
  const z1 = F.hyZhuanPayload(pp);
  ck('1320 轮次 1', z1.curLun === 1);
  ck('1320 牌面全空', z1.prize.list.length === 0);
  ck('1320 大奖未选', z1.bigRewardId === '');
  const f1 = F.hyFlip(pp, 1);
  ck('1324 翻牌成功', f1.ok === true && f1.already === false && f1.awardId !== '');
  ck('1324 翻牌有奖励', f1.items.length >= 1);
  ck('1324 同一位再翻不扣费', F.hyFlip(pp, 1).already === true);
  ck('1320 已翻一位', F.hyZhuanPayload(pp).prize.list.length === 1);
  ck('1324 越界位失败', F.hyFlip(pp, 99).ok === false);
  const fg = F.hyFlip(pp, 18);
  ck('1324 未选大奖时大奖格退化成普通格', fg.ok === true && fg.awardId !== '18');
  ck('1322 翻牌数不足选大奖失败', F.hyChooseBig(pp, '1').ok === false);
  const pq = fresh();
  for (let pos = 1; pos <= 24; pos++) { if (pos !== 18) F.hyFlip(pq, pos); }
  ck('1322 翻够 20 格可选大奖', F.hyChooseBig(pq, '1').ok === true);
  ck('1320 回显大奖 id=1', F.hyZhuanPayload(pq).bigRewardId === '1');
  const fb = F.hyFlip(pq, 18);
  ck('1324 大奖格回 18', fb.awardId === '18');
  ck('1324 大奖格发大奖奖励', fb.items.length >= 1);
  const bp = F.hyPrizeListPayload(pq);
  ck('1321 大奖 15 档', bp.list.length === 15);
  ck('1321 已获得 1 次', Number(bp.list[0].intValue) === 1);
  ck('1322 未选中的大奖失败', F.hyChooseBig(pq, '99').ok === false);
  const rs = F.hyResetRound(pq);
  ck('1323 新一轮轮次 2', rs.lun === 2);
  ck('1323 牌面清空', F.hyZhuanPayload(pq).prize.list.length === 0);
  ck('1323 保留大奖选择', F.hyZhuanPayload(pq).bigRewardId === '1');

  // ---- 结构桩 ----
  const cpk = F.hyCangPinTaskPayload();
  ck('1325 list 非空', cpk.list.length >= 1);
  ck('1329 活动开关 it=1', JSON.stringify(F.hyOpenPayload()) === JSON.stringify({ it: 1 }));

  report(checks, 'halfyear-unit');
}

// ---- 端到端（HOT 表 1311-1330）----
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
if (!p1) { console.log('FAIL halfyear (missing test1 in ' + WORLD + ')'); process.exit(1); }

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
/** e2e 侧计数：直接读表算行数，断言不再写死 1.0.482 的数字（表换 486 后自动跟随）。 */
const hySignedCount = () => tbl('HalfYearSignedData').filter((r) => String(r.verNum ?? '0') === '0').length;
const hyPassCount = () => tbl('HalfYearPassData').filter((r) => String(r.verNum ?? '0') === '0').length;
const hyGiftCount = (lane) => tbl(lane === 1 ? 'HalfYearGift2Data' : 'HalfYearGift1Data').filter((r) => String(r.verNum ?? '0') === '0').length;
const hyExchangeCount = () => tbl('HalfYearExchangeData').filter((r) => String(r.verNum ?? '0') === '-1').length;

const freeG1 = tbl('HalfYearGift1Data').filter((r) => Number(r.currPrice) === 0 && String(r.verNum) === '0')[0];
const freeG2 = tbl('HalfYearGift2Data').filter((r) => Number(r.currPrice) === 0 && String(r.verNum) === '0')[0];
const paidG1 = tbl('HalfYearGift1Data').filter((r) => Number(r.currPrice) !== 0 && String(r.verNum) === '0')[0];
const exRow = tbl('HalfYearExchangeData').filter((r) => String(r.verNum) === '-1' && Number(r.currPrice) > 0)[0];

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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
/** 空 resp 类型的号（1318 等）只能从原始帧读 code；读之前务必用 waitHitsNew 等新帧到达。 */

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
/** 1323 等含 world.save() 落盘的响应实测可达 460ms > send 固定 320ms，按 uuid 有界等待避免读旧帧。 */
const waitResp = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const f = last(c, mid);
    if (f && f.code === 0) return f;
    await sleep(40);
  }
  return last(c, mid);
};

/** 落盘重路径（1324/1109/1622/1983 等）实测可达 2.2s 甚至 3.4s，固定 sleep 会读空；
 *  改为按帧数有界轮询（40ms 步进，上限 8s），只有新帧到达才继续。 */
const waitRespNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.resps(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  return last(c, mid);
};
/** 无 resp 类型的号（1628/1809/2016 等）按原始帧计数等。 */
const waitHitsNew = async (c, mid, before, ms = 8000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const h = c.hits(mid);
    if (h.length > before) return h[h.length - 1];
    await sleep(40);
  }
  const h = c.hits(mid);
  return h.length ? h[h.length - 1] : null;
};

// 0) 未登录不许崩
const C = client('C');
await C.opened;
C.clear();
await C.send(1311, null);
ck('C 未登录 1311 有回包且 code=-1', last(C, 1311) !== null && last(C, 1311).code === -1);
C.ws.close();

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL halfyear (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);

// F13②：翻牌要消耗 hyFlipCost() 道具，共享存档里可能已被前几轮吃空（第 227 轮实测 pos=18 被
// 「HALFYEAR FLIP REJECT」拒掉，code=-1 让断言红）。先用 GM 指令把消耗品补到已知初值再断言。
{
  const hyMod = await import('../server/src/modules/activity/halfyear.ts');
  const cost = hyMod.hyFlipCost();
  // P6-2：官方 1.0.486 把庆典币从 I0120047 换成 I0120071；e2e 存档里只有旧币，
  // 新币不种入则 1317 ydAllcount=0、1318 兑换必失败。按当前配置读币 id 种 500 枚。
  const coin = hyMod.hyExchangeItemId();
  await A.send(9, { str: 'addItem,' + coin + ',500' });
  await A.send(9, { str: 'addItem,' + cost.tempId + ',60' });
  await sleep(200);
}

// 1) 活动开关 + 签到面板
A.clear();
await A.send(1329, null);
// 登录推送风暴（数百帧含全量背包）排队解码，首帧断言必须走 waitResp 有界轮询（F13①）。
const r1329 = await waitResp(A, 1329);
ck('1329 code=0 且 it=1', r1329?.code === 0 && r1329?.d?.it === 1);
await A.send(1311, null);
const qd = last(A, 1311)?.d;
ck('1311 code=0', last(A, 1311)?.code === 0 && !!qd);
ck('1311 awards = 签到表行数', (qd?.awards ?? []).length === hySignedCount());
ck('1311 首档 state 合法', [2, 3, 6].includes((qd?.awards ?? [])[0]?.state));
ck('1311 累计 4 档', (qd?.leiJiAwards ?? []).length === 4);
ck('1311 hdEndTime 毫秒字符串', Number(qd?.hdEndTime ?? 0) > 1e12);
ck('1311 difday 是数字', typeof qd?.difday === 'number');

// 2) 每日签到（有可领就领，否则跳过）
const daily = (qd?.awards ?? []).find((x) => x.state === 2);
if (daily) {
  const before = (qd?.awards ?? []).filter((x) => x.state === 3).length;
  await A.send(1312, { strValue: String(daily.qdIndex), intValue: 0 });
  ck('1312 每日签 code=0', last(A, 1312)?.code === 0);
  ck('1312 回 id=0 且 strs 增长', last(A, 1312)?.d?.id === 0 && (last(A, 1312)?.d?.strs ?? []).length === before + 1);
  await A.send(1312, { strValue: String(daily.qdIndex), intValue: 0 });
  ck('1312 重复领取 code=-1', last(A, 1312)?.code === -1);
} else {
  ck('1312 今日已领完（跳过）', true);
  ck('1312 今日已领完 strs（跳过）', true);
  ck('1312 今日已领完幂等（跳过）', true);
}
await A.send(1312, { strValue: '99', intValue: 0 });
ck('1312 未知档 code=-1', last(A, 1312)?.code === -1);

// 3) 累计签到
await A.send(1311, null);
const leiji = (last(A, 1311)?.d?.leiJiAwards ?? []).find((x) => x.state === 2);
if (leiji) {
  await A.send(1312, { strValue: String(leiji.id), intValue: 1 });
  ck('1312 累计签 code=0 且回 id=1', last(A, 1312)?.code === 0 && last(A, 1312)?.d?.id === 1);
} else {
  ck('1312 累计档未达（跳过）', true);
}

// 4) 战令
A.clear();
await A.send(1313, null);
const fd = last(A, 1313)?.d;
ck('1313 code=0', last(A, 1313)?.code === 0 && !!fd);
ck('1313 档位 = 战令表行数', (fd?.list ?? []).length === hyPassCount());
ck('1313 status 是 0/1', [0, 1].includes(fd?.status));
ck('1313 it2 合法', (fd?.list ?? []).every((x) => [0, 1, 2].includes(x.it2)));
ck('1313 it3 合法', (fd?.list ?? []).every((x) => [0, 1, 2].includes(x.it3)));
const claimable = (fd?.list ?? []).find((x) => x.it2 === 1);
if (claimable) {
  const openCount = (fd?.list ?? []).filter((x) => x.it2 === 1).length;
  await A.send(1314, { it1: -1, it2: 0 });
  ck('1314 免费档领取 code=0', last(A, 1314)?.code === 0);
  ck('1314 strs 回全部新领档位 id', (last(A, 1314)?.d?.strs ?? []).length === openCount);
  await A.send(1314, { it1: -1, it2: 0 });
  ck('1314 再点无剩余可领 code=-1', last(A, 1314)?.code === -1);
} else {
  await A.send(1314, { it1: -1, it2: 0 });
  ck('1314 无档可领 code=-1', last(A, 1314)?.code === -1);
  ck('1314 无档可领 strs 为空', (last(A, 1314)?.d?.strs ?? []).length === 0);
}
if (fd?.status === 0) {
  await A.send(1314, { it1: -1, it2: 1 });
  ck('1314 未购付费档 code=-1', last(A, 1314)?.code === -1);
}
await A.send(1328, { it: 0 });
ck('1328 零点数拒 code=-1', last(A, 1328)?.code === -1);
await A.send(1328, { it: 1 });
ck('1328 回 FundInfo 档位 = 战令表行数', last(A, 1328)?.code === 0 && (last(A, 1328)?.d?.list ?? []).length === hyPassCount());

// 5) 礼包
A.clear();
await A.send(1315, { it: 0 });
const g1 = last(A, 1315)?.d;
ck('1315 礼包 1 条数 = 礼包表行数', (g1?.list ?? []).length === hyGiftCount(0));
ck('1315 hdEndTime 毫秒字符串', Number(g1?.hdEndTime ?? 0) > 1e12);
ck('1315 intValue 是数字', typeof (g1?.list ?? [])[0]?.intValue === 'number');
const g1Id = String(freeG1?.id ?? '1');
const g1Bought = Number((g1?.list ?? []).find((x) => x.strValue === g1Id)?.intValue ?? 0);
await A.send(1316, { intValue: 0, strValue: g1Id });
const g1c1 = last(A, 1316)?.code;
ck('1316 免费礼包结果与已购一致', (g1c1 === 0) === (g1Bought < Number(freeG1?.buyNum ?? 1)));
ck('1316 回 IntMsg.it 是数字', typeof last(A, 1316)?.d?.it === 'number');
await A.send(1316, { intValue: 0, strValue: g1Id });
ck('1316 免费礼包买满后 code=-1', last(A, 1316)?.code === -1);
if (paidG1) {
  await A.send(1316, { intValue: 0, strValue: String(paidG1.id) });
  ck('1316 付费礼包服务端拒绝', last(A, 1316)?.code === -1);
}
await A.send(1315, { it: 1 });
ck('1315 礼包 2 条数 = 礼包表行数', (last(A, 1315)?.d?.list ?? []).length === hyGiftCount(1));
if (freeG2) {
  const g2Id = String(freeG2.id);
  const g2Bought = Number((last(A, 1315)?.d?.list ?? []).find((x) => x.strValue === g2Id)?.intValue ?? 0);
  await A.send(1316, { intValue: 1, strValue: g2Id });
  ck('1316 礼包 2 免费档结果与已购一致', (last(A, 1316)?.code === 0) === (g2Bought < Number(freeG2.buyNum ?? 1)));
}

// 6) 兑换
A.clear();
await A.send(1317, null);
const ex1 = last(A, 1317)?.d;
ck('1317 code=0', last(A, 1317)?.code === 0 && !!ex1);
ck('1317 兑换档数 = 兑换表行数', (ex1?.huodongdata ?? []).length === hyExchangeCount());
ck('1317 ydAllcount 是数字', typeof ex1?.ydAllcount === 'number');
ck('1317 ydAllcount 已种入（>=100）', Number(ex1?.ydAllcount ?? 0) >= 100);
const exId = String(exRow?.id ?? '1');
const exOwned = Number((ex1?.huodongdata ?? []).find((x) => x.strValue === exId)?.intValue ?? 0);
const coinBefore = Number(ex1?.ydAllcount ?? 0);
const price = Number(exRow?.currPrice ?? 1);
// 1318 的 handler 会 grantSignItems + world.save()，实测 >320ms（F33①：send 后立即取帧会读到旧帧）。
// 按「帧计数增量」有界轮询，不靠固定 sleep，也不用 lastF 直接取。
const n1318 = A.hits(1318).length;
await A.send(1318, { intValue: 1, strValue: exId });
const fEx = await waitHitsNew(A, 1318, n1318, 8000);
ck('1318 兑换成功 code=0', fEx?.code === 0);
await A.send(1317, null);
const ex2 = last(A, 1317)?.d;
ck('1318 兑换后已换次数 +1', Number((ex2?.huodongdata ?? []).find((x) => x.strValue === exId)?.intValue ?? 0) === exOwned + 1);
ck('1318 兑换后庆典币减少', Number(ex2?.ydAllcount ?? 0) === coinBefore - price);
const n1318b = A.hits(1318).length;
await A.send(1318, { intValue: 1, strValue: 'zz' });
const fExBad = await waitHitsNew(A, 1318, n1318b, 8000);
ck('1318 未知档 code=-1', fExBad?.code === -1);

// 7) 翻牌
A.clear();
await A.send(1320, null);
const z1 = last(A, 1320)?.d;
ck('1320 code=0', last(A, 1320)?.code === 0 && !!z1);
ck('1320 轮次 >=1', Number(z1?.curLun ?? 0) >= 1);
ck('1320 prize 结构可读', Array.isArray(z1?.prize?.list ?? []));
ck('1320 bigRewardId 是字符串', typeof z1?.bigRewardId === 'string');
const flippedBefore = (z1?.prize?.list ?? []).length;
const free = [];
for (let pos = 1; pos <= 40 && free.length < 2; pos++) {
  if (!(z1?.prize?.list ?? []).some((x) => x.intValue === pos)) free.push(pos);
}
const n1324a = A.resps(1324).length;
await A.send(1324, { it: free[0] });
const flip1 = await waitRespNew(A, 1324, n1324a);
ck('1324 翻牌 code=0', flip1?.code === 0);
ck('1324 回奖励 id 非空', String(flip1?.d?.str ?? '').length > 0);
ck('1324 翻牌弹奖励帧 S2C_44', (A.pushes(44) ?? []).length >= 1);
const n1324b = A.resps(1324).length;
await A.send(1324, { it: free[0] });
await waitRespNew(A, 1324, n1324b);
ck('1324 同一格再翻 code=0 且 id 不变', last(A, 1324)?.code === 0 && last(A, 1324)?.d?.str === flip1?.d?.str);
const n1320a = A.resps(1320).length;
await A.send(1320, null);
await waitRespNew(A, 1320, n1320a);
ck('1320 已翻数 +1', (last(A, 1320)?.d?.prize?.list ?? []).length === flippedBefore + 1);
const n1324c = A.resps(1324).length;
await A.send(1324, { it: 99 });
await waitRespNew(A, 1324, n1324c);
ck('1324 越界位 code=-1', last(A, 1324)?.code === -1);
const n1319 = A.resps(1319).length;
await A.send(1319, null);
await waitRespNew(A, 1319, n1319);
ck('1319 code=0 且 it=0（内容版本号）', last(A, 1319)?.code === 0 && last(A, 1319)?.d?.it === 0);

// 8) 大奖列表 / 选大奖 / 大奖格
const n1321a = A.resps(1321).length;
await A.send(1321, null);
await waitRespNew(A, 1321, n1321a);
const bp = last(A, 1321)?.d;
ck('1321 大奖 15 档', (bp?.list ?? []).length === 15);
ck('1321 intValue 是数字', typeof (bp?.list ?? [])[0]?.intValue === 'number');
for (let pos = 1; pos <= 26; pos++) {
  if (pos === 18) continue;
  const cur = last(A, 1320)?.d?.prize?.list ?? [];
  if (cur.some((x) => x.intValue === pos)) continue;
  await A.send(1324, { it: pos });
}
A.clear();
await A.send(1322, { str: '1' });
await waitResp(A, 1322);
ck('1322 选大奖 code=0', last(A, 1322)?.code === 0);
ck('1322 回显大奖 id=1', last(A, 1322)?.d?.str === '1');
const n1320b = A.resps(1320).length;
await A.send(1320, null);
await waitRespNew(A, 1320, n1320b);
ck('1320 回显 bigRewardId=1', last(A, 1320)?.d?.bigRewardId === '1');
const hasBig = (last(A, 1320)?.d?.prize?.list ?? []).some((x) => x.intValue === 18);
if (!hasBig) {
  const n1324d = A.resps(1324).length;
  await A.send(1324, { it: 18 });
  await waitRespNew(A, 1324, n1324d, 12000);
  ck('1324 大奖格回 18', last(A, 1324)?.d?.str === '18');
} else {
  ck('1324 大奖格已翻（跳过）', true);
}
const n1321b = A.resps(1321).length;
await A.send(1321, null);
await waitRespNew(A, 1321, n1321b, 12000);
ck('1321 已获得次数可读', typeof (last(A, 1321)?.d?.list ?? [])[0]?.intValue === 'number');
A.clear();
await A.send(1322, { str: '99' });
await waitResp(A, 1322);
ck('1322 未知大奖 code=-1', last(A, 1322)?.code === -1);

// 9) 重置一轮
await A.send(1323, null);
await waitResp(A, 1323);
const lunBefore = Number(z1?.curLun ?? 1);
ck('1323 code=0', last(A, 1323)?.code === 0);
ck('1323 轮次 +1', Number(last(A, 1323)?.d?.it ?? 0) >= lunBefore + 1);
const n1320c = A.resps(1320).length;
await A.send(1320, null);
await waitRespNew(A, 1320, n1320c);
ck('1323 后牌面清空', (last(A, 1320)?.d?.prize?.list ?? []).length === 0);
ck('1323 保留大奖选择', last(A, 1320)?.d?.bigRewardId === '1');

// 10) 结构桩
await A.send(1325, null);
ck('1325 code=0 且 list 非空', last(A, 1325)?.code === 0 && (last(A, 1325)?.d?.list ?? []).length >= 1);
ck('1325 status 是数字', typeof last(A, 1325)?.d?.status === 'number');
await A.send(1326, { intValue: 0, strValue: 'x' });
ck('1326 未知档拒 code=-1', last(A, 1326)?.code === -1);

// 11) 跨连接：另一个账号签到进度独立
if (p2) {
  const B = client('B');
  await B.opened;
  await login(B, 'test2', p2.id);
  B.clear();
  await B.send(1311, null);
  ck('B 1311 code=0', last(B, 1311)?.code === 0);
  ck('B 签到面板 = 签到表行数', (last(B, 1311)?.d?.awards ?? []).length === hySignedCount());
  await B.send(1320, null);
  ck('B 1320 code=0', last(B, 1320)?.code === 0);
  B.ws.close();
}

A.ws.close();
report(checks, 'halfyear');
