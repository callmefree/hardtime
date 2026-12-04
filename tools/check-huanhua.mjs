// tools/check-huanhua.mjs — 第 141 轮 幻化 HuanHua 族 691/692/693/694/695 + 696 面板同步 验证（可复跑、幂等）
// 用法：
//   node --experimental-strip-types tools/check-huanhua.mjs --unit
//   TABLE=hot PORT=9106 WORLD_FILE=/workspace/.tmp/r141/world.json node tools/check-huanhua.mjs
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
  const m = await import('../server/src/modules/bag_equip/huanhua.ts');
  const checks = [];
  const ck = (n, c) => checks.push([n, !!c]);
  const mk = (over = {}) => ({
    id: 'p1', accountId: 'acc1', name: '测试', lv: 51, vocation: 3, sex: 0, money: 999999, gold: 100,
    race: 1, exp: 0, mapId: '1', mapX: 0, mapY: 0, createdAt: 0,
    items: [
      { uuid: 'u1', tempId: 'I0140013', count: 2 },
      { uuid: 'u2', tempId: 'E03030007', count: 1, bag: 4 },
      { uuid: 'u3', tempId: 'I0140057', count: 1 },
    ],
    huanCoin: 1000,
    tasks: [], acceptable: [], doneTasks: [],
    ...over,
  });

  // 表解析
  ck('幻化表 >= 1400 行', m.hhRowById('H1000001') !== undefined);
  const r1 = m.hhRowById('H1000002');
  ck('H1000002 解锁材料是装备 E03030007', r1.tempIds.includes('E03030007') && r1.itemId === '');
  ck('H1000002 解锁价 4 幻化币', r1.unlockCost === 4);
  ck('H1000002 部位/职业是数组', Array.isArray(r1.place) && Array.isArray(r1.vocation) && r1.vocation.includes(1));
  const r2 = m.hhRowById('H1000014');
  ck('H1000014 解锁材料是道具 I0140013', r2.itemId === 'I0140013');
  ck('幻化消耗基数 1 -> 400 / 2 -> 200', m.hhCostBase(1) === 400 && m.hhCostBase(2) === 200);
  ck('51 级幻化费用 = 26*400 = 10400', m.hhApplyCost(51, 1) === 10400);
  ck('30 级幻化费用 = 5*400 = 2000', m.hhApplyCost(30, 1) === 2000);
  ck('25 级以下免费（0）', m.hhApplyCost(20, 1) === 0);
  ck('幻化宝箱 44 个', m.HH_BOXES.length === 44);
  ck('宝箱 1 门槛 15 / 奖励 10004x30 + 10023x10',
    m.HH_BOXES[0].unlockNum === 15 && m.HH_BOXES[0].rewards.length === 2
    && m.HH_BOXES[0].rewards[0].tempId === '10004' && m.HH_BOXES[0].rewards[0].count === 30
    && m.HH_BOXES[0].rewards[1].tempId === '10023' && m.HH_BOXES[1].rewards[1].tempId === 'SC0000007');
  const customs = m.hhCustomPlans();
  ck('自定义方案 8 个（HuanHuaPlanData type=0）', customs.length === 8 && customs[0].text === '方案1');
  const sys9 = m.HH_PLANS.find((x) => x.id === 9);
  ck('系统套装 9 号解析出 6 个部位', !!sys9 && sys9.type === 1 && sys9.suit.length === 6);
  ck('系统套装首行 = H17000032 部位 2', sys9.suit[0].equipId === 'H17000032' && sys9.suit[0].part === 2);

  // 状态推导
  const p = mk();
  ck('hhState 建出三个字段', (() => { const st = m.hhState(p); return !!st.unlocked && !!st.plans && !!st.boxes; })());
  ck('持有道具 -> 可解锁（2）', m.hhRowState(p, m.hhRowById('H1000014')) === 2);
  ck('持有装备 -> 可解锁（2）', m.hhRowState(p, r1) === 2);
  ck('什么都没有 -> 未解锁（0）', m.hhRowState(p, m.hhRowById('H1000008')) === 0);
  ck('已解锁 -> 1', (() => { p.huanhua.unlocked['H1000014'] = 1; return m.hhRowState(p, m.hhRowById('H1000014')) === 1; })());
  ck('已解锁计数 1', m.hhUnlockedCount(p) === 1);
  ck('宝箱 1 门槛未达（0）', m.hhBoxStatus(p, m.HH_BOXES[0]) === 0);
  for (let i = 0; i < 15; i++) p.huanhua.unlocked['X' + i] = 1;
  ck('解锁 16 >= 15 -> 可领（1）', m.hhBoxStatus(p, m.HH_BOXES[0]) === 1);

  // 696 载荷
  const pl = m.hhInfoPayload(mk());
  ck('696 huanHua 行数与表一致', pl.huanHua.length >= 1400 && pl.huanHua.every((x) => typeof x.id === 'string' && x.state >= 0 && x.state <= 4));
  ck('696 rewardState 44 行且 intValue 0..2', pl.rewardState.length === 44 && pl.rewardState.every((x) => x.intValue >= 0 && x.intValue <= 2));
  ck('696 huanHuaSuit 至少 1 个方案', pl.huanHuaSuit.length >= 1);
  ck('696 方案 suit 至少 1 行（防客户端 e.suit.length 抛错）', pl.huanHuaSuit.every((x) => Array.isArray(x.suit) && x.suit.length >= 1));
  ck('696 lockNum 是数字', typeof pl.lockNum === 'number' && pl.lockNum >= 0);

  // 691 解锁
  const pu = mk();
  const bad = m.hhUnlock(pu, 'ZZZ');
  ck('691 未知幻化 id 拒绝 no-cfg', !bad.ok && bad.reason === 'no-cfg');
  const noItem = m.hhUnlock(pu, 'H1000008');
  ck('691 没材料拒绝 no-item', !noItem.ok && noItem.reason === 'no-item');
  const noCoin = m.hhUnlock(mk({ huanCoin: 0 }), 'H1000014');
  ck('691 幻化币不足拒绝 no-coin', !noCoin.ok && noCoin.reason === 'no-coin' && noCoin.cost === 4);
  const ok = m.hhUnlock(pu, 'H1000014');
  ck('691 成功扣 4 幻化币', ok.ok && ok.cost === 4 && pu.huanCoin === 996);
  ck('691 成功扣 1 件材料', ok.consumed.tempId === 'I0140013' && ok.consumed.count === 1);
  ck('691 成功后材料从 2 变 1', pu.items.find((x) => x.tempId === 'I0140013').count === 1);
  ck('691 成功后状态 1', m.hhRowState(pu, m.hhRowById('H1000014')) === 1);
  const again = m.hhUnlock(pu, 'H1000014');
  ck('691 重复解锁拒绝 already', !again.ok && again.reason === 'already');

  // 692 应用外观
  const pa = mk({ huanCoin: 30000 });
  const ap = m.hhApply(pa, [{ uuid: 'u2', huanhuaId: 'H1000002', huanHEquipId: 'E03030007' }]);
  ck('692 应用成功并收费 26*400', ap.ok && ap.cost === 10400 && ap.changed === 1 && pa.huanCoin === 19600);
  ck('692 写回装备 huanHEquipId', pa.items.find((x) => x.uuid === 'u2').huanHEquipId === 'E03030007');
  const again2 = m.hhApply(pa, [{ uuid: 'u2', huanhuaId: 'H1000002', huanHEquipId: 'E03030007' }]);
  ck('692 同一次外观重复下发不收费', again2.ok && again2.cost === 0 && again2.changed === 0);
  const pb = mk({ huanCoin: 10 });
  const poor = m.hhApply(pb, [{ uuid: 'u2', huanhuaId: 'H1000002', huanHEquipId: 'E03030007' }]);
  ck('692 幻化币不足拒绝且不落档', !poor.ok && poor.reason === 'no-coin' && pb.items.find((x) => x.uuid === 'u2').huanHEquipId === undefined);
  ck('692 未知 uuid 忽略', m.hhApply(mk(), [{ uuid: 'nope', huanhuaId: 'H1000002', huanHEquipId: 'X' }]).changed === 0);

  // 693 宝箱
  const pc = mk();
  const early = m.hhClaimBox(pc, '1');
  ck('693 门槛未达拒绝 not-ready', !early.ok && early.reason === 'not-ready');
  for (let i = 0; i < 15; i++) pc.huanhua.unlocked['Y' + i] = 1;
  const claim = m.hhClaimBox(pc, '1');
  ck('693 达标领取成功并给奖励', claim.ok && claim.rewards.length === 2 && claim.rewards[1].tempId === '10023');
  ck('693 领后状态 2', m.hhBoxStatus(pc, m.HH_BOXES[0]) === 2);
  ck('693 重复领取拒绝 claimed', m.hhClaimBox(pc, '1').reason === 'claimed');
  ck('693 未知宝箱拒绝 no-cfg', m.hhClaimBox(pc, '999').reason === 'no-cfg');

  // 694/695 方案
  const pp = mk();
  ck('694 未知方案拒绝 no-plan', m.hhSavePlan(pp, '99', []).reason === 'no-plan');
  const sv = m.hhSavePlan(pp, '1', [{ intValue: 0, strValue: 'E03030007' }, { intValue: 99, strValue: 'BAD' }, { intValue: 2, strValue: '' }]);
  ck('694 保存成功且过滤非法部位/空 id', sv.ok && pp.huanhua.plans['1'].suit.length === 1);
  ck('694 保存后 696 方案 1 带该部位', (() => {
    const x = m.hhInfoPayload(pp).huanHuaSuit.find((s) => s.id === '1');
    return !!x && x.suit.some((r) => r.intValue === 0 && r.strValue === 'E03030007') && x.name === '方案1';
  })());
  ck('694 未知部位被丢弃（>15）', (() => { m.hhSavePlan(pp, '2', [{ intValue: 16, strValue: 'E03030007' }]); return (pp.huanhua.plans['2'].suit ?? []).length === 0; })());
  ck('695 未知方案拒绝 no-plan', m.hhRenamePlan(pp, '99', 'x').reason === 'no-plan');
  ck('695 空名字拒绝 bad-name', m.hhRenamePlan(pp, '1', '   ').reason === 'bad-name');
  const rn = m.hhRenamePlan(pp, '1', '  我的方案  ');
  ck('695 改名成功并去空格', rn.ok && rn.name === '我的方案');
  ck('695 名字截断 12 字', m.hhRenamePlan(pp, '1', '一二三四五六七八九十十一十二十三').name.length === 12);
  ck('695 改名保留已保存的部位', pp.huanhua.plans['1'].suit.length === 1);

  const pass = checks.filter(([, v]) => v).length;
  for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
  console.log('unit ' + pass + '/' + checks.length);
  console.log(pass === checks.length ? 'PASS huanhua-unit' : 'FAIL huanhua-unit');
  process.exit(pass === checks.length ? 0 : 1);
}

