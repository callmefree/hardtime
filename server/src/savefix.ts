// server/src/savefix.ts — 第 225 轮：world.json 存档一致性自愈（auditWorld 只读审计 + repairWorld 幂等修复）。
// 依据 docs/save-audit.md：可确定性修（补缺失 slot / 解 (bag,slot) 冲突 / 删悬空挂牌指针 / 删 legacy auctions 键），
// 绝不自动改：删物品（含 810 件 I0030118）、lv/exp、任务进度、money/gold、guild.members/applies。
// 启用：SAVEFIX=1 才写盘（默认只打审计日志）；写盘前先 copyFileSync 备份（store.ts 的 save 无备份）。
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PlayerRecord } from './store.ts';

export type SaveIssueKind = 'missing-slot' | 'dup-slot' | 'dangling-auction' | 'legacy-auctions';

export interface SaveIssue {
  kind: SaveIssueKind;
  playerId: string;
  detail: string;
}

export interface SavefixRefs {
  /** world.auction 现存挂牌 id 集合 */
  auctionIds: Set<string>;
  /** 顶层 legacy auctions 键的条数（存在即建议删除该键） */
  legacyAuctions: number;
}

/** 各背包维度的宽松格子容量（client-hot/ItemManager.ts getCountByIndexX 的 bagMax/pBag/storageMax 口径；
 *  save-audit 实测存档 slot 已到 3201，这里只用于让新分配的 slot 优先落在常规容量内，
 *  容量耗尽时退化为顺序续排（绝不因容量不足而失败或删物品）。 */
export const BAG_SLOT_CAP: Record<number, number> = { 0: 400, 1: 200, 2: 20, 3: 20, 4: 4000, 5: 100, 6: 200, 7: 100 };

export function savefixEnabled(): boolean {
  return process.env.SAVEFIX === '1';
}

function itemsOf(p: PlayerRecord): PlayerRecord['items'] {
  return Array.isArray(p.items) ? p.items : [];
}

function bagSlotKey(bag: number, slot: number): string {
  return bag + ':' + slot;
}

