// tools/check-smbz.mjs - 第 90 轮 / 第 17 轮：神秘宝藏（HOT 表 1281-1289）
// 用法：
//   node tools/check-smbz.mjs --unit          纯逻辑单测 server/src/modules/shop/smbz.ts（不起服务）
//   PROTO_DIR=hot PORT=9108 node tools/check-smbz.mjs
// 断言依据（client-hot bundle 里抠出来的消费者）：
//   ShenMiBaoZangManager -> 进界面连发 1288{str:'shenmibaozang_huodong'} / 1281 / 1283 / 1286；
//                           红点依赖 1281.awards[].state==2、1283.ydAllcount>0、
//                           1286.list 里 currPrice==0 && it2==1（所以 it2 只能是 1/2，免费档必须能被识别）。
//   SMBZSignedView       -> QDInfo.awards[].qdIndex = SMBZSignedData.day，state 2 可领 / 3 已领；
//                           领奖 1282{strValue:SMBZSignedData.id} 回 IntStrs.strs，客户端拿 strs 反查 item。
//   SMBZExchangeView     -> 1283 NewYearInfo.ydAllcount=背包兑换币、huodongdata[].strValue=兑换 id / intValue=已购；
//                           买 1284{intValue:数量, strValue:id}，HOT 表没有 resp 类型，只能从原始帧读 code。
//   SMBZGiftView         -> 1286 Accepttask.list[].it1=SMBZGiftData.id（int）、it2 1 可领/2 已领；
//                           免费档发 1287{it:id}，付费档走充值不发这个号。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const SEPS = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const smbzRowsAll = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPS).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPS);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};
const smbzRowsVer0 = () => smbzRowsAll('SMBZExchangeData').filter((r) => String(r.verNum ?? '0') === '0');
/** 神秘宝藏窗口终点（秒）= shenmibaozang_huodong 与 shenmibaozang_duihuan 的 endtime 较大者（与 smbzOpenState 同口径）。 */
const smbzEndSec = () => {
  const rows = smbzRowsAll('activityOpenTimeData');
  return Math.max(0, ...['shenmibaozang_huodong', 'shenmibaozang_duihuan'].map((id) =>
    Number(rows.find((r) => String(r.id ?? '') === id)?.endtime ?? 0) || 0));
};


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
  const F = await import('../server/src/modules/shop/smbz.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mkP = (items, gold) => ({
    id: 'u1', name: '记录者', lv: 30, vocation: 1, sex: 1, race: 1, gold: gold ?? 0,
    items: (items ?? []).map((i, k) => ({ tempId: i[0], count: i[1], uuid: 'u' + k, bag: 0, slot: k })),
    equips: [], skills: [],
  });
  const fresh = (items, gold) => { const p = mkP(items, gold); F.smbzStateOf(p); return p; };

  // ---- 配置表 ----
  ck('签到表 ver0 只有 3 档', F.smbzSignRows().length === 3);
  ck('签到表过滤掉 ver1 的 1001', !F.smbzSignRows().some((r) => r.id === '1001'));
  // P6-2：官方 1.0.486 把 SMBZExchangeData 从 32 行扩到 64 行（ver0 16→32），改为与表一致 + 钉 486 值。
  ck('兑换表 = SMBZExchangeData ver0 行数', F.smbzExchangeRows().length === smbzRowsVer0().length);
  ck('兑换表 ver0 32 档（1.0.486 官方）', F.smbzExchangeRows().length === 32, F.smbzExchangeRows().length);
  ck('礼包表 ver0 20 档', F.smbzGiftRows().length === 20);
  ck('兑换币 = I0120017', F.smbzCoinId() === 'I0120017');
  ck('版本号固定 0', F.smbzVerNum() === 0);
  ck('activeName = 神秘宝藏', F.smbzConst('activeName') === '神秘宝藏');
  ck('liBaoName 非空', F.smbzConst('liBaoName').length > 0);
  const it = F.smbzItems('I0120017,5;I0010007,2;10004,50');
  ck('smbzItems 解析三段', it.length === 3 && it[0][0] === 'I0120017' && it[0][1] === 5);
  ck('smbzItems 虚拟货币段', it[2][0] === '10004' && it[2][1] === 50);
  ck('smbzItems 乘数量', F.smbzItems('I0120017,5', 3)[0][1] === 15);
  ck('smbzItems 空串为空', F.smbzItems('').length === 0 && F.smbzItems(undefined).length === 0);
  ck('签到行 1 的 day=1', F.smbzSignRow('1').day === '1');
  ck('兑换行 999 不存在', F.smbzExchangeRow('999') === undefined);
  ck('礼包 2 是付费档（currPrice=6）', Number(F.smbzGiftRow('2').currPrice) === 6);
  ck('礼包 1 是免费档', Number(F.smbzGiftRow('1').currPrice) === 0);

  // ---- 活动窗口 ----
  const o = F.smbzOpenState();
  // P6-2：官方 1.0.486 的 activityOpenTimeData 改了神秘宝藏窗口终点，断言改为读配置表。
  ck('窗口终点 = activityOpenTimeData 兑换 endtime 秒', o.end === smbzEndSec());
  ck('act/ex 只能是 0 或 1', [0, 1].includes(o.act) && [0, 1].includes(o.ex));
  ck('2026-11 已过窗口期（诚实回 0）', Date.now() / 1000 > 1780000000 ? o.act === 0 && o.ex === 0 : true);
  const op = F.smbzOpenPayload();
  ck('1285 载荷是 it1/it2 数字', typeof op.it1 === 'number' && typeof op.it2 === 'number');

  // ---- 存档 ----
  const nil = F.smbzStateOf(null);
  ck('smbzStateOf(null) 不崩且给默认值', Array.isArray(nil.sign) && typeof nil.gift === 'object' && nil.today === 0);
  const p0 = fresh([['I0120017', 1000]]);
  ck('新存档 ver=0', p0.smbz.ver === 0);
  ck('新存档 sign 为空', p0.smbz.sign.length === 0);
  p0.smbz.ver = 7;
  F.smbzStateOf(p0);
  ck('版本变了整份重置', p0.smbz.ver === 0 && p0.smbz.sign.length === 0);
  p0.smbz.day = '2000-01-01'; p0.smbz.today = 9;
  F.smbzStateOf(p0);
  ck('跨日清今日计数', p0.smbz.today === 0);

  // ---- 签到 ----
  const sp = F.smbzSignPayload(p0);
  ck('1281 awards 3 档', sp.awards.length === 3);
  ck('1281 qdIndex = day', sp.awards.map((x) => x.qdIndex).join(',') === '1,2,3');
  ck('1281 首档可领 state=2', sp.awards[0].state === 2);
  ck('1281 未到天数 state=1', sp.awards[1].state === 1 && sp.awards[2].state === 1);
  ck('1281 loginDays=0 difday=3', sp.loginDays === 0 && sp.difday === 3);
  ck('1281 hdEndTime 是毫秒字符串', typeof sp.hdEndTime === 'string' && Number(sp.hdEndTime) > 1e12);
  ck('1281 leiJiAwards 是空数组', Array.isArray(sp.leiJiAwards) && sp.leiJiAwards.length === 0);
  const c1 = F.smbzSignClaim(p0, '1');
  ck('1282 首档领取成功', c1.ok === true);
  ck('1282 strs 回该档 id', c1.strs.length === 1 && c1.strs[0] === '1');
  ck('1282 id 恒 0（IntStrs.id 是 int）', c1.id === 0);
  ck('1282 奖励解析非空', c1.items.length >= 2 && c1.items[0][0] === 'I0120017');
  ck('1282 重复领失败', F.smbzSignClaim(p0, '1').ok === false);
  ck('1282 跳天领失败（day3 在 day2 之前）', F.smbzSignClaim(p0, '3').ok === false);
  ck('1282 未知档失败', F.smbzSignClaim(p0, '999').ok === false);
  ck('1281 领完首档 state=3', F.smbzSignPayload(p0).awards[0].state === 3);
  ck('1281 领完首档后第二档可领', F.smbzSignPayload(p0).awards[1].state === 2);
  ck('1282 第二档领取成功', F.smbzSignClaim(p0, '2').ok === true);
  ck('1282 第三档领取成功', F.smbzSignClaim(p0, '3').ok === true);
  ck('1281 三档全领 loginDays=3', F.smbzSignPayload(p0).loginDays === 3);

  // ---- 兑换 ----
  const ep = F.smbzExchangePayload(p0, 500);
  ck('1283 huodongdata = 兑换表行数', ep.huodongdata.length === F.smbzExchangeRows().length);
  ck('1283 strValue = 兑换 id', ep.huodongdata[0].strValue === '1');
  ck('1283 intValue = 已购次数（0）', ep.huodongdata.every((x) => x.intValue === 0));
  ck('1283 ydAllcount = 传进来的币数', ep.ydAllcount === 500);
  ck('1283 ydcount = 今日已换', ep.ydcount === 0);
  ck('1283 hdEndTime 毫秒字符串', typeof ep.hdEndTime === 'string' && Number(ep.hdEndTime) > 1e12);
  // P6-2：原来写死 id='9'（1.0.482 是 currPrice=1/buyNum=100 的史诗升星石），
  // 官方 1.0.486 把 id 9 换成 currPrice=300/buyNum=1 的大力神杯·长弓，写死的样本会失真。
  // 改为从表里现挑：单价最低且 buyNum>=3 的一档做「多买」样本，扣费/次数/放大全部按该行算。
  const exRows = F.smbzExchangeRows();
  const cheapRow = exRows.slice().sort((a, b) => Number(a.currPrice) - Number(b.currPrice))[0];
  const sample = exRows.find((r) => Number(r.buyNum) >= 3) ?? cheapRow;
  const sId = String(sample.id);
  const sPrice = Number(sample.currPrice);
  const b1 = F.smbzExchangeBuy(p0, sId, 2, sPrice * 10);
  ck(`1284 兑 2 个成功（样本 ${sId}，单价 ${sPrice}）`, b1.ok === true);
  ck('1284 扣费 = currPrice * 数量', b1.cost === sPrice * 2);
  ck('1284 已购次数 = 2', b1.count === 2);
  ck('1284 奖励按数量放大', b1.items.length > 0 && b1.items[0][1] >= 2);
  const b2 = F.smbzExchangeBuy(p0, sId, 1, sPrice * 10);
  ck('1284 再兑 1 个累加', b2.ok === true && b2.count === 3);
  ck('1283 面板回显已购 3', F.smbzExchangePayload(p0, sPrice * 10).huodongdata.find((x) => x.strValue === sId).intValue === 3);
  ck('1283 今日计数累加 3', F.smbzExchangePayload(p0, sPrice * 10).ydcount === 3);
  const b3 = F.smbzExchangeBuy(p0, sId, 5, 2);
  ck('1284 币不足失败', b3.ok === false && b3.reason === 'no-coin');
  // cost 是「总价 = currPrice × 数量」（见 smbz.ts:232），不是数量本身；样本单价随表变，按 sPrice 算。
  ck('1284 币不足时 cost 是需要的总价', b3.cost === sPrice * 5, b3.cost);
  const b4 = F.smbzExchangeBuy(p0, '999', 1, 100);
  ck('1284 未知 id 失败', b4.ok === false && b4.reason === 'bad-id');
  const b5 = F.smbzExchangeBuy(p0, sId, 0, sPrice * 10);
  ck('1284 数量 0 当 1 个', b5.ok === true && b5.cost === sPrice);
  const b6 = F.smbzExchangeBuy(p0, '1', 10, 100000);
  ck('1284 超过 buyNum 按剩余截断', b6.ok === true && b6.count === 1 && b6.cost === 500);
  const b7 = F.smbzExchangeBuy(p0, '1', 1, 100000);
  ck('1284 买满后 sold-out', b7.ok === false && b7.reason === 'sold-out');

  // ---- 礼包 ----
  const gp = F.smbzGiftPayload(p0);
  ck('1286 list 20 档', gp.list.length === 20);
  ck('1286 it1 是数字 id', gp.list.every((x) => typeof x.it1 === 'number' && x.it1 > 0));
  ck('1286 未领档 it2=1', gp.list.every((x) => x.it2 === 1));
  ck('1286 status=0 且带活动 key', gp.status === 0 && typeof gp.id === 'string' && gp.id.length > 0);
  ck('1287 免费档领取成功', F.smbzGiftClaim(p0, 1).ok === true);
  ck('1287 免费档奖励非空', F.smbzGiftClaim(p0, 3).items.length > 0);
  ck('1287 重复领失败', F.smbzGiftClaim(p0, 1).ok === false);
  ck('1287 付费档拒绝', F.smbzGiftClaim(p0, 2).ok === false);
  ck('1287 未知 id 拒绝', F.smbzGiftClaim(p0, 9999).ok === false);
  ck('1286 领完回显 it2=2', F.smbzGiftPayload(p0).list.find((x) => x.it1 === 1).it2 === 2);
  ck('1286 付费档仍是 it2=1', F.smbzGiftPayload(p0).list.find((x) => x.it1 === 2).it2 === 1);

  // ---- 版本号 ----
  ck('1288 版本号 0', F.smbzVerPayload().it === 0);
  const vl = F.smbzVerListPayload();
  ck('1289 两个活动 key', vl.verNums.length === 2 && vl.verNums[0].strValue === 'shenmibaozang_huodong');
  ck('1289 兑换 key 存在', vl.verNums.some((x) => x.strValue === 'shenmibaozang_duihuan'));
  ck('1289 intValue 全是 0', vl.verNums.every((x) => x.intValue === 0));

  report(checks, 'smbz-unit');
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
if (!p1 || !p2) { console.log('FAIL smbz (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

// 礼包/兑换的本地配置（探针自己算免费档与价格，不依赖服务端实现）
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
const giftCfg = new Map(tbl('SMBZGiftData').filter((r) => Number(r.verNum) === 0).map((r) => [Number(r.id), Number(r.currPrice) || 0]));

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
  // F13①：固定 320ms 在登录积压时会漏读回帧（第 229 轮 acc17 的 1287 假红，实测回帧 478ms）。
  // 有 resp/req 类型的号按 uuid（或 uuid=0 广播）有界轮询；无类型号保留短 sleep。
  const send = async (id, o) => {
    const u = seq++;
    const hitCount = () => got.filter((x) => x.id === id && (x.uuid === u || x.uuid === 0)).length;
    const before = hitCount();
    ws.send(frame(id, u, enc(id, o)));
    if (!msgmap.resp[String(id)] && !msgmap.req[String(id)]) { await sleep(160); return u; }
    const t0 = Date.now();
    while (Date.now() - t0 < 3000 && !netError && hitCount() <= before) await sleep(30);
    return u;
  };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  const resps = (mid) => hits(mid).filter((x) => x.uuid !== 0);
  const pushes = (mid) => hits(mid).filter((x) => x.uuid === 0);
  return { tag, ws, send, clear, hits, resps, pushes, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL smbz (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const last = (c, mid) => { const h = c.resps(mid); return h.length ? h[h.length - 1] : null; };
const raw = (c, mid) => { const h = c.hits(mid).filter((x) => x.uuid !== 0); return h.length ? h[h.length - 1] : null; };

// 0) C 未登录：不许崩，回 code=-1
C.clear();
await C.send(1281, null);
const c1281 = raw(C, 1281);
ck('C 未登录 1281 有回包且 code=-1', c1281 !== null && c1281.code === -1);
C.ws.close();

await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);

// 1) 版本号
A.clear();
await A.send(1288, { str: 'shenmibaozang_huodong' });
const a1288 = last(A, 1288);
ck('A 1288 code=0', a1288 !== null && a1288.code === 0);
ck('A 1288 it=0（内容版本）', a1288 && a1288.d && Number(a1288.d.it) === 0);
A.clear();
await A.send(1289, null);
const a1289 = last(A, 1289);
ck('A 1289 code=0', a1289 !== null && a1289.code === 0);
ck('A 1289 verNums 两个 key', a1289 && a1289.d && (a1289.d.verNums ?? []).length === 2);
ck('A 1289 首项是活动 key', a1289 && a1289.d && (a1289.d.verNums ?? [])[0].strValue === 'shenmibaozang_huodong');

// 2) 1285 开关
A.clear();
await A.send(1285, null);
const a1285 = last(A, 1285);
ck('A 1285 code=0', a1285 !== null && a1285.code === 0);
ck('A 1285 it1/it2 ∈ {0,1}', a1285 && a1285.d && [0, 1].includes(Number(a1285.d.it1)) && [0, 1].includes(Number(a1285.d.it2)));

// 3) 签到面板
A.clear();
await A.send(1281, null);
const a1 = last(A, 1281);
ck('A 1281 code=0', a1 !== null && a1.code === 0);
ck('A 1281 awards 3 档', a1 && a1.d && (a1.d.awards ?? []).length === 3);
ck('A 1281 qdIndex 1..3', a1 && a1.d && (a1.d.awards ?? []).map((x) => x.qdIndex).join(',') === '1,2,3');
ck('A 1281 state ∈ {1,2,3}', a1 && a1.d && (a1.d.awards ?? []).every((x) => x.state >= 1 && x.state <= 3));
ck('A 1281 hdEndTime 毫秒字符串', a1 && a1.d && typeof a1.d.hdEndTime === 'string' && Number(a1.d.hdEndTime) > 1e12);
ck('A 1281 difday 是数字', a1 && a1.d && typeof a1.d.difday === 'number');
ck('A 1281 补推 1285', A.pushes(1285).length >= 1);

// 4) 跳天领取必须被拒（在真正领取之前测，否则前面的领取会把后面的天解锁）
const locked = a1 && a1.d ? (a1.d.awards ?? []).filter((x) => x.state === 1) : [];
if (locked.length) {
  A.clear();
  await A.send(1282, { strValue: String(locked[locked.length - 1].qdIndex), intValue: 0 });
  ck('A 1282 未解锁的日期 code=-1', raw(A, 1282) !== null && raw(A, 1282).code === -1);
} else {
  ck('A 1282 全部已解锁（重跑）→ 跳天用例跳过', true);
}

// 5) 领签到
const claimable = a1 && a1.d ? (a1.d.awards ?? []).find((x) => x.state === 2) : null;
if (claimable) {
  A.clear();
  await A.send(1282, { strValue: String(claimable.qdIndex), intValue: 0 });
  const r = raw(A, 1282);
  ck('A 1282 领取 code=0', r !== null && r.code === 0);
  ck('A 1282 strs 回该档 id', r && r.d && (r.d.strs ?? []).length === 1 && String(r.d.strs[0]) === String(claimable.qdIndex));
  ck('A 1282 id 归零（int32）', r && r.d && Number(r.d.id) === 0);
  A.clear();
  await A.send(1282, { strValue: String(claimable.qdIndex), intValue: 0 });
  ck('A 1282 重复领取 code=-1', raw(A, 1282) !== null && raw(A, 1282).code === -1);
  A.clear();
  await A.send(1281, null);
  const again = last(A, 1281);
  const row = again && again.d ? (again.d.awards ?? []).find((x) => x.qdIndex === claimable.qdIndex) : null;
  ck('A 1282 领完该档 state=3', !!row && row.state === 3);
} else {
  ck('A 1282 今日档已领（重跑）→ 拒绝契约', true);
  A.clear();
  await A.send(1282, { strValue: '1', intValue: 0 });
  ck('A 1282 已领过 code=-1', raw(A, 1282) !== null && raw(A, 1282).code === -1);
  ck('A 1282 拒绝时 strs 空', raw(A, 1282).d && (raw(A, 1282).d.strs ?? []).length === 0);
}
A.clear();
await A.send(1282, { strValue: '999', intValue: 0 });
ck('A 1282 未知档 code=-1', raw(A, 1282) !== null && raw(A, 1282).code === -1);

// 5) 兑换面板
A.clear();
await A.send(1283, null);
const a3 = last(A, 1283);
ck('A 1283 code=0', a3 !== null && a3.code === 0);
ck('A 1283 huodongdata = 兑换表行数（1.0.486 为 32）', a3 && a3.d && (a3.d.huodongdata ?? []).length === smbzRowsVer0().length);
ck('A 1283 strValue 是兑换 id', a3 && a3.d && typeof (a3.d.huodongdata ?? [])[0].strValue === 'string');
ck('A 1283 ydAllcount 是数字', a3 && a3.d && typeof a3.d.ydAllcount === 'number');
ck('A 1283 hdEndTime 毫秒字符串', a3 && a3.d && typeof a3.d.hdEndTime === 'string' && Number(a3.d.hdEndTime) > 1e12);
const coin0 = a3 && a3.d ? Number(a3.d.ydAllcount) : 0;

// 6) 兑换：最便宜的一档（id=9，单价 1，限购 100）兑 2 个
const bought9 = a3 && a3.d ? Number(((a3.d.huodongdata ?? []).find((x) => x.strValue === '9') ?? {}).intValue ?? 0) : 0;
if (coin0 >= 2 && bought9 <= 98) {
  A.clear();
  await A.send(1284, { intValue: 2, strValue: '9' });
  const r = raw(A, 1284);
  ck('A 1284 兑换 code=0', r !== null && r.code === 0);
  A.clear();
  await A.send(1283, null);
  const after = last(A, 1283);
  ck('A 1284 扣费 2 个兑换币', after && after.d && Number(after.d.ydAllcount) === coin0 - 2);
  const b9 = after && after.d ? Number(((after.d.huodongdata ?? []).find((x) => x.strValue === '9') ?? {}).intValue ?? 0) : -1;
  ck('A 1284 已购次数 +2', b9 === bought9 + 2);
  ck('A 1283 ydcount 同步 +2', after && after.d && Number(after.d.ydcount) === Number(a3.d.ydcount) + 2);
} else {
  A.clear();
  await A.send(1284, { intValue: 2, strValue: '9' });
  ck('A 1284 币不足/买满 → code=-1', raw(A, 1284) !== null && raw(A, 1284).code === -1);
}
A.clear();
await A.send(1284, { intValue: 1, strValue: '999' });
ck('A 1284 未知兑换 id → code=-1', raw(A, 1284) !== null && raw(A, 1284).code === -1);

// 7) 礼包列表
A.clear();
await A.send(1286, null);
const a6 = last(A, 1286);
ck('A 1286 code=0', a6 !== null && a6.code === 0);
ck('A 1286 list 20 档', a6 && a6.d && (a6.d.list ?? []).length === 20);
ck('A 1286 it1 是数字 id', a6 && a6.d && (a6.d.list ?? []).every((x) => typeof x.it1 === 'number' && x.it1 > 0));
ck('A 1286 it2 ∈ {1,2}', a6 && a6.d && (a6.d.list ?? []).every((x) => x.it2 === 1 || x.it2 === 2));
ck('A 1286 status=0 且带活动 key', a6 && a6.d && Number(a6.d.status) === 0 && typeof a6.d.id === 'string' && a6.d.id.length > 0);

// 8) 免费礼包领取 + 付费档拒绝
const freeOne = a6 && a6.d ? (a6.d.list ?? []).find((x) => x.it2 === 1 && (giftCfg.get(Number(x.it1)) ?? 1) === 0) : null;
if (freeOne) {
  A.clear();
  await A.send(1287, { it: freeOne.it1 });
  const r = raw(A, 1287);
  ck('A 1287 免费档领取 code=0', r !== null && r.code === 0);
  ck('A 1287 回 it = 礼包 id', r && r.d && Number(r.d.it) === Number(freeOne.it1));
  A.clear();
  await A.send(1287, { it: freeOne.it1 });
  ck('A 1287 重复领取 code=-1', raw(A, 1287) !== null && raw(A, 1287).code === -1);
  A.clear();
  await A.send(1286, null);
  const again = last(A, 1286);
  const row = again && again.d ? (again.d.list ?? []).find((x) => Number(x.it1) === Number(freeOne.it1)) : null;
  ck('A 1287 领完 1286 该档 it2=2', !!row && row.it2 === 2);
} else {
  ck('A 1287 免费档已全领（重跑）→ 拒绝契约', true);
  A.clear();
  await A.send(1287, { it: 1 });
  ck('A 1287 已领过 code=-1', raw(A, 1287) !== null && raw(A, 1287).code === -1);
}
const paidOne = a6 && a6.d ? (a6.d.list ?? []).find((x) => x.it2 === 1 && (giftCfg.get(Number(x.it1)) ?? 0) > 0) : null;
if (paidOne) {
  A.clear();
  await A.send(1287, { it: paidOne.it1 });
  ck('A 1287 付费档 code=-1', raw(A, 1287) !== null && raw(A, 1287).code === -1);
}
A.clear();
await A.send(1287, { it: 9999 });
ck('A 1287 未知礼包 code=-1', raw(A, 1287) !== null && raw(A, 1287).code === -1);

// 9) 跨连接隔离：A 的签到/礼包不写进 B，也不给 B 推 1281
await sleep(200);
B.clear();
await B.send(1281, null);
const b1 = last(B, 1281);
ck('B 1281 code=0', b1 !== null && b1.code === 0);
ck('B 1281 awards 3 档（与 A 独立）', b1 && b1.d && (b1.d.awards ?? []).length === 3);
ck('B 未收到 A 的 1281 推送', B.pushes(1281).length === 0);
B.clear();
await B.send(1283, null);
const b3 = last(B, 1283);
ck('B 1283 code=0 且 ydAllcount 独立', b3 !== null && b3.code === 0 && typeof b3.d.ydAllcount === 'number');

A.ws.close(); B.ws.close();
report(checks, 'smbz');
