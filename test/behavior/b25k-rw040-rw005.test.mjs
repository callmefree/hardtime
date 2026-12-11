// test/behavior/b25k-rw040-rw005.test.mjs —— batch25k (RW-040: 1752 补推 1751; RW-005: 13 个官服实证钱包资源)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

if (!HAS_DATA) {
  test('b25k-rw040-rw005 :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const { grantKindOf } = await import('../../server/src/core/grant.ts');
  const { zhRows } = await import('../../server/src/modules/shared/activity/zhaohui.ts');
  const { allShop } = await import('../../server/src/modules/shared/shop/shop.ts');

  const { deps } = makeDeps({
    world: {
      players: [],
      data: { players: [] },
      allPlayers: () => [],
      byId: () => null,
      byName: () => null,
      save: () => {},
    },
    pushAttrs: (ctx, id, attrs) => ctx.push(15, { id, attrs: attrs.map((a) => ({ key: a.key, value: String(a.value) })) }, 0, 0),
    addItemToBag: () => true,
  });
  registerRechargeGift(deps);
  registerShop(deps);

  test('RW-040 :: 1752 召回活动领奖成功后补推 1751 (it3=2)', async () => {
    const rows = zhRows();
    assert.ok(rows.length > 0, 'MTRecallData 应至少有一行');
    const firstId = Number(rows[0].id);
    const p = makePlayer({ id: 'p-rw040', zhaohui: { progress: { [String(firstId)]: 9999 }, claimed: [], bindCode: '', isBindPlayer: 0, isReward: 0 } });
    const { ctx, frames } = makeCtx(p);
    const h1752 = resolveHandler(1752);
    assert.ok(h1752, '1752 handler 应已注册');
    await h1752({ it: firstId }, ctx, 1);

    const ack = frames.find((m) => m.id === 1752);
    assert.ok(ack, '应回包 1752');
    assert.equal(ack.code, 0, '1752 应成功');

    const push1751 = frames.find((m) => m.id === 1751 && m.via === 'push');
    assert.ok(push1751, '1752 成功后应补推 1751');
    const row0 = push1751.body?.rewardData?.find((r) => r.it1 === firstId);
    assert.ok(row0, '1751 rewardData 应包含领取行');
    assert.equal(row0.it3, 2, '1751 补推后该行状态应更新为 it3=2 (已领)');
  });

  const CONFIRMED_WALLET_IDS = [
    '10017', '10034', '10036', '10037', '10039', '10040',
    '10060', '10061', '10062', '10065', '10066', '11004', '11005',
  ];
  const DEFERRED_ITEM_IDS = ['10035', '10063', '10064', '11001', '10203', '10204'];

  test('RW-005 :: 13 个官服 S2C_15 实证资源 grantKindOf === wallet；6 个证据不足保持 item', () => {
    for (const id of CONFIRMED_WALLET_IDS) {
      assert.equal(grantKindOf(id), 'wallet', '官服 S2C_15 实证资源 ' + id + ' 应归类为 wallet');
    }
    for (const id of DEFERRED_ITEM_IDS) {
      assert.equal(grantKindOf(id), 'item', '证据不足资源 ' + id + ' 应保持 item');
    }
  });

  test('RW-005 :: 222 商店购买用 11004/11005/10061 扣 p.wallets 并推 S2C_15', async () => {
    const row = allShop().find((r) => r.moneyType === 11004 && r.price > 0 && r.needLv <= 10);
    assert.ok(row, 'ShopData 应存在 moneyType=11004 商品');
    const p = makePlayer({ id: 'p-rw005-shop', lv: 80, wallets: { '11004': row.price + 50 } });
    const { ctx, frames } = makeCtx(p);
    const h222 = resolveHandler(222);
    assert.ok(h222, '222 handler 应已注册');
    await h222({ key: row.shopId, value: 1 }, ctx, 2);

    const ack = frames.find((m) => m.id === 222 && m.code === 0);
    assert.ok(ack, '222 购买应成功');
    assert.equal(p.wallets['11004'], 50, '应扣减 p.wallets["11004"]');
    const p15 = frames.find((m) => m.id === 15 && m.body?.attrs?.some((a) => a.key === 11004 && a.value === '50'));
    assert.ok(p15, '应推送 S2C_15 key=11004 value=50');
  });
}
