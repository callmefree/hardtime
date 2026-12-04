// 第 163 轮探针：210 界面传送 / 211 踩点传送 / 103 装备信息显隐。
// unit: node --experimental-strip-types tools/check-transferinfo.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-transferinfo.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const maps = await import('../server/src/core/maps.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const t = maps.loadMapTransfers();
  ck('传送表至少 40 行', t.size >= 40);
  ck('键是 mapId|id 复合键', [...t.keys()].every((k) => k.includes('|')));
  const r1 = maps.getTransfer('m1001', '1');
  ck('m1001#1 解析正确', !!r1 && r1.currX === 23 && r1.currY === 45 && r1.targetId === 'm1003' && r1.targetX === 158 && r1.targetY === 7);
  ck('m1001#1 类型为 0', !!r1 && r1.type === 0);
  ck('复合键不串图（m1004#1 不是 m1001#1）', maps.getTransfer('m1004', '1') !== r1);
  ck('未知 id 返回 undefined', maps.getTransfer('m1001', '9999') === undefined);
  ck('未知图返回 undefined', maps.getTransfer('mzzz', '1') === undefined);
  ck('所有目标图都存在', [...t.values()].every((v) => !!maps.getMap(v.targetId)));
  ck('坐标都是正数', [...t.values()].every((v) => v.targetX > 0 && v.targetY > 0));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS transferinfo-unit' : 'FAIL transferinfo-unit');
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
const WATCH = new Set([3, 20, 103, 201, 210, 211]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16300, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL transferinfo (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const n201 = () => c.got.filter((f) => f.id === 201).length;
const last201 = () => { const a = c.got.filter((f) => f.id === 201); return a.length ? a[a.length - 1] : null; };
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
// 归一化起点：先回 m1001 出生点，保证本轮幂等
const u0 = await send(201, { strValue: 'm1001', intValue: 0, intValue2: 0 });
await waitF(() => resp(201, u0));
c.got.length = 0;
if (TABLE === 'hot') {
  const u211 = await send(211, { strValue: 'm1001', strValue2: '1' });
  const m1 = await waitF(() => resp(211, u211));
  ck('211 回 ack 同 uuid code=0', !!m1 && m1.code === 0);
  const t1 = await waitF(() => last201());
  ck('211 触发 S2C_201 换图', !!t1 && t1.code === 0 && t1.d?.mapId === 'm1003');
  ck('211 落点 x=158', Number(t1?.d?.x) === 158);
  ck('211 落点 y=7', Number(t1?.d?.y) === 7);
  const before = n201();
  const u211b = await send(211, { strValue: 'm1001', strValue2: '1' });
  const m2 = await waitF(() => resp(211, u211b));
  ck('重复踩点回 ack code=0', !!m2 && m2.code === 0);
  await sleep(300);
  ck('重复踩点不再发 201（防回环）', n201() === before);
  const u210 = await send(210, { currMapId: 'm1004', transferId: '3', bossId: '' });
  const m3 = await waitF(() => resp(210, u210));
  ck('210 回 ack 同 uuid code=0', !!m3 && m3.code === 0);
  const t2 = await waitF(() => last201());
  ck('210 触发换图到 m1003', !!t2 && t2.d?.mapId === 'm1003');
  ck('210 落点 110,6', Number(t2?.d?.x) === 110 && Number(t2?.d?.y) === 6);
  const before2 = n201();
  const u210e = await send(210, { currMapId: 'm1004', transferId: '', bossId: '' });
  const m4 = await waitF(() => resp(210, u210e));
  ck('210 空 transferId 只 ack', !!m4 && m4.code === 0);
  await sleep(250);
  ck('210 空 transferId 不换图', n201() === before2);
  const u210x = await send(210, { currMapId: 'm1004', transferId: 'zzz', bossId: '' });
  const m5 = await waitF(() => resp(210, u210x));
  ck('210 未知 transferId 只 ack', !!m5 && m5.code === 0);
  await sleep(250);
  ck('210 未知 transferId 不换图', n201() === before2);
  const u211x = await send(211, { strValue: 'mzzz', strValue2: '1' });
  const m6 = await waitF(() => resp(211, u211x));
  ck('211 未知图只 ack', !!m6 && m6.code === 0);
  await sleep(250);
  ck('211 未知图不换图', n201() === before2);
  // r321 Stage 0：世界地图 C2S_210 直接传目标公共图 mapId；禁止直传副本/公会Boss，且 211 不走直传
  await send(201, { strValue: 'm1001', intValue: 50, intValue2: 29 });
  await waitF(() => last201()?.d?.mapId === 'm1001');
  const beforeWorld = n201();
  const u210w = await send(210, { currMapId: 'm1001', transferId: 'm1003', bossId: '' });
  const mWorld = await waitF(() => resp(210, u210w));
  ck('210 世界地图传 m1003 回 ack code=0', !!mWorld && mWorld.code === 0);
  const tWorld = await waitF(() => n201() > beforeWorld ? last201() : null);
  ck('210 世界地图触发 S2C_201 到 m1003(inPoints 147,22)', !!tWorld && tWorld.d?.mapId === 'm1003' && Number(tWorld.d?.x) === 147 && Number(tWorld.d?.y) === 22);
  const afterWorld = n201();
  for (const blocked of ['f1001', 'fbp001', 'T_f1001']) {
    const ub = await send(210, { currMapId: 'm1003', transferId: blocked, bossId: '' });
    const mb = await waitF(() => resp(210, ub));
    ck('210 禁止直传受限图 ' + blocked + ' 只 ack 不换图', !!mb && mb.code === 0);
  }
  const u211d = await send(211, { strValue: 'm1003', strValue2: 'm1001' });
  const m211d = await waitF(() => resp(211, u211d));
  await sleep(250);
  ck('211 禁止直传 mapId 只 ack 不换图', !!m211d && m211d.code === 0 && n201() === afterWorld);
  const u103a = await send(103, { it1: 0, it2: -1 });
  const r103a = await waitF(() => resp(103, u103a));
  ck('103 读请求回 IntMsg', !!r103a && r103a.code === 0 && (r103a.d?.it === 0 || r103a.d?.it === 1));
  const u103b = await send(103, { it1: 1, it2: 1 });
  const r103b = await waitF(() => resp(103, u103b));
  ck('103 打开变成 1', !!r103b && r103b.d?.it === 1);
  const u103c = await send(103, { it1: 0, it2: -1 });
  const r103c = await waitF(() => resp(103, u103c));
  ck('103 读回持久值 1', !!r103c && r103c.d?.it === 1);
  const u103d = await send(103, { it1: 1, it2: 0 });
  const r103d = await waitF(() => resp(103, u103d));
  ck('103 关闭变成 0', !!r103d && r103d.d?.it === 0);
  const u103e = await send(103, { it1: 0, it2: -1 });
  const r103e = await waitF(() => resp(103, u103e));
  ck('103 再读回 0', !!r103e && r103e.d?.it === 0);
} else {
  const u211 = await send(211, { strValue: 'm1001', strValue2: '1' });
  const m1 = await waitF(() => resp(211, u211));
  ck('旧表 211 仍可换图 code=0', !!m1 && m1.code === 0);
  await waitF(() => last201());
  ck('旧表 211 触发 201', n201() >= 1);
  const u103 = await send(103, { it1: 0, it2: -1 });
  const m2 = await waitF(() => resp(103, u103));
  ck('旧表 103 空 ack', !!m2 && m2.code === 0 && m2.bodyLen === 0);
}
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + TABLE + ' ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS transferinfo' : 'FAIL transferinfo');
try { c.ws.close(); } catch { /* ignore */ }
process.exit(n === checks.length ? 0 : 1);
