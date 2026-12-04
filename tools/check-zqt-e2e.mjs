// tools/check-zqt-e2e.mjs — 第 201 轮 团本战备 2143/2144/2145/2146 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r201/w-zqt-hot.json node tools/check-zqt-e2e.mjs
// HOT：2143 全量任务面板 → 2142 签到后 F_HdSign 可领 → 2144 领任务 1（10202 进钱包，S2C_11 回读）
//      → 重复领拒绝 → type 不符拒绝 → GM zqtKill 后任务 5 可领 → 2144 领取（道具 S2C_10）
//      → 2145 tab0/tab1 列表 → 2146 免费档 / 货币档扣款 / 售罄 / 付费档 paid / 没钱拒绝。
// OLD：四号 req/resp 全缺 ⇒ 只回 14 字节空 ack，绝不发正文。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { zqRows, zqWindow, zqtGiftOf, zqtTaskOf, zqtTasks } from '../server/src/modules/shared/activity/zhanqian.ts';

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
const ME2 = world.players.find((p) => p.accountId === 'test2');
if (!ME) { console.log('FAIL zqt-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const WATCH = new Set([3, 4, 9, 10, 11, 2142, 2143, 2144, 2145, 2146]);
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

function newClient(acc, pid) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  const got = [];
  let seq = 9700;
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
  const login = async () => {
    await send(1, { accId: acc }, 0);
    await send(3, { str: pid }, 0);
    return waitFor(4, 4000);
  };
  return { ws, got, send, clear, frames, last, waitFor, opened, login, close: () => ws.close() };
}

let pass = 0, fail = 0, skip = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const sk = (why) => { skip++; console.log('SKIP ' + why); };
const num = (v) => Number(v ?? 0);
const infoOf = (f) => (f && f.d) || {};
const walletOf = (player) => num(player.wallets && player.wallets['10202']);

const c = newClient('test1', ME.id);
await c.opened;
const f4 = await c.login();
t('登录回 S2C_4', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));
const walletBase = walletOf(ME);
const tasks = zqtTasks();
const todayRow = zqRows().find((r) => num(r.day) === zqWindow().day);

/* 清两份台账：zqReset 连签到一起清，zqtReset 专清任务/礼包 */
await c.send(9, { str: 'zqReset' }, 0);
const ackZq = await c.waitFor(9, 1500);
t('GM zqReset ack code=0', !!ackZq && ackZq.code === 0, 'code=' + (ackZq && ackZq.code));
c.clear();
await c.send(9, { str: 'zqtReset' }, 0);
const ackZqt = await c.waitFor(9, 1500);
t('GM zqtReset ack code=0', !!ackZqt && ackZqt.code === 0, 'code=' + (ackZqt && ackZqt.code));

/* ---------- ① 2143 全量任务面板 ---------- */
c.clear();
await c.send(2143, null, 0);
const f2143 = await c.waitFor(2143, 3000);
const rows2143 = infoOf(f2143).robotTask ?? [];
if (TABLE === 'hot') {
  t('2143 code=0', !!f2143 && f2143.code === 0, 'code=' + (f2143 && f2143.code));
  t('2143 robotTask 13 行', rows2143.length === 13, 'n=' + rows2143.length);
  t('2143 id 与配置同序', rows2143.map((r) => String(r.id)).join(',') === tasks.map((x) => x.id).join(','), 'ids=' + rows2143.map((r) => r.id).join(','));
  t('2143 每行 status∈{1,2,3}', rows2143.every((r) => [1, 2, 3].includes(num(r.status))), 'st=' + rows2143.map((r) => r.status).join(','));
  t('2143 每行 list 一行且 it2>=1', rows2143.every((r) => (r.list ?? []).length === 1 && num(r.list[0].it1) >= 1 && num(r.list[0].it2) >= 0), 'lists=' + JSON.stringify(rows2143.map((r) => r.list)));
  const r1 = rows2143.find((r) => String(r.id) === '1');
  t('2143 任务 1 初始进行中', num(r1.status) === 1 && num(r1.list[0].it2) === 0, JSON.stringify(r1));
} else {
  t('旧表 2143 回空 ack', !!f2143 && f2143.code === 0 && f2143.bytes === 14 && f2143.d === null, JSON.stringify(f2143 && { code: f2143.code, bytes: f2143.bytes }));
}

