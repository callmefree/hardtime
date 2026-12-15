// test/behavior/b46c-friendly-heal.test.mjs —— Batch 46C: 友方技能结算（治疗回血 + T3/T5 友方 actor + 伙伴/队友 buff）。
//
// 官服证据：f1012（/workspace/.tmp/prison1215）60005001 神光术 S2C_111 治疗 actor curHp 上涨
// （1878→1917 等，目标为玩家，attackResult=1、attackType=0）；20005001 魔威增幅 actors = 玩家+两名伙伴
// 3 条且 attackResult=0；60009001 坚定光环 S2C_112 对玩家+两名伙伴 3 个目标各发一条，
// releaserId=施法者、skillId=基础 id、skillUUID=realId。
// 本批口径：targetList 里的同图队友/援助伙伴进入 actors 结算；直接治疗按 SkillData.Parameter 表内
// 系数（s1% 面板攻击/法术强度 + s2）回血并回传 actors[].curHp；友方 buff 下发给范围内友方（含伙伴）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRISON = '/workspace/.tmp/prison1215/frames.jsonl';
const HAS_PRISON = existsSync(PRISON);
const SKIP = !HAS_DATA ? '需要 server/data/config/*.txt' : false;

if (!HAS_DATA) {
  test('b46c :: 友方技能结算（干净树跳过）', { skip: SKIP }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { fullCombatAttrsOf, combatStrenOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');

  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));
  const skillIdx = skillbuffMod.buildSkillIndex(readFileSync(path.join(ROOT, 'server/data/config/SkillData.txt'), 'utf8'));
  const activeByCtx = new WeakMap();
  const liveCtxs = new Set();
  const pushBuffCalls = [];
  skillbuffMod.setBuffBonusHook((ctx) => {
    const m = activeByCtx.get(ctx);
    if (!m || !ctx.player) return skillbuffMod.ZERO_BUFF_BONUS;
    return skillbuffMod.computeActiveBuffBonus(m.values(), computeTalentBonus(ctx.player), skillIdx);
  });

  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    liveCtxs,
    sceneOthers: (c) => [...liveCtxs].filter((q) => q !== c && q.player && c.player && q.player.mapId === c.player.mapId),
    pushBuff: (ctx, tId, wireMs, skillId = '', skillUUID = '', timerMs = wireMs, releaserId) => {
      const pid = ctx.player.id;
      const rel = releaserId || pid;
      const m = activeByCtx.get(ctx) ?? new Map();
      activeByCtx.set(ctx, m);
      m.set(tId, { tId, baseSkillId: skillId, skillUUID, releaserId: rel, until: wireMs > 0 ? Date.now() + wireMs : Number.MAX_SAFE_INTEGER });
      pushBuffCalls.push({ target: pid, tId, skillId, skillUUID, releaserId: rel, wireMs });
      ctx.send(112, { id: pid, buffs: [{ layer: 1, uuid: 'b-' + tId + '-' + pid, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: rel, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    pushFullPlayerSnapshot: (ctx) => {
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      ctx.send(11, { id: ctx.player.id, attrs: fullCombatAttrsOf(ctx.player, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, { atk: 0, mag: 0 }, 0, bb) }, 0, 0);
    },
  });
  combatMod.registerCombatScene(deps);

  const companion = (id, x, y, hp = 500, maxHp = 1000) => ({
    id,
    def: { id: 'Cp_f1012_1', mapId: 'f1012', name: '洛瑞安', vocation: 6, sex: 1, lv: 1, maxHp, maxMp: 1000, attack: 100, intervalMs: 1700, followDistance: 3 },
    x, y, hp, maxHp, mp: 900, maxMp: 1000, nextAttackAt: 0,
  });
  const makePlayerAt = (id, o = {}) => makePlayer({ id, race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], mapId: 'f1012', ...o });
  const makeScene = (p, o = {}) => {
    liveCtxs.clear();
    pushBuffCalls.length = 0;
    const { ctx, frames } = makeCtx(p, {
      maxHp: o.maxHp ?? 2000, hp: o.hp ?? 1500, mp: 1000, maxMp: 1000,
      px: o.px ?? 10, py: o.py ?? 10,
      monsters: new Map(o.monsters ?? []),
      companions: o.companions,
    });
    ctx.player.mapId = p.mapId ?? 'f1012';
    liveCtxs.add(ctx);
    return { ctx, frames };
  };

  test('b46c :: 神光术 T5 单体治疗回血并回传 actors[].curHp（伙伴目标）', () => {
    // 战士天赋 1023 给攻击强度 6（vocation 不限制技能结算），神光术 lv1 = 10%;20。
    const p = makePlayerAt('pm46c-pal', { vocation: 1, talentIndex: 1, talents: { '1023': 10 }, mapId: 'f1012' });
    const cp = companion('Cp_f1012_1-pm46c-pal', 11, 11, 500, 1000);
    const { ctx, frames } = makeScene(p, { hp: 1500, companions: [cp] });
    assert.equal(combatStrenOf(p).attackStren, 6, '夹具攻击强度=6');
    resolveHandler(111)({ skillId: '60005001', targetId: 'M999', targetList: [cp.id] }, ctx, 1);
    const heal = Math.round(6 * 0.10) + 20;
    const f111 = frames.find((f) => f.id === 111);
    assert.ok(f111, '必须回 S2C_111');
    assert.equal(f111.body.attackType, 0, '治疗技能 attackType=0');
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [cp.id], 'actors 只含被治疗伙伴');
    const actor = f111.body.actors[0];
    assert.equal(actor.attackResult, 1, '官服 60005001 治疗 actor.attackResult=1');
    assert.equal(actor.curHp, 500 + heal, '治疗 actor.curHp 必须上涨（表内 10%攻击强度+20）');
    assert.equal(cp.hp, 500 + heal, '伙伴实体 HP 必须真实回血');
    assert.ok((f111.body.actors ?? []).every((a) => !/^M\d/.test(a.id)), '不得出现怪物 actor');
  });

  test('b46c :: 治疗术 T5 单体治疗按法术强度回血（同图队友目标）', () => {
    // 法师天赋 5018 lv10 给法术强度 25；治疗术 lv1 = 10%;20。
    const p = makePlayerAt('pm46c-heal', { vocation: 2, talentIndex: 2, talents: { '5018': 10 } });
    const { ctx, frames } = makeScene(p, { hp: 1500 });
    const target = makePlayerAt('pm46c-ally', { vocation: 1, talents: {} });
    const { ctx: tctx, frames: tframes } = makeCtx(target, { maxHp: 1000, hp: 300, mp: 1000, maxMp: 1000, px: 11, py: 10 });
    liveCtxs.add(tctx);
    assert.equal(combatStrenOf(p).magicStren, 25, '夹具法术强度=25');
    resolveHandler(111)({ skillId: '30008001', targetId: 'M999', targetList: [target.id] }, ctx, 1);
    const heal = Math.round(25 * 0.10) + 20;
    const f111 = frames.find((f) => f.id === 111);
    const actor = (f111.body.actors ?? []).find((a) => a.id === target.id);
    assert.ok(actor, '队友必须进入 actors');
    assert.equal(actor.attackResult, 1);
    assert.equal(actor.curHp, 300 + heal, '按法术强度 10%+20 回血');
    assert.equal(tctx.hp, 300 + heal, '队友连接 HP 同步上涨');
    assert.equal(ctx.hp, 1500, '施法者自己不得被 T5 单体治疗误改');
    assert.ok(tframes.some((f) => f.id === 111), '同图队友收到 S2C_111 广播');
    assert.ok(!frames.some((f) => f.id === 112), '治疗术无友方 buff 112');
  });

  test('b46c :: 圣光普照 T3 群体治疗给自身+队友+伙伴回血（最多5目标）', () => {
    const p = makePlayerAt('pm46c-aoe', { vocation: 2, talentIndex: 2, talents: { '5018': 10 } });
    const cp = companion('Cp_f1012_1-pm46c-aoe', 11, 11, 100, 1000);
    const { ctx, frames } = makeScene(p, { hp: 500, companions: [cp] });
    const target = makePlayerAt('pm46c-ally2', {});
    const { ctx: tctx } = makeCtx(target, { maxHp: 1000, hp: 200, mp: 1000, maxMp: 1000, px: 12, py: 10 });
    liveCtxs.add(tctx);
    resolveHandler(111)({ skillId: '30018001', targetId: 'M999', targetList: [p.id, target.id, cp.id] }, ctx, 1);
    const heal = Math.round(25 * 0.128) + 40;
    const f111 = frames.find((f) => f.id === 111);
    const actors = f111.body.actors ?? [];
    assert.deepEqual(actors.map((a) => a.id), [p.id, target.id, cp.id], '3 个友方 actor 全部保留');
    assert.ok(actors.every((a) => a.attackResult === 1 && a.hurt === 0), '治疗 actor：attackResult=1、无伤害');
    assert.deepEqual(actors.map((a) => a.curHp), [500 + heal, 200 + heal, 100 + heal], '各自 curHp 按表内系数上涨');
    assert.equal(ctx.hp, 500 + heal, '自身 HP 上涨');
    assert.equal(tctx.hp, 200 + heal, '队友 HP 上涨');
    assert.equal(cp.hp, 100 + heal, '伙伴 HP 上涨');
    assert.equal(f111.body.attackType, 0, '治疗技能 attackType=0');
  });

  test('b46c :: 20005001 友方 buff（S2C_112）下发给自身/队友/伙伴，releaserId/skillUUID 对齐 f1012', () => {
    const p = makePlayerAt('pm46c-buff', { vocation: 2, talentIndex: 2, talents: {} });
    const cp = companion('Cp_f1012_1-pm46c-buff', 11, 11, 500, 1000);
    const { ctx, frames } = makeScene(p, { companions: [cp] });
    const target = makePlayerAt('pm46c-ally3', {});
    const { ctx: tctx, frames: tframes } = makeCtx(target, { maxHp: 1000, hp: 800, mp: 1000, maxMp: 1000, px: 12, py: 10 });
    liveCtxs.add(tctx);
    resolveHandler(111)({ skillId: '20005001', targetId: 'M999', targetList: [p.id, target.id, cp.id] }, ctx, 1);
    const f111 = frames.find((f) => f.id === 111);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [p.id, target.id, cp.id], '20005001 actors 含玩家+伙伴');
    assert.ok((f111.body.actors ?? []).every((a) => a.attackResult === 0), '友方 buff actor.attackResult=0（f1012）');
    assert.equal(f111.body.attackType, 0);

    const self112 = frames.find((f) => f.id === 112 && f.body?.id === p.id);
    assert.ok(self112, '施法者收到自身 112');
    const selfBuff = self112.body.buffs[0];
    assert.equal(selfBuff.tId, 'aszh');
    assert.equal(selfBuff.skillId, '20005', 'skillId=基础 id');
    assert.equal(selfBuff.skillUUID, '20005001', 'skillUUID=realId');
    assert.equal(selfBuff.releaserId, p.id);
    assert.equal(selfBuff.letfTime, '120100');

    const ally112 = tframes.find((f) => f.id === 112 && f.body?.id === target.id);
    assert.ok(ally112, '队友收到以自己为 id 的 112');
    const allyBuff = ally112.body.buffs[0];
    assert.equal(allyBuff.tId, 'aszh');
    assert.equal(allyBuff.releaserId, p.id, '队友 buff releaserId=施法者');
    assert.equal(allyBuff.skillUUID, '20005001');
    assert.equal(allyBuff.skillId, '20005');

    const cp112 = frames.find((f) => f.id === 112 && f.body?.id === cp.id);
    assert.ok(cp112, '伙伴收到以伙伴 id 为 id 的 112');
    const cpBuff = cp112.body.buffs[0];
    assert.equal(cpBuff.tId, 'aszh');
    assert.equal(cpBuff.type, 0);
    assert.equal(cpBuff.releaserId, p.id, '伙伴 buff releaserId=施法者');
    assert.equal(cpBuff.skillUUID, '20005001');
    assert.equal(cpBuff.skillId, '20005');
    assert.equal(cpBuff.letfTime, '120100');
  });

  test('b46c :: 60009001 坚定光环 T0 群体 buff 按表内半径扩到范围内伙伴/队友', () => {
    const p = makePlayerAt('pm46c-aura', { vocation: 6, mapId: 'f1012' });
    const cp = companion('Cp_f1012_1-pm46c-aura', 11, 11, 500, 1000);
    const { ctx, frames } = makeScene(p, { companions: [cp] });
    const target = makePlayerAt('pm46c-ally4', {});
    const { ctx: tctx, frames: tframes } = makeCtx(target, { maxHp: 1000, hp: 800, mp: 1000, maxMp: 1000, px: 10, py: 12 });
    liveCtxs.add(tctx);
    // T0 targetList 客户端只给自己；半径 yx 30码=5格，伙伴(11,11)/队友(10,12) 都在范围内。
    resolveHandler(111)({ skillId: '60009001', targetId: 'M999', targetList: [p.id] }, ctx, 1);
    const f111 = frames.find((f) => f.id === 111);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [p.id], 'T0 actor 仍只含自己（官服 60009001 f1012）');
    const selfBuff = frames.find((f) => f.id === 112 && f.body?.id === p.id)?.body?.buffs?.[0];
    const allyBuff = tframes.find((f) => f.id === 112 && f.body?.id === target.id)?.body?.buffs?.[0];
    const cpBuff = frames.find((f) => f.id === 112 && f.body?.id === cp.id)?.body?.buffs?.[0];
    assert.ok(selfBuff && allyBuff && cpBuff, '玩家+队友+伙伴都收到 112');
    for (const b of [selfBuff, allyBuff, cpBuff]) {
      assert.equal(b.tId, 'jdghxg');
      assert.equal(b.skillId, '60009');
      assert.equal(b.skillUUID, '60009001');
      assert.equal(b.releaserId, p.id);
      assert.equal(b.letfTime, '-1', '永久光环 letfTime=-1');
    }
  });

  test('b46c :: f1012 官服 60005001/20005001 帧形状基线（抓包存在时）', { skip: HAS_PRISON ? false : '缺少 /workspace/.tmp/prison1215/frames.jsonl' }, () => {
    const rows = readFileSync(PRISON, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const heals = rows.filter((r) => r.msgId === 111 && r.obj?.skillId === '60005001' && r.obj?.startSing !== 1);
    assert.ok(heals.length >= 10, 'f1012 官服 60005001 完成帧存在');
    for (const h of heals) {
      const a = (h.obj.actors ?? [])[0];
      assert.ok(a && a.attackResult === 1 && !/^M\d/.test(a.id), '60005001 治疗 actor 为友方且 attackResult=1');
      assert.equal(h.obj.attackType, 0, '60005001 attackType=0');
    }
    const cast20005 = rows.filter((r) => r.msgId === 111 && r.obj?.skillId === '20005001' && r.obj?.startSing !== 1);
    assert.ok(cast20005.length > 0, 'f1012 官服 20005001 帧存在');
    for (const c of cast20005) {
      assert.ok((c.obj.actors ?? []).length >= 2, '20005001 actors 含玩家+伙伴');
      assert.ok((c.obj.actors ?? []).every((a) => a.attackResult === 0), '20005001 actor.attackResult=0');
    }
    const b112 = rows.filter((r) => r.msgId === 112).flatMap((r) => (r.obj?.buffs ?? []).map((b) => ({ f: r.obj, b })));
    const aszh = b112.find((x) => x.b.tId === 'aszh');
    assert.ok(aszh, 'f1012 aszh 112 存在');
    assert.equal(aszh.b.skillId, '20005');
    assert.equal(aszh.b.skillUUID, '20005001');
    assert.notEqual(aszh.b.releaserId, aszh.f.id, '伙伴施放：releaserId=施法者伙伴，不是受术者玩家');
    const aura = b112.filter((x) => x.b.tId === 'jdghxg');
    assert.ok(aura.length >= 3, 'f1012 坚定光环对玩家+两名伙伴各发 112');
    assert.ok(aura.some((x) => x.f.id !== x.b.releaserId), '光环 id 可以为伙伴（受术者不是施法者）');
  });
}
