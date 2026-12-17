// 第 127 轮：跨服三人竞技场 ArenaCrossServerView 族 —— HOT 961 / 964 / 965 / 966 / 968 / 969 / 972 + 推送 970。
//
// 客户端调用点（client-hot/，逐条读过压缩 bundle）：
//   ArenaCrossServerView.onRefreshData -> ArenaCrossServerManager.onGetArenaCrossServerRank() 发 C2S_961；
//     initializePage 直接取 crossRankListData[0..2]（索引 2），所以 961/964 必须 >=3 行。
//   ArenaThreeFightDlg.initView 发 C2S_964{it1:0}，btn_refresh 发 {it1:1}；renderItem 读 rank/score/
//     accountId/serverId/ascriptSerId 与 arenaPlayerInfo[].fight，btn_tz 发 C2S_965{strValue1:accountId,
//     strValue2:serverId,strValue3:ascriptSerId}。
//   ArenaThreeBattleView._initInfo 读 dataSource.crossArenaRankPlayer，按 group 1=蓝 2=红，每行
//     arenaPlayerInfo 必须恰 3 人（_initInfo 里 reduce 求战力 + forEach 填 3 个坑位）。
//     第 229 轮（P7 / R4 本服化）：967 CombatLogList 已由 server/src/combatlog.ts 提供，965 只发
//     开战名单 + 967 逐帧载荷，**不再主动推 968**——ActiveX 播放器播完由 onFinish 发 C2S_968{str:""}
//     来取结果（968 handler 用 acTakePending 幂等回放同一场）。主动推 968 会让结算框盖在战斗上面。
//   ArenaThreeResultDlg.showPanel 读 playerInfo[1..3] 与 playerInfotarget[1..3]（无守卫，必须各 >=3 行）。
//   ArenaThreeRiZhiDlg 发 C2S_966，按 timestamp 分天倒序；btn_hf 发 C2S_972{str:log.id}，
//     S2C_972 回 {str} 且必须非空（空串会清空 huifangId，与 968{str:""} 快速挑战撞车）。
//   ArenaCrossServerManager S2C_970 读 tiaozhanCount / arenaReward[{count,rewardstate}] / winCount /
//     isBaoMing / baomingCount / leftTime / canBuyCount / type；isBaoMing=-1 会让挑战按钮永远弹报名面板，
//     所以 961/964/965/969 之后都要补推 970。
//   奖励领取 C2S_969{it:count} 是回调式（无 resp 类型），只回 code；rewardstate 1=可领 2=已领 0=未达。
//
// 复用：arenasignup.asStateOf（报名三人）、arenarank.fitScore（拟合积分）、arenapvp.arenaStatusFor
// （次数/胜场）、rooms.partnerCatalog（佣兵模板）。诚实边界：官方跨服积分/赛季表未建模，
// score 由 fitScore + 胜负增量派生，rank 由该派生的分数排名得出，不宣称与官方数值一致。
import { readFileSync } from 'node:fs';
import { partnerCatalog } from '../shared/room/rooms.ts';
import { asStateOf } from './arenasignup.ts';
import { fitScore } from './arenarank.ts';
import { arenaStatusFor, canBuyCountOf } from './arenapvp.ts';
import { clDedupeTeamIds } from '../shared/combat/combatlog.ts';

const SEP = String.fromCharCode(96);
const cfgUrl = (name: string) => new URL('../../../data/config/' + name, import.meta.url).pathname;

function readRows(name: string): string[][] {
  try {
    const lines = readFileSync(cfgUrl(name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const out: string[][] = [];
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && f[0].trim()) out.push(f);
    }
    return out;
  } catch {
    return [];
  }
}

let constCache: Map<string, string> | null = null;
/** arenaConstData：key`value 两列表。tiaoZhanMax=5、TzrefreshTime=120、crossTiaoZhanBuy=1,20;... */
export function acConst(key: string): string {
  if (!constCache) {
    constCache = new Map();
    for (const r of readRows('arenaConstData.txt')) constCache.set(String(r[0]).trim(), String(r[1] ?? '').trim());
  }
  return constCache.get(key) ?? '';
}

