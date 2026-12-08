// r385 Batch 20L：副本小怪点位（MonsterData 的 Fb/S_Fb/Dmj_Fb/T_Fb 官方怪组 → 服务端点位）。
//
// 证据边界（务必保留）：
//   · 官方客户端配置里**只有副本怪的种类**，没有刷怪点/数量：
//     MonsterData.txt 的 `Fb<resId><seq>`（普通副本）/`S_Fb`（英雄）/`Dmj_Fb`（秘境）/`T_Fb`（团本）
//     就是该副本的小怪全表（例：f1001 resId=2001 → Fb2001005..011 共 7 种）。
//   · MonsterPointData / TuijianGuajiMonster / TuiJianGuaJiData 对 f 图只登记 Boss 点（TuiJianGuaJiData），
//     MapConfig 只有 inPoints；docs/p2-spawns.md:6 已记「TaskData.monsterPoint 指向的表不存在 ⇒ 刷怪点由服务端定义」。
//   · 因此**怪种来自官方表，点位与密度是本地设计值·非官方还原**；只在秘境（fmj*）用官方
//     FubenConfig.monsterCount（25~65）作为总只数，其余副本每类 1 只（数量 = 官方该类怪条目数）。
import { readFileSync } from 'node:fs';
import { getMap } from './maps.ts';
import { loadMonsters } from './monsters.ts';

const SEP = String.fromCharCode(96);

/** 地图 id → MonsterData 里该副本小怪 id 的前缀（与官方同族：普通/英雄/秘境/团本/深渊团本）。 */
export function dungeonMobPrefix(mapId: string): string {
  const id = String(mapId ?? '');
  if (/^S_f/i.test(id)) return 'S_Fb';
  if (/^Dmj_/i.test(id) || /^fmj/i.test(id)) return 'Dmj_Fb';
  if (/^T_syf/i.test(id)) return 'T_SyFb';
  if (/^T_f/i.test(id)) return 'T_Fb';
  if (/^f\d/i.test(id)) return 'Fb';
  return '';
}

/** FubenConfig 单图配置（只取本模块要用的两列；缺表/缺行返回 null）。 */
let fubenRows: Map<string, { monsterCount: number }> | null = null;
function fubenRow(mapId: string): { monsterCount: number } | null {
  if (!fubenRows) {
    fubenRows = new Map();
    try {
      const raw = readFileSync(new URL('../../data/config/FubenConfig.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const lines = raw.split('\n');
      const head = (lines[0] ?? '').split(SEP);
      const iId = head.indexOf('id');
      const iCnt = head.indexOf('monsterCount');
      for (let i = 2; i < lines.length; i++) {
        const c = lines[i].split(SEP);
        const id = String(c[iId] ?? '').trim();
        if (!id) continue;
        fubenRows.set(id, { monsterCount: iCnt >= 0 ? (Number(c[iCnt]) || 0) : 0 });
      }
    } catch { /* 缺表时空表 */ }
  }
  return fubenRows.get(String(mapId)) ?? null;
}

export interface DungeonMobEntry { tId: string; name: string }

/** 官方怪组：`<prefix><MapConfig.resId>` 开头的 MonsterData 行（表内顺序，去重保持稳定）。 */
export function dungeonMobRoster(mapId: string): DungeonMobEntry[] {
  const prefix = dungeonMobPrefix(mapId);
  const resId = Number(getMap(String(mapId))?.resId ?? 0);
  if (!prefix || !resId) return [];
  const re = new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + resId + '\\d+$');
  const out: DungeonMobEntry[] = [];
  for (const m of loadMonsters().values()) {
    if (!re.test(m.id)) continue;
    out.push({ tId: m.id, name: m.name });
  }
  return out;
}

/** 该副本应刷的小怪只数：秘境/团本吃官方 monsterCount（有值才算），其余 = 官方怪组条目数（每类 1 只）。 */
export function dungeonMobCount(mapId: string, rosterSize: number): number {
  const row = fubenRow(String(mapId));
  const official = Number(row?.monsterCount ?? 0) || 0;
  if (official > 0 && rosterSize > 0) return official;
  return rosterSize;
}

export interface DungeonMobPoint { tId: string; x: number; y: number; respawnSec: number }

/**
 * 在 Boss 官方点位周围铺小怪（Boss 点是 TuiJianGuaJiData 的官方坐标，必然是可达落点）。
 * 规则（本地设计值）：第 i 只挂到第 i%anchors.length 个 Boss，半径 3~5 格、角度按黄金角散开；
 * 与入口 < 3 格的落点右移 2 格避让（与 SPAWN_CLEARANCE 同量级）。
 */
export function dungeonMobPoints(
  mapId: string,
  anchors: ReadonlyArray<{ x: number; y: number }>,
  entrance: { x: number; y: number },
): DungeonMobPoint[] {
  const roster = dungeonMobRoster(mapId);
  if (!roster.length) return [];
  const count = dungeonMobCount(mapId, roster.length);
  const pts = anchors.filter((a) => Number.isFinite(Number(a.x)) && Number.isFinite(Number(a.y)));
  if (!pts.length) return [];
  const used = new Set<string>();
  const ex = Number(entrance.x) || 0;
  const ey = Number(entrance.y) || 0;
  const out: DungeonMobPoint[] = [];
  for (let i = 0; i < count; i++) {
    const a = pts[i % pts.length];
    const ring = Math.floor(i / pts.length);
    const ang = ((i * 137.508) % 360) * Math.PI / 180;
    const rad = 3 + (ring % 3);
    let x = Math.round(Number(a.x) + Math.cos(ang) * rad);
    const y = Math.round(Number(a.y) + Math.sin(ang) * rad);
    let guard = 0;
    while (guard++ < 12 && (used.has(x + ',' + y) || Math.hypot(x - ex, y - ey) < 3)) x += 2;
    used.add(x + ',' + y);
    out.push({ tId: roster[i % roster.length].tId, x, y, respawnSec: 0 });
  }
  return out;
}