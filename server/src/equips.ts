// 装备表（EquipsData.txt）解析。装备走的是和道具不同的表，
// 下发时仍是 ItemInfo，只是多带 mainAttr（属性对）与 itemLv/zhanli。
import { readFileSync } from 'node:fs';

export interface EquipDef {
  tempId: string;
  name: string;
  iconId: string;
  equipMainType: number;
  mainType: number;
  /** 装备页（背包维度）：2=bodyEquip1，3=bodyEquip2 */
  pType: number;
  /** 该装备能放的格子序号（`place` 列是 ints，逗号分隔） */
  place: number[];
  needLv: number;
  itemLv: number;
  quality: number;
  zhanli: number;
  mainAttr: { strValue: string; intValue: string }[];
}

const file = new URL('../data/config/EquipsData.txt', import.meta.url).pathname;
const table = new Map<string, EquipDef>();
let loaded = false;

function keyOf(rows: string[][], header: string[]): Map<string, number> {
  const m = new Map<string, number>();
  header.forEach((h, i) => m.set(h, i));
  return m;
}

function load(): void {
  if (loaded) return;
  loaded = true;
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  if (lines.length < 3) return;
  const header = lines[0].split('`');
  const idx = keyOf([], header);
  for (let i = 2; i < lines.length; i++) {
    const cols = lines[i].split('`');
    const tempId = cols[idx.get('tempId')!];
    if (!tempId) continue;
    const attrs: { strValue: string; intValue: string }[] = [];
    for (let n = 0; n <= 2; n++) {
      const k = cols[idx.get(`mainAttr_${n}`) ?? -1];
      const v = cols[idx.get(`mainAttr_${n}Pars`) ?? -1];
      if (k && v) attrs.push({ strValue: k, intValue: v });
    }
    table.set(tempId, {
      tempId,
      name: cols[idx.get('name')!] ?? '',
      iconId: cols[idx.get('iconId')!] ?? '',
      equipMainType: Number(cols[idx.get('equipMainType')!] ?? 0),
      mainType: Number(cols[idx.get('mainType')!] ?? 0),
      pType: Number(cols[idx.get('pType')!] ?? 0),
      place: (cols[idx.get('place')!] ?? '')
        .split(',')
        .map((x) => Number(x))
        .filter((x) => Number.isFinite(x)),
      needLv: Number(cols[idx.get('needLv')!] ?? 0),
      itemLv: Number(cols[idx.get('itemLv')!] ?? 1) || 1,
      quality: Number(cols[idx.get('quality')!] ?? 1),
      zhanli: Number(cols[idx.get('zhanli')!] ?? 0),
      mainAttr: attrs,
    });
  }
}

export function getEquip(tempId: string): EquipDef | null {
  load();
  return table.get(tempId) ?? null;
}

export function isEquipId(tempId: string): boolean {
  return tempId.startsWith('E') || tempId.startsWith('F');
}
