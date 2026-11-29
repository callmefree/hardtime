#!/usr/bin/env node
// 第 226 轮：充值族「本地模拟充值」端到端探针 —— 真连服务、真扣代金券、真发货币、真落台账。
//
// 前提：tools/run-recharge-e2e.sh 复制出的独立存档（已由 tools/seed-recharge-e2e.mjs 注射 400 张 99999、清空 recharge）。
// 断言链：S2C_4 首充槽初始 -1 → 476 扣券发金 + 475/478 推送 + 台账 sim=1 → 连点只算一单 →
//        477 领槽 + 478 迁移 + 逐级解锁 → 2131/2132 充值签到 → 2138/2137 累计充值 → 1611/1612 TBC 首充。
// 纪律：每个请求都用有界轮询等帧（禁止 sleep 后立即断言，F13①）；全程审计「code=0 但 0 字节」的空载荷帧。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9112);
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; return true; }
  fail++;
  console.log('FAIL ' + name + (extra ? '  ' + extra : ''));
  return false;
}
function eq(name, got, want) { return ok(name, JSON.stringify(got) === JSON.stringify(want), 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)); }

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const enc = (id, o) => {
  const n = msgmap.req[String(id)];
  if (!n || o === null) return Buffer.alloc(0);
  const t = root.lookupType(n);
  return Buffer.from(t.encode(t.fromObject(o ?? {})).finish());
};
const dec = (id, buf) => {
  const n = msgmap.resp[String(id)];
  if (!n || !buf || !buf.length) return null;
  const t = root.lookupType(n);
  return t.toObject(t.decode(buf), { longs: Number, defaults: false });
};
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8);
  return b;
};

const seedWorld = JSON.parse(readFileSync(WORLD, 'utf8'));
const t1 = (seedWorld.players ?? []).filter((p) => p.accountId === 'test1');
const p1 = t1.slice().sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
if (!p1) { console.log('RECHARGE_E2E FAIL 存档里没有 test1'); process.exit(1); }
const readP = () => ((JSON.parse(readFileSync(WORLD, 'utf8')).players ?? []).find((x) => x.id === p1.id) ?? {});
const couponsOf = (p) => (p.items ?? []).filter((it) => String(it.tempId) === '99999').reduce((n, it) => n + Number(it.count ?? 0), 0);
// r299 P0-1 起存档是 markDirty + 1s debounce 的异步原子写，「收到 ack 后立刻读盘」必然读到旧内容。
// 落盘断言一律改为有界轮询（40ms 步长、超时 ≤3000ms，超时返回最后一次快照让原断言照旧失败）。
const waitWorld = async (pred, timeoutMs = 3000) => {
  const t0 = Date.now();
  for (;;) {
    const p = readP();
    if (pred(p)) return p;
    if (Date.now() - t0 > timeoutMs) return p;
    await sleep(40);
  }
};

const frames = [];
let seq = 800;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
ws.on('message', (raw) => {
  const b = Buffer.from(raw);
  const len = b.readInt32LE(0);
  const id = b.readUInt16LE(6);
  const code = b.readInt32LE(10);
  frames.push({ id, code, body: len > 0 ? Buffer.from(b.subarray(14)) : null });
});
ws.on('error', () => {});
let connected = false;
await new Promise((res) => { const t = setTimeout(res, 3000); ws.on('open', () => { connected = true; clearTimeout(t); res(); }); ws.on('error', () => { clearTimeout(t); res(); }); });
if (!connected) { console.log('RECHARGE_E2E SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }

const mark = () => frames.length;
const waitId = async (m, id, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = frames.slice(m).find((x) => x.id === id);
    if (hit) return hit;
    await sleep(40);
  }
  return null;
};
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
const call = async (id, o) => { const m = mark(); send(id, o); return { m, f: await waitId(m, id) }; };
const d15 = (f, key) => {
  const d = f && f.body ? dec(15, f.body) : null;
  const hit = ((d && d.attrs) || []).find((a) => Number(a.key) === key);
  return hit ? Number(hit.value) : null;
};
const attrsOf15 = (f) => { const d = f && f.body ? dec(15, f.body) : null; return ((d && d.attrs) || []).map((a) => [Number(a.key), Number(a.value)]); };
// 基线一律取存档初值（服务端登录并不保证先推一帧 15，靠「登录最后一帧」当基线会得出 0）。
const goldOf0 = Number(p1.gold ?? 0);
const moneyOf0 = Number(p1.money ?? 0);
/** 有界等待某 id 累计到 n 帧（推送是多帧连发，读早了只会看到第一帧）。 */
const waitFrames = async (m, id, n, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const got = frames.slice(m).filter((x) => x.id === id);
    if (got.length >= n) return got;
    await sleep(40);
  }
  return frames.slice(m).filter((x) => x.id === id);
};
/** 有界等待「id=15 且带 key 的帧」出现并满足 pred（货币推送可能与别的属性合并/分帧）。 */
const waitKey = async (m, key, pred, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    for (const fr of frames.slice(m).filter((x) => x.id === 15)) {
      const v = d15(fr, key);
      if (v !== null && (!pred || pred(v))) return { fr, v };
    }
    await sleep(40);
  }
  return { fr: null, v: null };
};

