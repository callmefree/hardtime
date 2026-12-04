// test/behavior/blacksmith-stren-log.test.mjs —— 潜伏 ReferenceError 回归钉（Batch 9H）
//
// r324 S1（103d91d）把强化（C2S_53）搬进 modules/blacksmith.ts 时，日志模板串里的 `${ts()}` 仍指向
// index.ts 的私有 const ts；模块不得 import index（AGENTS §2.8），r344 S26（6399c32）把 ts 下沉 core/time.ts。
// 强化成功路径走到最后一行 console.log 就抛 ReferenceError；189 项验收没有一条真强化，所以一直没红。
// 去掉 ts 的 import 时本用例在日志行抛错（且捕获不到 STREN 行）⇒ 必红。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

const { resolveHandler } = HAS_DATA ? await import('../../server/src/core/router.ts') : { resolveHandler: () => null };
const { registerBlacksmith } = HAS_DATA ? await import('../../server/src/modules/blacksmith/index.ts') : { registerBlacksmith: () => {} };
const { costOf } = HAS_DATA ? await import('../../server/src/modules/shared/equip/strengthen.ts') : { costOf: () => undefined };

const sink = { saves: 0 };
const world = { players: [], save: () => { sink.saves++; } };
const { deps } = makeDeps({ world, consumeItems: () => true });
if (HAS_DATA) registerBlacksmith(deps);
const handler53 = HAS_DATA ? resolveHandler(53) : null;

test('blacksmith53 :: 强化成功路径（ts 漏 import 时末尾日志行抛 ReferenceError）', { skip: !HAS_DATA && 'no server/data' }, () => {
  assert.equal(typeof handler53, 'function', 'C2S_53 未注册进 router');
  let pick = null;
  for (let w = 1; w <= 16 && !pick; w++) {
    for (let lv = 0; lv < 5 && !pick; lv++) {
      const row = costOf(w, lv);
      if (row && row.needLv <= 999) pick = row;
    }
  }
  assert.ok(pick, 'StrenExpendLvData 没有 needLv<=999 的 0 级行，用例失去锚点');
  const p = makePlayer({ lv: 999, money: 1e9, strengLvs: {} });
  sink.saves = 0;
  const logs = [];
  const realLog = console.log;
  console.log = (...args) => { logs.push(args.map(String).join(' ')); };
  let frames;
  try {
    const made = makeCtx(p);
    frames = made.frames;
    handler53({ weidu: pick.weidu, buwei: 0, count: 1 }, made.ctx, 77);
  } finally {
    console.log = realLog;
  }
  assert.equal(sink.saves, 1, '强化成功应 world.save() 一次');
  assert.equal(p.strengLvs[pick.weidu + ':0'], 1, '部位等级应 +1 并落库');
  const f = frames.filter((x) => x.id === 53);
  assert.equal(f.length, 1, '成功路径应回一条 53 帧');
  assert.equal(f[0].body.list[0].lv, 1, '53 回包应带新等级 1');
  assert.ok(logs.some((m) => /^\d{2}:\d{2}:\d{2}\.\d{3} .*STREN \d+:0 /.test(m)),
    '强化日志应带 ts() 时间戳前缀：' + JSON.stringify(logs));
});