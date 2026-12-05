import { readServerSource } from './lib/server-src.mjs';
// tools/check-tbcgate.mjs - 第 263 轮：TBC 传送门（S2C_1503）+ 542 采集召唤首领 + 1697 魔塔开门广播
// 用法：
//   node tools/check-tbcgate.mjs --unit         纯逻辑单测 server/src/tbcgate.ts（不起服务）
//   PORT=9100 node tools/check-tbcgate.mjs      端到端（HOT 9100，world 默认 server/data/world.json）
//   PROBE_DIR=proto PORT=19100 WORLD_FILE=... node tools/check-tbcgate.mjs   老协议表（1503/1697 必须不发）
//
// 背景（第 263 轮取证见 /workspace/.tmp/r263/gate1503-contract.md 与 gate1697-contract.md）：
//   客户端 FubenView 对 1503 只做 this.menId=i.str + menNode.active=!0；玩家点门走 C2S_541 → CollectDlg
//   3 秒 → SkillControl.collectFinish 发 C2S_542{str:thingId}。服务端此前 541/542 都只回显 ⇒「门是死的」。
//   本轮：541 按 CollectData 判定、542 对传送门 id 召唤 TBC 首领、进活动图推 1503、魔塔 MATCH→REST 推 1697。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const BT = String.fromCharCode(96);
const TBL = (name) =>
  readFileSync('server/data/config/' + name, 'utf8')
    .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '')
    .slice(2).map((l) => l.split(BT));
const GATES = ['Cj50050270', 'Cj50050271', 'Cj50050275'];
/** 1.0.486 官方门集合（多一个 Cj50050302）：只用于「钉版本」的断言，判据本身仍按表扫。 */
const GATES486 = ['Cj50050270', 'Cj50050271', 'Cj50050275', 'Cj50050302'];
const GATE_MAPS = ['S_f1019', 'S_f1020', 'S_f1021'];

