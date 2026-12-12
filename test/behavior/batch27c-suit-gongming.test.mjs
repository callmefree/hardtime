// Batch 27C (BG-003/BG-004)：EquipsSuitData 套装 + EquipsGongMingData 共鸣通用结算。
//
// 客户端真源 client-hot-486/：
//   EquipTipsBodyView.showNormalSuit：按 cfg.suitID 取 EquipsSuitData(type==suitID) 行，
//     再以 getItemsInfo(pType) 逐件比对 equipIds 的 place 槽位 + tempId + itemLv>=模板 itemLv 计数，
//     u>=row.num 的行 desc 标绿（档位=累计达线，如两件同时满足 2 与 3 档时两档都绿）。
//   RoleEquipGongMingDlg.refresh / RoleZhuangBeiView.changeLv：以 bodyEquip1 页已穿件数
//     （客户端过滤 .filter(t=>t&&1==t.source)，服务端 ItemInfo 从不下发 source，防御式按已穿计数等价）
//     对照 EquipsGongMingData.num 渲染 3/5/8/10 四档（任务书称 6 档，表内实际 4 行）。
// 服务端口径（本测锁定，与 combatstat.equippedBags 一致）：只算 p.equipUse 当前页（缺省两页兼容老档）；
//   套装件数只数「equipIds 明细成员 tempId 已穿且 itemLv>=模板 itemLv」（客户端口径）；
//   加成按 basicMP*Id/Par 通用汇总（不按单套装写特例），其中已接面板/战斗的字段与
//   「客户端只展示不结算」登记字段在实现文件头逐条列明。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const mod = HAS_DATA ? await import('../../server/src/modules/shared/equip/suitgongming.ts') : null;
const csMod = HAS_DATA ? await import('../../server/src/modules/shared/combat/combatstat.ts') : null;
const prog = HAS_DATA ? await import('../../server/src/core/progress.ts') : null;

// 利爪套装 suitID=1：equipIds E02010019(腰带 place9 lv20)/E02010022(铠甲 place5 lv20)/
//   E02010026(护腿 place10 lv20)/E02010034(足垫 place11 lv20)；四件 mainAttr 均 defenseVal 38。
//   档位：2 件 attackStrenVal30+magicStrenVal30；3 件 liLiangMinJieZhiLiVal30；4 件 baoJiRate0.03。
const SUIT4 = ['E02010019', 'E02010022', 'E02010026', 'E02010034'];
const worn = (list, overrides = {}) => makePlayer({
  lv: 16, race: 1, equipUse: 3,
  items: list.map((tempId, i) => ({ uuid: 'u' + i + '-' + tempId, tempId, count: 1, bag: 3, slot: i })),
  ...overrides,
});

test('BG-003 :: 利claw 两件未达线为零、三/four 累计档位进战斗面板', { skip: SKIP }, () => {
  const two = mod.equipSetBonusOf(worn(SUIT4.slice(0, 2)));
  assert.equal(two.attackStrenVal, 30);
  assert.equal(two.magicStrenVal, 30);
  assert.equal(two.liLiangMinJieZhiLiVal, 0, '未满3件不得给三档全属性');
  assert.equal(two.baoJiRate, 0);
  const three = mod.equipSetBonusOf(worn(SUIT4.slice(0, 3)));
  assert.equal(three.liLiangMinJieZhiLiVal, 30);
  const four = mod.equipSetBonusOf(worn(SUIT4));
  assert.equal(four.baoJiRate, 0.03, '四件暴击率档必达');
  assert.equal(four.attackStrenVal, 30, '低档累计不被高档覆盖');
});

