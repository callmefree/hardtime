// test/behavior/negcode-empty.test.mjs —— check-negcode-empty.mjs 的行为版（Batch 7B / P4 第二片）
//
// 原探针按「源码字面量」逐字断言 ctx.send(...) 全文（连局部变量名 p/body/items 都进了断言），
// 文件搬家/改名/局部变量重命名都会假红。本测试改成行为断言：
//   1) 注册 14 个模块 → 从路由表取 handler → 空状态（ctx.player=null）驱动；
//   2) 断言该 id 的拒绝帧真的发出来了，且 code<0、body===null；
//   3) 全局不变量：任何 code<0 帧都不得带 body（比逐点字面量更强，覆盖本测试驱动到的全部帧）；
//   4) 保留点（1788/944/947/1210/1918/1109/1912/71）—— 原探针末尾的 8 条字面量断言，
//      这里改成「真驱动 handler → 断言下发帧的 code 与 body 形状」，每条都注明改坏哪一行会红。
// 分工（r340 / §21.14.3 第 3 行）：正向（本文件）+ 号集合/旧空壳负向（tools/check-negcode-empty.mjs，56 条）。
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
  // 1912 推送帧的保留点要用真实烤位状态（1916 领取成功才 push），状态由 kaorou 模块单例提供。
  const { krSpots } = await import('../../server/src/modules/misc/kaorou.ts');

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
      const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
      handler(null, ctx, 7);
      const ok = okFrames(frames, id);
      assert.equal(ok.length, 1, 'C2S_' + id + ' 应发一帧成功帧，实际 frames=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
      assert.notEqual(ok[0].body, null, 'C2S_' + id + ' 成功帧必须带体');
    });
  }

  // ===== 保留点（原探针末尾 8 条字面量 → 行为断言，r340 / §21.14.3 第 3 行）=====
  // 这 8 处是「负码仍带体」的**故意例外**：客户端要靠 body 渲染降级态或复刻回放，改成 null 反而坏。
  // 每条末尾注明「改坏哪一行会让它红」，防止断言退化成恒真。
  const framesOf = (frames, id) => frames.filter((f) => f.id === id);

  test('negcode :: 1788 失败帧仍是完整 MzTeam（check-likedao 钉死）', () => {
    const handler = resolveHandler(1788);
    assert.ok(handler, 'C2S_1788 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
    handler({ strValue: '' }, ctx, 7); // 无伙伴 id ⇒ 走 !gid 拒绝分支
    const hit = framesOf(frames, 1788);
    assert.equal(hit.length, 1, '1788 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把失败帧 body 改成 null、删任一字段、或 code 改 0。
    assert.equal(hit[0].code, -1, '1788 失败帧 code 必须是 -1');
    assert.deepEqual(hit[0].body, { playerInfo: [], leaderId: '', time: '0', mzId: '' });
  });

  test('negcode :: 944 空队伍降级发送：code=-1 且仍带 Partners 体（F81）', () => {
    const handler = resolveHandler(944);
    assert.ok(handler, 'C2S_944 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
    handler(null, ctx, 7); // 空队伍 ⇒ pkTeamPayload.players 为空
    const hit = framesOf(frames, 944);
    assert.equal(hit.length, 1, '944 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把 body944.players.length > 0 ? 0 : -1 改成 0，或把帧体改成 null。
    assert.equal(hit[0].code, -1, '空队伍时 944 必须回 code=-1（0 字节帧会让客户端解引用 null）');
    const body = hit[0].body;
    assert.ok(body && Array.isArray(body.players) && Array.isArray(body.skillPrograms), '944 降级帧仍必须带 {players, skillPrograms}');
    assert.equal(body.players.length, body.skillPrograms.length, 'players 与 skillPrograms 必须同长同序');
  });

  test('negcode :: 947 空队伍降级发送：code=-1 且仍带 Partners 体（F81）', () => {
    const handler = resolveHandler(947);
    assert.ok(handler, 'C2S_947 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
    handler({ strValue: 'not-in-team', intValue: 1 }, ctx, 7); // 移出不在队里的伙伴 ⇒ ok=false
    const hit = framesOf(frames, 947);
    assert.equal(hit.length, 1, '947 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把 ok && body947.players.length > 0 ? 0 : -1 改成 0，或把帧体改成 null。
    assert.equal(hit[0].code, -1, '移出失败/空队伍时 947 必须回 code=-1');
    const body = hit[0].body;
    assert.ok(body && Array.isArray(body.players) && Array.isArray(body.skillPrograms), '947 降级帧仍必须带 {players, skillPrograms}');
    assert.equal(body.players.length, body.skillPrograms.length, 'players 与 skillPrograms 必须同长同序');
  });

  test('negcode :: 1210 F91 样板：失败帧 body 必须是 null（带 IntMsg 会让 protobuf 越界）', () => {
    const handler = resolveHandler(1210);
    assert.ok(handler, 'C2S_1210 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
    handler(null, ctx, 7); // 新号进度不足 ⇒ tbRankClaim ok=false
    const hit = framesOf(frames, 1210);
    assert.equal(hit.length, 1, '1210 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把失败分支的帧体换成带 {it} 的体，或 code 改 0。
    assert.equal(hit[0].code, -1, '1210 失败帧 code 必须是 -1');
    assert.equal(hit[0].body, null, '1210 失败帧必须 0 字节（客户端按 ErrorMsg 解体会 RangeError）');
  });

  test('negcode :: 1918 次级带体分支：logId 查不到时 code=-1 且 body={str:""}', () => {
    const handler = resolveHandler(1918);
    assert.ok(handler, 'C2S_1918 未注册进 router');
    const { ctx, frames } = makeCtx(makePlayer({ lv: 60 }));
    handler({ str: 'negcode-no-such-log' }, ctx, 7); // krFightPayload 查不到战报
    const hit = framesOf(frames, 1918);
    assert.equal(hit.length, 1, '1918 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把 body ? 0 : -1 改成 0，或把帧体 { str: body ? logId : '' } 改成 null。
    assert.equal(hit[0].code, -1, '战报不存在时 1918 必须回 code=-1');
    assert.deepEqual(hit[0].body, { str: '' });
  });

  test('negcode :: 1109 次级带体帧：r.ok=false 仍带 GuildCrossRankList', () => {
    const handler = resolveHandler(1109);
    assert.ok(handler, 'C2S_1109 未注册进 router');
    // 有公会 ⇒ gwStateOf 返回默认报名期状态（phase !== GW_BATTLE）⇒ gwChallenge.ok=false
    const p = makePlayer({ lv: 60, guild: { id: 'g-negcode-1109' } });
    const { ctx, frames } = makeCtx(p);
    handler({ strValue: '' }, ctx, 7);
    const hit = framesOf(frames, 1109);
    assert.equal(hit.length, 1, '1109 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把 r.ok ? 0 : -1 改成 0，或把帧体换成 null。
    assert.equal(hit[0].code, -1, '非战斗期发起挑战必须回 code=-1');
    const body = hit[0].body;
    assert.ok(body && Array.isArray(body.guildCrossRankInfo) && body.guildCrossRankInfo.length > 0, '1109 降级帧仍必须带 GuildCrossRankList 体');
    assert.equal(typeof body.guildCrossRankInfo[0]?.crossArenaRankInfo?.logId, 'string', '每行都必须有 crossArenaRankInfo.logId');
  });

  test('negcode :: 1912 推送帧：1916 领取成功后 push 烤肉背包', () => {
    const handler = resolveHandler(1916);
    assert.ok(handler, 'C2S_1916 未注册进 router');
    const p = makePlayer({ lv: 60, id: 'kr-negcode-1912' });
    // 真实烤位单例：占位给我、采集已结束（state=3）、未领过 ⇒ krClaim 成功。
    const spot = krSpots()[0];
    spot.occupyId = p.id; spot.team = []; spot.state = 3; spot.updatedAt = Date.now();
    const { ctx, frames } = makeCtx(p);
    handler({ str: '' }, ctx, 7);
    // 红点：删掉 1916 成功分支里的 push(1912, krBagPayload(p))，或换成不带 items 的载荷。
    assert.equal(framesOf(frames, 1916)[0]?.code, 0, '1916 领取应成功（烤位 state=3 且未领过）');
    const push = frames.filter((f) => f.id === 1912 && f.via === 'push');
    assert.equal(push.length, 1, '1916 成功后必须恰好推一帧 1912，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.via)));
    assert.ok(Array.isArray(push[0].body?.items) && push[0].body.items.length > 0, '1912 推送帧必须带烤肉背包 items');
  });

  test('negcode :: 71 满星次级带体：star>=STAR_MAX 时 code=-1 且带 {it1,it2}', () => {
    const handler = resolveHandler(71);
    assert.ok(handler, 'C2S_71 未注册进 router');
    const p = makePlayer({ lv: 60, items: [{ uuid: 'negcode-71', tempId: '10001', star: 999, starProgress: 0 }] });
    const { ctx, frames } = makeCtx(p);
    handler({ strValue: 'negcode-71' }, ctx, 7); // star 999 >= STAR_MAX(5) ⇒ 满星分支
    const hit = framesOf(frames, 71);
    assert.equal(hit.length, 1, '71 应恰好一帧，实际=' + JSON.stringify(frames.map((f) => f.id + ':' + f.code)));
    // 红点：把满星分支的帧体改成 null，或把 code 改 0。
    assert.equal(hit[0].code, -1, '满星升星必须回 code=-1');
    assert.deepEqual(hit[0].body, { it1: 999, it2: 0 });
  });
}
