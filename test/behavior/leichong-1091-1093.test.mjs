import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAS_LC_CFG = existsSync(new URL('../../server/data/config/LeiChongCfgData.txt', import.meta.url)) && existsSync(new URL('../../server/data/config/LeiChongData.txt', import.meta.url));
import { lcInfoPayload, lcClaimDay, lcClaimSum } from '../../server/src/modules/shop/leichong.ts';
import { rcStateOf } from '../../server/src/modules/shared/recharge/recharge.ts';

test('RW-020: lcInfoPayload reads recharge total from p.recharge', () => {
  const p = { recharge: { total: 6, count: 1, byId: {}, claimed: {} } };
  const rc = rcStateOf(p.recharge);
  assert.equal(rc.total, 6);
  const info = lcInfoPayload(p);
  assert.equal(info.day, 5);
  assert.deepEqual(info.statusArray, [1, 1, 1, 1, 1]);
});

test('RW-021: lcClaimDay & lcClaimSum reject when recharge < rmb', () => {
  const p = { recharge: { total: 0, count: 0, byId: {}, claimed: {} } };
  const rDay = lcClaimDay(p, 1);
  assert.equal(rDay.ok, false);
  const rSum0 = lcClaimSum(p, 0);
  assert.equal(rSum0.ok, false);
  const rSum1 = lcClaimSum(p, 1);
  assert.equal(rSum1.ok, false);
});

test('RW-010/021: lcClaimDay & lcClaimSum succeed when recharged and reject duplicate', { skip: !HAS_LC_CFG && 'requires gitignored LeiChongCfgData.txt / LeiChongData.txt' }, () => {
  const p = { recharge: { total: 6, count: 1, byId: {}, claimed: {} } };
  const r1 = lcClaimDay(p, 1);
  assert.equal(r1.ok, true);
  assert.ok(r1.awards.length > 0);
  const r1Dup = lcClaimDay(p, 1);
  assert.equal(r1Dup.ok, false);
  const infoAfter = lcInfoPayload(p);
  assert.equal(infoAfter.statusArray[0], 2);
  const s0 = lcClaimSum(p, 0);
  assert.equal(s0.ok, true);
  const s0Dup = lcClaimSum(p, 0);
  assert.equal(s0Dup.ok, false);
});
