// batch37：高等级域功能开放门禁（大秘境60/竞技场40+开服3天/神器45/合成50/圣铸50/坐骑30/天赋9+页签/团本40）
// 依据：client-hot-486/SysOpenManager.ts checkCfgCondition（type1 level>=openPars[0]、type2 再+开服天数）
//   + SystemOpenData.txt so_damijing/so_damijingshangdian=60、so_arena=2/40;3、so_artifact=45、so_hecheng=50、
//   so_shengzhu openPars=50（desc 写 60 为表内矛盾，checkCfgCondition 只读 openPars）、so_mountsystem=30、so_tianfu=9、so_teamfuben=40
//   + ZhanLuManager.isShengZhuOpen()（level>=60 || level>=55 && 选中角色有 60）为 RoleInfoView 页签第二层显隐；
//   + TalentOpenData openLv=[1,16,999] 页签线（190 方案 ascription 逐页硬拦）。
// 断言：未达级拒绝且不扣费不写档（router 门禁负码空体、不进 handler）；达级放行；大秘境 59 拒 60 放。
import './_env.mjs';
delete process.env.SYSOPEN_BYPASS; // batchXX 门禁专测：关旁路验真实拦截
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBagEquip } = HAS_DATA ? await import('../../server/src/modules/bag_equip/index.ts') : { registerBagEquip: () => {} };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { registerFubenRoom } = HAS_DATA ? await import('../../server/src/modules/fuben_room/index.ts') : { registerFubenRoom: () => {} };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { registerSkillTalent } = HAS_DATA ? await import('../../server/src/modules/skill_talent/index.ts') : { registerSkillTalent: () => {} };
const { registerCombatScene } = HAS_DATA ? await import('../../server/src/modules/combat_scene/index.ts') : { registerCombatScene: () => {} };
const { checkSysOpen, checkShengZhuOpen, sysOpenGateFor, talentOpenLvOf } = HAS_DATA ? await import('../../server/src/core/sysopen.ts') : {};

let saves = 0;
const _players = [];
const WORLD = {
  auction: [], players: _players, guilds: [], data: { players: _players, guilds: [] },
  byId: (id) => _players.find((p) => p.id === id) ?? null,
  byName: () => null,
  allPlayers: () => _players,
  listByAccount: (a) => _players.filter((p) => p.accountId === a),
  save: () => { saves += 1; },
  openServerTime: () => Date.now() - 30 * 864e5,
  auctionList: () => WORLD.auction,
};
const LIVE = new Set();
const { deps } = makeDeps({ world: WORLD, liveCtxs: LIVE, auctionAll: () => WORLD.auction, broadcastAuction: () => {} });
if (HAS_DATA) { registerBagEquip(deps); registerShop(deps); registerFubenRoom(deps); registerBlacksmith(deps); registerSkillTalent(deps); registerCombatScene(deps); }

const REAL_OST = WORLD.openServerTime;
function reset(extra = {}) {
  _players.length = 0; WORLD.auction = []; saves = 0; LIVE.clear();
  WORLD.openServerTime = REAL_OST;
  Object.assign(WORLD, extra);
}
function framesNeg(frames, id) { return frames.filter((f) => f.id === id && f.code < 0); }
function framesOk(frames, id) { return frames.filter((f) => f.id === id && f.code === 0); }

