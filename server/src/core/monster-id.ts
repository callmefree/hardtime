/**
 * r361 Batch 18A（P0-a）：怪物重生 id。
 *
 * 旧实现在 onMonsterDead 里内联 `${tId}-r${(Date.now() % 1e6).toString(36)}`：
 *   同一毫秒死掉的**同种**怪会拿到同一个 id。每点 1 只时几乎撞不上；本批「每点一簇 5 只」之后，
 *   一次群伤把簇里 5 只同种怪同帧打死（onMonsterDead 连调 5 次、Date.now() 相同）就会 5 只抢一个 id：
 *   `ctx.monsters.delete(id); ctx.monsters.set(nid, m)` 只剩最后一只，簇永远回不到 5 只。
 * 所以 id 里带一个进程内单调序号（seq），格式仍是 `<tId>-r<base36 时间>-<base36 序号>`。
 * 官方实例怪（homeKey = 官服原 id）保持原 id 复活，与本函数无关。
 */
export function respawnMonsterId(tId: string, nowMs: number, seq: number, homeKey?: string): string {
  if (homeKey) return String(homeKey);
  return `${tId}-r${(Math.abs(Math.floor(nowMs)) % 1000000).toString(36)}-${Math.abs(Math.floor(seq)).toString(36)}`;
}
