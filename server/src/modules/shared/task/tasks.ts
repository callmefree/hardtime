/** 任务系统：读 TaskData.txt，管玩家的任务状态与进度。
 *
 * 客户端的任务 UI 全靠这几条消息驱动：
 * - `S2C_428 IdMsg{str}`        可接任务（NPC 头顶出感叹号）
 * - `S2C_421 IntStr2Msg`        把任务塞进进行中列表（`strValue`=任务 id，`intValue`=状态，`strValue2`=限时）
 * - `S2C_423 Accepttask`        进度/状态变化（`list:[{it1:目标序号, it2:当前值}]`）
 * - `S2C_422 IdStrs`            提交成功（客户端里叫 `submitTaskCallBack`）
 * 任务状态：0 可接 / 1 已接 / 2 已完成待提交 / 3 已通过。
 */
import { readFileSync } from 'node:fs';

export const TASK_CAN_ACCEPT = 0;
export const TASK_ACCEPTED = 1;
export const TASK_COMPLETE = 2;
export const TASK_PASSED = 3;

export interface TaskDef {
  id: string;
  name: string;
  type: string;
  typeName: string;
  lv: string;
  acceptNpcId: string;
  relayNpcId: string;
  nextTask: string;
  desc: string;
  relayDesc: string;
  finishCondition: string;
  finishConditionPars: string;
  finishResult: string;
  finishResultPars: string;
  raw: Record<string, string>;
}

const TASKFILE = new URL('../../../../data/config/TaskData.txt', import.meta.url).pathname;
let TASKS: Map<string, TaskDef> | null = null;

function splitRows(path: string): Record<string, string>[] {
  const text = readFileSync(path, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const cols = lines[0].split('`');
  const out: Record<string, string>[] = [];
  // TaskData.txt 第 1 行是列名、第 2 行是类型声明（`string`int`...），数据从第 3 行（下标 2）起。
  // 早前从 i=1 起会把类型行当成一条任务，造出 id="string" 的假任务（r284 审计发现）。
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('`');
    const row: Record<string, string> = {};
    cols.forEach((k, j) => { row[k] = c[j] ?? ''; });
    out.push(row);
  }
  return out;
}

export function loadTasks(): Map<string, TaskDef> {
  if (TASKS) return TASKS;
  const m = new Map<string, TaskDef>();
  for (const r of splitRows(TASKFILE)) {
    if (!r.id) continue;
    m.set(r.id, {
      id: r.id, name: r.name, type: r.type, typeName: r.typeName, lv: r.lv,
      acceptNpcId: r.acceptNpcId, relayNpcId: r.relayNpcId, nextTask: r.nextTask,
      desc: r.desc, relayDesc: r.relayDesc,
      finishCondition: r.finishCondition, finishConditionPars: r.finishConditionPars,
      finishResult: r.finishResult, finishResultPars: r.finishResultPars,
      raw: r,
    });
  }
  TASKS = m;
  return m;
}

export function getTask(id: string): TaskDef | undefined {
  return loadTasks().get(id);
}

export type TaskGoalKind =
  /** 按 tid 精确击杀（F_KillMonsterByTid / F_KillMonRandomByTid） */
  | 'kill'
  /** 按怪物属性击杀（F_KillMonsterSType / F_KillMonsterMType / F_KillMonsterByQuality） */
  | 'kill-filter'
  /** 由服务端状态直接算进度（交物品 / 等级 / 副本通关 / 活跃度） */
  | 'state'
  /** 空条件：纯对话，接了就算完成 */
  | 'talk'
  /** 条件在仓库里没有可判定数据源 —— 显式标记，不再静默当成「对话任务」 */
  | 'auto';

export interface TaskGoal {
  kind: TaskGoalKind;
  /** 需要击杀的怪 tid 列表（kind=kill） */
  tids: string[];
  /** 需要达成的数量 */
  need: number;
  /** 每次击杀/动作计几点（finishConditionPars 第 3 段；全表恒 1，语义见 goalOf） */
  per?: number;
  /** kind=kill-filter 的过滤字段（MonsterData.txt 的列名） */
  filter?: { field: 'subType' | 'mainType' | 'quality'; value: string };
  /** kind=state 的判定名 */
  state?: 'item' | 'level' | 'fuben-clear' | 'hyd';
  /** kind=state 的参数：item=tempId / fuben-clear=mapId / level=目标等级 / hyd=目标活跃度 */
  arg?: string;
  /** 原始 finishCondition，日志与审计用 */
  cond: string;
}

/** 计算 state 类进度所需的服务器状态快照。 */
export interface TaskEnv {
  bagCountOf: (tempId: string) => number;
  level: number;
  fubenClearCount: (mapId: string) => number;
  hydCount: number;
}

/** 解析 finishCondition / finishConditionPars。
 *
 * 见过三种：`F_KillMonsterByTid` + `Mb1001003,3`；
 * `F_KillMonRandomByTid` + `Mb1001001#Mb1001002,3,1`（# 分隔多个 tid）；
 * `F_SubmitItem` + `I0010005,1`（交物品，需要背包里真有这么多）。
 * 空条件＝纯对话任务（接了就完成）。
 */
