/** r363 Batch 18D：创角按官方 `CreatePlayerData` 落地（新兵套装 + 官方皮肤）。
 *
 * 官方证据（b17c/b17b 诊断 + captures/official/20261206-0015-newbie-pal）：
 *  · CreatePlayerData 每个 (种族, 性别) 一行，含 10 个职业的 `equip_<vocation>` 初始装备与 `<vocation>Res` 皮肤；
 *    圣骑士（vocation=6）行 = `F01000001,0;F01000022,5;F01000027,10`（槽位 0 主手 / 5 衣服 / 10 裤子）。
 *  · 官服 S2C_8 `weidu=3` 是**已穿页**（12 件，槽位唯一），`weidu=4` 才是装备背包（有重复 tempId）；
 *    S2C_24 每份抓包都带 `{20029:'3'}` ⇒ 客户端 `usingEquipIndex=3` 渲染第 3 页。
 *  · 官服 S2C_1 `piFuId=PFID00094`（圣骑士）/ `PFID00067`（法师）= PiFuAdvenData 里默认皮肤行的 trueId，
 *    默认皮肤 = PiFuData `type=1`（客户端 SkinType.Default）且 job/race 严格匹配；圣骑士 = PiFuData PFID0033。
 *
 * 因此创角必须：装备直接进已穿页（bag=3）并把 equipUse 置 3，皮肤写进 waiGuan.using['2']。
 * 老角色不迁移（只在 create 时调用一次）。
 */
import { configRows, cfgInt, cfgStr } from './configtable.ts';
import { rollEquipInstance } from './equiprandom.ts';
import { fgEnsureInitialForge } from '../modules/shared/equip/forgeinitial.ts';
import type { PlayerRecord } from './store.ts';

/** CreatePlayerData 的职业列后缀（列序 = vocation 1..10，与 EquipsData.needVocation/PiFuData.job 一致）。 */
const VOC_COL = [
  'zhanshi', 'fashi', 'mushi', 'daozei', 'lieren',
  'shengqi', 'saman', 'emolieshou', 'deluyi', 'shushi',
] as const;

/** 官服已穿页 = 客户端 ItemIndex.bodyEquip2(3)（抓包 weidu=3 槽位唯一）。 */
export const WORN_BAG = 3;

export interface StarterEquip {
  tempId: string;
  /** 客户端已穿页槽位（0 主手 / 5 衣服 / 10 裤子 …）。 */
  slot: number;
}

export interface CreatePlayerPlan {
  /** 皮肤 id（PiFuData.id，如 PFID0033）；空串表示该 (种族, 职业) 无官方默认皮肤。 */
  skinId: string;
  /** 官方 equip_<vocation> 的初始装备（按表序）。 */
  equips: StarterEquip[];
  mapId: string;
  x: number;
  y: number;
}

/** 取 (种族, 性别) 行：CreatePlayerData 的 type 列是种族、sex 列是性别；缺行回落到同种族第一行。 */
function rowOf(race: number, sex: number) {
  const rows = configRows('CreatePlayerData');
  if (!rows.length) return undefined;
  return rows.find((r) => cfgInt(r, 'type', 0) === race && cfgInt(r, 'sex', -1) === sex)
    ?? rows.find((r) => cfgInt(r, 'type', 0) === race)
    ?? rows[0];
}

/** 解析 `F01000001,0;F01000022,5` → [{tempId,slot}]；格式异常的行跳过。 */
export function parseEquipList(raw: string): StarterEquip[] {
  const out: StarterEquip[] = [];
  for (const part of String(raw ?? '').split(';')) {
    const [tempId, slotRaw] = part.split(',');
    const id = String(tempId ?? '').trim();
    if (!id) continue;
    const slot = Number(String(slotRaw ?? '').trim());
    out.push({ tempId: id, slot: Number.isFinite(slot) && slot >= 0 ? Math.trunc(slot) : 0 });
  }
  return out;
}

