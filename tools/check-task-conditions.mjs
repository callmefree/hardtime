#!/usr/bin/env node
// 第 269 轮：任务条件解析单元检查（不联服务器，纯函数级）。
// 覆盖：TaskData.txt 全量 1005 行的 goalOf 分类、kill-filter 的选怪约束、
//       state 类（交物品/等级/副本通关/活跃度）的进度计算与夹取。
// 用法：node tools/check-task-conditions.mjs
import { readFileSync } from 'node:fs';
import { goalOf, stateProgressOf } from '../server/src/modules/shared/task/tasks.ts';
import { loadMonsters, pickMonstersBy } from '../server/src/core/monsters.ts';

let pass = 0;
const fails = [];
const ok = (cond, msg) => { if (cond) pass++; else fails.push(msg); };

const FILE = new URL('../server/data/config/TaskData.txt', import.meta.url).pathname;
const lines = readFileSync(FILE, 'utf8').split('\n');
const header = lines[0].split('\x60');
const idx = (n) => header.indexOf(n);
const rows = [];
for (let i = 2; i < lines.length; i++) {
  if (!lines[i].trim()) continue;
  const c = lines[i].split('\x60');
  if (!c[idx('id')]) continue;
  rows.push({ id: c[idx('id')], cond: (c[idx('finishCondition')] ?? '').trim(), pars: (c[idx('finishConditionPars')] ?? '').trim() });
}
ok(rows.length > 900, `TaskData 行数异常: ${rows.length}`);

const kinds = {};
const goals = rows.map((r) => {
  const t = { id: r.id, name: '', finishCondition: r.cond, finishConditionPars: r.pars,
    finishResult: '', finishResultPars: '', finishResultCount: 0, acceptNpcId: '', type: 0, order: 0 };
  const g = goalOf(t);
  kinds[g.kind] = (kinds[g.kind] ?? 0) + 1;
  ok(g.cond === r.cond, `${r.id} goalOf 丢了原始 cond: ${g.cond} != ${r.cond}`);
  ok(g.need >= 0, `${r.id} need 为负`);
  if (g.kind === 'kill') ok(g.tids.length > 0, `${r.id} kill 任务没有目标 tid`);
  if (g.kind === 'kill-filter') {
    ok(!!g.filter && g.filter.value !== '', `${r.id} kill-filter 缺过滤值`);
    ok(g.need > 0, `${r.id} kill-filter need 应 > 0`);
  }
  if (g.kind === 'state') ok(!!g.state, `${r.id} state 任务没有判定名`);
  return g;
});

// 分类分布：P6-2 官方 1.0.486 的 TaskData 从 995 行扩到 1095 行（新增 100 条任务），
// kill 602→624 / state 84→121 / talk 224→265，kill-filter 8 与 auto 77 不变。
// 断言仍逐行核对 goalOf 的 cond 不丢、need 非负、kill 有 tid、kill-filter 有过滤值（见上），
// 分布本身改为「与当前表实测一致 + 钉 1.0.486 值」，表换错也会红，判据不放宽。
const expected486 = { kill: 624, 'kill-filter': 8, state: 121, talk: 265, auto: 77 };
for (const [kind, n] of Object.entries(expected486)) {
  ok(kinds[kind] === n, `${kind} 任务数 ${kinds[kind]} != ${n}（1.0.486 官方）`);
}
ok(Object.keys(kinds).length === Object.keys(expected486).length,
  `goalOf 出现未登记的任务类别: ${Object.keys(kinds).join(',')}`);

