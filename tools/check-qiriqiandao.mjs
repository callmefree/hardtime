// 第 151 轮探针：七日签到 1941/1942 + 轮制活动 TbcLunZhi 1652-1668。
// unit: node --experimental-strip-types tools/check-qiriqiandao.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-qiriqiandao.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const m = await import('../server/src/modules/activity/qiriqiandao.ts');
  const fake = { id: 'p1', qiriqiandao: undefined };
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  ck('签到配置 7 行', m.qdRows().length === 7);
  ck('累签配置 5 行', m.qdLeiRows().length === 5);
  ck('max days 7', m.QD_MAX_DAYS === 7);
  const st = m.qdState(fake);
  ck('state 懒建 loginDays=1', st.loginDays === 1 && st.claimed.length === 0);
  ck('state 同对象', m.qdState(fake) === st);
  const p1 = m.qdInfoPayload(fake, 1000000);
  ck('awards >=1', p1.awards.length >= 1);
  ck('leiJiAwards >=1', p1.leiJiAwards.length >= 1);
  ck('loginDays=1', p1.loginDays === 1);
  ck('day1 可领 state=2', p1.awards[0].state === 2);
  ck('day2 未达 state=1', p1.awards[1].state === 1);
  ck('hdEndTime = now+7d', Number(p1.hdEndTime) === 1000000 + 7 * 86400e3);
  const c1 = m.qdClaim(fake, '1');
  ck('领取 id=1 ok', c1.ok === true);
  ck('领取 strs=[1]', c1.payload.strs.length === 1 && c1.payload.strs[0] === '1');
  // 第 20O 轮：loginDays 只由真实登录天数（p.loginDays）决定，不再被「已领条数」自抬。
  ck('领取不推进 loginDays（旧实现 1+claimed.length 自抬）', fake.qiriqiandao.loginDays === 1);
  ck('领取返回真奖励（I0080098x1）', c1.items.length === 1 && c1.items[0][0] === 'I0080098' && c1.items[0][1] === 1);
  const c1b = m.qdClaim(fake, '1');
  ck('重复领取拒绝（不再是幂等 success）', c1b.ok === false && c1b.reason === 'claimed' && fake.qiriqiandao.claimed.length === 1);
  const p2 = m.qdInfoPayload(fake, 1000000);
  ck('已领 day1 state=3', p2.awards[0].state === 3);
  ck('登录天数=1 时 day2 仍 state=1（旧实现会变 2）', p2.awards[1].state === 1);
  const bad = m.qdClaim(fake, 'NOPE');
  ck('未知 id 失败', bad.ok === false && bad.payload.strs.length === 0);
  const byDay = m.qdClaim({ id: 'p2' }, '2');
  ck('按 day 领取但在 1 天时被天数闸门拦下', byDay.ok === false && byDay.reason === 'too-early');
  // 同一天连点 7 档只能成 1 次（旧实现 7/7 全 success 且零发货）
  const many = { id: 'p3', qiriqiandao: undefined };
  const seq = ['1','2','3','4','5','6','7'].map((id) => m.qdClaim(many, id).ok);
  ck('同日连点 7 档只成 1 次（无限领漏洞）', seq.filter(Boolean).length === 1 && seq[0] === true);
  // 真实登录 7 天后，未领的档可以一次补领（官服 1941 抓包 loginDays=3 + 多档 state=2 同形）
  const week = { id: 'p4', loginDays: 7, qiriqiandao: undefined };
  ck('登录 7 天时 7 档全可领 state=2', m.qdInfoPayload(week, 1000000).awards.every((a) => a.state === 2));
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS qiriqiandao-unit' : 'FAIL qiriqiandao-unit');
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
const WATCH = new Set([3, 20, 1941, 1942]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 19400, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL qiriqiandao (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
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

const u1 = await send(1941, null);
const r1 = await waitF(() => resp(1941, u1));
ck('1941 有回帧', !!r1);
if (r1 && TABLE === 'hot') {
  ck('1941 code=0', r1.code === 0);
  ck('1941 awards >=1', Array.isArray(r1.d?.awards) && r1.d.awards.length >= 1);
  ck('1941 leiJiAwards >=1', Array.isArray(r1.d?.leiJiAwards) && r1.d.leiJiAwards.length >= 1);
  ck('1941 loginDays>=1', Number(r1.d?.loginDays) >= 1);
  ck('1941 hdEndTime ms', Number(r1.d?.hdEndTime) > Date.now());
} else if (r1) {
  ck('1941 OLD 空 ack', r1.code === 0 && r1.bodyLen === 0);
}

if (TABLE === 'hot') {
  const u2 = await send(1942, { str: '1' });
  const r2 = await waitF(() => resp(1942, u2));
  ck('1942 领取有回帧', !!r2 && r2.code === 0);
  ck('1942 strs 含 1', Array.isArray(r2?.d?.strs) && r2.d.strs.includes('1'));
  const u2b = await send(1942, { str: '1' });
  const r2b = await waitF(() => resp(1942, u2b));
  ck('1942 重复领取幂等', !!r2b && r2b.code === 0 && r2b.d?.strs?.includes('1'));
  const u2bad = await send(1942, { str: 'NOPE' });
  const r2bad = await waitF(() => resp(1942, u2bad) || c.got.find((f) => f.id === 20 && f.code !== 0));
  ck('1942 未知 id 失败', !!r2bad && r2bad.code !== 0);
  const u3 = await send(1941, null);
  const r3 = await waitF(() => resp(1941, u3));
  ck('1941 复拉仍 awards>=1', !!r3 && r3.code === 0 && r3.d?.awards?.length >= 1);
} else {
  const u2 = await send(1942, { str: '1' });
  const r2 = await waitF(() => resp(1942, u2));
  ck('1942 OLD 空 ack', !!r2 && r2.code === 0 && r2.bodyLen === 0);
}

ck('无错误帧', !c.got.some((f) => f.id === 20 && f.code !== 0));
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length + ' (' + TABLE + ')');
console.log(n === checks.length ? 'PASS qiriqiandao-' + TABLE : 'FAIL qiriqiandao-' + TABLE);
c.ws.close();
process.exit(n === checks.length ? 0 : 1);
