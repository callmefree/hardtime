#!/usr/bin/env node
// tools/mp5/coverage-scan.mjs — s10：189 项验收的多人交互覆盖统计（纯静态扫描，不连服务器、不起服）。
//
// 用途：回答「189 项验收里，到底有多少项真的开了 2 条以上 WebSocket 并做跨连接断言」，
// 以及「哪些多人玩法（5 人同房 / 5 人公会 Boss / 玩家交易 / 邮件寄送 / 5 人竞技场）完全没覆盖」。
//
// 用法：node tools/mp5/coverage-scan.mjs
// 产物：/workspace/.tmp/b11a/mp5-s10/coverage.json + 控制台结论。
//
// 判定口径（三级，见 docs/STATUS.md 第 11A 批）：
//   multi   ：>=2 条真实 WS 连接（工厂函数调用点或顶层 new WebSocket）且 >=2 个不同账号登录，
//             且至少一条断言跨连接（引用第二个客户端的帧/变量，或含「收到/广播/扇出/旁观/双方/跨连接」等词）。
//   dualish ：只有 1 条登录连接，但断言了别的玩家/队伍/公会/房间状态（弱多人）。
//   single  ：纯单连接、纯单元（--unit）、纯离线/静态门禁。
// 说明：同一文件里的 --unit 分支（mock ctx / mk() 假连接）不参与判定；只按该验收项实际执行的
//      参数（--unit / SLOT_SYNC_E2E=0 等）取 e2e 分支，假连接没有 new WebSocket，天然不计入连接数。
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ACCEPTANCE = join(ROOT, 'tools/acceptance.sh');
const OUT_DIR = '/workspace/.tmp/b11a/mp5-s10';
const OUT_JSON = join(OUT_DIR, 'coverage.json');

// ---------- 1) 解析 acceptance.sh 的 run 条目 ----------
function splitTokens(s) {
  const out = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = null;
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (/\s/.test(c)) { if (cur) { out.push(cur); cur = ''; } continue; }
    cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

const SHELL_KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'do', 'done', 'fi', 'while', 'for', '!', '{', '}', 'timeout', 'xargs', 'exec', 'command', 'local', 'export', 'readonly', 'declare', 'set', 'trap', 'return', 'exit']);

// 去掉 env / 变量赋值 / shell 关键字前缀，返回 { toks, env }
function stripPrefix(toks) {
  const env = {};
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t === 'env' || t === 'time' || t === 'sudo' || t === 'exec' || t === 'command') { i += 1; continue; }
    if (t.startsWith('$')) { i += 1; continue; } // ${VAR:+K=V} 之类的前缀
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      const eq = t.indexOf('=');
      env[t.slice(0, eq)] = t.slice(eq + 1);
      i += 1;
      continue;
    }
    if (SHELL_KEYWORDS.has(t)) {
      if (t === 'timeout') { i += 2; continue; }
      i += 1;
      continue;
    }
    break;
  }
  return { toks: toks.slice(i), env };
}

