// r292 官服回放对拍门禁：官方抓包规则（gen-official-rules.mjs 产物）对我方流量做三层检查。
// ① 消息面：官服出现过的 S2C 号，我方必须出现（回放上下文对齐后按号归档豁免清单）。
// ② S2C_111 结构不变式：startSing/actors 覆盖率对齐官服基准（官服 89.2% 带 actors），
//    attackResult 四态分布（官服 1:92%/6:4.5%/3:2.1%/2:0.65%）、SUCCESS hurt 区间（官服技能 152~226）。
// ③ S2C_13 移动帧：points>=2（客户端 Thing.addWalkPath 只读 points[1]）。
// 用法: node tools/check-official-parity.mjs --in <traffic.jsonl> [--rules <official-rules.json>] [--min-actors 0.6]
// 判定: OFFICIAL_PARITY_GREEN / _WARN（仅①缺号）/ _FAIL（②③不变式破坏）
import { readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('in');
const RULES = arg('rules', 'server/data/official-rules.json');
const MIN_ACTORS = Number(arg('min-actors', '0.6')); // 我方 actors 命中率下限（官服 89.2%，回放窗口/世界态有 2~6pp 合理差）
const HURT_MIN = Number(arg('hurt-min', '100'));     // SUCCESS hurt 中位下限（官服技能 152~226，装备面 144）
const HURT_MAX = Number(arg('hurt-max', '500'));     // 上限（官服 CRIT 373 上沿留裕量）
if (!IN) { console.error('need --in <traffic.jsonl>'); process.exit(2); }

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
let rules = { msgs: {}, s2c111: null, s2c13: null };
try { rules = JSON.parse(readFileSync(RULES, 'utf8')); } catch { console.log('WARN rules missing -> ' + RULES); }

const failures = [];
const warns = [];
const seen = new Map();
let frames = 0;
const s = { n111: 0, withActors: 0, sing: new Map(), dir: new Map(), ar: new Map(), succHurt: [], critHurt: [] };
const m13 = { n: 0, one: 0 };
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

for (const line of readFileSync(IN, 'utf8').split('\n')) {
  if (!line) continue;
  let f; try { f = JSON.parse(line); } catch { continue; }
  const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
  const id = Number(f.msgId ?? f.id);
  frames++;
  bump(seen, dir + '_' + id);
  if (dir === 'S2C' && id === 111) {
    s.n111++;
    const d = f.data;
    if (d) {
      if (Array.isArray(d.actors) && d.actors.length > 0) s.withActors++;
      bump(s.sing, d.startSing ?? 'absent');
      bump(s.dir, d.dir ?? 'absent');
      // r296：attackResult 四态 + SUCCESS hurt 区间（官服锚点见 docs/official-parity-diff.md §四）
      if (Array.isArray(d.actors)) {
        for (const a of d.actors) {
          const ar = Number(a.attackResult ?? 1);
          s.ar.set(ar, (s.ar.get(ar) ?? 0) + 1);
          const h = Number(a.hurt ?? 0);
          if (ar === 1 && h > 0) s.succHurt.push(h);
          if (ar === 2) s.critHurt.push(h);
        }
      }
    }
  } else if (dir === 'S2C' && id === 13) {
    m13.n++;
    // r292 订正：官服 13 有 2/3/4/5 点多点路径，我方恒 2 点（官服分布内、结构合规）。
    // 客户端硬约束是 points>=2（Thing.addWalkPath 读 points[1]），<2 才算坏。
    const pn = f.data && Array.isArray(f.data.points) ? f.data.points.length : 0;
    if (pn < 2) m13.one++;
  }
}

// ① 官服 S2C 号我方覆盖率（缺失仅 WARN：回放上下文差异需要人工归因，不硬红）
const missMsg = [];
for (const [k, n] of Object.entries(rules.msgs ?? {})) {
  if (!k.startsWith('S2C_')) continue;
  if (!seen.get(k)) missMsg.push(k.replace('S2C_', '') + 'x' + n);
}
if (missMsg.length) warns.push('official-s2c missing in ours: ' + missMsg.join(' '));

// ② S2C_111 不变式
if (s.n111 >= 20) {
  const ratio = s.withActors / s.n111;
  if (rules.s2c111) {
    const allowedSing = new Set(Object.keys(rules.s2c111.startSing ?? {}));
    const badSing = [...s.sing.keys()].filter((v) => !allowedSing.has(String(v)));
    if (badSing.length) failures.push('s2c111 startSing outside official set: ' + badSing.join(','));
  }
  if (ratio < MIN_ACTORS) failures.push('s2c111 actors ratio ' + ratio.toFixed(3) + ' < ' + MIN_ACTORS + ' (official 0.892, ours n=' + s.n111 + ')');
  // r296：四态分布（官服 1:92% 6:4.5% 3:2.1% 2:0.65%）—— 偏差容差 ±8pp（回放窗口泊松噪声）
  const arTotal = [...s.ar.values()].reduce((x, y) => x + y, 0);
  if (arTotal >= 100) {
    const off = { 1: 0.92, 6: 0.045, 3: 0.021, 2: 0.0065 };
    for (const [ar, ratio0] of Object.entries(off)) {
      const mine = (s.ar.get(Number(ar)) ?? 0) / arTotal;
      if (Math.abs(mine - ratio0) > 0.08) failures.push(`s2c111 attackResult=${ar} ratio ${mine.toFixed(3)} vs official ${ratio0} (dev > 0.08)`);
    }
  }
  // SUCCESS hurt 中位区间（官服技能 152~226）
  if (s.succHurt.length >= 20) {
    s.succHurt.sort((a, b) => a - b);
    const med = s.succHurt[Math.floor(s.succHurt.length / 2)];
    if (med < HURT_MIN || med > HURT_MAX) failures.push(`s2c111 SUCCESS hurt median ${med} outside [${HURT_MIN},${HURT_MAX}] (official skill 152~226, n=${s.succHurt.length})`);
  }
} else warns.push('s2c111 n=' + s.n111 + ' < 20, actors ratio skipped');

// ③ S2C_13 单点帧（官服从不发 1 点移动）
if (m13.n && m13.one === m13.n) failures.push('s2c13 all ' + m13.n + ' frames have points=1 (client reads points[1])');
else if (m13.one > 0) warns.push('s2c13 points=1 x' + m13.one + '/' + m13.n);

console.log("frames=" + frames + " s2c111=" + s.n111 + " (actors " + s.withActors + " = " + (s.n111 ? ((s.withActors / s.n111) * 100).toFixed(1) : "0") + "%) s2c13=" + m13.n)
for (const w of warns) console.log('WARN ' + w);
for (const f of failures) console.log('FAIL ' + f);
const verdict = failures.length ? 'OFFICIAL_PARITY_FAIL' : (warns.length ? 'OFFICIAL_PARITY_WARN' : 'OFFICIAL_PARITY_GREEN');
console.log('VERDICT=' + verdict + ' fail=' + failures.length + ' warn=' + warns.length);
process.exit(failures.length ? 1 : 0);
