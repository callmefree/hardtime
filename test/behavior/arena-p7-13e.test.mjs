// test/behavior/arena-p7-13e.test.mjs —— Batch 13E / P7 竞技场修复的纯逻辑行为测试（①③④⑤⑨）。
// 每项都对应 client-hot 可验证点，避免只靠 e2e 探针的文本断言。
// CI 干净树（无 server/data）跳过：里程碑表由 server/data/config/ArenaChallengeData.txt 驱动。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

if (!HAS_DATA) {
  test('arena p7 :: 13E 行为测试（干净树跳过）', { skip: '需要 server/data 配置表（arenaChallengeData.txt）' }, () => {});
} else {
  const U = await import('../../server/src/modules/arena/arenapvp.ts');

  test('③ 638 rank/ranktarget 使用真实榜位（缺省仍 1/2）', () => {
    U.resetPvp();
    const A = { id: 'pA', name: 'A', lv: 50, vocation: 1 };
    const B = { id: 'pB', name: 'B', lv: 30, vocation: 3 };
    const r = U.resolveDuel(A, B, true, { a: 7, b: 42 });
    assert.equal(r.attackerBody.rank, 7);
    assert.equal(r.attackerBody.ranktarget, 42);
    assert.equal(r.defenderBody.rank, 42);
    assert.equal(r.defenderBody.ranktarget, 7);
    const d = U.resolveDuel(A, B, true);
    assert.equal(d.attackerBody.rank, 1);
    assert.equal(d.attackerBody.ranktarget, 2);
  });

  test('⑤⑨ pvpLoad/pvpStore 水合与落盘：重启不丢次数/积分/领奖记录', () => {
    U.resetPvp();
    const rec = { id: 'pS' };
    U.pvpSignUp(rec.id);
    for (let i = 0; i < 5; i += 1) U.resolveDuel({ id: 'pS', name: 'S', lv: 50, vocation: 1 }, { id: 'pB', name: 'B', lv: 30, vocation: 3 }, true);
    assert.ok(U.claimMilestone(rec.id, 5)?.ok, '前置：里程碑 5 可领');
    const snap = U.pvpStore(rec);
    assert.ok(snap && snap.signedUp === true && snap.winCount >= 5 && snap.claimedMilestones.includes(5));
    assert.ok(Array.isArray(snap.logs) && snap.logs.length <= 10, 'logs 只留最近 10 条');
    U.resetPvp();
    const fresh = { id: 'pS', pvp: JSON.parse(JSON.stringify(snap)) };
    U.pvpLoad(fresh);
    const st = U.arenaStatusFor('pS', true);
    assert.ok(st.winCount >= 1, 'winCount 水合');
    assert.ok(st.arenaReward.find((r) => r.count === 5)?.rewardstate === 2, '已领档重启后仍为已领');
    assert.equal(U.claimMilestone('pS', 5).ok, false, '重启后同一档不可重复领奖');
    assert.ok((U.challengeLogFor('pS').singleLog ?? []).some((x) => x.id === snap.logs[snap.logs.length - 1].id), '战报水合');
  });

  test('⑤ pvpLoad 坏档容错：字段类型错不崩、不写负数', () => {
    U.resetPvp();
    U.pvpLoad({ id: 'pBad', pvp: { challengeCount: -9, winCount: 'x', score: NaN, claimedMilestones: 'bad', claimedShengya: null, logs: 'x', signedUp: 1 } });
    const st = U.arenaStatusFor('pBad', true);
    assert.ok(st.tiaozhanCount >= 0 && Number.isFinite(st.tiaozhanCount));
    assert.equal(U.shengyaFor('pBad').historyScore, 0);
  });
}