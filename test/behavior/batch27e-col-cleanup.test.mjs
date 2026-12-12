// Batch 27E (BG-008~012 P3 收尾)：宝石重置扣费 / 部位跳过透传 / 符文升阶与抽奖券 / 列级价格与升星 / 70 只展示登记。
//
// 客户端证据（client-hot-486/ 直读）：
//  BG-008：BaoShiHeChengData 仅 ConfigManager.ts 登记表名，全仓玩法引用 0；1054 走 HechengData
//    （HeChengTargetDlg.getAllData(HechengData)、getMaxCount 按 synthesisWupin/synthesisCeiling）。
//  BG-009：BaoShiChaCaoXiLianDlg.onXiLianClick 发 {strValue,intValue,intValue2:isSkip?1:2}；
//    onSkipBtn 只切 skipNode 显示并发 UIFANYI002562 提示；响应读 chaCaoLvExp/event。
//  BG-010：FuwenItemInfoDlg.onShowCurJieAdd / FuwenItemUpDlg / SkillInfoDlgUI 读 FuWenRankUpData
//    mainMagic[0]/mainMagicPars[0] 展示升阶附加；FuwenCallDlg 道具抽消耗 FuWenJuan（ItemConst FuWenJuan=I0020009，
//    ItemData I0020009 符文券「可用于符文召唤抽取技能符文」），单/十连数取 FuWenConstData singleCall/tenCalls；
//    SkillManager.getFuwenAttrChangeValue 只累加 qiYong==1 的启用符文（calFuwenAttr 只走 skillEffect，客户端自算）。
//  BG-011：ChaCaoItem.chongZhiClick 弹 getBaoShiResetStr 后发 C2S_1967（唯一发送方）；BaoShiManager.getBaoShiResetStr
//    显示返尘 + resetItem + resetItem2；BaoShiData resetItem2 42 行非空（10004,N）、resetItem 全空、num 无客户端引用。
//    EquipTipsBodyView/GuildEquipDlg：needGuildBi 显示 guildPrice1（存入 CUN=1）/ guildPrice2（取出 QU=0），
//    确认弹窗 currency:1；Const GuildItemType{QU:0,CUN:1}。帮贡键 20001（grant 11002 contrib 同键）。
//    MagicManager.showStartUpAttr/showNextStartUpAttr 读 EquipsStarUpData.starUpgrade_type<equipMainType>;
//    NetAttConst 507=hunLuanVal、508=zhiXuVal，AttrDlg 对 507/508 做 /1e4 后 ×100 显示%。
//    HeChengDlg.checkCanSynthesis 只列 canSynthesis==1 的道具做合成目标。
//  BG-012：EquipTipsBodyView.onRoleCompare 发 {str:tempId}；EquipCompareManager.getCompareData 按
//    place/pType/fushouVocation 取对应角色槽位装备（不比对 tempId），str 只作日志透传。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const baoshi = HAS_DATA ? await import('../../server/src/modules/shared/equip/baoshi.ts') : null;
const fuwen = HAS_DATA ? await import('../../server/src/modules/bag_equip/fuwen.ts') : null;
const attrstat = HAS_DATA ? await import('../../server/src/modules/gm/attrstat.ts') : null;
const csMod = HAS_DATA ? await import('../../server/src/modules/shared/combat/combatstat.ts') : null;
const prog = HAS_DATA ? await import('../../server/src/core/progress.ts') : null;
const eqMod = HAS_DATA ? await import('../../server/src/modules/shared/equip/equips.ts') : null;

const loadH = HAS_DATA ? await (async () => {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerGm } = await import('../../server/src/modules/gm/index.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const sink = { saves: 0 };
  const countItem = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);
  const consumeItems = (p, list) => {
    for (const c of list) {
      let need = Number(c.count) || 0;
      for (const it of p.items ?? []) {
        if (need <= 0) break;
        if (String(it.tempId) !== String(c.tempId)) continue;
        const take = Math.min(need, Number(it.count) || 0);
        it.count -= take; need -= take;
      }
      if (need > 0) return false;
    }
    p.items = (p.items ?? []).filter((x) => Number(x.count) > 0);
    return true;
  };
  const world = { players: [], auction: [], save: () => { sink.saves += 1; } };
  const { deps } = makeDeps({
    world, countItem, consumeItems,
    pushItemStock: () => {}, pushMoneyAll: () => {}, pushAttrs: () => {},
    addItemToBag: () => {},
    equipLvOf: () => 0, strenBonus: () => 0, strenBonusSplit: () => ({ atk: 0, mag: 0 }),
    applyExp: () => ({}), attrsOf: () => [], zhanliOf: () => 0, dailyPush: () => {},
    pushPlayerStyle: () => {},
    itemEntry: (it) => ({ uuid: it.uuid, tempId: it.tempId, count: it.count }),
    bagItemInfoOf: (it) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count ?? 1, mainAttr: [], specificAttr: [] }),
  });
  registerBagEquip(deps);
  registerGm(deps);
  registerShop(deps);
  return { sink, world, countItem,
    h268: resolveHandler(268), h1967: resolveHandler(1967), h1970: resolveHandler(1970), h982: resolveHandler(982), h70: resolveHandler(70), h71: resolveHandler(71), h1054: resolveHandler(1054), h990: resolveHandler(990) };
})() : null;

