/**
 * r362 Batch 18F（P0）：怪物「不叠格 / 不长途扑人 / 有牵引绳」的几何与节奏内核。
 *
 * 问题（18E 诊断，/workspace/.tmp/b18e/report.md §1）：18A 把官方点位改成「每点一簇 5 只」之后，
 *   ① `AGGRO_MAX_HOSTILE=2` 的封顶被 `aoi &&` 门控掉 —— 官方点位图（m1001/m1002/m1004…）与官方实例图
 *      （m1003/m1005）都 `aoi=false` ⇒ 封顶是死代码，5 只同时索敌；
 *   ② 追击落点 = `round(怪物 + 单位向量×step)`，**没有任何格子占用检查** ⇒ 5 只从同一簇算出的落点
 *      收敛到同一格（实测 t=6.49s 时 (28,10)×3 + (29,10)×2），进 1.6 格攻击圈后原地站桩不再散开。
 *
 * 官服对照（同报告 §2，4 份抓包 481+4759+149 个怪物出手帧）：
 *   · 出手时相对玩家的格子偏移共 16 种，高频 (1,2)(-1,2)(1,0)(2,0)(-1,0)(1,1)(0,1)(0,2)，
 *     与玩家同格 (0,0) 只占 8.3%~20% ⇒ 官服是「围一圈」，不是「叠一格」；
 *   · 贴身（d≤2.5 格）同格对数：1902 0/298、s1 27/780、c1 2/116 ⇒ 同格率 0~3.5%、单格最多 2；
 *   · 未仇恨怪的持续追击样本 **0**，离家位移 p90 3.6~4.2 格、93%/75%/100% 的怪 ≤4 格；
 *   · 同一只怪相邻两次位移中位间隔 8.4/8.4/8.0s、单次位移中位 2.24 格（p90 4 格）。
 *
 * 本模块只放纯函数（无 Ctx / 无 IO），便于 node:test 直接钉住；index.ts 只做接线。
 * 所有距离都按**玩家真实浮点坐标**算，不按 round(玩家)：玩家常站在 x.5 上，按整格算会把
 * 环上的可用格算少，还会挑出「看着在环上、实际够不着」的格子。
 */

export interface Cell { x: number; y: number }

/**
 * 官服出手帧的格子偏移（§2.2 实测 16 种，按 20261124-s1 的频次降序）。
 * 贴身站定时优先占这些格：与官服同分布，既避免叠格又不像「随便找个格」。
 */
export const OFFICIAL_ATTACK_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 2], [-1, 2], [1, 0], [2, 0], [-1, 0], [1, 1], [0, 1], [0, 2],
  [0, 0], [2, 1], [1, -1], [0, -1], [1, -2], [0, -2], [2, -1], [-2, 0],
];

const key = (x: number, y: number): string => x + ',' + y;

/**
 * 占格表：一格一个主人（owner = 怪物 id）。每 tick 新建，按处理顺序「先占先得」。
 *
 * 为什么用 owner 而不是 Set：同格的两只怪必须在**同一 tick 内**被发现（18E 实测 5 只收敛到 2 格）。
 * 若只记「这格被占过」，后来的那只把自己的格子当成「自己占的」⇒ 永远不动，叠格就锁死了。
 * 记 owner 后，「这格的主人不是我」才叫被占，后来者必须挪开。
 */
export class CellClaims {
  private readonly byScope = new Map<string, Map<string, string>>();

  private cells(scope: string): Map<string, string> {
    let m = this.byScope.get(scope);
    if (!m) { m = new Map<string, string>(); this.byScope.set(scope, m); }
    return m;
  }

  ownerOf(scope: string, x: number, y: number): string | undefined {
    return this.cells(scope).get(key(x, y));
  }

  /** 这格是否被**别的怪**占着（owner 相同 = 自己的格子，不算被占）。 */
  takenByOther(scope: string, x: number, y: number, owner: string): boolean {
    const o = this.ownerOf(scope, x, y);
    return !!o && o !== owner;
  }

  /** 占一格；已被别的怪占着时返回 false 且不改写（调用方应换格）。 */
  claim(scope: string, x: number, y: number, owner: string): boolean {
    const cells = this.cells(scope);
    const cur = cells.get(key(x, y));
    if (cur && cur !== owner) return false;
    cells.set(key(x, y), owner);
    return true;
  }

  /** 释放（怪离开这格时调用；每 tick 新建，主要为单测与「移动后腾出旧格」）。 */
  release(scope: string, x: number, y: number, owner?: string): void {
    const cells = this.cells(scope);
    const cur = cells.get(key(x, y));
    if (cur === undefined) return;
    if (owner !== undefined && cur !== owner) return;
    cells.delete(key(x, y));
  }

  size(scope: string): number { return this.cells(scope).size; }
}

