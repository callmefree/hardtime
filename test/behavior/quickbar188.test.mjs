// test/behavior/quickbar188.test.mjs —— check-quickbar.mjs U1–U6 字面量断言的行为版（Batch 7C / r340）
//
// 原 U1–U6 读 server/src 文本：`codeOnly.includes('p.skillQuick = rows')`、`!includes('10004')`、
// `includes('world.save()')`、`includes('ackCode(ctx, 188, -1, uuid)')` —— 只能证明字面量还在，
// 且切片失败时负向断言恒真（假绿）。本测试改成行为断言：
//   注册 bag_equip → resolveHandler(188) → 假 deps/假 ctx 驱动 → 断言真实回包与副作用
//   （p.skillQuick 写入 / world.save 调用 / 空列表零副作用 / 非法项过滤 / 无玩家拒绝）。
//
// 空列表分支是本号的历史回归点（第 228 轮复核 P2）：旧实现先写 p.skillQuick=[] + world.save() 再判空，
// 被拒请求会把玩家栏位清空并落盘。Q6/Q7 就是钉这条「拒绝零副作用」。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = await import('../../server/src/core/router.ts');
const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');

// world.save 计数（registerBagEquip 只允许调一次：router 对同号二次注册直接抛）。
const sink = { saves: 0 };
const world = { players: [], save: () => { sink.saves++; } };
const { deps } = makeDeps({ world });
registerBagEquip(deps);
const handler188 = resolveHandler(188);

function run188(player, payload) {
  sink.saves = 0;
  const logs = [];
  const { ctx, frames } = makeCtx(player, { log: (m) => logs.push(String(m)) });
  handler188(payload, ctx, 77);
  return { frames, logs };
}

const frames188 = (frames) => frames.filter((f) => f.id === 188);
const rowsOf = (frame) => (((frame || {}).body || {}).skillQuick || []).map((x) => [Number(x.index), String(x.skillId)]);

test('quickbar188 :: Q0 handler 188 已注册进 router', () => {
  assert.equal(typeof handler188, 'function', 'C2S_188 未注册进 router');
});

test('quickbar188 :: Q1 合法列表 → code=0 且回显排序后的值', () => {
  const p = makePlayer();
  const { frames } = run188(p, { skillQuick: [{ index: 3, skillId: '200002', auto: 0 }, { index: 0, skillId: '100001', auto: 1 }] });
  const f = frames188(frames);
  assert.equal(f.length, 1, '应只有一条 188 回包');
  assert.equal(f[0].code, 0, '合法列表应回 code=0');
  assert.deepEqual(rowsOf(f[0]), [[0, '100001'], [3, '200002']], '回包应按 index 升序回显上传值');
});

test('quickbar188 :: Q2 合法列表 → 写入真存档 p.skillQuick（排序后）', () => {
  const p = makePlayer();
  run188(p, { skillQuick: [{ index: 3, skillId: '200002' }, { index: 0, skillId: '100001' }] });
  assert.deepEqual((p.skillQuick || []).map((x) => [Number(x.index), String(x.skillId)]), [[0, '100001'], [3, '200002']],
    'p.skillQuick 应被整体替换为排序后的合法行：' + JSON.stringify(p.skillQuick));
});

test('quickbar188 :: Q3 合法列表 → world.save 被调用（落盘）', () => {
  const p = makePlayer();
  run188(p, { skillQuick: [{ index: 0, skillId: '100001' }] });
  assert.equal(sink.saves, 1, '成功路径必须 world.save() 一次（本次 ' + sink.saves + ' 次）');
});

test('quickbar188 :: Q4 非法项被过滤（index 越界 / skillId 非数字 / 空串 / 重复 index 后者覆盖）', () => {
  const p = makePlayer();
  const { frames } = run188(p, {
    skillQuick: [
      { index: 2, skillId: '300003' },
      { index: 99, skillId: '400004' },
      { index: 4, skillId: 'xyz' },
      { index: 5, skillId: '' },
      { index: 2, skillId: '555555' },
    ],
  });
  assert.deepEqual(rowsOf(frames188(frames)[0]), [[2, '555555']], '越界/非数字/空串应被过滤，同 index 后者覆盖');
  assert.deepEqual((p.skillQuick || []).map((x) => [Number(x.index), String(x.skillId)]), [[2, '555555']], '落库值应同口径过滤');
});

test('quickbar188 :: Q5 空列表 → code=-1 且 p.skillQuick 保持不变', () => {
  const p = makePlayer({ skillQuick: [{ index: 2, skillId: '300003', auto: 0 }] });
  const before = JSON.stringify(p.skillQuick);
  const { frames } = run188(p, { skillQuick: [] });
  const f = frames188(frames);
  assert.equal(f.length, 1, '空列表应回一条 188 负码帧');
  assert.equal(f[0].code, -1, '空列表应回 code=-1（不是 code=0 空帧）');
  assert.equal(f[0].body, null, '负码帧不得带 body');
  assert.equal(JSON.stringify(p.skillQuick), before, '被拒请求不得改写 p.skillQuick');
});

test('quickbar188 :: Q6 空列表 → 零副作用（world.save 未被调用）', () => {
  const p = makePlayer({ skillQuick: [{ index: 2, skillId: '300003', auto: 0 }] });
  run188(p, { skillQuick: [] });
  assert.equal(sink.saves, 0, '空列表拒绝分支不得落盘（旧实现先写盘再判空 ⇒ 这条会红）');
});

test('quickbar188 :: Q7 无玩家 → code=-1 且零副作用', () => {
  const { frames } = run188(null, { skillQuick: [{ index: 0, skillId: '100001' }] });
  const f = frames188(frames);
  assert.equal(f.length, 1, '无玩家应回一条 188 负码帧');
  assert.equal(f[0].code, -1, '无玩家应回 code=-1');
  assert.equal(sink.saves, 0, '无玩家不得落盘');
});
