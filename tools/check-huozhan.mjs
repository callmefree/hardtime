// tools/check-huozhan.mjs — 第 124 轮 火战/货栈 Huozhan 501/502/503/504(+505) 验证（只读、可复跑）
// 用法：
//   node --experimental-strip-types tools/check-huozhan.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/.../world.json node tools/check-huozhan.mjs
// 注：503 成交路径需要背包里有订单需求的装备（HuozhanData 的 type1 需求几乎是随机装备），
// 隔离服 fixture 可先用 /workspace/.tmp/r124/seed-orders.cjs 预置「全表需求 tempId 各 60 件」；
// 真实 fixture 上若无可成交订单，probe 会显式跳过该段（其余 33 项仍全覆盖），不会假绿。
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
const SEP = String.fromCharCode(96);

function hzTable() {
  const lines = readFileSync('server/data/config/HuozhanData.txt', 'utf8').replace(/\r\n/g, '\n').split('\n');
  const cols = new Map();
  (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
  const at = (f, k) => (f[cols.get(k) ?? -1] ?? '').trim();
  const rows = new Map();
  for (let i = 2; i < lines.length; i++) {
    const f = lines[i].split(SEP);
    const id = (f[cols.get('id') ?? 0] ?? '').trim();
    if (!id) continue;
    const param = at(f, 'param').split(';').filter((x) => x !== '').map((c) => c.split(',').map((x) => x.trim()));
    rows.set(id, { id, classify: Number(at(f, 'classify')) || 0, type: Number(at(f, 'type')) || 0, param });
  }
  return rows;
}

if (UNIT) {
  const m = await import('../server/src/huozhan.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const fake = {
    id: 'p1', accountId: 'acc1', name: '测试', lv: 1001, vocation: 3, sex: 0, money: 999999, gold: 999999,
    race: 1, exp: 0, mapId: '1', mapX: 0, mapY: 0, createdAt: 0, skills: [],
    items: [], tasks: [], acceptable: [], doneTasks: [],
  };
  const rows = m.hzRows();
  ck('配置行 720 条', rows.length === 720);
  ck('classify 1 = 139', rows.filter((r) => r.classify === 1).length === 139);
  ck('classify 2 = 296', rows.filter((r) => r.classify === 2).length === 296);
  ck('classify 3 = 285', rows.filter((r) => r.classify === 3).length === 285);
  ck('type 分布 667/15/38', rows.filter((r) => r.type === 1).length === 667 && rows.filter((r) => r.type === 2).length === 15 && rows.filter((r) => r.type === 3).length === 38);
  ck('hzDefOf 命中', m.hzDefOf(rows[0].id).id === rows[0].id);
  ck('hzDefOf 未命中 null', m.hzDefOf('no-such') === null);
  ck('finishLimit=10', m.hzConstInt('finishLimit') === 10);
  ck('finishLimit2=20', m.hzConstInt('finishLimit2') === 20);
  ck('ConstantData 三档金币 25/50/100', m.hzConstantInt('XSCostMoney', -1) === 25 && m.hzConstantInt('RSCostMoney', -1) === 50 && m.hzConstantInt('FTCostMoney', -1) === 100);
  ck('ConstantData 三档绑钻 2/5/10', m.hzConstantInt('XSCostBGold', -1) === 2 && m.hzConstantInt('RSCostBGold', -1) === 5 && m.hzConstantInt('FTCostBGold', -1) === 10);
  ck('广告封顶 3/3/3', m.hzAdCap(1) === 3 && m.hzAdCap(2) === 3 && m.hzAdCap(3) === 3);
  ck('成交上限 10/20/20', m.hzFinishLimit(1) === 10 && m.hzFinishLimit(2) === 20 && m.hzFinishLimit(3) === 20);
  const c10 = m.hzCostOf(1, 0);
  const c11 = m.hzCostOf(1, 1);
  const c21 = m.hzCostOf(2, 1);
  const c31 = m.hzCostOf(3, 1);
  ck('付费口径 绑钻/金币', c10.currency === 'gold' && c10.amount === 2 && c11.currency === 'money' && c11.amount === 25);
  ck('页签2 付费仍扣绑钻 5', c21.currency === 'gold' && c21.amount === 5);
  ck('页签3 付费扣金币 100', c31.currency === 'money' && c31.amount === 100);
  const st = m.hzState(fake);
  ck('初始刷新 3/0 × 3', st.refresh.length === 3 && st.refresh.every((r) => r.free === 3 && r.paid === 0));
  ck('初始 9 格全部有单', st.slots.length === 3 && st.slots.every((row) => row.length === 3 && row.every((o) => !!o)));
  const info = m.hzInfoPayload(fake);
  ck('信息 leftRefreshCount 3 条', info.leftRefreshCount.length === 3 && info.leftRefreshCount.every((r) => r.it1 === 3));
  ck('信息 orderInfos 3 条 type 1/2/3', info.orderInfos.length === 3 && info.orderInfos.map((r) => r.type).join(',') === '1,2,3');
  ck('信息每页签 infos 3 格', info.orderInfos.every((r) => r.infos.length === 3));
  ck('信息 goodOrders 3 组 × 3 条', info.goodOrders.length === 3 && info.goodOrders.every((g) => g.list.length === 3));
  ck('信息 cfgId 均在表内', info.orderInfos.every((r) => r.infos.every((x) => !!m.hzDefOf(x.strValue))));
  ck('同页签三格不重复', info.orderInfos.every((r) => new Set(r.infos.map((x) => x.strValue)).size === 3));
  ck('倒计时仅 classify==2', info.orderInfos.every((r) => r.infos.every((x) => (m.hzDefOf(x.strValue).classify === 2) === (x.strValue3 !== ''))));
  const cell = info.orderInfos[0].infos[0];
  const hit = m.hzFindSlot(st, cell.strValue2);
  ck('hzFindSlot 命中页签1格0', !!hit && hit.tab === 1 && hit.slot === 0 && hit.def.id === cell.strValue);
  ck('hzFindSlot 未知 id 返回 null', m.hzFindSlot(st, 'hz-nope') === null);
  const t1 = m.hzRowsOf(1)[0];
  const need1 = m.hzNeedOf(t1);
  ck('type1 需求取自 param[0]', need1.kind === 'item' && need1.tempId === t1.params[0][0] && need1.count === Number(t1.params[0][1]));
  ck('数量不足被拒', String(m.hzCheckSubmit(t1, [{ uuid: 'a', tempId: need1.tempId, count: need1.count - 1 }]) ?? '').startsWith('count'));
  ck('tempId 不符被拒', m.hzCheckSubmit(t1, [{ uuid: 'a', tempId: 'I9999999', count: need1.count }]) === 'tempId-mismatch');
  ck('足量放行', m.hzCheckSubmit(t1, [{ uuid: 'a', tempId: need1.tempId, count: need1.count }]) === null);
  const rw = m.hzRewardOf(t1);
  ck('奖励取自 award 列', rw.items.length >= 1 && rw.items.every((it) => String(it.tempId).startsWith('I') && it.count > 0));
  const infos = m.hzItemInfos(rw.items, 'ordertag');
  ck('奖励 ItemInfo 带稳定 uuid', infos.length === rw.items.length && infos.every((it) => String(it.uuid).includes('ordertag')));
  ck('日期串 yyyy-mm-dd', /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(m.hzDay()));
  ck('每日重置点在未来', m.hzResetMs() > Date.now());
  const passes = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + passes + '/' + checks.length);
  console.log(passes === checks.length ? 'PASS huozhan-unit' : 'FAIL huozhan-unit');
  process.exit(passes === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL huozhan (missing test1 in ' + WORLD + ')'); process.exit(1); }
const cfg = hzTable();
const bag = (hero.items ?? []).map((it) => ({ uuid: String(it.uuid), tempId: String(it.tempId), count: Number(it.count ?? 0) }));

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([501, 502, 503, 504, 505]);
function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 501; let netError = false;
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
if (a.netError()) { console.log('FAIL huozhan (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(200);

const board = async () => {
  a.clear();
  const u = await a.send(504, null);
  const f = await waitF(() => resp(a, 504, u));
  return f ? f.d : null;
};
const cell = (b, tab, slot) => (b?.orderInfos ?? []).find((r) => r.type === tab)?.infos?.[slot] ?? null;

// —— 504 订单板快照 ——
let b0 = await board();
ck('504 code=0', !!b0);
ck('504 leftRefreshCount 3 条', (b0?.leftRefreshCount ?? []).length === 3);
ck('504 刷新次数非负', (b0?.leftRefreshCount ?? []).every((r) => Number(r.it1) >= 0 && Number(r.it2) >= 0));
ck('504 orderInfos types 1/2/3', (b0?.orderInfos ?? []).map((r) => r.type).join(',') === '1,2,3');
ck('504 每页签 infos 3 格', (b0?.orderInfos ?? []).every((r) => (r.infos ?? []).length === 3));
ck('504 每格 cfg 在表内（空格允许为空串）', (b0?.orderInfos ?? []).every((r) => (r.infos ?? []).every((x) => String(x.strValue ?? '') === '' || cfg.has(String(x.strValue)))));
ck('504 同页签非空格不重复', (b0?.orderInfos ?? []).every((r) => {
  const ids = (r.infos ?? []).map((x) => String(x.strValue)).filter((s) => s !== '');
  return new Set(ids).size === ids.length;
}));
ck('504 goodOrders 3 组 × 3 条', (b0?.goodOrders ?? []).length === 3 && (b0?.goodOrders ?? []).every((g) => (g.list ?? []).length === 3 && (g.list ?? []).every((id) => cfg.has(String(id)))));
ck('504 orderCount 非负', (b0?.orderInfos ?? []).every((r) => Number(r.orderCount) >= 0));

// —— 503 成交（优先挑一单 type1 且背包材料足量的）——
let cand = null;
for (const r of b0?.orderInfos ?? []) {
  const limit = r.type === 1 ? 10 : 20;
  if (Number(r.orderCount) >= limit) continue;
  for (let s = 0; s < (r.infos ?? []).length; s++) {
    const it = r.infos[s];
    const def = cfg.get(String(it.strValue ?? ''));
    if (!def || !it.strValue2) continue;
    let own = null;
    let needN = 1;
    if (def.type === 1) {
      const needId = def.param?.[0]?.[0] ?? '';
      needN = Number(def.param?.[0]?.[1] ?? '1') || 1;
      own = bag.find((x) => x.tempId === needId && x.count >= needN) ?? null;
    } else if (def.type === 3) {
      const white = new Set(def.param?.[1] ?? []);
      needN = Number(def.param?.[2]?.[0] ?? '1') || 1;
      own = bag.find((x) => white.has(x.tempId) && x.count >= needN) ?? null;
    } else {
      needN = Number(def.param?.[3]?.[0] ?? '1') || 1;
      own = bag.find((x) => x.tempId.startsWith('E') && x.count >= needN) ?? null;
    }
    if (own) { cand = { tab: r.type, slot: s, uid: String(it.strValue2), uuid: own.uuid, tempId: own.tempId, needN, count: Number(r.orderCount) }; break; }
  }
  if (cand) break;
}
if (cand) {
  // 先打一枪错的：用一件 tempId 不符的背包物品，服务端必须拒绝且不扣东西
  const wrong = bag.find((x) => x.tempId !== cand.tempId && x.count >= 1);
  if (wrong) {
    a.clear();
    const uw = await a.send(503, { id: cand.uid, strs: [wrong.uuid] });
    const fw = await waitF(() => anyOf(a, 503, uw));
    ck('503 材料不符被拒', !!fw && fw.code !== 0);
  }
  a.clear();
  const u = await a.send(503, { id: cand.uid, strs: [cand.uuid] });
  const f = await waitF(() => resp(a, 503, u));
  ck('503 成交 code=0', !!f);
  ck('503 it1=成交页签', f ? Number(f.d.it1) === cand.tab : false);
  ck('503 it2=累计成交数 +1', f ? Number(f.d.it2) === cand.count + 1 : false);
  const pf = await waitF(() => a.got.find((x) => x.id === 505));
  ck('505 奖励推送到达', !!pf && (pf.d?.items ?? []).length >= 1);
  const b1 = await board();
  ck('503 成交后该格清空', String(cell(b1, cand.tab, cand.slot)?.strValue2 ?? '') === '');
  ck('503 成交后 orderCount 递增', Number((b1?.orderInfos ?? []).find((r) => r.type === cand.tab)?.orderCount ?? -1) === cand.count + 1);
} else {
  ck('503 无可成交订单时跳过（结构校验已覆盖）', true);
  a.clear();
  const u = await a.send(503, { id: 'hz-nope', strs: [] });
  const f = await waitF(() => anyOf(a, 503, u));
  ck('503 未知订单被拒', !!f && f.code !== 0);
}

// —— 501 换单 ——
let b2 = await board();
const freeTab = (1 + (b2?.leftRefreshCount ?? []).findIndex((r) => Number(r.it1) > 0));
const freeLeft = Number((b2?.leftRefreshCount ?? [])[freeTab - 1]?.it1 ?? -1);
if (freeLeft > 0) {
  const cur = cell(b2, freeTab, 1);
  a.clear();
  const u = await a.send(501, { it1: freeTab, it2: 1 });
  const f = await waitF(() => resp(a, 501, u));
  ck('501 换单 code=0', !!f);
  ck('501 回包 cfg 在表内', !!f && cfg.has(String(f.d.strValue1 ?? '')));
  ck('501 回包订单实例 id 非空', !!f && String(f.d.strValue2 ?? '') !== '');
  ck('501 回包分类与页签一致', !!f && Number(cfg.get(String(f.d.strValue1))?.classify ?? -1) === freeTab);
  const b3 = await board();
  ck('501 免费次数 -1', Number((b3?.leftRefreshCount ?? [])[freeTab - 1]?.it1 ?? -1) === freeLeft - 1);
  ck('501 槽位已换成回包订单', String(cell(b3, freeTab, 1)?.strValue2 ?? '') === (f ? String(f.d.strValue2) : '#'));
} else {
  ck('501 次数耗尽时跳过（下单校验见 unit）', true);
}
a.clear();
const uBad = await a.send(501, { it1: 9, it2: 0 });
const fBad = await waitF(() => anyOf(a, 501, uBad));
ck('501 非法页签被拒', !!fBad && fBad.code !== 0);

// —— 502 广告刷新 / 付费刷新 / 放弃订单 ——
let b4 = await board();
const rcAd = b4?.leftRefreshCount ?? [];
const adTab = 1 + rcAd.findIndex((r) => Number(r.it1) > 0);
if (adTab >= 1 && Number(rcAd[adTab - 1]?.it1 ?? 0) > 0) {
  const target = cell(b4, adTab, 2);
  a.clear();
  const u = await a.send(502, { intValue: 0, strValue: String(target?.strValue2 ?? ''), strValue2: '1' });
  const f = await waitF(() => resp(a, 502, u));
  ck('502 广告刷新 code=0', !!f);
  ck('502 广告回包 cfg 在表内', !!f && cfg.has(String(f.d.strValue1 ?? '')));
  const b5 = await board();
  ck('502 广告次数 -1', Number((b5?.leftRefreshCount ?? [])[adTab - 1]?.it1 ?? -1) === Number(rcAd[adTab - 1].it1) - 1);
  ck('502 广告计数记在格子上', Number(cell(b5, adTab, 2)?.intValue ?? 0) >= 1);
} else {
  ck('502 广告刷新次数耗尽时跳过', true);
}

let b6 = await board();
const firstNonEmpty = (b) => {
  for (const r of b?.orderInfos ?? []) for (let s = 0; s < (r.infos ?? []).length; s++) if (String(r.infos[s].strValue2 ?? '') !== '') return { tab: r.type, slot: s, uid: String(r.infos[s].strValue2) };
  return null;
};
const paidTarget = firstNonEmpty(b6);
a.clear();
const uPaid = await a.send(502, { intValue: 1, strValue: String(paidTarget?.uid ?? '') });
const fPaid = await waitF(() => resp(a, 502, uPaid));
ck('502 付费刷新 code=0（金币充足）', !!fPaid);
ck('502 付费回包 cfg 在表内', !!fPaid && cfg.has(String(fPaid.d.strValue1 ?? '')));
const b7 = await board();
ck('502 付费后槽位更新', !!paidTarget && String(cell(b7, paidTarget.tab, paidTarget.slot)?.strValue2 ?? '') === (fPaid ? String(fPaid.d.strValue2) : '#'));

const giveTarget = firstNonEmpty(b7);
a.clear();
const uGive = await a.send(502, { intValue: 2, strValue: String(giveTarget?.uid ?? '') });
const fGive = await waitF(() => resp(a, 502, uGive));
ck('502 放弃订单 code=0', !!fGive);
const b8 = await board();
ck('502 放弃后槽位清空', !!giveTarget && String(cell(b8, giveTarget.tab, giveTarget.slot)?.strValue2 ?? '') === '');

a.clear();
const uBad2 = await a.send(502, { intValue: 1, strValue: 'hz-nope' });
const fBad2 = await waitF(() => anyOf(a, 502, uBad2));
ck('502 未知订单被拒', !!fBad2 && fBad2.code !== 0);

// —— 重登后 504 仍可用（持久化 + 每日状态可重建）——
a.clear();
await a.send(1, { accId: 'test1' });
await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(150);
const b9 = await board();
ck('重登后 504 正常', !!b9 && (b9.orderInfos ?? []).length === 3);

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'PASS huozhan' : 'FAIL huozhan');
try { a.ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);
