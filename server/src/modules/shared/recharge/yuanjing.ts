/**
 * 第 264 轮：源晶累充礼包（十一活动 1446/1447/1448 · 愚人节 1864/1865/1856）
 * 第 265 轮：把同一套引擎扩到四族 —— 追加 魔塔联动 1703/1704/1705（MTLeiChongData.txt）
 *           与 五一循环礼包 1761/1762/1763（LabourDayGift3Data.txt），条件解析改成通用位次法（见 parseRow）。
 *
 * 四族配置同构（server/data/config，反引号分隔、第 0 行字段名、第 1 行类型、第 2 行起数据）：
 *   ElevenGift3Data.txt         16 行 id 1..16（15 条累充档 + 1 条循环档 id=16 whetherCirculate=1）
 *   AprilFoolsYuanJingData.txt  16 行 同上（循环档 cond=f_NewYuanjingLoopRecharge）
 *   MTLeiChongData.txt          16 行 同上（cond=F_MtYuanjingRecharge / F_MtYuanjingLoopRecharge，pars 带 mtliandong_all）
 *   LabourDayGift3Data.txt      16 行 同上（cond=f_NewYuanjingRecharge / f_NewYuanjingLoopRecharge，循环档 pars 带 wuYi_huodong）
 *   列：id | finishCondition | finishConditionPars | whetherCirculate | awards | describe
 *
 * 条件语义（官方配置就能全部推导，无自造数值；键名只用来区分「累充档 / 循环档」，数值按位次取）：
 *   累充档（键名不含 Loop）      pars 最后一个数字 = 门槛元数（"10" / "aprilFools_huodong,10" / "mtliandong_all,10"）
 *   循环档（键名含 Loop）        pars 最后一个数字 = 步长元数，倒数第二个 = 上限元数（0 = 无上限）
 *   F_YuanjingRecharge / F_HdYuanjingRecharge / F_MtYuanjingRecharge / f_NewYuanjingRecharge
 *   F_YuanjingLoopRecharge / f_NewYuanjingLoopRecharge / F_MtYuanjingLoopRecharge
 *   ⇒ 进度值 = 玩家累计充值元数（server/src/recharge.ts 的 RcState.total，「累计充值元数」是它唯一的权威语义），
 *     循环档按 floor(total/step) 计次数、上限 cap 由配置给出。
 *
 * 「累计充值元数」的真实来源：C2S_476 本地模拟充值（第 226 轮 P7 解禁口径）——
 * 客户端两个充值弹窗都会发 476，服务端按 RechargeData.rmb 真扣代币、真发钱包、写 recharge 台账并累计 total。
 * 所以「充值类任务条件恒 0」从第 264 轮起不再成立。
 *
 * 诚实边界（本地设计值·非官方还原，逐条标注）：
 *   ① 进度显示值 min(total, need) 与循环档 total % step 的显示口径是本地设计值（配置只给门槛，没给显示算法）；
 *   ② 循环档的「已领次数」用 p.yj 里的计数（官方没有该计数器，只有 whetherCirculate 标记）；
 *   ③ 活动作用域：AprilFools 的 pars 带活动键 aprilFools_huodong，但仓库里没有「分活动累计充值」台账
 *      （RcState.total 是全局累计）⇒ 用全局 total，属本地设计值；要真分活动需按 order.at 落在活动窗口内过滤。
 *   ④ 「什么时候该推 1446/1864」官方没有依据：取「领取成功后推对应单行 + 充值成功后推全量快照」。
 *
 * 客户端硬约束（逐字来自 bundle，违反即 TypeError 或整帧静默丢弃）：
 *   ElevenGiftDlg.renderItem（type==2）：describe 用 formatStr(a.describe, 颜色, i.list[0].it2)
 *     ⇒ list[0].it2 = 当前进度值（不是 it1），列表行 id 用 i.id（不是 strValue）；
 *   showToggleType：m.getData(ElevenGift3Data, e[t].id).whetherCirculate 不判空
 *     ⇒ 下发的 id 必须逐字是配置行 id，否则切页签当场 TypeError（旧实现下发 'eve-task-1' 就会踩这条）；
 *   status：1 未完成 / 2 可领 / 3 已领（客户端 {2:1,1:2,3:3} 排序权重，2 会点亮红点）；
 *   领取：eleven = sendMsg(C2S_1447, {intValue: whetherCirculate?1:0, strValue: id})，
 *         apr    = sendMsg(C2S_1865, {intValue: whetherCirculate?1:0, strValue: id})，
 *         两者都无回调 ⇒ 面板更新完全依赖服务端随后的推送（1446 / 1864 单行，或 1448 / 1856 全量）。
 *   全量快照 = RobotAccepttask{robotTask: Accepttask[]}，客户端直接 this.yuanJingInfo = e.robotTask。
 */
