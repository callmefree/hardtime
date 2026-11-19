// tools/check-c1.mjs — 第 189 轮 Batch-C1：187 公会召集 / 1119 公会伙伴方案 / 1123 对决不难度 端到端
// 用法：TABLE=hot PORT=9106 WORLD_FILE=... node tools/check-c1.mjs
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
const ME = world.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL c1 (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([1, 3, 4, 10, 11, 15, 20, 187, 1119, 1123]);
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  try { return Buffer.from(t.encode(t.fromObject(o)).finish()); } catch { return Buffer.alloc(0); }
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 1200;
const got = [];
let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
ws.on('open', () => resolveOpen());
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, at: Date.now() });
});
await opened;
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(90); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
await send(3, { str: ME.id });
await sleep(1200);

// ---- 187：线上恒空包（客户端 SkillQuick 没有 strValue*），双表都回包 ----
clear();
await send(187, {});
const f187 = await waitFrame(187);
ck('187 空包点击 code=0 且有 S2C_187 回包', f187?.code === 0 && f187?.id === 187);
clear();
await send(187, { index: 3, skillId: 'sk-9', auto: 1 });
const f187b = await waitFrame(187);
ck('187 线形状回显 index/skillId', f187b?.code === 0 && Number(f187b?.d?.index ?? -1) === 3 && f187b?.d?.skillId === 'sk-9');
ck('187 auto 只在 HOT 表出现', TABLE === 'hot' ? Number(f187b?.d?.auto ?? -1) === 1 : f187b?.d?.auto === undefined);
clear();
await send(187, { index: -5, skillId: '', auto: 0 });
ck('187 非法 index 被拒 code=-2', (await waitFrame(187))?.code === -2);
clear();
await send(187, { index: 1, skillId: '', auto: 0 });
ck('187 缺 skillId 被拒 code=-3', (await waitFrame(187))?.code === -3);

if (TABLE === 'hot') {
  const partner = ME.id + '-hb1';
  // ---- 1119：伙伴方案，仅 ack（hot 表无 resp） ----
  clear();
  await send(1119, { strValue: partner, intValue: 19 });
  const a1119 = await waitFrame(1119);
  ck('1119 合法伙伴+方案19 code=0 且零载荷', a1119?.code === 0 && a1119?.d == null);
  clear();
  await send(1119, { strValue: partner, intValue: 24 });
  ck('1119 方案越界被拒 code=-3', (await waitFrame(1119))?.code === -3);
  clear();
  await send(1119, { strValue: 'not-in-roster', intValue: 1 });
  ck('1119 名册外伙伴被拒 code=-2', (await waitFrame(1119))?.code === -2);
  clear();
  await send(1119, { strValue: '', intValue: 1 });
  ck('1119 空伙伴 id 被拒 code=-1', (await waitFrame(1119))?.code === -1);

  // ---- 1123：对决不难度，HOT 可带载荷 {it} ----
  const target = ME.id + '-hb2';
  clear();
  await send(1123, { intValue: 120, strValue: target, strValue2: 's1' });
  const f1123 = await waitFrame(1123);
  ck('1123 难度 120 回执 it=120', f1123?.code === 0 && Number(f1123?.d?.it ?? -1) === 120);
  clear();
  await send(1123, { intValue: 90, strValue: target, strValue2: 's1' });
  const f1123b = await waitFrame(1123);
  ck('1123 非法难度 90 被拒 code=-1 且 it=0', f1123b?.code === -1 && Number(f1123b?.d?.it ?? -1) === 0);
  clear();
  await send(1123, { intValue: 150, strValue: '', strValue2: 's1' });
  ck('1123 缺对方 id 被拒 code=-2', (await waitFrame(1123))?.code === -2);
  clear();
  await send(1123, { intValue: 150, strValue: target, strValue2: 'bad-server' });
  ck('1123 serverId 非 sN 被拒 code=-3', (await waitFrame(1123))?.code === -3);
} else {
  for (const id of [1119, 1123]) {
    clear();
    await send(id, {});
    ck('OLD ' + id + ' 空 ack code=0', (await waitFrame(id))?.code === 0);
  }
}

try { ws.close(); } catch {}
const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS c1' : 'FAIL c1');
process.exit(pass === checks.length ? 0 : 1);
