/**
 * Batch 27C（BG-003/BG-004）：装备套装（EquipsSuitData）+ 装备共鸣（EquipsGongMingData）通用结算。
 *
 * 客户端真源（client-hot-486/）：
 *   · 套装：ConfigManager.getEquipSuitDataBySuitId 按 `type == suitID` 取行；
 *     EquipTipsBodyView.showNormalSuit 以 `getItemsInfo(pType)` 逐条 equipIds 比对
 *     worn[place].tempId 且实例 itemLv >= 模板 itemLv 才计数，`u >= row.num` 的档位 desc 标绿
 *     （累计档位：满 4 件时 2/3/4 三档同时达线）。表 329 行、119 个 type。
 *   · 共鸣：RoleEquipGongMingDlg.refresh 以 `getItemsInfo(bodyEquip1)` 已穿件数
 *     （`.filter(t => t && 1 == t.source)`）对照 EquipsGongMingData.num 渲染各档；
 *     RoleZhuangBeiView.changeLv 同口径只在装备页 1 点亮计数。服务端 ItemInfo 从不下发
 *     source（proto ItemInfo.source=28，server/src/core/playerview.ts itemInfoOf 未写该字段），
 *     故按「已穿页装备件数」等价计数——官服 source 语义仓库内无样本，无法区分计数与全部已穿，
 *     此处为**推断口径**（已在批报告记疑问）；若官方只计 source==1 的子集，差异仅在共鸣档位临界时。
 *
 * 服务端口径（与 combatstat.equippedBags 一致）：只算 p.equipUse 当前页（C2S_58 落库 2/3），
 *   缺省 equipUse 时两页都算（老存档兼容）。按已穿戴实时重算，无存档结构变更、无迁移。
 *
 * basicMP* 字段通用汇总（不按单套装特例）：结算字段逐个对齐既有面板/战斗通道——
 *   attackStrenVal/magicStrenVal → 攻击强度（进 min/maxAtk 与键 16/17，沿用名望/天赋口径）；
 *   defenseRate（共鸣）→ 护甲百分比（作用在最终护甲上，与 Buff defenseRate 同乘法位）；
 *   hpRate（共鸣档 5 件 + 套装 hpRate 行）→ 血上限百分比（在 progress 同一 rawHp 上叠加）；
 *   hpVal → 血上限固定值；naiLiVal → 耐力（键 5）+ 每点 5 点生命（ItemAttData 原文）；
 *   liLiangVal/minJieVal/zhiLiVal → 四维键 6/7/8（法师基线 31/18/123 之上叠加，沿用 r357 口径）；
 *   liLiangMinJieZhiLiVal → 力量/敏捷/智力各 +值；liLiangMinJieVal → 力/敏各 +值；
 *   baoJiRate → 暴击率（键 9，并进 combat_scene 的 critRate，见 combatstat.suitCritRate 消费说明）；
 *   jiSuRate/zengShangRate/geDangRate → 键 12/28/4 同口径叠加。
 *
 * 登记不做（客户端只展示/效果类，字段无既有结算通道，硬接即猜公式）：
 *   · 无 basicMP 行的「效果档」74 行（如「使用技能几率攻强+1200 持续 6 秒」）：纯 desc 文案，
 *     触发率/持续数表内没有（另行核价，不猜）；
 *   · baoJiVal/jiSuVal/mingZhongVal/quanNengVal：ItemAttData 原文只写「按照公式转化」，
 *     仓库内无转换公式样本，不猜（与 combatstat 头「装备 appAttr 百分比仍留已知缺口」同口径）；
 *   · baoJiDamageRate → 暴击伤害：本服暴击倍率在 combat-consts CRIT_MUL 系数链，
 *     接它须改伤害公式（本批明令不改），登记后续批次；
 *   · zhiXuVal/hunLuanVal（TBC 秩序/混乱）：面板键 507/508 现恒 0 且 TBC 伤害公式未接，登记后续；
 *   · 抗性类（huoYan/anYing/ziRan/bingShuangResistanceVal）、wuShiDefenseVal（无视护甲）：
 *     无既有面板键消费通道，登记不接（汇总仍保留在对象里供后续批次取用）。
 */
