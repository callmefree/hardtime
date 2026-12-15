// test/behavior/b46d1-companion-state.test.mjs —— Batch 46D1：f1012 援助伙伴 skillQuick + MP/HP 状态。
//
// 官服证据（/workspace/.tmp/prison1215/reassembled.jsonl S2C_16 idx71/76）：
//   洛瑞安 skills 11 条（60000 type=0）、skillQuick 10 格（index 0..9）；
//   塞勒纳斯 skills 7 条（20001 type=0）、skillQuick 6 格（index 0..5）；
//   面板 HP/MP 上下限 1654/1000、1609/1000；S2C_11 更新形状 {id, attrs:[{key:24,currHp},{key:25,currMp}]}。
// 本组测试钉：抓包逐格 skillQuick/skills 顺序、初始蓝量状态、治疗伙伴后 S2C_11 真实下发。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRISON = '/workspace/.tmp/prison1215/reassembled.jsonl';
const HAS_PRISON = existsSync(PRISON);
const SKIP = !HAS_DATA ? '需要 server/data/config/*.txt' : false;

{
  const { companionDefsOf, spawnCompanions, companionSkillListOf, companionSkillQuickOf } =
    await import('../../server/src/modules/shared/fuben/companions.ts');
  const LR_QUICK = ['60003', '60004', '60005', '60002', '60008', '60009', '60011', '60012', '60001', '60017'];
  const LR_SKILLS = [['60009', 1], ['60008', 1], ['60017', 1], ['60005', 1], ['60004', 1], ['60003', 1], ['60002', 1], ['60012', 1], ['60001', 1], ['60000', 0], ['60011', 1]];
  const SL_QUICK = ['20007', '20005', '20004', '20022', '20018', '20016'];
  const SL_SKILLS = [['20005', 1], ['20016', 1], ['20004', 1], ['20001', 0], ['20022', 1], ['20007', 1], ['20018', 1]];

  test('b46d1 :: skillQuick/skillList 格位与顺序对齐 f1012 抓包（洛瑞安 10 格 / 塞勒纳斯 6 格）', () => {
    const defs = companionDefsOf('f1012');
    const lr = defs.find((d) => d.id === 'Cp_f1012_1');
    const sl = defs.find((d) => d.id === 'Cp_f1012_2');
    assert.ok(lr && sl);
    assert.deepEqual(companionSkillQuickOf(lr), LR_QUICK.map((skillId, index) => ({ index, skillId })));
    assert.deepEqual(companionSkillListOf(lr).map((s) => [s.id, s.type]), LR_SKILLS);
    assert.deepEqual(companionSkillQuickOf(sl), SL_QUICK.map((skillId, index) => ({ index, skillId })));
    assert.deepEqual(companionSkillListOf(sl).map((s) => [s.id, s.type]), SL_SKILLS);
  });

  test('b46d1 :: 初始 MP/HP 状态按官服 S2C_16 面板（HP 满、MP 1000）', () => {
    const defs = companionDefsOf('f1012');
    assert.deepEqual(defs.map((d) => d.maxMp), [1000, 1000]);
    const st = spawnCompanions('p-probe', defs, 94, 14);
    assert.deepEqual(st.map((c) => [c.name ?? c.def.name, c.hp, c.maxHp, c.mp, c.maxMp]), [
      ['洛瑞安', 1654, 1654, 1000, 1000],
      ['塞勒纳斯', 1609, 1609, 1000, 1000],
    ]);
  });

  test('b46d1 :: index companionView 下发 skillQuick + 真实 MP/HP 状态（源码接线）', () => {
    const src = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
    assert.match(src, /skillQuick: companionSkillQuickOf\(c\.def\)/);
    assert.match(src, /skillList: companionSkillListOf\(c\.def\)/);
    assert.match(src, /currMp: c\.mp,/);
    assert.match(src, /currHp: c\.hp,/);
  });

  test('b46d1 :: 抓包基线存在时逐格复核（S2C_16 原始 skillQuick/skills）', { skip: HAS_PRISON ? false : '缺少 /workspace/.tmp/prison1215/reassembled.jsonl' }, () => {
    const rows = readFileSync(PRISON, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const views = [];
    for (const r of rows) {
      if (r.msgId !== 16) continue;
      for (const p of (r.obj?.players ?? [])) {
        const name = p?.playerMsg?.name;
        if (name === '洛瑞安' || name === '塞勒纳斯') views.push(p);
      }
    }
    const lr = views.find((v) => v.playerMsg.name === '洛瑞安');
    const sl = views.find((v) => v.playerMsg.name === '塞勒纳斯');
    assert.ok(lr && sl, 'f1012 两名伙伴 S2C_16 样本存在');
    assert.deepEqual((lr.skillQuick ?? []).map((q) => q.skillId), LR_QUICK);
    assert.deepEqual((sl.skillQuick ?? []).map((q) => q.skillId), SL_QUICK);
    assert.deepEqual((lr.skillList ?? []).map((s) => [s.id, s.type]), LR_SKILLS);
    assert.deepEqual((sl.skillList ?? []).map((s) => [s.id, s.type]), SL_SKILLS);
    assert.equal(lr.playerMsg.currMp, 1000);
    assert.equal(sl.playerMsg.currMp, 1000);
  });
}

if (!HAS_DATA) {
  test('b46d1 :: 伙伴治疗回血推 S2C_11（干净树跳过）', { skip: SKIP }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));
  const skillIdx = skillbuffMod.buildSkillIndex(readFileSync(path.join(ROOT, 'server/data/config/SkillData.txt'), 'utf8'));
  const activeByCtx = new WeakMap();
  const liveCtxs = new Set();
  skillbuffMod.setBuffBonusHook((ctx) => {
    const m = activeByCtx.get(ctx);
    if (!m || !ctx.player) return skillbuffMod.ZERO_BUFF_BONUS;
    return skillbuffMod.computeActiveBuffBonus(m.values(), computeTalentBonus(ctx.player), skillIdx);
  });
  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    liveCtxs,
    sceneOthers: (c) => [...liveCtxs].filter((q) => q !== c && q.player && c.player && q.player.mapId === c.player.mapId),
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
  });
  combatMod.registerCombatScene(deps);
  const companion = (id, x, y, hp = 500, maxHp = 1000, mp = 900) => ({
    id,
    def: { id: 'Cp_f1012_1', mapId: 'f1012', name: '洛瑞安', vocation: 6, sex: 1, lv: 1, maxHp, maxMp: 1000, attack: 100, intervalMs: 1700, followDistance: 3 },
    x, y, hp, maxHp, mp, maxMp: 1000, nextAttackAt: 0,
  });
  const makePlayerAt = (id, o = {}) => makePlayer({ id, race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], mapId: 'f1012', ...o });
  const makeScene = (p, o = {}) => {
    liveCtxs.clear();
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

  test('b46d1 :: 治疗伙伴后 HP 真实变化，S2C_111 之后补发 S2C_11 key24/key25', () => {
    const p = makePlayerAt('pm46d1-heal', { talents: { '1023': 10 } });
    const cp = companion('Cp_f1012_1-pm46d1-heal', 11, 11, 500, 1000, 900);
    const { ctx, frames } = makeScene(p, { companions: [cp] });
    resolveHandler(111)({ skillId: '60005001', targetId: cp.id, targetList: [cp.id] }, ctx, 1);
    const f111 = frames.find((f) => f.id === 111);
    assert.ok(f111, '必须回 S2C_111');
    assert.equal(cp.hp, 521, '治疗量 10%攻击强度(6)+20 = 21');
    const i111 = frames.findIndex((f) => f.id === 111);
    const i11 = frames.findIndex((f) => f.id === 11 && f.body?.id === cp.id);
    assert.ok(i11 > i111, 'S2C_11 必须在 S2C_111 之后（官服 f1012 idx864→866）');
    const f11 = frames[i11];
    assert.deepEqual(f11.body.attrs, [{ key: 24, value: '521' }, { key: 25, value: '900' }], 'key24=currHp/key25=currMp 对齐抓包');
  });

  test('b46d1 :: 满血伙伴被治疗无变化时不补发 S2C_11（只在真实变化时推）', () => {
    const p = makePlayerAt('pm46d1-full', { talents: { '1023': 10 } });
    const cp = companion('Cp_f1012_1-pm46d1-full', 11, 11, 1000, 1000, 1000);
    const { ctx, frames } = makeScene(p, { companions: [cp] });
    resolveHandler(111)({ skillId: '60005001', targetId: cp.id, targetList: [cp.id] }, ctx, 1);
    assert.equal(cp.hp, 1000);
    assert.ok(!frames.some((f) => f.id === 11 && f.body?.id === cp.id), '无变化不发 S2C_11');
  });
}
