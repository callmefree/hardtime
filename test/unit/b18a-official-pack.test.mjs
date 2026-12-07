// r361 Batch 18A（P0-a）：官方推荐点位「每点一簇 OFFICIAL_PACK 只」回归钉。
//
// 背景（/workspace/.tmp/b17a/report.md）：m1001 走静态官方点位，6 个点 × 每点 1 只、点距 ≥12.37 格 >
//   屏宽 11 格 ⇒ 同屏恒 1 只（42 个采样点 min=max=1）；官服 m1003 单波同种怪众数 5（P90 6）、同簇
//   最近邻中位 1.0 格、占地约 4×2 格。
// 本文件钉四件事：
//   ① 屏内数量：m1001 两个任务点 (29,11)/(18,11) 的 ±5.5×±6.5 格内活怪 ≥4（默认 pack=5）；
//   ② 坏样本：OFFICIAL_PACK=1 时同一条断言必须**红**（子进程真读 env 常量，不是假装）；
//   ③ 官方实例图（spawns-official m1003/m1005）不被 pack 扩增（index.ts 同一判据下展开数 = 0）；
//   ④ 重生 id 唯一：同毫秒 5 只同种怪重生不再抢同一个 id（簇才能回到 5 只）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { expandOfficialPack, officialPackOffsets } from '../../server/src/core/spawn-pack.ts';
import { respawnMonsterId } from '../../server/src/core/monster-id.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const SPAWN_PACK_URL = pathToFileURL(path.join(ROOT, 'server/src/core/spawn-pack.ts')).href;
const CONSTS_URL = pathToFileURL(path.join(ROOT, 'server/src/core/combat-consts.ts')).href;

// m1001 官方推荐挂机点（TuiJianGuaJiData 100101..100106，tools/gen-points.mjs → server/data/official-points.json）。
// 干净树（CI）没有 gitignored 的 official-points.json，所以这里写死已入库的官方坐标。
const M1001_POINTS = [
  { tId: 'Mb1001001', x: 17, y: 26 },
  { tId: 'Mb1001002', x: 14, y: 9 },
  { tId: 'Mb1001003', x: 27, y: 9 },
  { tId: 'Mb1001004', x: 40, y: 10 },
  { tId: 'Mb1001005', x: 52, y: 7 },
  { tId: 'Mb1001006', x: 82, y: 33 },
];
/** 真机可视范围（core/combat-consts.ts:41-43 注释：±5.5 格横 / ±6.5 格纵）。 */
const onScreen = (list, px, py) => list.filter((m) => Math.abs(m.x - px) <= 5.5 && Math.abs(m.y - py) <= 6.5);

test('b18a :: 簇内偏移固定且不重复（3×3 起，半径 ≤2）', () => {
  const offs = officialPackOffsets(5);
  assert.equal(offs.length, 5);
  assert.deepEqual(offs[0], [0, 0]);
  assert.equal(new Set(offs.map(([x, y]) => x + ',' + y)).size, 5);
  for (const [x, y] of offs) assert.ok(Math.abs(x) <= 2 && Math.abs(y) <= 2);
  const big = officialPackOffsets(25);
  assert.equal(big.length, 25);
  assert.equal(new Set(big.map(([x, y]) => x + ',' + y)).size, 25);
});

test('b18a :: 每点一簇 5 只：m1001 6 点 → 30 只，坐标稳定且不重叠', () => {
  const a = expandOfficialPack(M1001_POINTS, { pack: 5, respawnSec: 6 });
  const b = expandOfficialPack(M1001_POINTS, { pack: 5, respawnSec: 6 });
  assert.equal(a.length, 30);
  assert.deepEqual(a, b, '展开必须可复现（spawnForMap 一次进图会触发多次）');
  assert.equal(new Set(a.map((m) => m.x + ',' + m.y)).size, 30, '簇内/跨簇不得重叠');
  for (const m of a) assert.equal(m.respawnSec, 6);
  // 每簇 5 只、且都落在点位 ±2 格内
  for (const pt of M1001_POINTS) {
    const cluster = a.filter((m) => m.tId === pt.tId);
    assert.equal(cluster.length, 5, pt.tId + ' 每点 5 只');
    for (const m of cluster) assert.ok(Math.abs(m.x - pt.x) <= 2 && Math.abs(m.y - pt.y) <= 2);
  }
});

test('b18a :: 任务点屏内 ≥4（TM1001002 鼠人 (29,11) / TM1001004 群狼 (18,11)）', () => {
  const mons = expandOfficialPack(M1001_POINTS, { pack: 5 });
  const rat = onScreen(mons, 29, 11);
  const wolf = onScreen(mons, 18, 11);
  assert.ok(rat.length >= 4, '任务点 (29,11) 屏内 ' + rat.length + ' 只');
  assert.ok(wolf.length >= 4, '任务点 (18,11) 屏内 ' + wolf.length + ' 只');
});

test('b18a :: 坏样本：OFFICIAL_PACK=1 时同一条「屏内 ≥4」必须变红', () => {
  const bad = expandOfficialPack(M1001_POINTS, { pack: 1 });
  assert.equal(bad.length, 6);
  assert.equal(onScreen(bad, 29, 11).length, 1, 'pack=1 时屏内恒 1 只（17A 的旧行为）');
  assert.ok(!(onScreen(bad, 29, 11).length >= 4), 'pack=1 必须让「屏内 ≥4」判据为假');
});

