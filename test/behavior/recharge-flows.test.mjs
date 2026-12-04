// test/behavior/recharge-flows.test.mjs —— check-recharge-unit §9 的行为版（Batch 7B / P4 第二片）
//
// 原 §9 按 index.ts 的源码字面量断言接线（ctx.send(475…)、attrs.push(10001…)、rcWalletCommit 出现 6 次），
// 函数搬家/改名/局部变量重命名都会假红。本测试改成逐流程行为断言：
//   注册 shop → 从 core/router.ts 取 handler → 假 deps/假 ctx 驱动 → 断言真实下发帧与钱包落账。
// 断言实现在 tools/lib/recharge-flows.mjs（探针与 node:test 共用同一份，结论必然一致）。
//
// 干净树（CI，无 server/data）：配置表缺失时 runRechargeFlows() 返回 []，本文件整文件 skip。
import './_env.mjs';
import test from 'node:test';
import { HAS_DATA } from './_harness.mjs';
import { reportUnit } from '../unit/_harness.mjs';

if (!HAS_DATA) {
  test('recharge-flows :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表（RechargeData / GiftData / ChongZhi* 真表）' }, () => {});
} else {
  const { runRechargeFlows } = await import('../../tools/lib/recharge-flows.mjs');
  reportUnit(runRechargeFlows(), 'recharge-flows');
}
