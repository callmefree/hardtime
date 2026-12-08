// r393 Batch 20R（P0）：强化（C2S_53 / 54）消耗口径回归钉。
//
// 现场（用户 12-08 12:45 口径「自动强化不消耗黑铁残片 消耗数量也没有按官方来」，v01 角色
// pmxcjebbh1qh「夜雨飘雪」C2S_53 {weidu:2,buwei:0..15,type:2,count:1} 连发）：
//   ① 服务端**确实**按 StrenExpendLvData 扣了（隔离服 16 次 53 = 黑铁残片 −48 / 绑金 −256，与表逐行相等），
//      但成功后只发空帧 S2C_10 {operate:1} —— 客户端强化面板的「黑铁残片 拥有」读本地 itemsInfo
//      （client-hot/RoleQiangHuaView.ts updateCost → ItemManager.getAllItemCountById），只有 S2C_10 的
//      upt/del 才会改它 ⇒「扣了但界面纹丝不动」= 真机口径「不消耗黑铁残片」。
//   ② 消耗行取错：客户端是 ConfigManager.getCostByLv(type, Lv, verNum)（client-hot/ConfigManager.ts:30585）
//      —— type 决定表（2=StrenExpendLvData / 3=HeroStrenExpendLvData），行只看 (Lv, verNum) 不看 weiDu。
//      改前服务端恒读 StrenExpendLvData 的 verNum=0 行、并用 (ver,weiDu,Lv) 做主键 ⇒
//         · 英雄强化（type=3）永远「强化已满级」，点了不扣也不升；
//         · TBC 线（verNum=1）该扣 I0020013（星陨石）却扣 I0020004（黑铁残片），数量也只有 ver0 的一半
//           （lv16：ver1 要 I0020013×6，ver0 只扣 I0020004×3）= 真机口径「消耗数量也没有按官方来」。
//
// 本文件钉四件事（坏样本必红）：
//   A 表口径：costOfType 与客户端 getCostByLv 同源（英雄表 / verNum=1 行 / 满级哨兵 300）。
//   B 53 扣减：装备 ver0、英雄 type3、TBC verNum=1 三条路径各按各表扣，且先校验余额。
//   C 回推：成功路径必须发带 uptList 的 S2C_10（改前只有空帧）。
//   D 源码守卫：53/54 不得再出现老签名 costOf( 与裸比 needLv（改回去即红）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : 'no server/data';
const S = HAS_DATA ? await import('../../server/src/modules/shared/equip/strengthen.ts') : null;
const { registerBlacksmith } = HAS_DATA
  ? await import('../../server/src/modules/blacksmith/index.ts')
  : { registerBlacksmith: () => {} };
const { resolveHandler } = HAS_DATA
  ? await import('../../server/src/core/router.ts')
  : { resolveHandler: () => null };

/* ── 夹具：镜像 index.ts 的 consumeItems / pushItemStock（两者未导出，见 index.ts:704 / index.ts:898） ── */
const countItem = (p, tempId) =>
  (p.items ?? []).filter((i) => i.tempId === tempId).reduce((s, i) => s + Number(i.count ?? 0), 0);
const consumeItems = (p, need) => {
  for (const n of need) if (countItem(p, n.tempId) < n.count) return false;
  for (const n of need) {
    let left = n.count;
    for (const it of p.items ?? []) {
      if (left <= 0) break;
      if (it.tempId !== n.tempId) continue;
      const take = Math.min(it.count, left);
      it.count -= take;
      left -= take;
    }
    p.items = (p.items ?? []).filter((i) => i.count > 0);
  }
  return true;
};
const pushItemStock = (ctx, p, tempId) => {
  const uptList = [];
  const delList = [];
  for (const it of p.items) {
    if (it.tempId !== tempId) continue;
    const entry = {
      uuid: it.uuid, tempId: it.tempId, count: it.count,
      currIndexX: it.bag ?? 0, currIndexY: it.slot ?? 0, tarIndexX: it.bag ?? 0, tarIndexY: it.slot ?? 0,
    };
    if (it.count <= 0) delList.push(entry); else uptList.push(entry);
  }
  if (!uptList.length && !delList.length) return;
  ctx.send(10, { addList: [], delList, uptList, operate: 2 }, 0, 0);
};

