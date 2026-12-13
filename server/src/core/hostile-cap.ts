/**
 * r367 Batch 18L（P0）：还手之后「不再被一群怪围死」的出手名额内核。
 *
 * 问题（18I 诊断，/workspace/.tmp/b18i/report.md §2.1/§2.2）：18F 的 `AGGRO_MAX_HOSTILE=2` 只约束
 * 「没被玩家打过的怪」，而 `provokedUntil` 一写就是 HATE_MS(30s) ⇒ 玩家每 3.05s 自动普攻一次就把
 * 一只怪写成「豁免封顶」，30 秒内豁免集合稳定在 3~8 只 ⇒ 真机实测同时出手 4.0 只，47 秒挨 94 下
 * （282 伤害）> 243 血 ⇒ lv1 被围死。官服 001 同段：血量 ≥93%、贴身 2 只、中心距 1.78 格。
 *
 * 修法（本文件只放纯判定，便于 node:test 钉死；接线在 index.ts 的 sceneStep）：
 *   ① 封顶对 provoked **同样生效** —— 只有「玩家当前目标」（最近一次直接攻击的那只，窗口与 provoked
 *      同长）可以突破 `AGGRO_MAX_HOSTILE`，所以总出手数 ≤ cap + 1；其余被波及的怪排队原地。
 *   ② provoked 窗口从 HATE_MS(30s) 缩到 `PROVOKED_MS`（3s，官服无直接证据，见 combat-consts 的标注）。
 *   ③ 重生/贴身落点的最小中心距 `MIN_PAIR_DIST`（1.5 格；官服 lv1 段实测 1.78 格）。
 *
 * 为什么「目标 +1」而不是「provoked 全豁免」：官服四份抓包里单秒同时出手最多 4~5 只（18E §2.2），
 * 但那是「有技能、会走位」的玩家；lv1 新号只有一个自动普攻目标，能解释「第 3 只」的只有玩家自己
 * 正在打的那只（它必须能还手，否则普攻像在打空气）。第 4 只及以上没有任何官服证据 ⇒ 一律排队。
 */

/**
 * 本 tick 是否允许这只怪对 `ctx` 出手。
 *
 * 名额口径：`AGGRO_MAX_HOSTILE` 数的是**非目标**怪；玩家当前目标（`isFocus`）是**额外的一只**。
 * 所以总出手数 ≤ cap + 1（batch34：cap=4 ⇒ 5，batch31 §4.6 副本实测上限 5、野外旧样本 6），
 * 而「谁都不是目标」时总出手 ≤ cap。本判定只管同 tick 出手名额，不拦仇恨/追击（见 sceneStep 的 canHit/chasing 拆分）。
 * 为什么目标要额外算而不是从 cap 里扣：18I 真机是「玩家一边普攻、一边被 4 只围」，若目标从 cap 里扣，
 * 砍第 3 只时前两只里的某只会被踢出战斗 ⇒ 画面抽搐（18F 首跑实测过这种抖屏）。
 *
 * @param wildMap 野外图口径（AOI 环图 ∪ 官方点位图 ∪ 官方实例图）；副本/首领图不受封顶（传 false）。
 * @param used    该玩家本 tick 已经开打的**非目标**怪数（不含 isFocus 那只）。
 * @param isFocus 这只怪是否 = 玩家当前目标。
 * @param cap     AGGRO_MAX_HOSTILE。
 */
export function hostileAllowed(o: { wildMap: boolean; used: number; isFocus: boolean; cap: number }): boolean {
  if (!o.wildMap) return true;
  const used = Math.max(0, Number(o.used) || 0);
  const cap = Math.max(1, Number(o.cap) || 1);
  // 目标额外占一个名额（不消耗 cap）；其余怪严格 ≤ cap ⇒ 总出手 ≤ cap + 1。
  if (o.isFocus) return true;
  return used < cap;
}

/**
 * 玩家当前目标是否还有效（最近一次直接攻击的那只 + `PROVOKED_MS` 窗口）。
 * 客户端自动普攻间隔 3.05s（18I §2.1 实测），窗口 3s ⇒ 同一时刻最多一个目标，且偶尔空窗。
 */
export function focusStillLive(focusAt: number | undefined, now: number, windowMs: number): boolean {
  const at = Number(focusAt ?? 0);
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at <= Math.max(0, Number(windowMs) || 0);
}

/** 两只怪的中心距是否满足最小间距（格）。官服 lv1 段贴身两只实测 1.78 格。 */
export function spacingOk(ax: number, ay: number, bx: number, by: number, minSep: number): boolean {
  return Math.hypot(ax - bx, ay - by) >= Math.max(0, Number(minSep) || 0) - 1e-9;
}

/** 一组落点里，「到最近邻的中心距」的最小值（探针/单测共用口径，0 表示没有邻居）。 */
export function minPairDist(points: ReadonlyArray<{ x: number; y: number }>): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const d = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      if (d < best) best = d;
    }
  }
  return Number.isFinite(best) ? best : 0;
}
