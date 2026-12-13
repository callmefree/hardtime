// tools/migrate-29d-fuwen-bag9.mjs — batch29d BG-015 存量迁移：IFW 符文本体 bag!=9 → bag=9 且 slot 按 9 号包顺序重排。
//
// 背景：Batch29D 前符文抽中落 0 号包（bag=0），登录不下发 9 号包，符文背包永远看不见。
// 代码侧已归一（effectiveBag packageType=9⇒9 + pushBag0 按 packageType 分流落 9），
// 本脚本把存量行 bag=9 落盘对齐 firstFreeSlot 的存档口径（原 firstFreeSlot 只认 it.bag）。
//
// 判据：tempId 以 IFW 开头（ItemData mainType=20 / packageType=9，全 1500 行实证）且 bag!=9。
// 重排：同玩家 9 号包现有行 slot 保留；待迁行按 (原 slot, uuid) 排序依次占最小空位（容量 1200 内优先，溢出续排）。
// 同种多行（count>1 或多行同 tempId）保持单行 count 不变，不合并、不删行。
// 默认 dry-run（不写文件）；--apply 写回（先备份 .bak）；--in-place 同 --apply。
// 幂等：重跑时 bag!=9 的 IFW 应为 0。
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply') || args.includes('--in-place');
const wi = args.indexOf('--world');
const worldPath = resolve(wi >= 0 && args[wi + 1] ? args[wi + 1] : 'server/data/world.json');
if (!existsSync(worldPath)) { console.log('WORLD_MISSING ' + worldPath); process.exit(2); }
const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});

const CAP9 = 1200; // ConstantData runePackage（client getCountByIndexX(9) 同口径）
const isRune = (tempId) => typeof tempId === 'string' && tempId.startsWith('IFW');

let affectedPlayers = 0;
let migratedRows = 0;
let migratedUnits = 0;
const perPlayer = [];

for (const p of players) {
  const items = Array.isArray(p.items) ? p.items : [];
  const pending = items.filter((it) => isRune(it.tempId) && (it.bag ?? 0) !== 9);
  if (!pending.length) continue;
  // 9 号包现有占位（已在 9 的行）保留原 slot；待迁行排序后依次占最小空位。
  const used = new Set();
  let maxSlot = -1;
  for (const it of items) {
    if ((it.bag ?? 0) !== 9) continue;
    const s = it.slot;
    if (typeof s === 'number' && s >= 0) { used.add(s); if (s > maxSlot) maxSlot = s; }
  }
  pending.sort((a, b) => ((a.slot ?? 0) - (b.slot ?? 0)) || String(a.uuid ?? '').localeCompare(String(b.uuid ?? '')));
  let rows = 0, units = 0;
  for (const it of pending) {
    let s = 0;
    while (s < CAP9 && used.has(s)) s++;
    if (s >= CAP9) { s = Math.max(maxSlot + 1, CAP9); while (used.has(s)) s++; }
    used.add(s);
    if (s > maxSlot) maxSlot = s;
    if (apply) { it.bag = 9; it.slot = s; }
    rows++; units += Number(it.count) || 0;
  }
  affectedPlayers++; migratedRows += rows; migratedUnits += units;
  perPlayer.push({ id: p.id, name: p.name, rows, units });
}

console.log('MODE ' + (apply ? 'APPLY' : 'DRYRUN') + ' world=' + worldPath + ' players=' + players.length + ' affectedPlayers=' + affectedPlayers + ' migratedRows=' + migratedRows + ' migratedUnits=' + migratedUnits);
for (const r of perPlayer) console.log('PLAYER ' + r.id + ' ' + (r.name ?? '-') + ' rows=' + r.rows + ' units=' + r.units + ' ->bag9');
if (apply) {
  if (migratedRows > 0) copyFileSync(worldPath, worldPath + '.bak-29d');
  writeFileSync(worldPath, JSON.stringify(world));
  console.log('WRITTEN ' + worldPath + (migratedRows > 0 ? ' backup=' + worldPath + '.bak-29d' : ' (no-op)'));
} else console.log('DRYRUN not written (add --apply to write)');
