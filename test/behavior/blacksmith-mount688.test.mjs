// test/behavior/blacksmith-mount688.test.mjs —— 潜伏 ReferenceError 回归钉（Batch 9H）
//
// r324 S1（103d91d）把 688 从 index.ts 搬进 modules/blacksmith.ts 时漏了 getMount 的 import：
// 进阶成功路径在 world.save() 之后、send(688) 之前拼日志，`getMount(id)?.name` 直接抛 ReferenceError，
// 客户端永远收不到进阶回包。189 项验收没有一条请求 688，所以一直没红。r344 S26（6399c32）补 import。
// 去掉 import 时本用例在日志行抛错 ⇒ 必红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { allMounts, getMount } = HAS_DATA ? await import('../../server/src/modules/shared/mount/mounts.ts') : { allMounts: () => [], getMount: () => undefined };

const sink = { saves: 0 };
const world = { players: [], save: () => { sink.saves++; } };
const { deps } = makeDeps({ world });
if (HAS_DATA) registerBlacksmith(deps);
const handler688 = HAS_DATA ? resolveHandler(688) : null;

test('blacksmith688 :: 688 坐骑进阶成功路径（getMount 漏 import 时日志行抛 ReferenceError）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler688, 'function', 'C2S_688 未注册进 router');
  const def = allMounts().find((m) => m.id && getMount(m.id));
  assert.ok(def, 'MountSystemData 为空，用例失去锚点');
  const id = String(def.id);
  const p = makePlayer({ lv: 60, mounts: [id], mountLvs: { [id]: 1 }, gold: 1000000, strengLvs: {} });
  sink.saves = 0;
  const logs = [];
  const { ctx, frames } = makeCtx(p, { log: (m) => logs.push(String(m)) });
  handler688({ str: id }, ctx, 77);
  const f = frames.filter((x) => x.id === 688);
  assert.equal(f.length, 1, '进阶成功应回一条 688 帧');
  assert.equal(f[0].code, 0, '应回 code=0');
  assert.deepEqual(f[0].body, { strValue: id, intValue: 2 }, '回包应是 {坐骑 id, 新等级 2}');
  assert.equal(p.mountLvs[id], 2, '新等级必须落库');
  assert.equal(sink.saves, 1, '成功路径应 world.save() 一次');
  assert.ok(logs.some((m) => m.includes('MOUNT 688 upgrade ' + id)), '应写出带坐骑名的进阶日志：' + JSON.stringify(logs));
});