#!/usr/bin/env node
// tools/check-b20s-pay.mjs —— 第 20S 轮：付费入口与充值页全扫（真连隔离服、真发帧、真对账）。
//
// 覆盖（证据见 test/behavior/b20s-pay.test.mjs 头注释与 docs/STATUS.md 20S 小节）：
//   1) C2S_476 源晶抵扣（YuanjingRechargePopDlg「确认」）买 128 元限时礼包 → 扣 11003x128 + 真发礼包 + 获得面板；
//   2) C2S_474 「取消/直接购买」路径买 128 元礼包 → 不扣任何货币 + 真发；
//   3) C2S_474 钻石页（giftId=0，ZuanRechargeDlg）→ 发钻 + 首充送 + S2C_32（不发 475）；
//   4) C2S_474 源晶页（YuanjingRechargeView：giftId=GiftData.goodId）→ 发 12 源晶 + 120 首充送钻；
//   5) C2S_476 首充 2406/201 → 扣 6 源晶 + 三槽 478；
//   6) C2S_477 领首充第 0 槽 → 补推被解锁的第 1 槽（[1,1]）；
//   7) 坏样本 476 4100/428（跨档价格不符）→ code=-1、不扣、不发 32。
//
// 用法：
//   PORT=9361 WORLD_FILE=/workspace/.tmp/20s/e2e/world.json node server/src/index.ts &
//   PORT=9361 WORLD=/workspace/.tmp/20s/e2e/world.json node tools/check-b20s-pay.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9361);
const WORLD = process.env.WORLD ?? process.env.WORLD_FILE ?? 'server/data/world.json';
const DIR = 'proto/hot/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0; let fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; return true; } fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); return false; };
const eq = (name, got, want) => ok(name, JSON.stringify(got) === JSON.stringify(want), 'got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o ?? {})).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n || !buf || !buf.length) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const frame = (id, uuid, body) => { const b = Buffer.alloc(8 + body.length); b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6); Buffer.from(body).copy(b, 8); return b; };

const seed = JSON.parse(readFileSync(WORLD, 'utf8'));
const cand = (seed.players ?? []).filter((p) => p.accountId === 'test1');
const p1 = cand.slice().sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
if (!p1) { console.log('B20S FAIL 存档里没有 test1'); process.exit(1); }
const readP = () => ((JSON.parse(readFileSync(WORLD, 'utf8')).players ?? []).find((x) => x.id === p1.id) ?? {});
const waitWorld = async (pred, timeoutMs = 5000) => { const t0 = Date.now(); for (;;) { const p = readP(); if (pred(p)) return p; if (Date.now() - t0 > timeoutMs) return p; await sleep(60); } };
const countOf = (p, id) => (p.items ?? []).filter((it) => String(it.tempId) === String(id)).reduce((n, it) => n + Number(it.count ?? 0), 0);
const totalOf = (p) => Number((p.recharge ?? {}).total ?? 0);
const usedOf = (p, id) => Number((((p.recharge ?? {}).used ?? {})[String(id)]) ?? 0);

const frames = []; let seq = 9000;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
ws.on('message', (raw) => { const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const code = b.readInt32LE(10); frames.push({ id, code, len, body: len > 0 ? Buffer.from(b.subarray(14)) : null }); });
ws.on('error', () => {});
let connected = false;
await new Promise((res) => { const t = setTimeout(res, 3000); ws.on('open', () => { connected = true; clearTimeout(t); res(); }); ws.on('error', () => { clearTimeout(t); res(); }); });
if (!connected) { console.log('B20S SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }
const mark = () => frames.length;
const waitId = async (m, id, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = frames.slice(m).find((x) => x.id === id); if (hit) return hit; await sleep(40); } return null; };
const send = (id, o) => ws.send(frame(id, seq++, enc(id, o)));
const since = (m, id) => frames.slice(m).filter((x) => x.id === id);
const items32 = (m) => since(m, 32).flatMap((f) => ((f.body ? dec(32, f.body) : {}) ?? {}).items ?? []);

// ── 0 登录 ──
const m0 = mark();
send(1, { accId: 'test1' });
await sleep(150);
send(3, { str: p1.id });
const login = await waitId(m0, 3, 9000);
ok('登录成功（S2C_3 code=0）', !!login && login.code === 0);
const base = await waitWorld((p) => Array.isArray(p.items) && p.items.length > 0);

// ── 1. 476 源晶抵扣 4100/400（128 元传说符文礼包）──
{
  const before = readP();
  const yj0 = countOf(before, '11003'); const gold0 = Number(before.gold ?? 0); const t0 = totalOf(before);
  const m = mark();
  send(476, { intValue: 4100, intValue2: 400, intValue3: 1, strValue: 'timeGift1003' });
  const ack = await waitId(m, 476, 6000);
  ok('476 源晶抵扣有回执', !!ack);
  eq('476 code=0（旧 20M 对 type7 回 -1）', ack && ack.code, 0);
  const d476 = ack && ack.body ? dec(476, ack.body) : null;
  ok('476 回执 IdMsg.str = RC- 订单号', !!(d476 && String(d476.str || '').startsWith('RC-')), 'str=' + (d476 && d476.str));
  const after = await waitWorld((p) => countOf(p, 'I0090054') > countOf(before, 'I0090054'));
  eq('扣 128 源晶（11003）', yj0 - countOf(after, '11003'), 128);
  eq('发 I0090054 x1', countOf(after, 'I0090054') - countOf(before, 'I0090054'), 1);
  eq('发 I0010007 x5', countOf(after, 'I0010007') - countOf(before, 'I0010007'), 5);
  eq('发 1280 钻（10003）', Number(after.gold ?? 0) - gold0, 1280);
  eq('累充 +128', totalOf(after) - t0, 128);
  const o = (after.recharge.orders || {})[d476 && d476.str];
  ok('台账 via=yuanjing / cost=11003x128', !!(o && o.via === 'yuanjing' && o.cost && o.cost.tempId === '11003' && Number(o.cost.count) === 128), JSON.stringify(o && { via: o.via, cost: o.cost }));
  const its = items32(m);
  ok('S2C_32 获得面板含 I0090054 x1', its.some((it) => String(it.tempId) === 'I0090054' && Number(it.count) === 1), JSON.stringify(its));
  ok('601 限时礼包下架推送', since(m, 601).length > 0);
}

// ── 2. 474「直接购买」路径 4164/432（128 元限时神器礼包，不扣货币）──
{
  const before = readP();
  const yj0 = countOf(before, '11003'); const t0 = totalOf(before);
  const m = mark();
  send(474, { intValue: 4164, intValue2: 432 });
  const ack = await waitId(m, 474, 6000);
  ok('474 有回执', !!ack);
  eq('474 code=-1 空载荷（官服拒绝帧形，不进支付 SDK）', ack && ack.code, -1);
  eq('474 载荷 0 字节', ack && ack.len, 0);
  const after = await waitWorld((p) => countOf(p, 'I0030116') > countOf(before, 'I0030116'));
  eq('474 不扣源晶', countOf(after, '11003'), yj0);
  eq('发 I0030116 x100', countOf(after, 'I0030116') - countOf(before, 'I0030116'), 100);
  eq('发 I0030117 x500', countOf(after, 'I0030117') - countOf(before, 'I0030117'), 500);
  eq('发 I0030118 x1000', countOf(after, 'I0030118') - countOf(before, 'I0030118'), 1000);
  eq('发 I0030114 x2400', countOf(after, 'I0030114') - countOf(before, 'I0030114'), 2400);
  eq('累充 +128', totalOf(after) - t0, 128);
  ok('S2C_32 含 I0030116', items32(m).some((it) => String(it.tempId) === 'I0030116'));
}

// ── 3. 474 钻石页 2001/giftId=0 ──
{
  const before = readP();
  const gold0 = Number(before.gold ?? 0); const t0 = totalOf(before); const used0 = usedOf(before, 2001);
  const bonus = used0 ? 0 : 100;
  const m = mark();
  send(474, { intValue: 2001, intValue2: 0 });
  const ack = await waitId(m, 474, 6000);
  eq('474 钻石档 code=-1', ack && ack.code, -1);
  const after = await waitWorld((p) => Number(p.gold ?? 0) > gold0);
  eq('钻石到账 = 100（档位钻）+ 首充送 100（未用过时）', Number(after.gold ?? 0) - gold0, 100 + bonus);
  eq('累充 +10', totalOf(after) - t0, 10);
  eq('钻石档不发 475', since(m, 475).length, 0);
  const its = items32(m);
  ok('S2C_32 有钻石 10003（获得提示）', its.some((it) => String(it.tempId) === '10003' && Number(it.count) === 100 + bonus), JSON.stringify(its));
  ok('S2C_479 推已用档（首充送角标消失）', since(m, 479).length > 0);
}

// ── 4. 474 源晶页 2001001/201201 ──
{
  const before = readP();
  const yj0 = countOf(before, '11003'); const gold0 = Number(before.gold ?? 0); const t0 = totalOf(before);
  const bonus = usedOf(before, 2001001) ? 0 : 120;
  const m = mark();
  send(474, { intValue: 2001001, intValue2: 201201 });
  const ack = await waitId(m, 474, 6000);
  eq('474 源晶档 code=-1', ack && ack.code, -1);
  const after = await waitWorld((p) => countOf(p, '11003') > yj0);
  eq('到账 12 源晶', countOf(after, '11003') - yj0, 12);
  eq('到账首充送 120 钻', Number(after.gold ?? 0) - gold0, bonus);
  eq('累充 +12', totalOf(after) - t0, 12);
  const its = items32(m);
  ok('S2C_32 含 12 源晶', its.some((it) => String(it.tempId) === '11003' && Number(it.count) === 12), JSON.stringify(its));
  if (bonus) ok('S2C_32 含首充送 120 钻', its.some((it) => String(it.tempId) === '10003' && Number(it.count) === 120), JSON.stringify(its));
}

// ── 5. 476 首充 2406/201（扣 6 源晶）──
{
  const before = readP();
  const yj0 = countOf(before, '11003');
  const m = mark();
  send(476, { intValue: 2406, intValue2: 201, intValue3: 1 });
  const ack = await waitId(m, 476, 6000);
  eq('476 首充 code=0', ack && ack.code, 0);
  const after = await waitWorld((p) => countOf(p, '11003') < yj0 || usedOf(p, 2406) > 0);
  eq('扣 6 源晶', yj0 - countOf(after, '11003'), 6);
  eq('首充三槽各推 478', since(m, 478).length, 3);
  const p475 = since(m, 475)[0];
  const d475 = p475 && p475.body ? dec(475, p475.body) : null;
  eq('475.intValue = GiftData 201', d475 && Number(d475.intValue), 201);
}

// ── 6. 477 领首充第 0 槽 → 下一槽同帧解锁 ──
{
  const m = mark();
  send(477, { intValue: 0, strValue: 201 });
  const ack = await waitId(m, 477, 6000);
  eq('477 领取 code=0', ack && ack.code, 0);
  const slots = since(m, 478).map((f) => [Number((f.body ? dec(478, f.body) : {}).intValue), Number((f.body ? dec(478, f.body) : {}).intValue2)]);
  eq('478 帧序 = [[0,2],[1,1]]（本槽已领 + 下一槽解锁）', slots, [[0, 2], [1, 1]]);
}

// ── 7. 坏样本：476 跨档 4100/428 ──
{
  const before = readP();
  const yj0 = countOf(before, '11003'); const t0 = totalOf(before);
  const m = mark();
  send(476, { intValue: 4100, intValue2: 428, intValue3: 1 });
  const ack = await waitId(m, 476, 6000);
  eq('坏样本 476 code=-1', ack && ack.code, -1);
  eq('坏样本不扣源晶', countOf(readP(), '11003'), yj0);
  eq('坏样本不发 32', since(m, 32).length, 0);
  eq('坏样本不动累充', totalOf(readP()), t0);
}

console.log((fail === 0 ? 'B20S_PAY_OK' : 'B20S_PAY_FAIL') + ' pass=' + pass + ' fail=' + fail);
ws.close();
process.exit(fail === 0 ? 0 : 1);

