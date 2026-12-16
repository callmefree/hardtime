// tools/check-adlw.mjs — 广告福利白送（server/src/modules/shared/activity/adlw.ts）的纯逻辑单测。
// 用法：node --experimental-strip-types tools/check-adlw.mjs --unit
// 口径：只测台账/上限/等级门禁/奖励解析，不连服务、不碰 store 运行态。
import { adClaim, adParseItems, adRemaining, adRowOf, adRows, adRowsForLevel, adSnapshot } from '../server/src/modules/shared/activity/adlw.ts';

let pass = 0, fail = 0;
const t = (name, cond) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name); } };
const eq = (name, a, b) => t(name + ' (' + JSON.stringify(a) + '==' + JSON.stringify(b) + ')', JSON.stringify(a) === JSON.stringify(b));

const rows = adRows();
t('rows>0', rows.length > 0);
t('rows 全部 GGFL 前缀', rows.every((r) => /^GGFL\d+$/.test(r.id)));
t('rows id 唯一', new Set(rows.map((r) => r.id)).size === rows.length);
const itemRows = rows.filter((r) => r.award === 'addItem');
const otherRows = rows.filter((r) => r.award !== 'addItem');
t('存在 addItem 广告位', itemRows.length >= 6);
t('addItem 位次数上限 >0', itemRows.every((r) => r.times >= 1));
t('addItem 位奖励明细非空', itemRows.every((r) => r.items.length >= 1));
t('addItem 位奖励数量 >0', itemRows.every((r) => r.items.every(([, c]) => c > 0)));
t('非 addItem 位（点金/货栈/签到）存在且不发物品', otherRows.every((r) => r.items.length === 0));
const otherP = { id: 'unit-other', lv: 100, adWelfare: undefined };
const otherClaim = adClaim(otherP, otherRows[0].id);
// 第 20Q 轮：dianJin/refHuoZhan/qianDao 位由各自系统发奖（472/502/452），497 只做放行闸门、
// 必须回 code 0 —— 旧实现在这里回 no-reward，导致客户端 showAdCb 不执行、后续业务帧一帧不发。
t('非 addItem 位放行（ok 且不发物品）', otherClaim.ok === true && otherClaim.items.length === 0);
t('非 addItem 位不记账', !otherP.adWelfare || Object.keys(otherP.adWelfare.used).length === 0);

// times<0 = 不限次（advertData GGFL10017 签到补签）；旧实现 Math.max(0,-1)=0 ⇒ 第一次就 exhausted。
const unlimitedRow = rows.find((r) => r.times < 0);
t('存在 times<0 的不限次广告位', !!unlimitedRow);
if (unlimitedRow) {
  const u1 = adClaim({ id: 'unit-u1', lv: 100 }, unlimitedRow.id);
  const u2 = adClaim({ id: 'unit-u1', lv: 100 }, unlimitedRow.id);
  t('times<0 两次都放行', u1.ok === true && u2.ok === true);
  eq('times<0 不下发剩余次数（0=不限）', adRemaining({ id: 'unit-u1', lv: 100 }, unlimitedRow.id), 0);
}

eq('解析单条奖励', adParseItems('10004,20'), [['10004', 20]]);
eq('解析多条奖励', adParseItems('10004,20;I0020001,5').length, 2);
eq('解析非法串', adParseItems('abc'), []);
eq('未知广告位', adRowOf('NOPE'), null);

const first = rows[0];
eq('首行 id', first.id, 'GGFL10001');

// 白送：同一个广告位一辈子只能领 times 次
const p = { id: 'unit-ad', lv: 100, adWelfare: undefined };
let c = adClaim(p, first.id);
t('首次可领', c.ok === true);
eq('首次奖励条数', c.items.length, first.items.length);
eq('首次剩余', c.remaining, Math.max(0, first.times - 1));
eq('台账已用', p.adWelfare.used[first.id], 1);
eq('累计次数', p.adWelfare.total, 1);
for (let i = 1; i < first.times; i++) adClaim(p, first.id);
c = adClaim(p, first.id);
eq('超上限失败', c.ok, false);
eq('超上限原因', c.reason, 'exhausted');
eq('超上限剩余', c.remaining, 0);

eq('无玩家', adClaim(null, first.id).reason, 'no-player');
eq('未登记广告位', adClaim(p, 'GGFL99999').reason, 'unknown-id');

// 等级门禁：roleLv 是「下限,上限」，上限 -1 表示不限
const high = rows.filter((r) => r.lvMax >= 0).sort((a, b) => b.lvMin - a.lvMin)[0];
if (high) {
  const lowP = { id: 'unit-low', lv: Math.max(1, high.lvMin - 1), adWelfare: undefined };
  eq('等级不足', adClaim(lowP, high.id).reason, 'level');
  t('等级过滤不含高门槛位', !adRowsForLevel(Math.max(1, high.lvMin - 1)).some((r) => r.id === high.id));
}
t('等级过滤含首行', adRowsForLevel(100).some((r) => r.id === first.id));

// batch57：一键广告一次 497 结算全部 isWatchAll=1 的 addItem 广告位；
// 广告位带 roleLv 上限（副本券/材料档 1..60），所以这里用 lv 30 的玩家测批量结算。
const q = { id: 'unit-multi', lv: 30, adWelfare: undefined };
const qEligible = adRowsForLevel(30).filter((r) => r.award === 'addItem' && r.isWatchAll);
const a1 = adClaim(q, itemRows[0].id), a2 = adClaim(q, itemRows[1].id), a3 = adClaim(q, itemRows[2].id);
t('三个广告位都成功', a1.ok && a2.ok && a3.ok);
eq('首次一键结算全部可领广告位', a1.claims.length, qEligible.length);
t('首次奖励 = 全部可领位奖励之和', a1.items.length === qEligible.reduce((n, r) => n + r.items.length, 0));
eq('台账覆盖全部可领位', Object.keys(q.adWelfare.used).length, qEligible.length);
eq('累计三次', q.adWelfare.total, 3);

// 快照与剩余
const snap = adSnapshot(q);
eq('快照行数', snap.length, rows.length);
t('快照首行已用 1', snap.find((s) => s.id === rows[0].id).used === 1);
eq('未用满时剩余递减', adRemaining(q, rows[0].id), Math.max(0, rows[0].times - 1));
eq('未知位剩余', adRemaining(q, 'NOPE'), 0);

console.log((fail === 0 ? 'PASS' : 'FAIL') + ' unit ' + pass + '/' + (pass + fail) + ' ' + (fail === 0 ? 'adlw-unit' : 'adlw-unit FAILED'));
process.exit(fail === 0 ? 0 : 1);
