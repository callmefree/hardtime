// 第 225 轮：装备穿/脱（C2S_52 / C2S_51）格子号回归探针。
// 背景（子代理 slotsync-review 的两条 P0）：
//   1) C2S_51 脱装备原来硬编码 it.slot = 0 ⇒ 每脱一件都塞装备包第 0 格，客户端 addList 直接覆盖；
//   2) C2S_52 换下的装备只改 bag=4 不改 slot（还留着身上 0..15），而帧里写死 currIndexY: 0 ⇒ 存档坐标与下发坐标分叉。
// 本探针在隔离服上真穿真脱，断言「下发坐标 == 存档坐标」且装备包格号唯一。
// 用法：bash tools/run-equip-slot-e2e.sh
//       PORT=9111 WORLD=/path/world.json node tools/check-equip-slot.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const PORT = Number(process.env.PORT ?? 0);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
// 第 r299 P0-1 之后 store.save() 是 markDirty + 1s debounce 的异步原子写：回帧只代表内存态已变，
// 落盘可能晚 ~1s。所以落盘断言不能「收到 ack 就裸读一次」，必须做有界轮询（40ms 步长，≤3000ms）。
// 超时返回最后一次快照（让原断言照旧失败，绝不吞错）。谓词只取「本次请求引起的那处状态变化」，
// 因为服务端是一次性整写整份存档，不存在半更新，取到该变化后其余字段即为终值。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const snap = readWorld();
    if (pred(snap)) return snap;
    if (Date.now() - t0 > timeoutMs) return snap;
    await sleep(40);
  }
};
const findPlayer = (w, pid) => (w.players ?? []).find((p) => p.id === pid) ?? null;
const bagOf = (p, bag) => (p.items ?? []).filter((x) => (x.bag ?? 0) === bag);
const itemOf = (p, uuid) => (p.items ?? []).find((x) => String(x.uuid) === String(uuid)) ?? null;
const bag4Unique = (p) => { const l = bagOf(p, 4); return new Set(l.map((x) => x.slot)).size === l.length; };

if (!PORT) {
  console.log('SKIP equip_slot（未给 PORT；用 bash tools/run-equip-slot-e2e.sh 起隔离服）');
  process.exit(0);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n) return null;
  const t = root.lookupType(n);
  try { return t.toObject(t.decode(buf), { longs: Number, defaults: false }); } catch { return null; }
};

const w0 = readWorld();
const cands = (w0.players ?? []).filter((p) => p.accountId === ACC).sort((x, y) => (y.items?.length ?? 0) - (x.items?.length ?? 0));
const base = cands[0] ?? null;
ok('前提：存档里有 accountId=' + ACC, !!base, JSON.stringify(cands.map((p) => [p.id, p.items?.length ?? 0])));
if (!base) { console.log('EQUIP_SLOT FAIL（无可用角色）'); process.exit(1); }
const PID = base.id;
const pool = bagOf(base, 4).concat(bagOf(base, 0)).filter((it) => /^[EF]/.test(String(it.tempId)));
ok('前提：角色至少 2 件可穿装备（bag4 优先，其次 bag0）', pool.length >= 2, 'pool=' + pool.length + ' tempIds=' + pool.slice(0, 4).map((x) => x.tempId).join(','));
if (pool.length < 2) { console.log('EQUIP_SLOT FAIL（装备不足）'); process.exit(1); }
const priorOccupant = (base.items ?? []).find((x) => x.bag === 2 && x.slot === 0) ?? null;

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const inbox = [];
let seq = 700;
let connected = false;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  const id = b.readUInt16LE(6);
  const code = b.readInt32LE(10);
  if (!msgmap.resp[String(id)]) return;
  inbox.push({ id, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
});
ws.on('error', () => {});
await new Promise((res) => {
  const t = setTimeout(() => res(), 4000);
  ws.on('open', () => { connected = true; clearTimeout(t); res(); });
  ws.on('error', () => { clearTimeout(t); res(); });
});
ok('连上隔离服 ' + HOST + ':' + PORT, connected);
if (!connected) { console.log('EQUIP_SLOT FAIL（连不上）'); process.exit(1); }

const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(60); };
const waitMsg = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const i = inbox.findIndex((x) => x.id === id);
    if (i >= 0) return inbox.splice(i, 1)[0];
    await sleep(40);
  }
  return null;
};
const addOf = (d, uuid) => ((d && d.addList) || []).find((x) => String(x.uuid) === String(uuid)) ?? null;
const sameCoord = (a, bag, slot) => !!a && Number(a.currIndexX) === Number(bag) && Number(a.currIndexY) === Number(slot);

