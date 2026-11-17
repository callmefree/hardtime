// tools/check-newyear-activity.mjs — 第 148 轮 元旦/新春活动族 672/673/675/676/666/1666/995
// 用法：
//   node --experimental-strip-types tools/check-newyear-activity.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r148/world.json node tools/check-newyear-activity.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (UNIT) {
  const m = await import('../server/src/newyearactivity.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = () => ({ id: 'p1', items: [{ tempId: 'I0120001', count: 5000 }], money: 100000, gold: 10000, newyear: {} });

  ck('nyRows 元旦兑换非空', m.nyRows(4, false).length >= 1);
  ck('nyRows 元旦签到非空', m.nyRows(1, false).length >= 1);
  ck('nyRows 新春兑换非空', m.nyRows(4, true).length >= 1);
  ck('nyRows 新春签到非空', m.nyRows(1, true).length >= 1);
  ck('nyCoinId 元旦', m.nyCoinId(false) === 'I0120001');
  ck('nyCoinId 新春', m.nyCoinId(true) === 'I0120009');
  const now = Date.now();
  const end1 = m.nyEndMs(4, false, now);
  ck('nyEndMs 未来时间', end1 > now);
  ck('nyEndMs 过期顺延≤7天', end1 - now <= 7 * 86400000 + 1000);
  ck('nyEndMs 新春未来时间', m.nyEndMs(4, true, now) > now);

  const panel = m.nyPanelPayload(fake(), 4, false, now);
  ck('panel huodongdata 非空', Array.isArray(panel.huodongdata) && panel.huodongdata.length >= 1);
  const ids = new Set(m.nyRows(4, false).map((r) => String(r.id)));
  ck('panel 全为真实配置 id', panel.huodongdata.every((r) => ids.has(String(r.strValue))));
  ck('panel intValue 非负整数', panel.huodongdata.every((r) => Number.isInteger(r.intValue) && r.intValue >= 0));
  ck('panel ydcount = 已领总和', panel.ydcount === panel.huodongdata.reduce((n, r) => n + r.intValue, 0));
  ck('panel ydAllcount = 活动币', panel.ydAllcount === 5000);
  ck('panel hdEndTime 毫秒字符串', /^[0-9]+$/.test(panel.hdEndTime) && Number(panel.hdEndTime) > now);
  const p1 = fake();
  const c1 = m.nyClaim(p1, 4, false, '1', 1, now);
  ck('nyClaim 免费/低价档成功', c1.ok === true && c1.used === 1);
  ck('nyClaim 扣活动币 1', p1.items[0].count === 4999);
  const c2 = m.nyClaim(p1, 4, false, '1', 1, now);
  ck('nyClaim 同 id 二次累加', c2.ok && c2.used === 2);
  ck('nyClaim 未知 id 拒绝', m.nyClaim(p1, 4, false, '999999', 1, now).ok === false);
  const p2 = fake();
  const l1 = m.nyClaim(p2, 4, false, '2', 1, now);
  const l2 = m.nyClaim(p2, 4, false, '2', 1, now);
  ck('nyClaim 限购首次成功', l1.ok === true);
  ck('nyClaim 限购二次拒绝', l2.ok === false && l2.reason === 'limit');
  const p3 = fake();
  const z1 = m.nyClaim(p3, 8, false, '1', 1, now);
  ck('nyClaim 祝福免费档成功', z1.ok === true);
  const p4 = fake(); p4.money = 0;
  ck('nyClaim 钱不足拒绝', m.nyClaim(p4, 8, false, '2', 1, now).reason === 'money');
  const p5 = fake(); p5.items[0].count = 0;
  ck('nyClaim 活动币不足拒绝', m.nyClaim(p5, 4, false, '1', 1, now).reason === 'coin');
  ck('nyFishValid 元旦鱼店', m.nyFishValid('101101', false) === true);
  ck('nyFishValid TBC 鱼店', m.nyFishValid('101301', true) === true);
  ck('nyFishValid 未知拒绝', m.nyFishValid('nope', false) === false);
  const fw = m.nyFuwenPayload({ key: 'rune-x', value: 3 });
  ck('nyFuwenPayload key 回显', fw.strValue === 'rune-x');
  ck('nyFuwenPayload value>=1', fw.intValue4 === 3);
  const p6 = fake(); m.nyClaim(p6, 4, false, '1', 1, now); m.nyResetAll(p6);
  ck('nyResetAll 清空台账', Object.keys(p6.newyear).length === 0);
  let pass = 0;
  for (const [n, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS newyear-activity-unit' : 'FAIL newyear-activity-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 666, 672, 673, 675, 676, 995, 1666]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const anyResp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);

const a = client(14800);
await a.opened;
if (a.netError()) { console.log('FAIL newyear-activity (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
ck('登录包 code=0', !!a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0));

// —— 672 元旦兑换面板 ——
a.clear();
let u = await a.send(672, { it: 4 });
const f672 = await waitF(() => resp(a, 672, u));
ck('672 回包 code=0', !!f672);
if (TABLE === 'hot') {
  const d = f672?.d ?? {};
  ck('672 huodongdata 非空', Array.isArray(d.huodongdata) && d.huodongdata.length >= 1);
  ck('672 hdEndTime 未来毫秒', Number(d.hdEndTime) > Date.now() && String(d.hdEndTime).length >= 13);
  ck('672 已领计数非负', Number(d.ydcount) >= 0 && Number(d.ydAllcount) >= 0);
} else {
  ck('672 OLD 同 schema 正常解码', !!f672 && Array.isArray(f672.d?.huodongdata));
}

// —— 672 签到面板 ——
a.clear();
u = await a.send(672, { it: 1 });
const f672q = await waitF(() => resp(a, 672, u));
ck('672 签到 it=1 code=0', !!f672q);
if (TABLE === 'hot') ck('672 签到 huodongdata 非空', Array.isArray(f672q?.d?.huodongdata) && f672q.d.huodongdata.length >= 1);

// —— 673 领取（幂等：按当前台账计，允许已领累加）——
a.clear();
u = await a.send(673, { intValue: 4, strValue: '1', intValue2: 1 });
const f673 = await waitF(() => anyResp(a, 673, u));
ck('673 code=0', !!f673 && f673.code === 0);
ck('673 it=已领次数', Number(f673?.d?.it) >= 1);
a.clear();
u = await a.send(673, { intValue: 4, strValue: '999999', intValue2: 1 });
const f673bad = await waitF(() => anyResp(a, 673, u));
ck('673 未知 id 失败', !!f673bad && f673bad.code < 0);
a.clear();
u = await a.send(673, { intValue: 4, strValue: '2', intValue2: 1 });
const lim1 = await waitF(() => anyResp(a, 673, u));
u = await a.send(673, { intValue: 4, strValue: '2', intValue2: 1 });
const lim2 = await waitF(() => anyResp(a, 673, u));
ck('673 限购二次拒绝', !!lim2 && lim2.code < 0);

// —— 675 / 676 新春（HOT-only）——
a.clear();
u = await a.send(675, { it: 4 });
const f675 = await waitF(() => anyResp(a, 675, u));
ck('675 有回帧', !!f675);
if (TABLE === 'hot') {
  ck('675 code=0', f675.code === 0);
  ck('675 huodongdata 非空', Array.isArray(f675.d?.huodongdata) && f675.d.huodongdata.length >= 1);
} else ck('675 OLD 空 ack', f675.code === 0 && f675.bodyLen === 0);
a.clear();
u = await a.send(676, { intValue: 1, strValue: '1', intValue2: 1 });
const f676 = await waitF(() => anyResp(a, 676, u));
ck('676 有回帧', !!f676);
if (TABLE === 'hot') { ck('676 code=0', f676.code === 0); ck('676 it >=1', Number(f676.d?.it) >= 1); }
else ck('676 OLD 空 ack', f676.code === 0 && f676.bodyLen === 0);

// —— 666 / 1666 鱼店购买入口（无 resp 类型）——
a.clear();
u = await a.send(666, { intValue: 1, strValue: '101101', intValue2: 1 });
const f666 = await waitF(() => anyResp(a, 666, u));
ck('666 code=0 空帧', !!f666 && f666.code === 0 && f666.bodyLen === 0);
a.clear();
u = await a.send(1666, { intValue: 1, strValue: '101301', intValue2: 1 });
const f1666 = await waitF(() => anyResp(a, 1666, u));
ck('1666 有回帧', !!f1666);
if (TABLE === 'hot') ck('1666 code=0 空帧', f1666.code === 0 && f1666.bodyLen === 0);
else ck('1666 OLD 空 ack', f1666.code === 0 && f1666.bodyLen === 0);

// —— 995 符文福利 ——
a.clear();
u = await a.send(995, { key: 'rune-x', value: 2 });
const f995 = await waitF(() => anyResp(a, 995, u));
ck('995 有回帧', !!f995);
if (TABLE === 'hot') {
  ck('995 code=0', f995.code === 0);
  ck('995 strValue 回显 key', String(f995.d?.strValue) === 'rune-x');
  ck('995 intValue4 = qty', Number(f995.d?.intValue4) === 2);
} else ck('995 OLD 空 ack', f995.code === 0 && f995.bodyLen === 0);

ck('全程无 S2C_20 错误帧', !a.got.some((f) => f.id === 20 && f.code !== 0));

let pass = 0;
for (const [n, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' (' + TABLE + ')');
console.log(pass === checks.length ? 'PASS newyear-activity-' + TABLE : 'FAIL newyear-activity-' + TABLE);
a.ws.close();
process.exit(pass === checks.length ? 0 : 1);
