// tools/shadow-inspect.mjs —— S1 影子模式只读解析器（EXP-001，口径 v1）
// 纯只读：不启动服务、不连网络、不写仓库内文件；产出只进 --out （默认 /workspace/.tmp/shadow-inspect/<ts>/）。
// 依据：/workspace/.tmp/shadow1a/report.md §4.2 + §9（冲突以 §9 为准）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ORAL_V1 = 'v1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- 时间戳 ----------
// docker --timestamps 外层：2026-12-14T10:00:00.123456789Z <rest>
const RE_DOCKER_TS = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s+(.*)$/;
// ctx.log 行首：HH:MM:SS.mmm
const RE_CTX_TS = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?\s+/;

// ---------- 脱敏（§2 定死）----------
const RE_SECRET_NAME = /\b(ticket|pw|passwd|<MASKED_SECRET_001>|token|secret)\s*[:=]/i;
const RE_IP = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const RE_CONN = /\[#(\d+)\]/;
const RE_ROSTER = /registered=\d+\s*\[.*\]/;

function datePart(iso) { return iso ? iso.slice(0, 10) : null; }
function pats(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

// 解析一行 → {ts(ms|null), text, raw}。外层 docker 时间优先作日期源。
function parseLine(raw, fallbackDate) {
  let ts = null, text = raw;
  const m = raw.match(RE_DOCKER_TS);
  if (m) { ts = pats(m[1]); text = m[2]; }
  let ctxTs = null;
  const cm = text.match(RE_CTX_TS);
  if (cm) {
    ctxTs = { h: +cm[1], mi: +cm[2], s: +cm[3], ms: +(cm[4] ? cm[4].padEnd(3, '0') : 0) };
    text = text.slice(cm[0].length);
  }
  if (ts == null && ctxTs && fallbackDate) {
    const d = new Date(fallbackDate + 'T00:00:00.000Z');
    if (!Number.isNaN(d.getTime())) { d.setUTCHours(ctxTs.h, ctxTs.mi, ctxTs.s, ctxTs.ms); ts = d.getTime(); }
  }
  return { ts, text, raw, ctxTs };
}

// 剥 IP、花名册只留计数、收包 JSON payload 压成骨架、聊天文本占位、身份占位。
function scrub(text, showIdentity) {
  let t = text;
  // 收包行: <- C2S_<id> <name> uuid=.. bytes=.. <JSON...> → 只留号/名/uuid/bytes+字段名
  t = t.replace(/^(<-\s+C2S_\d+\s+\S+\s+uuid=\S+\s+bytes=\d+)\s+(\{.*)$/, (m, head, json) => {
    let fields = [];
    try { const o = JSON.parse(json); if (o && typeof o === 'object') fields = Object.keys(o); } catch { fields = ['<unparsed>']; }
    return head + ' fields=[' + fields.join(',') + ']';
  });
  // 聊天文本: CHAT ... <name>: <msg> → 占位（只留字数）
  t = t.replace(/\bCHAT\b(.*)$/, (m, rest) => {
    const mm = rest.match(/^([^:]*):(.*)$/);
    if (!mm) return 'CHAT <redacted>';
    return 'CHAT ' + mm[1].trim() + ': <chat len=' + [...mm[2]].length + '>';
  });
  // 花名册: registered=N [a,b,...] → 只留 N
  t = t.replace(/registered=(\d+)\s*\[[^\]]*\]/g, 'registered=$1 [<roster:redacted>]');
  t = t.replace(/legacy-unclaimed=(\d+)\s*\[[^\]]*\]/g, 'legacy-unclaimed=$1 [<roster:redacted>]');
  t = t.replace(/legacy-unclaimed=\[[^\]]*\]/g, 'legacy-unclaimed=[<roster:redacted>]');
  // IP 剥离
  t = t.replace(RE_IP, '<ip>');
  if (!showIdentity) {
    t = t.replace(/\bacc=[^\s\]]+/g, 'acc=<acc>');
    t = t.replace(/\baccId=[^\s\]]+/g, 'accId=<acc>');
    t = t.replace(/player=<role>/g, 'player=<role>');
    t = t.replace(/\buuid=[^\s\]]+/g, 'uuid=<uuid>');
    t = t.replace(/SYSOPEN DENY (C2S_\d+)\s+\S+/, 'SYSOPEN DENY $1 <role>');
  }
  return t;
}

