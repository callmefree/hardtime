#!/usr/bin/env node
// tools/check-b20u-deduct-e2e.mjs — Batch 20U 隔离服端到端对账（原始帧 + 到账前后存档/货币数值）
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const ROOT = process.cwd();
const DIR = ROOT + '/proto/hot/';
const PORT = Number(process.env.PORT ?? 9368);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE;
if (!WORLD) { console.log('FAIL b20u-e2e (need WORLD_FILE)'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const readWorld = () => JSON.parse(readFileSync(WORLD, 'utf8'));
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)] ?? msgmap.req[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };

const checks = [];
const ck = (name, ok, extra = '') => { checks.push([name, !!ok, extra]); };
const itemCount = (p, t) => (p.items ?? []).filter((it) => it.tempId === t).reduce((s, it) => s + Number(it.count ?? 0), 0);

const w0 = readWorld();
const p1 = w0.players.find((x) => x.accountId === 'test1');
if (!p1) { console.log('FAIL b20u-e2e (missing test1)'); process.exit(1); }

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 800; const got = [];
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
  let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, hex: len > 0 ? b.subarray(14).toString('hex') : '' });
});
const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); await sleep(180); return u; };
const me = () => readWorld().players.find((x) => x.id === p1.id);
const waitMe = async (pred, ms = 3500) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const cur = me();
    if (cur && pred(cur)) return cur;
    await sleep(80);
  }
  return me();
};

await send(1, { accId: 'test1' });
await send(3, { str: p1.id });
await sleep(500);

// 1) C2S_64 洗练
let b4 = me(); got.length = 0;
const u64 = await send(64, { strValue: 'e2e64', intValue: 0 });
let af = await waitMe((p) => (p.items.find((x) => x.uuid === 'e2e64')?.refineJieji ?? 0) === 1 && p.money < b4.money);
const f64 = got.find((f) => f.id === 64 && f.uuid === u64);
ck('64 code=0 & jieji 0->1', f64?.code === 0 && f64?.d?.jieji === 1 && (af.items.find((x) => x.uuid === 'e2e64')?.refineJieji ?? 0) === 1);
ck('64 绑金 -1000 & 洗练石各 -1', (af.money - b4.money) === -1000 && (itemCount(af, 'I0030031') - itemCount(b4, 'I0030031')) === -1 && (itemCount(af, 'I0030021') - itemCount(b4, 'I0030021')) === -1);
console.log('FRAME S2C_64 hex=' + (f64?.hex ?? '-') + ' money=' + b4.money + '->' + af.money);

// 2) C2S_83 藏品升星
b4 = me(); got.length = 0;
await send(83, { str: '1' });
for (let k = 0; k < 20; k++) { await sleep(80); af = me(); if ((af.cards?.['1']?.star ?? 0) === 1 && itemCount(af, 'I0030007') < itemCount(b4, 'I0030007')) break; }
const f84 = got.find((f) => f.id === 84);
ck('83 star 0->1', (af.cards?.['1']?.star ?? 0) === 1 && f84?.d?.star === 1);
ck('83 扣 IE02000001 -1 & I0030007 -20', (itemCount(af, 'IE02000001') - itemCount(b4, 'IE02000001')) === -1 && (itemCount(af, 'I0030007') - itemCount(b4, 'I0030007')) === -20);
console.log('FRAME S2C_84 hex=' + (f84?.hex ?? '-') + ' I0030007=' + itemCount(b4, 'I0030007') + '->' + itemCount(af, 'I0030007'));

// 3) 圣珠 1262/1263/1264/1267 扣材料
b4 = me(); got.length = 0;
const u1262 = await send(1262, null);
const u1263 = await send(1263, { str: 'hl_001' });
const u1264 = await send(1264, { str: 'hl_001' });
const u1267 = await send(1267, { str: '12001' });
af = await waitMe((p) => itemCount(p, 'I0030048') <= itemCount(b4, 'I0030048') - 20);
ck('1262/1263/1264/1267 全成功', [u1262, u1263, u1264, u1267].every((u) => got.some((f) => f.uuid === u && f.code === 0)));
ck('圣珠四项材料扣减', (itemCount(af, 'I0030047') - itemCount(b4, 'I0030047')) === -5 && (itemCount(af, 'I0030044') - itemCount(b4, 'I0030044')) === -10 && (itemCount(af, 'I0030046') - itemCount(b4, 'I0030046')) === -20 && (itemCount(af, 'I0030048') - itemCount(b4, 'I0030048')) === -20);
console.log('ZHANLU money=' + b4.money + '->' + af.money + ' I0030044=' + itemCount(b4, 'I0030044') + '->' + itemCount(af, 'I0030044'));

