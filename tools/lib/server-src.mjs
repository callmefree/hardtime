// 服务端静态扫描的唯一源码入口：server/src/**/*.ts
//
// 为什么要有这个文件：历史上几十个探针直接 readFileSync('server/src/index.ts')，
// 一旦把 handler 搬进 server/src/modules/*.ts，这些扫描会静默失明（覆盖率不降反绿）。
// 统一从这里取「全部服务端 .ts 拼接后的源码」，搬文件只是挪位置，统计口径保持不变。
//
// 口径（与拆分前逐字节一致）：
//   - 源码 = 递归遍历 server/src 下所有 .ts，按路径排序后用换行拼接（不插入额外标记行）；
//   - handler 表 = 缩进恰好 2 空格、形如 `  123: (d, ctx, uuid) => {` 的行；
//     只认带 `Record<number, Handler>` 声明的文件，避免普通对象字面量误判；
//   - 下发点 = 与 tools/coverage-hot.mjs 完全相同的字面量正则（ctx.send / sendAs /
//     ctx.push / <x>.send( / <x>.push( / ackCode / ctx.ack）。
import fs from 'fs';
import path from 'path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
export const ROOT = path.resolve(HERE, '..', '..');
export const SERVER_SRC = path.join(ROOT, 'server/src');

/** 递归列出 server/src 下所有 .ts（绝对路径，稳定排序）。 */
export function serverSrcFiles(dir = SERVER_SRC) {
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

/** 全部服务端源码拼接文本（静态扫描用；行号仅用于日志，不参与判定）。 */
export function readServerSource() {
  return serverSrcFiles().map((f) => fs.readFileSync(f, 'utf8')).join(String.fromCharCode(10));
}

/** 按文件返回 { file, src }，需要区分来源（如「哪个模块定了 handler」）时用。 */
export function serverSources(dir = SERVER_SRC) {
  return serverSrcFiles(dir).map((file) => ({
    file,
    rel: dir === SERVER_SRC ? path.relative(ROOT, file) : path.posix.join('server/src', path.relative(dir, file).split(path.sep).join('/')),
    src: fs.readFileSync(file, 'utf8'),
  }));
}

/** 文件是否声明了 handler 注册表（迁移后每个模块都要有这行注解，否则扫描会漏计）。 */
export function declaresHandlerTable(src) {
  return src.includes('Record<number, Handler>');
}

/**
 * 只拼接「handler 接线口径」的文件（index.ts + modules/*.ts）。
 * r329 收官后 index.ts 旧表已删（不再含 Record<number, Handler>），但公共辅助函数
 * （onMonsterDead / rcPushRechargeOk 等）仍住在 index.ts，check-killreward /
 * check-recharge-unit 等静态接线守卫扫描的就是它们 —— 所以 index.ts 恒在口径内。
 */
export function readHandlerTables() {
  return serverSources()
    .filter(({ file, src }) => declaresHandlerTable(src) || file.endsWith('/index.ts'))
    .map(({ src }) => src)
    .join(String.fromCharCode(10));
}

/**
 * 扫 handler 表项：返回 Map<msgId, { file, line }>。
 * 与拆分前 index.ts-only 的实现逐条一致（同一缩进/同一前缀判定），只是多遍历了模块文件。
 */
export function scanHandlerTable() {
  const out = new Map();
  for (const { rel, src } of serverSources()) {
    if (!declaresHandlerTable(src)) continue;
    const lines = src.split(String.fromCharCode(10));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let p = 0;
      while (p < line.length && line[p] === ' ') p++;
      if (p !== 2) continue;
      const st = p;
      while (p < line.length && line[p] >= '0' && line[p] <= '9') p++;
      if (p === st) continue;
      if (line.slice(p, p + 3) !== ': (') continue;
      out.set(Number(line.slice(st, p)), { file: rel, line: i + 1 });
    }
  }
  return out;
}

/** handler 号集合（check-coverage-hot 的 captures 闸门用）。 */
export function scanHandlerIds() {
  return new Set(scanHandlerTable().keys());
}
/** 按 rel 后缀定位唯一服务端源码文件（搬家安全）：`sourceBySuffix('modules/social/index.ts')`。
 *  命中 0 个或多个 => null（调用方必须判红并打印 `file missing: <suffix>`，不许静默跳过）。 */
