#!/usr/bin/env node
// r385 20J 门禁：任务进度**显示口径**（「0,2/3」→「2/3」）与进度推进的单槽不变量。
//
// 背景（用户真机截图 20J）：主线 TM1001004「林中的群狼」显示「获得硬狼肉 0,2/3」，
//   玩家读成 0.2/3；第 3 只时显示「0,3/3」即完成，读成 0.3/3。
//   根因：服务端把多 tid 任务（Mb1001001#Mb1001002）的进度按 tid 分槽写成 count=[0,2]，
//   客户端 TaskManager.getTaskText 把**整个 count 数组**当 %s 的实参 ⇒ String([0,2]) = "0,2"。
//   官服 1550 帧 S2C_423 全部 {it1:0}（单槽），客户端 addTaskById 也建 count=[0]。
//
// 判据（任一不满足退出码 1）：
//   ① 源码形状：接任务只建 1 槽；击杀推进走 advanceTaskCount（单槽写回）；423 只推 {it1:0}。
//   ② 真实客户端 JS 渲染：count=[1] 必须渲染成 desc 的「1」样式；坏样本 count=[0,2] 必须渲染成「0,2」
//      ——后者用来证明「旧形状若回来，本门禁必红」（不是断言坏样本正确，而是断言它≠好样本）。
//   ③ 全表（有 server/data 时）：355+269 条击杀任务的 pars 第 3 段恒 1；按 need 次击杀模拟后 count 只剩 1 槽，
//      且渲染文本 == desc.replace('%s', need)。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { loadClientTaskText, formatStr, hasClientHot, ROOT } from './lib/client-tasktext.mjs';
import { advanceTaskCount, goalOf } from '../server/src/modules/shared/task/tasks.ts';

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); };
const src = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

// —— ① 源码形状 ——
const TASK_SRC = src('server/src/modules/task/index.ts');
const COMBAT_SRC = src('server/src/modules/combat_scene/index.ts');
const TASKS_SRC = src('server/src/modules/shared/task/tasks.ts');
const LOGIN_SRC = src('server/src/modules/shared/auth/loginbatch.ts');
const need1 = 'const t: TaskState = { id, status: TASK_ACCEPTED, count: [0] };';
ok(TASK_SRC.includes(need1), 'accept 建任务不是单槽 [0]：锚点缺失 ' + need1);
ok(!TASK_SRC.includes('new Array(Math.max(1, goal.tids.length))'), 'accept 仍按 tid 数建数组（旧 bug 回来了）');
const push423 = 'list: [{ it1: 0, it2: next }]';
ok(COMBAT_SRC.includes('advanceTaskCount(t, goal)'), 'combat_scene 未走 advanceTaskCount（锚点缺失）');
ok(COMBAT_SRC.includes(push423), 'combat_scene 的 423 不是单槽推送：锚点缺失 ' + push423);
ok(!COMBAT_SRC.includes('list: t.count.map('), 'combat_scene 仍整体下发 count 数组（旧 bug 回来了）');
ok(!COMBAT_SRC.includes('new Array(Math.max(1, idx + 1))'), 'combat_scene 仍按 indexOf(tid) 分槽（旧 bug 回来了）');
ok(TASKS_SRC.includes('t.count = [next];'), 'advanceTaskCount 未写回单槽（锚点缺失 t.count = [next];）');
ok(TASKS_SRC.includes('export function taskCountOf('), 'taskCountOf 缺失（旧档迁移靠它）');
ok(LOGIN_SRC.includes('list: [{ it1: 0, it2: taskCountOf(t.count) }]'), '登录载荷 acceptTasks 不是单槽（锚点缺失）');
ok(!LOGIN_SRC.includes('list: t.count.map('), '登录载荷仍按 count 数组逐槽下发（重登会复现「0,2」）');
ok(TASKS_SRC.includes('const perRaw = Math.floor(Number(parts[2] ?? 1));'), 'pars 第 3 段（per）未解析（锚点缺失）');