import { readFileSync } from 'node:fs';
import { getEquip } from './equips.ts';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface SuitBonus {
  [key: string]: number;
  attackStrenVal: number;
  magicStrenVal: number;
  hpRate: number;
  hpVal: number;
  naiLiVal: number;
  liLiangVal: number;
  minJieVal: number;
  zhiLiVal: number;
  baoJiRate: number;
  jiSuRate: number;
  zengShangRate: number;
  geDangRate: number;
}

export interface GongmingBonus {
  [key: string]: number;
  defenseRate: number;
  hpRate: number;
  attackStrenRate: number;
  magicStrenRate: number;
}

function zeroSuit(): SuitBonus {
  return {
    attackStrenVal: 0, magicStrenVal: 0, hpRate: 0, hpVal: 0, naiLiVal: 0,
    liLiangVal: 0, minJieVal: 0, zhiLiVal: 0, baoJiRate: 0, jiSuRate: 0,
    zengShangRate: 0, geDangRate: 0,
    // 其余表内 basicMP id 一并初始化为 0，保证「未达档恒 0」可直接断言（值级登记见头注）。
    liLiangMinJieZhiLiVal: 0, liLiangMinJieVal: 0, baoJiDamageRate: 0, baoJiVal: 0,
    jiSuVal: 0, mingZhongVal: 0, quanNengVal: 0, wuShiDefenseVal: 0,
    huoYanResistanceVal: 0, anYingResistanceVal: 0, ziRanResistanceVal: 0, bingShuangResistanceVal: 0,
    zhiXuVal: 0, hunLuanVal: 0,
  };
}

function zeroGongming(): GongmingBonus {
  return { defenseRate: 0, hpRate: 0, attackStrenRate: 0, magicStrenRate: 0 };
}

/** 与 combatstat.equippedBags / playerview.equipUseBags 同口径：equipUse=2/3 只算该页，缺省两页。 */
export function equipUseBagsOf(p: PlayerRecord): Set<number> {
  const use = Number((p as { equipUse?: number }).equipUse);
  return use === 2 || use === 3 ? new Set([use]) : new Set([2, 3]);
}

function lookupEquipDef(tempId: string) {
  const id = String(tempId ?? '');
  if (!id) return null;
  return getEquip(id) ?? getEquip(id.replace(/[a-z]+$/i, ''));
}

interface SuitRow { type: string; equipIds: string[]; num: number; attrs: Array<{ id: string; par: number }> }
let suitRowsCache: SuitRow[] | null = null;

