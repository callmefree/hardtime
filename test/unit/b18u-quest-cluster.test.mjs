// r369 Batch 18U（P0）：任务目标怪刷在**任务寻路点**（docmd）上的回归钉。
//
// 背景（用户 08:32 真机截图 + Muse 核代码）：主线 TM1001007「盗贼兄弟会」目标 Mb1001006×3，
//   TaskData.docmd = `killmonster,m1001,70,13`，玩家走到 (70,13) 一只盗贼都没有。
//   根因：15C 的 ensureQuestTargets 判据是「**全图任意位置**已有同 tid 的怪就不补刷」——
//   Mb1001006 在官方挂机点 (82,33) 有 5 只（距 23.3 格，屏外），于是 (70,13) 永远不补。
// 本文件钉五件事：
//   ① 屏内判据：docmd 点 6 格内没有任何目标 tid 点位 ⇒ 补一簇；屏内已有 ⇒ 不补（不发明重复点位）；
//   ② 坏样本：QUEST_VISIBLE_HALF 调到 1e9（≡ 15C 的「全图有就不补」）⇒ m1001 (70,13) 一簇都不补，
//      子进程真读 env，不是假装；
//   ③ 不动已对上官服的图：m1003/m1005 有官方实例表 ⇒ spawnForMap 把 op 清空 ⇒ 走不到补簇分支；
//   ④ 接线：spawnForMap 走 questClusterPoints、ensureQuestTargets 的判据改成「docmd 点屏内」；
//   ⑤ loops L12 必须先走到 docmd 点再断言屏内 ≥3（否则「在出生点打得到」会掩盖「按指引走过去看不到」）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { expandQuestClusters, killTidsOf, parseKillDocmd, questClustersFor } from '../../server/src/core/quest-spawn.ts';
import { expandOfficialPack } from '../../server/src/core/spawn-pack.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const QS_URL = pathToFileURL(path.join(ROOT, 'server/src/core/quest-spawn.ts')).href;
// 数据纪律：server/data 是 gitignored 的本地/线上表，CI 干净 checkout 没有它（同 b18a/b18d/b18k/b18l 的 HAS_DATA 口径）。
const HAS_DATA = existsSync(path.join(ROOT, 'server/data/spawns-official.json'));

/** m1001 官方推荐挂机点（TuiJianGuaJiData 100101..100106，tools/gen-points.mjs → official-points.json）。 */
const M1001_POINTS = [
  { tId: 'Mb1001001', x: 17, y: 26 },
  { tId: 'Mb1001002', x: 14, y: 9 },
  { tId: 'Mb1001003', x: 27, y: 9 },
  { tId: 'Mb1001004', x: 40, y: 10 },
  { tId: 'Mb1001005', x: 52, y: 7 },
  { tId: 'Mb1001006', x: 82, y: 33 },
];
/** TaskData 里 m1001 的击杀任务（docmd 逐字取自表）。 */
const M1001_TASKS = [
  { id: 'TM1001002', cond: 'F_KillMonsterByTid', pars: 'Mb1001003,3', docmd: 'killmonster,m1001,29,11' },
  { id: 'TM1001004', cond: 'F_KillMonRandomByTid', pars: 'Mb1001001#Mb1001002,3,1', docmd: 'killmonster,m1001,18,11' },
  { id: 'TM1001005', cond: 'F_KillMonsterByTid', pars: 'Mb1001004,3', docmd: 'killmonster,m1001,41,12' },
  { id: 'TM1001006', cond: 'F_KillMonsterByTid', pars: 'Mb1001005,3', docmd: 'killmonster,m1001,51,9' },
  { id: 'TM1001007', cond: 'F_KillMonRandomByTid', pars: 'Mb1001006,3,1', docmd: 'killmonster,m1001,70,13' },
  { id: 'TM1001008', cond: 'F_KillMonRandomByTid', pars: 'Mb1001001#Mb1001002,3,1', docmd: 'killmonster,m1001,20,23' },
  { id: 'TM1001009', cond: 'F_KillMonsterByTid', pars: 'Mb1001006,3,1', docmd: 'killmonster,m1001,60,38' },
  { id: 'TM1001011', cond: 'F_KillMonsterByTid', pars: 'Mb1001007,1', docmd: 'killmonster,m1001,84,34' },
];
/** 真机可视范围（core/combat-consts.ts：±5.5 格横 / ±6.5 格纵）。 */
const onScreen = (list, px, py) => list.filter((m) => Math.abs(m.x - px) <= 5.5 && Math.abs(m.y - py) <= 6.5);

