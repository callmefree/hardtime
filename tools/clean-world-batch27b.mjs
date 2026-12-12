#!/usr/bin/env node
// Batch 27B 存档清洗：BG-001 count=null/NaN 行 + BG-002 bag∈{2,3} 非装备行。
// 默认 dry-run；--apply 写出文件（需 --world 指定输入，可选 --out 指定输出）；--in-place 原地改（先备份 .bak27b）。
// 幂等：清洗后行 count 为有限正数/<装备页回装备包>，重复跑 0 变化。
// 用法:
//   node tools/clean-world-batch27b.mjs [--world server/data/world.json] [--apply] [--out OUT] [--in-place]
//   node tools/clean-world-batch27b.mjs --world IN --apply --out OUT
// 判定口径:
//   - count 坏行: count===null || (typeof count!=='number') || !Number.isFinite(count) => count=1（原持有至少 1 件的语义兜底，装备恒 1）
//   - count 非正整数但有限（如 0/负/小数）单独计数，apply 时: count<=0 删除行，小数 floor 后 <=0 删除否则取整。
//   - 非装备已穿页: bag∈{2,3} 且 !(tempId 是 E/F 且 EquipsData 有行且 place 非空) => 移回 bag=4 并复用空 slot（同玩家内 firstFreeSlot 口径）；无空位时保留并告警。
//   - 挂牌 auction[] count/price 坏行同 count 口径计数（BG-001 同类 164 面）：apply 时删除坏挂牌并告警（不回滚背包）。
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const apply = has('--apply');
const inPlace = has('--in-place');
const worldPath = val('--world') || 'server/data/world.json';
const outPath = val('--out') || null;
if (inPlace && !apply) { console.error('FAIL: --in-place 需配合 --apply'); process.exit(2); }
if (!existsSync(worldPath)) { console.error('FAIL: world 不存在 ' + worldPath); process.exit(2); }

// EquipsData 真源：仅用 tempId/place 两列判装备（与服务端 equips.ts 同表同口径，但脚本不 import TS）。
const SEP = String.fromCharCode(96);
function equipPlaceLen() {
  const map = new Map();
  try {
    const lines = readFileSync(join(process.cwd(), 'server/data/config/EquipsData.txt'), 'utf8').split('\n');
    const hdr = lines[0].split(SEP).map((h) => h.trim());
    const ti = hdr.indexOf('tempId'); const pi = hdr.indexOf('place');
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].split(SEP);
      const tid = c[ti]; if (!tid) continue;
      const place = String(c[pi] ?? '').split(/[,;]/).map((x) => x.trim()).filter((x) => x !== '');
      map.set(tid, place.length);
    }
  } catch (e) { console.error('WARN EquipsData 读取失败: ' + e.message); }
  return map;
}
const equipPlace = equipPlaceLen();
const isEquip = (tempId) => {
  const t = String(tempId ?? '');
  if (!(t.startsWith('E') || t.startsWith('F'))) return false;
  const n = equipPlace.get(t);
  return typeof n === 'number' && n > 0;
};

const data = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(data.players) ? data.players : [];

const detail = [];
let badCountNull = 0, badCountNonNum = 0, badCountNonPos = 0, badCountFrac = 0, wornNonEquip = 0, wornNoSlot = 0;
let auctionBad = 0, playersTouched = 0;

function firstFreeSlot(items, bag, skip) {
  const used = new Set(items.filter((x) => x !== skip && (x.bag ?? 0) === bag).map((x) => x.slot ?? -1));
  for (let s = 0; s < 4096; s++) if (!used.has(s)) return s;
  return -1;
}

for (const p of players) {
  const items = Array.isArray(p.items) ? p.items : [];
  let touched = false;
  const toRemove = new Set();
  // 先迁非装备已穿页（用当前占用算空位），再洗 count（删除行优先于迁移动作）。
  for (const it of items) {
    const bag = it.bag ?? 0;
    if ((bag === 2 || bag === 3) && !isEquip(it.tempId)) {
      wornNonEquip++; touched = true;
      detail.push({ player: p.id || p.name || '?', uuid: it.uuid, tempId: it.tempId, kind: 'worn-nonequip', fromBag: bag, fromSlot: it.slot ?? null, countRaw: it.count ?? null });
      if (apply) {
        const s = firstFreeSlot(items, 4, it);
        if (s < 0) { wornNoSlot++; } else { it.bag = 4; it.slot = s; }
      }
    }
  }
  for (const it of items) {
    const c = it.count;
    let kind = null, fixed = null, remove = false;
    if (c === null) { kind = 'count-null'; badCountNull++; fixed = 1; }
    else if (typeof c !== 'number' || !Number.isFinite(c)) { kind = 'count-nonnumber'; badCountNonNum++; fixed = 1; }
    else if (!Number.isInteger(c)) { kind = 'count-frac'; badCountFrac++; const f = Math.floor(c); if (f <= 0) remove = true; else fixed = f; }
    else if (c <= 0) { kind = 'count-nonpositive'; badCountNonPos++; remove = true; }
    if (kind) {
      touched = true;
      detail.push({ player: p.id || p.name || '?', uuid: it.uuid, tempId: it.tempId, kind, fromBag: it.bag ?? 0, fromSlot: it.slot ?? null, countRaw: c, fixed, remove });
      if (apply) { if (remove) toRemove.add(it); else it.count = fixed; }
    }
  }
  if (apply && toRemove.size) p.items = items.filter((x) => !toRemove.has(x));
  if (touched) playersTouched++;
}
const auction = Array.isArray(data.auction) ? data.auction : [];
const auctionRemove = new Set();
for (const a of auction) {
  const bad = (v) => typeof v !== 'number' || !Number.isFinite(v) || !Number.isInteger(v) || v <= 0;
  if (bad(a.count) || bad(a.price)) {
    auctionBad++; touchedAuctionReport(a);
    detail.push({ player: '(auction)', uuid: a.id, tempId: a.tempId, kind: 'auction-bad', countRaw: a.count ?? null, priceRaw: a.price ?? null });
    if (apply) auctionRemove.add(a);
  }
}
function touchedAuctionReport() {}
if (apply && auctionRemove.size) data.auction = auction.filter((x) => !auctionRemove.has(x));

const summary = { world: worldPath, apply, inPlace, out: outPath || (inPlace ? worldPath : null), players: players.length, playersTouched, badCountNull, badCountNonNum, badCountNonPos, badCountFrac, wornNonEquip, wornNoSlot, auctionBad, totalRows: detail.length, equipTableRows: equipPlace.size };
console.log(JSON.stringify(summary, null, 2));
console.log('DETAIL ' + detail.length + ' rows');
for (const d of detail) console.log(JSON.stringify(d));

if (apply) {
  const dest = inPlace ? worldPath : (outPath || null);
  if (!dest) { console.error('FAIL: --apply 需 --out OUT 或 --in-place'); process.exit(2); }
  if (inPlace) copyFileSync(worldPath, worldPath + '.bak27b');
  writeFileSync(dest, JSON.stringify(data));
  console.log(JSON.stringify({ written: dest, backup: inPlace ? worldPath + '.bak27b' : null }));
} else {
  console.log(JSON.stringify({ dryRun: true, note: '未写文件；加 --apply --out OUT 或 --apply --in-place 执行清洗' }));
}
