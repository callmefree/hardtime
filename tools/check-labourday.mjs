// tools/check-labourday.mjs - 第 94 轮 / 第 21 轮：五一活动 LabourDay（HOT 表 916-927 / 1762 / 1763）
// 用法：
//   node tools/check-labourday.mjs --unit          纯逻辑单测 server/src/labourday.ts（不起服务）
//   PROTO_DIR=hot PORT=9100 node tools/check-labourday.mjs
// 断言依据（client-hot bundle 抠出来的消费者）：
//   LabourDayManager.initData 进界面发 916 + 918 + 923 + 921{it:0} + 921{it:1} + 1763。
//   LabourDaySignedView  916.awards[].qdIndex=LabourDaySignedData.day；state 3 已领 / 2 可领 / 1 未开启；
//                        917{strValue:id} 回 IntStrs.strs，客户端拿 strs 反查 item。
//   LabourDayPassView    918.list[].it1=LabourDayPassData.id(int) / it2 普通档 / it3 超级档；919{it1:-1,it2:0|1} 不传档位 id。
//   SpringBuyVitDlg      920{it:缺口点数}，客户端 1 点 = 1 绑钻（p.gold = 10004）。
//   LabourDayGiftView    921.list[]={strValue:礼包 id,intValue:已购次数}；922 只结算免费档 / 10004 绑钻档。
//   LabourDayExchangeView 923.ydAllcount=背包福字实时数量；924{intValue:数量,strValue:id} 无 resp 类型 -> 只读 code。
//   LabourDayXunBaoView  926.tanBaoJiangChi 必须覆盖当前轮 treasureType 的每一行（客户端按 id 回写不判空）；927.items 直接弹奖励。
//   LabourDayNewGiftView 1763.robotTask[].id=LabourDayGift3Data.id；1762 依赖累计充值 —— 第 265 轮起改走
//   yuanjing 真台账（真源 = recharge 台账 RcState.total，由 C2S_476 真累计），status 由累计元数真推。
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
  const F = await import('../server/src/modules/activity/labourday.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold) => ({
    id: 'u1', name: '五一', lv: 80, vocation: 1, sex: 1, race: 1, gold: gold ?? 0,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold) => { const p = mkP(items, gold); F.labourStateOf(p); return p; };

  // ---- 配置表 ----
  ck('兑换币 = I0120040', F.labourFuId() === 'I0120040');
  ck('单抽消耗 I0120041,1', JSON.stringify(F.labourXunBaoCost(false)) === JSON.stringify([['I0120041', 1]]));
  ck('十连消耗 I0120041,10', JSON.stringify(F.labourXunBaoCost(true)) === JSON.stringify([['I0120041', 10]]));
  ck('活动结束时间是毫秒', F.labourEndMs() > 1e12);
  ck('活动结束时间在未来', F.labourEndMs() > Date.now());
  ck('签到表 14 天', F.labourSignedRows().length === 14);
  ck('战令表 12 档', F.labourPassRows().length === 12);
  ck('礼包表 6 行', F.labourGiftRows(0).length === 6);
  ck('荣誉礼包表 10 行', F.labourGiftRows(1).length === 10);
  ck('循环礼包表 16 行', F.labourGift3Rows().length === 16);
  ck('兑换表 35 行', F.labourExchangeRows().length === 35);
  ck('寻宝表 100 轮', F.labourXunBaoRows().length === 100);
  ck('奖池表 40 行', F.labourJackpotRows().length === 40);
  ck('奖池 type1 15 行', F.labourJackpotOf(1).length === 15);
  ck('奖池 type2 25 行', F.labourJackpotOf(2).length === 25);
  ck('签到首档 day=1', Number(F.labourSignedRows()[0].day) === 1);
  ck('战令首档门槛 50', Number(F.labourPassRows()[0].conditionPara) === 50);
  ck('战令末档门槛 1500', Number(F.labourPassRows()[11].conditionPara) === 1500);
  ck('寻宝首轮 treasureType=1', Number(F.labourXunBaoRows()[0].treasureType) === 1);
  ck('寻宝次轮 treasureType=2', Number(F.labourXunBaoRows()[1].treasureType) === 2);
  ck('labourItems 单段', JSON.stringify(F.labourItems('I0120040,30')) === JSON.stringify([['I0120040', 30]]));
  ck('labourItems 多段', F.labourItems('I0120040,30;10023,20').length === 2);
  ck('labourItems 乘次数', F.labourItems('I0120040,30', 3)[0][1] === 90);
  ck('labourItems 空串为空', F.labourItems('').length === 0);

  // ---- 存档 ----
  ck('labourStateOf(null) 给空状态', JSON.stringify(F.labourStateOf(null)) === '{}');
  const p0 = fresh();
  ck('新存档 sign 为空数组', (p0.labour.sign ?? []).length === 0);
  F.labourHydAdd(p0, 30);
  ck('labourHydAdd 累加', p0.labour.pass.hyd === 30);
  F.labourHydAdd(p0, -100);
  ck('labourHydAdd 不为负', p0.labour.pass.hyd === 0);
  F.labourReset(p0);
  ck('labourReset 清空存档', p0.labour === undefined);

  // ---- 签到 916/917 ----
  const sp = fresh();
  const s1 = F.labourSignedPayload(sp);
  ck('916 awards 14 档', s1.awards.length === 14);
  ck('916 首档 qdIndex=1 可领', s1.awards[0].qdIndex === 1 && s1.awards[0].state === 2);
  ck('916 第二档未开启 state=1', s1.awards[1].state === 1);
  ck('916 无累计档', s1.leiJiAwards.length === 0);
  ck('916 loginDays=0', s1.loginDays === 0);
  ck('916 hdEndTime 是毫秒字符串', typeof s1.hdEndTime === 'string' && Number(s1.hdEndTime) > 1e12);
  const sc = F.labourSign(sp, '1');
  ck('917 首日领取成功', sc.ok && sc.strs[0] === '1');
  ck('917 奖励非空', sc.items.length > 0);
  ck('917 重复领取失败', F.labourSign(sp, '1').ok === false);
  ck('917 跳天领取失败', F.labourSign(sp, '3').ok === false);
  ck('917 未知档失败', F.labourSign(sp, '999').ok === false);
  ck('916 领完首档 state=3', F.labourSignedPayload(sp).awards[0].state === 3);
  ck('916 领完首档次日可领', F.labourSignedPayload(sp).awards[1].state === 2);
  for (let i = 2; i <= 14; i++) F.labourSign(sp, String(i));
  ck('916 连签 14 天后全部 state=3', F.labourSignedPayload(sp).awards.every((x) => x.state === 3));
  ck('916 连签 14 天后 loginDays=14', F.labourSignedPayload(sp).loginDays === 14);
  ck('917 已签满再领失败', F.labourSign(sp, '14').ok === false);
  ck('917 签到累计活跃度 700', Number(sp.labour.pass.hyd) === 700);

  // ---- 战令 918/919/920 ----
  const pp = fresh([], 100000);
  const pl0 = F.labourPassPayload(pp);
  ck('918 list 12 档', pl0.list.length === 12);
  ck('918 未购 status=0', pl0.status === 0);
  ck('918 count 是活跃度', pl0.count === 0);
  ck('918 活跃度 0 时全不可领', pl0.list.every((x) => x.it2 === 0 && x.it3 === 0));
  ck('918 it1 是数字主键', typeof pl0.list[0].it1 === 'number' && pl0.list[0].it1 === 1);
  F.labourHydAdd(pp, 100);
  ck('918 活跃度 100 首档可领', F.labourPassPayload(pp).list[0].it2 === 1);
  ck('919 未购战令领超级档失败', F.labourPassClaim(pp, 1).ok === false);
  const claimable100 = F.labourPassPayload(pp).list.filter((x) => x.it2 === 1).length;
  const pc = F.labourPassClaim(pp, 0);
  ck('919 普通档一键领取全部达标档', pc.ok === true && pc.id === 1 && pc.strs.length === claimable100);
  ck('919 回包 strs 是 id 字符串', pc.strs[0] === '1');
  ck('919 奖励取 rewards 列', pc.items.length > 0);
  const pc2 = F.labourPassClaim(pp, 0);
  ck('919 再点无剩余可领失败', pc2.ok === false);
  ck('919 无档可领时失败', F.labourPassClaim(pp, 0).ok === false);
  ck('918 领完首档 it2=2', F.labourPassPayload(pp).list[0].it2 === 2);
  F.labourHydAdd(pp, 1500);
  const pc3 = F.labourPassClaim(pp, 0);
  ck('919 活跃度拉满一次领完剩余档', pc3.ok === true && F.labourPassPayload(pp).list.every((x) => x.it2 === 2));
  ck('918 全领完后 it2 全 2', F.labourPassPayload(pp).list.every((x) => x.it2 === 2));
  ck('920 单价 = 缺口点数', F.labourHydCost(37) === 37);
  ck('920 钱不够失败', F.labourHydBuy(pp, 10, 5).ok === false);
  const hb = F.labourHydBuy(pp, 10, 100);
  ck('920 买活跃度成功', hb.ok === true && hb.points === 10 && hb.cost === 10);
  ck('920 缺口 0 失败', F.labourHydBuy(pp, 0, 100).ok === false);

  // ---- 礼包 921/922 ----
  const gp = fresh([], 100000);
  ck('921 礼包 6 行', F.labourGiftPayload(gp, 0).list.length === 6);
  ck('921 荣誉礼包 10 行', F.labourGiftPayload(gp, 1).list.length === 10);
  ck('921 已购次数从 0 开始', F.labourGiftPayload(gp, 0).list[0].intValue === 0);
  ck('921 strValue 是礼包 id', F.labourGiftPayload(gp, 0).list[0].strValue === '1');
  const gb = F.labourGiftBuy(gp, 0, '1', 0);
  ck('922 免费礼包领取成功', gb.ok === true && gb.it === 1 && gb.price === 0);
  ck('922 免费礼包奖励非空', gb.items.length > 0);
  ck('922 免费礼包限购 1 次', F.labourGiftBuy(gp, 0, '1', 0).ok === false);
  ck('921 买后已购次数 1', F.labourGiftPayload(gp, 0).list[0].intValue === 1);
  ck('922 绑钻不足失败', F.labourGiftBuy(gp, 0, '3', 1).ok === false);
  const gb2 = F.labourGiftBuy(gp, 0, '3', 10000);
  ck('922 绑钻档成功且回 price', gb2.ok === true && gb2.price === 100 && gb2.moneyType === '10004');
  ck('922 人民币档拒绝（20028）', F.labourGiftBuy(gp, 1, '2', 100000).ok === false);
  ck('922 未知礼包失败', F.labourGiftBuy(gp, 0, '999', 100000).ok === false);
  ck('922 荣誉礼包免费档可领', F.labourGiftBuy(gp, 1, '1', 0).ok === true);

  // ---- 兑换 923/924 ----
  const ep = fresh();
  const e1 = F.labourExchangePayload(ep, 10000);
  ck('923 huodongdata 35 行', e1.huodongdata.length === 35);
  ck('923 ydcount 从 0 开始', e1.ydcount === 0);
  ck('923 ydAllcount = 福字数量', e1.ydAllcount === 10000);
  ck('923 hdEndTime 毫秒字符串', Number(e1.hdEndTime) > 1e12);
  ck('923 strValue 是兑换 id', e1.huodongdata[0].strValue === '1');
  ck('924 福字不足失败', F.labourExchangeBuy(ep, '1', 1, 0).ok === false);
  const eb = F.labourExchangeBuy(ep, '1', 3, 10000);
  ck('924 兑换成功按数量计价', eb.ok === true && eb.cost === 3);
  ck('924 奖励按数量翻倍', eb.items.length > 0 && eb.items[0][1] % 3 === 0);
  ck('923 兑换后 ydcount 累加', F.labourExchangePayload(ep, 10000).ydcount === 3);
  const eb2 = F.labourExchangeBuy(ep, '2', 5, 10000);
  ck('924 限购档裁到 buyNum=1', eb2.ok === true && eb2.cost === 2000);
  ck('924 未知兑换档失败', F.labourExchangeBuy(ep, '999', 1, 10000).ok === false);

  // ---- 寻宝 926/927 ----
  const xp = fresh();
  const x1 = F.labourXunBaoPayload(xp);
  ck('926 tanBaoLunCi=1', x1.tanBaoLunCi === 1);
  ck('926 首轮奖池覆盖 15 行', x1.tanBaoJiangChi.length === 15);
  ck('926 tanBaoSumCount=0', x1.tanBaoSumCount === 0);
  ck('927 道具不足失败', F.labourXunBaoDraw(xp, 1, 0).ok === false);
  const xd = F.labourXunBaoDraw(xp, 1, 100);
  ck('927 单抽成功', xd.ok === true);
  ck('927 奖励非空', xd.items.length > 0);
  ck('927 need = I0120041,1', xd.need.length === 1 && xd.need[0][1] === 1);
  ck('927 面板 sum=1', xd.payload.tanBaoSumCount === 1);
  ck('927 面板 count=1', xd.payload.tanBaoCount === 1);
  const xd2 = F.labourXunBaoDraw(xp, 10, 100);
  ck('927 十连成功', xd2.ok === true && xd2.items.length > 0);
  ck('927 十连扣 10 个', xd2.need.length === 1 && xd2.need[0][1] === 10);
  ck('927 面板 sum=11', xd2.payload.tanBaoSumCount === 11);
  ck('927 走完首轮进第二轮', xd2.payload.tanBaoLunCi >= 2);
  ck('926 中奖计数已累加', xd2.payload.tanBaoJiangChi.some((x) => Number(x.strValue) > 0));
  ck('926 第二轮奖池覆盖 25 行', xd2.payload.tanBaoJiangChi.length === 25);

  // ---- 循环礼包 1762/1763 ----
  const g3 = F.labourGift3Payload();
  ck('1763 robotTask 16 条', g3.robotTask.length === 16);
  ck('1763 status 恒 1（未达成）', g3.robotTask.every((x) => x.status === 1));
  ck('1763 id 是字符串', typeof g3.robotTask[0].id === 'string' && g3.robotTask[0].id === '1');
  ck('1762 累计充值不达成', F.labourGift3Claim(fresh(), '1').ok === false);
  ck('1762 未知档失败', F.labourGift3Claim(fresh(), 'x').ok === false);

  report(checks, 'labourday-unit');
}
// ---- 端到端（HOT 表 916-927 / 1762 / 1763）----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL labourday (missing test1 in ' + WORLD + ')'); process.exit(1); }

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
const gift1 = tbl('LabourDayGiftData');
const honor1 = tbl('LabourDayHonorGiftData');
const freeGift = gift1.find((r) => Number(r.currPrice) === 0);
const freeHonor = honor1.find((r) => Number(r.currPrice) === 0);
const rmbGift = honor1.find((r) => String(r.giftId ?? '').startsWith('20028'));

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

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const lastPush = (c, mid) => { const h = c.pushes(mid); return h.length ? h[h.length - 1] : null; };
// 兑换/寻宝会写存档，负载下回包可能晚于固定的 320ms 睡眠（实测 924 曾 820ms 才 ack）
// → 关键步骤改成「有界等待该号出现」，避免整项偶发假红。
const waitF = async (c, mid, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (c.hits(mid).some((x) => x.uuid !== 0)) return true; await sleep(30); } return false; };
const waitP = async (c, mid, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (c.pushes(mid).length) return true; await sleep(30); } return false; };

