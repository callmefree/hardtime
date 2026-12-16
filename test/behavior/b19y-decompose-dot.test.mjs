// test/behavior/b19y-decompose-dot.test.mjs —— r381 Batch 19Y 的两条修复的行为回归钉。
//
// 依据 /workspace/.tmp/19u/report.md（Muse 已亲核 trappush.ts:10「本轮不做周期性伤害结算」）。
//
// A 分解：C2S_59 之后必须补发 S2C_32 ItemsResp（官服 20261123-1902 seq 4993 的唯一「获得」面板入口，
//   客户端 NetClient @19549 netFun[S2C_32] → showRewardPanel）。帧体只写 items[{tempId,count}]，
//   与官服 hex 120c0a084930313030303032181b 同形 —— 坏样本：把这段删掉 ⇒ ①红；把整行 ItemInfo
//   塞进去 ⇒ ②红（多出 0800/1200/… 九段零值）。
//
// B 圣焰 DoT：60004x 的周期伤害。表侧 duration/interval 两列是空的，周期只能从 desc1「每秒…持续3秒」
//   反解（标 inferred），半径来自 TrapData.mainAttrScopePars 第 3 段 / 6。坏样本：删掉 dotAdd 调用 ⇒
//   ③④红；把半径当成格数（不除 6）⇒ ④红；不清理离场实例 ⇒ ⑤红。
//
// 干净树（CI 无 server/data）：本文件整组 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b19y :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const dot = await import('../../server/src/modules/combat_scene/trapdot.ts');
  const run = await import('../../server/src/modules/combat_scene/trapdotrun.ts');
  const { sceneMonster } = await import('../../server/src/core/scene.ts');

  const { deps } = makeDeps({ world: makeWorld(), sceneOthers: () => [], ctxsOfPlayer: () => [], onMonsterDead: () => {}, liveCtxs: new Set() });
  registerBlacksmith(deps);
  registerCombatScene(deps);

  /* ══════════ A. 分解的 S2C_32 ══════════ */

  test('b19y :: A 分解 59 之后补发 S2C_32，帧体只含 items[{tempId,count}]（官服同形）', () => {
    const handler = resolveHandler(59);
    assert.ok(handler, 'C2S_59 未注册进 router');
    const p = makePlayer({ lv: 60,
      items: [
        { uuid: 'd1', tempId: 'F01000001', count: 1, bag: 4, slot: 1 },
        { uuid: 'd2', tempId: 'F01000007', count: 1, bag: 4, slot: 2 },
      ],
    });
    const { ctx, frames } = makeCtx(p);
    handler({ items: ['d1', 'd2'] }, ctx, 0);
    const f32 = frames.filter((f) => f.id === 32);
    assert.equal(f32.length, 1, '分解必须恰好一帧 S2C_32（官服 seq 4993 就是一条），实际=' + JSON.stringify(frames.map((f) => f.id)));
    const body = f32[0].body;
    assert.deepEqual(Object.keys(body), ['items'], '官服 28 字节帧只有 items（field2），没有 weidu');
    assert.deepEqual(body.items, [{ tempId: 'I0100001', count: 2 }], '两件 quality1 新兵装 = 装备结晶 x2（EquipsData.decompose 列）');
    assert.deepEqual(Object.keys(body.items[0]).sort(), ['count', 'tempId'], '每行只写 tempId/count（多写零值会改变 wire 形状）');
  });

  test('b19y :: A 分解仍推 S2C_10 delList + 回执 59（不回退 19U §A.6 的既有修复）', () => {
    const handler = resolveHandler(59);
    const p = makePlayer({ lv: 60, items: [{ uuid: 'e1', tempId: 'F01000001', count: 1, bag: 4, slot: 3 }] });
    const { ctx, frames } = makeCtx(p);
    handler({ items: ['e1'] }, ctx, 7);
    const f10 = frames.filter((f) => f.id === 10);
    assert.ok(f10.length >= 1, 'S2C_10 不能丢');
    assert.ok(f10.some((f) => (f.body.delList ?? []).some((x) => x.uuid === 'e1')), '被拆的 uuid 必须在 delList 里');
    assert.ok(frames.some((f) => f.id === 59), 'C2S_59 必须有回执帧');
  });

  /* ══════════ B. 圣焰周期伤害 ══════════ */

  test('b19y :: B 60004x 的周期参数从 desc1 反解（表列 duration/interval 为空 ⇒ inferred）', () => {
    const info = dot.trapDotInfoOf('60004001');
    assert.ok(info, '60004001 必须被识别为地面周期伤害');
    assert.equal(info.baseId, '60004');
    assert.equal(info.intervalMs, 1000, 'desc1「每秒」⇒ 1000ms');
    assert.equal(info.durationMs, 3000, 'desc1「持续3秒」⇒ 3000ms');
    assert.equal(info.inferred, true, '两列都空 ⇒ 必须标 inferred');
    assert.equal(info.radiusCells, 2.5, 'TrapData.mainAttrScopePars 第3段 15 ⇒ 10*15px / 60px/格 = 2.5 格');
    assert.equal(info.maxTargets, 8, '第5段 = 最多 8 个目标');
    assert.deepEqual([info.pct, info.flat], [3, 2], 'Parameter "3%;2" ⇒ s1=3% 攻击强度 + s2=2');
  });

  test('b19y :: B 非周期技能不被误判（单体技能 / 无 trap 模板）', () => {
    assert.equal(dot.trapDotInfoOf('60001001'), null, '神圣打击不是地面持续伤害');
    assert.equal(dot.trapDotInfoOf(''), null);
    assert.equal(dot.trapDotInfoOf('99999999'), null);
  });

  test('b19y :: B 单跳伤害 = 攻击强度 × s1% + s2（最少 1）', () => {
    assert.equal(dot.dotTickDamage(100, 3, 2), 5, '100×3%+2 = 5');
    assert.equal(dot.dotTickDamage(60, 3.4, 5), 7, '60×3.4%+5 = 7.04 → 7');
    assert.equal(dot.dotTickDamage(0, 0, 0), 1, '下限 1，不能是 0（客户端 hurt=0 不飘字）');
  });

  test('b19y :: B 3 秒内跳 3 次、每跳对半径内的活怪扣血并推 S2C_111；离场后实例被清理', () => {
    const monsters = new Map();
    const m1 = sceneMonster({ id: 'M1', tId: 'Mb1003001', lv: 9, hp: 500, maxHp: 500, x: 11, y: 11, dead: false });
    const far = sceneMonster({ id: 'M9', tId: 'Mb1003001', lv: 9, hp: 500, maxHp: 500, x: 40, y: 40, dead: false });
    monsters.set('M1', m1);
    monsters.set('M9', far);

    const p = makePlayer({ lv: 16, items: [], mapId: 'm1003' });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 11 });
    const world = { save: () => {} };
    const dead = [];
    run.dotBindHost({
      ctxsOfPlayer: (id) => (String(id) === String(p.id) ? [ctx] : []),
      sceneOthers: () => [],
      onMonsterDead: (c, id) => dead.push(id),
    });
    run.dotResetForTest();
    // r383 20C：dotAdd 的 x/y 是 C2S_111 releaseX/Y 的**像素**（19Y 当时误传了格坐标，单测自洽但线上恒 hit=0）
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 630, 630, 2, Date.now()); // 630 = 格 10 的格心像素
    assert.ok(inst, 'dotAdd 必须建实例（坏样本：删掉 dotAdd 调用 ⇒ 本断言红）');
    assert.equal(run.dotCount(), 1);

    run.dotTickForTest(inst.id);
    const f111 = frames.filter((f) => f.id === 111);
    assert.equal(f111.length, 1, '每跳一帧 S2C_111');
    const body = f111[0].body;
    assert.equal(body.skillId, '60004001');
    assert.equal(body.id, p.id);
    assert.equal((body.actors ?? []).length, 1, '只有半径 2.5 格内的 M1 被命中（M9 在 40,40 远超半径）');
    assert.equal(body.actors[0].id, 'M1');
    assert.ok(body.actors[0].hurt >= 1, 'hurt 必须为正（客户端按 hurt 飘字）');
    assert.equal(m1.hp, 500 - body.actors[0].hurt, '服务端血量真扣');
    assert.equal(far.hp, 500, '半径外的怪一滴血都不掉');
    // batch58：官服 source=2 周期伤害帧（f1012/f1002/s1/1948/1902）只写到 field14，
    //   不带 transient/targetId/castingTime/needChong/targetPixesX/Y（显式 0 会多出 wire 字段）。
    for (const k of ['id', 'skillId', 'actors', 'selfX', 'selfY', 'releaseX', 'releaseY', 'targetX', 'targetY', 'dir', 'time', 'attackType', 'startSing']) {
      assert.ok(k in body, '官服 source=2 周期帧字段集合必须齐全，缺 ' + k);
    }
    assert.equal(body.source, 2, '周期伤害帧必须 source=2（官服 source=2 周期帧口径）');
    for (const k of ['transient', 'targetId', 'castingTime', 'needChong', 'targetPixesX', 'targetPixesY']) {
      assert.ok(!(k in body), '官服 source=2 周期帧不写 ' + k);
    }

    run.dotTickForTest(inst.id);
    run.dotTickForTest(inst.id);
    assert.equal(m1.hp, 500 - 3 * body.actors[0].hurt, '三跳都扣血（19U 现场只有施法瞬间那一下）');

    // 玩家离场：实例必须注销（19J 教训：不能挂在会被销毁的场景生命周期上就完事，还要显式清理）
    const n = run.dotReleaseOwner(p.id, 'm1003');
    assert.equal(n, 1, 'dotReleaseOwner 必须清掉该玩家在该场景的实例');
    assert.equal(run.dotCount(), 0);
    run.dotResetForTest();
  });

  test('b19y :: B 同一玩家同一张图只保留一片（SkillData.desc1「同一时间只能保留一片圣焰」）', () => {
    run.dotResetForTest();
    run.dotBindHost({ ctxsOfPlayer: () => [], sceneOthers: () => [], onMonsterDead: () => {} });
    const a = run.dotAdd('p1', 'm1003', 'm1003', '60004001', 90, 90, 0);
    const b = run.dotAdd('p1', 'm1003', 'm1003', '60004001', 330, 330, 0);
    assert.ok(a && b);
    assert.equal(run.dotCount(), 1, '旧实例必须被注销（同一时间一片）');
    run.dotResetForTest();
  });

  // 接线守卫：走**真实 C2S_111 handler**（不是直接调 dotAdd），删掉 111 里的 dotAdd 调用 ⇒ 本断言红。
  test('b19y :: B C2S_111 真接线：放 60004001 后周期实例被登记（删 dotAdd 调用 ⇒ 红）', () => {
    const handler = resolveHandler(111);
    assert.ok(handler, 'C2S_111 未注册进 router');
    run.dotResetForTest();
    const monsters = new Map();
    monsters.set('M1', sceneMonster({ id: 'M1', tId: 'Mb1003001', lv: 9, hp: 900, maxHp: 900, x: 11, y: 11, dead: false }));
    const p = makePlayer({ lv: 60, mapId: 'm1003', items: [] });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 21, px: 10, py: 10, mp: 1000, maxMp: 1000, scene: { key: 'm1003' } });
    run.dotBindHost({ ctxsOfPlayer: (id) => (String(id) === String(p.id) ? [ctx] : []), sceneOthers: () => [], onMonsterDead: () => {} });
    // 像素坐标（格 10,10 的格心 = 630,630），与真机 C2S_111 同口径
    handler({ skillId: '60004001', startSing: -1, releaseX: 630, releaseY: 630, selfX: 630, selfY: 630, dir: 2, targetId: 'M1', targetList: ['M1'] }, ctx, 1);
    assert.ok(frames.some((f) => f.id === 31), '陷阱实体帧 S2C_31 仍要发（不回归 19U §B.3）');
    assert.equal(run.dotCount(), 1, 'C2S_111 必须登记一片地面周期伤害（坏样本：删掉 dotAdd 调用 ⇒ 0）');
    run.dotResetForTest();
  });
}
