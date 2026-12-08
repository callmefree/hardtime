// tools/lib/client-tasktext.mjs —— 用 **client-hot 的真实 JS** 渲染任务文案（不重写、不猜）。
//
// 为什么要有它（第 20J 轮）：任务栏「获得硬狼肉 0,2/3」的根因在**服务端下发形状**，
//   而唯一可信的判据是客户端 TaskManager 自己的 getTaskText / getTaskConditions。
//   所以这里按偏移从 client-hot/TaskManager.ts 切出这两个 static 方法的**原文**，
//   塞进一个 class 里真跑；切不到锚点 / 括号不配平 ⇒ 直接抛错（门禁红，不静默降级）。
//
// 注意：a.formatStr 是引擎 cc 的 js.formatStr（client-hot 里没有引擎包）。这里按已知语义
//   实现 %s/%d/%f/%i/%j/%o；本文件与门禁只依赖「%s ⇒ String(arg)」这一条，并由门禁自证。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// client-hot/ 是 .gitignore 目录（CI 干净 checkout 没有）⇒ 调用方必须先问 hasClientHot()，别在模块顶层读它。
// CLIENT_TASK_FILE 只是给门禁自测「模拟无 client-hot」用。
export const CLIENT_FILE = process.env.CLIENT_TASK_FILE || path.join(ROOT, 'client-hot/TaskManager.ts');
export const hasClientHot = (file = CLIENT_FILE) => existsSync(file);

/** cc.js.formatStr 的等价实现：逐个取参，%s 走 String()。 */
export function formatStr(fmt, ...args) {
  let i = 0;
  return String(fmt).replace(/%[sdifjo]/g, (m) => {
    const v = args[i++];
    if (m === '%s') return String(v);
    if (m === '%d' || m === '%i') return String(Number.parseInt(String(v), 10));
    if (m === '%f') return String(Number.parseFloat(String(v)));
    return JSON.stringify(v);
  });
}

/** 按 `static <name>(` 锚点切出整个方法（花括号配平，字符串内的括号不计）。 */
export function extractMethod(src, name) {
  const anchor = 'static ' + name + '(';
  const start = src.indexOf(anchor);
  if (start < 0) throw new Error('anchor missing: ' + anchor + ' @client-hot/TaskManager.ts');
  const open = src.indexOf('{', start);
  if (open < 0) throw new Error('body missing: ' + anchor);
  const BT = String.fromCharCode(96);
  let depth = 0;
  let quote = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === BT) { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return { text: src.slice(start, i + 1), start, end: i + 1 }; }
  }
  throw new Error('unbalanced braces: ' + anchor);
}

/** 装载 client-hot 真实的 getTaskText / getTaskConditions，返回可直接调用的 renderer。 */
export function loadClientTaskText(file = CLIENT_FILE) {
  const src = readFileSync(file, 'utf8');
  const text = extractMethod(src, 'getTaskText');
  const cond = extractMethod(src, 'getTaskConditions');
  const body = 'class ClientTaskTextProbe {' + text.text + ' ' + cond.text + '}\nreturn ClientTaskTextProbe;';
  // a = cc.js（formatStr）、O = TASK_STATUS 枚举（本路径只需 TASK_STATE_COMPLETE=2），其余参数本轮不触达。
  const factory = new Function('a', 'O', 'S', 'I', 'T', 'k', body);
  const Probe = factory({ formatStr }, { TASK_STATE_COMPLETE: 2 }, undefined, undefined, undefined, undefined);
  return {
    offsets: { getTaskText: text.start, getTaskConditions: cond.start },
    getTaskConditions: (...args) => Probe.getTaskConditions(...args),
    /** 任务文案：status=1 时 desc 里的 %s 由 count 填（就是玩家任务栏看到的那一行）。 */
    render: (config, status, count, maxCount = 0) => Probe.getTaskText(config, status, count, maxCount),
  };
}
