/**
 * 组队副本房间（内存态）。
 *
 * 协议来源（client-js/TeamFubenManager.ts、FubenRoomDlg.ts、FubenApplyDlg.ts）：
 *   301/701 RoomConditions{mapId} → RoomList{mapId, room[]}
 *   302 CreateRoom → Room（sendMsgCallBack，回显 uuid）
 *   303 IdMsg{str:roomId} → Room
 *   304 JoinRoom / 305 JoinRoom / 306 KickRoom → 无配对响应，改推 S2C_303 Room
 *   309 StartGame → 无响应，推 S2C_303（join=1 表示已开始）
 *   310 RoomMatch → 无响应，回调只判 code
 *   311 → Room（当前房间）
 *   312 IntStrMsg（申请/取消申请）→ 无响应
 *   313 IdMsg → ApplyRoom{playerInfo[]}（房主看申请列表）
 *   316 IntStrMsg → IntStrMsg（同意/拒绝，intValue 回写 join）
 */
export interface RoomMember {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  sex: number;
  zhanli: number;
  serverId: string;
}

export interface RoomState {
  roomId: string;
  roomName: string;
  mapId: string;
  leaderId: string;
  pwd: string;
  join: number;
  allocationType: number;
  playersNum: number;
  members: RoomMember[];
  ready: string[];
  /** 申请者 id → 状态（0 申请中 / 1 已同意 / 2 已拒绝） */
  applies: Map<string, number>;
}

const rooms = new Map<string, RoomState>();
let seq = 1;

export function allRooms(): RoomState[] {
  return [...rooms.values()];
}

export function getRoom(id: string): RoomState | undefined {
  return rooms.get(id);
}

export function createRoom(mapId: string, leader: RoomMember, opts: { pwd?: string; allocationType?: number; join?: number } = {}): RoomState {
  const roomId = `r${(seq++).toString(36)}${Date.now().toString(36).slice(-4)}`;
  const room: RoomState = {
    roomId,
    roomName: `${leader.name}的队伍`,
    mapId,
    leaderId: leader.id,
    pwd: String(opts.pwd ?? ''),
    join: Number(opts.join ?? 0),
    allocationType: Number(opts.allocationType ?? 0),
    playersNum: 5,
    members: [leader],
    ready: [],
    applies: new Map(),
  };
  rooms.set(roomId, room);
  return room;
}

export function removeRoom(id: string): void {
  rooms.delete(id);
}

/** ViewPlayer 列表：客户端 room.playerInfo 用 `playerMsg` 渲染头像/名字/等级 */
export function roomPayload(room: RoomState) {
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    zhanli: room.members.reduce((s, m) => s + m.zhanli, 0),
    mapId: room.mapId,
    allocationType: room.allocationType,
    join: room.join,
    playerInfo: room.members.map((m) => ({
      playerMsg: {
        lv: m.lv, race: 1, vocation: m.vocation, sex: m.sex, id: m.id, name: m.name,
        zhanli: m.zhanli, serverId: m.serverId, group: '',
      },
      attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 0, masterName: '',
    })),
    leaderId: room.leaderId,
    playersNum: room.playersNum,
    ready: room.ready,
    pwd: room.pwd.length,
    canReady: 1,
    myApplyStatus: 1,
    ginfoList: [],
  };
}

export function memberOf(p: { id: string; name: string; lv: number; vocation: number; sex: number }): RoomMember {
  return { id: p.id, name: p.name, lv: p.lv, vocation: p.vocation, sex: p.sex, zhanli: 1000 + p.lv * 20, serverId: '1' };
}