// ---------- 行型识别（白名单，其余忽略）----------
function classify(text) {
  let m;
  if (/\bCONNECT\b/.test(text) && !/CLOSE/.test(text)) return { kind: 'connect', msgId: null };
  if (/\bCLOSE\b/.test(text)) return { kind: 'close', msgId: null };
  if ((m = text.match(/no handler for C2S_(\d+)/))) return { kind: 'no_handler', msgId: +m[1] };
  if ((m = text.match(/handler C2S_(\d+) threw/))) return { kind: 'handler_threw', msgId: +m[1] };
  if ((m = text.match(/!! encode[^\n]*?C2S_(\d+)/)) || (m = text.match(/encode failed[^\n]*?(\d+)/))) return { kind: 'encode_fail', msgId: +m[1] };
  if ((m = text.match(/bad frame/)) || (m = text.match(/decode failed/))) return { kind: 'decode_bad', msgId: null };
  if ((m = text.match(/SYSOPEN DENY C2S_(\d+)/))) return { kind: 'sysopen_deny', msgId: +m[1] };
  if ((m = text.match(/EMPTY0\s+S2C_(\d+)/))) return { kind: 'empty0', msgId: +m[1] };
  if ((m = text.match(/\[ACC\]\s+login\b.*->\s*(\S+)/))) return { kind: 'acc_login', msgId: null, detail: m[1] };
  if (/SAVEFIX\s+audit/.test(text)) return { kind: 'savefix_audit', msgId: null };
  if (/\[RES\]\s+404/.test(text)) return { kind: 'res_404', msgId: null, detail: resDir(text) };
  if (/\[RES\]\s+502/.test(text)) return { kind: 'res_5xx', msgId: null, detail: resDir(text) };
  if (/\[RES\]\s+retry/.test(text)) return { kind: 'res_retry', msgId: null, detail: resDir(text) };
  if ((m = text.match(/RELOGIN[^\n]*?\b(ok|rej\w*)\b/i))) return { kind: 'relogin', msgId: m[1].toLowerCase().startsWith('ok') ? 35 : 35, detail: m[1] };
  if ((m = text.match(/ENTER MAP\s+(\S+)\s+(.+?)\s+res=/)) || (m = text.match(/ENTER MAP\s+(\S+)\s+(\S+)/))) return { kind: 'enter_map', msgId: m[1], detail: m[2] };
  if ((m = text.match(/FUBEN CLEAR\s+(\S+)/))) return { kind: 'fuben_clear', msgId: m[1] };
  if ((m = text.match(/FUBEN SETTLE\s+(\d+)/))) return { kind: 'fuben_clear', msgId: m[1], detail: 'SETTLE' };
  if ((m = text.match(/TASK (ACCEPT|PROGRESS|SUBMIT|REJECT)\b/))) return { kind: 'task_' + m[1].toLowerCase(), msgId: null, detail: m[1] };
  if (/PLAYER DEAD/.test(text)) return { kind: 'player_dead', msgId: null };
  if (/PLAYER RELIVE/.test(text)) return { kind: 'player_relive', msgId: null };
  if (/\bERR\b/.test(text) || /kicked/.test(text)) return { kind: 'disconnect_err', msgId: null };
  if (/listening/.test(text) || /modules registered/.test(text)) return { kind: 'startup', msgId: null };
  if ((m = text.match(/\[ACC\] registered=(\d+)/))) return { kind: 'acc_startup', msgId: null, detail: 'registered=' + m[1] };
  return null;
}

function resDir(text) {
  const m = text.match(/(\/[^\s]*)/);
  if (!m) return '';
  const parts = m[1].split('/').filter(Boolean);
  return '/' + parts.slice(0, 2).join('/') + '/';
}

// 负码发包行: -> S2C_<id> code=<neg> ...  （ack 的 (empty) 不算）
const RE_NEG = /->\s*S2C_(\d+)\s+code=(-\d+)/;

// ---------- 会话容器 ----------
function newSession(src, file, lineNo) {
  return { src, file, startLine: lineNo, events: [], findings: new Map(), lines: 0, connSeen: null, connMismatch: false, pollutedFlag: false, identity: null, roleId: null, accId: null };
}

