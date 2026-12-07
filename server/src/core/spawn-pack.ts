/**
 * r361 Batch 18A（P0-a）：官方推荐点位「每点一簇 N 只」。
 *
 * 问题（17A 诊断，/workspace/.tmp/b17a/report.md）：m1001 走 OFFICIAL_POINTS 静态点位，
 *   6 个点位 × 每点 1 只，最近两点相距 12.37 格 > 客户端屏宽 11 格 ⇒ 同屏恒 1 只（42 个采样点
 *   min=max=1）。官服 m1003 实测：单波同种怪**众数 5 只**（29/95 波，P90=6），同簇最近邻中位
 *   1.0 格、占地约 4×2 格。所以「点位」在官服是**簇心**，不是一个怪位。
 *
 * 本模块只做几何展开（纯函数，便于单测）：给定官方点位与每点只数，返回簇内逐只的格子坐标。
 * 约束：
 *   ① 偏移全整数格、顺序固定 ⇒ spawnForMap 多次调用（进图链路会触发 2~3 次）得到同一批坐标，
 *      `M<300000+i>` 的合成 id 才稳定（17A 报告 §5 的 P0-a 风险项）。
 *   ② 簇内不重叠（本仓库没有寻路/可走格体系：grep walkable|canWalk|passable 零命中，见
 *      modules/fuben_room/fubenflow.ts:37，所以这里只能保证「不重叠 + 不越出生点净空」）。
 *   ③ 出生点净空（SPAWN_CLEARANCE）：点位本身已过净空；簇内成员若被抖动推进净空圈，
 *      镜像到反方向（点距 ≥ 净空 ⇒ 镜像后距离 ≥ 点距，必在圈外）。
 */
import type { SpawnPoint } from './types.ts';

/** 簇内偏移上限（格）：官服同簇占地 4×2 格、最近邻中位 1 格 ⇒ ±2 足够覆盖一簇 5 只。 */
const PACK_MAX_RADIUS = 2;

/** 3×3（含中心）→ 半径 2 的 16 格环，顺序固定：先近后远、同环按 (dy,dx) 字典序。 */
export function officialPackOffsets(n: number): Array<readonly [number, number]> {
  const out: Array<readonly [number, number]> = [[0, 0]];
  for (let rad = 1; rad <= PACK_MAX_RADIUS; rad += 1) {
    for (let dy = -rad; dy <= rad; dy += 1) {
      for (let dx = -rad; dx <= rad; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
        out.push([dx, dy]);
      }
    }
  }
  const want = Math.max(1, Math.min(out.length, Math.floor(n)));
  return out.slice(0, want);
}

export interface OfficialPackOptions {
  /** 每个点位生成几只（默认 5 = 官服单波众数） */
  pack?: number;
  /** 出生点净空半径（格）；不传 = 不做净空镜像 */
  clearance?: number;
  spawnX?: number;
  spawnY?: number;
  /** 死亡后重生秒数（默认 6 = OFFICIAL_RESPAWN_SEC） */
  respawnSec?: number;
  /**
   * r383 Batch 20B：**每点位只数**按 tid 取值（覆盖 pack）。
   * 普通怪沿用 18A 的一簇 pack；精英/悬赏/BOSS 由 core/monster-class.pointCountFor 给 1
   * （官服 S2C_17 全量普查：非普通怪同帧最大只数恒 1，0 例外）。
   */
  countOf?: (tId: string) => number;
}

/**
 * 把官方点位展开成「每点一簇 N 只」。返回顺序 = 点位顺序 × 簇内偏移顺序（稳定、可复现）。
 * 只返回 SpawnPoint 的四个字段（不夹带额外字段，便于直接赋给 spawnForMap 的 pts）。
 */
export function expandOfficialPack(
  points: ReadonlyArray<{ tId: string; x: number; y: number }>,
  opts: OfficialPackOptions = {},
): SpawnPoint[] {
  const pack = Math.max(1, Math.floor(Number(opts.pack ?? 5)));
  const clear = Number(opts.clearance ?? 0);
  const sx = Number(opts.spawnX ?? NaN);
  const sy = Number(opts.spawnY ?? NaN);
  const respawnSec = Number(opts.respawnSec ?? 6);
  const hasSpawn = Number.isFinite(sx) && Number.isFinite(sy);
  const out: SpawnPoint[] = [];
  for (const pt of points) {
    const bx = Math.round(Number(pt.x));
    const by = Math.round(Number(pt.y));
    // r383 Batch 20B：本点位只数（非普通怪恒 1）
    const n = opts.countOf ? Math.max(1, Math.floor(Number(opts.countOf(String(pt.tId))) || 1)) : pack;
    const offsets = officialPackOffsets(n);
    const used = new Set<string>();
    for (const [ox, oy] of offsets) {
      let x = bx + ox;
      let y = by + oy;
      // 出生点净空：镜像到点位另一侧（点位本身已过净空 ⇒ 镜像后必在圈外）
      if (hasSpawn && clear > 0 && Math.hypot(x - sx, y - sy) < clear) {
        x = bx - ox;
        y = by - oy;
      }
      // 簇内不重叠：碰撞时按固定顺序找最近空格（最多 8 次，实际只在镜像后偶发）
      if (used.has(x + ',' + y)) {
        const tries: Array<readonly [number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
        for (const [tx, ty] of tries) {
          if (used.has((x + tx) + ',' + (y + ty))) continue;
          x += tx;
          y += ty;
          break;
        }
      }
      used.add(x + ',' + y);
      out.push({ tId: String(pt.tId), x, y, respawnSec });
    }
  }
  return out;
}
