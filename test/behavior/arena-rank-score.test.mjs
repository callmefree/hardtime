// test/behavior/arena-rank-score.test.mjs —— r358 Batch 15C：631 榜单 score 改由 PvP 积分台账驱动。
//
// 证据：
//  - server/data/config/RuleData.txt:24（1V1 说明）：「玩家初始 1V1 竞技场积分为 0 点，胜利后根据双方的
//    段位积分差距获得段位积分，战败方扣除等量段位积分」「600 分以上周日重置为 600」；
//  - client-hot/ArenaThisSeverView.ts 把 631.score 显示为「积分」，ArenaFightDlg 行内三列 = rank/score/fight；
//  - 旧实现恒发 fitScore=1000+lv*20 ⇒ 新号一进榜就 ≥1000 分、对局后榜分不动（mp5 s8 ⑭ partial）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makePlayer } from './_harness.mjs';

const rank = HAS_DATA ? await import('../../server/src/modules/arena/arenarank.ts') : null;
const pvp = HAS_DATA ? await import('../../server/src/modules/arena/arenapvp.ts') : null;

test('631 行 score 取调用方给的竞技场积分，缺省才回落 fitScore', { skip: !HAS_DATA && 'no server/data' }, () => {
  const a = makePlayer({ id: 'pa', name: '甲', lv: 10, vocation: 1 });
  const b = makePlayer({ id: 'pb', name: '乙', lv: 20, vocation: 1 });
  const scores = new Map([['pa', 0], ['pb', 30]]);
  const rows = rank.officialArenaRows([a, b], (p) => scores.get(p.id) ?? 0);
  const ra = rows.find((r) => r.id === 'pa');
  const rb = rows.find((r) => r.id === 'pb');
  assert.equal(ra.score, 0, '初始积分为 0（RuleData）');
  assert.equal(rb.score, 30, '积分来自台账');
  assert.ok(rb.rank < ra.rank, '积分高的名次靠前');
  // 旧路径（不传 scoreOf）仍按等级拟合分，保护 check-arena-rank --unit 的历史断言。
  const legacy = rank.officialArenaRows([a, b]);
  assert.equal(legacy.find((r) => r.id === 'pa').score, 1200, '缺省回落 fitScore=1000+lv*20');
});

test('积分变化会让 631 缓存失效（对局后榜单真的刷新）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const a = makePlayer({ id: 'pc', name: '丙', lv: 10, vocation: 1 });
  const b = makePlayer({ id: 'pd', name: '丁', lv: 10, vocation: 1 });
  const scores = new Map([['pc', 0], ['pd', 0]]);
  const before = rank.officialArenaRows([a, b], (p) => scores.get(p.id) ?? 0);
  const rankC0 = before.find((r) => r.id === 'pc').rank;
  scores.set('pc', 5000); // 压过机器人（45..983）才会真的换名次
  const after = rank.officialArenaRows([a, b], (p) => scores.get(p.id) ?? 0);
  assert.equal(after.find((r) => r.id === 'pc').score, 5000, '变更后的积分必须出现在新榜里');
  assert.ok(after.find((r) => r.id === 'pc').rank < rankC0, '积分上涨后名次前进（缓存已失效）');
});

test('pvpScoreOf：对局结算后读到新积分（内存台账优先），无台账的角色为 0', { skip: !HAS_DATA && 'no server/data' }, () => {
  pvp.resetPvp();
  assert.equal(pvp.pvpScoreOf({ id: 'px' }), 0, '没打过对局 = 0 分');
  const A = { id: 'pa', name: '甲', lv: 10, vocation: 1 };
  const B = { id: 'pb', name: '乙', lv: 10, vocation: 1 };
  const res = pvp.resolveDuel(A, B, true, { a: 1, b: 2 });
  assert.ok([10, -5].includes(pvp.pvpScoreOf({ id: 'pa' })), 'A 的积分按胜负 ±10/-5');
  assert.equal(String(res.winnerId), 'pa', '同分时 id 字序小者胜（既有规则，无官服样本）');
  const persisted = { id: 'pz', pvp: { score: 42 } };
  assert.equal(pvp.pvpScoreOf(persisted), 42, '进程内没有台账时读存档 p.pvp.score');
  pvp.resetPvp();
});