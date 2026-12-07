// r374 Batch 19J（P0）：玩家 Tick 启动定时器不得随场景销毁（19J 根因回归钉）。
//
// 现场（v01，Muse 提供的日志 /workspace/.tmp/19j/v01.tail.log）：
//   04:03:40.597 [#5] enter role pmxcjebbh1qh     ← loginbatch 排定 tickT = setTimeout(startPlayerTick, 2000)
//   04:03:42.534 [#5] SCENE LEAVE m1001 peers=0   ← 客户端踩点传送（C2S_211），旧场景 peers 归零
//   04:03:42.534 [#5] SCENE m1003 tier=public peers=1
//   ⇒ 两帧相差 1.937s < 2s：sceneDestroy 把「还没到点」的 tickT 一起 clearTimeout，
//     playerTick 从此**一次都没跑过**。后果：回蓝 / AOI 补怪 / 脱战回血 / 红点 / 技能解锁全停。
//
// 19E 把根因判成「mpAt 只读不写」，但那条路径要求 tick 在跑；tick 没起来，再正确的回蓝公式
// 也不会被执行。本文件钉的是「tick 定时器的生命周期是连接级，不是场景级」。
//
// 本文件钉四件事：
//   ① tickT 不再 sceneAddTimer（坏样本：写回去 ⇒ 本用例红）；
//   ② tickT 由 ctx.pendingPlayerTick 持有，且 clearLoginTimers 会清（断线/重入不泄漏）；
//   ③ 场景销毁**不会**取消 pendingPlayerTick（模拟「换图」这条真实路径）；
//   ④ 源码守卫：loginbatch 里 tickT 行不得再出现在 sceneAddTimer 的参数里。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sceneAddTimer, sceneDestroy, sceneEnsure } from '../../server/src/core/scene.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('b19j :: 场景销毁只清 scene.timers，不清连接级的 pendingPlayerTick', async () => {
  // 复刻 19J 现场：登录时排一个 2s 的 tick 定时器，1.9s 时换图（旧场景 peers 归零 → destroy）。
  const fired = [];
  const ctx = { pendingPlayerTick: undefined };
  const sc = sceneEnsure('m1001', 'm1001', 'public');
  // 19E 及以前的写法：把 tickT 挂进场景（坏样本）；19J 起不再挂。
  ctx.pendingPlayerTick = setTimeout(() => fired.push('tick'), 120);
  // 真实路径：spawnT 仍然挂场景（它写的是本场景的怪），tick 不挂。
  const spawnT = setTimeout(() => fired.push('spawn'), 120);
  sceneAddTimer(sc, spawnT);
  await new Promise((r) => setTimeout(r, 40));
  sceneDestroy(sc.key); // ← 换图：旧场景 peers 归零，实例销毁
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(fired, ['tick'],
    '场景销毁后玩家 Tick 必须照常启动；spawnT 随场景取消是对的（旧图的怪不该再刷）');
});

test('b19j :: 坏样本 —— tickT 挂进场景时，换图会让它永不启动（19J 现场）', async () => {
  const fired = [];
  const sc = sceneEnsure('m1001-bad', 'm1001', 'public');
  const tickT = setTimeout(() => fired.push('tick'), 120);
  sceneAddTimer(sc, tickT); // ← 19E 及以前的写法
  await new Promise((r) => setTimeout(r, 40));
  sceneDestroy(sc.key);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(fired, [],
    '坏样本自证：tick 挂进场景 ⇒ 换图即被 clearTimeout ⇒ playerTick 永不启动（回蓝永久停摆）');
});

