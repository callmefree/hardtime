// r367 Batch 18L（P0/P1）：还手之后不再被一群怪围死的回归钉。
//
// 背景（/workspace/.tmp/b18i/report.md）：18F 的 AGGRO_MAX_HOSTILE=2 只约束「没被玩家打过的怪」，
//   而 provokedUntil 一写就是 HATE_MS(30s) ⇒ 玩家每 3.05s 自动普攻一次就把一只怪写成「豁免封顶」，
//   豁免集合稳定 3~8 只 ⇒ 真机同时出手 4.0 只、47s 挨 94 下（282 伤害）> 243 血 ⇒ lv1 被围死。
// 本文件钉四件事：
//   ① 封顶对 provoked 同样生效，只有「玩家当前目标」可突破 ⇒ 总出手 ≤ cap+1（batch34 起 cap=4 ⇒ 5，batch31 §4.6）；
//   ② 坏样本：把「provoked 全豁免」的旧语义写回去，同一条断言必须**红**；
//   ③ provoked 窗口 = PROVOKED_MS(3s)（不是 HATE_MS 30s）—— 常量与接线双锚点；
//   ④ 贴身/重生落点的最小中心距 ≥ MIN_PAIR_DIST(1.5 格)（官服 lv1 段实测 1.78 格）。
// 数据纪律：server/data 是 gitignored 的本地/线上表，CI 干净 checkout 没有它（同 b18a/b18d/b18k 的 HAS_DATA 口径）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { focusStillLive, hostileAllowed, minPairDist, spacingOk } from '../../server/src/core/hostile-cap.ts';
import { CellClaims, holdCell, pickFreeCell } from '../../server/src/core/monster-move.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
// batch34 同步：cap 2→4（非目标名额 4 + 目标 1 = 有效同时出手 5，batch31 §4.6）。
const CAP = 4;

test('b18l :: 封顶对 provoked 同样生效：非目标怪严格 ≤ cap，总出手 ≤ cap+1', () => {
  // 模拟 18I 真机：5 只怪全在玩家身边、全部 provoked（都被打过）。
  // 计数口径与 sceneStep 一致：used 只数**非目标**怪，目标额外占一个名额。
  let used = 0;
  const admitted = [];
  for (let i = 0; i < 5; i += 1) {
    const isFocus = i === 0; // 只有第 1 只是玩家当前目标
    if (hostileAllowed({ wildMap: true, used, isFocus, cap: CAP })) { admitted.push(i); if (!isFocus) used += 1; }
  }
  assert.deepEqual(admitted, [0, 1, 2, 3, 4], 'batch34：目标 + 4 只 = 5，第 6 只起必须被挡（batch31 §4.6 上限 5）');
  assert.equal(admitted.length, CAP + 1, '总出手数必须 ≤ AGGRO_MAX_HOSTILE + 1');
  assert.equal(used, CAP, '非目标怪恰好占满 cap');
});

test('b18l :: 目标换人：目标那只被放行，其余非目标仍严格 ≤ cap（换目标不会让总出手涨到 4）', () => {
  // 真机是「每 3.05s 换一只打」⇒ 目标每 3s 就变。逐 tick 换目标，总出手必须恒 ≤ cap+1（batch34 起 = 5）。
  for (let tick = 0; tick < 20; tick += 1) {
    const focusIdx = tick % 5;
    let used = 0;
    let total = 0;
    for (let i = 0; i < 5; i += 1) {
      const isFocus = i === focusIdx;
      if (hostileAllowed({ wildMap: true, used, isFocus, cap: CAP })) { total += 1; if (!isFocus) used += 1; }
    }
    assert.ok(total <= CAP + 1, `tick ${tick} 总出手 ${total} 超过 cap+1`);
  }
});

test('b18l :: 没有目标时总出手 ≤ cap（不会因为「谁都不是目标」多放一只）', () => {
  let used = 0;
  for (let i = 0; i < 5; i += 1) if (hostileAllowed({ wildMap: true, used, isFocus: false, cap: CAP })) used += 1;
  assert.equal(used, CAP);
});

test('b18l :: 副本/首领图（wildMap=false）不受封顶 —— S2C_1501 链路不能断', () => {
  for (let used = 0; used < 10; used += 1) {
    assert.equal(hostileAllowed({ wildMap: false, used, isFocus: false, cap: CAP }), true);
  }
});

