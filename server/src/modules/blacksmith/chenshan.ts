import { addDiamondSpent } from '../../core/spend.ts';
// 沉山·衬衣（ChenShan，客户端 ChenYiDlg / ChenYiUpDlg / ChenYiCell）四号族：
//   C2S_561 升级（无包体）-> S2C_561 IntMsg{it:新等级}
//   C2S_562 升星（无包体）-> S2C_562 IntMsg{it:新星级}
//   C2S_565 重置预览 -> S2C_565 ChenyiResetItems{items}
//   C2S_564 重置确认 -> S2C_564 Int2Msg{it1:1,it2:1}
// 数据表：ChenShanData.txt（lv 1..300，一级一行，lv300 的 cost 为空=满级）、ChenShanStarData.txt（star 1..25，star25 同理）。
// 状态存玩家记录 p.chenshan{lv,star}；登录后与每次变动后由 S2C_563（Int2Msg{it1:等级,it2:星级}）同步给客户端（LoginPlayerRes 无此字段）。
// 客户端口径（client-hot/ChenyiManager.ts）：升级扣「当前等级那一行」的 costItem+costCurrency，升星扣「当前星级那一行」；
// 重置按钮只在 playerData.level > ConstantData.chenyi_chongzhi2(45) 且 (lv>1||star>1) 时出现，并消耗 chenyi_chongzhi(I0020125,1)。
// 诚实边界：衬衣激活时机官方无独立协议（无 C2S 激活号），这里按 SystemOpenData.so_chenshan 的角色等级门槛自动激活为 lv=1/star=1；
// 折扣属性 net_chenyizhekou / net_chenyistarzhekou 属于客户端展示用的 VIP 折扣，服务端不建模，按原价扣费。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const url = (name: string) => new URL(`../../../data/config/${name}`, import.meta.url).pathname;

export interface CsCost {
  items: Array<{ tempId: string; count: number }>;
  currencies: Array<{ id: number; count: number }>;
}

export interface CsLvRow extends CsCost {
  id: string;
  name: string;
  lv: number;
  quality: number;
  iconId: string;
  needLv: number;
}

export interface CsStarRow extends CsCost {
  id: string;
  name: string;
  star: number;
  quality: number;
  starNum: number;
  iconId: string;
}

interface RawTable {
  cols: Map<string, number>;
  rows: string[][];
}

function readTable(name: string): RawTable {
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(url(name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch {
    // 表缺失时退化成空表：登录链路与面板都拿到 0 进度而不是 500
  }
  return { cols, rows };
}

function at(t: RawTable, f: string[], k: string): string {
  return String(f[t.cols.get(k) ?? -1] ?? '').trim();
}

/** "I0030010,10;I0030011,20" -> [{tempId,count}] */
export function csParseItems(raw: string): Array<{ tempId: string; count: number }> {
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [tempId, c] = s.split(',');
      return { tempId: String(tempId ?? '').trim(), count: Number(c) || 0 };
    })
    .filter((x) => x.tempId && x.count > 0);
}

/** "10002,120" -> [{id:10002,count:120}] */
export function csParseCurrencies(raw: string): Array<{ id: number; count: number }> {
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, c] = s.split(',');
      return { id: Number(id) || 0, count: Number(c) || 0 };
    })
    .filter((x) => x.id > 0 && x.count > 0);
}

let _lv: CsLvRow[] | null = null;
let _star: CsStarRow[] | null = null;

/** ChenShanData.txt：lv 1..300 一级一行（客户端 getChenyiDataByLv 取首个匹配行，这里同序） */
export function csLvRows(): CsLvRow[] {
  if (_lv) return _lv;
  const t = readTable('ChenShanData.txt');
  const out: CsLvRow[] = t.rows.map((f) => ({
    id: at(t, f, 'id'),
    name: at(t, f, 'name'),
    lv: Number(at(t, f, 'lv')) || 0,
    quality: Number(at(t, f, 'quality')) || 0,
    iconId: at(t, f, 'iconId'),
    needLv: Number(at(t, f, 'needLv')) || 0,
    items: csParseItems(at(t, f, 'costItem')),
    currencies: csParseCurrencies(at(t, f, 'costCurrency')),
  }));
  _lv = out.filter((r) => r.lv > 0).sort((a, b) => a.lv - b.lv);
  return _lv;
}