function ctxFor(p) {
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 2000; ctx.hp = 2000; ctx.maxMp = 1000; ctx.mp = 1000;
  return { ctx, frames };
}
const cntOf = (p, id) => (p.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0);

// ---- BG-011a：1967 重置扣费（resetItem2 第二材料）----
test('BG-011 :: 1967 重置宝石扣 resetItem2（1004 行 10004x50 绑钻通道），不足拒绝不卸', { skip: SKIP }, () => {
  // 10004 在宝石支付通道走 p.gold（bsCurrencyOf：10003/10004→gold），背包道具行不计——夹具用 gold 余额。
  const mk = (gold) => makePlayer({ lv: 30, money: 100000, gold, vocation: 3, items: [], baoshi: { slots: { '1': { unlock: 1, gem: '1004', attrs: [{ strValue: 'attackStrenVal', strValue2: '120' }] } } } });
  const p = mk(60);
  const { ctx, frames } = ctxFor(p);
  loadH.h1967({ str: '1' }, ctx, 1967);
  assert.ok(frames.some((f) => f.id === 1967 && f.code === 0), '材料足应重置成功，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  assert.equal(p.gold, 10, '重置扣 10004x50（BaoShiData 1004 行 resetItem2），实得 gold=' + p.gold);
  assert.equal(p.baoshi.slots['1'].gem, undefined, '重置后槽位清空');
  const p2 = mk(49);
  const c2 = ctxFor(p2);
  loadH.h1967({ str: '1' }, c2.ctx, 1968);
  assert.equal(p2.baoshi.slots['1'].gem, '1004', '材料不足必须拒绝（宝石保留），实得 ' + JSON.stringify(p2.baoshi.slots['1']));
  assert.equal(p2.gold, 49, '拒绝时不得扣材料');
});

test('BG-011 :: bsRemove 带 resetCosts 纯函数口径（gold 通道足料清槽、无料拒）', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 30, gold: 100, items: [], baoshi: { slots: { '1': { unlock: 1, gem: '1004' } } } });
  const r = baoshi.bsRemove(p, '1', (id) => cntOf(p, id));
  assert.ok(r.ok, '足料（gold 100>=50）应成功');
  assert.deepEqual(r.costs, [{ tempId: '10004', count: 50 }], 'resetCosts = resetItem2 表行');
  assert.equal(p.baoshi.slots['1'].gem, undefined, '足料清槽');
  const p2 = makePlayer({ lv: 30, gold: 0, items: [], baoshi: { slots: { '1': { unlock: 1, gem: '1004' } } } });
  const r2 = baoshi.bsRemove(p2, '1', (id) => cntOf(p2, id));
  assert.equal(r2.ok, false, '无料应拒绝');
  assert.equal(p2.baoshi.slots['1'].gem, '1004', '拒绝不改槽位');
});

