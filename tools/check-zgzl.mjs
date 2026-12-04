// 第 195 轮：server/src/modules/shared/activity/zgzl.ts 单测（unit，不起服、不联网、不写盘）。
// 跑法：node --experimental-strip-types tools/check-zgzl.mjs --unit
if (!process.argv.includes('--unit') && process.argv.length > 2) {
  console.log('check-zgzl: 只提供 --unit 模式');
  process.exit(2);
}

const m = await import('../server/src/modules/shared/activity/zgzl.ts');
const hy = await import('../server/src/modules/shared/activity/springdaily.ts');
const checks = [];
const ck = (tag, name, cond) => checks.push([tag, name, !!cond]);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const NOW = Date.parse('2026-11-19T04:00:00Z');       // UTC+8 2026-11-19 12:00
const NEXT = Date.parse('2026-11-20T04:00:00Z');      // 次日同一时刻

/* ---------- 配置真读 ---------- */
const tasks = m.zgTasks();
const gifts = m.zgGifts();
const stages = m.zgStages();
ck('cfg', 'TbJiaSuTaskData 35 行', tasks.length === 35);
ck('cfg', 'Stage 顺序按表内首次出现', eq(stages, [1, 2, 3, 4, 1000, 1001, 1002]));
ck('cfg', '每个 Stage 恰好 5 条', stages.every((s) => m.zgTasksOfStage(s).length === 5));
ck('cfg', 'Stage1 任务 id 为 hyzx001..005', eq(m.zgTasksOfStage(1).map((t) => t.id), ['hyzx001', 'hyzx002', 'hyzx003', 'hyzx004', 'hyzx005']));
ck('cfg', 'Stage1002 末条 sfsd005 且 finallyTask=1', m.zgTasksOfStage(1002)[4].id === 'sfsd005' && m.zgTasksOfStage(1002)[4].final === true);
ck('cfg', 'hyzx004 不是 finallyTask', m.zgTaskById('hyzx004').final === false);
ck('cfg', '三条 F_EverydaySignin 都是 pars=1', tasks.filter((t) => t.cond === 'F_EverydaySignin').every((t) => t.pars === '1'));
ck('cfg', 'hyzx001 awards 解析为 3 条', eq(m.zgTaskById('hyzx001').awards, [['I0020002', 5], ['I0020005', 200], ['I0020004', 500]]));
ck('cfg', 'TbMeiRiGiftData 7 档且 Stage 全覆盖', gifts.length === 7 && stages.every((s) => !!m.zgGiftOf(s)));
ck('cfg', 'Stage1 每日奖励 id=hyzx001', m.zgGiftOf(1).id === 'hyzx001');
ck('cfg', '未知任务 id 返回 null', m.zgTaskById('nope') === null);
ck('cfg', '未知 Stage 无每日奖励', m.zgGiftOf(999) === null);

/* ---------- 初始态 / 2062 面板 ---------- */
const p = { id: 'zg-unit' };
const cur0 = m.zgCurrent(p, NOW);
ck('init', '初始当前任务 hyzx001', cur0.task.id === 'hyzx001' && cur0.stage === 1 && !cur0.done);
const panel0 = m.zgPanel(p, NOW);
ck('init', '2062 taskInfo=hyzx001/status=1/progress=0', eq(panel0.taskInfo, { strValue: 'hyzx001', intValue: 0, intValue2: 1 }));
ck('init', '2062 dayReward=1（Stage1 当日未领）', panel0.dayReward === 1);
ck('init', '2062 dayRewardTime 是毫秒串', panel0.dayRewardTime === String(NOW));
ck('init', '2062 fubenOpenTime 是下一个 UTC+8 午夜秒', panel0.fubenOpenTime === String(m.zgNextMidnightSec(NOW)));
ck('init', '2061 可见=1', m.zgVisible(p, NOW) === 1);

/* ---------- 未达标不可领 ---------- */
const r0 = m.zgClaim(p, 'hyzx001', NOW);
ck('claim', '未签到领取时 hyzx001 不可领', !r0.ok && r0.reason === 'not-ready');

