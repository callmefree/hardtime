/** 稀有 Boss 面板数据源：MonsterPointData.txt */
import { readFileSync } from 'node:fs';

export interface BossPoint {
  id: string;
  bossId: string;
  mapId: string;
  openLv: number;
  type: number;
}

let cache: BossPoint[] | null = null;

export function loadBossPoints(): BossPoint[] {
  if (cache) return cache;
  const p = new URL('../data/config/MonsterPointData.txt', import.meta.url).pathname;
  const lines = readFileSync(p, 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines[0].split('`');
  const idx = (name: string) => head.indexOf(name);
  const out: BossPoint[] = [];
  for (const line of lines.slice(2)) {
    const cols = line.split('`');
    const id = cols[idx('id')];
    if (!id) continue;
    out.push({
      id,
      bossId: cols[idx('bossId')] ?? '',
      mapId: cols[idx('mapId')] ?? '',
      openLv: Number(cols[idx('openLv')] || 0),
      type: Number(cols[idx('type')] || 0),
    });
  }
  cache = out;
  return out;
}
