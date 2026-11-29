// r292 官服回放对比器：官服会话段 vs 我方回放会话，逐 S2C 号做字段级 diff。
// 用法:
//   node tools/compare-official.mjs --official captures/official/20261124-s1/frames.jsonl \
//     --from 1 --to 42888 --ours /workspace/.tmp/r292/replay-server-traffic.jsonl \
//     --out /workspace/.tmp/r292/diff-report.md
// 口径：双方都用 proto/hot 解码 hex（官服 S2C 14B 头剥掉；我方 traffic 的 hex 本就是 payload）。
// 输出三层：①官服有我方无的 S2C 号（触发上下文核对后归因）②同号字段级缺失/多余 ③量级比。
import { readFileSync, writeFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OFF = arg('official');
const OURS = arg('ours');
const OUT = arg('out');
const FROM = Number(arg('from', '1'));
const TO = Number(arg('to', '999999999'));
if (!OFF || !OURS) { console.error('need --official --ours'); process.exit(2); }

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const respType = (id) => { try { return root.lookupType(msgmap.resp[String(id)]); } catch { return null; } };
const reqType = (id) => { try { return root.lookupType(msgmap.req[String(id)]); } catch { return null; } };

// 把 protobuf 解码对象摊平成「字段路径 -> 出现次数」，repeated 展开记 [i] 但统计用去序版本
const flat = (o, prefix, out) => {
  if (o === null || o === undefined) return;
  if (Array.isArray(o)) { o.forEach((v, i) => flat(v, `${prefix}[${i}]`, out)); return; }
  if (typeof o === 'object') {
    if (prefix) out.add(prefix);
    for (const [k, v] of Object.entries(o)) flat(v, prefix ? `${prefix}.${k}` : k, out);
    return;
  }
  out.add(prefix);
};
const flatFields = (o) => { const s = new Set(); flat(o, '', s); return s; };

// ── 官方侧 ──
const offLines = readFileSync(OFF, 'utf8').split('\n');
const off = { c2s: new Map(), s2c: new Map(), c2sCount: 0, s2cCount: 0 }; // id -> {n, fields: Map<path,count>, samples[]}
for (let i = FROM - 1; i < Math.min(TO, offLines.length); i++) {
  const l = offLines[i];
  if (!l?.trim()) continue;
  let f; try { f = JSON.parse(l); } catch { continue; }
  const b = Buffer.from(f.hex, 'hex');
  let id, payload;
  if (f.dir === 'C2S') { if (b.length < 8 || b.readUInt16LE(2) !== 3) continue; id = b.readUInt16LE(4); payload = b.subarray(8); }
  else if (f.dir === 'S2C') { if (b.length < 14 || b.readUInt16LE(4) !== 3) continue; id = b.readUInt16LE(6); payload = b.subarray(14); }
  else continue;
  const m = f.dir === 'C2S' ? off.c2s : off.s2c;
  const e = m.get(id) ?? { n: 0, fields: new Map() };
  e.n++;
  const t = (f.dir === 'C2S' ? reqType(id) : respType(id));
  if (t) {
    try {
      const o = t.toObject(t.decode(payload), { longs: Number, defaults: false });
      for (const p of flatFields(o)) e.fields.set(p, (e.fields.get(p) ?? 0) + 1);
    } catch {}
  }
  m.set(id, e);
  if (f.dir === 'C2S') off.c2sCount++; else off.s2cCount++;
}

// ── 我方侧 ──
const our = { c2s: new Map(), s2c: new Map(), c2sCount: 0, s2cCount: 0 };
for (const l of readFileSync(OURS, 'utf8').split('\n')) {
  if (!l.trim()) continue;
  let f; try { f = JSON.parse(l); } catch { continue; }
  const dir = f.kind === 'c2s' ? 'C2S' : 'S2C';
  const id = Number(f.msgId);
  const m = dir === 'C2S' ? our.c2s : our.s2c;
  const e = m.get(id) ?? { n: 0, fields: new Map() };
  e.n++;
  const t = dir === 'C2S' ? reqType(id) : respType(id);
  if (t && f.hex) {
    try {
      const o = t.toObject(t.decode(Buffer.from(f.hex, 'hex')), { longs: Number, defaults: false });
      for (const p of flatFields(o)) e.fields.set(p, (e.fields.get(p) ?? 0) + 1);
    } catch {}
  }
  m.set(id, e);
  if (dir === 'C2S') our.c2sCount++; else our.s2cCount++;
}

// ── 对比 ──
const R = [];
R.push(`# 官服回放对比（r292）`);
R.push(`- 官方段：${OFF} 行 ${FROM}..${Math.min(TO, offLines.length)}（C2S ${off.c2sCount} / S2C ${off.s2cCount}）`);
R.push(`- 我方回放：${OURS}（C2S ${our.c2sCount} / S2C ${our.s2cCount}）`);
R.push('');

// ① 我方 C2S 重放覆盖：官服发的 C2S 号，我方是否都发了（回放完整性）
const missReplay = [...off.c2s.keys()].filter((id) => !our.c2s.has(id));
R.push(`## ① 回放完整性（官服 C2S 号 ${off.c2s.size} 个，我方未发出 ${missReplay.length} 个）`);
if (missReplay.length) R.push(missReplay.map((id) => `- C2S_${id} (req=${msgmap.req[String(id)] ?? '?'}) 官服x${off.c2s.get(id).n}`).join('\n'));
R.push('');

// ② S2C 号覆盖差：官服发过、我方没发（同为登录+移动+战斗上下文）
const missS2C = [...off.s2c.keys()].filter((id) => !our.s2c.has(id)).sort((a, b) => off.s2c.get(b).n - off.s2c.get(a).n);
R.push(`## ② 官服有我方无的 S2C（${missS2C.length} 号，按官服频次排序）`);
for (const id of missS2C) {
  const e = off.s2c.get(id);
  R.push(`- S2C_${id} (resp=${msgmap.resp[String(id)] ?? '无类型'}) 官服x${e.n} 字段样例: ${[...e.fields.keys()].slice(0, 10).join(', ') || '(空)'}`);
}
R.push('');

// ③ 同号字段级 diff（双方都出现的 S2C 号，字段覆盖对比）
R.push(`## ③ 同号字段级 diff（官服字段覆盖率高、我方缺失 = 结构保真缺口）`);
let diffCount = 0;
const rows = [];
for (const id of [...off.s2c.keys()].sort((a, b) => off.s2c.get(b).n - off.s2c.get(a).n)) {
  const oe = off.s2c.get(id), me = our.s2c.get(id);
  if (!me) continue;
  const missing = [...oe.fields.keys()].filter((p) => !me.fields.has(p));
  const extra = [...me.fields.keys()].filter((p) => !oe.fields.has(p));
  if (missing.length || extra.length) {
    diffCount++;
    rows.push(`- S2C_${id} (resp=${msgmap.resp[String(id)] ?? '?'} 官服x${oe.n}/我方x${me.n})` +
      (missing.length ? `\n  - 我方缺字段: ${missing.slice(0, 20).join(', ')}${missing.length > 20 ? ` …共${missing.length}` : ''}` : '') +
      (extra.length ? `\n  - 我方多字段: ${extra.slice(0, 12).join(', ')}${extra.length > 12 ? ` …共${extra.length}` : ''}` : ''));
  }
}
R.push(...(rows.length ? rows : ['（无字段级差异）']));
R.push('');
R.push(`同号数 ${[...off.s2c.keys()].filter((id) => our.s2c.has(id)).length}，有差异 ${diffCount}`);

const report = R.join('\n');
if (OUT) writeFileSync(OUT, report);
console.log(report);
