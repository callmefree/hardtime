// 第 19X 轮（P0）→ 第 20A 轮全量补齐：副本图 boss 落点纯函数（官方点位优先，旧自动摆位兜底）。
//
// 本文件只做纯计算（不读配置表以外的状态、不发帧），便于单测钉住「官方优先 / 兜底保留」。
import { getMap } from './maps.ts';
import { OFFICIAL_POINTS } from './spawn-official.ts';
import { bossGroupsOf, relaDungeonIdOf } from '../modules/fuben_room/fubenconfig.ts';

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

/** 兜底摆位（距离入口至少 8 格，每行 3 只、行距 3 格，不重叠）。 */
export function fallbackBossPoint(mapId: string, index: number): { x: number; y: number } {
  const def = getMap(String(mapId ?? ''));
  const bx = def?.x ?? 20;
  const by = def?.y ?? 20;
  const x = bx + (index % 3) * 3;
  const y = by >= 12 ? by - 8 - Math.floor(index / 3) * 3 : by + 8 + Math.floor(index / 3) * 3;
  return { x, y };
}

function findOfficialHit(mapId: string, tId: string, official: OfficialPoint[] | undefined): OfficialPoint | undefined {
  const off = Array.isArray(official) ? official : [];
  const direct = off.find((o) => String(o.tId) === String(tId) && Number.isFinite(Number(o.x)) && Number.isFinite(Number(o.y)));
  if (direct) return direct;
  // 20A：T_syf1023 的 T_SyBs5023001..5 在 TuiJianGuaJiData 里误标为 T_f1023
  if (/^T_syf/i.test(mapId)) {
    const alias = OFFICIAL_POINTS[mapId.replace(/^T_syf/i, 'T_f')] ?? [];
    const hit = alias.find((o) => String(o.tId) === String(tId) && Number.isFinite(Number(o.x)) && Number.isFinite(Number(o.y)));
    if (hit) return hit;
  }
  // 20A：fmj1001..1017 通过 relaDungeonId 复用同场景 S_f1001..1017 官方点位（Dmj_Bs* -> S_Bs*）
  if (/^fmj/i.test(mapId) && /^Dmj_/i.test(tId)) {
    const rela = relaDungeonIdOf(mapId);
    if (rela) {
      const relaPts = OFFICIAL_POINTS[rela] ?? [];
      const mappedTid = tId.replace(/^Dmj_/i, 'S_');
      const hit = relaPts.find((o) => String(o.tId) === mappedTid && Number.isFinite(Number(o.x)) && Number.isFinite(Number(o.y)));
      if (hit) return hit;
    }
  }
  return undefined;
}

/**
 * 副本图 boss 落点：按 `FubenConfig.boss` 的顺序逐只取官方点位（含 relaDungeonId / 同组伴随），
 * 取不到的才退回兜底（距入口 >= 8 格）。
 */
export function dungeonBossPoints(mapId: string, bossIds: string[], official: OfficialPoint[] | undefined): DungeonPoint[] {
  const groups = bossGroupsOf(mapId);
  const groupOfTid = new Map<string, string[]>();
  for (const g of groups) {
    for (const id of g) groupOfTid.set(id, g);
  }
  const used = new Set<string>();
  const reserve = (x: number, y: number): { x: number; y: number } => {
    let cx = Math.round(x);
    const cy = Math.round(y);
    while (used.has(`${cx},${cy}`)) cx += 2;
    used.add(`${cx},${cy}`);
    return { x: cx, y: cy };
  };
  return bossIds.map((tId, i) => {
    const hit = findOfficialHit(mapId, tId, official);
    if (hit) {
      const pos = reserve(Number(hit.x), Number(hit.y));
      return { tId, x: pos.x, y: pos.y, respawnSec: 0, src: 'official' as const };
    }
    // 逗号同组多 Boss（如 T_Bs5005005,T_Bs5005004）：若同组搭档有官方点位，贴近搭档落位而非堆在入口
    const grp = groupOfTid.get(tId);
    if (grp && grp.length > 1) {
      for (const peer of grp) {
        if (peer === tId) continue;
        const peerHit = findOfficialHit(mapId, peer, official);
        if (peerHit) {
          const pos = reserve(Number(peerHit.x) + 2, Number(peerHit.y));
          return { tId, x: pos.x, y: pos.y, respawnSec: 0, src: 'official' as const };
        }
      }
    }
    const fb = fallbackBossPoint(mapId, i);
    const pos = reserve(fb.x, fb.y);
    return { tId, x: pos.x, y: pos.y, respawnSec: 0, src: 'fallback' as const };
  });
}

/** 副本怪实体 id。与 `spawnForMap` 的生成规则逐字一致（`M${300000 + 点位序号}`）。 */
export function dungeonMonsterId(tId: string, index: number): string {
  return /^M\d+$/.test(String(tId)) ? String(tId) : `M${300000 + index}`;
}
