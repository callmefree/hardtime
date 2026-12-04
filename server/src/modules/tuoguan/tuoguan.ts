// 第 167 轮：托管加时间 TuoGuan —— C2S_410 / 推送 411 / C2S_412
//
// 三号只存在于热更表（proto/hot/msgmap.json）：410 req=- resp=RobotAccepttask；
// 411 req=- resp=Accepttask；412 req=IdMsg resp=IdMsg。旧表（proto/msgmap.json）这
// 三号的 req/resp 全缺 ⇒ handler 必须先 isHot() 判空 ack，绝不能 ctx.send
// （否则撞 "no response type for msgId"：编码只打日志、帧发不出去）。
//
// 客户端契约（client-hot/TuoGuanAddTimeDlg.ts 全文读过，改本文件前请复核）：
//   * renderItem 里 N=getData(TuoGuanTimeLimitData,e.id) 后裸读 N.desc / N.addTimeLimit / N.cmd，
//     进度 E=e.list[0].it2 / getTaskConditions(...)[1] ⇒ 每行 list 必须 >=1 项、
//     Accepttask.id 必须落在 '1'..'6'（否则 N=undefined 直接 TypeError）。
//   * status 1 + N.cmd 非空 → 「前往」按钮（doCmdOption(N.cmd)）；status 1 无 cmd → 「未完成」；
//     status 2 → 「领取」（点击发 C2S_412{str:id}）；status 3 → 已完成遮罩。
//   * onUpdateTask(S2C_412) 用 taskInfo.find(t=>t.id===i.str) 回写 status=3，并把
//     Number(addTimeLimit) 累加进 playerData.tgTaskAddTime ⇒ 服务端必须先发 410 再发 412，
//     412 的 str 必须回显请求里的任务 id。
//   * MainGuaJiBtnView.start() 进主界面即发 C2S_410，用 robotTask.some(x=>3!=x.status) 决定加时间按钮；
//     S2C_411 走 EventType.TUOGUADTIME_TASK 刷新单条（本文件 tgTaskBody 就是它的载荷）。
//
// 进度条件（TuoGuanTimeLimitData.finishCondition / finishConditionPars，实测 6 行）：
//   F_AccPlayerLevel    pars='20'                → 角色等级
//   F_JoinGuild         pars='1'                 → 有公会即满
//   F_KillMonsterByTid  pars='S_Bs2001004,1'     → 杀怪台账（S_ 只是官方表的分组标记，比对时剥掉）
//   F_EquipLevels       pars='40'                → 已穿装备 itemLv 均值（与 index.ts equipLvOf 同口径）
//   F_GetEquip          pars='1'                 → 背包/身上的装备件数
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { getEquip, isEquipId } from '../shared/equip/equips.ts';

const SEP = String.fromCharCode(96);
const cfgUrl = (name: string): string => new URL('../../../data/config/' + name, import.meta.url).pathname;

export interface TgRow {
  id: string;
  desc: string;
  cond: string;
  pars: string;
  /** addTimeLimit：小时（表里是 '0.5' / '1' 这样的字符串） */
  hours: number;
  cmd: string;
}

let rowsCache: TgRow[] | null = null;

export function tgRows(): TgRow[] {
  if (rowsCache) return rowsCache;
  let rows: TgRow[] = [];
  try {
    const lines = readFileSync(cfgUrl('TuoGuanTimeLimitData.txt'), 'utf8')
      .split('\n').map((s) => s.replace(/\r$/, ''));
    const head = String(lines[0] ?? '').split(SEP);
    const col = (c: string[], f: string): string => {
      const i = head.indexOf(f);
      return i >= 0 ? String(c[i] ?? '').trim() : '';
    };
    rows = lines.slice(2)
      .map((l) => l.split(SEP))
      .filter((c) => String(c[0] ?? '').trim() !== '')
      .map((c) => ({
        id: String(c[0]).trim(),
        desc: col(c, 'desc'),
        cond: col(c, 'finishCondition'),
        pars: col(c, 'finishConditionPars'),
        hours: Number(col(c, 'addTimeLimit')) || 0,
        cmd: col(c, 'cmd'),
      }));
  } catch {
    rows = [];
  }
  rowsCache = rows;
  return rows;
}

export function tgRowOf(idRaw: unknown): TgRow | null {
  const id = String(idRaw ?? '').trim();
  return tgRows().find((r) => r.id === id) ?? null;
}

