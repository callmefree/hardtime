/** 第 80 轮：公会战 / 公会 PK（HOT 表 GuildWar 家族 1101–1122）。
 *
 * 客户端语义（client-hot 热更脚本，逐条对着 bundle 读出来的）：
 *   - entry 在 GuildBattleItem.ts：setData(t) 先 f.getData(GongHuiZhanData, t.guildRank)
 *     再读 curGuildStage.rankName，**不判空** → 1101 的 guildRank 必须是 GongHuiZhanData
 *     里存在的行号字符串（1..11），否则整页抛异常。guildRankScore 自己算段位（upgradeNeed）。
 *   - closeTime / nextJoinTime 都喂 startTimer(1e3*Number(x), -1, !0) → 是**剩余秒数**，
 *     不是时间戳；activityDate（1120）才是毫秒时间戳。
 *   - 1108 的 myServerId / serverId 走 match(/s\d+/) 取第 1 组 → 必须是 s1/s2 形态，
 *     裸 1 会 match 到 null 直接抛 TypeError（playerMsgOf 发的是裸 '1'，这里单独加前缀）。
 *   - 1103 的槽位渲染 GuildManager.getPlayerInfo(playerId) 只查 playerData.roleInfo
 *     （唯一写入点是 S2C_279 的 dealMsg_279）→ 我方队伍里的每个 playerId 都必须在
 *     279 名册内，否则 e.playerMsg.zhanli 抛异常。故 279 与 1118 共用同一份名册
 *     「自己 + 两个伙伴」。
 *   - 1105 的 guildLeaderArrayList[].teamId 直接索引 [listTeam1..listTeam4] → 只能 0..3；
 *     每 lane 的槽位数来自 GongHuiZhanData 的 guildPKJobCount（该段位下 job0..job3 各几格）。
 *   - 1122 只有 serverId 非空才弹结算框（GuildBattleItem.onStageResult）→ 本服不跨服，
 *     始终回空 serverId，诚实表示「没有跨服战果」。
 *
 * 阶段模型（服务端可复现，不依赖真实时钟）：
 *   报名(sign,0) → 报名人数达到 guildJoinCount(=5) 转 战斗(battle,1) → 任一成员请求 1108
 *   时结算整轮 → 休战(truce,2)（战报/宝库/上届结果在此期可读）。休战 24h 后回到报名。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { playerMsgOf, viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import { clCombatLogListOf } from '../shared/combat/combatlog.ts';

export const GW_SIGN = 0;
export const GW_BATTLE = 1;
export const GW_TRUCE = 2;

/** 配置表列分隔符（反引号；写成转义避免和模板字符串冲突）。 */
const SEP = '\u0060';

/** 报名期时长（ms）：新公会登记后的默认报名窗口。 */
const GW_SIGN_MS = 7 * 864e5;
/** 战斗期时长（ms）：从报名完成到结算。 */
const GW_BATTLE_MS = 2 * 3600e3;
/** 休战期时长（ms）。 */
const GW_TRUCE_MS = 24 * 3600e3;

function readTable(name: string): string[][] {
  const text = readFileSync(new URL('../../../data/config/' + name, import.meta.url).pathname, 'utf8').replace(/\r\n/g, '\n');
  return text.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split(SEP));
}

const splitList = (s: string | undefined): string[] => (s ?? '').split(/[;,]/).filter((x) => x !== '');

let constCache: Record<string, string> | null = null;
/** GongHuiZhanConstData：key|value 两列表。 */
export function gwConst(): Record<string, string> {
  if (!constCache) {
    const out: Record<string, string> = {};
    try {
      for (const r of readTable('GongHuiZhanConstData.txt')) if (r[0]) out[r[0]] = r[1] ?? '';
    } catch { /* 配置缺失走默认值 */ }
    constCache = out;
  }
  return constCache;
}

/** 取数值常量（缺失/非数字时用 fallback）。 */
export function gwConstInt(key: string, fallback: number): number {
  const raw = gwConst()[key];
  const n = Number(raw);
  return raw !== undefined && raw !== '' && Number.isFinite(n) ? n : fallback;
}

export interface GwJob {
  /** job0..job4（= GuildPKJobData 的 jobId，也是客户端 'job'+vocation 的键） */
  jobId: string;
  /** 位置序号 0 佣兵 / 1 精英 / 2 先锋 / 3 副将 / 4 主将 */
  positionIndex: number;
  positionName: string;
  /** 基础星数（战报里显示的抢星数） */
  positionStarCount: number;
  attackWinStar: number;
  attackDrawStar: number;
  attackFailStar: number;
  attackRoutStar: number;
}

let jobCache: GwJob[] | null = null;
/** GuildPKJobData：按 positionIndex 升序（job0 佣兵 → job4 主将）。 */
export function gwJobs(): GwJob[] {
  if (!jobCache) {
    const rows: GwJob[] = [];
    try {
      for (const r of readTable('GuildPKJobData.txt')) {
        const jobId = String(r[0] ?? '');
        if (!/^job\d+$/.test(jobId)) continue;
        rows.push({
          jobId,
          positionIndex: Number(r[7] ?? 0),
          positionName: String(r[1] ?? ''),
          positionStarCount: Number(r[2] ?? 0),
          attackWinStar: Number(r[3] ?? 0),
          attackDrawStar: Number(r[4] ?? 0),
          attackFailStar: Number(r[5] ?? 0),
          attackRoutStar: Number(r[6] ?? 0),
        });
      }
    } catch { /* 缺表 → 空数组 */ }
    rows.sort((a, b) => a.positionIndex - b.positionIndex);
    jobCache = rows;
  }
  return jobCache;
}

