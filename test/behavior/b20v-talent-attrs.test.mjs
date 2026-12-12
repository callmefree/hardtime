// test/behavior/b20v-talent-attrs.test.mjs —— 20V 职业天赋数值接入属性/战斗回归钉。
//
// 坏样本（退回 20T 末期 5d57228）：天赋加点只改 p.talents，对 combatStats / maxHp / S2C_11 / 技能伤害 / CD 零影响。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b20v :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { setTalentBonusHook, talentBonusOf, talentSkillModOf } = await import('../../server/src/core/bonus.ts');
  const { maxHpOf, applyExp, attrsOf } = await import('../../server/src/core/progress.ts');
  const { combatStatsOf, fullCombatAttrsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const { scOnCast, scRow } = await import('../../server/src/modules/skill_talent/skillcd.ts');
  const { registerSkillTalent } = await import('../../server/src/modules/skill_talent/index.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');

  setTalentBonusHook((p) => computeTalentBonus(p));

  const warrior = (o = {}) => makePlayer({ id: 'pm20v-w', race: 1, vocation: 1, lv: 60, exp: 0, money: 5000, talents: {}, ...o });

  test('b20v :: 无天赋时属性/血上限/战斗零变化', () => {
    const p = warrior();
    const tb = talentBonusOf(p);
    assert.equal(tb.attackStren, 0);
    assert.equal(tb.jiSuRate, 0);
    const full = new Map(fullCombatAttrsOf(p, 100, 100, maxHpOf(p), 1000, 0).map((a) => [a.key, a.value]));
    assert.equal(full.get(12), '0.0');
    assert.equal(full.get(9), '0.0');
  });

  test('b20v :: 被动属性天赋（急速/攻强/法强/生命上限）接入 combatStats、maxHp 与 S2C_11', () => {
    // 战士 1001 战争机器 lv5 (急速+5%) + 1023 悍勇无畏 lv10 (力量31的20%=6攻强)
    const pw = warrior({ talents: { '1001': 5, '1023': 10 } });
    const cs = combatStatsOf(pw);
    assert.equal(cs.minAtk, 5 + 6, '基础 5 + 天赋攻强 6');
    assert.equal(cs.maxAtk, 32 + 6, 'lv60 基础 maxAtk 32 + 天赋攻强 6');
    const fullW = new Map(fullCombatAttrsOf(pw, 100, 100, maxHpOf(pw), 1000, 0).map((a) => [a.key, a.value]));
    assert.equal(fullW.get(12), '0.05', 'net_jiSu = 5%');
    assert.equal(fullW.get(16), '6', 'net_attackStren = 6');

    const attrsW = new Map(attrsOf(applyExp(pw, 0), { stren: { atk: 3, mag: 0 } }).map((a) => [a.key, a.value]));
    assert.equal(attrsW.get(12), '0.05');
    assert.equal(attrsW.get(16), '9', '强化 3 + 天赋 6');

    // 法师(vocation=2, 默认方案2) 5018 熔火之怒 lv10 (智力123的20%=25法强) + 5014 纵火 lv3 (暴击+3%)
    const pm = makePlayer({ id: 'pm20v-m', race: 1, vocation: 2, lv: 60, talents: { '5018': 10, '5014': 3 } });
    const csM = combatStatsOf(pm);
    assert.equal(csM.minAtk, 5 + 25, '法师法强进统一攻击通道');
    const fullM = new Map(fullCombatAttrsOf(pm, 100, 100, maxHpOf(pm), 1000, 0).map((a) => [a.key, a.value]));
    assert.equal(fullM.get(9), '0.03', 'net_baoJi = 3%');
    assert.equal(fullM.get(17), '25', 'net_magicStren = 25');

    // 德鲁伊(vocation=9, 方案2) 24001 皮糙肉厚 lv2 (生命上限+2.5%, 减伤+2%)
    const baseDruid = makePlayer({ id: 'pm20v-d0', race: 1, vocation: 9, talentIndex: 2, lv: 60, talents: {} });
    const buffDruid = makePlayer({ id: 'pm20v-d1', race: 1, vocation: 9, talentIndex: 2, lv: 60, talents: { '24001': 2 } });
    const baseHp = maxHpOf(baseDruid);
    assert.equal(maxHpOf(buffDruid), baseHp + Math.round(baseHp * 0.025));
  });

  test('b20v :: 技能强化（damagePromote/cd/critPromote/critDamagePromote/consumFaliRate）与专精方案隔离', () => {
    // 战士 1000 强化猛击 lv3 (10005 damagePromote +20%), 1002 迅猛突袭 lv2 (10010 cd -5000ms),
    // 1009 穿刺 lv2 (10005|10020|10026 critPromoteSkill +10%), 3001(方案3 坚若磐石, 当前方案1不生效)
    const p = warrior({ talentIndex: 1, talents: { '1000': 3, '1002': 2, '1009': 2, '3001': 5 }, skillCd: {} });
    const tb = talentBonusOf(p);
    assert.equal(tb.geDangRate, 0, '非激活方案(ascription=3)天赋不生效');
    const sm10005 = talentSkillModOf(p, '10005');
    assert.equal(sm10005.damagePromote, 0.2);
    assert.equal(sm10005.critDamagePromote, 0.1);

    const baseCd = scRow('10010001')?.cd ?? 0;
    assert.ok(baseCd >= 5000, '冲锋基础 CD >= 5000ms');
    const actualCd = scOnCast(p, '10010001', 100000);
    assert.equal(actualCd, baseCd - 5000, '迅猛突袭 lv2 减少 5000ms CD');

    // 牧师(vocation=3, 方案2) 8001 启迪 lv1 (30007/30008 consumFaliRate -20%)
    const pp = makePlayer({ id: 'pm20v-p', race: 1, vocation: 3, talentIndex: 2, lv: 60, talents: { '8001': 1 } });
    assert.equal(talentSkillModOf(pp, '30008').consumFaliRate, -0.2);
  });

  test('b20v :: 191 加点 / 190 切方案 / 192 重置均重算并下发 S2C_11（重置清零）', () => {
    const p = warrior({ talents: {} });
    const world = makeWorld({ save: () => {} });
    const { deps } = makeDeps({
      world,
      pushAttrs: (ctx, id, attrs) => ctx.send(11, { id, attrs }, 0, 0),
    });
    registerSkillTalent(deps);
    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p) });

    // 191 加点 1001 (战争机器 lv1: 急速 +1%)
    resolveHandler(191)({ strValue: '1001', intValue: 0 }, ctx, 1);
    const upFrame = frames.find((f) => f.id === 11);
    assert.ok(upFrame, '191 成功后补推 S2C_11');
    const upMap = new Map(upFrame.body.attrs.map((a) => [a.key, a.value]));
    assert.equal(upMap.get(12), '0.01', 'net_jiSu 升为 0.01');

    // 190 切到方案 3（openLv=16, lv=60 已开启）→ 方案1 的 1001 失效，net_jiSu 归 0.0
    frames.length = 0;
    resolveHandler(190)({ it: 3 }, ctx, 2);
    const swFrame = frames.find((f) => f.id === 11);
    assert.ok(swFrame, '190 切换方案后补推 S2C_11');
    assert.equal(new Map(swFrame.body.attrs.map((a) => [a.key, a.value])).get(12), '0.0', '切方案后 net_jiSu 归零');

    // 切回方案 1 再 192 重置 → net_jiSu 归 0.0
    resolveHandler(190)({ it: 1 }, ctx, 3);
    frames.length = 0;
    resolveHandler(192)({ it1: 1, it2: 0 }, ctx, 4);
    const rstFrame = frames.find((f) => f.id === 11);
    assert.ok(rstFrame, '192 重置后补推 S2C_11');
    assert.equal(new Map(rstFrame.body.attrs.map((a) => [a.key, a.value])).get(12), '0.0', '重置后 net_jiSu 归零');
  });

  test('b20v :: 111 释放技能伤害受天赋 damagePromote 与攻强加成', () => {
    const p0 = warrior({ statOverride: { attack: 100 }, talents: {} });
    const p1 = warrior({ statOverride: { attack: 100 }, talents: { '1000': 3 } }); // 10005 damagePromote +20%
    const world = makeWorld({ save: () => {} });
    const { deps } = makeDeps({ world, sceneOthers: () => [], scenePeersOf: () => [] });
    registerCombatScene(deps);

    const castHurt = (player) => {
      const m = { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false };
      const { ctx, frames } = makeCtx(player, { monsters: new Map([['m1', m]]) });
      const origRand = Math.random;
      Math.random = () => 0.99; // 确定命中、不暴击、不闪避/招架
      try {
        resolveHandler(111)({ skillId: '10005001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
      } finally {
        Math.random = origRand;
      }
      const f = frames.find((x) => x.id === 111);
      return f?.body?.actors?.[0]?.hurt ?? 0;
    };

    const h0 = castHurt(p0);
    const h1 = castHurt(p1);
    assert.ok(h0 > 0 && h1 > h0, `强化猛击 lv3 伤害应高于无天赋: ${h0} -> ${h1}`);
    assert.equal(h1, Math.round(h0 * 1.2), 'damagePromote=0.2 精确放大 1.2 倍');
  });
}
