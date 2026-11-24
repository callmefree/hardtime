#!/usr/bin/env node
// tools/proto-diff.mjs —— 官服实测流量 vs 自服流量 的「结构化协议对拍」。
//
// 为什么另起一个工具（而不是继续用 tools/compare-traffic.mjs）：
//   1) compare-traffic 把整个 frames.jsonl 当成「一条连接」。但官服 frames.jsonl 里同时存在
//      logcat 回放：一次抓包跨多次登录时，文件里会有多段「seq 从 1 开始」的帧，混在一起比出来的
//      差异绝大部分是「两个会话的状态不同」，不是「自服实现不同」。本工具先按连接分段，再选段。
//   2) 帧顺序必须按 seq，不能按行序：大帧走 [RECQ] 节流，行里的时间戳会滞后。实测 S1：
//      seq 42 的 S2C_4 36196B 时间戳比它后面的 seq 43 还晚 0.19s，seq 147 的 S2C_631 1.29MB
//      滞后 3.2s，按行序拼日志会把包序判错。
//   3) 只比「同一玩法窗口」：登录爆发 / 切图 / 重登整段。全段硬比会把 40s 心跳、世界广播全算
//      进去，字段差异淹没在噪声里，P0/P1 一条都浮不出来。
//
// 输出的三类结论直接对应「客户端会不会崩 / 面板会不会空」：
//   - 键级：presence、count 比值、缺失字段集合、多余字段集合、类型不匹配、
//           哨兵违例（官服恒定值，自服必须同值，含 -1/0/''/false）、decodeFail
//   - 包序：官服窗口消息号按首次出现顺序的骨架 与 自服骨架做 LCS，给出 missing/extra/orderBreak
//   - 分级：P0（官服有、自服完全没有且客户端裸读）/ P1（字段缺失、类型、哨兵）
//           / P2（计数差异、冗余字段）/ ignore（命中屏蔽名单）
//
// 用法: node tools/proto-diff.mjs --official captures/official/20261124-s1/frames.jsonl \
//        --ours /workspace/.tmp/rdserve/hot-traffic.jsonl --window login --segment 1 \
//        --out /workspace/.tmp/protodiff/report.json
// 自检: node tools/proto-diff.mjs --unit    （不需要设备 / 服务端 / 网络，夹具写在 /workspace/.tmp/protodiff/）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import protobuf from 'protobufjs';

// ---------------- 常量 ----------------

// 5 号 IdMsg 是 3s 一次的心跳（实测 C2S 15B / S2C 15B）。它对「请求静默」判据毫无意义：
// 不排掉的话 3s 一跳的心跳永远凑不满 3s 静默，登录窗口永远关不上。
const KEEPALIVE = new Set([5]);

// 登录爆发判据（见 pickLoginWindow 的注释）。
const LOGIN_DENSE_MS = 2000;
const LOGIN_DENSE_MIN = 8;
const LOGIN_QUIET_MS = 3000;
const LOGIN_ABSORB_MAX = 8;
const TRANSFER_RADIUS = 40;

// 单个字段最多记多少个不同取值（只用于报告里给样例，不用于判定）。
const VALUE_CAP = 256;

// 默认屏蔽的叶子字段名（真机专属动态 / 服务端时间 / 随机数 / 会话标识）。
// 这些都是「同一次登录重放两次都会变」的值，比它没有意义，只会把 P1 刷满。
const DEFAULT_MASK_FIELDS = [
  'serverTime', 'openTime', 'roleCreateTime', 'lastLoginTime', 'createTime',
  't', 'ms', 'ts', 'uuid', 'uid', 'sessionId', 'sessionKey', 'rand', 'seed',
  'mapX', 'mapY', 'hp', 'maxHp', 'money', 'exp', 'cardItemInfo',
  'deviceID', 'deviceId', 'token', 'sign', 'signature',
];

// 默认屏蔽的「实例 id」字段名。账号/角色/怪物/宗门 id 是每台机器自己生成的一串雪花号，
// 官服与自服必然不同（实测雪球 id 形如 1170858121729422624 / M631382 / mkxl8pMr / MRT0091），
// 只能屏蔽；真正要比的是这些 id 之外的业务字段（name/lv/rank/score/...）。
const DEFAULT_MASK_ID_FIELDS = [
  'id', 'pid', 'accId', 'roleId', 'charId', 'playerId', 'accountId', 'guildId',
  'unionId', 'openId', 'orderId', 'logId', 'serialNo', 'roomId', 'teamId', 'crossServerId',
];

// 默认屏蔽的消息号（S2C）。这些是「世界动态 / 推送条数」：怪物出现在哪、任务列表几条、
// 技能飘字几次，取决于玩家当时站在哪、打了什么，和协议实现对不对无关。
// 它们的字段仍然会被解析和记录（便于人工核对），但整条按 ignore 分级，不参与 P0/P1/P2 判定。
const DEFAULT_MASK_MSG = ['13', '17', '18', '21', '111', '612', '411', '657', '658'];

// P0 名单（默认）：官服有、自服完全没有时，客户端大概率「裸读」这个响应而崩。
//   1   LoginAuthRes       登录链路第一步，后续所有面板都依赖它给的 id/名字
//   3   LoginPlayerRes     Player 实例的唯一来源，客户端直接读 lv/attrs/mapId
//   4   LoginPlayerExtendRes 扩展面板（背包/技能页）依赖，缺了对应 UI 直接空
//   8   ItemsResp          背包按 weidu 分页，缺某一维度则该页空白
//   16  AroundPlayer       进场视野快照，必读
//   49  VersionInfo        版本/活动开关，客户端用它判定功能是否开启
//   201 MapChangeRes       切图回执，缺了卡在 loading
// 只影响「完全没有这条消息」的级别；字段级问题一律 P1（见 gradeKey）。
const DEFAULT_CRITICAL = ['1', '3', '4', '8', '16', '49', '201'];

const ID_VALUE_RE = /^(\d{12,}|M[A-Za-z]*\d{3,})$/;
const SNOWFLAKE_RE = /^\d{15,}$/;

// ---------------- 参数 ----------------

const ARGV = process.argv.slice(2);
const flag = (k) => ARGV.includes('--' + k);
const argOf = (k, d = '') => {
  const i = ARGV.indexOf('--' + k);
  if (i < 0) return d;
  const v = ARGV[i + 1];
  return v === undefined || v.startsWith('--') ? d : v;
};
const intArg = (k, d) => { const n = parseInt(argOf(k, ''), 10); return Number.isFinite(n) ? n : d; };
const listArg = (k, d = []) => {
  const v = argOf(k, '');
  return v ? v.split(',').map((s) => s.trim()).filter(Boolean) : d;
};

const HELP = [
  'proto-diff —— 官服实测流量 vs 自服流量的结构化协议对拍',
  '',
  '必需:',
  '  --official <frames.jsonl>   官服抓包（rec-official 产出，14B/8B 帧头自动识别）',
  '  --ours <traffic.jsonl>      自服 TRAFFIC_LOG（{kind,msgId,hex,...}）',
  '',
  '分段/窗口:',
  '  --window <login|transfer|relogin|all>   对拍窗口，默认 login',
  '  --segment <N>               官服取第 N 段（1 起，默认 1；分段依据 C2S seq=1）',
  '  --ours-segment <N|auto>     自服取第 N 段（1 起，默认 auto=帧数最多的段）',
  '',
  '屏蔽:',
  '  --mask <f1,f2>              追加屏蔽的字段名（真机动态 / 时间 / id）',
  '  --mask-msg <id1,id2>        追加屏蔽的消息号（世界动态 / 推送条数）',
  '  --no-default-mask           关掉默认屏蔽（排查「屏蔽是否吃掉真差异」时才用）',
  '',
  '分级:',
  '  --critical <id1,id2>        覆盖 P0 消息号名单（客户端会裸读的响应）',
  '',
  '输出:',
  '  --out <file.json>           写明细 JSON',
  '  --max-list <n>              控制台每条最多列几项（默认 10）',
  '  --table <hot>               proto 表目录，默认 hot（= proto/hot）',
  '  --skeleton-all              包序骨架收全部帧（含 C2S 与 5 号心跳），默认只收 S2C',
  '',
  '其它:',
  '  --unit                      跑离线自检，不需设备/服务端',
  '  --help                      显示本帮助',
].join('\n');

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---------------- proto 表 ----------------

