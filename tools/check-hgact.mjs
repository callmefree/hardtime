#!/usr/bin/env node
/**
 * 第 209 轮：回归活动 HuiGui 任务/签到单元探针（纯逻辑，不起服）。
 *
 * 覆盖：HuiGuiActRWData 162 行（6 阶段 × 37）/ 条件族 4 种；1351 面板 it1=目标、it2=进度；
 * 1332 七天签到状态机（2 可领 / 6 可翻倍 / 3 已领完）与自然日解锁；1333 普通/广告双倍；
 * 1335 领取的 unknown/stage/not-ready/claimed；F_CopyMapSuccType(mainType 2/4)、
 * F_CopyMapSucc、F_HydCount 的真实台账；hgAdd 测试钩子。
 */
import * as H from '../server/src/modules/shared/activity/hgact.ts';

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);
const DAY = 86400e3;
let pass = 0;
let fail = 0;
const ck = (name, ok) => { if (ok) pass++; else { fail++; console.log('FAIL ' + name); } };

function mkPlayer(extra = {}) {
  return { id: 'hg1', name: 't', lv: 60, wallets: {}, items: [], ...extra };
}
const bodyOf = (panel, id) => panel.taskData.find((r) => r.id === id);

// ---------- 1. 配置 ----------
const rows = H.hgRows();
ck('配置 162 行', rows.length === 162);
ck('阶段 1..6 各 27 条', [1, 2, 3, 4, 5, 6].every((s) => rows.filter((r) => r.stage === s).length === 27));
ck('每阶段 type1=7 / type2=10 / type3=10', [1, 2, 3, 4, 5, 6].every((s) => {
  const rs = rows.filter((r) => r.stage === s);
  return rs.filter((r) => r.type === 1).length === 7 && rs.filter((r) => r.type === 2).length === 10 && rs.filter((r) => r.type === 3).length === 10;
}));
const fam = (c) => rows.filter((r) => r.condition === c).length;
ck('条件族 F_HgSign=42', fam('F_HgSign') === 42);
ck('条件族 F_CopyMapSuccType=60', fam('F_CopyMapSuccType') === 60);
ck('条件族 F_CopyMapSucc=50', fam('F_CopyMapSucc') === 50);
ck('条件族 F_HydCount=10', fam('F_HydCount') === 10);
ck('task 1 目标 1', H.hgTarget(H.hgRowOf('1')) === 1);
ck('task 30 目标 50（英雄副本）', H.hgRowOf('30').condition === 'F_CopyMapSuccType' && H.hgTarget(H.hgRowOf('30')) === 50);
ck('task 41 目标 50（活跃度）', H.hgRowOf('41').condition === 'F_HydCount' && H.hgTarget(H.hgRowOf('41')) === 50);
ck('未知任务返回 null', H.hgRowOf('9999') === null);
ck('日键 UTC+8', H.hgDayKey(NOW) === '2026-11-19' && H.hgDayKey(Date.UTC(2026, 10, 19, 17, 0, 0)) === '2026-11-20');

// ---------- 2. 1351 面板 ----------
const p = mkPlayer();
let panel = H.hgPanel(p, NOW);
ck('面板 162 行、阶段 1', panel.taskData.length === 162 && panel.serProgress === 1);
ck('初始全部进行中', panel.taskData.every((r) => r.status === 1));
ck('it1=目标 / it2=进度', bodyOf(panel, '30').list[0].it1 === 50 && bodyOf(panel, '30').list[0].it2 === 0);
ck('首次访问写入 startAt', typeof p.hgAct.startAt === 'number' && p.hgAct.startAt === NOW);