// ── 0. 登录 ────────────────────────────────────────────────────────────────
const m0 = mark();
send(1, { accId: 'test1' });
await sleep(120);
send(3, { str: p1.id });
const login = await waitId(m0, 3, 8000);
ok('e2e 登录拿到 S2C_3', !!login && login.code === 0);
// S2C_4 的 14 字节头之后是大载荷（含 2800+ 件物品的登录扩展），历史上出现过
// 「同一 msgId 的 body 与 proto 表不匹配」的假象（服务端没设 PROTO_DIR=hot 时会用旧表编码），
// 所以这里逐帧 try/catch，挑真正能解且带 shouChongStatus 的那一帧（F13①：不用固定 sleep 猜帧）。
const extHit = await (async () => {
  const t0 = Date.now();
  do {
  for (const f of frames.slice(m0)) {
    if (f.id !== 4 || !f.body) continue;
    try {
      const d = dec(4, f.body);
      if (d && (d.shouChongStatus || d.tbcShouChongStatus)) return d;
    } catch (e) { if (process.env.RC_DBG) console.log('DBG id4 decode fail len=' + f.body.length + ' err=' + String(e && e.message)); }
  }
  await sleep(40);
  } while (Date.now() - t0 < 5000);
  return null;
})();
const extD = extHit;
ok('S2C_4 登录载荷到达且可解码', !!extD);
const rows = (extD && extD.shouChongStatus) || [];
eq('S2C_4 首充三行（GiftData type=4 三行）', rows.length, 3);
if (rows.length) eq('S2C_4 未购买时三槽 = -1', (rows[0].ints || []).map(Number), [-1, -1, -1]);

// ── 1. 476 首充 6 元档 + 赠品 201 ──────────────────────────────────────────
const buy = await call(476, { intValue: 2406, intValue2: 201, intValue3: 0, strValue: '2406', strValue2: '' });
ok('476 回执 code=0', !!buy.f && buy.f.code === 0);
const buyD = buy.f && buy.f.body ? dec(476, buy.f.body) : null;
const orderId = (buyD && buyD.str) || '';
ok('476 回执 str = 订单号 RC-…', /^RC-[0-9]{14}-[A-Za-z0-9]{6}-[0-9]{4}$/.test(orderId), orderId);
// 2406 档 gold=60：服务端 rcWalletCommit 把 p.gold 加 60 并同帧推 10003+10004。
const goldHit = await waitKey(buy.m, 10003, (v) => v === goldOf0 + 60);
eq('476 推 15：10003 = 原钻 + 60', goldHit.v, goldOf0 + 60);
eq('476 推 15：10004 与 10003 同值（四键同推）', goldHit.fr ? d15(goldHit.fr, 10004) : null, goldOf0 + 60);
const p475 = await waitId(buy.m, 475);
const d475 = p475 && p475.body ? dec(475, p475.body) : null;
eq('475 充值成功帧 intValue = 赠品 id', d475 && d475.intValue, 201);
const p478 = (await waitFrames(buy.m, 478, 3)).map((f) => (f.body ? dec(478, f.body) : null));
eq('478 逐槽推送三帧', p478.length, 3);
eq('478 槽位状态 = [1,0,0]（只解锁首槽）', p478.map((x) => (x ? x.intValue2 : null)), [1, 0, 0]);
eq('479 空列表不发（0 字节帧会崩客户端）', frames.slice(buy.m).filter((x) => x.id === 479).length, 0);
const disk1 = await waitWorld((p) => {
  const rc = p.recharge || {};
  return Object.keys(rc.orders || {}).length === 1 && rc.total === 6 && couponsOf(p) === 394
    && JSON.stringify((rc.gifts || {})['201']) === JSON.stringify([1, 0, 0]);
});
const st1 = disk1.recharge || {};
const orders1 = Object.keys(st1.orders || {});
eq('盘上：只落一单', orders1.length, 1);
eq('盘上：订单号一致', orders1[0], orderId);
eq('盘上：每单 sim=1（本地设计值标记）', (st1.orders || {})[orderId]?.sim, 1);
eq('盘上：累计充值 6', st1.total, 6);
eq('盘上：首充槽 [1,0,0]', (st1.gifts || {})['201'], [1, 0, 0]);
eq('盘上：代金券 400-6=394', couponsOf(disk1), 394);

