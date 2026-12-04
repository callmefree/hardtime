// tools/check-guildmotamore.mjs - 第 121 轮 GuildMoTa 后续族 1410/1423/1425 验证（只读、可复跑）
// 用法：
//   node tools/check-guildmotamore.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-guildmotamore.mjs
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
  const { guildMoTaLogPayload } = await import('../server/src/modules/guild/guildmotamore.ts');
  const { motaHarmPlayerRankPayload } = await import('../server/src/modules/guild/guildmotarank.ts');
  const { viewPlayerOf } = await import('../server/src/core/playerview.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', name: '测试', lv: 10, vocation: 1, sex: 0, zhanli: 5000, serverId: 3, guild: { id: 'g1', name: '测试公会' }, items: [], skills: [], cards: {}, mounts: [] };
  const views = [viewPlayerOf(fake)];
  views[0].playerMsg = { ...views[0].playerMsg, serverId: 3 };
  const log = guildMoTaLogPayload(fake, views);
  const row = log.singleLog?.[0]?.guildHramRank?.[0];
  ck('日志 singleLog 非空', (log.singleLog ?? []).length >= 1);
  ck('日志本公会行 id 等于 guild.id', String(row?.id ?? '') === 'g1');
  ck('日志公会行 serverId sN', /^s\d+$/.test(String(row?.serverId ?? '')));
  ck('日志公会行字段齐全', ['id','name','serverId','score','rank','ceng'].every((k) => k in (row ?? {})));
  ck('日志球员数组非空', (log.singleLog?.[0]?.guildMoTaHarmRankPlayer ?? []).length >= 1);
  ck('日志球员 serverId sN', /^s\d+$/.test(String(log.singleLog?.[0]?.guildMoTaHarmRankPlayer?.[0]?.serverId ?? '')));
  ck('日志球员拼写字段', 'curTouxinag' in (log.singleLog?.[0]?.guildMoTaHarmRankPlayer?.[0] ?? {}) && 'curTouXiangKuang' in (log.singleLog?.[0]?.guildMoTaHarmRankPlayer?.[0] ?? {}));
  ck('日志 timestamp 毫秒字符串', Number(log.singleLog?.[0]?.timestamp ?? 0) > 1e12);
  ck('无帮派时日志仍非空', (guildMoTaLogPayload(null, []).singleLog?.[0]?.guildHramRank ?? []).length >= 1);
  ck('1425 个人榜复用非空', (motaHarmPlayerRankPayload(fake, views).guildMoTaHarmRankPlayer ?? []).length >= 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildmotamore-unit' : 'FAIL guildmotamore-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildmotamore (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1410, 1423, 1425]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1410; let netError = false;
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
if (a.netError()) { console.log('FAIL guildmotamore (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

a.clear(); let u = await a.send(1410, null); let f = await waitF(() => resp(a, 1410, u));
ck('1410 code=0', !!f);
ck('1410 singleLog 非空', (f?.d?.singleLog ?? []).length >= 1);
ck('1410 本公会行 id 非空', String(f?.d?.singleLog?.[0]?.guildHramRank?.[0]?.id ?? '') !== '');
ck('1410 公会行 serverId sN', /^s\d+$/.test(String(f?.d?.singleLog?.[0]?.guildHramRank?.[0]?.serverId ?? '')));
ck('1410 球员数组非空', (f?.d?.singleLog?.[0]?.guildMoTaHarmRankPlayer ?? []).length >= 1);
ck('1410 timestamp 非空', String(f?.d?.singleLog?.[0]?.timestamp ?? '') !== '');

a.clear(); u = await a.send(1425, null); f = await waitF(() => resp(a, 1425, u));
ck('1425 code=0', !!f);
ck('1425 个人榜非空', (f?.d?.guildMoTaHarmRankPlayer ?? []).length >= 1);
ck('1425 serverId sN', /^s\d+$/.test(String(f?.d?.guildMoTaHarmRankPlayer?.[0]?.serverId ?? '')));
ck('1425 curTouxinag 字段', 'curTouxinag' in (f?.d?.guildMoTaHarmRankPlayer?.[0] ?? {}));

a.clear(); u = await a.send(1423, null); f = await waitF(() => resp(a, 1423, u));
ck('1423 code=0', !!f);
ck('1423 公会榜非空', (f?.d?.guildHramRank ?? []).length >= 1);
ck('1423 awards 非空', (f?.d?.awards ?? []).length >= 1);
ck('1423 serverId sN', /^s\d+$/.test(String(f?.d?.guildHramRank?.[0]?.serverId ?? '')));
ck('1423 curCeng 数值', Number.isFinite(Number(f?.d?.curCeng ?? 0)));

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS guildmotamore' : 'FAIL guildmotamore');
a.ws.close();
process.exit(ok ? 0 : 1);