// 用绝对路径加载 proto/hot/gamepb.proto：工具可能被从任意 cwd 调用（batch 脚本、子目录），
// 相对路径会在别的 cwd 下找不到表，报错还很像「字段不存在」，浪费半小时。
let ROOT = null;
let MSGMAP = null;
function initTable(table) {
  const dir = join(REPO, table === 'hot' ? 'proto/hot' : 'proto');
  ROOT = protobuf.loadSync(join(dir, 'gamepb.proto'));
  MSGMAP = JSON.parse(readFileSync(join(dir, 'msgmap.json'), 'utf8'));
}
const typeName = (dir, msgId) => {
  if (!MSGMAP) return '';
  const m = dir === 'S2C' ? MSGMAP.resp : MSGMAP.req;
  return m[String(msgId)] || '';
};

// 帧头两种，判据与 tools/compare-traffic.mjs 的 splitHeader 一致，这里把实测关系写清楚：
//   14B: [i32 s][u16 type][u16 msgId][u16 uuid][i32 code]，s === 总长-4，payload 从 14 开始。
//        实测 S2C 全走 14B：S2C_1 总长 1445 / s=1441 / payload 1431。
//    8B: [u16 s][u16 type][u16 msgId][u16 uuid]，s === 总长-2，payload 从 8 开始。
//        实测 C2S 全走 8B：C2S_1 总长 105 / s=103 / payload 97（与手记里的 97B/105B 对上）。
// type===3 才是业务帧（1/5 是握手/心跳）。
function splitHeader(buf) {
  if (!buf || buf.length < 8) return null;
  const s32 = buf.length >= 14 ? buf.readInt32LE(0) : -1;
  const s16 = buf.readInt16LE(0);
  if (s32 === buf.length - 14 + 10) {
    return { type: buf.readUInt16LE(4), msgId: buf.readUInt16LE(6), code: buf.readInt32LE(10), payload: buf.subarray(14) };
  }
  if (s16 === buf.length - 8 + 6) {
    return { type: buf.readUInt16LE(2), msgId: buf.readUInt16LE(4), code: 0, payload: buf.subarray(8) };
  }
  return null;
}

// ---------------- 装载：官服 ----------------

// 分段依据：客户端每次登录都会发一条 C2S、seq=1 的登录请求（实测 105B 的 1 号 LoginAuthReq）。
// seq 是「每条 TCP 连接从 1 开始」的全局序号（两个方向共用一条计数，所以同段内 C2S/S2C 不重号），
// 因此 seq=1 只会出现在建连那一刻。
function loadOfficial(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const segments = [];
  let cur = null;
  let orphan = 0;
  let nonBiz = 0;
  let badLine = 0;
  let dupSeq = 0;
  for (const line of lines) {
    if (!line) continue;
    let f;
    try { f = JSON.parse(line); } catch { badLine++; continue; }
    const buf = Buffer.from(f.hex || '', 'hex');
    const h = splitHeader(buf);
    if (!h || h.type !== 3) { nonBiz++; continue; }
    if (f.dir === 'C2S' && Number(f.seq) === 1) {
      cur = { index: segments.length + 1, frames: [], seen: new Set() };
      segments.push(cur);
    }
    if (!cur) { orphan++; continue; }
    const seq = Number(f.seq);
    // 同一段里 seq 重号说明 logcat 把同一帧回放了两次，重复计入会让 count 翻倍。
    if (cur.seen.has(seq)) { dupSeq++; continue; }
    cur.seen.add(seq);
    cur.frames.push({
      dir: f.dir === 'C2S' ? 'C2S' : 'S2C',
      msgId: h.msgId,
      ms: Number.isFinite(f.ms) ? f.ms : Date.parse(f.t),
      seq,
      payload: h.payload,
    });
  }
  for (const s of segments) {
    s.frames.sort((a, b) => a.seq - b.seq);
    delete s.seen;
    summarizeSegment(s);
  }
  return { file, segments, orphan, nonBiz, badLine, dupSeq };
}

function summarizeSegment(s) {
  s.c2s = s.frames.filter((f) => f.dir === 'C2S').length;
  s.s2c = s.frames.length - s.c2s;
  // 用「单调包络」而不是首尾原始时间戳：被节流的大帧时间戳会倒挂，直接取首尾会把时长算小。
  let env = -Infinity;
  for (const f of s.frames) env = Math.max(env, f.ms);
  s.t0 = s.frames.length ? s.frames[0].ms : 0;
  s.t1 = s.frames.length ? env : 0;
  s.durMs = s.t1 - s.t0;
}

// ---------------- 装载：自服 ----------------

// 自服日志是服务器侧按连接顺序写的：一条连接一段，从 c2s 的 LoginAuthReq 开始。
// 注意自服把登录请求发成 1 号或 35 号（msgmap 里两个号都叫 LoginAuthReq），所以按名字判定，
// 名字缺失时退回 msgId ∈ {1,35}。
function loadOurs(file) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const segments = [];
  let cur = null;
  let skipped = 0;
  let noHex = 0;
  for (const line of lines) {
    if (!line) continue;
    let f;
    try { f = JSON.parse(line); } catch { skipped++; continue; }
    const kind = String(f.kind || f.dir || '').toLowerCase();
    const dir = kind === 'c2s' ? 'C2S' : kind === 's2c' ? 'S2C' : '';
    if (!dir) { skipped++; continue; }
    const msgId = Number(f.msgId ?? f.id);
    if (!Number.isFinite(msgId)) { skipped++; continue; }
    const name = f.name || typeName(dir, msgId);
    const isLogin = dir === 'C2S' && (name === 'LoginAuthReq' || (!f.name && (msgId === 1 || msgId === 35)));
    if (isLogin) {
      cur = { index: segments.length + 1, frames: [] };
      segments.push(cur);
    }
    if (!cur) { skipped++; continue; }
    // hex 缺失/为空 不等于坏行：实测自服日志里 s2c_55 有 437 帧 hex:"" （业务体确实空）、
    // 无体请求（c2s 只有帧头）也记 hex:""。这些帧的「存在性/条数」正是要比的东西，
    // 当坏行丢掉会把「自服发了这个响应」误报成 absent，所以统一按 0 长 payload 计。
    if (!f.hex) noHex++;
    let payload = f.hex ? Buffer.from(f.hex, 'hex') : Buffer.alloc(0);
    // 自服 hex 是业务 payload（不含帧头）。万一某个日志把整帧 hex 打了出来，用 msgId 一致性兜底剥一次。
    const h = payload.length >= 8 ? splitHeader(payload) : null;
    if (h && h.type === 3 && h.msgId === msgId) payload = h.payload;
    cur.frames.push({ dir, msgId, ms: f.t ? Date.parse(String(f.t)) : NaN, payload });
  }
  for (const s of segments) {
    // 时间戳缺失时用「上一帧 +1ms」补，窗口算法不能碰 NaN。
    let last = 0;
    for (const fr of s.frames) {
      fr.ms = Number.isFinite(fr.ms) ? fr.ms : last + 1;
      last = fr.ms;
    }
    summarizeSegment(s);
  }
  return { file, segments, skipped, noHex };
}