/** 按位置序号取职位（缺表时给一个安全默认）。 */
export function gwJobOf(positionIndex: number): GwJob {
  const idx = Math.max(0, Math.min(4, positionIndex));
  const hit = gwJobs().find((j) => j.positionIndex === idx);
  return hit ?? {
    jobId: 'job' + idx, positionIndex: idx, positionName: '佣兵', positionStarCount: 20,
    attackWinStar: 2, attackDrawStar: 1, attackFailStar: 1, attackRoutStar: 1,
  };
}

export interface GwRankRow {
  rank: number;
  rankName: string;
  /** 升到下一段位需要的段位分（末位为 0） */
  upgradeNeed: number;
  /** 该段位下 4 条 lane 的槽位数（job0..job3） */
  laneSlots: number[];
}

let rankCache: GwRankRow[] | null = null;
/** GongHuiZhanData：公会战段位表（1 青铜 … 11 冠绝）。 */
export function gwRankRows(): GwRankRow[] {
  if (!rankCache) {
    const rows: GwRankRow[] = [];
    try {
      for (const r of readTable('GongHuiZhanData.txt')) {
        const rank = Number(r[0] ?? 0);
        if (!Number.isFinite(rank) || rank <= 0) continue;
        const laneSlots = [0, 0, 0, 0];
        for (const part of (r[16] ?? '').split(';')) {
          const bits = part.split(',');
          const idx = Number(String(bits[0] ?? '').replace('job', ''));
          if (Number.isFinite(idx) && idx >= 0 && idx < 4) laneSlots[idx] = Number(bits[1] ?? 0);
        }
        rows.push({ rank, rankName: String(r[1] ?? ''), upgradeNeed: Number(r[2] ?? 0), laneSlots });
      }
    } catch { /* 缺表 → 只有默认段位 */ }
    if (!rows.length) rows.push({ rank: 1, rankName: '青铜', upgradeNeed: 1200, laneSlots: [2, 1, 1, 1] });
    rows.sort((a, b) => a.rank - b.rank);
    rankCache = rows;
  }
  return rankCache;
}

/** 段位分 → 段位号（upgradeNeed 是「离开该段位所需分」，末位恒为顶段）。 */
export function gwRankOfScore(score: number): number {
  const rows = gwRankRows();
  let rank = rows[0].rank;
  for (let i = 0; i < rows.length - 1; i++) if (rows[i].upgradeNeed > 0 && score >= rows[i].upgradeNeed) rank = rows[i + 1].rank;
  return rank;
}

/** 段位号 → 段位名（缺表兜底）。 */
export function gwRankName(rank: number): string {
  return gwRankRows().find((r) => r.rank === rank)?.rankName ?? ('段位' + rank);
}

/** 该段位 4 条 lane 的槽位数。 */
export function gwLaneSlots(rank: number): number[] {
  const row = gwRankRows().find((r) => r.rank === rank) ?? gwRankRows()[0];
  return row.laneSlots.length === 4 ? row.laneSlots.slice() : [3, 3, 3, 3];
}

export interface GwBoxRow { id: string; guildRank: number; tempId: string; count: number }

let boxCache: GwBoxRow[] | null = null;
/** GuildPKBaokuData：段位 → 宝库奖励池。 */
export function gwBoxRows(): GwBoxRow[] {
  if (!boxCache) {
    const rows: GwBoxRow[] = [];
    try {
      for (const r of readTable('GuildPKBaokuData.txt')) {
        const id = String(r[0] ?? '');
        if (!/^\d+$/.test(id)) continue;
        const reward = splitList(r[2]);
        rows.push({ id, guildRank: Number(r[1] ?? 0), tempId: reward[0] ?? 'I0020004', count: Number(reward[1] ?? 1) });
      }
    } catch { /* 缺表 → 空池 */ }
    boxCache = rows;
  }
  return boxCache;
}

export interface GwLog {
  battleType: number;
  resultType: number;
  attacker: unknown;
  attackerSerid: string;
  attackerStarNum: number;
  attackerZhanli: number;
  defender: unknown;
  defenderSerid: string;
  defenderStarNum: number;
  defenderZhanli: number;
  id: string;
  pkTime: number;
}

export interface GwState {
  guildId: string;
  /** 阶段：0 报名 / 1 战斗 / 2 休战（= 已结算） */
  phase: number;
  /** 当前阶段结束时刻（ms），下发给客户端时换算成剩余秒数 */
  phaseEndsAt: number;
  /** 公会已报名（会长按过「公会报名」） */
  signGuild: boolean;
  /** 会长自己已报名 */
  leaderJoin: boolean;
  /** 报名玩家 id（顺序即 GuildActivityTeamInfo 的顺序） */
  signPlayers: string[];
  /** 会长布阵：4 条 lane，每 lane 槽位数按段位 */
  lanes: string[][];
  star: number;
  rankScore: number;
  logs: GwLog[];
  settled: boolean;
  /** 本轮已发起的挑战次数（上限 challengeCount；用尽即结算） */
  challenges: number;
  /** 宝库已开次数 / 宝库开放时刻 */
  boxesOpened: number;
  boxOpenAt: number;
  /** 上届战果（1122） */
  result: { resultType: number; oldRankScore: number; newRankScore: number; oldRank: number; newRank: number; otherGuildName: string; otherServerId: string; otherGuildStar: number } | null;
}

