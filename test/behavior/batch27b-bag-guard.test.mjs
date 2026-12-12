// Batch 27B (BG-001/BG-002)：背包数字/穿戴输入校验收口。
//
// BG-001: C2S_6 count 非数字 -> Number()=NaN -> Math.max(1,NaN)=NaN -> it.count-=NaN 落盘 null。
//   客户端证据 client-hot-486/ItemManager.ts sendUseItem {tid,count:e,uuid,indexNum}；proto UseItemReq count=uint32。
// BG-002: C2S_52 非装备 uuid 仍写已穿页 (bag=2/3)。客户端 putOnEquip {uuid,currIndexX/Y,tarIndexX/Y}，uuid=要穿的装备。
// 同类: C2S_164 AuctionShelvesReq count/ykPrice 直进存档 (proto int32 count/ykPrice)，同形 NaN 面。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';
const load = HAS_DATA ? await (async () => {
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const { registerBagEquip } = await import('../../server/src/modules/bag_equip/index.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { registerShop } = await import('../../server/src/modules/shop/index.ts');
  const { registerActivity } = await import('../../server/src/modules/activity/index.ts');
  const eq = await import('../../server/src/modules/shared/equip/equips.ts');
  const sink = { saves: 0 };
  const world = { players: [], auction: [], save: () => { sink.saves += 1; } };
  const { deps } = makeDeps({
    world,
    auctionAll: () => world.auction,
    broadcastAuction: () => {},
    applyExp: () => ({}),
    attrsOf: () => [],
    equipLvOf: () => 0,
    strenBonus: () => 0,
    strenBonusSplit: () => ({ atk: 0, mag: 0 }),
    pushAttrs: () => {},
    pushPlayerStyle: () => {},
    zhanliOf: () => 0,
    dailyPush: () => {},
    itemEntry: (it) => ({ uuid: it.uuid, tempId: it.tempId, count: it.count }),
    bagItemInfoOf: (it, bag, slot) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot }),
  });
  registerBagEquip(deps);
  registerBlacksmith(deps);
  registerShop(deps);
  registerActivity(deps);
  return { sink, world, eq, h6: resolveHandler(6), h52: resolveHandler(52), h164: resolveHandler(164) };
})() : null;

function foodPlayer(count = 3) {
  const p = makePlayer({ lv: 10, items: [{ uuid: 'u-food', tempId: 'I0050001', count, bag: 5, slot: 0 }] });
  return p;
}
function ctxFor(p) {
  const { ctx, frames } = makeCtx(p);
  ctx.maxHp = 486; ctx.hp = 100; ctx.maxMp = 1000; ctx.mp = 1000;
  return { ctx, frames };
}

test('BG-001 :: C2S_6 count 非数字串拒绝：不扣、不写存档、不回成功帧', { skip: SKIP }, () => {
  load.sink.saves = 0;
  const p = foodPlayer(3);
  const { ctx, frames } = ctxFor(p);
  load.h6({ tid: 'I0050001', count: 'abc', uuid: 'u-food' }, ctx, 31);
  assert.equal(p.items.length, 1, '非法 count 不得删除道具');
  assert.equal(p.items[0].count, 3, 'count=abc 必须原样保留（修前变 NaN）');
  assert.equal(Number.isFinite(p.items[0].count), true, '落盘 count 必须有限（修前 NaN->null）');
  assert.equal(load.sink.saves, 0, '非法请求不得 world.save() 落盘');
  assert.equal(frames.some((f) => f.id === 6 && f.code === 0), false, '不得回 S2C_6 成功帧');
  assert.ok(frames.some((f) => f.id === 20 || (f.id === 6 && f.code < 0)), '应回拒绝帧（S2C_20 或负码 S2C_6）');
});

test('BG-001 :: C2S_6 count=0/负/小数/Infinity 拒绝，合法 count 仍正常扣减', { skip: SKIP }, () => {
  for (const bad of [0, -2, 1.5, Infinity, NaN]) {
    const p = foodPlayer(5);
    const { ctx } = ctxFor(p);
    load.h6({ tid: 'I0050001', count: bad, uuid: 'u-food' }, ctx, 32);
    assert.equal(p.items[0]?.count, 5, 'count=' + String(bad) + ' 非有限正整数必须拒绝');
  }
  const p2 = foodPlayer(5);
  const c2 = ctxFor(p2);
  load.h6({ tid: 'I0050001', count: 2, uuid: 'u-food' }, c2.ctx, 33);
  assert.equal(p2.items[0].count, 3, '合法 count=2 扣 2');
  assert.ok(c2.frames.some((f) => f.id === 6 && f.code === 0), '合法请求回成功帧');
});

