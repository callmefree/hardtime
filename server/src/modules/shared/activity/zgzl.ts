/**
 * 第 195 轮：追赶助力（ZGZL）2061–2064。
 *
 * 协议（两表实测：2061–2064 仅 HOT 有 resp/req，OLD 全缺）：
 *   S2C_2061 IntMsg{it}                —— 1=显示主界面 ZG 按钮，0=隐藏；客户端收到 1 会立刻拉 C2S_2062。
 *   C2S_2062 无 req                    —— S2C_2062 ZhuiGanZhuLiInfo。
 *   C2S_2063 IdMsg{str=taskId}         —— S2C_2063 Int2StrMsg（新的 taskInfo）。
 *   C2S_2064 无 req                    —— S2C_2064 IdMsg（客户端只判 code==0，不读正文）。
 *
 * 数据源（全部真实表，未编造）：
 *   TbJiaSuTaskData 35 行 = 7 Stage × 5 任务。Stage 顺序按表内首次出现：1,2,3,4,1000,1001,1002。
 *   finishCondition 三种：
 *     F_EverydaySignin  pars=1
 *     F_HydCount        pars=100（springdaily.hyStateOf(p).day）
 *     F_KillMonsterByTid pars=`tid1#tid2,次数`（当日击杀计数来自 onMonsterDead）
 *   TbMeiRiGiftData 7 行，每个 Stage 一档每日奖励。
 *
 * 本地模型（官方没有可读的推进配置，诚实边界写进 docs/status.md）：
 *   - 从 Stage 1 开始，按 taskOrder 逐条领取；本 Stage 5 条全领完才进入表内下一个 Stage。
 *   - 任务只做一次性记录（claimed 永久保留），跨日只清 gift/kills/signin。
 *   - 每日奖励按「一天一档」发放：当日领过任意 Stage 的每日奖励后，dayReward=0，直到下一个自然日。
 *     这样避免玩家一天内连推 7 个 Stage 把 7 档每日奖励全部领走。
 *   - 日切用 UTC+8（客户端 ZhuLiZhuiGanDlg.getNextMidnightSecond 的 TIMEZONE_OFFSET=8h），
 *     fubenOpenTime 也发下一个 UTC+8 午夜的 Unix 秒，保证客户端倒计时与 dayReward 同步刷新。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { hyStateOf } from './springdaily.ts';

const SEP = String.fromCharCode(96);
const CN_OFFSET = 8 * 3600 * 1000;
const DAY_MS = 86400000;

export interface ZgTask {
  id: string;
  name: string;
  dec: string;
  stage: number;
  order: number;
  cond: string;
  pars: string;
  awards: Array<[string, number]>;
  final: boolean;
}

export interface ZgGift {
  id: string;
  stage: number;
  awards: Array<[string, number]>;
}

export interface ZgState {
  stage?: number;
  claimed?: string[];
  day?: string;
  gift?: string[];
  kills?: Record<string, number>;
  signin?: number;
}

export interface ZgTaskView {
  strValue: string;
  intValue: number;
  intValue2: number;
}

export interface ZgPanel {
  taskInfo: ZgTaskView;
  dayReward: number;
  dayRewardTime: string;
  fubenOpenTime: string;
}

export interface ZgClaimResult {
  ok: boolean;
  reason?: string;
  task?: ZgTask;
  awards: Array<[string, number]>;
  panel?: ZgPanel;
  done?: boolean;
}

export interface ZgGiftResult {
  ok: boolean;
  reason?: string;
  gift?: ZgGift;
  awards: Array<[string, number]>;
  panel?: ZgPanel;
}

let taskCache: ZgTask[] | null = null;
let giftCache: ZgGift[] | null = null;
let stageCache: number[] | null = null;

function readRows(name: string): string[][] {
  try {
    const text = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8');
    return text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
  } catch {
    return [];
  }
}

function parseAwards(raw: string): Array<[string, number]> {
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

function loadTasks(): ZgTask[] {
  const lines = readRows('TbJiaSuTaskData');
  if (lines.length < 3) return [];
  const head = lines[0].split(SEP).map((s) => s.trim());
  const col = (name: string): number => head.indexOf(name);
  const cId = col('id');
  const cDec = col('dec');
  const cCond = col('finishCondition');
  const cPars = col('finishConditionPars');
  const cAwards = col('awards');
  const cStage = col('Stage');
  const cOrder = col('taskOrder');
  const cFinal = col('finallyTask');
  const cName1 = col('name1');
  if (cId < 0 || cStage < 0 || cOrder < 0) return [];
  const out: ZgTask[] = [];
  for (let i = 2; i < lines.length; i++) {
    const r = lines[i].split(SEP);
    const id = String(r[cId] ?? '').trim();
    const stage = Number(r[cStage] ?? 0);
    const order = Number(r[cOrder] ?? 0);
    if (!id || !Number.isFinite(stage) || !Number.isFinite(order)) continue;
    out.push({
      id,
      name: cName1 >= 0 ? String(r[cName1] ?? '').trim() : '',
      dec: cDec >= 0 ? String(r[cDec] ?? '').trim() : '',
      stage,
      order,
      cond: cCond >= 0 ? String(r[cCond] ?? '').trim() : '',
      pars: cPars >= 0 ? String(r[cPars] ?? '').trim() : '',
      awards: cAwards >= 0 ? parseAwards(String(r[cAwards] ?? '')) : [],
      final: cFinal >= 0 && String(r[cFinal] ?? '').trim() === '1',
    });
  }
  return out;
}

function loadGifts(): ZgGift[] {
  const lines = readRows('TbMeiRiGiftData');
  if (lines.length < 3) return [];
  const head = lines[0].split(SEP).map((s) => s.trim());
  const cId = head.indexOf('id');
  const cAwards = head.indexOf('awards');
  const cStage = head.indexOf('Stage');
  if (cId < 0 || cAwards < 0 || cStage < 0) return [];
  const out: ZgGift[] = [];
  for (let i = 2; i < lines.length; i++) {
    const r = lines[i].split(SEP);
    const id = String(r[cId] ?? '').trim();
    const stage = Number(r[cStage] ?? 0);
    if (!id || !Number.isFinite(stage)) continue;
    out.push({ id, stage, awards: parseAwards(String(r[cAwards] ?? '')) });
  }
  return out;
}

export function zgTasks(): ZgTask[] {
  return (taskCache ??= loadTasks());
}

export function zgGifts(): ZgGift[] {
  return (giftCache ??= loadGifts());
}

/** Stage 顺序按表内首次出现（1,2,3,4,1000,1001,1002），不按数字大小。 */
export function zgStages(): number[] {
  if (stageCache) return stageCache;
  const seen = new Set<number>();
  const out: number[] = [];
  for (const t of zgTasks()) {
    if (seen.has(t.stage)) continue;
    seen.add(t.stage);
    out.push(t.stage);
  }
  stageCache = out;
  return out;
}

