// tools/check-answer-uuid.mjs —— 门禁：同一请求 uuid 下，「非应答帧」不得先于「应答帧」发出。
//
// 依据（第 19Z 轮；官服 1305 份抓包全量普查，脚本 /workspace/.tmp/19z/{amap,g15b,order4,conform}.mjs）：
//   客户端 client-hot/NetClient.ts:30113 onDealMessage：
//     if(t>0&&this._msgCallBackMap.has(t)){ let n=this._msgCallBackMap.get(t); this._msgCallBackMap.delete(t); … }
//   回调表只按 uuid 单次消费、**不校验回包 msgId** ⇒ 任何带请求 uuid 的帧先到，就把本该由「应答帧」
//   消费的回调抢走，回调拿到错类型的 body（19S：S2C_15 抢走 C2S_53 的回调，t.list 为 undefined 抛 TypeError）。
//
// 官服口径（29938 个带 uuid 请求的逐条核对）：
//   · 绝大多数请求的第一帧带 uuid 帧**就是应答帧**（同号，或 SUBSTITUTE 里的官服实证替代号）；
//   · S2C_15 **不是**「恒 uuid=0」（19S 的该结论只看了多数派）：3147 帧为 0，另有 140 帧确实带请求 uuid，
//     但它们一律排在应答帧**之后**（req=61/67/68/472/71/54/943 全部 idx15=1）⇒ 抢不到回调；
//   · 少数请求（59/1842/471/969）没有 resp 类型，官服用 S2C_15 或空 ack 当唯一应答 —— 本仓库用
//     ackCode(自身 msgId) 应答，body 为 null 且客户端回调只判 code，安全。
//
// 判据 R3：handler 内，任何带非 0 uuid 的帧，若其 msgId ∉ answerSet，且排在首个 answerSet 帧之前 ⇒ 红。
//   answerSet = {handler 自身 msgId} ∪ SUBSTITUTE[handler]；
//   豁免：S2C_20 ErrorMsg（错误是终止态，客户端拿 code<0 即结束回调）与 `return ctx.send(...)` 这类早退帧。
//
// 自证：本规则对官服抓包全绿（tools/check-answer-uuid.mjs --official），对本仓库 HEAD 必红。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = 'server/src';

// 官服实证的「跨号应答」替代表（/workspace/.tmp/19z/amap.mjs：请求号 -> 首个带 uuid 的回包号，出现>=3 次）。
// 只收「请求号自己从未作为首帧出现」的那些，避免把 15 之类的推送误判成合法应答。
const SUBSTITUTE = {
  162: [20], 209: [201, 315], 210: [201], 211: [201], 214: [201, 315],
  237: [233], 239: [20], 248: [20], 265: [255], 351: [352],
  685: [20], 691: [15], 692: [15], 698: [15], 1502: [201], 1792: [201], 2081: [2079],
};

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
})(ROOT);

