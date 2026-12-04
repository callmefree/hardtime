// tools/check-qshuanhua.mjs — 第 143 轮 全身幻化 WholeHuanHua 族 697 / 698 / 700 + 699 实化 验证（可复跑、幂等）
// 用法：
//   node --experimental-strip-types tools/check-qshuanhua.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r143/world.json node tools/check-qshuanhua.mjs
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
  const m = await import('../server/src/modules/bag_equip/qshuanhua.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 1, sex: 0, money: 999999, gold: 5000,
    race: 1, exp: 0, mapId: 'f1001', mapX: 0, mapY: 0, createdAt: 0,
    huanCoin: 40000,
    items: [
      { uuid: 'u1', tempId: 'I0140140', count: 1 },
      { uuid: 'u2', tempId: 'I0140147', count: 3 },
    ],
    tasks: [], acceptable: [], doneTasks: [],
    ...over,
  });

  // —— 表解析 ——
  const rows = m.qsRows();
  ck('SpecialHuanhuaData 解析出 14 行（v115 整表）', rows.length === 14);
  const r0 = m.qsRowById('1000100');
  ck('1000100 材料 I0140140 / 解锁价 15', !!r0 && r0.itemId === 'I0140140' && r0.unlockCost === 15);
  ck('1000100 只给 1 职业且 place=99（WholeBodyIdx）', !!r0 && r0.vocation.join(',') === '1' && r0.place.includes(99));
  const rSkin = m.qsRowById('1000111');
  ck('1000111 是种族皮肤（isRaceSkin=1 race=7）', !!rSkin && rSkin.isRaceSkin === 1 && rSkin.race === 7);
  ck('v115 职业放宽 1000106/1000107/1000110/1000111 含 9/10',
    !!m.qsRowById('1000106')?.vocation.includes(10) &&
    !!m.qsRowById('1000107')?.vocation.includes(9) &&
    !!m.qsRowById('1000110')?.vocation.includes(10) &&
    !!m.qsRowById('1000111')?.vocation.includes(9));
  const r112 = m.qsRowById('1000112');
  const r113 = m.qsRowById('1000113');
  ck('1000112 神龙尊者（I0140213 / 15 币 / 种族 6）', !!r112 && r112.itemId === 'I0140213' && r112.unlockCost === 15 && r112.isRaceSkin === 1 && r112.race === 6);
  ck('1000113 魂蔷薇（I0140214 / 15 币 / 种族 1）', !!r113 && r113.itemId === 'I0140214' && r113.unlockCost === 15 && r113.isRaceSkin === 1 && r113.race === 1);
  const itemIds = new Set(
    readFileSync('server/data/config/ItemData.txt', 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .slice(2)
      .map((l) => l.split(String.fromCharCode(96))[0]?.trim())
      .filter(Boolean)
  );
  ck('全部 14 行解锁材料/展示道具均存在于 ItemData', rows.every((r) =>
    (!r.itemId || itemIds.has(r.itemId)) &&
    (!r.showEquipId || itemIds.has(r.showEquipId)) &&
    r.tempIds.every((t) => itemIds.has(t))
  ));
  ck('未知 id 查不到', m.qsRowById('nope') === undefined);

  // —— 使用费：max(0, lv-25) * HuanhuaCostData[99]=200 ——
  ck('51 级使用费 5200', m.qsUseCost(51) === 5200);
  ck('25 级使用费 0', m.qsUseCost(25) === 0);
  ck('30 级使用费 1000', m.qsUseCost(30) === 1000);

  // —— 四态 ——
  const p = mk();
  const st0 = m.qsState(p, r0);
  ck('有材料+有钱 = CanUnlock(2)', st0 === m.QS_CAN_UNLOCK);
  const poor = mk({ huanCoin: 0 });
  ck('没钱 = Locked(0)', m.qsState(poor, r0) === m.QS_LOCKED);
  const noItem = mk({ items: [] });
  ck('没材料 = Locked(0)', m.qsState(noItem, r0) === m.QS_LOCKED);
  const pl = m.qsPayload(p);
  ck('载荷 14 行（锁定的也要下发，面板才有格子）', pl.huanHua.length === 14);
  ck('无 player 兜底全 Locked', m.qsPayload(undefined).huanHua.every((x) => x.state === 0));

  // —— 697 解锁 ——
  ck('697 未知 id 拒绝 no-cfg', m.qsUnlock(p, 'nope').reason === 'no-cfg');
  ck('697 没材料拒绝 no-item', m.qsUnlock(mk({ items: [] }), '1000100').reason === 'no-item');
  ck('697 幻化币不足拒绝 no-coin', m.qsUnlock(mk({ huanCoin: 1 }), '1000100').reason === 'no-coin');
  const u1 = m.qsUnlock(p, '1000100');
  ck('697 解锁成功并扣 15 币', u1.ok && u1.cost === 15 && p.huanCoin === 39985);
  ck('697 扣掉 1 件材料', !(p.items ?? []).some((x) => x.tempId === 'I0140140'));
  ck('697 之后状态 UnLocked(1)', m.qsState(p, r0) === m.QS_UNLOCKED);
  const u2 = m.qsUnlock(p, '1000100');
  ck('697 重复解锁幂等（不再扣费）', u2.ok && u2.changed === false && p.huanCoin === 39985);

  // —— 698 使用 ——
  const r6 = m.qsRowById('1000102');
  ck('698 未解锁拒绝 locked', m.qsUse(p, '1000102').reason === 'locked');
  ck('698 未知 id 拒绝 no-cfg', m.qsUse(p, 'nope').reason === 'no-cfg');
  const use1 = m.qsUse(p, '1000100');
  ck('698 使用成功并扣 5200 币', use1.ok && use1.cost === 5200 && p.huanCoin === 39985 - 5200);
  ck('698 之后状态 Using(4)', m.qsState(p, r0) === m.QS_USING);
  const use2 = m.qsUse(p, '1000100');
  ck('698 重复使用同一 id 幂等', use2.ok && use2.changed === false && p.huanCoin === 34785);
  ck('698 幻化币不足拒绝 no-coin', m.qsUse(mk({ huanCoin: 100, qsHuanHua: { unlocked: { '1000100': 1 }, using: '' } }), '1000100').reason === 'no-coin');

  // —— 职业 / 种族门槛 ——
  const pv = mk({ qsHuanHua: { unlocked: { '1000102': 1 }, using: '' } });
  ck('职业不符拒绝 vocation', m.qsUse(pv, '1000102').reason === 'vocation');
  const pr = mk({ qsHuanHua: { unlocked: { '1000107': 1 }, using: '' } });
  ck('种族不符拒绝 race', m.qsUse(pr, '1000107').reason === 'race');
  ck('qsCanWear 同种族通过', m.qsCanWear(mk({ race: 2 }), m.qsRowById('1000107')) === true);
  ck('qsCanWear 异种族拒绝', m.qsCanWear(mk({ race: 1 }), m.qsRowById('1000107')) === false);
  ck('qsCanWear 异职业拒绝', m.qsCanWear(mk({ vocation: 6 }), m.qsRowById('1000100')) === false);

  // —— 700 取消 ——
  ck('700 取消后回到 UnLocked(1)', m.qsCancel(p, '1000100').ok && m.qsState(p, r0) === m.QS_UNLOCKED);
  ck('700 未在使用同 id 幂等', m.qsCancel(p, '1000100').changed === false);
  ck('700 空 id 幂等成功', m.qsCancel(p, '').ok === true);
  ck('qsUsingOf 回穿戴 id', m.qsUsingOf(mk({ qsHuanHua: { unlocked: { '1000100': 1 }, using: '1000100' } })) === '1000100');
  ck('qsUnlockedCount 计数', m.qsUnlockedCount(p) === 1);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS qshuanhua-unit' : 'FAIL qshuanhua-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

// 配置表：直接读文本，保证探针不依赖 TS 模块（e2e 用普通 node 跑）
const cfgRows = (() => {
  const txt = readFileSync('server/data/config/SpecialHuanhuaData.txt', 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n').filter((l) => l.length > 0);
  const head = lines[0].split(String.fromCharCode(96));
  return lines.slice(2).map((line) => {
    const parts = line.split(String.fromCharCode(96));
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
})();
const cfgIds = cfgRows.map((r) => String(r.huanHuaId ?? '').trim()).filter((x) => x !== '');

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const worldData = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = worldData.players.find((p) => p.accountId === 'test1');
const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 11, 15, 20, 697, 698, 699, 700]);

function client(startSeq) {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = startSeq; let netError = false;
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
const waitF = async (fn, ms = 4000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = fn(); if (r) return r; await sleep(40); }
  return null;
};
const resp = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid && f.code === 0);
const push = (c, id) => c.got.find((f) => f.id === id && f.uuid === 0);
const outcome = async (c, id, uuid, ms = 2500) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};
const attrOf = (c, key) => {
  for (let i = c.got.length - 1; i >= 0; i--) {
    const f = c.got[i];
    if (f.id !== 15 || !f.d) continue;
    const hit = (f.d.attrs ?? []).find((a) => Number(a.key) === key);
    if (hit) return Number(hit.value);
  }
  return null;
};