export function zgTasksOfStage(stage: number): ZgTask[] {
  return zgTasks().filter((t) => t.stage === stage).sort((a, b) => a.order - b.order);
}

export function zgTaskById(id: string): ZgTask | null {
  return zgTasks().find((t) => t.id === String(id ?? '').trim()) ?? null;
}

export function zgGiftOf(stage: number): ZgGift | null {
  return zgGifts().find((g) => g.stage === stage) ?? null;
}

/** UTC+8 自然日键（与客户端 ZhuLiZhuiGanDlg 的每日倒计时同一边界）。 */
export function zgDayKey(now = Date.now()): string {
  return new Date(now + CN_OFFSET).toISOString().slice(0, 10);
}

/** 下一个 UTC+8 午夜的 Unix 秒（客户端直接与 getSvrTimeSecond() 相减）。 */
export function zgNextMidnightSec(now = Date.now()): number {
  const cn = now + CN_OFFSET;
  const nextMs = Math.floor(cn / DAY_MS) * DAY_MS + DAY_MS - CN_OFFSET;
  return Math.floor(nextMs / 1000);
}

function ensure(p: PlayerRecord, now = Date.now()): ZgState {
  const day = zgDayKey(now);
  const st = (p.zgzl ??= {});
  if (String(st.day ?? '') !== day) {
    st.day = day;
    st.gift = [];
    st.kills = {};
    st.signin = 0;
  }
  if (!Array.isArray(st.claimed)) st.claimed = [];
  if (!Array.isArray(st.gift)) st.gift = [];
  if (!st.kills || typeof st.kills !== 'object') st.kills = {};
  const stages = zgStages();
  if (stages.length && !stages.includes(Number(st.stage))) st.stage = stages[0];
  return st;
}

