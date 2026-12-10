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
import { serverSources, stripComments } from '../lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const argOf = (name, def = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const hasFlag = (name) => argv.includes(name);

const clientDirArg = argOf('--client', 'client-hot');
const clientDir = path.isAbsolute(clientDirArg) ? clientDirArg : path.join(ROOT, clientDirArg);
const serverDirArg = argOf('--server', 'server/src');
const serverDir = path.isAbsolute(serverDirArg) ? serverDirArg : path.join(ROOT, serverDirArg);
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

// 2. 预读服务端源码，建立表名引用索引（剥注释后供值级分支检测）
const srvFiles = serverSources(serverDir);
const tableToFiles = new Map(); // tableName -> [{ rel, src, cleanSrc, lines }]
for (const f of srvFiles) {
  f.lines = f.src.split('\n');
  f.cleanSrc = stripComments(f.src);
  for (const m of f.src.matchAll(/\b([A-Z][A-Za-z0-9_]*Data)\b/g)) {
    const tName = m[1];
    if (!tableToFiles.has(tName)) tableToFiles.set(tName, new Set());
    tableToFiles.get(tName).add(f);
  }
}

// 3. 识别「效果/奖励/规则」类字段与「显示类噪声」字段
const RE_TARGET_COL = /(effect|award|reward|item|drop|gift|box|cost|price|synthesis|resetitem|attr|pars|citiao|talent|rule|cond|skill|buff|passive|formula|coef|rate|prob|ratio|value|bonus|add|damage|heal|limit|max|num|count|score|exp|money|gold|channel)/i;
const RE_IGNORE_COL = /^(id|realId|name|desc|title|tips|icon|iconId|iconSwitch|sort|order|version|verNum|model|anim|sound|bgm|prefab|res|path|url|color|bg|img|text|language|fanyi|comment|note|serverLank|Server)$/i;
const RE_DISPLAY_COL = /(?:Txt|Text|Name|Desc|Des|Tips|Tip|Title|Icon|Sort|Order|Color|Img|Pic|Bg|Anim|Sound|Model|Prefab|Res|Path|Url|Pos|Scale|Size|Show|Display|Label|Notice|Content|Intro|Brief|Str|Language|Fanyi)$/i;
const RE_DISPLAY_EXACT = /^(?:oldPrice|showType|showNum|showAttr|showReward|showItem)$/i;
const RE_IDENT = /^[A-Za-z_][A-Za-z0-9_]{1,}$/;
const RE_FK_ID = /^(?:I\d{5,}|SC\d+|Equip\d+|Task\d+|Map\d+|Npc\d+|Mon\d+|Bs\d+)$/i;

const cfgDir = path.join(ROOT, 'server/data/config');
const txtFiles = fs.existsSync(cfgDir)
  ? fs.readdirSync(cfgDir).filter((f) => f.endsWith('.txt')).sort()
  : [];

