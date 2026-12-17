// 第 115 轮：春节活动巅峰榜 SpringPeakRankSubView 族 2042/2044/2047（只读）。
//
// 客户端 client-hot/SpringPeakRankSubView.ts：
//   2042 {str:rankId} -> DianFengRankInfo，rankId 必须是 hd_chongqian / hd_costgold 原样回显；
//   2044 {str:taskId} 领任务奖 -> 空回包，客户端只认 code==0 再重发 2042；
//   2047 {str:rankId} 礼包按钮 -> 空回包，客户端只认 code==0 再发 2046 + dayUpdate。
// 2044/2047 在 HOT 表里只有 req(IdMsg) 没有 resp，必须走 ctx.push(id,null) 才能
// 既发出 code=0 的空帧（客户端消费）又被 coverage-hot.mjs 计入 s2cSent。
//
// 配置表：SpringLiBaoData / SpringHuodongRankData / SpringHuodongTaskData /
// activityOpenTimeData(chunjie_huodong)。closeTime 必须是毫秒字符串，
// 客户端其它榜单视图用 Number(closeTime) - 1000*getSvrTimeSecond() 做倒计时。
// 榜单行必须非空（SpringManager.dealMsg_2042 直接遍历 n.rankList）；
// topData 必须非空（refreshTopThree 会 .find + 读 playerMsg.name）。
import fs from 'node:fs';
import { rcStateOf } from '../shared/recharge/recharge.ts';
import { diamondSpentOf } from '../../core/spend.ts';
import { playerMsgOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = '\u0060';
const tableCache: Record<string, string[][]> = {};

function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  const url = new URL('../../../data/config/' + name + '.txt', import.meta.url);
  const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text.split('\n').filter((l) => l.length > 0).slice(2).map((l) => l.split(SEP));
  tableCache[name] = rows;
  return rows;
}

const RANK_IDS = ['hd_chongqian', 'hd_costgold'];

function normRankId(raw: unknown): string {
  const s = String(raw ?? '');
  return RANK_IDS.includes(s) ? s : RANK_IDS[0];
}

/** SpringHuodongRankData：index/hdId/rank/num/rewards，rank 形如 "1,1" 或 "10,20"。 */
function springBands(rankId: string): Array<{ lo: number; hi: number; num: number }> {
  const out: Array<{ lo: number; hi: number; num: number }> = [];
  for (const r of readTable('SpringHuodongRankData')) {
    if (String(r[1] ?? '') !== rankId) continue;
    const parts = String(r[2] ?? '').split(',').map((x) => Number(x));
    const lo = parts[0];
    const hi = parts.length > 1 ? parts[1] : lo;
    if (!Number.isInteger(lo) || !Number.isInteger(hi)) continue;
    out.push({ lo, hi, num: Number(r[3] ?? 0) || 0 });
  }
  out.sort((a, b) => a.lo - b.lo);
  return out;
}

/** SpringHuodongTaskData 首个任务 id；客户端 showTaskAward 用 taskId 直接 getData。 */
function springTaskId(rankId: string): string {
  for (const r of readTable('SpringHuodongTaskData')) {
    if (String(r[1] ?? '') === rankId && String(r[0] ?? '')) return String(r[0]);
  }
  return '';
}

/** 春节活动结束时间（秒 -> 毫秒）。 */
function springCloseMs(now: number): string {
  for (const r of readTable('activityOpenTimeData')) {
    if (String(r[0] ?? '') === 'chunjie_huodong') {
      const sec = Number(r[3] ?? 0);
      if (Number.isFinite(sec) && sec > 0) return String(sec * 1000);
    }
  }
  return String(now + 86400000);
}

function springEntries(p: PlayerRecord | null | undefined, rankId: string, players: PlayerRecord[] | undefined) {
  const list: PlayerRecord[] = [];
  const seen = new Set<string>();
  for (const q of [...(players ?? []), ...(p ? [p] : [])]) {
    if (!q || !q.id || !String(q.name ?? '').trim() || seen.has(q.id)) continue;
    seen.add(q.id);
    list.push(q);
  }
  return list
    .map((q) => ({ q, score: springPeakScoreOf(q, rankId).score }))
    .sort((a, b) => b.score - a.score || a.q.id.localeCompare(b.q.id));
}

