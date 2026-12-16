// 21F 静态门禁：监狱副本（f1012）援助小伙伴 洛瑞安/塞勒纳斯的接线与通道选择。
//
// 钉的是「回归会静默消失」的四件事：
//   ① 表存在且两条行正确（名字/血量/间隔）；
//   ② 服务端模块导出决策函数；
//   ③ index.ts 四类帧（16 刷出 / 14 跟随 / 111 参战 / 21 清理）与 spawnForMap+playerTick 接线；
//   ④ 通道选择证据：二人不在 MonsterData / ZhaoHuanWuData（否则客户端名字来源会变，改走怪物或跟随兽）。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
const need = (cond, msg) => { if (!cond) fails.push(msg); };

const tbl = path.join(ROOT, 'server', 'data', 'config', 'FubenCompanionData.txt');
// server/data/ 不进 git（.gitignore），干净 checkout 只靠模块内置兜底；表存在时再校验一遍行内容。
const HAS_TABLE = existsSync(tbl);
let rows = [];
if (HAS_TABLE) {
  const lines = readFileSync(tbl, 'utf8').split('\n');
  const head = (lines[0] || '').split(String.fromCharCode(96)).map((s) => s.trim());
  const idx = (n) => head.indexOf(n);
  for (let i = 2; i < lines.length; i++) {
    const f = lines[i].split(String.fromCharCode(96));
    if (f[0] && f[0].trim()) rows.push(f);
  }
  const f1012 = rows.filter((r) => r[idx('mapId')] === 'f1012');
  need(f1012.length === 2, 'f1012 应有 2 行，实际 ' + f1012.length);
  const names = f1012.map((r) => r[idx('name')]);
  need(names.includes('洛瑞安') && names.includes('塞勒纳斯'), '名字必须是 洛瑞安/塞勒纳斯，实际 ' + names.join(','));
  const hp = Object.fromEntries(f1012.map((r) => [r[idx('name')], Number(r[idx('maxHp')])]));
  need(hp['洛瑞安'] === 1654 && hp['塞勒纳斯'] === 1609, '血量应为 1654/1609，实际 ' + JSON.stringify(hp));
  for (const r of f1012) {
    need(Number(r[idx('attack')]) > 0, r[idx('name')] + ' attack 必须 > 0');
    const it = Number(r[idx('attackIntervalMs')]);
    need(it >= 1000 && it <= 2000, r[idx('name')] + ' attackIntervalMs 应在 1~2s，实际 ' + it);
  }
}

const mod = path.join(ROOT, 'server', 'src', 'modules', 'shared', 'fuben', 'companions.ts');
need(existsSync(mod), 'companions.ts 模块缺失');
if (existsSync(mod)) {
  const src = readFileSync(mod, 'utf8');
  for (const fn of ['companionDefsOf', 'spawnCompanions', 'companionStep', 'companionDir', 'companionSkillListOf', 'companionSkillQuickOf']) {
    need(src.includes('export function ' + fn), '模块缺导出 ' + fn);
  }
  need(src.includes('../../../../data/config/FubenCompanionData.txt'), '模块表路径深度错（应为 ../../../../data/config）');
  need(src.includes('const FALLBACK: CompanionDef[] = ['), '模块缺内置兜底（server/data 不进 git，CI 必须能刷出）');
  need(src.includes("name: '洛瑞安'") && src.includes("name: '塞勒纳斯'"), '内置兜底缺 洛瑞安/塞勒纳斯');
  need(src.includes('maxHp: 1654') && src.includes('maxHp: 1609'), '内置兜底血量应为 1654/1609');
}

