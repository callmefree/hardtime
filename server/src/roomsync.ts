// M4 长尾：组队副本房间跨连接实时同步。
// 仿 multiplayer.ts / chat.ts：只依赖 Ctx 的结构子集，避免与 index.ts 循环 import。
// 客户端消费者：client-hot/FubenRoomDlg.ts initEvent() 监听 S2C_303 调 updateRoomData；
// client-hot/FubenManager.ts 也监听 S2C_303 刷新 myRoomData。
// 旧实现只把 303 推给触发动作的那一个连接，同房间其他成员收不到，这里补齐扇出。

/** index.ts 的 Ctx 结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface RoomPeer {
  connId: number;
  roomId?: string;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/**
 * 计算一次房间状态广播（S2C_303 Room）的收件人：
 * - all 中 roomId 与给定房间一致的连接全部入选；
 * - extra（通常是触发动作的连接）强制入选，即使它尚未写入 roomId；
 * - 按 connId 去重，避免同一连接被投两次；
 * - 房间 id 为空时只投 extra，不误广播给全体在线连接。
 */
export function roomPeers<T extends RoomPeer>(
  all: Iterable<T>,
  roomId: string,
  extra: Iterable<T> = [],
): T[] {
  const rid = String(roomId ?? '').trim();
  const out: T[] = [];
  const seen = new Set<number>();
  const push = (c: T) => {
    if (!seen.has(c.connId)) { seen.add(c.connId); out.push(c); }
  };
  if (rid) {
    for (const c of all) {
      if (String(c.roomId ?? '').trim() === rid) push(c);
    }
  }
  for (const c of extra) push(c);
  return out;
}