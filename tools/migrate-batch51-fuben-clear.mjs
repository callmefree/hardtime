// tools/migrate-batch51-fuben-clear.mjs — batch51 副本通关任务存量补记（安全、幂等、默认 dry-run）
//
// 背景：batch20Z 后 maybeFubenClear 误要求「全场景小怪+Boss 全死」，f1012 等副本只杀完配置 Boss 不结算，
//   导致 fubenClears[f1012] 不累计、主线 TM1003034「监狱：首领」(F_CopyMapSucc f1012,1) 卡在 0/1。
// 方案：仅为明确指定的玩家/地图把 fubenClears[map] 至少补到 1（任务状态由服务端 taskTick 的
//   refreshStateTasks 依据真实台账自动置完成并推 S2C_423；不直接伪造任务字段）。
// 安全：默认 dry-run；--apply 前先在同目录写 world.json.bak-batch51-<UTC时间戳> 备份，打印前后 md5；
//   只在任务存在且仍未完成、且 fubenClears[map] 仍为 0 时写入；重复执行 affected=0。
// 用法：node tools/migrate-batch51-fuben-clear.mjs --world <world.json> --player <玩家id或名> --map f1012 [--apply]
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const valOf = (k) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : ''; };
const apply = args.includes('--apply') || args.includes('--in-place');
const worldPath = resolve(valOf('world') || 'server/data/world.json');
const playerKey = String(valOf('player') || '').trim();
const mapId = String(valOf('map') || '').trim();
const md5 = (b) => createHash('md5').update(b).digest('hex');
if (!playerKey || !mapId) {
  console.error('usage: node tools/migrate-batch51-fuben-clear.mjs --world <world.json> --player <id|name> --map f1012 [--apply]');
  process.exit(2);
}
if (!existsSync(worldPath)) { console.error('WORLD_MISSING ' + worldPath); process.exit(2); }
const raw = readFileSync(worldPath);
const world = JSON.parse(raw.toString('utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
const p = players.find((x) => String(x?.id ?? '') === playerKey || String(x?.name ?? '') === playerKey);
if (!p) { console.log('PLAYER_NOT_FOUND ' + playerKey + ' world=' + worldPath); process.exit(1); }
const tasks = Array.isArray(p.tasks) ? p.tasks : [];
// 只认明确的通关条件任务：从 TaskData 的 f1012 行取任务 id 集合（含 BL/普通变体），按当前任务表验，不盲写。
const taskIds = new Set();
try {
  const tp = resolve('server/data/config/TaskData.txt');
  if (existsSync(tp)) {
    for (const line of readFileSync(tp, 'utf8').replace(/\r\n/g, '\n').split('\n').slice(2)) {
      const c = line.split(String.fromCharCode(96));
      if (c.some((x) => x === 'F_CopyMapSucc') && c.some((x) => x === mapId)) taskIds.add(String(c[0] ?? '').trim());
    }
  }
} catch { /* 无配置表时退回通用扫描 */ }
const stuck = tasks.filter((t) => {
  const id = String(t?.id ?? '');
  if (!id) return false;
  if (taskIds.size && !taskIds.has(id)) return false;
  const cur = Array.isArray(t.count) ? t.count.reduce((a, b) => a + Number(b || 0), 0) : 0;
  return Number(t.status ?? 0) !== 3 && cur < 1;
});
const clears = p.fubenClears && typeof p.fubenClears === 'object' ? p.fubenClears : (p.fubenClears = {});
const before = Number(clears[mapId] ?? 0);
console.log('PLAYER ' + String(p.id ?? '') + ' name=' + String(p.name ?? '') + ' map=' + mapId + ' fubenClears=' + before + ' stuckTasks=' + stuck.map((t) => t.id + ':' + t.status + ':' + JSON.stringify(t.count ?? [])).join(',') + (stuck.length ? '' : '(none)'));
if (!stuck.length) { console.log('AFFECTED_PLAYERS 0 (no stuck F_CopyMapSucc task for ' + mapId + ')'); process.exit(0); }
if (before > 0) { console.log('AFFECTED_PLAYERS 0 (fubenClears[' + mapId + '] already ' + before + ', task will self-heal on next refresh)'); process.exit(0); }
console.log('MODE ' + (apply ? 'APPLY' : 'DRY-RUN') + ' world=' + worldPath + ' md5_before=' + md5(raw));
console.log('PLAN player=' + String(p.id ?? '') + ' increment fubenClears[' + mapId + '] 0 -> 1 (tasks self-complete via refreshStateTasks)');
console.log('AFFECTED_PLAYERS 1');
if (apply) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, 'Z');
  const bak = worldPath + '.bak-batch51-' + stamp;
  copyFileSync(worldPath, bak);
  clears[mapId] = 1;
  const out = Buffer.from(JSON.stringify(world));
  writeFileSync(worldPath, out);
  console.log('BACKUP ' + bak);
  console.log('WRITTEN ' + worldPath + ' md5_after=' + md5(out));
}
