// test/behavior/proto-field-drop.test.mjs —— Batch 11C P7：951/1831 按客户端读取方式收敛字段（PROTO_DROP 清零）。
//
// 依据（1.0.486 客户端 gamepb.js 字段表）：
//  - CopyMapMonster（951）字段 1..8 = bossInfo/leftime/boxCount/allocationType/teamMode/leaderId/rewardStatus/ceng，**无 time**；
//    time 只属于 DmjCopyMapMonster（798）的 field4。客户端 HuanJingFubenView 只读 leftime/boxCount/bossInfo。
//  - DreamRankResp（1831）字段 1..7 = rankType/myRank/DreamRankPlayer/bossId/sllyRank/sllyNanDu/sllyHurt，**无 myScore/maxRank**；
//    客户端 WorldBossDayRankView 只读 myRank/sllyRank/sllyNanDu/sllyHurt/DreamRankPlayer。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA } from './_harness.mjs';

// 干净树（CI 无 server/data）：worldboss 读 worldBossData 表 ⇒ HAS_DATA 才 import。
const { hjMonsterPayload } = HAS_DATA ? await import("../../server/src/modules/fuben_room/huanjing.ts") : { hjMonsterPayload: () => ({}) };
const { dmjBossInfoPayload } = HAS_DATA ? await import("../../server/src/modules/fuben_room/damijing.ts") : { dmjBossInfoPayload: () => ({}) };
const { wbRankPayload } = HAS_DATA ? await import("../../server/src/modules/shared/combat/worldboss.ts") : { wbRankPayload: () => ({}) };

test('951 CopyMapMonster 载荷不含 time（798 大秘境仍带 time）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p951 = hjMonsterPayload("hj1001", 1, "p1");
  assert.equal("time" in p951, false, "951 不得回 time（CopyMapMonster 无该字段，编码层会丢）");
  assert.ok("leftime" in p951 && "boxCount" in p951, "951 必须保留客户端读取的 leftime/boxCount");
  const p798 = dmjBossInfoPayload("fmj1001", null, { allocationType: 4, teamMode: 0, time: 0 });
  assert.ok("time" in p798, "798 DmjCopyMapMonster 有 time 字段，必须保留");
});

test('1831 DreamRankResp 载荷不含 myScore/maxRank', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayerForRank();
  const body = wbRankPayload(p, [p], "");
  assert.equal("myScore" in body, false, "1831 不得回 myScore（DreamRankResp 无该字段）");
  assert.equal("maxRank" in body, false, "1831 不得回 maxRank（DreamRankResp 无该字段）");
  for (const k of ["rankType", "myRank", "DreamRankPlayer", "bossId", "sllyRank", "sllyNanDu", "sllyHurt"]) {
    assert.ok(k in body, "1831 必须保留客户端读取的 " + k);
  }
});

function makePlayerForRank() {
  return { id: "prank", accountId: "a", name: "ranker", race: 1, lv: 10, exp: 0, mapId: "m1001", px: 0, py: 0, hp: 1, mp: 1, money: 0, gold: 0, items: [], skills: [], cards: {}, tasks: [], mails: [] };
}
