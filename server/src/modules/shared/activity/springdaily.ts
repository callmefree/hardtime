// 第 172 轮：每日 / 每周活跃度奖励 425 + 每日任务面板 424 的活跃度实化。
//
// 客户端契约（client-hot）：
//   MeiRiRenWuDlg.btn_day  -> sendMsg(C2S_425, { it: 1 })，btn_week -> { it: 2 }；
//   收到 S2C_425 后 getPanelReward(code, body) 遍历 body.strs，用
//   getData(HuoYueDuData, strs[i]) 取该档 rewards 拼奖励面板（strs 为空数组不崩、不弹窗）；
//   面板的『已领』状态来自 424 的 dayIndex / weekIndex，进度条来自 dayHyd（/100）、weekHyd（/600）：
//     renderDayListItem: active = (id <= dayIndex) ? 已领 : (id > dayIndex && dayHyd >= hyd)
//     checkCanLq: weekIndex == weekHud[last].id 表示周档全部领完
//   因此 425 的发放必须与 424 的 index/hyd 自洽，否则客户端可以无限重复领取。
//
// 活跃度来源：第 290 轮起只由「领取每日任务」按 finishResultPars 累加（hyAddHyd），
// 另保留 hyAddTask(+HY_TASK_ACTIVITY) 供其它系统调用；日档上限 100、周档上限 600。
// （已删除「首个访问按 doneTasks 完成数种子化」——doneTasks 是全量历史、跨日不清，
//   会让面板首访虚高且过夜不归零；官服反证：TH002 已 1200/1200 而 dayHyd 仍 0。）
import fs from 'node:fs';
import { dailyMsToReset, dailyPanelRows } from '../task/dailytask.ts';

const SEP = '\u0060';
const tableCache: Record<string, string[][]> = {};

function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  try {
    const url = new URL('../../../../data/config/' + name + '.txt', import.meta.url);
    const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
    tableCache[name] = text.split('\n').filter((l) => l.length > 0).slice(2).map((l) => l.split(SEP));
  } catch {
    tableCache[name] = [];
  }
  return tableCache[name];
}

/** HuoYueDuData：id`type`hyd`rewards`superRewards`teamRewards；type 1=日档 2=周档 3=团队档。 */
export interface HyRow { id: string; type: number; hyd: number; rewards: Array<[string, number]>; }

function parseRewards(raw: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',').map((x) => x.trim());
    if (parts.length < 2 || !parts[0]) continue;
    const n = Number(parts[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    out.push([parts[0], Math.floor(n)]);
  }
  return out;
}

export function hyRows(): HyRow[] {
  const out: HyRow[] = [];
  for (const r of readTable('HuoYueDuData')) {
    const id = String(r[0] ?? '').trim();
    const type = Number(r[1]);
    const hyd = Number(r[2]);
    if (!id || !Number.isInteger(type) || !Number.isFinite(hyd)) continue;
    out.push({ id, type, hyd, rewards: parseRewards(String(r[3] ?? '')) });
  }
  return out;
}

export function hyTiers(type: number): HyRow[] {
  return hyRows().filter((r) => r.type === type).sort((a, b) => a.hyd - b.hyd);
}

export const HY_TASK_ACTIVITY = 20;
export const HY_DAY_MAX = 100;
export const HY_WEEK_MAX = 600;

export interface HyState {
  dayKey: string;
  weekKey: string;
  day: number;
  week: number;
  claimedDay: string[];
  claimedWeek: string[];
}