function relTs(sessStartTs, ts) {
  if (sessStartTs == null || ts == null) return '';
  const sec = Math.max(0, Math.floor((ts - sessStartTs) / 1000));
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');
  return 'T+' + mm + ':' + ss;
}

export function parseLogs(inputs, opts = {}) {
  const ver = opts.ver || 'unknown';
  const showIdentity = !!opts.showIdentity;
  const allow = opts.allowlist || { negCode: [], humanAccs: [] };
  const negAllow = new Set((allow.negCode || []).map((e) => String(e.msgId)));
  const humanAccs = new Set((allow.humanAccs || []).map(String));
  let droppedSecret = 0;
  let totalLines = 0;
  const sessions = [];

  function getSession(src, file) {
    let s = sessions.find((x) => x.src === src && x.file === file && !x.closed);
    if (!s) { s = newSession(src, file, 0); sessions.push(s); }
    return s;
  }

  function addFinding(sess, kind, msgId, sev, conf, ev, detail) {
    const sig = kind + ':' + (msgId != null ? msgId : (detail || ''));
    const ex = sess.findings.get(sig);
    const rec = { kind, msgId: msgId != null ? msgId : null, severity: sev, confidence: conf, signature: sig, firstSeen: ev.ts, lastSeen: ev.ts, count: 1, evidence: [{ file: ev.file, line: ev.lineNo, text: ev.text }], detail: detail || '' };
    if (ex) { ex.count += 1; ex.lastSeen = ev.ts; if (ex.evidence.length < 3) ex.evidence.push(rec.evidence[0]); }
    else sess.findings.set(sig, rec);
    return sess.findings.get(sig);
  }

  for (const inp of inputs) {
    const { src, file, content } = inp;
    const lines = String(content).split(/\r?\n/);
    // 日期源：首个带 docker 时间的行决定 fallback 日期
    let fallbackDate = null;
    for (const raw of lines) { const m = raw.match(RE_DOCKER_TS); if (m) { fallbackDate = datePart(m[1]); break; } }
    let cur = null;
    let prev = []; // 近邻行缓冲（neg_code ±2 行定性）
    let lastConn = null;
    let secretWarned = false;
    const ensure = () => {
      if (!cur) { cur = newSession(src, file, 1); sessions.push(cur); if (lines.length) cur.lines = 0; }
      return cur;
    };
    const pushPrev = (text) => { prev.push(text); if (prev.length > 5) prev.shift(); };
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const lineNo = i + 1;
      totalLines += 1;
      if (!raw.trim()) { pushPrev(raw); continue; }
      // 脱敏闸：字段名命中整行丢弃并计数（放在识别前）
      const cmPre = RE_CONN.exec(raw);
      if (RE_SECRET_NAME.test(raw) && !/redacted|<redacted>/.test(raw)) {
        droppedSecret += 1;
        if (!secretWarned) { secretWarned = true; }
        pushPrev(raw);
        continue;
      }
      const parsed = parseLine(raw, fallbackDate);
      const text = parsed.text;
      const connM = RE_CONN.exec(text);
      const conn = connM ? +connM[1] : null;
      const ev = { ts: parsed.ts, text: scrub(text, showIdentity), file, lineNo };
      const cl = classify(text);

      // 负码（发包行）与行型互斥优先级：负码行单独判定
      const negM = text.match(RE_NEG);

      // conn 串号检测：同一会话内 conn 跳变且无 CONNECT 关闭窗 → 标 mismatch
      if (conn != null && lastConn != null && conn !== lastConn && cur && !cur.connMismatch) {
        // 仅在还没 CLOSE 过且跨度异常时提示（简单规则：跳变即注明）
        cur.connMismatch = true;
      }
      if (conn != null) lastConn = conn;

      if (cl && cl.kind === 'connect') {
        cur = newSession(src, file, lineNo);
        sessions.push(cur);
        cur.lines += 1;
        cur.events.push({ ...ev, kind: 'connect' });
        // accId 提取（仅用于污染判定；卡面默认占位）
        const am = text.match(/\bacc=([^\s\]]+)/) || text.match(/accId=([^\s\]]+)/);
        if (am) { cur.accId = am[1]; if (/^test/i.test(am[1]) && !humanAccs.has(am[1])) cur.pollutedFlag = true; }
        const rm = text.match(/\bpm5t\d+/i);
        if (rm) { cur.roleId = rm[0]; cur.pollutedFlag = true; }
        pushPrev(text);
        continue;
      }
      if (cl && cl.kind === 'close') {
        const s = ensure();
        s.lines += 1; s.events.push({ ...ev, kind: 'close' }); s.closed = true;
        pushPrev(text);
        continue;
      }
      const sess = ensure();
      sess.lines += 1;
      // 污染子判定：行内出现 test 前缀 acc / pm5t 角色（仅 live 源计污染）
      if (src === 'live') {
        const am = text.match(/\bacc=(test[^\s\]]*)/) || text.match(/accId=(test[^\s\]]*)/);
        if (am && !humanAccs.has(am[1])) sess.pollutedFlag = true;
        if (/\bpm5t\d+/i.test(text)) sess.pollutedFlag = true;
      }
      if (!cl && !negM) { pushPrev(text); continue; }
      if (cl) {
        sess.events.push({ ...ev, kind: cl.kind, msgId: cl.msgId, detail: cl.detail || '' });
        applyFinding(sess, cl, ev, file, text, src);
      }
      if (negM) {
        const msgId = +negM[1];
        const ctxWindow = [...prev.slice(-2), text, ...[]].join(' ');
        const hasExplain = /REJECT|empty|DENY|空历史|无历史|列表为空/i.test(ctxWindow);
        const allowed = negAllow.has(String(msgId));
        if (hasExplain || allowed) {
          addFinding(sess, 'neg_code', msgId, 'INFO', allowed ? 'HIGH' : 'MED', ev, allowed ? 'allowlist' : 'explain-nearby');
        } else {
          addFinding(sess, 'neg_code', msgId, 'P1', 'MED', ev, 'bare');
        }
        sess.events.push({ ...ev, kind: 'neg_code', msgId });
      }
      pushPrev(text);
    }
    // 尾巴：未匹配 CONNECT 的文件型会话（acc/bot）已由 ensure 建好
  }
  return { sessions, droppedSecret, totalLines, ver };

  function applyFinding(sess, cl, ev, file, text, src) {
    const k = cl.kind;
    if (k === 'no_handler') addFinding(sess, k, cl.msgId, 'P1', 'HIGH', ev, '');
    else if (k === 'handler_threw') addFinding(sess, k, cl.msgId, 'P0', 'HIGH', ev, '');
    else if (k === 'encode_fail' || k === 'decode_bad') addFinding(sess, k, cl.msgId, 'P0', 'HIGH', ev, '');
    else if (k === 'sysopen_deny') addFinding(sess, k, cl.msgId, 'INFO', 'HIGH', ev, '');
    else if (k === 'empty0') addFinding(sess, k, cl.msgId, 'INFO', 'HIGH', ev, '');
    else if (k === 'res_404') addFinding(sess, k, cl.msgId, 'P1', 'HIGH', ev, cl.detail || '');
    else if (k === 'res_5xx') addFinding(sess, k, cl.msgId, 'P1', 'HIGH', ev, cl.detail || '');
    else if (k === 'res_retry') { /* retry 只记时间线不单独成发现（§4.1 detail） */ }
    else if (k === 'acc_login') {
      const fail = cl.detail && !/^(OK|SUCCESS)$/i.test(cl.detail);
      if (fail) addFinding(sess, k, cl.msgId, 'P1', 'HIGH', ev, cl.detail);
    }
    else if (k === 'disconnect_err') addFinding(sess, k, cl.msgId, 'P1', 'MED', ev, '');
    else if (k === 'player_dead') addFinding(sess, k, cl.msgId, 'INFO', 'HIGH', ev, '');
    else if (k === 'task_reject') addFinding(sess, k, cl.msgId, 'INFO', 'HIGH', ev, cl.detail || '');
    // savefix_audit / relogin_ok / enter_map / fuben_clear / task_* / player_relive / startup：仅时间线/启动小节，不计异常
  }
}

