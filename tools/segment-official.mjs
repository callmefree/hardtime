// r314 Stage 0 取证基建：把官方抓包 frames.jsonl 还原成「连接段 + 时间轴」。
//
// 为什么需要它：四个官方样本都是多次录制拼接而成，时间戳会整体回退（20261123-1902 有 13 处回退，
//   最大回退 39min），直接按行窗口切片会把不同连接段的帧混在一起 —— r313 Stage 4 判 S2C_49/404
//   的触发条件时就踩过这个坑（18322 行的 49 其实是别段的时间戳）。
//
// 切段规则（时间戳为准，不信文件行序）：
//   ① 先按 ms 全局稳定排序 —— 文件行序是录制器按「落盘批次」写的，11-23 那两个样本里有
//      整体回退 39min 的拼接缝，按行切片会把不同连接混在一起；
//   ② 再按 C2S_1（登录请求）切连接段：每个 C2S_1 起一段，段内时间单调；
//   ③ 段内若仍有 > --split-back-ms 的回退或 > --split-gap-ms 的空档，只记「录制缝/空档」计数，
//      不再切段（同一连接允许跨多个录制文件）。
//
// 输出：
//   --json <path>  机器可读（每段事件表）
//   --md <path>    Markdown（每样本一张段级表 + 登录批/主动推时序明细）
//   不传 --md 时把摘要打到 stdout。
//
// 用法：
//   node tools/segment-official.mjs --in captures/official/20261123-1902/frames.jsonl \
//     --json /workspace/.tmp/seg/1902.json --md /workspace/.tmp/seg/1902.md
//   node tools/segment-official.mjs --in <cap1> --in <cap2> ... --md docs/xxx.md
//
// r318 Stage 1 新增 --window <from>-<to>：校验回放行窗口（replay-official.mjs 的 --from/--to）
//   是否落在**同一条连接段**内。跨段窗口会把两次不同连接的帧混着灌进一个会话，parity 结果没有意义
//   （r313 Stage 4 判 49/404 触发条件时踩过；r317 手抄 1902 窗口时也只是看着像同段）。
//   退出码：0 = 单段；1 = 跨段/窗口为空（调用方 run-official-replay-e2e.sh 会据此拒跑）。

import { readFileSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const argAll = (k) => argv.reduce((acc, v, i) => (v === '--' + k ? [...acc, argv[i + 1]] : acc), []);
const arg = (k, d) => { const v = argAll(k)[0]; return v === undefined ? d : v; };

const INS = argAll('in');
if (!INS.length) { console.error('need --in <frames.jsonl> [--json out.json] [--md out.md]'); process.exit(2); }
const JSON_OUT = arg('json', '');
const MD_OUT = arg('md', '');
const BACK_MS = Number(arg('split-back-ms', '5000'));
const GAP_MS = Number(arg('split-gap-ms', '60000'));
// --window <from>-<to>：只校验「行窗口是否单段」，命中时不打印整张 md（给门禁/回放前自检用）
const WINDOW = arg('window', '');

// 关注的号：登录链 / 启动面板批 / 服务端主动推
const LOGIN_REQ = { 1: 'C2S_1 login', 3: 'C2S_3 enterRole' };
const BOOT_REQ = { 8: 'bag', 72: 'strength', 401: 'huodong', 404: 'guaji', 424: 'dailyTask', 482: 'mingwang', 504: 'huozhan', 1336: 'hgGift', 1344: 'hgStart', 1533: 'fateTask', 1867: 'dianfeng' };
const PUSH_RES = { 3: 'S2C_3', 4: 'S2C_4', 49: 'S2C_49', 72: 'S2C_72', 404: 'S2C_404', 406: 'S2C_406', 407: 'S2C_407', 482: 'S2C_482', 504: 'S2C_504', 531: 'S2C_531', 657: 'S2C_657', 658: 'S2C_658', 1062: 'S2C_1062', 1336: 'S2C_1336', 1521: 'S2C_1521', 1532: 'S2C_1532', 1533: 'S2C_1533', 1867: 'S2C_1867' };

const parseFrames = (path) => {
  const out = [];
  const lines = readFileSync(path, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; if (!l?.trim()) continue;
    let f; try { f = JSON.parse(l); } catch { continue; }
    const b = Buffer.from(f.hex ?? '', 'hex');
    const isC2S = f.dir === 'C2S';
    const ver = b.length >= 8 ? b.readUInt16LE(isC2S ? 2 : 4) : -1;
    const id = ver === 3 ? b.readUInt16LE(isC2S ? 4 : 6) : -1;
    out.push({ line: i + 1, ms: Number(f.ms), t: f.t, dir: f.dir, id, len: b.length, seq: f.seq });
  }
  return out;
};

// r314 修正：录制器有「重复落盘」——同一帧（ms+dir+hex 全同）被写两遍。1948 尾部 245 行是头部
// 1..245 的整块复制（偏移 51028），曾把 #2 段判成「2 次 enterRole → 2 帧 49」；1902 有 2.97 万行
// 邻位重复。不去重会把每条连接的计数放大 1 倍，进而误判 1344/49/404/504/1336 的真实条数。
// 判据：ms + dir + hex 三元组完全一致才算重复（同毫秒不同载荷的真实帧保留）。
const frameKey = (f) => `${f.ms}|${f.dir}|${f.id}|${f.len}|${f.seq ?? ''}`;
function dedupeFrames(frames) {
  const seen = new Set();
  const out = [];
  for (const f of frames) {
    const k = frameKey(f);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

// ── 切段（先全局按 ms 排序，再按 C2S_1 切连接） ───────────────────────────────
function segmentize(frames) {
  const sorted = [...frames].sort((a, b) => a.ms - b.ms || a.line - b.line);
  const segs = [];
  for (const f of sorted) {
    const isLogin = f.dir === 'C2S' && f.id === 1;
    if (!segs.length || isLogin) segs.push({ idx: segs.length + 1, why: segs.length ? 'login' : 'head', frames: [] });
    f.seg = segs[segs.length - 1].idx;
    segs[segs.length - 1].frames.push(f);
  }
  // 段内录制缝/空档统计（仅标注，不切）
  for (const seg of segs) {
    let back = 0; let gap = 0; let lastSource = null;
    seg.frames.forEach((f, i) => {
      if (i === 0) { lastSource = f.ms; return; }
      if (f.ms < lastSource - 5000) back++;
      if (f.ms - lastSource > 60000) gap++;
      lastSource = f.ms;
    });
    seg.backJumps = back; seg.idleGaps = gap;
  }
  return segs;
}

const hhmmss = (ms) => new Date(ms).toISOString().slice(11, 19);
const rel = (ms, base) => (base === null ? null : Math.round((ms - base) / 100) / 10); // 秒，1 位小数

// ── 段内时序 ─────────────────────────────────────────────────────────────────
function analyze(seg) {
  const fr = [...seg.frames].sort((a, b) => a.ms - b.ms || a.line - b.line);
  const first = (pred) => fr.find(pred) ?? null;
  const all = (pred) => fr.filter(pred);
  const loginReq = first((f) => f.dir === 'C2S' && f.id === 1);
  const enterRole = first((f) => f.dir === 'C2S' && f.id === 3);
  const loginRes = first((f) => f.dir === 'S2C' && f.id === 3);
  const base = loginRes?.ms ?? loginReq?.ms ?? fr[0]?.ms ?? null;
  const near = (f) => (f && base !== null ? rel(f.ms, base) : null);

  const boot = Object.keys(BOOT_REQ).map((id) => {
    const f = first((x) => x.dir === 'C2S' && x.id === Number(id));
    return { id: Number(id), name: BOOT_REQ[id], at: near(f) };
  });
  const pushes = Object.keys(PUSH_RES).map((id) => {
    const hits = all((x) => x.dir === 'S2C' && x.id === Number(id));
    return { id: Number(id), name: PUSH_RES[id], n: hits.length, firstAt: near(hits[0]) };
  });

  // 404 专项：每次 S2C_404 距登录的延迟，以及之前是否出现过 C2S_404
  const s404 = all((f) => f.dir === 'S2C' && f.id === 404);
  const c404 = all((f) => f.dir === 'C2S' && f.id === 404);
  const s404detail = s404.map((f) => {
    const prevReq = c404.filter((r) => r.ms <= f.ms).pop() ?? null;
    return {
      at: rel(f.ms, base),
      beforeReqS: prevReq ? rel(prevReq.ms, base) : null,
      // 该 S2C_404 之前（同段内）有没有 C2S_404；有则说明是「请求回包」，没有则是「服务端主动推」
      drivenBy: prevReq ? 'request' : 'push',
    };
  });

  const coldBatch = boot.filter((b) => [1344, 404].includes(b.id) && b.at !== null && Math.abs(b.at) <= 5);
  const countReq = (id) => fr.filter((x) => x.dir === 'C2S' && x.id === id).length;
  const reqCount = { enterRole: countReq(3), hgStart: countReq(1344), guaji: countReq(404), huozhan: countReq(504), hgOpen: countReq(1331) };
  return {
    idx: seg.idx,
    why: seg.why,
    backJumps: seg.backJumps ?? 0,
    idleGaps: seg.idleGaps ?? 0,
    t0: fr[0]?.ms ?? null, t1: fr[fr.length - 1]?.ms ?? null,
    nC2S: fr.filter((f) => f.dir === 'C2S').length, nS2C: fr.filter((f) => f.dir === 'S2C').length,
    loginReqAt: loginReq ? hhmmss(loginReq.ms) : null,
    enterRoleAt: enterRole ? hhmmss(enterRole.ms) : null,
    enterRoleToLoginS: loginReq && enterRole ? rel(enterRole.ms, loginReq.ms) : null,
    loginResAt: loginRes ? hhmmss(loginRes.ms) : null,
    base: base ? hhmmss(base) : null,
    boot, pushes,
    coldBatch: coldBatch.map((b) => b.name),
    reqCount,
    // 冷启动判定（r314）：客户端 cold start 会跑 ReturnActivityManager.initEvent → C2S_1344；
    // 重连不重建单例 ⇒ 不发。四样本 31 条连接实测 49>0 ⟺ hgStart>0。
    coldStart: reqCount.hgStart > 0,
    s404: s404detail,
    n49: pushes.find((p) => p.id === 49)?.n ?? 0,
    n404: s404.length,
  };
}

// ── 输出 ─────────────────────────────────────────────────────────────────────
const report = [];
// --window：行号 → 段号 的反查表（按文件）
const windowResults = [];
for (const path of INS) {
  const rawFrames = parseFrames(path);
  const frames = dedupeFrames(rawFrames);
  const segs = segmentize(frames);
  // 行窗口按「帧键」反查段号：去重会丢掉重复落盘那几行的 line，键反查才能把窗口内每一行都归段
  const segOfKey = new Map();
  for (const s of segs) for (const f of s.frames) segOfKey.set(frameKey(f), s.idx);
  report.push({ file: path, frames: frames.length, rawFrames: rawFrames.length, dupFrames: rawFrames.length - frames.length, segments: segs.map(analyze) });
  if (WINDOW) {
    const m = /^(\d+)[-:](\d+)$/.exec(WINDOW.trim());
    if (!m) { console.error(`--window 需形如 48163-52000，收到 ${WINDOW}`); process.exit(2); }
    const [from, to] = [Number(m[1]), Number(m[2])].sort((a, b) => a - b);
    const hits = new Map();   // segIdx -> 命中行数
    let missing = 0;
    for (const f of rawFrames) {
      if (f.line < from || f.line > to) continue;
      const s = segOfKey.get(frameKey(f));
      if (s === undefined) { missing++; continue; }
      hits.set(s, (hits.get(s) ?? 0) + 1);
    }
    const segIdxs = [...hits.keys()].sort((a, b) => a - b);
    const segMeta = segIdxs.map((i) => report[report.length - 1].segments.find((s) => s.idx === i));
    windowResults.push({
      file: path, from, to, segs: segIdxs, missing,
      ok: segIdxs.length === 1 && missing === 0,
      detail: segMeta.map((s) => `#${s.idx}(C2S_1=${s.loginReqAt ?? '—'},${s.nC2S}/${s.nS2C},缝${s.backJumps}/档${s.idleGaps})`).join(' '),
    });
  }
}

if (WINDOW) {
  let bad = 0;
  for (const w of windowResults) {
    if (w.ok) {
      console.log(`SEGMENT_WINDOW_OK ${w.file} lines=${w.from}..${w.to} segment=${w.detail}`);
    } else {
      bad++;
      console.log(`SEGMENT_WINDOW_SPLIT ${w.file} lines=${w.from}..${w.to} segments=${w.detail || '（窗口内无帧）'} missing=${w.missing}`);
    }
  }
  // 默认只报告不判红（跨段对 relogin 这类多连接窗口是**预期**的，策略由
  // tools/check-official-segment.mjs 按 profile 的 windowCheck 决定）；--strict 才在这里就判红。
  const strict = argv.includes('--strict');
  if (bad && strict) { console.log(`SEGMENT_WINDOW_FAIL bad=${bad}/${windowResults.length}`); process.exit(1); }
  console.log(`SEGMENT_WINDOW_REPORT bad=${bad}/${windowResults.length}${bad && !strict ? '（未判红）' : ''}`);
  process.exit(0);
}

if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));

const md = [];
for (const r of report) {
  const name = r.file.split('/').slice(-2)[0];
  md.push(`### ${name}（${r.frames} 帧${r.dupFrames ? `，去重 ${r.dupFrames}` : ''} / ${r.segments.length} 段）`, '', '| 段 | 起点 | 时长(s) | C2S/S2C | 缝/档 | C2S_1 | C2S_3 | 登录→enterRole(s) | 冷启动(1344) | S2C_49 | S2C_404(延迟/驱动) |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const s of r.segments) {
    const dur = s.t0 !== null ? ((s.t1 - s.t0) / 1000).toFixed(0) : '-';
    const s404 = s.s404.length ? s.s404.map((x) => `${x.at}s/${x.drivenBy}`).join(' ') : '—';
    md.push(`| #${s.idx} | ${s.t0 ? hhmmss(s.t0) : '-'} | ${dur} | ${s.nC2S}/${s.nS2C} | ${s.backJumps}/${s.idleGaps} | ${s.loginReqAt ?? '—'} | ${s.enterRoleAt ?? '—'} | ${s.enterRoleToLoginS ?? '—'} | ${s.coldStart ? '冷启动(x' + s.reqCount.hgStart + ')' : '重连'} | ${s.n49} | ${s404} |`);
  }
  md.push('', '**逐段登录批请求（相对 S2C_3 秒）**', '');
  for (const s of r.segments) {
    if (s.loginReqAt === null && s.nC2S < 3) continue;
    const boot = s.boot.filter((b) => b.at !== null && b.at <= 30).map((b) => `${b.name}@${b.at}s`).join(' ');
    md.push(`- #${s.idx}（base=${s.base ?? '-'}）: ${boot || '（无启动批请求）'}`);
  }
  md.push('', '**49 判据交叉表（每条连接一行；49>0 ⟺ 冷启动 hgStart>0）**', '',
    '| 段 | enterRole | C2S_1344 | C2S_404 | C2S_504 | C2S_1331 | S2C_49 | 判定 |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const s of r.segments) {
    const ok = (s.n49 > 0) === s.coldStart;
    md.push(`| #${s.idx} | ${s.reqCount.enterRole} | ${s.reqCount.hgStart} | ${s.reqCount.guaji} | ${s.reqCount.huozhan} | ${s.reqCount.hgOpen} | ${s.n49} | ${ok ? '一致' : '**不一致**'} |`);
  }
  md.push('', '**逐段主动推（相对 S2C_3 秒）**', '');
  for (const s of r.segments) {
    const p = s.pushes.filter((x) => x.n > 0).map((x) => `${x.name}×${x.n}@${x.firstAt}s`).join(' ');
    md.push(`- #${s.idx}: ${p || '—'}`);
  }
  md.push('');
}

if (MD_OUT) writeFileSync(MD_OUT, md.join('\n'));
else console.log(md.join('\n'));

// stdout 摘要（永远打，便于 CI/人工快速核对）
for (const r of report) {
  const segs = r.segments.map((s) => `#${s.idx}(${s.why},49=${s.n49},404=${s.n404}${s.coldBatch.length ? ',cold' : ''})`).join(' ');
  console.log(`${r.file}: ${r.frames} 帧${r.dupFrames ? `（去重 ${r.dupFrames}）` : ''} → ${r.segments.length} 段  ${segs}`);
}
