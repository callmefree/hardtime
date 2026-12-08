#!/usr/bin/env node
// tools/check-b20m-freepay.mjs —— 第 20M 轮：付费入口「点一下就发货」端到端探针（真连隔离服、真发帧、真对账）。
//
// 背景：客户端每个「￥价格」按钮都收敛到 RechargeManager.sendRechargeById → C2S_474
// {intValue=RechargeData.id, intValue2=GiftData.id}（client-js/RechargeManager.ts 单行 bundle）。
// 本服没有支付平台 ⇒ 服务端收到即结算，回执帧形逐字照官服拒绝分支
// （captures/traffic-1795067545722.jsonl：s2c msgId=474 code=-1 hex=""），发货走 475/601 推送。
//
// 用法：
//   WORLD_FILE=/workspace/.tmp/20m/world-20m.json TRAFFIC_LOG=/workspace/.tmp/20m/traffic.jsonl \
//     PORT=9350 node server/src/index.ts &
//   PORT=9350 WORLD_FILE=... node tools/check-b20m-freepay.mjs
import WebSocket from 'ws';
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const PORT = Number(process.env.PORT ?? 9350);
const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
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
if (!p1) { console.log('B20M FAIL 存档里没有 test1'); process.exit(1); }
const readP = () => ((JSON.parse(readFileSync(WORLD, 'utf8')).players ?? []).find((x) => x.id === p1.id) ?? {});
const waitWorld = async (pred, timeoutMs = 4000) => { const t0 = Date.now(); for (;;) { const p = readP(); if (pred(p)) return p; if (Date.now() - t0 > timeoutMs) return p; await sleep(50); } };
const countOf = (p, id) => (p.items ?? []).filter((it) => String(it.tempId) === String(id)).reduce((n, it) => n + Number(it.count ?? 0), 0);

const frames = [];
let seq = 700;
const ws = new WebSocket('ws://127.0.0.1:' + PORT);
ws.on('message', (raw) => { const b = Buffer.from(raw); const len = b.readInt32LE(0); const id = b.readUInt16LE(6); const code = b.readInt32LE(10); frames.push({ id, code, len, body: len > 0 ? Buffer.from(b.subarray(14)) : null }); });
ws.on('error', () => {});
let connected = false;
await new Promise((res) => { const t = setTimeout(res, 3000); ws.on('open', () => { connected = true; clearTimeout(t); res(); }); ws.on('error', () => { clearTimeout(t); res(); }); });
if (!connected) { console.log('B20M SKIP 连不上 127.0.0.1:' + PORT); process.exit(0); }
const mark = () => frames.length;
const waitId = async (m, id, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = frames.slice(m).find((x) => x.id === id); if (hit) return hit; await sleep(40); } return null; };
const send = (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };

// ── 0 登录 ──────────────────────────────────────────────────────────────────
const m0 = mark();
send(1, { accId: 'test1' });
await sleep(150);
send(3, { str: p1.id });
const login = await waitId(m0, 3, 9000);
ok('登录成功（S2C_3 code=0）', !!login && login.code === 0);

// ── 1 买 98 元限时传家宝礼包（GiftData 428 / RechargeData 4160）──────────────
const before = readP();
const total0 = Number((before.recharge ?? {}).total ?? 0);
const coupon0 = countOf(before, '99999');
const m1 = mark();
send(474, { intValue: 4160, intValue2: 428 });
const rsp = await waitId(m1, 474, 6000);
ok('474 有回执', !!rsp);
eq('474 code=-1（官服拒绝帧形 ⇒ 客户端不进 C.pay 支付 SDK）', rsp && rsp.code, -1);
eq('474 载荷 0 字节（onDealMessage 只在 a.length>0 时解 S2C_20 弹错误）', rsp && rsp.len, 0);
const p475 = await waitId(m1, 475, 4000);
ok('推 475 充值成功', !!p475 && p475.code === 0);
const d475 = p475 && p475.body ? dec(475, p475.body) : null;
eq('475.intValue = GiftData 428（客户端 dealRechargeOkMsg 拿它查 GiftData）', d475 && Number(d475.intValue), 428);
const p601 = await waitId(m1, 601, 4000);
ok('推 601 限时礼包快照', !!p601 && p601.code === 0);
const d601 = p601 && p601.body ? dec(601, p601.body) : null;
const row428 = ((d601 && d601.gift) || []).find((g) => String(g.id) === 'timeGift1001' || String(g.id).startsWith('timeGift'));
ok('601 至少一行已下架（status=1）', !!(d601 && d601.gift && d601.gift.some((g) => Number(g.status) === 1)));

const after = await waitWorld((p) => countOf(p, 'I0150013') > countOf(before, 'I0150013'));
eq('发货：外域传承胸甲 I0150013 +1', countOf(after, 'I0150013') - countOf(before, 'I0150013'), 1);
eq('发货：宝箱 I0010007 +15', countOf(after, 'I0010007') - countOf(before, 'I0010007'), 15);
eq('发货：元宝 10201 +980', countOf(after, '10201') - countOf(before, '10201'), 980);
eq('不扣代金券 99999', countOf(after, '99999'), coupon0);
eq('累充台账 +98', Number((after.recharge ?? {}).total ?? 0) - total0, 98);

// ── 2 连点幂等：3 秒内第二下不得重复发货 ─────────────────────────────────────
const m2 = mark();
send(474, { intValue: 4160, intValue2: 428 });
const rsp2 = await waitId(m2, 474, 5000);
eq('连点第二下仍回 -1/空载荷', rsp2 && rsp2.code, -1);
await sleep(300);
const after2 = readP();
eq('连点不重复发货', countOf(after2, 'I0150013') - countOf(before, 'I0150013'), 1);

// ── 3 坏样本：不存在的 RechargeData 必须拒且有界（不发货币、不发 475）────────
const m3 = mark();
send(474, { intValue: 987654, intValue2: 428 });
const rsp3 = await waitId(m3, 474, 5000);
eq('坏样本 474 code=-1', rsp3 && rsp3.code, -1);
eq('坏样本不发 475', frames.slice(m3).filter((x) => x.id === 475).length, 0);
const after3 = readP();
eq('坏样本不动累充', Number((after3.recharge ?? {}).total ?? 0), Number((after2.recharge ?? {}).total ?? 0));

console.log((fail === 0 ? 'B20M_FREEPAY_OK' : 'B20M_FREEPAY_FAIL') + ' pass=' + pass + ' fail=' + fail);
ws.close();
process.exit(fail === 0 ? 0 : 1);
