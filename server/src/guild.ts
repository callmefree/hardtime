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
import type { ItemRecord, PlayerRecord } from './store.ts';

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
  /** 自动收人开关（249 设置） */
  auto?: number;
  /** 入会等级门槛（249 设置） */
  limitLv?: number;
  /** 待审批的入会申请 */
  applies?: { id: string; name: string; lv: number; zhanli: number; vocation: number; touxiang: string }[];
  /** 本周捐献次数（绑金 / 绑钻） */
  donate?: { money: number; gold: number };
  /** 帮派仓库 */
  store?: ItemRecord[];
  /** 帮派技能等级（266：strValue=技能id, intValue=已学等级） */
  skills?: Record<string, number>;
  /** 帮派动态（263），eventParam = 13 位时间戳 + "," + 参数串 */
  log?: { eventId: string; eventParam: string }[];
  /** 第 77 轮：别人收到的入会邀请（256 写入，被邀请人在线时推 S2C_235 邀请数） */
  invites?: { id: string; name: string; lv: number; vocation: number; zhanli: number }[];
  /** 第 77 轮：弹劾会长投票（247 写入，votes 是发起者的 playerId） */
  impeach?: { votes: string[]; startAt?: number };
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
    list: g.applies?.length ? g.applies : [DEMO_APPLY],
    moneyJXNum: g.donate?.money ?? 0,
    goldJXNum: g.donate?.gold ?? 0,
    weekJXNum: (g.donate?.money ?? 0) + (g.donate?.gold ?? 0),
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
    auto: 1,
    limitLv: 10,
    applies: [DEMO_APPLY],
    donate: { money: 0, gold: 0 },
    log: [],
  };
}

/** 捐献：10002 绑金 / 10004 绑钻（`C2S_239 IntMsg{it}`）；返回是否成功 */
export const DONATE_COST: Record<number, number> = { 10002: 1000, 10004: 100 };
export const DONATE_CONTRIB: Record<number, number> = { 10002: 100, 10004: 200 };
export const DONATE_CURRENCY: Record<number, 'money' | 'gold'> = { 10002: 'money', 10004: 'gold' };

export function addGuildLog(g: GuildState, eventId: string, params: string) {
  g.log ??= [];
  g.log.unshift({ eventId, eventParam: `${Date.now()}${''}`.slice(0, 13) + ',' + params });
  if (g.log.length > 50) g.log.length = 50;
}