/** 自然日键（UTC，避免时区漂移导致跨日重置抖动）。 */
export function hyDayKey(now: number): string {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

/** ISO 周键（UTC），用于周档在跨周时清零。 */
export function hyWeekKey(now: number): string {
  const d = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const diff = d.getTime() - firstThursday.getTime();
  const week = 1 + Math.round(diff / (7 * 86400000));
  return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
}

function clamp(n: number, max: number): number {
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(max, Math.floor(n));
}

/** 取（必要时创建 / 跨日跨周重置）活跃度台账，并回写 player。 */
export function hyStateOf(p: any, now: number): HyState {
  const dk = hyDayKey(now);
  const wk = hyWeekKey(now);
  const cur = (p && p.huoYue) || {};
  const st: HyState = {
    dayKey: dk,
    weekKey: wk,
    day: 0,
    week: 0,
    claimedDay: Array.isArray(cur.claimedDay) ? cur.claimedDay.slice() : [],
    claimedWeek: Array.isArray(cur.claimedWeek) ? cur.claimedWeek.slice() : [],
  };
  // 第 290 轮：删掉「按 doneTasks 历史数 *20 种子化」——doneTasks 是全量历史（跨日不清），
  // 官服 dayHyd 只由当日每日任务领取累加（抓包：TH002 已 1200/1200 但 dayHyd 仍 0），
  // 种子化会让面板首访就虚高、且过夜不归零。
  st.day = cur.dayKey === dk ? clamp(cur.day, HY_DAY_MAX) : 0;
  st.week = cur.weekKey === wk ? clamp(cur.week, HY_WEEK_MAX) : 0;
  if (cur.dayKey !== dk) st.claimedDay = [];
  if (cur.weekKey !== wk) st.claimedWeek = [];
  if (p) p.huoYue = st;
  return st;
}

/** 完成任务加活跃度（日 / 周同时累加，各自封顶）。 */
export function hyAddTask(p: any, now: number, amount = HY_TASK_ACTIVITY): HyState {
  const st = hyStateOf(p, now);
  const add = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : HY_TASK_ACTIVITY;
  st.day = clamp(st.day + add, HY_DAY_MAX);
  st.week = clamp(st.week + add, HY_WEEK_MAX);
  if (p) p.huoYue = st;
  return st;
}

/** 每日任务领取时按该任务的活跃度数值加 hyd（日 / 周同步累加、各自封顶）。 */
export function hyAddHyd(p: any, amount: number, now: number): HyState {
  const st = hyStateOf(p, now);
  const add = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : 0;
  if (add > 0) {
    st.day = clamp(st.day + add, HY_DAY_MAX);
    st.week = clamp(st.week + add, HY_WEEK_MAX);
  }
  if (p) p.huoYue = st;
  return st;
}

/** 可领取档位（已达 hyd 且本周期未领），按 hyd 升序。 */
export function hyClaimable(p: any, type: number, now: number): HyRow[] {
  const st = hyStateOf(p, now);
  const hyd = type === 2 ? st.week : st.day;
  const claimed = type === 2 ? st.claimedWeek : st.claimedDay;
  return hyTiers(type).filter((r) => r.hyd <= hyd && !claimed.includes(r.id));
}

export interface HyClaimResult {
  ok: boolean;
  type: number;
  granted: string[];
  rewards: Array<{ id: string; count: number }>;
  reason?: string;
}

/** 领取日档（it=1）/ 周档（it=2）全部达标未领档位；已领过再请求返回 0 档（幂等、不重复发奖）。 */
export function hyClaim(p: any, itRaw: unknown, now: number): HyClaimResult {
  const it = Number(itRaw);
  if (it !== 1 && it !== 2) return { ok: false, type: 0, granted: [], rewards: [], reason: 'bad-type' };
  if (!p) return { ok: false, type: it, granted: [], rewards: [], reason: 'no-player' };
  const st = hyStateOf(p, now);
  const rows = hyClaimable(p, it, now);
  const granted: string[] = [];
  const rewards: Array<{ id: string; count: number }> = [];
  for (const row of rows) {
    for (const [id, count] of row.rewards) rewards.push({ id, count });
    granted.push(row.id);
  }
  if (it === 1) st.claimedDay = st.claimedDay.concat(granted);
  else st.claimedWeek = st.claimedWeek.concat(granted);
  p.huoYue = st;
  return { ok: true, type: it, granted, rewards };
}

/** 已领档位里最大的 id（客户端 dayIndex / weekIndex 用同一 id 空间比较）。 */
function maxClaimedId(ids: string[]): number {
  let m = 0;
  for (const s of ids) {
    const n = Number(s);
    if (Number.isInteger(n) && n > m) m = n;
  }
  return m;
}

/** C2S_424 面板载荷：活跃度与已领档位必须和 425 自洽。
 *
 * 第 290 轮（Slice 5）：listMeiri 改为 TaskData.type=3 的真 12 行（官服 424 恒 12 行、status 恒 1），
 * time 改为**距本地 00:00 的剩余毫秒** —— 客户端 MeiRiRenWuDlg 直接把它丢给
 * txt_timereset.startTimer(Number(time)) 做倒计时（官服抓到 16757066ms），回绝对时间戳会显示成天文数字。
 */
export function hyPanel(p: any, now: number) {
  const st = hyStateOf(p, now);
  return {
    dayHyd: st.day,
    weekHyd: st.week,
    dayIndex: maxClaimedId(st.claimedDay),
    weekIndex: maxClaimedId(st.claimedWeek),
    listMeiri: dailyPanelRows(p, now),
    time: String(dailyMsToReset(now)),
    shareDayReward: 0,
    shareWeekReward: 0,
  };
}
