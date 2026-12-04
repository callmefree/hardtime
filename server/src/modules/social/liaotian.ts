// 第 132 轮：私聊 Liaotian 族（C2S_359 / C2S_360 / C2S_363 + S2C_361 推送）。
//
// 客户端语义（client-hot/ChatManager.ts、ChatDlg.ts，逐条读代码确认）：
//   1) 初始化 sendMsgCallBack(C2S_359, null) → 回调里 this.AroundPlayer = resp.LiaotianPlayerList，
//      每项 LiaotianPlayer{playerInfo:ViewPlayer, read, onLine, gmFlag}；ChatDlg 的私聊页签
//      用 playerInfo.playerMsg.{id,name,lv,touxiangId,touxiangKuangId} 画头像/名字/等级，
//      read==0 时红点（getAllPrivateChatIsRead 只要有一个 read==0 就亮），onLine!=1 显示离线灰。
//   2) 点列表里某人 sendMsg(C2S_360, {strValue: 对方 id, strValue2: 对方 serverId}) → 服务端回
//      S2C_360 PlayerLiaotianRes，客户端 _storePrivateMsg() 只读 liaotianInfoList（历史逐条）+ playerInfo。
//   3) 别人发来私聊时服务端推 S2C_361 PlayerLiaotianRes，客户端 _handlePrivateChatData() 只读
//      单条 liaotianInfo + playerInfo（**发件人**快照）：strValue==自己 id 表示这条是我发的。
//   4) 删除会话 sendMsgCallBack(C2S_363, {strValue, strValue2}) 只判 code，成功后客户端自己重发 359。
//
// Int3Str3Msg 一条私聊=  strValue=发件人 id / strValue2=正文 / intValue=时间(**秒**) / intValue2=status。
// 时间是秒：客户端 formatChatTime 里是 new Date(1e3*e)，给毫秒会画成 55000 年。
// 台账落在 PlayerRecord.liaotian，私聊是双向的：一次发送同时写发件人和收件人两本账。
import type { PlayerRecord } from '../../core/store.ts';
import { playerMsgOf } from '../../core/playerview.ts';

/** 一条私聊消息（服务端台账口径；下发时转成 Int3Str3Msg）。 */
export interface LtMsg {
  /** 发件人玩家 id */
  from: string;
  /** 正文（客户端原样塞进富文本，物品/坐标都是 <item>/<pos> 标签） */
  msg: string;
  /** 秒级时间戳 */
  time: number;
  /** 客户端 chat item 的 status，本地恒 0 */
  status: number;
}

/** 与某个人的私聊会话。 */
export interface LtThread {
  peerId: string;
  peerName: string;
  peerSvr: string;
  peerLv: number;
  /** 未读条数：>0 时 S2C_359 里 read=0（客户端亮红点） */
  unread: number;
  msgs: LtMsg[];
}

export type LtBook = Record<string, LtThread>;

/** 单会话最多留多少条（客户端还会按 ConstantData.privateChatCeiling 再截一次）。 */
export const LT_MAX_MSGS = 60;

/** 取（必要时创建）私聊台账。 */
export function ltBook(p: PlayerRecord): LtBook {
  if (!p.liaotian) p.liaotian = {};
  return p.liaotian;
}

export function ltThreadOf(p: PlayerRecord, peerId: string): LtThread | undefined {
  const id = String(peerId ?? '').trim();
  if (!id) return undefined;
  return ltBook(p)[id];
}

/** 建/刷新会话头（对方改名换头像后历史列表里的名字也跟着更新）。 */
export function ltEnsure(p: PlayerRecord, peer: PlayerRecord): LtThread {
  const book = ltBook(p);
  const id = peer.id;
  let t = book[id];
  if (!t) {
    t = { peerId: id, peerName: peer.name, peerSvr: '1', peerLv: peer.lv, unread: 0, msgs: [] };
    book[id] = t;
  }
  t.peerName = peer.name;
  t.peerLv = peer.lv;
  return t;
}

/**
 * 往 p 的台账里追加一条消息。
 * unreadInc=true 表示这条对 p 来说是「别人发来的」，计入未读。
 */
export function ltAppend(p: PlayerRecord, peer: PlayerRecord, m: LtMsg, unreadInc: boolean): LtThread {
  const t = ltEnsure(p, peer);
  t.msgs.push({ from: m.from, msg: m.msg, time: m.time, status: m.status });
  if (t.msgs.length > LT_MAX_MSGS) t.msgs.splice(0, t.msgs.length - LT_MAX_MSGS);
  if (unreadInc && m.from !== p.id) t.unread = Math.min(99, t.unread + 1);
  return t;
}

