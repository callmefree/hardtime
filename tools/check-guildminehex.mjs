// tools/check-guildminehex.mjs — 第 122 轮 GuildMine Hex 2002/2012/2013/2014 验证（只读、可复跑）
// 用法：
//   node tools/check-guildminehex.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-guildminehex.mjs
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
  const { gmBattleLogPayload, gmEndPayload } = await import('../server/src/modules/guild/guildminehex.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = { id: 'p1', accountId: 'acc1', name: '测试', lv: 10, vocation: 1, sex: 0, skills: [], items: [], cards: {}, mounts: [], guild: { id: 'g1', name: '测试公会', lv: 12 } };
  const ctx = { p: fake, guild: fake.guild, weekKey: '2026-11', now: 1777996799000, signCount: 3, signMates: [fake] };
  const log = gmBattleLogPayload(ctx);
  ck('战报 battleLogs 非空', (log.battleLogs ?? []).length >= 1);
  const b0 = log.battleLogs?.[0];
  ck('战报 teamData 非空', (b0?.teamData ?? []).length >= 2);
  ck('战报 roleData 非空', (b0?.teamData?.[0]?.roleData ?? []).length >= 1);
  ck('战报自己行 accountId 对齐', String(b0?.teamData?.[0]?.roleInfo?.accountId ?? '') === 'acc1');
  ck('战报自己行 serverId 对齐空 preName', String(b0?.teamData?.[0]?.roleInfo?.serverId ?? '') === '');
  ck('战报 birthSerId sN', /^s\d+$/.test(String(b0?.teamData?.[0]?.birthSerId ?? '')));
  ck('战报 battleTime 毫秒串', Number(b0?.battleTime ?? 0) > 1e12);
  ck('战报 buildingId 非空', String(b0?.buildingId ?? '') !== '');
  ck('战报 roleInfo 字段齐全', ['touXiang','guildId','guildFlagId','guildName','name','serverId','playerId','accountId'].every((k) => k in (b0?.teamData?.[0]?.roleInfo ?? {})));
  const end = gmEndPayload(ctx);
  ck('结算 guildInfo 非空', !!end.guildInfo);
  ck('结算 serverId sN', /^s\d+$/.test(String(end.guildInfo?.serverId ?? '')));
  ck('结算 guildId 对齐', String(end.guildInfo?.guildId ?? '') === 'g1');
  ck('结算 rank/score 数值', Number.isFinite(Number(end.guildInfo?.rank)) && Number.isFinite(Number(end.guildInfo?.score)));
  ck('结算 count>=1', Number(end.count ?? 0) >= 1);
  ck('无公会仍返回 sN', /^s\d+$/.test(String(gmEndPayload({ ...ctx, p: null, guild: null }).guildInfo?.serverId ?? '')));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS guildminehex-unit' : 'FAIL guildminehex-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL guildminehex (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([2002, 2012, 2013, 2014]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2002; let netError = false;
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
if (a.netError()) { console.log('FAIL guildminehex (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

a.clear(); let u = await a.send(2002, null); let f = await waitF(() => resp(a, 2002, u));
ck('2002 code=0', !!f);
ck('2002 battleLogs 非空', (f?.d?.battleLogs ?? []).length >= 1);
ck('2002 teamData 非空', (f?.d?.battleLogs?.[0]?.teamData ?? []).length >= 2);
ck('2002 roleData 非空', (f?.d?.battleLogs?.[0]?.teamData?.[0]?.roleData ?? []).length >= 1);
ck('2002 自己行 accountId 对齐', String(f?.d?.battleLogs?.[0]?.teamData?.[0]?.roleInfo?.accountId ?? '') === 'test1');
ck('2002 自己行 serverId 空 preName', String(f?.d?.battleLogs?.[0]?.teamData?.[0]?.roleInfo?.serverId ?? '') === '');
ck('2002 birthSerId sN', /^s\d+$/.test(String(f?.d?.battleLogs?.[0]?.teamData?.[0]?.birthSerId ?? '')));
ck('2002 battleTime 毫秒串', Number(f?.d?.battleLogs?.[0]?.battleTime ?? 0) > 1e12);
ck('2002 buildingId 非空', String(f?.d?.battleLogs?.[0]?.buildingId ?? '') !== '');

a.clear(); u = await a.send(2012, null); f = await waitF(() => resp(a, 2012, u));
ck('2012 code=0', !!f);
ck('2012 guildList 非空', (f?.d?.guildList ?? []).length >= 1);
ck('2012 zhanqu 非空', String(f?.d?.zhanqu ?? '') !== '');
ck('2012 公会行 serverId sN', /^s\d+$/.test(String(f?.d?.guildList?.[0]?.serverId ?? '')));
ck('2012 公会行 guildId 非空', String(f?.d?.guildList?.[0]?.guildId ?? '') !== '');

a.clear(); u = await a.send(2013, null); f = await waitF(() => resp(a, 2013, u));
ck('2013 code=0', !!f);
ck('2013 rankList 非空', (f?.d?.rankList ?? []).length >= 1);
ck('2013 myRank>=1', Number(f?.d?.myRank ?? 0) >= 1);
ck('2013 自己在榜内', (f?.d?.rankList ?? []).some((r) => String(r?.playerInfo?.playerMsg?.id ?? '') === hero.id));
ck('2013 PlayerRankInfo 字段齐全', ['rank','killNum','dieNum','damage','score','playerInfo'].every((k) => k in (f?.d?.rankList?.[0] ?? {})));

a.clear(); u = await a.send(2014, null); f = await waitF(() => resp(a, 2014, u));
ck('2014 code=0', !!f);
ck('2014 guildInfo 非空', !!f?.d?.guildInfo);
ck('2014 serverId sN', /^s\d+$/.test(String(f?.d?.guildInfo?.serverId ?? '')));
ck('2014 rank/score 数值', Number.isFinite(Number(f?.d?.guildInfo?.rank)) && Number.isFinite(Number(f?.d?.guildInfo?.score)));
ck('2014 count>=1', Number(f?.d?.count ?? 0) >= 1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS guildminehex' : 'FAIL guildminehex');
a.ws.close();
process.exit(ok ? 0 : 1);
