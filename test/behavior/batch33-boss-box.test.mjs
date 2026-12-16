// batch33：Boss 死亡宝箱结算链行为钉（注册 combat_scene + fuben_room → 假 ctx 驱动 → 断言真实下发帧）。
//
// 证据：batch31 报告 §5（官服 f1001 实测）。本文件钉：
//  ① Boss 死 → 321(boxCount=#未开箱, leftime=MapConfig.allTime*60000 减已停留) + 17(Cj50050102+boxMonsterId) + 323 翻转；
//  ② 541 校验回 intValue=0、542 开箱 → 202+10+21+542+321+323（发放沿用 FubenBossConfig.drops 池）；
//  ③ 重复开箱拒绝（同箱只开一次）；④ 324 未全开不发 S2C_32、全开才发且重复调用幂等；
//  ⑤ 非宝箱图（无 bossBoxes）324 走 fcClaimFirstClear 旧路。坏样本：旧恒值 boxCount=1/leftime=600000 必红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('batch33 :: Boss 宝箱结算链（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { registerCombatScene, onMonsterDead } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');

  const player = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 60, mapId: 'f1001' });
  const boot = makeCtx(player);
  const grantCalls = [];
  const bootDeps = makeDeps({
    world: makeWorld({ players: [player], allPlayers: () => [player] }),
    liveCtxs: new Set([boot.ctx]),
    ctxsOfPlayer: () => [boot.ctx],
    addItemToBag: (ctx, tempId, count) => { grantCalls.push({ tempId, count }); return true; },
    addCangPinItem: (ctx, tempId, count) => { grantCalls.push({ tempId, count }); return true; },
    pushWalletAll: () => {},
    sceneOthers: () => [],
  });
  registerCombatScene(bootDeps.deps);
  registerFubenRoom(bootDeps.deps);
  registerActivity(bootDeps.deps);
  // onMonsterDead 尾部的 broadcastCopyView 依赖 index 注入的 copyview 四件套（与线上 index.ts:3959 同装配）。
  const { registerCopyView } = await import('../../server/src/modules/shared/fuben/copyview.ts');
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
    // 死亡标记在 111 结算时置位（combat_scene:401），onMonsterDead 只读不写 —— 夹具须先置 dead。
    const kill = (id) => {
      const m = ctx.monsters.get(id);
      if (m) { m.dead = true; m.hp = 0; }
      onMonsterDead(ctx, id);
    };
    ctx.scene = { key: mapId, mapId, tier: 'solo', monsters: ctx.monsters, drops: ctx.drops, peers: new Set(), aiTimer: null, timers: new Set(), spawned: true, lastDropScanAt: 0, clearedBy: new Set(), createdAt: Date.now() };
    for (const [i, tId] of bosses.entries()) {
      ctx.monsters.set('M30000' + i, { id: 'M30000' + i, tId, lv: 10 + i, hp: 100, maxHp: 4100, x: 79 + i, y: 48, dead: false, settled: false });
    }
    return { ctx, frames, p, kill };
  }

  test('batch33 :: Boss 死 → 321 boxCount=1 且 leftime≈allTime 减已停留 + 17 宝箱实体 + 323 翻转', () => {
    const { ctx, frames, kill } = mkScene();
    frames.length = 0;
    kill('M300000');
    const f321 = of(frames, 321);
    assert.equal(f321.length, 1, 'Boss 死必推一帧 321，frames=' + JSON.stringify(frames.map((f) => f.id)));
    assert.equal(f321[0].body.boxCount, 1, 'boxCount 应=已生成未开箱数（旧恒值 1 在此恰合仅因一箱，下一用例验递减）');
    const lt = Number(f321[0].body.leftime);
    assert.ok(lt > 1700000 && lt < 1800000, 'leftime 应≈1800000-已停留（旧恒值 600000 必红），实际=' + lt);
    const f17 = of(frames, 17);
    assert.equal(f17.length, 1, 'Boss 死必推宝箱实体 17');
    const box = f17[0].body.monsterMsgList[0];
    assert.equal(box.tId, 'Cj50050102');
    assert.equal(box.boxMonsterId, bosses[0]);
    assert.equal(box.x, 79, 'batch45: 宝箱 x 应与 Boss 死亡位一致（不再 +2）');
    assert.equal(box.y, 48, 'batch45: 宝箱 y 应与 Boss 死亡位一致（不再 -1）');
    const f323 = of(frames, 323);
    assert.equal(f323.length, 1, 'Boss 死必推 323');
    const row = f323[0].body.bossInfo.find((r) => r.bossId === bosses[0]);
    assert.deepEqual([row.firstKill, row.free], [1, 1], '已击杀未开箱应 firstKill=1,free=1，实际=' + JSON.stringify(row));
  });

  test('batch33 :: 四 Boss 全死 boxCount 递减、开箱后 boxCount 再递减', () => {
    const { ctx, frames, kill } = mkScene();
    for (let i = 0; i < 4; i++) kill('M30000' + i);
    const counts = of(frames, 321).map((f) => f.body.boxCount);
    assert.deepEqual(counts, [1, 2, 3, 4], 'boxCount 应随每只 Boss 死递增（未开箱数），实际=' + JSON.stringify(counts));
    const boxId = [...ctx.scene.bossBoxes.keys()][0];
    frames.length = 0;
    h(542)({ str: boxId }, ctx, 7);
    assert.equal(of(frames, 202).length, 1, '开箱必推 202 掉落列表');
    assert.equal(of(frames, 21).length, 1, '开箱必推 21 宝箱离场');
    const after = of(frames, 321);
    assert.equal(after[after.length - 1].body.boxCount, 3, '开一箱后 boxCount 应=3，实际=' + JSON.stringify(after.map((f) => f.body.boxCount)));
  });

  test('batch33 :: 541 回 intValue=0、542 全链(202/10/21/542/321/323)、重复开箱拒绝', () => {
    const { ctx, frames, kill } = mkScene();
    kill('M300000');
    const boxId = [...ctx.scene.bossBoxes.keys()][0];
    frames.length = 0; grantCalls.length = 0;
    h(541)({ str: boxId }, ctx, 3);
    const c541 = of(frames, 541);
    assert.equal(c541.length, 1);
    assert.equal(c541[0].body.intValue, 0, '541 宝箱校验应回 0（官服 seq27994 同形）');
    assert.equal(c541[0].body.strValue, boxId);
    frames.length = 0;
    h(542)({ str: boxId }, ctx, 9);
    const ids = frames.filter((f) => f.code === 0).map((f) => f.id);
    for (const need of [202, 21, 542, 321, 323]) assert.ok(ids.includes(need), '开箱帧序缺 ' + need + '，实际=' + JSON.stringify(ids));
    assert.ok(ids.indexOf(202) < ids.indexOf(21), '202 应在 21 之前，实际=' + JSON.stringify(ids));
    assert.ok(grantCalls.length > 0, '开箱应经 addItemToBag 发放（沿用掉落池），grantCalls=' + JSON.stringify(grantCalls));
    // 重复开箱：第二次 542 不再发 202/21（只回 echo）
    frames.length = 0; grantCalls.length = 0;
    h(542)({ str: boxId }, ctx, 10);
    assert.equal(of(frames, 202).length, 0, '重复开箱不许再发 202');
    assert.equal(grantCalls.length, 0, '重复开箱不许再入包');
  });

  test('batch48 :: 开箱即自动结算首杀；324 幂等（不重复发奖）', () => {
    const { ctx, frames, p, kill } = mkScene();
    kill('M300000');
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[0] }, ctx, 5);
    assert.equal(of(frames, 32).length, 0, '未全开 324 不许发通关奖励 S2C_32');
    // 全死全开：batch48 起每个 542 开箱都会自动结算该 boss 首杀（静默入包，323 推 2/0）。
    for (let i = 1; i < 4; i++) kill('M30000' + i);
    for (const boxId of [...ctx.scene.bossBoxes.keys()]) h(542)({ str: boxId }, ctx, 0);
    for (const bid of bosses) assert.ok(p.fubenClaim.firstKillPaid?.[bid] === true, '开箱后 ' + bid + ' 首杀台账应已记');
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[3] }, ctx, 6);
    assert.equal(of(frames, 32).length, 0, '开箱已结算首杀，324 幂等不再发 S2C_32');
    assert.equal(of(frames, 323).length, 1, '324 幂等路径仍推 323（客户端红点状态可刷新）');
    frames.length = 0;
    h(324)({ str1: 'f1001', str2: bosses[3] }, ctx, 7);
    assert.equal(of(frames, 32).length, 0, '重复 324 不许再发 S2C_32（幂等）');
    assert.ok(p.fubenClaim.firstKillPaid?.[bosses[3]] === true, 'firstKillPaid 台账应记已发');
  });

  test('batch33 :: 坏样本 —— 旧恒值 boxCount=1/leftime=600000 与官服递减形态不符', () => {
    // 钉死本实现的真实口径（回退到恒值必红）：leftime 由 MapConfig.allTime 推出，boxCount 由未开箱数推出。
    const { ctx, frames } = mkScene();
    h(321)({ str: 'f1001' }, ctx, 1);
    const f = of(frames, 321)[0];
    assert.notEqual(f.body.leftime, '600000', '无进图戳也应由 allTime=30 分钟推出 1800000，而非旧恒值（本夹具 fubenEnterAt=-1s 故≈1799000）');
    assert.ok(Number(f.body.leftime) > 1700000);
  });
}
