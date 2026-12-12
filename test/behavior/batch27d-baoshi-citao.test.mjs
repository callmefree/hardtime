// Batch 27D (BG-005/BG-006/BG-007)：部位洗练词缀结算 + 63 回包真实属性 + 1965 预览不扣费。
//
// BG-005 取证（client-hot-486/ + server/data/config/）：
//   · BaoShiBWCiTiaoData 160 行：id/attr/attrVal/duration/desc，attr 全为 addBuffBySourceType、
//     duration 全 -1（永久）；attrVal 共 10 组（boss/jingying/highHp/lowHp + attackmagic 红/蓝/黄 + limingzhi 红/蓝/黄）。
//   · BaoShiBuWeiChaCaoData 63 行 qualityAttr_4 池（xlLv>=5）含 bs_* 名，qualityAttr_NPars 给数值：
//     boss/jingying 0.02~0.05、highHp 0.05~0.095、lowHp 0.03~0.06（= desc 百分比）、
//     attackmagic 0.00165/级起、limingzhi 0.0495/级起（desc「提高…宝石等级之和的 X%」，
//     pars 按级线性：xlLv5 每级 0.00165/0.0495，desc 0.17%/4.95% ≈ pars×103 舍入档）。
//   · 客户端展示：BaoShiChaCaoView.renderItemShuXing / BaoShiChaCaoXiLianDlg.showChaCaoInfo
//     先 getMagicNameById(strValue)，无名才查 BWCiTiaoData.desc；同读 chaCaoAttr[0].strValue2 显示数值
//     （>1 原样、<=1 ×100%）⇒ 服务端存档 bs_* 的 strValue2 必须是 pars 率值（现行 rollPartAttrs 已如此）。
//   · 普通属性名（非 bs_/非 CiTiao id）面板口径与套装同名：defenseVal→护甲、attackStrenVal/magicStrenVal→键16/17、
//     hpVal→血上限、hpRate→血上限%、四维→键5/6/7/8、jianShangRate→键29（见 suitgongming 头注通道表）。
// BG-006：EquipUpgradeDlg.onRefreshUpgrade 读回包 jieji/mainAttr/specificAttr 写回 itemInfo 重绘（EquipUpgradeView 同）。
// BG-007：BaoShiXiLianDlg 两阶段（1965 预览 isBaoCun=false、保存才落、放弃弹 001127 二次确认）；本批按任务书：
//   只登记确认现状（1965 预览即扣、1968 保存免费），不改扣费时点；定性待 BG-014 抓包（见台账）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const mod = HAS_DATA ? await import('../../server/src/modules/shared/equip/baoshi.ts') : null;
const csMod = HAS_DATA ? await import('../../server/src/modules/shared/combat/combatstat.ts') : null;
const prog = HAS_DATA ? await import('../../server/src/core/progress.ts') : null;
const eqMod = HAS_DATA ? await import('../../server/src/modules/shared/equip/equips.ts') : null;

// 部位槽：mainType2 槽 1(红)/2(蓝)/3(黄)；mainType3 槽 16(红)/17(蓝)/18(黄)。
// 宝石 realId：1005=红5级、2005=蓝5级、3005=黄5级（BaoShiData slotcolor 1/2/3）。
const gemSlot = (slotId, realId) => ({ [slotId]: { unlock: 1, gem: realId } });
const partPlayer = (parts, slots = {}) => makePlayer({ lv: 16, race: 1, vocation: 3, baoshi: { slots, parts } });
// xlLv5、mainType=2,4,5,8,10 行：pool0 defenseVal520/hpVal340/attackStrenVal340/magicStrenVal340；
// pool1 liLiangVal150/minJieVal150/zhiLiVal150/naiLiVal42；pool4 bs_bossDamage16 pars 0.05。
// xlLv5、mainType=3,12,13,1 行：pool4 bs_limingzhi11 pars 0.0495；mainType=11,9,7,6 行：bs_attackmagic11 pars 0.00165。

test('BG-005 :: 普通属性名词缀进战斗面板：护甲/攻强/血上限/四维同名通道', { skip: SKIP }, () => {
  const bare = partPlayer({});
  const c0 = csMod.combatStatsOf(bare);
  const pDef = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'defenseVal', strValue2: '520' }] } });
  assert.equal(csMod.combatStatsOf(pDef).defense, c0.defense + 520, 'defenseVal 520 进护甲');
  const pAtk = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'attackStrenVal', strValue2: '340' }] } });
  const cAtk = csMod.combatStatsOf(pAtk);
  assert.equal(cAtk.minAtk, c0.minAtk + 340, 'attackStrenVal 进 minAtk');
  assert.equal(cAtk.maxAtk, c0.maxAtk + 340, 'attackStrenVal 进 maxAtk');
  const pHp = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'hpVal', strValue2: '340' }] } });
  const h0 = prog.maxHpOf(bare);
  assert.equal(prog.maxHpOf(pHp), h0 + 340, 'hpVal 进血上限');
  const pV = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'liLiangVal', strValue2: '150' }] } });
  const keys = Object.fromEntries(csMod.fullCombatAttrsOf(pV, 100, 100, prog.maxHpOf(pV), 1000, 0).map((a) => [a.key, a.value]));
  assert.equal(Number(keys[6]), 31 + 150, 'liLiangVal 进键6 力量');
});

