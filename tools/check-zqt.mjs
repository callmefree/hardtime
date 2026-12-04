#!/usr/bin/env node
/**
 * 第 201 轮：团本战备 2143–2146 单元探针（纯逻辑，不起服）
 *
 * 覆盖：ZhanQianTaskData 13 条 / Gift2 5 条 / Gift1 7 条真表解析；
 * zqtPanel 全量 13 行与 status 语义（1 进行中 / 2 可领 / 3 已领）；
 * 四族有台账的条件进度（F_HdSign / F_KillMonsterByTid / F_KillMonsterMType / F_Hyd）；
 * 五族无模型条件恒 0（不编造可领）；zqtClaim 的 type 校验与 already/not-ready；
 * 礼包 tab0 货币购买（扣款 / 售罄 / 没钱）与 tab1 免费档 / 付费档拒绝（paid）；
 * 日切（UTC+8）重置当日台账但保留本轮累计。
 */
import * as Z from '../server/src/modules/shared/activity/zhanqian.ts';
import { hyAddTask } from '../server/src/modules/shared/activity/springdaily.ts';

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);
const DAY = 86400e3;
let pass = 0;
let fail = 0;
const ck = (name, ok) => { if (ok) { pass++; } else { fail++; console.log('FAIL ' + name); } };

function mkPlayer(extra = {}) {
  return { id: 'zqt1', name: 't', lv: 60, wallets: {}, ...extra };
}

// ---------- 1. 配置 ----------
const tasks = Z.zqtTasks();
ck('任务表 13 条', tasks.length === 13);
ck('任务 id 1..13', tasks.map((t) => t.id).join(',') === Array.from({ length: 13 }, (_, i) => String(i + 1)).join(','));
ck('每日任务 type=1', tasks.filter((t) => t.type === 1).length === 8);
ck('战备任务 type=2', tasks.filter((t) => t.type === 2).length === 5);
ck('条件族齐全', ['F_HdSign', 'F_ArtifactCore', 'F_BaoShiRefine', 'F_KillMonsterMType', 'F_KillMonsterByTid', 'F_Hyd', 'F_ArtifactLv', 'F_EquipYsPut', 'F_EquipOneOf'].every((c) => tasks.some((t) => t.cond === c)));
ck('任务 1 奖励 10202,100', JSON.stringify(tasks[0].awards) === JSON.stringify([['10202', 100]]));
ck('任务 4 pars 10004,10', tasks[3].cond === 'F_KillMonsterMType' && tasks[3].pars === '10004,10');
ck('任务 7 多 tid', tasks[6].pars.includes('#'));
ck('zqtTaskOf 未知 null', Z.zqtTaskOf('999') === null);
ck('Gift2 5 行', Z.zqtGiftRows(0).length === 5);
ck('Gift1 7 行', Z.zqtGiftRows(1).length === 7);
ck('Gift2 首档免费', Z.zqtGiftOf(0, '1')?.currPrice === 0 && Z.zqtGiftOf(0, '1')?.buyNum === 1);
ck('Gift2 次档 100 币 buyNum=1', Z.zqtGiftOf(0, '2')?.currPrice === 100 && Z.zqtGiftOf(0, '2')?.moneyType === '10202' && Z.zqtGiftOf(0, '2')?.buyNum === 1);
ck('Gift1 付费档', Z.zqtGiftOf(1, '2')?.giftId === '11901' && Z.zqtGiftOf(1, '2')?.currPrice === 6);
ck('未知 tab 空列表', Z.zqtGiftRows(9).length === 0 && Z.zqtGiftList(mkPlayer(), 9).list.length === 0);
ck('日切键 UTC+8', Z.zqtDayKey(NOW) === '2026-11-19' && Z.zqtDayKey(Date.UTC(2026, 10, 19, 17, 0, 0)) === '2026-11-20');

// ---------- 2. 面板 ----------
const p = mkPlayer();
const panel0 = Z.zqtPanel(p, NOW);
ck('面板 13 行', panel0.robotTask.length === 13);
ck('面板行有 id/status/list', panel0.robotTask.every((r) => r.id && [1, 2, 3].includes(r.status) && r.list.length === 1 && r.list[0].it1 >= 1 && r.list[0].it2 >= 0));
ck('面板 id 与配置同序', panel0.robotTask.map((r) => r.id).join(',') === tasks.map((t) => t.id).join(','));
const rowOf = (id) => panel0.robotTask.find((r) => r.id === id);
ck('初始任务 5 进行中', rowOf('5').status === 1 && rowOf('5').list[0].it2 === 0);
ck('初始任务 4 目标 10', rowOf('4').list[0].it1 === 10);
ck('初始任务 8 目标 100', rowOf('8').list[0].it1 === 100);
const noModel = ['2', '3', '11', '12', '13'];
ck('五族无模型恒 0', noModel.every((id) => rowOf(id).list[0].it2 === 0 && rowOf(id).status === 1));

