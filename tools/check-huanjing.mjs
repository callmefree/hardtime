// 第 159 轮探针：幻境副本 HuanJingFubenView 950 / 951。
// unit: node --experimental-strip-types tools/check-huanjing.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-huanjing.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const hj = await import('../server/src/modules/fuben_room/huanjing.ts');
  const cs = await import('../server/src/modules/shared/fuben/copyscene.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = hj.hjRows();
  ck('config rows >=100', rows.length >= 100);
  ck('all type=1', rows.every((r) => r.type === 1));
  ck('fhj10001 有行', rows.some((r) => r.mapId === 'fhj10001'));
  ck('floorOf fhj10001 =1', hj.hjFloorOf('fhj10001') === 1);
  ck('floorOf 未知 =1', hj.hjFloorOf('__NOPE__') === 1);
  const mv = hj.hjMonsterViews('fhj10001', 3);
  ck('3层 boss >=1', mv.length >= 1);
  ck('3层两个真实怪', mv.length === 2 && mv.every((m) => m.tId.startsWith('Hjfb_1_03')));
  ck('boss lv 数字', mv.every((m) => typeof m.lv === 'number' && m.lv > 0));
  ck('boss hp 数字', mv.every((m) => typeof m.hp === 'number' && m.hp > 0));
  const mvFallback = hj.hjMonsterViews('__NOPE__', 1);
  ck('未知图回退占位 >=1', mvFallback.length >= 1 && !!mvFallback[0].tId);
  const pay = hj.hjMonsterPayload('fhj10001', 3, 'p1');
  ck('payload bossInfo >=1', Array.isArray(pay.bossInfo) && pay.bossInfo.length >= 1);
  ck('payload leftime Number-able(ms)', Number.isFinite(Number(pay.leftime)) && Number(pay.leftime) >= 60000);
  ck('payload boxCount >=1', Number(pay.boxCount) >= 1);
  ck('payload ceng=3', pay.ceng === 3);
  ck('payload leaderId', pay.leaderId === 'p1');
  ck('payload allocationType', Number(pay.allocationType) === 4);
  ck('boss curHp 字符串', pay.bossInfo.every((m) => typeof m.curHp === 'string' && typeof m.maxHp === 'string'));

  const p = { id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, race: 1, sex: 1, mapId: 'fhj10001', items: [], skills: [], cards: {}, mounts: [] };
  const self = { player: p, px: 0, py: 0, monsters: new Map(), dead: false };
  const body = cs.copyViewBody(self, [self], { floor: 3, leaderId: 'p1' });
  ck('view players >=1', Array.isArray(body.players) && body.players.length >= 1);
  ck('view dis 等长', Array.isArray(body.dis) && body.dis.length === body.players.length);
  ck('view floor=3', body.floor === 3);
  ck('view leaderId', body.leaderId === 'p1');
  ck('view self first dis=1', body.dis[0] === 1);
  const pm = body.players[0].playerMsg;
  ck('view id 字符串', typeof pm.id === 'string' && pm.id === 'p1');
  ck('view lv 数字', typeof pm.lv === 'number');
  ck('view vocation 数字', typeof pm.vocation === 'number');
  ck('view touxiangId 字符串', typeof pm.touxiangId === 'string');
  ck('view touxiangKuangId 字符串', typeof pm.touxiangKuangId === 'string');
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS huanjing-unit' : 'FAIL huanjing-unit');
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
const WATCH = new Set([3, 20, 950, 951]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15900, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL huanjing (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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
if (TABLE === 'hot') {
  const u50 = await send(950, null);
  const r50 = await waitF(() => resp(950, u50));
  ck('950 回帧', !!r50);
  ck('950 code=0', !!r50 && r50.code === 0);
  ck('950 players>=1', !!r50 && Array.isArray(r50.d?.players) && r50.d.players.length >= 1);
  ck('950 dis 等长', !!r50 && Array.isArray(r50.d?.dis) && r50.d.dis.length === r50.d.players.length);
  ck('950 leaderId', !!r50 && r50.d.leaderId === hero.id);
  ck('950 floor>=1', !!r50 && Number(r50.d.floor) >= 1);
  ck('950 playerMsg 字段齐', !!r50 && r50.d.players.every((v) => typeof v.playerMsg?.id === 'string' && typeof v.playerMsg.lv === 'number' && typeof v.playerMsg.vocation === 'number' && typeof v.playerMsg.touxiangId === 'string' && typeof v.playerMsg.touxiangKuangId === 'string'));
  const u51 = await send(951, null);
  const r51 = await waitF(() => resp(951, u51));
  ck('951 回帧', !!r51);
  ck('951 code=0', !!r51 && r51.code === 0);
  ck('951 bossInfo>=1', !!r51 && Array.isArray(r51.d?.bossInfo) && r51.d.bossInfo.length >= 1);
  ck('951 leftime Number-able(ms)', !!r51 && Number.isFinite(Number(r51.d?.leftime)) && Number(r51.d.leftime) >= 60000);
  ck('951 boxCount>=1', !!r51 && Number(r51.d?.boxCount) >= 1);
  ck('951 leaderId', !!r51 && r51.d.leaderId === hero.id);
  ck('951 boss lv 数字', !!r51 && r51.d.bossInfo.every((m) => typeof m.lv === 'number' && m.lv > 0));
} else {
  for (const id of [950, 951]) {
    const u = await send(id, null);
    const r = await waitF(() => resp(id, u));
    ck(id + ' OLD 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
  }
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS huanjing ' + TABLE : 'FAIL huanjing ' + TABLE);
process.exit(allOk ? 0 : 1);
