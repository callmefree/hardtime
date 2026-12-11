import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  signClaimPayload,
  signAllPayload,
  giftListPayload,
  giftBuyPayload,
  wyhdStateOf,
} from '../../server/src/modules/shared/activity/wyhd.ts';

const hasCfg = existsSync(resolve('server/data/config/WYHDSignData.txt'));

describe('batch25h WYHD sign & gift rewards (RW-015/016/026/027)', { skip: !hasCfg }, () => {
  it('1572 signClaimPayload returns items on first claim and empty on duplicate', () => {
    const p = { lv: 10, wyhd: {} };
    const r1 = signClaimPayload(p, 1, 0);
    assert.equal(r1.first, true);
    assert.ok(Array.isArray(r1.items) && r1.items.length > 0, 'expected items on first 1572 claim');
    assert.deepEqual(r1.items[0], ['I0010007', 1]);

    const r2 = signClaimPayload(p, 1, 0);
    assert.equal(r2.first, false);
    assert.deepEqual(r2.items, []);

    const l1 = signClaimPayload(p, 1, 1);
    assert.equal(l1.first, true);
    assert.deepEqual(l1.items[0], ['I0020011', 10]);
    const l2 = signClaimPayload(p, 1, 1);
    assert.equal(l2.first, false);
    assert.deepEqual(l2.items, []);
  });

  it('1585 signAllPayload returns items for claimable days and 0 on repeat', () => {
    const p = { lv: 10, wyhd: {} };
    const r1 = signAllPayload(p);
    assert.equal(r1.it, 1);
    assert.ok(r1.count >= 1);
    assert.ok(Array.isArray(r1.items) && r1.items.length > 0, 'expected items on 1585');

    const r2 = signAllPayload(p);
    assert.equal(r2.it, 0);
    assert.equal(r2.count, 0);
    assert.deepEqual(r2.items, []);
  });

  it('1574 giftBuyPayload returns awards for free & paid tiers and rejects over buyNum', () => {
    const p = { lv: 10, wyhd: {} };
    const now = new Date('2026-12-11T10:00:00+08:00').getTime();
    const rFree = giftBuyPayload(p, 0, '1', now);
    assert.equal(rFree.ok, true);
    assert.deepEqual(rFree.items, [['10002', 200], ['10202', 5]]);

    const rDup = giftBuyPayload(p, 0, '1', now);
    assert.equal(rDup.ok, false);
    assert.deepEqual(rDup.items, []);

    const rPaid = giftBuyPayload(p, 0, '2', now);
    assert.equal(rPaid.ok, true);
    assert.deepEqual(rPaid.items, [['I0020019', 20], ['I0020020', 1], ['10201', 60]]);

    const rWeek = giftBuyPayload(p, 1, '1', now);
    assert.equal(rWeek.ok, true);
    assert.deepEqual(rWeek.items, [['I0020011', 2], ['10002', 500], ['10202', 10]]);
  });

  it('1573/1574 resets daily gifts on next day and weekly gifts on next week', () => {
    const p = { lv: 10, wyhd: {} };
    const day1 = new Date('2026-12-11T10:00:00+08:00').getTime(); // Friday
    const day2 = new Date('2026-12-12T00:05:00+08:00').getTime(); // Saturday (same week)
    const nextMon = new Date('2026-12-14T00:05:00+08:00').getTime(); // Monday (next week)

    assert.equal(giftBuyPayload(p, 0, '1', day1).ok, true);
    assert.equal(giftBuyPayload(p, 1, '1', day1).ok, true);

    const listDay2 = giftListPayload(p, 0, day2);
    assert.equal(listDay2.list.find((x) => x.strValue === '1')?.intValue, 0, 'daily gift should reset on next day');
    const weekDay2 = giftListPayload(p, 1, day2);
    assert.equal(weekDay2.list.find((x) => x.strValue === '1')?.intValue, 1, 'weekly gift should persist same week');

    const weekNext = giftListPayload(p, 1, nextMon);
    assert.equal(weekNext.list.find((x) => x.strValue === '1')?.intValue, 0, 'weekly gift should reset on next week');
  });
});
