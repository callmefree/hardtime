// 第 290 轮（Slice 5）：每日任务 / 活跃度 e2e 夹具注入。
//
// 为什么需要夹具：官服 C2S_424 的 listMeiri 恒 12 行、status 恒 1（服务端自动接取），
// 且 dayHyd 只由「领取每日任务」累加 —— 探针要验证「领取 → 加活跃度 → 重登保留」，
// 就必须有一个确定的起点：一条 status=2（可领）的日常 + 清空的活跃度台账。
//
// 用法： WORLD=/path/world.json ACC=test1 node tools/seed-daily-task.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dailyDayKey, dailyDefs } from '../server/src/modules/shared/task/dailytask.ts';
import { TASK_ACCEPTED, TASK_COMPLETE } from '../server/src/modules/shared/task/tasks.ts';

const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const CLAIM_ID = process.env.CLAIM_TASK ?? 'TH001';
// r318 Stage 2a：活跃度档位（425）需要 dayHyd 达到第一档（HuoYueDuData 日档最低 20）才可领，
// 一条日常只给 10 ⇒ 再种一条可领日常（默认 TH009，hyd=20），让 E 组能走到「真领取」分支。
const CLAIM_ID2 = process.env.CLAIM_TASK2 ?? '';

const defs = dailyDefs();
if (defs.length === 0) { console.error('seed-daily-task: TaskData 里没有 type=3 的日常'); process.exit(1); }
if (!defs.some((d) => d.id === CLAIM_ID)) { console.error('seed-daily-task: TaskData 里没有 ' + CLAIM_ID); process.exit(1); }

const w = JSON.parse(readFileSync(WORLD, 'utf8'));
const cands = (w.players ?? []).filter((p) => p.accountId === ACC);
if (!cands.length) { console.error('seed-daily-task: 存档里没有 accountId=' + ACC); process.exit(1); }
cands.sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const p = cands[0];

// ① 日常台账：全部「已接 + 0 进度」，把 CLAIM_ID 置成「可领」
const rows = {};
for (const def of defs) rows[def.id] = { status: TASK_ACCEPTED, count: 0 };
rows[CLAIM_ID] = { status: TASK_COMPLETE, count: 1 };
if (CLAIM_ID2 && defs.some((d) => d.id === CLAIM_ID2)) rows[CLAIM_ID2] = { status: TASK_COMPLETE, count: 1 };
p.daily = { dayKey: dailyDayKey(Date.now()), rows };

// ② 活跃度台账清空（hyStateOf 会按本地日重建，day/week 归 0）—— 断言「hyd 是本次领出来的」
delete p.huoYue;

// ③ 主线/支线任务面：默认清空（e2e 断言只关心日常分支）；真机取证时用
//    SEED_CLEAR_TASKS=0 保留原主线进度，避免把玩家存档的剧情链洗掉。
if (process.env.SEED_CLEAR_TASKS !== '0') {
  p.tasks = [];
  p.doneTasks = [];
  p.acceptable = [];
}

writeFileSync(WORLD, JSON.stringify(w));
console.log('SEED daily-task player=' + p.id + ' claim=' + CLAIM_ID + (CLAIM_ID2 ? '+' + CLAIM_ID2 : '') + ' rows=' + defs.length);