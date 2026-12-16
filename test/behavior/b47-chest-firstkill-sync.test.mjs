// batch47：副本目标列表红点 / 宝箱状态同步行为钉。
//
// 客户端证据（client-hot）：目标列表宝箱图标上的「!」= RedDot.forcedShow(getBossIsFirstKill(mapId,tId)==1)，
// 读 323/792 写进 PlayerData.bossInfoData 的 BossInfo.firstKill；0=无记录、1=可领、>1=已领。
// FubenView 的退出提示读 321.boxCount（>0 且有宝箱未结算才提示）。
// 本文件钉三件事：
//  ① 324 被拒（有箱未开）也必须推 323 —— 否则客户端「点了领取没反应、! 一直亮」；
//  ② 324 成功后 323 只把「确实领过的 boss」置 2/0，其余开箱 boss 保持 1/0（多 boss 各自首杀）；
//  ③ 出本后在城里补领（场景已销毁 ⇒ 无 bossBoxes 分支）也要推 323，修「领了奖回本仍带 !」；
//  ④ 跟随帧/出手帧分离：{move:false} 不产走点、{attack:false} 不产出手（200ms 跟随帧与 1s tick 互不重复）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('batch47 :: 宝箱/首杀状态同步（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { registerCombatScene, onMonsterDead } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { registerCopyView } = await import('../../server/src/modules/shared/fuben/copyview.ts');
  const { spawnCompanions, companionDefsOf, companionStep } = await import('../../server/src/modules/shared/fuben/companions.ts');

  const player = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 60, mapId: 'f1001' });
  const boot = makeCtx(player);
  const bootDeps = makeDeps({
    world: makeWorld({ players: [player], allPlayers: () => [player] }),
    liveCtxs: new Set([boot.ctx]),
    ctxsOfPlayer: () => [boot.ctx],
    addItemToBag: () => true,
    addCangPinItem: () => true,
    pushWalletAll: () => {},
    sceneOthers: () => [],
  });
  registerCombatScene(bootDeps.deps);
  registerFubenRoom(bootDeps.deps);
  registerActivity(bootDeps.deps);
  registerCopyView({
    liveCtxs: bootDeps.deps.liveCtxs,
    sceneKeyFor: (c) => String(c.scene?.key ?? ''),
    sceneTierOf: (mapId, roomId, playerId) => ({ tier: 'solo', key: roomId ? mapId + '#r:' + roomId : mapId + '#p:' + playerId }),
    copyViewOptsOf: () => ({}),
    broadcastRoom: () => {},
  });

  const bosses = bossListOf('f1001');
  const h = (id) => resolveHandler(id);
  const of = (frames, id) => frames.filter((f) => f.id === id && f.code === 0);

  function mkScene(mapId = 'f1001') {
    const p = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 60, mapId, fubenClaim: {} });
    const { ctx, frames } = makeCtx(p, { fubenEnterAt: Date.now() - 1000 });
    ctx.scene = { key: mapId, mapId, tier: 'solo', monsters: ctx.monsters, drops: ctx.drops, peers: new Set(), aiTimer: null, timers: new Set(), spawned: true, lastDropScanAt: 0, clearedBy: new Set(), createdAt: Date.now() };
    for (const [i, tId] of bosses.entries()) {
      ctx.monsters.set('M30000' + i, { id: 'M30000' + i, tId, lv: 10 + i, hp: 100, maxHp: 4100, x: 79 + i, y: 48, dead: false, settled: false });
    }
    const kill = (id) => { const m = ctx.monsters.get(id); if (m) { m.dead = true; m.hp = 0; } onMonsterDead(ctx, id); };
    return { ctx, frames, p, kill };
  }

  test('batch47 :: 324 被拒（还有箱没开）也要推 323，客户端红点才不会卡死', () => {
    const { ctx, frames, kill } = mkScene();
    // 杀 1 只 boss 生成宝箱但不打开 ⇒ 324 走「未全开」拒绝分支
    kill('M300000');
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[0] }, ctx, 5);
    assert.equal(of(frames, 32).length, 0, '未全开不许发通关奖励');
    const f323 = of(frames, 323);
    assert.equal(f323.length, 1, '拒绝路径必须推一帧 323（客户端只认 323 的 firstKill 刷红点）');
    const row = f323[0].body.bossInfo.find((r) => r.bossId === bosses[0]);
    assert.deepEqual([row.firstKill, row.free], [1, 1], '已击杀未开箱应 1/1（红点亮 = 可领）');
  });

  test('batch48 :: 542 开箱即自动结算该 boss 首杀，323 直接 2/0（用户不点 324 也能灭红点）', () => {
    const { ctx, frames, kill, p } = mkScene();
    kill('M300000');
    frames.length = 0;
    const boxId = [...ctx.scene.bossBoxes.keys()][0];
    h(542)({ str: boxId }, ctx, 0);
    const f323 = of(frames, 323);
    assert.equal(f323.length, 1, '开箱后必须推 323');
    const row = f323[0].body.bossInfo.find((r) => r.bossId === bosses[0]);
    assert.deepEqual([row.firstKill, row.free], [2, 0], '开箱即结算首杀：2/0（红点灭）');
    assert.equal(p.fubenClaim.firstKillPaid[bosses[0]], true, '台账写入 firstKillPaid，324 重领幂等');
  });

  test('batch48 :: 四箱全开后最后一帧 323 四行都是 2/0（目标列表「!」全灭）', () => {
    const { ctx, frames, kill } = mkScene();
    for (let i = 0; i < bosses.length; i++) kill('M30000' + i);
    frames.length = 0;
    for (const boxId of [...ctx.scene.bossBoxes.keys()]) h(542)({ str: boxId }, ctx, 0);
    const last = of(frames, 323).at(-1);
    assert.ok(last, '开箱链必须推 323');
    const rows = bosses.map((bid) => last.body.bossInfo.find((r) => r.bossId === bid));
    assert.deepEqual(rows.map((r) => [r.firstKill, r.free]), [[2, 0], [2, 0], [2, 0], [2, 0]], '全开全杀后四行 2/0');
  });

  test('batch47 :: 324 成功只把领过的 boss 置 2/0，其余开箱 boss 保持 1/0', () => {
    const { ctx, frames, kill } = mkScene();
    for (let i = 0; i < bosses.length; i++) kill('M30000' + i);
    for (const boxId of [...ctx.scene.bossBoxes.keys()]) h(542)({ str: boxId }, ctx, 0);
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[3] }, ctx, 6);
    const f323 = of(frames, 323);
    assert.equal(f323.length, 1, '324 成功推 323');
    const claimed = f323[0].body.bossInfo.find((r) => r.bossId === bosses[3]);
    const other = f323[0].body.bossInfo.find((r) => r.bossId === bosses[0]);
    assert.deepEqual([claimed.firstKill, claimed.free], [2, 0], '已领首杀 2/0');
    // batch48：开箱 542 即自动结算该 boss 首杀（写 firstKillPaid/DoneDay），因此开过的箱都是 2/0。
    assert.deepEqual([other.firstKill, other.free], [2, 0], '开箱即自动结算首杀 2/0（红点灭）');
  });

  test('batch47 :: 出本后在城里补领首杀也要推 323（场景已销毁分支）', () => {
    const p = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 60, mapId: 'm1003', fubenClaim: {} });
    const { ctx, frames } = makeCtx(p);
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[0] }, ctx, 9);
    const f323 = of(frames, 323);
    assert.equal(f323.length, 1, '无场景分支领奖后必须推 323（旧实现不推 ⇒ 回本仍带 !）');
    const row = f323[0].body.bossInfo.find((r) => r.bossId === bosses[0]);
    assert.deepEqual([row.firstKill, row.free], [2, 0], '领过的 boss 应为 2/0');
  });

  test('batch47 :: 跟随帧/出手帧分离（move:false 不走、attack:false 不打、归队路上不参战）', () => {
    const st = spawnCompanions('p47', companionDefsOf('f1012'), 20, 20); // (19,21)/(21,21)
    const playerPos = { x: 22, y: 20 }; // 站位格 (21,21)/(23,21)
    const mobs = [{ id: 'M1', x: 22, y: 21, hp: 100 }];
    // 归队路上（未到站位格）：出手帧也不许参战
    const away = companionStep(st, playerPos, mobs, 1000, { move: false });
    assert.equal(away.filter((a) => a.kind === 'attack').length, 0, '归队路上不参战');
    // 跟随帧：只走点，不出手
    const mv = companionStep(st, playerPos, mobs, 5000, { attack: false });
    assert.ok(mv.length > 0 && mv.every((a) => a.kind === 'move' || a.kind === 'warp'), '仅跟随帧不得出手');
    assert.deepEqual(st.map((c) => [c.x, c.y]), [[21, 21], [23, 21]], '跟随帧按步频预算走到玩家两侧站位格');
    // 到位后：出手帧只出手、不走点
    const atk = companionStep(st, playerPos, mobs, 6000, { move: false });
    assert.ok(atk.length > 0 && atk.every((a) => a.kind === 'attack'), '仅出手帧不得产走点');
    assert.deepEqual(st.map((c) => [c.x, c.y]), [[21, 21], [23, 21]], '出手帧不得移动伙伴');
  });
}
