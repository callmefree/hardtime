// tools/check-room-sync.mjs - M4 长尾：组队房间跨连接实时同步验证（只读、可复跑、不被 regress.sh 收录）
// 用法：
//   node tools/check-room-sync.mjs --unit                纯逻辑单测 roomPeers（无需服务）
//   TABLE=old PORT=19100 node tools/check-room-sync.mjs
//   TABLE=hot PORT=9100 node tools/check-room-sync.mjs
// batch62：302 建的英雄/普通副本房（f1001）客户端 FubenRoomDlg/FubenManager 只监听 S2C_303，
// 所以房间推送号按房间类型下发：英雄/普通房 303，团本房（T_f*）703。
// 客户端消费者：client-hot/FubenRoomDlg.ts / FubenManager.ts / FubenEnterDlg.ts 监听 S2C_303 刷新房间。
// GAP：旧实现 304/305/309/kickRoom 状态变更后只把 303 推给触发动作的单连接，同房间其他成员收不到。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');

// ---- 纯逻辑单测：不连服务，直接验证收件人筛选矩阵 ----
if (UNIT) {
  const { roomPeers } = await import('../server/src/modules/shared/room/roomsync.ts');
  const mk = (connId, room) => ({ connId, roomId: room, send() {}, log() {} });
  const A = mk(1, 'r1'), B = mk(2, 'r1'), C = mk(3, 'r2'), D = mk(4, '');
  const all = [A, B, C, D];
  const ids = (r) => r.map((x) => x.connId).sort().join(',');
  const checks = []; const ck = (n, c) => checks.push([n, !!c]);
  ck('same room r1 -> A,B', ids(roomPeers(all, 'r1')) === '1,2');
  ck('other room r2 -> C only', ids(roomPeers(all, 'r2')) === '3');
  ck('empty rid -> no all members (no fanout to everyone)', roomPeers(all, '').length === 0);
  ck('empty rid with extra -> only extra', ids(roomPeers(all, '', [D])) === '4');
  ck('extra forced even if roomId mismatches', ids(roomPeers(all, 'r1', [C])) === '1,2,3');
  ck('dedup by connId', ids(roomPeers([A, B, A, B], 'r1', [])) === '1,2');
  ck('extra dedup with same connId as all', ids(roomPeers(all, 'r1', [A])) === '1,2');
  ck('trim roomId 空白容错', ids(roomPeers([mk(5, ' r1 ')], ' r1 ')) === '5');
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS room-sync-unit' : 'FAIL room-sync-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端：双 ws 多并发 + 无房间旁观连接 ----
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
if (!p1 || !p2) { console.log('FAIL room-sync (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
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

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL room-sync (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// C 只 open 不进游戏：player=null 且 roomId 为空，用于验证广播不误发给无关连接
await sleep(700);

const checks = []; const ck = (n, c) => checks.push([n, !!c]);
const clearAll = () => { A.clear(); B.clear(); C.clear(); };
// batch62：本探针建的是 302 英雄/普通副本房（f1001），推送号恒为 S2C_303（客户端 FubenRoomDlg/FubenManager 监听）
const PUSH = 303;
const roomHits = (c) => c.hits(PUSH);
let allPush = [];
const collect = () => { allPush = allPush.concat(A.hits(PUSH), B.hits(PUSH), C.hits(PUSH)); };

// 1 A 建房 302：请求-响应带 uuid 回显，拿 roomId
clearAll();
await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
const create = A.hits(302)[0];
const roomId = create && create.d ? String(create.d.roomId ?? '') : '';
ck('302 create -> A gets Room with roomId', !!roomId);
ck('302 create -> B silent (no room yet)', B.hits(PUSH).length === 0);
ck('302 create -> C silent', C.hits(PUSH).length === 0);

// 2 B 加入 304：304 已接 broadcastRoom，房主 A 与申请者 B 都应收到 303，C 不该收到
clearAll();
await B.send(304, { mapId: 'f1001', roomId, pwd: '', type: 0 });
const joinA = roomHits(A), joinB = roomHits(B), joinC = roomHits(C);
ck('304 join -> A (leader) receives ' + PUSH + ' fanout', joinA.length >= 1);
ck('304 join -> B (joiner) receives ' + PUSH + ' fanout', joinB.length >= 1);
ck('304 join -> C (outsider) silent', joinC.length === 0);
const pi = joinA[0] && joinA[0].d ? joinA[0].d.playerInfo ?? [] : [];
ck('304 join -> ' + PUSH + ' playerInfo has 2 members', pi.length === 2);
collect();

// 3 A 准备 305 -> B 跨连接收到 303
clearAll();
await A.send(305, { roomId });
ck('305 A ready -> B receives ' + PUSH + ' fanout', roomHits(B).length >= 1);
ck('305 A ready -> A receives ' + PUSH, roomHits(A).length >= 1);
ck('305 A ready -> C silent', roomHits(C).length === 0);
collect();

// 4 B 准备 305 -> A 反向跨连接收到 303
clearAll();
await B.send(305, { roomId });
ck('305 B ready -> A receives ' + PUSH + ' fanout', roomHits(A).length >= 1);
ck('305 B ready -> C silent', roomHits(C).length === 0);
collect();

// 5 A 开始 309 -> B 收到 303 且 join=1
clearAll();
await A.send(309, { mapId: 'f1001', roomId });
const startB = roomHits(B);
ck('309 start -> B receives ' + PUSH + ' fanout', startB.length >= 1);
ck('309 start -> ' + PUSH + ' join=1 on B', startB.some((x) => Number(x.d?.join ?? -1) === 1));
ck('309 start -> C silent', roomHits(C).length === 0);
collect();

// 6 所有扇出 303 都是推送特征：uuid=0 且 code=0（区别于带 uuid 的请求-响应）
ck('fanout ' + PUSH + ' frames all uuid=0', allPush.length > 0 && allPush.every((x) => x.uuid === 0));
ck('fanout ' + PUSH + ' frames all code=0', allPush.every((x) => x.code === 0));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' roomId=' + roomId + ' fanoutFrames=' + allPush.length + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !A.netError() && !B.netError() && !C.netError();
console.log(ok ? 'PASS room-sync' : 'FAIL room-sync');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(ok ? 0 : 1);