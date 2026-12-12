// test/behavior/b26c-talent-triggers.test.mjs -- Batch 26C: TC-002 addBuffRandom + TC-004 triggerSkillPromote + TC-005 critAddBuff/critTriggerSkillRandom
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26c :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { fullCombatAttrsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const { scOnCast, scRemaining, scReset } = await import('../../server/src/modules/skill_talent/skillcd.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { readFileSync } = await import('node:fs');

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
      m.set(tId, {
        tId,
        baseSkillId: skillId,
        skillUUID,
        until: wireMs > 0 ? Date.now() + wireMs : Number.MAX_SAFE_INTEGER,
      });
      ctx.send(112, {
        id: ctx.player.id,
        buffs: [{ layer: 1, uuid: 'b-' + tId, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: ctx.player.id, skillUUID, skillEffectId: '' }],
      }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    pushFullPlayerSnapshot: (ctx) => {
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      ctx.send(11, { id: ctx.player.id, attrs: fullCombatAttrsOf(ctx.player, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, { atk: 0, mag: 0 }, 0, bb) }, 0, 0);
    },
  });
  combatMod.registerCombatScene(deps);

  const paladin = (o = {}) => makePlayer({
    id: 'pm26c-pal', race: 1, vocation: 6, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], ...o,
  });
  const warlock = (o = {}) => makePlayer({
    id: 'pm26c-wl', race: 1, vocation: 10, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], ...o,
  });
  const monster = (id = 'm1') => ({ id, tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false });

  const withRng = (seq, fn) => {
    let i = 0;
    const next = typeof seq === 'function' ? seq : () => (i < seq.length ? seq[i++] : 0.99);
    if (typeof combatMod.setCombatRngForTest === 'function') {
      combatMod.setCombatRngForTest(next);
      try { return fn(); } finally { combatMod.setCombatRngForTest(null); }
    }
    const orig = Math.random;
    Math.random = next;
    try { return fn(); } finally { Math.random = orig; }
  };

  test('b26c :: TalentBonus 通用解析 addBuffRandom / triggerSkillPromote / critAddBuff / critTriggerSkillRandom', () => {
    const pPal = paladin({
      talentIndex: 1,
      talents: { '16002': 4, '16003': 3, '16011': 3, '16013': 2, '17005': 3 },
    });
    const tbPal = computeTalentBonus(pPal);
    assert.equal(tbPal.skills['60003']?.triggerSkillPromote, 0.08, '16002 lv4 -> 60003 triggerSkillPromote 0.08');
    assert.deepEqual(tbPal.skills['60015']?.addBuffRandom, [{ buffKey: 'sgcj', prob: 0.18 }], '16003 lv3 -> 60015 addBuffRandom sgcj#0.18');
    assert.deepEqual(tbPal.skills['60019']?.critTriggerSkillRandom, [{ targetSkillId: '60021', prob: 0.3 }], '16011 lv3 -> 60019 critTriggerSkillRandom 0.3#60021');
    assert.deepEqual(tbPal.skills['60007']?.addBuffRandom, [{ buffKey: 'lllb', prob: 1 }], '16013 lv2 -> 60007 addBuffRandom lllb#1');

    const pWl = warlock({
      talentIndex: 1,
      talents: { '25008': 2, '25010': 1, '25020': 1, '25021': 1 },
    });
    const tbWl = computeTalentBonus(pWl);
    assert.deepEqual(tbWl.skills['100016']?.addBuffRandom, [{ buffKey: 'emzh', prob: 0.6 }], '25008 lv2 -> 100016 addBuffRandom emzh#0.6');
    assert.deepEqual(tbWl.skills['100015']?.critAddBuff, [{ buffKey: 'emzh', prob: 0.33 }], '25010 lv1 -> 100015 critAddBuff emzh#0.33');
    assert.deepEqual(tbWl.skills['100018']?.addBuffRandom, [{ buffKey: 'mrjl', prob: 1 }], '25020 lv1 -> 100018 addBuffRandom mrjl#1');
    assert.deepEqual(tbWl.skills['100014']?.addBuffRandom, [{ buffKey: 'emzhDamage', prob: 1 }], '25021 lv1 -> 100014 addBuffRandom emzhDamage#1');
  });

  test('b26c :: 16003 圣光裁决 addBuffRandom sgcj + 26b buffTime(10000ms)', () => {
    const p = paladin({ talents: { '16003': 3 } });
    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), monsters: new Map([['m1', monster('m1')]]) });

    withRng([0.5, 0.9, 0.10], () => {
      resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
    });
    const bHit = frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'sgcj');
    assert.ok(bHit, '16003 命中且骰点 < 0.18 必须下发 S2C_112 sgcj');
    assert.equal(bHit.body.buffs[0].letfTime, '10100', 'sgcj 时长必须走 26b applyBuffDurationTalent -> 10000+100=10100');

    frames.length = 0;
    withRng([0.5, 0.9, 0.50], () => {
      resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, ctx, 2);
    });
    assert.equal(frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'sgcj'), undefined, '骰点 >= 0.18 不得触发 sgcj');

    // 怪物闪避（mdice=0.005 < shanBi=0.02 -> attackResult=3）不得触发 addBuffRandom
    frames.length = 0;
    withRng([0.005, 0.01], () => {
      resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, ctx, 3);
    });
    assert.equal(frames.find((f) => f.id === 111)?.body?.actors?.[0]?.attackResult, 3);
    assert.equal(frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'sgcj'), undefined, '闪避未命中不得触发 sgcj');
  });

  test('b26c :: 16002 强化圣印 triggerSkillPromote 60003 (王者圣印触发率 30% -> 38%)', () => {
    const p0 = paladin({ statOverride: { attack: 200 }, talents: {}, skills: [{ id: 60003, lv: 1 }] });
    const p1 = paladin({ statOverride: { attack: 200 }, talents: { '16002': 4 }, skills: [{ id: 60003, lv: 1 }] });

    const runAttack = (player) => {
      const m = monster('m1');
      const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: maxHpOf(player), monsters: new Map([['m1', m]]) });
      resolveHandler(111)({ skillId: '60003001', targetId: 'm1', targetList: [player.id] }, ctx, 1);
      assert.ok(frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'wzsy'), '先激活 wzsy');
      frames.length = 0;
      const hpBefore = m.hp;
      withRng([0.5, 0.9, 0.35], () => {
        resolveHandler(111)({ skillId: '60000001', targetId: 'm1', targetList: ['m1'] }, ctx, 2);
      });
      const trig = frames.find((f) => f.id === 111 && f.body?.skillId === '60003001');
      return { trig, hpLost: hpBefore - m.hp };
    };

    const r0 = runAttack(p0);
    const r1 = runAttack(p1);
    assert.equal(r0.trig, undefined, '无天赋 30% 概率下 roll=0.35 不应触发王者圣印');
    assert.ok(r1.trig, '16002 lv4 (+8% -> 38%) 下 roll=0.35 必须触发王者圣印 60003001 S2C_111');
    assert.ok((r1.trig.body?.actors?.[0]?.hurt ?? 0) > 0, '王者圣印触发帧 hurt > 0');
    assert.ok(r1.hpLost > r0.hpLost, '触发王者圣印后怪物实际掉血应高于未触发');
  });

  test('b26c :: 25010 灵魂暴击 critAddBuff emzh (暴击触发 / 非暴不触发)', () => {
    const p = warlock({ talents: { '25010': 1 } });
    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), monsters: new Map([['m1', monster('m1')]]) });
    deps.pushBuff(ctx, 'ryhj', 10000, '20007', '20007001');
    frames.length = 0;

    withRng([0.5, 0.90, 0.10], () => {
      resolveHandler(111)({ skillId: '100015001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
    });
    assert.equal(frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'emzh'), undefined, '非暴击不得触发 critAddBuff emzh');

    frames.length = 0;
    withRng([0.5, 0.01, 0.10], () => {
      resolveHandler(111)({ skillId: '100015001', targetId: 'm1', targetList: ['m1'] }, ctx, 2);
    });
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111?.body?.actors?.[0]?.attackResult, 2, '100015001 必须暴击');
    const bEmzh = frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'emzh');
    assert.ok(bEmzh, '25010 暴击后必须下发 S2C_112 emzh');
    assert.equal(bEmzh.body.buffs[0].letfTime, '6100', 'emzh BuffData lastTime=6000 -> 6100');
  });

  test('b26c :: 16011 罪恶惩治 critTriggerSkillRandom 60021 (暴击清 CD 并发 S2C_115)', () => {
    const p = paladin({ talents: { '16011': 1 }, skills: [{ id: 60019, lv: 1 }, { id: 60021, lv: 1 }] });
    scReset(p);
    scOnCast(p, '60021001');
    assert.ok(scRemaining(p, 60021, 1) > 0, '60021 应处于冷却中');

    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), monsters: new Map([['m1', monster('m1')]]) });
    deps.pushBuff(ctx, 'ryhj', 10000, '20007', '20007001');
    frames.length = 0;

    withRng([0.5, 0.90, 0.05], () => {
      resolveHandler(111)({ skillId: '60019001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
    });
    assert.ok(scRemaining(p, 60021, 1) > 0, '非暴击不得重置 60021 CD');
    assert.equal(frames.find((f) => f.id === 115), undefined);

    frames.length = 0;
    withRng([0.5, 0.01, 0.05], () => {
      resolveHandler(111)({ skillId: '60019001', targetId: 'm1', targetList: ['m1'] }, ctx, 2);
    });
    assert.equal(scRemaining(p, 60021, 1), 0, '16011 暴击后必须重置 60021 CD');
    const f115 = frames.find((f) => f.id === 115);
    assert.ok(f115, '必须下发 S2C_115 重置客户端 CD');
    assert.deepEqual(f115.body.strs, ['60021']);
  });

  test('b26c :: 25008 古尔丹之手 + 25021 恶魔之核 + 16013 圣光护佑 + 25020 末日降临 addBuffRandom', () => {
    const pWl = warlock({ talents: { '25008': 1, '25020': 1, '25021': 1 } });
    const cWl = makeCtx(pWl, { maxHp: maxHpOf(pWl), hp: maxHpOf(pWl), monsters: new Map([['m1', monster('m1')]]) });

    withRng([0.5, 0.9, 0.2], () => {
      resolveHandler(111)({ skillId: '100016001', targetId: 'm1', targetList: ['m1'] }, cWl.ctx, 1);
    });
    assert.ok(cWl.frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'emzh'), '25008 必须触发 emzh');

    cWl.frames.length = 0;
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'] }, cWl.ctx, 2);
    });
    assert.ok(cWl.frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'emzhDamage'), '25021 必须触发 emzhDamage');

    cWl.frames.length = 0;
    resolveHandler(111)({ skillId: '100018001', targetId: '', targetList: [pWl.id] }, cWl.ctx, 3);
    assert.ok(cWl.frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'mrjl'), '25020 必须触发 mrjl');
    assert.ok(Math.abs(skillbuffMod.activeBuffBonusOf(cWl.ctx).jiSuRate - 0.15) < 1e-9, 'mrjl 必须通过 activeBuffBonusOf 提供 +15% 急速');

    const pPal = paladin({ talents: { '16013': 2, '16016': 2 } });
    const cPal = makeCtx(pPal, { maxHp: maxHpOf(pPal), hp: maxHpOf(pPal), monsters: new Map([['m1', monster('m1')]]) });
    resolveHandler(111)({ skillId: '60007001', targetId: 'm1', targetList: [pPal.id] }, cPal.ctx, 1);
    assert.ok(cPal.frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'lllb'), '16013 必须触发 lllb');
    assert.ok(Math.abs(skillbuffMod.activeBuffBonusOf(cPal.ctx).jianShangRate - 0.15) < 1e-9, 'lllb 必须通过 activeBuffBonusOf 提供 +15% 减伤');

    cPal.frames.length = 0;
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '60012001', targetId: 'm1', targetList: ['m1'] }, cPal.ctx, 2);
    });
    assert.ok(cPal.frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'lumang'), '16016 必须触发 lumang');
    assert.ok(Math.abs(skillbuffMod.activeBuffBonusOf(cPal.ctx).jianShangRate - 0.25) < 1e-9, 'lllb(0.15)+lumang(0.10) 必须累加为 0.25');
  });
}
