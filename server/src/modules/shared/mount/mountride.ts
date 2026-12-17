import { addDiamondSpent } from '../../../core/spend.ts';
/** 坐骑骑乘族（第 142 轮）：685 使用坐骑道具激活 / 686 上骑 / 687 下骑 / 688 坐骑进阶。
 *
 * 客户端契约（client-hot 逐条读过）：
 *   MountTipDlg.button_sure      → `C2S_685{str: mountItem.tempId}`，监听 S2C_685（onActiveMount 只判 code）
 *   MountTipDlg.button_upGrade   → `C2S_688{str: mountItem.id}`，回调 IntStrMsg{strValue: 坐骑 id, intValue: 新等级}
 *   Thing 上骑 / 下骑            → `C2S_686` / `C2S_687`（无包体），回调 IdsMsg{strs:[实体 id]}，
 *                                  NetClient 的 netFun[686/687] 遍历 strs 调 D.instance.getThing(id).onRideMount()
 *   MountSystemDlg.onMountInfoMsg 读 682 的 mountIds（repeated IntStrMsg）与 canjihuoMountIds.strs
 *                                  （无可选链，canjihuoMountIds 必须存在）、timeMount（Str2Msg）
 *
 * 关键修正：682 的 mountIds 在热更表是 **repeated IntStrMsg{strValue: 坐骑 id, intValue: 等级}**，
 * 旧表（proto/gamepb.proto）才是 IdsMsg{strs}——之前两表都发 IdsMsg 对象，热更客户端
 * `for (const e of t) n.set(e.strValue, e)` 拿到空数组，等于「一匹坐骑都没有」。
 *
 * 诚实边界：
 *   ① 官方 MountPiFuData（坐骑进阶阶梯）未随配置导出，688 的成本用本行 zuoQiRepGet（10004,300）× 当前等级，
 *      等级上限 MR_MAX_LV = 10；10004 = 绑钻，本仓库用 p.gold 顶替（先例 server/src/guildult.ts:288）。
 *   ② 685 只区分永久坐骑（term=-1）与体验坐骑（term>0，全表只有 5000065 = 30 天），到期不在登录时清理。
 *   ③ 686/687 的广播范围 = 同 mapId 的在线连接（不做 AOI 视野精算）。
 */
import { allMounts, getMount, type MountDef } from './mounts.ts';
import type { PlayerRecord } from '../../../core/store.ts';

/** 坐骑等级上限（本地模型，见文件头诚实边界 ①） */
export const MR_MAX_LV = 10;
const DAY_MS = 86400000;

export interface MrCost { gold: number }

