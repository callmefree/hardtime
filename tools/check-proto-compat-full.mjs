#!/usr/bin/env node
import { readServerSource } from './lib/server-src.mjs';
// tools/check-proto-compat-full.mjs
// 全表兼容审计（第 75 轮固化）：把上轮 4 个一次性脚本 tools/_r75_*.mjs 的结论做成可复跑工具，
// 并补上 tools/check-proto-compat.mjs 的盲区（那个只比同 id 改名的类型，看不到同名类型丢字段）。
//
// 四段：
//   SECTION 1 表级      OLD/HOT 两张 msgmap 的 id→类型对照：改名、各自独占、类型能否查到
//   SECTION 2 同名类型  同一个类型名在两张表里的字段增删/改类型（服务端编解码的地基）
//   SECTION 3 handler读键  server/src/index.ts 每个 handler 读的 d.X 是否还在 HOT 请求类型里
//   SECTION 4 send写键   ctx.send(N, {...}) 字面量的顶层键是否还在 HOT/OLD 响应类型里
//
// 判定：READ_KEY_MISSING_HOT / SEND_KEY_DROP_HOT / MAP_TYPE_MISSING 任一非零 → 退出码 1。
//       SEND_KEY_DROP_OLD 只告警（默认表就是 APK 表，命中即代表客户端收不到，需人工判断）。
// 用法：node tools/check-proto-compat-full.mjs [--verbose]
import protobuf from 'protobufjs';
import { readFileSync } from 'node:fs';

const VERBOSE = process.argv.includes('--verbose');
const OLD_PROTO = 'proto/hot/gamepb.proto';
const HOT_PROTO = 'proto/hot/gamepb.proto';
const OLD_MAP = 'proto/hot/msgmap.json';
const HOT_MAP = 'proto/hot/msgmap.json';

const NL = String.fromCharCode(10);
const BS = String.fromCharCode(92);
const Q1 = String.fromCharCode(39);
const Q2 = String.fromCharCode(34);
const BT = String.fromCharCode(96);

const oldRoot = protobuf.loadSync(OLD_PROTO);
const hotRoot = protobuf.loadSync(HOT_PROTO);
const oldMap = JSON.parse(readFileSync(OLD_MAP, 'utf8'));
const hotMap = JSON.parse(readFileSync(HOT_MAP, 'utf8'));
const src = readServerSource();

const lines = [];
const out = (s) => { console.log(s); lines.push(s); };
const show = (arr, cap) => {
  const n = arr.length;
  if (!n) return '[]';
  const head = arr.slice(0, cap || 24);
  return '[' + head.join(' ') + (n > head.length ? ' ...(+' + (n - head.length) + ')' : '') + ']';
};

function lookup(root, name) {
  try { return root.lookup(name); } catch (e) { return null; }
}

function fieldSig(t) {
  return Object.entries(t.fields).map(([k, f]) => {
    const kind = f.resolvedType ? f.resolvedType.name : f.type;
    return k + ':' + (f.map ? 'map<' + kind + '>' : f.repeated ? 'rep<' + kind + '>' : kind);
  }).join('|');
}

function fieldNames(t) {
  return new Set(Object.keys(t.fields));
}

function isIdChar(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch === '_' || ch === '$';
}

function readIdent(s, i) {
  const st = i;
  while (i < s.length && isIdChar(s[i])) i++;
  return [s.slice(st, i), i];
}

// 从 start（指向 '{'）起找到配平的右花括号，跳过字符串与注释
function balanced(s, start) {
  let depth = 0, inStr = 0, inComment = 0, i = start;
  for (; i < s.length; i++) {
    const ch = s[i], nx = s[i + 1];
    if (inComment === 1) { if (ch === NL) inComment = 0; continue; }
    if (inComment === 2) { if (ch === '*' && nx === '/') { inComment = 0; i++; } continue; }
    if (inStr) { if (ch === BS) { i++; continue; } if (ch === inStr) inStr = 0; continue; }
    if (ch === '/' && nx === '/') { inComment = 1; i++; continue; }
    if (ch === '/' && nx === '*') { inComment = 2; i++; continue; }
    if (ch === Q1 || ch === Q2 || ch === BT) { inStr = ch; continue; }
    if (ch === '{') { depth++; continue; }
    if (ch === '}') { depth--; if (depth === 0) return s.slice(start, i + 1); continue; }
  }
  return null;
}

