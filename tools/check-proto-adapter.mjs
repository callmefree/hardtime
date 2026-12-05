#!/usr/bin/env node
// 协议适配层探针（P5-2 / §22.2.3；r348 Batch 11B 摘除 OLD 表后改为单表口径）：
//   表一致性 / 字段一致性 / 流程白名单封闭 / isHot ratchet / 锚点自检。
//
// 口径：
//   - 所有查询都按 proto/hot/msgmap.json + gamepb.proto 复算，探针不复制业务常量；
//   - r348 Batch 11B 起服务端只讲热更表（core/proto.ts 恒 proto/hot），故只起 HOT 子进程对拍；
//     原「OLD 模式逐号对拍 + 跨表差异（631.maxRank / 4.zhanluData）」随 OLD 表一起退役。
//   - ISHOT_RATCHET 只数「裸 isHot(」调用：排除定义、core/proto-adapter.ts 内部、P.isHot 与注释/字符串；
//     基线随每批清理下调（Batch 11B 末 394 → 0），只许降不许升。
//   - --root=DIR 仅用于反证实验（把锚点/实现改坏 ⇒ 必须红），默认仓库根。
//
// 用法：node tools/check-proto-adapter.mjs [--root=DIR] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import protobuf from 'protobufjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.find((s) => s.startsWith('--root='));
const ROOT = path.resolve(argRoot ? argRoot.slice('--root='.length) : path.join(HERE, '..'));
const VERBOSE = process.argv.includes('--verbose');
const SRC = path.join(ROOT, 'server', 'src');
const ADAPTER = path.join(SRC, 'core', 'proto-adapter.ts');
const ISHOT_RATCHET_BASELINE = 394;

const lines = [];
const out = (s) => { console.log(s); lines.push(s); };
const red = [];
const fail = (s) => { red.push(s); out('FAIL ' + s); };

// ---------- 通用：去注释/字符串（保留长度与换行） ----------
function blank(src) {
  const a = src.split('');
  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src[i], nx = src[i + 1];
    if (ch === '/' && nx === '/') { while (i < n && src[i] !== '\n') { a[i] = ' '; i++; } continue; }
    if (ch === '/' && nx === '*') {
      a[i] = ' '; a[i + 1] = ' '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] !== '\n') a[i] = ' '; i++; }
      if (i < n) { a[i] = ' '; a[i + 1] = ' '; i += 2; }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; a[i] = ' '; i++;
      while (i < n) {
        if (src[i] === '\\') { a[i] = ' '; if (i + 1 < n) a[i + 1] = ' '; i += 2; continue; }
        if (src[i] === q) { a[i] = ' '; i++; break; }
        if (src[i] !== '\n') a[i] = ' ';
        i++;
      }
      continue;
    }
    i++;
  }
  return a.join('');
}

function stripComments(src) {
  const a = src.split('');
  const n = src.length;
  let i = 0;
  while (i < n) {
    const ch = src[i], nx = src[i + 1];
    if (ch === '/' && nx === '/') { while (i < n && src[i] !== '\n') { a[i] = ' '; i++; } continue; }
    if (ch === '/' && nx === '*') { a[i] = ' '; a[i + 1] = ' '; i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] !== '\n') a[i] = ' '; i++; } if (i < n) { a[i] = ' '; a[i + 1] = ' '; i += 2; } continue; }
    if (ch === "'" || ch === '"' || ch === '`') { const q = ch; i++; while (i < n) { if (src[i] === '\\') { i += 2; continue; } if (src[i] === q) { i++; break; } i++; } continue; }
    i++;
  }
  return a.join('');
}

function srcFiles(dir = SRC) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.ts')) out.push(p);
    }
  };
  walk(dir);
  return out.sort();
}

