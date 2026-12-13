// 第 225 轮 Phase-1：背包格子号（slot）分配 + S2C_10 增量帧坐标口径。
//
// 客户端真相（client-hot/ItemManager.ts 反混淆原文）：
//   initItemInfo: itemsInfo[weidu] = new Array(getCountByIndexX(weidu))，只渲染 [0, cap)。
//   changeItemInfo 的 uptList 分支里 null != o.tarIndexX 恒真（gamepb 静态模块把 tarIndexX 默认成 0），
//   所以「不带 tar 字段」的存量更新会被当成「移动到 (0,0)」并把原格 itemsInfo[curr]=null → 道具消失。
//   ⇒ 任何数量/属性变化都必须显式带 tarIndexX/tarIndexY，且等于自身 curr 坐标（走原地 count/lock/attr 分支）。
//
// 分配纪律：slot 只能取同背包里没被占用的下标；件数超容量时续排在已用最大下标之后（客户端看不见，
// 但至少不覆盖别人的格子）。绝不按 p.items.length 或 filter().length 当下标（那是稠密序号，不是格子号）。
import { BAG_SLOT_CAP } from './savefix.ts';
import { getItem } from './items.ts';

export interface BagItemLike { bag?: number; slot?: number; uuid?: string; tempId?: string; count?: number }

/** 第244轮：下发层维度归一。客户端详情数量/使用/自动进食都按 itemCfg.packageType 查 itemsInfo[packageType]，食物 packageType=5 对应 foodBag 维度；但历史存档所有 I 前缀道具都存 bag=0，S2C_8 按下发 weidu=0，导致 itemsInfo[5] 永远查不到食物（烟熏狼肉显示拥有数量0）。存档不改（零迁移），只在这一层归一到 packageType=5。items.ts 只 import fs、不回引，循环依赖安全。
 * Batch29D BG-015：符文（ItemData packageType=9，ItemConst runePackage=9）同型归一——
 * 存量 IFW 行存档 bag=0 时下发归 9 号包（FuwenPackageDlg 只读 getItemsByItemType(0,9)），
 * 新入包由 pushBag0 按 packageType 分流写 bag=9。仅 packageType 维度归一，不动存档 bag 值本身。 */
export function effectiveBag(it: BagItemLike): number {
  const pt = getItem(it.tempId ?? '')?.packageType;
  if (pt === 5) return 5;
  if (pt === 9) return 9;
  return it.bag ?? 0;
}

/** 入包维度：按 ItemData.packageType 分流（5→foodBag、9→runePackage，其余 I/数字道具→0 号包）。
 *  pushBag0 一处收口，抽奖/邮件/任务/活动发奖等所有走 addItemToBag→pushBag0 的入口同口径。 */
export function grantBagOf(tempId: string): number {
  const pt = getItem(tempId)?.packageType;
  if (pt === 5) return 5;
  if (pt === 9) return 9;
  return 0;
}

export function bagCap(bag: number): number {
  const cap = BAG_SLOT_CAP[bag];
  return typeof cap === 'number' && cap > 0 ? cap : 400;
}

/** 同背包里最小的空位；容量满了就续排在已用最大下标之后（保证唯一）。
 *  Batch29D：占位统计按 effectiveBag——存量行 bag=0 的 IFW/食物已归一到 9/5 号包占格，
 *  新件在目标包取空位时不得复用其已占格位（迁移脚本同写 bag=9 后两口径一致；未迁移存量靠此句兜底）。 */
export function firstFreeSlot(items: BagItemLike[], bag: number): number {
  const cap = bagCap(bag);
  const used = new Set<number>();
  let max = -1;
  for (const it of items) {
    if (effectiveBag(it) !== bag) continue;
    const s = it.slot;
    if (typeof s === 'number' && s >= 0) { used.add(s); if (s > max) max = s; }
  }
  for (let i = 0; i < cap; i++) if (!used.has(i)) return i;
  return max + 1;
}

/** 登录全量下发用：items 顺序 → 客户端格子号。容量内唯一，越界续排（不覆盖可见格）。 */
export function slotViewOf(items: BagItemLike[], bag: number): number[] {
  const cap = bagCap(bag);
  const used = new Set<number>();
  const out: number[] = new Array(items.length).fill(-1);
  for (let i = 0; i < items.length; i++) {
    const s = items[i].slot;
    if (typeof s === 'number' && s >= 0 && s < cap && !used.has(s)) { used.add(s); out[i] = s; }
  }
  let cursor = 0;
  let extra = cap;
  for (let i = 0; i < items.length; i++) {
    if (out[i] >= 0) continue;
    while (cursor < cap && used.has(cursor)) cursor++;
    if (cursor < cap) { used.add(cursor); out[i] = cursor; }
    else out[i] = extra++;
  }
  return out;
}

/** S2C_10 条目：坐标取存档真值，tar 显式等于 curr（否则客户端把更新当移动）。 */
export function itemEntry(it: BagItemLike, patch?: Record<string, unknown>): Record<string, unknown> {
  // 第244轮：用 effectiveBag 而非存档 bag，食物下发到 weidu=5（客户端查询维度）。
  const bag = effectiveBag(it);
  const slot = typeof it.slot === 'number' && it.slot >= 0 ? it.slot : 0;
  const base: Record<string, unknown> = {
    tempId: it.tempId, uuid: it.uuid, count: it.count,
    currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot,
  };
  return Object.assign(base, patch ?? {});
}