const states = new Map<string, GwState>();

/** 全新一轮报名期状态。 */
function defaultState(guildId: string): GwState {
  const score = gwConstInt('guildRankInitial', 1000);
  const rank = gwRankOfScore(score);
  return {
    guildId, phase: GW_SIGN, phaseEndsAt: Date.now() + GW_SIGN_MS,
    signGuild: false, leaderJoin: false, signPlayers: [],
    lanes: gwLaneSlots(rank).map((n) => Array.from({ length: n }, () => '')),
    star: 0, rankScore: score, logs: [], settled: false, challenges: 0,
    boxesOpened: 0, boxOpenAt: 0, result: null,
  };
}

/** 无公会玩家的只读状态：1101/1108 等号必须回结构合法的载荷（客户端不判空），
 * 这种状态不落 Map，用于「还没有公会」的连接。 */
export function gwEmptyState(): GwState { return defaultState(''); }

/** 公会战状态（按公会 id 落进程内单例；没有公会返回 null）。 */
export function gwStateOf(p: PlayerRecord): GwState | null {
  const g = p.guild;
  if (!g) return null;
  let st = states.get(g.id);
  if (!st) { st = defaultState(g.id); states.set(g.id, st); }
  return st;
}

/** 测试用：清空进程内公会战状态。 */
export function gwReset(): void { states.clear(); }

/** 跨服/本服 id 规范化：客户端一律取 /s(\d+)/，裸 1 会抛。 */
export function serverTag(id: unknown): string {
  const s = String(id ?? '').trim();
  if (!s) return 's1';
  return /^s\d+$/.test(s) ? s : 's' + s.replace(/^s/, '');
}

/** 我方队伍：3 lane × 3 slot 的 playerId 矩阵，'' 表示空槽。 */
export function gwTeamsOf(p: PlayerRecord): string[][] {
  const saved = p.guildWar?.teams ?? [];
  return [0, 1, 2].map((lane) => [0, 1, 2].map((slot) => String(saved[lane]?.[slot] ?? '')));
}

/** 把 ViewPlayer 的 serverId 规范成 sN（playerMsgOf 发的是裸 '1'，客户端 match(/s\d+/) 会抛）。 */
function normView(v: ReturnType<typeof viewPlayerOf>) {
  return { ...v, playerMsg: { ...v.playerMsg, serverId: serverTag(v.playerMsg.serverId) } };
}

/** 伙伴快照：与 279 名册同源（id 稳定，客户端据此缓存 roleInfo）。 */
function partnerView(p: PlayerRecord, idx: number) {
  const base = playerMsgOf(p);
  return {
    playerMsg: {
      ...base,
      id: p.id + '-hb' + idx,
      name: '伙伴' + idx,
      lv: Math.max(1, p.lv - idx),
      zhanli: Math.max(600, Math.round(zhanliOf(p) * (idx === 1 ? 0.6 : 0.5))),
      serverId: serverTag(base.serverId),
      x: 0, y: 0, currHp: 1, currMp: 0,
    },
    attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 2,
  };
}

/** 279 / 1118 共用的名册：自己 + 两个伙伴。 */
export function gwRoster(p: PlayerRecord) {
  return [normView(viewPlayerOf(p)), partnerView(p, 1), partnerView(p, 2)];
}

/** 名册里按 id 找 ViewPlayer（找不到返回 null）。 */
export function gwRosterOf(p: PlayerRecord, playerId: string) {
  return gwRoster(p).find((v) => v.playerMsg.id === playerId) ?? null;
}

/** 279 AccPlayerInfo{playerInfo, id, longValue}：客户端 roleInfo 的唯一来源。 */
export function gwAccPayload(p: PlayerRecord, reqId: string) {
  return { playerInfo: gwRoster(p), id: reqId, longValue: [] };
}

/** 写入我方队伍（越界/未知玩家返回 false）。 */
export function gwSetTeamSlot(p: PlayerRecord, lane: number, slot: number, playerId: string): boolean {
  if (lane < 0 || lane > 2 || slot < 0 || slot > 2) return false;
  if (!gwRosterOf(p, playerId)) return false;
  const teams = gwTeamsOf(p);
  // 同一个伙伴不能同时占两个槽
  for (const l of teams) for (let i = 0; i < l.length; i++) if (l[i] === playerId) l[i] = '';
  teams[lane][slot] = playerId;
  p.guildWar = { ...(p.guildWar ?? {}), teams };
  return true;
}

/** 从我方队伍里移除某个伙伴。 */
export function gwRemoveFromTeam(p: PlayerRecord, playerId: string): boolean {
  const teams = gwTeamsOf(p);
  let hit = false;
  for (const l of teams) for (let i = 0; i < l.length; i++) if (l[i] === playerId) { l[i] = ''; hit = true; }
  if (hit) p.guildWar = { ...(p.guildWar ?? {}), teams };
  return hit;
}

/** 1103 GuildPlayerArray：3 lane × 3 slot（空槽发 playerId:'' 才会画 add 按钮）。 */
export function gwPlayerArrayPayload(p: PlayerRecord, teams: string[][]) {
  return {
    guildPlayerArrayList: teams.map((slots, teamId) => ({
      teamId,
      guildPlayerArrayInfo: slots.map((pid, teamIndex) => ({
        teamIndex,
        playerId: pid ?? '',
        joinPlayerInfo: pid ? gwRosterOf(p, pid) ?? undefined : undefined,
      })),
    })),
  };
}

