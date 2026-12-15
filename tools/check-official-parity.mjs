// r292 官服回放对拍门禁：官方抓包规则（gen-official-rules.mjs 产物）对我方流量做三层检查。
// ① 消息面：官服出现过的 S2C 号，我方必须出现（回放上下文对齐后按号归档豁免清单）。
// ② S2C_111 结构不变式：startSing/actors 覆盖率对齐官服基准（官服 89.2% 带 actors），
//    attackResult 四态分布（官服 1:92%/6:4.5%/3:2.1%/2:0.65%）、SUCCESS hurt 区间（官服技能 152~226）。
// ③ S2C_13 移动帧：points>=2（客户端 Thing.addWalkPath 只读 points[1]）。
// 用法: node tools/check-official-parity.mjs --in <traffic.jsonl> [--rules <official-rules.json>] [--min-actors 0.6] [--replay]
// 判定: OFFICIAL_PARITY_GREEN / _WARN（仅①缺号）/ _FAIL（②③不变式破坏）
//
// r301 语境拆分（红线 10）：流量分两种语境，断言集合必须分开 ——
//   · 探针语境（默认，验收套件自身产生的 hot-traffic.jsonl）：断言只保留「结构不变式」——
//     111 startSing 值域 / actors 比例 / 13 单点帧。四态分布与 SUCCESS hurt 区间**不判**，
//     因为探针是 lv1 裸号打假怪（hurt=9、crit 由 GM 场景决定），拿官服 lv16 挂机锚点去判必然假红。
//   · 回放语境（--replay，tools/run-official-replay-e2e.sh 产出）：官服 C2S 灌入 + 官服装备/等级复原，
//     此时四态分布与 hurt 区间才与官服同构，必须判。
// 探针语境下四态/hurt 仍打印 OBSERVE 行（不判），漂移趋势照样可见。
import { existsSync, readFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const REPLAY = process.argv.includes('--replay'); // 回放语境：官服同构流量，四态/hurt 断言生效
const IN = arg('in');
const RULES = arg('rules', 'server/data/official-rules.json');
const MIN_ACTORS = Number(arg('min-actors', REPLAY ? '0.75' : '0.6')); // 我方 actors 命中率下限（官服 89.2%；回放短段实测 83.6~87.1%，探针语境 6 折留裕量）
const HURT_MIN = Number(arg('hurt-min', '100'));     // SUCCESS hurt 中位下限（官服技能 152~226，装备面 144）
const HURT_MAX = Number(arg('hurt-max', '500'));     // 上限（官服 CRIT 373 上沿留裕量）
const SKILL_HURT_TOL = Number(arg('skill-tol', '0.2')); // r301 每技能 hurt 中位相对官服锚点的容差（±20%）
const MIN_ACTORS_REPLAY_FLOOR = Number(arg('replay-actors-floor', '0.60')); // r311：自适应目标选择+吟唱起手修复后短段实测 ~90%（官服 89.2%），底线由 0.18 收严至 0.60
                                                         // r301 回放语境 actors 的物理下限（官服锚点 89.2%；
                                                         //   回放重发官服已死窗口的 targetId，空 actors 帧按定义无法产出，
                                                         //   官服原生客户端在怪死后立刻换目标——重放器没有这个自适应。
                                                         //   收严路线：--pin 分段复原 + 全长回放复测后再提（HANDOVER §三.3/.4）。
if (!IN) { console.error('need --in <traffic.jsonl>'); process.exit(2); }

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
let rules = { msgs: {}, s2c111: null, s2c13: null };
try { rules = JSON.parse(readFileSync(RULES, 'utf8')); } catch { console.log('WARN rules missing -> ' + RULES); }
// b46a：自身/友方技能集合（SkillData.mainAttrScope ∈ T0/T3/T5 且 needTarget=0）。
// 官服 s1 20007001×27 / f1012 20007001/20005001：自动战斗 targetId=当前怪，但 targetList 只含
// 自己/友方，S2C_111.actors 不得出现怪（^M\d）且 attackType=0。
const friendlySkillIds = new Set();
try {
  const skillPath = 'server/data/config/SkillData.txt';
  if (existsSync(skillPath)) {
    const lines = readFileSync(skillPath, 'utf8').split('\n');
    const hdr = lines[0].replace(/\r$/, '').split(String.fromCharCode(96));
    const ix = (k) => hdr.indexOf(k);
    const iReal = ix('realId'), iScope = ix('mainAttrScope'), iNeed = ix('needTarget');
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].replace(/\r$/, '').split(String.fromCharCode(96));
      const real = String(c[iReal] ?? '').trim();
      if (!real) continue;
      const scope = String(c[iScope] ?? '').trim();
      const need = String(c[iNeed] ?? '').trim() === '1';
      if (!need && (scope === 'T0' || scope === 'T3' || scope === 'T5')) friendlySkillIds.add(real);
    }
  }
} catch {}

