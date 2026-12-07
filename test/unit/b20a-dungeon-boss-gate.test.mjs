// 第 20A 轮：全量副本/团本/秘境/英雄本 Boss 刷点自动门禁 + 坏样本回归钉。
//
// 覆盖：
//   1) 坏样本：f1001/f1002 不被 spawns.json 抢走、S_f1001..1035 走 isCopyMap 不走野外 5 只簇、
//      fmj1001..1017 走 relaDungeonId 官方点位、T_f1005 逗号同组双 Boss 不丢、T_syf1023 复用 T_f1023 官方点位。
//   2) 自动门禁：遍历 FubenConfig 全部副本/团本/秘境/英雄/魔塔图，断言每只 Boss 距入口 >= 8 格且坐标不重叠。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenConfig.txt'));

if (!HAS_DATA) {
  test('b20a :: 副本 Boss 距入口门禁（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { dungeonBossPoints } = await import('../../server/src/core/dungeon-spawn.ts');
  const { getMap } = await import('../../server/src/core/maps.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');
  const { isCopyMap } = await import('../../server/src/modules/shared/fuben/copyview.ts');

  test('b20a :: 坏样本 —— spawns.json 不含 f1001/f1002，f1001 命中 4 只官方 Boss 点位', () => {
    const spawns = JSON.parse(readFileSync(path.join(ROOT, 'server', 'data', 'spawns.json'), 'utf8'));
    assert.equal(spawns.f1001, undefined, 'f1001 不得留在 spawns.json 抢占官方 Boss 点位');
    assert.equal(spawns.f1002, undefined, 'f1002 不得留在 spawns.json 抢占官方 Boss 点位');
    const pts = dungeonBossPoints('f1001', bossListOf('f1001'), OFFICIAL_POINTS.f1001);
    assert.equal(pts.length, 4);
    assert.deepEqual(pts.map((p) => p.tId), ['Bs2001001', 'Bs2001002', 'Bs2001003', 'Bs2001004']);
    for (const p of pts) assert.equal(p.src, 'official');
  });

  test('b20a :: 坏样本 —— S_f1001/S_f1031 英雄副本走 isCopyMap（不走野外 5 只簇）', () => {
    assert.equal(isCopyMap('S_f1001'), true);
    assert.equal(isCopyMap('S_f1031'), true);
    assert.equal(isCopyMap('S_f1018'), true);
    assert.equal(isCopyMap('S_f1019'), false, 'TBC 活动图保持走 isActFuBen');
  });

  test('b20a :: 坏样本 —— fmj1001 秘境复用 S_f1001 官方点位、T_f1005 逗号双 Boss、T_syf1023 复用 T_f1023', () => {
    const fmj = dungeonBossPoints('fmj1001', bossListOf('fmj1001'), OFFICIAL_POINTS.fmj1001);
    assert.equal(fmj.length, 4);
    for (const p of fmj) assert.equal(p.src, 'official', 'fmj1001 应命中 S_f1001 官方点位');
    const tf5 = bossListOf('T_f1005');
    assert.ok(tf5.includes('T_Bs5005005') && tf5.includes('T_Bs5005004'), '逗号同组双 Boss 必须拆开');
    const tf5Pts = dungeonBossPoints('T_f1005', tf5, OFFICIAL_POINTS.T_f1005);
    for (const p of tf5Pts) assert.equal(p.src, 'official');
    const sy23 = dungeonBossPoints('T_syf1023', bossListOf('T_syf1023'), OFFICIAL_POINTS.T_syf1023);
    assert.equal(sy23.length, 5);
    for (const p of sy23) assert.equal(p.src, 'official');
  });

  test('b20a :: 自动门禁 —— 全量副本/团本/秘境/英雄/魔塔 Boss 距入口 >= 8 格且不重叠', () => {
    const lines = readFileSync(path.join(ROOT, 'server', 'data', 'config', 'FubenConfig.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
    const hdr = lines[0].split('`');
    const iId = hdr.indexOf('id');
    const iBoss = hdr.indexOf('boss');
    const bad = [];
    let checked = 0;
    for (const line of lines.slice(2)) {
      const c = line.split('`');
      const id = (c[iId] ?? '').trim();
      const rawBoss = (c[iBoss] ?? '').trim();
      if (!id || !rawBoss) continue;
      if (!/^(f\d+|S_f\d+|T_f\d+|T_syf\d+|fmj\d+|fzmtzs_)/i.test(id)) continue;
      const def = getMap(id);
      assert.ok(def, 'MapConfig 缺少 ' + id);
      const bosses = bossListOf(id);
      const pts = dungeonBossPoints(id, bosses, OFFICIAL_POINTS[id]);
      assert.equal(pts.length, bosses.length, id + ' 点位数应等于 boss 数');
      const seen = new Set();
      for (const p of pts) {
        const d = Math.hypot(p.x - def.x, p.y - def.y);
        if (d < 8) bad.push(`${id}:${p.tId}@${p.x},${p.y}(d=${d.toFixed(1)}<8)`);
        const k = `${p.x},${p.y}`;
        if (seen.has(k)) bad.push(`${id}:${p.tId}@${k}(overlap)`);
        seen.add(k);
      }
      checked++;
    }
    assert.ok(checked >= 120, '应覆盖 >=120 张副本图，实际=' + checked);
    assert.deepEqual(bad, [], '发现 Boss 距入口 <8 格或重叠: ' + bad.join('; '));
  });
}
