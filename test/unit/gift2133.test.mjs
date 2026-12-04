// test/unit/gift2133.test.mjs —— check-gift2133-unit §8 的行为版（Batch 7C / r340）
//
// 为什么要它：原探针用 /\n  2133: \(d, ctx, uuid) => \{/ 断「表项存在」，同时钉死缩进、形参名与箭头体；
// 而「2133 真的会不会下发正确负载」根本没人验证。这里改成行为断言：
//   注册 shop 模块 → 从 core/router.ts 取 2133 的 handler → 假 ctx 驱动 → 断言真实下发帧（tab 0/1/2、台账 intValue、无 player 的负码）。
//
// 为什么放在 test/unit：本文件驱动的是单个 handler（不起服、不连端口、不写存档），与 recharge-flows 那类「多流程端到端」分开。
// _env.mjs 必须排在第一位：PROTO_DIR=hot 要在 core/proto.ts 求值前生效（isHot() 才为真）。
//
// 干净树（CI，无 server/data）：配置表缺失时整文件 skip。
import '../behavior/_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from '../behavior/_harness.mjs';

if (!HAS_DATA) {
  test('gift2133 :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表（ChongZhiGift1Data / ChongZhiGift2Data）' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const { rcGift1Rows, rcGift2Rows } = await import('../../server/src/modules/shared/recharge/recharge.ts');

  // router 对重复 msgId 直接抛错 ⇒ 整个文件只注册一次。
  registerShop(makeDeps({ world: makeWorld() }).deps);

  const drive = (msgId, player, req, uuid = 21) => {
    const handler = resolveHandler(msgId);
    assert.equal(typeof handler, 'function', 'C2S_' + msgId + ' 未注册 handler');
    const { ctx, frames } = makeCtx(player);
    handler(req, ctx, uuid);
    return frames;
  };
  const framesOf = (frames, id) => frames.filter((f) => f.id === id);
  const okFrame = (frames) => {
    const hit = frames.filter((f) => f.id === 2133 && f.code === 0);
    assert.equal(hit.length, 1, '2133 应恰好 1 帧 code=0，实际 frames=' + JSON.stringify(frames));
    return hit[0];
  };

  // ── 1. 表项存在性（行为版：能从路由表取到函数，不看源码形态） ───────────────────
  test('gift2133 :: 2133/2134 已注册（resolveHandler 可取）', () => {
    assert.equal(typeof resolveHandler(2133), 'function');
    assert.equal(typeof resolveHandler(2134), 'function');
  });
  test('gift2133 :: 2135/2136 本进程（shop）未注册 handler（全树负向仍在探针）', () => {
    assert.equal(resolveHandler(2135), undefined);
    assert.equal(resolveHandler(2136), undefined);
  });

  // ── 2. 无 player ⇒ 负码帧（旧探针只看到字面量，删掉这个分支仍绿） ───────────
  test('gift2133 :: 无 player ⇒ 2133 负码帧（code=-1）且不发正常帧', () => {
    const frames = drive(2133, null, { it: 0 });
    const neg = frames.filter((f) => f.id === 2133 && f.code < 0);
    assert.equal(neg.length, 1, 'frames=' + JSON.stringify(frames));
    assert.equal(neg[0].body, null, '负码帧必须无体（body 必须为 null）');
    assert.equal(frames.filter((f) => f.id === 2133 && f.code === 0).length, 0, 'frames=' + JSON.stringify(frames));
  });

  // ── 3. tab 0 / tab 1 → 真配置表行数（tab 真的被传进去了） ────────────────
  test('gift2133 :: tab0 → 第一页全量（strValue=配置 id 原文，hdEndTime 空串）', () => {
    const rows = rcGift1Rows(0);
    assert.ok(rows.length > 0, '配置表 ChongZhiGift1Data 有数据行');
    const frame = okFrame(drive(2133, makePlayer(), { it: 0 }));
    assert.equal(frame.body.list.length, rows.length, 'tab0 list 行数 = 表行数');
    assert.deepEqual(frame.body.list.map((x) => x.strValue), rows.map((r) => r.id), 'strValue 用配置 id 原文');
    assert.deepEqual(frame.body.list.map((x) => x.intValue), rows.map(() => 0), '未购买时 intValue 全 0');
    assert.equal(frame.body.hdEndTime, '', 'hdEndTime 恒空串（不编造）');
  });
  test('gift2133 :: tab1 → 第二页（证明 tab 参数真的传进了 payload，不是写死 0）', () => {
    const rows = rcGift2Rows(0);
    const frame = okFrame(drive(2133, makePlayer(), { it: 1 }));
    assert.equal(frame.body.list.length, rows.length, 'tab1 list 行数 = ChongZhiGift2Data 表行数');
    assert.deepEqual(frame.body.list.map((x) => x.strValue), rows.map((r) => r.id));
  });
  test('gift2133 :: 缺省 it ⇒ tab0（客户端首次打开不带参数）', () => {
    const frame = okFrame(drive(2133, makePlayer(), {}));
    assert.equal(frame.body.list.length, rcGift1Rows(0).length);
  });

  // ── 4. 台账 intValue → 已购次数（负载真正读 p.recharge） ─────────────────
  test('gift2133 :: gift1["2"]=1 ⇒ tab0 第二行 intValue=1，其余 0', () => {
    const player = makePlayer({ recharge: { gift1: { '2': 1 } } });
    const frame = okFrame(drive(2133, player, { it: 0 }));
    const row2 = frame.body.list.find((x) => x.strValue === '2');
    assert.ok(row2, 'tab0 list 里应有 id=2 的行');
    assert.equal(row2.intValue, 1);
    assert.equal(frame.body.list.filter((x) => x.intValue !== 0).length, 1, '只有已购那一行非 0');
  });

  // ── 5. tab2 / 非法 tab → 空 list（客户端 renderItem 对 type=2 读 i.id 会崩） ───────────
  test('gift2133 :: tab2 / tab9 ⇒ 空 list（不崩、不编造第三页）', () => {
    for (const tab of [2, 9, -1]) {
      const frame = okFrame(drive(2133, makePlayer(), { it: tab }));
      assert.deepEqual(frame.body.list, [], 'tab=' + tab + ' 应为空 list');
    }
  });

  // ── 6. 帧形态：uuid 回传 + 只发一帧 ───────────────────────────────────
  test('gift2133 :: 回包 uuid 透传且只发 1 帧', () => {
    const frames = drive(2133, makePlayer(), { it: 0 }, 33);
    assert.equal(framesOf(frames, 2133).length, 1, 'frames=' + JSON.stringify(frames));
    assert.equal(frames[0].uuid, 33, 'uuid 必须原样回传');
    assert.equal(frames[0].via, 'send', '2133 是带体回包，不走 ack');
  });
}
