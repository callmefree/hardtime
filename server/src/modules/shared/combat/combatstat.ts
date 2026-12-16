/** 战斗属性聚合（第 267 轮：让装备真参与攻防）。
 *
 * 背景（真机取证）：玩家伤害公式原本只有「等级攻击 + 强化加成」，完全不读已穿装备；
 * 玩家受伤也是原值直扣，护甲不参与；角色面板读的 net_minAttack(1)/net_maxAttack(3)/net_defense(2)
 * 服务端从不下发 ⇒ 面板「伤害 0-0」「护甲 0」，穿装备对战斗零影响。
 *
 * 取值顺序（R5：仓库内推导优先，缺列才用本地设计值并显式标注）：
 *   0) r317：**装备实例属性优先** —— `ItemRecord.random.mainAttr`（野外掉落/洗练的真实洗出值）
 *      → `ItemRecord.mainAttr`（GM/回放夹具的实例真值）→ `EquipsData.mainAttr_*` → 本地设计值。
 *      为什么必须有这一层：`EquipsData` 里 `random=1` 的 4088 行 `mainAttr_*` **全为空**，
 *      而官服 `S2C_1 players[].items[].mainAttr` 给的是**这件装备**的真值（法杖 minAtk53/maxAtk80、
 *      防具 defenseVal35、腰带/短裤 41）⇒ 只读配置表等于永远看不到玩家的真实护甲（r317 前的实况）。
 *      ⚠ 本轮（r317，拍板 D1=B）**只接防御**：攻击仍只读配置表 + 设计兜底，实例攻击不参与。
 *      理由：基础攻击 `statsOf().attack`（lv16=55）是本地拟合值、不是官服值，直接叠加官服实例攻击
 *      （53~80）会把 lv16 面板从 66~77 推到 108~135（官服 58~90，+64%），四个技能的 hurt 中位门禁全破。
 *      攻击接入要等官服 `S2C_11` 脱穿差值标定完 base 再单独做（docs/r317-plan.md §二.2）。
 *   1) EquipsData.mainAttr_*（4779 行里 632 行有真值，键名见 ItemAttData.txt：
 *      minAttackVal=最小攻击 / maxAttackVal=最大攻击 / defenseVal=护甲）；
 *   2) 该行 mainAttr 为空且 random=1（实例随机属性，EquipRandomData.txt 只给属性名
 *      没有数值区间、存档里也没存 roll 结果）⇒ 用本地设计值兜底（非官方还原），
 *      按 itemLv / quality 线性折算，量级刻意压小，保证「有装备比没装备强」但不失衡。
 */
import { readFileSync } from 'node:fs';
import { getEquip } from '../equip/equips.ts';
import { statsOf, fourDimOf } from '../../../core/progress.ts';
import { STREN_TYPE_EQUIP, strenAllBonus, strenBonus } from '../equip/strengthen.ts';
import { fameAttrOf, fameActive, talentBonusOf } from '../../../core/bonus.ts';
import { guildLongBuffBonus } from '../../guild/guildlong.ts';
import { guildUltBuffBonus } from '../../guild/guildult.ts';
import { equipSetBonusOf, equipUseBagsOf, gongmingBonusOf } from '../equip/suitgongming.ts';
import { bsCitaoBonusOf } from '../equip/baoshi.ts';
import { forgeBonusOf } from '../equip/forgebonus.ts';
import type { BuffStatBonus } from '../../../core/skillbuff.ts';
import type { PlayerRecord } from '../../../core/store.ts';

/**
 * r357 Batch 15A：种族被动（RaceSkillData.txt）—— 官方表里有、服务端此前**完全没接**（全仓 0 命中）。
 *
 * 官服 lv16 法师（race=1 人类）S2C_3 实测 `28(net_zengShangRate)=0.0259 / 29(net_jianShangRate)=0.0079`，
 * 而 `RaceSkillData.txt` 里人类精魄（bd1001，zhongzuId=1）给的是 `zengShangRate=0.02; jianShangRate=0.005`。
 * 差的 0.0059/0.0029 来自装备 appAttr（同一帧里 appAttr 有 zhaoJiaVal/shanDuoVal/renXingVal/quanNengVal
 * 等百分比项）。本批只接**表里有的**种族被动这一份，装备 appAttr 的百分比汇总仍留在已知缺口清单里
 * （需要官服脱装对照帧才能定口径，标 inferred）。
 */