// ---------- 3. 1332 签到状态 ----------
let qd = H.hgSignPanel(p, NOW);
ck('签到 7 档', qd.awards.length === 7 && qd.awards.map((a) => a.qdIndex).join(',') === '1,2,3,4,5,6,7');
ck('首日可领、次日未解锁', qd.awards[0].state === 2 && qd.awards[1].state === 0);
ck('loginDays=1', qd.loginDays === 1);
let s = H.hgSign(p, '1', 0, NOW);
ck('签到 1 普通领取成功', s.ok && s.state === 6 && s.item === 'I0080064,1');
ck('重复普通领取被拒', H.hgSign(p, '1', 0, NOW).reason === 'signed');
ck('未解锁档被拒', H.hgSign(p, '2', 0, NOW).reason === 'locked');
ck('未知签到档被拒', H.hgSign(p, '99', 0, NOW).reason === 'unknown-id');
s = H.hgSign(p, '1', 1, NOW);
ck('广告翻倍成功', s.ok && s.state === 3);
ck('翻倍后不能再翻', H.hgSign(p, '1', 1, NOW).reason === 'not-ad-ready');
ck('已领完状态 3', H.hgSignState(p, '1', NOW) === 3);

// ---------- 4. F_HgSign 任务 ----------
panel = H.hgPanel(p, NOW);
ck('签到 1 次 -> task1 可领', bodyOf(panel, '1').status === 2 && bodyOf(panel, '1').list[0].it2 === 1);
ck('task7 仍需 7 次', bodyOf(panel, '7').status === 1 && bodyOf(panel, '7').list[0].it2 === 1);
let c = H.hgClaim(p, '1', NOW);
ck('领取 task1 成功', c.ok && c.awards.length === 1 && c.awards[0].tempId === 'I0120020' && c.awards[0].count === 10);
ck('重复领取被拒', H.hgClaim(p, '1', NOW).reason === 'claimed');
ck('领取后 status=3', H.hgRowBody(p, H.hgRowOf('1'), NOW).status === 3);
ck('未知任务领取被拒', H.hgClaim(p, '9999', NOW).reason === 'unknown-id');
ck('进度不足被拒', H.hgClaim(p, '2', NOW).reason === 'not-ready');
ck('非当前阶段被拒', H.hgClaim(p, '101', NOW).reason === 'stage');

// ---------- 5. 阶段推进 / 签到解锁 ----------
const p2 = mkPlayer();
H.hgEnsure(p2, NOW);
const tomorrow = NOW + DAY;
ck('次日阶段 2', H.hgStage(p2, tomorrow) === 2);
const lateNight = Date.UTC(2026, 10, 19, 15, 30, 0); // UTC+8 23:30
const nextMidnight = Date.UTC(2026, 10, 19, 16, 30, 0); // UTC+8 次日 00:30
const pMid = mkPlayer();
H.hgEnsure(pMid, lateNight);
ck('跨 UTC+8 零点即进第 2 天（不按 24h 滚动）', H.hgStage(pMid, nextMidnight) === 2 && H.hgLoginDay(pMid, nextMidnight) === 2);
ck('次日签到第 2 档解锁', H.hgSignState(p2, '2', tomorrow) === 2 && H.hgSignState(p2, '3', tomorrow) === 0);
H.hgSign(p2, '1', 0, tomorrow);
H.hgSign(p2, '2', 0, tomorrow);
ck('两次签到 -> task 101 可领（阶段 2）', H.hgRowBody(p2, H.hgRowOf('101'), tomorrow).status === 2);
ck('阶段 2 可领 task101', H.hgClaim(p2, '101', tomorrow).ok);
ck('阶段 1 旧任务不可补领', H.hgClaim(p2, '1', tomorrow).reason === 'stage');

// ---------- 6. 副本台账 ----------
const p3 = mkPlayer();
H.hgEnsure(p3, NOW);
let ready = H.hgOnCopy(p3, 'T_f1001', 2, NOW);
ck('英雄副本 1 次点亮 task21', ready.includes('21') && H.hgRowBody(p3, H.hgRowOf('21'), NOW).status === 2);
ck('task22 仍需 3 次', H.hgRowBody(p3, H.hgRowOf('22'), NOW).status === 1 && H.hgRowBody(p3, H.hgRowOf('22'), NOW).list[0].it2 === 1);
H.hgOnCopy(p3, 'T_f1002', 2, NOW);
H.hgOnCopy(p3, 'T_f1003', 2, NOW);
ck('英雄副本 3 次 -> task22 可领', H.hgRowBody(p3, H.hgRowOf('22'), NOW).status === 2);
ck('mainType 4 不串到 mainType 2', H.hgRowBody(p3, H.hgRowOf('121'), NOW).list[0].it2 === 0);
H.hgOnCopy(p3, 'T_f1009', 4, NOW);
ck('大秘境 1 次只进 mtype4', p3.hgAct.mtype['4'] === 1 && p3.hgAct.mtype['2'] === 3);
ck('指定地图台账', p3.hgAct.maps['T_f1001'] === 1);

