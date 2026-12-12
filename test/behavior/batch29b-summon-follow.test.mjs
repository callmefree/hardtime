// Batch29B：术士召唤物乱跑修复（29a 诊断 P0/P1）。
// 客户端真源 client-hot-486/：
//   ThingFollower.ts:1 addWalkPath 逐点 pos={x:o.px, y:-o.py}（像素终点），doWalk→notifyWalk→doForceAction(WALK)，Thing.ts:doAction 以 distance/net_speed 定步长；
//   Thing.ts:1 addWalkPath 只读 points[1] 当终点 {x:e.px, y:-e.py} ⇒ 13 帧至少 2 点且 px/py 必填格心像素；
//   ThingUtils.logicPos2PixesPos(x,y)={(x+.5)*60, -(y+.5)*60} ⇒ 线上 px/py 为正格心×60（与 sendMonsterStep 同口径）。
// 服务端帧形由 summonTick 经 wvMoveReq 下发；本测直接 import wvMoveReq + 读 index.ts 源码钉住构造，
// 并用 summonStep 纯函数钉步频/追怪/拴绳三条行为（修前必红）。不改伤害公式、不碰 Boss 伤害（TC-030）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const mod = HAS_DATA ? await import('../../server/src/modules/combat_scene/summon.ts') : null;
const wv = HAS_DATA ? await import('../../server/src/modules/shared/combat/worldview.ts') : null;

const idxSrc = () => readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');

function mkState(id, spec, x, y) {
  const st = mod.spawnSummon('p1', spec, 10, x, y, 0);
  assert.ok(st, 'spawnSummon 应成功（需 ZhaoHuanWuData）');
  st.x = x; st.y = y; st.id = id;
  return st;
}