test('BG-005 :: 率值与条件通道：hpRate 进血上限、jianShangRate 进键29', { skip: SKIP }, () => {
  const bare = partPlayer({});
  const h0 = prog.maxHpOf(bare);
  const pHpRate = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'hpRate', strValue2: '0.026' }] } });
  assert.equal(prog.maxHpOf(pHpRate), Math.round(h0 * 1.026), 'hpRate 2.6% 放大血上限（xlLv5 pool3 pars）');
  const pJs = partPlayer({ '2': { lv: 5, attr: [{ strValue: 'jianShangRate', strValue2: '0.02' }] } });
  const keys = Object.fromEntries(csMod.fullCombatAttrsOf(pJs, 100, 100, prog.maxHpOf(pJs), 1000, 0).map((a) => [a.key, a.value]));
  assert.equal(Number(keys[29]), 0.005 + 0.02, 'jianShangRate 进键29 减伤率（人类种族 0.005 + 部位 0.02）');
});

test('BG-005 :: 红宝石等级联动词缀：attackmagic 按级进攻强率、limingzhi 按级进四维', { skip: SKIP }, () => {
  const bare = partPlayer({});
  const c0 = csMod.combatStatsOf(bare);
  // mainType 11 部位 bs_attackmagic11（0.00165/级）+ 红槽 13 挂红5级 ⇒ 等级和=5，0.00165×5=0.00825 攻强率
  const pA = partPlayer({ '11': { lv: 5, attr: [{ strValue: 'bs_attackmagic11', strValue2: '0.00165' }] } },
    { ...gemSlot('13', '1005') });
  const bA = mod.bsCitaoBonusOf(pA);
  assert.ok(Math.abs(bA.attackStrenRate - 0.00825) < 1e-9, 'attackmagic 率 = pars×红宝石等级和，实得 ' + bA.attackStrenRate);
  assert.ok(Math.abs(bA.magicStrenRate - 0.00825) < 1e-9, '法强同率');
  assert.ok(Math.abs(csMod.combatStatsOf(pA).citaoAtkRate - 0.0165) < 1e-9, '攻强率合计进战斗面板');
  assert.ok(csMod.combatStatsOf(pA).minAtk >= c0.minAtk, '攻强率不降低攻击');
  // mainType 3 部位 bs_limingzhi11（0.0495/级）+ 红槽 16 红5级 ⇒ 0.2475 四维率 ⇒ 智力键 123+round(123×0.2475)=200
  const pL = partPlayer({ '3': { lv: 5, attr: [{ strValue: 'bs_limingzhi11', strValue2: '0.0495' }] } }, gemSlot('16', '1005'));
  const bL = mod.bsCitaoBonusOf(pL);
  assert.ok(Math.abs(bL.liLiangMinJieZhiLiRate - 0.2475) < 1e-9, 'limingzhi 率 = pars×红宝石等级和，实得 ' + bL.liLiangMinJieZhiLiRate);
  const keys = Object.fromEntries(csMod.fullCombatAttrsOf(pL, 100, 100, prog.maxHpOf(pL), 1000, 0).map((a) => [a.key, a.value]));
  assert.equal(Number(keys[8]), 153, '智力键 123+round(123×0.2475)=153');
  assert.equal(Number(keys[6]), 31 + Math.round(31 * 0.2475), '力量键同率');
  // 无红宝石（空槽）⇒ 率为 0
  const pEmpty = partPlayer({ '3': { lv: 5, attr: [{ strValue: 'bs_limingzhi11', strValue2: '0.0495' }] } });
  assert.equal(mod.bsCitaoBonusOf(pEmpty).liLiangMinJieZhiLiRate, 0, '无对应色宝石等级和为 0 则联动为 0');
});

