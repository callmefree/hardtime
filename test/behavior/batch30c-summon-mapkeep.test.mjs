// batch30c：召唤物换图保留台账 + 进图 1600ms 重推 46；断线/死亡清场不变。
// 协议号覆盖：46（重推/刷出/到期死亡帧）、21（到期删实体）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const skipNoData = HAS_DATA ? false : '缺少 server/data（配置表）';
const load = HAS_DATA ? await import('../../server/src/modules/combat_scene/summon.ts') : null;
const idx = readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');

test('换图不再删台账：enterMapAt 无 clearSummons(map...)，且保留注释钉住', () => {
  assert.ok(!idx.includes("clearSummons(ctx, 'map '"), 'enterMapAt 不得再按 map 前缀清召唤物');
  assert.match(idx, /30C：换图保留召唤物台账/, 'enterMapAt 须有 30C 保留注释');
});

test('重推接线：spawnForMap 两路（已刷/正常）都在 1600ms 点调 repushSummonsForMap', () => {
  const n = (idx.match(/repushSummonsForMap\(ctx, changedMap\)/g) || []).length;
  assert.equal(n, 2, 'spawnForMap 两条返回路径各须调一次（函数定义不计），实际 ' + n);
  assert.match(idx, /if \(!changedMap\) return;/, '同图转场须短路不重推（行为不变）');
  assert.match(idx, /spawnForMap\(ctx, prevMap !== mapId\)/, 'enterMapAt 须按 prevMap!==mapId 传换图标志');
  assert.match(idx, /function repushSummonsForMap/, '须有 repush 函数');
  assert.match(idx, /pushSummonRow\(ctx, s\)/, '重推须发 46 行');
});

test('重推语义：位置落玩家身边、保留 expiresAt、到期/死亡不重推', { skip: skipNoData }, () => {
  const m = idx.match(/function repushSummonsForMap[\s\S]*?\n\}/);
  assert.ok(m, '找不到 repush 函数体');
  const body = m[0];
  assert.match(body, /Math\.round\(ctx\.px\) \+ 1/, '落点须为 px+1（与 spawnSummon 同式）');
  assert.match(body, /s\.hp <= 0/, 'hp<=0 不重推');
  assert.match(body, /expiresAt/, '须按 expiresAt 判到期');
  assert.ok(!/expiresAt\s*=/.test(body), '不得改 expiresAt（限时剩余须继续走）');
  // 纯逻辑侧：限时到期仍由 summonStep 给 expire（重推跳过、tick 收尾不被吞）
  const { spawnSummon, summonSpecOf, summonStep } = load;
  const dog = spawnSummon('p1', summonSpecOf('100017001'), 10, 50, 29, 1000);
  assert.equal(dog.expiresAt, 16000);
  const acts = summonStep([dog], { x: 50, y: 29 }, [], 16000);
  assert.equal(acts[0].kind, 'expire', '到期仍走 expire 路径');
  const dog2 = spawnSummon('p1', summonSpecOf('100017001'), 10, 50, 29, 1000);
  const acts2 = summonStep([dog2], { x: 50, y: 29 }, [], 8000);
  assert.ok(!acts2.some((a) => a.kind === 'expire'), '未到期不误杀');
});

test('断线/死亡清场不变：leaveScene 默认清、ws close 不传 keep；summonTick 玩家死亡仍清', () => {
  assert.match(idx, /if \(!keepSummons\) clearSummons\(ctx, 'leave scene'\)/, 'leaveScene 默认须清召唤物');
  const closeIdx = idx.lastIndexOf("ws.on('close'");
  assert.ok(closeIdx > 0, '须有 ws close');
  const seg = idx.slice(closeIdx, closeIdx + 400);
  assert.match(seg, /leaveScene\(ctx\)/, '断线须走完整离场清场（不得 keep）');
  assert.ok(!/leaveScene\(ctx, true\)/.test(seg), '断线不得保留召唤物');
  assert.match(idx, /clearSummons\(ctx, 'player dead'\)/, '玩家死亡清场须保留');
});

test('切场景保留：joinScene 调 leaveScene(ctx, true)，同图转场不删台账', () => {
  assert.match(idx, /leaveScene\(ctx, true\)/, 'joinScene 切场景须保留召唤物台账');
  assert.match(idx, /function leaveScene\(ctx: Ctx, keepSummons = false\)/, 'keepSummons 默认 false（断线全清）');
});

test('其他随行实体不动：小伙伴 spawn/clear 与怪物 resync 仍在原位', () => {
  assert.match(idx, /spawnFubenCompanions\(ctx\)/, '21F 小伙伴重推须保留');
  const n = (idx.match(/spawnFubenCompanions\(ctx\)/g) || []).length;
  assert.ok(n >= 2, '小伙伴两路重推不得被误删，实际 ' + n);
  assert.match(idx, /resyncSceneTo\(ctx\)/, '怪物补发须保留');
});
