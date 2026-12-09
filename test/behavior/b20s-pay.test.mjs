// test/behavior/b20s-pay.test.mjs —— 第 20S 轮 付费入口与充值页全扫（476 源晶抵扣 / 474 钻石页 / 首充送 / 获得面板）
//
// 证据链：
//   · 客户端 YuanjingRechargePopDlg.ts:57-62 onRecharge → C2S_476 {intValue=rechargeId, intValue2=giftId,
//     intValue3=1, strValue=rechargeInfo.id(限时礼包 tg id)}；onCancel → sendRechargeMsg → C2S_474。
//   · v01 日志（56caaa5 之后）04:55:44 UTC `C2S_476 {4100,400,1,"timeGift1003"}` → 旧 rcApply 只放行
//     type 4/38，回 code=-1 空载荷 ⇒ 玩家点「确认」零反应。
//   · 客户端 RechargeDlg.ts:41/43 tab0=ZuanRechargeDlg（goodsType=1，onBtnClick 只传 rechargeId ⇒ giftId=0）、
//     tab1=YuanjingRechargeView（goodsType=17，onBtnClick 传 rechargeId+goodId）。
//   · 获得面板 S2C_32：client-hot/NetClient.ts netFun[S2C_32]=function(n,t){t&&q.showRewardPanel(t.items)}。
//
// 本文件驱动真实注册的 474/476/477 handler，不起服、不写存档（端到端由 tools/check-b20s-pay.mjs 负责）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { rcSettle, rcStateOf, rcRechargeRow, rcGiftRow, rcSlotsOf, rcGainItems } = HAS_DATA
  ? await import('../../server/src/modules/shared/recharge/recharge.ts')
  : { rcSettle: () => null, rcStateOf: () => null, rcRechargeRow: () => null, rcGiftRow: () => null, rcSlotsOf: () => null, rcGainItems: () => [] };
const { setWalletPushAttrs } = HAS_DATA ? await import('../../server/src/modules/shared/recharge/wallet.ts') : { setWalletPushAttrs: () => {} };

const WORLD = { players: [], saveCalls: 0, save() { this.saveCalls++; }, byId: () => null, allPlayers: () => [] };
const { deps } = makeDeps({
  world: WORLD,
  b4Commit: (_ctx, p, r) => {
    for (const s of r.spend ?? []) if (s.tempId === '11003' || s.tempId === '99999') {
      let left = s.count;
      p.items = (p.items || []).filter((it) => { if (left <= 0 || it.tempId !== s.tempId) return true; const take = Math.min(it.count, left); it.count -= take; left -= take; return it.count > 0; });
    } else if (s.tempId === 'money') p.money = Math.max(0, p.money - s.count);
    else if (s.tempId === 'gold') p.gold = Math.max(0, p.gold - s.count);
    for (const g of r.grants ?? []) { const t = String(g.tempId); const n = Math.max(0, Math.floor(Number(g.count) || 0)); if (t === 'money') { p.money += n; continue; } if (t === 'gold') { p.gold += n; continue; } p.items = p.items || []; const hit = p.items.find((it) => it.tempId === t); if (hit) hit.count += n; else p.items.push({ tempId: t, count: n }); }
    for (const k of Object.keys(r.state ?? {})) p[k] = r.state[k];
  },
});
if (HAS_DATA) setWalletPushAttrs(() => {});
if (HAS_DATA) registerShop(deps);
const h = (id) => resolveHandler(id);
const SKIP = { skip: !HAS_DATA && 'no server/data' };
const countOf = (p, id) => (p.items ?? []).filter((it) => String(it.tempId) === String(id)).reduce((n, it) => n + Number(it.count ?? 0), 0);
const f32 = (frames) => frames.filter((x) => x.id === 32).map((x) => (x.body && x.body.items) || []);

