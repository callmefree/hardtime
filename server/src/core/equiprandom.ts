// 随机属性装备池（EquipRandomData.txt）解析。第 214 轮：魔盒族（1291/1292/1303/1304）第一期的地基之一。
//
// 这张表只给「属性名 + 权重」（mainAttrName_0..3 / specificName+specificRate / appAttrName+appAttrRate），
// 不含任何数值；数值口径见 docs/magicbox-implementation-proposal.md 第一期的「数值来源」一节，
// 由调用方决定取精造池（JingzaoData）还是同族等级阶梯的固定行，本模块不猜数值。
import { readFileSync } from 'node:fs';
import { fgHash32 } from '../modules/blacksmith/forge.ts';
import { getEquip } from '../modules/shared/equip/equips.ts';

const SEP = String.fromCharCode(96);
const file = new URL('../../data/config/EquipRandomData.txt', import.meta.url).pathname;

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

/* ───────── r316 Stage 2：野外掉落装备实例掷属性 ─────────
 * 官服四样本（20261124-s1，lv9 怪 Mb1003001，23 件拾取帧 S2C_10）实测：
 *   itemLv = 8~9（≈ 怪等级，不是 EquipsData 模板的 1）；
 *   mainAttr 1 条：defenseVal=41（≈4.55×lv）、武器 minAttackVal=60/maxAttackVal=90（≈6.67/10×lv）；
 *   specificAttr 2 条：naiLiVal 11~21 / zhiLiVal 8~15（按 EquipRandomData 权重取名字，值随 lv 缩放）；
 *   appAttr 2 条：zhaoJiaVal/quanNengVal/renXingVal/shanDuoVal 8~19（lv 缩放）；
 *   zhanli = 29~51（按属性总值折算，见下方公式）。
 * 数值为官服样本量级拟合，非精确公式（sample n=23），记文档边界；属性名/权重由 EquipRandomData 真实驱动。
 */
export interface RolledEquipInstance {
  itemLv: number;
  random: {
    mainAttr: Array<{ strValue: string; strValue2: string }>;
    specificAttr: Array<{ strValue: string; strValue2: string }>;
    appAttr: Array<{ strValue: string; strValue2: string }>;
    zhanli: number;
  };
}

/** 掷一件随机属性装备实例。只对 random=1 的装备生效（固定属性装备返回 null，保持配置表行为）；
 *  seed 缺省用时间+随机数保证每次掉落不同，传入 seed 可确定性复现（探针用）。
 *
 * 官服 20261124-s1 拾取实测（六槽位 @lv9）：specific 总值 / app 总值都随槽位走（披风 20/19、
 * 胸 34/35、腕 20/20、手 24/25、靴 25/26、杖 32/32），且 specific 两名恒按 EquipRandomData
 * 权重 0.6/0.4 分值（naiLi:zhiLi = 12:8 官服披风精确值）。main 恒定无抖动（41@9 / 60,90@9）。
 */
const SLOT_SPEC_TOTAL: Record<string, number> = {
  胸部: 3.78, 背部: 2.22, 腕部: 2.22, 手部: 2.67, 脚部: 2.78, 腰部: 2.6, 腿部: 3.0, 头部: 3.0, 肩部: 3.0,
  双手: 3.56, 主手: 3.56, 副手: 2.2,
};
export function rollEquipInstance(tempId: string, monLv: number, seed?: string): RolledEquipInstance | null {
  const equipDef = getEquip(tempId);
  if (!equipDef || equipDef.random !== 1) return null;
  const def = equipRandomOf(tempId);
  if (!def) return null;
  const lv = Math.max(1, Math.min(300, Math.trunc(Number(monLv) || equipDef.itemLv || 1)));
  const h = fgHash32(seed ?? `${tempId}#${Date.now()}#${Math.random()}`);
  // 实例 itemLv 与官服一致 = 怪物等级（官服 22/23 件在怪等级，1 件低 1 级 ⇒ 1/32 概率 -1）。
  const itemLv = Math.max(1, lv - ((h >>> 3) % 32 === 0 ? 1 : 0));
  // main：官服恒定无抖动（防具 41@9、武器 60/90@9），随 itemLv 线性缩放。
  const mainAttr = def.mainNames.map((n) => {
    let base = 4.55; // 防具 defenseVal ≈ 41/9
    if (n === 'minAttackVal') base = 6.67;
    if (n === 'maxAttackVal') base = 10;
    return { strValue: n, strValue2: String(Math.max(1, Math.round(base * lv))) };
  });
  // specific：槽位总值 × EquipRandomData 权重分给两名（官服披风 12/8、胸 21/13 = 0.6/0.4 ✓），±6% 抖动。
  const specTotal = (SLOT_SPEC_TOTAL[equipDef.equipType1] ?? 2.8) * lv;
  const rates = def.specificRates.length === def.specificNames.length ? def.specificRates : def.specificNames.map(() => 1);
  const rateSum = rates.reduce((a, b) => a + b, 0) || 1;
  const specificAttr = def.specificNames.slice(0, 2).map((n, i) => ({
    strValue: n,
    strValue2: String(Math.max(1, Math.round(specTotal * (rates[i] / rateSum) * (1 + (((h >>> (9 + i * 5)) & 0xff) / 0xff) * 0.12 - 0.06)))),
  }));
  // app：总值 ≈ specific 总值（官服六槽位比值 0.95~1.04），两名从 EquipRandomData 池内取、均分 ±12% 抖动。
  const appNames = pairFrom(def.appNames, def.appRates, h >>> 13);
  const appAttr = appNames.map((n, i) => ({
    strValue: n,
    strValue2: String(Math.max(1, Math.round((specTotal / 2) * (1 + (((h >>> (21 + i * 5)) & 0xff) / 0xff) * 0.24 - 0.12)))),
  }));
  // zhanli：官服六槽位最小二乘 zhanli ≈ main×0.01 + spec×1.146 + app×0.252 + lv×0.201，
  //   代入官服属性值六件全部命中 ±0.5（披风 30 / 腕 30 / 靴 37 / 手 36 / 胸 50 / 杖 48）。
  const sumOf = (arr: Array<{ strValue2: string }>) => arr.reduce((n, x) => n + Number(x.strValue2 || 0), 0);
  const zhanli = Math.max(1, Math.round(sumOf(mainAttr) * 0.01 + sumOf(specificAttr) * 1.146 + sumOf(appAttr) * 0.252 + lv * 0.201));
  return { itemLv, random: { mainAttr, specificAttr, appAttr, zhanli } };
}

/** 池内取 2 个不同名（权重抽 1 + 哈希取余 1）；空池/单名池给 [first] / []。 */
function pairFrom(namesList: string[], rates: number[], h0: number): string[] {
  const first = pickByRate(namesList, rates, h0);
  if (!first) return [];
  const rest = namesList.filter((n) => n !== first);
  const second = rest.length ? rest[(h0 >>> 11) % rest.length] : null;
  return second ? [first, second] : [first];
}
