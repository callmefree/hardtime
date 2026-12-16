// test/behavior/b20q-claim-audit.test.mjs —— 第 20Q 轮：福利页 4 个 tab 的「领取/到账」全链路。
//
// 坏样本（v01 2026-12-08 05:03 UTC，56caaa5 已部署后）：
//   C2S_498 {it:1}×6 → S2C_498 {it:1}（纯回声）：面板弹了、钻石不动、可一直点 ⇒ 尊享每日领取零发货无闸门；
//   C2S_492 {it1:1,it2:-1,it3:0}×32 → S2C_20 code=-1：客户端 it2 恒 -1（档位 id 被丢弃），服务端拿 -1 当 cfgId 查不到行；
//   C2S_497 {str:GGFL10007} → code -1：advertData award=dianJin 被判 no-reward，点金回调不发 472；
//   C2S_497 {str:GGFL10017} → code -1：times=-1 被 max(0) 压成 0 直接 exhausted，签到补签回调不发 452；
//   C2S_500 {str:44} → 回声 code 0 但零发货（combat_scene 通用回声抢注），礼包免费档白点。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const skip = !HAS_DATA ? 'no server/data' : false;
const ZX = HAS_DATA ? await import('../../server/src/modules/shared/recharge/zunxiang.ts') : null;
const AD = HAS_DATA ? await import('../../server/src/modules/shared/activity/adlw.ts') : null;
const LB = HAS_DATA ? await import('../../server/src/modules/shared/shop/libao.ts') : null;
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { registerRechargeGift } = HAS_DATA ? await import('../../server/src/modules/recharge_gift/index.ts') : { registerRechargeGift: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

function grant(p, tempId, count) {
  if (tempId === '10003' || tempId === '10004') { p.gold = (p.gold ?? 0) + count; return; }
  if (tempId === '10001' || tempId === '10002') { p.money = (p.money ?? 0) + count; return; }
  const it = (p.items ?? []).find((i) => i.tempId === tempId);
  if (it) it.count += count; else (p.items ??= []).push({ tempId, count });
}
const { deps } = makeDeps({
  world: { players: [], save: () => {} },
  grantSignItems: (_ctx, p, body) => { for (const [t, n] of body?.items ?? []) grant(p, t, n); },
  addItemToBag: (_ctx, tempId, n) => grant(_ctx.player, tempId, n),
  grantFwItem: (ctx, tempId, n) => { grant(ctx.player, tempId, n); return true; },
  // 基金已购：真实实现是 index.ts 的 boughtFund（p.funds[type] 或等级≥该 type 最低档），测试里等价注入。
  boughtFund: () => true,
  consumeItems: () => true,
  pushItemStock: () => {},
  pushWalletAll: () => {},
});
if (HAS_DATA) { registerShop(deps); registerRechargeGift(deps); }

const NOW = 1796706000000; // 2026-12-08 12:xx CST，固定 now 让 daily 闸门可复现

test('20Q :: 尊享 498 未激活 → ErrorMsg -1，且不发钻', { skip }, () => {
  const p = makePlayer({ lv: 46, gold: 100 });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(498)({ it: 1 }, ctx, 1);
  assert.equal(frames.filter((f) => f.id === 498 && f.code === 0).length, 0);
  assert.equal(frames.filter((f) => f.id === 20 && f.code < 0).length, 1);
  assert.equal(p.gold, 100, '未激活不得发钻');
});

test('20Q :: 尊享 498 激活后领 30 钻，第二次同日被拒（旧实现纯回声）', { skip }, () => {
  const p = makePlayer({ lv: 46, gold: 100 });
  const a = ZX.zxActivate(p, 1, NOW);
  assert.equal(a.activated, true);
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(498);
  h({ it: 1 }, ctx, 2);
  assert.equal(p.gold, 130, 'dayGold=30 走 10003 → p.gold');
  assert.equal(frames.filter((f) => f.id === 498 && f.code === 0).length, 1);
  assert.ok(frames.some((f) => f.id === 494), '领取成功后必须补推 494（客户端不会自己重拉，按钮要变已领取）');
  h({ it: 1 }, ctx, 3);
  assert.equal(frames.filter((f) => f.id === 20 && f.code < 0).length, 1, '同日第二次必须拒绝');
  assert.equal(p.gold, 130, '第二次不得再发');
});

test('20Q :: 494 未购档不下发（官服 811 空列表同形），已购档 0/1', { skip }, () => {
  const p = makePlayer({ lv: 46, gold: 0 });
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(494);
  h({ it: 1 }, ctx, 4);
  const before = frames.filter((f) => f.id === 494).pop();
  assert.equal(before.body.list.length, 0, '未购档不下发（发 -1 仍会被 VipManager 计入特权，zx §9）');
  const today = Date.now();
  ZX.zxActivate(p, 1, today);
  h({ it: 1 }, ctx, 5);
  assert.equal(frames.filter((f) => f.id === 494).pop().body.list.find((x) => x.intValue === 1).intValue2, 0, '已激活今日可领 = 0');
  ZX.zxClaimDaily(p, 1, today);
  h({ it: 1 }, ctx, 6);
  assert.equal(frames.filter((f) => f.id === 494).pop().body.list.find((x) => x.intValue === 1).intValue2, 1, '今日已领 = 1');
});

test('20Q :: 尊享 id=4（神秘殿堂）按周闸门，其余档按日', { skip }, () => {
  const p = makePlayer({ lv: 46 });
  ZX.zxActivate(p, 4, NOW);
  const a = ZX.zxClaimDaily(p, 4, NOW);
  const b = ZX.zxClaimDaily(p, 4, NOW + 86400000); // 次日仍同一 ISO 周
  const c = ZX.zxClaimDaily(p, 4, NOW + 7 * 86400000); // 下一周
  assert.equal(a.ok, true);
  assert.equal(b.ok, false, '同周第二次必须拒绝（客户端按钮文案是「领取每周奖励」）');
  assert.equal(c.ok, true, '下一周恢复可领');
  assert.ok(a.items.some(([t, n]) => t === 'I0020006' && n === 3), 'id=4 每周发 copyLuckyCoin=3');
});

test('batch57 :: 基金 492 客户端 it2=-1 时一次领完该层全部可领档（再点无重复）', { skip }, () => {
  const p = makePlayer({ lv: 150, gold: 0 }); p.fundClaimed = [];
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(492);
  h({ it1: 1, it2: -1, it3: 0 }, ctx, 7);
  const ok1 = frames.filter((f) => f.id === 492 && f.code === 0);
  assert.equal(ok1.length, 1, '一键领取必须成功（旧实现只回一档）');
  assert.equal(ok1[0].body.strs.length, 12, 'type1 在 lv150 的 12 档应一次全领');
  assert.equal(p.fundClaimed.length, 12, '12 档全部落已领台账');
  assert.ok(ok1[0].body.strs.includes('12'), '回包 strs 含最后一档 id');
  assert.ok(frames.some((f) => f.id === 20 && f.code < 0) === false, '首次不得回 ErrorMsg');
  h({ it1: 1, it2: -1, it3: 0 }, ctx, 8);
  assert.equal(frames.filter((f) => f.id === 492 && f.code === 0).length, 1, '第二次点击无新档可领，不得再回成功');
  assert.equal(frames.filter((f) => f.id === 20 && f.code < 0).length, 1, '第二次点击必须拒绝');
  assert.equal(p.fundClaimed.length, 12, '重复点击不得再写台账');
});

test('20Q :: 491 count 是进度值（官服 type1 lv=18 → count=18），不是可领档数', { skip }, () => {
  const p = makePlayer({ lv: 18 });
  const { ctx, frames } = makeCtx(p);
  resolveHandler(491)({ it: 1 }, ctx, 11);
  const f = frames.filter((x) => x.id === 491).pop();
  assert.equal(f.body.count, 18, '旧实现回可领档数（<18），客户端进度条恒错');
  assert.equal(f.body.list.length, 12);
  assert.equal(f.body.status, 1, '本仓库 boughtFund 离线替代：等级达标即视为已购');
});

test('20Q :: 497 GGFL10017 times=-1 不限次（签到补签回调需要 code 0）', { skip }, () => {
  const p = makePlayer({ lv: 150 });
  const r1 = AD.adClaim(p, 'GGFL10017', NOW);
  const r2 = AD.adClaim(p, 'GGFL10017', NOW);
  assert.equal(r1.ok, true, '旧实现 times=max(0,-1)=0 → exhausted');
  assert.equal(r1.items.length, 0, 'qianDao 由 452 发奖，这里不重复发');
  assert.equal(r2.ok, true, '不限次第二次仍可');
  assert.equal(AD.adRowOf('GGFL10017').times, -1);
});

test('20Q :: 497 dianJin 记一次使用并放行（旧实现 no-reward 回 -1）', { skip }, () => {
  const p = makePlayer({ lv: 150 });
  const r = AD.adClaim(p, 'GGFL10007', NOW);
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 0);
  assert.equal(p.adWelfare, undefined, '非 addItem 档只放行，不写 p.adWelfare（避免与点金/火战自管次数双计）');
});

