// 装备表（EquipsData.txt）解析。装备走的是和道具不同的表，
// 下发时仍是 ItemInfo，只是多带 mainAttr（Str2Msg：strValue=属性键，strValue2=数值）与 itemLv/zhanli。
//
// 第 165 轮：补上铁匠铺需要的列（random / otherPlace / jingZao* / max*Jieji / maxTzUpgrade / appAttr / specificAttr），
// 并把 mainAttr 的条数修正为 4 条（表里有 mainAttr_3，旧实现只读到 mainAttr_2）。
// 注意：Str2Msg 的字段号是 strValue2=1、strValue=2，客户端统一读 .strValue2 当数值，
// 因此这里必须产出 { strValue: 属性键, strValue2: 数值 }，早期写的 intValue 会被 protobuf 静默丢掉。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);

export interface AttrPair {
  strValue: string;
  strValue2: string;
}

export interface EquipDef {
  tempId: string;
  name: string;
  iconId: string;
  equipMainType: number;
  mainType: number;
  /** 装备子类（EquipSubType，>11 表示防具） */
  subType: number;
  /** 装备页（背包维度）：2=bodyEquip1，3=bodyEquip2 */
  pType: number;
  /** 该装备能放的格子序号（place 列是 ints，逗号/分号分隔） */
  place: number[];
  needLv: number;
  itemLv: number;
  /** 1 = 随机属性装备（走 mainAttr 随机池），0 = 固定属性 */
  random: number;
  /** 1 = 特殊位装备（精造/强化花费 ×2） */
  otherPlace: number;
  quality: number;
  zhanli: number;
  /** 装备部位（胸部/背部/腕部/手部/腰部/腿部/脚部/双手…，EquipsData.equipType1 原文）。
   *  r316 Stage 2：装备实例 specific/app 的槽位基准表按此键查（官服六槽位实测）。 */
  equipType1: string;
  /** EquipsData.jingZao / jingZaoCost / jingZaoLucky（列 52-54；真正生效的是 EquipsStageData 的同名列） */
  jingZao: number;
  jingZaoCost: number;
  jingZaoLucky: number;
  maxUpgradeJieji: number;
  maxRefineJieji: number;
  maxTzUpgrade: number;
  /** EquipsData.guildPrice1/guildPrice2（帮派仓库存/取价，Batch27E BG-011；全表两列相等） */
  guildPrice1: number;
  guildPrice2: number;
  /** EquipsData.starUpgradeAttr（升星展示属性名，如 hunLuanVal/zhiXuVal；空串=无升星属性） */
  starUpgradeAttr: string;
  /** EquipsData.verNum：0 = 默认线（升级表 1..99 行、精气石 I0030030）；
   *  非 0 = 另一条版本线（客户端 `EquipUpgradeDlg.showUpgradeCost` 用「阶 + 99」查行、精气石走 ConstantData.spiritItemV1）。 */
  verNum: number;
  mainAttr: AttrPair[];
  specificAttr: AttrPair[];
  appAttr: AttrPair[];
}

const file = new URL('../../../../data/config/EquipsData.txt', import.meta.url).pathname;
const table = new Map<string, EquipDef>();
let loaded = false;

function splitInts(raw: string): number[] {
  return (raw || '')
    .split(/[;,]/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x));
}

function pairsOf(cols: string[], idx: Map<string, number>, prefix: string, count: number): AttrPair[] {
  const out: AttrPair[] = [];
  for (let n = 0; n < count; n++) {
    const k = cols[idx.get(prefix + '_' + n) ?? -1];
    const v = cols[idx.get(prefix + '_' + n + 'Pars') ?? -1];
    if (k && v) out.push({ strValue: k, strValue2: v });
  }
  return out;
}

function load(): void {
  if (loaded) return;
  loaded = true;
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n');
  if (lines.length < 3) return;
  const header = lines[0].split(SEP);
  const idx = new Map<string, number>();
  // r393 Batch 20R：表行以 CRLF 结尾，最后一列的表头是 `verNum\r` ⇒ 不 trim 就永远取不到最后一列
  //   （实测 F06020001 的 verNum=1 被读成 0，装备升级按默认线取价）。表头只 trim，不动数据列。
  header.forEach((h, i) => idx.set(h.trim(), i));
  for (let i = 2; i < lines.length; i++) {
    const cols = lines[i].split(SEP);
    const tempId = cols[idx.get('tempId')!];
    if (!tempId) continue;
    const num = (name: string, fallback = 0): number => {
      const at = idx.get(name);
      if (at === undefined) return fallback;
      const raw = cols[at];
      const n = Number(raw);
      return Number.isFinite(n) ? n : fallback;
    };
    table.set(tempId, {
      tempId,
      name: cols[idx.get('name')!] ?? '',
      iconId: cols[idx.get('iconId')!] ?? '',
      equipMainType: num('equipMainType'),
      mainType: num('mainType'),
      subType: num('subType'),
      pType: num('pType'),
      place: splitInts(cols[idx.get('place')!] ?? ''),
      needLv: num('needLv'),
      itemLv: num('itemLv', 1) || 1,
      random: num('random'),
      otherPlace: num('otherPlace'),
      quality: num('quality', 1) || 1,
      zhanli: num('zhanli'),
      equipType1: cols[idx.get('equipType1')!] ?? '',
      jingZao: num('jingZao'),
      jingZaoCost: num('jingZaoCost'),
      jingZaoLucky: num('jingZaoLucky'),
      maxUpgradeJieji: num('maxUpgradeJieji'),
      maxRefineJieji: num('maxRefineJieji'),
      maxTzUpgrade: num('maxTzUpgrade'),
      guildPrice1: num('guildPrice1'),
      guildPrice2: num('guildPrice2'),
      starUpgradeAttr: cols[idx.get('starUpgradeAttr')!] ?? '',
      verNum: num('verNum'),
      mainAttr: pairsOf(cols, idx, 'mainAttr', 4),
      specificAttr: pairsOf(cols, idx, 'specific', 2),
      appAttr: pairsOf(cols, idx, 'appAttr', 3),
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

export function allEquips(): EquipDef[] {
  load();
  return [...table.values()];
}
