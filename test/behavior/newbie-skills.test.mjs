// test/behavior/newbie-skills.test.mjs —— r358 Batch 15C：技能按 SkillData.roleLv 与角色等级解锁。
//
// 证据：
//  - server/data/config/SkillData.txt 的 roleLv 列（同一技能多行 = 技能等级升级门槛，首行是该技能的**学会等级**）；
//  - 客户端没有任何「学技能」C2S（proto/hot/msgmap.json 技能 req 只有 111/186/187），学会集合只认 S2C_193，
//    所以门槛必须由服务端按表算（旧实现取「职业 id 排序前 3」，1 级圣骑士直接带 2 级的神圣祝福、升级又不再补学）；
//  - 官服 1.0.489 新号录屏：技能栏随升级逐个多出（/workspace/.tmp/b15a-ref/official-paladin-001.mp4）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

const unload = HAS_DATA ? await import('../../server/src/modules/fuben_room/mzstat.ts') : { vocationSkillUnlocks: () => [] };
const skillUnlocks = unload.vocationSkillUnlocks;

const idsAt = (voc, lv) => skillUnlocks(voc).filter((u) => u.roleLv <= lv).map((u) => u.id).sort();

test('SkillData.roleLv：圣骑士 lv1 只含 60000/60001，60002 神圣祝福是 lv2', { skip: !HAS_DATA && 'no server/data' }, () => {
  const u = skillUnlocks(6);
  const by = new Map(u.map((x) => [x.id, x.roleLv]));
  assert.equal(by.get('60000'), 1, '普通攻击 lv1');
  assert.equal(by.get('60001'), 1, '神圣打击 lv1');
  assert.equal(by.get('60002'), 2, '神圣祝福 lv2');
  assert.equal(by.get('60003'), 4, '王者圣印 lv4');
  assert.equal(by.get('60004'), 5, '圣焰 lv5');
  assert.deepEqual(idsAt(6, 1), ['60000', '60001'], 'lv1 不得提前带 60002');
  assert.deepEqual(idsAt(6, 2), ['60000', '60001', '60002']);
  assert.deepEqual(idsAt(6, 4), ['60000', '60001', '60002', '60003']);
  assert.ok(idsAt(6, 10).includes('60005'), 'lv10 解锁 60005');
  assert.equal(new Set(u.map((x) => x.id)).size, u.length, '同一 id 只出现一次（多行按最小 roleLv 去重）');
  assert.ok(u.every((x, i) => i === 0 || u[i - 1].roleLv <= x.roleLv), '按 roleLv 升序');
});

test('roleLv 是「学会等级」而不是技能等级行：60001 的后续行 roleLv 7/13/19 不参与解锁', { skip: !HAS_DATA && 'no server/data' }, () => {
  const u = skillUnlocks(6);
  const hit = u.find((x) => x.id === '60001');
  assert.ok(hit, '60001 在表里');
  assert.equal(hit.roleLv, 1, '取首行 roleLv=1，而不是升级行的 7');
});