export function zgStateOf(p: PlayerRecord | null | undefined, now = Date.now()): ZgState | null {
  if (!p) return null;
  return ensure(p, now);
}

/** 当前任务：本 Stage 第一条未领；本 Stage 全领完则推进到表内下一个 Stage。 */
export function zgCurrent(p: PlayerRecord | null | undefined, now = Date.now()): { stage: number; task: ZgTask | null; done: boolean } {
  const stages = zgStages();
  if (!p) return { stage: stages[0] ?? 1, task: null, done: true };
  const st = ensure(p, now);
  if (!stages.length) return { stage: Number(st.stage) || 1, task: null, done: true };
  const claimed = new Set(st.claimed ?? []);
  let idx = stages.indexOf(Number(st.stage));
  if (idx < 0) idx = 0;
  for (let i = idx; i < stages.length; i++) {
    const stage = stages[i];
    const t = zgTasksOfStage(stage).find((x) => !claimed.has(x.id));
    st.stage = stage;
    if (t) return { stage, task: t, done: false };
  }
  return { stage: stages[stages.length - 1], task: null, done: true };
}

function zgLastTask(): ZgTask | null {
  const stages = zgStages();
  if (!stages.length) return null;
  const list = zgTasksOfStage(stages[stages.length - 1]);
  return list.length ? list[list.length - 1] : null;
}

/** 任务进度与目标。未知条件一律 0/1，永不可领（不猜官方语义）。 */
export function zgProgress(p: PlayerRecord | null | undefined, task: ZgTask, now = Date.now()): { progress: number; target: number } {
  if (!p || !task) return { progress: 0, target: 1 };
  const st = ensure(p, now);
  const pars = String(task.pars ?? '').trim();
  if (task.cond === 'F_EverydaySignin') {
    return { progress: Math.min(1, Math.max(0, Math.trunc(Number(st.signin) || 0))), target: Math.max(1, Math.trunc(Number(pars) || 1)) };
  }
  if (task.cond === 'F_HydCount') {
    const hy = hyStateOf(p, now);
    return { progress: Math.max(0, Math.trunc(Number(hy.day) || 0)), target: Math.max(1, Math.trunc(Number(pars) || 1)) };
  }
  if (task.cond === 'F_KillMonsterByTid') {
    const parts = pars.split(',');
    const tids = String(parts[0] ?? '').split('#').map((s) => s.trim()).filter(Boolean);
    const target = Math.max(1, Math.trunc(Number(parts[1] ?? 1) || 1));
    let progress = 0;
    for (const tid of tids) progress += Math.max(0, Math.trunc(Number(st.kills?.[tid] ?? 0) || 0));
    return { progress, target };
  }
  return { progress: 0, target: 1 };
}

/** taskInfo：intValue2 1=进行中 2=可领 3=已领（客户端据此灰显 pub_btn_13）。 */
export function zgTaskView(p: PlayerRecord | null | undefined, task: ZgTask, now = Date.now(), forceStatus?: number): ZgTaskView {
  const st = p ? ensure(p, now) : null;
  const claimed = !!st && (st.claimed ?? []).includes(task.id);
  const { progress, target } = zgProgress(p, task, now);
  const status = forceStatus ?? (claimed ? 3 : progress >= target ? 2 : 1);
  return { strValue: task.id, intValue: Math.min(progress, target), intValue2: status };
}

function giftReady(p: PlayerRecord, now = Date.now()): boolean {
  const st = ensure(p, now);
  if ((st.gift ?? []).length) return false;
  const cur = zgCurrent(p, now);
  if (cur.done || !cur.task) return false;
  return !!zgGiftOf(cur.stage);
}

