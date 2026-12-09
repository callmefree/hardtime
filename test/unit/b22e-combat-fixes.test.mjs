import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CRIT_MUL, CRIT_RATE, CRIT_RATE_MONSTER } from '../../server/src/core/combat-consts.ts';
import { fullCombatAttrsOf, ryhjCritRate } from '../../server/src/modules/shared/combat/combatstat.ts';
import { YARDS_PER_CELL, bossSkillFor, skillTargets } from '../../server/src/core/monster-skill.ts';

test('b22e: combat constants align with 21D official evidence', () => {
  assert.equal(CRIT_RATE, Number(process.env.CRIT_RATE ?? 0));
  assert.equal(CRIT_RATE_MONSTER, Number(process.env.CRIT_RATE_MONSTER ?? 0));
  assert.equal(CRIT_MUL, 1.5);
  assert.equal(ryhjCritRate(), 0.02);
});

test('b22e: fullCombatAttrsOf reflects ryhj buffBaoJiRate on key 9 (net_baoJi)', () => {
  const p = { id: 'p-b22e', name: 'b22e', lv: 16, vocation: 2, race: 1, items: [] };
  const baseMap = new Map(fullCombatAttrsOf(p, 1000, 500, 1000, 500, 0, { atk: 0, mag: 0 }, 0).map((a) => [a.key, a.value]));
  assert.equal(baseMap.get(9), '0.0');
  const buffMap = new Map(fullCombatAttrsOf(p, 1000, 500, 1000, 500, 0, { atk: 0, mag: 0 }, ryhjCritRate()).map((a) => [a.key, a.value]));
  assert.equal(buffMap.get(9), '0.02');
});

test('b22e: SkillData 20007001 Parameter matches ryhjCritRate when config present', (t) => {
  const skillPath = new URL('../../server/data/config/SkillData.txt', import.meta.url);
  if (!fs.existsSync(skillPath)) {
    t.skip('server/data/config/SkillData.txt absent in CI');
    return;
  }
  const line = fs.readFileSync(skillPath, 'utf8').split('\n').find((l) => l.startsWith('20007001`'));
  assert.ok(line, 'SkillData 20007001 row present');
  assert.equal(ryhjCritRate(), 0.02);
});

test('b22e: combat_scene uses direct zhaoJia (no 0.45) and ryhj buffCrit', () => {
  const src = fs.readFileSync(new URL('../../server/src/modules/combat_scene/index.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('zhaoJia ?? 0) * 0.45'), 'removed 0.45 parry multiplier');
  assert.ok(src.includes("hasBuff(ctx, 'ryhj') ? ryhjCritRate() : 0"), 'uses ryhj buff crit rate');
  const idxSrc = fs.readFileSync(new URL('../../server/src/index.ts', import.meta.url), 'utf8');
  assert.ok(!idxSrc.includes('Math.random() < CRIT_RATE_MONSTER'), 'removed monster/boss skill crit');
  assert.ok(!idxSrc.includes('Math.random() < monCritRate'), 'removed monster normal attack crit');
});

test('b22e: simulated combat rates match 21D official CIs (crit 1.59%±0.28%, parry 9.48%±0.65%, dodge 1.92%±0.31%)', () => {
  const rng = Math.random;
  const shanBi = 0.02, zhaoJia = 0.10, critRate = ryhjCritRate();
  let dodge = 0, parry = 0, crit = 0, success = 0;
  const N = 200000;
  for (let i = 0; i < N; i++) {
    const mdice = rng();
    let res = 1;
    if (mdice < shanBi) { res = 3; dodge++; }
    else if (mdice < shanBi + zhaoJia) { res = 6; parry++; }
    if (res === 1 && rng() < critRate) { res = 2; crit++; }
    if (res === 1) success++;
  }
  const critPct = (crit / N) * 100;
  const parryPct = (parry / N) * 100;
  const dodgePct = (dodge / N) * 100;
  assert.ok(critPct >= 1.31 && critPct <= 1.87, `crit ${critPct.toFixed(2)}% in [1.31%, 1.87%]`);
  assert.ok(parryPct >= 8.83 && parryPct <= 10.13, `parry ${parryPct.toFixed(2)}% in [8.83%, 10.13%]`);
  assert.ok(dodgePct >= 1.61 && dodgePct <= 2.23, `dodge ${dodgePct.toFixed(2)}% in [1.61%, 2.23%]`);
  assert.equal(success + crit + parry + dodge, N);
});

test('b22e-2: Boss skill radius/distance yard-to-cell conversion (1 cell = 6 yards)', (t) => {
  assert.equal(YARDS_PER_CELL, 6);
  const skillPath = new URL('../../server/data/config/SkillData.txt', import.meta.url);
  if (!fs.existsSync(skillPath)) {
    t.skip('server/data/config/SkillData.txt absent in CI');
    return;
  }
  const sector = bossSkillFor('f1001', 'Bs2001001'); // 24001002: 20码扇形, distance=10码
  assert.ok(sector);
  assert.ok(Math.abs(sector.radius - 20 / 6) < 1e-9);
  assert.ok(Math.abs(sector.distance - 10 / 6) < 1e-9);
  const circle = bossSkillFor('f1001', 'Bs2001002'); // 24002002: 12码圆形, distance=25码
  assert.ok(circle);
  assert.equal(circle.radius, 2);
  assert.ok(Math.abs(circle.distance - 25 / 6) < 1e-9);
});

test('b22e-2: cast-end hit check (walk out -> safe, start outside -> safe, walk in -> hit, behind sector -> safe)', () => {
  const origin = { x: 10, y: 10 };
  const dirRad = 0; // +x
  const sectorR = 20 / YARDS_PER_CELL; // 3.333 格
  const circleR = 12 / YARDS_PER_CELL; // 2 格

  // 1) 起手在圈内 (12,10)，读条中走出圈 (15,10, 距离5 > 3.333) -> 读条结束不受伤
  assert.equal(skillTargets('sector', sectorR, 60, origin, dirRad, [{ id: 'p1', x: 12, y: 10 }]).length, 1);
  assert.equal(skillTargets('sector', sectorR, 60, origin, dirRad, [{ id: 'p1', x: 15, y: 10 }]).length, 0);

  // 2) 起手在圈外 (14,10, 距离4 > 2) -> 不受伤；读条中走进圈内 (11,10, 距离1 <= 2) -> 受伤
  assert.equal(skillTargets('circle', circleR, 60, origin, dirRad, [{ id: 'p1', x: 14, y: 10 }]).length, 0);
  assert.equal(skillTargets('circle', circleR, 60, origin, dirRad, [{ id: 'p1', x: 11, y: 10 }]).length, 1);

  // 3) 读条结束在圈内 (13,10, 距离3 <= 3.333) -> 受伤
  assert.equal(skillTargets('sector', sectorR, 60, origin, dirRad, [{ id: 'p1', x: 13, y: 10 }]).length, 1);

  // 4) 扇形背后 (8,10, 距离2 <= 3.333 但角度 180° > 60°) -> 不受伤
  assert.equal(skillTargets('sector', sectorR, 60, origin, dirRad, [{ id: 'p1', x: 8, y: 10 }]).length, 0);

  // 5) 源码守卫：index.ts 不再起手锁 hits 或强制命中 tc
  const idxSrc = fs.readFileSync(new URL('../../server/src/index.ts', import.meta.url), 'utf8');
  assert.ok(!idxSrc.includes('if (!hitCtxs.length) hitCtxs = [tc]'), 'removed forced hit on empty target list');
  assert.ok(!idxSrc.includes('cast.hits'), 'removed precomputed cast.hits');
});
