// r398 Batch 20Z：副本小怪「每 Boss 成群」的密度依据与铺点（用户 18:36 反馈「一个 boss 身边就一只」）。
//
// 证据边界（20Z 重新核查，务必保留）：
//   · 官服样本：captures/official/ 6 份抓包**没有一张副本地图**。逐帧解 S2C_201 MapChangeRes 得到的
//     mapId 只有 m1003 / m1005（野外），0 条 C2S_209 进副本；f1001/S_f/T_f/fmj 字样只出现在
//     S2C_721 TeamFuBenStatus 等面板消息里。=> 副本「每 Boss 周边几只」**没有官服依据**（不是没查到，是不存在）。
//     证据：/workspace/.tmp/20z/official/analysis.md、/workspace/.tmp/20z/tables/tables.md。
//   · 客户端表：只有「怪种」和「秘境击杀目标数」，没有刷怪点/只数：
//     MonsterData 的 Fb/S_Fb/Dmj_Fb/T_Fb/T_SyFb<resId> = 该图小怪种类；
//     TuiJianGuaJiData 对 f 图只有 Boss 点（f1001 全表 4 行都是 Bs2001001..004），没有小怪行；
//     MonsterPointData(17 行)/TuijianGuajiMonster(62 行) 对 f 图 0 行；
//     FubenConfig.monsterCount 只有 23 张秘境（fmj*）有值（25~65），普通/英雄/团本全为 0。
//   · 因此本模块的**依据分层**（每层都写进 COPY MOBS 日志，可核对）：
//       ① table      ：秘境（fmj*）吃 FubenConfig.monsterCount（官方表值 = 整图小怪数/击杀目标）；
//       ② table-twin ：与秘境**同 MapConfig.resId（同一张物理地图）**的普通/英雄本，吃该秘境的 monsterCount。
//                      resId 相同即同一张场景（f1001 = S_f1001 = fmj1001，resId 2001，Boss 点官方坐标逐一相同），
//                      秘境里站得下 30 只，普通本没理由退化到「每 Boss 1 只」；
//       ③ inferred   ：没有同 resId 秘境的图（团本 T_f*/T_syf* 是 resId 5001+ 独立一族）以及其它副本，
//                      取 ①② 的**每 Boss 平均密度**（由表实时算出，不是硬编码），再按 Boss 数取整。
//     ②③ 的 tier 在日志里标出来，避免把推算值当成官方还原。
//   · 刷新：副本内小怪 respawnSec = 0（一次性刷出、不复刷）。依据：官服抓包里**没有**副本小怪死亡→重刷样本；
//     且秘境 S2C_806 的进度阈值就是 monsterCount（客户端 FubenView.onUpdateMiJingKillCOunt 拿 it2 比 monsterCount 染色），
//     会复刷就随时可达、阈值失去意义 => 一次性。
import { readFileSync } from 'node:fs';
import { getMap, loadMaps } from './maps.ts';
import { loadMonsters } from './monsters.ts';

const SEP = String.fromCharCode(96);

/** 地图 id 到 MonsterData 里该副本小怪 id 的前缀（与官方同族：普通/英雄/秘境/团本/深渊团本）。 */
export function dungeonMobPrefix(mapId: string): string {
  const id = String(mapId ?? '');
  if (/^S_f/i.test(id)) return 'S_Fb';
  if (/^Dmj_/i.test(id) || /^fmj/i.test(id)) return 'Dmj_Fb';
  if (/^T_syf/i.test(id)) return 'T_SyFb';
  if (/^T_f/i.test(id)) return 'T_Fb';
  if (/^f\d/i.test(id)) return 'Fb';
  return '';
}

/** FubenConfig 单图配置（只取本模块要用的两列；缺表/缺行返回 null）。 */
interface FubenRow { monsterCount: number; bossCount: number }
let fubenRows: Map<string, FubenRow> | null = null;
function fubenRowsAll(): Map<string, FubenRow> {
  if (fubenRows) return fubenRows;
  fubenRows = new Map();
  try {
    const raw = readFileSync(new URL('../../data/config/FubenConfig.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = raw.split('\n');
    const head = (lines[0] ?? '').split(SEP);
    const iId = head.indexOf('id');
    const iCnt = head.indexOf('monsterCount');
    const iBoss = head.indexOf('boss');
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].split(SEP);
      const id = String(c[iId] ?? '').trim();
      if (!id) continue;
      const bossN = String(c[iBoss] ?? '').split(';').filter((g) => g.trim()).length;
      fubenRows.set(id, { monsterCount: iCnt >= 0 ? (Number(c[iCnt]) || 0) : 0, bossCount: bossN });
    }
  } catch { /* 缺表时空表 */ }
  return fubenRows;
}
function fubenRow(mapId: string): FubenRow | null {
  return fubenRowsAll().get(String(mapId)) ?? null;
}

