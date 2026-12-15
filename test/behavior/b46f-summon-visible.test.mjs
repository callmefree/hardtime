// batch46F：召唤物可见问题——回血可见（S2C_11）、攻击间隔按表真实时间、warp 不再回走、宠物模板 resId 校对。
// 客户端真源：
//   · Thing.addWalkPath / HeadFollower.updateAttValue：S2C_46 更新已有实体不会触发 HP UI，
//     只有 S2C_11(attrs key=24 currHp) 经 Thing.updateAttData → HeadFollower.onHpChange 刷条；
//   · ThingFollower.addWalkPath 会把 points 全量入队，S2C_19 recorrectPos 后再发 13 [旧格→新格] 会先走回旧格；
//   · 敌方技能/普攻 1s tick 不能把 1.5s 攻击间隔向上取整成 2s。
// 修前红：旧 summonStep 用 now+intervalMs（1500 变 2000），旧 index regen 不推 11，旧 warp 发 19+13。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const mod = HAS_DATA ? await import('../../server/src/modules/combat_scene/summon.ts') : null;
const cs = HAS_DATA ? await import('../../server/src/modules/gm/charstate.ts') : null;
const idx = () => readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');

test('46F-1 回血可见：regen 动作在，index 的 regen 分支必须推 S2C_11（key24=currHp）', { skip: SKIP }, () => {
  const spec = mod.summonSpecOf('100007001');
  const s = mod.spawnSummon('p1', spec, 60, 10, 10, 0);
  assert.ok(s, '应刷出恶魔卫士');
  s.hp = s.maxHp - 100;
  const acts = mod.summonStep([s], { x: 10, y: 10 }, [], 1000);
  const regen = acts.find((a) => a.kind === 'regen');
  assert.ok(regen && regen.heal > 0 && regen.hp > s.maxHp - 100, '应产生 regen 动作');
  const src = idx();
  const helper = src.match(/function pushSummonHp\(ctx: Ctx, s: SummonState\): void \{[\s\S]*?\n\}/);
  assert.ok(helper, '缺 pushSummonHp 助手');
  assert.match(helper[0], /ctx\.send\(11, \{ id: s\.id, attrs: \[\{ key: ATT\.currHp, value: String\(/, '回血必须推 S2C_11 id=召唤物 key24');
  const regenBlock = src.match(/if \(a\.kind === 'regen'\) \{[\s\S]*?continue;\s*\}/);
  assert.ok(regenBlock, '找不到 summonTick regen 分支');
  assert.match(regenBlock[0], /pushSummonHp\(ctx, s\)/, 'regen 分支必须调用 pushSummonHp');
});

test('46F-2 攻击间隔：ss_emws60 表值 1.5s 在 1s tick 下不再被取整成 2s', { skip: SKIP }, () => {
  const spec = mod.summonSpecOf('100007001');
  const s = mod.spawnSummon('p1', spec, 60, 10, 10, 0);
  assert.ok(s);
  assert.equal(s.intervalMs, 1500, 'ss_emws60 attackSpeedVal=1.5 → 1500ms');
  s.x = 10; s.y = 10;
  const mon = [{ id: 'M1', x: 11, y: 10, hp: 999999 }];
  const times = [];
  for (let t = 1000; t <= 30000; t += 1000) {
    const acts = mod.summonStep([s], { x: 10, y: 10, lastTargetId: 'M1' }, mon, t);
    if (acts.some((a) => a.kind === 'attack')) times.push(t);
  }
  assert.ok(times.length >= 19, '30s 内 1.5s 档应出手 ≥19 次（旧实现 15 次），实际 ' + times.length);
  const avg = (times[times.length - 1] - times[0]) / (times.length - 1);
  assert.ok(avg >= 1400 && avg <= 1600, '平均间隔应贴近 1500ms，实际 ' + avg);
});

test('46F-3 warp 不回走：warp 只发 19（19 的 recorrectPos 已到位）；普通移动仍发多点 13', () => {
  const src = idx();
  const tickStart = src.indexOf('function summonTick');
  assert.ok(tickStart > 0, '找不到 summonTick');
  const tick = src.slice(tickStart);
  const warpBlock = tick.match(/if \(a\.kind === 'warp'\) \{[\s\S]*?continue;\s*\}/);
  assert.ok(warpBlock, '找不到 summonTick warp 分支');
  assert.match(warpBlock[0], /ctx\.send\(19, wvPositionResp\(a\.id, a\.x, a\.y, 0\)/, 'warp 必须发 S2C_19');
  assert.doesNotMatch(warpBlock[0], /ctx\.send\(13,/, 'warp 后不得再发 13 [旧格→新格]（ThingFollower 全点入队会先走回旧格）');
  const moveBlock = tick.match(/if \(a\.kind === 'move'\) \{[\s\S]*?continue;\s*\}/);
  assert.ok(moveBlock, '找不到 summonTick move 分支');
  assert.match(moveBlock[0], /summonStepPoints\(a\.fromX, a\.fromY, a\.x, a\.y\)/, 'move 必须保留多点格心 13 帧');
});

test('46F-4 出生帧字段 & 全宠模板 resId：46 载荷含客户端 addEyePets 全部必读字段；猎人两模板用真实 resId', { skip: SKIP }, () => {
  const body = cs.csEyePets([{ tId: 'ss_emws60', id: 'sm-p1-1', x: 11, y: 10, dir: 0, moveSpeed: 50, lv: 60, death: 0, curHp: 5010, maxHp: 5010, belongTo: 'p1' }]);
  const row = body.monsterMsgList[0];
  for (const k of ['id', 'tId', 'x', 'y', 'dir', 'moveSpeed', 'lv', 'death', 'curHp', 'maxHp', 'belongTo', 'curEnergy', 'maxEnergy']) {
    assert.ok(Object.prototype.hasOwnProperty.call(row, k), '46 行缺字段 ' + k);
  }
  assert.equal(row.curHp, '5010');
  assert.equal(row.maxHp, '5010');
  assert.equal(row.moveSpeed, 50, '客户端按 0.01*moveSpeed 解释（表 0.5 → 50）');
  assert.deepEqual(row.points, [], '出生帧无寻路点');
  const leopard = mod.summonTemplateOf('lr_bao1');
  const bear = mod.summonTemplateOf('lr_xiong1');
  assert.ok(leopard && bear, '猎人宠物模板必须在 ZhaoHuanWuData');
  assert.equal(leopard.resId, 'lieren_jl', '黑斑豹 model=lr_bao 但客户端读 resId=lieren_jl（不是 lr_bao）');
  assert.equal(bear.resId, 'lieren_airen', '寒霜熊 model=lr_xiong 但客户端读 resId=lieren_airen（不是 lr_xiong）');
});
