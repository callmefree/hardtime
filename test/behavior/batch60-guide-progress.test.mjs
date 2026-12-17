// test/behavior/batch60-guide-progress.test.mjs —— batch60：冒险指南 / 新兵训练 进度分子真实复算
// 用户 2026-12-17 11:40 截图：冒险指南 击杀50只 0/50、全身强化15级 0/15、主线15条 0/15、藏品3个 0/3、
// 分解装备 0/1（角色 lv45 已达成）；新兵训练进度分子恒 0 却可领（登记项5 同源）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makePlayer } from './_harness.mjs';

const SKIP = { skip: !HAS_DATA && 'no server/data' };
const M = HAS_DATA ? await import('../../server/src/modules/shared/activity/miscact.ts') : null;
const PC = HAS_DATA ? await import('../../server/src/modules/shared/activity/progcond.ts') : null;
const XB = HAS_DATA ? await import('../../server/src/modules/gm/xbtrain.ts') : null;
const T = HAS_DATA ? await import('../../server/src/modules/shared/task/tasks.ts') : null;
const EQ = HAS_DATA ? await import('../../server/src/modules/shared/equip/equips.ts') : null;

const mainlineIds = (n) => {
  const out = [];
  for (const [id, t] of T.loadTasks()) { if (String(t.type) === '1') out.push(String(id)); if (out.length >= n) break; }
  return out;
};

test('batch60 :: 冒险指南 5 项（击杀/强化/主线/藏品/分解）按真实台账满进度可领', SKIP, () => {
  const eqId = EQ.allEquips()[0]?.tempId;
  const itemLv = Number(EQ.getEquip(eqId)?.itemLv ?? 0) || 1;
  const p = makePlayer({
    lv: 45,
    items: [{ uuid: 'eq-worn', tempId: eqId, count: 1, bag: 2, slot: 0 }],
    cards: { c1: { status: 1, lv: 2, star: 0, num: 1 }, c2: { status: 1, lv: 3, star: 0, num: 1 }, c3: { status: 1, lv: 1, star: 0, num: 1 } },
    doneTasks: mainlineIds(15),
    zhanQian: { mtypeAll: { '10001': 50 }, killsAll: {}, qualityAll: { '0': 7 } },
    decomposeTotal: 1,
  });
  assert.equal(M.mxStateOf(p, 'MX00003').progress, 50, '击杀50只 → 50/50');
  assert.equal(M.mxStateOf(p, 'MX00003').status, 2, '击杀50只 可领');
  assert.equal(M.mxStateOf(p, 'MX00005').progress, 15, '主线15条 → 15/15');
  assert.equal(M.mxStateOf(p, 'MX00005').status, 2, '主线15条 可领');
  assert.equal(M.mxStateOf(p, 'MX00006').progress, 3, '藏品3个 → 3/3');
  assert.equal(M.mxStateOf(p, 'MX00006').status, 2, '藏品3个 可领');
  assert.equal(M.mxStateOf(p, 'MX00007').progress, 1, '分解1次 → 1/1');
  assert.equal(M.mxStateOf(p, 'MX00007').status, 2, '分解装备 可领');
  const eq = M.mxStateOf(p, 'MX00004');
  assert.equal(eq.progress, itemLv, '全身强化 = 已穿装备 itemLv 均值');
  assert.equal(eq.status, itemLv >= 15 ? 2 : 1);
  // 未达成条件：击杀 25/50、无分解 → 未完成；未知条件 F_Adventure → 0 且不可领
  const pMid = makePlayer({ lv: 45, zhanQian: { mtypeAll: { '10001': 25 } } });
  assert.equal(M.mxStateOf(pMid, 'MX00003').progress, 25);
  assert.equal(M.mxStateOf(pMid, 'MX00003').status, 1);
  assert.equal(M.mxStateOf(pMid, 'MX00007').status, 1, '0/1 分解 不可领');
  assert.equal(M.mxStateOf(pMid, 'MX00001').status, 1, '未知条件不可领');
  // 领取：满进度成功并落档，重复拒绝
  const ok = M.mxClaim(p, 'MX00003');
  assert.equal(ok.ok, true);
  assert.ok(ok.awards.length >= 1);
  assert.equal(M.mxStateOf(p, 'MX00003').status, 3);
  assert.equal(M.mxClaim(p, 'MX00003').ok, false, '重复领取拒绝');
  assert.equal(M.mxClaim(pMid, 'MX00003').ok, false, '未达标拒绝');
});