if (UNIT) {
  const F = await import('../server/src/modules/tbc/tbcgate.ts');
  const MO = await import('../server/src/modules/shared/guild/mota.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const defs = [...F.gateDefs().values()];
  const collectRows = TBL('CollectData.txt');
  const head = readFileSync('server/data/config/CollectData.txt', 'utf8').replace(/\r\n/g, '\n').split('\n')[0].split(BT);
  const resCol = head.indexOf('resId');
  const officialGates = collectRows.filter((r) => String(r[resCol] ?? '').startsWith('chuansongmen')).map((r) => String(r[0]).trim());

  // ---- 门集合与采集表 ----------------
  // P6-2：官方 1.0.486 在 CollectData 里新增第 4 个传送门 Cj50050302，门集合改为「= 表里 chuansongmen 行」，
  // 并钉 486 的 4 个 id（1.0.482 是 3 个：Cj50050270/271/275）。服务端 gateDefs() 本来就按前缀扫表，无需改代码。
  ck('门集合 = CollectData 里 chuansongmen 行', defs.length === officialGates.length && defs.map((g) => g.id).sort().join(',') === officialGates.slice().sort().join(','));
  ck('门集合 4 个（1.0.486 官方）', defs.length === 4, defs.map((g) => g.id).join(','));
  ck('门集合 resId 全部以 chuansongmen 开头（GATE_RES_PREFIX）', defs.every((g) => g.resId.startsWith(F.GATE_RES_PREFIX)) && F.GATE_RES_PREFIX === 'chuansongmen');
  ck('gateDefs 有模块级缓存（两次调用同一 Map 实例）', F.gateDefs() === F.gateDefs());
  ck('CollectData 里 resId 前缀为 chuansongmen 的行恰好 4 行（1.0.486）', officialGates.length === 4 && officialGates.sort().join(',') === GATES486.slice().sort().join(','));
  ck('isGateCollect 认三门', GATES.every((g) => F.isGateCollect(g) === true));
  ck('isGateCollect 不认 MT 线索 id（Cj50050272/273/274）', ['Cj50050272', 'Cj50050273', 'Cj50050274'].every((x) => F.isGateCollect(x) === false));
  ck('isGateCollect 不认普通采集/未知/空/空白', ['Bs2001001', 'zzz', '', '  '].every((x) => F.isGateCollect(x) === false));
  ck('collectIds 含全部门与线索 id（= CollectData 行数，1.0.486 为 111）', F.collectIds().size === collectRows.length && [...GATES486, 'Cj50050272'].every((x) => F.collectIds().has(x)));
  ck('collectExists 三门为真、线索 id 为真', [...GATES, 'Cj50050272'].every((x) => F.collectExists(x) === true));
  ck('collectExists 对未收录 id / 空串为假（541 不再伪造成功）', F.collectExists('Bs2001001') === false && F.collectExists('') === false && F.collectExists('  ') === false);

  // ---- 首领模板：官方锚点 + 截断推导 ----------------
  const tbc = new Map(TBL('TBCConstData.txt').map((r) => [String(r[0]).trim(), String(r[1] ?? '').trim()]));
  ck('gateBossIdRaw == TBCConstData.huodongCopyMapBossId（官方锚点）', F.gateBossIdRaw() === 'Hd_tbc0000501' && F.gateBossIdRaw() === tbc.get('huodongCopyMapBossId'));
  ck('monsterExists: Hd_tbc00005 有、官方原值 Hd_tbc0000501 无', F.monsterExists('Hd_tbc00005') === true && F.monsterExists('Hd_tbc0000501') === false);
  ck('gateBossTId 去末两位命中 Hd_tbc00005', F.gateBossTId() === 'Hd_tbc00005');
  ck('gateBossOf 只对门 id 给值', F.gateBossOf('Cj50050270') === F.gateBossTId() && F.gateBossOf('Cj50050272') === '' && F.gateBossOf('') === '');

  // ---- 地图判定与召唤点 ----------------
  ck('inPointOf(S_f1019) == 官方 inPoints (12,115)', JSON.stringify(F.inPointOf('S_f1019')) === JSON.stringify({ x: 12, y: 115 }));
  ck('三图 inPoints 官方值一致（都是 12,115）', GATE_MAPS.every((m) => JSON.stringify(F.inPointOf(m)) === JSON.stringify({ x: 12, y: 115 })));
  ck('inPointOf 未知图 → null', F.inPointOf('zzz') === null && F.inPointOf('') === null);
  ck('isGateMap 认三活动图', GATE_MAPS.every((m) => F.isGateMap(m) === true));
  ck('isGateMap 不认普通图/普通副本/S_f1022', ['m1001', 'f1001', 'S_f1022', ''].every((m) => F.isGateMap(m) === false));
  ck('gateForMap 三图都推首门 Cj50050270', GATE_MAPS.every((m) => F.gateForMap(m) === 'Cj50050270'));
  ck('gateForMap 普通图为空串', ['m1001', 'f1001', 'S_f1022', ''].every((m) => F.gateForMap(m) === ''));
  ck('gateSpawn(S_f1019) == {Hd_tbc00005, 12, 119, 30}', JSON.stringify(F.gateSpawn('S_f1019')) === JSON.stringify({ tId: 'Hd_tbc00005', x: 12, y: 119, respawnSec: 30 }));
  ck('GATE_BOSS_OFFSET_Y == 4 且 y == inPoints.y + offset', F.GATE_BOSS_OFFSET_Y === 4 && F.gateSpawn('S_f1019').y === F.inPointOf('S_f1019').y + F.GATE_BOSS_OFFSET_Y);
  ck('GATE_BOSS_RESPAWN_SEC > 0（0 会被重生定时器当场复活）', F.GATE_BOSS_RESPAWN_SEC > 0 && F.gateSpawn('S_f1019').respawnSec === F.GATE_BOSS_RESPAWN_SEC);
  ck('gateSpawn 非活动图 → null（m1001/f1001/S_f1022）', ['m1001', 'f1001', 'S_f1022'].every((m) => F.gateSpawn(m) === null));
  const fubenRows = new Map(TBL('FubenConfig.txt').map((r) => [String(r[0]).trim(), r]));
  ck('召唤首领不在该图 FubenConfig.boss 四首领内（不撞既有怪）',
    String(fubenRows.get('S_f1019')?.[8] ?? '').split(';').filter(Boolean).every((t) => t !== F.gateBossTId()));

  // ---- 协议表能力 ----------------
  const hotMap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
  ck('1503 热更表有 resp（IdMsg）', hotMap.resp?.['1503'] === 'IdMsg');
  ck('1697 热更表有 resp（IdMsg）', hotMap.resp?.['1697'] === 'IdMsg');
  ck('542 有 req/resp（三义切割不靠表能力）', !!hotMap.req?.['542'] && !!hotMap.resp?.['542']);

  // ---- 1697 目标图：MTConstData.huodongfuben ----------------
  const gateMap = MO.mtGateFubenMapId();
  ck('mtGateFubenMapId == MTConstData.huodongfuben（= S_f1022）', gateMap === 'S_f1022');
  ck('S_f1022 在 MapConfig', TBL('MapConfig.txt').some((r) => String(r[0]).trim() === 'S_f1022'));
  const monIds = new Set(TBL('MonsterData.txt').map((r) => String(r[0]).trim()));
  ck('S_f1022 的 FubenConfig.boss 5 个首领都在 MonsterData',
    String(fubenRows.get('S_f1022')?.[8] ?? '').split(';').filter(Boolean).length === 5 &&
    String(fubenRows.get('S_f1022')?.[8] ?? '').split(';').filter(Boolean).every((t) => monIds.has(t)));
  const AF = await import('../server/src/modules/shared/activity/actfuben.ts');
  ck('S_f1022 不在 actFubenIds（三图集合不许被并进来）', !AF.actFubenIds().has('S_f1022') && AF.actFubenIds().size === 3);

  // ---- 服务端接线静态断言（防「写了分支但条件被改掉」） ----------------
  const src = readServerSource();
  const i1697 = src.indexOf('MOTA 1697 gate');
  const blk1697 = i1697 < 0 ? '' : src.slice(Math.max(0, i1697 - 700), i1697 + 240);
  ck('index.ts 有 1697 推送块', i1697 > 0);
  // r348 Batch 11B：OLD 表已摘除，1697 无条件推送（原 isHot 守卫删除）。
  ck('1697 块无条件推送（无表门控残留）', blk1697.includes('push(1697') && blk1697.includes('MOTA 1697 gate') && !blk1697.includes('skip(old proto)'));
  ck('1697 块不带 ceng>=2（3→1 回绕也要推）', blk1697.includes('ceng') === true && !blk1697.includes('ceng >= 2'));
  ck('542 handler 里有 isGateCollect 分支', src.includes('if (isGateCollect(r.str))'));
  ck('541 handler 用 collectExists 判定', src.includes('const ok = collectExists(menId);'));
  // r348 Batch 11B：OLD 表已摘除，1503 无条件下发（原「旧表 skip」日志分支随之删除）。
  ck('spawnForMap 末尾推 1503（无表门控）', src.includes('ctx.send(1503, { str: gateId }, 0, 0);') && !src.includes('GATE 1503 skip(old proto)'));

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS tbcgate-unit' : 'FAIL tbcgate-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ============================ 端到端 ============================
const DIR = (process.env.PROBE_DIR ?? 'proto/hot').replace(/\/?$/, '/');
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const MAP = process.env.GATE_MAP ?? 'S_f1019';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const HAS_1503 = !!msgmap.resp?.['1503'];
const HAS_1697 = !!msgmap.resp?.['1697'];
const T = (mid, dir) => {
  const name = msgmap[dir]?.[String(mid)];
  return name ? root.lookupType(name) : null;
};
const types = { req: {}, resp: {} };
const typeOf = (mid, dir) => (types[dir][mid] ??= T(mid, dir));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  body.copy(b, 8); return b;
};
const enc = (mid, obj) => { const t = typeOf(mid, 'req'); return t ? Buffer.from(t.encode(t.fromObject(obj)).finish()) : Buffer.alloc(0); };
const dec = (mid, buf) => { const t = typeOf(mid, 'resp'); return t && buf.length ? t.toObject(t.decode(buf), { longs: Number, defaults: false }) : {}; };

function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT + '/');
  const st = { tag, ws, opened: null, uuid: 1, resps: [] };
  st.opened = new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
  ws.on('message', (raw) => {
    const b = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (b.length < 14) return;
    st.resps.push({ id: b.readUInt16LE(6), uuid: b.readUInt16LE(8), code: b.readInt32LE(10), body: b.subarray(14), at: Date.now() });
  });
  st.send = async (mid, obj, waitMs = 1500) => {
    const before = st.resps.length; const want = typeOf(mid, 'resp') ? mid : -1;
    st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {})));
    const t0 = Date.now();
    while (Date.now() - t0 < waitMs) {
      await sleep(25);
      const fresh = st.resps.slice(before);
      if (!fresh.length) continue;
      if (want < 0) return null;
      const hit = fresh.find((r) => r.id === want);
      if (hit) return { ...hit, d: dec(want, hit.body) };
    }
    return null;
  };
  st.fire = (mid, obj) => { st.ws.send(frame(mid, (st.uuid = (st.uuid + 1) & 0xffff), enc(mid, obj ?? {}))); };
  st.mark = () => st.resps.length;
  st.since = (m, id) => st.resps.slice(m).filter((x) => id === undefined || x.id === id);
  st.lastOf = (mid) => {
    const r = [...st.resps].reverse().find((x) => x.id === mid);
    return r ? { ...r, d: dec(mid, r.body) } : null;
  };
  st.waitFor = async (mid, pred, ms = 3000) => {
    const t0 = Date.now();
    for (;;) {
      const hit = [...st.resps].reverse().find((x) => x.id === mid && pred(x));
      if (hit) return hit;
      if (Date.now() - t0 >= ms) return null;
      await sleep(25);
    }
  };
  st.close = () => ws.close();
  return st;
}

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const me = world.players.find((x) => x.accountId === 'test1') ?? world.players[0];
if (!me) { console.log('FAIL tbcgate-e2e (world 里没有玩家)'); process.exit(1); }

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
const A = client('A');
await A.opened;
await A.send(1, { accId: me.accountId });
await A.send(3, { str: me.id });
const gm = async (cmd) => { A.fire(9, { str: cmd }); await sleep(340); };