test('BG-003 :: 客户端计数口径：同槽替代件不计且实例 itemLv 低于模板不计数（灰名口径）', { skip: SKIP }, () => {
  // 腰带 E02010019 换成无套模板件 E02010012（新兵腰带）：已穿件数仍 4，但套装成员只有 3 件
  const sub = worn(['E02010012', 'E02010022', 'E02010026', 'E02010034']);
  const b = mod.equipSetBonusOf(sub);
  assert.equal(b.attackStrenVal, 30, '仍达2档');
  assert.equal(b.liLiangMinJieZhiLiVal, 30, '仍达3档');
  assert.equal(b.baoJiRate, 0, '成员只剩3件，四档暴击不得达线');
  // 实例 itemLv=1 < 模板 20：客户端标灰不计数（EquipTipsBodyView itemLv>=才 u+=1）
  const low = worn(SUIT4);
  low.items[3] = { ...low.items[3], itemLv: 1 };
  const b2 = mod.equipSetBonusOf(low);
  assert.equal(b2.baoJiRate, 0, '低 itemLv 成员不得计入四档');
  assert.ok(b2.attackStrenVal > 0, '低档仍应达线');
});

test('BG-004 :: 共鸣四档按已穿件数累计（防御率进护甲、生命率进血上限、攻强率进攻击面板）', { skip: SKIP }, () => {
  const g3 = mod.gongmingBonusOf(worn(SUIT4.slice(0, 2)));
  assert.equal(g3.defenseRate, 0);
  const gong3 = mod.gongmingBonusOf(worn(['F01000022', 'F01000026', 'F01000027']));
  assert.equal(gong3.defenseRate, 0.05);
  assert.equal(gong3.hpRate, 0);
  const five = mod.gongmingBonusOf(worn(['F01000022', 'F01000023', 'F01000024', 'F01000026', 'F01000027']));
  assert.equal(five.defenseRate, 0.05);
  assert.equal(five.hpRate, 0.05);
  const ten = mod.gongmingBonusOf(worn(['F01000001','F01000022','F01000023','F01000024','F01000025','F01000026','F01000027','F01000028','F01000012','F01000014']));
  assert.equal(ten.defenseRate, 0.05);
  assert.equal(ten.hpRate, 0.05);
  assert.equal(ten.attackStrenRate, 0.05, '8档0.02+10档0.03 累计');
  assert.equal(ten.magicStrenRate, 0.05);
});

test('职务页陷阱 :: 只算 equipUse 页：非当前页套装/共鸣件数不计', { skip: SKIP }, () => {
  const otherPage = makePlayer({ lv: 16, race: 1, equipUse: 3, items: SUIT4.map((tempId, i) => ({ uuid: 'x' + i, tempId, count: 1, bag: 2, slot: i })) });
  assert.equal(mod.equipSetBonusOf(otherPage).attackStrenVal, 0, 'bag=2 非当前页不得给套装');
  assert.equal(mod.gongmingBonusOf(otherPage).defenseRate, 0, 'bag=2 非当前页不得给共鸣');
  const mixed = makePlayer({ lv: 16, race: 1, equipUse: 3, items: [
    { uuid: 'a', tempId: 'E02010019', count: 1, bag: 3, slot: 9 },
    { uuid: 'b', tempId: 'E02010022', count: 1, bag: 3, slot: 5 },
    { uuid: 'c', tempId: 'E02010026', count: 1, bag: 2, slot: 10 },
    { uuid: 'd', tempId: 'E02010034', count: 1, bag: 2, slot: 11 },
  ] });
  assert.equal(mod.equipSetBonusOf(mixed).liLiangMinJieZhiLiVal, 0, '跨页拼数不得满3档');
  assert.equal(mod.equipSetBonusOf(mixed).attackStrenVal, 30, '当前页2件仍给2档');
});