test('b18l :: 坏样本：把「provoked 全豁免」的 18F 旧语义写回去，同一条断言必须红', () => {
  // 18F 旧实现：`if (hostile && wildMap && !provoked && ... ) hostile = false;`
  // 等价于「provoked 的怪永远放行」。这里逐字复刻，用来证明上面的断言不是假绿。
  const legacyAllowed = ({ wildMap, used, isFocus, cap, provoked }) => {
    if (!wildMap) return true;
    if (provoked) return true;            // ← 18F 的豁免：就是这一行把封顶旁路掉了
    return used < (isFocus ? cap + 1 : cap);
  };
  // batch34 同步：cap 已 2→4（上限 5），用 8 只证明旧语义无封顶（恰等于 5 只会与新断言假撞值）。
  let used = 0;
  for (let i = 0; i < 8; i += 1) if (legacyAllowed({ wildMap: true, used, isFocus: false, cap: CAP, provoked: true })) used += 1;
  assert.notEqual(used, CAP + 1, '坏样本必须真的突破封顶（否则这条断言是假的）：used=' + used);
  assert.equal(used, 8, '旧语义下 8 只 provoked 怪全部出手（无封顶）= 18I 真机围殴的根因');
});

test('b18l :: 目标窗口 = PROVOKED_MS(3s)：刚打过算目标，超过 3s 就不再突破封顶', () => {
  const now = 1_000_000;
  assert.equal(focusStillLive(now - 100, now, 3000), true, '0.1s 前打过 ⇒ 仍是目标');
  assert.equal(focusStillLive(now - 3000, now, 3000), true, '正好 3s ⇒ 边界含');
  assert.equal(focusStillLive(now - 3001, now, 3000), false, '3.001s 前 ⇒ 不再豁免');
  assert.equal(focusStillLive(undefined, now, 3000), false, '没打过 ⇒ 没有目标');
  assert.equal(focusStillLive(0, now, 3000), false);
});

test('b18l :: 常量锚点：PROVOKED_MS 默认 3000（不是 HATE_MS 的 30000），MIN_PAIR_DIST 默认 1.5，AGGRO_MAX_HOSTILE=4（batch34）', () => {
  assert.match(read('server/src/core/combat-consts.ts'), /const AGGRO_MAX_HOSTILE = 4;/, 'batch34：非目标名额 4 + 目标 1 = 同时出手上限 5（batch31 §4.6）');
  const src = read('server/src/core/combat-consts.ts');
  assert.match(src, /const PROVOKED_MS = Number\(process\.env\.PROVOKED_MS \?\? 3000\)/, 'provoked 窗口必须收到 3s');
  assert.match(src, /const MIN_PAIR_DIST = Number\(process\.env\.MIN_PAIR_DIST \?\? 1\.5\)/, '最小中心距 1.5 格');
  assert.doesNotMatch(src, /const PROVOKED_MS = Number\(process\.env\.PROVOKED_MS \?\? 30000\)/, '不能退回 30s');
  // 接线锚点：怪物受击处必须写 PROVOKED_MS（而不是 HATE_MS）
  const scene = read('server/src/modules/combat_scene/index.ts');
  assert.match(scene, /m\.provokedUntil = Date\.now\(\) \+ PROVOKED_MS;/, 'provokedUntil 必须用 PROVOKED_MS');
  assert.doesNotMatch(scene, /m\.provokedUntil = Date\.now\(\) \+ HATE_MS;/, '不许退回 HATE_MS');
  // 玩家当前目标：受击处写 lastTargetId，sceneStep 读它
  assert.match(scene, /p2\.lastTargetId = String\(m\.id\);/, '受击必须记玩家当前目标');
  assert.match(read('server/src/index.ts'), /focusStillLive\(c\.player\?\.lastTargetAt, now, PROVOKED_MS\)/, 'sceneStep 必须按 PROVOKED_MS 判目标窗口');
});

test('b18l :: 封顶接线：sceneStep 里 provoked 不再短路，改走 hostileAllowed', () => {
  const src = read('server/src/index.ts');
  assert.match(src, /hostileAllowed\(\{ wildMap, used: nonFocusOf\(ownerCtx0\), isFocus, cap: AGGRO_MAX_HOSTILE \}\)/, '必须调用 hostileAllowed（used 只数非目标怪）');
  // 18F 的旧短路（!provoked 才封顶）必须消失
  assert.doesNotMatch(src, /hostile && wildMap && !provoked && !reserved\.has\(m\.id\)/, '旧「provoked 豁免封顶」短路必须删掉');
});

