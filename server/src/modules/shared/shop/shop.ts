/**
 * 商店（ShopData.txt）
 *
 * 客户端 `ShopManager.initShopData()` 直接读配置表构建商品列表，
 * 服务端只需要提供两件事：
 *   1. 限购次数（S2C_221 SCInfoList.limitlist，key 是 **shopId** 而不是 itemId）
 *   2. 购买结算（C2S_222 SImap{key:count, value:shopId}）
 */
import { readFileSync } from 'node:fs';
import { dailyDayKey } from '../task/dailytask.ts';

export interface ShopRow {
  shopId: string;
  itemId: string;
  itemCount: number;
  itemName: string;
  moneyType: number;
  price: number;
  maxBuyCount: number;
  /** 个人限购（-1 = 不限） */
  personLimit: number;
  /** 周限购 */
  weekLimit: number;
  /** 商品页类型（ShopDlg 的 tab） */
  type: number;
  /** 解锁等级（buylv 的第二段） */
  needLv: number;
  /** 终生限购（映射到客户端的 lifeCount） */
  lifeLimit: number;
  raw: string[];
}

// 表头（ShopData.txt 第 1 行）真实顺序，直接解析表头更稳
const COLS = [
  'shopId', 'itemId', 'itemId1', 'itemCount', 'itemName', 'moneyType',
  'oldPrice', 'currPrice', 'discount', 'personLimitMaxCount', 'lifeMaxCount',
  'buyDay', 'buylv', 'maxBuyCount', 'defaultcount', 'showDay', 'index', 'type',
  'isShow', 'iconType', 'serverLimitMaxCount', 'jingjiLv', 'WeekLimitMaxCount',
  'monthLimitMaxCount', 'updateLun', 'isShare', 'crossJingjiLv',
  'battlefieldLv', 'verNum',
];

let cache: Map<string, ShopRow> | null = null;

export function loadShop(): Map<string, ShopRow> {
  if (cache) return cache;
  const text = readFileSync(new URL('../../../../data/config/ShopData.txt', import.meta.url).pathname, 'utf8');
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<string, ShopRow>();
  for (const line of rows.slice(2)) {
    const r = line.split('`');
    const get = (k: string) => r[COLS.indexOf(k)] ?? '';
    const shopId = get('shopId');
    if (!shopId) continue;
    map.set(shopId, {
      shopId,
      itemId: get('itemId'),
      itemCount: Number(get('itemCount')) || 1,
      itemName: get('itemName'),
      moneyType: Number(get('moneyType')) || 0,
      price: Number(get('currPrice')) || 0,
      maxBuyCount: Number(get('maxBuyCount')) || 0,
      personLimit: Number(get('personLimitMaxCount')) || -1,
      weekLimit: Number(get('WeekLimitMaxCount')) || -1,
      type: Number(get('type')) || 0,
      needLv: Number((get('buylv').split(',')[1] ?? '0')) || 0,
      lifeLimit: Number(get('lifeMaxCount')) || -1,
      raw: r,
    });
  }
  cache = map;
  return map;
}

export function getShop(shopId: string): ShopRow | undefined {
  return loadShop().get(shopId);
}

export function allShop(): ShopRow[] {
  return [...loadShop().values()];
}

/** 货币字段语义（NetAttConst）：10001 money / 10002 绑金 / 10003 gold / 10004 绑金条 */
export type Purse = 'money' | 'gold';

export function purseOf(moneyType: number): Purse | null {
  if (moneyType === 10001 || moneyType === 10002) return 'money';
  if (moneyType === 10003 || moneyType === 10004) return 'gold';
  return null;
}

/** 数字 id 的「虚拟道具」（如 10063 金票）直接按货币累加，避免进背包显示不出图标 */
export function isVirtualItem(itemId: string): boolean {
  return /^\d+$/.test(itemId);
}

