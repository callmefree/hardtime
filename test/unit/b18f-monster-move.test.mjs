// r362 Batch 18F（P0）：怪物「不叠格 / 不长途扑人 / 有牵引绳」回归钉。
//
// 背景（/workspace/.tmp/b18e/report.md）：18A 每点一簇 5 只之后，① `AGGRO_MAX_HOSTILE=2` 被 `aoi &&`
//   门控掉（官方点位图/实例图都 aoi=false ⇒ 死代码），5 只同时索敌；② 追击落点 = round(怪+单位向量×step)，
//   没有占用检查 ⇒ 5 只收敛到同一格（实测 (28,10)×3 + (29,10)×2）。
// 本文件钉五件事：
//   ① 占格表语义（owner 制：同格两只必须能被发现，且「自己的格子」不算被占）；
//   ② 贴身站定：从同一簇出发的 5 只在 (28.5,10.5) 周围**落在 5 个不同格**、且都在攻击圈内；
//   ③ 坏样本：关掉占格检查（每次新建空 claims）时同一条断言必须**红**；
//   ④ 追击不叠格 + 落点朝玩家；
//   ⑤ 仇恨消退回巢与游走节奏（batch34 起废除牵引绳硬脱战；官服节奏 8.4s / 2.24 格不变）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import {
  CellClaims, OFFICIAL_ATTACK_OFFSETS, beyondLeash, chaseCell, holdCell, patrolDelayMs, patrolStep, pickFreeCell,
} from '../../server/src/core/monster-move.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const MOVE_URL = pathToFileURL(path.join(ROOT, 'server/src/core/monster-move.ts')).href;

// 18E §1.1 实测的刷怪几何：5 只鼠人在 (27,9) 一带出生（18A 的簇内偏移，互不重叠）。
const CLUSTER = [{ x: 27, y: 9 }, { x: 26, y: 8 }, { x: 27, y: 8 }, { x: 28, y: 8 }, { x: 26, y: 9 }];
// 18E §1.1 实测的玩家落点（走到任务点 (29,11) 时服务端是浮点 28.5,10.5）。
const PLAYER = { x: 28.5, y: 10.5 };
const ATTACK_RANGE = 1.6;

const atkDist = (c) => Math.hypot(c.x - PLAYER.x, c.y - PLAYER.y);

test('b18f :: 占格表 owner 制：同格两只必须能被发现，自己的格子不算被占', () => {
  const claims = new CellClaims();
  assert.equal(claims.claim('s', 28, 10, 'M1'), true);
  assert.equal(claims.takenByOther('s', 28, 10, 'M2'), true, 'M2 必须发现 M1 占了这格');
  assert.equal(claims.takenByOther('s', 28, 10, 'M1'), false, 'M1 自己的格子不算被占（否则永远不动）');
  assert.equal(claims.claim('s', 28, 10, 'M2'), false, '已被 M1 占着的格不能被 M2 改写');
  assert.equal(claims.claim('s', 28, 10, 'M1'), true, '同一只重复占是幂等的');
  claims.release('s', 28, 10, 'M1');
  assert.equal(claims.takenByOther('s', 28, 10, 'M2'), false);
  // 不同 scope（场景）互不影响
  claims.claim('a', 1, 1, 'M1');
  assert.equal(claims.takenByOther('b', 1, 1, 'M2'), false);
});

test('b18f :: 官服 16 种偏移全部在 ±2 格内，且与 18E §2.2 的频次表逐项一致', () => {
  assert.equal(OFFICIAL_ATTACK_OFFSETS.length, 16);
  for (const [dx, dy] of OFFICIAL_ATTACK_OFFSETS) assert.ok(Math.abs(dx) <= 2 && Math.abs(dy) <= 2, `${dx},${dy}`);
  // 高频前 8（20261124-s1：641/589/544/523/489/474/452/448）
  assert.deepEqual(OFFICIAL_ATTACK_OFFSETS.slice(0, 8), [[1, 2], [-1, 2], [1, 0], [2, 0], [-1, 0], [1, 1], [0, 1], [0, 2]]);
  assert.equal(new Set(OFFICIAL_ATTACK_OFFSETS.map(([x, y]) => x + ',' + y)).size, 16, '偏移不得重复');
});

