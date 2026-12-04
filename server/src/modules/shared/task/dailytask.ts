/** 每日任务（TaskData.type=3）+ 活跃度接线。
 *
 * 官服口径（r290 抓包 + 客户端源码双证，详见 docs/round-290-boundary.md）：
 * - `C2S_424` 回 `MeiRiRenWuPanel{dayHyd,weekHyd,dayIndex,weekIndex,listMeiri:Accepttask[],time,shareDayReward,shareWeekReward}`；
 *   官服 `listMeiri` 恒 12 行（TaskData 里 type=3 且 lv<99999999 的全部行，按 order 升序），4 条 lv=99999999
 *   （TH007/TH010/TH014/TH015）永不下发 —— 那张表里 lv 列就是「是否上线」的开关。
 * - 12 行 `status` 恒 1（已接）、`list[0].it2` 是进度 ⇒ **服务端自动接取，没有接取协议**（官服 C2S_421 对 TH* 为 0 帧）。
 * - `time` 是**距重置的剩余毫秒**（官服 11:20:43Z 抓到 16757066ms ⇒ 本地 00:00 重置），客户端只做倒计时。
 * - 进度用普通 `S2C_423 Accepttask` 推（官服样本 TH002 的 it2 逐次 +1）。
 * - 领取走 `C2S_422 {str:'THxxx'}`；`MeiRiRenWuDlg.renderTaskListItem` 里 `status==2` 才亮 btnLingQu、
 *   `status==3` 显示「已完成」，所以领取后行必须留在 listMeiri 里并把状态置 3。
 * - 每条任务的活跃度 = `finishResultPars`（表里就是 `hyd` 的数值，10/20/100），目标数 = `finishResultCount`。
 */
import { loadTasks, goalOf, TASK_ACCEPTED, TASK_COMPLETE, TASK_PASSED, type TaskDef } from './tasks.ts';
import { getMonster } from '../../../core/monsters.ts';

/** TaskData.lv 用这个值表示「该日常未上线」，官服永不下发。 */
const HIDDEN_LV = 99999999;

export interface DailyRowState { status: number; count: number }
export interface DailyState { dayKey: string; rows: Record<string, DailyRowState> }

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 本地日期键（官服按服务器本地 00:00 重置，即 UTC+8）。 */
export function dailyDayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 距下一个本地 00:00 的毫秒数（客户端 TimerComp 倒计时用）。 */
export function dailyMsToReset(now: number): number {
  const d = new Date(now);
  const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now);
}

let DEFS: TaskDef[] | null = null;

/** 上线的每日任务（type=3 且 lv<99999999），按 order 升序 —— 顺序即官服 listMeiri 的顺序。 */
export function dailyDefs(): TaskDef[] {
  if (DEFS) return DEFS;
  const out: TaskDef[] = [];
  for (const def of loadTasks().values()) {
    if (String(def.type) !== '3') continue;
    if (Number(def.raw?.lv ?? 0) >= HIDDEN_LV) continue;
    out.push(def);
  }
  out.sort((a, b) => Number(a.raw?.order ?? 0) - Number(b.raw?.order ?? 0));
  DEFS = out;
  return out;
}

