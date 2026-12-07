// r378 Batch 19P（P0）：S2C_72 强化总表形状回归钉（按 19N 诊断）。
//
// 现场（/workspace/.tmp/19n/report.md，v01 号 pmxcjebbh1qh 圣骑士「夜雨飘雪」）：
//   强化本身成功（v01 07:57:34 `STREN 2:0 0 -> 1`、存档 world.json 已落 `{"2:0":1}`），
//   但英雄强化界面全灰 + 「全身强化 +20 (0/16)」+ 花费/属性停在占位 00/000。
//
// 三个根因都在 S2C_72 的形状上（客户端读取路径全都不判空）：
//   ① `zbStrengLvs` 旧实现发 7 组 weidu=1..7 ⇒ 客户端 `findSuitNum` 裸取 `[0]` 拿到 weidu=1（恒全 0）
//      ⇒ 等级恒 0、件数恒 0（存档里的等级键是 `2:<部位>`，表 weiDu 列去重值只有 2）；
//   ② 旧实现从不写 `typeLvs` ⇒ `isCheckTabOpen` / `setEquipStrengthLv` 的 `typeLvs[0].lvs` 抛 TypeError
//      ⇒ C2S_53 回调中断，其后的 updateSelectCell/updateAttr/updateCost/updateEquipCell 全不执行
//      ⇒ 花费区与属性区停在初始占位；
//   ③ type=3 的 `ItemsResp.items` 恒空 ⇒ 英雄页 16 格全灰（客户端 `updateEquipCell` 按 currIndexY 找件）。
//
// 官服对照：captures/official/20261124-s1 line 143（msgId=72, 16516B，6 个 run 一致）——
//   4 组 = 每 (verNum,type) 单独成组、内层 1 条，签名 `v0[t2] v1[t2] v0[t3] v1[t3]`；
//   `zbStrengLvs`/`typeLvs` 都只有 1 组 weidu=2 / 16 条；两 type 的 itemsN 都 = 8（已穿件数）；
//   `usingEquipIndex`=3、`suitLv`=0、`playerInfo` 恒存在。
//
// 本文件钉四件事：
//   ① 载荷形状逐字段对齐官服（坏样本：退回旧的 7 组 / 无 typeLvs / type3 空 items ⇒ 必红）；
//   ② 存档 `2:<部位>` 的等级落进唯一 weidu=2 组；
//   ③ **用客户端自己的 JS 跑**（从 client-hot/RoleQiangHuaView.ts 与 PlayerData.ts 抠真函数体）：
//      新载荷不抛 TypeError 且 findSuitNum 返回正确件数；旧载荷在同样两条路径上必抛 TypeError；
//   ④ 源码守卫：charstate.ts 不得再出现 weidu=1..7 的七组展开。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import protobuf from 'protobufjs';
import { HAS_DATA, makeDeps, makePlayer } from './_harness.mjs';
import { CLIENT_SKIP, compileFn, readClient } from './_clientjs.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const m = HAS_DATA ? await import('../../server/src/modules/gm/charstate.ts') : null;
const { viewPlayerOf } = HAS_DATA ? await import('../../server/src/core/playerview.ts') : { viewPlayerOf: () => null };
const { registerBlacksmith, strengthVerPayload } = HAS_DATA
  ? await import('../../server/src/modules/blacksmith/index.ts')
  : { registerBlacksmith: () => {}, strengthVerPayload: () => null };
const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };

const root = protobuf.loadSync(path.join(ROOT, 'proto/hot/gamepb.proto'));
const SVL = root.lookupType('StrengthVerList');
/** 走一遍真实的 protobuf 编解码（客户端 NetClient 拿到的就是解码后的这个对象）。 */
const roundTrip = (body) => SVL.toObject(SVL.decode(SVL.encode(SVL.create(body)).finish()), { longs: Number, defaults: false });

/** 已穿装备夹具：bag=3（挑战页）7 件，槽位 0/5/6/8/9/10/11（与 v01 现场同形）。 */
const WORN = [0, 5, 6, 8, 9, 10, 11].map((slot) => ({
  tempId: 'F0200000' + (slot + 5), uuid: 'u' + slot, count: 1, createTime: '0',
  currIndexX: 3, currIndexY: slot, isBind: 1, isLock: 0, itemLv: 8, zhanli: 40, isRandomAttr: 1,
}));

