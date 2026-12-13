// r5xx Batch 32：f1001「狱火裂隙」官服实测固定点位落地（batch31 §2.2 逐只抄录）。
//
// 钉死：① 26 只点位与怪种分布逐字等于 batch31 §2.2（坐标不许自调）
//       ② tier=official-points（不再吃 fmj1001 monsterCount=30 均分；dungeonMobCount=26）
//       ③ f1012 pack 不变（path 29 / basis 27）④ 宝箱点不得当怪刷。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenConfig.txt'));

const EXPECTED_F1001 = [
  ['Fb2001005', 98, 34], ['Fb2001005', 100, 33], ['Fb2001005', 100, 35],
  ['Fb2001009', 84, 24], ['Fb2001009', 86, 25], ['Fb2001009', 88, 27], ['Fb2001009', 84, 22],
  ['Fb2001006', 86, 50],
  ['Fb2001006', 78, 43], ['Fb2001008', 74, 32], ['Fb2001008', 76, 31], ['Fb2001006', 74, 49],
  ['Fb2001009', 60, 28], ['Fb2001009', 59, 17], ['Fb2001007', 67, 36], ['Fb2001007', 69, 35],
  ['Fb2001009', 44, 27], ['Fb2001009', 45, 18],
  ['Fb2001010', 26, 23], ['Fb2001010', 24, 23], ['Fb2001010', 19, 23],
  ['Fb2001010', 19, 34], ['Fb2001010', 20, 37], ['Fb2001010', 24, 38],
  ['Fb2001011', 24, 40], ['Fb2001011', 22, 41],
];
const EXPECTED_DIST = { Fb2001005: 3, Fb2001006: 3, Fb2001007: 2, Fb2001008: 2, Fb2001009: 8, Fb2001010: 6, Fb2001011: 2 };
const BOSS_POINTS = [[79, 48], [88, 25], [52, 23], [26, 44]];
const CHEST_POINTS = [[82, 47], [88, 25], [54, 19], [32, 46]];

if (!HAS_DATA) {
  test('b32a :: SKIP 无 server/data/config（CI 干净 checkout）', { skip: true }, () => {});
} else {
  const { dungeonMobPlan, dungeonMobCount, dungeonMobRoster, OFFICIAL_SPAWN_POINTS } = await import('../../server/src/core/dungeon-mobs.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { dungeonBossPoints } = await import('../../server/src/core/dungeon-spawn.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');
  const { getMap } = await import('../../server/src/core/maps.ts');

  const planOf = (mapId) => {
    const anchors = dungeonBossPoints(mapId, bossListOf(mapId), OFFICIAL_POINTS[mapId]);
    const d = getMap(mapId);
    return { anchors, def: d, plan: dungeonMobPlan(mapId, anchors, { x: Number(d.x), y: Number(d.y) }) };
  };

  test('b32a :: f1001 26 只小怪点位与怪种分布逐字等于 batch31 §2.2', () => {
    assert.deepEqual(OFFICIAL_SPAWN_POINTS.f1001.map((q) => [q.tId, q.x, q.y]), EXPECTED_F1001, 'OFFICIAL_SPAWN_POINTS.f1001 必须逐只等于 §2.2（坐标不许自调）');
    const { plan } = planOf('f1001');
    assert.equal(plan.points.length, 26, 'f1001 小怪总数 = 26');
    assert.equal(plan.pathPoints.length, 26, 'f1001 全表走 pathPoints（固定点位口径），不得再混 Boss 环均分');
    assert.deepEqual(plan.points.map((p) => [p.tId, p.x, p.y]), EXPECTED_F1001, '落地结果必须与点位表逐只一致');
    const dist = {};
    for (const p of plan.points) dist[p.tId] = (dist[p.tId] ?? 0) + 1;
    assert.deepEqual(dist, EXPECTED_DIST, '怪种分布 5x3,6x3,7x2,8x2,9x8,10x6,11x2');
    assert.equal(new Set(plan.points.map((p) => p.x + ',' + p.y)).size, 26, '26 只禁止同格');
    for (const p of plan.points) assert.equal(p.respawnSec, 0, '副本小怪一次性，不复刷');
  });

  test('b32a :: f1001 不走 basis 均分：tier=official-points，total=26，count=26', () => {
    const { plan } = planOf('f1001');
    assert.equal(plan.basis.tier, 'official-points');
    assert.equal(plan.basis.total, 26, '不再吃 fmj1001 monsterCount=30 的均分口径');
    assert.match(plan.basis.source, /batch31/, '依据出处必须可核对');
    assert.equal(dungeonMobCount('f1001', 7), 26, 'dungeonMobCount(f1001) = 点位表只数');
    assert.equal(dungeonMobRoster('f1001').length, 7, '怪组仍 7 种');
    assert.deepEqual(plan.basis.perBoss, [2, 4, 0, 3], 'perBoss 按真实 <=7 格统计，Boss3=0 是官服真值，不得补数');
  });

  test('b32a :: f1001 点位不压 Boss、不贴入口、宝箱点不被当怪刷', () => {
    const { anchors, def, plan } = planOf('f1001');
    assert.deepEqual(anchors.map((a) => [a.x, a.y]), BOSS_POINTS, 'Boss 官方点与 batch31 参照一致');
    for (const cx of CHEST_POINTS) {
      assert.ok(!plan.points.some((p) => p.x === cx[0] && p.y === cx[1]), '宝箱点 ' + cx.join(',') + ' 不得当怪刷');
    }
    for (const p of plan.points) {
      for (const b of BOSS_POINTS) assert.ok(p.x !== b[0] || p.y !== b[1], '小怪不得压 Boss 格');
      assert.ok(Math.hypot(p.x - Number(def.x), p.y - Number(def.y)) >= 4, '不得贴入口');
    }
  });

  test('b32a :: f1012 pack 与其余副本不受影响（pack 29 只、basis 27、f1002 仍均分）', () => {
    const { plan } = planOf('f1012');
    assert.equal(plan.pathPoints.length, 29, 'f1012 路上 29 只不变');
    assert.equal(plan.basis.total, 27, 'f1012 basis 仍 inferred 27');
    assert.equal(plan.basis.tier, 'inferred');
    assert.equal(plan.points.length, 56);
    const p1002 = planOf('f1002').plan;
    assert.equal(p1002.pathPoints.length, 0, 'f1002 无官服点位依据，pathPoints 仍为 0');
    assert.ok(p1002.points.length > 0, 'f1002 仍走 basis 环铺');
  });
}
