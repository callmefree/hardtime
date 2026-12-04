// tools/check-tbcrank.mjs - 第 119 轮 TBC 轮制排行榜 1662/1665 验证（只读、可复跑）
// 用法：
//   node tools/check-tbcrank.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-tbcrank.mjs
// 客户端消费者：client-hot/TbcGuiNaRankDlg.ts (S2C_1662) / client-hot/TbcFishRankDlg.ts (S2C_1665)
//   均 bodyless -> GuiNaRankInfo{rankplayer[], diaoyuRank, diaoyuSorce}；rankplayer 必须非空。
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
  const { tbcGuiNaRankPayload } = await import('../server/src/modules/tbc/tbcrank.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const good = tbcGuiNaRankPayload(null);   // fallback row
  ck('fallback rankplayer 非空', (good.rankplayer ?? []).length >= 1);
  ck('fallback rank>=1', Number(good.rankplayer?.[0]?.rank ?? 0) >= 1);
  ck('fallback diaoyuRank>=1', Number(good.diaoyuRank ?? 0) >= 1);
  ck('fallback name 非空', String(good.rankplayer?.[0]?.name ?? '') !== '');
  ck('fallback 字段齐全', ['id','rank','name','lv','curTouxiang','vocation','time','touXiangKuang'].every((k) => k in (good.rankplayer?.[0] ?? {})));
  const fake = { id: 'p1', name: '测试', lv: 5, vocation: 1 };
  const real = tbcGuiNaRankPayload(fake);
  ck('登录 rankplayer>=5', (real.rankplayer ?? []).length >= 5);
  ck('登录 diaoyuRank>=1', Number(real.diaoyuRank ?? 0) >= 1);
  ck('登录 每行 rank>=1', (real.rankplayer ?? []).every((r) => Number(r.rank) >= 1));
  ck('登录 name 非空', (real.rankplayer ?? []).every((r) => String(r.name ?? '') !== ''));
  ck('登录 字段类型', (real.rankplayer ?? []).every((r) => typeof r.id === 'string' && typeof r.time === 'string' && typeof r.name === 'string'));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS tbcrank-unit' : 'FAIL tbcrank-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL tbcrank (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1662, 1665]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1660; let netError = false;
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
if (a.netError()) { console.log('FAIL tbcrank (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

for (const id of [1662, 1665]) {
  a.clear(); const u = await a.send(id, null); const f = await waitF(() => resp(a, id, u));
  ck(id + ' code=0', !!f);
  ck(id + ' rankplayer 非空', (f?.d?.rankplayer ?? []).length >= 1);
  ck(id + ' rank>=1', Number(f?.d?.rankplayer?.[0]?.rank ?? 0) >= 1);
  ck(id + ' diaoyuRank>=1', Number(f?.d?.diaoyuRank ?? 0) >= 1);
  ck(id + ' name 非空', String(f?.d?.rankplayer?.[0]?.name ?? '') !== '');
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS tbcrank' : 'FAIL tbcrank');
a.ws.close();
process.exit(ok ? 0 : 1);
