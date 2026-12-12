// 第 98 轮：排行榜家族（巅峰排行 1866–1873 / 活动排行 2121–2128）。
//
// 两族共用同一套 DianFeng* 载荷，差别只在客户端发起时机与字段口径：
//
//   PeakRank（1866–1873）                HuoDongRank（2121–2128）
//   1866 -> IntStr2Msg{intValue,strValue,strValue2}   2121 -> IntStrMsg{intValue,strValue}
//         intValue: 1=活动开启（客户端 isOpen = 1==intValue）
//                                                intValue: 0=活动开启（客户端 isOpen = 0==intValue，口径相反！）
//         strValue: 当前榜单 id                     strValue: 当前榜单 id
//         strValue2: 主按钮倒计时（本期不用）        （IntStrMsg 没有 strValue2，客户端读到的就是 undefined）
//   1867 -> DianFengRankList{list:[IntStr2Msg]}       2122 -> DianFengRankList{list:[IntStr2Msg]}
//         intValue=1 该榜有可领任务（页签红点）      strValue2 = **剩余秒数**（HuoDongRankSubView 直接 startTimer(1000*它)）
//   1868 -> DianFengRankInfo（榜单详情）              2123 -> DianFengRankInfo（同构）
//   1869 -> 刷新（空 ack，客户端收到 code=0 弹提示）    2124 -> 刷新（空 ack，客户端收到 code=0 重发 2121）
//   1870 IdMsg{str=taskId} -> 领任务奖（空 ack）       2125 IdMsg{str=taskId} -> 领任务奖（空 ack）
//   1871 -> DianFengRankNoticeInfo（上榜公告）          2126 -> 同构
//   1872 -> IntStrList{list:[IntStrMsg]}               2127 -> 同构
//         intValue 0=礼包可领 1=已领                      同上
//   1873 IdMsg{str=rankId} -> 领礼包（空 ack）          2128 IdMsg{str=rankId} -> 领礼包（空 ack）
//
// 客户端硬约束（全部来自 client-hot 实测）：
//   1. DianFengRankInfo.closeTime 是**毫秒时间戳字符串**：PeakRankSubView 用 Number(closeTime) - 1000*svrSec 算倒计时；
//      而 2122 的 strValue2 是**剩余秒数**（HuoDongRankSubView 用 1000*Number(strValue2) 作为倒计时长度）。两种口径别混。
//   2. rankList 的每一行来自**客户端配置**（PeakRank 读 newServerHuodongRankData，HuoDong 读 HuoDongPaiHangData），
//      服务端只往 rank[0]==rank[1] 的「单名次」行里塞 info（客户端 renderItem 只有 info 非空时才画玩家名/头像）。
//   3. topData 的 playerMsg 只被读 touxiangId/touxiangKuangId/name，不下发 pifuId 相关（避免外观表缺失崩溃）。
//   4. myRank=-1 表示未上榜（客户端滚到列表顶部）；myUpRank/myUpRankName/myUpRankScore 是「上一名」展示。
//      注意 HuoDongRankSubView 会做 myUpRankName.split(".") 取第二段，所以这里**下发裸名字**（取不到就空串，不崩）。
import fs from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { playerMsgOf } from '../../core/playerview.ts';

const SEP = '\u0060';
const DAY = 86400000;

interface TableCache {
  [name: string]: string[][];
}
const tableCache: TableCache = {};

/** 配置表读取：Tab 分行 / 反引号分列 / 前两行是表头与类型行（与本仓库其它模块一致）。 */
function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  const url = new URL('../../../data/config/' + name + '.txt', import.meta.url);
  const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text
    .split('\n')
    .filter((l) => l.length > 0)
    .slice(2)
    .map((l) => l.split(SEP));
  tableCache[name] = rows;
  return rows;
}

/** 「a,b;c,d」-> [['a',b],['c',d]]（配置里的 array;, 约定）。 */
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

/** 「1,1」-> [1,1]（newServerHuodongRankData.rank 的名次区间）。 */
function band(spec: string): [number, number] {
  const kv = String(spec ?? '').split(',');
  const a = Number(kv[0] ?? 0);
  const b = Number(kv[1] ?? a);
  return [Number.isFinite(a) ? a : 0, Number.isFinite(b) ? b : a];
}

export interface RkCfg {
  id: string;
  type: number;
  openSerDay: number;
  day: number;
  name: string;
  nextId: string;
  ruletxt: string;
  display: string;
  describe: string;
  dailyGift: Array<[string, number]>;
}