// 阶段 6 的指定图任务：T_f1004 / 1 次（id 541 附近）
const mapRow = rows.find((r) => r.stage === 6 && r.condition === 'F_CopyMapSucc' && r.pars.startsWith('T_f1004,'));
ck('阶段 6 存在 T_f1004 任务', !!mapRow);
const p4 = mkPlayer();
H.hgEnsure(p4, NOW - 5 * DAY);
H.hgOnCopy(p4, 'T_f1004', 0, NOW);
ck('阶段 6 指定图 1 次可领', mapRow && H.hgRowBody(p4, mapRow, NOW).status === 2);

// ---------- 7. 活跃度高水位 ----------
const p5 = mkPlayer({ huoYue: { dayKey: '2026-11-19', weekKey: '2026-W47', day: 100, week: 100 } });
H.hgEnsure(p5, NOW);
ready = H.hgHydTick(p5, NOW);
ck('活跃度 100 -> hyd=100', p5.hgAct.hyd === 100 && p5.hgAct.hydHigh === 100);
ck('F_HydCount 100 点亮 task42', ready.includes('42') && H.hgRowBody(p5, H.hgRowOf('42'), NOW).status === 2);
ck('task44 仍需 200', H.hgRowBody(p5, H.hgRowOf('44'), NOW).status === 1);
p5.huoYue.dayKey = '2026-11-20';
p5.huoYue.day = 60;
H.hgHydTick(p5, NOW + DAY);
ck('跨日高水位重置、增量 60', p5.hgAct.hyd === 160 && p5.hgAct.hydHigh === 60);
ck('累计 160 点亮 task43', H.hgRowBody(p5, H.hgRowOf('43'), NOW + DAY).status === 2);
p5.huoYue.day = 50;
H.hgHydTick(p5, NOW + DAY);
ck('同日内下降不回退', p5.hgAct.hyd === 160);

// ---------- 8. GM 钩子 ----------
const p6 = mkPlayer();
H.hgEnsure(p6, NOW);
ready = H.hgAdd(p6, 'sign', '-', 7, NOW);
ck('hgAdd sign 7 点亮 task7', ready.includes('7') && H.hgRowBody(p6, H.hgRowOf('7'), NOW).status === 2);
H.hgAdd(p6, 'copytype', '2', 50, NOW);
ck('hgAdd copytype 50 点亮 task30', H.hgRowBody(p6, H.hgRowOf('30'), NOW).status === 2);
H.hgAdd(p6, 'hyd', '-', 700, NOW);
ck('hgAdd hyd 700 点亮 task50', H.hgRowBody(p6, H.hgRowOf('50'), NOW).status === 2);

// ---------- 9. 登录载荷（S2C_4 tag3/tag4） ----------
const p7 = mkPlayer();
const lp0 = H.hgLoginPanel(p7, NOW);
ck('登录面板无台账 = 空数组 + 阶段1', lp0.taskData.length === 0 && lp0.serProgress === 1);
ck('登录面板不替玩家开活动（不写 startAt）', !p7.hgAct);
H.hgEnsure(p7, NOW - 2 * DAY);
const lp2 = H.hgLoginPanel(p7, NOW);
ck('登录面板有台账 = 162 行 + 阶段3', lp2.taskData.length === 162 && lp2.serProgress === 3);
ck('登录面板行与 1351 同构（id/status/list）', !!lp2.taskData[0].id && 'status' in lp2.taskData[0] && Array.isArray(lp2.taskData[0].list));

console.log('HGACT_UNIT ' + (fail === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
