// test/behavior/negcode-empty.test.mjs —— check-negcode-empty.mjs 的行为版（Batch 7B / P4 第二片）
//
// 原探针按「源码字面量」逐字断言 ctx.send(...) 全文（连局部变量名 p/body/items 都进了断言），
// 文件搬家/改名/局部变量重命名都会假红。本测试改成行为断言：
//   1) 注册 14 个模块 → 从路由表取 handler → 空状态（ctx.player=null）驱动；
//   2) 断言该 id 的拒绝帧真的发出来了，且 code<0、body===null；
//   3) 全局不变量：任何 code<0 帧都不得带 body（比逐点字面量更强，覆盖本测试驱动到的全部帧）。
// 原脚本保留（tools/check-negcode-empty.mjs），两者在当前代码上结论一致。
//
// 干净树（CI，无 server/data）：activity/battlefront.ts 在求值期读 moxiZhanChangConstData，
// 无法 import 全部模块，故整文件 skip（不是「删断言」，是环境不具备）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

// 与原探针 WAVES 的号集合逐号对应（51 个号；原探针的负向 !includes 断言在源码文本层由它自己保留）。
const IDS = [
  566, 568, 565, 504, 1910, 1917, 1789, 974,
  303, 311, 703, 720, 1073, 1074, 945, 946,
  713, 786, 796, 1071, 1078, 1918,
  200, 1103, 1109, 1111, 1115, 1912,
  1105, 1118, 1422, 1202, 1203, 917, 919, 1549, 1324, 1182, 1684, 1696, 1907, 71,
  276, 343, 727, 981, 1108, 1116, 1122, 1905,
  1114,
];
// 成功路径不得被「空帧化」误伤：空状态仍应发 code=0 且带真实载荷。
const OK_CASES = [566, 974, 1912, 200];

if (!HAS_DATA) {
  test('negcode :: 行为测试（干净树跳过）', { skip: '需要 server/data 配置表（activity/battlefront.ts 求值期读表）' }, () => {});
} else {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerGm } = await import('../../server/src/modules/gm/index.ts');
  const { registerSocial } = await import('../../server/src/modules/social/index.ts');
  const { registerMisc } = await import('../../server/src/modules/misc/index.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerSkillTalent } = await import('../../server/src/modules/skill_talent/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerGuildHandlers } = await import('../../server/src/modules/guild/index.ts');
  const { registerRechargeGift } = await import('../../server/src/modules/recharge_gift/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const { registerTask } = await import('../../server/src/modules/task/index.ts');
  const { registerFubenRoom } = await import('../../server/src/modules/fuben_room/index.ts');
  const { registerCombatScene } = await import('../../server/src/modules/combat_scene/index.ts');
  const { registerAuth } = await import('../../server/src/modules/auth/index.ts');
  const { makeCtx, makeDeps, makePlayer, makeWorld, negativeFrames, okFrames } = await import('./_harness.mjs');

  // 注册顺序与 index.ts 的 MODULE_REGISTRY 一致。
  const REGISTRY = [registerGm, registerSocial, registerMisc, registerShop, registerBlacksmith, registerSkillTalent, registerBagEquip, registerGuildHandlers, registerRechargeGift, registerActivity, registerTask, registerFubenRoom, registerCombatScene, registerAuth];
  const { deps } = makeDeps({ world: makeWorld() });
  for (const reg of REGISTRY) reg(deps);

  for (const id of IDS) {
    test('negcode :: C2S_' + id + ' 空状态拒绝帧 code<0 且 body=null', () => {
      const handler = resolveHandler(id);
      assert.ok(handler, 'C2S_' + id + ' 未注册进 router');
      const { ctx, frames } = makeCtx(null);
      handler(null, ctx, 7);
      const neg = negativeFrames(frames, id);
      assert.equal(neg.length, 1, 'C2S_' + id + ' 应恰好一帧拒绝帧，实际 frames=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
      assert.equal(neg[0].body, null, 'C2S_' + id + ' 拒绝帧 body 必须是 null（客户端按 ErrorMsg 解、带体会被静默丢弃）');
      for (const f of frames) {
        if (f.code < 0) assert.equal(f.body, null, 'C2S_' + f.id + ' 负码帧不得带 body');
      }
    });
  }

  for (const id of OK_CASES) {
    test('negcode :: C2S_' + id + ' 成功路径仍发 code=0 且带体', () => {
      const handler = resolveHandler(id);
      assert.ok(handler, 'C2S_' + id + ' 未注册进 router');
      const { ctx, frames } = makeCtx(makePlayer());
      handler(null, ctx, 7);
      const ok = okFrames(frames, id);
      assert.equal(ok.length, 1, 'C2S_' + id + ' 应发一帧成功帧，实际 frames=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
      assert.notEqual(ok[0].body, null, 'C2S_' + id + ' 成功帧必须带体');
    });
  }
}
