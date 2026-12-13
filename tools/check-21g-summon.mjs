#!/usr/bin/env node
// 21G 静态门禁：术士召唤物（S2C_46 THING_FOLLOWER）的通道与接线。
//
// 钉住「回归会静默消失」的五件事：
//   ① 召唤模板表行存在（术士三系 ss_xg/ss_xkxz/ss_emws × 1..60 级）；
//   ② 模块导出决策函数与 5 个技能映射；
//   ③ index.ts 四类帧（46 刷出 / 13 跟随 / 111 出手 / 21 清理）与 playerTick 接线；
//   ④ combat_scene 111 已把 call 转给 deps.onSummonCast（否则放技能只回 111）；
//   ⑤ 通道证据：邪犬/暴君在 ZhaoHuanWuData 无行 ⇒ 必须显式 fallback（客户端 addEyePets 遇未知 tId 整帧 return）。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
const need = (cond, msg) => { if (!cond) fails.push(msg); };
const SEP = String.fromCharCode(96);

const tbl = path.join(ROOT, 'server', 'data', 'config', 'ZhaoHuanWuData.txt');
if (existsSync(tbl)) {
  const lines = readFileSync(tbl, 'utf8').split('\n');
  const head = (lines[0] || '').split(SEP).map((s) => s.trim());
  const col = (n) => head.indexOf(n);
  const rows = [];
  for (let i = 2; i < lines.length; i++) {
    const f = lines[i].replace(/\r/, '').split(SEP);
    if (f[0] && f[0].trim()) rows.push(f);
  }
  const ids = new Set(rows.map((r) => String(r[col('id')] ?? '').trim()));
  for (const model of ['ss_xg', 'ss_xkxz', 'ss_emws']) {
    for (const lv of [1, 6, 10, 60]) need(ids.has(model + lv), '缺模板行 ' + model + lv);
  }
  need(![...ids].some((id) => /^xq|baojun/i.test(id)), '邪犬/暴君不应有专属模板行（本批 fallback 结论依赖这一点）');
}

const mod = path.join(ROOT, 'server', 'src', 'modules', 'combat_scene', 'summon.ts');
need(existsSync(mod), 'summon.ts 模块缺失');
if (existsSync(mod)) {
  const src = readFileSync(mod, 'utf8');
  for (const fn of ['summonSpecOf', 'summonTemplateId', 'summonTemplateOf', 'spawnSummon', 'summonStep', 'summonAttackDamage', 'summonStepPoints', 'summonCellPoint']) {
    need(src.includes('export function ' + fn), '模块缺导出 ' + fn);
  }
  for (const id of ['100005', '100006', '100007', '100017', '100018']) need(src.includes('baseSkill: ' + id), '缺召唤技能 ' + id);
  need(src.includes("'../../../data/config/"), '模块表路径深度错（应为 ../../../data/config）');
  need(src.includes('fallback:') && src.includes('ZhaoHuanWuData/MonsterData 无邪犬行'), '邪犬/暴君必须显式标 fallback');
}

const index = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
need(/summonTick\(ctx, now\)/.test(index), 'playerTick 未接线 summonTick');
need(/ctx\.send\(46, csEyePets\(\[summonRow\(s, death\)\]\)/.test(index), 'index 缺 S2C_46 刷出/更新');
need(/ctx\.send\(13, wvMoveReq\(a\.id[\s\S]{0,120}?summonStepPoints\(a\.fromX/.test(index), 'index 缺 S2C_13 跟随（须多点格心帧）');
need(!/ctx\.send\(13, wvMoveReq\(a\.id[^)]*\[\{ x: a\.x, y: a\.y \}\]/.test(index), '禁止 13 单点无 px/py 帧（客户端朝原点走）');
need(/px: Math\.round\(\(gx \+ 0\.5\) \* 60\)/.test(readFileSync(path.join(ROOT, 'server', 'src', 'modules', 'combat_scene', 'summon.ts'), 'utf8')), 'summonCellPoint 缺 px 格心×60');
need(/skillId: s\.spec\.attackSkill/.test(index), 'index 缺召唤物 S2C_111 出手');
need(/ctx\.send\(21, wvIdsMsg\(list\.map/.test(index), 'index 缺 S2C_21 清场');
need(/onSummonCast: summonOnCast/.test(index), 'deps 未注入 onSummonCast');
need(!/clearSummons\(ctx, 'map ' \+ prevMap/.test(index), '30C: 换图不得再删召唤物台账（须保留待进图重推 46）');
need(/function repushSummonsForMap\(ctx/.test(index), '30C: 缺进图重推召唤物函数');
need((index.match(/repushSummonsForMap\(ctx, changedMap\)/g)||[]).length===2, '30C: spawnForMap 两路须调 repush(带 changedMap)');
need(/leaveScene\(ctx, true\)/.test(index), '30C: joinScene 切场景须保留召唤物（keepSummons）');
need(/clearSummons\(ctx, 'leave scene'\)/.test(index), '离场未清召唤物');

const cs = readFileSync(path.join(ROOT, 'server', 'src', 'modules', 'combat_scene', 'index.ts'), 'utf8');
need(/onSummonCast\(ctx, castSkillId\)/.test(cs), 'C2S_111 未把召唤技能转给 onSummonCast');
need(cs.indexOf('onSummonCast(ctx, castSkillId)') < cs.indexOf('ctx.send(111, castBody'), 'S2C_46 必须先于 S2C_111（playPetsAction 找已存在 follower）');

if (fails.length) {
  console.log('VERDICT=SUMMON_GATE_RED');
  for (const f of fails) console.log('FAIL ' + f);
  process.exit(1);
}
console.log('SUMMON_GATE_OK');