export function sourceBySuffix(suffix) {
  const want = String(suffix).replace(/^\/+/, '');
  const hit = serverSources().filter(({ rel }) => rel === want || rel.endsWith('/' + want));
  return hit.length === 1 ? hit[0] : null;
}

/** 把 `//` 与 `/* *\/` 注释换成空格（保留换行与字符串内容），用于「代码里不许出现 X」类断言。
 *  字符串/模板/正则里的 `//` 不当注释（旧探针用行级/正则剥注释，会误伤 URL 与正则字面量）。 */
export function stripComments(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let prev = '';
  const REGEX_LEAD = '(,=:[!&|?{};+-*%<>~^';
  while (i < n) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') {
      while (i < n && src[i] !== '\n') { out.push(' '); i++; }
      continue;
    }
    if (ch === '/' && nx === '*') {
      out.push('  '); i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { out.push(src[i] === '\n' ? '\n' : ' '); i++; }
      if (i < n) { out.push('  '); i += 2; }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      out.push(ch); i++;
      while (i < n) {
        const c = src[i];
        if (c === '\\') { out.push(c, src[i + 1] ?? ''); i += 2; continue; }
        out.push(c); i++;
        if (c === q) break;
      }
      prev = q;
      continue;
    }
    if (ch === '/' && (prev === '' || REGEX_LEAD.includes(prev))) {
      out.push(ch); i++;
      let inClass = false;
      while (i < n) {
        const c = src[i];
        if (c === '\\') { out.push(c, src[i + 1] ?? ''); i += 2; continue; }
        if (c === '\n') break;
        if (c === '[') inClass = true; else if (c === ']') inClass = false;
        out.push(c); i++;
        if (c === '/' && !inClass) break;
      }
      prev = '/';
      continue;
    }
    out.push(ch);
    if (!/\s/.test(ch)) prev = ch;
    i++;
  }
  return out.join('');
}

/** 从 openIdx（指向 `{`）起配平括号，返回配对 `}` 的下标；字符串/模板里的括号不计数。找不到 => -1。 */
export function matchBrace(src, openIdx) {
  let depth = 0;
  let i = openIdx;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      i++;
      while (i < n) {
        const c = src[i];
        if (c === '\\') { i += 2; continue; }
        i++;
        if (c === q) break;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return i; }
    i++;
  }
  return -1;
}

/** 取 handler 表项的整段函数体（Batch 7C / r340）：
 *  - 锚点 = 行首 `  965: (...) =>`（不依赖缩进宽度/形参名）；
 *  - 体 = 从 `=>` 后的 `{` 到配平的 `}`（单表达式箭头体取到行尾）；
 *  - 注释已剥（不影响定位，锚点在剥注释后的文本上找）；
 *  - 锚点未命中 / 括号不配平 => null（调用方必须判红，不许把空串当「没问题」）。 */
export function handlerBodyOf(src, id) {
  const code = stripComments(src);
  const re = new RegExp('(^|\\n)[ \\t]*' + String(id) + ':\\s*\\([^)]*\\)\\s*=>');
  const m = re.exec(code);
  if (!m) return null;
  const start = m.index + m[1].length;
  let j = m.index + m[0].length;
  while (j < code.length && /\s/.test(code[j])) j++;
  let end;
  if (code[j] === '{') {
    const close = matchBrace(code, j);
    if (close < 0) return null;
    end = close + 1;
  } else {
    const nl = code.indexOf('\n', j);
    end = nl < 0 ? code.length : nl;
  }
  return { start, end, body: code.slice(start, end) };
}

/** 全树找 handler：返回 { rel, src, start, end, body } 或 null（跨文件搬家安全）。 */
export function findHandlerBody(id) {
  for (const { rel, src } of serverSources()) {
    const hit = handlerBodyOf(src, id);
    if (hit) return { rel, src, ...hit };
  }
  return null;
}
/** 全树找「包含某段定义文本」的唯一文件（如 `function pvpCombatPreview`）；0 个或多个 => null。
 *  用途：断言某函数定义/注释，但函数住在哪个文件不该写死（搬家安全）。 */
export function sourceDefining(needle) {
  const hit = serverSources().filter(({ src }) => src.includes(needle));
  return hit.length === 1 ? hit[0] : null;
}