const SEP = String.fromCharCode(96);
let racePassiveCache: Map<number, Array<{ attr: string; val: number }>> | null = null;

function racePassiveTable(): Map<number, Array<{ attr: string; val: number }>> {
  if (racePassiveCache) return racePassiveCache;
  const m = new Map<number, Array<{ attr: string; val: number }>>();
  try {
    const lines = readFileSync(new URL('../../../../data/config/RaceSkillData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    const head = lines[0].split(SEP);
    const iZ = head.indexOf('zhongzuId');
    const iA = head.indexOf('attr');
    const iV = head.indexOf('attrVal');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const z = Number(c[iZ] ?? 0);
      const attrs = String(c[iA] ?? '').split(';').filter(Boolean);
      const vals = String(c[iV] ?? '').split(';');
      if (!z || !attrs.length) continue;
      m.set(z, attrs.map((a, i) => ({ attr: a.trim(), val: Number(vals[i] ?? 0) || 0 })));
    }
  } catch { /* 缺表 ⇒ 空表，下面按 0 兜底 */ }
  racePassiveCache = m;
  return m;
}

/** 某属性的种族被动值（没登记就是 0）。 */
export function racePassiveOf(race: number, attr: string): number {
  for (const r of racePassiveTable().get(Number(race) || 0) ?? []) if (r.attr === attr) return r.val;
  return 0;
}

let ryhjCritCache: number | null = null;
/** 22E：火焰护甲（20007001 / buff ryhj）暴击率加成，读 SkillData.Parameter 首段（2%;2% → 0.02），缺表兜底 0.02。 */
export function ryhjCritRate(): number {
  if (ryhjCritCache !== null) return ryhjCritCache;
  try {
    const lines = readFileSync(new URL('../../../../data/config/SkillData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n').split('\n');
    const hdr = lines[0]?.split(SEP) ?? [];
    const iReal = hdr.indexOf('realId');
    const iPar = hdr.indexOf('Parameter');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      if (String(c[iReal] ?? '').trim() !== '20007001') continue;
      const first = String(c[iPar] ?? '').split(';')[0]?.trim() ?? '';
      const pct = first.endsWith('%') ? parseFloat(first) / 100 : parseFloat(first);
      if (Number.isFinite(pct) && pct > 0) {
        ryhjCritCache = pct;
        return pct;
      }
    }
  } catch { /* 缺表（如 CI）⇒ 兜底 0.02 */ }
  ryhjCritCache = 0.02;
  return 0.02;
}

export interface CombatStats {
  /** 单次攻击伤害下限 */
  minAtk: number;
  /** 单次攻击伤害上限 */
  maxAtk: number;
  /** 护甲（减伤用） */
  defense: number;
  /** 参与聚合的已穿装备件数（自测/日志用） */
  equips: number;
  /** 装备贡献拆分（自测断言用） */
  eqAtkMin: number;
  eqAtkMax: number;
  eqDef: number;
  /** Batch26F TC-026：公会长队+终极Boss Buff 固定攻击强度（attackStrenVal+magicStrenVal 两表合计，缺省老调用为 0） */
  guildAtkVal?: number;
  /** Batch26F TC-026：公会 Buff 攻击强度率（attackStrenRate+magicStrenRate 两表合计） */
  guildAtkRate?: number;
  /** Batch27C BG-003/004：套装+共鸣攻击强度合计（attackStrenVal+magicStrenVal，缺省老调用为 0） */
  atkValFromSets?: number;
  /** Batch27C BG-004：共鸣护甲率（已体现在 defense 内，公式见 combatStatsOf） */
  gongmingDefenseRate?: number;
  /** Batch27C BG-003：套装暴击率（basicMP baoJiRate 汇总，键9 与施法暴击判定共用） */
  suitCritRate?: number;
  /** Batch27D BG-005：部位洗练词缀攻强合计 + 攻强率合计（已体现在 atk 内） */
  atkValFromCitao?: number;
  citaoAtkRate?: number;
  /** Batch27D BG-005：部位洗练词缀 Boss 伤害率登记项（TC-030 冻结，不进伤害公式） */
  bossDamageRateFromCitao?: number;
}

/** 已穿装备的袋位：bag=3 是身上栏位，bag=2 是另一套装备页（客户端 bodyEquip1/2）。 */
const EQUIPPED_BAGS = new Set([2, 3]);

/** r322 Stage 1（P0-5）：只在**当前装备页**生效 —— `p.equipUse` 由 C2S_58 落库（2/3），
 * 客户端切页后只展示该页装备，两页装备同时计攻防会让「切页」变成纯视觉操作（护甲翻倍）。
 * 老存档没有 equipUse ⇒ 退回两页都算（等价旧行为，防老号属性凭空消失）。 */
function equippedBags(p: PlayerRecord): Set<number> {
  const use = Number((p as { equipUse?: number }).equipUse);
  return use === 2 || use === 3 ? new Set([use]) : EQUIPPED_BAGS;
}

/** tempId 可能带实例后缀（存档里见过 F03000001a）——表里只有 F03000001。 */
function lookupEquip(tempId: string) {
  const id = String(tempId ?? '');
  if (!id) return null;
  return getEquip(id) ?? getEquip(id.replace(/[a-z]+$/i, ''));
}

export function combatStatsOf(p: PlayerRecord): CombatStats {
  const s = statsOf(p.lv);
  const bags = equippedBags(p);
  // batch43：强化加成固定按装备强化维度 weidu=2 统计，不再随 equipUse 装备页过滤
  // （bag 只过滤装备本体；旧实现 equipUse=3 会把 2:* 的强化加成全部漏算）。
  // 20T：逐级强化 + 全身强化阶（StrenTaoZhuangData.magics）合并；此前阶奖励只解析不生效。
  const stren = strenAllBonus(p.strengLvs ?? {}, [STREN_TYPE_EQUIP]);
  const fam = fameAttrOf(p);
  const fameAtk = fam && fameActive(fam) ? Math.round(fam.attackStren) : 0;
  const tb = talentBonusOf(p);
  const talentAtk = Math.round(tb.attackStren + tb.magicStren);
  let eqAtkMin = 0;
  let eqAtkMax = 0;
  let eqDef = 0;
  let equips = 0;
  for (const it of p.items ?? []) {
    if (!bags.has(Number(it.bag))) continue;
    const def = lookupEquip(String(it.tempId ?? ''));
    if (!def) continue;
    equips += 1;
    // r317：实例属性优先。存档里 random 是掉落/洗练的真实值；it.mainAttr 是 GM/回放夹具的实例真值
    //（形状与 bagItemInfoOf 的取值链一致：random → ItemRecord.mainAttr → 配置表）。
    const instMain = it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : null);
    // r357 Batch 15A（D1 解禁）：基础攻击已从官服标定到 5/10（progress.statsOf），
    // 于是官服实例 mainAttr 的 min/maxAttackVal 可以参与聚合而不超官服区间：
    // 官服 lv16 法杖实例 53/80 + 基础 5/10 = 58/90，逐位等于 S2C_3 的 1/3。
    // 顺序：实例（random.mainAttr → ItemRecord.mainAttr）→ 配置表；两者都没有才走设计兜底。
    let atkTouched = false;
    for (const pair of instMain ?? def.mainAttr ?? []) {
      const v = Number(pair.strValue2);
      if (!Number.isFinite(v) || v === 0) continue;
      if (pair.strValue === 'minAttackVal') { eqAtkMin += v; atkTouched = true; }
      else if (pair.strValue === 'maxAttackVal') { eqAtkMax += v; atkTouched = true; }
      // 百分比类（minAttackRate / maxAttackRate / defenseRate …）暂不参与，避免与基础值重复放大
    }
    // 防御：实例 defenseVal 优先（无实例的老档仍按表；表空再走设计兜底）。
    // 回放安全性来源：`statOverride.defense`（setstat 418）在下方短路掉 base+eqDef，故本行对 parity 零影响。
    let defTouched = false;
    for (const pair of instMain ?? def.mainAttr ?? []) {
      const v = Number(pair.strValue2);
      if (!Number.isFinite(v) || v === 0) continue;
      if (pair.strValue === 'defenseVal') { eqDef += v; defTouched = true; }
    }
    if (atkTouched || defTouched) continue;
    // 本地设计值·非官方还原：random=1 的装备在配置里没有可查的属性区间。
    // r295：装备实例的 itemLv（存档/官服帧实测 lv8~9）优先于表模板 itemLv=1 ——
    // 官服帧 zhanli 28~60 对应 lv8~9 实例，模板 lv1 会把攻击算低一半。
    const lv = Math.max(1, Number(it.itemLv) || def.itemLv || 1);
    const q = Math.max(1, def.quality || 1);
    // r295 官服对齐：武器判定用 mainType（1=剑 2=短剑 8=法杖都是武器，官服 lv16 带法杖也有攻击）；
    // equipMainType===1 会漏掉法杖/短剑（官服新兵法杖 8 件套里就有一件）。
    if (String(def.mainType) === '1') {
      eqAtkMin += 2 + lv + Math.floor(q / 2);
      eqAtkMax += 4 + lv * 2 + q;
    } else {
      eqDef += 1 + lv + q;
    }
  }
  // Batch26F TC-026：公会长队（MTLongBuffData）+ 终极 Boss（GuildUltBuffData）当前档进面板。
  // 两套台账均为进程内 Map（重启复位），按 guildId 实时重算；Val 固定叠加、Rate 按比例放大既有 base。
  // 不碰 Boss 伤害公式（TC-030）与既有装备/天赋口径：Rate 只放大 (base + eq) 的攻击段。
  const glb = guildLongBuffBonus(p);
  const gub = guildUltBuffBonus(p);
  const guildAtkVal = Math.round(glb.attackStrenVal + glb.magicStrenVal + gub.attackStrenVal + gub.magicStrenVal);
  const guildAtkRate = glb.attackStrenRate + glb.magicStrenRate + gub.attackStrenRate + gub.magicStrenRate;
  // Batch27C BG-003/004：套装（EquipsSuitData）+ 共鸣（EquipsGongMingData）按已穿当前页实时重算。
  //   攻击强度 Val 与名望/天赋同口径进 base（同时惠及 min/max 与键16/17）；
  //   共鸣 attackStrenRate/magicStrenRate 按比例放大「base+eq」攻击段（与公会 Rate 同乘法位，不重复相乘）；
  //   共鸣 defenseRate 只放大最终护甲（含强化 def），与 Buff defenseRate 乘法位串联而不相加。
  const suitB = equipSetBonusOf(p);
  const gongB = gongmingBonusOf(p);
  const atkValFromSets = Math.round(suitB.attackStrenVal + suitB.magicStrenVal);
  const gongmingAtkRate = gongB.attackStrenRate + gongB.magicStrenRate;
  const gongmingDefenseRate = gongB.defenseRate;
  const suitCritRate = suitB.baoJiRate;
  // Batch27D BG-005：部位洗练词缀（已保存 attr 实时重算）：攻强 Val 进 base、护甲 Val 放最终护甲，
  //   attackmagic 率与公会/共鸣率同乘法位放大「base+eq」攻击段。Boss 等条件效果不在此结算（登记）。
  const citaoB = bsCitaoBonusOf(p);
  const atkValFromCitao = Math.round(citaoB.attackStrenVal + citaoB.magicStrenVal);
  const citaoAtkRate = citaoB.attackStrenRate + citaoB.magicStrenRate;
  citaoB.defenseVal = Math.round(citaoB.defenseVal);
  // batch53：已穿当前页装备精造属性（attackStrenVal/magicStrenVal 进 base，Rate 与公会/共鸣/洗练同乘法位，
  // defenseVal 进护甲；技能增伤/伤害增幅等无既有通道的键只进 forgeBonus.raw，不改伤害公式）。
  const forge = forgeBonusOf(p);
  const atkValFromForge = Math.round(forge.attackStrenVal + forge.magicStrenVal);
  const forgeAtkRate = forge.attackStrenRate + forge.magicStrenRate;
  const base = s.attack + stren.atk + fameAtk + talentAtk + guildAtkVal + atkValFromSets + atkValFromCitao + atkValFromForge;
  const ovDef = Number((p as { statOverride?: { defense?: number } }).statOverride?.defense);
  // r321 Stage 2：测试钩子 —— GM setatk 把攻击钉到指定值（多 Boss 副本验收要一刀秒，否则上百刀才清图）。
  // 只有显式写过 statOverride.attack 才生效，默认 undefined ⇒ 产品伤害公式与官服对拍口径完全不变。
  const ovAtk = Number((p as { statOverride?: { attack?: number } }).statOverride?.attack);
  if (Number.isFinite(ovAtk) && ovAtk > 0) {
    return {
      minAtk: ovAtk, maxAtk: ovAtk,
      defense: Number.isFinite(ovDef) && ovDef > 0 ? ovDef : Math.round((s.defense + eqDef + stren.def + citaoB.defenseVal + forge.defenseVal) * (1 + gongmingDefenseRate)),
      equips, eqAtkMin, eqAtkMax, eqDef, guildAtkVal, guildAtkRate, atkValFromSets, gongmingDefenseRate, suitCritRate, atkValFromCitao, citaoAtkRate, bossDamageRateFromCitao: citaoB.bossDamageRate,
    };
  }
  const atkScale = (1 + guildAtkRate) * (1 + gongmingAtkRate) * (1 + citaoAtkRate) * (1 + forgeAtkRate);
  return {
    minAtk: Math.round((base + eqAtkMin) * atkScale),
    maxAtk: Math.round(((s.attackMax ?? s.attack) + stren.atk + fameAtk + talentAtk + guildAtkVal + atkValFromSets + atkValFromCitao + atkValFromForge + Math.max(eqAtkMax, eqAtkMin)) * atkScale),
    defense: Number.isFinite(ovDef) && ovDef > 0 ? ovDef : Math.round((s.defense + eqDef + stren.def + citaoB.defenseVal + forge.defenseVal) * (1 + gongmingDefenseRate)),
    equips,
    eqAtkMin,
    eqAtkMax,
    eqDef,
    guildAtkVal,
    guildAtkRate,
    atkValFromSets,
    gongmingDefenseRate,
    suitCritRate,
    atkValFromCitao,
    citaoAtkRate,
    bossDamageRateFromCitao: citaoB.bossDamageRate,
  };
}

