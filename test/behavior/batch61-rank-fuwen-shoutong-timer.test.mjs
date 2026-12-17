// test/behavior/batch61-rank-fuwen-shoutong-timer.test.mjs —— batch61：
//   宝石排行(2121-2128 hdph_* 配置/真实玩家/真实积分)、符文召唤剩余次数、
//   首通竞速真实记录、活跃度战令倒计时单位、F_CostGold 累计消费钻石台账。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = { skip: !HAS_DATA && 'no server/data' };
const RANK = HAS_DATA ? await import('../../server/src/modules/social/rank.ts') : null;
const FW = HAS_DATA ? await import('../../server/src/modules/bag_equip/fuwen.ts') : null;
const HW = HAS_DATA ? await import('../../server/src/modules/activity/haiwaiactive.ts') : null;
const ZL = HAS_DATA ? await import('../../server/src/modules/recharge_gift/zhanling.ts') : null;
const LZ = HAS_DATA ? await import('../../server/src/modules/activity/lunzhi.ts') : null;
const PC = HAS_DATA ? await import('../../server/src/modules/shared/activity/progcond.ts') : null;
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

test('batch61 :: 活动排行 2121/2122/2123 用 hdph_* 真实玩家，无合成占位假名', SKIP, () => {
  const open = RANK.rkOpenAt();
  const st = RANK.rkHdState(open);
  assert.equal(st.intValue, 0, '2121 开启口径');
  assert.equal(st.strValue, 'hdph_01', '周期第 1-6 天神器排行');
  assert.equal(RANK.rkHdState(open + 6 * 86400000).strValue, 'hdph_02', '周期第 7 天切宝石排行');
  const close = RANK.rkHdClosePayload(open);
  assert.ok(Number(close.list[0].strValue2) > 0 && Number(close.list[0].strValue2) <= 6 * 86400, '2122 剩余秒数 <= 6 天');
  const a = makePlayer({ id: 'rk-a', name: '甲', lv: 30, diamondSpent: 800 });
  const b = makePlayer({ id: 'rk-b', name: '乙', lv: 50, diamondSpent: 400 });
  const info = RANK.rkInfoPayload(a, 'hdph_02', [a, b], open);
  assert.equal(info.rankList.length, 9, '宝石排行名次段来自 HuDongPaiHangData');
  assert.equal(info.rankList[0].id, 'rk-a', '积分高者排第一（diamondSpent 800 > 400）');
  assert.equal(info.topData.length, 2, '只含 2 个真实玩家，无合成对手');
  assert.ok(info.topData.every((t) => !/^烽火/.test(String(t.playerMsg?.name ?? ''))));
  assert.equal(info.myRank, 1, '我的排名与领奖台一致');
  const lv = makePlayer({ id: 'rk-lv', name: '等级', lv: 45 });
  const lvInfo = RANK.rkInfoPayload(lv, 'nshd_07', [lv], open, );
  assert.equal(lvInfo.myScore, '45', '等级排行显示真实等级而不是 947/505 合成分');
  const gem = makePlayer({ id: 'rk-gem', name: '宝石', lv: 30, itemGainTotal: { I0030108: 7 } });
  assert.equal(RANK.rkScoreOf(gem, 'hdph_02'), 7, '宝石排行=插槽重塑器累计获得×1');
});

test('batch61 :: 符文召唤 bindGoldCount=今日剩余绑钻召唤次数（非金币余额），用尽拒绝', SKIP, () => {
  const p = makePlayer({ gold: 48015 });
  const cnt = () => 0;
  const info = FW.fwInfoPayload(p, cnt);
  assert.equal(info.bindGoldCount, 20, '新号剩余 20 次（旧实现下发金币余额 48015）');
  p.fuwen.free = 0;
  const r1 = FW.fwDraw(p, '1', false, 3, cnt);
  assert.equal(r1.ok, true, '绑钻单抽成功');
  assert.equal(r1.body.bindGoldCount, 19, '单抽后剩余 19');
  assert.equal(p.gold, 48015 - 160, '扣 160 绑钻');
  assert.equal(p.diamondSpent, 160, '绑钻消费计入累计消费钻石台账');
  const r10 = FW.fwDraw(p, '1', true, 3, cnt);
  assert.equal(r10.ok, true, '绑钻十连成功');
  assert.equal(r10.body.bindGoldCount, 9, '十连扣 10 次');
  p.fuwen.goldUsed = 20;
  const r0 = FW.fwDraw(p, '1', false, 3, cnt);
  assert.equal(r0.ok, false, '今日 20 次用尽后拒绝');
  assert.equal(r0.body.bindGoldCount, 0);
  // 跨天重置
  p.fuwen.day = 'old-day';
  const s = FW.fwStateOf(p);
  assert.equal(s.goldUsed, 0, '跨天重置已用绑钻召唤次数');
  assert.equal(FW.fwGoldLeft(s), 20);
});