test('b19j :: loginbatch 源码守卫：tickT 不得再作为 sceneAddTimer 的参数', () => {
  const src = read('server/src/modules/shared/auth/loginbatch.ts');
  assert.ok(src.includes('ctx.pendingPlayerTick'), 'tick 定时器必须由 ctx.pendingPlayerTick 持有（连接级）');
  assert.ok(!/sceneAddTimer\(ctx\.scene, tickT\)/.test(src),
    '禁止复现 19J 根因：tickT 不得登记进场景（换图即销毁）');
  assert.ok(/sceneAddTimer\(ctx\.scene, spawnT\)/.test(src),
    'spawnT 仍应挂场景（它写的是本场景的怪，切图后旧场景刷怪无意义）');
  assert.ok(/ctx\.pendingPlayerTick = setTimeout\(/.test(src), 'tick 必须由 pendingPlayerTick 排定');
  const auth = read('server/src/modules/auth/index.ts');
  assert.ok(/clearTimeout\(ctx\.pendingPlayerTick\)/.test(auth),
    'clearLoginTimers 必须清 pendingPlayerTick（断线/重入 enterRole 不留野定时器）');
});

test('b19j :: 官服口径核对 —— 回蓝帧形 {24,25} 每 ~1s、扣蓝帧形 {25}', () => {
  // 证据来自 captures/official/20261124-s1（1786 单键帧 / 2510 双键帧）：
  //   regen 帧恒为 {currHp(24), currMp(25)}，间隔中位 1001ms；
  //   spend 帧恒为单键 {currMp(25)}。
  // 本用例只钉「我方回蓝推送走的是 {24,25} 这条」，与官服同形 —— 用源码断言避免依赖抓包文件。
  const idx = read('server/src/index.ts');
  const regen = idx.slice(idx.indexOf('if (reg.steps > 0)'), idx.indexOf('if (reg.steps > 0)') + 400);
  assert.ok(regen.includes('ATT.currHp') && regen.includes('ATT.currMp'),
    '回蓝帧必须同时带 currHp+currMp（官服 regen 帧形 {24,25}）');
  const cs = read('server/src/modules/combat_scene/index.ts');
  assert.ok(cs.includes('attrs: [{ key: ATT.currMp, value: String(ctx.mp) }]'),
    '扣蓝帧必须只带 currMp（官服 spend 帧形 {25}）');
});
test('b19j :: coop_fuben 探针判据收紧：只认「被杀 id 复活」，且 318 不再要求 items 非空', () => {
  // r374 Batch 19J：19J 修好 tick 后，非官方图的 S2C_17 每 4s 全量重播恢复，
  // coop_fuben 的「任意 17 帧就算重生」判据假红；同时团本奖励每日一次，第二次通关 items 为空也假红。
  // 这条用例钉住新判据的两个语义，并自带反证（坏样本必红）。
  const src = read('tools/check-coop-fuben.mjs');

  // ① 不得再用「任意 S2C_17」判重生 —— 必须比对被杀的那只 id
  assert.ok(!/\.some\(\(x\) => x\.id === 17 \|\|/.test(src),
    '禁止把任意 S2C_17 帧当成怪重生（重播 ≠ 重生）');
  assert.ok(src.includes('const killedId = String(fMonsA[0].id);'),
    '必须先记下被杀怪的 id，重生判据要比对它');
  assert.ok(src.includes("String(x.d?.id ?? '') === killedId"),
    'S2C_22 复活判据必须比对 killedId');
  assert.ok(src.includes("String(m?.id ?? '') === killedId"),
    'S2C_17 内的复活判据必须比对 killedId');

  // ② 318 不得再要求 items 非空（团本奖励每日一次，当天第二次通关 items 为空是正常的）
  assert.ok(!/waitF\(318, \(x\) => \(x\.d\?\.items \?\? \[\]\)\.length > 0\)/.test(src),
    '318 判据不得要求 items 非空（每日一次的团本奖励当天第二次为空）');
  assert.ok(src.includes('A.waitF(318), B.waitF(318),'), '318 只判「帧到了」');

  // 反证自检：把判据退回旧写法，本用例必须转红
  const bad = src.replace(
    'const aliveAgain = [...A.got, ...B.got].some((x) => {',
    'const aliveAgain = [...A.got, ...B.got].some((x) => x.id === 17 || (x.id === 22);',
  );
  assert.notEqual(bad, src, '反证样本必须真的改了判据');
  assert.ok(/\.some\(\(x\) => x\.id === 17 \|\|/.test(bad), '反证：旧写法仍会被本用例抓住');
});
