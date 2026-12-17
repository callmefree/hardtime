// test/behavior/batch60-ad-lunzhi-recharge.test.mjs —— batch60：一键广告口径 / 活动目标真实进度 / 累计充值 / 限购
// 证据：client-hot/GuangGaoFuLiView.ts renderRewardItem（getShowAdNum 读 495 intValue=已看次数，
//   显示 t=i.times-f、点击守卫 times-f<=0）；client-js/XunHuanDlg.ts（describe 用 list[0].it2 作进度、
//   status 1=未完成 2=可领 3=已领）；client-hot/BaoShiGiftPackDlg.ts（C2S_493 it=47，endCount=limit-map.get(id)）；
//   client-hot/ZhanLingDlg.ts（rechargeId=activty_zhanling → RechargeActiveData.giftid → sendRechargeById）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = { skip: !HAS_DATA && 'no server/data' };
const AD = HAS_DATA ? await import('../../server/src/modules/shared/activity/adlw.ts') : null;
const LZ = HAS_DATA ? await import('../../server/src/modules/activity/lunzhi.ts') : null;
const RC = HAS_DATA ? await import('../../server/src/modules/shared/recharge/recharge.ts') : null;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { setWalletPushAttrs } = HAS_DATA ? await import('../../server/src/modules/shared/recharge/wallet.ts') : { setWalletPushAttrs: () => {} };

