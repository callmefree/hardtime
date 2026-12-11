// test/behavior/pass-gift-25g.test.mjs —— batch25g (RW-013: 904/906, RW-014: 1434/1437/1439)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

if (!HAS_DATA) {
  test('pass-gift-25g :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { world } = await import('../../server/src/core/store.ts');

  let active = null;
  registerRechargeGift({
    grantSignItems(_c, p, row) {
      if (!active) return;
      for (const [tid, cnt] of row.items) {
        active.granted.push([tid, cnt]);
        if (tid === '10002' || tid === '10004') p.gold = (p.gold ?? 0) + cnt;
        else if (tid === '10003') p.money = (p.money ?? 0) + cnt;
        else p.bag.push({ tempId: tid, count: cnt });
      }
    },
    addItemToBag(_c, tid, cnt) {
      if (!active) return;
      active.granted.push([tid, cnt]);
      active.player.bag.push({ tempId: tid, count: cnt });
    },
    pushGoldAll() {},
    pushMoneyAll() {},
    ackCode(c, id, code, uuid) { c.send(id, null, code, uuid); },
    world: { save() { if (active) active.saves++; } },
  });

  function makeHarness() {
    let saves = 0;
    const origSave = world?.save?.bind(world);
    if (world) world.save = () => { saves++; };

    const player = {
      uuid: 'u-25g-1',
      name: 'Tester25g',
      gold: 10000,
      money: 1000,
      bag: [],
      attrs: [],
    };
    const granted = [];
    const sent = [];
    const pushed = [];
    const ctx = {
      player,
      send(id, data, code = 0, uuid) { sent.push({ id, data, code, uuid }); },
      push(id, data, code = 0, uuid) { pushed.push({ id, data, code, uuid }); },
      log() {},
    };

    active = { player, granted, saves: 0 };
    return {
      player,
      granted,
      sent,
      pushed,
      getSaves: () => active ? active.saves : saves,
      restore: () => { active = null; if (world && origSave) world.save = origSave; },
      call(id, d) {
        const h = resolveHandler(id);
        assert.ok(h, 'handler ' + id + ' must exist');
        h(d, ctx, player.uuid);
      },
    };
  }

  test('904 愚人节通行证：真发奖 + 落台账 + 存盘 + 重复领拒 + 903刷新', () => {
    const h = makeHarness();
    try {
      h.call(904, { it1: -1, it2: 0 });
      assert.ok(h.granted.length > 0, '904 must grant items');
      assert.ok(h.getSaves() > 0, '904 must call world.save()');
      assert.ok(h.player.aprilFools?.passClaimed?.length > 0, '904 must record passClaimed ledger');

      const prevCount = h.granted.length;
      h.call(904, { it1: -1, it2: 0 });
      assert.equal(h.granted.length, prevCount, '904 repeat claim must not grant again');
      const lastSent = h.sent[h.sent.length - 1];
      assert.equal(lastSent.code, -1, '904 repeat claim must return code -1');

      h.call(903, null);
      const p903 = h.sent.find((x) => x.id === 903)?.data;
      assert.ok(p903?.list?.some((r) => r.it2 === 2), '903 panel must reflect claimed status it2=2');
    } finally {
      h.restore();
    }
  });

  test('906 愚人节礼包：真发奖 + 落台账 + 存盘 + 限购拒 + 905刷新', () => {
    const h = makeHarness();
    try {
      h.call(906, { intValue: 1, strValue: '1' });
      assert.ok(h.granted.length > 0, '906 must grant items');
      assert.ok(h.getSaves() > 0, '906 must call world.save()');
      assert.equal(h.player.aprilFools?.giftBought?.['1:1'], 1, '906 must record giftBought ledger');

      const prevCount = h.granted.length;
      h.call(906, { intValue: 1, strValue: '1' });
      assert.equal(h.granted.length, prevCount, '906 repeat beyond buyNum must not grant');
      const lastSent = h.sent[h.sent.length - 1];
      assert.equal(lastSent.code, -1, '906 repeat beyond buyNum must return code -1');

      h.call(905, { it: 1 });
      const p905 = h.sent.find((x) => x.id === 905)?.data;
      assert.equal(p905?.list?.find((r) => r.strValue === '1')?.intValue, 1, '905 panel must reflect bought count');
    } finally {
      h.restore();
    }
  });

  test('1434 国庆通行证：真发奖 + 落台账 + 存盘 + 重复领拒 + 1433刷新', () => {
    const h = makeHarness();
    try {
      h.call(1434, { it1: -1, it2: 0 });
      assert.ok(h.granted.length > 0, '1434 must grant items');
      assert.ok(h.getSaves() > 0, '1434 must call world.save()');
      assert.ok(h.player.elevenAct?.passClaimed?.length > 0, '1434 must record passClaimed ledger');

      const prevCount = h.granted.length;
      h.call(1434, { it1: -1, it2: 0 });
      assert.equal(h.granted.length, prevCount, '1434 repeat claim must not grant again');
      const lastSent = h.sent[h.sent.length - 1];
      assert.equal(lastSent.code, -1, '1434 repeat claim must return code -1');

      h.call(1433, null);
      const p1433 = h.sent.find((x) => x.id === 1433)?.data;
      assert.ok(p1433?.list?.some((r) => r.it2 === 2), '1433 panel must reflect claimed status it2=2');
    } finally {
      h.restore();
    }
  });

  test('1437 国庆礼包：真发奖 + 落台账 + 存盘 + 限购拒 + 1436刷新', () => {
    const h = makeHarness();
    try {
      h.call(1437, { intValue: 1, strValue: '1' });
      assert.ok(h.granted.length > 0, '1437 must grant items');
      assert.ok(h.getSaves() > 0, '1437 must call world.save()');
      assert.equal(h.player.elevenAct?.giftBought?.['1:1'], 1, '1437 must record giftBought ledger');

      const prevCount = h.granted.length;
      h.call(1437, { intValue: 1, strValue: '1' });
      assert.equal(h.granted.length, prevCount, '1437 repeat beyond buyNum must not grant');
      const lastSent = h.sent[h.sent.length - 1];
      assert.equal(lastSent.code, -1, '1437 repeat beyond buyNum must return code -1');

      h.call(1436, { it: 1 });
      const p1436 = h.sent.find((x) => x.id === 1436)?.data;
      assert.equal(p1436?.list?.find((r) => r.strValue === '1')?.intValue, 1, '1436 panel must reflect bought count');
    } finally {
      h.restore();
    }
  });

  test('1439 国庆兑换：真发奖 + 落台账 + 存盘 + 限购拒', () => {
    const h = makeHarness();
    try {
      h.call(1439, { intValue: 1, strValue: '2' });
      assert.ok(h.granted.length > 0, '1439 must grant items');
      assert.ok(h.getSaves() > 0, '1439 must call world.save()');
      assert.equal(h.player.elevenAct?.exchangeBought?.['2'], 1, '1439 must record exchangeBought ledger');

      const prevCount = h.granted.length;
      h.call(1439, { intValue: 1, strValue: '2' });
      assert.equal(h.granted.length, prevCount, '1439 repeat beyond buyNum must not grant');
      const lastPushed = h.pushed[h.pushed.length - 1];
      assert.equal(lastPushed.code, -1, '1439 repeat beyond buyNum must return code -1');
    } finally {
      h.restore();
    }
  });
}
