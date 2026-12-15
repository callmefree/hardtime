// test/behavior/b46e-f1012-boss-skills.test.mjs —— Batch 46E：f1012 监狱四 Boss 技能映射与官服证据基线。
//
// 官服证据（/workspace/.tmp/prison1215/frames.jsonl）：
//   · Bs2020001(M452662) 24001010 起手 startSing=1 @i689，+572ms 被 60008001 眩晕打断 startSing=2 @i698（无伤害帧）；
//   · Bs2020002(M452664) 24002014 起手 @i1382，+402ms 打断 @i1387；@i1527 二次起手，首领死亡前无伤害帧；
//   · Bs2020003(M452666) 全程仅 23001001 普攻，无 24xxxxx 技能；
//   · Bs2020004(M452668) 24002016 起手 @i2751，+3225ms 伤害 startSing=0 @i2813：玩家 hurt=19、洛瑞安 3、塞勒纳斯 1，
//     同时下发 S2C_112 defenseWeaken_monster（skillId=24002 / skillUUID=24002016 / letfTime=5100 / 5s 后移除）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'config', 'MonsterData.txt'));
const CAPTURE = '/workspace/.tmp/prison1215/frames.jsonl';
const HAS_CAPTURE = existsSync(CAPTURE);

if (!HAS_DATA) {
  test('b46e :: f1012 Boss 技能（干净树跳过）', { skip: '需要 server/data 配置表' }, () => {});
} else {
  const { bossSkillFor, skillTargets, F1012_BOSS_SKILL } = await import('../../server/src/core/monster-skill.ts');

  test('b46e :: f1012 四 Boss 映射：老1/2/4 有技能，老3 无；参数按 SkillData 行', () => {
    assert.deepEqual(F1012_BOSS_SKILL, { 1: '24001010', 2: '24002014', 4: '24002016' });
    const s1 = bossSkillFor('f1012', 'Bs2020001');
    assert.ok(s1, 'Bs2020001 应有技能');
    assert.equal(s1.skillId, '24001010');
    assert.equal(s1.shape, 'sector');
    assert.ok(Math.abs(s1.radius - 20 / 6) < 1e-9, '20码÷6=3.333格');
    assert.equal(s1.castMs, 3000);
    assert.equal(s1.cdMs, 12000);
    assert.equal(s1.damagePct, 300);
    assert.ok(Math.abs(s1.distance - 10 / 6) < 1e-9, '10码÷6=1.667格');
    assert.equal(s1.releaseAt, 'self');
    const s2 = bossSkillFor('f1012', 'Bs2020002');
    assert.equal(s2?.skillId, '24002014');
    assert.equal(s2?.shape, 'circle');
    assert.equal(s2?.radius, 2, '12码÷6=2格');
    assert.equal(s2?.releaseAt, 'target');
    assert.equal(bossSkillFor('f1012', 'Bs2020003'), null, '官服无技能帧 ⇒ 保持普攻');
    const s4 = bossSkillFor('f1012', 'Bs2020004');
    assert.equal(s4?.skillId, '24002016');
    assert.equal(s4?.shape, 'circle');
    assert.equal(s4?.radius, 2);
    assert.equal(s4?.releaseAt, 'target');
    assert.equal(s4?.castMs, 3000);
    assert.equal(s4?.cdMs, 12000);
    assert.equal(s4?.damagePct, 300);
  });

  test('b46e :: 不串族：f1004 影牙映射不变；S_f1012/fmj1012 不得套用监狱技能', () => {
    assert.equal(bossSkillFor('f1004', 'Bs2004001')?.skillId, '24001010');
    assert.equal(bossSkillFor('f1004', 'Bs2004003')?.skillId, '24002015');
    assert.equal(bossSkillFor('S_f1012', 'S_Bs2013001'), null);
    assert.equal(bossSkillFor('fmj1012', 'Dmj_Bs2013001'), null);
    assert.equal(bossSkillFor('f1012', 'Fb2020001'), null, '小怪没有 Boss 技能');
  });

  test('b46e :: 范围筛选（圆形 2 格含边界，2.01 格外排除；扇形按半径+半角）', () => {
    const c = [{ id: 'in', x: 2, y: 0 }, { id: 'out', x: 2.01, y: 0 }, { id: 'near', x: 0, y: 1.5 }];
    assert.deepEqual(skillTargets('circle', 2, 60, { x: 0, y: 0 }, 0, c).map((x) => x.id), ['in', 'near']);
    assert.deepEqual(skillTargets('sector', 20 / 6, 60, { x: 0, y: 0 }, 0, [{ id: 'f', x: 3, y: 0 }, { id: 's', x: 0, y: 3 }]).map((x) => x.id), ['f']);
  });

  test('b46e :: 官服抓包基线：四 Boss 技能 / 读条时序 / 伤害 / 预警帧', { skip: HAS_CAPTURE ? false : '缺少 prison1215 frames.jsonl' }, () => {
    const rows = readFileSync(CAPTURE, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const byBoss = new Map();
    const s111 = (id) => rows.filter((r) => r.dir === 'S2C' && r.msgId === 111 && r.obj && r.obj.id === id);
    const cast1 = rows.find((r) => r.dir === 'S2C' && r.msgId === 111 && r.obj?.id === 'M452662' && r.obj?.skillId === '24001010' && Number(r.obj?.startSing) === 1);
    const cast2 = rows.find((r) => r.dir === 'S2C' && r.msgId === 111 && r.obj?.id === 'M452664' && r.obj?.skillId === '24002014' && Number(r.obj?.startSing) === 1);
    const cast4 = rows.find((r) => r.dir === 'S2C' && r.msgId === 111 && r.obj?.id === 'M452668' && r.obj?.skillId === '24002016' && Number(r.obj?.startSing) === 1);
    assert.ok(cast1 && cast2 && cast4, '四 Boss 技能起手帧齐全');
    assert.equal(cast1.obj.startSing, 1);
    assert.equal(cast1.obj.actors.length, 1, '24001010 起手预警 actors=玩家');
    assert.equal(cast1.obj.actors[0].hurt, 0);
    assert.equal(cast1.obj.actors[0].attackResult, 0);
    assert.equal(cast1.obj.actors[0].status, 0);
    assert.ok(cast1.obj.selfX === 2670 && cast1.obj.releaseX === 2670 && cast1.obj.targetX === 2670);
    assert.equal(cast2.obj.actors.length, 3, '24002014 起手预警含玩家+两伙伴');
    assert.equal(cast4.obj.actors.length, 3, '24002016 起手预警含玩家+两伙伴');
    const hit4 = rows.find((r) => r.dir === 'S2C' && r.msgId === 111 && r.obj?.id === 'M452668' && r.obj?.skillId === '24002016' && Number(r.obj?.startSing) === 0);
    assert.ok(hit4, '24002016 有伤害结算帧');
    assert.ok(hit4.ts - cast4.ts >= 3000 && hit4.ts - cast4.ts <= 3500, '读条 3000ms（官服实测 3225ms）');
    const a4 = new Map((hit4.obj.actors || []).map((a) => [a.id, a]));
    assert.equal(a4.get('1201938099472446752')?.hurt, 19, '玩家 hurt=19');
    assert.equal(a4.get('1200279273529671680')?.hurt, 3, '洛瑞安 hurt=3');
    assert.equal(a4.get('1200279267959635968')?.hurt, 1, '塞勒纳斯 hurt=1');
    for (const id of ['1200279273529671680', '1200279267959635968']) assert.ok(a4.has(id), 'Boss 群攻含伙伴 ' + id);
    assert.equal(hit4.obj.targetId, '');
    assert.equal(hit4.obj.selfX, 3270);
    // 24001010/24002014 只有起手与被 60008001 眩晕打断的 startSing=2，无伤害帧（登记缺口，不编造）
    const s1 = s111('M452662').filter((r) => r.obj.skillId === '24001010');
    const s2 = s111('M452664').filter((r) => r.obj.skillId === '24002014');
    assert.ok(s1.some((r) => Number(r.obj.startSing) === 2), '24001010 官方读条被打断 startSing=2');
    assert.ok(!s1.some((r) => Number(r.obj.startSing) === 0), '24001010 录制无伤害结算帧');
    assert.ok(s2.some((r) => Number(r.obj.startSing) === 2), '24002014 官方读条被打断 startSing=2');
    assert.ok(!s2.some((r) => Number(r.obj.startSing) === 0), '24002014 录制无伤害结算帧');
    assert.ok(s2.filter((r) => Number(r.obj.startSing) === 1).length >= 2, '24002014 被打断后再次起手');
    // Bs2020003 全程只普攻
    const s3 = s111('M452666');
    assert.ok(s3.length > 0 && s3.every((r) => String(r.obj.skillId) === '23001001'), 'Bs2020003 无 24xxxxx 技能帧');
    // 24002016 护甲衰减 S2C_112：skillId=24002 / skillUUID=24002016 / letfTime=5100 / 5s 后 type=1 移除
    const buffs = rows.filter((r) => r.dir === 'S2C' && r.msgId === 112 && (r.obj.buffs || []).some((b) => b.tId === 'defenseWeaken_monster' && b.skillUUID === '24002016'));
    assert.ok(buffs.length >= 3, '24002016 下发 defenseWeaken_monster');
    const add = buffs.find((r) => (r.obj.buffs || []).some((b) => b.tId === 'defenseWeaken_monster' && Number(b.type ?? 0) === 0 && b.skillId === '24002'));
    assert.ok(add, 'debuff add 帧 skillId=24002');
    assert.equal(add.obj.buffs[0].letfTime, '5100');
    assert.equal(add.obj.buffs[0].releaserId, 'M452668');
    const rem = buffs.find((r) => r.ts > add.ts && (r.obj.buffs || []).some((b) => b.tId === 'defenseWeaken_monster' && Number(b.type) === 1));
    assert.ok(rem && rem.ts - add.ts >= 5000 && rem.ts - add.ts <= 5400, 'debuff 持续约 5s 后移除');
    // 源码守卫：f1012 映射只在 monster-skill.ts，index.ts 不硬编码这些技能 id
    const src = readFileSync(path.join(ROOT, 'server', 'src', 'index.ts'), 'utf8');
    assert.ok(!src.includes('24001010') && !src.includes('24002014') && !src.includes('24002016'));
    assert.ok(src.includes('bossSkillFor(mapId, m.tId)'));
  });
}
