// test/behavior/sweep314.test.mjs —— check-sweep.mjs「源码 314 体」8 条字面量断言的行为版（Batch 7C / r340）
//
// 原脚本对 314 的断言全是源码文本：`codeOnly.includes('fbFreeConsume(')`、`!includes('addItemToBag(')` 等。
// 它们能证明「字面量还在」，不能证明「行为对」；而且切片失败时（锚点失配）负向断言恒真（假绿）。
// 本测试改成行为断言：注册 fuben_room → 从 core/router.ts 取 resolveHandler(314) → 假 deps/假 ctx 驱动
// → 断言真实下发帧（202/315/11）、真实副作用（扣次数 / 发奖 / 落盘）与拒绝分支。
//
// 「不 addItemToBag」的等价行为断言：同时注入 addCangPinItem / addItemToBag 两个 spy，成功路径只能命中前者
// （SC 前缀藏品走 addItemToBag 会被静默丢弃，而次数已扣 ⇒ 这是真实回归点）。
//
// 干净树（CI，无 server/data）：314 依赖 FubenConfig（gmSweepCheck / fbFreeGate）与 server/data/fuben.json
// （ffSweepReward 唯一合法奖励源），缺表时整文件 skip。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const MAP = 'f1001';
const NO_REWARD = 'fmt1001';

