#!/usr/bin/env node
// 真机验收自动判据（只读证据，不驱动设备）
// 证据来源三证合一：
//   1) 服务端帧日志 TRAFFIC_LOG（JSONL：t/kind/msgId/uuid/code/name/hex/data）
//   2) 服务端运行日志（含 C2S_x / CLOSE / C2S_321 / COPY MAP MONSTER 等文本行）
//   3) 设备 logcat（FATAL/ANR/JS 崩溃）与截图（人工复核用）
// 用法：node tools/realdevice/rd-check.mjs --traffic X --serverlog Y --logcat Z
//   [--traffic-since N] [--cdn W --cdn-since N] [--max-age-ms 120000] [--expect-map MAP] [--json out]
//   RD_EXPECT_FUBEN=1 时 RD-0.0b 由 SKIP 升级为必过（副本 BOSS 视图必须打开）。
// 第 234 轮硬化（audit P0）：证据缺失=FAIL（不再静默 PASS）；traffic 按行号切本轮窗口；
//   JS 崩溃扫裸 TypeError/ReferenceError（不再只认 Uncaught Exception）；
//   CDN 只认带可判定结果的 LOCAL/PROXY 行；心跳验 s2c5 uuid 回显 + 时间戳新鲜度；
//   聊天历史行用全字段规范化哈希（不再只比三元组）。
import fs from 'node:fs';
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const numArg = (k, d) => { const n = Number(arg(k, String(d))); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d; };
const trafficPath = arg('traffic', '');
const serverLogPath = arg('serverlog', '');
const logcatPath = arg('logcat', '');
const cdnPath = arg('cdn', '');
const trafficSince = numArg('traffic-since', 0);
const cdnSince = numArg('cdn-since', 0);
const maxAgeMs = numArg('max-age-ms', 120000);
// 截图新鲜度（第236轮审计 P0-1 后半）：rd_shot 过去把 screencap 的 stderr 丢进 /dev/null，
// 失败时留下**上一轮**的旧图，而旧图恰好是 RENDERED ⇒ 世界层判据静默假绿。
// 现在按 mtime 判：既不能比本轮 logcat 旧太多，也不能整体过期。
const maxShotAgeMs = numArg('shot-max-age-ms', 900000);
// 非副本图（主城）没有 321 ⇒ 没有 COPY MAP MONSTER；此时由 RD_EXPECT_MAP 指定该图，
// 用登录后的 `SPAWN <mapId> N monsters` 作为等价的服务端世界初始化证据（见 rd-enter-game.sh）。
const expectMap = arg('expect-map', '');
const jsonOut = arg('json', '');
const expectFuben = process.env.RD_EXPECT_FUBEN === '1';

// read() 区分「路径缺失/不可读」与「文件存在但内容为空」：前者必须让相关判据 FAIL。
const read = (p) => {
  if (!p) return { ok: false, missing: true, text: '' };
  try {
    const st = fs.statSync(p);
    if (!st.isFile()) return { ok: false, missing: true, text: '' };
    return { ok: true, missing: false, text: fs.readFileSync(p, 'utf8') };
  } catch { return { ok: false, missing: true, text: '' }; }
};
const T = read(trafficPath);
const S = read(serverLogPath);
const L = read(logcatPath);
// cdn 未指定 = 用户主动跳过该项（SKIP）；指定了却读不到 = FAIL。
const C = cdnPath ? read(cdnPath) : { ok: false, missing: false, text: '' };
const allRows = T.text.trim() ? T.text.trim().split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
const rows = allRows.slice(trafficSince);
const serverLog = S.text;
const logcat = L.text;
const cdnLines = C.text ? C.text.split('\n').slice(cdnSince).filter((l) => l.trim()) : [];
const items = [];
const add = (id, status, detail) => items.push({ id, status, detail });
const enters = ['enter game call back, load main ui', '[HexGameManager] : 地图加载实例完成!'];
const missTag = (o, name) => (!o.ok ? (o.missing ? name + '=missing' : name + '=unreadable') : '');

