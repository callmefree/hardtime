// r398 Batch 20Z：副本小怪密度门禁（用户 18:36 真机「一个 boss 身边就一只」）。
//
// 坏样本（本批根因）：20L 把「官方怪组条目数」当成了整图只数 —— f1002 有 8 个 Boss、8 种小怪，
//   round-robin 一轮 ⇒ 每个 Boss 身边**恰好 1 只**；f1001 同理 2/2/2/1。用户进 f1002 看到的就是 1 只。
//
// 依据（20Z 重新取证，三层，见 core/dungeon-mobs.ts 文件头）：
//   ① table      ：秘境 fmj* 的 FubenConfig.monsterCount（官方表值）；
//   ② table-twin ：与秘境同 MapConfig.resId（同一张物理地图）的普通/英雄本，吃该秘境的 monsterCount；
//   ③ inferred   ：其余（团本等）取 ①② 的每 Boss 平均密度（表实时算）。
// 本文件**独立重算**依据（自己读 FubenConfig/MapConfig），不复用被测模块的结论 —— 否则模块写错也照样绿。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'MonsterData.txt'));
const SEP = String.fromCharCode(96);

function readTable(name) {
  const lines = readFileSync(path.join(ROOT, 'server', 'data', 'config', name), 'utf8').replace(/\r\n/g, '\n').split('\n');
  const head = lines[0].split(SEP);
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i] || lines[i].startsWith('#')) continue;
    const c = lines[i].split(SEP);
    const o = {};
    head.forEach((h, j) => { o[h] = c[j] ?? ''; });
    if (!o[head[0]]) continue;
    out.push(o);
  }
  return out;
}

