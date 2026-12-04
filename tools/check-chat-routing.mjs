// tools/check-chat-routing.mjs - M4 长尾 resp:352 聊天分流验证（只读、可复跑、不被 regress.sh 收录）
// 用法：
//   node tools/check-chat-routing.mjs --unit              纯逻辑单测 chatRecipients（无需服务）
//   TABLE=old PORT=9100 node tools/check-chat-routing.mjs
//   TABLE=hot PORT=19101 node tools/check-chat-routing.mjs
//   HOST=192.168.1.36 TABLE=hot PORT=9100 ...           经宿主 relay 同入口
//   WORLD_FILE=/path/world.json 覆盖角色存档路径
// 客户端频道枚举 client-hot/Const.ts CHANNEL_TAG:
//   CURRENT=0 WORLD=1 GROUP=2 GUILD=3 PRIVATE=4 JIHESHI=5 BATTLEFRONT=6 MOTA=7 ALL=8
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 纯逻辑单测：不连服务，直接验证收件人筛选矩阵（覆盖端到端测不到的同 guild/room 正向路径） ----
if (UNIT) {
  const { chatRecipients, CHAT } = await import('../server/src/modules/social/chat.ts');
  const mk = (connId, id, opts = {}) => ({ connId, player: { id, guild: opts.guild }, roomId: opts.room, send() {}, log() {} });
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const A = mk(1, 'pa', { guild: { id: 'g1' }, room: 'r1' });
  const B = mk(2, 'pb', { guild: { id: 'g1' }, room: 'r1' });
  const C = mk(3, 'pc', { guild: { id: 'g2' }, room: 'r2' });
  const D = mk(4, 'pd', {});
  const all = [A, B, C, D];
  const ids = (r) => r.map((x) => x.connId).sort().join(',');
  ck('PRIVATE to pb -> sender+pb only', ids(chatRecipients(A, all, CHAT.PRIVATE, 'pb')) === '1,2');
  ck('PRIVATE ghost -> sender only', ids(chatRecipients(A, all, CHAT.PRIVATE, 'ghost')) === '1');
  ck('PRIVATE empty target -> sender only', ids(chatRecipients(A, all, CHAT.PRIVATE, '')) === '1');
  ck('GUILD g1 -> sender+same-guild B', ids(chatRecipients(A, all, CHAT.GUILD, '')) === '1,2');
  ck('GROUP r1 -> sender+same-room B', ids(chatRecipients(A, all, CHAT.GROUP, '')) === '1,2');
  ck('WORLD -> all four', ids(chatRecipients(A, all, CHAT.WORLD, '')) === '1,2,3,4');
  ck('CURRENT -> all four', ids(chatRecipients(A, all, CHAT.CURRENT, '')) === '1,2,3,4');
  // 无 guild/room 的发送者：GUILD/GROUP 结果退化为只有自己，不泄露给无关连接
  ck('GUILD sender without guild -> self only', ids(chatRecipients(D, all, CHAT.GUILD, '')) === '4');
  ck('GROUP sender without room -> self only', ids(chatRecipients(D, all, CHAT.GROUP, '')) === '4');
  // 去重：all 里重复出现同一 connId 不应重复投递
  ck('dedup by connId', ids(chatRecipients(A, [A, B, A, B, C], CHAT.WORLD, '')) === '1,2,3');
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS chat-routing-unit' : 'FAIL chat-routing-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端双表验证 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL chat-routing (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }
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
    const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (id !== 352) return;
    let d = null; try { d = len > 0 ? dec(352, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push(d);
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(320); };
  const clear = () => { got.length = 0; };
  const hits = (tag) => got.filter((d) => d && String(d.msg ?? '') === tag);
  return { ws, send, clear, hits, got, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const a = client('A'), b = client('B');
await Promise.all([a.opened, b.opened]);
if (a.netError() || b.netError()) { console.log('FAIL chat-routing (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
await login(a, 'test1', p1.id);
await login(b, 'test2', p2.id);
await sleep(700);
a.clear(); b.clear();

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);
async function trial(type, targetId, tag) {
  a.clear(); b.clear();
  await a.send(351, { idx: 0, type, msg: tag, name: '', svrId: '1', playerId: targetId });
  await sleep(500);
  return { a: a.hits(tag), b: b.hits(tag) };
}

// 1 私聊目标不存在：sender 自己拿到 uuid 回显，B 不该收到
let r = await trial(4, 'ghost-no-such-player', 'priv-none');
ck('PRIVATE ghost -> A gets echo, B silent', r.a.length >= 1 && r.b.length === 0);
// 2 私聊目标 = test2：A/B 都收到，且 B 帧里 targetId 正确
r = await trial(4, p2.id, 'priv-ok');
ck('PRIVATE to test2 -> A+B both', r.a.length >= 1 && r.b.length >= 1);
ck('PRIVATE B frame targetId=test2', r.b.some((d) => String(d.targetId ?? '') === p2.id));
// 3 公会频道：两端都无 guild，B 不该收到
r = await trial(3, '', 'guild');
ck('GUILD (no guild) -> B silent', r.a.length >= 1 && r.b.length === 0);
// 4 组队频道：两端都无 roomId，B 不该收到
r = await trial(2, '', 'group');
ck('GROUP (no room) -> B silent', r.a.length >= 1 && r.b.length === 0);
// 5 世界频道：保持旧行为，全体广播
r = await trial(1, '', 'world');
ck('WORLD -> A+B both', r.a.length >= 1 && r.b.length >= 1);
// 6 HOT 表新增字段：senderRace / senderPid / pfLv 随 352 下发（OLD 表不含，跳过）
if (TABLE === 'hot') {
  const d = r.a[0] ?? {};
  ck('HOT 352 has senderRace=1', Number(d.senderRace ?? -1) === Number(p1.race ?? 0));
  ck('HOT 352 has senderPid', String(d.senderPid ?? '') === 'test1');
  ck('HOT 352 has pfLv=1', Number(d.pfLv ?? -1) === 1);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError() && !b.netError();
console.log(ok ? 'PASS chat-routing' : 'FAIL chat-routing');
a.ws.close(); b.ws.close();
process.exit(ok ? 0 : 1);
