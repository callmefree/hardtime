// 第 158 轮探针：组队副本木桩 TeamFubenMuZhuang 1076/1077/1078。
// unit: node --experimental-strip-types tools/check-muzhuang.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-muzhuang.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const fr = await import('../server/src/modules/fuben_room/fubenroom.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = { id: 'p1', accountId: 'test1', lv: 51, name: 'n', vocation: 1, race: 1, sex: 1, items: [], skills: [], cards: {}, mounts: [] };
  fr.mjReset();
  const b0 = fr.mzTeamPayload(p);
  ck('payload playerInfo>=1', Array.isArray(b0.playerInfo) && b0.playerInfo.length >= 1);
  ck('payload leaderId', b0.leaderId === 'p1');
  ck('payload time 300', b0.time === '300');
  ck('payload mzId 空', b0.mzId === '');
  const v0 = b0.playerInfo[0].playerMsg;
  ck('playerMsg id 字符串', typeof v0.id === 'string' && v0.id.length > 0);
  ck('playerMsg lv 数字', typeof v0.lv === 'number' && v0.lv > 0);
  ck('playerMsg vocation 数字', typeof v0.vocation === 'number' && v0.vocation > 0);
  ck('playerMsg touxiangId 字符串', typeof v0.touxiangId === 'string');
  ck('playerMsg touxiangKuangId 字符串', typeof v0.touxiangKuangId === 'string');
  const partner = (await import('../server/src/modules/shared/room/rooms.ts')).partnerCatalog()[0];
  ck('partner 存在', !!partner?.gid);
  ck('mzAdd 合法', fr.mzAdd(p, partner.gid) === true);
  ck('mzAdd 幂等', fr.mzAdd(p, partner.gid) === true && fr.mzTeamPayload(p).playerInfo.length === 2);
  ck('mzAdd 非法', fr.mzAdd(p, '__NOPE__') === false);
  fr.mzStart(p, 'S_CSMZ001');
  const b1 = fr.mzTeamPayload(p);
  ck('mzStart mzId', b1.mzId === 'S_CSMZ001');
  ck('mzStart time 秒', /^\d+$/.test(b1.time) && Number(b1.time) <= 2);
  ck('mzRemove 合法', fr.mzRemove(p, partner.gid) === true);
  ck('mzRemove 清空', fr.mzRemove(p, partner.gid) === false);
  const b2 = fr.mzTeamPayload(p);
  ck('mzRemove time 归零', b2.time === '300' && b2.mzId === '');
  ck('mzRemove playerInfo 回到1', b2.playerInfo.length === 1);
  fr.mjReset();
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS muzhuang-unit' : 'FAIL muzhuang-unit');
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
const WATCH = new Set([3, 20, 1076, 1077, 1078]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 15800, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL muzhuang (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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
  const u78 = await send(1078, { it: 5 });
  const r78 = await waitF(() => resp(1078, u78));
  ck('1078 回帧', !!r78);
  ck('1078 code=0', !!r78 && r78.code === 0);
  ck('1078 playerInfo>=1', !!r78 && Array.isArray(r78.d?.playerInfo) && r78.d.playerInfo.length >= 1);
  ck('1078 leaderId=hero', !!r78 && r78.d.leaderId === hero.id);
  ck('1078 time 毫秒字符串', !!r78 && /^\d+$/.test(r78.d?.time ?? '') && Number(r78.d.time) >= 0 && Number(r78.d.time) <= 3600);
  ck('1078 playerMsg 字段齐', !!r78 && r78.d.playerInfo.every((v) => typeof v.playerMsg?.id === 'string' && typeof v.playerMsg.lv === 'number' && typeof v.playerMsg.vocation === 'number' && typeof v.playerMsg.touxiangId === 'string'));
  const u76 = await send(1076, { str: 'S_CSMZ001' });
  const r76 = await waitF(() => resp(1076, u76));
  ck('1076 空 ack code=0', !!r76 && r76.code === 0 && r76.bodyLen === 0);
  const u78b = await send(1078, { it: 5 });
  const r78b = await waitF(() => resp(1078, u78b));
  ck('1078 mzId=S_CSMZ001', !!r78b && r78b.d?.mzId === 'S_CSMZ001');
  ck('1078 time 已启动', !!r78b && Number(r78b.d?.time ?? -1) <= 2);
  const u77 = await send(1077, { str: 'S_CSMZ001' });
  const r77 = await waitF(() => resp(1077, u77));
  ck('1077 空 ack code=0', !!r77 && r77.code === 0 && r77.bodyLen === 0);
  const u78c = await send(1078, { it: 5 });
  const r78c = await waitF(() => resp(1078, u78c));
  ck('1078 mzId 已清', !!r78c && r78c.d?.mzId === '');
  ck('1078 time 复位', !!r78c && r78c.d?.time === '300');
} else {
  for (const [id, o] of [[1076, { str: 'S_CSMZ001' }], [1077, { str: 'S_CSMZ001' }], [1078, { it: 5 }]]) {
    const u = await send(id, o);
    const r = await waitF(() => resp(id, u));
    ck(id + ' OLD 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
  }
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS muzhuang ' + TABLE : 'FAIL muzhuang ' + TABLE);
process.exit(allOk ? 0 : 1);
