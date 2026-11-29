// 第 226 轮：1304（魔盒清腐化）隔离 e2e。
// 契约（client-hot/MagicCorruptionView）：确认弹窗用 EquipsStageData.jinghua 显示消耗；S2C_1304 只读 code（0=成功），不读 body。
// 断言：成功 code=0 且帧体为空（F17：1304 两版 msgmap 均无 resp 类型）、真扣精华、fuhua 被清除、
//       重复发送 / 不存在 uuid / 无腐化装备一律 code=-1 且零副作用。
// 用法：bash tools/run-magicbox1304-e2e.sh
//       PORT=9114 WORLD=/path/world.json node tools/check-magicbox-1304.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 0);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? '';
const ACC = process.env.ACC ?? 'test1';
const UUID = process.env.MB_UUID ?? 'u-e2e-1304';
const JH = process.env.MB_JH ?? 'u-e2e-1304-jh';
const fails = [];
let pass = 0;
const ok = (name, cond, extra = '') => {
  if (cond) pass++; else fails.push(name);
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const findPlayer = (w, pid) => (w.players ?? []).find((p) => p.id === pid) ?? null;
const itemOf = (p, uuid) => (p.items ?? []).find((x) => String(x.uuid) === String(uuid)) ?? null;
// r299 P0-1 起存档是 markDirty + 1s debounce 的异步原子写，「收到 ack 后立刻读盘」必然读到旧内容。
// 落盘断言一律改为有界轮询（40ms 步长、超时 ≤3000ms，超时返回最后一次快照让原断言照旧失败）。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const w = readWorld();
    if (pred(w)) return w;
    if (Date.now() - t0 > timeoutMs) return w;
    await sleep(40);
  }
};

if (!PORT || !WORLD) {
  console.log('SKIP magicbox1304（需要 PORT 与 WORLD；用 bash tools/run-magicbox1304-e2e.sh）');
  process.exit(0);
}

const DIR = 'proto/hot/';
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

const w0 = readWorld();
const cands = (w0.players ?? []).filter((p) => p.accountId === ACC).sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const base = cands[0] ?? null;
ok('前提：存档里有 accountId=' + ACC, !!base, JSON.stringify(cands.map((p) => [p.id, p.items?.length ?? 0])));
if (!base) { console.log('MAGICBOX1304 FAIL（无可用角色；先跑 seed）'); process.exit(1); }
const PID = base.id;
const seeded = itemOf(base, UUID);
ok('前提：夹具装备带腐化（seed 已跑）', !!seeded && !!seeded.fuhua, seeded ? 'tempId=' + seeded.tempId + ' fuhuaType=' + (seeded.fuhua && seeded.fuhua.type) : 'missing');
ok('前提：夹具精华道具存在（数量 ' + '>=1' + '）', !!itemOf(base, JH) && (itemOf(base, JH).count ?? 0) >= 1, itemOf(base, JH) ? 'count=' + itemOf(base, JH).count : 'missing');
if (!seeded || !seeded.fuhua) { console.log('MAGICBOX1304 FAIL（缺少夹具）'); process.exit(1); }
const cnt0 = itemOf(base, JH)?.count ?? 0;

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const inbox = [];
let seq = 900;
let connected = false;
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  // 1304 没有 resp 类型，但 S2C 帧头永远有 id/uuid/code —— 不能按 msgmap 过滤，否则看不到它。
  if (b.length < 14) return;
  const id = b.readUInt16LE(6);
  const uuid = b.readUInt16LE(8);
  const code = b.readInt32LE(10);
  inbox.push({ id, uuid, code, bytes: b.length, body: b.length > 14 ? Buffer.from(b.subarray(14)) : null });
});
ws.on('error', () => {});
await new Promise((res) => {
  const t = setTimeout(() => res(), 4000);
  ws.on('open', () => { connected = true; clearTimeout(t); res(); });
  ws.on('error', () => { clearTimeout(t); res(); });
});
ok('连上隔离服 ' + HOST + ':' + PORT, connected);
if (!connected) { console.log('MAGICBOX1304 FAIL（连不上）'); process.exit(1); }