test('b18f :: 贴身站定：同一簇 5 只落在 5 个不同格、且都在攻击圈内（同格率 0%）', () => {
  const claims = new CellClaims();
  const placed = [];
  for (let i = 0; i < CLUSTER.length; i++) {
    const id = 'M' + (i + 1);
    const from = CLUSTER[i];
    // 模拟「已经走到攻击圈里」：先按追击走到贴身，再让位
    let cur = { ...from };
    for (let step = 0; step < 40 && Math.hypot(cur.x - PLAYER.x, cur.y - PLAYER.y) > ATTACK_RANGE; step += 1) {
      const nxt = chaseCell({ from: cur, player: PLAYER, stepLen: 2, claims, scope: 's', owner: id });
      if (!nxt) break;
      claims.release('s', cur.x, cur.y, id);
      cur = nxt;
      claims.claim('s', cur.x, cur.y, id);
    }
    const spot = holdCell({ from: cur, player: PLAYER, claims, scope: 's', owner: id, maxDist: ATTACK_RANGE });
    if (spot) {
      claims.release('s', cur.x, cur.y, id);
      cur = spot;
      claims.claim('s', cur.x, cur.y, id);
    }
    placed.push(cur);
  }
  const keys = placed.map((c) => c.x + ',' + c.y);
  assert.equal(new Set(keys).size, placed.length, '5 只必须各占一格：' + keys.join(' '));
  for (const c of placed) assert.ok(atkDist(c) <= ATTACK_RANGE + 1e-9, `(${c.x},${c.y}) 距玩家 ${atkDist(c).toFixed(2)} 超出攻击圈`);
  // 同格对数 = 0（18E §2.2 官服 0~3.5%）
  let pairs = 0;
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) if (keys[i] === keys[j]) pairs += 1;
  assert.equal(pairs, 0, '同格对数必须为 0');
});

test('b18f :: 坏样本：不做占格检查（每只都用空 claims）时，同一条「5 格各不相同」必须变红', () => {
  const placed = CLUSTER.map((from, i) => {
    const id = 'M' + (i + 1);
    // 故意每次新建 claims：等价于 18F 之前「没有占用检查」的旧行为
    const solo = new CellClaims();
    let cur = { ...from };
    for (let step = 0; step < 40 && Math.hypot(cur.x - PLAYER.x, cur.y - PLAYER.y) > ATTACK_RANGE; step += 1) {
      const nxt = chaseCell({ from: cur, player: PLAYER, stepLen: 2, claims: solo, scope: 's', owner: id });
      if (!nxt) break;
      cur = nxt;
    }
    return cur;
  });
  const keys = placed.map((c) => c.x + ',' + c.y);
  assert.notEqual(new Set(keys).size, placed.length, '坏样本必须真的叠格（否则这条断言是假的）：' + keys.join(' '));
  assert.ok(new Set(keys).size < placed.length);
});

test('b18f :: 追击：目标格被占时顺延到空格，且每步都在接近玩家', () => {
  const claims = new CellClaims();
  claims.claim('s', 28, 10, 'OTHER');
  const from = { x: 27, y: 9 };
  const spot = chaseCell({ from, player: PLAYER, stepLen: 2, claims, scope: 's', owner: 'M1' });
  assert.ok(spot, '必须能找到一个空格');
  assert.notDeepEqual(spot, { x: 28, y: 10 }, '被别的怪占着的格不能落');
  assert.equal(claims.takenByOther('s', spot.x, spot.y, 'M1'), false);
  assert.ok(Math.hypot(spot.x - PLAYER.x, spot.y - PLAYER.y) < Math.hypot(from.x - PLAYER.x, from.y - PLAYER.y), '必须朝玩家靠近');
  // 整圈被占时返回 null（宁可不动也不叠格）
  // 把 round(玩家)=28,10 周围 ±6 格全占满（pickFreeCell 的扫描半径只有 ±3，留余量避免边界漏格）
  const full = new CellClaims();
  for (let dy = -6; dy <= 6; dy += 1) for (let dx = -6; dx <= 6; dx += 1) full.claim('s', 28 + dx, 10 + dy, 'X' + dy + '_' + dx);
  assert.equal(chaseCell({ from, player: PLAYER, stepLen: 2, claims: full, scope: 's', owner: 'M1' }), null);
});