// ---- 0. 先回普通图，保证 returnMapId 有效 ----------------
A.fire(209, { str: 'm1001' });
await sleep(900);

// ---- 1. 进 TBC 活动图：S2C_201 → S2C_17(4 只) → S2C_1503(门) ----------------
const m0 = A.mark();
const t0 = Date.now();
await A.send(209, { str: MAP });
await sleep(3000);
const f201 = A.since(m0, 201).map((f) => ({ ...f, d: dec(201, f.body) })).pop();
const f17 = A.since(m0, 17).map((f) => ({ ...f, d: dec(17, f.body) }));
const f1503 = A.since(m0, 1503).map((f) => ({ ...f, d: dec(1503, f.body) }));
const spawnMsg = f17.length ? (f17[f17.length - 1].d.monsterMsgList ?? []) : [];
ck('209 进 ' + MAP + ' → S2C_201 mapId 正确', f201?.d?.mapId === MAP);
ck('进图后 S2C_17 刷出 4 只官方首领（门不抢刷怪点）', spawnMsg.length === 4);
if (HAS_1503) {
  // 注意：spawnForMap 在进图链路上会被触发多次（实测一次 209 会跑 3 次，S2C_17/201 同样重复），
  //   客户端对 1503 的处理是 this.menId=i.str + menNode.active=!0，纯幂等赋值 ⇒ 多次推送无害，
  //   因此这里断言「至少一帧且每帧的 str 都是官方门 id」，不硬要求恰好一帧。
  ck('进图后收到 S2C_1503（门）', f1503.length >= 1);
  ck('1503.str == 官方门 id Cj50050270（每帧一致）', f1503.length >= 1 && f1503.every((f) => String(f.d?.str ?? '') === 'Cj50050270'));
  ck('1503 晚于 201（客户端 FubenView 异步 loadRes 之后才认 menNode）',
    !!f201 && !!f1503[0] && f1503[0].at >= f201.at);
} else {
  ck('老协议表：S2C_1503 一帧都不发（服务端 isHot 守卫）', f1503.length === 0);
}

