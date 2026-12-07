// r369 Batch 19E（P0）：创角装备实例属性 + 攻击基础值回归钉（19B 根因①④）。
//
// 背景（/workspace/.tmp/19b/report.md）：攻击早已进 combatStatsOf（不是「只认 hpVal」），真因是
//   ① 创角装备不掷实例属性（createplayer 只写 tempId/bag/slot），而 EquipsData 里 random=1 的 4536 行
//      mainAttr_* **全空** ⇒ 只能落 combatstat 的设计兜底 3~7（官服同模板 itemLv=1 实测 11/21、
//      掉落同模板 7/10）⇒ 玩家把创角大剑换上，攻击反从 12~20 掉到 8~17；
//   ④ attackMax 基础值恒 10，而官服 lv7 圣骑士 S2C_3 = 46/81、武器实例 41/76 ⇒ base = 5/5。
//
// 本文件钉四件事：
//   ① 创角三件都必须带 random.mainAttr 且 itemLv=1（坏样本：退回「只写 tempId」⇒ 必红）；
//   ② 创角大剑的攻击区间**不低于**同模板掉落实例（同一掷点器、同一 itemLv 口径）；
//   ③ attackMax = floor(lv/2)+2：lv7=5 / lv16=10，且官服 lv7 八件套口径逐位闭合到 46/81；
//   ④ 源码守卫（不改兜底数字、不改 equiprandom 曲线，只补「掷」这一步 + 基础值按证据修正）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA, makePlayer } from './_harness.mjs';
import { statsOf } from '../../server/src/core/progress.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const { applyCreatePlayer } = HAS_DATA ? await import('../../server/src/core/createplayer.ts') : { applyCreatePlayer: () => null };
const { rollEquipInstance } = HAS_DATA ? await import('../../server/src/core/equiprandom.ts') : { rollEquipInstance: () => null };
const { combatStatsOf } = HAS_DATA ? await import('../../server/src/modules/shared/combat/combatstat.ts') : { combatStatsOf: () => null };

const pick = (arr, k) => Number((arr ?? []).find((a) => a.strValue === k)?.strValue2 ?? 0);
const fresh = (over = {}) => makePlayer({ race: 1, vocation: 6, sex: 0, lv: 1, exp: 0, items: [], ...over });

test('b19b :: 创角三件必须带实例主属性（旧实现只写 tempId ⇒ 攻击落 3~7 兜底 ⇒ 必红）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = fresh();
  const r = applyCreatePlayer(p);
  assert.equal(r.equips, 3, '圣骑士创角三件（CreatePlayerData.equip_shengqi）');
  const sword = p.items.find((x) => x.tempId === 'F01000001');
  assert.ok(sword, '创角必须有大剑 F01000001');
  assert.equal(Number(sword.bag), 3, '直接进已穿页');
  assert.equal(Number(sword.slot), 0, 'slot 0 = 主手');
  assert.equal(Number(sword.itemLv), 1, '创角装备 itemLv=1（官服同模板锚点）');
  assert.ok(Array.isArray(sword.random?.mainAttr) && sword.random.mainAttr.length > 0,
    '创角大剑必须有实例 mainAttr（旧实现是 undefined ⇒ tooltip 空、面板却加 3~7）');
  assert.ok(pick(sword.random.mainAttr, 'minAttackVal') > 0 && pick(sword.random.mainAttr, 'maxAttackVal') > 0,
    '武器实例必须带 minAttackVal/maxAttackVal');
  // 防具也要有实例（防具 mainAttr 是 defenseVal）
  for (const tid of ['F01000022', 'F01000027']) {
    const it = p.items.find((x) => x.tempId === tid);
    assert.ok(it && Array.isArray(it.random?.mainAttr) && it.random.mainAttr.length > 0, tid + ' 必须有实例属性');
  }
});

