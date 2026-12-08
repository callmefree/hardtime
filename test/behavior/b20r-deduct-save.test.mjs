// r393 Batch 20R（P0，20R 审计②）：扣了不落库 —— 1638 公会长队 Buff 升级是全仓 83 条扣费 handler 里
// **唯一一条**没有 world.save() 的：`glBuffUp` 里 consume() 已把材料从 p.items 扣掉、台账也往前推了一档，
// 但 handler 只 ack + push(1637)。内存态一旦被后续任意 save 落盘，玩家就白得一级 Buff（材料等于没扣）；
// 若进程重启则反过来：材料扣了却回滚成未升级。本节钉「成功必 save / 失败必不 save」。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const SKIP = HAS_DATA ? false : 'no server/data';
const { registerGuildHandlers } = HAS_DATA
  ? await import('../../server/src/modules/guild/index.ts')
  : { registerGuildHandlers: () => {} };
const { resolveHandler } = HAS_DATA
  ? await import('../../server/src/core/router.ts')
  : { resolveHandler: () => null };
const { sourceBySuffix, handlerBodyOf } = await import('../../tools/lib/server-src.mjs');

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

let saves = 0;
const WORLD = { save: () => { saves += 1; }, byId: () => null, allPlayers: () => [] };
const { deps } = makeDeps({
  world: WORLD,
  countItem,
  consumeItems,
  pushItemStock: () => {},
  pushAttrs: () => {},
  pushGoldAll: () => {},
  grantSignItems: () => {},
  guildViews: () => [],
  ackCode: (ctx, id, code, uuid = 0) => { if (code === 0) ctx.ack(id, uuid); else ctx.push(id, null, code, uuid); },
});
if (HAS_DATA) registerGuildHandlers(deps);
const h1638 = HAS_DATA ? resolveHandler(1638) : null;

/** MTLongBuffData 首档：id=100 / fromId=1 / levelUpCost=10059,10 / nextId=101 */
const BUFF_ROW = '100';
const COST_ITEM = '10059';
const mkPlayer = (have) => makePlayer({
  id: 'pmxcjebbh1qh',
  guild: { id: 'g20r', name: '测试团', lv: 1 },
  roles: { g20r: { name: '测试团', lv: 1, job: 1 } },
  items: [{ uuid: 'mat-1', tempId: COST_ITEM, count: have, bag: 0, slot: 5 }],
});
const call1638 = (p) => { const { ctx, frames } = makeCtx(p); h1638({ str: BUFF_ROW }, ctx, 12); return frames; };

test('1638 扣料成功必须 world.save()（改前 0 次 ⇒ 白送一级 Buff）', { skip: SKIP }, () => {
  saves = 0;
  const p = mkPlayer(10);
  const frames = call1638(p);
  assert.equal(countItem(p, COST_ITEM), 0, '材料必须扣掉');
  assert.equal(saves, 1, '扣了料就必须落库一次（改前恒 0）');
  assert.equal(frames.filter((f) => f.id === 1638 && f.code === 0).length, 1);
  assert.equal(frames.filter((f) => f.id === 1637).length, 1, '成功要推 1637 面板');
});
test('1638 材料不足：不扣、不 save、回负码', { skip: SKIP }, () => {
  saves = 0;
  const p = mkPlayer(5);
  const frames = call1638(p);
  assert.equal(countItem(p, COST_ITEM), 5);
  assert.equal(saves, 0, '失败路径不得落库');
  assert.equal(frames.filter((f) => f.id === 1638 && f.code < 0).length, 1);
  assert.equal(frames.filter((f) => f.id === 1637).length, 0);
});

/* ── 553 银行解锁：先扣绑钻后校验储物契约（契约不足则 return，绑钻在内存里扣了却没解锁） ── */
test('553 必须先两笔一起校验再一起扣（源码守卫：不得先 p.gold -= 再 consumeItems 失败 return）', { skip: SKIP }, () => {
  const file = sourceBySuffix('modules/bag_equip/index.ts');
  const src = file ? file.src : null;
  assert.ok(src, 'anchor missing: bag_equip/index.ts');
  const hit = handlerBodyOf(src, '553');
  assert.ok(hit && hit.body.length > 400, 'anchor missing: handler 553');
  const body = hit.body;
  const iGold = body.indexOf('p.gold -= def.costGold');
  const iItem = body.indexOf('countItem(p, def.costItemId)');
  assert.ok(iItem >= 0, '553 必须显式预检契约数量');
  assert.ok(iGold < 0 || iGold > iItem, '553 不得在契约预检之前扣绑钻（改前 iGold < iItem ⇒ 必红）');
});