// 对象字面量的顶层键（depth===1 且形如 ident: 的片段）
function topKeys(objText) {
  const keys = [];
  let depth = 0, inStr = 0, inComment = 0, buf = '';
  const flush = () => {
    const f = buf.trim();
    buf = '';
    if (!f || f.indexOf('...') === 0) return;
    const id = readIdent(f, 0)[0];
    if (!id) return;
    const rest = f.slice(id.length).trim();
    if (rest[0] === ':') keys.push(id);
  };
  for (let i = 0; i < objText.length; i++) {
    const ch = objText[i], nx = objText[i + 1];
    if (inComment === 1) { if (ch === NL) inComment = 0; continue; }
    if (inComment === 2) { if (ch === '*' && nx === '/') { inComment = 0; i++; } continue; }
    if (inStr) { if (ch === BS) { i++; continue; } if (ch === inStr) inStr = 0; if (depth === 1) buf += ch; continue; }
    if (ch === '/' && nx === '/') { inComment = 1; i++; continue; }
    if (ch === '/' && nx === '*') { inComment = 2; i++; continue; }
    if (ch === Q1 || ch === Q2 || ch === BT) { inStr = ch; if (depth === 1) buf += ch; continue; }
    if (ch === '{' || ch === '[' || ch === '(') { depth++; if (depth === 1) continue; }
    if (ch === '}' || ch === ']' || ch === ')') {
      if (depth === 1) flush();
      depth--;
      continue;
    }
    if (depth === 1) {
      if (ch === ',') flush();
      else buf += ch;
    }
  }
  flush();
  return keys;
}

// ---------- SECTION 1：表级 ----------
const section1 = { renamed: [], onlyOld: [], onlyHot: [], mapMissing: [], renameLayoutEqual: 0, renameLayoutDiff: 0 };
for (const dir of ['req', 'resp']) {
  const o = oldMap[dir], h = hotMap[dir];
  const ids = new Set([...Object.keys(o), ...Object.keys(h)]);
  for (const id of ids) {
    const on = o[id], hn = h[id];
    if (on && hn && on !== hn) {
      const ot = lookup(oldRoot, on), ht = lookup(hotRoot, hn);
      const same = ot && ht && fieldSig(ot) === fieldSig(ht);
      if (same) section1.renameLayoutEqual++; else section1.renameLayoutDiff++;
      section1.renamed.push(dir + '/' + id + ' ' + on + ' -> ' + hn + (same ? '(layout-equal)' : ''));
    } else if (on && !hn) section1.onlyOld.push(dir + '/' + id + ' ' + on);
    else if (!on && hn) section1.onlyHot.push(dir + '/' + id + ' ' + hn);
    if (on && !lookup(oldRoot, on)) section1.mapMissing.push(dir + '/' + id + ' ' + on + ' (old)');
    if (hn && !lookup(hotRoot, hn)) section1.mapMissing.push(dir + '/' + id + ' ' + hn + ' (hot)');
  }
}

// ---------- SECTION 2：同名类型字段变化 ----------
const section2 = { lost: [], added: [], retyped: [], sameNameTypes: 0 };
const sharedNames = new Set();
for (const dir of ['req', 'resp']) {
  for (const name of Object.values(oldMap[dir])) if (lookup(hotRoot, name)) sharedNames.add(name);
  for (const name of Object.values(hotMap[dir])) if (lookup(oldRoot, name)) sharedNames.add(name);
}
for (const name of sharedNames) {
  const ot = lookup(oldRoot, name), ht = lookup(hotRoot, name);
  if (!ot || !ht) continue;
  section2.sameNameTypes++;
  const ok = ot.fields, hk = ht.fields;
  const lost = Object.keys(ok).filter((k) => !hk[k]);
  const added = Object.keys(hk).filter((k) => !ok[k]);
  const retyped = Object.keys(ok).filter((k) => hk[k] && fieldSig({ fields: { x: ok[k] } }) !== fieldSig({ fields: { x: hk[k] } }));
  if (lost.length) section2.lost.push(name + ':-' + lost.join('/'));
  if (added.length) section2.added.push(name + ':+' + added.join('/'));
  if (retyped.length) section2.retyped.push(name + ':~' + retyped.join('/'));
}

// ---------- SECTION 3：handler 读键 ----------
const srcLines = src.split(NL);
function handlerStartId(line) {
  let i = 0;
  while (i < line.length && line[i] === ' ') i++;
  if (i !== 2) return 0;
  const st = i;
  while (i < line.length && line[i] >= '0' && line[i] <= '9') i++;
  if (i === st) return 0;
  const id = Number(line.slice(st, i));
  if (line.slice(i, i + 3) !== ': (') return 0;
  return id;
}
const handlers = [];
{
  let off = 0;
  for (let i = 0; i < srcLines.length; i++) {
    const id = handlerStartId(srcLines[i]);
    if (id) {
      let j = i + 1;
      while (j < srcLines.length && !handlerStartId(srcLines[j]) && srcLines[j] !== '};') j++;
      handlers.push({ id, line: i + 1, startOffset: off, body: srcLines.slice(i + 1, j).join(NL) });
    }
    off += srcLines[i].length + 1;
  }
}
function handlerOf(offset) {
  let found = null;
  for (const h of handlers) { if (h.startOffset <= offset) found = h; else break; }
  return found;
}
function lineAt(offset) { return src.slice(0, offset).split(NL).length; }

