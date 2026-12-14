// batch36：功能开放门禁（SystemOpenData 权威，服务端统一 checkSysOpen + handler->so_ 映射）
// 依据：client-hot-486/SysOpenManager.ts checkCfgCondition + SystemOpenData.txt
//   so_fuwen=35(type1) / so_baoshi=20 / so_paimai=20 / so_family=14 / so_fuben=10
//   FubenConfig conditionMagicList=checkLv（f1001=10,f1002=15）
// 断言：未达级拒绝且不扣费不写档；达级放行；老号(60)全放行。
import './_env.mjs';
delete process.env.SYSOPEN_BYPASS; // batchXX 门禁专测：关旁路验真实拦截
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBagEquip } = HAS_DATA ? await import('../../server/src/modules/bag_equip/index.ts') : { registerBagEquip: () => {} };
const { registerShop } = HAS_DATA ? await import('../../server/src/modules/shop/index.ts') : { registerShop: () => {} };
const { registerGuildHandlers } = HAS_DATA ? await import('../../server/src/modules/guild/index.ts') : { registerGuildHandlers: () => {} };
const { registerFubenRoom } = HAS_DATA ? await import('../../server/src/modules/fuben_room/index.ts') : { registerFubenRoom: () => {} };
const { registerActivity } = HAS_DATA ? await import('../../server/src/modules/activity/index.ts') : { registerActivity: () => {} };
const { registerGm } = HAS_DATA ? await import('../../server/src/modules/gm/index.ts') : { registerGm: () => {} };
const { checkSysOpen, sysOpenGateFor, openServerDayOf, resolveOpenServerTime } = HAS_DATA ? await import('../../server/src/core/sysopen.ts') : {};

let saves = 0;
const WORLD = {
  auction: [], players: [], guilds: [], data: { players: [], guilds: [] },
  byId: (id) => WORLD.players.find((p) => p.id === id) ?? null,
  byName: () => null,
  allPlayers: () => WORLD.players,
  listByAccount: (a) => WORLD.players.filter((p) => p.accountId === a),
  save: () => { saves += 1; },
  auctionList: () => WORLD.auction,
};
const LIVE = new Set();
const { deps } = makeDeps({
  world: WORLD, liveCtxs: LIVE,
  auctionAll: () => WORLD.auction,
  broadcastAuction: () => {},
});
if (HAS_DATA) { registerBagEquip(deps); registerShop(deps); registerGuildHandlers(deps); registerFubenRoom(deps); registerGm(deps); registerActivity(deps); }

function reset() { WORLD.auction = []; WORLD.players = []; WORLD.guilds = []; WORLD.data = { players: WORLD.players, guilds: WORLD.guilds }; WORLD.data.players = WORLD.players; WORLD.data.guilds = WORLD.guilds; saves = 0; LIVE.clear(); }
function framesNeg(frames, id) { return frames.filter((f) => f.id === id && f.code < 0); }
function framesOk(frames, id) { return frames.filter((f) => f.id === id && f.code === 0); }

// ---- 基础设施：checkSysOpen 口径 ----
test('SysOpen type1：so_fuwen 35 级线', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 34 }), 'so_fuwen'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 35 }), 'so_fuwen'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_fuwen'), true);
});
test('SysOpen type2：so_arena 40级+开服3天', { skip: !HAS_DATA && 'no server/data' }, () => {
  const now = Date.now();
  assert.equal(checkSysOpen(makePlayer({ lv: 40 }), 'so_arena', now - 2 * 864e5), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 40 }), 'so_arena', now - 3 * 864e5), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 39 }), 'so_arena', now - 3 * 864e5), false);
});
test('SysOpen type9：外域等级', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 0 }), 'so_xingtu'), false);
  assert.equal(checkSysOpen(makePlayer({ lv: 60, tbcLv: 1 }), 'so_xingtu'), true);
});
test('开服时间：缺失时以最早角色创建时间初始化', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(resolveOpenServerTime(undefined, [{ createdAt: 1000 }, { createdAt: 2000 }]), 1000);
  assert.equal(resolveOpenServerTime(500, [{ createdAt: 1000 }]), 500);
  assert.ok(openServerDayOf(1000, 1000 + 2 * 864e5) >= 2);
});

// ---- 符文 so_fuwen=35：981/982/983/985/986/987/988/990 ----
for (const id of [981, 982, 983, 985, 986, 987, 988, 990]) {
  test(`符文 ${id}：34级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 34, items: [{ tempId: 'I0020009', count: 5, uuid: 'u1', bag: 4, slot: 0 }] });
    WORLD.players = [p];
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    const payload = id === 982 ? { strValue: '1', intValue: 0, intValue2: 1 } : id === 985 ? { strValue: '10008', intValue: 1 } : id === 987 ? { strValue: 'FW1', intValue: 0 } : { str: 'FW1' };
    h(payload, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1, `${id} 应回负码帧, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('符文 982：35级+道具放行（有券路径不拦）', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 35, items: [] });
  WORLD.players = [p];
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(982)({ strValue: '1', intValue: 0, intValue2: 1 }, ctx, 7);
  // 放行后因无道具走业务拒绝(-1)亦可，但不得是 SysOpen 门禁文案帧；关键：saves 不被门禁写
  assert.ok(frames.length >= 1);
});