/* ------------------------------------------------------------------ *
 * 声望商店（ShengWangShopData.txt）
 *
 * 客户端 `ShengWangShopManager.refreshDatas(t)` 吃 `S2C_223 SCInfoList.limitlist`，
 * 每项 `setShopData(itemId, count, counter, type)`；购买走 `C2S_224 SImap{key:count, value:shopId}`
 * （**和普通商店相反**：222 是 key=shopId/value=count，224 是 key=count/value=shopId），
 * 回包 `S2C_224 Int3StrMsg{intValue:count, intValue2:counter, intValue3:type, strValue:shopId}`。
 * ------------------------------------------------------------------ */
export interface SwShopRow {
  shopId: string;
  itemId: string;
  itemCount: number;
  itemName: string;
  moneyType: number;
  price: number;
  /** 声望类型（ShengWangData.type） */
  swType: number;
  personLimit: number;
  lifeLimit: number;
  maxBuyCount: number;
  needLv: number;
}

const SW_COLS = [
  'shopId', 'itemId', 'itemCount', 'itemName', 'moneyType', 'currPrice', 'type',
  'sheangwangType', 'personLimitMaxCount', 'lifeMaxCount', 'buyDay', 'buylv',
  'maxBuyCount', 'defaultcount', 'showDay', 'showClasss',
];

function num(v: string | undefined, dflt = 0): number {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : dflt;
}

let swRows: SwShopRow[] | null = null;
let swMap: Map<string, SwShopRow> | null = null;

export function loadShengWang(): SwShopRow[] {
  if (swRows) return swRows;
  const text = readFileSync(new URL('../../../../data/config/ShengWangShopData.txt', import.meta.url).pathname, 'utf8');
  const lines = text.split('\n');
  const head = (lines[0] ?? '').split('`').map((x) => x.trim());
  const idx = (name: string) => head.indexOf(name);
  const rows: SwShopRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('`');
    if (c.length < head.length - 2) continue;
    const shopId = (c[idx('shopId')] ?? '').trim();
    if (!/^[A-Za-z]/.test(shopId)) continue;
    const buylv = String(c[idx('buylv')] ?? '').split(',');
    rows.push({
      shopId,
      itemId: (c[idx('itemId')] ?? '').trim(),
      itemCount: num(c[idx('itemCount')], 1),
      itemName: (c[idx('itemName')] ?? '').trim(),
      moneyType: num(c[idx('moneyType')]),
      price: num(c[idx('currPrice')]),
      swType: num(c[idx('type')]),
      personLimit: num(c[idx('personLimitMaxCount')], -1),
      lifeLimit: num(c[idx('lifeMaxCount')], -1),
      maxBuyCount: num(c[idx('maxBuyCount')], 1),
      needLv: num(buylv[1], 1),
    });
  }
  swRows = rows;
  swMap = new Map(rows.map((r) => [r.shopId, r]));
  return rows;
}

export function allSwShop(): SwShopRow[] {
  loadShengWang();
  return swRows!;
}

export function getSwShop(id: string): SwShopRow | undefined {
  loadShengWang();
  return swMap!.get(id);
}

/* ------------------------------------------------------------------ *
 * 神秘商店（ShenMiShopData.txt）
 *
 * `C2S_226 Int2Msg{it1:Maintype, it2:subtype}` → `S2C_226 SMshopInfo{buyCount, buyCount2, limitlist}`；
 * `buyCount` = 本周剩余次数、`buyCount2` = 本周总次数（客户端的「N/M」）。
 * `C2S_227 SImap{key:shopId, value:1}` → `S2C_227 Int4StrMsg`（这条 key 才是 shopId，和 224 相反）。
 * ------------------------------------------------------------------ */
export interface SmShopRow {
  shopId: string;
  itemId: string;
  itemShowId: string;
  itemCount: number;
  itemName: string;
  moneyType: number;
  price: number;
  maxBuyCount: number;
  index: number;
  mainType: number;
  subType: number;
  personLimit: number;
  weekLimit: number;
}