export interface DungeonMobEntry { tId: string; name: string }

/** 官方怪组：以 <prefix><MapConfig.resId> 开头的 MonsterData 行（表内顺序，去重保持稳定）。 */
export function dungeonMobRoster(mapId: string): DungeonMobEntry[] {
  const prefix = dungeonMobPrefix(mapId);
  const resId = Number(getMap(String(mapId))?.resId ?? 0);
  if (!prefix || !resId) return [];
  const re = new RegExp('^' + prefix + resId + '\\d+$');
  const out: DungeonMobEntry[] = [];
  for (const m of loadMonsters().values()) {
    if (!re.test(m.id)) continue;
    out.push({ tId: m.id, name: m.name });
  }
  return out;
}

/** 依据层级：official-points=官服实测固定点位表（逐只抄录，优先于一切均分）；table=本图官方 monsterCount；table-twin=同 resId 秘境的官方 monsterCount；inferred=表推导密度平均值。 */
export type DungeonMobTier = 'official-points' | 'table' | 'table-twin' | 'inferred';

export interface DungeonMobBasis {
  mapId: string;
  tier: DungeonMobTier;
  /** 依据出处（写进日志/报告，可逐条核对） */
  source: string;
  /** 官方怪组条目数（怪种数） */
  roster: number;
  bossCount: number;
  /** 该图应刷小怪总只数 */
  total: number;
  /** 每个 Boss 的小怪数（按 Boss 点顺序；合计 = total） */
  perBoss: number[];
  /** 门禁用：最低的每 Boss 只数 */
  minPerBoss: number;
}

/** 同 resId 的秘境行（resId -> {mapId, monsterCount}）；同图 = 同一张物理场景。 */
let twinCache: Map<number, { mapId: string; monsterCount: number }> | null = null;
function twinByRes(resId: number): { mapId: string; monsterCount: number } | null {
  if (!twinCache) {
    twinCache = new Map();
    for (const m of loadMaps().values()) {
      if (!/^fmj/i.test(m.id)) continue;
      const row = fubenRow(m.id);
      if (!row || !(row.monsterCount > 0)) continue;
      // 同 resId 多张秘境时留 monsterCount 最大的（更接近整图容量）
      const prev = twinCache.get(m.resId);
      if (!prev || row.monsterCount > prev.monsterCount) twinCache.set(m.resId, { mapId: m.id, monsterCount: row.monsterCount });
    }
  }
  return twinCache.get(Number(resId)) ?? null;
}

/** ①② 的每 Boss 平均密度（由表实时算出，供 ③ 兜底用）。 */
let meanDensityCache: number | null = null;
export function dungeonMobMeanDensity(): number {
  if (meanDensityCache !== null) return meanDensityCache;
  let sum = 0;
  let n = 0;
  try {
    for (const m of loadMaps().values()) {
      if (!/^fmj/i.test(m.id)) continue;
      const row = fubenRow(m.id);
      if (!row || !(row.monsterCount > 0) || !(row.bossCount > 0)) continue;
      sum += row.monsterCount / row.bossCount;
      n++;
    }
  } catch { /* 缺表 */ }
  meanDensityCache = n ? Math.round((sum / n) * 100) / 100 : 7;
  return meanDensityCache;
}

