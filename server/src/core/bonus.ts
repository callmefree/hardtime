/** 20T：名望（星辉城大使）属性加成的统一入口。
 *
 * 现场：玩家反馈「星辉城大使的等级加成没效果」。20N 报告 §7.1 已登记：
 *   MaoXianShengWangData / HeroShengWangData 的 magicAttrs1 / magicAttrsPars1
 *   是「属性增强」来源，但服务端 S2C_1/2/3 从未把它们加进玩家 attrs。
 *
 * 口径（表 = server/data/config，客户端 DaShiGuanUpLvDlg.ts getShengWangData 同表）：
 *   · 冒险团名望（同服共享）→ world.embassy()[verNum].lv → MaoXianShengWangData（id 1 星辉城 / 2 沙特斯）；
 *   · 英雄名望（角色级）→ p.dashiguanHero[verNum].lv → HeroShengWangData；
 *   · 两张表每行都是**该等级的总值**（lv1=2、lv2=4 递增；客户端 getCompareMagicAttr(lv, lv+1) 正是拿两行相减显示增量）。
 *
 * 数值→属性换算（ItemAttData.txt 原文）：
 *   · naiLiVal「每点耐力增加5点生命」⇒ 生命 +5/点，面板 net_naiLi(5)；
 *   · attackStrenVal「提升物理技能和普攻的伤害」⇒ 攻击强度，进**实际伤害**并下发 net_attackStren(16)；
 *   · magicStrenVal「提升法术技能和普攻的伤害」⇒ 面板 net_magicStren(17)（本服只有一条伤害通道，数值同表另计）；
 *   · hpRate isPercent=1 ⇒ 血上限 ×(1+hpRate)；
 *   · shanDuoVal / mingZhongVal 按「表值 /100 记百分比」下发 net_shanDuo(14) / net_mingZhong(13)
 *     （**inferred**：官方 S2C_3 的 14 是 0.0203 这种小数百分比；表值 4 ⇒ 4%，与 lv 曲线自洽）。
 *
 * 实现方式：core 不能 import 模块（依赖方向），所以由 index.ts 启动时注入钩子
 *   setFameAttrHook((p) => dgFameAttrOf(p, world.embassy()))；未注入（单测/干净树）时恒 0，
 *   与旧行为逐字一致（回放四样本 fame=0 ⇒ 帧不变）。
 */
import type { PlayerRecord } from './store.ts';
import { fourDimBaseOf, equippedSpecificOf } from './attrmodel.ts';

export interface FameAttr {
  /** 冒险团名望等级（同服共享） */
  adventureLv: number;
  /** 英雄名望等级（角色级） */
  heroLv: number;
  naiLi: number;
  shanDuo: number;
  mingZhong: number;
  attackStren: number;
  magicStren: number;
  hpRate: number;
}

export const ZERO_FAME: FameAttr = {
  adventureLv: 0, heroLv: 0, naiLi: 0, shanDuo: 0, mingZhong: 0, attackStren: 0, magicStren: 0, hpRate: 0,
};

let fameHook: ((p: PlayerRecord) => FameAttr) | null = null;

/** 启动时注入名望取值器（index.ts 里绑定 world.embassy()）。传 null 可卸下（单测隔离）。 */
export function setFameAttrHook(fn: ((p: PlayerRecord) => FameAttr) | null): void {
  fameHook = fn;
}

export function fameAttrOf(p: PlayerRecord | null | undefined): FameAttr {
  if (!p || !fameHook) return ZERO_FAME;
  try {
    const f = fameHook(p);
    return f && Number.isFinite(f.naiLi) ? f : ZERO_FAME;
  } catch {
    return ZERO_FAME;
  }
}

/** 是否有任何非零名望加成（0 时不新增下发键，保证回放/老号帧逐字不变）。 */
export function fameActive(f: FameAttr | undefined | null): boolean {
  return !!f && !!(f.naiLi || f.shanDuo || f.mingZhong || f.attackStren || f.magicStren || f.hpRate);
}

/** 名望对血上限的增量：仅 hpRate 百分比。
 *
 * batch40：名望耐力已并入 fourDimOf 的 naiLi_total（HP 模型中 2×），这里不再重复按 ×5 加固定值
 * （旧 ×5 是 ItemAttData 文案，已被官方帧否决）。 */
