// tools/check-hecheng-e2e.mjs — 第216轮 1054 装备合成端到端探针。
// 用法：TABLE=hot PORT=9131 WORLD_FILE=/workspace/.tmp/r216/w-hc.json node tools/check-hecheng-e2e.mjs
// 覆盖：GM 发料 → 1054 真扣真发（S2C_10 材料增量 + 产物 addList + S2C_15 货币帧 + S2C_33）→ 落盘校验
//      → 超上限拒绝（synthesisCeiling / 材料不足）→ 0 次拒绝 → 未知配置拒绝。
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const TABLE = process.env.TABLE === 'hot' ? 'hot' : 'old';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9100);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const PROD = process.env.PROD_ID ?? 'I0090005';
const MAT = process.env.MAT_ID ?? 'I0030035';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
// 1054 只存在于热更协议表（old 表连 C2S_1054 请求类型都没有，客户端旧表发不出这个号）。
if (!msgmap.req['1054']) {
  console.log('HECHENG_E2E SKIP table=' + TABLE + ' reason=msgmap.req[1054] 不存在（该号仅热更表提供）');
  process.exit(0);
}
const base = JSON.parse(readFileSync(WORLD, 'utf8'));
const ME = base.players.find((p) => p.accountId === 'test1');
if (!ME) { console.log('FAIL hecheng-e2e (missing test1 in ' + WORLD + ')'); process.exit(1); }

const countOf = (p, tempId) => (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (Number(i.count) || 0), 0);
const money0 = Number(ME.money ?? 0);
const mat0 = countOf(ME, MAT);
const prod0 = countOf(ME, PROD);

const WATCH = new Set([3, 4, 9, 10, 11, 15, 33, 1054]);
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

const ws = new WebSocket('ws://' + HOST + ':' + PORT);
const got = [];
let seq = 9100;
const opened = new Promise((res) => { ws.on('open', () => res(true)); ws.on('error', () => res(false)); });
ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bytes: b.length, d });
});
const send = async (id, o, wait = 0) => { ws.send(frame(id, seq++, enc(id, o))); if (wait) await sleep(wait); };
const clear = () => { got.length = 0; };
const frames = (id) => got.filter((x) => x.id === id);
const waitFor = async (id, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const f = frames(id); if (f.length) return f[f.length - 1]; await sleep(40); }
  return null;
};

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const num = (v) => Number(v ?? 0);
const flat10 = (d) => [].concat(d?.addList ?? [], d?.delList ?? [], d?.uptList ?? []);

const up = await opened;
if (!up) { console.log('FAIL hecheng-e2e (cannot connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await send(1, { accId: 'test1' }, 0);
await send(3, { str: ME.id }, 0);
const f4 = await waitFor(4, 4000);
t('登录回 S2C_4 code=0', !!f4 && f4.code === 0, 'code=' + (f4 && f4.code));

const gm = async (cmd, ms = 2500) => { clear(); await send(9, { str: cmd }, 0); const f = await waitFor(9, ms); await sleep(80); return f; };

/* ---------- ① GM 发料 ---------- */
const g1 = await gm('addItem,' + MAT + ',200');
t('GM addItem ' + MAT + ' 回 9', !!g1, 'frame=' + JSON.stringify(g1 && { code: g1.code }));
const g2 = await gm('addDiamond,5000');
t('GM addDiamond 5000 回 9', !!g2, 'frame=' + JSON.stringify(g2 && { code: g2.code }));

/* ---------- ② 1054 合成 2 次 ---------- */
clear();
await send(1054, { intValue: 2, strValue: PROD }, 0);
const ack = await waitFor(1054, 3000);
t('1054 回 code=0', !!ack && ack.code === 0, 'code=' + (ack && ack.code));
await sleep(220);
const f10 = frames(10);
if (process.env.DEBUG10) console.log('DBG10 n=' + f10.length + ' ' + JSON.stringify(f10.map((f) => [f.bytes, f.d && Object.keys(f.d), f.d])));
const rows10 = f10.flatMap((f) => flat10(f.d));
const matRows = rows10.filter((r) => String(r.tempId) === MAT);
const matAfter = matRows.length ? Math.max(...matRows.map((r) => num(r.count))) : -1;
t('S2C_10 材料只剩 ' + (mat0 + 200 - 100), matAfter === mat0 + 200 - 100, 'rows=' + JSON.stringify(matRows));
const prodRows = rows10.filter((r) => String(r.tempId) === PROD);
const prodMax = prodRows.length ? Math.max(...prodRows.map((r) => num(r.count))) : -1;
t('S2C_10 产物 ' + PROD + ' 累积到 ' + (prod0 + 2), prodMax === prod0 + 2, 'rows=' + JSON.stringify(prodRows));
const moneyFrame = frames(15).flatMap((f) => f.d?.attrs ?? []).find((a) => num(a.key) === 10001);
t('S2C_15 货币帧 money = ' + (money0 + 5000 - 400), !!moneyFrame && String(moneyFrame.value) === String(money0 + 5000 - 400), JSON.stringify(moneyFrame));
// r381 Batch 19Y：S2C_33 是「获得经验」飘字（官服 it2 == MonsterData.exp），不再随入包下发。
t('S2C_33 不再随入包下发（语义已按官服修正）', frames(33).length === 0, 'n=' + frames(33).length);

/* ---------- ③ 落盘校验 ---------- */
await sleep(400);
const saved = JSON.parse(readFileSync(WORLD, 'utf8'));
const sp = saved.players.find((p) => p.id === ME.id);
t('存档 money = ' + (money0 + 5000 - 400), num(sp.money) === money0 + 5000 - 400, 'money=' + num(sp.money));
t('存档材料 = ' + (mat0 + 200 - 100), countOf(sp, MAT) === mat0 + 200 - 100, 'mat=' + countOf(sp, MAT));
t('存档产物 = ' + (prod0 + 2), countOf(sp, PROD) === prod0 + 2, 'prod=' + countOf(sp, PROD));

/* ---------- ④ 拒绝路径 ---------- */
clear();
await send(1054, { intValue: 999, strValue: PROD }, 0);
const over = await waitFor(1054, 2500);
t('超上限（999 > ceiling）时 1054 回 -1', !!over && over.code !== 0, 'code=' + (over && over.code));
t('拒绝时不发产物帧', frames(10).flatMap((f) => f.d?.addList ?? []).filter((r) => String(r.tempId) === PROD).length === 0);
clear();
await send(1054, { intValue: 0, strValue: PROD }, 0);
const zero = await waitFor(1054, 2500);
t('0 次合成被拒', !!zero && zero.code !== 0, 'code=' + (zero && zero.code));
clear();
await send(1054, { intValue: 1, strValue: 'I9999999' }, 0);
const unknown = await waitFor(1054, 2500);
t('未知配置被拒', !!unknown && unknown.code !== 0, 'code=' + (unknown && unknown.code));

ws.close();
await sleep(120);
console.log('HECHENG_E2E ' + (fail === 0 ? 'OK' : 'FAILED') + ' table=' + TABLE + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