// 解析一条命令 -> { kind, file, args, env } 或 null
function parseCommand(toks) {
  const { toks: t, env } = stripPrefix(toks);
  if (!t.length) return null;
  const kind = t[0];
  if (!['node', 'python3', 'python', 'bash', 'sh'].includes(kind)) return null;
  let file = null;
  const args = [];
  for (let i = 1; i < t.length; i += 1) {
    const x = t[i];
    if (file === null) {
      if (x === '-') return null; // node -e / 内联 heredoc，不是探针
      if (/\.(mjs|js|py|sh)$/.test(x) && !x.startsWith('-')) { file = x; continue; }
      if (x.startsWith('-') || x === '--input-type=module') continue;
      if (/^[A-Za-z0-9_./-]+$/.test(x) && !x.includes('=')) return null;
      continue;
    }
    if (['|', '>', '2>&1', '||', '&&', ';', '<'].includes(x) || x.startsWith('>') || x.startsWith('<')) break;
    args.push(x);
  }
  if (!file || file.includes('$')) return null;
  return { kind, file: file.replace(/^\.\//, ''), args, env };
}

function readAcceptance() {
  const lines = readFileSync(ACCEPTANCE, 'utf8').split('\n');
  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^run\s+(\S+)\s+(.*)$/.exec(lines[i]);
    if (!m) continue;
    entries.push({ name: m[1], cmd: m[2].trim(), line: i + 1 });
  }
  return entries;
}

// ---------- 2) 解析 shell runner 里真正跑的 node/python 探针 ----------
const shellCache = new Map();
function probesOfShell(rel, depth = 0) {
  if (shellCache.has(rel)) return shellCache.get(rel);
  const abs = join(ROOT, rel);
  if (!existsSync(abs) || depth > 3) { shellCache.set(rel, []); return []; }
  const raw = readFileSync(abs, 'utf8').split('\n');
  const logical = [];
  for (let i = 0; i < raw.length; i += 1) {
    let l = raw[i];
    while (/\\\s*$/.test(l) && i + 1 < raw.length) { l = l.replace(/\\\s*$/, ' ') + raw[i + 1]; i += 1; }
    logical.push({ no: i + 1, text: l });
  }
  const found = [];
  for (const { no, text } of logical) {
    const s = text.trim();
    if (!s || s.startsWith('#')) continue;
    for (const seg of s.split(/\s*(?:;|&&|\|\|)\s*/)) {
      const cmd = parseCommand(splitTokens(seg));
      if (!cmd) continue;
      if (cmd.kind === 'bash' || cmd.kind === 'sh') {
        if (existsSync(join(ROOT, cmd.file))) {
          for (const q of probesOfShell(cmd.file, depth + 1)) found.push({ ...q, via: rel });
        }
        continue;
      }
      if (cmd.file.startsWith('server/')) continue; // 起服本身不是探针
      if (/(^|\/)seed-[^/]*\.mjs$|official-replay-profile/.test(cmd.file)) { found.push({ ...cmd, line: no, via: rel, helper: true }); continue; }
      found.push({ ...cmd, line: no, via: rel });
    }
  }
  shellCache.set(rel, found);
  return found;
}

function resolveEntryProbes(entry) {
  const cmd = parseCommand(splitTokens(entry.cmd));
  if (!cmd) return [];
  if (cmd.kind === 'bash' || cmd.kind === 'sh') {
    return probesOfShell(cmd.file).filter((p) => !p.helper).map((p) => ({ ...p, entryArgs: cmd.args }));
  }
  return [{ ...cmd, line: entry.line }];
}

// ---------- 3) 探针源码分析 ----------
const ACC_RE = /^(test\d+|pm\d+test\d+|pm5t\d+|acc\d+)$/;

function isCodeLine(l) {
  return !/^\s*(\/\/|\*|\/\*)/.test(l);
}

function enclosingFactory(lines, wsLine, indentOf) {
  const myIndent = indentOf(lines[wsLine - 1]);
  if (myIndent === 0) return null;
  for (let i = wsLine - 2; i >= 0 && i > wsLine - 60; i -= 1) {
    const l = lines[i];
    if (!isCodeLine(l)) continue;
    const m = /^\s*(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/.exec(l)
      || /^\s*(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(?:function\s*)?\(/.exec(l);
    if (m && indentOf(l) < myIndent) return m[1];
  }
  return null;
}

function unitMode(args, env) {
  if (args.includes('--unit') || args.includes('--selftest')) return true;
  for (const k of Object.keys(env)) {
    if (/_E2E$/.test(k) && String(env[k]) === '0') return true;
  }
  return false;
}

function analyzeProbe(file, args, env) {
  const abs = join(ROOT, file);
  if (!existsSync(abs)) {
    return { file, exists: false, hasWs: false, conns: 0, accounts: [], cross: [], otherPlayer: [], unit: false };
  }
  const lines = readFileSync(abs, 'utf8').split('\n');
  const indentOf = (l) => (l.match(/^\s*/) || [''])[0].length;
  const unit = unitMode(args, env);

  const ws = [];
  lines.forEach((l, i) => { if (/new\s+WebSocket\s*\(/.test(l) && isCodeLine(l)) ws.push(i + 1); });

  const factories = new Set();
  const topLevelWs = [];
  for (const ln of ws) {
    const fac = enclosingFactory(lines, ln, indentOf);
    if (fac) factories.add(fac);
    else topLevelWs.push(ln);
  }
  const callSites = [];
  for (const f of factories) {
    const re = new RegExp('\\b' + f + '\\s*\\(', 'g');
    lines.forEach((l, i) => {
      if (!isCodeLine(l)) return;
      let n = (l.match(re) || []).length;
      if (n && new RegExp('function\\s+' + f + '\\b').test(l)) n -= 1;
      if (n > 0) callSites.push({ line: i + 1, n });
    });
  }
  const conns = topLevelWs.length + callSites.reduce((s, x) => s + x.n, 0);

  // 账号证据：login(x, 'testN') / accId:'testN' / ACC_X = 'testN' / client('testN', ...)
  const accLines = new Map();
  const addAcc = (acc, ln) => {
    if (!ACC_RE.test(acc)) return;
    if (!accLines.has(acc)) accLines.set(acc, []);
    accLines.get(acc).push(ln);
  };
  lines.forEach((l, i) => {
    if (!isCodeLine(l)) return;
    const ln = i + 1;
    for (const m of l.matchAll(/login\(\s*[^,]+,\s*'([^']+)'/g)) addAcc(m[1], ln);
    for (const m of l.matchAll(/accId:\s*'([^']+)'/g)) addAcc(m[1], ln);
    for (const m of l.matchAll(/\bACC_?\w*\s*=\s*(?:process\.env\.\w+\s*(?:\?\?|\|\|)\s*)?'([^']+)'/g)) addAcc(m[1], ln);
    for (const m of l.matchAll(/(?:client|conn|connect|newClient)\s*\([^)]*?'(test\d+|pm\d+test\d+)'/g)) addAcc(m[1], ln);
  });
  const accounts = [...accLines.keys()];

  // 客户端变量（工厂调用点左侧）
  const clientVars = new Set();
  for (const f of factories) {
    const re = new RegExp('(\\w+)\\s*=\\s*' + f + '\\s*\\(', 'g');
    lines.forEach((l) => { for (const m of l.matchAll(re)) clientVars.add(m[1]); });
  }

  // 主客户端 = 第一条 login 行上的变量；其余为第二客户端
  const loginLineNos = [];
  for (const arr of accLines.values()) for (const ln of arr) loginLineNos.push(ln);
  loginLineNos.sort((a, b) => a - b);
  let primary = null;
  if (loginLineNos.length) {
    const l = lines[loginLineNos[0] - 1];
    for (const v of clientVars) if (new RegExp('\\b' + v + '\\b').test(l)) { primary = v; break; }
  }
  const secondVars = [...clientVars].filter((v) => v !== primary);

  const CROSS_KW = /(收到|广播|扇出|旁观|双方|both|都收到|另一|对方|跨连接|不应|无帧|zero|静默|看到|被申请|申请人|不串档|独立)/;
  const STRONG_KW = /(收到|广播|扇出|旁观|双方|both|都收到|同场|同房|匹配|跨连接|看到|fanout|broadcast|join|sees|same room|co-op|互相)/i;
  const cross = [];
  const otherPlayer = [];
  const e2eStart = ws.length ? Math.min(...ws) - 5 : 0;
  lines.forEach((l, i) => {
    if (!isCodeLine(l)) return;
    if (i + 1 < e2eStart) return; // e2e 断言只看第一条真连接之后，避免把 --unit 分支的断言算进来
    if (!/(?:^|[^\w])(ck|ok|expect|assert)\s*\(/.test(l) && !/console\.log\(\s*'FAIL/.test(l)) return;
    if (/netError|ws connect error|connect error/.test(l)) return; // 连接失败守卫不是跨连接断言
    const ln = i + 1;
    const secondHit = secondVars.some((v) => new RegExp('\\b' + v + '\\b').test(l));
    const kw = CROSS_KW.test(l);
    const strong = STRONG_KW.test(l) || (secondHit && /(一致|相同|both|same|互相)/i.test(l));
    if (secondHit || kw) cross.push({ line: ln, second: secondHit, kw, strong, text: l.trim().slice(0, 150) });
    if (/(全队|双方|两队|\bteam\b|队友|队员|敌方|对手|对方|其他玩家|opponent|\bpeer\b|公会成员|房员|会长)/.test(l)) {
      otherPlayer.push({ line: ln, text: l.trim().slice(0, 150) });
    }
  });

  return {
    file, exists: true, unit, hasWs: ws.length > 0,
    wsLines: ws, topLevelWs, factories: [...factories], callSites, conns,
    accounts, accLines: Object.fromEntries(accLines), clientVars: [...clientVars],
    primary, secondVars, cross, otherPlayer,
  };
}

function classify(a, args, env) {
  if (!a.exists) return { tier: 'single', reason: '探针文件不存在/无法解析（按离线处理）' };
  if (a.unit) return { tier: 'single', reason: '--unit / *_E2E=0 离线分支（假连接不计）' };
  if (!a.hasWs) return { tier: 'single', reason: '无 WebSocket：离线源码/配置/取证断言' };
  if (a.conns >= 2 && a.accounts.length >= 2 && a.cross.length > 0) {
    const strong = a.cross.some((c) => c.strong);
    return { tier: 'multi', subtype: strong ? 'interaction' : 'isolation', reason: a.conns + ' 条连接 / ' + a.accounts.length + ' 个登录账号 / ' + a.cross.length + ' 条跨连接断言' };
  }
  if (a.conns <= 1 && a.otherPlayer.length > 0) {
    return { tier: 'dualish', reason: '1 条连接，但断言他人/队伍/房间状态（' + a.otherPlayer.length + ' 条）' };
  }
  if (a.conns >= 2 && a.accounts.length < 2) {
    return { tier: 'single', reason: a.conns + ' 条连接但仅 ' + a.accounts.length + ' 个登录账号（重连/顶号/未登录负向对照）' };
  }
  if (a.conns >= 2 && a.cross.length === 0) {
    return { tier: 'single', reason: a.conns + ' 条连接 / ' + a.accounts.length + ' 个账号，但无跨连接断言（各测各的）' };
  }
  return { tier: 'single', reason: '单连接单账号' };
}

// ---------- 4) 场景归类 ----------
const CATEGORY_RULES = [
  [/^(check-coverage|check-proto-compat|check-delivery|check-official|check-unresolved|check-modules-wiring|check-refactor-map|check-config|check-relay|.*-evidence|rd-)/, '离线门禁'],
  [/arena|pvp|battlefront|bfscene|combatlog/, '竞技场'],
  [/chat/, '聊天'],
  [/friend|player-menu/, '好友'],
  [/auction|mail|bank|recharge|gift2133|spring|wallet|donate/, '交易邮件拍卖'],
  [/guild/, '公会'],
  [/room/, '组队房间'],
  [/fuben|tuanben|tbc|copy-scene|scene-instance|mota|worldboss|coop-combat|coop-drop/, '副本'],
  [/login|hot-client|hot-table|kick36/, '登录可见'],
  [/persist|save|tuoguan|slot-sync/, '存档'],
];
function categoryOf(name, file) {
  const base = file.split('/').pop().replace(/\.(mjs|js|py|sh)$/, '');
  for (const [re, cat] of CATEGORY_RULES) if (re.test(base)) return cat;
  return '活动/其他';
}

// ---------- 5) 主流程 ----------
const entries = readAcceptance();
const rows = [];
for (const e of entries) {
  const probes = resolveEntryProbes(e);
  const analyzed = [];
  for (const p of probes) {
    const a = analyzeProbe(p.file, p.args || [], p.env || {});
    const c = classify(a, p.args || [], p.env || {});
    analyzed.push({ ...p, ...a, ...c, entryName: e.name });
  }
  let tier = 'single';
  let primaryProbe = analyzed[0] || null;
  if (!analyzed.length) {
    analyzed.push({ file: '', args: [], exists: false, unit: false, hasWs: false, conns: 0, accounts: [], accLines: {}, clientVars: [], wsLines: [], callSites: [], factories: [], secondVars: [], cross: [], otherPlayer: [], tier: 'single', reason: '无可解析 node/python 探针（纯 shell 夹具自检）' });
    primaryProbe = analyzed[0];
  }
  for (const a of analyzed) {
    if (a.tier === 'multi') { tier = 'multi'; primaryProbe = a; break; }
    if (a.tier === 'dualish' && tier !== 'multi') { tier = 'dualish'; primaryProbe = a; }
  }
  rows.push({
    name: e.name, line: e.line, cmd: e.cmd, tier,
    category: categoryOf(e.name, primaryProbe ? primaryProbe.file : ''),
    probes: analyzed,
  });
}

// 证据串
function evidenceOf(a) {
  const ev = [];
  if (!a.exists) return ['（文件缺失）'];
  if (a.unit) ev.push(a.file + ': --unit/离线分支');
  if (a.wsLines && a.wsLines.length) ev.push(a.file + ':' + a.wsLines.join(',') + ' new WebSocket');
  if (a.callSites && a.callSites.length) ev.push(a.file + ':' + a.callSites.map((x) => x.line).join(',') + ' 连接工厂调用（' + a.factories.join('/') + '）');
  if (a.accLines) {
    for (const acc of Object.keys(a.accLines)) ev.push(a.file + ':' + a.accLines[acc].join(',') + ' login ' + acc);
  }
  if (a.tier === 'dualish') {
    for (const c of (a.otherPlayer || []).slice(0, 2)) ev.push(a.file + ':' + c.line + ' ' + c.text);
  } else {
    const crossSorted = [...(a.cross || [])].sort((x, y) => Number(y.second) - Number(x.second) || Number(y.strong) - Number(x.strong) || x.line - y.line);
    for (const c of crossSorted.slice(0, 2)) ev.push(a.file + ':' + c.line + ' ' + c.text);
  }
  if (!ev.length) ev.push(a.file + ': 无 WebSocket / 无登录');
  return ev.map((s) => s.slice(0, 200));
}

const summary = {
  entries: rows.length,
  probeInstances: rows.reduce((s, r) => s + r.probes.length, 0),
  distinctProbeFiles: new Set(rows.flatMap((r) => r.probes.map((p) => p.file))).size,
  multi: rows.filter((r) => r.tier === 'multi').length,
  dualish: rows.filter((r) => r.tier === 'dualish').length,
  single: rows.filter((r) => r.tier === 'single').length,
  multiInteraction: rows.filter((r) => r.tier === 'multi' && r.probes.some((p) => p.subtype === 'interaction')).length,
  multiIsolation: rows.filter((r) => r.tier === 'multi' && r.probes.every((p) => p.subtype !== 'interaction')).length,
  sameAccountMultiConn: rows.filter((r) => r.probes.some((p) => p.hasWs && !p.unit && p.conns >= 2 && (p.accounts || []).length < 2)).map((r) => r.name),
};

const byCategory = {};
for (const r of rows) {
  if (!byCategory[r.category]) byCategory[r.category] = { total: 0, multi: 0, dualish: 0, single: 0 };
  byCategory[r.category].total += 1;
  byCategory[r.category][r.tier] += 1;
}

// 每个 multi 项的最大登录账号数
function maxPlayers(r) {
  let n = 0;
  for (const p of r.probes) n = Math.max(n, (p.accounts || []).length);
  return n;
}
const multiRows = rows.filter((r) => r.tier === 'multi').sort((a, b) => a.name.localeCompare(b.name));
const dualishRows = rows.filter((r) => r.tier === 'dualish').sort((a, b) => a.name.localeCompare(b.name));
const maxPlayersOverall = Math.max(0, ...multiRows.map(maxPlayers));

// ---------- 6) 覆盖缺口（用真实探针的账号数/行号做证据） ----------
function rowOf(name) { return rows.find((r) => r.name === name) || null; }
function probeOf(name) { const r = rowOf(name); return r ? r.probes.find((p) => p.hasWs) || r.probes[0] : null; }
function evLine(name, what) {
  const p = probeOf(name);
  if (!p) return name + '：无此验收项';
  const parts = [];
  if (p.callSites && p.callSites.length) parts.push(p.file + ':' + p.callSites.map((x) => x.line).join(',') + ' 建连');
  if (p.accLines) for (const acc of Object.keys(p.accLines)) parts.push(p.file + ':' + p.accLines[acc].join(',') + ' ' + acc);
  return name + '（' + what + '）：' + (parts.join('；') || p.file + ' 无登录连接');
}

const gaps = [
  {
    scene: '>=3 人同场/同房/同队（5 人玩法的基本盘）',
    covered: false,
    evidence: '189 项里登录账号数最大值 = ' + maxPlayersOverall + '（multi 项全部是 A/B 两号；第 3 条连接 C 若存在，一律「只连不登录」做负向对照）',
  },
  {
    scene: '5 人同房 / 房间满员 / 第 3 人加入与踢人',
    covered: false,
    evidence: evLine('fuben_room', '2 号') + '；' + evLine('coop_room', '2 号') + '；5 人容量只在离线单测里断言（check-copy-scene.mjs:63「一车最多 5 人」是 teamFubenBody 纯函数）',
  },
  {
    scene: '5 人组队副本 / 大秘境共斗（全员独立结算）',
    covered: false,
    evidence: evLine('coop_fuben', '2 号') + '；' + evLine('team_fuben', '2 号'),
  },
  {
    scene: '5 人公会 Boss 共斗（多成员伤害分摊/共享血量）',
    covered: false,
    evidence: evLine('guild_boss', '单号') + '；公会 Boss 的多人伤害只由单连接自测（271/274 的 sumDamage 只统计自己）',
  },
  {
    scene: '玩家间直接交易（C2S 交易协议）',
    covered: false,
    evidence: '189 项里无 trade/交易 探针：仅 check-auction-sync.mjs 覆盖拍卖行（164/161/162/163），不是玩家对玩家直接交易',
  },
  {
    scene: '邮件寄送/收取（玩家 -> 玩家）',
    covered: false,
    evidence: 'tools/probe-mail.mjs 存在但未注册进 acceptance.sh（189 条 run 里 0 条 mail）；系统邮件领取有覆盖（s3_items_e2e 的 151/152 用夹具邮件），玩家 -> 玩家的寄送/收件人断言为 0',
  },
  {
    scene: '5 人竞技场互打 / 3v3 真实多连接',
    covered: false,
    evidence: evLine('arena_pvp', '1v1，2 号') + '；check-combatlog.mjs 的 3v3 只有 1 条登录连接（对手是服务端模拟阵容，967 时间线 6 人里 5 人无真实连接）',
  },
  {
    scene: '公会多人同时在线广播（>=3 名成员）',
    covered: false,
    evidence: evLine('guild_war', '2 号') + '；' + evLine('guild_long', '2 号'),
  },
  {
    scene: '拍卖行多买家竞价 / 世界 Boss 多人分摊',
    covered: false,
    evidence: evLine('auction_sync', '2 号') + '；' + evLine('worldboss', '2 号'),
  },
  {
    scene: '多人断线重连（第 3 人视角/房主切换）',
    covered: false,
    evidence: evLine('coop_room', '2 号，重连用 B 自己重连') + '；无第 3 个观察者连接',
  },
];

// ---------- 7) 输出 ----------
const result = {
  scenario: 's10',
  title: '189 项验收的多人交互覆盖统计（纯静态扫描）',
  generatedAt: new Date().toISOString(),
  source: { acceptance: 'tools/acceptance.sh', entries: rows.length },
  method: {
    multi: '>=2 条真实 WebSocket 连接（顶层 new WebSocket 或连接工厂调用点）且 >=2 个不同账号登录，且 >=1 条断言跨连接（引用第二客户端变量或含 收到/广播/扇出/旁观/双方/跨连接 等词）',
    dualish: '仅 1 条登录连接，但断言了别的玩家/队伍/公会/房间状态',
    single: '纯单连接 / 纯单元（--unit / *_E2E=0）/ 纯离线静态',
    exclusions: '同文件 --unit 分支的 mock ctx（mk() 假连接）不计；重连/顶号（同账号多连接）不计为多人；只连不登录的 C 连接不算玩家',
  },
  summary,
  byCategory,
  multi: multiRows.map((r) => ({
    entry: r.name, category: r.category, players: maxPlayers(r), line: r.line,
    subtype: r.probes.some((p) => p.subtype === 'interaction') ? 'interaction' : 'isolation',
    probes: r.probes.filter((p) => p.tier !== 'single' || p.hasWs).map((p) => ({ file: p.file, conns: p.conns, accounts: p.accounts, cross: p.cross.length })),
    evidence: evidenceOf(r.probes.find((p) => p.tier === 'multi') || r.probes[0]),
  })),
  dualish: dualishRows.map((r) => ({
    entry: r.name, category: r.category, line: r.line,
    probes: r.probes.map((p) => ({ file: p.file, conns: p.conns, accounts: p.accounts })),
    evidence: evidenceOf(r.probes.find((p) => p.tier === 'dualish') || r.probes[0]),
  })),
  single: rows.filter((r) => r.tier === 'single').map((r) => ({ entry: r.name, category: r.category, reason: (r.probes.find((p) => p.tier === 'single') || {}).reason || '' })),
  gaps,
  notes: [
    '189 项里登录账号数最大值 = 2：所有 multi 项都是 test1+test2 两号；第 3 条连接 C 若存在，一律「只连不登录」做负向对照（arena_pvp/fuben_room/team_fuben 等）。',
    'check-coop-drop.mjs 虽开 2 条 WS，但两条连接都用同一套 ACC=test1 / ROLE=pmwfpcy8646b（源码 23-24 行），是「同号并发」不是两个玩家，故记 single。',
    '17 项出现「>=2 条连接但只 1 个登录账号」：重连/顶号/同号并发/未登录对照（见 summary.sameAccountMultiConn），这些不是多人覆盖。',
    '5 人容量只在离线单测里断言（check-copy-scene.mjs:63「一车最多 5 人」是 teamFubenBody 纯函数），没有任何一项用 5 条真实连接跑过。',
    'combatlog_e2e 的 3v3 只有 1 条登录连接（对手为服务端模拟阵容），因此只算 dualish，不算 multi。',
  ],
  entries: rows.map((r) => ({
    entry: r.name, line: r.line, tier: r.tier, category: r.category,
    probes: r.probes.map((p) => ({ file: p.file, args: p.args, via: p.via || null, unit: p.unit, conns: p.conns, accounts: p.accounts, cross: p.cross.length, tier: p.tier, reason: p.reason })),
  })),
};

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_JSON, JSON.stringify(result, null, 2));

const pad = (s, n) => String(s).padEnd(n);
console.log('== s10 多人交互覆盖扫描 ==');
console.log('验收项 ' + summary.entries + ' / 探针实例 ' + summary.probeInstances + ' / 去重探针文件 ' + summary.distinctProbeFiles);
console.log('multi=' + summary.multi + '  dualish=' + summary.dualish + '  single=' + summary.single);
console.log('multi 细分：同场/同房/同队真交互 ' + summary.multiInteraction + '，仅跨号隔离断言 ' + summary.multiIsolation);
console.log('');
console.log('按场景（total / multi / dualish / single）：');
for (const cat of Object.keys(byCategory).sort((a, b) => byCategory[b].multi - byCategory[a].multi || a.localeCompare(b))) {
  const c = byCategory[cat];
  console.log('  ' + pad(cat, 14) + c.total + ' / ' + c.multi + ' / ' + c.dualish + ' / ' + c.single);
}
console.log('');
console.log('multi 名单（' + summary.multi + ' 项，按场景）：');
for (const r of multiRows) {
  console.log('  [' + r.category + '] ' + r.name + '  players=' + maxPlayers(r) + (r.probes.some((p) => p.subtype === 'isolation') && !r.probes.some((p) => p.subtype === 'interaction') ? '  (仅隔离断言)' : ''));
}
console.log('');
console.log('dualish 名单（' + summary.dualish + ' 项）：' + (dualishRows.map((r) => r.name).join(', ') || '无'));
console.log('');
console.log('完全没覆盖的多人场景：');
for (const g of gaps) console.log('  - ' + g.scene + ' :: ' + g.evidence.slice(0, 180));
console.log('');
console.log('COVERAGE_SCAN_DONE -> ' + OUT_JSON);
