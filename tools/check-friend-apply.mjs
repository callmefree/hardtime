// 第 224 轮：好友申请台账落盘 + 375 批量语义 + HOT 377 friendShenhelist 回归。
// 覆盖：空列表 code=-1（不回归）→ 371 写台账 + 372 → 377 待处理行 → 存档落盘 → 375 批量（真申请 + 伪造 id）
//       → 双向 377 → 375 重复处理不建好友 → 拒绝清台账 → 存档清空。
import WebSocket from 'ws';
import { readFileSync, statSync } from 'node:fs';
import protobuf from 'protobufjs';

const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = Number(process.env.PORT ?? 9100);
const WORLD = (process.env.WORLD_FILE ?? process.env.WORLD) ?? 'server/data/world.json';
const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const p1 = world.players.find((p) => p.accountId === 'test1');
const p2 = world.players.find((p) => p.accountId === 'test2');
if (!p1 || !p2) { console.log('FAIL friend_apply (missing test1/test2 in ' + WORLD + ')'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};

function client(accId, roleId) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const inbox = [];
  let seq = 800;
  ws.on('message', (raw) => {
    const b = Buffer.from(raw);
    const id = b.readUInt16LE(6);
    const len = b.readInt32LE(0);
    const code = b.readInt32LE(10);
    if (!msgmap.resp[String(id)]) return;
    inbox.push({ id, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
  });
  const opened = new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(120); };
  const wait = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const i = inbox.findIndex((x) => x.id === id);
      if (i >= 0) return inbox.splice(i, 1)[0];
      await sleep(40);
    }
    return null;
  };
  const all = async (id, ms = 800) => {
    const out = [];
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const i = inbox.findIndex((x) => x.id === id);
      if (i >= 0) out.push(inbox.splice(i, 1)[0]);
      await sleep(40);
    }
    return out;
  };
  const login = async () => { await send(1, { accId }); await send(3, { str: roleId }); await sleep(800); };
  return { ws, opened, send, wait, all, login, close: () => ws.close() };
}

const fails = [];
const ok = (name, cond, extra = '') => {
  console.log((cond ? 'OK  ' : 'FAIL ') + name + (extra ? ' ' + extra : ''));
  if (!cond) fails.push(name);
};
const data = (r) => (r && r.body && r.body.length ? dec(r.id, r.body) : null);
const diskPlayer = (id) => JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.id === id) ?? {};
// 第 r299 P0-1 之后 store.save() 是 markDirty + 1s debounce 的异步原子写：回帧=内存态已变，落盘可能晚 ~1s。
// 落盘断言改成有界轮询（40ms 步长，≤3000ms），超时返回最后一次快照（让原断言照旧失败，绝不吞错）。
const waitDiskPlayer = async (id, pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const snap = diskPlayer(id);
    if (pred(snap)) return snap;
    if (Date.now() - t0 > timeoutMs) return snap;
    await sleep(40);
  }
};

const a = client('test1', p1.id);
const b = client('test2', p2.id);
await Promise.all([a.opened, b.opened]);
await a.login();
await b.login();

const allIds = world.players.map((p) => p.id);

// --- 清成已知初值：双向删好友 + 双向清申请台账（375 拒绝会移除台账） ---
for (const [c, peer] of [[a, p2.id], [b, p1.id]]) {
  await c.send(373, { strValue: peer, intValue: 1 });
  await c.wait(373);
}
await b.send(375, { strs: allIds.filter((id) => id !== p2.id), id: 2 });
await b.all(375);
await a.send(375, { strs: allIds.filter((id) => id !== p1.id), id: 2 });
await a.all(375);
await sleep(200);

// 1) 无好友/无申请：仍是 code -1（空载荷会让客户端读 t.LianxiRen 崩）
await b.send(377, {});
const empty = await b.wait(377);
ok('377 empty -> code -1', !!empty && empty.code === -1, JSON.stringify(empty && empty.code));

// 2) 371 申请：申请人收到 type=1，被加方收到 372
await a.send(371, { strs: [p2.id], id: 1 });
const add = await a.wait(371);
ok('371 apply type=1', !!add && add.code === 0 && data(add)?.type === 1, JSON.stringify(data(add)?.type));
const push372 = await b.wait(372);
ok('372 push to target', !!push372 && push372.id === 372 && data(push372)?.id === p1.id,
  JSON.stringify(data(push372)?.id));