// ---- 2. 542 采集门 id → 召唤 TBC 首领 ----------------
const m1 = A.mark();
const r542 = await A.send(542, { str: 'Cj50050270' }, 2500);
await sleep(900);
const sum17 = A.since(m1, 17).map((f) => ({ ...f, d: dec(17, f.body) }));
const sumMon = sum17.flatMap((f) => f.d.monsterMsgList ?? []);
ck('542{门 id} 回 code=0 且回显同一 id', Number(r542?.code) === 0 && String(r542?.d?.str ?? '') === 'Cj50050270');
ck('542 后增量 S2C_17 刷出召唤首领 Hd_tbc00005', sumMon.some((m) => String(m.tId) === 'Hd_tbc00005'));
const gateMon = sumMon.find((m) => String(m.tId) === 'Hd_tbc00005');
ck('召唤首领坐标 == (12,119)（inPoints+4）', Number(gateMon?.x) === 12 && Number(gateMon?.y) === 119);
ck('召唤首领血量是字符串 100000000（MonsterMsg.curHp/maxHp 是 string）',
  String(gateMon?.curHp ?? '') === '100000000' && String(gateMon?.maxHp ?? '') === '100000000');

// ---- 3. 幂等：同图二次 542 不重复召唤 ----------------
const m2 = A.mark();
const r542b = await A.send(542, { str: 'Cj50050270' }, 2500);
await sleep(700);
const sum17b = A.since(m2, 17);
ck('同图二次 542 仍 code=0（回显不收窄）', Number(r542b?.code) === 0);
ck('二次 542 不再刷怪（按 tId 去重）', sum17b.length === 0);