// ---------- 3. 击杀族 ----------
ck('zqtOnKill 返回当日次数', Z.zqtOnKill(p, 'T_Bs5028010', '10004', NOW) === 1);
let panel = Z.zqtPanel(p, NOW);
ck('任务 5 可领', panel.robotTask.find((r) => r.id === '5').status === 2);
const c5 = Z.zqtClaim(p, '5', 1, NOW);
ck('领任务 5 成功', c5.ok && c5.awards.length > 0 && c5.panel && c5.panel.robotTask.length === 13);
ck('任务 5 变已领', Z.zqtPanel(p, NOW).robotTask.find((r) => r.id === '5').status === 3);
ck('重复领 already', Z.zqtClaim(p, '5', 1, NOW).reason === 'already');
ck('type 不符 bad-type', Z.zqtClaim(p, '4', 2, NOW).reason === 'bad-type');
ck('未知任务 unknown-id', Z.zqtClaim(p, '999', 1, NOW).reason === 'unknown-id');
ck('空玩家 no-player', Z.zqtClaim(null, '1', 1, NOW).reason === 'no-player');

for (let i = 0; i < 10; i++) Z.zqtOnKill(p, 'Xy1003101', '10004', NOW);
panel = Z.zqtPanel(p, NOW);
ck('F_KillMonsterMType 10/10 可领', panel.robotTask.find((r) => r.id === '4').list[0].it2 >= 10 && panel.robotTask.find((r) => r.id === '4').status === 2);
ck('领任务 4 成功', Z.zqtClaim(p, '4', 1, NOW).ok);
for (let i = 0; i < 20; i++) Z.zqtOnKill(p, 'T_Bs5029004', '', NOW);
panel = Z.zqtPanel(p, NOW);
ck('每日任务 6 击杀 1 次可领', panel.robotTask.find((r) => r.id === '6').status === 2);
ck('战备任务 10 累计 20 次可领', panel.robotTask.find((r) => r.id === '10').list[0].it2 >= 20 && panel.robotTask.find((r) => r.id === '10').status === 2);
ck('领战备任务 10（type2）成功', Z.zqtClaim(p, '10', 2, NOW).ok);
ck('战备任务 10 已领', Z.zqtPanel(p, NOW).robotTask.find((r) => r.id === '10').status === 3);
ck('空 tid 不记账', Z.zqtOnKill(p, '', '10004', NOW) === 0);

// ---------- 4. 签到族与活跃度族 ----------
const win = Z.zqWindow(NOW);
const todayRow = Z.zqRows().find((r) => Number(r.day) === win.day);
ck('今日签到行存在', !!todayRow);
const signed = Z.zqClaim(p, todayRow.id, NOW);
ck('签到成功', signed.ok);
ck('任务 1 F_HdSign 可领', Z.zqtPanel(p, NOW).robotTask.find((r) => r.id === '1').status === 2);
ck('未领奖励前 status 不跳', Z.zqtPanel(p, NOW).robotTask.find((r) => r.id === '1').status === 2);

// 日活跃度上限 HY_DAY_MAX=100（springdaily.ts），累计 1000 只能跨天累加。
hyAddTask(p, NOW, 100);
panel = Z.zqtPanel(p, NOW);
ck('F_Hyd 日活跃度 100 可领', panel.robotTask.find((r) => r.id === '8').list[0].it2 >= 100 && panel.robotTask.find((r) => r.id === '8').status === 2);
ck('F_Hyd 累计 1000 仍进行中', panel.robotTask.find((r) => r.id === '9').status === 1);
ck('hydSum 首日 100', Z.zqtHydTick(p, NOW) === 100);
for (let d = 1; d <= 9; d++) {
  const t = NOW + d * DAY;
  hyAddTask(p, t, 100);
  Z.zqtHydTick(p, t);
}
panel = Z.zqtPanel(p, NOW + 9 * DAY);
ck('F_Hyd 跨 10 天累计 1000 可领', panel.robotTask.find((r) => r.id === '9').status === 2);
ck('hydSum 累加到 1000', Z.zqtHydTick(p, NOW + 9 * DAY) === 1000);

