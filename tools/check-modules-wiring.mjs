#!/usr/bin/env node
// 模块接线门禁：modules/ 里出现的「index.ts 顶层符号」必须已经 import 或经 register 注入绑定。
//
// 为什么需要它：搬迁只做搬运，处理器体逐字保留，共享能力靠 `let world = ...; register 里赋值`。
// 一旦某个符号漏绑（典型：`...mailClaimItems(ctx, m)` 这种展开调用），源码看着正常、启动也正常，
// 只有真跑到那条分支才 ReferenceError——第 324 轮 S1 的 social 154 就是这样漏的。
// 本脚本把「index.ts 顶层声明 ∩ 模块体标识符」逐个对账，漏绑立刻红。
//
// r340 Batch 7C（docs §21.14.3 第 1 行）修「设计性假绿」：
//   旧版只认 14 个模块入口文件，且 `start<0` 时把表体当空串 ⇒ 0 problem ⇒ OK；
//   新目录没有 index.ts 时也静默跳过。三种情况都会让「表被注释掉/搬走」静默通过。
//   现在：
//     ① 模块内任一份 .ts 声明了 `Record<number, Handler>` 就参与对账（表搬进 handlers.ts 也照样扫）；
//     ② 模块内找不到任何 handler 表 ⇒ 红（列出模块名）；
//     ③ 表体里一条表项都解析不到 ⇒ 红（切片/锚点失效不再等于「没问题」）；
//     ④ 目录里有 handler 表却没有 index.ts ⇒ 红（不再静默跳过；纯库目录如 shared/ 无表，仍允许）。
import fs from "node:fs";
import path from "node:path";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SRC = path.join(ROOT, "server/src");
const idx = fs.readFileSync(path.join(SRC, "index.ts"), "utf8").split("\n");
const topLevel = new Set();
for (const l of idx) {
  let m = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/.exec(l); if (m) topLevel.add(m[1]);
  m = /^(?:export\s+)?(?:const|let|var|class)\s+([A-Za-z0-9_$]+)/.exec(l); if (m) topLevel.add(m[1]);
}
/** 去掉字符串/模板串与行注释，只留代码骨架（够用即可，不做完整词法）。 */
function stripLiterals(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; continue; }
    if (ch === "'" || ch === '"' || ch === "`") {
      const q = ch; i++;
      while (i < text.length && text[i] !== q) { if (text[i] === "\\") i++; i++; }
      out += " "; continue;
    }
    out += ch;
  }
  return out;
}
/** 递归列出目录下所有 .ts（模块目录目前是扁平的，shared/ 有两层）。 */
function collectTs(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...collectTs(p));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out;
}
const TABLE_DECL = /Record<number, Handler>/;

const modDir = path.join(SRC, "modules");
if (!fs.existsSync(modDir)) { console.log("MODULE_WIRING_RED"); console.log("FAIL server/src/modules 目录缺失"); process.exit(1); }
// r330 Batch 6A：模块目录化后，一个模块 = modules/<名>/index.ts（尚未目录化的仍是 modules/<名>.ts）。
// r340：同目录/子目录下的领域逻辑文件也纳入——只要声明了 handler 表，就必须过同一套接线对账。
const problems = [];
const tableFiles = [];
let total = 0;
for (const e of fs.readdirSync(modDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
  if (e.isDirectory()) {
    const dir = path.join(modDir, e.name);
    const files = collectTs(dir);
    const withTable = files.filter((f) => TABLE_DECL.test(fs.readFileSync(f, "utf8")));
    const entry = path.join(dir, "index.ts");
    if (!fs.existsSync(entry)) {
      // 纯库目录（shared/、arena/ 等）没有表，允许；一旦有表却没入口，就是「注册不进去」的静默洞。
      if (withTable.length) problems.push(e.name + "/: 目录里有 handler 表但缺 index.ts（" + withTable.map((f) => path.relative(dir, f)).join(", ") + "）");
      continue;
    }
    total += 1;
    if (!withTable.length) { problems.push(e.name + "/index.ts: 模块内未找到 handler 表（" + TABLE_DECL + "）"); continue; }
    for (const f of withTable) tableFiles.push({ label: path.relative(modDir, f), file: f });
  } else if (e.name.endsWith(".ts")) {
    total += 1;
    tableFiles.push({ label: e.name, file: path.join(modDir, e.name) });
  }
}
for (const { label, file } of tableFiles) {
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split("\n");
  const start = lines.findIndex((l) => TABLE_DECL.test(l));
  if (start < 0) { problems.push(label + ": 表声明行未找到（锚点失效）"); continue; }
  // 绑定/声明/导入一律在「去注释去字符串」的骨架上解析：注释掉的 import 或 `let x = null as unknown as ServerDeps`
  // 不能算数（r340 实测：旧版把注释里的 `let ackCode` 也算成已绑定，漏绑会静默通过）。
  const code = stripLiterals(src);
  const imported = new Set();
  for (const m of code.matchAll(/^import\s+(?:type\s+)?\{([\s\S]*?)\}\s*from/gm)) for (const raw of m[1].split(",")) { const t = raw.trim(); if (t) imported.add(t.split(/\s+as\s+/).pop().trim()); }
  const bound = new Set([...code.matchAll(/^let ([A-Za-z_$][A-Za-z0-9_$]*) = null as unknown as ServerDeps\[/gm)].map((m) => m[1]));
  const declared = new Set([...code.matchAll(/(?:^|\s)(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)].map((m) => m[1]));
  // 注释与字符串里的同名文字不算引用（例：'gmisc.ts' 里的 ts、注释里的 ackCode(-1)）
  const tableText = lines.slice(start).join("\n");
  const body = stripLiterals(tableText);
  const used = new Set(body.match(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g) || []);
  // 自检 ①：表体里必须真有一条表项（`  123: (`），否则说明锚点/切片失效，负向对账会静默变绿。
  const entries = (tableText.match(/^ {2}\d+: \(/gm) || []).length;
  if (entries === 0) problems.push(label + ": handler 表里解析不到任何表项（切片失效或表被清空）");
  // 自检 ②：标识符集合为空同样是锚点失效。
  if (used.size === 0) problems.push(label + ": 表体标识符集合为空（锚点失效）");
  for (const name of used) {
    if (!topLevel.has(name)) continue;
    if (imported.has(name) || bound.has(name) || declared.has(name)) continue;
    problems.push(label + ": " + name + " 既没 import 也没注入绑定");
  }
}
if (problems.length) { console.log("MODULE_WIRING_RED"); for (const p of problems.slice(0, 40)) console.log("FAIL " + p); process.exit(1); }
console.log("MODULE_WIRING_OK modules=" + total);