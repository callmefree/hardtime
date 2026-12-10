#!/usr/bin/env node
// tools/migrate-23h-shoutong-backfill.mjs —— batch23l 补发脚本：海外首通/精英首杀（1472）
// 已领但未发奖励的补发（batch23h 50ad0fe 之前只记 p.haiWaiActive.claimed[id]=1，未发道具/货币）。
//
// 用法：
//   node tools/migrate-23h-shoutong-backfill.mjs --world /workspace/.tmp/23i/world-live.json              # 干跑（默认）
//   node tools/migrate-23h-shoutong-backfill.mjs --world <live.json> --out-world <fixed.json> --apply
//   node tools/migrate-23h-shoutong-backfill.mjs --world <live.json> --in-place --apply                  # 原地写（先备份 .bak-<ts>）
//   可选 --out <dir> 指定干跑清单 JSON 的落盘目录（默认 /workspace/.tmp/23l）
//
// 幂等：补过的角色写 p.mig23h = 1，再次运行直接跳过（--force 可强制重跑，仅调试用）。
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { haiWaiClaimRewards } from '../server/src/modules/activity/haiwaiactive.ts';
import { grantKindOf } from '../server/src/core/grant.ts';

export function backfillShoutong(world, { apply = false, force = false } = {}) {
  const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
  const report = { apply, players: [], totals: {}, skipped: [] };

  for (const p of players) {
    const claimed = p?.haiWaiActive?.claimed;
    if (!claimed || typeof claimed !== 'object') continue;
    const claimedIds = Object.entries(claimed)
      .filter(([, v]) => Boolean(v))
      .map(([id]) => String(id));
    if (!claimedIds.length) continue;

    if (p.mig23h && !force) {
      report.skipped.push({ id: p.id, name: p.name, why: 'mig23h already applied' });
      continue;
    }

    const owed = new Map();
    for (const id of claimedIds) {
      for (const [tid, cnt] of haiWaiClaimRewards(id)) {
        const kind = grantKindOf(tid);
        if (kind === 'drop' || cnt <= 0) continue;
        const cur = owed.get(tid) ?? { tempId: tid, kind, count: 0, sources: [] };
        cur.count += cnt;
        cur.sources.push({ id, n: cnt });
        owed.set(tid, cur);
      }
    }
    if (!owed.size) continue;

    const rewards = [...owed.values()];
    report.players.push({ id: p.id, name: p.name, claimedIds, rewards });
    for (const r of rewards) {
      const t = report.totals[r.tempId] ?? (report.totals[r.tempId] = { kind: r.kind, count: 0, players: 0 });
      t.count += r.count;
      t.players += 1;
    }

    if (apply) {
      for (const r of rewards) {
        if (r.kind === 'item') {
          p.items = Array.isArray(p.items) ? p.items : [];
          const rec = p.items.find((x) => String(x.tempId) === r.tempId && Number(x.bag ?? 0) === 0);
          if (rec) {
            rec.count = (Number(rec.count) || 0) + r.count;
          } else {
            const used = new Set(p.items.filter((x) => Number(x.bag ?? 0) === 0).map((x) => Number(x.slot) || 0));
            let slot = 0;
            while (used.has(slot)) slot += 1;
            p.items.push({
              uuid: 'it-mig23h-' + r.tempId + '-' + slot + '-' + Date.now().toString(36),
              tempId: r.tempId,
              count: r.count,
              bag: 0,
              slot,
            });
          }
        } else if (r.kind === 'gold') {
          p.gold = (Number(p.gold) || 0) + r.count;
        } else if (r.kind === 'money') {
          p.money = (Number(p.money) || 0) + r.count;
        } else if (r.kind === 'exp') {
          p.exp = (Number(p.exp) || 0) + r.count;
        } else if (r.kind === 'wallet') {
          p.wallets = p.wallets && typeof p.wallets === 'object' ? p.wallets : {};
          p.wallets[r.tempId] = (Number(p.wallets[r.tempId]) || 0) + r.count;
        } else if (r.kind === 'contrib') {
          p.gongXian = (Number(p.gongXian) || 0) + r.count;
        }
      }
      p.mig23h = 1;
    }
  }

  return { report, playerCount: players.length };
}

function main() {
  const ARGS = process.argv.slice(2);
  const argOf = (name, dflt = '') => {
    const i = ARGS.indexOf(name);
    return i >= 0 && ARGS[i + 1] && !ARGS[i + 1].startsWith('--') ? ARGS[i + 1] : dflt;
  };
  const flag = (name) => ARGS.includes(name);

  const WORLD = argOf('--world');
  if (!WORLD) {
    console.error('用法: node tools/migrate-23h-shoutong-backfill.mjs --world <world.json> [--apply] [--out-world <path>|--in-place]');
    process.exit(2);
  }
  const APPLY = flag('--apply');
  const OUT_DIR = argOf('--out', '/workspace/.tmp/23l');
  const OUT_WORLD = argOf('--out-world', '');
  const IN_PLACE = flag('--in-place');
  const FORCE = flag('--force');

  const world = JSON.parse(readFileSync(WORLD, 'utf8'));
  const { report, playerCount } = backfillShoutong(world, { apply: APPLY, force: FORCE });
  if (!playerCount) {
    console.error('world 里没有 players：' + WORLD);
    process.exit(2);
  }

  console.log('== batch23l 首通/精英首杀(1472) 奖励补发 ==  ' + (APPLY ? 'APPLY' : 'DRY-RUN'));
  console.log('world: ' + WORLD + '  players=' + playerCount);
  for (const r of report.players) {
    console.log('- ' + (r.name || r.id) + ' (' + r.id + ')  claimed=[' + r.claimedIds.join(',') + ']');
    for (const it of r.rewards) {
      console.log('    ' + it.tempId + ' × ' + it.count + '  (' + it.kind + ')');
    }
  }
  console.log('合计: ' + (Object.keys(report.totals).length ? JSON.stringify(report.totals) : '{}'));
  if (report.skipped.length) console.log('跳过(已补过): ' + report.skipped.map((s) => s.name || s.id).join(', '));

  mkdirSync(OUT_DIR, { recursive: true });
  const outFile = join(OUT_DIR, APPLY ? 'migrate-apply.json' : 'migrate-dryrun.json');
  writeFileSync(outFile, JSON.stringify({ world: WORLD, ...report }, null, 2));
  console.log('清单: ' + outFile);

  if (APPLY) {
    let target = OUT_WORLD;
    if (!target && IN_PLACE) target = WORLD;
    if (!target) {
      console.error('--apply 需要 --out-world <path>（推荐）或 --in-place（原地写，会先备份 .bak-<ts>）');
      process.exit(2);
    }
    if (target === WORLD) copyFileSync(WORLD, WORLD + '.bak-' + Date.now());
    else mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(world));
    console.log('已写入: ' + target);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
