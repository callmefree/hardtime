import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  passClaimPayload,
  dailyClaimPayload,
  dailyWeekPayload,
  advClaimPayload,
  wyhdStateOf,
} from '../../server/src/modules/shared/activity/wyhd.ts';

const hasCfg = existsSync(resolve('server/data/config/WYHDPassData.txt'));

// batch28b AC-001~004：WYHD 四条领取路径须按配置表真发奖（返 items 供 handler 走 grantSignItems）。
// 客户端参数含义证据（client-hot-486）：
//  1577 WYHDPassDlg.getReward(t,i){sendMsg(C2S_1577,{it1:-1,it2:t})}，t=0 免费档/1 基金档，奖励读
//      WYHDPassData.rewards/superRewards；回复 getPanelReward 只判 code 后重发 1576，不自弹奖励面板 →
//      服务端只须 grantSignItems（S2C_10/钱包推送），不发 S2C_32。
//  1581 WYHDDailyItem.button_lingqu sendMsg(C2S_1581,{str:任务id})；WYHDDailyDlg.upAward 只判 code →
//      同样只 grantSignItems，仍回空帧（HOT 表无 resp 类型）。
//  1582 WYHDDailyDlg.upAwardWeek 按 WYHDDailyWeekData.rewards 自拼数组 showRewardPanel →
//      服务端只 grantSignItems，绝不发 S2C_32（避免双弹）。须幂等：重复调用不重复发。
//  1583 WYHDAdventureDlg renderItem/showAwardList 读 awards 展示，领取回执只判 code → 只 grantSignItems。
// 注：passClaim/dailyWeek 一键领取多档时 items 为各档奖励【未合并】展开（带重复 tempId），
//      与 1585 signAllPayload 口径一致；handler 侧 grantSignItems 逐项入账等效。
describe('batch28b WYHD claim grants AC-001~004', { skip: !hasCfg }, () => {
  it('AC-001 1577 passClaimPayload returns free-track rewards then fund-track rewards, empty on repeat', () => {
    const p = { lv: 60, money: 999999, wyhd: { passFund: true } };
    const r1 = passClaimPayload(p, 0);
    assert.ok(r1.strs.length >= 1, 'free track should claim at least tier 1 (conditionPara 50 at lv 60)');
    assert.ok(Array.isArray(r1.items) && r1.items.length > 0, '1577 free track must return reward items (AC-001)');
    assert.ok(r1.items.some(([t, n]) => t === 'I0020013' && n === 20), 'tier1 free rewards I0020013,20 must be present');
    // 实测表行1：rewards=`I0020013,20`（不含 10002），10002,500 只在 superRewards。
    assert.equal(r1.items.some(([t]) => t === '10002'), false, 'free-track tier1 must not contain superRewards 10002');
    assert.equal(r1.items.some(([t]) => t === 'I0020013' && false), false);

    const r2 = passClaimPayload(p, 0);
    assert.deepEqual(r2.strs, []);
    assert.deepEqual(r2.items, [], 'repeat 1577 must grant nothing');

    const r3 = passClaimPayload(p, 1);
    assert.ok(r3.strs.length >= 1, 'fund track should claim at tier1 (fund bought)');
    assert.ok(r3.items.length > 0, '1577 fund track must return superRewards items');
    assert.ok(r3.items.some(([t, n]) => t === 'I0020013' && n === 80), 'tier1 superRewards I0020013,80 must be present');
    assert.ok(r3.items.some(([t, n]) => t === '10002' && n >= 500), 'tier1 superRewards 10002,500 must be present');

    const r4 = passClaimPayload(p, 1);
    assert.deepEqual(r4.items, [], 'repeat fund-track 1577 must grant nothing');
  });

  it('AC-001b 1577 fund track grants nothing without fund purchase', () => {
    const p = { lv: 60, money: 0, wyhd: {} };
    const r = passClaimPayload(p, 1);
    assert.deepEqual(r.strs, []);
    assert.deepEqual(r.items, []);
  });

  it('AC-002 1581 dailyClaimPayload returns awards on first claim, empty on repeat/unknown', () => {
    const p = { lv: 60, wyhd: {} };
    const r1 = dailyClaimPayload(p, 'WY001');
    assert.deepEqual(r1.strs, ['WY001']);
    assert.deepEqual(r1.items, [['10001', 1000], ['I0020011', 10]], 'WY001 awards must be returned for granting');

    const r2 = dailyClaimPayload(p, 'WY001');
    assert.deepEqual(r2.items, [], 'repeat 1581 must grant nothing');

    const r3 = dailyClaimPayload(p, 'WY-NOPE');
    assert.deepEqual(r3.strs, []);
    assert.deepEqual(r3.items, []);
  });

  it('AC-003 1582 dailyWeekPayload grants week rewards once, idempotent afterwards', () => {
    const p = { lv: 60, wyhd: {} };
    const r1 = dailyWeekPayload(p);
    assert.ok(r1.strs.length >= 1, '1582 must return week tier ids');
    assert.ok(Array.isArray(r1.items) && r1.items.length > 0, '1582 must return week reward items (AC-003)');
    assert.ok(r1.items.some(([t, n]) => t === 'I0010007' && n === 5), 'week tier1 rewards I0010007,5 must be present');
    assert.ok(r1.items.some(([t, n]) => t === 'I0020011' && n === 100), 'week tier2 rewards I0020011,100 must be present');
    assert.equal(wyhdStateOf(p).dailyWeek, true);

    const r2 = dailyWeekPayload(p);
    assert.deepEqual(r2.items, [], 'repeat 1582 must grant nothing (idempotency gate)');
    assert.ok(Array.isArray(r2.strs), 'repeat 1582 strs stays an array');
  });

  it('AC-004 1583 advClaimPayload returns awards once, empty on repeat', () => {
    const p = { lv: 60, wyhd: {} };
    const r1 = advClaimPayload(p, 'WY00001');
    assert.equal(r1.str, 'WY00001');
    assert.deepEqual(r1.items, [['I0020011', 100], ['I0010007', 3], ['10004', 200]], 'WY00001 awards must be returned');

    const r2 = advClaimPayload(p, 'WY00001');
    assert.deepEqual(r2.items, [], 'repeat 1583 must grant nothing');

    const r3 = advClaimPayload(p, 'WY-NOPE');
    assert.deepEqual(r3.items, []);
  });
});
