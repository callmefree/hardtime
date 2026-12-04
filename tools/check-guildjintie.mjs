// tools/check-guildjintie.mjs - 第 118 轮 公会津贴 GuildJinTie 族 1951/1952 验证（只读、可复跑）
// 用法：
//   node tools/check-guildjintie.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-guildjintie.mjs
// 客户端消费者：client-hot/GuildShangHuiDlg.ts (S2C_1951) / GuildMyJinTieListDlg.ts (S2C_1952)
//   1951/1952 均 bodyless -> items repeated >=1，time 毫秒字符串，reCount>0。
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
  const { jinTieListPayload, myJinTieListPayload } = await import('../server/src/modules/guild/guildjintie.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const p = jinTieListPayload();
  const mine = myJinTieListPayload();
  ck('1951 items 非空', (p.items ?? []).length >= 1);
  ck('1951 jinTieId=JinTie011', p.items?.[0]?.jinTieId === 'JinTie011');
  ck('1951 num>=1', Number(p.items?.[0]?.num ?? 0) >= 1);
  ck('1951 playerName 非空', String(p.items?.[0]?.playerName ?? '') !== '');
  ck('1951 isGet 0/1', [0, 1].includes(Number(p.items?.[0]?.isGet)));
  ck('1951 time 毫秒', Number(p.items?.[0]?.time ?? 0) > 1e12);
  ck('1951 reCount>0', Number(p.reCount ?? 0) > 0);
  ck('1952 items 非空', (mine.items ?? []).length >= 1);
  ck('1952 strValue=JinTie011', mine.items?.[0]?.strValue === 'JinTie011');
  ck('1952 intValue>=1', Number(mine.items?.[0]?.intValue ?? 0) >= 1);
  ck('1952 reCount>0', Number(mine.reCount ?? 0) > 0);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildjintie-unit' : 'FAIL guildjintie-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildjintie (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1951, 1952]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1950; let netError = false;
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
if (a.netError()) { console.log('FAIL guildjintie (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

// 1951 公会津贴列表
a.clear(); let u = await a.send(1951, null); let f = await waitF(() => resp(a, 1951, u));
ck('1951 code=0', !!f);
ck('1951 items 非空', (f?.d?.items ?? []).length >= 1);
ck('1951 jinTieId=JinTie011', f?.d?.items?.[0]?.jinTieId === 'JinTie011');
ck('1951 time 毫秒', Number(f?.d?.items?.[0]?.time ?? 0) > 1e12);
ck('1951 reCount>0', Number(f?.d?.reCount ?? 0) > 0);
// 1952 我的津贴列表
a.clear(); u = await a.send(1952, null); f = await waitF(() => resp(a, 1952, u));
ck('1952 code=0', !!f);
ck('1952 items 非空', (f?.d?.items ?? []).length >= 1);
ck('1952 strValue=JinTie011', f?.d?.items?.[0]?.strValue === 'JinTie011');
ck('1952 intValue>=1', Number(f?.d?.items?.[0]?.intValue ?? 0) >= 1);
ck('1952 reCount>0', Number(f?.d?.reCount ?? 0) > 0);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS guildjintie' : 'FAIL guildjintie');
a.ws.close();
process.exit(ok ? 0 : 1);
