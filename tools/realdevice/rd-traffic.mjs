#!/usr/bin/env node
// TRAFFIC_LOG 查询助手：服务端 JSONL 每行形如 {t,kind:'c2s'|'s2c',msgId,uuid,code,name,hex,data}。
//
// 用法：
//   node tools/realdevice/rd-traffic.mjs count <file>                     输出总行数（用于取基线）
//   node tools/realdevice/rd-traffic.mjs since <file> <lineOffset> [--kind c2s] [--msg <id>] [--json]
//       自某一行之后新增的帧；默认 c2s。列出 msgId 去重集合与条数。
//   node tools/realdevice/rd-traffic.mjs find <file> --msg <id> [--kind s2c] [--limit 5] [--json]
//       取最近 N 条指定号的帧（打印 code/data 摘要）。
import { readFileSync } from 'node:fs';

function readLines(file) {
  const txt = readFileSync(file, 'utf8');
  return txt.split(/\r?\n/).filter((l) => l.trim().length > 0);
}

function parse(line) {
  try { return JSON.parse(line); } catch { return null; }
}

function brief(f) {
  const d = f && f.data !== undefined ? JSON.stringify(f.data) : '';
  return ['kind=' + f.kind, 'msg=' + f.msgId, 'code=' + (f.code ?? ''), 'uuid=' + (f.uuid ?? ''), d.slice(0, 220)].join(' ');
}

const argv = process.argv.slice(2);
const cmd = argv[0];
const file = argv[1];
const flags = {};
for (let i = 2; i < argv.length; i++) if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
const asJson = !!flags.json;

if (cmd === 'count') {
  console.log(readLines(file).length);
  process.exit(0);
}

if (cmd === 'since') {
  const off = Number(argv[2] || 0) || 0;
  const kind = flags.kind || 'c2s';
  const wantMsg = flags.msg ? Number(flags.msg) : null;
  const lines = readLines(file).slice(off);
  const frames = lines.map(parse).filter((f) => f && f.kind === kind && (wantMsg === null || Number(f.msgId) === wantMsg));
  const ids = [...new Set(frames.map((f) => Number(f.msgId)))].sort((a, b) => a - b);
  if (asJson) console.log(JSON.stringify({ offset: off, kind, count: frames.length, ids, frames: frames.slice(0, 40) }));
  else console.log('RD_TRAFFIC since=' + off + ' kind=' + kind + ' count=' + frames.length + ' ids=' + ids.join(','));
  process.exit(frames.length > 0 ? 0 : 1);
}

if (cmd === 'find') {
  const wantMsg = flags.msg ? Number(flags.msg) : null;
  const kind = flags.kind || 's2c';
  const limit = Number(flags.limit || 5);
  const frames = readLines(file).map(parse).filter((f) => f && f.kind === kind && (wantMsg === null || Number(f.msgId) === wantMsg));
  const tail = frames.slice(-limit);
  if (asJson) console.log(JSON.stringify({ kind, msg: wantMsg, total: frames.length, frames: tail }));
  else { console.log('RD_TRAFFIC find kind=' + kind + ' msg=' + wantMsg + ' total=' + frames.length); for (const f of tail) console.log('  ' + brief(f)); }
  process.exit(frames.length > 0 ? 0 : 1);
}

console.log('usage: rd-traffic.mjs count|since|find <file> [...]');
process.exit(2);