// r397 Batch 21A（P0）：C2S_52 穿装备的**目标页**必须跟当前装备页，不能拿配表 pType 当页号。
//
// 现场（v01，2026-12-08 10:55:35 UTC，角色 夜雨飘雪/pmxcjebbh1qh lv63）：
//   EQUIP PUTON F01010054/F01020028/F01020031/F01020029/F01010055 -> 3#6/8/11/9/7（bag=3，pType=3）
//   EQUIP PUTON E02010017 洞穴蛇行者肩甲 -> **2#4**（bag=2，pType=2）
//   ⇒ 同一套装备被劈成两页；S2C_10 的 upt 条目 u=tarIndexX=2 让客户端
//      RoleZhuangBeiView.onItemChange -> equipTab.selectIndexWithNotify(u-2) 切到另一页，
//      装备页只剩 bag2 那 3 件（用户截图 shoulder-1855.png），其它 13 件在界面上全没了；
//      而 combatStatsOf 只算 equipUse 页 ⇒ 肩甲的防御一分没进战斗属性（v01 日志 def 2176 不变）。
//
// 坏样本口径（改前必红）：
//   ① 目标页取 pType（E02010017 的 pType=2 ≠ equipUse=3）；
//   ② 帧里 tarIndexX=2 ⇒ 客户端 u=2 ≠ 当前页 3 ⇒ 页签被切走。
// 客户端公式（client-hot/ItemManager.ts:7787）：u = currIndexX(2/3) ?: tarIndexX(2/3)；
// 页签 = RoleZhuangBeiView.ts:8566 的 selectIndexWithNotify(u-2)。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : '缺少 server/data（配置表）';

const load = HAS_DATA ? await (async () => {
  const eq = await import('../../server/src/modules/shared/equip/equips.ts');
  const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
  const { resolveHandler } = await import('../../server/src/core/router.ts');
  const PV = await import('../../server/src/core/playerview.ts');
  const CS = await import('../../server/src/modules/shared/combat/combatstat.ts');
  const deps = makeDeps({
    world: { players: [], save: () => {} },
    applyExp: () => ({}),
    attrsOf: () => [],
    equipLvOf: () => 0,
    strenBonus: () => 0,
    pushAttrs: () => {},
    pushPlayerStyle: () => {},
    bagItemInfoOf: (it, bag, slot) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot }),
  }).deps;
  registerBlacksmith(deps);
  return { eq, PV, CS, handler52: resolveHandler(52) };
})() : null;

/** 客户端 store 的已穿页号（client-hot/ItemManager.ts:7787 changeItemInfo 的 upt 支）。
 *  帧里 currIndexX(4) 不是装备页 ⇒ 取 tarIndexX(3)；返回 2/3 表示 u 命中，0 表示不写页号。 */
function clientU(entry) {
  const isPage = (v) => v === 2 || v === 3;
  if (isPage(entry.currIndexX)) return entry.currIndexX;
  if (isPage(entry.tarIndexX)) return entry.tarIndexX;
  return 0;
}

const bag3 = () => [
  { uuid: 'u-cloak', tempId: 'F01010054', count: 1, bag: 3, slot: 6 },
  { uuid: 'u-glove', tempId: 'F01020028', count: 1, bag: 3, slot: 8 },
  { uuid: 'u-boot', tempId: 'F01020031', count: 1, bag: 3, slot: 11 },
];
const shoulder = () => ({ uuid: 'u-shoulder', tempId: 'E02010017', count: 1, bag: 4, slot: 17 });

test('b21a :: 穿 E 系列肩甲（pType=2）落在 equipUse=3 的当前页，不劈页', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 63, equipUse: 3, items: [...bag3(), shoulder()] });
  const { ctx, frames } = makeCtx(p);
  load.handler52({ uuid: 'u-shoulder', currIndexX: 4, currIndexY: 17, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const sh = p.items.find((x) => x.uuid === 'u-shoulder');
  assert.equal(sh.bag, 3, '目标页必须是当前装备页 3（改前取 pType=2 ⇒ 必红）');
  assert.equal(sh.slot, 4, '目标格取配表 place[0]=4（肩部）');
  assert.equal(p.items.filter((x) => x.bag === 3).length, 4, '原有 3 件仍在 bag3，与肩甲同页');
  assert.equal(p.items.filter((x) => x.bag === 2).length, 0, '不得凭空出现 bag2 分叉页');
  const f10 = frames.filter((f) => f.id === 10).pop();
  assert.ok(f10, '必须回 S2C_10');
  const entry = f10.body.uptList.find((e) => e.uuid === 'u-shoulder');
  assert.equal(entry.tarIndexX, 3, 'S2C_10 的 tar 维度 = 3（改前是 pType=2 ⇒ 客户端切页 ⇒ 必红）');
  assert.equal(entry.currIndexX, 4, 'curr 维度 = 源装备包 4');
  assert.equal(clientU(entry), 3, '客户端推导的已穿页号必须等于当前页 3（页签不跳）');
});