/** arenaChallengeData：count`rewards，胜场里程碑（5 / 12 / 22 / 34 ...）。 */
export function acMilestones(): Array<{ count: number; rewards: string }> {
  return readRows('arenaChallengeData.txt')
    .map((r) => ({ count: Number(r[0] ?? 0), rewards: String(r[1] ?? '') }))
    .filter((x) => Number.isFinite(x.count) && x.count > 0);
}

export interface AcMember {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  fight?: number;
  zhanli?: number;
  touxiangId?: string;
}

export interface AcPeer {
  connId: number;
  player: (AcMember & Record<string, unknown>) | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  push(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/** 单场对局记录（= CrossFightResult 的字段全量，供 966 / 968 / 972 复用）。 */
export interface AcDuelLog {
  id: string;
  timestamp: string;
  isattack: number;
  res: number;
  score: number;
  scoreChange: number;
  rank: number;
  rankChange: number;
  scoretarget: number;
  scoreChangetarget: number;
  ranktarget: number;
  rankChangetarget: number;
  serverId: string;
  serverIdtarget: string;
  itemList: unknown[];
  playerInfo: unknown[];
  playerInfotarget: unknown[];
}

interface AcDuelState { win: number; lose: number; score: number; lv: number }

const duels = new Map<string, AcDuelState>();
const logs = new Map<string, AcDuelLog[]>();
const byId = new Map<string, AcDuelLog>();
const claimed = new Map<string, Set<number>>();
const pending = new Map<string, string>();
let seq = 0;

/** 探针幂等复位：清空全部进程内状态（不碰 world.json）。 */
export function acReset(): void {
  duels.clear(); logs.clear(); byId.clear(); claimed.clear(); pending.clear(); seq = 0;
}

function duelState(ownerId: string, lv: number): AcDuelState {
  let s = duels.get(ownerId);
  if (!s) { s = { win: 0, lose: 0, score: fitScore({ id: ownerId, name: '', lv, vocation: 0 }), lv }; duels.set(ownerId, s); }
  return s;
}

/** 跨服积分（拟合）：初始 = 1000 + lv*20，胜 +10 / 负 -5，下限 600。 */
export function acScoreOf(ownerId: string, lv: number): number {
  return duelState(ownerId, Number(lv || 0)).score;
}

/** 跨服胜场：只统计本族 acSettle 结算出的胜场（跨服 3v3 与普通竞技场 631 的次数/胜场互不串味）。 */
export function acWinCount(ownerId: string): number {
  return duels.get(ownerId)?.win ?? 0;
}

/** 报名状态派生的报名标记：三人齐 = 1/3，否则 0/已选数。 */
export function acSignState(ownerId: string): { isBaoMing: number; baomingCount: number } {
  const n = asStateOf(ownerId)?.ids?.length ?? 0;
  return { isBaoMing: n >= 3 ? 1 : 0, baomingCount: n };
}

/** 一名队员（ArenaPlayerInfo）。curTouxinag/curTouXiangKuang 允许空串（HeadIcon 能容忍），
 *  但 curTouxinag 有真实头像 id 时优先用真实值。 */
function acMember(m: AcMember, fight: number): Record<string, unknown> {
  return {
    id: String(m.id),
    name: String(m.name ?? ''),
    lv: Number(m.lv || 0),
    fight,
    curTouxinag: String(m.touxiangId ?? ''),
    curChenghao: '',
    vocation: Number(m.vocation || 0),
    tbcLv: Number(m.lv || 0),
    curTouXiangKuang: '',
  };
}

/** 一支 3 人小队：自己（若给定）+ 报名选中的佣兵 + 佣兵表补齐，永远恰好 3 人。 */
export function acTeamOf(ownerId: string, base: AcMember | null): Record<string, unknown>[] {
  const cat = partnerCatalog(ownerId);
  const out: Array<Record<string, unknown>> = [];
  if (base) out.push(acMember(base, fitScore(base)));
  for (const id of asStateOf(ownerId)?.ids ?? []) {
    if (out.length >= 3) break;
    const r = cat.find((c) => String(c.gid) === String(id));
    if (r && !out.some((m) => m.id === String(r.gid))) out.push(acMember({ id: String(r.gid), name: r.name, lv: r.lv, vocation: r.vocation }, Number(r.zhanli || 0)));
  }
  for (const r of cat) {
    if (out.length >= 3) break;
    if (!out.some((m) => m.id === String(r.gid))) out.push(acMember({ id: String(r.gid), name: r.name, lv: r.lv, vocation: r.vocation }, Number(r.zhanli || 0)));
  }
  while (out.length < 3) {
    const i = out.length;
    out.push(acMember({ id: 'ac-filler-' + i, name: '佣兵替补', lv: 8, vocation: 1 }, 200));
  }
  return out.slice(0, 3);
}

export interface AcRow {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  score: number;
  isRobot: number;
  rank: number;
}

/** 机器人陪跑（沿用 631 名单，分数压到最低保证真人优先）。 */
const AC_ROBOTS: AcRow[] = [
  { id: 'rb-1', name: '见习骑士', lv: 6, vocation: 1, score: 500, isRobot: 1, rank: 0 },
  { id: 'rb-2', name: '流浪法师', lv: 4, vocation: 3, score: 400, isRobot: 1, rank: 0 },
  { id: 'rb-3', name: '见习游侠', lv: 2, vocation: 2, score: 300, isRobot: 1, rank: 0 },
];

/** 跨服榜行：在线真人按 acScoreOf 聚合（同角色多连接只算一次），不足 3 行补机器人。 */
export function acRankRows<T extends AcPeer>(all: Iterable<T>): AcRow[] {
  const seen = new Set<string>();
  const rows: AcRow[] = [];
  for (const c of all) {
    const p = c.player;
    if (!p || seen.has(String(p.id))) continue;
    seen.add(String(p.id));
    rows.push({
      id: String(p.id), name: String(p.name ?? ''), lv: Number(p.lv || 0),
      vocation: Number(p.vocation || 0), score: acScoreOf(String(p.id), Number(p.lv || 0)),
      isRobot: 0, rank: 0,
    });
  }
  for (const r of AC_ROBOTS) if (rows.length < 3) rows.push({ ...r });
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

function acCrossRow(row: AcRow, team: Record<string, unknown>[], group: number): Record<string, unknown> {
  return {
    isRobot: row.isRobot,
    score: row.score,
    rank: row.rank,
    serverId: 's1',
    arenaPlayerInfo: team,
    accountId: row.id,
    group,
    ascriptSerId: 's1',
  };
}

function sumFight(team: Record<string, unknown>[]): number {
  let s = 0;
  for (const m of team) s += Number(m.fight || 0);
  return s;
}

/** 961 / 964 CrossArenaRankInfo：榜单（>=3 行，每行 3 人），myRank/myScore 按请求者位置。 */
export function acRankPayload<T extends AcPeer>(self: T, all: Iterable<T>): Record<string, unknown> {
  const rows = acRankRows(all);
  const pid = self.player ? String(self.player.id) : '';
  const cross = rows.map((r) => {
    const team = acTeamOf(r.id, r.id === pid && self.player
      ? { id: pid, name: String(self.player.name ?? ''), lv: Number(self.player.lv || 0), vocation: Number(self.player.vocation || 0) }
      : { id: r.id, name: r.name, lv: r.lv, vocation: r.vocation });
    return acCrossRow(r, team, 0);
  });
  const mine = cross.find((r) => String(r.accountId) === pid);
  const myRow = mine ? rows.find((r) => r.id === pid) : undefined;
  return {
    crossArenaRankPlayer: cross,
    myRank: myRow ? myRow.rank : 0,
    myScore: myRow ? myRow.score : 0,
    isHuiFang: 0,
    zhanliSum: sumFight(acTeamOf(pid, self.player
      ? { id: pid, name: String(self.player.name ?? ''), lv: Number(self.player.lv || 0), vocation: Number(self.player.vocation || 0) }
      : null)),
    logId: '',
    teamId: 1,
  };
}

/** 970 ArenaRankStatus：次数/胜场取 arenapvp 共享态，报名态取 asStateOf，奖励态按 winCount 里程碑。 */
export function acStatusPayload(ownerId: string, hot: boolean): Record<string, unknown> {
  const base = arenaStatusFor(ownerId, hot);
  const sign = acSignState(ownerId);
  const win = acWinCount(ownerId);
  const done = claimed.get(ownerId) ?? new Set<number>();
  const tz = Number(acConst('TzrefreshTime')) || 120;
  const body: Record<string, unknown> = {
    tiaozhanCount: Number(base.tiaozhanCount || 0),
    arenaReward: acMilestones().map((m) => ({
      count: m.count,
      rewardstate: done.has(m.count) ? 2 : win >= m.count ? 1 : 0,
    })),
    winCount: win,
    isBaoMing: sign.isBaoMing,
    baomingCount: sign.baomingCount,
    leftTime: String(Date.now() + tz * 1000),
    canBuyCount: ownerId ? canBuyCountOf(ownerId) : 0,
    type: 1,
  };
  return body;
}

/** 结算一次跨服 3v3：双方战力总和定胜负（相等按 accountId 字典序），积分 ±10/-5。 */
export function acSettle(ownerId: string, ownerLv: number, selfTeam: Record<string, unknown>[], target: AcMember, targetTeam: Record<string, unknown>[], isattack = 1, opts: { markPending?: boolean } = {}): AcDuelLog {
  // 跨队重名去重必须在算 sumFight 之前也无所谓（id 不影响战力），但必须在写 log 之前：
  // 965 body 与 967 的 playerId 共用这套 id，客户端 threeGroup 才查得到分组。
  clDedupeTeamIds(selfTeam, targetTeam);
  const fa = sumFight(selfTeam);
  const fb = sumFight(targetTeam);
  const win = fa > fb || (fa === fb && ownerId <= String(target.id));
  const sa = duelState(ownerId, Number(ownerLv || 0));
  const sb = duelState(String(target.id), Number(target.lv || 0));
  const aChange = win ? 10 : -5;
  const bChange = win ? -5 : 10;
  if (win) { sa.win += 1; sb.lose += 1; } else { sa.lose += 1; sb.win += 1; }
  sa.score = Math.max(600, sa.score + aChange);
  sb.score = Math.max(600, sb.score + bChange);
  seq += 1;
  const log: AcDuelLog = {
    id: 'aclog-' + seq + '-' + Date.now().toString(36),
    timestamp: String(Date.now()),
    isattack,
    res: win ? 1 : 2,
    score: sa.score,
    scoreChange: aChange,
    rank: acRankRowsLive(ownerId, sa).rank,
    rankChange: win ? (aChange > 0 ? 1 : 0) : 0,
    scoretarget: sb.score,
    scoreChangetarget: bChange,
    ranktarget: acRankRowsLive(String(target.id), sb).rank,
    rankChangetarget: win ? 0 : 1,
    serverId: 's1',
    serverIdtarget: 's1',
    itemList: [],
    playerInfo: selfTeam,
    playerInfotarget: targetTeam,
  };
  const arr = logs.get(ownerId) ?? [];
  arr.push(log);
  if (arr.length > 20) arr.shift();
  logs.set(ownerId, arr);
  byId.set(log.id, log);
  // pending 只给「965 开战」路径用：客户端播完战斗发 C2S_968{str:""} 时 968 handler 取它幂等回放。
  // 快速挑战（acQuickChallenge）自己的响应就是结果，不能留 pending，否则下一次 968{str:""} 会被
  // 上一场吞掉（每两次点击才真结算一次）。
  if (opts.markPending !== false) pending.set(ownerId, log.id);
  return log;
}

/** 单角色视角的排名（用于结算展示）：只算自己 + 机器人，避免被其它在线连接影响单测稳定。 */
function acRankRowsLive(ownerId: string, st: AcDuelState): { rank: number } {
  const rows: Array<{ id: string; score: number }> = [{ id: ownerId, score: st.score }];
  for (const r of AC_ROBOTS) rows.push({ id: r.id, score: r.score });
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const i = rows.findIndex((r) => r.id === ownerId);
  return { rank: i < 0 ? rows.length : i + 1 };
}

/** 965 CrossArenaRankInfo（语义=开战双方）：group 1 我方 / group 2 对手，各 3 人；同时结算并返回 log。 */
export function acBattleStartPayload<T extends AcPeer>(self: T, accountId: string, all: Iterable<T>): { body: Record<string, unknown>; log: AcDuelLog } {
  const pid = self.player ? String(self.player.id) : '';
  const selfView: AcMember | null = self.player
    ? { id: pid, name: String(self.player.name ?? ''), lv: Number(self.player.lv || 0), vocation: Number(self.player.vocation || 0) }
    : null;
  const rows = acRankRows(all);
  const target = rows.find((r) => r.id === String(accountId)) ?? rows.find((r) => r.id !== pid) ?? rows[0];
  const selfTeam = acTeamOf(pid, selfView);
  const targetTeam = acTeamOf(target.id, { id: target.id, name: target.name, lv: target.lv, vocation: target.vocation });
  const log = acSettle(pid, Number(selfView?.lv ?? 0), selfTeam, { id: target.id, name: target.name, lv: target.lv, vocation: target.vocation }, targetTeam, 1);
  const selfRow: AcRow = rows.find((r) => r.id === pid) ?? {
    id: pid,
    name: String(selfView?.name ?? ''),
    lv: Number(selfView?.lv ?? 0),
    vocation: 0,
    score: log.score,
    isRobot: 0,
    rank: log.rank,
  };
  const body: Record<string, unknown> = {
    crossArenaRankPlayer: [
      acCrossRow({ ...selfRow, score: log.score, rank: log.rank }, selfTeam, 1),
      acCrossRow({ ...target, score: log.scoretarget, rank: log.ranktarget }, targetTeam, 2),
    ],
    myRank: log.rank,
    myScore: log.score,
    isHuiFang: 0,
    zhanliSum: sumFight(selfTeam),
    logId: log.id,
    teamId: 1,
  };
  return { body, log };
}

/**
 * 取本名下的某一场战报（越权防线）：byId 是全局表，直接查能取到别人的战报。
 * 968 只允许回自己 logs 里的那一场，查不到返回 null 交由调用方兜底。
 */
export function acOwnResult(ownerId: string, logId: string): Record<string, unknown> | null {
  const id = String(logId ?? '');
  if (!id) return null;
  const arr = logs.get(ownerId) ?? [];
  const hit = arr.find((l) => l.id === id);
  return hit ? { ...hit } : null;
}

/** 968 CrossFightResult：按 logId 取回已存结算（幂等），否则返回最近一场。 */
export function acResultPayload(ownerId: string, logId?: string): Record<string, unknown> | null {
  const id = String(logId ?? '');
  if (id && byId.has(id)) return { ...byId.get(id)! };
  const arr = logs.get(ownerId);
  if (arr && arr.length) return { ...arr[arr.length - 1] };
  return null;
}

/**
 * 取走「已结算、但客户端还没来取」的战报 id（acSettle 里 pending.set 写下的）。
 * 用途：第 229 轮补 967 CombatLogList 之后，客户端看完战斗会发 C2S_968{str:""} 来要这一场的结果；
 * 968 handler 先用它幂等回放，避免再结算一场把积分改两次。没有 pending 才走真正的快速挑战。
 */
export function acTakePending(ownerId: string): string | null {
  const id = pending.get(ownerId);
  if (!id) return null;
  pending.delete(ownerId);
  return id;
}

/** 968{str:""} 快速挑战：对手取榜单第一（非自己），立即结算并返回结果。 */
export function acQuickChallenge<T extends AcPeer>(self: T, all: Iterable<T>): Record<string, unknown> {
  const pid = self.player ? String(self.player.id) : '';
  const rows = acRankRows(all);
  const target = rows.find((r) => r.id !== pid) ?? AC_ROBOTS[0];
  const selfView: AcMember | null = self.player
    ? { id: pid, name: String(self.player.name ?? ''), lv: Number(self.player.lv || 0), vocation: Number(self.player.vocation || 0) }
    : null;
  const log = acSettle(pid, Number(selfView?.lv ?? 0), acTeamOf(pid, selfView), { id: target.id, name: target.name, lv: target.lv, vocation: target.vocation }, acTeamOf(target.id, { id: target.id, name: target.name, lv: target.lv, vocation: target.vocation }), 1, { markPending: false });
  return { ...log };
}

/** 966 CrossChallengeLog：最近战报（无战报时给 2 条占位，每行 playerInfo/playerInfotarget 各 3 人）。 */
export function acLogPayload(ownerId: string): Record<string, unknown> {
  const arr = logs.get(ownerId) ?? [];
  if (arr.length) return { singleLog: arr.slice(-5).reverse().map((l) => ({ ...l })) };
  const mine = acTeamOf(ownerId, null);
  const rival = acTeamOf('ac-rival', { id: 'ac-rival', name: '跨服对手', lv: 8, vocation: 1 });
  const rows = [0, 1].map((i) => ({
    id: 'aclog-empty-' + i,
    timestamp: String(Date.now() - i * 3600_000),
    isattack: i === 0 ? 1 : 0,
    res: i === 0 ? 1 : 2,
    score: acScoreOf(ownerId, 0),
    scoreChange: i === 0 ? 10 : -5,
    rank: 1,
    rankChange: 0,
    scoretarget: 500,
    scoreChangetarget: 0,
    ranktarget: 2,
    rankChangetarget: 0,
    serverId: 's1',
    serverIdtarget: 's1',
    itemList: [],
    playerInfo: mine,
    playerInfotarget: rival,
  }));
  return { singleLog: rows };
}

/** 972 IdMsg{str}：回放 id 回显（必须非空，空的会清掉客户端 huifangId）。 */
export function acReplayPayload(id: string): Record<string, unknown> {
  const s = String(id ?? '');
  return { str: s || 'aclog-replay-0' };
}

/** 969{it:count} 领奖：未达标/已领返回 false；成功记已领并给出奖励串（调用方负责入包）。 */
export function acClaimReward(ownerId: string, count: number): { ok: boolean; rewards: string } {
  const m = acMilestones().find((x) => x.count === Number(count));
  if (!m) return { ok: false, rewards: '' };
  const win = acWinCount(ownerId);
  if (win < m.count) return { ok: false, rewards: '' };
  const done = claimed.get(ownerId) ?? new Set<number>();
  if (done.has(m.count)) return { ok: false, rewards: '' };
  done.add(m.count);
  claimed.set(ownerId, done);
  return { ok: true, rewards: m.rewards };
}

/** 解析奖励串 "11001,100;10002,2000"：返回 [{id,count}]。 */
export function acParseRewards(s: string): Array<{ id: string; count: number }> {
  const out: Array<{ id: string; count: number }> = [];
  for (const part of String(s ?? '').split(';')) {
    const t = part.trim();
    if (!t) continue;
    const f = t.split(',');
    const id = String(f[0] ?? '').trim();
    const count = Number(f[1] ?? 0);
    if (id && Number.isFinite(count) && count > 0) out.push({ id, count });
  }
  return out;
}