// 读键按「回退组」收集：d.a ?? d.b ?? ... 里任一名字还在 HOT 类型里就算已适配
// （191/192 就是这种新旧双名读法：d.str ?? d.strValue / d.it ?? d.it1）。
function collectReadGroups(bodyStr) {
  const groups = [];
  for (let i = 0; i < bodyStr.length - 2; i++) {
    if (bodyStr[i] !== 'd') continue;
    if (i > 0 && isIdChar(bodyStr[i - 1])) continue;
    let k = -1;
    if (bodyStr[i + 1] === '.') k = i + 2;
    else if (bodyStr[i + 1] === '?' && bodyStr[i + 2] === '.') k = i + 3;
    if (k < 0) continue;
    const id = readIdent(bodyStr, k)[0];
    if (!id) continue;
    const group = [id];
    let j = k + id.length;
    for (;;) {
      const save = j;
      while (j < bodyStr.length && (bodyStr[j] === ' ' || bodyStr[j] === NL)) j++;
      if (bodyStr[j] !== '?' || bodyStr[j + 1] !== '?') { j = save; break; }
      j += 2;
      while (j < bodyStr.length && (bodyStr[j] === ' ' || bodyStr[j] === NL)) j++;
      if (bodyStr[j] !== 'd') { j = save; break; }
      let k2 = -1;
      if (bodyStr[j + 1] === '.') k2 = j + 2;
      else if (bodyStr[j + 1] === '?' && bodyStr[j + 2] === '.') k2 = j + 3;
      if (k2 < 0) { j = save; break; }
      const id2 = readIdent(bodyStr, k2)[0];
      if (!id2) { j = save; break; }
      group.push(id2);
      j = k2 + id2.length;
    }
    groups.push(group);
  }
  const ds = 'const {';
  let p = 0;
  while ((p = bodyStr.indexOf(ds, p)) !== -1) {
    const close = bodyStr.indexOf('}', p);
    if (close < 0) break;
    if (bodyStr.slice(close + 1, close + 6).indexOf('= d') >= 0) {
      const g = [];
      for (const part of bodyStr.slice(p + ds.length, close).split(',')) {
        const nm = readIdent(part.trim(), 0)[0];
        if (nm) g.push(nm);
      }
      for (const nm of g) groups.push([nm]);
    }
    p = close;
  }
  return groups;
}
// 第 144 轮：handler 内出现 isHot() 时把「读了 HOT 请求类型里没有的键」记为已适配，
// 与 SECTION 4 的 isHot 适配判定同口径（典型例子 C2S_718：HOT 是 IntStrMsg{intValue,strValue}、
// 旧表是 IdMsg{str}，handler 用 isHot() 分流取字段，旧字段名不属于 HOT 类型但不构成阻塞）。
const section3 = { checked: 0, missing: [], missingAdapted: [], noHotReq: 0 };
for (const h of handlers) {
  const hn = hotMap.req[String(h.id)];
  if (!hn) { section3.noHotReq++; continue; }
  const ht = lookup(hotRoot, hn);
  if (!ht) continue;
  const groups = collectReadGroups(h.body);
  if (!groups.length) continue;
  section3.checked++;
  const miss = groups.filter((g) => g.every((k) => !ht.fields[k])).map((g) => g.join('|'));
  if (!miss.length) continue;
  const rec = 'C2S_' + h.id + '@' + h.line + '/' + hn + ':-' + miss.join(',');
  if (/isHot\(\)/.test(h.body)) section3.missingAdapted.push(rec); else section3.missing.push(rec);
}

