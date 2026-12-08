// test/behavior/b20o-qiri-signin.test.mjs —— 第 20O 轮：七日签到（1941/1942）「一次领完全部 7 天」。
//
// 回归对象（官服抓包 captures/official/20261123-1902 的 S2C_1941：loginDays=3，awards 3/2/2/1/1/1/1）：
//   真门槛是**真实累计登录天数**：day <= loginDays 的档可以同时是 2（补领），已领是 3，未到是 1。
//
// 旧代码上本用例必红：qiriqiandao.ts 的 qdClaim 只用 id/day 文本匹配配置行，
// `row[1]`(day) 从不参与判定，且把 loginDays 用 `1 + claimed.length` 自抬 ⇒ 连点 7 次把 7 档全领完；
// 1942 handler 还没有 grantSignItems（奖励只在客户端弹面板，服务端零发货）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const Q = HAS_DATA ? await import('../../server/src/modules/activity/qiriqiandao.ts') : null;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

function grant(p, tempId, count) {
  const it = (p.items ?? []).find((i) => i.tempId === tempId);
  if (it) it.count += count; else (p.items ??= []).push({ tempId, count });
}
const { deps } = makeDeps({
  world: { players: [], save: () => {} },
  grantSignItems: (_ctx, p, body) => { for (const [t, n] of body?.items ?? []) grant(p, t, n); },
  springGrantAwards: (ctx, list) => { for (const g of list ?? []) grant(ctx.player, g.tempId, g.count); return []; },
  consumeItems: () => true,
  pushItemStock: () => {},
});
if (HAS_DATA) registerActivity(deps);

const fresh = (loginDays = 1) => { const p = makePlayer({ lv: 30 }); p.items = []; p.loginDays = loginDays; p.qiriqiandao = undefined; Q.qdState(p); return p; };

test('20O :: 1941 面板按真实登录天数给 2/3/1（旧实现自抬 loginDays）', { skip }, () => {
  const p = fresh(3);
  const q = Q.qdInfoPayload(p, 1000000);
  assert.equal(q.loginDays, 3);
  assert.deepEqual(q.awards.map((a) => a.state), [2, 2, 2, 1, 1, 1, 1]);
  Q.qdClaim(p, '1');
  assert.deepEqual(Q.qdInfoPayload(p, 1000000).awards.map((a) => a.state), [3, 2, 2, 1, 1, 1, 1]);
});

test('20O :: 1942 同日连点 7 档只成 1 次（无限领漏洞回归）', { skip }, () => {
  const h = resolveHandler(1942);
  assert.equal(typeof h, 'function');
  const p = fresh(1);
  const { ctx, frames } = makeCtx(p);
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) h({ str: id }, ctx, 7);
  assert.equal(frames.filter((f) => f.id === 1942 && f.code === 0).length, 1, '只有第 1 天可领');
  assert.equal(frames.filter((f) => f.id === 1942 && f.code === -1).length, 6);
  assert.deepEqual(p.qiriqiandao.claimed, ['1']);
});

test('20O :: 1942 真发奖（旧实现零发货）', { skip }, () => {
  const h = resolveHandler(1942);
  const p = fresh(1);
  const { ctx, frames } = makeCtx(p);
  h({ str: '1' }, ctx, 8);
  const f = frames.filter((x) => x.id === 1942).pop();
  assert.equal(f.code, 0);
  assert.deepEqual(f.body.strs, ['1']);
  assert.equal(p.items.find((i) => i.tempId === 'I0080098')?.count, 1, 'SevenDaySignedData.id=1 → I0080098x1');
});

test('20O :: 登录 7 天后可一次补领多档（官服 1941 同形，不算越权）', { skip }, () => {
  const h = resolveHandler(1942);
  const p = fresh(7);
  const { ctx, frames } = makeCtx(p);
  for (const id of ['1', '2', '3', '4', '5', '6', '7']) h({ str: id }, ctx, 9);
  assert.equal(frames.filter((f) => f.id === 1942 && f.code === 0).length, 7);
  assert.equal(Q.qdInfoPayload(p).awards.filter((a) => a.state === 3).length, 7);
});