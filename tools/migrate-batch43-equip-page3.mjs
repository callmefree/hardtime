// tools/migrate-batch43-equip-page3.mjs — batch43（2026-12-15）：老号整体迁装备第 3 页（冒险页 bag=2 → 挑战页 bag=3）。
//
// 背景：18D 之前创建的老号落成 equipUse=2 + 已穿装备在 bag=2；官方新号默认 equipUse=3 + bag=3。
// batch41 已让 20029 按实际 equipUse 动态下发，本脚本按用户 2026-12-15 拍板的方案 a 把老号统一迁到第 3 页：
//   1) 所有 equipUse != 3 的角色置 equipUse=3；
//   2) 这些角色的 bag=2 已穿装备逐件迁到 bag=3 同槽位（uuid/tempId/其它字段原样不动）；
//   3) 若待迁角色的 bag=3 已有装备（与统计不符）或 bag=2 同槽位重复，立即停下报告，绝不覆盖；
//   4) 迁移前后逐角色核对已穿件数/槽位/属性（maxHp/minAtk/maxAtk/defense/zhanli），差异必须为 0。
//
// 用法：
//   node --experimental-strip-types tools/migrate-batch43-equip-page3.mjs [--world path]            # dry-run（默认）
//   node --experimental-strip-types tools/migrate-batch43-equip-page3.mjs --world path --apply    # 写入（先备份 .bak-batch43-<UTC时间戳>）
//
// 幂等：重跑时 equipUse != 3 与 bag=2 均为 0，输出 NOOP 不写文件。
// 注意：本脚本必须带 --experimental-strip-types（属性核对会 import server/src 的 TS 计算函数）。
import { readFileSync, writeFileSync, existsSync, copyFileSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const wi = args.indexOf('--world');
const worldPath = resolve(wi >= 0 && args[wi + 1] ? args[wi + 1] : 'server/data/world.json');
if (!existsSync(worldPath)) { console.log('WORLD_MISSING ' + worldPath); process.exit(2); }

const progress = await import('../server/src/core/progress.ts');
const combat = await import('../server/src/modules/shared/combat/combatstat.ts');
const pv = await import('../server/src/core/playerview.ts');

const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
const clone = (x) => JSON.parse(JSON.stringify(x));
const isEquipTemp = (tempId) => /^[EF]/.test(String(tempId ?? ''));

// 其它字段引用审计：equipUse 只应存在于 players[].equipUse；skillPreset 存档结构只有 idx/names。
function collectEquipUse(o, path, out) {
  if (!o || typeof o !== 'object') return;
  for (const [k, v] of Object.entries(o)) {
    const np = path ? path + '.' + k : k;
    if (k === 'equipUse') out.push(np);
    collectEquipUse(v, np, out);
  }
}
const equipUsePaths = [];
collectEquipUse(world, '', equipUsePaths);
const otherRefs = equipUsePaths.filter((x) => !/^players\.\d+\.equipUse$/.test(x));
const skillPresetWithEquipUse = players.filter((p) => p.skillPreset && Object.prototype.hasOwnProperty.call(p.skillPreset, 'equipUse')).length;
const strenPrefixHist = {};
for (const p of players) for (const k of Object.keys(p.strengLvs ?? {})) {
  const pre = String(k).split(':')[0];
  strenPrefixHist[pre] = (strenPrefixHist[pre] || 0) + 1;
}

function snapshotOf(p) {
  const bag = pv.wornEquipBag(p);
  const worn = (p.items ?? []).filter((x) => (x.bag ?? 0) === bag);
  const slots = worn.map((x) => ({ slot: x.slot, uuid: x.uuid, tempId: x.tempId }))
    .sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0) || String(a.uuid ?? '').localeCompare(String(b.uuid ?? '')));
  const c = combat.combatStatsOf(p);
  return {
    id: p.id, name: p.name ?? '', lv: p.lv,
    equipUse: p.equipUse === undefined ? 'undefined' : p.equipUse,
    wornBag: bag,
    equipCount: worn.length,
    slots,
    maxHp: progress.maxHpOf(p),
    minAtk: c.minAtk, maxAtk: c.maxAtk, defense: c.defense,
    zhanli: pv.zhanliOf(p),
  };
}

const before = new Map();
for (const p of players) before.set(p.id, snapshotOf(clone(p)));

const hist = {};
let bag2Players = 0, bag2Items = 0, bag3Players = 0, bag3Items = 0;
const conflicts = [];
const plan = [];
for (const p of players) {
  const key = p.equipUse === undefined ? 'undefined' : String(p.equipUse);
  hist[key] = (hist[key] || 0) + 1;
  const items = Array.isArray(p.items) ? p.items : [];
  const bag2 = items.filter((it) => Number(it.bag) === 2);
  const bag3 = items.filter((it) => Number(it.bag) === 3);
  if (bag2.length) bag2Players++;
  bag2Items += bag2.length;
  if (bag3.length) bag3Players++;
  bag3Items += bag3.length;
  const needsEquipUse = p.equipUse !== 3;
  const needsBagMove = bag2.length > 0;
  if (!needsEquipUse && !needsBagMove) continue;
  // 非装备混进 bag=2 也按已穿页迁移，但要把 tempId 列出供人工核对。
  const nonEquip = bag2.filter((it) => !isEquipTemp(it.tempId));
  if (nonEquip.length) conflicts.push({ id: p.id, name: p.name, type: 'bag2-non-equip', rows: nonEquip.map((x) => ({ slot: x.slot, tempId: x.tempId, uuid: x.uuid })) });
  // 任务硬约束：待迁角色 bag=3 若已有装备（与统计不符）就停下报告，不覆盖。
  if (bag3.length) conflicts.push({ id: p.id, name: p.name, type: 'bag3-not-empty', rows: bag3.map((x) => ({ slot: x.slot, tempId: x.tempId, uuid: x.uuid })) });
  const seenSlots = new Map();
  for (const it of bag2) {
    const s = Number(it.slot);
    if (seenSlots.has(s)) conflicts.push({ id: p.id, name: p.name, type: 'bag2-duplicate-slot', slot: s, rows: [seenSlots.get(s), it].map((x) => ({ slot: x.slot, tempId: x.tempId, uuid: x.uuid })) });
    else seenSlots.set(s, it);
  }
  plan.push({ id: p.id, name: p.name ?? '', lv: p.lv, equipUsePre: p.equipUse === undefined ? 'undefined' : p.equipUse, needsEquipUse, bag2Rows: bag2.length });
}