const fieldsOut = [];
let unconsumedCount = 0;
let consumedCount = 0;
let unconsumedRuleCount = 0;
let consumedRuleCount = 0;
let unconsumedDisplayCount = 0;
let consumedDisplayCount = 0;
let enumFieldsCount = 0;
let totalEnumValues = 0;
let handledEnumValues = 0;
let unhandledEnumValues = 0;
const allUnhandledValues = [];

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

    const purpose = (RE_DISPLAY_COL.test(col) || RE_DISPLAY_EXACT.test(col)) ? 'display' : 'rule';
    const status = readSites.length > 0 ? 'CONSUMED' : 'UNCONSUMED';
    if (status === 'UNCONSUMED') {
      unconsumedCount++;
      if (purpose === 'rule') unconsumedRuleCount++;
      else unconsumedDisplayCount++;
    } else {
      consumedCount++;
      if (purpose === 'rule') consumedRuleCount++;
      else consumedDisplayCount++;
    }

    // 值级覆盖（对已消费的 rule 类枚举/类型字段自动识别，含 BuffData.channel）
    let valueAudit = null;
    if ((status === 'CONSUMED' || (tableName === 'BuffData' && col === 'channel')) && purpose === 'rule' && nonEmptyRows >= 5) {
      let idRows = 0;
      const valRowCount = new Map();
      const rowTokensList = [];
      for (const row of dataRows) {
        const cells = row.split('`');
        const rawCell = c < cells.length ? cells[c].trim() : '';
        if (!rawCell) continue;
        const rowTokens = new Set();
        for (const part of rawCell.split(/[;|]/)) {
          const tok = part.split(/[,:]/)[0].trim();
          if (tok && RE_IDENT.test(tok) && !RE_FK_ID.test(tok)) {
            rowTokens.add(tok);
          }
        }
        if (rowTokens.size > 0) {
          idRows++;
          rowTokensList.push(rowTokens);
          for (const tok of rowTokens) {
            valRowCount.set(tok, (valRowCount.get(tok) || 0) + 1);
          }
        }
      }
      const fkLikeCount = [...valRowCount.keys()].filter((k) => /\d{3,}$/.test(k)).length;
      const isEnumLike =
        idRows >= 5 &&
        idRows / nonEmptyRows >= 0.7 &&
        valRowCount.size >= 2 &&
        valRowCount.size < nonEmptyRows &&
        valRowCount.size <= 300 &&
        fkLikeCount <= valRowCount.size * 0.5;

      if (isEnumLike) {
        enumFieldsCount++;
        const handledSet = new Set();
        for (const val of valRowCount.keys()) {
          const esc = val.replace(/[$]/g, '\\$');
          const reQuote = new RegExp(`['"\x60]${esc}['"\x60]`);
          const reRefWord = new RegExp(`\\b${esc}\\b`);
          let ok = false;
          for (const sf of srvFiles) {
            if (reQuote.test(sf.cleanSrc)) { ok = true; break; }
          }
          if (!ok) {
            for (const rf of refFiles) {
              if (reRefWord.test(rf.cleanSrc)) { ok = true; break; }
            }
          }
          if (ok) handledSet.add(val);
        }
        let unhandledAffectedRows = 0;
        for (const rTokens of rowTokensList) {
          for (const tok of rTokens) {
            if (!handledSet.has(tok)) { unhandledAffectedRows++; break; }
          }
        }
        const values = [...valRowCount.entries()]
          .map(([value, rows]) => ({ value, rows, handled: handledSet.has(value) }))
          .sort((a, b) => (a.handled === b.handled ? b.rows - a.rows : a.handled ? 1 : -1));
        const unhandledVals = values.filter((v) => !v.handled);
        totalEnumValues += values.length;
        handledEnumValues += handledSet.size;
        unhandledEnumValues += unhandledVals.length;
        for (const uv of unhandledVals) {
          allUnhandledValues.push({ table: tableName, field: col, value: uv.value, rows: uv.rows });
        }
        valueAudit = {
          distinctValues: values.length,
          handledValues: handledSet.size,
          unhandledValues: unhandledVals.length,
          unhandledAffectedRows,
          values,
        };
      }
    }

    fieldsOut.push({
      table: tableName,
      field: col,
      type: (types[c] || '').trim(),
      purpose,
      inClientConfigManager: clientTables.has(tableName),
      tableReferencedInServer,
      totalRows,
      nonEmptyRows,
      status,
      readSites,
      ...(valueAudit ? { valueAudit } : {}),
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
    ruleFields: { total: consumedRuleCount + unconsumedRuleCount, consumed: consumedRuleCount, unconsumed: unconsumedRuleCount },
    displayFields: { total: consumedDisplayCount + unconsumedDisplayCount, consumed: consumedDisplayCount, unconsumed: unconsumedDisplayCount },
    enumFieldsCount,
    totalEnumValues,
    handledEnumValues,
    unhandledEnumValues,
    topUnhandledValues: allUnhandledValues.sort((a, b) => b.rows - a.rows).slice(0, 20),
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