test('29B-1 帧形(P0): summonTick move/warp 两处 13 帧 points≥2 且 px/py=格心×60（修前单点 px=0 必红）', { skip: SKIP }, () => {
  const src = idxSrc();
  // 召唤物 13 帧构造必须走 summonStepPoints（与 sendMonsterStep 同形）；禁止再发单点 {x,y} 无 px/py。
  assert.match(src, /summonStepPoints\(a\.fromX, a\.fromY, a\.x, a\.y\)/, 'move/warp 必须用多点格心帧构造');
  assert.doesNotMatch(src, /ctx\.send\(13, wvMoveReq\(a\.id[^)]*\[\{ x: a\.x, y: a\.y \}\]/, '禁止 13 号单点无 px/py 帧（客户端朝像素原点走；14 号停步帧不在此列）');
  // 行为级：构造出的帧经 wvMoveReq 后 points≥2、每点 px=(x+.5)*60 py=(y+.5)*60、终点与目标格一致。
  const fn = mod.summonStepPoints;
  assert.equal(typeof fn, 'function', 'summon.ts 必须导出 summonStepPoints');
  const pts = fn(10, 10, 13, 12);
  assert.ok(Array.isArray(pts) && pts.length >= 2, 'points 至少 2 点');
  for (const p of pts) {
    assert.equal(p.px, Math.round((p.x + 0.5) * 60), 'px=格心×60 点=' + JSON.stringify(p));
    assert.equal(p.py, Math.round((p.y + 0.5) * 60), 'py=格心×60 点=' + JSON.stringify(p));
    assert.notEqual(p.px, 0, 'px 不得为 0（客户端像素终点）');
    assert.notEqual(p.py, 0, 'py 不得为 0（客户端取负作像素终点）');
  }
  const last = pts[pts.length - 1];
  assert.deepEqual([last.x, last.y], [13, 12], '末点=终点格');
  const body = wv.wvMoveReq('sm-p1-1', 'm1', pts);
  assert.ok(body.points.length >= 2, '线缆帧 points≥2');
  assert.equal(body.points[body.points.length - 1].px, Math.round((13 + 0.5) * 60));
  assert.equal(body.points[body.points.length - 1].py, Math.round((12 + 0.5) * 60));
});

test('29B-2 步频(P1): 一次 tick 沿归队方向补多步 ≥ 玩家步频（修前 1 格/秒必红）', { skip: SKIP }, () => {
  const spec = mod.summonSpecOf('100006001');
  const s = mkState('sm-step', spec, 10, 10);
  // 主人在 6 格外（未超 warp 7）：召唤物应在一次 tick 内连走 ≥3 格（1000ms tick 下 ≥3 格/秒，远超旧 1 格/秒）。
  const acts = mod.summonStep([s], { x: 16, y: 10 }, [], 1000);
  const mv = acts.filter((a) => a.kind === 'move');
  assert.ok(mv.length >= 1, '应产生归队 move');
  const dist = Math.hypot(s.x - 10, s.y - 10);
  assert.ok(dist >= 3, '一次 tick 应连走 ≥3 格，实际终点=' + s.x + ',' + s.y + ' dist=' + dist);
  assert.ok(dist <= 6, '不得越过主人继续走 dist=' + dist);
  // 从原点到终点的位移与帧一致（每步 from→to 接续）。
  let cx = mv[0].fromX, cy = mv[0].fromY;
  for (const a of mv) { assert.deepEqual([a.fromX, a.fromY], [cx, cy], '步与步须接续'); cx = a.x; cy = a.y; }
  assert.deepEqual([s.x, s.y], [cx, cy], '状态终点=最后一步终点');
});

test('29B-3 近战追怪(P1): 射程外但 withinLeash 且主人有目标时走向目标，到 2.2 再出手（修前原地不动必红）', { skip: SKIP }, () => {
  const spec = mod.summonSpecOf('100006001'); // ss_xkxz 近战
  const s = mkState('sm-melee', spec, 10, 10);
  const mon = { id: 'M1', x: 14, y: 10, hp: 500, dead: false };
  const acts = mod.summonStep([s], { x: 12, y: 10, lastTargetId: 'M1' }, [mon], 1000);
  const chase = acts.filter((a) => a.kind === 'move');
  assert.ok(chase.length >= 1, '射程外应走向目标（move），实际=' + JSON.stringify(acts));
  assert.ok(!acts.some((a) => a.kind === 'attack'), '未到 2.2 格不得先出手');
  assert.ok(s.x > 10, '应朝目标 +x 移动，实际 x=' + s.x);
  // 连 tick 推进：终将进入 2.2 并出手（不改伤害公式，只验动作序列）。
  let attacked = false;
  for (let t = 2000; t <= 6000 && !attacked; t += 1000) {
    const a2 = mod.summonStep([s], { x: 12, y: 10, lastTargetId: 'M1' }, [mon], t);
    if (a2.some((a) => a.kind === 'attack' && a.targetId === 'M1')) attacked = true;
  }
  assert.ok(attacked, '追到 2.2 格内后应出手');
  const d = Math.hypot(mon.x - s.x, mon.y - s.y);
  assert.ok(d <= 2.2 + 0.01, '出手时应在 2.2 格内 dist=' + d);
});

test('29B-4 远程拴绳收紧(inferred): 远程豁免取消，怪离主人>5 格不打、改归队（修前远程锁远怪必红）', { skip: SKIP }, () => {
  const spec = mod.summonSpecOf('100005001'); // ss_xg 远程，射程 9
  const s = mkState('sm-ranged', spec, 10, 10);
  // 怪距召唤物 8 格（旧远程射程内直接打），但距主人 8 格 > 拴绳 5 ⇒ 不得出手，应归队（主人已在 2.5 内则不追也不打）。
  const far = { id: 'M9', x: 18, y: 10, hp: 500, dead: false };
  const acts = mod.summonStep([s], { x: 10, y: 10, lastTargetId: 'M9' }, [far], 1000);
  assert.ok(!acts.some((a) => a.kind === 'attack'), '远程不得锁主人 5 格外怪（inferred 收紧）');
  // 怪离主人 4 格、距召唤物 8 格（射程内）⇒ 仍可远程出手（收紧后不误伤合法远程）。
  const s2 = mkState('sm-ranged2', spec, 10, 10);
  const nearOwner = { id: 'M8', x: 14, y: 10, hp: 500, dead: false };
  const acts2 = mod.summonStep([s2], { x: 10, y: 10, lastTargetId: 'M8' }, [nearOwner], 1000);
  assert.ok(acts2.some((a) => a.kind === 'attack' && a.targetId === 'M8'), '怪在主人 5 格内时远程照常出手');
});
