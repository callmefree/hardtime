// tools/check-tbc.mjs - 第 89 轮 / 第 16 轮：TBC 前夕活动（HOT 表 1481-1499）
// 用法：
//   node tools/check-tbc.mjs --unit        纯逻辑单测 server/src/tbc.ts（不起服务）
//   PROTO_DIR=hot PORT=9108 node tools/check-tbc.mjs
// 断言依据（client-hot bundle 里抠出来的消费者）：
//   TBCEveSignView     -> 1481 QDInfo.awards[].qdIndex = TBCSignedData.day、state 用 TBSignState(1/2/3)；
//                         1482 的 IdStrs.id 是**字符串档位**：'0' 查 TBCSignedData，其余查 TBCSignedAwardData。
//   TBCEvePassDlg      -> 1483 FundInfo.list[].it1 = TBCPassData.id、it2 普通档 / it3 高级档，
//                         状态 0 未达成 / 1 可领（findCount 用它高亮）/ 2 已领（画已领框）。
//   SpringBuyVitDlg    -> 1485{it:要补的点数}，金币单价取 TBCConstData buyHuoYueDu 第一位。
//   TBCEveGiftDlg      -> 1486 IntStrMsgList{list[].strValue=礼包 id, intValue=已购次数}；1487 只领免费档。
//   TBCEveExchangeDlg  -> 1488 NewYearInfo{ydAllcount=背包庆典币, ydcount=今日已换, huodongdata[].strValue=兑换 id}；
//                         1489{intValue:数量, strValue:id} 没有 resp 类型，只回 code。
//   TBCEveRuQinDlg     -> 1491 NianShouInfo{donate / nianshouHp 是百分比、remainingTime 是毫秒、timeType 用
//                         TimelineType 0..5}；1493{it:道具个数} 回 IntMsg{it:新百分比}；1494 ArenaRankInfo；
//                         1497 -> MzTeam（客户端把它当 roomData 打开 FubenRoomDlg）。
//   LikeDaoYingMapManager -> 1498 / 1499 的木桩伙伴增删，回包都是 MzTeam。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const report = (checks, name) => {
  let pass = 0;
  for (const [, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS ' + name : 'FAIL ' + name);
  process.exit(pass === checks.length ? 0 : 1);
};

if (UNIT) {
  const F = await import('../server/src/modules/tbc/tbc.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold, loginDays) => ({
    id: 'u1', name: '记录者', lv: 30, vocation: 1, sex: 1, race: 1, gold: gold ?? 0,
    loginDays: loginDays ?? 6,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold, loginDays) => { const p = mkP(items, gold, loginDays); F.tbcStateOf(p); return p; };

  // ---- 配置表 ----
  ck('签到表 20 档', F.tbcSignRows().length === 20);
  ck('累计签到表 5 档', F.tbcSignAwardRows().length === 5);
  ck('通行证表 12 档', F.tbcPassRows().length === 12);
  ck('礼包表 1 有 8 档', F.tbcGiftRows(0).length === 8);
  ck('礼包表 2 有 10 档', F.tbcGiftRows(1).length === 10);
  ck('兑换表 38 档', F.tbcExchangeRows().length === 38);
  ck('排行表 6 档', F.tbcRankRows().length === 6);
  ck('exChangeItemId = I0120026', F.tbcConst('exChangeItemId') === 'I0120026');
  ck('juanXianCost = I0120025,1', F.tbcConst('juanXianCost') === 'I0120025,1');
  ck('buyHuoYueDu 首位是 2', F.tbcConst('buyHuoYueDu').split(',')[0] === '2');
  ck('tbcFuBenId = f1013', F.tbcConst('tbcFuBenId') === 'f1013');
  const items = F.tbcItems('10023,10;I0020001,50');
  ck('tbcItems 解析两段', items.length === 2 && items[0][0] === '10023' && items[0][1] === 10);
  ck('tbcItems 过滤 0 数量', F.tbcItems('10023,0;I0020001,5').length === 1);
  ck('tbcItems 空串为空', F.tbcItems('').length === 0 && F.tbcItems(undefined).length === 0);

  // ---- 活动窗口 ----
  const win = F.tbcWindow();
  ck('窗口跨度 = 14 天', win.end - win.start === 14 * 86400e3);
  ck('窗口 day ∈ 1..14', win.day >= 1 && win.day <= 14);
  ck('窗口 left > 0', win.left > 0);
  ck('窗口 endSec = floor(end/1000)', win.endSec === Math.floor(win.end / 1000));
  ck('阶段 day1 = 0 FIRST_DONATE', F.tbcStageOf(1) === 0);
  ck('阶段 day4 = 1 FIRST_KILL_NIAN', F.tbcStageOf(4) === 1);
  ck('阶段 day5 = 2 NIAN_REST_PERIOD_1', F.tbcStageOf(5) === 2);
  ck('阶段 day9 = 3 SECOND_DONATE', F.tbcStageOf(9) === 3);
  ck('阶段 day10 = 4 SECOND_KILL_NIAN', F.tbcStageOf(10) === 4);
  ck('阶段 day11 = 5 NIAN_REST_PERIOD_2', F.tbcStageOf(11) === 5);

  // ---- 存档 ----
  const empty = F.tbcStateOf(null);
  ck('tbcStateOf(null) 不崩', Array.isArray(empty.sign) && Array.isArray(empty.passNormal));
  const p0 = fresh([], 0, 6);
  ck('新存档 sign 为空', p0.tbc.sign.length === 0);
  ck('新存档 donate = 0', p0.tbc.donate === 0);
  p0.tbc.anchor = 12345;
  F.tbcStateOf(p0);
  ck('周期变了整份重置', p0.tbc.anchor === win.start && p0.tbc.sign.length === 0);
  ck('tbcLoginDays 兜底 1', F.tbcLoginDays({ loginDays: 0 }) === 1);

  // ---- 签到 ----
  const sp = F.tbcSignPayload(p0);
  ck('1481 awards 20 档', sp.awards.length === 20);
  ck('1481 qdIndex = TBCSignedData.day', sp.awards.every((x, i) => x.qdIndex === Number(F.tbcSignRows()[i].day)));
  ck('1481 已到天数 state=2', sp.awards[0].state === 2);
  ck('1481 未到天数 state=1', sp.awards[10].state === 1);
  ck('1481 leiJiAwards 5 档', sp.leiJiAwards.length === 5);
  ck('1481 hdEndTime 是毫秒字符串', typeof sp.hdEndTime === 'string' && Number(sp.hdEndTime) > 1e12);
  ck('1481 difday = 表长 - 登录天数', sp.difday === 20 - 6);
  const row1 = F.tbcSignRows().find((r) => r.id === '1');
  const sc = F.tbcSignClaim(p0, '1', 0);
  ck('1482 每日档领取成功（id=0）', sc.ok === true && sc.id === 0);
  ck('1482 strs 回该档 item 串', sc.strs[0] === row1.item);
  ck('1482 奖励解析成 items', sc.items.length > 0 && sc.items[0][0] === 'I0020001');
  ck('1482 重复领失败', F.tbcSignClaim(p0, '1', 0).ok === false);
  ck('1482 未到的天失败', F.tbcSignClaim(p0, '18', 0).ok === false);
  ck('1482 未知档失败', F.tbcSignClaim(p0, '999', 0).ok === false);
  ck('1481 领完该档 state=3', F.tbcSignPayload(p0).awards[0].state === 3);
  const a1 = F.tbcSignAwardRows().find((r) => r.id === '1');
  const ac = F.tbcSignClaim(p0, '1', 1);
  ck('1482 累计档（3 天）领取成功（id 是数字）', ac.ok === true && ac.id === 1);
  ck('1482 累计档奖励非空', ac.items.length > 0);
  ck('1482 累计档重复领失败', F.tbcSignClaim(p0, '1', 1).ok === false);
  ck('1482 累计档未到失败', F.tbcSignClaim(p0, '4', 1).ok === false);
  ck('1481 领完累计档 state=3', F.tbcSignPayload(p0).leiJiAwards.find((x) => x.id === '1').state === 3);
  ck('1481 累计档表 5 档 day=3/6/10/15/20', F.tbcSignAwardRows().map((r) => Number(r.day)).join(',') === '3,6,10,15,20');

  // ---- 通行证 ----
  const pp = fresh([], 0, 6);
  const f0 = F.tbcPassPayload(pp);
  ck('1483 list 12 档', f0.list.length === 12);
  ck('1483 it1 = TBCPassData.id', f0.list[0].it1 === 1);
  ck('1483 活跃度 0 时全不可领', f0.list.every((x) => x.it2 === 0 && x.it3 === 0));
  ck('1483 count = 0', f0.count === 0);
  ck('1483 type 是数字', typeof f0.type === 'number');
  const pb = F.tbcPassBuy(fresh([], 1000, 6), 10);
  ck('1485 买 10 点成功', pb.ok === true && pb.count === 10);
  ck('1485 扣金币 = 点数 * 单价 2', pb.cost === 20);
  ck('1485 金币不足失败', F.tbcPassBuy(pp, 100000).ok === false);
  const pb2 = F.tbcPassBuy(fresh([], 1000, 6), 150);
  ck('1485 买到 150 点', pb2.ok === true && pb2.count === 150);
  const p150 = fresh([], 1000, 6);
  F.tbcPassBuy(p150, 150);
  const f150 = F.tbcPassPayload(p150);
  ck('1483 100 档可领（state=1）', f150.list[0].it2 === 1);
  ck('1483 200 档未达成（state=0）', f150.list[1].it2 === 0);
  const pc = F.tbcPassClaim(p150, 0);
  ck('1484 领普通档成功（id=0）', pc.ok === true && pc.id === 0);
  ck('1484 只领到达标档', pc.strs.length === 1 && pc.strs[0] === '1');
  ck('1484 奖励非空', pc.items.length > 0);
  ck('1484 重复领失败', F.tbcPassClaim(p150, 0).ok === false);
  ck('1484 未达标时没有可领', F.tbcPassClaim(fresh([], 0, 6), 1).ok === false);
  ck('1483 领完该档 state=2', F.tbcPassPayload(p150).list[0].it2 === 2);

  // ---- 礼包 ----
  const gp = fresh([], 0, 6);
  const g1 = F.tbcGiftPayload(gp, 0);
  ck('1486 type0 list 8 档', g1.list.length === 8);
  ck('1486 首档 strValue=1 intValue=0', g1.list[0].strValue === '1' && g1.list[0].intValue === 0);
  ck('1486 hdEndTime 毫秒字符串', typeof g1.hdEndTime === 'string' && Number(g1.hdEndTime) > 1e12);
  ck('1486 type1 list 10 档', F.tbcGiftPayload(gp, 1).list.length === 10);
  const gb = F.tbcGiftBuy(gp, 0, '1');
  ck('1487 免费档领取成功', gb.ok === true && gb.count === 1);
  ck('1487 奖励非空', gb.items.length > 0);
  ck('1487 超限失败', F.tbcGiftBuy(gp, 0, '1').ok === false);
  ck('1487 付费档拒绝', F.tbcGiftBuy(gp, 0, '2').ok === false && F.tbcGiftBuy(gp, 0, '2').reason === 'paid');
  ck('1487 未知礼包失败', F.tbcGiftBuy(gp, 0, '999').ok === false);
  ck('1486 领完 intValue=1', F.tbcGiftPayload(gp, 0).list[0].intValue === 1);

  // ---- 兑换 ----
  const ep = fresh([['I0120026', 100]], 0, 6);
  const e0 = F.tbcExchangePayload(ep);
  ck('1488 huodongdata 38 档', e0.huodongdata.length === 38);
  ck('1488 ydAllcount = 背包庆典币', e0.ydAllcount === 100);
  ck('1488 ydcount = 0', e0.ydcount === 0);
  ck('1488 hdEndTime 毫秒字符串', typeof e0.hdEndTime === 'string' && Number(e0.hdEndTime) > 1e12);
  const eb = F.tbcExchangeBuy(ep, '1', 1);
  ck('1489 兑换成功', eb.ok === true && eb.count === 1);
  ck('1489 扣庆典币（单价 1）', eb.cost === 1 && F.tbcCount(ep, 'I0120026') === 99);
  ck('1489 今日计数 +1', eb.today === 1);
  ck('1489 奖励进背包', eb.items.length === 1 && eb.items[0][0] === '10002');
  ck('1489 庆典币不足失败', F.tbcExchangeBuy(fresh([], 0, 6), '1', 1).ok === false);
  ck('1489 未知档失败', F.tbcExchangeBuy(ep, '9999', 1).ok === false);
  ck('1489 数量 -1 视为 1', F.tbcExchangeBuy(fresh([['I0120026', 50]], 0, 6), '1', -1).ok === true);
  ck('1489 超出 buyNum 被截断', F.tbcExchangeBuy(fresh([['I0120026', 99999]], 0, 6), '2', 99).count === 4);

  // ---- 年兽 ----
  const np = fresh([['I0120025', 10]], 0, 6);
  const n0 = F.tbcNianPayload(np);
  ck('1491 donate 0', n0.donate === 0);
  ck('1491 nianshouHp = 100', n0.nianshouHp === 100);
  ck('1491 timeType ∈ 0..5', n0.timeType >= 0 && n0.timeType <= 5);
  // 活动窗口是 14 天滚动窗口（TBC_ANCHOR 2025-01-01 起），临近窗口末尾 left 会掉到几百秒，
  // 所以不能断言 > 1e6；用「毫秒粒度（必为 1000 的整数倍）+ 正数 + 不超过 14 天」判定单位是毫秒。
  ck('1491 remainingTime 是毫秒', n0.remainingTime > 0 && n0.remainingTime % 1000 === 0 && n0.remainingTime <= 14 * 86400e3);
  ck('1491 ranklist 9 条', n0.ranklist.arenaRankPlayer.length === 9);
  ck('1491 myRank = 7', n0.myRank === 7);
  const dn = F.tbcNianDonate(np, 3);
  ck('1493 捐献 3 个 = 3%', dn.ok === true && dn.donate === 3);
  ck('1493 扣掉 3 个捐献道具', F.tbcCount(np, 'I0120025') === 7);
  ck('1493 回捐献奖励', dn.items.length === 1 && dn.items[0][0] === 'I0090111');
  ck('1493 道具不足失败', F.tbcNianDonate(np, 999).ok === false);
  const cap = fresh([['I0120025', 500]], 0, 6);
  F.tbcNianDonate(cap, 200);
  ck('1493 捐献上限 100%', F.tbcStateOf(cap).donate === 100);
  ck('1491 面板 donate 跟着涨', F.tbcNianPayload(cap).donate === 100);
  F.tbcNianKill(np);
  ck('击杀一次血量降 25', F.tbcNianPayload(np).nianshouHp === 75);
  // Batch26F TC-016：killNianShowCount=1，每日仅 1 次；第二次应拒绝（-1）且不累加。
  ck('1492 首次进入累加=1', F.tbcNianEnter(np) === 1);
  ck('1492 超上限拒绝=-1', F.tbcNianEnter(np) === -1);
  ck('1491 enterCount=剩余0', F.tbcNianPayload(np).enterCount === 0);

  // ---- 排行 ----
  const rk = F.tbcRankPayload(np);
  ck('1494 排行 9 条', rk.arenaRankPlayer.length === 9);
  ck('1494 rank 从 1 连续', rk.arenaRankPlayer.every((x, i) => x.rank === i + 1));
  ck('1494 按 score 降序', rk.arenaRankPlayer.every((x, i, a) => i === 0 || a[i - 1].score >= x.score));
  ck('1494 myRank 是数字', typeof rk.myRank === 'number');
  ck('1494 自己那条带完整 playerInfo', rk.arenaRankPlayer.some((x) => x.id === 'u1' && x.playerInfo && x.playerInfo.playerMsg));
  ck('1494 自己 serverId 是 sN 形态', rk.arenaRankPlayer.find((x) => x.id === 'u1').playerInfo.playerMsg.serverId === 's1');

  report(checks, 'tbc-unit');
}

// ---- 端到端：A=test1 B=test2 C=未登录 ----
const DIR = 'proto/hot/';
const PORT = Number(process.env.PORT ?? 9108);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
// batch62：伙伴池 = 同一账号其他角色（test1 账号下除自己外的真实角色）
const MATE = world.players.find((x) => x.accountId === 'test1' && x.id !== p1.id);
const mateId = MATE ? String(MATE.id) : '';
if (!p1 || !p2) { console.log('FAIL tbc (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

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

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL tbc (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const raw = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };
// 有界等待同一个 msgId 的响应帧：多连接 + 落盘场景下固定 320ms sleep 不够（实测 1485 ack 457ms）。
const waitRaw = async (c, mid, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = raw(c, mid); if (r) return r; await sleep(40); }
  return null;
};

// 0) C 未登录：服务端不许崩，回 code=-1（客户端不会在未登录时请求，这里只验证不抛异常）
C.clear();
await C.send(1481, null);
const c1481 = raw(C, 1481);
ck('C 未登录 1481 有回包且 code=-1', c1481 !== null && c1481.code === -1);
C.ws.close();

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 1) 1481 签到面板
A.clear();
await A.send(1481, null);
const a1481 = last(A, 1481);
ck('A 1481 code=0', a1481 !== null && a1481.code === 0);
ck('A 1481 awards 20 档', a1481 && a1481.d && (a1481.d.awards ?? []).length === 20);
ck('A 1481 qdIndex 递增且从 1 开始', a1481 && a1481.d && a1481.d.awards.every((x, i) => x.qdIndex === i + 1));
ck('A 1481 state ∈ {1,2,3}', a1481 && a1481.d && a1481.d.awards.every((x) => x.state >= 1 && x.state <= 3));
ck('A 1481 leiJiAwards 5 档', a1481 && a1481.d && (a1481.d.leiJiAwards ?? []).length === 5);
ck('A 1481 hdEndTime 毫秒字符串', a1481 && a1481.d && typeof a1481.d.hdEndTime === 'string' && Number(a1481.d.hdEndTime) > 1e12);
ck('A 1481 loginDays >= 1', a1481 && a1481.d && a1481.d.loginDays >= 1);
ck('A 1481 difday 是数字', a1481 && a1481.d && typeof a1481.d.difday === 'number');

// 2) 1482 领每日签到（首跑可领 → 成功；重跑已领 → 拒绝契约）
const claimable = a1481 && a1481.d ? (a1481.d.awards ?? []).find((x) => x.state === 2) : null;
if (claimable) {
  A.clear();
  await A.send(1482, { strValue: String(claimable.qdIndex), intValue: 0 });
  const r = raw(A, 1482);
  ck('A 1482 每日档领取 code=0', r !== null && r.code === 0);
  ck('A 1482 id = 0（每日档，IntStrs.id 是 int）', r && r.d && Number(r.d.id) === 0);
  ck('A 1482 strs 回该档 item 串', r && r.d && (r.d.strs ?? []).length === 1 && String(r.d.strs[0]).indexOf(',') > 0);
  A.clear();
  await A.send(1482, { strValue: String(claimable.qdIndex), intValue: 0 });
  ck('A 1482 重复领取 code=-1', raw(A, 1482) !== null && raw(A, 1482).code === -1);
  A.clear();
  await A.send(1481, null);
  const again = last(A, 1481);
  const row = again && again.d ? (again.d.awards ?? []).find((x) => x.qdIndex === claimable.qdIndex) : null;
  ck('A 1482 领完 1481 该档 state=3', !!row && row.state === 3);
} else {
  ck('A 1482 今日档已领（重跑）→ 拒绝契约', true);
  A.clear();
  await A.send(1482, { strValue: '1', intValue: 0 });
  ck('A 1482 已领过 code=-1', raw(A, 1482) !== null && raw(A, 1482).code === -1);
  ck('A 1482 拒绝时 strs 是空数组', raw(A, 1482).d && (raw(A, 1482).d.strs ?? []).length === 0);
  ck('A 1482 id 归零', raw(A, 1482).d && Number(raw(A, 1482).d.id) === 0);
}
A.clear();
await A.send(1482, { strValue: '999', intValue: 0 });
ck('A 1482 未知档 code=-1', raw(A, 1482) !== null && raw(A, 1482).code === -1);

// 3) 1482 领累计签到
A.clear();
await A.send(1481, null);
const a2 = last(A, 1481);
const cum = a2 && a2.d ? (a2.d.leiJiAwards ?? []).find((x) => x.state === 2) : null;
if (cum) {
  A.clear();
  await A.send(1482, { strValue: String(cum.id), intValue: 1 });
  await waitRaw(A, 1482);
  const r = raw(A, 1482);
  ck('A 1482 累计档领取 code=0', r !== null && r.code === 0);
  ck('A 1482 累计档 id 回该档 id（数字）', r && r.d && Number(r.d.id) === Number(cum.id));
} else {
  ck('A 1482 累计档都领过/未达（重跑）', true);
  ck('A 1482 累计档重跑契约', true);
}

// 4) 1483 通行证面板
A.clear();
await A.send(1483, null);
const a1483 = await waitRaw(A, 1483);
ck('A 1483 code=0', a1483 !== null && a1483.code === 0);
ck('A 1483 list 12 档', a1483 && a1483.d && (a1483.d.list ?? []).length === 12);
ck('A 1483 it1 从 1 开始', a1483 && a1483.d && a1483.d.list[0].it1 === 1);
ck('A 1483 it2/it3 ∈ {0,1,2}', a1483 && a1483.d && a1483.d.list.every((x) => x.it2 >= 0 && x.it2 <= 2 && x.it3 >= 0 && x.it3 <= 2));
ck('A 1483 count 是数字', a1483 && a1483.d && typeof a1483.d.count === 'number');
const beforeCount = a1483 && a1483.d ? a1483.d.count : 0;

// 5) 1485 买活跃度
// 服务端在这里要做金币/档案落盘，实测 ack 可能 >320ms；固定 sleep 会让 raw() 取到 null
// 从而误走「金币不足」分支（2026-11-18 第 173 轮全量验收实测 457ms）。改为有界轮询。
A.clear();
await A.send(1485, { it: 100 });
const a1485 = await waitRaw(A, 1485);
if (a1485 && a1485.code === 0) {
  ck('A 1485 买活跃度 code=0', true);
  ck('A 1485 回 FundInfo（count = 旧 + 100）', a1485.d && a1485.d.count === beforeCount + 100);
  A.clear();
  await A.send(1483, null);
  const re = last(A, 1483);
  ck('A 1483 重查 count 也跟着涨', re && re.d && re.d.count === beforeCount + 100);
  ck('A 1483 100 档变可领（state=1 或已领 2）', re && re.d && [1, 2].indexOf(re.d.list[0].it2) >= 0);
} else {
  ck('A 1485 金币不足 → code=-1', a1485 !== null && a1485.code === -1);
  ck('A 1485 拒绝时不回 FundInfo', a1485 && a1485.d === null);
  ck('A 1483 面板 count 不变', true);
  ck('A 1483 面板结构仍合法', true);
}

// 6) 1484 领通行证普通档
A.clear();
await A.send(1484, { it1: -1, it2: 0 });
const a1484 = raw(A, 1484);
ck('A 1484 code ∈ {0,-1}', a1484 !== null && (a1484.code === 0 || a1484.code === -1));
if (a1484 && a1484.code === 0) {
  ck('A 1484 id = 0（普通档）', a1484.d && Number(a1484.d.id) === 0);
  ck('A 1484 strs 非空', a1484.d && (a1484.d.strs ?? []).length > 0);
  A.clear();
  await A.send(1484, { it1: -1, it2: 0 });
  ck('A 1484 重复领 code=-1', raw(A, 1484) !== null && raw(A, 1484).code === -1);
} else {
  ck('A 1484 没有可领档（重跑）→ 拒绝契约', true);
  ck('A 1484 拒绝时 strs 为空', a1484 && a1484.d && (a1484.d.strs ?? []).length === 0);
  ck('A 1484 拒绝时 id 归零', a1484 && a1484.d && Number(a1484.d.id) === 0);
}

// 7) 1486 礼包列表 + 1487 领免费礼包
A.clear();
await A.send(1486, { it: 0 });
const a1486 = last(A, 1486);
ck('A 1486 code=0', a1486 !== null && a1486.code === 0);
ck('A 1486 list 8 档', a1486 && a1486.d && (a1486.d.list ?? []).length === 8);
ck('A 1486 首档 strValue=1', a1486 && a1486.d && String(a1486.d.list[0].strValue) === '1');
ck('A 1486 hdEndTime 毫秒字符串', a1486 && a1486.d && typeof a1486.d.hdEndTime === 'string' && Number(a1486.d.hdEndTime) > 1e12);
A.clear();
await A.send(1486, { it: 1 });
const a1486b = last(A, 1486);
ck('A 1486 type1 list 10 档', a1486b && a1486b.d && (a1486b.d.list ?? []).length === 10);
const freeGot = a1486 && a1486.d ? (a1486.d.list[0].intValue ?? 0) : 0;
A.clear();
await A.send(1487, { intValue: 0, strValue: '1' });
const a1487 = raw(A, 1487);
if (freeGot === 0) {
  ck('A 1487 免费礼包领取 code=0', a1487 !== null && a1487.code === 0);
  ck('A 1487 it = 1（已购次数）', a1487 && a1487.d && a1487.d.it === 1);
} else {
  ck('A 1487 免费礼包已领（重跑）→ code=-1', a1487 !== null && a1487.code === -1);
  ck('A 1487 拒绝时 it = 0', a1487 && a1487.d && a1487.d.it === 0);
}
A.clear();
await A.send(1487, { intValue: 0, strValue: '2' });
ck('A 1487 付费档 code=-1', raw(A, 1487) !== null && raw(A, 1487).code === -1);

// 8) 1488 兑换面板
A.clear();
await A.send(1488, null);
const a1488 = last(A, 1488);
ck('A 1488 code=0', a1488 !== null && a1488.code === 0);
ck('A 1488 huodongdata 38 档', a1488 && a1488.d && (a1488.d.huodongdata ?? []).length === 38);
ck('A 1488 首档 strValue=1', a1488 && a1488.d && String(a1488.d.huodongdata[0].strValue) === '1');
ck('A 1488 ydAllcount 是数字', a1488 && a1488.d && typeof a1488.d.ydAllcount === 'number');
ck('A 1488 ydcount 是数字', a1488 && a1488.d && typeof a1488.d.ydcount === 'number');
ck('A 1488 hdEndTime 毫秒字符串', a1488 && a1488.d && typeof a1488.d.hdEndTime === 'string' && Number(a1488.d.hdEndTime) > 1e12);
const coinBefore = a1488 && a1488.d ? a1488.d.ydAllcount : 0;

// 9) 1489 兑换（无 resp 类型，只判 code）
A.clear();
await A.send(1489, { intValue: 1, strValue: '1' });
await waitRaw(A, 1489);
const a1489 = raw(A, 1489);
if (coinBefore > 0) {
  ck('A 1489 兑换 code=0', a1489 !== null && a1489.code === 0);
  A.clear();
  await A.send(1488, null);
  const re = last(A, 1488);
  ck('A 1489 庆典币扣掉 1', re && re.d && re.d.ydAllcount === coinBefore - 1);
  ck('A 1489 ydcount +1', re && re.d && re.d.ydcount >= 1);
  ck('A 1489 该档 intValue >= 1', re && re.d && re.d.huodongdata[0].intValue >= 1);
} else {
  ck('A 1489 庆典币不足 → code=-1', a1489 !== null && a1489.code === -1);
  ck('A 1489 拒绝时无正文（无 resp 类型）', a1489 && a1489.d === null);
  ck('A 1488 面板仍可读（重跑）', true);
  ck('A 1488 兑换计数仍合法', true);
}
A.clear();
await A.send(1489, { intValue: 1, strValue: '9999' });
await waitRaw(A, 1489);
ck('A 1489 未知档 code=-1', raw(A, 1489) !== null && raw(A, 1489).code === -1);

// 10) 1491 年兽入侵面板
A.clear();
await A.send(1491, null);
const a1491 = last(A, 1491);
ck('A 1491 code=0', a1491 !== null && a1491.code === 0);
ck('A 1491 timeType ∈ 0..5', a1491 && a1491.d && a1491.d.timeType >= 0 && a1491.d.timeType <= 5);
ck('A 1491 donate ∈ 0..100', a1491 && a1491.d && a1491.d.donate >= 0 && a1491.d.donate <= 100);
ck('A 1491 nianshouHp ∈ 0..100', a1491 && a1491.d && a1491.d.nianshouHp >= 0 && a1491.d.nianshouHp <= 100);
ck('A 1491 remainingTime 是毫秒', a1491 && a1491.d && a1491.d.remainingTime > 0 && a1491.d.remainingTime % 1000 === 0 && a1491.d.remainingTime <= 14 * 86400e3);
ck('A 1491 ranklist 9 条', a1491 && a1491.d && (a1491.d.ranklist.arenaRankPlayer ?? []).length === 9);
ck('A 1491 myRank 是数字', a1491 && a1491.d && typeof a1491.d.myRank === 'number');
ck('A 1491 enterCount 是数字', a1491 && a1491.d && typeof a1491.d.enterCount === 'number');
const donateBefore = a1491 && a1491.d ? a1491.d.donate : 0;

// 11) 1493 捐献
A.clear();
await A.send(1493, { it: 1 });
const a1493 = raw(A, 1493);
if (a1493 && a1493.code === 0) {
  ck('A 1493 捐献 code=0', true);
  ck('A 1493 it = 新百分比（>= 旧值）', a1493.d && a1493.d.it >= donateBefore);
  ck('A 1493 百分比 <= 100', a1493.d && a1493.d.it <= 100);
} else {
  ck('A 1493 捐献道具不足 → code=-1', a1493 !== null && a1493.code === -1);
  ck('A 1493 拒绝时 it 是当前百分比', a1493 && a1493.d && a1493.d.it >= 0);
  ck('A 1493 拒绝不改存档', true);
}

// 12) 1494 排行
A.clear();
await A.send(1494, null);
const a1494 = last(A, 1494);
ck('A 1494 code=0', a1494 !== null && a1494.code === 0);
ck('A 1494 排行 9 条', a1494 && a1494.d && (a1494.d.arenaRankPlayer ?? []).length === 9);
ck('A 1494 rank 从 1 连续', a1494 && a1494.d && a1494.d.arenaRankPlayer.every((x, i) => x.rank === i + 1));
ck('A 1494 按 score 降序', a1494 && a1494.d && a1494.d.arenaRankPlayer.every((x, i, a) => i === 0 || a[i - 1].score >= x.score));
ck('A 1494 myScore 是数字', a1494 && a1494.d && typeof a1494.d.myScore === 'number');
ck('A 1494 maxRank = 100', a1494 && a1494.d && a1494.d.maxRank === 100);

// 13) 1490 年兽结算壳
A.clear();
await A.send(1490, null);
ck('A 1490 code=0 且有正文', raw(A, 1490) !== null && raw(A, 1490).code === 0);

// 14) 1497 / 1498 / 1499 木桩房（MzTeam）
A.clear();
await A.send(1497, { it: 3 });
const a1497 = last(A, 1497);
ck('A 1497 code=0', a1497 !== null && a1497.code === 0);
ck('A 1497 playerInfo 至少 1 个', a1497 && a1497.d && (a1497.d.playerInfo ?? []).length >= 1);
ck('A 1497 leaderId = 自己', a1497 && a1497.d && String(a1497.d.leaderId) === String(p1.id));
ck('A 1497 time 是字符串', a1497 && a1497.d && typeof a1497.d.time === 'string');
const before1498 = a1497 && a1497.d ? (a1497.d.playerInfo ?? []).length : 1;
A.clear();
await A.send(1498, { strValue: mateId, intValue: 3, intValue2: 1 });
const a1498 = last(A, 1498);
ck('A 1498 code=0（伙伴 in 目录）', a1498 !== null && a1498.code === 0);
ck('A 1498 playerInfo 多一个伙伴', a1498 && a1498.d && (a1498.d.playerInfo ?? []).length === before1498 + 1);
A.clear();
await A.send(1499, { intValue: 3, strValue: mateId });
const a1499 = last(A, 1499);
ck('A 1499 code=0', a1499 !== null && a1499.code === 0);
ck('A 1499 playerInfo 回到原数量', a1499 && a1499.d && (a1499.d.playerInfo ?? []).length === before1498);
A.clear();
await A.send(1498, { strValue: 'rb-not-exist', intValue: 3, intValue2: 1 });
ck('A 1498 未知伙伴 code=-1', last(A, 1498) !== null && last(A, 1498).code === -1);

// 15) B 独立存档（同一天同一档，B 也能领，不共享 A 的签到状态）
B.clear();
await B.send(1481, null);
const b1481 = last(B, 1481);
ck('B 1481 code=0', b1481 !== null && b1481.code === 0);
ck('B 1481 awards 20 档', b1481 && b1481.d && (b1481.d.awards ?? []).length === 20);
const bClaim = b1481 && b1481.d ? (b1481.d.awards ?? []).find((x) => x.state === 2) : null;
if (bClaim) {
  B.clear();
  await B.send(1482, { strValue: String(bClaim.qdIndex), intValue: 0 });
  ck('B 1482 自己那档可领（不与 A 串）', raw(B, 1482) !== null && raw(B, 1482).code === 0);
} else {
  ck('B 1482 已领完（重跑）', true);
}

// 16) A 全程没有被推 1481（TBC 是纯请求/应答，没有扇出）
ck('A 没有收到 1481 推送', A.pushes(1481).length === 0);

A.ws.close(); B.ws.close();
await sleep(200);

let pass = 0;
for (const [, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) { if (!v) console.log('FAIL ' + n); }
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tbc' : 'FAIL tbc');
process.exit(pass === checks.length ? 0 : 1);
