// test/behavior/b20o-hjy-signin.test.mjs —— 第 20O 轮：英雄纪元（HJY）「纪元签到无法领取」。
//
// 回归对象（官服抓包 captures/official/20261202-c1 的 S2C_1541 + client-hot/heroJiYuanSignedView.ts）：
//   官服 QDInfo：loginDays=0，awards 依次 6/6/6/2/1/1/1（1 未到 / 2 今日可领 / 3 已领 / 6 漏签可补）。
//   客户端 renderItem：只给 state==2 的档开按钮（发 C2S_1542 {strValue:id}）；state 6 显示补签按钮。
//
// 旧代码上本用例必红：hjySignedPayload() 恒发 state=1、loginDays=0 ⇒ 按钮全灰（「领不了」）；
// 1542 只 echo payload，不发奖、不写 p.hjy.signed ⇒ 即便能点也领不到。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const M = HAS_DATA ? await import('../../server/src/modules/misc/herojiyuan.ts') : null;
const { registerMisc } = HAS_DATA ? await import('../../server/src/modules/misc/index.ts') : { registerMisc: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

function grant(p, tempId, count) {
  const it = (p.items ?? []).find((i) => i.tempId === tempId);
  if (it) it.count += count; else (p.items ??= []).push({ tempId, count });
}
const { deps, calls } = makeDeps({
  world: { players: [], save: () => {} },
  springGrantAwards: (ctx, list) => { for (const g of list ?? []) grant(ctx.player, g.tempId, g.count); return []; },
  grantSignItems: (_ctx, p, body) => { for (const [t, n] of body?.items ?? []) grant(p, t, n); },
  consumeItems: () => true,
  countItem: (p, t) => (p.items ?? []).filter((i) => i.tempId === t).reduce((n, i) => n + i.count, 0),
  pushItemStock: () => {},
});
if (HAS_DATA) registerMisc(deps);

const fresh = () => { const p = makePlayer({ lv: 30 }); p.items = []; p.hjy = undefined; M.hjyStateOf(p); return p; };

test('20O :: 1541 四态编码（旧实现恒 state=1 ⇒ 按钮全灰）', { skip }, () => {
  const p = fresh();
  const q = M.hjySignedPayload(p);
  assert.equal(q.awards.length, 7, 'HeroJiYuanSignedData 7 档');
  assert.equal(q.awards[0].state, 2, '首日今日可领（官服 20261202-c1 第 4 档为 2）');
  assert.ok(q.awards.slice(1).every((a) => a.state === 1), '其余未到');
  assert.equal(q.loginDays, 0);
});

test('20O :: 1542 真发奖 + 记账 + 同日再领拒绝', { skip }, () => {
  const p = fresh();
  const h = resolveHandler(1542);
  assert.equal(typeof h, 'function');
  const { ctx, frames } = makeCtx(p);
  h({ strValue: '1' }, ctx, 31);
  const ok = frames.filter((f) => f.id === 1542 && f.code === 0)[0];
  assert.ok(ok, '领第 1 天必须 code=0（客户端 getPanelReward 先判 0==code）');
  assert.deepEqual(ok.body.strs, ['1'], 'strs 必须是签到表 id，客户端拿它反查 item 拼面板');
  assert.deepEqual(p.hjy.signed, ['1'], '必须落 p.hjy.signed');
  assert.equal(p.items.find((i) => i.tempId === 'I0120033')?.count, 1, '第 1 档奖励 I0120033x1 必须真到账');
  assert.equal(p.items.find((i) => i.tempId === '10004')?.count, 20, '绑钻 10004x20 必须真到账');

  h({ strValue: '2' }, ctx, 32);
  const bad = frames.filter((f) => f.id === 1542 && f.code === -1)[0];
  assert.ok(bad, '同一天再领必须 code=-1');
  assert.deepEqual(bad.body.strs, [], '拒绝时 strs 必须空（否则客户端弹空奖励面板）');
});

test('20O :: 同日连点 7 档只成 1 档（无限领漏洞回归）', { skip }, () => {
  const p = fresh();
  const h = resolveHandler(1542);
  const { ctx, frames } = makeCtx(p);
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) h({ strValue: id }, ctx, 40);
  assert.equal(frames.filter((f) => f.id === 1542 && f.code === 0).length, 1);
  assert.equal((p.hjy.signed ?? []).length, 1);
});

test('20O :: 跨天漏签档 6 + 补签可领', { skip }, () => {
  const p = fresh();
  p.hjy.signAnchor = M.hjyDayKey(new Date(Date.now() - 2 * 86400e3));
  const q = M.hjySignedPayload(p);
  assert.equal(q.awards[0].state, 6);
  assert.equal(q.awards[1].state, 6);
  assert.equal(q.awards[2].state, 2);
  assert.equal(q.awards[3].state, 1);
  const h = resolveHandler(1542);
  const { ctx } = makeCtx(p);
  h({ strValue: '2', intValue: 0 }, ctx, 41);
  assert.ok(p.hjy.signed.includes('2'), '补签要记账');
  assert.equal(p.hjy.signLastDay, undefined, '补签不占今日名额');
  assert.equal(M.hjySignedPayload(p).awards[1].state, 3);
});

test('20O :: 1541 下发的 7 档 qdIndex 与客户端 getStatus(i.id) 对得上', { skip }, () => {
  const p = fresh();
  const h = resolveHandler(1541);
  const { ctx, frames } = makeCtx(p);
  h(null, ctx, 51);
  const f = frames.filter((x) => x.id === 1541).pop();
  assert.equal(f.code, 0);
  assert.deepEqual(f.body.awards.map((a) => a.qdIndex), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(typeof f.body.hdEndTime, 'string', '客户端 Number(hdEndTime)');
  assert.ok(calls.some((c) => c.key === 'springGrantAwards') === false, '纯查询不该发奖');
});