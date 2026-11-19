// tools/check-zhanqian-e2e.mjs — 第 196 轮 战前签到 2141/2142 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r196/w-zq-hot.json node tools/check-zhanqian-e2e.mjs
// HOT：2141 十四行状态 → GM zqReset → 2142 领今天（10202 进钱包）→ 2141 已领 → 重复领拒绝
//      → 2142 补签过去 → 未来行拒绝。
// OLD：两表 2141/2142 全缺 req/resp ⇒ 只回 14 字节空 ack，绝不发正文。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { zqRows, zqWindow } from '../server/src/zhanqian.ts';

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
if (!ME) { console.log('FAIL zhanqian-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 10, 11, 2141, 2142]);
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
  let seq = 9600;
  let openResolve;
  const opened = new Promise((r) => { openResolve = r; });
  ws.on('open', () => openResolve());
  ws.on('error', () => openResolve());
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    got.push({ id, code: b.readInt32LE(10), bytes: b.length, d });
  });
  const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
  const clear = () => { got.length = 0; };
  const frames = (id) => got.filter((x) => x.id === id);
  const last = (id) => frames(id).slice(-1)[0] ?? null;
  const waitFor = async (id, ms = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
    return null;
  };
  return { ws, got, send, clear, frames, last, waitFor, opened, close: () => ws.close() };
}

async function login(c) {
  await c.send(1, { accId: 'test1' }, 0);
  await c.send(3, { str: ME.id }, 0);
  const f4 = await c.waitFor(4, 4000);
  return f4;
}

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};

const c = newClient();
await c.opened;
const f4 = await login(c);
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));
// S2C_3 的 attrs 不含 10202（钱包只在变化时走 S2C_11），所以基准从 WORLD 文件里取。
// 第二轮时文件已经包含第一轮领取的 60，基准会随之抬升。
const attrBase = num(ME.wallets && ME.wallets['10202']);

/* 清台账，保证重复运行从同一状态开始 */
await c.send(9, { str: 'zqReset' }, 0);
const ackR = await c.waitFor(9, 1500);
t('GM zqReset ack code=0', !!ackR && ackR.code === 0, 'code=' + (ackR && ackR.code));

/* ① 2141 面板 */
c.clear();
await c.send(2141, null, 0);
const f2141 = await c.waitFor(2141, 3000);
if (TABLE === 'hot') {
  const q = infoOf(f2141);
  const awards = q.awards ?? [];
  t('2141 回包 code=0', !!f2141 && f2141.code === 0, 'code=' + (f2141 && f2141.code));
  t('2141 awards 14 行', awards.length === 14, 'n=' + awards.length);
  t('2141 qdIndex 1..14', awards.map((a) => num(a.qdIndex)).join(',') === Array.from({ length: 14 }, (_, i) => i + 1).join(','), 'idx=' + awards.map((a) => a.qdIndex).join(','));
  const claimable = awards.filter((a) => num(a.state) === 2);
  t('2141 恰好一行可领(state=2)', claimable.length === 1, 'n=' + claimable.length);
  t('2141 可领行=窗口今天', num(claimable[0]?.qdIndex) === zqWindow().day, 'got=' + claimable[0]?.qdIndex + ' day=' + zqWindow().day);
  t('2141 loginDays=窗口今天', num(q.loginDays) === zqWindow().day, 'got=' + q.loginDays);
  if (zqWindow().day > 1) t('2141 有漏签行(state=6)', awards.some((a) => num(a.state) === 6), 'states=' + awards.map((a) => a.state).join(','));
  t('2141 hdEndTime 是窗口结束毫秒', num(q.hdEndTime) === zqWindow().end, 'got=' + q.hdEndTime + ' exp=' + zqWindow().end);
} else {
  t('旧表 2141 回空 ack', !!f2141 && f2141.code === 0 && f2141.bytes === 14 && f2141.d === null, JSON.stringify(f2141 && { code: f2141.code, bytes: f2141.bytes, d: f2141.d }));
}