/** 报名玩家的队伍总战力/人数（GuildActivityTeamInfo）。 */
function activityTeamOf(p: PlayerRecord, playerId: string) {
  const isSelf = playerId === p.id;
  const filled = gwTeamsOf(p).flat().filter(Boolean);
  const zhanli = filled.reduce((sum, pid) => sum + (gwRosterOf(p, pid)?.playerMsg.zhanli ?? 0), 0) || zhanliOf(p);
  return {
    zongZhanLi: isSelf ? zhanli : Math.round(zhanli * 0.9),
    teamCount: isSelf ? Math.max(1, filled.length) : Math.max(1, filled.length - 1),
    joinPlayerInfo: isSelf ? normView(viewPlayerOf(p)) : laneViewOf(p, playerId),
  };
}

/** lane / 报名列表上的玩家快照：自己用真身，别人用公会成员表 + 伙伴补位。 */
function laneViewOf(p: PlayerRecord, playerId: string) {
  if (playerId === p.id) return normView(viewPlayerOf(p));
  const mate = p.guild?.members.find((m) => m.id === playerId);
  if (!mate) return viewPlayerOf(p);
  const base = playerMsgOf(p);
  return {
    ...viewPlayerOf(p),
    playerMsg: { ...base, id: mate.id, name: mate.name, lv: mate.lv, vocation: mate.vocation, zhanli: mate.zhanli, serverId: serverTag(base.serverId) },
  };
}

/** 1101 GuildActivityInfo。 */
export function gwActivityPayload(p: PlayerRecord | null, st: GwState, activeMembers: number) {
  const left = Math.max(60, Math.floor((st.phaseEndsAt - Date.now()) / 1000));
  return {
    activityPhase: st.phase,
    closeTime: left,
    activeMembers,
    guildRank: String(gwRankOfScore(st.rankScore)),
    nextJoinTime: left,
    isBye: 0,
    isLeaderJoinActivity: st.leaderJoin ? 1 : 0,
    isApplyGuildBattle: st.signGuild ? 1 : 0,
    guildJoinCount: st.signPlayers.length,
    guildStar: st.star,
    guildRankScore: st.rankScore,
  };
}

/** 1102 JoinGuildWarInfo。 */
export function gwJoinPayload(p: PlayerRecord | null, st: GwState) {
  return {
    isLeaderJoinActivity: st.leaderJoin ? 1 : 0,
    isApplyGuildBattle: st.signGuild ? 1 : 0,
    guildJoinCount: st.signPlayers.length,
    closeTime: Math.max(60, Math.floor((st.phaseEndsAt - Date.now()) / 1000)),
  };
}

/** 1105 GuildLeaderArray：4 条 lane 的会长布阵 + 报名玩家列表。 */
export function gwLeaderArrayPayload(p: PlayerRecord, st: GwState) {
  const rows = gwLaneSlots(gwRankOfScore(st.rankScore));
  return {
    guildLeaderArrayList: st.lanes.map((slots, teamId) => ({
      teamId,
      guildLeaderArrayInfo: Array.from({ length: rows[teamId] ?? 0 }, (_, teamIndex) => {
        const pid = slots[teamIndex] ?? '';
        return {
          teamIndex,
          playerId: pid,
          joinPlayerInfo: pid ? laneViewOf(p, pid) : undefined,
          zhanLi: pid ? Math.round(zhanliOf(p) * 0.8) : 0,
        };
      }),
    })),
    guildActivityTeamInfo: st.signPlayers.map((pid) => activityTeamOf(p, pid)),
  };
}

/** 1108 EnterBattleFieldInfo：跨服对手（本服无跨服，合成一个确定性对手公会）。 */
export function gwBattleFieldPayload(p: PlayerRecord, st: GwState) {
  const rank = gwRankOfScore(st.rankScore);
  const mates = (p.guild?.members ?? []).slice(0, 15);
  const list = mates.length ? mates : [{ id: p.id, name: p.name, lv: p.lv, vocation: p.vocation, zhanli: zhanliOf(p) }];
  return {
    guildId: p.guild?.id ?? '',
    guildName: p.guild?.name ?? '',
    serverId: 's2',
    lv: p.guild?.lv ?? 1,
    memberNum: p.guild?.members.length ?? 1,
    tarGuildStarScore: st.star + 120,
    leaderId: laneViewOf(p, list[0].id),
    leaderId2: laneViewOf(p, list[0].id),
    zZhanLi: st.signPlayers.length * Math.round(zhanliOf(p) * 0.8),
    teamInfoList: list.map((m, i) => ({
      vocation: i % 4,
      playerId: m.id,
      playerInfo: laneViewOf(p, m.id),
      zZhanLi: m.zhanli,
      plunderGuildStarScore: gwJobOf(i % 4).positionStarCount,
      choseNd: 0,
    })),
    closeTime: Math.max(60, Math.floor((st.phaseEndsAt - Date.now()) / 1000)),
    myServerId: serverTag(playerMsgOf(p).serverId),
    count: gwConstInt('challengeCount', 10),
    myTeamZhanli: Math.round(zhanliOf(p) * 0.9),
    myTeamVocation: 1,
    myGuildStarScore: st.star,
  };
}

