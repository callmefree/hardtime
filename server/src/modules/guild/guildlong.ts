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
import { existsSync, readFileSync } from 'node:fs';
import { partnerCatalog, partnerPlayers } from '../shared/room/rooms.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

const tableCache = new Map<string, Table>();

function table(name: string): Table {
  const hit = tableCache.get(name);
  if (hit) return hit;
  // Batch26F 返工（CI 干净树）：server/data/config 为 gitignored，干净 checkout 无表时返回空表而非导入/调用期抛错。
  // 有表时行为不变；缺表时 constMap/glBuffRows 为空，guildLongBuffBonus 回全零。
  const url = new URL('../../../data/config/' + name, import.meta.url);
  if (!existsSync(url)) {
    const empty: Table = { head: [], rows: [] };
    tableCache.set(name, empty);
    return empty;
  }
  const raw = readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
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

/** 汇总行 -> 客户端 GuildLongBuff.attrs（attrName/attrNum 字符串）。数值原样透传表值（Rate 是小数、Val 是整数）。 */
export function glBuffAttrs(rows: GlBuffRow[]): { attrName: string; attrNum: string }[] {
  return rows.filter((r) => r.mainAttr).map((r) => ({ attrName: r.mainAttr, attrNum: String(r.mainAttrPars ?? '') }));
}

/**
 * Batch26F TC-026：公会长队 Buff 当前档汇总（无公会/无行回全零）。
 * MTLongBuffData 6 系（fromId 1..6）：attackStrenVal/magicStrenVal（固定值）+
 * attackStrenRate/magicStrenRate/mingZhongRate/baoJiRate（小数率）。
 * combatstat.combatStatsOf 实时调用本函数叠加进面板（不改伤害公式其余部分）。
 */
export interface GuildBuffBonus {
  attackStrenVal: number;
  magicStrenVal: number;
  attackStrenRate: number;
  magicStrenRate: number;
  mingZhongRate: number;
  baoJiRate: number;
}

export function guildLongBuffBonus(p: PlayerRecord | null | undefined): GuildBuffBonus {
  const zero: GuildBuffBonus = { attackStrenVal: 0, magicStrenVal: 0, attackStrenRate: 0, magicStrenRate: 0, mingZhongRate: 0, baoJiRate: 0 };
  const gid = p ? guildIdOf(p) : '';
  if (!p || !gid) return zero;
  const out = { ...zero };
  for (const base of glBuffRows('long').filter((r) => r.buffLv === 0)) {
    const cur = glBuffCurRow(gid, base.fromId) ?? base;
    const v = Number(cur.mainAttrPars) || 0;
    if (cur.mainAttr === 'attackStrenVal') out.attackStrenVal += v;
    else if (cur.mainAttr === 'magicStrenVal') out.magicStrenVal += v;
    else if (cur.mainAttr === 'attackStrenRate') out.attackStrenRate += v;
    else if (cur.mainAttr === 'magicStrenRate') out.magicStrenRate += v;
    else if (cur.mainAttr === 'mingZhongRate') out.mingZhongRate += v;
    else if (cur.mainAttr === 'baoJiRate') out.baoJiRate += v;
  }
  return out;
}

/** 别名：compat 探针/旧导入（Batch26F TC-026）。 */
export const glGuildBuffBonus = guildLongBuffBonus;

/** 每个 buff 的初始形态：buffLv==0 的那一行（客户端也是这么建初始列表的）。
 *  Batch26F TC-026：attrs 不再恒空——基行（lv0）亦按表下发（pars=0）。 */
export function glBuffPayload(scene: GlScene) {
  const base = glBuffRows(scene).filter((r) => r.buffLv === 0);
  return {
    buffList: base.map((r, i) => ({ buffId: r.id || String(i + 1), buffLv: 0 })),
    attrs: glBuffAttrs(base),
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

/** 伙伴 ViewPlayer（rooms.partnerPlayers(owner)：同一账号其他角色的真实快照）。 */
function partnerViewMap(owner?: PlayerRecord | null): Map<string, GlView> {
  const m = new Map<string, GlView>();
  for (const v of partnerPlayers(owner ?? undefined) as unknown as GlView[]) {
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
  const pv = partnerViewMap(p);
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
  const pv = partnerViewMap(p);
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
  if (!partnerCatalog(p).some((x) => x.gid === partnerId)) return false;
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

// ---- 第 139 轮：Buff 升级台账 + 房间列表 / 准备 / 伙伴方案 / 排行榜 ----

/**
 * 1638 长队 Buff 升级（IdMsg{str = 当前档行 id}）。
 * MTLongBuffData 每系 21 级（buffLv 0..20），行的 nextId 指向下一档，末档 nextId 为空 = 满级。
 * 客户端 GuildLongBuffDlg 的绑定：i.nextId 存在才发包，否则本地弹「已满级」文本；
 * 所以服务端也必须用 nextId 判满级（不能只看 buffLv）。
 */
const buffState = new Map<string, Record<string, string>>();

export function glBuffLedger(gid: string): Record<string, string> {
  const k = 'long:' + gid;
  let m = buffState.get(k);
  if (!m) { m = {}; buffState.set(k, m); }
  return m;
}

/** 某系当前所在行：台账里有就用台账，否则用 buffLv==0 的首档行。 */
function glBuffCurRow(gid: string, fromId: string): GlBuffRow | null {
  const rows = glBuffRows('long');
  const cur = glBuffLedger(gid)[fromId];
  if (cur) {
    const hit = rows.find((r) => r.id === cur);
    if (hit) return hit;
  }
  return rows.find((r) => r.fromId === fromId && r.buffLv === 0) ?? null;
}

/** 1637 的真实载荷：buffList 每项 buffId = 当前档行 id（客户端 getData(MTLongBuffData, buffId) 反查）。
 *  count = 玩家当前持有的升级材料数量（客户端拿它和 levelUpCost[0][1] 比大小决定红/绿）。 */
export function glBuffInfoPayload(scene: GlScene, p: PlayerRecord | null, countOf: (tempId: string) => number) {
  const gid = guildIdOf(p);
  const base = glBuffRows(scene).filter((r) => r.buffLv === 0);
  const buffList = base.map((r, i) => {
    const cur = scene === 'long' && gid ? glBuffCurRow(gid, r.fromId) : r;
    const row = cur ?? r;
    return { buffId: row.id || String(i + 1), buffLv: row.buffLv };
  });
  const first = base.length ? base[0].levelUpCost.split(',').map((x) => Number(x) || 0) : [0, 0];
  const tempId = String(first[0] ?? 0);
  // Batch26F TC-026：attrs = 当前档各系行 mainAttr/mainAttrPars（客户端 onRefreshAtt 按名分组展示）。
  const curRows = base.map((r, i) => {
    const cur = scene === 'long' && gid ? glBuffCurRow(gid, r.fromId) : r;
    return cur ?? r;
  });
  return {
    buffList,
    attrs: glBuffAttrs(curRows),
    endTime: '0',
    count: tempId ? countOf(tempId) : 0,
    reCount: 0,
  };
}

export interface GlBuffUpResult {
  ok: boolean;
  reason: string;
  from: string;
  to: string;
  cost: { tempId: string; count: number } | null;
}

/** 1638：升级某一系 Buff。cost 取「当前档那一行」的 levelUpCost（列 1 = 材料 tempId，列 2 = 数量）。 */
export function glBuffUp(
  scene: GlScene,
  p: PlayerRecord | null,
  buffIdRaw: string,
  countOf: (tempId: string) => number,
  consume: (need: { tempId: string; count: number }[]) => boolean,
): GlBuffUpResult {
  const fail = (reason: string, from = '', to = ''): GlBuffUpResult => ({ ok: false, reason, from, to, cost: null });
  if (!p) return fail('no-player');
  const gid = guildIdOf(p);
  if (!gid) return fail('no-guild');
  const rows = glBuffRows(scene);
  const row = rows.find((r) => r.id === buffIdRaw);
  if (!row) return fail('bad-buff');
  if (!row.nextId) return fail('max-lv', row.id, row.id);
  const next = rows.find((r) => r.id === row.nextId);
  if (!next) return fail('no-next', row.id, row.nextId);
  const parts = row.levelUpCost.split(',');
  const tempId = String(parts[0] ?? '');
  const count = Number(parts[1] ?? 0) || 0;
  const need = tempId && count > 0 ? { tempId, count } : null;
  if (need && countOf(need.tempId) < need.count) return { ok: false, reason: 'no-item', from: row.id, to: row.id, cost: need };
  if (need) consume([need]);
  glBuffLedger(gid)[row.fromId] = next.id;
  return { ok: true, reason: 'ok', from: row.id, to: next.id, cost: need };
}

/** 第 139 轮：1632 GuildLongRoomList 的房间行。
 *  客户端 renderListItem 只用 playerInfo[t]（t < playersNum），所以 playersNum 必须等于 playerInfo 长度；
 *  playerMsg.currSkillIndex 必须是 0..2（客户端拿它查头像图集）。 */
export function glRoomListPayload(p: PlayerRecord | null, room: GlRoom | null, views: GlView[]) {
  const cfg = glCfg(room?.scene ?? 'long');
  if (!room) return { mapId: cfg.mapId, room: [] as GlView[] };
  const byId = viewsById(views);
  const pv = partnerViewMap(p);
  const playerInfo: GlView[] = [];
  let zhanli = 0;
  for (const t of room.teams) {
    for (const id of t.members) {
      if (!id) continue;
      const real = byId.get(id);
      const view = real ?? pv.get(id);
      if (!view) continue;
      const pm = pmOf(view);
      zhanli += Number(pm['zhanli'] ?? 0) || 0;
      if (real && !playerInfo.some((x) => idOf(x) === id)) {
        const pmCopy = { ...pm, currSkillIndex: playerInfo.length % 3 };
        playerInfo.push({ ...view, playerMsg: pmCopy });
      }
    }
  }
  const row: GlView = {
    roomId: room.roomId,
    roomName: '公会队伍',
    zhanli,
    mapId: room.mapId || cfg.mapId,
    allocationType: 0,
    join: room.startedAt ? 0 : 1,
    playerInfo,
    leaderId: room.leaderId,
    playersNum: playerInfo.length,
    ready: room.ready,
    pwd: 0,
    canReady: room.startedAt ? 0 : 1,
  };
  return { mapId: room.mapId || cfg.mapId, room: [row] };
}

/** 1630 JoinRoom{mapId,roomId,type}：客户端 btnReady 的唯一发包点，语义是「我准备好了」。 */
export function glReady(scene: GlScene, p: PlayerRecord | null): { ok: boolean; reason: string; room: GlRoom | null } {
  if (!p) return { ok: false, reason: 'no-player', room: null };
  const room = glRoomOf(scene, p) ?? glEnsureRoom(scene, p);
  if (!room) return { ok: false, reason: 'no-guild', room: null };
  if (room.startedAt) return { ok: false, reason: 'started', room };
  if (!room.ready.includes(p.id)) room.ready.push(p.id);
  return { ok: true, reason: 'ready', room };
}

/** 1626 IntStrMsg{strValue 伙伴 id, intValue 方案下标}：只记「某伙伴用了第几套技能方案」。 */
const partnerPrograms = new Map<string, number>();

export function glSetPartnerProgram(scene: GlScene, p: PlayerRecord | null, partnerId: string, idxRaw: number): boolean {
  if (!p || !partnerId) return false;
  const room = glRoomOf(scene, p);
  if (!room) return false;
  const inRoom = room.teams.some((t) => t.members.indexOf(partnerId) >= 0);
  if (!inRoom) return false;
  const idx = Number.isFinite(idxRaw) ? Math.max(0, Math.trunc(idxRaw)) : 0;
  partnerPrograms.set(guildIdOf(p) + ':' + partnerId, idx);
  return true;
}

export function glPartnerProgramOf(gid: string, partnerId: string): number {
  return partnerPrograms.get(gid + ':' + partnerId) ?? 0;
}

/** 1639 GuildLongRank：三个子榜（公会榜 / 伤害榜 / 会内榜）都必须存在，行内 playerInfo.playerMsg 必需。
 *  公会行 lv 会进 FamilyData 查 maxCount（客户端无判空）→ 夹在 1..10。 */
export function glRankPayload(p: PlayerRecord | null, views: GlView[]) {
  const g = p?.guild;
  const gid = g?.id ?? '';
  const rows: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const v of views) {
    const id = idOf(v);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    rows.push(rankRowOf(v, 0));
  }
  if (!rows.length && p) rows.push(rankRowOf(partnerViewMap().get('') ?? ({} as GlView), 0));
  // 榜面至少 3 行：不足时用同一份 ViewPlayer 造占位行（playerMsg 完整，客户端不会崩）
  const baseView = views[0] ?? null;
  let i = 0;
  while (rows.length < 3) {
    const v = baseView ?? ({} as GlView);
    const pm = pmOf(v);
    const clone: GlView = {
      ...v,
      playerMsg: {
        ...pm,
        id: String(pm['id'] ?? 'gl-rank') + '-r' + (++i),
        name: String(pm['name'] ?? 'gl-rank'),
      },
      hurtString: '0',
    };
    rows.push(rankRowOf(clone, 0));
  }
  rows.sort((a, b) => Number(b['score'] ?? 0) - Number(a['score'] ?? 0));
  rows.forEach((r, idx) => { r['rank'] = idx + 1; });
  const myRank = rows.findIndex((r) => String((r['id'] as string) ?? '') === String(p?.id ?? '')) + 1;
  const guildLv = Math.min(10, Math.max(1, Number(g?.lv ?? 1) || 1));
  const members = g?.members ?? [];
  const guildRow = {
    rank: 1,
    name: g?.name ?? '未入会',
    lv: guildLv,
    personNumber: members.length,
    harm: members.reduce((n, m) => n + (Number(m.zhanli) || 0), 0),
  };
  return {
    guildRank: { rankList: [guildRow], myRank: g ? 1 : 0 },
    personRank: { arenaRankPlayer: rows, myRank: myRank > 0 ? myRank : 0 },
    innerRank: { arenaRankPlayer: rows, myRank: myRank > 0 ? myRank : 0 },
    guildMaxHurt: guildRow.harm,
    guildMaxHurtTime: '0',
    guildName: g?.name ?? '',
    playerGuild: g?.name ?? '',
    playerHurt: 0,
    playerHurtTime: '0',
    verNum: 1,
  };
}

/** ArenaRankPlayer 行：playerInfo 必须是完整 ViewPlayer（客户端解引用 playerInfo.playerMsg）。 */
function rankRowOf(v: GlView, extra: number): Record<string, unknown> {
  const pm = pmOf(v);
  const score = Number(pm['zhanli'] ?? 0) || 0;
  return {
    id: String(pm['id'] ?? ''),
    name: String(pm['name'] ?? ''),
    lv: Number(pm['lv'] ?? 0) || 0,
    fight: score,
    score: score + extra,
    isRobot: 0,
    rank: 0,
    vocation: Number(pm['vocation'] ?? 0) || 0,
    serverId: '1',
    playerInfo: v,
    hurtString: String(score),
  };
}

/** 测试用：清空 Buff 台账与伙伴方案。 */
export function glBuffReset(): void {
  buffState.clear();
  partnerPrograms.clear();
}

// ---- 第 207 轮：公会龙 / 终极 Boss 的真实战斗场景与伤害台账（1640/1820 的唯一数据源） ----

/**
 * 场景 → 战斗地图。`MTLongConstData` 有两行 mapId（`fns004` 时光之墓 / `fns003` 外域时光之墓），
 * 客户端 `GuildLongManager.longMapId` 取首行（`fns004`），两行属同一场景所以都认；终极 Boss 取 `GuildUltConstantData.mapId`（`fbp006`）。
 * 这三张图在 `FubenBossConfig` 里都有真实 boss 行（fns003/fns004 → `Mt_Bs5003001`，fbp006 → `G_bp002001..004`），
 * 但 `FubenConfig.boss` 列全空 ⇒ 必须按 `FubenBossConfig` 刷怪，否则一只怪都不会出现（1640/1820 也就永远没有伤害可发）。
 */
export function glSceneOfMap(mapId: string): GlScene | null {
  const m = String(mapId ?? '').trim();
  if (!m) return null;
  if (m === glCfg('ult').mapId) return 'ult';
  return m === 'fns003' || m === 'fns004' || m === glCfg('long').mapId ? 'long' : null;
}

/** 伤害台账：key = `scene:guildId`，value = {playerId: 本场累计真实扣血}。进程内内存态，进图复位。 */
const dmgLedger = new Map<string, Record<string, number>>();

function dmgOf(scene: GlScene, gid: string): Record<string, number> {
  const k = scene + ':' + gid;
  let m = dmgLedger.get(k);
  if (!m) {
    m = {};
    dmgLedger.set(k, m);
  }
  return m;
}

/** 进 Boss 图时复位本场伤害（客户端 GuildLongPopDlg 的「本次造成伤害」口径）。 */
export function glDmgReset(scene: GlScene, p: PlayerRecord | null | undefined): void {
  if (!p) return;
  dmgOf(scene, guildIdOf(p))[p.id] = 0;
}

/** C2S_111 真实扣血入账；返回累计值（非法/非正伤害不计）。 */
export function glDmgAdd(scene: GlScene, p: PlayerRecord | null | undefined, hurt: unknown): number {
  if (!p) return 0;
  const n = Number(hurt);
  const rec = dmgOf(scene, guildIdOf(p));
  if (!Number.isFinite(n) || n <= 0) return rec[p.id] ?? 0;
  rec[p.id] = Math.min(1e15, (rec[p.id] ?? 0) + Math.trunc(n));
  return rec[p.id];
}

/** 读本场累计伤害（不发帧时也用来判断是否有真实数据）。 */
export function glDmgOf(scene: GlScene, p: PlayerRecord | null | undefined): number {
  if (!p) return 0;
  return dmgOf(scene, guildIdOf(p))[p.id] ?? 0;
}

/** 测试用：清空伤害台账。 */
export function glDmgResetAll(): void {
  dmgLedger.clear();
}