/* ② 2142 领今天 */
const rows = zqRows();
const todayRow = rows.find((r) => num(r.day) === zqWindow().day);
const todayId = String(todayRow?.id ?? '');
if (TABLE === 'hot') {
  c.clear();
  await c.send(2142, { strValue: todayId }, 0);
  const f2142 = await c.waitFor(2142, 3000);
  const strs = infoOf(f2142).strs ?? [];
  t('2142 今天领取 code=0', !!f2142 && f2142.code === 0, 'code=' + (f2142 && f2142.code));
  t('2142 strs 回显 id', strs.length === 1 && String(strs[0]) === todayId, 'strs=' + JSON.stringify(strs) + ' id=' + todayId);
  const got10 = c.frames(10);
  t('2142 发两条道具 S2C_10', got10.length >= 2, 'n=' + got10.length);
  const a11 = c.frames(11).flatMap((f) => (infoOf(f).attrs ?? []));
  const wallet = a11.find((a) => num(a.key) === 10202);
  t('2142 推 S2C_11 key=10202', !!wallet, 'attrs=' + JSON.stringify(a11));
  t('2142 10202 余额 +30', !!wallet && num(wallet.value) === attrBase + 30, 'base=' + attrBase + ' got=' + (wallet && wallet.value));

  /* ③ 再查 2141：今天已领 */
  c.clear();
  await c.send(2141, null, 0);
  const f2141b = await c.waitFor(2141, 3000);
  const qb = infoOf(f2141b);
  const today = (qb.awards ?? []).find((a) => num(a.qdIndex) === zqWindow().day);
  t('2141 今天已变 state=3', num(today?.state) === 3, 'state=' + (today && today.state));

  /* ④ 重复领取拒绝 */
  c.clear();
  await c.send(2142, { strValue: todayId }, 0);
  const dup = await c.waitFor(2142, 3000);
  t('2142 重复领取 code=-1', !!dup && dup.code === -1, 'code=' + (dup && dup.code));

  /* ⑤ 补签过去 */
  const past = (qb.awards ?? []).find((a) => num(a.state) === 6);
  if (past) {
    const pastId = String(rows.find((r) => num(r.day) === num(past.qdIndex))?.id ?? '');
    c.clear();
    await c.send(2142, { strValue: pastId, intValue: 0 }, 0);
    const pf = await c.waitFor(2142, 3000);
    t('2142 补签过去 code=0', !!pf && pf.code === 0, 'code=' + (pf && pf.code) + ' id=' + pastId);
    const pstrs = infoOf(pf).strs ?? [];
    t('2142 补签 strs 回显', pstrs.length === 1 && String(pstrs[0]) === pastId, 'strs=' + JSON.stringify(pstrs));
    c.clear();
    await c.send(2141, null, 0);
    const f2141c = await c.waitFor(2141, 3000);
    const pstate = (infoOf(f2141c).awards ?? []).find((a) => num(a.qdIndex) === num(past.qdIndex));
    t('2141 补签行已变 state=3', num(pstate?.state) === 3, 'state=' + (pstate && pstate.state));
  } else {
    console.log('SKIP 2142 补签过去（窗口第 1 天，无过去行）');
  }

  /* ⑥ 未来行拒绝 */
  const future = (infoOf(f2141b).awards ?? []).find((a) => num(a.state) === 1);
  if (future) {
    const futureId = String(rows.find((r) => num(r.day) === num(future.qdIndex))?.id ?? '');
    c.clear();
    await c.send(2142, { strValue: futureId }, 0);
    const ff = await c.waitFor(2142, 3000);
    t('2142 未来行 code=-1', !!ff && ff.code === -1, 'code=' + (ff && ff.code) + ' id=' + futureId);
  }
} else {
  c.clear();
  await c.send(2142, { strValue: todayId }, 0);
  const f2142 = await c.waitFor(2142, 3000);
  t('旧表 2142 回空 ack', !!f2142 && f2142.code === 0 && f2142.bytes === 14 && f2142.d === null, JSON.stringify(f2142 && { code: f2142.code, bytes: f2142.bytes, d: f2142.d }));
}

console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' zhanqian-e2e[' + TABLE + ']');
c.close();
process.exit(fail ? 1 : 0);