test('BG-005 :: 登记不做：条件效果词缀不进伤害/面板；pending 不结算；同组多部位取最高档不相加', { skip: SKIP }, () => {
  const bare = partPlayer({});
  const c0 = csMod.combatStatsOf(bare);
  const pBoss = partPlayer({ '2': { lv: 20, attr: [{ strValue: 'bs_bossDamage16', strValue2: '0.05' }] } });
  const cBoss = csMod.combatStatsOf(pBoss);
  assert.equal(cBoss.minAtk, c0.minAtk, 'Boss 伤害词缀登记不做（TC-030 冻结）：minAtk 不变');
  assert.equal(cBoss.maxAtk, c0.maxAtk, 'Boss 伤害词缀登记不做：maxAtk 不变');
  assert.equal(mod.bsCitaoBonusOf(pBoss).bossDamageRate, 0.05, '效果率仍汇总登记供后续批次');
  // 同组多部位：取最高档（各部位各挂一永久 buff、加成不叠加的登记口径）
  const pDup = partPlayer({
    '2': { lv: 20, attr: [{ strValue: 'bs_bossDamage16', strValue2: '0.05' }] },
    '4': { lv: 5, attr: [{ strValue: 'bs_bossDamage1', strValue2: '0.02' }] },
  });
  assert.equal(mod.bsCitaoBonusOf(pDup).bossDamageRate, 0.05, '同组取最高不相加（非 0.07）');
  // pending（1970 抽出未保存）不得结算
  const pPend = partPlayer({ '2': { lv: 5, pending: [{ strValue: 'defenseVal', strValue2: '999' }] } });
  assert.equal(csMod.combatStatsOf(pPend).defense, c0.defense, 'pending 未保存词条不得结算');
  // 无公式字段登记不做：defenseChuanTouRate 只进汇总登记项，不改护甲/攻击
  const pPen = partPlayer({ '3': { lv: 5, attr: [{ strValue: 'defenseChuanTouRate', strValue2: '0.0124' }] } });
  const cPen = csMod.combatStatsOf(pPen);
  assert.equal(cPen.defense, c0.defense, 'defenseChuanTouRate 登记不做：护甲不变');
  assert.equal(cPen.minAtk, c0.minAtk, 'defenseChuanTouRate 登记不做：攻击不变');
});

test('BG-005 :: 1970 抽词条数值仍取池 pars（存档口径回归）', { skip: SKIP }, () => {
  const p = partPlayer({ '2': { lv: 0, attr: [{ strValue: 'defenseVal', strValue2: '200' }] } });
  const r = mod.bsPartRoll(p, '2');
  assert.ok(r.ok, '抽词条应成功');
  const pend = r.body.chaCaoAttr[0];
  const poolNames = ['defenseVal', 'hpVal', 'attackStrenVal', 'magicStrenVal', 'liLiangVal', 'minJieVal', 'zhiLiVal', 'naiLiVal', 'zhaoJiaVal', 'shanDuoVal', 'geDangVal', 'renXingVal', 'huoYanResistanceVal', 'bingShuangResistanceVal', 'hpRate'];
  assert.ok(poolNames.includes(pend.strValue), 'xlLv0 池名域，实得 ' + pend.strValue);
  const parsByName = { defenseVal: '200', hpVal: '100', attackStrenVal: '100', magicStrenVal: '100', liLiangVal: '50', minJieVal: '50', zhiLiVal: '50', naiLiVal: '10', zhaoJiaVal: '50', shanDuoVal: '50', geDangVal: '50', renXingVal: '50', huoYanResistanceVal: '5', bingShuangResistanceVal: '5', hpRate: '0.01' };
  assert.equal(pend.strValue2, parsByName[pend.strValue], '数值 = BaoShiBuWeiChaCaoData pool pars');
});

// ---- BG-006/007 handler 级（真实 register + router，与 27b 同范式）----
const loadH = HAS_DATA ? await (async () => {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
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
    world,
    countItem, consumeItems,
    pushItemStock: () => {}, pushMoneyAll: () => {}, pushAttrs: () => {},
    // 与 server/src/index.ts:1218 bagItemInfoOf 同优先级链（random → 静态 mainAttr → 表），返回真实属性对
    bagItemInfoOf: (it) => {
      const cfg = eqMod.getEquip(it.tempId);
      return {
        tempId: it.tempId, uuid: it.uuid,
        mainAttr: (it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : (cfg?.mainAttr ?? []))).map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
        specificAttr: (it.random?.specificAttr?.length ? it.random.specificAttr : (cfg?.specificAttr ?? [])).map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
      };
    },
  });
  registerBlacksmith(deps);
  registerBagEquip(deps);
  return { sink, h63: resolveHandler(63), h1965: resolveHandler(1965), h1968: resolveHandler(1968) };
})() : null;

function ctxFor(p) {
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 2000; ctx.hp = 2000; ctx.maxMp = 1000; ctx.mp = 1000;
  return { ctx, frames };
}
function findCfgEquip() {
  // 找一件表行自带 mainAttr 的装备（法杖/防具系），供「无实例值」用例取表真值对照
  const { getEquip } = eqMod;
  for (const id of ['F03000001', 'F03000002', 'F01000022', 'E02010022']) {
    const c = getEquip(id);
    if (c?.mainAttr?.length) return { id, cfg: c };
  }
  return null;
}

