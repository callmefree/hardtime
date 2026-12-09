import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const HAS_DATA = existsSync(new URL('../../server/data/config/EquipsRefineData.txt', import.meta.url));

test('b20u :: hero strengthen uses HeroStrenTaoZhuangData (half of equip)', { skip: !HAS_DATA }, async () => {
  const { strenTaoBonus, strenBonusSplit, taoZhuangRows } = await import('../../server/src/modules/shared/equip/strengthen.ts');
  const heroRows = taoZhuangRows(3, 3);
  const equipRows = taoZhuangRows(2, 2);
  assert.equal(heroRows.length, 15, 'HeroStrenTaoZhuangData has 15 tiers');
  assert.equal(equipRows.length, 30, 'StrenTaoZhuangData has 30 tiers');
  const lv20Hero = {};
  const lv20Equip = {};
  for (let i = 0; i < 16; i++) {
    lv20Hero[`3:${i}`] = 20;
    lv20Equip[`2:${i}`] = 20;
  }
  const hb = strenTaoBonus(lv20Hero, [3]);
  const eb = strenTaoBonus(lv20Equip, [2]);
  assert.equal(hb.hp, 50, 'hero tier 1 hpVal = 50');
  assert.equal(eb.hp, 100, 'equip tier 1 hpVal = 100');
  assert.equal(hb.atk, 25, 'hero tier 1 attackStrenVal = 25');
  const splitHero = strenBonusSplit({ '3:4': 1 }, [3]);
  assert.ok(splitHero.naiLi > 0, 'hero part 4 lv1 grants naiLiVal');
});

test('b20u :: C2S_64 refine plan deducts money, stones, and adds appAttr', { skip: !HAS_DATA }, async () => {
  const { planEquipRefine } = await import('../../server/src/modules/blacksmith/refine.ts');
  const appAttr = [
    { strValue: 'baoJiVal', strValue2: '10' },
    { strValue: 'jiSuVal', strValue2: '5' },
  ];
  const plan0 = planEquipRefine(0, appAttr, { verNum: 0, otherPlace: 0, maxRefineJieji: 99 });
  assert.equal(plan0.ok, true);
  assert.equal(plan0.nextJieji, 1);
  assert.equal(plan0.moneyNeed, 1000);
  assert.deepEqual(plan0.mats, [
    { tempId: 'I0030031', count: 1 },
    { tempId: 'I0030021', count: 1 },
  ]);
  assert.equal(plan0.nextAppAttr[1].strValue2, '6');

  const planOther = planEquipRefine(0, appAttr, { verNum: 1, otherPlace: 1, maxRefineJieji: 99 });
  assert.equal(planOther.ok, true);
  assert.equal(planOther.moneyNeed, 2000);
  assert.deepEqual(planOther.mats, [
    { tempId: 'I0030084', count: 2 },
    { tempId: 'I0030090', count: 2 },
  ]);

  const capped = planEquipRefine(5, appAttr, { verNum: 0, otherPlace: 0, maxRefineJieji: 5 });
  assert.equal(capped.ok, false);
});

test('b20u :: CangPinXingData starCostOf parses costEquip and stops at max star', { skip: !HAS_DATA }, async () => {
  const { starCostOf } = await import('../../server/src/modules/bag_equip/cards.ts');
  const s0 = starCostOf('1', 0, 0);
  assert.ok(s0);
  assert.deepEqual(s0.items, [
    { tempId: 'IE02000001', count: 1 },
    { tempId: 'I0030007', count: 20 },
  ]);
  const s5 = starCostOf('1', 5, 0);
  assert.ok(s5);
  assert.equal(s5.items.length, 0, 'star 5 has empty costEquip (max star)');
});

