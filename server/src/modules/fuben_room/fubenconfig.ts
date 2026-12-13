// P5-3 / §22.3：FubenConfig/FubenBossConfig 的懒加载缓存（原 index.ts 顶层，逐字下沉）。
// 初始化时机不变：首次调用时读表；缺表/缺列按空数组返回，与迁移前一致。
import { readFileSync } from 'node:fs';

let fubenCache: Map<string, string[]> | null = null;
let fubenGroupCache: Map<string, string[][]> | null = null;
let fubenRelaCache: Map<string, string> | null = null;

function ensureFubenCache(): void {
  if (fubenCache) return;
  fubenCache = new Map();
  fubenGroupCache = new Map();
  fubenRelaCache = new Map();
  const lines = readFileSync(new URL('../../../data/config/FubenConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
  const header = lines[0].split('`');
  const iId = header.indexOf('id');
  const iBoss = header.indexOf('boss');
  const iRela = header.indexOf('relaDungeonId');
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const c = line.split('`');
    if (!c[iId]) continue;
    const groups = (c[iBoss] ?? '').split(';').filter(Boolean).map((g) => g.split(',').map((s) => s.trim()).filter(Boolean)).filter((g) => g.length > 0);
    fubenGroupCache.set(c[iId], groups);
    fubenCache.set(c[iId], groups.flat());
    if (iRela >= 0 && c[iRela]?.trim()) fubenRelaCache.set(c[iId], c[iRela].trim());
  }
}

/** FubenConfig.txt 的 boss 列（`;` 分段、`,` 同组并列） */
export function bossListOf(mapId: string): string[] {
  ensureFubenCache();
  return fubenCache!.get(mapId) ?? [];
}

/** FubenConfig.txt 的 boss 分组（`;` 分段后保留 `,` 同组关系） */
export function bossGroupsOf(mapId: string): string[][] {
  ensureFubenCache();
  return fubenGroupCache!.get(mapId) ?? [];
}

/** FubenConfig.txt 的 relaDungeonId（例如 fmj1001 → S_f1001） */
export function relaDungeonIdOf(mapId: string): string {
  ensureFubenCache();
  return fubenRelaCache!.get(mapId) ?? '';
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

/**
 * batch33：FubenBossConfig.drops 的官方掉落池（解析缓存，缺行返回空数组）。
 */
let fubenBossDropsCache: Map<string, string[]> | null = null;
export function bossDropsOf(bossId: string): string[] {
  const id = String(bossId ?? '').trim();
  if (!id) return [];
  if (!fubenBossDropsCache) {
    fubenBossDropsCache = new Map();
    try {
      const text = readFileSync(new URL('../../../data/config/FubenBossConfig.txt', import.meta.url).pathname, 'utf8');
      const lines = text.split(String.fromCharCode(10));
      const header = lines[0].split(String.fromCharCode(96));
      const iId = header.indexOf('id');
      const iDrops = header.indexOf('drops');
      for (let i = 2; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        const c = line.split(String.fromCharCode(96));
        const bid = (c[iId] ?? '').trim();
        if (!bid || fubenBossDropsCache.has(bid)) continue;
        fubenBossDropsCache.set(bid, String(c[iDrops] ?? '').split(';').map((s) => s.trim()).filter(Boolean));
      }
    } catch { /* 缺表：空池 */ }
  }
  return fubenBossDropsCache.get(id) ?? [];
}