/**
 * Batch 46C：面板「攻击强度 / 法术强度」（S2C_11 key16 / key17）的同一口径取值。
 * 与 fullCombatAttrsOf 的 key16/key17 公式逐项一致（不使用 fullCombatAttrsOf 里需要 buff/装备等级的其它字段），
 * 供治疗技能按 SkillData.desc1 的「攻击强度 / 法术强度」取基数（表内证据，非估算）。
 */
export function combatStrenOf(p: PlayerRecord): { attackStren: number; magicStren: number } {
  const c = combatStatsOf(p);
  const fam = fameAttrOf(p);
  const fameOn = fameActive(fam);
  const tb = talentBonusOf(p);
  const stren = strenBonus(p.strengLvs ?? {});
  const suitB = equipSetBonusOf(p);
  const citao = bsCitaoBonusOf(p);
  const forge = forgeBonusOf(p);
  const attackStren = Math.round(
    (stren.atk + (fameOn ? fam.attackStren : 0) + tb.attackStren + (c.guildAtkVal ?? 0) + suitB.attackStrenVal + citao.attackStrenVal + forge.attackStrenVal)
    * (1 + (c.guildAtkRate ?? 0))
    * (1 + gongmingBonusOf(p).attackStrenRate)
    * (1 + citao.attackStrenRate)
    * (1 + forge.attackStrenRate),
  );
  const magicStren = Math.round(
    (stren.mag + (fameOn ? fam.magicStren : 0) + tb.magicStren + (c.guildAtkVal ?? 0) + suitB.magicStrenVal + citao.magicStrenVal + forge.magicStrenVal)
    * (1 + (c.guildAtkRate ?? 0))
    * (1 + gongmingBonusOf(p).magicStrenRate)
    * (1 + citao.magicStrenRate)
    * (1 + forge.magicStrenRate),
  );
  return { attackStren, magicStren };
}