/** 1111 GuildWarBattleLog：tab 0 = 进攻战报 / 1 = 防守战报。 */
export function gwBattleLogPayload(p: PlayerRecord, st: GwState, tab: number) {
  const logs = st.logs.filter((l) => (tab === 1 ? l.battleType === 1 : l.battleType === 0));
  return {
    guildId: p.guild?.id ?? '',
    guildName: p.guild?.name ?? '',
    serverId: 's2',
    lv: p.guild?.lv ?? 1,
    memberNum: p.guild?.members.length ?? 1,
    tarGuildStarScore: st.star + 120,
    leaderId: viewPlayerOf(p),
    leaderId2: viewPlayerOf(p),
    zZhanLi: st.signPlayers.length * Math.round(zhanliOf(p) * 0.8),
    logInfoList: logs,
    myServerId: serverTag(playerMsgOf(p).serverId),
    myGuildStarScore: st.star,
  };
}

/** 1114 GuildWarPlayerRankInfo：本公会报名玩家的战功榜。 */
export function gwRankPayload(p: PlayerRecord, st: GwState) {
  const rows = st.signPlayers.map((pid, i) => {
    const v = laneViewOf(p, pid);
    return {
      id: pid,
      name: v.playerMsg.name,
      lv: v.playerMsg.lv,
      fight: v.playerMsg.zhanli,
      score: Math.max(0, st.star + 30 - i * 5),
      rank: i + 1,
      curTouxinag: '',
      curChenghao: '',
      playerInfo: v,
      vocation: v.playerMsg.vocation,
      serverId: serverTag(v.playerMsg.serverId),
      teamZhanLi: Math.round(v.playerMsg.zhanli * 0.9),
      curTouXiangKuang: '',
    };
  });
  const me = rows.find((r) => r.id === p.id);
  return {
    guildWarRankPlayer: rows,
    myRank: me?.rank ?? 0,
    myScore: me?.score ?? 0,
    myTeamZhanLi: me?.teamZhanLi ?? Math.round(zhanliOf(p) * 0.9),
    // 客户端当百分比字符串显示，>0 才显示
    myIntVlRank: rows.length && me ? Math.max(1, Math.round((me.rank / rows.length) * 100)).toFixed(1) : '0',
  };
}

/** 1116 GuildWarBoxList：宝库在休战期开放，格子数按 40 的整页补齐。 */
export function gwBoxPayload(p: PlayerRecord, st: GwState) {
  const rank = gwRankOfScore(st.rankScore);
  const pool = gwBoxRows().filter((b) => b.guildRank === rank);
  const total = gwConstInt('challengeCount', 10);
  const boxCount = Math.max(40, Math.ceil((pool.length || 1) / 40) * 40);
  const boxList = Array.from({ length: boxCount }, (_, i) => {
    const row = pool.length ? pool[i % pool.length] : { tempId: 'I0020004', count: 1 };
    const opened = i < st.boxesOpened;
    return {
      isOpen: opened ? 1 : 0,
      itemInfo: {
        tempId: row.tempId, uuid: 'gwbox-' + st.guildId + '-' + i, count: row.count,
        currIndexX: 0, currIndexY: i, isBind: 1, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [],
      },
      playerId: opened ? p.id : '',
      playerName: opened ? p.name : '',
    };
  });
  return {
    openTime: st.boxOpenAt ? Math.max(60, Math.floor((st.boxOpenAt + GW_TRUCE_MS - Date.now()) / 1000)) : GW_TRUCE_MS / 1000,
    surplusOpenTime: Math.max(0, total - st.boxesOpened),
    allOpenTime: total,
    boxList,
    isBoxOpen: st.settled ? 1 : 0,
  };
}

/** 公会战完整周期时长（ms）：报名 + 战斗 + 休战，与相位机常量 GW_SIGN_MS/GW_BATTLE_MS/GW_TRUCE_MS 同源。 */
export const GW_CYCLE_MS = GW_SIGN_MS + GW_BATTLE_MS + GW_TRUCE_MS;

/**
 * 1120 GuildWarDateList（batch26j TC-025）：按真实相位周期生成 4 段日历。
 * 客户端 GuildBattleItem.onShowDate：进度条 (e+1)/4、onGetDate 按数组逐行出「阶段+月.日」；
 * findPhaseIndex 按 activityDate 升序找 currentDate 落段。固定桩旧实现只有 3 条（恒报名/战斗二态）。
 * 周期锚点取本机午夜（day 起点），返回 [上一休战段, 本轮报名, 本轮战斗, 本轮休战] 中的当前窗与下一段：
 * 构造为以 anchor 为本轮报名起点、周期 GW_CYCLE_MS 滚动的升序四段，currentPhase 取落段相位。
 */
export function gwDatePayload(nowMs: number = Date.now()) {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const day = 864e5;
  const base = Math.floor(now / day) * day;
  const anchor = base - ((base % GW_CYCLE_MS) + GW_CYCLE_MS) % GW_CYCLE_MS;
  const signAt = anchor;
  const battleAt = signAt + GW_SIGN_MS;
  const truceAt = battleAt + GW_BATTLE_MS;
  const nextSignAt = truceAt + GW_TRUCE_MS;
  const rows = [
    { activityPhase: GW_SIGN, activityDate: signAt },
    { activityPhase: GW_BATTLE, activityDate: battleAt },
    { activityPhase: GW_TRUCE, activityDate: truceAt },
    { activityPhase: GW_SIGN, activityDate: nextSignAt },
  ];
  let currentPhase = GW_SIGN;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (now >= rows[i].activityDate) { currentPhase = rows[i].activityPhase; break; }
  }
  if (now < rows[0].activityDate) currentPhase = GW_SIGN;
  return {
    currentPhase,
    currentDate: now,
    guildWarDateInfo: rows,
  };
}