// 3) 被加方 377：待处理行在 friendShenhelist 里（HOT）；OLD 表没有该字段，只能 code -1 之外的列表
await b.send(377, {});
const list = await b.wait(377);
const lbody = data(list) ?? {};
if (TABLE === 'hot') {
  const shenhe = Array.isArray(lbody.friendShenhelist) ? lbody.friendShenhelist : [];
  ok('377 HOT friendShenhelist has applicant', list?.code === 0 && shenhe.some((x) => x.id === p1.id),
    'n=' + shenhe.length);
  ok('377 HOT friendShenhelist carries real profile', shenhe.some((x) => x.id === p1.id && x.name === p1.name));
} else {
  ok('377 OLD keeps code -1 without lists', list?.code === -1, 'code=' + (list && list.code));
}

// 4) 存档落盘：台账写进 world.json（重启可见的前提，无需真重启）
const d2 = await waitDiskPlayer(p2.id, (snap) => Array.isArray(snap.friendApplyIn) && snap.friendApplyIn.includes(p1.id));
ok('world.json persisted friendApplyIn', Array.isArray(d2.friendApplyIn) && d2.friendApplyIn.includes(p1.id),
  JSON.stringify(d2.friendApplyIn));

// 5) 375 批量：真申请 -> type=1 + 双向好友 + 376；伪造 id -> code=0 + type=0 且不建好友
await b.send(375, { strs: [p1.id, 'nobody-xyz'], id: 1 });
const f1 = await b.wait(375);
const f2 = await b.wait(375);
const frames = [f1, f2].filter(Boolean);
ok('375 batch replies two frames', frames.length === 2, 'n=' + frames.length);
const accept = frames.find((f) => data(f)?.type === 1);
const skip = frames.find((f) => data(f)?.type === 0);
ok('375 accept applicant -> type=1', !!accept && accept.code === 0 && data(accept)?.id === p1.id);
ok('375 unknown id -> code=0 + type=0', !!skip && skip.code === 0 && data(skip)?.id === 'nobody-xyz',
  JSON.stringify(skip && data(skip)?.id));
const r376 = await a.wait(376);
ok('376 pushed to applicant', !!r376 && data(r376)?.id === p2.id, JSON.stringify(data(r376)?.id));

// 6) 双向 377 都能看到对方
for (const [c, peer] of [[a, p2.id], [b, p1.id]]) {
  await c.send(377, {});
  const r = await c.wait(377);
  const fr = Array.isArray(data(r)?.friendlist) ? data(r).friendlist : [];
  ok('377 friendlist has ' + peer, r?.code === 0 && fr.some((x) => x.id === peer), 'n=' + fr.length);
}

// 7) 重复 375（无 pending）：不重复建好友、不崩
await b.send(375, { strs: [p1.id], id: 1 });
const again = await b.wait(375);
ok('375 repeat -> type=0 (no pending)', !!again && again.code === 0 && data(again)?.type === 0);
await b.send(377, {});
const rl = await b.wait(377);
const fl = Array.isArray(data(rl)?.friendlist) ? data(rl).friendlist : [];
ok('friendship not duplicated', fl.filter((x) => x.id === p1.id).length === 1, 'n=' + fl.length);
if (TABLE === 'hot') {
  const shenhe = Array.isArray(data(rl)?.friendShenhelist) ? data(rl).friendShenhelist : [];
  ok('apply row removed after deal', !shenhe.some((x) => x.id === p1.id), 'n=' + shenhe.length);
}

// 8) 拒绝路径同样清台账（否则红点永远删不掉）
for (const [c, peer] of [[a, p2.id], [b, p1.id]]) {
  await c.send(373, { strValue: peer, intValue: 1 });
  await c.wait(373);
}
await a.send(371, { strs: [p2.id], id: 1 });
await a.wait(371);
await b.send(375, { strs: [p1.id], id: 2 });
const rej = await b.wait(375);
ok('375 reject -> code=0 type=0', !!rej && rej.code === 0 && data(rej)?.type === 0);
await sleep(200);
const d2b = await waitDiskPlayer(p2.id, (snap) => !Array.isArray(snap.friendApplyIn) || snap.friendApplyIn.length === 0);
ok('world.json ledger cleared after reject', !Array.isArray(d2b.friendApplyIn) || d2b.friendApplyIn.length === 0,
  JSON.stringify(d2b.friendApplyIn));

a.close(); b.close();
console.log(fails.length ? 'FRIEND_APPLY FAIL n=' + fails.length : 'FRIEND_APPLY OK');
process.exit(fails.length ? 1 : 0);
