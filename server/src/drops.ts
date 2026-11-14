/**
 * 掉落表。官方 `MonsterData.lootId`（`monster_1` 之类）在客户端 519 张配置表里
 * 没有任何一处引用 —— 掉落表在服务端私有，所以这里按怪物分级自拟，写在
 * `server/data/drops.json`，方便按需改数值而不用动代码。
 */
import { readFileSync } from 'node:fs';

interface PoolEntry { tempId: string; count: [number, number]; chance: number }
interface DropTable { money: [number, number]; rolls: number; pool: PoolEntry[] }

const TABLES: { default: DropTable; byMonster: Record<string, DropTable> } = JSON.parse(
  readFileSync(new URL('../data/drops.json', import.meta.url).pathname, 'utf8'),
);

const between = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));

export interface DropResult {
  items: { tempId: string; count: number }[];
  money: number;
}

/** 按怪物 tid 掷一次掉落（同一 tid 多次击杀会得到不同结果） */
export function rollDrops(tId: string): DropResult {
  const t = TABLES.byMonster[tId] ?? TABLES.default;
  const items: DropResult['items'] = [];
  for (let i = 0; i < t.rolls; i++) {
    for (const e of t.pool) {
      if (Math.random() > e.chance) continue;
      items.push({ tempId: e.tempId, count: between(e.count[0], e.count[1]) });
      break; // 每一轮最多掉一件，避免同一次击杀刷出一堆
    }
  }
  return { items, money: between(t.money[0], t.money[1]) };
}
