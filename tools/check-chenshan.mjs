// tools/check-chenshan.mjs — 第 126 轮 沉山·衬衣 ChenShan 561/562/565/564 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-chenshan.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r126/world.json node tools/check-chenshan.mjs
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
  const m = await import('../server/src/modules/blacksmith/chenshan.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 3, sex: 0, money: 999999, gold: 100,
    race: 1, exp: 0, mapId: '1', mapX: 0, mapY: 0, createdAt: 0,
    items: [
      { uuid: 'u1', tempId: 'I0030010', count: 100 },
      { uuid: 'u2', tempId: 'I0030011', count: 100 },
      { uuid: 'u3', tempId: 'I0020125', count: 5 },
    ],
    tasks: [], acceptable: [], doneTasks: [],
    ...over,
  });
  const lvRows = m.csLvRows();
  const starRows = m.csStarRows();
  ck('衬衣表 300 级', lvRows.length === 300);
  ck('首行 lv1 材料 I0030010 x10', lvRows[0].lv === 1 && lvRows[0].items.length === 1 && lvRows[0].items[0].tempId === 'I0030010' && lvRows[0].items[0].count === 10);
  ck('首行货币 10002 x120', lvRows[0].currencies.length === 1 && lvRows[0].currencies[0].id === 10002 && lvRows[0].currencies[0].count === 120);
  ck('首行 needLv=15', lvRows[0].needLv === 15);
  ck('末行 lv300 无消耗（满级）', m.csLvRow(300).items.length === 0 && m.csLvRow(300).currencies.length === 0);
  ck('满级 300 / 满星 25', m.csMaxLv() === 300 && m.csMaxStar() === 25);
  ck('星级表 25 行', starRows.length === 25);
  ck('一星材料 I0030011 x50 / 10002 x5000', m.csStarRow(1).items[0].tempId === 'I0030011' && m.csStarRow(1).items[0].count === 50 && m.csStarRow(1).currencies[0].count === 5000);
  ck('重置消耗 I0020125 x1', m.csResetCost().length === 1 && m.csResetCost()[0].tempId === 'I0020125' && m.csResetCost()[0].count === 1);
  ck('重置解锁等级 45', m.csResetUnlockLv() === 45);
  ck('系统开放等级 18', m.csOpenLv() === 18);
  ck('未初始化的 51 级玩家自动激活 1/1', m.csInfo(mk()).it1 === 1 && m.csInfo(mk()).it2 === 1);
  ck('未到开放等级的玩家保持 0/0', m.csInfo(mk({ lv: 10 })).it1 === 0);
  const p = mk();
  m.csState(p);
  ck('状态写回存档字段', !!p.chenshan && p.chenshan.lv === 1);
  const plan = m.csLvUpPlan(p);
  ck('升级计划 ok 且 next=2', plan.ok && plan.next === 2);
  ck('升级消耗与表一致', plan.items[0].tempId === 'I0030010' && plan.items[0].count === 10 && plan.currencies[0].count === 120);
  const planLow = m.csLvUpPlan(mk({ chenshan: { lv: 5, star: 1 }, lv: 10 }));
  ck('等级不足时拒绝并给出 need-lv', !planLow.ok && planLow.reason === 'need-lv');
  const planMax = m.csLvUpPlan(mk({ chenshan: { lv: 300, star: 1 } }));
  ck('满级拒绝 max-lv', !planMax.ok && planMax.reason === 'max-lv');
  const sp = m.csStarUpPlan(p);
  ck('升星计划 ok 且 next=2', sp.ok && sp.next === 2);
  ck('升星消耗取当前星级行（1→2 = I0030011 x50 / 10002 x5000）', sp.items[0].tempId === 'I0030011' && sp.items[0].count === 50 && sp.currencies[0].count === 5000);
  const sp2 = m.csStarUpPlan(mk({ chenshan: { lv: 1, star: 2 } }));
  ck('2→3 星消耗 = 160 / 10000', sp2.ok && sp2.items[0].count === 160 && sp2.currencies[0].count === 10000);
  const row100 = m.csLvRow(100);
  const lv100 = m.csLvUpPlan(mk({ lv: 100, chenshan: { lv: 100, star: 1 } }));
  ck('100 级升级消耗与该行一致', lv100.ok && lv100.items[0].count === row100.items[0].count && lv100.currencies[0].count === row100.currencies[0].count);
  const spMax = m.csStarUpPlan(mk({ chenshan: { lv: 1, star: 25 } }));
  ck('满星拒绝 max-star', !spMax.ok && spMax.reason === 'max-star');
  const poor = mk({ items: [] });
  ck('材料不足判定', m.csCanAfford(poor, plan, (pp, t) => (pp.items ?? []).filter((i) => i.tempId === t).reduce((n, i) => n + i.count, 0)) === false);
  const rich = mk();
  ck('材料充足判定', m.csCanAfford(rich, plan, (pp, t) => (pp.items ?? []).filter((i) => i.tempId === t).reduce((n, i) => n + i.count, 0)) === true);
  const preGate = m.csResetPreview(mk({ lv: 40, chenshan: { lv: 3, star: 2 } }));
  ck('角色等级不足 46 时不可重置', !preGate.ok && preGate.reason === 'level-gate');
  const preBase = m.csResetPreview(mk({ chenshan: { lv: 1, star: 1 } }));
  ck('已经是最低等级时不可重置', !preBase.ok && preBase.reason === 'already-base');
  const refund = m.csRefund(mk({ chenshan: { lv: 3, star: 2 } }));
  const rf = (t) => Number((refund.items.find((x) => x.tempId === t) ?? {}).count ?? 0);
  ck('3 级 2 星返还材料 20/50', rf('I0030010') === 20 && rf('I0030011') === 50);
  ck('3 级 2 星返还货币 120+180+5000=5300', refund.money === 5300);
  ck('返还清单数量都为正', refund.items.every((x) => x.count > 0));
  const pre = m.csResetPreview(mk({ chenshan: { lv: 3, star: 2 } }));
  ck('重置预览 ok 且带材料', pre.ok && pre.items.length === 2);
  const rp = mk({ chenshan: { lv: 3, star: 2 } });
  const before = rp.money;
  const res = m.csApplyReset(rp);
  ck('重置后状态回到 1/1', res.ok && rp.chenshan.lv === 1 && rp.chenshan.star === 1);
  ck('重置返还货币金额正确', res.money === 5300 && res.gold === 0);
  m.csRefundMoney(rp, res.money, res.gold);
  ck('货币返还进存档', rp.money === before + 5300);
  ck('解析材料串容错', m.csParseItems('I1,2;;bad').length === 1);
  ck('解析货币串容错', m.csParseCurrencies('10002,5;x').length === 1);
  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS chenshan-unit' : 'FAIL chenshan-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL chenshan (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 561, 562, 563, 564, 565]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 561; let netError = false;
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
if (a.netError()) { console.log('FAIL chenshan (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
const loginF = a.got.find((f) => f.id === 3 && f.uuid === uLogin);
ck('登录包 code=0', !!loginF && loginF.code === 0);
// S2C_3 是 LoginPlayerRes，没有 chenyiLvStar 字段；衬衣数据靠登录后的 S2C_563（updateChenyi）同步
const s563 = await waitF(() => a.got.filter((f) => f.id === 563).pop());
ck('登录后收到 S2C_563 同步衬衣', !!s563 && s563.code === 0);
const lv0 = Number(s563?.d?.it1 ?? 0);
const star0 = Number(s563?.d?.it2 ?? 0);
ck('S2C_563 等级 >=1（开放后自动激活）', lv0 >= 1);
ck('S2C_563 星级 >=1', star0 >= 1);

// 561 升级
a.clear(); let u = await a.send(561, null); let f = await waitF(() => resp(a, 561, u));
ck('561 code=0', !!f);
ck('561 等级 +1', f ? Number(f.d.it ?? 0) === lv0 + 1 : false);
ck('561 未超过满级', Number(f?.d?.it ?? 0) <= 300);
const lv1 = f ? Number(f.d.it ?? 0) : lv0;
const p563 = await waitF(() => a.got.filter((x) => x.id === 563).pop());
ck('561 后补推 S2C_563 且等级一致', !!p563 && Number(p563.d.it1 ?? -1) === lv1);

// 562 升星
a.clear(); u = await a.send(562, null); f = await waitF(() => resp(a, 562, u));
ck('562 code=0', !!f);
ck('562 星级 +1', f ? Number(f.d.it ?? 0) === star0 + 1 : false);
const star1 = f ? Number(f.d.it ?? 0) : star0;

// 565 重置预览
a.clear(); u = await a.send(565, null); f = await waitF(() => anyOf(a, 565, u));
ck('565 有回包', !!f);
ck('565 热更表 code=0', TABLE === 'hot' ? f?.code === 0 : true);
ck('565 items 是数组', Array.isArray(f?.d?.items));
ck('565 返还数量全为正', (f?.d?.items ?? []).every((it) => Number(it.count ?? 0) > 0));
ck('565 返还 tempId 形如 I…', (f?.d?.items ?? []).every((it) => String(it.tempId ?? '').startsWith('I')));
ck('565 升级后有材料可退', lv1 > 1 || star1 > 1 ? (f?.d?.items ?? []).length >= 1 : true);

// 564 重置确认
a.clear(); u = await a.send(564, null); f = await waitF(() => resp(a, 564, u));
ck('564 code=0', !!f);
ck('564 等级回到 1', f ? Number(f.d.it1 ?? 0) === 1 : false);
ck('564 星级回到 1', f ? Number(f.d.it2 ?? 0) === 1 : false);

// 再预览一次：已经是最低等级，必须被拒
a.clear(); u = await a.send(565, null); f = await waitF(() => anyOf(a, 565, u));
ck('565 最低等级时拒绝', !f || f.code !== 0);

// 重登确认 chenyiLvStar 持久化为 1/1
a.clear();
await a.send(1, { accId: 'test1' });
const uRe = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);
const reF = a.got.find((f) => f.id === 3 && f.uuid === uRe);
ck('重登登录包 code=0', !!reF && reF.code === 0);
const re563 = await waitF(() => a.got.filter((f) => f.id === 563).pop());
ck('重登 S2C_563 等级已持久化为 1', Number(re563?.d?.it1 ?? -1) === 1);
ck('重登 S2C_563 星级已持久化为 1', Number(re563?.d?.it2 ?? -1) === 1);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'PASS chenshan' : 'FAIL chenshan');
try { a.ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);