test('batch60 :: 条件求值器覆盖（按tid/品质/充值/藏品等级/衬衫/训练营/篝火/主线）', SKIP, () => {
  const p = makePlayer({
    recharge: { total: 24 },
    cards: { a: { lv: 4 }, b: { lv: 6 } },
    chenshan: { lv: 2, star: 0 },
    xunlian: { '0': { lv: 5, rankLv: 0 } },
    gouHuo: { '0': { lv: 2, exp: 0 } },
    zhanQian: { killsAll: { 'S_Bs2001004': 3 }, qualityAll: { '0': 2000 } },
    doneTasks: mainlineIds(15),
  });
  const c = (cond, pars) => PC.condProgress(p, cond, pars);
  assert.deepEqual([c('F_KillMonsterByTid', 'S_Bs2001004,3').cur, c('F_KillMonsterByTid', 'S_Bs2001004,3').target], [3, 3]);
  assert.equal(c('F_KillMonsterByQuality', '0,2000').cur, 2000);
  assert.equal(c('F_RechargeLimit', '24').cur, 24);
  assert.equal(c('F_CardLevels', '20').cur, 10);
  assert.equal(c('F_ChenShanLevel', '2').cur, 2);
  assert.equal(c('F_XunLianYingLevel', '5').cur, 5);
  assert.equal(c('F_GouHuoLevel', '2').cur, 2);
  assert.equal(c('F_FinishTaskMType', '1,15').cur, 15);
  const spender = makePlayer({ diamondSpent: 250 });
  const goldCond = PC.condProgress(spender, 'F_CostGold', '2000');
  assert.equal(goldCond.known, true, 'batch61：累计消费钻石有真实台账');
  assert.equal(goldCond.cur, 250);
  assert.equal(PC.condProgress(spender, 'F_CostGold', '200').cur >= 200, true);
});

test('batch60 :: 新兵训练 进度分子不再恒 0，0 进度不可领、满进度可领', SKIP, () => {
  const zero = makePlayer({ lv: 45 });
  const zt = XB.xbTargetPayload(zero);
  const row101 = (p) => XB.xbTargetPayload(p).find((r) => r.id === '101');
  assert.equal(row101(zero).list[0].it2, 0, '无击杀 → 0');
  assert.notEqual(row101(zero).status, 2, '0/2000 不可领');
  assert.equal(XB.xbAction(zero, 1, '101', () => 'money').ok, false, '0 进度领取被拒');
  const full = makePlayer({ lv: 45, zhanQian: { qualityAll: { '0': 2000 } } });
  assert.equal(row101(full).list[0].it2, 2000, '击杀 2000 → 进度分子 2000');
  assert.equal(row101(full).status, 2, '2000/2000 可领');
  assert.equal(XB.xbAction(full, 1, '101', () => 'money').ok, true, '满进度领取成功');
  assert.equal(XB.xbAction(full, 1, '101', () => 'money').ok, false, '重复领取拒绝');
  // 累计赞助（F_RechargeLimit）按 recharge.total；累计消费（F_CostGold）按 p.diamondSpent
  const rich = makePlayer({ lv: 45, recharge: { total: 30 } });
  const spRow = XB.xbSponsorPayload(rich).find((r) => r.id === '2');
  assert.equal(spRow.list[0].it2, 6, '进度截断到目标 /6');
  assert.equal(spRow.status, 2, '累计充值 30 ≥ 6 可领');
  const consumeRich = XB.xbConsumePayload(rich);
  assert.equal(consumeRich.find((r) => r.id === '1')?.status, 2, '阈值 0 福利礼包可领');
  assert.equal(consumeRich.find((r) => r.id === '2')?.status, 1, '累计消费 0 时 200 档不可领');
  const spender = makePlayer({ lv: 45, diamondSpent: 300 });
  assert.equal(XB.xbConsumePayload(spender).find((r) => r.id === '2')?.status, 2, '累计消费 300 ≥ 200 可领');
  assert.equal(XB.xbConsumePayload(spender).find((r) => r.id === '4')?.status, 1, '累计消费 300 < 500 未完成');
});
