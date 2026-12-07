// test/behavior/b20c-trap-units.test.mjs —— r383 Batch 20C：圣焰 DoT 每跳 hit=0 的根因回归钉（像素 ↔ 逻辑格 混用）。
//
// 现场（v01 日志，UTC 17:09~16:53 多处）：
//   C2S_111 {skillId:60004001, selfX:7890, selfY:4050, releaseX:7890, releaseY:4050, targetX:7830, targetY:3990}
//   → TRAP 31 at 7890,4050；DOT ADD r=2.5c；之后每跳 'hit=0 (no target in 2.5c)'。
// 根因：C2S_111 的 selfX/releaseX/targetX 是**像素**（client SkillNetworkManager.doRequestSkill：releaseX:N.x, releaseY:-N.y；
//   N=自身 node.position，圣焰 releaseRule 空 ⇒ 施法者脚下）；19Y 把像素原样当逻辑格去和怪物 m.x/m.y（格）比距离，
//   且 S2C_31 的 x/y（ThingTrap.init → setLogicPos，客户端当逻辑格）也是像素 ⇒ 火圈画到 7890,4050 格（地图外）。
// 坏样本（退回 19Y 旧代码必红）：下面所有用例的坐标都取自真实 v01 日志的像素值；
//   旧代码 ①命中用例 hit=0 ⇒ 红；②S2C_31 x=7890 ⇒ 红；③DoT 帧 selfX=格坐标 ⇒ 红。
//
// 干净树（CI 无 server/data）：本文件整组 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b20c :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const dot = await import('../../server/src/modules/combat_scene/trapdot.ts');
  const run = await import('../../server/src/modules/combat_scene/trapdotrun.ts');
  const { sceneMonster } = await import('../../server/src/core/scene.ts');

  const { deps } = makeDeps({ world: makeWorld(), sceneOthers: () => [], ctxsOfPlayer: () => [], onMonsterDead: () => {}, liveCtxs: new Set() });
  registerCombatScene(deps);

  const mon = (id, x, y, hp = 900) => sceneMonster({ id, tId: 'Mb1003001', lv: 9, hp, maxHp: hp, x, y, dead: false });
  const bindFor = (p, ctx) => run.dotBindHost({ ctxsOfPlayer: (id) => (String(id) === String(p.id) ? [ctx] : []), sceneOthers: () => [], onMonsterDead: () => {} });

  test('b20c :: 像素 → 逻辑格 与客户端 ThingUtils.pixesPos2LogicPos 同口径（真实日志样本）', () => {
    assert.deepEqual(dot.pxToCell(7890, 4050), { x: 131, y: 67 }, 'v01 17:53:22 releaseX/Y 7890,4050 = 格 131,67（C2S_13 同帧 points x:131,y:67,px:7890,py:4050）');
    assert.deepEqual(dot.pxToCell(6289, 1150), { x: 104, y: 19 }, '移动中的非格心像素：floor');
    assert.deepEqual(dot.pxToCell(7890, -4050), { x: 131, y: 67 }, 'Y 取绝对值（client logic y = floor(|py|/60)）');
    assert.deepEqual(dot.cellCenterPx(131, 67), { x: 7890, y: 4050 }, '格心像素 = (c+0.5)*60，与 C2S_13 的 px/py 一致');
    assert.equal(dot.trapDotInfoOf('60004001').radiusPx, 150, 'TrapData 第3段 15 ⇒ 10*15 = 150px（client getAroundThings (10*i)**2）');
  });

  test('b20c :: 坏样本 1（v01 实测）：站 7890,4050 放圣焰，相邻格怪 130,66 必须每跳被命中并推 S2C_111', () => {
    const monsters = new Map([['M631308', mon('M631308', 130, 66)]]);
    const p = makePlayer({ lv: 16, items: [], mapId: 'm1003' });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 11 });
    bindFor(p, ctx);
    run.dotResetForTest();
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 7890, 4050, 6, Date.now());
    assert.ok(inst);
    assert.deepEqual([inst.px, inst.py, inst.x, inst.y], [7890, 4050, 131, 67], '实例同时持有像素（判距）与逻辑格（S2C_31 / AOI）');
    for (let i = 1; i <= 3; i++) {
      const before = monsters.get('M631308').hp;
      run.dotTickForTest(inst.id);
      const f = frames.filter((x) => x.id === 111);
      assert.equal(f.length, i, '第 ' + i + ' 跳必须推一帧 S2C_111（旧代码恒 hit=0 ⇒ 0 帧）');
      const a = f[i - 1].body.actors;
      assert.equal(a.length, 1);
      assert.equal(a[0].id, 'M631308');
      assert.ok(a[0].hurt >= 1);
      assert.equal(monsters.get('M631308').hp, before - a[0].hurt, '服务端血量真扣');
      assert.equal(a[0].curHp, monsters.get('M631308').hp);
    }
    const body = frames.filter((x) => x.id === 111)[0].body;
    assert.deepEqual([body.selfX, body.selfY, body.releaseX, body.releaseY, body.targetX, body.targetY], [7890, 4050, 7890, 4050, 7890, 4050],
      'DoT 帧坐标与 C2S_111 同口径（像素、Y 为正），不得写成逻辑格');
    run.dotResetForTest();
  });

  test('b20c :: 半径边界按像素：用户样本 selfX=6289,1150——脚边怪被打、3.3 格外怪不被打', () => {
    // 用户实玩样本：self 6289,1150 / 怪 targetX 6330,1350（格 105,22，相距 204px > 150px 圣焰半径 ⇒ 圈外，合法 hit=0）
    const monsters = new Map([
      ['MIN', mon('MIN', 105, 19)], // 格心 6330,1170：距 6289,1150 ≈ 45px ⇒ 圈内
      ['MOUT', mon('MOUT', 105, 22)], // 格心 6330,1350：204px ⇒ 圈外
      ['MEDGE', mon('MEDGE', 107, 19)], // 格心 6450,1170：161px ⇒ 圈外（半径 150px）
    ]);
    const p = makePlayer({ lv: 16, items: [], mapId: 'm1003' });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 12 });
    bindFor(p, ctx);
    run.dotResetForTest();
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', 6289, 1150, 0, Date.now());
    run.dotTickForTest(inst.id);
    const ids = frames.filter((x) => x.id === 111).flatMap((x) => x.body.actors.map((a) => a.id));
    assert.deepEqual(ids, ['MIN'], '只命中圈内 MIN；204px 的 MOUT 与 161px 的 MEDGE 都在 150px 半径之外');
    assert.equal(monsters.get('MOUT').hp, 900);
    assert.equal(monsters.get('MEDGE').hp, 900);
    run.dotResetForTest();
  });

  test('b20c :: 命中按「最近的 N 个」（像素曼哈顿升序）截断到 maxTargets=8', () => {
    const monsters = new Map();
    // 9 只怪排成一行：格 100..108（Y=50），释放点在格 100 格心 ⇒ 最远那只 (108) 被截掉；格距 ≤2 的才在 150px 内，故再叠同格多只
    for (let i = 0; i < 9; i++) monsters.set('N' + i, mon('N' + i, 100 + (i % 3), 50 + Math.floor(i / 3)));
    const p = makePlayer({ lv: 16, items: [], mapId: 'm1003' });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 13 });
    bindFor(p, ctx);
    run.dotResetForTest();
    const c = dot.cellCenterPx(100, 50);
    const inst = run.dotAdd(p.id, 'm1003', 'm1003', '60004001', c.x, c.y, 0, Date.now());
    run.dotTickForTest(inst.id);
    const a = frames.filter((x) => x.id === 111)[0].body.actors;
    assert.equal(a.length, 8, 'TrapData 第5段 8 ⇒ 最多 8 个');
    assert.ok(!a.some((x) => x.id === 'N8'), '距离最远（格 102,52 ≈ 170px > 150px）的 N8 不在圈内');
    run.dotResetForTest();
  });

  // 真实 C2S_111 handler 接线：S2C_31 落逻辑格，DoT 登记像素。
  test('b20c :: C2S_111（v01 原始请求体）→ S2C_31 x/y 是逻辑格 131,67（不是 7890,4050）且 DoT 命中脚边怪', () => {
    const handler = resolveHandler(111);
    assert.ok(handler);
    run.dotResetForTest();
    const monsters = new Map([['M631308', mon('M631308', 130, 66)]]);
    const p = makePlayer({ lv: 16, mapId: 'm1003', items: [] });
    const { ctx, frames } = makeCtx(p, { monsters, connId: 22, px: 131, py: 67, mp: 1000, maxMp: 1000, scene: { key: 'm1003' } });
    bindFor(p, ctx);
    // v01 日志 16:53:22.501 C2S_111 原始请求体
    handler({ skillId: '60004001', attackSpeed: 3, selfX: 7890, selfY: 4050, releaseX: 7890, releaseY: 4050, targetX: 7830, targetY: 3990, dir: 6, mapId: 'm1003', targetId: 'M631308', targetList: ['M631308'], startSing: -1 }, ctx, 1);
    const f31 = frames.filter((f) => f.id === 31);
    assert.equal(f31.length, 1);
    const row = f31[0].body.trapList[0];
    assert.deepEqual([row.x, row.y], [131, 67], 'S2C_31 x/y = 逻辑格（ThingTrap.init → setLogicPos(net_x, net_y)）；旧代码是 7890,4050');
    assert.equal(row.templateId, 'trap60004001');
    assert.equal(run.dotCount(), 1);
    const before = monsters.get('M631308').hp;
    run.dotTickForTest('dot1-m1003');
    const dots = frames.filter((f) => f.id === 111).slice(1); // 第 0 帧是施法瞬间的直伤帧
    assert.equal(dots.length, 1, '周期第 1 跳必须有帧（旧代码 hit=0 ⇒ 0）');
    assert.ok(monsters.get('M631308').hp < before);
    run.dotResetForTest();
  });

  test('b20c :: 请求没带 releaseX/selfX 时退回施法者当前格心（不落 0,0 / NaN）', () => {
    const handler = resolveHandler(111);
    run.dotResetForTest();
    const p = makePlayer({ lv: 16, mapId: 'm1003', items: [] });
    const { ctx, frames } = makeCtx(p, { monsters: new Map(), connId: 23, px: 40, py: 30, mp: 1000, maxMp: 1000, scene: { key: 'm1003' } });
    bindFor(p, ctx);
    handler({ skillId: '60004001', startSing: -1, dir: 2, targetList: [] }, ctx, 1);
    const row = frames.filter((f) => f.id === 31)[0].body.trapList[0];
    assert.deepEqual([row.x, row.y], [40, 30]);
    run.dotResetForTest();
  });
}
