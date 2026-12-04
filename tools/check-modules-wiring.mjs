#!/usr/bin/env node
// 模块接线门禁：modules/*.ts 里出现的「index.ts 顶层符号」必须已经 import 或经 register 注入绑定。
//
// 为什么需要它：搬迁只做搬运，处理器体逐字保留，共享能力靠 `let world = ...; register 里赋值`。
// 一旦某个符号漏绑（典型：`...mailClaimItems(ctx, m)` 这种展开调用），源码看着正常、启动也正常，
// 只有真跑到那条分支才 ReferenceError——第 324 轮 S1 的 social 154 就是这样漏的。
// 本脚本把「index.ts 顶层声明 ∩ 模块体标识符」逐个对账，漏绑立刻红。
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

const modDir = path.join(SRC, "modules");
if (!fs.existsSync(modDir)) { console.log("MODULE_WIRING_OK modules=0"); process.exit(0); }
// r330 Batch 6A：模块目录化后，一个模块 = modules/<名>/index.ts（尚未目录化的仍是 modules/<名>.ts）。
// 只认「模块入口文件」，同目录下的领域逻辑文件不参与本门禁（口径与目录化前一致：14 个模块）。
const units = [];
for (const e of fs.readdirSync(modDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
  if (e.isDirectory()) {
    const idx = path.join(modDir, e.name, "index.ts");
    if (fs.existsSync(idx)) units.push({ label: e.name + "/index.ts", file: idx });
  } else if (e.name.endsWith(".ts")) {
    units.push({ label: e.name, file: path.join(modDir, e.name) });
  }
}
const problems = [];
let total = 0;
for (const u of units) {
  const f = u.label;
  const src = fs.readFileSync(u.file, "utf8");
  const imported = new Set();
  for (const m of src.matchAll(/^import\s+(?:type\s+)?\{([\s\S]*?)\}\s*from/gm)) for (const raw of m[1].split(",")) { const t = raw.trim(); if (t) imported.add(t.split(/\s+as\s+/).pop().trim()); }
  const bound = new Set([...src.matchAll(/^let ([A-Za-z_$][A-Za-z0-9_$]*) = null as unknown as ServerDeps\[/gm)].map((m) => m[1]));
  const declared = new Set([...src.matchAll(/(?:^|\s)(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)].map((m) => m[1]));
  const start = src.split("\n").findIndex((l) => /Record<number, Handler>/.test(l));
  // 注释与字符串里的同名文字不算引用（例：'gmisc.ts' 里的 ts、注释里的 ackCode(-1)）
  const body = stripLiterals(start < 0 ? "" : src.split("\n").slice(start).join("\n"));
  const used = new Set(body.match(/\b[A-Za-z_$][A-Za-z0-9_$]*\b/g) || []);
  total += 1;
  for (const name of used) {
    if (!topLevel.has(name)) continue;
    if (imported.has(name) || bound.has(name) || declared.has(name)) continue;
    problems.push(f + ": " + name + " 既没 import 也没注入绑定");
  }
}
if (problems.length) { console.log("MODULE_WIRING_RED"); for (const p of problems.slice(0, 40)) console.log("FAIL " + p); process.exit(1); }
console.log("MODULE_WIRING_OK modules=" + total);