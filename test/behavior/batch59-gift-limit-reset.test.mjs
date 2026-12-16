// test/behavior/batch59-gift-limit-reset.test.mjs —— batch59：礼包限购/抵扣余额刷新/重置倒计时口径
// 证据：client-hot/LiBaoView.ts 读 493 list[].intValue 显示 limit-p，TimerComp.startTimer 按 ms 倒计时；
//      client-hot/YuanjingRechargePopDlg.ts 确认发 C2S_476 intValue3=1；client-hot/WYHDGiftDlg.ts 1573 str 直接喂 timer。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = { skip: !HAS_DATA && 'no server/data' };
const LB = HAS_DATA ? await import('../../server/src/modules/shared/shop/libao.ts') : null;
const WY = HAS_DATA ? await import('../../server/src/modules/shared/activity/wyhd.ts') : null;
const RC = HAS_DATA ? await import('../../server/src/modules/shared/recharge/recharge.ts') : null;
const { setWalletPushAttrs } = HAS_DATA ? await import('../../server/src/modules/shared/recharge/wallet.ts') : { setWalletPushAttrs: () => {} };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

const WORLD = { players: [], saveCalls: 0, save() { this.saveCalls++; } };
const { deps } = makeDeps({
  world: WORLD,
  b4Commit: (_ctx, p, r) => {
    for (const s of r.spend ?? []) {
      if (s.tempId === 'money') { p.money = Math.max(0, (p.money ?? 0) - s.count); continue; }
      if (s.tempId === 'gold') { p.gold = Math.max(0, (p.gold ?? 0) - s.count); continue; }
      let left = s.count;
      p.items = (p.items || []).filter((it) => { if (left <= 0 || it.tempId !== s.tempId) return true; const take = Math.min(it.count, left); it.count -= take; left -= take; return it.count > 0; });
    }
    for (const g of r.grants ?? []) {
      const t = String(g.tempId); const n = Math.max(0, Math.floor(Number(g.count) || 0));
      if (t === 'money') { p.money = (p.money ?? 0) + n; continue; }
      if (t === 'gold') { p.gold = (p.gold ?? 0) + n; continue; }
      p.items = p.items || [];
      const hit = p.items.find((it) => it.tempId === t);
      if (hit) hit.count += n; else p.items.push({ tempId: t, count: n });
    }
    for (const k of Object.keys(r.state ?? {})) p[k] = r.state[k];
  },
  pushItemStock: (ctx, p, tempId) => {
    const uptList = (p.items || []).filter((it) => it.tempId === tempId && it.count > 0).map((it) => ({ tempId, count: it.count, uuid: it.uuid || tempId }));
    const delList = (p.items || []).filter((it) => it.tempId === tempId && it.count <= 0).map((it) => ({ tempId, count: 0, uuid: it.uuid || tempId }));
    if (uptList.length || delList.length) ctx.send(10, { addList: [], delList, uptList, operate: 2 }, 0, 0);
  },
});
if (HAS_DATA) { setWalletPushAttrs(() => {}); registerShop(deps); }
const h = (id) => resolveHandler(id);
const countOf = (p, id) => (p.items ?? []).filter((it) => String(it.tempId) === String(id)).reduce((n, it) => n + Number(it.count ?? 0), 0);
const withNow = (t, fn) => { const orig = Date.now; Date.now = () => t; try { return fn(); } finally { Date.now = orig; } };

test('batch59 :: 493 重置倒计时按毫秒下发（日=次日0点，周=下周一0点）', SKIP, () => {
  const now = new Date(2026, 11, 16, 19, 20, 0).getTime(); // 2026-12-16 周三 19:20 本地
  const daily = LB.giftResetSec(now, 1);
  const weekly = LB.giftResetSec(now, 2);
  assert.equal(daily, new Date(2026, 11, 17, 0, 0, 0).getTime() - now);
  assert.equal(weekly, 362400000, '周三 19:20 距下周一 00:00 = 4天4时40分，按毫秒下发（旧实现 362400 秒被当 ms 显示 05分50秒）');
  assert.ok(weekly > 3600e3, '周倒计时必须大于 1 小时量级');
});

