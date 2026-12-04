/** 银行系统（BankDlg）：C2S 551 存取 / 552 页列表 / 553 解锁页 / 554 改名改图标 / 555 清空该页。
 *
 * 客户端语义（client-hot/BankDlg.ts、client-hot/BankEditDlg.ts = 线上 1.0.482 热更脚本）：
 *   - 只收装备：左列 `getNoBindItemsByItemType(Equip, pteEquipBag=4)`，右列 `d.bank=6` 也只画装备
 *     （ItemConst.ItemIndex: pBag=0 storage=1 bodyEquip1=2 bodyEquip2=3 pteEquipBag=4 foodBag=5 bank=6）。
 *   - 页容量：`bankLattice`（ConstantData 表里 =60）+ `addBankLattice` 逗号串的第 page 项。
 *     updateBank() 把道具按 **全局格子序号** 摆进 `e[item.currIndexY]`，再按
 *     `[前面所有页容量之和, +本页容量)` 切片，所以银行道具的 slot 必须是跨页连续序号。
 *   - 页名/图标由服务端下发：IntStr2Msg{intValue=页序, strValue=页名, strValue2=图标 id}；
 *     客户端 `yinHangIconCfg.filter(t=>t.id==a.strValue2)[0].tubId` 不判空，乱给图标 id 会崩，
 *     因此图标 id 必须落在 yinHangIconData 的 id 集合里（本服表里是 1..12 的字符串）。
 *   - 554 双向复用：C2S 554 = 改名/改图标（BankEditDlg 的 button_enter），S2C 554{intValue:0}
 *     = 通知客户端刷新页列表（BankDlg 的 `0==t && getPageData()`）。msgmap 里 554 没有 resp
 *     类型，所以回包走 `ctx.ack` 空帧、推送走 `proto.encodePush`（resp 缺失时回退 req 类型）。
 */
import { readFileSync } from 'node:fs';
import type { ItemRecord, PlayerRecord } from '../../core/store.ts';

/** 银行/仓库背包维度（ItemConst.ItemIndex.bank）。 */
export const BANK_BAG = 6;
/** 装备包维度（ItemIndex.pteEquipBag）：银行取出时落这里。 */
export const EQUIP_BAG = 4;
/** 普通背包维度（ItemIndex.pBag）。 */
export const ITEM_BAG = 0;

export interface BankPageDef {
  /** yinHangData.index（0 起），也是客户端页序 */
  index: number;
  /** 默认页名（银行1..银行6） */
  name: string;
  /** 默认图标 id（= yhId，命中 yinHangIconData） */
  iconId: string;
  /** 绑钻（10004）消耗，0 = 免费 */
  costGold: number;
  /** 道具消耗 id（如 I0020139 储物契约），'' = 无 */
  costItemId: string;
  costItemCount: number;
}

