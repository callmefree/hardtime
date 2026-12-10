import { serverSources } from './lib/server-src.mjs';
// 第 226 轮：货币推送口径探针（方案 A：一袋双键镜像）。
// 依据 /workspace/.tmp/r226/currency-push-audit.md：store 只有 money/gold 两袋，客户端却是四个独立字段
//   10001 钻石 / 10002 绑钻 / 10003 金币 / 10004 绑金。历史上「扣费别名」被复用到「显示键」，
//   导致把 p.gold 推到 10004、把 p.money 推到 10002 ⇒ HUD 半边不刷新。
// 方案 A：只改显示键的选择 —— attrsOf 补镜像键，推送点统一走 pushMoneyAll/pushGoldAll/pushWalletAll；
//   扣费别名（shop.ts purseOf / bsCurrencyOf / DONATE / hecheng / tuoguanex）一律不动，经济零变化。
//
// r340（Batch 7C / §21.14.3 第 4 行）改造，逐条对应计划里的三个脆点：
//   ① 计数阈值（pushGoldAll ≥10 / pushMoneyAll ≥11）是**计数快照**：一次合法的「两个 pushGoldAll 合并成
//      一个 pushWalletAll」就会假红。换成结构不变量：每个入口在全树**唯一实现**（杜绝模块私自定义同名
//      捷径）+ 每个调用点都能解析到所属函数/handler 上下文（口径失明即红）。
//   ② sliceBetween 锚点找不到时返回 ''（负向断言恒真、正向断言恒假）。换成 functionBody/tableEntryBody：
//      括号配平取体，取不到体 ⇒ 该条断言直接 fail，extra 写 `anchor missing: <name>`。
//   ③ 口径从 readHandlerTables()（声明 Record<number,Handler> 的文件 + index.ts）换成 serverSources() 全树：
//      辅助函数一下沉到 core/** 或 modules/shared/** 就掉出口径的问题不复存在。
//   ④ 「键与取值来源不得错配」的行为版在 test/behavior/wallet-attrs.test.mjs（直接 import progress.ts 的
//      attrsOf 驱动断言）；本探针保留实现体的**解析后**断言（键集 + 取值来源），不做整帧字面量匹配。
//
// 用法：node tools/check-wallet-attrs.mjs（只做静态）；PORT=9130 时追加运行时断言（连该端口的 HOT 服）。
import { readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
let pass = 0;
const fails = [];
const ck = (name, ok, extra = '') => { if (ok) pass++; else fails.push(name); console.log((ok ? 'ok   ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); };

// ---------- 0. 源码口径：serverSources() 全树（server/src/**/*.ts），按文件保留 rel/src/code ----------
// code = 去注释、去字符串内容（长度不变）的副本：括号配平与键解析只在 code 上做，避免注释里的示例代码误判；
// 取值来源要看字符串内容（如 String(extra['money'])），所以那部分回到 src 上做。
function codeOnly(src) {
  const out = src.split('');
  let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') { out[i] = ' '; i += 1; } continue; }
    if (c === '/' && d === '*') {
      out[i] = ' '; out[i + 1] = ' '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] !== '\n') out[i] = ' '; i += 1; }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const q = c; out[i] = ' '; i += 1;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { out[i] = ' '; i += 1; }
        if (i < n) { if (src[i] !== '\n') out[i] = ' '; i += 1; }
      }
      if (i < n) { out[i] = ' '; i += 1; }
      continue;
    }
    i += 1;
  }
  return out.join('');
}
// 只去注释、保留字符串内容：注释里的示例代码（如「10004 落进 p.money += n」）不该参与顺序判定。
function noComments(src) {
  const out = src.split('');
  let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') { out[i] = ' '; i += 1; } continue; }
    if (c === '/' && d === '*') {
      out[i] = ' '; out[i + 1] = ' '; i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] !== '\n') out[i] = ' '; i += 1; }
      if (i < n) { out[i] = ' '; out[i + 1] = ' '; i += 2; }
      continue;
    }
    i += 1;
  }
  return out.join('');
}
const SRC = serverSources().map((f) => ({ rel: f.rel, src: f.src, code: codeOnly(f.src) }));
const idx = SRC.map((f) => f.src).join('\n');

