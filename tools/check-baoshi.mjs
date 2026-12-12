#!/usr/bin/env node
/**
 * 第 210 轮：宝石系统单元探针（纯逻辑，不起服）。
 *
 * 覆盖 14 张 BaoShi* 表：60 颗宝石 / 43 槽 / 63 条部位洗练 / 4 颗多彩 / 64 级多彩升级与改造 / 常量；
 * 面板结构（43 槽、13 部位、realId、event 非 null、属性统计）；1961 激活；1962 镶嵌 / 1963 升级 / 1964 替换
 * 的槽色、锁定、占用与累计差额成本；1965/1968 宝石洗练；1970/1971 部位洗练（exp 升级、事件减费、封顶）；
 * 1972 部位激活；1973/1974/1975/1976 多彩解锁、概率升级、保底、锁定改造；以及 bsReset。
 */
import * as B from '../server/src/modules/shared/equip/baoshi.ts';

let pass = 0;
let fail = 0;
const ck = (name, ok) => { if (ok) pass++; else { fail++; console.log('FAIL ' + name); } };
function mkPlayer(extra = {}) {
  return { id: 'bs1', name: 't', lv: 60, money: 1000000, gold: 1000000, wallets: {}, items: [], ...extra };
}
const costOf = (r, id) => (r.costs ?? []).find((c) => c.tempId === id)?.count ?? 0;
const refundOf = (r, id) => (r.refunds ?? []).find((c) => c.tempId === id)?.count ?? 0;

// ---------- 1. 配置 ----------
const gems = B.bsGemRows();
const slots = B.bsSlotRows();
const parts = B.bsPartRows();
ck('宝石 60 条', gems.length === 60);
ck('宝石 realId 1001..6010', gems[0].realId === '1001' && gems[59].realId === '6010');
ck('槽 43 个', slots.length === 43);
ck('槽 slotId 1..43', slots.every((r, i) => r.slotId === String(i + 1)));
ck('只有 slot1 默认解锁', slots.filter((r) => Number(r.unlock) > 0).map((r) => r.slotId).join(',') === '1');
ck('部位洗练 63 条', parts.length === 63);
ck('多彩 4 颗', B.bsDuoRows().length === 4);
ck('多彩升级 64 级', B.bsDuoUpRows().length === 64);
ck('多彩改造 64 级', B.bsDuoGaiZaoRows().length === 64);
ck('常量 gaiZaoMinCount=30', B.bsConstInt('gaiZaoMinCount') === 30);
ck('常量 gaiZaoMaxLock=1', B.bsConstInt('gaiZaoMaxLock') === 1);
ck('常量 v0MaxLv=12 / v1MaxLv=20', B.bsConstInt('v0MaxLv') === 12 && B.bsConstInt('v1MaxLv') === 20);
ck('幸运物 I0030109,1', B.bsLuckyItem().tempId === 'I0030109' && B.bsLuckyItem().count === 1);
ck('多彩开放等级 60', B.bsConstInt('duoCaiOpen') === 60);

// ---------- 2. 1966 面板 ----------
const p = mkPlayer();
let panel = B.bsPanel(p);
ck('面板 43 槽', panel.baoShiChaCaoInfo.length === 43);
ck('slot1 已激活空槽 unLock=1', panel.baoShiChaCaoInfo[0].unLock === 1 && panel.baoShiChaCaoInfo[0].baoshi.id === '');
ck('slot2 未激活 unLock=0', panel.baoShiChaCaoInfo[1].unLock === 0);
ck('空槽 baoshi 恒有对象（客户端 showBaoShi 读 .id）', panel.baoShiChaCaoInfo.every((s) => typeof s.baoshi?.id === 'string' && Array.isArray(s.baoshi.baoShiAttr)));
ck('面板 13 部位', panel.chaCaoAttrInfo.length === 13);
ck('部位 mainType 2 的 realId=1', panel.chaCaoAttrInfo.find((x) => x.buWeiAndIndex.strValue === '2').realId === '1');
ck('部位 mainType 1 的 realId=43', panel.chaCaoAttrInfo.find((x) => x.buWeiAndIndex.strValue === '1').realId === '43');
ck('event 不为 null（客户端 setEventInfo 裸读）', panel.chaCaoAttrInfo.every((x) => !!x.event && typeof x.event.strValue === 'string'));
ck('属性统计恒有 attrs 数组', Array.isArray(panel.baoShiAttrStatistics.attrs));
ck('顶层 chaCaoLvExp 是对象', typeof panel.chaCaoLvExp.it1 === 'number' && typeof panel.chaCaoLvExp.it2 === 'number');