test('batch59 :: 每日/每周礼包台账按周期重置且 493 回已购次数', SKIP, () => {
  const now = new Date(2026, 11, 16, 19, 20, 0).getTime();
  const p = makePlayer({ lv: 35 });
  p.giftBought = { '121': 2, '44': 1 };
  p.giftBoughtDayKey = '2026-12-16'; p.giftBoughtWeekKey = '2026-12-14';
  const w0 = LB.giftListPayload(p, 2, now);
  assert.equal(w0.list.find((r) => r.strValue === '121').intValue, 2);
  assert.equal(Number(w0.str), 362400000);
  const nextDay = new Date(2026, 11, 17, 0, 0, 0).getTime();
  assert.equal(LB.giftListPayload(p, 1, nextDay).list.find((r) => r.strValue === '44').intValue, 0, '日礼包次日元旦重置');
  assert.equal(LB.giftListPayload(p, 2, nextDay).list.find((r) => r.strValue === '121').intValue, 2, '周礼包同周保留');
  const nextMon = new Date(2026, 11, 21, 0, 0, 0).getTime();
  assert.equal(LB.giftListPayload(p, 2, nextMon).list.find((r) => r.strValue === '121').intValue, 0, '周礼包周一 00:00 重置');
});

test('batch59 :: 476 源晶购买 121（limit3）扣次数/扣源晶/推 S2C_10/超限与余额不足拒绝', SKIP, () => {
  const t0 = new Date(2026, 11, 16, 19, 20, 0).getTime();
  const p = makePlayer({ lv: 35, items: [{ uuid: 'it-y', tempId: '11003', count: 400, bag: 0, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  const h476 = h(476);
  for (let i = 0; i < 3; i++) {
    withNow(t0 + i * 5000, () => h476({ intValue: 3121, intValue2: 121, intValue3: 1 }, ctx, 100 + i));
    assert.equal(frames.filter((f) => f.id === 476 && f.code === 0).length, i + 1, '第 ' + (i + 1) + ' 次成功');
    assert.equal(p.giftBought['121'], i + 1, '次数扣减');
    assert.equal(countOf(p, '11003'), 400 - 60 * (i + 1), '源晶真扣');
    assert.ok(frames.some((f) => f.id === 10 && f.body?.uptList?.some((x) => x.tempId === '11003' && Number(x.count) === 400 - 60 * (i + 1))), '每次扣源晶补 S2C_10 余额');
    assert.equal(frames.filter((f) => f.id === 475).length, i + 1, '每次成功推 475 触发客户端刷新 493');
  }
  assert.equal(LB.giftListPayload(p, 2, t0).list.find((r) => r.strValue === '121').intValue, 3);
  const before32 = frames.filter((f) => f.id === 32).length;
  withNow(t0 + 30000, () => h476({ intValue: 3121, intValue2: 121, intValue3: 1 }, ctx, 200));
  assert.equal(frames[frames.length - 1].id, 476);
  assert.equal(frames[frames.length - 1].code, -1, '达上限拦截');
  assert.equal(p.giftBought['121'], 3);
  assert.equal(countOf(p, '11003'), 220, '被拒不扣源晶');
  assert.equal(frames.filter((f) => f.id === 32).length, before32, '被拒不发获得面板');

  const poor = makePlayer({ lv: 35, items: [{ uuid: 'it-p', tempId: '11003', count: 10, bag: 0, slot: 0 }] });
  const c2 = makeCtx(poor);
  withNow(t0 + 40000, () => h(476)({ intValue: 3121, intValue2: 121, intValue3: 1 }, c2.ctx, 201));
  assert.equal(c2.frames[c2.frames.length - 1].code, -1, '源晶不足拒绝');
  assert.equal(countOf(poor, '11003'), 10);
  assert.equal(poor.giftBought?.['121'] ?? 0, 0);
  assert.equal(c2.frames.filter((f) => f.id === 475 || f.id === 32).length, 0);
});

test('batch59 :: 474 免费直发路径同样扣限购次数并拦截第 4 次', SKIP, () => {
  const t0 = new Date(2026, 11, 16, 19, 20, 0).getTime();
  const p = makePlayer({ lv: 35, items: [] });
  const { ctx, frames } = makeCtx(p);
  for (let i = 0; i < 3; i++) {
    withNow(t0 + i * 5000, () => h(474)({ intValue: 3122, intValue2: 122 }, ctx, 300 + i));
    assert.equal(p.giftBought['122'], i + 1);
    assert.equal(frames.filter((f) => f.id === 475).length, i + 1);
  }
  const before = frames.length;
  withNow(t0 + 30000, () => h(474)({ intValue: 3122, intValue2: 122 }, ctx, 399));
  assert.equal(p.giftBought['122'], 3, '第 4 次不记账');
  assert.equal(frames.slice(before).filter((f) => f.id === 475 || f.id === 32).length, 0, '第 4 次无到账帧');
});

test('batch59 :: WYHD 日/周礼包付费档经 476 扣次数、限购与 1573 倒计时毫秒', SKIP, () => {
  const t0 = new Date(2026, 11, 16, 19, 20, 0).getTime();
  const p = makePlayer({ lv: 35, items: [{ uuid: 'it-w', tempId: '11003', count: 500, bag: 0, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  for (let i = 0; i < 2; i++) {
    withNow(t0 + i * 5000, () => h(476)({ intValue: 302003, intValue2: 302003, intValue3: 1 }, ctx, 400 + i));
    assert.equal(p.wyhd.gift['0:4'], i + 1, 'WYHD 每日礼包次数自增');
    assert.equal(countOf(p, '11003'), 500 - 98 * (i + 1));
  }
  assert.equal(frames.filter((f) => f.id === 475).length, 2);
  withNow(t0 + 30000, () => h(476)({ intValue: 302003, intValue2: 302003, intValue3: 1 }, ctx, 499));
  assert.equal(frames[frames.length - 1].code, -1, 'WYHD 日礼包 buyNum=2 第 3 次拦截');
  const list = WY.giftListPayload(p, 0, t0);
  assert.equal(list.list.find((x) => x.strValue === '4').intValue, 2);
  assert.ok(Number(list.str) > 0 && Number(list.str) < 60 * 86400e3, '1573 str = 距活动结束剩余毫秒');
  const nextDay = new Date(2026, 11, 17, 9, 0, 0).getTime();
  assert.equal(WY.giftListPayload(p, 0, nextDay).list.find((x) => x.strValue === '4').intValue, 0, 'WYHD 日礼包次日重置');
});

test('batch59 :: 充值礼包第二页付费档经 476 更新 gift2 台账（2133 回读）', SKIP, () => {
  const t0 = new Date(2026, 11, 16, 19, 20, 0).getTime();
  const p = makePlayer({ lv: 35, items: [{ uuid: 'it-g2', tempId: '11003', count: 100, bag: 0, slot: 0 }] });
  const { ctx, frames } = makeCtx(p);
  withNow(t0, () => h(476)({ intValue: 1100801, intValue2: 11801, intValue3: 1 }, ctx, 500));
  assert.equal(frames.find((f) => f.id === 476 && f.code === 0).code, 0);
  assert.equal(RC.rcStateOf(p.recharge).gift2['2'], 1, 'ChongZhiGift2Data id=2 记一次');
  assert.equal(RC.rcGiftListPayload(RC.rcStateOf(p.recharge), 1).list.find((x) => x.strValue === '2').intValue, 1);
  withNow(t0 + 5000, () => h(476)({ intValue: 1100801, intValue2: 11801, intValue3: 1 }, ctx, 501));
  assert.equal(frames[frames.length - 1].code, -1, 'GiftData.limit=1 第 2 次拦截');
});