test('BG-006 :: 63 成功回包含实例真实 mainAttr/specificAttr（非空数组）', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 20, money: 10000000, items: [
    { uuid: 'u63a', tempId: 'F03000001', count: 1, bag: 4, slot: 0, upLv: 0,
      random: { mainAttr: [{ strValue: 'minAttackVal', strValue2: '53' }, { strValue: 'maxAttackVal', strValue2: '80' }], specificAttr: [{ strValue: 'defenseVal', strValue2: '35' }] } },
    { uuid: 'u-spirit', tempId: 'I0030030', count: 9999, bag: 0, slot: 1 },
  ] });
  const { ctx, frames } = ctxFor(p);
  loadH.h63({ strValue: 'u63a' }, ctx, 63);
  const f = frames.find((x) => x.id === 63 && x.code === 0);
  assert.ok(f, '应回 S2C_63 成功帧，实得 ' + JSON.stringify(frames.map((x) => [x.id, x.code])));
  assert.deepEqual(f.body.mainAttr, [{ strValue: 'minAttackVal', strValue2: '53' }, { strValue: 'maxAttackVal', strValue2: '80' }], 'mainAttr = 实例 random 真值（修前恒 []）');
  assert.deepEqual(f.body.specificAttr, [{ strValue: 'defenseVal', strValue2: '35' }], 'specificAttr = 实例 random 真值（修前恒 []）');
  assert.equal(f.body.jieji, 1);
  assert.equal(p.items.find((x) => x.uuid === 'u63a').upLv, 1, 'upLv 落库不变');
});

test('BG-006 :: 63 无实例属性时回表行真值（random → 静态 → 表链）', { skip: SKIP }, () => {
  const found = findCfgEquip();
  assert.ok(found, '夹具前提：存在表行自带 mainAttr 的装备');
  const p = makePlayer({ lv: 20, money: 10000000, items: [
    { uuid: 'u63b', tempId: found.id, count: 1, bag: 4, slot: 0, upLv: 0 },
    { uuid: 'u-spirit', tempId: 'I0030030', count: 9999, bag: 0, slot: 1 },
  ] });
  const { ctx, frames } = ctxFor(p);
  loadH.h63({ strValue: 'u63b' }, ctx, 64);
  const f = frames.find((x) => x.id === 63 && x.code === 0);
  assert.ok(f, '应回 S2C_63 成功帧');
  const want = found.cfg.mainAttr.map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') }));
  assert.deepEqual(f.body.mainAttr, want, '无实例值时回 EquipsData 表行 mainAttr');
  assert.ok(Array.isArray(f.body.specificAttr), 'specificAttr 恒数组');
});

test('BG-007登记确认 :: 1965 预览即扣现状锁定、1968 保存不扣（定性待 BG-014 抓包）', { skip: SKIP }, () => {
  // 任务书-BG-007：本批只登记确认现状，不改扣费时点；孰对孰错待官服抓包（1965 帧是否带扣减推送）。
  // 本测把现行时点钉死防误改：1965 扣尘+绑金（BaoShiXiLianData 1005 行 refine 50001,7 / refine2 10002,1000），1968 不扣。
  const p = makePlayer({ lv: 30, money: 100000, vocation: 3, items: [
    { uuid: 'u-dust', tempId: '50001', count: 100, bag: 0, slot: 0 },
  ], baoshi: { slots: { '1': { unlock: 1, gem: '1005', attrs: [{ strValue: 'attackStrenVal', strValue2: '120' }] } } } });
  const { ctx, frames } = ctxFor(p);
  loadH.h1965({ strValue: '1', intValue: 0 }, ctx, 1965);
  const dust = () => (p.items.find((x) => String(x.tempId) === '50001')?.count ?? 0);
  assert.equal(dust(), 93, '现状确认：1965 预览即扣宝石之尘×7（1005 行 refine）');
  assert.equal(p.money, 99000, '现状确认：1965 预览即扣绑金×1000（refine2）');
  assert.ok(frames.some((x) => x.id === 1965 && x.code === 0), '预览回成功帧');
  const pend = p.baoshi.slots['1'].pending;
  assert.ok(pend?.length, '预览生成 pending');
  loadH.h1968({ strValue: '1', intValue: 1 }, ctx, 1966);
  assert.equal(dust(), 93, '保存时点维持现状：1968 不扣费（BG-007/BG-014 待抓包定性另行处理）');
  assert.equal(p.money, 99000, '保存不扣绑金');
  assert.deepEqual(p.baoshi.slots['1'].attrs, pend, '保存把 pending 落为 attrs');
});