const mkInput = (over = {}) => ({
  playerId: 'pmxcjebbh1qh',
  strengLvs: { '2:0': 1 },
  equips: WORN,
  usingEquipIndex: 3,
  playerInfo: { playerMsg: { id: 'pmxcjebbh1qh', chenghaoId: 'CHID0098' }, isLook: 1 },
  ...over,
});

/** 旧实现（r377 及以前）的形状，用来做「坏样本必红」反证。 */
function legacyPayload(p) {
  const W = [1, 2, 3, 4, 5, 6, 7];
  const gr = (lvs) => W.map((w) => ({
    weidu: w,
    lvs: Array.from({ length: 16 }, (_, i) => ({ it1: i, it2: lvs ? (lvs[w + ':' + i] ?? 0) : 0 })),
  }));
  return {
    list: [0, 1].map((verNum) => ({
      verNum,
      list: [
        { type: 2, playerId: p.playerId, zbStrengLvs: gr(p.strengLvs), suitLv: 0, ItemsResp: { items: verNum === 0 ? p.equips : [] } },
        { type: 3, playerId: p.playerId, zbStrengLvs: gr(null), suitLv: 0, ItemsResp: { items: [] } },
      ],
    })),
  };
}

/** 复刻客户端 ChenyiManager.initStrengData 的三层建图：verNum → type → playerId。 */
function buildStrengthenMap(decoded) {
  const map = new Map();
  for (const g of decoded.list ?? []) {
    let byType = map.get(g.verNum);
    if (!byType) { byType = new Map(); map.set(g.verNum, byType); }
    for (const si of g.list ?? []) {
      let byPid = byType.get(si.type);
      if (!byPid) { byPid = new Map(); byType.set(si.type, byPid); }
      byPid.set(si.playerId, si);
    }
  }
  return map;
}

/** 用客户端自己的 JS 跑三条读取路径（真函数体，来自 client-hot/）。 */
function runClientPaths(decoded, selfId) {
  const strengthenMap = buildStrengthenMap(decoded);
  const I = { playerData: { strengthenMap }, selfId };
  const RQ = readClient('RoleQiangHuaView.ts');
  const PD = readClient('PlayerData.ts');
  // RoleQiangHuaView.version / strengType 是类静态属性（bundle 尾部 ge.version=0 / ge.strengType=2）
  const CLS = { version: 0, strengType: 2 };
  const findSuitNum = compileFn(RQ, 'findSuitNum', 'static', { I }, CLS);
  const onGetStrengInfo = compileFn(RQ, 'onGetStrengInfo', 'instance', { I, t: CLS }, CLS);
  const isCheckTabOpen = compileFn(RQ, 'isCheckTabOpen', 'instance', {
    L: { getConstantVal: () => '40,120' }, I, t: CLS, Number, d: { DEFAULT_TYPE: 0, TBC_TYPE: 1 },
  }, { onGetStrengInfo });
  const setEquipStrengthLv = compileFn(PD, 'setEquipStrengthLv', 'instance', { d: { selfId } }, { strengthenMap });
  const out = {};
  // findSuitNum 必须在 setEquipStrengthLv **之前**量：后者会把部位 0 改写成 lv，
  // 量完再写就会把「件数」污染成 1（本测试要的是载荷本来的件数）。
  try { out.findSuitNum = { ok: true, value: findSuitNum(1, 2, selfId) }; }
  catch (e) { out.findSuitNum = { ok: false, error: e.message }; }
  try { out.isCheckTabOpen = { ok: true, value: isCheckTabOpen(selfId, 120) }; }
  catch (e) { out.isCheckTabOpen = { ok: false, error: e.message }; }
  try {
    setEquipStrengthLv({ weidu: 2, buwei: 0, lv: 2, verNum: 0, playerId: selfId, type: 2 });
    out.setEquipStrengthLv = { ok: true };
  } catch (e) { out.setEquipStrengthLv = { ok: false, error: e.message }; }
  return out;
}

/* ─────────── ① 载荷形状对齐官服 captures/official/20261124-s1 line 143 ─────────── */

test('b19p :: 4 组 = 每 (verNum,type) 单独成组，签名 v0t2,v1t2,v0t3,v1t3（官服同形）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  assert.equal(d.list.length, 4, '官服 4 组；旧实现 2 组（每 verNum 塞 2 个 type）');
  const sig = d.list.map((v) => 'v' + v.verNum + 't' + v.list[0].type).join(',');
  assert.equal(sig, 'v0t2,v1t2,v0t3,v1t3', '分组顺序须与官服逐帧一致');
  assert.ok(d.list.every((v) => v.list.length === 1), '每组内层 list 恒 1 条（官服同形）');
});