/** PiFuData 里的官方默认皮肤（客户端 SkinType.Default = type 1，job/race 严格匹配）；找不到回空串。 */
export function defaultSkinOf(race: number, vocation: number): string {
  const row = configRows('PiFuData').find((r) =>
    cfgInt(r, 'type', 0) === 1
    && cfgInt(r, 'job', 0) === vocation
    && cfgInt(r, 'race', 0) === race
    && cfgStr(r, 'ignore').trim() !== '1');
  return cfgStr(row, 'id');
}

/** PiFuData.id + lv → PiFuAdvenData.trueId（官服 S2C_1 piFuId 就是这个值）。 */
export function skinResIdOf(skinId: string, lv = 0): string {
  const id = String(skinId ?? '').trim();
  if (!id) return '';
  const row = configRows('PiFuAdvenData').find((r) => cfgStr(r, 'id') === id && cfgInt(r, 'lv', 0) === lv)
    ?? configRows('PiFuAdvenData').find((r) => cfgStr(r, 'id') === id);
  // 查不到就回空串：客户端 updateUserSkin 用 getData(PiFuAdvenData, piFuId) 反查，
  // 发 PiFuData.id 同样查不到，空串反而是客户端认的「没换皮肤」安全值。
  return cfgStr(row, 'trueId');
}

export function createPlayerPlan(race: number, sex: number, vocation: number): CreatePlayerPlan {
  const row = rowOf(race, sex);
  const col = VOC_COL[Math.max(1, Math.min(10, Number(vocation) || 1)) - 1];
  const equips = parseEquipList(cfgStr(row, 'equip_' + col));
  return {
    skinId: defaultSkinOf(race, vocation),
    equips,
    mapId: cfgStr(row, 'mapId', 'm1001'),
    x: cfgInt(row, 'x', 50),
    y: cfgInt(row, 'y', 29),
  };
}

/** 创角落地：新兵套装直接写进已穿页（bag=3），equipUse=3；返回落地件数与皮肤。 */
export function applyCreatePlayer(p: PlayerRecord): { equips: number; skinId: string } {
  const plan = createPlayerPlan(Number(p.race) || 1, Number(p.sex) || 0, Number(p.vocation) || 1);
  p.items = (p.items ?? []).filter((it) => Number(it.bag) !== WORN_BAG);
  plan.equips.forEach((e, i) => {
    const uuid = `new-${p.id}-${i}`;
    // r369 Batch 19E（P0，19B 根因①）：创角装备必须与**掉落走同一个掷点器**（rollEquipInstance）。
    //   官服证据（captures/official/20261206-0015-newbie-pal「与我相关」lv2 号）：创角自带的
    //   F01000001 新兵大剑本身就有实例属性 minAttackVal=11 / maxAttackVal=21（itemLv=1）。
    //   我方旧实现只写 tempId/bag/slot，而 EquipsData 里 random=1 的 4536 行 mainAttr_* **全空**
    //   ⇒ 只能落 combatstat 的设计兜底 3~7 ⇒ 玩家把创角大剑换上，攻击反从 12~20 掉到 8~17（19B §1）。
    //   等级口径：创角装备 itemLv=1（官服同模板 itemLv=1 的锚点就是 11/21）。
    //   注意：这里**不**上调 combatstat 的兜底数字，也不改 equiprandom 的曲线 —— 只把「掷」这一步补上。
    const rolled = rollEquipInstance(e.tempId, 1, uuid);
    const rec = {
      uuid, tempId: e.tempId, count: 1, bag: WORN_BAG, slot: e.slot,
      ...(rolled ? { itemLv: rolled.itemLv, random: rolled.random } : {}),
    };
    fgEnsureInitialForge(rec);
    p.items.push(rec);
  });
  (p as PlayerRecord & { equipUse?: number }).equipUse = WORN_BAG;
  return { equips: plan.equips.length, skinId: plan.skinId };
}