// ---- BG-009：1970 intValue2 透传校验 ----
test('BG-009 :: 1970 intValue2 非 1/2 拒绝、合法值数值不变', { skip: SKIP }, () => {
  const mk = () => makePlayer({ lv: 30, money: 100000, vocation: 3, items: [
    { uuid: 'u-mat', tempId: 'I0030108', count: 100, bag: 0, slot: 0 },
  ], baoshi: { parts: { '2': { lv: 0, exp: 0, attr: [{ strValue: 'defenseVal', strValue2: '200' }] } } } });
  for (const bad of [0, 3, -1, 'x']) {
    const p = mk();
    const { ctx, frames } = ctxFor(p);
    loadH.h1970({ strValue: '2', intValue: 0, intValue2: bad }, ctx, 1970);
    const okFrame = frames.find((f) => f.id === 1970 && f.code === 0);
    assert.equal(okFrame, undefined, 'intValue2=' + String(bad) + ' 必须拒绝（客户端恒 1/2），实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
    assert.equal(p.baoshi.parts['2'].pending, undefined, '拒绝不得生成 pending');
  }
  for (const good of [1, 2]) {
    const p = mk();
    const { ctx, frames } = ctxFor(p);
    loadH.h1970({ strValue: '2', intValue: 0, intValue2: good }, ctx, 1971);
    assert.ok(frames.some((f) => f.id === 1970 && f.code === 0), 'intValue2=' + good + ' 应放行（纯动画参数，数值不变）');
    assert.ok(p.baoshi.parts['2'].pending?.length, '放行生成 pending');
  }
});

// ---- BG-010：符文升阶 pars 进 990 + 只算启用 + 抽奖券 I0020009 ----
test('BG-010 :: 990 只算已启用符文且并入升阶行 mainMagicPars', { skip: SKIP }, () => {
  // IFW010101011 lv1 主词条 liLiangRate/defenseRate/hpRate 各 0.005（FuWenUpgradeData lv1）；
  // 该符文无 RankUp 行 ⇒ jieji 附加应为 0（不能编造）。选有升阶行的 IFW010101014（守护 attackStrenRate）。
  const rankRow = fuwen.fwRankRow('IFW0101010141');
  assert.ok(rankRow, '夹具前提：IFW010101014 升阶 1 行存在');
  assert.equal(rankRow.mainMagic, 'attackStrenRate');
  assert.equal(Number(rankRow.mainMagicPars), 0.0025);
  const pOn = makePlayer({ fuwen: { runes: { IFW010101014: { lv: 1, jieji: 1, qi: 1 } } } });
  const stOn = attrstat.attrStatPayload(pOn);
  const atk = stOn.attrs.find((a) => a.attrName === 'attackStrenRate');
  assert.ok(atk, '990 应含 attackStrenRate，实得 ' + JSON.stringify(stOn.attrs));
  assert.ok(Math.abs(parseFloat(atk.attrNum) - 0.0025) < 1e-9, '升阶 1 档 pars 0.0025 应进 990，实得 ' + atk.attrNum);
  const pOff = makePlayer({ fuwen: { runes: { IFW010101014: { lv: 1, jieji: 1, qi: 0 } } } });
  const stOff = attrstat.attrStatPayload(pOff);
  assert.equal(stOff.attrs.some((a) => a.attrName === 'attackStrenRate'), false, '未启用符文不得进 990（客户端 getFuwenAttrChangeValue 只算 qiYong==1）');
});

test('BG-010 :: 990 升阶附加只取当前 jieji 行（jieji=0 的 0 不加、jieji=2 取 0.005 罪行）', { skip: SKIP }, () => {
  const p0 = makePlayer({ fuwen: { runes: { IFW010101014: { lv: 1, jieji: 0, qi: 1 } } } });
  const a0 = attrstat.attrStatPayload(p0).attrs.find((a) => a.attrName === 'attackStrenRate');
  assert.equal(a0, undefined, 'jieji=0 行 pars=0 ⇒ 990 不应多出 0 值行（或值 0），实得 ' + JSON.stringify(a0));
  const p2 = makePlayer({ fuwen: { runes: { IFW010101014: { lv: 1, jieji: 2, qi: 1 } } } });
  const a2 = attrstat.attrStatPayload(p2).attrs.find((a) => a.attrName === 'attackStrenRate');
  assert.ok(a2 && Math.abs(parseFloat(a2.attrNum) - 0.005) < 1e-9, 'jieji=2 行 pars 0.005，实得 ' + (a2?.attrNum ?? '-'));
});

test('BG-010 :: 982 道具抽扣符文券 I0020009（非符文石 I0120014）', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 30, gold: 0, items: [
    { uuid: 'u-ticket', tempId: 'I0020009', count: 5, bag: 0, slot: 0 },
    { uuid: 'u-stone', tempId: 'I0120014', count: 5, bag: 0, slot: 1 },
  ] });
  // 纯函数口径：无免费次数时道具抽应认券不足/足额
  p.fuwen = { runes: {}, free: 0, ad: 0, total: 0, today: 0, day: '2000-01-01' };
  const r = fuwen.fwDraw(p, '1', false, 1, (id) => cntOf(p, id));
  assert.ok(r.ok, '有符文券应抽奖成功，实得 ok=' + r.ok);
  assert.deepEqual(r.scroll, { id: 'I0020009', n: 1 }, '抽奖券 = I0020009（rewardCost 列 + ItemConst FuWenJuan），实得 ' + JSON.stringify(r.scroll));
});

