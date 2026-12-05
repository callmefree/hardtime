#!/usr/bin/env node
/**
 * 官服击杀收益统计（Stage 0 取证工具，只读）。
 *
 * 用途：把 captures/official/<run>/frames.jsonl 与配置表对起来，算出「每杀经验 / 绑金 / 掉落件数 / 掉落池」，
 *      作为 r316 Stage 1/2 改码前后的回归基线。**不做任何拟合**，只把官服帧里已有的数字摊开。
 *
 * 用法：
 *   node tools/official-kill-stats.mjs --in captures/official/20261124-s1/frames.jsonl
 *   node tools/official-kill-stats.mjs --in <run>/frames.jsonl --decoded <run>/frames-decoded.jsonl
 *   node tools/official-kill-stats.mjs --in ... --json          # 机器可读
 *
 * 口径要点（踩过的坑，改代码前先读）：
 *   1) 击杀判据 = S2C_111 里 `death==1 && monsterExp>0`。只判 death 会把重复播报的死亡帧重复计数
 *      （1902 有 5934 个 406 帧但只有 183 次真击杀，按帧算会放大 32 倍）。
 *   2) 经验取 S2C_111 的 `monsterExp`（死亡帧恒等于单杀经验），不是 S2C_406 的解析值——
 *      两者一致时互为交叉验证，不一致要单独报。
 *   3) 绑金/掉落取 S2C_18 `AroundItem.itemList`，**按 uuId 去重**：同一件掉落会被重复推送。
 *   4) 怪物 tId 靠 S2C_17 `AroundMonster.monsterMsgList` 的 id→tId 映射回填；映射不到计为 `?`。
 *   5) 406 的**每一帧就是一次击杀**，不需要按日志串去重。曾按 `time@tId@...` 去重得到 2879 条、
 *      掉率 0.578，是错的：日志文本里带的是秒级时间，同一秒的多次击杀文本完全相同会被误合并
 *      （1902 实测 5934 帧里 817 条是「同文本不同毫秒」的真击杀）。按帧算 0.3982、按 (ms|log) 去重算 0.3948，
 *      差 <1% ⇒ **按帧算**（少数真重发会被算成击杀，但影响在 1% 以内，不影响量级判定）。
 *   6) **111 与 406 是两套事件集，不能混算**（1902 实测：111 活跃 68 秒 / 406 活跃 1523 秒 / 共享秒 0）。
 *      主动打怪样本（s1/1948）没有 406；托管样本（1902/relogin）的 111 只广播玩家身边的怪（1902 全窗口仅 9 个 actor id）。
 *      权威口径：**主动看 111，托管看 406**。脚本两个都算，由调用方按语境取，不要加总、不要平均。
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import protobuf from 'protobufjs';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes('--' + k);

const IN = arg('in');
if (!IN || !existsSync(IN)) { console.error('need --in <frames.jsonl>'); process.exit(2); }
const RUN = path.dirname(IN);
const DECODED = arg('decoded', path.join(RUN, 'frames-decoded.jsonl'));
const TABLE = arg('table', 'hot');
const OUT_JSON = arg('json-out', '');

const root = protobuf.loadSync(TABLE === 'hot' ? 'proto/hot/gamepb.proto' : 'proto/hot/gamepb.proto');

// —— 配置表（我方拷贝，与客户端 bin 里 MonsterData 的 exp/lv/lootId 一致，见 docs/r316-plan.md §2.2） ——
function readTable(name) {
  const p = `server/data/config/${name}.txt`;
  if (!existsSync(p)) return [];
  const lines = readFileSync(p, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const hdr = lines[0].split('`');
  const out = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i]) continue;
    const c = lines[i].split('`');
    if (!c[0]) continue;
    const row = {};
    for (let j = 0; j < hdr.length; j++) row[hdr[j]] = c[j] ?? '';
    out.push(row);
  }
  return out;
}

const monCfg = new Map();
for (const r of readTable('MonsterData')) {
  monCfg.set(String(r.id), { lv: Number(r.lv), exp: Number(r.exp), name: r.name, lootId: r.lootId, dropCreateRule: r.dropCreateRule });
}

// —— 帧读取 ——
// 只有原始 frames.jsonl（含 8/14 字节客户端帧头）时，先自动跑一次 rec-decode 到 /workspace/.tmp，
// 避免把「解码」这一步隐式塞进统计脚本里又当黑盒（解码逻辑只在 rec-decode.mjs 一处）。
function* frames() {
  let src = DECODED;
  if (!existsSync(src)) {
    const tmp = arg('decoded-out', '/workspace/.tmp/official-kill-stats/' + path.basename(RUN) + '.jsonl');
    mkdirSync(path.dirname(tmp), { recursive: true });
    execFileSync('node', ['tools/rec-decode.mjs', '--in', IN, '--out', tmp, '--table', TABLE], { stdio: 'ignore' });
    src = tmp;
  }
  const lines = readFileSync(src, 'utf8').split('\n');
  for (const l of lines) {
    if (!l) continue;
    let r; try { r = JSON.parse(l); } catch { continue; }
    if (r.code) continue; // 错误回包帧的 hex 不是正常 payload，解码会越界（r316 实测 111 帧 RangeError）
    // 只统计服务端下发帧：msgId 111 两个方向都存在（C2S_111=ReleaseSkill 请求 / S2C_111=ReleaseSkillResp 广播），
    // 不挡方向会把 2534 个 C2S 帧按 resp 解码算出 "invalid wire type 7" 假失败（r316 实测）。
    if (r.dir !== 'S2C') continue;
    yield r;
  }
}

const t111 = root.lookupType('ReleaseSkillResp');
const t17 = root.lookupType('AroundMonster');
const t18 = root.lookupType('AroundItem');
const t406 = root.lookupType('GuaJiLog');
const t699 = root.lookupType('WholeHuanHuaResp');
const t721 = root.lookupType('TeamFuBenStatus');
const t941 = root.lookupType('DreamPanelInfo');

const dec = (t, hex) => { try { return t.decode(Buffer.from(hex, 'hex')); } catch { return null; } };

const inst = new Map();          // actorId -> tId
const kills = new Map();         // tId -> count
const expByMon = new Map();      // tId -> Map(exp -> count)
const drops = new Map();         // uuId -> {tId, count}
const g406 = new Map();          // 去重后的 406 日志串 -> {tId, exp, money, items}
let frames111 = 0, deathFrames = 0, fail111 = 0, fail406 = 0, frames406 = 0;
const extras = { huanhua699: null, teamFuben721: null, dream941: null };

for (const r of frames()) {
  if (r.msgId === 17) {
    const o = dec(t17, r.hex); if (!o) continue;
    for (const m of o.monsterMsgList || []) if (m.id) inst.set(String(m.id), String(m.tId));
  } else if (r.msgId === 111) {
    frames111++;
    const o = dec(t111, r.hex); if (!o) { fail111++; continue; }
    for (const a of o.actors || []) {
      if (a.death !== 1) continue;
      deathFrames++;
      const exp = Number(a.monsterExp || 0);
      if (exp <= 0) continue;                       // 只有带经验的死亡帧才算一次真击杀
      const tid = inst.get(String(a.id)) || '?';
      kills.set(tid, (kills.get(tid) || 0) + 1);
      if (!expByMon.has(tid)) expByMon.set(tid, new Map());
      const m = expByMon.get(tid); m.set(exp, (m.get(exp) || 0) + 1);
    }
  } else if (r.msgId === 18) {
    const o = dec(t18, r.hex); if (!o) continue;
    for (const it of o.itemList || []) if (it.uuId) drops.set(it.uuId, { tId: String(it.tId), count: Number(it.count || 0) });
  } else if (r.msgId === 406) {
    frames406++;
    const o = dec(t406, r.hex); if (!o) { fail406++; continue; }
    const log = String(o.log || '');
    const mm = log.match(/@(Mb\d+)@([^@]*)/);
    if (!mm) continue;
    // 每一帧 = 一次击杀（见头注释第 5 条）；同文本不同毫秒是真击杀，不能按文本去重
    const key = r.ms + '|' + log;
    if (g406.has(key)) continue;
    const exp = { tId: mm[1], exp: 0, money: 0, items: [] };
    for (const seg of mm[2].split(';')) {
      const [k, v] = seg.split(',');
      const c = Number(v || 0);
      if (k === '10010') exp.exp = c;
      else if (k === '10002') exp.money = c;
      else if (k) exp.items.push({ tId: k, count: c });
    }
    g406.set(key, exp);
  } else if (r.msgId === 699) {
    const o = dec(t699, r.hex); if (o && !extras.huanhua699) extras.huanhua699 = (o.huanHua || []).map((x) => x.id);
  } else if (r.msgId === 721) {
    const o = dec(t721, r.hex); if (o && !extras.teamFuben721) extras.teamFuben721 = (o.teamFubenlist || []).map((x) => ({ strValue: x.strValue, intValue: x.intValue, intValue2: x.intValue2, intValue3: x.intValue3, intValue4: x.intValue4 }));
  } else if (r.msgId === 941) {
    const o = dec(t941, r.hex); if (o && !extras.dream941) extras.dream941 = { items: o.items, profitPreview: o.profitPreview };
  }
}

// —— 汇总 ——
const totalKills = [...kills.values()].reduce((a, b) => a + b, 0);
let moneySum = 0, moneyN = 0, matSum = 0, matN = 0;
const pool = new Map();
for (const { tId, count } of drops.values()) {
  if (tId === '10002') { moneySum += count; moneyN++; continue; }
  matSum += count; matN++;
  pool.set(tId, (pool.get(tId) || 0) + count);
}
const perMon = [...kills.entries()].sort((a, b) => b[1] - a[1]).map(([tId, n]) => {
  const cfg = monCfg.get(tId);
  const exps = [...(expByMon.get(tId) || new Map()).entries()].sort((a, b) => b[1] - a[1]);
  return {
    tId, kills: n, name: cfg?.name ?? '', lvCfg: cfg?.lv ?? null, expCfg: cfg?.exp ?? null, lootId: cfg?.lootId ?? '',
    expSeen: exps.map(([v, c]) => ({ value: v, n: c })),
    expDelta: cfg ? exps.map(([v]) => v - cfg.exp) : [],
  };
});
const drop406 = { kills: g406.size, expPerKill: 0, moneyPerKill: 0, matPerKill: 0, pool: {} };
{ let e = 0, mo = 0, ma = 0; const p = new Map();
  for (const x of g406.values()) { e += x.exp; mo += x.money; for (const it of x.items) { ma += it.count; p.set(it.tId, (p.get(it.tId) || 0) + it.count); } }
  if (g406.size) { drop406.expPerKill = +(e / g406.size).toFixed(4); drop406.moneyPerKill = +(mo / g406.size).toFixed(4); drop406.matPerKill = +(ma / g406.size).toFixed(4); }
  drop406.pool = Object.fromEntries([...p.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / (g406.size || 1)).toFixed(4)]));
}

const out = {
  in: IN, decoded: DECODED,
  frames: { f111: frames111, deathFrames, f406: frames406, fail111, fail406, f406Unique: g406.size },
  kills: { total: totalKills, byMonster: perMon },
  perKill: {
    money: totalKills ? +(moneySum / totalKills).toFixed(4) : null,
    moneyDropRate: totalKills ? +(moneyN / totalKills).toFixed(4) : null,
    items: totalKills ? +(matSum / totalKills).toFixed(4) : null,
    itemDropRate: totalKills ? +(matN / totalKills).toFixed(4) : null,
  },
  dropPool: Object.fromEntries([...pool.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +(v / (totalKills || 1)).toFixed(4)])),
  from406: drop406,
  extras,
};
if (OUT_JSON) writeFileSync(OUT_JSON, JSON.stringify(out, null, 1));

if (flag('json')) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }

const pct = (x) => (x * 100).toFixed(2) + '%';
console.log(`official kill stats  ${IN}`);
console.log(`  frames: 111x${frames111} (death=${deathFrames}, decodeFail=${fail111})  406x${frames406} (unique=${g406.size}, decodeFail=${fail406})`);
console.log(`  kills=${totalKills}  ${perMon.map((m) => `${m.tId}x${m.kills}`).join(' ') || '-'}`);
console.log('');
console.log('  per-kill（S2C_18 按 uuId 去重）');
console.log(`    绑金 ${out.perKill.money}（掉出率 ${pct(out.perKill.moneyDropRate || 0)}）`);
console.log(`    道具 ${out.perKill.items} 件（掉出率 ${pct(out.perKill.itemDropRate || 0)}）`);
console.log('');
console.log('  每怪经验（S2C_111.monsterExp vs MonsterData.exp）');
for (const m of perMon) {
  const seen = m.expSeen.map((x) => `${x.value}x${x.n}`).join(' / ');
  const d = m.expDelta.length ? `Δ=${[...new Set(m.expDelta)].join(',')}` : 'Δ=?';
  console.log(`    ${m.tId} lv${m.lvCfg} cfgExp=${m.expCfg} 官服=${seen} ${d}  ${m.name}`);
}
console.log('');
console.log('  掉落池（每杀概率）');
const poolTop = Object.entries(out.dropPool).slice(0, 24);
for (const [k, v] of poolTop) console.log(`    ${k.padEnd(12)} ${pct(v)}`);
if (Object.keys(out.dropPool).length > poolTop.length) console.log(`    … 共 ${Object.keys(out.dropPool).length} 种`);
console.log('');
console.log('  S2C_406 口径（每帧=1 杀，按 ms+log 去重；与 111 是不同事件集，见头注释 6）');
console.log(`    kills=${drop406.kills} exp=${drop406.expPerKill} money=${drop406.moneyPerKill} items=${drop406.matPerKill}`);
