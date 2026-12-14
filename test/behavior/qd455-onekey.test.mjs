// test/behavior/qd455-onekey.test.mjs —— 第 20D 轮：福利→签到「一键签到」按钮无效（C2S_455 无 handler）。
//
// 回归对象：
//   客户端 client-hot/QianDaoView.ts  yiJianQinJiao():
//     sendMsgCallBack(f.C2S_455, null, (e) => { 0==e && this.refresh(null) })
//   —— 空请求体 + 回调 uuid，**只判 code**；收到 0 之后自己再发 C2S_451 刷新。
//   proto/hot/msgmap.json 的 req/resp 都没有 455 ⇒ 服务端只能回 ack 空体帧（不能 ctx.send）。
//   旧行为：455 未注册 ⇒ index.ts 的未注册分支直接 return ⇒ 一帧不回 ⇒ 点了没反应
//   （v01 2026-12-08 01:07 CST 13 秒内空转 16 次，uuid 722→742）。
//
// 本用例在旧代码上必红：旧代码 resolveHandler(455) === null。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

const { deps, calls } = makeDeps({ world: { players: [], save: () => {} } });
if (HAS_DATA) registerActivity(deps);

test('20D :: C2S_455 已注册（旧代码没有这个 handler）', { skip }, () => {
  assert.equal(typeof resolveHandler(455), 'function');
});

test('20D :: 一键签到 —— code=0 空体帧 + uuid 回显 + 真发奖 + 451 刷新', { skip }, () => {
  const h = resolveHandler(455);
  const p = makePlayer({ lv: 60, loginDays: 5 });
  p.qdClaimed = [];
  p.qdTotalClaimed = [];
  const { ctx, frames } = makeCtx(p);
  h(null, ctx, 77);

  const ack = frames.filter((f) => f.id === 455);
  assert.equal(ack.length, 1, '一键签到必须回一帧 455');
  assert.equal(ack[0].code, 0, '客户端只认 code=0');
  assert.equal(ack[0].uuid, 77, 'uuid 必须回显，否则客户端回调摘不掉');
  assert.equal(ack[0].body, null, 'msgmap 无 455 类型 ⇒ 必须空体（带体会 encodeResp 抛错吞帧）');

  assert.ok(p.qdClaimed.length > 0, 'loginDays=5 应至少领到第 1~5 天的每日奖励');
  const grants = calls.filter((c) => c.key === 'grantSignItems');
  assert.equal(grants.length, p.qdClaimed.length + (p.qdTotalClaimed?.length ?? 0), '每个领取行都要 grantSignItems');

  const f451 = frames.filter((f) => f.id === 451);
  assert.equal(f451.length, 1, '领完要补推 451 让面板刷新');
  assert.ok(f451[0].body.awards.every((a) => a.state !== 2), '领过的行 state 不能再是 2（可领）');
});

test('20D :: 一键签到幂等 —— 第二次不再发奖', { skip }, () => {
  const h = resolveHandler(455);
  const p = makePlayer({ lv: 60, loginDays: 5 });
  p.qdClaimed = [];
  p.qdTotalClaimed = [];
  h(null, makeCtx(p).ctx, 81);
  const claimed = p.qdClaimed.length;
  const granted = calls.filter((c) => c.key === 'grantSignItems').length;
  h(null, makeCtx(p).ctx, 82);
  assert.equal(p.qdClaimed.length, claimed, '重复点一键签到不能重复发奖');
  assert.equal(calls.filter((c) => c.key === 'grantSignItems').length, granted);
});

test('20D :: loginDays=0 时一键签到不发奖但仍回 code=0', { skip }, () => {
  const h = resolveHandler(455);
  const p = makePlayer({ lv: 60, loginDays: 0 });
  p.qdClaimed = [];
  p.qdTotalClaimed = [];
  const { ctx, frames } = makeCtx(p);
  h(null, ctx, 83);
  assert.equal(frames.filter((f) => f.id === 455)[0].code, 0);
  assert.equal(p.qdClaimed.length, 0);
});