// 会话切窗：锚定最后一次登录的连接标签 [#N]，窗口截止到该连接的 CLOSE 或下一次登录。
// 注意：server/src/index.ts 的 ctx.log 用全局递增计数器，并发连接时标签可能串；
// 这是已知限制， judgment 不假装它能区分并发连接。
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
  // RD-0.0a 进图：logcat 标记二选一 + 本会话 COPY MAP MONSTER 增量。
  // 与 rd-enter-game.sh 的等待条件同源，单独跑 rd-check 时才提供独立信息；detail 明确写出。
  const markHits = enters.map((s) => logcat.split(s).length - 1);
  const copyMap = inWin('COPY MAP MONSTER');
  const spawn = expectMap ? inWin('SPAWN ' + expectMap + ' ') : 0;
  const ev = [missTag(L, 'logcat'), missTag(S, 'serverlog')].filter(Boolean).join(',');
  // 客户端标记必过；服务端侧证据二选一：副本图的 321 回帧，或 RD_EXPECT_MAP 图的刷怪行。
  const serverEv = copyMap > 0 || spawn > 0;
  const ok = L.ok && S.ok && serverEv && markHits.some((n) => n > 0);
  add('RD-0.0a', ok ? 'PASS' : 'FAIL',
    'logcat_markers=' + markHits.join(',') + ' copy_map_monster=' + copyMap +
    (expectMap ? ' spawn=' + expectMap + ':' + spawn : '') +
    ' session=' + (win.tag || 'none') + '/' + win.endedBy + (ev ? ' evidence=' + ev : ''));
}

{
  // RD-0.0b 副本 BOSS 视图（C2S_321）是独立业务路径，普通进图默认 SKIP。
  const c321 = inWin('C2S_321 ');
  const status = !S.ok ? 'FAIL' : (c321 > 0 ? 'PASS' : (expectFuben ? 'FAIL' : 'SKIP'));
  add('RD-0.0b', status, 'c2s321=' + c321 + (expectFuben ? ' expect=1' : ' expect=0-no-fuben-view') +
    (S.ok ? '' : ' evidence=' + missTag(S, 'serverlog')));
}

{
  // RD-0.1 登录：只在本轮 traffic 窗口（--traffic-since 之后）找 1/3/4 号帧。
  const has1 = rows.some((r) => r.kind === 'c2s' && r.msgId === 1);
  const has3 = rows.some((r) => r.kind === 'c2s' && r.msgId === 3);
  const has4 = rows.some((r) => r.kind === 's2c' && r.msgId === 4 && r.code === 0);
  const ok = T.ok && has1 && has3 && has4;
  add('RD-0.1', ok ? 'PASS' : 'FAIL', 'frames=' + rows.length + ' since=' + trafficSince +
    ' c2s1=' + has1 + ' c2s3=' + has3 + ' s2c4=' + has4 + (T.ok ? '' : ' evidence=' + missTag(T, 'traffic')));
}

