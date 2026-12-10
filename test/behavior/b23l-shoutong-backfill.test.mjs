import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const HAS_DATA = fs.existsSync('server/data/config/ShouTongJingZhu.txt') && fs.existsSync('server/data/config/ItemData.txt');

test('Batch 23L: shoutong backfill grants missing rewards once and is idempotent', { skip: !HAS_DATA && '需要 server/data/config/ShouTongJingZhu.txt 与 ItemData.txt' }, async () => {
  const { backfillShoutong } = await import('../../tools/migrate-23h-shoutong-backfill.mjs');
  const { haiWaiClaimRewards } = await import('../../server/src/modules/activity/haiwaiactive.ts');

  const ids = ['10001', '20007'];
  const expected = new Map();
  for (const id of ids) {
    const rows = haiWaiClaimRewards(id);
    assert.ok(rows.length > 0, `expected gerenReward for ${id}`);
    for (const [tid, n] of rows) {
      expected.set(tid, (expected.get(tid) ?? 0) + n);
    }
  }

  const player = {
    id: 'p_test_23l',
    name: '测试玩家',
    gold: 100,
    money: 0,
    items: [],
    haiWaiActive: { view: 1, endTime: Date.now() + 86400_000, claimed: { '10001': 1, '20007': 1 } },
  };
  const world = { players: [player] };

  const first = backfillShoutong(world, { apply: true });
  assert.equal(first.report.players.length, 1);
  assert.equal(first.report.skipped.length, 0);
  assert.equal(player.mig23h, 1);

  const expectedGold = expected.get('10004') ?? 0;
  assert.equal(player.gold, 100 + expectedGold);
  for (const [tid, cnt] of expected.entries()) {
    if (tid === '10004') continue;
    const rec = player.items.find((it) => it.tempId === tid && it.bag === 0);
    assert.ok(rec, `expected item ${tid} in bag 0`);
    assert.equal(rec.count, cnt);
  }

  const snapshotGold = player.gold;
  const snapshotItems = JSON.stringify(player.items);
  const second = backfillShoutong(world, { apply: true });
  assert.equal(second.report.players.length, 0);
  assert.equal(second.report.skipped.length, 1);
  assert.equal(player.gold, snapshotGold);
  assert.equal(JSON.stringify(player.items), snapshotItems);
});