/** 1121 GuildServerList（batch26j TC-025）：本服化后只报本服。
 *  客户端 GuildPKServerDlg 逐行 match(/s(\d+)/) 取服名显示——假跨服 s2/s3 只会误导选服；
 *  与 gwResultPayload 的 serverId 恒空（本服不跨服）同口径。跨服接入时在此按真实跨服表展开。 */
export function gwServerPayload() {
  return { serverInfo: [{ serverId: 's1' }] };
}

/** 1122 GuildPKResultInfo：本服不跨服 → serverId 恒空，客户端据此不弹结算框。 */
export function gwResultPayload(p: PlayerRecord, st: GwState) {
  const rank = gwRankOfScore(st.rankScore);
  const r = st.result;
  return {
    resultType: r?.resultType ?? 0,
    guildStar: st.star,
    serverId: '',
    oldRankScore: r?.oldRankScore ?? 0,
    newRankScore: r?.newRankScore ?? st.rankScore,
    oldguildRank: r?.oldRank ?? rank,
    newguildRank: r?.newRank ?? rank,
    otherGuildName: r?.otherGuildName ?? '',
    otherServerId: r?.otherServerId ?? '',
    otherGuildStar: r?.otherGuildStar ?? 0,
  };
}

/** 1118 GuildWarPartners：伙伴选择列表（与 279 同源，可直接进队伍）。 */
export function gwPartnersPayload(p: PlayerRecord) {
  const roster = gwRoster(p);
  return { players: roster, skillPrograms: roster.map(() => ({ strs: [] })) };
}

/** 报名：公会报名（会长）或玩家报名。返回 false 表示状态下不允许。 */
export function gwSign(p: PlayerRecord, st: GwState, isGuildSign: boolean): boolean {
  if (st.settled) return false;
  if (isGuildSign) {
    st.signGuild = true;
    st.leaderJoin = true;
    if (!st.signPlayers.includes(p.id)) st.signPlayers.push(p.id);
    return true;
  }
  if (!st.signGuild) return false;
  if (!st.signPlayers.includes(p.id)) st.signPlayers.push(p.id);
  const me = p.guild?.members.find((m) => m.id === p.id);
  if (me && (me.rank === 1 || me.rank === 2)) st.leaderJoin = true;
  return true;
}

/** 报名人数够了就进战斗期：阈值 = min(guildJoinCount, 公会人数)。
 * 官方是全服 5 人报名才开战；本服/本地双开人数不足，按「全公会成员都报了」也开战，
 * 否则单机永远走不到战斗/结算/宝箱（docs/guild-war-hot.md 已记为显式偏差）。 */
export function gwMaybeStartBattle(st: GwState, memberCount = 0): boolean {
  if (st.settled || st.phase !== GW_SIGN) return false;
  const limit = gwConstInt('guildJoinCount', 5);
  const need = memberCount > 0 ? Math.min(limit, memberCount) : limit;
  if (st.signPlayers.length < need) return false;
  st.phase = GW_BATTLE;
  st.phaseEndsAt = Date.now() + GW_BATTLE_MS;
  return true;
}

/** 会长布阵：把某个成员放进第 teamId 条 lane 的第 slot 格。 */
export function gwAssignLane(p: PlayerRecord, st: GwState, teamId: number, slot: number, playerId: string): boolean {
  const rows = gwLaneSlots(gwRankOfScore(st.rankScore));
  if (teamId < 0 || teamId > 3) return false;
  if (slot < 0 || slot >= (rows[teamId] ?? 0)) return false;
  if (!p.guild?.members.some((m) => m.id === playerId)) return false;
  // 同一玩家不能同时占两格
  for (const slots of st.lanes) for (let i = 0; i < slots.length; i++) if (slots[i] === playerId) slots[i] = '';
  st.lanes[teamId][slot] = playerId;
  return true;
}

/** 从布阵里移除某玩家。 */
export function gwUnassignLane(st: GwState, playerId: string): boolean {
  let hit = false;
  for (const slots of st.lanes) for (let i = 0; i < slots.length; i++) if (slots[i] === playerId) { slots[i] = ''; hit = true; }
  return hit;
}

/** 一键布阵：报名玩家按战力降序填进 lane（副将 lane 先填）。 */
export function gwAutoAllocate(p: PlayerRecord, st: GwState): number {
  const rows = gwLaneSlots(gwRankOfScore(st.rankScore));
  for (const slots of st.lanes) for (let i = 0; i < slots.length; i++) slots[i] = '';
  const sorted = st.signPlayers.slice().sort((a, b) => (laneViewOf(p, b).playerMsg.zhanli - laneViewOf(p, a).playerMsg.zhanli) || a.localeCompare(b));
  let n = 0;
  for (let lane = 3; lane >= 0; lane--) {
    for (let slot = 0; slot < (rows[lane] ?? 0); slot++) {
      const pid = sorted.shift();
      if (!pid) return n;
      st.lanes[lane][slot] = pid;
      n++;
    }
  }
  return n;
}

/** 战报里的一条 GuildPlayerInfo。 */
function guildPlayerInfoOf(v: { playerMsg: { id: string; name: string; lv: number; vocation: number; zhanli: number } }) {
  return {
    id: v.playerMsg.id, name: v.playerMsg.name, lv: v.playerMsg.lv, fight: v.playerMsg.zhanli,
    curTouxinag: '', curChenghao: '', playerInfo: v, vocation: v.playerMsg.vocation, curTouXiangKuang: '',
  };
}

