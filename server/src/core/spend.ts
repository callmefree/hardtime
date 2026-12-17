// batch61：钻石消费累计台账（F_CostGold / 消费排行 / 消费排行任务共用）。
// 口径：p.gold 是钻石/绑钻合一钱包（10003/10004，见 recharge.ts 货币映射）；
// 任何正常玩法从 p.gold 扣减的净额都计入 p.diamondSpent，充值/奖励/退款不扣减。
// 只记累计值，不回溯历史；老存档缺省 0。
import type { PlayerRecord } from './store.ts';

/** 记一笔钻石消费（n<=0 忽略）。调用点紧跟 p.gold 扣减之后、world.save() 之前。 */
export function addDiamondSpent(p: PlayerRecord | null | undefined, nRaw: unknown): void {
  if (!p) return;
  const n = Math.max(0, Math.trunc(Number(nRaw) || 0));
  if (n <= 0) return;
  p.diamondSpent = Math.max(0, Math.trunc(Number(p.diamondSpent) || 0)) + n;
}

export function diamondSpentOf(p: PlayerRecord | null | undefined): number {
  return Math.max(0, Math.trunc(Number((p as { diamondSpent?: unknown } | null | undefined)?.diamondSpent) || 0));
}

/** 记一笔道具获得（入包成功后调用；与 hyTask.getAll 并行，供活动排行/F_GetItemScore 使用）。 */
export function addItemGain(p: PlayerRecord | null | undefined, tempIdRaw: unknown, countRaw: unknown): void {
  if (!p) return;
  const id = String(tempIdRaw ?? '').trim();
  const n = Math.max(0, Math.trunc(Number(countRaw) || 0));
  if (!id || n <= 0) return;
  p.itemGainTotal = p.itemGainTotal ?? {};
  p.itemGainTotal[id] = Math.max(0, Math.trunc(Number(p.itemGainTotal[id]) || 0)) + n;
}

export function itemGainOf(p: PlayerRecord | null | undefined, tempIdRaw: unknown): number {
  const id = String(tempIdRaw ?? '').trim();
  if (!p || !id) return 0;
  const total = Math.max(0, Math.trunc(Number(p.itemGainTotal?.[id]) || 0));
  const legacy = Math.max(0, Math.trunc(Number(p.hyTask?.getAll?.[id]) || 0));
  const inBag = (p.items ?? []).filter((it) => String(it?.tempId ?? '') === id).reduce((n, it) => n + Math.max(0, Math.trunc(Number(it?.count) || 0)), 0);
  return Math.max(total, legacy, inBag);
}