const WORLD = { save: () => {}, byId: () => null, allPlayers: () => [] };
const { deps } = makeDeps({
  world: WORLD,
  countItem,
  consumeItems,
  pushItemStock,
  dailyPush: () => {},
  pushAttrs: () => {},
  ackCode: (ctx, id, code, uuid = 0) => { if (code === 0) ctx.ack(id, uuid); else ctx.push(id, null, code, uuid); },
});
if (HAS_DATA) registerBlacksmith(deps);
const h53 = HAS_DATA ? resolveHandler(53) : null;

/** 玩家夹具：lv/绑金/材料/强化等级都给定；默认 16 部位 15 级（与 v01 现场同形）。 */
function mkPlayer(over = {}) {
  return makePlayer({
    id: 'pmxcjebbh1qh', lv: 60, money: 100000, gold: 1000,
    items: [
      { uuid: 'iron-1', tempId: 'I0020004', count: 200, bag: 0, slot: 7 },
      { uuid: 'star-1', tempId: 'I0020013', count: 100, bag: 0, slot: 8 },
    ],
    strengLvs: {},
    tbcLv: 0,
    ...over,
  });
}
const lv15 = () => Object.fromEntries(Array.from({ length: 16 }, (_, i) => ['2:' + i, 15]));

/** 发一次 53，返回帧与玩家终态 */
function strengthen(p, req) {
  const { ctx, frames } = makeCtx(p);
  h53({ verNum: 0, playerId: p.id, type: 2, count: 1, ...req }, ctx, 9);
  return { frames, p };
}
const framesOf = (frames, id) => frames.filter((f) => f.id === id);

/* ═══════════ A 表口径 = 客户端 getCostByLv(type, Lv, verNum) ═══════════ */
test('A1 装备表：lv15 ver0 part0 = 黑铁残片×3 + 绑金 16', { skip: SKIP }, () => {
  const r = S.costOfType(2, 15, 0);
  assert.equal(r.gold, 16);
  assert.deepEqual(r.parts[0], { tempId: 'I0020004', count: 3 });
});
test('A2 TBC 线 verNum=1 换材料：lv16 = 星陨石 I0020013×6（不是黑铁残片）', { skip: SKIP }, () => {
  const r = S.costOfType(2, 16, 1);
  assert.equal(r.ver, 1);
  assert.deepEqual(r.parts[1], { tempId: 'I0020013', count: 6 });
  // 坏样本反证：老口径（恒 ver0）拿到的是 I0020004×3，材料与数量双错
  assert.deepEqual(S.costOf(2, 16, 0).parts[1], { tempId: 'I0020004', count: 3 });
});
test('A3 英雄表 type=3：lv0 = 黑铁残片×35 + 绑金 420，且只到 300 级', { skip: SKIP }, () => {
  const r = S.costOfType(3, 0, 0);
  assert.equal(r.gold, 420);
  assert.deepEqual(r.parts[0], { tempId: 'I0020004', count: 35 });
  assert.equal(S.maxStrenLvOf(3), 300);
  assert.equal(S.maxStrenLvOf(2), 600);
  assert.equal(S.costOfType(3, 301, 0), undefined);
});
test('A4 门槛口径：ver0 比角色等级，ver1 比 TBC 等级（needLv-1000）', { skip: SKIP }, () => {
  assert.equal(S.strenNeedLvOk(S.costOfType(2, 15, 0), 60, 0), true);
  assert.equal(S.strenNeedLvOk(S.costOfType(2, 15, 0), 7, 0), false);
  assert.equal(S.strenNeedLvOk(S.costOfType(2, 16, 1), 60, 0), false);
  assert.equal(S.strenNeedLvOk(S.costOfType(2, 16, 1), 60, 1), true);
});

