// test/behavior/b20t-fame-attrs.test.mjs —— 20T 属性/加成生效类回归钉（名望 + 全身强化阶 + 坐骑列序）。
//
// 现场：玩家反馈「星辉城大使的等级加成没效果」（v01，2026-12-08 12:53）。
// 20N 报告 §7.1 已登记：MaoXian/HeroShengWangData 的 magicAttrs1/Pars1 从未进 attrs。
// 本文件锁三件事：
//   1) 名望表值 → 属性/战斗/血上限（含冒险团+英雄叠加）并下发 net 5/13/14/16/17；
//   2) 全身强化阶（StrenTaoZhuangData.magics）此前只解析不进战斗 → 现在进 maxHp/攻防；
//   3) 坐骑表 29 列的三处列序错位（repGet/isRide/term）——旧码 686 永远 not-rideable。
//
// 坏样本（退回 r391 旧码）：用例 1~5 全红（fame 恒 0 / 无 5·13·14·16·17 键 / 阶奖励 0），
// 用例 6 红（isRide 读到 0.5）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';

if (!HAS_DATA) {
  test('b20t :: 行为测试（干净树跳过）', { skip: '需要 server/data/config/*.txt' }, () => {});
} else {
  const { setFameAttrHook, fameAttrOf } = await import('../../server/src/core/bonus.ts');
  const { maxHpOf, applyExp, attrsOf } = await import('../../server/src/core/progress.ts');
  const { combatStatsOf, fullCombatAttrsOf } = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const dg = await import('../../server/src/modules/activity/dashiguan.ts');
  const { strenAllBonus } = await import('../../server/src/modules/shared/equip/strengthen.ts');
  const { loadMounts } = await import('../../server/src/modules/shared/mount/mounts.ts');

  const EMBASSY = { '0': { lv: 2, domate: 0 } };
  /** 真实名望取值器（index.ts 启动时注入的同一份实现）。 */
  function useFame(embassy = EMBASSY) {
    setFameAttrHook((p) => dg.dgFameAttrOf(p, embassy));
  }
  useFame();
  const player = (o = {}) => makePlayer({ id: 'pmb20t', race: 1, vocation: 6, lv: 16, exp: 0, verNum: 0, ...o });

  test('b20t :: 名望表值按 lv 取行并与英雄名望叠加', () => {
    const p = player({ dashiguanHero: { '0': { lv: 1, domate: 0 } } });
    const f = dg.dgFameAttrOf(p, EMBASSY);
    assert.equal(f.adventureLv, 2);
    assert.equal(f.heroLv, 1);
    // 冒险 lv2 = 4;4;8;8;0，英雄 lv1 = 1;1;2;2 → 耐力 5、攻击强度 10、法术强度 10、闪躲 4
    assert.equal(f.naiLi, 5, '耐力=冒险4+英雄1');
    assert.equal(f.attackStren, 10, '攻击强度=8+2');
    assert.equal(f.magicStren, 10, '法术强度=8+2');
    assert.equal(f.shanDuo, 4, '闪躲=冒险4');
    assert.equal(f.hpRate, 0, 'lv2 hpRate=0');
  });

  test('b20t :: 名望进血上限（耐力×2，batch40 新口径）与实战攻击（旧码两条都是 0 增益）', () => {
    const p = player();
    // 圣骑士 lv16：基础四维耐力 59 + 名望耐力 4 = 63；HP = 62*16 + C107 + 2*63 = 1225
    assert.equal(maxHpOf(p), 1225, 'lv16 圣骑士 HP = 62*16 + 107 + 2*(59+名望4)');
    const cs = combatStatsOf(p);
    assert.equal(cs.minAtk, 5 + 8, '基础 5 + 冒险 lv2 攻击强度 8');
    assert.equal(cs.maxAtk, 10 + 8, '基础 10 + 冒险 lv2 攻击强度 8');
  });

  test('b20t :: 名望下发 net 5/13/14/16/17（面板读的就是这些键）', () => {
    const p = player({ dashiguanHero: { '0': { lv: 1, domate: 0 } } });
    const attrs = attrsOf(applyExp(p, 0), { stren: { atk: 7, mag: 9 } });
    const m = new Map(attrs.map((a) => [a.key, a.value]));
    assert.equal(m.get(5), String(59 + 5), 'net_naiLi = 圣骑士基础 59 + 名望耐力 5');
    assert.equal(m.get(14), '0.04', 'net_shanDuo 表值 4 → 4%');
    assert.equal(m.get(13), '0.01', 'net_mingZhong 英雄 1 → 1%');
    assert.equal(m.get(16), String(7 + 10), 'net_attackStren = 强化 7 + 名望 10');
    assert.equal(m.get(17), String(9 + 10), 'net_magicStren = 强化 9 + 名望 10');
    const full = new Map(fullCombatAttrsOf(p, 100, 100, 1131, 1000, 0, { atk: 7, mag: 9 }).map((a) => [a.key, a.value]));
    assert.equal(full.get(16), String(7 + 10), 'S2C_11 也带 net_attackStren（旧码整键缺失）');
    assert.equal(full.get(14), '0.04');
  });

  test('b20t :: 481 升级成功后补推 S2C_11（血上限/攻防/名望键全部变化）', async () => {
    const embassy = { '0': { lv: 0, domate: 2 } };
    useFame(embassy);
    const players = [];
    const world = makeWorld({ embassy: () => embassy, byId: (id) => players.find((x) => x.id === id) ?? null });
    const { deps } = makeDeps({
      world,
      equipLvOf: () => 0,
      pushAttrs: (ctx, id, attrs) => ctx.send(11, { id, attrs }, 0, 0),
    });
    const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
    registerActivity(deps);
    const { resolveHandler } = await import('../../server/src/core/router.ts');
    const h481 = resolveHandler(481);
    const { ctx, frames } = makeCtx(player());
    h481({ id: '1', type: 1, ItemId: null, verNum: 0 }, ctx, 9);
    const push = frames.filter((f) => f.id === 11).pop();
    assert.ok(push, '名望升级后必须补推 S2C_11');
    const m = new Map(push.body.attrs.map((a) => [a.key, a.value]));
    // batch40：lv16 圣骑士 HP = 62*16 + 107 + 2*(59+2) = 1221
    assert.equal(m.get(18), '1221', '名望 lv1 耐力 2 ⇒ 上限 62*16+107+2*61=1221');
    assert.equal(m.get(1), '9', '基础 5 + 攻击强度 4');
    assert.equal(m.get(3), '14', '基础 10 + 攻击强度 4');
    assert.equal(m.get(5), '61', 'net_naiLi = 基础 59 + 名望 2');
    assert.equal(m.get(14), '0.02', '闪躲 2 → 2%');
    assert.equal(m.get(16), '4');
    assert.equal(m.get(17), '4');
  });

  test('b20t :: 全身强化阶 magics 真进属性（旧码解析后无人读）', () => {
    const lv20 = {};
    for (let part = 0; part < 16; part++) lv20[`2:${part}`] = 20;
    const b = strenAllBonus(lv20, [2]);
    assert.ok(b.byName.hpVal >= 100, 'StrenTaoZhuangData lv1 阶奖励 hpVal=100 必须计入');
    assert.ok(b.byName.attackStrenVal >= 50, '阶奖励 attackStrenVal=50 必须计入');
    const p = player({ strengLvs: lv20 });
    assert.ok(maxHpOf(p) >= 1217 + 100, '阶奖励 hpVal 进血上限（lv16 圣骑士基线 1217）');
    assert.ok(combatStatsOf(p).minAtk >= 5 + 50, '阶奖励攻击强度进实战');
  });

  test('b20t :: 坐骑表 29 列（repGet/isRide/term 不再右移一位）', () => {
    const m = loadMounts().get('5000001');
    assert.ok(m, '5000001 必须存在');
    assert.equal(m.isRide, 1, 'isRide 列 = 26（旧码读 25 speedBonus=0.5 ⇒ 686 恒 not-rideable）');
    assert.equal(m.term, -1, 'term 列 = 28 永久坐骑（旧码读 27 资源串 ⇒ NaN）');
    assert.deepEqual(m.repGet, { tempId: '10004', count: 300 }, 'zuoQiRepGet 列 = 21');
  });
}
