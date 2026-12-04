// tools/check-jobskin.mjs - 第 180 轮 职业皮肤引导 934 / 935 / 936 验证
// 用法：
//   node tools/check-jobskin.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r180/world.json node tools/check-jobskin.mjs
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
  const { skinRows, introPayload, panelPush, markConfirm, loginPushes } = await import('../server/src/modules/skill_talent/jobskin.ts');
  const fakePlayer = (vocation) => ({ id: 'p-' + vocation, name: 'p', lv: 52, vocation, items: [] });
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows8 = skinRows(8);
  ck('job8 皮肤 2 行', rows8.length === 2);
  ck('job8 id 命中 pifu_015/016', rows8.some((r) => r.id === 'pifu_015') && rows8.some((r) => r.id === 'pifu_016'));
  ck('job8 spine 非空', rows8.every((r) => typeof r.spine === 'string' && r.spine.length > 0));
  ck('job8 giftId 512/513', rows8.some((r) => r.giftId === 512) && rows8.some((r) => r.giftId === 513));
  ck('job9 无行不抛', Array.isArray(skinRows(9)) && skinRows(9).length === 0);
  ck('job10 无行不抛', Array.isArray(skinRows(10)) && skinRows(10).length === 0);
  ck('934 which=1 载荷', JSON.stringify(introPayload(1)) === '{"it1":1,"it2":0,"it3":0}');
  ck('934 which=2 载荷', JSON.stringify(introPayload(2)) === '{"it1":0,"it2":1,"it3":0}');
  ck('934 零帧', JSON.stringify(introPayload(0)) === '{"it1":0,"it2":0,"it3":0}');
  ck('935 push 载荷 1', panelPush(true).it === 1);
  ck('935 静默载荷 0', panelPush(false).it === 0);
  ck('非目标职业不推', loginPushes(fakePlayer(1)).length === 0);
  const p8 = fakePlayer(8);
  let q = loginPushes(p8);
  ck('job8 首推 934 it1', q.length === 1 && q[0].id === 934 && q[0].body.it1 === 1 && q[0].body.it3 === 0);
  ck('markConfirm 934:1 生效', markConfirm(p8, '934:1') === true && p8.jobSkinSel['934:1'] === true);
  ck('markConfirm 幂等', markConfirm(p8, '934:1') === false);
  q = loginPushes(p8);
  ck('job8 次推 934 it2', q.length === 1 && q[0].id === 934 && q[0].body.it2 === 1 && q[0].body.it1 === 0);
  markConfirm(p8, '934:2');
  ck('job8 两次确认后不推', loginPushes(p8).length === 0);
  const p9 = fakePlayer(9);
  ck('job9 推 935', JSON.stringify(loginPushes(p9)) === '[{"id":935,"body":{"it":1}}]');
  markConfirm(p9, '935');
  ck('job9 确认后不推', loginPushes(p9).length === 0);
  const p10 = fakePlayer(10);
  ck('job10 推 936', JSON.stringify(loginPushes(p10)) === '[{"id":936,"body":{"it":1}}]');
  markConfirm(p10, '936');
  ck('job10 确认后不推', loginPushes(p10).length === 0);
  ck('无 player 不推', loginPushes(undefined).length === 0);
  ck('无 player 确认返回 false', markConfirm(undefined, '935') === false);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS jobskin-unit' : 'FAIL jobskin-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const find = (acc) => world.players.find((p) => p.accountId === acc);
const hero = find('test1');
const hero9 = find('jobskin9');
const hero10 = find('jobskin10');
if (!hero) { console.log('FAIL jobskin (fixture missing test1 in ' + WORLD + ')'); process.exit(1); }
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 4, 20, 934, 935, 936]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 4400; let netError = false;
  const got = [];
  let resolveOpen; const opened = new Promise((r) => { resolveOpen = r; });
  ws.on('open', () => resolveOpen());
  ws.on('error', () => { netError = true; resolveOpen(); });
  ws.on('message', (raw) => {
    const b = Buffer.from(raw); const id = b.readUInt16LE(6);
    if (!WATCH.has(id)) return;
    let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch (e) { d = null; }
    got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), d });
  });
  const send = async (id, o) => { const u = seq++; ws.send(frame(id, u, enc(id, o))); return u; };
  return { ws, send, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const waitPush = async (c, id, minIdx, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hits = c.got.filter((f, i) => i >= minIdx && f.id === id && f.uuid === 0);
    if (hits.length) return hits[0];
    await sleep(40);
  }
  return null;
};
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

async function login(acc, playerId) {
  const c = client();
  await c.opened;
  if (c.netError()) throw new Error('ws connect error ' + HOST + ':' + PORT);
  const u1 = await c.send(1, { accId: acc });
  const auth = await waitF(() => c.got.find((f) => f.id === 1 && f.uuid === u1));
  if (auth?.code !== 0) throw new Error('login failed for ' + acc);
  const before = c.got.length;
  await c.send(3, { str: playerId });
  await waitF(() => c.got.find((f, i) => i >= before && f.id === 3));
  await sleep(400);
  return c;
}