test('b19p :: zbStrengLvs 只发 1 组 weidu=2（旧实现 7 组 weidu=1..7 ⇒ 客户端 [0] 取到恒 0 的 weidu=1）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  const adv = d.list.find((v) => v.verNum === 0).list[0];
  assert.equal(adv.zbStrengLvs.length, 1, '官服只有 1 组');
  assert.equal(adv.zbStrengLvs[0].weidu, 2, '表 weiDu 列去重值只有 2');
  assert.equal(adv.zbStrengLvs[0].lvs.length, 16, '16 个部位');
});

test('b19p :: 存档 2:<部位> 的等级落进唯一 weidu=2 组（旧实现落在第 1 组，[0] 恒 0）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 1, '2:7': 3 } })));
  const lvs = d.list.find((v) => v.verNum === 0).list[0].zbStrengLvs[0].lvs;
  assert.equal(lvs[0].it2, 1, '部位 0 = 1 级');
  assert.equal(lvs[7].it2, 3, '部位 7 = 3 级');
  assert.equal(lvs[1].it2, 0, '未强化的部位是 0');
  assert.ok(lvs.every((x, i) => x.it1 === i), 'it1 = 部位下标');
});

test('b19p :: typeLvs 恒 1 组 weidu=2 / 16 条（旧实现完全没有 ⇒ typeLvs[0].lvs 抛 TypeError）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  for (const g of d.list) {
    const si = g.list[0];
    assert.equal((si.typeLvs ?? []).length, 1, 'v' + g.verNum + 't' + si.type + ' typeLvs 必须 1 组');
    assert.equal(si.typeLvs[0].weidu, 2, 'typeLvs 的 weidu 同样是 2');
    assert.equal(si.typeLvs[0].lvs.length, 16, 'typeLvs 16 条');
  }
});

test('b19p :: type=2 与 type=3 的 ItemsResp.items 都填已穿装备（旧实现 type3 恒空 ⇒ 英雄页 16 格全灰）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  for (const g of d.list) {
    const items = g.list[0].ItemsResp.items;
    assert.equal(items.length, WORN.length, 'v' + g.verNum + 't' + g.list[0].type + ' itemsN 须 = 已穿件数');
  }
  const slots = d.list[0].list[0].ItemsResp.items.map((e) => e.currIndexY);
  assert.deepEqual(slots, [0, 5, 6, 8, 9, 10, 11], '按 currIndexY 升序（官服 0,5,6,... 口径）');
  assert.ok(d.list.every((g) => g.list[0].ItemsResp.items.every((e) => e.currIndexX === 3)),
    'currIndexX = 已穿页（客户端按它判页）');
});

test('b19p :: usingEquipIndex = 已穿页（旧实现恒 0 ⇒ 英雄页背景取错下标）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  assert.ok(d.list.every((g) => g.list[0].usingEquipIndex === 3), '本号 equipUse=3 ⇒ 全 4 组都发 3');
  assert.ok(d.list.every((g) => g.list[0].suitLv === 0), 'suitLv 恒 0（件数由客户端自己数）');
});

test('b19p :: playerInfo 恒下发（客户端 selectJobCallBack 裸读 playerInfo.playerMsg.chenghaoId）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput()));
  assert.ok(d.list.every((g) => g.list[0].playerInfo), '官服每个 entry 都带 playerInfo');
  assert.equal(d.list[0].list[0].playerInfo.playerMsg.chenghaoId, 'CHID0098');
});

test('b19p :: 只有 (verNum=0,type=2) 带真实等级，其余三组 zbStrengLvs 全 0（官服实测口径）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 9 } })));
  const real = d.list.find((v) => v.verNum === 0).list.find((s) => s.type === 2);
  assert.equal(real.zbStrengLvs[0].lvs[0].it2, 9, 'v0t2 带真实等级');
  const others = d.list.filter((v) => !(v.verNum === 0 && v.list[0].type === 2));
  assert.equal(others.length, 3);
  for (const g of others) {
    assert.ok(g.list[0].zbStrengLvs.every((x) => x.lvs.every((l) => l.it2 === 0)),
      'v' + g.verNum + 't' + g.list[0].type + ' 的 zbStrengLvs 须全 0');
  }
});

/* ─────────── ② 用客户端自己的 JS 跑真实 payload ─────────── */