/** DianFengRankInfo：榜单只含真实玩家（不再用「玩家1/2/3」占位）；无数据时 topData 为空由客户端占位。 */
export function springRankPayload(rawRankId: unknown, now = Date.now(), p: PlayerRecord | null | undefined = null, players?: PlayerRecord[]) {
  const rankId = normRankId(rawRankId);
  const st = springPeakTaskState(p, rankId);
  const bands = springBands(rankId);
  const entries = springEntries(p, rankId, players);
  const rankList = bands.map((b, i) => {
    const single = b.lo === b.hi;
    const hit = single ? entries[b.lo - 1] : undefined;
    const item: Record<string, unknown> = { rank: b.lo };
    if (hit) {
      item.name = String(hit.q.name ?? '');
      item.score = String(hit.score);
      item.touxiang = '';
      item.touxiangKuangId = '';
      item.id = hit.q.id;
    } else {
      item.name = '';
      item.score = String(b.num);
      item.touxiang = '';
      item.touxiangKuangId = '';
      item.id = 'sp-rank-' + rankId + '-' + i + '-' + b.lo;
    }
    return item;
  });
  const topData = entries.slice(0, 3).map((e, i) => ({ rank: i + 1, playerMsg: playerMsgOf(e.q) }));
  const myIdx = p ? entries.findIndex((e) => e.q.id === p.id) : -1;
  return {
    topData,
    closeTime: springCloseMs(now),
    nextRankId: '',
    myUpRank: 0,
    myUpRankName: '',
    myUpRankScore: '',
    myRank: myIdx >= 0 ? myIdx + 1 : -1,
    myScore: String(myIdx >= 0 ? entries[myIdx].score : st.progress),
    taskId: st.taskId,
    taskScore: st.taskScore,
    rankList,
    rankId,
    taskStatus: st.taskStatus,
  };
}

/* ==================== 第 228 轮：2044 任务进度与领取（真台账） ==================== */

function springParseAwards(raw: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const part of String(raw ?? '').split(';')) {
    const seg = part.split(',');
    const tempId = String(seg[0] ?? '').trim();
    const count = Math.max(0, Math.floor(Number(seg[1] ?? 0) || 0));
    if (tempId && count > 0) out.push({ tempId, count });
  }
  return out;
}

export interface SpringPeakTaskRow {
  id: string;
  hdId: string;
  need: number;
  condition: string;
  awards: Array<{ tempId: string; count: number }>;
  describe: string;
}

function springTaskRow(r: string[]): SpringPeakTaskRow {
  const pars = String(r[3] ?? '').split(',')[0];
  return {
    id: String(r[0] ?? ''),
    hdId: String(r[1] ?? ''),
    condition: String(r[2] ?? ''),
    need: Math.max(0, Math.floor(Number(pars != null && pars !== '' ? pars : 0) || 0)),
    awards: springParseAwards(String(r[4] ?? '')),
    describe: String(r[5] ?? ''),
  };
}

export function springPeakTaskOf(taskIdRaw: unknown): SpringPeakTaskRow | null {
  const id = String(taskIdRaw ?? '');
  if (!id) return null;
  for (const r of readTable('SpringHuodongTaskData')) {
    if (String(r[0] ?? '') === id) return springTaskRow(r);
  }
  return null;
}

/** 某榜全部任务，按目标升序（不依赖表内顺序）。 */
export function springPeakTaskRows(rankIdRaw: unknown): SpringPeakTaskRow[] {
  const rankId = normRankId(rankIdRaw);
  return readTable('SpringHuodongTaskData')
    .filter((r) => String(r[1] ?? '') === rankId && String(r[0] ?? '').length > 0)
    .map(springTaskRow)
    .sort((a, b) => a.need - b.need);
}

export type SpringPeakScoreSource = 'recharge' | 'spend';

