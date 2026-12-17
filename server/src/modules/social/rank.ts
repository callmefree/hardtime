// 第 98 轮：排行榜家族（巅峰排行 1866–1873 / 活动排行 2121–2128）。
//
// batch61 修复：
//  - 两族使用各自的配置表：巅峰(newServerHuodongData/RankData/TaskData) 与
//    活动排行(HuoDongPaiHangData/HuoDongPaiHangRewardData)。旧实现 2121-2128 也读 nshd_*，
//    HuoDongRankManager.initConfig 按 hdph_* 建表查不到 ⇒ 列表空白、占位假名、名次错位。
//  - 移除合成对手（BOT_NAMES）：榜单只含真实玩家，单机量级 1 人时 topData 只 1 条，
//    客户端其余名次走占位；myRank 由同一 entries 计算，与领奖台一致。
//  - 各榜积分按配置/RuleData 的真实口径：鎏金=累计充值元数；消费=累计消费钻石(p.diamondSpent)；
//    符文=符文抽数×10；衬衫=薰香丝获得×2；强化=黑铁残片消耗×1；等级=角色等级；战力=战力值；
//    神器/宝石排行=神器材料/插槽重塑器累计获得积分（I0030118×1+I0030117×3+I0030116×30 / I0030108×1）。
//  - 任务进度按 finishCondition 真实进度复算（F_ChongQian/F_CostDoubleGoldNewServer/F_RuneCjCount/
//    F_GetItemXunXiangSi/F_CostHeiTieCanPian/F_PlayerLevel/F_AccountBattleScoreChange/F_GetItemScore）。
//  - 结束时间按 RuleData「最后一天 22:00 结算」口径；peak/hd 均按 12 天周期滚动（本地常开设计）。
//    hdph_01（神器）周期第 1-6 天开放，hdph_02（宝石）第 7-12 天开放。
//
// 客户端硬约束（全部来自 client-hot 实测）：
//   1. DianFengRankInfo.closeTime 是**毫秒时间戳字符串**：PeakRankSubView 用 Number(closeTime) - 1000*svrSec 算倒计时；
//      而 2122 的 strValue2 是**剩余秒数**（HuoDongRankSubView 用 1000*Number(strValue2) 作为倒计时长度）。两种口径别混。
//   2. rankList 的每一行来自**客户端配置**，服务端只往 rank[0]==rank[1] 的「单名次」行里塞 info。
//   3. topData 的 playerMsg 只被读 touxiangId/touxiangKuangId/name。
//   4. myRank=-1 表示未上榜；HuoDongRankSubView 会做 myUpRankName.split(".") 取第二段，这里下发裸名字。
import fs from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { playerMsgOf, zhanliOf } from '../../core/playerview.ts';
import { diamondSpentOf, itemGainOf } from '../../core/spend.ts';

const SEP = '`';
const DAY = 86400000;
const SETTLE_MS = 22 * 3600000;

interface TableCache { [name: string]: string[][]; }
const tableCache: TableCache = {};

function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  const url = new URL('../../../data/config/' + name + '.txt', import.meta.url);
  const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text.split('\n').filter((l) => l.length > 0).slice(2).map((l) => l.split(SEP));
  tableCache[name] = rows;
  return rows;
}

function pairs(spec: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const part of String(spec ?? '').split(';')) {
    const one = part.trim();
    if (!one) continue;
    const kv = one.split(',');
    const id = String(kv[0] ?? '').trim();
    if (!id) continue;
    out.push([id, Number(kv[1] ?? 1)]);
  }
  return out;
}

function band(spec: string): [number, number] {
  const kv = String(spec ?? '').split(',');
  const a = Number(kv[0] ?? 0);
  const b = Number(kv[1] ?? a);
  return [Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : a];
}

export interface RkCfg {
  id: string; type: number; openSerDay: number; day: number; name: string; nextId: string;
  ruletxt: string; display: string; describe: string; dailyGift: Array<[string, number]>;
}

export interface RkBand { rank: [number, number]; num: number; rewards: Array<[string, number]>; }

export interface RkTask {
  id: string; hdId: string; finish: string; pars: number[]; parsRaw: string;
  awards: Array<[string, number]>; describe: string; cmd: string;
}

