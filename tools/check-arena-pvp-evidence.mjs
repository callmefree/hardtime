// 第 72 轮取证解码自检：captures/traffic-arena-pvp-m4.jsonl 8 帧
// roundtrip hex + 递归键序规范化后字段对等（规避 toObject(defaults:false) 键序陷阱）。
// 用法：node tools/check-arena-pvp-evidence.mjs [DIR=proto/hot/] [EV=captures/traffic-arena-pvp-m4.jsonl]
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';
const DIR = process.env.DIR ?? 'proto/hot/';
const EV = process.env.EV ?? 'captures/traffic-arena-pvp-m4.jsonl';
const root = protobuf.loadSync(DIR + 'gamepb.proto');
const msgmap = JSON.parse(readFileSync(DIR + 'msgmap.json','utf8'));
function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') { const o={}; for (const k of Object.keys(v).sort()) o[k]=norm(v[k]); return o; }
  return v;
}
const lines = readFileSync(EV,'utf8').trim().split(String.fromCharCode(10)).filter(Boolean);
let ok = 0;
for (const ln of lines) {
  const r = JSON.parse(ln);
  const t = root.lookupType(msgmap.resp[String(r.msgId)]);
  const buf = Buffer.from(r.hex,'hex');
  const dec = t.toObject(t.decode(buf), { longs: Number, defaults: false, arrays: true });
  const enc = t.encode(t.fromObject(r.data)).finish();
  const round = Buffer.from(enc).toString('hex');
  const fieldsEqual = JSON.stringify(norm(dec)) === JSON.stringify(norm(r.data));
  const roundEqual = round === r.hex;
  if (fieldsEqual && roundEqual) ok += 1;
  else console.log('MISMATCH msgId='+r.msgId+' fieldsEqual='+fieldsEqual+' roundEqual='+roundEqual);
}
console.log('DECODE_MATCH '+ok+'/'+lines.length);
process.exit(ok===lines.length && lines.length>0 ? 0 : 1);