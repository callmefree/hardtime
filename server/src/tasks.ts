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

const TASKFILE = new URL('../data/config/TaskData.txt', import.meta.url).pathname;
let TASKS: Map<string, TaskDef> | null = null;

function splitRows(path: string): Record<string, string>[] {
  const text = readFileSync(path, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const cols = lines[0].split('`');
  const out: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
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

export interface TaskGoal {
  kind: 'kill' | 'talk';
  /** 需要击杀的怪 tid 列表 */
  tids: string[];
  /** 需要击杀的数量 */
  need: number;
}

/** 解析 finishCondition / finishConditionPars。
 *
 * 见过两种：`F_KillMonsterByTid` + `Mb1001003,3`；
 * `F_KillMonRandomByTid` + `Mb1001001#Mb1001002,3,1`（# 分隔多个 tid）。
 * 空条件＝纯对话任务（接了就完成）。
 */
export function goalOf(t: TaskDef): TaskGoal {
  const cond = t.finishCondition;
  const pars = t.finishConditionPars;
  if (!cond) return { kind: 'talk', tids: [], need: 0 };
  if (cond === 'F_KillMonsterByTid' || cond === 'F_KillMonRandomByTid') {
    const parts = pars.split(',');
    const tids = parts[0].split('#').filter(Boolean);
    const need = Number(parts[1] || 1) || 1;
    return { kind: 'kill', tids, need };
  }
  // 其他条件先当成对话任务，避免任务链卡死
  return { kind: 'talk', tids: [], need: 0 };
}

/** 客户端展示用的任务文本占位符，等真正接上再说，这里只保留结构化信息。 */
export function describe(t: TaskDef): string {
  return `${t.id} ${t.typeName}/${t.name}`;
}