// ---------- 3. 1961 激活插槽 ----------
const p1 = mkPlayer();
let r = B.bsActivate(p1, ['99']);
ck('1961 未知槽被拒', !r.ok && r.reason === 'unknown-slot');
r = B.bsActivate(p1, ['2']);
ck('1961 激活 slot2 免费（配置无成本）', r.ok && (r.costs ?? []).length === 0 && r.body.list[0].intValue === 1);
ck('1961 激活后 1966 显示 unLock=1', B.bsPanel(p1).baoShiChaCaoInfo[1].unLock === 1);
r = B.bsActivate(p1, ['2']);
ck('1961 重复激活不重复扣费', r.ok && (r.costs ?? []).length === 0);

// ---------- 4. 1962/1963/1964 镶嵌 / 升级 / 替换 ----------
const p2 = mkPlayer();
r = B.bsInlay(p2, '3', '2001', 'inlay');
ck('1962 未激活槽被拒', !r.ok && r.reason === 'locked');
B.bsActivate(p2, ['2']);
r = B.bsInlay(p2, '2', '1001', 'inlay');
ck('1962 槽色不符被拒（slotcor=2 / 1001 slotcolor=1）', !r.ok && r.reason === 'color');
r = B.bsInlay(p2, '2', '2001', 'inlay');
ck('1962 镶嵌成功（body.id=realId）', r.ok && r.body.id === '2001' && r.body.baoShiAttr.length === 1);
ck('1962 镶嵌成本 50001x10 + 10002x1000', costOf(r, '50001') === 10 && costOf(r, '10002') === 1000);
ck('1962 占用槽再镶嵌被拒', B.bsInlay(p2, '2', '2001', 'inlay').reason === 'occupied');
r = B.bsInlay(p2, '2', '2002', 'replace');
ck('1964 替换收累计差额 50001x20', r.ok && r.body.id === '2002' && costOf(r, '50001') === 20);
r = B.bsInlay(p2, '2', '2001', 'replace');
ck('1964 降级替换返还 50001x20', r.ok && refundOf(r, '50001') === 20 && costOf(r, '50001') === 0);
r = B.bsInlay(p2, '2', '2001', 'upgrade');
ck('1963 升级到同色下一级 2002', r.ok && r.body.id === '2002' && costOf(r, '50001') === 20);
ck('1963 只带宝石 id 也能定位槽', B.bsSlotOfGem(p2, '2002') === '2');
const p3 = mkPlayer();
B.bsActivate(p3, ['2']);
B.bsInlay(p3, '2', '2010', 'inlay');
ck('1963 满级被拒', B.bsInlay(p3, '2', '2010', 'upgrade').reason === 'max-level');
// Batch27E BG-011：1967 重置须带余额口径（cntOf）才清槽；2010 行 resetItem2=10004,300，
// mkPlayer gold=1000000 走绑钻通道足料。无 cntOf 的旧两参调用按「无料」拒绝（防绕过扣费）。
ck('1967 无余额口径被拒（不绕过重置扣费）', !B.bsRemove(p3, '2').ok && B.bsPanel(p3).baoShiChaCaoInfo[1].baoshi.id === '2010');
ck('1967 卸下清槽（足料）', B.bsRemove(p3, '2', (id) => (p3.items ?? []).filter((x) => String(x.tempId) === String(id)).reduce((n, x) => n + (Number(x.count) || 0), 0)).ok && B.bsPanel(p3).baoShiChaCaoInfo[1].baoshi.id === '');
ck('1967 卸下保留激活态 unLock=1', B.bsPanel(p3).baoShiChaCaoInfo[1].unLock === 1);
ck('1967 未知槽被拒', B.bsRemove(p3, '99', () => 0).reason === 'unknown-slot');

