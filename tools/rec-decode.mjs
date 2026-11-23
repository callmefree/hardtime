#!/usr/bin/env node
// 官服录制帧解码器：把 rec-official.mjs 的 frames.jsonl（含客户端 14 字节帧头）
// 还原成 analyze-official.mjs 认得的格式 {t,ms,dir,msgId,name,code,hex}。
//
// 帧头（client-hot/SocketManager.ts onMessage）：
//   [0..3] int32LE  s = 10 + payload_len
//   [4..5] uint16LE type（3=protobuf 5=心跳 等）
//   [6..7] uint16LE msgId
//   [8..9] uint16LE uuid
//   [10..13] int32LE code
//   [14..] payload（protobuf）
//
// 用法: node tools/rec-decode.mjs --in captures/official/<run>/frames.jsonl //        [--out <run>/frames-decoded.jsonl] [--table hot] [--stats]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('in');
if (!IN) { console.error('need --in <frames.jsonl>'); process.exit(2); }
const OUT = arg('out', path.join(path.dirname(IN), 'frames-decoded.jsonl'));
const TABLE = arg('table', 'hot');
const dirProto = TABLE === 'hot' ? 'proto/hot' : 'proto';
const root = protobuf.loadSync(dirProto + '/gamepb.proto');
const msgmap = JSON.parse(readFileSync(dirProto + '/msgmap.json', 'utf8'));

const lines = readFileSync(IN, 'utf8').split('\n').filter(Boolean);
const rows = [];
const ids = new Map(), codes = new Map(), types = new Map();
let hdrBad = 0, decoded = 0, fail = 0, bytes = 0, maxLen = 0;
const failSamples = [];

for (const line of lines) {
  let f; try { f = JSON.parse(line); } catch { continue; }
  const b = Buffer.from(f.hex ?? '', 'hex');
  bytes += b.length; if (b.length > maxLen) maxLen = b.length;
  if (b.length < 8) { hdrBad++; continue; }
  // 两种帧头：14B（[int32 s][u16 type][u16 msgId][u16 uuid][int32 code]）与
  //            8B（[u16 s][u16 type][u16 msgId][u16 uuid]，无 code），见 SocketManager.sendSocketMsg。
  let s, type, msgId, uuid, code, payload, hdr;
  const s16 = b.readInt16LE(0), s32 = b.length >= 14 ? b.readInt32LE(0) : -1;
  if (s32 === b.length - 14 + 10) {
    hdr = 14;
    s = s32; type = b.readUInt16LE(4); msgId = b.readUInt16LE(6); uuid = b.readUInt16LE(8); code = b.readInt32LE(10);
    payload = b.subarray(14);
  } else if (s16 === b.length - 8 + 6) {
    hdr = 8;
    s = s16; type = b.readUInt16LE(2); msgId = b.readUInt16LE(4); uuid = b.readUInt16LE(6); code = 0;
    payload = b.subarray(8);
  } else { hdrBad++; continue; }
  ids.set(msgId, (ids.get(msgId) ?? 0) + 1);
  codes.set(code, (codes.get(code) ?? 0) + 1);
  types.set(type, (types.get(type) ?? 0) + 1);
  const tn = (f.dir === 'S2C' ? msgmap.resp : msgmap.req)[String(msgId)] ?? '';
  let ok = null;
  if (tn) {
    try { root.lookupType(tn).decode(payload); ok = true; decoded++; }
    catch (e) { ok = false; fail++; if (failSamples.length < 8) failSamples.push({ msgId, name: tn, len: payload.length, err: String(e.message).slice(0, 90) }); }
  }
  rows.push({ t: f.t, ms: f.ms, dir: f.dir, seq: f.seq, hdr, type, uuid, code, msgId, name: tn, len: payload.length, hex: payload.toString('hex') });
}

writeFileSync(OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
const top = (m, n = 15) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const named = new Map();
for (const [k, v] of ids) { const nm = (msgmap.resp[String(k)] ?? msgmap.req[String(k)] ?? '??' + k); named.set(nm, (named.get(nm) ?? 0) + v); }
const stats = {
  in: IN, out: OUT, table: TABLE, frames: rows.length, hdrBad, decoded, decodeFail: fail,
  bytes, maxLen, types: top(types, 6), codes: top(codes, 6), topNamed: top(named, 20),
  unmappedIds: [...ids.keys()].filter((k) => !msgmap.resp[String(k)] && !msgmap.req[String(k)]),
  failSamples,
};
console.log(JSON.stringify(stats, null, 1));
writeFileSync(OUT.replace(/\.jsonl$/, '.stats.json'), JSON.stringify(stats, null, 1));
