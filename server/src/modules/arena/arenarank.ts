// M4 长尾：竞技场排行榜（M3 排行榜）跨连接实时榜单。
// 仿 multiplayer.ts / chat.ts / roomsync.ts / auctionsync.ts：只依赖 Ctx 的结构子集，
// 避免与 index.ts 循环 import；纯逻辑可用 tools/check-arena-rank.mjs --unit 单测。
// 客户端消费者：client-hot/ArenaManager.ts initEvent() 监听 S2C_631 调 initData：
//   initData(e){rankListData=e.arenaRankPlayer, myRank=e.myRank, myScore=e.myScore, maxScore=e.maxRank}
//   onGetArenaRankMsg(){sendMsg(C2S_631)}；ArenaSignUpDlg.onRefreshView 要求 arenaRankPlayer.length>=3。
// NetClient.ts dispatch 对无 netFun 注册的消息以 msgId 发 EventCenter（与 352 聊天一致）。
//
// 第 277 轮（对齐官服）：官服 631 实测（captures/official/20261123-1920-relogin seq150/177 各
// 1,279,833 B、captures/official/20261124-1948 seq147 1,292,295 B）三条帧全部是
//   rows=200 / myRank=-1 / myScore=-1 / maxRank=-1 / code=0，rank 严格 1..200 连续，id 200 全唯一，
//   isRobot 189~191 且**机器人与真人按 score 混排**（rank 11 就是机器人），
//   playerInfo **200/200 行非空**（含机器人），单行 21~34 KB JSON / ≈6.4 KB 二进制。
// 因此本文件的上限口径改为「200 行 + 每行真 playerInfo + -1 哨兵」，见 officialArenaRows()。
//
// 为什么 playerInfo 不能是 {}（官服实测的反面教训）：客户端 ArenaThisSeverView.refreshTopThree
// 前三个头像位调 userModel.showPlayer(a?.playerInfo)，而 client-hot/UserModelComp.showPlayer 首行就读
//   e.playerMsg.race（外加 mountId/mountLevel/equipList/cpEquipList），playerInfo 为空对象必然
//   TypeError ⇒ 本服竞技场界面直接崩。官服不崩的唯一原因就是 playerInfo 恒非空。
//
// 诚实边界：
//   - score 曲线仍是本服设计值 fitScore(lv)=1000+lv*20（保护 arenapvp 的胜负判据与既有验收断言）；
//   - 机器人分数按官服实测区间 45..983 生成，因此真人（>=1020）恒在机器人之上；官服实测是两者混排；
//   - 机器人名字照抄官服实测字面量 SCRIPTFANYI002480（客户端无对应 i18n key，官方原样显示）；
//   - hurtString / skillPrograms / monengPrograms / fan / tbcLv / monengId / skillOpen / moheOpen
//     官服也全空/全 0（实测），本文件同样不填。
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

/** 竞技场榜单所需的玩家字段最小子集（index.ts 的 PlayerRecord 结构上满足）。 */
export interface ArenaPlayer {
  id: string;
  name: string;
  lv: number;
  vocation: number;
}

/** index.ts 的 Ctx 结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface ArenaPeer {
  connId: number;
  player: ArenaPlayer | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/** 631 ArenaRankPlayer 的 22 个字段（proto/hot/gamepb.proto:1879-1902）。 */
export interface ArenaRow {
  id: string;
  name: string;
  lv: number;
  fight: number;
  score: number;
  isRobot: number;
  rank: number;
  curTouxinag: string;
  curChenghao: string;
  playerInfo: Record<string, unknown>;
  vocation: number;
  serverId: string;
  fan: number;
  skillPrograms: unknown[];
  tbcLv: number;
  curTouXiangKuang: string;
  ascriptionSerId: string;
  hurtString: string;
  monengId: number;
  monengPrograms: unknown[];
  skillOpen: number;
  moheOpen: number;
}

/** 官服实测一次下发 200 行。 */
export const OFFICIAL_RANK_ROWS = 200;

/** 机器人陪跑模板（仅 legacy arenaRankRows 用；官服口径走 robotRecordAt）。 */
const ROBOTS: Array<Pick<ArenaRow, 'id' | 'name' | 'lv' | 'fight' | 'score' | 'vocation'>> = [
  { id: 'rb-1', name: '见习骑士', lv: 6, fight: 900, score: 500, vocation: 1 },
  { id: 'rb-2', name: '流浪法师', lv: 4, fight: 700, score: 400, vocation: 3 },
  { id: 'rb-3', name: '见习游侠', lv: 2, fight: 600, score: 300, vocation: 2 },
];

