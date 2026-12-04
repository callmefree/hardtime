// 迁移自 tools/check-coop-drop.mjs（原探针保留，Batch 7A / P4 第一片）
import { reportUnit } from './_harness.mjs';

const checks = [];
const ck = (name, cond, extra = '') => checks.push([name, !!cond, extra]);

async function unit() {
  const { sceneEnsure, sceneDestroy, sceneExpireDrops, sceneReset, SCENE_DROP_TTL_MS, sceneKeys } = await import('../../server/src/core/scene.ts');
  sceneReset();
  const a = sceneEnsure('m1003', 'm1003', 'public');
  const b = sceneEnsure('f1001#p:u1', 'f1001', 'solo');
  const c = sceneEnsure('f1001#p:u2', 'f1001', 'solo');
  const d = sceneEnsure('fbp001#g:g1', 'fbp001', 'guild');
  ck('分层 key 互不复用', new Set(sceneKeys()).size === 4 && a !== b && b !== c && c !== d);
  ck('solo 按 playerId 拆实例（两不同玩家不同场景）', b !== c);
  ck('掉落 TTL 是 120s 量级（inferred）', SCENE_DROP_TTL_MS >= 60000 && SCENE_DROP_TTL_MS <= 300000, String(SCENE_DROP_TTL_MS));
  a.drops.set('x', { tId: '10002', count: 1, x: 0, y: 0, expireAt: Date.now() - 1 });
  a.drops.set('y', { tId: '10002', count: 1, x: 0, y: 0, expireAt: Date.now() + 99999 });
  const expired = sceneExpireDrops(a);
  ck('过期掉落被摘除且未到期保留', expired.length === 1 && expired[0] === 'x' && a.drops.has('y') && !a.drops.has('x'));
  sceneReset();
}

await unit();

reportUnit(checks, 'coop-drop');
