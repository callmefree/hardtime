#!/usr/bin/env node
// 第 226 轮：给充值 e2e 的独立存档副本注射确定初值（删旧代金券 + 清空 recharge 台账 + 发 400 张 99999）。
// 只在 tools/run-recharge-e2e.sh 复制出来的临时副本上跑，绝不动 server/data/world.json。
import { readFileSync, writeFileSync } from 'node:fs';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const file = process.argv[2];
if (!file) { console.log('SEED_FAIL 缺少存档路径参数'); process.exit(1); }
const RID = '99999';
const world = JSON.parse(readFileSync(file, 'utf8'));
const test1s = (world.players ?? []).filter((p) => p.accountId === 'test1');
const p = test1s.slice().sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
if (!p) { console.log('SEED_FAIL 存档里没有 accountId=test1 的角色'); process.exit(1); }
p.items = (p.items ?? []).filter((it) => String(it.tempId) !== RID);
delete p.recharge;
const slot = firstFreeSlot(p.items, 0);
p.items.push({ uuid: 'e2e-rc-seed-1', tempId: RID, count: 400, bag: 0, slot, isBind: 1 });
writeFileSync(file, JSON.stringify(world));
console.log('SEED_OK player=' + p.id + ' slot=' + slot + ' coupons=400 state=cleared');
