// 21G：术士召唤物（S2C_46 THING_FOLLOWER）——技能→模板映射、表数值、跟随/索敌/限时、接线自检。
//
// 坏样本口径（未实现时必红）：
//   ① server/src/index.ts 的玩家 Tick 必须调用 summonTick（不接 = 放技能后永远没有召唤物）；
//   ② modules/combat_scene/index.ts 的 C2S_111 必须调 deps.onSummonCast（不接 = 召唤技能只回 111）；
//   ③ summonStep 必须给出跟随/出手/到期三类动作（旧服务端没有任何召唤物 AI）；
//   ④ S2C_46 的 tId 必须是 ZhaoHuanWuData 真实行（客户端 addEyePets 遇到未知 tId 整帧 return）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA } from './_harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const skipNoData = HAS_DATA ? false : '缺少 server/data（配置表）';

const load = HAS_DATA ? await import('../../server/src/modules/combat_scene/summon.ts') : null;
const cs = HAS_DATA ? await import('../../server/src/modules/gm/charstate.ts') : null;

test('召唤技能 realId 解析：5 个术士召唤全部命中，非召唤返回 null', { skip: skipNoData }, () => {
  const { summonSpecOf } = load;
  const want = {
    '100005001': ['ss_xg', '51010001', 0],
    '100006001': ['ss_xkxz', '51006001', 0],
    '100007001': ['ss_emws', '51006001', 0],
    '100017001': ['ss_emws', '51006001', 15000],
    '100018001': ['ss_emws', '51006001', 15000],
  };
  for (const [realId, [model, attackSkill, dur]] of Object.entries(want)) {
    const s = summonSpecOf(realId);
    assert.ok(s, '未识别召唤技能 ' + realId);
    assert.equal(s.model, model, realId + ' 模板前缀');
    assert.equal(s.attackSkill, attackSkill, realId + ' 出手技能');
    assert.equal(s.durationMs, dur, realId + ' 时长');
    assert.equal(s.maxCount, 1, realId + ' 同类互斥上限');
  }
  assert.equal(summonSpecOf('10000001'), null, '普通攻击不是召唤');
  assert.equal(summonSpecOf(''), null);
  assert.ok(summonSpecOf('100017002').fallback, '邪犬/暴君必须带 fallback 标注（表里没有专属行）');
});

test('模板 id = model + 主人等级（1..60），且必须命中 ZhaoHuanWuData', { skip: skipNoData }, () => {
  const { summonTemplateId, summonTemplateOf, spawnSummon, summonSpecOf } = load;
  assert.equal(summonTemplateId('ss_emws', 1), 'ss_emws1');
  assert.equal(summonTemplateId('ss_emws', 17), 'ss_emws17');
  assert.equal(summonTemplateId('ss_emws', 999), 'ss_emws60', '等级越界夹到 60');
  assert.equal(summonTemplateId('ss_nope', 10), '', '未知模型返回空串');
  const t = summonTemplateOf('ss_emws1');
  assert.ok(t, 'ss_emws1 必须在表里');
  assert.equal(t.hp, 110, 'ZhaoHuanWuData lv1 hpVal=110');
  assert.equal(t.minAtk, 11);
  assert.equal(t.maxAtk, 17);
  assert.ok(t.intervalMs >= 600);
  const st = spawnSummon('p1', summonSpecOf('100007001'), 1, 50, 29, 1000);
  assert.ok(st, '应刷出恶魔卫士');
  assert.equal(st.tId, 'ss_emws1');
  assert.equal(st.hp, 110);
  assert.equal(st.maxHp, 110);
  assert.equal(st.expiresAt, 0, '100007 是常驻');
  const dog = spawnSummon('p1', summonSpecOf('100017001'), 10, 50, 29, 1000);
  assert.equal(dog.expiresAt, 16000, '邪犬 15s 限时');
});

test('summonStep：归队 / 索敌出手 / 到期三类动作', { skip: skipNoData }, () => {
  const { spawnSummon, summonSpecOf, summonStep } = load;
  const spec = summonSpecOf('100006001');
  const s = spawnSummon('p1', spec, 5, 10, 10, 0);
  // 主人跑远 → 必须归队（x 增或 y 增）
  const mv = summonStep([s], { x: 16, y: 10 }, [], 1000);
  assert.ok(mv.some((a) => a.kind === 'move' || a.kind === 'warp'), '应产生归队动作');
  // 主人目标旁边的怪 → 必须出手，且优先主人 target
  const s2 = spawnSummon('p1', spec, 5, 10, 10, 0);
  s2.x = 10; s2.y = 10;
  const mon = [{ id: 'M1', x: 11, y: 10, hp: 50 }, { id: 'M2', x: 9, y: 10, hp: 50 }];
  const atk = summonStep([s2], { x: 10, y: 11, lastTargetId: 'M2' }, mon, 2000);
  const hit = atk.find((a) => a.kind === 'attack');
  assert.ok(hit, '应出手');
  assert.equal(hit.targetId, 'M2', '主人目标优先（不是最近的 M1）');
  // 到期 → expire
  const s3 = spawnSummon('p1', summonSpecOf('100017001'), 10, 10, 10, 0);
  const ex = summonStep([s3], { x: 10, y: 10 }, [], 16000);
  assert.equal(ex[0].kind, 'expire');
  assert.equal(ex[0].reason, 'duration');
});

test('S2C_46 载荷：真模板行可构造，伪 tId 必须抛错（客户端整帧 return 的护栏）', { skip: skipNoData }, () => {
  const { csEyePets } = cs;
  const body = csEyePets([{ tId: 'ss_xg1', id: 'sm-p1-1', x: 3, y: 4, belongTo: 'p1', curHp: 110, maxHp: 110 }]);
  assert.equal(body.monsterMsgList.length, 1);
  const row = body.monsterMsgList[0];
  assert.equal(row.tId, 'ss_xg1');
  assert.equal(row.belongTo, 'p1');
  assert.equal(row.curHp, '110');
  assert.equal(row.maxHp, '110');
  assert.throws(() => csEyePets([{ tId: 'ss_nope1', id: 'x' }]), /ZhaoHuanWuData/);
});

test('接线自检：index.ts 玩家 Tick 调 summonTick；C2S_111 调 deps.onSummonCast', () => {
  const idx = readFileSync(path.join(ROOT, 'server/src/index.ts'), 'utf8');
  assert.match(idx, /summonTick\(ctx, now\)/, 'index.ts 必须每 tick 驱动召唤物（未接线 = 永远不会跟随/出手）');
  assert.match(idx, /onSummonCast/, 'index.ts 必须把召唤落点接进 deps');
  const csSrc = readFileSync(path.join(ROOT, 'server/src/modules/combat_scene/index.ts'), 'utf8');
  assert.match(csSrc, /onSummonCast\(ctx, castSkillId/, 'C2S_111 必须把召唤技能转给 summon 落地');
});
