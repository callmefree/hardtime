// tools/check-shenghen.mjs — 第 123 轮 英雄圣痕 ShengHen 566/567/568/569 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-shenghen.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-shenghen.mjs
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
  const m = await import('../server/src/modules/bag_equip/shenghen.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = {
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 3, sex: 0, money: 999999, gold: 0,
    race: 1, exp: 0, mapId: '1', mapX: 0, mapY: 0, createdAt: 0,
    items: [
      { uuid: 'u1', tempId: 'I0030010', count: 100 },
      { uuid: 'u2', tempId: 'I0030011', count: 100 },
      { uuid: 'u3', tempId: 'I0020125', count: 5 },
    ],
    tasks: [], acceptable: [], doneTasks: [],
  };
  const rows = m.shengHenRows();
  ck('配置行 125 条', rows.length === 125);
  ck('首行 lv1 双材料各 20', rows[0].lv === 1 && rows[0].costItems.length === 2 && rows[0].costItems.every((c) => c.count === 20));
  ck('首行货币 10002 x2000', rows[0].currencies.length === 1 && rows[0].currencies[0].id === 10002 && rows[0].currencies[0].count === 2000);
  ck('末行 lv125', m.shengHenMaxLv() === 125);
  ck('门槛 40/180', m.shengHenOpenGate().lv === 40 && m.shengHenOpenGate().typeLv === 180);
  ck('重置消耗 I0020125 x1', m.shengHenResetCost().length === 1 && m.shengHenResetCost()[0].tempId === 'I0020125' && m.shengHenResetCost()[0].count === 1);
  ck('重置解锁等级 45', m.shengHenResetUnlockLv() === 45);
  ck('未初始化默认 1 级', m.shengHenLevelOf(fake) === 1);
  ck('等级钳制上限', m.shengHenLevelOf({ ...fake, shenghen: { level: 9999 } }) === 125);
  const info = m.shengHenInfo(fake);
  ck('信息 id 对齐', info.id === 'p1');
  ck('信息 vocation 对齐', info.vocation === 3);
  ck('信息 level=1', info.level === 1);
  ck('信息 typeLv>=180', info.typeLv >= 180);
  ck('列表 1 行', m.shengHenListPayload(fake).list.length === 1);
  const up = m.shengHenUpCost(fake);
  ck('1 级升阶消耗非空', !!up && up.lv === 1 && up.costItems.length === 2);
  ck('满级无升阶消耗', m.shengHenUpCost({ ...fake, shenghen: { level: 125 } }) === null);
  ck('1 级重置无退还', m.shengHenResetRefund(fake).length === 0);
  const refund3 = m.shengHenResetRefund({ ...fake, shenghen: { level: 3 } });
  const r3 = (id) => Number((refund3.find((r) => r.tempId === id) ?? {}).count ?? 0);
  ck('3 级重置退还 2 种材料 60/42', refund3.length === 2 && r3('I0030010') === 60 && r3('I0030011') === 42);
  ck('解析材料串容错', m.parseItems('I1,2;;bad').length === 1);
  ck('解析货币串容错', m.parseCurrencies('10002,5;x').length === 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS shenghen-unit' : 'FAIL shenghen-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL shenghen (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([566, 567, 568, 569]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 566; let netError = false;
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
const anyOf = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL shenghen (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

// 566 列表
a.clear(); let u = await a.send(566, null); let f = await waitF(() => resp(a, 566, u));
ck('566 code=0', !!f);
ck('566 list 非空', (f?.d?.list ?? []).length >= 1);
ck('566 id 对齐本人', String(f?.d?.list?.[0]?.id ?? '') === String(hero.id));
ck('566 vocation 下发', Number(f?.d?.list?.[0]?.vocation ?? -1) >= 0);
ck('566 level>=1', Number(f?.d?.list?.[0]?.level ?? 0) >= 1);
ck('566 typeLv>=180 开页签', Number(f?.d?.list?.[0]?.typeLv ?? 0) >= 180);
const lv0 = Number(f?.d?.list?.[0]?.level ?? 0);

// 567 升阶
a.clear(); u = await a.send(567, { str: hero.id }); f = await waitF(() => resp(a, 567, u));
ck('567 code=0（材料/货币已备）', !!f);
ck('567 等级 +1', f ? Number(f.d.level ?? 0) === lv0 + 1 : false);
const lv1 = f ? Number(f.d.level ?? 0) : lv0;
ck('567 返回 id 对齐', String(f?.d?.id ?? '') === String(hero.id));

// 567 非法 id 被拒
a.clear(); u = await a.send(567, { str: 'not-me' }); f = await waitF(() => anyOf(a, 567, u));
ck('567 非法 id 拒绝', !f || f.code !== 0);

// 568 重置预览
a.clear(); u = await a.send(568, { str: hero.id }); f = await waitF(() => resp(a, 568, u));
ck('568 code=0', !!f);
ck('568 items 是数组', Array.isArray(f?.d?.items));
ck('568 有等级时退还非空', lv1 <= 1 ? true : (f?.d?.items ?? []).length >= 1);
ck('568 退还材料 tempId 形如 I…', (f?.d?.items ?? []).every((it) => String(it.tempId ?? '').startsWith('I')));
ck('568 退还数量为正', (f?.d?.items ?? []).every((it) => Number(it.count ?? 0) > 0));

// 569 重置确认
a.clear(); u = await a.send(569, { str: hero.id }); f = await waitF(() => resp(a, 569, u));
ck('569 code=0', !!f);
ck('569 等级回到 1', Number(f?.d?.level ?? 0) === 1);

// 重登后再取一次 566 确认已持久化
a.clear();
await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);
a.clear(); u = await a.send(566, null); f = await waitF(() => resp(a, 566, u));
ck('566 重置后持久化为 1 级', Number(f?.d?.list?.[0]?.level ?? 0) === 1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'PASS shenghen' : 'FAIL shenghen');
try { a.ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);
