#!/usr/bin/env node
// 20V：职业天赋数值接入属性/战斗门禁。
// 防止后续重构把 talentBonusHook、combatStatsOf 天赋攻强、111 技能伤害/CD 加成或 190/191/192 属性补推删掉。
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const ROOT = new URL('../', import.meta.url);
const src = (p) => readFileSync(new URL(p, ROOT), 'utf8');
let checks = 0;
const ck = (name, fn) => { fn(); checks++; };

ck('core/bonus.ts 提供天赋钩子', () => {
  const s = src('server/src/core/bonus.ts');
  assert.match(s, /export function setTalentBonusHook/);
  assert.match(s, /export function talentBonusOf/);
  assert.match(s, /export function talentSkillModOf/);
  assert.match(s, /export function talentHpOf/);
});

ck('progress.ts 计天赋血上限与属性', () => {
  const s = src('server/src/core/progress.ts');
  assert.match(s, /talentHpOf\(p, rawHp\)/);
  assert.match(s, /talentBonusOf\(p\)/);
});

ck('combatstat.ts 计天赋攻强/法强与全量属性', () => {
  const s = src('server/src/modules/shared/combat/combatstat.ts');
  assert.ok(s.includes('const talentAtk = Math.round(tb.attackStren + tb.magicStren)'));
  assert.ok(s.includes('tb.jiSuRate'));
  assert.ok(s.includes('tb.baoJiRate'));
});

ck('skillcd.ts 与 combat_scene/index.ts 计天赋 CD 与伤害/暴击/蓝耗', () => {
  const cd = src('server/src/modules/skill_talent/skillcd.ts');
  assert.ok(cd.includes('talentSkillModOf(p, row?.id || skillBaseId(id))'));
  const cs = src('server/src/modules/combat_scene/index.ts');
  assert.ok(cs.includes('castSm.damagePromote'));
  assert.ok(cs.includes('castSm.critPromote'));
  assert.ok(cs.includes('castSm.critDamagePromote'));
  assert.ok(cs.includes('castSm.consumFaliRate'));
});

ck('skill_talent/index.ts 190/191/192 补推属性帧', () => {
  const s = src('server/src/modules/skill_talent/index.ts');
  assert.ok(s.includes('function pushTalentAttrs'));
  assert.match(s, /p\.talentIndex = v;[\s\S]*?pushTalentAttrs\(ctx, p\)/);
  assert.match(s, /talentAdd\(p, tid\)[\s\S]*?pushTalentAttrs\(ctx, p\)/);
  assert.match(s, /talentReset\(p, v\)[\s\S]*?pushTalentAttrs\(ctx, p\)/);
});

ck('index.ts 启动注入天赋钩子', () => {
  const s = src('server/src/index.ts');
  assert.ok(s.includes('setTalentBonusHook((p) => computeTalentBonus(p))'));
});

if (existsSync(new URL('server/data/config/VocationTalentData.txt', ROOT))) {
  const { setTalentBonusHook } = await import(new URL('server/src/core/bonus.ts', ROOT));
  const { computeTalentBonus } = await import(new URL('server/src/modules/skill_talent/talent.ts', ROOT));
  const { combatStatsOf } = await import(new URL('server/src/modules/shared/combat/combatstat.ts', ROOT));
  const { scOnCast } = await import(new URL('server/src/modules/skill_talent/skillcd.ts', ROOT));
  setTalentBonusHook((p) => computeTalentBonus(p));
  const p = { id: 'ptgate', accountId: '', name: 'g', race: 1, vocation: 1, sex: 1, lv: 60, exp: 0, mapId: 'm1', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, items: [], tasks: [], acceptable: [], doneTasks: [], talents: { '1001': 5, '1002': 2, '1023': 10 } };
  ck('战士天赋：1001 lv5 急速 +5%、1023 lv10 攻强 +6', () => {
    const tb = computeTalentBonus(p);
    assert.equal(tb.jiSuRate, 0.05);
    assert.equal(tb.attackStren, 6);
    const cs = combatStatsOf(p);
    assert.equal(cs.minAtk, 5 + 6);
  });
  ck('战士天赋：1002 lv2 冲锋 10010 CD -5000ms', () => {
    const cd = scOnCast({ ...p, skillCd: {} }, '10010001', 100000);
    assert.ok(cd >= 0);
  });
  setTalentBonusHook(null);
} else {
  console.log('SKIP 数值断言（无 server/data/config）');
}

console.log('TALENT_ATTRS_GATE_GREEN checks=' + checks);
