// test/behavior/wyweve-rewards.test.mjs —— batch25c：WYWEve 2152 签到 / 2154 通行证领奖真正发奖（RW-006、RW-007）
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const mod = HAS_DATA ? await import('../../server/src/modules/activity/wyweve.ts') : null;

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
  mod.registerWyweve(deps);
}

test('2152 每日签到与累签：真实发奖、先推道具变化再回 2152 再推 2151、重复领被拒', { skip: !HAS_DATA }, () => {
  events.length = 0;
  const h2152 = resolveHandler(2152);
  assert.ok(h2152, 'handler 2152 registered');

  const p = makePlayer({ id: 'p1', items: [] });
  const { ctx, frames: sent } = makeCtx(p);

  // 1. 每日签到 id=1 (day=1 -> I0020011, 50)
  h2152({ intValue: 0, strValue: '1' }, ctx, 1);
  assert.equal(p.items.find((i) => i.tempId === 'I0020011')?.count, 50, '每日签到奖励应入包');
  const cmds1 = sent.map((s) => s.id);
  assert.ok(cmds1.includes(10) && cmds1.includes(15), '应推送 S2C_10/15');
  assert.ok(cmds1.indexOf(10) < cmds1.indexOf(2152), 'S2C_10 应在 2152 之前');
  assert.ok(cmds1.indexOf(2152) < cmds1.indexOf(2151), '2152 应在 2151 之前');
  assert.ok(events.some((e) => e.kind === 'save'), '应落盘');

  // 重复领第1天应被拒且不重复发奖
  sent.length = 0;
  h2152({ intValue: 0, strValue: '1' }, ctx, 2);
  assert.equal(p.items.find((i) => i.tempId === 'I0020011')?.count, 50, '重复领不应重复发奖');
  assert.equal(sent.find((s) => s.id === 2152)?.code, -1, '重复领应返回错误码 -1');

  // 2. 签满3天再领累签 id=1 (need=3 -> I0020011, 100)
  h2152({ intValue: 0, strValue: '2' }, ctx, 3);
  h2152({ intValue: 0, strValue: '3' }, ctx, 4);
  sent.length = 0;
  h2152({ intValue: 1, strValue: '1' }, ctx, 5);
  assert.equal(p.items.find((i) => i.tempId === 'I0020011')?.count, 150, '累签奖励应入包');
  const cmds2 = sent.map((s) => s.id);
  assert.ok(cmds2.indexOf(10) < cmds2.indexOf(2152), '累签 S2C_10 应在 2152 之前');
  assert.ok(cmds2.indexOf(2152) < cmds2.indexOf(2151), '累签 2152 应在 2151 之前');
});

test('2154 通行证领奖：发出 WYWPassData.rewards、推 2153 刷新、重复领拒绝', { skip: !HAS_DATA }, () => {
  events.length = 0;
  const h2154 = resolveHandler(2154);
  assert.ok(h2154, 'handler 2154 registered');

  const p = makePlayer({ id: 'p2', items: [] });
  const st = mod.wyweveStateOf(p);
  st.vit = 100; // 达标第一档 1001: I0120074, 20

  const { ctx, frames: sent } = makeCtx(p);

  h2154({ it1: -1, it2: 0 }, ctx, 10);
  assert.equal(p.items.find((i) => i.tempId === 'I0120074')?.count, 20, '通行证奖励应入包');
  const cmds = sent.map((s) => s.id);
  assert.ok(cmds.includes(10), '应推送 S2C_10');
  assert.ok(cmds.indexOf(10) < cmds.indexOf(2154), 'S2C_10 应在 2154 之前');
  assert.ok(cmds.indexOf(2154) < cmds.indexOf(2153), '2154 应在 2153 刷新之前');

  // 重复领应被拒
  sent.length = 0;
  h2154({ it1: -1, it2: 0 }, ctx, 11);
  assert.equal(p.items.find((i) => i.tempId === 'I0120074')?.count, 20, '重复领不应重复发奖');
  assert.equal(sent.find((s) => s.id === 2154)?.code, -1, '重复领应返回错误码 -1');

  // track 1 高级档无充值通道应被拒
  sent.length = 0;
  h2154({ it1: -1, it2: 1 }, ctx, 12);
  assert.equal(sent.find((s) => s.id === 2154)?.code, -1, 'track 1 高级档应被拒');
});
