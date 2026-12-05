// test/behavior/muzhuang-1073.test.mjs —— Batch 11C P8：1073 失败应答不再复用上一帧队态 payload。
//
// 客户端依据：FubenRoomDlg S2C_1073 分支 `0==t && (IMzTeam=i, list.setData(...))`（code!=0 不消费载荷）；
// FubenHuobanItem onBtnJoinClick 回调 `0==e && onJoinedSucc(!0)`。修复前失败仍发全量 MzTeam（§22.16.4 踩坑 2）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

// 干净树（CI 无 server/data）：fuben_room import 链读配置表 ⇒ HAS_DATA 才 import。
const { resolveHandler } = HAS_DATA ? await import("../../server/src/core/router.ts") : { resolveHandler: () => null };
const { registerFubenRoom } = HAS_DATA ? await import("../../server/src/modules/fuben_room/index.ts") : { registerFubenRoom: () => {} };

const { deps } = makeDeps({
  liveCtxs: new Set(),
  world: { allPlayers: () => [], byId: () => null, save: () => {}, auction: () => [] },
});
if (HAS_DATA) registerFubenRoom(deps);
const h1073 = resolveHandler(1073);

test('1073 无效伙伴 id：回 code=-1 空帧（不回全量 MzTeam）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: "pmz1" });
  const { ctx, frames } = makeCtx(p);
  h1073({ strValue: "no-such-gid", intValue: 5, intValue2: 0 }, ctx, 21);
  const f = frames.find((x) => x.id === 1073);
  assert.ok(f, "必须回帧闭合回调");
  assert.equal(f.code, -1);
  assert.equal(f.body, null, "失败不得携带队态载荷（防止客户端旧帧复用）");
});