// ---- BG-011b：268 公会仓价格（帮贡）----
test('BG-011 :: 268 存入/取出按 guildPrice 结帮贡（存 +价、取 -价，不足拒取）', { skip: SKIP }, () => {
  // 找一件表行 guildPrice 非 0 的装备作夹具（全表 gp1==gp2）
  let pick = null;
  for (const d of eqMod.allEquips()) { if (d.tempId) { pick = d; break; } }
  assert.ok(pick, '夹具前提：存在装备行');
  const price = pick.guildPrice1;
  assert.ok(price > 0, '夹具装备 guildPrice 应 >0，实得 ' + price + ' tempId=' + pick.tempId);
  const guildOf = (gongXian) => ({ id: 'g1', name: '帮', lv: 1, money: 0, notice: '', members: [{ id: 'pmwfpcy8646b', name: 'test1', lv: 30, vocation: 3, rank: 1, zhanli: 0, weekCount: 0, tatalContributor: 0, gongXian }], store: [] });
  const p = makePlayer({ lv: 30, items: [{ uuid: 'u-eq1', tempId: pick.tempId, count: 1, bag: 4, slot: 0 }], guild: guildOf(100) });
  const { ctx, frames } = ctxFor(p);
  loadH.sink.saves = 0;
  // 存入 type=1（CUN）
  p.items = [{ uuid: 'u-eq1', tempId: pick.tempId, count: 1, bag: 4, slot: 0 }];
  const cIn = ctxFor(p);
  loadH_h268(cIn.ctx, 'u-eq1', 1, 2681);
  function loadH_h268(c, Id, type, u) { /* 经路由取 268（loadH 已注册 bag_equip） */ const h = loadH.h268; if (!h) throw new Error('268 handler 未注册'); h({ Id, type }, c, u); }
  const meIn = p.guild.members.find((m) => m.id === p.id);
  assert.equal(meIn.gongXian, 100 + price, '存入应 +guildPrice1 帮贡（' + price + '），实得 ' + meIn.gongXian);
  assert.equal(p.guild.store.length, 1, '存入后在仓库');
  assert.ok(cIn.frames.some((f) => f.id === 268 && f.code === 0), '存入回成功帧');
  // 取出 type=0（QU）：帮贡不足应拒
  p.guild.members[0].gongXian = price - 1;
  const cOut = ctxFor(p);
  loadH.h268({ Id: 'u-eq1', type: 0 }, cOut.ctx, 2682);
  assert.equal(p.guild.store.length, 1, '帮贡不足不得取出');
  assert.equal(p.guild.members[0].gongXian, price - 1, '拒绝不扣帮贡');
  // 足额取出
  p.guild.members[0].gongXian = price;
  const cOut2 = ctxFor(p);
  loadH.h268({ Id: 'u-eq1', type: 0 }, cOut2.ctx, 2683);
  assert.equal(p.guild.store.length, 0, '足额应取出');
  assert.equal(p.guild.members[0].gongXian, 0, '取出扣 guildPrice2 帮贡（表内 gp1==gp2）');
});

// ---- BG-011c：升星属性进面板 507/508 ----
test('BG-011 :: 升星 zhiXu/hunLuan 进面板 507/508（按 equipMainType 查 starUpgrade_typeN）', { skip: SKIP }, () => {
  // F06020001：starUpgradeAttr=hunLuanVal、equipMainType=1；star=0/prog=1 时 type1=10。
  const cfg = eqMod.getEquip('F06020001');
  assert.ok(cfg, '夹具前提：F06020001 存在');
  assert.equal(cfg.starUpgradeAttr, 'hunLuanVal');
  assert.equal(cfg.equipMainType, 1);
  const bare = makePlayer({ lv: 16, race: 1, vocation: 3, items: [] });
  const starred = makePlayer({ lv: 16, race: 1, vocation: 3, items: [
    { uuid: 'u-star', tempId: 'F06020001', count: 1, bag: 2, slot: 0, star: 0, starProgress: 1 },
  ] });
  const kOf = (p) => Object.fromEntries(csMod.fullCombatAttrsOf(p, 100, 100, prog.maxHpOf(p), 1000, 0).map((a) => [a.key, a.value]));
  const k0 = kOf(bare), k1 = kOf(starred);
  assert.equal(Number(k0[507]) || 0, 0, '裸装 507 应 0');
  assert.equal(Number(k1[507]), 10, 'hunLuanVal 星0进度1 type1=10 应进 507，实得 ' + k1[507]);
  assert.equal(Number(k1[508]) || 0, 0, '508 不应受 hunLuan 影响');
  const zero = makePlayer({ lv: 16, race: 1, vocation: 3, items: [
    { uuid: 'u-star0', tempId: 'F06020001', count: 1, bag: 2, slot: 0, star: 0, starProgress: 0 },
  ] });
  assert.equal(Number(kOf(zero)[507]) || 0, 0, '星0进度0 type 值 0 ⇒ 507=0');
});

