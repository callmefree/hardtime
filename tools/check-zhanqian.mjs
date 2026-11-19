// tools/check-zhanqian.mjs — 第 196 轮 战前签到 2141/2142 单元探针。
// 纯逻辑：ZhanQianSignData 14 行 / 14 天窗口 / QDInfo 状态机 / 2142 领取与补签 / 跨窗口重置。
// 用法：node --experimental-strip-types tools/check-zhanqian.mjs --unit
const m = await import('../server/src/zhanqian.ts');

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL ' + name + (extra ? ' :: ' + extra : '')); } };
const eq = (name, got, exp) => t(name, got === exp, 'got=' + JSON.stringify(got) + ' exp=' + JSON.stringify(exp));
const num = (v) => Number(v ?? 0);

const DAY = 86400000;
const NOW = Date.UTC(2026, 10, 19, 12, 0, 0); // 2026-11-19 12:00 UTC = 窗口第 2 天（锚点 2025-01-01）

/* ---------- 配置 ---------- */
const rows = m.zqRows();
eq('cfg ZhanQianSignData 14 行', rows.length, 14);
eq('cfg 首行 id=1', rows[0]?.id, '1');
eq('cfg 末行 id=14', rows[13]?.id, '14');
eq('cfg day 连续 1..14', rows.map((r) => num(r.day)).join(','), Array.from({ length: 14 }, (_, i) => i + 1).join(','));
eq('cfg 第 1 行 item 3 条', m.zqItems(rows[0].item).length, 3);
eq('cfg 第 2 行 I0020012,3', JSON.stringify(m.zqItems(rows[1].item)[0]), JSON.stringify(['I0020012', 3]));
eq('cfg 第 1 行含 10202,30', JSON.stringify(m.zqItems(rows[0].item).find((x) => x[0] === '10202')), JSON.stringify(['10202', 30]));
eq('cfg openTimeDay=14', m.zqDays(), 14);
eq('cfg zqRowOf(1).day=1', num(m.zqRowOf('1')?.day), 1);
eq('cfg zqRowOf(99) 未知', m.zqRowOf('99'), null);

/* ---------- 14 天窗口 ---------- */
const w0 = m.zqWindow(NOW);
eq('win 第 2 天', w0.day, 2);
eq('win endSec = start+14d 秒', w0.endSec, Math.floor((w0.start + 14 * DAY) / 1000));
eq('win 锚点+13.5d -> day14', m.zqWindow(Date.UTC(2025, 0, 1) + 13.5 * DAY).day, 14);
eq('win 锚点+14d -> day1', m.zqWindow(Date.UTC(2025, 0, 1) + 14 * DAY).day, 1);
eq('win 锚点+14d 起点下移', m.zqWindow(Date.UTC(2025, 0, 1) + 14 * DAY).start, Date.UTC(2025, 0, 1) + 14 * DAY);

/* ---------- QDInfo 初始态 ---------- */
const p = {};
const q0 = m.zqSignPayload(p, NOW);
eq('2141 awards 14 行', q0.awards.length, 14);
eq('2141 loginDays=2', q0.loginDays, 2);
eq('2141 difday=2', q0.difday, 2);
eq('2141 第 1 天 state=6 可补签', q0.awards[0].state, 6);
eq('2141 第 2 天 state=2 可领', q0.awards[1].state, 2);
eq('2141 第 3 天 state=1 未开放', q0.awards[2].state, 1);
eq('2141 hdEndTime=窗口结束 ms', q0.hdEndTime, String(w0.start + 14 * DAY));
eq('2141 leiJiAwards 为空数组', Array.isArray(q0.leiJiAwards) && q0.leiJiAwards.length === 0, true);

/* ---------- 领取今天 ---------- */
const c2 = m.zqClaim(p, '2', NOW);
eq('2142 今天可领', c2.ok, true);
eq('2142 strs=[2]', JSON.stringify(c2.strs), JSON.stringify(['2']));
eq('2142 grants 3 条', c2.grants.length, 3);
eq('2142 含 10202,30', JSON.stringify(c2.grants.find((x) => x[0] === '10202')), JSON.stringify(['10202', 30]));
const q1 = m.zqSignPayload(p, NOW);
eq('领后第 2 天 state=3', q1.awards[1].state, 3);
eq('重复领 already', m.zqClaim(p, '2', NOW).reason, 'already');
eq('未知 id unknown-id', m.zqClaim(p, '99', NOW).reason, 'unknown-id');
eq('未来 id future', m.zqClaim(p, '3', NOW).reason, 'future');

/* ---------- 补签过去 ---------- */
const c1 = m.zqClaim(p, '1', NOW);
eq('2142 过去可补签', c1.ok, true);
eq('补签后第 1 天 state=3', m.zqSignPayload(p, NOW).awards[0].state, 3);

/* ---------- GM 重置 ---------- */
eq('zqReset 清掉 2 条', m.zqReset(p), 2);
const q2 = m.zqSignPayload(p, NOW);
eq('重置后第 1 天回 6', q2.awards[0].state, 6);
eq('重置后第 2 天回 2', q2.awards[1].state, 2);

/* ---------- 跨窗口重置（anchor 变化） ---------- */
const q3 = m.zqSignPayload(p, NOW + 14 * DAY);
eq('跨窗口 loginDays=2', q3.loginDays, 2);
eq('跨窗口清空第 1 天回 6', q3.awards[0].state, 6);
eq('跨窗口 anchor 已更新', p.zhanQian.anchor, m.zqWindow(NOW + 14 * DAY).start);

/* ---------- 无玩家 / 边界 ---------- */
eq('null 玩家 2141 仍发 14 行', m.zqSignPayload(null, NOW).awards.length, 14);
eq('null 玩家 2142 no-player', m.zqClaim(null, '1', NOW).reason, 'no-player');
eq('空 id unknown-id', m.zqClaim(p, '', NOW).reason, 'unknown-id');
eq('zqReset(null)=0', m.zqReset(null), 0);
eq('zqItems 空串=[]', m.zqItems('').length, 0);
eq('zqItems 0 数量被过滤', m.zqItems('I0020011,0').length, 0);

console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' zhanqian-unit');
process.exit(fail ? 1 : 0);
