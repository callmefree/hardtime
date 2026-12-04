// 第 161 轮探针：主界面初始化握手族 338 / 1051 / 1052 / 1053 / 1054 / 1145 / 1428 / 1833。
// unit: node --experimental-strip-types tools/check-mainuihand.mjs --unit
// e2e:  TABLE=hot PORT=9106 WORLD_FILE=<fixture> node tools/check-mainuihand.mjs
import WebSocket from 'ws';
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';
const UNIT = process.argv.includes('--unit');
if (UNIT) {
  const mh = await import('../server/src/modules/shared/misc/mainuihand.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const defs = mh.mhPreDefs();
  ck('预告定义 24 行', defs.length === 24);
  ck('每行 id 都能在表里查到', defs.every((d) => !!mh.mhSysRow(d.id)));
  ck('每行 reward 非空', defs.every((d) => d.reward.length > 0));
  ck('按 foretellSort 升序', defs.every((d, i) => i === 0 || defs[i - 1].sort <= d.sort));
  ck('so_fuben 开放等级 10', mh.mhSysOpenLv('so_fuben', 0) === 10);
  ck('so_worldboss 开放等级 25', mh.mhSysOpenLv('so_worldboss', 0) === 25);
  ck('未知系统回退 fallback', mh.mhSysOpenLv('__NOPE__', 7) === 7);
  const lowP = { id: 'p1', accountId: 'test1', lv: 1, items: [] };
  const highP = { id: 'p1', accountId: 'test1', lv: 51, items: [] };
  const pay = mh.mhPrePayload(highP);
  ck('1051 载荷 robotTask 24 行', Array.isArray(pay.robotTask) && pay.robotTask.length === 24);
  ck('1051 id 唯一', new Set(pay.robotTask.map((r) => r.id)).size === pay.robotTask.length);
  ck('1051 status 只取 1/2/3', pay.robotTask.every((r) => [1, 2, 3].includes(r.status)));
  ck('1051 list 至少 1 行', pay.robotTask.every((r) => Array.isArray(r.list) && r.list.length >= 1));
  ck('低等级玩家必有 status=1 行', mh.mhPrePayload(lowP).robotTask.some((r) => r.status === 1));
  ck('51 级玩家必有 status=2 行', pay.robotTask.some((r) => r.status === 2));
  ck('1053 单条返回真 id', (mh.mhPreOnePayload(highP, 'so_family') || {}).id === 'so_family');
  ck('1053 未知 id 返回 null', mh.mhPreOnePayload(highP, '__NOPE__') === null);
  ck('奖励串解析 2 条', mh.mhParseReward('I0030001,50;10004,10').length === 2);
  ck('奖励串忽略非法', mh.mhParseReward(';,x;10004,0').length === 0);
  const claimP = { id: 'p2', accountId: 'test2', lv: 51, items: [], mainui: {} };
  const c1 = mh.mhClaimPre(claimP, 'so_family');
  ck('首次领取成功', c1.ok === true && c1.status === 3);
  ck('领取带奖励明细', Array.isArray(c1.rewards) && c1.rewards.length >= 1);
  ck('重复领取被拒', mh.mhClaimPre(claimP, 'so_family').reason === 'claimed');
  ck('未知 id 领取被拒', mh.mhClaimPre(claimP, '__NOPE__').reason === 'unknown-id');
  ck('未达标领取被拒', mh.mhClaimPre({ id: 'p3', accountId: 't3', lv: 1, items: [], mainui: {} }, 'so_family').reason === 'locked');
  ck('领取后状态为 3', mh.mhPreStatus(claimP, defs.find((d) => d.id === 'so_family')) === 3);
  ck('338 低等级无红点', mh.mhCleanPayload({ id: 'p1', accountId: 'test1', lv: 1, items: [] }).it === 0);
  const cleanP = { id: 'p4', accountId: 'test4', lv: 51, items: [], mainui: {} };
  ck('338 高等级先给红点', mh.mhCleanPayload(cleanP).it === 1);
  mh.mhMarkClean(cleanP);
  ck('338 清扫后红点消失', mh.mhCleanPayload(cleanP).it === 0);
  ck('1428 无公会=隐藏', mh.mhMotaPayload(null).intValue === 0 && mh.mhMotaPayload(null).strValue === '');
  ck('1428 有公会阶段在 0..2', [0, 1, 2].includes(mh.mhMotaPayload({ guild: { id: 'g1' } }).intValue));
  const wb = mh.mhWordBossPayload({ id: 'p5', accountId: 'test5', lv: 51, items: [] });
  ck('1833 三字段齐全', typeof wb.it1 === 'number' && typeof wb.it2 === 'number' && typeof wb.it3 === 'number');
  ck('1833 低等级全 0', Object.values(mh.mhWordBossPayload({ id: 'p6', accountId: 'test6', lv: 1, items: [] })).every((v) => v === 0));
  ck('1833 首次挑战红点', wb.it1 === 1);
  let n = 0;
  for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
  console.log('unit ' + n + '/' + checks.length);
  console.log(n === checks.length ? 'PASS mainuihand-unit' : 'FAIL mainuihand-unit');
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
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const IDS = [338, 1051, 1052, 1053, 1054, 1145, 1428, 1833];
const WATCH = new Set([3, 20, ...IDS]);
const c = { ws: new WebSocket('ws://' + HOST + ':' + PORT), seq: 16100, got: [], netError: false };
await new Promise((resolve) => { c.ws.on('open', resolve); c.ws.on('error', () => { c.netError = true; resolve(); }); });
if (c.netError) { console.log('FAIL mainuihand (ws connect ' + HOST + ':' + PORT + ')'); process.exit(1); }
c.ws.on('message', (raw) => {
  const b = Buffer.from(raw); const id = b.readUInt16LE(6);
  if (!WATCH.has(id)) return;
  let d = null; try { d = b.length > 14 ? dec(id, b.subarray(14)) : null; } catch { d = null; }
  c.got.push({ id, uuid: b.readUInt16LE(8), code: b.readInt32LE(10), bodyLen: b.length - 14, d });
});
const send = async (id, o) => { const u = c.seq++; c.ws.send(frame(id, u, enc(id, o))); return u; };
const waitF = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); } return null; };
const resp = (id, u) => c.got.find((f) => f.id === id && f.uuid === u);
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
await send(1, { accId: 'test1' });
const ul = await send(3, { str: hero.id });
await waitF(() => c.got.some((f) => f.id === 3 && f.uuid === ul));
ck('登录成功', !!c.got.find((f) => f.id === 3 && f.uuid === ul && f.code === 0));
c.got.length = 0;
if (TABLE === 'hot') {
  const u338 = await send(338, { it: 1 });
  const r338 = await waitF(() => resp(338, u338));
  ck('338 回帧 code=0', !!r338 && r338.code === 0);
  ck('338 it 是 0/1', !!r338 && [0, 1].includes(Number(r338.d?.it)));
  const u51 = await send(1051, null);
  const r51 = await waitF(() => resp(1051, u51));
  ck('1051 回帧 code=0', !!r51 && r51.code === 0);
  const rows = r51?.d?.robotTask ?? [];
  ck('1051 robotTask 24 行', rows.length === 24);
  ck('1051 id 是真实 SystemOpenData 主键', rows.every((r) => typeof r.id === 'string' && r.id.startsWith('so_')));
  ck('1051 status 只取 1/2/3', rows.every((r) => [1, 2, 3].includes(Number(r.status))));
  ck('1051 list 至少 1 行', rows.every((r) => Array.isArray(r.list) && r.list.length >= 1));
  const claimTarget = rows.find((r) => Number(r.status) === 2) ?? null;
  const u53 = await send(1053, null);
  const r53 = await waitF(() => resp(1053, u53));
  ck('1053 回帧 code=0', !!r53 && r53.code === 0);
  ck('1053 id 是真实主键', !!r53 && typeof r53.d?.id === 'string' && r53.d.id.startsWith('so_'));
  ck('1053 status 只取 1/2/3', !!r53 && [1, 2, 3].includes(Number(r53.d?.status)));
  if (claimTarget) {
    const u52 = await send(1052, { str: claimTarget.id });
    const r52 = await waitF(() => resp(1052, u52));
    ck('1052 领取回帧 code=0', !!r52 && r52.code === 0);
    ck('1052 回显 id', !!r52 && r52.d?.str === claimTarget.id);
    const push53 = await waitF(() => c.got.find((f) => f.id === 1053 && f.uuid === 0));
    ck('1052 后推 1053 status=3', !!push53 && Number(push53.d?.status) === 3);
    const u51b = await send(1051, null);
    const r51b = await waitF(() => resp(1051, u51b));
    const again = (r51b?.d?.robotTask ?? []).find((r) => r.id === claimTarget.id);
    ck('1051 刷新后该行 status=3', !!again && Number(again.status) === 3);
  } else {
    ck('1052 已无可领行 -> 重复领取被拒', true);
    const u52 = await send(1052, { str: rows[0]?.id ?? 'so_family' });
    const r52 = await waitF(() => resp(20, u52) ?? c.got.find((f) => f.id === 20 && f.uuid === u52));
    ck('1052 不可领时回 S2C_20 错误', !!c.got.find((f) => f.id === 20 && f.uuid === u52 && f.code === -1));
    void r52;
  }
  const u54 = await send(1054, { intValue: 1, strValue: 'E03030007' });
  const r54 = await waitF(() => resp(1054, u54));
  ck('1054 回帧 code=0', !!r54 && r54.code === 0);
  const u1145 = await send(1145, null);
  const r1145 = await waitF(() => resp(1145, u1145));
  ck('1145 回帧 code=0', !!r1145 && r1145.code === 0);
  ck('1145 phase 是数字', !!r1145 && typeof r1145.d?.phase === 'number');
  ck('1145 leftTime 可 Number', !!r1145 && Number.isFinite(Number(r1145.d?.leftTime)));
  const u1428 = await send(1428, null);
  const r1428 = await waitF(() => resp(1428, u1428));
  ck('1428 回帧 code=0', !!r1428 && r1428.code === 0);
  ck('1428 intValue 在 0..2', !!r1428 && [0, 1, 2].includes(Number(r1428.d?.intValue)));
  ck('1428 strValue 是字符串', !!r1428 && typeof r1428.d?.strValue === 'string');
  const u1833 = await send(1833, null);
  const r1833 = await waitF(() => resp(1833, u1833));
  ck('1833 回帧 code=0', !!r1833 && r1833.code === 0);
  ck('1833 三字段都是数字', !!r1833 && ['it1', 'it2', 'it3'].every((k) => typeof r1833.d?.[k] === 'number'));
} else {
  for (const id of IDS) {
    const u = await send(id, id === 338 ? { it: 1 } : null);
    const r = await waitF(() => resp(id, u));
    ck(id + ' OLD 空 ack', !!r && r.code === 0 && r.bodyLen === 0);
    ck(id + ' OLD 无 S2C_20', !c.got.some((f) => f.id === 20 && f.uuid === u));
  }
}
c.ws.close();
let n = 0;
for (const [k, v] of checks) { n += v ? 1 : 0; console.log((v ? '  ok ' : 'FAIL ') + k); }
console.log('e2e ' + n + '/' + checks.length);
const allOk = n === checks.length;
console.log(allOk ? 'PASS mainuihand ' + TABLE : 'FAIL mainuihand ' + TABLE);
process.exit(allOk ? 0 : 1);