test('b18u :: docmd 解析只认 killmonster,<map>,<x>,<y>（其它形态一律 null）', () => {
  assert.deepEqual(parseKillDocmd('killmonster,m1001,70,13'), { mapId: 'm1001', x: 70, y: 13 });
  assert.deepEqual(parseKillDocmd(' killmonster,m1009,100,211 '), { mapId: 'm1009', x: 100, y: 211 });
  for (const bad of ['', 'mainbottom,0,0', 'killmonster,m1001,70', 'killmonster,,1,2', 'killmonster,m1001,a,b']) {
    assert.equal(parseKillDocmd(bad), null, bad);
  }
});

test('b18u :: 击杀条件只认 F_KillMonsterByTid / F_KillMonRandomByTid，多目标按 # 拆', () => {
  assert.deepEqual(killTidsOf('F_KillMonsterByTid', 'Mb1001007,1'), ['Mb1001007']);
  assert.deepEqual(killTidsOf('F_KillMonRandomByTid', 'Mb1001001#Mb1001002,3,1'), ['Mb1001001', 'Mb1001002']);
  assert.deepEqual(killTidsOf('F_KillMonsterSType', '103,200'), []);
  assert.deepEqual(killTidsOf('F_SubmitItem', 'I0010005,1'), []);
});

test('b18u :: m1001 只补 (70,13)/(60,38)/(84,34) 三处，群狼点与鼠人点不动', () => {
  const cl = questClustersFor('m1001', M1001_POINTS, M1001_TASKS);
  const at = cl.map((c) => c.x + ',' + c.y).sort();
  assert.deepEqual(at, ['60,38', '70,13', '84,34']);
  const thief = cl.find((c) => c.x === 70 && c.y === 13);
  assert.deepEqual(thief.tids, ['Mb1001006'], '盗贼兄弟会补的就是 Mb1001006');
  assert.equal(thief.taskId, 'TM1001007');
  // 群狼点 (18,11)：Mb1001002 在 (14,9) 距 4.47 格 ⇒ 屏内能打，不补（18A 的簇保持原样）
  assert.ok(!cl.some((c) => c.x === 18 && c.y === 11));
  // 鼠人点 (29,11)：Mb1001003 在 (27,9) 距 2.83 格 ⇒ 不补
  assert.ok(!cl.some((c) => c.x === 29 && c.y === 11));
  // 挂机点 (82,33) 自己不是任何 docmd 点 ⇒ 永远不会被当成补簇中心
  assert.ok(!cl.some((c) => c.x === 82 && c.y === 33));
});

test('b18u :: 补簇展开 = 每簇 OFFICIAL_PACK 只，且 (70,13) 屏内 ≥3', () => {
  const cl = questClustersFor('m1001', M1001_POINTS, M1001_TASKS);
  const pts = expandQuestClusters(cl, { pack: 5, clearance: 7, spawnX: 50, spawnY: 29, respawnSec: 6 });
  // 三处 docmd 各补一簇：Mb1001006 @(70,13) + Mb1001006 @(60,38) + Mb1001007 @(84,34) = 15 只
  assert.equal(pts.length, 15, '每簇 OFFICIAL_PACK=5 只');
  const thief = pts.filter((p) => p.tId === 'Mb1001006');
  assert.equal(thief.length, 10, '(70,13) 与 (60,38) 各 5 只');
  const here = onScreen(thief, 70, 13);
  assert.ok(here.length >= 3, '(70,13) 屏内 ' + here.length + ' 只');
  for (const p of pts) assert.equal(p.respawnSec, 6);
  // 簇内不重叠（否则 5 只挤一格，18A 的同一条不变式）
  const key = (p) => p.x + ',' + p.y;
  assert.equal(new Set(pts.map(key)).size, pts.length);
  // 与挂机点那一簇不冲突：原 30 只 + 补 15 只 = 45 只，且坐标互不相同
  const base = expandOfficialPack(M1001_POINTS, { pack: 5, clearance: 7, spawnX: 50, spawnY: 29, respawnSec: 6 });
  const all = base.concat(pts).map(key);
  assert.equal(all.length, 45);
  assert.equal(new Set(all).size, 45, '补簇与挂机点簇不得同格');
});