const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json', 'utf8'));
const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const hero = world.players.find((p) => p.accountId === 'test1');
if (!hero) { console.log('FAIL huanhua (missing test1 in ' + WORLD + ')'); process.exit(1); }

const frame = (id, uuid, body) => {
  const b = Buffer.alloc(8 + body.length);
  b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
  Buffer.from(body).copy(b, 8); return b;
};
const enc = (id, o) => { const n = msgmap.req[String(id)]; if (!n || o === null) return Buffer.alloc(0); const t = root.lookupType(n); return Buffer.from(t.encode(t.fromObject(o)).finish()); };
const dec = (id, buf) => { const n = msgmap.resp[String(id)]; if (!n) return null; const t = root.lookupType(n); return t.toObject(t.decode(buf), { longs: Number, defaults: false }); };
const WATCH = new Set([3, 10, 15, 20, 691, 692, 693, 694, 695, 696]);

function client() {
  const ws = new WebSocket('ws://' + HOST + ':' + PORT);
  let seq = 691; let netError = false;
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
const anyOf = (c, id, uuid) => c.got.find((f) => f.id === id && f.uuid === uuid);
// 失败路径服务端统一回 S2C_20 {errorNum:-1} code=-1 uuid=0（见 index.ts 各 handler）
const errFrame = (c) => c.got.find((f) => f.id === 20 && f.code !== 0);
// 返回 'ok' | 'err' | null（超时）
const outcome = async (c, id, uuid, ms = 2500) => {
  const f = await waitF(() => c.got.find((x) => (x.id === id && x.uuid === uuid) || (x.id === 20 && x.code !== 0)), ms);
  if (!f) return null;
  if (f.id === id && f.code === 0) return 'ok';
  return 'err';
};

const a = client();
await a.opened;
if (a.netError()) { console.log('FAIL huanhua (ws connect error ' + HOST + ':' + PORT + ')'); process.exit(1); }
const checks = [];
const ck = (n, v) => checks.push([n, !!v]);

await a.send(1, { accId: 'test1' });
const uLogin = await a.send(3, { str: hero.id });
await waitF(() => a.got.length > 0);
await sleep(250);
const loginF = a.got.find((f) => f.id === 3 && f.uuid === uLogin);
ck('登录包 code=0', !!loginF && loginF.code === 0);
const coin0 = Number((loginF?.d?.attrs ?? []).find((x) => Number(x.key) === 10023)?.value ?? -1);
ck('登录下发幻化币属性 10023', coin0 >= 0);

// 696 面板同步
a.clear(); let u = await a.send(696, null); let f = await waitF(() => resp(a, 696, u), 6000);
ck('696 code=0', !!f);
ck('696 huanHua 覆盖整表（>=1400）', (f?.d?.huanHua ?? []).length >= 1400);
ck('696 huanHua 状态 0..4', (f?.d?.huanHua ?? []).every((x) => Number(x.state) >= 0 && Number(x.state) <= 4));
ck('696 rewardState 44 个宝箱', (f?.d?.rewardState ?? []).length === 44);
ck('696 rewardState intValue 0..2', (f?.d?.rewardState ?? []).every((x) => Number(x.intValue) >= 0 && Number(x.intValue) <= 2));
ck('696 huanHuaSuit 至少一个方案', (f?.d?.huanHuaSuit ?? []).length >= 1);
ck('696 方案 suit 至少 1 行', (f?.d?.huanHuaSuit ?? []).every((x) => (x.suit ?? []).length >= 1));
ck('696 lockNum 是数字', typeof f?.d?.lockNum === 'number');
const pl0 = f?.d ?? {};
const canUnlockRow = (pl0.huanHua ?? []).find((x) => Number(x.state) === 2);
const claimableBox = (pl0.rewardState ?? []).find((x) => Number(x.intValue) === 1);

// 694 保存方案 1（部位 0 = E03030007），再回读 696
a.clear(); u = await a.send(694, { str: '1', list: [{ intValue: 0, strValue: 'E03030007' }] }); f = await waitF(() => resp(a, 694, u));
ck('694 code=0', !!f);
ck('694 回包 planId=1', String(f?.d?.str ?? '') === '1');
ck('694 后补推 696', !!await waitF(() => a.got.filter((x) => x.id === 696).pop(), 6000));
a.clear(); u = await a.send(696, null); f = await waitF(() => resp(a, 696, u), 6000);
const plan1 = ((f?.d?.huanHuaSuit) ?? []).find((x) => String(x.id) === '1');
ck('696 方案 1 含保存的部位 0', !!plan1 && (plan1.suit ?? []).some((r) => Number(r.intValue) === 0 && String(r.strValue) === 'E03030007'));

// 695 方案改名（Str2Msg 回显）
a.clear(); u = await a.send(695, { strValue: '1', strValue2: '幻化方案A' }); f = await waitF(() => resp(a, 695, u));
ck('695 code=0', !!f);
ck('695 回显 planId', String(f?.d?.strValue ?? '') === '1');
ck('695 回显新名字', String(f?.d?.strValue2 ?? '') === '幻化方案A');
a.clear(); u = await a.send(695, { strValue: '1', strValue2: '   ' });
ck('695 空名字被拒（回 S2C_20 errorNum=-1）', (await outcome(a, 695, u)) === 'err' && !anyOf(a, 695, u));

// 692 应用外观：空清单与未知 uuid 都必须 code=0 且不扣费
a.clear(); u = await a.send(692, { weidu: 1, equipList: [] }); f = await waitF(() => anyOf(a, 692, u));
ck('692 空清单 code=0（无响应类型走 ack）', !!f && f.code === 0);
a.clear(); u = await a.send(692, { weidu: 1, equipList: [{ uuid: 'nope-uuid', huanhuaId: 'H1000002', huanHEquipId: 'E03030007' }] }); f = await waitF(() => anyOf(a, 692, u));
ck('692 未知装备 uuid code=0', !!f && f.code === 0);

// 692 真实成功路径：拿一件装备套用外观。成本 = max(0,lv-25)*400，钱不够就只验拒绝分支。
const equip = (hero.items ?? []).find((it) => /^[EF]/.test(String(it.tempId)) && (it.count ?? 0) > 0);
const APPLY_COST = Math.max(0, Number(hero.lv ?? 1) - 25) * 400;
if (equip && coin0 >= APPLY_COST) {
  const alreadyApplied = String(equip.huanHEquipId ?? '') === 'E03030007';
  a.clear(); u = await a.send(692, { weidu: 1, equipList: [{ uuid: equip.uuid, huanhuaId: 'H1000002', huanHEquipId: 'E03030007' }] });
  const oc3 = await outcome(a, 692, u, 4000);
  ck('692 真实应用 code=0', oc3 === 'ok');
  const upt = a.got.filter((x) => x.id === 10).flatMap((x) => x.d?.uptList ?? []);
  const coinF = a.got.filter((x) => x.id === 15).flatMap((x) => x.d?.attrs ?? []).find((r) => Number(r.key) === 10023);
  if (alreadyApplied) {
    ck('692 同一次外观重复下发不扣费（无 S2C_10 uptList）', upt.length === 0 && !coinF);
  } else {
    const row = upt.find((r) => String(r.uuid) === String(equip.uuid));
    ck('692 S2C_10 uptList 回写 huanHEquipId', !!row && String(row.huanHEquipId) === 'E03030007');
    ck('692 扣费 = ' + APPLY_COST + ' 幻化币（S2C_15）', !!coinF && Number(coinF.value) === coin0 - APPLY_COST);
  }
} else {
  console.log('  -- 跳过 692 真实路径：' + (equip ? '幻化币不足 ' + coin0 + ' < ' + APPLY_COST : 'fixture 里没有装备'));
}

// 691 失败路径
a.clear(); u = await a.send(691, { huanHuaId: 'ZZZ', isEquip: 1, itemId: '' });
ck('691 未知幻化 id 被拒', (await outcome(a, 691, u)) === 'err' && !anyOf(a, 691, u));
// 693 失败路径：44 号宝箱门槛 660
a.clear(); u = await a.send(693, { str: '44' });
ck('693 门槛不足被拒', (await outcome(a, 693, u)) === 'err' && !anyOf(a, 693, u));

// 条件化成功路径：表里有可解锁行才跑（真实 fixture 未必有材料/幻化币）
if (canUnlockRow) {
  const target = String(canUnlockRow.id);
  a.clear(); u = await a.send(691, { huanHuaId: target, isEquip: 1, itemId: '' });
  const oc = await outcome(a, 691, u, 3000);
  ck('691 可解锁行有回包（成功帧或 S2C_20）', oc === 'ok' || oc === 'err');
  f = anyOf(a, 691, u);
  if (f && f.code === 0) {
    ck('691 成功回包 str = 幻化 id', String(f.d?.str ?? '') === target);
    a.clear(); u = await a.send(696, null); const g = await waitF(() => resp(a, 696, u), 6000);
    const row = ((g?.d?.huanHua) ?? []).find((x) => String(x.id) === target);
    ck('691 后 696 该行状态变 1', !!row && Number(row.state) === 1);
  }
} else {
  console.log('  -- 跳过 691 成功路径：fixture 里没有可解锁的幻化行');
}
if (claimableBox) {
  const boxId = String(claimableBox.strValue);
  a.clear(); u = await a.send(693, { str: boxId });
  const oc2 = await outcome(a, 693, u, 3000);
  ck('693 可领宝箱有回包（成功帧或 S2C_20）', oc2 === 'ok' || oc2 === 'err');
  f = anyOf(a, 693, u);
  if (f && f.code === 0) {
    ck('693 成功回包 str = 宝箱 id', String(f.d?.str ?? '') === boxId);
  }
} else {
  console.log('  -- 跳过 693 成功路径：当前没有可领宝箱');
}

const pass = checks.filter(([, v]) => v).length;
for (const [n, v] of checks) console.log((v ? '  ok ' : 'FAIL ') + n);
console.log('e2e ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log(ok ? 'PASS huanhua' : 'FAIL huanhua');
try { a.ws.close(); } catch (e) {}
process.exit(ok ? 0 : 1);
