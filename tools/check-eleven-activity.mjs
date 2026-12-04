// tools/check-eleven-activity.mjs — 第 147 轮 国庆活动 Eleven 族 1432/1434/1435/1437/1439
// 用法：
//   node --experimental-strip-types tools/check-eleven-activity.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r147/world.json node tools/check-eleven-activity.mjs
// 五个号全部 HOT-only：OLD 表没有 req/resp 类型，handler 只回 code 帧；HOT 表有真实 payload。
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
  const m = await import('../server/src/modules/activity/elevenactivity.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);

  const s1 = m.elevenSignedRewardPayload({ strValue: '3', intValue: 0 });
  ck('1432 id=0（签到表）', s1.id === 0);
  ck('1432 strs 非空', Array.isArray(s1.strs) && s1.strs.length >= 1);
  ck('1432 命中请求 id=3', s1.strs[0] === '3');
  const s2 = m.elevenSignedRewardPayload({ strValue: '999', intValue: 1 });
  ck('1432 未知 id 兜底首行', s2.strs[0] === '1');
  const s3 = m.elevenSignedRewardPayload(null);
  ck('1432 空请求仍合法', s3.id === 0 && s3.strs.length >= 1);

  const p = m.elevenPassRewardPayload();
  ck('1434 id=0', p.id === 0);
  ck('1434 strs 非空', Array.isArray(p.strs) && p.strs.length >= 1);

  const f = m.elevenFundPayload();
  ck('1435 FundInfo list 非空', Array.isArray(f.list) && f.list.length >= 1);
  ck('1435 it2 恒 0（不亮红点）', f.list.every((r) => r.it2 === 0));
  ck('1435 count = list.length', f.count === f.list.length);
  ck('1435 it1 从 1 起升序', f.list[0].it1 === 1);

  const g = m.elevenGiftAckPayload();
  ck('1437 it=0', g.it === 0);

  let pass = 0;
  for (const [n, v] of checks) { if (v) pass++; }
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS eleven-activity-unit' : 'FAIL eleven-activity-unit');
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
const WATCH = new Set([3, 20, 1432, 1434, 1435, 1437, 1439]);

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
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const outcome = async (c, id, uuid, ms = 4000) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};

const a = client(14700);
await a.opened;
if (a.netError()) { console.log('FAIL eleven-activity (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
ck('登录包 code=0', !!a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0));

// 配置 id 白名单（1432 的 strs 必须是真实配置行）
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const linesOf = (name) => readFileSync(name, 'utf8').split(NL).map((l) => l.replace(CR, '')).filter((l) => l.length);
const idOf = (l) => l.split(String.fromCharCode(96))[0];
const signedIds = linesOf('server/data/config/ElevenSignedData.txt').slice(2).map(idOf);
const awardIds = linesOf('server/data/config/ElevenSignedAwardData.txt').slice(2).map(idOf);

// —— 1432 签到领奖 ——
a.clear();
let u = await a.send(1432, { strValue: '3', intValue: 0 });
const f1432 = await waitF(() => resp(a, 1432, u), 5000);
ck('1432 回包 code=0', !!f1432);
if (TABLE === 'hot') {
  const d = f1432?.d ?? {};
  ck('1432 id 合法（0/1）', d.id === 0 || d.id === 1);
  ck('1432 strs 非空', Array.isArray(d.strs) && d.strs.length >= 1);
  const pool = d.id === 0 ? signedIds : awardIds;
  ck('1432 strs 命中配置表', (d.strs ?? []).every((s) => pool.includes(String(s))));
} else {
  ck('旧表 1432 空帧', !!f1432 && f1432.bodyLen === 0);
}

// —— 1434 通行证领奖 ——
a.clear();
u = await a.send(1434, { it1: -1, it2: 0 });
const f1434 = await waitF(() => resp(a, 1434, u), 5000);
ck('1434 回包 code=0', !!f1434);
if (TABLE === 'hot') {
  ck('1434 strs 非空', Array.isArray(f1434?.d?.strs) && f1434.d.strs.length >= 1);
} else {
  ck('旧表 1434 空帧', !!f1434 && f1434.bodyLen === 0);
}

// —— 1435 活跃度购买 ——
a.clear();
u = await a.send(1435, { it: 20 });
const f1435 = await waitF(() => resp(a, 1435, u), 5000);
ck('1435 回包 code=0', !!f1435);
if (TABLE === 'hot') {
  const list = f1435?.d?.list ?? [];
  ck('1435 FundInfo.list 非空', Array.isArray(list) && list.length >= 1);
  ck('1435 it2 恒 0', list.every((r) => Number(r.it2) === 0));
} else {
  ck('旧表 1435 空帧', !!f1435 && f1435.bodyLen === 0);
}

// —— 1437 礼包领取 ——
a.clear();
u = await a.send(1437, { intValue: 0, strValue: '1' });
const f1437 = await waitF(() => resp(a, 1437, u), 5000);
ck('1437 回包 code=0', !!f1437);
if (TABLE === 'hot') ck('1437 it=0', Number(f1437?.d?.it) === 0);
else ck('旧表 1437 空帧', !!f1437 && f1437.bodyLen === 0);

// —— 1439 兑换购买（无 resp，push 空帧）——
a.clear();
u = await a.send(1439, { intValue: 2, strValue: '1' });
const f1439 = await waitF(() => resp(a, 1439, u), 5000);
ck('1439 push 空帧 code=0', !!f1439 && f1439.bodyLen === 0);
ck('1439 无 payload', f1439?.d === null || f1439?.d === undefined);

// —— 幂等：全部重发一次 ——
a.clear();
for (const [id, obj] of [[1432, { strValue: '5', intValue: 0 }], [1434, { it1: -1, it2: 1 }], [1435, { it: 30 }], [1437, { intValue: 2, strValue: '1' }], [1439, { intValue: 1, strValue: '2' }]]) {
  const uu = await a.send(id, obj);
  const ok = (await outcome(a, id, uu)) === 'ok';
  ck('幂等：' + id + ' 二次 code=0', ok);
}

// —— 无 S2C_20 错误帧 ——
ck('全程无 S2C_20 错误帧', !a.got.some((f) => f.id === 20 && f.code !== 0));

let pass = 0;
for (const [n, v] of checks) { if (v) pass++; }
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length + ' (' + TABLE + ')');
console.log(pass === checks.length ? 'PASS eleven-activity-' + TABLE : 'FAIL eleven-activity-' + TABLE);
a.ws.close();
process.exit(pass === checks.length ? 0 : 1);
