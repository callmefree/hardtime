// r385 20J：任务进度**显示口径**回归钉（服务端单槽 + 客户端真实 JS 渲染）。
//
// 用户真机（20J 截图）：主线 TM1001004「林中的群狼」显示「获得硬狼肉 0,2/3」，玩家读成 0.2/3；
//   第 3 只时「0,3/3」即完成，读成 0.3/3。根因：服务端按 tid 分槽 count=[0,2]，
//   客户端 TaskManager.getTaskText 把整个 count 数组当 %s ⇒ String([0,2])="0,2"。
//
// 本文件钉五件事：
//   ① 真实客户端 JS（client-hot/TaskManager.ts 原文）在 count=[1] 时渲染出「…1…/3」样式；
//   ② 坏样本 count=[0,2] 复现「0,2/3」，且与好样本不同（证明口径断言有效，不是恒真）；
//   ③ 服务端真代码（goalOf + advanceTaskCount）跑完 TM1001004 的 3 杀：单槽 1→2→3、第 3 杀置 COMPLETE；
//   ④ 旧档迁移：存档里被写坏的 [0,2] 下一杀折成 3（不丢进度、不回到 1）；
//   ⑤ 全表（有 server/data 时）：全部 F_KillMon*/Random 任务跑满 need 杀后只有 1 槽，渲染 == desc.replace('%s', need)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadClientTaskText, hasClientHot, ROOT } from '../../tools/lib/client-tasktext.mjs';
import { advanceTaskCount, goalOf, taskCountOf } from '../../server/src/modules/shared/task/tasks.ts';

// client-hot/ 是 .gitignore 目录：CI 干净 checkout 没有 ⇒ 只跳过「真实 JS 渲染」那几条，服务端口径照跑。
const HAS_CLIENT = hasClientHot();
const client = HAS_CLIENT ? loadClientTaskText() : null;
/** 真实 TaskData 行（缺 server/data 时用逐字抄下来的本地副本，CI 也能跑）。 */
const TASKFILE = path.join(ROOT, 'server/data/config/TaskData.txt');
const HAS_DATA = existsSync(TASKFILE);
function readTaskRows() {
  const lines = readFileSync(TASKFILE, 'utf8').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const cols = lines[0].split('`');
  const out = [];
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('`');
    const row = {};
    cols.forEach((k, j) => { row[k] = c[j] ?? ''; });
    if (row.id) out.push(row);
  }
  return out;
}
/** TM1001004 行（TaskData.txt:51 逐字）：desc 带 <color> 包裹的 %s，pars 两个 tid 任杀。 */
const TM1001004 = {
  id: 'TM1001004', type: 1, finishCondition: 'F_KillMonRandomByTid',
  desc: '获得硬狼肉<color=#FF7878>%s</color>/3',
  completeDesc: '<color=#2EEF15>获得硬狼肉3/3</color>',
  finishConditionPars: 'Mb1001001#Mb1001002,3,1',
};
const CFG = (row) => ({ ...row, finishConditionPars: String(row.finishConditionPars).split(',') });
/** 服务端 goalOf 吃的是「逗号拼接串」的 TaskDef 形；客户端吃的是 ConfigManager 拆好的数组。 */
const serverGoal = (row) => goalOf({ finishCondition: row.finishCondition, finishConditionPars: String(row.finishConditionPars) });

test('20J :: 真实客户端 JS：count=[1] 渲染「1/3」样式，坏样本 [0,2] 复现截图「0,2/3」', { skip: !HAS_CLIENT && 'no client-hot' }, () => {
  const cfg = CFG(TM1001004);
  assert.equal(client.render(cfg, 1, [1]), '获得硬狼肉<color=#FF7878>1</color>/3');
  assert.equal(client.render(cfg, 1, [2]), '获得硬狼肉<color=#FF7878>2</color>/3');
  assert.equal(client.render(cfg, 1, [3]), '获得硬狼肉<color=#FF7878>3</color>/3');
  // 旧服务端形状（按 tid 分槽）：客户端把整个数组 String() 进 %s —— 正是玩家看到的 0,2。
  const bad = client.render(cfg, 1, [0, 2]);
  assert.equal(bad, '获得硬狼肉<color=#FF7878>0,2</color>/3');
  assert.notEqual(bad, client.render(cfg, 1, [2]));
});

test('20J :: 服务端真代码跑 TM1001004 三杀：单槽 1→2→3，第 3 杀置 COMPLETE', () => {
  const goal = serverGoal(TM1001004);
  assert.equal(goal.kind, 'kill');
  assert.deepEqual(goal.tids, ['Mb1001001', 'Mb1001002']);
  assert.equal(goal.need, 3);
  assert.equal(goal.per, 1, 'pars 第 3 段（=1）是按次计点，不是分槽');
  const t = { count: [0], status: 1 };
  const seen = [];
  for (const tid of ['Mb1001002', 'Mb1001001', 'Mb1001002']) { // 任一只都算，交替杀也要单槽递增
    assert.ok(goal.tids.includes(tid));
    const next = advanceTaskCount(t, goal);
    assert.equal(t.count.length, 1, 'count 必须是单槽（' + tid + '）');
    // 进度文案只看 status=1 的那一支：status=2 客户端立刻切 completeDesc（绿的「获得硬狼肉3/3」），
    //   所以玩家看到的是 0,2/3 → 杀第 3 只直接「完成」，才被理解成「0.3 就完成」。
    if (client) seen.push(client.render(CFG(TM1001004), 1, t.count));
    if (next >= goal.need) t.status = 2;
  }
  if (client) {
    assert.deepEqual(seen, [
      '获得硬狼肉<color=#FF7878>1</color>/3',
      '获得硬狼肉<color=#FF7878>2</color>/3',
      '获得硬狼肉<color=#FF7878>3</color>/3',
    ]);
  }
  assert.equal(t.count[0], goal.need, '满进度的 count 夹在 need');
  assert.equal(t.status, 2, '第 3 杀才置可提交');
  assert.equal(advanceTaskCount(t, goal), null, '已满且可提交后不再回包');
  assert.deepEqual(t.count, [3], '满进度后 count 不涨');
});

