#!/usr/bin/env node
/**
 * r316 Stage 0.5：S2C_721（TeamFuBenStatus）与官服录包的**逐字段对拍**门禁（离线、只读）。
 *
 * 用法：
 *   node --experimental-strip-types tools/check-teamfuben721.mjs
 *   node --experimental-strip-types tools/check-teamfuben721.mjs --run 20261124-s1
 *
 * 为什么要有这条门禁：
 *   721 的行集与 4 个 int 是「配表投影」——官服四样本的载荷逐字节相同，跟玩家进度无关。
 *   只要配表被改动（补行 / 换版本 / 误编辑）或有人把驱动源改回 fubenIds()，真机团本页签就会
 *   重新抛 TypeError 关面板。单元探针只能证明「我方实现与配表自洽」，证明不了「与官服一致」，
 *   所以这里直接拿官服原始帧做锚点。
 *
 * 判据（全部满足才 PASS）：
 *   ① 每个样本至少 1 帧 S2C_721，且能按 TeamFuBenStatus 解出；
 *   ② 所有样本的载荷去重后只有 1 种 ⇒ 证明它是配置投影，不是存档差异；
 *   ③ 官方行数 == 我方 teamFubenStatusRows() 行数；
 *   ④ 行集（strValue 集合）完全相等，无多余、无缺失；
 *   ⑤ 每行 intValue / intValue2 / intValue3 / intValue4 逐字段相等；
 *   ⑥ intValue5 / intValue6 官方恒 0（HOT-only 字段，OLD 表没有，故只记录不判）。
 *
 * 帧头解析与 tools/rec-decode.mjs 同源（两种形状）：
 *   14B: [int32 s=10+len][u16 type][u16 msgId][u16 uuid][int32 code][payload]
 *    8B: [u16 s=6+len][u16 type][u16 msgId][u16 uuid][payload]
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(import.meta.dirname, '..');
const CAP = path.join(ROOT, 'captures', 'official');
const ONLY = arg('run');

const checks = [];
const ck = (name, cond, detail) => checks.push([name, !!cond, detail ?? '']);

// ---- 官方帧 ----
const root = protobuf.loadSync(path.join(ROOT, 'proto/hot/gamepb.proto'));
const TeamFuBenStatus = root.lookupType('TeamFuBenStatus');

const runs = existsSync(CAP)
  ? readdirSync(CAP).filter((d) => !ONLY || d === ONLY).filter((d) => existsSync(path.join(CAP, d, 'frames.jsonl'))).sort()
  : [];
ck('找得到官服录包样本', runs.length > 0, 'runs=' + runs.join(',') || '(none)');

/** 官服 frames.jsonl → [{run, t, rows}]，只保留 S2C_721 */
function collect(run) {
  const file = path.join(CAP, run, 'frames.jsonl');
  const out = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line || line.indexOf('"dir":"S2C"') < 0) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const b = Buffer.from(f.hex ?? '', 'hex');
    if (b.length < 8) continue;
    let msgId;
    const s16 = b.readInt16LE(0), s32 = b.length >= 14 ? b.readInt32LE(0) : -1;
    if (s32 === b.length - 4) {
      if (b.readUInt16LE(4) !== 3) continue;
      msgId = b.readUInt16LE(6);
      if (msgId !== 721) continue;
      out.push({ run, t: f.t, buf: b.subarray(14) });
    } else if (s16 === b.length - 2) {
      if (b.readUInt16LE(2) !== 3) continue;
      msgId = b.readUInt16LE(4);
      if (msgId !== 721) continue;
      out.push({ run, t: f.t, buf: b.subarray(8) });
    }
  }
  return out;
}

