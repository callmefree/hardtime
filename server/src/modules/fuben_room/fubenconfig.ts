// P5-3 / §22.3：FubenConfig/FubenBossConfig 的懒加载缓存（原 index.ts 顶层，逐字下沉）。
// 初始化时机不变：首次调用时读表；缺表/缺列按空数组返回，与迁移前一致。
import { readFileSync } from 'node:fs';

let fubenCache: Map<string, string[]> | null = null;

/** FubenConfig.txt 的 boss 列（`;` 分隔的 Bs… id） */
export function bossListOf(mapId: string): string[] {
  if (!fubenCache) {
    fubenCache = new Map();
    const lines = readFileSync(new URL('../../../data/config/FubenConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
    const header = lines[0].split('`');
    const iId = header.indexOf('id');
    const iBoss = header.indexOf('boss');
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const c = line.split('`');
      if (!c[iId]) continue;
      fubenCache.set(c[iId], (c[iBoss] ?? '').split(';').filter(Boolean));
    }
  }
  return fubenCache.get(mapId) ?? [];
}

/**
 * 第 207 轮：`FubenBossConfig.txt` 里某张图的真实 boss id（按 mapId 列聚合，保持表内顺序）。
 * 公会龙（fns003/fns004）与终极 Boss（fbp006）在 `FubenConfig.boss` 列全空，只能走这张表刷怪；
 * 客户端 `GuildLongManager` / `GuildUltBossManager` 也按 `FubenBossConfig.mapId` 查 boss，属同一份官方配置。
 */
let fubenBossCache: Map<string, string[]> | null = null;
export function bossListFromBossTable(mapId: string): string[] {
  if (!fubenBossCache) {
    fubenBossCache = new Map();
    const lines = readFileSync(new URL('../../../data/config/FubenBossConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
    const header = lines[0].split('`');
    const iId = header.indexOf('id');
    const iMap = header.indexOf('mapId');
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const c = line.split('`');
      const id = (c[iId] ?? '').trim();
      const mp = (c[iMap] ?? '').trim();
      if (!id || !mp) continue;
      const arr = fubenBossCache.get(mp) ?? [];
      arr.push(id);
      fubenBossCache.set(mp, arr);
    }
  }
  return fubenBossCache.get(mapId) ?? [];
}
