/**
 * 商店（ShopData.txt）
 *
 * 客户端 `ShopManager.initShopData()` 直接读配置表构建商品列表，
 * 服务端只需要提供两件事：
 *   1. 限购次数（S2C_221 SCInfoList.limitlist，key 是 **shopId** 而不是 itemId）
 *   2. 购买结算（C2S_222 SImap{key:count, value:shopId}）
 */
import { readFileSync } from 'node:fs';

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
  const text = readFileSync(new URL('../data/config/ShopData.txt', import.meta.url).pathname, 'utf8');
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
