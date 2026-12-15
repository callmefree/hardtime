// test/behavior/b46d3-companion-target.test.mjs —— Batch 46D3：怪物目标纳入伙伴、伙伴承伤与嘲讽。
//
// 官服证据（/workspace/.tmp/prison1215/frames.jsonl，/workspace/.tmp/batch46d3/*.json）：
//   · 怪物普攻 23001001 / Boss 24002014/24002016 的 S2C_111 actors 含伙伴 id（hurt 1~3，curHp 下降）；
//   · 伙伴 HP 变化经 S2C_11 key24+key25 同步；
//   · 伙伴 60012001 正义责难（desc1「强行攻击自己，持续5秒」）actors.hatredName=洛瑞安，
//     随后 4.0~6.4s 内该怪目标改为洛瑞安；全程无伙伴死亡/复活样本 ⇒ 1 血保底不死亡。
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
  test('b46d3 :: 怪物打伙伴（干净树跳过）', { skip: SKIP }, () => {});
} else {
  const companions = await import('../../server/src/modules/shared/fuben/companions.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const liveCtxs = new Set();
  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    liveCtxs,
    sceneOthers: (c) => [...liveCtxs].filter((q) => q !== c && q.player && c.player && q.player.mapId === c.player.mapId),
    pushBuff: () => {},
    onMonsterDead: () => {},
  });
  combatMod.registerCombatScene(deps);
  const defs = companions.companionDefsOf('f1012');
  const lrDef = defs.find((d) => d.id === 'Cp_f1012_1');
  const slDef = defs.find((d) => d.id === 'Cp_f1012_2');
  const monster = (id, x, y, hp = 10000, maxHp = hp) => ({ id, tId: 'Mb1003001', x, y, hp, maxHp, dead: false });
  const makeScene = (p, o = {}) => {
    liveCtxs.clear();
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
  const companionOf = (def, id, x, y, o = {}) => ({
    id, def, x, y, hp: o.hp ?? def.maxHp, maxHp: o.maxHp ?? def.maxHp,
    mp: o.mp ?? def.maxMp, maxMp: o.maxMp ?? def.maxMp, nextAttackAt: 0, nextMoveAt: 0,
    skillReadyAt: {}, nextSkillAt: 0,
  });
  const makePlayerAt = (id, o = {}) => makePlayer({ id, race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], mapId: 'f1012', ...o });

  test('b46d3 :: 伙伴防御取 S2C_16 attrs key2；1 血保底不死亡', () => {
    assert.equal(companions.companionDefenseOf(lrDef), 4074);
    assert.equal(companions.companionDefenseOf(slDef), 2770);
    assert.equal(companions.COMPANION_HP_FLOOR, 1);
    assert.deepEqual(companions.companionApplyHurt(100, 3), { hp: 97, hurt: 3 });
    assert.deepEqual(companions.companionApplyHurt(2, 50), { hp: 1, hurt: 1 }, '1 血保底，不进入死亡');
    assert.deepEqual(companions.companionApplyHurt(1, 50), { hp: 1, hurt: 0 });
  });

  test('b46d3 :: 60012001 正义责难：怪物仇恨目标改为伙伴、hatredName=伙伴名、持续 5s（表内 desc）', () => {
    const p = makePlayerAt('pm46d3-taunt');
    const cp = companionOf(lrDef, 'Cp_f1012_1-pm46d3-taunt', 10, 10, {});
    const m = monster('M46D3-T', 11, 10, 300, 300);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m] });
    const now = 100000;
    const r = combatMod.companionCastSkill(ctx, cp, '60012001', [m.id], m.id, now);
    assert.equal(r.ok, true);
    assert.equal(m.tauntTargetId, cp.id);
    assert.equal(m.tauntUntil, now + 5000);
    assert.equal(m.hp, 300, '嘲讽不得扣血');
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111.body.actors[0].attackResult, 0);
    assert.equal(f111.body.actors[0].hurt, 0);
    assert.equal(f111.body.actors[0].hatredName, '洛瑞安');
  });

  test('b46d3 :: 伙伴伤害技能写入怪物仇恨（hateTargetId=伙伴、hateUntil 续期）', () => {
    const p = makePlayerAt('pm46d3-hate');
    const cp = companionOf(lrDef, 'Cp_f1012_1-pm46d3-hate', 10, 10, {});
    const m = monster('M46D3-H', 11, 10, 10000, 10000);
    const { ctx, frames } = makeScene(p, { companions: [cp], monsters: [m] });
    const now = 50000;
    const r = combatMod.companionCastSkill(ctx, cp, '60001001', [m.id], m.id, now);
    assert.equal(r.ok, true);
    assert.ok(m.hp < 10000);
    assert.equal(m.hateTargetId, cp.id);
    assert.ok(m.hateUntil > now, 'hateUntil 应续期');
    const f111 = frames.find((f) => f.id === 111);
    assert.equal(f111.body.id, cp.id);
  });

  test('b46d3 :: 抓包基线：怪/Boss 命中伙伴 / 伙伴 S2C_11 / 嘲讽 hatredName', { skip: HAS_CAPTURE ? false : '缺少 /workspace/.tmp/prison1215/frames.jsonl' }, () => {
    const rows = readFileSync(CAPTURE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const LR = '1200279273529671680';
    const SL = '1200279267959635968';
    let monsterHits = 0; let bossHits = 0; let s11Comps = 0;
    let tauntHatred = 0; let tauntTargetComp = 0;
    const tauntTimes = [];
    for (const r of rows) {
      if (r.dir !== 'S2C' || !r.obj) continue;
      if (r.msgId === 111 && /^M/.test(String(r.obj.id || ''))) {
        const hasComp = (r.obj.actors || []).some((a) => a.id === LR || a.id === SL);
        if (hasComp) {
          if (String(r.obj.skillId) === '23001001') monsterHits++;
          else bossHits++;
        }
      }
      if (r.msgId === 11 && (r.obj.id === LR || r.obj.id === SL)) {
        if ((r.obj.attrs || []).some((a) => Number(a.key) === 24)) s11Comps++;
      }
      if (r.msgId === 111 && r.obj.id === LR && String(r.obj.skillId) === '60012001') {
        for (const a of r.obj.actors || []) if (a.hatredName === '洛瑞安') tauntHatred++;
        tauntTimes.push(r.ts);
      }
    }
    for (const ts of tauntTimes) {
      const hit = rows.find((r) => r.dir === 'S2C' && r.msgId === 111 && r.ts > ts && /^M/.test(String(r.obj?.id || ''))
        && (r.obj.actors || []).some((a) => (a.id === LR || a.id === SL) && a.attackResult === 1));
      if (hit) tauntTargetComp++;
    }
    assert.ok(monsterHits >= 10, '怪物普攻伙伴样本 >=10，实际 ' + monsterHits);
    assert.ok(bossHits >= 2, 'Boss 群攻命中伙伴样本 >=2，实际 ' + bossHits);
    assert.ok(s11Comps >= 50, '伙伴 S2C_11 key24 样本 >=50，实际 ' + s11Comps);
    assert.ok(tauntHatred >= 1, '嘲讽 actors.hatredName=洛瑞安');
    assert.ok(tauntTargetComp >= 1, '嘲讽后怪物改打伙伴');
  });
}
