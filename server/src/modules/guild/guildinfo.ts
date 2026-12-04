/**
 * 第 187 轮：公会信息四面板 1621 / 1641 / 1773 / 1112
 *
 * 四个号双表都只有热更表有 resp 类型（OLD 表 resp=undefined），故 handler 统一 isHot 门控空 ack。
 *
 *   1621 -            -> GuildLongInfo{status,endTime,rank[]}  GuildBossDlg.onShowGuildLong -> GuildLongItem.setData
 *   1641 -            -> IntMsg{it}                             GuildLongEnterDlg.onDealMsg_1641
 *   1773 -            -> GuildLogInfo{list[]}                   zhuShouRiZhiDlg.refreshDiary
 *   1112 IdMsg{str:id} -> GuildWarFightDetailList{detail[]}     GuildManager.dealMsg_1112 -> GuildPKResultInfoDlg
 *
 * 客户端硬约束（client-hot 实测）：
 *  1. 1621：lbEndTime.startTimer(Number(endTime),-1) 吃毫秒时间戳；status==1 显示「进行中」文案；
 *     rank 行只读 harm 与 playerInfo（ViewPlayer，playerInfo.playerMsg.*），无 playerInfo 时走「暂无排名」分支。
 *  2. 1641：onDealMsg_1641 把 it 当毫秒倒计时，it<=0 会立即关房并清 ready，所以准备期必须回正数。
 *  3. 1773：refreshDiary 先按 zhushou_diarys 白名单过滤，再取 eventParam.substring(0,13) 当时间戳；
 *     非白名单事件安全丢弃，故这里只如实透出公会日志，不伪造助力日记。
 *  4. 1112：GuildBattleRiZhiDlg 用 sendMsg(C2S_1112,{str:战斗id}) 请求单条详情；
 *     GuildPKResultInfoDlg.renderItem 读 outcome(1/2/3)、roundNumber、attackZhanliSum/defenseZhanliSum、
 *     attackPlayerIds/defensePlayerIds（GuildPlayerInfo）——两者都必须是 >=1 行的 repeated。
 */
import type { PlayerRecord } from '../../core/store.ts';
import { glRoomOf } from './guildlong.ts';
import { gwStateOf } from './guildwar.ts';

const READY_MS = 180000;

type View = Record<string, unknown>;

/** 1621 GuildLongInfo：长队进行态 + 榜（榜只列当前在线可解析的成员，harm 取成员战力近似）。 */
export function guildLongInfoPayload(p: PlayerRecord, views: View[]) {
  const room = glRoomOf('long', p);
  const started = !!room?.startedAt;
  const status = room ? (started ? 1 : 0) : 0;
  const endTime = String((started ? Number(room?.startedAt ?? 0) : Date.now()) + 86400000);
  const byId = new Map<string, View>();
  for (const v of views) {
    const id = String((v?.playerMsg as Record<string, unknown> | undefined)?.id ?? '');
    if (id) byId.set(id, v);
  }
  const rank: { harm: number; type: number; playerInfo: View | undefined }[] = [];
  for (const m of p.guild?.members ?? []) {
    const v = byId.get(String(m.id));
    if (!v) continue;
    rank.push({ harm: Number(m.zhanli ?? 0), type: 0, playerInfo: v });
  }
  rank.sort((a, b) => b.harm - a.harm);
  const top = rank.slice(0, 10);
  // 客户端 rankPage.setData 直接遍历，空数组会让整页空白：无在线成员时补一条「暂无排名」行。
  if (!top.length) top.push({ harm: 0, type: 0, playerInfo: undefined });
  return { status, endTime, rank: top };
}

/** 1641 IntMsg：准备期倒计时（毫秒）。已开始的房间返回 0，客户端据此关房退准备。 */
export function guildLongReadyPayload(p: PlayerRecord) {
  const room = glRoomOf('long', p);
  if (!room) return { it: 0 };
  return { it: room.startedAt ? 0 : READY_MS };
}

/** 1773 GuildLogInfo：公会日志（最近 20 条，新→旧）。客户端自行按 zhushou_diarys 过滤。 */
export function guildLogPayload(p: PlayerRecord) {
  const log = (p.guild?.log ?? []).slice(-20).reverse();
  const list = log.map((e, i) => ({ rank: String(i + 1), eventId: String(e.eventId ?? ''), eventParam: String(e.eventParam ?? '') }));
  // 空列表在 defaults:false 下解码成 undefined，客户端 for..in 会抛错，补一条空白行。
  if (!list.length) list.push({ rank: '0', eventId: '', eventParam: '' });
  return { list };
}

/** 1112 GuildWarFightDetailList：真实公会战战报（gwState.logs）。requested 为空/未命中时回最近 5 条。 */
export function guildWarDetailPayload(p: PlayerRecord, requested?: unknown) {
  const st = gwStateOf(p);
  const logs = st?.logs ?? [];
  const want = String(requested ?? '');
  const hit = want ? logs.filter((l) => String(l.id) === want) : [];
  const pick = (hit.length ? hit : logs).slice(-5);
  const detail = pick.map((l, i) => ({
    roundNumber: i + 1,
    // 客户端按 guildPK_type0{outcome} 取图标：1 攻方胜、2 攻方负，其余落默认。
    outcome: Number(l.resultType) === 1 ? 1 : 2,
    attackPlayerIds: [l.attacker ?? { id: '' }],
    attackZhanliSum: Number(l.attackerZhanli ?? 0),
    defensePlayerIds: [l.defender ?? { id: '' }],
    defenseZhanliSum: Number(l.defenderZhanli ?? 0),
    pkTime: [String(l.pkTime ?? 0)],
    id: String(l.id ?? ''),
  }));
  // repeated detail 同样必须有 1 行，否则客户端 renderItem 不跑、面板空白。
  if (!detail.length) detail.push({ roundNumber: 1, outcome: 2, attackPlayerIds: [{ id: '' }], attackZhanliSum: 0, defensePlayerIds: [{ id: '' }], defenseZhanliSum: 0, pkTime: ['0'], id: '' });
  return { detail };
}
