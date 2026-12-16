// batch46B / batch47：f1012 援助伙伴移动帧端到端探针（隔离服）。
// 断言：出生 y+1；伙伴移动出现 S2C_13 两点路径帧（px/py 齐全）；200ms 跟随帧连续不断档；
//       无伙伴 S2C_14 单点；走楼梯（20 格）只发长 13 路径不瞬移；>24 格才 S2C_19 兜底。
// 用法：PORT=9360 WORLD_FILE=/workspace/.tmp/batch46b/world-probe.json node tools/check-21f-companion-move.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9360);
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const DIR = 'proto/hot/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b46b missing test1'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  if (o === null || o === undefined) return Buffer.alloc(0);
  const n = msgmap.req[String(id)];
  if (!n) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o)).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9100;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0), id = b.readUInt16LE(6), uuid = b.readUInt16LE(8);
  let d = null;
  if (len > 6) { try { d = dec(id, b.subarray(14)); } catch { /* ignore */ } }
  got.push({ id, uuid, d, at: Date.now() });
});
const send = async (id, o, ms = 150) => { ws.send(frame(id, seq++, enc(id, o))); if (ms) await sleep(ms); };
const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok]); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); };
await new Promise((res, rej) => { ws.once('open', res); ws.once('error', rej); });
await send(1, { accId: 'test1' });
await send(3, { str: p1.id });
await sleep(600);
// 直接进 f1012 官服入口坐标 (94,14)
await send(201, { strValue: 'f1012', intValue: 94, intValue2: 14 });
await sleep(2400);
const spawnFrames = got.filter((f) => f.id === 16);
const comps = [];
for (const f of spawnFrames) {
  for (const row of f.d?.players ?? []) {
    const pm = row?.playerMsg;
    if (pm && (pm.name === '洛瑞安' || pm.name === '塞勒纳斯')) comps.push(pm);
  }
}
const c1 = comps.find((c) => c.name === '洛瑞安');
const c2 = comps.find((c) => c.name === '塞勒纳斯');
ck('f1012 刷出两名援助伙伴', !!c1 && !!c2, comps.map((c) => c.name + '@' + c.x + ',' + c.y).join(' '));
ck('出生偏移 y+1 且 x±1（94,14 → 93,15/95,15）',
  c1 && c2 && [c1.x, c1.y, c2.x, c2.y].join(',') === '93,15,95,15',
  c1 && c2 ? [c1.x, c1.y, c2.x, c2.y].join(',') : '');
const ids = new Set(comps.map((c) => String(c.id)));
// 玩家向右跑 4 格：触发伙伴 S2C_13 归队路径，不应 warp
got.length = 0;
await send(13, { id: p1.id, mapId: 'f1012', points: [
  { x: 94, y: 14, px: 5670, py: 870 },
  { x: 98, y: 14, px: 5910, py: 870 },
] }, 0);
await sleep(1600);
const move13 = got.filter((f) => f.id === 13 && f.d && ids.has(String(f.d.id)));
const move14 = got.filter((f) => f.id === 14 && f.d && ids.has(String(f.d.id)));
const pos19 = got.filter((f) => f.id === 19 && f.d && ids.has(String(f.d.id)));
ck('伙伴移动出现 S2C_13 帧', move13.length > 0, 'frames=' + move13.length);
// batch47：跟随帧 200ms 一帧（1.6s 内 ≥4 帧），保证客户端连续跟随、不出现「停 1 秒走 5 格」
ck('跟随帧 200ms 节奏连续下发（1.6s ≥4 帧）', move13.length >= 4, 'frames=' + move13.length);
ck('S2C_13 全部为两点路径且带格心 px/py',
  move13.length > 0 && move13.every((f) => f.d.points?.length === 2
    && f.d.points.every((p) => p.px === Math.round((p.x + 0.5) * 60) && p.py === Math.round((p.y + 0.5) * 60))),
  move13[0] ? JSON.stringify(move13[0].d.points) : '');
ck('伙伴不再常规发 S2C_14 单点', move14.length === 0, 'frames=' + move14.length);
ck('未掉队不发 S2C_19', pos19.length === 0, 'frames=' + pos19.length);

// 走楼梯（玩家 20 格大跳，<= COMPANION_WARP_DIST=24）：官服是发长 13 路径让伙伴走过去，不发 19
got.length = 0;
await send(13, { id: p1.id, mapId: 'f1012', points: [{ x: 118, y: 14, px: 7110, py: 870 }] }, 0);
await sleep(1200);
const stair13 = got.filter((f) => f.id === 13 && f.d && ids.has(String(f.d.id)));
const stair19 = got.filter((f) => f.id === 19 && f.d && ids.has(String(f.d.id)));
ck('走楼梯（20 格）只发 S2C_13 长路径、不瞬移', stair13.length > 0 && stair19.length === 0,
  's2c13=' + stair13.length + ' s2c19=' + stair19.length);

// 只有跨层/脚本级大跳（>24 格）才 S2C_19 兜底
got.length = 0;
await send(13, { id: p1.id, mapId: 'f1012', points: [{ x: 150, y: 14, px: 9030, py: 870 }] }, 0);
await sleep(1200);
const warp19 = got.filter((f) => f.id === 19 && f.d && ids.has(String(f.d.id)));
const warp13 = got.filter((f) => f.id === 13 && f.d && ids.has(String(f.d.id)));
ck('>24 格才触发 S2C_19 兜底', warp19.length > 0, 'frames=' + warp19.length);
ck('掉队兜底同时有 S2C_13 走点', warp13.length > 0, 'frames=' + warp13.length);
if (move13[0]) console.log('RAW_S2C_13 ' + JSON.stringify(move13[0].d));
if (warp19[0]) console.log('RAW_S2C_19 ' + JSON.stringify(warp19[0].d));
const pass = checks.filter((c) => c[1]).length;
console.log('B46B_COMPANION_MOVE ' + (pass === checks.length ? 'GREEN' : 'RED') + ' ' + pass + '/' + checks.length);
process.exit(pass === checks.length ? 0 : 1);