// ---------- 5. 1965/1968 宝石洗练 ----------
const p4 = mkPlayer();
B.bsActivate(p4, ['2']);
B.bsInlay(p4, '2', '2001', 'inlay');
r = B.bsGemRefine(p4, '2', false);
ck('1965 预览产出属性与成本 50001x3', r.ok && r.body.baoShiAttr.length === 1 && costOf(r, '50001') === 3);
ck('1968 无预览保存被拒', B.bsGemRefine(p4, '99', true).reason === 'no-gem');
r = B.bsGemRefine(p4, '2', true);
ck('1968 保存洗练', r.ok && r.body.id === '2001');
ck('1968 保存后 pending 清空', B.bsStateOf(p4).slots['2'].pending === undefined);

// ---------- 6. 1970/1971 部位洗练 ----------
const p5 = mkPlayer();
r = B.bsPartActivate(p5, 2);
ck('1972 激活部位 2 成本 I0030108x10 + 10002x200', r.ok && r.body.realId === '1' && costOf(r, 'I0030108') === 10 && costOf(r, '10002') === 200);
ck('1972 重复激活被拒', B.bsPartActivate(p5, 2).reason === 'already');
ck('1972 未知部位被拒', B.bsPartActivate(p5, 99).reason === 'unknown-part');
r = B.bsPartRoll(p5, 2);
ck('1970 洗练产出单条词条', r.ok && r.body.chaCaoAttr.length === 1 && r.body.realId === '1');
ck('1970 响应带 pending 预览词条（客户端右侧预览栏）', r.body.chaCaoAttr[0].strValue === B.bsStateOf(p5).parts['2'].pending[0].strValue && r.body.chaCaoAttr[0].strValue2 === B.bsStateOf(p5).parts['2'].pending[0].strValue2);
ck('1970 洗练加经验 refineExp=1', r.body.chaCaoLvExp.it2 === 1);
ck('1970 洗练成本 I0030108x10', costOf(r, 'I0030108') === 10);
ck('1970 事件对象字段合法（id/count/endAt）', typeof r.body.event.strValue === 'string' && typeof r.body.event.intValue === 'number' && Number(r.body.event.strValue2) > Date.now());
const st5 = B.bsStateOf(p5);
st5.parts['2'].event = { id: '1', count: 2, endAt: Date.now() + 60000 };
r = B.bsPartRoll(p5, 2);
ck('1970 事件 id=1 本次少收 1 个材料', costOf(r, 'I0030108') === 9);
ck('1970 生效中的事件不被重掷（count 2→1）', B.bsStateOf(p5).parts['2'].event.count === 1);
r = B.bsPartRoll(p5, 2);
ck('1970 事件剩余次数继续减费', costOf(r, 'I0030108') === 9);
ck('1970 事件用尽后清空', B.bsStateOf(p5).parts['2'].event === undefined || B.bsStateOf(p5).parts['2'].event.count > 0);
r = B.bsPartSave(p5, 2);
ck('1971 保存洗练', r.ok && r.body.chaCaoAttr.length === 1);
ck('1971 无预览保存被拒', B.bsPartSave(p5, 2).reason === 'no-preview');
st5.parts['2'].lv = 20;
ck('1970 满级被拒', B.bsPartRoll(p5, 2).reason === 'max-lv');
ck('1970 未激活部位被拒', B.bsPartRoll(p5, 7).reason === 'not-active');

