// batch60：统一的活动任务进度求值器（冒险指南 maoXianData / 新兵训练 xinBing*Data 共用）。
// 背景：旧实现把进度写死 0 / 按「完成标记/行序」决定可领，导致满进度仍显示未完成（冒险指南全部 0/50），
//       或进度 0 却能领取（新兵训练）。这里按 finishCondition 从真实台账复算进度：
//  - F_KillMonsterMType   ← p.zhanQian.mtypeAll[mainType]（zqtOnKill 每次击杀记）/ 回退 p.hyTask.mtypeAll
//  - F_KillMonsterByTid   ← p.zhanQian.killsAll[tid]（去 S_ 前缀）
//  - F_KillMonsterByQuality ← p.zhanQian.qualityAll[quality]（batch60 新增，zqtOnKill 带 MonsterData.quality）
//  - F_EquipLevels        ← 已穿装备 itemLv 均值（与 tuoguan.tgEquipLv 同口径）
//  - F_FinishTaskMType    ← p.doneTasks 中 TaskData.type==mtype 的条数
//  - F_CardNum            ← Object.keys(p.cards).length；F_CardLevels ← 藏品等级求和
//  - F_ChenShanLevel / F_XunLianYingLevel / F_GouHuoLevel ← 对应存档等级
//  - F_Decompose          ← p.decomposeTotal（batch60 在 C2S_59 分解成功时累加 r.removed.length）
//  - F_RechargeLimit      ← p.recharge.total（与累充活动同源）
// batch61 新增：F_CostGold 累计消费钻石 ← p.diamondSpent；F_CopyMapSucc ← p.fubenClears；
//   F_KillMonsterMTypeById ← p.zhanQian.killsAll/zhanQian.kills（去 S_ 前缀）。
// 仍无权威数据源的条件（F_Adventure / 装备精造分等）known=false，调用方按 0、不可领处理。
import type { PlayerRecord } from '../../../core/store.ts';
import { diamondSpentOf } from '../../../core/spend.ts';
import { getEquip } from '../equip/equips.ts';
import { getTask } from '../task/tasks.ts';

const numOf = (v: unknown, d = 0): number => { const n = Number(String(v ?? '').trim()); return Number.isFinite(n) ? Math.trunc(n) : d; };
const partsOf = (pars: unknown): string[] => String(pars ?? '').split(',').map((s) => s.trim());
const normTid = (v: unknown): string => String(v ?? '').trim().replace(/^S_/, '');

export interface CondProgress { cur: number; target: number; known: boolean }

/** 已穿装备（bag 2/3）的 itemLv 均值。 */
export function equipLevelAvg(p: PlayerRecord | null | undefined): number {
  const worn = (p?.items ?? []).filter((it) => (it.bag ?? 0) === 2 || (it.bag ?? 0) === 3);
  if (!worn.length) return 0;
  let sum = 0;
  for (const it of worn) sum += getEquip(it.tempId)?.itemLv || 1;
  return Math.floor(sum / worn.length);
}

function killCountByTid(p: PlayerRecord, tids: string[]): number {
  const want = new Set(tids.map(normTid).filter(Boolean));
  if (!want.size) return 0;
  let n = 0;
  for (const [k, v] of Object.entries(p.zhanQian?.killsAll ?? {})) {
    if (want.has(normTid(k))) n += Math.max(0, Math.trunc(Number(v) || 0));
  }
  if (n > 0) return n;
  for (const [k, v] of Object.entries(p.tuoguan?.kills ?? {})) {
    if (want.has(normTid(k))) n += Math.max(0, Math.trunc(Number(v) || 0));
  }
  return n;
}

export function condProgress(p: PlayerRecord | null | undefined, condRaw: unknown, parsRaw: unknown): CondProgress {
  const cond = String(condRaw ?? '').trim();
  const parts = partsOf(parsRaw);
  const last = numOf(parts[parts.length - 1], 1);
  const unknown = (target = last): CondProgress => ({ cur: 0, target: Math.max(1, target || 1), known: false });
  if (!cond) return unknown();
  if (!p) return unknown();
  let cur = 0;
  let target = 1;
  switch (cond) {
    case 'F_KillMonsterMType': {
      target = numOf(parts[1], 1);
      const mt = parts[0] ?? '';
      cur = Math.max(0, numOf(p.zhanQian?.mtypeAll?.[mt], 0)) || Math.max(0, numOf(p.hyTask?.mtypeAll?.[mt], 0));
      break;
    }
    case 'F_KillMonsterByTid': {
      target = numOf(parts[1], 1);
      cur = killCountByTid(p, String(parts[0] ?? '').split('#'));
      break;
    }
    case 'F_KillMonsterByQuality': {
      target = numOf(parts[1], 1);
      cur = Math.max(0, numOf(p.zhanQian?.qualityAll?.[parts[0] ?? ''], 0));
      break;
    }
    case 'F_EquipLevels': {
      target = numOf(parts[0], 1);
      cur = equipLevelAvg(p);
      break;
    }
    case 'F_FinishTaskMType': {
      target = numOf(parts[1], 1);
      const mt = parts[0] ?? '1';
      for (const id of p.doneTasks ?? []) { const t = getTask(String(id)); if (t && String(t.type) === mt) cur += 1; }
      break;
    }
    case 'F_CardNum': {
      target = numOf(parts[0], 1);
      cur = Object.keys(p.cards ?? {}).length;
      break;
    }
    case 'F_CardLevels': {
      target = numOf(parts[0], 1);
      for (const c of Object.values(p.cards ?? {})) cur += Math.max(0, numOf((c as { lv?: number })?.lv, 0));
      break;
    }
    case 'F_ChenShanLevel': {
      target = numOf(parts[0], 1);
      cur = Math.max(0, numOf(p.chenshan?.lv, 0));
      break;
    }
    case 'F_XunLianYingLevel': {
      target = numOf(parts[0], 1);
      cur = Math.max(0, numOf(p.xunlian?.['0']?.lv, 0));
      break;
    }
    case 'F_GouHuoLevel': {
      target = numOf(parts[0], 1);
      cur = Math.max(0, numOf(p.gouHuo?.['0']?.lv, 0));
      break;
    }
    case 'F_Decompose': {
      target = numOf(parts[0], 1);
      cur = Math.max(0, numOf(p.decomposeTotal, 0));
      break;
    }
    case 'F_RechargeLimit': {
      target = last;
      cur = Math.max(0, numOf((p as { recharge?: { total?: number } }).recharge?.total, 0));
      break;
    }
    case 'F_CostGold': {
      const goal = Math.max(0, last);
      return { cur: diamondSpentOf(p), target: goal, known: true };
    }
    case 'F_CopyMapSucc': {
      const mapId = normTid(parts[0]);
      target = numOf(parts[1], 1);
      cur = Math.max(0, numOf(p.fubenClears?.[mapId], 0));
      break;
    }
    case 'F_KillMonsterMTypeById': {
      target = numOf(parts[2], 1);
      cur = killCountByTid(p, [String(parts[1] ?? '')]);
      break;
    }
    default:
      return unknown();
  }
  return { cur: Math.max(0, Math.trunc(cur)), target: Math.max(1, Math.trunc(target)), known: true };
}
