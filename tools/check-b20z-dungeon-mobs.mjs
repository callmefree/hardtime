// r398 Batch 20Z 门禁：全量副本「每个 Boss 周边小怪数 >= 依据值」+ 分布品质 + 依据清单打印。
//
// 依据三层（core/dungeon-mobs.ts 文件头）：
//   table      = 秘境 fmj* 的 FubenConfig.monsterCount（官方表值）
//   table-twin = 与秘境同 MapConfig.resId（同一张物理地图）的普通/英雄本吃该秘境表值
//   inferred   = 其余（团本等）取前两层的每 Boss 平均密度（表实时算）
//
// 用法：node tools/check-b20z-dungeon-mobs.mjs [--tsv]
// 缺 server/data（CI 干净 checkout）时明示 SKIP 并退出 0（与 check-nonnormal-spawn 同口径）。
import { existsSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
if (!existsSync(ROOT + '/server/data/config/FubenConfig.txt')) {
  console.log('[b20z-dungeon-mobs] SKIP 无 server/data/config（CI 干净 checkout）；本地/真机必须跑');
  process.exit(0);
}

const { dungeonMobPlan, dungeonMobRoster, dungeonMobMeanDensity } = await import('../server/src/core/dungeon-mobs.ts');
const { bossListOf } = await import('../server/src/modules/fuben_room/fubenconfig.ts');
// TBC 活动副本（S_f1019/1020/1021）走独立的 actFubenSpawns 分支（官方挂机点、只有 4 个首领），
//   20A 起有意不并入 isCopyMap；本批不改它，但必须在清单里**显式标豁免**，不许静默变绿。
const { isActFuBen } = await import('../server/src/modules/shared/activity/actfuben.ts');
const { dungeonBossPoints } = await import('../server/src/core/dungeon-spawn.ts');
const { OFFICIAL_POINTS } = await import('../server/src/core/spawn-official.ts');
const { loadMaps } = await import('../server/src/core/maps.ts');

const TIER_LABEL = { 'official-points': '官服实测点位', table: '秘境表值', 'table-twin': '同图秘境表值', inferred: '表推导密度' };
const failures = [];
const rows = [];
for (const m of [...loadMaps().values()].sort((a, b) => a.id.localeCompare(b.id))) {
  if (!/^(f\d|S_f|T_f|T_syf|fmj|fzmtzs_)/.test(m.id)) continue;
  const roster = dungeonMobRoster(m.id);
  const anchors = dungeonBossPoints(m.id, bossListOf(m.id), OFFICIAL_POINTS[m.id]);
  const plan = dungeonMobPlan(m.id, anchors, { x: Number(m.x), y: Number(m.y) });
  const basis = plan.basis;
  const row = {
    mapId: m.id, name: m.name, tier: basis.tier, roster: basis.roster, bosses: anchors.length,
    total: plan.points.length, basisTotal: basis.total,
    perBoss: basis.perBoss.join('/'),
    minPerBoss: basis.minPerBoss,
    source: basis.source,
  };
  rows.push(row);
  const exempt = isActFuBen(m.id);
  if (exempt) continue; // 活动副本：走 actFubenSpawns（官方首领点），本批不改，见下方 EXEMPT 行
  if (!roster.length) continue; // 表里没有该图怪组：只摆 Boss（无依据可加）
  // r5xx Batch 32：f1001 为官服实测固定点位（basis.total=pathPoints=26），不按均分双轨核对。
  if (m.id === 'f1001') {
    if (plan.points.length !== 26) failures.push(m.id + ' 只数 ' + plan.points.length + ' != 官服实测 26');
    if (basis.tier !== 'official-points') failures.push(m.id + ' tier=' + basis.tier + ' != official-points');
    anchors.forEach((a, i) => {
      if (plan.points.some((p) => p.x === a.x && p.y === a.y)) failures.push(m.id + ' 小怪与 Boss#' + i + ' 同格');
    });
  } else {
    if (plan.points.length !== basis.total + plan.pathPoints.length) failures.push(m.id + ' 只数 ' + plan.points.length + ' != 依据 ' + (basis.total + plan.pathPoints.length));
    anchors.forEach((a, i) => {
      const n = plan.points.filter((p) => Math.hypot(p.x - a.x, p.y - a.y) <= 7).length;
      if (n < (basis.perBoss[i] ?? 0)) failures.push(m.id + ' Boss#' + i + '@' + a.x + ',' + a.y + ' 周边 ' + n + ' < 依据 ' + basis.perBoss[i]);
      // 小怪不能压在 Boss 点位上
      if (plan.points.some((p) => p.x === a.x && p.y === a.y)) failures.push(m.id + ' 小怪与 Boss#' + i + ' 同格');
    });
  }
  const keys = new Set(plan.points.map((p) => p.x + ',' + p.y));
  if (keys.size !== plan.points.length) failures.push(m.id + ' 同格多只（成簇叠怪）');
  for (const p of plan.points) {
    if (Math.hypot(p.x - Number(m.x), p.y - Number(m.y)) < 4) failures.push(m.id + ' 小怪贴入口 ' + p.x + ',' + p.y);
    if (p.respawnSec !== 0) failures.push(m.id + ' 副本小怪不得复刷');
  }
  if (new Set(plan.points.map((p) => p.tId)).size !== roster.length) failures.push(m.id + ' 怪种缺项');
}

const withRoster = rows.filter((r) => r.roster > 0);
const tierCount = {};
for (const r of withRoster) tierCount[r.tier] = (tierCount[r.tier] ?? 0) + 1;
console.log('[b20z-dungeon-mobs] 副本小怪密度清单（map / tier / 怪种 / Boss / 总只数 / 每 Boss）');
for (const r of rows) {
  console.log('  ' + r.mapId.padEnd(11) + TIER_LABEL[r.tier].padEnd(8) + ' 怪种=' + String(r.roster).padStart(2)
    + ' Boss=' + String(r.bosses).padEnd(2) + ' 只数=' + String(r.total).padStart(3) + ' 每Boss=' + (r.perBoss || '-')
    + ' 依据=' + r.source);
}
const exemptRows = rows.filter((r) => isActFuBen(r.mapId));
console.log('[b20z-dungeon-mobs] EXEMPT（活动副本，走 TBC 官方点位分支，本批不改）=' + (exemptRows.map((r) => r.mapId).join(',') || '无'));
console.log('[b20z-dungeon-mobs] 秘境平均密度(表)=' + dungeonMobMeanDensity());
console.log('[b20z-dungeon-mobs] 图数=' + rows.length + ' 有怪组=' + withRoster.length + ' 分层=' + JSON.stringify(tierCount));
if (process.argv.includes('--tsv')) {
  console.log('---TSV---');
  console.log(['mapId', 'name', 'tier', 'roster', 'bosses', 'total', 'perBoss', 'source'].join('\t'));
  for (const r of withRoster) console.log([r.mapId, r.name, r.tier, r.roster, r.bosses, r.total, r.perBoss, r.source].join('\t'));
}
if (failures.length) {
  console.error('[b20z-dungeon-mobs] FAIL ' + failures.length + ' 项');
  for (const f of failures.slice(0, 40)) console.error('  - ' + f);
  process.exit(1);
}
console.log('[b20z-dungeon-mobs] OK 每个 Boss 周边小怪数 >= 依据值，且无同格/无贴入口/无复刷');
