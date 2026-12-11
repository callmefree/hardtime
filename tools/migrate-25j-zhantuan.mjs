// tools/migrate-25j-zhantuan.mjs —— batch25j RW-030 战团旧台账 zt-task1..3 迁移至 ZhanTuanRewardData 数字 id 并补发（默认 dry-run、幂等）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

function readTable(name) {
  const p = resolve('server/data/config/' + name + '.txt');
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n').filter(Boolean);
  const head = (lines[0] ?? '').split('`');
  return lines.slice(2).map((line) => {
    const parts = line.split('`');
    const o = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
    return o;
  });
}

function parseItems(raw) {
  if (!raw) return [];
  const out = [];
  for (const part of String(raw).split(';')) {
    const [tidRaw, cntRaw] = part.split(',');
    const tid = (tidRaw ?? '').trim();
    const cnt = Number(cntRaw ?? 0);
    if (tid && Number.isFinite(cnt) && cnt > 0) out.push([tid, Math.trunc(cnt)]);
  }
  return out;
}

const byVoc = new Map();
for (const r of readTable('ZhanTuanRewardData')) {
  if (Number(r.verNum ?? 0) !== 0) continue;
  const voc = Math.trunc(Number(r.Vocation ?? 0));
  if (!voc) continue;
  const parts = String(r.conditionPars ?? '').split(',');
  const targetLv = Math.max(1, Math.trunc(Number(parts[1] ?? parts[0] ?? 10) || 10));
  if (!byVoc.has(voc)) byVoc.set(voc, []);
  byVoc.get(voc).push({ id: String(r.id).trim(), targetLv, items: parseItems(r.reward) });
}

const LEGACY_KEYS = ['zt-task1', 'zt-task2', 'zt-task3'];

function applyReward(p, tid, cnt) {
  if (tid === '10002') p.money = (Number(p.money) || 0) + cnt;
  else if (tid === '10004') p.gold = (Number(p.gold) || 0) + cnt;
  else {
    p.items = Array.isArray(p.items) ? p.items : [];
    p.items.push({ uuid: 'mig25j-' + tid + '-' + Date.now() + '-' + p.items.length, tempId: tid, count: cnt, bag: 0, slot: p.items.length });
  }
}

const world = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(world.players) ? world.players : Object.values(world.players ?? {});
let scanned = 0;
let affected = 0;

for (const p of players) {
  scanned++;
  const st = p?.zhantuan;
  if (!st || typeof st !== 'object' || !st.tasks || typeof st.tasks !== 'object') continue;
  const done = new Set(Array.isArray(st.migrated25j) ? st.migrated25j : []);
  const voc = Number(p.vocation) || 1;
  const lv = Math.max(1, Math.floor(Number(p.lv) || 1));
  const rows = byVoc.get(voc) ?? [];
  const changes = [];

  for (let i = 0; i < LEGACY_KEYS.length; i++) {
    const oldKey = LEGACY_KEYS[i];
    if (Number(st.tasks[oldKey] ?? 0) !== 2) continue;
    const row = rows[i];
    if (!row || lv < row.targetLv) {
      changes.push({ oldKey, newId: null, reason: 'below-lv-or-no-row', grants: [] });
      if (apply) delete st.tasks[oldKey];
      continue;
    }
    if (done.has(row.id) || Number(st.tasks[row.id] ?? 0) === 2) {
      if (apply) delete st.tasks[oldKey];
      continue;
    }
    changes.push({ oldKey, newId: row.id, grants: row.items });
    done.add(row.id);
    if (apply) {
      delete st.tasks[oldKey];
      st.tasks[row.id] = 2;
      for (const [tid, cnt] of row.items) applyReward(p, tid, cnt);
    }
  }

  if (changes.length > 0) {
    affected++;
    console.log(`[${apply ? 'APPLY' : 'DRY-RUN'}] player=${p.name ?? p.uid ?? p.id} voc=${voc} lv=${lv} changes=${JSON.stringify(changes)}`);
    if (apply) st.migrated25j = [...done];
  }
}

console.log(`[${apply ? 'APPLY' : 'DRY-RUN'}] world=${worldPath} scanned=${scanned} affected=${affected}`);
if (apply && affected > 0) {
  writeFileSync(worldPath, JSON.stringify(world, null, 2) + '\n', 'utf8');
  console.log('Saved updated world.');
}