// —— ② 真实客户端 JS 渲染 ——
// client-hot/ 是 .gitignore 目录：CI 干净 checkout 没有它。此时只跑①③（源码形状 + 全表），
//   并**明示**跳过（不是静默绿）：本地/真机环境必须跑，CI 只保证形状与数据不被改回去。
const HAS_CLIENT = hasClientHot();
const client = HAS_CLIENT ? loadClientTaskText() : null;
const CFG = (desc, pars) => ({ id: 'PROBE', type: 1, desc, finishCondition: 'F_KillMonRandomByTid', finishConditionPars: pars.split(',') });
if (HAS_CLIENT) {
  ok(client.offsets.getTaskText > 0 && client.offsets.getTaskConditions > 0, 'client-hot 锚点偏移异常');
  // 客户端分母契约：这几类击杀条件的第 2 段就是分母（a[1]），改了要重新取证。
  ok(client.getTaskConditions([1], 'F_KillMonRandomByTid', ['x', '3', '1'])[1] === '3', 'getTaskConditions 分母契约变了');
  ok(formatStr('a%sb', [0, 2]) === 'a0,2b', 'formatStr 的 %s 语义不是 String()（引擎语义变了？）');
  const desc = '获得硬狼肉<color=#FF7878>%s</color>/3';
  const cfg = CFG(desc, 'Mb1001001#Mb1001002,3,1');
  const good = client.render(cfg, 1, [1]);
  ok(good === desc.replace('%s', '1'), '单槽 count=[1] 渲染不是「1/3」样式：' + good);
  const bad = client.render(cfg, 1, [0, 2]);
  ok(bad === desc.replace('%s', '0,2'), '坏样本 count=[0,2] 未复现「0,2/3」：' + bad);
  ok(bad !== good, '坏样本与好样本渲染相同 —— 门禁抓不到旧形状');
} else {
  console.log('[quest-progress-display] SKIP 客户端真实渲染断言：无 client-hot/（CI 干净 checkout）');
}

// —— ③ 全表（需要 server/data/config/TaskData.txt；CI 干净树没有，跳过） ——
const TASKFILE = path.join(ROOT, 'server/data/config/TaskData.txt');
let sweep = 0;
let rows = [];
if (existsSync(TASKFILE)) {
  const lines = readFileSync(TASKFILE, 'utf8').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const cols = lines[0].split('`');
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split('`');
    const row = {};
    cols.forEach((k, j) => { row[k] = c[j] ?? ''; });
    if (row.id) rows.push(row);
  }
}
const killRows = rows.filter((r) => r.finishCondition === 'F_KillMonsterByTid' || r.finishCondition === 'F_KillMonRandomByTid');
for (const r of killRows) {
  sweep++;
  const parts = r.finishConditionPars.split(',');
  const third = parts[2] ?? '';
  if (third && Number(third) !== 1) fails.push(r.id + ' pars 第 3 段=' + third + '（全表恒 1；非 1 需重新取证）');
  const goal = goalOf({ finishCondition: r.finishCondition, finishConditionPars: r.finishConditionPars });
  if (goal.kind !== 'kill' || !goal.tids.length || goal.need < 1) { fails.push(r.id + ' goalOf 解析异常：' + JSON.stringify(goal)); continue; }
  const t = { count: [0], status: 1 };
  for (let k = 0; k < goal.need; k++) advanceTaskCount(t, goal);
  if (t.count.length !== 1) fails.push(r.id + ' 模拟 ' + goal.need + ' 杀后 count 仍有 ' + t.count.length + ' 槽：' + JSON.stringify(t.count));
  if (t.count[0] !== goal.need) fails.push(r.id + ' 模拟 ' + goal.need + ' 杀后进度=' + t.count[0]);
  const desc = String(r.desc ?? '');
  if (!client || (desc.match(/%/g) || []).length !== 1) continue; // 无 client-hot / 无占位符 ⇒ 跳过文案断言
  const cfg = { id: r.id, type: Number(r.type) || 1, desc, finishCondition: r.finishCondition, finishConditionPars: parts };
  const rendered = client.render(cfg, 1, t.count);
  const expect = desc.replace('%s', String(goal.need));
  if (rendered !== expect) fails.push(r.id + ' 渲染「' + rendered + '」≠ 期望「' + expect + '」');
}

if (fails.length) {
  console.error('[quest-progress-display] FAIL ' + fails.length + ' 项');
  for (const f of fails.slice(0, 40)) console.error('  - ' + f);
  process.exit(1);
}
console.log('[quest-progress-display] OK'
  + (client
    ? ' 客户端真实渲染=「' + client.render(CFG('获得硬狼肉<color=#FF7878>%s</color>/3', 'Mb1001001#Mb1001002,3,1'), 1, [1]) + '」'
      + ' 坏样本回归对照=「' + client.render(CFG('获得硬狼肉<color=#FF7878>%s</color>/3', 'Mb1001001#Mb1001002,3,1'), 1, [0, 2]) + '」'
    : ' 客户端渲染=SKIP(无 client-hot)')
  + ' 全表击杀任务=' + sweep + (rows.length ? '' : '（无 server/data，跳过全表）'));
