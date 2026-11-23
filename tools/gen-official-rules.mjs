// 从官服录制里抽「对拍规则」（方案 C 第一步）：结构化不变式 + 值域分布。
// 用法: node tools/gen-official-rules.mjs --in captures/official/<run>/frames.jsonl --out server/data/official-rules.json [--table hot]
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const TABLE = arg('table', 'hot');
const OUT = arg('out', 'server/data/official-rules.json');
let ins = [];
if (arg('in')) ins = [arg('in')];
else {
  const dir = arg('dir', 'captures/official');
  for (const d of readdirSync(dir)) {
    const p = join(dir, d, 'frames.jsonl');
    try { statSync(p); ins.push(p); } catch {}
  }
}
if (!ins.length) { console.error('no frames.jsonl found'); process.exit(2); }

const dirProto = TABLE === 'hot' ? 'proto/hot' : 'proto';
const root = protobuf.loadSync(dirProto + '/gamepb.proto');
const msgmap = JSON.parse(readFileSync(dirProto + '/msgmap.json', 'utf8'));
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
const obj = (m) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]));

const rules = {
  generatedAt: new Date().toISOString(), table: TABLE, sources: ins,
  frames: 0, conns: 0, msgs: {}, s2c111: null, s2c13: null, s2c17: null,
};
const msgs = new Map();
const a = { total: 0, startSing: new Map(), dir: new Map(), casting: new Map(), selfPos: 0, actorsMin: Infinity, skillTop: new Map() };
const m13 = { total: 0, pts: new Map(), speed: new Map() };
const m17 = { total: 0, mons: new Map(), perMap: new Map() };

for (const file of ins) {
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
    if (dir === 'CONN') { rules.conns++; continue; }
    const id = Number(f.msgId ?? f.id);
    rules.frames++;
    bump(msgs, dir + '_' + id);
    const tn = (dir === 'C2S' ? msgmap.req : msgmap.resp)[String(id)];
    if (!tn) continue;
    let o; try { const t = root.lookupType(tn); o = t.toObject(t.decode(Buffer.from(f.hex ?? '', 'hex')), { longs: Number, defaults: false }); } catch { continue; }
    if (dir === 'S2C' && id === 111) {
      a.total++;
      bump(a.startSing, o.startSing ?? 'absent');
      bump(a.dir, o.dir ?? 'absent');
      bump(a.casting, o.castingTime ?? 'absent');
      if (o.selfX || o.selfY) a.selfPos++;
      if (o.skillId) bump(a.skillTop, o.skillId);
      a.actorsMin = Math.min(a.actorsMin, (o.actors ?? []).length);
    } else if (dir === 'S2C' && id === 13) {
      m13.total++;
      bump(m13.pts, (o.points ?? []).length);
      if (o.moveSpeed !== undefined) bump(m13.speed, o.moveSpeed);
    } else if (dir === 'S2C' && id === 17) {
      m17.total++;
      const n = (o.monsterMsgList ?? []).length;
      bump(m17.perMap, n);
      for (const m of o.monsterMsgList ?? []) bump(m17.mons, m.tId);
    }
  }
}

rules.msgs = Object.fromEntries([...msgs.entries()].map(([k, n]) => [k, n]));
if (a.total) rules.s2c111 = { total: a.total, startSing: obj(a.startSing), dir: obj(a.dir), castingTime: obj(a.casting), selfPosRatio: +(a.selfPos / a.total).toFixed(3), actorsMin: a.actorsMin === Infinity ? 0 : a.actorsMin, skillTop: obj(a.skillTop) };
if (m13.total) rules.s2c13 = { total: m13.total, points: obj(m13.pts), speed: obj(m13.speed) };
if (m17.total) rules.s2c17 = { total: m17.total, perMap: obj(m17.perMap), monsters: obj(m17.mons) };
writeFileSync(OUT, JSON.stringify(rules, null, 1));
console.log('rules -> ' + OUT + ' frames=' + rules.frames + ' msgs=' + Object.keys(rules.msgs).length + (rules.s2c111 ? ' s2c111=' + rules.s2c111.total : ''));