test('20Q :: 497 addItem 档真发奖且按 times 封顶', { skip }, () => {
  const p = makePlayer({ lv: 150 });
  const r1 = AD.adClaim(p, 'GGFL10001', NOW);
  const r2 = AD.adClaim(p, 'GGFL10001', NOW);
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.items, [['10004', 20]]);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'exhausted');
});

test('20Q :: 500 免费礼包 44 真发 10002x200 + 10004x5，第二次被 limit 拒（旧实现回声零发货）', { skip }, () => {
  const p = makePlayer({ lv: 46, money: 0, gold: 0 });
  const { ctx, frames } = makeCtx(p);
  const h = resolveHandler(500);
  h({ str: '44' }, ctx, 9);
  assert.equal(frames.filter((f) => f.id === 500 && f.code === 0).length, 1);
  assert.equal(p.money, 200);
  assert.equal(p.gold, 5);
  assert.equal(p.giftBought['44'], 1);
  h({ str: '44' }, ctx, 10);
  assert.equal(frames.filter((f) => f.id === 500 && f.code < 0).length, 1);
  assert.equal(p.money, 200);
});

test('20Q :: 493 礼包列表带已购次数（findBuyCount 读 list[].intValue）', { skip }, () => {
  const p = makePlayer({ lv: 46 }); p.giftBought = { '44': 1 };
  p.giftBoughtDayKey = '2026-12-08'; p.giftBoughtWeekKey = '2026-12-07';
  const body = LB.giftListPayload(p, 1, NOW);
  assert.ok(body.list.length > 0);
  assert.equal(body.list.find((r) => r.strValue === '44').intValue, 1);
  assert.ok(Number(body.str) > 1000 * 60 * 60, '倒计时按毫秒下发（client-hot/TimerComp.ts startTimer 口径）');
});