test('b18f :: pickFreeCell 优先级：期望格 > 离期望格最近 > 官服高频偏移 > 字典序', () => {
  const claims = new CellClaims();
  const player = { x: 28.5, y: 10.5 };
  // 期望格空着 ⇒ 直接用它
  assert.deepEqual(
    pickFreeCell({ want: { x: 28, y: 11 }, player, minDist: 0, maxDist: 1.6, claims, scope: 's', owner: 'M1' }),
    { x: 28, y: 11 },
  );
  // 期望格被占 ⇒ 顺延到最近的空格（且必须仍在环内）
  claims.claim('s', 28, 11, 'OTHER');
  const alt = pickFreeCell({ want: { x: 28, y: 11 }, player, minDist: 0, maxDist: 1.6, claims, scope: 's', owner: 'M1' });
  assert.notDeepEqual(alt, { x: 28, y: 11 });
  assert.ok(Math.hypot(alt.x - player.x, alt.y - player.y) <= 1.6 + 1e-9);
});

test('b18f :: 牵引绳已废除（batch34）：常量默认 0 且 sceneStep 不再按距离硬脱战', () => {
  const home = { x: 27, y: 9 };
  assert.equal(beyondLeash({ x: 33, y: 9 }, home, 6), false, '正好 6 格不脱战');
  assert.equal(beyondLeash({ x: 34, y: 9 }, home, 6), true, '7 格必须脱战');
  assert.equal(beyondLeash({ x: 27, y: 9 }, home, 6), false);
  // batch34 同步：常量保留仅为旧探针/部署 env 兼容，默认 0；脱战判定已改「仇恨消退→回巢」（见 batch34 测试）。
  const consts = read('server/src/core/combat-consts.ts');
  assert.match(consts, /const MONSTER_LEASH = Number\(process\.env\.MONSTER_LEASH \?\? 0\);/, 'leash 默认须为 0（已废除语义）');
  assert.match(consts, /MONSTER_LEASH,/, '仍保留 export 兼容旧探针');
  const idx = read('server/src/index.ts');
  assert.doesNotMatch(idx, /distHome > MONSTER_LEASH/, 'sceneStep 不得再有 6 格硬脱战');
});

test('b18f :: 游走节奏：间隔中位 ≈8s（官服 8.4s）、单步 1~3 格且众数 2（官服中位 2.24）', () => {
  // 确定性伪随机（线性同余），避免 Math.random 让断言抖动
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const delays = Array.from({ length: 2000 }, () => patrolDelayMs(rnd)).sort((a, b) => a - b);
  const med = delays[Math.floor(delays.length / 2)];
  assert.ok(med >= 7800 && med <= 8200, '间隔中位 ' + med + ' 应 ≈8000ms');
  assert.ok(delays[0] >= 6500 && delays[delays.length - 1] <= 9500, '间隔范围应落在官服 p25~p75 附近');
  const steps = Array.from({ length: 2000 }, () => patrolStep(rnd));
  assert.ok(steps.every((s) => s >= 1 && s <= 3), '单步 1~3 格');
  const counts = [0, 0, 0, 0];
  for (const s of steps) counts[s] += 1;
  assert.ok(counts[2] > counts[1] && counts[2] > counts[3], '众数必须是 2 格：' + JSON.stringify(counts));
});

