// 第 200 轮 / r313：531 活动红点聚合（RedPoint{repeated RedList list}；RedList{repeated IntMsg list, int32 type}）
// 客户端 RedPointManager.deal531：type==1 时先把 18 格 activityStatus 清成 '0'，再按 list 的下标逐格写 String(it)。
// 官服 20261124-s1 S2C_531 实测下发 22 格（0..21）：
//   0..19 对应 client-hot/Const.ts HuoDongType（18=WYHD_JINRONG_JIJIN/fund 5001，19=WYHD_FUBEN_JIJIN/fund 6001）；
//   20..21 为官服服务端扩展预留位（1.0.482 客户端未定义对应 HuoDongType，安全写入后被 RED_POINT_MAPPING 跳过，恒 0）。
// 下标表来自 client-hot/Const.ts 的 HuoDongType：
//   0 ZUNXIANG 1 GROWUP_JIJIN 2 LIEREN_JIJIN 3 FUBEN_JIJIN 4 HUOZHAN_JIJIN 5 LIBAO 6 QIANDAO 7 AD
//   8 ZHANLING 9 BUJI_JIJIN 10 LIEREN_BUJI 11 CAREER_STATION_ORDER 12 RESHA_JIJIN
//   13 HUANJING_ZHANLING1 14 HUANJING_ZHANLING3 15 HUANJING_ZHANLING5
//   16 WYHD_GROWUP_JIJIN 17 WYHD_LIEREN_JIJIN 18 WYHD_JINRONG_JIJIN 19 WYHD_FUBEN_JIJIN
import type { PlayerRecord } from '../../core/store.ts';
import { adRemaining, adRowsForLevel } from '../shared/activity/adlw.ts';
import { qdDailyRows } from './signin.ts';
import { zlPanel } from '../recharge_gift/zhanling.ts';
import { cfInfoPayload } from '../shared/recharge/careerfund.ts';
import { loadFundData } from '../shared/recharge/fund.ts';
import { htBanner } from './hunter.ts';
import { apWyhdWindow } from '../shared/activity/actpush.ts';

/** 官服 S2C_531 快照长度（0..19 HuoDongType + 20..21 服务端扩展预留位） */
export const RP_SLOTS = 22;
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

/** 16..19 WYHD 基金（WYHDFundDlg fundTypeArr=[2001,2002,5001,6001]）：活动窗开启且存在达标未领档才亮 */
function wyhdFundRed(p: PlayerRecord, fundType: number, now: number): number {
  const win = apWyhdWindow(now);
  if (!win.ok || !win.payload.open) return 0;
  const lv = Number(p.lv ?? 0) || 0;
  const claimed = new Set((p.fundClaimed ?? []).map(String));
  return loadFundData().some(
    (r) => r.type === fundType && lv >= r.conditionPara && !claimed.has(`${fundType}:${r.id}`),
  ) ? 1 : 0;
}

/** 22 格 0/1 快照（0..19 对应客户端 HuoDongType，20..21 为官服扩展预留位） */
export function rpSlots(p: PlayerRecord | null | undefined, now = Date.now()): number[] {
  const slots = new Array<number>(RP_SLOTS).fill(0);
  if (!p) return slots;
  slots[6] = qdRed(p);
  slots[7] = adRed(p);
  slots[8] = zlRed(p, now);
  slots[10] = lbRed(p, now);
  slots[11] = cfRed(p);
  slots[16] = wyhdFundRed(p, 2001, now);
  slots[17] = wyhdFundRed(p, 2002, now);
  slots[18] = wyhdFundRed(p, 5001, now);
  slots[19] = wyhdFundRed(p, 6001, now);
  return slots;
}

/** S2C_531 载荷：{list:[{type:1, list:[{it}...]}]}，两个表都有 resp=RedPoint。
 *  r313 逐字对齐官服 wire：20261124-s1 实测 22 格里 **0..20 带 it、最后一格是空 IntMsg `{}`**
 *  （官方 `…{"it":0},{}`）。所以第 21 格按要求发空对象而不是 {it:0} —— 发 `{it:0}` 会多写一个
 *  `it` 字段（wire 多 2 字节，且对拍报「我方多字段」）。 */
export function rpBody(p: PlayerRecord | null | undefined, now = Date.now()) {
  const slots = rpSlots(p, now);
  return {
    list: [{
      type: RP_KIND_ACTIVITY,
      list: slots.map((it, i) => (i === RP_SLOTS - 1 ? {} : { it })),
    }],
  };
}

/** 只读快照，给 unit 探针断言「哪些格子亮」用 */
export function rpSummary(p: PlayerRecord | null | undefined, now = Date.now()) {
  const slots = rpSlots(p, now);
  const names = [
    'ZUNXIANG', 'GROWUP_JIJIN', 'LIEREN_JIJIN', 'FUBEN_JIJIN', 'HUOZHAN_JIJIN', 'LIBAO', 'QIANDAO', 'AD',
    'ZHANLING', 'BUJI_JIJIN', 'LIEREN_BUJI', 'CAREER_STATION_ORDER', 'RESHA_JIJIN',
    'HUANJING_ZHANLING1', 'HUANJING_ZHANLING3', 'HUANJING_ZHANLING5',
    'WYHD_GROWUP_JIJIN', 'WYHD_LIEREN_JIJIN', 'WYHD_JINRONG_JIJIN', 'WYHD_FUBEN_JIJIN',
    'EXT_20', 'EXT_21',
  ];
  return { slots, lit: names.filter((_, i) => slots[i] === 1) };
}
