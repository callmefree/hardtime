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


/* ── r393 Batch 20R（P0）：装备升级（C2S_63）的**完整**花费口径 ────────────────────────── */

/**
 * 精气石道具 id（客户端 `EquipUpgradeDlg.showUpgradeCost` 原文：
 * `let r = T.getData(S.ConstantData, "spiritItemV1"), o = (itemCfg.verNum == DEFAULT_TYPE || null == itemCfg.verNum) ? "I0030030" : r.value`）。
 * 默认线（verNum=0）用 **I0030030**，另一条版本线用 ConstantData.spiritItemV1（现表值 I0030083）。
 */
let spiritCache: string | null = null;
export function spiritItemIdOf(verNum: number): string {
  if (!verNum) return 'I0030030';
  if (spiritCache) return spiritCache;
  try {
    const raw = readFileSync(new URL('../../../data/config/ConstantData.txt', import.meta.url).pathname, 'utf8');
    const rows = raw.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`'));
    const hit = rows.find((r) => String(r[0]).trim() === 'spiritItemV1');
    spiritCache = hit && hit[1] ? String(hit[1]).trim() : 'I0030030';
  } catch {
    spiritCache = 'I0030030';
  }
  return spiritCache;
}

/**
 * 升级花费行。客户端查行公式是 `upgradeCfg[upgradeJieji + (verNum 默认 ? 0 : 99)]`
 * （EquipUpgradeDlg.showUpgradeCost）—— EquipsUpgradeData 里 1..99 是默认线、100..199 是另一条版本线。
 * 改前服务端一律 `upgradeRow(jieji+1)`，非默认线的装备等于按默认线的价升级（少扣）。
 */
export function upgradeRowFor(verNum: number, jieji: number): UpgradeRow | undefined {
  // 客户端拿的是**数组下标**（getAllData 从 0 开始、第 0 条是 lv=1），所以目标行 lv = 下标 + 1
  return upgradeRow(jieji + 1 + (verNum ? 99 : 0));
}