// ---------------- 窗口 ----------------

function envelope(frames) {
  const env = [];
  let m = -Infinity;
  for (const f of frames) { m = Math.max(m, f.ms); env.push(m); }
  return env;
}

// 登录窗口规则（改之前先看文件头注释里的实测时间线）：
//   anchor  = 段内第一条「其后 2s 里 ≥8 条业务帧」的帧，即登录爆发真正开始的位置。
//             不设 anchor 会把 C2S_1 之后那段 40s 心跳空档当爆发结束：实测 S1 里 S2C_1 在 t=2.7s，
//             下一条业务帧 C2S_3 在 t=43.1s，中间只有心跳。
//   boundary= anchor 之后第一条「距上一条 C2S 业务帧 ≥3s」的 C2S 业务帧（心跳不计入请求）。
//   right   = boundary 前，再吸收紧随 boundary 之后的 ≤8 条 S2C：服务端会把最后一批登录响应
//             延后到静默之后才推完（实测 seq 248 的 S2C_1471 239KB 就落在静默边界之后），
//             遇到 C2S 立刻停（客户端已经回到稳态）。
//   找不到 anchor / boundary 就退回整段，并在 note 里写原因（不静默降级）。
function pickLoginWindow(frames) {
  if (!frames.length) return { from: 0, to: -1, note: 'empty' };
  const env = envelope(frames);
  const isBiz = (f) => !KEEPALIVE.has(f.msgId);
  let anchor = -1;
  for (let i = 0; i < frames.length && anchor < 0; i++) {
    if (!isBiz(frames[i])) continue;
    let n = 0;
    for (let j = i; j < frames.length && env[j] - env[i] <= LOGIN_DENSE_MS; j++) if (isBiz(frames[j])) n++;
    if (n >= LOGIN_DENSE_MIN) anchor = i;
  }
  if (anchor < 0) return { from: 0, to: frames.length - 1, note: 'no-anchor: 2s 内业务帧不足 ' + LOGIN_DENSE_MIN + ' 条，退回整段' };
  let boundary = -1;
  let lastReq = -Infinity;
  for (let i = anchor; i < frames.length; i++) {
    const f = frames[i];
    if (f.dir !== 'C2S' || !isBiz(f)) continue;
    if (lastReq > -Infinity && env[i] - lastReq >= LOGIN_QUIET_MS) { boundary = i; break; }
    lastReq = env[i];
  }
  if (boundary < 0) return { from: 0, to: frames.length - 1, note: 'no-quiet: 段内请求始终连续，退回整段' };
  let to = boundary - 1;
  let absorbed = 0;
  for (let k = boundary + 1; k < frames.length && absorbed < LOGIN_ABSORB_MAX; k++) {
    if (frames[k].dir !== 'S2C') break;
    to = k;
    absorbed++;
  }
  return { from: 0, to, note: 'anchor@' + anchor + ' boundary@' + boundary + ' absorb=' + absorbed };
}

// 切图窗口：以第一条 S2C_201（MapChangeRes）为锚点前后各取 TRANSFER_RADIUS 帧。
// 实测切图序列是 C2S_14 → C2S_211{strValue:'m1003'} → S2C_14 → S2C_19 → S2C_201 → C2S_493 ...，
// 锚在 201 上前后各 40 帧足够覆盖整串（含 S2C_10 这类“旧假设”该出现却没出现的包）。
function pickTransferWindow(frames) {
  if (!frames.length) return { from: 0, to: -1, note: 'empty' };
  const i = frames.findIndex((f) => f.dir === 'S2C' && f.msgId === 201);
  if (i < 0) return { from: 0, to: frames.length - 1, note: 'no-S2C_201: 段内没有 MapChangeRes，退回整段' };
  return {
    from: Math.max(0, i - TRANSFER_RADIUS),
    to: Math.min(frames.length - 1, i + TRANSFER_RADIUS),
    note: 'center@' + i,
  };
}

// relogin / all 都取整段：relogin 是「重登整段对拍」（看重登后服务端恢复的状态是否一致），
// all 是「不裁剪」（排查窗口规则本身是否漏包时用）。两者帧集合相同，差别只在报告里的语义标题。
function sliceWindow(frames, mode) {
  if (!frames.length) return { from: 0, to: -1, mode, note: 'empty' };
  if (mode === 'transfer') return { ...pickTransferWindow(frames), mode };
  if (mode === 'relogin' || mode === 'all') return { from: 0, to: frames.length - 1, mode, note: 'whole-segment' };
  return { ...pickLoginWindow(frames), mode };
}
// ---------------- 统计（解码 + 展平成字段路径） ----------------

const KIND_RANK = { P0: 0, P1: 1, P2: 2, ignore: 3, ok: 4 };

const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
const normVal = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? (v ? 'true' : 'false') : JSON.stringify(v));
const head = (arr, n) => (arr.length <= n ? arr.join(', ') : arr.slice(0, n).join(', ') + ' …(+' + (arr.length - n) + ')');

// 屏蔽判据（三层，任一命中就把这个叶子当噪声，值不参与比较）：
//   1) 叶子名在屏蔽名单里（serverTime/mapX/hp/...，见 DEFAULT_MASK_FIELDS）
//   2) 叶子名是实例 id 字段（id/roleId/accId/...，见 DEFAULT_MASK_ID_FIELDS）
//   3) 叶子名以 id 结尾且取值是雪花号/M 前缀编号（兜住没列进名单的 id 字段）
function maskReason(leaf, value, opts) {
  if (opts.maskFields.has(leaf)) return '字段名';
  if (opts.maskIdFields.has(leaf)) return '实例 id';
  if (typeof value === 'string' && /id$/i.test(leaf) && ID_VALUE_RE.test(value)) return '实例 id 形态';
  return '';
}

// protobufjs 的 toObject 用 longs:String，所以 int64 字段两侧都是字符串，比较口径天然一致。
const TYPE_CACHE = new Map();
function lookupCached(name) {
  if (!name) return null;
  if (TYPE_CACHE.has(name)) return TYPE_CACHE.get(name);
  let t = null;
  try { t = ROOT.lookupType(name); } catch { t = null; }
  TYPE_CACHE.set(name, t);
  return t;
}

function decodePayload(name, payload, st) {
  const type = lookupCached(name);
  if (!type) { st.noSchema++; return null; }
  try {
    return type.toObject(type.decode(payload), { longs: String, defaults: false, enums: String, bytes: 'hex' });
  } catch {
    st.decodeFail++;
    return null;
  }
}

