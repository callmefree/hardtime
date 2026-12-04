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
export function serverSources() {
  return serverSrcFiles().map((file) => ({ file, rel: path.relative(ROOT, file), src: fs.readFileSync(file, 'utf8') }));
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