/** 装等：已穿装备（bag 2/3）itemLv 均值，无装备 0 —— 与 index.ts:10910 equipLvOf 同口径。 */
export function tgEquipLv(p: PlayerRecord): number {
  const worn = p.items.filter((it) => (it.bag ?? 0) === 2 || (it.bag ?? 0) === 3);
  if (!worn.length) return 0;
  let sum = 0;
  for (const it of worn) sum += getEquip(it.tempId)?.itemLv || 1;
  return Math.floor(sum / worn.length);
}

/** 杀怪台账（唯一写入口：C2S_111 死亡分支）。 */
export function tgKillNote(p: PlayerRecord, tidRaw: string): void {
  const tid = String(tidRaw ?? '').trim();
  if (!tid) return;
  const st = (p.tuoguan ??= {});
  const kills = (st.kills ??= {});
  kills[tid] = (kills[tid] ?? 0) + 1;
}

function tgKillCount(p: PlayerRecord, tidRaw: string): number {
  const tid = String(tidRaw ?? '').trim().replace(/^S_/, '');
  if (!tid) return 0;
  let n = 0;
  for (const [k, v] of Object.entries(p.tuoguan?.kills ?? {})) {
    if (String(k).replace(/^S_/, '') === tid) n += Number(v) || 0;
  }
  return n;
}

const num = (s: string): number => {
  const n = Number(String(s ?? '').trim());
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
};

export interface TgProgress { cur: number; max: number }

export function tgProgress(p: PlayerRecord, row: TgRow): TgProgress {
  const parts = String(row.pars ?? '').split(',');
  if (row.cond === 'F_AccPlayerLevel') return { cur: Math.max(0, p.lv), max: num(parts[0] ?? '') };
  if (row.cond === 'F_JoinGuild') return { cur: p.guild ? 1 : 0, max: num(parts[0] ?? '') };
  if (row.cond === 'F_KillMonsterByTid') return { cur: tgKillCount(p, parts[0] ?? ''), max: num(parts[1] ?? '') };
  if (row.cond === 'F_EquipLevels') return { cur: tgEquipLv(p), max: num(parts[0] ?? '') };
  if (row.cond === 'F_GetEquip') {
    return { cur: p.items.filter((it) => isEquipId(it.tempId)).length, max: num(parts[0] ?? '') };
  }
  return { cur: 0, max: num(parts[0] ?? '') };
}

/** 状态：2 = 条件已满可领，3 = 已领，1 = 未完成（客户端三种按钮的分支）。 */
export function tgStatusOf(p: PlayerRecord, row: TgRow): number {
  if ((p.tuoguan?.claimed?.[row.id] ?? 0) === 3) return 3;
  const pr = tgProgress(p, row);
  return pr.cur >= pr.max ? 2 : 1;
}

export interface TgTaskBody { id: string; status: number; list: { it1: number; it2: number }[] }

export function tgTaskBody(p: PlayerRecord, row: TgRow): TgTaskBody {
  const pr = tgProgress(p, row);
  return {
    id: row.id,
    status: tgStatusOf(p, row),
    // list[0].it2 就是客户端显示的「当前进度」，且它必须存在（空 repeated 在 defaults:false 下 = undefined）
    list: [{ it1: 0, it2: Math.min(pr.cur, pr.max) }],
  };
}

export function tgPayload(p: PlayerRecord): { robotTask: TgTaskBody[] } {
  return { robotTask: tgRows().map((r) => tgTaskBody(p, r)) };
}

/**
 * C2S_412：领取某条加时间档。加时长只落档（addMs），客户端自己按 addTimeLimit 累加显示值；
 * 服务端没有「托管总时长上限」协议，故不做上限裁剪。
 */
export function tgClaim(p: PlayerRecord, idRaw: unknown): { ok: boolean; row: TgRow | null; reason: string; addMs: number } {
  const row = tgRowOf(idRaw);
  if (!row) return { ok: false, row: null, reason: 'unknown-id', addMs: 0 };
  const st = (p.tuoguan ??= {});
  const claimed = (st.claimed ??= {});
  if ((claimed[row.id] ?? 0) === 3) return { ok: false, row, reason: 'claimed', addMs: 0 };
  const pr = tgProgress(p, row);
  if (pr.cur < pr.max) return { ok: false, row, reason: 'unfinished(' + pr.cur + '/' + pr.max + ')', addMs: 0 };
  claimed[row.id] = 3;
  const addMs = Math.round(row.hours * 3600_000);
  st.addMs = (st.addMs ?? 0) + addMs;
  return { ok: true, row, reason: 'ok', addMs };
}