export function mrBagCount(p: PlayerRecord, tempId: string): number {
  return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

/** 扣道具（跨背包维度按件扣，扣空的记录直接移除）；不足时不动并返回 false */
export function mrConsume(p: PlayerRecord, tempId: string, count: number): boolean {
  if (count <= 0) return true;
  if (mrBagCount(p, tempId) < count) return false;
  let left = count;
  for (const it of p.items ?? []) {
    if (left <= 0) break;
    if (it.tempId !== tempId) continue;
    const take = Math.min(it.count, left);
    it.count -= take;
    left -= take;
  }
  p.items = (p.items ?? []).filter((i) => (i.count ?? 0) > 0);
  return true;
}

export function mountOwned(p: PlayerRecord, idRaw: string): boolean {
  return (p.mounts ?? []).includes(String(idRaw));
}

/** 坐骑等级：没拥有 = 0，拥有但没记过 = 1（首次激活即 1 级） */
export function mountLevelOf(p: PlayerRecord, idRaw: string): number {
  const id = String(idRaw);
  const lv = p.mountLvs?.[id];
  if (typeof lv === 'number' && Number.isFinite(lv) && lv > 0) return lv;
  return mountOwned(p, id) ? 1 : 0;
}

/** 682（热更表）的 mountIds：repeated IntStrMsg{strValue: 坐骑 id, intValue: 等级} */
export function mountRows(p: PlayerRecord): Array<{ strValue: string; intValue: number }> {
  return (p.mounts ?? []).map((id) => ({ strValue: String(id), intValue: mountLevelOf(p, id) }));
}

/** 682 的 canjihuoMountIds.strs：背包里有对应道具但还没激活的坐骑 id（客户端据此点红点） */
export function mountActivatableIds(p: PlayerRecord): string[] {
  const out: string[] = [];
  for (const d of allMounts()) {
    if (!d.tempId || mountOwned(p, d.id)) continue;
    if (mrBagCount(p, d.tempId) > 0) out.push(d.id);
  }
  return out;
}

/** 682 的 timeMount：体验坐骑到期时间戳（Str2Msg{strValue: 坐骑 id, strValue2: 毫秒}） */
export function mountTimeRows(p: PlayerRecord): Array<{ strValue: string; strValue2: string }> {
  const terms = p.mountTerms ?? {};
  return Object.keys(terms)
    .filter((id) => mountOwned(p, id) && Number(terms[id]) > Date.now())
    .map((id) => ({ strValue: id, strValue2: String(Math.floor(Number(terms[id]))) }));
}

export function mountByTempId(tempIdRaw: string): MountDef | undefined {
  const tempId = String(tempIdRaw ?? '');
  if (!tempId) return undefined;
  return allMounts().find((d) => d.tempId === tempId);
}

export interface MrActivateResult {
  ok: boolean;
  reason?: string;
  def?: MountDef;
  /** 重复获得返还的绑钻（MountSystemData.zuoQiRepGet 的 10004 部分） */
  refund?: number;
}

/** C2S_685：用背包里的坐骑道具激活坐骑。重复获得按 zuoQiRepGet 折绑钻返还（不消耗道具）。 */
export function mountActivate(p: PlayerRecord, tempIdRaw: string): MrActivateResult {
  const def = mountByTempId(tempIdRaw);
  if (!def) return { ok: false, reason: 'no-cfg' };
  p.mounts = p.mounts ?? [];
  if (p.mounts.includes(def.id)) {
    const refund = def.repGet && def.repGet.tempId === '10004' ? def.repGet.count : 0;
    if (refund > 0) p.gold = Number(p.gold ?? 0) + refund;
    return { ok: true, def, refund };
  }
  if (!mrConsume(p, def.tempId, 1)) return { ok: false, reason: 'no-item', def };
  p.mounts.push(def.id);
  p.mountLvs = { ...(p.mountLvs ?? {}), [def.id]: 1 };
  if (def.term > 0) {
    const until = Date.now() + def.term * DAY_MS;
    p.mountTerms = { ...(p.mountTerms ?? {}), [def.id]: until };
  }
  return { ok: true, def };
}

export interface MrRideResult {
  ok: boolean;
  reason?: string;
  /** 当前骑乘的坐骑 id（下骑后为空串） */
  id: string;
}

/** C2S_686 / C2S_687：上骑 / 下骑。上骑要求坐骑已拥有且 isRide=1，优先用正在展示的那匹。 */
export function mountSetRiding(p: PlayerRecord, on: boolean): MrRideResult {
  if (!on) {
    p.ridingMount = '';
    return { ok: true, id: '' };
  }
  const showId = String(p.mountShowId ?? '');
  const id = showId && mountOwned(p, showId) ? showId : String((p.mounts ?? [])[0] ?? '');
  if (!id) return { ok: false, reason: 'no-mount', id: '' };
  const def = getMount(id);
  if (!def) return { ok: false, reason: 'no-cfg', id };
  if (def.isRide !== 1) return { ok: false, reason: 'not-rideable', id };
  p.ridingMount = id;
  return { ok: true, id };
}

/** 688 的单次进阶花费：zuoQiRepGet.count × 当前等级（绑钻 → p.gold） */
export function mountUpgradeCost(p: PlayerRecord, idRaw: string): MrCost {
  const id = String(idRaw);
  const def = getMount(id);
  const base = def?.repGet && def.repGet.tempId === '10004' && def.repGet.count > 0 ? def.repGet.count : 300;
  const lv = mountLevelOf(p, id);
  return { gold: Math.max(1, base * Math.max(1, lv)) };
}

export interface MrUpgradeResult {
  ok: boolean;
  reason?: string;
  level: number;
  cost?: MrCost;
  max?: number;
}

/** C2S_688：坐骑进阶（等级 +1，上限 MR_MAX_LV） */
export function mountUpgrade(p: PlayerRecord, idRaw: string): MrUpgradeResult {
  const id = String(idRaw ?? '');
  const level = mountLevelOf(p, id);
  if (!getMount(id)) return { ok: false, reason: 'no-cfg', level };
  if (!mountOwned(p, id)) return { ok: false, reason: 'not-owned', level };
  if (level >= MR_MAX_LV) return { ok: false, reason: 'max-lv', level, max: MR_MAX_LV };
  const cost = mountUpgradeCost(p, id);
  if (Number(p.gold ?? 0) < cost.gold) return { ok: false, reason: 'no-gold', level, cost, max: MR_MAX_LV };
  p.gold -= cost.gold;
  addDiamondSpent(p, cost.gold);
  p.mountLvs = { ...(p.mountLvs ?? {}), [id]: level + 1 };
  return { ok: true, level: level + 1, cost, max: MR_MAX_LV };
}

/** 682（热更表）的完整包体：mountIds 必须是 repeated IntStrMsg，canjihuoMountIds 必须存在 */
export function mountInfoPayload(p: PlayerRecord) {
  return {
    typeAttrs: [],
    mountIds: mountRows(p),
    showId: p.mountShowId ?? '',
    canjihuoMountIds: { strs: mountActivatableIds(p) },
    timeMount: mountTimeRows(p),
  };
}
