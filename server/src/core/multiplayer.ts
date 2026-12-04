// M3 多人世界：按 mapId 分场景实例的在线表 + AOI 视野广播 + 连接间状态隔离。
// 只依赖 Ctx 的结构子集，避免与 index.ts 循环 import（运行时零耦合）。
import type { PlayerRecord } from './store.ts';
import { wvAroundPlayer, wvIdsMsg, wvViewPlayer } from '../modules/shared/combat/worldview.ts';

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

/** 第 189 轮 覆盖修复：帧的实际下发统一由 index.ts 执行（那里有字面量协议号，
 *  可被 tools/coverage-hot.mjs 审计）。本模块只决定「发给谁、发什么」。 */
export type MpEmit = (target: MpPeer, msgId: number, body: unknown) => void;
let emit: MpEmit = (t, id, body) => t.send(id, body as Record<string, unknown>, 0, 0);
/** index.ts 在模块加载时注册真实发送器；未注册时退化为直发（旧行为）。 */
export function mpSetEmit(fn: MpEmit): void { emit = fn; }

const byMap = new Map<string, Set<MpPeer>>();
const loc = new Map<number, string>();

/** 第 73 轮的默认场景键：只有 f 前缀副本 + 非空 roomId 才拆实例。
 *  r320 起真实分层由 index.ts 的 sceneTierOf 决定（通过 mpSetKeyResolver 注入）——
 *  它还覆盖 fbp / fns / fmj 前缀图、单人副本 `#p:` 隔离等本函数认不出的形态。
 *  保留本函数原样是为了 `--unit` 单测与「未注入时的退化行为」都仍然可跑。 */
export function sceneKeyOf(mapId: string, roomId: string): string {
  const m = String(mapId ?? 'm1001');
  const r = String(roomId ?? '').trim();
  return r && /^f[0-9]+/.test(m) ? m + '#' + r : m;
}

/** r320：index.ts 注入真实场景键解析器（含 guild/solo 分层）。未注入时退化为 sceneKeyOf。 */
export type MpKeyResolver = (peer: MpPeer) => string;
let keyResolver: MpKeyResolver = (peer) => sceneKeyOf(String(peer.player?.mapId ?? 'm1001'), peer.roomId ?? '');
export function mpSetKeyResolver(fn: MpKeyResolver): void { keyResolver = fn; }

function mapOf(peer: MpPeer): string {
  try {
    return keyResolver(peer);
  } catch {
    return sceneKeyOf(String(peer.player?.mapId ?? 'm1001'), peer.roomId ?? '');
  }
}

function clamp(n: number): number {
  return Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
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
  const body = wvIdsMsg([peer.player.id]);
  for (const q of set) if (q !== peer) emit(q, 21, body);
}

/** 顶号：同 roleId 的旧连接先下线，避免两个 Ctx 共享同一 PlayerRecord 引用互相污染。 */
function kickSameRole(peer: MpPeer): void {
  if (!peer.player) return;
  for (const [mapId, set] of [...byMap]) {
    for (const q of [...set]) {
      if (q !== peer && q.player?.id === peer.player.id) {
        q.log('M3 kicked: same role logged in elsewhere');
        // 第 226 轮（P7 解禁 36）：顶号通知。客户端 NetClient 的 netFun[S2C_36] 收到 it=2 会自己
        // disconnect() 并关掉重连，所以服务端不主动 ws.close() —— 强关反而走「意外断线」分支触发 doReconnect。
        // 顺序：先 36（旧连接客户端立刻断）→ 再 21 离场广播 → 再摘场景登记。
        emit(q, 36, { it: 2 });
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
    emit(peer, 16, wvAroundPlayer([wvViewPlayer(q.player!, { x: q.px, y: q.py })]));
    emit(q, 16, wvAroundPlayer([wvViewPlayer(peer.player!, { x: peer.px, y: peer.py })]));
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

/** 坐标落格：客户端发来的 x/y 可能是小数或 NaN。 */
export function mpClamp(n: number): number { return clamp(n); }

/**
 * 第 189 轮：本模块只维护「谁和谁同场景且在视野内」，帧的构造与下发全部交回 index.ts
 * （tools/coverage-hot.mjs 只认 index.ts 里的字面量 ctx.send，协议号集中在一处也更好审计）。
 * 返回同场景、AOI 内、且不是自己的其他连接。
 */
export function mpTargets(peer: MpPeer): MpPeer[] {
  const set = byMap.get(mapOf(peer));
  if (!set) return [];
  const out: MpPeer[] = [];
  for (const q of set) {
    if (q === peer || !inRange(peer, q)) continue;
    out.push(q);
  }
  return out;
}

/** 按角色 id 找同场景连接，再取它的视野目标（外观 34 / 属性 24 这类没有连接上下文的调用点用）。 */
export function mpTargetsOf(playerId: string): MpPeer[] {
  const pid = String(playerId ?? '');
  if (!pid) return [];
  for (const set of byMap.values()) {
    for (const q of set) {
      if (q.player?.id !== pid) continue;
      return mpTargets(q);
    }
  }
  return [];
}

/** C2S_13/14 移动后向同场景视野内的其他人扇出 S2C_19 PositionResp。 */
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
