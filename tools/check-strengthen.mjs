#!/usr/bin/env node
/**
 * r322 Stage 1 门禁：强化加成按 `StrenPlaceData.attributeId` 分流（D6）+ 阶阈值（D5）+ 当前装备页（P0-5）
 * + 战力口径（D4）。**纯离线**，不起服。
 *
 * 用法：node --experimental-strip-types tools/check-strengthen.mjs --unit
 *
 * 为什么要有这条：
 *   `StrenLvData.partN` 的两个值是「两条属性」，属性名由 `StrenPlaceData.attributeId` 给，
 *   **不是恒定的 攻击;法术**：
 *     part 0/1/3/6/12/13/14/15 → attackStrenVal;magicStrenVal
 *     part 2/4/5/10           → naiLiVal;defenseVal
 *     part 7/8/9/11           → hpVal;defenseVal
 *   改前把第二个值一律当「法术强度」、第一个一律当「攻击」⇒ 耐力和生命被算成攻击/法术，
 *   16 部位满级时攻击虚增近一倍（真机表现为「强化完战力暴涨但伤害没变」的反向 bug 也会出现）。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const T = (rel) => path.join(HERE, '..', rel);
const S = await import(T('server/src/modules/shared/equip/strengthen.ts'));
const C = await import(T('server/src/modules/shared/combat/combatstat.ts'));
const P = await import(T('server/src/core/playerview.ts'));

const checks = [];
const ck = (n, c, extra = '') => checks.push([n, !!c, extra]);

/* ══════════ 1) 部位属性名（StrenPlaceData） ══════════ */
// 表事实：32 行 = 16 部位 × 2 个 verNum，取值用 verNum=0 那 16 行
const expectNames = {
  0: ['attackStrenVal', 'magicStrenVal'],
  1: ['attackStrenVal', 'magicStrenVal'],
  2: ['naiLiVal', 'defenseVal'],
  3: ['attackStrenVal', 'magicStrenVal'],
  4: ['naiLiVal', 'defenseVal'],
  5: ['naiLiVal', 'defenseVal'],
  6: ['attackStrenVal', 'magicStrenVal'],
  7: ['hpVal', 'defenseVal'],
  8: ['hpVal', 'defenseVal'],
  9: ['hpVal', 'defenseVal'],
  10: ['naiLiVal', 'defenseVal'],
  11: ['hpVal', 'defenseVal'],
  12: ['attackStrenVal', 'magicStrenVal'],
  13: ['attackStrenVal', 'magicStrenVal'],
  14: ['attackStrenVal', 'magicStrenVal'],
  15: ['attackStrenVal', 'magicStrenVal'],
};
for (const [part, want] of Object.entries(expectNames)) {
  const got = S.strenAttrNames(2, Number(part));
  ck(`部位 ${part} 属性名 = ${want.join(';')}`, got[0] === want[0] && got[1] === want[1], JSON.stringify(got));
}

/* ══════════ 2) 分流求和：每种属性只进自己的桶 ══════════ */
// 全 16 部位都到 lv10，逐部位对照 StrenLvData 的真值手算
function manualSum(levels, weidu) {
  const acc = {};
  for (let part = 0; part < 16; part++) {
    const lv = levels[`${weidu}:${part}`] ?? 0;
    if (lv <= 0) continue;
    const pair = S.strenPairOf(weidu, lv, part);
    const names = S.strenAttrNames(weidu, part);
    acc[names[0]] = (acc[names[0]] ?? 0) + pair.atk;
    acc[names[1]] = (acc[names[1]] ?? 0) + pair.mag;
  }
  return acc;
}
const lv10 = {};
for (let part = 0; part < 16; part++) lv10[`2:${part}`] = 10;
const split = S.strenBonusSplit(lv10);
const manual = manualSum(lv10, 2);
ck('分流总和 = 逐部位手算（byName 全等）',
  Object.keys(manual).every((k) => split.byName[k] === manual[k]) && Object.keys(split.byName).length === Object.keys(manual).length,
  JSON.stringify(split.byName));
ck('atk 只含 attackStrenVal', split.atk === (manual.attackStrenVal ?? 0), `${split.atk} vs ${manual.attackStrenVal}`);
ck('mag 只含 magicStrenVal', split.mag === (manual.magicStrenVal ?? 0), `${split.mag} vs ${manual.magicStrenVal}`);
ck('def 只含 defenseVal 且 > 0（部位 2/4/5/7..11 都有护甲）', split.def === (manual.defenseVal ?? 0) && split.def > 0, `def=${split.def}`);
ck('hp 只含 hpVal 且 > 0（部位 7..11）', split.hp === (manual.hpVal ?? 0) && split.hp > 0, `hp=${split.hp}`);
ck('naiLi 只含 naiLiVal 且 > 0（部位 2/4/5/10）', split.naiLi === (manual.naiLiVal ?? 0) && split.naiLi > 0, `naiLi=${split.naiLi}`);

// 回归锚：旧口径把两个值都塞进 atk/mag ⇒ atk+mag 会等于「全部属性之和」，
// 新口径下 atk+mag 必须严格小于该和（否则说明还有桶没分出去）
const allSum = Object.values(manual).reduce((a, b) => a + b, 0);
ck('新口径 atk+mag < 全部属性之和（不再把护甲/生命/耐力算进攻击）',
  split.atk + split.mag < allSum, `atk+mag=${split.atk + split.mag} all=${allSum}`);

