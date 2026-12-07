/**
 * r369 Batch 18U（P0）：任务目标怪按 **TaskData.docmd 坐标** 补一簇。
 *
 * 问题（用户 08:32 真机截图 + Muse 核代码）：主线 TM1001007「盗贼兄弟会」目标 Mb1001006×3，
 *   寻路 docmd = `killmonster,m1001,70,13`，玩家到了 (70,13) **一只盗贼都没有**。
 *   根因在 15C 的 ensureQuestTargets：判据是「**全图任意位置**已有同 tid 的怪就不补刷」——
 *   Mb1001006 在官方挂机点 (82,33) 有 5 只（TuiJianGuaJiData:100106，距 (70,13) 23.3 格），
 *   于是 (70,13) 永远不补。15C 当年对 Mb1001007 生效，只是因为那只怪**全图没有点位**。
 *
 * 本模块只做纯几何决策（便于单测）：给定「本图保留下来的官方点位」与任务表行，
 * 找出「任务 docmd 点周围 QUEST_VISIBLE_HALF(6) 格内没有任何目标 tid 点位」的任务，
 * 在 docmd 坐标补一簇（每簇 OFFICIAL_PACK 只，沿用 18A expandOfficialPack 的偏移序）。
 * 约束：
 *   ① 只在**官方推荐点位图**（OFFICIAL_POINTS 非空且未被官方实例表清空）里生效 ⇒ m1003/m1005
 *      （官方实例表图）一个字节都不动，回放 4/4 的原 id/原坐标不受影响。
 *   ② 挂机点那簇**保留**（不在原有簇上做减法），只追加 docmd 处的新簇。
 *   ③ 展开是纯函数、偏移固定、任务表顺序固定 ⇒ 坐标与 pts 序号（`M<300000+i>`）在多次
 *      spawnForMap 调用间稳定（与 18A 同一条不变式）。
 *   ④ 目标 tid 在 MonsterData 里必须存在（由调用方过滤），本模块不读表。
 */
import { expandOfficialPack } from './spawn-pack.ts';
import type { SpawnPoint } from './types.ts';

/**
 * 客户端屏宽一半（格）：b18a 单测用的真机可视范围是 ±5.5 格横 / ±6.5 格纵，这里取 6 作圆半径。
 * env 可覆盖（默认 6）：单测的**坏样本**把它调到 1e9 就等价于 15C 的旧判据「全图任意位置有同 tid」，
 * 于是 m1001 (70,13) 一簇都不补 ⇒ 屏内目标怪 0 只，「≥3」判据必须转红。
 */
export const QUEST_VISIBLE_HALF = (() => {
  const n = Number(process.env.QUEST_VISIBLE_HALF ?? 6);
  return Number.isFinite(n) && n >= 0 ? n : 6;
})();

export interface QuestTaskRow {
  id: string;
  /** TaskData.finishCondition（只认 F_KillMonsterByTid / F_KillMonRandomByTid） */
  cond: string;
  /** TaskData.finishConditionPars（`Mb1001006,3,1` / `Mb1001001#Mb1001002,3`） */
  pars: string;
  /** TaskData.docmd（`killmonster,<mapId>,<x>,<y>`） */
  docmd: string;
}

export interface KillDocmd { mapId: string; x: number; y: number }

/** 解析 TaskData.docmd 的 `killmonster,<mapId>,<x>,<y>`（其它形态一律 null，不猜）。 */
export function parseKillDocmd(docmd: string): KillDocmd | null {
  const hit = /^killmonster,([^,]+),(-?\d+),(-?\d+)$/.exec(String(docmd ?? '').trim());
  if (!hit) return null;
  return { mapId: String(hit[1]), x: Number(hit[2]), y: Number(hit[3]) };
}

/** 解析击杀条件的目标 tid 列表（`#` 分隔多只；非 kill 条件返回空数组）。 */
export function killTidsOf(cond: string, pars: string): string[] {
  if (cond !== 'F_KillMonsterByTid' && cond !== 'F_KillMonRandomByTid') return [];
  return String(pars ?? '').split(',')[0].split('#').map((s) => s.trim()).filter(Boolean);
}

