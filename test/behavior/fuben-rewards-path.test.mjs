// test/behavior/fuben-rewards-path.test.mjs —— Batch 11C P6：f1001 结算读真表（下沉两层路径漏改 11A s5 ⑧c）。
// combat_scene/index.ts fubenRewards 的 new URL 必须是 "../../data/fuben.json"（modules/combat_scene/ 下沉两层）。
// 修复前 "../data" 解析到不存在的 server/src/modules/data/ ⇒ 恒走兜底 exp=50/money=200/I0050001x3。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HAS_DATA } from './_harness.mjs';

test('combat_scene fubenRewards 用两层相对路径读 server/data/fuben.json', { skip: !HAS_DATA && 'no server/data' }, () => {
  const src = readFileSync(new URL('../../server/src/modules/combat_scene/index.ts', import.meta.url), 'utf8');
  const i = src.indexOf('fuben.json');
  assert.ok(i > 0, '锚点缺失：combat_scene 里找不到 fuben.json 字面量');
  const seg = src.slice(Math.max(0, i - 60), i + 40);
  assert.ok(seg.includes("'../../../data/fuben.json'"), 'fubenRewards 必须用 ../../../data/fuben.json（root→modules/<域>/ 两层），实得：' + JSON.stringify(seg.slice(-60)));
  assert.ok(!seg.includes("'../../data/fuben.json'"), '不得停在两层 ../../data（server/src/data 无该表 ⇒ 兜底）');
});
