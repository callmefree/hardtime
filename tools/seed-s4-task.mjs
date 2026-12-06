// 第 288 轮（Slice 4 任务与推进闭环）：S4 e2e 夹具注入。
//
// 为什么需要夹具：任务链路需要一个「可重复、可断言」的起点——
//   ① 主线 TM1001002（type=1 剿灭鼠人）必须在 acceptable 里，才能验收「登录后保持可接态」——
//      r368 Batch 18Q 起首环**不**由服务端代接（官服 001：点 NPC → 详情 → 接取任务 ⇒ C2S_421），
//      探针登录后先断言没有自动 421，再补发 C2S_421 走官服那条路；
//   ② 支线 TM1010033「沙漠鞭笞者的传说」是 F_SubmitItem 里经验最高的一档（10010×1000000），
//      用来验证「交物品扣道具 → 发经验 → 真的升级 → 推 S2C_11」，官方没有玩家经验表，只能靠这一档拉起等级；
//   ③ 背包里必须真的有 I0010006×1，否则 422 会被 consumeItems 拒掉（那是另一条断言）。
// 全部按固定 id 幂等覆盖，重复跑不会堆积。
//
// 用法： WORLD=/path/world.json ACC=test1 node tools/seed-s4-task.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { getTask, goalOf } from '../server/src/modules/shared/task/tasks.ts';

const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) ?? 'server/data/world.json';
const ACC = process.env.ACC ?? 'test1';
const MAIN = process.env.MAIN_TASK ?? 'TM1001002';
const SUBMIT = process.env.SUBMIT_TASK ?? 'TM1010033';
const SUBMIT_ITEM = process.env.SUBMIT_ITEM ?? 'I0010006';
const ITEM_UUID = 'it-s4-submit1';
const LV = Number(process.env.SEED_LV ?? 15);

for (const id of [MAIN, SUBMIT]) {
  const t = getTask(id);
  if (!t) { console.error('seed-s4-task: TaskData 里没有 ' + id); process.exit(1); }
}
const sub = getTask(SUBMIT);
if (String(sub.finishCondition) !== 'F_SubmitItem') { console.error('seed-s4-task: ' + SUBMIT + ' 不是 F_SubmitItem（实际 ' + sub.finishCondition + '）'); process.exit(1); }
const pars = String(sub.finishConditionPars ?? '').split(',');
const needItem = pars[0] || SUBMIT_ITEM;
const needN = Math.max(1, Number(pars[1] || 1));

const w = JSON.parse(readFileSync(WORLD, 'utf8'));
const cands = (w.players ?? []).filter((p) => p.accountId === ACC);
if (!cands.length) { console.error('seed-s4-task: 存档里没有 accountId=' + ACC); process.exit(1); }
cands.sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const p = cands[0];
p.items = p.items ?? [];

// ① 任务面清零：可接取只留主线 + 交物品支线；已接/已完成清空，保证断言是「本次跑出来的」
p.tasks = [];
p.doneTasks = [];
p.acceptable = [MAIN, SUBMIT];

// ② 等级归零到固定档：升级断言要求起点确定（官方没有玩家经验表，等级由 progress.ts 本地设计值驱动）
p.lv = LV;
p.exp = 0;
p.hp = Math.max(1, Number(p.hp ?? 1));

// ③ 交任务道具：先剔除同 uuid 旧件，再放进背包（bag 0）第一个空位
p.items = p.items.filter((x) => x.uuid !== ITEM_UUID);
const used0 = new Set(p.items.filter((x) => Number(x.bag ?? 0) === 0).map((x) => Number(x.slot)));
let slot0 = -1;
for (let i = 0; i < 200; i++) if (!used0.has(i)) { slot0 = i; break; }
if (slot0 < 0) slot0 = p.items.filter((x) => Number(x.bag ?? 0) === 0).reduce((m, x) => Math.max(m, Number(x.slot ?? -1) + 1), 0);
p.items.push({ uuid: ITEM_UUID, tempId: needItem, count: needN, bag: 0, slot: slot0, isBind: 1 });

writeFileSync(WORLD, JSON.stringify(w));
const g = goalOf(sub);
console.log('SEED s4-task player=' + p.id + ' main=' + MAIN + ' submit=' + SUBMIT
  + ' item=' + needItem + 'x' + needN + '@0#' + slot0
  + ' lv=' + p.lv + ' exp=' + p.exp + ' goal=' + g.kind + '/' + (g.state ?? ''));