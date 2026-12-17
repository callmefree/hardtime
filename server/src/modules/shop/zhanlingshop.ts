import { addDiamondSpent } from '../../core/spend.ts';
// 第 189 轮：战令商店购买（C2S_229 / ZhanlingShopData）。
// 229 请求＝SImap{key:shopId, value:count, verNum}，响应＝Int4StrMsg（HOT 独有；OLD 表 req/resp 全无，handler 走 isHot gate）。
// 客户端 ZhanlingShopBuyDlg 只认回调 code==0，成功后本地按配置拼奖励面板；商店列表由 228 SMshopInfo 驱动：
// SCInfo.type＝终身剩余、currentPeriodLimit＝本期剩余，任一为 0 → 客户端显示"已售罄"并禁用按钮。
// 本表 27 行货币全部是道具 I0030041（战令币），走背包账（p.items, bag=0）；数值货币行保留兜底分支。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

interface Tbl { cols: Map<string, number>; rows: string[][]; }
const CACHE = new Map<string, Tbl>();
function table(name: string): Tbl {
  let t = CACHE.get(name);
  if (t) return t;
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').split(NL);
    (lines[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为 0 行 */ }
  t = { cols, rows };
  CACHE.set(name, t);
  return t;
}
function at(t: Tbl, f: string[], k: string): string {
  const i = t.cols.get(k);
  return i === undefined ? '' : String(f[i] ?? '').trim();
}
function intOf(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

export interface ZlShopRow {
  shopId: string;
  itemId: string;
  itemShowId: string;
  itemCount: number;
  /** 货币：道具 id（itemType 非空，isItem=true）或数值货币 id（moneyType） */
  currency: string;
  isItem: boolean;
  price: number;
  maxBuyCount: number;
  index: number;
  /** -1 = 不限 */
  phaseMax: number;
  /** -1 = 不限 */
  lifelongMax: number;
  verNum: number;
}

function rowOf(f: string[], t: Tbl): ZlShopRow {
  const itemType = at(t, f, 'itemType');
  const moneyType = at(t, f, 'moneyType');
  return {
    shopId: at(t, f, 'shopId'),
    itemId: at(t, f, 'itemId'),
    itemShowId: at(t, f, 'itemShowId') || at(t, f, 'itemId'),
    itemCount: Math.max(1, intOf(at(t, f, 'itemCount'), 1)),
    currency: itemType || moneyType || '1',
    isItem: !!itemType,
    price: Math.max(0, intOf(at(t, f, 'currPrice'), 0)),
    maxBuyCount: Math.max(1, intOf(at(t, f, 'maxBuyCount'), 1)),
    index: intOf(at(t, f, 'index'), 0),
    phaseMax: intOf(at(t, f, 'phaseMaxCount'), -1),
    lifelongMax: intOf(at(t, f, 'lifelongMaxCount'), -1),
    verNum: intOf(at(t, f, 'verNum'), 0),
  };
}

export function zlShopRows(): ZlShopRow[] {
  const t = table('ZhanlingShopData');
  return t.rows.map((f) => rowOf(f, t)).filter((r) => !!r.shopId);
}
export function zlShopRowsOf(verNum: number): ZlShopRow[] {
  const all = zlShopRows();
  if (!Number.isFinite(verNum) || verNum < 0) return all;
  const hit = all.filter((r) => r.verNum === verNum);
  return hit.length ? hit : all;
}
export function zlShopRowOf(shopId: unknown): ZlShopRow | undefined {
  const key = String(shopId ?? '').trim();
  if (!key) return undefined;
  return zlShopRows().find((r) => r.shopId === key);
}

/** 战令商店周期＝30 天滚动窗口（与战令赛季同长，独立计数，避免依赖玩家活跃度）。 */
export const ZL_SHOP_PERIOD_MS = 30 * 86400000;
export function zlShopPeriod(now: number): number {
  return Math.floor(Math.max(0, now) / ZL_SHOP_PERIOD_MS);
}

export interface ZlShopEntry { total: number; period: number; }
export interface ZlShopState { period: number; counts: Record<string, ZlShopEntry>; }

/** 只读快照：跨期时清零但不回写，读请求（228 面板）不该改存档。 */
function readState(p: any, now: number): ZlShopState {
  const cur = (p && p.zhanlingShop) || {};
  const period = zlShopPeriod(now);
  const same = Number(cur.period) === period;
  const counts: Record<string, ZlShopEntry> = {};
  if (same && cur.counts && typeof cur.counts === 'object') {
    for (const k of Object.keys(cur.counts)) {
      const e = cur.counts[k] || {};
      counts[k] = { total: Math.max(0, intOf(e.total, 0)), period: Math.max(0, intOf(e.period, 0)) };
    }
  }
  return { period, counts };
}

/** 取（必要时创建/跨期清零）购买台账，并回写 player —— 只在真正下单成功后调用。 */
export function zlShopStateOf(p: any, now: number): ZlShopState {
  const st = readState(p, now);
  if (p) p.zhanlingShop = { period: st.period, counts: st.counts };
  return st;
}

/** 只读视图：228 面板与失败校验都用它，保证失败的 229 不会写脏存档。 */
export function zlShopReadOf(p: any, now: number): ZlShopState {
  return readState(p, now);
}

export interface ZlShopRemain { period: number; lifelong: number; }

/** 剩余可购次数：-1 表示不限。 */
export function zlShopRemainOf(p: any, row: ZlShopRow, now: number): ZlShopRemain {
  const st = readState(p, now);
  const e = st.counts[row.shopId] || { total: 0, period: 0 };
  const period = row.phaseMax < 0 ? -1 : Math.max(0, row.phaseMax - e.period);
  const lifelong = row.lifelongMax < 0 ? -1 : Math.max(0, row.lifelongMax - e.total);
  return { period, lifelong };
}

/** 背包（bag=0）里某道具的数量。 */
export function countItems(p: any, tempId: string): number {
  if (!p || !Array.isArray(p.items)) return 0;
  let n = 0;
  for (const it of p.items) {
    if (it && it.tempId === tempId && (it.bag ?? 0) === 0) n += Math.max(0, intOf(it.count, 0));
  }
  return n;
}

/** 扣背包道具；不足返回 false 且不改动。 */
export function spendItems(p: any, tempId: string, need: number): boolean {
  const n = Math.max(0, intOf(need, 0));
  if (n <= 0) return true;
  if (!p || !Array.isArray(p.items)) return false;
  if (countItems(p, tempId) < n) return false;
  let left = n;
  for (const it of p.items) {
    if (left <= 0) break;
    if (!it || it.tempId !== tempId || (it.bag ?? 0) !== 0) continue;
    const take = Math.min(left, Math.max(0, intOf(it.count, 0)));
    it.count -= take;
    left -= take;
  }
  p.items = p.items.filter((it: any) => !(it && it.tempId === tempId && (it.bag ?? 0) === 0 && intOf(it.count, 0) <= 0));
  return true;
}

export interface ZlShopBuyResult {
  ok: boolean;
  /** 0 成功；-1 参数/货币/限额失败 */
  code: number;
  row?: ZlShopRow;
  count?: number;
  spendItem?: string;
  spendCount?: number;
  grantItem?: string;
  grantCount?: number;
  remain?: ZlShopRemain;
}

/** 校验 + 记账 + 扣款，不发货（发货由 handler 调 addItemToBag，保证顺序与推送一致）。 */
export function zlShopApply(p: any, keyRaw: unknown, countRaw: unknown, now: number): ZlShopBuyResult {
  const row = zlShopRowOf(keyRaw);
  if (!row) return { ok: false, code: -1 };
  const st = readState(p, now); // 校验阶段只读，成功才回写台账
  const want = Math.max(1, Math.min(row.maxBuyCount, intOf(countRaw, 1)));
  const rem = zlShopRemainOf(p, row, now);
  if (rem.period >= 0 && want > rem.period) return { ok: false, code: -1, row };
  if (rem.lifelong >= 0 && want > rem.lifelong) return { ok: false, code: -1, row };
  const cost = row.price * want;
  if (row.isItem) {
    if (!spendItems(p, row.currency, cost)) return { ok: false, code: -1, row };
  } else {
    // 兜底：数值货币。1＝金币，2＝绑定金币；其它 id 视为不支持（本表 27 行均走道具货币）。
    const id = intOf(row.currency, 0);
    if (id === 1) {
      if (intOf(p.gold, 0) < cost) return { ok: false, code: -1, row };
      p.gold = intOf(p.gold, 0) - cost;
      addDiamondSpent(p, cost);
    } else if (id === 2) {
      if (intOf(p.bindGold, 0) < cost) return { ok: false, code: -1, row };
      p.bindGold = intOf(p.bindGold, 0) - cost;
    } else {
      return { ok: false, code: -1, row };
    }
  }
  const e = st.counts[row.shopId] || { total: 0, period: 0 };
  st.counts[row.shopId] = { total: e.total + want, period: e.period + want };
  p.zhanlingShop = { period: st.period, counts: st.counts };
  const remain = zlShopRemainOf(p, row, now);
  return {
    ok: true,
    code: 0,
    row,
    count: want,
    spendItem: row.isItem ? row.currency : '',
    spendCount: cost,
    grantItem: row.itemShowId,
    grantCount: row.itemCount * want,
    remain,
  };
}

/** 228 用：单条 SCInfo（type=终身剩余，currentPeriodLimit=本期剩余，0 即售罄）。 */
export function zlShopScRow(p: any, row: ZlShopRow, now: number) {
  const rem = zlShopRemainOf(p, row, now);
  return {
    itemId: row.shopId,
    count: 1,
    counter: 1,
    type: rem.lifelong,
    countweek: 1,
    openStatus: 0,
    monthCount: 1,
    currentPeriodLimit: rem.period,
    limitCount: rem.lifelong,
  };
}