// ── 2. 连点幂等（窗口内第二帧只算一单） ────────────────────────────────────
const buy2 = await call(476, { intValue: 2406, intValue2: 201, intValue3: 0, strValue: '2406', strValue2: '' });
const buy2D = buy2.f && buy2.f.body ? dec(476, buy2.f.body) : null;
eq('连点回同一个订单号', (buy2D && buy2D.str) || '', orderId);
const disk2 = await waitWorld((p) => {
  const rc = p.recharge || {};
  return Object.keys(rc.orders || {}).length === 1 && rc.total === 6 && couponsOf(p) === 394;
});
eq('盘上：连点后仍只有一单', Object.keys((disk2.recharge || {}).orders || {}).length, 1);
eq('盘上：连点后累计仍 6', (disk2.recharge || {}).total, 6);
eq('盘上：连点后券仍 394', couponsOf(disk2), 394);

// ── 3. 477 领首槽（真发物品 + 真加钱 + 解锁次槽） ──────────────────────────
const claim = await call(477, { intValue: 0, strValue: '201' });
ok('477 回执 code=0', !!claim.f && claim.f.code === 0);
const cHit = await waitKey(claim.m, 10001, (v) => v === moneyOf0 + 1000);
eq('477 推 15：10001 = 原绑钻 + 1000（槽 0 的钱币奖励）', cHit.v, moneyOf0 + 1000);
eq('477 推 15：10002 与 10001 同值', cHit.fr ? d15(cHit.fr, 10002) : null, moneyOf0 + 1000);
const c478 = (await waitFrames(claim.m, 478, 1)).map((f) => (f.body ? dec(478, f.body) : null));
ok('477 后推 478（槽 0 迁移）', c478.some((x) => x && Number(x.intValue) === 0 && Number(x.intValue2) === 2), JSON.stringify(c478));
const disk3 = await waitWorld((p) => JSON.stringify(((p.recharge || {}).gifts || {})['201']) === JSON.stringify([2, 1, 0]));
eq('盘上：首充槽 [2,1,0]（领完解锁次槽）', ((disk3.recharge || {}).gifts || {})['201'], [2, 1, 0]);

// ── 4. 2131 / 2132 充值签到 ────────────────────────────────────────────────
const q1 = await call(2131, null);
const q1D = q1.f && q1.f.body ? dec(2131, q1.f.body) : null;
eq('2131 三档（ChongZhiSignData verNum=0）', ((q1D && q1D.awards) || []).length, 3);
eq('2131 有充值 ⇒ 三档 state=2（可领）', ((q1D && q1D.awards) || []).map((a) => Number(a.state)), [2, 2, 2]);
const sc = await call(2132, { strValue: '1' });
const scD = sc.f && sc.f.body ? dec(2132, sc.f.body) : null;
ok('2132 签到回执 code=0', !!sc.f && sc.f.code === 0);
eq('2132 回执只回本次档位', (scD && scD.strs) || [], ['1']);
const q2 = await waitId(sc.m, 2131);
const q2D = q2 && q2.body ? dec(2131, q2.body) : null;
eq('2132 后推 2131：day1 已领(3)、day2/3 可领(2)', ((q2D && q2D.awards) || []).map((a) => Number(a.state)), [3, 2, 2]);
const sc2 = await call(2132, { strValue: '1' });
ok('2132 重复领取回 code=-1（claimed）', !!sc2.f && sc2.f.code === -1);

