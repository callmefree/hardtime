// batch38: low-level + activity window + type9 gates (matrix 119 tail)
import './_env.mjs';
delete process.env.SYSOPEN_BYPASS; // batchXX 门禁专测：关旁路验真实拦截
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { registerWyweve } = HAS_DATA ? await import('../../server/src/modules/activity/wyweve.ts') : { registerWyweve: () => {} };
const { registerTask } = HAS_DATA ? await import('../../server/src/modules/task/index.ts') : { registerTask: () => {} };
const { registerSocial } = HAS_DATA ? await import('../../server/src/modules/social/index.ts') : { registerSocial: () => {} };
const { registerMisc } = HAS_DATA ? await import('../../server/src/modules/misc/index.ts') : { registerMisc: () => {} };
const { registerSkillTalent } = HAS_DATA ? await import('../../server/src/modules/skill_talent/index.ts') : { registerSkillTalent: () => {} };
const { registerCombatScene } = HAS_DATA ? await import('../../server/src/modules/combat_scene/index.ts') : { registerCombatScene: () => {} };
const { registerFubenRoom } = HAS_DATA ? await import('../../server/src/modules/fuben_room/index.ts') : { registerFubenRoom: () => {} };
const { registerRechargeGift } = HAS_DATA ? await import('../../server/src/modules/recharge_gift/index.ts') : { registerRechargeGift: () => {} };
const { registerGuildHandlers } = HAS_DATA ? await import('../../server/src/modules/guild/index.ts') : { registerGuildHandlers: () => {} };
const { registerGm } = HAS_DATA ? await import('../../server/src/modules/gm/index.ts') : { registerGm: () => {} };
const { registerBagEquip } = HAS_DATA ? await import('../../server/src/modules/bag_equip/index.ts') : { registerBagEquip: () => {} };
const { checkSysOpen, sysOpenGateFor, checkActWindow } = HAS_DATA ? await import('../../server/src/core/sysopen.ts') : {};

let saves = 0;
const _players = [];
const WORLD = {
  auction: [], players: _players, guilds: [], data: { players: _players, guilds: [], embassy: {} },
  embassy: () => (WORLD.data.embassy ??= {}),
  byId: (id) => _players.find((p) => p.id === id) ?? null,
  byName: () => null,
  allPlayers: () => _players,
  listByAccount: (a) => _players.filter((p) => p.accountId === a),
  save: () => { saves += 1; },
  openServerTime: () => Date.now() - 30 * 864e5,
  auctionList: () => WORLD.auction,
};
const LIVE = new Set();
const depsPack = makeDeps({
  world: WORLD, liveCtxs: LIVE, auctionAll: () => WORLD.auction, broadcastAuction: () => {}, auctionBroadcast: () => {},
  // batch39：handler 52 依赖在 registerBlacksmith 时按值注入，须在 register 前提供；pushAttrs 真回 S2C_11。
  pushAttrs: (c, pid, attrs, code = 0) => c.send(11, { playerId: pid, attrs }, code, 0),
  bagItemInfoOf: (it, bag, slot) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot }),
  equipLvOf: () => 0,
});
const deps = depsPack.deps;
if (HAS_DATA) {
  registerShop(deps); registerBlacksmith(deps); registerActivity(deps);
  registerTask(deps); registerSocial(deps); registerMisc(deps); registerSkillTalent(deps);
  registerCombatScene(deps); registerFubenRoom(deps); registerRechargeGift(deps); registerGuildHandlers(deps); registerGm(deps); registerBagEquip(deps);
}
function reset(extra) {
  _players.length = 0; WORLD.auction = []; saves = 0; LIVE.clear(); WORLD.data.embassy = {};
  WORLD.openServerTime = () => Date.now() - 30 * 864e5;
  if (extra) Object.assign(WORLD, extra);
}
function framesNeg(frames, id) { return frames.filter((f) => f.id === id && f.code < 0); }
function framesOk(frames, id) { return frames.filter((f) => f.id === id && f.code === 0); }
function deny(id, lv, world) {
  test('deny ' + id + ' lv=' + lv, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset(world);
    const p = makePlayer({ lv: lv, money: 999999, gold: 99999, vocation: 1, items: [{ tempId: 'I0030023', count: 99, uuid: 'b38u1', bag: 4, slot: 0 }] });
    _players.push(p);
    const extra = world ? { world: WORLD } : {};
    const made = makeCtx(p, extra); LIVE.add(made.ctx);
    const h = resolveHandler(id);
    assert.ok(h, 'handler ' + id + ' registered');
    h({ str: '1', strValue: '1', intValue: 1, it: 1, it1: 1, it2: 1, mapId: 'f1001' }, made.ctx, 7);
    assert.ok(framesNeg(made.frames, id).length >= 1, id + ' should deny, got=' + JSON.stringify(made.frames));
    assert.equal(saves, 0, id + ' deny must not save');
  });
}

