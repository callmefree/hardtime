// 回归夹具自愈（幂等）：probe-buff.mjs 每次运行会吃掉 1 个 I0050001（持续恢复食物），
// 重复跑 tools/regress.sh 会把 server/data/world.json 里的这组道具吃空 → probe-buff 报
// 「FAIL buff (存档里没有 I0050001)」的假红（第 190 轮实测 39/1）。
// 本脚本只做一件事：存档里没有 I0050001 时补一组 99 个到 bag 0 的空槽位；已有就原样退出。
// 跑法：node tools/regress-topup.mjs（tools/regress.sh 开头会先调它）。
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = process.env.WORLD_FILE || 'server/data/world.json';
const TEMP_ID = 'I0050001';
const COUNT = 99;

const world = JSON.parse(readFileSync(FILE, 'utf8'));
const player = (world.players ?? [])[0];
if (!player) { console.log('topup: 存档里没有角色，跳过'); process.exit(0); }
const items = player.items ?? [];
if (items.some((i) => String(i.tempId) === TEMP_ID)) { console.log('topup: ' + TEMP_ID + ' 已在存档，跳过'); process.exit(0); }
const used = new Set(items.filter((i) => Number(i.bag) === 0).map((i) => Number(i.slot)));
let slot = 0;
while (used.has(slot)) slot += 1;
items.push({ uuid: 'fix-buff-topup', tempId: TEMP_ID, count: COUNT, bag: 0, slot });
player.items = items;
writeFileSync(FILE, JSON.stringify(world));
console.log('topup: 补回 ' + TEMP_ID + ' x' + COUNT + ' 到 bag0 slot' + slot);