/** 只读审计：缺 slot / (bag,slot) 冲突 / 悬空挂牌 / legacy auctions 键。 */
export function auditWorld(players: PlayerRecord[], refs: SavefixRefs): SaveIssue[] {
  const issues: SaveIssue[] = [];
  for (const p of players) {
    const items = itemsOf(p);
    for (const it of items) {
      if (typeof it.slot !== 'number') issues.push({ kind: 'missing-slot', playerId: p.id, detail: it.uuid + ' ' + it.tempId + ' bag=' + (it.bag ?? 0) });
    }
    const seen = new Map<string, number>();
    for (const it of items) {
      if (typeof it.slot !== 'number') continue;
      const key = bagSlotKey(it.bag ?? 0, it.slot);
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    for (const [key, n] of seen) if (n > 1) issues.push({ kind: 'dup-slot', playerId: p.id, detail: key + ' x' + n });
    for (const id of p.auctions ?? []) {
      if (!refs.auctionIds.has(id)) issues.push({ kind: 'dangling-auction', playerId: p.id, detail: String(id) });
    }
  }
  if (refs.legacyAuctions > 0) issues.push({ kind: 'legacy-auctions', playerId: '-', detail: 'top-level auctions entries=' + refs.legacyAuctions });
  return issues;
}

/** 幂等修复：只动 slot 与指针；物品本体（uuid/tempId/count）与任务/经济/公会字段一律不碰。 */
export function repairWorld(
  players: PlayerRecord[],
  refs: SavefixRefs,
  legacyDrop?: { dropLegacyAuctions(): void },
): { applied: number; kinds: Record<string, number> } {
  const kinds: Record<string, number> = {};
  let applied = 0;
  const bump = (k: string) => { kinds[k] = (kinds[k] ?? 0) + 1; applied += 1; };
  for (const p of players) {
    const items = itemsOf(p);
    const used = new Set<string>();
    for (const it of items) {
      if (typeof it.slot === 'number') used.add(bagSlotKey(it.bag ?? 0, it.slot));
    }
    const nextFree = (bag: number): number => {
      const cap = BAG_SLOT_CAP[bag] ?? 400;
      let s = 0;
      while (s < cap && used.has(bagSlotKey(bag, s))) s++;
      if (s >= cap) { s = cap; while (used.has(bagSlotKey(bag, s))) s++; }
      used.add(bagSlotKey(bag, s));
      return s;
    };
    for (const it of items) {
      if (typeof it.slot !== 'number') { it.slot = nextFree(it.bag ?? 0); bump('missing-slot'); }
    }
    // 冲突：同 (bag,slot) 保留首件原位，其余搬空位（只动 slot）
    const seen = new Set<string>();
    for (const it of items) {
      const key = bagSlotKey(it.bag ?? 0, it.slot as number);
      if (seen.has(key)) { it.slot = nextFree(it.bag ?? 0); bump('dup-slot'); }
      else seen.add(key);
    }
    if (Array.isArray(p.auctions) && p.auctions.length) {
      const keep = p.auctions.filter((id) => refs.auctionIds.has(id));
      if (keep.length !== p.auctions.length) { p.auctions = keep; bump('dangling-auction'); }
    }
  }
  if (refs.legacyAuctions > 0 && legacyDrop?.dropLegacyAuctions) { legacyDrop.dropLegacyAuctions(); bump('legacy-auctions'); }
  return { applied, kinds };
}

export interface SavefixWorldLike {
  allPlayers(): PlayerRecord[];
  auction(): unknown[];
  save(): void;
  /** 删内存里的顶层 legacy auctions 键（store.ts World 已实现）；缺失则该项只审计不修。 */
  dropLegacyAuctionKey?(): number;
}

/** 启动接入（index.ts 在 GUILD SANITIZE 之后调用）：默认只审计；SAVEFIX=1 才备份+修复+落盘。 */
export function savefixStartup(world: SavefixWorldLike, worldFile: string): void {
  const auctionIds = new Set<string>();
  for (const a of world.auction()) {
    const id = (a as { id?: unknown })?.id;
    if (typeof id === 'string') auctionIds.add(id);
  }
  const legacyCount = worldLegacyAuctionCount(worldFile);
  const issues = auditWorld(world.allPlayers(), { auctionIds, legacyAuctions: legacyCount });
  const by: Record<string, number> = {};
  for (const i of issues) by[i.kind] = (by[i.kind] ?? 0) + 1;
  console.log('SAVEFIX audit issues=' + issues.length + ' kinds=' + JSON.stringify(by));
  if (!savefixEnabled() || issues.length === 0) return;
  const canDropLegacy = legacyCount > 0 && typeof world.dropLegacyAuctionKey === 'function';
  try { copyFileSync(worldFile, worldFile + '.bak-' + Date.now()); } catch { /* 备份失败不阻塞：save 本身是原子写 */ }
  const r = repairWorld(world.allPlayers(), { auctionIds, legacyAuctions: canDropLegacy ? legacyCount : 0 }, canDropLegacy ? {
    dropLegacyAuctions: () => { world.dropLegacyAuctionKey!(); },
  } : undefined);
  if (r.applied > 0) { world.save(); console.log('SAVEFIX applied=' + r.applied + ' kinds=' + JSON.stringify(r.kinds)); }
}

/** 顶层 legacy auctions 键条数：只读原始文件（World.data 是私有字段，不碰）。 */
function worldLegacyAuctionCount(worldFile: string): number {
  try {
    const raw = JSON.parse(readFileSync(worldFile, 'utf8')) as { auctions?: unknown[] };
    return Array.isArray(raw.auctions) ? raw.auctions.length : 0;
  } catch { return 0; }
}

/** 供探针复用：仓库根下已知物品表 id 集合（未知 id 只记录不删，R5）。 */
export function knownItemIds(): Set<string> {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
  const ids = new Set<string>();
  for (const f of ['server/data/config/ItemData.txt', 'server/data/config/EquipsData.txt', 'server/data/config/MountSystemData.txt']) {
    try {
      const lines = readFileSync(join(root, f), 'utf8').split('\n').filter((l) => l.trim());
      for (const line of lines.slice(2)) ids.add(line.split('`')[0]);
    } catch { /* 表缺失按空集处理 */ }
  }
  return ids;
}
