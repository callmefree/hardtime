#!/usr/bin/env node
// 21A 存档迁移：把被 pType 误判劈到另一装备页的已穿装备搬回当前装备页。
//
// 背景（/workspace/.tmp/21a/report.md）：C2S_52 改前用配表 pType 当目标页，导致同一套装备分布在
// bag2（bodyEquip1/冒险页）与 bag3（bodyEquip2/挑战页）两页；客户端只显示 p.equipUse 那一页，
// 另一页的件既看不见也不计战斗属性（combatstat/equipHpOf/equipLvOf 只算当前页）。
//
// 纪律：
//   · 默认 **audit 模式**（只读、只打印/写报告，不碰 world.json）；--apply 才落盘，且先写 .bak 备份。
//   · 只在隔离服验证过；v01 存档**不执行**（本批不部署、不重启 v01）。
//   · 只搬「当前页同槽位空闲」的件；同槽位已被占用时退到装备包（bag4）第一个空位并记 parked，
//     绝不覆盖任何一件装备（宁可留在包里也不丢）。
//   · 槽位越界（<0 或 >=16）的件按 parked 处理。
//
// 用法：
//   node tools/repair/b21a-equip-page-split.mjs --world /workspace/.tmp/21a/v01-world.json            # 只审计
//   node tools/repair/b21a-equip-page-split.mjs --world <隔离副本> --apply --out report.json          # 真迁移
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const arg = (k, d = null) => { const i = argv.indexOf('--' + k); return i >= 0 ? (argv[i + 1] ?? true) : d; };
const WORLD = arg('world');
const APPLY = argv.includes('--apply');
const OUT = arg('out', null);
const SLOT_MAX = 15; // BodyEquipParts 0..15（client-hot/ItemConst.ts）
if (!WORLD) { console.error('usage: --world <world.json> [--apply] [--out report.json]'); process.exit(2); }

const w = JSON.parse(readFileSync(WORLD, 'utf8'));
const players = w.players ?? [];
const bagOf = (p, b) => (p.items ?? []).filter((x) => (x.bag ?? 0) === b);
const pageOf = (p) => {
  const use = Number(p.equipUse);
  if (use === 2 || use === 3) return use;
  const has = (b) => bagOf(p, b).length > 0;
  return has(3) || !has(2) ? 3 : 2;
};
const firstFree = (p, b) => {
  const used = new Set(bagOf(p, b).map((x) => Number(x.slot)).filter((s) => s >= 0));
  for (let i = 0; i < 400; i++) if (!used.has(i)) return i;
  return 400;
};

const report = { world: WORLD, applied: APPLY, at: new Date().toISOString(), players: [] };
let nMove = 0;
let nPark = 0;
for (const p of players) {
  const page = pageOf(p);
  const other = page === 2 ? 3 : 2;
  const stray = bagOf(p, other);
  if (!stray.length) continue;
  const rows = [];
  for (const it of stray) {
    const slot = Number(it.slot);
    const sameSlotFree = Number.isInteger(slot) && slot >= 0 && slot <= SLOT_MAX
      && !bagOf(p, page).some((x) => x !== it && Number(x.slot) === slot);
    if (sameSlotFree) {
      rows.push({ uuid: it.uuid, tempId: it.tempId, from: [other, slot], to: [page, slot], action: 'move' });
      if (APPLY) { it.bag = page; it.slot = slot; }
      nMove++;
    } else {
      const free = firstFree(p, 4);
      rows.push({ uuid: it.uuid, tempId: it.tempId, from: [other, slot], to: [4, free], action: 'parked' });
      if (APPLY) { it.bag = 4; it.slot = free; }
      nPark++;
    }
  }
  report.players.push({ id: p.id, name: p.name, lv: p.lv, equipUse: p.equipUse ?? null, page, strayPage: other, rows });
}

const lines = report.players.map((r) => `  ${r.name ?? '?'}(${r.id}) lv${r.lv} equipUse=${r.equipUse} page=${r.page} 杂页=${r.strayPage}`
  + r.rows.map((x) => `\n     ${x.action} ${x.tempId} ${x.from.join('#')} -> ${x.to.join('#')}`).join(''));
console.log(`[b21a] ${APPLY ? 'APPLY' : 'AUDIT'} ${WORLD}：${report.players.length} 个角色有跨页分叉，搬回 ${nMove} 件，停包 ${nPark} 件`);
if (lines.length) console.log(lines.join('\n'));
report.summary = { players: report.players.length, move: nMove, parked: nPark };
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 2));
if (APPLY) {
  copyFileSync(WORLD, WORLD + '.b21a.bak');
  writeFileSync(WORLD, JSON.stringify(w));
  console.log('[b21a] 已写回 ' + WORLD + '（备份 ' + WORLD + '.b21a.bak）');
} else {
  console.log('[b21a] 只审计，未改存档（加 --apply 才落盘）');
}