export interface RingPickOptions {
  /** 期望落点；可用就直接用它（不改变既有追击手感） */
  want: Cell;
  /** 玩家真实（浮点）坐标：到玩家的距离一律按它算 */
  player: { x: number; y: number };
  /** 候选格到玩家的距离区间（格，含端点） */
  minDist: number;
  maxDist: number;
  claims: CellClaims;
  scope: string;
  /** 本怪 id（占格表里的 owner） */
  owner: string;
  /** 扫描中心；默认 = round(玩家)。追击时传 want，避免把远处的怪吸到玩家身边 */
  scan?: Cell;
  /** 出生点与牵引绳半径：传了就要求候选格离家 ≤ maxHomeDist（防止「一步跨出绳外」） */
  home?: Cell;
  maxHomeDist?: number;
  /**
   * r367 Batch 18L（P1）：最小中心距（格）。传了就要求候选格到**已占格**的距离 ≥ 这个值 ——
   * 官服 lv1 段两只年长鼠人精灵中心距 106.6px = 1.78 格，本服 18I 真机只有 0.57~0.60 格（挤成一团）。
   * 只用占格表（整数格）做不到「≥1.5 格」：相邻格中心距恒 1.0，所以这里按**浮点中心**过滤。
   */
  minSep?: number;
  /** 与 minSep 配套：参与「最小中心距」判定的已占格坐标（调用方传本 tick 已落位的怪） */
  occupied?: ReadonlyArray<Cell>;
}

/**
 * 选一个「没被别的怪占、且到玩家距离在环内」的落点。
 *
 * 顺序：① 期望格可用就用它；
 *      ② 否则扫 scan 周围 ±3 格，按「离期望格近（切比雪夫）→ 官服高频偏移序 → 字典序」排序；
 *      ③ 全被占返回 null（调用方原地不动 —— 宁可不动也不叠格）。
 * 排序不含 Math.random ⇒ 单测可复现；同一 tick 内先到的怪占好位、后到的顺延到次近格。
 */
export function pickFreeCell(o: RingPickOptions): Cell | null {
  const { want, player, minDist, maxDist, claims, scope, owner } = o;
  const home = o.home;
  const maxHome = o.maxHomeDist ?? Infinity;
  // r367 Batch 18L（P1）：最小中心距。整数格落点做不到 ≥1.5 格（相邻格恒 1.0），所以按浮点中心过滤；
  // 候选格的中心 = (x, y)（服务端怪坐标就是格心，客户端按格心渲染精灵中心），与 occupied 逐个比。
  const minSep = Math.max(0, Number(o.minSep ?? 0));
  const occupied = o.occupied ?? [];
  const spacedOk = (x: number, y: number): boolean => {
    if (!minSep || !occupied.length) return true;
    for (const c of occupied) {
      if (Math.hypot(x - c.x, y - c.y) < minSep - 1e-9) return false;
    }
    return true;
  };
  const okDist = (x: number, y: number): boolean => {
    const d = Math.hypot(x - player.x, y - player.y);
    if (d < minDist - 1e-9 || d > maxDist + 1e-9) return false;
    // 牵引绳硬约束：一步不许跨出绳外（否则 6 格绳实际能走到 6+stepLen，官服最大 7.1 就是这么来的）
    if (home && Math.hypot(x - home.x, y - home.y) > maxHome + 1e-9) return false;
    return spacedOk(x, y);
  };
  const free = (x: number, y: number): boolean => !claims.takenByOther(scope, x, y, owner);
  if (okDist(want.x, want.y) && free(want.x, want.y)) return { x: want.x, y: want.y };
  const officialRank = new Map<string, number>();
  OFFICIAL_ATTACK_OFFSETS.forEach(([dx, dy], i) => officialRank.set(key(dx, dy), i));
  const pcx = Math.round(player.x);
  const pcy = Math.round(player.y);
  const sx = Math.round(o.scan ? o.scan.x : player.x);
  const sy = Math.round(o.scan ? o.scan.y : player.y);
  const cands: Array<{ x: number; y: number; rank: number; cheat: number }> = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const x = sx + dx;
      const y = sy + dy;
      if (!okDist(x, y)) continue;
      if (!free(x, y)) continue;
      cands.push({
        x, y,
        rank: officialRank.get(key(x - pcx, y - pcy)) ?? 100 + Math.max(Math.abs(dx), Math.abs(dy)),
        cheat: Math.max(Math.abs(x - want.x), Math.abs(y - want.y)),
      });
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => (a.cheat - b.cheat) || (a.rank - b.rank) || (a.x - b.x) || (a.y - b.y));
  return { x: cands[0].x, y: cands[0].y };
}

/**
 * 追击单步落点（未贴身时）。
 *
 * 节流与步长**不动**（仍是 r311 的 2s/帧 + moveSpeed 折算的 1~3 格）：本批只解决「往哪落」，
 * 避免动到攻击/仇恨时序（18E §4 P1-2 的「按 moveSpeed 收」缺逐怪官服样本，留待后续）。
 * 唯一改动：落点必须过占格检查 —— 目标格被别的怪占着时，改到「离期望格最近的空格」。
 */
