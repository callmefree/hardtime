// test/behavior/bag-461-zidongjinshi.test.mjs —— 潜伏 ReferenceError 回归钉（Batch 9H）
//
// r324 S1（35c70d9）把 461 从 index.ts 搬进 modules/bag_equip.ts 时漏了 allShop 的 import：
// 461 每次走到合法性判定都抛 ReferenceError，189 项验收没有一条请求 461，所以一直没红。
// r344 S26（6399c32）补 import。本测试从 registerBagEquip 注册 → resolveHandler(461) → 真数据驱动，
// 去掉那行 import 时会在 allShop() 处抛错 ⇒ 本用例必红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBagEquip } = HAS_DATA ? await import('../../server/src/modules/bag_equip/index.ts') : { registerBagEquip: () => {} };
const { allShop } = HAS_DATA ? await import('../../server/src/modules/shared/shop/shop.ts') : { allShop: () => new Map() };

const sink = { saves: 0 };
const world = { players: [], save: () => { sink.saves++; } };
const { deps } = makeDeps({ world });
if (HAS_DATA) registerBagEquip(deps);
const handler461 = HAS_DATA ? resolveHandler(461) : null;

test('bag461 :: 461 已注册（allShop 漏 import 时该路径必抛 ReferenceError）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler461, 'function', 'C2S_461 未注册进 router');
  // 合法候选：ShopData type=4 的普通商城行（buylv 第一段 0），与 handler 的筛选口径一致。
  const rows = [...allShop().values()].filter((r) => r.type === 4 && Number(String(r.raw[12] ?? '').split(',')[0]) === 0);
  assert.ok(rows.length > 0, 'ShopData 里没有 type=4 的普通商城行，用例失去锚点');
  const row = rows.find((r) => r.needLv <= 999) ?? rows[0];
  const p = makePlayer({ lv: 999 });
  sink.saves = 0;
  const { ctx, frames } = makeCtx(p);
  handler461({ str: row.itemId }, ctx, 77);
  const f = frames.filter((x) => x.id === 461);
  assert.equal(f.length, 1, '461 应回一条帧');
  assert.equal(f[0].code, 0, '合法道具应回 code=0（ReferenceError 时这里根本到不了）');
  assert.equal(f[0].body.str, row.itemId, '回包应原样回显选中的道具 id');
  assert.equal(p.zidongjinshiId, row.itemId, '选中 id 必须落库');
  assert.equal(sink.saves, 1, '成功路径应 world.save() 一次');
});