// ---- 纯判定口径 ----
test('SysOpen batch37：so_shengzhu 以 openPars=50 为准（desc 60 矛盾，checkCfgCondition 只认 pars）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 49 }), 'so_shengzhu'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 50 }), 'so_shengzhu'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_shengzhu'), true);
});
test('SysOpen batch37：圣铸页签第二层 isShengZhuOpen（60 或 55+选中角色有60）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkShengZhuOpen({ lv: 60, accountId: 'a' }, [{ lv: 1 }]), true);
  assert.equal(checkShengZhuOpen({ lv: 55, accountId: 'a' }, [{ lv: 60 }]), true);
  assert.equal(checkShengZhuOpen({ lv: 55, accountId: 'a' }, [{ lv: 55 }]), false);
  assert.equal(checkShengZhuOpen({ lv: 54, accountId: 'a' }, [{ lv: 60 }]), false);
});
test('SysOpen batch37：大秘境 59 拒 60 放边界', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 59 }), 'so_damijing'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_damijing'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 59 }), 'so_damijingshangdian'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_damijingshangdian'), true);
});
test('SysOpen batch37：竞技场 type2 40级+开服3天边界', { skip: !HAS_DATA && 'no server/data' }, () => {
  const now = Date.now();
  assert.equal(checkSysOpen(makePlayer({ lv: 40 }), 'so_arena', now - 2 * 864e5), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 40 }), 'so_arena', now - 3 * 864e5), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 39 }), 'so_arena', now - 3 * 864e5), false);
});
test('SysOpen batch37：TalentOpenData 页签 openLv（1/16/999）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(talentOpenLvOf(1, 1), 1);
  assert.equal(talentOpenLvOf(1, 3), 16);
  assert.equal(talentOpenLvOf(1, 2), 999);
  assert.ok([1,2,3].every((v) => talentOpenLvOf(v, 3) >= 1));
  assert.equal(talentOpenLvOf(1, 999), 0);
});

// ---- 大秘境 so_damijing=60（2100 HJZC 号不在本域，2053 投掷为通用战斗物件不挂） ----
for (const id of [781, 803, 790, 792, 798, 801, 802, 804, 805, 795]) {
  test(`大秘境 ${id}：59级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 59, money: 99999, gold: 99999 });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ str: 'f1001', it: 0, mapId: 'f1001' }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应回负码, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('大秘境 798/801：60级边界放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 60 });
  _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(798)({ str: 'f1001' }, ctx, 7);
  assert.ok(framesOk(frames, 798).length >= 1, JSON.stringify(frames));
  reset();
  const p60 = makePlayer({ lv: 60 }); _players.push(p60);
  const c2 = makeCtx(p60); LIVE.add(c2.ctx);
  resolveHandler(801)({}, c2.ctx, 7);
  assert.ok(framesOk(c2.frames, 801).length >= 1, JSON.stringify(c2.frames));
});
test('大秘境商店 226：59级大秘境子类型拒绝、60级放行（团本子类型仍由 so_teamfuben 40 管）', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p59 = makePlayer({ lv: 59, id: 'dmj59' }); _players.push(p59);
  const a = makeCtx(p59); LIVE.add(a.ctx);
  resolveHandler(226)({ it1: 2, it2: 1 }, a.ctx, 7);
  assert.ok(framesNeg(a.frames, 226).length >= 1, JSON.stringify(a.frames));
  reset();
  const p60 = makePlayer({ lv: 60, id: 'dmj60' }); _players.push(p60);
  const b = makeCtx(p60); LIVE.add(b.ctx);
  resolveHandler(226)({ it1: 2, it2: 1 }, b.ctx, 7);
  assert.ok(framesOk(b.frames, 226).length >= 1, JSON.stringify(b.frames));
});

// ---- 竞技场 so_arena type2（本服 631-645 子集；跨服 961-975+971 冻结不挂，645 伙伴方案走通关后） ----
test('竞技场门禁：未达开服天数拒绝', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset({ openServerTime: () => Date.now() - 2 * 864e5 });
  const p = makePlayer({ lv: 40 }); _players.push(p);
  const { ctx, frames } = makeCtx(p, { world: WORLD }); LIVE.add(ctx);
  resolveHandler(631)({}, ctx, 7);
  assert.ok(framesNeg(frames, 631).length >= 1, JSON.stringify(frames));
});
for (const id of [631, 632, 633, 634, 636, 637, 639, 640, 641, 642, 643, 644, 635, 638]) {
  test(`竞技场 ${id}：39级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 39, gold: 99999, money: 99999 });
    _players.push(p); const foe = makePlayer({ id: 'foe1', name: '对手', lv: 39 }); _players.push(foe);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    const payload = id === 635 ? { str1: 'foe1' } : id === 638 ? { str: 'log1' } : id === 641 ? { it: 1 } : id === 642 ? { str: 'log1' } : {};
    h(payload, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('竞技场 633：40级+开服3天报名放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 40 }); _players.push(p);
  const { ctx, frames } = makeCtx(p, { world: WORLD }); LIVE.add(ctx);
  resolveHandler(633)({}, ctx, 7);
  // 放行到 handler：报名态已写（pvpStore 落盘/内存态），且 640/643 已推 ⇒ 非门禁拦截
  assert.ok(saves > 0, '633 放行应落盘, got='+JSON.stringify(frames));
});

