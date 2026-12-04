// test/behavior/combatlog-965.test.mjs —— 965 开战帧序的行为版（Batch 7C / r340）
//
// 原 check-combatlog 的源码守卫用「表项缩进 + 形参名 + slice(i965, i965+2600) 定长窗口」断言
// 「965 不推 968」「965 推 967 再推 970」。窗口一超长就恒真（假绿），缩进/形参一改就假红。
// 本测试改成行为断言：注册 combat_scene → 从 core/router.ts 取 965 → 假 ctx/liveCtxs 驱动 →
// 断言真实下发帧的**顺序与集合**（967 在 970 前、不出现 968），以及 965/967 的 id 契约。
//
// 干净树（CI，无 server/data）：acTeamOf → partnerCatalog() 求值期读配置表，故整文件 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('combatlog-965 :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表（partnerCatalog → RoomPartnerData）' }, () => {});
} else {
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');

  const player = makePlayer({ id: 'pmwfpcy8646b', name: 'test1', lv: 30, vocation: 1 });
  const { ctx, frames } = makeCtx(player);
  const { deps } = makeDeps({ world: makeWorld({ players: [player], allPlayers: () => [player] }), liveCtxs: new Set([ctx]), ctxsOfPlayer: () => [ctx] });
  registerCombatScene(deps);

  const handler = resolveHandler(965);
  test('combatlog-965 :: C2S_965 已注册进 router', () => {
    assert.equal(typeof handler, 'function', 'C2S_965 未注册');
  });

  handler({ strValue1: 'rb-1', strValue2: 's1', strValue3: 's1' }, ctx, 7);
  const ids = (f) => frames.filter((x) => x.id === f).map((x) => x.via);
  const idx = (id, via) => frames.findIndex((x) => x.id === id && x.via === via);

  test('combatlog-965 :: 先回 965 开战名单（send，带 logId）', () => {
    assert.deepEqual(ids(965), ['send'], '965 帧=' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
    const body = frames[0].body || {};
    assert.ok(String(body.logId || '').length > 0, '965 必须带 logId');
    const teamIds = (body.crossArenaRankPlayer || []).flatMap((r) => (r.arenaPlayerInfo || []).map((m) => String(m.id)));
    assert.equal(teamIds.length, 6, '965 双方各 3 人，实际 ' + JSON.stringify(teamIds));
    assert.equal(new Set(teamIds).size, 6, '965 名单 id 必须唯一');
  });

  test('combatlog-965 :: 同批 push 967 逐帧战斗载荷（6 条时间线）', () => {
    assert.deepEqual(ids(967), ['push'], '967 帧=' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
    const list = (frames.find((f) => f.id === 967).body || {}).list || [];
    assert.equal(list.length, 6, '967 时间线数=' + list.length);
    assert.equal(new Set(list.map((e) => String(e.playerId))).size, 6, '967 playerId 必须唯一');
  });

  test('combatlog-965 :: 967 在 970 之前（客户端先有 CombatList 再刷状态）', () => {
    const i967 = idx(967, 'push');
    const i970 = idx(970, 'send');
    assert.ok(i967 >= 0 && i970 > i967, '帧序=' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
  });

  test('combatlog-965 :: 965 不主动推 968（结算框必须等客户端 onFinish 来取）', () => {
    assert.equal(ids(968).length, 0, '965 之后出现了 968 帧（会把结算框盖在战斗界面上）：' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
  });

  test('combatlog-965 :: 967 的 playerId 与 965 名单完全一致（threeGroup 才查得到分组）', () => {
    const body965 = frames.find((f) => f.id === 965).body || {};
    const teamIds = (body965.crossArenaRankPlayer || []).flatMap((r) => (r.arenaPlayerInfo || []).map((m) => String(m.id)));
    const list = (frames.find((f) => f.id === 967).body || {}).list || [];
    assert.deepEqual(list.map((e) => String(e.playerId)), teamIds);
  });
}