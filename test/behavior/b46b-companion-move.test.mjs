// batch46B：f1012 援助伙伴移动帧对齐官服（S2C_13 多点路径 + 步频 + 掉队兜底 + 出生偏移）。
//
// 官服抓包证据（/workspace/.tmp/prison1215/frames.jsonl，f1012）：
//   · 伙伴移动 32 条 S2C_13（points 数组，每点带 x/y/px/py），无常规 S2C_14 单点；
//   · S2C_19 仅位置校正（7 条）；
//   · 玩家 (94,14) 时伙伴出生 (93,15)/(95,15) ⇒ 相对关系 x±1、y+1。
// 本组测试钉四件事：帧型（13 非 14）、步频预算、掉队兜底、出生偏移。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = path.join(ROOT, 'server', 'src', 'index.ts');

{
  const {
    companionDefsOf, spawnCompanions, companionStep, COMPANION_WARP_DIST,
    COMPANION_MOVE_INTERVAL_MS, COMPANION_PLAYER_STEP_MS, COMPANION_MAX_STEPS_PER_TICK,
  } = await import('../../server/src/modules/shared/fuben/companions.ts');
  const { summonStepPoints } = await import('../../server/src/modules/combat_scene/summon.ts');

  test('b46b :: 出生偏移对齐官服：玩家 (94,14) → 伙伴 (93,15)/(95,15)', () => {
    const st = spawnCompanions('p1', companionDefsOf('f1012'), 94, 14);
    assert.deepEqual(st.map((c) => [c.x, c.y]), [[93, 15], [95, 15]]);
    // 边界：玩家在最上方 y=0 时伙伴 y 不得变负
    const top = spawnCompanions('p2', companionDefsOf('f1012'), 10, 0);
    assert.ok(top.every((c) => c.y === 1));
  });

  test('b46b :: 步频预算：1000ms tick 按 180ms/步连走多步，与玩家 200ms/格匹配', () => {
    assert.ok(COMPANION_MOVE_INTERVAL_MS <= COMPANION_PLAYER_STEP_MS, '伙伴步进间隔不得慢于玩家 200ms/格');
    assert.ok(COMPANION_MAX_STEPS_PER_TICK >= 5, '单 tick 至少能补 5 步（玩家 1 秒 5 格）');
    const st = spawnCompanions('p3', companionDefsOf('f1012'), 20, 20); // (19,21)/(21,21)
    const one = [st[0]];
    // 玩家在 (25,20)：站位格 (24,21)，距离 5 格（<=24，不瞬移）
    const acts = companionStep(one, { x: 25, y: 20 }, [], 1000);
    assert.equal(acts.length, 1);
    assert.equal(acts[0].kind, 'move', '应走多点路径而不是 warp');
    // batch47：单帧最多补 2 格（跟随帧 200ms 一帧，漏一拍才补 2 格），不再 5 格甩步
    assert.deepEqual([st[0].x, st[0].y], [21, 21], '单帧最多 2 格');
    // 180ms 后玩家再挪一格：budget 只补 1 步（不瞬移、不每 tick 甩满）
    const next = companionStep(one, { x: 26, y: 20 }, [], 1000 + COMPANION_MOVE_INTERVAL_MS);
    assert.equal(next.length, 1);
    assert.equal(next[0].kind, 'move');
    assert.deepEqual([st[0].x, st[0].y], [22, 21]);
  });

  test('b46b :: 掉队兜底：<=24 格走路径，>24 格才 warp（贴回玩家两侧 y+1）', () => {
    const st = spawnCompanions('p4', companionDefsOf('f1012'), 20, 20); // (19,21)/(21,21)
    st[0].x = 20; st[0].y = 20;
    const near = companionStep([st[0]], { x: 20 + COMPANION_WARP_DIST, y: 20 }, [], 1000);
    assert.ok(near.every((a) => a.kind !== 'warp'), '未超过 COMPANION_WARP_DIST 不得 warp');
    st[0].x = 5; st[0].y = 5;
    const far = companionStep(st, { x: 80, y: 80 }, [], 2000);
    const warp = far.find((a) => a.kind === 'warp');
    assert.ok(warp, '超过 COMPANION_WARP_DIST 必须 warp 兜底');
    assert.equal(warp.y, 81, 'warp 落点保持 y+1 相对关系');
    assert.ok(Math.abs(warp.x - 80) === 1, 'warp 落点在玩家左侧或右侧 1 格');
  });

  test('b46b :: 帧型：伙伴移动发 S2C_13 多点路径（复用 summonStepPoints），不再发 S2C_14 单点', () => {
    const pts = summonStepPoints(93, 15, 88, 20);
    assert.ok(pts.length >= 2, 'S2C_13 必须 points>=2');
    assert.deepEqual([pts[0].x, pts[0].y], [93, 15]);
    assert.deepEqual([pts[pts.length - 1].x, pts[pts.length - 1].y], [88, 20]);
    for (const p of pts) {
      assert.equal(p.px, Math.round((p.x + 0.5) * 60), '每点必须带格心 px');
      assert.equal(p.py, Math.round((p.y + 0.5) * 60), '每点必须带格心 py');
    }
    const src = readFileSync(INDEX, 'utf8');
    assert.match(src, /const path = summonStepPoints\(a\.fromX, a\.fromY, a\.x, a\.y\)/, '复用 summonStepPoints');
    assert.match(src, /const pts = path\.length > 2 \? \[path\[0\], path\[path\.length - 1\]\] : path/, 'THING_USER 只取首尾两点（官服 32 条伙伴 13 帧均 2 点）');
    assert.match(src, /ctx\.send\(13, wvMoveReq\(a\.id, mapId, pts\), 0, 0\)/, '伙伴移动必须发 S2C_13');
    assert.match(src, /if \(a\.kind === 'warp'\) \{\s*ctx\.send\(19, wvPositionResp\(a\.id, a\.x, a\.y, 0\), 0, 0\)/, 'S2C_19 只在 warp 兜底发');
    assert.ok(!/ctx\.send\(14, wvMoveReq\(a\.id/.test(src), '不得再对伙伴发 S2C_14 单点');
  });
}
