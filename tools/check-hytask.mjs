#!/usr/bin/env node
/**
 * 第 208 轮：半周年任务 1887/1888/1889 单元探针（纯逻辑，不起服）
 *
 * 覆盖：HalfYearTaskData 只取 verNum=0 的 27 条真任务；面板 it1=目标 / it2=当前进度
 * （客户端 HalfYearTaskItem 读 list[0].it2）；status 1/2/3；
 * 七族有真实事件源的进度（F_HdSign/F_Hyd/F_GetItem/F_CostItem/F_CopyMapSucc/F_Advert/
 * F_KillMonsterMType）；其余条件族恒 0；hytClaim 的 unknown-id/bad-type/not-ready/already；
 * UTC+8 日切只重置每日桶；hytAdd/hytReset。
 */
import * as H from '../server/src/modules/shared/task/hytask.ts';

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0);
const DAY = 86400e3;
let pass = 0;
let fail = 0;
const ck = (name, ok) => { if (ok) { pass++; } else { fail++; console.log('FAIL ' + name); } };

function mkPlayer(extra = {}) {
  return { id: 'hy1', name: 't', lv: 60, wallets: {}, halfyear: {}, ...extra };
}
const rowOf = (panel, id) => panel.robotTask.find((r) => r.id === id);

// ---------- 1. 配置 ----------
const tasks = H.hytTasks();
ck('只取 verNum=0 的 27 条', tasks.length === 27);
ck('id 1..27 连续', tasks.map((t) => t.id).join(',') === Array.from({ length: 27 }, (_, i) => String(i + 1)).join(','));
ck('无 1001+ 版本行', tasks.every((t) => Number(t.id) < 1000));
ck('每日任务 type1 共 18 条', tasks.filter((t) => t.type === 1).length === 18);
ck('累计任务 type2 共 9 条', tasks.filter((t) => t.type === 2).length === 9);
ck('每日任务 day=1', tasks.filter((t) => t.type === 1).every((t) => t.day === 1));
ck('累计任务 day=0', tasks.filter((t) => t.type === 2).every((t) => t.day === 0));
ck('条件族齐全', ['F_HdSign', 'F_GetItem', 'F_CopyMapSucc', 'F_CostItem', 'F_Hyd', 'F_Advert', 'F_KillMonsterMType'].every((c) => tasks.some((t) => t.cond === c)));
ck('任务 2 奖励 20 源晶', JSON.stringify(H.hytTaskOf('2').awards) === JSON.stringify([['I0120068', 20]]));
ck('任务 17 pars 10004,10', H.hytTaskOf('17').cond === 'F_KillMonsterMType' && H.hytTaskOf('17').pars === '10004,10');
ck('未知 id 返回 null', H.hytTaskOf('999') === null && H.hytTaskOf('1001') === null);
ck('日切键 UTC+8', H.hytDayKey(NOW) === '2026-11-19' && H.hytDayKey(Date.UTC(2026, 10, 19, 17, 0, 0)) === '2026-11-20');

// ---------- 2. 面板 ----------
const p = mkPlayer();
let panel = H.hytPanel(p, NOW);
ck('面板 27 行', panel.robotTask.length === 27);
ck('面板 id 与配置同序', panel.robotTask.map((r) => r.id).join(',') === tasks.map((t) => t.id).join(','));
ck('每行 list 单元素', panel.robotTask.every((r) => r.list.length === 1));
ck('初始全部进行中', panel.robotTask.every((r) => r.status === 1));
ck('it1=目标/it2=进度', rowOf(panel, '2').list[0].it1 === 200 && rowOf(panel, '2').list[0].it2 === 0);
ck('累计任务 24 目标 2000', rowOf(panel, '24').list[0].it1 === 2000 && rowOf(panel, '24').list[0].it2 === 0);
ck('未接族恒 0', ['7', '8', '10', '19', '25', '27'].every((id) => rowOf(panel, id).list[0].it2 === 0 && rowOf(panel, id).status === 1));