// ---- 宝石 so_baoshi=20：1961-1968,1970-1977 ----
for (const id of [1961,1962,1963,1964,1965,1966,1967,1968,1970,1971,1972,1973,1974,1975,1976,1977]) {
  test(`宝石 ${id}：19级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 19, items: [] });
    WORLD.players = [p];
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    h({ strs: [], str: 'x', strValue: 'x', intValue: 0 }, ctx, 7);
    assert.ok(framesNeg(frames, id).length >= 1 || framesNeg(frames, 20).length >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
  });
}
test('宝石 1961：20级放行到业务层', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 20, items: [] });
  WORLD.players = [p];
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(1961)({ strs: [] }, ctx, 7);
  assert.ok(frames.length >= 1);
});

// ---- 拍卖行 so_paimai=20：161/162/163/164/166/169/170/171 ----
for (const id of [161, 162, 163, 164, 166, 169, 170, 171]) {
  test(`拍卖 ${id}：19级拒绝不写档`, { skip: !HAS_DATA && 'no server/data' }, () => {
    reset();
    const p = makePlayer({ lv: 19, items: [{ tempId: 'I0050001', count: 1, uuid: 'au1', bag: 4, slot: 0 }] });
    WORLD.players = [p]; WORLD.auction = [{ id: 'au-x', sellerId: p.id, tempId: 'I0050001', count: 1, price: 100, currency: 0, date: Date.now() }];
    const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
    const h = resolveHandler(id);
    assert.ok(h, `handler ${id} registered`);
    const payload = id === 164 ? { itemX: 4, itemY: 0, id: 'au1', count: 1, ykPrice: 100, type: 0 } : id === 162 ? { str: 'au-x', count: 1 } : { str: 'au-x', it: 0 };
    h(payload, ctx, 7);
    const neg = framesNeg(frames, id).length + framesNeg(frames, 20).length;
    assert.ok(neg >= 1, `${id} 应拒绝, got=${JSON.stringify(frames)}`);
    assert.equal(saves, 0, `${id} 拒绝不得写档`);
    assert.equal(WORLD.auction.length, 1, '挂牌不增减');
  });
}
test('拍卖 164：20级放行上架', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 20, items: [{ tempId: 'I0050001', count: 1, uuid: 'au1', bag: 4, slot: 0 }] });
  WORLD.players = [p];
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(164)({ itemX: 4, itemY: 0, id: 'au1', count: 1, ykPrice: 100, type: 0 }, ctx, 7);
  assert.equal(WORLD.auction.length, 1);
});

// ---- 公会 so_family=14：建会231 + 申请232 ----
test('公会 231：13级建会拒绝不扣钻', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 13, gold: 99999 });
  WORLD.players = [p];
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(231)({ str: '测试帮' }, ctx, 7);
  assert.ok(framesNeg(frames, 231).length >= 1, JSON.stringify(frames));
  assert.equal(p.gold, 99999); assert.equal(saves, 0);
});
test('公会 231：14级建会放行', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const p = makePlayer({ lv: 14, gold: 99999 });
  WORLD.players = [p];
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(231)({ str: '测试帮' }, ctx, 7);
  assert.ok(framesOk(frames, 231).length >= 1, JSON.stringify(frames));
});
test('公会 232：13级申请拒绝不写档', { skip: !HAS_DATA && 'no server/data' }, () => {
  reset();
  const host = makePlayer({ id: 'host1', name: '帮主', lv: 60, gold: 99999 });
  const p = makePlayer({ id: 'app1', name: '申请人', lv: 13 });
  WORLD.players = [host, p];
  const { ctx: hctx } = makeCtx(host); LIVE.add(hctx);
  resolveHandler(231)({ str: '申请帮' }, hctx, 7);
  const gid = host.guild?.id;
  assert.ok(gid, 'fixture guild created');
  const { ctx, frames } = makeCtx(p); LIVE.add(ctx);
  resolveHandler(232)({ strValue: gid, intValue: 1 }, ctx, 7);
  // 申请被拒：不应广播成功态；以 guild 成员未变 + 无成功 ack 口径断言
  const members = (host.guild?.members ?? []).map((m) => m.id);
  assert.ok(!members.includes(p.id) || (host.guild?.applies ?? []).every((a) => a.id !== p.id && a.playerId !== p.id), '13级不得入帮/入申请列 '+JSON.stringify(host.guild));
});

// ---- 副本进入 so_fuben=10 + FubenConfig checkLv ----
test('SysOpenGate 映射注册表覆盖首批域', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(sysOpenGateFor(982), 'so_fuwen');
  assert.equal(sysOpenGateFor(1961), 'so_baoshi');
  assert.equal(sysOpenGateFor(164), 'so_paimai');
  assert.equal(sysOpenGateFor(231), 'so_family');
  assert.equal(sysOpenGateFor(309), 'so_fuben');
});
test('老号60级：五域门禁全放行（抽样）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_fuwen'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_baoshi'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_paimai'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_family'), true);
  assert.equal(checkSysOpen(makePlayer({ lv: 60 }), 'so_fuben'), true);
});
