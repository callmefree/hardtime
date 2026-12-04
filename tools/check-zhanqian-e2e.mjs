// tools/check-zhanqian-e2e.mjs — 第 196 轮 战前签到 2141/2142 端到端探针（真服、真帧、真解码）。
// 用法：TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r196/w-zq-hot.json node tools/check-zhanqian-e2e.mjs
// HOT：2141 十四行状态 → GM zqReset → 2142 领今天（10202 进钱包）→ 2141 已领 → 重复领拒绝
//      → 2142 补签过去 → 未来行拒绝。
// OLD：两表 2141/2142 全缺 req/resp ⇒ 只回 14 字节空 ack，绝不发正文。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
import { zqItems, zqRows, zqWindow } from '../server/src/modules/shared/activity/zhanqian.ts';

const zqItemsOf = (spec) => zqItems(String(spec ?? ''));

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

const WATCH = new Set([3, 4, 9, 10, 11, 15, 2141, 2142, 2147, 2148, 2149]);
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
  // 今天那一行的 10202 数量（day5 = '10202,50'，别把首行的 30 写死；历史上前几轮靠「基座 20 + 30」偶然对上）。
  const todayWallet = num((zqItemsOf(todayRow?.item) ?? []).find((x) => x[0] === '10202')?.[1]);
  t('2142 10202 余额按当日行累加', !!wallet && num(wallet.value) === attrBase + todayWallet, 'base=' + attrBase + ' row=' + todayWallet + ' got=' + (wallet && wallet.value));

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

