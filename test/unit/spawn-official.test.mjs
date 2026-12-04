// P5-4 S6 回归钉：官服刷怪/点位表从 index.ts 下沉到 core/spawn-official.ts 后，
// 若漏 import node:fs，两个 readFileSync 会被 try/catch 静默吞掉 ⇒ 表全空，
// 启动/静态门禁/单测全绿，只有官服回放 s2c111 actors 比例掉到 0.12~0.20 才红（r344 实测）。
// 这里直接钉住「表非空 + 常量可解析」，把该类事故提前到单测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HAS_DATA = existsSync(path.join(ROOT, 'server', 'data', 'spawns-official.json'));

test('spawn-official :: 官服实例/点位表非空（干净树跳过）', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const m = await import('../../server/src/core/spawn-official.ts');
  assert.ok(Object.keys(m.OFFICIAL_SPAWNS.instances).length > 0, 'OFFICIAL_SPAWNS.instances 为空（漏 import node:fs？）');
  assert.ok(Object.keys(m.OFFICIAL_SPAWNS.maps).length > 0, 'OFFICIAL_SPAWNS.maps 为空');
  assert.ok(Object.keys(m.OFFICIAL_POINTS).length > 0, 'OFFICIAL_POINTS 为空');
  assert.equal(typeof m.OFFICIAL_RESPAWN_SEC, 'number');
  assert.equal(typeof m.OFFICIAL_AOI_RADIUS, 'number');
});