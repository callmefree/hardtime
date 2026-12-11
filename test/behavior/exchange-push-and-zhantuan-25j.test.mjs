// test/behavior/exchange-push-and-zhantuan-25j.test.mjs —— batch25j (RW-025, RW-028, RW-029, RW-030)
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

if (!HAS_DATA) {
  test('exchange-push-and-zhantuan-25j :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const { grantKindOf } = await import('../../server/src/core/grant.ts');
  const { configRows: readTable } = await import('../../server/src/core/configtable.ts');

  let saves = 0;
  let granted = [];

  function bagSnap0(p, tempId) {
    if (!tempId) return [];
    return (p.items ?? [])
      .filter((i) => i.tempId === tempId && (i.bag ?? 0) === 0)
      .map((i) => ({ uuid: i.uuid, count: i.count, slot: i.slot }));
  }

  function pushBagSpend0(ctx, tempId, snap) {
    const p = ctx.player;
    if (!p || !tempId || !snap.length) return;
    const now = new Map(
      (p.items ?? [])
        .filter((i) => i.tempId === tempId && (i.bag ?? 0) === 0)
        .map((i) => [i.uuid, i.count]),
    );
    const delList = [];
    const uptList = [];
    for (const s of snap) {
      const cur = now.get(s.uuid);
      const entry = {
        uuid: s.uuid,
        tempId,
        count: cur ?? 0,
        currIndexX: 0,
        currIndexY: s.slot ?? 0,
        tarIndexX: 0,
        tarIndexY: s.slot ?? 0,
      };
      if (cur === undefined) delList.push(entry);
      else if (cur !== s.count) uptList.push(entry);
    }
    if (delList.length || uptList.length) {
      ctx.push(10, { addList: [], delList, uptList, operate: 2 }, 0, 0);
    }
  }

  const { deps } = makeDeps({
    world: {
      players: [],
      data: { players: [] },
      allPlayers: () => [],
      byId: () => null,
      byName: () => null,
      save: () => { saves++; },
    },
    springBag0Snapshot: bagSnap0,
    springPushBag0Spend: pushBagSpend0,
    consumeItems: (p, need) => {
      for (const n of need) {
        const have = (p.items ?? []).filter((i) => i.tempId === n.tempId).reduce((s, i) => s + (Number(i.count) || 0), 0);
        if (have < n.count) return false;
      }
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
    },
    grantSignItems: (ctx, p, row) => {
      for (const [tid, n] of row.items) {
        granted.push([tid, n]);
        const kind = grantKindOf(tid);
        if (kind === 'gold') p.gold = (p.gold ?? 0) + n;
        else if (kind === 'money') p.money = (p.money ?? 0) + n;
        else if (kind === 'huan') p.huanCoin = (p.huanCoin ?? 0) + n;
        else {
          p.items = p.items ?? [];
          p.items.push({ uuid: 'grant-' + tid + '-' + p.items.length, tempId: tid, count: n, bag: 0, slot: p.items.length });
          ctx.push(10, { addList: [{ tempId: tid, count: n }], delList: [], uptList: [], operate: 1 }, 0, 0);
        }
      }
    },
  });

  registerActivity(deps);
  registerRechargeGift(deps);
  registerGuildHandlers(deps);

  test('RW-025 :: 907/743/1317/1488/1340 返回真实兑换币 ydAllcount 与已兑换台账', () => {
    const cases = [
      { msgId: 907, coin: 'I0120070', count: 7 },
      { msgId: 743, coin: 'I0120058', count: 11 },
      { msgId: 1317, coin: 'I0120071', count: 13 },
      { msgId: 1488, coin: 'I0120026', count: 17 },
      { msgId: 1340, coin: readTable('HuiGuiActCLData').find((r) => r.key === 'exChangeItemId')?.value || 'I0120020', count: 19 },
    ];
    for (const c of cases) {
      const p = makePlayer({
        id: 'p-rw025-' + c.msgId,
        items: [{ uuid: 'coin-' + c.msgId, tempId: c.coin, count: c.count, bag: 0, slot: 0 }],
      });
      const { ctx, frames } = makeCtx(p);
      const h = resolveHandler(c.msgId);
      assert.ok(h, `handler ${c.msgId} must exist`);
      h({}, ctx, 1);
      assert.equal(frames.length, 1, `${c.msgId} should send 1 frame`);
      const body = frames[0].body;
      assert.equal(body.ydAllcount, c.count, `${c.msgId} ydAllcount should match bag count of ${c.coin}`);
      assert.ok(Array.isArray(body.huodongdata) && body.huodongdata.length > 0, `${c.msgId} huodongdata should be non-empty`);
    }
  });

  test('RW-028 :: 1318 半周年兑换扣币后推 S2C_10 刷新背包（部分扣减与整摞清空）', () => {
    const row = readTable('HalfYearExchangeData').find((r) => Number(r.currPrice) > 0 && Number(r.buyNum) !== 0);
    assert.ok(row, 'need HalfYearExchangeData row with currPrice > 0');
    const price = Number(row.currPrice);

    // 1) 部分扣减 -> uptList
    const p1 = makePlayer({
      id: 'p-1318-part',
      items: [{ uuid: 'hy-u1', tempId: 'I0120071', count: price + 5, bag: 0, slot: 3 }],
    });
    const { ctx: ctx1, frames: frames1 } = makeCtx(p1);
    granted = [];
    resolveHandler(1318)({ strValue: String(row.id), intValue: 1 }, ctx1, 2);
    assert.equal(frames1.at(-1).code, 0);
    assert.equal(p1.items.find((i) => i.tempId === 'I0120071')?.count, 5);
    const spendPush1 = frames1.find((m) => m.id === 10 && m.body.uptList?.some((u) => u.tempId === 'I0120071'));
    assert.ok(spendPush1, '1318 partial spend must push S2C_10 uptList for I0120071');

    // 2) 整摞清空 -> delList
    const p2 = makePlayer({
      id: 'p-1318-all',
      items: [{ uuid: 'hy-u2', tempId: 'I0120071', count: price, bag: 0, slot: 4 }],
    });
    const { ctx: ctx2, frames: frames2 } = makeCtx(p2);
    resolveHandler(1318)({ strValue: String(row.id), intValue: 1 }, ctx2, 3);
    assert.equal(frames2.at(-1).code, 0);
    assert.equal(p2.items.filter((i) => i.tempId === 'I0120071').length, 0);
    const spendPush2 = frames2.find((m) => m.id === 10 && m.body.delList?.some((d) => d.tempId === 'I0120071'));
    assert.ok(spendPush2, '1318 full spend must push S2C_10 delList for I0120071');
  });

  test('RW-029 :: 1489 TBC兑换扣币后推 S2C_10 刷新背包（部分扣减与整摞清空）', () => {
    const row = readTable('TBCExchangeData').find((r) => Number(r.currPrice) > 0 && Number(r.buyNum) !== 0);
    assert.ok(row, 'need TBCExchangeData row with currPrice > 0');
    const price = Number(row.currPrice);

    // 1) 部分扣减 -> uptList
    const p1 = makePlayer({
      id: 'p-1489-part',
      items: [{ uuid: 'tbc-u1', tempId: 'I0120026', count: price + 5, bag: 0, slot: 1 }],
    });
    const { ctx: ctx1, frames: frames1 } = makeCtx(p1);
    granted = [];
    resolveHandler(1489)({ strValue: String(row.id), intValue: 1 }, ctx1, 4);
    assert.equal(frames1.at(-1).code, 0);
    assert.equal(p1.items.find((i) => i.tempId === 'I0120026')?.count, 5);
    const spendPush1 = frames1.find((m) => m.id === 10 && m.body.uptList?.some((u) => u.tempId === 'I0120026'));
    assert.ok(spendPush1, '1489 partial spend must push S2C_10 uptList for I0120026');

    // 2) 整摞清空 -> delList
    const p2 = makePlayer({
      id: 'p-1489-all',
      items: [{ uuid: 'tbc-u2', tempId: 'I0120026', count: price, bag: 0, slot: 2 }],
    });
    const { ctx: ctx2, frames: frames2 } = makeCtx(p2);
    resolveHandler(1489)({ strValue: String(row.id), intValue: 1 }, ctx2, 5);
    assert.equal(frames2.at(-1).code, 0);
    assert.equal(p2.items.filter((i) => i.tempId === 'I0120026').length, 0);
    const spendPush2 = frames2.find((m) => m.id === 10 && m.body.delList?.some((d) => d.tempId === 'I0120026'));
    assert.ok(spendPush2, '1489 full spend must push S2C_10 delList for I0120026');
  });

  test('RW-030 :: 1564/1565 使用 ZhanTuanRewardData 数字 id、真发奖、推 1564 刷新、重复领拒', () => {
    const p = makePlayer({ id: 'p-zt-1', vocation: 1, lv: 25, money: 0, gold: 0 });
    const { ctx: ctx1, frames: frames1 } = makeCtx(p);
    resolveHandler(1564)({ it: 1 }, ctx1, 10);
    const body1564 = frames1[0].body;
    const tasks = body1564.rewardPlayers[0].robotTask;
    assert.ok(tasks.length === 6, 'vocation 1 should have 6 ZhanTuanRewardData tasks');
    assert.deepEqual(tasks.map((t) => t.id), ['1', '2', '3', '4', '5', '6']);
    assert.equal(tasks[0].status, 1, 'lv 25 >= 10 -> task 1 CLAIMABLE(1)');
    assert.equal(tasks[1].status, 1, 'lv 25 >= 20 -> task 2 CLAIMABLE(1)');
    assert.equal(tasks[2].status, 0, 'lv 25 < 30 -> task 3 UNCLAIMED(0)');

    // 领取未达标档位 -> 拒
    const { ctx: ctxFail, frames: framesFail } = makeCtx(p);
    resolveHandler(1565)({ str: '3' }, ctxFail, 11);
    assert.equal(framesFail[0].code, -1);

    // 领取达标档位 '1' (reward: 10002,2000;10004,100)
    const { ctx: ctxOk, frames: framesOk } = makeCtx(p);
    granted = [];
    resolveHandler(1565)({ str: '1' }, ctxOk, 12);
    assert.equal(framesOk[0].code, 0);
    assert.equal(framesOk[0].body.str, '1');
    assert.equal(p.money, 2000, 'should grant 10002x2000');
    assert.equal(p.gold, 100, 'should grant 10004x100');
    assert.ok(framesOk.some((m) => m.id === 1564 && m.via === 'push'), 'should push 1564 refresh');

    // 重复领取 -> 拒，且不重复发奖
    const { ctx: ctxDup, frames: framesDup } = makeCtx(p);
    resolveHandler(1565)({ str: '1' }, ctxDup, 13);
    assert.equal(framesDup[0].code, -1);
    assert.equal(p.money, 2000);
    assert.equal(p.gold, 100);
  });
}
