// batch51：副本通关判定改为「配置 Boss 全死」后，杀完 Boss（小怪仍活）也应结算并推进主线任务。
// 现场：v01 f1012 2026-12-16 03:54–04:01 UTC，4 Boss 全杀、56 只小怪未清 ⇒ 无 FUBEN CLEAR、
// 任务 TM1003034「监狱：首领」(F_CopyMapSucc f1012,1) 卡在 0/1。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('batch51 :: 副本 Boss 全死即通关（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { registerCombatScene, onMonsterDead } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerCopyView } = await import('../../server/src/modules/shared/fuben/copyview.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');

  const player = makePlayer({
    id: 'pmxb7bnbj444', name: '水果硬糖', lv: 10, mapId: 'f1012',
    tasks: [{ id: 'TM1003034', status: 1, count: [0] }], fubenClears: {},
  });
  const world = makeWorld({ players: [player], allPlayers: () => [player] });
  const boot = makeCtx(player);
  const bootDeps = makeDeps({
    world, liveCtxs: new Set([boot.ctx]), ctxsOfPlayer: () => [boot.ctx],
    addItemToBag: () => true, addCangPinItem: () => true, pushWalletAll: () => {}, sceneOthers: () => [],
  });
  registerCombatScene(bootDeps.deps);
  registerFubenRoom(bootDeps.deps);
  registerActivity(bootDeps.deps);
  registerBagEquip(bootDeps.deps);
  registerCopyView({
    liveCtxs: bootDeps.deps.liveCtxs,
    sceneKeyFor: (c) => String(c.scene?.key ?? ''),
    sceneTierOf: (mapId, roomId, playerId) => ({ tier: 'solo', key: mapId + '#p:' + playerId }),
    copyViewOptsOf: () => ({}), broadcastRoom: () => {},
  });

  function mkScene(mapId = 'f1012') {
    const p = makePlayer({
      id: 'pmxb7bnbj444', name: '水果硬糖', lv: 10, mapId,
      tasks: [{ id: 'TM1003034', status: 1, count: [0] }], fubenClears: {},
    });
    const { ctx, frames } = makeCtx(p, { fubenEnterAt: Date.now() - 1000 });
    bootDeps.deps.liveCtxs.add(ctx);
    ctx.scene = { key: mapId, mapId, tier: 'solo', monsters: ctx.monsters, drops: ctx.drops, peers: new Set(), aiTimer: null, timers: new Set(), spawned: true, lastDropScanAt: 0, clearedBy: new Set(), createdAt: Date.now() };
    const bosses = bossListOf(mapId);
    for (const [i, tId] of bosses.entries()) ctx.monsters.set('M30000' + i, { id: 'M30000' + i, tId, lv: 10, hp: 100, maxHp: 4100, x: 40 + i, y: 40, dead: false });
    // batch20Z 小怪：故意留一只存活，复现「Boss 全死但小怪未清」的真实现场。
    ctx.monsters.set('M400000', { id: 'M400000', tId: 'Fb2020001', lv: 10, hp: 100, maxHp: 128, x: 20, y: 20, dead: false });
    const kill = (id) => { const m = ctx.monsters.get(id); if (m) { m.dead = true; m.hp = 0; } onMonsterDead(ctx, id); };
    return { ctx, frames, p, kill, bosses };
  }

  test('batch51 :: 4 Boss 全死而小怪存活 ⇒ FUBEN CLEAR 结算 + fubenClears+1 + 任务 TM1003034 1/1 完成', () => {
    const { ctx, frames, p, kill, bosses } = mkScene();
    for (let i = 0; i < bosses.length - 1; i++) kill('M30000' + i);
    assert.equal(p.fubenClears.f1012 ?? 0, 0, 'Boss 未全死不得通关');
    assert.equal(frames.filter((f) => f.id === 202 && (f.body?.items ?? []).length > 0).length, 0, 'Boss 未全死不得发 202');
    frames.length = 0;
    kill('M30000' + (bosses.length - 1));
    assert.equal(p.fubenClears.f1012, 1, 'Boss 全死应累计通关次数（小怪仍活）');
    assert.ok(frames.some((f) => f.id === 202 && (f.body?.items ?? []).length > 0), '应发 S2C_202 通关奖励');
    const t = p.tasks.find((x) => x.id === 'TM1003034');
    assert.equal(t.status, 2, '任务应置可提交(2)，实际=' + t.status);
    assert.deepEqual(t.count, [1], '任务进度应为 1/1，实际=' + JSON.stringify(t.count));
    const f423 = frames.filter((f) => f.id === 423 && f.body?.id === 'TM1003034');
    assert.equal(f423.length, 1, '应下发一帧 S2C_423 任务进度');
    assert.equal(f423[0].body.status, 2);
    assert.deepEqual(f423[0].body.list, [{ it1: 0, it2: 1 }]);
  });

  test('batch51 :: 幂等：重复调用 onMonsterDead 不重复结算/不重复计任务', () => {
    const { p, kill, bosses } = mkScene();
    for (let i = 0; i < bosses.length; i++) kill('M30000' + i);
    const clears = p.fubenClears.f1012;
    kill('M30000' + (bosses.length - 1));
    assert.equal(p.fubenClears.f1012, clears, '已结算场景不得再 +1');
    assert.equal(p.tasks.find((x) => x.id === 'TM1003034').count[0], 1, '任务进度不得重复累加');
  });
}
