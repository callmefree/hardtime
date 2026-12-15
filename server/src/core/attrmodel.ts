/** 属性模型基础表（batch40：四维 + HP 职业基数）。
 *
 * 证据来源：/workspace/.tmp/attrmodel1215/report.md（由官服 S2C_3/S2C_8 对账解出）。
 *
 * 四维（key 5/6/7/8 = naiLi/liLiang/minJie/zhiLi）：
 *   · 职业基础（inferred，仅圣骑士/法师有样本）：
 *       6 圣骑士：naiLi 59 / liLiang 21+lv / minJie 18 / zhiLi 18
 *       2 法师：  naiLi 75 / liLiang 18 / minJie 18 / zhiLi 21+lv
 *   · 其余 8 职业（1/3/4/5/7/8/9/10）**没有官服样本**，配置表也没有玩家职业基础四维表
 *     （602 张表逐表扫过，无 ProfessionData/角色基础属性表；仅 ZhaoHuanWuData 召唤物含四维列），
 *     因此保留旧版写死常量 199/31/18/123 作为**占位**（明确未对齐官服，等新号 S2C_3/S2C_8 样本）。
 *   · 已解出职业的 base 常量是**职业基础**，不是在角色身上写死：同职业任意角色都按此计算。
 *
 * HP：
 *   · 官服 5 个观测点零残差模型 maxHp = 62·lv + 2·naiLi_total + C(职业基数)。
 *   · 圣骑士 C=107、法师 C=98（由 lv7 875 与 lv16/17 1488/1550 反解）；其余 8 职业无样本，
 *     沿用旧的 114 作为**占位基数**（同样不按角色写死）。
 *   · 耐力→生命系数 = 2（RuleData 属性描述；ItemAttData 的 ×5 与官方帧冲突，已否决）。
 *   · C 里可归因的既有通道（强化 hpVal、套装/共鸣 hpVal/hpRate、宝石洗练 hpVal/hpRate、
 *     名望 hpRate、天赋 hpRate）由 progress.ts 另行叠加；归不了因的角色残差（如活着不累约 691）
 *     不在源码里硬编码，只在报告登记。
 */
import { getEquip } from '../modules/shared/equip/equips.ts';
import type { PlayerRecord } from './store.ts';

export interface FourDim {
  naiLi: number;
  liLiang: number;
  minJie: number;
  zhiLi: number;
}

/** 未解出职业（8/10 个职业）的占位四维：沿用 r357 的 lv16 法师常量（非官方还原）。 */
export const FOUR_DIM_PLACEHOLDER: FourDim = { naiLi: 199, liLiang: 31, minJie: 18, zhiLi: 123 };

/** 未解出职业的 HP 基数占位：沿用旧成长曲线截距 114（非官方还原）。 */
export const HP_BASE_PLACEHOLDER = 114;

/** 职业基础四维（不含装备/名望/套装/洗练/强化）。 */
export function fourDimBaseOf(vocation: number | string | undefined, lv: number): FourDim {
  const l = Math.max(1, Number(lv) || 1);
  const v = Number(vocation);
  if (v === 6) return { naiLi: 59, liLiang: 21 + l, minJie: 18, zhiLi: 18 };
  if (v === 2) return { naiLi: 75, liLiang: 18, minJie: 18, zhiLi: 21 + l };
  return { ...FOUR_DIM_PLACEHOLDER };
}

/** HP 公式中的职业基数 C（pal 107 / mage 98 / 其余占位 114）。 */
export function hpBaseOf(vocation: number | string | undefined): number {
  const v = Number(vocation);
  if (v === 6) return 107;
  if (v === 2) return 98;
  return HP_BASE_PLACEHOLDER;
}

/** 当前已穿装备页（equipUse=2/3 只算该页；缺省两页兼容老档）。 */
export function equippedBagsOf(p: PlayerRecord): Set<number> {
  const use = Number((p as { equipUse?: number }).equipUse);
  return use === 2 || use === 3 ? new Set([use]) : new Set([2, 3]);
}

type Pair = { strValue?: string; strValue2?: number | string };

/** 某件装备实例的 specificAttr：实例 random 优先，其次顶层 specificAttr（官服 S2C_8 形状），最后表行。 */
function specificPairsOf(it: Record<string, unknown>): Pair[] {
  const random = it.random as { specificAttr?: Pair[] } | undefined;
  const direct = it.specificAttr as Pair[] | undefined;
  const id = String(it.tempId ?? '');
  const def = getEquip(id) ?? getEquip(id.replace(/[a-z]+$/i, ''));
  const cfg = def?.specificAttr as Pair[] | undefined;
  if (random?.specificAttr?.length) return random.specificAttr;
  if (direct?.length) return direct;
  return cfg ?? [];
}

/** 已穿装备 specificAttr 的四维合计（组合词缀按 ItemAttData 语义拆到各维）。 */
export function equippedSpecificOf(p: PlayerRecord): FourDim {
  const out: FourDim = { naiLi: 0, liLiang: 0, minJie: 0, zhiLi: 0 };
  const bags = equippedBagsOf(p);
  for (const it of p.items ?? []) {
    if (!bags.has(Number(it.bag))) continue;
    for (const pair of specificPairsOf(it as unknown as Record<string, unknown>)) {
      const k = String(pair.strValue ?? '');
      const v = Number(pair.strValue2);
      if (!k || !Number.isFinite(v) || v === 0) continue;
      switch (k) {
        case 'naiLiVal': out.naiLi += v; break;
        case 'liLiangVal': out.liLiang += v; break;
        case 'minJieVal': out.minJie += v; break;
        case 'zhiLiVal': out.zhiLi += v; break;
        case 'liLiangMinJieZhiLiVal':
          out.liLiang += v; out.minJie += v; out.zhiLi += v; break;
        case 'liLiangZhiLiVal':
          out.liLiang += v; out.zhiLi += v; break;
        case 'liLiangMinJieVal':
          out.liLiang += v; out.minJie += v; break;
        case 'minJieZhiLiVal':
          out.minJie += v; out.zhiLi += v; break;
        default: break;
      }
    }
  }
  return out;
}
