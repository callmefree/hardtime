/**
 * 第 84 轮：公会长队（GuildLong 1621–1638）与公会终极 Boss（GuildUltBoss 1801–1818）。
 *
 * 两个家族是同一套载荷完全镜像（编号差 800）：
 *   1622/1802 IdMsg{str mapId} → GuildLongRoomInfo   GuildManager.onShowGuild*TeamInfoDlg
 *   1623/1803 无 req           → Partners            组队面板里的「我的伙伴」列表
 *   1624/1804 IntStrMsg        → (无 resp)           把伙伴放进自己的队位
 *   1625/1805 IdMsg{str 伙伴}  → (无 resp)           把伙伴踢出自己的队位
 *   1627/1807 IdMsg{str 房间}  → (无 resp)           加入房间（浏览态按钮 btnJoin）
 *   1628/1808 KickRoom{playerId=selfId} → (无 resp)  退出自己的队位（回调 0 才关面板）
 *   1629/1809 KickRoom{playerId} → (无 resp)         空 playerId = 解散；带 id = 踢人
 *   1631/1811 StartGame{mapId,roomId} → (无 resp)    开始（客户端只认 leaderId==selfId 时才显示按钮）
 *   1633/1813 IdMsg{str 房间}  → GuildLongRoomInfo   既是拉取也是服务端推送号（面板只听这一条）
 *   1634/1814 Id2Msg{str1 gid,str2 房间} → AroundPlayer 某队的 5 个队位
 *   1637/1817 无 req           → GuildLongBuff        Buff 面板（升级走 1638/1818，本轮不做）
 *
 * 客户端硬约束（全部按 client-hot/GuildLongTeamInfoDlg.ts、GuildUltBossTeamInfoDlg.ts 实测）：
 *   ① ginfoList 每项是一个「队伍」，gid == 该队队长的 playerId；客户端用
 *      ginfoList[i].gid === selfId 判 isSelfGroup，用 leaderId === selfId 决定 btnStart 可见。
 *   ② GroupInfo.vocations 是字符串数组，每项形如 "职业,种族"（客户端 split(',') 后取两下标查图集）；
 *      空槽必须整项不发，否则 split 出 undefined 下标会让图集查找拿到 undefined。
 *   ③ GuildUltBossTeamInfoDlg.showTeamInfo 读 freeCount（配置 challengeFreeCount）决定
 *      「剩余免费次数 / 改收金币」文案，所以 1802 必须按房间剩余次数递减下发。
 *   ④ 房态变化只能靠推送号 1633 / 1813（面板 initEvent 只监听这一条），且只有 viewType==1
 *      （自己已在房内）才处理 —— 服务端仍对全公会推，由客户端自己决定要不要用。
 *   ⑤ GuildLongBuff.endTime 是「秒数」（客户端 startTimer(Number(endTime))），0 表示无计时器。
 *
 * 本地语义边界：房间是进程内内存态（重启归零）；队伍 = 1 名真玩家 + 最多 4 个伙伴（rooms.ts 的
 * rb-tf-* 佣兵），没有真实跨服匹配；startedAt 只用于把 canReady 置 0，不驱动任何战斗。
 */
import { readFileSync } from 'node:fs';
import { partnerCatalog, partnerPlayers } from './rooms.ts';
import type { PlayerRecord } from './store.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

const tableCache = new Map<string, Table>();

