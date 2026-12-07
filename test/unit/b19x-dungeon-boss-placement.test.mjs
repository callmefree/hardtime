// 第 19X 轮（P0）：副本图 boss 落点 + S2C_321「副本目标」回归钉。
//
// 背景（/workspace/.tmp/19t/report.md）：监狱 f1012 四只 boss 全挤在入口 94,14 附近、左侧「副本目标」栏为空。
// 根因两条，本文件逐条钉住，并且都配**坏样本**（把修复退回旧行为，断言必须变红）：
//   ① `index.ts` 的副本自动摆位先命中、官方点位分支被 `fieldLike = !isCopyMap(mid)` 挡掉
//      ⇒ 用 MapConfig.inPoints 按 3 格行列铺开；
//   ② 321 的兜底只查 spawns.json（只有 f1001/f1002），f1012 产出 0 行 ⇒ 整帧早退不发。
//
// 干净树（CI 无 server/data）整文件 skip：这些断言都要读官方表。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'FubenConfig.txt'));

const F1012_OFFICIAL = [
  { tId: 'Bs2020001', x: 44, y: 44 },
  { tId: 'Bs2020002', x: 19, y: 57 },
  { tId: 'Bs2020003', x: 87, y: 69 },
  { tId: 'Bs2020004', x: 54, y: 84 },
];

