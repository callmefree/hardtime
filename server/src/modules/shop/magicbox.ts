/**
 * 第 91 轮：魔盒（MagicBox）九号——魔能方案 / 淬升 / 升阶
 *
 *  1293  -            -> MoHeCuiShengInfo     淬升列表（全部 moNengData 行 + 玩家状态）
 *  1294  IntStrMsg    -> CuiShengItemInfo     升级魔能 {intValue:1 升一级 / 2 一键升满, strValue:monengId}
 *  1295  Id2Msg       -> CuiShengItemInfo     激活魔能 {str1:monengId, str2:套装部件 id（仅 monengType 4）}
 *  1296  IntMsg{it}   -> MoHeMoNengInfo       取某个方案 {it:方案序号} -> {id:使用中序号, list:该方案 4 槽, name}
 *  1297  -            -> AttrStatisticsResp   使用中方案的总属性（4 槽 moNengUpData.attr/attrVal 累加）
 *  1298  IntMsg{it}   -> IntMsg               切换使用方案 {it} -> {it}
 *  1299  Int2StrMsg   -> IdMsg                设置方案槽位 {intValue:方案, intValue2:monengType, strValue:monengId|空串清空}
 *  1301  IntStrMsg    -> IntStrMsg            方案改名 {intValue:方案, strValue:名字}
 *  1302  -            -> MoHeFangAnInfo       方案列表 {curFangAn:使用中, fangAnList:[{intValue:序号, strValue:名字}]}
 *
 * 载荷不变量（client-hot 的消费者都不判空）：
 *  1. CuiShengItemInfo.lv **必须 >= 1**：MagicCuiShengView.rendlistItem 用 getData(moNengUpData, monengId+'00'+lv)
 *     查表，查不到直接 return（整行不画）；moNengUpData 只有 lv 1..10 的行，没有 '000'。
 *  2. status 用客户端 MagicEquipTipDlg 的枚举 {Inactive:1, CanActivate:2, Activated:3, CanUpgrade:4}：
 *     status 2/4 是红点（MagicBoxManager.dealMsg_1293 只看这两个值），3/4 才不灰度。
 *  3. suitlist 只在 monengType == 4（套装魔能）下发：strValue = 部件装备 id，intValue 3 = 该部件已激活、
 *     2 = 待激活（MagicEquipTipDlg.showMonengAttr 取第一个 intValue==2 当 suitActiveId 发 1295.str2）。
 *  4. 1296 的 id 是**使用中方案序号**（MagicEnergyView.refreshMainData 用它做 useIndex，首次打开还会
 *     onSelectTab(useIndex)），list 是**请求的那个方案**的 4 槽；每槽 = monengId 或空串（空串 = 未镶嵌）。
 *  5. 1299 回包必须回显该槽当前的 monengId（MagicBoxEnergySelectView.onUseMoNeng 直接 setId = e.str），
 *     清空槽就是回空串。
 *  6. 1302 必须回真载荷：MagicBoxManager.dealMsg_1302 会 e.fangAnList.forEach，空对象直接抛 TypeError。
 *
 * 与客户端一致的规则：
 *  - 激活消耗 moNengData.costEquip（成对 '装备id,数量'，从背包扣）+ costBase（'10004,150' → 货币 10004 × 150，
 *    客户端的 moneyCost 显示的就是这一对）；套装（type 4）按部件逐个激活，每次只吃 1 个该部件。
 *  - 升级消耗 moNengUpData.upgradeCost（'I0030057,20;10004,20' → 道具 + 货币）。
 *  - 1297 只统计使用中方案的 4 槽，等级取存档里的 lv（未激活按 1 级算），同属性名累加。
 *
 * 诚实边界：
 *  - 1291/1292（转化）与 1303/1304（腐化）**没做**：客户端那些界面会读 ItemInfo.mainAttr/specificAttr/appAttr
 *    （MagicZhuanHuaView.updateNextBaseAttrs -> parseInt(this.itemInfo.mainAttr[s].strValue2)），而服务端 ItemInfo
 *    恒发 isRandomAttr:1 / mainAttr:[]，且 ItemRecord 没有随机属性字段——要做先得把随机属性装备模型建起来。
 *  - 魔能加成本身不进战力/属性面板：1297 只回面板展示用的累加值，真实战斗属性没有接（与客户端一致，客户端也只在面板显示）。
 *  - 方案名字/槽位/已激活魔能存在玩家存档 p.magicbox 里，进程内共享；没有服务端推送（都是请求-应答号）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { getEquip } from '../shared/equip/equips.ts';
import { fgItemLv, fgStageOf } from '../blacksmith/forge.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

/** 客户端 MagicEquipTipDlg 的状态枚举。 */
export const MB_STATUS = { Inactive: 1, CanActivate: 2, Activated: 3, CanUpgrade: 4 } as const;
/** 每个方案 4 槽（下标 i ↔ monengType i+1）。 */
export const MB_SLOT_COUNT = 4;

