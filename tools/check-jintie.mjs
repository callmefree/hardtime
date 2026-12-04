// tools/check-jintie.mjs - 第 179 轮 公会津贴赠送 GuildJinTie 1953 / 1954 / 1955 / 1956 验证
// 用法：
//   node tools/check-jintie.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-jintie.mjs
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
const countOf = (p, tempId) => (p.items ?? []).reduce((a, it) => a + (it.tempId === tempId ? Number(it.count) || 0 : 0), 0);
const fakeConsume = (p) => (need) => {
  for (const n of need) {
    const it = (p.items ?? []).find((x) => x.tempId === n.tempId && (Number(x.count) || 0) > 0);
    if (!it) return false;
    it.count = (Number(it.count) || 0) - n.count;
    if (it.count <= 0) p.items = p.items.filter((x) => x !== it);
  }
  return true;
};

if (UNIT) {
  const { jtRows, jtRowOf, jtStateOf, jtOwnedOf, jtRemainOf, myJinTieListPayload, jinTieListPayload, jtSend, jtInfoPayload } = await import('../server/src/modules/guild/guildjintie.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const rows = jtRows();
  ck('配置行 104', rows.length === 104);
  const r11 = jtRowOf('JinTie011');
  ck('JinTie011 次数 10', r11?.times === 10);
  ck('JinTie011 奖励 10004x100', r11?.rewardId === '10004' && r11?.rewardNum === 100);
  ck('JinTie011 道具 I0011006', r11?.wuPinId === 'I0011006');
  ck('JinTie011 place 6', r11?.place === 6);
  ck('未知类型 undefined', jtRowOf('no-such-jt') === undefined);
  const NOW = 1795000000000;
  const p = fakePlayer('p-jt', 52, { items: [{ tempId: 'I0011006', count: 3, uuid: 'u1' }, { tempId: 'I0011001', count: 2, uuid: 'u2' }] });
  const st = jtStateOf(p, NOW);
  ck('台账初始化 day', typeof st.day === 'string' && st.day.length === 10);
  ck('台账初始 sent 空', Object.keys(st.sent).length === 0 && st.records.length === 0);
  st.sent['JinTie011'] = 10;
  const stB = jtStateOf(p, NOW + 86400000);
  ck('跨天重置 sent', Object.keys(stB.sent).length === 0);
  ck('持有数量 I0011006=3', jtOwnedOf(r11, (t) => countOf(p, t)) === 3);
  ck('每日剩余 10', jtRemainOf(stB, r11) === 10);
  const stC = jtStateOf(p, NOW);
  stC.sent['JinTie011'] = 9;
  ck('剩余 1', jtRemainOf(stC, r11) === 1);
  stC.sent['JinTie011'] = 0;
  const u1 = jtSend(p, 1, 'JinTie011', (t) => countOf(p, t), fakeConsume(p), NOW, (q) => ({ id: String(q.id), name: String(q.name) }));
  ck('模式 1 成功', u1.ok === true && u1.strs.length === 1 && u1.strs[0] === 'JinTie011');
  ck('模式 1 消耗 1 件', countOf(p, 'I0011006') === 2);
  ck('模式 1 记录落地', jtStateOf(p, NOW).records.length === 1 && jtStateOf(p, NOW).records[0].typeId === 'JinTie011');
  ck('模式 1 记录时间毫秒串', /^[0-9]{13}$/.test(jtStateOf(p, NOW).records[0].getTime));
  ck('模式 1 计数累加', jtStateOf(p, NOW).sent['JinTie011'] === 1);
  const ownedIds = rows.filter((r) => countOf(p, r.wuPinId) > 0).map((r) => r.id);
  const notOwned = rows.find((r) => countOf(p, r.wuPinId) <= 0);
  const u2 = jtSend(p, 1, notOwned.id, (t) => countOf(p, t), fakeConsume(p), NOW);
  ck('未持有 → no-item', u2.ok === false && u2.reason === 'no-item');
  ck('未持有不误放行', ownedIds.includes(notOwned.id) === false);
  const u3 = jtSend(p, 1, 'no-such', (t) => countOf(p, t), fakeConsume(p), NOW);
  ck('未知类型 → unknown-type', u3.ok === false && u3.reason === 'unknown-type');
  const p2 = fakePlayer('p-jt2', 52, { items: [{ tempId: 'I0011006', count: 20, uuid: 'v1' }] });
  const st2 = jtStateOf(p2, NOW);
  st2.sent['JinTie011'] = 10;
  const u4 = jtSend(p2, 1, 'JinTie011', (t) => countOf(p2, t), fakeConsume(p2), NOW);
  ck('次数上限 → limit-reached', u4.ok === false && u4.reason === 'limit-reached');
  ck('次数上限不消耗道具', countOf(p2, 'I0011006') === 20);
  const p3 = fakePlayer('p-jt3', 52, { items: [{ tempId: 'I0011006', count: 50, uuid: 'w1' }, { tempId: 'I0011001', count: 50, uuid: 'w2' }] });
  const listed = myJinTieListPayload(p3, (t) => countOf(p3, t), NOW);
  const expectTypes = rows.filter((r) => countOf(p3, r.wuPinId) > 0);
  ck('1952 载荷 items>=1', Array.isArray(listed.items) && listed.items.length >= 1);
  ck('1952 只列持有类型', listed.items.every((x) => x.intValue > 0) && listed.items.length === expectTypes.length);
  ck('1952 reCount > 0', listed.reCount > 0);
  const u5 = jtSend(p3, 2, '', (t) => countOf(p3, t), fakeConsume(p3), NOW);
  ck('模式 2 一键全送', u5.ok === true && u5.strs.length === expectTypes.length);
  const n1006 = expectTypes.filter((r) => r.wuPinId === 'I0011006').length;
  const n1001 = expectTypes.filter((r) => r.wuPinId === 'I0011001').length;
  ck('模式 2 各类型扣 1 件', countOf(p3, 'I0011006') === 50 - n1006 && countOf(p3, 'I0011001') === 50 - n1001);
  const empty = fakePlayer('p-jt4', 52, { items: [] });
  const u6 = jtSend(empty, 2, '', (t) => countOf(empty, t), fakeConsume(empty), NOW);
  ck('模式 2 无货 → nothing-to-send', u6.ok === false && u6.reason === 'nothing-to-send');
  const listEmpty = myJinTieListPayload(empty, (t) => countOf(empty, t), NOW);
  ck('1952 空背包仍 >=1 行', listEmpty.items.length === 1 && listEmpty.items[0].intValue === 0);
  const log1 = jinTieListPayload(NOW, p);
  ck('1951 载荷 items>=1', Array.isArray(log1.items) && log1.items.length >= 1);
  ck('1951 time 是数字串', log1.items.every((x) => /^[0-9]+$/.test(String(x.time))));
  ck('1951 reCount 数字', Number.isFinite(Number(log1.reCount)));
  const info = jtInfoPayload(p, 'JinTie011', NOW, (q) => ({ id: String(q.id), name: String(q.name) }));
  ck('1954 jinTieId 对齐', info.jinTieId === 'JinTie011');
  ck('1954 getInfo >=1 行', Array.isArray(info.getInfo) && info.getInfo.length >= 1);
  ck('1954 getCount 与记录一致', info.getCount >= 1 && info.getNum >= 100);
  const info2 = jtInfoPayload(p, 'no-such-jt', NOW, (q) => ({ id: String(q.id), name: String(q.name) }));
  ck('1954 未知类型回退首选行', info2.jinTieId === 'JinTie011' && info2.getInfo.length >= 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS jintie-unit' : 'FAIL jintie-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL jintie (missing test1 in ' + WORLD + ')'); process.exit(1); }
const { jtRows } = await import('../server/src/modules/guild/guildjintie.ts');
const jtRowsAll = jtRows();
const owned = (hero.items ?? []).reduce((acc, it) => {
  const t = String(it.tempId ?? '');
  acc[t] = (acc[t] ?? 0) + (Number(it.count) || 0);
  return acc;
}, {});
const sendableTypes = jtRowsAll.filter((r) => (owned[r.wuPinId] ?? 0) > 0);

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([1, 3, 4, 20, 1951, 1952, 1953, 1954, 1955, 1956]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 2400; let netError = false;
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
  return { ws, send, got, opened, netError: () => netError };
}
const waitF = async (fn, ms = 3000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resps = (c, id, uuid0) => c.got.filter((f) => f.id === id && f.uuid === uuid0 && f.code === 0);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL jintie (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);
const uLogin = await a.send(1, { accId: 'test1' });
const auth = await waitF(() => a.got.find((f) => f.id === 1 && f.uuid === uLogin));
ck('登录 test1', auth?.code === 0);
if (auth?.code !== 0) { console.log('FAIL jintie login'); process.exit(1); }
await a.send(3, { str: hero.id });
ck('进入角色', !!(await waitF(() => a.got.find((f) => f.id === 3))));
await sleep(300);

const u1951 = await a.send(1951, null);
const f1951 = await waitF(() => a.got.find((f) => f.id === 1951 && f.uuid === u1951));
ck('1951 code=0', f1951?.code === 0);
const u1952 = await a.send(1952, null);
const f1952 = await waitF(() => a.got.find((f) => f.id === 1952 && f.uuid === u1952));
ck('1952 code=0', f1952?.code === 0);
if (TABLE === 'hot') {
  ck('1951 items >=1 行', Array.isArray(f1951?.d?.items) && f1951.d.items.length >= 1);
  ck('1951 time 数字串', (f1951?.d?.items ?? []).every((x) => /^[0-9]+$/.test(String(x.time))));
  ck('1951 jinTieId 命中配置', (f1951?.d?.items ?? []).every((x) => /^JinTie[0-9]+$/.test(String(x.jinTieId))));
  ck('1952 items >=1 行', Array.isArray(f1952?.d?.items) && f1952.d.items.length >= 1);
  ck('1952 reCount 数字', typeof f1952?.d?.reCount === 'number');
} else {
  ck('OLD 1951 空 ack', f1951?.code === 0 && !f1951?.d);
  ck('OLD 1952 空 ack', f1952?.code === 0 && !f1952?.d);
}
const ownedAny = sendableTypes.length > 0;

if (TABLE === 'hot') {
  const target = sendableTypes[0]?.id;
  const u1953 = await a.send(1953, { strValue: target ?? 'JinTie011', intValue: 1 });
  const f1953 = await waitF(() => a.got.find((f) => f.id === 1953 && f.uuid === u1953));
  ck('1953 有回帧', !!f1953);
  if (ownedAny) {
    ck('1953 赠送成功 code=0', f1953?.code === 0);
    ck('1953 strs >=1 行', Array.isArray(f1953?.d?.strs) && f1953.d.strs.length >= 1);
    const push = await waitF(() => a.got.find((f) => f.id === 1956 && f.uuid === 0));
    ck('1956 推送', !!push);
    ck('1956 strs 与 1953 一致', JSON.stringify(push?.d?.strs ?? []) === JSON.stringify(f1953?.d?.strs ?? []));
    const u1952b = await a.send(1952, null);
    const f1952b = await waitF(() => resps(a, 1952, u1952b)[0]);
    ck('1953 后 1952 仍 >=1 行', Array.isArray(f1952b?.d?.items) && f1952b.d.items.length >= 1);
  } else {
    ck('1953 无道具 code=-1', f1953?.code === -1);
    ck('1953 失败仍给 strs 1 行', Array.isArray(f1953?.d?.strs) && f1953.d.strs.length >= 1);
  }
  const u1954 = await a.send(1954, { str: 'JinTie011' });
  const f1954 = await waitF(() => resps(a, 1954, u1954)[0]);
  ck('1954 code=0', !!f1954);
  ck('1954 jinTieId 对齐', f1954?.d?.jinTieId === 'JinTie011');
  ck('1954 getInfo >=1 行', Array.isArray(f1954?.d?.getInfo) && f1954.d.getInfo.length >= 1);
  ck('1954 getTime 数字串', (f1954?.d?.getInfo ?? []).every((x) => /^[0-9]+$/.test(String(x.getTime))));
  const u1955 = await a.send(1955, { str: 'JinTie011' });
  const f1955 = await waitF(() => a.got.find((f) => f.id === 1955 && f.uuid === u1955));
  ck('1955 code=0 无包体', f1955?.code === 0 && !f1955?.d);
} else {
  for (const id of [1953, 1954, 1955]) {
    const u = await a.send(id, id === 1953 ? { strValue: 'JinTie011', intValue: 1 } : { str: 'JinTie011' });
    const f = await waitF(() => a.got.find((x) => x.id === id && x.uuid === u));
    ck('OLD ' + id + ' 空 ack', f?.code === 0 && !f?.d);
  }
  ck('OLD 无 1956 推送', !a.got.some((f) => f.id === 1956));
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? 'ok   ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log((pass === checks.length ? 'PASS' : 'FAIL') + ' jintie ' + TABLE);
a.ws.close();
await sleep(50);
process.exit(pass === checks.length ? 0 : 1);
