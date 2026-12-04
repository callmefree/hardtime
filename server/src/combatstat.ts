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
import { getEquip } from './modules/shared/equips.ts';
import { statsOf } from './core/progress.ts';
import { strenBonus } from './modules/shared/strengthen.ts';
import type { PlayerRecord } from './core/store.ts';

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
  // r322 Stage 1（D6/P0-5）：强化加成同样只算当前装备页（与上面装备循环同一份 bag 集合）
  const stren = strenBonus(p.strengLvs ?? {}, [...bags]);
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
    // 攻击：本轮**仍只读配置表**（D1=B，实例攻击不参与，见文件头）。
    let atkTouched = false;
    for (const pair of def.mainAttr ?? []) {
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
  const base = s.attack + stren.atk;
  const ovDef = Number((p as { statOverride?: { defense?: number } }).statOverride?.defense);
  // r321 Stage 2：测试钩子 —— GM setatk 把攻击钉到指定值（多 Boss 副本验收要一刀秒，否则上百刀才清图）。
  // 只有显式写过 statOverride.attack 才生效，默认 undefined ⇒ 产品伤害公式与官服对拍口径完全不变。
  const ovAtk = Number((p as { statOverride?: { attack?: number } }).statOverride?.attack);
  if (Number.isFinite(ovAtk) && ovAtk > 0) {
    return {
      minAtk: ovAtk, maxAtk: ovAtk,
      defense: Number.isFinite(ovDef) && ovDef > 0 ? ovDef : s.defense + eqDef,
      equips, eqAtkMin, eqAtkMax, eqDef,
    };
  }
  return {
    minAtk: base + eqAtkMin,
    maxAtk: base + Math.max(eqAtkMax, eqAtkMin),
    defense: Number.isFinite(ovDef) && ovDef > 0 ? ovDef : s.defense + eqDef,
    equips,
    eqAtkMin,
    eqAtkMax,
    eqDef,
  };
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

/** 下发到客户端的战斗属性（net_minAttack=1 / net_defense=2 / net_maxAttack=3）。 */
export function combatAttrsOf(p: PlayerRecord): Array<{ key: number; value: string }> {
  const c = combatStatsOf(p);
  return [
    { key: 1, value: String(c.minAtk) },
    { key: 3, value: String(c.maxAtk) },
    { key: 2, value: String(c.defense) },
  ];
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
): Array<{ key: number; value: string }> {
  const c = combatStatsOf(p);
  return [
    { key: 1, value: String(c.minAtk) },
    { key: 2, value: String(c.defense) },
    { key: 3, value: String(c.maxAtk) },
    { key: 4, value: '0.0' },
    { key: 5, value: String(19 + p.lv * 10) },
    { key: 6, value: String(15 + p.lv) },
    { key: 7, value: String(10 + Math.floor(p.lv / 2)) },
    { key: 8, value: String(20 + p.lv * 6) },
    { key: 9, value: '0.0' },
    { key: 10, value: '0.0' },
    { key: 11, value: '0.0' },
    { key: 12, value: '0.0' },
    { key: 13, value: '0.0' },
    { key: 14, value: '0.0' },
    { key: 15, value: '0.0' },
    { key: 17, value: String(stren.mag) },
    { key: 18, value: String(maxHp) },
    { key: 20, value: '0.0' },
    { key: 23, value: String(maxMp) },
    { key: 24, value: String(curHp) },
    { key: 25, value: String(curMp) },
    { key: 26, value: '3.0' },
    { key: 28, value: '0.0' },
    { key: 29, value: '0.0' },
    { key: 30, value: '0.0' },
    { key: 32, value: '40' },
    { key: 33, value: '0.0' },
    { key: 50, value: '0' },
    { key: 507, value: '0' },
    { key: 508, value: '0' },
    { key: 3016, value: String(equipLv) },
    { key: 3017, value: String(equipLv) },
    { key: 3023, value: '0' },
    { key: 3024, value: '0' },
    { key: 100026, value: '0.0' },
  ];
}
