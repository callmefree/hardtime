// test/behavior/april-eleven-sign-rewards.test.mjs —— batch25d：愚人节 902 / 国庆 1432 签到领取真正发奖（RW-008、RW-009）
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const actMod = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : null;

const events = [];
if (HAS_DATA) {
  const world = { players: [], save: () => { events.push({ kind: 'save' }); }, byId: () => null, allPlayers: () => [] };
  const { deps } = makeDeps({
    world,
    grantSignItems: (ctx, p, row) => {
      events.push({ kind: 'grantSignItems', items: row.items });
      for (const [tid, cnt] of row.items) {
        if (!p.items) p.items = [];
        const existing = p.items.find((i) => i.tempId === tid);
        if (existing) existing.count += cnt;
        else p.items.push({ tempId: tid, count: cnt });
      }
      ctx.send(10, { items: row.items });
      ctx.send(15, { gold: p.gold ?? 0 });
    },
  });
  actMod.registerActivity(deps);
}

test('902 愚人节签到：真实发奖、先推道具变化再回 902 再推 901、重复领被拒', { skip: !HAS_DATA }, () => {
  events.length = 0;
  const h902 = resolveHandler(902);
  assert.ok(h902, 'handler 902 registered');

  const p = makePlayer({ id: 'p_af', items: [] });
  const { ctx, frames: sent } = makeCtx(p);

  // 第 1 天 id=1 -> AprilFoolsSignedData: I0120069, 1
  h902({ strValue: '1' }, ctx, 1);
  assert.equal(p.items.find((i) => i.tempId === 'I0120069')?.count, 1, '愚人节签到奖励应入包');
  const cmds = sent.map((s) => s.id);
  assert.ok(cmds.includes(10) && cmds.includes(15), '应推送 S2C_10/15');
  assert.ok(cmds.indexOf(10) < cmds.indexOf(902), 'S2C_10 应在 902 之前');
  assert.ok(cmds.indexOf(902) < cmds.indexOf(901), '902 应在 901 刷新之前');
  assert.ok(events.some((e) => e.kind === 'save'), '应落盘');

  // 重复领第 1 天应被拒且不重复发奖
  sent.length = 0;
  h902({ strValue: '1' }, ctx, 2);
  assert.equal(p.items.find((i) => i.tempId === 'I0120069')?.count, 1, '重复领不应重复发奖');
  assert.equal(sent.find((s) => s.id === 902)?.code, -1, '重复领应返回错误码 -1');
});

test('1432 国庆签到与累签：真实发奖、先推道具变化再回 1432 再推 1431、重复领被拒', { skip: !HAS_DATA }, () => {
  events.length = 0;
  const h1432 = resolveHandler(1432);
  assert.ok(h1432, 'handler 1432 registered');

  const p = makePlayer({ id: 'p_el', items: [] });
  const { ctx, frames: sent } = makeCtx(p);

  // 第 1 天 id=1 -> ElevenSignedData: I0020001, 50
  h1432({ intValue: 0, strValue: '1' }, ctx, 1);
  assert.equal(p.items.find((i) => i.tempId === 'I0020001')?.count, 50, '国庆签到奖励应入包');
  const cmds1 = sent.map((s) => s.id);
  assert.ok(cmds1.includes(10) && cmds1.includes(15), '应推送 S2C_10/15');
  assert.ok(cmds1.indexOf(10) < cmds1.indexOf(1432), 'S2C_10 应在 1432 之前');
  assert.ok(cmds1.indexOf(1432) < cmds1.indexOf(1431), '1432 应在 1431 刷新之前');
  assert.ok(events.some((e) => e.kind === 'save'), '应落盘');

  // 重复领第 1 天应被拒
  sent.length = 0;
  h1432({ intValue: 0, strValue: '1' }, ctx, 2);
  assert.equal(p.items.find((i) => i.tempId === 'I0020001')?.count, 50, '重复领不应重复发奖');
  assert.equal(sent.find((s) => s.id === 1432)?.code, -1, '重复领应返回错误码 -1');

  // 签满 3 天再领累签 id=1 (day=3 -> ElevenSignedAwardData: I0090073, 3)
  h1432({ intValue: 0, strValue: '2' }, ctx, 3);
  h1432({ intValue: 0, strValue: '3' }, ctx, 4);
  sent.length = 0;
  h1432({ intValue: 1, strValue: '1' }, ctx, 5);
  assert.equal(p.items.find((i) => i.tempId === 'I0090073')?.count, 3, '国庆累签奖励应入包');
  const cmds2 = sent.map((s) => s.id);
  assert.ok(cmds2.indexOf(10) < cmds2.indexOf(1432), '累签 S2C_10 应在 1432 之前');
  assert.ok(cmds2.indexOf(1432) < cmds2.indexOf(1431), '累签 1432 应在 1431 刷新之前');
});