/** 积分来源：hd_chongqian = 476 本地模拟充值的累计 rmb（1 元 = 1 积分，本地设计值·非官方还原）；
 *  hd_costgold = batch61 累计消费钻石 p.diamondSpent（各 p.gold 扣减点统一记 addDiamondSpent）。 */
export function springPeakScoreOf(p: PlayerRecord | null | undefined, rankIdRaw: unknown):
  { rankId: string; score: number; source: SpringPeakScoreSource } {
  const rankId = normRankId(rankIdRaw);
  if (rankId === 'hd_chongqian') {
    const total = p ? Math.max(0, Math.floor(Number(rcStateOf((p as { recharge?: unknown }).recharge).total) || 0)) : 0;
    return { rankId, score: total, source: 'recharge' };
  }
  const spent = diamondSpentOf(p as PlayerRecord | null | undefined);
  return { rankId, score: spent, source: 'spend' };
}

export interface SpringPeakTaskState {
  taskId: string;
  taskScore: string;
  taskStatus: number;
  progress: number;
  source: SpringPeakScoreSource;
}

/** 2042 的 taskId/taskScore/taskStatus：taskId = 首个未领任务；全领完回最后一行 id 且 status=2。 */
export function springPeakTaskState(p: PlayerRecord | null | undefined, rankIdRaw: unknown): SpringPeakTaskState {
  const { score, source } = springPeakScoreOf(p, rankIdRaw);
  const rows = springPeakTaskRows(rankIdRaw);
  if (!rows.length) return { taskId: '', taskScore: String(score), taskStatus: 0, progress: score, source };
  const ledger = ((p as { springPeakTask?: Record<string, number> } | null | undefined)?.springPeakTask ?? {}) as Record<string, number>;
  const next = rows.find((r) => Math.max(0, Math.floor(Number(ledger[r.id]) || 0)) <= 0);
  if (!next) {
    const last = rows[rows.length - 1];
    return { taskId: last.id, taskScore: String(score), taskStatus: 2, progress: score, source };
  }
  return { taskId: next.id, taskScore: String(score), taskStatus: score >= next.need ? 1 : 0, progress: score, source };
}

export interface SpringPeakClaimResult {
  ok: boolean;
  code: number;
  reason?: string;
  row?: SpringPeakTaskRow;
  grants?: Array<{ tempId: string; count: number }>;
  progress?: number;
  source?: SpringPeakScoreSource;
}

/** 2044 结算：行/重复/进度/奖励校验 → 写台账。发货由 handler 调 springGrantAwards。 */
export function springPeakTaskClaim(p: PlayerRecord | null | undefined, taskIdRaw: unknown): SpringPeakClaimResult {
  if (!p) return { ok: false, code: -1, reason: 'no-player' };
  const row = springPeakTaskOf(taskIdRaw);
  if (!row) return { ok: false, code: -1, reason: 'no-row' };
  const ledger = ((p as { springPeakTask?: Record<string, number> }).springPeakTask ?? {}) as Record<string, number>;
  if (Math.max(0, Math.floor(Number(ledger[row.id]) || 0)) > 0) return { ok: false, code: -1, reason: 'claimed', row };
  const { score, source } = springPeakScoreOf(p, row.hdId);
  if (score < row.need) return { ok: false, code: -1, reason: 'not-ready', row, progress: score, source };
  if (!row.awards.length) return { ok: false, code: -1, reason: 'no-award', row, progress: score, source };
  (p as { springPeakTask?: Record<string, number> }).springPeakTask = { ...ledger, [row.id]: 1 };
  return { ok: true, code: 0, row, grants: row.awards, progress: score, source };
}

/** SpringLiBaoData.dailyGift：该榜礼包奖励串（2047 用）。type=1 且 day 列为空 ⇒ 只能按「每榜 1 次」结算。 */
export function springPeakGiftGrants(rankIdRaw: unknown): Array<{ tempId: string; count: number }> {
  const rankId = normRankId(rankIdRaw);
  for (const r of readTable('SpringLiBaoData')) {
    if (String(r[0] ?? '') === rankId) return springParseAwards(String(r[7] ?? ''));
  }
  return [];
}