test('b18u :: 坏样本：QUEST_VISIBLE_HALF=1e9（≡15C 旧判据）⇒ (70,13) 一簇都不补', () => {
  const probe = [
    "const { questClustersFor } = await import(" + JSON.stringify(QS_URL) + ");",
    'const points = ' + JSON.stringify(M1001_POINTS) + ';',
    'const tasks = ' + JSON.stringify(M1001_TASKS) + ';',
    "const cl = questClustersFor('m1001', points, tasks);",
    "console.log('n=' + cl.length + ' at=' + cl.map((c) => c.x + ',' + c.y).join(';'));",
    'process.exit(cl.some((c) => c.x === 70 && c.y === 13) ? 0 : 1);',
  ].join('\n');
  const run = (half) => {
    const env = { ...process.env };
    if (half === null) delete env.QUEST_VISIBLE_HALF; else env.QUEST_VISIBLE_HALF = String(half);
    try {
      return { code: 0, out: execFileSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', probe], {
        cwd: ROOT, env, encoding: 'utf8',
      }) };
    } catch (e) { return { code: e.status ?? 1, out: String(e.stdout ?? '') + String(e.stderr ?? '') }; }
  };
  const ok = run(null);
  assert.equal(ok.code, 0, '默认判据必须补 (70,13)：' + ok.out.trim());
  assert.match(ok.out, /n=3 at=/);
  const bad = run(1e9);
  assert.equal(bad.code, 1, 'QUEST_VISIBLE_HALF=1e9 必须不补 (70,13)（旧判据的坏样本）：' + bad.out.trim());
  // 半屏判据放到无穷 ⇒ 只剩「全图一个点位都没有」的 Mb1001007 还会补（15C 也只修得了这种），
  //   而「挂机点有 5 只、任务点没有」的 Mb1001006 两处全部消失 —— 正是用户遇到的那一类。
  assert.ok(bad.out.includes('n=1 at=84,34'), '坏样本只剩 (84,34) 一簇：' + bad.out.trim());
  assert.ok(!bad.out.includes('70,13'), '坏样本里 (70,13) 不得被补：' + bad.out.trim());
});

test('b18u :: 官方实例表图（m1003/m1005）不被补簇（op 已被 officialInstances 清空）', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const so = await import('../../server/src/core/spawn-official.ts');
  for (const mid of ['m1003', 'm1005']) {
    assert.ok((so.OFFICIAL_SPAWNS.instances[mid] ?? []).length > 0, mid + ' 官方实例表为空（缺 server/data）');
    // 与 index.ts 同一判据：instances 非空 ⇒ officialInstances=true ⇒ op=[] ⇒ 进不了补簇分支
    const op = (so.OFFICIAL_SPAWNS.instances[mid] ?? []).length ? [] : (so.OFFICIAL_POINTS[mid] ?? []);
    assert.equal(op.length, 0, mid + ' 仍会走官方推荐点位分支');
  }
});

test('b18u :: 接线：spawnForMap 调 questClusterPoints；ensureQuestTargets 判据按 docmd 屏内', () => {
  const idx = read('server/src/index.ts');
  // ① 进图批：官方点位展开之后再追加任务簇
  assert.match(idx, /const extra = questClusterPoints\(mid, pts, kept, clear, sx, sy\);/);
  assert.match(idx, /ctx\.log\('QUEST CLUSTERS ' \+ mid/);
  // ② 旧判据（全图任意位置有同 tid 就不补）必须彻底消失
  assert.ok(!idx.includes('if ([...ctx.monsters.values()].some((mm) => String(mm.tId) === tid)) continue;'),
    '15C 的「全图有就不补」判据仍在');
  // ③ 新判据：按 docmd 点 + QUEST_VISIBLE_HALF
  assert.match(idx, /Math\.hypot\(mm\.x - x, mm\.y - y\) <= QUEST_VISIBLE_HALF/);
  // ④ 补刷按 18A 一簇（不再单只）且重生沿用官方节奏
  assert.match(idx, /pack: OFFICIAL_PACK, respawnSec: OFFICIAL_RESPAWN_SEC,/);
  assert.match(idx, /homeX: pt\.x, homeY: pt\.y/);
  // ⑤ 占格：簇内落点冲突时顺延（18F/18L 同一套 CellClaims）
  assert.match(idx, /if \(!claims\.claim\(scope, pt\.x, pt\.y, id\)\)/);
});

test('b18u :: loops L12 先走到 docmd 寻路点再断言屏内够打（否则假绿）', () => {
  const l12 = read('tools/loops/scenarios/l12-mainline.mjs');
  // r383 Batch 20B：阈值不再是写死的 3，而是「本环需要几只」（上限 3）——
  //   精英/悬赏/BOSS 按官服同帧恒 1 只（monster-class.ts），写死 3 会逼服务端把卡雷厄（Mb1001007，精英）刷成一群。
  assert.match(l12, /const want = Math\.max\(1, Math\.min\(Number\(need\) \|\| 1, 3\)\);/);
  assert.match(l12, /后屏内可见目标怪 ≥' \+ want \+/);
  assert.match(l12, /killmonster,\(\[\^,\]\+\),\(-\?\\d\+\),\(-\?\\d\+\)/, 'L12 必须从 TaskData.docmd 取寻路点');
  assert.match(l12, /await c\.send\(13, \{ id: pid, mapId: MAP, points:/, 'L12 必须真的走到寻路点（C2S_13）');
  // 坏样本反证：把「屏内 ≥3」判据写坏（阈值改 0 或去掉坐标过滤）必须让这条断言失去意义 ⇒ 这里钉住坐标过滤存在
  assert.match(l12, /Math\.abs\(Number\(m\.x\) - qx\) <= 5\.5 && Math\.abs\(Number\(m\.y\) - qy\) <= 6\.5/);
});