test('表锚点：GiftData 400 = 传说符文限时礼包（截图 128 元）→ RechargeData 4100/rmb 128/canUseYuanJing=1', SKIP, () => {
  const g = rcGiftRow(400);
  assert.ok(g);
  assert.equal(g.type, 7);
  assert.equal(g.price, 128);
  assert.equal(g.itemId, 'I0090054,1;I0010007,5;10003,1280');
  const row = rcRechargeRow(4100);
  assert.equal(row.rmb, 128);
  assert.equal(row.canUseYuanJing, true, '源晶抵扣框只对 canUseYuanJing=1 的档出现');
});

test('476 源晶抵扣（4100/400）：扣 11003x128、发礼包三件套、累充 +128、回 IdMsg{str=orderId}', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-476', items: [{ tempId: '11003', count: 500 }] });
  const { ctx, frames } = makeCtx(p);
  h(476)({ intValue: 4100, intValue2: 400, intValue3: 1, strValue: 'timeGift1003' }, ctx, 7601);
  const ack = frames.find((x) => x.id === 476);
  assert.equal(ack.code, 0, '20M 旧实现回 -1（bad-gift-type），20S 起必须 code=0');
  assert.ok(ack.body && String(ack.body.str).startsWith('RC-'), 'IdMsg.str = orderId');
  assert.equal(countOf(p, '11003'), 372, '扣 128 源晶');
  assert.equal(countOf(p, 'I0090054'), 1);
  assert.equal(countOf(p, 'I0010007'), 5);
  assert.equal(p.gold, 1280);
  assert.equal(rcStateOf(p.recharge).total, 128);
  const st = rcStateOf(p.recharge);
  assert.equal(st.orders[ack.body.str].via, 'yuanjing');
  assert.deepEqual(st.orders[ack.body.str].cost, { tempId: '11003', count: 128 });
  const items = f32(frames).flat();
  assert.ok(items.some((it) => it.tempId === 'I0090054' && it.count === 1), 'S2C_32 获得面板含礼包道具');
});

test('476 源晶抵扣（首充 2406/201）：仍只解锁槽位，三槽各推 478，不发 itemId', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-476sc', items: [{ tempId: '11003', count: 100 }] });
  const { ctx, frames } = makeCtx(p);
  h(476)({ intValue: 2406, intValue2: 201, intValue3: 1 }, ctx, 7602);
  assert.equal(frames.find((x) => x.id === 476).code, 0);
  assert.equal(countOf(p, '11003'), 94, '扣 6 源晶');
  assert.equal(p.gold, 60, '首充档位货币 60 钻（与 474 同口径）');
  assert.deepEqual(rcSlotsOf(rcStateOf(p.recharge), 201, false), [1, 0, 0]);
  assert.equal(frames.filter((x) => x.id === 478).length, 3);
  assert.equal(frames.filter((x) => x.id === 475).length, 1);
  assert.equal(frames.find((x) => x.id === 475).body.intValue, 201);
});

test('474 钻石页（2001/giftId=0）：真发 100 钻 + 首充送 100，不发 475，发 S2C_32 获得面板', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-474d', gold: 0, money: 0 });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 2001, intValue2: 0 }, ctx, 7603);
  assert.equal(frames.find((x) => x.id === 474).code, -1);
  assert.equal(p.gold, 200, '100 档位钻 + 100 首充送');
  assert.equal(p.money, 0);
  assert.equal(frames.filter((x) => x.id === 475).length, 0, 'giftId=0 不发 475（0 字节/intValue=0 会让客户端 TypeError）');
  const items = f32(frames).flat();
  assert.deepEqual(items, [{ tempId: '10003', count: 200 }], 'S2C_32 把本次获得的钻石也算进面板');
  assert.equal(rcStateOf(p.recharge).total, 10);
  assert.deepEqual(rcStateOf(p.recharge).used, { '2001': 1 }, '首充送用掉后记 used（S2C_479 隐藏角标）');
  assert.ok(frames.some((x) => x.id === 479), 'S2C_479 推已用档 id');
});

