import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenConfig.txt'));

if (!HAS_DATA) {
  test('b22a :: SKIP 无 server/data/config（CI 干净 checkout）', { skip: true }, () => {});
} else {
  const { dungeonMobPlan, DUNGEON_PATH_PACKS } = await import('../../server/src/core/dungeon-mobs.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { dungeonBossPoints } = await import('../../server/src/core/dungeon-spawn.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');
  const { getMap, loadMaps } = await import('../../server/src/core/maps.ts');

  test('b22a :: f1012 监狱路上 5 群小怪按官服录像依据落地（共 29 只，无叠格/不压 Boss/避开入口）', () => {
    const anchors = dungeonBossPoints('f1012', bossListOf('f1012'), OFFICIAL_POINTS.f1012);
    const d = getMap('f1012');
    const plan = dungeonMobPlan('f1012', anchors, { x: Number(d.x), y: Number(d.y) });
    assert.equal(plan.pathPoints.length, 29, 'f1012 路上应有 6+6+6+6+5=29 只小怪');
    assert.equal(plan.points.length, plan.basis.total + 29);

    const keys = new Set(plan.points.map((p) => p.x + ',' + p.y));
    assert.equal(keys.size, plan.points.length, '所有小怪（含路上+Boss周）禁止同格');
    for (const p of plan.pathPoints) {
      assert.equal(p.respawnSec, 0, '副本路上小怪不得复刷');
      assert.ok(Math.hypot(p.x - Number(d.x), p.y - Number(d.y)) >= 4, '路上小怪不得贴入口');
      for (const a of anchors) {
        assert.ok(p.x !== a.x || p.y !== a.y, '路上小怪不得压 Boss');
      }
    }
    for (const pack of DUNGEON_PATH_PACKS.f1012) {
      const near = plan.pathPoints.filter((p) => p.tId === pack.tId && Math.hypot(p.x - pack.x, p.y - pack.y) <= 2);
      assert.equal(near.length, pack.count, '点位 ' + pack.x + ',' + pack.y + ' 应有 ' + pack.count + ' 只 ' + pack.tId);
    }
  });

  test('b22a :: 无官服路上小怪依据的副本（含 f1008 等）保持 pathPoints=0（f1001 batch32 除外），不擅自铺怪', () => {
    for (const m of loadMaps().values()) {
      if (!/^(f\d|S_f|T_f|T_syf|fmj)/.test(m.id)) continue;
      if (m.id === 'f1012' || m.id === 'f1001') continue; // batch32: f1001 已有实测固定点位(b32a钉死)
      const anchors = dungeonBossPoints(m.id, bossListOf(m.id), OFFICIAL_POINTS[m.id]);
      const plan = dungeonMobPlan(m.id, anchors, { x: Number(m.x), y: Number(m.y) });
      assert.equal(plan.pathPoints.length, 0, m.id + ' 无官服依据，不得擅自加路上小怪');
    }
  });
}
