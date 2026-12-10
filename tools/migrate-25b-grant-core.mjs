#!/usr/bin/env node
/**
 * batch25b 存档迁移脚本（RW-001..003）：
 *  - RW-002：清理玩家 bag 0 中误入的 10002/10003/10004，按 scaleGoldMoney/scaleGold 折算回 p.money / p.gold。
 *  - RW-003：对照 TaskData.txt 与玩家 doneTasks，补发此前被 task/grantReward 静默丢弃的 10001/10023/11006/11007/SC*。
 *  - RW-001：grantFwItem 无持久化逐次发奖明细台账（周/日重置），无法从存档反推补发。
 *
 * 用法：
 *   node tools/migrate-25b-grant-core.mjs --world <path> [--apply] [--in-place]
 */
import fs from 'node:fs';
import path from 'node:path';
import { scaleGold, scaleGoldMoney } from '../server/src/core/rates.ts';
import { firstFreeSlot } from '../server/src/core/bagslot.ts';

const MIGRATION_KEY = 'b25bGrantCore';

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

function loadDroppedTaskRewards(taskDataPath) {
  const map = new Map();
  if (!fs.existsSync(taskDataPath)) return map;
  const lines = fs.readFileSync(taskDataPath, 'utf8').split(/\r?\n/);
  const header = (lines[0] || '').split('`');
  const iId = header.indexOf('id');
  const iKind = header.indexOf('finishResult');
  const iPar = header.indexOf('finishResultPars');
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const c = lines[i].split('`');
    const id = c[iId];
    const kinds = (c[iKind] || '').split(';');
    const pars = (c[iPar] || '').split(';');
    const dropped = [];
    for (let j = 0; j < kinds.length; j++) {
      const k = (kinds[j] || '').trim();
      const par = (pars[j] || '').trim();
      if (!k || !par) continue;
      if (k === 'addItem' || k === 'addItem_Vocation' || k === 'addVocationItem') {
        const cols = par.split(',');
        const tid = (cols[0] || '').trim();
        const cnt = Math.max(1, Math.floor(Number(cols[1] || 1) || 1));
        if (tid === '10001' || tid === '10023' || tid === '11006' || tid === '11007' || tid.startsWith('SC')) {
          dropped.push({ tempId: tid, count: cnt });
        }
      }
    }
    if (dropped.length) map.set(id, dropped);
  }
  return map;
}

function addBag0Item(p, tempId, count) {
  p.items = p.items || [];
  const existing = p.items.find((it) => it && it.tempId === tempId && (it.bag ?? 0) === 0);
  if (existing) {
    existing.count = (existing.count || 0) + count;
    return;
  }
  const slot = firstFreeSlot(p.items, 0);
  p.items.push({
    uuid: `m25b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    tempId,
    count,
    bag: 0,
    slot,
  });
}

const { worldPath, apply, inPlace } = parseArgs(process.argv);
const absWorld = path.resolve(worldPath);
const world = JSON.parse(fs.readFileSync(absWorld, 'utf8'));

if (world.migrations?.[MIGRATION_KEY]) {
  console.log(`[migrate-25b] already applied (${MIGRATION_KEY}=${world.migrations[MIGRATION_KEY]}), skip.`);
  process.exit(0);
}

const taskRewards = loadDroppedTaskRewards(path.resolve('server/data/config/TaskData.txt'));
const players = Array.isArray(world.players) ? world.players : [];
const summary = [];

for (const p of players) {
  const changes = [];

  // RW-002: bag 0 mis-entered 10002 / 10003 / 10004
  const items = Array.isArray(p.items) ? p.items : [];
  let addMoney = 0;
  let addGold = 0;
  const kept = [];
  for (const it of items) {
    if (it && (it.bag ?? 0) === 0 && (it.tempId === '10002' || it.tempId === '10003' || it.tempId === '10004')) {
      const cnt = Math.max(0, Math.floor(Number(it.count) || 0));
      if (it.tempId === '10002') {
        const m = scaleGoldMoney(cnt);
        addMoney += m;
        changes.push(`RW-002 移除 bag0 10002x${cnt} -> money+${m}`);
      } else {
        const g = scaleGold(cnt);
        addGold += g;
        changes.push(`RW-002 移除 bag0 ${it.tempId}x${cnt} -> gold+${g}`);
      }
    } else {
      kept.push(it);
    }
  }
  if (addMoney > 0 || addGold > 0) {
    p.items = kept;
    p.money = (p.money || 0) + addMoney;
    p.gold = (p.gold || 0) + addGold;
  }

  // RW-003: doneTasks with dropped 10001 / 10023 / 11006 / 11007 / SC*
  const done = Array.isArray(p.doneTasks) ? p.doneTasks : [];
  for (const taskId of done) {
    const rows = taskRewards.get(taskId);
    if (!rows) continue;
    for (const r of rows) {
      if (r.tempId === '10001') {
        const m = scaleGoldMoney(r.count);
        p.money = (p.money || 0) + m;
        changes.push(`RW-003 补发 ${taskId} 10001x${r.count} -> money+${m}`);
      } else if (r.tempId === '10023') {
        p.huanCoin = (p.huanCoin || 0) + r.count;
        changes.push(`RW-003 补发 ${taskId} 10023x${r.count} -> huanCoin+${r.count}`);
      } else {
        addBag0Item(p, r.tempId, r.count);
        changes.push(`RW-003 补发 ${taskId} ${r.tempId}x${r.count} -> bag0`);
      }
    }
  }

  if (changes.length) {
    summary.push({ id: p.id, name: p.name, changes });
  }
}

console.log(`[migrate-25b] mode=${apply ? (inPlace ? 'APPLY_IN_PLACE' : 'APPLY_NEW_FILE') : 'DRY_RUN'} players=${players.length} affected=${summary.length}`);
for (const row of summary) {
  console.log(`  - ${row.name} (${row.id}): ${row.changes.join('; ')}`);
}
if (!summary.length) {
  console.log('  (无角色需要变更)');
}

if (apply) {
  world.migrations = world.migrations || {};
  world.migrations[MIGRATION_KEY] = new Date().toISOString();
  const outPath = inPlace ? absWorld : absWorld.replace(/\.json$/i, '') + '.migrated.json';
  fs.writeFileSync(outPath, JSON.stringify(world, null, 2));
  console.log('[migrate-25b] wrote:', outPath);
}