/** ChenShanStarData.txt：star 1..25 */
export function csStarRows(): CsStarRow[] {
  if (_star) return _star;
  const t = readTable('ChenShanStarData.txt');
  const out: CsStarRow[] = t.rows.map((f) => ({
    id: at(t, f, 'id'),
    name: at(t, f, 'name'),
    star: Number(at(t, f, 'star')) || 0,
    quality: Number(at(t, f, 'quality')) || 0,
    starNum: Number(at(t, f, 'starNum')) || 0,
    iconId: at(t, f, 'iconId'),
    items: csParseItems(at(t, f, 'costItem')),
    currencies: csParseCurrencies(at(t, f, 'costCurrency')),
  }));
  _star = out.filter((r) => r.star > 0).sort((a, b) => a.star - b.star);
  return _star;
}

export function csMaxLv(): number {
  const r = csLvRows();
  return r.length ? r[r.length - 1].lv : 1;
}

export function csMaxStar(): number {
  const r = csStarRows();
  return r.length ? r[r.length - 1].star : 1;
}

export function csLvRow(lv: number): CsLvRow | null {
  return csLvRows().find((r) => r.lv === lv) ?? null;
}

export function csStarRow(star: number): CsStarRow | null {
  return csStarRows().find((r) => r.star === star) ?? null;
}

let _const: Map<string, string> | null = null;

function constMap(): Map<string, string> {
  if (_const) return _const;
  const m = new Map<string, string>();
  try {
    const lines = readFileSync(url('ConstantData.txt'), 'utf8').replace(/\r\n/g, '\n').split('\n');
    for (const line of lines) {
      const f = line.split(SEP);
      if (f.length >= 2 && f[0] && f[0].trim()) m.set(f[0].trim(), String(f[1] ?? '').trim());
    }
  } catch {
    // 缺表时走 fallback
  }
  _const = m;
  return _const;
}

export function csConst(key: string, fb: string): string {
  return constMap().get(key) ?? fb;
}

/** 重置消耗：ConstantData.chenyi_chongzhi = "I0020125,1" */
export function csResetCost(): Array<{ tempId: string; count: number }> {
  return csParseItems(csConst('chenyi_chongzhi', 'I0020125,1'));
}

/** 重置解锁的角色等级：ConstantData.chenyi_chongzhi2（默认 45） */
export function csResetUnlockLv(): number {
  return Number(csConst('chenyi_chongzhi2', '45')) || 0;
}

let _openLv = -1;

/** 系统开放等级：SystemOpenData.so_chenshan 的 F_PlayerLv（默认 18） */
export function csOpenLv(): number {
  if (_openLv >= 0) return _openLv;
  const t = readTable('SystemOpenData.txt');
  const row = t.rows.find((f) => at(t, f, 'id') === 'so_chenshan');
  const v = row ? Number(at(t, row, 'condPars')) || Number(row[4] ?? '') || 0 : 0;
  _openLv = v > 0 ? v : 18;
  return _openLv;
}

export interface CsState {
  lv: number;
  star: number;
}

/** 取状态；首次访问时按系统开放等级决定是否已激活（lv=1/star=1） */
export function csState(p: PlayerRecord): CsState {
  if (!p.chenshan) {
    const on = Number(p.lv ?? 0) >= csOpenLv();
    p.chenshan = { lv: on ? 1 : 0, star: on ? 1 : 0 };
  }
  const st = p.chenshan;
  if (!Number.isFinite(st.lv) || st.lv < 0) st.lv = 0;
  if (!Number.isFinite(st.star) || st.star < 0) st.star = 0;
  return st;
}

/** 衬衣等级/星级快照：登录后由 S2C_563（Int2Msg，客户端 updateChenyi）下发 */
export function csInfo(p: PlayerRecord): { it1: number; it2: number } {
  const st = csState(p);
  return { it1: st.lv, it2: st.star };
}

export interface CsPlan {
  ok: boolean;
  reason?: string;
  next?: number;
  items: Array<{ tempId: string; count: number }>;
  currencies: Array<{ id: number; count: number }>;
}

/** 升级到下一级的开销（当前等级那一行）；满级/未激活/等级不足都返回 ok:false */
export function csLvUpPlan(p: PlayerRecord): CsPlan {
  const st = csState(p);
  const empty: CsPlan = { ok: false, items: [], currencies: [] };
  if (st.lv <= 0) return { ...empty, reason: 'inactive' };
  if (st.lv >= csMaxLv()) return { ...empty, reason: 'max-lv' };
  const row = csLvRow(st.lv);
  if (!row) return { ...empty, reason: 'no-row' };
  if (Number(p.lv ?? 0) < row.needLv) return { ...empty, reason: 'need-lv', items: row.items, currencies: row.currencies };
  if (!row.items.length && !row.currencies.length) return { ...empty, reason: 'no-cost' };
  return { ok: true, next: st.lv + 1, items: row.items, currencies: row.currencies };
}

