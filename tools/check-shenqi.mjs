// 第 156 轮探针：神器 ShenQi 族 2071/2072/2077/2078/2079/2085/2086。
// unit: node --experimental-strip-types tools/check-shenqi.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-shenqi.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const sq = await import('../server/src/shenqi.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  ck('types>=8', sq.sqInfoPayload({ lv: 51 }).info.length >= 8);
  ck('realId 形态', sq.sqRealId('hl_001', 1) === 'hl_001001');
  ck('baseType 精确', sq.sqBaseType('hl_003') === 'hl_003');
  ck('baseType realId', sq.sqBaseType('hl_002005') === 'hl_002');
  const p = { lv: 51, money: 320000, gold: 10000 };
  const i0 = sq.sqInfoPayload(p);
  ck('2071 info 数组', Array.isArray(i0.info) && i0.info.length >= 8);
  ck('2071 每行 id/status/enable', i0.info.every((r) => r.id && Number.isInteger(r.status) && [0,1].includes(r.enable)));
  ck('2071 slots 数组', i0.info.every((r) => Array.isArray(r.slots) && r.slots.length >= 1));
  ck('2071 talents 数组', i0.info.every((r) => Array.isArray(r.talents) && r.talents.length >= 1));
  ck('2071 pifuInfo 有 enable 行', i0.info.every((r) => Array.isArray(r.pifuInfo) && r.pifuInfo.some((x) => x.enable === 1)));
  const first = i0.info[0].id;
  const op1 = sq.sqOperate(p, first, 1);
  ck('2072 激活 ok', op1.ok && op1.payload.info.find((r) => r.id === first).status === 1);
  const op2 = sq.sqOperate(p, first, 2);
  ck('2072 升级 lv+1', op2.ok && op2.payload.info.find((r) => r.id === first).level === 2);
  const op3 = sq.sqOperate(p, first, 3);
  ck('2072 突破 star+1', op3.ok && op3.payload.info.find((r) => r.id === first).starLv === 1);
  ck('2072 无效 op 失败', !sq.sqOperate(p, first, 99).ok);
  const t0 = sq.sqTalentReset(p, 'hl_001');
  ck('2077 回显 str', t0.str === 'hl_001');
  const t1 = sq.sqTalentUpgrade(p, 'hl_001', '12001001');
  ck('2078 回显 strValue/strValue2', t1.strValue === 'hl_001' && t1.strValue2 === '12001001');
  ck('2078 talent 落档', (p.shenqiTalent['12001001'] || 0) === 1);
  const core = sq.sqCorePayload(p);
  ck('2079 list 数组', Array.isArray(core.list));
  const skin = sq.sqPifuPayload(p, 'hl_001', 'PFID0002');
  ck('2085 id 与 info 对应', sq.sqInfoPayload(p).info.some((r) => r.id === skin.id));
  ck('2085 pifuInfo 有 enable', skin.pifuInfo.some((r) => r.enable === 1));
  ck('2085 皮肤落档', p.shenqiPifu['hl_001'] === 'PFID0002');
  const skin2 = sq.sqPifuPayload(p, 'hl_001', '');
  ck('2086 空皮肤回包完整', Array.isArray(skin2.pifuInfo) && skin2.pifuInfo.some((r) => r.enable === 1));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS shenqi-unit' : 'FAIL shenqi-unit');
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
const WATCH = new Set([3, 20, 2071, 2072, 2077, 2078, 2079, 2085, 2086]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15600, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL shenqi (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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

const u71 = await send(2071, null);
const r71 = await waitF(() => resp(2071, u71));
ck('2071 回帧', !!r71);
if (r71 && TABLE === 'hot') {
  ck('2071 code=0', r71.code === 0);
  ck('2071 info>=8', Array.isArray(r71.d?.info) && r71.d.info.length >= 8);
  ck('2071 每行字段完整', r71.d.info.every((r) => r.id && Number.isInteger(r.status) && Array.isArray(r.slots) && Array.isArray(r.talents) && Array.isArray(r.pifuInfo)));
  ck('2071 pifu enable 行', r71.d.info.every((r) => r.pifuInfo.some((x) => x.enable === 1)));
  const firstId = r71.d.info[0].id;
  const u72 = await send(2072, { intValue: 1, strValue: firstId });
  const r72 = await waitF(() => resp(2072, u72));
  ck('2072 激活回帧', !!r72 && r72.code === 0);
  ck('2072 info 同步', !!r72 && Array.isArray(r72.d?.info) && r72.d.info.some((r) => r.id === firstId && r.status === 1));
  const u77 = await send(2077, { str: 'hl_001' });
  const r77 = await waitF(() => resp(2077, u77));
  ck('2077 回帧 code=0', !!r77 && r77.code === 0);
  ck('2077 回显 str', r77?.d?.str === 'hl_001');
  const u78 = await send(2078, { strValue: 'hl_001', strValue2: '12001001' });
  const r78 = await waitF(() => resp(2078, u78));
  ck('2078 回帧 code=0', !!r78 && r78.code === 0);
  ck('2078 回显', r78?.d?.strValue === 'hl_001' && r78?.d?.strValue2 === '12001001');
  const u79 = await send(2079, null);
  const r79 = await waitF(() => resp(2079, u79));
  ck('2079 list 数组', !!r79 && r79.code === 0 && Array.isArray(r79.d?.list));
  const u85 = await send(2085, { strValue: '0', strValue2: 'PFID0001' });
  const r85 = await waitF(() => resp(2085, u85));
  ck('2085 回帧', !!r85 && r85.code === 0);
  ck('2085 id 在列表中', !!r85 && r71.d.info.some((r) => r.id === r85.d?.id));
  ck('2085 pifu enable 行', !!r85 && Array.isArray(r85.d?.pifuInfo) && r85.d.pifuInfo.some((x) => x.enable === 1));
  const u86 = await send(2086, { strValue: '0', strValue2: 'PFID0001' });
  const r86 = await waitF(() => resp(2086, u86));
  ck('2086 回帧', !!r86 && r86.code === 0);
  ck('2086 pifu enable 行', !!r86 && Array.isArray(r86.d?.pifuInfo) && r86.d.pifuInfo.some((x) => x.enable === 1));
} else if (r71) {
  ck('2071 OLD 空 ack', r71.code === 0 && r71.bodyLen === 0);
  const u72 = await send(2072, { intValue: 1, strValue: 'hl_001001' });
  const r72 = await waitF(() => resp(2072, u72));
  ck('2072 OLD 空 ack', !!r72 && r72.code === 0 && r72.bodyLen === 0);
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS shenqi ' + TABLE : 'FAIL shenqi ' + TABLE);
process.exit(allOk ? 0 : 1);
