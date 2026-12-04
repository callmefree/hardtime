/** 宝箱：baoXiangData.txt 定义 13 种（grade 0 木/1 铜/2 铁 × quality 1..4），
 * 但 `lootId`（muzhibaoxiang_1 等）是服务端私有掉落表，全库只有它自己的引用，
 * 所以奖励池写在 server/data/boxes.json 里自定义。 */
import { readFileSync } from 'node:fs';

export interface BoxDef {
  name: string;
  quality: number;
  rolls: number;
  pool: [string, number][];
}

let cache: Record<string, BoxDef> | null = null;

export function loadBoxes(): Record<string, BoxDef> {
  if (!cache) {
    cache = JSON.parse(readFileSync(new URL('../../../data/boxes.json', import.meta.url).pathname, 'utf8')) as Record<string, BoxDef>;
    delete (cache as Record<string, unknown>)._comment;
  }
  return cache!;
}

export function getBox(id: string): BoxDef | null {
  return loadBoxes()[id] ?? null;
}

/** 抽奖：从池里随机取 rolls 个（可重复），返回 [{tempId, count}] 按 tempId 合并。 */
export function rollBox(def: BoxDef, rnd: () => number = Math.random): { tempId: string; count: number }[] {
  const acc = new Map<string, number>();
  for (let i = 0; i < def.rolls; i++) {
    const pick = def.pool[Math.floor(rnd() * def.pool.length)];
    acc.set(pick[0], (acc.get(pick[0]) ?? 0) + pick[1]);
  }
  return [...acc].map(([tempId, count]) => ({ tempId, count }));
}
