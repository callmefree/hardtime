// 随机属性装备池（EquipRandomData.txt）解析。第 214 轮：魔盒族（1291/1292/1303/1304）第一期的地基之一。
//
// 这张表只给「属性名 + 权重」（mainAttrName_0..3 / specificName+specificRate / appAttrName+appAttrRate），
// 不含任何数值；数值口径见 docs/magicbox-implementation-proposal.md 第一期的「数值来源」一节，
// 由调用方决定取精造池（JingzaoData）还是同族等级阶梯的固定行，本模块不猜数值。
import { readFileSync } from 'node:fs';
import { fgHash32 } from './forge.ts';

const SEP = String.fromCharCode(96);
const file = new URL('../data/config/EquipRandomData.txt', import.meta.url).pathname;

export interface EquipRandomDef {
  tempId: string;
  /** mainAttrName_0..3（按列序，空列跳过） */
  mainNames: string[];
  /** specificName 与 specificRates 一一对应（例：naiLiVal;liLiangVal ↔ 0.6;0.4） */
  specificNames: string[];
  specificRates: number[];
  /** appAttrName 与 appRates 一一对应 */
  appNames: string[];
  appRates: number[];
}

const table = new Map<string, EquipRandomDef>();
let loaded = false;

function splitList(raw: string): string[] {
  return (raw || '').split(/[;,]/).map((x) => x.trim()).filter((x) => x.length > 0);
}

function splitRates(raw: string): number[] {
  return splitList(raw).map((x) => Number(x)).filter((x) => Number.isFinite(x));
}

function load(): void {
  if (loaded) return;
  loaded = true;
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  if (lines.length < 3) return;
  const header = lines[0].replace(/\r$/, '').split(SEP);
  const idx = new Map<string, number>();
  header.forEach((h, i) => idx.set(h, i));
  for (let i = 2; i < lines.length; i++) {
    const cols = lines[i].replace(/\r$/, '').split(SEP);
    const tempId = cols[idx.get('tempId') ?? -1];
    if (!tempId) continue;
    const mainNames: string[] = [];
    for (let n = 0; n < 4; n++) {
      const v = (cols[idx.get('mainAttrName_' + n) ?? -1] ?? '').trim();
      if (v) mainNames.push(v);
    }
    table.set(tempId, {
      tempId,
      mainNames,
      specificNames: splitList(cols[idx.get('specificName') ?? -1] ?? ''),
      specificRates: splitRates(cols[idx.get('specificRate') ?? -1] ?? ''),
      appNames: splitList(cols[idx.get('appAttrName') ?? -1] ?? ''),
      appRates: splitRates(cols[idx.get('appAttrRate') ?? -1] ?? ''),
    });
  }
}

export function equipRandomOf(tempId: string): EquipRandomDef | null {
  load();
  return table.get(tempId) ?? null;
}

export function allEquipRandom(): EquipRandomDef[] {
  load();
  return [...table.values()];
}

/** 按权重确定性抽取：同一个 seed 永远得到同一项（seed 一般取 uuid 的散列）。 */
export function pickByRate(names: string[], rates: number[], seed: number): string | null {
  if (!names.length) return null;
  if (names.length === 1 || rates.length !== names.length) return names[seed % names.length];
  const total = rates.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (!(total > 0)) return names[seed % names.length];
  // 把 seed 归一化到 [0,total) 的定点数，避免浮点抖动
  const roll = (seed % 1000003) / 1000003 * total;
  let acc = 0;
  for (let i = 0; i < names.length; i++) {
    const w = Number.isFinite(rates[i]) && rates[i] > 0 ? rates[i] : 0;
    acc += w;
    if (roll < acc) return names[i];
  }
  return names[names.length - 1];
}

/** 一件随机属性装备要抽哪些属性（只给名字，数值由调用方按口径补）。 */
export function pickRandomNames(def: EquipRandomDef, uuid: string): { main: string[]; specific: string | null; app: string | null } {
  const h = fgHash32(uuid + '|' + def.tempId);
  const main: string[] = [];
  for (let i = 0; i < def.mainNames.length; i++) {
    const n = def.mainNames[i];
    if (n && !main.includes(n)) main.push(n);
  }
  const specific = pickByRate(def.specificNames, def.specificRates, h);
  const app = pickByRate(def.appNames, def.appRates, (h >>> 7) ^ 0x9e3779b9);
  return { main, specific, app };
}
