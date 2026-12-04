// 第 173 轮：春节伤害榜 749（SpringHarmDlg / SpringNianShouDlg）与巅峰榜礼包态 2046 的纯逻辑。
//
// 749 响应 ArenaRankInfo：HOT 表比 OLD 多 maxRank，但 proto.ts coerce 按字段名静默丢键，
// 所以 body 统一写 maxRank，OLD 路径天然忽略。客户端硬约束：
//   * SpringHarmDlg.dealMsg_749 直接 arenaRankPlayer.sort() -> 必须是真数组（本 helper 恒非空）；
//   * SpringHarmDlg.renderHarmItem 用 formatNum(Number(hurtString)) -> hurtString 必须是数字串；
//   * SpringHarmDlg.onGetAward 按 rank 查 SpringRankData，rank > 100 会返回 null 后读 .length 崩 -> rank 夹紧 1..100；
//   * SpringNianShouDlg.refreshTopThree 直接 showPlayer(row.playerInfo)，UserModelComp.showPlayer
//     解 row.playerInfo.playerMsg.race -> 机器人行必须完全省略 playerInfo，真人行必须完整 viewPlayerOf。
//
// 2046 响应 IntStrList：strValue = hd_chongqian / hd_costgold 原样，intValue 0=未购/非 0=已购。
// 台账 springPeakGift 落存档；第 228 轮起 2047 真发 SpringLiBaoData.dailyGift（每榜 1 次，本地设计值）。

import type { PlayerRecord } from '../../core/store.ts';
import { fitScore } from '../arena/arenarank.ts';
import { viewPlayerOf } from '../../core/playerview.ts';
import { springPeakGiftGrants } from './springpeak.ts';

export interface HarmRow {
  id: string;
  name: string;
  lv: number;
  fight: number;
  score: number;
  isRobot: number;
  rank: number;
  vocation: number;
  serverId: string;
  curTouxinag: string;
  curChenghao: string;
  curTouXiangKuang: string;
  hurtString: string;
  fan?: number;
  tbcLv?: number;
  ascriptionSerId?: string;
  monengId?: number;
  skillOpen?: number;
  moheOpen?: number;
  playerInfo?: Record<string, unknown>;
}

const ROBOTS: HarmRow[] = [
  { id: 'rb-h1', name: '春节访客剑', lv: 30, fight: 900, score: 900, isRobot: 1, rank: 0, vocation: 1, serverId: 's1', curTouxinag: '', curChenghao: '', curTouXiangKuang: '', hurtString: '900' },
  { id: 'rb-h2', name: '春节访客法', lv: 28, fight: 800, score: 800, isRobot: 1, rank: 0, vocation: 3, serverId: 's1', curTouxinag: '', curChenghao: '', curTouXiangKuang: '', hurtString: '800' },
  { id: 'rb-h3', name: '春节访客弓', lv: 26, fight: 700, score: 700, isRobot: 1, rank: 0, vocation: 2, serverId: 's1', curTouxinag: '', curChenghao: '', curTouXiangKuang: '', hurtString: '700' },
];

const HARM_MAX_RANK = 100;

function appearance(p: PlayerRecord): Pick<HarmRow, 'curTouxinag' | 'curChenghao' | 'curTouXiangKuang'> {
  const u = p.waiGuan?.using ?? {};
  return {
    curTouxinag: String(u['0'] ?? ''),
    curChenghao: String(u['1'] ?? ''),
    curTouXiangKuang: String(u['3'] ?? ''),
  };
}

/** 聚合在线真实玩家 + 机器人陪跑，生成不少于 3 行的 749 榜单；每行 rank 在 1..100。 */
export function springHarmRows(all: Iterable<{ player: PlayerRecord | null }>): HarmRow[] {
  const seen = new Set<string>();
  const rows: HarmRow[] = [];
  for (const c of all) {
    const p = c.player;
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const score = fitScore(p);
    rows.push({
      id: p.id,
      name: p.name,
      lv: Number(p.lv || 0),
      fight: score,
      score,
      isRobot: 0,
      rank: 0,
      vocation: Number(p.vocation || 0),
      serverId: 's1',
      ...appearance(p),
      hurtString: String(score),
      fan: 0,
      tbcLv: Number(p.lv || 0),
      ascriptionSerId: 's1',
      monengId: 0,
      skillOpen: 0,
      moheOpen: 0,
      playerInfo: viewPlayerOf(p),
    });
  }
  const need = Math.max(0, 3 - rows.length);
  for (const r of ROBOTS.slice(0, need)) rows.push({ ...r });
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  rows.slice(0, HARM_MAX_RANK).forEach((r, i) => { r.rank = i + 1; });
  return rows.slice(0, HARM_MAX_RANK);
}

/** 749 ArenaRankInfo：myRank/myScore 按 self 在榜中的位置计算；机器人行不带 playerInfo。 */
export function springHarmBody(self: { player: PlayerRecord | null }, all: Iterable<{ player: PlayerRecord | null }>, hot: boolean): Record<string, unknown> {
  const rows = springHarmRows(all);
  const pid = self.player ? self.player.id : null;
  const mine = pid ? rows.find((r) => r.id === pid) : null;
  const body: Record<string, unknown> = {
    arenaRankPlayer: rows,
    myRank: mine ? mine.rank : 0,
    myScore: mine ? mine.score : 0,
  };
  if (hot) body.maxRank = rows.length;
  return body;
}

export const SPRING_RANK_IDS = ['hd_chongqian', 'hd_costgold'] as const;

export function springPeakGiftPayload(p: PlayerRecord | null | undefined): { list: Array<{ strValue: string; intValue: number }>; str: string } {
  const bought = (p as { springPeakGift?: Record<string, number> } | null | undefined)?.springPeakGift ?? {};
  return {
    list: SPRING_RANK_IDS.map((id) => ({ strValue: id, intValue: Number(bought[id] ?? 0) > 0 ? 1 : 0 })),
    str: '',
  };
}

export function springPeakGiftClaim(p: PlayerRecord, rankIdRaw: unknown): boolean {
  return springPeakGiftGrant(p, rankIdRaw).ok;
}
/** 2047：校验榜 id / 已领 / 配置有奖励 → 写台账并返回发货清单（每榜 1 次，D2 本地设计值）。 */
export interface SpringPeakGiftResult {
  ok: boolean;
  code: number;
  reason?: string;
  grants?: Array<{ tempId: string; count: number }>;
}

export function springPeakGiftGrant(p: PlayerRecord | null | undefined, rankIdRaw: unknown): SpringPeakGiftResult {
  if (!p) return { ok: false, code: -1, reason: 'no-player' };
  const id = String(rankIdRaw ?? '');
  if (!(SPRING_RANK_IDS as readonly string[]).includes(id)) return { ok: false, code: -1, reason: 'bad-rank' };
  const holder = p as PlayerRecord & { springPeakGift?: Record<string, number> };
  if (Math.max(0, Math.floor(Number(holder.springPeakGift?.[id]) || 0)) > 0) return { ok: false, code: -1, reason: 'claimed' };
  const grants = springPeakGiftGrants(id);
  if (!grants.length) return { ok: false, code: -1, reason: 'no-award' };
  holder.springPeakGift = { ...(holder.springPeakGift ?? {}), [id]: 1 };
  return { ok: true, code: 0, grants };
}
