// test/behavior/_clientjs.mjs —— 从 client-hot/ 真实 bundle 里抠出函数体并在 Node 里跑。
//
// 为什么不用抄一份：19N 的 crash.mjs 是「手抄客户端逻辑」，抄错就等于自证。这里改成
// 从官方客户端源码里按函数名做花括号配平抽取，函数体逐字来自 bundle，只替换外部依赖
// （GlobalData.playerData / ConfigManager / ItemConst 等）为夹具。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** `client-hot/` 在 .gitignore 里（官方客户端源码不入库），干净检出/CI 上不存在。
 *  与 `_harness.mjs` 的 HAS_DATA 同一纪律：缺素材就 skip，不许因缺素材红。 */
export const HAS_CLIENT = fs.existsSync(path.join(ROOT, 'client-hot', 'RoleQiangHuaView.ts'))
  && fs.existsSync(path.join(ROOT, 'client-hot', 'PlayerData.ts'));
export const CLIENT_SKIP = HAS_CLIENT ? false : 'no client-hot/ (gitignored)';

export const readClient = (f) => fs.readFileSync(path.join(ROOT, 'client-hot', f), 'utf8');

/** 从 bundle 文本里按名字抽一个函数（含参数表与函数体），花括号配平。
 *  kind='static' 匹配 `static NAME(`；'instance' 匹配前面不是 `.`/标识符字符的 `NAME(`。 */
export function extractFn(src, name, kind = 'instance') {
  const pat = kind === 'static'
    ? new RegExp('static ' + name + '\\s*\\(', 'g')
    : new RegExp('(?<![.\\w$])' + name + '\\s*\\(', 'g');
  let m;
  while ((m = pat.exec(src))) {
    const start = src.indexOf('{', m.index + m[0].length);
    if (start < 0) continue;
    let depth = 0;
    let i = start;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) break; }
    }
    if (depth !== 0) continue;
    return { head: src.slice(m.index, start).trim(), body: src.slice(start, i + 1) };
  }
  throw new Error('client fn not found: ' + name + ' (' + kind + ')');
}

/** 把抽出来的 `name(args){...}` 变成可调用函数。`ctx` 是 `this`，`deps` 提供外部符号。 */
export function compileFn(src, name, kind, deps = {}, ctx = null) {
  const { head, body } = extractFn(src, name, kind);
  const params = head.slice(head.indexOf('(') + 1, head.lastIndexOf(')')).trim();
  const names = Object.keys(deps);
  const vals = names.map((k) => deps[k]);
  // eslint-disable-next-line no-new-func
  const maker = new Function(...names, 'return function ' + name + '(' + params + ')' + body + ';');
  const fn = maker(...vals);
  return ctx ? fn.bind(ctx) : fn;
}