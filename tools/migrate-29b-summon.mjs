// tools/migrate-29b-summon.mjs — batch29b 历史处理（召唤物跟随 TC-031 转场登记 + 召唤态核查）。
// 本批只改服务端实时 AI（summonStep 多步归队/近战追怪/远程拴绳收紧）与 13 帧线形，
// 召唤物状态是进程内 WeakMap（summonStates 不落盘），无存档字段需迁移；转场清场本批不改（登记保留）。
// 本脚本只做只读核查并报告：统计各玩家存档中疑似 summon 相关键（预期 0），确认无历史召唤态残留需清洗。
// 默认 dry-run（不写文件）；--apply/--in-place 仅在发现残留键时删除并写回（当前数据预期 affected=0，幂等）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const wi = args.indexOf('--world');
const worldPath = resolve(wi >= 0 && args[wi+1] ? args[wi+1] : 'server/data/world.json');
if (!existsSync(worldPath)) { console.log('WORLD_MISSING ' + worldPath); process.exit(2); }
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0;
const stats = { players: players.length, summonKeys: 0, cleaned: 0 };
const KEYS = ['summons', 'summonState', 'summonStates', 'petState'];
for (const p of players) {
  let changed = false;
  for (const k of KEYS) {
    if (p[k] !== undefined) { stats.summonKeys++; if (apply) { delete p[k]; changed = true; stats.cleaned++; } }
  }
  if (changed) affected++;
}
console.log('MODE ' + (apply ? 'APPLY' : 'DRYRUN') + ' world=' + worldPath + ' players=' + stats.players + ' affected=' + affected + ' summonKeys=' + stats.summonKeys + ' cleaned=' + stats.cleaned + ' backfill=0(summon-inmemory-no-persist) transclear=REGISTERED-KEEP(cross-map clear unchanged)');
if (apply) { writeFileSync(worldPath, JSON.stringify(world)); console.log('WRITTEN ' + worldPath); }
else console.log('DRYRUN not written (add --apply to write)');