// ---- 神器 so_artifact=45（2071-2089 全族；2074 器灵合成已有材料校验，门禁在其前） ----
for (const id of [2071, 2072, 2073, 2074, 2075, 2077, 2078, 2079, 2080, 2081, 2085, 2086, 2087, 2088, 2089]) {
  test(`神器 ${id}：44级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 44, money: 99999, gold: 99999, items: [{ tempId: 'I0030044', count: 99, uuid: 'sq1', bag: 4, slot: 0 }] });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ strValue: 'hl_001001', strValue2: '1', intValue: 1, str: 'hl_001001' }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('神器 2071：45级放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 45 }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(2071)({}, ctx, 7);
  assert.ok(framesOk(frames, 2071).length >= 1, JSON.stringify(frames));
});

// ---- 合成 so_hecheng=50（1054） ----
test('合成 1054：49级拒绝不扣费', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 49, money: 999999, gold: 99999, items: [{ tempId: 'I0030035', count: 999, uuid: 'hc1', bag: 4, slot: 0 }] });
  _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(1054)({ intValue: 1, strValue: 'I0030001' }, ctx, 7);
  assert.ok(framesNeg(frames, 1054).length >= 1, JSON.stringify(frames));
  assert.equal(saves, 0); assert.equal(p.money, 999999);
});
test('合成 so_hecheng：50级单判定放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 50 }), 'so_hecheng'), true);
});

// ---- 圣铸 so_shengzhu=50（1261-1272 战录/圣铸族；2071 神器族已在 so_artifact=45 单列） ----
for (const id of [1261, 1262, 1263, 1264, 1265, 1267, 1268, 1269, 1271, 1272]) {
  test(`圣铸 ${id}：49级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 49, money: 99999, gold: 99999 });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ strValue: '1', intValue: 0, intValue2: 0, str: '1' }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('圣铸 1261：50级放行到业务层', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 50 }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(1261)({}, ctx, 7);
  assert.ok(framesOk(frames, 1261).length >= 1, JSON.stringify(frames));
});