// ── 5. 2138 / 2137 累计充值（6 元未达 30 阈值） ────────────────────────────
const tot1 = await call(2138, null);
const tot1D = tot1.f && tot1.f.body ? dec(2138, tot1.f.body) : null;
const tk1 = (tot1D && tot1D.robotTask) || [];
eq('2138 七档（ChongZhiTotalData 七行）', tk1.length, 7);
eq('2138 total=6 ⇒ 七档全 1（未达成，dirty 档恒 1）', tk1.map((r) => Number(r.status)), [1, 1, 1, 1, 1, 1, 1]);
const tc1 = await call(2137, { strValue: '1', intValue: 0 });
ok('2137 未达阈值回 code=-1', !!tc1.f && tc1.f.code === -1);

// ── 6. 再买 30 元档 → 达阈值 → 2137 领取 ───────────────────────────────────
await call(476, { intValue: 2407, intValue2: 202, intValue3: 0, strValue: '2407', strValue2: '' });
await sleep(200);
const tot2 = await call(2138, null);
const tot2D = tot2.f && tot2.f.body ? dec(2138, tot2.f.body) : null;
eq('2138 total=36 ⇒ 首档 status=2（可领）, 其余 1', ((tot2D && tot2D.robotTask) || []).map((r) => Number(r.status)), [2, 1, 1, 1, 1, 1, 1]);
eq('2138 首档进度 it2 = min(total, 30)', Number((((tot2D || {}).robotTask || [])[0] || {}).list?.[0]?.it2 ?? -1), 30);
const tc2 = await call(2137, { strValue: '1', intValue: 0 });
ok('2137 达阈值领取 code=0', !!tc2.f && tc2.f.code === 0);
const tot3 = await waitId(tc2.m, 2138);
const tot3D = tot3 && tot3.body ? dec(2138, tot3.body) : null;
eq('2137 后推 2138：首档 status=3（已领）', ((tot3D && tot3D.robotTask) || []).map((r) => Number(r.status)), [3, 1, 1, 1, 1, 1, 1]);
const tc3 = await call(2137, { strValue: '7', intValue: 0 });
ok('2137 dirty 档（第 7 行 pars 脏）拒绝 code=-1', !!tc3.f && tc3.f.code === -1);

// ── 7. 1611 / 1612 TBC 首充 ────────────────────────────────────────────────
await call(476, { intValue: 2407, intValue2: 303000, intValue3: 0, strValue: '2407', strValue2: '' });
await sleep(200);
const t11 = await call(1611, { intValue: 0, strValue: '303000' });
ok('1611 领取 code=0', !!t11.f && t11.f.code === 0);
const t12 = (await waitFrames(t11.m, 1612, 1)).map((f) => (f.body ? dec(1612, f.body) : null));
ok('1611 后推 1612（槽 0 迁移）', t12.some((x) => x && Number(x.intValue) === 0 && Number(x.intValue2) === 2), JSON.stringify(t12));
const disk4 = await waitWorld((p) => {
  const rc = p.recharge || {};
  return JSON.stringify((rc.tbcGifts || {})['303000']) === JSON.stringify([2, 1, 0]) && rc.total === 66 && couponsOf(p) === 334;
});
eq('盘上：TBC 首充槽 [2,1,0]', ((disk4.recharge || {}).tbcGifts || {})['303000'], [2, 1, 0]);
eq('盘上：累计充值 6+30+30=66', (disk4.recharge || {}).total, 66);
eq('盘上：代金券 400-66=334', couponsOf(disk4), 334);

// ── 8. 空载荷审计：code=0 且 0 字节的帧只允许两类豁免 ──────────────────────
//   ① 477 / 1611：两版 msgmap 都没有 resp 类型，服务端只能 ackCode(ctx, id, 0, uuid)（空帧是协议上限）；
//   ② 46：登录补推的召唤物视野空列表。豁免依据是客户端消费点自带判空——
//      client-hot/NetClient.ts 的 `this.netFun[S2C_46]=function(n,t){0==n&&t&&b.getInstance().addEyePets(t)}`。
const EMPTY_OK = new Set([46, 477, 1611]);
const emptyBad = frames.filter((f) => f.code === 0 && (!f.body || f.body.length === 0) && msgmap.resp[String(f.id)] && !EMPTY_OK.has(f.id));
eq('无「有 resp 类型却空载荷」的帧', emptyBad.map((f) => f.id), []);

ws.close();
console.log(fail === 0 ? 'RECHARGE_E2E OK pass=' + pass + ' fail=0' : 'RECHARGE_E2E FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