// ---------- 5. 礼包 ----------
const g = mkPlayer({ wallets: {} });
const l0 = Z.zqtGiftList(g, 0);
ck('礼包列表 tab0 5 行', l0.list.length === 5 && l0.list.every((r) => r.intValue === 0));
const buy1 = Z.zqtGiftBuy(g, 0, '1', NOW);
ck('免费档购买成功', buy1.ok && buy1.cost === 0 && buy1.count === 1 && buy1.awards.length > 0);
ck('免费档售罄', Z.zqtGiftBuy(g, 0, '1', NOW).reason === 'sold-out');
ck('已购次数入列表', Z.zqtGiftList(g, 0).list.find((r) => r.strValue === '1').intValue === 1);
ck('无钱拒绝', Z.zqtGiftBuy(g, 0, '2', NOW).reason === 'no-money');
g.wallets = { 10202: 1000 };
const buy2 = Z.zqtGiftBuy(g, 0, '2', NOW);
ck('扣款成功 100', buy2.ok && buy2.cost === 100 && buy2.costCur === '10202' && buy2.count === 1);
ck('钱包已扣 900', Number(g.wallets['10202']) === 900);
ck('同一档售罄', Z.zqtGiftBuy(g, 0, '2', NOW).reason === 'sold-out');
ck('tab1 免费档可领', Z.zqtGiftBuy(g, 1, '1', NOW).ok);
ck('tab1 付费档拒绝 paid', Z.zqtGiftBuy(g, 1, '2', NOW).reason === 'paid');
ck('未知礼包 unknown-id', Z.zqtGiftBuy(g, 0, '99', NOW).reason === 'unknown-id');
ck('空玩家礼包 no-player', Z.zqtGiftBuy(null, 0, '1', NOW).reason === 'no-player');
ck('zqtGiftBought 空玩家 0', Z.zqtGiftBought(null, 0, '1') === 0);

// ---------- 6. GM 重置与日切 ----------
// 用干净玩家测重置：p 的当日台账已被上面跨天面板清过，不能拿来数清理条数。
const p3 = mkPlayer();
Z.zqtOnKill(p3, 'T_Bs5028010', '10004', NOW);
ck('重置前先签到', Z.zqClaim(p3, todayRow.id, NOW).ok);
ck('重置前领任务 5', Z.zqtClaim(p3, '5', 1, NOW).ok);
ck('重置前领任务 1', Z.zqtClaim(p3, '1', 1, NOW).ok);
ck('重置前买免费礼包', Z.zqtGiftBuy(p3, 0, '1', NOW).ok);
// zqtReset 的返回值口径 = 每日任务数 + 战备任务数 + 礼包 tab 数（2 + 0 + 1）
// r318 Stage 2b：zqtReset 显式传 NOW —— 不传会按真实时钟取 14 天窗口，窗口边界一过就假红
ck('zqtReset 清理每日任务 + 礼包', Z.zqtReset(p3, NOW) === 3);
ck('zqtReset 后任务 5 进行中', Z.zqtPanel(p3, NOW).robotTask.find((r) => r.id === '5').status === 1);
ck('zqtReset 后礼包可再买', Z.zqtPanel(p3, NOW).robotTask.find((r) => r.id === '5').status === 1 && Z.zqtGiftList(p3, 0).list.every((r) => r.intValue === 0));
ck('zqtReset 保留签到记录', (p3.zhanQian?.sign ?? []).length === 1);

const p2 = mkPlayer();
Z.zqtOnKill(p2, 'T_Bs5029004', '10004', NOW);
ck('当日击杀已记', Z.zqtPanel(p2, NOW).robotTask.find((r) => r.id === '6').status === 2);
const tomorrow = NOW + DAY;
ck('跨日后每日任务归零', Z.zqtPanel(p2, tomorrow).robotTask.find((r) => r.id === '6').list[0].it2 === 0);
ck('跨日后累计保留', Z.zqtPanel(p2, tomorrow).robotTask.find((r) => r.id === '10').list[0].it2 >= 1);
ck('跨日 day 键更新', p2.zhanQian.day === Z.zqtDayKey(tomorrow));
ck('空玩家面板空行', Z.zqtPanel(null, NOW).robotTask.length === 0);
ck('空玩家 hydTick 0', Z.zqtHydTick(null, NOW) === 0);
ck('空玩家 reset 0', Z.zqtReset(null) === 0);

console.log((fail === 0 ? 'PASS ' : 'FAIL ') + pass + '/' + (pass + fail) + ' zqt-unit');
process.exit(fail === 0 ? 0 : 1);