/** 2062 面板。全部阶段完成后仍回最后一条真实任务（status=3），避免客户端 getData(空串) 抛错。 */
export function zgPanel(p: PlayerRecord | null | undefined, now = Date.now()): ZgPanel {
  const base: ZgPanel = {
    taskInfo: { strValue: '', intValue: 0, intValue2: 3 },
    dayReward: 0,
    dayRewardTime: String(now),
    fubenOpenTime: String(zgNextMidnightSec(now)),
  };
  if (!p) return base;
  const cur = zgCurrent(p, now);
  const task = cur.task ?? zgLastTask();
  if (!task) return base;
  return {
    taskInfo: zgTaskView(p, task, now, cur.done ? 3 : undefined),
    dayReward: !cur.done && giftReady(p, now) ? 1 : 0,
    dayRewardTime: String(now),
    fubenOpenTime: String(zgNextMidnightSec(now)),
  };
}

/** 2061 的 it：还有未完成任务就显示按钮。 */
export function zgVisible(p: PlayerRecord | null | undefined, now = Date.now()): number {
  if (!p) return 0;
  return zgCurrent(p, now).done ? 0 : 1;
}

export function zgClaim(p: PlayerRecord | null | undefined, taskIdRaw: unknown, now = Date.now()): ZgClaimResult {
  if (!p) return { ok: false, reason: 'no-player', awards: [] };
  const id = String(taskIdRaw ?? '').trim();
  const cur = zgCurrent(p, now);
  if (cur.done || !cur.task) return { ok: false, reason: 'done', awards: [] };
  if (id !== cur.task.id) return { ok: false, reason: 'not-current', awards: [] };
  const st = ensure(p, now);
  if ((st.claimed ?? []).includes(id)) return { ok: false, reason: 'already', awards: [] };
  const { progress, target } = zgProgress(p, cur.task, now);
  if (progress < target) return { ok: false, reason: 'not-ready', awards: [] };
  st.claimed!.push(id);
  const after = zgCurrent(p, now);
  return { ok: true, task: cur.task, awards: cur.task.awards.map((a) => [a[0], a[1]] as [string, number]), panel: zgPanel(p, now), done: after.done };
}

export function zgClaimGift(p: PlayerRecord | null | undefined, now = Date.now()): ZgGiftResult {
  if (!p) return { ok: false, reason: 'no-player', awards: [] };
  const cur = zgCurrent(p, now);
  if (cur.done || !cur.task) return { ok: false, reason: 'done', awards: [] };
  const g = zgGiftOf(cur.stage);
  if (!g) return { ok: false, reason: 'no-gift', awards: [] };
  const st = ensure(p, now);
  if ((st.gift ?? []).length) return { ok: false, reason: 'already', awards: [] };
  st.gift = [g.id];
  return { ok: true, gift: g, awards: g.awards.map((a) => [a[0], a[1]] as [string, number]), panel: zgPanel(p, now) };
}

/** 任意签到领取计入 F_EverydaySignin（452/732/1942 成功分支调用）。 */
export function zgOnSignin(p: PlayerRecord | null | undefined, now = Date.now()): boolean {
  if (!p) return false;
  const st = ensure(p, now);
  if (Math.trunc(Number(st.signin) || 0) >= 1) return false;
  st.signin = 1;
  return true;
}

/** 怪物死亡计入 F_KillMonsterByTid（onMonsterDead 调用），返回该 tid 当日累计。 */
export function zgOnKill(p: PlayerRecord | null | undefined, tIdRaw: unknown, count = 1, now = Date.now()): number {
  if (!p) return 0;
  const tid = String(tIdRaw ?? '').trim();
  if (!tid) return 0;
  const st = ensure(p, now);
  const n = Math.max(1, Math.trunc(Number(count) || 1));
  const next = Math.max(0, Math.trunc(Number(st.kills?.[tid] ?? 0) || 0)) + n;
  st.kills![tid] = next;
  return next;
}

/** GM 测试钩子：清空整块台账。 */
export function zgReset(p: PlayerRecord | null | undefined): boolean {
  if (!p) return false;
  delete p.zgzl;
  return true;
}
