#!/usr/bin/env node
// 拆分清单一致性门禁：docs/refactor-module-map.json 必须与 server/src 的真实 handler 表逐号对齐。
//
// 为什么需要它：Stage 0 之后每搬一个模块，index.ts 少一批号、modules/*.ts 多一批号。
// 只要清单与实际 handler 集合不一致（漏搬/多搬/重复登记），这里立刻红，避免「计划一份、代码一份」。
//
// 判据：
//   1. 清单里每个 id 都必须是当前真实存在的 handler（不能提前登记未迁移的号）；
//   2. 真实 handler 不能漏登记（新加 handler 必须同步清单）；
//   3. 同一 id 在清单里只能出现一次；
//   4. 模块名必须属于约定的 14 个模块（r324 Batch 3A 起把 activity 拆成 recharge_gift + activity）。
import fs from 'fs';
import path from 'path';
import { scanHandlerTable } from './lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const MAP_FILE = path.join(ROOT, 'docs/refactor-module-map.json');
const MODULES = ['auth', 'gm', 'social', 'activity', 'recharge_gift', 'shop', 'blacksmith', 'skill_talent', 'bag_equip', 'guild', 'task', 'fuben_room', 'combat_scene', 'misc'];

const map = JSON.parse(fs.readFileSync(MAP_FILE, "utf8"));
const real = scanHandlerTable();
const rows = map.handlers || [];
const seen = new Set();
const problems = [];
for (const row of rows) {
  if (seen.has(row.id)) problems.push(`duplicate map entry C2S_${row.id}`);
  seen.add(row.id);
  if (!MODULES.includes(row.module)) problems.push(`unknown module ${row.module} for C2S_${row.id}`);
  if (!real.has(row.id)) problems.push(`map claims C2S_${row.id} but no handler in server/src`);
}
for (const id of real.keys()) {
  if (!seen.has(id)) problems.push(`handler C2S_${id} (${real.get(id).file}:${real.get(id).line}) missing from map`);
}

const counts = {};
for (const row of rows) counts[row.module] = (counts[row.module] || 0) + 1;
const summary = MODULES.map((m) => `${m}=${counts[m] || 0}`).join(" ");

if (problems.length) {
  console.log("REFACTOR_MAP_RED");
  for (const p of problems.slice(0, 40)) console.log("FAIL " + p);
  if (problems.length > 40) console.log(`... ${problems.length - 40} more`);
  process.exit(1);
}

console.log(`REFACTOR_MAP_OK handlers=${rows.length} modules=${MODULES.length}`);
console.log(summary);