// ---------- 卡面渲染 ----------
function lvlRank(s) { return s === 'P0' ? 0 : s === 'P1' ? 1 : s === 'P2' ? 2 : 3; }
function tsStr(ms) { return ms == null ? '?' : new Date(ms).toISOString(); }

function renderCard(sess, opts) {
  const { ver, biodegradable } = opts;
  const findings = [...sess.findings.values()].sort((a, b) => lvlRank(a.severity) - lvlRank(b.severity));
  const hasP = findings.some((f) => f.severity === 'P0' || f.severity === 'P1');
  const startTs = sess.events.length ? sess.events[0].ts : null;
  const cardId = sess.id;
  const lines = [];
  lines.push('# Shadow Card ' + cardId);
  lines.push('');
  lines.push('- version: ' + ver + (ver === 'unknown' ? '（版本未对齐，整卡置信降级）' : ''));
  lines.push('- src: ' + sess.src);
  lines.push('- view: ' + (sess.pollutedFlag && sess.src === 'live' ? '全（疑似探针回连污染）' : (sess.src === 'live' ? '实测' : '全')));
  lines.push('- 口径: v1');
  lines.push('- window: ' + tsStr(startTs) + ' ~ ' + tsStr(sess.events.length ? sess.events[sess.events.length - 1].ts : null));
  if (sess.connMismatch) lines.push('- note: conn 标号疑似串号（[#n] 跳变），会话切分以 CONNECT/CLOSE 配对为准');
  lines.push('');
  lines.push('## 时间线');
  lines.push('');
  lines.push('| T+ | kind | msgId | detail |');
  lines.push('|---|---|---|---|');
  for (const e of sess.events) {
    lines.push('| ' + relTs(startTs, e.ts) + ' | ' + e.kind + ' | ' + (e.msgId != null ? e.msgId : '') + ' | ' + String(e.detail || '').slice(0, 60) + ' |');
  }
  const startupEvs = sess.events.filter((e) => e.kind === 'startup' || e.kind === 'savefix_audit' || e.kind === 'acc_login' || e.kind === 'acc_startup');
  if (startupEvs.length) {
    lines.push('');
    lines.push('## 启动快照（SAVEFIX/[ACC]/startup，仅计数不进异常统计）');
    lines.push('');
    for (const e of startupEvs) lines.push('- ' + relTs(startTs, e.ts) + ' ' + e.kind + ' ' + (e.detail || ''));
  }
  lines.push('');
  lines.push('## 发现');
  lines.push('');
  lines.push('| 签名 | 等级 | 首现(T+) | 次数(分子/分母·口径) | 证据 | 置信度 |');
  lines.push('|---|---|---|---|---|---|');
  for (const f of findings) {
    const ev0 = f.evidence[0];
    lines.push('| ' + f.signature + ' | ' + f.severity + ' | ' + relTs(startTs, f.firstSeen) + ' | ' + f.count + '/' + sess.lines + '（口径=v1,本会话行数） | ' + (ev0 ? ev0.file + ':' + ev0.line : '') + ' | ' + f.confidence + ' |');
  }
  if (!findings.length) lines.push('| none | INFO | - | 0/' + sess.lines + ' | - | - |');
  lines.push('');
  for (const f of findings) {
    lines.push('### ' + f.signature + ' [' + f.severity + ']');
    lines.push('- hypothesis: none — 本卡仅登记');
    lines.push('- verify: 等下一次实测或 bot/acceptance 跑测观察窗，该签名分子归零即达成（观测窗未满前状态 verifying）');
    lines.push('- detail: ' + (f.detail || ''));
    lines.push('- evidence:');
    for (const ev of f.evidence) lines.push('  - ' + ev.file + ':' + ev.line + ' ' + ev.text.slice(0, 200));
    lines.push('');
  }
  lines.push('## 覆盖声明');
  lines.push('');
  lines.push('输入窗见上 window；会话完整性=' + (sess.events.some((e) => e.kind === 'connect') && sess.events.some((e) => e.kind === 'close') ? '完整(CONNECT+CLOSE)' : '部分(无完整配对)或文件型会话') + '；服务端看不见客户端卡死——本卡只呈现服务端时间线，卡死定性须用户陈述+真机抓包。');
  if (sess.pollutedFlag && sess.src === 'live') lines.push('污染标记：本会话含 test/pm5t 块，疑似探针回连污染，不进实测视图。');
  lines.push('');
  return { md: lines.join('\n') + '\n', hasP, findings };
}