// 展平成「字段路径」而不是只看顶层字段：arenaRankPlayer[].myRank 这种差异藏在数组元素里，
// 只看顶层会漏掉（实测 S2C_631 的 myRank/myScore/maxRank 恒 -1 就是这么一条哨兵）。
function flattenInto(obj, prefix, out, depth, opts) {
  if (depth > 5) return;
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    const p = prefix ? prefix + '.' + k : k;
    const reason = maskReason(k, v, opts);
    if (reason) { out.set(p, { masked: true, reason }); continue; }
    if (Array.isArray(v)) {
      if (v.length > 0 && typeof v[0] === 'object' && v[0] !== null) {
        out.set(p + '[]', { kind: 'array<object>', size: v.length });
        for (const el of v) if (el) flattenInto(el, p + '[]', out, depth + 1, opts);
      } else if (v.length > 0) {
        const rec = out.get(p) || { kind: 'array', values: [] };
        for (const el of v) rec.values.push(normVal(el));
        out.set(p, rec);
      } else {
        // 空数组：元素类型未知，只记一个 size=0，免得和 array<object> 误判成类型不匹配。
        out.set(p, { kind: 'array', size: 0 });
      }
      continue;
    }
    if (v !== null && typeof v === 'object') {
      out.set(p, { kind: 'object' });
      flattenInto(v, p, out, depth + 1, opts);
      continue;
    }
    out.set(p, { kind: kindOf(v), value: normVal(v) });
  }
}

function addValue(s, v) {
  if (s.values.has(v)) s.values.set(v, s.values.get(v) + 1);
  else if (s.values.size < VALUE_CAP) s.values.set(v, 1);
  else s.valueOverflow = true;
}

function mergePath(paths, p, rec, st) {
  let s = paths.get(p);
  if (!s) {
    s = { kinds: new Set(), present: 0, values: new Map(), valueOverflow: false, sizeMin: Infinity, sizeMax: -Infinity, masked: false, reason: '' };
    paths.set(p, s);
  }
  s.present++;
  if (rec.masked) { s.masked = true; s.reason = rec.reason; if (st.maskedPaths.indexOf(p) < 0) st.maskedPaths.push(p); return; }
  if (rec.kind) s.kinds.add(rec.kind);
  if (typeof rec.size === 'number') { s.sizeMin = Math.min(s.sizeMin, rec.size); s.sizeMax = Math.max(s.sizeMax, rec.size); }
  if (rec.value !== undefined) addValue(s, rec.value);
  if (rec.values) for (const v of rec.values) addValue(s, v);
}

function buildIndex(frames) {
  const idx = new Map();
  frames.forEach((f, i) => {
    const key = f.dir + '_' + f.msgId;
    let e = idx.get(key);
    if (!e) { e = { key, dir: f.dir, msgId: f.msgId, name: typeName(f.dir, f.msgId), firstPos: i, frames: [] }; idx.set(key, e); }
    e.frames.push(f);
  });
  return idx;
}

function collectSide(entry, opts) {
  const st = {
    key: entry.key, dir: entry.dir, msgId: entry.msgId, name: entry.name,
    count: entry.frames.length, lenMin: Infinity, lenMax: 0,
    decoded: 0, decodeFail: 0, noSchema: 0, paths: new Map(), maskedPaths: [],
  };
  for (const f of entry.frames) {
    st.lenMin = Math.min(st.lenMin, f.payload.length);
    st.lenMax = Math.max(st.lenMax, f.payload.length);
    const obj = decodePayload(entry.name, f.payload, st);
    if (!obj) continue;
    st.decoded++;
    const inst = new Map();
    flattenInto(obj, '', inst, 0, opts);
    for (const [p, rec] of inst) mergePath(st.paths, p, rec, st);
  }
  if (!Number.isFinite(st.lenMin)) st.lenMin = 0;
  return st;
}

// ---------------- 对拍：键级 ----------------

const familyOf = (k) => (k.startsWith('array') ? 'array' : k);

function considerSentinel(p, ra, rb, a, b, res) {
  // 哨兵 = 官服在窗口内所有实例上取值完全恒定的标量字段（含 -1/0/''/false）。
  // 例：S2C_631 的 myRank/myScore/maxRank 在官服 200 条榜单上恒 -1，自服若给了 0 或正数，
  // 客户端拿它去算名次就会算出「第 0 名」这种鬼东西——这是比字段缺失更隐蔽的错。
  if (p.endsWith('[]')) return;
  if (ra.kinds.size !== 1) return;
  const k = [...ra.kinds][0];
  if (k === 'object' || k.startsWith('array') || k === 'null' || k === 'undefined') return;
  if (ra.present !== a.decoded) return;
  if (ra.values.size !== 1) return;
  const expected = [...ra.values.keys()][0];
  if (a.decoded < 2) {
    // 官服窗口里只有 1 条实例时「恒定」是伪恒定，只记为弱哨兵（P2），不当 P1 报。
    (res.sentinelWeak = res.sentinelWeak || []).push({ path: p, expected });
    return;
  }
  const same = rb.values.get(expected) || 0;
  const violations = rb.present - same;
  if (violations > 0) {
    res.sentinelViolations.push({
      path: p, expected, violations, oursPresent: rb.present,
      oursSample: [...rb.values.keys()].slice(0, 4),
      overflow: rb.valueOverflow,
    });
  }
}

function compareShared(a, b, res, push, opts) {
  if (a.count !== b.count) {
    push('P2', 'count-diff', '官服 ' + a.count + ' 帧 / 自服 ' + b.count + ' 帧（比值 ' + (b.count / a.count).toFixed(2) + '）');
  }
  // 「表里没这个名字」和「有名字但解不开」要分开：
  //   有 schema 却 decode 抛错 = 自服发的东西和 proto 对不上（真 P1）；
  //   压根没有 msgId→名字映射 = 我们的 msgmap 没覆盖（P2，先补表再谈对错），否则一堆
  //   C2S 无体请求会因为 msgmap 缺 req 名而假报 P1。
  if (b.decodeFail > 0) push('P1', 'decode-fail', '自服解包失败 ' + b.decodeFail + ' 帧（' + (b.name || '?') + '）');
  if (b.noSchema > 0) push('P2', 'no-schema', '自服 ' + b.noSchema + ' 帧的 msgId 在 msgmap 里没有名字（先补表）');
  if (a.decodeFail > 0 || a.noSchema > 0) {
    push('P2', 'official-decode-fail', '官服解包失败 ' + a.decodeFail + ' / 缺 schema ' + a.noSchema + '（先补 proto 表，否则这条比不出来）');
  }
  if (!a.decoded || !b.decoded) {
    // 有一侧一条都解不出来，字段级差异没有意义（会全量报缺失），只保留上面的解包问题。
    for (const [p, ra] of a.paths) if (ra.masked) res.maskedFields.push(p);
    return;
  }
  for (const [p, ra] of a.paths) {
    if (ra.masked) { res.maskedFields.push(p); continue; }
    const rb = b.paths.get(p);
    if (!rb) { res.missingFields.push(p); continue; }
    if (rb.masked) { res.maskedFields.push(p); continue; }
    const fa = [...ra.kinds].map(familyOf).sort().join('|');
    const fb = [...rb.kinds].map(familyOf).sort().join('|');
    if (fa !== fb) res.typeMismatch.push({ path: p, official: fa, ours: fb });
    if (Number.isFinite(ra.sizeMin) && Number.isFinite(rb.sizeMin) && (ra.sizeMin !== rb.sizeMin || ra.sizeMax !== rb.sizeMax)) {
      res.arraySizeDiff.push({ path: p, official: [ra.sizeMin, ra.sizeMax], ours: [rb.sizeMin, rb.sizeMax] });
    }
    considerSentinel(p, ra, rb, a, b, res);
  }
  for (const [p, rb] of b.paths) {
    if (rb.masked) continue;
    if (!a.paths.has(p)) res.extraFields.push(p);
  }
  if (res.missingFields.length) push('P1', 'missing-fields', '自服缺 ' + res.missingFields.length + ' 个字段: ' + head(res.missingFields, 12));
  if (res.extraFields.length) push('P2', 'extra-fields', '自服多 ' + res.extraFields.length + ' 个字段: ' + head(res.extraFields, 12));
  if (res.typeMismatch.length) push('P1', 'type-mismatch', '类型不匹配 ' + res.typeMismatch.length + ' 处: ' + head(res.typeMismatch.map((x) => x.path + '(' + x.official + '→' + x.ours + ')'), 8));
  if (res.arraySizeDiff.length) push('P2', 'array-size-diff', '数组长度差异 ' + res.arraySizeDiff.length + ' 处: ' + head(res.arraySizeDiff.map((x) => x.path + '(' + x.official.join('..') + '→' + x.ours.join('..') + ')'), 8));
  if (res.sentinelViolations.length) {
    push('P1', 'sentinel-violation', '哨兵违例 ' + res.sentinelViolations.length + ' 处: ' + head(res.sentinelViolations.map((x) => x.path + '≠' + x.expected), 8));
  }
  if (res.sentinelWeak && res.sentinelWeak.length) {
    push('P2', 'sentinel-weak', '弱哨兵（官服只有 1 条实例）' + res.sentinelWeak.length + ' 处: ' + head(res.sentinelWeak.map((x) => x.path + '=' + x.expected), 6));
  }
}

