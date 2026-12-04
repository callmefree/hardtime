// tools/check-zhanqian.mjs — 第 196 轮 战前签到 2141/2142 单元探针。
// 纯逻辑：ZhanQianSignData 14 行 / 14 天窗口 / QDInfo 状态机 / 2142 领取与补签 / 跨窗口重置。
// 用法：node --experimental-strip-types tools/check-zhanqian.mjs --unit
const m = await import('../server/src/modules/shared/activity/zhanqian.ts');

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

/* ---------- 第 256 轮：2147/2148/2149 战备通行证（ZhanQianPassData 20 档 · FundInfo） ---------- */
const prow = m.zqPassRows();
eq('pass 配置 20 档', prow.length, 20);
eq('pass 首档 id=1', prow[0].id, 1);
eq('pass 首档 need=50', prow[0].need, 50);
eq('pass 末档 need=1500', prow[19].need, 1500);
eq('pass index 升序 1..20', prow.map((r) => r.index).join(','), Array.from({ length: 20 }, (_, i) => i + 1).join(','));
eq('pass 首档普通轨 [I0010069,2]', JSON.stringify(prow[0].rewards), JSON.stringify([['I0010069', 2]]));
eq('pass 首档高级轨 2 项', prow[0].superRewards.length, 2);
eq('pass 首档高级轨含 10202,100', JSON.stringify(prow[0].superRewards.find((x) => x[0] === '10202')), JSON.stringify(['10202', 100]));

const pp = { id: 'pp', gold: 1000 };
const f0 = m.zqPassPayload(pp, NOW);
eq('2147 list 20 档', f0.list.length, 20);
eq('2147 status=0（高级轨无购买通道）', f0.status, 0);
eq('2147 type=1', f0.type, 1);
eq('2147 初始 count=0', f0.count, 0);
eq('2147 it1 升序 1..20', f0.list.map((x) => x.it1).join(','), Array.from({ length: 20 }, (_, i) => i + 1).join(','));
eq('2147 it2 全 0（未达标）', f0.list.every((x) => x.it2 === 0), true);
eq('2147 it3 全 0（高级轨恒未达）', f0.list.every((x) => x.it3 === 0), true);
eq('2148 未达标 nothing', m.zqPassClaim(pp, -1, 0, NOW).reason, 'nothing');

const b1 = m.zqPassBuy(pp, 50, NOW);
eq('2149 买 50 点 ok', b1.ok, true);
eq('2149 单价 5 ⇒ 扣 250', b1.cost, 250);
eq('2149 余额 750', pp.gold, 750);
eq('2149 买后 count=50', b1.count, 50);
const f1 = m.zqPassPayload(pp, NOW);
eq('2147 首档转可领 it2=1', f1.list[0].it2, 1);
eq('2147 次档仍未达 it2=0', f1.list[1].it2, 0);

const k1 = m.zqPassClaim(pp, -1, 0, NOW);
eq('2148 整轨领取 ok', k1.ok, true);
eq('2148 strs=[1]', JSON.stringify(k1.strs), JSON.stringify(['1']));
eq('2148 id=1', k1.id, 1);
eq('2148 发 1 件普通轨奖励', k1.items.length, 1);
eq('2148 奖励是 [I0010069,2]', JSON.stringify(k1.items[0]), JSON.stringify(['I0010069', 2]));
eq('2148 重复领 nothing', m.zqPassClaim(pp, -1, 0, NOW).reason, 'nothing');
eq('2147 领后首档 it2=2', m.zqPassPayload(pp, NOW).list[0].it2, 2);
eq('2148 带具体 id=1 已领 already', m.zqPassClaim(pp, '1', 0, NOW).reason, 'already');
eq('2148 带具体 id=99 unknown-id', m.zqPassClaim(pp, '99', 0, NOW).reason, 'unknown-id');

const k2 = m.zqPassClaim(pp, -1, 1, NOW);
eq('2148 高级轨被拒 no-super', k2.reason, 'no-super');
eq('2148 高级轨 superTrack 标记', k2.superTrack, true);
eq('2148 高级轨被拒不影响普通轨', m.zqPassPayload(pp, NOW).list[0].it2, 2);

const b2 = m.zqPassBuy(pp, 1, NOW);
eq('2149 再买 1 点 ok', b2.ok, true);
eq('2149 再买后 count=51', b2.count, 51);
eq('2149 bad-points(0)', m.zqPassBuy(pp, 0, NOW).reason, 'bad-points');
eq('2149 bad-points(-5)', m.zqPassBuy(pp, -5, NOW).reason, 'bad-points');
const poor = { id: 'poor', gold: 3 };
eq('2149 余额不足 gold', m.zqPassBuy(poor, 10, NOW).reason, 'gold');
eq('2149 余额不足不扣钱', poor.gold, 3);
const rich = { id: 'rich', gold: 100000 };
const b3 = m.zqPassBuy(rich, 99999, NOW);
eq('2149 超买封顶到 1500', b3.count, 1500);
eq('2149 封顶后扣满档 1500*5', b3.cost, 7500);
eq('2149 满档后 max', m.zqPassBuy(rich, 1, NOW).reason, 'max');
eq('2149 满档后 count 不变', m.zqPassCount(rich, NOW), 1500);
eq('2149 null 玩家 no-player', m.zqPassBuy(null, 10, NOW).reason, 'no-player');
eq('2148 null 玩家 no-player', m.zqPassClaim(null, -1, 0, NOW).reason, 'no-player');
eq('2147 null 玩家 count=0', m.zqPassPayload(null, NOW).count, 0);
eq('2147 null 玩家仍 20 档', m.zqPassPayload(null, NOW).list.length, 20);
/* 跨窗口重置：anchor 变化后 passClaim/passBuy 一起清 */
const pc = { id: 'pc', gold: 1000 };
m.zqPassBuy(pc, 50, NOW);
m.zqPassClaim(pc, -1, 0, NOW);
eq('跨窗口前 count=50', m.zqPassCount(pc, NOW), 50);
const fw = m.zqPassPayload(pc, NOW + 14 * DAY);
eq('跨窗口 count 归零', fw.count, 0);
eq('跨窗口档位回到未领', fw.list[0].it2, 0);
eq('zqtReset 清 passBuy/passClaim', (() => { m.zqtReset(pc); return m.zqPassCount(pc, NOW); })(), 0);

console.log((fail ? 'FAIL ' : 'PASS ') + pass + '/' + (pass + fail) + ' zhanqian-unit');
process.exit(fail ? 1 : 0);
