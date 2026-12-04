// 第 154 轮：商店信息列表 SMshopInfo 族 228 / 994 / 2031 载荷构造。
// 三只号均为 HOT-only（OLD 表 req/resp 全无），handler 层 isHot gate；OLD 走空 ack。
// 228 ZhanlingShopView  -> SMshopInfo（verNumTab 过滤 ZhanlingShopData）
// 994 FuWenFuliDlg      -> SMshopInfo（职业/批次过滤 FuWenDuihuanData）
// 2031 ZuanShiHuiKuiView -> SMshopInfo（钻石回馈 DiJingShopData）
// 三处客户端都对 limitlist 直接 .filter/.sort/.setData，protobufjs defaults:false 下
// 空 repeated = undefined 会 TypeError，因此 limitlist 恒 >=1 行。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from './core/store.ts';
import { zlShopRowsOf, zlShopScRow } from './modules/shop/zhanlingshop.ts';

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
    const lines = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').split(NL);
    (lines[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为 0 行，payload 层补兜底行 */ }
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

/** 单条 SCInfo：itemId 必须是对应配置表主键；type 非 0（战灵商店 filter(type!==0)）。 */
function scRow(itemId: string, count: number, counter: number) {
  return {
    itemId: String(itemId),
    count: Math.max(1, count),
    counter: Math.max(1, counter),
    type: -1,
    countweek: Math.max(1, count),
    openStatus: 0,
    monthCount: Math.max(1, counter),
    currentPeriodLimit: Math.max(1, counter),
    limitCount: Math.max(1, counter),
  };
}
/** SMshopInfo 外壳；endTime 为秒级时间戳（ZhanlingShopView 用 endTime - getSvrTime() 倒计时）。 */
function shopInfo(list: ReturnType<typeof scRow>[], now: number) {
  return {
    buyCount: list.length,
    buyCount2: list.length,
    limitlist: list.length ? list : [scRow('fallback', 1, 1)],
    endTime: Math.floor(now / 1000) + 7 * 86400,
  };
}

export function zhanlingRows(): string[][] { return table('ZhanlingShopData').rows; }
export function fuwenRows(): string[][] { return table('FuWenDuihuanData').rows; }
export function dijingRows(): string[][] { return table('DiJingShopData').rows; }

/** 228：verNumTab -> ZhanlingShopData（列 verNum）。
 * 第 189 轮：带玩家时用 zlShopScRow 回显剩余（type=终身剩余、currentPeriodLimit=本期剩余），
 * 否则回落到静态 maxBuyCount —— 商店列表要能反映 229 购买后的余量，否则买完仍显示可买。 */
export function payload228(verNumRaw: unknown, now = Date.now(), p?: any) {
  const rows = zlShopRowsOf(intOf(verNumRaw, -1));
  const list = rows.length
    ? rows.map((r) => (p ? zlShopScRow(p, r, now) : scRow(r.shopId, r.itemCount, r.maxBuyCount)))
    : [scRow('ZL_1', 0, 0)]; // 兜底：type=0 会被客户端过滤掉，仅保证 repeated 非空
  return shopInfo(list, now);
}

/** 994：strValue=批次 id、intValue=职业 -> FuWenDuihuanData（列 jobs）。 */
export function payload994(jobRaw: unknown, now = Date.now()) {
  const all = fuwenRows();
  const job = intOf(jobRaw, 0);
  const t = table('FuWenDuihuanData');
  let rows = job > 0 ? all.filter((r) => intOf(at(t, r, 'jobs'), 0) === job) : all;
  if (!rows.length) rows = all;
  const list = rows.map((r) => scRow(at(t, r, 'id'), 1, intOf(at(t, r, 'WeekLimitMaxCount'), 1) < 0 ? 99 : intOf(at(t, r, 'WeekLimitMaxCount'), 1)));
  return shopInfo(list, now);
}

/** 2031：bodyless -> DiJingShopData 全量（客户端按 verNum 自行过滤）。 */
export function payload2031(now = Date.now()) {
  const t = table('DiJingShopData');
  const list = dijingRows().map((r) => scRow(at(t, r, 'shopId'), intOf(at(t, r, 'itemCount'), 1), intOf(at(t, r, 'maxBuyCount'), 1)));
  return shopInfo(list, now);
}

/** 第 186 轮：C2S_996（无包体）-> IntMsg{it} 符文福利红点（1 = 兑换表里有买得起的行）。 */
export function fuwenRedPayload(p: PlayerRecord) {
  const t = table('FuWenDuihuanData');
  const have = (tempId: string): number => {
    const n = Number(tempId);
    if (Number.isFinite(n) && n >= 10000) return n === 10002 ? (p?.money ?? 0) : n === 10004 ? (p?.gold ?? 0) : 0;
    return (p?.items ?? []).filter((i) => i.tempId === tempId).reduce((s, i) => s + (i.count ?? 0), 0);
  };
  const ok = fuwenRows().some((r) => {
    const price = intOf(at(t, r, 'currPrice'), 0);
    if (price <= 0) return true;
    return have(at(t, r, 'itemType')) >= price;
  });
  return { it: ok ? 1 : 0 };
}
