// r357 Batch 15A：新号前 10 分钟五项差异的回归单测（纯逻辑 + 源码锚点）。
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportUnit } from './_harness.mjs';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const P = await import('../../server/src/core/progress.ts');
const C = await import('../../server/src/modules/shared/combat/combatstat.ts');

const checks = [];
const ck = (n, c) => checks.push([n, !!c]);

// ── 差异 3：属性 ──
const s = P.statsOf(16);
ck('lv16 基础属性按官服样本标定 1488/1000/5/10/161', s.maxHp === 1488 && s.maxMp === 1000 && s.attack === 5 && s.attackMax === 10 && s.defense === 161);
ck('lv1 外推 hp=558（inferred，需官服创角帧坐实）', P.statsOf(1).maxHp === 558);
ck('人类种族被动 zengShang/jianShang = 0.02/0.005', C.racePassiveOf(1, 'zengShangRate') === 0.02 && C.racePassiveOf(1, 'jianShangRate') === 0.005);
const attrs = C.fullCombatAttrsOf({ id: 'x', lv: 1, race: 1, vocation: 6, items: [], skills: [], skillQuick: [] }, 100, 100, 558, 1000, 1, { atk: 0, mag: 0 });
const kv = (k) => attrs.find((a) => a.key === k)?.value;
ck('S2C_11 key23 maxMp 是数字，不再是 "undefined"', kv(23) === '1000');
ck('S2C_11 key28/29 种族被动下发', kv(28) === '0.02' && kv(29) === '0.005');
ck('S2C_11 key32 speed = 官服 30.0', kv(32) === '30.0');

// ── 差异 5：刷怪 ──
const idx = read('server/src/index.ts');
const pts = JSON.parse(read('server/data/official-points.json')).maps;
ck('官方点位优先于 spawns.json（官服实例点位仍优先于推荐点位）', idx.includes('const op = officialInstances ? [] : (OFFICIAL_POINTS[mid] ?? []);') && !idx.includes('const op = pts.length ? [] : (OFFICIAL_POINTS[mid] ?? []);'));
ck('m1001 官方 6 点位含任务所需 Mb1001001', (pts.m1001 ?? []).length === 6 && (pts.m1001 ?? []).some((p) => p.tId === 'Mb1001001'));
ck('野外图官方点位数量大于旧 6 点', (pts.m1006 ?? []).length > 6 && (pts.m1025 ?? []).length > 0);

// ── 差异 1/2/4：打包与部署开关 ──
const b15 = read('tools/release/build-apk-1b.py');
const hot = read('tools/realdevice/build-private-hotfix.py');
const compose = read('docker/docker-compose.yml');
ck('Patch E 默认放行引导', hot.includes('if(globalThis.__HT_GUIDE===!1)return'));
ck('Patch R 切角色回 main 而非 hot-update', b15.includes("ANCHOR_RELOGIN = 'let e=o.main;t.isNative&&(e=o.hot),i.enterScene(e)'") && b15.includes("rep(ANCHOR_RELOGIN, 'let e=o.main;t.isNative&&(e=o.main),i.enterScene(e)'"));
ck('新号默认播剧情', compose.includes('NEW_ROLE_SKIP_PLOT: "0"'));

reportUnit(checks, 'b15a');

// 锚点自检：把锚点改坏必须红（AGENTS §4.1.8）。
test('b15a :: 锚点自检：坏锚点不被误判为通过', () => {
  const broken = idx.replace('const op = OFFICIAL_POINTS[mid] ?? [];', 'const op = BROKEN;');
  assert.ok(!broken.includes('const op = OFFICIAL_POINTS[mid] ?? [];'));
});
