// test/behavior/b26g-talent-nuqi-hit-crit.test.mjs -- Batch 26G: TC-010 consumNuqi/consumNuqiRate/hitPromote 进战斗结算 + TC-011 critPromoteSkill 按行 desc 分流
// 客户端证据: SkillConditionChecker.checkExpend consumNuqiRate=比例乘 expend[1]*(1+s); 1006 desc 怒气降低50%/100%;
// 1010 desc 愤怒战吼消耗怒气降低5点/10点(绝对); 6002 desc 命中提高(暴风雪); 1009 desc 暴击伤害提高; 24011 desc 暴击率提高+暴伤提高。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26g :: 行为测试(干净树跳过)', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { skillSpendOf, skillExpendOf } = await import('../../server/src/modules/combat_scene/skillmp.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { readFileSync } = await import('node:fs');

  const bonusMod = await import('../../server/src/core/bonus.ts');
  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));
  const skillIdx = skillbuffMod.buildSkillIndex(readFileSync(new URL('../../server/data/config/SkillData.txt', import.meta.url), 'utf8'));
  const activeByCtx = new WeakMap();
  skillbuffMod.setBuffBonusHook((ctx) => {
    const m = activeByCtx.get(ctx);
    if (!m || !ctx.player) return skillbuffMod.ZERO_BUFF_BONUS;
    return skillbuffMod.computeActiveBuffBonus(m.values(), computeTalentBonus(ctx.player), skillIdx);
  });
  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    sceneOthers: () => [],
    scenePeersOf: () => [],
    pushBuff: (ctx, tId, wireMs, skillId = '', skillUUID = '') => {
      const m = activeByCtx.get(ctx) ?? new Map();
      activeByCtx.set(ctx, m);
      m.set(tId, { tId, baseSkillId: skillId, skillUUID, until: wireMs > 0 ? Date.now() + wireMs : Number.MAX_SAFE_INTEGER });
      ctx.send(112, { id: ctx.player.id, buffs: [{ layer: 1, uuid: 'b-' + tId, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: ctx.player.id, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    pushFullPlayerSnapshot: () => {},
  });
  combatMod.registerCombatScene(deps);

  const warrior = (o = {}) => makePlayer({ id: 'pm26g-w', race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], ...o });
  const mage = (o = {}) => makePlayer({ id: 'pm26g-m', race: 1, vocation: 2, talentIndex: 3, lv: 60, exp: 0, talents: {}, skills: [], ...o });
  const druid = (o = {}) => makePlayer({ id: 'pm26g-d', race: 1, vocation: 9, talentIndex: 2, lv: 60, exp: 0, talents: {}, skills: [], ...o });
  const monster = (id = 'm1') => ({ id, tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false });
  const withRng = (seq, fn) => {
    let i = 0;
    const next = typeof seq === 'function' ? seq : () => (seq[i++] ?? 0.99);
    if (typeof combatMod.setCombatRngForTest === 'function') {
      combatMod.setCombatRngForTest(next);
      try { return fn(); } finally { combatMod.setCombatRngForTest(null); }
    }
    const orig = Math.random;
    Math.random = next;
    try { return fn(); } finally { Math.random = orig; }
  };

  test('b26g :: 怒气消耗计算 expend type0 + consumNuqiRate比例 + consumNuqi绝对点数', () => {
    assert.equal(skillSpendOf('10009001', { consumNuqiRate: -0.5, consumNuqi: 0, consumFaliRate: 0 }), 5, '1006 lv1 挫败狂嗥 expend 0;10 减50% -> 5');
    assert.equal(skillSpendOf('10009001', { consumNuqiRate: -1, consumNuqi: 0, consumFaliRate: 0 }), 0, '1006 lv2 减100% -> 0');
    assert.equal(skillSpendOf('10008001', { consumNuqiRate: 0, consumNuqi: -5, consumFaliRate: 0 }), 5, '1010 lv1 愤怒战吼 10-5=5');
    assert.equal(skillSpendOf('10008001', { consumNuqiRate: 0, consumNuqi: -10, consumFaliRate: 0 }), 0, '1010 lv2 10-10=0');
    assert.equal(skillSpendOf('10009001', { consumNuqiRate: -0.5, consumNuqi: -5, consumFaliRate: 0 }), 0, '比例与绝对叠加且下限0');
    assert.equal(skillExpendOf('10009001').type, 0, '10009 expend 类型0=怒气');
    assert.equal(skillExpendOf('10009001').amount, 10, '10009 expend 数量10');
    assert.equal(skillExpendOf('60015001').type, 1, '60015 expend 类型1=法力');
  });

  test('b26g :: 111 施法真扣怒气 (1006/1010) 且不再误扣法力 currMp 帧基数不变', () => {
    const cast = (player, skillId) => {
      const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: 1000, mp: 500, maxMp: 1000, monsters: new Map([['m1', monster('m1')]]) });
      resolveHandler(111)({ skillId, targetId: 'm1', targetList: ['m1'] }, ctx, 1);
      return { ctx, frames };
    };
    assert.equal(cast(warrior(), '10009001').ctx.mp, 490, '无天赋挫败狂嗥扣怒气10');
    assert.equal(cast(warrior({ talents: { '1006': 1 } }), '10009001').ctx.mp, 495, '1006 lv1 挫败狂嗥扣怒气5');
    assert.equal(cast(warrior({ talents: { '1006': 2 } }), '10009001').ctx.mp, 500, '1006 lv2 挫败狂嗥怒气消耗归零');
    assert.equal(cast(warrior({ talents: { '1010': 1 } }), '10008001').ctx.mp, 495, '1010 lv1 愤怒战吼扣怒气5');
    assert.equal(cast(warrior({ talents: { '1010': 2 } }), '10008001').ctx.mp, 500, '1010 lv2 愤怒战吼怒气消耗归零');
    assert.equal(cast(warrior({ talents: { '1006': 1 } }), '10014001').ctx.mp, 495, '1006 lv1 上勾拳同享减怒气(双技能)');
  });

  test('b26g :: 6002 hitPromote 降低怪物闪避命中门槛 (暴风雪)', () => {
    const run = (player, mdice) => {
      const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: 1000, mp: 500, maxMp: 1000, monsters: new Map([['m1', monster('m1')]]) });
      ctx.mp = 500;
      withRng([mdice, 0.99], () => {
        resolveHandler(111)({ skillId: '20022001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
      });
      return frames.find((f) => f.id === 111);
    };
    // Mb1003001 shanBi=0.02: 无天赋 mdice=0.015 闪避; 6002 lv3 hitPromote=0.03 -> 门槛 max(0,0.02-0.03)=0 -> 同骰命中
    assert.equal(run(mage(), 0.015)?.body?.actors?.[0]?.attackResult, 3, '无天赋同骰应闪避(attackResult=3)');
    const hit = run(mage({ talents: { '6002': 3 } }), 0.015);
    assert.notEqual(hit?.body?.actors?.[0]?.attackResult, 3, '6002 lv3 同骰必须命中不得闪避');
    assert.ok((hit?.body?.actors?.[0]?.hurt ?? 0) > 0, '命中应造成伤害');
    // 非暴风雪技能不享 hitPromote: 同骰仍闪避
    const other = (player) => {
      const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: 1000, mp: 500, maxMp: 1000, monsters: new Map([['m1', monster('m1')]]) });
      withRng([0.015, 0.99], () => { resolveHandler(111)({ skillId: '20021001', targetId: 'm1', targetList: ['m1'] }, ctx, 1); });
      return frames.find((f) => f.id === 111)?.body?.actors?.[0]?.attackResult;
    };
    assert.equal(other(mage({ talents: { '6002': 3 } })), 3, '非 20022 技能不得享 6002 hitPromote');
  });

  test('b26g :: TC-011 1009 critPromoteSkill 按 desc 进暴伤 (猛击/断疗重击/压迫)', () => {
    const tb1 = computeTalentBonus(warrior({ talents: { '1009': 1 } }));
    assert.equal(tb1.skills['10005']?.critDamagePromote, 0.05, '1009 lv1 -> 10005 暴伤+5%');
    assert.equal(tb1.skills['10020']?.critDamagePromote, 0.05, '1009 lv1 -> 10020 暴伤+5%');
    assert.equal(tb1.skills['10026']?.critDamagePromote, 0.05, '1009 lv1 -> 10026 暴伤+5%');
    assert.equal(tb1.skills['10005']?.critPromote, 0, '1009 不得进暴率');
    const tb2 = computeTalentBonus(warrior({ talents: { '1009': 2 } }));
    assert.equal(tb2.skills['10005']?.critDamagePromote, 0.1, '1009 lv2 -> 10005 暴伤+10%');
  });

  test('b26g :: TC-011 24011 critPromoteSkill 按 desc 进暴率+独立暴伤列 (撕咬 90017)', () => {
    const tb1 = computeTalentBonus(druid({ talents: { '24011': 1 } }));
    assert.equal(tb1.skills['90017']?.critPromote, 0.03, '24011 lv1 -> 90017 暴率+3%');
    assert.equal(tb1.skills['90017']?.critDamagePromote, 0.05, '24011 lv1 critDamagePromote -> 暴伤+5%');
    const tb3 = computeTalentBonus(druid({ talents: { '24011': 3 } }));
    assert.equal(tb3.skills['90017']?.critPromote, 0.09, '24011 lv3 -> 90017 暴率+9%');
    assert.equal(tb3.skills['90017']?.critDamagePromote, 0.2, '24011 lv3 critDamagePromote -> 暴伤+20%');
  });

  test('b26g :: 治疗双字段只解析不臆造结算 (8010/8020 TalentBonus 口径钉)', () => {
    const priest = makePlayer({ id: 'pm26g-p', race: 1, vocation: 3, talentIndex: 2, lv: 60, exp: 0, talents: { '8010': 3, '8020': 5 }, skills: [] });
    const tb = computeTalentBonus(priest);
    assert.equal(tb.skills['30008']?.curePromote, 0.3, '8010 lv3 -> 30008 curePromote 0.3');
    assert.equal(tb.skills['30008']?.critCurePromote, 0.5, '8020 lv5 -> 30008 critCurePromote 0.5');
    assert.equal(tb.skills['30018']?.critCurePromote, 0.5, '8020 -> 30018 critCurePromote 0.5');
  });
}