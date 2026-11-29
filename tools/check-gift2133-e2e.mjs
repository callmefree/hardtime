#!/usr/bin/env node
// 第 227 轮：充值礼包族端到端探针（C2S_2133 列表 / C2S_2134 购买 / S2C_2135 版本标记）。
//
// 前提：tools/run-gift2133-e2e.sh 复制出的独立存档（复用 tools/seed-recharge-e2e.mjs：清空 p.recharge）。
// 断言链：登录 2135 it=0（非空体）→ 2133 tab0 五行 intValue=0 → tab2 恒空 → 免费行购买（真发 50001×20 +
//        台账 gift1['1']=1 + 主动推 2133 回读 intValue=1）→ 限购封口 code=-1 → Gift2 免费行入 gift2 台账 →
//        Gift2 付费行拒绝（iap-only，绝不进 IAP）→ 2134 每次回包体非空（IntMsg{it}）。
// 纪律：每个请求都有界轮询（禁止 sleep 后立即断言，F13①）。
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9115);
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const DIR = 'proto/hot/';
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
if (!p1) { console.log('GIFT2133 FAIL 存档里没有 test1'); process.exit(1); }
const readP = () => ((JSON.parse(readFileSync(WORLD, 'utf8')).players ?? []).find((x) => x.id === p1.id) ?? {});
const rcOf = (p) => (p.recharge && typeof p.recharge === 'object' ? p.recharge : {});
const giftBook = (p, tab) => {
  const rc = rcOf(p);
  const b = tab === 0 ? rc.gift1 : rc.gift2;
  return b && typeof b === 'object' ? b : {};
};
const bagItemCount = (p, tempId) => (p.items ?? []).filter((it) => String(it.tempId) === String(tempId)).reduce((n, it) => n + Number(it.count ?? 0), 0);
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
let seq = 900;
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
if (!connected) { console.log('GIFT2133 SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }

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
const sendOnly = (id, o) => { const m = mark(); send(id, o); return m; };

// ── 0. 登录 ────────────────────────────────────────────────────────────────
const m0 = mark();
send(1, { accId: 'test1' });
await sleep(120);
send(3, { str: p1.id });
const login = await waitId(m0, 3, 8000);
ok('e2e 登录拿到 S2C_3', !!login && login.code === 0);

// ── 1. 2135 版本标记（登录推送，必须带非空体） ──────────────────────────────
let v2135 = null;
{
  const t0 = Date.now();
  do { v2135 = frames.slice(m0).find((x) => x.id === 2135 && x.body) ?? null; if (!v2135) await sleep(40); } while (!v2135 && Date.now() - t0 < 5000);
}
ok('登录收到 S2C_2135 且 body 非空（0 字节帧会 dealMsg_1861 读 e.it 抛 TypeError）', !!v2135);
const vD = v2135 ? dec(2135, v2135.body) : null;
eq('2135 it = RC_GIFT_VER 0', vD && Number(vD.it), 0);

// ── 2. 2133 列表：tab0 五行 / tab2 恒空 ────────────────────────────────────
const l0 = await call(2133, { it: 0 });
ok('2133 tab0 code=0', !!l0.f && l0.f.code === 0);
const list0 = (l0.f && l0.f.body ? dec(2133, l0.f.body) : null) || {};
const rows0 = list0.list || [];
eq('2133 tab0 list = Gift1 verNum=0 五行', rows0.length, 5);
eq('2133 strValue 用配置 id 原文 1..5', rows0.map((r) => r.strValue), ['1', '2', '3', '4', '5']);
eq('2133 未购买时 intValue 全 0', rows0.map((r) => Number(r.intValue ?? 0)), [0, 0, 0, 0, 0]);
eq('2133 hdEndTime 空串（无活动结束时间来源）', String(list0.hdEndTime ?? ''), '');
const l2 = await call(2133, { it: 2 });
const list2 = (l2.f && l2.f.body ? dec(2133, l2.f.body) : null) || {};
eq('2133 tab2 恒空 list（客户端 type=2 读 i.id 必崩）', (list2.list || []).length, 0);

// ── 3. 免费行购买（Gift1 id1 → 50001×20） ─────────────────────────────────
const before50001 = bagItemCount(readP(), '50001');
const mBuy = sendOnly(2134, { intValue: 0, strValue: '1' });
const buyF = await waitId(mBuy, 2134, 5000);
ok('2134 免费行购买 code=0', !!buyF && buyF.code === 0);
ok('2134 回包体非空（IntMsg{it=已购次数}）', !!(buyF && buyF.body && buyF.body.length));
const buyD = buyF && buyF.body ? dec(2134, buyF.body) : null;
eq('2134 it = 已购次数 1', buyD && Number(buyD.it), 1);
const buySnap = await waitWorld((p) => Number(giftBook(p, 0)['1'] ?? 0) === 1 && bagItemCount(p, '50001') === before50001 + 20);
eq('盘上台账 p.recharge.gift1["1"] = 1', Number(giftBook(buySnap, 0)['1'] ?? 0), 1);
const after50001 = bagItemCount(buySnap, '50001');
ok('真发 50001×20（盘上背包 +20）', after50001 - before50001 === 20, 'delta=' + (after50001 - before50001));
// 主动推 2133（红点与剩余次数即时刷新）
const push2133 = await waitId(mBuy, 2133, 3000);
const pushList = (push2133 && push2133.body ? dec(2133, push2133.body) : null) || {};
const row1 = (pushList.list || []).find((r) => String(r.strValue) === '1') || {};
eq('购买后主动推 2133 回读 intValue=1', Number(row1.intValue ?? -9), 1);

// ── 4. 限购封口（同一行再买 → code=-1，零副作用） ──────────────────────────
const before50001b = bagItemCount(readP(), '50001');
const again = await call(2134, { intValue: 0, strValue: '1' });
ok('重复购买 code=-1', !!again.f && again.f.code === -1);
eq('重复购买不再发奖', bagItemCount(readP(), '50001'), before50001b);
eq('台账没有被加第二次', Number(giftBook(readP(), 0)['1'] ?? 0), 1);

// ── 5. Gift2：免费行入 gift2 台账，付费行 iap-only ─────────────────────────
const g2free = await call(2134, { intValue: 1, strValue: '1' });
ok('Gift2 免费行购买 code=0', !!g2free.f && g2free.f.code === 0);
const g2Snap = await waitWorld((p) => Number(giftBook(p, 1)['1'] ?? 0) === 1);
eq('盘上台账 p.recharge.gift2["1"] = 1', Number(giftBook(g2Snap, 1)['1'] ?? 0), 1);
const goldBefore = Number(g2Snap.gold ?? 0);
const g2paid = await call(2134, { intValue: 1, strValue: '2' });
ok('Gift2 付费行拒绝 code=-1（绝不进 IAP）', !!g2paid.f && g2paid.f.code === -1);
eq('拒绝时金币不变', Number(readP().gold ?? 0), goldBefore);
eq('拒绝时 gift2 台账不变', Number(giftBook(readP(), 1)['2'] ?? 0), 0);

// ── 6. Gift1 付费行：余额够则真扣 p.gold（10004 → gold） ───────────────────
if (goldBefore >= 100) {
  const paid = await call(2134, { intValue: 0, strValue: '2' });
  ok('Gift1 id2 余额足够时 code=0', !!paid.f && paid.f.code === 0);
  const paidSnap = await waitWorld((p) => Number(p.gold ?? 0) === goldBefore - 100 && Number(giftBook(p, 0)['2'] ?? 0) === 1);
  const goldAfter = Number(paidSnap.gold ?? 0);
  eq('真扣 p.gold 100（moneyType 10004 → gold）', goldBefore - goldAfter, 100);
  eq('台账 gift1["2"] = 1', Number(giftBook(paidSnap, 0)['2'] ?? 0), 1);
  ok('发到 I0030010', bagItemCount(paidSnap, 'I0030010') > 0);
} else {
  const poor = await call(2134, { intValue: 0, strValue: '5' });
  ok('金币不足时 Gift1 付费行被拒（insufficient）', !!poor.f && poor.f.code === -1);
}

// ── 7. 空载荷审计：本族所有 code=0 回包都不得是 0 字节 ──────────────────────
const EMPTY_OK = new Set([]);
const emptyBad = frames.filter((x) => [2133, 2134, 2135].includes(x.id) && x.code === 0 && !x.body && !EMPTY_OK.has(x.id));
ok('2133/2134/2135 没有 code=0 的 0 字节帧', emptyBad.length === 0, 'bad=' + JSON.stringify(emptyBad.map((x) => x.id)));

// ── 8. 回读：2133 tab1 反映 gift2 台账 ─────────────────────────────────────
const l1 = await call(2133, { it: 1 });
const list1 = (l1.f && l1.f.body ? dec(2133, l1.f.body) : null) || {};
eq('2133 tab1 list = Gift2 verNum=0 八行', (list1.list || []).length, 8);
const r1 = (list1.list || []).find((r) => String(r.strValue) === '1') || {};
eq('2133 tab1 回读 intValue=1', Number(r1.intValue ?? -9), 1);

ws.close();
console.log(fail === 0 ? 'GIFT2133_E2E OK pass=' + pass : 'GIFT2133_E2E FAIL pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