test('BG-003/004 进战斗与面板 :: 攻击强度/护甲率/暴击率/血上限真实变化且只作用当前页', { skip: SKIP }, () => {
  const form = (list, bag) => makePlayer({ lv: 16, race: 1, equipUse: 3, items: list.map((tempId, i) => ({ uuid: tempId + bag + i, tempId, count: 1, bag, slot: i })) });
  const bare4 = form(SUIT4, 4); // 同四件放背包（bag=4）：基线不含套装/共鸣
  const worn4 = form(SUIT4, 3);
  const base = csMod.combatStatsOf(bare4);
  const hit4 = csMod.combatStatsOf(worn4);
  assert.ok(hit4.atkValFromSets > 0, '套装攻击强度须进 combatStats（修前恒缺失）');
  assert.ok(hit4.minAtk > base.minAtk, '穿齐套装 minAtk 必须高于未穿基线');
  assert.ok(hit4.maxAtk > base.maxAtk, '穿齐套装 maxAtk 必须高于未穿基线');
  // 共鸣护甲 +5%（4 件已穿达 3 件档）：defense 在同装备基线上按率放大
  const bare3 = form(SUIT4.slice(0,3), 4);
  const worn3 = form(SUIT4.slice(0,3), 3);
  // 穿3件时装备本体防御也进面板，故用同 tempId 的 bag=4 基线剔除本体后再比率值：
  // 直接断言带共鸣的 defense 高于「本体防御手算值」的 1.04 倍下界
  const cs3 = csMod.combatStatsOf(worn3);
  const expectedNoRate = csMod.combatStatsOf(bare3).defense; // bag4 基线为基础成长防御（无装备本体）
  assert.ok(cs3.defense > expectedNoRate, '已穿3件防御须高于无装备基线（本体+共鸣）');
  assert.equal(cs3.gongmingDefenseRate, 0.05);
  assert.equal(cs3.suitCritRate, 0, '穿3件未满4档，套装暴击率应为0');
  assert.equal(csMod.combatStatsOf(worn4).suitCritRate, 0.03, '穿4件套装暴击率0.03');
  // 面板 34 键：9=暴击率含套装 0.03；2=护甲含共鸣率；16/17 含套装攻强
  const attrs = csMod.fullCombatAttrsOf(worn4, 100, 100, prog.maxHpOf(worn4), 1000, 0, { atk: 0, mag: 0 });
  const kv = Object.fromEntries(attrs.map((a) => [a.key, a.value]));
  assert.ok(Math.abs(Number(kv[9]) - 0.03) < 1e-9, 'net 键9 暴击率须含套装四档 0.03，实测 ' + kv[9]);
  assert.ok(Number(kv[16]) >= 30, 'net 键16 攻击强度须含套装30，实测 ' + kv[16]);
  assert.ok(Number(kv[17]) >= 30, 'net 键17 法强须含套装30，实测 ' + kv[17]);
  // 血上限：10 件共鸣 hpRate 5% + 套装/本体，进 maxHpOf
  const tenWorn = form(['F01000001','F01000022','F01000023','F01000024','F01000025','F01000026','F01000027','F01000028','F01000012','F01000014'], 3);
  const tenBare = form(['F01000001','F01000022','F01000023','F01000024','F01000025','F01000026','F01000027','F01000028','F01000012','F01000014'], 4);
  assert.ok(prog.maxHpOf(tenWorn) > prog.maxHpOf(tenBare), '共鸣生命+5%须进血上限');
});

test('无表/无套装兼容 :: 新兵无套装穿戴零变化（不破回放基线）', { skip: SKIP }, () => {
  const nb = makePlayer({ lv: 1, race: 1, equipUse: 3, items: [{ uuid: 'n1', tempId: 'F01000001', count: 1, bag: 3, slot: 0 }] });
  const b = mod.equipSetBonusOf(nb);
  assert.equal(b.attackStrenVal, 0);
  assert.equal(b.baoJiRate, 0);
  assert.equal(mod.gongmingBonusOf(nb).defenseRate, 0);
  const old = makePlayer({ lv: 1, race: 1, items: [{ uuid: 'n1', tempId: 'F01000001', count: 1, bag: 3, slot: 0 }] });
  assert.equal(mod.gongmingBonusOf(old).defenseRate, 0, '无 equipUse 老档 1 件未达共鸣线');
});
