#!/usr/bin/env node
/**
 * tools/audit/grant-paths.mjs
 * Phase 1 发奖/扣费路径及道具类型判定静态扫描。
 *
 * 用法：
 *   node tools/audit/grant-paths.mjs [--client client-hot-486] [--server server/src] [--out docs/parity-matrix/grant-paths.md] [--selfcheck]
 */
import fs from 'node:fs';
import path from 'node:path';
import { serverSources, matchBrace, stripComments } from '../lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const argv = process.argv.slice(2);
const argOf = (name, def = '') => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def;
};
const hasFlag = (name) => argv.includes(name);

const clientDirArg = argOf('--client', 'client-hot-486');
const clientDir = path.isAbsolute(clientDirArg) ? clientDirArg : path.join(ROOT, clientDirArg);
const serverDirArg = argOf('--server', 'server/src');
const serverDir = path.isAbsolute(serverDirArg) ? serverDirArg : path.join(ROOT, serverDirArg);
const outArg = argOf('--out', 'docs/parity-matrix/grant-paths.md');
const outPath = path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg);

if (!fs.existsSync(clientDir)) {
  console.error(`ERROR: client dir not found: ${clientDir}`);
  process.exit(1);
}

// 1. 读取客户端 ItemConst.ts (FAKE_ITEM / ITEM_ID) 与 MoneyTopView.ts (net_*Coin)
const fakeItems = new Map(); // id -> key
const itemConstPath = path.join(clientDir, 'ItemConst.ts');
if (fs.existsSync(itemConstPath)) {
  const txt = fs.readFileSync(itemConstPath, 'utf8');
  const m = txt.match(/e\("FAKE_ITEM",\{([^}]+)\}\)/);
  if (m) {
    for (const kv of m[1].matchAll(/([A-Za-z0-9_]+):"([^"]+)"/g)) {
      fakeItems.set(kv[2], kv[1]);
    }
  }
}

// 2. 读取 ItemData.txt（区分纯数字 ID 中的虚拟货币 vs 背包道具）
const itemDataPath = path.join(ROOT, 'server/data/config/ItemData.txt');
const itemRows = new Map(); // tempId -> { tempId, name, mainType, mainTypeName, basicMP1Id, basicMP1Par, isinBag, packageType }
if (fs.existsSync(itemDataPath)) {
  const lines = fs.readFileSync(itemDataPath, 'utf8').split(/\r?\n/).filter(Boolean);
  const cols = (lines[0] || '').split('`');
  const idx = (c) => cols.indexOf(c);
  const iId = idx('tempId'), iName = idx('name'), iMt = idx('mainType'), iMtn = idx('mainTypeName');
  const iMp1 = idx('basicMP1Id'), iMp1p = idx('basicMP1Par'), iMp2 = idx('basicMP2Id'), iMp2p = idx('basicMP2Par'), iBag = idx('isinBag'), iPkg = idx('packageType');
  for (const r of lines.slice(2)) {
    const c = r.split('`');
    const tid = (c[iId] || '').trim();
    if (!tid) continue;
    const mp1 = (c[iMp1] || '').trim();
    const mp2 = (c[iMp2] || '').trim();
    itemRows.set(tid, {
      tempId: tid,
      name: (c[iName] || '').trim(),
      mainType: (c[iMt] || '').trim(),
      mainTypeName: (c[iMtn] || '').trim(),
      basicMP1Id: mp1 || mp2,
      basicMP1Par: (c[iMp1p] || '').trim() || (c[iMp2p] || '').trim(),
      isinBag: (c[iBag] || '').trim(),
      packageType: (c[iPkg] || '').trim(),
    });
  }
}

// 3. 扫描服务端所有发奖/扣费函数定义与调用点
const srvFiles = serverSources(serverDir);
const RE_FN_NAME = /(grant|award|addItem|giveItem|spend|consume|deduct|addMoney|addGold|applyExp|payItems|reward)/i;
const entries = []; // { name, file, line, kind, howDistinguish, idsReferenced, callSites, bodyLen }