test('batch61 :: 首通竞速只显示真实通关/击杀，领取走台账校验并真发奖', SKIP, () => {
  const p = makePlayer({ id: 'p-st', name: '首通' });
  const fresh = HW.shoutongPayload(p);
  assert.ok(fresh.list.every((r) => r.state === 1 && r.playerState === 1 && r.playerInfos.length === 0), '新号全未达成且无占位队伍');
  p.fubenClears = { f1001: 1 };
  const done = HW.shoutongPayload(p);
  const row = done.list.find((r) => r.id === '10001');
  assert.equal(row.state, 2, '真实通关 f1001 后 10001 可领');
  assert.equal(row.playerInfos.length, 1, '达成行展示本人');
  assert.ok(done.list.filter((r) => r.id !== '10001').every((r) => r.state === 1), '未打过的高阶副本不是已击杀');
  const WORLD = { players: [p], saveCalls: 0, save() { this.saveCalls++; }, allPlayers() { return [p]; } };
  const { deps } = makeDeps({ world: WORLD });
  registerActivity(deps);
  const h = (id) => resolveHandler(id);
  assert.ok(h(1471) && h(1472), '1471/1472 已注册');
  const c1 = makeCtx(p);
  h(1472)({ str: '10001' }, c1.ctx, 1);
  const f = c1.frames.find((x) => x.id === 1472);
  assert.equal(f?.code, 0, '已达成领取 code=0');
  assert.ok(c1.frames.some((x) => x.id === 32 && (x.body?.items ?? []).some((i) => i.tempId === '10004' && i.count === 10)), '真发 gerenReward');
  assert.equal(p.haiWaiActive.claimed['10001'], 1, 'claimed 落档');
  const c2 = makeCtx(p);
  h(1472)({ str: '10001' }, c2.ctx, 2);
  assert.equal(c2.frames.find((x) => x.id === 1472)?.code, -1, '重复领取拒绝');
});

test('batch61 :: 活跃度战令 426 time 是剩余毫秒（不再 20823 天），且与赛季窗口一致', SKIP, () => {
  const now = Date.UTC(2026, 11, 17, 4, 0, 0);
  const p = makePlayer();
  const panel = ZL.zlPanel(p, now);
  const left = Number(panel.time);
  assert.ok(left > 0 && left <= 30 * 86400000, '剩余毫秒在 (0,30 天]');
  assert.ok(left < 1e11, '不是 1.8e12 绝对时间戳');
  const claimed = ZL.zlPanel(p, now + 1000);
  assert.ok(Number(claimed.time) <= left, '时间推进后剩余时间减少');
});

test('batch61 :: F_CostGold 累计消费钻石台账接入老兵目标与通用求值器', SKIP, () => {
  const p = makePlayer({ id: 'p-spend', diamondSpent: 0 });
  assert.equal(PC.condProgress(p, 'F_CostGold', '200').known, true, 'F_CostGold 现有真实台账');
  assert.equal(PC.condProgress(p, 'F_CostGold', '200').cur, 0);
  p.diamondSpent = 250;
  assert.equal(PC.condProgress(p, 'F_CostGold', '200').cur, 250);
  const body = LZ.lzInfoPayload(p);
  const r200 = body.lzhdConsumeInfo.find((r) => r.id === '101102');
  const r300 = body.lzhdConsumeInfo.find((r) => r.id === '101103');
  assert.equal(r200.status, 2, '消费 250 ≥ 200 可领');
  assert.equal(r200.list[0].it2, 200, '进度截断到目标');
  assert.equal(r300.status, 1, '消费 250 < 300 未完成');
  assert.equal(r300.list[0].it2, 250, '未满进度显示真实分子');
});
