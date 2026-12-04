// tools/check-hof.mjs - 第 175 轮 名人堂 Hof 621 / 622 / 624 验证（只读、可复跑）
// 用法：
//   node tools/check-hof.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-hof.mjs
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

function fakePlayer(id, lv, extra) {
  return Object.assign({
    id, name: id, lv, vocation: 1, race: 1, sex: 1, hp: 100, mp: 100,
    items: [], skills: [], cards: {}, mounts: [], doneTasks: [],
  }, extra ?? {});
}

if (UNIT) {
  const { hofRows, hofRowById, hofQualified, hofStateOf, hofPayload, hofClaim, hofViewPayload } = await import('../server/src/modules/social/hof.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = hofRows();
  ck('配置行 255', rows.length === 255);
  ck('首行 MRT0001', rows[0]?.id === 'MRT0001' && rows[0]?.type1 === 1);
  ck('按 id 查询', hofRowById('MRT0001')?.dec === '本服第一个到达20级的战士');
  const p = fakePlayer('p-hof', 52, { hofClaimed: {} });
  const r1 = hofRowById('MRT0001');
  const r4 = hofRowById('MRT0004');
  const r5 = hofRowById('MRT0005');
  const r6 = hofRowById('MRT0006');
  ck('52 级战士达成 20 级行', hofQualified(p, r1) === true);
  ck('52 级战士达成 50 级行', hofQualified(p, r4) === true);
  ck('52 级战士不达成 60 级行', hofQualified(p, r5) === false);
  ck('战士不达成法师行', hofQualified(p, r6) === false);
  ck('低等级不达成', hofQualified(fakePlayer('p-low', 10), r1) === false);
  ck('副本条件未达成', rows.filter((r) => r.finishCondition !== 'F_PlayerVocLevel').every((r) => hofQualified(p, r) === false));
  ck('未达成 state=1', hofStateOf(fakePlayer('p-low', 1), r1) === 1);
  ck('达成 state=2', hofStateOf(p, r4) === 2);
  ck('已领取 state=3', hofStateOf({ ...p, hofClaimed: { MRT0001: 1 } }, r1) === 3);
  const payloadHot = hofPayload(p, true);
  ck('HOT 621 嵌套 list', Array.isArray(payloadHot.list) && payloadHot.list.length === 1 && Array.isArray(payloadHot.list[0].list));
  ck('HOT 621 verNum=0', payloadHot.list[0].verNum === 0);
  const infos = payloadHot.list[0].list;
  ck('621 info 非空', infos.length >= 1);
  ck('621 info.id 是配置 id', infos.every((x) => /^MRT[0-9]+$/.test(x.id)));
  ck('621 playerInfo 非空', infos.every((x) => Array.isArray(x.playerInfo) && x.playerInfo.length >= 1 && !!x.playerInfo[0].playerMsg));
  ck('621 state 只发 2/3 或兜底 1', infos.every((x) => x.state >= 1 && x.state <= 3));
  const payloadOld = hofPayload(p, false);
  ck('OLD 621 扁平 list', Array.isArray(payloadOld.list) && payloadOld.list.length === infos.length);
  ck('OLD 621 无 verNum 外层', !Object.hasOwn(payloadOld, 'verNum'));
  const claim1 = hofClaim(p, 1);
  ck('622 tab1 领取成功', claim1.ok === true && claim1.rows.length >= 1);
  ck('622 发货非空', claim1.awards.length >= 1 && claim1.awards.every(([id, n]) => typeof id === 'string' && n > 0));
  ck('622 重复领取 0 行', hofClaim(p, 1).rows.length === 0);
  ck('622 非法页签拒绝', hofClaim(p, 99).ok === false);
  ck('领取后 state=3', hofStateOf(p, r1) === 3);
  const view = hofViewPayload(p, p);
  ck('624 playerInfo 非空', Array.isArray(view.playerInfo) && view.playerInfo.length === 1 && view.playerInfo[0].playerMsg.id === 'p-hof');
  ck('624 longValue 数字', Array.isArray(view.longValue) && Number.isFinite(Number(view.longValue[0])));
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS hof-unit' : 'FAIL hof-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL hof (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 20, 621, 622, 624]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2300; let netError = false;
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
const resps = (c, id, uuid0) => c.got.filter((f) => f.id === id && f.uuid === uuid0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL hof (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const uLogin = await a.send(1, { accId: 'test1' });
const auth = await waitF(() => a.got.find((f) => f.id === 1 && f.uuid === uLogin));
ck('登录 test1', auth?.code === 0);
if (auth?.code !== 0) { console.log('FAIL hof login'); process.exit(1); }
await a.send(3, { str: hero.id });
const enter = await waitF(() => a.got.find((f) => f.id === 3));
ck('进入角色', !!enter);
await sleep(250);

const u621 = await a.send(621, null);
const f621 = await waitF(() => resps(a, 621, u621)[0]);
ck('621 code=0', !!f621);
let infos = [];
if (TABLE === 'hot') {
  ck('HOT 621 嵌套 list', Array.isArray(f621?.d?.list) && f621.d.list.length >= 1 && Array.isArray(f621.d.list[0].list));
  infos = f621?.d?.list?.[0]?.list ?? [];
  ck('HOT 621 verNum 数字', typeof f621?.d?.list?.[0]?.verNum === 'number');
} else {
  ck('OLD 621 扁平 list', Array.isArray(f621?.d?.list) && f621.d.list.length >= 1);
  infos = f621?.d?.list ?? [];
}
ck('621 info 非空', infos.length >= 1);
ck('621 info.id 配置 id', infos.every((x) => /^MRT[0-9]+$/.test(String(x.id))));
ck('621 info.playerInfo 非空', infos.every((x) => Array.isArray(x.playerInfo) && x.playerInfo.length >= 1));
ck('621 state 1..3', infos.every((x) => x.state >= 1 && x.state <= 3));

const beforeClaimable = infos.filter((x) => x.state === 2).length;
const tab = TABLE === 'hot' ? { intValue: 1, strValue: '1', verNum: 0 } : { str: '1' };
const u622 = await a.send(622, tab);
const f622 = await waitF(() => a.got.find((f) => f.id === 622 && f.uuid === u622));
ck('622 code=0', f622?.code === 0);
const u621b = await a.send(621, null);
const f621b = await waitF(() => resps(a, 621, u621b)[0]);
const infos2 = TABLE === 'hot' ? (f621b?.d?.list?.[0]?.list ?? []) : (f621b?.d?.list ?? []);
const afterClaimable = infos2.filter((x) => x.state === 2).length;
ck('622 可领行减少或已清空', beforeClaimable === 0 || afterClaimable < beforeClaimable);
ck('622 已领 state=3 存在或本来无可领', beforeClaimable === 0 || infos2.some((x) => x.state === 3));

if (TABLE === 'hot') {
  const u624 = await a.send(624, { str1: '1', str2: hero.id, verNum: 0 });
  const f624 = await waitF(() => resps(a, 624, u624)[0]);
  ck('HOT 624 code=0', !!f624);
  ck('HOT 624 playerInfo 非空', Array.isArray(f624?.d?.playerInfo) && f624.d.playerInfo.length >= 1);
  ck('HOT 624 playerMsg.id 对齐', f624?.d?.playerInfo?.[0]?.playerMsg?.id === hero.id);
  const u624x = await a.send(624, { str1: '1', str2: 'no-such-player', verNum: 0 });
  const f624x = await waitF(() => resps(a, 624, u624x)[0]);
  ck('HOT 624 未知 id 回退非空', Array.isArray(f624x?.d?.playerInfo) && f624x.d.playerInfo.length >= 1);
} else {
  const u624 = await a.send(624, null);
  const f624old = await waitF(() => a.got.find((f) => f.id === 624 && f.uuid === u624));
  ck('OLD 624 空 ack', !f624old || (f624old.code === 0 && !f624old.d));
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? 'ok   ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' hof ' + TABLE);
a.ws.close();
await sleep(50);
process.exit(pass === checks.length ? 0 : 1);
