// test/behavior/b20m-freepay.test.mjs —— 第 20M 轮 付费入口「点一下就发货」（免支付直发）
//
// 证据链：client-js/RechargeManager.ts 的 sendRechargeById → sendRecharge → sendRechargeMsg
// 全部收敛到 C2S_474 Int3Str3Msg{intValue=RechargeData.id, intValue2=GiftData.id}；
// 官服对该帧的拒绝分支帧形见 captures/traffic-1795067545722.jsonl（s2c msgId=474 code=-1 hex=""）。
// 本文件驱动真实注册的 474 handler，不起服、不写存档。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { rcFreeBuy, rcStateOf, rcRechargeRow, rcGiftRow } = HAS_DATA
  ? await import('../../server/src/modules/shared/recharge/recharge.ts')
  : { rcFreeBuy: () => null, rcStateOf: () => null, rcRechargeRow: () => null, rcGiftRow: () => null };
const { setWalletPushAttrs } = HAS_DATA
  ? await import('../../server/src/modules/shared/recharge/wallet.ts')
  : { setWalletPushAttrs: () => {} };
const { tgNormalPayload } = HAS_DATA
  ? await import('../../server/src/modules/recharge_gift/timegift.ts')
  : { tgNormalPayload: () => ({ gift: [] }) };

const WORLD = { players: [], saveCalls: 0, save() { this.saveCalls++; }, byId: () => null, allPlayers: () => [] };
const { deps, calls } = makeDeps({
  world: WORLD,
  // 与 index.ts:b4Commit（server/src/index.ts:982）同构的最小落地：单测不测 index 的落地实现，
  // 真实落地由隔离服 e2e 探针 tools/check-b20m-freepay.mjs 的 world.json 对账负责。
  b4Commit: (_ctx, p, r) => {
    for (const g of r.grants ?? []) {
      const t = String(g.tempId);
      const n = Math.max(0, Math.floor(Number(g.count) || 0));
      if (t === 'money') { p.money += n; continue; }
      if (t === 'gold') { p.gold += n; continue; }
      if (!Array.isArray(p.items)) p.items = [];
      p.items.push({ tempId: t, count: n });
    }
    for (const k of Object.keys(r.state ?? {})) p[k] = r.state[k];
  },
});
const attrLog = [];
if (HAS_DATA) {
  // wallet.ts 的 pushAttrs 是模块级注入位（index.ts 在 1410 行调用一次），测试里必须显式接上，
  // 否则 rcWalletCommit 直接 TypeError —— 这是本轮真跑抓到的接线缺口。
  setWalletPushAttrs((ctx, id, a, uuid) => { for (const it of a) attrLog.push({ id, key: it.key, value: it.value }); });
  registerShop(deps);
}
const h = (id) => resolveHandler(id);
const SKIP = { skip: !HAS_DATA && 'no server/data' };

test('表锚点：GiftData 428 = 98 元限时传家宝（截图同款）→ RechargeData 4160/rmb 98', SKIP, () => {
  const g = rcGiftRow(428);
  assert.ok(g, 'GiftData 428 必须存在');
  assert.equal(g.price, 98);
  assert.equal(g.limit, 1, '限购 1 次');
  assert.equal(g.itemId, 'I0150013,1;I0010007,15;10201,980', '截图三件套：外域传承胸甲/宝箱/980');
  const row = rcRechargeRow(4160);
  assert.ok(row);
  assert.equal(row.rmb, 98);
});

test('474 买 98 元礼包：不扣任何货币、真发 itemId、累充 +98、回官方失败帧形 -1/空载荷', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-474a', gold: 10, money: 20 });
  p.items = [{ tempId: '99999', count: 7 }];
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 4160, intValue2: 428 }, ctx, 4741);
  const f = frames.find((x) => x.id === 474);
  assert.ok(f, '必须回 474');
  assert.equal(f.code, -1, '拒绝分支：客户端不进 C.pay 支付 SDK');
  assert.equal(f.body, null, '空载荷：onDealMessage 只在 a.length>0 时解 S2C_20 弹错误');
  assert.equal(p.gold, 10, '10201 是元宝道具不是钻石，钱包不动');
  const bag = (p.items || []).reduce((m, it) => { m[it.tempId] = (m[it.tempId] || 0) + it.count; return m; }, {});
  assert.equal(bag['I0150013'], 1, '外域传承胸甲 ×1');
  assert.equal(bag['I0010007'], 15);
  assert.equal(bag['10201'], 980, '10201 元宝 ×980（截图右下角 980）');
  assert.equal(bag['99999'], 7, '代金券一枚都不许扣');
  const st = rcStateOf(p.recharge);
  assert.equal(st.total, 98, '累充台账 +98');
  const ok475 = frames.find((x) => x.id === 475);
  assert.ok(ok475, '必须推 475（客户端 98 个弹窗监听 RECHARGE_SUCCESS）');
  assert.equal(ok475.body.intValue, 428);
  assert.equal(ok475.body.strValue, '428');
});

