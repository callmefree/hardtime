// test/behavior/guild-rank-guard.test.mjs —— Batch 11C P3：公会 251 审批 / 238 升级 / 249 入会设置的 rank 校验。
//
// 依据（官方配置表 server/data/config/FamilyPurviewData.txt）：
//   rank1 会长: 238;241;243;245;246;248;249;251;268;269;271;282;284;285
//   rank2 副会长: 238;241;243;245;246;247;248;249;251;268;269;271;282;284;285
//   rank3 精英: 247;248;268;284（无 238/249/251）
//   rank4 成员: 247;248;268;284（无 238/249/251）
// 客户端同口径（client-hot/GuildInfoView.ts refreshJob）：rank>2 隐藏 guildup_upBtn（238）、
//   rank>=3 隐藏 btnApply（251 审批 / 249 设置的入口界面）。
// 修复前：rank4 发 251 能把人拉进会、发 238 能把公会 lv1→2 扣资金、发 249 能改 auto/limitLv（mp5 s6 ②③ broken）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

// 干净树（CI 无 server/data）：guild/social import 链读配置表 ⇒ HAS_DATA 才 import。
const { resolveHandler } = HAS_DATA ? await import("../../server/src/core/router.ts") : { resolveHandler: () => null };
const { registerGuildHandlers } = HAS_DATA ? await import("../../server/src/modules/guild/index.ts") : { registerGuildHandlers: () => {} };
const { registerSocial } = HAS_DATA ? await import("../../server/src/modules/social/index.ts") : { registerSocial: () => {} };

const LIVE = new Set();
const WORLD = { players: [], guilds: [], byId: () => null, allPlayers: () => [], save: () => {}, auction: () => [] };
const { deps } = makeDeps({ world: WORLD, liveCtxs: LIVE });
if (HAS_DATA) { registerGuildHandlers(deps); registerSocial(deps); }
const h251 = resolveHandler(251);
const h238 = resolveHandler(238);
const h249 = resolveHandler(249);

function mkGuild(leader, extra = []) {
  // extra: [{ player, rank }] —— rank 挂在成员行上，guild 挂在真实玩家对象上（handler 读 p.guild）。
  const g = {
    id: "g1", name: "测试帮", lv: 1, money: 100000, notice: "n",
    members: [{ id: leader.id, name: leader.name, lv: leader.lv, vocation: leader.vocation, rank: 1 },
      ...extra.map((e) => ({ id: e.player.id, name: e.player.name, lv: e.player.lv, vocation: e.player.vocation, rank: e.rank }))],
    auto: 1, limitLv: 10, applies: [], donate: { money: 0, gold: 0 }, log: [], skills: {}, skillGrades: {},
  };
  leader.guild = g;
  for (const e of extra) e.player.guild = g;
  return g;
}

test('251 非会长/副会长（rank4）审批：拒绝且不拉人', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L1", name: "leader" });
  const member = makePlayer({ id: "M4", name: "member4" });
  const applicant = makePlayer({ id: "A5", name: "applicant5" });
  const g = mkGuild(leader, [{ player: member, rank: 4 }]);
  g.applies.push({ id: applicant.id, name: applicant.name, lv: 1, vocation: 1, zhanli: 1, time: Date.now() });
  WORLD.byId = (id) => (id === applicant.id ? applicant : null);
  const { ctx, frames } = makeCtx(member);
  h251({ id: 0, strs: [applicant.id] }, ctx, 11);

  assert.equal(g.members.length, 2, "rank4 审批不得把人拉进会");
  assert.equal(applicant.guild, undefined, "申请人 guild 不得被挂上");
  assert.ok(frames.find((x) => x.id === 20), "越权应回 S2C_20 错误帧（不回 251 成功帧）");
  assert.equal(frames.find((x) => x.id === 251), undefined, "不得回 251 成功帧");
});

test('251 会长审批：正常拉人（rank4 入会）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L2", name: "leader2" });
  const applicant = makePlayer({ id: "A6", name: "applicant6" });
  const g = mkGuild(leader);
  g.applies.push({ id: applicant.id, name: applicant.name, lv: 1, vocation: 1, zhanli: 1, time: Date.now() });
  WORLD.byId = (id) => (id === applicant.id ? applicant : null);
  const { ctx, frames } = makeCtx(leader);
  h251({ id: 0, strs: [applicant.id] }, ctx, 12);
  assert.equal(g.members.length, 2, "会长审批应加 1 人");
  assert.equal(g.members.find((m) => m.id === applicant.id)?.rank, 4, "新成员 rank=4");
  assert.ok(frames.find((x) => x.id === 251 && x.code === 0));
});

test('238 非会长/副会长（rank4）升级：拒绝且不扣资金不改 lv', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L3", name: "leader3" });
  const member = makePlayer({ id: "M5", name: "member5" });
  const g = mkGuild(leader, [{ player: member, rank: 4 }]);
  const { ctx, frames } = makeCtx(member);
  h238({}, ctx, 13);
  assert.equal(g.lv, 1, "rank4 不得升级公会");
  assert.equal(g.money, 100000, "rank4 不得扣公会资金");
  const f = frames.find((x) => x.id === 238);
  assert.ok(f && f.code < 0, "越权应回 code<0");
});

test('238 会长升级：正常扣资金 lv+1', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L4", name: "leader4" });
  const g = mkGuild(leader);
  const { ctx, frames } = makeCtx(leader);
  h238({}, ctx, 14);
  assert.equal(g.lv, 2, "会长升级 lv1→2");
  assert.ok(frames.find((x) => x.id === 238 && x.code === 0));
});

test('249 非会长/副会长（rank4）改入会设置：拒绝且不改 auto/limitLv', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L5", name: "leader5" });
  const member = makePlayer({ id: "M6", name: "member6" });
  const g = mkGuild(leader, [{ player: member, rank: 4 }]);
  const { ctx, frames } = makeCtx(member);
  h249({ it1: 0, it2: 50 }, ctx, 15);
  assert.equal(g.auto, 1, "rank4 不得改 auto");
  assert.equal(g.limitLv, 10, "rank4 不得改 limitLv");
  assert.ok(frames.find((x) => x.id === 20), "越权应回 S2C_20 错误帧");
  assert.equal(frames.find((x) => x.id === 249), undefined, "不得回 249 成功帧");
});

test('249 副会长改入会设置：正常生效', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "L6", name: "leader6" });
  const vice = makePlayer({ id: "V2", name: "vice2" });
  const g = mkGuild(leader, [{ player: vice, rank: 2 }]);
  const { ctx, frames } = makeCtx(vice);
  h249({ it1: 0, it2: 50 }, ctx, 16);
  assert.equal(g.auto, 0);
  assert.equal(g.limitLv, 50);
  assert.ok(frames.find((x) => x.id === 249 && x.code === 0));
});