export function goalOf(t: TaskDef): TaskGoal {
  const cond = t.finishCondition;
  const pars = t.finishConditionPars;
  const base: TaskGoal = { kind: 'talk', tids: [], need: 0, cond };
  if (!cond) return base;
  if (cond === 'F_KillMonsterByTid' || cond === 'F_KillMonRandomByTid') {
    const parts = pars.split(',');
    const tids = parts[0].split('#').filter(Boolean);
    const need = Number(parts[1] || 1) || 1;
    // 第 3 段（`Mb1001001#Mb1001002,3,1` 末尾那个 1）：本地 TaskData 里 355 行
    //   F_KillMonRandomByTid + 3 行 F_KillMonsterByTid 全为 1，官方 6 份抓包**没有**这类任务
    //   的进度帧（423 只有 TH002），属 inferred。按「每次击杀计 per 点」解释：1 = 每杀 1 只 +1。
    //   不是掉率（1 与必掉不可区分；且客户端 getTaskConditions 只取 a[1] 当分母、从不读 a[2]）。
    //   非 1 的值一律按 1 兜底，由 tools/check-quest-progress-display.mjs 报警要求重新取证。
    const perRaw = Math.floor(Number(parts[2] ?? 1));
    const per = Number.isFinite(perRaw) && perRaw >= 1 ? Math.min(need, perRaw) : 1;
    return { ...base, kind: 'kill', tids, need, per };
  }
  // 第 269 轮：按怪物属性击杀。pars 形如 `103,200`（subType=103，需要 200 只），
  //   列名取自 MonsterData.txt 的真实列 quality / mainType / subType。
  const filterField: Record<string, 'subType' | 'mainType' | 'quality'> = {
    F_KillMonsterSType: 'subType',
    F_KillMonsterMType: 'mainType',
    F_KillMonsterByQuality: 'quality',
  };
  const ff = filterField[cond];
  if (ff) {
    const parts = pars.split(',');
    const value = (parts[0] ?? '').trim();
    const need = Number(parts[1] || 1) || 1;
    return { ...base, kind: 'kill-filter', need, filter: { field: ff, value } };
  }
  // 第 269 轮：能直接用服务端状态判定的条件（不再「接了就算完成」）。
  if (cond === 'F_SubmitItem') {
    const parts = pars.split(',');
    return { ...base, kind: 'state', state: 'item', arg: (parts[0] ?? '').trim(), need: Number(parts[1] || 1) || 1 };
  }
  if (cond === 'F_PlayerLevel') {
    return { ...base, kind: 'state', state: 'level', arg: pars.trim(), need: Number(pars || 1) || 1 };
  }
  if (cond === 'F_CopyMapSucc') {
    const parts = pars.split(',');
    return { ...base, kind: 'state', state: 'fuben-clear', arg: (parts[0] ?? '').trim(), need: Number(parts[1] || 1) || 1 };
  }
  if (cond === 'F_HydCount') {
    return { ...base, kind: 'state', state: 'hyd', need: Number(pars || 1) || 1 };
  }
  // 其余条件（装备等级 / 商店购买 / 抽卡 / 天赋 / 签到 …）没有可复算的权威数据源：
  //   显式标 auto，由调用方决定兜底并打审计日志，绝不伪装成「真实进度」。
  return { ...base, kind: 'auto' };
}

/** state 类任务的当前进度（0..need）。 */
export function stateProgressOf(g: TaskGoal, env: TaskEnv): number {
  if (g.kind !== 'state') return 0;
  let cur = 0;
  if (g.state === 'item') cur = env.bagCountOf(String(g.arg ?? ''));
  else if (g.state === 'level') cur = env.level;
  else if (g.state === 'fuben-clear') cur = env.fubenClearCount(String(g.arg ?? ''));
  else if (g.state === 'hyd') cur = env.hydCount;
  return Math.max(0, Math.min(g.need, cur));
}

/** 任务进度槽位（存档里的 TaskState 窄化形；本文件不 import core/store，避免环）。 */
export interface TaskProgressSlot { count: number[]; status: number }

/** 任务进度的**唯一口径**：一个标量。
 *
 *  证据（第 20J 轮）：客户端 TaskManager.addTaskById 建任务时 count=[0]；官服 6 份抓包里
 *  1550 帧 S2C_423 全部 {it1:0}（TH002 击杀数 301→302→303 单槽递增）。所以服务端也只有一个槽；
 *  历史存档里被「按 tid 分槽」写坏的 count（[0,2]）在这里按**总和**折算，切口径不丢进度。 */
export function taskCountOf(count: readonly number[] | null | undefined): number {
  if (!Array.isArray(count)) return 0;
  let n = 0;
  for (const v of count) n += Number(v) || 0;
  return n;
}

/** 击杀类任务推进一次（调用方已确认命中 tid / 过滤条件）：返回新进度；
 *  已满且已置可提交时返回 null（调用方不回包，也不重复累加）。
 *  进度始终写回单槽 [n]，与客户端 count=[0]、官服 {it1:0} 同口径。 */
export function advanceTaskCount(t: TaskProgressSlot, goal: TaskGoal): number | null {
  const before = taskCountOf(t.count);
  if (before >= goal.need && t.status === TASK_COMPLETE) return null;
  const next = Math.min(goal.need, before + Math.max(1, goal.per ?? 1));
  t.count = [next];
  return next;
}

/** 客户端展示用的任务文本占位符，等真正接上再说，这里只保留结构化信息。 */
export function describe(t: TaskDef): string {
  return `${t.id} ${t.typeName}/${t.name}`;
}