const index = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
need(/ctx\.send\(16, wvAroundPlayer\(views\), 0, 0\)/.test(index), 'index 缺 S2C_16 刷出');
need(/ctx\.send\(21, wvIdsMsg\(list\.map/.test(index), 'index 缺 S2C_21 清理');
need(/ctx\.send\(13, wvMoveReq\(a\.id/.test(index), 'index 缺 S2C_13 多点路径跟随');
need(index.includes('summonStepPoints(a.fromX, a.fromY, a.x, a.y)'), 'index 伙伴移动未复用 summonStepPoints 多点格心帧');
need(index.includes('const pts = path.length > 2 ? [path[0], path[path.length - 1]] : path'), 'index 伙伴 13 帧未收敛为首尾两点（THING_USER 客户端只读 points[1]）');
need(!/ctx\.send\(14, wvMoveReq\(a\.id/.test(index), 'index 仍对伙伴发 S2C_14 单点（batch46B 已改 13）');
need(/ctx\.send\(19, wvPositionResp\(a\.id/.test(index), 'index 缺掉队兜底 S2C_19');
need(/ctx\.send\(111, \{[\s\S]{0,400}FUBEN COMPANION HIT/.test(index) || index.includes('FUBEN COMPANION HIT'), 'index 缺 S2C_111 参战');
need(index.includes('spawnFubenCompanions(ctx);'), 'spawnForMap 未接线 spawnFubenCompanions');
need(index.includes('companionTick(ctx, now)'), 'playerTick 未接线 companionTick');
// batch47：跟随帧单独 200ms 定时器（1s tick 跟不上玩家 5 格/秒，实测表现为伙伴走走停停/掉队瞬移）。
need(index.includes('companionFollowTick(ctx)'), 'index 缺 companionFollowTick 跟随帧接线');
need(index.includes('ctx.companionTimer = setInterval('), 'index 缺伙伴 200ms 跟随定时器');
need(index.includes('COMPANION_FOLLOW_MS'), 'index 跟随定时器未用 COMPANION_FOLLOW_MS');
need(!/if \(followD > c\.def\.followDistance\)/.test(index), 'index 仍按 followDistance 提前停步（batch47 已改为走到站位格）');
need(index.includes('clearFubenCompanions(ctx, prevMap'), '换图未接线 clearFubenCompanions');
need(index.includes("from './modules/shared/fuben/companions.ts'"), 'index 未 import companions 模块');
// batch46D1：S2C_16 带 skillQuick + 真实 HP/MP 状态；治疗伙伴后走 S2C_11 通道。
need(index.includes('skillQuick: companionSkillQuickOf(c.def)'), 'index companionView 缺 skillQuick（batch46D1）');
need(index.includes('skillList: companionSkillListOf(c.def)'), 'index companionView 未用抓包对齐的 skillList（batch46D1）');
need(index.includes('currMp: c.mp') && index.includes('maxMp: c.maxMp'), 'index companionView 未用真实 MP 状态（batch46D1）');
const combat = readFileSync(path.join(ROOT, 'server', 'src', 'modules', 'combat_scene', 'index.ts'), 'utf8');
need(/export function pushCompanionAttrs\(/.test(combat), 'combat_scene 缺伙伴 S2C_11 下发通道 pushCompanionAttrs');
need(combat.includes('pushCompanionAttrs(ctx, h.owner, h.companion'), '治疗伙伴后未调用 S2C_11 下发通道（batch46D1）');
// batch46D2：伙伴技能轮转（skillQuick 顺序 / CD / 扣蓝 / 46C 友方通道）。
for (const fn of ['companionSkillMetasOf', 'companionSkillCooldownMs', 'companionHealBaseOf']) {
  need(readFileSync(mod, 'utf8').includes('export function ' + fn), 'companions 模块缺导出 ' + fn + '（batch46D2）');
}
need(index.includes('companionSkillMetasOf(c.def)'), 'index companionTick 未接 skillQuick 技能轮转（batch46D2）');
need(index.includes('companionSkillCooldownMs(meta)'), 'index 技能轮转未接 CD 计算（batch46D2）');
need(index.includes('companionCastSkill(ctx, c, meta.realId'), 'index 技能轮转未走 combat_scene 结算出口（batch46D2）');
need(/export function companionCastSkill\(/.test(combat), 'combat_scene 缺伙伴技能结算出口 companionCastSkill（batch46D2）');
need(combat.includes("pushCompanionAttrs(owner, owner, cp, ['mp'])"), '伙伴施法未推 S2C_11 扣蓝（batch46D2）');
need(combat.includes('pushBuffToCompanion(owner, rec.owner'), '伙伴技能增益未复用 46C 伙伴 buff 112 通道（batch46D2）');

// 通道证据：二人不得出现在怪物/召唤物表（否则客户端名字来源改走 S2C_17 / S2C_46）
for (const name of ['MonsterData.txt', 'ZhaoHuanWuData.txt']) {
  const p = path.join(ROOT, 'server', 'data', 'config', name);
  if (!existsSync(p)) continue;
  const txt = readFileSync(p, 'utf8');
  need(!txt.includes('洛瑞安') && !txt.includes('塞勒纳斯'), name + ' 出现了洛瑞安/塞勒纳斯：通道结论失效，重审 16/46/17 选择');
}

if (fails.length) {
  console.error('COMPANION_GATE_RED\n - ' + fails.join('\n - '));
  process.exit(1);
}
console.log('COMPANION_GATE_GREEN table=' + (HAS_TABLE ? 'yes' : 'fallback') + ' rows=' + rows.length + ' wiring=16/13+19/111/21/skillQuick/11/46D2-rotation');