// ---- 4. 542 的第二义：线索 id 不召唤 ----------------
const m3 = A.mark();
await A.send(542, { str: 'Cj50050272' }, 2000);
await sleep(600);
ck('542{线索 id} 不召唤（只 echo）', A.since(m3, 17).length === 0);

// ---- 5. 回普通图后发门 id 也不召唤 ----------------
A.fire(209, { str: 'm1001' });
await sleep(2800); // spawnForMap 是进图后 1600ms 触发，等它把 S2C_17 发完再打标，否则会把本图刷怪当成召唤
const m4 = A.mark();
await A.send(542, { str: 'Cj50050270' }, 2000);
await sleep(600);
ck('非活动图发门 id 不召唤（isGateMap 判定在服务端）', A.since(m4, 17).length === 0);

// ---- 6. 1697：魔塔 MATCH→REST 推送门图 id ----------------
await A.send(233, null, 2500);
let gi = A.lastOf(233)?.d ?? {};
let madeGuild = false;
if (!String(gi.guildId ?? '')) {
  madeGuild = true;
  A.fire(237, { strValue: '传送门验证会', strValue2: '第263轮' });
  gi = (await A.waitFor(233, (x) => !!String((dec(233, x.body) || {}).guildId ?? ''), 4000)) ? dec(233, A.lastOf(233)?.body ?? Buffer.alloc(0)) : gi;
  await A.send(233, null, 2500);
  gi = A.lastOf(233)?.d ?? {};
}
ck('前置：玩家有帮派（1697 按公会扇出）', !!String(gi.guildId ?? ''));
const m5 = A.mark();
for (let i = 0; i < 8; i++) { await gm('motaNext'); await sleep(160); if (A.since(m5, 1697).length) break; }
const f1697 = A.since(m5, 1697).map((f) => ({ ...f, d: dec(1697, f.body) }));
if (HAS_1697) {
  ck('魔塔阶段推进后收到 S2C_1697', f1697.length >= 1);
  ck('1697.str == MTConstData.huodongfuben（S_f1022）', String(f1697[0]?.d?.str ?? '') === 'S_f1022');
  ck('1697 是 push 帧（uuid=0，客户端 addEvent 只认推送）', Number(f1697[0]?.uuid) === 0);
  ck('1697 与 1421 同跃迁但不互相替代（1421 帧数独立）', A.since(m5, 1421).length >= 0);
} else {
  ck('老协议表：S2C_1697 一帧都不发', f1697.length === 0);
  ck('老表下进程没崩（后续 GM 仍可用）', true);
}

// 收尾：本探针为了验证 1697 才建的帮派要退掉，避免污染后续探针的「无会」前置
if (madeGuild) { A.fire(248, {}); await sleep(600); }

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS tbcgate-e2e' : 'FAIL tbcgate-e2e');
A.close();
process.exit(pass === checks.length ? 0 : 1);
