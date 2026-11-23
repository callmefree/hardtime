#!/usr/bin/env node
// Build server/data/official-points.json from the *official client tables* that
// carry real monster coordinates.
//
// Why: the official spawn table lives server-side and is not in the client; the
// closest thing to official truth on disk is the "recommended AFK spot" family:
//   TuiJianGuaJiData.txt           1066 rows  <id> <m1003,136,49> <monsterID> ...
//   TuijianGuajiMonster.txt          60 rows  <id> ... <monsterId> <m1003,126,73>
//   TuijianGuajiMonsterBuLuo.txt     60 rows  same shape
//   TbcTuijianGuajiMonster.txt       19 rows  same shape
// Each row is one (map, x, y, monster) tuple the official client itself ships.
//
// Output: { generatedAt, sources, maps: { m1001: [{ tId, x, y, src }] } }
//
// Usage: node tools/gen-points.mjs [--out server/data/official-points.json] [--check]
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const argOf = (n, d) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const CFG = 'server/data/config';
const OUT = argOf('--out', 'server/data/official-points.json');
const CHECK = argv.includes('--check');

const TABLES = [
  { file: 'TuiJianGuaJiData.txt', tIdCol: 'monsterID' },
  { file: 'TuijianGuajiMonster.txt', tIdCol: 'monsterId' },
  { file: 'TuijianGuajiMonsterBuLuo.txt', tIdCol: 'monsterId' },
  { file: 'TbcTuijianGuajiMonster.txt', tIdCol: 'monsterId' },
];

function readTable(file) {
  const txt = fs.readFileSync(path.join(CFG, file), 'utf8');
  const lines = txt.split(/\r?\n/);
  const hdr = lines[0].split('\x60');
  const rows = [];
  for (const line of lines.slice(3)) {
    if (!line.trim()) continue;
    const c = line.split('\x60');
    const r = {};
    hdr.forEach((h, i) => { r[h] = c[i] ?? ''; });
    rows.push(r);
  }
  return rows;
}

const maps = {};
let total = 0;
const perTable = {};
for (const t of TABLES) {
  const rows = readTable(t.file);
  let n = 0;
  for (const r of rows) {
    const z = String(r.zuobiao ?? '').trim();
    const m = z.split(',');
    if (m.length < 3) continue;
    const mapId = m[0];
    const x = Number(m[1]);
    const y = Number(m[2]);
    const tId = String(r[t.tIdCol] ?? '').trim();
    if (!mapId || !tId || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    (maps[mapId] ||= []).push({ tId, x, y, src: t.file.replace('.txt', '') + ':' + (r.id ?? '') });
    n++; total++;
  }
  perTable[t.file] = n;
}

const out = {
  generatedAt: new Date().toISOString(),
  note: 'official client tables (recommended AFK spots): map,x,y,monsterId tuples. Regenerate with tools/gen-points.mjs',
  sources: perTable,
  maps,
};
const json = JSON.stringify(out, null, 1) + '\n';

if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  console.log('points=' + total + ' maps=' + Object.keys(maps).length + ' in-sync=' + (cur === json));
  process.exit(cur === json ? 0 : 1);
}
fs.writeFileSync(OUT, json);
console.log('wrote ' + OUT + ' points=' + total + ' maps=' + Object.keys(maps).length);
console.log(JSON.stringify(perTable));
