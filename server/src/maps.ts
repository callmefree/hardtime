/**
 * MapConfig.txt 解析：地图 id → 名称/资源 id/等级/出生点。
 * 客户端用同一份表做 `getData(MapConfig, mapId)`，缺行会直接崩在 `o.resId`。
 */
import { readFileSync } from 'node:fs';

export interface MapDef {
  id: string;
  name: string;
  resId: number;
  lv: number;
  /** inPoints 的第一组坐标（逻辑格） */
  x: number;
  y: number;
  special: number;
}

let cache: Map<string, MapDef> | null = null;

export function loadMaps(): Map<string, MapDef> {
  if (cache) return cache;
  const lines = readFileSync(new URL('../data/config/MapConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
  const header = lines[0].split('`');
  const col = (n: string) => header.indexOf(n);
  const map = new Map<string, MapDef>();
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const c = line.split('`');
    const id = c[col('id')];
    if (!id) continue;
    const pts = (c[col('inPoints')] ?? '').split(';')[0].split(',');
    map.set(id, {
      id,
      name: c[col('name')] ?? '',
      resId: Number(c[col('resId')]) || 0,
      lv: Number(c[col('lv')]) || 1,
      x: Number(pts[0]) || 0,
      y: Number(pts[1]) || 0,
      special: Number(c[col('special')]) || 0,
    });
  }
  cache = map;
  return map;
}

export function getMap(id: string): MapDef | undefined {
  return loadMaps().get(id);
}

/** 副本 id 形如 f1001；主城/野外 m1001；跨服/活动另有前缀 */
export function isDungeonMap(id: string): boolean {
  return /^f\d+/.test(id);
}
