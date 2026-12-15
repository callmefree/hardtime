// test/unit/b46c-skill-heal.test.mjs —— Batch 46C: 直接治疗技能解析（表内系数，不猜 HoT/护盾）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSkillIndex, resolveSkillHeal } from '../../server/src/core/skillbuff.ts';

const SEP = String.fromCharCode(96);
const row = (...cells) => cells.join(SEP);
const HEAD = row('realId', 'name', 'id', 'duration', 'onlySpell', 'skillPosition', 'needTarget', 'vocation', 'Parameter', 'mainAttrScope', 'mainAttrScopePars', 'desc1');
const FIX = [
  HEAD,
  row('', '', '', '', '', '', '', '', '', '', '', ''),
  row('60005001', '神光术', '60005', '3000', '', '单体 回复', '0', '6', '10%;20', 'T5', '0,1,4,5;yx;60;3;1,0', '给生命值比例最低的一名友方单位恢复s1攻击强度+s2点生命值。'),
  row('30008001', '治疗术', '30008', '3000', '', '单体 治疗', '0', '3', '10%;20', 'T5', '0,1,4,5;yx;60;3;1,0', '给生命值比例最低的友方玩家（队伍内）恢复s1的法术强度加上s2点生命。'),
  row('30018001', '圣光普照', '30018', '3000', '', '群体 治疗', '0', '3', '12.8%;40', 'T3', '0,1,4,5;yx;60;2;5', '给自身周围60码范围内最多5个生命值最低的友方单位恢复s1法术强度加上s2点生命值。'),
  row('30007001', '恢复', '30007', '10000', '', '持续 治疗', '0', '3', '15%;15', 'T5', '', '对生命值比例最低的友方玩家（队伍内）施放一个增益状态【恢复】，在10秒内恢复总计s1的法术强度加上s2点生命。'),
  row('90006001', '自然之愈', '90006', '10000', '', '持续 治疗', '0', '9', '3.3%;9', 'T5', '', '为血量最少的友方目标每2秒回复s1法术强度加上s2点生命值，持续10秒。'),
  row('100008001', '治疗石', '100008', '-1', '1', '增益 回复', '0', '10', '10%', 'T3', '', '给周围60码友方施加治疗石，使其当生命值小于20%时恢复s1生命，治疗石持续存在直到触发恢复生命、死亡或者切换地图后移除治疗石。'),
  row('30009001', '真语·盾', '30009', '15000', '', '单体 护盾', '0', '3', '14%', 'T5', '', '使生命百分比最低的目标获得一个护盾状态【真语 · 盾】，可以吸收相当于牧师最大生命值s1的伤害，持续15秒。'),
  row('60009001', '坚定光环', '60009', '-1', '', '群体 增益', '0', '6', '1%;20', 'T0', '0,1,4,5;yx;30;2;100', '自身周围35码所有友方单位的命中提高s1，精准提高s2。'),
  row('20002001', '烈焰冲击', '20002', '', '', '单体', '1', '2', '20%;13', 'T1', '', '对敌方单位造成s1的法术强度加上s2点火焰伤害。'),
].join('\n');
const idx = buildSkillIndex(FIX);

test('b46c :: 直接治疗识别 —— 神光术(攻击强度)/治疗术(法术强度)/圣光普照(T3 群体)', () => {
  assert.deepEqual(resolveSkillHeal('60005001', idx), { stat: 'attack', pct: 0.10, flat: 20, group: false, evidence: 'table' });
  assert.deepEqual(resolveSkillHeal('30008001', idx), { stat: 'spell', pct: 0.10, flat: 20, group: false, evidence: 'table' });
  assert.deepEqual(resolveSkillHeal('30018001', idx), { stat: 'spell', pct: 0.128, flat: 40, group: true, evidence: 'table' });
});

test('b46c :: HoT / 治疗石 / 护盾 / 伤害技能 / 未知技能不误判为直接治疗', () => {
  for (const id of ['30007001', '90006001', '100008001', '30009001', '60009001', '20002001', '99999999']) {
    assert.equal(resolveSkillHeal(id, idx), null, id + ' 不应识别为直接治疗');
  }
});