/** 把 total 只小怪按 Boss 数均分（余数从前面的 Boss 起各 +1）。 */
function share(total: number, bossCount: number): number[] {
  const n = Math.max(1, Math.floor(bossCount) || 1);
  const t = Math.max(0, Math.floor(total) || 0);
  const base = Math.floor(t / n);
  const rem = t - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * 该图小怪密度的依据（详见文件头三层）。
 * bossCount = 实际 Boss 点位数（官方点位优先），rosterSize = 官方怪组条目数。
 */
export function dungeonMobBasis(mapId: string, bossCount: number, rosterSize: number): DungeonMobBasis {
  const id = String(mapId);
  const bosses = Math.max(1, Math.floor(bossCount) || 1);
  const roster = Math.max(0, Math.floor(rosterSize) || 0);
  // r5xx Batch 32：官服实测固定点位优先于一切均分（f1001：26 只小怪逐只点位，见 OFFICIAL_SPAWN_POINTS）。
  //   每 Boss 只数按「与官方 Boss 点真实距离 ≤7 格」统计真值（与 b20z 门禁同口径），**不**再 share() 均分；
  //   不在任何 Boss 7 格内的点位（中段走廊簇）只计入 total、不虚增 perBoss。查不到 Boss 锚时回退均分。
  const exact = OFFICIAL_SPAWN_POINTS[id];
  if (exact && exact.length) {
    const covered = new Set(exact.map((q) => q.tId)).size;
    const total = exact.length;
    // perBoss 在 dungeonMobPlan 里按真实锚点（≤7 格）回填；此处先给均分占位，避免零锚点调用方拿到空数组。
    const perBoss = share(total, bosses);
    return {
      mapId: id, tier: 'official-points',
      source: 'batch31 §2.2 官服实测固定点位（S2C_17 首见 x,y 逐只抄录，' + total + ' 只；perBoss 按真实 ≤7 格统计；怪种覆盖 ' + covered + '/' + roster + '）',
      roster, bossCount: bosses, total, perBoss, minPerBoss: Math.min(...perBoss),
    };
  }
  if (roster === 0) {
    return { mapId: id, tier: 'inferred', source: 'MonsterData 无该图怪组', roster: 0, bossCount: bosses, total: 0, perBoss: new Array(bosses).fill(0), minPerBoss: 0 };
  }
  const row = fubenRow(id);
  const own = Number(row?.monsterCount ?? 0) || 0;
  let total = 0;
  let tier: DungeonMobTier = 'inferred';
  let source = '';
  if (own > 0) {
    total = own;
    tier = 'table';
    source = 'FubenConfig.monsterCount=' + own;
  } else {
    const twin = twinByRes(Number(getMap(id)?.resId ?? 0));
    if (twin && twin.monsterCount > 0) {
      total = twin.monsterCount;
      tier = 'table-twin';
      source = 'FubenConfig[' + twin.mapId + '].monsterCount=' + twin.monsterCount + '（同 resId=' + Number(getMap(id)?.resId ?? 0) + '）';
    } else {
      const mean = dungeonMobMeanDensity();
      total = Math.round(mean * bosses);
      tier = 'inferred';
      source = '秘境平均密度 ' + mean + ' 只/Boss（' + bosses + ' Boss）';
    }
  }
  // 怪种不能丢：总量至少要覆盖官方怪组每一种（否则表里的怪种永远不出现）
  if (total < roster) total = roster;
  const perBoss = share(total, bosses);
  return { mapId: id, tier, source, roster, bossCount: bosses, total, perBoss, minPerBoss: Math.min(...perBoss) };
}

export interface DungeonMobPoint { tId: string; x: number; y: number; respawnSec: number }

/** 一个 Boss 的点位与它周围的小怪（门禁按组核对「每个 boss 周边 >= 依据值」）。 */
export interface DungeonMobGroup { boss: { x: number; y: number }; mobs: DungeonMobPoint[] }
export interface DungeonMobPlan { basis: DungeonMobBasis; groups: DungeonMobGroup[]; pathPoints: DungeonMobPoint[]; points: DungeonMobPoint[] }

export interface DungeonPathPack {
  tId: string;
  x: number;
  y: number;
  count: number;
  evidence: string;
}

/**
 * r402 Batch 22a：官服录像实证的「Boss 之间路上小怪」点位（仅配置有官服实证的副本，无依据的不编造）。
 *   · f1012（监狱）：官服圣骑士-003.mp4 2:30–5:15 逐秒抽帧实证 5 群走廊怪：
 *       1) 入口(88,19)→Boss1(44,44)：72,36 拱门 6 只伊雷纳俘虏(Fb2020002) [2:36 segA_07]；
 *          63,35 走廊 6 只伊雷纳囚犯(Fb2020001) [2:37–2:38 segA_08..09]；
 *       2) Boss1(44,44)→Boss2(19,57)：31,49 走廊 6 只伊雷纳囚犯(Fb2020001) [3:08–3:09 segB_09..10]；
 *       3) Boss2(19,57)→Boss3(87,69)：70,56 走廊 6 只伊雷纳囚犯(Fb2020001) [3:46–3:47 segC_17..18]；
 *       4) Boss3(87,69)→Boss4(54,84)：69,77 走廊 5 只监狱暴徒(Fb2020003) [4:26–4:27 segD_12..13]。
 */
export const DUNGEON_PATH_PACKS: Readonly<Record<string, ReadonlyArray<DungeonPathPack>>> = {
  f1012: [
    { tId: 'Fb2020002', x: 72, y: 36, count: 6, evidence: '官服圣骑士-003.mp4 2:36 (73,32)拱门' },
    { tId: 'Fb2020001', x: 63, y: 35, count: 6, evidence: '官服圣骑士-003.mp4 2:37-2:38 (69,35)-(65,36)走廊' },
    { tId: 'Fb2020001', x: 31, y: 49, count: 6, evidence: '官服圣骑士-003.mp4 3:08-3:09 (34,51)-(30,53)走廊' },
    { tId: 'Fb2020001', x: 70, y: 56, count: 6, evidence: '官服圣骑士-003.mp4 3:46-3:47 (67,56)-(72,58)走廊' },
    { tId: 'Fb2020003', x: 69, y: 77, count: 5, evidence: '官服圣骑士-003.mp4 4:26-4:27 (74,77)-(70,78)走廊' },
  ],
};


/**
 * r5xx Batch 32：官服实测的「逐只固定点位」表（与 f1012 的 pack 环展开**形态不同**，故单独成表）：
 *   pack 是「簇心 + 只数」、落地时在簇心周围环展开（录像抽帧只给簇心量级）；
 *   本表是 S2C_17 首见帧的 (x,y) **逐只原样值**，落地时一字不改、不环展开、不绕 Boss 重排。
 *   证据：batch31 报告 /workspace/.tmp/batch31/report.md §2.2（帧文件
 *   captures/official/20261213-f1002/frames.jsonl，实际入图是 **f1001**「狱火裂隙」而非文件名暗示的 f1002；
 *   seq27511-30238）。Boss 参照点（official, S2C_321 seq27519）：Bs2001001(79,48) Bs2001002(88,25)
 *   Bs2001003(52,23) Bs2001004(26,44)——与我方 OFFICIAL_POINTS.f1001 一致，Boss 本体仍由
 *   dungeonBossPoints 放置，本表只管 26 只小怪。Boss 死后生成的宝箱点（82,47）(88,25)(54,19)(32,46)
 *   **不是刷怪点**，严禁当怪刷（batch31 §2.2 注）。
 */
export interface DungeonExactPoint {
  tId: string;
  x: number;
  y: number;
  evidence: string;
}

export const OFFICIAL_SPAWN_POINTS: Readonly<Record<string, ReadonlyArray<DungeonExactPoint>>> = {
  f1001: [
    { tId: 'Fb2001005', x: 98, y: 34, evidence: 'batch31 §2.2 seq27512 入口段' },
    { tId: 'Fb2001005', x: 100, y: 33, evidence: 'batch31 §2.2 seq27513 入口段' },
    { tId: 'Fb2001005', x: 100, y: 35, evidence: 'batch31 §2.2 seq27514 入口段' },
    { tId: 'Fb2001009', x: 84, y: 24, evidence: 'batch31 §2.2 seq27515 Boss2周边' },
    { tId: 'Fb2001009', x: 86, y: 25, evidence: 'batch31 §2.2 seq27516 Boss2周边' },
    { tId: 'Fb2001009', x: 88, y: 27, evidence: 'batch31 §2.2 seq27517 Boss2周边' },
    { tId: 'Fb2001009', x: 84, y: 22, evidence: 'batch31 §2.2 seq27518 Boss2周边' },
    { tId: 'Fb2001006', x: 86, y: 50, evidence: 'batch31 §2.2 seq27595 Boss1东北侧' },
    { tId: 'Fb2001006', x: 78, y: 43, evidence: 'batch31 §2.2 seq27726 Boss1周边' },
    { tId: 'Fb2001008', x: 74, y: 32, evidence: 'batch31 §2.2 seq27725 Boss1周边' },
    { tId: 'Fb2001008', x: 76, y: 31, evidence: 'batch31 §2.2 seq27725 Boss1周边' },
    { tId: 'Fb2001006', x: 74, y: 49, evidence: 'batch31 §2.2 seq27726 Boss1周边' },
    { tId: 'Fb2001009', x: 60, y: 28, evidence: 'batch31 §2.2 seq27756 中段簇' },
    { tId: 'Fb2001009', x: 59, y: 17, evidence: 'batch31 §2.2 seq27756 中段簇' },
    { tId: 'Fb2001007', x: 67, y: 36, evidence: 'batch31 §2.2 seq27757 中段簇' },
    { tId: 'Fb2001007', x: 69, y: 35, evidence: 'batch31 §2.2 seq27757 中段簇' },
    { tId: 'Fb2001009', x: 44, y: 27, evidence: 'batch31 §2.2 seq28706 Boss3周边' },
    { tId: 'Fb2001009', x: 45, y: 18, evidence: 'batch31 §2.2 seq28706 Boss3周边' },
    { tId: 'Fb2001010', x: 26, y: 23, evidence: 'batch31 §2.2 seq30226 Boss3→Boss4走廊' },
    { tId: 'Fb2001010', x: 24, y: 23, evidence: 'batch31 §2.2 seq30226 Boss3→Boss4走廊' },
    { tId: 'Fb2001010', x: 19, y: 23, evidence: 'batch31 §2.2 seq30238 Boss3→Boss4走廊' },
    { tId: 'Fb2001010', x: 19, y: 34, evidence: 'batch31 §2.2 seq30237 Boss4周边' },
    { tId: 'Fb2001010', x: 20, y: 37, evidence: 'batch31 §2.2 seq30237 Boss4周边' },
    { tId: 'Fb2001010', x: 24, y: 38, evidence: 'batch31 §2.2 seq30233 Boss4周边' },
    { tId: 'Fb2001011', x: 24, y: 40, evidence: 'batch31 §2.2 seq30225 Boss4周边' },
    { tId: 'Fb2001011', x: 22, y: 41, evidence: 'batch31 §2.2 seq30237 Boss4周边' },
  ],
};
function placePackAround(
  pack: DungeonPathPack,
  used: Set<string>,
  ex: number,
  ey: number,
): DungeonMobPoint[] {
  const out: DungeonMobPoint[] = [];
  const cx = Math.round(pack.x);
  const cy = Math.round(pack.y);
  const offsets: Array<[number, number]> = [[0, 0]];
  for (let r = 1; r <= 4; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r) offsets.push([dx, dy]);
      }
    }
  }
  for (const [dx, dy] of offsets) {
    if (out.length >= pack.count) break;
    const px = cx + dx;
    const py = cy + dy;
    const key = px + ',' + py;
    if (used.has(key)) continue;
    if (Math.hypot(px - ex, py - ey) < 4) continue;
    used.add(key);
    out.push({ tId: pack.tId, x: px, y: py, respawnSec: 0 });
  }
  return out;
}