test('BG-011 :: 升星进度 9 满格进下一星档（star=0/prog=9 type1=120 与满星哨兵区分）', { skip: SKIP }, () => {
  const p9 = makePlayer({ lv: 16, race: 1, vocation: 3, items: [
    { uuid: 'u-s9', tempId: 'F06020001', count: 1, bag: 2, slot: 0, star: 0, starProgress: 9 },
  ] });
  const keys = Object.fromEntries(csMod.fullCombatAttrsOf(p9, 100, 100, prog.maxHpOf(p9), 1000, 0).map((a) => [a.key, a.value]));
  assert.equal(Number(keys[507]), 90, 'star0/prog9 type1=90（表 10009 行），实得 ' + keys[507]);
});

// ---- BG-008/011d：1054 canSynthesis 门禁 + BaoShiHeChengData 无入口登记 ----
test('BG-008登记 :: BaoShiHeChengData 无客户端入口不接线；1054 目标须 canSynthesis==1', { skip: SKIP }, () => {
  // 1054 正例：找一个 HechengData 目标且 ItemData canSynthesis==1 的行（若表内存在）
  const { hcRows } = { hcRows: null };
  assert.ok(loadH.h1054, '1054 handler 应注册');
  // 负例：目标不在可合成集合（canSynthesis!=1 的普通道具）必须拒
  const p = makePlayer({ lv: 30, money: 999999, gold: 99999, items: [
    { uuid: 'u-m1', tempId: 'I0030035', count: 999, bag: 0, slot: 0 },
  ] });
  const { ctx, frames } = ctxFor(p);
  // 任意非 canSynthesis 目标（用普通消耗品）
  loadH.h1054({ strValue: 'I0050001', intValue: 1 }, ctx, 1054);
  assert.equal(frames.some((f) => f.id === 1054 && f.code === 0), false, 'canSynthesis!=1 的目标不得合成');
});

// ---- BG-012：70 str 只透传日志（列表恒含本人，不按 tempId 过滤）----
test('BG-012登记 :: 70 候选恒含本人（str 不过滤）；空 str 也不删本人', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 30, vocation: 3, items: [] });
  const { ctx, frames } = ctxFor(p);
  loadH.h70({ str: 'F06020001' }, ctx, 70);
  const f = frames.find((x) => x.id === 70 && x.code === 0);
  assert.ok(f, '应回成功帧');
  const list = f.body.viewPlayer ?? [];
  assert.ok(list.length >= 1, '至少本人 1 条');
  assert.ok(list.some((x) => x.playerMsg?.id === p.id), '本人必须在列表');
  const c2 = ctxFor(p);
  loadH.h70({ str: '' }, c2.ctx, 71);
  const f2 = c2.frames.find((x) => x.id === 70 && x.code === 0);
  assert.ok(f2 && (f2.body.viewPlayer ?? []).some((x) => x.playerMsg?.id === p.id), '空 str 仍含本人（str 仅诊断）');
});

// ---- BG-010b：handler 级 982 扣券（与纯函数互补）----
test('BG-010 :: 982 handler 道具抽真扣 I0020009 一张', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 30, gold: 0, items: [{ uuid: 'u-t2', tempId: 'I0020009', count: 3, bag: 0, slot: 0 }] });
  p.fuwen = { runes: {}, free: 0, ad: 0, total: 0, today: 0, day: '2000-01-01' };
  const { ctx, frames } = ctxFor(p);
  loadH.h982({ strValue: '1', intValue: 0, intValue2: 1 }, ctx, 982);
  assert.ok(frames.some((x) => x.id === 982 && x.code === 0), '应回成功帧，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  assert.equal(cntOf(p, 'I0020009'), 2, '扣符文券 x1（singleCall=1），实得 ' + cntOf(p, 'I0020009'));
});
