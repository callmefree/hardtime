/**
 * 拍卖行（P2）。
 *
 * 协议（`client-js/AuctionManager.ts` + `proto/msgmap.json`）：
 *   163 PMSearch   -> PaiMaiList   浏览（买单）
 *   171 PMSearch   -> PaiMaiList   单件详情（同一 itemId 的所有挂牌）
 *   164 AuctionShelvesReq -> PaiMaiList  上架（结果用「我的出售」列表回）
 *   166 IntMsg     -> PaiMaiList   我的出售
 *   161 IdMsg      -> PaiMaiList   下架
 *   162 AuctionBuyReq -> 无配对响应（客户端靠 S2C_10 + 重拉列表刷新）
 *   169 (None)     -> RecordsList  成交记录
 *   170 IdMsg      -> SJShowReq    上架时的建议价（sendMsgCallBack，必须回显 uuid）
 *
 * 官方掉落/成交行情拿不到，这里用一份可编辑的种子数据 `server/data/auction.json`。
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getItem } from '../../core/items.ts';
import { getEquip } from '../shared/equip/equips.ts';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const seedFile = resolve(here, '../../../data/auction.json');

export interface Listing {
  /** 挂牌 id，客户端拿它买卖/下架 */
  id: string;
  sellerId: string;
  tempId: string;
  count: number;
  /** 单价 */
  price: number;
  /** 0 = 金币，1 = 钻石（客户端 AuctionBuyItem 里 type==0 显示金币图标） */
  currency: 0 | 1;
  /** 上架时间（ms） */
  date: number;
}

let seeds: Listing[] = [];

export function loadAuctionSeeds(): Listing[] {
  if (!existsSync(seedFile)) {
    seeds = [];
    return seeds;
  }
  seeds = JSON.parse(readFileSync(seedFile, 'utf8')) as Listing[];
  return seeds;
}

export function seedListings(): Listing[] {
  return seeds;
}

/** AuctionInfoRes：客户端渲染格子用的是 item.tempId/count 与 buy 价格 */
export function listingInfo(l: Listing, name: string) {
  return {
    id: l.id,
    type: l.currency,
    buy: l.price,
    date: Math.floor(l.date / 1000),
    /** >0 表示公示期，客户端只显示倒计时不能买 */
    GSdate: 0,
    sellerId: l.sellerId,
    item: { tempId: l.tempId, uuid: `au-${l.id}`, count: l.count, isBind: 1, itemLv: 1 },
    types: 0,
    count: l.count,
    lv: 1,
    ItemId: l.tempId,
    name,
  };
}

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

// ---------------- 拍卖行 ----------------
// 官方行情/成交表拿不到：市场挂牌来自 `server/data/auction.json`（可编辑），
// 玩家上下架直接增删 `world.auction()`。金额单位沿用客户端约定：currency 0=金币 1=钻石。
function auctionItemName(tid: string): string {
  return getItem(tid)?.name ?? getEquip(tid)?.name ?? tid;
}
function auctionInfo(l: Listing) {
  return listingInfo(l, auctionItemName(l.tempId));
}

export { auctionInfo, auctionItemName };
