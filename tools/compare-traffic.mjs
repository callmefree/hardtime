#!/usr/bin/env node
// 官服流量 vs 自服流量 对拍：同一段玩法下，逐消息比对「字段是否出现 / 取值集合」。
//
// 输入：
//   --official <frames.jsonl>   rec-official.mjs 原始帧（14B/8B 帧头，自动拆头）
//   --ours     <traffic.jsonl>  自服 TRAFFIC_LOG（{kind,msgId,hex}）
// 输出：控制台摘要 + --out <json> 明细
//
// 用法: node tools/compare-traffic.mjs --official captures/official/<run>/frames.jsonl \
//        --ours /workspace/.tmp/rdserve/hot-traffic.jsonl --out /workspace/.tmp/cmp.json
import { readFileSync, writeFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OFF = arg('official'), OURS = arg('ours'), OUT = arg('out', '');
const TABLE = arg('table', 'hot');
if (!OFF || !OURS) { console.error('need --official <frames.jsonl> --ours <traffic.jsonl>'); process.exit(2); }
const dirProto = TABLE === 'hot' ? 'proto/hot' : 'proto';
const root = protobuf.loadSync(dirProto + '/gamepb.proto');
const msgmap = JSON.parse(readFileSync(dirProto + '/msgmap.json', 'utf8'));
const typeOf = (msgId, dir) => (dir === 'S2C' ? msgmap.resp : msgmap.req)[String(msgId)];

function splitHeader(hex) {
  const b = Buffer.from(hex, 'hex');
  if (b.length < 8) return null;
  const s32 = b.length >= 14 ? b.readInt32LE(0) : -1;
  const s16 = b.readInt16LE(0);
  if (s32 === b.length - 14 + 10) return { type: b.readUInt16LE(4), msgId: b.readUInt16LE(6), code: b.readInt32LE(10), payload: b.subarray(14) };
  if (s16 === b.length - 8 + 6) return { type: b.readUInt16LE(2), msgId: b.readUInt16LE(4), code: 0, payload: b.subarray(8) };
  return null;
}

function loadOfficial(p) {
  const out = [];
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const h = splitHeader(f.hex ?? '');
    if (!h || h.type !== 3) continue;
    out.push({ dir: f.dir, msgId: h.msgId, code: h.code, payload: h.payload, ms: f.ms });
  }
  return out;
}

function loadOurs(p) {
  const out = [];
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
    const msgId = Number(f.msgId ?? f.id);
    if (!Number.isFinite(msgId)) continue;
    out.push({ dir, msgId, code: Number(f.code ?? 0), payload: Buffer.from(f.hex ?? '', 'hex'), ms: f.ms ?? Date.parse(f.t) });
  }
  return out;
}

const shapeOf = (v) => {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
};

function collect(frames, side) {
  const by = new Map();
  for (const fr of frames) {
    const key = fr.dir + '_' + fr.msgId;
    let e = by.get(key);
    if (!e) { e = { dir: fr.dir, msgId: fr.msgId, name: typeOf(fr.msgId, fr.dir) ?? '', count: 0, fields: new Map(), decodeFail: 0, lenMin: 1e9, lenMax: 0 }; by.set(key, e); }
    e.count++;
    e.lenMin = Math.min(e.lenMin, fr.payload.length);
    e.lenMax = Math.max(e.lenMax, fr.payload.length);
    if (!e.name) continue;
    let obj;
    try { const t = root.lookupType(e.name); obj = t.toObject(t.decode(fr.payload), { longs: String, defaults: false, enums: String }); }
    catch { e.decodeFail++; continue; }
    for (const [k, v] of Object.entries(obj)) {
      let fi = e.fields.get(k);
      if (!fi) { fi = { shapes: new Set(), values: new Set(), count: 0 }; e.fields.set(k, fi); }
      fi.count++;
      fi.shapes.add(shapeOf(v));
      if (fi.values.size < 24) {
        const s = Array.isArray(v) ? 'array[' + v.length + ']' : typeof v === 'object' ? 'object' : String(v).slice(0, 28);
        fi.values.add(s);
      }
    }
  }
  for (const e of by.values()) { e.side = side; }
  return by;
}