/** 入口净空（格）：先按 8 试（20A 的红线口径），再退 6 / 4，保证不掉怪。 */
const ENTRANCE_CLEARANCE = [8, 6, 4];

/**
 * 在 Boss 官方点位周围「成群」铺小怪（依据见 dungeonMobBasis）。
 * 规则：
 *   · 每个 Boss 分到 basis.perBoss[i] 只，绕自身按等角距（黄金角偏移避免同相位）铺在 3~5 格外环；
 *   · 同一格只允许一只、且不压在 Boss 点位上（Boss 格自己先占；20B 的历史毛病）；
 *   · 离入口先按 8 格净空，放不下再退 6/4（20A 的「入口秒杀」历史毛病）。
 */
export function dungeonMobPlan(
  mapId: string,
  anchors: ReadonlyArray<{ x: number; y: number }>,
  entrance: { x: number; y: number },
): DungeonMobPlan {
  const roster = dungeonMobRoster(mapId);
  const pts = anchors.filter((a) => Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.y)));
  const basis = dungeonMobBasis(mapId, pts.length, roster.length);
  const groups: DungeonMobGroup[] = [];
  const pathPoints: DungeonMobPoint[] = [];
  const points: DungeonMobPoint[] = [];
  if (!roster.length || !pts.length) return { basis, groups, pathPoints, points };

  const used = new Set<string>();
  for (const a of pts) used.add(Math.round(Number(a.x)) + ',' + Math.round(Number(a.y)));
  // r5xx Batch 32：官服实测固定点位图（f1001）——逐只原样落地，不走 Boss 环均分、不环展开。
  //   pathPoints 装全表（26 只即整图小怪真值）；groups 按最近 Boss（≤7 格）分桶仅供结构核对。
  const exactPts = OFFICIAL_SPAWN_POINTS[String(mapId)] ?? [];
  if (exactPts.length) {
    for (let b = 0; b < pts.length; b++) {
      groups.push({ boss: { x: Math.round(Number(pts[b].x)), y: Math.round(Number(pts[b].y)) }, mobs: [] });
    }
    for (const q of exactPts) {
      const pt: DungeonMobPoint = { tId: q.tId, x: Math.round(Number(q.x)), y: Math.round(Number(q.y)), respawnSec: 0 };
      used.add(pt.x + ',' + pt.y);
      pathPoints.push(pt);
      points.push(pt);
      let best = -1;
      let bestD = Infinity;
      for (let b = 0; b < pts.length; b++) {
        const dd = Math.hypot(pt.x - Number(pts[b].x), pt.y - Number(pts[b].y));
        if (dd < bestD) { bestD = dd; best = b; }
      }
      if (best >= 0 && bestD <= 7) groups[best].mobs.push(pt);
    }
    basis.perBoss = pts.map((a) => points.filter((p) => Math.hypot(p.x - Number(a.x), p.y - Number(a.y)) <= 7).length);
    basis.minPerBoss = Math.min(...basis.perBoss);
    return { basis, groups, pathPoints, points };
  }
  const ex = Number(entrance.x) || 0;
  const ey = Number(entrance.y) || 0;
  let seq = 0;
  for (let b = 0; b < pts.length; b++) {
    const bx = Math.round(Number(pts[b].x));
    const by = Math.round(Number(pts[b].y));
    const want = basis.perBoss[b] ?? 0;
    const group: DungeonMobGroup = { boss: { x: bx, y: by }, mobs: [] };
    for (let k = 0; k < want; k++) {
      const baseAng = (k / Math.max(1, want)) * Math.PI * 2 + b * 0.618;
      let placed: { x: number; y: number } | null = null;
      for (const clearance of ENTRANCE_CLEARANCE) {
        for (let t = 0; t < 24; t++) {
          const ang = baseAng + t * (Math.PI / 12);
          const rad = 3 + ((k + t) % 3);
          const px = Math.round(bx + Math.cos(ang) * rad);
          const py = Math.round(by + Math.sin(ang) * rad);
          const key = px + ',' + py;
          if (used.has(key)) continue;
          if (Math.hypot(px - ex, py - ey) < clearance) continue;
          placed = { x: px, y: py };
          break;
        }
        if (placed) break;
      }
      if (!placed) continue;
      used.add(placed.x + ',' + placed.y);
      const pt: DungeonMobPoint = { tId: roster[seq % roster.length].tId, x: placed.x, y: placed.y, respawnSec: 0 };
      seq++;
      group.mobs.push(pt);
      points.push(pt);
    }
    groups.push(group);
  }
  const packs = DUNGEON_PATH_PACKS[String(mapId)] ?? [];
  for (const pack of packs) {
    for (const pt of placePackAround(pack, used, ex, ey)) {
      pathPoints.push(pt);
      points.push(pt);
    }
  }
  return { basis, groups, pathPoints, points };
}