test('b18l :: 重生落点过占格 + 最小中心距（源码锚点：respawn 分支里出现 pickFreeCell/MIN_PAIR_DIST）', () => {
  const scene = read('server/src/modules/combat_scene/index.ts');
  const i = scene.indexOf('const respawnTimer = setTimeout');
  assert.ok(i > 0, '必须找到重生分支');
  const block = scene.slice(i, i + 6000);
  assert.match(block, /new CellClaims\(\)/, '重生必须建占格表');
  assert.match(block, /pickFreeCell\(/, '重生必须走 pickFreeCell');
  assert.match(block, /minSep: MIN_PAIR_DIST/, '重生必须按 MIN_PAIR_DIST 过滤中心距');
});

test('b18l :: 最小中心距：1.5 格以内视为太近，1.78 格（官服实测）视为合格', () => {
  assert.equal(spacingOk(0, 0, 1, 0, 1.5), false, '相邻格 1.0 格 ⇒ 太近（18I 真机 0.57~0.60 格就是这种叠放）');
  assert.equal(spacingOk(0, 0, 1, 1, 1.5), false, '对角 1.414 格 ⇒ 仍太近');
  assert.equal(spacingOk(0, 0, 1, 2, 1.5), true, '1.5 格外的常见官服偏移 (1,2)=2.24 格 ⇒ 合格');
  assert.equal(spacingOk(0, 0, 1.78, 0, 1.5), true, '官服 lv1 段实测 1.78 格 ⇒ 合格');
  assert.equal(minPairDist([{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 1.78, y: 0 }]).toFixed(2), '1.78');
  assert.equal(minPairDist([{ x: 3, y: 4 }]), 0, '没有邻居 ⇒ 0');
});

test('b18l :: pickFreeCell 的 minSep：贴身圈里挑出 ≥1.5 格的格，且不与已有怪同格', () => {
  const claims = new CellClaims();
  const player = { x: 28.5, y: 10.5 };
  // 第一只站在玩家正下方的相邻格（离玩家 1.58 格，在 ATTACK_RANGE 内）
  const first = { x: 29, y: 12 };
  claims.claim('s', first.x, first.y, 'M1');
  const occupied = [{ x: first.x, y: first.y }];
  const spot = pickFreeCell({
    want: { x: 28, y: 12 }, player, minDist: 0, maxDist: 1.6,
    claims, scope: 's', owner: 'M2', scan: { x: 28, y: 12 },
    minSep: 1.5, occupied,
  });
  assert.ok(spot, '攻击环内必须有满足 1.5 格间距的空格');
  assert.ok(Math.hypot(spot.x - first.x, spot.y - first.y) >= 1.5 - 1e-9, '落点必须离 M1 ≥1.5 格');
  assert.ok(Math.hypot(spot.x - player.x, spot.y - player.y) <= 1.6 + 1e-9, '落点必须仍在攻击圈内');
  assert.equal(claims.takenByOther('s', spot.x, spot.y, 'M2'), false);
});

test('b18l :: 坏样本：不传 minSep 时，紧邻格会被挑中（证明 1.5 格约束真的起作用）', () => {
  const claims = new CellClaims();
  const player = { x: 28.5, y: 10.5 };
  const first = { x: 29, y: 12 };
  claims.claim('s', first.x, first.y, 'M1');
  const spot = pickFreeCell({
    want: { x: 28, y: 12 }, player, minDist: 0, maxDist: 1.6,
    claims, scope: 's', owner: 'M2', scan: { x: 28, y: 12 },
  });
  assert.ok(spot);
  assert.deepEqual({ x: spot.x, y: spot.y }, { x: 28, y: 12 }, '不传 minSep 时期望格直接可用');
  assert.ok(Math.hypot(spot.x - first.x, spot.y - first.y) < 1.5, '紧邻格 1.0 格 < 1.5 ⇒ 证明约束不是白写的');
});

test('b18l :: holdCell 同样遵守 minSep：同伴贴得太近就挪位，够远就站定不动', () => {
  const player = { x: 28.5, y: 10.5 };
  // 情形 A：站在 (29,12)，同伴在 (28,12)（1.0 格）⇒ 必须挪开
  const a = new CellClaims();
  a.claim('s', 28, 12, 'OTHER');
  const move = holdCell({
    from: { x: 29, y: 12 }, player, claims: a, scope: 's', owner: 'M1', maxDist: 1.6,
    minSep: 1.5, occupied: [{ x: 28, y: 12 }],
  });
  assert.ok(move, '贴太近必须给出新落点');
  assert.ok(Math.hypot(move.x - 28, move.y - 12) >= 1.5 - 1e-9, '新落点离同伴 ≥1.5 格');
  // 情形 B：站在 (29,12)，同伴在 (27,12)（2.0 格）⇒ 站定不动（返回 null）
  const b = new CellClaims();
  b.claim('s', 27, 12, 'OTHER');
  const stay = holdCell({
    from: { x: 29, y: 12 }, player, claims: b, scope: 's', owner: 'M1', maxDist: 1.6,
    minSep: 1.5, occupied: [{ x: 27, y: 12 }],
  });
  assert.equal(stay, null, '间距足够 ⇒ 站定不动（不发帧）');
});