await send(1, { accId: ACC });
await sleep(300);
await send(3, { str: PID });
await sleep(1500);
inbox.length = 0;

const e1 = pool[0];
const e2 = pool.find((x) => String(x.uuid) !== String(e1.uuid));

// ── 1) 穿第一件到 body slot (2,0) ─────────────────────────────
inbox.length = 0;
await send(52, { uuid: e1.uuid, currIndexX: e1.bag ?? 4, currIndexY: e1.slot ?? 0, tarIndexX: 2, tarIndexY: 0 });
const f1 = await waitMsg(10);
const d1 = f1 && f1.body && f1.body.length ? dec(10, f1.body) : null;
ok('52 穿装备有 S2C_10 回帧', !!d1, f1 ? 'code=' + f1.code : 'no frame');
let w = await waitWorld((snap) => { const q = findPlayer(snap, PID); const it = q && itemOf(q, e1.uuid); return !!it && (it.bag ?? -1) === 2; });
let p = findPlayer(w, PID);
const s1 = itemOf(p, e1.uuid);
ok('存档：穿上后 bag=2 slot=0', !!s1 && (s1.bag ?? -1) === 2 && s1.slot === 0, s1 ? 'bag=' + s1.bag + ' slot=' + s1.slot : 'missing');
const a1 = addOf(d1, e1.uuid);
ok('帧 addList 含被穿的装备', !!a1, d1 && d1.addList ? JSON.stringify(d1.addList.map((x) => [x.uuid, x.currIndexX, x.currIndexY])) : 'no addList');
ok('帧坐标 == 存档坐标（穿戴）', sameCoord(a1, s1 && s1.bag, s1 && s1.slot), a1 ? 'frame=' + a1.currIndexX + '#' + a1.currIndexY : 'no entry');
ok('帧 tar == curr（穿戴）', !!a1 && a1.tarIndexX !== undefined && a1.tarIndexY !== undefined && Number(a1.tarIndexX) === Number(a1.currIndexX) && Number(a1.tarIndexY) === Number(a1.currIndexY), a1 ? 'tar=' + a1.tarIndexX + '#' + a1.tarIndexY : 'no entry');
ok('装备包格号唯一（穿第一件后）', bag4Unique(p), JSON.stringify(bagOf(p, 4).map((x) => x.slot).slice(0, 20)));
if (priorOccupant && String(priorOccupant.uuid) !== String(e1.uuid)) {
  const occ = itemOf(p, priorOccupant.uuid);
  const ao = addOf(d1, priorOccupant.uuid);
  ok('原本穿在 (2,0) 的装备被换下到装备包', !!occ && (occ.bag ?? -1) === 4, occ ? 'bag=' + occ.bag + ' slot=' + occ.slot : 'missing');
  ok('换下装备：帧坐标 == 存档坐标', sameCoord(ao, occ && occ.bag, occ && occ.slot), ao ? 'frame=' + ao.currIndexX + '#' + ao.currIndexY + ' save=' + (occ && occ.bag) + '#' + (occ && occ.slot) : 'no entry');
}