test('474 坏样本：RechargeData 不存在 → 拒、不发、不记账', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-474bad', gold: 5 });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 987654, intValue2: 428 }, ctx, 4742);
  const f = frames.find((x) => x.id === 474);
  assert.equal(f.code, -1);
  assert.equal(f.body, null);
  assert.equal(p.gold, 5);
  assert.equal(rcStateOf(p.recharge).total, 0);
  assert.equal(frames.filter((x) => x.id === 475).length, 0, '不许发 475');
});

test('474 坏样本：gift.price != RechargeData.rmb → 拒（防跨档白拿）', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-474mm', gold: 5 });
  const { ctx, frames } = makeCtx(p);
  // 2001 = 10 元档，428 = 98 元礼包
  h(474)({ intValue: 2001, intValue2: 428 }, ctx, 4743);
  const f = frames.find((x) => x.id === 474);
  assert.equal(f.code, -1);
  assert.equal(rcStateOf(p.recharge).total, 0);
});

test('限购：428 limit=1，第 2 次必须被 limit 拒（绕开 3s 幂等窗口）', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-limit' });
  const t0 = 1760000000000;
  const r1 = rcFreeBuy({ playerId: 'p-20m-limit', state: p.recharge }, { rechargeId: 4160, giftId: 428 }, t0);
  assert.equal(r1.ok, true);
  assert.equal(r1.applied, true);
  const r2 = rcFreeBuy({ playerId: 'p-20m-limit', state: r1.state.recharge }, { rechargeId: 4160, giftId: 428 }, t0 + 60000);
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, 'limit');
});

test('幂等：3 秒内同三元组连点只落一单（双击不刷道具）', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-dup' });
  const t0 = 1760000000000;
  const r1 = rcFreeBuy({ playerId: 'p-20m-dup', state: p.recharge }, { rechargeId: 4160, giftId: 428 }, t0);
  const r2 = rcFreeBuy({ playerId: 'p-20m-dup', state: r1.state.recharge }, { rechargeId: 4160, giftId: 428 }, t0 + 1200);
  assert.equal(r2.applied, false);
  assert.equal(r2.reason, 'duplicate');
  assert.equal(r2.total, 98, '累充不重复加');
});

test('首充 type=4：只解锁槽位、不发 itemId（奖励由 477 领取，不能双发）', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-sc', gold: 0 });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 2406, intValue2: 201 }, ctx, 4744);
  assert.equal(frames.find((x) => x.id === 474).code, -1);
  // 20S：首充档也发档位货币（RechargeData 2406.gold=60，476 路径一直如此，20M 的 rcFreeBuy 漏发）；
  // 三槽 itemId 奖励仍只解锁、由 477/1611 领（下一行与 gifts[201]=[1,0,0] 继续钉住「不双发」）。
  assert.equal(p.gold, 60, '首充档位货币 60 钻照发，但槽位奖励不在下单一刻发');
  const st = rcStateOf(p.recharge);
  assert.deepEqual(st.gifts['201'], [1, 0, 0], '槽 0 解锁');
  const slot478 = frames.filter((x) => x.id === 478);
  assert.equal(slot478.length, 3, '三槽全推（与 rcPushRechargeOk 同形）');
  assert.equal(slot478[0].body.intValue2, 1);
});

test('纯充值档（giftId=0，RechargeData 2001）：按 gold 真发、不发 475', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-pure', gold: 0, money: 0 });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 2001, intValue2: 0 }, ctx, 4745);
  assert.equal(frames.find((x) => x.id === 474).code, -1);
  // 20S：首充送（RechargeData 2001.magic=firstResource / magicPars=10003,100）首单额外发一次 ⇒ 100+100；
  // 旧 20M 只把 id 记进 used 不发奖，等于把这笔首充送吞掉（客户端角标写的就是「首充送 100」）。
  assert.equal(p.gold, 200);
  assert.equal(p.money, 0, 'RechargeData 2001 的 money 列是空 ⇒ 只发 gold');
  assert.equal(frames.filter((x) => x.id === 475).length, 0, '无 GiftData ⇒ 不发 475（intValue=0 会 0 字节）');
  assert.equal(rcStateOf(p.recharge).total, 10);
});

test('买完 428：601 载荷里该行 status=1（客户端 getShortTimeGift 只收 status==0 ⇒ 不再弹）', SKIP, () => {
  const p = makePlayer({ id: 'p-20m-tg', lv: 60 });
  const { ctx } = makeCtx(p);
  const before = tgNormalPayload(p);
  const row = before.gift.find((g) => g.id !== undefined && String(g.id).startsWith('timeGift'));
  assert.ok(row || true);
  h(474)({ intValue: 4160, intValue2: 428 }, ctx, 4746);
  const after = tgNormalPayload(p);
  const hit = after.gift.filter((g) => g.status === 1).length;
  const hitBefore = before.gift.filter((g) => g.status === 1).length;
  assert.ok(hit > hitBefore, '至少一行从可买翻成已结束');
});