// 4) 神秘商店 227 (10203 代币) & 地晶商店 2032 (10063 金票)
const readTbl = (f) => {
  const ls = readFileSync(ROOT + '/server/data/config/' + f, 'utf8').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const h = ls[0].split('`');
  return ls.slice(2).map((l) => { const c = l.split('`'); const o = {}; h.forEach((k, i) => { o[k] = c[i]; }); return o; });
};
b4 = me(); got.length = 0;
const smRow = readTbl('ShenMiShopData.txt').find((r) => r.moneyType === '10203');
const djRow = readTbl('DiJingShopData.txt').find((r) => r.moneyType === '10063');
const u227 = await send(227, { key: smRow.shopId, value: 1 });
const u2032 = await send(2032, { key: djRow.shopId, value: 1 });
af = await waitMe((p) => Number(p.wallets?.['10203'] ?? 0) < Number(b4.wallets?.['10203'] ?? 0) && Number(p.wallets?.['10063'] ?? 0) < Number(b4.wallets?.['10063'] ?? 0));
const f227 = got.find((f) => f.id === 227 && f.uuid === u227);
const f2032 = got.find((f) => f.id === 2032 && f.uuid === u2032);
ck('227 扣 wallets[10203] 不扣 money', f227?.code === 0 && (Number(af.wallets?.['10203'] ?? 0) - Number(b4.wallets?.['10203'] ?? 0)) === -Number(smRow.currPrice) && af.money === b4.money);
ck('2032 扣 wallets[10063]', f2032?.code === 0 && (Number(af.wallets?.['10063'] ?? 0) - Number(b4.wallets?.['10063'] ?? 0)) === -Number(djRow.currPrice));
console.log('FRAME S2C_227 hex=' + (f227?.hex ?? '-') + ' w10203=' + b4.wallets?.['10203'] + '->' + af.wallets?.['10203']);
console.log('FRAME S2C_2032 hex=' + (f2032?.hex ?? '-') + ' w10063=' + b4.wallets?.['10063'] + '->' + af.wallets?.['10063']);

// 5) 世界 BOSS 1787 门票
b4 = me(); got.length = 0;
const u1787 = await send(1787, { it: 3 });
af = await waitMe((p) => itemCount(p, 'I0020135') <= itemCount(b4, 'I0020135') - 1);
const f1787 = got.find((f) => f.id === 1787 && f.uuid === u1787);
ck('1787 扣 I0020135 -1', f1787?.code === 0 && (itemCount(af, 'I0020135') - itemCount(b4, 'I0020135')) === -1);
console.log('FRAME S2C_1787 hex=' + (f1787?.hex ?? '-') + ' I0020135=' + itemCount(b4, 'I0020135') + '->' + itemCount(af, 'I0020135'));

// 6) 团本 T_f1001 门票 (702 + 709)
b4 = me(); got.length = 0;
const u702 = await send(702, { mapId: 'T_f1001', pwd: '', join: 0, teamMode: 1, Magnification: 0 });
const rId = got.find((f) => f.id === 702 && f.uuid === u702)?.d?.roomId ?? '';
const u709 = await send(709, { mapId: 'T_f1001', roomId: rId });
af = await waitMe((p) => itemCount(p, 'I0020007') <= itemCount(b4, 'I0020007') - 4);
const f709 = got.find((f) => f.id === 709 && f.uuid === u709);
ck('709 T_f1001 扣 I0020007 -4', f709?.code === 0 && (itemCount(af, 'I0020007') - itemCount(b4, 'I0020007')) === -4);
console.log('709 T_f1001 I0020007=' + itemCount(b4, 'I0020007') + '->' + itemCount(af, 'I0020007'));

// 7) 钓鱼 669 鱼饵 (前3次免费, 第4次扣 10024 -1, 第5次拒)
b4 = me(); got.length = 0;
for (let i = 0; i < 4; i++) await send(669, { strValue: '1', strValue2: '0', intValue: 0 });
const u669Fail = await send(669, { strValue: '1', strValue2: '0', intValue: 0 });
af = await waitMe((p) => Number(p.wallets?.['10024'] ?? 0) < Number(b4.wallets?.['10024'] ?? 0));
const f669Fail = got.find((f) => f.id === 669 && f.uuid === u669Fail);
ck('669 第4次扣 10024 -1 且第5次缺饵被拒', (Number(af.wallets?.['10024'] ?? 0) - Number(b4.wallets?.['10024'] ?? 0)) === -1 && f669Fail?.code === -1);
console.log('669 w10024=' + b4.wallets?.['10024'] + '->' + af.wallets?.['10024'] + ' 5th_code=' + f669Fail?.code);

// 8) 西游 215 刷新扣绑金 10
b4 = me(); got.length = 0;
const u215 = await send(215, { str: 'Xy1003101' });
af = await waitMe((p) => p.money <= b4.money - 10);
const f215 = got.find((f) => f.id === 215 && f.uuid === u215);
ck('215 扣 money -10', f215?.code === 0 && (af.money - b4.money) === -10);
console.log('FRAME S2C_215 hex=' + (f215?.hex ?? '-') + ' money=' + b4.money + '->' + af.money);

ws.close();
const bad = checks.filter((c) => !c[1]);
for (const [n, ok, ex] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + n + (ex ? ' (' + ex + ')' : ''));
console.log('b20u-e2e ' + (checks.length - bad.length) + '/' + checks.length);
if (bad.length) process.exit(1);
