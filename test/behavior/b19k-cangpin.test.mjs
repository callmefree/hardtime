// test/behavior/b19k-cangpin.test.mjs —— r377 Batch 19K 藏品「拿到道具却激活不了」的行为回归。
//
// 19H 根因（v01 实测）：登录只推一次 S2C_49 藏品全量快照，获得藏品道具时只补 S2C_90 数量、
// 不补 S2C_84 状态 ⇒ 卡 status 停在 0 ⇒ 客户端 CangPinJihuoDlg.updateBtnState 判 status==1 才
// 显示激活钮 ⇒ C2S_81 永远不发。本文件把「补推 84」与「拒绝回真实错误码」钉成行为断言。
//
// 三条断言各自的红点（改坏哪一行会红）：
//   ① 删掉 pushCardItemCount 里的 pushCardState 调用 ⇒ 「入包补推 84」红；
//   ② 把 81 的 errorNum 改回 -1 ⇒ 等级不足/已激活/道具不足三条全红；
//   ③ 把 cardInfoOf 的 verNum 去掉（或改回 num/sum 载荷）⇒ 「只发五个字段」红。
//
// 干净树（CI，无 server/data）：cards.ts 求值期读 CangPinData.txt，整文件 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

if (!HAS_DATA) {
  test('b19k-cangpin :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/CangPinData.txt' }, () => {});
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
  const cards = await import('../../server/src/modules/bag_equip/cards.ts');
  const bagEquip = await import('../../server/src/modules/bag_equip/index.ts');

  // 注册顺序与 index.ts 的 MODULE_REGISTRY 一致。
  const REGISTRY = [registerGm, registerSocial, registerMisc, registerShop, registerBlacksmith, registerSkillTalent, registerBagEquip, registerGuildHandlers, registerRechargeGift, registerActivity, registerTask, registerFubenRoom, registerCombatScene, registerAuth];
  const { deps } = makeDeps({ world: makeWorld() });
  for (const reg of REGISTRY) reg(deps);

  const framesOf = (frames, id) => frames.filter((f) => f.id === id);
  // C2S_81/82/83 的拒绝帧统一口径：code=0 + body.errorNum（code<0 时客户端会按 ErrorMsg 解并静默）。
  const errorNumOf = (frames, id) => {
    const hit = framesOf(frames, id).filter((f) => f.code === 0 && f.body && typeof f.body.errorNum === 'number');
    assert.equal(hit.length, 1, 'C2S_' + id + ' 应恰好一帧带 errorNum 的拒绝帧，实际 frames=' + JSON.stringify(frames.map((f) => f.id + ':code' + f.code + ':' + JSON.stringify(f.body))));
    return hit[0].body.errorNum;
  };

  // 卡 10001 森林群狼：playerLv=5、Equipid=I0110101（CangPinData 实测）。
  const CARD_LOW = '10001';
  const EQUIP_LOW = 'I0110101';
  // 卡 10019 伊雷纳新兵：playerLv=10、Equipid=I0110206 —— 给 lv1 号用，验等级不足。
  const CARD_HIGH = '10019';
  const EQUIP_HIGH = 'I0110206';

  test('b19k :: 卡表反查索引可用（Equipid → 卡）', () => {
    const c = cards.getCardByEquipId(EQUIP_LOW);
    assert.ok(c, EQUIP_LOW + ' 应能反查到卡');
    assert.equal(c.id, CARD_LOW);
    assert.equal(c.playerLv, 5);
    assert.equal(cards.getCardByEquipId('I9999999'), null, '非藏品道具必须返回 null（否则入包路径会乱推 84）');
  });

  test('b19k :: cardInfoOf 只发 uuid/status/lv/star/verNum 五个字段（对齐官服 hex）', () => {
    const b = cards.cardInfoOf('10008', 1, 0, 0);
    // 官服 20261124-s1 seq 3494 帧体：0a0531303030381001180020003800（含 verNum=0 的 3800）。
    // 红点：给载荷加回 num/sum 会多出 2a00/3200 两段空串；删掉 verNum 会丢掉 3800。
    assert.deepEqual(b, { uuid: '10008', status: 1, lv: 0, star: 0, verNum: 0 });
    assert.deepEqual(Object.keys(b).sort(), ['lv', 'star', 'status', 'uuid', 'verNum']);
  });

  test('b19k :: C2S_81 等级不足回 10024（藏品激活，角色等级不足）', () => {
    const handler = resolveHandler(81);
    assert.ok(handler, 'C2S_81 未注册进 router');
    const p = makePlayer({ lv: 1, items: [{ uuid: 'u1', tempId: EQUIP_HIGH, count: 1, bag: 0, slot: 0 }] });
    const { ctx, frames } = makeCtx(p);
    handler({ str: CARD_HIGH }, ctx, 7);
    // 红点：把 errorNum 改回 -1（或 code 改回 -1）⇒ 这条红。
    assert.equal(errorNumOf(frames, 20), 10024);
    assert.equal(framesOf(frames, 84).length, 0, '被拒绝时不得下发 S2C_84');
  });

  test('b19k :: C2S_81 已激活回 10033（该藏品已经激活）', () => {
    const handler = resolveHandler(81);
    const p = makePlayer({ lv: 99, cards: { [CARD_LOW]: { status: 2, lv: 0, star: 0, num: 0 } }, items: [] });
    const { ctx, frames } = makeCtx(p);
    handler({ str: CARD_LOW }, ctx, 7);
    assert.equal(errorNumOf(frames, 20), 10033);
    assert.equal(framesOf(frames, 84).length, 0, '已激活时不得再下发 S2C_84');
  });

  test('b19k :: C2S_81 背包无对应道具回 10025（藏品激活,道具不足）', () => {
    const handler = resolveHandler(81);
    const p = makePlayer({ lv: 99, cards: {}, items: [] });
    const { ctx, frames } = makeCtx(p);
    handler({ str: CARD_LOW }, ctx, 7);
    assert.equal(errorNumOf(frames, 20), 10025);
    assert.equal(framesOf(frames, 84).length, 0);
  });

  test('b19k :: C2S_82 未激活回 10034（请先激活藏品再进行操作）', () => {
    const handler = resolveHandler(82);
    assert.ok(handler, 'C2S_82 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 99, cards: {} }));
    handler({ str: CARD_LOW }, ctx, 7);
    assert.equal(errorNumOf(frames, 20), 10034);
  });

  test('b19k :: C2S_83 未激活回 10034（请先激活藏品再进行操作）', () => {
    const handler = resolveHandler(83);
    assert.ok(handler, 'C2S_83 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 99, cards: {} }));
    handler({ str: CARD_LOW }, ctx, 7);
    assert.equal(errorNumOf(frames, 20), 10034);
  });

  test('b19k :: C2S_81 激活成功下发 S2C_84 status=2 且带 verNum=0', () => {
    const handler = resolveHandler(81);
    const p = makePlayer({ lv: 99, cards: {}, items: [{ uuid: 'u1', tempId: EQUIP_LOW, count: 1, bag: 0, slot: 3 }] });
    const { ctx, frames } = makeCtx(p);
    handler({ str: CARD_LOW }, ctx, 7);
    const f84 = framesOf(frames, 84);
    assert.equal(f84.length, 1, '激活成功必须恰好下发一帧 S2C_84，实际=' + JSON.stringify(frames.map((f) => f.id)));
    // 红点：把 cardInfoOf 换成旧载荷（带 num/sum、无 verNum）⇒ verNum 变 undefined、这条红。
    assert.deepEqual(f84[0].body, { uuid: CARD_LOW, status: 2, lv: 0, star: 0, verNum: 0 });
    assert.equal(f84[0].code, 0);
    assert.equal(p.cards[CARD_LOW].status, 2, '存档里必须落 status=2');
    assert.equal(p.items.length, 0, '激活消耗掉最后一件道具后必须从背包移除');
  });

  test('b19k :: 藏品道具入包时先推 S2C_84(status=1) 再推 S2C_90（帧序对齐官服）', () => {
    // 落包顺序必须与所有真实调用点一致：先把道具推进 p.items，再调 pushCardItemCount。
    // 五个调用点（index.ts 的 pushBag0 / bag_equip 拾取与公会仓取出 / social 邮件 / shop 宝箱 /
    // guild 282 一键取回）都是「p.items.push 在前、pushCardItemCount 在后」，status 才推得出 1。
    const p = makePlayer({ lv: 99, cards: {}, items: [{ uuid: 'u3', tempId: EQUIP_LOW, count: 1, bag: 0, slot: 7 }] });
    const { ctx, frames } = makeCtx(p);
    // 走真实汇聚点：pushCardItemCount 是 pushBag0 / 拾取 / 邮件 / 宝箱 / 公会仓的共同出口。
    bagEquip.pushCardItemCount(ctx, p, EQUIP_LOW);
    const idx84 = frames.findIndex((f) => f.id === 84);
    const idx90 = frames.findIndex((f) => f.id === 90);
    // 红点：删掉 pushCardItemCount 里的 pushCardState 调用 ⇒ idx84 = -1 ⇒ 这条红。
    assert.ok(idx84 >= 0, '入包后必须补推 S2C_84，实际 frames=' + JSON.stringify(frames.map((f) => f.id)));
    assert.ok(idx90 >= 0, '入包后仍必须推 S2C_90 数量');
    assert.ok(idx84 < idx90, 'S2C_84 必须在 S2C_90 之前（官服 seq 3494/3495），实际 84@' + idx84 + ' 90@' + idx90);
    assert.deepEqual(frames[idx84].body, { uuid: CARD_LOW, status: 1, lv: 0, star: 0, verNum: 0 });
  });

  test('b19k :: 已激活的卡再捡到同名道具仍推 status=2（不得把客户端降级成可激活）', () => {
    const p = makePlayer({ lv: 99, cards: { [CARD_LOW]: { status: 2, lv: 4, star: 1, num: 0 } }, items: [{ uuid: 'u2', tempId: EQUIP_LOW, count: 1, bag: 0, slot: 5 }] });
    const { ctx, frames } = makeCtx(p);
    bagEquip.pushCardItemCount(ctx, p, EQUIP_LOW);
    const f84 = framesOf(frames, 84);
    assert.equal(f84.length, 1);
    // 红点：把 status 写成恒 1 ⇒ 已激活的卡被降级，列表格子会重新显示「可激活」。
    assert.deepEqual(f84[0].body, { uuid: CARD_LOW, status: 2, lv: 4, star: 1, verNum: 0 });
  });

  test('b19k :: 非藏品道具入包不推 S2C_84/S2C_90（不误伤普通道具）', () => {
    const p = makePlayer({ lv: 99, cards: {}, items: [] });
    const { ctx, frames } = makeCtx(p);
    bagEquip.pushCardItemCount(ctx, p, 'I0120015');
    assert.equal(framesOf(frames, 84).length, 0);
    assert.equal(framesOf(frames, 90).length, 0);
  });

  test('b19k :: 背包里没有道具时绝不推 status=0（增量通道只往上抬）', () => {
    // 直接驱动 pushCardItemCount 而道具其实不在包里（例如取出后被别的逻辑先扣掉）。
    // 增量帧发 0 会把客户端已有的 1/2 误降级成「未获得」；归零的权威来源只有 S2C_49 全量快照。
    const p = makePlayer({ lv: 99, cards: {}, items: [] });
    const { ctx, frames } = makeCtx(p);
    bagEquip.pushCardItemCount(ctx, p, EQUIP_LOW);
    // 红点：删掉 pushCardState 里的 `if (status === 0) return;` ⇒ 这里会多出一帧 status=0 的 84。
    assert.equal(framesOf(frames, 84).length, 0, 'status=0 时不得下发 S2C_84，实际=' + JSON.stringify(framesOf(frames, 84).map((f) => f.body)));
    // S2C_90 数量增量照发（客户端要靠它刷新材料计数）。
    assert.equal(framesOf(frames, 90).length, 1);
  });
}