function readTable(name: string): string[][] {
  // 表是 CRLF：先把 \r\n 归一，否则每行最后一列会带 \r（图标 id 变成 "1\r" 就匹配不上配置）
  const text = readFileSync(new URL(`../../../data/config/${name}`, import.meta.url).pathname, 'utf8').replace(/\r\n/g, '\n');
  return text.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`'));
}

/** ConstantData 的整型常量（`key`value` 两列文本）。 */
function constInt(key: string, fallback: number): number {
  try {
    for (const r of readTable('ConstantData.txt')) {
      if (r[0] === key) {
        const n = Number(r[1]);
        if (Number.isFinite(n)) return n;
      }
    }
  } catch { /* 配置缺失时退回调用方默认值 */ }
  return fallback;
}

let pagesCache: BankPageDef[] | null = null;

/** yinHangData.txt：yhId ` itemId(array) ` type ` itemName ` index ` name ` tubId
 *  type -1 免费 / 0 绑钻（itemId = "10004,数量"） / 1 道具（itemId = "道具id,数量"）。 */
export function bankPages(): BankPageDef[] {
  if (pagesCache) return pagesCache;
  const rows = readTable('yinHangData.txt');
  const out: BankPageDef[] = [];
  rows.forEach((r, i) => {
    const index = Number(r[4] ?? i);
    if (!Number.isFinite(index)) return;
    const idType = Number(r[2] ?? -1);
    const [costId, costNum] = String(r[1] ?? '').split(',');
    out.push({
      index,
      name: r[5] || `银行${index + 1}`,
      // 图标 id 取 yhId（= yinHangIconData.id），tubId 那列只是图片名后缀
      iconId: r[0] || r[6] || String(index + 1),
      costGold: idType === 0 ? Number(costNum || 0) : 0,
      costItemId: idType === 1 ? (costId || '') : '',
      costItemCount: idType === 1 ? Number(costNum || 0) : 0,
    });
  });
  out.sort((a, b) => a.index - b.index);
  pagesCache = out;
  return out;
}

let iconCache: Set<string> | null = null;

/** yinHangIconData.txt 的 id 集合（客户端 filter 不判空，只认这些值）。 */
export function bankIconIds(): Set<string> {
  if (iconCache) return iconCache;
  iconCache = new Set(readTable('yinHangIconData.txt').map((r) => String(r[0] ?? '')).filter(Boolean));
  return iconCache;
}

/** 基础页容量：ConstantData.bankLattice（本服表里 60）。 */
export function bankLattice(): number {
  return constInt('bankLattice', 60);
}

/** 扩页容量：ConstantData.addBankLattice 是逗号串，缺表时按 0 处理（= 每页等宽）。 */
let addCache: number[] | null = null;
function addLattice(): number[] {
  if (addCache) return addCache;
  addCache = [];
  try {
    for (const r of readTable('ConstantData.txt')) {
      if (r[0] !== 'addBankLattice') continue;
      addCache = String(r[1] ?? '').split(',').map((v) => Number(v) || 0);
      break;
    }
  } catch { /* 同上 */ }
  return addCache;
}

/** 第 page 页的格子数。 */
export function pageCapacity(page: number): number {
  return bankLattice() + (addLattice()[page] ?? 0);
}

/** 第 page 页第一格在全局序号里的起点。 */
export function pageStart(page: number): number {
  let start = 0;
  for (let i = 0; i < page; i++) start += pageCapacity(i);
  return start;
}

export interface BankPageState { name: string; iconId: string }
export interface BankState { unlocked: number; pages: BankPageState[] }

/** 存档里的银行状态（缺省 = 1 页，页名/图标取配置默认值）。 */
export function bankStateOf(p: PlayerRecord): BankState {
  const defs = bankPages();
  const st = p.bank;
  const unlocked = Math.min(Math.max(Number(st?.unlocked ?? 1) || 1, 1), Math.max(defs.length, 1));
  const pages: BankPageState[] = [];
  for (let i = 0; i < unlocked; i++) {
    const saved = st?.pages?.[i];
    pages.push({ name: saved?.name || defs[i]?.name || `银行${i + 1}`, iconId: saved?.iconId || defs[i]?.iconId || String(i + 1) });
  }
  return { unlocked, pages };
}

/** 写入存档：只落已解锁页的页名/图标（未解锁页解锁时取 yinHangData 的默认值）。 */
export function setBankState(p: PlayerRecord, st: BankState): void {
  p.bank = { unlocked: st.unlocked, pages: st.pages.map((pg) => ({ name: pg.name, iconId: pg.iconId })) };
}

/** 552 的页列表载荷：只回已解锁页，客户端自己补「锁着的那一页」占位。 */
export function bankTabList(p: PlayerRecord): Array<{ intValue: number; strValue: string; strValue2: string }> {
  return bankStateOf(p).pages.map((pg, i) => ({ intValue: i, strValue: pg.name, strValue2: pg.iconId }));
}

function itemsOfBag(p: PlayerRecord, bag: number): ItemRecord[] {
  return (p.items ?? []).filter((it) => (it.bag ?? 0) === bag);
}

/** 指定背包里第一个空格子序号；满了返回 -1。 */
export function freeSlotInBag(p: PlayerRecord, bag: number, cap: number): number {
  const used = new Set(itemsOfBag(p, bag).map((it) => it.slot ?? 0));
  for (let i = 0; i < cap; i++) if (!used.has(i)) return i;
  return -1;
}

/** 第 page 页里第一个空格子（全局序号）；满了返回 -1。 */
export function freeSlotInPage(p: PlayerRecord, page: number): number {
  const start = pageStart(page);
  const cap = pageCapacity(page);
  const used = new Set(itemsOfBag(p, BANK_BAG).map((it) => it.slot ?? 0));
  for (let i = start; i < start + cap; i++) if (!used.has(i)) return i;
  return -1;
}

export type MoveResult =
  | { ok: true; item: ItemRecord; fromBag: number; fromSlot: number; toBag: number; toSlot: number }
  | { ok: false; reason: string };

/** 存入：背包 → 银行第 page 页。只接受装备（客户端列表也只列装备）。 */
export function depositToBank(p: PlayerRecord, itemUuid: string, page: number): MoveResult {
  const st = bankStateOf(p);
  if (!Number.isFinite(page) || page < 0 || page >= st.unlocked) return { ok: false, reason: `页 ${page} 未解锁` };
  const it = (p.items ?? []).find((x) => x.uuid === itemUuid);
  if (!it) return { ok: false, reason: `道具不存在 ${itemUuid}` };
  const fromBag = it.bag ?? 0;
  if (fromBag === BANK_BAG) return { ok: false, reason: '道具已在银行' };
  const toSlot = freeSlotInPage(p, page);
  if (toSlot < 0) return { ok: false, reason: `第 ${page} 页已满` };
  const fromSlot = it.slot ?? 0;
  it.bag = BANK_BAG;
  it.slot = toSlot;
  return { ok: true, item: it, fromBag, fromSlot, toBag: BANK_BAG, toSlot };
}

/** 取出：银行 → 装备包（装备）/ 主背包（其它），优先回到背包里第一个空格。 */
export function withdrawFromBank(p: PlayerRecord, itemUuid: string, itemCap = 320): MoveResult {
  const it = (p.items ?? []).find((x) => x.uuid === itemUuid);
  if (!it) return { ok: false, reason: `道具不存在 ${itemUuid}` };
  const fromBag = it.bag ?? 0;
  if (fromBag !== BANK_BAG) return { ok: false, reason: '道具不在银行' };
  const toBag = String(it.tempId).startsWith('I') ? ITEM_BAG : EQUIP_BAG;
  const toSlot = freeSlotInBag(p, toBag, itemCap);
  if (toSlot < 0) return { ok: false, reason: `背包 ${toBag} 已满` };
  const fromSlot = it.slot ?? 0;
  it.bag = toBag;
  it.slot = toSlot;
  return { ok: true, item: it, fromBag, fromSlot, toBag, toSlot };
}

/** 555：把第 page 页里的道具全部搬回背包；返回实际搬走的道具（空数组 = 该页本来就空）。 */
export function clearBankPage(p: PlayerRecord, page: number, itemCap = 320): { moved: Array<{ item: ItemRecord; fromSlot: number }>; blocked: ItemRecord[] } {
  const start = pageStart(page);
  const cap = pageCapacity(page);
  const moved: Array<{ item: ItemRecord; fromSlot: number }> = [];
  const blocked: ItemRecord[] = [];
  for (const it of itemsOfBag(p, BANK_BAG)) {
    const slot = it.slot ?? 0;
    if (slot < start || slot >= start + cap) continue;
    const toBag = String(it.tempId).startsWith('I') ? ITEM_BAG : EQUIP_BAG;
    const toSlot = freeSlotInBag(p, toBag, itemCap);
    if (toSlot < 0) { blocked.push(it); continue; }
    it.bag = toBag;
    it.slot = toSlot;
    moved.push({ item: it, fromSlot: slot });
  }
  return { moved, blocked };
}

/**
 * 位移帧（S2C_10 ItemsChangeResp）：delList 旧位置 + addList 新位置。
 * 与装备穿脱（C2S_51/52）同一套写法——客户端的 add 分支直接
 * `itemsInfo[currIndexX][currIndexY]=item`，比 uplist 的 tar 分支少一次推断。
 */
export function moveFrame(it: ItemRecord, fromBag: number, fromSlot: number) {
  const toBag = it.bag ?? 0;
  const toSlot = it.slot ?? 0;
  return {
    addList: [{
      tempId: it.tempId, uuid: it.uuid, count: it.count,
      createTime: String(Date.now()),
      currIndexX: toBag, currIndexY: toSlot,
      tarIndexX: toBag, tarIndexY: toSlot,
      isBind: 1, isLock: 0,
    }],
    delList: [{ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: fromBag, currIndexY: fromSlot }],
    uptList: [],
    operate: 1,
  };
}
