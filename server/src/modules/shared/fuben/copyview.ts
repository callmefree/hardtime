// 副本视野扇出 / 副本图判定 / 房间实例清理（P5-4 S6：从 index.ts 逐字下沉）。
//
// 为什么单独一层：fuben_room 与 combat_scene 都要用这三件事，但两模块互不 import
// （见各自文件头）。所以把实现放在 shared/fuben，运行期需要的 index 私有能力
// （liveCtxs / sceneKeyFor / sceneTierOf / copyViewOptsOf / broadcastRoom）由 index
// 在启动时经 registerCopyView 注入；被搬的函数体逐字不变。
import type { Ctx } from '../../../core/types.ts';
import type { ServerDeps } from '../../../core/deps.ts';
import type { RoomState } from '../room/rooms.ts';
import { getRoom, leaveRoom, removeRoom } from '../room/rooms.ts';
import { roomPeers } from '../room/roomsync.ts';
import { copyViewBody, isBigMiJingMap, teamFubenBody, type CopyViewOpts, type ScenePeer } from './copyscene.ts';
import { isDungeonMap } from '../../../core/maps.ts';
import { isActFuBen } from '../activity/actfuben.ts';
import { fwIsTeamMap } from '../../fuben_room/fubenewai.ts';

/** registerCopyView 注入的 index 私有能力：沿用原符号名，函数体因此逐字不变。 */
let liveCtxs = null as unknown as ServerDeps['liveCtxs'];
let sceneKeyFor: (ctx: Ctx) => string = () => '';
let sceneTierOf: (mapId: string, roomId: string, playerId: string, guildId: string) => { tier: unknown; key: string } = () => ({ tier: '', key: '' });
let copyViewOptsOf: (ctx: Ctx) => CopyViewOpts = () => ({});
let broadcastRoom: (room: RoomState, trigger?: Ctx) => void = () => {};

export function registerCopyView(api: {
  liveCtxs: Set<Ctx>;
  sceneKeyFor: (ctx: Ctx) => string;
  sceneTierOf: (mapId: string, roomId: string, playerId: string, guildId: string) => { tier: unknown; key: string };
  copyViewOptsOf: (ctx: Ctx) => CopyViewOpts;
  broadcastRoom: (room: RoomState, trigger?: Ctx) => void;
}): void {
  liveCtxs = api.liveCtxs;
  sceneKeyFor = api.sceneKeyFor;
  sceneTierOf = api.sceneTierOf;
  copyViewOptsOf = api.copyViewOptsOf;
  broadcastRoom = api.broadcastRoom;
}
/** 退出副本场景时清理房态：全部成员离开后回收房间，避免幽灵房残留。 */
function leaveRoomInstanceOnExit(ctx: Ctx, oldRoomId: string): void {
  const rid = String(oldRoomId ?? '').trim();
  if (!rid) return;
  const room = getRoom(rid);
  if (!room) return;
  const p = ctx.player;
  if (p) leaveRoom(room, p.id);
  const stillIn = roomPeers(liveCtxs, rid);
  if (!stillIn.length || !room.members.length) {
    removeRoom(rid);
    ctx.log(`ROOM CLEANUP ${rid} (all exited)`);
  } else {
    if (p && room.leaderId === p.id) room.leaderId = room.members[0].id;
    broadcastRoom(room);
  }
}

/** 副本图判定：普通副本（f1001）或大秘境（fmj1001，MapConfig.special=8）。
 * 注意 maps.isDungeonMap 只认 /^f\d+/，fmj 前缀的秘境图不在其中。 */
function isCopyMap(mapId: string): boolean {
  const id = String(mapId ?? '');
  return isDungeonMap(id) || isBigMiJingMap(id) || (/^S_f\d+/.test(id) && !isActFuBen(id));
}

/** 按四层场景键扇出副本视野：普通图推 S2C_320，大秘境推 S2C_789，团本推 S2C_330。 */
function broadcastCopyViewAt(mapId: string, roomId: string, playerId = '', guildId = ''): void {
  const isTeam = fwIsTeamMap(mapId);
  if (!isCopyMap(mapId) && !isTeam) return;
  const rid = String(roomId ?? '').trim();
  if (!rid && !playerId) return;
  const key = sceneTierOf(mapId, rid, playerId, guildId).key;
  const peers = [...liveCtxs].filter((c) => !!c.player && sceneKeyFor(c) === key);
  if (!peers.length) return;
  if (isTeam) {
    const leaderId = String(getRoom(rid)?.leaderId ?? peers[0].player?.id ?? '');
    for (const c of peers) c.push(330, teamFubenBody(c as unknown as ScenePeer, peers as unknown as ScenePeer[], leaderId), 0, 0);
    peers[0].log("COPY VIEW SYNC 330 map=" + mapId + " peers=" + peers.length);
    return;
  }
  const msgId = isBigMiJingMap(mapId) ? 789 : 320;
  for (const c of peers) c.push(msgId, copyViewBody(c as unknown as ScenePeer, peers as unknown as ScenePeer[], copyViewOptsOf(c)), 0, 0);
  peers[0].log("COPY VIEW SYNC " + msgId + " map=" + mapId + " peers=" + peers.length);
}

function broadcastCopyView(trigger: Ctx): void {
  const p = trigger.player;
  if (!p) return;
  broadcastCopyViewAt(String(p.mapId ?? ''), String(trigger.roomId ?? ''), String(p.id ?? ''), String(p.guild?.id ?? ''));
}
export { broadcastCopyView, broadcastCopyViewAt, isCopyMap, leaveRoomInstanceOnExit };
