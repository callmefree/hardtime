#!/usr/bin/env node
// 第 228 轮：748 e2e 夹具 seed（只作用于 runner 复制出来的存档副本）。
// F13②：探针依赖的状态必须是已知初值 —— 捐献材料与进度都在起服前写好，
// 不靠 GM 补给（GM addItem 只改内存、不落盘，磁盘基线读不到，第一版就是这么假红的）。
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const WORLD = (process.env.WORLD ?? process.env.WORLD_FILE) || process.argv[2];
if (!WORLD) { console.log('SEED FAIL 缺少 WORLD 路径'); process.exit(1); }
const WANT = Number(process.env.SEED_COUNT ?? 130);
const TEMP = 'I0120051';
const data = JSON.parse(readFileSync(WORLD, 'utf8'));
const players = (data.players ?? []).filter((p) => p.accountId === 'test1').sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const p = players[0];
if (!p) { console.log('SEED FAIL 存档里没有 test1'); process.exit(1); }
p.items = p.items ?? [];
const have = p.items.filter((i) => i && i.tempId === TEMP).reduce((n, i) => n + Number(i.count ?? 0), 0);
if (have < WANT) {
  const slot = firstFreeSlot(p.items, 0);
  p.items.push({ uuid: 'e2e-jx-' + Date.now().toString(36), tempId: TEMP, count: WANT - have, bag: 0, slot });
}
// 进度归零：满 100 后接口会拒绝，留着历史进度会让后续轮次无法复验。
p.spring = { ...(p.spring ?? {}), nianDonate: 0 };
const tmp = WORLD + '.seed.tmp';
writeFileSync(tmp, JSON.stringify(data));
renameSync(tmp, WORLD);
console.log('SEED OK player=' + p.id + ' add=' + Math.max(0, WANT - have) + ' donate=0');
