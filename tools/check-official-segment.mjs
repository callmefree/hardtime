// r318 Stage 1：官服回放「行窗口 → 连接段」完整性门禁（离线，不需要起服，不碰设备）。
//
// 为什么需要：replay-official.mjs 是按 frames.jsonl 的**行区间**灌 C2S 的。四个官方样本都是多次录制
//   拼接而成（20261123-1902 有 13 处时间戳整体回退，最大 39min；1920-relogin 同一行窗口横跨 11 条连接），
//   窗口一旦跨段，就是把两条不同连接的帧灌进同一个会话 —— 钉位/怪物态/回包顺序全对不上，
//   parity 出来的数字既不能证明对也不能证明错（r313 Stage 4 判 49/404 触发条件时踩过这个坑）。
//   分段器 tools/segment-official.mjs（r314 Stage 0）能给出「行窗口落在哪几段」，但 r314~r317 只把它
//   当一次性取证脚本用，从没接进回放/门禁。本门禁把它接上，并把策略写进 profile 单一真源。
//
// 判据（每个 profile）：
//   ① 窗口内每一行都能归属到连接段（missing=0；重复落盘行按帧键反查，不算缺）；
//   ② single：段数必须 = 1；
//      multi ：段数必须 ≥ 2，且等于 profile.expectedSegments（夹具冻结 —— 样本被改写/换样本就先红在这里）。
//
// 用法：
//   node tools/check-official-segment.mjs                 # 四个 profile 全查，全绿打印 OFFICIAL_SEGMENT_GREEN
//   node tools/check-official-segment.mjs --profile 1902  # 只查一个（run-official-replay-e2e.sh 起服前自检）
// 退出码：0 = 全绿，1 = 有 profile 不合规（缺样本也算红）。

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };

const PROFILES = JSON.parse(readFileSync(join(ROOT, 'tools/official-replay-profiles.json'), 'utf8')).profiles;
const only = arg('profile');
const keys = only ? [only] : Object.keys(PROFILES);
if (only && !PROFILES[only]) { console.error(`未知 profile: ${only}（可选 ${Object.keys(PROFILES).join('|')}）`); process.exit(2); }
// 单 profile 模式允许用 --cap/--from/--to 覆盖实际窗口（run-official-replay-e2e.sh 的 REPLAY_* 覆盖要能自检），
// 覆盖后不再比对 expectedSegments（那是针对 profile 冻结窗口的值，不是针对任意窗口）。
const OVERRIDE = { cap: arg('cap'), from: arg('from'), to: arg('to') };
const overridden = ONLY_OVERRIDDEN();
function ONLY_OVERRIDDEN() { return !!(OVERRIDE.cap || OVERRIDE.from || OVERRIDE.to); }

let pass = 0; const fails = [];
for (const key of keys) {
  const p = { ...PROFILES[key] };
  if (overridden) {
    if (OVERRIDE.cap) p.cap = OVERRIDE.cap;
    if (OVERRIDE.from) p.from = Number(OVERRIDE.from);
    if (OVERRIDE.to) p.to = Number(OVERRIDE.to);
    delete p.expectedSegments;
  }
  const fail = (why) => { fails.push(`${key}: ${why}`); console.log(`FAIL segment/${key} ${why}`); };
  if (!existsSync(join(ROOT, p.cap))) { fail(`官方实录缺失 ${p.cap}（captures/official/ 在 .gitignore 里，换机需重录或从备份取）`); continue; }

  let out;
  try {
    out = execFileSync(process.execPath, [join(ROOT, 'tools/segment-official.mjs'), '--in', p.cap, '--window', `${p.from}-${p.to}`], { cwd: ROOT, encoding: 'utf8' });
  } catch (e) {
    fail(`segment-official 执行失败: ${(e.stdout || '') + (e.stderr || '')}`.trim().slice(0, 300));
    continue;
  }
  const line = out.split('\n').find((l) => l.startsWith('SEGMENT_WINDOW_OK') || l.startsWith('SEGMENT_WINDOW_SPLIT'));
  if (!line) { fail(`segment-official 无可解析输出: ${out.slice(0, 200)}`); continue; }
  // segments=#2(..) #3(..) ... / segment=#12(..)：数 #N 出现次数（每段只出现一次）
  const segPart = /segments?=([\s\S]*?)(?: missing=|$)/.exec(line)?.[1] ?? '';
  const segCount = (segPart.match(/#\d+/g) ?? []).length;
  const missing = Number(/missing=(\d+)/.exec(line)?.[1] ?? 0);

  if (missing > 0) { fail(`窗口内有 ${missing} 行归属不到任何连接段（frames.jsonl 被截断/改写？）`); continue; }
  if (segCount === 0) { fail(`窗口 ${p.from}..${p.to} 内无帧`); continue; }

  const mode = p.windowCheck ?? 'single';
  if (mode === 'single' && segCount !== 1) {
    fail(`windowCheck=single 但窗口跨 ${segCount} 段 —— 先修正 ${key} 的 from/to，或把 windowCheck 改成 multi 并说明理由`);
    continue;
  }
  if (mode === 'multi') {
    if (segCount < 2) { fail(`windowCheck=multi 但窗口只落在 1 段（多连接样本的窗口被缩小了？）`); continue; }
    if (p.expectedSegments && segCount !== p.expectedSegments) {
      fail(`窗口段数 ${segCount} != expectedSegments ${p.expectedSegments}（夹具冻结值；样本被替换/编辑就要更新 profile 并复核回放结论）`);
      continue;
    }
  }
  pass++;
  console.log(`OK   segment/${key} window=${p.from}..${p.to} segs=${segCount} mode=${mode} ${line.replace(/^SEGMENT_WINDOW_(OK|SPLIT) /, '')}`);
}

if (fails.length) {
  console.log(`OFFICIAL_SEGMENT_FAIL pass=${pass} fail=${fails.length}`);
  process.exit(1);
}
console.log(`OFFICIAL_SEGMENT_GREEN pass=${pass} fail=0`);
