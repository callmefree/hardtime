// test/behavior/fuben-room-ack.test.mjs —— Batch 11C P1：310 匹配 / 312 申请回包（PROTO_DROP 冻结清单收缩前置测试）。
//
// 依据（客户端证据，AGENTS §3.1）：
//  - client-hot/FubenMatchDlg.ts:3078 与 :3896 —— C2S_310 用 sendMsgCallBack，回调按 code 分支：
//    code==0 → fubenMatchData 落地、fbState=1、isMatching=true；code!=0 → 按钮复位。回包帧体不参与判定
//    （client-hot/ProtoUtil.ts decode：resp 表没有该号 → 返回 null，回调仍触发）。=> 服务端必须回 code=0 空帧。
//  - client-hot/FubenManager.ts S2C_311 分支 —— 收到 311(Room) → fbState=2 + emit(FB_ROOM,1)；
//    FubenMatchDlg onLoad addEvent(FB_ROOM) → 自动关匹配框。=> 310 建房成功后必须补推 S2C_311。
//  - client-hot/FubenApplyDlg.ts onCheckApply/onCheckAllApply —— C2S_312 回调 code==0 → reqApplyData()（重拉 313）。=> 312 回 code=0 空帧即可。
//
// 修复前的行为（红）：310/312 handler 走 ctx.send(310, roomPayload) —— msgmap resp 表无 310/312，
//  encodeResp 抛 “no response type” 吞帧（§22.15.2），客户端回调永不触发（mp5 s5 ①② broken）。
import './_env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { HAS_DATA, makeCtx, makeDeps, makePlayer } from './_harness.mjs';

// 干净树（CI 无 server/data）：fuben_room import 链会读配置表 ⇒ 与既有 behavior 测试同口径。
const { resolveHandler } = HAS_DATA ? await import("../../server/src/core/router.ts") : { resolveHandler: () => null };
const { registerFubenRoom } = HAS_DATA ? await import("../../server/src/modules/fuben_room/index.ts") : { registerFubenRoom: () => {} };
const rooms = HAS_DATA ? await import("../../server/src/modules/shared/room/rooms.ts") : { createRoom: () => ({}), memberOf: () => ({}) };
const { mpJoin } = HAS_DATA ? await import("../../server/src/core/multiplayer.ts") : { mpJoin: () => {} };

const { deps } = makeDeps({
  liveCtxs: new Set(),
  world: { allPlayers: () => [], byId: () => null, save: () => {}, auction: () => [] },
});
if (HAS_DATA) registerFubenRoom(deps);
const h310 = resolveHandler(310);
const h312 = resolveHandler(312);

test('310 匹配：成功路径回 code=0 空帧 + 房态 311 推送', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: "p310", name: "match1", lv: 10 });
  const { ctx, frames } = makeCtx(p);
  h310({ mapId: "f1001", type: 0 }, ctx, 777);
  const ack = frames.find((f) => f.id === 310 && f.via === "ack");
  assert.ok(ack, "310 必须有 ack 帧（此前 send 编码失败整帧被吞）");
  assert.equal(ack.code, 0);
  assert.equal(ack.uuid, 777);
  const push311 = frames.find((f) => f.id === 311 && f.via === "push");
  assert.ok(push311, "310 成功后必须补推 S2C_311 房态（客户端 FB_ROOM 事件关匹配框）");
  assert.equal(push311.code, 0);
  assert.ok(push311.body.roomId, "311 载荷必须带 roomId");
  assert.equal(push311.body.leaderId, "p310");
});

test('310 匹配：无玩家时回 code=-1（客户端复位按钮）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const { ctx, frames } = makeCtx(null);
  h310({ mapId: "f1001" }, ctx, 1);
  const neg = frames.find((f) => f.id === 310);
  assert.ok(neg, "无玩家也必须闭合回调");
  assert.equal(neg.code, -1);
});

test('312 申请：回 code=0 空帧（客户端回调触发 reqApplyData），且申请落库', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: "p312" });
  const { ctx, frames } = makeCtx(p);
  const room = rooms.createRoom("f1001", rooms.memberOf(p), {});
  ctx.roomId = room.roomId;
  mpJoin(ctx);
  h312({ intValue: 0, strValue: "p999" }, ctx, 888);
  const ack = frames.find((f) => f.id === 312);
  assert.ok(ack, "312 必须有回帧（此前 send 编码失败被吞）");
  assert.equal(ack.code, 0);
  assert.equal(ack.uuid, 888);
  assert.equal(ack.body, null, "312 无 resp 类型，必须走空体 ack（不得再发 IntStrMsg 全量帧）");
  assert.equal(room.applies.get("p999"), 0, "intValue=0 → 申请落库");
});

test('312 申请：无房时也回 code=0（回调闭合，客户端重拉列表自然空）', { skip: !HAS_DATA && 'no server/data' }, () => {
  const p = makePlayer({ id: "p313" });
  const { ctx, frames } = makeCtx(p);
  h312({ intValue: 0 }, ctx, 9);
  const ack = frames.find((f) => f.id === 312);
  assert.ok(ack && ack.code === 0);
});