/* ═══════════ B 53 扣减（三条口径各按各表） ═══════════ */
test('B1 装备 ver0：lv15→16 扣 黑铁残片×3 + 绑金 16、等级落 2:0', { skip: SKIP }, () => {
  const p = mkPlayer({ strengLvs: lv15() });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0 });
  assert.equal(p.money, 100000 - 16);
  assert.equal(countItem(p, 'I0020004'), 197);
  assert.equal(countItem(p, 'I0020013'), 100);
  assert.equal(p.strengLvs['2:0'], 16);
  assert.equal(p.strengLvs['3:0'], undefined);
  const f53 = framesOf(frames, 53);
  assert.equal(f53.length, 1);
  assert.equal(f53[0].body.list[0].lv, 16);
  assert.equal(framesOf(frames, 20).length, 0);
});
test('B2 英雄 type=3：走 HeroStrenExpendLvData（黑铁残片×35 + 绑金 420）、等级落 3:0', { skip: SKIP }, () => {
  const p = mkPlayer({});
  const { frames } = strengthen(p, { weidu: 3, buwei: 0, type: 3 });
  assert.equal(p.money, 100000 - 420);
  assert.equal(countItem(p, 'I0020004'), 200 - 35);
  assert.equal(p.strengLvs['3:0'], 1);
  assert.equal(framesOf(frames, 53)[0].body.list[0].lv, 1);
});
test('B3 TBC verNum=1：扣星陨石 I0020013（tbcLv 够才放行），黑铁残片不动', { skip: SKIP }, () => {
  const p = mkPlayer({ tbcLv: 1, strengLvs: { '2:0': 0, '2:1': 0 } });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0, verNum: 1 });
  assert.equal(countItem(p, 'I0020013'), 100 - 3, 'ver1 lv0 = I0020013×3');
  assert.equal(countItem(p, 'I0020004'), 200, '黑铁残片不得被 ver1 行扣');
  assert.equal(p.money, 100000 - 5);
  assert.equal(framesOf(frames, 53)[0].body.list[0].lv, 1);
});
test('B4 TBC verNum=1 但 TBC 等级不够：拒绝（20 号错误帧）且零扣减', { skip: SKIP }, () => {
  const p = mkPlayer({ tbcLv: 0, strengLvs: { '2:0': 0 } });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0, verNum: 1 });
  assert.equal(p.money, 100000);
  assert.equal(countItem(p, 'I0020013'), 100);
  assert.equal(p.strengLvs['2:0'], 0);
  assert.equal(framesOf(frames, 20).length, 1);
});
test('B5 余额不足（绑金 0）不扣料不升级，且回 53 帧把界面钉在旧级', { skip: SKIP }, () => {
  const p = mkPlayer({ money: 0, strengLvs: lv15() });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0 });
  assert.equal(countItem(p, 'I0020004'), 200);
  assert.equal(p.strengLvs['2:0'], 15);
  const f53 = framesOf(frames, 53);
  assert.equal(f53.length, 1);
  assert.equal(f53[0].body.list[0].lv, 15);
  assert.equal(framesOf(frames, 20).length, 1);
});
test('B6 材料不足（黑铁残片 1 < 3）同样零扣减', { skip: SKIP }, () => {
  const p = mkPlayer({ strengLvs: lv15(), items: [{ uuid: 'iron-1', tempId: 'I0020004', count: 1, bag: 0, slot: 7 }] });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0 });
  assert.equal(countItem(p, 'I0020004'), 1);
  assert.equal(p.strengLvs['2:0'], 15);
  assert.equal(framesOf(frames, 20).length, 1);
});
test('B7 满级卡顶：英雄到 300 / 装备到 600 后不再扣费', { skip: SKIP }, () => {
  const ph = mkPlayer({ strengLvs: { '3:0': 300 } });
  const r1 = strengthen(ph, { weidu: 3, buwei: 0, type: 3 });
  assert.equal(ph.money, 100000);
  assert.equal(ph.strengLvs['3:0'], 300);
  assert.equal(framesOf(r1.frames, 20).length, 1);
  const pe = mkPlayer({ lv: 200, strengLvs: { '2:0': 600 } });
  const r2 = strengthen(pe, { weidu: 2, buwei: 0 });
  assert.equal(pe.money, 100000);
  assert.equal(framesOf(r2.frames, 20).length, 1);
});
test('B8 count>1 连升：按逐级表值累加（lv15→17 共 黑铁残片 3+3 / 绑金 16+16）', { skip: SKIP }, () => {
  const p = mkPlayer({ strengLvs: lv15() });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0, count: 2 });
  assert.equal(p.strengLvs['2:0'], 17);
  assert.equal(countItem(p, 'I0020004'), 200 - 6);
  assert.equal(p.money, 100000 - 32);
  assert.equal(framesOf(frames, 53)[0].body.list[0].lv, 17);
});

