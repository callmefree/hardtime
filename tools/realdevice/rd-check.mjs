#!/usr/bin/env node
// 真机验收自动判据（只读证据，不驱动设备）
// 证据来源三证合一：
//   1) 服务端帧日志 TRAFFIC_LOG（JSONL：t/kind/msgId/uuid/code/name/hex/data）
//   2) 服务端运行日志（含 C2S_x / CLOSE / C2S_321 / COPY MAP MONSTER 等文本行）
//   3) 设备 logcat（FATAL/ANR/JS Uncaught Exception）与截图（人工复核用）
// 用法：node tools/realdevice/rd-check.mjs --traffic X --serverlog Y --logcat Z [--cdn W --cdn-since N] [--json out]
//   RD_EXPECT_FUBEN=1 时 RD-0.0b 由 SKIP 升级为必过（副本 BOSS 视图必须打开）
import fs from 'node:fs';
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const trafficPath = arg('traffic', '');
const serverLogPath = arg('serverlog', '');
const logcatPath = arg('logcat', '');
const cdnPath = arg('cdn', '');
const cdnSince = Number(arg('cdn-since', '0')) || 0;
const jsonOut = arg('json', '');
const expectFuben = process.env.RD_EXPECT_FUBEN === '1';
const read = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const trafficText = read(trafficPath);
const rows = trafficText.trim() ? trafficText.trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
const serverLog = read(serverLogPath);
const logcat = read(logcatPath);
const cdnLines = cdnPath ? read(cdnPath).split('\n').slice(cdnSince) : [];
const items = [];
const add = (id, status, detail) => items.push({ id, status, detail });
const enters = ['enter game call back, load main ui', '[HexGameManager] : 地图加载实例完成!'];

