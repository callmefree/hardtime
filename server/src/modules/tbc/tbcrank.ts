/** 第 119 轮 + batch28e(AC-013)：轮制排行榜 662/665（归纳/钓鱼）与 TBC 同族 1662/1665。
 * 客户端契约（client-hot-486 逐字实读）：
 *  GuiNaRankDlg.onRefreshView 读 rankplayer[].time（formatLeftTime 秒数）→ time=最佳用时秒，序按 bestS 升序；
 *  FishRankDlg.onRefreshView 读 rankplayer + diaoyuRank/diaoyuSorce → time=catches，序按 catches 降序。
 * 数据源均为真台账：普通族 actPlay.guiNa.bestS / actPlay.fish.catches（663/664、669/670 落盘，28d 已修）；
 * TBC 族 lunzhiMini.guiNaBestS（1664 落盘）/ lunzhiMini.fish[fishId].caught。无成绩玩家列末（time=0）但保结构非空。
 * 仅返回真实玩家行（world.allPlayers），不再合成 mtFavorRank 假榜（1727 好感度榜走 mtFavorRank 不受影响）。
 */
import type { PlayerRecord } from '../../core/store.ts';

const FALLBACK = () => ({
  rankplayer: [{ id: 'tbc-rank-1', rank: 1, name: '玩家', lv: 1, curTouxiang: '', vocation: 1, time: '0', touXiangKuang: '' }],
  diaoyuRank: 1, diaoyuSorce: 0,
});

function guiNaBestOf(p: PlayerRecord, tbc: boolean): number {
  if (tbc) {
    const s = (p as unknown as { lunzhiMini?: { guiNaBestS?: number; guiNaWins?: number } }).lunzhiMini;
    const b = Number(s?.guiNaBestS ?? 0);
    if (Number.isFinite(b) && b > 0) return Math.trunc(b);
    return 0; // TBC 无秒数源时不编造用时（wins 仅计数，不冒充秒）
  }
  const g = (p as unknown as { actPlay?: { guiNa?: { bestS?: number } } }).actPlay?.guiNa;
  const b = Number(g?.bestS ?? 0);
  return Number.isFinite(b) && b > 0 ? Math.trunc(b) : 0;
}
function fishCatchOf(p: PlayerRecord, tbc: boolean): number {
  if (tbc) {
    const fish = (p as unknown as { lunzhiMini?: { fish?: Record<string, { caught?: number }> } }).lunzhiMini?.fish ?? {};
    return Object.values(fish).reduce((n, r) => n + Math.max(0, Math.trunc(Number(r?.caught ?? 0) || 0)), 0);
  }
  const f = (p as unknown as { actPlay?: { fish?: { catches?: number } } }).actPlay?.fish;
  const c = Number(f?.catches ?? 0);
  return Number.isFinite(c) && c > 0 ? Math.trunc(c) : 0;
}

function build(p: PlayerRecord | null | undefined, players: PlayerRecord[], fish: boolean, tbc: boolean) {
  if (!p) return FALLBACK();
  const scoreOf = (q: PlayerRecord) => (fish ? fishCatchOf(q, tbc) : guiNaBestOf(q, tbc));
  const seen = new Set<string>(); const rows: Array<{ id: string; name: string; lv: number; vocation: number; score: number; self: boolean }> = [];
  for (const q of players ?? []) {
    if (!q || !q.id || seen.has(q.id)) continue; seen.add(q.id);
    rows.push({ id: String(q.id), name: String(q.name ?? ''), lv: Number(q.lv ?? 1) || 1, vocation: Number(q.vocation ?? 1) || 1, score: scoreOf(q), self: q.id === p.id });
  }
  if (!seen.has(p.id)) rows.push({ id: String(p.id ?? ''), name: String(p.name ?? ''), lv: Number(p.lv ?? 1) || 1, vocation: Number(p.vocation ?? 1) || 1, score: scoreOf(p), self: true });
  rows.sort((a, b) => {
    if (fish) return b.score - a.score || a.id.localeCompare(b.id);
    const az = a.score <= 0, bz = b.score <= 0;
    if (az !== bz) return az ? 1 : -1;
    return (a.score - b.score) || a.id.localeCompare(b.id);
  });
  const rankplayer = rows.map((r, i) => ({ id: r.id, rank: i + 1, name: r.name, lv: r.lv, curTouxiang: '', vocation: r.vocation, time: String(r.score), touXiangKuang: '' }));
  const myIdx = rows.findIndex((r) => r.self);
  return { rankplayer, diaoyuRank: myIdx >= 0 ? myIdx + 1 : 0, diaoyuSorce: myIdx >= 0 ? rows[myIdx].score : 0 };
}

/** 普通族：662 归纳榜 / 665 钓鱼榜。players 为 world.allPlayers() 真玩家集。 */
export function guiNaRankPayload(p: PlayerRecord | null | undefined, players: PlayerRecord[], fish: boolean) {
  return build(p, players ?? [], fish, false);
}
export function tbcGuiNaRankPayload(p: PlayerRecord | null | undefined, players: PlayerRecord[] = [], fish = false) {
  return build(p, players, fish, true);
}
