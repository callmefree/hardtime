#!/usr/bin/env node
// 未解析标识符 / 命名导出门禁（r344 Batch 9G，替代 AGENTS §2.12 的手工自由标识符审计）。
//
// 为什么需要它：strip / wiring / coverage 三个门禁都不做「名字能不能解析」的判断——
//   - wiring 只对账「index.ts 顶层声明 ∩ 模块表体」，且它按反引号整段跳过模板串，
//     模板里写的引用它根本看不见（与 docs §12.2 的嵌套模板扫描失真同源）；
//   - 模块从 shared/ 里漏 import（allShop 这种 index.ts 顶层没有的符号）也不在 wiring 的集合里。
// 结果就是 r344 的 206b01f / 191a4ab / 31eddf5 / 9689f1a 四处修复：静态全绿、启动烟测也绿，
// 只有 acceptance 跑满 5 分钟才红。本脚本把「名字解析不到」提前到秒级静态阶段。
//
// 方案：tsc --noEmit（typescript 5.9，devDependency）做真正的名字解析，只取下列诊断码：
//   TS2304 找不到名字（漏 import / 拼错 / 作用域外）
//   TS2305 目标模块没有该命名导出（漏 export，9689f1a 那一类）
//   TS2614 同上（默认导入形态的变体）
//   TS2724 名字近似但不精确（导出改名）
//   TS2307 模块路径解析不到（文件搬走后 import 没改）
//   外加 TS2339 的一条窄口径：`Property 'x' does not exist on type 'ServerDeps'`——deps 字段被删了
//   但模块还按字段取（9f9c0c4 那一类：`ServerDeps['pushHgReady']` 取到 undefined，运行期静默不推包）。
//   TS2339 的其余形态（对象属性拼错等）噪音太大，不收。
// 其余 TS 诊断（TS2345/2339 等类型不匹配）一律忽略：本门禁只管名字/导出/路径能否解析，
// 不做类型正确性评审，避免把历史遗留的类型噪音变成假红。
//
// 不依赖任何 gitignore 数据（server/data、client-hot、captures），干净检出可直接跑。
// 用法：node tools/check-unresolved-symbols.mjs [--root <dir>]
//   --root 用于在临时 worktree 里复现历史坏点（该目录下必须有 tsconfig.gate.json）。
//   全绿 → 打印 UNRESOLVED_SYMBOLS_OK files=<n>；有命中 → 逐条打印后 RED，退出码 1。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const rootArg = argv.indexOf('--root');
const ROOT = rootArg >= 0 ? path.resolve(argv[rootArg + 1]) : path.resolve(HERE, '..');
const SRC = path.join(ROOT, 'server/src');
const CONFIG = path.join(ROOT, 'tsconfig.gate.json');

// 只认「名字/导出/路径解析失败」这五类，其余类型诊断不属于本门禁职责。
const CODES = new Set(['TS2304', 'TS2305', 'TS2307', 'TS2614', 'TS2724']);

function countTs(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += countTs(p);
    else if (p.endsWith('.ts')) n += 1;
  }
  return n;
}

function red(lines) {
  console.log('UNRESOLVED_SYMBOLS_RED');
  for (const l of lines) console.log(l);
  process.exit(1);
}

if (!fs.existsSync(CONFIG)) red(['FAIL tsconfig.gate.json 缺失: ' + path.relative(ROOT, CONFIG)]);
if (!fs.existsSync(SRC)) red(['FAIL server/src 缺失: ' + SRC]);

const tsc = path.join(ROOT, 'node_modules/typescript/bin/tsc');
if (!fs.existsSync(tsc)) {
  red(['FAIL 未安装 typescript（npm ci 应已按 devDependencies 安装）: ' + tsc]);
}

// 自检：源码文件数必须 >0，否则「没有诊断」只是因为什么都没编译（锚点失效式假绿）。
const files = countTs(SRC);
if (files === 0) red(['FAIL server/src 下没有 .ts 文件（切片/锚点失效）']);

const res = spawnSync(process.execPath, [tsc, '-p', CONFIG, '--pretty', 'false'], {
  cwd: ROOT,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
});
const out = String(res.stdout ?? '') + String(res.stderr ?? '');
// tsc 退出码：0 全绿 / 1 有诊断 / 2 配置或崩溃。诊断行形如 path(line,col): error TS2304: msg。
const diag = [];
const hits = [];
for (const raw of out.split('\n')) {
  const line = raw.trim();
  const m = /^(.+)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(line);
  if (!m) continue;
  diag.push(m[5]);
  const depsGone = m[5] === 'TS2339' && /does not exist on type 'ServerDeps'/.test(m[6]);
  if (CODES.has(m[5]) || depsGone) hits.push(m[1] + ':' + m[2] + ':' + m[3] + ' ' + m[5] + ' ' + m[6]);
}
// 自检：tsc 非 0 退出却一条诊断都没解析出来 ⇒ 配置错/编译器崩，必须红而不是「0 命中 = 绿」。
if (res.status !== 0 && diag.length === 0) {
  red([
    'FAIL tsc 退出码 ' + res.status + ' 但未解析到任何诊断（配置错误/编译器崩溃），原始输出：',
    out.slice(0, 4000),
  ]);
}

if (hits.length > 0) {
  red(['FAIL 未解析符号 ' + hits.length + ' 处（TS2304/2305/2307/2614/2724 + ServerDeps 失效字段）：', ...hits.map((h) => 'FAIL ' + h)]);
}

console.log('UNRESOLVED_SYMBOLS_OK files=' + files + ' codes=' + [...CODES].join(','));
