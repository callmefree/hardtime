#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const worldIdx = args.indexOf('--world');
const worldPath = resolve(worldIdx >= 0 && args[worldIdx + 1] ? args[worldIdx + 1] : 'server/data/world.json');

const data = JSON.parse(readFileSync(worldPath, 'utf8'));
const players = Array.isArray(data.players) ? data.players : [];
const jiejingChanges = [];

// Step 1: 把误记入 type 1 的 11007 贡献挪到 type 2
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
  jiejingChanges.push({
    id: p.id,
    name: p.name,
    accountId: p.accountId,
    cost11007: c11007,
    before: { jindu1: j1, jindu2: j2 },
    after: { jindu1: j1 - moved, jindu2: j2 + moved },
    moved,
  });
  st.jindu['1'] = j1 - moved;
  st.jindu['2'] = j2 + moved;
}

// Step 2: 按 accountId 合并 jindu/cost 求和、received 取最大
const byAcc = new Map();
for (const p of players) {
  if (!p?.accountId || !p?.tuanben) continue;
  if (!byAcc.has(p.accountId)) byAcc.set(p.accountId, []);
  byAcc.get(p.accountId).push(p);
}

const accountMerges = [];
for (const [accountId, peers] of byAcc.entries()) {
  if (peers.length <= 1) {
    const st = peers[0].tuanben;
    if (!st.sharedMerged) st.sharedMerged = true;
    continue;
  }
  const merged = {
    jindu: { '1': 0, '2': 0 },
    received: { '1': 0, '2': 0 },
    cost: {},
  };
  for (const p of peers) {
    const st = p.tuanben;
    merged.jindu['1'] += Math.max(0, Math.floor(Number(st.jindu?.['1'] ?? 0) || 0));
    merged.jindu['2'] += Math.max(0, Math.floor(Number(st.jindu?.['2'] ?? 0) || 0));
    merged.received['1'] = Math.max(merged.received['1'], Math.max(0, Math.floor(Number(st.received?.['1'] ?? 0) || 0)));
    merged.received['2'] = Math.max(merged.received['2'], Math.max(0, Math.floor(Number(st.received?.['2'] ?? 0) || 0)));
    for (const [k, v] of Object.entries(st.cost ?? {})) {
      merged.cost[k] = (merged.cost[k] ?? 0) + Math.max(0, Math.floor(Number(v ?? 0) || 0));
    }
  }
  accountMerges.push({
    accountId,
    roles: peers.map((p) => ({ id: p.id, name: p.name, beforeJindu: p.tuanben.jindu, beforeReceived: p.tuanben.received })),
    merged,
  });
  for (const p of peers) {
    p.tuanben.jindu = { ...merged.jindu };
    p.tuanben.received = { ...merged.received };
    p.tuanben.cost = { ...merged.cost };
    p.tuanben.sharedMerged = true;
  }
}

console.log(JSON.stringify({
  worldPath,
  apply,
  jiejingMovedCount: jiejingChanges.length,
  jiejingChanges,
  accountMergeCount: accountMerges.length,
  accountMerges,
}, null, 2));

if (apply && (jiejingChanges.length > 0 || accountMerges.length > 0)) {
  writeFileSync(worldPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}
