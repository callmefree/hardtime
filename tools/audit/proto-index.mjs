#!/usr/bin/env node
/**
 * tools/audit/proto-index.mjs
 * Phase 1 只读静态协议索引：汇总客户端发送点/接收回调/读取字段 + 服务端 handler/发送点。
 *
 * 用法：
 *   node tools/audit/proto-index.mjs [--client client-hot] [--out docs/parity-matrix/proto-index.json] [--selfcheck]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { serverSources, declaresHandlerTable } from '../lib/server-src.mjs';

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
const outArg = argOf('--out', 'docs/parity-matrix/proto-index.json');
const outPath = path.isAbsolute(outArg) ? outArg : path.join(ROOT, outArg);

if (!fs.existsSync(clientDir)) {
  console.error(`ERROR: client dir not found: ${clientDir}`);
  process.exit(1);
}

// 1. 读取 proto/hot/msgmap.json 与 proto/hot/schema.json
const msgmap = JSON.parse(fs.readFileSync(path.join(ROOT, 'proto/hot/msgmap.json'), 'utf8'));
const reqMap = msgmap.req || {};
const respMap = msgmap.resp || {};
const schemaJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'proto/hot/schema.json'), 'utf8'));
const schemaByName = new Map();
for (const m of schemaJson.messages || []) {
  schemaByName.set(m.name, (m.fields || []).map((f) => f.name));
}

// 2. 辅助：从压缩 JS/TS 文本中提取平衡括号块、符号名、片段
function findBalancedBlock(text, openIdx) {
  let depth = 0;
  let inStr = null;
  let esc = false;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(openIdx, i + 1);
    }
  }
  return text.slice(openIdx, Math.min(text.length, openIdx + 400));
}

function guessSymbol(text, idx) {
  const head = text.slice(Math.max(0, idx - 600), idx);
  // 匹配 class 方法或原型方法：foo(a,b){ 或 .prototype.foo=function
  const mProto = [...head.matchAll(/\.prototype\.([A-Za-z_$][\w$]*)\s*=\s*function/g)];
  const mMethod = [...head.matchAll(/\b([A-Za-z_$][\w$]*)\s*\([^)]{0,80}\)\s*\{/g)];
  const skip = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'new']);
  let sym = '';
  for (let i = mMethod.length - 1; i >= 0; i--) {
    if (!skip.has(mMethod[i][1])) { sym = mMethod[i][1]; break; }
  }
  if (mProto.length > 0 && (!sym || mProto[mProto.length - 1].index > (mMethod.at(-1)?.index ?? -1))) {
    sym = mProto[mProto.length - 1][1];
  }
  return sym || '<anon>';
}

function makeSnippet(text, idx) {
  const s = text.slice(Math.max(0, idx - 25), Math.min(text.length, idx + 155)).replace(/\s+/g, ' ').trim();
  return s.length > 200 ? s.slice(0, 197) + '...' : s;
}

function extractBodyFields(fnText, bodyParam, schemaFields) {
  if (!bodyParam || !fnText) return [];
  const escaped = bodyParam.replace(/[$]/g, '\\$');
  const re = new RegExp(`\\b${escaped}\\.([A-Za-z_$][\\w$]*)`, 'g');
  const raw = new Set();
  let m;
  while ((m = re.exec(fnText)) !== null) {
    raw.add(m[1]);
  }
  if (schemaFields && schemaFields.length > 0) {
    const sfSet = new Set(schemaFields);
    const matched = [...raw].filter((f) => sfSet.has(f));
    return matched.length > 0 ? matched : [...raw];
  }
  return [...raw];
}

function parseCallbackInfo(text, afterCommaIdx, isSendCb, schemaFields) {
  const win = text.slice(afterCommaIdx, afterCommaIdx + 300);
  // Case A: inline arrow or function: ((t,e)=>{...}) or (t,e)=>{...} or function(t,e){...}
  const mFn = win.match(/^\s*\(?\s*(?:function\s*)?\(\s*([A-Za-z_$][\w$]*)?(?:\s*,\s*([A-Za-z_$][\w$]*))?[^)]*\)\s*(?:=>)?\s*\{/);
  if (mFn) {
    const braceIdx = afterCommaIdx + mFn[0].length - 1;
    const block = findBalancedBlock(text, braceIdx);
    const bodyParam = isSendCb ? mFn[1] : mFn[2];
    return {
      symbol: '<inline>',
      fieldsRead: extractBodyFields(block, bodyParam, schemaFields),
      snippet: makeSnippet(text, afterCommaIdx),
    };
  }
  // Case B: single-arg arrow without parens: e=>{...}
  const mSingle = win.match(/^\s*\(?\s*([A-Za-z_$][\w$]*)\s*=>\s*\{/);
  if (mSingle && isSendCb) {
    const braceIdx = afterCommaIdx + mSingle[0].length - 1;
    const block = findBalancedBlock(text, braceIdx);
    return {
      symbol: '<inline>',
      fieldsRead: extractBodyFields(block, mSingle[1], schemaFields),
      snippet: makeSnippet(text, afterCommaIdx),
    };
  }
  // Case C: method reference this.foo or this.foo.bind(this)
  const mRef = win.match(/^\s*this\.([A-Za-z_$][\w$]*)/);
  if (mRef) {
    const methodName = mRef[1];
    const reDef = new RegExp(`\\b${methodName}\\s*\\(\\s*([A-Za-z_$][\\w$]*)?(?:\\s*,\\s*([A-Za-z_$][\\w$]*))?[^)]*\\)\\s*\\{`);
    const defM = reDef.exec(text);
    let fieldsRead = [];
    if (defM) {
      const braceIdx = defM.index + defM[0].length - 1;
      const block = findBalancedBlock(text, braceIdx);
      const bodyParam = isSendCb ? defM[1] : defM[2];
      fieldsRead = extractBodyFields(block, bodyParam, schemaFields);
    }
    return {
      symbol: methodName,
      fieldsRead,
      snippet: makeSnippet(text, afterCommaIdx),
    };
  }
  return { symbol: '<unknown>', fieldsRead: [], snippet: makeSnippet(text, afterCommaIdx) };
}

// 3. 扫描客户端目录
const clientFiles = fs.readdirSync(clientDir).filter((f) => f.endsWith('.ts') && f !== 'MessageProto.ts').sort();
const mpPath = path.join(clientDir, 'MessageProto.ts');
const s2cEnum = new Map();
if (fs.existsSync(mpPath)) {
  const mpText = fs.readFileSync(mpPath, 'utf8');
  for (const m of mpText.matchAll(/S2C_([A-Za-z0-9_]+)=([0-9]+)/g)) {
    s2cEnum.set(m[1], Number(m[2]));
  }
}

// 收集结构
const c2sSends = new Map();     // id -> [{ file, symbol, kind, snippet }]
const s2cConsumers = new Map(); // id -> [{ file, mechanism, symbol, fieldsRead, snippet }]
const c2sRefs = new Set();
const s2cRefs = new Set();

const pushMap = (map, id, item) => {
  if (!map.has(id)) map.set(id, []);
  map.get(id).push(item);
};

for (const f of clientFiles) {
  const text = fs.readFileSync(path.join(clientDir, f), 'utf8');
  // 原始 C2S_N / S2C_N 引用
  for (const m of text.matchAll(/\bC2S_(\d+)\b/g)) c2sRefs.add(Number(m[1]));
  for (const m of text.matchAll(/\bS2C_(\d+)\b/g)) s2cRefs.add(Number(m[1]));

  // C2S: sendMsg(...) & sendMsgCallBack(...)
  for (const m of text.matchAll(/\b(sendMsg|sendMsgCallBack|sendPbMsg|sendPbMsgCallBack)\s*\(\s*[A-Za-z_$][\w$.]*?C2S_(\d+)\b/g)) {
    const kind = m[1];
    const id = Number(m[2]);
    const sym = guessSymbol(text, m.index);
    pushMap(c2sSends, id, { file: f, symbol: sym, kind, snippet: makeSnippet(text, m.index) });

    if (kind === 'sendMsgCallBack' || kind === 'sendPbMsgCallBack') {
      // 跳过第2参(req payload)，找第3参(callback)
      let p = m.index + m[0].length;
      while (p < text.length && text[p] !== ',' && text[p] !== ')') p++;
      if (text[p] === ',') {
        p++;
        // 跳过第2参平衡括号/大括号
        let d = 0, inS = null, esc = false;
        while (p < text.length) {
          const ch = text[p];
          if (inS) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === inS) inS = null; p++; continue; }
          if (ch === '"' || ch === "'" || ch === '`') { inS = ch; p++; continue; }
          if (ch === '{' || ch === '(' || ch === '[') d++;
          else if (ch === '}' || ch === ')' || ch === ']') {
            if (d === 0) break;
            d--;
          } else if (ch === ',' && d === 0) {
            const schemaFields = schemaByName.get(respMap[String(id)] || '') || [];
            const cb = parseCallbackInfo(text, p + 1, true, schemaFields);
            pushMap(s2cConsumers, id, {
              file: f,
              mechanism: 'M4_sendMsgCallBack',
              symbol: cb.symbol === '<inline>' ? sym : cb.symbol,
              fieldsRead: cb.fieldsRead,
              snippet: makeSnippet(text, m.index),
            });
            break;
          }
          p++;
        }
      }
    }
  }

  // S2C M1: netFun[ln.S2C_N] = function(n, t) { ... }
  if (f === 'NetClient.ts') {
    for (const m of text.matchAll(/netFun\[[A-Za-z_$][\w$]*\.S2C_([A-Za-z0-9_]+)\]\s*=\s*function\s*\(\s*([A-Za-z_$][\w$]*)?(?:\s*,\s*([A-Za-z_$][\w$]*))?[^)]*\)\s*\{/g)) {
      const key = m[1];
      const id = /^\d+$/.test(key) ? Number(key) : s2cEnum.get(key);
      if (id == null) continue;
      const braceIdx = m.index + m[0].length - 1;
      const block = findBalancedBlock(text, braceIdx);
      const schemaFields = schemaByName.get(respMap[String(id)] || '') || [];
      const fieldsRead = extractBodyFields(block, m[3], schemaFields);
      pushMap(s2cConsumers, id, {
        file: f,
        mechanism: 'M1_netFun',
        symbol: `netFun[S2C_${key}]`,
        fieldsRead,
        snippet: makeSnippet(text, m.index),
      });
    }
  }

  // S2C M2: addEvent(u.S2C_N, cb, this)
  for (const m of text.matchAll(/addEvent\([^,]{1,80}?\.?S2C_(\d+)\s*,/g)) {
    const id = Number(m[1]);
    const schemaFields = schemaByName.get(respMap[String(id)] || '') || [];
    const cb = parseCallbackInfo(text, m.index + m[0].length, false, schemaFields);
    pushMap(s2cConsumers, id, {
      file: f,
      mechanism: 'M2_addEvent',
      symbol: cb.symbol === '<inline>' ? guessSymbol(text, m.index) : cb.symbol,
      fieldsRead: cb.fieldsRead,
      snippet: makeSnippet(text, m.index),
    });
  }

  // S2C M3: RECEIVE_MSG
  for (const m of text.matchAll(/RECEIVE_MSG/g)) {
    const win = text.slice(m.index, m.index + 200);
    for (const sm of win.matchAll(/S2C_(\d+)/g)) {
      const id = Number(sm[1]);
      pushMap(s2cConsumers, id, {
        file: f,
        mechanism: 'M3_RECEIVE_MSG',
        symbol: guessSymbol(text, m.index),
        fieldsRead: [],
        snippet: makeSnippet(text, m.index),
      });
    }
  }
}

// 4. 扫描服务端 handler 与发送点（覆盖 server/src 全量）
const serverHandlers = new Map(); // id -> [{ file, line }]
const serverSends = new Map();    // id -> [{ file, line, kind }]
const allProtoIds = new Set([...Object.keys(reqMap).map(Number), ...Object.keys(respMap).map(Number)]);

for (const { rel, src } of serverSources(serverDir)) {
  const lines = src.split('\n');
  if (declaresHandlerTable(src)) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hm = line.match(/^  (\d+):\s*\(/);
      if (hm) {
        pushMap(serverHandlers, Number(hm[1]), { file: rel, line: i + 1 });
      }
    }
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const m of line.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*(send|push)\s*\(\s*(\d+)\b/g)) {
      if (m[1] === 'ws') continue;
      const id = Number(m[3]);
      if (m[2] === 'push' && !allProtoIds.has(id)) continue;
      pushMap(serverSends, id, { file: rel, line: i + 1, kind: `${m[1]}.${m[2]}` });
    }
    for (const m of line.matchAll(/\bsendAs\s*\(\s*(\d+)\b/g)) {
      pushMap(serverSends, Number(m[1]), { file: rel, line: i + 1, kind: 'sendAs' });
    }
    for (const m of line.matchAll(/\backCode\s*\(\s*[A-Za-z_$][\w$.]*\s*,\s*(\d+)\b/g)) {
      const id = Number(m[1]);
      if (allProtoIds.has(id)) pushMap(serverSends, id, { file: rel, line: i + 1, kind: 'ackCode' });
    }
    for (const m of line.matchAll(/\b([A-Za-z_$][\w$]*)\s*\.\s*ack\s*\(\s*(\d+)\s*,/g)) {
      const id = Number(m[2]);
      if (allProtoIds.has(id)) pushMap(serverSends, id, { file: rel, line: i + 1, kind: `${m[1]}.ack` });
    }
  }
}

// 5. 组装全集协议索引
const allIds = new Set([
  ...allProtoIds,
  ...c2sRefs,
  ...s2cRefs,
  ...serverHandlers.keys(),
  ...serverSends.keys(),
]);

const entries = {};
let unreferencedInClient = [];
for (const id of [...allIds].sort((a, b) => a - b)) {
  const reqType = reqMap[String(id)] || null;
  const respType = respMap[String(id)] || null;
  const sends = c2sSends.get(id) || [];
  const recvs = s2cConsumers.get(id) || [];
  const handlers = serverHandlers.get(id) || [];
  const srvSends = serverSends.get(id) || [];
  const clientReferenced = c2sRefs.has(id) || s2cRefs.has(id) || sends.length > 0 || recvs.length > 0;
  if (allProtoIds.has(id) && !clientReferenced) {
    unreferencedInClient.push(id);
  }
  entries[id] = {
    msgId: id,
    reqType,
    reqFields: reqType ? (schemaByName.get(reqType) || []) : [],
    respType,
    respFields: respType ? (schemaByName.get(respType) || []) : [],
    clientReferenced,
    clientSends: sends,
    clientReceives: recvs,
    serverHandlers: handlers,
    serverSends: srvSends,
  };
}

const manifestPath = path.join(ROOT, 'tools/audit/client-hot-486.manifest');
const manifestMd5 = fs.existsSync(manifestPath)
  ? crypto.createHash('md5').update(fs.readFileSync(manifestPath)).digest('hex')
  : 'none';

const output = {
  meta: {
    generatedAt: new Date().toISOString(),
    clientDir: path.relative(ROOT, clientDir) || clientDirArg,
    manifestMd5,
    clientFileCount: clientFiles.length,
    totalIds: Object.keys(entries).length,
    protoReqCount: Object.keys(reqMap).length,
    protoRespCount: Object.keys(respMap).length,
    clientUnreferencedProtoCount: unreferencedInClient.length,
    clientUnreferencedProtoIds: unreferencedInClient,
  },
  protocols: entries,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(output, null, 2));

const sizeKB = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`PROTO_INDEX_WRITTEN path=${path.relative(ROOT, outPath)} sizeKB=${sizeKB} total=${output.meta.totalIds} unreferenced=${unreferencedInClient.length}`);

if (hasFlag('--selfcheck')) {
  const mustHave = [
    [10, 'clientReceives', (e) => e.clientReceives.some((r) => r.file === 'NetClient.ts' && r.mechanism === 'M1_netFun')],
    [1544, 'clientSends', (e) => e.clientSends.some((s) => s.file === 'heroJiYuanGiftView.ts') && e.serverHandlers.some((h) => h.file.includes('misc/index.ts'))],
    [1962, 'baoshiInlay', (e) => e.clientSends.some((s) => s.file === 'BaoShiXiangQianDlg.ts') && e.serverHandlers.some((h) => h.file.includes('bag_equip/index.ts'))],
    [1203, 'tuanben1203', (e) => e.serverHandlers.some((h) => h.file.includes('fuben_room/index.ts'))],
    [1207, 'tuanben1207', (e) => e.serverHandlers.some((h) => h.file.includes('fuben_room/index.ts'))],
  ];
  for (const [id, label, pred] of mustHave) {
    const e = entries[id];
    if (!e || !pred(e)) {
      console.error(`SELFCHECK FAIL: ${label} (msgId=${id})`);
      process.exit(2);
    }
  }
  console.log('SELFCHECK OK');
}