const a = client(6200);
await a.opened;
if (a.netError()) { console.log('FAIL qshuanhua (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
const loginF = a.got.find((f) => f.id === 3 && f.uuid === uLogin && f.code === 0);
ck('登录包 code=0', !!loginF);
const coin0 = Number((loginF?.d?.attrs ?? []).find((x) => Number(x.key) === 10023)?.value ?? -1);
ck('登录包带幻化币 10023', coin0 >= 0);
const login699 = a.got.find((f) => f.id === 699);
ck('登录补推 S2C_699（面板数据来源）', !!login699 && login699.d?.huanHua?.length === 14);

// 699 请求：全量列表，id 集合与配置一致
a.clear();
let u = await a.send(699, null);
const listF = await waitF(() => resp(a, 699, u), 5000);
ck('699 回包 code=0', !!listF);
const list = listF?.d?.huanHua ?? [];
ck('699 返回 14 行', list.length === 14);
ck('699 id 覆盖全部配置号', cfgIds.length === 14 && cfgIds.every((id) => list.some((x) => String(x.id) === id)));
ck('699 state 只取 0/1/2/4', list.every((x) => [0, 1, 2, 4].includes(Number(x.state))));
const stateOf = (arr, id) => Number((arr ?? []).find((x) => String(x.id) === id)?.state ?? -1);

// 目标：1000100（职业 1 / 无种族限制），test1 就是职业 1 种族 1
const TARGET = '1000100';
const st0 = stateOf(list, TARGET);
ck('目标条目存在', st0 >= 0);
ck('目标初始不在 Using 之外的非法态', [0, 1, 2, 4].includes(st0));

// 697 解锁：锁定/可解锁 → 变 1；已解锁 → 幂等成功
a.clear();
u = await a.send(697, { str: TARGET });
const unlockOut = await outcome(a, 697, u, 4000);
ck('697 回 code=0（解锁或幂等）', unlockOut === 'ok');
const push699a = await waitF(() => push(a, 699), 3000);
ck('697 之后补推 S2C_699（客户端没有 netFun[697]）', !!push699a);
const stAfterUnlock = stateOf(push699a?.d?.huanHua, TARGET);
ck('697 之后目标状态 1 或 4', stAfterUnlock === 1 || stAfterUnlock === 4);
const unlockChanged = st0 === 0 || st0 === 2;
const coin1 = attrOf(a, 10023);
if (unlockChanged) {
  ck('697 扣掉的正是配置里的 15 幻化币', coin1 !== null && coin1 === coin0 - 15);
} else {
  ck('697 重复解锁不扣费', coin1 === null || coin1 === coin0);
}

// 698 使用：回包即全量列表（客户端 S2C_698 => initQSHuanhuaInfos）
a.clear();
u = await a.send(698, { str: TARGET });
const useF = await waitF(() => a.got.find((x) => x.id === 698 && x.uuid === u), 4000);
ck('698 回 code=0', !!useF && useF.code === 0);
ck('698 回包带 14 行列表', (useF?.d?.huanHua ?? []).length === 14);
ck('698 之后目标状态 Using(4)', stateOf(useF?.d?.huanHua, TARGET) === 4);
const coin2 = attrOf(a, 10023);
const useCost = Math.max(0, Number(hero.lv ?? 1) - 25) * 200;
ck('698 扣掉的正是 max(0,' + Number(hero.lv ?? 1) + '-25)*200 = ' + useCost,
  st0 === 4 ? (coin2 === null || coin2 === coin0) : (coin2 !== null && coin2 === coin0 - (unlockChanged ? 15 : 0) - useCost));

// 700 取消使用
a.clear();
u = await a.send(700, { str: TARGET });
const cancelF = await waitF(() => a.got.find((x) => x.id === 700 && x.uuid === u), 4000);
ck('700 回 code=0', !!cancelF && cancelF.code === 0);
ck('700 之后目标回到 UnLocked(1)', stateOf(cancelF?.d?.huanHua, TARGET) === 1);

// 失败分支：未知 id / 未解锁
a.clear();
u = await a.send(698, { str: '9999999' });
ck('698 未知 id 回 S2C_20 code=-1', (await outcome(a, 698, u)) === 'err');
a.clear();
u = await a.send(697, { str: '9999999' });
ck('697 未知 id 回 S2C_20 code=-1', (await outcome(a, 697, u)) === 'err');
const lockedId = (list.find((x) => Number(x.state) === 0) ?? {}).id;
if (lockedId) {
  a.clear();
  u = await a.send(698, { str: String(lockedId) });
  ck('698 未解锁条目回 S2C_20 code=-1', (await outcome(a, 698, u)) === 'err');
} else {
  ck('（本次存档没有 Locked 条目，跳过未解锁拒绝分支）', true);
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
console.log(pass === checks.length ? 'PASS qshuanhua' : 'FAIL qshuanhua');
process.exit(pass === checks.length ? 0 : 1);