/** 结算整轮：写战报 + 段位分变动 + 宝库开放。返回日志总条数。 */
export function gwSettle(p: PlayerRecord, st: GwState): number {
  if (st.settled) return 0;
  const now = Math.floor(Date.now() / 1000);
  const players = st.signPlayers.length ? st.signPlayers : [p.id];
  const before = st.rankScore;
  let star = st.star;
  for (let i = 0; i < players.length; i++) {
    const pid = players[i];
    const job = gwJobOf(i % 4);
    // 确定性胜负：偶胜奇负，跨进程可复现（没有真实对战模拟，诚实标注）
    const win = i % 2 === 0;
    const att = laneViewOf(p, pid);
    const def = laneViewOf(p, players[(i + 1) % players.length]);
    star += win ? job.attackWinStar : job.attackFailStar;
    st.logs.push({
      battleType: 0, resultType: win ? 1 : 0,
      attacker: guildPlayerInfoOf(att), attackerSerid: serverTag(att.playerMsg.serverId),
      attackerStarNum: job.positionStarCount, attackerZhanli: att.playerMsg.zhanli,
      defender: guildPlayerInfoOf(def), defenderSerid: serverTag(def.playerMsg.serverId),
      defenderStarNum: job.positionStarCount, defenderZhanli: def.playerMsg.zhanli,
      id: 'gwlog-' + st.guildId + '-' + (st.logs.length + 1), pkTime: now - (players.length - i) * 60,
    });
    st.logs.push({
      battleType: 1, resultType: win ? 0 : 1,
      attacker: guildPlayerInfoOf(def), attackerSerid: 's2',
      attackerStarNum: job.positionStarCount, attackerZhanli: def.playerMsg.zhanli,
      defender: guildPlayerInfoOf(att), defenderSerid: serverTag(att.playerMsg.serverId),
      defenderStarNum: job.positionStarCount, defenderZhanli: att.playerMsg.zhanli,
      id: 'gwlog-' + st.guildId + '-' + (st.logs.length + 1), pkTime: now - (players.length - i) * 60 + 30,
    });
  }
  st.star = star;
  st.rankScore = Math.max(0, before + Math.round(star * gwConstInt('starToScore', 1)));
  st.settled = true;
  st.phase = GW_TRUCE;
  st.phaseEndsAt = Date.now() + GW_TRUCE_MS;
  st.boxOpenAt = Date.now();
  st.result = {
    resultType: star > 0 ? 1 : 0,
    oldRankScore: before,
    newRankScore: st.rankScore,
    oldRank: gwRankOfScore(before),
    newRank: gwRankOfScore(st.rankScore),
    otherGuildName: '跨服·龙骧军',
    otherServerId: 's2',
    otherGuildStar: Math.max(0, star - 20),
  };
  return st.logs.length;
}

/** 开宝库（1117）：返回开出的奖励，null 表示不可开。 */
export function gwOpenBox(p: PlayerRecord, st: GwState, index: number) {
  if (!st.settled) return null;
  if (st.boxesOpened >= gwConstInt('challengeCount', 10)) return null;
  const box = gwBoxPayload(p, st).boxList[index];
  if (!box || box.isOpen) return null;
  st.boxesOpened++;
  return { index, itemInfo: box.itemInfo };
}

/** 开启新一轮报名期：清报名/布阵/挑战计数，保留战报与上届战果。 */
export function gwNewRound(st: GwState): void {
  const rank = gwRankOfScore(st.rankScore);
  st.phase = GW_SIGN;
  st.phaseEndsAt = Date.now() + GW_SIGN_MS;
  st.signGuild = false;
  st.leaderJoin = false;
  st.signPlayers = [];
  st.lanes = gwLaneSlots(rank).map((n) => Array.from({ length: n }, () => ''));
  st.settled = false;
  st.challenges = 0;
  st.boxesOpened = 0;
  st.boxOpenAt = 0;
}

/** 时间/次数驱动的阶段推进：战斗期超时或挑战次数用尽即结算整轮；
 * 休战期结束后自动开下一轮报名（否则一个公会打完一次就永远无法再报名）。 */
export function gwTick(p: PlayerRecord, st: GwState): boolean {
  if (!st.settled && st.phase === GW_BATTLE) {
    const limit = gwConstInt('challengeCount', 10);
    if (Date.now() < st.phaseEndsAt && st.challenges < limit) return false;
    gwSettle(p, st);
    return true;
  }
  if (st.settled && st.phase === GW_TRUCE && Date.now() >= st.phaseEndsAt) {
    gwNewRound(st);
    return true;
  }
  return false;
}

/** 1109 发起挑战：战斗期内计一次挑战，次数用尽立即结算整轮。 */
export function gwChallenge(p: PlayerRecord, st: GwState): { ok: boolean; settled: boolean } {
  if (st.settled || st.phase !== GW_BATTLE) return { ok: false, settled: false };
  st.challenges++;
  const settled = gwTick(p, st);
  return { ok: true, settled };
}