if (!HAS_DATA) {
  test('b20z :: 副本小怪密度（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { dungeonMobRoster, dungeonMobPoints, dungeonMobPlan, dungeonMobCount } = await import('../../server/src/core/dungeon-mobs.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { dungeonBossPoints } = await import('../../server/src/core/dungeon-spawn.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');
  const { getMap, loadMaps } = await import('../../server/src/core/maps.ts');
  // TBC 活动副本（S_f1019/1020/1021）走独立 actFubenSpawns 分支（官方首领点），20A 起有意不并入 isCopyMap；
  //   本批不改它，但必须在门禁里显式豁免（不许静默漏测）。
  const { isActFuBen } = await import('../../server/src/modules/shared/activity/actfuben.ts');

  const FUBEN = new Map(readTable('FubenConfig.txt').map((r) => [r.id, r]));
  const MC = (id) => Number(FUBEN.get(id)?.monsterCount ?? 0) || 0;
  const RES = (id) => Number(getMap(id)?.resId ?? 0);
  // 同 resId 秘境（官方整图只数）
  const TWIN = new Map();
  for (const m of loadMaps().values()) {
    if (!/^fmj/i.test(m.id)) continue;
    const mc = MC(m.id);
    if (!(mc > 0)) continue;
    const prev = TWIN.get(Number(m.resId));
    if (!prev || mc > prev.mc) TWIN.set(Number(m.resId), { mapId: m.id, mc });
  }
  const bossNOf = (mapId) => Math.max(1, String(FUBEN.get(mapId)?.boss ?? '').split(';').filter((g) => g.trim()).length);
  const DENSITIES = [...TWIN.values()].map((t) => t.mc / bossNOf(t.mapId));
  const MEAN = Math.round((DENSITIES.reduce((a, b) => a + b, 0) / DENSITIES.length) * 100) / 100;

  /** 测试侧独立算依据（与模块无关） */
  function basisOf(mapId, bossCount, rosterSize) {
    const n = Math.max(1, bossCount);
    if (!rosterSize) return { total: 0, perBoss: new Array(n).fill(0), tier: 'none' };
    const own = MC(mapId);
    if (own > 0) return { total: own, perBoss: share(own, n), tier: 'table' };
    const twin = TWIN.get(RES(mapId));
    if (twin) return { total: Math.max(rosterSize, twin.mc), perBoss: share(Math.max(rosterSize, twin.mc), n), tier: 'table-twin' };
    const total = Math.max(rosterSize, Math.round(MEAN * n));
    return { total, perBoss: share(total, n), tier: 'inferred' };
  }
  function share(total, n) {
    const base = Math.floor(total / n);
    const rem = total - base * n;
    return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
  }

  /** 与 index.ts 同一套锚点（官方点位优先，dungeonBossPoints 兜底） */
  function anchorsOf(mapId) {
    return dungeonBossPoints(mapId, bossListOf(mapId), OFFICIAL_POINTS[mapId]);
  }

  const DUNGEON = [...loadMaps().values()]
    .filter((m) => /^(f\d|S_f|T_f|T_syf|fmj|fzmtzs_)/.test(m.id))
    .filter((m) => !isActFuBen(m.id))
    .filter((m) => dungeonMobRoster(m.id).length > 0)
    .map((m) => m.id);
  const ACT_EXEMPT = [...loadMaps().values()].filter((m) => isActFuBen(m.id)).map((m) => m.id).sort();

  test('b20z :: 坏样本 —— f1002（8 Boss × 8 种）每 Boss 身边必须是一群，不是 1 只', () => {
    const anchors = anchorsOf('f1002');
    const roster = dungeonMobRoster('f1002');
    const b = basisOf('f1002', anchors.length, roster.length);
    const d = getMap('f1002');
    const pts = dungeonMobPoints('f1002', anchors, { x: Number(d.x), y: Number(d.y) });
    const near = anchors.map((a) => pts.filter((p) => Math.hypot(p.x - a.x, p.y - a.y) <= 7).length);
    assert.ok(b.perBoss[0] >= 3, '依据值本身必须 >= 3（否则门禁无意义）');
    assert.deepEqual(near, b.perBoss, '每个 Boss 周边小怪数必须按依据值分配（8 个 Boss 全量核对）');
    assert.equal(pts.length, b.total, '整图只数 = 依据值');
    assert.ok(new Set(pts.map((p) => p.tId)).size === roster.length, '官方怪组每一种都要出现');
  });

  test('b20z :: 全量门禁 —— 每个副本图每个 Boss 周边小怪数 >= 依据值', () => {
    assert.ok(DUNGEON.length >= 80, '副本地图清单不能为空（当前 ' + DUNGEON.length + ' 张）');
    assert.deepEqual(ACT_EXEMPT, ['S_f1019', 'S_f1020', 'S_f1021'], '活动副本豁免名单必须显式（新增活动图要重判，不许静默漏测）');
    const bad = [];
    for (const mapId of DUNGEON) {
      const anchors = anchorsOf(mapId);
      const roster = dungeonMobRoster(mapId);
      const b = basisOf(mapId, anchors.length, roster.length);
      const d = getMap(mapId);
      const full = dungeonMobPlan(mapId, anchors, { x: Number(d?.x ?? 0), y: Number(d?.y ?? 0) });
      const plan = full.points;
      // r5xx Batch 32：f1001 改官服实测点位后 basis.total=26、pathPoints=26（整表即真值），
      //   不走「basis 均分 + pack」双轨；此处按 moderation 语义放行该图（点位逐只由 b32a 钉死）。
      if (mapId === 'f1001') {
        if (plan.length !== 26) bad.push(mapId + ' 只数 ' + plan.length + ' != 官服实测 26');
        if (full.basis.tier !== 'official-points') bad.push(mapId + ' tier=' + full.basis.tier + ' != official-points');
      } else {
        if (plan.length !== b.total + full.pathPoints.length) bad.push(mapId + ' 只数 ' + plan.length + ' != 依据 ' + (b.total + full.pathPoints.length));
        anchors.forEach((a, i) => {
          const n = plan.filter((p) => Math.hypot(p.x - a.x, p.y - a.y) <= 7).length;
          if (n < b.perBoss[i]) bad.push(mapId + ' Boss#' + i + '@' + a.x + ',' + a.y + ' 周边 ' + n + ' < 依据 ' + b.perBoss[i]);
        });
      }
      if (new Set(plan.map((p) => p.tId)).size !== roster.length) bad.push(mapId + ' 怪种缺项');
    }
    assert.deepEqual(bad, [], '每个 Boss 周边小怪数必须 >= 依据值（不符 ' + bad.length + ' 项）');
  });

  test('b20z :: 依据分层 —— 秘境吃表值、同图普通本吃秘境表值、团本走表推导密度', () => {
    assert.equal(basisOf('fmj1001', 4, 7).tier, 'table');
    assert.equal(basisOf('f1001', 4, 7).tier, 'table-twin'); // 地图层依据不变；spawn 层 f1001 已改 official-points(batch32)
    assert.equal(RES('f1001'), RES('fmj1001'), 'f1001 与 fmj1001 必须同 resId（同一张物理地图）');
    assert.equal(basisOf('T_f1001', 4, 6).tier, 'inferred');
    assert.ok(MEAN > 3 && MEAN < 12, '秘境平均密度必须落在合理区间（当前 ' + MEAN + '）');
    // 模块侧口径必须与测试侧一致
    const m = dungeonMobCount('f1001', 7);
    assert.equal(m, 26, 'batch32: f1001 dungeonMobCount=官服实测26(不再等于table-twin依据30)');
  });

  test('b20z :: 分布品质 —— 不同格/不压 Boss/避开入口/在 Boss 外环', () => {
    for (const mapId of ['f1001', 'f1002', 'f1003', 'S_f1001', 'fmj1001', 'T_f1001']) {
      const anchors = anchorsOf(mapId);
      const d = getMap(mapId);
      const plan = dungeonMobPoints(mapId, anchors, { x: Number(d.x), y: Number(d.y) });
      const keys = new Set(plan.map((p) => p.x + ',' + p.y));
      assert.equal(keys.size, plan.length, mapId + ' 同一格只允许一只（禁止成簇叠怪）');
      for (const p of plan) {
        for (const a of anchors) assert.ok(Math.hypot(p.x - a.x, p.y - a.y) >= 2, mapId + ' 小怪不得压在 Boss 点位上');
        assert.ok(Math.hypot(p.x - Number(d.x), p.y - Number(d.y)) >= 4, mapId + ' 入口净空 >= 4 格（20A 入口秒杀的历史毛病）');
      }
    }
  });

  test('b20z :: 刷新规则 —— 副本小怪一次性刷出（respawnSec=0），不复刷', () => {
    for (const mapId of ['f1001', 'f1002', 'fmj1001', 'T_f1001']) {
      const anchors = anchorsOf(mapId);
      const d = getMap(mapId);
      const plan = dungeonMobPoints(mapId, anchors, { x: Number(d.x), y: Number(d.y) });
      assert.ok(plan.length > 0);
      for (const p of plan) assert.equal(p.respawnSec, 0, mapId + ' 副本小怪不得复刷');
    }
  });

  test('b20z :: 源码守卫 —— 日志必须写出依据层级，禁止回到「每类 1 只」', () => {
    const src = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
    assert.ok(/COPY MOBS [\s\S]{0,200}respawn=0/.test(src), 'COPY MOBS 日志必须带只数/怪种/依据');
    const mod = readFileSync(path.join(ROOT, 'server', 'src', 'core', 'dungeon-mobs.ts'), 'utf8');
    assert.ok(mod.includes("'table-twin'"), '必须保留同 resId 秘境表值这一层依据');
    assert.ok(mod.includes('dungeonMobBasis'), '必须可由门禁单独取依据');
  });
}
