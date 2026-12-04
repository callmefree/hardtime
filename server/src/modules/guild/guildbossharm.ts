// 第 145 轮：帮派 Boss 伤害榜战报（276）与角色伤害详情（281）。
//
// 客户端契约（client-hot/GuildBossDlg.ts / GuildBossHarmDlg.ts / GuildRoleDlg.ts）：
//   ① GuildBossDlg 点「伤害榜」发 C2S_275{str:mapId}，回调 code==0 才 showDlg(GuildBossHarmDlgUI,{msg:t,mapId})；
//   ② GuildBossHarmDlg.refresh 读 t.msg.arenaRankPlayer，每行读 name / lv / fight / score / vocation /
//      rank / curTouxinag / curTouXiangKuang（rank 1..3 走图标，其余写 rank 文本），随后发 C2S_276{str:mapId}；
//   ③ S2C_276 回调里 logs.reverse() 之后 setData —— logs 必须是数组（protobufjs defaults:false 下空
//      repeated 是 undefined，.reverse() 直接抛异常），行内 int2Value!=0 走 guild_tips_3（报名次），
//      int2Value==0 走 guild_tips_4（只报伤害）；
//   ④ 点榜行「信息」发 C2S_281{str1:mapId,str2:playerId}，回调 showDlg(GuildRoleDlgUI,{msg:t,isShowHurt:true})；
//      GuildRoleDlg.refresh 读 t.msg.playerInfo / t.msg.id / t.msg.longValue，addRoleHurt 用 longValue[i]
//      覆盖 playerInfo[i].hurt，renderItem 在 isShowHurt 时无条件 i.hurt.toString()
//      ⇒ longValue 长度必须 >= playerInfo 长度，且每项是数字。
//
// 伤害模型（诚实边界）：服务端没有跨玩家帮派 Boss 战，伤害由「玩家战力 + 公会等级 + 按 mapId/玩家 id
// 确定性抖动」合成；275 / 276 / 281 三处共用同一个 gbHarmFor()，榜单、战报、详情数值一致，可重复验证。
import type { PlayerRecord } from '../../core/store.ts';
import { zhanliOf } from '../../core/playerview.ts';
import { gwRoster } from './guildwar.ts';

/** 帮派 Boss 默认地图（与 277 的 guildBossMapBody 一致，客户端不传 mapId 时兜底）。 */
export const GB_DEFAULT_MAP = 'm1003';

function hash32(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function gbMapIdOf(raw?: unknown): string {
  const s = String(raw ?? '').trim();
  return s || GB_DEFAULT_MAP;
}

/** 单个角色对帮派 Boss 的累计伤害（同一 mapId + id 恒定）。 */
export function gbHarmFor(id: string, lv: number, guildLv: number, mapId: string): number {
  const base = 12000 + Math.max(1, guildLv) * 800 + (1000 + Math.max(1, lv) * 20);
  const wave = 0.85 + (hash32(mapId + '|' + id) % 60) / 200; // 0.85 ~ 1.14
  return Math.round(base * wave);
}

/** 玩家自己的伤害（p.id / p.lv / 公会等级）。 */
export function gbHarmOf(p: PlayerRecord, mapId: string): number {
  return gbHarmFor(p.id, p.lv, p.guild?.lv ?? 1, mapId);
}

export interface GbRow {
  id: string;
  name: string;
  lv: number;
  fight: number;
  score: number;
  isRobot: number;
  rank: number;
  curTouxinag: string;
  curTouXiangKuang: string;
  playerInfo: Record<string, unknown>;
  vocation: number;
  serverId: string;
}

function rowOf(view: Record<string, unknown>, hurt: number, rank: number): GbRow {
  const m = (view.playerMsg ?? {}) as Record<string, unknown>;
  return {
    id: String(m.id ?? ''),
    name: String(m.name ?? ''),
    lv: Number(m.lv ?? 1),
    fight: Number(m.zhanli ?? 0),
    score: hurt,
    isRobot: 0,
    rank,
    curTouxinag: String(m.touxiangId ?? ''),
    curTouXiangKuang: String(m.touxiangKuangId ?? ''),
    playerInfo: view,
    vocation: Number(m.vocation ?? 0),
    serverId: String(m.serverId ?? 's1'),
  };
}

/** 伤害榜：自己 + 两个伙伴（与 279 名册同源，客户端点行能按 id 反查 ViewPlayer）。 */
export function gbRows(p: PlayerRecord, mapId: string): GbRow[] {
  const views = gwRoster(p) as Record<string, unknown>[];
  const rows = views.map((v) => {
    const m = (v.playerMsg ?? {}) as Record<string, unknown>;
    const id = String(m.id ?? '');
    return rowOf(v, gbHarmFor(id, Number(m.lv ?? p.lv), p.guild?.lv ?? 1, mapId), 0);
  });
  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

export function gbMyRank(p: PlayerRecord, mapId: string): { myRank: number; myScore: number } {
  const rows = gbRows(p, mapId);
  const me = rows.find((r) => r.id === p.id);
  return { myRank: me?.rank ?? 1, myScore: me?.score ?? gbHarmOf(p, mapId) };
}

/** 275 ArenaRankInfo：伤害榜本体（客户端 GuildBossHarmDlg.refresh 的 t.msg）。 */
export function gbRankBody(p: PlayerRecord, mapId: string) {
  const rows = gbRows(p, mapId);
  const me = rows.find((r) => r.id === p.id);
  return {
    arenaRankPlayer: rows,
    myRank: me?.rank ?? 1,
    myScore: me?.score ?? gbHarmOf(p, mapId),
    maxRank: rows.length,
  };
}

/** 276 BangPaiBossLog：战报行必须 >= 1（客户端 logs.reverse()）。按名次从后往前发，reverse 后正好名次升序。 */
export function gbLogBody(p: PlayerRecord, mapId: string) {
  const rows = gbRows(p, mapId).slice().sort((a, b) => b.rank - a.rank);
  const logs = rows.map((r) => ({ name: r.name, intValue: r.score, int2Value: r.rank }));
  if (!logs.length) logs.push({ name: String(p.name ?? '帮派勇士'), intValue: gbHarmOf(p, mapId), int2Value: 0 });
  return { logs };
}

/** 281 AccPlayerInfo：单个角色的伤害详情（isShowHurt 分支要 longValue 与 playerInfo 等长）。 */
export function gbAccBody(p: PlayerRecord, mapId: string, playerIdRaw?: unknown) {
  const want = String(playerIdRaw ?? '').trim();
  const rows = gbRows(p, mapId);
  const row = rows.find((r) => r.id === want) ?? rows.find((r) => r.id === p.id) ?? rows[0];
  if (!row) {
    const view = (gwRoster(p) as Record<string, unknown>[])[0] ?? { playerMsg: { id: p.id, name: p.name } };
    return { playerInfo: [view], id: String(p.id), longValue: [gbHarmOf(p, mapId)] };
  }
  return { playerInfo: [row.playerInfo], id: row.id, longValue: [row.score] };
}