/* ═══════════ C 回推：成功必须发带 uptList 的 S2C_10 ═══════════ */
test('C1 扣料成功 ⇒ S2C_10 带 uptList 且 count = 扣后真实库存（改前只有空帧 ⇒ 必红）', { skip: SKIP }, () => {
  const p = mkPlayer({ strengLvs: lv15() });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0 });
  const stocked = framesOf(frames, 10).filter((f) => (f.body?.uptList ?? []).length > 0);
  assert.equal(stocked.length, 1, '成功路径必须发 1 帧带 uptList 的库存帧');
  const upt = stocked[0].body.uptList[0];
  assert.equal(upt.tempId, 'I0020004');
  assert.equal(upt.count, 197, '数量必须是扣后真值，不是旧值');
  assert.equal(upt.currIndexX, upt.tarIndexX, 'tar 必须等于 curr，否则客户端当成移动');
  assert.equal(upt.currIndexY, upt.tarIndexY);
  const i10 = frames.findIndex((f) => f.id === 10 && (f.body?.uptList ?? []).length > 0);
  const i53 = frames.findIndex((f) => f.id === 53);
  assert.ok(i10 >= 0 && i10 < i53, 'S2C_10 必须在 S2C_53 之前（回调里要读新数量）');
});
test('C2 失败路径不得发库存帧（没扣就不许说扣）', { skip: SKIP }, () => {
  const p = mkPlayer({ money: 0, strengLvs: lv15() });
  const { frames } = strengthen(p, { weidu: 2, buwei: 0 });
  assert.equal(framesOf(frames, 10).filter((f) => (f.body?.uptList ?? []).length > 0).length, 0);
});

