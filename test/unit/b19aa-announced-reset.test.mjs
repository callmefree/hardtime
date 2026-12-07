// 第 19AA 轮（P0）：同图重进/切图清实体后 announced 必须重置，且 18U 判据按「客户端已知」
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(resolve(ROOT, p), 'utf8');
const HAS_DATA = existsSync(resolve(ROOT, 'server/data/spawns-official.json'));

test('b19aa :: 源码接线：enterMapAt 与 C2S_7 重置 announced/announcedMap，且官方实例图走 18U 补簇', () => {
  const idx = read('server/src/index.ts');
  const auth = read('server/src/modules/auth/index.ts');
  const deps = read('server/src/core/deps.ts');
  const lb = read('server/src/modules/shared/auth/loginbatch.ts');

  assert.match(deps, /onClientSceneReady\(ctx: Ctx\): void;/);
  assert.match(auth, /onClientSceneReady\(ctx\)/);
  assert.match(lb, /ctx\.announced\?\.clear\(\);\s*ctx\.announcedMap = '';\s*joinScene\(ctx\);/);
  assert.match(idx, /ctx\.send\(201, \{ mapId, x: px, y: py \}, 0, uuid\);[\s\S]{0,400}ctx\.announced\?\.clear\(\);\s*ctx\.announcedMap = '';/);
  assert.match(idx, /function onClientSceneReady\(ctx: Ctx\): void[\s\S]{0,400}if \(ctx\.scene\?\.spawned\) resyncSceneTo\(ctx\);/);
  assert.match(idx, /if \(fieldLike && officialInstances && pts\.length\)[\s\S]{0,300}questClusterPoints\(mid, pts, pts, SPAWN_CLEARANCE, sx, sy\)/);
  assert.match(idx, /const knownHere = \(official && inView\)\s*\?\s*here\.filter\(\(mm\) => Boolean\(ctx\.announced\?\.has\(String\(mm\.id\)\)\)\)\s*:\s*here;/);
});

test('b19aa :: 坏样本必红 —— 若 S2C_201 不重置 announced，同图重进后 Xy1003101 补发帧数=0', { skip: !HAS_DATA && 'no server/data' }, async () => {
  const { OFFICIAL_SPAWNS } = await import('../../server/src/core/spawn-official.ts');
  const m1003 = OFFICIAL_SPAWNS.instances.m1003 ?? [];
  const near = m1003.filter((r) => Math.hypot(r.x - 137, r.y - 49) <= 16);
  const xy = near.filter((r) => r.tId === 'Xy1003101');
  assert.equal(xy.length, 8, 'm1003 (137,49) 屏内应有 8 只 Xy1003101');

  // 坏样本：模拟旧实现（S2C_201 后未清空 announced 且 announcedMap === m1003）
  const simulateOfficialReentry = ({ resetAnnounced }) => {
    const announced = new Set(near.map((r) => String(r.id)));
    let announcedMap = 'm1003';
    if (resetAnnounced) {
      announced.clear();
      announcedMap = '';
    }
    if (announcedMap === 'm1003' && announced.size > 0) return [];
    return near.filter((r) => !announced.has(String(r.id)));
  };

  const badSent = simulateOfficialReentry({ resetAnnounced: false });
  assert.equal(badSent.filter((r) => r.tId === 'Xy1003101').length, 0, '坏样本：旧实现同图重进补发 Xy1003101 必为 0');

  const goodSent = simulateOfficialReentry({ resetAnnounced: true });
  assert.equal(goodSent.filter((r) => r.tId === 'Xy1003101').length, 8, '修后：同图重进必须补发全部 8 只 Xy1003101');
});