export interface MbScheme { name?: string; slots?: string[] }
export interface MbOwned { lv?: number; suit?: string[] }
export interface MbState { use?: number; schemes?: MbScheme[]; owned?: Record<string, MbOwned> }

/** 'a;b;c' -> ['a','b','c']（类型串 Array; 的切法） */
export function mbList(v: string | undefined): string[] {
  return String(v ?? '').split(';').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** 'a,1;b,2' -> [['a',1],['b',2]]（类型串 array;, ：先按 ; 切再按 , 切） */
export function mbPairs(v: string | undefined): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const seg of mbList(v)) {
    const p = seg.split(',');
    const id = (p[0] ?? '').trim();
    if (!id) continue;
    out.push([id, Number(p[1] ?? 0) || 0]);
  }
  return out;
}

/** '10004,150' -> { id:'10004', amount:150 }（类型串 array,; ：客户端拿到的是 [['10004'],['150']]，
 *  moneyCost 用 [1][0] 当金额、[0][0] 当货币 id） */
export function mbCostBase(v: string | undefined): { id: string; amount: number } | null {
  const p = String(v ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  if (p.length < 2) return null;
  const amount = Number(p[1]) || 0;
  if (!p[0] || amount <= 0) return null;
  return { id: p[0], amount };
}

/** 货币 id -> 存档字段（NetAttConst：10001/10002 走 money，10003/10004 走 gold）。 */
export function mbCurrencyField(id: string): 'money' | 'gold' | '' {
  if (id === '10001' || id === '10002') return 'money';
  if (id === '10003' || id === '10004') return 'gold';
  return '';
}

/** 魔能配置行（activation == 1 的全部；本表 119 行都是 1）。 */
export function mbRows(): Row[] {
  return readTable('moNengData').filter((r) => String(r.activation) === '1' && String(r.monengId ?? '').length > 0);
}

export function mbById(id: string): Row | undefined {
  return mbRows().find((r) => r.monengId === id);
}

let upIndex: Map<string, Row> | null = null;
/** moNengUpData 按第一列 realId（= monengId + '00' + lv）建索引。 */
function mbUpMap(): Map<string, Row> {
  if (upIndex) return upIndex;
  const m = new Map<string, Row>();
  for (const r of readTable('moNengUpData')) {
    const k = String(r.realId ?? '');
    if (k) m.set(k, r);
  }
  upIndex = m;
  return m;
}

export function mbUpRow(id: string, lv: number): Row | undefined {
  if (!id || lv <= 0) return undefined;
  return mbUpMap().get(id + '00' + lv);
}

/** 该魔能的最高等级（moNengUpData 里有连续 lv 行）。 */
export function mbMaxLv(id: string): number {
  let lv = 0;
  while (mbUpRow(id, lv + 1) && lv < 99) lv++;
  return lv;
}

/** 方案表（moNengFangAnDaTa，6 行，order 0..5）。 */
export function mbPages(): Row[] {
  const rows = readTable('moNengFangAnDaTa');
  return rows.slice().sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
}

/** 取（或初始化）玩家魔盒存档；p 为 null 时回一份不入档的默认结构。 */
export function mbStateOf(p: PlayerRecord | null | undefined): MbState {
  const pages = mbPages();
  const n = Math.max(1, pages.length);
  const fresh = (): MbState => {
    const schemes: MbScheme[] = [];
    for (let i = 0; i < n; i++) schemes.push({ name: '', slots: new Array(MB_SLOT_COUNT).fill('') });
    return { use: 0, schemes, owned: {} };
  };
  if (!p) return fresh();
  const st = (p.magicbox ?? (p.magicbox = {})) as MbState;
  if (typeof st.use !== 'number' || !Number.isFinite(st.use)) st.use = 0;
  if (!Array.isArray(st.schemes)) st.schemes = [];
  for (let i = 0; i < n; i++) {
    const s = st.schemes[i] ?? (st.schemes[i] = { name: '', slots: [] });
    if (!Array.isArray(s.slots)) s.slots = [];
    for (let k = 0; k < MB_SLOT_COUNT; k++) if (typeof s.slots[k] !== 'string') s.slots[k] = '';
  }
  if (!st.owned || typeof st.owned !== 'object') st.owned = {};
  if (st.use < 0 || st.use >= n) st.use = 0;
  return st;
}

export function mbOwnedOf(p: PlayerRecord, id: string): MbOwned | undefined {
  return mbStateOf(p).owned?.[id];
}

/** 背包里某 tempId 的总数量（跨所有 bag）。 */
function countOf(p: PlayerRecord, tempId: string): number {
  return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

function consumeN(p: PlayerRecord, tempId: string, count: number): boolean {
  if (countOf(p, tempId) < count) return false;
  let left = count;
  for (const it of p.items ?? []) {
    if (left <= 0) break;
    if (it.tempId !== tempId) continue;
    const take = Math.min(it.count, left);
    it.count -= take;
    left -= take;
  }
  p.items = (p.items ?? []).filter((i) => i.count > 0);
  return true;
}

function currencyOf(p: PlayerRecord, id: string): number {
  const f = mbCurrencyField(id);
  if (!f) return 0;
  return Number((p as unknown as Record<string, number>)[f] ?? 0) || 0;
}

function spendCurrency(p: PlayerRecord, id: string, amount: number): boolean {
  const f = mbCurrencyField(id);
  if (!f) return false;
  const cur = currencyOf(p, id);
  if (cur < amount) return false;
  (p as unknown as Record<string, number>)[f] = cur - amount;
  return true;
}

/** 职业是否可用（applyJobs 含自己职业或 0）。 */
export function mbJobOk(p: PlayerRecord, row: Row): boolean {
  const jobs = String(row.applyJobs ?? '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
  return jobs.includes(Number(p.vocation)) || jobs.includes(0);
}

/** 套装（monengType == 4）的部件装备 id 列表。 */
export function mbPieces(row: Row): string[] {
  return String(row.equipID ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** 未拥有时能不能激活：等级 + 职业 + 材料（costEquip + costBase）。 */
export function mbCanActivate(p: PlayerRecord, row: Row): boolean {
  if (Number(p.lv ?? 0) < Number(row.roleLv ?? 0)) return false;
  if (!mbJobOk(p, row)) return false;
  const need = mbPairs(row.costEquip);
  for (const n of need) if (countOf(p, n[0]) < n[1]) return false;
  const base = mbCostBase(row.costBase);
  if (base && currencyOf(p, base.id) < base.amount) return false;
  return true;
}

export function mbStatusOf(p: PlayerRecord, row: Row): number {
  const own = mbOwnedOf(p, row.monengId);
  if (own) {
    const lv = Math.max(1, Number(own.lv ?? 1) || 1);
    return mbUpRow(row.monengId, lv + 1) ? MB_STATUS.CanUpgrade : MB_STATUS.Activated;
  }
  return mbCanActivate(p, row) ? MB_STATUS.CanActivate : MB_STATUS.Inactive;
}

/** CuiShengItemInfo（1293 列表项 / 1294 / 1295 回包）。 */
export function mbCuiShengItem(p: PlayerRecord, id: string): Record<string, unknown> | null {
  const row = mbById(id);
  if (!row) return null;
  const own = mbOwnedOf(p, id);
  const lv = own ? Math.max(1, Number(own.lv ?? 1) || 1) : 1;
  const status = mbStatusOf(p, row);
  const enable = mbJobOk(p, row) ? 1 : 0;
  let suitlist: Array<{ strValue: string; intValue: number }> = [];
  if (Number(row.monengType) === 4) {
    const done = own?.suit ?? [];
    suitlist = mbPieces(row).map((pid) => ({ strValue: pid, intValue: done.includes(pid) ? 3 : 2 }));
  }
  return { monengId: id, lv, status, enable, list: [], suitlist };
}

export function mbCuiShengPayload(p: PlayerRecord): Record<string, unknown> {
  const list: Array<Record<string, unknown>> = [];
  for (const r of mbRows()) {
    const it = mbCuiShengItem(p, r.monengId);
    if (it) list.push(it);
  }
  return { list };
}

/** 激活魔能（1295）。套装按部件逐个激活，其余一次吃 costEquip + costBase。 */
export function mbActivate(p: PlayerRecord, id: string, suitItem: string): { ok: boolean; msg?: string; item?: Record<string, unknown> } {
  const row = mbById(id);
  if (!row) return { ok: false, msg: '未知魔能 ' + id };
  const st = mbStateOf(p);
  const isSuit = Number(row.monengType) === 4;
  const own = st.owned?.[id];
  if (own) {
    if (!isSuit) return { ok: false, msg: '该魔能已激活' };
    const pieces = mbPieces(row);
    const done = own.suit ?? [];
    const target = suitItem && suitItem.length > 0 ? suitItem : pieces.find((x) => !done.includes(x)) ?? '';
    if (!pieces.includes(target)) return { ok: false, msg: '部件不存在 ' + target };
    if (done.includes(target)) return { ok: false, msg: '部件已激活 ' + target };
    if (countOf(p, target) < 1) return { ok: false, msg: '缺少部件 ' + target };
    consumeN(p, target, 1);
    own.suit = done.concat([target]);
    return { ok: true, item: mbCuiShengItem(p, id) ?? undefined };
  }
  if (Number(p.lv ?? 0) < Number(row.roleLv ?? 0)) return { ok: false, msg: '等级不足' };
  if (!mbJobOk(p, row)) return { ok: false, msg: '职业不符' };
  let need: Array<[string, number]> = mbPairs(row.costEquip);
  let firstSuit = '';
  if (isSuit) {
    const pieces = mbPieces(row);
    firstSuit = suitItem && suitItem.length > 0 ? suitItem : pieces[0] ?? '';
    if (!pieces.includes(firstSuit)) return { ok: false, msg: '部件不存在 ' + firstSuit };
    need = [[firstSuit, 1]];
  }
  for (const n of need) if (countOf(p, n[0]) < n[1]) return { ok: false, msg: '缺少 ' + n[0] };
  const base = mbCostBase(row.costBase);
  if (base && currencyOf(p, base.id) < base.amount) return { ok: false, msg: '货币不足 ' + base.id };
  for (const n of need) consumeN(p, n[0], n[1]);
  if (base) spendCurrency(p, base.id, base.amount);
  if (!st.owned) st.owned = {};
  st.owned[id] = { lv: 1, suit: isSuit ? [firstSuit] : [] };
  return { ok: true, item: mbCuiShengItem(p, id) ?? undefined };
}

/** 升级魔能（1294）：all=true 一键升到材料不够或满级。 */
export function mbUpgrade(p: PlayerRecord, id: string, all: boolean): { ok: boolean; msg?: string; lv?: number; item?: Record<string, unknown> } {
  const row = mbById(id);
  if (!row) return { ok: false, msg: '未知魔能 ' + id };
  const st = mbStateOf(p);
  const own = st.owned?.[id];
  if (!own) return { ok: false, msg: '未激活' };
  let lv = Math.max(1, Number(own.lv ?? 1) || 1);
  let steps = 0;
  const maxSteps = all ? 20 : 1;
  while (steps < maxSteps) {
    // 客户端 MagicEquipTipDlg.showUpCost 用的是**当前等级行**的 upgradeCost（monengUpCfg.upgradeCost），
    // 下一行不存在 = 满级（nodeManji）；所以消耗读 lv 行、满级判定看 lv+1 行是否存在。
    if (!mbUpRow(id, lv + 1)) break;
    const need = mbPairs(mbUpRow(id, lv)?.upgradeCost);
    let afford = true;
    for (const n of need) {
      if (mbCurrencyField(n[0])) {
        if (currencyOf(p, n[0]) < n[1]) { afford = false; break; }
      } else if (countOf(p, n[0]) < n[1]) {
        afford = false;
        break;
      }
    }
    if (!afford) break;
    for (const n of need) {
      if (mbCurrencyField(n[0])) spendCurrency(p, n[0], n[1]);
      else consumeN(p, n[0], n[1]);
    }
    lv += 1;
    steps += 1;
  }
  if (steps === 0) return { ok: false, msg: '材料不足或已满级' };
  own.lv = lv;
  return { ok: true, lv, item: mbCuiShengItem(p, id) ?? undefined };
}

/** 1296：{id:使用中方案, list:请求方案的 4 槽, name:请求方案名}。 */
export function mbSchemePayload(p: PlayerRecord, page: number): Record<string, unknown> {
  const st = mbStateOf(p);
  const pages = mbPages();
  const n = Math.max(1, pages.length);
  const idx = Math.min(Math.max(0, Number(page) || 0), n - 1);
  const sc = st.schemes?.[idx];
  const slots: string[] = [];
  for (let i = 0; i < MB_SLOT_COUNT; i++) slots.push(String(sc?.slots?.[i] ?? ''));
  const name = String(sc?.name ?? '').trim() || String(pages[idx]?.defName ?? '');
  return { id: st.use ?? 0, list: slots, name };
}

/** 1297：使用中方案 4 槽的属性累加（attrName -> sum）。 */
export function mbAttrsPayload(p: PlayerRecord): Record<string, unknown> {
  const st = mbStateOf(p);
  const sc = st.schemes?.[st.use ?? 0];
  const acc = new Map<string, number>();
  for (let i = 0; i < MB_SLOT_COUNT; i++) {
    const id = String(sc?.slots?.[i] ?? '');
    if (!id) continue;
    const own = st.owned?.[id];
    const lv = Math.max(1, Number(own?.lv ?? 1) || 1);
    const up = mbUpRow(id, lv);
    if (!up) continue;
    const names = mbList(up.attr);
    const vals = mbList(up.attrVal);
    for (let k = 0; k < names.length; k++) {
      const v = Number(vals[k] ?? 0);
      if (!Number.isFinite(v) || v === 0) continue;
      acc.set(names[k], (acc.get(names[k]) ?? 0) + v);
    }
  }
  const attrs = [...acc.entries()].map(([attrName, v]) => ({ attrName, attrNum: String(Math.round(v * 1000) / 1000) }));
  return { attrs, verNum: 0 };
}

/** 1298：切换使用中方案。 */
export function mbSetUse(p: PlayerRecord, page: number): boolean {
  const st = mbStateOf(p);
  const pages = mbPages();
  if (!Number.isFinite(page) || page < 0 || page >= Math.max(1, pages.length)) return false;
  st.use = page;
  return true;
}

/** 1299：设置方案槽位（type = monengType，1..4；monengId 空串 = 清空）。 */
export function mbSetSlot(p: PlayerRecord, page: number, type: number, monengId: string): { ok: boolean; slot?: string; msg?: string } {
  const st = mbStateOf(p);
  const pages = mbPages();
  if (!Number.isFinite(page) || page < 0 || page >= Math.max(1, pages.length)) return { ok: false, msg: '方案不存在' };
  const slot = type - 1;
  if (!Number.isFinite(slot) || slot < 0 || slot >= MB_SLOT_COUNT) return { ok: false, msg: '槽位非法 ' + type };
  const id = String(monengId ?? '');
  if (id.length > 0) {
    const row = mbById(id);
    if (!row) return { ok: false, msg: '未知魔能 ' + id };
    if (Number(row.monengType) !== type) return { ok: false, msg: '魔能类型不符' };
    if (!st.owned?.[id]) return { ok: false, msg: '该魔能未激活' };
  }
  const sc = st.schemes?.[page];
  if (!sc) return { ok: false, msg: '方案不存在' };
  if (!Array.isArray(sc.slots)) sc.slots = new Array(MB_SLOT_COUNT).fill('');
  sc.slots[slot] = id;
  return { ok: true, slot: id };
}

/** 1299 失败时回显该槽现值。 */
export function mbSlotOf(p: PlayerRecord, page: number, type: number): string {
  const st = mbStateOf(p);
  return String(st.schemes?.[page]?.slots?.[type - 1] ?? '');
}

/** 1301：方案改名（最多 12 个字，空名字拒绝）。 */
export function mbRename(p: PlayerRecord, page: number, name: string): { ok: boolean; page?: number; name?: string; msg?: string } {
  const st = mbStateOf(p);
  const pages = mbPages();
  if (!Number.isFinite(page) || page < 0 || page >= Math.max(1, pages.length)) return { ok: false, msg: '方案不存在' };
  const nm = String(name ?? '').trim().slice(0, 12);
  if (nm.length === 0) return { ok: false, msg: '名字为空' };
  const sc = st.schemes?.[page];
  if (!sc) return { ok: false, msg: '方案不存在' };
  sc.name = nm;
  return { ok: true, page, name: nm };
}

/** 1302：{curFangAn, fangAnList:[{intValue:序号, strValue:名字}]}（6 条全量）。 */
export function mbFangAnPayload(p: PlayerRecord): Record<string, unknown> {
  const st = mbStateOf(p);
  const pages = mbPages();
  const fangAnList = pages.map((r, i) => ({
    intValue: i,
    strValue: String(st.schemes?.[i]?.name ?? '').trim() || String(r.defName ?? '') || '方案' + (i + 1),
  }));
  return { curFangAn: st.use ?? 0, fangAnList };
}

/** 单测/探针用：清掉配置缓存。 */
export function mbReset(): void {
  cache.clear();
  upIndex = null;
}

/** 1304 清腐化结果（纯计算 + 背包扣费，world.save() 由调用方负责）。 */
export interface MbClearResult {
  ok: boolean;
  msg?: string;
  /** 真实扣掉的消耗（EquipsStageData.jinghua 列 = 客户端确认弹窗显示的那笔）。 */
  cost?: { tempId: string; count: number } | null;
  /** 被清掉腐化的道具 uuid（成功时有值）。 */
  uuid?: string;
}

/**
 * C2S_1304 魔盒清腐化。
 *
 * 客户端 client-hot/MagicCorruptionView 的 mohe_btn_03 确认弹窗用 EquipsStageData.jinghua 列显示消耗
 * （itemId,count，按装备当前等级命中档位行）；S2C_1304 只读 code（0=成功），不读 body。
 * 所以这里必须真扣这笔消耗（否则弹窗在骗玩家），并把 ItemRecord.fuhua 删掉（下发的 fuhuaType/fuhuaAttr 随之归零）。
 *
 * 腐化属性数值本身仍无仓库内数据源：1303 生成侧维持 deferred-external，本函数只清除已有 fuhua，不生成任何腐化数值。
 */
export function mbClear(p: PlayerRecord, uuid: string): MbClearResult {
  const id = String(uuid ?? '').trim();
  if (!id) return { ok: false, msg: 'no_uuid' };
  const it = (p.items ?? []).find((x) => x.uuid === id);
  if (!it) return { ok: false, msg: 'no_item' };
  if (!it.fuhua) return { ok: false, msg: 'no_fuhua' };
  const stage = fgStageOf(fgItemLv(it, getEquip(it.tempId)));
  const cost = stage.jinghuaCost;
  if (!cost) return { ok: false, msg: 'no_cost_row' };
  if (mbCurrencyField(cost.tempId)) {
    if (!spendCurrency(p, cost.tempId, cost.count)) return { ok: false, msg: 'not_enough_' + cost.tempId };
  } else if (!consumeN(p, cost.tempId, cost.count)) {
    return { ok: false, msg: 'not_enough_' + cost.tempId };
  }
  // 扣费成功后才改状态：删 fuhua 等于把腐化结果回落为 type 0 / attr []。
  delete it.fuhua;
  return { ok: true, cost, uuid: id };
}