test('type3 pure check', { skip: !HAS_DATA && 'no server/data' }, () => {
  const win = 1793462400 * 1000 + 3600e3;
  assert.equal(checkSysOpen(makePlayer({ lv: 4 }), 'so_banzhounianhuodong', undefined, win), false);
  assert.equal(checkActWindow('so_banzhounianhuodong', makePlayer({ lv: 5 }), win), true);
  assert.equal(checkActWindow('so_banzhounianhuodong', makePlayer({ lv: 60 }), win), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 5 }), 'so_banzhounianhuodong', undefined, 1000), false);
});
test('type9 pure check', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 0 }), 'so_xingtu'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 1 }), 'so_xingtu'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 19 }), 'so_anyingzhizhan'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 20 }), 'so_anyingzhizhan'), true);
});
test('act window pure check', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof checkActWindow, 'function');
  assert.equal(checkActWindow('so_banzhounianhuodong', makePlayer({ lv: 5 }), Date.now()), false);
  assert.equal(checkActWindow('so_banzhounianhuodong', makePlayer({ lv: 5 }), 1793462400 * 1000 + 3600e3), true);
});
for (const id of [481, 482, 483]) deny(id, 4);
for (const id of [471, 472]) deny(id, 4);
for (const id of [59, 60, 66]) deny(id, 4);
deny(1942, 4);
deny(224, 4);
deny(571, 6);
for (const id of [403, 404, 409, 410]) deny(id, 6);
for (const id of [1071, 1073, 1074, 1075]) deny(id, 6);
for (const id of [54, 61, 62, 63, 64, 67, 68, 69]) deny(id, 9);
// batch39：51/52/58 是装备面板协议，不再挂 so_blacksmith；改由下方 lv5 C2S_52 bad-sample 覆盖
for (const id of [493, 500]) deny(id, 9);
for (const id of [424, 425]) deny(id, 9);
// 422 双用途：TH 前缀日常领取才受 so_meirirenwu=10 门禁；非 TH 主线提交放行（router is422MainTask）。
test('422 TH daily deny lv9', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset(); const p = makePlayer({ lv: 9 }); _players.push(p);
  const made = makeCtx(p); LIVE.add(made.ctx);
  resolveHandler(422)({ str: 'TH1001' }, made.ctx, 7);
  assert.ok(framesNeg(made.frames, 422).length >= 1, JSON.stringify(made.frames)); assert.equal(saves, 0);
});
for (const id of [451, 452, 453, 455]) deny(id, 9);
deny(1369, 9); deny(1367, 9); deny(1361, 9);
for (const id of [931, 932]) deny(id, 9);
for (const id of [1061, 1063]) deny(id, 14);
for (const id of [501, 502, 503]) deny(id, 15);
for (const id of [1601, 1603, 1604, 1605, 1606]) deny(id, 19);
deny(651, 5, { openServerTime: () => Date.now() - 7 * 864e5 });
deny(652, 4);
for (const id of [426, 427]) deny(id, 34);
for (const id of [941, 943, 944, 945, 949, 950, 951]) deny(id, 34);
deny(761, 39);
for (const id of [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1009, 1010]) deny(id, 39);
for (const id of [566, 567]) deny(id, 39);
deny(1772, 39);
for (const id of [2091, 2105]) deny(id, 44);
for (const id of [1901, 1902, 1903, 1905, 1906, 1907, 1909, 1910, 1911, 1912, 1913, 1914, 1915, 1916, 1917, 1918, 1920, 1921, 1922, 1923, 1924]) deny(id, 24);
for (const id of [1831, 1832, 1834, 1835, 1836, 1837, 1838, 1839, 1840, 1841, 1842, 1843]) deny(id, 24);
for (const id of [1561, 1562, 1563, 1564, 1567, 1568, 1569, 1570]) deny(id, 24);
for (const id of [1076, 1077, 1078, 1080]) deny(id, 29);
for (const id of [1293, 1294, 1295, 1296, 1297, 1298, 1299, 1301, 1302, 1304]) deny(id, 59);
for (const id of [1141, 1143, 1145, 1146, 1147, 1148, 1151, 1152, 1153, 1154, 1155, 1156, 1161, 1191, 1192, 1193]) deny(id, 59);

