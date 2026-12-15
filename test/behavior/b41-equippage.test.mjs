// batch41（equippage1215）：C2S_58 切页成功后必须同步 20029，避免客户端 usingEquipIndex 停在旧页。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, makeDeps, makePlayer, makeWorld } from './_harness.mjs';
const { resolveHandler } = await import('../../server/src/core/router.ts');
const { registerBlacksmith } = await import('../../server/src/modules/blacksmith/index.ts');
let saves = 0;
const pushed = [];
const world = makeWorld({ save: () => { saves += 1; } });
const { deps } = makeDeps({ world, pushAttrs: (_c, _pid, attrs) => { pushed.push(attrs); } });
registerBlacksmith(deps);

test('C2S_58 切页成功后回 58 并推 20029=新页', () => {
  const p = makePlayer({ id: 'p-b41-58', lv: 10 });
  p.equipUse = 2;
  const { ctx, frames } = makeCtx(p);
  resolveHandler(58)({ it: 3 }, ctx, 7);
  assert.equal(p.equipUse, 3);
  assert.ok(saves >= 1, 'equipUse 落库');
  assert.ok(frames.some((f) => f.id === 58 && f.code === 0 && f.body?.it === 3), '回 S2C_58');
  const attrs = pushed.pop() ?? [];
  assert.equal(attrs.find((a) => a.key === 20029)?.value, '3', 'S2C_24 通道属性 20029 同步新页');
});
test('C2S_58 非法页码不落库不推 20029', () => {
  const p = makePlayer({ id: 'p-b41-58b', lv: 10 });
  p.equipUse = 2;
  const before = pushed.length;
  const { ctx, frames } = makeCtx(p);
  resolveHandler(58)({ it: 0 }, ctx, 8);
  assert.equal(p.equipUse, 2);
  assert.ok(frames.some((f) => f.id === 58 && f.body === null), '非法页码只回空 ack');
  assert.equal(frames.filter((f) => f.id === 58 && f.body?.it === 0).length, 0, '不回显非法页码');
  assert.equal(pushed.length, before);
});
