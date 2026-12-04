/**
 * 第 189 轮 Batch-A6：活动 / 充值方向的纯 S2C 推送载荷构造器（13 个号）
 *
 *   475  IntStrMsg            RechargeManager.dealRechargeOkMsg（首充/TBC 首充购买成功）
 *   478  Int2StrMsg           RechargeManager.dealShouChongStatusMsg（首充槽位状态迁移）
 *   479  IdsMsg               RechargeManager 内联监听 → rechargeGiftStatus（已用掉折扣角标的 RechargeData.id）
 *   1612 Int2StrMsg           RechargeManager.dealTbcShouChongStatusMsg（TBC 首充槽位，语义同 478）
 *   1575 Int2Msg              WaiYuHuoDongManager.openWyhd（外域活动入口按钮 it1=1 显示 / 0 隐藏）
 *   1580 Accepttask           WaiYuHuoDongManager.Msg_1580（外域每日任务红点，status==2 点亮）
 *   1584 Accepttask           WaiYuHuoDongManager.updateMaoXian（单条探险行更新）
 *   1586 YzwyDayShiLianInfo   WaiYuHuoDongManager.initData → initMaoXian（探险全量快照）
 *   1703 Accepttask           MTManager.updateYuanJingData（MT 累充礼包单行）
 *   1761 Accepttask           LabourDayManager.updateYuanJingData（五一循环礼包单行）
 *   1864 Accepttask           AprilFoolsManager.updateYuanJingData（愚人节 yuanJing 单行）
 *   1889 Accepttask           HalfYearManager.dealMsg_1889 + HalfYearTaskView.onUpSigleItem（半周年单行）
 *   1908 CombatLogList        NetClient → ArenaPkManager.initCombatLit（战斗回放；本仓库无日志源 ⇒ 只做形状校验）
 *
 * ── 双表差异（proto/msgmap.json = OLD，proto/hot/msgmap.json = HOT，本文件全部 req 为 null）──
 *   OLD 有 resp：475 IntStrMsg / 478 Int2StrMsg / 479 IdsMsg
 *   HOT 独有 resp：1612 Int2StrMsg / 1575 Int2Msg / 1580·1584·1703·1761·1864·1889 Accepttask /
 *                  1586 YzwyDayShiLianInfo / 1908 CombatLogList
 *   ⇒ 除 475/478/479 外全部必须 isHot() 守卫（OLD 表 encode 会失败，见 AP_HOT_ONLY / apNeedsHot）。
 *
 * ── 客户端硬约束（逐字来自 client-hot 源码，违反即 TypeError 或整帧静默丢弃）──
 *   475: dealRechargeOkMsg 里 if(0!=t)return; ... p.getData(S.GiftData,a+"") ... 4==t.type / 38==t.type
 *        ⇒ intValue 必须是真实 GiftData.id（0 = 不做状态迁移），否则 t.type 抛 TypeError。
 *   478: onUpdateShouChongGiftStatus(t){ ... a.str==t.strValue && (a.ints[t.intValue]=t.intValue2) }
 *        ⇒ strValue 必须与登录载荷 shouChongStatus 里已有行的 str 逐字相等（= GiftData.id 十进制串），
 *          否则整帧静默丢弃；intValue 是槽位 0..2，intValue2 取值 -1/0/1/2。
 *   1612: 同上，但作用于 playerData.tbcShouChongStatus（GiftData.type=38 的行）。
 *   479: if(0==t&&(this.rechargeGiftStatus=e.strs)); getRechargeGiftStateById 首行 if(!this.rechargeGiftStatus)return!1
 *        ⇒ 空 strs 被 protobufjs 省略后解码为 undefined，语义等价「全都没有用过折扣」，不崩。
 *   1575: openWyhd(t,i){0==t&&(this.openWyhdDlg=1==i.it1, emit(OPEN_WYHD_BTN,...))} ⇒ 只读 it1，0/1。
 *   1580: Msg_1580(t,i){0!=t)return; const n=2==i.status; ...} ⇒ Accepttask，只读 status。
 *   1584: updateMaoXian(t,i){0!=t)return; this.maoxianInfo.get(i.id)&&this.maoxianInfo.set(i.id,i); ...}
 *        ⇒ id 必须已在 maoxianInfo 里（即必须先收到 1586 全量帧），否则静默丢弃（仍会重算红点，无害）。
 *   1586: initMaoXian(t){ this.maoxianInfo.clear(); t&&t.length>0&&...; ...; 0!=t.length&&(...) }
 *        ⇒ list 必须存在且非空（尾部 0!=t.length 不判空），且行 id 必须是 WYHDAdventureData.id
 *          （getMapData 用 maoxianInfo.get(配置行.id) 覆盖 status），status 语义 1 未完成 / 2 可领 / 3 已领。
 *          ⚠️ 不能复用 wyhd.dailyPayload()：那是 WYHDDailyDayData 的 id（1579 口径），塞进 1586 会让整张探险图空白。
 *   1703/1761/1864/1889: updateYuanJingData(t){ const e=this.yuanJingInfo.findIndex(e=>e.id===t.id); -1!==e&&(...) }
 *        ⇒ id 必须等于各自全量快照（1705 / 1763 / 1856 / 1887）里的行 id，否则整帧丢弃；
 *          status 排序权重 {2:1,1:2,3:3}（2=可领，决定红点 onSetGift3Red）。
 *   1908: initCombatLit(t){ this.CombatList=t.list }；list 是 CombatLogPlayer{playerId, list:[CombatLog×18 字段]}。
 *
 * ── 数据源与「不撒谎」原则 ──
 *   本仓库**没有支付台账**（grep 全仓无 RechargeData/magicPars 写入方），也没有战斗日志持久化。
 *   因此 475/478/479/1612 的推送面只有「形状 + 校验」：构造器在表不符时返回 { ok:false, reason }，
 *   让调用方**不发送**，而不是发一帧假状态骗客户端点亮面板；1908 同理（空 list 覆盖客户端 combatList 收益为 0）。
 *   能真实推出的只有：1575（activityOpenTimeData 的活动窗口）、1586/1584（WYHDAdventureData + p.wyhd.adv）、
 *   1580（WYHDDailyDayData - p.wyhd.daily）、以及 1703/1761/1864/1889 的「合法 id 集合」。
 *
 * ── 时间单位 ──
 *   activityOpenTimeData 的 opentime/endtime 是 **Unix 秒**；YzwyDayShiLianInfo.endTime 与同族 1579 一致下发
 *   **绝对毫秒**（*1000）。本文件所有带 now 的函数都吃毫秒（Date.now()）。
 */
