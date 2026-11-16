// tools/check-aprilfools.mjs - 第 112 轮 愚人节寻宝 AprilFoolsXunBaoView 族 909/910/912/913/914 验证（只读、可复跑）
// 用法：
//   node tools/check-aprilfools.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-aprilfools.mjs
// 客户端消费者：client-hot/AprilFoolsXunBaoView.ts(909/910/912/913/914) + AprilFoolsDrawAwardView.ts(913)
//   五号共用 XunBaoInfo：leijiReward>=5行(intValue!=2)、xunBaoNineGridInfo>=1行、items 空（停在抽卡面板）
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

// ---- 纯逻辑单测 ----
if (UNIT) {
  const { xunBaoPayload } = await import('../server/src/aprilfools.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = xunBaoPayload();
  ck('freeCount=3', p.freeCount === 3);
  ck('xunBaoSumCount=0', p.xunBaoSumCount === 0);
  ck('xunBaoState=0', p.xunBaoState === 0);
  ck('leijiReward 非空', Array.isArray(p.leijiReward) && p.leijiReward.length >= 5);
  ck('leijiReward[].strValue 为配置档位id', p.leijiReward.every((x) => String(x.strValue ?? '') !== ''));
  ck('leijiReward[].intValue!=2 不满档', p.leijiReward.every((x) => x.intValue !== 2));
  ck('xunBaoNineGridInfo 非空', Array.isArray(p.xunBaoNineGridInfo) && p.xunBaoNineGridInfo.length >= 1);
  ck('xunBaoNineGridInfo 9 行', p.xunBaoNineGridInfo.length === 9);
  ck('items 空数组停在抽卡面板', Array.isArray(p.items) && p.items.length === 0);
  ck('标量字段齐全', [p.baoXiangCount, p.baoXiangQuality, p.xunBaoDouble, p.starLv, p.starNum].every((v) => Number.isInteger(v)));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS aprilfools-unit' : 'FAIL aprilfools-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// ---- 端到端 ----
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL aprilfools (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([909, 910, 912, 913, 914]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 920; let netError = false;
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
  const send = async (id, o) => { ws.send(frame(id, seq++, enc(id, o))); };
  const clear = () => { got.length = 0; };
  return { ws, send, clear, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id) => c.got.filter((f) => f.id === id && f.uuid !== 0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL aprilfools (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 909 面板刷新（bodyless）
a.clear(); await a.send(909, null);
const d909 = await waitF(() => resps(a, 909)[0]?.d);
ck('909 resp XunBaoInfo', !!d909 && d909.xunBaoSumCount === 0);
ck('909 leijiReward >=5', (d909?.leijiReward ?? []).length >= 5);
ck('909 nineGrid >=1', (d909?.xunBaoNineGridInfo ?? []).length >= 1);

// 910 累计箱领取 IdMsg{str}
a.clear(); await a.send(910, { str: '1' });
const d910 = await waitF(() => resps(a, 910)[0]?.d);
ck('910 resp XunBaoInfo', !!d910 && d910.freeCount === 3);
ck('910 leijiReward intValue!=2', (d910?.leijiReward ?? []).every((x) => x.intValue !== 2));

// 912 抽取 Int2Msg{it1,it2}
a.clear(); await a.send(912, { it1: 1, it2: 0 });
const d912 = await waitF(() => resps(a, 912)[0]?.d);
ck('912 resp XunBaoInfo', !!d912 && d912.xunBaoState === 0);
ck('912 nineGrid 9 行', (d912?.xunBaoNineGridInfo ?? []).length === 9);

// 913 九宫格继续抽 IntMsg{it}
a.clear(); await a.send(913, { it: 1 });
const d913 = await waitF(() => resps(a, 913)[0]?.d);
ck('913 resp XunBaoInfo', !!d913 && Array.isArray(d913.leijiReward));
ck('913 leijiReward 非空', (d913?.leijiReward ?? []).length >= 5);

// 914 继续（bodyless）
a.clear(); await a.send(914, null);
const d914 = await waitF(() => resps(a, 914)[0]?.d);
ck('914 resp XunBaoInfo', !!d914 && d914.freeCount === 3);
ck('914 items 空（停在抽卡面板）', !d914?.items || (d914?.items ?? []).length === 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS aprilfools' : 'FAIL aprilfools');
a.ws.close();
process.exit(ok ? 0 : 1);
