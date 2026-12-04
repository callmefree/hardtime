// 第 150 轮探针：大使馆 DaShiGuan 481/482/483。
// 用法：node --experimental-strip-types tools/check-dashiguan.mjs --unit
//       TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r150/world.json node tools/check-dashiguan.mjs
//       TABLE=old PORT=9107 WORLD_FILE=/workspace/.tmp/r150/world-old.json node tools/check-dashiguan.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/activity/dashiguan.ts');
  const fake = { id: 'p1', vocation: 1, lv: 51, dashiguan: {} };
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const v0 = m.dgLvRows(0);
  const v1 = m.dgLvRows(1);
  ck('v0 行数 301', v0.length === 301);
  ck('v1 行数 301', v1.length === 301);
  ck('v0 id=1', v0.every((r) => r.id === '1'));
  ck('v1 id=2', v1.every((r) => r.id === '2'));
  ck('v0 lv 升序 0..300', v0[0].lv === 0 && v0[v0.length - 1].lv === 300);
  ck('v0 need lv0=2 lv1=20', v0.find((r) => r.lv === 0).need === 2 && v0.find((r) => r.lv === 1).need === 20);
  ck('maxLv 300', m.dgMaxLv(0) === 300 && m.dgMaxLv(1) === 300);
  ck('item contribution I0100001', m.dgItemContribution('I0100001', 0) === 1);
  ck('item contribution miss=0', m.dgItemContribution('MISS', 0) === 0);
  ck('open cond', m.dgOpenCond(0).condtion === 'lv');
  ck('shengwang need lv1=100', m.dgShengWangNeed(1) === 100);
  ck('dgDomate lv51 > 0', m.dgDomate(fake, 0) > 0);
  ck('dgDomate ver1 > ver0', m.dgDomate(fake, 1) > m.dgDomate(fake, 0));
  const st = m.dgState(fake, 0);
  ck('state 懒建', st.lv === 0 && st.domate === 0);
  ck('state 同对象', m.dgState(fake, 0) === st);
  const r1 = m.dgUpgrade(fake, { id: '1', type: 1, verNum: 0 });
  ck('481 首次升级 ok', r1.ok === true);
  ck('481 首次 lv=1', r1.payload.lv === 1);
  ck('481 typeLv >=80', r1.payload.typeLv >= 80);
  ck('481 playerId 回显', r1.payload.playerId === 'p1');
  ck('481 domate 增长', r1.payload.domate > fake.lv * 100);
  const r2 = m.dgUpgrade(fake, { id: '1', type: 1, verNum: 1, playerId: 'heroX' });
  ck('483 英雄独立升级 ok', r2.ok === true && r2.payload.lv === 1);
  ck('483 playerId 原样回显', r2.payload.playerId === 'heroX');
  ck('483 不影响 481 等级', m.dgState(fake, 0).lv === 1);
  const ml = m.dgMingWangList(fake);
  ck('482 mingwang >=1', ml.mingwang.length >= 1);
  ck('482 含 type2/3', ml.mingwang.some((r) => r.type === 2) && ml.mingwang.some((r) => r.type === 3));
  ck('482 行 id 非空', ml.mingwang.every((r) => !!r.id));
  // 满级失败路径
  m.dgState(fake, 0).lv = 300;
  const rmax = m.dgUpgrade(fake, { id: '1', type: 1, verNum: 0 });
  ck('满级拒绝', rmax.ok === false && rmax.reason === 'max');
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS dashiguan-unit' : 'FAIL dashiguan-unit');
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
const hero = JSON.parse(readFileSync(WORLD, 'utf8')).players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 20, 481, 482, 483]);

const c = {
  ws: new WebSocket('ws://' + HOST + ':' + PORT),
  seq: 15000, got: [], netError: false,
};
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL dashiguan (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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

// 481 连续升级两次（双表都可用）；断言按登录时的当前等级做相对增量，保证可重复跑。
const lv0 = Number(hero.dashiguan?.['0']?.lv ?? 0);
const b481a = TABLE === 'old' ? { id: '1', type: 1, ItemId: null } : { id: '1', type: 1, ItemId: null, verNum: 0 };
const u481a = await send(481, b481a);
const r481a = await waitF(() => resp(481, u481a));
ck('481 首次有回帧', !!r481a);
if (r481a) {
  ck('481 首次 code=0', r481a.code === 0);
  ck('481 首帧 id=1', String(r481a.d?.id) === '1');
  ck('481 首帧 lv=当前+1', Number(r481a.d?.lv) === lv0 + 1);
  ck('481 首帧 domate>0', Number(r481a.d?.domate) > 0);
  if (TABLE === 'old') ck('481 OLD 仅三字段', Object.keys(r481a.d || {}).every((k) => ['id', 'lv', 'domate'].includes(k)));
  else ck('481 HOT 含 playerId', typeof r481a.d?.playerId === 'string');
}
const u481b = await send(481, b481a);
const r481b = await waitF(() => resp(481, u481b));
ck('481 二次升级 code=0', !!r481b && r481b.code === 0 && Number(r481b.d?.lv) === lv0 + 2);

// 482 / 483 仅 HOT
if (TABLE === 'hot') {
  const u482 = await send(482, null);
  const r482 = await waitF(() => resp(482, u482));
  ck('482 有回帧', !!r482);
  if (r482) {
    ck('482 code=0', r482.code === 0);
    ck('482 mingwang >=1', Array.isArray(r482.d?.mingwang) && r482.d.mingwang.length >= 1);
    ck('482 type2/3', r482.d?.mingwang?.some((x) => x.type === 2) && r482.d?.mingwang?.some((x) => x.type === 3));
  }
  const lv1 = Number(hero.dashiguan?.['1']?.lv ?? 0);
  const u483 = await send(483, { id: '2', type: 3, ItemId: null, verNum: 1, playerId: 'hero-echo' });
  const r483 = await waitF(() => resp(483, u483));
  ck('483 有回帧', !!r483);
  if (r483) {
    ck('483 code=0', r483.code === 0);
    ck('483 playerId 原样回显', r483.d?.playerId === 'hero-echo');
    ck('483 lv=当前+1', Number(r483.d?.lv) === lv1 + 1);
  }
} else {
  const u482 = await send(482, null);
  const r482 = await waitF(() => resp(482, u482));
  ck('482 OLD 空 ack', !!r482 && r482.code === 0 && r482.bodyLen === 0);
  const u483 = await send(483, { id: '2', type: 3, ItemId: null });
  const r483 = await waitF(() => resp(483, u483));
  ck('483 OLD 空 ack', !!r483 && r483.code === 0 && r483.bodyLen === 0);
}

ck('无错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' (' + TABLE + ')');
console.log(n === checks.length ? 'PASS dashiguan-' + TABLE : 'FAIL dashiguan-' + TABLE);
c.ws.close();
process.exit(n === checks.length ? 0 : 1);
