#!/usr/bin/env node
/**
 * 第 216 轮：1054 装备合成探针（纯逻辑，不起服）。
 * 覆盖 HechengData 解析、次数上限口径（min(拥有/需求) + synthesisCeiling）、原子扣费、货币映射。
 */
import * as H from '../server/src/modules/shop/hecheng.ts';

let pass = 0; let fail = 0;
const ck = (name, ok) => { if (ok) pass++; else { fail++; console.log('FAIL ' + name); } };

// ---------- 1. 配置解析 ----------
const rows = H.hcRows();
ck('表非空（>=55 行）', rows.length >= 55);
ck('产物全是 I 前缀', rows.every((r) => r.tempId.startsWith('I')));
ck('每行都有成本', rows.every((r) => r.cost.length >= 1));
ck('成本数量都 > 0', rows.every((r) => r.cost.every((c) => c.count > 0)));
ck('ceiling 都 >= 1', rows.every((r) => r.ceiling >= 1));
const r5 = H.hcRowOf('I0090005');
ck('I0090005 有配置', !!r5);
ck('I0090005 成本 = I0030035x50 + 10002x200',
  !!r5 && r5.cost.map((c) => c.tempId + 'x' + c.count).join(',') === 'I0030035x50,10002x200');
ck('I0090005 ceiling=99', !!r5 && r5.ceiling === 99);
ck('I0090005 亚类名 初级藏品自选宝箱', !!r5 && r5.subTypeName === '初级藏品自选宝箱');
const r137 = H.hcRowOf('I0090137');
ck('I0090137 needLv=1000', !!r137 && r137.needLv === 1000);
ck('I0080089 ceiling=1', (H.hcRowOf('I0080089') || {}).ceiling === 1);
ck('未知 tempId 返回 null', H.hcRowOf('NOPE0001') === null);
ck('hcParseCost 丢坏段', H.hcParseCost('I1,5;bad;I2,0;I3,7').map((c) => c.tempId).join(',') === 'I1,I3');

// ---------- 2. 货币映射 ----------
ck('10002 -> money', H.hcCurrencyField('10002') === 'money');
ck('10001 -> money', H.hcCurrencyField('10001') === 'money');
ck('10004 -> gold', H.hcCurrencyField('10004') === 'gold');
ck('道具 id 不算货币', H.hcCurrencyField('I0030035') === '');

// ---------- 3. 次数上限 ----------
const mk = (money, gold, bag) => ({ money, gold, items: bag.map((b, i) => ({ uuid: 'u' + i, tempId: b[0], count: b[1], bag: 0, slot: i })) });
const p1 = mk(1000, 0, [['I0030035', 100]]);
ck('上限 = min(floor(1000/200)=5, floor(100/50)=2, 99) = 2', H.hcMaxCount(p1, r5) === 2);
const p2 = mk(100000000, 0, [['I0030035', 100000]]);
ck('ceiling 夹住（99）', H.hcMaxCount(p2, r5) === 99);
ck('缺材料时上限 0', H.hcMaxCount(mk(0, 0, []), r5) === 0);

// ---------- 4. 校验 ----------
ck('次数 0 拒绝', H.hcCheck(p1, 'I0090005', 0).ok === false);
ck('负数次数拒绝', H.hcCheck(p1, 'I0090005', -3).ok === false);
ck('超上限拒绝', (() => { const r = H.hcCheck(p1, 'I0090005', 3); return r.ok === false && r.reason.startsWith('not-enough'); })());
ck('未知配置拒绝', (() => { const r = H.hcCheck(p1, 'NOPE0001', 1); return r.ok === false && r.reason === 'no-config'; })());
ck('合法次数通过', (() => { const r = H.hcCheck(p1, 'I0090005', 2); return r.ok === true && r.count === 2; })());
ck('小数次数向下取整', (() => { const r = H.hcCheck(p1, 'I0090005', 1.9); return r.ok === true && r.count === 1; })());

// ---------- 5. 原子扣费 ----------
const poor = mk(100, 0, [['I0030035', 100]]);
const poorBefore = JSON.stringify(poor);
ck('余额不足返回 false', H.hcSpend(poor, r5, 1) === false);
ck('失败不改存档', JSON.stringify(poor) === poorBefore);
const ok1 = mk(1000, 0, [['I0030035', 100]]);
ck('扣费成功', H.hcSpend(ok1, r5, 2) === true);
ck('货币扣对（1000-400=600）', ok1.money === 600);
ck('道具扣对（100-100=0，空摞清掉）', ok1.items.length === 0);
const multi = mk(200, 500, [['I0030035', 30], ['I0030035', 70]]);
H.hcSpend(multi, r5, 1);
ck('多摞顺序扣（30 清空、70 剩 50）', multi.items.length === 1 && multi.items[0].count === 50);
const itemRow = H.hcRowOf('I0010007') || null;
const gp = mk(0, 0, [[itemRow.cost[0].tempId, itemRow.cost[0].count * 2]]);
ck('纯道具成本（I0010007 只吃道具）', !!itemRow && itemRow.cost.length === 1 && H.hcCurrencyField(itemRow.cost[0].tempId) === '');
ck('纯道具可合成', H.hcCheck(gp, 'I0010007', 2).ok === true);
ck('纯道具扣费', H.hcSpend(gp, itemRow, 2) === true && gp.items.length === 0);
ck('没有自吃自己的行', H.hcRows().every((r) => !r.cost.some((c) => c.tempId === r.tempId)));
const dr = H.hcRows().find((r) => r.cost.some((c) => H.hcCurrencyField(c.tempId) === 'gold')) || null;
if (dr) {
  const dp = mk(0, 100, []);
  const cur = dr.cost.find((c) => H.hcCurrencyField(c.tempId) === 'gold');
  ck('gold 货币行可用', H.hcHave(dp, cur.tempId) === 100);
} else {
  ck('存在 gold 货币行', false);
}

// ---------- 6. 成本 id 清单 ----------
ck('hcCostIds 覆盖全部成本', !!r5 && H.hcCostIds(r5).join(',') === 'I0030035,10002');

console.log('HECHENG_PROBE ' + (fail === 0 ? 'OK' : 'FAILED') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
