/** 法力回复（官服 7.5%/s）的纯计算步进。
 *
 * r369 Batch 19E（P0，19C 根因）：旧实现把回蓝写在 playerTick 里，且是
 * `const baseAt = ctx.mpAt ?? now` —— **只读不写**。于是「首次结算时 mpAt 还没值」的连接
 * 每帧都拿 `baseAt === now` 去算 `steps = floor(0 / 1000) = 0`，永远进不了 `steps > 0` 分支，
 * 而唯一会写 mpAt 的另一处是 `else if (ctx.mp >= ctx.maxMp)`（要求满蓝）。
 * 死锁条件因此成立：登录后 2s 内放过一次技能（v01 实测 0.71s）⇒ 首个 tick 时 mp < maxMp
 * 且 mpAt 仍是 undefined ⇒ 4 分钟 70 帧普攻里 currMp 恒 0（19C 报告 §4.1/§4.3）。
 *
 * 修法：把「算一步」抽成纯函数，返回值里**一定带 mpAt**（无基线时 = now），调用方无条件回写。
 * 这样「首帧建立基线」是函数契约的一部分，而不是靠调用方碰巧满蓝。
 *
 * 口径与旧实现逐字一致（不改数值）：maxMp*0.075 取整、按游戏经过整秒数步进、
 * mpAt 只推进已结算的整秒（余量留给下一帧），满蓝时基线跟到 now。
 */

/** 官服回蓝速率：maxMp 的 7.5%/s（20261123-1902 / 20261124-s1 实测每约 1s +75，maxMp=1000）。 */
export const MP_REGEN_RATE = 0.075;

export interface MpRegenInput {
  mp: number;
  maxMp: number;
  /** 上次结算时刻；undefined/NaN 表示本连接还没建立基线（19C 的死锁输入）。 */
  mpAt?: number;
}

export interface MpRegenStep {
  /** 本次结算走过的整秒数；0 = 没有可结算的整秒（不是错误）。 */
  steps: number;
  /** 结算后的蓝量。 */
  mp: number;
  /** 结算后的基线时刻：**无基线时返回 now**，调用方必须无条件回写（否则 steps 恒 0）。 */
  mpAt: number;
  /** 每秒回复量（maxMp*7.5% 取整，至少 1）。 */
  perSec: number;
}

export function mpRegenStep(s: MpRegenInput, now: number, timeScale = 1): MpRegenStep {
  const scale = Number.isFinite(timeScale) && timeScale > 0 ? timeScale : 1;
  const maxMp = Number(s.maxMp) || 0;
  const mp = Number(s.mp) || 0;
  const perSec = Math.max(1, Math.round(maxMp * MP_REGEN_RATE));
  // 满蓝（或超上限）：基线跟到 now，与旧实现的 else-if 分支等价。
  if (mp >= maxMp) return { steps: 0, mp, mpAt: now, perSec };
  // 兜底基线：mpAt 缺失（登录后未初始化 / 老 ctx）时以 now 起算，并**返回**给调用方回写。
  const raw = Number(s.mpAt);
  const baseAt = Number.isFinite(raw) ? raw : now;
  const steps = Math.floor(((now - baseAt) * scale) / 1000);
  if (steps <= 0) return { steps: 0, mp, mpAt: baseAt, perSec };
  return {
    steps,
    mp: Math.min(maxMp, mp + steps * perSec),
    mpAt: baseAt + Math.round((steps * 1000) / scale),
    perSec,
  };
}
