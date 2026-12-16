// test/behavior/batch58-holy-flame-rotation.test.mjs —— batch58：圣焰 DoT 周期帧不得把角色锁成站桩。
//
// 根因（客户端真源 client-hot-486）：
//   S2C_111 source=0 且 id==自己 → SkillNetworkManager.useSkillResp:1@4219 走 handleSkillSource；
//   60004 圣焰 skillType=1(SHUNFUA) 且 startSing=-1(Normal)：
//     @6228 刷新 SkillManager.lastClickSkill = now；
//     @7331 非默认技能 ⇒ player.IsSkillIng = true。
//   Thing.ts:1@20356 SHUNFUA 的 SkillTime=1 ⇒ ThingUser.ts:1@2232 要 now-lastClickSkill > 1020ms 才 resetSkillAttr；
//   SkillControl.ts:1@9821 useSkill 在 IsSkillIng 时拒绝一切非默认技能；PlayerControl.ts:1@11752 selectTarget 同样早退。
//   旧 trapdotrun 每跳发 source=0/startSing=-1/attackType=1 → 1s 一跳正好续上 1020ms 窗口，3 秒 DoT 全程站桩。
//
// 官服周期/追加伤害帧证据（captures/official 全部 111 解码）：
//   f1012/f1002/s1/1948/1902 的周期/追加伤害帧一律 source=2、startSing=-1、attackType=0；
//   客户端 source=2 走 handleBuffSource + handleCombatResult（不碰 net_curSkill/lastClickSkill/IsSkillIng），
//   伤害飘字与血条仍由 handleCombatResult → handleDamageResult 正常处理。
//   官服无玩家 60004 样本 ⇒ 周期帧 shape 按官方 source=2 周期帧口径（inferred）。
//
// 干净树（CI 无 server/data）：本文件整组 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('batch58 :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const run = await import('../../server/src/modules/combat_scene/trapdotrun.ts');
  const { sceneMonster } = await import('../../server/src/core/scene.ts');

  const { deps } = makeDeps({ world: makeWorld(), sceneOthers: () => [], ctxsOfPlayer: () => [], onMonsterDead: () => {}, liveCtxs: new Set() });
  registerCombatScene(deps);

  // 客户端 IsSkillIng 窗口复刻（只复刻与站桩相关的分支，逐行对应 client-hot-486 偏移见文件头）。
  // frames: [{ at, body }]；返回 t 时刻 auto-battle 是否被 IsSkillIng 挡住。
  const DEFAULT_IDS = new Set(['60000001', '10000001']);
  function clientSkillIngAt(frames, playerId, t) {
    let lastClickSkill = null;
    let isSkillIng = false;
    for (const f of frames) {
      if (f.at > t) break;
      const d = f.body || {};
      if (String(d.id ?? '') !== String(playerId)) continue;
      const source = Number(d.source ?? 0);
      if (source !== 0) continue; // source=2/3 走 handleBuffSource/handleTrapSource，不碰 IsSkillIng
      const startSing = Number(d.startSing ?? -1);
      const skillType = Number(d._skillType ?? 1); // 60004 = SHUNFUA
      const isDefault = DEFAULT_IDS.has(String(d.skillId ?? ''));
      if (startSing === 1 || startSing === -1) {
        if (!d.isTrigger && skillType !== 0) { /* net_curSkill = skillId */ }
        if (!isDefault && String(d.skillId ?? '') && !d.isTrigger) lastClickSkill = f.at;
      }
      if (!isDefault) isSkillIng = true;
      // onFrame 复位：now - lastClickSkill > 1e3*SkillTime + 20（SHUNFUA SkillTime=1）
      if (isSkillIng && lastClickSkill !== null && f.at - lastClickSkill > 1020) isSkillIng = false;
    }
    if (isSkillIng && lastClickSkill !== null && t - lastClickSkill > 1020) isSkillIng = false;
    return isSkillIng;
  }

  function setup(hp = 10000) {
    run.dotResetForTest();
    const monsters = new Map();
    const m1 = sceneMonster({ id: 'M1', tId: 'Mb1003001', lv: 9, hp, maxHp: hp, x: 11, y: 11, dead: false });
    monsters.set('M1', m1);
    const p = makePlayer({ lv: 60, mapId: 'm1003', items: [] });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 31, px: 10, py: 10, mp: 1000, maxMp: 1000, scene: { key: 'm1003' } });
    run.dotBindHost({ ctxsOfPlayer: (id) => (String(id) === String(p.id) ? [ctx] : []), sceneOthers: () => [], onMonsterDead: () => {} });
    return { p, ctx, frames, monsters, m1 };
  }

  test('batch58 :: 圣焰 DoT 周期帧按官服 source=2 周期伤害口径（不触发 handleSkillSource）', () => {
    const { p, frames, m1 } = setup();
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 630, 630, 2, Date.now());
    assert.ok(inst);
    run.dotTickForTest(inst.id);
    const f111 = frames.filter((f) => f.id === 111);
    assert.equal(f111.length, 1, '每跳一帧 S2C_111');
    const body = f111[0].body;
    assert.equal(body.source, 2, '周期伤害帧必须 source=2（官方 source=2 周期帧口径；source=0 会进 handleSkillSource 刷新 IsSkillIng）');
    assert.equal(body.startSing, -1, '官方 source=2 周期帧 startSing=-1');
    assert.equal(body.attackType, 0, '官方 source=2 周期帧 attackType=0');
    assert.deepEqual(Object.keys(body).sort(), ['actors', 'attackType', 'dir', 'id', 'releaseX', 'releaseY', 'selfX', 'selfY', 'skillId', 'source', 'startSing', 'targetX', 'targetY', 'time'].sort(), '帧体只含官服 source=2 周期帧字段（无 transient/targetId/castingTime 等零字段）');
    assert.equal(body.skillId, '60004001');
    assert.equal(body.id, p.id);
    assert.equal((body.actors ?? []).length, 1);
    assert.ok(body.actors[0].hurt >= 1, '出伤不丢：hurt>0 客户端才飘字');
    assert.equal(m1.hp, 10000 - body.actors[0].hurt, '服务端血量真扣');
    run.dotResetForTest();
  });

  test('batch58 :: 3 秒 DoT 期间 auto-battle 不再被 IsSkillIng 锁死（旧 source=0 必锁）', () => {
    const { p, ctx, frames } = setup();
    const handler = resolveHandler(111);
    assert.ok(handler);
    // 真实 C2S_111 施法 + 3 跳 DoT 帧体
    handler({ skillId: '60004001', startSing: -1, releaseX: 630, releaseY: 630, selfX: 630, selfY: 630, dir: 2, targetId: 'M1', targetList: ['M1'] }, ctx, 1);
    const castFrame = frames.filter((f) => f.id === 111)[0].body;
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 630, 630, 2, Date.now());
    assert.ok(inst);
    const tickBodies = [];
    for (let i = 0; i < 3; i++) {
      const before = frames.filter((f) => f.id === 111).length;
      run.dotTickForTest(inst.id);
      const after = frames.filter((f) => f.id === 111);
      assert.equal(after.length, before + 1);
      tickBodies.push(after[after.length - 1].body);
    }
    // 用真实帧体重建时间线：施法 t=0，DoT 每跳 +1000ms
    const timeline = [{ at: 0, body: { ...castFrame, _skillType: 1 } }];
    tickBodies.forEach((b, i) => timeline.push({ at: (i + 1) * 1000, body: { ...b, _skillType: 1 } }));
    for (const t of [1200, 1500, 2200, 2500, 3200, 3500]) {
      assert.equal(clientSkillIngAt(timeline, p.id, t), false, 't=' + t + 'ms 时 IsSkillIng 必须已复位，角色可放其他技能');
    }
    // 负样本（旧帧形 source=0）：1s 一跳续上 1020ms 窗口 ⇒ 整个 DoT 期间站桩；证明断言有效。
    const oldTimeline = timeline.map((f) => ({ at: f.at, body: { ...f.body, source: 0, attackType: 1 } }));
    for (const t of [1200, 1500, 2200, 2500, 3200, 3500]) {
      assert.equal(clientSkillIngAt(oldTimeline, p.id, t), true, '旧 source=0 帧在 t=' + t + 'ms 仍应锁住（复现用户实测站桩）');
    }
    assert.equal(clientSkillIngAt(oldTimeline, p.id, 4100), false, '最后一跳后 1020ms 才解锁（硬站约 4 秒）');
    run.dotResetForTest();
  });

  test('batch58 :: 圣焰 DoT 窗口内可继续放其他技能且三跳伤害不丢', () => {
    const { p, ctx, frames, m1 } = setup();
    const handler = resolveHandler(111);
    handler({ skillId: '60004001', startSing: -1, releaseX: 630, releaseY: 630, selfX: 630, selfY: 630, dir: 2, targetId: 'M1', targetList: ['M1'] }, ctx, 1);
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 630, 630, 2, Date.now());
    assert.ok(inst);
    const hpAfterFlame = m1.hp;
    // 1.2s 后 auto-battle 放神圣打击 60001001（T1 单体，主目标 M1）
    handler({ skillId: '60001001', startSing: -1, releaseX: 630, releaseY: 630, selfX: 630, selfY: 630, dir: 2, targetId: 'M1', targetList: ['M1'] }, ctx, 2);
    assert.ok(m1.hp < hpAfterFlame, '其他技能真实出伤');
    const hpAfterOther = m1.hp;
    for (let i = 0; i < 3; i++) run.dotTickForTest(inst.id);
    const dotFrames = frames.filter((f) => f.id === 111 && String(f.body.skillId) === '60004001' && Number(f.body.source ?? 0) === 2);
    assert.equal(dotFrames.length, 3, '三跳周期帧全部下发');
    const tickTotal = dotFrames.reduce((n, f) => n + Number((f.body.actors ?? []).find((a) => a.id === 'M1')?.hurt ?? 0), 0);
    assert.ok(tickTotal >= 3, '三跳均有正伤害');
    assert.equal(m1.hp, hpAfterOther - tickTotal, '三跳伤害不丢（与怪物血量逐跳闭合）');
    assert.ok(frames.some((f) => f.id === 111 && String(f.body.skillId) === '60001001'), '其他技能帧已下发');
    run.dotResetForTest();
  });
}