// 会话切窗：锚定最后一次登录的连接标签 [#N]，窗口截止到该连接的 CLOSE 或下一次登录（先到者），
// 且只统计带该标签的行。裸 lastIndexOf('C2S_3 ') 不锚连接、不看会话边界，
// 当同一份日志里旧连接在登录之后仍在刷怪时会把旧会话事件算进本次 => 假 PASS。
// 也不能用 uuid 切窗：TRAFFIC_LOG 里 msgId=3 的 uuid 恒 0。
function sessionWindow(text) {
  const loginRe = /\[#(\d+)\] <- C2S_3 /g;
  let m; let tag = null; let at = -1;
  while ((m = loginRe.exec(text))) { tag = '#' + m[1]; at = loginRe.lastIndex; }
  if (at < 0) return { tag: null, win: '', endedBy: 'no-login' };
  const rest = text.slice(at);
  const stop = rest.search(new RegExp('\\[' + tag + '\\] CLOSE|\\[#\\d+\\] <- C2S_3 '));
  return { tag, win: stop >= 0 ? rest.slice(0, stop) : rest, endedBy: stop >= 0 ? 'closed-or-relogin' : 'eof' };
}
const win = sessionWindow(serverLog);
const inWin = (needle) => (win.win && win.tag ? win.win.split('\n').filter((l) => l.includes('[' + win.tag + ']') && l.includes(needle)).length : 0);

{
  // RD-0.0a 进图成功：logcat 标记二选一 + 服务端 COPY MAP MONSTER 增量（同一会话内）。
  // 不要求 C2S_321：该帧只由副本/世界 BOSS 视图发送，普通地图进图只有 3 + 刷怪。
  const markHits = enters.map((s) => logcat.split(s).length - 1);
  const copyMap = inWin('COPY MAP MONSTER');
  const ok = copyMap > 0 && markHits.some((n) => n > 0);
  add('RD-0.0a', ok ? 'PASS' : 'FAIL', 'logcat_markers=' + markHits.join(',') + ' copy_map_monster=' + copyMap + ' session=' + (win.tag || 'none') + '/' + win.endedBy);
}

{
  // RD-0.0b 副本 BOSS 视图（C2S_321）：该帧只来自 TeamMapFubenView.reqBossInfo /
  // FubenBossTreasureDlg / FubenManager 的副本分支，属独立业务路径，单列一项。
  const c321 = inWin('C2S_321 ');
  const status = c321 > 0 ? 'PASS' : (expectFuben ? 'FAIL' : 'SKIP');
  add('RD-0.0b', status, 'c2s321=' + c321 + (expectFuben ? ' expect=1' : ' expect=0-no-fuben-view'));
}

// RD-0.1 环境与登录：客户端真的连上并发完 1/3 两段登录
{
  const has1 = rows.some((r) => r.kind === 'c2s' && r.msgId === 1);
  const has3 = rows.some((r) => r.kind === 'c2s' && r.msgId === 3);
  const has4 = rows.some((r) => r.kind === 's2c' && r.msgId === 4 && r.code === 0);
  add('RD-0.1', has1 && has3 && has4 ? 'PASS' : 'FAIL', 'frames=' + rows.length + ' c2s1=' + has1 + ' c2s3=' + has3 + ' s2c4=' + has4);
}

// RD-0.2 稳定性：无 FATAL/ANR；JS 异常只允许已知无害的 LimitTimeGiftManager
{
  const fatal = /FATAL EXCEPTION|ANR in com\.yxmxt\.hardtime\.tt/.test(logcat);
  const excLines = logcat.split('\n');
  const bad = [];
  for (let i = 0; i < excLines.length; i++) {
    if (!/Uncaught Exception/.test(excLines[i])) continue;
    const ctx = excLines.slice(i, i + 6).join(' ');
    const loc = (ctx.match(/index\.js:(\d+):(\d+)/) || [])[1] || '?';
    const where = (ctx.match(/_virtual\/([A-Za-z0-9_]+)\.ts/) || [])[1] || 'unknown';
    if (where !== 'LimitTimeGiftManager') bad.push(where + '@' + loc);
  }
  add('RD-0.2', !fatal && bad.length === 0 ? 'PASS' : 'FAIL', 'fatal_or_anr=' + fatal + ' unexpected_js=' + (bad.length ? bad.join(',') : 'none'));
}

// RD-0.3 资源：本轮窗口内 CDN 无 404/MISS（美术资源全命中本地或回源成功）
if (cdnPath) {
  const bad = cdnLines.filter((l) => / 404|MISS/.test(l));
  add('RD-0.3', bad.length === 0 ? 'PASS' : 'FAIL', 'cdn_lines=' + cdnLines.length + ' bad=' + bad.length + (bad.length ? ' :: ' + bad[0].slice(0, 120) : ''));
} else add('RD-0.3', 'SKIP', '未提供 --cdn 日志');

// RD-3A.1 聊天历史不伪造（第 233 轮双向硬化）：
//   A 无真实世界频道广播时，356 必须 code=-1（不许编造欢迎语）——旧判据只有这一半，
//     当服务端已积累真实聊天时它会把「正确回真历史」判红（第 232 轮真机 rd-cycle c1 即此）。
//   B 有真实广播时，356 必须 code=0 且 pushMessage 非空（历史不能丢）。
//   C 回给客户端的每一行都必须能对上一条本进程真实广播过的 S2C_352（type=1，time/msg/senderId 三元组），
//     任何凭空生成的行（如历史版本里 senderId=sys 的「欢迎回来，世界频道已开启」）都会在 C 上暴露。
//   D 任何 code=0 帧都不能是 0 字节（F37：body=null 会让客户端 t.pushMessage 解引用崩）。
{
  const c356 = rows.findIndex((r) => r.kind === 'c2s' && r.msgId === 356);
  const s2c356 = rows.filter((r) => r.kind === 's2c' && r.msgId === 356);
  const first = s2c356[0];
  const emptyBody = s2c356.filter((r) => r.code === 0 && (!r.hex || r.hex.length === 0));
  const before = rows.slice(0, c356 < 0 ? rows.length : c356);
  const keyOf = (x) => String(x.time) + '|' + String(x.msg) + '|' + String(x.senderId);
  const realKeys = new Set();
  for (const r of before) {
    if (r.kind !== 's2c' || r.msgId !== 352 || r.code !== 0 || !r.data) continue;
    if (Number(r.data.type) !== 1) continue;
    realKeys.add(keyOf(r.data));
  }
  const hist = first && first.code === 0 && first.data && Array.isArray(first.data.pushMessage) ? first.data.pushMessage : [];
  const aOk = realKeys.size > 0 ? true : Boolean(first && first.code === -1);
  const bOk = realKeys.size === 0 ? true : Boolean(first && first.code === 0 && hist.length > 0);
  const cOk = hist.every((h) => h && realKeys.has(keyOf(h)));
  const ok = s2c356.length > 0 && emptyBody.length === 0 && aOk && bOk && cOk;
  const bad = hist.filter((h) => !h || !realKeys.has(keyOf(h))).map((h) => String(h && h.senderId) + ':' + String(h && h.msg)).slice(0, 3);
  add('RD-3A.1', ok ? 'PASS' : (s2c356.length ? 'FAIL' : 'SKIP'),
    's2c356=' + s2c356.length + ' code=' + (first ? first.code : 'none') + ' hist=' + hist.length +
    ' real_world_352=' + realKeys.size + ' code0_empty=' + emptyBody.length +
    ' no_fabricate=' + aOk + ' not_dropped=' + bOk + ' all_real=' + cOk + (bad.length ? ' bad=' + bad.join(',') : ''));
}

// RD-5.2 存活：心跳 C2S_5 持续；有 serverlog 时断言本会话进图后无 CLOSE（同一 sessionWindow）
{
  const beats = rows.filter((r) => r.kind === 'c2s' && r.msgId === 5).length;
  const closed = Boolean(serverLog) && win.endedBy === 'closed-or-relogin';
  add('RD-5.2', beats >= 10 && !closed ? 'PASS' : 'FAIL', 'c2s5=' + beats + ' close_after_login=' + closed + ' session=' + (win.tag || 'none'));
}

// RD-3A.10 钱包四键 HUD：只能靠截图肉眼/OCR 判定，自动判据留 SKIP 并记录原因
add('RD-3A.10', 'SKIP', 'HUD 数值需肉眼或 OCR 复核（截图由 rd-enter-game.sh 产出）');

const pass = items.filter((i) => i.status === 'PASS').length;
const fail = items.filter((i) => i.status === 'FAIL').length;
const skip = items.filter((i) => i.status === 'SKIP').length;
for (const i of items) console.log('RD_ITEM ' + i.id + ' ' + i.status + ' ' + i.detail);
console.log('RD_SUMMARY pass=' + pass + ' fail=' + fail + ' skip=' + skip);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ items, pass, fail, skip, traffic: trafficPath, serverlog: serverLogPath, logcat: logcatPath }, null, 2));
process.exit(fail === 0 ? 0 : 1);
