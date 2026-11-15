// M3 多人世界：按 mapId 分场景实例的在线表 + AOI 视野广播 + 连接间状态隔离。
// 只依赖 Ctx 的结构子集，避免与 index.ts 循环 import（运行时零耦合）。
import type { PlayerRecord } from './store.ts';

/** 视野半径（逻辑格）。可用 AOI_RADIUS 环境变量覆盖；探针把两客户端放在近处。 */
export const AOI_RADIUS = Number(process.env.AOI_RADIUS ?? 400);

/** index.ts 的 Ctx 结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface MpPeer {
  connId: number;
  player: PlayerRecord | null;
  px: number;
  py: number;
  roomId?: string;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

const byMap = new Map<string, Set<MpPeer>>();
const loc = new Map<number, string>();

/** Scene-instance key: dungeon maps (f-prefixed) split by roomId so different
 *  parties never see each other; cities/fields and solo dungeons keep the plain
 *  mapId, byte-for-byte compatible with the pre-instance behavior. */
export function sceneKeyOf(mapId: string, roomId: string): string {
  const m = String(mapId ?? 'm1001');
  const r = String(roomId ?? '').trim();
  return r && /^f[0-9]+/.test(m) ? m + '#' + r : m;
}

function mapOf(peer: MpPeer): string {
  return sceneKeyOf(String(peer.player?.mapId ?? 'm1001'), peer.roomId ?? '');
}

function clamp(n: number): number {
  return Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
}

/** 构造 S2C_16 AroundPlayer 用的 ViewPlayer。
 *  字段按客户端 addUsers / createByEyeUser 的必读项给全：playerMsg.id/name/x/y/speed/currHp
 *  与 attrs 数组必带，其余可选字段留空数组，避免热更版解引用空槽崩溃。 */
function viewOf(peer: MpPeer): Record<string, unknown> {
  const p = peer.player!;
  const hp = 100 + (p.lv - 1) * 20;
  const mp = 50 + (p.lv - 1) * 10;
  const x = clamp(peer.px);
  const y = clamp(peer.py);
  return {
    playerMsg: {
      lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex,
      id: p.id, name: p.name,
      x, y, px: x, py: y, speed: 200,
      currHp: hp, maxHp: hp, currMp: mp, maxMp: mp,
      death: 0, group: '', serverId: '1',
    },
    attrs: [
      { key: 20000, value: String(p.lv) },
      { key: 20024, value: '0' },
    ],
    equipList: [], skillList: [], cpEquipList: [],
    currEquipUse: 0, masterName: '',
  };
}

function inRange(a: MpPeer, b: MpPeer): boolean {
  const dx = a.px - b.px;
  const dy = a.py - b.py;
  return dx * dx + dy * dy <= AOI_RADIUS * AOI_RADIUS;
}

function removeFrom(peer: MpPeer, mapId: string | undefined): void {
  if (!mapId) return;
  const set = byMap.get(mapId);
  if (!set) return;
  set.delete(peer);
  if (!set.size) byMap.delete(mapId);
}

/** 向 peer 旧场景里其余在线连接广播离场（S2C_21 IdsMsg{strs:[id]}）。 */
function announceLeave(peer: MpPeer, mapId: string | undefined): void {
  if (!mapId || !peer.player) return;
  const set = byMap.get(mapId);
  if (!set) return;
  const body = { strs: [peer.player.id] };
  for (const q of set) if (q !== peer) q.send(21, body, 0, 0);
}

/** 顶号：同 roleId 的旧连接先下线，避免两个 Ctx 共享同一 PlayerRecord 引用互相污染。 */
function kickSameRole(peer: MpPeer): void {
  if (!peer.player) return;
  for (const [mapId, set] of [...byMap]) {
    for (const q of [...set]) {
      if (q !== peer && q.player?.id === peer.player.id) {
        q.log('M3 kicked: same role logged in elsewhere');
        announceLeave(q, mapId);
        removeFrom(q, mapId);
        loc.delete(q.connId);
      }
    }
  }
}

/** 玩家进入 / 重连 / 切场景：先离旧场景（广播 21），再双向广播 16 让双方看到彼此。
 *  enterRole 与 enterMapAt 都调它；loc 里的旧 mapId 决定是否 announceLeave。 */
export function mpJoin(peer: MpPeer): void {
  const p = peer.player;
  if (!p) return;
  const old = loc.get(peer.connId);
  if (old && old !== mapOf(peer)) announceLeave(peer, old);
  removeFrom(peer, old);
  kickSameRole(peer);
  const mapId = mapOf(peer);
  let set = byMap.get(mapId);
  if (!set) { set = new Set(); byMap.set(mapId, set); }
  set.add(peer);
  loc.set(peer.connId, mapId);
  for (const q of set) {
    if (q === peer || !q.player) continue;
    peer.send(16, { players: [viewOf(q)] }, 0, 0);
    q.send(16, { players: [viewOf(peer)] }, 0, 0);
  }
  peer.log('M3 join map=' + mapId + ' peers=' + set.size);
}

/** 连接关闭：从场景移除并向其余人广播 21。已被顶号清理的连接直接返回。 */
export function mpLeave(peer: MpPeer): void {
  const mapId = loc.get(peer.connId);
  if (!mapId) return;
  announceLeave(peer, mapId);
  removeFrom(peer, mapId);
  loc.delete(peer.connId);
}

/** C2S_13/14 移动后向同场景视野内的其他人扇出 S2C_19 PositionResp。 */
export function mpMove(peer: MpPeer): void {
  const p = peer.player;
  if (!p) return;
  const set = byMap.get(mapOf(peer));
  if (!set) return;
  const x = clamp(peer.px);
  const y = clamp(peer.py);
  for (const q of set) {
    if (q === peer || !inRange(peer, q)) continue;
    q.send(19, { id: p.id, x, y, dir: 0 }, 0, 0);
  }
}

/** C2S_27 -> S2C_27 PlayersRes：同场景其他在线玩家的 AuthPlayer 列表。 */
export function mpRoster(peer: MpPeer): Record<string, unknown>[] {
  const set = byMap.get(mapOf(peer));
  if (!set) return [];
  return [...set].filter((q) => q !== peer && q.player).map((q) => ({
    lv: q.player!.lv, race: q.player!.race, vocation: q.player!.vocation, sex: q.player!.sex,
    id: q.player!.id, name: q.player!.name,
    items: [], currEquipUse: 0, piFuId: '',
  }));
}

/** 诊断：某场景在线数（同一 mapId 下按 roomId 拆分的所有副本实例合并计数）。 */
export function mpPeers(mapId: string): number {
  const k = String(mapId);
  let n = byMap.get(k)?.size ?? 0;
  for (const [key, set] of byMap) if (key.startsWith(k + '#')) n += set.size;
  return n;
}
export function mpOnlineCount(): number { return loc.size; }
/** Diagnostics: current scene-instance keys (for multi-instance isolation checks). */
export function mpInstanceKeys(): string[] { return [...byMap.keys()]; }
