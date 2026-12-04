// M4 长尾：拍卖行（交易）跨连接实时同步。
// 仿 multiplayer.ts / chat.ts / roomsync.ts：只依赖 Ctx 的结构子集，避免与 index.ts 循环 import。
// 客户端消费者：client-hot/AuctionManager.ts initEvent() 监听 S2C_163 调 buyInfoListUpdate
//   （读 t.pmUnionList 刷新市场页）；NetClient.ts dispatch 对无 netFun 注册的消息以 msgId
//   为事件名 emit 到 EventCenter，uuid=0 的主动推送同样触发消费者。
// GAP：旧实现 164 上架 / 161 下架 / 162 购买 只把结果回给触发动作的单连接，
//   其他在线连接的市场页（163）不刷新，看不到新挂牌 / 下架 / 售出。
import type { PlayerRecord } from '../../core/store.ts';

/** index.ts 的 Ctx 结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface AuctionPeer {
  connId: number;
  player: PlayerRecord | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/**
 * 计算一次市场页刷新（S2C_163）的收件人：
 * - 排除触发动作的连接（它已收到 164/161 我的出售，或 162 的 163 响应，无需重复推送）；
 * - 只投已进游戏（player 非空）的连接：163 列表按 player.id 过滤自己挂牌，未登录连接无意义；
 * - 按 connId 去重，避免同一连接被投两次。
 * 注意：每个收件人的 163 载荷必须按各自 player.id 单独算（auctionPage 会过滤自己挂牌），
 *   因此本 helper 只负责选人，载荷在 index.ts 的 broadcastAuction 里逐连接生成。
 */
export function auctionPeers<T extends AuctionPeer>(
  trigger: T,
  all: Iterable<T>,
): T[] {
  const out: T[] = [];
  const seen = new Set<number>();
  for (const c of all) {
    if (c.connId === trigger.connId) continue;
    if (!c.player) continue;
    if (seen.has(c.connId)) continue;
    seen.add(c.connId);
    out.push(c);
  }
  return out;
}