// ---------- 3. 获得/消耗/通关/广告/签到 ----------
ck('hytOnGet 200 只点亮每日任务 2', JSON.stringify(H.hytOnGet(p, 'I0120068', 200, NOW)) === '["2"]');
panel = H.hytPanel(p, NOW);
ck('任务 2 可领 200/200', rowOf(panel, '2').status === 2 && rowOf(panel, '2').list[0].it2 === 200);
ck('任务 24 累计 200/2000', rowOf(panel, '24').list[0].it2 === 200 && rowOf(panel, '24').status === 1);
ck('hytOnGet 空参数不记账', H.hytOnGet(p, '', 5, NOW).length === 0 && H.hytOnGet(p, 'I0120068', 0, NOW).length === 0);

let c = H.hytClaim(p, '2', 1, NOW);
ck('领任务 2 成功', c.ok && JSON.stringify(c.awards) === '[["I0120068",20]]' && c.panel.robotTask.length === 27);
ck('任务 2 变已领', H.hytStatus(p, H.hytTaskOf('2'), NOW) === 3);
ck('1889 单行 status=3 / it2=200', c.row && c.row.id === '2' && c.row.status === 3 && c.row.list[0].it2 === 200);
ck('重复领 already', H.hytClaim(p, '2', 1, NOW).reason === 'already');
ck('type 不符 bad-type', H.hytClaim(p, '24', 1, NOW).reason === 'bad-type');
ck('进度不足 not-ready', H.hytClaim(p, '24', 2, NOW).reason === 'not-ready');
ck('未知任务 unknown-id', H.hytClaim(p, '999', 1, NOW).reason === 'unknown-id');
ck('空玩家 no-player', H.hytClaim(null, '1', 1, NOW).reason === 'no-player');
ck('hytRow 未知 null', H.hytRow(p, '999', NOW) === null);

ck('hytOnCost 200 点亮任务 4', JSON.stringify(H.hytOnCost(p, 'I0020004', 200, NOW)) === '["4"]');
ck('领任务 4 成功', H.hytClaim(p, '4', 1, NOW).ok);
ck('hytOnCopy 点亮任务 3', JSON.stringify(H.hytOnCopy(p, NOW)) === '["3"]');
ck('领任务 3 成功', H.hytClaim(p, '3', 1, NOW).ok);
ck('hytOnAdvert 点亮任务 13', JSON.stringify(H.hytOnAdvert(p, NOW)) === '["13"]');
ck('领任务 13 成功', H.hytClaim(p, '13', 1, NOW).ok);
ck('hytOnSign 点亮任务 1', JSON.stringify(H.hytOnSign(p, NOW)) === '["1"]');
ck('领任务 1 成功', H.hytClaim(p, '1', 1, NOW).ok);

// ---------- 4. 战令积分 / 击杀 ----------
p.halfyear.passCount = 100;
ck('hytHydTick 100/100', JSON.stringify(H.hytHydTick(p, NOW)) === '{"today":100,"sum":100}');
panel = H.hytPanel(p, NOW);
ck('任务 18 可领 100/100', rowOf(panel, '18').status === 2 && rowOf(panel, '18').list[0].it2 === 100);
ck('领任务 18 成功', H.hytClaim(p, '18', 1, NOW).ok);
ck('积分不重复计数', JSON.stringify(H.hytHydTick(p, NOW)) === '{"today":100,"sum":100}');

let killReady = [];
for (let i = 0; i < 10; i++) killReady = H.hytOnKill(p, 'T_X', '10004', NOW);
ck('10 只 10004 点亮每日任务 17', JSON.stringify(killReady) === '["17"]');
panel = H.hytPanel(p, NOW);
ck('任务 17 10/10 可领', rowOf(panel, '17').status === 2 && rowOf(panel, '17').list[0].it2 === 10);
ck('累计任务 21 同步 10/50', rowOf(panel, '21').list[0].it2 === 10 && rowOf(panel, '21').status === 1);
ck('领任务 17 成功', H.hytClaim(p, '17', 1, NOW).ok);
for (let i = 0; i < 40; i++) killReady = H.hytOnKill(p, 'T_X', '10004', NOW);
ck('50 只点亮累计任务 21', killReady.includes('21'));
ck('领任务 21（type2）成功', H.hytClaim(p, '21', 2, NOW).ok);
for (let i = 0; i < 50; i++) killReady = H.hytOnKill(p, 'T_Y', '10003', NOW);
ck('50 只 10003 点亮任务 20', killReady.includes('20') && H.hytClaim(p, '20', 2, NOW).ok);

