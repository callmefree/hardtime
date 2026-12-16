// test/behavior/batch57-oneclick-claim.test.mjs —— batch57：一键领取类对齐官服
// 战令/职业基金/基金点一下一次收完该层全部可领档；一键广告一次 497 结算全部 watchAll addItem 位。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const AD = HAS_DATA ? await import('../../server/src/modules/shared/activity/adlw.ts') : null;
const CF = HAS_DATA ? await import('../../server/src/modules/shared/recharge/careerfund.ts') : null;
const HY = HAS_DATA ? await import('../../server/src/modules/activity/halfyear.ts') : null;
const LB = HAS_DATA ? await import('../../server/src/modules/activity/labourday.ts') : null;
const MT = HAS_DATA ? await import('../../server/src/modules/shared/activity/mt.ts') : null;
const WYHD = HAS_DATA ? await import('../../server/src/modules/shared/activity/wyhd.ts') : null;
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { registerRechargeGift } = HAS_DATA ? await import('../../server/src/modules/recharge_gift/index.ts') : { registerRechargeGift: () => {} };
const { registerTask } = HAS_DATA ? await import('../../server/src/modules/task/index.ts') : { registerTask: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

const granted = [];
const { deps } = makeDeps({
  world: { players: [], save: () => {}, allPlayers: () => [] },
  granted,
  boughtFund: () => true,
  grantSignItems: (ctx, p, body) => { for (const [t, n] of body?.items ?? []) granted.push([t, n]); },
  grantFwItem: (ctx, t, n) => { granted.push([t, n]); return true; },
  addItemToBag: (ctx, t, n) => { granted.push([t, n]); return true; },
  pushRedPoint: (ctx) => ctx.push(531, { list: [] }, 0, 0),
  pushItemStock: () => {},
  pushWalletAll: () => {},
  pushAttrs: () => {},
  pushGoldAll: () => {},
  pushMoneyAll: () => {},
  consumeItems: () => true,
});
if (HAS_DATA) { registerShop(deps); registerRechargeGift(deps); registerTask(deps); }

test('batch57 :: 492 基金一键领取全部达标档，再点被拒无重复', { skip }, () => {
  granted.length = 0;
  const p = makePlayer({ lv: 150, gold: 0 }); p.fundClaimed = [];
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(492);
  h({ it1: 1, it2: -1, it3: 0 }, ctx, 1);
  const ok = frames.filter((f) => f.id === 492 && f.code === 0);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].body.strs.length, 12);
  assert.equal(p.fundClaimed.length, 12);
  assert.ok(granted.length > 0, '必须真发奖');
  assert.ok(frames.some((f) => f.id === 531), '领完必须推红点 531');
  h({ it1: 1, it2: -1, it3: 0 }, ctx, 2);
  assert.equal(frames.filter((f) => f.id === 492 && f.code === 0).length, 1, '第二次不得成功');
  assert.equal(frames.filter((f) => f.id === 20 && f.code < 0).length, 1);
  assert.equal(p.fundClaimed.length, 12, '台账不得重复');
});

test('batch57 :: 932 职业战令一次领取全部可领档 + S2C_32 合并奖励 + 再点无重复', { skip }, () => {
  granted.length = 0;
  const p = makePlayer({ lv: 51 }); p.fundClaimed = [];
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(932);
  h({ it1: 8, it2: -1, it3: 0 }, ctx, 1);
  const ok = frames.filter((f) => f.id === 932 && f.code === 0);
  assert.equal(ok.length, 1);
  assert.ok(ok[0].body.strs.length >= 1);
  assert.equal(ok[0].body.strs.length, p.fundClaimed.length);
  assert.ok(frames.some((f) => f.id === 32), '成绩消费面板需收到合并 ItemsResp');
  assert.ok(frames.some((f) => f.id === 531));
  assert.ok(granted.length > 0);
  h({ it1: 8, it2: -1, it3: 0 }, ctx, 2);
  assert.equal(frames.filter((f) => f.id === 932 && f.code === 0).length, 1);
  assert.equal(frames.filter((f) => f.id === 20 && f.code < 0).length, 1);
  assert.equal(p.fundClaimed.length, ok[0].body.strs.length);
});