// ---------- 7. 1973/1974/1975/1976 多彩 ----------
const p6 = mkPlayer({ lv: 50 });
ck('1973 等级不足被拒', B.bsDuoUnlock(p6, '3000').reason === 'lv');
const p7 = mkPlayer();
r = B.bsDuoUnlock(p7, '3000');
ck('1973 解锁 3000（配置无成本）', r.ok && r.body.unlock === 1 && (r.costs ?? []).length === 0);
ck('1973 重复解锁被拒', B.bsDuoUnlock(p7, '3000').reason === 'already');
ck('1973 未知多彩被拒', B.bsDuoUnlock(p7, '3999').reason === 'unknown-duo');
r = B.bsDuoUpgrade(p7, '3000', false);
ck('1974 升级到 +1（probability=1）', r.ok && r.body.lv === 1);
ck('1974 升级成本 I0000001x4 + 10002x1000', costOf(r, 'I0000001') === 4 && costOf(r, '10002') === 1000);
const st7 = B.bsStateOf(p7);
st7.duo['3000'].lv = 15;
ck('1974 满级被拒（maxLv=15）', B.bsDuoUpgrade(p7, '3000', false).reason === 'max-lv');
st7.duo['3000'].lv = 5;
r = B.bsDuoUpgrade(p7, '3000', true);
ck('1974 保留等级升级改用 retentionLevelItem', r.ok && costOf(r, 'I0000001') === 0 && (r.costs ?? []).some((c) => c.tempId !== '10002'));
ck('1974 未解锁被拒', B.bsDuoUpgrade(mkPlayer(), '3001', false).reason === 'locked');
const p8 = mkPlayer();
B.bsDuoUnlock(p8, '3000');
B.bsDuoUpgrade(p8, '3000', false);
const before = JSON.parse(JSON.stringify(B.bsStateOf(p8).duo['3000'].attrs));
r = B.bsDuoRemold(p8, '3000', 1);
ck('1975 改造产出 4 条 tempAttr', r.ok && r.body.tempAttr.length === 4);
ck('1975 锁定下标保留原词条', JSON.stringify(r.body.tempAttr[1]) === JSON.stringify(before[1]));
ck('1975 锁定后成本翻倍 I0000002x20 + 10002x2000', costOf(r, 'I0000002') === 20 && costOf(r, '10002') === 2000);
ck('1975 无锁定成本 I0000002x10', costOf(B.bsDuoRemold(p8, '3000', -1), 'I0000002') === 10);
const st8 = B.bsStateOf(p8);
st8.duo['3000'].remoldLucky = 30;
r = B.bsDuoRemold(p8, '3000', -1);
ck('1975 满 30 次保底强制最高品质档', r.ok && r.guaranteed === true && r.body.tempAttr.every((a) => a.it1 === 0));
ck('1975 保底后计数归零', B.bsStateOf(p8).duo['3000'].remoldLucky === 0);

r = B.bsDuoRemoldSave(p8, '3000');
ck('1976 保存改造写回 attr 并清 tempAttr', r.ok && r.body.tempAttr.length === 0 && r.body.attr.length === 4);
ck('1976 无预览保存被拒', B.bsDuoRemoldSave(p8, '3000').reason === 'no-preview');
ck('1975 未解锁被拒', B.bsDuoRemold(mkPlayer(), '3001', -1).reason === 'locked');

// ---------- 8. 面板统计与登录面板 ----------
const p9 = mkPlayer();
B.bsActivate(p9, ['2']);
B.bsInlay(p9, '2', '2001', 'inlay');
const stat = B.bsPanel(p9).baoShiAttrStatistics.attrs;
ck('1966 属性统计含镶嵌宝石词条', stat.length === 1 && Number(stat[0].attrNum) > 0);
ck('1977 多彩面板 4 行', B.bsDuoPanel(p9).duoCaiBaoShi.length === 4);
ck('1977 未解锁行 unlock=0', B.bsDuoPanel(p9).duoCaiBaoShi.filter((x) => x.unlock === 0).length === 4);
ck('bsReset 清空台账', (B.bsReset(p9), !p9.baoshi || Object.keys(p9.baoshi).length === 0));
const p10 = mkPlayer();
B.bsGrant(p10, '50001', 5);
B.bsGrant(p10, '50001', 7);
ck('bsGrant 累加同一 tempId', p10.items.length === 1 && p10.items[0].count === 12);