/* ═══════════ D 源码守卫（rel 后缀切片，锚点坏了必红） ═══════════ */
test('D1 blacksmith 53/54 用 costOfType + strenNeedLvOk，不得回退老口径', { skip: SKIP }, async () => {
  const { sourceBySuffix, handlerBodyOf } = await import('../../tools/lib/server-src.mjs');
  const file = sourceBySuffix('modules/blacksmith/index.ts');
  const src = file ? file.src : null;
  assert.ok(src && src.includes('costOfType'), 'anchor missing: costOfType');
  for (const id of ['53', '54']) {
    const hit = handlerBodyOf(src, id);
    const body = hit ? hit.body : null;
    assert.ok(body && body.length > 200, 'anchor missing: handler ' + id);
    assert.ok(body.includes('costOfType('), 'handler ' + id + ' 必须按 (type, Lv, verNum) 查表');
    assert.ok(body.includes('strenNeedLvOk('), 'handler ' + id + ' 必须走 ver0/ver1 双门槛');
    assert.ok(!/\bcostOf\(/.test(body), 'handler ' + id + ' 不得回退老签名 costOf(');
    assert.ok(!/row\.needLv\s*>\s*p\.lv/.test(body), 'handler ' + id + ' 不得裸比 needLv（ver1 行是 1001+）');
  }
  const b53 = handlerBodyOf(src, '53');
  assert.ok(b53 && b53.body.includes('pushItemStock(ctx, p, tempId)'), '53 成功路径必须回推库存帧');
});

/* ═══════════ E C2S_63 装备升级（同类：少扣） ═══════════
 * 客户端 EquipUpgradeDlg.showUpgradeCost：绑金 = upgradeCostBindMoney × (otherPlace==1?2:1)，
 * 道具 = (verNum 默认 ? I0030030 : ConstantData.spiritItemV1=I0030083) × upgradeCostspirit × 同一倍数，
 * 行号 = 阶 + (verNum 默认 ? 0 : 99)，门槛 = EquipsData.maxUpgradeJieji。
 * 改前服务端只扣绑金（精气石白送）、不乘 2、不卡阶、非默认线按默认线取价 ⇒ 下面全部必红。 */
const h63 = HAS_DATA ? resolveHandler(63) : null;
function upgrade63(p, uuid) {
  const { ctx, frames } = makeCtx(p);
  h63({ strValue: uuid }, ctx, 11);
  return { frames, p };
}
const equipItem = (uuid, tempId, upLv = 0) => ({ uuid, tempId, count: 1, bag: 4, slot: 0, upLv });

test('E1 默认线（F03060002 ver0/other0）：扣 绑金 2000 + 精气石 I0030030×40，阶 +1', { skip: SKIP }, () => {
  const p = mkPlayer({
    items: [equipItem('e1', 'F03060002'), { uuid: 'sp-1', tempId: 'I0030030', count: 100, bag: 0, slot: 9 }],
  });
  const { frames } = upgrade63(p, 'e1');
  assert.equal(p.money, 100000 - 2000);
  assert.equal(countItem(p, 'I0030030'), 60);
  assert.equal(p.items.find((i) => i.uuid === 'e1').upLv, 1);
  const r63 = framesOf(frames, 63);
  assert.equal(r63.length, 1);
  assert.equal(r63[0].body.jieji, 1, 'jieji 必须是真实阶（改前恒 1）');
  assert.equal(framesOf(frames, 10).filter((x) => (x.body?.uptList ?? []).length > 0).length, 1, '精气石要回推库存');
});
test('E2 otherPlace=1（F03060001）：绑金与精气石都 ×2', { skip: SKIP }, () => {
  const p = mkPlayer({
    items: [equipItem('e2', 'F03060001'), { uuid: 'sp-1', tempId: 'I0030030', count: 200, bag: 0, slot: 9 }],
  });
  upgrade63(p, 'e2');
  assert.equal(p.money, 100000 - 4000);
  assert.equal(countItem(p, 'I0030030'), 200 - 80);
});
test('E3 非默认线（F06020001 ver1）：按 100 行取价 + 精气石换 I0030083，且 ×2', { skip: SKIP }, () => {
  const p = mkPlayer({
    items: [equipItem('e3', 'F06020001'),
      { uuid: 'sp-0', tempId: 'I0030030', count: 100, bag: 0, slot: 8 },
      { uuid: 'sp-1', tempId: 'I0030083', count: 100, bag: 0, slot: 9 }],
  });
  upgrade63(p, 'e3');
  assert.equal(p.money, 100000 - 500, 'ver1 首阶（lv100 行）= 250 × otherPlace2');
  assert.equal(countItem(p, 'I0030083'), 100 - 20, 'ver1 走 spiritItemV1(I0030083) × 10 × 2');
  assert.equal(countItem(p, 'I0030030'), 100, '默认线的精气石不得被动');
});
test('E4 maxUpgradeJieji 卡顶：84 阶后再升级被拒且零扣减', { skip: SKIP }, () => {
  const p = mkPlayer({ items: [equipItem('e4', 'F03060002', 84), { uuid: 'sp-1', tempId: 'I0030030', count: 1000, bag: 0, slot: 9 }] });
  const { frames } = upgrade63(p, 'e4');
  assert.equal(p.money, 100000);
  assert.equal(countItem(p, 'I0030030'), 1000);
  assert.equal(p.items[0].upLv, 84);
  assert.equal(framesOf(frames, 20).length, 1);
});
test('E5 精气石不足：一分绑金都不许扣（改前照扣绑金还白送升级）', { skip: SKIP }, () => {
  const p = mkPlayer({ items: [equipItem('e5', 'F03060002'), { uuid: 'sp-1', tempId: 'I0030030', count: 1, bag: 0, slot: 9 }] });
  const { frames } = upgrade63(p, 'e5');
  assert.equal(p.money, 100000);
  assert.equal(countItem(p, 'I0030030'), 1);
  assert.equal(p.items[0].upLv, 0);
  assert.equal(framesOf(frames, 20).length, 1);
});
