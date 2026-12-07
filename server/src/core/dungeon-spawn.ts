// 第 19X 轮（P0）：副本图 boss 摆位 —— 官方点位优先，旧「按行列自动摆位」只作兜底。
//
// 背景（/workspace/.tmp/19t/report.md §1）：监狱 f1012 四只 boss 全挤在入口 94,14 附近。
//   根因不是没有官方坐标，而是两处都没吃：
//   ① `index.ts` 的副本自动摆位分支用 `MapConfig.inPoints`（94,14）按 3 格行列铺开；
//   ② 官方点位分支的 `fieldLike = !isCopyMap(mid) …` 把**所有副本图**排除在外。
//   而官方坐标本来就在表里：`TuiJianGuaJiData.txt` 有 (map,x,y,monsterId) 真值，
//   经 tools/gen-points.mjs 落到 `server/data/official-points.json`（f1012 四条：44,44 / 19,57 / 87,69 / 54,84）。
//
// 本文件只做纯计算（不读配置表以外的状态、不发帧），便于单测钉住「官方优先 / 兜底保留」。
import { getMap } from './maps.ts';

/** 一个 boss 落点。`src` 记录来源，日志与报告据此区分「官方点位」与「本地兜底」。 */
export interface DungeonPoint {
  tId: string;
  x: number;
  y: number;
  respawnSec: number;
  src: 'official' | 'fallback';
}

/** 官方点位条目（official-points.json 的 shapes 子集）。 */
export interface OfficialPoint {
  tId: string;
  x: number;
  y: number;
}

/** 旧兜底摆位（逐字保留 19T §1.1 的公式，坐标属本地设计值）：入口点上移 3 格，每行 3 只、行距 3 格。 */
export function fallbackBossPoint(mapId: string, index: number): { x: number; y: number } {
  const def = getMap(String(mapId ?? ''));
  const bx = def?.x ?? 20;
  const by = def?.y ?? 20;
  return { x: bx + (index % 3) * 3, y: by - 3 - Math.floor(index / 3) * 3 };
}

/**
 * 副本图 boss 落点：按 `FubenConfig.boss` 的顺序逐只取官方点位，取不到的才退回旧兜底。
 *
 * 语义要点：
 *  · 顺序/数量只由 `bossIds` 决定 —— 官方点位表里多出来的 tid（例如 f1031 的 Bs2031005 不在
 *    FubenConfig.boss 里）不会凭空多刷一只；
 *  · 每只 boss 只放 1 个点（副本 boss 是唯一实体，不做野外那种「一点一簇 5 只」展开）；
 *  · `respawnSec` 恒 0：副本怪本来就不重生（onMonsterDead 里 isCopyMap 直接 return）。
 */
export function dungeonBossPoints(mapId: string, bossIds: string[], official: OfficialPoint[] | undefined): DungeonPoint[] {
  const off = Array.isArray(official) ? official : [];
  return bossIds.map((tId, i) => {
    const hit = off.find((o) => String(o.tId) === String(tId));
    if (hit && Number.isFinite(Number(hit.x)) && Number.isFinite(Number(hit.y))) {
      return { tId, x: Number(hit.x), y: Number(hit.y), respawnSec: 0, src: 'official' as const };
    }
    const fb = fallbackBossPoint(mapId, i);
    return { tId, x: fb.x, y: fb.y, respawnSec: 0, src: 'fallback' as const };
  });
}

/**
 * 副本怪实体 id。与 `spawnForMap` 的生成规则逐字一致（`M${300000 + 点位序号}`），
 * 这样 S2C_321 在刷怪前合成的条目与刷怪后真实体**同 id** ⇒ 客户端 addMonster/列表按 id 原地更新，
 * 不会出现「列表里 4 个 id、场景里另外 4 个 id」的两套实体。
 */
export function dungeonMonsterId(tId: string, index: number): string {
  return /^M\d+$/.test(String(tId)) ? String(tId) : `M${300000 + index}`;
}
