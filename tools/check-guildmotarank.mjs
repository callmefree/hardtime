// tools/check-guildmotarank.mjs - 第 120 轮跨服公会战伤害榜 1405/1406/1407/1408 验证（只读、可复跑）
// 用法：
//   node tools/check-guildmotarank.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-guildmotarank.mjs
// 客户端消费者：client-hot/GuildMoTaJinJiDlg.ts (S2C_1405/1406) / client-hot/GuildMoTaRankDlg.ts (S2C_1407/1408)
//   均 bodyless → 1405/1407 GuildMoTaHarmPlayerRankInfo、1406/1408 GuildMoTaHarmRankInfo。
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
  const { motaHarmPlayerRankPayload, motaHarmGuildRankPayload } = await import('../server/src/modules/guild/guildmotarank.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const { viewPlayerOf } = await import('../server/src/core/playerview.ts');
  const fake = { id: 'p1', name: '测试', lv: 10, vocation: 1, sex: 0, zhanli: 5000, serverId: 3, guild: { id: 'g1', name: '测试公会' }, items: [], skills: [], cards: {}, mounts: [] };
  const views = [viewPlayerOf(fake)];
  views[0].playerMsg = { ...views[0].playerMsg, serverId: 3, touxiangId: 'h1', touxiangKuangId: 'k1' };
  const pp = motaHarmPlayerRankPayload(fake, views);
  const gp = motaHarmGuildRankPayload(fake, views);
  // 个人榜
  ck('个人榜 rows 非空', (pp.guildMoTaHarmRankPlayer ?? []).length >= 1);
  ck('个人榜 rank>=1', Number(pp.guildMoTaHarmRankPlayer?.[0]?.rank ?? 0) >= 1);
  ck('个人榜 serverId sN', /^s\d+$/.test(String(pp.guildMoTaHarmRankPlayer?.[0]?.serverId ?? '')));
  ck('个人榜 ascriptionSerId sN', /^s\d+$/.test(String(pp.guildMoTaHarmRankPlayer?.[0]?.ascriptionSerId ?? '')));
  ck('个人榜字段 curTouxinag/curTouXiangKuang', 'curTouxinag' in (pp.guildMoTaHarmRankPlayer?.[0] ?? {}) && 'curTouXiangKuang' in (pp.guildMoTaHarmRankPlayer?.[0] ?? {}));
  ck('个人榜 name 非空', String(pp.guildMoTaHarmRankPlayer?.[0]?.name ?? '') !== '');
  ck('个人榜 fight/score/kill 数值', ['fight','score','kill','lv','vocation','rank'].every((k) => Number.isFinite(Number(pp.guildMoTaHarmRankPlayer?.[0]?.[k]))));
  ck('个人榜 myRank/myScore', Number(pp.myRank ?? 0) >= 1 && Number(pp.myScore ?? 0) >= 0);
  ck('fallback 个人榜非空', (motaHarmPlayerRankPayload(null, []).guildMoTaHarmRankPlayer ?? []).length >= 1);
  // 公会榜
  ck('公会榜 rows 非空', (gp.guildHramRank ?? []).length >= 1);
  ck('公会榜 rank>=1', Number(gp.guildHramRank?.[0]?.rank ?? 0) >= 1);
  ck('公会榜 serverId sN', /^s\d+$/.test(String(gp.guildHramRank?.[0]?.serverId ?? '')));
  ck('公会榜字段 ceng/name/score', ['ceng','name','score','id','rank','serverId'].every((k) => k in (gp.guildHramRank?.[0] ?? {})));
  ck('公会榜 myServerId sN', /^s\d+$/.test(String(gp.myServerId ?? '')));
  ck('公会榜 myGuilName 字段', 'myGuilName' in gp && String(gp.myGuilName ?? '') !== '');
  ck('公会榜 myCeng 数值', Number.isFinite(Number(gp.myCeng)));
  ck('公会榜 players 非空', (gp.players ?? []).length >= 1);
  ck('公会榜 players 是真 ViewPlayer', (gp.players ?? []).every((v) => v && typeof v === 'object' && v.playerMsg && typeof v.playerMsg === 'object' && 'equipList' in v && 'skillList' in v && 'attrs' in v && 'currEquipUse' in v));
  ck('fallback 公会榜非空', (motaHarmGuildRankPayload(null, []).guildHramRank ?? []).length >= 1 && (motaHarmGuildRankPayload(null, []).players ?? []).length >= 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildmotarank-unit' : 'FAIL guildmotarank-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildmotarank (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1405, 1406, 1407, 1408]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1400; let netError = false;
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
if (a.netError()) { console.log('FAIL guildmotarank (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

for (const id of [1405, 1407]) {
  a.clear(); const u = await a.send(id, null); const f = await waitF(() => resp(a, id, u));
  ck(id + ' code=0', !!f);
  ck(id + ' 个人榜 rows 非空', (f?.d?.guildMoTaHarmRankPlayer ?? []).length >= 1);
  ck(id + ' serverId sN', /^s\d+$/.test(String(f?.d?.guildMoTaHarmRankPlayer?.[0]?.serverId ?? '')));
  ck(id + ' 字段 curTouxinag', 'curTouxinag' in (f?.d?.guildMoTaHarmRankPlayer?.[0] ?? {}));
}
for (const id of [1406, 1408]) {
  a.clear(); const u = await a.send(id, null); const f = await waitF(() => resp(a, id, u));
  ck(id + ' code=0', !!f);
  ck(id + ' 公会榜 rows 非空', (f?.d?.guildHramRank ?? []).length >= 1);
  ck(id + ' serverId sN', /^s\d+$/.test(String(f?.d?.guildHramRank?.[0]?.serverId ?? '')));
  ck(id + ' players 非空', (f?.d?.players ?? []).length >= 1);
  ck(id + ' myGuilName 字段', 'myGuilName' in (f?.d ?? {}));
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS guildmotarank' : 'FAIL guildmotarank');
a.ws.close();
process.exit(ok ? 0 : 1);
