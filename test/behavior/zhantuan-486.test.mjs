// test/behavior/zhantuan-486.test.mjs —— r350 Batch 13A：1.0.486 战团扩展（1567/1568/1569/1570/2191/2192/2193）
//
// 依据（/workspace/.tmp/r274/client-486，1.0.486 官方热更脚本）：
//  - ZhanTuanManager.ts _init：S2C_1566 dealChanllengeData / S2C_1569 dealLiChengBeiMsg /
//    S2C_1570 dealTalentMsg / S2C_2191 onTalentUpgrade / S2C_2193 talentReseted；
//    C2S_1567 IdMsg{str:挑战类型|null} → ChuanChengChallengeInfo；C2S_1569 无请求体。
//  - ZTChallengeView.ts onRewardClick：C2S_1568 Id2Msg{str1:类型,str2:任务 id}，回包按 str1/str2 置已领。
//  - ZTLiChengBeiView.ts onRewardClick：C2S_2192 IdMsg{str:任务 id}，回包按 str 置已领。
//  - ZTZhuanChangView.ts：C2S_1570 IdMsg{str:null} 拉天赋；C2S_2193 IdMsg{str:""} 重置。
//  - ZhanTuanTalentDlgUI.ts：C2S_2191 Id2Msg{str1:类型,str2:天赋 id} 升级。
//
// 官方挑战/历程碑/天赋配置表本地缺失（server/data/config 只有 ZhanTuanAttr/Data/Reward），
// 任务 id 与目标进度是「本地设计值·非官方还原」；本测试只锁协议字段与状态机。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerGuildHandlers } = HAS_DATA ? await import('../../server/src/modules/guild/index.ts') : { registerGuildHandlers: () => {} };

const { deps } = makeDeps({ world: { players: [], save: () => {}, byId: () => null, allPlayers: () => [] }, liveCtxs: new Set() });
if (HAS_DATA) registerGuildHandlers(deps);

const h = (id) => resolveHandler(id);

test('1567 传承挑战：返回三类挑战，每条带 id/status/list(it1,it2)（客户端按 config 渲染）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 10 });
  const { ctx, frames } = makeCtx(p);
  h(1567)(null, ctx, 61);
  const f = frames.find((x) => x.id === 1567 && x.code === 0);
  assert.ok(f, '应回 1567');
  assert.equal(f.body.challengeInfo.length, 3, '默认三类 z1000/z1001/z1002');
  for (const info of f.body.challengeInfo) {
    assert.ok(info.type, 'type 非空');
    assert.ok(info.challengeList.length >= 1, 'challengeList 非空');
    for (const t of info.challengeList) {
      assert.ok(t.id && [1, 2, 3].includes(t.status), 'Accepttask.status 取 TaskRewardState');
      assert.equal(t.list.length, 1, 'list[0] 是进度行');
      assert.equal(typeof t.list[0].it1, 'number');
      assert.equal(typeof t.list[0].it2, 'number');
    }
  }
});

test('1567 str=指定类型时只回该类型（客户端 Tab 切换按 type 取）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 1 });
  const { ctx, frames } = makeCtx(p);
  h(1567)({ str: 'z1001' }, ctx, 62);
  const f = frames.find((x) => x.id === 1567);
  assert.equal(f.body.challengeInfo.length, 1);
  assert.equal(f.body.challengeInfo[0].type, 'z1001');
});

test('1568 传承挑战领取：未达标拒绝（-1 且不落状态），达标只成功一次', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 1 }); // 进度 2 < 10
  const { ctx, frames } = makeCtx(p);
  h(1568)({ str1: 'z1000', str2: 'zt-z1000-1' }, ctx, 63);
  assert.ok(!frames.some((x) => x.id === 1568 && x.code === 0), '未达标不得回成功');
  assert.equal(p.zhantuan?.challenges?.['z1000:zt-z1000-1'], undefined);

  p.lv = 5; // 进度 10 → 可领
  const c2 = makeCtx(p);
  h(1568)({ str1: 'z1000', str2: 'zt-z1000-1' }, c2.ctx, 64);
  const ok = c2.frames.find((x) => x.id === 1568 && x.code === 0);
  assert.ok(ok, '达标应回成功');
  assert.deepEqual({ str1: ok.body.str1, str2: ok.body.str2 }, { str1: 'z1000', str2: 'zt-z1000-1' }, '回显类型/任务 id');
  assert.equal(p.zhantuan.challenges['z1000:zt-z1000-1'], 3);
  assert.ok(c2.frames.some((x) => x.id === 1566), '领取后补推 S2C_1566 刷新');

  const c3 = makeCtx(p);
  h(1568)({ str1: 'z1000', str2: 'zt-z1000-1' }, c3.ctx, 65);
  assert.ok(!c3.frames.some((x) => x.id === 1568 && x.code === 0), '重复领取必须拒绝');
});

