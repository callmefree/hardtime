// r301 官服技能伤害系数提取：从官服实录反解「每个技能对怪的实际伤害 / 官服攻击面板中值」。
//
// 为什么需要它：官服 S2C_111 的 actors[].hurt 是按技能分别算的（同一把法杖、同一等级，
// 奥术风暴中位 152 / 烈焰冲击 206 / 火球术 226 / 炎爆术 405，20261124-s1 全量 2227 条 SUCCESS
// monster actor）。我方 r300 之前 hurt = 攻击掷值 × 状态倍率，**没有技能系数** ⇒ 中位 72，
// 只有官服的 1/2 ~ 1/5。技能系数既不在 SkillData 列里（Parameter 是 8.5%;5 这种界面参数），
// 也没有公式表（server/data/config 无 Formula*/Cal* 表），唯一真值来源就是官服实录。
//
// 方法（可复现、可审计）：
//   ① 官服 C2S_111 的 skillId 配对后面最近的 S2C_111 帧（同连接顺序流）；
//   ② 只取「monster id + attackResult=1(SUCCESS) + hurt>0」的 actor —— 排掉未命中/招架/暴击/被怪打；
//   ③ 每个技能取 hurt 中位数（中位数对暴击/招架尾部稳健，演练窗重跑稳定在 ±3 内）；
//   ④ 官服攻击面板取 S2C_3 attrs 的 net_minAttack(1) / net_maxAttack(3)，系数 = 中位 hurt / 面板中值；
//   ⑤ 只有样本 n>=20 的技能入表（少于 20 条统计不稳，宁愿不写）。
//
// 用法：node tools/extract-skill-coef.mjs [--in captures/official/20261124-s1/frames.jsonl] [--out server/data/skill-damage-coef.json] [--min 20]
import { readFileSync, writeFileSync } from 'node:fs';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('in', 'captures/official/20261124-s1/frames.jsonl');
const OUT = arg('out', 'server/data/skill-damage-coef.json');
const MIN = Number(arg('min', '20'));

const root = protobuf.loadSync('proto/hot/gamepb.proto');
const msgmap = JSON.parse(readFileSync('proto/hot/msgmap.json', 'utf8'));
const tReq111 = root.lookupType(msgmap.req['111']);
const tResp111 = root.lookupType(msgmap.resp['111'] ?? msgmap.s2c?.['111']);
const tResp3 = root.lookupType(msgmap.resp['3']);

const frames = readFileSync(IN, 'utf8').split('\n');
const perSkill = new Map();
let atkPanel = null;
let curSkill = '';
let paired = 0;
let actors = 0;

for (const line of frames) {
  if (!line.trim()) continue;
  const f = JSON.parse(line);
  const b = Buffer.from(f.hex, 'hex');
  if (f.dir === 'C2S') {
    if (b.length < 8 || b.readUInt16LE(2) !== 3 || b.readUInt16LE(4) !== 111) continue;
    const o = tReq111.toObject(tReq111.decode(b.subarray(8)), { longs: false, defaults: false });
    curSkill = String(o.skillId ?? '');
    continue;
  }
  if (b.length < 14 || b.readUInt16LE(4) !== 3) continue;
  const id = b.readUInt16LE(6);
  // 官服攻击面板（S2C_3 attrs：1=net_minAttack / 3=net_maxAttack）
  if (id === 3 && !atkPanel) {
    const o = tResp3.toObject(tResp3.decode(b.subarray(14)), { longs: false, defaults: false });
    const map = new Map((o.attrs ?? []).map((a) => [String(a.key), Number(a.value)]));
    if (Number.isFinite(map.get('1')) && Number.isFinite(map.get('3'))) {
      atkPanel = { min: map.get('1'), max: map.get('3'), mid: (map.get('1') + map.get('3')) / 2 };
    }
    continue;
  }
  if (id !== 111) continue;
  const o = tResp111.toObject(tResp111.decode(b.subarray(14)), { longs: false, defaults: false });
  // 帧自身也带 skillId（官服回显），优先用帧上的；没有就用最近一次 C2S 的
  const sk = String(o.skillId ?? '').trim() || curSkill;
  if (!sk) continue;
  for (const a of o.actors ?? []) {
    if (!/^M\d/.test(String(a.id))) continue;            // 只统计「玩家打怪」
    if (Number(a.attackResult ?? 1) !== 1) continue;      // 只取 SUCCESS（排 DODGE/ZHAOJIA/CRIT）
    const h = Number(a.hurt ?? 0);
    if (!(h > 0)) continue;
    actors++;
    if (!perSkill.has(sk)) perSkill.set(sk, []);
    perSkill.get(sk).push(h);
    paired++;
  }
}
if (!atkPanel) { console.error('FAIL 未能从官服 S2C_3 取到攻击面板 attrs(1/3)'); process.exit(1); }

const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const skills = {};
const skipped = [];
for (const [sk, v] of [...perSkill.entries()].sort((a, b) => b[1].length - a[1].length)) {
  if (v.length < MIN) { skipped.push(sk + 'x' + v.length); continue; }
  const m = med(v);
  skills[sk] = {
    n: v.length,
    hurtMedian: m,
    hurtMin: Math.min(...v),
    hurtMax: Math.max(...v),
    // 系数 = 官服该技能伤害中位 / 官服攻击面板中值（我方 combatStatsOf 的掷值区间与官服 58~90 同档）
    coef: Number((m / atkPanel.mid).toFixed(4)),
  };
}
const out = {
  note: 'r301 官服技能伤害系数（tools/extract-skill-coef.mjs 生成，勿手改）。coef = 官服该技能 SUCCESS 对怪伤害中位 / 官服攻击面板中值。缺省技能系数 = 1（= 纯攻击掷值，官服未见样本）。',
  source: IN,
  atkPanel,
  generatedAt: new Date().toISOString(),
  sampleActors: actors,
  skills,
  skipped: skipped.join(' '),
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const n = Object.keys(skills).length;
console.log(`SKILL_COEF_OK skills=${n} actors=${actors} atkPanel=${atkPanel.min}~${atkPanel.max}(mid ${atkPanel.mid}) skipped=${skipped.join(',') || '-'} -> ${OUT}`);
for (const [k, v] of Object.entries(skills)) console.log(`  ${k} n=${v.n} hurtMed=${v.hurtMedian} [${v.hurtMin}..${v.hurtMax}] coef=${v.coef}`);
if (!n) process.exit(1);