test('b19p :: 客户端真 JS 跑新载荷：isCheckTabOpen / setEquipStrengthLv / findSuitNum 全不抛 TypeError', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 1 } })));
  const r = runClientPaths(d, 'pmxcjebbh1qh');
  assert.ok(r.isCheckTabOpen.ok, 'isCheckTabOpen 不得抛：' + (r.isCheckTabOpen.error ?? ''));
  assert.ok(r.setEquipStrengthLv.ok, 'setEquipStrengthLv 不得抛（C2S_53 回调靠它继续跑 updateCost/updateAttr）：' + (r.setEquipStrengthLv.error ?? ''));
  assert.ok(r.findSuitNum.ok, 'findSuitNum 不得抛：' + (r.findSuitNum.error ?? ''));
});

test('b19p :: 客户端 findSuitNum 返回正确件数（只有部位 0 到 1 级 ⇒ 数 1 级得 1 件）', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const one = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 1 } })));
  assert.equal(runClientPaths(one, 'pmxcjebbh1qh').findSuitNum.value, 1, '1 件达到 1 级');
  const three = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 1, '2:5': 1, '2:9': 1 } })));
  assert.equal(runClientPaths(three, 'pmxcjebbh1qh').findSuitNum.value, 3, '3 件达到 1 级');
  const zero = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: {} })));
  assert.equal(runClientPaths(zero, 'pmxcjebbh1qh').findSuitNum.value, 0, '未强化 ⇒ 0 件');
});

test('b19p :: 客户端 setEquipStrengthLv 回写成功（zbStrengLvs[0] 与 typeLvs[0] 都被更新）', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const d = roundTrip(m.csStrengthVerList(mkInput({ strengLvs: { '2:0': 1 } })));
  const strengthenMap = buildStrengthenMap(d);
  const PD = readClient('PlayerData.ts');
  const setEquipStrengthLv = compileFn(PD, 'setEquipStrengthLv', 'instance', { d: { selfId: 'pmxcjebbh1qh' } }, { strengthenMap });
  setEquipStrengthLv({ weidu: 2, buwei: 0, lv: 4, verNum: 0, playerId: 'pmxcjebbh1qh', type: 2 });
  const si = strengthenMap.get(0).get(2).get('pmxcjebbh1qh');
  assert.equal(si.zbStrengLvs[0].lvs[0].it2, 4, 'zbStrengLvs 被回写');
  assert.equal(si.typeLvs[0].lvs[0].it2, 4, 'typeLvs 被回写（selfId + type==2 分支）');
});

/* ─────────── ③ 坏样本：退回旧代码形状必红 ─────────── */

test('b19p :: 坏样本自证 —— 旧载荷在客户端 isCheckTabOpen 上必抛 TypeError', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const d = roundTrip(legacyPayload(mkInput()));
  const r = runClientPaths(d, 'pmxcjebbh1qh');
  assert.equal(r.isCheckTabOpen.ok, false, '旧实现没有 typeLvs ⇒ 必须抛');
  assert.match(r.isCheckTabOpen.error, /typeLvs|undefined|lvs/, '异常须来自 typeLvs[0].lvs：' + r.isCheckTabOpen.error);
});

test('b19p :: 坏样本自证 —— 旧载荷在客户端 setEquipStrengthLv 上必抛 TypeError（C2S_53 回调中断）', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const d = roundTrip(legacyPayload(mkInput()));
  const r = runClientPaths(d, 'pmxcjebbh1qh');
  assert.equal(r.setEquipStrengthLv.ok, false, '旧实现没有 typeLvs ⇒ 必须抛');
  assert.match(r.setEquipStrengthLv.error, /typeLvs|undefined|lvs/);
});

test('b19p :: 坏样本自证 —— 旧载荷的 zbStrengLvs[0] 是 weidu=1 恒 0 ⇒ findSuitNum 数不出件数', { skip: (!HAS_DATA && 'no server/data') || CLIENT_SKIP }, () => {
  const d = roundTrip(legacyPayload(mkInput({ strengLvs: { '2:0': 1, '2:5': 1, '2:9': 1 } })));
  const r = runClientPaths(d, 'pmxcjebbh1qh');
  assert.ok(r.findSuitNum.ok);
  assert.equal(r.findSuitNum.value, 0, '存档 3 个部位到 1 级，但 [0] 是 weidu=1 ⇒ 数 0 件（现场 (0/16)）');
  assert.equal(d.list[0].list[0].zbStrengLvs[0].weidu, 1, '旧实现第 0 组是 weidu=1');
});