for (const id of [1591, 1592, 1593, 1594]) {
  test('type9 xingtu deny ' + id, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset(); const p = makePlayer({ lv: 60, tbcLv: 0 }); _players.push(p);
    const made = makeCtx(p); LIVE.add(made.ctx);
    resolveHandler(id)({ str: '1', strValue: '1', intValue: 1, it: 1 }, made.ctx, 7);
    assert.ok(framesNeg(made.frames, id).length >= 1, JSON.stringify(made.frames)); assert.equal(saves, 0);
  });
}
for (const id of [1651, 1652, 1653, 1654, 1655, 1656, 1657, 1658, 1659]) {
  test('type9 lunzhi deny ' + id, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset(); const p = makePlayer({ lv: 60, tbcLv: 0 }); _players.push(p);
    const made = makeCtx(p); LIVE.add(made.ctx);
    resolveHandler(id)({ str: '1', strValue: '1', intValue: 1, it: 1 }, made.ctx, 7);
    assert.ok(framesNeg(made.frames, id).length >= 1, JSON.stringify(made.frames)); assert.equal(saves, 0);
  });
}
for (const id of [1782, 1784, 1787, 1793, 1794]) {
  test('type9 anying deny ' + id, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset(); const p = makePlayer({ lv: 60, tbcLv: 19 }); _players.push(p);
    const made = makeCtx(p); LIVE.add(made.ctx);
    resolveHandler(id)({ str: '1', strValue: '1', intValue: 1, it: 1 }, made.ctx, 7);
    assert.ok(framesNeg(made.frames, id).length >= 1, JSON.stringify(made.frames)); assert.equal(saves, 0);
  });
}

for (const id of [1312, 1314, 1316, 1318, 1432, 1437, 1439, 1482, 1486, 1489, 1493, 1682, 1684, 1690, 1704, 1705, 1754, 1755, 1461, 1726, 1282, 1284, 1287, 732, 743, 744, 917, 921, 922, 924, 902, 907, 908, 673, 676, 2152, 2154, 2159, 2163]) {
  test('act window deny ' + id, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 60, money: 999999, gold: 99999 }); _players.push(p);
    const made = makeCtx(p); LIVE.add(made.ctx);
    const h = resolveHandler(id);
    assert.ok(h, 'handler ' + id + ' registered');
    h({ str: '1', strValue: '1', intValue: 1, it: 1, it1: 1, it2: 0, it3: 0 }, made.ctx, 7);
    assert.ok(framesNeg(made.frames, id).length >= 1, id + ' window-out should deny, got=' + JSON.stringify(made.frames));
    assert.equal(saves, 0, id + ' deny must not save');
  });
}