console.log('MODE ' + (apply ? 'APPLY' : 'DRYRUN') + ' world=' + worldPath + ' players=' + players.length);
console.log('AUDIT equipUseHist=' + JSON.stringify(hist) + ' bag2Players=' + bag2Players + ' bag2Items=' + bag2Items + ' bag3Players=' + bag3Players + ' bag3Items=' + bag3Items + ' otherEquipUseRefs=' + otherRefs.length + ' skillPresetWithEquipUse=' + skillPresetWithEquipUse + ' strengLvsKeys=' + JSON.stringify(strenPrefixHist));
if (otherRefs.length) console.log('OTHER_EQUIPUSE_REFS ' + JSON.stringify(otherRefs));
console.log('PLAN affectedPlayers=' + plan.length + ' equipUseChanged=' + plan.filter((x) => x.needsEquipUse).length + ' bag2ItemsToMove=' + plan.reduce((n, x) => n + x.bag2Rows, 0));

if (conflicts.length) {
  console.log('CONFLICT_TOTAL ' + conflicts.length);
  for (const c of conflicts) console.log('CONFLICT ' + JSON.stringify(c));
  console.log('ABORT conflicts found; no file written');
  process.exit(3);
}

// 内存中迁移（写盘前即可做前后属性对照）。
for (const p of players) {
  if (p.equipUse !== 3) p.equipUse = 3;
  for (const it of p.items ?? []) {
    if (Number(it.bag) === 2) it.bag = 3;
  }
}

let diffTotal = 0;
const rows = [];
for (const p of players) {
  const b = before.get(p.id);
  const a = snapshotOf(clone(p));
  const fields = ['equipCount', 'maxHp', 'minAtk', 'maxAtk', 'defense', 'zhanli'];
  const diffs = [];
  for (const f of fields) if (b[f] !== a[f]) diffs.push(f + ':' + b[f] + '->' + a[f]);
  if (JSON.stringify(b.slots) !== JSON.stringify(a.slots)) diffs.push('slots:' + JSON.stringify(b.slots) + '->' + JSON.stringify(a.slots));
  diffTotal += diffs.length;
  const changed = b.equipUse !== a.equipUse || b.slots.some((x, i) => a.slots[i]?.uuid !== x.uuid);
  rows.push({ b, a, diffs, changed });
  console.log('ROW ' + JSON.stringify({
    id: p.id, name: p.name ?? '', lv: p.lv, changed,
    equipUse: String(b.equipUse) + '->' + String(a.equipUse),
    wornBag: b.wornBag + '->' + a.wornBag,
    equipCount: b.equipCount + '->' + a.equipCount,
    slots: a.slots.map((x) => x.slot + ':' + x.tempId).join(','),
    maxHp: b.maxHp + '->' + a.maxHp,
    minAtk: b.minAtk + '->' + a.minAtk,
    maxAtk: b.maxAtk + '->' + a.maxAtk,
    defense: b.defense + '->' + a.defense,
    zhanli: b.zhanli + '->' + a.zhanli,
    diff: diffs.length, diffs,
  }));
}
console.log('ATTR_DIFF_TOTAL ' + diffTotal);
if (diffTotal > 0) { console.log('ABORT attribute diff != 0; no file written'); process.exit(4); }

if (!apply) { console.log('DRYRUN_OK not written (add --apply to write)'); process.exit(0); }

const changedPlayers = plan.length;
if (changedPlayers === 0) { console.log('NOOP already migrated; nothing written'); process.exit(0); }

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const backupPath = worldPath + '.bak-batch43-' + stamp;
copyFileSync(worldPath, backupPath);
const tmp = worldPath + '.tmp-batch43';
writeFileSync(tmp, JSON.stringify(world));
renameSync(tmp, worldPath);

// 落盘后回读校验：equipUse 全 3、bag=2 全空、bag=3 件数=迁移前 bag=2 件数。
const check = JSON.parse(readFileSync(worldPath, 'utf8'));
const checkPlayers = Array.isArray(check.players) ? check.players : Object.values(check.players ?? {});
const badEquipUse = checkPlayers.filter((p) => p.equipUse !== 3).length;
const leftBag2 = checkPlayers.reduce((n, p) => n + (p.items ?? []).filter((it) => Number(it.bag) === 2).length, 0);
const bag3Total = checkPlayers.reduce((n, p) => n + (p.items ?? []).filter((it) => Number(it.bag) === 3).length, 0);
console.log('WRITTEN ' + worldPath + ' backup=' + backupPath);
console.log('POSTCHECK badEquipUse=' + badEquipUse + ' leftBag2=' + leftBag2 + ' bag3Total=' + (bag3Items + bag2Items) + ' actualBag3Total=' + bag3Total);
if (badEquipUse !== 0 || leftBag2 !== 0 || bag3Total !== bag3Items + bag2Items) { console.log('POSTCHECK_FAILED restore from ' + backupPath); process.exit(5); }
console.log('APPLY_OK');
