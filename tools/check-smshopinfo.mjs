// 第 154 轮探针：SMshopInfo 228/994/2031 + QDInfo 2131。
// unit: node --experimental-strip-types tools/check-smshopinfo.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-smshopinfo.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/shop/smshopinfo.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  ck('ZhanlingShopData >0', m.zhanlingRows().length > 0);
  ck('FuWenDuihuanData >0', m.fuwenRows().length > 0);
  ck('DiJingShopData >0', m.dijingRows().length > 0);
  const p228 = m.payload228(0, 1000000000);
  ck('228 limitlist >=1', p228.limitlist.length >= 1);
  ck('228 itemId 表主键', p228.limitlist[0].itemId.startsWith('ZL_'));
  ck('228 type 非 0', p228.limitlist.every((x) => x.type !== 0));
  ck('228 endTime 秒', p228.endTime === Math.floor(1000000000 / 1000) + 7 * 86400);
  ck('228 buyCount>0', p228.buyCount > 0 && p228.buyCount2 > 0);
  const p228v1 = m.payload228(1, 1000000000);
  ck('228 verNum=1 仍 >=1 行', p228v1.limitlist.length >= 1);
  const p994 = m.payload994(1, 1000000000);
  ck('994 limitlist >=1', p994.limitlist.length >= 1);
  ck('994 itemId 数字主键', p994.limitlist.every((x) => /^\d+$/.test(x.itemId)));
  ck('994 type 非 0', p994.limitlist.every((x) => x.type !== 0));
  const p2031 = m.payload2031(1000000000);
  ck('2031 limitlist >=1', p2031.limitlist.length >= 1);
  ck('2031 itemId 表主键', p2031.limitlist[0].itemId.startsWith('DJ_'));
  ck('2031 type 非 0', p2031.limitlist.every((x) => x.type !== 0));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS smshopinfo-unit' : 'FAIL smshopinfo-unit');
  process.exit(n === checks.length ? 0 : 1);
}

const TABLE = process.env.TABLE === 'old' ? 'old' : 'hot';
const DIR = TABLE === 'hot' ? 'proto/hot/' : 'proto/';
const PORT = Number(process.env.PORT ?? 9106);
const HOST = process.env.HOST ?? '127.0.0.1';
const WORLD = process.env.WORLD_FILE ?? 'server/data/world.json';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 228, 994, 2031, 2131]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15400, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL smshopinfo (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;

for (const [id, obj, keyPrefix] of [[228, { it: 0 }, 'ZL_'], [994, { strValue: 'x', intValue: 1 }, null], [2031, null, 'DJ_']]) {
  const u = await send(id, obj);
  const r = await waitF(() => resp(id, u));
  ck(id + ' 有回帧', !!r);
  if (r && TABLE === 'hot') {
    ck(id + ' code=0', r.code === 0);
    ck(id + ' limitlist >=1', Array.isArray(r.d?.limitlist) && r.d.limitlist.length >= 1);
    if (keyPrefix) ck(id + ' itemId 表主键', r.d.limitlist.every((x) => String(x.itemId || '').startsWith(keyPrefix)));
    ck(id + ' type 非 0', r.d.limitlist.every((x) => Number(x.type) !== 0));
    if (id === 228) ck('228 endTime 秒', Number(r.d?.endTime) > 1700000000 && Number(r.d?.endTime) < 2000000000);
  } else if (r) {
    ck(id + ' OLD 空 ack', r.code === 0 && r.bodyLen === 0);
  }
}

const u2131 = await send(2131, null);
const r2131 = await waitF(() => resp(2131, u2131));
ck('2131 有回帧', !!r2131);
if (r2131 && TABLE === 'hot') {
  ck('2131 code=0', r2131.code === 0);
  ck('2131 awards >=1', Array.isArray(r2131.d?.awards) && r2131.d.awards.length >= 1);
  ck('2131 leiJiAwards >=1', Array.isArray(r2131.d?.leiJiAwards) && r2131.d.leiJiAwards.length >= 1);
  ck('2131 loginDays>=1', Number(r2131.d?.loginDays) >= 1);
} else if (r2131) {
  ck('2131 OLD 空 ack', r2131.code === 0 && r2131.bodyLen === 0);
}

c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('checks ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS smshopinfo-' + TABLE : 'FAIL smshopinfo-' + TABLE);
process.exit(n === checks.length ? 0 : 1);
