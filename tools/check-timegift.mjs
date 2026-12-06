// tools/check-timegift.mjs - 第 176 轮 限时礼包 TimeGift 601/602/603/604 验证（只读、可复跑）
// 用法：
//   node tools/check-timegift.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-timegift.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

const SEPT = String.fromCharCode(96);
/** 按列名读 server/data/config/<name>.txt（缺表返回 []，不抛）。 */
const tgRows = (name) => {
  let txt = '';
  try { txt = readFileSync('server/data/config/' + name + '.txt', 'utf8'); } catch { return []; }
  const ls = txt.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim());
  const head = (ls[0] ?? '').split(SEPT).map((s) => s.trim());
  return ls.slice(2).map((line) => {
    const parts = line.split(SEPT);
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
};


const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fakePlayer(extra) {
  return Object.assign({
    id: 'p-tg', name: 'p-tg', lv: 52, vocation: 1, race: 1, sex: 1,
    hp: 100, mp: 100, items: [], skills: [], cards: {}, mounts: [], doneTasks: [],
  }, extra ?? {});
}

const tg = await import('../server/src/modules/recharge_gift/timegift.ts');

if (UNIT) {
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  // P6-2：官方 1.0.486 把 limitNormalGifData 从 4 行扩到 6 行、limitSpecialGifData 从 12 行扩到 16 行，
  // 断言改为「与表行数一致」+ 钉 486 官方值，判据不放宽。
  ck('普通礼包 = limitNormalGifData 行数', tg.tgNormalRows().length === tgRows('limitNormalGifData').length);
  ck('普通礼包 6 行（1.0.486 官方）', tg.tgNormalRows().length === 6, tg.tgNormalRows().length);
  ck('特殊礼包 = limitSpecialGifData 行数', tg.tgSpecialRows().length === tgRows('limitSpecialGifData').length);
  ck('特殊礼包 16 行（1.0.486 官方）', tg.tgSpecialRows().length === 16, tg.tgSpecialRows().length);
  ck('特惠礼包 6 行', tg.tgVotRows().length === 6);
  ck('普通首行 timeGift1001', tg.tgNormalRows()[0]?.id === 'timeGift1001');
  ck('普通首行 maxTime=3600', tg.tgNormalRows()[0]?.maxTime === 3600);
  ck('普通奖励非空', tg.tgNormalRows()[0].awards.length >= 1);
  const p = fakePlayer();
  const now = 1760000000000;
  // r362 Batch 18B：triggerCondition 求值后**不再全表下发**（旧断言「gift = 表行数」正是 bug 本身）。
  // 口径：F_ActivateCard 无台账恒 false；F_Timestamp 落在窗口内才发；F_PlayerLv 按 lv 门槛。
  const n1 = tg.tgNormalPayload(p, now);
  const ids1 = n1.gift.map((g) => g.id);
  ck('普通 payload 已按 triggerCondition 过滤（不再等于表行数）', n1.gift.length < tgRows('limitNormalGifData').length, ids1.join(','));
  ck('lv52 不命中 F_ActivateCard 行（timeGift1001/1002）', !ids1.includes('timeGift1001') && !ids1.includes('timeGift1002'), ids1.join(','));
  ck('lv52 + 窗口外不命中 timeGift1004/1006', !ids1.includes('timeGift1004') && !ids1.includes('timeGift1006'), ids1.join(','));
  ck('lv52 命中 F_PlayerLv 40 的 timeGift1003', ids1.includes('timeGift1003'), ids1.join(','));
  ck('lv52 命中 F_V1PlayerLv 1 的 timeGift1005', ids1.includes('timeGift1005'), ids1.join(','));
  const g1003 = n1.gift.find((g) => g.id === 'timeGift1003');
  ck('普通 timeGift1003 leftTime=86400（表 maxTime）', g1003?.leftTime === 86400, String(g1003?.leftTime));
  ck('普通 timeGift1003 status=0', g1003?.status === 0);
  // 新号硬门槛：lv<5 一条付费礼包都不下发（b17b §A 的修法 2）。
  const lv1 = fakePlayer({ lv: 1 });
  const nLv1 = tg.tgNormalPayload(lv1, now);
  const sLv1 = tg.tgSpecialPayload(lv1, now);
  ck('lv1 新号普通礼包为空', nLv1.gift.length === 0, JSON.stringify(nLv1.gift));
  ck('lv1 新号特殊礼包为空', sLv1.gift.length === 0, JSON.stringify(sLv1.gift));
  ck('lv1 新号登录载荷不带 normalGiftInfo/specialGiftInfo', Object.keys(tg.tgLoginPayloads(lv1, now)).length === 0, JSON.stringify(tg.tgLoginPayloads(lv1, now)));
  ck('lv1 新号 603/604 特惠礼包无按钮（intValue=2）', tg.tgVotInfo(lv1, now).intValue === 2);
  ck('lv1 新号领取被拒', tg.tgVotClaim(lv1, now).ok === false);
  // 时间窗内应命中（timeGift1004 的窗口 1767196800..1767283199 秒）
  const inWin = 1767200000000;
  const idsWin = tg.tgNormalPayload(fakePlayer({ lv: 6 }), inWin).gift.map((g) => g.id);
  ck('lv6 + 窗口内命中 timeGift1004', idsWin.includes('timeGift1004'), idsWin.join(','));
  ck('lv4 + 窗口内仍被新号门槛挡住 timeGift1004', !tg.tgNormalPayload(fakePlayer({ lv: 4 }), inWin).gift.map((g) => g.id).includes('timeGift1004'));
  // 第 234 轮：过期条目仍要下发（客户端 UI 靠 status==1 过滤页签，砍掉会丢「已结束」页），
  // 但 leftTime 必须是正值——LimitTimeGiftManager.onSetGiftData 在登录首帧按
  // `t.leftTime||t[0].leftTime` 排序，leftTime===0 会回落到 t[0]（普通礼包是对象 ⇒ undefined）
  // 并抛 TypeError，中断 S2C_4 后续的 doEnterMap / GlobalData.player 赋值 ⇒ 世界层永久空白。
  // timeGift1003 的 maxTime 是 86400 秒（不是 3600）——按表值越过去才进过期分支。
  const n2 = tg.tgNormalPayload(p, now + 90000 * 1000);
  // r362 Batch 18B：条件过滤后 timeGift1001（F_ActivateCard）根本不进名单，过期分支改用仍在名单里的
  // timeGift1003（F_PlayerLv 40，lv52 命中）验——判据不变：过期条目保留、status=1、leftTime 必须 >0。
  const g1003exp = (n2.gift ?? []).find((g) => g.id === 'timeGift1003');
  ck('过期条目仍下发（UI 靠 status 过滤）', !!g1003exp);
  ck('过期条目 status=1', g1003exp?.status === 1);
  ck('过期条目 leftTime>0（绕开客户端 || 回落）', (g1003exp?.leftTime ?? 0) > 0);
  // 非真空断言：先要求列表非空，再要求全员 leftTime>0，否则 [] .every() 恒真。
  ck('过期后普通名单非空', (n2.gift ?? []).length >= 1);
  ck('过期后全部下发条目 leftTime 必 > 0', (n2.gift ?? []).length >= 1 && n2.gift.every((g) => g.leftTime > 0));
  ck('未过期条目 leftTime 必 > 0', (tg.tgNormalPayload(p, now).gift ?? []).every((g) => g.leftTime > 0));
  // 特殊礼包同样必须覆盖过期分支：HOT 表 timeGift2005..2008 的 maxTime 只有 3600（1 小时就到期），
  // 是最常见的真机触发源，之前单测只测了普通礼包，等于漏掉一半发送面。
  // 注意顺序：leftOf 在首次访问时才写入 start，所以必须先按 now 取一次再往后推时间，
  // 否则所有行都会被当成「此刻刚开始」而返回 status=0（这曾是本测试自己写错的地方）。
  const s1 = tg.tgSpecialPayload(p, now);
  const sExp = tg.tgSpecialPayload(p, now + 400 * 24 * 3600 * 1000);
  ck('特殊 payload 过期后名单非空', (sExp.gift ?? []).length >= 1);
  ck('特殊 payload 过期后全部 leftTime>0', (sExp.gift ?? []).length >= 1 && sExp.gift.every((g) => g.leftTime > 0));
  ck('特殊 payload 过期后 status 全部为 1', (sExp.gift ?? []).length >= 1 && sExp.gift.every((g) => g.status === 1));
  // r362 Batch 18B：条件过滤后名单 = 表行的**子集**，且过期/未过期两次调用行集必须一致（只有 status/leftTime 变）。
  ck('特殊 payload 过期后行集与未过期一致（不因过期丢行）',
    JSON.stringify(sExp.gift.map((g) => g.id).sort()) === JSON.stringify(s1.gift.map((g) => g.id).sort()));
  ck('特殊 payload 已按 triggerCondition 过滤（不再等于表行数）',
    s1.gift.length > 0 && s1.gift.length < tgRows('limitSpecialGifData').length, s1.gift.map((g) => g.id).join(','));
  ck('特殊 payload 未过期时 status 全 0', s1.gift.every((g) => g.status === 0));
  ck('特殊 F_ChenShanLevelPlayerLv 1,18 在 lv52 下不命中（timeGift2001..2004）',
    !s1.gift.some((g) => ['timeGift2001', 'timeGift2002', 'timeGift2003', 'timeGift2004'].includes(g.id)), s1.gift.map((g) => g.id).join(','));
  ck('特殊 lv52 命中 F_PlayerLv 30 的 timeGift2009..2012',
    ['timeGift2009', 'timeGift2010', 'timeGift2011', 'timeGift2012'].every((id) => s1.gift.some((g) => g.id === id)), s1.gift.map((g) => g.id).join(','));
  ck('职业 1 命中 xinshoulbao1', tg.tgVotRowFor(p)?.id === 'xinshoulbao1');
  ck('职业 2 命中 xinshoulbao2', tg.tgVotRowFor(fakePlayer({ vocation: 2 }))?.id === 'xinshoulbao2');
  ck('职业 5 命中 xinshoulbao4', tg.tgVotRowFor(fakePlayer({ vocation: 5 }))?.id === 'xinshoulbao4');
  const info1 = tg.tgVotInfo(p, now);
  ck('特惠可领 intValue=1', info1.intValue === 1);
  ck('特惠到期时间戳秒', Number(info1.strValue) === Math.floor((now + 86400 * 1000) / 1000));
  const c1 = tg.tgVotClaim(p, now);
  ck('特惠领取成功', c1.ok === true && c1.awards.length >= 1);
  ck('领取后 intValue=2', c1.info.intValue === 2);
  const c2 = tg.tgVotClaim(p, now + 1000);
  ck('重复领取被拒', c2.ok === false && c2.reason === 'claimed');
  ck('登录载荷含两个字段', !!tg.tgLoginPayloads(p, now).normalGiftInfo && !!tg.tgLoginPayloads(p, now).specialGiftInfo);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS timegift-unit' : 'FAIL timegift-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
// e2e 会真的落盘：603 会写 claimed 台账。所以禁止直接指真实存档跑（F33 夹具纪律），
// 必须用服务端正在使用的副本，否则会把验收数据写进 server/data/world.json。
const REAL_WORLD = 'server/data/world.json';
if (TABLE === 'hot' && WORLD.replace(/^\.\//, '') === REAL_WORLD) {
  console.log('FAIL timegift-guard 拒绝直接写 ' + REAL_WORLD + '：请复制副本并让服务端 WORLD_FILE 指向它');
  process.exit(2);
}
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL timegift (missing test1 in ' + WORLD + ')'); process.exit(1); }
const votId = tg.tgVotRowFor(hero)?.id ?? 'xinshoulbao1';

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 4, 601, 602, 603, 604]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2600;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  let netError = false;
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  return { ws, send, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL timegift (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const uLogin = await a.send(1, { accId: 'test1' });
const auth = await waitF(() => a.got.find((f) => f.id === 1 && f.uuid === uLogin));
ck('登录 test1', auth?.code === 0);
if (auth?.code !== 0) { console.log('FAIL timegift login'); process.exit(1); }
await a.send(3, { str: hero.id });
ck('进入角色', !!(await waitF(() => a.got.find((f) => f.id === 3))));
const f4 = await waitF(() => a.got.find((f) => f.id === 4 && f.uuid === 0));
ck('S2C_4 登录扩展包', !!f4);
if (TABLE === 'hot') {
  ck('登录包 normalGiftInfo.gift>=1', Array.isArray(f4?.d?.normalGiftInfo?.gift) && f4.d.normalGiftInfo.gift.length >= 1);
  ck('登录包 specialGiftInfo.gift>=1', Array.isArray(f4?.d?.specialGiftInfo?.gift) && f4.d.specialGiftInfo.gift.length >= 1);
} else {
  ck('OLD 登录包也可能带礼包字段', !!f4);
}
const f601 = await waitF(() => a.got.find((f) => f.id === 601 && f.uuid === 0));
const f602 = await waitF(() => a.got.find((f) => f.id === 602 && f.uuid === 0));
ck('S2C_601 推送', !!f601 && Array.isArray(f601.d?.gift) && f601.d.gift.length >= 1);
ck('S2C_601 首行 leftTime>0', (f601?.d?.gift?.[0]?.leftTime ?? 0) > 0);
// 第 234 轮：status 允许 0 或 1（过期即 1，客户端 UI 据 status 过滤页签），
// 但 leftTime 必须恒 >0 —— 见下面「客户端排序器不崩」的可执行复算。
ck('S2C_601 首行 status 合法', [0, 1].includes(f601?.d?.gift?.[0]?.status));
ck('601 全部条目 leftTime>0', Array.isArray(f601?.d?.gift) && f601.d.gift.every((g) => g.leftTime > 0));
ck('602 全部条目 leftTime>0', Array.isArray(f602?.d?.gift) && f602.d.gift.every((g) => g.leftTime > 0));
ck('登录包 normal 全部 leftTime>0',
  Array.isArray(f4?.d?.normalGiftInfo?.gift) && f4.d.normalGiftInfo.gift.every((g) => g.leftTime > 0));
// 用客户端逐字比较器复算（LimitTimeGiftManager.onSetGiftData 的登录首帧分支）：
//   const e = t.leftTime || t[0].leftTime; return (i.leftTime || i[0].leftTime) - e
// 任何一行 leftTime=0 都会让 t[0] 取到 undefined 并抛 TypeError。这里断言不抛。
{
  const rows = f601?.d?.gift ?? [];
  let threw = null;
  try {
    const key = (x) => x.leftTime || x[0].leftTime;
    [...rows].sort((a2, b2) => key(b2) - key(a2));
  } catch (e) { threw = String(e && e.message); }
  ck('客户端排序器复算不抛异常', threw === null);
  if (threw) console.log('  !! 排序器抛错: ' + threw);
}
ck('S2C_602 推送', !!f602 && Array.isArray(f602.d?.gift) && f602.d.gift.length >= 1);
ck('S2C_602 首行 id 非空', !!f602?.d?.gift?.[0]?.id);

if (TABLE === 'hot') {
  const u603 = await a.send(603, { str: votId });
  const f603 = await waitF(() => a.got.find((f) => f.id === 603 && f.uuid === u603));
  ck('603 有回包', !!f603);
  // 真断言（旧版 code===0||-1 永不红）：按夹具预状态决定该收到哪个码。
  // 预状态取自服务端同一份 world 副本，claimed[votId] 为真则本轮必须被拒。
  const preClaimed = !!(hero.timeGift && hero.timeGift.claimed && hero.timeGift.claimed[votId]);
  const expectCode = preClaimed ? -1 : 0;
  ck('603 回码与预状态一致 (preClaimed=' + preClaimed + ' expect=' + expectCode + ')', f603?.code === expectCode);
  ck('603 intValue=2', f603?.d?.intValue === 2);
  ck('603 strValue 数字', Number.isFinite(Number(f603?.d?.strValue)));
  const u603b = await a.send(603, { str: votId });
  const f603b = await waitF(() => a.got.find((f) => f.id === 603 && f.uuid === u603b));
  ck('603 重复领取失败', f603b?.code === -1);
  const u604 = await a.send(604, null);
  const f604 = await waitF(() => a.got.find((f) => f.id === 604 && f.uuid === u604));
  ck('604 有回包', !!f604 && f604.code === 0);
  ck('604 intValue=2', f604?.d?.intValue === 2);
} else {
  const u603 = await a.send(603, { str: votId });
  const f603 = await waitF(() => a.got.find((f) => f.id === 603 && f.uuid === u603));
  ck('OLD 603 空 ack', !!f603 && f603.code === 0 && !f603.d);
  const u604 = await a.send(604, null);
  const f604 = await waitF(() => a.got.find((f) => f.id === 604 && f.uuid === u604));
  ck('OLD 604 空 ack', !!f604 && f604.code === 0 && !f604.d);
}
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS timegift ' + TABLE : 'FAIL timegift ' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
