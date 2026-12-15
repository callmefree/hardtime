// test/behavior/b46a-friendly-targetlist.test.mjs —— Batch 46A: C2S_111 自身/友方技能以 targetList 为准。
//
// 官服证据：captures/official/20261124-s1（20007001×27，targetId=怪、targetList=[自己]，
// S2C_111.actors 仅自己且 attackType=0）与 captures/official/20261213-f1012（20007001/20005001）。
// 修复口径：SkillData.mainAttrScope ∈ T0/T3/T5 且 needTarget=0 的自身/友方技能，
// 不把 targetId 当前怪并入结算；伤害类技能（T1/T2/T4 及 T0 needTarget=1）维持 r292。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const S1_CAP = path.join(ROOT, 'captures/official/20261124-s1/frames.jsonl');
const F1012_CAP = path.join(ROOT, 'captures/official/20261213-f1012/frames.jsonl');
const HAS_CAPS = existsSync(S1_CAP) && existsSync(F1012_CAP);
const SKIP = !HAS_DATA ? '需要 server/data/config/*.txt' : false;

if (!HAS_DATA) {
  test('b46a :: 自身/友方技能 targetList 权威化（干净树跳过）', { skip: SKIP }, () => {});
} else {
  const bonusMod = await import('../../server/src/core/bonus.ts');
  const skillbuffMod = await import('../../server/src/core/skillbuff.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { fullCombatAttrsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const protobuf = (await import('protobufjs')).default;

  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));
  const skillIdx = skillbuffMod.buildSkillIndex(readFileSync(path.join(ROOT, 'server/data/config/SkillData.txt'), 'utf8'));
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
    pushFullPlayerSnapshot: (ctx) => {
      const bb = skillbuffMod.activeBuffBonusOf(ctx);
      ctx.send(11, { id: ctx.player.id, attrs: fullCombatAttrsOf(ctx.player, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, 0, { atk: 0, mag: 0 }, 0, bb) }, 0, 0);
    },
  });
  combatMod.registerCombatScene(deps);

  const player = (id = 'pm46a', vocation = 10) => makePlayer({
    id, race: 1, vocation, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [],
  });
  const monster = (id = 'm1', hp = 100000) => ({ id, tId: 'Mb1003001', x: 51, y: 29, hp, maxHp: hp, dead: false });
  const withRng = (fn, v = 0.5) => {
    combatMod.setCombatRngForTest(() => v);
    try { return fn(); } finally { combatMod.setCombatRngForTest(null); }
  };
  const makeScene = (p, monsters) => {
    const { ctx, frames } = makeCtx(p, { maxHp: maxHpOf(p), hp: maxHpOf(p), mp: 1000, maxMp: 1000, monsters: new Map(monsters.map((m) => [m.id, m])) });
    return { ctx, frames };
  };

  test('b46a :: 自身增益带 targetId=怪时 actors 只含自己、无伤害无仇恨（20007001/60003001）', () => {
    for (const [skillId, vocation] of [['20007001', 10], ['60003001', 6]]) {
      const p = player('pm46a-' + skillId, vocation);
      const m = monster('m1');
      const { ctx, frames } = makeScene(p, [m]);
      resolveHandler(111)({ skillId, targetId: 'm1', targetList: [p.id] }, ctx, 1);
      const f111 = frames.find((f) => f.id === 111);
      assert.ok(f111, skillId + ' 必须回 S2C_111');
      assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [p.id], skillId + ' actors 只含自己');
      assert.equal(f111.body.attackType, 0, skillId + ' attackType=0（官服自身增益帧）');
      assert.equal(m.hp, 100000, skillId + ' 不得扣怪血');
      assert.equal(m.hateTargetId, undefined, skillId + ' 不得写入怪物仇恨目标');
      assert.equal(m.hateUntil, undefined, skillId + ' 不得刷新怪物仇恨时间');
      assert.equal(m.provokedUntil, undefined, skillId + ' 不得置 provoked');
      assert.equal(p.lastTargetId, undefined, skillId + ' 不得写玩家 lastTargetId');
      assert.ok(frames.find((f) => f.id === 112 && f.body?.buffs?.[0]?.tId), skillId + ' 自身增益 S2C_112 仍下发');
    }
  });

  test('b46a :: T3/T5 友方技能带 targetId=怪时 actors 只含友方、无伤害无仇恨（20005001/60005001）', () => {
    for (const [skillId, vocation] of [['20005001', 10], ['60005001', 6]]) {
      const p = player('pm46a-' + skillId, vocation);
      const m = monster('m1');
      const { ctx, frames } = makeScene(p, [m]);
      resolveHandler(111)({ skillId, targetId: 'm1', targetList: [p.id] }, ctx, 1);
      const f111 = frames.find((f) => f.id === 111);
      assert.ok(f111, skillId + ' 必须回 S2C_111');
      assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [p.id], skillId + ' actors 只含友方');
      assert.equal(f111.body.attackType, 0, skillId + ' attackType=0');
      assert.equal(m.hp, 100000, skillId + ' 不得扣怪血');
      assert.equal(m.hateTargetId, undefined, skillId + ' 不得写入怪物仇恨');
    }
  });

  test('b46a :: 伤害技能主目标结算不回归（T1 单体 / T2 AoE / 主目标不在 targetList 仍 unshift / T0 needTarget=1 献祭）', () => {
    withRng(() => {
      // T1 单体：主目标照常扣血/仇恨
      {
        const p = player('pm46a-t1', 10);
        const m1 = monster('m1');
        const { ctx, frames } = makeScene(p, [m1]);
        resolveHandler(111)({ skillId: '20002001', targetId: 'm1', targetList: ['m1'] }, ctx, 1);
        const f111 = frames.find((f) => f.id === 111);
        assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), ['m1'], 'T1 主目标必须结算');
        assert.ok((f111.body.actors[0].hurt ?? 0) > 0, 'T1 主目标必须受伤');
        assert.ok(m1.hp < 100000, 'T1 怪物必须扣血');
        assert.equal(f111.body.attackType, 1, '伤害技能 attackType=1');
        assert.equal(m1.hateTargetId, p.id, 'T1 必须写仇恨');
      }
      // T2 AoE：targetList 多目标全结算，主目标排首位（r292 口径）
      {
        const p = player('pm46a-aoe', 10);
        const ms = ['m1', 'm2', 'm3', 'm4', 'm5'].map((id) => monster(id));
        const { ctx, frames } = makeScene(p, ms);
        resolveHandler(111)({ skillId: '20004001', targetId: 'm1', targetList: ms.map((m) => m.id) }, ctx, 1);
        const f111 = frames.find((f) => f.id === 111);
        assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), ['m1', 'm2', 'm3', 'm4', 'm5'], 'T2 AoE 5 目标全结算且主目标在前');
        assert.ok(ms.every((m) => m.hp < 100000), 'T2 AoE 每个目标都必须扣血');
      }
      // 伤害技能 primary 不在 targetList：仍按 r292 unshift(primary)
      {
        const p = player('pm46a-primary', 10);
        const m1 = monster('m1');
        const m2 = monster('m2');
        const { ctx, frames } = makeScene(p, [m1, m2]);
        resolveHandler(111)({ skillId: '20002001', targetId: 'm2', targetList: ['m1'] }, ctx, 1);
        const f111 = frames.find((f) => f.id === 111);
        assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), ['m2', 'm1'], '伤害技能 primary 仍须并入并排首位');
        assert.ok(m2.hp < 100000 && m1.hp < 100000, 'primary 与 targetList 目标均扣血');
      }
      // T0 needTarget=1（献祭）：属伤害技能，不走友方口径
      {
        const p = player('pm46a-sacrifice', 8);
        const m1 = monster('m1');
        const { ctx, frames } = makeScene(p, [m1]);
        resolveHandler(111)({ skillId: '80004001', targetId: 'm1', targetList: [p.id] }, ctx, 1);
        const f111 = frames.find((f) => f.id === 111);
        assert.ok((f111.body.actors ?? []).some((a) => a.id === 'm1'), 'T0 needTarget=1 献祭保持 r292：主目标怪仍结算');
        assert.ok(m1.hp < 100000, '献祭怪物应扣血（本批不改伤害技能）');
      }
    });
  });

  test('b46a :: 官服 s1/f1012 抓包断言 + 原始 C2S_111 回放（actors 只含自己/友方）', { skip: HAS_CAPS ? false : '缺少官方抓包' }, () => {
    const root = protobuf.loadSync(path.join(ROOT, 'proto/hot/gamepb.proto'));
    const msgmap = JSON.parse(readFileSync(path.join(ROOT, 'proto/hot/msgmap.json'), 'utf8'));
    const req111 = root.lookupType(msgmap.req['111']);
    const resp111 = root.lookupType(msgmap.resp['111']);
    const decodeFrames = (cap) => {
      const out = { c2s: [], s2c: [] };
      for (const line of readFileSync(cap, 'utf8').split('\n')) {
        if (!line) continue;
        let f; try { f = JSON.parse(line); } catch { continue; }
        const b = Buffer.from(f.hex, 'hex');
        if (f.dir === 'C2S' && b.length >= 8 && b.readUInt16LE(2) === 3 && b.readUInt16LE(4) === 111) {
          out.c2s.push(req111.toObject(req111.decode(b.subarray(8)), { longs: false, defaults: false }));
        } else if (f.dir === 'S2C' && b.length >= 14 && b.readUInt16LE(4) === 3 && b.readUInt16LE(6) === 111) {
          out.s2c.push(resp111.toObject(resp111.decode(b.subarray(14)), { longs: false, defaults: false }));
        }
      }
      return out;
    };
    const s1 = decodeFrames(S1_CAP);
    const f1012 = decodeFrames(F1012_CAP);
    const isMon = (id) => /^M\d/.test(String(id ?? ''));
    // 官服基线：s1 20007001 共 27 次，C2S targetId 是怪但 targetList 只有自己；S2C actors 只含自己
    const s1C2s = s1.c2s.filter((o) => o.skillId === '20007001');
    assert.equal(s1C2s.length, 27, 's1 官服 20007001 应为 27 次');
    assert.ok(s1C2s.every((o) => isMon(o.targetId) && Array.isArray(o.targetList) && o.targetList.length === 1 && !isMon(o.targetList[0])),
      's1 20007001 C2S targetId=怪、targetList=仅自己');
    const s1S2c = s1.s2c.filter((o) => o.skillId === '20007001');
    assert.ok(s1S2c.length >= 27, 's1 20007001 S2C 至少 27 帧');
    assert.ok(s1S2c.every((o) => (o.actors ?? []).length > 0 && o.actors.every((a) => !isMon(a.id)) && Number(o.attackType ?? 0) === 0),
      's1 20007001 官服 S2C actors 仅自己且 attackType=0');
    // f1012：20007001 自身增益 / 20005001 友方增益，actors 只含自己
    const fC2s = f1012.c2s.filter((o) => ['20007001', '20005001'].includes(o.skillId));
    assert.ok(fC2s.some((o) => o.skillId === '20007001' && isMon(o.targetId) && o.targetList.length === 1), 'f1012 20007001 C2S targetId=怪、targetList=自己');
    for (const sk of ['20007001', '20005001']) {
      const rows = f1012.s2c.filter((o) => o.skillId === sk);
      assert.ok(rows.length > 0, 'f1012 ' + sk + ' 官服 S2C 存在');
      assert.ok(rows.every((o) => (o.actors ?? []).length > 0 && o.actors.every((a) => !isMon(a.id)) && Number(o.attackType ?? 0) === 0),
        'f1012 ' + sk + ' 官服 S2C actors 仅自己/友方');
    }
    // 把我方 handler 跑一遍官服原始 C2S_111（s1 27 次 20007001 + f1012 20007001/20005001）
    const cases = [...s1C2s.map((o) => ['s1', o]), ...fC2s.map((o) => ['f1012', o])];
    let replayed = 0;
    for (const [tag, req] of cases) {
      const pid = String(req.targetList[0]);
      const mid = String(req.targetId);
      const p = player(pid, 10);
      // 官服 20005001 的 targetId 就是自己（非怪）；只有 targetId 是怪时才放入 monsters，
      // 否则同 id 会污染形状过滤（真实场景 targetId=自己时怪物表里没有这个 id）。
      const m = mid !== pid ? monster(mid) : null;
      const { ctx, frames } = makeScene(p, m ? [m] : []);
      resolveHandler(111)(req, ctx, 1);
      const f111 = frames.find((f) => f.id === 111);
      assert.ok(f111, tag + ' ' + req.skillId + ' 必须回 S2C_111');
      assert.ok((f111.body.actors ?? []).length > 0 && f111.body.actors.every((a) => !isMon(a.id)),
        tag + ' ' + req.skillId + ' 我方 actors 不得含怪（官服 targetList 权威）');
      assert.equal(f111.body.attackType, 0, tag + ' ' + req.skillId + ' attackType=0');
      if (m) {
        assert.equal(m.hp, 100000, tag + ' ' + req.skillId + ' 怪不得掉血');
        assert.equal(m.hateTargetId, undefined, tag + ' ' + req.skillId + ' 不得写入仇恨');
      }
      replayed++;
    }
    assert.equal(replayed, 27 + fC2s.length, '官方 C2S_111 回放条数');
  });
}
