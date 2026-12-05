// test/behavior/arena-defender-count.test.mjs —— Batch 11C P9：被挑战方不再被扣挑战次数。
//
// 依据：arenaConstData.tiaoZhanMax=5 是「主动挑战」次数（客户端 ArenaDlg 只在自己发起 635 时消耗）；
// 被挑战方不发起 635，扣它的次数会让 5 人互打时被动方无谓失去当日次数（11A s8 ⑪ partial）。
// 官方无样本 ⇒ 本地设计值（inferred）：防守不消耗挑战次数，仍计胜负分与战报。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const U = await import("../../server/src/modules/arena/arenapvp.ts");

test('A 挑战 B：B 的 tiaozhanCount 不被扣（分数/战报照常）', () => {
  U.resetPvp();
  const A = { id: "pA", name: "阿尔法", lv: 50, vocation: 1 };
  const B = { id: "pB", name: "布拉沃", lv: 30, vocation: 3 };
  const before = U.arenaStatusFor("pB", true).tiaozhanCount;
  U.resolveDuel(A, B, true);
  const after = U.arenaStatusFor("pB", true).tiaozhanCount;
  assert.equal(after, before, "被挑战方次数不得减少");
  const logB = U.challengeLogFor("pB");
  assert.ok((logB.singleLog ?? []).some((x) => String(x.nametarget) === "阿尔法"), "B 仍应收到战报");
});
