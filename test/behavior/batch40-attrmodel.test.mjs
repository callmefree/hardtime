// batch40（attrmodel1215）：四维 + HP 通道对齐官服样本回归钉。
//
// 官服锚点（/workspace/.tmp/attrmodel1215/report.md §2.2/§3.1）：
//   · lv7 圣骑士：四维 167/163/88/88，HP 875（62*7 + C107 + 2*167）
//   · lv16 法师：四维 199/31/18/123，HP 1488（62*16 + C98 + 2*199）
//   · lv17 法师：四维 199/31/18/124，HP 1550（+62/级）
//   · 活着不累 lv4→lv5：同装升级斜率恰好 +62（官方 1546→1608，有 691 未归因残差）
// 四维/HP 由职业基础 + 已穿装备 specificAttr 累加；LOW_HP_RAMP 已删。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';

// 官服 S2C_8 weidu=3 已穿件 specificAttr 原文摘要（source=0，同官方帧）。
const PAL_ITEMS = [
  ['F01000001', [['naiLiVal', 16], ['liLiangVal', 11]]],
  ['Fs0000006', [['naiLiVal', 4], ['liLiangMinJieZhiLiVal', 17]]],
  ['F01000022', [['naiLiVal', 11], ['liLiangVal', 7]]],
  ['F02000023', [['naiLiVal', 8], ['liLiangVal', 5]]],
  ['F01000024', [['naiLiVal', 9], ['liLiangVal', 7]]],
  ['F01000025', [['naiLiVal', 12], ['liLiangVal', 8]]],
  ['F01000026', [['naiLiVal', 11], ['liLiangVal', 8]]],
  ['F01000027', [['naiLiVal', 15], ['liLiangVal', 11]]],
  ['F01000028', [['naiLiVal', 12], ['liLiangVal', 8]]],
  ['Fs0000007', [['naiLiVal', 4], ['liLiangMinJieZhiLiVal', 17]]],
  ['Fs0000008', [['naiLiVal', 4], ['liLiangMinJieZhiLiVal', 17]]],
  ['Fs0000009', [['naiLiVal', 2], ['liLiangMinJieZhiLiVal', 19]]],
];
const MAGE_ITEMS = [
  ['F02000005', [['naiLiVal', 18], ['liLiangZhiLiVal', 13]]],
  ['F02000008', [['naiLiVal', 19], ['zhiLiVal', 13]]],
  ['F02000009', [['naiLiVal', 11], ['zhiLiVal', 8]]],
  ['F02000010', [['naiLiVal', 11], ['zhiLiVal', 8]]],
  ['F02000011', [['naiLiVal', 14], ['zhiLiVal', 9]]],
  ['F03000012', [['naiLiVal', 16], ['zhiLiVal', 11]]],
  ['F03000013', [['naiLiVal', 21], ['zhiLiVal', 15]]],
  ['F02000014', [['naiLiVal', 14], ['zhiLiVal', 9]]],
];