const off = collect(loadOfficial(OFF), 'official');
const ours = collect(loadOurs(OURS), 'ours');

const onlyOff = [...off.keys()].filter((k) => !ours.has(k));
const onlyOurs = [...ours.keys()].filter((k) => !off.has(k));
const shared = [...off.keys()].filter((k) => ours.has(k));

const diffs = [];
for (const k of shared) {
  const a = off.get(k), b = ours.get(k);
  const fa = new Set(a.fields.keys()), fb = new Set(b.fields.keys());
  const onlyA = [...fa].filter((x) => !fb.has(x));
  const onlyB = [...fb].filter((x) => !fa.has(x));
  const valueDiff = [];
  for (const f of fa) {
    if (!fb.has(f)) continue;
    const va = a.fields.get(f), vb = b.fields.get(f);
    const sa = [...va.values].sort(), sb = [...vb.values].sort();
    const setEq = sa.length === sb.length && sa.every((x, i) => x === sb[i]);
    if (!setEq) valueDiff.push({ field: f, official: sa.slice(0, 8), ours: sb.slice(0, 8), officialCount: va.count, oursCount: vb.count });
  }
  diffs.push({ key: k, name: a.name || b.name, official: { count: a.count, len: [a.lenMin, a.lenMax] }, ours: { count: b.count, len: [b.lenMin, b.lenMax] }, onlyOfficialFields: onlyA, onlyOursFields: onlyB, valueDiff });
}

const top = (m, n) => [...m.values()].sort((x, y) => y.count - x.count).slice(0, n).map((e) => ({ key: e.dir + '_' + e.msgId, name: e.name, count: e.count }));
const report = {
  official: OFF, ours: OURS, table: TABLE,
  counts: { officialFrames: [...off.values()].reduce((n, e) => n + e.count, 0), oursFrames: [...ours.values()].reduce((n, e) => n + e.count, 0), officialIds: off.size, oursIds: ours.size, shared: shared.length },
  topOfficial: top(off, 20), topOurs: top(ours, 20),
  onlyOfficial: onlyOff.map((k) => ({ key: k, name: off.get(k).name, count: off.get(k).count })),
  onlyOurs: onlyOurs.map((k) => ({ key: k, name: ours.get(k).name, count: ours.get(k).count })),
  diffs,
};
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));

console.log('frames official=' + report.counts.officialFrames + ' ours=' + report.counts.oursFrames + ' ids official=' + off.size + ' ours=' + ours.size + ' shared=' + shared.length);
console.log('only-official: ' + report.onlyOfficial.slice(0, 14).map((x) => x.key + ':' + x.name + 'x' + x.count).join(' '));
console.log('only-ours    : ' + report.onlyOurs.slice(0, 14).map((x) => x.key + ':' + x.name + 'x' + x.count).join(' '));
const interesting = diffs.filter((d) => d.onlyOfficialFields.length || d.onlyOursFields.length || d.valueDiff.length).sort((x, y) => (y.official.count + y.ours.count) - (x.official.count + x.ours.count));
console.log('field-diff ids=' + interesting.length + '/' + shared);
for (const d of interesting.slice(0, 12)) {
  console.log('- ' + d.key + ':' + d.name + ' off=' + d.official.count + ' ours=' + d.ours.count +
    (d.onlyOfficialFields.length ? ' | onlyOfficial=' + d.onlyOfficialFields.join(',') : '') +
    (d.onlyOursFields.length ? ' | onlyOurs=' + d.onlyOursFields.join(',') : ''));
  for (const v of d.valueDiff.slice(0, 3)) console.log('    ' + v.field + ' off=' + JSON.stringify(v.official).slice(0, 90) + ' ours=' + JSON.stringify(v.ours).slice(0, 90));
}