// ---------- 9. batch23i：镶嵌属性 = 客户端预览（BaoShiShouXingData 按职业），替换不丢 stage ----------
// 现场：术士「更换宝石」列表预览「法术强度+...」，实际镶上却是「无视护甲+10」。
// 口径：镶嵌/替换落 defaultGemAttrs（= 列表预览口径），洗练才是随机重掷。
const pWarlock = mkPlayer({ vocation: 9 });
B.bsActivate(pWarlock, 1);
r = B.bsInlay(pWarlock, 1, '1000', 'inlay');
ck('23i 术士镶嵌红色宝石=法术强度+40（预览一致）', r.ok && r.body.id === '1001' && r.body.baoShiAttr.length === 1 && r.body.baoShiAttr[0].strValue === 'magicStrenVal' && r.body.baoShiAttr[0].strValue2 === '40');
ck('23i 术士镶嵌不再出无视护甲', (B.bsPanel(pWarlock).baoShiAttrStatistics.attrs ?? []).every((a) => a.attrName !== 'wuShiDefenseVal'));
const pWarrior = mkPlayer({ vocation: 1 });
B.bsActivate(pWarrior, 1);
r = B.bsInlay(pWarrior, 1, '1000', 'inlay');
ck('23i 战士镶嵌红色宝石=物理强度+40（按职业分流）', r.ok && r.body.id === '1001' && r.body.baoShiAttr[0].strValue === 'attackStrenVal' && r.body.baoShiAttr[0].strValue2 === '40');
r = B.bsInlay(pWarlock, 1, '1000', 'upgrade');
ck('23i 升级保留属性名并更新数值到 2 级', r.ok && r.body.id === '1002' && r.body.baoShiAttr[0].strValue === 'magicStrenVal' && r.body.baoShiAttr[0].strValue2 === '60');
// 多彩 5000 系（place=2）默认两条：法术强度 + 生命
const pDual = mkPlayer({ vocation: 9 });
B.bsActivate(pDual, 1);
const dualSlot = B.bsSlotRows().find((s) => Number(s.slotcor) === 2);
if (dualSlot) {
  B.bsActivate(pDual, [dualSlot.slotId]);
  const rr = B.bsInlay(pDual, dualSlot.slotId, '5000', 'inlay');
  ck('23i 双属性宝石默认两条（法术强度+生命）', rr.ok && rr.body.baoShiAttr.length === 2 && rr.body.baoShiAttr[0].strValue === 'magicStrenVal' && rr.body.baoShiAttr[1].strValue === 'hpVal');
}
// 替换：客户端只列「同 stage 同槽色」，系 id 不带 stage ⇒ 必须按当前宝石 stage 解析（不能塌回 1 级）
const pRep = mkPlayer({ vocation: 9 });
B.bsActivate(pRep, 1);
B.bsInlay(pRep, 1, '1000', 'inlay');
B.bsInlay(pRep, 1, '1000', 'upgrade');
B.bsInlay(pRep, 1, '1000', 'upgrade');
ck('23i 前置：升到 3 级 1003', B.bsStateOf(pRep).slots['1'].gem === '1003');
r = B.bsInlay(pRep, 1, '1000', 'replace');
ck('23i 3 级槽替换系 id 仍解析为 3 级 1003（不塌回 1001）', r.ok && r.body.id === '1003' && B.bsStateOf(pRep).slots['1'].gem === '1003');
ck('23i 同级替换零差额、不扣宝石之尘', r.ok && costOf(r, '50001') === 0 && refundOf(r, '50001') === 0);
// 1963 槽标识两种口径：槽 id（客户端发）与宝石 realId（官方探针发）都能定位
ck('23i 1963 传槽 id 能定位', B.bsResolveSlot(pRep, '1') === '1');
ck('23i 1963 传宝石 realId 也能定位', B.bsResolveSlot(pRep, '1003') === '1');
ck('23i 1963 未知值返回空', B.bsResolveSlot(pRep, '9999') === '');
// 洗练仍是随机重掷（官方 2026-11-19 实抓 1965/1968 口径）
const pRef = mkPlayer({ vocation: 9 });
B.bsActivate(pRef, 1);
B.bsInlay(pRef, 1, '1000', 'inlay');
const prev = B.bsGemRefine(pRef, 1, false);
ck('23i 洗练预览仍在 BaoShiXiLianData 池内重掷', prev.ok && prev.body.baoShiAttr.length === 1 && ['attackStrenVal', 'magicStrenVal', 'liLiangVal', 'zhiLiVal', 'minJieVal', 'wuShiDefenseVal'].includes(prev.body.baoShiAttr[0].strValue));

console.log('BAOSHI_UNIT ' + (fail === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