// ---------- 锚点自检（§4.1-8：缺失必须红并打印 anchor missing） ----------
function anchorCheck() {
  const need = [
    [ADAPTER, 'export interface ProtoAdapter'],
    [ADAPTER, 'export const protoAdapter'],
    [ADAPTER, 'export const P'],
    [ADAPTER, 'hasReq('], [ADAPTER, 'hasResp('], [ADAPTER, 'hasMsg('],
    [ADAPTER, 'hasField('], [ADAPTER, 'fieldsOf('], [ADAPTER, 'flow<'],
    [path.join(ROOT, 'proto', 'hot', 'msgmap.json'), '"req"'],
  ];
  const missing = [];
  for (const [file, needle] of need) {
    if (!fs.existsSync(file)) { missing.push(path.relative(ROOT, file)); continue; }
    if (!fs.readFileSync(file, 'utf8').includes(needle)) missing.push(path.relative(ROOT, file) + ' :: ' + needle);
  }
  const importers = srcFiles().filter((f) => f !== ADAPTER && /from\s+['"][^'"]*proto-adapter\.ts['"]/.test(fs.readFileSync(f, 'utf8')));
  if (!importers.length) missing.push('no server/src importer of proto-adapter.ts');
  if (missing.length) {
    for (const m of missing) out('anchor missing: ' + m);
    fail('ANCHOR_SELFTEST missing=' + missing.length);
    return false;
  }
  out('ANCHOR_SELFTEST ok importers=' + importers.length);
  return true;
}

anchorCheck();

// ---------- 子进程：加载适配层并返回逐号查询结果 ----------
const hotMap = JSON.parse(fs.readFileSync(path.join(ROOT, 'proto', 'hot', 'msgmap.json'), 'utf8'));
const allIds = [...new Set([...Object.keys(hotMap.req), ...Object.keys(hotMap.resp)])].map(Number).sort((a, b) => a - b);

function query() {
  const adapterUrl = new URL('file://' + ADAPTER).href;
  const protoUrl = new URL('file://' + path.join(SRC, 'core', 'proto.ts')).href;
  const code = [
    'import { P } from ' + JSON.stringify(adapterUrl) + ';',
    'import { isHot } from ' + JSON.stringify(protoUrl) + ';',
    'const ids = ' + JSON.stringify(allIds) + ';',
    'const rows = {};',
    'for (const id of ids) rows[id] = { req: P.hasReq(id), resp: P.hasResp(id), msg: P.hasMsg(id), fr: P.fieldsOf(id, "req"), fp: P.fieldsOf(id, "resp") };',
    'console.log(JSON.stringify({ hot: P.isHot(), identity: P.isHot === isHot, rows }));',
  ].join('\n');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: ROOT,
    env: { ...process.env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) { fail('ADAPTER_LOAD ' + String(r.stderr || r.error).slice(0, 400)); return null; }
  try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch (e) { fail('ADAPTER_JSON ' + e.message); return null; }
}

function lookup(root, name) { try { return root.lookup(name); } catch { return null; } }

// ---------- 断言 1/2：表与字段（单表） ----------
let tableChecks = 0, fieldChecks = 0;
{
  const data = query();
  if (data) {
    const root = protobuf.loadSync(path.join(ROOT, 'proto', 'hot', 'gamepb.proto'));
    if (data.hot !== true) fail('ADAPTER_IS_HOT');
    if (!data.identity) fail('ADAPTER_IS_HOT_IDENTITY');
    let bad = 0, fbad = 0;
    for (const id of allIds) {
      const row = data.rows[String(id)] || {};
      const expReq = !!hotMap.req[String(id)], expResp = !!hotMap.resp[String(id)];
      tableChecks++;
      if (row.req !== expReq || row.resp !== expResp || row.msg !== (expReq || expResp)) { if (bad < 5) out('table mismatch id=' + id + ' got=' + JSON.stringify([row.req, row.resp, row.msg]) + ' exp=' + JSON.stringify([expReq, expResp, expReq || expResp])); bad++; }
      for (const dir of ['req', 'resp']) {
        const tn = dir === 'req' ? hotMap.req[String(id)] : hotMap.resp[String(id)];
        const t = tn ? lookup(root, tn) : null;
        const exp = t ? Object.keys(t.fields).sort() : [];
        const got = [...(dir === 'req' ? row.fr || [] : row.fp || [])].sort();
        fieldChecks++;
        if (JSON.stringify(got) !== JSON.stringify(exp)) { if (fbad < 5) out('field mismatch id=' + id + ' dir=' + dir + ' got=' + got.join(',') + ' exp=' + exp.join(',')); fbad++; }
      }
    }
    if (bad) fail('ADAPTER_TABLE_CONSISTENT fail=' + bad);
    if (fbad) fail('ADAPTER_FIELD_CONSISTENT fail=' + fbad);
    if (VERBOSE) out('ADAPTER_HOT ids=' + allIds.length + ' table_bad=' + bad + ' field_bad=' + fbad);
    out('ADAPTER_TABLE_CONSISTENT pass=' + tableChecks + ' fail=' + red.filter((s) => s.startsWith('ADAPTER_TABLE')).length);
    out('ADAPTER_FIELD_CONSISTENT pass=' + fieldChecks + ' fail=' + red.filter((s) => s.startsWith('ADAPTER_FIELD')).length);
  }
}