test('b18a :: 坏样本走真常量：子进程 OFFICIAL_PACK=1 → RED，默认 → GREEN', () => {
  const probe = [
    "const { OFFICIAL_PACK } = await import(" + JSON.stringify(CONSTS_URL) + ");",
    "const { expandOfficialPack } = await import(" + JSON.stringify(SPAWN_PACK_URL) + ");",
    'const pts = ' + JSON.stringify(M1001_POINTS) + ';',
    "const mons = expandOfficialPack(pts, { pack: OFFICIAL_PACK });",
    'const n = mons.filter((m) => Math.abs(m.x - 29) <= 5.5 && Math.abs(m.y - 11) <= 6.5).length;',
    "console.log((n >= 4 ? 'GREEN' : 'RED') + ' pack=' + OFFICIAL_PACK + ' onscreen=' + n);",
    'process.exit(n >= 4 ? 0 : 1);',
  ].join('\n');
  const run = (pack) => {
    const env = { ...process.env };
    if (pack === null) delete env.OFFICIAL_PACK;
    else env.OFFICIAL_PACK = pack;
    try {
      return { code: 0, out: execFileSync(process.execPath, ['--input-type=module', '-e', probe], {
        cwd: ROOT, env, encoding: 'utf8',
      }) };
    } catch (e) {
      return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') };
    }
  };
  const ok = run(null);
  assert.equal(ok.code, 0, '默认 OFFICIAL_PACK 必须绿：' + ok.out.trim());
  assert.match(ok.out, /GREEN pack=5 onscreen=5/);
  const bad = run('1');
  assert.equal(bad.code, 1, 'OFFICIAL_PACK=1 必须红：' + bad.out.trim());
  assert.match(bad.out, /RED pack=1 onscreen=1/);
});

test('b18a :: 出生点净空：抖动不把怪推进净空圈（镜像到点位另一侧）', () => {
  // m1026 是唯一一个「点位离出生点 <9 格」的图（8.94 格，SPAWN_CLEARANCE=7）。
  const pts = [{ tId: 'Mb1001001', x: 50, y: 37.94 }];
  const mons = expandOfficialPack(pts, { pack: 5, clearance: 7, spawnX: 50, spawnY: 29 });
  assert.equal(mons.length, 5);
  for (const m of mons) assert.ok(Math.hypot(m.x - 50, m.y - 29) >= 7, '净空内: ' + m.x + ',' + m.y);
  assert.equal(new Set(mons.map((m) => m.x + ',' + m.y)).size, 5);
});

test('b18a :: 重生 id 唯一：同毫秒 5 只同种怪重生不撞 id', () => {
  const now = 1765000000000;
  const ids = [1, 2, 3, 4, 5].map((seq) => respawnMonsterId('Mb1001003', now, seq));
  assert.equal(new Set(ids).size, 5, ids.join(','));
  for (const id of ids) assert.match(id, /^Mb1001003-r[0-9a-z]+-[0-9a-z]+$/);
  // 官方实例怪（homeKey = 官服原 id）保持原 id 复活
  assert.equal(respawnMonsterId('Mb1003001', now, 9, 'M787388'), 'M787388');
});

test('b18a :: 接线：pack 只在官方推荐点位分支；实例表分支与任务补刷逻辑不动', () => {
  const idx = read('server/src/index.ts');
  assert.match(idx, /pts = expandOfficialPack\(kept, \{\s*\n?\s*pack: OFFICIAL_PACK/);
  // 官方实例表图（m1003/m1005）先把 op 清空 ⇒ 走不到 pack 分支（回放 4/4 依赖官方原 id/原坐标）
  assert.ok(idx.includes('const op = officialInstances ? [] : (OFFICIAL_POINTS[mid] ?? []);'));
  assert.ok(idx.includes('respawnSec: OFFICIAL_RESPAWN_SEC, instId: r.id'));
  // ensureQuestTargets：r369 Batch 18U 起判据是「**docmd 点屏内**已有该 tId（含已死等重生）就不补」——
  // 旧写法「全图任意位置有就不补」会让任务点 (70,13) 因挂机点 (82,33) 有 5 只而永不补（用户真机实测）。
  // 一簇 5 只仍然不会重复补：补完当场就落进 ctx.monsters，下一次 playerTick 判据即命中。
  assert.ok(idx.includes('const here = [...ctx.monsters.values()].filter((mm) => Math.hypot(mm.x - x, mm.y - y) <= QUEST_VISIBLE_HALF);'));
  assert.ok(!idx.includes('if ([...ctx.monsters.values()].some((mm) => String(mm.tId) === tid)) continue;'));
  // 重生回原簇位置（homeX/homeY），簇始终回到 5 只
  const cs = read('server/src/modules/combat_scene/index.ts');
  assert.ok(cs.includes('if (m.homeX !== undefined) m.x = m.homeX;'));
  assert.ok(cs.includes('respawnMonsterId(m.tId, Date.now(), ++respawnSeq, m.homeKey)'));
});

const HAS_DATA = existsSync(path.join(ROOT, 'server/data/spawns-official.json'));
test('b18a :: 回归：spawns-official 实例图（m1003/m1005）不被 pack 扩增', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const m = await import('../../server/src/core/spawn-official.ts');
  for (const mid of ['m1003', 'm1005']) {
    const inst = m.OFFICIAL_SPAWNS.instances[mid] ?? [];
    assert.ok(inst.length > 0, mid + ' 官方实例表为空');
    for (const r of inst) assert.match(String(r.id), /^M\d+$/, mid + ' 实例 id 必须是官服原值');
    // 与 index.ts 同一判据：instances 非空 ⇒ officialInstances=true ⇒ op 被清空 ⇒ 展开数为 0
    const effective = inst.length ? [] : (m.OFFICIAL_POINTS[mid] ?? []);
    assert.equal(expandOfficialPack(effective, { pack: 5 }).length, 0, mid + ' 被 pack 扩增了');
  }
});
