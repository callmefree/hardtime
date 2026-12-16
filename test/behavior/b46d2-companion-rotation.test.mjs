// test/behavior/b46d2-companion-rotation.test.mjs —— Batch 46D2：f1012 伙伴技能轮转（skillQuick 顺序/CD/扣蓝/46C 通道）。
//
// 官服证据（/workspace/.tmp/prison1215/frames.jsonl + /workspace/.tmp/batch46d2/evidence.json）：
//   · 技能顺序 = S2C_16 skillQuick；每次施法扣 SkillData.expend 的蓝（洛瑞安 60005001=300 / 60004001=100 等）；
//   · 60005001 神光术只结算友方 actor（attackResult=1，attackType=0）；60004001 圣焰 AoE 打怪；
//   · 20005001 魔威增幅 actors = 玩家+两名伙伴（attackResult=0），S2C_112 releaserId=塞勒纳斯；
//   · 增益按 duration 到期再放（约 120s）；20016001 寒冰箭 cd=0 但实测起始间隔 2.81~2.83s。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = !HAS_DATA ? '需要 server/data/config/*.txt' : false;
const CAPTURE = '/workspace/.tmp/prison1215/frames.jsonl';
const HAS_CAPTURE = existsSync(CAPTURE);

if (!HAS_DATA) {
  test('b46d2 :: 伙伴技能轮转（干净树跳过）', { skip: SKIP }, () => {});
} else {
  const companions = await import('../../server/src/modules/shared/fuben/companions.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const liveCtxs = new Set();
  const buffCalls = [];
  const deadCalls = [];
  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    liveCtxs,
    sceneOthers: (c) => [...liveCtxs].filter((q) => q !== c && q.player && c.player && q.player.mapId === c.player.mapId),
    pushBuff: (ctx, tId, wireMs, skillId = '', skillUUID = '', timerMs = wireMs, releaserId) => {
      const pid = ctx.player.id;
      const rel = releaserId || pid;
      buffCalls.push({ target: pid, tId, skillId, skillUUID, releaserId: rel, wireMs });
      ctx.send(112, { id: pid, buffs: [{ layer: 1, uuid: 'b-' + tId + '-' + pid, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: rel, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    onMonsterDead: (ctx, id) => { deadCalls.push({ id, player: ctx.player?.id }); },
  });
  combatMod.registerCombatScene(deps);

  const monster = (id, x, y, hp = 10000, maxHp = hp) => ({ id, tId: 'Mb1003001', x, y, hp, maxHp, dead: false });
  const makeScene = (p, o = {}) => {
    liveCtxs.clear();
    buffCalls.length = 0;
    deadCalls.length = 0;
    const { ctx, frames } = makeCtx(p, {
      hp: o.hp ?? 1500, maxHp: o.maxHp ?? 2000, mp: 1000, maxMp: 1000,
      px: o.px ?? 10, py: o.py ?? 10,
      monsters: new Map((o.monsters ?? []).map((m) => [m.id, m])),
      companions: o.companions,
    });
    ctx.player.mapId = p.mapId ?? 'f1012';
    liveCtxs.add(ctx);
    return { ctx, frames };
  };
  const defs = companions.companionDefsOf('f1012');
  const lrDef = defs.find((d) => d.id === 'Cp_f1012_1');
  const slDef = defs.find((d) => d.id === 'Cp_f1012_2');
  const companionOf = (def, id, x, y, o = {}) => ({
    id, def, x, y, hp: o.hp ?? def.maxHp, maxHp: o.maxHp ?? def.maxHp,
    mp: o.mp ?? def.maxMp, maxMp: o.maxMp ?? def.maxMp, nextAttackAt: 0, nextMoveAt: 0,
    skillReadyAt: {}, nextSkillAt: 0,
  });
  const makePlayerAt = (id, o = {}) => makePlayer({ id, race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], mapId: 'f1012', ...o });

  test('b46d2 :: 技能元数据按 skillQuick 顺序 + 表内蓝耗/CD/读条（20016 cd=0→官服观测 2800）', () => {
    const lr = companions.companionSkillMetasOf(lrDef);
    const sl = companions.companionSkillMetasOf(slDef);
    // batch48：按官服 f1012 400s 运行时录制收敛 —— 伙伴从未施放 60002/60017，且 60000 普通攻击在栏内。
    assert.deepEqual(lr.map((m) => m.realId), ['60003001', '60004001', '60005001', '60008001', '60009001', '60011001', '60012001', '60001001', '60000001']);
    assert.deepEqual(sl.map((m) => m.realId), ['20007001', '20005001', '20004001', '20022001', '20018001', '20016001']);
    const heal = lr.find((m) => m.realId === '60005001');
    assert.equal(heal.mpCost, 300);
    assert.equal(heal.cdMs, 5000);
    assert.equal(heal.isHeal, true);
    assert.equal(heal.distanceYards, 60);
    const sh = lr.find((m) => m.realId === '60011001');
    assert.equal(sh.requireLowHpPct, 20);
    const blizzard = sl.find((m) => m.realId === '20022001');
    assert.equal(blizzard.mpCost, 200);
    assert.equal(blizzard.aoeRadiusCells, 2.5);
    assert.equal(blizzard.maxTargets, 8);
    const ice = sl.find((m) => m.realId === '20016001');
    assert.equal(ice.cdMs, 0);
    assert.equal(ice.castingTimeMs, 2000);
    // batch50：官服 f1012 同战斗段 20016 最小间隔 2.79~2.82s（6.42 是 20004 的中位数被误抄）。
    assert.equal(companions.companionSkillCooldownMs(ice), 2800, '寒冰箭表 cd=0 + 2s 读条，官服同战斗段间隔 2.8s');
    assert.equal(companions.companionSkillCooldownMs(blizzard), 9000, '暴风雪表 cd=9s，官服同战斗段间隔 9.21~10.25s（不叠加 6s 引导）');
    const strike = lr.find((m) => m.realId === '60001001');
    assert.equal(companions.companionSkillCooldownMs(strike), 4800, '神圣打击官服中位 4.82s');
    const buff = sl.find((m) => m.realId === '20005001');
    assert.equal(companions.companionSkillCooldownMs(buff), 120000, '增益按 duration 到期再放');
    const aura = lr.find((m) => m.realId === '60009001');
    assert.equal(companions.companionSkillCooldownMs(aura), Number.POSITIVE_INFINITY, '永久光环只放一次');
  });

  test('b46d2 :: 60005001 神光术：只治疗友方、扣 300 蓝、不伤当前怪、111 后补 11', () => {
    const p = makePlayerAt('pm46d2-heal');
    const cp = companionOf(lrDef, 'Cp_f1012_1-pm46d2-heal', 10, 11, { hp: 500 });
    const m = monster('M46D2', 11, 11);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m], hp: 1500 });
    const r = combatMod.companionCastSkill(ctx, cp, '60005001', [cp.id], cp.id, 1000);
    assert.equal(r.ok, true);
    const heal = Math.round(companions.companionHealBaseOf(lrDef, 'attack') * 0.10) + 20;
    assert.equal(cp.mp, 700, '扣蓝 300');
    assert.equal(cp.hp, 500 + heal, '真实回血（10% 攻击强度 + 20）');
    assert.equal(m.hp, m.maxHp, '友方治疗不得伤当前怪');
    const mp11i = frames.findIndex((f) => f.id === 11 && (f.body.attrs ?? []).some((a) => a.key === 25 && a.value === '700'));
    const i111 = frames.findIndex((f) => f.id === 111);
    assert.ok(mp11i >= 0 && mp11i < i111, '扣蓝 S2C_11 在 111 之前');
    const f111 = frames[i111];
    assert.equal(f111.body.id, cp.id);
    assert.equal(f111.body.skillId, '60005001');
    assert.equal(f111.body.attackType, 0);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [cp.id], 'actors 只含被治疗伙伴，不含怪');
    assert.equal(f111.body.actors[0].attackResult, 1);
    assert.equal(f111.body.actors[0].curHp, 500 + heal);
    const hp11 = frames.find((f) => f.id === 11 && (f.body.attrs ?? []).some((a) => a.key === 24));
    assert.ok(hp11, '回血后补 S2C_11 key24');
    assert.ok(frames.indexOf(hp11) > i111, '回血 11 在 111 之后');
    assert.deepEqual((hp11.body.attrs ?? []).map((a) => [a.key, a.value]), [[24, String(500 + heal)], [25, '700']]);
  });

  test('b46d2 :: 60004001 圣焰 AoE：对范围怪扣血、扣 100 蓝、只结算传入目标', () => {
    const p = makePlayerAt('pm46d2-aoe');
    const cp = companionOf(lrDef, 'Cp_f1012_1-pm46d2-aoe', 10, 10, {});
    const m1 = monster('M46D2-A', 11, 10, 10000, 10000);
    const m2 = monster('M46D2-B', 10, 12, 500, 500);
    const m3 = monster('M46D2-C', 30, 30, 500, 500);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m1, m2, m3] });
    const r = combatMod.companionCastSkill(ctx, cp, '60004001', [m1.id, m2.id], m1.id, 1000);
    assert.equal(r.ok, true);
    assert.equal(cp.mp, 900, '扣蓝 100');
    assert.ok(m1.hp < 10000 && m1.hp > 0, 'm1 被扣血');
    assert.equal(m1.dead, false);
    assert.equal(m3.hp, 500, 'AoE 只结算传入的目标');
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111.body.attackType, 1);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [m1.id, m2.id]);
    assert.ok((f111.body.actors ?? []).every((a) => a.attackResult === 1 && a.hurt > 0));
    assert.equal(f111.body.actors[0].death, 0);
    assert.ok(frames.some((f) => f.id === 31), '圣焰陷阱 S2C_31 复用既有通道');
  });

  test('batch50 :: 20022001 暴风雪按官服模板 trap2002201 下发 S2C_31（lefttime 6000）', () => {
    const p = makePlayerAt('pmb50-blizzard');
    const cp = companionOf(slDef, 'Cp_f1012_2-pmb50-blizzard', 10, 11, {});
    const m = monster('Mb50', 11, 11, 10000, 10000);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m] });
    const r = combatMod.companionCastSkill(ctx, cp, '20022001', [m.id], m.id, 1000);
    assert.equal(r.ok, true);
    const f31 = frames.find((f) => f.id === 31);
    assert.ok(f31, '暴风雪必须下发 S2C_31（官服 7/7 次带 trap2002201）');
    const row = f31.body.trapList[0];
    assert.equal(row.templateId, 'trap2002201', 'TrapData 只有 trap2002200..2210，直接拼 trap20022001 会被客户端静默丢弃');
    assert.equal(row.skillid, '20022001');
    assert.equal(row.lefttime, '6000', '官服 S2C_31 实测 lefttime=6000（desc1 6 秒 6 波）');
    assert.equal(row.ownerId, cp.id);
  });

  test('b46d2 :: 60012001 正义责难（嘲讽）无伤害 actor，怪物 HP 不变', () => {
    const p = makePlayerAt('pm46d2-taunt');
    const cp = companionOf(lrDef, 'Cp_f1012_1-pm46d2-taunt', 10, 10, {});
    const m = monster('M46D2-T', 11, 10, 300, 300);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m] });
    const r = combatMod.companionCastSkill(ctx, cp, '60012001', [m.id], m.id, 1000);
    assert.equal(r.ok, true);
    assert.equal(m.hp, 300, '嘲讽不得扣血');
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111.body.actors[0].attackResult, 0);
    assert.equal(f111.body.actors[0].hurt, 0);
  });

  test('b46d2 :: 20005001 魔威增幅：伙伴给玩家+伙伴推 S2C_112，releaserId=伙伴 id，不伤怪', () => {
    const p = makePlayerAt('pm46d2-buff', { vocation: 2 });
    const cp = companionOf(slDef, 'Cp_f1012_2-pm46d2-buff', 10, 11, {});
    const m = monster('M46D2-B2', 11, 11);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m] });
    const r = combatMod.companionCastSkill(ctx, cp, '20005001', [p.id, cp.id], cp.id, 1000);
    assert.equal(r.ok, true);
    assert.equal(cp.mp, 950, '扣蓝 50');
    assert.equal(m.hp, m.maxHp, '友方增益不得伤当前怪');
    const self112 = frames.find((f) => f.id === 112 && f.body.id === p.id);
    const cp112 = frames.find((f) => f.id === 112 && f.body.id === cp.id);
    assert.ok(self112 && cp112, '玩家与伙伴都收到 112');
    for (const b of [self112.body.buffs[0], cp112.body.buffs[0]]) {
      assert.equal(b.tId, 'aszh');
      assert.equal(b.skillId, '20005');
      assert.equal(b.skillUUID, '20005001');
      assert.equal(b.releaserId, cp.id, 'releaserId=伙伴 id');
      assert.equal(b.letfTime, '120100');
    }
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111.body.attackType, 0);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [p.id, cp.id]);
    assert.ok((f111.body.actors ?? []).every((a) => a.attackResult === 0), '友方 buff actor.attackResult=0');
  });

  test('b46d2 :: 60009001 坚定光环：actors 只含自己，112 按表内半径扩到玩家+两名伙伴', () => {
    const p = makePlayerAt('pm46d2-aura');
    const lr = companionOf(lrDef, 'Cp_f1012_1-pm46d2-aura', 10, 11, {});
    const sl = companionOf(slDef, 'Cp_f1012_2-pm46d2-aura', 11, 11, {});
    const { ctx, frames } = makeScene(p, { companions: [lr, sl] });
    const r = combatMod.companionCastSkill(ctx, lr, '60009001', [lr.id], lr.id, 1000);
    assert.equal(r.ok, true);
    const f111 = frames.find((f) => f.id === 111);
    assert.deepEqual((f111.body.actors ?? []).map((a) => a.id), [lr.id], 'T0 actor 仍只含自己（f1012 60009001）');
    for (const id of [p.id, lr.id, sl.id]) {
      const b112 = frames.find((f) => f.id === 112 && f.body.id === id)?.body?.buffs?.[0];
      assert.ok(b112, '范围内友方 ' + id + ' 收到 112');
      assert.equal(b112.tId, 'jdghxg');
      assert.equal(b112.releaserId, lr.id, 'releaserId=施法伙伴');
      assert.equal(b112.letfTime, '-1');
    }
  });

  test('b46d2 :: 抓包基线存在时核对伙伴技能均来自 skillList/quick 且扣蓝=表内 expend', { skip: HAS_CAPTURE ? false : '缺少 /workspace/.tmp/prison1215/frames.jsonl' }, () => {
    const rows = readFileSync(CAPTURE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const comps = { '1200279273529671680': '洛瑞安', '1200279267959635968': '塞勒纳斯' };
    const allSkillIds = new Set();
    for (const d of [lrDef, slDef]) for (const s of companions.companionSkillListOf(d)) allSkillIds.add(s.id + '001');
    allSkillIds.add('60000001');
    const casts = rows.filter((r) => r.msgId === 111 && comps[r.obj?.id] && r.obj?.skillId);
    assert.ok(casts.length >= 273, 'f1012 伙伴 S2C_111 样本 >=273');
    for (const c of casts) assert.ok(allSkillIds.has(c.obj.skillId), '技能必须来自 S2C_16 skillList: ' + c.obj.skillId);
    const metaByReal = new Map([...companions.companionSkillMetasOf(lrDef), ...companions.companionSkillMetasOf(slDef)].map((m) => [m.realId, m]));
    let checked = 0;
    for (const who of Object.keys(comps)) {
      let lastMp = 1000;
      for (const r of rows) {
        if (r.msgId !== 11 || String(r.obj?.id) !== who) continue;
        for (const a of r.obj.attrs ?? []) {
          if (a.key !== 25) continue;
          const v = Number(a.value);
          if (Number.isFinite(v) && v < lastMp) {
            const drop = lastMp - v;
            const near = casts.find((c) => String(c.obj.id) === who && Math.abs(c.ts - r.ts) < 120 && metaByReal.has(c.obj.skillId));
            if (near && metaByReal.get(near.obj.skillId).mpCost > 0) {
              assert.equal(drop, metaByReal.get(near.obj.skillId).mpCost, '官服扣蓝=SkillData.expend: ' + near.obj.skillId);
              checked += 1;
            }
          }
          if (Number.isFinite(v)) lastMp = v;
        }
      }
    }
    assert.ok(checked >= 20, '已核对扣蓝样本数 >=20，实际 ' + checked);
  });
}