test('b20u :: zhanlu requires and consumes costItem materials', { skip: !HAS_DATA }, async () => {
  const { zlWuHunUp, zlHunUp, zlHunStarUp, zlSkillUp } = await import('../../server/src/modules/skill_talent/zhanlu.ts');
  const mkP = (items) => ({
    id: 'p1', name: 't', lv: 80, money: 50000, gold: 5000,
    items, zhanlu: { wuHun: { lv: 0, shenghuaLv: 0, state: 0 }, huns: { hl_001: { lv: 0, star: 0, state: 0 } }, skills: { '12001': 1 }, slots: [], sjClaimed: [] },
  });
  const poor = mkP([]);
  assert.equal(zlWuHunUp(poor).reason, 'material');
  assert.equal(poor.money, 50000, 'money not deducted on material failure');
  assert.equal(zlHunUp(poor, 'hl_001').reason, 'material');
  assert.equal(zlHunStarUp(poor, 'hl_001').reason, 'material');
  assert.equal(zlSkillUp(poor, '12001').reason, 'material');

  const rich = mkP([
    { tempId: 'I0030047', count: 10 },
    { tempId: 'I0030044', count: 10 },
    { tempId: 'I0030046', count: 20 },
    { tempId: 'I0030048', count: 20 },
  ]);
  assert.equal(zlWuHunUp(rich).ok, true);
  assert.equal(rich.items.find((x) => x.tempId === 'I0030047')?.count, 5);
  assert.equal(zlHunUp(rich, 'hl_001').ok, true);
  assert.equal(rich.items.find((x) => x.tempId === 'I0030044'), undefined);
  assert.equal(zlHunStarUp(rich, 'hl_001').ok, true);
  assert.equal(zlSkillUp(rich, '12001').ok, true);
});

test('b20u :: DiJingShopData 10063 checks wallet instead of bag items', { skip: !HAS_DATA }, async () => {
  const { b4DiJingBuy, b4DiJingRows, b4DiJingRow } = await import('../../server/src/modules/shared/misc/b4misc.ts');
  const tbl = b4DiJingRows();
  assert.ok(tbl && tbl.data.length > 0);
  const first10063 = tbl.data.map((r) => b4DiJingRow(r[0])).find((r) => r && r.moneyType === 10063);
  assert.ok(first10063, 'DiJingShopData has a 10063 row');
  const noWallet = b4DiJingBuy({ key: first10063.shopId, value: 1 }, { items: [{ tempId: '10063', count: 999999 }], money: 999999, gold: 999999, wallets: {} }, {});
  assert.equal(noWallet.ok, false, 'bag item 10063 must not pay for wallet 10063');
  const hasWallet = b4DiJingBuy({ key: first10063.shopId, value: 1 }, { items: [], money: 0, gold: 0, wallets: { '10063': first10063.currPrice } }, {});
  assert.equal(hasWallet.ok, true);
  assert.deepEqual(hasWallet.spend, [{ tempId: 'wallet:10063', count: first10063.currPrice }]);
});

test('b20u :: FubenConfig.tickets and LbFishData.fishFeed and shiJieBossData.ticket', { skip: !HAS_DATA }, async () => {
  const { ffConsumeFubenTickets } = await import('../../server/src/modules/fuben_room/fubenflow.ts');
  const { fishStart } = await import('../../server/src/modules/shared/activity/actplay.ts');
  const { sjJoin } = await import('../../server/src/modules/shared/combat/worldboss.ts');

  // f1001 is free, T_f1001 costs 4 tickets (I0020007 or I0020002)
  assert.equal(ffConsumeFubenTickets({ items: [] }, 'f1001').ok, true);
  assert.equal(ffConsumeFubenTickets({ items: [] }, 'T_f1001').ok, false);
  const pFuben = { items: [{ tempId: 'I0020007', count: 5 }] };
  const fk = ffConsumeFubenTickets(pFuben, 'T_f1001');
  assert.equal(fk.ok, true);
  assert.equal(pFuben.items[0].count, 1);

  // LbFishData fishId='1' has freeTimes=3, then costs 10024 x1
  const pFish = { id: 'pf', wallets: { '10024': 1 } };
  assert.equal(fishStart(pFish, '1').ok, true);
  assert.equal(fishStart(pFish, '1').ok, true);
  assert.equal(fishStart(pFish, '1').ok, true);
  const paidFish = fishStart(pFish, '1');
  assert.equal(paidFish.ok, true);
  assert.equal(paidFish.feedSpent?.after, 0);
  assert.equal(fishStart(pFish, '1').ok, false);

  // shiJieBossData ticket (force open)
  const prevForce = process.env.SJBOSS_FORCE_OPEN;
  process.env.SJBOSS_FORCE_OPEN = '1';
  try {
    const noTkt = sjJoin({ id: 'pw1', name: 'w1', lv: 80, items: [] });
    assert.equal(noTkt.ok, false);
    assert.equal(noTkt.reason, 'no-ticket');
    const hasTkt = sjJoin({ id: 'pw2', name: 'w2', lv: 80, items: [{ tempId: 'I0020135', count: 1 }] });
    assert.equal(hasTkt.ok, true);
    assert.deepEqual(hasTkt.ticketUsed, ['I0020135', 1]);
  } finally {
    if (prevForce === undefined) delete process.env.SJBOSS_FORCE_OPEN;
    else process.env.SJBOSS_FORCE_OPEN = prevForce;
  }
});
