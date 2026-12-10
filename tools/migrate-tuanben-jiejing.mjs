#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

const data = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(data.players) ? data.players : [];
const changes = [];

for (const p of players) {
  const st = p?.tuanben;
  if (!st || !st.cost || !st.jindu) continue;
  const c11007 = Math.max(0, Math.floor(Number(st.cost['11007'] ?? 0) || 0));
  if (c11007 <= 0) continue;
  const wantMove = c11007 * 5;
  const j1 = Math.max(0, Math.floor(Number(st.jindu['1'] ?? 0) || 0));
  const j2 = Math.max(0, Math.floor(Number(st.jindu['2'] ?? 0) || 0));
  const moved = Math.min(wantMove, j1);
  if (moved <= 0) continue;
  changes.push({
    id: p.id,
    name: p.name,
    cost11007: c11007,
    before: { jindu1: j1, jindu2: j2 },
    after: { jindu1: j1 - moved, jindu2: j2 + moved },
    moved,
  });
  if (apply) {
    st.jindu['1'] = j1 - moved;
    st.jindu['2'] = j2 + moved;
  }
}

console.log(JSON.stringify({ worldPath, apply, count: changes.length, changes }, null, 2));
if (apply && changes.length > 0) {
  writeFileSync(worldPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}
