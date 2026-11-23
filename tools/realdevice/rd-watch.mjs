#!/usr/bin/env node
// 真机试玩监控（仓库内正式版，替代早前的 ad-hoc /workspace/.tmp/play/monitor.mjs）。
//
// 三类输入：
//   1) 服务端日志（RD_LOG）——按「业务行 / 真错误」分类，DROP / TASK PROGRESS / [RES] 200 这类
//      正常流水绝不报错（早期版本把 `DROP Mb1003012 money=12` 当 reject，全是假红）；
//   2) 流量 JSONL（RD_TRAFFIC）——只信 JSON 里的 code 字段，hex 帧不参与错误判定（早期把 hex
//      里的子串当 reject）；code!=0 才算客户端收到了错误码；
//   3) adb logcat（RD_DEV）——只留 Cocos/JS 异常、CRASH/ANR/FATAL，其余丢弃。
//
// 同一类问题按「归一化指纹」在 RD_DEDUPE_MS（默认 60 秒）内只记一次并累计次数，避免刷屏。
//
// 用法：
//   node tools/realdevice/rd-watch.mjs                       # 全部默认路径
//   RD_LOG=/workspace/.tmp/rdserve/hot.log node tools/realdevice/rd-watch.mjs
//   RD_DEV=127.0.0.1:5555 RD_LOGCAT=0 node ...               # 只盯服务端，不起 logcat
// 输出：<RD_OUT>/monitor.log（全量）、<RD_OUT>/issues.jsonl（仅问题）、<RD_OUT>/heartbeat（心跳）
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ADB = process.env.RD_ADB ?? '/workspace/.tmp-adb/platform-tools/adb';
const DEV = process.env.RD_DEV ?? '';
const LOG = process.env.RD_LOG ?? '/workspace/.tmp/rdserve/hot.log';
const TRAFFIC = process.env.RD_TRAFFIC ?? '/workspace/.tmp/rdserve/hot-traffic.jsonl';
const OUT = process.env.RD_OUT ?? '/workspace/.tmp/play';
const LOGCAT_ON = process.env.RD_LOGCAT !== '0';
const DEDUPE_MS = Number(process.env.RD_DEDUPE_MS ?? 60000);
const MAX_BYTES = Number(process.env.RD_MAX_BYTES ?? 40 * 1024 * 1024);

fs.mkdirSync(OUT, { recursive: true });
const MAIN = path.join(OUT, 'monitor.log');
const ISSUES = path.join(OUT, 'issues.jsonl');
const HB = path.join(OUT, 'heartbeat');

// 服务端日志里属于「正常流水」的行：命中即 INFO，绝不升级为问题
const BENIGN = [
  /\] <- C2S_\d+ /,                      // 请求流水
  /\] -> S2C_\d+ /,
  /\bdrop\b.*\bmoney=/i,                // 掉落
  /\bDROP\b/,                            // 掉落（大写）
  /\bTASK (PROGRESS|STATE|ACCEPT|SUBMIT|READY)\b/,
  /\[RES\] (200|304) /,                  // 资源代理命中
  /\[RES\] 404 upstream/,                // 代理回源 404 是上游缺文件，单独计数不缺错误
  /\bAOI (SPAWN|QUEST POOL|KEEP)\b/,
  /\bOFFICIAL POINTS\b/,                 // 第 272 轮：官方点位库铺点
  /\bOFFICIAL_RESPAWN\b/,
  /\bSPAWN \S+ \d+ monsters/,
  /\bGIFT|ZQ|KR|GB|DMJ\b/,
];
// 真正的错误信号（客户端/服务端都可能出现）
const ERROR_PATTERNS = [
  [/Cannot read propert/i, 'js-typeerror'],
  [/\bTypeError\b/, 'js-typeerror'],
  [/\bReferenceError\b/, 'js-reference'],
  [/\bRangeError\b/, 'js-range'],
  [/Exception|FATAL EXCEPTION|ANR in /, 'exception'],
  [/\bdecode: index out of range|decode-fail|invalid wire type/, 'proto-decode'],
  [/Unhandled|unhandledRejection|uncaughtException/, 'unhandled'],
  [/\[PAT\]dispatch \d+ code [1-9]/, 'proto-code'],
  [/\bsend\(\d+\) unhandled|no handler for C2S/, 'server-no-handler'],
];

const counts = Object.create(null);
const dedupe = new Map();
let seq = 0;

function fingerprint(kind, line) {
  return kind + '|' + line
    .replace(/^\d{4}-\d\d-\d\d[ T][\d:.]+/, '')
    .replace(/\[[^\]]*\]/g, '[]')
    .replace(/\b[0-9a-f]{6,}\b/gi, '#')
    .replace(/\d+/g, 'N')
    .slice(0, 160);
}

