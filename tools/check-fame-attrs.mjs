#!/usr/bin/env node
// 20T：属性/加成生效门禁（名望 + 全身强化阶 + 坐骑列序）。
//
// 为什么加：20N 报告自己登记「名望属性加成未接入属性面板」，20T 修完后必须防回归——
// 任何一次把 attrsOf 的名望键、combatStatsOf 的攻击强度、maxHpOf 的耐力/生命加成删掉，
// 都会在这里红。干净树（CI 无 server/data）只跑源码锚点，数值断言 SKIP。
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';

const ROOT = new URL('../', import.meta.url);
const src = (p) => readFileSync(new URL(p, ROOT), 'utf8');
let checks = 0;
const ck = (name, fn) => { fn(); checks++; };

ck('core/bonus.ts 提供名望钩子', () => {
  const s = src('server/src/core/bonus.ts');
  assert.match(s, /export function setFameAttrHook/);
  assert.match(s, /export function fameHpOf/);
  assert.match(s, /export function fameAttrsOf/);
});
ck('progress.applyExp/maxHpOf 计名望生命', () => {
  const s = src('server/src/core/progress.ts');
  assert.match(s, /fameHpOf\(p, rawHp\)/);
  // batch40：net_naiLi 不再写死 199，改下发四维快照 fourDim.naiLi（职业基础+装备 specificAttr+既有通道）
  assert.match(s, /const naiLi = r\.fourDim \? r\.fourDim\.naiLi : fam\.naiLi/);
  assert.match(s, /key: 14, value: String\(fam\.shanDuo \/ 100\)/);
});
ck('combatStatsOf 计名望攻击强度', () => {
  const s = src('server/src/modules/shared/combat/combatstat.ts');
  assert.match(s, /const fameAtk = fam && fameActive\(fam\)/);
  assert.match(s, /const base = s\.attack \+ stren\.atk \+ fameAtk/);
});
ck('481/483 升级后补推属性帧', () => {
  const s = src('server/src/modules/activity/index.ts');
  assert.match(s, /function pushFameAttrs/);
  assert.match(s, /if \(ok && type !== 0\) pushFameAttrs\(ctx, p, p\)/);
  assert.match(s, /pushFameAttrs\(tctx, tctx\.player, target\)/);
});
ck('index.ts 启动注入名望钩子', () => {
  const s = src('server/src/index.ts');
  assert.match(s, /setFameAttrHook\(\(p\) => dgFameAttrOf\(p, world\.embassy\(\)\)\)/);
});
ck('全身强化阶奖励进战斗', () => {
  const s = src('server/src/modules/shared/equip/strengthen.ts');
  assert.match(s, /export function strenTaoBonus/);
  assert.match(s, /export function strenAllBonus/);
});
ck('坐骑 29 列列序', () => {
  const s = src('server/src/modules/shared/mount/mounts.ts');
  assert.match(s, /const repRaw = \(r\[21\]/);
  assert.match(s, /isRide: Number\(r\[26\]\)/);
  assert.match(s, /const termRaw = Number\(r\[28\]\)/);
});

if (existsSync(new URL('server/data/config/MaoXianShengWangData.txt', ROOT))) {
  const { setFameAttrHook } = await import(new URL('server/src/core/bonus.ts', ROOT));
  const { maxHpOf } = await import(new URL('server/src/core/progress.ts', ROOT));
  const { combatStatsOf } = await import(new URL('server/src/modules/shared/combat/combatstat.ts', ROOT));
  const dg = await import(new URL('server/src/modules/activity/dashiguan.ts', ROOT));
  const { loadMounts } = await import(new URL('server/src/modules/shared/mount/mounts.ts', ROOT));
  const embassy = { '0': { lv: 2, domate: 0 } };
  setFameAttrHook((p) => dg.dgFameAttrOf(p, embassy));
  const p = { id: 'pmgate', accountId: '', name: 'g', race: 1, vocation: 6, sex: 1, lv: 16, exp: 0, mapId: 'm1', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, items: [], tasks: [], acceptable: [], doneTasks: [], verNum: 0 };
  // batch40：圣骑士 lv16 基础四维 59 + 名望耐力 4 = 63；HP = 62*16 + C(107) + 2*63 = 1225
  ck('名望 lv2：耐力 4 进四维（HP = 62lv + C107 + 2×63 = 1225）', () => assert.equal(maxHpOf(p), 1225));
  ck('名望 lv2：攻击强度 8 ⇒ 实战 13/18', () => { const c = combatStatsOf(p); assert.equal(c.minAtk, 13); assert.equal(c.maxAtk, 18); });
  ck('坐骑 5000001 列序', () => { const m = loadMounts().get('5000001'); assert.equal(m.isRide, 1); assert.equal(m.term, -1); assert.equal(m.repGet.count, 300); });
  setFameAttrHook(null);
} else {
  console.log('SKIP 数值断言（无 server/data/config）');
}

console.log('FAME_ATTRS_GATE_GREEN checks=' + checks);