/** 掷一次玩家伤害（区间取 EquipsData 的最小/最大攻击）。 */
export function rollPlayerAttack(c: CombatStats): number {
  const lo = Math.min(c.minAtk, c.maxAtk);
  const hi = Math.max(c.minAtk, c.maxAtk);
  if (hi <= lo) return lo;
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}

/** 护甲减伤：defense/(defense+K)，K=max(12, round(hit*0.075))。
 *  r311 官服校准（20261124-s1 实测）：lv16 defense=418 对 Mb1003001(155~167) 实测 hurt=4~5（中位 4.46 ≈ 2.77%）；
 *  旧设计值 K=300 算出 67 伤（偏高 15 倍，3 秒把挂机号打死）。新曲线对官服点位命中 4~5 伤且保持 lv1/后期合理梯度。 */
export function mitigate(hit: number, defense: number): number {
  const d = Math.max(0, Number(defense) || 0);
  const k = Math.max(12, Math.round(Math.max(1, hit) * 0.075));
  const cut = d / (d + k);
  return Math.max(1, Math.round(hit * (1 - cut)));
}

/** 26B：护甲减伤后再叠加 buff/天赋减伤率（jianShangRate）。 */
export function mitigateWithReduction(hit: number, defense: number, jianShangRate = 0): number {
  const afterDef = mitigate(hit, defense);
  const dr = Number.isFinite(jianShangRate) ? Math.min(0.9, Math.max(-1, jianShangRate)) : 0;
  if (dr === 0) return afterDef;
  return Math.max(1, Math.round(afterDef * (1 - dr)));
}

