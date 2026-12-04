/**
 * 第 189 轮 Batch-A4：纯 S2C 推送批（671/674 红点状态 / 754 春节版本号）。
 *
 * 这一批都是「服务端有真实台账、客户端有真实消费者、但没有 C2S 请求」的状态同步帧，
 * 因此只能在登录/事件后主动 push。本轮只做能从现有台账诚实地算出来的号，
 * 不伪造任何玩家进度：671/674 的四个红点严格由 NewYear/QingRen 表的「还有可领/可买行」推出。
 */
import { nyRows, nyUsed } from './modules/recharge_gift/newyearactivity.ts';
import { actOpenVerNum } from './modules/shared/activities.ts';
import type { PlayerRecord } from './core/store.ts';

type Row = Record<string, string>;

/** 行是否还能领/买：buyNum 为空视为不限次（QianDao 表没有 buyNum 列）；buyNum>=0 时要求 used < buyNum。 */
export function a4RowClaimable(p: PlayerRecord | null | undefined, kind: number, qingRen: boolean, row: Row): boolean {
  const id = String(row.id ?? '');
  if (!id) return false;
  const raw = String(row.buyNum ?? '');
  if (raw === '') return nyUsed(p, kind, qingRen, id) === 0;
  const limit = Number(raw);
  if (!Number.isFinite(limit) || limit < 0) return nyUsed(p, kind, qingRen, id) === 0;
  return nyUsed(p, kind, qingRen, id) < limit;
}

/** 单个 kind 的红点：表里存在任意一行还能领/买即亮。 */
export function a4RedOf(p: PlayerRecord | null | undefined, kind: number, qingRen: boolean): number {
  for (const row of nyRows(kind, qingRen)) if (a4RowClaimable(p, kind, qingRen, row)) return 1;
  return 0;
}

/** 671 NewYear / 674 QingRen：intValue 签到 / intValue2 惊喜 / intValue3 祝福 / intValue4 兑换。 */
export function a4RedInt4(p: PlayerRecord | null | undefined, qingRen: boolean) {
  return {
    intValue: a4RedOf(p, 1, qingRen),
    intValue2: a4RedOf(p, 9, qingRen),
    intValue3: a4RedOf(p, 8, qingRen),
    intValue4: a4RedOf(p, 4, qingRen),
  };
}

/** 754 IntMsg{it}：春节 openVerNum。与 activities.ts 的 actIntPayload 同口径：回内容版本 0（见 actOpenVerNum 的注释）。 */
export function a4SpringVer() {
  return { it: actOpenVerNum() };
}

export function a4TableSizes() {
  return {
    ny1: nyRows(1, false).length,
    ny4: nyRows(4, false).length,
    ny8: nyRows(8, false).length,
    ny9: nyRows(9, false).length,
    qr1: nyRows(1, true).length,
    qr4: nyRows(4, true).length,
    qr8: nyRows(8, true).length,
    qr9: nyRows(9, true).length,
  };
}
