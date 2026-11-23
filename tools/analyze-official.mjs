// 官服/自服帧包分析器：把 frames.jsonl（rec-official.mjs 产物）或 traffic-*.jsonl 解成统计
// 用法: node tools/analyze-official.mjs --in captures/official/<run>/frames.jsonl [--table hot] [--out report.json]
import { readFileSync, writeFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const IN = arg('in');
if (!IN) { console.error('need --in <frames.jsonl>'); process.exit(2); }
const TABLE = arg('table', 'hot');
const OUT = arg('out', '');

const dirProto = TABLE === 'hot' ? 'proto/hot' : 'proto';
const root = protobuf.loadSync(dirProto + '/gamepb.proto');
const msgmap = JSON.parse(readFileSync(dirProto + '/msgmap.json', 'utf8'));

const ids = new Map();
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
const top = (m, n = 8) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);

// 兼容三种输入：服务端 traffic jsonl（自带 msgId）、rec-decode 产物、rec-official 原始帧
// （带客户端 14B/8B 帧头，无 msgId）。原始帧在此就地拆头，省一次中间文件。
function normalize(f) {
  if (f.msgId !== undefined || f.kind === 'c2s' || f.kind === 's2c') return f;
  const b = Buffer.from(f.hex ?? '', 'hex');
  let type, msgId, code, payload;
  const s16 = b.length >= 8 ? b.readInt16LE(0) : -1;
  const s32 = b.length >= 14 ? b.readInt32LE(0) : -1;
  if (s32 === b.length - 4 && b.length >= 14) { type = b.readUInt16LE(4); msgId = b.readUInt16LE(6); code = b.readInt32LE(10); payload = b.subarray(14); }
  else if (s32 === b.length - 14 + 10) { type = b.readUInt16LE(4); msgId = b.readUInt16LE(6); code = b.readInt32LE(10); payload = b.subarray(14); }
  else if (s16 === b.length - 8 + 6) { type = b.readUInt16LE(2); msgId = b.readUInt16LE(4); code = 0; payload = b.subarray(8); }
  else return null;
  if (type !== 3) return null; // 非 protobuf 帧（心跳/控制帧）
  return { t: f.t, ms: f.ms, dir: f.dir, seq: f.seq, msgId, code, hex: payload.toString('hex') };
}
const frames = readFileSync(IN, 'utf8').split('\n').filter(Boolean).map((l) => normalize(JSON.parse(l))).filter(Boolean);
const st = {
  file: IN, table: TABLE, frames: frames.length,
  firstMs: frames[0]?.ms ?? frames[0]?.t ?? null, lastMs: frames.at(-1)?.ms ?? frames.at(-1)?.t ?? null,
  byMsg: {}, decodeFail: 0, bytes: 0, conns: 0,
};
const s2c111 = { total: 0, startSing: new Map(), castingTime: new Map(), dir: new Map(), selfPos: 0, skillTop: new Map(), actors: new Map() };
const s2c13 = { total: 0, pts: new Map(), speed: new Map() };
const s2c17 = { total: 0, mons: new Map() };

for (const f of frames) {
  const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
  const id = Number(f.msgId ?? f.id);
  const name = f.name ?? '';
  if (dir === 'CONN') { st.conns++; continue; }
  const key = dir + '_' + id;
  st.byMsg[key] = st.byMsg[key] ?? { id, dir, name, count: 0 };
  st.byMsg[key].count++;
  st.bytes += (f.hex ? f.hex.length / 2 : 0);
  const typeName = (dir === 'C2S' ? msgmap.req : msgmap.resp)[String(id)];
  if (!typeName) continue;
  let obj;
  try {
    const t = root.lookupType(typeName);
    const buf = Buffer.from(f.hex ?? '', 'hex');
    obj = t.toObject(t.decode(buf), { longs: Number, defaults: false });
  } catch { st.decodeFail++; continue; }
  if (dir === 'S2C' && id === 111) {
    s2c111.total++;
    if (obj.startSing !== undefined) bump(s2c111.startSing, obj.startSing);
    if (obj.castingTime !== undefined) bump(s2c111.castingTime, obj.castingTime);
    if (obj.dir !== undefined) bump(s2c111.dir, obj.dir);
    if (obj.selfX || obj.selfY) s2c111.selfPos++;
    if (obj.skillId) bump(s2c111.skillTop, obj.skillId);
    for (const a of obj.actors ?? []) bump(s2c111.actors, a.id ? 'actor' : 'empty');
  }
  if (dir === 'S2C' && id === 13) {
    s2c13.total++;
    bump(s2c13.pts, (obj.points ?? []).length);
    if (obj.moveSpeed !== undefined) bump(s2c13.speed, obj.moveSpeed);
  }
  if (dir === 'S2C' && id === 17) {
    s2c17.total++;
    for (const m of obj.monsterMsgList ?? []) bump(s2c17.mons, m.tId);
  }
}

const mapObj = (m) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]));
st.s2c111 = { total: s2c111.total, startSing: mapObj(s2c111.startSing), castingTime: mapObj(s2c111.castingTime), dir: mapObj(s2c111.dir), selfPos: s2c111.selfPos, skillTop: mapObj(s2c111.skillTop) };
st.s2c13 = { total: s2c13.total, points: mapObj(s2c13.pts), speed: mapObj(s2c13.speed) };
st.s2c17 = { total: s2c17.total, monsters: mapObj(s2c17.mons) };
st.topMsgs = top(new Map(Object.entries(st.byMsg).map(([k, v]) => [k, v.count])), 15).map(([k, n]) => ({ key: k, name: st.byMsg[k].name, n }));

if (OUT) writeFileSync(OUT, JSON.stringify(st, null, 1));
console.log('frames=' + st.frames + ' conns=' + st.conns + ' bytes=' + st.bytes + ' decodeFail=' + st.decodeFail);
console.log('top=' + st.topMsgs.map((x) => x.key + (x.name ? ':' + x.name : '') + 'x' + x.n).join(' '));
console.log('s2c111 n=' + st.s2c111.total + ' startSing=' + JSON.stringify(st.s2c111.startSing) + ' dir=' + JSON.stringify(st.s2c111.dir).slice(0, 160));
console.log('s2c13 n=' + st.s2c13.total + ' pts=' + JSON.stringify(st.s2c13.points) + ' speed=' + JSON.stringify(st.s2c13.speed));
console.log('s2c17 n=' + st.s2c17.total + ' mons=' + JSON.stringify(st.s2c17.monsters).slice(0, 200));
