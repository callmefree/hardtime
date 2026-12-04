// tools/lib/probe-anchor.mjs —— 源码切片「锚点必中」自检（Batch 7C / r340，§21.14.3 第 5 行）
//
// 背景（§21.14.2 结论 1）：check-sweep / check-quickbar / check-tuoguanpersist 都用
//   at = SRC.indexOf(anchor); end = SRC.indexOf('\n  },', at); body = at<0||end<0 ? '' : slice
// 切片失败时 body='' ⇒ 一串 `!codeOnly.includes(...)` 负向断言恒真（假绿：代码改坏也绿）。
//
// 本库把「取体」收敛成三个函数，失败一律返回 { ok:false, reason }，调用方必须把**所有依赖该体的
// 断言**判 fail（extra 写 anchor missing），不许把空串喂给负向断言。
//
// 三个函数的返回值：{ ok, body, at, end, reason }（失败时 body 为 ''，reason 说明是哪一步失配）。

/** 定位 handler 表项体：从 `  314: (d, ctx, uuid) => {` 到该表项的结束行 `\n  },`。
 *  minLines：体至少要有几行（防止「锚点命中但只剩一行」的退化切片）。 */
export function handlerBody(src, anchor, { minLines = 4, endMark = '\n  },' } = {}) {
  const text = String(src ?? '');
  const at = text.indexOf(anchor);
  if (at < 0) return { ok: false, body: '', at: -1, end: -1, reason: 'anchor-missing' };
  const end = text.indexOf(endMark, at + anchor.length);
  if (end < 0) return { ok: false, body: '', at, end: -1, reason: 'end-missing' };
  const body = text.slice(at, end);
  const lines = body.split('\n').length;
  if (lines < minLines) return { ok: false, body, at, end, reason: 'body-too-short(lines=' + lines + ')' };
  return { ok: true, body, at, end, reason: '' };
}

/** 取两个锚点之间的文本（两锚点都必须命中，且后者必须在前者之后）。
 *  minLength：体最短字符数（默认 100，防退化切片）。 */
export function sliceBetween(src, startAnchor, endAnchor, { minLength = 100 } = {}) {
  const text = String(src ?? '');
  const at = text.indexOf(startAnchor);
  if (at < 0) return { ok: false, body: '', at: -1, end: -1, reason: 'start-anchor-missing' };
  const end = text.indexOf(endAnchor, at + startAnchor.length);
  if (end < 0) return { ok: false, body: '', at, end: -1, reason: 'end-anchor-missing' };
  if (end <= at) return { ok: false, body: '', at, end, reason: 'end-before-start' };
  const body = text.slice(at, end);
  if (body.length < minLength) return { ok: false, body, at, end, reason: 'body-too-short(len=' + body.length + ')' };
  return { ok: true, body, at, end, reason: '' };
}

/** 取顶层函数体：从 `function <name>(` 到第一个顶格 `}` 行。
 *  minLength：体最短字符数（默认 100，防「锚点 -1 ⇒ slice(-1) ⇒ 1 字符」的假绿）。 */
export function functionBody(src, name, { minLength = 100 } = {}) {
  const text = String(src ?? '');
  const anchor = 'function ' + String(name) + '(';
  const at = text.indexOf(anchor);
  if (at < 0) return { ok: false, body: '', at: -1, end: -1, reason: 'anchor-missing' };
  const close = text.indexOf('\n}', at + anchor.length);
  if (close < 0) return { ok: false, body: '', at, end: -1, reason: 'end-missing' };
  const end = close + 2;
  const body = text.slice(at, end);
  if (body.length < minLength) return { ok: false, body, at, end, reason: 'body-too-short(len=' + body.length + ')' };
  return { ok: true, body, at, end, reason: '' };
}

/** 探针侧统一包装：anchor.ok=false 时把依赖该体的断言判 fail（extra='anchor missing'）。
 * 用法：const tb = guarded(t); tb('源码 314 落盘', codeOnly.includes('world.save()')); */
export function guarded(t) {
  return (anchor, name, cond, extra) => {
    if (!anchor.ok) { t(name, false, 'anchor missing' + (anchor.reason ? ' (' + anchor.reason + ')' : '')); return false; }
    t(name, !!cond, extra);
    return true;
  };
}
