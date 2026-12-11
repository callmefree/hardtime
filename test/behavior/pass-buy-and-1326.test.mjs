// test/behavior/pass-buy-and-1326.test.mjs —— batch25i (RW-017: 1328/1435/911/750, RW-018: 1326, RW-019: 492/10023)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

if (!HAS_DATA) {
  test('pass-buy-and-1326 :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { registerTask } = await import('../../server/src/modules/task/index.ts');
  const { grantKindOf } = await import('../../server/src/core/grant.ts');

  let saves = 0;
  let activeGranted = [];
  let activePushedAttrs = [];

  const { deps } = makeDeps({
    world: {
      players: [],
      data: { players: [] },
      allPlayers: () => [],
      byId: () => null,
      byName: () => null,
      save: () => { saves++; },
    },
    boughtFund: (p, type) => !!p?.funds?.[type],
    b4Commit: (ctx, p, r) => {
      for (const g of r.grants ?? []) {
        activeGranted.push([g.tempId, g.count]);
        p.bag = p.bag ?? [];
        p.bag.push({ tempId: g.tempId, count: g.count });
      }
      for (const k of Object.keys(r.state ?? {})) p[k] = r.state[k];
    },
    pushAttrs: (ctx, id, attrs, code = 0) => {
      activePushedAttrs.push({ id, attrs });
      ctx.push(15, { id, attrs }, code, 0);
    },
    grantSignItems: (ctx, p, row) => {
      for (const [tid, n] of row.items) {
        activeGranted.push([tid, n]);
        const kind = grantKindOf(tid);
        if (kind === 'huan') {
          p.huanCoin = (p.huanCoin ?? 0) + n;
          ctx.push(15, { id: String(p.id), attrs: [{ key: 10023, value: String(p.huanCoin) }] }, 0, 0);
        } else if (kind === 'gold') {
          p.gold = (p.gold ?? 0) + n;
        } else if (kind === 'money') {
          p.money = (p.money ?? 0) + n;
        } else {
          p.bag = p.bag ?? [];
          p.bag.push({ tempId: tid, count: n });
        }
      }
    },
    grantFwItem: (ctx, tid, n) => {
      const p = ctx.player;
      activeGranted.push([tid, n]);
      const kind = grantKindOf(tid);
      if (kind === 'huan') {
        p.huanCoin = (p.huanCoin ?? 0) + n;
        ctx.push(15, { id: String(p.id), attrs: [{ key: 10023, value: String(p.huanCoin) }] }, 0, 0);
      } else {
        p.bag = p.bag ?? [];
        p.bag.push({ tempId: tid, count: n });
      }
    },
    addItemToBag: (ctx, tid, n) => {
      const p = ctx.player;
      activeGranted.push([tid, n]);
      p.bag = p.bag ?? [];
      p.bag.push({ tempId: tid, count: n });
    },
  });

  registerActivity(deps);
  registerRechargeGift(deps);
  registerTask(deps);

  function resetTrackers() {
    saves = 0;
    activeGranted = [];
    activePushedAttrs = [];
  }

  for (const [msgId, panelId, label] of [
    [1328, 1313, '半周年战令 1328'],
    [1435, 1433, '十一战令 1435'],
    [911, 903, '愚人节战令 911'],
    [750, 736, '春节战令 750'],
  ]) {
    test(`RW-017 :: ${label} 扣绑钻加点数+推面板+余额不足拒`, () => {
      resetTrackers();
      const h = resolveHandler(msgId);
      assert.ok(h, `handler ${msgId} must exist`);

      // 1. 余额不足应拒绝
      const pPoor = makePlayer({ id: 'p-poor', gold: 10, lv: 10 });
      const cPoor = makeCtx(pPoor);
      h({ it: 50 }, cPoor.ctx, pPoor.id);
      const rejectFrame = cPoor.frames.find((f) => f.id === msgId && f.code === -1);
      assert.ok(rejectFrame, `${msgId} must reject with code -1 when gold insufficient`);
      assert.equal(pPoor.gold, 10, 'poor player gold must not change');
      if (msgId === 750) {
        assert.ok(!pPoor.springPass, '750 must not unlock springPass for free');
      }

      // 2. 余额充足应扣费、加点、推面板及 S2C_15、存盘
      resetTrackers();
      const pRich = makePlayer({ id: 'p-rich', gold: 200, lv: 10 });
      const cRich = makeCtx(pRich);
      h({ it: 50 }, cRich.ctx, pRich.id);
      const okFrame = cRich.frames.find((f) => f.id === msgId && f.code === 0);
      assert.ok(okFrame, `${msgId} must succeed with code 0`);
      assert.equal(pRich.gold, 150, `${msgId} must deduct 50 gold`);
      assert.equal(okFrame.body?.count, 50, `${msgId} response FundInfo.count must be 50`);
      const panelPush = cRich.frames.find((f) => f.id === panelId && f.code === 0);
      assert.ok(panelPush, `${msgId} must push panel ${panelId}`);
      assert.equal(panelPush.body?.count, 50, `pushed ${panelId} count must be 50`);
      const attrPush = cRich.frames.find((f) => f.id === 15);
      assert.ok(attrPush, `${msgId} must push S2C_15 currency refresh`);
      assert.ok(saves > 0, `${msgId} must call world.save()`);
    });
  }

  test('RW-018 :: 1326 半周年累充礼包：未达标拒 + 达标真发奖落台账推1327 + 重复领拒', () => {
    resetTrackers();
    const h1326 = resolveHandler(1326);
    const h1327 = resolveHandler(1327);
    assert.ok(h1326 && h1327, '1326 & 1327 must exist');

    // 未达标拒
    const pLow = makePlayer({ id: 'p-low', recharge: { total: 0, orders: [], claimed: [] } });
    const cLow = makeCtx(pLow);
    h1326({ intValue: 0, strValue: '1' }, cLow.ctx, pLow.id);
    assert.ok(cLow.frames.some((f) => f.id === 1326 && f.code === -1), '1326 must reject when total < need');
    assert.equal(activeGranted.length, 0);

    // 达标真发奖
    resetTrackers();
    const pOk = makePlayer({ id: 'p-ok', recharge: { total: 9999999, orders: [], claimed: [] } });
    const cOk = makeCtx(pOk);
    h1326({ intValue: 0, strValue: '1' }, cOk.ctx, pOk.id);
    assert.ok(cOk.frames.some((f) => f.id === 1326 && f.code === 0), '1326 must succeed when total >= need');
    assert.ok(activeGranted.length > 0, '1326 must grant HalfYearGift3Data awards');
    assert.ok(pOk.yj?.hy?.['1'] > 0, '1326 must record p.yj.hy ledger');
    assert.ok(saves > 0, '1326 must save');
    const p1327 = cOk.frames.find((f) => f.id === 1327 && f.code === 0);
    assert.ok(p1327, '1326 must push S2C_1327');
    assert.ok(p1327.body?.robotTask?.some((r) => r.id === '1' && r.status === 3), '1327 must reflect claimed status=3 for id=1');

    // 重复领拒
    resetTrackers();
    const cDup = makeCtx(pOk);
    h1326({ intValue: 0, strValue: '1' }, cDup.ctx, pOk.id);
    assert.ok(cDup.frames.some((f) => f.id === 1326 && f.code === -1), '1326 must reject duplicate claim');
    assert.equal(activeGranted.length, 0);
  });

  test('RW-019 :: 492 基金 10023 走 huanCoin + S2C_15（不进 bag 0）', () => {
    resetTrackers();
    const h492 = resolveHandler(492);
    assert.ok(h492, '492 must exist');

    // fundData type=15, id=6105 超级档含 10023,20
    const p = makePlayer({
      id: 'p-492',
      lv: 99,
      huanCoin: 5,
      bag: [],
      funds: { 15: true },
      fundClaimed: [],
    });
    const c = makeCtx(p);
    h492({ it1: 15, it2: 6105, it3: 1 }, c.ctx, p.id);
    assert.ok(c.frames.some((f) => f.id === 492 && f.code === 0), '492 must succeed for 6105');
    assert.equal(p.huanCoin, 25, '10023 must add 20 to p.huanCoin (5 + 20 = 25)');
    assert.equal(p.bag.filter((x) => x.tempId === '10023').length, 0, '10023 must NOT enter bag 0');
    assert.ok(c.frames.some((f) => f.id === 15 && f.body?.attrs?.some((a) => a.key === 10023 && a.value === '25')), 'must push S2C_15(10023)');
  });
}