test('b19p :: 坏样本自证 —— 旧载荷 type=3 的 ItemsResp.items 为空 ⇒ 英雄页 16 格全灰', { skip: !HAS_DATA && 'no server/data' }, () => {
  const d = roundTrip(legacyPayload(mkInput()));
  const hero = d.list.find((v) => v.verNum === 0).list.find((s) => s.type === 3);
  const cells = Array.from({ length: 16 }, (_, t) => !!(hero.ItemsResp.items ?? []).find((e) => e.currIndexY === t));
  assert.equal(cells.filter(Boolean).length, 0, '旧实现英雄页 0 格有装备 ⇒ 全灰剪影');
});

/* ─────────── ④ 接线与源码守卫 ─────────── */

/** bagItemInfoOf 的最小实现（真实实现在 server/src/index.ts:1134，行为测试里不引 index.ts）。
 *  只填 S2C_72 ItemsResp.items 的消费点会读的字段：tempId/uuid/currIndexX/currIndexY + 装备明细。 */
const REAL_ITEM_INFO = (it, bag, slot, createdAt, opts = {}) => ({
  tempId: it.tempId, uuid: it.uuid, count: it.count,
  ...(opts.forList ? { createTime: String(createdAt) } : {}),
  currIndexX: bag, currIndexY: slot, isBind: 1, isLock: 0,
  itemLv: it.itemLv ?? 1, zhanli: it.random?.zhanli ?? 0, isRandomAttr: 0,
});

test('b19p :: strengthVerPayload 接线：只取已穿页、带 usingEquipIndex 与 playerInfo', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({
    id: 'pmxcjebbh1qh', lv: 7, equipUse: 3, strengLvs: { '2:0': 1 },
    items: [
      { uuid: 'a', tempId: 'F02000005', count: 1, bag: 3, slot: 0 },
      { uuid: 'b', tempId: 'F02000008', count: 1, bag: 3, slot: 5 },
      { uuid: 'c', tempId: 'F02000001', count: 1, bag: 2, slot: 0 },
    ],
  });
  // strengthVerPayload 依赖 registerBlacksmith 注入的 bagItemInfoOf（index.ts 的真实实现）。
  registerBlacksmith(makeDeps({ bagItemInfoOf: REAL_ITEM_INFO }).deps);
  const body = strengthVerPayload(p);
  const d = roundTrip(body);
  const adv = d.list.find((v) => v.verNum === 0).list.find((s) => s.type === 2);
  assert.equal(adv.ItemsResp.items.length, 2, '只发已穿页 bag=3 的 2 件（旧实现把 bag2+bag3 都塞进来）');
  assert.ok(adv.ItemsResp.items.every((e) => e.currIndexX === 3), 'currIndexX 恒 = 已穿页');
  assert.equal(adv.usingEquipIndex, 3, 'usingEquipIndex = wornEquipBag');
  assert.ok(adv.playerInfo, 'playerInfo 必须存在');
  assert.ok(adv.playerInfo.playerMsg.id, 'playerInfo.playerMsg.id 非空');
});

test('b19p :: 源码守卫：charstate.ts 不得再出现 weidu=1..7 的七组展开', () => {
  const src = read('server/src/modules/gm/charstate.ts');
  assert.ok(!/CS_STREN_WEIDUS\s*=\s*\[\s*1\s*,/.test(src),
    '禁止复现 19P 根因：不得再有 CS_STREN_WEIDUS = [1,2,3,4,5,6,7] 的七组展开');
  assert.ok(/CS_STREN_WEIDU\s*=\s*2/.test(src), '维度常量必须是 2（与表 weiDu 列唯一值一致）');
  assert.ok(/typeLvs\s*:/.test(src), 'csStrengthVerList 必须下发 typeLvs（否则客户端 typeLvs[0].lvs 抛 TypeError）');
});

test('b19p :: 源码守卫：blacksmith 的 strengthVerPayload 必须传 usingEquipIndex 与 playerInfo', () => {
  const src = read('server/src/modules/blacksmith/index.ts');
  assert.ok(/usingEquipIndex\s*:/.test(src), 'strengthVerPayload 必须传 usingEquipIndex（官服实测 3）');
  assert.ok(/playerInfo\s*:\s*viewPlayerOf/.test(src), 'strengthVerPayload 必须传 viewPlayerOf 快照');
  assert.ok(/wornEquipBag\(p\)/.test(src), 'equips 只取已穿页');
});
