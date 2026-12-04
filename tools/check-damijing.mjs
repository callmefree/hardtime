// tools/check-damijing.mjs — 第 140 轮：大秘境 DamiJing 十三号族
//   317/790/792/793/795/798/799/800/801/802/804/805/806 验证（只读、可复跑）
// 用法：
//   node tools/check-damijing.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r140/world.json node tools/check-damijing.mjs
// 客户端消费者（client-hot，断言按它们的读取点写）：
//   FubenEnterDlg → 317/795（IntMsg.it 是毫秒，ConstLeftTime=FubenReadyTime=20000）
//   FubenManager.openDMJRoom → 790（Room）；reqBossInfo → 792/798（DmjCopyMapMonster）
//   FubenRoomDlg → 303/793；FubenView.onUpdateMiJingKillCOunt → 806（it1 BOSS / it2 小怪）
//   MiJingChengJiuView → 801/802；FubenRankDlg(selectTab=5) → 804；FubenWeekRankDlg → 805
//   FubenReward1Dlg → 799（HeroDWLootList）；FubenMJPassInfoDlg → 800（MjPassInfo）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const D = await import('../server/src/modules/fuben_room/damijing.ts');
  const C = await import('../server/src/modules/shared/fuben/copyscene.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 61, race: 1, vocation: 1, sex: 0,
    hp: 100, mp: 100, maxHp: 100, maxMp: 100, gold: 0, money: 500000,
    skills: [], items: [], cards: {}, waiGuan: { using: {} }, doneTasks: [], tasks: [],
    mapId: 'fmj1001', mapX: 1, mapY: 1, ...over,
  });

  D.dmjReset();

  // ---- 常量与版本 ----
  const ready = D.dmjReadyMs();
  ck('dmjReadyMs 取 ConstantData FubenReadyTime', ready > 0 && ready <= 60000);
  ck('dmjReadyMs 默认 20000', ready === 20000);
  ck('dmjVerNum(fmj1001) = 0', D.dmjVerNum('fmj1001') === 0);
  ck('dmjVerNum(fmj1020) = 1', D.dmjVerNum('fmj1020') === 1);
  ck('dmjSeasonType = verNum + 1', D.dmjSeasonType('fmj1001') === 1 && D.dmjSeasonType('fmj1020') === 2);
  const mv0 = D.dmjMapOfVer(0);
  const mv1 = D.dmjMapOfVer(1);
  ck('dmjMapOfVer(0) 命中 fmj 图', mv0.startsWith('fmj'));
  ck('dmjMapOfVer(1) 命中另一张 fmj 图', mv1.startsWith('fmj') && mv1 !== mv0);
  ck('dmjMapOfVer 的图在 fubenRowOf 里存在', !!C.fubenRowOf(mv0));

  // ---- 成就表与奖励解析 ----
  const rows = D.dmjAchRows(1);
  ck('season1 成就表 2 行', rows.length === 2);
  ck('成就 id 是 dmjsy_11/dmjsy_12', rows.map((r) => r.id).join(',') === 'dmjsy_11,dmjsy_12');
  ck('成就门槛 12 / 16', rows[0].conditionPara === 12 && rows[1].conditionPara === 16);
  const rw = D.dmjParseRewards('10004,200;I0030024,100;I0030027,200;I0070021,1');
  ck('奖励串解析出 4 项', rw.length === 4);
  ck('奖励含 10004x200', rw.some((x) => x.tempId === '10004' && x.count === 200));
  ck('奖励含道具 I0030024x100', rw.some((x) => x.tempId === 'I0030024' && x.count === 100));
  ck('已解析的数组也能透传（表内 rewards 已是数组）', D.dmjParseRewards(rows[0].rewards).length === 4);
  ck('表内 4 项 rewards 含 I0070021x1', rows[0].rewards.some((x) => x.tempId === 'I0070021' && x.count === 1));
  ck('空奖励串解析为空数组', D.dmjParseRewards('').length === 0);

  // ---- 成就进度与领取状态机 ----
  const p = mk();
  const a0 = D.dmjAchPayload(p, 'fmj1001');
  ck('初始进度 str = 0', String(a0.str) === '0');
  ck('初始两行都未达成 intValue=0', a0.list.length === 2 && a0.list.every((x) => x.intValue === 0));
  const c1 = D.dmjAchClaim(p, 'dmjsy_11', 'fmj1001');
  ck('未达成领取被拒 not-reach', c1.ok === false && c1.reason === 'not-reach');
  ck('未知成就 id 被拒 bad-id', D.dmjAchClaim(p, 'nope', 'fmj1001').reason === 'bad-id');
  const clear = D.dmjAddClear(p, 'fmj1001', 16, 90, 0);
  ck('通关层数记账 16', clear.ceng === 16 && clear.best === 16);
  ck('累计进度 = 16', D.dmjPointsOf(p) === 16);
  const a1 = D.dmjAchPayload(p, 'fmj1001');
  ck('进度下发 str = 16', String(a1.str) === '16');
  ck('两档都变可领 intValue=1', a1.list.every((x) => x.intValue === 1));
  const c2 = D.dmjAchClaim(p, 'dmjsy_11', 'fmj1001');
  ck('达成后领取成功', c2.ok === true && !!c2.row);
  ck('领完状态变 2', D.dmjAchPayload(p, 'fmj1001').list[0].intValue === 2);
  ck('重复领取被拒 claimed', D.dmjAchClaim(p, 'dmjsy_11', 'fmj1001').reason === 'claimed');
  ck('另一档仍可领', D.dmjAchClaim(p, 'dmjsy_12', 'fmj1001').ok === true);
  const twice = D.dmjAddClear(p, 'fmj1001', 8, 60, 0);
  ck('二次通关累计到 24', D.dmjPointsOf(p) === 24 && twice.best === 16);

  // ---- BOSS 信息（798）----
  const brows = D.dmjBossRows('fmj1001');
  ck('BOSS 表 4 行', brows.length === 4);
  ck('BOSS tId 来自 FubenConfig.boss', brows.every((b) => b.tId.startsWith('Dmj_Bs')));
  const binfo = D.dmjBossInfoPayload('fmj1001', null, { allocationType: 4, teamMode: 0 });
  ck('798 bossInfo >= 1 行（FubenView 读 bossInfo[0].death）', binfo.bossInfo.length === 4);
  ck('798 leftime 是能 Number 的毫秒字符串', Number.isFinite(Number(binfo.leftime)) && Number(binfo.leftime) >= 60000);
  ck('798 boxCount >= 1', Number(binfo.boxCount) >= 1);
  ck('798 每条怪物带 curHp/maxHp 字符串', binfo.bossInfo.every((m) => typeof m.curHp === 'string' && typeof m.maxHp === 'string'));

  // ---- 通关信息（800）与奖励待领（799）----
  const pass = D.dmjPassPayload(p, { mapId: 'fmj1001', ceng: 16, timeMs: 90000, deaths: 0, isChallenge: 0 });
  ck('800 ceng = 16', pass.ceng === 16);
  ck('800 time 是毫秒', pass.time === 90000);
  ck('800 playerInfo 带 playerMsg', Array.isArray(pass.playerInfo) && !!pass.playerInfo[0].playerMsg);
  ck('800 deathCount = 0', pass.deathCount === 0);
  const loot = D.dmjLootPayload(p, [{ tId: 'I0030024', count: 10 }, { tId: '10004', count: 5 }]);
  ck('799 msg 恒 1 行', loot.msg.length === 1);
  ck('799 item 与奖励同长', loot.msg[0].item.length === 2);
  ck('799 curIndex 指向存在的行', loot.curIndex === 0);
  ck('799 playerMsg 非空（showTeamPerson 无参遍历）', loot.playerMsg.length === 1 && !!loot.playerMsg[0].id);

  // ---- 排行榜（804）与周榜（805）----
  const empty = mk({ id: 'p2', dmj: undefined });
  D.dmjStateOf(empty);
  const rk0 = D.dmjRankPayload(mk({ id: 'p3', dmj: undefined }), 'fmj1001');
  ck('无通关时 804 不上榜', rk0.DreamRankPlayer.length === 0 && rk0.myRank === 0);
  ck('804 rankType = 5（FubenRankDlg.selectTab）', rk0.rankType === 5);
  const rk1 = D.dmjRankPayload(p, 'fmj1001');
  ck('有通关时 804 有 1 行', rk1.DreamRankPlayer.length === 1 && rk1.myRank === 1);
  ck('804 行内 floor = 最好层', rk1.DreamRankPlayer[0].floor === 16);
  ck('804 行内 playerInfo 带 touxiangId', typeof rk1.DreamRankPlayer[0].playerInfo[0].touxiangId === 'string');
  const week = D.dmjWeekPayload(p, 0);
  ck('805 mapId 命中 FubenConfig', !!C.fubenRowOf(week.mapId));
  ck('805 players 是 ViewPlayer（带 playerMsg）', week.players.length === 1 && !!week.players[0].playerMsg);
  ck('805 curRanking 是数字', typeof week.curRanking === 'number');

  // ---- 击杀进度（806）----
  const k = D.dmjKillPayload(2, 5);
  ck('806 it1/it2 透传', k.it1 === 2 && k.it2 === 5);
  ck('806 负数夹 0', D.dmjKillPayload(-3, NaN).it1 === 0 && D.dmjKillPayload(-1, undefined).it2 === 0);

  // dmjReset 只清模块级表缓存（台账在玩家存档上），清完再读表仍然可用
  D.dmjReset();
  ck('dmjReset 后表缓存可重建', D.dmjAchRows(1).length === 2);
  ck('台账在玩家存档上，reset 不动存档', D.dmjPointsOf(p) === 24);

  const okN = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + okN + '/' + checks.length);
  console.log(okN === checks.length ? 'PASS damijing-unit' : 'FAIL damijing-unit');
  process.exit(okN === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((pp) => pp.accountId === 'test1');
if (!hero) { console.log('FAIL damijing (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 11, 13, 17, 201, 202, 209, 303, 317, 782, 790, 792, 793, 795, 798, 799, 800, 801, 802, 804, 805, 806]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 4300; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyOf = (c, id) => c.got.find((f) => f.id === id);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL damijing (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 进大秘境：209 MapReq{str: mapId}
a.clear();
let u = await a.send(209, { str: 'fmj1001' });
// 209 本身没有响应类型（handler 直接 enterMapAt），进图回的是 S2C_201（uuid 沿用请求 uuid）
const enter = await waitF(() => a.got.find((x) => x.id === 201 && x.uuid === u) ?? anyOf(a, 201));
ck('209 进入 fmj1001 有响应', !!enter);
await sleep(400);

// 317/795 准备倒计时：it 必须是正毫秒（0 会让客户端立刻走 SCRIPTFANYI000936）
a.clear(); u = await a.send(317, null);
let f = await waitF(() => resp(a, 317, u));
ck('317 code=0', !!f);
ck('317 it 是正毫秒', Number(f?.d?.it ?? 0) > 0 && Number(f?.d?.it ?? 0) <= 60000);
ck('317 it = FubenReadyTime(20000)', Number(f?.d?.it ?? 0) === 20000);
a.clear(); u = await a.send(795, null);
f = await waitF(() => resp(a, 795, u));
ck('795 code=0 且 it = 20000', !!f && Number(f?.d?.it ?? 0) === 20000);

// 792 BOSS 信息请求：hot 表无响应类型 → 只断言帧已发、code=0
a.clear(); u = await a.send(792, { str: 'fmj1001' });
f = await waitF(() => a.got.find((x) => x.id === 792 && x.uuid === u));
ck('792 有帧回来且 code=0', !!f && f.code === 0);

// 798 BOSS 实时血量
a.clear(); u = await a.send(798, { str: 'fmj1001' });
f = await waitF(() => resp(a, 798, u));
ck('798 code=0', !!f);
ck('798 bossInfo >= 1 行', (f?.d?.bossInfo ?? []).length >= 1);
ck('798 leftime 可 Number 且为毫秒', Number.isFinite(Number(f?.d?.leftime)) && Number(f?.d?.leftime) >= 60000);
ck('798 boxCount >= 1', Number(f?.d?.boxCount ?? 0) >= 1);

// 801 成就面板
a.clear(); u = await a.send(801, null);
f = await waitF(() => resp(a, 801, u));
ck('801 code=0', !!f);
const list = f?.d?.list ?? [];
ck('801 list >= 1 行', list.length >= 1);
ck('801 每行 intValue 只 0/1/2', list.every((x) => [0, 1, 2].includes(Number(x.intValue))));
ck('801 str 是数字串（客户端 Number(str) 拿去比 maxRewardCount）', Number.isFinite(Number(f?.d?.str)));
ck('801 每行 strValue 是成就 id', list.every((x) => String(x.strValue).startsWith('dmjsy_')));

// 802 领取：可领(1) 必须回 code 0 并变成已领(2)；未达成(0)/已领(2) 必须回非 0 code。
// 按当前状态分支，保证探针可复跑（第一次领走后第二次走已领分支）。
const claimable = list.find((x) => Number(x.intValue) === 1);
const claimedOrLocked = list.find((x) => Number(x.intValue) === 2) ?? list.find((x) => Number(x.intValue) === 0);
if (claimable) {
  a.clear(); u = await a.send(802, { str: String(claimable.strValue) });
  f = await waitF(() => a.got.find((x) => x.id === 802 && x.uuid === u));
  ck('802 可领档领取 code=0', !!f && f.code === 0);
  a.clear(); u = await a.send(801, null);
  const f2 = await waitF(() => resp(a, 801, u));
  const again = (f2?.d?.list ?? []).find((x) => String(x.strValue) === String(claimable.strValue));
  ck('802 领完该档状态变 2', Number(again?.intValue ?? -1) === 2);
} else if (claimedOrLocked) {
  a.clear(); u = await a.send(802, { str: String(claimedOrLocked.strValue) });
  f = await waitF(() => a.got.find((x) => x.id === 802 && x.uuid === u));
  ck('802 已领/未达成档回非 0 code', !!f && f.code !== 0);
} else {
  ck('802 分支（无成就行，跳过）', true);
}

// 804 排行榜
a.clear(); u = await a.send(804, null);
f = await waitF(() => resp(a, 804, u));
ck('804 code=0', !!f);
ck('804 rankType = 5', Number(f?.d?.rankType ?? 0) === 5);
ck('804 有通关时必须 >= 1 行', (f?.d?.DreamRankPlayer ?? []).length >= 1);
ck('804 行内 floor 是数字', Number.isFinite(Number(f?.d?.DreamRankPlayer?.[0]?.floor)));

// 805 周榜
a.clear(); u = await a.send(805, { it: 0 });
f = await waitF(() => resp(a, 805, u));
ck('805 code=0', !!f);
ck('805 mapId 是 fmj 图', String(f?.d?.mapId ?? '').startsWith('fmj'));
ck('805 players 带 playerMsg', (f?.d?.players ?? []).length >= 1 && !!f?.d?.players?.[0]?.playerMsg);
ck('805 curWeekCeng 是数字', Number.isFinite(Number(f?.d?.curWeekCeng)));

// 790/793 房间族：先 782 建房，再 790 取房间、793 置准备
a.clear(); u = await a.send(782, { mapId: 'fmj1001', ceng: 3, allocationType: 0, teamMode: 0, join: 0 });
f = await waitF(() => resp(a, 782, u));
const roomId = String(f?.d?.roomId ?? '');
ck('782 建房拿到 roomId', !!roomId);
a.clear(); u = await a.send(790, { str: roomId });
f = await waitF(() => resp(a, 790, u));
ck('790 code=0 且回同一房间', String(f?.d?.roomId ?? '') === roomId);
ck('790 playersNum 与 playerInfo 同长', Number(f?.d?.playersNum ?? -1) === (f?.d?.playerInfo ?? []).length);
a.clear(); u = await a.send(793, { mapId: 'fmj1001', roomId, pwd: '', type: 0 });
f = await waitF(() => a.got.find((x) => x.id === 793 && x.uuid === u));
ck('793 准备有帧回来且 code=0', !!f && f.code === 0);

const okN = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + okN + '/' + checks.length);
console.log(okN === checks.length ? 'PASS damijing' : 'FAIL damijing');
a.ws.close();
await sleep(100);
process.exit(okN === checks.length ? 0 : 1);