const SM_COLS = [
  'shopId', 'itemId', 'itemShowId', 'itemCount', 'itemName', 'moneyType', 'itemType',
  'currPrice', 'maxBuyCount', 'index', 'monthLimitMaxCount', 'WeekLimitMaxCount',
  'lifeMaxCount', 'personLimitMaxCount', 'Maintype', 'subtype',
];

let smRows: SmShopRow[] | null = null;
let smMap: Map<string, SmShopRow> | null = null;

export function loadShenMi(): SmShopRow[] {
  if (smRows) return smRows;
  const text = readFileSync(new URL('../../../../data/config/ShenMiShopData.txt', import.meta.url).pathname, 'utf8');
  const lines = text.split('\n');
  const head = (lines[0] ?? '').split('`').map((x) => x.trim());
  const idx = (name: string) => head.indexOf(name);
  const rows: SmShopRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('`');
    if (c.length < head.length - 2) continue;
    const shopId = (c[idx('shopId')] ?? '').trim();
    if (!/^Fb_\d/.test(shopId)) continue;
    rows.push({
      shopId,
      itemId: (c[idx('itemId')] ?? '').trim(),
      itemShowId: (c[idx('itemShowId')] ?? '').trim() || (c[idx('itemId')] ?? '').trim(),
      itemCount: num(c[idx('itemCount')], 1),
      itemName: (c[idx('itemName')] ?? '').trim(),
      moneyType: num(c[idx('moneyType')]),
      price: num(c[idx('currPrice')]),
      maxBuyCount: num(c[idx('maxBuyCount')], 1),
      index: num(c[idx('index')]),
      mainType: num(c[idx('Maintype')]),
      subType: num(c[idx('subtype')]),
      personLimit: num(c[idx('personLimitMaxCount')], -1),
      weekLimit: num(c[idx('WeekLimitMaxCount')], -1),
    });
  }
  smRows = rows;
  smMap = new Map(rows.map((r) => [r.shopId, r]));
  return rows;
}

export function allSmShop(): SmShopRow[] {
  loadShenMi();
  return smRows!;
}

export function getSmShop(id: string): SmShopRow | undefined {
  loadShenMi();
  return smMap!.get(id);
}

/** 商店限购台账（日/周/终生）：日按本地 00:00（dailyDayKey），周按本地周一 00:00。 */
export interface ShopBoughtEntry {
  day: number;
  dayStamp: string;
  week: number;
  weekStamp: string;
  life: number;
}

/** 当前时间所在周的周一本地日期键（与 dailyDayKey 同口径）。 */
export function weekDayKey(now = Date.now()): string {
  const d = new Date(now);
  const diff = (d.getDay() + 6) % 7;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff);
  return dailyDayKey(mon.getTime());
}

/** 读取商店限购计数：兼容老档单值 number（读作 life，不丢历史已购次数）。 */
export function readShopBought(raw: number | ShopBoughtEntry | undefined, now = Date.now()): ShopBoughtEntry {
  const dayStamp = dailyDayKey(now);
  const weekStamp = weekDayKey(now);
  if (typeof raw === 'number') {
    return { day: 0, dayStamp, week: 0, weekStamp, life: Math.max(0, Math.floor(raw) || 0) };
  }
  if (raw && typeof raw === 'object') {
    return {
      day: raw.dayStamp === dayStamp ? Math.max(0, Math.floor(Number(raw.day) || 0)) : 0,
      dayStamp,
      week: raw.weekStamp === weekStamp ? Math.max(0, Math.floor(Number(raw.week) || 0)) : 0,
      weekStamp,
      life: Math.max(0, Math.floor(Number(raw.life) || 0)),
    };
  }
  return { day: 0, dayStamp, week: 0, weekStamp, life: 0 };
}

/** 累加一次购买后的限购计数。 */
export function recordShopBought(raw: number | ShopBoughtEntry | undefined, count: number, now = Date.now()): ShopBoughtEntry {
  const cur = readShopBought(raw, now);
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return {
    day: cur.day + n,
    dayStamp: cur.dayStamp,
    week: cur.week + n,
    weekStamp: cur.weekStamp,
    life: cur.life + n,
  };
}
