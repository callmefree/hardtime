// tools/check-guildult.mjs — 第 136 轮：公会终极 Boss 剩余 9 号（1801/1806/1810/1812/1818/1819/1821/1823/1824）验证（只读、可复跑）
// 用法：
//   node tools/check-guildult.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-guildult.mjs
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
  const U = await import('../server/src/modules/guild/guildult.ts');
  const L = await import('../server/src/modules/guild/guildlong.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  L.glReset();
  U.ultReset();

  const guild = {
    id: 'g1', name: '测试公会', lv: 3,
    members: [{ id: 'p1', name: '测试', rank: 1 }, { id: 'p2', name: 'B', rank: 4 }],
  };
  const fake = {
    id: 'p1', accountId: 'acc1', name: '测试', lv: 10, race: 1, vocation: 1, sex: 0,
    hp: 100, mp: 100, gold: 1000, money: 1000, skills: [], items: [], waiGuan: { using: {} }, guild,
  };
  const noGuild = { ...fake, id: 'p9', guild: undefined };

  ck('bossIds 四条', U.ultBossIds().length === 4);
  ck('首个 bossId = G_bp002001', U.ultBossId() === 'G_bp002001');
  ck('免费次数 3', U.ultFreeCount() === 3);
  ck('挑战花费 50', U.ultChallengeCost() === 50);
  const closeMs = U.ultCloseMs();
  ck('closeTime 在 (0, 86400000]', closeMs > 0 && closeMs <= 86400000);

  const info = U.ultBossInfoPayload(fake);
  ck('1801 bossId 非空', String(info.bossId) === 'G_bp002001');
  ck('1801 closeTime 是数字串', /^[0-9]+$/.test(String(info.closeTime)));
  ck('1801 status 默认 2（1824 才可点）', info.status === 2);
  ck('1801 freeCount = 3', info.freeCount === 3);
  ck('1801 无公会也回结构合法载荷', U.ultBossInfoPayload(noGuild).status === 2);
  ck('1801 无 player 不崩', U.ultBossInfoPayload(null).bossId === 'G_bp002001');

  const room = L.glEnsureRoom('ult', fake);
  ck('glEnsureRoom 物化 roomId = gu-g1', room && room.roomId === 'gu-g1');
  const list = U.ultRoomListPayload(fake, []);
  ck('1812 mapId = fbp006', list.mapId === 'fbp006');
  ck('1812 room 恒 1 行', list.room.length === 1);
  const row = list.room[0];
  ck('1812 roomId 非空', String(row.roomId) === 'gu-g1');
  ck('1812 playersNum == playerInfo.length', row.playersNum === row.playerInfo.length);
  ck('1812 playersNum <= 5', row.playersNum <= 5);
  ck('1812 playerInfo 至少 1 行', row.playerInfo.length >= 1);
  ck('1812 currSkillIndex 在 0..2', row.playerInfo.every((v) => {
    const idx = Number(v?.playerMsg?.currSkillIndex ?? -1);
    return idx >= 0 && idx <= 2;
  }));
  ck('1812 leaderId 非空', String(row.leaderId) === 'p1');
  ck('1812 canReady = 1（未开始）', row.canReady === 1);

  const rank = U.ultRankPayload(fake, []);
  ck('1819 guildRank.rankList >= 1', (rank.guildRank?.rankList ?? []).length >= 1);
  ck('1819 guildRank.myRank = 1', rank.guildRank?.myRank === 1);
  ck('1819 guildRankInfo.lv 是正整数', Number(rank.guildRank.rankList[0].lv) > 0);
  ck('1819 personRank 已在', Array.isArray(rank.personRank?.arenaRankPlayer) && rank.personRank.arenaRankPlayer.length >= 1);
  ck('1819 innerRank 已在', Array.isArray(rank.innerRank?.arenaRankPlayer) && rank.innerRank.arenaRankPlayer.length >= 1);
  ck('1819 hurtString 非空', String(rank.personRank.arenaRankPlayer[0].hurtString ?? '') !== '');
  ck('1819 playerInfo 带 playerMsg', String(rank.personRank.arenaRankPlayer[0]?.playerInfo?.playerMsg?.id ?? '') === 'p1');
  ck('1819 verNum = 1', rank.verNum === 1);
  ck('1819 guildName 非空', String(rank.guildName ?? '') !== '');

  const base = U.ultBuffBaseRows();
  ck('buff 初始 6 组', base.length === 6);
  const g1Target = base[0].nextId;
  ck('buff 初始行 nextId 非空', String(g1Target) !== '');
  const up = U.ultBuffUp(fake, g1Target);
  ck('1818 升级成立', up.ok === true && up.reason === 'up');
  ck('1818 扣绑钻（10004 → gold）', fake.gold === 1000 - 10);
  ck('1818 记录 buffLv = 1', up.lv === 1);
  const badTarget = U.ultBuffUp(fake, 'no-such-buff');
  ck('1818 非法 id 被拒', badTarget.ok === false && badTarget.reason === 'invalid-target');
  const again = U.ultBuffUp(fake, g1Target);
  ck('1818 重复升级被拒（链不对）', again.ok === false && again.reason === 'not-next');
  const buffPayload = U.ultBuffPayload(fake);
  ck('1817 buffList 6 行', buffPayload.buffList.length === 6);
  ck('1817 第 1 组 buffLv = 1', buffPayload.buffList[0].buffLv === 1);
  ck('1817 第 1 组 buffId 推进', buffPayload.buffList[0].buffId === g1Target);
  ck('1817 其余组仍 0', buffPayload.buffList.slice(1).every((b) => b.buffLv === 0));
  const rec = U.ultBuffRecordPayload(fake);
  ck('1823 bosslist >= 1', (rec.bosslist ?? []).length >= 1);
  ck('1823 strValue3 命中升级行', rec.bosslist[0].strValue3 === g1Target);
  ck('1823 intValue = 1', rec.bosslist[0].intValue === 1);
  ck('1823 strValue2 = -1', rec.bosslist[0].strValue2 === '-1');
  ck('1823 无升级时给占位行', (U.ultBuffRecordPayload({ ...fake, guild: { ...guild, id: 'g-empty' } }).bosslist ?? []).length === 1);

  // 1810 准备（必须在 1811 开始之前断言：房间开始后服务端拒绝准备）
  const ready = U.ultReady(fake, { roomId: 'gu-g1' });
  ck('1810 准备成立', ready.ok === true && ready.reason === 'ready');
  ck('1810 ready 幂等', U.ultReady(fake, { roomId: 'gu-g1' }).ok === true && room.ready.filter((x) => x === 'p1').length === 1);
  ck('1810 错房间被拒', U.ultReady(fake, { roomId: 'gu-other' }).reason === 'wrong-room');

  ck('1821 未开始回 0', U.ultLeftMs(fake) === 0);
  const started = L.glStart('ult', fake);
  ck('1811 会长开始成立', started.ok === true);
  const left = U.ultLeftMs(fake);
  ck('1821 开始后 it 在 (0, 20000]', left > 0 && left <= 20000);
  ck('1821 ULT_READY_MS = 20000', U.ULT_READY_MS === 20000);
  ck('1810 已开始的房间拒绝准备', U.ultReady(fake, { roomId: 'gu-g1' }).reason === 'started');

  ck('1824 首次领取回 3', U.ultClaim(fake) === 3);
  ck('1824 幂等再领仍 3', U.ultClaim(fake) === 3);
  ck('1801 status 与 1824 共用台账', U.ultBossInfoPayload(fake).status === 3);
  L.glReset();
  U.ultReset();
  fake.guild.ultBuff = undefined; // batch26h TC-020：ultReset 只清内存台账，存档 guild.ultBuff 仍在；模拟新档需清存档
  ck('ultReset 复位已领取状态', U.ultStateOf(fake).claimed === 2);
  ck('ultReset 清空 buff 台账', Object.keys(U.ultStateOf(fake).buff).length === 0);
  ck('1806 合法方案成立', U.ultSkillProgram(fake, { strValue: 'rb-tf-1', intValue: 1 }) === true);
  ck('1806 非法下标被拒', U.ultSkillProgram(fake, { strValue: 'rb-tf-1', intValue: 5 }) === false);
  ck('1806 空伙伴被拒', U.ultSkillProgram(fake, { strValue: '', intValue: 0 }) === false);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildult-unit' : 'FAIL guildult-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildult (missing test1 in ' + WORLD + ')'); process.exit(1); }

/** 读 GuildUltBuffData 取每组的初始行（buffLv==0）与升级链。 */
const buffRows = (() => {
  const SEP = String.fromCharCode(96);
  const lines = readFileSync('server/data/config/GuildUltBuffData.txt', 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const head = lines[0].split(SEP);
  const ix = (n) => head.indexOf(n);
  return lines.slice(2).map((l) => {
    const c = l.split(SEP);
    return { id: c[ix('id')] ?? '', fromId: c[ix('fromId')] ?? '', buffLv: Number(c[ix('buffLv')] ?? 0) || 0, nextId: c[ix('nextId')] ?? '' };
  });
})();

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1801, 1802, 1806, 1810, 1811, 1812, 1813, 1817, 1818, 1819, 1821, 1823, 1824, 237, 233]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 3100; let netError = false;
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
if (a.netError()) { console.log('FAIL guildult (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 公会引导：233 查帮派，没有就 237 建（本仓库模型：建会者即会长，1801/1811 才有权限）
a.clear(); let u = await a.send(233, null);
const g0 = await waitF(() => anyOf(a, 233));
let gid = String(g0?.d?.guildId ?? '');
let created = false;
if (!gid) {
  a.clear(); await a.send(237, { strValue: '终极Boss公会', strValue2: '探针自建' });
  await waitF(() => anyOf(a, 237) ?? anyOf(a, 233));
  await sleep(250);
  a.clear(); await a.send(233, null);
  const g1 = await waitF(() => anyOf(a, 233));
  gid = String(g1?.d?.guildId ?? '');
  created = !!gid;
}
ck('公会引导拿到 guildId', !!gid);

// 1802 先把房间物化（1801/1812 的 roomId 由此产生）
a.clear(); u = await a.send(1802, { str: 'fbp006' });
await waitF(() => resp(a, 1802, u));
const ultRoomId = 'gu-' + gid;

// 1801：主面板
a.clear(); u = await a.send(1801, null); let f = await waitF(() => resp(a, 1801, u));
ck('1801 code=0', !!f);
ck('1801 bossId 非空', String(f?.d?.bossId ?? '') !== '');
ck('1801 closeTime 是毫秒残量', Number(f?.d?.closeTime ?? 0) > 0 && Number(f?.d?.closeTime ?? 0) <= 86400000);
ck('1801 status ∈ {1,2,3}', [1, 2, 3].includes(Number(f?.d?.status ?? 0)));
ck('1801 freeCount >= 0', Number(f?.d?.freeCount ?? -1) >= 0);

// 1821：未开始时静默（客户端回 it=0 会立刻关面板弹 000936）
a.clear(); await a.send(1821, null);
const early = await waitF(() => anyOf(a, 1821), 700);
ck('1821 未开始不回帧', !early);

// 1812：房间列表
a.clear(); u = await a.send(1812, { mapId: 'fbp006' }); f = await waitF(() => resp(a, 1812, u));
const rooms = f?.d?.room ?? [];
ck('1812 code=0', !!f);
ck('1812 room 恒 1 行', rooms.length === 1);
const row = rooms[0] ?? {};
ck('1812 mapId = fbp006', String(row.mapId ?? '') === 'fbp006');
ck('1812 roomId = gu-<gid>', String(row.roomId ?? '') === ultRoomId);
ck('1812 playersNum == playerInfo.length', Number(row.playersNum ?? -1) === (row.playerInfo ?? []).length);
ck('1812 playerInfo >= 1', (row.playerInfo ?? []).length >= 1);
ck('1812 currSkillIndex 在 0..2', (row.playerInfo ?? []).every((v) => {
  const idx = Number(v?.playerMsg?.currSkillIndex ?? -1);
  return idx >= 0 && idx <= 2;
}));

// 1810：准备（code 帧 + 1813 扇出）
a.clear(); u = await a.send(1810, { mapId: 'fbp006', roomId: ultRoomId, type: 0 });
const readyAck = await waitF(() => a.got.find((x) => x.id === 1810 && x.uuid === u));
ck('1810 code=0', !!readyAck && readyAck.code === 0);
const sync = await waitF(() => anyOf(a, 1813));
ck('1810 成功后推 1813', !!sync);
ck('1813 ready 含自己', (sync?.d?.ready ?? []).some((x) => String(x) === hero.id));

// 1811：开始 → 1821 倒计时
a.clear(); u = await a.send(1811, { mapId: 'fbp006', roomId: ultRoomId });
const startAck = await waitF(() => a.got.find((x) => x.id === 1811 && x.uuid === u));
const startedOk = !!startAck && startAck.code === 0;
ck('1811 开始 code=0（会长）', startedOk);
if (startedOk) {
  a.clear(); u = await a.send(1821, null);
  const cd = await waitF(() => resp(a, 1821, u));
  ck('1821 开始后回帧', !!cd);
  ck('1821 it 在 (0, 20000]', Number(cd?.d?.it ?? 0) > 0 && Number(cd?.d?.it ?? 0) <= 20000);
} else {
  ck('1821 开始后回帧（非会长跳过）', true);
  ck('1821 it 在 (0, 20000]（非会长跳过）', true);
}

// 1819：三榜
a.clear(); u = await a.send(1819, null); f = await waitF(() => resp(a, 1819, u));
ck('1819 code=0', !!f);
ck('1819 guildRank.rankList >= 1', (f?.d?.guildRank?.rankList ?? []).length >= 1);
ck('1819 guildRankInfo.lv > 0', Number(f?.d?.guildRank?.rankList?.[0]?.lv ?? 0) > 0);
ck('1819 personRank.arenaRankPlayer >= 1', (f?.d?.personRank?.arenaRankPlayer ?? []).length >= 1);
ck('1819 innerRank.arenaRankPlayer >= 1', (f?.d?.innerRank?.arenaRankPlayer ?? []).length >= 1);
ck('1819 hurtString 非空', String(f?.d?.personRank?.arenaRankPlayer?.[0]?.hurtString ?? '') !== '');
ck('1819 playerInfo.playerMsg.id 对齐', String(f?.d?.personRank?.arenaRankPlayer?.[0]?.playerInfo?.playerMsg?.id ?? '') === hero.id);

// 1818：buff 升级（幂等：目标取服务端 1817 当前行的 nextId）
a.clear(); u = await a.send(1817, null);
const buffFrame = await waitF(() => resp(a, 1817, u));
const curId = String(buffFrame?.d?.buffList?.[0]?.buffId ?? '');
const curRow = buffRows.find((r) => r.id === curId);
const target = String(curRow?.nextId ?? '');
ck('1817 当前行可定位', !!curRow);
if (target) {
  a.clear(); u = await a.send(1818, { str: target });
  const upAck = await waitF(() => a.got.find((x) => x.id === 1818 && x.uuid === u));
  const upOk = !!upAck && upAck.code === 0;
  ck('1818 升级 code=0', upOk);
  if (upOk) {
    const pushed = await waitF(() => anyOf(a, 1817));
    ck('1818 成功后推 1817', !!pushed);
    ck('1817 该组 buffLv 抬到 1', Number(pushed?.d?.buffList?.[0]?.buffLv ?? -1) === 1);
    ck('1817 该组 buffId 推进到目标', String(pushed?.d?.buffList?.[0]?.buffId ?? '') === target);
  } else {
    ck('1818 成功后推 1817（绑钻不足跳过）', true);
    ck('1817 该组 buffLv 抬到 1（绑钻不足跳过）', true);
    ck('1817 该组 buffId 推进到目标（绑钻不足跳过）', true);
  }
} else {
  ck('1818 升级 code=0（已满级跳过）', true);
  ck('1818 成功后推 1817（已满级跳过）', true);
  ck('1817 该组 buffLv 抬到 1（已满级跳过）', true);
  ck('1817 该组 buffId 推进到目标（已满级跳过）', true);
}
a.clear(); u = await a.send(1818, { str: 'no-such-buff' });
const badAck = await waitF(() => a.got.find((x) => x.id === 1818 && x.uuid === u));
ck('1818 非法 id 回 code=-1', !!badAck && badAck.code === -1);

// 1823：升级记录
a.clear(); u = await a.send(1823, null); f = await waitF(() => resp(a, 1823, u));
ck('1823 code=0', !!f);
const recRows = f?.d?.bosslist ?? [];
ck('1823 bosslist >= 1', recRows.length >= 1);
ck('1823 strValue3 命中 buff 行', buffRows.some((r) => r.id === String(recRows[0]?.strValue3 ?? '')));
ck('1823 strValue 是玩家名', String(recRows[0]?.strValue ?? '') !== '');

// 1806：伙伴技能方案（无 resp → 只判 code）
a.clear(); u = await a.send(1806, { strValue: 'rb-tf-1', intValue: 1 });
const sp = await waitF(() => a.got.find((x) => x.id === 1806 && x.uuid === u));
ck('1806 code=0', !!sp && sp.code === 0);
a.clear(); u = await a.send(1806, { strValue: 'rb-tf-1', intValue: 9 });
const spBad = await waitF(() => a.got.find((x) => x.id === 1806 && x.uuid === u));
ck('1806 非法下标 code=-1', !!spBad && spBad.code === -1);

// 1824：预奖励领取（it = 领取后的状态，幂等）
a.clear(); u = await a.send(1824, null); f = await waitF(() => resp(a, 1824, u));
ck('1824 首帧 code=0', !!f);
ck('1824 it = 3', Number(f?.d?.it ?? 0) === 3);
a.clear(); u = await a.send(1824, null); f = await waitF(() => resp(a, 1824, u));
ck('1824 幂等再领仍 3', Number(f?.d?.it ?? 0) === 3);
a.clear(); u = await a.send(1801, null); f = await waitF(() => resp(a, 1801, u));
ck('1801 status 与 1824 同步 = 3', Number(f?.d?.status ?? 0) === 3);

// 收尾：只清理本探针自建的帮派，避免污染 fixture
if (created) {
  a.clear(); await a.send(248, null);
  await sleep(300);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS guildult' : 'FAIL guildult');
try { a.ws.close(); } catch (e) { /* noop */ }
process.exit(pass === checks.length ? 0 : 1);