function emit(level, kind, src, line) {
  const ts = new Date().toISOString();
  counts[kind] = (counts[kind] ?? 0) + 1;
  const fp = fingerprint(kind, line);
  const prev = dedupe.get(fp);
  if (level === 'ERROR' && prev && Date.now() - prev.at < DEDUPE_MS) {
    prev.n += 1;
    prev.last = line;
    return;
  }
  if (level === 'ERROR') dedupe.set(fp, { at: Date.now(), n: 1, last: line });
  const rec = { ts, level, kind, src, seq: seq++, line: line.slice(0, 1000) };
  fs.appendFileSync(MAIN, `${ts} [${level}][${kind}][${src}] ${rec.line}\n`);
  if (level !== 'INFO' && level !== 'DEBUG') fs.appendFileSync(ISSUES, JSON.stringify(rec) + '\n');
  if (level === 'ERROR') console.log(`ERR ${kind} ${rec.line.slice(0, 180)}`);
}

function classifyServer(line) {
  if (BENIGN.some((re) => re.test(line))) return ['INFO', 'flow'];
  for (const [re, kind] of ERROR_PATTERNS) if (re.test(line)) return ['ERROR', kind];
  if (/\bcode=([1-9]\d*)\b/.test(line) && !/S2C_\d+ .* code=0/.test(line)) return ['ERROR', 'proto-code'];
  return ['DEBUG', 'trace'];
}

/** 流量行：只解析 JSON 的 msgId/code/len，hex 帧不参与判定。 */
function classifyTraffic(line) {
  let obj;
  try { obj = JSON.parse(line); } catch { return ['DEBUG', 'trace']; }
  const code = Number(obj?.code ?? 0);
  const msgId = Number(obj?.msgId ?? 0);
  const name = obj?.name ?? '';
  const dir = obj?.dir ?? '';
  if (code !== 0) return ['ERROR', `traffic-code-${code}`];
  if (dir === 'S2C' && name && /Fail|Error|Reject/.test(name)) return ['WARN', 'traffic-suspect'];
  return ['INFO', 'traffic'];
}

function classifyLogcat(line) {
  if (!/yxmxt|hardtime|Cocos|CRASH|FATAL|ANR|LuaException/.test(line)) return null;
  for (const [re, kind] of ERROR_PATTERNS) if (re.test(line)) return ['ERROR', kind];
  if (/\bE (Cocos|AndroidRuntime|DEBUG)\b/.test(line)) return ['WARN', 'logcat-error'];
  return null;
}

function tail(file, src, classify) {
  let pos = 0;
  let partial = '';
  try { pos = fs.statSync(file).size; } catch { pos = 0; }
  setInterval(() => {
    let st;
    try { st = fs.statSync(file); } catch { return; }
    if (st.size < pos) { pos = 0; partial = ''; }
    if (st.size === pos) return;
    const fd = fs.openSync(file, 'r');
    const len = Math.min(st.size - pos, 2 * 1024 * 1024);
    const b = Buffer.alloc(len);
    fs.readSync(fd, b, 0, len, pos);
    fs.closeSync(fd);
    pos += len;
    const text = partial + b.toString('utf8');
    const rows = text.split('\n');
    partial = rows.pop() ?? '';
    for (const raw of rows) {
      const line = raw.trimEnd();
      if (!line) continue;
      const v = classify(line);
      if (v) emit(v[0], v[1], src, line);
    }
  }, 1000);
}

tail(LOG, 'server', classifyServer);
tail(TRAFFIC, 'traffic', classifyTraffic);

let logcat = null;
let logcatAt = 0;
function startLogcat() {
  if (!LOGCAT_ON) return;
  try { logcat?.kill('SIGKILL'); } catch { /* 已退出 */ }
  const argv = ['logcat', '-v', 'time', '-T', '1'];
  logcat = spawn(ADB, DEV ? ['-s', DEV, ...argv] : argv, { stdio: ['ignore', 'pipe', 'pipe'] });
  logcatAt = Date.now();
  const onData = (d) => {
    for (const raw of d.toString('utf8').split('\n')) {
      const line = raw.trimEnd();
      if (!line) continue;
      const v = classifyLogcat(line);
      if (v) emit(v[0], v[1], 'logcat', line);
    }
  };
  logcat.stdout?.on('data', onData);
  logcat.stderr?.on('data', onData);
  logcat.on('exit', () => { logcat = null; });
}

startLogcat();
setInterval(() => {
  const summary = Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ');
  fs.writeFileSync(HB, `${new Date().toISOString()} pid=${process.pid} ${summary}\n`);
  try { if (fs.statSync(MAIN).size > MAX_BYTES) fs.renameSync(MAIN, MAIN + '.' + Date.now()); } catch { /* 文件还没建 */ }
  if (LOGCAT_ON && (!logcat || Date.now() - logcatAt > 300000)) {
    const probe = spawn(ADB, ['get-state'], { stdio: ['ignore', 'pipe', 'ignore'] });
    probe.on('exit', (c) => { if (c === 0) startLogcat(); });
  }
}, 15000);

console.log(`rd-watch: log=${LOG} traffic=${TRAFFIC} out=${OUT} logcat=${LOGCAT_ON ? DEV || '(default)' : 'off'}`);