import { readFileSync } from 'node:fs';
import type { WyhdPlayer } from '../../wyhd.ts';
import { mtGift3One } from '../../mt.ts';
import { labourGift3Rows } from '../activity/labourday.ts';
import { actRobotPayload } from './activities.ts';

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;

const cache = new Map<string, Row[] | null>();

/** 惰性读配置表；文件不存在返回 null（把「表不存在」与「表为空」区分开，供 no-table 语义使用）。 */
function table(name: string): Row[] | null {
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  let rows: Row[] | null = null;
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = null;
  }
  cache.set(name, rows);
  return rows;
}

function intOf(v: unknown, def: number): number {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function strOf(v: unknown): string {
  return v === undefined || v === null ? '' : String(v).trim();
}

export type ApReason =
  | 'no-table' /** 配置表文件不存在 */
  | 'no-config' /** 表在，但没有需要的行/列（例如活动窗口行、type=4 的礼包） */
  | 'no-row' /** 传入的 id 在表里查不到（客户端会 TypeError 或整帧丢弃） */
  | 'no-source' /** 没有可广播的数据源（1908：无战斗日志） */
  | 'bad-id' /** id 形状非法（空串等） */
  | 'bad-type' /** id 存在但类型对不上（475 只要 type 4/38；478/1612 各自只认一种） */
  | 'bad-row' /** 行存在但缺关键列（479：magicPars 为空的行推过去永远不命中角标） */
  | 'bad-slot' /** 槽位超出 0..2，或台账 slots 数组长度/取值非法 */
  | 'bad-status' /** Accepttask.status 必须是 0..3 */
  | 'bad-value' /** 槽位值不在 -1/0/1/2 */
  | 'dup-id'; /** 重复 id（1908 的 playerId 必须唯一） */

export interface ApFail {
  ok: false;
  reason: ApReason;
}

export type ApResult<T> = { ok: true; payload: T } | ApFail;

/** 每个协议号都要的一组导出（供接线文档与单测对表用的元信息）。 */
export const AP_MSG_IDS: readonly number[] = [475, 478, 479, 1612, 1575, 1580, 1584, 1586, 1703, 1761, 1864, 1889, 1908];

/** 只在 HOT 表（proto/hot/msgmap.json）里有 resp 类型的号 —— 必须 isHot() 守卫才能 ctx.send。 */
export const AP_HOT_ONLY: readonly number[] = [1612, 1575, 1580, 1584, 1586, 1703, 1761, 1864, 1889, 1908];

export function apNeedsHot(id: number): boolean {
  return AP_HOT_ONLY.includes(id);
}

// ═══════════════════════════════════════════════════════════════════════════
// 一、充值族 475 / 478 / 479 / 1612（RechargeManager）
// ═══════════════════════════════════════════════════════════════════════════

/** GiftData.type：4 = 首充（verNum 0），38 = TBC 首充（verNum 1）。两张表各有且仅有 3 行。 */
export const GIFT_TYPE_SHOUCHONG = 4;
export const GIFT_TYPE_TBC_SHOUCHONG = 38;

/**
 * 槽位数 = 3，不是随便定的：ShouChongDlg.onShowGift 里
 *   this.getChild(this.dayTab.node.children[t],"RedDot",R).forcedShow(e)  —— t 遍历 ints，**不判空**
 * dayTab 恰好 3 个页签，ints 长度 > 3 立刻 TypeError；而 GiftData 的 itemId/itemId2/itemId3 也正好 3 槽。
 */
export const SLOT_COUNT = 3;

/** 槽位取值：-1 无按钮/未拥有、0 未解锁、1 可领、2 已领（renderItem 的四个分支）。 */
const SLOT_VALUES: readonly number[] = [-1, 0, 1, 2];

/** 玩家侧台账（**建议但非必须**新增的 store 字段；缺省时按「什么都没买/没领」如实构造）。 */
export interface ApRechargeLedger {
  /** 479：已用掉「首充双倍/折扣」角标的 RechargeData.id 十进制串 */
  used?: unknown;
  /** 478：GiftData.id → 3 个槽位状态（缺省 = 全 -1） */
  slots?: Record<string, unknown>;
  /** 1612：同上，TBC 首充 */
  tbcSlots?: Record<string, unknown>;
}

export interface ApShouChongRow {
  /** GiftData.id 十进制串（客户端 getData(GiftData, str) 立刻取 .price/.gold/.itemId，空串必崩） */
  str: string;
  /** 3 个槽位：-1 / 0 / 1 / 2 */
  ints: number[];
}

function normalizeSlots(raw: unknown): number[] | null {
  if (raw === undefined || raw === null) return Array.from({ length: SLOT_COUNT }, () => -1);
  if (!Array.isArray(raw)) return null;
  if (raw.length !== SLOT_COUNT) return null;
  const out: number[] = [];
  for (const v of raw) {
    const n = intOf(v, Number.NaN);
    if (!SLOT_VALUES.includes(n)) return null;
    out.push(n);
  }
  return out;
}

/** GiftData 指定 type 的行数（单测用来钉表规模）。 */
export function apGiftRowCount(giftType: number): number {
  const rows = table('GiftData');
  if (!rows) return -1;
  return rows.filter((r) => intOf(r.type, -1) === giftType && strOf(r.id) !== '').length;
}

/**
 * 登录载荷行（S2C_4 LoginPlayerExtendRes.shouChongStatus / tbcShouChongStatus）。
 * 现状 index.ts:13490 是死值 [{ints:[0],str:''},{ints:[0],str:''}]：str 空串 ⇒ ShouChongDlg.onShowGift
 * 里 getData(GiftData,'') 得 undefined 后取 .price 抛 TypeError；行数 2 ≠ 3 个页签、ints 长度 1 ≠ 3 槽。
 * 本函数按配置真实给出 3 行：str = 201/202/203（或 303000..），ints 缺省全 -1（未购买 ⇒ 无按钮、充值键隐藏）。
 */
export function apShouChongRows(giftType: number = GIFT_TYPE_SHOUCHONG, led: ApRechargeLedger = {}): ApResult<{ rows: ApShouChongRow[] }> {
  const rows = table('GiftData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const pick = rows.filter((r) => intOf(r.type, -1) === giftType && strOf(r.id) !== '');
  if (!pick.length) return { ok: false, reason: 'no-config' };
  const pool = giftType === GIFT_TYPE_TBC_SHOUCHONG ? led.tbcSlots : led.slots;
  const out: ApShouChongRow[] = [];
  for (const r of pick) {
    const id = strOf(r.id);
    const raw = pool && Object.prototype.hasOwnProperty.call(pool, id) ? pool[id] : undefined;
    const ints = normalizeSlots(raw);
    if (!ints) return { ok: false, reason: 'bad-slot' };
    out.push({ str: id, ints });
  }
  return { ok: true, payload: { rows: out } };
}

export interface ApShouChongLogin {
  shouChongStatus: ApShouChongRow[];
  tbcShouChongStatus: ApShouChongRow[];
}

/** 一次性给出 S2C_4 需要的两个字段（HOT 表有 tbcShouChongStatus，OLD 表没有，接线时按 isHot 分支）。 */
export function apShouChongLogin(led: ApRechargeLedger = {}): ApResult<ApShouChongLogin> {
  const a = apShouChongRows(GIFT_TYPE_SHOUCHONG, led);
  if (!a.ok) return a;
  const b = apShouChongRows(GIFT_TYPE_TBC_SHOUCHONG, led);
  if (!b.ok) return b;
  return { ok: true, payload: { shouChongStatus: a.payload.rows, tbcShouChongStatus: b.payload.rows } };
}

/**
 * S2C_475 IntStrMsg：充值成功。
 *   intValue = GiftData.id（数字）；0 表示「不触发任何首充状态迁移」。
 *   strValue 客户端不读，保留空串。
 * 非法：id 不在 GiftData（t.type 抛错）、id 存在但 type ∉ {4,38}（客户端两个分支都不命中，等于白发）。
 */
export function apRechargeOkPush(giftIdRaw: unknown): ApResult<{ intValue: number; strValue: string }> {
  const n = intOf(giftIdRaw, Number.NaN);
  if (n === 0) return { ok: true, payload: { intValue: 0, strValue: '' } };
  const rows = table('GiftData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const row = Number.isFinite(n) ? rows.find((r) => strOf(r.id) === String(n)) : undefined;
  if (!row) return { ok: false, reason: 'no-row' };
  const type = intOf(row.type, -1);
  if (type !== GIFT_TYPE_SHOUCHONG && type !== GIFT_TYPE_TBC_SHOUCHONG) return { ok: false, reason: 'bad-type' };
  return { ok: true, payload: { intValue: n, strValue: strOf(row.id) } };
}

/**
 * S2C_478 / S2C_1612 Int2StrMsg：单槽位状态迁移。
 *   strValue = GiftData.id 串（必须与登录载荷里那一行的 str 逐字相等），intValue = 槽位 0..2，
 *   intValue2 = 新状态（-1/0/1/2）。
 * tbc=true 走 type=38（1612），否则 type=4（478）—— 类型对不上客户端照样会拿另一张表的行去改，属于脏写。
 */
export function apShouChongSlotPush(
  giftIdRaw: unknown,
  slotRaw: unknown,
  statusRaw: unknown,
  tbc: boolean = false,
): ApResult<{ strValue: string; intValue: number; intValue2: number }> {
  const rows = table('GiftData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const id = strOf(giftIdRaw);
  const row = rows.find((r) => strOf(r.id) === id);
  if (!row) return { ok: false, reason: 'no-row' };
  const want = tbc ? GIFT_TYPE_TBC_SHOUCHONG : GIFT_TYPE_SHOUCHONG;
  if (intOf(row.type, -1) !== want) return { ok: false, reason: 'bad-type' };
  const slot = intOf(slotRaw, Number.NaN);
  if (!Number.isFinite(slot) || slot < 0 || slot >= SLOT_COUNT) return { ok: false, reason: 'bad-slot' };
  const value = intOf(statusRaw, Number.NaN);
  if (!SLOT_VALUES.includes(value)) return { ok: false, reason: 'bad-value' };
  return { ok: true, payload: { strValue: id, intValue: slot, intValue2: value } };
}

/** RechargeData 里 magicPars 非空的 id（= 面板上真正有折扣角标的行，共 60 行）。 */
export function apRechargeDiscountIds(): string[] {
  const rows = table('RechargeData');
  if (!rows) return [];
  return rows.filter((r) => strOf(r.id) !== '' && strOf(r.magicPars) !== '').map((r) => strOf(r.id));
}

/**
 * S2C_479 IdsMsg：已用掉「首充双倍/折扣」角标的 RechargeData.id 列表。
 * 客户端 getRechargeGiftStateById 命中 true 才隐藏角标，所以这里给的是「已用掉」而不是「可享受」。
 * 空列表合法且语义正确（= 一次都没用过）；非法：id 不在 RechargeData、或该行 magicPars 为空（永远不命中角标）。
 */
export function apRechargeGiftStatePush(usedRaw?: unknown): ApResult<{ strs: string[] }> {
  const rows = table('RechargeData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const raw = usedRaw === undefined || usedRaw === null ? [] : Array.isArray(usedRaw) ? usedRaw : [usedRaw];
  const out: string[] = [];
  for (const v of raw) {
    const id = strOf(v);
    if (id === '') continue;
    const row = rows.find((r) => strOf(r.id) === id);
    if (!row) return { ok: false, reason: 'no-row' };
    if (strOf(row.magicPars) === '') return { ok: false, reason: 'bad-row' };
    if (!out.includes(id)) out.push(id);
  }
  return { ok: true, payload: { strs: out } };
}

// ═══════════════════════════════════════════════════════════════════════════
// 二、外域活动 WYHD 族 1575 / 1580 / 1584 / 1586
// ═══════════════════════════════════════════════════════════════════════════

/** activityOpenTimeData 里外域活动的行 id（与 wyhd.ts endMs 同源）。 */
const WYHD_ACT_ID = 'yuanzhengwaiyu_huodong';

export interface ApWyhdWindow {
  open: boolean;
  startMs: number;
  endMs: number;
}

/**
 * 活动窗口（真实读表，不做「过期就顺延 7 天」的兜底 —— 那会让已关闭的活动假装开着）。
 * 注意：本项目当前系统时间在 2026-11，而表里窗口是 2025-11-14 → 2026-06-15（秒），
 * 所以此刻 open=false 是**真实状态**，不是漏配。
 */
export function apWyhdWindow(now: number = Date.now()): ApResult<ApWyhdWindow> {
  const rows = table('activityOpenTimeData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const row = rows.find((r) => strOf(r.id) === WYHD_ACT_ID);
  if (!row) return { ok: false, reason: 'no-config' };
  const endSec = intOf(row.endtime, 0);
  if (endSec < 1e9) return { ok: false, reason: 'no-config' };
  const startSec = intOf(row.opentime, 0);
  const startMs = startSec >= 1e9 ? startSec * 1000 : 0;
  const endMs = endSec * 1000;
  return { ok: true, payload: { open: now >= startMs && now <= endMs, startMs, endMs } };
}

/**
 * S2C_1575 Int2Msg：入口按钮开关。it1=1 显示 / 0 隐藏（客户端 1==i.it1 写入 openWyhdDlg 并 emit OPEN_WYHD_BTN）。
 * 窗口未知（no-table/no-config）⇒ 返回失败，让调用方不发：发 0 等于凭空宣布活动关闭。
 */
export function apWyhdOpenPush(now: number = Date.now()): ApResult<{ it1: number }> {
  const w = apWyhdWindow(now);
  if (!w.ok) return w;
  return { ok: true, payload: { it1: w.payload.open ? 1 : 0 } };
}

/** Accepttask 行（1580/1584/1703/1761/1864/1889 共用形状）：{id, status, list:[{it1,it2}]}。 */
export interface ApAccepttaskRow {
  id: string;
  status: number;
  list: { it1: number; it2: number }[];
}

/** WYHDAdventureData 的可见行（ignore=1 的行客户端 getMapData 直接跳过，不必下发）。 */
function advVisibleRows(): Row[] | null {
  const rows = table('WYHDAdventureData');
  if (!rows) return null;
  return rows.filter((r) => strOf(r.id) !== '' && intOf(r.ignore, 0) !== 1);
}

function advClaimed(p?: WyhdPlayer): Set<string> {
  const arr = p?.wyhd?.adv;
  return new Set((Array.isArray(arr) ? arr : []).map((x) => String(x)));
}

/**
 * S2C_1586 YzwyDayShiLianInfo：探险**全量快照**（客户端 initMaoXian 先 clear 再灌）。
 *   list 行 = WYHDAdventureData 的 67 个非 ignore 行，id 必须是配置行 id（客户端按 id 回表取 finishCondition/cmd）；
 *   status = 3 已领（p.wyhd.adv 里有）/ 1 未完成（没有进度台账，1 是唯一诚实的「在图上但没打穿」）。
 *   list 至少 1 行（initMaoXian 尾部 0!=t.length 不判空）；每行 list 至少 1 个 {it1,it2}（renderBottomItem 读 list[0].it2 算进度）。
 *   endTime 绝对毫秒（同 1579 口径）；poolNum/weekIndex/shareWeekReward 无对应台账，恒 0（客户端这三个号不读）。
 */
export function apWyhdAdvSnapshot(
  p?: WyhdPlayer,
  now: number = Date.now(),
): ApResult<{ poolNum: number; endTime: number; list: ApAccepttaskRow[]; weekIndex: number; shareWeekReward: number }> {
  const vis = advVisibleRows();
  if (!vis) return { ok: false, reason: 'no-table' };
  if (!vis.length) return { ok: false, reason: 'no-config' };
  const w = apWyhdWindow(now);
  if (!w.ok) return w;
  const claimed = advClaimed(p);
  const list: ApAccepttaskRow[] = vis.map((r) => {
    const id = strOf(r.id);
    return { id, status: claimed.has(id) ? 3 : 1, list: [{ it1: 0, it2: 0 }] };
  });
  return { ok: true, payload: { poolNum: 0, endTime: w.payload.endMs, list, weekIndex: 0, shareWeekReward: 0 } };
}

/**
 * S2C_1584 Accepttask：单条探险行更新（1583 领取成功后推）。
 * 前置条件（顺序敏感）：客户端 updateMaoXian 只改 maoxianInfo 里**已存在**的 id，
 * 所以必须先在登录时发过 1586 全量帧；否则这一帧被静默丢弃（客户端仍会重算红点，没有副作用）。
 */
export function apWyhdAdvRowPush(p: WyhdPlayer | undefined, idRaw: unknown): ApResult<ApAccepttaskRow> {
  const vis = advVisibleRows();
  if (!vis) return { ok: false, reason: 'no-table' };
  const id = strOf(idRaw);
  const row = vis.find((r) => strOf(r.id) === id);
  if (!row) return { ok: false, reason: 'no-row' };
  const claimed = advClaimed(p);
  return { ok: true, payload: { id, status: claimed.has(id) ? 3 : 1, list: [{ it1: 0, it2: 0 }] } };
}

/**
 * S2C_1580 Accepttask：外域每日任务红点。客户端只读 status（2 ⇒ waiyuhuodong_daily=true 并刷新红点）。
 * 数据源：WYHDDailyDayData 14 行 - p.wyhd.daily（1581 领取台账）。还有未领的 ⇒ status=2，id 取第一条未领；
 * 全领完 ⇒ status=0（0 是 Accepttask 的合法「无状态」，客户端 n&&... 里 n=false 不会点亮）。
 */
export function apWyhdDailyRedPush(p?: WyhdPlayer): ApResult<ApAccepttaskRow> {
  const rows = table('WYHDDailyDayData');
  if (!rows) return { ok: false, reason: 'no-table' };
  const ids = rows.map((r) => strOf(r.id)).filter((x) => x !== '');
  if (!ids.length) return { ok: false, reason: 'no-config' };
  const arr = p?.wyhd?.daily;
  const claimed = new Set((Array.isArray(arr) ? arr : []).map((x) => String(x)));
  const left = ids.filter((id) => !claimed.has(id));
  return { ok: true, payload: { id: left[0] ?? ids[0], status: left.length ? 2 : 0, list: [] } };
}

// ═══════════════════════════════════════════════════════════════════════════
// 三、Accepttask 单行推送 1703 / 1761 / 1864 / 1889
//   共同铁律：id 必须等于各自全量快照里的行 id，否则 updateYuanJingData 的 findIndex 返回 -1，整帧丢弃。
// ═══════════════════════════════════════════════════════════════════════════

/** Accepttask.status 取值：0 无态 / 1 进行中 / 2 可领（红点）/ 3 已领（客户端排序权重 2:1, 1:2, 3:3）。 */
function statusOf(raw: unknown): number {
  const s = intOf(raw, -1);
  return s >= 0 && s <= 3 ? s : -1;
}

/** S2C_1703：MT 累充礼包单行。id = LeiChongData.awardId（a001..a006，与 1705 mtGift3Payload 同源）。 */
export function apMtLeiChongRow(idRaw: unknown, statusRaw: unknown): ApResult<ApAccepttaskRow> {
  if (!table('LeiChongData')) return { ok: false, reason: 'no-table' };
  const id = strOf(idRaw);
  if (!mtGift3One(id)) return { ok: false, reason: 'no-row' };
  const status = statusOf(statusRaw);
  if (status < 0) return { ok: false, reason: 'bad-status' };
  return { ok: true, payload: { id, status, list: [] } };
}

/** S2C_1761：五一循环礼包单行。id = LabourDayGift3Data.id（1..16，与 1763 labourGift3Payload 同源）。 */
export function apLabourGift3Row(idRaw: unknown, statusRaw: unknown): ApResult<ApAccepttaskRow> {
  const rows = labourGift3Rows();
  if (!rows.length) return { ok: false, reason: 'no-table' };
  const id = strOf(idRaw);
  if (!rows.some((r) => String(r.id ?? '').trim() === id)) return { ok: false, reason: 'no-row' };
  const status = statusOf(statusRaw);
  if (status < 0) return { ok: false, reason: 'bad-status' };
  return { ok: true, payload: { id, status, list: [] } };
}

/** 机器人任务的合法 id 集合 = activities.actRobotPayload(camp).robotTask[].id（apr-task-1..3 / hy-task-1..3）。 */
function robotTaskIds(camp: 'apr' | 'hy'): string[] {
  return actRobotPayload(camp).robotTask.map((t) => String(t.id));
}

function yuanJingRow(camp: 'apr' | 'hy', idRaw: unknown, statusRaw: unknown): ApResult<ApAccepttaskRow> {
  const ids = robotTaskIds(camp);
  if (!ids.length) return { ok: false, reason: 'no-config' };
  const id = strOf(idRaw);
  if (!ids.includes(id)) return { ok: false, reason: 'no-row' };
  const status = statusOf(statusRaw);
  if (status < 0) return { ok: false, reason: 'bad-status' };
  return { ok: true, payload: { id, status, list: [] } };
}

/** S2C_1864：愚人节 yuanJing 单行（快照来自 1856 actPayload('apr','robot')）。 */
export function apAprYuanJingRow(idRaw: unknown, statusRaw: unknown): ApResult<ApAccepttaskRow> {
  return yuanJingRow('apr', idRaw, statusRaw);
}

/** S2C_1889：半周年 yuanJing 单行（快照来自 1887 actPayload('hy','robot')）。 */
export function apHyYuanJingRow(idRaw: unknown, statusRaw: unknown): ApResult<ApAccepttaskRow> {
  return yuanJingRow('hy', idRaw, statusRaw);
}

// ═══════════════════════════════════════════════════════════════════════════
// 四、1908 CombatLogList（形状校验用；不接线）
// ═══════════════════════════════════════════════════════════════════════════

export interface ApCombatLogPlayer {
  playerId: string;
  /** repeated CombatLog（18 字段战斗回放）。本仓库没有任何战斗日志持久化 ⇒ 恒空数组。 */
  list: never[];
}

/**
 * S2C_1908 CombatLogList。客户端 initCombatLit 直接 this.CombatList = t.list（setter 里再 clearData 会 .length）。
 * **不接线的理由**：本仓库没有战斗回放存储，唯一能填的 playerId 也没有日志可配；
 * 推一帧空记录只会把客户端已有的 combatList 覆盖成空，收益为 0、风险非 0。
 * 保留构造器只为「形状 + 校验」可被单测钉住，等真有回放存储再接。
 */
export function apCombatLogListPush(playerIdsRaw: unknown): ApResult<{ list: ApCombatLogPlayer[] }> {
  const raw = Array.isArray(playerIdsRaw) ? playerIdsRaw : [];
  const list: ApCombatLogPlayer[] = [];
  for (const v of raw) {
    const id = strOf(v);
    if (id === '') return { ok: false, reason: 'bad-id' };
    if (list.some((x) => x.playerId === id)) return { ok: false, reason: 'dup-id' };
    list.push({ playerId: id, list: [] });
  }
  if (!list.length) return { ok: false, reason: 'no-source' };
  return { ok: true, payload: { list } };
}

// ═══════════════════════════════════════════════════════════════════════════
// 五、登录推送计划（index.ts pushExtend 里一行 for 循环即可接完可接的号）
// ═══════════════════════════════════════════════════════════════════════════

export interface ApPush {
  id: number;
  body: Record<string, unknown>;
}

/**
 * 登录后（S2C_4 之后）要补推的 S2C。顺序即协议依赖顺序：
 *   1575 先开/关入口按钮 → 1586 全量快照（客户端 initMaoXian 会清空 map，必须在任何 1584 之前）→ 1580 红点。
 * 活动窗口未知或已关闭时只推 1575{it1:0}（当前 2026-11 就处于这个真实关闭态）。
 * 调用方负责 isHot() 守卫（除 1575 外都在 AP_HOT_ONLY 里）。
 */
export function apLoginPushes(p?: WyhdPlayer, now: number = Date.now()): ApPush[] {
  const out: ApPush[] = [];
  const w = apWyhdWindow(now);
  if (!w.ok) return out;
  out.push({ id: 1575, body: { it1: w.payload.open ? 1 : 0 } });
  if (!w.payload.open) return out;
  const snap = apWyhdAdvSnapshot(p, now);
  if (snap.ok) out.push({ id: 1586, body: { ...snap.payload } });
  const red = apWyhdDailyRedPush(p);
  if (red.ok) out.push({ id: 1580, body: { ...red.payload } });
  return out;
}

/** 表规模实测（单测钉表用；缺表返回 -1）。 */
export function apTableSizes(): Record<string, number> {
  const gift = table('GiftData');
  const rc = table('RechargeData');
  const adv = table('WYHDAdventureData');
  const day = table('WYHDDailyDayData');
  const week = table('WYHDDailyWeekData');
  const lc = table('LeiChongData');
  const lg = table('LabourDayGift3Data');
  const vis = advVisibleRows();
  const w = apWyhdWindow();
  const maps = adv ? new Set(adv.filter((r) => strOf(r.id) !== '' && intOf(r.ignore, 0) !== 1).map((r) => strOf(r.affiliation))).size : -1;
  return {
    giftData: gift ? gift.length : -1,
    giftShouChong: apGiftRowCount(GIFT_TYPE_SHOUCHONG),
    giftTbcShouChong: apGiftRowCount(GIFT_TYPE_TBC_SHOUCHONG),
    rechargeData: rc ? rc.length : -1,
    rechargeDiscount: apRechargeDiscountIds().length,
    advAll: adv ? adv.length : -1,
    advVisible: vis ? vis.length : -1,
    advMaps: maps,
    dailyDay: day ? day.length : -1,
    dailyWeek: week ? week.length : -1,
    leiChong: lc ? lc.length : -1,
    labourGift3: lg ? lg.length : -1,
    aprRobot: robotTaskIds('apr').length,
    hyRobot: robotTaskIds('hy').length,
    wyhdStartSec: w.ok ? Math.round(w.payload.startMs / 1000) : -1,
    wyhdEndSec: w.ok ? Math.round(w.payload.endMs / 1000) : -1,
  };
}