import { readFileSync } from 'node:fs';
import { rcStateOf } from './recharge.ts';

const SEP = String.fromCharCode(96);

function configText(name: string): string {
  try {
    return readFileSync(new URL('../../../../data/config/' + name, import.meta.url), 'utf8');
  } catch {
    return '';
  }
}

/** 表 → {hdr, rows}（第 0 行字段名、第 1 行类型、第 2 行起数据）。缺表返回空。 */
function tableRows(name: string): { hdr: string[]; rows: string[][] } {
  const lines = configText(name).replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  if (lines.length < 3) return { hdr: [], rows: [] };
  const hdr = lines[0].split(SEP).map((s) => s.trim());
  return { hdr, rows: lines.slice(2).map((l) => l.split(SEP)) };
}

export type YjFam = 'eve' | 'apr' | 'mt' | 'ld' | 'hy';

export interface YjFamily {
  fam: YjFam;
  /** 配置表文件名（两族同构，列名逐字相同）。 */
  table: string;
  /** 全量快照 S2C（RobotAccepttask）。 */
  snap: number;
  /** 单行更新 S2C（Accepttask）。 */
  row: number;
  /** 领取 C2S/回执（IntStrMsg）。 */
  claim: number;
}

export const YJ_FAMILIES: Record<YjFam, YjFamily> = {
  eve: { fam: 'eve', table: 'ElevenGift3Data.txt', snap: 1448, row: 1446, claim: 1447 },
  apr: { fam: 'apr', table: 'AprilFoolsYuanJingData.txt', snap: 1856, row: 1864, claim: 1865 },
  // 第 265 轮：魔塔联动累充礼包（客户端 MTGiftDlg 读 MTLeiChongData，服务器仓库里两张表并存：
  // MTLeiChongData 才是 gift3 结构（id|finishCondition|…），LeiChongData 是另一套 awardId/huodongId 表）。
  mt: { fam: 'mt', table: 'MTLeiChongData.txt', snap: 1705, row: 1703, claim: 1704 },
  // 第 265 轮：五一循环礼包（LabourDayGift3Data，循环档 pars 带 wuYi_huodong 活动键）。
  ld: { fam: 'ld', table: 'LabourDayGift3Data.txt', snap: 1763, row: 1761, claim: 1762 },
  // batch25i：半周年源晶累充礼包（HalfYearGift3Data，1326 领奖 + 1327 全量面板）
  hy: { fam: 'hy', table: 'HalfYearGift3Data.txt', snap: 1327, row: 1327, claim: 1326 },
};

/** 配置行（解析后）。need/step/cap 全部来自 finishConditionPars，无自造数值。 */
export interface YjRow {
  id: string;
  cond: string;
  /** 累充门槛（元）；循环档为 0。 */
  need: number;
  /** 循环档步长（元）；累充档为 0。 */
  step: number;
  /** 循环档上限（元，0 = 无上限）。 */
  cap: number;
  /** whetherCirculate=1 ⇒ 循环档。 */
  loop: boolean;
  /** 原始 awards 串（I0030056,1;I0020102,20;10004,10）。 */
  awards: string;
  describe: string;
  /** 条件是否被本模块识别（未识别条件永不可领，避免「不认识就放行」）。 */
  known: boolean;
}

/** 逐族解析并缓存（配置在进程生命周期内不变）。 */
const rowCache: Partial<Record<YjFam, YjRow[]>> = {};