const lineAt = (src, off) => src.slice(0, off).split('\n').length;
function matchParen(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '(') depth += 1;
    else if (code[i] === ')') { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}
/** 从声明起点取函数/表项的 { } 体：先跨过形参表（其中可能含对象字面量类型），再配平花括号。 */
function bodyAfter(code, from) {
  const p = code.indexOf('(', from);
  if (p < 0) return null;
  const pe = matchParen(code, p);
  if (pe < 0) return null;
  let i = pe + 1;
  while (i < code.length && code[i] !== '{') { if (code[i] === ';') return null; i += 1; }
  if (i >= code.length) return null;
  let depth = 0;
  for (let j = i; j < code.length; j += 1) {
    if (code[j] === '{') depth += 1;
    else if (code[j] === '}') { depth -= 1; if (depth === 0) return { start: from, braceStart: i, end: j + 1 }; }
  }
  return null;
}
/** 全文件的「函数体 + handler 表项体」跨度表（名字用于报错定位，不作为判定依据）。 */
const spanCache = new Map();
function spansOf(rel, code) {
  const hit = spanCache.get(rel);
  if (hit) return hit;
  const out = [];
  const reFn = /(?:^|\n)[ \t]*(?:export[ \t]+)?(?:async[ \t]+)?function[ \t]+([A-Za-z_$][\w$]*)[ \t]*\(/g;
  let m;
  while ((m = reFn.exec(code))) { const b = bodyAfter(code, m.index); if (b) out.push({ name: m[1], start: b.start, end: b.end }); }
  const reTab = /\n  (\d+): \(/g;
  while ((m = reTab.exec(code))) { const b = bodyAfter(code, m.index); if (b) out.push({ name: 'handler:' + m[1], start: b.start, end: b.end }); }
  spanCache.set(rel, out);
  return out;
}
/** 按名字取函数体（全树唯一实现）；返回 null 表示锚点缺失 —— 调用方必须判红。 */
function functionBody(name) {
  const hits = [];
  for (const f of SRC) for (const s of spansOf(f.rel, f.code)) if (s.name === name) hits.push({ rel: f.rel, ...s, src: f.src.slice(s.start, s.end), code: f.code.slice(s.start, s.end) });
  return { hits, one: hits.length === 1 ? hits[0] : null };
}
/** 按 msgId 取 handler 表项体。 */
function tableEntryBody(msgId) {
  const hits = [];
  for (const f of SRC) for (const s of spansOf(f.rel, f.code)) if (s.name === 'handler:' + msgId) hits.push({ rel: f.rel, ...s, src: f.src.slice(s.start, s.end), code: f.code.slice(s.start, s.end) });
  return { hits, one: hits.length === 1 ? hits[0] : null };
}
/** 取某函数名的体；锚点缺失/重复都判红并返回 null。 */
function needFunction(name) {
  const { hits, one } = functionBody(name);
  ck('锚点：' + name + ' 函数体可解析（全树唯一）', !!one, one ? one.rel : (hits.length ? 'duplicate defs=' + hits.length + ' ' + hits.map((h) => h.rel).join(',') : 'anchor missing: ' + name));
  return one;
}

// ---------- 静态 1：三个统一入口在全树唯一实现，且实现体键集/取值来源正确（解析后断言） ----------
const moneyBody = needFunction('pushMoneyAll');
const goldBody = needFunction('pushGoldAll');
const walletBody = needFunction('pushWalletAll');

const pairsOf = (src) => [...src.matchAll(/key:\s*(\d+)\s*,\s*value:\s*([^,}\n]+)/g)].map((m) => ({ key: m[1], val: m[2].trim() }));
const currencyKeysOf = (src) => [...src.matchAll(/key:\s*(1000[1-4])\b/g)].map((m) => m[1]);
const uniq = (a) => [...new Set(a)].sort().join('+');
/** 取值来源：value 里直接出现钱袋名，或出现「在体内由 p.<bag> 赋值的局部别名」。 */
function valueFrom(body, key, bag) {
  const ps = pairsOf(body.src).filter((p) => p.key === key);
  if (!ps.length) return { ok: false, why: 'no {key:' + key + '} pair' };
  const alias = body.src.match(new RegExp('(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*[^;]*\\bp\\.' + bag + '\\b'));
  const aliasName = alias ? alias[1] : '';
  const bad = ps.filter((p) => !new RegExp('\\b' + bag + '\\b').test(p.val) && !(aliasName && new RegExp('\\b' + aliasName + '\\b').test(p.val)));
  return { ok: bad.length === 0, why: bad.map((p) => p.key + '←' + p.val).join(' , ') };
}
if (moneyBody) {
  ck('结构：pushMoneyAll 只推 10001+10002', uniq(currencyKeysOf(moneyBody.src)) === '10001+10002', 'keys=' + uniq(currencyKeysOf(moneyBody.src)));
  const a = valueFrom(moneyBody, '10001', 'money'); const b = valueFrom(moneyBody, '10002', 'money');
  ck('结构：pushMoneyAll 的 10001 取值来自 money', a.ok, a.why);
  ck('结构：pushMoneyAll 的 10002 取值来自 money', b.ok, b.why);
}
if (goldBody) {
  ck('结构：pushGoldAll 只推 10003+10004', uniq(currencyKeysOf(goldBody.src)) === '10003+10004', 'keys=' + uniq(currencyKeysOf(goldBody.src)));
  const a = valueFrom(goldBody, '10003', 'gold'); const b = valueFrom(goldBody, '10004', 'gold');
  ck('结构：pushGoldAll 的 10003 取值来自 gold', a.ok, a.why);
  ck('结构：pushGoldAll 的 10004 取值来自 gold', b.ok, b.why);
}
if (walletBody) {
  ck('结构：pushWalletAll 推四键', uniq(currencyKeysOf(walletBody.src)) === '10001+10002+10003+10004', 'keys=' + uniq(currencyKeysOf(walletBody.src)));
  const a = valueFrom(walletBody, '10001', 'money'); const b = valueFrom(walletBody, '10002', 'money');
  const c = valueFrom(walletBody, '10003', 'gold'); const d = valueFrom(walletBody, '10004', 'gold');
  ck('结构：pushWalletAll 的 10001/10002 取值来自 money', a.ok && b.ok, a.why + ' ' + b.why);
  ck('结构：pushWalletAll 的 10003/10004 取值来自 gold', c.ok && d.ok, c.why + ' ' + d.why);
}

// ---------- 静态 2：attrsOf 通道（progress.ts）四键成对 ----------
// 取值来源的正确性由 test/behavior/wallet-attrs.test.mjs 行为驱动；这里只保证「成对」且锚点必中。
const attrsBody = needFunction('attrsOf');
if (attrsBody) {
  const ks = currencyKeysOf(attrsBody.src);
  ck('结构：attrsOf 成对推 10001+10002', ks.includes('10001') && ks.includes('10002'), 'keys=' + uniq(ks));
  ck('结构：attrsOf 成对推 10003+10004', ks.includes('10003') && ks.includes('10004'), 'keys=' + uniq(ks));
}

// ---------- 静态 3：全树 pushAttrs 调用点（结构不变量，不再数个数） ----------
// 规则：① 调用点集合非空（口径没失明）；② 每个调用点都能解析到所属函数/handler 上下文；
//       ③ 字面量帧里**镜像键不得孤立**（10002 必须配 10001、10004 必须配 10003；
//          反向不要求 —— pushCurrencyPack 的官服 28 键包只发 10001/10003 主键，是合法的）。
//       ④ 非字面量帧（传变量/attrsOf(...)）→ 看所属函数体里有没有孤立镜像字面量。
// ATT.money/ATT.gold 一并解析（core/attrs.ts），否则 10001/10003 走常量就绕过了口径。
const attSrc = SRC.find((f) => f.rel.endsWith('core/attrs.ts'));
const ATT = {};
if (attSrc) {
  const m = attSrc.src.match(/export const ATT = \{([\s\S]*?)\} as const/);
  if (m) for (const kv of m[1].matchAll(/(\w+):\s*(\d+)/g)) ATT[kv[1]] = kv[2];
}
const attOk = !!attSrc && ATT.money === '10001' && ATT.gold === '10003';
ck('结构：ATT.money/ATT.gold 可解析（10001/10003）', attOk, JSON.stringify(ATT));
function callSites(name) {
  const out = [];
  for (const f of SRC) {
    const re = new RegExp('\\b' + name + '\\(', 'g');
    let m;
    while ((m = re.exec(f.code))) {
      if (/(?:function|const|let|var)[ \t]+$/.test(f.code.slice(Math.max(0, m.index - 12), m.index))) continue;
      const open = m.index + name.length;
      const close = matchParen(f.code, open);
      if (close < 0) continue;
      if (/^[ \t]*:[ \t]*[A-Za-z_$]/.test(f.code.slice(close + 1, close + 40))) continue; // 接口/类型声明
      const spans = spansOf(f.rel, f.code);
      const owner = spans.filter((s) => m.index > s.start && m.index < s.end).sort((a, b) => b.start - a.start)[0];
      out.push({ rel: f.rel, line: lineAt(f.src, m.index), owner: owner ? owner.name : null, ownerSpan: owner ?? null, args: f.src.slice(open + 1, close), file: f });
    }
  }
  return out;
}
const attrCalls = callSites('pushAttrs');
ck('结构：全树能扫到 pushAttrs 调用点（口径非空）', attrCalls.length > 0, 'calls=' + attrCalls.length);
const orphan = attrCalls.filter((c) => !c.owner);
ck('结构：每个 pushAttrs 调用点都能定位到所属函数/handler', orphan.length === 0, orphan.slice(0, 3).map((c) => c.rel + ':' + c.line).join(' | '));

const keysInCall = (args) => {
  const out = [];
  for (const m of args.matchAll(/key:\s*(\d+)/g)) out.push(m[1]);
  for (const m of args.matchAll(/key:\s*ATT\.(\w+)/g)) if (ATT[m[1]]) out.push(ATT[m[1]]);
  return out;
};
const loneMirror = (keys) => {
  const bad = [];
  if (keys.includes('10002') && !keys.includes('10001')) bad.push('10002 无 10001');
  if (keys.includes('10004') && !keys.includes('10003')) bad.push('10004 无 10003');
  return bad;
};
const literalCalls = attrCalls.filter((c) => /key:\s*(\d+|ATT\.)/.test(c.args));
ck('结构：能解析到字面量货币帧（口径非空）', literalCalls.length > 0, 'literal=' + literalCalls.length);
const loneCalls = literalCalls.filter((c) => loneMirror(keysInCall(c.args)).length > 0);
ck('结构：字面量 pushAttrs 帧里镜像键不孤立（10002⇒10001 / 10004⇒10003）', loneCalls.length === 0, loneCalls.slice(0, 3).map((c) => c.rel + ':' + c.line + ' keys=' + keysInCall(c.args).join('/')).join(' | '));
const varCalls = attrCalls.filter((c) => !/key:\s*(\d+|ATT\.)/.test(c.args));
const loneBodies = [];
for (const c of varCalls) {
  if (!c.ownerSpan) continue;
  const body = c.file.src.slice(c.ownerSpan.start, c.ownerSpan.end);
  const ks = [...body.matchAll(/key:\s*(1000[1-4])\b/g)].map((m) => m[1]);
  const bad = loneMirror([...new Set(ks)]);
  if (bad.length) loneBodies.push(c.rel + ':' + c.line + ' owner=' + c.owner + ' ' + bad.join(','));
}
ck('结构：变量帧所属函数体内也不出现孤立镜像键', loneBodies.length === 0, loneBodies.slice(0, 3).join(' | '));

// ---------- 静态 4：三个入口的调用点（替代原「pushGoldAll ≥10 / pushMoneyAll ≥11」计数快照） ----------
// 结构不变量：调用点非空 + 每个调用点都能解析到所属函数/handler（口径失明即红）+ 实参形态为 (ctx, p…)。
for (const name of ['pushMoneyAll', 'pushGoldAll', 'pushWalletAll']) {
  const calls = callSites(name);
  const badCtx = calls.filter((c) => !c.owner);
  ck('结构：' + name + ' 调用点非空且都在可解析上下文内', calls.length > 0 && badCtx.length === 0, 'calls=' + calls.length + ' orphan=' + badCtx.slice(0, 3).map((c) => c.rel + ':' + c.line).join(','));
  const badArgs = calls.filter((c) => !/^\s*ctx\s*,\s*[A-Za-z_$][\w$.]*\s*(,|$)/.test(c.args));
  ck('结构：' + name + ' 调用点实参是 (ctx, <玩家>…)', badArgs.length === 0, badArgs.slice(0, 3).map((c) => c.rel + ':' + c.line + ' args=' + c.args.slice(0, 40)).join(' | '));
}

// ---------- 静态 5：732 签到（锚点必中，取体不再用 sliceBetween） ----------
const sign732 = tableEntryBody(732);
ck('锚点：handler 732 表项体可解析', !!sign732.one, sign732.one ? sign732.one.rel : (sign732.hits.length ? 'duplicate=' + sign732.hits.length : 'anchor missing: 732'));
if (sign732.one) {
  ck('静态：732 签到把 10004 归 gold（不再落进金币袋）', /'10003' \|\| tid === '10004'/.test(sign732.one.src));
  ck('静态：732 签到落库后有货币推送', sign732.one.src.includes('pushWalletAll(ctx, p)'));
  // 钱袋变更必须同分支置「已动」标志，否则末尾的 pushWalletAll 不会执行（HUD 停在旧值）。
  // 21B：金币产出统一过 core/rates.ts 的倍率（scaleGold/scaleGoldMoney，默认 1.0 原值直通），
  // 探针仍断言「同分支置已动标志」的语义，只放宽取值表达式。
  ck('静态：732 的 gold 变更同分支置 walletTouched', /p\.gold \+= (?:scaleGold\()?n\)?;\s*walletTouched = true/.test(sign732.one.src));
  ck('静态：732 的 money 变更同分支置 walletTouched', /p\.money \+= (?:scaleGoldMoney\()?n\)?;\s*walletTouched = true/.test(sign732.one.src));
  // 10004 分支必须早于 money 兜底：把 10004 吞进 money 袋的唯一写法就是把兜底提到前面。
  const nc732 = noComments(sign732.one.src);
  const i4 = nc732.indexOf("'10004'"); const im = nc732.indexOf('p.money += n');
  ck('静态：732 的 10004 分支早于 p.money 兜底（否则绑钻进金币袋）', i4 >= 0 && (im < 0 || i4 < im), 'i10004=' + i4 + ' imoney=' + im);
}

const signItems = needFunction('grantSignItems');
if (signItems) {
  const ncSi = noComments(signItems.src);
  ck('静态：grantSignItems 有货币推送（60+ 调用点共用）', ncSi.includes('pushWalletAll(ctx, p)'));
  // batch23j：原实现是 if (isVirtualItem(tid)) 三条 if-else（10003/10004 → gold，其余数字 → money），
  // 现已改成 switch (grantKindOf(tid))；断言保留「钱袋变更必须同分支置 touched」这条不变量，
  // 只把取值变量从 n 放宽到任意表达式（现在传的是 cnt）。
  ck('静态：grantSignItems 的 gold 分支同分支置 touched', /case 'gold':[\s\S]{0,160}?p\.gold \+= scaleGold\([^)]*\);\s*touched = true/.test(ncSi));
  ck('静态：grantSignItems 的 money 分支同分支置 touched', /case 'money':[\s\S]{0,160}?p\.money \+= scaleGoldMoney\([^)]*\);\s*touched = true/.test(ncSi));
  // 10004 归 gold 的口径搬到 core/grant.ts 的货币白名单（原断言盯的是 index.ts 里的字面 id 比较）。
  const ncGrant = noComments(read('server/src/core/grant.ts'));
  ck('静态：core/grant 货币白名单把 10004 归 gold', /'10004': 'gold'/.test(ncGrant));
  ck('静态：core/grant 货币白名单把 10003 归 gold 且 10002 归 money', /'10003': 'gold'/.test(ncGrant) && /'10002': 'money'/.test(ncGrant));
  ck('静态：core/grant 先查货币白名单再落数字兜底（否则纯数字道具又被吞成银币）',
    ncGrant.indexOf('const hit = KIND[id]') >= 0
    && ncGrant.indexOf('/^\\d+$/.test(id)') > ncGrant.indexOf('const hit = KIND[id]'),
    'white=' + ncGrant.indexOf('const hit = KIND[id]') + ' numeric=' + ncGrant.indexOf('/^\\d+$/.test(id)'));
}