test('BG-001同类 :: C2S_164 拍卖上架 count/ykPrice 非数字拒绝：不扣、不建挂牌', { skip: SKIP }, () => {
  load.world.auction.length = 0;
  load.sink.saves = 0;
  for (const [count, price] of [['abc', 100], [1, 'abc'], [1.5, 100], [0, 100], [1, 0], [1, -5], [NaN, 100]]) {
    const p = makePlayer({ lv: 10, items: [{ uuid: 'u-au', tempId: 'I0050001', count: 3, bag: 0, slot: 0 }] });
    const { ctx, frames } = ctxFor(p);
    load.world.auction.length = 0;
    load.h164({ id: 'u-au', count, ykPrice: price, type: 0, itemX: 0, itemY: 0 }, ctx, 41);
    assert.equal(p.items[0]?.count, 3, 'count=' + String(count) + ' price=' + String(price) + ' 不得扣背包');
    assert.equal(load.world.auction.length, 0, '非法数值不得新建挂牌（修前 count NaN 会进 listing）');
    assert.ok(frames.some((f) => f.id === 20), '应回 S2C_20 错误帧');
  }
  const ok = makePlayer({ lv: 10, items: [{ uuid: 'u-au2', tempId: 'I0050001', count: 3, bag: 0, slot: 0 }] });
  load.world.auction.length = 0;
  const oc = ctxFor(ok);
  load.h164({ id: 'u-au2', count: 1, ykPrice: 100, type: 0, itemX: 0, itemY: 0 }, oc.ctx, 42);
  assert.equal(load.world.auction.length, 1, '合法上架成功');
  assert.equal(load.world.auction[0].count, 1, '挂牌 count=1');
  assert.equal(Number.isFinite(load.world.auction[0].count), true, '挂牌 count 有限');
});

test('BG-002 :: C2S_52 非装备（道具 tempId）拒绝：bag/slot 不变、不落盘、不回 S2C_10', { skip: SKIP }, () => {
  load.sink.saves = 0;
  const p = makePlayer({ lv: 10, equipUse: 3, items: [{ uuid: 'u-mat', tempId: 'I0050001', count: 2, bag: 4, slot: 7 }] });
  const { ctx, frames } = ctxFor(p);
  load.h52({ uuid: 'u-mat', currIndexX: 4, currIndexY: 7, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const it = p.items.find((x) => x.uuid === 'u-mat');
  assert.equal(it.bag, 4, '非装备不得写已穿页 bag=2/3（修前脑补成 3）');
  assert.equal(it.slot, 7, '非装备 slot 不变');
  assert.equal(load.sink.saves, 0, '非装备拒绝不得落盘');
  assert.equal(frames.some((f) => f.id === 10), false, '非装备拒绝不得回 S2C_10 位移帧');
  assert.ok(frames.some((f) => f.id === 20), '应回 S2C_20 错误帧');
});

test('BG-002 :: C2S_52 未配表 E/F tempId（无 place）拒绝穿戴', { skip: SKIP }, () => {
  assert.equal(load.eq.getEquip('E99999999'), null, '夹具前提：E99999999 未配表');
  const p = makePlayer({ lv: 10, equipUse: 3, items: [{ uuid: 'u-ghost', tempId: 'E99999999', count: 1, bag: 4, slot: 2 }] });
  const { ctx } = ctxFor(p);
  load.h52({ uuid: 'u-ghost', currIndexX: 4, currIndexY: 2, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const it = p.items.find((x) => x.uuid === 'u-ghost');
  assert.equal(it.bag, 4, '未配表装备不得写已穿页');
  assert.equal(it.slot, 2, '未配表装备 slot 不变');
});

test('BG-002 :: C2S_52 合法装备仍正常穿戴（回归不误伤）', { skip: SKIP }, () => {
  const def = load.eq.getEquip('E02010017');
  assert.ok(def && def.place.length > 0, '夹具前提：E02010017 有 place');
  const p = makePlayer({ lv: 63, equipUse: 3, items: [{ uuid: 'u-sh', tempId: 'E02010017', count: 1, bag: 4, slot: 17 }] });
  const { ctx, frames } = ctxFor(p);
  load.h52({ uuid: 'u-sh', currIndexX: 4, currIndexY: 17, tarIndexX: -1, tarIndexY: -1 }, ctx);
  assert.equal(p.items[0].bag, 3, '合法装备进当前页');
  assert.ok(frames.some((f) => f.id === 10), '合法穿戴回 S2C_10');
});