function diffKey(a, b, opts) {
  const base = a || b;
  const maskedMsg = base.dir === 'S2C' && opts.maskMsg.has(String(base.msgId));
  const issues = [];
  const push = (sev, kind, detail) => issues.push({ severity: maskedMsg ? 'ignore' : sev, kind, detail });
  const res = {
    key: base.key, dir: base.dir, msgId: base.msgId, name: (a && a.name) || (b && b.name) || '',
    official: a ? { count: a.count, len: [a.lenMin, a.lenMax], decoded: a.decoded, decodeFail: a.decodeFail, noSchema: a.noSchema } : null,
    ours: b ? { count: b.count, len: [b.lenMin, b.lenMax], decoded: b.decoded, decodeFail: b.decodeFail, noSchema: b.noSchema } : null,
    ratio: a && b && a.count ? Number((b.count / a.count).toFixed(2)) : null,
    maskedMsg, severity: 'ok',
    missingFields: [], extraFields: [], typeMismatch: [], sentinelViolations: [], arraySizeDiff: [], maskedFields: [],
    issues,
  };
  if (!a && b) {
    push('P2', 'extra-message', '官服 0 帧 / 自服 ' + b.count + ' 帧（官服这个窗口根本不发，自服多发）');
  } else if (a && !b) {
    // 客户端请求（C2S）缺失不算服务端协议问题：只说明自服客户端没做这个功能 / 没走这条分支，
    // 或者官服玩家点了自服测试号没点的入口。降到 P2，否则登录窗口里几十条 C2S 缺失会把 P1 淹掉。
    const crit = a.dir === 'S2C' && opts.critical.has(String(a.msgId));
    if (a.dir === 'C2S') {
      push('P2', 'absent-request', '官服客户端发了 ' + a.count + ' 帧 / 自服 0 帧（自服客户端少做功能或未走该入口，不是服务端必答）');
    } else {
      push(crit ? 'P0' : 'P1', 'absent', '官服 ' + a.count + ' 帧 / 自服 0 帧' + (crit ? '（P0 名单：客户端裸读）' : ''));
    }
  } else if (a && b) {
    compareShared(a, b, res, push, opts);
  }
  res.severity = issues.reduce((s, it) => (KIND_RANK[it.severity] < KIND_RANK[s] ? it.severity : s), 'ok');
  return res;
}

// ---------------- 对拍：包序骨架 ----------------

// 骨架默认只收 S2C 业务帧：包序回答的是「服务端按什么顺序推什么」，而 C2S 请求序列取决于
// 玩家点了什么（官服玩家点面板 vs 自服脚本只登录），全收进来骨架一半是噪声（实测登录窗口
// 官服 131 键里 60+ 是 C2S）。心跳 5 号也排掉：3s 一次，跟包序无关。要全收用 --skeleton-all。
function skeletonOf(idx, opts) {
  const out = [];
  for (const e of [...idx.values()].sort((x, y) => x.firstPos - y.firstPos)) {
    if (!opts.skeletonAll && (e.dir !== 'S2C' || KEEPALIVE.has(e.msgId))) continue;
    out.push(e.key);
  }
  return out;
}

