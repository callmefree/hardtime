#!/usr/bin/env node
/** batch23i 存档迁移：把已镶嵌宝石的属性重置为「默认属性」（= 镶嵌界面预览口径）。
 *
 * 背景：23i 之前 1962/1964 对镶嵌也走 rollGemAttrs（BaoShiXiLianData 随机池），
 * 于是玩家在列表里看到「法术强度+40」，镶上却是「无视护甲+10」这类词条；存档里已经这么存了。
 * 本脚本只按宝石自身（BaoShiData realId）与本职业（BaoShiShouXingData.vocation）重算默认属性，
 * 不猜、不改槽位解锁态、不动 exps/pending；宝石之尘/货币一律不补不扣。
 *
 * 用法：
 *   node tools/migrate-23i-baoshi-attrs.mjs                       # 默认 dry-run，只打印差异
 *   node tools/migrate-23i-baoshi-attrs.mjs --world /path/world.json
 *   node tools/migrate-23i-baoshi-attrs.mjs --apply              # 先备份 .bak-<ts> 再原地写回
 */
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import * as B from '../server/src/modules/shared/equip/baoshi.ts';

const args = process.argv.slice(2);
const argOf = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPLY = args.includes('--apply');
const WORLD = argOf('--world', 'server/data/world.json');

const world = JSON.parse(readFileSync(WORLD, 'utf8'));
const players = Array.isArray(world.players) ? world.players : [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let scanned = 0;
let diffs = 0;
const report = [];

for (const p of players) {
  const slots = p?.baoshi?.slots;
  if (!slots || typeof slots !== 'object') continue;
  for (const [sid, s] of Object.entries(slots)) {
    if (!s || !s.gem) continue;
    scanned++;
    const want = B.bsDefaultGemAttrs(p, s.gem);
    if (!want.length) { report.push(`  ? player=${p.name} slot=${sid} gem=${s.gem} 无配置默认属性，跳过`); continue; }
    if (same(s.attrs, want)) continue;
    diffs++;
    report.push(`  * player=${p.name}(${p.id}) vocation=${p.vocation} slot=${sid} gem=${s.gem}`);
    report.push(`      当前: ${JSON.stringify(s.attrs ?? [])}`);
    report.push(`      默认: ${JSON.stringify(want)}`);
    if (APPLY) s.attrs = want;
  }
}

console.log(`MIGRATE_23I world=${WORLD} players=${players.length} inlaidSlots=${scanned} diff=${diffs} mode=${APPLY ? 'apply' : 'dry-run'}`);
for (const line of report) console.log(line);

if (APPLY && diffs > 0) {
  const bak = `${WORLD}.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  copyFileSync(WORLD, bak);
  writeFileSync(WORLD, JSON.stringify(world));
  console.log(`WROTE ${WORLD} (backup ${bak})`);
} else if (!APPLY) {
  console.log('DRY_RUN_ONLY（加 --apply 才写回，写前自动备份）');
}