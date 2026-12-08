import { readFileSync } from 'node:fs';
import type { EquipDef } from '../shared/equip/equips.ts';

/** 装备洗练配置 EquipsRefineData.txt */
export interface RefineRow {
  lv: number;
  bindMoney: number;
  stone: number;
  addAttr: number[];
  bindMoney1: number;
  addAttr1: number[];
}

let refineRowsCache: RefineRow[] | null = null;

export function refineRows(): RefineRow[] {
  if (refineRowsCache) return refineRowsCache;
  const raw = readFileSync(new URL('../../../data/config/EquipsRefineData.txt', import.meta.url).pathname, 'utf8');
  const lines = raw.split('\n').filter((l) => l.trim());
  refineRowsCache = lines.slice(2).map((l) => {
    const c = l.replace(/\r/g, '').split('`');
    return {
      lv: Number(c[0]) || 0,
      bindMoney: Number(c[1]) || 0,
      stone: Number(c[2]) || 0,
      addAttr: String(c[3] ?? '').split(';').filter(Boolean).map((x) => Number(x) || 0),
      bindMoney1: Number(c[4]) || 0,
      addAttr1: String(c[5] ?? '').split(';').filter(Boolean).map((x) => Number(x) || 0),
    };
  });
  return refineRowsCache;
}

export function refineRow(lv: number): RefineRow | undefined {
  return refineRows().find((r) => r.lv === lv);
}

/** 装备洗练材料映射 EquipsRefineCostData.txt */
export interface RefineCostItemRow {
  attrName: string;
  itemId: string;
  itemId1: string;
}

let refineCostCache: Map<string, RefineCostItemRow> | null = null;

export function refineCostItemMap(): Map<string, RefineCostItemRow> {
  if (refineCostCache) return refineCostCache;
  const raw = readFileSync(new URL('../../../data/config/EquipsRefineCostData.txt', import.meta.url).pathname, 'utf8');
  const lines = raw.split('\n').filter((l) => l.trim());
  const map = new Map<string, RefineCostItemRow>();
  for (const l of lines.slice(2)) {
    const c = l.replace(/\r/g, '').split('`');
    const attrName = String(c[0] ?? '').trim();
    if (!attrName) continue;
    map.set(attrName, {
      attrName,
      itemId: String(c[1] ?? '').trim(),
      itemId1: String(c[2] ?? '').trim(),
    });
  }
  refineCostCache = map;
  return map;
}

export function refineCostItemId(attrName: string, verNum: number): string {
  const row = refineCostItemMap().get(attrName);
  if (!row) return '';
  return verNum > 0 ? (row.itemId1 || row.itemId) : row.itemId;
}

export interface RefineAttrEntry {
  strValue: string;
  strValue2: string;
}

export interface RefinePlan {
  ok: boolean;
  reason?: string;
  nextJieji: number;
  moneyNeed: number;
  mats: Array<{ tempId: string; count: number }>;
  nextAppAttr: RefineAttrEntry[];
}

/**
 * 计算洗练方案（与客户端 EquipUpgradeDlg.onShowRefine / onShowRefineCostItem 同源）：
 * - 行号：refineCfg[refineJieji] ⇒ lv = curJieji + 1；
 * - 绑金：(verNum>0 ? refineCostBindMoney1 : refineCostBindMoney) × (otherPlace==1 ? 2 : 1)；
 * - 材料：对每条 appAttr 查 EquipsRefineCostData[attr.strValue]（verNum>0 ? itemId1 : itemId）× refineCostStone × mult；
 * - 属性加成：appAttr[i].strValue2 += (verNum>0 ? refineAddattr1[i] : refineAddattr[i])。
 */
export function planEquipRefine(
  curJieji: number,
  appAttr: RefineAttrEntry[],
  cfg: Pick<EquipDef, 'verNum' | 'otherPlace' | 'maxRefineJieji'> | undefined | null,
): RefinePlan {
  const rows = refineRows();
  const maxTableLv = rows.length ? rows[rows.length - 1].lv : 0;
  const maxJieji = cfg && cfg.maxRefineJieji > 0 ? Math.min(cfg.maxRefineJieji, maxTableLv) : maxTableLv;
  const nextJieji = curJieji + 1;
  if (curJieji >= maxJieji || nextJieji > maxJieji) {
    return { ok: false, reason: '已达最高洗练阶', nextJieji: curJieji, moneyNeed: 0, mats: [], nextAppAttr: [] };
  }
  const row = refineRow(nextJieji);
  if (!row) {
    return { ok: false, reason: '已达最高洗练阶', nextJieji: curJieji, moneyNeed: 0, mats: [], nextAppAttr: [] };
  }
  const verNum = cfg?.verNum ?? 0;
  const mult = cfg?.otherPlace === 1 ? 2 : 1;
  const moneyNeed = (verNum > 0 ? row.bindMoney1 : row.bindMoney) * mult;
  const stoneEach = row.stone * mult;
  const matMap = new Map<string, number>();
  for (const attr of appAttr) {
    if (stoneEach <= 0) continue;
    const itemId = refineCostItemId(String(attr.strValue ?? ''), verNum);
    if (itemId) matMap.set(itemId, (matMap.get(itemId) ?? 0) + stoneEach);
  }
  const mats = [...matMap.entries()].map(([tempId, count]) => ({ tempId, count }));
  const adds = verNum > 0 ? row.addAttr1 : row.addAttr;
  const nextAppAttr = appAttr.map((a, idx) => ({
    strValue: String(a.strValue ?? ''),
    strValue2: String(Number(a.strValue2 || 0) + Number(adds[idx] ?? 0)),
  }));
  return { ok: true, nextJieji, moneyNeed, mats, nextAppAttr };
}