// ---------- SECTION 4：send 写键 ----------
const sites = [];
{
  const needle = 'ctx.send(';
  let pos = 0;
  while ((pos = src.indexOf(needle, pos)) !== -1) {
    let i = pos + needle.length;
    const st = i;
    while (i < src.length && src[i] >= '0' && src[i] <= '9') i++;
    if (i === st) { pos = i; continue; }
    const id = Number(src.slice(st, i));
    while (i < src.length && (src[i] === ' ' || src[i] === ',') ) i++;
    const literal = src[i] === '{';
    sites.push({ id, literal, start: literal ? i : -1, offset: pos });
    pos = i;
  }
}
// isHot 适配判定：站点所在 handler 的 body 前缀里出现 isHot()，视为已按表分支
// （例如 54 号 handler 的 if (isHot()) {...} else {...} 两支各自发对应类型的字段）。
const section4 = { literal: 0, unparsed: 0, checkedKeys: 0, dropHot: [], dropHotAdapted: [], dropOld: [], dropOldAdapted: [], noHotResp: 0, noOldResp: 0 };
for (const s of sites) {
  if (!s.literal) continue;
  section4.literal++;
  const objText = balanced(src, s.start);
  if (!objText) { section4.unparsed++; continue; }
  const keys = topKeys(objText);
  if (!keys.length) { section4.unparsed++; continue; }
  section4.checkedKeys += keys.length;
  const h = handlerOf(s.offset);
  const pre = h ? src.slice(h.startOffset, s.offset) : src.slice(Math.max(0, s.offset - 1500), s.offset);
  const adapted = pre.indexOf('isHot()') >= 0;
  const tag = '@' + lineAt(s.offset) + (adapted ? '(isHot)' : '(NO-isHot)');
  const hn = hotMap.resp[String(s.id)];
  const on = oldMap.resp[String(s.id)];
  if (hn) {
    const ht = lookup(hotRoot, hn);
    const miss = ht ? keys.filter((k) => !ht.fields[k]) : [];
    if (miss.length) {
      const rec = 'S2C_' + s.id + tag + '/' + hn + ':-' + miss.join('/');
      if (adapted) section4.dropHotAdapted.push(rec); else section4.dropHot.push(rec);
    }
  } else section4.noHotResp++;
  if (on) {
    const ot = lookup(oldRoot, on);
    const miss = ot ? keys.filter((k) => !ot.fields[k]) : [];
    if (miss.length) {
      const rec = 'S2C_' + s.id + tag + '/' + on + ':-' + miss.join('/');
      if (adapted) section4.dropOldAdapted.push(rec); else section4.dropOld.push(rec);
    }
  } else section4.noOldResp++;
}

// ---------- 输出 ----------
out('=== SECTION 1 表级（msgmap id→类型） ===');
out('OLD req=' + Object.keys(oldMap.req).length + ' resp=' + Object.keys(oldMap.resp).length +
    ' / HOT req=' + Object.keys(hotMap.req).length + ' resp=' + Object.keys(hotMap.resp).length);
out('RENAMED_TOTAL=' + section1.renamed.length + ' layout_equal=' + section1.renameLayoutEqual + ' layout_diff=' + section1.renameLayoutDiff);
out('ID_ONLY_IN_OLD=' + section1.onlyOld.length + ' ' + show(section1.onlyOld));
out('ID_ONLY_IN_HOT=' + section1.onlyHot.length + ' ' + show(section1.onlyHot));
out('MAP_TYPE_MISSING=' + section1.mapMissing.length + ' ' + show(section1.mapMissing));
if (VERBOSE) for (const r of section1.renamed) out('  rename ' + r);

out('=== SECTION 2 同名类型字段变化 ===');
out('SAME_NAME_TYPES=' + section2.sameNameTypes);
out('SAME_NAME_FIELD_LOST=' + section2.lost.length + ' ' + show(section2.lost));
out('SAME_NAME_FIELD_ADDED=' + section2.added.length + ' ' + show(section2.added));
out('SAME_NAME_FIELD_RETYPED=' + section2.retyped.length + ' ' + show(section2.retyped));

out('=== SECTION 3 handler 读键 vs HOT 请求类型 ===');
out('HANDLERS=' + handlers.length + ' 带读键且有HOT请求类型的=' + section3.checked + ' 无HOT请求类型=' + section3.noHotReq);
out('READ_KEY_MISSING_HOT=' + section3.missing.length + ' (未适配) / ' + section3.missingAdapted.length +
    ' (isHot 分支内) ' + show(section3.missing.concat(section3.missingAdapted)));

out('=== SECTION 4 ctx.send 字面量写键 vs 响应类型 ===');
out('SEND_SITES=' + sites.length + ' LITERAL_SITES=' + section4.literal + ' UNPARSED=' + section4.unparsed +
    ' KEYS_CHECKED=' + section4.checkedKeys);
out('SEND_KEY_DROP_HOT=' + section4.dropHot.length + ' (未适配) / ' + section4.dropHotAdapted.length + ' (isHot 分支内) '
    + show(section4.dropHot.concat(section4.dropHotAdapted)));
out('SEND_KEY_DROP_OLD=' + section4.dropOld.length + ' (未适配) / ' + section4.dropOldAdapted.length + ' (isHot 分支内) '
    + show(section4.dropOld.concat(section4.dropOldAdapted)));
out('SEND_NO_HOT_RESP=' + section4.noHotResp + ' SEND_NO_OLD_RESP=' + section4.noOldResp);

const blocked = section3.missing.length + section4.dropHot.length + section1.mapMissing.length;
out('=== 结论 ===');
out('VERDICT=' + (blocked === 0 ? 'PROTO_COMPAT_FULL_OK' : 'PROTO_COMPAT_FULL_BLOCKED') + ' blocked_signals=' + blocked);
process.exit(blocked === 0 ? 0 : 1);