/* ---------- 签到进度（452/732/1942 钩子） ---------- */
ck('signin', '首次 zgOnSignin 返回 true', m.zgOnSignin(p, NOW) === true);
ck('signin', '重复 zgOnSignin 返回 false', m.zgOnSignin(p, NOW) === false);
ck('signin', '签到后 hyzx001 进度 1/1', eq(m.zgProgress(p, m.zgTaskById('hyzx001'), NOW), { progress: 1, target: 1 }));
ck('signin', '签到后 hyzx001 status=2', m.zgTaskView(p, m.zgTaskById('hyzx001'), NOW).intValue2 === 2);

/* ---------- 2063 领取 + 推进 ---------- */
const r1 = m.zgClaim(p, 'hyzx001', NOW);
ck('claim', 'hyzx001 领取成功', r1.ok && r1.task.id === 'hyzx001');
ck('claim', 'hyzx001 发 3 条奖励', r1.awards.length === 3);
ck('claim', '领取后当前任务切到 hyzx002', r1.panel.taskInfo.strValue === 'hyzx002');
ck('claim', '重复领 hyzx001 不是当前任务', m.zgClaim(p, 'hyzx001', NOW).reason === 'not-current');
ck('claim', '未达标的 hyzx002 不可领', m.zgClaim(p, 'hyzx002', NOW).reason === 'not-ready');

/* ---------- 每日奖励（一天一档） ---------- */
const g1 = m.zgClaimGift(p, NOW);
ck('gift', 'Stage1 每日奖励领取成功', g1.ok && g1.gift.id === 'hyzx001');
ck('gift', '每日奖励发 3 条', g1.awards.length === 3);
ck('gift', '领取后 dayReward=0', g1.panel.dayReward === 0);
ck('gift', '同一天重复领被拒', m.zgClaimGift(p, NOW).reason === 'already');

/* ---------- 活跃度进度（F_HydCount） ---------- */
hy.hyAddTask(p, NOW, 100);
ck('hyd', '活跃度 100 后 hyzx002 达标', m.zgTaskView(p, m.zgTaskById('hyzx002'), NOW).intValue2 === 2);
ck('hyd', 'hyzx002 领取成功', m.zgClaim(p, 'hyzx002', NOW).ok);
ck('hyd', '领取后当前任务 hyzx003', m.zgPanel(p, NOW).taskInfo.strValue === 'hyzx003');

/* ---------- 击杀进度（F_KillMonsterByTid） ---------- */
ck('kill', '空 tid 不记账', m.zgOnKill(p, '', 5, NOW) === 0);
ck('kill', 'T_Bs5001004 记 1 次', m.zgOnKill(p, 'T_Bs5001004', 1, NOW) === 1);
ck('kill', 'hyzx003 进度 1/1 且可领', eq(m.zgProgress(p, m.zgTaskById('hyzx003'), NOW), { progress: 1, target: 1 }));
ck('kill', 'hyzx003 领取成功', m.zgClaim(p, 'hyzx003', NOW).ok);
m.zgOnKill(p, 'T_Bs5002003', 2, NOW);
ck('kill', 'hyzx004 进度 2/2', eq(m.zgProgress(p, m.zgTaskById('hyzx004'), NOW), { progress: 2, target: 2 }));
ck('kill', 'hyzx004 领取成功', m.zgClaim(p, 'hyzx004', NOW).ok);
m.zgOnKill(p, 'T_Bs5003003', 3, NOW);
ck('kill', 'hyzx005 进度 3/3', eq(m.zgProgress(p, m.zgTaskById('hyzx005'), NOW), { progress: 3, target: 3 }));
const r5 = m.zgClaim(p, 'hyzx005', NOW);
ck('stage', 'Stage1 第 5 条领取成功', r5.ok);
ck('stage', 'Stage1 全部领完后推进到 hlys001', r5.panel.taskInfo.strValue === 'hlys001');
ck('stage', 'stage 已切到 2', m.zgStateOf(p, NOW).stage === 2);
ck('stage', '同日已领每日奖励 ⇒ Stage2 dayReward 仍为 0', r5.panel.dayReward === 0);