test('20J :: 旧档迁移：被写坏的 [0,2] 下一杀折成 3（不丢进度、不回落 1）', () => {
  const goal = serverGoal(TM1001004);
  assert.equal(taskCountOf([0, 2]), 2, '多槽按总和折算');
  assert.equal(taskCountOf(null), 0);
  assert.equal(taskCountOf(['1', 2]), 3, '字符串槽也能折');
  const legacy = { count: [0, 2], status: 1 };
  assert.equal(advanceTaskCount(legacy, goal), 3);
  assert.deepEqual(legacy.count, [3]);
  // 单 tid 任务与 kill-filter（TH002 类）同样走单槽
  const single = serverGoal({ finishCondition: 'F_KillMonsterByTid', finishConditionPars: 'Mb1001003,3' });
  const s = { count: [0], status: 1 };
  assert.equal(advanceTaskCount(s, single), 1);
  assert.deepEqual(s.count, [1]);
  const filter = serverGoal({ finishCondition: 'F_KillMonsterByQuality', finishConditionPars: '0,1200' });
  const f = { count: [0], status: 1 };
  assert.equal(advanceTaskCount(f, filter), 1);
  assert.deepEqual(f.count, [1]);
});

test('20J :: pars 第 3 段 = 每次计点（缺省 1；非 1 按 1 兜底并夹到 need）', () => {
  assert.equal(serverGoal({ finishCondition: 'F_KillMonRandomByTid', finishConditionPars: 'Mb1#Mb2,3' }).per, 1);
  assert.equal(serverGoal({ finishCondition: 'F_KillMonsterByTid', finishConditionPars: 'Mb1,3,1' }).per, 1);
  // 合成行（表里没有）：per=2 时 2 杀满 3 点，且第 3 杀后仍夹在 need。
  const two = serverGoal({ finishCondition: 'F_KillMonRandomByTid', finishConditionPars: 'Mb1#Mb2,3,2' });
  const t = { count: [0], status: 1 };
  assert.equal(advanceTaskCount(t, two), 2);
  assert.equal(advanceTaskCount(t, two), 3);
  assert.deepEqual(t.count, [3]);
  // 非法第 3 段（'x' / '0'）一律回落 1，不产生 NaN 槽位。
  for (const bad of ['x', '0']) {
    const g = serverGoal({ finishCondition: 'F_KillMonRandomByTid', finishConditionPars: 'Mb1,3,' + bad });
    assert.equal(g.per, 1, 'bad third=' + bad);
    assert.ok(Number.isFinite(g.need));
  }
});

test('20J :: 全表击杀任务：跑满 need 杀只剩 1 槽，渲染 == desc 里的 need', { skip: !HAS_DATA && 'no server/data' }, () => {
  const rows = readTaskRows().filter((r) => r.finishCondition === 'F_KillMonsterByTid' || r.finishCondition === 'F_KillMonRandomByTid');
  assert.ok(rows.length >= 600, 'TaskData 击杀任务应 >=600 行，实得 ' + rows.length);
  const fails = [];
  for (const row of rows) {
    const goal = serverGoal(row);
    const third = String(row.finishConditionPars).split(',')[2];
    if (third && Number(third) !== 1) fails.push(row.id + ' pars 第 3 段=' + third);
    if (goal.kind !== 'kill' || !goal.tids.length) { fails.push(row.id + ' goalOf=' + JSON.stringify(goal)); continue; }
    const t = { count: [0], status: 1 };
    for (let k = 0; k < goal.need; k++) advanceTaskCount(t, goal);
    if (t.count.length !== 1) fails.push(row.id + ' count 有 ' + t.count.length + ' 槽 ' + JSON.stringify(t.count));
    if (t.count[0] !== goal.need) fails.push(row.id + ' 进度=' + t.count[0] + '/' + goal.need);
    if (!client || (String(row.desc).match(/%/g) || []).length !== 1) continue;
    const got = client.render({ ...row, type: Number(row.type) || 1, finishConditionPars: String(row.finishConditionPars).split(',') }, 1, t.count);
    const want = String(row.desc).replace('%s', String(goal.need));
    if (got !== want) fails.push(row.id + ' 渲染「' + got + '」≠「' + want + '」');
  }
  assert.deepEqual(fails.slice(0, 10), [], '全表扫描红 ' + fails.length + ' 项');
});