if (!HAS_DATA) {
  test('sweep314 :: 行为测试（干净树跳过）', { skip: '需要 server/data（FubenConfig.txt + fuben.json 真表）' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { fbFreeGrant, fbFreeLeft } = await import('../../server/src/modules/shared/fuben/fbfree.ts');

  // 三个 spy 的共享账本（registerFubenRoom 只允许调一次：router 对同号二次注册直接抛）。
  const sink = { saves: 0, cang: [], bag: [] };
  const world = { players: [], save: () => { sink.saves++; } };
  const { deps } = makeDeps({
    world,
    equipLvOf: () => 0,
    addCangPinItem: (ctx, tempId, count) => { sink.cang.push([String(tempId), Number(count)]); return true; },
    addItemToBag: (ctx, tempId, count) => { sink.bag.push([String(tempId), Number(count)]); return true; },
  });
  registerFubenRoom(deps);
  const handler314 = resolveHandler(314);

  function resetSink() { sink.saves = 0; sink.cang.length = 0; sink.bag.length = 0; }

  // 驱动一次 C2S_314，返回帧与日志。
  function run314(player, mapId) {
    resetSink();
    const logs = [];
    const { ctx, frames } = makeCtx(player, { log: (m) => logs.push(String(m)) });
    handler314({ str: mapId }, ctx, 42);
    return { frames, logs };
  }

  const ids = (frames, id) => frames.filter((f) => f.id === id);
  const rejected = (frames) => ids(frames, 314).filter((f) => f.code === -1);
  const accepted = (frames) => ids(frames, 314).filter((f) => f.code === 0);

  test('sweep314 :: Q0 handler 314 已注册进 router', () => {
    assert.equal(typeof handler314, 'function', 'C2S_314 未注册进 router');
  });

  test('sweep314 :: Q1 未授予次数 → code=-1（单帧负码，body=null）', () => {
    const p = makePlayer();
    const { frames } = run314(p, MAP);
    assert.equal(rejected(frames).length, 1, '应只有一条 314 负码帧');
    assert.equal(rejected(frames)[0].body, null, '负码帧不得带 body');
    assert.equal(accepted(frames).length, 0, '未授予次数不得回 code=0');
  });

  test('sweep314 :: Q2 未授予次数 → 不推 202 / 315（不扣不发）', () => {
    const p = makePlayer();
    const { frames } = run314(p, MAP);
    assert.equal(ids(frames, 202).length, 0, '未授予次数不得推 202');
    assert.equal(ids(frames, 315).length, 0, '未授予次数不得推 315');
    assert.equal(sink.saves, 0, '拒绝分支不得落盘');
    assert.equal(sink.cang.length, 0, '拒绝分支不得发奖');
  });

  test('sweep314 :: Q3 未授予次数走 gate 的 no-count 分支（不是 race 兜底）', () => {
    const p = makePlayer();
    const { logs } = run314(p, MAP);
    assert.ok(logs.some((l) => l.includes('SWEEP REJECT ' + MAP) && l.includes('no-count')),
      '拒绝日志应带 no-count（fbFreeGate 分支）：' + JSON.stringify(logs));
  });

  test('sweep314 :: Q4 无奖励表（FubenConfig 有行、fuben.json 无键）→ code=-1', () => {
    const p = makePlayer();
    assert.equal(fbFreeGrant(p, NO_REWARD, 2).ok, true, '前置：fmt1001 可授予次数');
    const { frames, logs } = run314(p, NO_REWARD);
    assert.equal(rejected(frames).length, 1, '无奖励表应回 code=-1');
    assert.equal(ids(frames, 202).length, 0, '无奖励表不得推 202');
    assert.equal(ids(frames, 315).length, 0, '无奖励表不得推 315');
    assert.ok(logs.some((l) => l.includes('no-reward-table')), '拒绝日志应带 no-reward-table：' + JSON.stringify(logs));
  });

  test('sweep314 :: Q5 无奖励表不扣次数、不落盘（拒绝零副作用）', () => {
    const p = makePlayer();
    fbFreeGrant(p, NO_REWARD, 2);
    const before = fbFreeLeft(p, NO_REWARD);
    run314(p, NO_REWARD);
    assert.equal(fbFreeLeft(p, NO_REWARD), before, '拒绝不得扣次数');
    assert.equal(Number((p.fbFree?.used ?? {})[NO_REWARD] ?? 0), 0, 'used 账本不得变');
    assert.equal(sink.saves, 0, '拒绝不得落盘');
  });

  test('sweep314 :: Q6 授予后 → code=0（ack 帧，body=null）', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    const { frames } = run314(p, MAP);
    assert.equal(accepted(frames).length, 1, '授予后应回 code=0');
    assert.equal(accepted(frames)[0].body, null, 'ack 帧 body 应为 null');
    assert.equal(rejected(frames).length, 0, '成功路径不得夹带负码帧');
  });

  test('sweep314 :: Q7 授予后 202 items = 3 物品 + 货币行 10001x300', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    const { frames } = run314(p, MAP);
    const p202 = ids(frames, 202);
    assert.equal(p202.length, 1, '成功路径应推一条 202');
    const items = (p202[0].body || {}).items || [];
    assert.equal(items.length, 4, '202 items 应为 3 物品 + 1 货币行：' + JSON.stringify(items));
    const moneyRow = items.find((x) => String(x.tempId) === '10001');
    assert.ok(moneyRow, '202 缺货币行 10001：' + JSON.stringify(items));
    assert.equal(Number(moneyRow.count), 300, '货币行数量应为 300');
    const dropIds = items.filter((x) => String(x.tempId) !== '10001').map((x) => String(x.tempId)).sort();
    assert.deepEqual(dropIds, ['E02010001', 'E02010002', 'E02010003'], '掉落 id 应取 fuben.json 真表');
  });

  test('sweep314 :: Q8 授予后 315 left 递减（2→1）且 key=mapId', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    const { frames } = run314(p, MAP);
    const p315 = ids(frames, 315);
    assert.equal(p315.length, 1, '成功路径应推一条 315');
    assert.equal(String((p315[0].body || {}).key), MAP);
    assert.equal(Number((p315[0].body || {}).value), 1, '315 应下发扣减后的剩余次数 1');
  });

  test('sweep314 :: Q9 授予后真扣次数（fbFreeConsume：used=1 / left=1）', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    run314(p, MAP);
    assert.equal(Number((p.fbFree?.used ?? {})[MAP] ?? 0), 1, 'used 账本应 +1');
    assert.equal(fbFreeLeft(p, MAP), 1, '剩余次数应从 2 减到 1');
  });

  test('sweep314 :: Q10 授予后真落盘（world.save 被调用）', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    run314(p, MAP);
    assert.ok(sink.saves >= 1, '成功路径必须 world.save()（本次 ' + sink.saves + ' 次）');
  });

  test('sweep314 :: Q11 成功路径只走 addCangPinItem（addItemToBag 零命中）', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    run314(p, MAP);
    assert.deepEqual(sink.cang, [['E02010001', 1], ['E02010002', 1], ['E02010003', 1]],
      'addCangPinItem 应按真表逐项发奖：' + JSON.stringify(sink.cang));
    assert.equal(sink.bag.length, 0, '成功路径不得用 addItemToBag（SC 藏品会被静默丢弃）');
  });

  test('sweep314 :: Q12 授予后真发钱/真加经验（11 帧与玩家状态一致）', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 2);
    const before = { lv: p.lv, exp: p.exp };
    const { frames } = run314(p, MAP);
    assert.equal(p.money, 300, 'f1001 应加 300 金');
    // 经验按真实成长曲线结算（可能升级、余数进位）⇒ 断言「涨了 + 帧与状态一致」，不钉死 60。
    assert.ok(p.lv > before.lv || p.exp > before.exp, '经验应真的涨了：' + JSON.stringify({ before, lv: p.lv, exp: p.exp }));
    const f11 = ids(frames, 11);
    assert.equal(f11.length, 1, '成功路径应推一条 11 属性帧');
    const attrs = (f11[0].body || {}).attrs || [];
    const attr = (key) => (attrs.find((x) => Number(x.key) === key) || {}).value;
    assert.equal(String(attr(10001)), '300', '11 帧钱袋应为新值 300：' + JSON.stringify(attrs));
    assert.equal(String(attr(20000)), String(p.lv), '11 帧等级应与玩家一致');
    assert.equal(String(attr(20006)), String(p.exp), '11 帧经验应与玩家一致');
  });

  test('sweep314 :: Q13 次数用尽 → code=-1 且无 202 / 不再落盘', () => {
    const p = makePlayer();
    fbFreeGrant(p, MAP, 1);
    const first = run314(p, MAP);
    assert.equal(accepted(first.frames).length, 1, '前置：第一次扫荡应成功');
    assert.equal(fbFreeLeft(p, MAP), 0, '前置：次数应用尽');
    const { frames } = run314(p, MAP);
    assert.equal(rejected(frames).length, 1, '次数用尽应回 code=-1');
    assert.equal(ids(frames, 202).length, 0, '次数用尽不得推 202');
    assert.equal(sink.saves, 0, '次数用尽不得落盘');
    assert.equal(Number((p.fbFree?.used ?? {})[MAP] ?? 0), 1, '次数用尽不得再扣');
  });
}