const dropRows = needFunction('grantDropRows');
if (dropRows) {
  ck('静态：grantDropRows 认 10004 且归 gold',
    /tempId === '10003' \|\| tempId === '10004'/.test(dropRows.src)
    || (dropRows.src.includes('grantKindOf(tempId)') && /case 'gold':/.test(dropRows.src)));
  ck('静态：grantDropRows 改完钱袋会推送', dropRows.src.includes('pushWalletAll(ctx, p)'));
}

// ---------- 静态 6：掉落/拾取链路（r309/r320 口径，正负成对） ----------
ck('静态：拾取钱后补推货币包（官服 15 帧 28 键，r309 起走 C2S_55→入账→pushCurrencyPack）', /gotMoney > 0\)[\s\S]{0,200}pushCurrencyPack\(ctx, p\);/.test(idx));
ck('静态：杀怪掉落钱走地上实体 tId 10002（r320 canPickup=1 先到先得）', /tId: '10002'/.test(idx) && /canPickup: 1, owner: ''/.test(idx));
// ---------- 运行时（可选，连指定端口） ----------
const PORT = Number(process.env.PORT ?? 0);
if (!PORT) {
  console.log('');
  console.log('SKIP runtime (set PORT=9130 to enable)');
} else {
  const WebSocket = (await import('/workspace/hardtime/node_modules/ws/wrapper.mjs')).default;
  const protobuf = await import('/workspace/hardtime/node_modules/protobufjs/index.js');
  const root = protobuf.default.loadSync('/workspace/hardtime/proto/hot/gamepb.proto');
  const msgmap = JSON.parse(read('proto/hot/msgmap.json'));
  // 注意：proto 里的类型名按裸名解析（与 tools/check-partner.mjs 等现有探针一致），
  // 加 'gamepb.' 前缀会抛 no such type（包名不在 lookup 路径上）。
  const lookup = (name) => { try { return root.lookupType(name); } catch { return root.lookupType('gamepb.' + name); } };
  const bodyOf = (id, o) => {
    const name = msgmap.req?.[String(id)];
    if (!name) return Buffer.alloc(0);
    const typ = lookup(name);
    return Buffer.from(typ.encode(typ.fromObject(o ?? {})).finish());
  };
  const frame = (id, uuid, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeInt16LE(body.length + 6, 0); b.writeInt16LE(3, 2); b.writeInt16LE(id, 4); b.writeInt16LE(uuid, 6);
    body.copy(b, 8); return b;
  };
  // 回包帧头 14 字节：id@6 / uuid@8 / code@10 / body@14（与 tools/check-partner.mjs 的实测格式一致）。
  // 发帧帧头 8 字节：len@0 / ver@2 / id@4 / uuid@6 / body@8。
  const dec = (buf) => {
    const id = buf.readUInt16LE(6); const uuid = buf.readUInt16LE(8); const code = buf.readInt32LE(10);
    const name = msgmap.resp?.[String(id)];
    let d = null;
    if (buf.length >= 14 && name) { try { const t = lookup(name); d = t.toObject(t.decode(buf.subarray(14)), { longs: Number, defaults: false }); } catch { d = null; } }
    return { id, uuid, code, d };
  };
  const worldFile = (process.env.WORLD ?? process.env.WORLD_FILE) ?? '/workspace/.tmp/r226/walletboot/world.json';
  const world = JSON.parse(readFileSync(worldFile, 'utf8'));
  const acc = process.env.WALLET_ACC ?? 'test1';
  const p = (world.players ?? []).filter((x) => x.accountId === acc || x.id === acc).sort((a, b) => (b.items?.length ?? 0) - (a.items?.length ?? 0))[0];
  ck('运行时：存档里找到测试玩家', !!p, acc);
  const frames = [];
  const ws = new WebSocket('ws://127.0.0.1:' + PORT);
  let finResolve; const fin = new Promise((r) => (finResolve = r));
  // 登录序列与其它探针一致：C2S_1{accId} 登录账号 → C2S_3{str:roleId} 进角色
  ws.on('open', () => { ws.send(frame(1, 1, bodyOf(1, { accId: acc }))); ws.send(frame(3, 2, bodyOf(3, { str: p.id }))); });
  ws.on('message', (buf) => frames.push(dec(Buffer.from(buf))));
  const waitFor = async (pred, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = frames.find(pred); if (hit) return hit; await new Promise((r) => setTimeout(r, 40)); } return null; };
  ck('运行时：收到登录帧 S2C_3', !!(await waitFor((f) => f.id === 3)));
  const amap = {};
  // LoginPlayerRes 同时带 attrs 与 currencies：attrs 是属性增量（可能为空），currencies 是货币首屏。
  // 两者的 key 都是 net att id（10001/10002/10003/10004）。
  const absorb = (list) => { if (Array.isArray(list)) for (const a of list) if (a?.key) amap[String(a.key)] = a.value; };
  for (const f of frames) { absorb(f.d?.attrs); absorb(f.d?.currencies); }
  ck('运行时：登录后 attrs 含 10001', amap['10001'] !== undefined, JSON.stringify(amap['10001']));
  ck('运行时：10002 存在且 == 10001（绑钻镜像）', amap['10002'] !== undefined && String(amap['10002']) === String(amap['10001']), amap['10001'] + ' vs ' + amap['10002']);
  ck('运行时：登录后 attrs 含 10003', amap['10003'] !== undefined, JSON.stringify(amap['10003']));
  ck('运行时：10004 存在且 == 10003（绑金镜像）', amap['10004'] !== undefined && String(amap['10004']) === String(amap['10003']), amap['10003'] + ' vs ' + amap['10004']);
  ck('运行时：10001 == 存档 money', String(amap['10001']) === String(p.money), p.money + ' vs ' + amap['10001']);
  ck('运行时：10003 == 存档 gold', String(amap['10003']) === String(p.gold), p.gold + ' vs ' + amap['10003']);
  const pairBad = [];
  for (const f of frames) {
    if (!Array.isArray(f.d?.attrs)) continue;
    const m = {}; for (const a of f.d.attrs) if (a?.key) m[String(a.key)] = a?.value;
    if (m['10004'] !== undefined && String(m['10004']) !== String(m['10003'])) pairBad.push(f.id + ':' + JSON.stringify(m));
    if (m['10002'] !== undefined && String(m['10002']) !== String(m['10001'])) pairBad.push(f.id + ':' + JSON.stringify(m));
  }
  ck('运行时：任何属性帧的镜像键都与主键等值', pairBad.length === 0, pairBad.slice(0, 3).join(' | '));
  try { ws.close(); } catch {}
}

console.log('');
if (fails.length) { console.log('WALLET_ATTRS FAIL pass=' + pass + ' fail=' + fails.length + ' ' + fails.slice(0, 5).join(' | ')); process.exit(1); }
console.log('WALLET_ATTRS OK pass=' + pass + ' fail=0');