export function fameHpOf(p: PlayerRecord, rawHp: number): number {
  const f = fameAttrOf(p);
  if (!fameActive(f)) return 0;
  if (!f.hpRate) return 0;
  return Math.round(rawHp * (1 + f.hpRate)) - rawHp;
}

/** 名望下发的属性键（key 对齐 client-hot/NetAttConst.ts 与 AttrDlg 读取的 NET_ATT）。 */
export function fameAttrsOf(p: PlayerRecord): Array<{ key: number; value: string }> {
  const f = fameAttrOf(p);
  if (!fameActive(f)) return [];
  // batch40：net_naiLi = 职业基础 + 已穿 specificAttr + 名望耐力（四维完整式见 progress.fourDimOf）。
  // 本函数仅保留为兼容导出；生产路径由 progress.attrsOf/fullCombatAttrsOf 下发完整四维。
  const base = fourDimBaseOf(p.vocation, p.lv);
  return [
    { key: 5, value: String(Math.round(base.naiLi + equippedSpecificOf(p).naiLi + f.naiLi)) }, // net_naiLi
    { key: 13, value: String(f.mingZhong / 100) },     // net_mingZhong
    { key: 14, value: String(f.shanDuo / 100) },       // net_shanDuo
  ];
}

// ── 20V：职业天赋数值（VocationTalentData）钩子 ──────────────────────────

export interface BuffTriggerSpec {
  buffKey: string;
  prob: number;
}

export interface SkillResetTriggerSpec {
  targetSkillId: string;
  prob: number;
}

export interface TalentSkillMod {
  damagePromote: number;
  critPromote: number;
  critDamagePromote: number;
  curePromote: number;
  critCurePromote: number;
  cdDeltaMs: number;
  consumFaliRate: number;
  consumNuqi: number;
  consumNuqiRate: number;
  hitPromote: number;
  /** 26C (TC-002): addBuffRandom，<buffKey>#<prob> */
  addBuffRandom: BuffTriggerSpec[];
  /** 26C (TC-004): triggerSkillPromote，被动技能触发概率增量 */
  triggerSkillPromote: number;
  /** 26C (TC-005): critAddBuff，暴击后挂 buff */
  critAddBuff: BuffTriggerSpec[];
  /** 26C (TC-005): critTriggerSkillRandom，暴击后重置指定技能 CD */
  critTriggerSkillRandom: SkillResetTriggerSpec[];
  /** 26D (TC-006): targetAdd，AOE/弹射技能额外目标数上限增量 */
  targetAdd: number;
  /** 26D (TC-008): singingSkillClearDamagePromote，免读条 buff 期间额外增伤比例 */
  singingSkillClearDamagePromote: number;
}

export const ZERO_TALENT_SKILL: TalentSkillMod = {
  damagePromote: 0,
  critPromote: 0,
  critDamagePromote: 0,
  curePromote: 0,
  critCurePromote: 0,
  cdDeltaMs: 0,
  consumFaliRate: 0,
  consumNuqi: 0,
  consumNuqiRate: 0,
  hitPromote: 0,
  addBuffRandom: [],
  triggerSkillPromote: 0,
  critAddBuff: [],
  critTriggerSkillRandom: [],
  targetAdd: 0,
  singingSkillClearDamagePromote: 0,
};

export interface ConditionalBuffStatMod {
  jianShangRate: number;
  zengShangRate: number;
}