export interface RkBand {
  rank: [number, number];
  num: number;
  rewards: Array<[string, number]>;
}

export interface RkTask {
  id: string;
  hdId: string;
  finish: string;
  pars: number[];
  awards: Array<[string, number]>;
  describe: string;
  cmd: string;
}

/** newServerHuodongData：id/type/openSerDay/day/name/nextId/ruletxt/display/describe/dailyGift */
export function rkRows(): RkCfg[] {
  return readTable('newServerHuodongData').map((r) => ({
    id: String(r[0] ?? ''),
    type: Number(r[1] ?? 0),
    openSerDay: Number(r[2] ?? 0),
    day: Number(r[3] ?? 0),
    name: String(r[4] ?? ''),
    nextId: String(r[5] ?? ''),
    ruletxt: String(r[6] ?? ''),
    display: String(r[7] ?? ''),
    describe: String(r[8] ?? ''),
    dailyGift: pairs(r[9] ?? ''),
  }));
}

export function rkRowOf(id: string): RkCfg | null {
  return rkRows().find((r) => r.id === id) ?? null;
}

/** newServerHuodongConstData：key/value */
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

/** 当前处在周期的第几天（1-based）。 */
export function rkCycleDay(now = Date.now()): number {
  const off = Math.floor((now - rkOpenAt()) / DAY);
  const mod = ((off % rkCycleDays()) + rkCycleDays()) % rkCycleDays();
  return mod + 1;
}

/** 当前开着的活动 id 列表（openSerDay <= 周期天 < openSerDay+day），按 id 升序。 */
export function rkOpenIds(now = Date.now()): string[] {
  const day = rkCycleDay(now);
  return rkRows()
    .filter((r) => day >= r.openSerDay && day < r.openSerDay + r.day)
    .map((r) => r.id)
    .sort();
}

/** 主按钮指向的榜（没有开着的活动时回落到周期内第一条，保证客户端有个非空 id）。 */
export function rkCurrentId(now = Date.now()): string {
  const open = rkOpenIds(now);
  if (open.length > 0) return open[0];
  const rows = rkRows();
  return rows.length > 0 ? rows[0].id : 'nshd_01';
}

/** 本期结束时间（毫秒）：openTime + (已过去的整周期 + openSerDay+day-1) 天。 */
export function rkEndMs(id: string, now = Date.now()): number {
  const row = rkRowOf(id) ?? rkRows()[0];
  if (!row) return now + DAY;
  const cycle = rkCycleDays() * DAY;
  const elapsed = now - rkOpenAt();
  const cycles = Math.floor(elapsed / cycle);
  const endOffset = (cycles * rkCycleDays() + row.openSerDay + row.day - 1) * DAY;
  return rkOpenAt() + endOffset;
}

/** newServerHuodongRankData：hdId 的名次段（rank 区间 + 分数阈值 num + 奖励）。 */
export function rkBands(hdId: string): RkBand[] {
  return readTable('newServerHuodongRankData')
    .filter((r) => String(r[1] ?? '') === hdId)
    .map((r) => ({ rank: band(r[2] ?? ''), num: Number(r[3] ?? 0), rewards: pairs(r[4] ?? '') }))
    .sort((a, b) => a.rank[0] - b.rank[0]);
}