/** 该日常给多少活跃度：`finishResultPars` 就是数值（`finishResult` 恒为 `hyd`）。 */
export function dailyHydOf(def: TaskDef): number {
  const n = Number(String(def.finishResultPars ?? '').split(';')[0].trim());
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 该日常的目标次数：kill 类用 goalOf 的 need，其它用 `finishResultCount`。 */
export function dailyNeedOf(def: TaskDef): number {
  const g = goalOf(def);
  if (g.kind === 'kill' || g.kind === 'kill-filter') return Math.max(1, g.need);
  const n = Number(def.raw?.finishResultCount ?? 1);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

/** 取（必要时按本地日期重置）每日任务台账，并回写 player。跨日重置＝全部回到「已接 + 0 进度」。 */
export function dailyStateOf(p: any, now: number): DailyState {
  const dk = dailyDayKey(now);
  const cur = (p && p.daily) as DailyState | undefined;
  if (!cur || cur.dayKey !== dk || !cur.rows || typeof cur.rows !== 'object') {
    const rows: Record<string, DailyRowState> = {};
    for (const def of dailyDefs()) rows[def.id] = { status: TASK_ACCEPTED, count: 0 };
    const st: DailyState = { dayKey: dk, rows };
    if (p) p.daily = st;
    return st;
  }
  // 配置热更后新增的日常行补进来，已有进度保留。
  for (const def of dailyDefs()) if (!cur.rows[def.id]) cur.rows[def.id] = { status: TASK_ACCEPTED, count: 0 };
  return cur;
}

export interface DailyPushRow { id: string; status: number; list: Array<{ it1: number; it2: number }> }

/** C2S_424 的 `listMeiri`：12 行全量（含已领取的 status=3，客户端据此显示「已完成」）。 */
export function dailyPanelRows(p: any, now: number): DailyPushRow[] {
  const st = dailyStateOf(p, now);
  return dailyDefs().map((def) => {
    const row = st.rows[def.id];
    return { id: def.id, status: row.status, list: [{ it1: 0, it2: row.count }] };
  });
}

/** 击杀类日常推进（quality/mainType/subType/tid 四类过滤都走这里），返回发生变化、需要推 423 的行。 */
export function dailyOnKill(p: any, tId: string, now: number): DailyPushRow[] {
  if (!p) return [];
  const st = dailyStateOf(p, now);
  const md = getMonster(tId) as unknown as Record<string, string> | undefined;
  const out: DailyPushRow[] = [];
  for (const def of dailyDefs()) {
    const row = st.rows[def.id];
    if (!row || row.status !== TASK_ACCEPTED) continue;
    const g = goalOf(def);
    let hit = false;
    if (g.kind === 'kill') hit = g.tids.includes(tId);
    else if (g.kind === 'kill-filter' && g.filter) {
      const v = String(md?.[g.filter.field] ?? '').trim();
      hit = !!v && v === g.filter.value;
    }
    if (!hit) continue;
    const need = Math.max(1, g.need);
    row.count = Math.min(need, row.count + 1);
    if (row.count >= need) row.status = TASK_COMPLETE;
    out.push({ id: def.id, status: row.status, list: [{ it1: 0, it2: row.count }] });
  }
  return out;
}

/** 非击杀类日常的事件键（条件名 → 事件名）。未列出的条件本仓库没有可复算的权威事件源，保持 0 进度。 */
const EVENT_BY_COND: Record<string, string> = {
  F_EverydaySignin: 'signin',
  F_EquipStreng: 'strengthen',
  F_ShopItem: 'shop',
  F_GuildJXCount: 'donate',
  F_Dianjin: 'dianjin',
  F_Advert: 'advert',
  F_EmbassyTypeVer: 'embassy',
  F_Finish_Huozhan: 'huozhan',
  F_EquipForgeNum: 'forge',
  F_ArenaChallengeNum: 'arena',
  F_OpenBox: 'openbox',
};

/** 事件推进（同一事件可能命中多条日常），返回需要推 423 的行。 */
export function dailyOnEvent(p: any, key: string, now: number, n = 1): DailyPushRow[] {
  if (!p || !key) return [];
  const st = dailyStateOf(p, now);
  const add = Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
  const out: DailyPushRow[] = [];
  for (const def of dailyDefs()) {
    if (EVENT_BY_COND[String(def.finishCondition ?? '')] !== key) continue;
    const row = st.rows[def.id];
    if (!row || row.status !== TASK_ACCEPTED) continue;
    const need = dailyNeedOf(def);
    row.count = Math.min(need, row.count + add);
    if (row.count >= need) row.status = TASK_COMPLETE;
    out.push({ id: def.id, status: row.status, list: [{ it1: 0, it2: row.count }] });
  }
  return out;
}

export interface DailyClaimResult { ok: boolean; hyd: number; id: string; reason?: string }

/** C2S_422 领取每日任务：只有 status=2（可领）才发活跃度，领完置 3（客户端显示「已完成」）。 */
export function dailyClaim(p: any, id: string, now: number): DailyClaimResult {
  const def = dailyDefs().find((d) => d.id === id);
  if (!def) return { ok: false, hyd: 0, id, reason: 'not-daily' };
  if (!p) return { ok: false, hyd: 0, id, reason: 'no-player' };
  const st = dailyStateOf(p, now);
  const row = st.rows[id];
  if (!row) return { ok: false, hyd: 0, id, reason: 'no-row' };
  if (row.status !== TASK_COMPLETE) return { ok: false, hyd: 0, id, reason: 'not-complete' };
  row.status = TASK_PASSED;
  return { ok: true, hyd: dailyHydOf(def), id };
}