function table(name: string): Table {
  const hit = tableCache.get(name);
  if (hit) return hit;
  const raw = readFileSync(new URL('../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  const t = { head: (lines[0] ?? '').split(SEP), rows: lines.slice(2).map((l) => l.split(SEP)) };
  tableCache.set(name, t);
  return t;
}

function col(head: string[], row: string[], name: string, fallback = ''): string {
  const i = head.indexOf(name);
  if (i < 0) return fallback;
  const v = row[i];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}

/** key/value 两列表；**重复 key 取第一行**（MTLongConstData 有两个 mapId，客户端 getData 也取首行）。 */
const constCache = new Map<string, Map<string, string>>();

function constMap(name: string): Map<string, string> {
  const hit = constCache.get(name);
  if (hit) return hit;
  const t = table(name);
  const m = new Map<string, string>();
  for (const r of t.rows) {
    const k = col(t.head, r, 'key');
    if (k && !m.has(k)) m.set(k, col(t.head, r, 'value'));
  }
  constCache.set(name, m);
  return m;
}

export type GlScene = 'long' | 'ult';

export interface GlCfg {
  mapId: string;
  maxLv: number;
  bossDelayTime: number;
  /** 终极 Boss 的每日免费次数（长队没有这个 key → 0） */
  freeCount: number;
}

export function glCfg(scene: GlScene): GlCfg {
  const ult = scene === 'ult';
  const m = constMap(ult ? 'GuildUltConstantData.txt' : 'MTLongConstData.txt');
  const int = (k: string, d: number) => {
    const n = Number(m.get(k) ?? d);
    return Number.isFinite(n) ? n : d;
  };
  return {
    mapId: m.get('mapId') || (ult ? 'fbp006' : 'fns004'),
    maxLv: int('maxLv', 20),
    bossDelayTime: int('bossDelayTime', 5000),
    freeCount: m.has('challengeFreeCount') ? int('challengeFreeCount', 0) : 0,
  };
}

/** Buff 面板的一行（MTLongBuffData / GuildUltBuffData 列完全一致） */
export interface GlBuffRow {
  id: string;
  fromId: string;
  name: string;
  buffLv: number;
  mainAttr: string;
  mainAttrPars: string;
  levelUpCost: string;
  nextId: string;
  icon: string;
}

export function glBuffRows(scene: GlScene): GlBuffRow[] {
  const t = table(scene === 'ult' ? 'GuildUltBuffData.txt' : 'MTLongBuffData.txt');
  return t.rows.map((r) => ({
    id: col(t.head, r, 'id'),
    fromId: col(t.head, r, 'fromId'),
    name: col(t.head, r, 'name'),
    buffLv: Number(col(t.head, r, 'buffLv', '0')) || 0,
    mainAttr: col(t.head, r, 'mainAttr'),
    mainAttrPars: col(t.head, r, 'mainAttrPars'),
    levelUpCost: col(t.head, r, 'levelUpCost'),
    nextId: col(t.head, r, 'nextId'),
    icon: col(t.head, r, 'icon'),
  }));
}

/** 每个 buff 的初始形态：buffLv==0 的那一行（客户端也是这么建初始列表的） */
export function glBuffPayload(scene: GlScene) {
  const base = glBuffRows(scene).filter((r) => r.buffLv === 0);
  return {
    buffList: base.map((r, i) => ({ buffId: r.id || String(i + 1), buffLv: 0 })),
    attrs: [] as { attrName: string; attrNum: string }[],
    endTime: '0',
    count: 0,
    reCount: 0,
  };
}

// ---- 房间模型 ----

export const GL_TEAM_SIZE = 5;
export const GL_TEAM_MAX = 5;

/** 队伍：gid = 队伍拥有者的 playerId；members 是 5 个队位，'' = 空 */
export interface GlTeam {
  gid: string;
  members: string[];
}

export interface GlRoom {
  scene: GlScene;
  guildId: string;
  roomId: string;
  mapId: string;
  /** 公会会长 playerId（客户端只有 leaderId==selfId 才显示「开始」按钮） */
  leaderId: string;
  teams: GlTeam[];
  ready: string[];
  startedAt: number;
  /** 已开始的次数（终极 Boss 的免费次数按它递减） */
  starts: number;
}

const rooms = new Map<string, GlRoom>();

const keyOf = (scene: GlScene, guildId: string) => scene + ':' + guildId;

export function glRoomId(scene: GlScene, guildId: string): string {
  return (scene === 'ult' ? 'gu-' : 'gl-') + guildId;
}

function guildIdOf(p: PlayerRecord | null | undefined): string {
  return p?.guild?.id ? String(p.guild.id) : '';
}

function leaderOf(p: PlayerRecord): string {
  const g = p.guild;
  if (!g) return p.id;
  const lead = g.members.find((m) => m.rank === 1);
  return lead ? String(lead.id) : p.id;
}

/** 打开面板（1622/1802）时把公会房间物化出来，后续 1627 才有 roomId 可加。 */
export function glEnsureRoom(scene: GlScene, p: PlayerRecord): GlRoom | null {
  const gid = guildIdOf(p);
  if (!gid) return null;
  const k = keyOf(scene, gid);
  let r = rooms.get(k);
  if (!r) {
    const cfg = glCfg(scene);
    r = {
      scene, guildId: gid, roomId: glRoomId(scene, gid), mapId: cfg.mapId,
      leaderId: leaderOf(p), teams: [], ready: [], startedAt: 0, starts: 0,
    };
    rooms.set(k, r);
  }
  return r;
}

export function glRoomOf(scene: GlScene, p: PlayerRecord | null | undefined): GlRoom | null {
  const gid = guildIdOf(p);
  return gid ? rooms.get(keyOf(scene, gid)) ?? null : null;
}

export function glAllRooms(): GlRoom[] {
  return [...rooms.values()];
}

/** 无公会时也要回结构合法的空房（客户端不判空，直接读 ginfoList.length）。 */
export function glEmptyRoom(mapId = ''): Record<string, unknown> {
  return {
    roomId: '', playerInfo: [], ginfoList: [], mapId: mapId || glCfg('long').mapId,
    leaderId: '', ready: [], canReady: 0, freeCount: 0,
  };
}

// ---- 载荷 ----

export type GlView = Record<string, unknown>;

function pmOf(v: GlView): Record<string, unknown> {
  const pm = v['playerMsg'];
  return (pm ?? {}) as Record<string, unknown>;
}

function idOf(v: GlView): string {
  return String(pmOf(v)['id'] ?? '');
}

function viewsById(views: GlView[]): Map<string, GlView> {
  const m = new Map<string, GlView>();
  for (const v of views) {
    const id = idOf(v);
    if (id) m.set(id, v);
  }
  return m;
}

/** 伙伴 ViewPlayer（复用 rooms.partnerPlayers()：那边是不读背包/技能的佣兵快照）。 */
function partnerViewMap(): Map<string, GlView> {
  const m = new Map<string, GlView>();
  for (const v of partnerPlayers() as unknown as GlView[]) {
    const id = idOf(v);
    if (id) m.set(id, v);
  }
  return m;
}

/**
 * GuildLongRoomInfo：ginfoList 每队一条，playerInfo 是在房真玩家。
 * views = 同公会在线连接的 ViewPlayer（由 index.ts 的 guildViews 提供），
 * 伙伴走 rooms.partnerPlayers()，离线真玩家的队位直接跳过（客户端会当空位）。
 */
export function glRoomPayload(p: PlayerRecord | null, room: GlRoom | null, views: GlView[]) {
  const cfg = glCfg(room?.scene ?? 'long');
  if (!room) return glEmptyRoom(cfg.mapId);
  const byId = viewsById(views);
  const pv = partnerViewMap();
  const playerInfo: GlView[] = [];
  const ginfoList = room.teams.map((t, idx) => {
    let zhanli = 0;
    const vocations: string[] = [];
    for (const id of t.members) {
      if (!id) continue;
      const real = byId.get(id);
      const view = real ?? pv.get(id);
      if (!view) continue;
      const pm = pmOf(view);
      zhanli += Number(pm['zhanli'] ?? 0) || 0;
      // 「职业,种族」：客户端 split(',') 后按两个下标查职业图集
      vocations.push(String(pm['vocation'] ?? 0) + ',' + String(pm['race'] ?? 1));
      if (real && !playerInfo.some((x) => idOf(x) === id)) playerInfo.push(real);
    }
    return {
      gid: t.gid,
      vocations,
      zhanli,
      iszhuzhan: t.gid === room.leaderId ? 1 : 0,
      isrobot: 0,
      followGid: '',
      zhanliMax: zhanli,
      index: idx,
      daoshiZhanliMax: 0,
      daoshiLv: 0,
      addZhanli: 0,
      equipLv: 0,
    };
  });
  const freeCount = room.scene === 'ult' ? Math.max(0, cfg.freeCount - room.starts) : 0;
  void p;
  return {
    roomId: room.roomId,
    playerInfo,
    ginfoList,
    mapId: room.mapId,
    leaderId: room.leaderId,
    ready: room.ready,
    canReady: room.startedAt ? 0 : 1,
    freeCount,
  };
}

/** 1634/1814 AroundPlayer：某队的 5 个队位（真玩家 + 伙伴，按队位顺序） */
export function glTeamPlayers(scene: GlScene, p: PlayerRecord | null, views: GlView[], gid: string) {
  const room = p ? glRoomOf(scene, p) : null;
  if (!room) return { players: [] as GlView[] };
  const team = room.teams.find((t) => t.gid === gid);
  if (!team) return { players: [] as GlView[] };
  const byId = viewsById(views);
  const pv = partnerViewMap();
  const players: GlView[] = [];
  for (const id of team.members) {
    if (!id) continue;
    const view = byId.get(id) ?? pv.get(id);
    if (view) players.push(view);
  }
  return { players };
}

// ---- 队伍操作 ----

function freeSlots(t: GlTeam): number {
  return t.members.filter((x) => !x).length;
}

/** 入队/建房：已在房里就幂等返回；房间已开始或满 5 队则拒绝。 */
export function glJoin(scene: GlScene, p: PlayerRecord): { ok: boolean; room: GlRoom | null; reason: string } {
  const room = glEnsureRoom(scene, p);
  if (!room) return { ok: false, room: null, reason: 'no-guild' };
  if (room.startedAt) return { ok: false, room, reason: 'started' };
  if (room.teams.some((t) => t.gid === p.id)) return { ok: true, room, reason: 'already' };
  if (room.teams.length >= GL_TEAM_MAX) return { ok: false, room, reason: 'full' };
  const members: string[] = [p.id];
  while (members.length < GL_TEAM_SIZE) members.push('');
  room.teams.push({ gid: p.id, members });
  return { ok: true, room, reason: 'joined' };
}

/** 把伙伴放进自己队的第一个空位（1624/1804）。 */
export function glAddPartner(scene: GlScene, p: PlayerRecord, partnerId: string): boolean {
  const room = glRoomOf(scene, p);
  if (!room || room.startedAt) return false;
  if (!partnerCatalog().some((x) => x.gid === partnerId)) return false;
  const team = room.teams.find((t) => t.gid === p.id);
  if (!team || freeSlots(team) <= 0) return false;
  if (team.members.indexOf(partnerId) >= 0) return true;
  const i = team.members.findIndex((x) => !x);
  team.members[i] = partnerId;
  return true;
}

/** 把伙伴踢出自己队（1625/1805）。 */
export function glKickPartner(scene: GlScene, p: PlayerRecord, partnerId: string): boolean {
  const room = glRoomOf(scene, p);
  if (!room) return false;
  const team = room.teams.find((t) => t.gid === p.id);
  if (!team) return false;
  const i = team.members.indexOf(partnerId);
  if (i < 0) return false;
  team.members[i] = '';
  return true;
}

/** 退出自己的队位（1628/1808）：队长退出 = 整队消失，房里没人了连房间一起删。 */
export function glQuit(scene: GlScene, p: PlayerRecord): boolean {
  const room = glRoomOf(scene, p);
  if (!room) return false;
  let hit = false;
  room.teams = room.teams.filter((t) => {
    if (t.gid === p.id) { hit = true; return false; }
    return true;
  });
  for (const t of room.teams) {
    const i = t.members.indexOf(p.id);
    if (i >= 0) { t.members[i] = ''; hit = true; }
  }
  if (!room.teams.length) rooms.delete(keyOf(scene, room.guildId));
  return hit;
}

/** 踢人 / 解散（1629/1809）：playerId 为空 = 解散整个房间。 */
export function glKick(scene: GlScene, p: PlayerRecord, targetId: string): { ok: boolean; disbanded: boolean } {
  const room = glRoomOf(scene, p);
  if (!room) return { ok: false, disbanded: false };
  if (!targetId) {
    rooms.delete(keyOf(scene, room.guildId));
    return { ok: true, disbanded: true };
  }
  let hit = false;
  room.teams = room.teams.filter((t) => {
    if (t.gid === targetId) { hit = true; return false; }
    return true;
  });
  for (const t of room.teams) {
    const i = t.members.indexOf(targetId);
    if (i >= 0) { t.members[i] = ''; hit = true; }
  }
  if (!room.teams.length) rooms.delete(keyOf(scene, room.guildId));
  return { ok: hit, disbanded: false };
}

/** 开始（1631/1811）：只有会长（leaderId）能开；已开始的房间不再重复计数。 */
export function glStart(scene: GlScene, p: PlayerRecord): { ok: boolean; reason: string } {
  const room = glRoomOf(scene, p) ?? glEnsureRoom(scene, p);
  if (!room) return { ok: false, reason: 'no-guild' };
  if (room.leaderId !== p.id) return { ok: false, reason: 'not-leader' };
  if (!room.startedAt) {
    room.startedAt = Date.now();
    room.starts += 1;
  }
  return { ok: true, reason: 'started' };
}

/** 测试用：清空所有房间。 */
export function glReset(): void {
  rooms.clear();
}
