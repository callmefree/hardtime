// 第 228 轮：真实聊天历史的环形缓冲（264 帮派频道历史 / 356 世界频道离线推送队列）。
// 诚实边界：只保存「本进程内真实发生过的聊天」——即 C2S_351 广播出去的那条 body 原文，
// 不落盘、不跨重启、不生成任何系统文案。没有历史可回时 handler 回 code=-1 空帧：
// 客户端 ChatManager._handleGuildChatHistroy 与 356 的 sendMsgCallBack 都在 code!=0 时整段跳过；
// 绝不能回「code=0 + 0 字节」——那会让客户端解引用 null（第 217 轮空载荷教训）。

export const CHATHIST_MAX = 50;

export type ChatRow = Record<string, unknown>;

const store = new Map<string, ChatRow[]>();

/** 频道键：帮派频道(GUILD=3) 按 guildId 分桶，世界频道(WORLD=1) 单桶，其余频道不记（客户端只有这两个历史入口）。 */
export function chatHistKeyOf(type: number, guildId: string): string | null {
    const t = Number(type);
    if (t === 3) return guildId ? 'guild:' + guildId : null;
    if (t === 1) return 'world';
    return null;
}

/** 记一条真实聊天（超上限丢最旧）。row 必须是原样广播出去的 body，不做任何改写。 */
export function chatHistPush(key: string, row: ChatRow): void {
    if (!key || !row) return;
    const buf = store.get(key) ?? [];
    buf.push(row);
    if (buf.length > CHATHIST_MAX) buf.splice(0, buf.length - CHATHIST_MAX);
    store.set(key, buf);
}

/** 取历史（浅拷贝数组，行对象原样返回）。 */
export function chatHistRows(key: string): ChatRow[] {
    const buf = store.get(key);
    return buf ? buf.slice() : [];
}

/** 探针/测试用清空。 */
export function chatHistClear(): void {
    store.clear();
}