test('batch57 :: 1314/919/1684/1577 战令一次领取全部达标档', { skip }, () => {
  const hp = { id: 'p-hy', lv: 1 };
  HY.hyStateOf(hp).passCount = 100000; HY.hyStateOf(hp).passBought = true;
  const hyFree = HY.hyPassClaim(hp, 0);
  assert.equal(hyFree.ok, true); assert.ok(hyFree.ids.length > 1, '双档以上可领必须一次全领');
  assert.equal(HY.hyPassClaim(hp, 0).ok, false, '再点无剩余可领');
  const hyPaid = HY.hyPassClaim(hp, 1);
  assert.equal(hyPaid.ok, true); assert.ok(hyPaid.ids.length > 1);
  assert.equal(HY.hyPassClaim(hp, 1).ok, false);

  const lp = { id: 'p-lb', lv: 1 };
  LB.labourHydAdd(lp, 100000);
  const lb = LB.labourPassClaim(lp, 0);
  assert.equal(lb.ok, true); assert.ok(lb.strs.length > 1);
  assert.equal(LB.labourPassClaim(lp, 0).ok, false);

  const mp = { id: 'p-mt', lv: 1 };
  MT.mtHydAdd(mp, 100000);
  const mt = MT.mtPassClaim(mp, 0);
  assert.equal(mt.ok, true); assert.ok(mt.strs.length > 1);
  assert.equal(MT.mtPassClaim(mp, 0).ok, false);

  const wp = { id: 'p-wy', lv: 10000 };
  const st = WYHD.wyhdStateOf(wp);
  const wy = WYHD.passClaimPayload(wp, 0);
  assert.ok(wy.strs.length > 1, '1577 本来即一次全领');
  assert.equal(st.pass.length, wy.strs.length);
  assert.equal(WYHD.passClaimPayload(wp, 0).strs.length, 0, '再点无新档');
});

test('batch57 :: 497 一键广告一次结算全部 watchAll addItem 位并防重复', { skip }, () => {
  granted.length = 0;
  const p = makePlayer({ lv: 30 });
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(497);
  const eligible = AD.adRowsForLevel(30).filter((r) => r.award === 'addItem' && r.isWatchAll);
  assert.ok(eligible.length >= 2);
  h({ str: 'GGFL10001' }, ctx, 1);
  assert.equal(frames.filter((f) => f.id === 497 && f.code === 0).length, 1);
  assert.equal(Object.keys(p.adWelfare.used).length, eligible.length, '首次一次消耗全部可领位');
  for (const r of eligible) assert.equal(p.adWelfare.used[r.id], 1);
  assert.equal(granted.length, eligible.reduce((n, r) => n + r.items.length, 0));
  h({ str: 'GGFL10004' }, ctx, 2);
  h({ str: 'GGFL10005' }, ctx, 3);
  assert.equal(p.adWelfare.used['GGFL10001'], 1, 'times=1 的位只发一次');
  for (const r of eligible.filter((x) => x.id !== 'GGFL10001')) assert.equal(p.adWelfare.used[r.id], 3);
  const before = granted.length;
  h({ str: 'GGFL10006' }, ctx, 4);
  assert.equal(frames.filter((f) => f.id === 497 && f.code === -1).length, 1, '全部耗尽后必须拒绝');
  assert.equal(granted.length, before, '拒绝时不得再发奖');
  // 非 addItem 位仍只做放行闸门，不触发一键广告批量发奖
  const p2 = makePlayer({ lv: 30 });
  const c2 = makeCtx(p2);
  resolveHandler(497)({ str: 'GGFL10007' }, c2.ctx, 5);
  assert.equal(c2.frames.filter((f) => f.id === 497 && f.code === 0).length, 1);
  assert.equal(p2.adWelfare, undefined);
});
