// tools/check-scene-instance.mjs - 第 73 轮 多场景实例隔离验证（只读、可复跑、不被 regress.sh 收录）
// 用法：
//   node tools/check-scene-instance.mjs --unit          纯逻辑单测 sceneKeyOf + mpJoin 隔离
//   TABLE=old PORT=19101 node tools/check-scene-instance.mjs
//   TABLE=hot PORT=19102 node tools/check-scene-instance.mjs
// GAP：byMap 原只用 mapId 作 key，同一副本 f1001 的所有队伍挤一个 Set，不同队伍互见（S2C_16/19）。
// 修复：复合 sceneKey = mapId#roomId（仅 f 前缀副本 + 非空 roomId 分实例），默认退化纯 mapId。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测：sceneKeyOf 矩阵 + mpJoin 假 peer 实例隔离 ----
if (UNIT) {
  const M = await import('../server/src/core/multiplayer.ts');
  const { sceneKeyOf } = M;
  const checks = []; const ck = (n, c) => checks.push([n, !!c]);
  ck('city no room -> plain mapId', sceneKeyOf('m1001', '') === 'm1001');
  ck('city with room -> still plain (no split)', sceneKeyOf('m1001', 'r1') === 'm1001');
  ck('dungeon no room -> plain (solo)', sceneKeyOf('f1001', '') === 'f1001');
  ck('dungeon + room -> instance key', sceneKeyOf('f1001', 'r1') === 'f1001#r1');
  ck('roomId trimmed', sceneKeyOf('f1001', '  r1  ') === 'f1001#r1');
  ck('two parties differ', sceneKeyOf('f1001', 'r1') !== sceneKeyOf('f1001', 'r2'));
  ck('party vs solo differ', sceneKeyOf('f1001', 'r1') !== sceneKeyOf('f1001', ''));
  ck('different dungeon differ', sceneKeyOf('f1001', 'r1') !== sceneKeyOf('f1002', 'r1'));
  ck('null mapId -> default m1001', sceneKeyOf(null, 'r1') === 'm1001');
  ck('null roomId -> plain dungeon', sceneKeyOf('f1001', null) === 'f1001');
  ck('non-f-prefixed stays plain', sceneKeyOf('x1001', 'r1') === 'x1001');

  const mk = (connId, id, roomId) => ({
    // 第 189 轮：mpJoin 走 wvViewPlayer → playerview.ts equipListOf 要读 p.items，假 player 必须带该字段。
    connId, player: { id, name: id, lv: 10, race: 1, vocation: 1, sex: 1, mapId: 'f1001', items: [] },
    px: 0, py: 0, roomId, sent: [],
    send(mid, body) { this.sent.push({ mid, body }); },
    log() {},
  });
  const A = mk(1, 'pA', 'r1'), B = mk(2, 'pB', 'r2'), C = mk(3, 'pC', 'r1');
  M.mpJoin(A);
  M.mpJoin(B);
  M.mpJoin(C);
  const got16 = (x) => x.sent.filter((m) => m.mid === 16).flatMap((m) => (m.body.players ?? []).map((v) => v.playerMsg?.id));
  ck('unit: A sees C (same instance r1)', got16(A).includes('pC'));
  ck('unit: C sees A (same instance r1)', got16(C).includes('pA'));
  ck('unit: B sees nobody (isolated r2)', got16(B).length === 0);
  ck('unit: A does not see B (cross-instance)', !got16(A).includes('pB'));
  ck('unit: C does not see B (cross-instance)', !got16(C).includes('pB'));
  const keys = M.mpInstanceKeys();
  ck('unit: instance keys split by room', keys.includes('f1001#r1') && keys.includes('f1001#r2'));
  ck('unit: no plain f1001 key leaked', !keys.includes('f1001'));
  ck('unit: mpPeers(f1001) aggregates 3', M.mpPeers('f1001') === 3);
  ck('unit: mpPeers(f1001#r1) = 2', M.mpPeers('f1001#r1') === 2);
  ck('unit: mpOnlineCount = 3', M.mpOnlineCount() === 3);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS scene-instance-unit' : 'FAIL scene-instance-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：双 ws 多并发，双表 ----
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
const p2 = world.players.find((x) => x.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL scene-instance (missing test1/test2)'); process.exit(1); }
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
function client(tag) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    const uuid = b.readUInt16LE(8); const code = b.readInt32LE(10);
    let d = null;
    if (len > 0 && msgmap.resp[String(id)]) { try { d = dec(id, b.subarray(14)); } catch (e) { d = null; } }
    got.push({ id, uuid, code, len, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(300); };
  const clear = () => { got.length = 0; };
  const hits = (mid) => got.filter((x) => x.id === mid);
  return { tag, ws, send, clear, hits, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const A = client('A'), B = client('B');
await Promise.all([A.opened, B.opened]);
if (A.netError() || B.netError()) { console.log('FAIL scene-instance (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
await sleep(700);
// 前置归位：其他探针可能把两个角色留在别的图（例如大秘境 fmj1001），而基线要求两人都在普通副本 f1001
await A.send(209, { str: 'f1001' });
await B.send(209, { str: 'f1001' });
await sleep(900);

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const sees = (c, id) => c.hits(16).some((f) => (f.d?.players ?? []).some((v) => v.playerMsg?.id === id));

// r320 语义变更：两人都**无房间**用 209 进 f1001 时，各自是独立的单人副本实例（`f1001#p:<id>`），
// 必须互不可见。r319 之前他们把同一张单人副本挤在一个 byMap['f1001'] 里互相可见 —— 那正是本轮
// 修掉的缺陷（抢怪、串剧情进度）。所以这里的基线断言从「互见」翻转为「互不可见」。
ck('baseline(r320): A does NOT see B in solo f1001', !sees(A, p2.id));
ck('baseline(r320): B does NOT see A in solo f1001', !sees(B, p1.id));
ck('baseline(r320): no cross 16 in solo f1001', A.hits(16).length === 0 && B.hits(16).length === 0);

// Phase 1: 各建一队 -> 迁移到两个实例
A.clear(); B.clear();
await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
await B.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
const rA = A.hits(302)[0]?.d?.roomId ?? '';
const rB = B.hits(302)[0]?.d?.roomId ?? '';
ck('302 A got roomId', !!rA);
ck('302 B got distinct roomId', !!rB && rA !== rB);
// r320：两人原本都在各自的 solo 实例里，建房只是把场景键从 `#p:` 换成 `#r:`，场景里没有别人，
// 所以这里不再有 S2C_21 离场广播（r319 的 21 是「从共享 f1001 挤出来」的副产物）。
ck('r320: solo -> room migration emits no 21 (nobody else in scene)', B.hits(21).length === 0);

// Phase 1 isolation：清屏后各发 27 / 13，验证不互见、不扇出
A.clear(); B.clear();
await A.send(27, { str: '' });
await B.send(27, { str: '' });
ck('isolated: A roster has no B', !A.hits(27).some((f) => (f.d?.players ?? []).some((v) => v.id === p2.id)));
ck('isolated: B roster has no A', !B.hits(27).some((f) => (f.d?.players ?? []).some((v) => v.id === p1.id)));
A.clear(); B.clear();
await A.send(13, { id: p1.id, mapId: 'f1001', points: [{ x: 110, y: 66, px: 110, py: 66 }] });
ck('isolated: A move does NOT fan out 19 to B', B.hits(19).length === 0);
ck('isolated: no 16 cross-instance', !sees(A, p2.id) && !sees(B, p1.id));

// Phase 2: B 加入 A 的房 304 -> 迁移到同一实例 f1001#rA -> 互见/扇出
A.clear(); B.clear();
await B.send(304, { mapId: 'f1001', roomId: rA, pwd: '', type: 0 });
ck('merged: A sees B via S2C_16', sees(A, p2.id));
ck('merged: B sees A via S2C_16', sees(B, p1.id));
A.clear(); B.clear();
await A.send(13, { id: p1.id, mapId: 'f1001', points: [{ x: 100, y: 60, px: 100, py: 60 }] });
await B.send(13, { id: p2.id, mapId: 'f1001', points: [{ x: 104, y: 62, px: 104, py: 62 }] });
A.clear(); B.clear();
await A.send(27, { str: '' });
ck('merged: A roster now contains B', A.hits(27).some((f) => (f.d?.players ?? []).some((v) => v.id === p2.id)));
A.clear(); B.clear();
await A.send(13, { id: p1.id, mapId: 'f1001', points: [{ x: 110, y: 66, px: 110, py: 66 }] });
ck('merged: A move fans out 19 to B', B.hits(19).some((f) => f.d?.id === p1.id));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' rA=' + rA + ' rB=' + rB + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !A.netError() && !B.netError();
console.log(ok ? 'PASS scene-instance' : 'FAIL scene-instance');
A.ws.close(); B.ws.close();
process.exit(ok ? 0 : 1);