// test/behavior/auction-guard.test.mjs —— Batch 11C P2：161 越权下架 + 162 成交后卖家货款/156 通知/169 记录。
//
// 依据：
//  - client-hot/AuctionManager.ts sellItemDown(t){sendMsgCallBack(C2S_161,{str:t})} —— 161 只应作用于自己的挂牌；
//    客户端「我的出售」页（AuctionSellInfoView）只能看到自己的挂牌，协议层必须自己校验 sellerId。
//  - 官方邮件标题表 server/data/config/MailTitleAndBodyData.txt：
//    market_title=【拍卖行】出售成功 / market_body3=成功出售goodsName{p{0}}，获得p{1}金币（无绑金档）。
//  - client-hot/AuctionRecordInfoItem.ts：BSRecords.type==0 → auction_5（买家「花费…购买了…」）；
//    type!=0 且 nobindMoney>0 → auction_13（卖家「出售了…获得…」）；pmDate 直接进 new Date(ms)。
//  - client-hot/AuctionManager.ts recordInfoReq(){sendMsg(C2S_169,{})} → S2C_169 RecordsList；此前恒空。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

// 干净树（CI 无 server/data）这些模块 import 即读配置表（battlefront 等）⇒ 与既有 behavior 测试同口径：HAS_DATA 才 import。
const { resolveHandler } = HAS_DATA ? await import("../../server/src/core/router.ts") : { resolveHandler: () => null };
const { registerShop } = HAS_DATA ? await import("../../server/src/modules/shop/index.ts") : { registerShop: () => {} };
const { registerActivity } = HAS_DATA ? await import("../../server/src/modules/activity/index.ts") : { registerActivity: () => {} };

// 每个用例一个独立 world，但 router 只注册一次（模块级单例，重复注册会抛）。
const WORLD = {
  auction: [], byId: () => null, allPlayers: () => [], save: () => {},
};
const LIVE = new Set();
const { deps } = makeDeps({
  world: WORLD,
  liveCtxs: LIVE,
  auctionAll: () => WORLD.auction,
  broadcastAuction: () => {},
});
if (HAS_DATA) { registerShop(deps); registerActivity(deps); }
const h161 = resolveHandler(161);
const h162 = resolveHandler(162);
const h169 = resolveHandler(169);

function reset(extra = {}) {
  WORLD.auction = extra.auction ?? [];
  WORLD.byId = extra.byId ?? (() => null);
  WORLD.allPlayers = extra.players ? () => extra.players : () => [];
  WORLD.save = () => {};
  LIVE.clear(); for (const c of extra.liveCtxs ?? []) LIVE.add(c);
}

test('161 非卖家下架：挂牌保留、背包不变、不返回成功帧', { skip: !HAS_DATA && 'no server/data' }, () => {
  const listing = { id: "au-x1", sellerId: "seller-a", tempId: "I0050001", count: 1, price: 100, currency: 0, date: Date.now() };
  reset({ auction: [listing] });
  const thief = makePlayer({ id: "thief-c", name: "thief", lv: 20, items: [] });
  const { ctx, frames } = makeCtx(thief);
  h161({ str: "au-x1" }, ctx, 5);
  assert.equal(WORLD.auction.length, 1, "越权下架不得删除他人挂牌");
  assert.equal(thief.items.length, 0, "越权者不得拿到物品");
  assert.equal(frames.find((f) => f.id === 161 && f.code === 0), undefined, "越权不得回 161 成功帧");
  assert.ok(frames.find((f) => f.id === 20), "应回 S2C_20 错误帧");
});

test('161 本人下架：正常移除挂牌并回包', { skip: !HAS_DATA && 'no server/data' }, () => {
  const listing = { id: "au-x2", sellerId: "seller-a", tempId: "I0050001", count: 1, price: 100, currency: 0, date: Date.now() };
  reset({ auction: [listing] });
  const me = makePlayer({ id: "seller-a", name: "seller", lv: 20, items: [] });
  const { ctx, frames } = makeCtx(me);
  h161({ str: "au-x2" }, ctx, 6);
  assert.equal(WORLD.auction.length, 0, "本人下架应移除挂牌");
  assert.ok(frames.find((f) => f.id === 161 && f.code === 0), "本人下架应回 161 成功帧");
});

test('162 成交：卖家入账 + 双方记录 + 169 可查 + 卖家收 156 通知', { skip: !HAS_DATA && 'no server/data' }, () => {
  const seller = makePlayer({ id: "seller-b", name: "sellerB", lv: 20, money: 1000, gold: 0, items: [], mails: [] });
  const buyer = makePlayer({ id: "buyer-d", name: "buyerD", lv: 20, money: 5000, gold: 0, items: [], mails: [] });
  const listing = { id: "au-x3", sellerId: "seller-b", tempId: "I0050001", count: 1, price: 300, currency: 0, date: Date.now() };
  const sellerCtx = makeCtx(seller);
  reset({ auction: [listing], byId: (id) => (id === "seller-b" ? seller : null), players: [seller, buyer], liveCtxs: new Set([sellerCtx.ctx]) });
  const { ctx, frames } = makeCtx(buyer);
  h162({ str: "au-x3", price: 300, ly: 0 }, ctx, 7);
  assert.equal(WORLD.auction.length, 0, "成交后挂牌应移除");
  assert.equal(Number(buyer.money), 4700, "买家扣款 300");
  assert.equal(Number(seller.money), 1300, "卖家应入账 300（修复前恒不变）");
  assert.ok(Array.isArray(seller.auctionRecords) && seller.auctionRecords.length === 1, "卖家应有 1 条成交记录");
  assert.ok(Array.isArray(buyer.auctionRecords) && buyer.auctionRecords.length === 1, "买家应有 1 条成交记录");
  const rec = seller.auctionRecords[0];
  assert.equal(rec.id, "I0050001");
  assert.equal(Number(rec.nobindMoney), 300);
  assert.equal(Number(rec.type), 1, "卖家记录 type=1（客户端走 auction_13 出售文案）");
  assert.equal(seller.mails.length, 1, "卖家应收到成交邮件");
  assert.equal(seller.mails[0].title, "market_title");
  const mail156 = sellerCtx.frames.find((f) => f.id === 156);
  assert.ok(mail156, "在线卖家应收到 S2C_156 推送");
  const s169 = makeCtx(seller);
  h169({ it: 0 }, s169.ctx, 8);
  const rec169 = s169.frames.find((f) => f.id === 169);
  assert.ok(rec169 && (rec169.body?.recordsList ?? []).length === 1, "169 应回 1 条记录（修复前恒空）");
});