/** 1109 GuildCrossRankList：按 4 条 lane 回报「我方 lane 战力 vs 对手」的对抗榜。 */
export function gwCrossRankPayload(p: PlayerRecord, st: GwState) {
  const rows = gwLaneSlots(gwRankOfScore(st.rankScore));
  return {
    guildCrossRankInfo: st.lanes.map((slots, teamId) => {
      const ids = slots.filter(Boolean);
      const sum = ids.reduce((n, pid) => n + (laneViewOf(p, pid).playerMsg.zhanli || 0), 0);
      return {
        teamId,
        crossArenaRankInfo: {
          crossArenaRankPlayer: ids.map((pid, i) => ({
            isRobot: 0,
            score: Math.max(1, sum - i * 10),
            rank: i + 1,
            serverId: serverTag(playerMsgOf(p).serverId),
            arenaPlayerInfo: [],
            accountId: pid,
            group: teamId,
            ascriptSerId: '',
          })),
          myRank: teamId + 1,
          myScore: sum,
          isHuiFang: 0,
          zhanliSum: sum,
          logId: 'gwcross-' + st.guildId + '-' + teamId,
          teamId,
        },
      };
    }),
  };
}

/** 1110 GuildWarFightResult：按战报 id 回一场详细战果。 */
export function gwFightResultPayload(p: PlayerRecord, st: GwState, logId: string) {
  const hit = st.logs.find((l) => l.id === logId) ?? st.logs[0];
  if (!hit) {
    return {
      battleType: 0, resultType: 0, attacker: undefined, attackerSerid: '', attackerStarNum: 0,
      attackerZhanli: 0, itemList: [], id: logId, pkTime: 0, defender: undefined, defenderSerid: '',
      defenderStarNum: 0, defenderZhanli: 0, detail: [],
    };
  }
  return {
    ...hit,
    itemList: [],
    detail: [{
      roundNumber: 1,
      outcome: hit.resultType,
      attackPlayerIds: hit.attacker ? [hit.attacker] : [],
      attackZhanliSum: hit.attackerZhanli,
      defensePlayerIds: hit.defender ? [hit.defender] : [],
      defenseZhanliSum: hit.defenderZhanli,
      pkTime: [String(hit.pkTime)],
      id: hit.id + '-r1',
    }],
  };
}

/** 1113 GuildCombatLogList：把战报逐场转成客户端可播放的 CombatLogList。
 *
 * 客户端语义（client-hot 逐字读出来的）：
 *   - GuildManager.dealMsg_1113(t,e){0==t&&(guildPKComList=e.logInfo, initCombatLit(e.logInfo[0].combatLogList))}
 *     ⇒ 只有 code==0 且 logInfo 非空才生效，logInfo[0] 必须是合法条目。
 *   - GuildBattleView 用 guildPKComList[teamId].combatLogList 配 guildPKPlayerInfo[teamId]
 *     （后者来自 S2C_1109 的 crossArenaRankInfo）逐场播放 ⇒ **teamId 必须与 1109 的 lane 对齐**，
 *     否则播的是别条 lane 的人。
 *   - client-hot 里没有 C2S_1113 发送点（MessageProto 只登记了名字）⇒ 纯推送型，
 *     触发点是 1109 挑战/结算之后（顺序：先推 1113 再回 1109，同 642 的「先推 637 再 ack」）。
 *
 * 数据来源是 gwSettle 写的 GwLog（attacker/defender 都带 id/name/lv/vocation）——
 * 战报是**确定性胜负**（偶胜奇负，没有真实对战模拟），所以这里的帧流是
 * 「按战报胜方生成的事件流」，数值全部是「本地设计值·非官方还原」，
 * 与 967/637 共用同一套 combatlog 内核契约（复用而不是另造一套）。
 */
export function gwCombatLogListOf(
  st: GwState,
  resolve?: (id: string) => PlayerRecord | undefined,
) {
  const laneOf = (pid: string): number => {
    for (let t = 0; t < st.lanes.length; t++) if (st.lanes[t].includes(pid)) return t;
    return 0;
  };
  const logInfo = st.logs
    // battleType 0 = 我方进攻（attacker 是我会成员）；1 是同场的镜像视角，取一份就够。
    .filter((l) => l.battleType === 0)
    .map((l) => {
      const a = l.attacker as { id?: string } | null;
      const teamId = laneOf(String(a?.id ?? ''));
      const combatLogList = clCombatLogListOf(
        {
          id: l.id,
          res: l.resultType === 1 ? 1 : 2,
          playerInfo: [l.attacker],
          playerInfotarget: [l.defender],
        },
        { resolve, winner: l.resultType === 1 ? 1 : 2 },
      );
      return { teamId, combatLogList };
    });
  return { logInfo };
}

/** 1115 GuildWarRankInfo：公会段位榜（段位表 + 本会名次）。 */
export function gwGuildRankPayload(p: PlayerRecord, st: GwState) {
  const rank = gwRankOfScore(st.rankScore);
  const rows = gwRankRows();
  return {
    guildWarRank: rows.map((r) => ({
      id: 'gwrank-' + r.rank,
      name: r.rank === rank ? (p.guild?.name ?? '') : ('跨服·' + gwRankName(r.rank) + '军'),
      serverId: r.rank === rank ? serverTag(playerMsgOf(p).serverId) : 's2',
      duanWei: r.rankName,
      starNum: r.rank === rank ? st.star : Math.max(0, 100 - r.rank * 8),
      rank: r.rank,
    })),
    myRank: rank,
    myStarNum: st.star,
    myGuilName: p.guild?.name ?? '',
    myServerId: serverTag(playerMsgOf(p).serverId),
    myDuanWei: gwRankName(rank),
  };
}