test('allow 481 lv5 reaches handler', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset(); const p = makePlayer({ lv: 5 }); _players.push(p);
  const made = makeCtx(p); LIVE.add(made.ctx);
  resolveHandler(481)({}, made.ctx, 7); assert.ok(made.frames.length >= 1, JSON.stringify(made.frames));
});
test('lv60 batch38 pure checks pass', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 60, tbcLv: 99 });
  const list = ['so_dashiguan','so_dianjin','so_fenjie','so_qiriqiandao','so_shengwang','so_bonfire','so_tuoguan','so_xunlianying','so_blacksmith','so_qiandao','so_meirirenwu','so_chuanjiabao','so_libao','so_zhiyezhanling','so_daoshi','so_huozhan','so_shikongshalou','so_zhanling','so_huanjing','so_chuanjiabaogift','so_guyongbing','so_yxshenghen','so_zhushou','so_huijinzhanchang','so_kaorou','so_worldboss','so_ztchuancheng','so_muzhuang','so_magicbox','so_moxizhanchang','so_huijinzhanchang','so_xingtu','so_tbclunzhihuodong','so_anyingzhizhan'];
  for (const so of list) assert.equal(checkSysOpen(p, so), true, so);
  assert.equal(checkSysOpen(p, 'so_lunzhihuodong', Date.now() - 30 * 864e5), true);
});
test('gate mapping spot checks', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(sysOpenGateFor(481), 'so_dashiguan');
  assert.equal(sysOpenGateFor(472), 'so_dianjin');
  assert.equal(sysOpenGateFor(59), 'so_fenjie');
  assert.equal(sysOpenGateFor(1942), 'so_qiriqiandao');
  assert.equal(sysOpenGateFor(571), 'so_bonfire');
  assert.equal(sysOpenGateFor(51), undefined);
  assert.equal(sysOpenGateFor(52), undefined);
  assert.equal(sysOpenGateFor(58), undefined);
  assert.equal(sysOpenGateFor(54), 'so_blacksmith');
  assert.equal(sysOpenGateFor(61), 'so_blacksmith');
  assert.equal(sysOpenGateFor(500), 'so_libao');
  assert.equal(sysOpenGateFor(1601), 'so_shikongshalou');
  assert.equal(sysOpenGateFor(1591), 'so_xingtu');
  assert.equal(sysOpenGateFor(1782), 'so_anyingzhizhan');
});

// 天灾入侵窗当前 LIVE（1795449600..1797350399）：断言窗内放行到业务层 + 未达级拒绝
test('tianzai window live: 2152 lv60 reaches handler', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset(); const p = makePlayer({ lv: 60 }); _players.push(p);
  const made = makeCtx(p); LIVE.add(made.ctx);
  resolveHandler(2152)({ strValue: '1', intValue: 0 }, made.ctx, 7);
  assert.ok(made.frames.length >= 1, JSON.stringify(made.frames));
});
test('tianzai window live: 2152 lv4 denied by level', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset(); const p = makePlayer({ lv: 4 }); _players.push(p);
  const made = makeCtx(p); LIVE.add(made.ctx);
  resolveHandler(2152)({ strValue: '1', intValue: 0 }, made.ctx, 7);
  assert.ok(framesNeg(made.frames, 2152).length >= 1, JSON.stringify(made.frames)); assert.equal(saves, 0);
});
test('pure checkActWindow: tianzai window boundaries', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkActWindow('so_tianzairuqin', makePlayer({ lv: 5 }), 1795449600 * 1000), true);
  assert.equal(checkActWindow('so_tianzairuqin', makePlayer({ lv: 5 }), 1000), false);
  assert.equal(checkActWindow('so_tianzairuqin', makePlayer({ lv: 4 }), 1795449600 * 1000), false);
});

// batch39 bad-sample：lv5 玩家 C2S_52（穿装备）不被 SYSOPEN 门禁拒，能到 handler 并回 S2C_10/S2C_11。
test("batch39 lv5 C2S_52 reaches handler (no so_blacksmith deny)", { skip: !HAS_DATA && "no server/data" }, () => {
  reset();
  const p = makePlayer({ lv: 5, equipUse: 2, items: [{ uuid: "b39-eq", tempId: "F01000026", count: 1, bag: 4, slot: 2 }] });
  _players.push(p);
  const made = makeCtx(p); LIVE.add(made.ctx);
  const h = resolveHandler(52);
  assert.ok(h, "handler 52 registered");
  h({ uuid: "b39-eq", currIndexX: 4, currIndexY: 2, tarIndexX: 3, tarIndexY: 9 }, made.ctx, 7);
  assert.equal(framesNeg(made.frames, 52).length, 0, "C2S_52 lv5 must not be gated: " + JSON.stringify(made.frames));
  assert.ok(framesOk(made.frames, 10).length >= 1, "must reply S2C_10: " + JSON.stringify(made.frames));
  assert.ok(framesOk(made.frames, 11).length >= 1, "must reply S2C_11: " + JSON.stringify(made.frames));
  const it = p.items.find((x) => x.uuid === "b39-eq");
  assert.equal(it.bag, 2, "equip lands in current equip page 2");
  assert.equal(it.slot, 9, "tarIndexY=9 respected");
  assert.ok(saves >= 1, "save called");
});
