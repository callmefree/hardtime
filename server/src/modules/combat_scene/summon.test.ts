import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  summonStep,
  SUMMON_LEASH_DIST,
  SUMMON_WARP_DIST,
  type SummonSpec,
  type SummonState,
} from './summon.ts';

const MELEE_SPEC: SummonSpec = {
  skillId: '100007001',
  model: 'ss_emws',
  durationMs: 30000,
  attackSkill: '100007001',
};

const IMP_SPEC: SummonSpec = {
  skillId: '100006001',
  model: 'ss_xg',
  durationMs: 30000,
  attackSkill: '100006001',
  ranged: true,
};

function makeState(id: string, spec: SummonSpec, x: number, y: number): SummonState {
  return {
    spec,
    tId: spec.model + '39',
    id,
    ownerId: 'p1',
    name: id,
    resId: spec.model,
    lv: 39,
    scale: 1,
    x,
    y,
    hp: 2500,
    maxHp: 2500,
    minAtk: 200,
    maxAtk: 300,
    defense: 10,
    intervalMs: 2000,
    moveSpeed: 1,
    expiresAt: 0,
    nextAttackAt: 0,
    nextMoveAt: 0,
  };
}

describe('summonStep follow / leash / warp', () => {
  it('warps summon back when owner moves beyond SUMMON_WARP_DIST (7)', () => {
    const s = makeState('sm-1', MELEE_SPEC, 11, 10);
    const acts = summonStep([s], { x: 11 + SUMMON_WARP_DIST + 2, y: 10 }, [], 1100);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'warp');
    assert.ok(Math.hypot(s.x - (11 + SUMMON_WARP_DIST + 2), s.y - 10) <= 2);
  });

  it('abandons nearby monster and moves toward owner when beyond SUMMON_LEASH_DIST (5)', () => {
    const s = makeState('sm-2', MELEE_SPEC, 11, 10);
    const monsterNearSummon = { id: 'M1', x: 11, y: 11, hp: 500, dead: false };
    const acts = summonStep([s], { x: 17, y: 10, lastTargetId: 'M1' }, [monsterNearSummon], 1200);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'move');
    assert.equal(s.x, 12);
  });

  it('ranged imp also abandons target and follows owner when beyond SUMMON_LEASH_DIST', () => {
    const s = makeState('sm-3', IMP_SPEC, 11, 10);
    const monster = { id: 'M2', x: 12, y: 10, hp: 500, dead: false };
    const acts = summonStep([s], { x: 11 + SUMMON_LEASH_DIST + 1, y: 10 }, [monster], 1200);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'move');
  });

  it('attacks monster within range when within SUMMON_LEASH_DIST', () => {
    const s = makeState('sm-4', MELEE_SPEC, 11, 10);
    const monster = { id: 'M3', x: 12, y: 10, hp: 500, dead: false };
    const acts = summonStep([s], { x: 10, y: 10 }, [monster], 1200);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'attack');
  });
});