if (!hero9 || !hero10) {
  const cReal = await login('test1', hero.id);
  const u7 = await cReal.send(934, { it: 7 });
  const e934 = await waitF(() => cReal.got.find((f) => f.id === 20 && f.code === -1));
  ck('真实 fixture 934 非法 it 回 S2C_20', !!e934 && !cReal.got.some((f) => f.id === 934 && f.uuid === u7));
  for (const id of [935, 936]) {
    const uu = await cReal.send(id, { it: 1 });
    const rr = await waitF(() => cReal.got.find((f) => f.id === id && f.uuid === uu));
    ck('真实 fixture ' + id + ' 回零帧 it=0', rr?.code === 0 && rr?.d?.it === 0);
  }
  cReal.ws.close();
  const passReal = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('e2e ' + passReal + '/' + checks.length + ' real');
  console.log(passReal === checks.length ? 'PASS jobskin real' : 'FAIL jobskin real');
  process.exit(passReal === checks.length ? 0 : 1);
}

if (TABLE === 'old') {
  const cOld = await login('test1', hero.id);
  ck('OLD 登录不推 934/935/936', !cOld.got.some((f) => [934, 935, 936].includes(f.id) && f.uuid === 0));
  for (const id of [934, 935, 936]) {
    const uu = await cOld.send(id, { it: 1 });
    const rr = await waitF(() => cOld.got.find((f) => f.id === id && f.uuid === uu));
    ck('OLD ' + id + ' 空 ack code=0', rr?.code === 0 && !rr?.d);
  }
  ck('OLD 无 S2C_20 错误帧', !cOld.got.some((f) => f.id === 20 && f.code === -1));
  cOld.ws.close();
  const passOld = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('e2e ' + passOld + '/' + checks.length + ' old');
  console.log(passOld === checks.length ? 'PASS jobskin old' : 'FAIL jobskin old');
  process.exit(passOld === checks.length ? 0 : 1);
}

let c = await login('test1', hero.id);
let p = await waitPush(c, 934, 0);
ck('job8 登录收到 934', !!p && p.code === 0);
ck('934 payload it1=1/it2=0/it3=0', p?.d?.it1 === 1 && p?.d?.it2 === 0 && p?.d?.it3 === 0);
let u = await c.send(934, { it: 1 });
let r = await waitF(() => c.got.find((f) => f.id === 934 && f.uuid === u));
ck('C2S_934{it:1} code=0', r?.code === 0);
ck('934 回包零帧（不弹窗）', r?.d?.it1 === 0 && r?.d?.it2 === 0 && r?.d?.it3 === 0);
c.ws.close();
await sleep(150);

c = await login('test1', hero.id);
p = await waitPush(c, 934, 0);
ck('job8 二次登录推 it2', p?.d?.it2 === 1 && p?.d?.it1 === 0);
u = await c.send(934, { it: 2 });
r = await waitF(() => c.got.find((f) => f.id === 934 && f.uuid === u));
ck('C2S_934{it:2} code=0', r?.code === 0);
ck('934 二次回包零帧', r?.d?.it1 === 0 && r?.d?.it2 === 0 && r?.d?.it3 === 0);
c.ws.close();
await sleep(150);

c = await login('test1', hero.id);
ck('三次登录不再推 934', !c.got.some((f) => f.id === 934 && f.uuid === 0));
u = await c.send(934, { it: 7 });
r = await waitF(() => c.got.find((f) => f.id === 20 && f.code === -1));
ck('934 非法 it 回 S2C_20', !!r && !c.got.some((f) => f.id === 934 && f.uuid === u));
c.ws.close();
await sleep(150);

c = await login('jobskin9', hero9.id);
p = await waitPush(c, 935, 0);
ck('job9 登录推 935{it:1}', p?.d?.it === 1);
u = await c.send(935, { it: 0 });
r = await waitF(() => c.got.find((f) => f.id === 935 && f.uuid === u));
ck('935 回包 it=0（不弹窗）', r?.code === 0 && r?.d?.it === 0);
c.ws.close();
await sleep(150);
c = await login('jobskin9', hero9.id);
ck('job9 确认后不再推 935', !c.got.some((f) => f.id === 935 && f.uuid === 0));
c.ws.close();
await sleep(150);

c = await login('jobskin10', hero10.id);
p = await waitPush(c, 936, 0);
ck('job10 登录推 936{it:1}', p?.d?.it === 1);
u = await c.send(936, { it: 0 });
r = await waitF(() => c.got.find((f) => f.id === 936 && f.uuid === u));
ck('936 回包 it=0', r?.code === 0 && r?.d?.it === 0);
c.ws.close();
await sleep(150);
c = await login('jobskin10', hero10.id);
ck('job10 确认后不再推 936', !c.got.some((f) => f.id === 936 && f.uuid === 0));
c.ws.close();

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' ' + TABLE);
console.log(pass === checks.length ? 'PASS jobskin ' + TABLE : 'FAIL jobskin ' + TABLE);
process.exit(pass === checks.length ? 0 : 1);