test('b18f :: 接线：封顶不再被 aoi 门控、索敌半径对野外图统一 2.5（封顶口径见 b18l）', () => {
  const idx = read('server/src/index.ts');
  // ① 野外图口径包含官方点位图与官方实例图。
  //    r385 Batch 20L：副本/团本必须排除 —— 20A 起 f1001/fmj1001 也有 OFFICIAL_POINTS（Boss 点），
  //    旧式只按点位判会把副本当野外图，只有 2 只怪能 hostile，Boss 永远排队不出手（隔离服复现）。
  assert.match(idx, /const wildMap = !isCopyMap\(mapId\) && !fwIsTeamMap\(mapId\) && \(aoi \|\| officialMap \|\| !!OFFICIAL_POINTS\[mapId\]\?\.length\);/);
  // ② 封顶用 wildMap 门控（旧代码是 `hostile && aoi && !provoked`）。
  //    r367 Batch 18L：18F 的「provoked 整体豁免」已被 18I 诊断证伪（还手后 4 只同时出手 ⇒ lv1 被围死），
  //    现在的判定在 core/hostile-cap.ts 的 hostileAllowed（只有玩家当前目标可突破），本文件只钉
  //    「封顶仍由 wildMap 门控、仍然存在」这一层；细节断言见 test/unit/b18l.test.mjs。
  assert.match(idx, /if \(canHit && wildMap\) \{/, 'batch34：封顶只改 canHit（出手名额），不关仇恨');
  assert.doesNotMatch(idx, /if \(hostile && wildMap\) \{/, '旧「封顶关 hostile」已废除');
  assert.match(idx, /hostileAllowed\(\{ wildMap, used: nonFocusOf\(ownerCtx0\), isFocus, cap: AGGRO_MAX_HOSTILE \}\)/);
  // ②b 封顶豁免只认「被玩家打过」（provokedUntil），怪物自己出手不豁免
  assert.match(idx, /let provoked = \(m\.provokedUntil \?\? 0\) > now;/);
  assert.match(idx, /const hateActive = \(m\.hateUntil \?\? 0\) > now;/);
  assert.ok(!/hostile && aoi && !provoked/.test(idx), '旧门控必须已被替换');
  // ③ 索敌半径：野外图统一 min(aggroOf, AOI_AGGRO_R)
  assert.match(idx, /const chaseLimit = wildMap \? Math\.min\(aggroOf\(mdef\), AOI_AGGRO_R\) : aggroOf\(mdef\);/);
  assert.match(idx, /const aggroR = chaseLimit;/);
  // ④ batch34：仇恨消退回巢（无距离硬闸）—— 旧「distHome > MONSTER_LEASH || budgetOut || stuckOut」三件套必须消失
  assert.doesNotMatch(idx, /distHome > MONSTER_LEASH/);
  assert.doesNotMatch(idx, /budgetOut|stuckOut/);
  assert.match(idx, /const hateGone = !hateActive && !provoked;/);
  assert.match(idx, /if \(hateGone && distHome > PATROL_RADIUS/);
  assert.match(idx, /const returning = \(m\.leashUntil \?\? 0\) > now;/);
  // ⑤ batch34：追击预算脱战已废除（batch31 §4.2 怪可追 14 格）；chaseGain 字段保留但不再累计触发脱战
  assert.doesNotMatch(idx, /m\.chaseGain = \(m\.chaseGain \?\? 0\) \+ gain;/, '追击不得再累计预算');
  // ⑦ batch34：追不动不再脱战；回巢卡死另走 returnStuck 兜底瞬移（见 RETURN STUCK TELEPORT）
  assert.match(idx, /RETURN STUCK TELEPORT/);
  // ⑥ 追击/巡逻/站定都过占格检查
  assert.match(idx, /const spot = chaseCell\(\{/);
  assert.match(idx, /const spot = holdCell\(\{/);
  assert.match(idx, /const spot = pickFreeCell\(\{/);
  assert.ok(!/const nx = Math\.round\(m\.x \+ \(dx \/ dist\) \* step\);/.test(idx), '旧的裸 round() 追击落点必须已删除');
});

test('b18f :: 坏样本走真常量（batch34 同步）：MONSTER_LEASH=2 时旧「6 格不脱战」断言仍须变红（beyondLeash 纯函数未改）', async () => {
  const { execFileSync } = await import('node:child_process');
  const script = [
    'import { beyondLeash } from ' + JSON.stringify(MOVE_URL) + ';',
    'const leash = Number(process.env.MONSTER_LEASH); // batch34: beyondLeash 纯函数保留兼容，sceneStep 已不接入',
    'const ok = beyondLeash({ x: 33, y: 9 }, { x: 27, y: 9 }, leash) === false;',
    'console.log((ok ? "GREEN" : "RED") + " leash=" + leash);',
    'process.exit(ok ? 0 : 1);',
  ].join('\n');
  const run = (env) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, ...env }, encoding: 'utf8' }).trim() };
    } catch (e) {
      return { code: e.status ?? 1, out: String(e.stdout ?? '').trim() };
    }
  };
  const green = run({ MONSTER_LEASH: '6' });
  assert.equal(green.code, 0, green.out);
  assert.match(green.out, /^GREEN leash=6/);
  const red = run({ MONSTER_LEASH: '2' });
  assert.equal(red.code, 1, 'MONSTER_LEASH=2 时「6 格不脱战」必须变红（证明旧断言非假绿；新脱战口径见 batch34 测试）');
  assert.match(red.out, /^RED leash=2/);
});
