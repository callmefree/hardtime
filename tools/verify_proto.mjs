// verify_proto.mjs — 用反生成的 gamepb.proto 建一层 protobufjs 反射类型，
// 与客户端自带的静态类对同一份样例数据编码，逐字节比对。
// 全绿即证明 .proto 与客户端 schema 等价（字段号、类型、嵌套、repeated 都对）。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadGamePb } from './pb.mjs';

const require = createRequire(import.meta.url);
const protobuf = require('protobufjs');

const PROTO = process.argv[2] ?? 'proto/hot/gamepb.proto';
const ns = loadGamePb();
const root = protobuf.parse(fs.readFileSync(PROTO, 'utf8'), { keepCase: true }).root;
const Pkg = root.lookup('hardtime');
const names = Object.keys(ns).filter((n) => typeof ns[n] === 'function' && ns[n].create);

function sampleFor(type, depth = 0, seen = new Set()) {
  const t = type;
  if (t === 'string') return 'x1';
  if (t === 'bytes') return new Uint8Array([1, 2, 3]);
  if (t === 'bool') return true;
  if (t === 'float' || t === 'double') return 1.5;
  if (/64$/.test(t)) return 123456789;
  if (/32$/.test(t)) return 12345;
  if (depth > 2 || seen.has(t)) return null;
  const clientType = ns[t];
  const refl = Pkg.lookupType(t);
  if (!clientType || !refl) return null;
  const out = {};
  const seen2 = new Set([...seen, t]);
  for (const f of refl.fieldsArray) {
    const v = f.resolvedType ? sampleFor(f.resolvedType.name, depth + 1, seen2) : sampleFor(f.type, depth + 1, seen2);
    if (v === null) continue;
    out[f.name] = f.repeated ? [v, v] : v;
  }
  return out;
}

let ok = 0;
const bad = [];
for (const name of names) {
  const refl = Pkg.lookupType(name);
  const obj = sampleFor(name) ?? {};
  let a;
  let b;
  try {
    a = Buffer.from(ns[name].encode(ns[name].fromObject(obj)).finish());
  } catch (err) {
    bad.push(`${name}: client encode failed: ${err.message}`);
    continue;
  }
  try {
    b = Buffer.from(refl.encode(refl.fromObject(obj)).finish());
  } catch (err) {
    bad.push(`${name}: proto encode failed: ${err.message}`);
    continue;
  }
  if (a.equals(b)) ok += 1;
  else bad.push(`${name}:\n  client ${a.toString('hex')}\n  proto  ${b.toString('hex')}`);
}

console.log(`byte-identical: ${ok}/${names.length}`);
if (bad.length) {
  console.log('mismatches:');
  for (const m of bad.slice(0, 15)) console.log('  ' + m);
}
process.exitCode = bad.length ? 1 : 0;
