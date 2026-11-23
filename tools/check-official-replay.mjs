// 官服对拍门禁（方案 C 第二步）：拿 gen-official-rules.mjs 抽出的规则检查我方流量。
// 用法: node tools/check-official-replay.mjs --rules server/data/official-rules.json --in <our-traffic.jsonl|frames.jsonl> [--table hot] [--strict]
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const RULES = arg('rules', 'server/data/official-rules.json');
const IN = arg('in');
const TABLE = arg('table', 'hot');
const STRICT = process.argv.includes('--strict');
if (!IN) { console.error('need --in <traffic.jsonl>'); process.exit(2); }

const rules = JSON.parse(readFileSync(RULES, 'utf8'));
const dirProto = TABLE === 'hot' ? 'proto/hot' : 'proto';
const root = protobuf.loadSync(dirProto + '/gamepb.proto');
const msgmap = JSON.parse(readFileSync(dirProto + '/msgmap.json', 'utf8'));

const failures = [];
const warns = [];
const seen = new Map();
let frames = 0;
const s = { n111: 0, sing: new Map(), dir: new Map(), actorsMin: Infinity, selfPos: 0, casting: new Map() };
const m13 = { n: 0, pts: new Map() };
const m17 = { n: 0, mons: new Set() };
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

for (const line of readFileSync(IN, 'utf8').split('\n')) {
  if (!line) continue;
  let f; try { f = JSON.parse(line); } catch { continue; }
  const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
  if (dir === 'CONN') continue;
  const id = Number(f.msgId ?? f.id);
  frames++;
  bump(seen, dir + '_' + id);
  const tn = (dir === 'C2S' ? msgmap.req : msgmap.resp)[String(id)];
  if (!tn) continue;
  let o; try { const t = root.lookupType(tn); o = t.toObject(t.decode(Buffer.from(f.hex ?? '', 'hex')), { longs: Number, defaults: false }); } catch { continue; }
  if (dir === 'S2C' && id === 111) {
    s.n111++;
    bump(s.sing, o.startSing ?? 'absent');
    bump(s.dir, o.dir ?? 'absent');
    bump(s.casting, o.castingTime ?? 'absent');
    if (o.selfX || o.selfY) s.selfPos++;
    s.actorsMin = Math.min(s.actorsMin, (o.actors ?? []).length);
  } else if (dir === 'S2C' && id === 13) { m13.n++; bump(m13.pts, (o.points ?? []).length); }
  else if (dir === 'S2C' && id === 17) { m17.n++; for (const m of o.monsterMsgList ?? []) m17.mons.add(m.tId); }
}

// 1) 消息面：官服出现过的 S2C 号，我方必须出现（否则视为覆盖缺口）
const missMsg = [];
for (const [k, n] of Object.entries(rules.msgs)) {
  if (!k.startsWith('S2C_')) continue;
  if (!seen.get(k)) missMsg.push(k + 'x' + n);
}
if (missMsg.length) (STRICT ? failures : warns).push('missing s2c: ' + missMsg.join(' '));

// 2) S2C_111 结构不变式
if (rules.s2c111 && s.n111) {
  const allowedSing = new Set(Object.keys(rules.s2c111.startSing));
  const badSing = [...s.sing.keys()].filter((v) => !allowedSing.has(String(v)));
  if (badSing.length) failures.push('s2c111 startSing outside official set: ' + badSing.join(',') + ' (official=' + Object.keys(rules.s2c111.startSing).join(',') + ')');
  const allowedDir = new Set(Object.keys(rules.s2c111.dir));
  const badDir = [...s.dir.keys()].filter((v) => !allowedDir.has(String(v)));
  if (badDir.length) warns.push('s2c111 dir outside official set: ' + badDir.join(',') + ' (official=' + Object.keys(rules.s2c111.dir).join(',') + ')');
  if (s.actorsMin < (rules.s2c111.actorsMin ?? 0)) failures.push('s2c111 actors min ' + s.actorsMin + ' < official ' + rules.s2c111.actorsMin);
  const minPos = rules.s2c111.selfPosRatio >= 0.9 ? 0.9 : 0;
  if (s.n111 >= 5 && minPos && s.selfPos / s.n111 < minPos) failures.push('s2c111 selfPos ratio ' + (s.selfPos / s.n111).toFixed(2) + ' < ' + minPos);
  const topSkills = new Set(Object.keys(rules.s2c111.skillTop ?? {}));
  const ourSkills = new Set();
  // skillId 已随 sing 一起统计不到，单独再看一遍（轻量二次扫描）
  for (const line of readFileSync(IN, 'utf8').split('\n')) {
    if (!line || !line.includes('"msgId":111')) continue;
    let f; try { f = JSON.parse(line); } catch { continue; }
    if ((f.dir ?? 'S2C') !== 'S2C') continue;
    try { const t = root.lookupType(msgmap.resp['111']); const o = t.toObject(t.decode(Buffer.from(f.hex ?? '', 'hex')), { longs: Number, defaults: false }); if (o.skillId) ourSkills.add(o.skillId); } catch {}
  }
  const extraSkills = [...ourSkills].filter((x) => !topSkills.has(x));
  if (extraSkills.length) warns.push('s2c111 skillId not in official set: ' + extraSkills.slice(0, 6).join(','));
}

// 3) S2C_13 移动帧：客户端要求 points>=2；官服若只有 1 点必须解释
if (m13.n) {
  const one = m13.pts.get(1) ?? 0;
  if (one && one === m13.n) warns.push('s2c13 all frames have points=1 (client Thing.addWalkPath reads points[1])');
  if (rules.s2c13 && !rules.s2c13.points['1'] && one) failures.push('s2c13 points=1 but official never sends 1 point');
}

// 4) S2C_17 怪物种：必须都是官服出现过的
if (rules.s2c17 && m17.mons.size) {
  const off = new Set(Object.keys(rules.s2c17.monsters));
  const extra = [...m17.mons].filter((t) => !off.has(t));
  if (extra.length) warns.push('s2c17 tId not in official corpus: ' + extra.slice(0, 8).join(','));
}

const fmt = (m) => Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]));
console.log('frames=' + frames + ' s2c111=' + s.n111 + ' s2c13=' + m13.n + ' s2c17=' + m17.n);
console.log('ours s2c111 startSing=' + JSON.stringify(fmt(s.sing)) + ' dir=' + JSON.stringify(fmt(s.dir)).slice(0, 120));
for (const w of warns) console.log('WARN ' + w);
for (const f of failures) console.log('FAIL ' + f);
const verdict = failures.length ? 'OFFICIAL_REPLAY_FAIL' : (warns.length ? 'OFFICIAL_REPLAY_WARN' : 'OFFICIAL_REPLAY_GREEN');
console.log('VERDICT=' + verdict + ' fail=' + failures.length + ' warn=' + warns.length);
process.exit(failures.length ? 1 : 0);