/** 兼容旧调用：铺点结果（扁平）。 */
export function dungeonMobPoints(
  mapId: string,
  anchors: ReadonlyArray<{ x: number; y: number }>,
  entrance: { x: number; y: number },
): DungeonMobPoint[] {
  return dungeonMobPlan(mapId, anchors, entrance).points;
}

/** 该副本应刷的小怪总只数（依据口径见文件头；rosterSize 只用于「怪种不能丢」的下限）。 */
export function dungeonMobCount(mapId: string, rosterSize: number): number {
  // r5xx Batch 32：官服实测固定点位图以点位表为准（f1001 = 26 只小怪，不再吃 fmj1001 的 monsterCount=30 均分）。
  const exactCount = OFFICIAL_SPAWN_POINTS[String(mapId)]?.length ?? 0;
  if (exactCount > 0) return rosterSize > 0 ? exactCount : exactCount;
  const row = fubenRow(String(mapId));
  const own = Number(row?.monsterCount ?? 0) || 0;
  if (own > 0 && rosterSize > 0) return own;
  if (rosterSize <= 0) return 0;
  const twin = twinByRes(Number(getMap(String(mapId))?.resId ?? 0));
  if (twin) return Math.max(rosterSize, twin.monsterCount);
  return Math.max(rosterSize, Math.round(dungeonMobMeanDensity() * Math.max(1, Number(row?.bossCount ?? 0) || 1)));
}
