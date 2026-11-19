// tools/check-chat-integrated.mjs - 第 74 轮：聊天分流跨系统端到端集成验证（只读、可复跑、不被 regress.sh 收录）
// 价值：第 67 轮 chatRecipients 的 GUILD/GROUP 正向分支历轮只做 --unit 纯逻辑验证，
//       第 68 轮 roomsync 302/304 写 ctx.roomId、第 71 轮 guildsync canon 跨连接共享，
//       三者能否真实协同从未端到端跑过。本探针串起 建会/审批 + 建房/加入 + 聊天，实测正向分流。
// 用法：
//   TABLE=old PORT=9100 node tools/check-chat-integrated.mjs
//   TABLE=hot PORT=19101 WORLD_FILE=/path/world.json node tools/check-chat-integrated.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 ...            经宿主 relay 同入口
// 用例：A=test1（会长/房主）、B=test2（申请者/加入者）、C=只 open 不登录的旁观连接。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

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
if (!p1 || !p2) { console.log('FAIL chat-integrated missing test1/test2 in ' + WORLD); process.exit(1); }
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
    got.push({ id, uuid, code, d });
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(340); };
  const clear = () => { got.length = 0; };
  const hits = (tag) => got.filter((f) => f.id === 352 && f.d && String(f.d.msg ?? '') === tag);
  const resps = (mid) => got.filter((f) => f.id === mid && f.uuid !== 0 && f.d);
  return { tag, ws, send, clear, hits, resps, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };
const clearAll = (...cs) => { for (const c of cs) c.clear(); };

const A = client('A'), B = client('B'), C = client('C');
await Promise.all([A.opened, B.opened, C.opened]);
if (A.netError() || B.netError() || C.netError()) { console.log('FAIL chat-integrated ws connect error ' + HOST + ':' + PORT); process.exit(1); }
await login(A, 'test1', p1.id);
await login(B, 'test2', p2.id);
// C 只 open 不进游戏：player=null 且 roomId 空，用于验证分流不误发给无关连接
await sleep(700);
const checks = []; const ck = (n, v) => checks.push([n, !!v]);

// 前置清理：A/B 都从无帮派起步（历轮探针可能残留 guild 状态）
clearAll(A, B, C);
await A.send(233, null);
if (A.resps(233).some((f) => f.d && f.d.guildId)) { await A.send(248, null); }
await B.send(233, null);
if (B.resps(233).some((f) => f.d && f.d.guildId)) { await B.send(248, null); }
await sleep(300);
clearAll(A, B, C);

async function trial(sender, type, targetId, tag) {
  clearAll(A, B, C);
  await sender.send(351, { idx: 0, type, msg: tag, name: '', svrId: '1', playerId: targetId });
  await sleep(500);
  return { a: A.hits(tag), b: B.hits(tag), c: C.hits(tag) };
}

// step1 建会 + 审批，先确认 canon 共享确实建立（若此步失败，后续 GUILD 失败可定位为共享问题）
await A.send(237, { strValue: '集成公会', strValue2: 'hi' });
await sleep(800); // 建会要 world.save + 竞技场榜同步
const gid = (A.resps(233)[0] && A.resps(233)[0].d) ? A.resps(233)[0].d.guildId : '';
ck('237 建会 -> 非空 guildId', !!gid);
await B.send(232, { strValue: gid, intValue: 1 });
await A.send(251, { id: 0, strs: [p2.id] });
clearAll(A, B, C);
await B.send(233, null);
ck('251 审批后 B 查 233 看到同 gid（canon 跨连接共享）', B.resps(233).some((f) => f.d && f.d.guildId === gid));

// step2 GUILD 正向：A/B 同公会，C 无关；双向各测一次
let r = await trial(A, 3, '', 'guild-pos');
ck('GUILD 正向 A 发 -> A 收到 uuid 回显', r.a.length >= 1);
ck('GUILD 正向 A 发 -> B（同公会）收到', r.b.length >= 1);
ck('GUILD 正向 A 发 -> C（无关连接）静默', r.c.length === 0);
r = await trial(B, 3, '', 'guild-rev');
ck('GUILD 反向 B 发 -> B 收到 uuid 回显', r.b.length >= 1);
ck('GUILD 反向 B 发 -> A（同公会）收到', r.a.length >= 1);
ck('GUILD 反向 B 发 -> C 静默', r.c.length === 0);

// step3 GROUP 正向：A 建房 302、B 加入 304，两端写 ctx.roomId；双向各测一次
clearAll(A, B, C);
await A.send(302, { mapId: 'f1001', zhanli: 5000, pwd: '', allocationType: 0, join: 0 });
const roomId = (A.resps(302)[0] && A.resps(302)[0].d) ? A.resps(302)[0].d.roomId : '';
ck('302 建房 -> 非空 roomId', !!roomId);
await B.send(304, { mapId: 'f1001', roomId, pwd: '', type: 0 });
r = await trial(A, 2, '', 'group-pos');
ck('GROUP 正向 A 发 -> A 收到 uuid 回显', r.a.length >= 1);
ck('GROUP 正向 A 发 -> B（同房间）收到', r.b.length >= 1);
ck('GROUP 正向 A 发 -> C（无房间）静默', r.c.length === 0);
r = await trial(B, 2, '', 'group-rev');
ck('GROUP 反向 B 发 -> B 收到 uuid 回显', r.b.length >= 1);
ck('GROUP 反向 B 发 -> A（同房间）收到', r.a.length >= 1);
ck('GROUP 反向 B 发 -> C 静默', r.c.length === 0);

// step4 WORLD 全体（含未登录 C，验证 default 分支不过滤）+ PRIVATE 精确
r = await trial(A, 1, '', 'world-all');
ck('WORLD -> A+B+C 都收到（全体广播语义）', r.a.length >= 1 && r.b.length >= 1 && r.c.length >= 1);
r = await trial(A, 4, p2.id, 'priv-ok');
ck('PRIVATE 到 B -> A+B 收到', r.a.length >= 1 && r.b.length >= 1);
ck('PRIVATE 到 B -> C 静默', r.c.length === 0);
r = await trial(A, 4, 'ghost', 'priv-ghost');
ck('PRIVATE 幽灵目标 -> 只 A 回显', r.a.length >= 1 && r.b.length === 0 && r.c.length === 0);

// step5 退公会后 GUILD 退化（selfGuild 空 -> 只自己）；末尾 A 也退会完成清理
await B.send(248, null);
r = await trial(B, 3, '', 'guild-degrade');
ck('GUILD 退化 B 退会后发 -> B 只自己', r.b.length >= 1);
ck('GUILD 退化 B 退会后发 -> A 收不到', r.a.length === 0);
ck('GUILD 退化 B 退会后发 -> C 收不到', r.c.length === 0);
await A.send(248, null);

const pass = checks.filter((x) => x[1]).length;
for (const x of checks) console.log((x[1] ? '  ok ' : 'FAIL ') + x[0]);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' gid=' + gid + ' roomId=' + roomId + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !A.netError() && !B.netError() && !C.netError();
console.log(ok ? 'PASS chat-integrated' : 'FAIL chat-integrated');
A.ws.close(); B.ws.close(); C.ws.close();
process.exit(ok ? 0 : 1);