// ---------- 5. 累计获得道具 ----------
H.hytOnGet(p, 'I0120068', 1800, NOW);
panel = H.hytPanel(p, NOW);
ck('任务 24 累计 2000/2000 可领', rowOf(panel, '24').list[0].it2 === 2000 && rowOf(panel, '24').status === 2);
ck('领任务 24 成功', H.hytClaim(p, '24', 2, NOW).ok);

// ---------- 6. 日切 ----------
const p2 = mkPlayer({ id: 'hy2' });
H.hytOnGet(p2, 'I0120068', 200, NOW);
ck('日切前任务 2 可领', H.hytClaim(p2, '2', 1, NOW).ok);
for (let i = 0; i < 50; i++) H.hytOnKill(p2, 'T_X', '10004', NOW);
ck('日切前领累计任务 21', H.hytClaim(p2, '21', 2, NOW).ok);
const TOM = NOW + DAY;
panel = H.hytPanel(p2, TOM);
ck('日切后每日任务 2 重置为未完成', rowOf(panel, '2').status === 1 && rowOf(panel, '2').list[0].it2 === 0);
ck('日切后累计任务 21 保持已领', rowOf(panel, '21').status === 3);
ck('日切后累计计数保留', rowOf(panel, '24').list[0].it2 === 200);

const p3 = mkPlayer({ id: 'hy3' });
H.hytPanel(p3, NOW); // 先建立台账（hydHigh=0），此后新增的战令积分才计当日/累计增量
p3.halfyear.passCount = 100;
H.hytHydTick(p3, NOW);
ck('日切前任务 18 可领', H.hytStatus(p3, H.hytTaskOf('18'), NOW) === 2);
panel = H.hytPanel(p3, TOM);
ck('日切后当日活跃度归零', rowOf(panel, '18').list[0].it2 === 0 && rowOf(panel, '18').status === 1);

// ---------- 7. GM ----------
const p4 = mkPlayer({ id: 'hy4' });
ck('hytAdd 任务 17 +10', H.hytAdd(p4, '17', 10, NOW) === 10);
ck('GM 击杀同时记累计桶（任务 21=10）', H.hytPanel(p4, NOW).robotTask.find((r) => r.id === '21').list[0].it2 === 10);
ck('hytAdd 任务 24 +2000', H.hytAdd(p4, '24', 2000, NOW) === 2000);
ck('hytAdd 未接族返回 0', H.hytAdd(p4, '7', 100, NOW) === 0);
ck('hytAdd 未知任务 0', H.hytAdd(p4, '999', 1, NOW) === 0);
ck('hytAdd 领奖后 hytReset 统计 2', H.hytClaim(p4, '17', 1, NOW).ok && H.hytClaim(p4, '24', 2, NOW).ok && H.hytReset(p4) === 2);
panel = H.hytPanel(p4, NOW);
ck('hytReset 后面板回到未完成', rowOf(panel, '17').status === 1 && rowOf(panel, '17').list[0].it2 === 0);

const p5 = mkPlayer({ id: 'hy5' });
ck('hytAdd 任务 1 签到 +1', H.hytAdd(p5, '1', 1, NOW) === 1);
ck('hytAdd 任务 18 积分 +100', H.hytAdd(p5, '18', 100, NOW) === 100);
ck('hytAdd 任务 3 通关 +1', H.hytAdd(p5, '3', 1, NOW) === 1);
ck('hytAdd 任务 13 广告 +1', H.hytAdd(p5, '13', 1, NOW) === 1);
panel = H.hytPanel(p5, NOW);
ck('GM 后四条均可领', ['1', '3', '13', '18'].every((id) => rowOf(panel, id).status === 2));

console.log('HYTASK_UNIT ' + (fail === 0 ? 'OK' : 'FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