const WORLD = { players: [], saveCalls: 0, save() { this.saveCalls++; } };
const granted = [];
const { deps } = makeDeps({
  world: WORLD,
  grantFwItem: (_ctx, tempId, count) => { granted.push([tempId, count]); return true; },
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
if (HAS_DATA) { setWalletPushAttrs(() => {}); registerActivity(deps); registerShop(deps); }
const h = (id) => resolveHandler(id);
const adUsedOf = (frames, id) => frames.find((f) => f.id === 495).body.list.find((x) => x.strValue === id)?.intValue;
const countOf = (p, id) => (p.items ?? []).filter((it) => String(it.tempId) === String(id)).reduce((n, it) => n + Number(it.count ?? 0), 0);

test('batch60 :: 495 intValue=已看次数，客户端显示 remaining/times 且新号可点', SKIP, () => {
  const p = makePlayer({ lv: 30 });
  const { ctx, frames } = makeCtx(p);
  h(495)(null, ctx, 1);
  const f0 = adUsedOf(frames, 'GGFL10002');
  assert.equal(f0, 0, '新号已看 0 次（旧实现返回 times=3 ⇒ 显示 0/3 且点击次数已满）');
  assert.equal(3 - f0, 3, '客户端渲染剩余 3/3 可点');
  p.adWelfare = { used: { GGFL10002: 2 }, total: 2, at: 0 };
  const c2 = makeCtx(p);
  h(495)(null, c2.ctx, 2);
  const f2 = adUsedOf(c2.frames, 'GGFL10002');
  assert.equal(f2, 2, '已看 2 次');
  assert.equal(3 - f2, 1, '客户端渲染剩余 1/3');
  p.adWelfare = { used: { GGFL10002: 3 }, total: 3, at: 0 };
  const c3 = makeCtx(p);
  h(495)(null, c3.ctx, 3);
  const f3 = adUsedOf(c3.frames, 'GGFL10002');
  assert.ok(3 - f3 <= 0, '用满后 times-f<=0 触发今日观看次数已满');
});

test('batch60 :: 一键广告 497 落一次即结算全部 watchAll 位，逐位 used 递增、4 次后耗尽', SKIP, () => {
  const p = makePlayer({ lv: 40 });
  const r1 = AD.adClaim(p, 'GGFL10002');
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.claims.map((c) => c.id).sort(), ['GGFL10001', 'GGFL10002', 'GGFL10003', 'GGFL10004', 'GGFL10005', 'GGFL10006'], '一次 497 结算 6 个 watchAll 位');
  assert.ok(r1.items.some(([id, n]) => id === 'I0020001' && n === 5), '发放内容逐位合并');
  assert.equal(AD.adUsed(p, 'GGFL10002'), 1);
  AD.adClaim(p, 'GGFL10002');
  AD.adClaim(p, 'GGFL10002');
  assert.equal(AD.adUsed(p, 'GGFL10002'), 3);
  const r4 = AD.adClaim(p, 'GGFL10002');
  assert.equal(r4.ok, false, '3 次用尽后拒绝');
  assert.equal(r4.reason, 'exhausted');
  assert.equal(AD.adUsed(p, 'GGFL10001'), 1, 'times=1 的行只扣 1 次');
});

test('batch60 :: 老兵与收藏家目标一/二按真实进度判可领（满进度可领、未满拒绝、防重复）', SKIP, () => {
  const p = makePlayer({ lv: 35, hgAct: { mtype: { '2': 4 } }, hyTask: { costAll: { I0030001: 200 } } });
  const { ctx, frames } = makeCtx(p);
  h(652)(null, ctx, 11);
  const body = frames.find((f) => f.id === 652).body;
  const byId = (list, id) => list.find((r) => r.id === id);
  const r103 = byId(body.lzhdreward1Info, '101103');
  assert.equal(r103.status, 2, '进度 4/4 应可领（旧实现仅首行可领）');
  assert.deepEqual(r103.list[0], { it1: 4, it2: 4 });
  const r105 = byId(body.lzhdreward1Info, '101105');
  assert.equal(r105.status, 1, '4/8 未完成');
  assert.equal(r105.list[0].it2, 4, 'it2=当前进度（客户端 describe 用它渲染）');
  const s102 = byId(body.lzhdreward2Info, '101102');
  assert.equal(s102.status, 2, '消耗魔力碎片 200/200 可领');
  const s105 = byId(body.lzhdreward2Info, '101105');
  assert.equal(s105.status, 1, '200/500 未完成');
  assert.equal(s105.list[0].it2, 200);

  granted.length = 0;
  const ok = makeCtx(p);
  h(651)({ intValue: 3, strValue: '101103' }, ok.ctx, 21);
  assert.equal(ok.frames.find((f) => f.id === 651).code, 0, '满进度领取成功');
  assert.deepEqual(granted, [['I0020001', 5]], '领取真发 awards');
  const p653 = ok.frames.find((f) => f.id === 653);
  assert.equal(p653.body.status, 3, '推送已领');
  const dup = makeCtx(p);
  h(651)({ intValue: 3, strValue: '101103' }, dup.ctx, 22);
  assert.equal(dup.frames.find((f) => f.id === 651).code, -1, '重复领取拒绝');
  const notReady = makeCtx(p);
  h(651)({ intValue: 3, strValue: '101105' }, notReady.ctx, 23);
  assert.equal(notReady.frames.find((f) => f.id === 651).code, -1, '未满进度拒绝');
  const s2 = makeCtx(p);
  granted.length = 0;
  h(651)({ intValue: 4, strValue: '101102' }, s2.ctx, 24);
  assert.equal(s2.frames.find((f) => f.id === 651).code, 0, '目标二 200/200 可领');
  assert.deepEqual(granted, [['I0030001', 20]]);
});

test('batch60 :: 累计充值——老兵累计赞助按 recharge.total 判进度，新充值后立即增加可领', SKIP, () => {
  const p = makePlayer({ lv: 35, recharge: { total: 24, seq: 0, orders: {}, gifts: {}, tbcGifts: {}, gift1: {}, gift2: {}, used: {}, sign: [], totalClaimed: {} } });
  const c0 = makeCtx(p);
  h(652)(null, c0.ctx, 31);
  const sp = c0.frames.find((f) => f.id === 652).body.lzhdSponsorInfo;
  const r6 = sp.find((r) => r.id === '101102');
  const r60 = sp.find((r) => r.id === '101104');
  assert.equal(r6.status, 2, 'total=24 ≥ 6 可领');
  assert.equal(r6.list[0].it2, 6, '显示进度的目标截断值');
  assert.equal(r60.status, 1, 'total=24 < 60 未完成');
  assert.equal(r60.list[0].it1, 60);

  const res = RC.rcFreeBuy({ playerId: 'p-b60', state: p.recharge }, { rechargeId: 2105, giftId: 0 }, 1700000000000);
  assert.equal(res.ok, true);
  p.recharge = res.state.recharge;
  assert.equal(RC.rcStateOf(p.recharge).total, 152, '新购买计入累计充值');
  const c1 = makeCtx(p);
  h(652)(null, c1.ctx, 32);
  const sp2 = c1.frames.find((f) => f.id === 652).body.lzhdSponsorInfo;
  assert.equal(sp2.find((r) => r.id === '101104').status, 2, '充值后 152 ≥ 60 可领');
  assert.equal(sp2.find((r) => r.id === '101104').list[0].it2, 60, '进度显示截断到目标');
});

test('batch60/61 :: F_CostGold 累计消费钻石接入真实台账 p.diamondSpent', SKIP, () => {
  const p = makePlayer({ lv: 35 });
  const body = LZ.lzInfoPayload(p);
  assert.equal(body.lzhdConsumeInfo[0].status, 2, '阈值 0 福利礼包可领');
  assert.equal(body.lzhdConsumeInfo[1]?.status ?? 1, 1, '消费 0 时 200 档不可领');
  p.diamondSpent = 250;
  const body2 = LZ.lzInfoPayload(p);
  const r200 = body2.lzhdConsumeInfo.find((r) => r.id === '101102');
  const r300 = body2.lzhdConsumeInfo.find((r) => r.id === '101103');
  assert.equal(r200.status, 2, '消费 250 ≥ 200 可领');
  assert.equal(r200.list[0].it2, 200, '进度截断到目标');
  assert.equal(r300.status, 1, '消费 250 < 300 未完成');
  assert.equal(r300.list[0].it2, 250, '未满进度显示真实分子');
});

test('batch60 :: 活跃度战令进阶礼包 474 购买后解锁付费轨、一次性限购拦截二次', SKIP, () => {
  const p = makePlayer({ lv: 35, items: [] });
  const { ctx, frames } = makeCtx(p);
  h(474)({ intValue: 2105, intValue2: 0 }, ctx, 41);
  const st = p.zhanling || {};
  assert.equal(st.passBought, true, '购买 2105 后 passBought=true（进阶奖励解锁）');
  assert.equal(RC.rcStateOf(p.recharge).total, 128, '计入累计充值');
  const zl426 = frames.find((f) => f.id === 426);
  assert.ok(zl426 && zl426.body.status === 1, '推 426 面板 status=1 解锁付费轨');
  const orderCount = Object.keys(RC.rcStateOf(p.recharge).orders).length;
  assert.equal(orderCount, 1);
  const before = frames.filter((f) => f.id === 426).length;
  h(474)({ intValue: 2105, intValue2: 0 }, ctx, 42);
  assert.equal(Object.keys(RC.rcStateOf(p.recharge).orders).length, 1, '第二次不再生成订单');
  assert.equal(RC.rcStateOf(p.recharge).total, 128, '第二次不再累计充值');
  assert.equal(frames.filter((f) => f.id === 426).length, before, '第二次不再解锁推送');
});

test('batch60 :: 付费礼包（洗炼礼包 type47）476 购买回写次数、493 回读、达上限拦截、并推 493 刷新', SKIP, () => {
  const t0 = new Date(2026, 11, 17, 10, 0, 0).getTime();
  const p = makePlayer({ lv: 40, items: [{ uuid: 'y', tempId: '11003', count: 500, bag: 0, slot: 0 }] });
  const orig = Date.now;
  let now = t0;
  Date.now = () => now;
  try {
    const c0 = makeCtx(p);
    h(493)({ it: 47 }, c0.ctx, 50);
    const list0 = c0.frames.find((f) => f.id === 493).body.list;
    assert.equal(list0.find((x) => x.strValue === '11501').intValue, 0, '初始已购 0');
    assert.ok(list0.some((x) => x.strValue === '12001'), 'type47 多彩礼包也在列表');
    const { ctx, frames } = makeCtx(p);
    now += 5000;
    h(476)({ intValue: 1100501, intValue2: 11501, intValue3: 1 }, ctx, 51);
    assert.ok(frames.some((f) => f.id === 476 && f.code === 0), '首购成功');
    assert.equal(p.giftBought?.['11501'] ?? 0, 1, '计数回写 libao 台账');
    assert.equal(countOf(p, '11003'), 470, '源晶扣 30');
    assert.ok(frames.some((f) => f.id === 493 && f.body.list.some((x) => x.strValue === '11501' && x.intValue === 1)), '推 493 刷新已购=1');
    for (let i = 0; i < 2; i++) { now += 5000; h(476)({ intValue: 1100501, intValue2: 11501, intValue3: 1 }, ctx, 52 + i); }
    assert.equal(p.giftBought['11501'], 3, '共购 3 次（limit=3）');
    const cBefore = countOf(p, '11003');
    now += 5000;
    const nFrames = frames.length;
    h(476)({ intValue: 1100501, intValue2: 11501, intValue3: 1 }, ctx, 60);
    assert.ok(frames.slice(nFrames).some((f) => f.id === 476 && f.code === -1), '第 4 次达上限拦截');
    assert.equal(p.giftBought['11501'], 3);
    assert.equal(countOf(p, '11003'), cBefore, '被拒不扣源晶');
  } finally { Date.now = orig; }
});

test('batch60 :: 秘宝礼包 type33（limit=1）476 购买后 493 回读=1、二次拦截', SKIP, () => {
  const p = makePlayer({ lv: 40, items: [{ uuid: 'y', tempId: '11003', count: 100, bag: 0, slot: 0 }] });
  const orig = Date.now; let now = new Date(2026, 11, 17, 10, 0, 0).getTime(); Date.now = () => now;
  try {
    const { ctx, frames } = makeCtx(p);
    h(476)({ intValue: 2003031, intValue2: 201701, intValue3: 1 }, ctx, 70);
    assert.ok(frames.some((f) => f.id === 476 && f.code === 0), '秘宝礼包1 首购成功');
    assert.equal(p.giftBought?.['201701'] ?? 0, 1);
    const c2 = makeCtx(p);
    h(493)({ it: 33 }, c2.ctx, 71);
    assert.equal(c2.frames.find((f) => f.id === 493).body.list.find((x) => x.strValue === '201701').intValue, 1, '493 it=33 回读已购=1');
    now += 5000;
    const nFrames = frames.length;
    h(476)({ intValue: 2003031, intValue2: 201701, intValue3: 1 }, ctx, 72);
    assert.ok(frames.slice(nFrames).some((f) => f.id === 476 && f.code === -1), 'limit=1 二次拦截');
  } finally { Date.now = orig; }
});

test('batch60 :: WYHD 每日金币礼包 302013（limit=1）476 后推 1573 日表已购=1、二次拦截', SKIP, () => {
  const t0 = new Date(2026, 11, 17, 10, 0, 0).getTime();
  const p = makePlayer({ lv: 40, items: [{ uuid: 'y', tempId: '11003', count: 100, bag: 0, slot: 0 }] });
  const orig = Date.now; let now = t0; Date.now = () => now;
  try {
    const { ctx, frames } = makeCtx(p);
    h(476)({ intValue: 302013, intValue2: 302013, intValue3: 1 }, ctx, 80);
    assert.ok(frames.some((f) => f.id === 476 && f.code === 0), '每日金币礼包首购成功');
    assert.equal(p.wyhd?.gift?.['0:11'], 1, 'WYHD 台账记一次');
    const f1573 = frames.filter((f) => f.id === 1573);
    assert.ok(f1573.length >= 1 && f1573.some((f) => f.body.list.some((x) => x.strValue === '11' && x.intValue === 1)), '推 1573 日表已购=1 刷新');
    now += 5000;
    const nFrames = frames.length;
    h(476)({ intValue: 302013, intValue2: 302013, intValue3: 1 }, ctx, 81);
    assert.ok(frames.slice(nFrames).some((f) => f.id === 476 && f.code === -1), 'limit=1 二次拦截');
  } finally { Date.now = orig; }
});

test('batch60 :: 神秘宝藏 SMBZGiftData 付费档（201402）476 后回写 1286 已购、二次拦截', SKIP, () => {
  const p = makePlayer({ lv: 40, items: [{ uuid: 'y', tempId: '11003', count: 200, bag: 0, slot: 0 }] });
  const orig = Date.now; let now = new Date(2026, 11, 17, 10, 0, 0).getTime(); Date.now = () => now;
  try {
    const { ctx, frames } = makeCtx(p);
    h(476)({ intValue: 2003002, intValue2: 201402, intValue3: 1 }, ctx, 90);
    assert.ok(frames.some((f) => f.id === 476 && f.code === 0), '30元宝藏礼包首购成功');
    assert.equal(p.smbz?.gift?.['4'], 1, 'SMBZ 台账记一次');
    const p1286 = frames.filter((f) => f.id === 1286);
    assert.ok(p1286.length >= 1 && p1286.some((f) => f.body.list.some((x) => x.it1 === 4 && x.it2 === 2)), '推 1286 状态=已购');
    now += 5000;
    const nFrames = frames.length;
    h(476)({ intValue: 2003002, intValue2: 201402, intValue3: 1 }, ctx, 91);
    assert.ok(frames.slice(nFrames).some((f) => f.id === 476 && f.code === -1), 'limit=1 二次拦截');
  } finally { Date.now = orig; }
});
