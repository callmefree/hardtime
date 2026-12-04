// M4 长尾：resp:352 聊天收件人分流（频道 / 场景 / 私聊目标）。
// 仿 multiplayer.ts：只依赖 Ctx 的结构子集，避免与 index.ts 循环 import。
// 客户端频道枚举来自 client-hot/Const.ts 的 CHANNEL_TAG：
//   CURRENT=0 WORLD=1 GROUP=2 GUILD=3 PRIVATE=4 JIHESHI=5
//   BATTLEFRONT=6 MOTA=7 ALL=8
import type { PlayerRecord } from '../../core/store.ts';

/** index.ts 的 Ctx 结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface ChatPeer {
  connId: number;
  player: PlayerRecord | null;
  roomId?: string;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

/** 与客户端 CHANNEL_TAG 对齐。 */
export const CHAT = {
  CURRENT: 0, WORLD: 1, GROUP: 2, GUILD: 3, PRIVATE: 4,
  JIHESHI: 5, BATTLEFRONT: 6, MOTA: 7, ALL: 8,
} as const;

/**
 * 计算一条聊天消息（S2C_352）的真实收件人。
 * - PRIVATE=4：只投给 sender 自己 + player.id === targetId 的连接；
 * - GROUP=2：只投给 sender 自己 + 同一非空 roomId 的连接；
 * - GUILD=3：只投给 sender 自己 + 同一非空 guild.id 的连接；
 * - 其余（当前/世界/集结/战场/魔塔/全部）：保持旧行为，全体在线广播。
 * 发送者自己永远在结果里（C2S_351 用 sendMsgCallBack，需回显 uuid）。
 * 无匹配目标时结果退化为「只有发送者」，不泄露给无关连接。
 */
export function chatRecipients<T extends ChatPeer>(
  sender: T,
  all: Iterable<T>,
  type: number,
  targetId: string,
): T[] {
  const out: T[] = [];
  const seen = new Set<number>();
  const push = (c: T) => { if (!seen.has(c.connId)) { seen.add(c.connId); out.push(c); } };
  const selfRoom = String(sender.roomId ?? '').trim();
  const selfGuild = String(sender.player?.guild?.id ?? '').trim();
  const tid = String(targetId ?? '').trim();
  for (const c of all) {
    let hit = false;
    switch (type) {
      case CHAT.PRIVATE:
        hit = tid !== '' && String(c.player?.id ?? '') === tid;
        break;
      case CHAT.GROUP:
        hit = selfRoom !== '' && String(c.roomId ?? '').trim() === selfRoom;
        break;
      case CHAT.GUILD:
        hit = selfGuild !== '' && String(c.player?.guild?.id ?? '').trim() === selfGuild;
        break;
      default:
        hit = true;
    }
    if (hit) push(c);
  }
  push(sender);
  return out;
}