// 0) 未登录不许崩
const C = client('C');
await C.opened;
C.clear();
await C.send(916, null);
ck('C 未登录 916 有回包且 code=-1', last(C, 916) !== null && last(C, 916).code === -1);
C.ws.close();

const A = client('A');
await A.opened;
if (A.netError()) { console.log('FAIL labourday (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);

// 1) 916 签到面板
A.clear();
await A.send(916, null);
const a916 = last(A, 916);
ck('A 916 code=0', a916 !== null && a916.code === 0);
ck('A 916 awards 14 档', a916 && a916.d && (a916.d.awards ?? []).length === 14);
ck('A 916 首档 qdIndex=1', a916 && a916.d && (a916.d.awards ?? [])[0] && Number((a916.d.awards ?? [])[0].qdIndex) === 1);
ck('A 916 hdEndTime 毫秒字符串', a916 && a916.d && typeof a916.d.hdEndTime === 'string' && Number(a916.d.hdEndTime) > 1e12);
ck('A 916 无累计档', a916 && a916.d && (a916.d.leiJiAwards ?? []).length === 0);
const signOpen = ((a916 && a916.d && a916.d.awards) ?? []).filter((x) => Number(x.state) === 2);
if (signOpen.length) {
  const sid = String(signOpen[0].qdIndex);
  A.clear();
  await A.send(917, { intValue: 0, strValue: sid });
  const a917 = last(A, 917);
  ck('A 917 领取 code=0', a917 !== null && a917.code === 0);
  ck('A 917 回包 strs 含档位', a917 && a917.d && (a917.d.strs ?? []).includes(sid));
  ck('A 917 之后推 916', lastPush(A, 916) !== null);
  ck('A 917 推送里该档已 state=3', lastPush(A, 916) && (lastPush(A, 916).d.awards ?? []).some((x) => String(x.qdIndex) === sid && Number(x.state) === 3));
  A.clear();
  await A.send(917, { intValue: 0, strValue: sid });
  ck('A 917 重复领取 code=-1', last(A, 917) !== null && last(A, 917).code === -1);
} else { ck('A 917 早已签满（跳过领取分支）', true); }

// 2) 918 战令面板 + 920 买活跃度 + 919 领取
A.clear();
await A.send(918, null);
const a918 = last(A, 918);
ck('A 918 code=0', a918 !== null && a918.code === 0);
ck('A 918 list 12 档', a918 && a918.d && (a918.d.list ?? []).length === 12);
ck('A 918 it1 是数字主键', a918 && a918.d && typeof (a918.d.list ?? [])[0].it1 === 'number');
ck('A 918 count 是活跃度数字', a918 && a918.d && typeof a918.d.count === 'number');
const hyd0 = Number((a918 && a918.d && a918.d.count) ?? 0);
const buyGap = Number(p1.gold ?? 0) >= 5 ? 5 : 0;
if (buyGap) {
  A.clear();
  await A.send(920, { it: buyGap });
  // send 只等 300ms：920 有响应帧 + 一条 918 推送，负载下两者都可能晚到（实测 322ms），
  // 固定 sleep 会让「按缺口增加」「之后推 918」两条断言假红，改成有界轮询。
  await waitF(A, 920);
  await waitP(A, 918);
  const a920 = last(A, 920);
  ck('A 920 买活跃度 code=0', a920 !== null && a920.code === 0);
  ck('A 920 活跃度按缺口增加', a920 && a920.d && Number(a920.d.count) === hyd0 + buyGap);
  ck('A 920 之后推 918', lastPush(A, 918) !== null);
} else { ck('A 920 绑钻不足（跳过购买分支）', true); }
A.clear();
await A.send(918, null);
const a918b = last(A, 918);
const passOpen = ((a918b && a918b.d && a918b.d.list) ?? []).filter((x) => Number(x.it2) === 1);
if (passOpen.length) {
  A.clear();
  await A.send(919, { it1: -1, it2: 0 });
  const a919 = last(A, 919);
  ck('A 919 领取普通档 code=0', a919 !== null && a919.code === 0);
  ck('A 919 回包 strs 是 id', a919 && a919.d && (a919.d.strs ?? []).length >= 1);
  ck('A 919 之后推 918', lastPush(A, 918) !== null);
} else { ck('A 919 无档可领（跳过）', true); }

// 3) 921 / 922 礼包
A.clear();
await A.send(921, { it: 0 });
const a921 = last(A, 921);
ck('A 921 普通礼包 6 行', a921 && a921.d && (a921.d.list ?? []).length === 6);
ck('A 921 strValue 是礼包 id', a921 && a921.d && String((a921.d.list ?? [])[0].strValue) === '1');
A.clear();
await A.send(921, { it: 1 });
const a921h = last(A, 921);
ck('A 921 荣誉礼包 10 行', a921h && a921h.d && (a921h.d.list ?? []).length === 10);
if (freeGift) {
  A.clear();
  await A.send(922, { intValue: 0, strValue: String(freeGift.id) });
  const a922 = last(A, 922);
  ck('A 922 免费礼包有回包', a922 !== null);
  ck('A 922 免费礼包 code=0 或已买 -1', a922 !== null && (a922.code === 0 || a922.code === -1));
  if (a922 && a922.code === 0) {
    ck('A 922 免费礼包回已购次数 1', a922.d && Number(a922.d.it) === 1);
    ck('A 922 之后推 921', lastPush(A, 921) !== null);
  } else { ck('A 922 免费礼包本周已买（跳过推送断言）', true); }
}
if (freeHonor) {
  A.clear();
  await A.send(922, { intValue: 1, strValue: String(freeHonor.id) });
  const a922h = last(A, 922);
  ck('A 922 荣誉免费档 code=0 或已买 -1', a922h !== null && (a922h.code === 0 || a922h.code === -1));
}
if (rmbGift) {
  A.clear();
  await A.send(922, { intValue: 1, strValue: String(rmbGift.id) });
  ck('A 922 人民币档拒绝 code=-1', last(A, 922) !== null && last(A, 922).code === -1);
}

// 4) 923 / 924 福字兑换
A.clear();
await A.send(923, null);
const a923 = last(A, 923);
ck('A 923 code=0', a923 !== null && a923.code === 0);
ck('A 923 huodongdata 35 行', a923 && a923.d && (a923.d.huodongdata ?? []).length === 35);
ck('A 923 ydAllcount 是数字', a923 && a923.d && typeof a923.d.ydAllcount === 'number');
ck('A 923 hdEndTime 毫秒字符串', a923 && a923.d && Number(a923.d.hdEndTime) > 1e12);
const fu0 = Number((a923 && a923.d && a923.d.ydAllcount) ?? 0);
if (fu0 >= 5) {
  A.clear();
  await A.send(924, { intValue: 1, strValue: '1' });
  await waitF(A, 924); await waitP(A, 923);
  const a924 = last(A, 924);
  ck('A 924 兑换 code=0', a924 !== null && a924.code === 0);
  ck('A 924 之后推 923', lastPush(A, 923) !== null);
  ck('A 924 福字被扣 1', lastPush(A, 923) && Number(lastPush(A, 923).d.ydAllcount) === fu0 - 1);
} else { ck('A 924 福字不足（跳过兑换分支）', true); }

// 5) 926 / 927 寻宝
A.clear();
await A.send(926, null);
await waitF(A, 926);
const a926 = last(A, 926);
ck('A 926 code=0', a926 !== null && a926.code === 0);
ck('A 926 tanBaoLunCi>=1', a926 && a926.d && Number(a926.d.tanBaoLunCi) >= 1);
const poolLen = ((a926 && a926.d && a926.d.tanBaoJiangChi) ?? []).length;
ck('A 926 奖池覆盖 15 或 25 行', poolLen === 15 || poolLen === 25);
const sum0 = Number((a926 && a926.d && a926.d.tanBaoSumCount) ?? 0);
const hasXb = (p1.items ?? []).filter((i) => String(i.tempId).toUpperCase() === 'I0120041').reduce((a, i) => a + Number(i.count ?? 0), 0);
if (hasXb >= 1) {
  A.clear();
  await A.send(927, { it: 1 });
  await waitF(A, 927); await waitP(A, 926);
  const a927 = last(A, 927);
  ck('A 927 单抽 code=0', a927 !== null && a927.code === 0);
  ck('A 927 单抽给奖励', a927 && a927.d && (a927.d.items ?? []).length >= 1);
  ck('A 927 抽数 +1', a927 && a927.d && Number(a927.d.tanBaoSumCount) === sum0 + 1);
  ck('A 927 之后推 926', lastPush(A, 926) !== null);
} else { ck('A 927 寻宝券不足（跳过单抽）', true); }
if (hasXb >= 11) {
  A.clear();
  await A.send(927, { it: 10 });
  await waitF(A, 927);
  const a927b = last(A, 927);
  ck('A 927 十连 code=0', a927b !== null && a927b.code === 0);
  ck('A 927 十连给奖励', a927b && a927b.d && (a927b.d.items ?? []).length >= 1);
  ck('A 927 十连抽数 +10', a927b && a927b.d && Number(a927b.d.tanBaoSumCount) === sum0 + 11);
} else { ck('A 927 寻宝券不足十连（跳过）', true); }

// 6) 1763 / 1762 循环礼包（第 265 轮：yuanjing 真台账，累计充值 total 是存档级状态）
// 先 yjReset 清已领次数；累计元数不清（它由真实充值流水累加，前面的探针/复跑都会改变它），
// 所以领取断言按服务端刚给的状态分支，不写死 code=-1。
await A.send(9, { str: 'yjReset' });
await sleep(320);
A.clear();
await A.send(1763, null);
const a1763 = last(A, 1763);
ck('A 1763 code=0', a1763 !== null && a1763.code === 0);
const rt1763 = (a1763 && a1763.d && a1763.d.robotTask) || [];
ck('A 1763 robotTask 16 条', rt1763.length === 16);
ck('A 1763 id 为纯数字配置 id（客户端按 id 反查 LabourDayGift3Data 不判空）',
  rt1763.every((x) => /^[0-9]+$/.test(String(x.id))));
ck('A 1763 status∈{1,2,3}（1 未达成 / 2 可领 / 3 已领）',
  rt1763.every((x) => [1, 2, 3].includes(Number(x.status))));
const st1763 = Number((rt1763[0] ?? {}).status);
A.clear();
await A.send(1762, { intValue: 0, strValue: '1' });
const a1762 = last(A, 1762);
if (st1763 === 2) {
  ck('A 1762 累计充值已达成时领取成功（code=0）', a1762 !== null && a1762.code === 0);
  ck('A 1762 回包 intValue=0/strValue=1', a1762 && a1762.d && Number(a1762.d.intValue) === 0 && String(a1762.d.strValue) === '1');
  const p1761 = lastPush(A, 1761);
  ck('A 1762 领后推 1761 单行 id=1/status=3', p1761 !== null && p1761.d && String(p1761.d.id) === '1' && Number(p1761.d.status) === 3);
} else {
  ck('A 1762 未达成时领取被拒（code=-1，status=' + st1763 + '）', a1762 !== null && a1762.code === -1);
}
A.clear();
await A.send(1762, { intValue: 0, strValue: 'x' });
const a1762b = last(A, 1762);
ck('A 1762 未知档失败（code=-1）', a1762b !== null && a1762b.code === -1);

A.ws.close();
report(checks, 'labourday');