/** newServerHuodongTaskData：hdId 的任务（id / 完成条件 / 参数 / 奖励 / 描述 / 跳转）。 */
export function rkTasks(hdId: string): RkTask[] {
  return readTable('newServerHuodongTaskData')
    .filter((r) => String(r[1] ?? '') === hdId)
    .map((r) => ({
      id: String(r[0] ?? ''),
      hdId: String(r[1] ?? ''),
      finish: String(r[2] ?? ''),
      pars: String(r[3] ?? '')
        .split(',')
        .map((x) => Number(x))
        .filter((x) => Number.isFinite(x)),
      awards: pairs(r[4] ?? ''),
      describe: String(r[5] ?? ''),
      cmd: String(r[6] ?? ''),
    }));
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * 本期积分（确定性合成）：充值类用绑金、消费类用金币、玩法类用等级与背包件数，
 * 再加一个「玩家 id + 榜单 id」的稳定抖动，保证同一玩家同一榜分数稳定、不同玩家能拉开名次。
 */
export function rkScoreOf(p: PlayerRecord, rankId: string): number {
  const row = rkRowOf(rankId);
  const type = row?.type ?? 0;
  let base = 0;
  if (type === 1) base = Math.floor((p.gold ?? 0) / 10);
  else if (type === 2) base = Math.floor((p.money ?? 0) / 10);
  else base = (p.lv ?? 1) * 20 + (p.items ? p.items.length * 3 : 0);
  if (!Number.isFinite(base) || base < 0) base = 0;
  return base + (hash32(p.id + ':' + rankId) % 37);
}

/** 合成对手：名次榜里除自己以外的对手（确定性命名，不依赖在线状态）。 */
const BOT_NAMES = ['烽火·甲', '烽火·乙', '烽火·丙', '烽火·丁', '烽火·戊'];

interface RkEntry {
  id: string;
  name: string;
  score: number;
  self: boolean;
  player?: PlayerRecord;
}

function botMsg(index: number, score: number) {
  const lv = 60 - index * 3;
  return {
    lv,
    race: 1,
    vocation: 1 + (index % 3),
    sex: 1,
    id: 'rk-bot-' + String(index + 1),
    name: BOT_NAMES[index % BOT_NAMES.length],
    x: 0,
    y: 0,
    px: 0,
    py: 0,
    speed: 0,
    currHp: 100,
    maxHp: 100,
    currMp: 100,
    maxMp: 100,
    death: 0,
    group: '',
    zhanli: 1000 + lv * 20 + (score % 97),
    gonghuiName: '',
    gonghuiId: '',
    serverId: '1',
    mountId: '',
    mountLevel: 0,
    equiplv: 0,
  };
}

/** 名次池：真实玩家 + 5 个合成对手，按积分降序。 */
function rkEntries(p: PlayerRecord | null, rankId: string, players: PlayerRecord[]): RkEntry[] {
  const bands = rkBands(rankId);
  const top = bands.length > 0 ? bands[0].num : 1000;
  const out: RkEntry[] = [];
  for (let i = 0; i < BOT_NAMES.length; i++) {
    const score = Math.max(1, Math.round(top * (0.92 - i * 0.11)) + (hash32(rankId + '#bot' + i) % 23));
    out.push({ id: 'rk-bot-' + String(i + 1), name: BOT_NAMES[i], score, self: false });
  }
  // 真实玩家（含自己）：只取已注册角色，积分按同一公式算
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

/**
 * 名次条目 -> PlayerMsg。客户端只读 name/touxiangId/touxiangKuangId；
 * 真实玩家直接复用 playerview.playerMsgOf（键名与 proto verify 白名单一致），
 * 合成对手用同一套键名手搓，避免两处键名漂移。
 */
function msgOf(e: RkEntry, index: number) {
  if (!e.player) return botMsg(index, e.score);
  // 真实玩家直接复用 PlayerMsg 的标准拼装（键名与 verify 白名单一致）
  return playerMsgOf(e.player);
}

/** 榜单详情（1868 / 2123）：DianFengRankInfo。 */
export function rkInfoPayload(p: PlayerRecord | null, rankId: string, players: PlayerRecord[], now = Date.now()) {
  const row = rkRowOf(rankId);
  const bands = rkBands(rankId);
  const tasks = rkTasks(rankId);
  const entries = rkEntries(p, rankId, players);
  const myIdx = p ? entries.findIndex((e) => e.self) : -1;
  const myRank = myIdx >= 0 ? myIdx + 1 : -1;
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

  const topData = entries.slice(0, 3).map((e, i) => ({ playerMsg: msgOf(e, i), rank: i + 1 }));

  const lastBandMax = bands.length > 0 ? bands[bands.length - 1].rank[1] : 0;
  const prev = myRank > 1 ? entries[myRank - 2] : null;
  const task = tasks.length > 0 ? tasks[0] : null;
  const claimed = p?.rank?.claimed ?? [];
  let taskStatus = 0;
  let taskScore = myScore;
  if (task) {
    if (claimed.includes(task.id)) taskStatus = 2;
    else if (task.pars.length > 0 && myScore >= task.pars[0]) taskStatus = 1;
    taskScore = task.pars.length > 0 ? Math.min(myScore, task.pars[0]) : myScore;
  }

  return {
    topData,
    closeTime: String(rkEndMs(rankId, now)),
    nextRankId: row?.nextId ?? '',
    myUpRank: prev ? myRank - 1 : 0,
    myUpRankName: prev ? prev.name : '',
    myUpRankScore: prev ? String(prev.score) : '',
    myRank: myRank > lastBandMax ? -1 : myRank,
    myScore: String(myScore),
    taskId: task ? task.id : '',
    taskScore: String(taskScore),
    rankList,
    rankId,
    taskStatus,
  };
}

/** 页签列表（1867 / 2121 之后客户端的第二跳）：DianFengRankList。 */
export function rkTabList(p: PlayerRecord | null, players: PlayerRecord[], now = Date.now()) {
  const ids = rkOpenIds(now);
  const list = ids.map((id) => {
    const info = rkInfoPayload(p, id, players, now);
    return { intValue: info.taskStatus === 1 ? 1 : 0, strValue: id, strValue2: String(rkEndMs(id, now)) };
  });
  return { list };
}

/** 1866：峰顶活动状态（IntStr2Msg）。intValue 1=开启（PeakRank 口径）。 */
export function rkPeakState(now = Date.now()) {
  const ids = rkOpenIds(now);
  const id = rkCurrentId(now);
  return { intValue: ids.length > 0 ? 1 : 0, strValue: id, strValue2: String(rkEndMs(id, now)) };
}

/** 2121：活动排行状态（IntStrMsg）。intValue 0=开启（HuoDongRank 口径，与 1866 相反）。 */
export function rkHdState(now = Date.now()) {
  const ids = rkOpenIds(now);
  const id = rkCurrentId(now);
  return { intValue: ids.length > 0 ? 0 : 1, strValue: id };
}

/** 2122：活动期次（DianFengRankList）。strValue2 = **剩余秒数**（客户端直接 1000*它 当倒计时长度）。 */
export function rkHdClosePayload(now = Date.now()) {
  const id = rkCurrentId(now);
  const left = Math.max(0, Math.floor((rkEndMs(id, now) - now) / 1000));
  return { list: [{ intValue: 0, strValue: id, strValue2: String(left) }] };
}

/** 1871 / 2126：上榜公告（DianFengRankNoticeInfo）。 */
export function rkNoticePayload(p: PlayerRecord | null, players: PlayerRecord[], now = Date.now()) {
  const rankData = rkOpenIds(now).map((id) => {
    const entries = rkEntries(p, id, players).slice(0, 3);
    const myIdx = p ? rkEntries(p, id, players).findIndex((e) => e.self) : -1;
    return {
      rankInfo: entries.map((e, i) => ({ rank: i + 1, playerMsg: msgOf(e, i), score: String(e.score) })),
      rankId: id,
      closeTime: String(rkEndMs(id, now)),
      myRank: myIdx >= 0 ? myIdx + 1 : -1,
    };
  });
  return { rankData };
}

/** 1872 / 2127：礼包领取状态（IntStrList）。intValue 0=可领 1=已领。 */
export function rkGiftPayload(p: PlayerRecord | null, now = Date.now()) {
  const got = p?.rank?.gifts ?? [];
  const list = rkOpenIds(now).map((id) => ({ intValue: got.includes(id) ? 1 : 0, strValue: id }));
  return { list, str: '' };
}

/** 1870 / 2125：领任务奖励。返回 { ok, awards, reason }。 */
export function rkTaskClaim(p: PlayerRecord, taskId: string, now = Date.now()) {
  const ids = rkOpenIds(now);
  for (const id of ids) {
    const task = rkTasks(id).find((t) => t.id === taskId);
    if (!task) continue;
    if (!p.rank) p.rank = {};
    if (!p.rank.claimed) p.rank.claimed = [];
    if (p.rank.claimed.includes(taskId)) return { ok: false, awards: [], reason: 'claimed' };
    const myScore = rkScoreOf(p, id);
    if (task.pars.length > 0 && myScore < task.pars[0]) return { ok: false, awards: [], reason: 'unfinished' };
    p.rank.claimed.push(taskId);
    return { ok: true, awards: task.awards, reason: '' };
  }
  return { ok: false, awards: [], reason: 'unknown' };
}

/** 1873 / 2128：领礼包（配置 dailyGift）。 */
export function rkGiftClaim(p: PlayerRecord, rankId: string) {
  const row = rkRowOf(rankId);
  if (!row) return { ok: false, awards: [], reason: 'unknown' };
  if (!p.rank) p.rank = {};
  if (!p.rank.gifts) p.rank.gifts = [];
  if (p.rank.gifts.includes(rankId)) return { ok: false, awards: [], reason: 'claimed' };
  p.rank.gifts.push(rankId);
  return { ok: true, awards: row.dailyGift, reason: '' };
}

/** batch28e(AC-014)：名次奖幂等结算——按当前真实名次命中段落账并返回奖励（无领取协议，见台账）。 */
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
  for (const b of rkBands(hdId)) {
    if (rank >= b.rank[0] && rank <= b.rank[1]) return b;
  }
  return null;
}