const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(60); };
const waitFrame = async (id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const i = inbox.findIndex((x) => x.id === id);
    if (i >= 0) return inbox.splice(i, 1)[0];
    await sleep(40);
  }
  return null;
};

await send(1, { accId: ACC });
await sleep(300);
await send(3, { str: PID });
await sleep(1500);
inbox.length = 0;

// ── 1) 正常清腐化：扣 1 精华、删 fuhua、空 ack ──────────────────
await send(1304, { str: UUID });
const f1 = await waitFrame(1304);
ok('1304 有回帧', !!f1, f1 ? 'code=' + f1.code + ' bytes=' + f1.bytes : 'no frame');
ok('1304 成功 code=0', !!f1 && f1.code === 0, f1 ? 'code=' + f1.code : 'no frame');
ok('1304 成功帧不带 body（客户端只读 code，两版 msgmap 无 resp 类型）', !!f1 && f1.bytes === 14 && f1.body === null, f1 ? 'bytes=' + f1.bytes : 'no frame');
let w = await waitWorld((x) => {
  const q = findPlayer(x, PID);
  const a = itemOf(q, UUID);
  return !!a && a.fuhua === undefined && (itemOf(q, JH)?.count ?? 0) === cnt0 - 1;
});
let p = findPlayer(w, PID);
const after = itemOf(p, UUID);
ok('存档：腐化被清除（fuhua 字段消失）', !!after && after.fuhua === undefined, after ? 'fuhua=' + JSON.stringify(after.fuhua) : 'missing');
ok('存档：道具本身仍在（uuid/tempId/count 不变）', !!after && after.tempId === seeded.tempId && after.count === seeded.count && after.bag === seeded.bag && after.slot === seeded.slot, after ? after.tempId + ' count=' + after.count + ' bag=' + after.bag + '#' + after.slot : 'missing');
const cnt1 = itemOf(p, JH)?.count ?? 0;
ok('存档：精华真扣 1（' + cnt0 + ' -> ' + (cnt0 - 1) + '）', cnt1 === cnt0 - 1, 'now=' + cnt1);

// ── 2) 重复发送：已无腐化 -> code=-1 且不再扣费 ────────────────
await send(1304, { str: UUID });
const f2 = await waitFrame(1304);
ok('重复清腐化 code=-1（幂等拒绝）', !!f2 && f2.code === -1, f2 ? 'code=' + f2.code : 'no frame');
w = readWorld(); p = findPlayer(w, PID);
ok('重复发送后精华数量不变', (itemOf(p, JH)?.count ?? 0) === cnt1, 'now=' + (itemOf(p, JH)?.count ?? 0));

// ── 3) 不存在的 uuid -> code=-1 ───────────────────────────────
await send(1304, { str: 'u-does-not-exist' });
const f3 = await waitFrame(1304);
ok('不存在的 uuid code=-1', !!f3 && f3.code === -1, f3 ? 'code=' + f3.code : 'no frame');

// ── 4) 没有腐化的真实装备 -> code=-1（不得白扣精华）────────────
const plain = (base.items ?? []).find((x) => /^[EF]/.test(String(x.tempId)) && String(x.uuid) !== UUID && !x.fuhua) ?? null;
if (plain) {
  await send(1304, { str: plain.uuid });
  const f4 = await waitFrame(1304);
  ok('无腐化装备 code=-1（不白扣）', !!f4 && f4.code === -1, f4 ? 'code=' + f4.code + ' uuid=' + plain.uuid : 'no frame');
  w = readWorld(); p = findPlayer(w, PID);
  ok('无腐化拒绝后精华数量不变', (itemOf(p, JH)?.count ?? 0) === cnt1, 'now=' + (itemOf(p, JH)?.count ?? 0));
} else {
  ok('无腐化装备用例跳过（存档里没有其它装备）', true);
}

try { ws.close(); } catch {}
console.log('');
if (fails.length) { console.log('MAGICBOX1304 FAIL pass=' + pass + ' fail=' + fails.length + ' ' + fails.slice(0, 6).join(' | ')); process.exit(1); }
console.log('MAGICBOX1304 OK pass=' + pass + ' fail=0');
process.exit(0);
