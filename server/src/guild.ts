/**
 * 帮派（公会）。单机模式下帮派由玩家自己创建，成员只有自己 + 一个演示申请者。
 *
 * 协议（client-js/GuildManager.ts）：
 *   233（无请求体）→ ShowBangPaiInfoResp  帮派信息（没帮派时回「未加入」占位）
 *   234（服务端推送）→ BangPaiInfoChangeResp 等级/公告/资金变化
 *   237 Str2Msg{strValue:帮派名, strValue2:公告} → 无响应，成功后推 233 + 234
 *   240 IntStrMsg{intValue:页码} → MemberListResp{time, list[BangPaiMemberBuilder], Information[]}
 *   250（无请求体）→ BangPaiApplyResp{list[BangPaiApplyList]}
 *   274（无请求体）→ BangPaiBossListResp{bossInfo[BangPaiBossInfo]}
 */
import type { PlayerRecord } from './store.ts';

export interface GuildMember {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  rank: number;
  zhanli: number;
  weekCount: number;
  tatalContributor: number;
}

export interface GuildState {
  id: string;
  name: string;
  lv: number;
  money: number;
  notice: string;
  members: GuildMember[];
}

/** 演示申请者：让「申请列表」界面有内容且避免空 repeated 编码成 0 字节 */
export const DEMO_APPLY = {
  id: 'g-apply-1', name: '想入会的旅人', lv: 8, zhanli: 1200, vocation: 2, touxiang: '',
};

export function memberBuilder(m: GuildMember) {
  return {
    id: m.id, name: m.name, lv: m.lv, vocation: m.vocation, rank: m.rank,
    zhanDouLi: m.zhanli, allCount: m.tatalContributor, status: 1,
    tatalContributor: m.tatalContributor, touxiangId: '', weekCount: m.weekCount,
  };
}

export function memberOfPlayer(p: PlayerRecord): GuildMember {
  return {
    id: p.id, name: p.name, lv: p.lv, vocation: p.vocation, rank: 1,
    zhanli: 1000 + p.lv * 20, weekCount: 0, tatalContributor: 0,
  };
}

/** ShowBangPaiInfoResp：没帮派时也要发（客户端 setGuildInfo 直接吃） */
export function guildInfoPayload(p: PlayerRecord) {
  const g = p.guild;
  if (!g) {
    return {
      lv: 0, bangpaiName: '', name: '', count: 0, rank: 0, auto: 1, limitLv: 10,
      money: '0', info: '单机模式未加入帮派，可在帮派界面自建', otherCount: 0, guildId: '',
      list: [], moneyJXNum: 0, goldJXNum: 0, weekJXNum: 0,
    };
  }
  return {
    lv: g.lv,
    bangpaiName: g.name,
    name: g.name,
    count: g.members.length,
    rank: 1,
    auto: 1,
    limitLv: 10,
    money: String(g.money),
    info: g.notice,
    otherCount: 0,
    guildId: g.id,
    list: [DEMO_APPLY],
    moneyJXNum: 0,
    goldJXNum: 0,
    weekJXNum: 0,
  };
}

export function newGuild(p: PlayerRecord, name: string, notice: string): GuildState {
  return {
    id: `g${Date.now().toString(36).slice(-6)}`,
    name: name || `${p.name}的帮派`,
    lv: 1,
    money: 0,
    notice: notice || '欢迎加入本帮派',
    members: [memberOfPlayer(p)],
  };
}
