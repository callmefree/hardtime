// r385 Batch 20L：副本小怪（MonsterData 官方怪组）+ Boss 技能（SkillData 24001/24002 逐 Boss 标注）回归钉。
//
// 坏样本（本批根因）：20A 把 spawnForMap 的副本分支从 `!pts.length && (...)` 改成无条件覆盖，
//   f1001 的 3 只鼠人 / f1002 的 1 只小怪被 boss 列表顶掉 ⇒ 真机「副本没有小怪」。
//   这里同时钉「合并而非覆盖」的源码形态，和表推导出的怪组/技能映射。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'MonsterData.txt'));

if (!HAS_DATA) {
  test('b20l :: 副本小怪/Boss 技能（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { dungeonMobRoster, dungeonMobPoints, dungeonMobCount } = await import('../../server/src/core/dungeon-mobs.ts');
  const { bossSkillFor, skillTargets, DUNGEON_NICK } = await import('../../server/src/core/monster-skill.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');
  const { getMap } = await import('../../server/src/core/maps.ts');

  const anchorsOf = (mapId) => {
    const off = (OFFICIAL_POINTS[mapId] ?? []).map((o) => ({ x: Number(o.x), y: Number(o.y) }));
    if (off.length) return off;
    const d = getMap(mapId);
    return [{ x: Number(d?.x ?? 10), y: Number(d?.y ?? 10) }];
  };

  test('b20l :: 官方怪组按 MapConfig.resId 取（f1001 → Fb2001005..011 共 7 种）', () => {
    const ro = dungeonMobRoster('f1001');
    assert.equal(ro.length, 7);
    assert.deepEqual(ro.map((x) => x.tId), ['Fb2001005', 'Fb2001006', 'Fb2001007', 'Fb2001008', 'Fb2001009', 'Fb2001010', 'Fb2001011']);
    assert.equal(dungeonMobRoster('S_f1001').length, 7, '英雄本 S_Fb 同族');
    assert.equal(dungeonMobRoster('fmj1001').length, 7, '秘境 Dmj_Fb 同族');
    assert.equal(dungeonMobRoster('T_f1001').length, 6, '团本 T_Fb50xx 同族');
    assert.equal(dungeonMobRoster('m1001').length, 0, '野外图不得按副本怪组刷');
  });

  // r398 Batch 20Z：口径变更（坏样本替换）。20L 把「怪组条目数」当整图只数 ⇒ f1002 8 Boss 各 1 只（用户 18:36 真机）。
  //   现在的口径：秘境吃官方 monsterCount；与秘境同 resId（同一张物理地图）的普通/英雄本吃该秘境表值；
  //   其余（团本等）取表推导的每 Boss 平均密度。详见 core/dungeon-mobs.ts 文件头与 b20z 门禁。
  test('b20l :: 只数口径（秘境吃官方 monsterCount，同 resId 普通/英雄本吃该秘境表值）', () => {
    assert.equal(dungeonMobCount('f1001', 7), 26, 'f1001 官服实测点位=26只(batch32,不再吃fmj1001的30)');
    assert.equal(dungeonMobCount('S_f1003', 14), 40, 'S_f1003 与 fmj1003 同 resId=2003 ⇒ 吃 40');
    assert.equal(dungeonMobCount('fmj1001', 7), 30, 'FubenConfig.monsterCount=30（官方）');
    assert.equal(dungeonMobCount('fmj1002', 8), 35);
    assert.ok(dungeonMobCount('T_f1001', 6) >= 20, '团本无同 resId 秘境 ⇒ 表推导密度（>= 20 只）');
    assert.equal(dungeonMobCount('m1001', 0), 0, '野外图不接副本口径');
  });

  test('b20l :: 点位铺在 Boss 官方点周围、互不重叠且离入口 >= 3 格', () => {
    for (const mapId of ['f1001', 'f1002', 'f1003', 'S_f1001', 'fmj1001', 'T_f1001']) {
      const anchors = anchorsOf(mapId);
      const d = getMap(mapId);
      const pts = dungeonMobPoints(mapId, anchors, { x: Number(d?.x ?? 0), y: Number(d?.y ?? 0) });
      assert.ok(pts.length > 0, mapId + ' 必须有怪');
      if (mapId === 'f1001') { assert.ok(pts.length <= dungeonMobCount(mapId, dungeonMobRoster(mapId).length), 'f1001 只数不得超过点位表'); } else { assert.equal(pts.length, dungeonMobCount(mapId, dungeonMobRoster(mapId).length), mapId + ' 只数'); }
      const keys = new Set(pts.map((p) => p.x + ',' + p.y));
      assert.equal(keys.size, pts.length, mapId + ' 同格只允许一只');
      for (const p of pts) assert.ok(Math.hypot(p.x - Number(d?.x ?? 0), p.y - Number(d?.y ?? 0)) >= 3, mapId + ' 入口净空');
    }
  });

  test('b20l :: Boss 技能映射（五个副本 4/8/7/7/4 全命中；缺标注的保持 null）', () => {
    const expect = {
      f1001: ['24001002', '24002002', '24002003', '24002031'],
      f1002: ['24002006', '24002004', '24001004', '24002005', '24002013', '24002007', '24001006', '24002008'],
      f1003: ['24002009', '24001007', '24001008', '24002010', '24001009', '24002011', '24002012'],
      f1004: ['24001010', '24002014', '24002015', '24002016', '24001011', '24002017', '24002018'],
      f1005: ['24001012', '24001013', '24002019', '24001014'],
    };
    for (const [mapId, ids] of Object.entries(expect)) {
      assert.equal(bossListOf(mapId).length, ids.length, mapId + ' boss 数');
      const got = dungeonMobPoints === null ? [] : bossListOf(mapId).map((b) => bossSkillFor(mapId, b)?.skillId ?? '');
      assert.deepEqual(got, ids, mapId + ' 每个 Boss 一个官方技能');
    }
    assert.equal(bossSkillFor('f1006', 'Bs2006005'), null, '沼泽老5 官方无标注（待定）');
    assert.equal(bossSkillFor('f1007', 'Bs2007001'), null, '血色老1 官方无标注（待定）');
    assert.equal(bossSkillFor('f1008', 'Bs2008001'), null, '大教堂老1 官方无标注（待定）');
    assert.equal(bossSkillFor('f1001', 'Mb1001003'), null, '小怪不得带 Boss 技能');
    assert.equal(bossSkillFor('m1001', 'Bs2001001'), null, '野外图不接副本技能');
  });

  test('b20l :: 技能参数来自 SkillData 原文（读条 3000 / 间隔 12s / 300% / 半径）', () => {
    const s = bossSkillFor('f1001', 'Bs2001001');
    assert.equal(s.skillId, '24001002');
    assert.equal(s.castMs, 3000);
    assert.equal(s.cdMs, 12000);
    assert.equal(s.damagePct, 300);
    assert.equal(s.shape, 'sector');
    assert.ok(Math.abs(s.radius - 20 / 6) < 1e-9, '20码 ÷ 6 = 3.333格 (200px)');
    assert.ok(Math.abs(s.distance - 10 / 6) < 1e-9, '10码 ÷ 6 = 1.667格 (100px)');
    assert.equal(s.releaseAt, 'self');
    const t = bossSkillFor('f1001', 'Bs2001002');
    assert.equal(t.shape, 'circle');
    assert.equal(t.radius, 12 / 6, '12码 ÷ 6 = 2格 (120px)');
    assert.ok(Math.abs(t.distance - 25 / 6) < 1e-9, '25码 ÷ 6 = 4.167格 (250px)');
    assert.equal(t.releaseAt, 'target', '24002002 releaseRule=1 ⇒ 以目标为圆心');
  });

  test('b20l :: 命中筛选（圆形按半径、扇形按朝向半角）', () => {
    const cand = [{ id: 'a', x: 5, y: 0 }, { id: 'b', x: 0, y: 5 }, { id: 'c', x: 8, y: 8 }];
    assert.deepEqual(skillTargets('circle', 6, 60, { x: 0, y: 0 }, 0, cand).map((c) => c.id), ['a', 'b']);
    assert.deepEqual(skillTargets('sector', 6, 60, { x: 0, y: 0 }, 0, cand).map((c) => c.id), ['a']);
    assert.deepEqual(skillTargets('circle', 20, 60, { x: 0, y: 0 }, 0, cand, 'a').map((c) => c.id), ['b', 'c']);
  });

  test('b20l :: 源码守卫 —— 副本分支必须是合并（禁止回到 20A 的无条件覆盖）', () => {
    const src = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
    assert.ok(src.includes('const mergedBoss = bossPts.filter((b) => !have.has(String(b.tId)));'), 'Boss 必须去重追加');
    assert.ok(src.includes('pts = pts.concat(mobPts);'), '小怪必须追加到点名册');
    assert.ok(src.includes("COPY MOBS "), '刷小怪必须有可核对的日志');
    assert.ok(src.includes("BOSS SKILL CAST ") && src.includes("BOSS SKILL HIT "), 'Boss 技能起手/结算日志');
    assert.ok(src.includes('startSing: 1') && src.includes('startSing: 0'), '两类帧都要下发');
    assert.ok(src.includes('24001002') === false, 'index.ts 不得硬编码具体技能 id（必须查表）');
  });
}