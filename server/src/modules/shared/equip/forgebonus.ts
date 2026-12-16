/**
 * batch53：装备精造属性进角色面板（已穿当前页装备的 forgeAttr 实时汇总）。
 *
 * 口径：
 *   · 只统计 p.equipUse 当前页（2/3；缺省两页兼容老档，与 suitgongming/combatstat 同源）；
 *   · 只统计已保存的 forgeAttr（C2S_61 type=1 落库；pendingForge 是未保存预览，不计入）；
 *   · attrParam 是展示值：百分比键（*Rate）存小数（0.009 = 0.9%），其余存整数。
 *   · 进入既有面板通道的键：
 *       naiLiVal/liLiangVal/minJieVal/zhiLiVal → fourDimOf（耐力经 2× 进 HP）；
 *       hpVal/hpRate → maxHpOf（与套装/洗练同一乘法位）；
 *       attackStrenVal/magicStrenVal/attackStrenRate/magicStrenRate → 攻击强度与攻击段倍率；
 *       defenseVal → 护甲。
 *   · 无既有通道的键（技能增伤 skillDamageVal_* / skillDamageRate_*、伤害增幅 *DamageRate、
 *     baoJiDamageRate、zhenShiDefenseVal、hpReplyVal、wuShiDefenseVal、各回复率、defenseChuanTouRate）
 *     只进 raw 汇总，不猜公式、不改伤害公式（与套装/洗练登记口径一致）。
 */
import type { PlayerRecord } from '../../../core/store.ts';
import { equipUseBagsOf } from './suitgongming.ts';

export interface ForgeBonus {
  [key: string]: number | Record<string, number>;
  attackStrenVal: number;
  magicStrenVal: number;
  attackStrenRate: number;
  magicStrenRate: number;
  liLiangVal: number;
  minJieVal: number;
  zhiLiVal: number;
  naiLiVal: number;
  hpVal: number;
  hpRate: number;
  defenseVal: number;
  zhenShiDefenseVal: number;
  hpReplyVal: number;
  baoJiDamageRate: number;
  raw: Record<string, number>;
}

export function forgeBonusOf(p: PlayerRecord | null | undefined): ForgeBonus {
  const out: ForgeBonus = {
    attackStrenVal: 0, magicStrenVal: 0, attackStrenRate: 0, magicStrenRate: 0,
    liLiangVal: 0, minJieVal: 0, zhiLiVal: 0, naiLiVal: 0,
    hpVal: 0, hpRate: 0, defenseVal: 0, zhenShiDefenseVal: 0, hpReplyVal: 0, baoJiDamageRate: 0,
    raw: {},
  };
  if (!p) return out;
  const bags = equipUseBagsOf(p);
  for (const it of p.items ?? []) {
    if (!bags.has(Number(it.bag))) continue;
    const attrs = (it as { forgeAttr?: Array<{ attrName?: string; attrParam?: string }> }).forgeAttr;
    if (!Array.isArray(attrs)) continue;
    for (const a of attrs) {
      const key = String(a?.attrName ?? '');
      const v = Number(a?.attrParam);
      if (!key || !Number.isFinite(v) || v === 0) continue;
      if (typeof out[key] === 'number') out[key] = Number(out[key]) + v;
      else out.raw[key] = (out.raw[key] ?? 0) + v;
    }
  }
  return out;
}

/** HP 通道：hpVal 固定值 + hpRate 百分比（naiLiVal 已由 fourDimOf 按 2× 计入基础 HP）。 */
export function forgeHpOf(p: PlayerRecord | null | undefined, rawHp: number): number {
  const b = forgeBonusOf(p);
  const flat = Math.round(b.hpVal);
  if (!flat && !b.hpRate) return 0;
  return Math.round((rawHp + flat) * (1 + b.hpRate)) - rawHp;
}