/** 拟合积分：无官方数据，按等级派生（1000 + lv*20），只保证排序稳定可测。
 * 仍被 arenapvp.pvpPreviewWin / arenacross / springharm 复用，曲线不可轻改。 */
export function fitScore(p: ArenaPlayer): number { return 1000 + Number(p.lv || 0) * 20; }

/** 空行骨架：官服也全空/全 0 的字段统一从这里补，避免各构造点漏字段。 */
function blankRow(): ArenaRow {
  return {
    id: '', name: '', lv: 0, fight: 0, score: 0, isRobot: 0, rank: 0,
    curTouxinag: '', curChenghao: '', playerInfo: {},
    vocation: 0, serverId: '', fan: 0, skillPrograms: [], tbcLv: 0,
    curTouXiangKuang: '', ascriptionSerId: '', hurtString: '', monengId: 0,
    monengPrograms: [], skillOpen: 0, moheOpen: 0,
  };
}

/**
 * 聚合在线真实玩家为榜单行（legacy：>=3 行、机器人陪跑、playerInfo 空）。
 * 保留给 check-arena-rank.mjs --unit 与未传 worldPlayers 的调用方；631 正式路径已改 officialArenaRows。
 */
export function arenaRankRows<T extends ArenaPeer>(all: Iterable<T>): ArenaRow[] {
  const seen = new Set<string>();
  const rows: ArenaRow[] = [];
  for (const c of all) {
    const p = c.player;
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const sc = fitScore(p);
    rows.push({ ...blankRow(), id: p.id, name: p.name, lv: Number(p.lv || 0), fight: sc, score: sc,
      vocation: Number(p.vocation || 0), serverId: '1' });
  }
  const need = Math.max(0, 3 - rows.length);
  for (const r of ROBOTS.slice(0, need)) {
    rows.push({ ...blankRow(), id: r.id, name: r.name, lv: r.lv, fight: r.fight, score: r.score,
      isRobot: 1, vocation: r.vocation, serverId: '1' });
  }
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

/* ============================ 官服口径（第 277 轮） ============================ */

/** 官服实测机器人 id 形如 `<20 位数字>robot<NN>`；这里用固定前缀 + 序号，保证确定性且不撞真人 id。 */
function robotIdOf(i: number): string {
  return '99999999990000000000' + 'robot' + String(i).padStart(2, '0');
}

/**
 * 机器人骨架 PlayerRecord：只为喂给 viewPlayerOf() 产出非空 playerInfo。
 * 不写库存档（纯内存构造，随机数一律用序号推导，保证同一 i 永远同一行）。
 */
function robotRecordAt(i: number): PlayerRecord {
  const lv = 20 + (i % 9);
  return {
    id: robotIdOf(i),
    accountId: 'robot',
    name: 'SCRIPTFANYI002480',
    race: (i % 4) + 1,
    vocation: 1 + (i % 3),
    sex: 1,
    lv,
    exp: 0,
    mapId: '',
    mapX: 0,
    mapY: 0,
    money: 0,
    gold: 0,
    createdAt: 0,
    items: [],
    tasks: [],
    acceptable: [],
    doneTasks: [],
    skills: [],
  };
}

/** r358 Batch 15C：631 每行 score 的取值来源（缺省仍用本服等级拟合分 fitScore）。 */
export type ArenaScoreOf = (p: PlayerRecord) => number;

/**
 * 真人行：fight 用战力、score 用调用方给的竞技场积分（缺省 fitScore）、playerInfo 用 viewPlayerOf。
 * r358 Batch 15C：官方 1.0.486 RuleData.txt:24 明示「初始 1V1 竞技场积分为 0 点，胜利后按双方段位积分差距
 * 获得/扣除，周日 600 分以上重置为 600」，客户端 ArenaThisSeverView 也把 631.score 显示成「积分」
 * （ArenaFightDlg 行内三列 = rank / score / fight，见 tools 证据）。旧实现恒发 fitScore=1000+lv*20
 * ⇒ 新号一进榜就 ≥1000 分、且打完整场对局榜分不动（mp5 s8 ⑭ partial）。现在改由 pvp 积分台账驱动。
 */
function realRowOf(p: PlayerRecord, scoreOf?: ArenaScoreOf): ArenaRow {
  const using = p.waiGuan?.using ?? {};
  return {
    ...blankRow(),
    id: p.id,
    name: p.name,
    lv: Number(p.lv || 0),
    fight: zhanliOf(p),
    score: scoreOf ? Math.max(0, Math.round(Number(scoreOf(p)) || 0)) : fitScore(p),
    isRobot: 0,
    curTouxinag: using['0'] ?? '',
    curChenghao: using['1'] ?? '',
    curTouXiangKuang: using['3'] ?? '',
    playerInfo: viewPlayerOf(p) as unknown as Record<string, unknown>,
    vocation: Number(p.vocation || 0),
    serverId: '1',
    ascriptionSerId: '1',
  };
}

/** 机器人行：score 落在官服实测区间 45..983，fight 落在实测区间 3620..67089。 */
function robotRowAt(i: number): ArenaRow {
  const rec = robotRecordAt(i);
  return {
    ...blankRow(),
    id: rec.id,
    name: rec.name,
    lv: rec.lv,
    fight: 3620 + ((i * 1777) % 63000),
    score: 45 + ((i * 97) % 940),
    isRobot: 1,
    playerInfo: viewPlayerOf(rec) as unknown as Record<string, unknown>,
    vocation: rec.vocation,
    serverId: '',
    ascriptionSerId: '',
  };
}

/** world 玩家集合签名：角色增删/升级/改名/换装都会变，变了就重建缓存。 */
const rowCache = { sig: '', rows: [] as ArenaRow[] };
function worldSig(players: PlayerRecord[], scoreOf?: ArenaScoreOf): string {
  const parts: string[] = [];
  for (const p of players) {
    parts.push([p.id, p.name, p.lv, p.vocation, zhanliOf(p), (p.waiGuan?.using ?? {})['0'] ?? '',
      (p.waiGuan?.using ?? {})['1'] ?? '', (p.waiGuan?.using ?? {})['3'] ?? '', p.items.length,
      scoreOf ? Math.round(Number(scoreOf(p)) || 0) : ''].join('~'));
  }
  return parts.join('|');
}

/**
 * 官服口径榜单：真人在前（按 score 降序）+ 机器人补到 200 行，rank 严格 1..200 连续。
 * 返回值是**共享缓存**，调用方只读不改（index.ts 的扇出靠它只算一次）。
 */
export function officialArenaRows(players: Iterable<PlayerRecord>, scoreOf?: ArenaScoreOf): ArenaRow[] {
  const list = [...players];
  const sig = worldSig(list, scoreOf);
  if (rowCache.sig === sig) return rowCache.rows;
  const rows: ArenaRow[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    rows.push(realRowOf(p, scoreOf));
  }
  for (let i = 0; rows.length < OFFICIAL_RANK_ROWS; i++) rows.push(robotRowAt(i));
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  rows.forEach((r, i) => { r.rank = i + 1; });
  rowCache.sig = sig;
  rowCache.rows = rows;
  return rows;
}

/**
 * 官服口径 631 响应体。myRank/myScore/maxRank 三哨兵全 -1 —— 官服三帧实测均 -1（跨服榜语义），
 * 客户端 ArenaThisSeverView 对 myRank<0 走 rank_no_ranking、myScore>0?:'0'，与官服同构，不会崩。
 * 因为哨兵是常量，**所有连接视角的 body 完全相同**，扇出时可以只算一次。
 */
export function arenaRankOfficialBody(players: Iterable<PlayerRecord>, hot: boolean, scoreOf?: ArenaScoreOf): Record<string, unknown> {
  const rows = officialArenaRows(players, scoreOf);
  const body: Record<string, unknown> = { arenaRankPlayer: rows, myRank: -1, myScore: -1 };
  // HOT 表 ArenaRankInfo 多 maxRank=4；OLD 表无该字段，proto.ts coerce 按字段名静默丢弃。
  if (hot) body.maxRank = -1;
  return body;
}

/**
 * 构造 631 ArenaRankInfo 响应体。
 * 传了 worldPlayers 就走官服口径（200 行 + 真 playerInfo + -1 哨兵）；
 * 不传则保持旧行为（仅在线 roster + 机器人凑 3 行 + 按视角算 myRank），供单测/降级路径使用。
 */
export function arenaRankBody<T extends ArenaPeer>(
  self: T, all: Iterable<T>, hot: boolean, worldPlayers?: Iterable<PlayerRecord>, scoreOf?: ArenaScoreOf,
): Record<string, unknown> {
  if (worldPlayers) return arenaRankOfficialBody(worldPlayers, hot, scoreOf);
  const rows = arenaRankRows(all);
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

/** roster 变化时 631 扇出的收件人：所有已进游戏的连接，按 connId 去重（含触发者）。 */
export function arenaRankPeers<T extends ArenaPeer>(all: Iterable<T>): T[] {
  const out: T[] = [];
  const seen = new Set<number>();
  for (const c of all) {
    if (!c.player) continue;
    if (seen.has(c.connId)) continue;
    seen.add(c.connId);
    out.push(c);
  }
  return out;
}