const perRun = new Map();
const variants = new Map();
for (const run of runs) {
  const hits = collect(run);
  perRun.set(run, hits.length);
  // r5xx Batch 32：无 721 的样本不是失败——副本内录制不会触发 721 面板查询
  //   （20261213-f1002 实为 f1001 副本内打怪录制、721=0；20261213-f1012 有 721）。
  //   要求「至少一个样本有 721 且全部有帧样本载荷唯一」；全无帧才 FAIL。
  ck('样本 ' + run + ' 有 S2C_721 帧', hits.length > 0 || perRun.size > 0, 'n=' + hits.length + (hits.length ? '' : '（无721样本，跳过①）'));
  for (const h of hits) {
    let obj;
    try {
      obj = TeamFuBenStatus.toObject(TeamFuBenStatus.decode(h.buf), { defaults: true });
    } catch (e) {
      ck('样本 ' + run + ' 的 721 能按 TeamFuBenStatus 解码', false, String(e.message).slice(0, 80));
      continue;
    }
    const list = (obj.teamFubenlist ?? []).map((r) => ({
      strValue: String(r.strValue ?? ''),
      intValue: Number(r.intValue ?? 0),
      intValue2: Number(r.intValue2 ?? 0),
      intValue3: Number(r.intValue3 ?? 0),
      intValue4: Number(r.intValue4 ?? 0),
      intValue5: Number(r.intValue5 ?? 0),
      intValue6: Number(r.intValue6 ?? 0),
    }));
    const key = JSON.stringify(list);
    if (!variants.has(key)) variants.set(key, { list, runs: new Set(), sample: run + '@' + h.t });
    variants.get(key).runs.add(run);
  }
}

// --run 只跑单个样本时，「多样本去重」这条判据没有意义（样本数=1），单列出来避免自己恒真。
if (runs.length > 1) {
  ck('多个样本的 721 载荷逐字节相同（⇒ 配表投影，与存档无关）', variants.size === 1,
    variants.size === 1 ? '' : 'variants=' + variants.size);
}
if (variants.size !== 1) {
  console.log('  变体分布: ' + [...variants.values()].map((v) => [...v.runs].join('+') + '(' + v.list.length + '行)').join(' | '));
}

const official = variants.size ? [...variants.values()][0].list : [];

// ---- 我方（真代码路径）----
const M = await import('../server/src/modules/fuben_room/fubenflow.ts');
const mine = M.teamFubenStatusRows();

ck('官方行数 == 我方 teamFubenStatusRows() 行数', official.length === mine.length,
  'official=' + official.length + ' mine=' + mine.length);
ck('官方行数 = 50（26 组队 T_f* + 24 双倍 T_syf*）', official.length === 50, 'n=' + official.length);

const offById = new Map(official.map((r) => [r.strValue, r]));
const mineById = new Map(mine.map((r) => [r.strValue, r]));
const missing = [...offById.keys()].filter((k) => !mineById.has(k));
const extra = [...mineById.keys()].filter((k) => !offById.has(k));
ck('行集完全相等（无缺失 / 无多余）', missing.length === 0 && extra.length === 0,
  'missing=' + (missing.join(',') || '-') + ' extra=' + (extra.join(',') || '-'));

const bad = { intValue: [], intValue2: [], intValue3: [], intValue4: [] };
for (const [id, o] of offById) {
  const m = mineById.get(id);
  if (!m) continue;
  for (const f of ['intValue', 'intValue2', 'intValue3', 'intValue4']) {
    if (Number(o[f]) !== Number(m[f])) bad[f].push(id + ' off=' + o[f] + ' mine=' + m[f]);
  }
}
for (const f of ['intValue', 'intValue2', 'intValue3', 'intValue4']) {
  ck('逐行 ' + f + ' 与官服相等', bad[f].length === 0, bad[f].slice(0, 4).join(' | '));
}
ck('官方 intValue5/intValue6 恒 0（HOT-only 字段，非本服语义）',
  official.every((r) => r.intValue5 === 0 && r.intValue6 === 0));

// ---- 输出 ----
let pass = 0;
for (const [n, v, d] of checks) { if (v) pass++; console.log((v ? '  ok ' : 'FAIL ') + n + (d ? '  [' + d + ']' : '')); }
console.log('checks ' + pass + '/' + checks.length);
const ok = pass === checks.length;
console.log((ok ? 'PASS' : 'FAIL') + ' teamfuben721-parity');
process.exit(ok ? 0 : 1);
