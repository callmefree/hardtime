// tools/probe-multi.mjs
// M3 多并发虚拟客户端探针：test1/test2 双账号双 ws 连接，验证 AOI 视野广播、名册、状态隔离。
// 断言覆盖：16 双向互见 / 27 名册含对端 / A 移动扇出 19 到 B / A 强化不污染 test2 存档 / A 离场 B 收 21。
// 由 tools/regress.sh 在 9100 服务上逐个调用；test2 角色由 tools/seed-multiplayer.py 幂等预置。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const WORLD = 'server/data/world.json';
const world = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const reqT = (id) => root.lookupType(msgmap.req[String(id)]);
const respT = (id) => root.lookupType(msgmap.resp[String(id)]);
const enc = (id, o) => { const t = reqT(id); return t.encode(t.fromObject(o ?? {})).finish(); };
const dec = (id, buf) => respT(id).toObject(respT(id).decode(buf), { longs: Number, defaults: false });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WATCH = new Set([16, 19, 21, 27]);
function client(tag) {
  const ws = new WebSocket('ws://127.0.0.1:9100');
  let seq = 900; let netError = false;
  const got = [];
  let resolveOpen;
  const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
    if (!WATCH.has(id) || !msgmap.resp[String(id)]) return;
    const payload = len > 0 ? b.subarray(14) : Buffer.alloc(0);
    let d = null; try { d = dec(id, payload); } catch {}
    got.push([id, d]);
    console.log('[' + tag + '] <- S2C_' + id, JSON.stringify(d).slice(0, 200));
  });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(350); };
  const get = (id) => got.filter(([x]) => x === id).map(([, d]) => d);
  const clear = () => { got.length = 0; };
  return { ws, send, get, clear, opened, netError: () => netError };
}
const login = async (c, accId, roleId) => { await c.send(1, { accId }); await c.send(3, { str: roleId }); };

const w0 = world();
const p1 = w0.players.find((p) => p.accountId === 'test1');
const p2 = w0.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL multi (missing test2; run tools/seed-multiplayer.py)'); process.exit(1); }
const checks = [];
const ck = (name, cond) => { checks.push([name, !!cond]); };

const a = client('A'), b = client('B');
await Promise.all([a.opened, b.opened]);
if (a.netError() || b.netError()) { console.log('FAIL multi (ws connect error)'); process.exit(1); }
await login(a, 'test1', p1.id);
await login(b, 'test2', p2.id);
await sleep(700);

// 16：B 登录后 mpJoin 双向推 AroundPlayer，A/B 各自看到对端
ck('A sees B via S2C_16', a.get(16).some((d) => (d?.players ?? []).some((v) => v.playerMsg?.id === p2.id)));
ck('B sees A via S2C_16', b.get(16).some((d) => (d?.players ?? []).some((v) => v.playerMsg?.id === p1.id)));

// 27：同场景在线名册含对端
a.clear(); b.clear();
await a.send(27, { str: '' });
ck('S2C_27 roster contains B', a.get(27).some((d) => (d?.players ?? []).some((v) => v.id === p2.id)));

// 摆位：A/B 各发一次 13 把 px/py 定在相近点（不依赖连接初值），清屏后单独测扇出
await a.send(13, { id: p1.id, mapId: p1.mapId, points: [{ x: 100, y: 60, px: 100, py: 60 }] });
await b.send(13, { id: p2.id, mapId: p2.mapId, points: [{ x: 104, y: 62, px: 104, py: 62 }] });
a.clear(); b.clear();
await a.send(13, { id: p1.id, mapId: p1.mapId, points: [{ x: 110, y: 66, px: 110, py: 66 }] });
await sleep(300);
ck('A move fans out S2C_19 to B', b.get(19).some((d) => d?.id === p1.id));

// 状态隔离：A 强化，test2 存档逐字节不变；并证明 A 自身确实变了（断言非空洞）
const snap2 = JSON.stringify(world().players.find((p) => p.accountId === 'test2'));
const snap1 = JSON.stringify(world().players.find((p) => p.accountId === 'test1'));
// 用部位 1（lv15 起，needLv=8）而不是部位 0：部位 0 的强化等级随回归累积到 188 后
// 需要角色 lv53，test1 只有 52，会走「需要等级」失败分支，让隔离性断言变成假红。
await a.send(53, { weidu: 2, buwei: 1 });
await sleep(400);
const after2 = JSON.stringify(world().players.find((p) => p.accountId === 'test2'));
const after1 = JSON.stringify(world().players.find((p) => p.accountId === 'test1'));
ck('state isolation: test2 save untouched by A', snap2 === after2);
ck('A strength changed test1 save (isolation meaningful)', snap1 !== after1);

// 21：A 离场，B 收到 removeThings
const netOk = !a.netError() && !b.netError();
a.clear(); b.clear();
a.ws.close();
await sleep(500);
ck('A leave -> B gets S2C_21 removeThings', b.get(21).some((d) => (d?.strs ?? []).includes(p1.id)));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && netOk;
console.log(ok ? 'PASS multi' : 'FAIL multi');
b.ws.close();
process.exit(ok ? 0 : 1);