// ---------- state 去重 ----------
function loadState(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return {}; }
}

export function runInspect(inputs, opts) {
  const t0 = Date.now();
  const parsed = parseLogs(inputs, opts);
  const outDir = opts.outDir;
  const statePath = opts.statePath || path.join(outDir, 'state-v1.json');
  const state = loadState(statePath);
  const sessList = parsed.sessions.filter((s) => s.events.length || s.findings.size);
  // ID 分配：src-日期-序号（无日期用 unknown）
  const counters = {};
  for (const s of sessList) {
    const d = s.events.length && s.events[0].ts ? new Date(s.events[0].ts).toISOString().slice(0, 10) : 'unknown';
    counters[s.src] = (counters[s.src] || 0) + 1;
    s.id = s.src + '-' + d + '-' + String(counters[s.src]).padStart(2, '0');
  }
  const ver = opts.ver || 'unknown';
  let wrote = 0;
  const nowIso = new Date().toISOString();
  for (const s of sessList) {
    const findings = [...s.findings.values()];
    // state 标记：同 signature+version+口径 已见则标注（不新开卡的语义=卡仍渲染但 state 不覆盖 firstSeen）
    for (const f of findings) {
      const key = f.signature + '@' + ver + '@v1';
      const prev = state[key];
      f.seenBefore = !!prev;
      f.prevCardId = prev ? prev.cardId : null;
      if (!prev) state[key] = { firstSeen: tsStr(f.firstSeen), lastSeen: tsStr(f.lastSeen), cardId: s.id };
      else prev.lastSeen = tsStr(f.lastSeen);
    }
    s.findingsArr = findings;
  }
  // 是否铺卡：仅当存在 P0/P1（且非纯 startup 噪音）
  const anyP = sessList.some((s) => [...s.findings.values()].some((f) => f.severity === 'P0' || f.severity === 'P1'));
  const realViews = sessList.filter((s) => !(s.src === 'live' && s.pollutedFlag));
  const anyPReal = realViews.some((s) => [...s.findings.values()].some((f) => f.severity === 'P0' || f.severity === 'P1'));
  // 写盘：有 P0/P1 铺卡；无 P0/P1 只写一行心跳 index（§4.2 无事静默）
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
  const heartbeat = 'shadow-inspect: no anomalies (sessions=' + sessList.length + ', lines=' + parsed.totalLines + ', 口径=v1)';
  if (!anyP) {
    fs.writeFileSync(path.join(outDir, 'index.md'), heartbeat + '\n');
    return { noAnomalies: true, sessions: sessList.length, lines: parsed.totalLines, droppedSecret: parsed.droppedSecret, outDir, statePath, cardIds: [] };
  }
  const indexLines = ['# shadow-inspect index', '', '- version: ' + ver, '- 口径: v1', '- sessions: ' + sessList.length + ', lines: ' + parsed.totalLines, '- droppedSecretLines: ' + parsed.droppedSecret, ''];
  for (const s of sessList) {
    const r = renderCard(s, { ver });
    const cardDir = path.join(outDir, s.id);
    fs.mkdirSync(cardDir, { recursive: true });
    fs.writeFileSync(path.join(cardDir, 'card.md'), r.md);
    const js = {
      sessionId: s.id, version: ver, oral: 'v1', src: s.src,
      view: s.pollutedFlag && s.src === 'live' ? 'all' : (s.src === 'live' ? 'measured' : 'all'),
      polluted: !!(s.pollutedFlag && s.src === 'live'),
      window: { start: s.events.length ? tsStr(s.events[0].ts) : null, end: s.events.length ? tsStr(s.events[s.events.length - 1].ts) : null },
      lines: s.lines,
      events: s.events.map((e) => ({ t: e.ts == null ? null : new Date(e.ts).toISOString(), kind: e.kind, msgId: e.msgId != null ? e.msgId : null, detail: e.detail || '' })),
      findings: [...s.findings.values()].map((f) => ({ signature: f.signature, kind: f.kind, msgId: f.msgId, severity: f.severity, confidence: f.confidence, count: f.count, firstSeen: tsStr(f.firstSeen), lastSeen: tsStr(f.lastSeen), seenBefore: !!f.seenBefore, prevCardId: f.prevCardId || null, hypothesis: 'none — 本卡仅登记', verify: '等下一次实测或 bot/acceptance 跑测观察窗，该签名分子归零即达成（观测窗未满前状态 verifying）', evidence: f.evidence })),
    };
    fs.writeFileSync(path.join(cardDir, 'card.json'), JSON.stringify(js, null, 2) + '\n');
    wrote += 1;
    indexLines.push('- [' + s.id + '](' + s.id + '/card.md) src=' + s.src + ' P0/P1=' + [...s.findings.values()].filter((f) => f.severity === 'P0' || f.severity === 'P1').length + ' polluted=' + !!(s.pollutedFlag && s.src === 'live'));
  }
  fs.writeFileSync(path.join(outDir, 'index.md'), indexLines.join('\n') + '\n');
  return { noAnomalies: false, sessions: sessList.length, lines: parsed.totalLines, droppedSecret: parsed.droppedSecret, outDir, statePath, cardIds: sessList.map((s) => s.id), anyPReal };
}