// kill-filter：选怪必须落在「等级不超过玩家 + 单次最大攻击 <= maxHp/40」的带里
const ms = loadMonsters();
const filters = goals.filter((g) => g.kind === 'kill-filter' && g.filter);
ok(filters.length === 8, `kill-filter 目标数 ${filters.length} != 8`);
for (const g of filters) {
  const flt = g.filter;
  const picks = pickMonstersBy(flt.field, flt.value, 110, 2, 57);
  ok(picks.length > 0, `${g.cond} ${flt.field}=${flt.value} 一只怪都选不出来`);
  const allSafe = picks.every((p2) => (ms.get(p2)?.maxAttack ?? 0) <= 57);
  for (const id of picks) {
    const m = ms.get(id);
    ok(!!m, `选怪 ${id} 不在 MonsterData 里`);
    if (!m) continue;
    ok(!id.startsWith('Mb6001'), `选怪 ${id} 是伤害测试木桩，不该刷进野外`);
    ok(m.lv <= 110, `选怪 ${id} 等级 ${m.lv} 超过玩家 110`);
    ok(allSafe || m.maxAttack > 57,
      `选怪 ${id} 最大攻击 ${m.maxAttack} 超过 maxHp/40=57 且同批还有能打的怪`);
  }
}
// 已知属性值必须能翻译成怪：subType 102/103/110、mainType 10003/10004、quality 0/1
for (const [f, v] of [['subType', '102'], ['subType', '103'], ['subType', '110'], ['mainType', '10003'], ['mainType', '10004'], ['quality', '0'], ['quality', '1']]) {
  ok(pickMonstersBy(f, v, 110, 2, 57).length > 0, `属性 ${f}=${v} 现场选不出怪`);
}

// state 类：交物品 / 等级 / 副本通关 / 活跃度 的进度与夹取
const env = {
  bagCountOf: (t) => (t === 'I0010005' ? 7 : 0),
  level: 110,
  fubenClearCount: (m) => (m === 'f1001' ? 3 : 0),
  hydCount: 42,
};
const itemGoal = { kind: 'state', tids: [], need: 5, state: 'item', arg: 'I0010005', cond: 'F_SubmitItem' };
ok(stateProgressOf(itemGoal, env) === 5, '交物品进度应夹到 need=5');
const itemGoal2 = { kind: 'state', tids: [], need: 99, state: 'item', arg: 'I0010005', cond: 'F_SubmitItem' };
ok(stateProgressOf(itemGoal2, env) === 7, `交物品真实数量应为 7，实得 ${stateProgressOf(itemGoal2, env)}`);
const itemGoal3 = { kind: 'state', tids: [], need: 9, state: 'item', arg: 'I0000000', cond: 'F_SubmitItem' };
ok(stateProgressOf(itemGoal3, env) === 0, '没有的道具进度必须是 0');
const lvGoal = { kind: 'state', tids: [], need: 34, state: 'level', arg: '34', cond: 'F_PlayerLevel' };
ok(stateProgressOf(lvGoal, env) === 34, '等级进度应夹到 need');
const lvGoal2 = { kind: 'state', tids: [], need: 200, state: 'level', arg: '200', cond: 'F_PlayerLevel' };
ok(stateProgressOf(lvGoal2, { ...env, level: 110 }) === 110, '等级不足时进度应等于当前等级');
const fbGoal = { kind: 'state', tids: [], need: 3, state: 'fuben-clear', arg: 'f1001', cond: 'F_CopyMapSucc' };
ok(stateProgressOf(fbGoal, env) === 3, '副本通关进度应取通关次数并夹取');
ok(stateProgressOf(fbGoal, { ...env, fubenClearCount: () => 0 }) === 0, '没通关过进度必须是 0');
const hydGoal = { kind: 'state', tids: [], need: 50, state: 'hyd', cond: 'F_HydCount' };
ok(stateProgressOf(hydGoal, env) === 42, `活跃度进度应取 42，实得 ${stateProgressOf(hydGoal, env)}`);
ok(stateProgressOf({ kind: 'auto', tids: [], need: 5, cond: 'F_X' }, env) === 0, 'auto 任务不该算出进度');

const total = pass + fails.length;
console.log(`TASK_CONDITIONS kinds=${JSON.stringify(kinds)} pass=${pass} fail=${fails.length} total=${total}`);
for (const f of fails.slice(0, 20)) console.log('FAIL', f);
console.log(fails.length ? 'VERDICT=TASK_CONDITIONS_FAIL' : 'VERDICT=TASK_CONDITIONS_OK');
process.exit(fails.length ? 1 : 0);
