// deps 面探针（P5-1 S1 落库）：字段数 / 死字段数 / 单模块字段数 / 总引用数 / deps.ts 行数。
//
// 口径：
//   - 字段 = ServerDeps 自有字段（继承已随 S1 删除 SendApi 归零；脚本仍兼容 extends 形态）。
//   - 死字段 = modules/** 里 0 处绑定（\bServerDeps['x']\b 或 \bdeps.x\b）。
//   - 单模块字段 = 恰好 1 个模块文件引用；多模块 = 其余。
//   - refs = 上述两类绑定的总次数（与 §22.1.1 的 612 口径一致）。
//
// 用法：node tools/check-deps-surface.mjs [--expect-fields=N] [--expect-dead=N] [--max-lines=N]
// 反证：把任一已删字段加回 deps.ts ⇒ --expect-dead=0 必红；锚点解析失败 ⇒ DEP_SURFACE_RED anchor missing。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'server', 'src');
const args = new Map(process.argv.slice(2).map((s) => {
  const m = /^--([^=]+)=(.*)$/.exec(s);
  return m ? [m[1], m[2]] : [s.replace(/^--/, ''), 'true'];
}));

function ifaceBody(src, name) {
  const i = src.indexOf('export interface ' + name);
  if (i < 0) return null;
  const o = src.indexOf('{', i);
  let d = 0;
  for (let k = o; k < src.length; k++) {
    if (src[k] === '{') d++;
    else if (src[k] === '}') { d--; if (!d) return src.slice(o + 1, k); }
  }
  return null;
}

function fields(body) {
  const out = [];
  let depth = 0, buf = '', inBlock = false, inLine = false, q = null;
  const push = () => {
    const raw = buf.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim();
    buf = '';
    if (!raw) return;
    const m = /^([A-Za-z_$][\w$]*)\s*\??\s*[:(]/.exec(raw);
    if (m) out.push(m[1]);
  };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i], nx = body[i + 1];
    if (q) { buf += ch; if (ch === '\\') { buf += nx; i++; } else if (ch === q) q = null; continue; }
    if (inLine) { buf += ch; if (ch === '\n') inLine = false; continue; }
    if (inBlock) { buf += ch; if (ch === '*' && nx === '/') { buf += nx; i++; inBlock = false; } continue; }
    if (ch === '/' && nx === '/') { inLine = true; buf += ch; continue; }
    if (ch === '/' && nx === '*') { inBlock = true; buf += ch + nx; i++; continue; }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { q = ch; buf += ch; continue; }
    if ('([{'.includes(ch)) { depth++; buf += ch; continue; }
    if (')]}'.includes(ch)) { depth--; buf += ch; continue; }
    if (ch === ';' && depth === 0) { push(); continue; }
    buf += ch;
  }
  push();
  return out;
}

const depsPath = path.join(SRC, 'core', 'deps.ts');
const depsSrc = fs.readFileSync(depsPath, 'utf8');
const depsIface = ifaceBody(depsSrc, 'ServerDeps');
if (!depsIface) {
  console.log('DEP_SURFACE_RED anchor missing: ServerDeps interface not found in core/deps.ts');
  process.exit(1);
}
const own = fields(depsIface);
if (!own.length) {
  console.log('DEP_SURFACE_RED anchor missing: ServerDeps has 0 parsed fields');
  process.exit(1);
}
const inh = fields(ifaceBody(depsSrc, 'SendApi') || '');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.ts')) out.push(p);
  }
  return out;
}
const modulesDir = path.join(SRC, 'modules');
const modFiles = walk(modulesDir, []);
if (!modFiles.length) {
  console.log('DEP_SURFACE_RED anchor missing: modules/**/*.ts not found');
  process.exit(1);
}
const modSrc = modFiles.map((f) => fs.readFileSync(f, 'utf8'));

const stat = [];
for (const name of own.concat(inh)) {
  const reT = new RegExp("ServerDeps\\s*\\[\\s*['\"]" + name + "['\"]\\s*\\]", 'g');
  const reD = new RegExp('\\bdeps\\.' + name + '\\b', 'g');
  let files = 0, refs = 0;
  for (const s of modSrc) {
    const t = (s.match(reT) || []).length;
    const dd = (s.match(reD) || []).length;
    if (t + dd) { files++; refs += t + dd; }
  }
  stat.push({ name, files, refs });
}
const dead = stat.filter((s) => s.files === 0);
const one = stat.filter((s) => s.files === 1);
const lines = depsSrc.replace(/\n+$/, '').split('\n').length;
const refs = stat.reduce((s, x) => s + x.refs, 0);

const problems = [];
if (args.has('expect-fields') && Number(args.get('expect-fields')) !== stat.length) problems.push('fields ' + stat.length + ' != ' + args.get('expect-fields'));
if (args.has('expect-dead') && Number(args.get('expect-dead')) !== dead.length) problems.push('dead ' + dead.length + ' != ' + args.get('expect-dead'));
if (args.has('max-lines') && lines > Number(args.get('max-lines'))) problems.push('deps.ts lines ' + lines + ' > ' + args.get('max-lines'));

console.log('DEP_SURFACE fields=' + stat.length + ' own=' + own.length + ' inherited=' + inh.length + ' dead=' + dead.length + ' one_use=' + one.length + ' multi=' + (stat.length - dead.length - one.length) + ' refs=' + refs + ' deps_lines=' + lines);
if (dead.length) console.log('DEAD ' + dead.map((d) => d.name).join(','));
if (problems.length) {
  console.log('DEP_SURFACE_RED ' + problems.join(' ; '));
  process.exit(1);
}
console.log('DEP_SURFACE_OK');