test('1569 历程碑：返回 TaskDataAndSerProgress{taskData,serProgress}', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 10 });
  const { ctx, frames } = makeCtx(p);
  h(1569)(null, ctx, 66);
  const f = frames.find((x) => x.id === 1569);
  assert.equal(f.body.taskData.length, 3);
  assert.equal(typeof f.body.serProgress, 'number');
  assert.ok(f.body.taskData.every((t) => typeof t.id === 'string' && typeof t.status === 'number'));
});

test('2192 历程碑领取：未达标拒绝，达标回显任务 id 且只能领一次', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 1 });
  const c1 = makeCtx(p);
  h(2192)({ str: 'zt-lc-1' }, c1.ctx, 67);
  assert.ok(!c1.frames.some((x) => x.id === 2192 && x.code === 0));

  p.lv = 5; // 进度 10 ≥ target 10
  const c2 = makeCtx(p);
  h(2192)({ str: 'zt-lc-1' }, c2.ctx, 68);
  const ok = c2.frames.find((x) => x.id === 2192 && x.code === 0);
  assert.ok(ok);
  assert.equal(ok.body.str, 'zt-lc-1');
  assert.equal(p.zhantuan.lichengbei['zt-lc-1'], 3);

  const c3 = makeCtx(p);
  h(2192)({ str: 'zt-lc-1' }, c3.ctx, 69);
  assert.ok(!c3.frames.some((x) => x.id === 2192 && x.code === 0));
});

test('2191 天赋升级：每次 lv+1 并回显 Id2Msg，到本地上限 5 拒绝', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 10 });
  for (let i = 1; i <= 5; i++) {
    const { ctx, frames } = makeCtx(p);
    h(2191)({ str1: 's1000', str2: 't-1' }, ctx, 70 + i);
    const f = frames.find((x) => x.id === 2191 && x.code === 0);
    assert.ok(f, '第 ' + i + ' 次应成功');
    assert.equal(f.body.str1, 's1000');
    assert.equal(f.body.str2, 't-1');
    assert.equal(p.zhantuan.talents['s1000:t-1'], i);
  }
  const c6 = makeCtx(p);
  h(2191)({ str1: 's1000', str2: 't-1' }, c6.ctx, 76);
  assert.ok(!c6.frames.some((x) => x.id === 2191 && x.code === 0), '超过上限必须拒绝');
  assert.equal(p.zhantuan.talents['s1000:t-1'], 5);
});

test('1570 拉天赋：Talents 按类型回 {id, exp=lv}；2193 重置后清空并补推 1570', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 10 });
  const u = makeCtx(p);
  h(2191)({ str1: 's1002', str2: 'abc' }, u.ctx, 77);
  const q = makeCtx(p);
  h(1570)(null, q.ctx, 78);
  const f = q.frames.find((x) => x.id === 1570);
  const row = f.body.zhuanchang.find((x) => x.type === 's1002');
  assert.ok(row.Talents.some((t) => t.id === 'abc' && t.exp === 1), 'Talents 带 id 与 exp');

  const r = makeCtx(p);
  h(2193)({ str: '' }, r.ctx, 79);
  const reset = r.frames.find((x) => x.id === 2193 && x.code === 0);
  assert.ok(reset, '重置回 2193');
  assert.deepEqual(p.zhantuan.talents, {}, '重置清空');
  assert.ok(r.frames.some((x) => x.id === 1570), '重置后补推 1570');
});