/** 下发到客户端的战斗属性（net_minAttack=1 / net_defense=2 / net_maxAttack=3）。 */
export function combatAttrsOf(p: PlayerRecord): Array<{ key: number; value: string }> {
  const c = combatStatsOf(p);
  return [
    { key: 1, value: String(c.minAtk) },
    { key: 3, value: String(c.maxAtk) },
    { key: 2, value: String(c.defense) },
  ];
}

/** Batch27E BG-011：升星秩序/混乱汇总（已穿当前页实时重算，无存档结构变更）。
 *  客户端 MagicManager.showStartUpAttr：对 EquipsData.starUpgradeAttr 命名的属性，
 *  按实例 star(it1)/starProgress(it2) 在 EquipsStarUpData 查 starUpgrade_type<equipMainType>
 *  取值展示（星0进度0 返回空串=0）。服务端 71 已落 star/starProgress，故按同一查表进面板：
 *  zhiXuVal→508、hunLuanVal→507（NetAttConst 键映射；AttrDlg 对两键 /1e4 再 ×100 显示%）。
 *  只展示进面板，不进任何伤害公式（与套装 zhiXu/hunLuan 登记口径一致，不碰 Boss 伤害）。 */
interface StarBonus { zhiXuVal: number; hunLuanVal: number }
let starRowsCache: Array<{ star: number; progress: number; byType: Map<number, number> }> | null = null;
function starRows(): Array<{ star: number; progress: number; byType: Map<number, number> }> {
  if (starRowsCache) return starRowsCache;
  const rows: Array<{ star: number; progress: number; byType: Map<number, number> }> = [];
  try {
    const lines = readFileSync(new URL('../../../../data/config/EquipsStarUpData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    const head = lines[0].split(SEP).map((h) => h.trim());
    const idx = new Map(head.map((h, i) => [h, i] as const));
    const col = (c: string[], name: string) => (idx.has(name) ? (c[idx.get(name)!] ?? '') : '');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const byType = new Map<number, number>();
      for (let t = 1; t <= 28; t++) {
        const v = Number(col(c, 'starUpgrade_type' + t));
        if (Number.isFinite(v)) byType.set(t, v);
      }
      rows.push({ star: Number(col(c, 'star')) || 0, progress: Number(col(c, 'starProgress')) || 0, byType });
    }
  } catch { /* 缺表（CI 干净树）⇒ 空表，零加成 */ }
  starRowsCache = rows;
  return rows;
}

export function starBonusOf(p: PlayerRecord | null | undefined): StarBonus {
  const out: StarBonus = { zhiXuVal: 0, hunLuanVal: 0 };
  if (!p) return out;
  const bags = equipUseBagsOf(p);
  const rows = starRows();
  if (!rows.length) return out;
  for (const it of p.items ?? []) {
    if (!bags.has(Number(it.bag))) continue;
    const def = lookupEquip(String(it.tempId ?? ''));
    if (!def) continue;
    const attr = String(def.starUpgradeAttr ?? '').trim();
    if (attr !== 'zhiXuVal' && attr !== 'hunLuanVal') continue;
    const star = Number((it as { star?: number }).star ?? 0) || 0;
    const prog = Number((it as { starProgress?: number }).starProgress ?? 0) || 0;
    if (star === 0 && prog === 0) continue;
    const row = rows.find((r) => r.star === star && r.progress === prog);
    const v = row?.byType.get(def.equipMainType) ?? 0;
    if (!Number.isFinite(v) || v === 0) continue;
    if (attr === 'zhiXuVal') out.zhiXuVal += v; else out.hunLuanVal += v;
  }
  return out;
}

/** 官服全量战斗属性快照（S2C_11 34 键，登录/Buff 变化/拾取时同步，对齐 20261124-s1）。 */
export function fullCombatAttrsOf(
  p: PlayerRecord,
  curHp: number,
  curMp: number,
  maxHp: number,
  maxMp: number,
  equipLv: number,
  stren: { atk: number; mag: number } = { atk: 0, mag: 0 },
  buffBaoJiRate = 0,
  buffBonus?: Partial<BuffStatBonus>,
): Array<{ key: number; value: string }> {
  const c = combatStatsOf(p);
  // 20T：名望属性（0 时不改任何既有键值，回放/旧档帧逐字不变）
  const fam = fameAttrOf(p);
  const fameOn = fameActive(fam);
  const tb = talentBonusOf(p);
  const bb = buffBonus;
  // Batch26F TC-026：公会 Buff 率与天赋/技能 Buff 同口径进面板（mingZhong/baoJi 直接相加）。
  const glb = guildLongBuffBonus(p);
  const gub = guildUltBuffBonus(p);
  const guildBaoJi = glb.baoJiRate + gub.baoJiRate;
  const guildMingZhong = glb.mingZhongRate + gub.mingZhongRate;
  // Batch27C BG-003：套装 baoJiRate 进暴击率面板（与施法 critRate 同源，见 combat_scene 对 cs.suitCritRate 的并入）。
  const suitBFull = equipSetBonusOf(p);
  const totalBaoJi = tb.baoJiRate + (Number(buffBaoJiRate) || 0) + (bb?.baoJiRate ?? 0) + guildBaoJi + suitBFull.baoJiRate;
  const totalGeDang = tb.geDangRate + (bb?.geDangRate ?? 0) + suitBFull.geDangRate;
  const totalShanDuo = (fameOn ? fam.shanDuo / 100 : 0) + tb.shanDuoRate + (bb?.shanDuoRate ?? 0);
  const totalMingZhong = (fameOn ? fam.mingZhong / 100 : 0) + tb.mingZhongRate + (bb?.mingZhongRate ?? 0) + guildMingZhong;
  const totalJingZhun = tb.jingZhunRate + (bb?.jingZhunRate ?? 0);
  const totalJiSu = tb.jiSuRate + (bb?.jiSuRate ?? 0) + suitBFull.jiSuRate;
  const totalZengShang = racePassiveOf(p.race, 'zengShangRate') + tb.zengShangRate + (bb?.zengShangRate ?? 0) + suitBFull.zengShangRate;
  const citaoPanel = bsCitaoBonusOf(p);
  const forgePanel = forgeBonusOf(p);
  const totalJianShang = racePassiveOf(p.race, 'jianShangRate') + tb.jianShangRate + (bb?.jianShangRate ?? 0) + citaoPanel.jianShangRate;
  const totalDefense = (bb?.defenseFlat || bb?.defenseRate)
    ? Math.round((c.defense + (bb?.defenseFlat ?? 0)) * (1 + (bb?.defenseRate ?? 0)))
    : c.defense;
  const fd = fourDimOf(p);
  return [
    { key: 1, value: String(c.minAtk) },
    { key: 2, value: String(totalDefense) },
    { key: 3, value: String(c.maxAtk) },
    { key: 4, value: totalGeDang ? String(totalGeDang) : '0.0' },
    // batch40：5/6/7/8 是**耐力/力量/敏捷/智力**四维 = 职业基础 + 已穿装备 specificAttr 累加
    //   + 强化/名望/套装/洗练既有通道（统一由 progress.fourDimOf 计算，不再写死 lv16 法师 199/31/18/123）。
    //   官服样本：圣骑士 lv7 167/163/88/88；法师 lv16 199/31/18/123、lv17 199/31/18/124。
    //   其余 8 职业无样本，fourDimBaseOf 返回占位常量（见 core/attrmodel.ts 头注）。
    { key: 5, value: String(fd.naiLi) },
    { key: 6, value: String(fd.liLiang) },
    { key: 7, value: String(fd.minJie) },
    { key: 8, value: String(fd.zhiLi) },
    { key: 9, value: totalBaoJi ? String(totalBaoJi) : '0.0' },
    { key: 10, value: tb.zhaoJiaRate ? String(tb.zhaoJiaRate) : '0.0' },
    { key: 11, value: totalJingZhun ? String(totalJingZhun) : '0.0' },
    { key: 12, value: totalJiSu ? String(totalJiSu) : '0.0' },
    { key: 13, value: totalMingZhong ? String(totalMingZhong) : '0.0' },
    { key: 14, value: totalShanDuo ? String(totalShanDuo) : '0.0' },
    { key: 15, value: tb.quanNengRate ? String(tb.quanNengRate) : '0.0' },
    ...((fameOn || tb.attackStren || c.guildAtkVal || (c.atkValFromSets ?? 0) || (c.atkValFromCitao ?? 0) || citaoPanel.attackStrenRate || citaoPanel.attackStrenVal || forgePanel.attackStrenVal || forgePanel.attackStrenRate) ? [{ key: 16, value: String(Math.round((stren.atk + (fameOn ? fam.attackStren : 0) + tb.attackStren + (c.guildAtkVal ?? 0) + suitBFull.attackStrenVal + citaoPanel.attackStrenVal + forgePanel.attackStrenVal) * (1 + (c.guildAtkRate ?? 0)) * (1 + gongmingBonusOf(p).attackStrenRate) * (1 + citaoPanel.attackStrenRate) * (1 + forgePanel.attackStrenRate))) }] : []),
    { key: 17, value: String(Math.round((stren.mag + (fameOn ? fam.magicStren : 0) + tb.magicStren + (c.guildAtkVal ?? 0) + suitBFull.magicStrenVal + citaoPanel.magicStrenVal + forgePanel.magicStrenVal) * (1 + (c.guildAtkRate ?? 0)) * (1 + gongmingBonusOf(p).magicStrenRate) * (1 + citaoPanel.magicStrenRate) * (1 + forgePanel.magicStrenRate))) },
    { key: 18, value: String(maxHp) },
    // 种族被动（RaceSkillData）：人类 zengShangRate=0.02 / jianShangRate=0.005。
    // 官服 lv16 法师 S2C_3 实测 28=0.0259 / 29=0.0079；差值来自装备 appAttr（见文件头说明）。
    // key 20 是 net_renXing（人形加成，另一套系统），RaceSkillData 里没有这个属性名 ⇒ 保持 0。
    { key: 20, value: tb.renXingRate ? String(tb.renXingRate) : '0.0' },
    { key: 23, value: String(maxMp) },
    { key: 24, value: String(curHp) },
    { key: 25, value: String(curMp) },
    // r357 Batch 15A：net_speed(32)。官服 4 段 S2C_3 实测恒为 30.0；旧值 40 是本地设计值，
    // 客户端 Thing.doAction 用「像素距离 / (net_speed/100)」算移动时长 ⇒ 我方比官服快 33%。
    { key: 26, value: '3.0' },
    { key: 28, value: String(totalZengShang) },
    { key: 29, value: String(totalJianShang) },
    { key: 30, value: '0.0' },
    { key: 32, value: '30.0' },
    { key: 33, value: '0.0' },
    { key: 50, value: '0' },
    // Batch27E BG-011：升星秩序/混乱进面板键 507(hunLuanVal)/508(zhiXuVal)，
    // 数值 = 已穿当前页各件按 equipMainType 查 EquipsStarUpData.star.★（见 starBonusOf）。
    { key: 507, value: String(starBonusOf(p).hunLuanVal) },
    { key: 508, value: String(starBonusOf(p).zhiXuVal) },
    { key: 3016, value: String(equipLv) },
    { key: 3017, value: String(equipLv) },
    { key: 3023, value: '0' },
    { key: 3024, value: '0' },
    { key: 100026, value: '0.0' },
  ];
}