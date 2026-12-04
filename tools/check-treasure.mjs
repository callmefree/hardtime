// tools/check-treasure.mjs - 第 117 轮 遗失的宝藏 Treasure 族 1381/1382 验证（只读、可复跑）
// 用法：
//   node tools/check-treasure.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-treasure.mjs
// 客户端消费者：client-hot/TreasureManager.ts / TreasureDlg.ts
//   1381 bodyless -> MissRewardsList（dayReward/weekReward 各 >=1 有效行）；1382 伪领取回 code 0。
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
  const { missRewardsPayload, updateTreasurePayload } = await import('../server/src/modules/shop/treasure.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = missRewardsPayload();
  const day = p.dayReward ?? [], week = p.weekReward ?? [];
  ck('dayReward 非空', day.length >= 1);
  ck('weekReward 非空', week.length >= 1);
  ck('day 行 id=1000', day[0]?.id === '1000');
  ck('week 行 id=1001', week[0]?.id === '1001');
  ck('行 id 非 1008', day[0]?.id !== '1008' && week[0]?.id !== '1008');
  for (const [label, rows] of [['day', day], ['week', week]]) {
    ck(label + ' 行有奖励', rows.every((r) => (r.contentsRewards ?? []).length > 0 || (r.paidRewards ?? []).length > 0));
    ck(label + ' item tempId 非空', rows.every((r) => String((r.contentsRewards ?? [])[0]?.tempId ?? (r.paidRewards ?? [])[0]?.tempId ?? '') !== ''));
    ck(label + ' item count>=1', rows.every((r) => Number(((r.contentsRewards ?? [])[0] ?? (r.paidRewards ?? [])[0])?.count ?? 0) >= 1));
    ck(label + ' type 标量', rows.every((r) => Number.isFinite(Number(r.type))));
  }
  const u = updateTreasurePayload();
  ck('update.str 空', String(u?.str ?? '') === '');
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS treasure-unit' : 'FAIL treasure-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL treasure (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1381, 1382]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1380; let netError = false;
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
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL treasure (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1381 遗漏宝藏列表
a.clear(); let u = await a.send(1381, null); let f = await waitF(() => resp(a, 1381, u));
ck('1381 dayReward 非空', (f?.d?.dayReward ?? []).length >= 1);
ck('1381 weekReward 非空', (f?.d?.weekReward ?? []).length >= 1);
ck('1381 day.id=1000', f?.d?.dayReward?.[0]?.id === '1000');
ck('1381 week.id=1001', f?.d?.weekReward?.[0]?.id === '1001');
ck('1381 day 有奖励', ((f?.d?.dayReward ?? [])[0]?.contentsRewards ?? []).length > 0 || ((f?.d?.dayReward ?? [])[0]?.paidRewards ?? []).length > 0);
ck('1381 week 有奖励', ((f?.d?.weekReward ?? [])[0]?.contentsRewards ?? []).length > 0 || ((f?.d?.weekReward ?? [])[0]?.paidRewards ?? []).length > 0);
// 1382 伪领取（钻石 intValue=2 / 广告 intValue=1）
a.clear(); u = await a.send(1382, { intValue: 2, strValue: '1000' }); f = await waitF(() => resp(a, 1382, u));
ck('1382 intValue=2 code=0', !!f);
a.clear(); u = await a.send(1382, { intValue: 1, strValue: '1000' }); f = await waitF(() => resp(a, 1382, u));
ck('1382 intValue=1 code=0', !!f);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS treasure' : 'FAIL treasure');
a.ws.close();
process.exit(ok ? 0 : 1);