// 最长公共子序列（窗口骨架 ~50-200 个 key，O(n*m) 的 DP 完全够用，不用引第三方）。
function lcsPairs(a, b) {
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { pairs.push(a[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

function sevOfMissingKey(key, opts) {
  const [dir, id] = key.split('_');
  if (dir === 'S2C' && opts.maskMsg.has(String(id))) return 'ignore';
  if (dir === 'S2C' && opts.critical.has(String(id))) return 'P0';
  return 'P1';
}

function buildSkeleton(offIdx, oursIdx, opts) {
  const A = skeletonOf(offIdx, opts);
  const B = skeletonOf(oursIdx, opts);
  const pairs = lcsPairs(A, B);
  const matched = new Set(pairs);
  const offPos = new Map(A.map((k, i) => [k, i]));
  const oursPos = new Map(B.map((k, i) => [k, i]));
  // missing / extra 只记「对面压根没有这个键」的；两边都有但 LCS 没配上的是 orderBreak，别重复记。
  const missing = A.filter((k) => !matched.has(k) && !oursPos.has(k)).map((k) => ({ key: k, severity: sevOfMissingKey(k, opts) }));
  const extra = B.filter((k) => !matched.has(k) && !offPos.has(k)).map((k) => ({
    key: k,
    severity: (() => { const [dir, id] = k.split('_'); return dir === 'S2C' && opts.maskMsg.has(String(id)) ? 'ignore' : 'P2'; })(),
  }));
  const orderBreak = A.filter((k) => oursPos.has(k) && !matched.has(k)).map((k) => ({
    key: k, officialPos: offPos.get(k), oursPos: oursPos.get(k), severity: 'P1',
  }));
  return {
    official: A, ours: B, lcsLength: pairs.length,
    lcs: pairs, missing, extra, orderBreak,
    officialCount: A.length, oursCount: B.length,
  };
}

// ---------------- 汇总 ----------------

function pickAutoOursSegment(ours) {
  let best = 1;
  let bestN = -1;
  for (const s of ours.segments) if (s.frames.length > bestN) { bestN = s.frames.length; best = s.index; }
  return best;
}

function segBrief(s) {
  return {
    index: s.index, frames: s.frames.length, c2s: s.c2s, s2c: s.s2c,
    t0: s.t0, t1: s.t1, durMs: s.durMs,
    firstMsg: s.frames.length ? s.frames[0].dir + '_' + s.frames[0].msgId : '',
  };
}

function analyze(opts) {
  const off = opts.official;
  const ours = opts.ours;
  if (!off.segments.length) throw new Error('官服帧文件里没有找到任何连接段（判据：C2S + seq===1）');
  if (!ours.segments.length) throw new Error('自服日志里没有找到任何连接段（判据：c2s + LoginAuthReq）');
  const segNo = opts.segment;
  if (segNo < 1 || segNo > off.segments.length) throw new Error('--segment ' + segNo + ' 超出范围：官服共 ' + off.segments.length + ' 段');
  const oursNo = opts.oursSegment === 'auto' ? pickAutoOursSegment(ours) : opts.oursSegment;
  if (oursNo < 1 || oursNo > ours.segments.length) throw new Error('--ours-segment ' + oursNo + ' 超出范围：自服共 ' + ours.segments.length + ' 段');

  const offSeg = off.segments[segNo - 1];
  const oursSeg = ours.segments[oursNo - 1];
  const offWin = sliceWindow(offSeg.frames, opts.window);
  const oursWin = sliceWindow(oursSeg.frames, opts.window);
  const offFrames = offSeg.frames.slice(offWin.from, offWin.to + 1);
  const oursFrames = oursSeg.frames.slice(oursWin.from, oursWin.to + 1);

  const offIdx = buildIndex(offFrames);
  const oursIdx = buildIndex(oursFrames);
  const offStats = new Map();
  const oursStats = new Map();
  for (const e of offIdx.values()) offStats.set(e.key, collectSide(e, opts));
  for (const e of oursIdx.values()) oursStats.set(e.key, collectSide(e, opts));

  const keys = [];
  for (const key of new Set([...offStats.keys(), ...oursStats.keys()])) {
    keys.push(diffKey(offStats.get(key), oursStats.get(key), opts));
  }
  keys.sort((x, y) => KIND_RANK[x.severity] - KIND_RANK[y.severity]
    || ((y.official ? y.official.count : 0) + (y.ours ? y.ours.count : 0)) - ((x.official ? x.official.count : 0) + (x.ours ? x.ours.count : 0))
    || x.key.localeCompare(y.key));

  const skeleton = buildSkeleton(offIdx, oursIdx, opts);

  const summary = { P0: [], P1: [], P2: [], ignore: [], ok: [] };
  for (const k of keys) summary[k.severity].push(k.key);

  return {
    tool: 'proto-diff',
    generatedAt: new Date().toISOString(),
    table: opts.table,
    window: opts.window,
    official: {
      file: off.file,
      segments: off.segments.map(segBrief),
      chosen: segNo,
      dropped: { orphanBeforeFirstSegment: off.orphan, nonBusiness: off.nonBiz, badLine: off.badLine, duplicateSeq: off.dupSeq },
      window: { from: offWin.from, to: offWin.to, frames: offFrames.length, note: offWin.note,
        t0: offSeg.t0, spanMs: offFrames.length ? (offFrames[offFrames.length - 1].ms - offFrames[0].ms) : 0 },
    },
    ours: {
      file: ours.file,
      segments: ours.segments.map(segBrief),
      chosen: oursNo,
      dropped: { skippedLines: ours.skipped, noHex: ours.noHex },
      window: { from: oursWin.from, to: oursWin.to, frames: oursFrames.length, note: oursWin.note,
        t0: oursSeg.t0, spanMs: oursFrames.length ? (oursFrames[oursFrames.length - 1].ms - oursFrames[0].ms) : 0 },
    },
    masks: {
      fields: [...opts.maskFields],
      idFields: [...opts.maskIdFields],
      msgIds: [...opts.maskMsg],
      officialMaskedPaths: [...offStats.values()].reduce((n, s) => n + s.maskedPaths.length, 0),
      oursMaskedPaths: [...oursStats.values()].reduce((n, s) => n + s.maskedPaths.length, 0),
    },
    summary,
    keys,
    skeleton,
  };
}

// ---------------- 渲染 ----------------

const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); };
const padL = (s, n) => { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; };
const fmtDur = (ms) => {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const s = ms / 1000;
  if (s < 120) return s.toFixed(1) + 's';
  const m = Math.floor(s / 60);
  return m + 'm' + Math.round(s - m * 60) + 's';
};
const fmtClock = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '-');

function verdict(report) {
  const s = report.summary;
  if (s.P0.length) return 'P0 ' + s.P0.length + ' 条（官服发、自服整条没发，客户端裸读会崩/空）→ 先补 P0，再谈字段';
  if (s.P1.length) return '无 P0；P1 ' + s.P1.length + ' 条（字段缺失/类型/哨兵）→ 字段级对齐';
  if (s.P2.length) return '无 P0/P1；仅剩 P2 ' + s.P2.length + ' 条计数或冗余差异';
  return '窗口内完全一致';
}

function renderReport(report, opts) {
  const maxList = opts.maxList || 10;
  const L = [];
  L.push('proto-diff  表=' + report.table + '  窗口=' + report.window);
  L.push('');
  L.push('官服 ' + report.official.file);
  for (const s of report.official.segments) {
    L.push('  段 ' + s.index + '  ' + fmtClock(s.t0) + '  ' + pad(fmtDur(s.durMs), 8) + s.frames + ' 帧 (c2s ' + s.c2s + ' / s2c ' + s.s2c + ')  首帧 ' + s.firstMsg);
  }
  const od = report.official.dropped;
  L.push('  选中段 ' + report.official.chosen + '；丢弃 段前孤儿 ' + od.orphanBeforeFirstSegment + ' / 非业务 ' + od.nonBusiness + ' / 坏行 ' + od.badLine + ' / 重复seq ' + od.duplicateSeq);
  const ow = report.official.window;
  L.push('  窗口 ' + report.window + '：帧 ' + ow.from + '..' + ow.to + '（' + ow.frames + ' 帧，' + fmtDur(ow.spanMs) + '）  ' + ow.note);
  L.push('');
  L.push('自服 ' + report.ours.file);
  for (const s of report.ours.segments) {
    L.push('  段 ' + s.index + '  ' + pad(fmtDur(s.durMs), 8) + s.frames + ' 帧 (c2s ' + s.c2s + ' / s2c ' + s.s2c + ')');
  }
  const ud = report.ours.dropped;
  L.push('  选中段 ' + report.ours.chosen + (opts.oursSegment === 'auto' ? '（auto=帧数最多）' : '') + '；丢弃 跳行 ' + ud.skippedLines + ' / 无hex ' + ud.noHex);
  const uw = report.ours.window;
  L.push('  窗口 ' + report.window + '：帧 ' + uw.from + '..' + uw.to + '（' + uw.frames + ' 帧，' + fmtDur(uw.spanMs) + '）  ' + uw.note);

  const sum = report.summary;
  L.push('');
  L.push('按消息号对拍（' + report.keys.length + ' 个键：P0 ' + sum.P0.length + ' / P1 ' + sum.P1.length + ' / P2 ' + sum.P2.length + ' / ignore ' + sum.ignore.length + ' / ok ' + sum.ok.length + '）');
  // 表头用 ASCII：中文是双宽字符，pad 按码点算会把列挤歪。
  L.push('  ' + pad('SEV', 7) + pad('KEY', 12) + padL('OFF', 6) + padL('OUR', 6) + padL('RATIO', 7) + ' 结论');
  let quietShown = 0;
  for (const k of report.keys) {
    const quiet = k.severity === 'ok' || k.severity === 'ignore';
    if (quiet) {
      if (quietShown >= maxList) continue;
      quietShown++;
    }
    const on = k.official ? k.official.count : 0;
    const mn = k.ours ? k.ours.count : 0;
    const first = k.issues[0];
    L.push('  ' + pad(k.severity, 7) + pad(k.key, 12) + padL(on, 6) + padL(mn, 6) + padL(k.ratio === null ? '-' : k.ratio.toFixed(2), 7) + ' ' +
      (first ? first.kind + ': ' + first.detail : '无差异'));
    for (const it of k.issues.slice(1, 8)) L.push('      · ' + it.kind + ': ' + it.detail);
  }
  const quietTotal = report.keys.filter((k) => k.severity === 'ok' || k.severity === 'ignore').length;
  if (quietTotal > quietShown) L.push('  …另有 ' + (quietTotal - quietShown) + ' 条 ok/ignore 未列出（--max-list 调大可见）');

  const sk = report.skeleton;
  L.push('');
  L.push('包序骨架（窗口内按消息号首次出现顺序压成骨架，再与自服骨架做 LCS）');
  L.push('  官服 ' + sk.officialCount + ' 键 / 自服 ' + sk.oursCount + ' 键 / LCS ' + sk.lcsLength);
  const skList = (arr) => arr.slice(0, maxList).map((x) => x.severity + ' ' + x.key).join(', ') + (arr.length > maxList ? ' …(+' + (arr.length - maxList) + ')' : '');
  L.push('  missing(' + sk.missing.length + '): ' + (sk.missing.length ? skList(sk.missing) : '无'));
  L.push('  extra(' + sk.extra.length + '): ' + (sk.extra.length ? skList(sk.extra) : '无'));
  L.push('  orderBreak(' + sk.orderBreak.length + '): ' + (sk.orderBreak.length
    ? sk.orderBreak.slice(0, maxList).map((x) => x.key + '(官服#' + x.officialPos + '→自服#' + x.oursPos + ')').join(', ')
    : '无'));
  L.push('');
  L.push('结论: ' + verdict(report));
  return L.join('\n');
}

// ---------------- 主流程 ----------------

const WINDOWS = ['login', 'transfer', 'relogin', 'all'];

function buildOpts() {
  if (flag('help')) { console.log(HELP); process.exit(0); }
  const officialFile = argOf('official');
  const oursFile = argOf('ours');
  if (!officialFile || !oursFile) {
    console.error('缺 --official 或 --ours\n\n' + HELP);
    process.exit(2);
  }
  const table = argOf('table', 'hot');
  const window = argOf('window', 'login');
  if (WINDOWS.indexOf(window) < 0) {
    console.error('--window 只能是 ' + WINDOWS.join('|') + '，收到: ' + window);
    process.exit(2);
  }
  const noMask = flag('no-default-mask');
  // 屏蔽三层都受 --no-default-mask 控制，便于排查「屏蔽是否把真差异吃掉了」。
  const maskFields = new Set(noMask ? [] : DEFAULT_MASK_FIELDS);
  const maskIdFields = new Set(noMask ? [] : DEFAULT_MASK_ID_FIELDS);
  const maskMsg = new Set(noMask ? [] : DEFAULT_MASK_MSG);
  for (const f of listArg('mask')) { maskFields.add(f); maskIdFields.add(f); }
  for (const m of listArg('mask-msg')) maskMsg.add(String(parseInt(m, 10)));
  const criticalArg = listArg('critical');
  const critical = new Set(criticalArg.length ? criticalArg.map((x) => String(parseInt(x, 10))) : DEFAULT_CRITICAL);
  const oursSegRaw = argOf('ours-segment', 'auto');
  return {
    officialFile, oursFile, table, window,
    segment: intArg('segment', 1),
    oursSegment: oursSegRaw === 'auto' ? 'auto' : intArg('ours-segment', 1),
    maskFields, maskIdFields, maskMsg, critical,
    skeletonAll: flag('skeleton-all'),
    out: argOf('out', ''),
    maxList: intArg('max-list', 10),
  };
}

function reportFor(opts) {
  const official = loadOfficial(opts.officialFile);
  const ours = loadOurs(opts.oursFile);
  const report = analyze({ ...opts, official, ours });
  report.argv = process.argv.slice(2);
  return report;
}

// ---------------- 离线自检（--unit） ----------------

// 夹具目录固定为 /workspace/.tmp/（vol2，463G）；/tmp 在 overlay 根层，写大一点就顶到宿主 /vol1。
const UNIT_DIR = '/workspace/.tmp/protodiff/unit';

function encHex(typeNameStr, obj) {
  return Buffer.from(ROOT.lookupType(typeNameStr).encode(obj || {}).finish()).toString('hex');
}

// 按实测帧头造帧：S2C 14B（s=总长-4）、C2S 8B（s=总长-2），type 恒 3（业务帧）。
function frameHex(dir, msgId, payloadHex) {
  const p = Buffer.from(payloadHex || '', 'hex');
  if (dir === 'S2C') {
    const b = Buffer.alloc(14 + p.length);
    b.writeInt32LE(b.length - 4, 0);
    b.writeUInt16LE(3, 4);
    b.writeUInt16LE(msgId, 6);
    b.writeUInt16LE(0, 8);
    b.writeInt32LE(0, 10);
    p.copy(b, 14);
    return b.toString('hex');
  }
  const b = Buffer.alloc(8 + p.length);
  b.writeUInt16LE(b.length - 2, 0);
  b.writeUInt16LE(3, 2);
  b.writeUInt16LE(msgId, 4);
  b.writeUInt16LE(0, 6);
  p.copy(b, 8);
  return b.toString('hex');
}

const UNIT_BASE = Date.UTC(2026, 10, 24, 3, 49, 2);

function writeUnitFrames(file, segments) {
  const lines = [];
  segments.forEach((frames, si) => {
    frames.forEach((f, i) => {
      lines.push(JSON.stringify({
        dir: f.dir, seq: i + 1, ms: UNIT_BASE + si * 3600000 + (f.at === undefined ? i * 100 : f.at),
        hex: frameHex(f.dir, f.msgId, f.payload),
      }));
    });
  });
  writeFileSync(file, lines.join('\n') + '\n');
}

function writeUnitTraffic(file, frames) {
  // 自服 TRAFFIC_LOG 的 hex 是纯 payload（无帧头），与 loadOurs 的口径一致。
  const lines = frames.map((f, i) => JSON.stringify({
    t: new Date(UNIT_BASE + i * 100).toISOString(),
    kind: f.dir.toLowerCase(), msgId: f.msgId, uuid: 0, code: 0,
    name: typeName(f.dir, f.msgId), hex: f.payload,
  }));
  writeFileSync(file, lines.join('\n') + '\n');
}

function buildUnitFixtures() {
  mkdirSync(UNIT_DIR, { recursive: true });
  const auth = (acc) => encHex('LoginAuthReq', { accId: acc, ver: 'unit' });
  const map201 = (dir, withDir) => encHex('MapChangeRes', withDir ? { mapId: 'm1003', x: 1, y: 2, dir: 3 } : { mapId: 'm1003', x: 1, y: 2 });
  const arena = (myRank) => encHex('ArenaRankInfo', {
    arenaRankPlayer: [
      { id: 'M631382', name: '甲', lv: 30, fight: 1200, score: 90, isRobot: 0, rank: 1, vocation: 2, serverId: 's1' },
      { id: 'M631383', name: '乙', lv: 29, fight: 1100, score: 80, isRobot: 1, rank: 2, vocation: 1, serverId: 's1' },
    ],
    myRank, myScore: myRank, maxRank: -1,
  });

  // 官服：3 段（第 1 段 2 帧、第 2 段 12 帧、第 3 段 1 帧），验证分段与 --segment 选择。
  const offSegs = [
    [
      { dir: 'C2S', msgId: 1, payload: auth('u1') },
      { dir: 'S2C', msgId: 201, payload: map201('S2C', true) },
    ],
    [
      { dir: 'C2S', msgId: 1, payload: auth('u2'), at: 0 },
      { dir: 'S2C', msgId: 201, payload: map201('S2C', true), at: 100 },
      { dir: 'S2C', msgId: 631, payload: arena(-1), at: 200 },
      { dir: 'S2C', msgId: 631, payload: arena(-1), at: 300 },
      // 111 在默认屏蔽名单里（技能飘字），官服有、自服没有，必须降成 ignore 而不是 P1。
      { dir: 'S2C', msgId: 111, payload: '', at: 400 },
      { dir: 'S2C', msgId: 16, payload: '', at: 500 },
      { dir: 'S2C', msgId: 49, payload: '', at: 600 },
      { dir: 'S2C', msgId: 8, payload: '', at: 700 },
      { dir: 'C2S', msgId: 3, payload: encHex('IdMsg', { str: 'm1003' }), at: 800 },
      { dir: 'C2S', msgId: 3, payload: encHex('IdMsg', { str: 'm1003' }), at: 900 },
      // 6s 静默后的请求 = 登录爆发边界；紧跟的 S2C 会被窗口右界吸收。
      { dir: 'C2S', msgId: 3, payload: encHex('IdMsg', { str: 'm1003' }), at: 6000 },
      { dir: 'S2C', msgId: 201, payload: map201('S2C', true), at: 6100 },
    ],
    [{ dir: 'C2S', msgId: 1, payload: auth('u3') }],
  ];
  const offFile = join(UNIT_DIR, 'frames.jsonl');
  writeUnitFrames(offFile, offSegs);

  // 自服 A：631 排在 201 之前（骨架 orderBreak）、201 缺 dir（字段缺失）、
  // 631 的 myRank 给 5（哨兵违例，官服恒 -1）、多发一条 1471（extra）。
  const oursA = join(UNIT_DIR, 'traffic-a.jsonl');
  writeUnitTraffic(oursA, [
    { dir: 'C2S', msgId: 1, payload: auth('u2') },
    { dir: 'S2C', msgId: 631, payload: arena(5) },
    { dir: 'S2C', msgId: 631, payload: arena(5) },
    { dir: 'S2C', msgId: 201, payload: map201('S2C', false) },
    { dir: 'S2C', msgId: 1471, payload: encHex('ShoutongRes', { list: [{ id: 'M1001', state: 1 }] }) },
  ]);

  // 自服 B：整条没有 S2C_631（631 在 P0 名单里）→ 必须判 P0。
  const oursB = join(UNIT_DIR, 'traffic-b.jsonl');
  writeUnitTraffic(oursB, [
    { dir: 'C2S', msgId: 1, payload: auth('u2') },
    { dir: 'S2C', msgId: 201, payload: map201('S2C', true) },
  ]);
  return { offFile, oursA, oursB };
}

function unitOpts(oursFile) {
  return {
    officialFile: join(UNIT_DIR, 'frames.jsonl'), oursFile, table: 'hot', window: 'login',
    segment: 2, oursSegment: 1,
    maskFields: new Set(DEFAULT_MASK_FIELDS), maskIdFields: new Set(DEFAULT_MASK_ID_FIELDS),
    maskMsg: new Set(DEFAULT_MASK_MSG), critical: new Set(DEFAULT_CRITICAL),
    skeletonAll: false, out: '', maxList: 10,
  };
}

const keyOf = (rep, key) => rep.keys.find((k) => k.key === key) || null;

function runUnit() {
  initTable('hot');
  const files = buildUnitFixtures();
  const rep = reportFor(unitOpts(files.oursA));
  const checks = [];
  const ck = (name, pass, detail) => checks.push({ name, pass, detail });

  ck(
    '1 分段与登录窗口',
    rep.official.segments.length === 3 && rep.official.window.frames === 12 && /absorb=1/.test(rep.official.window.note),
    '官服段数 ' + rep.official.segments.length + '（应 3）；选段 2 窗口帧 ' + rep.official.window.frames + '（应 12）；note=' + rep.official.window.note,
  );

  const m111 = keyOf(rep, 'S2C_111');
  ck(
    '2 屏蔽名单降级',
    !!m111 && m111.severity === 'ignore' && m111.official && m111.official.count === 1 && !m111.ours,
    'S2C_111 官服 1 帧 / 自服 0 帧 → 级别 ' + (m111 ? m111.severity : 'missing') + '（应 ignore）',
  );

  const m201 = keyOf(rep, 'S2C_201');
  ck(
    '3 缺失字段',
    !!m201 && m201.severity === 'P1' && m201.missingFields.indexOf('dir') >= 0,
    'S2C_201 级别 ' + (m201 ? m201.severity : 'missing') + '；缺字段 [' + (m201 ? m201.missingFields.join(',') : '') + ']（应 P1 且含 dir）',
  );

  const m631 = keyOf(rep, 'S2C_631');
  const sv = m631 ? m631.sentinelViolations.find((x) => x.path === 'myRank') : null;
  ck(
    '4 哨兵违例',
    !!sv && sv.expected === '-1' && sv.violations === 2,
    'S2C_631.myRank 官服恒 ' + (sv ? sv.expected : '?') + '，自服违例 ' + (sv ? sv.violations : '?') + ' 条（应 2）',
  );

  const sk = rep.skeleton;
  const ob = sk.orderBreak.map((x) => x.key);
  const ex = sk.extra.map((x) => x.key);
  ck(
    '5 包序骨架',
    sk.lcsLength === 1 && ob.length === 1 && ob[0] === 'S2C_201' && ex.length === 1 && ex[0] === 'S2C_1471'
      && sk.missing.map((x) => x.key).indexOf('S2C_111') >= 0,
    '骨架(仅S2C) 官服 ' + sk.officialCount + ' 键 / 自服 ' + sk.oursCount + ' 键；LCS ' + sk.lcsLength + '（应 1）；orderBreak [' + ob.join(',') + ']（应只有 S2C_201）；extra [' + ex.join(',') + ']（应只有 S2C_1471）；missing 含 S2C_111',
  );

  // P0 用例：S2C_49（VersionInfo）在默认 P0 名单里，自服 B 整条没有它。
  const repB = reportFor(unitOpts(files.oursB));
  const b49 = keyOf(repB, 'S2C_49');
  const b631 = keyOf(repB, 'S2C_631');
  ck(
    '6 P0 判定',
    !!b49 && b49.severity === 'P0' && b49.issues.some((it) => it.kind === 'absent')
      && !!b631 && b631.severity === 'P1',
    'S2C_49（P0 名单）自服整条无 → ' + (b49 ? b49.severity : 'missing') + '（应 P0）；S2C_631（不在名单）→ ' + (b631 ? b631.severity : 'missing') + '（应 P1）',
  );

  const lines = ['proto-diff --unit（离线自检，夹具: ' + UNIT_DIR + '）'];
  for (const c of checks) lines.push((c.pass ? 'PASS  ' : 'FAIL  ') + c.name + '  ' + c.detail);
  const bad = checks.filter((c) => !c.pass).length;
  lines.push('');
  lines.push((checks.length - bad) + '/' + checks.length + ' PASS' + (bad ? '  ← 有 FAIL' : ''));
  console.log(lines.join('\n'));
  return bad ? 1 : 0;
}

// ---------------- 入口 ----------------

function main() {
  if (flag('unit')) return process.exit(runUnit());
  if (flag('help') || ARGV.length === 0) { console.log(HELP); return; }
  const opts = buildOpts();
  initTable(opts.table);
  const report = reportFor(opts);
  console.log(renderReport(report, opts));
  if (opts.out) {
    mkdirSync(dirname(opts.out), { recursive: true });
    writeFileSync(opts.out, JSON.stringify(report, null, 1));
    console.log('\n明细 JSON: ' + opts.out);
  }
}

try {
  main();
} catch (e) {
  console.error('FAIL: ' + (e && e.message ? e.message : e));
  process.exit(1);
}