function suitRows(): SuitRow[] {
  if (suitRowsCache) return suitRowsCache;
  const rows: SuitRow[] = [];
  try {
    const txt = readFileSync(new URL('../../../../data/config/EquipsSuitData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.trim() !== '');
    const head = lines[0].split(SEP).map((h) => h.trim());
    const idx = new Map(head.map((h, i) => [h, i]));
    const col = (c: string[], name: string) => (idx.has(name) ? (c[idx.get(name)!] ?? '') : '');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const num = Number(col(c, 'num')) || 0;
      const attrs: Array<{ id: string; par: number }> = [];
      for (let i = 1; i <= 4; i++) {
        const id = String(col(c, 'basicMP' + i + 'Id') ?? '').trim();
        const par = Number(col(c, 'basicMP' + i + 'Par'));
        if (id && Number.isFinite(par)) attrs.push({ id, par });
      }
      rows.push({
        type: String(col(c, 'type') ?? '').trim(),
        equipIds: String(col(c, 'equipIds') ?? '').split(';').map((s) => s.trim()).filter(Boolean),
        num,
        attrs,
      });
    }
  } catch { /* 缺表（CI 干净树）⇒ 空表，零加成兜底 */ }
  suitRowsCache = rows;
  return rows;
}

interface GongmingRow { num: number; attrs: Array<{ id: string; par: number }> }
let gongmingRowsCache: GongmingRow[] | null = null;

function gongmingRows(): GongmingRow[] {
  if (gongmingRowsCache) return gongmingRowsCache;
  const rows: GongmingRow[] = [];
  try {
    const txt = readFileSync(new URL('../../../../data/config/EquipsGongMingData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.trim() !== '');
    const head = lines[0].split(SEP).map((h) => h.trim());
    const idx = new Map(head.map((h, i) => [h, i]));
    const col = (c: string[], name: string) => (idx.has(name) ? (c[idx.get(name)!] ?? '') : '');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const num = Number(col(c, 'num')) || 0;
      const attrs: Array<{ id: string; par: number }> = [];
      for (let i = 1; i <= 2; i++) {
        const id = String(col(c, 'basicMP' + i + 'Id') ?? '').trim();
        const par = Number(col(c, 'basicMP' + i + 'Par'));
        if (id && Number.isFinite(par)) attrs.push({ id, par });
      }
      if (num > 0) rows.push({ num, attrs });
    }
  } catch { /* 缺表 ⇒ 空表 */ }
  gongmingRowsCache = rows;
  return rows;
}

/** 当前页已穿装备实例（只算 equipUse 页，与 combatstat 同口径）。 */
function wornNow(p: PlayerRecord) {
  const bags = equipUseBagsOf(p);
  const out: Array<{ tempId: string; itemLv: number; source?: number }> = [];
  for (const it of p.items ?? []) {
    if (!bags.has(Number(it.bag))) continue;
    const tempId = String(it.tempId ?? '');
    if (!tempId) continue;
    const src = (it as { source?: number }).source;
    out.push({
      tempId,
      itemLv: Number((it as { itemLv?: number }).itemLv) || 0,
      source: src === undefined ? undefined : Number(src),
    });
  }
  return out;
}

function addAttr(map: Record<string, number>, id: string, par: number): void {
  map[id] = (map[id] ?? 0) + par;
}

/**
 * 套装计数（客户端口径）：对每个 type 的 equipIds 明细，成员 tempId 已穿且
 * 实例 itemLv>=模板 itemLv（实例无 itemLv 时用模板 itemLv）才计一件；达 num 的档位行
 * basicMP* 通用汇总。suitID 列只作分组键存在性核对（EquipsData.suitID==type），
 * 计数以 equipIds 明细为准——与 showNormalSuit 逐件比对一致，且对 suitID 列异常行不误计。
 */
export function equipSetBonusOf(p: PlayerRecord | null | undefined): SuitBonus {
  const out = zeroSuit();
  if (!p) return out;
  const worn = wornNow(p);
  if (!worn.length) return out;
  const byTemp = new Map<string, number[]>();
  for (const w of worn) {
    const list = byTemp.get(w.tempId) ?? [];
    list.push(w.itemLv);
    byTemp.set(w.tempId, list);
  }
  for (const row of suitRows()) {
    if (!row.equipIds.length || row.num <= 0) continue;
    let count = 0;
    for (const memberId of row.equipIds) {
      const def = lookupEquipDef(memberId);
      const needLv = def?.itemLv ?? 0;
      for (const instLv of byTemp.get(memberId) ?? []) {
        if ((instLv || needLv) >= needLv) count += 1;
      }
    }
    if (count < row.num) continue;
    for (const a of row.attrs) addAttr(out, a.id, a.par);
  }
  return out;
}

/** 共鸣：当前页已穿件数达 num 的档位行累计（档位行是阈值表，非「取最高档」）。 */
export function gongmingBonusOf(p: PlayerRecord | null | undefined): GongmingBonus {
  const out = zeroGongming();
  if (!p) return out;
  // batch40：官服 S2C_8 已穿件 source 恒 0，而客户端共鸣面板过滤 `t && 1 == t.source`；
  // 官方样本 HP 零残差也证实这些件不产生 5% 共鸣生命。source===0 明确不计；
  // 老档/本地夹具无 source 字段时保留 batch27c 的「按已穿计数」兼容（不回归旧行为）。
  const n = wornNow(p).filter((w) => w.source !== 0).length;
  if (n <= 0) return out;
  for (const row of gongmingRows()) {
    if (n < row.num) continue;
    for (const a of row.attrs) addAttr(out, a.id, a.par);
  }
  return out;
}

/** 套装+共鸣合并的血上限增量（hpVal 固定 + hpRate 百分比，与名望/天赋同乘法位）。
 *
 * batch40：naiLiVal 已并入 fourDimOf 的 naiLi_total（HP 公式 2×），这里不再重复 ×5。 */
export function suitGongmingHpOf(p: PlayerRecord | null | undefined, rawHp: number): number {
  if (!p) return 0;
  const s = equipSetBonusOf(p);
  const g = gongmingBonusOf(p);
  const flat = Math.round(s.hpVal);
  const rate = s.hpRate + g.hpRate;
  if (!flat && !rate) return 0;
  return Math.round((rawHp + flat) * (1 + rate)) - rawHp;
}