// ---- 坐骑 so_mountsystem=30（681升级+682/683/684/685/686/687/688 全族；681 另有 trainingLevel 行级保留） ----
for (const id of [681, 682, 683, 684, 685, 686, 687, 688]) {
  test(`坐骑 ${id}：29级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 29, money: 999999, gold: 99999, mounts: ['5000001'], items: [{ tempId: 'I0030023', count: 99, uuid: 'mt1', bag: 4, slot: 0 }] });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ str: '5000001', strValue: '5000001', intValue: 1 }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('坐骑 682：30级放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 30, mounts: [] }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(682)({ it: 0 }, ctx, 7);
  assert.ok(framesOk(frames, 682).length >= 1, JSON.stringify(frames));
});

// ---- 天赋 so_tianfu=9 + TalentOpenData 页签（190/191/192 硬拒绝；182 升级行级 roleLv 保留不挂） ----
for (const id of [190, 191, 192]) {
  test(`天赋 ${id}：8级拒绝不写档不回显成功`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 8, vocation: 1, money: 99999, talents: {} });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    const payload = id === 190 ? { it: 1 } : id === 191 ? { strValue: '1000', intValue: 0 } : { it1: 1, it2: 0 };
    h(payload, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应负码拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('天赋 190 页签：9级切未开页签(需16)硬拒绝不落库', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 9, vocation: 2, talents: {} });
  _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  const open = talentOpenLvOf(2, 1);
  const lockedAsc = [1, 2, 3].find((a) => talentOpenLvOf(2, a) > 9);
  void open;
  resolveHandler(190)({ it: lockedAsc }, ctx, 7);
  assert.ok(framesNeg(frames, 190).length >= 1, JSON.stringify(frames));
  assert.notEqual(p.talentIndex, lockedAsc); assert.equal(saves, 0);
});
test('天赋 190：9级切已开页签放行落库', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 16, vocation: 2, talents: {} });
  _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  const firstAsc = [1, 2, 3].find((a) => talentOpenLvOf(2, a) <= 16) ?? 1;
  resolveHandler(190)({ it: firstAsc }, ctx, 7);
  assert.ok(framesOk(frames, 190).length >= 1, JSON.stringify(frames));
  assert.equal(p.talentIndex, firstAsc);
});

// ---- 团本 so_teamfuben=40（建房702/匹配710入口+团本活动1201-1216；跨服冻结部分只加门禁） ----
test('团本 702：39级建房拒绝不建房', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 39, mapId: 'T_f1001' }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(702)({ mapId: 'T_f1001' }, ctx, 7);
  assert.ok(framesNeg(frames, 702).length >= 1, JSON.stringify(frames));
  assert.equal(saves, 0);
});
test('团本 702：60级建房放行（T图 checkLv=40/60 行级另拦，40 边界见上）', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 60, mapId: 'T_f1007', fubenClears: {} }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(702)({ mapId: 'T_f1007' }, ctx, 7);
  assert.ok(framesOk(frames, 702).length >= 1, JSON.stringify(frames));
});
test('团本 710：40级匹配放行（type=1取消分支不被门禁误拦）', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 40, mapId: 'T_f1001' }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(710)({ type: 1, mapId: 'T_f1001' }, ctx, 7);
  assert.ok(framesOk(frames, 710).length >= 1, JSON.stringify(frames));
});
for (const id of [1201, 1202, 1203, 1205, 1206, 1207, 1208, 1209, 1210, 1211, 1212, 1213, 1215, 1216]) {
  test(`团本活动 ${id}：39级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 39, money: 99999, gold: 99999, items: [{ tempId: '11006', count: 99, uuid: 'tb1', bag: 4, slot: 0 }] });
    _players.push(p);
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ strValue: '1', intValue: 1, it: 1, it1: 1, it2: 1, str: '1' }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('团本活动 1201：40级放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 40 }); _players.push(p);
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(1201)({}, ctx, 7);
  assert.ok(framesOk(frames, 1201).length >= 1, JSON.stringify(frames));
});

// ---- 注册表与 60 级老号 ----
test('SysOpenGate batch37 映射注册表', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(sysOpenGateFor(798), 'so_damijing');
  assert.equal(sysOpenGateFor(631), 'so_arena');
  assert.equal(sysOpenGateFor(2071), 'so_artifact');
  assert.equal(sysOpenGateFor(1054), 'so_hecheng');
  assert.equal(sysOpenGateFor(1261), 'so_shengzhu');
  assert.equal(sysOpenGateFor(682), 'so_mountsystem');
  assert.equal(sysOpenGateFor(190), 'so_tianfu');
  assert.equal(sysOpenGateFor(702), 'so_teamfuben');
  assert.equal(sysOpenGateFor(226), undefined);
  assert.equal(sysOpenGateFor(645), undefined);
  assert.equal(sysOpenGateFor(961), undefined);
  assert.equal(sysOpenGateFor(793), undefined);
});
test('老号60级：高等级域门禁全放行（arena 开服3天后）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ lv: 60 });
  assert.equal(checkSysOpen(p, 'so_damijing'), true);
  assert.equal(checkSysOpen(p, 'so_arena', Date.now() - 30 * 864e5), true);
  assert.equal(checkSysOpen(p, 'so_artifact'), true);
  assert.equal(checkSysOpen(p, 'so_hecheng'), true);
  assert.equal(checkSysOpen(p, 'so_shengzhu'), true);
  assert.equal(checkSysOpen(p, 'so_mountsystem'), true);
  assert.equal(checkSysOpen(p, 'so_tianfu'), true);
  assert.equal(checkSysOpen(p, 'so_teamfuben'), true);
});