export interface QuestCluster {
  /** 触发这条簇的任务 id（日志/报告用） */
  taskId: string;
  /** 需要补的怪 tid（该 docmd 点周围 6 格内一个点位都没有的那些） */
  tids: string[];
  x: number;
  y: number;
}

/**
 * 找出本图需要「在 docmd 坐标补一簇」的任务。纯几何，不读任何表。
 * @param mapId 目标图
 * @param points 本图**实际会刷出来**的官方点位（已过出生点净空过滤）
 * @param tasks TaskData 全量行（调用方传 loadTasks() 的投影）
 * @param half 判定半径（默认 QUEST_VISIBLE_HALF）
 */
export function questClustersFor(
  mapId: string,
  points: ReadonlyArray<{ tId: string; x: number; y: number }>,
  tasks: ReadonlyArray<QuestTaskRow>,
  half: number = QUEST_VISIBLE_HALF,
): QuestCluster[] {
  const mid = String(mapId);
  const seen = new Set<string>();
  const out: QuestCluster[] = [];
  for (const t of tasks) {
    const at = parseKillDocmd(t.docmd);
    if (!at || at.mapId !== mid) continue;
    const tids = killTidsOf(t.cond, t.pars);
    if (!tids.length) continue;
    const visible = (tid: string): boolean => points.some((p) => String(p.tId) === tid
      && Math.hypot(Number(p.x) - at.x, Number(p.y) - at.y) <= half);
    // 判据按**任务**而不是按 tid：多目标任务（`Mb1001001#Mb1001002,3`）只要屏内能见到其中一种，
    //   击杀进度就能推进 ⇒ 不补。这一条同时保证「群狼点 (18,11)」原样不动（那里 Mb1001002 在 4.5 格内）。
    if (tids.some(visible)) continue;
    const missing = tids.slice();
    // 同一点位只补一簇：多条任务共用同一 docmd 时，把缺的 tid 合并（如 m1009 的 (70,81)/(76,79) 各自独立）。
    const key = at.x + ',' + at.y;
    const hit = out.find((c) => c.x === at.x && c.y === at.y);
    if (hit) {
      for (const tid of missing) if (!hit.tids.includes(tid)) hit.tids.push(tid);
      continue;
    }
    if (seen.has(key + '|' + missing.join('#'))) continue;
    seen.add(key + '|' + missing.join('#'));
    out.push({ taskId: t.id, tids: missing.slice(), x: at.x, y: at.y });
  }
  return out;
}

export interface QuestClusterOptions {
  pack?: number;
  clearance?: number;
  spawnX?: number;
  spawnY?: number;
  respawnSec?: number;
  /**
   * r383 Batch 20B：每 tid 只数覆盖（普通怪一簇 pack，精英/悬赏/BOSS 恒 1）。
   * 18U 当年把 OFFICIAL_PACK(5) 一律套给任务目标，任务目标是 boss/悬赏时就成了「一群 boss」。
   */
  countOf?: (tId: string) => number;
}

/**
 * 把「补一簇」清单展开成 SpawnPoint（每簇每 tid OFFICIAL_PACK 只）。
 * 顺序 = 簇顺序 × tid 顺序 × 18A 偏移顺序 ⇒ 多次调用稳定。
 */
export function expandQuestClusters(
  clusters: ReadonlyArray<QuestCluster>,
  opts: QuestClusterOptions = {},
): SpawnPoint[] {
  const out: SpawnPoint[] = [];
  for (const c of clusters) {
    for (const tid of c.tids) {
      const pts = expandOfficialPack([{ tId: tid, x: c.x, y: c.y }], {
        pack: opts.pack,
        clearance: opts.clearance,
        spawnX: opts.spawnX,
        spawnY: opts.spawnY,
        respawnSec: opts.respawnSec,
        countOf: opts.countOf,
      });
      for (const p of pts) out.push(p);
    }
  }
  return out;
}