/** 升星到下一星的开销（当前星级那一行） */
export function csStarUpPlan(p: PlayerRecord): CsPlan {
  const st = csState(p);
  const empty: CsPlan = { ok: false, items: [], currencies: [] };
  if (st.star <= 0) return { ...empty, reason: 'inactive' };
  if (st.star >= csMaxStar()) return { ...empty, reason: 'max-star' };
  const row = csStarRow(st.star);
  if (!row) return { ...empty, reason: 'no-row' };
  if (!row.items.length && !row.currencies.length) return { ...empty, reason: 'no-cost' };
  return { ok: true, next: st.star + 1, items: row.items, currencies: row.currencies };
}

export interface CsRefund {
  items: Array<{ tempId: string; count: number }>;
  money: number;
  gold: number;
}

/** 从头累计到当前等级/星级已付出的材料与货币（重置返还口径） */
export function csRefund(p: PlayerRecord): CsRefund {
  const st = csState(p);
  const bag = new Map<string, number>();
  let money = 0;
  let gold = 0;
  const add = (cost: CsCost) => {
    for (const it of cost.items) bag.set(it.tempId, (bag.get(it.tempId) ?? 0) + it.count);
    for (const c of cost.currencies) {
      if (c.id === 10003) gold += c.count;
      else money += c.count;
    }
  };
  for (let lv = 1; lv < st.lv; lv++) {
    const row = csLvRow(lv);
    if (row) add(row);
  }
  for (let s = 1; s < st.star; s++) {
    const row = csStarRow(s);
    if (row) add(row);
  }
  return { items: [...bag.entries()].map(([tempId, count]) => ({ tempId, count })), money, gold };
}

export interface CsResetPreview {
  ok: boolean;
  reason?: string;
  items: Array<{ tempId: string; count: number }>;
}

/** C2S_565 预览：把 csRefund 的材料摊成 ItemInfo（客户端 items.some(count<=0) 会直接弹出 chenyi_fanhuan_tip 并中断） */
export function csResetPreview(p: PlayerRecord): CsResetPreview {
  const st = csState(p);
  if (Number(p.lv ?? 0) <= csResetUnlockLv()) return { ok: false, reason: 'level-gate', items: [] };
  if (st.lv <= 1 && st.star <= 1) return { ok: false, reason: 'already-base', items: [] };
  const refund = csRefund(p);
  return { ok: true, items: refund.items };
}

export interface CsResetResult {
  ok: boolean;
  reason?: string;
  items: Array<{ tempId: string; count: number }>;
  money: number;
  gold: number;
}

/** C2S_564 确认：调用方负责先扣 chenyi_chongzhi；这里只做状态回退与返还计算 */
export function csApplyReset(p: PlayerRecord): CsResetResult {
  const pre = csResetPreview(p);
  if (!pre.ok) return { ok: false, reason: pre.reason, items: [], money: 0, gold: 0 };
  const refund = csRefund(p);
  const st = csState(p);
  st.lv = 1;
  st.star = 1;
  return { ok: true, items: refund.items, money: refund.money, gold: refund.gold };
}

/** 校验材料与货币是否足够（不扣） */
export function csCanAfford(p: PlayerRecord, plan: CsPlan, countItem: (p: PlayerRecord, t: string) => number): boolean {
  for (const it of plan.items) if (countItem(p, it.tempId) < it.count) return false;
  for (const c of plan.currencies) {
    const have = c.id === 10003 ? Number(p.gold ?? 0) : Number(p.money ?? 0);
    if (have < c.count) return false;
  }
  return true;
}

/** 扣费（不 save） */
export function csPay(p: PlayerRecord, plan: CsPlan): void {
  for (const c of plan.currencies) {
    if (c.id === 10003) { p.gold = Number(p.gold ?? 0) - c.count; addDiamondSpent(p, c.count); }
    else p.money = Number(p.money ?? 0) - c.count;
  }
}

/** 返还货币（材料走 addItemToBag，由调用方负责） */
export function csRefundMoney(p: PlayerRecord, money: number, gold: number): void {
  if (money > 0) p.money = Number(p.money ?? 0) + money;
  if (gold > 0) p.gold = Number(p.gold ?? 0) + gold;
}