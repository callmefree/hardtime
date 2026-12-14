// r369 Batch 19E（P0）：自己身上的武器 / ViewPlayer 槽位展开回归钉（19A 主因 + 次因）。
//
// 背景（/workspace/.tmp/19a/report.md）：客户端场景武器只认 net_weapon，而 net_weapon 全客户端只有两处写：
//   ThingManager.updatePlayerStyle（**只由 S2C_34 触发**）与 NetDataManager.createByEyeUser（只用于「他人」）。
// 我方旧实现：唯一 send(34) 在 pushWaiGuan，`wvPlayerStyle(p)` 不传 opt ⇒ zhuWeapon 恒空串，
//   扇出用 mpTargetsOf（排除自己）⇒ 本人永远收不到，穿/脱/换装与登录都不发 ⇒ 人物身上永远没有武器。
// 次因：viewPlayerOf 的 equipList/cpEquipList 是稀疏数组（按存档顺序），客户端按下标裸取 [ZHUSHOU=0]
//   ⇒ 胸甲被当武器（v01 日志 images/weapon/E01010022.png 404 ×5，E01010001 一次没请求）。
//
// 本文件钉四件事：
//   ① styleOf 的 zhuWeapon/fuWeapon 取自已穿页 slot0/slot1（坏样本：不传 opt ⇒ 空串 ⇒ 必红）；
//   ② viewPlayerOf 两张装备页都是定长 16、下标 = 槽位（坏样本：稀疏数组 ⇒ 长度 3、[0] 是胸甲 ⇒ 必红）；
//   ③ C2S_52 穿 / C2S_51 脱 / C2S_58 切页后都必须给自己发 S2C_34（旧实现 0 帧 ⇒ 必红）；
//   ④ 登录批与进图两处接线守卫（客户端 updateWeaponType 先 getThing 再写 net_weapon）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';
import { styleOf, wornWeaponsOf } from '../../server/src/core/playerstyle.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { viewPlayerOf } = HAS_DATA ? await import('../../server/src/core/playerview.ts') : { viewPlayerOf: () => null };

const { deps } = makeDeps({ world: { players: [], save: () => {} } });
if (HAS_DATA) registerBlacksmith(deps);
const handler52 = HAS_DATA ? resolveHandler(52) : null;
const handler51 = HAS_DATA ? resolveHandler(51) : null;
const handler58 = HAS_DATA ? resolveHandler(58) : null;

const worn = (over = {}) => makePlayer({
  lv: 60,
  equipUse: 3,
  items: [
    { uuid: 'u-sword', tempId: 'F01000001', count: 1, bag: 3, slot: 0 },
    { uuid: 'u-chest', tempId: 'F01000022', count: 1, bag: 3, slot: 5 },
  ],
  ...over,
});

test('b19a :: styleOf 取已穿页 slot0 的 tempId 当 zhuWeapon（不传 opt 的旧实现是空串 ⇒ 必红）', () => {
  const p = worn();
  assert.deepEqual(wornWeaponsOf(p), { zhuWeapon: 'F01000001', fuWeapon: '' }, '主手=slot0，副手=slot1（空）');
  const s = styleOf(p);
  assert.equal(s.id, p.id, 'S2C_34 必须带本人 id（客户端按 t.id==playerData.id 判自己）');
  assert.equal(s.zhuWeapon, 'F01000001', '武器 id 必须是真表 id（客户端 getEquipConfigById 拿不到就 return）');
  assert.equal(s.fuWeapon, '', '副手空 ⇒ 空串（客户端当没换，安全值）');
  // 换页不影响：已穿页由 equipUse 决定（2=冒险 / 3=挑战）
  const p2 = worn({ equipUse: 2, items: [{ uuid: 'x', tempId: 'F01000007', count: 1, bag: 2, slot: 0 }] });
  assert.equal(styleOf(p2).zhuWeapon, 'F01000007', 'equipUse=2 时取 bag2 的 slot0');
});