// 兼容入口 strenBonus 必须与 split 的 atk/mag 一致
const compat = S.strenBonus(lv10);
ck('strenBonus() 兼容入口 = split 的 atk/mag', compat.atk === split.atk && compat.mag === split.mag);

/* ══════════ 3) 只算当前装备页（P0-5） ══════════ */
// 表事实：StrenLvData / StrenExpendLvData **只有 weidu=2 一套**（各 1202 行 = 601 级 × 2 verNum），
// 挑战页（客户端装备页 3）没有强化数值与消耗表 ⇒ 服务端不可能给它算加成/扣费（诚实边界，标 inferred）。
// 所以这里断言的是「过滤 [2] 与不过滤结果相同」+「weidu=3 恒 0」。
ck('StrenLvData 只有 weidu=2（挑战页无强化表，按表事实断言）',
  S.strenPairOf(3, 10, 0).atk === 0 && S.strenPairOf(3, 10, 0).mag === 0);
const only2 = S.strenBonusSplit(lv10, [2]);
const both2 = S.strenBonusSplit(lv10);
ck('weidu 过滤 [2] 与不过滤同值（表里只有这一套）', only2.atk === both2.atk && only2.def === both2.def, `${only2.atk}/${both2.atk}`);

/* ══════════ 4) 阶阈值与 suitLv（D5） ══════════ */
const rows2 = S.taoZhuangRows(2);
ck('StrenTaoZhuangData weidu=2 有 30 阶', rows2.length === 30, `n=${rows2.length}`);
ck('第 1 阶门槛 = 20 级、第 2 阶 = 40 级', rows2[0].strengLv === 20 && rows2[1].strengLv === 40);
ck('0 级 → 下一阶门槛 20', S.nextSuitThreshold({}, 2) === 20);
ck('全 16 部位 20 级 → suitLv=1 且下一阶门槛 40',
  S.suitLvOf(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, 20])), 2) === 1
  && S.nextSuitThreshold(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, 20])), 2) === 40);
ck('全 16 部位 39 级 → suitLv 仍 1（不够 40 不上阶）',
  S.suitLvOf(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, 39])), 2) === 1);
ck('15 部位 60 级 + 1 部位 20 级 → suitLv=1（最低级判阶，不越阶）',
  S.suitLvOf(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, i === 5 ? 20 : 60])), 2) === 1);
ck('满级 600 → nextSuitThreshold = null（到顶不再推）',
  S.nextSuitThreshold(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, 600])), 2) === null
  && S.suitLvOf(Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`2:${i}`, 600])), 2) === 30);
ck('MAX_STREN_LV = 600（满级哨兵）', S.MAX_STREN_LV === 600);

/* ══════════ 5) 战力口径（D4）与装备页聚合（P0-5） ══════════ */
const ring = (uuid, bag, zhanli, def) => ({
  uuid, tempId: 'F02000008', count: 1, bag, slot: 0, itemLv: 9,
  random: { mainAttr: def ? [{ strValue: 'defenseVal', strValue2: String(def) }] : [], specificAttr: [], appAttr: [], zhanli },
});
const p3 = { id: 'z', lv: 16, items: [ring('a', 3, 30, 41)], strenLvs: {} };
const p23 = { id: 'z', lv: 16, items: [ring('a', 3, 30, 41), ring('b', 2, 20, 41)], strenLvs: {} };
ck('zhanliOf 基础斜率不变：无物品 lv16 → 1320', P.zhanliOf({ lv: 16 }) === 1000 + 16 * 20);
ck('zhanliOf 加装备实例战力：一件 30 → 1350', P.zhanliOf(p3) === 1000 + 16 * 20 + 30, `${P.zhanliOf(p3)}`);
ck('老存档（无 equipUse）两页都算：30+20 → 1370', P.zhanliOf(p23) === 1000 + 16 * 20 + 50, `${P.zhanliOf(p23)}`);
ck('equipUse=3 只算挑战页：30 → 1350', P.zhanliOf({ ...p23, equipUse: 3 }) === 1000 + 16 * 20 + 30);
ck('equipUse=2 只算冒险页：20 → 1340', P.zhanliOf({ ...p23, equipUse: 2 }) === 1000 + 16 * 20 + 20);
ck('equipUseBags 非法值回落两页', P.equipUseBags({ equipUse: 7 }).length === 2, JSON.stringify(P.equipUseBags({ equipUse: 7 })));

const cBoth = C.combatStatsOf(p23);
const c3 = C.combatStatsOf({ ...p23, equipUse: 3 });
ck('combatStats：无 equipUse 时两件都计（eqDef 82 / equips 2）', cBoth.eqDef === 82 && cBoth.equips === 2, `${cBoth.eqDef}/${cBoth.equips}`);
ck('combatStats：equipUse=3 只计挑战页（eqDef 41 / equips 1）', c3.eqDef === 41 && c3.equips === 1, `${c3.eqDef}/${c3.equips}`);

/* ══════════ 输出 ══════════ */
let bad = 0;
for (const [name, ok, extra] of checks) {
  if (!ok) bad += 1;
  console.log(`  ${ok ? 'ok' : 'FAIL'} ${name}${extra ? `  [${extra}]` : ''}`);
}
console.log(`unit ${checks.length - bad}/${checks.length}`);
if (bad) { console.log('FAIL strengthen-unit'); process.exit(1); }
console.log('PASS strengthen-unit');
