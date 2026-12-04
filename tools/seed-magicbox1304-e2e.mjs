// 第 226 轮 1304 e2e 夹具：往隔离服存档里塞一条带腐化的装备 + 精华道具（I0030104）。
// 只改传进来的 WORLD_FILE 副本，绝不碰 server/data/world.json。
// 用法：node tools/seed-magicbox1304-e2e.mjs <world.json> [accId]
import { readFileSync, writeFileSync } from 'node:fs';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const FILE = process.argv[2];
const ACC = process.argv[3] ?? 'test1';
if (!FILE) { console.log('SEED FAIL: 缺少 world 文件参数'); process.exit(1); }
const UUID = 'u-e2e-1304';
const JH = 'u-e2e-1304-jh';
const w = JSON.parse(readFileSync(FILE, 'utf8'));
const cands = (w.players ?? []).filter((p) => p.accountId === ACC).sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0));
const p = cands[0] ?? null;
if (!p) { console.log('SEED FAIL: 没有 accountId=' + ACC); process.exit(1); }
p.items = p.items ?? [];
// 幂等：重复 seed 时先清掉旧夹具
p.items = p.items.filter((x) => x.uuid !== UUID && x.uuid !== JH);
const slotA = firstFreeSlot(p.items, 0);
p.items.push({ uuid: UUID, tempId: 'E1010001', count: 1, bag: 0, slot: slotA, itemLv: 1, fuhua: { type: 1, attr: [{ attrName: 'atk', attrParam: '10', quality: 3 }] } });
const slotB = firstFreeSlot(p.items, 0);
p.items.push({ uuid: JH, tempId: 'I0030104', count: 2, bag: 0, slot: slotB });
writeFileSync(FILE, JSON.stringify(w));
console.log('SEEDED pid=' + p.id + ' acc=' + ACC + ' uuid=' + UUID + ' slot=' + slotA + ' jinghua=' + JH + '@' + slotB);