function parseRow(c: string[], hdr: string[]): YjRow {
  const at = (k: string): string => {
    const i = hdr.indexOf(k);
    return i >= 0 ? String(c[i] ?? '').trim() : '';
  };
  const id = at('id');
  const cond = at('finishCondition');
  const pars = at('finishConditionPars');
  // 第 265 轮：条件改成「按键名特征 + 数值位次」通用解析，覆盖四族 8 个键名：
  //   累充档 F_YuanjingRecharge / F_HdYuanjingRecharge / F_MtYuanjingRecharge / f_NewYuanjingRecharge
  //          ⇒ 门槛取 pars 里最后一个数字（"10" / "aprilFools_huodong,10" / "mtliandong_all,10"）
  //   循环档 键名都带 Loop（F_YuanjingLoopRecharge / f_NewYuanjingLoopRecharge / F_MtYuanjingLoopRecharge）
  //          ⇒ 步长取最后一个数字、上限取倒数第二个数字（"500" ⇒ cap 0；"…,16,8000,500" ⇒ cap 8000）
  // 这样新增同构表（HalfYearGift3Data / SpringGift3Data 等）无需再改解析，只要登记一行族配置。
  const isLoopCond = /loop/i.test(cond);
  const loop = at('whetherCirculate') === '1' || isLoopCond;
  const ints = (pars.match(/[0-9]+/g) ?? []).map((s) => Number(s));
  let need = 0;
  let step = 0;
  let cap = 0;
  let known = false;
  if (isLoopCond) {
    step = ints.length ? ints[ints.length - 1] : 0;
    cap = ints.length >= 2 ? ints[ints.length - 2] : 0;
    known = step > 0;
  } else {
    need = ints.length ? ints[ints.length - 1] : 0;
    known = need > 0;
  }
  return { id, cond, need, step, cap, loop, awards: at('awards'), describe: at('describe'), known };
}

export function yjRows(fam: YjFam): YjRow[] {
  const hit = rowCache[fam];
  if (hit) return hit;
  const t = tableRows(YJ_FAMILIES[fam].table);
  const list = t.rows
    .map((c) => parseRow(c, t.hdr))
    .filter((r) => r.id !== '')
    .sort((a, b) => Number(a.id) - Number(b.id));
  rowCache[fam] = list;
  return list;
}

export function yjRowOf(fam: YjFam, idRaw: unknown): YjRow | null {
  const id = String(idRaw ?? '').trim();
  if (!id) return null;
  return yjRows(fam).find((r) => r.id === id) ?? null;
}

/** 玩家侧台账：fam -> { 配置 id -> 已领次数 }。 */
export interface YjState {
  eve?: Record<string, number>;
  apr?: Record<string, number>;
  mt?: Record<string, number>;
  ld?: Record<string, number>;
}

/** 只读所需的最小玩家形状（避免与 index.ts 的 PlayerRecord 循环依赖）。 */
export interface YjPlayer {
  recharge?: unknown;
  yj?: YjState;
}

/** 累计充值元数：唯一真源是 recharge 台账的 RcState.total（第 226 轮起由 C2S_476 真累计）。 */
export function yjTotalOf(p?: YjPlayer | null): number {
  const st = rcStateOf(p ? p.recharge : undefined);
  const n = Number(st.total);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function yjClaimedOf(p: YjPlayer | undefined | null, fam: YjFam): Record<string, number> {
  const all = p ? p.yj : undefined;
  const rec = all ? all[fam] : undefined;
  return rec && typeof rec === 'object' ? rec : {};
}

/** 进度显示值：累充档 min(total, need)；循环档 total % step（刚满时显示 step）。本地设计值口径。 */
export function yjProgOf(row: YjRow, total: number): number {
  const t = Math.max(0, Math.floor(total));
  if (row.loop) {
    if (row.step <= 0) return 0;
    const rest = t % row.step;
    return rest === 0 && t > 0 ? row.step : rest;
  }
  return Math.min(t, Math.max(0, row.need));
}

/**
 * 状态：0 = 条件未识别（永不发可领）/ 1 未完成 / 2 可领 / 3 已领。
 * 循环档：floor(total/step) > 已领次数 ⇒ 可领；已领过且未到下一档 ⇒ 3；上限 cap>0 且 已领次数*step >= cap ⇒ 3。
 */
export function yjStatusOf(row: YjRow, total: number, claimed: number): number {
  if (!row.known) return 0;
  const n = Math.max(0, Math.floor(claimed));
  if (row.loop) {
    if (row.step <= 0) return 0;
    const reached = Math.floor(Math.max(0, Math.floor(total)) / row.step);
    if (row.cap > 0 && n * row.step >= row.cap) return 3;
    if (reached > n) return 2;
    return n > 0 ? 3 : 1;
  }
  if (n > 0) return 3;
  return Math.max(0, Math.floor(total)) >= row.need ? 2 : 1;
}

export interface YjTaskRow {
  id: string;
  status: number;
  list: { it1: number; it2: number }[];
}

export function yjTaskRowOf(fam: YjFam, p: YjPlayer | undefined | null, idRaw: unknown): YjTaskRow | null {
  const row = yjRowOf(fam, idRaw);
  if (!row) return null;
  const total = yjTotalOf(p);
  const claimed = Number(yjClaimedOf(p, fam)[row.id] ?? 0);
  return {
    id: row.id,
    status: yjStatusOf(row, total, claimed),
    // 客户端只读 it2（进度值），it1 保留门槛便于排障。
    list: [{ it1: row.loop ? row.step : row.need, it2: yjProgOf(row, total) }],
  };
}

/** 全量快照 S2C_1448 / S2C_1856：RobotAccepttask{robotTask}（客户端直接替换 yuanJingInfo）。 */
export function yjSnapshot(fam: YjFam, p?: YjPlayer | null): { robotTask: YjTaskRow[] } {
  const total = yjTotalOf(p);
  const claimed = yjClaimedOf(p, fam);
  return {
    robotTask: yjRows(fam).map((row) => ({
      id: row.id,
      status: yjStatusOf(row, total, Number(claimed[row.id] ?? 0)),
      list: [{ it1: row.loop ? row.step : row.need, it2: yjProgOf(row, total) }],
    })),
  };
}

export interface YjGrant {
  tempId: string;
  count: number;
}

/** awards 串解析（与 gmisc.gmParseRewards 同口径：id,count;id,count）。 */
export function yjAwardsOf(raw: string): YjGrant[] {
  const out: YjGrant[] = [];
  for (const part of String(raw ?? '').split(';')) {
    const s = part.trim();
    if (!s) continue;
    const c = s.split(',');
    const tempId = String(c[0] ?? '').trim();
    const count = Number(String(c[1] ?? '').trim());
    if (!tempId || !Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId, count: Math.floor(count) });
  }
  return out;
}