const failures = [];
const warns = [];
const observes = []; // r301：探针语境下只观测不判定的官服锚点（四态分布 / SUCCESS hurt 中位）
const seen = new Map();
let frames = 0;
const s = { n111: 0, withActors: 0, sing: new Map(), dir: new Map(), ar: new Map(), succHurt: [], critHurt: [], friendlyN: 0, friendlyBad: [] };
// r301：每技能对怪伤害（官服锚点见 rules.s2c111SkillHurt）。配对方式与 gen-official-rules.mjs 一致：
// C2S_111 记 skillId，S2C_111 优先用帧自身回显的 skillId。
const sh = { cur: '', bySkill: new Map() };
const m13 = { n: 0, one: 0 };
const bump = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);

for (const line of readFileSync(IN, 'utf8').split('\n')) {
  if (!line) continue;
  let f; try { f = JSON.parse(line); } catch { continue; }
  const dir = f.dir ?? (f.kind === 'c2s' ? 'C2S' : 'S2C');
  const id = Number(f.msgId ?? f.id);
  frames++;
  bump(seen, dir + '_' + id);
  if (dir === 'C2S' && id === 111) {
    const skC = String(f.data?.skillId ?? '').trim();
    if (skC) sh.cur = skC;
  } else if (dir === 'S2C' && id === 111) {
    s.n111++;
    const d = f.data;
    if (d) {
      if (Array.isArray(d.actors) && d.actors.length > 0) s.withActors++;
      bump(s.sing, d.startSing ?? 'absent');
      bump(s.dir, d.dir ?? 'absent');
      // r296：attackResult 四态 + SUCCESS hurt 区间（官服锚点见 docs/official-parity-diff.md §四）
      const skFrame = String(d.skillId ?? '').trim() || sh.cur;
      if (friendlySkillIds.has(skFrame)) {
        s.friendlyN++;
        const leaked = (d.actors ?? []).some((a) => /^M\d/.test(String(a.id ?? '')));
        const badType = Number(d.attackType ?? 0) === 1;
        if (leaked || badType) s.friendlyBad.push(skFrame + (leaked ? ':monster-actor' : '') + (badType ? ':attackType=1' : ''));
      }
      if (Array.isArray(d.actors)) {
        for (const a of d.actors) {
          if (skFrame && /^M\d/.test(String(a.id)) && Number(a.attackResult ?? 1) === 1 && Number(a.hurt ?? 0) > 0) {
            if (!sh.bySkill.has(skFrame)) sh.bySkill.set(skFrame, []);
            sh.bySkill.get(skFrame).push(Number(a.hurt));
          }
          const ar = Number(a.attackResult ?? 1);
          s.ar.set(ar, (s.ar.get(ar) ?? 0) + 1);
          const h = Number(a.hurt ?? 0);
          // r311：汇总 SUCCESS hurt 区间 [100,500] 只统计玩家对怪伤害（^M\d），
          // 否则怪打玩家（官服 4~5 伤）占 66% 样本会把混合中位数拉到 5（官服抓包本身也会被误杀）。
          if (/^M\d/.test(String(a.id))) {
            if (ar === 1 && h > 0) s.succHurt.push(h);
            if (ar === 2) s.critHurt.push(h);
          }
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
  const actorsFloor = REPLAY ? MIN_ACTORS_REPLAY_FLOOR : MIN_ACTORS;
  if (ratio < actorsFloor) failures.push('s2c111 actors ratio ' + ratio.toFixed(3) + ' < ' + actorsFloor + ' (official 0.892, ours n=' + s.n111 + (REPLAY ? ', replay replayed-id window' : '') + ')');
  // r296：四态分布（官服 1:92% 6:4.5% 3:2.1% 2:0.65%）—— 偏差容差 ±8pp（回放窗口泊松噪声）
  // r301：仅回放语境判定；探针语境只 OBSERVE（lv1 裸号伤低、GM 场景改 crit，锚点不同构）
  const arTotal = [...s.ar.values()].reduce((x, y) => x + y, 0);
  if (arTotal >= 100) {
    const off = { 1: 0.92, 6: 0.045, 3: 0.021, 2: 0.0065 };
    for (const [ar, ratio0] of Object.entries(off)) {
      const mine = (s.ar.get(Number(ar)) ?? 0) / arTotal;
      if (!REPLAY) { observes.push(`attackResult=${ar} ${(mine * 100).toFixed(1)}% vs official ${(ratio0 * 100).toFixed(1)}%`); continue; }
      if (Math.abs(mine - ratio0) > 0.08) failures.push(`s2c111 attackResult=${ar} ratio ${mine.toFixed(3)} vs official ${ratio0} (dev > 0.08)`);
    }
  }
  // SUCCESS hurt 中位区间（官服技能 152~226）—— 同上，仅回放语境判定
  if (s.succHurt.length >= 20) {
    s.succHurt.sort((a, b) => a - b);
    const med = s.succHurt[Math.floor(s.succHurt.length / 2)];
    if (!REPLAY) observes.push(`SUCCESS hurt median ${med} (official skill 152~226, n=${s.succHurt.length})`);
    else if (med < HURT_MIN || med > HURT_MAX) failures.push(`s2c111 SUCCESS hurt median ${med} outside [${HURT_MIN},${HURT_MAX}] (official skill 152~226, n=${s.succHurt.length})`);
  }
} else warns.push('s2c111 n=' + s.n111 + ' < 20, actors ratio skipped');

// ②b r301：每技能伤害对官服锚点（仅回放语境）。官服同一把法杖四个技能中位 152/205/226/403，
//   聚合中位会被样本最多的技能带偏（奥术风暴占 70%），必须按技能判，否则技能系数漏乘查不出来。
if (REPLAY) {
  const anchor = rules.s2c111SkillHurt?.skills ?? {};
  for (const [sk, off] of Object.entries(anchor)) {
    if (Number(off.n) < 20) continue;
    const v = sh.bySkill.get(sk) ?? [];
    if (v.length < 10) { warns.push(`skill ${sk} samples in ours n=${v.length} < 10 (official n=${off.n} med=${off.med}) — 该技能未在回放窗口出现`); continue; }
    v.sort((a, b) => a - b);
    const med = v[Math.floor(v.length / 2)];
    const dev = Math.abs(med - off.med) / off.med;
    observes.push(`skill ${sk} hurt median ${med} vs official ${off.med} (dev ${(dev * 100).toFixed(1)}%, n=${v.length})`);
    if (dev > SKILL_HURT_TOL) failures.push(`skill ${sk} hurt median ${med} vs official ${off.med} dev ${(dev * 100).toFixed(1)}% > ${(SKILL_HURT_TOL * 100).toFixed(0)}% (n=${v.length})`);
  }
} else if (sh.bySkill.size) {
  const parts = [...sh.bySkill.entries()].map(([k, v]) => { v.sort((a, b) => a - b); return k + ':' + v[Math.floor(v.length / 2)]; });
  observes.push('per-skill hurt medians ' + parts.join(' '));
}

// ②c b46a：自身/友方技能 S2C_111 不得把当前怪并入 actors（仅回放语境判定）
if (REPLAY && friendlySkillIds.size) {
  if (s.friendlyBad.length) failures.push('friendly skill S2C_111 leaked monster actor/attackType=1: ' + [...new Set(s.friendlyBad)].join(','));
  if (s.friendlyN) observes.push('friendly skill S2C_111 actors non-monster x' + s.friendlyN);
}

// ③ S2C_13 单点帧（官服从不发 1 点移动）
if (m13.n && m13.one === m13.n) failures.push('s2c13 all ' + m13.n + ' frames have points=1 (client reads points[1])');
else if (m13.one > 0) warns.push('s2c13 points=1 x' + m13.one + '/' + m13.n);

console.log("frames=" + frames + " s2c111=" + s.n111 + " (actors " + s.withActors + " = " + (s.n111 ? ((s.withActors / s.n111) * 100).toFixed(1) : "0") + "%) s2c13=" + m13.n)
for (const o of observes) console.log('OBSERVE (' + (REPLAY ? 'replay' : 'probe') + '-context, not gating) ' + o);
for (const w of warns) console.log('WARN ' + w);
for (const f of failures) console.log('FAIL ' + f);
const verdict = failures.length ? 'OFFICIAL_PARITY_FAIL' : (warns.length ? 'OFFICIAL_PARITY_WARN' : 'OFFICIAL_PARITY_GREEN');
console.log('VERDICT=' + verdict + ' fail=' + failures.length + ' warn=' + warns.length);
process.exit(failures.length ? 1 : 0);