export function rkRows(): RkCfg[] {
  return readTable('newServerHuodongData').map((r) => ({
    id: String(r[0] ?? ''), type: Number(r[1] ?? 0), openSerDay: Number(r[2] ?? 0), day: Number(r[3] ?? 0),
    name: String(r[4] ?? ''), nextId: String(r[5] ?? ''), ruletxt: String(r[6] ?? ''),
    display: String(r[7] ?? ''), describe: String(r[8] ?? ''), dailyGift: pairs(r[9] ?? ''),
  }));
}

export function rkRowOf(id: string): RkCfg | null {
  return rkRows().find((r) => r.id === id) ?? null;
}

export function rkConst(key: string): string {
  for (const r of readTable('newServerHuodongConstData')) {
    if (String(r[0] ?? '') === key) return String(r[1] ?? '');
  }
  return '';
}

export function rkConstNum(key: string, fallback: number): number {
  const raw = rkConst(key).trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** 活动周期起点（毫秒）与周期长度（天）：newServerHuodongConstData 的 openTime / duration。 */
export function rkOpenAt(): number {
  const raw = rkConst('openTime').trim();
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  return Date.UTC(2026, 0, 1);
}

export function rkCycleDays(): number {
  const d = rkConstNum('duration', 12);
  return d > 0 ? d : 12;
}

/** 当前处在周期的第几天（1-based，自 openTime 起每 24h 一天）。 */
export function rkCycleDay(now = Date.now()): number {
  const off = Math.floor((now - rkOpenAt()) / DAY);
  const mod = ((off % rkCycleDays()) + rkCycleDays()) % rkCycleDays();
  return mod + 1;
}

/** 当前开着的巅峰榜 id 列表（openSerDay <= 周期天 < openSerDay+day），按 id 升序。 */
export function rkOpenIds(now = Date.now()): string[] {
  const day = rkCycleDay(now);
  return rkRows()
    .filter((r) => day >= r.openSerDay && day < r.openSerDay + r.day)
    .map((r) => r.id)
    .sort();
}

export function rkCurrentId(now = Date.now()): string {
  const open = rkOpenIds(now);
  if (open.length > 0) return open[0];
  const rows = rkRows();
  return rows.length > 0 ? rows[0].id : 'nshd_01';
}

/** 巅峰榜本期结束时间（毫秒）：最后一天 22:00 结算。 */
export function rkEndMs(id: string, now = Date.now()): number {
  const row = rkRowOf(id) ?? rkRows()[0];
  if (!row) return now + DAY;
  const cycle = rkCycleDays() * DAY;
  const elapsed = now - rkOpenAt();
  const cycles = Math.floor(elapsed / cycle);
  const endOffset = (cycles * rkCycleDays() + row.openSerDay + row.day - 2) * DAY + SETTLE_MS;
  return rkOpenAt() + endOffset;
}

/** 活动排行（神器/宝石）每期 6 天：周期第 1-6 天 hdph_01，第 7-12 天 hdph_02。 */
export function rkHdOpenIds(now = Date.now()): string[] {
  const day = rkCycleDay(now);
  const id = day <= 6 ? 'hdph_01' : 'hdph_02';
  return hdRows().some((r) => r.hdId === id) ? [id] : [];
}

export function rkHdEndMs(id: string, now = Date.now()): number {
  const cycle = rkCycleDays() * DAY;
  const cycles = Math.floor((now - rkOpenAt()) / cycle);
  const startDay = String(id) === 'hdph_01' ? 1 : 7;
  return rkOpenAt() + (cycles * rkCycleDays() + startDay + 6 - 2) * DAY + SETTLE_MS;
}

export function rkBands(hdId: string): RkBand[] {
  return readTable('newServerHuodongRankData')
    .filter((r) => String(r[1] ?? '') === hdId)
    .map((r) => ({ rank: band(r[2] ?? ''), num: Number(r[3] ?? 0), rewards: pairs(r[4] ?? '') }))
    .sort((a, b) => a.rank[0] - b.rank[0]);
}

function tasksOfTable(table: string, hdId: string): RkTask[] {
  return readTable(table)
    .filter((r) => String(r[1] ?? '') === hdId)
    .map((r) => {
      const parsRaw = String(r[3] ?? '');
      return {
        id: String(r[0] ?? ''),
        hdId: String(r[1] ?? ''),
        finish: String(r[2] ?? ''),
        pars: parsRaw.split(',').map((x) => Number(x)).filter((x) => Number.isFinite(x)),
        parsRaw,
        awards: pairs(r[4] ?? ''),
        describe: String(r[5] ?? ''),
        cmd: String(r[6] ?? ''),
      };
    });
}

export function rkTasks(hdId: string): RkTask[] {
  return tasksOfTable('newServerHuodongTaskData', hdId);
}

export interface HdRankRow { id: string; hdId: string; rank: [number, number]; num: number; rewards: Array<[string, number]>; }
export function hdRows(): HdRankRow[] {
  return readTable('HuDongPaiHangData').map((r) => ({
    id: String(r[0] ?? ''),
    hdId: String(r[1] ?? ''),
    rank: band(r[2] ?? ''),
    num: Number(r[3] ?? 0),
    rewards: pairs(r[4] ?? ''),
  }));
}

export function hdBands(hdId: string): RkBand[] {
  return hdRows()
    .filter((r) => r.hdId === hdId)
    .map((r) => ({ rank: r.rank, num: r.num, rewards: r.rewards }))
    .sort((a, b) => a.rank[0] - b.rank[0]);
}

export function hdTasks(hdId: string): RkTask[] {
  return tasksOfTable('HuDongPaiHangRewardData', hdId);
}

function isHdId(id: string): boolean { return String(id).startsWith('hdph_'); }
function bandsOf(id: string): RkBand[] { return isHdId(id) ? hdBands(id) : rkBands(id); }
function tasksOf(id: string): RkTask[] { return isHdId(id) ? hdTasks(id) : rkTasks(id); }
function endMsOf(id: string, now: number): number { return isHdId(id) ? rkHdEndMs(id, now) : rkEndMs(id, now); }
function displayOf(id: string): string { return isHdId(id) ? '积分' : (rkRowOf(id)?.display ?? '积分'); }

const HD_SCORE_ITEMS: Record<string, Array<[string, number]>> = {
  // RuleData shenqipaihang / baoshipaihang：星辰结晶=1、苍穹之心=3、泰坦宝珠=30 / 插槽重塑器=1
  hdph_01: [['I0030118', 1], ['I0030117', 3], ['I0030116', 30]],
  hdph_02: [['I0030108', 1]],
};

function constPair(key: string, defId: string, defW: number): { id: string; w: number } {
  const raw = rkConst(key);
  const kv = raw.split(',');
  const id = String(kv[0] ?? '').trim() || defId;
  const w = Number(kv[1]);
  return { id, w: Number.isFinite(w) ? w : defW };
}

function fuwenTotal(p: PlayerRecord): number {
  const n = Number((p as { fuwen?: { total?: number } }).fuwen?.total ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function rechargeTotal(p: PlayerRecord): number {
  const n = Number((p as { recharge?: { total?: number } }).recharge?.total ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function costAllOf(p: PlayerRecord, id: string): number {
  const n = Number((p as { hyTask?: { costAll?: Record<string, number> } }).hyTask?.costAll?.[id] ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function hdScoreOf(p: PlayerRecord, rankId: string): number {
  const list = HD_SCORE_ITEMS[rankId] ?? [];
  let sum = 0;
  for (const [id, w] of list) sum += itemGainOf(p, id) * w;
  return Math.max(0, sum);
}

/** 各榜积分（真实台账口径；无数据时为 0）。 */
export function rkScoreOf(p: PlayerRecord, rankId: string): number {
  if (!p) return 0;
  if (isHdId(rankId)) return hdScoreOf(p, rankId);
  const row = rkRowOf(rankId);
  const id = row?.id ?? rankId;
  let base = 0;
  if (id === 'nshd_01' || id === 'nshd_02') base = rechargeTotal(p);
  else if (id === 'nshd_03') base = diamondSpentOf(p);
  else if (id === 'nshd_04') base = fuwenTotal(p) * rkConstNum('fuwen', 10);
  else if (id === 'nshd_05') { const c = constPair('xunxiangsi', 'I0030011', 2); base = itemGainOf(p, c.id) * c.w; }
  else if (id === 'nshd_06') { const c = constPair('heitiecanpian', 'I0020004', 1); base = costAllOf(p, c.id) * c.w; }
  else if (id === 'nshd_07') base = Math.max(1, Math.trunc(Number(p.lv ?? 1) || 1));
  else if (id === 'nshd_08') base = zhanliOf(p);
  else base = 0;
  if (!Number.isFinite(base) || base < 0) base = 0;
  return Math.trunc(base);
}

/** 任务当前真实进度（按 finishCondition；未知条件返回 0）。 */
export function rkTaskProgress(p: PlayerRecord | null | undefined, task: RkTask | null | undefined): number {
  if (!p || !task) return 0;
  const targetParts = task.parsRaw.split(',');
  const first = String(targetParts[0] ?? '').trim();
  switch (task.finish) {
    case 'F_ChongQian': return rechargeTotal(p);
    case 'F_CostDoubleGoldNewServer': return diamondSpentOf(p);
    case 'F_RuneCjCount': return fuwenTotal(p);
    case 'F_GetItemXunXiangSi': { const c = constPair('xunxiangsi', 'I0030011', 2); return itemGainOf(p, c.id); }
    case 'F_CostHeiTieCanPian': { const c = constPair('heitiecanpian', 'I0020004', 1); return costAllOf(p, c.id); }
    case 'F_PlayerLevel': return Math.max(1, Math.trunc(Number(p.lv ?? 1) || 1));
    case 'F_AccountBattleScoreChange': return zhanliOf(p);
    case 'F_GetItemScore': {
      const weights: Record<string, number> = {};
      for (const [iid, w] of HD_SCORE_ITEMS[task.hdId] ?? []) weights[iid] = w;
      let sum = 0;
      for (const rawId of first.split('#')) {
        const iid = rawId.trim();
        if (!iid) continue;
        sum += itemGainOf(p, iid) * (weights[iid] ?? 1);
      }
      return sum;
    }
    default: return 0;
  }
}

function taskTarget(task: RkTask | null | undefined): number {
  if (!task || task.pars.length === 0) return 0;
  return Math.max(0, Math.trunc(task.pars[task.pars.length - 1]));
}

interface RkEntry { id: string; name: string; score: number; self: boolean; player?: PlayerRecord; }

/** 名次池：只含真实玩家（含自己），按积分降序 + id 升序。 */
function rkEntries(p: PlayerRecord | null, rankId: string, players: PlayerRecord[]): RkEntry[] {
  const out: RkEntry[] = [];
  const seen = new Set<string>();
  for (const q of players) {
    if (!q || !q.id || seen.has(q.id)) continue;
    seen.add(q.id);
    out.push({ id: q.id, name: q.name, score: rkScoreOf(q, rankId), self: !!(p && q.id === p.id), player: q });
  }
  if (p && !seen.has(p.id)) {
    out.push({ id: p.id, name: p.name, score: rkScoreOf(p, rankId), self: true, player: p });
  }
  out.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  return out;
}

function msgOf(e: RkEntry) {
  return e.player ? playerMsgOf(e.player) : { id: e.id, name: e.name, lv: 1 };
}

/** 榜单详情（1868 / 2123）：DianFengRankInfo。 */
export function rkInfoPayload(p: PlayerRecord | null, rankId: string, players: PlayerRecord[], now = Date.now()) {
  const row = rkRowOf(rankId);
  const bands = bandsOf(rankId);
  const tasks = tasksOf(rankId);
  const entries = rkEntries(p, rankId, players);
  const myIdx = p ? entries.findIndex((e) => e.self) : -1;
  const rawMyRank = myIdx >= 0 ? myIdx + 1 : -1;
  const myScore = myIdx >= 0 ? entries[myIdx].score : 0;

  const rankList: Array<Record<string, unknown>> = [];
  for (const b of bands) {
    const single = b.rank[0] === b.rank[1];
    const hit = single ? entries[b.rank[0] - 1] : undefined;
    const item: Record<string, unknown> = { rank: b.rank[0] };
    if (hit) {
      item.name = hit.name;
      item.score = String(hit.score);
      item.touxiang = '';
      item.touxiangKuangId = '';
      item.id = hit.id;
    }
    rankList.push(item);
  }

  const topData = entries.slice(0, 3).map((e, i) => ({ playerMsg: msgOf(e), rank: i + 1 }));

  const lastBandMax = bands.length > 0 ? bands[bands.length - 1].rank[1] : 0;
  const prev = rawMyRank > 1 ? entries[rawMyRank - 2] : null;
  const task = tasks.length > 0 ? tasks[0] : null;
  const claimed = p?.rank?.claimed ?? [];
  let taskStatus = 0;
  let taskScore = 0;
  if (task) {
    const cur = rkTaskProgress(p, task);
    const target = taskTarget(task);
    if (claimed.includes(task.id)) taskStatus = 2;
    else if (cur >= target) taskStatus = 1;
    taskScore = target > 0 ? Math.min(cur, target) : cur;
  }

  return {
    topData,
    closeTime: String(endMsOf(rankId, now)),
    nextRankId: row?.nextId ?? '',
    myUpRank: prev ? rawMyRank - 1 : 0,
    myUpRankName: prev ? prev.name : '',
    myUpRankScore: prev ? String(prev.score) : '',
    myRank: rawMyRank > lastBandMax ? -1 : rawMyRank,
    myScore: String(myScore),
    taskId: task ? task.id : '',
    taskScore: String(taskScore),
    rankList,
    rankId,
    taskStatus,
  };
}

/** 页签列表（1867）：巅峰榜开启页签。 */
export function rkTabList(p: PlayerRecord | null, players: PlayerRecord[], now = Date.now()) {
  const ids = rkOpenIds(now);
  const list = ids.map((id) => {
    const info = rkInfoPayload(p, id, players, now);
    return { intValue: info.taskStatus === 1 ? 1 : 0, strValue: id, strValue2: String(rkEndMs(id, now)) };
  });
  return { list };
}

/** 1866：巅峰活动状态（IntStr2Msg）。intValue 1=开启。 */
export function rkPeakState(now = Date.now()) {
  const ids = rkOpenIds(now);
  const id = rkCurrentId(now);
  return { intValue: ids.length > 0 ? 1 : 0, strValue: id, strValue2: String(rkEndMs(id, now)) };
}

/** 2121：活动排行状态（IntStrMsg）。intValue 0=开启（与 1866 相反）。 */
export function rkHdState(now = Date.now()) {
  const ids = rkHdOpenIds(now);
  return { intValue: ids.length > 0 ? 0 : 1, strValue: ids.length > 0 ? ids[0] : '' };
}

/** 2122：活动期次（DianFengRankList）。strValue2 = 剩余秒数。 */
export function rkHdClosePayload(now = Date.now()) {
  const ids = rkHdOpenIds(now);
  const list = ids.map((id) => ({
    intValue: 0,
    strValue: id,
    strValue2: String(Math.max(0, Math.floor((rkHdEndMs(id, now) - now) / 1000))),
  }));
  return { list };
}

function noticeOf(p: PlayerRecord | null, players: PlayerRecord[], ids: string[], now: number) {
  const rankData = ids.map((id) => {
    const all = rkEntries(p, id, players);
    const entries = all.slice(0, 3);
    const myIdx = p ? all.findIndex((e) => e.self) : -1;
    return {
      rankInfo: entries.map((e, i) => ({ rank: i + 1, playerMsg: msgOf(e), score: String(e.score) })),
      rankId: id,
      closeTime: String(endMsOf(id, now)),
      myRank: myIdx >= 0 ? myIdx + 1 : -1,
    };
  });
  return { rankData };
}

/** 1871：巅峰上榜公告（DianFengRankNoticeInfo）。 */
export function rkNoticePayload(p: PlayerRecord | null, players: PlayerRecord[], now = Date.now()) {
  return noticeOf(p, players, rkOpenIds(now), now);
}

/** 2126：活动排行上榜公告。 */
export function rkHdNoticePayload(p: PlayerRecord | null, players: PlayerRecord[], now = Date.now()) {
  return noticeOf(p, players, rkHdOpenIds(now), now);
}

/** 1872：巅峰礼包领取状态（IntStrList）。intValue 0=可领 1=已领。 */
export function rkGiftPayload(p: PlayerRecord | null, now = Date.now()) {
  const got = p?.rank?.gifts ?? [];
  const list = rkOpenIds(now).map((id) => ({ intValue: got.includes(id) ? 1 : 0, strValue: id }));
  return { list, str: '' };
}

/** 2127：活动排行礼包状态（hdph 配置无 dailyGift）；仍按开启榜下发 1 行 intValue=1（不可领），
 *  避免空 repeated 被 protobuf 编码成 0 字节让客户端读 n.list.length 崩。 */
export function rkHdGiftPayload(_p: PlayerRecord | null, now = Date.now()) {
  const list = rkHdOpenIds(now).map((id) => ({ intValue: 1, strValue: id }));
  if (list.length === 0) list.push({ intValue: 1, strValue: 'hdph_01' });
  return { list, str: '' };
}

function claimTaskOf(p: PlayerRecord, ids: string[], taskId: string, now: number) {
  for (const id of ids) {
    const task = tasksOf(id).find((t) => t.id === taskId);
    if (!task) continue;
    if (!p.rank) p.rank = {};
    if (!p.rank.claimed) p.rank.claimed = [];
    if (p.rank.claimed.includes(taskId)) return { ok: false, awards: [] as Array<[string, number]>, reason: 'claimed' };
    const cur = rkTaskProgress(p, task);
    if (cur < taskTarget(task)) return { ok: false, awards: [] as Array<[string, number]>, reason: 'unfinished' };
    p.rank.claimed.push(taskId);
    return { ok: true, awards: task.awards, reason: '' };
  }
  return { ok: false, awards: [] as Array<[string, number]>, reason: 'unknown' };
}

/** 1870：巅峰领任务奖励。 */
export function rkTaskClaim(p: PlayerRecord, taskId: string, now = Date.now()) {
  return claimTaskOf(p, rkOpenIds(now), taskId, now);
}

/** 2125：活动排行领任务奖励。 */
export function rkHdTaskClaim(p: PlayerRecord, taskId: string, now = Date.now()) {
  return claimTaskOf(p, rkHdOpenIds(now), taskId, now);
}

/** 1873：领巅峰礼包（配置 dailyGift）。 */
export function rkGiftClaim(p: PlayerRecord, rankId: string) {
  const row = rkRowOf(rankId);
  if (!row) return { ok: false, awards: [] as Array<[string, number]>, reason: 'unknown' };
  if (!p.rank) p.rank = {};
  if (!p.rank.gifts) p.rank.gifts = [];
  if (p.rank.gifts.includes(rankId)) return { ok: false, awards: [] as Array<[string, number]>, reason: 'claimed' };
  p.rank.gifts.push(rankId);
  return { ok: true, awards: row.dailyGift, reason: '' };
}

/** 2128：活动排行礼包（hdph 无配置 dailyGift，恒拒绝）。 */
export function rkHdGiftClaim(_p: PlayerRecord, _rankId: string) {
  return { ok: false, awards: [] as Array<[string, number]>, reason: 'unknown' };
}

/** batch28e(AC-014)：名次奖幂等结算——按当前真实名次命中段落账并返回奖励。 */
export function rkRankSettle(p: PlayerRecord, rankId: string, players: PlayerRecord[]): { ok: boolean; awards: Array<[string, number]>; rank: number; reason: string } {
  if (!p.rank) p.rank = {};
  const paid = (p.rank as { rankPaid28e?: Record<string, string> }).rankPaid28e ?? ((p.rank as { rankPaid28e?: Record<string, string> }).rankPaid28e = {});
  if (paid[rankId]) return { ok: false, awards: [], rank: 0, reason: 'settled' };
  const entries = rkEntries(p, rankId, players);
  const myIdx = entries.findIndex((e) => e.self);
  const myRank = myIdx >= 0 ? myIdx + 1 : -1;
  if (myRank < 1) return { ok: false, awards: [], rank: -1, reason: 'unranked' };
  const band = rkBandOf(rankId, myRank);
  if (!band || !band.rewards.length) return { ok: false, awards: [], rank: myRank, reason: 'no-band' };
  paid[rankId] = String(band.rank[0]) + '-' + String(band.rank[1]);
  return { ok: true, awards: band.rewards, rank: myRank, reason: '' };
}

/** 名次段里某名次对应的奖励（供探针/文档核对）。 */
export function rkBandOf(hdId: string, rank: number): RkBand | null {
  for (const b of bandsOf(hdId)) {
    if (rank >= b.rank[0] && rank <= b.rank[1]) return b;
  }
  return null;
}
