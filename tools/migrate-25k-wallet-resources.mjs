#!/usr/bin/env node
/**
 * batch25k 存档迁移脚本（RW-005）：
 *  - 扫描玩家 bag 0 中残留的 13 个官服 S2C_15 实证钱包资源：
 *    10017, 10034, 10036, 10037, 10039, 10040, 10060, 10061, 10062, 10065, 10066, 11004, 11005
 *  - 从 bag 0 移除并折算进 p.wallets[id]。
 *  - 默认 dry-run，幂等（p.migrations.b25kWallet13）。
 *
 * 用法：
 *   node tools/migrate-25k-wallet-resources.mjs --world <path> [--apply] [--in-place]
 */
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_KEY = 'b25kWallet13';
const WALLET_IDS = new Set([
  '10017', '10034', '10036', '10037', '10039', '10040',
  '10060', '10061', '10062', '10065', '10066', '11004', '11005',
]);

function parseArgs(argv) {
  let worldPath = 'server/data/world.json';
  let apply = false;
  let inPlace = false;
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--world' && argv[i + 1]) worldPath = argv[++i];
    else if (a === '--apply') apply = true;
    else if (a === '--in-place') inPlace = true;
  }
  return { worldPath, apply, inPlace };
}

function main() {
  const { worldPath, apply, inPlace } = parseArgs(process.argv);
  const abs = path.resolve(worldPath);
  const world = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});

  const details = [];
  const totalById = {};
  let totalConverted = 0;

  for (const p of players) {
    const already = !!p.migrations?.[MIGRATION_KEY];
    const items = Array.isArray(p.items) ? p.items : [];
    const found = {};
    let sum = 0;
    for (const it of items) {
      if (!it || (it.bag ?? 0) !== 0) continue;
      const tid = String(it.tempId ?? '');
      if (!WALLET_IDS.has(tid)) continue;
      const cnt = Math.max(0, Math.floor(Number(it.count ?? 0)));
      if (cnt <= 0) continue;
      found[tid] = (found[tid] ?? 0) + cnt;
      sum += cnt;
    }

    if (already || sum <= 0) {
      details.push({
        id: p.id,
        name: p.name,
        skipped: already ? 'already-migrated' : 'no-wallet-items-in-bag0',
        bagHits: found,
        walletsBefore: p.wallets ?? {},
      });
      continue;
    }

    const walletsBefore = { ...(p.wallets ?? {}) };
    const walletsAfter = { ...walletsBefore };
    for (const [tid, cnt] of Object.entries(found)) {
      walletsAfter[tid] = Math.max(0, Math.floor(Number(walletsAfter[tid] ?? 0))) + cnt;
      totalById[tid] = (totalById[tid] ?? 0) + cnt;
    }
    totalConverted += sum;

    if (apply) {
      p.items = items.filter((it) => !(it && (it.bag ?? 0) === 0 && WALLET_IDS.has(String(it.tempId ?? ''))));
      p.wallets = walletsAfter;
      p.migrations = p.migrations ?? {};
      p.migrations[MIGRATION_KEY] = new Date().toISOString();
    }

    details.push({
      id: p.id,
      name: p.name,
      action: apply ? 'migrated' : 'dry-run-would-migrate',
      converted: found,
      walletsBefore,
      walletsAfter,
    });
  }

  let outPath = null;
  if (apply) {
    outPath = inPlace ? abs : abs.replace(/\.json$/i, '') + '.migrated.json';
    fs.writeFileSync(outPath, JSON.stringify(world, null, 2) + '\n', 'utf8');
  }

  console.log(JSON.stringify({
    mode: apply ? 'apply' : 'dry-run',
    worldPath: abs,
    outPath,
    playerCount: players.length,
    totalConverted,
    totalById,
    details,
  }, null, 2));
}

main();