test('b19a :: viewPlayerOf 装备页按槽位展开成定长 16（稀疏数组把胸甲当武器 ⇒ 必红）', { skip: !HAS_DATA && 'no server/data' }, () => {
  // 19A §6：官服 cpEquipList.len=16、cpSlots=[F01000001:0,-,-,-,-,F01000022:5,...,F01000027:10,...]
  const p = worn({ items: [
    { uuid: 'a', tempId: 'F01000022', count: 1, bag: 3, slot: 5 },
    { uuid: 'b', tempId: 'F01000001', count: 1, bag: 3, slot: 0 },
    { uuid: 'c', tempId: 'F01000027', count: 1, bag: 3, slot: 10 },
  ] });
  const v = viewPlayerOf(p);
  assert.equal(v.cpEquipList.length, 16, 'cpEquipList 必须是定长 16（官服同形）');
  assert.equal(v.equipList.length, 16, 'equipList 同样定长 16');
  assert.equal(String(v.cpEquipList[0].tempId), 'F01000001', '下标 0 = 主手武器（旧稀疏数组这里是胸甲 F01000022）');
  assert.equal(String(v.cpEquipList[5].tempId), 'F01000022', '下标 5 = 衣服');
  assert.equal(String(v.cpEquipList[10].tempId), 'F01000027', '下标 10 = 裤子');
  assert.equal(v.cpEquipList[1].tempId, undefined, '空槽是空 ItemInfo（{}），不能塞别的装备');
  assert.equal(v.equipList.filter((x) => x.tempId).length, 0, 'bag2 没有装备 ⇒ 16 个空槽');
});

test('b19a :: 穿/脱/切页后都给自己发 S2C_34（旧实现 0 帧 ⇒ 必红）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler52, 'function', 'C2S_52 未注册');
  assert.equal(typeof handler51, 'function', 'C2S_51 未注册');
  assert.equal(typeof handler58, 'function', 'C2S_58 未注册');
  // ① 穿：武器从装备包 4#1 穿到已穿页 3#0
  const p = makePlayer({ lv: 60, equipUse: 3, items: [{ uuid: 'u-sword', tempId: 'F01000001', count: 1, bag: 4, slot: 1 }] });
  const { ctx, frames } = makeCtx(p);
  handler52({ uuid: 'u-sword', currIndexX: 4, currIndexY: 1, tarIndexX: 3, tarIndexY: 0 }, ctx, 31);
  const f34 = frames.filter((f) => f.id === 34);
  assert.equal(f34.length, 1, '穿装备后必须补一帧 S2C_34（官服帧序 S2C_10 → S2C_34）');
  assert.equal(f34[0].body.zhuWeapon, 'F01000001', 'zhuWeapon 跟着新武器走');
  assert.equal(f34[0].body.id, p.id, '发给自己');
  // ② 脱：主手空 ⇒ zhuWeapon 空串（客户端 updateWeaponType 收到空串就清武器槽）
  const { ctx: ctx2, frames: fr2 } = makeCtx(p);
  handler51({ uuid: 'u-sword', currIndexX: 3, currIndexY: 0 }, ctx2, 32);
  const g34 = fr2.filter((f) => f.id === 34);
  assert.equal(g34.length, 1, '脱装备后同样要补 S2C_34');
  assert.equal(g34[0].body.zhuWeapon, '', '脱光主手 ⇒ 空串');
  // ③ 切页：切到冒险页（bag2）后武器换成那页的那把
  p.items.push({ uuid: 'u-alt', tempId: 'F01000007', count: 1, bag: 2, slot: 0 });
  const { ctx: ctx3, frames: fr3 } = makeCtx(p);
  handler58({ it: 2 }, ctx3, 33);
  const h34 = fr3.filter((f) => f.id === 34);
  assert.equal(h34.length, 1, '切装备页后要重发 S2C_34（另一页的武器可能不同）');
  assert.equal(h34[0].body.zhuWeapon, 'F01000007', '切到 bag2 页 ⇒ 取那页 slot0');
});

test('b19a :: 接线守卫 —— 登录批 + 进图两处都发 S2C_34', () => {
  const lb = read('server/src/modules/shared/auth/loginbatch.ts');
  assert.ok(lb.includes('pushPlayerStyle(ctx, p)'), '登录批必须补发自己的 S2C_34');
  const idx = read('server/src/index.ts');
  assert.ok(idx.includes('pushPlayerStyle(ctx, p)'), '进图（enterMapAt，S2C_201 之后）必须补发');
  const bs = read('server/src/modules/blacksmith/index.ts');
  assert.equal((bs.match(/pushPlayerStyle\(ctx, p\)/g) ?? []).length, 3, '52/51/58 三处穿脱切页都要发');
  const bag = read('server/src/modules/bag_equip/index.ts');
  assert.ok(bag.includes('const b34 = styleOf(p);'), 'pushWaiGuan 必须带武器（旧实现 wvPlayerStyle(p) 恒空串）');
});