test('b19b :: 创角大剑攻击不低于同模板掉落实例区间（同一掷点器同口径）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = fresh();
  applyCreatePlayer(p);
  const sword = p.items.find((x) => x.tempId === 'F01000001');
  const drop = rollEquipInstance('F01000001', 1, 'b19b-drop-seed');
  assert.ok(drop, 'F01000001 必须是 random=1 的模板（走掷点器）');
  const swMin = pick(sword.random.mainAttr, 'minAttackVal');
  const swMax = pick(sword.random.mainAttr, 'maxAttackVal');
  const dpMin = pick(drop.random.mainAttr, 'minAttackVal');
  const dpMax = pick(drop.random.mainAttr, 'maxAttackVal');
  assert.ok(swMin >= dpMin, `创角大剑 min ${swMin} 不得低于掉落同模板 ${dpMin}`);
  assert.ok(swMax >= dpMax, `创角大剑 max ${swMax} 不得低于掉落同模板 ${dpMax}`);
  // 19B 的现场反例：旧实现创角大剑 eqAtk=3~7，比同模板掉落 7~10 还低（穿上反而掉攻击）。
  assert.ok(swMin > 3 && swMax > 7, '不得再落回设计兜底 3~7（19B §1 的「越换越低」）');
});

test('b19b :: attackMax = floor(lv/2)+2（官服 lv7=5 / lv16=10），lv7 八件套闭合 46/81', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(statsOf(7).attackMax, 5, '官服 lv7 圣骑士：46−41 = 5');
  assert.equal(statsOf(16).attackMax, 10, '官服 lv16 法师：90−80 = 10（旧锚点必须保持）');
  assert.equal(statsOf(1).attackMax, 2, 'lv1 = floor(1/2)+2（inferred 低段外推）');
  // 官服 lv7 八件套（19B §6.2）：武器实例 41/76 ⇒ 面板 1=46 / 3=81。
  // 旧实现 attackMax 恒 10 ⇒ maxAtk 86（高 5），这条断言就是 19B 的回归钉。
  const p = makePlayer({
    lv: 7,
    items: [{ uuid: 'w', tempId: 'F01000001', count: 1, bag: 3, slot: 0, itemLv: 7,
      random: { mainAttr: [{ strValue: 'minAttackVal', strValue2: '41' }, { strValue: 'maxAttackVal', strValue2: '76' }], specificAttr: [], appAttr: [], zhanli: 40 } }],
  });
  const c = combatStatsOf(p);
  assert.equal(c.minAtk, 46, '官服 lv7 S2C_3 的 1(minAtk) = 5 + 41');
  assert.equal(c.maxAtk, 81, '官服 lv7 S2C_3 的 3(maxAtk) = 5 + 76（旧实现 86）');
});

test('b19b :: 源码守卫 —— 只补「掷」与基础值，不动兜底数字/掷点曲线', () => {
  const cp = read('server/src/core/createplayer.ts');
  assert.ok(cp.includes('rollEquipInstance(e.tempId, 1, uuid)'), '创角必须与掉落同一掷点器（itemLv=1）');
  const pg = read('server/src/core/progress.ts');
  assert.ok(pg.includes('attackMax: Math.floor(l / 2) + 2'), 'attackMax 必须按官服两点拟合随等级走');
  // 19B P0-② 明确「不要在 3~7 兜底上调数字」：兜底公式必须原样保留。
  const cs = read('server/src/modules/shared/combat/combatstat.ts');
  assert.ok(cs.includes('eqAtkMin += 2 + lv + Math.floor(q / 2);'), 'combatstat 兜底 min 公式不得改动');
  assert.ok(cs.includes('eqAtkMax += 4 + lv * 2 + q;'), 'combatstat 兜底 max 公式不得改动');
  const er = read('server/src/core/equiprandom.ts');
  assert.ok(er.includes("if (n === 'minAttackVal') base = 6.67;"), 'equiprandom 的 min 曲线本轮不动（标 inferred，另批）');
  assert.ok(er.includes("if (n === 'maxAttackVal') base = 10;"), 'equiprandom 的 max 曲线本轮不动');
});