/* ---------- ⑦ 第 256 轮：2147/2148/2149 战备通行证（ZhanQianPassData 20 档 · FundInfo） ---------- */
if (TABLE === 'hot') {
  // 2147 的 count 与战备任务族同源（zqtHydTick 累计活跃度 + 已买点数）；zqtReset 会同时清 passBuy/passClaim，
  // 保证本段从「count=0 / 20 档全未达标」这个确定态起跑（重复运行幂等）。
  await c.send(9, { str: 'zqtReset' }, 0);
  await c.waitFor(9, 1500);

  c.clear();
  await c.send(2147, null, 0);
  const fP0 = await c.waitFor(2147, 3000);
  const p0 = infoOf(fP0);
  const lst0 = p0.list ?? [];
  t('2147 面板 code=0', !!fP0 && fP0.code === 0, 'code=' + (fP0 && fP0.code));
  t('2147 20 档', lst0.length === 20, 'n=' + lst0.length);
  t('2147 it1 升序 1..20', lst0.map((x) => num(x.it1)).join(',') === Array.from({ length: 20 }, (_, i) => i + 1).join(','), 'it1=' + lst0.map((x) => x.it1).join(','));
  t('2147 status=0（高级轨无购买通道）', num(p0.status) === 0, 'status=' + p0.status);
  t('2147 type=1', num(p0.type) === 1, 'type=' + p0.type);
  t('2147 复位后 count=0', num(p0.count) === 0, 'count=' + p0.count);
  t('2147 it2 全 0（未达标）', lst0.every((x) => num(x.it2) === 0), 'it2=' + lst0.map((x) => x.it2).join(','));
  t('2147 it3 全 0（高级轨恒未达）', lst0.every((x) => num(x.it3) === 0), 'it3=' + lst0.map((x) => x.it3).join(','));

  // 2149：先买 5 点再买 5 点，用两次 S2C_11 的余额差验证「1 点 = buyHuoYueDu 首位(5) 绑金」，
  // 不依赖存档里的绝对金币数（前面几个探针可能已经花过钱）。
  // 货币键（10001–10004/10023）在 pushAttrs 里走 S2C_15，非货币才走 S2C_11；两处都扫，避免只盯 11 漏帧。
  const goldAttrs = () => [...c.frames(15), ...c.frames(11)].flatMap((f) => infoOf(f).attrs ?? []);
  const goldOf = () => {
    const w = goldAttrs().find((a) => num(a.key) === 10003);
    return w ? num(w.value) : null;
  };
  c.clear();
  await c.send(2149, { it: 5 }, 0);
  const fB1 = await c.waitFor(2149, 3000);
  const g1 = goldOf();
  t('2149 买 5 点 code=0', !!fB1 && fB1.code === 0, 'code=' + (fB1 && fB1.code));
  t('2149 买 5 点后 count=5', num(infoOf(fB1).count) === 5, 'count=' + infoOf(fB1).count);
  const attrs1 = goldAttrs();
  t('2149 推货币属性 key=10003', attrs1.some((a) => num(a.key) === 10003), 'attrs=' + JSON.stringify(attrs1));
  t('2149 推货币属性 key=10004', attrs1.some((a) => num(a.key) === 10004), 'attrs=' + JSON.stringify(attrs1));
  t('2149 10003 与 10004 同值', (() => { const a = attrs1.find((x) => num(x.key) === 10003); const b = attrs1.find((x) => num(x.key) === 10004); return !!a && !!b && num(a.value) === num(b.value); })(), 'attrs=' + JSON.stringify(attrs1));

  c.clear();
  await c.send(2149, { it: 5 }, 0);
  const fB2 = await c.waitFor(2149, 3000);
  const g2 = goldOf();
  t('2149 再买 5 点 code=0', !!fB2 && fB2.code === 0, 'code=' + (fB2 && fB2.code));
  t('2149 再买 5 点后 count=10', num(infoOf(fB2).count) === 10, 'count=' + infoOf(fB2).count);
  // g1 是「买完第一次 5 点」后的余额，g2 是「买完第二次 5 点」后的余额 ⇒ 差值 = 第二次的 5 点 × 5 绑金。
  t('2149 5 点扣 25 绑金（1 点 = 5）', g1 !== null && g2 !== null && g1 - g2 === 25, 'g1=' + g1 + ' g2=' + g2);

  // 补到 50 点（首档 conditionPara），让普通轨首档转「可领」。
  c.clear();
  await c.send(2149, { it: 40 }, 0);
  const fB3 = await c.waitFor(2149, 3000);
  t('2149 补到 50 点 code=0', !!fB3 && fB3.code === 0, 'code=' + (fB3 && fB3.code));
  t('2149 补到 50 点后 count=50', num(infoOf(fB3).count) === 50, 'count=' + infoOf(fB3).count);

  c.clear();
  await c.send(2147, null, 0);
  const fP1 = await c.waitFor(2147, 3000);
  const lst1 = infoOf(fP1).list ?? [];
  t('2147 首档转可领 it2=1', num(lst1[0]?.it2) === 1, 'it2[0]=' + lst1[0]?.it2);
  t('2147 次档仍未达 it2=0', num(lst1[1]?.it2) === 0, 'it2[1]=' + lst1[1]?.it2);

  // 2148 普通轨：客户端固定发 it1=-1、it2=0 ⇒ 整轨一次领完。
  c.clear();
  await c.send(2148, { it1: -1, it2: 0 }, 0);
  const fK1 = await c.waitFor(2148, 3000);
  const strs1 = infoOf(fK1).strs ?? [];
  t('2148 普通轨领取 code=0', !!fK1 && fK1.code === 0, 'code=' + (fK1 && fK1.code));
  t('2148 strs=[1]', strs1.length === 1 && String(strs1[0]) === '1', 'strs=' + JSON.stringify(strs1));
  t('2148 id=1', num(infoOf(fK1).id) === 1, 'id=' + infoOf(fK1).id);
  t('2148 发奖励道具 S2C_10', c.frames(10).length >= 1, 'n=' + c.frames(10).length);

  c.clear();
  await c.send(2148, { it1: -1, it2: 0 }, 0);
  const fK2 = await c.waitFor(2148, 3000);
  t('2148 重复领取 code=-1', !!fK2 && fK2.code === -1, 'code=' + (fK2 && fK2.code));

  c.clear();
  await c.send(2148, { it1: -1, it2: 1 }, 0);
  const fK3 = await c.waitFor(2148, 3000);
  t('2148 高级轨 code=-1（无购买通道）', !!fK3 && fK3.code === -1, 'code=' + (fK3 && fK3.code));

  c.clear();
  await c.send(2147, null, 0);
  const fP2 = await c.waitFor(2147, 3000);
  t('2147 领后首档 it2=2', num((infoOf(fP2).list ?? [])[0]?.it2) === 2, 'it2[0]=' + (infoOf(fP2).list ?? [])[0]?.it2);

  c.clear();
  await c.send(2149, { it: 0 }, 0);
  const fB4 = await c.waitFor(2149, 3000);
  t('2149 点数 0 code=-1', !!fB4 && fB4.code === -1, 'code=' + (fB4 && fB4.code));
} else {
  for (const id of [2147, 2148, 2149]) {
    c.clear();
    await c.send(id, id === 2148 ? { it1: -1, it2: 0 } : id === 2149 ? { it: 1 } : null, 0);
    const f = await c.waitFor(id, 3000);
    t('旧表 ' + id + ' 回空 ack', !!f && f.code === 0 && f.bytes === 14 && f.d === null, JSON.stringify(f && { code: f.code, bytes: f.bytes, d: f.d }));
  }
}

console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' zhanqian-e2e[' + TABLE + ']');
c.close();
process.exit(fail ? 1 : 0);
