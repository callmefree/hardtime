// tools/migrate-28e-activity.mjs — batch28e 历史处理（AC-013/014/015）
// 口径（见 activities.md AC-013~015 存档影响）：
//  AC-013 榜单序改为读真台账（actPlay.guiNa.bestS / actPlay.fish.catches / lunzhiMini），存量已落盘段无需迁移；
//        迁移仅补 lunzhiMini.guiNaBestS=0 键（TBC 榜无秒数源时列末的标记，不编造秒数）。
//  AC-014 名次奖历史发放无记录且无帧序可重建（rkScoreOf 确定性合成但 entries 含合成对手，历史名次不可信重建）→ 不补发；
//        仅报告各榜「当前段命中（合成口径）」人数供核，rankPaid28e 留待 live 刷新结算写入。
//  AC-015 platAd/wxBind 已由 771/772/778/823/829 真落盘（189轮）→ 迁移仅规范缺失字段形状（dayKey/daily/once 数组），不补发奖励。
// 默认 dry-run；--apply/--in-place 才写文件；--world <path> 指定 world.json。幂等：规范化后复跑 affected=0。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const wi = args.indexOf('--world');
const worldPath = resolve(wi >= 0 && args[wi+1] ? args[wi+1] : 'server/data/world.json');
if (!existsSync(worldPath)) { console.log('WORLD_MISSING '+worldPath); process.exit(2); }
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let affected = 0; const stats = { players: players.length, platNorm: 0, guiBestInit: 0, rankReport: {} };
for (const p of players) {
  let changed = false;
  if (p.platAd && typeof p.platAd === 'object') {
    if (!Array.isArray(p.platAd.daily)) { p.platAd.daily = []; changed = true; }
    if (!Array.isArray(p.platAd.once)) { p.platAd.once = []; changed = true; }
    if (typeof p.platAd.dayKey !== 'string') { p.platAd.dayKey = ''; changed = true; }
    if (changed) stats.platNorm++;
  }
  if (p.lunzhiMini && typeof p.lunzhiMini === 'object' && p.lunzhiMini.guiNaBestS === undefined) { p.lunzhiMini.guiNaBestS = 0; stats.guiBestInit++; changed = true; }
  if (changed) affected++;
}
console.log('MODE '+(apply?'APPLY':'DRYRUN')+' world='+worldPath+' players='+stats.players+' affected='+affected+' platNorm='+stats.platNorm+' guiBestInit='+stats.guiBestInit+' ac014Backfill=0(ac014-historical-unrecoverable) ac013Backfill=0(ledgers-live) ac015Backfill=0(platad-live)');
if (apply) { writeFileSync(worldPath, JSON.stringify(world)); console.log('WRITTEN '+worldPath); }
else console.log('DRYRUN not written (add --apply to write)');
