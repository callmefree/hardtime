// tools/seed-springreal-e2e.mjs - 给回归兑换/巅峰榜 e2e 准备已知初值（F13②：依赖状态必须落盘）
// 用法：node tools/seed-springreal-e2e.mjs <world.json>
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
const file = process.argv[2];
if (!file) { console.log('usage: node tools/seed-springreal-e2e.mjs <world.json>'); process.exit(1); }
const w = JSON.parse(readFileSync(file, 'utf8'));
let p = null;
for (const x of w.players) if (x.accountId === 'test1' && (!p || (x.items ?? []).length > (p.items ?? []).length)) p = x;
if (!p) { console.log('SEED_FAIL no test1'); process.exit(1); }
p.items = p.items ?? [];
const cur = p.items.find((i) => i.tempId === 'I0120020');
if (cur) cur.count = 40; else p.items.push({ uuid: 'seed-springreal-cur', tempId: 'I0120020', count: 40, bag: 0, slot: 0 });
p.recharge = { ...(p.recharge ?? {}), total: 150, seq: Math.max(1, Number(p.recharge?.seq ?? 1)) };
delete p.springPeakTask;
delete p.springPeakGift;
p.hgAct = { ...(p.hgAct ?? {}), dh: {} };
const tmp = file + '.tmp';
writeFileSync(tmp, JSON.stringify(w));
renameSync(tmp, file);
console.log('SEED_OK player=' + p.id + ' items=' + p.items.length + ' rechargeTotal=' + p.recharge.total);