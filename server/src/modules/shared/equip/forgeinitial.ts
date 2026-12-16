// batch55：挑战装备首次精造属性补齐（官服口径 = 掉落/获取自带随机精造属性）。
// 证据：RuleData jingzao + 官服抓包 S2C_202 LootAllocationList / S2C_10 掉落帧 8/8 件带 forgeAttr；
// 621/631/1471 去重 2888 件挑战装备 100% 带非空 forgeAttr（蓝 3 条/紫 4 条，lucky=0 stone=0）。
// 客户端 EquipTipsBodyView 只在 forgeAttr 非空时显示精造区/锤子，SelExtendEquipDlg.getCanUpgradeEquip1
// 也只列出 onGetJingZaoAttStr 非空且 cfg.jingZao 的装备 ⇒ 必须有初始属性才能进入首次精造闭环。
import { getEquip } from './equips.ts';
import { fgInitialForge, type ForgeAttr } from '../../blacksmith/forge.ts';

export interface ForgeInitialCarrier {
  uuid?: string;
  tempId: string;
  itemLv?: number;
  forgeAttr?: ForgeAttr[];
  forgeScore?: number[];
  lucky?: number;
  stone?: number;
}

/** 可精造装备（EquipsData.jingZao=1 且品质>=2）缺 forgeAttr 时按 uuid 确定性补齐首次精造属性。
 *  已有 forgeAttr 的装备绝不覆盖（玩家 61 保存/69 重置后的属性保持不变）。返回是否发生补齐。 */
export function fgEnsureInitialForge(it: ForgeInitialCarrier): boolean {
  const cfg = getEquip(it.tempId);
  if (!cfg || cfg.jingZao !== 1 || (cfg.quality ?? 0) < 2) return false;
  if (it.forgeAttr && it.forgeAttr.length) return false;
  const rolled = fgInitialForge(cfg, it, String(it.uuid || it.tempId || ''));
  if (!rolled || !rolled.attrs.length) return false;
  it.forgeAttr = rolled.attrs;
  it.forgeScore = rolled.score;
  it.lucky = Number(it.lucky ?? 0) || 0;
  it.stone = Number(it.stone ?? 0) || 0;
  return true;
}

/** 登录时对角色全部物品做一次存量补齐；返回补齐件数。 */
export function fgEnsurePlayerInitialForge(p: { items?: ForgeInitialCarrier[] }): number {
  let n = 0;
  for (const it of p.items ?? []) {
    if (it && it.tempId && fgEnsureInitialForge(it)) n++;
  }
  return n;
}