export interface YjClaimResult {
  ok: boolean;
  code: number;
  reason?: string;
  id: string;
  /** 回执（IntStrMsg：intValue = 循环标记，strValue = 配置 id）。 */
  payload?: { intValue: number; strValue: string };
  grants?: YjGrant[];
  ledger?: Record<string, number>;
  state?: { yj: YjState };
  flags?: Record<string, boolean>;
}

function fail(reason: string, id: string): YjClaimResult {
  return { ok: false, code: -1, reason, id };
}

/**
 * 领取（1447 / 1865）。
 * 顺序敏感：先按配置行判定「是否循环档」，再判条件是否达成，最后落已领次数。
 * circulateRaw 来自客户端 whetherCirculate ? 1 : 0，必须与配置行一致（防止拿循环档 id 走累充档口径）。
 */
export function yjClaim(fam: YjFam, p: YjPlayer | undefined | null, idRaw: unknown, circulateRaw: unknown): YjClaimResult {
  const id = String(idRaw ?? '').trim();
  if (!id) return fail('no-id', '');
  const row = yjRowOf(fam, id);
  if (!row) return fail('no-row', id);
  if (!row.known) return fail('unknown-cond', id);
  const flag = Number(circulateRaw) === 1;
  if (flag !== row.loop) return fail('bad-flag', id);
  const total = yjTotalOf(p);
  const prev = yjClaimedOf(p, fam);
  const claimed = Number(prev[row.id] ?? 0);
  const status = yjStatusOf(row, total, claimed);
  if (status === 3) return fail('claimed', id);
  if (status !== 2) return fail('not-ready', id);
  const next: YjState = { ...(p && p.yj ? p.yj : {}) };
  const rec: Record<string, number> = { ...prev };
  rec[row.id] = claimed + 1;
  next[fam] = rec;
  return {
    ok: true,
    code: 0,
    id,
    payload: { intValue: flag ? 1 : 0, strValue: id },
    grants: yjAwardsOf(row.awards),
    ledger: { [YJ_FAMILIES[fam].claim + '|' + id]: claimed + 1 },
    state: { yj: next },
    flags: { loop: row.loop },
  };
}

/** GM/探针复位：清空两族台账，返回清掉的条目数。 */
export function yjReset(p: YjPlayer | undefined | null): number {
  if (!p) return 0;
  const n = Object.keys(YJ_FAMILIES).reduce((acc, fam) => {
    const rec = p.yj ? p.yj[fam as YjFam] : undefined;
    return acc + (rec && typeof rec === 'object' ? Object.keys(rec).length : 0);
  }, 0);
  p.yj = {};
  return n;
}

/** 表规模（单测钉表用；缺表返回 0）。 */
export function yjTableSizes(): Record<string, number> {
  return {
    eve: tableRows('ElevenGift3Data.txt').rows.length,
    apr: tableRows('AprilFoolsYuanJingData.txt').rows.length,
    mt: tableRows('MTLeiChongData.txt').rows.length,
    ld: tableRows('LabourDayGift3Data.txt').rows.length,
    hy: tableRows('HalfYearGift3Data.txt').rows.length,
  };
}
