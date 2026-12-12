// test/behavior/b26b-talent-buff.test.mjs —— Batch 26B: TC-001 buffEffectPromote + TC-003 buffTime/buffTimePro
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26b :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { fullCombatAttrsOf, mitigate, mitigateWithReduction } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { dotAdd, dotResetForTest } = await import('../../server/src/modules/combat_scene/trapdotrun.ts');
  const summonMod = await import('../../server/src/modules/combat_scene/summon.ts');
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
      ctx.send(112, { id: ctx.player.id, buffs: [{ layer: 1, uuid: 'b-' + tId, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: ctx.player.id, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    pushFullPlayerSnapshot: (ctx) => {
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      ctx.send(11, { id: ctx.player.id, attrs: fullCombatAttrsOf(ctx.player, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, { atk: 0, mag: 0 }, 0, bb) }, 0, 0);
    },
  });
  registerCombatScene(deps);

  const paladin = (o = {}) => makePlayer({
    id: 'pm26b-pal', race: 1, vocation: 6, talentIndex: 1, lv: 60, exp: 0, talents: {}, ...o,
  });
  const warlock = (o = {}) => makePlayer({
    id: 'pm26b-wl', race: 1, vocation: 10, talentIndex: 1, lv: 60, exp: 0, talents: {}, ...o,
  });

  test('b26b :: TalentBonus 通用解析 buffEffectPromote / buffTime / buffTimePro 与方案隔离', () => {
    const pPal = paladin({
      talentIndex: 1,
      talents: { '16003': 3, '16005': 3, '16010': 2, '16012': 2, '16018': 2, '17005': 3 },
    });
    const tbPal = computeTalentBonus(pPal);
    assert.deepEqual(tbPal.buffEffectPromote.bhghxg, [0.2], '16005 lv3 bhghxg#0.20');
    assert.deepEqual(tbPal.buffEffectPromote.wle, [0, 0, 0.08, 0.08], '16018 lv2 wle#0#0#0.08#0.08');
    assert.equal(tbPal.buffEffectPromote.sszf, undefined, '非激活方案(17005)不得生效');
    assert.equal(tbPal.buffTime.sgcj, 10000, '16003 buffTime sgcj#10000');
    assert.equal(tbPal.buffTime['60004'], 2000, '16012 buffTime 60004#2000');
    assert.equal(tbPal.buffTimePro.shengdun, 3000, '16010 lv2 buffTimePro shengdun#3000');

    const pWl = warlock({
      talentIndex: 1,
      talents: { '25009': 2, '25011': 3, '25013': 5, '25015': 3, '25016': 2, '25017': 2 },
    });
    const tbWl = computeTalentBonus(pWl);
    assert.deepEqual(tbWl.buffEffectPromote.bumiejuexin_ss, [0.2], '25017 lv2 bumiejuexin_ss#0.2');
    assert.deepEqual(tbWl.buffEffectPromote.emzq, [0.8], '25009 lv2 emzq#0.8');
    assert.deepEqual(tbWl.buffEffectPromote.xqBuff, [0.15, 0.15], '25011+25015 槽位叠加 xqBuff');
    assert.deepEqual(tbWl.buffEffectPromote.xgBuff, [0.15, 0.1], '25013+25016 槽位叠加 xgBuff');
  });

  test('b26b :: 16005 强化庇护光环 + 16018 守护形态 (buffEffectPromote 驱动 S2C_112/S2C_11/伤害/减伤)', () => {
    const p0 = paladin({ statOverride: { attack: 100 }, talents: {} });
    const p1 = paladin({ statOverride: { attack: 100 }, talents: { '16005': 3, '16018': 2 } });

    const c0 = makeCtx(p0, { maxHp: maxHpOf(p0), hp: maxHpOf(p0), monsters: new Map([['m1', { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false }]]) });
    const c1 = makeCtx(p1, { maxHp: maxHpOf(p1), hp: maxHpOf(p1), monsters: new Map([['m1', { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false }]]) });

    // ① 60010001 庇护光环：无天赋 1% 减伤 -> 有 16005 lv3(0.20) 放大到 1.2%
    resolveHandler(111)({ skillId: '60010001', targetId: 'm1', targetList: [p0.id] }, c0.ctx, 1);
    resolveHandler(111)({ skillId: '60010001', targetId: 'm1', targetList: [p1.id] }, c1.ctx, 1);
    const b0 = c0.frames.find((f) => f.id === 112);
    const b1 = c1.frames.find((f) => f.id === 112);
    assert.equal(b0?.body?.buffs?.[0]?.tId, 'bhghxg', '庇护光环必须下发 bhghxg');
    assert.equal(b0?.body?.buffs?.[0]?.letfTime, '-1', '庇护光环为永久光环 -1');
    assert.equal(b1?.body?.buffs?.[0]?.tId, 'bhghxg');
    const bb0 = skillbuffMod.activeBuffBonusOf(c0.ctx);
    const bb1 = skillbuffMod.activeBuffBonusOf(c1.ctx);
    assert.ok(Math.abs(bb0.jianShangRate - 0.01) < 1e-9, '无天赋庇护光环减伤 1%: ' + bb0.jianShangRate);
    assert.ok(Math.abs(bb1.jianShangRate - 0.012) < 1e-9, '16005 lv3 庇护光环减伤放大 20% 到 1.2%: ' + bb1.jianShangRate);

    // ② 60023001 乌列尔赐福：有 16018 lv2 (wle#0#0#0.08#0.08) 激活期间增伤 +8%、暴击 +8%
    c0.frames.length = 0; c1.frames.length = 0;
    resolveHandler(111)({ skillId: '60023001', targetId: 'm1', targetList: [p0.id] }, c0.ctx, 2);
    resolveHandler(111)({ skillId: '60023001', targetId: 'm1', targetList: [p1.id] }, c1.ctx, 2);
    const w0 = c0.frames.find((f) => f.id === 112);
    const w1 = c1.frames.find((f) => f.id === 112);
    assert.equal(w0?.body?.buffs?.[0]?.tId, 'wle', '乌列尔赐福必须下发 wle');
    assert.equal(w1?.body?.buffs?.[0]?.tId, 'wle');
    const wbb1 = skillbuffMod.activeBuffBonusOf(c1.ctx);
    assert.ok(Math.abs(wbb1.zengShangRate - 0.08) < 1e-9, '16018 lv2 激活 wle 增伤 +8%');
    assert.ok(Math.abs(wbb1.baoJiRate - 0.08) < 1e-9, '16018 lv2 激活 wle 暴击 +8%');
    const s11 = c1.frames.filter((f) => f.id === 11).pop();
    const m11 = new Map((s11?.body?.attrs ?? []).map((a) => [a.key, Number(a.value)]));
    assert.ok((m11.get(28) ?? 0) >= 0.099, 'S2C_11 key28 应含 wle 增伤 +8%');
    assert.ok(Math.abs((m11.get(9) ?? 0) - 0.08) < 1e-9, 'S2C_11 key9 应含 wle 暴击 +8%');

    // 实际 C2S_111 打怪伤害对比（固定 Math.random 不暴击不闪避）
    const hitWith = (wrap) => {
      const orig = Math.random;
      Math.random = () => 0.99;
      try {
        resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, wrap.ctx, 3);
      } finally { Math.random = orig; }
      return wrap.frames.filter((f) => f.id === 111).pop()?.body?.actors?.[0]?.hurt ?? 0;
    };
    const h0 = hitWith(c0);
    const h1 = hitWith(c1);
    assert.ok(h1 > h0, `16018 lv2 wle 激活后神圣盾击伤害应高于无天赋: ${h0} -> ${h1}`);
  });

  test('b26b :: 16010 圣神之力 (buffTimePro) + 16003 (buffTime) + 16012 神火 (60004 圣焰延长)', () => {
    const p0 = paladin({ talents: {} });
    const p1 = paladin({ talents: { '16010': 2, '16003': 3, '16012': 2 } });

    const c0 = makeCtx(p0, { monsters: new Map([['m1', { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 10000, maxHp: 10000, dead: false }]]) });
    const c1 = makeCtx(p1, { monsters: new Map([['m1', { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 10000, maxHp: 10000, dead: false }]]) });
    resolveHandler(111)({ skillId: '60007001', targetId: 'm1', targetList: [p0.id] }, c0.ctx, 1);
    resolveHandler(111)({ skillId: '60007001', targetId: 'm1', targetList: [p1.id] }, c1.ctx, 1);
    const f0 = c0.frames.find((f) => f.id === 112);
    const f1 = c1.frames.find((f) => f.id === 112);
    assert.equal(f0?.body?.buffs?.[0]?.tId, 'shengdun', '圣盾必须下发 S2C_112 shengdun');
    assert.equal(f0?.body?.buffs?.[0]?.letfTime, '3100', '无天赋圣盾时长 3000+100=3100');
    assert.equal(f1?.body?.buffs?.[0]?.letfTime, '6100', '16010 lv2 (+3000ms) 圣盾时长延长为 6100');

    const tb1 = computeTalentBonus(p1);
    assert.equal(skillbuffMod.applyBuffDurationTalent(5000, 'sgcj', tb1), 10000, '16003 buffTime sgcj#10000 覆盖基础 5000ms');

    // 16012 神火：60004 圣焰 DoT 延长 +2000ms -> 5000ms
    dotResetForTest();
    try {
      const inst = dotAdd(p1.id, 'm1001', 'sk1', '60004001', 300, 300, 0, Date.now(), tb1.buffTime['60004'] ?? 0);
      assert.ok(inst, '60004001 必须创建地面 DoT 实例');
      assert.equal(inst.info.durationMs, 5000, '16012 lv2 圣焰时长从 3000ms 延长到 5000ms');
    } finally {
      dotResetForTest();
    }
  });

  test('b26b :: 术士 25017 不灭之体 (buffEffectPromote 减伤放大)', () => {
    const p0 = warlock({ talents: {} });
    const p1 = warlock({ talents: { '25017': 1 } });
    const p2 = warlock({ talents: { '25017': 2 } });

    const runCase = (player) => {
      const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: maxHpOf(player), monsters: new Map([['m1', { id: 'm1', tId: 'Mb1003001', x: 51, y: 29, hp: 10000, maxHp: 10000, dead: false }]]) });
      resolveHandler(111)({ skillId: '100010001', targetId: 'm1', targetList: [player.id] }, ctx, 1);
      const f112 = frames.find((f) => f.id === 112);
      assert.equal(f112?.body?.buffs?.[0]?.tId, 'bumiejuexin_ss', '100010001 必须下发 bumiejuexin_ss');
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      const actualHit = mitigateWithReduction(1000, 100, bb.jianShangRate);
      return { dr: bb.jianShangRate, actualHit };
    };

    const r0 = runCase(p0);
    const r1 = runCase(p1);
    const r2 = runCase(p2);
    assert.ok(Math.abs(r0.dr - 0.25) < 1e-9, '无天赋不灭决心减伤 25%: ' + r0.dr);
    assert.ok(Math.abs(r1.dr - 0.35) < 1e-9, '25017 lv1 减伤提高到 35%: ' + r1.dr);
    assert.ok(Math.abs(r2.dr - 0.45) < 1e-9, '25017 lv2 减伤提高到 45%: ' + r2.dr);
    assert.ok(r2.actualHit < r1.actualHit && r1.actualHit < r0.actualHit, `实际承伤应递减: ${r0.actualHit} -> ${r1.actualHit} -> ${r2.actualHit}`);
  });

  test('b26b :: summon.ts 召唤物 buffEffectPromote (25009 emzq / 25011+25015 xqBuff / 25013+25016 xgBuff)', () => {
    const p0 = warlock({ talents: {} });
    const p1 = warlock({ talents: { '25009': 2, '25011': 3, '25015': 3, '25013': 5, '25016': 2 } });
    const tb0 = computeTalentBonus(p0);
    const tb1 = computeTalentBonus(p1);

    const specEmws = summonMod.summonSpecOf('100007001');
    const stEm0 = summonMod.spawnSummon('p0', specEmws, 59, 10, 10, 1000, {}, tb0);
    const stEm1 = summonMod.spawnSummon('p1', specEmws, 59, 10, 10, 1000, {}, tb1);
    assert.equal(summonMod.summonAttackDamage(stEm1, 0), Math.round(summonMod.summonAttackDamage(stEm0, 0) * 1.8), '25009 lv2 恶魔卫士伤害 +80%');

    const specXq = summonMod.summonSpecOf('100017001');
    const stXq0 = summonMod.spawnSummon('p0', specXq, 59, 10, 10, 1000, {}, tb0);
    const stXq1 = summonMod.spawnSummon('p1', specXq, 59, 10, 10, 1000, {}, tb1);
    assert.equal(summonMod.summonAttackDamage(stXq1, 0.5), Math.round(summonMod.summonAttackDamage(stXq0, 0.5) * 1.15), '25011 lv3 邪犬伤害 +15%');
    assert.ok(stXq1.intervalMs < stXq0.intervalMs, `25015 lv3 邪犬攻速提升(间隔缩短): ${stXq0.intervalMs} -> ${stXq1.intervalMs}`);

    const specXg = summonMod.summonSpecOf('100005001');
    const stXg0 = summonMod.spawnSummon('p0', specXg, 59, 10, 10, 1000, {}, tb0);
    const stXg1 = summonMod.spawnSummon('p1', specXg, 59, 10, 10, 1000, {}, tb1);
    const hitCrit = summonMod.rollSummonHit(stXg1, 0, 0.05);
    assert.equal(hitCrit.crit, true, '25016 lv2 小鬼暴击率 +10% (roll=0.05 必暴)');
    assert.equal(hitCrit.attackResult, 2);
    assert.equal(hitCrit.hurt, Math.round(summonMod.summonAttackDamage(stXg0, 0) * 1.15 * 1.5), '25013+25016 小鬼伤害*1.15*1.5');
  });
}