/** Int3Str3Msg：客户端只读 strValue/strValue2/intValue/intValue2。 */
export function ltRow(m: LtMsg) {
  return {
    strValue: m.from,
    strValue2: m.msg,
    strValue3: '',
    intValue: m.time,
    intValue2: m.status,
    intValue3: 0,
  };
}

/** 对方不是本服存档（跨服/已删除角色）时的最小 ViewPlayer 占位，避免客户端解引用 undefined。 */
function ltGhostView(t: LtThread) {
  return {
    playerMsg: {
      lv: t.peerLv || 1,
      race: 0,
      vocation: 0,
      sex: 0,
      id: t.peerId,
      name: t.peerName,
      x: 0, y: 0, px: 0, py: 0, speed: 0,
      currHp: 1, maxHp: 1, currMp: 1, maxMp: 1, death: 0, group: '',
      zhanli: 1000 + (t.peerLv || 1) * 20,
      gonghuiName: '', gonghuiId: '',
      serverId: t.peerSvr || '1',
      mountId: '', mountLevel: 0, equiplv: 0,
      touxiangId: '', chenghaoId: '', pifuId: '', touxiangKuangId: '', chatQiPaoId: '',
    },
    attrs: [],
    equipList: [],
    cpEquipList: [],
    skillList: [],
    currEquipUse: 2,
    isLook: 0,
    gmFlag: 0,
  };
}

/**
 * S2C_359 LiaotianPlayerListRes：私聊可选人列表。
 * 口径：本服所有角色（不是只有在线），onLine 由调用方按当前连接集合给出；
 * 这样离线玩家也能翻历史（客户端对 onLine!=1 只是把名字画灰、加「离线」图标）。
 */
export function ltListPayload(p: PlayerRecord, all: PlayerRecord[], onlineIds: Set<string>) {
  const book = ltBook(p);
  const list = all
    .filter((x) => x.id !== p.id)
    .map((x) => {
      const t = book[x.id];
      return {
        playerInfo: ltViewOf(x),
        // read: 0 = 有未读（红点），1 = 无未读
        read: t && t.unread > 0 ? 0 : 1,
        onLine: onlineIds.has(x.id) ? 1 : 0,
        gmFlag: 0,
      };
    });
  return { LiaotianPlayerList: list };
}

/** 别人看我 / 我看别人都用完整快照（含头像/头像框/气泡，私聊列表要显示这些）。 */
function ltViewOf(x: PlayerRecord) {
  return {
    playerMsg: playerMsgOf(x),
    attrs: [],
    equipList: [],
    cpEquipList: [],
    skillList: [],
    currEquipUse: 2,
    isLook: 0,
    gmFlag: 0,
  };
}

/** S2C_360 / S2C_361 的 playerInfo：优先真实存档快照，找不到就用台账里的占位。 */
export function ltPeerViewOf(peer: PlayerRecord | undefined, t: LtThread) {
  return peer ? ltViewOf(peer) : ltGhostView(t);
}

/**
 * S2C_360 PlayerLiaotianRes：我和 peer 的历史。
 * liaotianInfo 取最后一条（客户端 360 分支不读它，但官方表里有，填上更接近原样）。
 */
export function ltResPayload(p: PlayerRecord, peer: PlayerRecord | undefined, peerId: string) {
  const t = ltThreadOf(p, peerId);
  const view = ltPeerViewOf(peer, t ?? { peerId, peerName: '', peerSvr: '1', peerLv: 1, unread: 0, msgs: [] });
  const msgs = t ? t.msgs : [];
  const rows = msgs.map(ltRow);
  return {
    playerInfo: view,
    liaotianInfo: rows.length ? rows[rows.length - 1] : ltRow({ from: '', msg: '', time: 0, status: 0 }),
    liaotianInfoList: rows,
    gmFlag: 0,
  };
}

/**
 * S2C_361 推送：一条新私聊。
 * 收件人拿到的 playerInfo 必须是**发件人**（客户端用它画这条消息的头像/名字）。
 */
export function ltPushPayload(fromView: unknown, m: LtMsg) {
  return { playerInfo: fromView, liaotianInfo: ltRow(m), liaotianInfoList: [], gmFlag: 0 };
}

/** C2S_363：删掉与 peerId 的会话（只删我的台账，对方那份不动）。 */
export function ltDelete(p: PlayerRecord, peerId: string): boolean {
  const id = String(peerId ?? '').trim();
  const book = ltBook(p);
  if (!id || !book[id]) return false;
  delete book[id];
  return true;
}

/** 未读清零（客户端打开会话时用 360 拉历史，这里顺带标记已读）。 */
export function ltMarkRead(p: PlayerRecord, peerId: string): void {
  const t = ltThreadOf(p, peerId);
  if (t) t.unread = 0;
}

/** 秒级时间戳（客户端 formatChatTime 按秒解）。 */
export function ltNowSec(): number {
  return Math.floor(Date.now() / 1000);
}
