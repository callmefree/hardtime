// 第 200 轮：531 活动红点聚合（RedPoint{repeated RedList list}；RedList{repeated IntMsg list, int32 type}）
// 客户端 RedPointManager.deal531：type==1 时先把 18 格 activityStatus 清成 '0'，再按 list 的下标逐格写 String(it)。
// 因此服务端必须一次给出完整 18 格快照；只有「能证明现在可领」的格子写 1，其余写 0。
// 下标表来自 client-hot/Const.ts 的 HuoDongType（客户端只重置 18 格，18/19 两格永不生效）：
//   0 ZUNXIANG 1 GROWUP_JIJIN 2 LIEREN_JIJIN 3 FUBEN_JIJIN 4 HUOZHAN_JIJIN 5 LIBAO 6 QIANDAO 7 AD
//   8 ZHANLING 9 BUJI_JIJIN 10 LIEREN_BUJI 11 CAREER_STATION_ORDER 12 RESHA_JIJIN
//   13 HUANJING_ZHANLING1 14 HUANJING_ZHANLING3 15 HUANJING_ZHANLING5
//   16 WYHD_GROWUP_JIJIN 17 WYHD_LIEREN_JIJIN
// 本轮只填有真实台账的 5 格（6/7/8/10/11），其余 13 格恒 0 并在 docs/status.md 写明原因：
// 基金各 type（fundData 的 1..15/1001..6001）与红点下标的对应关系没有任何配置或客户端依据，
// 硬猜会把红点点到错误的入口上，所以宁可留空（红点不亮 ≠ 伪造可领）。
import type { PlayerRecord } from './store.ts';
import { adRemaining, adRowsForLevel } from './adlw.ts';
import { qdDailyRows } from './signin.ts';
import { zlPanel } from './zhanling.ts';
import { cfInfoPayload } from './careerfund.ts';
import { loadFundData } from './fund.ts';
import { htBanner } from './hunter.ts';

/** 客户端 activityStatus 的长度（deal531 的零值模板是 18 格） */
export const RP_SLOTS = 18;
/** 只处理 type==1（活动 tab 红点），客户端对其它 type 没有任何分支 */
export const RP_KIND_ACTIVITY = 1;

/** 6 QIANDAO：QianDaoDayRewardData 里还有「已到天数但未领」的档位 */
function qdRed(p: PlayerRecord): number {
  const days = Number(p.loginDays ?? 0) || 0;
  const claimed = p.qdClaimed ?? [];
  return qdDailyRows().some((r) => r.day <= days && !claimed.includes(r.id)) ? 1 : 0;
}

/** 7 AD：advertData 里还有剩余次数的 addItem 奖励位（dianJin/refHuoZhan 不走广告奖励，不亮） */
function adRed(p: PlayerRecord): number {
  return adRowsForLevel(Number(p.lv ?? 1)).some((r) => r.award === 'addItem' && adRemaining(p, r.id) > 0) ? 1 : 0;
}

/** 8 ZHANLING：426 面板里还有 it2（免费档）=1 的可领档；it3（付费档）只有买了通行证（status=1）才算可领 */
function zlRed(p: PlayerRecord, now: number): number {
  const body = zlPanel(p, now);
  if (body.list.some((r) => r.it2 === 1)) return 1;
  return body.status === 1 && body.list.some((r) => r.it3 === 1) ? 1 : 0;
}

/** 10 LIEREN_BUJI：猎人补给窗口内且等级达标（与 429 的 intValue 同一口径） */
function lbRed(p: PlayerRecord, now: number): number {
  return htBanner(p, now).intValue === 0 ? 1 : 0;
}

/** 11 CAREER_STATION_ORDER：fundData 任一 type 的 931 count>0（该 type 有可领档） */
function cfRed(p: PlayerRecord): number {
  const types = [...new Set(loadFundData().map((r) => Number(r.type) || 0))];
  for (const t of types) {
    if (cfInfoPayload(p as any, t).count > 0) return 1;
  }
  return 0;
}

/** 18 格 0/1 快照（顺序就是客户端 HuoDongType 的下标） */
export function rpSlots(p: PlayerRecord | null | undefined, now = Date.now()): number[] {
  const slots = new Array<number>(RP_SLOTS).fill(0);
  if (!p) return slots;
  slots[6] = qdRed(p);
  slots[7] = adRed(p);
  slots[8] = zlRed(p, now);
  slots[10] = lbRed(p, now);
  slots[11] = cfRed(p);
  return slots;
}

/** S2C_531 载荷：{list:[{type:1, list:[{it}...]}]}，两个表都有 resp=RedPoint */
export function rpBody(p: PlayerRecord | null | undefined, now = Date.now()) {
  const slots = rpSlots(p, now);
  return { list: [{ type: RP_KIND_ACTIVITY, list: slots.map((it) => ({ it })) }] };
}

/** 只读快照，给 unit 探针断言「哪些格子亮」用 */
export function rpSummary(p: PlayerRecord | null | undefined, now = Date.now()) {
  const slots = rpSlots(p, now);
  const names = ['ZUNXIANG', 'GROWUP_JIJIN', 'LIEREN_JIJIN', 'FUBEN_JIJIN', 'HUOZHAN_JIJIN', 'LIBAO', 'QIANDAO', 'AD', 'ZHANLING', 'BUJI_JIJIN', 'LIEREN_BUJI', 'CAREER_STATION_ORDER', 'RESHA_JIJIN', 'HUANJING_ZHANLING1', 'HUANJING_ZHANLING3', 'HUANJING_ZHANLING5', 'WYHD_GROWUP_JIJIN', 'WYHD_LIEREN_JIJIN'];
  return { slots, lit: names.filter((_, i) => slots[i] === 1) };
}