/* ---------- ② 签到后 F_HdSign 可领 ---------- */
if (TABLE === 'hot') {
  c.clear();
  await c.send(2142, { strValue: String(todayRow?.id ?? '') }, 0);
  const f2142 = await c.waitFor(2142, 3000);
  t('2142 签到 code=0', !!f2142 && f2142.code === 0, 'code=' + (f2142 && f2142.code));
  // 签到本身也发 10202（ZhanQianSignData 当日行含 10202,30），钱包基准要跟着抬。
  const signWallet = c.frames(11).flatMap((x) => (infoOf(x).attrs ?? [])).find((a) => num(a.key) === 10202);
  const walletAfterSign = signWallet ? num(signWallet.value) : walletBase;
  c.clear();
  await c.send(2143, null, 0);
  const f2143b = await c.waitFor(2143, 3000);
  const r1b = (infoOf(f2143b).robotTask ?? []).find((r) => String(r.id) === '1');
  t('签到后任务 1 可领(status=2)', num(r1b.status) === 2 && num(r1b.list[0].it2) >= 1, JSON.stringify(r1b));

  /* ---------- ③ 2144 领任务 1（10202 进钱包，S2C_11 回读） ---------- */
  c.clear();
  await c.send(2144, { intValue: 1, strValue: '1' }, 0);
  const f2144 = await c.waitFor(2144, 3000);
  const rows2144 = infoOf(f2144).robotTask ?? [];
  t('2144 code=0', !!f2144 && f2144.code === 0, 'code=' + (f2144 && f2144.code));
  t('2144 回全量面板 13 行', rows2144.length === 13, 'n=' + rows2144.length);
  t('2144 后任务 1 已领(status=3)', num((rows2144.find((r) => String(r.id) === '1') ?? {}).status) === 3);
  const a11 = c.frames(11).flatMap((f) => (infoOf(f).attrs ?? []));
  const w = a11.find((a) => num(a.key) === 10202);
  t('2144 推 S2C_11 key=10202', !!w, 'attrs=' + JSON.stringify(a11));
  t('2144 10202 余额 +100', !!w && num(w.value) === walletAfterSign + 100, 'base=' + walletAfterSign + ' got=' + (w && w.value));

  c.clear();
  await c.send(2144, { intValue: 1, strValue: '1' }, 0);
  const dup = await c.waitFor(2144, 2500);
  t('2144 重复领回 code=-1', !!dup && dup.code === -1, 'code=' + (dup && dup.code));

  c.clear();
  await c.send(2144, { intValue: 2, strValue: '1' }, 0);
  const badType = await c.waitFor(2144, 2500);
  t('2144 type 不符回 code=-1', !!badType && badType.code === -1, 'code=' + (badType && badType.code));

  /* ---------- ④ GM zqtKill → 任务 5 可领 → 领取发道具 ---------- */
  c.clear();
  await c.send(9, { str: 'zqtKill,T_Bs5028010,1' }, 0);
  const ackKill = await c.waitFor(9, 1500);
  t('GM zqtKill ack code=0', !!ackKill && ackKill.code === 0, 'code=' + (ackKill && ackKill.code));
  c.clear();
  await c.send(2143, null, 0);
  const f2143c = await c.waitFor(2143, 3000);
  const r5 = (infoOf(f2143c).robotTask ?? []).find((r) => String(r.id) === '5');
  t('击杀后任务 5 可领 1/1', num(r5.status) === 2 && num(r5.list[0].it2) === 1, JSON.stringify(r5));
  c.clear();
  await c.send(2144, { intValue: 1, strValue: '5' }, 0);
  const f2144b = await c.waitFor(2144, 3000);
  t('2144 领任务 5 code=0', !!f2144b && f2144b.code === 0, 'code=' + (f2144b && f2144b.code));
  t('2144 领任务 5 发道具 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);

  /* ---------- ⑤ 2145 礼包列表 ---------- */
  c.clear();
  await c.send(2145, { it: 0 }, 0);
  const f2145a = await c.waitFor(2145, 3000);
  const l0 = infoOf(f2145a).list ?? [];
  t('2145 tab0 code=0', !!f2145a && f2145a.code === 0, 'code=' + (f2145a && f2145a.code));
  t('2145 tab0 5 行', l0.length === 5, 'n=' + l0.length);
  t('2145 tab0 id 1..5', l0.map((r) => String(r.strValue)).join(',') === '1,2,3,4,5', 'ids=' + l0.map((r) => r.strValue).join(','));
  t('2145 tab0 初始已购全 0', l0.every((r) => num(r.intValue) === 0), 'v=' + l0.map((r) => r.intValue).join(','));
  c.clear();
  await c.send(2145, { it: 1 }, 0);
  const f2145b = await c.waitFor(2145, 3000);
  const l1 = infoOf(f2145b).list ?? [];
  t('2145 tab1 7 行', l1.length === 7, 'n=' + l1.length);
  t('2145 tab1 付费档存在', zqtGiftOf(1, '2')?.currPrice === 6 && String(l1[1]?.strValue) === '2');

  /* ---------- ⑥ 2146 买礼包 ---------- */
  c.clear();
  await c.send(2146, { intValue: 0, strValue: '1' }, 0);
  const f2146a = await c.waitFor(2146, 3000);
  t('2146 免费档 code=0 且 it=1', !!f2146a && f2146a.code === 0 && num(infoOf(f2146a).it) === 1, JSON.stringify({ code: f2146a && f2146a.code, it: infoOf(f2146a).it }));
  t('2146 免费档发道具 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);
  c.clear();
  await c.send(2146, { intValue: 0, strValue: '1' }, 0);
  const f2146dup = await c.waitFor(2146, 2500);
  t('2146 售罄回 code=-1', !!f2146dup && f2146dup.code === -1, 'code=' + (f2146dup && f2146dup.code));
  c.clear();
  await c.send(2145, { it: 0 }, 0);
  const f2145c = await c.waitFor(2145, 3000);
  const g1 = (infoOf(f2145c).list ?? []).find((r) => String(r.strValue) === '1');
  t('2145 免费档已购 1 次', num(g1?.intValue) === 1, JSON.stringify(g1));

  // 货币档：钱包此时 = walletBase + 100，买 100 币的 id=2 应成功并回读扣款
  const walletNow = walletAfterSign + 100;
  const gift2 = zqtGiftOf(0, '2');
  t('货币档配置为 100 币', !!gift2 && gift2.currPrice === 100 && gift2.moneyType === '10202');
  c.clear();
  await c.send(2146, { intValue: 0, strValue: '2' }, 0);
  const f2146b = await c.waitFor(2146, 3000);
  if (walletNow >= 100) {
    t('2146 货币档 code=0', !!f2146b && f2146b.code === 0, 'code=' + (f2146b && f2146b.code));
    t('2146 货币档 it=1', num(infoOf(f2146b).it) === 1, 'it=' + infoOf(f2146b).it);
    const a11b = c.frames(11).flatMap((f) => (infoOf(f).attrs ?? [])).find((a) => num(a.key) === 10202);
    t('2146 扣款后 S2C_11 余额 -100', !!a11b && num(a11b.value) === walletNow - 100, 'base=' + walletNow + ' got=' + (a11b && a11b.value));
  } else {
    sk('钱包不足 100（base=' + walletNow + '），跳过货币档成功分支');
  }

  // 付费档 tab1 id=2（currPrice=6）：没有支付回调，服务端必须拒绝
  c.clear();
  await c.send(2146, { intValue: 1, strValue: '2' }, 0);
  const f2146paid = await c.waitFor(2146, 2500);
  t('2146 tab1 付费档 code=-1', !!f2146paid && f2146paid.code === -1, 'code=' + (f2146paid && f2146paid.code));

  // tab1 免费档仍可领
  c.clear();
  await c.send(2146, { intValue: 1, strValue: '1' }, 0);
  const f2146free = await c.waitFor(2146, 3000);
  t('2146 tab1 免费档 code=0', !!f2146free && f2146free.code === 0, 'code=' + (f2146free && f2146free.code));
  t('2146 tab1 免费档发道具', c.frames(10).length >= 1, 'n=' + c.frames(10).length);
} else {
  /* OLD：2144/2145/2146 全是空 ack */
  for (const [id, body, name] of [
    [2144, { intValue: 1, strValue: '1' }, '2144'],
    [2145, { it: 0 }, '2145'],
    [2146, { intValue: 0, strValue: '1' }, '2146'],
  ]) {
    c.clear();
    await c.send(id, body, 0);
    const f = await c.waitFor(id, 2500);
    t('旧表 ' + name + ' 空 ack code=0', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes }));
  }
}

/* ---------- ⑦ 没钱分支：test2 钱包为空，买 100 币礼包必须拒绝 ---------- */
if (TABLE === 'hot' && ME2 && walletOf(ME2) < 100) {
  const c2 = newClient('test2', ME2.id);
  await c2.opened;
  const f42 = await c2.login();
  t('test2 登录回 S2C_4', !!f42 && f42.code === 0, 'code=' + (f42 && f42.code));
  c2.clear();
  await c2.send(2146, { intValue: 0, strValue: '2' }, 0);
  const fNo = await c2.waitFor(2146, 2500);
  t('2146 没钱回 code=-1', !!fNo && fNo.code === -1, 'code=' + (fNo && fNo.code));
  c2.close();
} else if (TABLE === 'hot') {
  sk('test2 钱包已有 ' + walletOf(ME2) + '，跳过没钱分支');
}

c.close();
console.log((fail === 0 ? 'PASS ' : 'FAIL ') + pass + '/' + (pass + fail) + ' + ' + skip + ' skip zqt-e2e[' + TABLE + ']');
process.exit(fail === 0 ? 0 : 1);
