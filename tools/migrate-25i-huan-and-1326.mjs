#!/usr/bin/env node
/**
 * batch25i 存档迁移脚本（RW-017 / RW-018 / RW-019）：
 *  - RW-019：扫描玩家 bag 0 中残留的 10023（幻化币）道具，移除并折算进 p.huanCoin。
 *  - RW-018：1326 此前为纯 echo 桩、无 yj.hy 台账且 HalfYearGift3Data 门槛为 9999999，仅核查无遗漏可补发记录。
 *  - RW-017：750 已有 springPass=true 存档按新口径保留不收回；1328/1435/911 无历史买点台账。
 *
 * 用法：
 *   node tools/migrate-25i-huan-and-1326.mjs --world <path> [--apply] [--in-place]
 */
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION_KEY = 'b25iHuan10023';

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
  const raw = fs.readFileSync(abs, 'utf8');
  const world = JSON.parse(raw);
  const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});

  const details = [];
  let totalConverted = 0;

  for (const p of players) {
    const already = !!p.migrations?.[MIGRATION_KEY];
    const items = Array.isArray(p.items) ? p.items : [];
    const hits = items.filter((x) => String(x?.tempId ?? '') === '10023');
    const bagCount = hits.reduce((s, x) => s + Math.max(0, Math.floor(Number(x.count ?? 0))), 0);

    if (already || bagCount <= 0) {
      details.push({
        id: p.id,
        name: p.name,
        skipped: already ? 'already-migrated' : 'no-10023-in-bag',
        bag10023: bagCount,
        huanCoinBefore: Number(p.huanCoin ?? 0),
        huanCoinAfter: Number(p.huanCoin ?? 0),
      });
      continue;
    }

    const before = Math.max(0, Math.floor(Number(p.huanCoin ?? 0)));
    const after = before + bagCount;
    totalConverted += bagCount;

    if (apply) {
      p.items = items.filter((x) => String(x?.tempId ?? '') !== '10023');
      p.huanCoin = after;
      p.migrations = p.migrations ?? {};
      p.migrations[MIGRATION_KEY] = new Date().toISOString();
    }

    details.push({
      id: p.id,
      name: p.name,
      action: apply ? 'migrated' : 'dry-run-would-migrate',
      bag10023: bagCount,
      huanCoinBefore: before,
      huanCoinAfter: after,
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
    totalConverted10023: totalConverted,
    springPassPlayers: players.filter((p) => !!p.springPass).length,
    details,
  }, null, 2));
}

main();
