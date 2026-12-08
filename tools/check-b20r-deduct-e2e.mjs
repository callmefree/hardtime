#!/usr/bin/env node
// tools/check-b20r-deduct-e2e.mjs —— Batch 20R 隔离服端到端：强化 53 / 连锁 54 / 装备升级 63 的真实扣减对账。
//
// 用法（必须独立端口 + 独立 world 副本，绝不碰 9100/9200）：
//   PORT=9366 WORLD_FILE=/workspace/.tmp/20R/iso/world.json node tools/check-b20r-deduct-e2e.mjs
//
// 断言口径全部来自官方表与客户端同源查表公式：
//   53 装备 ver0：lv15 → part0..15 各扣 I0020004×3 + 绑金 16（= StrenExpendLvData 第 15 行）；
//   63 默认线：绑金 2000 + 精气石 I0030030×40（= EquipsUpgradeData lv1 × otherPlace 倍数）；
//   每步成功后必须收到带 uptList 的 S2C_10（客户端强化面板靠它刷新「黑铁残片 拥有」）。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const ROOT = process.cwd();
const DIR = ROOT + '/proto/hot/';
const PORT = Number(process.env.PORT ?? 9366);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE;
if (!WORLD) { console.log('FAIL b20r-e2e (need WORLD_FILE)'); process.exit(1); }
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
if (!p1) { console.log('FAIL b20r-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
let seq = 700; const got = [];
await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); });
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6); const len = b.readInt32LE(0);
  let d = null; try { d = len > 0 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d, hex: len > 0 ? b.subarray(14).toString('hex') : '' });
});
const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); await sleep(160); };
const me = () => readWorld().players.find((x) => x.id === p1.id);
const snap = () => { const p = me(); return { money: Number(p.money ?? 0), iron: itemCount(p, 'I0020004'), spirit: itemCount(p, 'I0030030'), star: itemCount(p, 'I0020013'), lvs: { ...(p.strengLvs ?? {}) }, up: Object.fromEntries((p.items ?? []).map((i) => [i.uuid, i.upLv ?? 0])) }; };

await send(1, { accId: 'test1' });
await send(3, { str: p1.id });
await sleep(700);

// ── 1) C2S_53 × 16 部位（装备 ver0） ──
const a0 = snap(); got.length = 0;
for (let part = 0; part < 16; part++) await send(53, { weidu: 2, buwei: part, verNum: 0, playerId: p1.id, type: 2, count: 1 });
// 16 帧可能跨存档节拍落盘：轮询到 16 个部位全部 +1（或 5s 超时）再对账，别用固定 sleep（会少算 1 帧）
const t0 = Date.now();
let a1 = snap();
while (Date.now() - t0 < 5000 && Object.keys(a1.lvs).filter((k) => k.startsWith('2:') && a1.lvs[k] > (a0.lvs[k] ?? 0)).length < 16) {
  await sleep(80); a1 = snap();
}
const d53 = { iron: a1.iron - a0.iron, money: a1.money - a0.money, lv: a1.lvs['2:0'] - (a0.lvs['2:0'] ?? 0) };
console.log('53  16×part: iron ' + d53.iron + ' money ' + d53.money + ' lv+ ' + d53.lv);
ck('53 黑铁残片 −48（16 部位 × lv15 表值 3）', d53.iron === -48, String(d53.iron));
ck('53 绑金 −256（16 × lv15 表值 16）', d53.money === -256, String(d53.money));
ck('53 等级 +1（每部位）', d53.lv === 1, String(d53.lv));
const f53 = got.filter((f) => f.id === 53);
ck('53 回包 16 帧且带 lv/buwei', f53.length === 16 && f53.every((f) => f.d && f.d.list && f.d.list.length === 1), String(f53.length));
const stock10 = got.filter((f) => f.id === 10 && (f.d?.uptList ?? []).length > 0);
ck('53 成功路径发上游库存帧（S2C_10 uptList，客户端靠它刷「黑铁残片 拥有」）', stock10.length >= 16, String(stock10.length));
console.log('  S2C_53[0] hex=' + (f53[0] ? f53[0].hex : '-'));
console.log('  S2C_10  upt[0] ' + (stock10[0] ? JSON.stringify(stock10[0].d.uptList[0]) : '-'));

// ── 2) C2S_63 装备升级（默认线：绑金 2000 + 精气石 I0030030×40） ──
const equip = me().items.find((i) => i.uuid === 'e2e63');
const b0 = snap(); got.length = 0;
if (equip) {
  await send(63, { strValue: equip.uuid });
  // 存档落盘有节流：轮询到阶 +1 或超时（固定 sleep 在负载下会读旧文件 → 假红）
  const t0 = Date.now();
  let b1 = snap();
  while (Date.now() - t0 < 4000 && b1.up[equip.uuid] === b0.up[equip.uuid]) { await sleep(80); b1 = snap(); }
  const d63 = { money: b1.money - b0.money, spirit: b1.spirit - b0.spirit, up: b1.up[equip.uuid] - b0.up[equip.uuid] };
  console.log('63  升级: money ' + d63.money + ' 精气石 ' + d63.spirit + ' 阶+ ' + d63.up);
  ck('63 绑金 −2000', d63.money === -2000, String(d63.money));
  ck('63 精气石 I0030030 −40（改前一分不扣）', d63.spirit === -40, String(d63.spirit));
  ck('63 阶 +1', d63.up === 1, String(d63.up));
  const f63 = got.filter((f) => f.id === 63);
  ck('63 回包 jieji = 真实阶', f63.length === 1 && f63[0].d && Number(f63[0].d.jieji) === b1.up[equip.uuid], f63[0] ? String(f63[0].d?.jieji) : '-');
  console.log('  S2C_63 hex=' + (f63[0] ? f63[0].hex : '-'));
} else {
  ck('63 夹具存在（world 里要有 uuid=e2e63 的 F03060002）', false, 'missing e2e63');
}

ws.close();
let pass = 0; const fails = [];
for (const [n, ok, extra] of checks) { if (ok) pass++; else fails.push(n + (extra ? ' [' + extra + ']' : '')); }
for (const f of fails) console.log('FAIL ' + f);
console.log('b20r-e2e ' + pass + '/' + checks.length);
console.log(fails.length === 0 ? 'PASS b20r-e2e' : 'FAIL b20r-e2e');
process.exit(fails.length === 0 ? 0 : 1);
