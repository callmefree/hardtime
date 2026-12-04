// 第 189 轮 Batch-B2：查找/排行族纯逻辑（355 私聊对象定位 / 378 查找好友 / 391 排行榜）。
//
// 设计约束（与 server/src/arenarank.ts 同一套路）：
//   1. 玩家集合一律显式传参（players 数组），不 import index.ts、不读全局 world，
//      这样 tools/check-lookup.mjs --unit 可以直接跑，不启动服务、不碰任何连接。
//   2. 只发双表（proto/ 与 proto/hot/）都存在的字段：proto.ts:111 coerce() 会静默丢掉
//      响应类型里没有的键，HOT 表追加的 junxianId/race/tbcLv/touxiangKuangId 等一律不写，
//      OLD 表路径因此逐字节安全。
//   3. 空结果不是错误：三个协议的客户端消费者都在 code==0 且 body 非空时才用正文，
//      搜不到就回空列表（code 仍为 0），由客户端自己的 emptyTips 兜底。
//
// 客户端消费者（证据见 /workspace/.tmp/r189/scout-b2.md:62-87）：
//   355 client-hot/ChatTargetDlg.ts：C2S_355 {str: 输入的名字} → 回调 (name, body, code)，
//       code==0 时读 body.strValue（玩家 id）与 body.strValue2（serverId），emit
//       CHAT_SEND_TARGET {id,name,serverId} 后关窗。故 Str2Msg 的取值口径是
//       strValue=玩家 id、strValue2=服务器 id。
//   378 client-hot/FriendView.ts：C2S_378 {strValue: 关键字, intValue: 1} → updateFindList(code, body)，
//       code==0 && body 时 this.curList = body.list，curList 为空则 setData([]) + emptyTips（不崩）。
//       列表项 HaoYouBuilder 渲染 id/lv/name/guildName/vocation/isOnLine/serverId/zhanli/touxiang。
//   391 client-hot/RankManager.ts rankingListReq(rankSubType) → S2C_391；
//       RankDlgUI.refreshView：rankPlayer 为空走 rank_no_ranking，否则 myRank<0 也走 rank_no_ranking，
//       refreshTopThree 读 playerInfo.playerMsg.chenghaoId/name；RankStrengthItem 只读
//       name/zhanli/rank/talent（talent 拼 `pub_talentIcon_${vocation}${talent}`）。
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

/** 本模块认识的玩家最小子集（index.ts 的 PlayerRecord / world.json 的存档结构上都满足）。 */
export interface LookupPlayer {
  id: string;
  name: string;
  lv?: number;
  vocation?: number;
  race?: number;
  sex?: number;
  exp?: number;
  /** 存档里一般没有，缺省按 zhanliOf(lv) 派生（与 621/631 同一条曲线） */
  zhanli?: number;
  serverId?: string;
  isOnLine?: number;
  /** 接线时给「我自己」那一行打标，lkRank 用它算 myRank；不传则 myRank=-1 */
  isSelf?: boolean;
  [k: string]: unknown;
}

/** 355 的响应体（proto: Str2Msg{strValue2=1, strValue=2}） */
export interface ChatTargetBody {
  strValue: string;
  strValue2: string;
}

export type ChatTargetResult = { ok: true; body: ChatTargetBody } | { ok: false };