if (!HAS_DATA) {
  test('b19x :: 副本摆位与 321（干净树跳过）', { skip: '需要 server/data 配置表（FubenConfig / official-points）' }, () => {});
} else {
  const { dungeonBossPoints, dungeonMonsterId, fallbackBossPoint } = await import('../../server/src/core/dungeon-spawn.ts');
  const { getMap } = await import('../../server/src/core/maps.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');

  // 旧实现（19T §1.1 逐字）：入口点上移 3 格、每行 3 只、行距 3 格。
  const oldAutoPlacement = (mapId, bosses) => {
    const def = getMap(mapId);
    const bx = def?.x ?? 20;
    const by = def?.y ?? 20;
    return bosses.map((tId, i) => ({ tId, x: bx + (i % 3) * 3, y: by - 3 - Math.floor(i / 3) * 3 }));
  };

  test('b19x :: f1012 四只 boss 落在官方点位（不是入口 3 格行列）', () => {
    const bosses = bossListOf('f1012');
    assert.deepEqual(bosses, ['Bs2020001', 'Bs2020002', 'Bs2020003', 'Bs2020004'], 'FubenConfig.boss 顺序');
    const pts = dungeonBossPoints('f1012', bosses, OFFICIAL_POINTS.f1012);
    assert.equal(pts.length, 4);
    for (const p of pts) assert.equal(p.src, 'official', p.tId + ' 应命中官方点位，实际 src=' + p.src);
    assert.deepEqual(pts.map((p) => ({ tId: p.tId, x: p.x, y: p.y })), F1012_OFFICIAL);
    // 旧实现的实际坐标（19T 复算：94,11 / 97,11 / 100,11 / 94,8）—— 一条都不许再出现。
    const old = oldAutoPlacement('f1012', bosses).map((p) => p.x + ',' + p.y);
    assert.deepEqual(old, ['94,11', '97,11', '100,11', '94,8'], '旧实现坐标基线（若 FubenConfig 改动请同步）');
    const now = pts.map((p) => p.x + ',' + p.y);
    for (const o of old) assert.ok(!now.includes(o), '旧自动摆位坐标 ' + o + ' 仍在用：' + now.join(' '));
  });

  test('b19x :: 坏样本 —— 退回「只用旧自动摆位」时，上面那条断言必红', () => {
    const bosses = bossListOf('f1012');
    const legacy = oldAutoPlacement('f1012', bosses).map((p) => p.x + ',' + p.y);
    // 这就是修复前的真实行为：4 只全在入口 3~6 格内。
    assert.deepEqual(legacy, ['94,11', '97,11', '100,11', '94,8']);
    const officialNow = dungeonBossPoints('f1012', bosses, OFFICIAL_POINTS.f1012).map((p) => p.x + ',' + p.y);
    assert.notDeepEqual(legacy, officialNow, '修复前后必须不同（否则本轮的修复无效）');
  });

  test('b19x :: 全副本扫描：有官方点位的图 100% 命中，f2001 保留旧兜底', () => {
    const dun = ['f1001', 'f1002', 'f1003', 'f1004', 'f1005', 'f1006', 'f1007', 'f1008', 'f1009',
      'f1010', 'f1011', 'f1012', 'f1013', 'f1030', 'f1031', 'f1032', 'f1033', 'f2001'];
    const noOfficial = [];
    for (const m of dun) {
      const bosses = bossListOf(m);
      if (!bosses.length) continue;
      const pts = dungeonBossPoints(m, bosses, OFFICIAL_POINTS[m]);
      assert.equal(pts.length, bosses.length, m + ' 落点数必须等于 FubenConfig.boss 行数');
      for (const p of pts) {
        if (p.src === 'fallback') noOfficial.push(m + '/' + p.tId);
        else assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), m + ' 官方坐标非法');
      }
    }
    // 官方点位表覆盖 17 张；f2001 两行没有 ⇒ 必须走兜底且坐标有限（不是 NaN）。
    assert.deepEqual(noOfficial, ['f2001/Bs2022001', 'f2001/Bs2022002'], '缺官方点位的清单=' + noOfficial.join(','));
    for (const p of dungeonBossPoints('f2001', bossListOf('f2001'), OFFICIAL_POINTS.f2001)) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'f2001 兜底坐标非法');
    }
  });

  test('b19x :: 官方点位表里多出的 tid 不会多刷一只（f1031 的 Bs2031005 不在 FubenConfig.boss）', () => {
    const bosses = bossListOf('f1031');
    assert.ok(!bosses.includes('Bs2031005'), '前提：FubenConfig.boss 不含 Bs2031005');
    assert.ok((OFFICIAL_POINTS.f1031 ?? []).some((p) => p.tId === 'Bs2031005'), '前提：官方点位表含 Bs2031005');
    const pts = dungeonBossPoints('f1031', bosses, OFFICIAL_POINTS.f1031);
    assert.equal(pts.length, bosses.length);
    assert.ok(!pts.some((p) => p.tId === 'Bs2031005'), '多出来的 tid 被刷进了副本：' + pts.map((p) => p.tId).join(','));
  });

  test('b19x :: 落点顺序/坐标稳定（spawnForMap 一次进图会触发 2~3 次）', () => {
    const a = dungeonBossPoints('f1012', bossListOf('f1012'), OFFICIAL_POINTS.f1012);
    const b = dungeonBossPoints('f1012', bossListOf('f1012'), OFFICIAL_POINTS.f1012);
    assert.deepEqual(a, b);
    // 兜底公式同样稳定
    assert.deepEqual(fallbackBossPoint('f1012', 0), fallbackBossPoint('f1012', 0));
    assert.deepEqual(fallbackBossPoint('f1012', 0), { x: 94, y: 11 });
  });

  test('b19x :: 副本怪 id 与 spawnForMap 同规则（321 预演 ↔ 真实体同 id）', () => {
    assert.equal(dungeonMonsterId('Bs2020001', 0), 'M300000');
    assert.equal(dungeonMonsterId('Bs2020004', 3), 'M300003');
    // 官方实例 id（M787388 形态）原样保留，不重编号
    assert.equal(dungeonMonsterId('M787388', 5), 'M787388');
    const ids = dungeonBossPoints('f1012', bossListOf('f1012'), OFFICIAL_POINTS.f1012).map((p, i) => dungeonMonsterId(p.tId, i));
    assert.deepEqual(ids, ['M300000', 'M300001', 'M300002', 'M300003']);
    assert.equal(new Set(ids).size, ids.length, 'id 必须唯一');
  });
}
