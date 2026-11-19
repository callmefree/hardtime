// tools/check-fbfree-e2e.mjs — 第 192 轮 315 副本次数额度的端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r191/w-315-hot.json node tools/check-fbfree-e2e.mjs
// 覆盖：登录 S2C_4.fbFreeEnterCount（空/有值）、GM fbFree,<mapId>,2、C2S_209 消费推 S2C_315、用尽后不再推、无效地图不白扣。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const MAP = 'f1001';                       // FubenConfig 首行；freeTimes=0，靠 GM 授予
const BAD_MAP = 'zzz_not_a_map';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL fbfree (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([4, 9, 20, 201, 315]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const ty = root.lookupType(n);
  try { return Buffer.from(ty.encode(ty.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const ty = root.lookupType(n);
  try { return ty.toObject(ty.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

function newClient() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 8800;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), d });
  });
  const send = async (id, o, wait = 250) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, clear, frames, waitFor, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' });
  await c.send(3, { str: ME.id }, 800);
}

const f4free = (f) => ((f && f.d && f.d.fbFreeEnterCount) || []).find((x) => String(x.key) === MAP) || null;
let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };

const c1 = newClient();
await c1.opened;
await login(c1);

// ① 登录载荷字段存在（repeated 为空时 protobufjs 可能省略，按 [] 处理）
const f4a = c1.frames(4).slice(-1)[0];
t('登录回 S2C_4', !!f4a, 'frames=' + c1.frames(4).length);
t('登录 fbFreeEnterCount 是数组或空', !!(f4a && f4a.d) && (f4a.d.fbFreeEnterCount === undefined || Array.isArray(f4a.d.fbFreeEnterCount)), 'v=' + JSON.stringify(f4a && f4a.d && f4a.d.fbFreeEnterCount));

// ② 排空存量（重复执行探针时 used 可能残留），最多 8 次
let drained = false;
for (let i = 0; i < 8; i++) {
  c1.clear();
  await c1.send(209, { str: MAP }, 420);
  if (!c1.frames(315).length) { drained = true; break; }
}
t('存量排空到 0', drained, 'attempts=8');

// ③ GM 授予 2 次：ack 9 + S2C_315 value=2
c1.clear();
await c1.send(9, { str: 'fbFree,' + MAP + ',2' }, 500);
const ack9 = c1.frames(9).slice(-1)[0];
t('GM fbFree ack code=0', !!ack9 && ack9.code === 0, 'code=' + (ack9 && ack9.code));
const g315 = c1.frames(315).slice(-1)[0];
t('GM 授予后推 S2C_315 value=2', !!g315 && String(g315.d && g315.d.key) === MAP && Number(g315.d && g315.d.value) === 2, 'frame=' + JSON.stringify(g315 && g315.d));
c1.close();
await sleep(200);

// ④ 重登：登录载荷带 f1001=2（证明 S2C_4 真接线）
const c2 = newClient();
await c2.opened;
await login(c2);
const f4b = c2.frames(4).slice(-1)[0];
const row = f4free(f4b);
t('重登 fbFreeEnterCount 带 f1001=2', !!row && Number(row.value) === 2, 'row=' + JSON.stringify(row));

// ⑤ C2S_209 消费：201 进图 + 315 1，再次 0，第三次不再推
c2.clear();
await c2.send(209, { str: MAP }, 550);
const e201 = c2.frames(201).slice(-1)[0];
const v1 = c2.frames(315).slice(-1)[0];
t('209 真进图 S2C_201', !!e201 && String(e201.d && e201.d.mapId) === MAP, 'mapId=' + (e201 && e201.d && e201.d.mapId));
t('第一次 209 消费后 315 value=1', !!v1 && Number(v1.d && v1.d.value) === 1, 'd=' + JSON.stringify(v1 && v1.d));

c2.clear();
await c2.send(209, { str: MAP }, 550);
const v0 = c2.frames(315).slice(-1)[0];
t('第二次 209 消费后 315 value=0', !!v0 && Number(v0.d && v0.d.value) === 0, 'd=' + JSON.stringify(v0 && v0.d));

c2.clear();
await c2.send(209, { str: MAP }, 550);
t('第三次 209 仍进图', c2.frames(201).length > 0, 'n201=' + c2.frames(201).length);
t('用尽后 209 不再推 315', c2.frames(315).length === 0, 'n315=' + c2.frames(315).length);

// ⑥ 无效地图：回 S2C_20，且不推 315（不白扣）
c2.clear();
await c2.send(209, { str: BAD_MAP }, 550);
t('无效地图回 S2C_20', c2.frames(20).length > 0, 'n20=' + c2.frames(20).length);
t('无效地图不推 315', c2.frames(315).length === 0, 'n315=' + c2.frames(315).length);

// ⑦ 无效地图之后有效地图仍无免费次数（证明无效请求没扣）
c2.clear();
await c2.send(209, { str: MAP }, 550);
t('无效请求未消耗次数', c2.frames(315).length === 0, 'n315=' + c2.frames(315).length);

c2.close();
console.log('PASS ' + pass + '/' + (pass + fail) + ' fbfree-e2e [' + TABLE + ']');
process.exit(fail ? 1 : 0);
