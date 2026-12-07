// 第 164 轮探针：70 装备对比（EquipCompareRole）。
// unit: node --experimental-strip-types tools/check-equipcompare.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-equipcompare.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const pv = await import('../server/src/core/playerview.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', accountId: 'a1', name: '甲', lv: 51, race: 1, vocation: 1, sex: 1, items: [], skills: [], cards: {}, mounts: [] };
  const v = pv.viewPlayerOf(fake);
  ck('viewPlayerOf 产出 playerMsg', !!v.playerMsg && v.playerMsg.id === 'p1');
  ck('空背包 equipList 是数组', Array.isArray(v.equipList));
  ck('空背包 cpEquipList 是数组', Array.isArray(v.cpEquipList));
  ck('currEquipUse=2 与 equipList 对齐', v.currEquipUse === 2);
  const fake2 = { ...fake, items: [
    { uuid: 'u1', tempId: 'I0000001', count: 1, bag: 2, slot: 1 },
    { uuid: 'u2', tempId: 'I0000002', count: 1, bag: 3, slot: 2 },
  ] };
  const v2 = pv.viewPlayerOf(fake2);
  // r369 Batch 19E：ViewPlayer 两张装备页改成官服口径「定长 16、下标 = 槽位」（19A §6）。
  // 旧断言写的是稀疏数组（length===1 且 [0] 是那件），改口径后按槽位比。
  ck('冒险页装备按槽位展开成定长 16（下标 1 = bag2 那件）', v2.equipList.length === 16 && v2.equipList[1].tempId === 'I0000001');
  ck('挑战页装备按槽位展开成定长 16（下标 2 = bag3 那件）', v2.cpEquipList.length === 16 && v2.cpEquipList[2].tempId === 'I0000002');
  ck('装备行带 uuid 与 slot', v2.equipList[1].uuid === 'u1' && v2.equipList[1].currIndexY === 1);
  ck('装备行 mainAttr 是数组', Array.isArray(v2.equipList[1].mainAttr));
  let n = 0;
  for (const [k, x] of checks) { n += x ? 1 : 0; console.log((x ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS equipcompare-unit' : 'FAIL equipcompare-unit');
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
const hero2 = world.players.find((p) => p.accountId === 'test2');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 20, 70]);
const mk = async () => {
  const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16400 + Math.floor(Math.random() * 1000), got: [], netError: false };
  await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
  c.ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
    c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
  });
  c.send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
  return c;
};
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const A = await mk();
if (A.netError) { console.log('FAIL equipcompare (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
await A.send(1, { accId: 'test1' });
const ul = await A.send(3, { str: hero.id });
await waitF(() => A.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!A.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
if (TABLE === 'hot') {
  const u70 = await A.send(70, { str: 'I0120015' });
  const r70 = await waitF(() => A.got.find((f) => f.id === 70 && f.uuid === u70));
  ck('70 回帧同 uuid code=0', !!r70 && r70.code === 0);
  const list = r70?.d?.viewPlayer ?? [];
  ck('viewPlayer 至少 1 条（含本人）', list.length >= 1);
  ck('本人 id 在列表里', list.some((x) => x.playerMsg?.id === hero.id));
  ck('每条都有 playerMsg', list.every((x) => !!x.playerMsg && typeof x.playerMsg.id === 'string'));
  ck('每条 equipList 非 undefined 且 >=1 行', list.every((x) => Array.isArray(x.equipList) && x.equipList.length >= 1));
  ck('每条 cpEquipList 非 undefined 且 >=1 行', list.every((x) => Array.isArray(x.cpEquipList) && x.cpEquipList.length >= 1));
  ck('每条 currEquipUse=2', list.every((x) => Number(x.currEquipUse) === 2));
  ck('playerMsg 带职业与等级', list.every((x) => Number(x.playerMsg.vocation) >= 0 && Number(x.playerMsg.lv) >= 1));
  // 第二个在线连接：候选人应 >=2（验证跨连接在列）
  const B = await mk();
  await B.send(1, { accId: 'test2' });
  const ub = await B.send(3, { str: hero2.id });
  await waitF(() => B.got.some((f) => f.id === 3 && f.uuid === ub));
  const u70b = await A.send(70, { str: 'I0120015' });
  const r70b = await waitF(() => A.got.find((f) => f.id === 70 && f.uuid === u70b));
  const list2 = r70b?.d?.viewPlayer ?? [];
  ck('两个在线连接时 candidates>=2', list2.length >= 2);
  ck('候选人不重复', new Set(list2.map((x) => x.playerMsg?.id)).size === list2.length);
  try { B.ws.close(); } catch { /* ignore */ }
} else {
  const u70 = await A.send(70, { str: 'I0120015' });
  const r70 = await waitF(() => A.got.find((f) => f.id === 70 && f.uuid === u70));
  ck('旧表 70 空 ack', !!r70 && r70.code === 0 && r70.bodyLen === 0);
}
let n = 0;
for (const [k, x] of checks) { n += x ? 1 : 0; console.log((x ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + TABLE + ' ' + n + '/' + checks.length);
console.log(n === checks.length ? 'PASS equipcompare' : 'FAIL equipcompare');
try { A.ws.close(); } catch { /* ignore */ }
process.exit(n === checks.length ? 0 : 1);
