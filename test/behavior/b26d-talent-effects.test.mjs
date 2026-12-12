// test/behavior/b26d-talent-effects.test.mjs —— Batch 26D: TC-006 targetAdd + TC-007 skillFaliConsumeWeaken + TC-008 singingSkillClearDamagePromote + TC-009 被动/姿态/学派天赋
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26d :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { fullCombatAttrsOf, mitigateWithReduction } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const { registerCombatScene, setCombatRngForTest } = await import('../../server/src/modules/combat_scene/index.ts');
  const summonMod = await import('../../server/src/modules/combat_scene/summon.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { readFileSync } = await import('node:fs');

  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));

  const buffIdx = skillbuffMod.buildBuffIndex(readFileSync(new URL('../../server/data/config/BuffData.txt', import.meta.url), 'utf8'));
  const skillIdx = skillbuffMod.buildSkillIndex(readFileSync(new URL('../../server/data/config/SkillData.txt', import.meta.url), 'utf8'));
  const activeByCtx = new WeakMap();
  skillbuffMod.setBuffBonusHook((ctx) => {
    const m = activeByCtx.get(ctx);
    if (!m || !ctx.player) return skillbuffMod.ZERO_BUFF_BONUS;
    return skillbuffMod.computeActiveBuffBonus(m.values(), computeTalentBonus(ctx.player), skillIdx);
  });

  const removeBuffImpl = (ctx, tId) => {
    const m = activeByCtx.get(ctx);
    if (!m) return false;
    const old = m.get(tId);
    if (!old) return false;
    m.delete(tId);
    ctx.send(112, { id: ctx.player.id, buffs: [{ layer: 1, uuid: 'b-' + tId, tId, type: 1, skillId: old.baseSkillId ?? '', releaserId: ctx.player.id, skillUUID: old.skillUUID ?? '', skillEffectId: '' }] }, 0, 0);
    return true;
  };

  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    sceneOthers: () => [],
    scenePeersOf: () => [],
    pushBuff: (ctx, tId, wireMs, skillId = '', skillUUID = '') => {
      const m = activeByCtx.get(ctx) ?? new Map();
      activeByCtx.set(ctx, m);
      const ch = buffIdx.byId.get(tId)?.channel || '';
      if (ch) {
        for (const [oldId, old] of m) {
          if (oldId !== tId && buffIdx.byId.get(oldId)?.channel === ch) {
            removeBuffImpl(ctx, oldId);
          }
        }
      }
      m.set(tId, {
        tId,
        baseSkillId: skillId,
        skillUUID,
        until: wireMs > 0 ? Date.now() + wireMs : Number.MAX_SAFE_INTEGER,
      });
      ctx.send(112, { id: ctx.player.id, buffs: [{ layer: 1, uuid: 'b-' + tId, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: ctx.player.id, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    removeBuff: removeBuffImpl,
    pushFullPlayerSnapshot: (ctx) => {
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      ctx.send(11, { id: ctx.player.id, attrs: fullCombatAttrsOf(ctx.player, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, { atk: 0, mag: 0 }, 0, bb) }, 0, 0);
    },
  });
  registerCombatScene(deps);

  const paladin = (o = {}) => makePlayer({
    id: 'pm26d-pal', race: 1, vocation: 6, talentIndex: 1, lv: 60, exp: 0, talents: {}, ...o,
  });
  const warlock = (o = {}) => makePlayer({
    id: 'pm26d-wl', race: 1, vocation: 10, talentIndex: 1, lv: 60, exp: 0, talents: {}, ...o,
  });
  const warrior = (o = {}) => makePlayer({
    id: 'pm26d-war', race: 1, vocation: 1, talentIndex: 3, lv: 60, exp: 0, talents: {}, ...o,
  });
  const monster = (id) => ({ id, tId: 'Mb1003001', x: 51, y: 29, hp: 100000, maxHp: 100000, dead: false });
  const makeMonsters = (n) => new Map(Array.from({ length: n }, (_, i) => ['m' + (i + 1), monster('m' + (i + 1))]));
  function withRng(seq, fn) {
    let i = 0;
    setCombatRngForTest(() => (i < seq.length ? seq[i++] : 0.99));
    try { return fn(); } finally { setCombatRngForTest(null); }
  }

  test('b26d :: TC-006 targetAdd 解析与 AOE 目标上限裁剪 (16014 天使召唤 / 3011 滚石)', () => {
    const tb0 = computeTalentBonus(paladin({ talents: {} }));
    const tb1 = computeTalentBonus(paladin({ talents: { '16014': 1 } }));
    const tb2 = computeTalentBonus(paladin({ talents: { '16014': 2 } }));
    assert.equal(tb0.skills['60021']?.targetAdd ?? 0, 0);
    assert.equal(tb1.skills['60021']?.targetAdd, 1, '16014 lv1 targetAdd=1');
    assert.equal(tb2.skills['60021']?.targetAdd, 2, '16014 lv2 targetAdd=2');

    const run60021 = (talents) => {
      const p = paladin({ statOverride: { attack: 100 }, talents });
      const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), monsters: makeMonsters(5) });
      withRng([0.5, 0.9, 0.5, 0.9, 0.5, 0.9, 0.5, 0.9, 0.5, 0.9], () => {
        resolveHandler(111)({ skillId: '60021001', targetId: 'm1', targetList: ['m1', 'm2', 'm3', 'm4', 'm5'] }, ctx, 1);
      });
      const f111 = frames.find((f) => f.id === 111);
      return { count: f111?.body?.actors?.length ?? 0, m4hp: ctx.monsters.get('m4').hp, m5hp: ctx.monsters.get('m5').hp };
    };
    const r0 = run60021({});
    const r1 = run60021({ '16014': 1 });
    const r2 = run60021({ '16014': 2 });
    assert.equal(r0.count, 3, '无天赋 60021 上限 3 个目标');
    assert.equal(r0.m4hp, 100000, '无天赋第 4 个目标不受伤');
    assert.equal(r1.count, 4, '16014 lv1 上限增至 4 个目标');
    assert.equal(r1.m5hp, 100000, '16014 lv1 第 5 个目标不受伤');
    assert.equal(r2.count, 5, '16014 lv2 上限增至 5 个目标');
    assert.ok(r2.m5hp < 100000, '16014 lv2 第 5 个目标受伤');

    // 通用验证：战士 3011 lv2 targetAdd,2 作用于 10025 怒风斩 (baseTargetMax=3 -> 5)
    const pWar = warrior({ statOverride: { attack: 100 }, talents: { '3011': 2 } });
    const cWar = makeCtx(pWar, { maxHp: maxHpOf(pWar), hp: maxHpOf(pWar), monsters: makeMonsters(6) });
    resolveHandler(111)({ skillId: '10025001', targetId: 'm1', targetList: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'] }, cWar.ctx, 1);
    const fWar = cWar.frames.find((f) => f.id === 111);
    assert.equal(fWar?.body?.actors?.length, 5, '3011 lv2 targetAdd=2 应将 10025 上限从 3 提到 5');

    // primary 不在 targetList 中时，unshift(primary) 后依然遵守上限并保留主目标
    const cPri = makeCtx(paladin({ statOverride: { attack: 100 }, talents: { '16014': 1 } }), { maxHp: 1000, hp: 1000, monsters: makeMonsters(6) });
    resolveHandler(111)({ skillId: '60021001', targetId: 'm6', targetList: ['m1', 'm2', 'm3', 'm4', 'm5'] }, cPri.ctx, 1);
    const actIds = cPri.frames.find((f) => f.id === 111)?.body?.actors?.map((a) => a.id) ?? [];
    assert.equal(actIds.length, 4, 'primary 补入后仍不得突破 targetAdd 上限 4');
    assert.equal(actIds[0], 'm6', '主目标 m6 必须保留在首位');
  });

  test('b26d :: TC-007 skillFaliConsumeWeaken (16003 sgcj 期间 60017 免蓝且持续 10s 不提前消)', () => {
    const p = paladin({ statOverride: { attack: 100 }, talents: { '16003': 3 } });
    const tb = computeTalentBonus(p);
    assert.equal(tb.buffSkillFaliWeaken?.sgcj?.['60017'], 1, '16003 解析 sgcj -> 60017#1');
    assert.equal(tb.skills['60017']?.consumFaliRate ?? 0, 0, '无 sgcj 时不得静态减免 60017 蓝耗');
    const tbPriest = computeTalentBonus(makePlayer({ vocation: 3, talentIndex: 2, talents: { '8015': 3 } }));
    assert.equal(tbPriest.buffSkillFaliWeaken?.sgyd?.['30008'], 1, '8015 通用解析 sgyd -> 30008#1');

    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), mp: 1000, maxMp: 1000, monsters: makeMonsters(1) });
    // 1. 无 sgcj 时放 60017001 正常扣蓝 100
    resolveHandler(111)({ skillId: '60017001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
    assert.equal(ctx.mp, 900, '无 sgcj 应扣 100 蓝');

    // 2. 放 60015001 触发 sgcj
    frames.length = 0;
    withRng([0.5, 0.9, 0.05], () => {
      resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, ctx, 2);
    });
    const f112 = frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId === 'sgcj');
    assert.ok(f112, '60015001 命中应触发 sgcj');
    assert.equal(f112.body.buffs[0].letfTime, '10100', 'sgcj 时长 10000+100');

    // 3. sgcj 期间连续两次施放 60017001 均免蓝 100%，且 sgcj 10s 内不消失
    const mpBefore = ctx.mp;
    resolveHandler(111)({ skillId: '60017001', targetId: 'm1', targetList: ['m1'] }, ctx, 3);
    assert.equal(ctx.mp, mpBefore, 'sgcj 期间第 1 次 60017 应免蓝');
    assert.equal(deps.hasBuff(ctx, 'sgcj'), true, '16003 写明持续 10 秒，消费后 sgcj 不应立即消失');
    resolveHandler(111)({ skillId: '60017001', targetId: 'm1', targetList: ['m1'] }, ctx, 4);
    assert.equal(ctx.mp, mpBefore, 'sgcj 期间第 2 次 60017 仍应免蓝');

    // 4. sgcj 移除/过期后恢复正常扣蓝
    deps.removeBuff(ctx, 'sgcj');
    resolveHandler(111)({ skillId: '60017001', targetId: 'm1', targetList: ['m1'] }, ctx, 5);
    assert.equal(ctx.mp, mpBefore - 100, 'sgcj 消失后 60017 应恢复扣 100 蓝');
  });

  test('b26d :: TC-008 25021 恶魔之核 emzh 瞬发(S2C_114)/+30%增伤/消费 emzh', () => {
    const p = warlock({ statOverride: { attack: 1000 }, talents: { '25010': 3, '25021': 1 } });
    const tb = computeTalentBonus(p);
    assert.equal(tb.skills['100014']?.singingSkillClearDamagePromote, 0.3, '25021 lv1 singingSkillClearDamagePromote=0.3');

    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), mp: 1000, maxMp: 1000, monsters: makeMonsters(1) });
    // 1. 无 emzh 基准伤害
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, ctx, 1);
    });
    const baseHurt = frames.find((f) => f.id === 111)?.body?.actors?.[0]?.hurt ?? 0;
    assert.ok(baseHurt > 0);

    // 2. 100015001 暴击触发 emzh -> 下发 S2C_112 emzh + S2C_114 (100014 瞬发)
    frames.length = 0;
    deps.pushBuff(ctx, 'ryhj', 10000, '20007', '20007001');
    withRng([0.5, 0.01, 0.1], () => {
      resolveHandler(111)({ skillId: '100015001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, ctx, 2);
    });
    assert.equal(deps.hasBuff(ctx, 'emzh'), true, '应获得 emzh');
    const f114Add = frames.find((f) => f.id === 114 && f.body?.strValue === '100014' && f.body?.strValue2 !== '1');
    assert.ok(f114Add, '获得 emzh 且有 25021 时应下发 S2C_114 让 100014 免读条');

    // 3. 客户端瞬发发包先发 startSing=1，再紧接 startSing=0：startSing=1 不应提前消费 emzh
    frames.length = 0;
    resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'], startSing: 1 }, ctx, 3);
    assert.equal(deps.hasBuff(ctx, 'emzh'), true, 'startSing=1 仅回显，不得提前消费 emzh');

    frames.length = 0;
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, ctx, 4);
    });
    const emzhHurt = frames.find((f) => f.id === 111)?.body?.actors?.[0]?.hurt ?? 0;
    assert.equal(emzhHurt, Math.round(baseHurt * 1.3), `emzh 状态下 100014 应增伤 30%: base=${baseHurt}, got=${emzhHurt}`);
    assert.equal(deps.hasBuff(ctx, 'emzh'), false, '施放 100014 后应消费 emzh');
    const f112Del = frames.find((f) => f.id === 112 && f.body?.buffs?.some((b) => b.tId === 'emzh' && b.type === 1));
    assert.ok(f112Del, '消费 emzh 必须下发 S2C_112 type=1 移除 emzh');
    const f114Del = frames.find((f) => f.id === 114 && f.body?.strValue === '100014' && f.body?.strValue2 === '1');
    assert.ok(f114Del, '消费 emzh 必须下发 S2C_114 strValue2="1" 恢复读条');

    // 4. emzh 消费后再次施放 100014 恢复基准伤害
    frames.length = 0;
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, ctx, 5);
    });
    const afterHurt = frames.find((f) => f.id === 111)?.body?.actors?.[0]?.hurt ?? 0;
    assert.equal(afterHurt, baseHurt, '消费 emzh 后再放 100014 不得继续 +30%');

    // 5. 25021 lv5 (+150%) + 施放非 100014 技能(如 100019)不得误消费 emzh
    const pLv5 = warlock({ statOverride: { attack: 1000 }, talents: { '25010': 3, '25021': 5 } });
    const c5 = makeCtx(pLv5, { maxHp: maxHpOf(pLv5), hp: maxHpOf(pLv5), monsters: makeMonsters(1) });
    deps.pushBuff(c5.ctx, 'emzh', 6100, '100014', '100014001');
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100019001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, c5.ctx, 1);
    });
    assert.equal(deps.hasBuff(c5.ctx, 'emzh'), true, '施放 100019 不得误消费 emzh');
    c5.frames.length = 0;
    withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '100014001', targetId: 'm1', targetList: ['m1'], startSing: 0 }, c5.ctx, 2);
    });
    const lv5Hurt = c5.frames.find((f) => f.id === 111)?.body?.actors?.[0]?.hurt ?? 0;
    assert.equal(lv5Hurt, Math.round(baseHurt * 2.5), '25021 lv5 应 +150%: ' + baseHurt + ' -> ' + lv5Hurt);
    assert.equal(deps.hasBuff(c5.ctx, 'emzh'), false, '25021 lv5 施放 100014 后消费 emzh');
  });

  test('b26d :: TC-009 16004 正义之怒(zynhPose 增减伤+互斥) + 25018 魔性凶暴(暗影增伤) + 25015/25016/25020', () => {
    // 1. 16004 正义之怒 (lv1: +10%减伤/-10%伤, lv2: +15%减伤/-15%伤)
    const p0 = paladin({ statOverride: { attack: 1000 }, talents: {} });
    const p1 = paladin({ statOverride: { attack: 1000 }, talents: { '16004': 1 } });
    const p2 = paladin({ statOverride: { attack: 1000 }, talents: { '16004': 2 } });
    assert.equal(computeTalentBonus(p1).zengShangRate, 0, '16004 未开正义怒火时不得常驻生效');
    assert.equal(computeTalentBonus(p1).jianShangRate, 0, '16004 未开正义怒火时不得常驻生效');

    const c0 = makeCtx(p0, { maxHp: maxHpOf(p0), hp: maxHpOf(p0), monsters: makeMonsters(1) });
    const c1 = makeCtx(p1, { maxHp: maxHpOf(p1), hp: maxHpOf(p1), monsters: makeMonsters(1) });
    const c2 = makeCtx(p2, { maxHp: maxHpOf(p2), hp: maxHpOf(p2), monsters: makeMonsters(1) });
    resolveHandler(111)({ skillId: '60006001', targetId: '', targetList: [p0.id] }, c0.ctx, 1);
    resolveHandler(111)({ skillId: '60006001', targetId: '', targetList: [p1.id] }, c1.ctx, 1);
    resolveHandler(111)({ skillId: '60006001', targetId: '', targetList: [p2.id] }, c2.ctx, 1);
    assert.equal(deps.hasBuff(c0.ctx, 'zynhPose'), true, '60006001 必须挂出 zynhPose buff');
    const bb0 = skillbuffMod.activeBuffBonusOf(c0.ctx);
    const bb1 = skillbuffMod.activeBuffBonusOf(c1.ctx);
    const bb2 = skillbuffMod.activeBuffBonusOf(c2.ctx);
    assert.ok(Math.abs(bb0.jianShangRate - 0.10) < 1e-9 && Math.abs(bb0.zengShangRate + 0.10) < 1e-9, '无天赋 60006: +10% 减伤 / -10% 伤');
    assert.ok(Math.abs(bb1.jianShangRate - 0.20) < 1e-9 && Math.abs(bb1.zengShangRate + 0.20) < 1e-9, '16004 lv1: +20% 减伤 / -20% 伤');
    assert.ok(Math.abs(bb2.jianShangRate - 0.25) < 1e-9 && Math.abs(bb2.zengShangRate + 0.25) < 1e-9, '16004 lv2: +25% 减伤 / -25% 伤');
    assert.ok(mitigateWithReduction(1000, 100, bb2.jianShangRate) < mitigateWithReduction(1000, 100, bb0.jianShangRate), '16004 实际承伤应降低');
    const s11Pal = c2.frames.filter((f) => f.id === 11).pop();
    const m11Pal = new Map((s11Pal?.body?.attrs ?? []).map((a) => [a.key, Number(a.value)]));
    assert.ok(Math.abs((m11Pal.get(29) ?? 0) - 0.255) < 1e-9, 'S2C_11 key29 应同步 16004 lv2 减伤(+0.25) + 种族(0.005)');
    assert.ok(Math.abs((m11Pal.get(28) ?? 0) - (-0.23)) < 1e-9, 'S2C_11 key28 应同步 16004 lv2 降伤(-0.25) + 种族(0.02)');
    const tbWarDef = computeTalentBonus(warrior({ talents: { '3004': 2 } }));
    assert.ok(Math.abs((tbWarDef.conditionalBuffMod?.defensePose?.jianShangRate ?? 0) - 0.15) < 1e-9, '3004 lv2 通用解析 defensePose');

    const hit = (wrap) => withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: '60015001', targetId: 'm1', targetList: ['m1'] }, wrap.ctx, 2);
      return wrap.frames.filter((f) => f.id === 111).pop()?.body?.actors?.[0]?.hurt ?? 0;
    });
    assert.ok(hit(c2) < hit(c0), '16004 lv2 开启正义怒火后输出应低于无天赋');

    // 切换到 60024001 神圣意志 (同 sqsPose 通道互斥替换 zynhPose)
    c2.frames.length = 0;
    resolveHandler(111)({ skillId: '60024001', targetId: '', targetList: [p2.id] }, c2.ctx, 3);
    assert.equal(deps.hasBuff(c2.ctx, 'zynhPose'), false, '切换神圣意志必须移除 zynhPose');
    assert.equal(deps.hasBuff(c2.ctx, 'ssyzPose'), true, '切换神圣意志必须激活 ssyzPose');

    // 2. 25018 魔性凶暴：暗影伤害 +1%/+2%，火焰技能不吃
    const wBase = warlock({ statOverride: { attack: 1000 }, talents: {} });
    const w25018 = warlock({ statOverride: { attack: 1000 }, talents: { '25018': 2 } });
    assert.equal(computeTalentBonus(w25018).schoolDamagePromote?.['暗影'], 0.02, '25018 lv2 暗影增伤 2%');
    const cw0 = makeCtx(wBase, { maxHp: maxHpOf(wBase), hp: maxHpOf(wBase), monsters: makeMonsters(1) });
    const cw1 = makeCtx(w25018, { maxHp: maxHpOf(w25018), hp: maxHpOf(w25018), monsters: makeMonsters(1) });
    const castHurt = (wrap, sid, seqNo) => withRng([0.5, 0.9], () => {
      resolveHandler(111)({ skillId: sid, targetId: 'm1', targetList: ['m1'], startSing: 0 }, wrap.ctx, seqNo);
      return wrap.frames.filter((f) => f.id === 111).pop()?.body?.actors?.[0]?.hurt ?? 0;
    });
    const shadow0 = castHurt(cw0, '100014001', 1);
    const shadow1 = castHurt(cw1, '100014001', 1);
    assert.equal(shadow1, Math.round(shadow0 * 1.02), `25018 lv2 灵魂之箭(暗影)应 +2%: ${shadow0} -> ${shadow1}`);
    const fire0 = castHurt(cw0, '100019001', 2);
    const fire1 = castHurt(cw1, '100019001', 2);
    assert.equal(fire1, fire0, '25018 不得作用于烧尽(火焰伤害)');

    // 3. 25015 迅捷邪犬 / 25016 小鬼激励 / 25020 末日降临 协同校验
    const wAll = warlock({ talents: { '25015': 3, '25016': 2, '25020': 1 } });
    const tbAll = computeTalentBonus(wAll);
    const stXq0 = summonMod.spawnSummon('w0', summonMod.summonSpecOf('100017001'), 59, 10, 10, 1000, {}, computeTalentBonus(wBase));
    const stXq1 = summonMod.spawnSummon('w1', summonMod.summonSpecOf('100017001'), 59, 10, 10, 1000, {}, tbAll);
    assert.ok(stXq1.intervalMs < stXq0.intervalMs, '25015 邪犬攻速提升');
    const stXg1 = summonMod.spawnSummon('w1', summonMod.summonSpecOf('100005001'), 59, 10, 10, 1000, {}, tbAll);
    assert.equal(summonMod.rollSummonHit(stXg1, 0, 0.05).crit, true, '25016 小鬼暴击率 +10%');
    const cw20 = makeCtx(wAll, { maxHp: maxHpOf(wAll), hp: maxHpOf(wAll), monsters: makeMonsters(1) });
    resolveHandler(111)({ skillId: '100018001', targetId: '', targetList: [wAll.id] }, cw20.ctx, 1);
    assert.ok(Math.abs(skillbuffMod.activeBuffBonusOf(cw20.ctx).jiSuRate - 0.15) < 1e-9, '25020 mrjl +15% 急速');
  });
}
