// tools/check-springpeak.mjs - 第 115 轮 春节巅峰榜 SpringPeakRankSubView 族 2042/2044/2047 验证（只读、可复跑）
// 用法：
//   node tools/check-springpeak.mjs --unit                              纯逻辑单测（无需服务）
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-springpeak.mjs
// 客户端消费者：client-hot/SpringPeakRankSubView.ts + SpringManager.ts
//   2042 {str:rankId} -> DianFengRankInfo（rankList/topData 必须非空，closeTime 毫秒）
//   2044/2047 IdMsg -> 空 code=0 帧（HOT 表无 resp，服务端用 ctx.push(id,null)）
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
  const { springRankPayload } = await import('../server/src/modules/activity/springpeak.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  for (const id of ['hd_chongqian', 'hd_costgold']) {
    const p = springRankPayload(id, 1777996799000);
    ck(id + ' rankId 回显', p.rankId === id);
    ck(id + ' taskId 非空', typeof p.taskId === 'string' && p.taskId.length > 0);
    ck(id + ' rankList 非空', Array.isArray(p.rankList) && p.rankList.length >= 1);
    ck(id + ' rankList 单行字段', p.rankList.every((x) => Number.isInteger(x.rank) && typeof x.score === 'string'));
    ck(id + ' 无玩家时 topData 为空（无占位假名）', Array.isArray(p.topData) && p.topData.length === 0);
    const pp = springRankPayload(id, 1777996799000, { id: 'p1', name: '真实玩家', lv: 30 });
    ck(id + ' 有玩家时 topData 只含真实玩家', pp.topData.length === 1 && pp.topData[0].playerMsg.name === '真实玩家');
    ck(id + ' closeTime 毫秒', p.closeTime === '1777996799000');
    ck(id + ' 无玩家 myRank=-1', p.myRank === -1);
    ck(id + ' 有玩家 myRank=1 与领奖台一致', pp.myRank === 1);
    ck(id + ' taskStatus=0 未领', p.taskStatus === 0);
  }
  const p2 = springRankPayload('bogus');
  ck('未知 rankId 回落 hd_chongqian', p2.rankId === 'hd_chongqian');
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS springpeak-unit' : 'FAIL springpeak-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL springpeak (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([2042, 2044, 2047]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 1040; let netError = false;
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
const resps = (c, id, sinceUuid) => c.got.filter((f) => f.id === id && f.uuid === sinceUuid && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL springpeak (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);

for (const rankId of ['hd_chongqian', 'hd_costgold']) {
  a.clear();
  const uuid0 = await a.send(2042, { str: rankId });
  const r = await waitF(() => resps(a, 2042, uuid0)[0]?.d);
  ck(rankId + ' 2042 code=0', resps(a, 2042, uuid0).length > 0);
  ck(rankId + ' rankId 回显', r?.rankId === rankId);
  ck(rankId + ' taskId 非空', typeof r?.taskId === 'string' && r.taskId.length > 0);
  ck(rankId + ' rankList 非空', (r?.rankList ?? []).length >= 1);
  ck(rankId + ' topData 非空', (r?.topData ?? []).length >= 1);
  ck(rankId + ' topData name', typeof r?.topData?.[0]?.playerMsg?.name === 'string');
  ck(rankId + ' closeTime 毫秒', Number(r?.closeTime) > 1e12);
  ck(rankId + ' myRank>=1（真实玩家上榜）', Number(r?.myRank) >= 1);
  ck(rankId + ' taskStatus=0', r?.taskStatus === 0);
}

for (const [id, tag] of [[2044, '领任务奖'], [2047, '礼包']]) {
  a.clear();
  const uuid0 = await a.send(id, { str: 'kaifu_task_10001' });
  const r = await waitF(() => resps(a, id, uuid0)[0]);
  ck(id + ' ' + tag + ' code=0 空帧', !!r);
  ck(id + ' ' + tag + ' 无 body', !!r && r.d === null);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('TABLE=' + TABLE + ' HOST=' + HOST + ':' + PORT + ' checks ' + pass + '/' + checks.length);
const ok = pass === checks.length && !a.netError();
console.log(ok ? 'PASS springpeak' : 'FAIL springpeak');
a.ws.close();
process.exit(ok ? 0 : 1);