if (!HAS_DATA) {
  test('batch40 :: 属性模型锚点（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const P = await import('../../server/src/core/progress.ts');
  const AM = await import('../../server/src/core/attrmodel.ts');
  const C = await import('../../server/src/modules/shared/combat/combatstat.ts');

  const gear = (list) => list.map(([tempId, pairs], i) => ({
    uuid: 'u' + i, tempId, count: 1, bag: 3, slot: i, itemLv: 1, source: 0,
    random: {
      mainAttr: [], appAttr: [],
      specificAttr: pairs.map(([strValue, v]) => ({ strValue, strValue2: String(v) })),
    },
  }));

  test('batch40 :: 官服 lv7 圣骑士四维 167/163/88/88，HP 875 零残差', () => {
    const p = makePlayer({ lv: 7, vocation: 6, race: 1, equipUse: 3, items: gear(PAL_ITEMS) });
    assert.deepEqual(P.fourDimOf(p), { naiLi: 167, liLiang: 163, minJie: 88, zhiLi: 88 });
    assert.equal(P.maxHpBaseOf(p), 875, '62*7 + C107 + 2*167 = 875');
    assert.equal(P.maxHpOf(p), 875, '官方 source=0 装备不触发旧共鸣 hpRate 推断');
    assert.equal(P.equipHpOf(p), 216, '2×ΣspecificAttr naiLi = 2×108');
    const kv = Object.fromEntries(C.fullCombatAttrsOf(p, 875, 1000, 875, 1000, 0).map((a) => [a.key, a.value]));
    assert.equal(kv[5], '167');
    assert.equal(kv[6], '163');
    assert.equal(kv[7], '88');
    assert.equal(kv[8], '88');
    assert.equal(kv[18], '875');
  });

  test('batch40 :: 官服 lv16 法师四维 199/31/18/123，HP 1488 零残差', () => {
    const p = makePlayer({ lv: 16, vocation: 2, race: 1, equipUse: 3, items: gear(MAGE_ITEMS) });
    assert.deepEqual(P.fourDimOf(p), { naiLi: 199, liLiang: 31, minJie: 18, zhiLi: 123 });
    assert.equal(P.maxHpBaseOf(p), 1488, '62*16 + C98 + 2*199 = 1488');
    assert.equal(P.maxHpOf(p), 1488);
    assert.equal(P.equipHpOf(p), 248, '2×ΣspecificAttr naiLi = 2×124');
    const kv = Object.fromEntries(C.fullCombatAttrsOf(p, 1488, 1000, 1488, 1000, 0).map((a) => [a.key, a.value]));
    assert.equal(kv[5], '199');
    assert.equal(kv[6], '31');
    assert.equal(kv[7], '18');
    assert.equal(kv[8], '123');
    assert.equal(kv[18], '1488');
  });

  test('batch40 :: 法师 lv16→17 同装 +62（1488→1550），智力 123→124', () => {
    const p16 = makePlayer({ lv: 16, vocation: 2, race: 1, equipUse: 3, items: gear(MAGE_ITEMS) });
    const p17 = makePlayer({ lv: 17, vocation: 2, race: 1, equipUse: 3, items: gear(MAGE_ITEMS) });
    assert.deepEqual(P.fourDimOf(p17), { naiLi: 199, liLiang: 31, minJie: 18, zhiLi: 124 });
    assert.equal(P.maxHpOf(p16), 1488);
    assert.equal(P.maxHpOf(p17), 1550);
    assert.equal(P.maxHpOf(p17) - P.maxHpOf(p16), 62, '同装升级恰 +62，LOW_HP_RAMP 必须不存在');
  });

  test('batch40 :: 活着不累 lv4→5 斜率 +62（存量 691 残差不硬编码角色常量）', () => {
    // 圣骑士基础耐力 59 + 装备 specificAttr 191 = 250（报告 §3.1 反推的活着 total naiLi）
    const one = [['F01000001', [['naiLiVal', 191]]]];
    const p4 = makePlayer({ lv: 4, vocation: 6, race: 1, equipUse: 3, items: gear(one) });
    const p5 = makePlayer({ lv: 5, vocation: 6, race: 1, equipUse: 3, items: gear(one) });
    assert.equal(P.fourDimOf(p4).naiLi, 250);
    assert.equal(P.maxHpOf(p5) - P.maxHpOf(p4), 62, '同装升级 +62（不是带 ramp 的 +74）');
    // 官方 1546/1608 与模型 855/917 的差恒为 691：已知通道之外的未归因残差，只报告不写死。
    assert.equal(1546 - P.maxHpOf(p4), 691);
    assert.equal(1608 - P.maxHpOf(p5), 691);
    // 用模型 + 残差复算官方两点
    assert.equal(P.maxHpOf(p4) + 691, 1546);
    assert.equal(P.maxHpOf(p5) + 691, 1608);
  });

  test('batch40 :: 其余 8 职业为占位（不拍数），圣骑士/法师基础来自官服', () => {
    for (const v of [1, 3, 4, 5, 7, 8, 9, 10]) {
      assert.deepEqual(AM.fourDimBaseOf(v, 16), { naiLi: 199, liLiang: 31, minJie: 18, zhiLi: 123 });
      assert.equal(AM.hpBaseOf(v), 114);
    }
    assert.equal(AM.hpBaseOf(6), 107);
    assert.equal(AM.hpBaseOf(2), 98);
  });
}