export function chaseCell(o: {
  from: Cell;
  player: { x: number; y: number };
  stepLen: number;
  claims: CellClaims;
  scope: string;
  owner: string;
  /** 牵引绳：传了就把落点限制在「离家 ≤ maxHomeDist」内 */
  home?: Cell;
  maxHomeDist?: number;
  /** r367 Batch 18L（P1）：最小中心距与已占位（见 pickFreeCell 的同名字段） */
  minSep?: number;
  occupied?: ReadonlyArray<Cell>;
}): Cell | null {
  const { from, player, stepLen, claims, scope, owner } = o;
  const dx = player.x - from.x;
  const dy = player.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= 1e-6) return null;
  const step = Math.min(stepLen, Math.ceil(dist));
  const want = { x: Math.round(from.x + (dx / dist) * step), y: Math.round(from.y + (dy / dist) * step) };
  return pickFreeCell({
    want, player, minDist: 0, maxDist: Infinity, claims, scope, owner, scan: want,
    home: o.home, maxHomeDist: o.maxHomeDist, minSep: o.minSep, occupied: o.occupied,
  });
}

/**
 * 贴身站定：进 ATTACK_RANGE 之后不再「原地站桩」，而是**在攻击圈内的空格上站定**。
 *
 * 官服依据（18E §2.2）：出手帧的格子偏移 16 种、同格只占 8.3%；贴身同格率 0~3.5%、单格最多 2。
 * 环取 [0, ATTACK_RANGE=1.6]：上界 1.6 保证站定后仍够得着（官服环半径到 2.2，本服 ATTACK_RANGE
 * 只有 1.6，站到 2.2 就永远打不到人）。下界 0 —— 与玩家同格在官服占 8.3%，不必强行排除；
 * 「怪与怪同格」由占格表（claims）保证，与玩家同格不冲突。
 * 玩家站 x.5 时这圈恰好是 18E §4 点名的 12 个格（27,10 / 27,11 / 28,9 / 28,10 / 28,11 / 28,12 /
 * 29,9 / 29,10 / 29,11 / 29,12 / 30,10 / 30,11），一簇 5 只绰绰有余。
 * 已在环内且没被占 ⇒ 原地站定（返回 null，调用方不发帧）。
 */
export function holdCell(o: {
  from: Cell;
  player: { x: number; y: number };
  claims: CellClaims;
  scope: string;
  owner: string;
  maxDist: number;
  minDist?: number;
  /** r367 Batch 18L（P1）：最小中心距与已占位（见 pickFreeCell 的同名字段） */
  minSep?: number;
  occupied?: ReadonlyArray<Cell>;
}): Cell | null {
  const { from, player, claims, scope, owner, maxDist } = o;
  const minDist = o.minDist ?? 0;
  const minSep = Math.max(0, Number(o.minSep ?? 0));
  const occupied = o.occupied ?? [];
  const spaced = (x: number, y: number): boolean => {
    if (!minSep || !occupied.length) return true;
    for (const c of occupied) if (Math.hypot(x - c.x, y - c.y) < minSep - 1e-9) return false;
    return true;
  };
  const d = Math.hypot(from.x - player.x, from.y - player.y);
  // 已在攻击环内、这格没被别的怪占着、且离同伴够远 ⇒ 站定不动
  if (d >= minDist - 1e-9 && d <= maxDist + 1e-9 && !claims.takenByOther(scope, from.x, from.y, owner) && spaced(from.x, from.y)) return null;
  // 期望格 = 朝玩家方向走一格（与旧「贴上去」的手感一致），再由 pickFreeCell 找环内空格
  const dx = player.x - from.x;
  const dy = player.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const want = { x: Math.round(from.x + dx / len), y: Math.round(from.y + dy / len) };
  return pickFreeCell({ want, player, minDist, maxDist, claims, scope, owner, scan: { x: Math.round(player.x), y: Math.round(player.y) }, minSep, occupied });
}

/**
 * 旧「牵引绳距离」判定（batch34 已废除，不再接入 sceneStep）：batch31 §4.2 官服 Boss4 追出 14.14 格后
 * 寻路回巢、无 6 格硬脱战。本函数保留仅为旧探针/夹具兼容（b18f），新代码不要再用它做脱战触发。
 */
export function beyondLeash(m: Cell, home: Cell, leash: number): boolean {
  return Math.hypot(m.x - home.x, m.y - home.y) > leash;
}

/** 未仇恨游走单步（官服单次位移中位 2.24 格、p90 4 格 ⇒ 1~3 格、众数 2）。 */
export function patrolStep(rand: () => number = Math.random): number {
  const r = rand();
  return r < 0.3 ? 1 : r < 0.8 ? 2 : 3;
}

/** 未仇恨游走间隔（ms）：官服 p25 7051 / med 8368 / p75 9406 ⇒ 8000 ± 1500。 */
export function patrolDelayMs(rand: () => number = Math.random): number {
  return Math.round(8000 + (rand() - 0.5) * 3000);
}
