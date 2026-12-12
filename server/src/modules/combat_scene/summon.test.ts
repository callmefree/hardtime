import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  spawnSummon,
  summonStep,
  summonTemplateOf,
  SUMMON_HP_PER_STAMINA,
  SUMMON_LEASH_DIST,
  SUMMON_WARP_DIST,
  type SummonSpec,
  type SummonState,
} from './summon.ts';
import { mitigate } from '../shared/combat/combatstat.ts';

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
    // 29B 步频：一次 tick 多步归队（不再钉死 1 格），断言「只归队不打怪、朝主人多步靠近」语义不变。
    assert.ok(acts.length >= 1);
    assert.ok(acts.every((a) => a.kind === 'move'));
    assert.ok(s.x > 11, '应朝主人 +x 多步靠近，终点 x=' + s.x);
    assert.ok(!acts.some((a) => a.kind === 'attack'));
  });

  it('ranged imp also abandons target and follows owner when beyond SUMMON_LEASH_DIST', () => {
    const s = makeState('sm-3', IMP_SPEC, 11, 10);
    const monster = { id: 'M2', x: 12, y: 10, hp: 500, dead: false };
    const acts = summonStep([s], { x: 11 + SUMMON_LEASH_DIST + 1, y: 10 }, [monster], 1200);
    assert.ok(acts.length >= 1);
    assert.ok(acts.every((a) => a.kind === 'move'));
    assert.ok(!acts.some((a) => a.kind === 'attack'));
  });

  it('attacks monster within range when within SUMMON_LEASH_DIST', () => {
    const s = makeState('sm-4', MELEE_SPEC, 11, 10);
    const monster = { id: 'M3', x: 12, y: 10, hp: 500, dead: false };
    const acts = summonStep([s], { x: 10, y: 10 }, [monster], 1200);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'attack');
  });
});

describe('summon survival: defense, owner inheritance, and hpReply regen', () => {
  it('reads wuShiDefenseVal and hpReplyVal from ZhaoHuanWuData for ss_emws59', () => {
    const tpl = summonTemplateOf('ss_emws59');
    assert.ok(tpl);
    assert.equal(tpl.hp, 4860);
    assert.equal(tpl.defense, 2950);
    assert.equal(tpl.hpReply, 500);
  });

  it('inherits 100% stamina, 80% defense, 30% maxHp, 100% magicStren from owner', () => {
    const st = spawnSummon('p1', MELEE_SPEC, 59, 10, 10, 1000, {
      maxHp: 10000,
      defense: 1000,
      stamina: 200,
      magicStren: 300,
    });
    assert.ok(st);
    assert.equal(st.maxHp, 4860 + 3000 + 200 * SUMMON_HP_PER_STAMINA);
    assert.equal(st.hp, st.maxHp);
    assert.equal(st.defense, 2950 + 800);
    assert.equal(st.minAtk, 330 + 300);
    assert.equal(st.maxAtk, 496 + 300);
    assert.equal(st.hpReply, 500);
  });

  it('regenerates hpReply every 1000ms without exceeding maxHp', () => {
    const st = spawnSummon('p1', MELEE_SPEC, 59, 10, 10, 1000);
    assert.ok(st);
    st.hp = st.maxHp - 700;
    const acts1 = summonStep([st], { x: 10, y: 10 }, [], 2000);
    assert.ok(acts1.some((a) => a.kind === 'regen' && a.heal === 500 && a.hp === st.maxHp - 200));
    const acts2 = summonStep([st], { x: 10, y: 10 }, [], 3000);
    assert.ok(acts2.some((a) => a.kind === 'regen' && a.heal === 200 && a.hp === st.maxHp));
  });

  it('survives 60s+ under 700 raw monster hits every 2s with mitigation and regen', () => {
    const st = spawnSummon('p1', MELEE_SPEC, 59, 10, 10, 0, {
      maxHp: 10000,
      defense: 1000,
      stamina: 200,
      magicStren: 300,
    });
    assert.ok(st);
    for (let t = 1000; t <= 60000; t += 1000) {
      if (t % 2000 === 0) {
        const hit = Math.max(1, mitigate(700, st.defense));
        st.hp = Math.max(0, st.hp - hit);
      }
      summonStep([st], { x: 10, y: 10 }, [], t);
    }
    assert.ok(st.hp > st.maxHp * 0.9, 'expected summon to stay near full HP, got ' + st.hp);
  });
});
