// test/behavior/shop-wallet-limit.test.mjs —— batch25f: RW-011 商店货币与入账一致 / RW-022 日周终生限购与老档兼容 / RW-023 拍卖部分卖出 S2C_10 uptList
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const HAS_SHOP = HAS_DATA && existsSync(new URL('../../server/data/config/ShopData.txt', import.meta.url));
const { resolveHandler } = HAS_SHOP ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerShop } = HAS_SHOP ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const shopShared = HAS_SHOP ? await import('../../server/src/modules/shared/shop/shop.ts') : null;

function countItem(p, tempId) {
  return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

function consumeItems(p, need) {
  for (const n of need) if (countItem(p, n.tempId) < n.count) return false;
  for (const n of need) {
    let left = n.count;
    for (const it of p.items ?? []) {
      if (left <= 0) break;
      if (it.tempId !== n.tempId) continue;
      const take = Math.min(it.count, left);
      it.count -= take;
      left -= take;
    }
    p.items = (p.items ?? []).filter((i) => i.count > 0);
  }
  return true;
}

const CURRENCY_KEYS = new Set([10001, 10002, 10003, 10004, 10023, 10061, 10201, 10202, 11004]);
function pushAttrs(ctx, id, attrs) {
  const cur = attrs.filter((a) => CURRENCY_KEYS.has(a.key));
  const param = attrs.filter((a) => !CURRENCY_KEYS.has(a.key) && a.key >= 20000);
  const stat = attrs.filter((a) => !CURRENCY_KEYS.has(a.key) && a.key < 20000);
  if (stat.length) ctx.send(11, { id, attrs: stat }, 0, 0);
  if (param.length) ctx.send(24, { id, attrs: param }, 0, 0);
  if (cur.length) ctx.send(15, { id, attrs: cur }, 0, 0);
}

function pushWalletAll(ctx, p) {
  pushAttrs(ctx, p.id, [
    { key: 10001, value: String(p.money) },
    { key: 10002, value: String(p.money) },
    { key: 10003, value: String(p.gold) },
    { key: 10004, value: String(p.gold) },
  ]);
}

const WORLD = { auction: [], byId: () => null, allPlayers: () => [], save: () => {} };
const { deps } = makeDeps({
  world: WORLD,
  auctionAll: () => WORLD.auction,
  broadcastAuction: () => {},
  countItem,
  consumeItems,
  pushAttrs,
  pushWalletAll,
  addItemToBag: (ctx, tempId, count) => {
    const p = ctx.player;
    p.items.push({ uuid: 'got-' + tempId + '-' + p.items.length, tempId, count, bag: 0, slot: p.items.length });
    return true;
  },
});

if (HAS_SHOP) registerShop(deps);
const h164 = resolveHandler(164);
const h221 = resolveHandler(221);
const h222 = resolveHandler(222);

test('RW-011: 222 非 10001-10004 货币 (10035 走 bag 0+S2C_10; 11004/10061 走 wallets+S2C_15)，不足拒绝', { skip: !HAS_SHOP && 'no server/data' }, () => {
  for (const [shopId, cid, price, isWallet] of [['Y7_1', '10035', 50, false], ['J11_10002', '11004', 1, true], ['S20_I0020102', '10061', 3, true]]) {
    const p = makePlayer(
      isWallet
        ? { wallets: { [cid]: price + 2 } }
        : { items: [{ uuid: 'c-' + cid, tempId: cid, count: price + 2, bag: 0, slot: 1 }] },
    );
    const { ctx, frames } = makeCtx(p);
    h222({ key: shopId, value: 1 }, ctx, 10);
    assert.ok(frames.find((f) => f.id === 222 && f.code === 0), `${shopId} (${cid}) 应购买成功`);
    if (isWallet) {
      assert.equal(p.wallets[cid], 2, `${cid} 应从 wallets 扣去 ${price}`);
      const f15 = frames.find((f) => f.id === 15);
      assert.ok(f15 && f15.body?.attrs?.some((a) => a.key === Number(cid) && a.value === '2'), `${cid} 扣费应推 S2C_15`);
    } else {
      assert.equal(countItem(p, cid), 2, `${cid} 应从 bag 0 扣去 ${price}`);
      const f10 = frames.find((f) => f.id === 10);
      assert.ok(f10 && f10.body?.uptList?.length === 1 && f10.body.uptList[0].count === 2, `${cid} 扣费应推 S2C_10 uptList`);
    }

    // 再买一次：余额 2 < price (或对 J11_10002 连买 2 个)
    const needFail = price <= 2 ? 3 : 1;
    const { ctx: ctx2, frames: frames2 } = makeCtx(p);
    h222({ key: shopId, value: needFail }, ctx2, 11);
    assert.equal(frames2.find((f) => f.id === 222), undefined, `${shopId} 余额不足应被拒绝`);
    assert.ok(frames2.find((f) => f.id === 20), `${shopId} 余额不足应回 S2C_20`);
  }
});

test('RW-011: 222 公会贡献 (moneyType=0) 扣 gongXian 并推 20001', { skip: !HAS_SHOP && 'no server/data' }, () => {
  const p = makePlayer({
    guild: { id: 'g1', name: 'G', members: [{ id: 'pmwfpcy8646b', name: 'test1', lv: 1, vocation: 1, rank: 1, zhanli: 100, weekCount: 0, tatalContributor: 0, gongXian: 100 }] },
  });
  const { ctx, frames } = makeCtx(p);
  h222({ key: 'S3_I0030001', value: 1 }, ctx, 12);
  assert.ok(frames.find((f) => f.id === 222 && f.code === 0), '公会贡献购买应成功');
  assert.ok(p.guild.members[0].gongXian < 100, '应扣减 gongXian');
  assert.ok(frames.find((f) => f.id === 24 && f.body?.attrs?.some((a) => a.key === 20001)), '应推 20001 刷新');
});

test('RW-022: 日/周/终生限购重置与老档 number 兼容', { skip: !HAS_SHOP && 'no server/data' }, () => {
  assert.equal(typeof shopShared?.readShopBought, 'function', 'shop.ts 应导出 readShopBought');
  assert.equal(typeof shopShared?.recordShopBought, 'function', 'shop.ts 应导出 recordShopBought');

  // 2026-12-08 (周二) 10:00 UTC+8
  const tue = new Date('2026-12-08T10:00:00+08:00').getTime();
  const wed = new Date('2026-12-09T00:05:00+08:00').getTime();
  const nextMon = new Date('2026-12-14T00:05:00+08:00').getTime();

  // 日限购跨日重置、周限购跨日不重置、跨周一重置、life 永不重置
  let rec = shopShared.recordShopBought(undefined, 5, tue);
  assert.equal(rec.day, 5);
  assert.equal(rec.week, 5);
  assert.equal(rec.life, 5);

  const onWed = shopShared.readShopBought(rec, wed);
  assert.equal(onWed.day, 0, '跨日 day 应清零');
  assert.equal(onWed.week, 5, '同周跨日 week 不应清零');
  assert.equal(onWed.life, 5, 'life 不应清零');

  const onNextMon = shopShared.readShopBought(rec, nextMon);
  assert.equal(onNextMon.day, 0, '跨周 day 应清零');
  assert.equal(onNextMon.week, 0, '跨周一 0 点 week 应清零');
  assert.equal(onNextMon.life, 5, 'life 永不重置');

  // 老档 number 兼容读为 life
  const legacy = shopShared.readShopBought(32, tue);
  assert.equal(legacy.life, 32, '老档 number 应兼容读为 life');
  assert.equal(legacy.day, 0);
  assert.equal(legacy.week, 0);

  // 端到端 221/222：老档 S2_I0010001 (lifeLimit=32) 已买 32 次应被拒
  const p = makePlayer({ gold: 10000, shopBought: { S2_I0010001: 32 } });
  const { ctx: c221, frames: f221 } = makeCtx(p);
  h221({}, c221, 20);
  const row221 = f221[0]?.body?.limitlist?.find((x) => x.itemId === 'S2_I0010001');
  assert.equal(row221?.type, 0, '老档 lifeLimit 剩余应为 0');
  const { ctx: c222, frames: f222 } = makeCtx(p);
  h222({ key: 'S2_I0010001', value: 1 }, c222, 21);
  assert.equal(f222.find((f) => f.id === 222), undefined, '老档 lifeLimit 满应拒绝购买');
});

test('RW-023: 164 拍卖部分卖出应推带 tar==curr 的 S2C_10 uptList', { skip: !HAS_SHOP && 'no server/data' }, () => {
  WORLD.auction = [];
  const p = makePlayer({
    lv: 20, items: [{ uuid: 'au-stack-1', tempId: 'I0050001', count: 5, bag: 0, slot: 3 }],
  });
  const { ctx, frames } = makeCtx(p);
  h164({ id: 'au-stack-1', itemX: 0, itemY: 3, count: 2, ykPrice: 100, type: 0 }, ctx, 30);
  assert.equal(p.items[0].count, 3, '剩余数量应为 3');
  const f10 = frames.find((f) => f.id === 10);
  assert.ok(f10, '部分卖出必须发 S2C_10');
  assert.equal(f10.body.delList.length, 0);
  assert.equal(f10.body.uptList.length, 1);
  const u = f10.body.uptList[0];
  assert.equal(u.uuid, 'au-stack-1');
  assert.equal(u.count, 3);
  assert.equal(u.currIndexX, 0);
  assert.equal(u.currIndexY, 3);
  assert.equal(u.tarIndexX, 0);
  assert.equal(u.tarIndexY, 3);
});