test('b21a :: equipUse=2 的玩家穿 F 系列（pType=3）落在 2 页', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 20, equipUse: 2, items: [{ uuid: 'u-cloak', tempId: 'F01010054', count: 1, bag: 4, slot: 3 }] });
  const { ctx, frames } = makeCtx(p);
  load.handler52({ uuid: 'u-cloak', currIndexX: 4, currIndexY: 3, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const it = p.items.find((x) => x.uuid === 'u-cloak');
  assert.equal(it.bag, 2, '跟当前页 2，不看 pType=3');
  assert.equal(it.slot, 6, 'place[0]=6（背部）');
  const entry = frames.filter((f) => f.id === 10).pop().body.uptList[0];
  assert.equal(clientU(entry), 2, '页号 u=2，页签不跳');
});

test('b21a :: 已穿在 bag2 的件重穿时留在 bag2（不因 equipUse 被搬页）', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 30, equipUse: 3, items: [{ uuid: 'u-old', tempId: 'E02010017', count: 1, bag: 2, slot: 4 }] });
  const { ctx } = makeCtx(p);
  load.handler52({ uuid: 'u-old', currIndexX: 2, currIndexY: 4, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const it = p.items.find((x) => x.uuid === 'u-old');
  assert.equal(it.bag, 2, '已在身上的件不跨页搬动');
  assert.equal(it.slot, 4, '槽位不变');
});

test('b21a :: 同页同格有旧件时仍真互换（旧件回源格 4#cy）', { skip: SKIP }, () => {
  const p = makePlayer({
    lv: 63, equipUse: 3,
    items: [
      { uuid: 'u-old4', tempId: 'F01010053', count: 1, bag: 3, slot: 4 },
      shoulder(),
    ],
  });
  const { ctx } = makeCtx(p);
  load.handler52({ uuid: 'u-shoulder', currIndexX: 4, currIndexY: 17, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const old = p.items.find((x) => x.uuid === 'u-old4');
  assert.equal(p.items.find((x) => x.uuid === 'u-shoulder').bag, 3, '新件进当前页');
  assert.equal(p.items.find((x) => x.uuid === 'u-shoulder').slot, 4, '占住肩部格');
  assert.equal(old.bag, 4, '旧件回装备包');
  assert.equal(old.slot, 17, '旧件回源格（20I 真互换不变量）');
});

test('b21a :: 穿在当前页的装备计入战斗属性（跨页那件不计 ⇒ 改前必红）', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 63, equipUse: 3, items: [...bag3(), shoulder()] });
  const before = load.CS.combatStatsOf(p);
  const { ctx } = makeCtx(p);
  load.handler52({ uuid: 'u-shoulder', currIndexX: 4, currIndexY: 17, tarIndexX: -1, tarIndexY: -1 }, ctx);
  const after = load.CS.combatStatsOf(p);
  assert.equal(before.equips, 3, '穿之前只算 bag3 的 3 件');
  assert.equal(after.equips, 4, '肩甲进 bag3 后件数 +1（改前落 bag2 ⇒ 仍 3 ⇒ 必红）');
});

test('b21a :: 反证：配表 pType 与正确目标页在坏样本上确实不同', { skip: SKIP }, () => {
  const p = makePlayer({ lv: 63, equipUse: 3, items: [shoulder()] });
  const def = load.eq.getEquip('E02010017');
  assert.equal(def.pType, 2, '配表列 pType=2');
  assert.equal(load.PV.equipTargetPage(p, shoulder()), 3, '正确目标页 = 当前页 3');
  assert.notEqual(def.pType, load.PV.equipTargetPage(p, shoulder()), '旧实现 tx=pType 与新实现必然分叉');
});