/* ---------- 多 tid 条件 ---------- */
m.zgOnKill(p, 'T_Bs5005005', 2, NOW);
m.zgOnKill(p, 'T_Bs5005004', 1, NOW);
ck('multi', 'hlys005 的 # 多 tid 汇总 2+1=3', eq(m.zgProgress(p, m.zgTaskById('hlys005'), NOW), { progress: 3, target: 3 }));

/* ---------- 跨日重置 ---------- */
const panelNext = m.zgPanel(p, NEXT);
ck('reset', '跨日后签到进度清零（hlys001 status=1）', panelNext.taskInfo.strValue === 'hlys001' && panelNext.taskInfo.intValue2 === 1);
ck('reset', '跨日后每日奖励恢复 dayReward=1', panelNext.dayReward === 1);
ck('reset', '跨日后 kills 清零（hlys005 进度 0）', m.zgProgress(p, m.zgTaskById('hlys005'), NEXT).progress === 0);
ck('reset', '阶段不因跨日回退（仍 Stage2）', m.zgStateOf(p, NEXT).stage === 2);
ck('reset', '跨日后可再次签到计入', m.zgOnSignin(p, NEXT) === true);

/* ---------- 全部完成 ---------- */
p.zgzl.claimed = tasks.map((t) => t.id);
ck('done', '全部领取后 2061 隐藏', m.zgVisible(p, NOW) === 0);
const pDone = m.zgPanel(p, NOW);
ck('done', '完成后仍回最后一条真实任务 sfsd005', pDone.taskInfo.strValue === 'sfsd005');
ck('done', '完成后 taskInfo status=3', pDone.taskInfo.intValue2 === 3);
ck('done', '完成后 dayReward=0', pDone.dayReward === 0);
ck('done', '完成后领取被拒 reason=done', m.zgClaim(p, 'sfsd005', NOW).reason === 'done');
ck('done', '完成后每日奖励被拒 reason=done', m.zgClaimGift(p, NOW).reason === 'done');

/* ---------- 边界 / 时间 ---------- */
ck('guard', '无玩家 zgCurrent 返回 done', m.zgCurrent(null, NOW).done === true);
ck('guard', '无玩家 zgPanel 回空 taskInfo', eq(m.zgPanel(null, NOW).taskInfo, { strValue: '', intValue: 0, intValue2: 3 }));
ck('guard', '无玩家 zgOnKill 返回 0', m.zgOnKill(null, 'T_Bs5001004', 1, NOW) === 0);
ck('guard', '无玩家 zgOnSignin 返回 false', m.zgOnSignin(null, NOW) === false);
ck('time', 'UTC+8 日键：UTC 17:00 已属次日', m.zgDayKey(Date.parse('2026-01-01T17:00:00Z')) === '2026-01-02');
ck('time', 'UTC+8 下一个午夜秒', m.zgNextMidnightSec(Date.parse('2026-01-01T00:00:00Z')) === Math.floor(Date.parse('2026-01-01T16:00:00Z') / 1000));
const odd = { id: 'odd', name: '', dec: '', stage: 1, order: 1, cond: 'F_Unknown', pars: '', awards: [], final: false };
ck('guard', '未知 finishCondition 进度恒 0/1', eq(m.zgProgress(p, odd, NOW), { progress: 0, target: 1 }));
ck('reset', 'zgReset 删除整块台账', m.zgReset(p) === true && p.zgzl === undefined);

/* ---------- 输出 ---------- */
const fail = checks.filter(([, , ok]) => !ok);
const tags = {};
for (const [tag, , ok] of checks) {
  tags[tag] ??= [0, 0];
  tags[tag][1] += 1;
  if (ok) tags[tag][0] += 1;
}
for (const [tag, [ok, total]] of Object.entries(tags)) console.log(`  ${tag} ${ok}/${total}`);
console.log((fail.length ? 'FAIL' : 'PASS') + ' ' + (checks.length - fail.length) + '/' + checks.length + ' zgzl-unit');
for (const [, name] of fail) console.log('  x ' + name);
process.exit(fail.length ? 1 : 0);