export interface TalentBonus {
  attackStren: number;
  magicStren: number;
  hpRate: number;
  jiSuRate: number;
  baoJiRate: number;
  mingZhongRate: number;
  shanDuoRate: number;
  zhaoJiaRate: number;
  geDangRate: number;
  jingZhunRate: number;
  renXingRate: number;
  quanNengRate: number;
  zengShangRate: number;
  jianShangRate: number;
  lhzqCapRate: number;
  skills: Record<string, TalentSkillMod>;
  /** 26B (TC-001): buffEffectPromote，<buffKey> -> 各槽位数值叠加数组。 */
  buffEffectPromote: Record<string, number[]>;
  /** 26B (TC-003): buffTime，<buffKey|skillId> -> 设定或附加时长(ms)。 */
  buffTime: Record<string, number>;
  /** 26B (TC-003): buffTimePro，<buffId> -> 延长时长(ms)。 */
  buffTimePro: Record<string, number>;
  /** 26D (TC-007): skillFaliConsumeWeaken，<buffKey> -> <targetSkillBaseId> -> 蓝耗减免比例。 */
  buffSkillFaliWeaken: Record<string, Record<string, number>>;
  /** 26D (TC-009): 姿态/条件激活期间的额外增减伤（<buffKey> -> 增减伤修正）。 */
  conditionalBuffMod: Record<string, ConditionalBuffStatMod>;
  /** 26D (TC-009): 按伤害学派（暗影/火焰/神圣/自然/冰霜/奥术）的伤害增幅。 */
  schoolDamagePromote: Record<string, number>;
}

export const ZERO_TALENT: TalentBonus = {
  attackStren: 0,
  magicStren: 0,
  hpRate: 0,
  jiSuRate: 0,
  baoJiRate: 0,
  mingZhongRate: 0,
  shanDuoRate: 0,
  zhaoJiaRate: 0,
  geDangRate: 0,
  jingZhunRate: 0,
  renXingRate: 0,
  quanNengRate: 0,
  zengShangRate: 0,
  jianShangRate: 0,
  lhzqCapRate: 0,
  skills: {},
  buffEffectPromote: {},
  buffTime: {},
  buffTimePro: {},
  buffSkillFaliWeaken: {},
  conditionalBuffMod: {},
  schoolDamagePromote: {},
};

let talentHook: ((p: PlayerRecord) => TalentBonus) | null = null;

/** 启动时注入职业天赋取值器（index.ts 绑定 computeTalentBonus）。传 null 可卸下（单测隔离）。 */
export function setTalentBonusHook(fn: ((p: PlayerRecord) => TalentBonus) | null): void {
  talentHook = fn;
}

export function talentBonusOf(p: PlayerRecord | null | undefined): TalentBonus {
  if (!p || !talentHook) return ZERO_TALENT;
  try {
    const t = talentHook(p);
    return t && Number.isFinite(t.attackStren) ? t : ZERO_TALENT;
  } catch {
    return ZERO_TALENT;
  }
}

export function talentBonusActive(t: TalentBonus | undefined | null): boolean {
  if (!t) return false;
  return !!(
    t.attackStren || t.magicStren || t.hpRate || t.jiSuRate || t.baoJiRate ||
    t.mingZhongRate || t.shanDuoRate || t.zhaoJiaRate || t.geDangRate ||
    t.jingZhunRate || t.renXingRate || t.quanNengRate || t.zengShangRate ||
    t.jianShangRate || Object.keys(t.skills).length > 0
  );
}

export function talentSkillModOf(p: PlayerRecord | null | undefined, skillBaseId: string | number): TalentSkillMod {
  const id = String(skillBaseId ?? '').trim();
  if (!id) return ZERO_TALENT_SKILL;
  return talentBonusOf(p).skills[id] ?? ZERO_TALENT_SKILL;
}

const EMPTY_NUMS: number[] = [];

export function talentBuffEffectOf(p: PlayerRecord | null | undefined, buffId: string): number[] {
  const id = String(buffId ?? '').trim();
  if (!id) return EMPTY_NUMS;
  return talentBonusOf(p).buffEffectPromote?.[id] ?? EMPTY_NUMS;
}

export function talentBuffTimeOf(p: PlayerRecord | null | undefined, key: string | number): number {
  const id = String(key ?? '').trim();
  if (!id) return 0;
  return Number(talentBonusOf(p).buffTime?.[id] ?? 0) || 0;
}

export function talentBuffTimeProOf(p: PlayerRecord | null | undefined, buffId: string): number {
  const id = String(buffId ?? '').trim();
  if (!id) return 0;
  return Number(talentBonusOf(p).buffTimePro?.[id] ?? 0) || 0;
}

export function talentHpOf(p: PlayerRecord, rawHp: number): number {
  const t = talentBonusOf(p);
  if (!t.hpRate) return 0;
  return Math.round(rawHp * t.hpRate);
}