test('首充送每档只发一次：同档第二单（换赠品/过窗口）只发档位货币', SKIP, () => {
  const t0 = 1760000000000;
  const r1 = rcSettle({ playerId: 'p-20s-first', state: undefined }, { rechargeId: 2004, giftId: 0, via: 'free' }, t0);
  assert.equal(r1.applied, true);
  assert.equal(r1.wallet.gold, 2560, '1280 档位 + 1280 首充送');
  const r2 = rcSettle({ playerId: 'p-20s-first', state: r1.nextState }, { rechargeId: 2004, giftId: 0, via: 'free' }, t0 + 60000);
  assert.equal(r2.applied, true, '不同单（过了幂等窗口）可以再买');
  assert.equal(r2.wallet.gold, 1280, '第二单不再送首充送');
  assert.equal(r2.flags.firstBonus, false);
});

test('magicPars 不是奖励串的档（magic=fundBuy，2106/22）不被当成首充送发钻', SKIP, () => {
  const r = rcSettle({ playerId: 'p-20s-fund', state: undefined }, { rechargeId: 2106, giftId: 0, via: 'free' }, 1760000000000);
  assert.equal(r.ok, true);
  assert.equal(r.wallet.gold, 680, '只发档位 gold=680，magicPars=1 是基金参数');
  assert.equal(r.flags.firstBonus, false);
});

test('474 源晶页（2001001/201201）：发 12 源晶 + 120 首充送钻，S2C_32 两项都在', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-474y' });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 2001001, intValue2: 201201 }, ctx, 7604);
  assert.equal(countOf(p, '11003'), 12);
  assert.equal(p.gold, 120);
  const items = f32(frames).flat();
  assert.ok(items.some((it) => it.tempId === '11003' && it.count === 12));
  assert.ok(items.some((it) => it.tempId === '10003' && it.count === 120));
  assert.equal(frames.find((x) => x.id === 475).body.intValue, 201201);
});

test('477 领首充第 0 槽：补推被解锁的第 1 槽（478 slot=1 status=1），不再等重登', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-477', items: [{ tempId: '99999', count: 6 }] });
  const { ctx, frames } = makeCtx(p);
  h(476)({ intValue: 2406, intValue2: 201, intValue3: 0 }, ctx, 7605);
  frames.length = 0;
  h(477)({ intValue: 0, strValue: 201 }, ctx, 7606);
  assert.equal(frames.find((x) => x.id === 477).code, 0);
  const slots = frames.filter((x) => x.id === 478).map((x) => [x.body.intValue, x.body.intValue2]);
  assert.deepEqual(slots, [[0, 2], [1, 1]], '本槽 2 + 下一槽 1 同帧下发');
});

test('474 坏样本：476 的源晶抵扣不能跨档（4100/428 价格不符）→ 拒且不发 S2C_32', SKIP, () => {
  const p = makePlayer({ id: 'p-20s-bad', items: [{ tempId: '11003', count: 500 }] });
  const { ctx, frames } = makeCtx(p);
  h(476)({ intValue: 4100, intValue2: 428, intValue3: 1 }, ctx, 7607);
  assert.equal(frames.find((x) => x.id === 476).code, -1);
  assert.equal(countOf(p, '11003'), 500, '不扣源晶');
  assert.equal(frames.filter((x) => x.id === 32).length, 0);
});

test('rcGainItems：只收正数，货币排在道具之后（S2C_32 帧形稳定）', SKIP, () => {
  assert.deepEqual(rcGainItems([{ tempId: 'I0090054', count: 1 }, { tempId: 'X', count: 0 }], { money: 0, gold: 1280 }), [{ tempId: 'I0090054', count: 1 }, { tempId: '10003', count: 1280 }]);
  assert.deepEqual(rcGainItems([], { money: 0, gold: 0 }), []);
});