// ---------- 断言 3：flow 白名单封闭 + 未知名字必 throw ----------
const adapterSrc = fs.readFileSync(ADAPTER, 'utf8');
const flowBlock = /export const FLOW_NAMES[^=]*=\s*\[([\s\S]*?)\];/.exec(adapterSrc);
const registry = flowBlock ? [...flowBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
if (!registry.length) fail('FLOW_REGISTRY_CLOSED registry parse failed (anchor missing)');
if (new Set(registry).size !== registry.length) fail('FLOW_REGISTRY_CLOSED duplicate registry entry');
const flowRefs = [];
for (const f of srcFiles()) {
  if (f === ADAPTER) continue;
  const src = stripComments(fs.readFileSync(f, 'utf8'));
  for (const m of src.matchAll(/\bflow\s*\(\s*(['"])([^'"]+)\1/g)) flowRefs.push({ file: path.relative(ROOT, f), name: m[2] });
}
for (const r of flowRefs) if (!registry.includes(r.name)) fail('FLOW_REGISTRY_CLOSED unregistered ' + r.name + ' @' + r.file);
for (const name of new Set(flowRefs.map((r) => r.name))) if (flowRefs.filter((r) => r.name === name).length > 1) fail('FLOW_REGISTRY_CLOSED duplicate ref ' + name);
const guard = spawnSync(process.execPath, ['--input-type=module', '-e', 'import { P } from ' + JSON.stringify(new URL('file://' + ADAPTER).href) + '; try { P.flow("__probe_unknown__", 1, 0); console.log("NO_THROW"); } catch (e) { console.log("THROW"); }'], { cwd: ROOT, env: { ...process.env }, encoding: 'utf8' });
if (!String(guard.stdout).includes('THROW')) fail('FLOW_REGISTRY_CLOSED unknown-name did not throw');
out('FLOW_REGISTRY_CLOSED registry=' + registry.length + ' refs=' + flowRefs.length + ' unknown_throws=1');

// ---------- 断言 4：isHot ratchet ----------
let direct = 0;
for (const f of srcFiles()) {
  const rel = path.relative(ROOT, f);
  if (rel === 'server/src/core/proto-adapter.ts') continue;
  const src = blank(fs.readFileSync(f, 'utf8'));
  const lines2 = src.split('\n');
  for (let i = 0; i < lines2.length; i++) {
    const line = lines2[i];
    let p = 0;
    while ((p = line.indexOf('isHot', p)) >= 0) {
      let q = p + 5; while (line[q] === ' ') q++;
      const prev = p > 0 ? line[p - 1] : '';
      const isDef = rel === 'server/src/core/proto.ts' && /function\s+$/.test(line.slice(Math.max(0, p - 20), p));
      if (line[q] === '(' && prev !== '.' && !isDef) direct++;
      p += 5;
    }
  }
}
out('ISHOT_RATCHET direct=' + direct + ' baseline=' + ISHOT_RATCHET_BASELINE);
if (direct > ISHOT_RATCHET_BASELINE) fail('ISHOT_RATCHET direct=' + direct + ' > baseline=' + ISHOT_RATCHET_BASELINE);

// ---------- 结论 ----------
if (red.length) {
  out('VERDICT=PROTO_ADAPTER_RED fail=' + red.length);
  process.exit(1);
}
out('VERDICT=PROTO_ADAPTER_OK');