// ── 2) 再穿一件到同一格 (2,0)：必走「换下 occupied」分支 ────────
const beforeBag4 = bagOf(p, 4).map((x) => x.slot);
inbox.length = 0;
await send(52, { uuid: e2.uuid, currIndexX: e2.bag ?? 4, currIndexY: e2.slot ?? 0, tarIndexX: 2, tarIndexY: 0 });
const f2 = await waitMsg(10);
const d2 = f2 && f2.body && f2.body.length ? dec(10, f2.body) : null;
ok('52 换装（目标格已占用）有 S2C_10 回帧', !!d2, f2 ? 'code=' + f2.code : 'no frame');
w = await waitWorld((snap) => { const q = findPlayer(snap, PID); const it = q && itemOf(q, e2.uuid); return !!it && (it.bag ?? -1) === 2; });
p = findPlayer(w, PID);
const s2 = itemOf(p, e2.uuid);
const occ2 = itemOf(p, e1.uuid);
ok('存档：新装备占住 (2,0)', !!s2 && (s2.bag ?? -1) === 2 && s2.slot === 0, s2 ? 'bag=' + s2.bag + ' slot=' + s2.slot : 'missing');
ok('存档：换下的装备进装备包（bag=4 且 slot >= 0）', !!occ2 && (occ2.bag ?? -1) === 4 && Number.isInteger(occ2.slot) && occ2.slot >= 0, occ2 ? 'bag=' + occ2.bag + ' slot=' + occ2.slot : 'missing');
const a2 = addOf(d2, e2.uuid);
const ao2 = addOf(d2, e1.uuid);
ok('帧：新装备坐标 == 存档坐标', sameCoord(a2, s2 && s2.bag, s2 && s2.slot), a2 ? 'frame=' + a2.currIndexX + '#' + a2.currIndexY : 'no entry');
ok('帧：换下装备坐标 == 存档坐标（P0-2 回归点）', sameCoord(ao2, occ2 && occ2.bag, occ2 && occ2.slot), ao2 ? 'frame=' + ao2.currIndexX + '#' + ao2.currIndexY + ' save=' + (occ2 && occ2.bag) + '#' + (occ2 && occ2.slot) : 'no entry');
ok('帧：换下装备 tar == curr', !!ao2 && Number(ao2.tarIndexX) === Number(ao2.currIndexX) && Number(ao2.tarIndexY) === Number(ao2.currIndexY), ao2 ? 'tar=' + ao2.tarIndexX + '#' + ao2.tarIndexY : 'no entry');
// 注意：换下装备的落点可以是「被穿装备让出来的源格」，这是合法的；真正的不变量是不得与其他装备包道具撞格。
const collide = (p.items ?? []).filter((x) => x !== occ2 && (x.bag ?? 0) === 4 && x.slot === (occ2 && occ2.slot));
ok('换下的装备没有和其他装备包道具撞格', !!occ2 && collide.length === 0, 'slot=' + (occ2 && occ2.slot) + ' collide=' + collide.length + ' before=' + JSON.stringify(beforeBag4.slice(0, 24)));
ok('装备包格号唯一（换装后）', bag4Unique(p), JSON.stringify(bagOf(p, 4).map((x) => x.slot).slice(0, 24)));

// ── 3) 脱装备（C2S_51）：必须落到 firstFreeSlot 且帧坐标一致 ────
const expected = firstFreeSlot(bagOf(p, 4), 4);
inbox.length = 0;
await send(51, { uuid: e2.uuid, currIndexX: 2, currIndexY: 0 });
const f3 = await waitMsg(10);
const d3 = f3 && f3.body && f3.body.length ? dec(10, f3.body) : null;
ok('51 脱装备有 S2C_10 回帧', !!d3, f3 ? 'code=' + f3.code : 'no frame');
w = await waitWorld((snap) => { const q = findPlayer(snap, PID); const it = q && itemOf(q, e2.uuid); return !!it && (it.bag ?? -1) === 4; });
p = findPlayer(w, PID);
const s3 = itemOf(p, e2.uuid);
ok('存档：脱下后进装备包', !!s3 && (s3.bag ?? -1) === 4, s3 ? 'bag=' + s3.bag + ' slot=' + s3.slot : 'missing');
ok('存档：落点 = firstFreeSlot(装备包)（P0-1 回归点）', !!s3 && s3.slot === expected, 'got=' + (s3 && s3.slot) + ' want=' + expected);
const a3 = addOf(d3, e2.uuid);
ok('帧：脱下坐标 == 存档坐标', sameCoord(a3, s3 && s3.bag, s3 && s3.slot), a3 ? 'frame=' + a3.currIndexX + '#' + a3.currIndexY : 'no entry');
ok('帧：脱下 tar == curr', !!a3 && Number(a3.tarIndexX) === Number(a3.currIndexX) && Number(a3.tarIndexY) === Number(a3.currIndexY), a3 ? 'tar=' + a3.tarIndexX + '#' + a3.tarIndexY : 'no entry');
const del3 = ((d3 && d3.delList) || []).find((x) => String(x.uuid) === String(e2.uuid));
ok('帧 delList 用原身上坐标 (2,0)', !!del3 && Number(del3.currIndexX) === 2 && Number(del3.currIndexY) === 0, del3 ? del3.currIndexX + '#' + del3.currIndexY : 'no entry');
ok('装备包格号唯一（脱下后）', bag4Unique(p), JSON.stringify(bagOf(p, 4).map((x) => x.slot).slice(0, 24)));

ws.close();
console.log('EQUIP_SLOT ' + (fails.length === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fails.length);
if (fails.length) { console.log('failed: ' + fails.join(' | ')); process.exit(1); }
