// test/behavior/b26l-skilldata-rules.test.mjs - Batch 26L TC-028/029
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b26l skip', { skip: 'need data' }, () => {});
} else {
  const sb = await import('../../server/src/core/skillbuff.ts');
  const combatMod = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { maxHpOf } = await import('../../server/src/core/progress.ts');
  const { computeTalentBonus } = await import('../../server/src/modules/skill_talent/talent.ts');
  const bonusMod = await import('../../server/src/core/bonus.ts');
  bonusMod.setTalentBonusHook((p) => computeTalentBonus(p));
  const skillText = readFileSync(new URL('../../server/data/config/SkillData.txt', import.meta.url), 'utf8');
  const skillIdx = sb.buildSkillIndex(skillText);
  const activeByCtx = new WeakMap();
  sb.setBuffBonusHook((ctx) => {
    const m = activeByCtx.get(ctx);
    if (!m || !ctx.player) return sb.ZERO_BUFF_BONUS;
    return sb.computeActiveBuffBonus(m.values(), computeTalentBonus(ctx.player), skillIdx);
  });
  const { deps } = makeDeps({
    world: makeWorld({ save: () => {} }),
    sceneOthers: () => [], scenePeersOf: () => [],
    pushBuff: (ctx, tId, wireMs, skillId = '', skillUUID = '') => {
      const m = activeByCtx.get(ctx) ?? new Map(); activeByCtx.set(ctx, m);
      m.set(tId, { tId, baseSkillId: skillId, skillUUID, until: wireMs > 0 ? Date.now() + wireMs : Number.MAX_SAFE_INTEGER });
      ctx.send(112, { id: ctx.player.id, buffs: [{ layer: 1, uuid: 'b-' + tId, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: ctx.player.id, skillUUID, skillEffectId: '' }] }, 0, 0);
    },
    hasBuff: (ctx, tId) => Boolean(activeByCtx.get(ctx)?.has(tId)),
    pushFullPlayerSnapshot: () => {},
  });
  combatMod.registerCombatScene(deps);
  const warrior = (o = {}) => makePlayer({ id: 'pm26l-w', race: 1, vocation: 1, talentIndex: 1, lv: 60, exp: 0, talents: {}, skills: [], ...o });
  const mon = (id, x, y) => ({ id, tId: 'Mb1003001', x, y, hp: 100000, maxHp: 100000, dead: false });
  const cast = (player, payload, monsters) => {
    const { ctx, frames } = makeCtx(player, { maxHp: maxHpOf(player), hp: 1000, mp: 500, maxMp: 1000, monsters });
    resolveHandler(111)(payload, ctx, 1);
    const f111 = frames.filter((f) => f.id === 111 && f.via === 'send' && f.body && Array.isArray(f.body.actors));
    return { ctx, frames, actors: f111.length ? f111[f111.length - 1].body.actors : [] };
  };

  test('TC-028 buildSkillIndex fields', () => {
    const r240 = skillIdx.byRealId.get('10024001');
    assert.equal(r240.mainAttrScope, 'T2');
    assert.equal(r240.scopeShape, 'sx');
    assert.equal(r240.scopeLenYards, 20);
    assert.equal(r240.scopeWidthYards, 0);
    assert.equal(r240.scopeSort, '2');
    assert.equal(r240.scopeSortDesc, false);
    assert.equal(r240.distanceYards, 10);
    const jx = skillIdx.byRealId.get('22011001');
    assert.equal(jx.scopeShape, 'jx'); assert.equal(jx.scopeLenYards, 100); assert.equal(jx.scopeWidthYards, 10);
    const yx = skillIdx.byRealId.get('10025001');
    assert.equal(yx.scopeShape, 'yx'); assert.equal(yx.scopeLenYards, 20);
    assert.equal(yx.controlSkill, true);
    assert.equal(yx.energyDamage, 5);
    assert.equal(yx.targetRule, 2);
    assert.equal(skillIdx.byRealId.get('60021001').delayHit, true);
    assert.equal(skillIdx.byRealId.get('50021001').intervalMs, 800);
    assert.equal(skillIdx.byRealId.get('40010000').breakSkill, true);
    assert.equal(skillIdx.byRealId.get('10000001').crossBlock, 0);
    assert.equal(skillIdx.byRealId.get('45002001').subSkillType, 1);
    assert.equal(skillIdx.byRealId.get('47002001').subSkillType, 2);
  });

  test('TC-028 parseScopePars scopeContains', () => {
    assert.equal(typeof sb.parseScopePars, 'function');
    assert.equal(typeof sb.scopeContains, 'function');
    const yx = sb.parseScopePars('0,1,4,5;yx;30;2;8');
    assert.equal(yx.shape, 'yx'); assert.equal(yx.lenYards, 30); assert.equal(yx.radiusCells, 5);
    const sx = sb.parseScopePars('0,1,4,5;sx;20;2;5');
    assert.equal(sx.shape, 'sx'); assert.equal(sx.lenYards, 20); assert.equal(sx.radiusCells, 20 / 6);
    const jx = sb.parseScopePars('0,1,4,5;jx;100,10;2;100');
    assert.equal(jx.shape, 'jx'); assert.equal(jx.lenYards, 100); assert.equal(jx.widthYards, 10); assert.equal(jx.halfWidthYards, 5);
    assert.equal(sb.scopeContains(yx, { x: 0, y: 0 }, { x: 3, y: 4 }, 2), true);
    assert.equal(sb.scopeContains(yx, { x: 0, y: 0 }, { x: 4, y: 4 }, 2), false);
    assert.equal(sb.scopeContains(sx, { x: 0, y: 0 }, { x: 3, y: 0 }, 2), true);
    assert.equal(sb.scopeContains(sx, { x: 0, y: 0 }, { x: -1, y: 0 }, 2), false);
    assert.equal(sb.scopeContains(sx, { x: 0, y: 0 }, { x: 0, y: 3 }, 2), false);
    assert.equal(sb.scopeContains(sx, { x: 0, y: 0 }, { x: 4, y: 0 }, 2), false);
    assert.equal(sb.scopeContains(jx, { x: 0, y: 0 }, { x: 10, y: 0 }, 2), true);
    assert.equal(sb.scopeContains(jx, { x: 0, y: 0 }, { x: 10, y: 2 }, 2), false);
    assert.equal(sb.scopeContains(jx, { x: 0, y: 0 }, { x: -1, y: 0 }, 2), false);
  });

  test('TC-028 111 sx filter 10024001', () => {
    const monsters = new Map([['FRONT', mon('FRONT', 51, 29)], ['BACK', mon('BACK', 47, 29)], ['SIDE', mon('SIDE', 50, 32)], ['FAR', mon('FAR', 56, 29)]]);
    const r = cast(warrior(), { skillId: '10024001', targetId: 'FRONT', targetList: ['FRONT', 'BACK', 'SIDE', 'FAR'], dir: 2, releaseX: 3030, releaseY: 1770 }, monsters);
    assert.deepEqual(r.actors.map((a) => a.id), ['FRONT']);
    assert.equal(monsters.get('BACK').hp, 100000);
    assert.equal(monsters.get('SIDE').hp, 100000);
    assert.equal(monsters.get('FAR').hp, 100000);
  });

  test('TC-028 111 yx filter 10025001', () => {
    const monsters = new Map([['NEAR', mon('NEAR', 51, 29)], ['IN', mon('IN', 53, 29)], ['OUT', mon('OUT', 54, 29)]]);
    const r = cast(warrior(), { skillId: '10025001', targetId: 'NEAR', targetList: ['NEAR', 'IN', 'OUT'], dir: 2, releaseX: 3030, releaseY: 1770 }, monsters);
    assert.deepEqual(r.actors.map((a) => a.id).sort(), ['IN', 'NEAR']);
    assert.equal(monsters.get('OUT').hp, 100000);
  });

  test('TC-028 111 normal attack distance 10000001', () => {
    const monsters = new Map([['CLOSE', mon('CLOSE', 51, 29)], ['FARATK', mon('FARATK', 60, 29)]]);
    const r = cast(warrior(), { skillId: '10000001', targetId: 'CLOSE', targetList: ['CLOSE', 'FARATK'], dir: 2, selfX: 3030, selfY: 1770 }, monsters);
    assert.deepEqual(r.actors.map((a) => a.id), ['CLOSE']);
    assert.equal(monsters.get('FARATK').hp, 100000);
  });

  test('TC-028 111 T1 still hits 60015001', () => {
    const monsters = new Map([['m1', mon('m1', 51, 29)]]);
    const r = cast(warrior(), { skillId: '60015001', targetId: 'm1', targetList: ['m1'], dir: 2, selfX: 3030, selfY: 1770 }, monsters);
    assert.deepEqual(r.actors.map((a) => a.id), ['m1']);
    assert.ok(monsters.get('m1').hp < 100000);
  });

  test('TC-028 TrapData shapes', () => {
    const trapText = readFileSync(new URL('../../server/data/config/TrapData.txt', import.meta.url), 'utf8');
    const sep = String.fromCharCode(96);
    const lines = trapText.split('\n'); const hdr = lines[0].split(sep);
    const iPars = hdr.indexOf('mainAttrScopePars');
    let sxPars = ''; let txyPars = '';
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].split(sep);
      if (String(c[iPars] ?? '').includes(';sx;') && !sxPars) sxPars = String(c[iPars]);
      if (String(c[iPars] ?? '').includes(';txy;')) txyPars = String(c[iPars]);
    }
    assert.ok(sxPars);
    const sx = sb.parseScopePars(sxPars);
    assert.equal(sx.shape, 'sx');
    assert.equal(sx.radiusCells, sx.lenYards / 6);
    assert.equal(sb.parseScopePars(txyPars).shape, 'txy');
  });

  test('TC-029 wiring grep', () => {
    const src = readFileSync(new URL('../../server/src/modules/combat_scene/index.ts', import.meta.url), 'utf8');
    assert.ok(src.includes('scopeContains'));
    assert.ok(src.includes('distanceYards'));
  });
}
