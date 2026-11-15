// M4 长尾：竞技场排行榜（M3 排行榜）跨连接实时榜单。
// 仿 multiplayer.ts / chat.ts / roomsync.ts / auctionsync.ts：只依赖 Ctx 的结构子集，
// 避免与 index.ts 循环 import；纯逻辑可用 tools/check-arena-rank.mjs --unit 单测。
// 客户端消费者：client-hot/ArenaManager.ts initEvent() 监听 S2C_631 调 initData：
//   initData(e){rankListData=e.arenaRankPlayer, myRank=e.myRank, myScore=e.myScore, maxScore=e.maxRank}
//   onGetArenaRankMsg(){sendMsg(C2S_631)}；ArenaSignUpDlg.onRefreshView 要求 arenaRankPlayer.length>=3。
// NetClient.ts dispatch 对无 netFun 注册的消息以 msgId 发 EventCenter（与 352 聊天一致）。
// GAP：旧 631 handler 写死「自己 + 2 机器人陪跑」、myRank 恒 1，不聚合在线真人，
//   且玩家登录/离场时其它连接的榜单不刷新。这里改为聚合 liveCtxs 在线真实玩家 +
//   roster 变化扇出 631 给所有在线连接，每个连接视角的 myRank/myScore 单独算。
// 诚实边界：无官方竞技场积分表（全库无 arenaScore / 632-640 handler），
//   score/fight 为按等级拟合值，不宣称与官方一致；机器人陪跑保证榜单 >=3 行不崩客户端。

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

export interface ArenaRow {
  id: string;
  name: string;
  lv: number;
  fight: number;
  score: number;
  isRobot: number;
  rank: number;
  vocation: number;
  serverId: string;
  playerInfo: Record<string, unknown>;
}

/** 机器人陪跑模板（沿用旧 631 的名字/等级/战力；score 压到最低保证真人优先）。 */
const ROBOTS: ArenaRow[] = [
  { id: 'rb-1', name: '见习骑士', lv: 6, fight: 900, score: 500, isRobot: 1, rank: 0, vocation: 1, serverId: '1', playerInfo: {} },
  { id: 'rb-2', name: '流浪法师', lv: 4, fight: 700, score: 400, isRobot: 1, rank: 0, vocation: 3, serverId: '1', playerInfo: {} },
  { id: 'rb-3', name: '见习游侠', lv: 2, fight: 600, score: 300, isRobot: 1, rank: 0, vocation: 2, serverId: '1', playerInfo: {} },
];

/** 拟合积分：无官方数据，按等级派生（1000 + lv*20），只保证排序稳定可测。 */
export function fitScore(p: ArenaPlayer): number { return 1000 + Number(p.lv || 0) * 20; }

/**
 * 聚合在线真实玩家为榜单行：只取 player 非空的连接，按 player.id 去重（同角色多连接算一次），
 * score 降序 + id 升序稳定排序，rank 从 1 起；不足 3 行补机器人陪跑，保证 >=3 行。
 */
export function arenaRankRows<T extends ArenaPeer>(all: Iterable<T>): ArenaRow[] {
  const seen = new Set<string>();
  const rows: ArenaRow[] = [];
  for (const c of all) {
    const p = c.player;
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id);
    const sc = fitScore(p);
    rows.push({ id: p.id, name: p.name, lv: Number(p.lv || 0), fight: sc, score: sc,
      isRobot: 0, rank: 0, vocation: Number(p.vocation || 0), serverId: '1', playerInfo: {} });
  }
  const need = Math.max(0, 3 - rows.length);
  for (const r of ROBOTS.slice(0, need)) rows.push({ ...r });
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

/** 构造单连接视角的 631 ArenaRankInfo 响应体（myRank/myScore 按 self 在榜中位置）。 */
export function arenaRankBody<T extends ArenaPeer>(self: T, all: Iterable<T>, hot: boolean): Record<string, unknown> {
  const rows = arenaRankRows(all);
  const pid = self.player ? self.player.id : null;
  const mine = pid ? rows.find((r) => r.id === pid) : null;
  const body: Record<string, unknown> = {
    arenaRankPlayer: rows,
    myRank: mine ? mine.rank : 0,
    myScore: mine ? mine.score : 0,
  };
  // HOT 表 ArenaRankInfo 多 maxRank=4；OLD 表无该字段，proto.ts coerce 按字段名静默丢弃，
  // 所以双表统一写即可，OLD 路径逐字节不变。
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
