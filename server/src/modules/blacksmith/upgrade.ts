import { readFileSync } from 'node:fs';

/** 装备升级配置 EquipsUpgradeData.txt：lv / upgradeCostBindMoney / upgradeCostspirit / upgradeEquipLv / upgradeAttr_typeN */
export interface UpgradeRow {
  lv: number;
  costMoney: number;
  costSpirit: number;
  equipLv: number;
}

let rows: UpgradeRow[] | null = null;

export function upgradeRows(): UpgradeRow[] {
  if (rows) return rows;
  const raw = readFileSync(new URL('../../../data/config/EquipsUpgradeData.txt', import.meta.url).pathname, 'utf8');
  const lines = raw.split('\n').filter((l) => l.trim());
  rows = lines.slice(2).map((l) => {
    const c = l.split('`');
    return {
      lv: Number(c[0]) || 0,
      costMoney: Number(c[1]) || 0,
      costSpirit: Number(c[2]) || 0,
      equipLv: Number(c[3]) || 0,
    };
  });
  return rows;
}

export function upgradeRow(lv: number): UpgradeRow | undefined {
  return upgradeRows().find((r) => r.lv === lv);
}
