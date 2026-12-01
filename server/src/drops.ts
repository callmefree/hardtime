/**
 * 掉落表。官方 `MonsterData.lootId`（`monster_1` 之类）在客户端 519 张配置表里
 * 没有任何一处引用 —— 掉落表在服务端私有，所以这里按怪物分级自拟，写在
 * `server/data/drops.json`，方便按需改数值而不用动代码。
 *
 * ⚠ 该文件**不由手改维护**：它由 `tools/fit-config.py` 从 tracked 基线
 * `tools/config-fit-baseline.json` + `server/data/config/*.txt` 生成（`server/data/` 整体在
 * `.gitignore` 里）。改值请改基线再重跑工具，`python3 tools/fit-config.py --verify` 会把
 * 「磁盘 ≠ 可复现结果」判红（acceptance 的 `configfit` 项）。
 *
 * r316 Stage 1：`money` 已收敛为官服口径恒 1/杀（四样本实测 1.009~1.0139，与怪物等级无关），
 * 所以这里的 `money` 区间不再是「分级值」；`pool` 的 chance/count 仍是自拟（掉落概率私有）。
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