function argList(src, open) {
  let d = 0, i = open;
  for (; i < src.length; i++) { const c = src[i]; if (c === '(') d++; else if (c === ')') { d--; if (!d) break; } }
  const body = src.slice(open + 1, i); const args = []; let dd = 0, cur = '';
  for (const ch of body) {
    if ('([{'.includes(ch)) dd++; if (')]}'.includes(ch)) dd--;
    if (ch === ',' && dd === 0) { args.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) args.push(cur.trim());
  return args;
}

// 这些 helper 最终下发的是 S2C_15（货币族）；pushForgeEcho 下发 10 + 15，按 10 计（更保守）。
const HELPER_MSGID = {
  pushAttrs: '15', pushMoneyAll: '15', pushGoldAll: '15', pushWalletAll: '15', pushForgeEcho: '10',
};

const problems = [];
let handlerCount = 0, emitCount = 0;

for (const f of files) {
  const src = readFileSync(f, 'utf8');
  const lines = src.split('\n');
  const handlers = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s{2,4}(\d{1,4}):\s*\(/.exec(lines[i]);
    if (m) handlers.push({ id: Number(m[1]), line: i + 1, pos: src.indexOf(lines[i]) });
  }
  if (!handlers.length) continue;
  const marks = [];
  const re = /ctx\.(send|push|ack)\(|\b(pushAttrs|pushMoneyAll|pushGoldAll|pushWalletAll|pushForgeEcho|ackCode)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const open = src.indexOf('(', m.index);
    const args = argList(src, open);
    const line = src.slice(0, m.index).split('\n').length;
    let kind, msgId, uuidArg;
    if (m[2] === 'ackCode') { kind = 'ackCode'; msgId = args[1]; uuidArg = args[3] ?? null; }
    else if (m[2]) { kind = m[2]; msgId = HELPER_MSGID[m[2]]; uuidArg = args[args.length - 1] ?? null; }
    else { kind = 'ctx.' + m[1]; msgId = args[0]; uuidArg = m[1] === 'ack' ? (args[1] ?? null) : (args.length >= 4 ? args[3] : null); }
    // 早退帧（`return ctx.send(...)` / `return ackCode(...)`）是终止路径，不算「先于应答」。
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const prefix = src.slice(lineStart, m.index);
    const isReturn = /\breturn\s+[^;]*$/.test(prefix);
    marks.push({ kind, line, pos: m.index, msgId: msgId == null ? null : String(msgId), uuidArg: uuidArg == null ? null : String(uuidArg), isReturn });
  }
  for (let hi = 0; hi < handlers.length; hi++) {
    const h = handlers[hi];
    const end = hi + 1 < handlers.length ? handlers[hi + 1].pos : src.length;
    const own = marks.filter((x) => x.pos > h.pos && x.pos < end);
    handlerCount++;
    const answerIds = new Set([String(h.id), ...(SUBSTITUTE[h.id] ?? []).map(String)]);
    const ai = own.findIndex((x) => answerIds.has(String(x.msgId)));
    for (let k = 0; k < own.length; k++) {
      const x = own[k];
      emitCount++;
      const carries = x.uuidArg && x.uuidArg !== '0';
      if (!carries) continue;
      if (x.msgId === '20') continue;          // 错误帧是终止态
      if (x.isReturn) continue;                 // 早退路径
      if (ai >= 0 && k < ai && !answerIds.has(String(x.msgId))) {
        problems.push({ file: relative(ROOT, f), line: x.line, handler: h.id, msgId: x.msgId, kind: x.kind, answerLine: own[ai].line });
      }
    }
  }
}

// ── 独立检查：pushAttrs 家族的 S2C_15 恒 uuid=0 ────────────────────────────
// handler 循环只看「handler 内部」的调用点，看不到顶层 helper（pushAttrs 本身住在 index.ts）。
// 19S 的根因恰恰就在这个 helper 里，所以必须单独钉：把 `0, 0` 改回 `0, uuid` ⇒ 本条必红。
{
  const src = readFileSync(join(ROOT, 'index.ts'), 'utf8');
  const m = /function pushAttrs\s*\(/.exec(src);
  if (!m) {
    problems.push({ file: 'index.ts', line: 0, handler: '-', msgId: '15', kind: 'pushAttrs', detail: 'anchor missing: 找不到 pushAttrs 定义' });
  } else {
    // 参数表含类型注解花括号，先跳过参数列表再配平函数体。
    let pd = 0, pi = src.indexOf('(', m.index);
    for (; pi < src.length; pi++) { const c = src[pi]; if (c === '(') pd++; else if (c === ')') { pd--; if (!pd) break; } }
    const start = src.indexOf('{', pi);
    let depth = 0, i = start;
    for (; i < src.length; i++) { const c = src[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) break; } }
    const body = src.slice(start, i + 1);
    const line0 = src.slice(0, m.index).split('\n').length;
    if (body.length < 100) {
      problems.push({ file: 'index.ts', line: line0, handler: '-', msgId: '15', kind: 'pushAttrs', detail: 'anchor missing: pushAttrs 函数体为空' });
    } else {
      const s15 = /ctx\.send\(15,\s*\{ id, attrs: cur \},\s*0,\s*([^)]*)\)/.exec(body);
      if (!s15) {
        problems.push({ file: 'index.ts', line: line0, handler: '-', msgId: '15', kind: 'pushAttrs', detail: 'anchor missing: pushAttrs 里找不到 ctx.send(15, { id, attrs: cur }, 0, …)' });
      } else if (s15[1].trim() !== '0') {
        problems.push({ file: 'index.ts', line: line0, handler: '-', msgId: '15', kind: 'pushAttrs', detail: 'S2C_15 的 uuid 实参是「' + s15[1].trim() + '」，必须是字面量 0' });
      }
    }
  }
}

if (problems.length) {
  for (const p of problems) console.log('FAIL ' + p.file + ':' + p.line + ' handler ' + p.handler + ' — ' + p.kind + ' S2C_' + p.msgId + ' 携带请求 uuid 且先于应答帧（应答在 line ' + p.answerLine + '）');
  console.log('ANSWER_UUID_GATE_RED: ' + problems.length + ' 处「非应答帧抢回调」（扫描 ' + handlerCount + ' handler / ' + emitCount + ' 处下发）');
  process.exit(1);
}
console.log('ANSWER_UUID_GATE_GREEN: ' + handlerCount + ' handler / ' + emitCount + ' 处下发，无「非应答帧抢回调」');