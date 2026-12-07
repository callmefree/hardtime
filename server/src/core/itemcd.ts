/** 道具使用冷却（ItemData.useCDPars）与「拒绝」回执码。
 *
 * r369 Batch 19E（P0，19D 根因之二）：服务端 C2S_6 的 handler 从来没有冷却校验，也从不回 S2C_6。
 * 官服实测（captures/official/20261124-1948-* 的 272 帧 C2S_6 / 272 帧 S2C_6）：
 *   · 每次请求 1:1 回一帧 S2C_6（**空载荷**，只有 code）：成功 code=0，冷却内重复使用 code=10000 且不扣物品；
 *   · 136 次 code=0 之后 47~283ms 内必跟一次 code=10000 —— 正是客户端 S2C_10 → ITEM_CHANGE →
 *     refreshPanel → notifyInjury 的即时回环，被服务端的 5.5s 使用 CD 挡掉。
 * 客户端侧（client-hot/ItemManager.ts sendUseItem）：只有拿到 **S2C_6 code==0** 才
 *   `setCd(useCD||tempId, useCDPars)` 武装 5.5s 冷却 ⇒ 我方 0 帧回执时冷却永远不武装，
 *   加上 19D 的血上限不同步，4 分半吃掉 1163 个硬肉干。
 */

/** 官服「冷却内拒绝」的 code（S2C_6 空载荷 + 该 code，且**不扣物品**）。 */
export const ITEM_USE_CD_CODE = 10000;

/** 该道具的使用冷却（ms）：只有 useCDPars>0 的道具才有 CD（与客户端同一判据）。 */
export function itemUseCdMs(def: { useCDPars?: number } | null | undefined): number {
  const v = Number(def?.useCDPars);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** 距下一次可用还剩多少毫秒；0 = 现在就能用。 */
export function itemUseCdLeftMs(
  def: { useCDPars?: number } | null | undefined,
  lastAt: number | undefined,
  now: number,
): number {
  const cd = itemUseCdMs(def);
  if (cd <= 0) return 0;
  const last = Number(lastAt);
  if (!Number.isFinite(last) || last <= 0) return 0;
  return Math.max(0, cd - (now - last));
}