/** 非负整数收敛：protobufjs 的 int32/int64 只接受 number。 */
function int(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/** 战力口径与 621/631 一致：存档里有就用存档，没有按等级派生。 */
export function zhanliValue(p: LookupPlayer): number {
  const n = Number(p.zhanli);
  if (Number.isFinite(n) && n > 0) return Math.trunc(n);
  return zhanliOf({ lv: int(p.lv, 1) } as PlayerRecord);
}

/** 名字比较统一走 trim（客户端输入框可能带首尾空格）。 */
function normName(v: unknown): string {
  return String(v ?? '').trim();
}

/** 单条好友/搜索结果的上限，超出截断，避免一次搜索把整服玩家塞进一帧。 */
export const FRIEND_SEARCH_MAX = 20;
/** 榜单一次最多下行数，客户端 ListView 足够，同时避免 ViewPlayer 体积失控。 */
export const RANK_MAX = 30;
/** 378 的 type 常量：客户端 updateFindList 只判 code，type 固定 1（查找结果页）。 */
export const FRIEND_SEARCH_TYPE = 1;
/** 355/378 的服务器 id 缺省值（客户端 serverId 也是字符串。 */
export const DEFAULT_SERVER_ID = '1';

/**
 * 355 ChatTargetDlg：按名字精确定位私聊对象。
 * 精确匹配（客户端是把输入框原文当 str 发上来，多一个字都不该命中）；
 * 重名取存档里第一个（与 index.ts:1763-1773 的 C2S_25 查找口径一致：byId 优先、再 name 全等）。
 * 找不到 / 空名 → ok:false，接线侧应回 code=-1 的空帧（客户端此时不 emit CHAT_SEND_TARGET）。
 */
export function lkChatTarget(players: readonly LookupPlayer[], name: string): ChatTargetResult {
  const want = normName(name);
  if (!want || !players || players.length === 0) return { ok: false };
  for (const p of players) {
    if (normName(p.name) !== want) continue;
    const id = String(p.id ?? '');
    if (!id) continue;
    return { ok: true, body: { strValue: id, strValue2: String(p.serverId ?? '') || DEFAULT_SERVER_ID } };
  }
  return { ok: false };
}

/**
 * 378 FriendView 查找好友：关键字精确命中优先，其次前缀命中；空关键字返回空列表。
 * 返回 SearchHaoYouResp{list, type}：list 每行是 OLD/HOT 共有的 10 个 HaoYouBuilder 字段，
 * type 固定 1。空列表由客户端自己 setData([]) + emptyTips，不塞假玩家。
 * isOnLine 缺省 1：接线侧如果能拿到真实在线表（liveCtxs），应当把这个值覆盖掉再下发。
 */
export function lkSearchFriends(players: readonly LookupPlayer[], keyword: string): { list: Array<Record<string, unknown>>; type: number } {
  const kw = normName(keyword);
  if (!kw || !players || players.length === 0) return { list: [], type: FRIEND_SEARCH_TYPE };
  const hits: Array<{ row: Record<string, unknown>; exact: number; idx: number }> = [];
  players.forEach((p, idx) => {
    const nm = normName(p.name);
    if (!nm) return;
    const exact = nm === kw ? 1 : 0;
    if (!exact && !nm.startsWith(kw)) return;
    hits.push({
      exact,
      idx,
      row: {
        id: String(p.id ?? ''),
        name: nm,
        lv: int(p.lv, 1),
        guildName: '',
        vocation: int(p.vocation, 1),
        isOnLine: int(p.isOnLine ?? 1, 1),
        serverId: String(p.serverId ?? '') || DEFAULT_SERVER_ID,
        currSkillIndex: 0,
        zhanli: zhanliValue(p),
        touxiang: '',
      },
    });
  });
  // 精确命中排前面，其余保持存档顺序（稳定、可复现，便于单测断言）
  hits.sort((a, b) => b.exact - a.exact || a.idx - b.idx);
  return { list: hits.slice(0, FRIEND_SEARCH_MAX).map((h) => h.row), type: FRIEND_SEARCH_TYPE };
}

/** 把任意玩家子集补成 viewPlayerOf 能吃的 PlayerRecord（只读，不改入参对象）。 */
function safeRecord(p: LookupPlayer): PlayerRecord {
  const items = Array.isArray((p as { items?: unknown }).items) ? (p as { items: unknown[] }).items : [];
  const tasks = Array.isArray((p as { tasks?: unknown }).tasks) ? (p as { tasks: unknown[] }).tasks : [];
  const acceptable = Array.isArray((p as { acceptable?: unknown }).acceptable) ? (p as { acceptable: string[] }).acceptable : [];
  const doneTasks = Array.isArray((p as { doneTasks?: unknown }).doneTasks) ? (p as { doneTasks: string[] }).doneTasks : [];
  return {
    ...(p as unknown as Record<string, unknown>),
    id: String(p.id ?? ''),
    accountId: String((p as { accountId?: unknown }).accountId ?? ''),
    name: normName(p.name),
    race: int(p.race, 1),
    vocation: int(p.vocation, 1),
    sex: int(p.sex, 1),
    lv: int(p.lv, 1),
    exp: int(p.exp, 0),
    mapId: String((p as { mapId?: unknown }).mapId ?? '1'),
    mapX: int((p as { mapX?: unknown }).mapX, 0),
    mapY: int((p as { mapY?: unknown }).mapY, 0),
    money: int((p as { money?: unknown }).money, 0),
    gold: int((p as { gold?: unknown }).gold, 0),
    createdAt: int((p as { createdAt?: unknown }).createdAt, 0),
    items,
    tasks,
    acceptable,
    doneTasks,
  } as unknown as PlayerRecord;
}

/** playerInfo 兜底：viewPlayerOf 万一在畸形存档上抛错，至少让 refreshTopThree 有 playerMsg 可读。 */
function fallbackPlayerInfo(p: LookupPlayer): Record<string, unknown> {
  return {
    playerMsg: {
      id: String(p.id ?? ''),
      name: normName(p.name),
      lv: int(p.lv, 1),
      vocation: int(p.vocation, 1),
      race: int(p.race, 1),
      zhanli: zhanliValue(p),
      serverId: String(p.serverId ?? '') || DEFAULT_SERVER_ID,
      chenghaoId: '',
    },
    isLook: 1,
  };
}

/**
 * 391 排行榜：把玩家集合聚合成 RankResp{vocation, myRank, rankPlayer}。
 * - 排序：战力降序 + id 升序（稳定，同战力不看存档顺序）；
 * - rank 从 1 起，最多 RANK_MAX 行；rankPlayer 可以为空（客户端走 rank_no_ranking）；
 * - myRank：只有传了 isSelf 的玩家才给真实名次，否则 -1（客户端 myRank<0 显示 rank_no_ranking）；
 * - vocation：原样回显请求的 subType（缺省 1）。客户端 subType 是页签序号（1/2/3 用于
 *   topBg 图标与天赋图标路径 `pub_talentIcon_${vocation}${talent}`），并没有按职业过滤的证据，
 *   所以这里不做职业过滤（要过滤就得先确认官方分榜口径，属于未验证假设，宁可不猜）；
 * - talent：服务端没有天赋数据（store.ts 的 PlayerRecord 无该字段，其他模块一律写 0），
 *   这里也写 0，如实反映「没有这份数据」，不编造图标号。
 */
export function lkRank(subType: number, players: readonly LookupPlayer[]): { vocation: number; myRank: number; rankPlayer: Array<Record<string, unknown>> } {
  const vocation = int(subType, 1) || 1;
  const rows = (players ?? [])
    .filter((p) => !!String(p.id ?? '') && !!normName(p.name))
    .map((p, idx) => ({ p, idx, zhanli: zhanliValue(p) }));
  rows.sort((a, b) => b.zhanli - a.zhanli || (a.p.id < b.p.id ? -1 : a.p.id > b.p.id ? 1 : a.idx - b.idx));
  const top = rows.slice(0, RANK_MAX);
  const rankPlayer = top.map((r, i) => {
    const p = r.p;
    let playerInfo: Record<string, unknown>;
    try {
      playerInfo = viewPlayerOf(safeRecord(p), { isLook: true }) as unknown as Record<string, unknown>;
    } catch {
      playerInfo = fallbackPlayerInfo(p);
    }
    return {
      rank: i + 1,
      name: normName(p.name),
      lv: int(p.lv, 1),
      zhanli: r.zhanli,
      playerInfo,
      talent: 0,
      id: String(p.id ?? ''),
    };
  });
  const self = top.findIndex((r) => r.p.isSelf === true);
  return { vocation, myRank: self >= 0 ? self + 1 : -1, rankPlayer };
}

/**
 * 探针用：本模块读到的表/常量规模。三个协议都没有配置表（355 只查玩家名，
 * 378/391 聚合玩家集合），所以这里回的是模块常量，便于 tools/check-lookup.mjs
 * 断言「脚本里的预期值」与「模块实际行为」不会漂移。
 */
export function lkTableSizes(): Record<string, number> {
  return {
    friendSearchMax: FRIEND_SEARCH_MAX,
    rankMax: RANK_MAX,
    friendSearchType: FRIEND_SEARCH_TYPE,
    chatTargetFields: 2,
  };
}
