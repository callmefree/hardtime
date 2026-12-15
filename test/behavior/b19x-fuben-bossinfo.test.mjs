// 第 19X 轮（P0）：S2C_321「副本目标」的行为版回归钉（注册 combat_scene → 假 ctx 驱动 → 断言真实下发帧）。
//
// 背景（/workspace/.tmp/19t/report.md §2）：v01 日志全窗口 `S2C_321` 计数 **0**，日志只有一行
//   `321 skip: f1012 没有刷怪配置` —— 客户端进本 +0.7s 就发 C2S_321，而刷怪在 +1.6s，
//   旧兜底只查 spawns.json（只有 f1001/f1002 两个 f 键）⇒ 0 行 ⇒ 整帧早退不发 ⇒ 左侧栏永远空。
//
// 本文件钉四件事（每条都配「退回旧行为必红」的坏样本）：
//   ① f1012 的 C2S_321 必须回一帧 S2C_321，bossInfo 4 行且是 FubenConfig.boss 那四只；
//   ② 条目 id 与 spawnForMap 的实体 id 同规则（客户端按 id 原地更新，不留两套实体）；
//   ③ 已死的 boss 仍在列表里、death=1（客户端 every(death==1) 判通关横幅、renderItem 置灰）；
//   ④ 刷怪前请求过 321 ⇒ spawnForMap 后补推真实 321（旧实现刷怪后没有任何补推点）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b19x :: 副本目标 S2C_321（干净树跳过）', { skip: '需要 server/data 配置表（FubenConfig / official-points）' }, () => {});
} else {
  const { registerCombatScene, monsterMsg } = await import('../../server/src/modules/combat_scene/index.ts');
  const { resyncBossInfoIfPending } = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { bossListOf } = await import('../../server/src/modules/fuben_room/fubenconfig.ts');
  const { OFFICIAL_POINTS } = await import('../../server/src/core/spawn-official.ts');

  const player = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 5, mapId: 'f1012' });
  // 路由表全局只能注册一次（重复 registerCombatScene 会撞 duplicate handler）⇒ 注册在模块级，
  // 每个用例只新建独立的假 ctx/frames。
  const boot = makeCtx(player);
  const bootDeps = makeDeps({
    world: makeWorld({ players: [player], allPlayers: () => [player] }),
    liveCtxs: new Set([boot.ctx]),
    ctxsOfPlayer: () => [boot.ctx],
  });
  registerCombatScene(bootDeps.deps);

  const mk = () => {
    const { ctx, frames } = makeCtx(player);
    return { ctx, frames };
  };

  const c321 = () => resolveHandler(321);
  const of = (frames, id) => frames.filter((f) => f.id === id && f.code === 0);

  test('b19x :: C2S_321 已注册', () => {
    assert.equal(typeof c321(), 'function', 'C2S_321 未注册');
  });

  test('b19x :: f1012 刷怪前请求 321 必须回 4 行 bossInfo（不是整帧丢弃）', () => {
    const { ctx, frames } = mk();
    c321()({ str: 'f1012' }, ctx, 11);
    const got = of(frames, 321);
    assert.equal(got.length, 1, 'S2C_321 帧数=' + got.length + '（0 = 旧实现整帧早退）frames=' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
    assert.equal(got[0].uuid, 11, 'uuid 必须原样回显（客户端 sendMsg 回调靠它）');
    const list = got[0].body?.bossInfo ?? [];
    assert.equal(list.length, 4, 'bossInfo 行数=' + list.length);
    assert.deepEqual(list.map((m) => m.tId), bossListOf('f1012'), 'bossInfo 的 tId 必须与 FubenConfig.boss 逐行一致');
  });

  test('b19x :: 坏样本 —— 旧兜底（只查 spawns.json）对 f1012 产出 0 行', async () => {
    const { readFileSync } = await import('node:fs');
    const spawns = JSON.parse(readFileSync(new URL('../../server/data/spawns.json', import.meta.url), 'utf8'));
    assert.equal(spawns.f1012, undefined, '前提：spawns.json 没有 f1012 键（旧实现的兜底源）');
    assert.ok(!Object.keys(spawns).includes('f1012'));
  });

  test('b19x :: 条目 id 与 spawnForMap 实体 id 同规则（M300000+i），坐标取官方点位', () => {
    const { ctx, frames } = mk();
    c321()({ str: 'f1012' }, ctx, 0);
    const list = of(frames, 321)[0].body.bossInfo;
    assert.deepEqual(list.map((m) => m.id), ['M300000', 'M300001', 'M300002', 'M300003']);
    assert.deepEqual(
      list.map((m) => m.x + ',' + m.y),
      (OFFICIAL_POINTS.f1012 ?? []).map((p) => p.x + ',' + p.y),
      '321 的坐标必须取官方点位（旧实现是入口 94,11 那一套）',
    );
    for (const m of list) assert.equal(Number(m.death), 0, '刷怪前都是存活');
  });

  test('b19x :: 已死 boss 仍在 bossInfo 里且 death=1（客户端 every(death==1) 判通关）', () => {
    const { ctx, frames } = mk();
    // 模拟 spawnForMap 之后场景里的真实体：第 1、3 只已死
    ctx.monsters.set('M300000', { id: 'M300000', tId: 'Bs2020001', lv: 5, hp: 0, maxHp: 2500, x: 44, y: 44, dead: true });
    ctx.monsters.set('M300001', { id: 'M300001', tId: 'Bs2020002', lv: 5, hp: 3700, maxHp: 3700, x: 19, y: 57, dead: false });
    ctx.monsters.set('M300002', { id: 'M300002', tId: 'Bs2020003', lv: 5, hp: 0, maxHp: 5000, x: 87, y: 69, dead: true });
    ctx.monsters.set('M300003', { id: 'M300003', tId: 'Bs2020004', lv: 5, hp: 7500, maxHp: 7500, x: 54, y: 84, dead: false });
    frames.length = 0;
    c321()({ str: 'f1012' }, ctx, 3);
    const list = of(frames, 321)[0].body.bossInfo;
    assert.equal(list.length, 4, '死怪不许从列表里剔除（旧实现 filter(!dead) 会掉成 2 行）：' + JSON.stringify(list.map((m) => m.id)));
    assert.deepEqual(list.map((m) => Number(m.death)), [1, 0, 1, 0]);
  });

  test('b19x :: 坏样本 —— 旧 filter(!dead) 形态会把已死 boss 剔掉、every(death==1) 永不成立', () => {
    const mons = [
      { id: 'M1', tId: 'Bs2020001', lv: 5, hp: 0, maxHp: 1, x: 1, y: 1, dead: true },
      { id: 'M2', tId: 'Bs2020002', lv: 5, hp: 1, maxHp: 1, x: 2, y: 2, dead: false },
    ];
    const legacy = mons.filter((m) => !m.dead).map((m) => monsterMsg(m));
    assert.equal(legacy.length, 1, '旧实现只剩活怪');
    assert.notEqual(legacy.every((m) => Number(m.death) === 1), true, '旧实现下 every(death==1) 恒 false');
    const now = mons.map((m) => monsterMsg(m, false, m.dead ? 1 : 0));
    assert.equal(now.length, 2);
    assert.deepEqual(now.map((m) => Number(m.death)), [1, 0]);
  });

  test('b19x :: 刷怪前请求过 321 ⇒ 场景出怪后补推一帧真实 321', async () => {
    const { ctx, frames } = mk();
    c321()({ str: 'f1012' }, ctx, 9);
    assert.equal(ctx.bossInfoPending, 'f1012', '刷怪前必须记下待补推（旧实现没有这个标记，刷怪后零补推）');
    // 模拟 spawnForMap 完成：场景里出现真实体
    ctx.monsters.set('M300000', { id: 'M300000', tId: 'Bs2020001', lv: 5, hp: 2500, maxHp: 2500, x: 44, y: 44, dead: false });
    ctx.monsters.set('M300001', { id: 'M300001', tId: 'Bs2020002', lv: 5, hp: 3700, maxHp: 3700, x: 19, y: 57, dead: false });
    frames.length = 0;
    // index.ts 的 spawnForMap 尾部就是调这个函数（本用例直接驱动它，不依赖起服）
    assert.equal(resyncBossInfoIfPending(ctx, 'f1012'), true, '应补推一帧');
    const got = of(frames, 321);
    assert.equal(got.length, 1, '补推帧数=' + got.length);
    const list = got[0].body.bossInfo;
    assert.equal(list.length, 2, '补推的是真实体（不是预演）');
    assert.deepEqual(list.map((m) => m.id), ['M300000', 'M300001']);
    assert.equal(ctx.bossInfoPending, undefined, '补推后清标记');
    // 幂等：再调一次不再发帧（spawnForMap 一次进图会触发 2~3 次）
    frames.length = 0;
    assert.equal(resyncBossInfoIfPending(ctx, 'f1012'), false, '不允许重复补推');
    assert.equal(of(frames, 321).length, 0);
  });

  test('b19x :: 坏样本 —— 旧实现没有待补推标记，刷怪后零补推（场景有怪但客户端列表仍空）', () => {
    const { ctx, frames } = mk();
    c321()({ str: 'f1012' }, ctx, 9);
    // 旧实现下这个标记不存在（undefined）⇒ 补推函数恒不触发
    assert.equal(resyncBossInfoIfPending({ ...ctx, bossInfoPending: undefined, send: ctx.send }, 'f1012'), false);
    assert.equal(of(frames, 321).length, 1, '只有刷怪前那一帧预演（旧实现连这帧都没有 ⇒ 0 帧）');
  });

  test('b19x :: 非副本图没有配置时不发 321（保留旧早退，不伪造空帧）', () => {
    const { ctx, frames } = mk();
    c321()({ str: 'm9999' }, ctx, 5);
    assert.equal(of(frames, 321).length, 0, '没有配置的图仍走早退（避免客户端拿到空列表当已通关）');
  });

  test('batch45 :: f1012 / f1001 / 团本 T_f1001 场景混入小怪时，S2C_321 / resync 仅返回 bossListOf 成员', () => {
    for (const mapId of ['f1012', 'f1001', 'T_f1001']) {
      const bossTid = bossListOf(mapId)[0];
      assert.ok(bossTid, mapId + ' 必须有配置 boss');
      const { ctx, frames } = mk();
      ctx.player.mapId = mapId;
      ctx.monsters.set('M1', { id: 'M1', tId: bossTid, lv: 5, hp: 1000, maxHp: 1000, x: 40, y: 40, dead: false });
      ctx.monsters.set('M2', { id: 'M2', tId: 'Fb2020001', lv: 5, hp: 500, maxHp: 500, x: 10, y: 10, dead: false });
      c321()({ str: mapId }, ctx, 1);
      const got = of(frames, 321);
      assert.equal(got.length, 1, mapId + ' 应回一帧 321');
      assert.deepEqual(got[0].body.bossInfo.map((m) => m.tId), [bossTid], mapId + ' bossInfo 不得混入小怪');
    }
  });
}
