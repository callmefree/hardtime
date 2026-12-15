// test/behavior/b44-card-sync-task-panel.test.mjs —— batch44 藏品数量同步 + 任务奖励面板对齐官服。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

if (!HAS_DATA) {
  test('b44-card-sync-task-panel :: 行为测试（干净树跳过）', { skip: '需要 server/data/config' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerGm } = await import('../../server/src/modules/gm/index.ts');
  const { registerSocial } = await import('../../server/src/modules/social/index.ts');
  const { registerMisc } = await import('../../server/src/modules/misc/index.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerSkillTalent } = await import('../../server/src/modules/skill_talent/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerTask } = await import('../../server/src/modules/task/index.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerAuth } = await import('../../server/src/modules/auth/index.ts');
  const { makeCtx, makeDeps, makePlayer, makeWorld } = await import('./_harness.mjs');
  const { swPointsOf, swAdd } = await import('../../server/src/modules/gm/shengwang.ts');
  const { itemEntry, firstFreeSlot } = await import('../../server/src/core/bagslot.ts');
  const { grantKindOf } = await import('../../server/src/core/grant.ts');
  const { isEquipId } = await import('../../server/src/modules/shared/equip/equips.ts');
  const { getItem } = await import('../../server/src/core/items.ts');

  const countItem = (p, tempId) =>
    (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);

  const pushItemStock = (ctx, p, tempId) => {
    const delList = [];
    const uptList = [];
    for (const it of p.items) {
      if (it.tempId !== tempId) continue;
      const entry = itemEntry(it);
      if (it.count <= 0) delList.push(entry);
      else uptList.push(entry);
    }
    if (!delList.length && !uptList.length) return;
    ctx.send(10, { addList: [], delList, uptList, operate: 2 }, 0, 0);
  };

  const pushAttrs = (ctx, targetId, attrs) => {
    ctx.send(15, { targetId, attrs }, 0, 0);
  };

  const grantFwItem = (ctx, tempId, count) => {
    const p = ctx.player;
    if (!p) return false;
    const kind = grantKindOf(tempId);
    if (kind === 'rep') {
      swAdd(p, Number(tempId), count);
      return true;
    }
    if (kind === 'item') {
      const def = getItem(tempId);
      const bag = Number(def?.packageType ?? 0);
      const slot = firstFreeSlot(p.items, bag);
      const rec = { uuid: 'it-' + tempId + '-' + Math.random().toString(36).slice(2, 6), tempId, count, bag, slot };
      p.items.push(rec);
      ctx.send(10, { addList: [itemEntry(rec)], delList: [], uptList: [], operate: 1 }, 0, 0);
      return true;
    }
    return false;
  };

  const REGISTRY = [
    registerGm, registerSocial, registerMisc, registerShop, registerBlacksmith,
    registerSkillTalent, registerBagEquip, registerGuildHandlers, registerRechargeGift,
    registerActivity, registerTask, registerFubenRoom, registerCombatScene, registerAuth,
  ];
  const world = makeWorld();
  world.byId = (id) => world.players.find((p) => p.id === id) ?? null;
  world.embassy = () => ({});
  const { deps } = makeDeps({
    world,
    countItem,
    pushItemStock,
    pushAttrs,
    grantFwItem,
    ctxsOfPlayer: () => [],
    equipLvOf: () => 0,
    b4Commit: () => {},
    loginBatch: new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => {}) }),
  });
  for (const reg of REGISTRY) reg(deps);

  const framesOf = (frames, id) => frames.filter((f) => f.id === id);

  // ── A. 藏品数量同步 ──────────────────────────────────────────────
  const CARD_WOLF = '10001';
  const EQUIP_WOLF = 'I0110101';

  test('b44-A :: 81 激活扣光 I0110101 后补推 S2C_90(0) 且再发 83 正确回 10021', () => {
    const h81 = resolveHandler(81);
    const h83 = resolveHandler(83);
    const p = makePlayer({
      lv: 10,
      cards: {},
      items: [{ uuid: 'u-wolf-1', tempId: EQUIP_WOLF, count: 1, bag: 0, slot: 2 }],
    });
    const { ctx, frames } = makeCtx(p);

    h81({ str: CARD_WOLF }, ctx, 1);

    assert.equal(p.cards[CARD_WOLF]?.status, 2);
    assert.equal(p.items.length, 0);
    const f10 = framesOf(frames, 10);
    assert.equal(f10.length, 1);
    assert.equal(f10[0].body.delList[0].currIndexX, 0);
    assert.equal(f10[0].body.delList[0].currIndexY, 2);
    const f84 = framesOf(frames, 84);
    assert.equal(f84.length, 1);
    assert.equal(f84[0].body.status, 2);
    const f90 = framesOf(frames, 90);
    assert.equal(f90.length, 1, '激活消耗后必须补推 S2C_90');
    assert.deepEqual(f90[0].body.list, [{ intValue: 0, strValue: EQUIP_WOLF }]);

    // 紧接发 83 升星：库存已 0，应回 10021 且不扣不改
    frames.length = 0;
    h83({ str: CARD_WOLF, verNum: 0 }, ctx, 2);
    const f20 = framesOf(frames, 20);
    assert.equal(f20.length, 1);
    assert.equal(f20[0].body.errorNum, 10021);
    assert.equal(p.cards[CARD_WOLF].star, 0);
  });

  test('b44-A :: 83 升星扣光卡道具后发 S2C_10 delList + S2C_84(star=1) + S2C_90(0)，满星拒绝', () => {
    const h83 = resolveHandler(83);
    const p = makePlayer({
      lv: 10,
      money: 5000,
      cards: { [CARD_WOLF]: { status: 2, lv: 10, star: 0, num: 0 } },
      items: [{ uuid: 'u-wolf-2', tempId: EQUIP_WOLF, count: 1, bag: 0, slot: 4 }],
    });
    const { ctx, frames } = makeCtx(p);

    h83({ str: CARD_WOLF, verNum: 0 }, ctx, 3);

    assert.equal(p.cards[CARD_WOLF].star, 1);
    assert.equal(p.items.length, 0);
    const f10 = framesOf(frames, 10);
    assert.equal(f10.length, 1, '扣空堆仍必须发 S2C_10 delList');
    assert.equal(f10[0].body.delList.length, 1);
    assert.equal(f10[0].body.delList[0].tempId, EQUIP_WOLF);
    const f84 = framesOf(frames, 84);
    assert.equal(f84.length, 1);
    assert.equal(f84[0].body.star, 1);
    const f90 = framesOf(frames, 90);
    assert.equal(f90.length, 1, '升星消耗后必须补推 S2C_90');
    assert.deepEqual(f90[0].body.list, [{ intValue: 0, strValue: EQUIP_WOLF }]);

    // 多材料卡 1（IE02000001×1 + I0030007×20）
    const p2 = makePlayer({
      lv: 10,
      cards: { '1': { status: 2, lv: 0, star: 0, num: 0 } },
      items: [
        { uuid: 'u-c1-card', tempId: 'IE02000001', count: 1, bag: 0, slot: 0 },
        { uuid: 'u-c1-mat', tempId: 'I0030007', count: 20, bag: 0, slot: 1 },
      ],
    });
    const ctx2 = makeCtx(p2);
    h83({ str: '1', verNum: 0 }, ctx2.ctx, 4);
    assert.equal(p2.cards['1'].star, 1);
    assert.equal(p2.items.length, 0);
    assert.equal(framesOf(ctx2.frames, 10).filter((f) => f.body.delList?.length === 1).length, 2);
    assert.deepEqual(framesOf(ctx2.frames, 90)[0].body.list, [{ intValue: 0, strValue: 'IE02000001' }]);

    // 满星 star=5 拒绝
    p.cards[CARD_WOLF].star = 5;
    frames.length = 0;
    h83({ str: CARD_WOLF, verNum: 0 }, ctx, 5);
    assert.equal(framesOf(frames, 20)[0].body.errorNum, 10030);
    assert.equal(p.cards[CARD_WOLF].star, 5);
  });

  test('b44-A :: 82 正常升级推 S2C_15/S2C_84，lv=10 满级回 10022 拒绝', () => {
    const h82 = resolveHandler(82);
    const p = makePlayer({
      lv: 10,
      money: 500,
      cards: { [CARD_WOLF]: { status: 2, lv: 0, star: 0, num: 0 } },
    });
    const { ctx, frames } = makeCtx(p);

    h82({ str: CARD_WOLF }, ctx, 6);
    assert.equal(p.cards[CARD_WOLF].lv, 1);
    assert.equal(p.money, 450);
    assert.equal(framesOf(frames, 15).length, 1);
    assert.equal(framesOf(frames, 84).length, 1);

    p.cards[CARD_WOLF].lv = 10;
    frames.length = 0;
    h82({ str: CARD_WOLF }, ctx, 7);
    assert.equal(framesOf(frames, 20)[0].body.errorNum, 10022);
    assert.equal(p.cards[CARD_WOLF].lv, 10);
  });

  test('b44-A :: 登录 S2C_4(pushExtend) 下发 cardItemInfo（含全部 mainType=13 持有数量）', async () => {
    const lb = await import('../../server/src/modules/shared/auth/loginbatch.ts');
    const lbApiBase = {
      world,
      gjActiveRuns: () => new Map(),
      talentListOf: () => [],
      zlLoginCardsj: () => [],
      dashiGuanList: () => [],
      sjInfo: () => [],
      tgLoginPayloads: () => ({}),
      xlyLoginPayloads: () => ({}),
    };
    lb.registerLoginBatch(new Proxy(lbApiBase, {
      get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => ({})),
    }));
    const p = makePlayer({
      id: 'p-card-login',
      items: [
        { uuid: 'u1', tempId: EQUIP_WOLF, count: 2, bag: 0, slot: 0 },
        { uuid: 'u2', tempId: 'I0030007', count: 5, bag: 0, slot: 1 },
      ],
    });
    const { ctx, frames } = makeCtx(p);
    lb.loginBatch.pushExtend(ctx);
    ctx.closed = true;
    const f4 = framesOf(frames, 4);
    assert.equal(f4.length, 1);
    assert.deepEqual(f4[0].body.cardItemInfo, {
      list: [{ strValue: EQUIP_WOLF, intValue: 2 }],
    });
  });

  test('b44-A :: 268 帮派仓存入与 269 摧毁移除 mainType=13 道具时补推 S2C_90(0)', () => {
    const h268 = resolveHandler(268);
    const h269 = resolveHandler(269);
    const guild = { id: 'g1', name: 'G1', store: [], members: [{ id: 'p-g', gongXian: 0 }] };
    const p = makePlayer({
      id: 'p-g',
      guild,
      items: [
        { uuid: 'u-in', tempId: EQUIP_WOLF, count: 1, bag: 0, slot: 0 },
        { uuid: 'u-del', tempId: 'IE02000001', count: 1, bag: 0, slot: 1 },
      ],
    });
    const { ctx, frames } = makeCtx(p);

    h268({ Id: 'u-in', type: 1 }, ctx, 9);
    assert.deepEqual(framesOf(frames, 90)[0].body.list, [{ intValue: 0, strValue: EQUIP_WOLF }]);

    frames.length = 0;
    h269({ str: 'u-del' }, ctx, 10);
    assert.deepEqual(framesOf(frames, 90)[0].body.list, [{ intValue: 0, strValue: 'IE02000001' }]);
  });

  // ── B. 任务奖励面板对齐官服（422 不发 S2C_32） ─────────────────
  test('b44-B :: 422 提交 TM10030031 不发 S2C_32，下发 S2C_422 且 4 项奖励全到账', () => {
    const h422 = resolveHandler(422);
    const p = makePlayer({
      lv: 6,
      vocation: 6, // 圣骑士 -> F01000028
      money: 100,
      exp: 0,
      tasks: [{ id: 'TM10030031', status: 2, count: [8] }],
      doneTasks: [],
      items: [],
    });
    const { ctx, frames } = makeCtx(p);

    h422({ str: 'TM10030031' }, ctx, 11);

    assert.equal(framesOf(frames, 32).length, 0, '任务提交不得再发 S2C_32（与官服对齐，客户端收 422 后本地生成 4 项面板）');
    assert.equal(framesOf(frames, 422).length, 1);
    assert.equal(p.items.some((x) => x.tempId === 'F01000028' && x.bag === 4), true, '新兵链甲战靴入 bag4');
    assert.equal(p.money, 110, '绑金 +10');
    assert.equal(swPointsOf(p, 10011), 20, '金砂乡声望 +20');
    assert.ok(p.lv > 6 || p.exp >= 350, '经验 +350 到账');
  });

  test('b44-B :: 422 提交 TM1001012（官服同构 4 项）与纯虚拟任务均不发 S2C_32 且奖励到账', () => {
    const h422 = resolveHandler(422);
    const p = makePlayer({
      lv: 4,
      money: 0,
      exp: 0,
      tasks: [{ id: 'TM1001012', status: 2, count: [1] }],
      doneTasks: [],
      items: [],
    });
    const { ctx, frames } = makeCtx(p);

    h422({ str: 'TM1001012' }, ctx, 12);
    assert.equal(framesOf(frames, 32).length, 0);
    assert.equal(framesOf(frames, 422).length, 1);
    assert.equal(p.items.find((x) => x.tempId === 'I0020004')?.count, 16);
    assert.equal(p.money, 32);
    assert.equal(swPointsOf(p, 10011), 50);
  });
}