{
  // RD-0.2 稳定性：FATAL/ANR 与所有 JS 运行时错误都算失败。
  // 实测 c1 有 3 条裸 [ERROR]: JS: TypeError（不带 Uncaught Exception），旧判据全漏。
  // 第 234 轮移除 LimitTimeGiftManager 白名单：那类异常正是世界层空白的根因，
  // 豁免它等于让本修复永久失明（真机绿会被白名单喂出来）。现在任何 JS 异常都要红。
  const lines = logcat.split('\n');
  const fatal = /FATAL EXCEPTION|ANR in com\.yxmxt\.hardtime\.tt/.test(logcat);
  const errStart = /\[ERROR\]: JS:|Uncaught Exception|\bTypeError:|\bReferenceError:|\bRangeError:/;
  const seen = new Set();
  const bad = [];
  for (let i = 0; i < lines.length; i++) {
    if (!errStart.test(lines[i])) continue;
    const ctx = lines.slice(i, Math.min(lines.length, i + 14)).join('\n');
    const ts = (lines[i].match(/^\d\d-\d\d \d\d:\d\d:\d\d\.\d\d\d/) || [])[0] || ('L' + i);
    // logcat 形如 `11-21 04:49:31 E/Cocos (38187): 04:49:31 [ERROR]: JS: TypeError: …`：先去掉 `): ` 前的前缀，
    // 再去掉 Cocos 自带时间、[ERROR]: JS: 标记，拿到真正的异常签名。
    const msg = lines[i].replace(/^.*?\)\s*:\s*/, '').replace(/^\d\d:\d\d:\d\d\s+/, '').replace(/^\[ERROR\]:\s*(JS:\s*)?/, '').slice(0, 120);
    const shown = msg;
    // 同一崩溃会打两行（[ERROR]: JS: TypeError… 与裸 TypeError…），用异常签名+首个业务栈帧去重。
    const sig = (msg.match(/\b(TypeError|ReferenceError|RangeError):[^\n]*/) || [msg])[0].slice(0, 100);
    const frame = (ctx.match(/at\s+([\w.$]+)\s+\(assets\/script\/index\.js/) || [])[1] || '';
    const key = ts + '|' + sig + '|' + frame;
    if (seen.has(key)) continue;
    seen.add(key);
    const where = (ctx.match(/_virtual\/([A-Za-z0-9_]+)\.ts/) || [])[1] || 'unknown';
    const loc = (ctx.match(/index\.js:(\d+):(\d+)/) || [])[1] || '?';
    const fn = (ctx.match(/at\s+([\w.$]+)\s+\(assets\/script\/index\.js/) || [])[1] || '';
    bad.push((where !== 'unknown' ? where + ':' : '') + (fn ? fn + '@' : '') + loc + ':' + shown.slice(0, 72));
  }
  const ok = L.ok && lines.length > 0 && !fatal && bad.length === 0;
  add('RD-0.2', ok ? 'PASS' : 'FAIL', 'fatal_or_anr=' + fatal + ' unexpected_js=' + (bad.length ? bad.join(' | ') : 'none') +
    (L.ok ? '' : ' evidence=' + missTag(L, 'logcat')));
}

{
  // RD-0.3 资源：CDN 代理日志只认带可判定结果的 LOCAL <size> / PROXY <status> 行。
  // 无状态码的 PROXY 行既不能判好也不能判坏（旧日志格式），记为「不可判定」。
  if (!cdnPath) { add('RD-0.3', 'SKIP', '未提供 --cdn 日志'); }
  else if (!C.ok) { add('RD-0.3', 'FAIL', 'evidence=' + missTag(C, 'cdn')); }
  else {
    const bad = [];
    let decidable = 0;
    let undecidable = 0;
    for (const l of cdnLines) {
      if (/MISS|upstream-error|UPSTREAM\s+[45]\d\d/.test(l)) { bad.push(l.slice(0, 120)); continue; }
      const local = l.match(/\sLOCAL\s+\S+\s+\S+\s+(\d+)\s*$/);
      if (local) { decidable++; continue; }
      const proxy = l.match(/\sPROXY\s+\S+\s+\S+\s+(\d{3})\s*$/);
      if (proxy) { decidable++; if (Number(proxy[1]) >= 400) bad.push(l.slice(0, 120)); continue; }
      undecidable++;
    }
    add('RD-0.3', bad.length ? 'FAIL' : (decidable ? 'PASS' : 'SKIP'),
      'cdn_lines=' + cdnLines.length + ' decidable=' + decidable + ' undecidable=' + undecidable +
      ' bad=' + bad.length + (bad.length ? ' :: ' + bad[0] : ''));
  }
}

{
  // RD-3A.1 聊天历史不伪造（双向 + 全字段）：
  //  A 无真实广播时 356 必须 code=-1；B 有广播时必须 code=0 且 pushMessage 非空；
  //  C 每一行都要与窗口内某条真实 S2C_352(type=1) 全字段相等（不只 time|msg|senderId）；
  //  D code=0 不能是 0 字节（F37）。窗口用 --traffic-since 切，跨轮取历史只在「服务端未重启」时允许。
  const c356 = rows.findIndex((r) => r.kind === 'c2s' && r.msgId === 356);
  const s2c356 = rows.filter((r) => r.kind === 's2c' && r.msgId === 356);
  const first = s2c356[0];
  const emptyBody = s2c356.filter((r) => r.code === 0 && (!r.hex || r.hex.length === 0));
  // 真实广播窗口的右端必须落在「356 回包」而不是「356 请求」：世界频道 352 可能恰好
  // 夹在请求与回包之间（服务端回包时它已在历史里），切在请求处会把合法行判成伪造。
  //
  // 左端要看服务端进程边界（D7）：server/src/chathist.ts 的历史是进程内 Map、不落盘、跨重启清空。
  //  - 未重启：上一轮真机会话产生的 352 仍在内存里，本轮 356 原样回放它是合法行为，必须认；
  //  - 已重启：旧进程消息已清空，此时还能回放出窗口外的内容就是伪造，必须判红。
  // 判据用 serverlog 里的启动行（server/src/index.ts 的 listening 0.0.0.0:<port> world=…），
  // 且必须是「夹在旧会话与本轮登录之间」的启动行：服务初次启动时那一行在文件最前面，
  // 不代表本轮之前重启过。禁止「见到 listening 就算重启」——那样真机每轮都会误判合法回放；
  // 也禁止「一律放开到 allRows」——那样重启后伪造会变绿（反例 bonus17）。
  let lm; const listenRe = /listening 0\.0\.0\.0:\d+/g;
  let lastListenIdx = -1;
  while ((lm = listenRe.exec(serverLog))) lastListenIdx = lm.index;
  let sm; const sessionRe = /\[#\d+\] <- C2S_3 /g;
  let firstSessionIdx = -1; let lastSessionIdx = -1;
  while ((sm = sessionRe.exec(serverLog))) {
    if (firstSessionIdx < 0) firstSessionIdx = sm.index;
    lastSessionIdx = sm.index;
  }
  const restarted = lastListenIdx >= 0 && lastSessionIdx >= 0 &&
    lastListenIdx > firstSessionIdx && lastListenIdx < lastSessionIdx;
  const replyIdx = rows.findIndex((r) => r.kind === 's2c' && r.msgId === 356);
  const replyIdxAbs = allRows.findIndex((r) => r.kind === 's2c' && r.msgId === 356);
  // 关键：serverlog 不可读时不能默认「没重启」——那等于丢失进程边界证据后放宽判据。
  // 缺证据时 before 留空，任何 code=0 的历史回放都会因找不到 realKeys 而判伪造（保守 FAIL）。
  const before = !S.ok || restarted
    ? rows.slice(0, replyIdx < 0 ? rows.length : replyIdx)
    : allRows.slice(0, replyIdxAbs < 0 ? allRows.length : replyIdxAbs);
  const keyOf = (x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return '';
    const o = {};
    for (const k of Object.keys(x).sort()) o[k] = x[k];
    return JSON.stringify(o);
  };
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
  const ok = T.ok && s2c356.length > 0 && emptyBody.length === 0 && aOk && bOk && cOk;
  const bad = hist.filter((h) => !h || !realKeys.has(keyOf(h))).map((h) => String(h && h.senderId) + ':' + String(h && h.msg)).slice(0, 3);
  add('RD-3A.1', !T.ok ? 'FAIL' : (ok ? 'PASS' : (s2c356.length ? 'FAIL' : 'SKIP')),
    's2c356=' + s2c356.length + ' code=' + (first ? first.code : 'none') + ' hist=' + hist.length +
    ' real_world_352=' + realKeys.size + ' code0_empty=' + emptyBody.length +
    ' no_fabricate=' + aOk + ' not_dropped=' + bOk + ' all_real=' + cOk + (bad.length ? ' bad=' + bad.join(',') : '') +
    (T.ok ? '' : ' evidence=' + missTag(T, 'traffic')));
}

{
  // RD-5.2 存活：本轮窗口内 c2s5 >= 10 且 s2c5 按 uuid 回显（code=0）>= 10，
  // 本会话无 CLOSE，且最后一条心跳时间戳在 maxAgeMs 内。
  // eof 只表示没搜到 CLOSE，不等于没断线：过期证据必须 FAIL，不得当存活。
  const c5 = rows.filter((r) => r.kind === 'c2s' && r.msgId === 5);
  const s5 = rows.filter((r) => r.kind === 's2c' && r.msgId === 5 && r.code === 0);
  const replyByUuid = new Map(s5.map((r) => [r.uuid, r]));
  const paired = c5.filter((r) => replyByUuid.has(r.uuid)).length;
  const lastT = c5.length ? Date.parse(c5[c5.length - 1].t) : NaN;
  const ageMs = Number.isFinite(lastT) ? Date.now() - lastT : NaN;
  const fresh = Number.isFinite(ageMs) && ageMs >= -5000 && ageMs <= maxAgeMs;
  const closed = S.ok && win.endedBy === 'closed-or-relogin';
  const ok = T.ok && S.ok && c5.length >= 10 && paired >= 10 && !closed && fresh;
  add('RD-5.2', ok ? 'PASS' : 'FAIL', 'c2s5=' + c5.length + ' s2c5_echo=' + paired +
    ' hb_age_ms=' + (Number.isFinite(ageMs) ? ageMs : 'na') + ' fresh=' + fresh +
    ' close_after_login=' + closed + ' session=' + (win.tag || 'none') + '/' + win.endedBy +
    ((!T.ok || !S.ok) ? ' evidence=' + [missTag(T, 'traffic'), missTag(S, 'serverlog')].filter(Boolean).join(',') : ''));
}

// RD-3A.10 世界层渲染：第 236 轮由固定 SKIP 升级为真判定。
// 旧口径（整世界区 lapvar/edge/uniq/blackratio）被证明无法区分已渲染与空世界
// ——HUD/技能栏/角色立绘/弹窗把空世界的统计抬到接近主城。现改用 rd-worldjudge.mjs
// 的两条互补判据（8 块固定 ROI 结构 + 主城模板相关）取 OR，已用 54 组阈值扫描与
// 4 类对抗样本标定。截图由 rd-enter-game.sh 用 rd-frame.mjs 产出并经 --shot 传入；
// 未传 --shot 时仍 SKIP（不假装判定过）。
// 判据边界（诚实性）：模板相关只对参考图那张主城（同一地图同一机位）成立，
// 副本/野外场景不该拿主城模板比。故 RENDERED 一律 PASS；EMPTY 在指定
// --expect-map（已知期望地图，rd-cycle 的主城流程）时判 FAIL，未指定时判 SKIP
// 并写明原因——不把「副本场景本就低纹理」误报成世界层空白。
// 返回 '' 表示新鲜；否则返回可直接进 detail 的失败原因。
function shotStale(p) {
  let st;
  try { st = fs.statSync(p); } catch { return 'shot=stat_failed ' + p; }
  // 审计 P0-1 补强（第236轮）：--shot 指到目录时 statSync 成功、size 是目录项字节数，
  // 再往下 readFileSync 才 EISDIR —— 报出来是 shot=unreadable，看不出「参数写错」。
  // 目录/非常规文件必须显式判红，且给一句能直接改的提示。
  if (!st.isFile()) return 'shot=not_a_file ' + p + '（--shot 必须指向 PNG 文件，不能是目录）';
  // mtime 在未来（时钟回拨/复制保留时间戳）时 age 为负，stale 检查恒过 ⇒ 旧图可绕过。
  // 允许 60s 的时钟抖动，超出即判异常而不是当作新鲜。
  const futureSkew = st.mtimeMs - Date.now();
  if (futureSkew > 60000) return 'shot=mtime_in_future skew_ms=' + Math.round(futureSkew) + ' ' + p;
  // 空文件/非 PNG（screencap 半途失败）要在解码前拦住，否则报出来的是解码器内部越界，
  // 看不出「截图没采到」这个真实原因。
  if (st.size < 20000) return 'shot=too_small bytes=' + st.size + ' ' + p;
  try {
    const head = fs.readFileSync(p).subarray(0, 4).toString('hex');
    if (head !== '89504e47') return 'shot=not_png head=' + head + ' ' + p;
  } catch { return 'shot=unreadable ' + p; }
  const age = Date.now() - st.mtimeMs;
  if (age > maxShotAgeMs) return 'shot=stale age_ms=' + Math.round(age) + ' > ' + maxShotAgeMs + ' ' + p;
  if (L.ok) {
    try {
      const lag = fs.statSync(logcatPath).mtimeMs - st.mtimeMs;
      if (lag > maxShotAgeMs) return 'shot=older_than_logcat lag_ms=' + Math.round(lag) + ' ' + p;
    } catch { /* logcat 读不到时上面 L.ok 已为 false */ }
  }
  return '';
}
{
  const shotPath = arg('shot', '');
  if (!shotPath) {
    add('RD-3A.10', 'SKIP', 'no --shot：未提供世界层截图，无法判定渲染（HUD 数值仍需肉眼/OCR）');
  } else if (!fs.existsSync(shotPath)) {
    add('RD-3A.10', 'FAIL', 'shot=missing ' + shotPath);
  } else if (shotStale(shotPath)) {
    // 不进入判定：旧图会让「世界层已渲染」变成不可证伪的恒真。
    add('RD-3A.10', 'FAIL', shotStale(shotPath));
  } else {
    let j = null; let err = '';
    try {
      const { judgeFile } = await import('./rd-worldjudge.mjs');
      j = judgeFile(shotPath);
    } catch (e) { err = String((e && e.message) || e); }
    if (!j) {
      add('RD-3A.10', 'FAIL', 'judge_error=' + err.slice(0, 120));
    } else {
      const rendered = j.verdict === 'RENDERED';
      // decode-error 是取证失败而不是「世界没渲染」——即使 --expect-map 也不能据此判产品红。
      // 按诚实边界降级 SKIP 并写明原因，避免坏 PNG 把主城流程误杀。
      const decodeError = String(j.reason || '').startsWith('decode-error');
      const status = decodeError ? 'SKIP' : (rendered ? 'PASS' : (expectMap ? 'FAIL' : 'SKIP'));
      add('RD-3A.10', status,
        'verdict=' + j.verdict + ' struct=' + j.hits + '/' + j.total + ' corr=' + j.corr +
        ' size=' + j.size + ' shot=' + shotPath + ' (' + j.reason + ')' +
        (!rendered && !expectMap ? ' [未指定 --expect-map，无法排除副本低纹理场景，故不判红]' : ''));
    }
  }
}

const pass = items.filter((i) => i.status === 'PASS').length;
const fail = items.filter((i) => i.status === 'FAIL').length;
const skip = items.filter((i) => i.status === 'SKIP').length;
for (const i of items) console.log('RD_ITEM ' + i.id + ' ' + i.status + ' ' + i.detail);
console.log('RD_SUMMARY pass=' + pass + ' fail=' + fail + ' skip=' + skip);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ items, pass, fail, skip, traffic: trafficPath, trafficSince, serverlog: serverLogPath, logcat: logcatPath, cdn: cdnPath, cdnSince, maxAgeMs }, null, 2));
process.exit(fail === 0 ? 0 : 1);
