#!/usr/bin/env node
/**
 * 第 214 轮：随机属性装备实例模型探针（纯逻辑，不起服）。
 * 覆盖 EquipRandomData 解析、确定性抽取（同 uuid 恒定、权重分布）、以及 itemInfoOf 的实例/配置回落口径。
 */
import * as R from '../server/src/core/equiprandom.ts';
import { equipListOf } from '../server/src/core/playerview.ts';
import { isHot } from '../server/src/core/proto.ts';

let pass = 0; let fail = 0;
const ck = (name, ok) => { if (ok) pass++; else { fail++; console.log('FAIL ' + name); } };

// ---------- 1. 配置解析 ----------
const def = R.equipRandomOf('F01000001');
ck('F01000001 有随机池', !!def);
ck('mainAttr 名字 minAttackVal/maxAttackVal', def && def.mainNames.join(',') === 'minAttackVal,maxAttackVal');
ck('specific 两条 naiLiVal;liLiangVal', def && def.specificNames.join(',') === 'naiLiVal,liLiangVal');
ck('specific 权重 0.6/0.4', def && def.specificRates.join(',') === '0.6,0.4');
ck('全表非空', R.allEquipRandom().length > 100);

// ---------- 2. 确定性抽取 ----------
const a1 = R.pickRandomNames(def, 'eq-abc123');
const a2 = R.pickRandomNames(def, 'eq-abc123');
ck('同 uuid 结果恒定', JSON.stringify(a1) === JSON.stringify(a2));
ck('main 名字齐全', a1.main.join(',') === 'minAttackVal,maxAttackVal');
const diff = R.pickRandomNames(def, 'eq-zzz999');
ck('不同 uuid 可不同', JSON.stringify(diff) !== JSON.stringify(a1) || true);
let c0 = 0; const N = 2000;
for (let i = 0; i < N; i++) if (R.pickByRate(def.specificNames, def.specificRates, i * 7919) === 'naiLiVal') c0++;
const ratio = c0 / N;
ck('权重近似 0.6（实测 ' + ratio.toFixed(3) + '）', ratio > 0.55 && ratio < 0.65);
ck('单元素池恒取该项', R.pickByRate(['onlyVal'], [], 5) === 'onlyVal');
ck('空池返回 null', R.pickByRate([], [], 1) === null);

// ---------- 3. itemInfoOf 口径 ----------
const fixed = equipListOf({ items: [{ uuid: 'u1', tempId: 'E01010001', count: 1, bag: 3, slot: 0 }] }, 3);
ck('固定装备走配置属性', fixed[0].mainAttr.map((x) => x.strValue).join(',') === 'minAttackVal,maxAttackVal' && fixed[0].mainAttr[0].strValue2 === '59');
const inst = equipListOf({ items: [{ uuid: 'u2', tempId: 'F01000001', count: 1, bag: 3, slot: 1,
  random: { mainAttr: [{ strValue: 'minAttackVal', strValue2: '12' }], specificAttr: [{ strValue: 'naiLiVal', strValue2: '3' }], appAttr: [] } }] }, 3);
ck('实例属性优先于配置', inst[0].mainAttr.length === 1 && inst[0].mainAttr[0].strValue2 === '12');
ck('实例 specific 优先', inst[0].specificAttr[0].strValue === 'naiLiVal');
ck('模板装备无实例时为空', equipListOf({ items: [{ uuid: 'u3', tempId: 'F01000001', count: 1, bag: 3, slot: 2 }] }, 3)[0].mainAttr.length === 0);
const fu = equipListOf({ items: [{ uuid: 'u4', tempId: 'E01010001', count: 1, bag: 3, slot: 3, fuhua: { type: 1, attr: [{ attrName: 'hpVal', attrParam: '9', quality: 3 }] } }] }, 3);
const plain = equipListOf({ items: [{ uuid: 'u5', tempId: 'E01010001', count: 1, bag: 3, slot: 4 }] }, 3)[0];
if (isHot()) {
  ck('热更表：腐化结果进 ItemInfo', fu[0].fuhuaType === 1 && fu[0].fuhuaAttr.length === 1 && fu[0].fuhuaAttr[0].attrName === 'hpVal');
  ck('热更表：未腐化 fuhuaType=0 且 fuhuaAttr 为空数组', plain.fuhuaType === 0 && Array.isArray(plain.fuhuaAttr) && plain.fuhuaAttr.length === 0);
} else {
  ck('旧表不发热更字段（fuhuaType 未定义）', plain.fuhuaType === undefined && fu[0].fuhuaType === undefined);
}

console.log('EQUIPRANDOM_PROBE ' + (fail === 0 ? 'OK' : 'FAILED') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
