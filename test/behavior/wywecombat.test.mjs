// test/behavior/wywecombat.test.mjs —— 1.0.486 万圣夜入侵/伙伴镜像（2164–2170）真实契约。
//
// 证据见 server/src/modules/activity/wywecombat.ts 文件头（client-486 字符 offset）。
// 本文件只驱动已注册的 handler，不起服、不写存档。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerWywCombat, wywCombatPushSettle, wywCombatReset } = HAS_DATA
  ? await import('../../server/src/modules/activity/wywecombat.ts')
  : { registerWywCombat: () => {}, wywCombatPushSettle: () => false, wywCombatReset: () => {} };
const { mjReset, programIndexOf } = HAS_DATA
  ? await import('../../server/src/modules/fuben_room/fubenroom.ts')
  : { mjReset: () => {}, programIndexOf: () => 0 };
if (HAS_DATA) {
  // batch62：伙伴池 = 同一账号其他真实角色；单测注入 3 个角色夹具。
  const rooms = await import('../../server/src/modules/shared/room/rooms.ts');
  const alt = (id) => ({ id, accountId: 'accA', name: id, lv: 30, vocation: 1, sex: 1, race: 1, items: [], skills: [] });
  rooms.setPartnerPoolProvider(() => [alt('alt-1'), alt('alt-2'), alt('alt-3')]);
}

const { deps } = makeDeps({ world: { players: [], save: () => {}, byId: () => null, allPlayers: () => [] } });
if (HAS_DATA) registerWywCombat(deps);

const h = (id) => resolveHandler(id);
const player = (id) => makePlayer({ id, name: id, lv: 30, vocation: 2 });

test('2167 打开镜像木桩房：回 MzTeam，leaderId=自己，playerInfo 非空（mapId 由客户端自写，协议不带）', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-2167');
  const { ctx, frames } = makeCtx(p);
  h(2167)({ it: 3 }, ctx, 11);
  const f = frames.find((x) => x.id === 2167);
  assert.ok(f, '应回 S2C_2167');
  assert.equal(f.code, 0);
  assert.equal(f.body.mapId, undefined, 'MzTeam 协议无 mapId；客户端 WYWEveRuQinDlg @8044 自己写 fwlkqx001');
  assert.deepEqual(Object.keys(f.body).sort(), ['leaderId', 'mzId', 'playerInfo', 'time'], '只发协议字段，避免编码层丢弃');
  assert.equal(f.body.leaderId, p.id);
  assert.ok(Array.isArray(f.body.playerInfo) && f.body.playerInfo.length > 0, 'playerInfo 不能为空');
  assert.equal(f.body.playerInfo[0].playerMsg.id, p.id, '第一行必须是房主自己');
});

test('2168 加伙伴：返回的 MzTeam 含该伙伴；2169 移除后不再包含', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-partner');
  const { ctx, frames } = makeCtx(p);
  h(2168)({ strValue: 'alt-1', intValue: 5, intValue2: 2 }, ctx, 21);
  const add = frames.find((x) => x.id === 2168);
  assert.ok(add && add.code === 0, '2168 应 code=0');
  assert.ok(add.body.playerInfo.some((v) => v.playerMsg.id === 'alt-1'), '加伙伴后 playerInfo 必须含 alt-1');
  assert.equal(programIndexOf(p.id, 'alt-1'), 2, 'intValue2 写入方案序号');

  frames.length = 0;
  h(2169)({ strValue: 'alt-1', intValue: 5 }, ctx, 22);
  const del = frames.find((x) => x.id === 2169);
  assert.ok(del && del.code === 0, '2169 应 code=0');
  assert.ok(!del.body.playerInfo.some((v) => v.playerMsg.id === 'alt-1'), '移除后不得再含 alt-1');
});

test('2169 移除不存在的伙伴：不回成功帧（客户端只认 code=0）', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-delmiss');
  const { ctx, frames } = makeCtx(p);
  h(2169)({ strValue: 'alt-3', intValue: 5 }, ctx, 23);
  const f = frames.find((x) => x.id === 2169);
  assert.ok(f, '仍要回帧');
  assert.notEqual(f.code, 0, '移除失败必须是负码');
  assert.equal(f.body, null, '负码帧不得带载荷');
});

test('2170 切伙伴方案：只 ack（无 resp），但方案序号落库', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-2170');
  const { ctx, frames } = makeCtx(p);
  h(2170)({ strValue: 'alt-2', intValue: 2 }, ctx, 31);
  const f = frames.find((x) => x.id === 2170);
  assert.ok(f, '应回 2170');
  assert.equal(f.code, 0);
  assert.equal(f.body, null, '2170 无 resp，只能 ack 空体');
  assert.equal(programIndexOf(p.id, 'alt-2'), 2);
});

test('2164 伤害榜：ArenaRankInfo 有可渲染行、myRank 命中自己', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-2164');
  const { ctx, frames } = makeCtx(p);
  h(2164)(null, ctx, 41);
  const f = frames.find((x) => x.id === 2164);
  assert.ok(f && f.code === 0);
  assert.ok(Array.isArray(f.body.arenaRankPlayer) && f.body.arenaRankPlayer.length >= 2);
  assert.ok(f.body.arenaRankPlayer.every((r) => typeof r.score === 'number' && typeof r.hurtString === 'string'));
  assert.equal(f.body.maxRank, 100);
  const self = f.body.arenaRankPlayer.find((r) => r.id === p.id);
  assert.ok(self, '自己必须出现在榜单里');
  assert.equal(f.body.myRank, self.rank);
});

test('2165 结算推送：closeTime 毫秒、damage/items 原样下发，并计入 2164 分数', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-2165');
  const { ctx, frames } = makeCtx(p);
  const ok = wywCombatPushSettle(ctx, p, 1234, [{ tempId: 'I9900001', uuid: 'u1', count: 1 }], 60000);
  assert.equal(ok, true);
  const f = frames.find((x) => x.id === 2165);
  assert.ok(f && f.code === 0);
  assert.equal(f.body.damage, 1234);
  assert.equal(f.body.closeTime, 60000, 'closeTime 是剩余毫秒（FubenReward5Dlg @1934 直接 startTimer）');
  assert.equal(f.body.items.length, 1);
  assert.equal(f.body.items[0].tempId, 'I9900001');

  frames.length = 0;
  h(2164)(null, ctx, 42);
  assert.equal(frames.find((x) => x.id === 2164).body.myScore, 1234, '2164 读 2165 记录的伤害');
});

test('2166 地图帧：closeTime 是毫秒且落在 30 分钟窗口内，hpRate=1（fwlkqx001 当波次号）', { skip: !HAS_DATA && 'no server/data' }, () => {
  mjReset();
  wywCombatReset();
  const p = player('p-wyw-2166');
  const { ctx, frames } = makeCtx(p);
  h(2166)(null, ctx, 51);
  const f = frames.find((x) => x.id === 2166);
  assert.ok(f && f.code === 0);
  assert.equal(f.body.hpRate, 1);
  assert.ok(Number.isInteger(f.body.closeTime));
  assert.ok(f.body.closeTime > 0 && f.body.closeTime <= 30 * 60 * 1000);
});
