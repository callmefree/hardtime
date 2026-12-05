// test/behavior/guild-boss-273.test.mjs —— Batch 11C P4：273 奖励门槛单位（本周捐献资金增量 vs 历史次数）。
//
// 依据：GuildBossData.txt awardsCondition=7500；Familydonateitem.txt 10002 档每次给公会 +100 资金、10004 档 +500；
// 客户端 GuildBossDlg 用 guildInfo.weekJXNum 与 awardsCondition 比较（面板显示值来自 233 的 weekJXNum）。
// 修复前：weekJXNum = 历史捐献次数（guildDonate 每次 +1），5 人×90 次/日需 83 天满勤 ⇒ 正常玩法不可达（11A broken）。
// 修复后：weekJXNum = 本周公会捐献资金增量（gmWeekOf 周键重置），7500 可在一周内正常达成。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

// 干净树（CI 无 server/data）：guild 模块 import 链读配置表 ⇒ HAS_DATA 才 import。
const { resolveHandler } = HAS_DATA ? await import("../../server/src/core/router.ts") : { resolveHandler: () => null };
const { registerGuildHandlers } = HAS_DATA ? await import("../../server/src/modules/guild/index.ts") : { registerGuildHandlers: () => {} };
const { weekDonateMoneyOf } = HAS_DATA ? await import("../../server/src/modules/guild/guild.ts") : { weekDonateMoneyOf: () => 0 };
const { gmWeekOf } = HAS_DATA ? await import("../../server/src/modules/guild/guildmine.ts") : { gmWeekOf: () => ({ key: '' }) };
const require_week = () => gmWeekOf(Date.now()).key;

const WORLD = { players: [], guilds: [], byId: () => null, allPlayers: () => [], save: () => {}, auction: () => [] };
const { deps } = makeDeps({ world: WORLD, liveCtxs: new Set() });
if (HAS_DATA) registerGuildHandlers(deps);
const h273 = resolveHandler(273);
const h239 = resolveHandler(239);

function mkGuild(leader) {
  const g = {
    id: "g273", name: "测试帮", lv: 2, money: 100000, notice: "n",
    members: [{ id: leader.id, name: leader.name, lv: 10, vocation: 1, rank: 1, weekCount: 0, tatalContributor: 0, gongXian: 0 }],
    auto: 1, limitLv: 10, applies: [], donate: { money: 0, gold: 0 }, log: [], skills: {}, skillGrades: {},
    boss: { fbp001: { on: 1, dmg: 0, box: 0, claim: "", weekDmg: { key: "", dmg: 0 } } },
  };
  leader.guild = g;
  return g;
}

test('239 捐献累计本周次数', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "P273", name: "p273", money: 100000 });
  const g = mkGuild(leader);
  const { ctx } = makeCtx(leader);
  h239({ it: 10002 }, ctx, 1);
  assert.equal(weekDonateMoneyOf(g), 1, "捐 1 次 → 本周次数 +1");
  h239({ it: 10002 }, ctx, 2);
  assert.equal(weekDonateMoneyOf(g), 2, "再捐 1 次 → 本周次数 2");
});

test('273 门槛：本周次数 5 < 10 拒绝；10 可领', { skip: !HAS_DATA && 'no server/data' }, () => {
  const leader = makePlayer({ id: "P273B", name: "p273b", money: 1000000 });
  const g = mkGuild(leader);
  const { ctx } = makeCtx(leader);
  // 伤害门槛先满足（needDamage=4×bossHp=4,200,000）
  g.boss.fbp001.weekDmg = { key: require_week(g), dmg: 4200000 };
  // 本周次数 5 → 拒绝（awardsCondition=10）
  g.donateWeek = { key: require_week(g), money: 5 };
  const { ctx: c1, frames: f1 } = makeCtx(leader);
  h273({ str: "fbp001" }, c1, 3);
  assert.ok(f1.find((x) => x.id === 273 && x.code !== 0), "本周 5 次应被拒（门槛 10）");
  // 本周次数 10 → 可领
  g.donateWeek = { key: require_week(g), money: 10 };
  const { ctx: c2, frames: f2 } = makeCtx(leader);
  h273({ str: "fbp001" }, c2, 4);
  assert.ok(f2.find((x) => x.id === 273 && x.code === 0), "本周 10 次应可领");
});