// ---------- 输入装载 ----------
function readDirFiles(dir, src, inputs) {
  if (!fs.existsSync(dir)) return;
  const st = fs.statSync(dir);
  const pushFile = (f, s) => { try { inputs.push({ src: s, file: f, content: fs.readFileSync(f, 'utf8') }); } catch { /* ignore */ } };
  if (st.isFile()) { pushFile(dir, src); return; }
  // 目录：子目录（Lx）或探针文件
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const subdirs = entries.filter((e) => e.isDirectory());
  if (subdirs.length && src === 'loop') {
    for (const sd of subdirs) {
      const files = fs.readdirSync(path.join(dir, sd.name), { withFileTypes: true });
      for (const fe of files.filter((x) => x.isFile() && /\.(log|txt)$/i.test(x.name))) pushFile(path.join(dir, sd.name, fe.name), 'loop-' + sd.name.toLowerCase());
    }
    return;
  }
  for (const e of entries) {
    if (e.isFile() && /\.(log|txt)$/i.test(e.name)) pushFile(path.join(dir, e.name), src === 'acc' || src === 'accp' ? src + '-' + e.name.replace(/\.[^.]+$/, '') : src);
  }
}

function parseArgs(argv) {
  const o = { logs: [], accDir: null, botDir: null, ver: 'unknown', state: null, out: null, showIdentity: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nxt = () => argv[++i];
    if (a === '--logs') { while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o.logs.push(argv[++i]); }
    else if (a === '--acc-dir') o.accDir = nxt();
    else if (a === '--bot-dir') o.botDir = nxt();
    else if (a === '--ver') o.ver = nxt();
    else if (a === '--state') o.state = nxt();
    else if (a === '--out') o.out = nxt();
    else if (a === '--show-identity') o.showIdentity = true;
    else if (a === '--help' || a === '-h') o.help = true;
  }
  return o;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    process.stdout.write('shadow-inspect\n  --logs <f...> | --acc-dir <dir> | --bot-dir <dir> | --ver <sha> | --state <path> | --out <dir> | --show-identity\n');
    process.exit(0);
  }
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = o.out || ('/workspace/.tmp/shadow-inspect/' + ts);
  const inputs = [];
  for (const f of o.logs) { if (fs.existsSync(f)) inputs.push({ src: 'live', file: f, content: fs.readFileSync(f, 'utf8') }); }
  if (o.accDir) readDirFiles(o.accDir, 'acc', inputs);
  if (o.botDir) readDirFiles(o.botDir, 'loop', inputs);
  let allowlist = { negCode: [], humanAccs: [] };
  try { allowlist = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'shadow-allowlist.json'), 'utf8')); } catch { /* 空表 */ }
  const statePath = o.state || path.join(outDir, 'state-v1.json');
  const r = runInspect(inputs, { ver: o.ver, outDir, statePath, allowlist, showIdentity: o.showIdentity });
  if (r.noAnomalies) process.stdout.write(rHeartbeatLine(r) + '\n');
  else process.stdout.write('shadow-inspect: cards=' + r.cardIds.length + ' sessions=' + r.sessions + ' lines=' + r.lines + ' out=' + r.outDir + '\n');
}
function rHeartbeatLine(r) { return 'shadow-inspect: no anomalies (sessions=' + r.sessions + ', lines=' + r.lines + ', 口径=v1)'; }