for (const { rel, src } of srvFiles) {
  const lines = src.split('\n');
  const reDef = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm;
  let m;
  while ((m = reDef.exec(src)) !== null) {
    const name = m[1];
    if (!RE_FN_NAME.test(name)) continue;
    // 跳过纯状态查询/构造器/测试辅助
    if (/^(?:Payload|Row|Rows|CostOf|has|is|can|get|calc|build|format|parse|merge)/i.test(name)) continue;
    const lineNo = src.slice(0, m.index).split('\n').length;
    // 跳过形参 (...) 与返回类型注解，定位真正的函数体 '{'
    let pIdx = m.index + m[0].length - 1;
    let pDepth = 0, inS = null, esc = false;
    while (pIdx < src.length) {
      const ch = src[pIdx];
      if (inS) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === inS) inS = null; pIdx++; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { inS = ch; pIdx++; continue; }
      if (ch === '(') pDepth++;
      else if (ch === ')') { pDepth--; if (pDepth === 0) { pIdx++; break; } }
      pIdx++;
    }
    let openBrace = -1;
    let tDepth = 0;
    while (pIdx < src.length) {
      const ch = src[pIdx];
      if (ch === '<') tDepth++;
      else if (ch === '>') tDepth = Math.max(0, tDepth - 1);
      else if (ch === '{' && tDepth === 0) {
        // 检查是否是返回类型对象字面量（前面紧跟 ':' 且后面很快有 '=>'? 普通 function 返回类型 ': { ... } {' ）
        const nextClose = matchBrace(src, pIdx);
        const afterClose = nextClose > 0 ? src.slice(nextClose + 1, nextClose + 20).trimStart() : '';
        if (afterClose.startsWith('{')) { pIdx = nextClose + 1; continue; }
        openBrace = pIdx;
        break;
      }
      pIdx++;
    }
    if (openBrace < 0) continue;
    const closeBrace = matchBrace(src, openBrace);
    const rawBody = closeBrace > openBrace ? src.slice(openBrace, closeBrace + 1) : src.slice(openBrace, openBrace + 800);
    const body = stripComments(rawBody);

    // 判定分类方式
    const usesGrantKindOf = /\bgrantKindOf\b/.test(body);
    const usesGetItem = /\bgetItem\s*\(/.test(body);
    const usesRegexNumeric = /\bisVirtualItem\s*\(/.test(body) || (/\/\^\\d\+\$\//.test(body) && !usesGetItem && !usesGrantKindOf && name !== 'grantKindOf');
    const touchesBag = /\b(?:addItemToBag\w*|pushBag\w*|bag|items\.push|items\.find)\b/i.test(body);
    const touchesWallet = /\b(?:p\.money|p\.bindMoney|p\.gold|p\.bindGold|p\.wallets|applyExp|addExp|gongXian)\b/.test(body);

    const ways = [];
    if (usesGrantKindOf) ways.push('grantKindOf白名单(core/grant.ts)');
    if (usesRegexNumeric) ways.push('正则/^\\d+$/(isVirtualItem)');
    if (usesGetItem) ways.push('查ItemData表(getItem)');
    if (touchesWallet && !usesGrantKindOf && !usesRegexNumeric) ways.push('直写钱包/属性');
    if (touchesBag && !usesGrantKindOf && !usesRegexNumeric) ways.push('直写背包');
    if (ways.length === 0) ways.push('辅助/委托调用');

    const idsRef = [...new Set([...body.matchAll(/['"]([0-9]{4,6}|I[0-9]{6,})['"]/g)].map((x) => x[1]))].slice(0, 15);
    const kind = /spend|consume|deduct|\bpay/i.test(name) ? '扣费' : '发奖';

    // 统计全树调用点
    const reCall = new RegExp(`\\b${name}\\s*\\(`, 'g');
    let callCount = 0;
    const callerFiles = new Set();
    for (const sf of srvFiles) {
      let cm;
      while ((cm = reCall.exec(sf.src)) !== null) {
        // 排除自身定义行
        if (sf.rel === rel && Math.abs(sf.src.slice(0, cm.index).split('\n').length - lineNo) <= 1) continue;
        callCount++;
        callerFiles.add(sf.rel.replace(/^server\/src\//, ''));
      }
    }

    entries.push({
      name,
      file: rel,
      line: lineNo,
      kind,
      howDistinguish: ways.join(' + '),
      usesRegexNumeric,
      usesGrantKindOf,
      idsReferenced: idsRef,
      callCount,
      callerFiles: [...callerFiles].sort(),
    });
  }
}

entries.sort((a, b) => b.callCount - a.callCount || a.name.localeCompare(b.name));

// 4. 分析客户端 vs 服务端道具类型判定冲突
// 服务端当前是否还有用 /^\d+$/ (isVirtualItem) 的入口？
const regexVirtualEntries = entries.filter((e) => e.usesRegexNumeric);
// 读取 core/grant.ts 白名单（若存在）
const whitelistIds = new Set();
const grantTsPath = path.join(serverDir, 'core/grant.ts');
if (fs.existsSync(grantTsPath)) {
  const gSrc = fs.readFileSync(grantTsPath, 'utf8');
  for (const m of gSrc.matchAll(/'(\d+)'\s*:/g)) whitelistIds.add(m[1]);
}

// 分类 ItemData 中的纯数字 ID
const bagOnlyNumericItems = [];   // isinBag=1 且无 B_Resource/B_Exp/B_GuildGongXian（明确背包道具，如 11006/11007/11009/宝石）
const dualResourceBagItems = [];  // mainType=1, isinBag=1, basicMP1Id=B_Resource（如 10060-10066/11001/11004/11005/10203/10204）
const fakeNotInWhitelist = [];    // 客户端 FAKE_ITEM 但不在服务端 grant.ts 白名单

for (const row of itemRows.values()) {
  if (!/^\d+$/.test(row.tempId)) continue;
  if (whitelistIds.has(row.tempId)) continue;
  if (row.isinBag === '1' && !row.basicMP1Id) {
    bagOnlyNumericItems.push(row);
  } else if (row.mainType === '1' && row.isinBag === '1' && row.basicMP1Id === 'B_Resource') {
    dualResourceBagItems.push(row);
  }
}
for (const [id, key] of fakeItems.entries()) {
  if (whitelistIds.size > 0 && !whitelistIds.has(id)) {
    const row = itemRows.get(id);
    fakeNotInWhitelist.push({ tempId: id, fakeKey: key, name: row?.name || '-', isinBag: row?.isinBag || '' });
  }
}

// 5. 生成 Markdown 报告
const md = [
  '# 发奖与扣费路径及道具类型判定审计（grant-paths）',
  '',
  `> 由 \`tools/audit/grant-paths.mjs\` 自动生成 | 服务端目录: \`${serverDirArg}\` | 客户端目录: \`${clientDirArg}\` | 生成时间: ${new Date().toISOString()}`,
  '',
  '## 1. 摘要',
  '',
  `- **扫描发奖/扣费入口数**：${entries.length}`,
  `- **使用危险正则 \`/^\\d+$/\` (isVirtualItem) 判货币的入口数**：${regexVirtualEntries.length}${regexVirtualEntries.length > 0 ? ' ⚠️ (' + regexVirtualEntries.map((e) => e.name).join(', ') + ')' : ' ✅'}`,
  `- **使用 \`grantKindOf\` 白名单的入口数**：${entries.filter((e) => e.usesGrantKindOf).length}`,
  `- **ItemData 纯数字背包道具（isinBag=1 且无 B_Resource）**：${bagOnlyNumericItems.length} 个（若走 \`/^\\d+$/\` 会被误折成货币）`,
  `- **ItemData 双重语义数字货币（mainType=1 + isinBag=1 + B_Resource）**：${dualResourceBagItems.length} 个（客户端部分走 NET_ATT、部分走背包；服务端未进白名单的走背包）`,
  '',
  '## 2. 服务端发奖/扣费入口清单',
  '',
  '| 函数名 | 类型 | 位置 | 调用点数 | 货币/道具区分方式 | 硬编码引用 ID |',
  '|---|---|---|---:|---|---|',
];

for (const e of entries) {
  const idsStr = e.idsReferenced.length > 0 ? e.idsReferenced.slice(0, 6).join(', ') + (e.idsReferenced.length > 6 ? '…' : '') : '—';
  md.push(`| \`${e.name}\` | ${e.kind} | \`${e.file.replace(/^server\/src\//, '')}:${e.line}\` | ${e.callCount} | ${e.howDistinguish} | ${idsStr} |`);
}

md.push('');
md.push('## 3. 客户端 vs 服务端道具类型判定冲突排查');
md.push('');
if (regexVirtualEntries.length > 0) {
  md.push('### 3.1 ⚠️ 高危：仍以 `/^\\d+$/` 判定虚拟货币的入口');
  md.push('');
  for (const e of regexVirtualEntries) {
    md.push(`- \`${e.name}\` (\`${e.file}:${e.line}\`, ${e.callCount} 调用点)：把所有纯数字 ID 当货币处理，导致以下 ${bagOnlyNumericItems.length} 个背包道具（含 11006 柯尼斯甲壳、11007 柯尼斯结晶等）被折成银币。`);
  }
  md.push('');
}
md.push('### 3.2 纯数字背包道具（ItemData: isinBag=1 且无 B_Resource）');
md.push('');
md.push(`共 ${bagOnlyNumericItems.length} 个（示例前 20 个）：`);
md.push('');
md.push('| tempId | 名称 | mainType | isinBag | 服务端归类 |');
md.push('|---|---|---|---|---|');
for (const r of bagOnlyNumericItems.slice(0, 20)) {
  const srvClass = regexVirtualEntries.length > 0 ? '⚠️ 被 /^\\d+$/ 误判为货币' : 'item (背包)';
  md.push(`| ${r.tempId} | ${r.name} | ${r.mainType} (${r.mainTypeName}) | ${r.isinBag} | ${srvClass} |`);
}
md.push('');
md.push('### 3.3 双重语义数字资源（ItemData: mainType=1, isinBag=1, basicMP1Id=B_Resource，未在 core/grant.ts 白名单）');
md.push('');
md.push('这类道具在 ItemData 同时标了 `isinBag=1` 与 `B_Resource`，客户端 `MoneyTopView.ts` 常从 `NET_ATT` 读取，而服务端 `grantKindOf` 目前将其归入 `item`（背包），需在 Phase 2 逐项核对官服路径：');
md.push('');
md.push('| tempId | 名称 | basicMP1Par | 服务端归类 |');
md.push('|---|---|---|---|');
for (const r of dualResourceBagItems) {
  md.push(`| ${r.tempId} | ${r.name} | ${r.basicMP1Par} | ${whitelistIds.size > 0 ? 'item (未进白名单)' : (regexVirtualEntries.length > 0 ? '货币' : '待核')} |`);
}
if (fakeNotInWhitelist.length > 0) {
  md.push('');
  md.push('### 3.4 客户端 FAKE_ITEM 但未在 core/grant.ts 白名单');
  md.push('');
  for (const f of fakeNotInWhitelist) {
    md.push(`- \`${f.tempId}\` (${f.fakeKey} / ${f.name}, isinBag=${f.isinBag || '空'})`);
  }
}
md.push('');

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, md.join('\n'));
console.log(`GRANT_PATHS_WRITTEN path=${path.relative(ROOT, outPath)} entries=${entries.length} regexVirtual=${regexVirtualEntries.length} bagNumeric=${bagOnlyNumericItems.length} dualRes=${dualResourceBagItems.length}`);

if (hasFlag('--selfcheck')) {
  if (entries.length < 5 || !entries.some((e) => e.name === 'grantSignItems')) {
    console.error('SELFCHECK FAIL: grantSignItems not found');
    process.exit(2);
  }
  console.log('SELFCHECK OK');
}