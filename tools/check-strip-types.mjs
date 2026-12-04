#!/usr/bin/env node
// P2a 最小 CI 静态门禁：逐文件 stripTypeScriptTypes 覆盖 server/src/**/*.ts。
// 为什么单独成脚本：STATUS §2 门禁表要求「逐文件 strip 全过」（r329 基线 211/211），
// 此前只存在于人工 node -e 里，无脚本可进 CI；本检查不依赖任何 gitignore 数据
//（server/data、client-hot、captures），可在干净检出直接跑。
// 用法：node tools/check-strip-types.mjs
//   全过 → 打印 STRIP_TYPES_OK <n>/<n>，退出码 0；任何文件不可擦除 → 逐个列 FAIL，退出码 1。
import { stripTypeScriptTypes } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'server/src');

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
})(SRC);
files.sort();

let ok = 0;
const failed = [];
for (const f of files) {
  try {
    stripTypeScriptTypes(fs.readFileSync(f, 'utf8'), { mode: 'strip' });
    ok++;
  } catch (err) {
    failed.push(path.relative(ROOT, f) + ' :: ' + err.message);
  }
}

for (const line of failed) console.error('FAIL ' + line);
console.log('STRIP_TYPES_OK ' + ok + '/' + files.length + ' (server/src/**/*.ts, mode=strip)');
if (failed.length > 0) process.exit(1);
