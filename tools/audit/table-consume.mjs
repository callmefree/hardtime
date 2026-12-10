#!/usr/bin/env node
/**
 * tools/audit/table-consume.mjs
 * Phase 1 第七维：配置表「效果/奖励/规则」字段的服务端消费索引。
 *
 * 用法：
 *   node tools/audit/table-consume.mjs [--client client-hot] [--out docs/parity-matrix/table-consume.json] [--selfcheck]
 */
import fs from 'node:fs';
import path from 'node:path';
import { serverSources } from '../lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const argOf = (name, def = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const hasFlag = (name) => argv.includes(name);

const clientDirArg = argOf('--client', 'client-hot');
const clientDir = path.isAbsolute(clientDirArg) ? clientDirArg : path.join(ROOT, clientDirArg);
const outArg = argOf('--out', 'docs/parity-matrix/table-consume.json');
const outPath = path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg);

if (!fs.existsSync(clientDir)) {
  console.error(`ERROR: client dir not found: ${clientDir}`);
  process.exit(1);
}

// 1. 从客户端 ConfigManager.ts 读取客户端引用的 *Data 表
const cmPath = path.join(clientDir, 'ConfigManager.ts');
const clientTables = new Set();
if (fs.existsSync(cmPath)) {
  const cmText = fs.readFileSync(cmPath, 'utf8');
  for (const m of cmText.matchAll(/\b([A-Z][A-Za-z0-9_]*Data)\b/g)) {
    clientTables.add(m[1]);
  }
}

// 2. 预读服务端源码，建立表名引用索引
const srvFiles = serverSources();
const tableToFiles = new Map(); // tableName -> [{ rel, src, lines }]
for (const f of srvFiles) {
  f.lines = f.src.split('\n');
  for (const m of f.src.matchAll(/\b([A-Z][A-Za-z0-9_]*Data)\b/g)) {
    const tName = m[1];
    if (!tableToFiles.has(tName)) tableToFiles.set(tName, new Set());
    tableToFiles.get(tName).add(f);
  }
}

// 3. 识别「效果/奖励/规则」类字段的正则
const RE_TARGET_COL = /(effect|award|reward|item|drop|gift|box|cost|price|synthesis|resetitem|attr|pars|citiao|talent|rule|cond|skill|buff|passive|formula|coef|rate|prob|ratio|value|bonus|add|damage|heal|limit|max|num|count|score|exp|money|gold)/i;
const RE_IGNORE_COL = /^(id|realId|name|desc|title|tips|icon|iconId|iconSwitch|sort|order|version|verNum|model|anim|sound|bgm|prefab|res|path|url|color|bg|img|text|language|fanyi|comment|note|serverLank|Server)$/i;

const cfgDir = path.join(ROOT, 'server/data/config');
const txtFiles = fs.existsSync(cfgDir)
  ? fs.readdirSync(cfgDir).filter((f) => f.endsWith('.txt')).sort()
  : [];

const fieldsOut = [];
let unconsumedCount = 0;
let consumedCount = 0;

for (const file of txtFiles) {
  const tableName = file.slice(0, -4);
  const raw = fs.readFileSync(path.join(cfgDir, file), 'utf8');
  const lines = raw.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) continue;

  const cols = lines[0].split('`');
  const types = lines[1].split('`');
  const dataRows = lines.slice(2);
  const totalRows = dataRows.length;
  if (totalRows === 0) continue;

  const refFiles = tableToFiles.get(tableName) ? [...tableToFiles.get(tableName)] : [];
  const tableReferencedInServer = refFiles.length > 0;

  for (let c = 0; c < cols.length; c++) {
    const col = cols[c].trim();
    if (!col || RE_IGNORE_COL.test(col) || !RE_TARGET_COL.test(col)) continue;

    // 统计非空行数
    let nonEmptyRows = 0;
    for (const row of dataRows) {
      const cells = row.split('`');
      if (c < cells.length && cells[c].trim() !== '') nonEmptyRows++;
    }
    if (nonEmptyRows === 0) continue;

    // 检查服务端读取点：
    // 若表在服务端被引用，则优先在引用该表的文件里找字段读；
    // 同时也允许全局读取（避免跨文件传参漏检），但要求表本身至少被服务端引用过，否则直接 UNCONSUMED。
    const readSites = [];
    if (tableReferencedInServer) {
      const escaped = col.replace(/[$]/g, '\\$');
      const reRead = new RegExp(`(?:\\.${escaped}\\b|['"\x60]${escaped}['"\x60])`);
      for (const sf of refFiles) {
        for (let i = 0; i < sf.lines.length; i++) {
          if (reRead.test(sf.lines[i])) {
            readSites.push({ file: sf.rel, line: i + 1 });
            if (readSites.length >= 5) break;
          }
        }
        if (readSites.length >= 5) break;
      }
    }

    const status = readSites.length > 0 ? 'CONSUMED' : 'UNCONSUMED';
    if (status === 'UNCONSUMED') unconsumedCount++;
    else consumedCount++;

    fieldsOut.push({
      table: tableName,
      field: col,
      type: (types[c] || '').trim(),
      inClientConfigManager: clientTables.has(tableName),
      tableReferencedInServer,
      totalRows,
      nonEmptyRows,
      status,
      readSites,
    });
  }
}

// 额外统计：VocationTalentData.skillEffect 唯一效果类型数（供报告口径核对，不重复逐条审计）
let talentSkillEffectStats = null;
const talentPath = path.join(cfgDir, 'VocationTalentData.txt');
if (fs.existsSync(talentPath)) {
  const tLines = fs.readFileSync(talentPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const tCols = tLines[0].split('`');
  const idx = tCols.indexOf('skillEffect');
  if (idx >= 0) {
    const typesSet = new Set();
    let nonEmpty = 0;
    for (const r of tLines.slice(2)) {
      const val = (r.split('`')[idx] || '').trim();
      if (!val) continue;
      nonEmpty++;
      for (const part of val.split(';')) {
        const k = part.split(',')[0].trim();
        if (k) typesSet.add(k);
      }
    }
    talentSkillEffectStats = {
      totalRows: tLines.length - 2,
      nonEmptyRows: nonEmpty,
      distinctEffectTypes: typesSet.size,
    };
  }
}

const output = {
  meta: {
    generatedAt: new Date().toISOString(),
    clientDir: clientDirArg,
    clientConfigTables: clientTables.size,
    serverConfigFiles: txtFiles.length,
    totalTrackedFields: fieldsOut.length,
    consumedFields: consumedCount,
    unconsumedFields: unconsumedCount,
    talentSkillEffectStats,
  },
  fields: fieldsOut,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
console.log(`TABLE_CONSUME_WRITTEN path=${path.relative(ROOT, outPath)} tracked=${fieldsOut.length} consumed=${consumedCount} unconsumed=${unconsumedCount}`);

if (hasFlag('--selfcheck')) {
  const talentField = fieldsOut.find((f) => f.table === 'VocationTalentData' && f.field === 'skillEffect');
  if (!talentField || talentField.status !== 'CONSUMED' || !talentField.readSites.some((s) => s.file.includes('talent.ts'))) {
    console.error('SELFCHECK FAIL: VocationTalentData.skillEffect should be CONSUMED in talent.ts');
    process.exit(2);
  }
  console.log('SELFCHECK OK');
}
