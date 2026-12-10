#!/usr/bin/env node
// tools/migrate-25c-wyweve.mjs —— batch25c 补发迁移：按存档里已有的 wyweve.signed / claimed / pass 已领记录补发当时没发的物品。
// 用法：node tools/migrate-25c-wyweve.mjs [--world <path>] [--apply] [--in-place]
// 默认 dry-run，不写文件；幂等标记：p.migrated25cWyweve = true。
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
let worldPath = 'server/data/world.json';
let apply = false;
let inPlace = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--world' && args[i + 1]) worldPath = args[++i];
  else if (args[i] === '--apply') apply = true;
  else if (args[i] === '--in-place') inPlace = true;
}

function loadTxtTable(file) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const headers = lines[0].split('`');
  const rows = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cols = lines[i].split('`');
    const row = {};
    for (let j = 0; j < headers.length; j++) row[headers[j]] = cols[j] ?? '';
    if (String(row.verNum ?? '1') === '1') rows.push(row);
  }
  return rows;
}

function parseItems(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const out = [];
  for (const part of s.split(';')) {
    const [tid, cntStr] = part.split(',');
    const cnt = Math.max(0, Math.floor(Number(cntStr) || 0));
    if (tid && cnt > 0) out.push([tid.trim(), cnt]);
  }
  return out;
}

const signMap = new Map(loadTxtTable('server/data/config/WYWSignedData.txt').map((r) => [String(r.id).trim(), parseItems(r.item)]));
const leijiMap = new Map(loadTxtTable('server/data/config/WYWSignedAwardData.txt').map((r) => [String(r.id).trim(), parseItems(r.item)]));
const passMap = new Map(loadTxtTable('server/data/config/WYWPassData.txt').map((r) => [String(r.id).trim(), parseItems(r.rewards)]));

const absWorld = path.resolve(worldPath);
const world = JSON.parse(fs.readFileSync(absWorld, 'utf8'));
const players = Array.isArray(world.players) ? world.players : [];

let totalPlayers = 0;
let totalItems = 0;
for (const p of players) {
  if (p.migrated25cWyweve) continue;
  const st = p.wyweve;
  if (!st || typeof st !== 'object') continue;
  const grants = new Map();
  const addItems = (items) => {
    for (const [tid, cnt] of items) grants.set(tid, (grants.get(tid) ?? 0) + cnt);
  };
  for (const id of Array.isArray(st.signed) ? st.signed : []) addItems(signMap.get(String(id)) ?? []);
  for (const id of Array.isArray(st.claimed) ? st.claimed : []) addItems(leijiMap.get(String(id)) ?? []);
  if (st.pass && typeof st.pass === 'object') {
    for (const [k, v] of Object.entries(st.pass)) {
      if (v === 1 && k.startsWith('n:')) addItems(passMap.get(k.slice(2)) ?? []);
    }
  }
  if (grants.size === 0) continue;
  totalPlayers++;
  const summary = [...grants.entries()].map(([tid, cnt]) => {
    totalItems += cnt;
    return `${tid}x${cnt}`;
  });
  console.log(`[migrate-25c] player=${p.id ?? p.name ?? '?'} name=${p.name ?? ''} grants=[${summary.join(', ')}]`);
  if (apply) {
    if (!Array.isArray(p.items)) p.items = [];
    for (const [tid, cnt] of grants.entries()) {
      const existing = p.items.find((i) => i.tempId === tid);
      if (existing) existing.count += cnt;
      else p.items.push({ tempId: tid, count: cnt });
    }
    p.migrated25cWyweve = true;
  }
}

console.log(`[migrate-25c] mode=${apply ? 'APPLY' : 'DRY-RUN'} players=${totalPlayers} totalItems=${totalItems}`);
if (apply) {
  const outPath = inPlace ? absWorld : absWorld.replace(/\.json$/, '.migrated-25c.json');
  fs.writeFileSync(outPath, JSON.stringify(world, null, 2));
  console.log(`[migrate-25c] wrote ${outPath}`);
}
