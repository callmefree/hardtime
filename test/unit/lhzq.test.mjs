import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import {
  grantLhzqShield,
  absorbLhzqDamage,
  LHZQ_BUFF_ID,
  LHZQ_DURATION_MS,
} from '../../server/src/modules/skill_talent/lhzq.ts';
import { computeTalentBonus } from '../../server/src/modules/skill_talent/talent.ts';

function makeCtx() {
  const sent = [];
  return {
    player: { id: 'p-1' },
    sent,
    send(msgId, body) {
      sent.push({ msgId, body });
    },
    log() {},
  };
}

// computeTalentBonus 读 VocationTalentData 配置表：server/data 是 gitignored，CI/干净 checkout 没有它，
// 无表时 lhzqCapRate 恒 0 ⇒ 这条断言在无数据环境必红（batch23g 起 CI 一直红在这里）。
// 与 test/behavior/_harness.mjs 的 HAS_DATA 同口径：缺表整条跳过，有表照常断言。
const HAS_DATA = existsSync(new URL('../../server/data/config/VocationTalentData.txt', import.meta.url));
const skipNoData = !HAS_DATA ? 'no server/data' : false;

test('computeTalentBonus enables lhzqCapRate=0.15 for warlock talent 25019', { skip: skipNoData }, () => {
  const tb = computeTalentBonus({ vocation: 10, talentIndex: 1, talents: { 25019: 1 } });
  assert.equal(tb.lhzqCapRate, 0.15);
  const tbOther = computeTalentBonus({ vocation: 1, talentIndex: 1, talents: { 25019: 1 } });
  assert.equal(tbOther.lhzqCapRate, 0);
});

test('grantLhzqShield grants shield on damage, caps at 15% maxHp, and refreshes duration', () => {
  const ctx = makeCtx();
  const t0 = 100000;
  const s1 = grantLhzqShield(ctx, 500, 1000, 0.15, t0);
  assert.equal(s1, 50);
  assert.equal(ctx.lhzqShield.amount, 50);
  assert.equal(ctx.lhzqShield.expiresAt, t0 + LHZQ_DURATION_MS);
  assert.equal(ctx.sent.length, 1);
  assert.equal(ctx.sent[0].msgId, 112);
  assert.equal(ctx.sent[0].body.buffs[0].tId, LHZQ_BUFF_ID);
  assert.equal(ctx.sent[0].body.buffs[0].type, 0);
  assert.equal(ctx.sent[0].body.buffs[0].layer, 50);

  // Refresh at t0 + 3000, cap at 150 (15% of 1000)
  const s2 = grantLhzqShield(ctx, 2000, 1000, 0.15, t0 + 3000);
  assert.equal(s2, 150);
  assert.equal(ctx.lhzqShield.expiresAt, t0 + 3000 + LHZQ_DURATION_MS);
  assert.equal(ctx.sent[1].body.buffs[0].layer, 150);
  if (ctx.lhzqShield?.timer) clearTimeout(ctx.lhzqShield.timer);
});

test('absorbLhzqDamage absorbs incoming damage first and removes buff on break or expiry', () => {
  const ctx = makeCtx();
  const t0 = 200000;
  grantLhzqShield(ctx, 1000, 1000, 0.15, t0); // shield = 100

  // Partial absorb
  const r1 = absorbLhzqDamage(ctx, 40, t0 + 1000);
  assert.deepEqual(r1, { absorbed: 40, remainingHit: 0 });
  assert.equal(ctx.lhzqShield.amount, 60);
  assert.equal(ctx.sent.at(-1).body.buffs[0].type, 0);
  assert.equal(ctx.sent.at(-1).body.buffs[0].layer, 60);

  // Break shield
  const r2 = absorbLhzqDamage(ctx, 90, t0 + 2000);
  assert.deepEqual(r2, { absorbed: 60, remainingHit: 30 });
  assert.equal(ctx.lhzqShield, undefined);
  assert.equal(ctx.sent.at(-1).body.buffs[0].type, 1);

  // Expiry
  grantLhzqShield(ctx, 1000, 1000, 0.15, t0 + 3000);
  const r3 = absorbLhzqDamage(ctx, 50, t0 + 3000 + LHZQ_DURATION_MS + 1);
  assert.deepEqual(r3, { absorbed: 0, remainingHit: 50 });
  assert.equal(ctx.lhzqShield, undefined);
  assert.equal(ctx.sent.at(-1).body.buffs[0].type, 1);
});
