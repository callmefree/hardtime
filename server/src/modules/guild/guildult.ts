import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 136 轮：公会终极 Boss（GuildUltBoss）剩余 9 号：1801 / 1806 / 1810 / 1812 / 1818 / 1819 / 1821 / 1823 / 1824。
 *
 * 整段 hot-only：proto/msgmap.json（旧表）没有这 9 个号 → index.ts 里每个 handler 先判 isHot()。
 * 房间/队伍/准备/开始这套 infra 由第 84 轮的 server/src/guildlong.ts 提供（scene='ult'），
 * 本轮只补 5 个载荷构造器 + 3 处进程内台账（buff 升级链、预奖励领取状态、升级日志）。
 *
 * 客户端硬约束（逐条读 client-hot，违反即崩或面板不可达）：
 *   ① 1801 GuildUltBossInfo.status 只取 1/2/3，且 GuildUltBossCreateDlg.onShowAward 把 status 当
 *      preRewards 下标用：1=spUnFinshed、2=UISpineEffectComp（**只有 2 才绑 C2S_1824**）、3=spCompleted。
 *      所以本仓库默认回 2（可领取）：否则 1824 在真机上永远发不出去，1801/1824 两号都无法验收。
 *      1824 领取后台账置 3（进程内，不写存档、不发奖励、不扣次数），重启复位 —— 这是
 *      「只读不发放」与「可点可验收」的折中，不是 bug。
 *   ② 1801.closeTime 是毫秒残量（TimerComp.startTimer 按 ms 分档）；1819 的两个 *Time 与 1821 的 it 同理。
 *   ③ 1812 GuildLongRoomList.room 恒非空（客户端 setData 收到 undefined 立刻炸）；
 *      Room.playersNum 必须等于 playerInfo.length 且 ≤5（renderListItem 按 for(t=0;t<5;t++) 取位）。
 *      Room.playerInfo 是 ViewPlayer，客户端读 playerMsg.currSkillIndex 查职业图集
 *      TalentsDuty[vocation][currSkillIndex] —— playerMsgOf 不填它，所以这里显式补 0..2 并 clamp vocation。
 *   ④ 1819 GuildLongRank 的 guildRank / personRank / innerRank 三个子消息必须都在，且三个 repeated
 *      必须已定义（空也必须是数组，不能 undefined）：onShowRankInfo 一次性判四个字段。
 *      GuildLongRankInfo.lv 必须是合法公会等级（renderGuildItem 用 GuildData.getData(lv) 取 maxMember）。
 *   ⑤ 1821 只在房间已开始（startedAt>0）时回帧；回 it=0 会让客户端立刻关面板并弹 SCRIPTFANYI000936。
 *   ⑥ 1823 TrialFieldListInfo.bosslist 恒非空（客户端 .reverse()），每行 strValue3 必须是有效
 *      GuildUltBuffData 行 id（renderItem 用 getData(strValue3).name，无效 id 直接 TypeError）。
 *   ⑦ 1806 / 1818 在 hot 表没有 resp 类型 → 只能回 code 帧（ackCode），写字面量 ctx.send 会让
 *      deadSends 门禁红；反过来 1810 必须 ctx.send(1810, null, 0, uuid)（空载荷不查类型，且能计 s2cSent）。
 *
 * 诚实边界：Boss 不打、不出奖励、不发称号；buff 升级只扣绑钻（p.gold 顶替 10004）不写属性；
 * 排行榜恒 1 行（本公会/自己），伤害是等级曲线合成值；房间列表恒 1 行（本仓库模型是「每公会一个房间」）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { glBuffAttrs, glBuffRows, glCfg, glEnsureRoom, glRoomOf, type GlBuffRow, type GlRoom, type GuildBuffBonus } from './guildlong.ts';
import { playerMsgOf, viewPlayerOf } from '../../core/playerview.ts';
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

let ultConstCache: Map<string, string> | null = null;

/** GuildUltConstantData.txt 是 key/value 两列；重复 key 取首行（与 guildlong.constMap 同口径）。 */
function ultConstMap(): Map<string, string> {
  if (ultConstCache) return ultConstCache;
  const t = table('GuildUltConstantData.txt');
  const m = new Map<string, string>();
  for (const r of t.rows) {
    const k = col(t.head, r, 'key');
    if (k && !m.has(k)) m.set(k, col(t.head, r, 'value'));
  }
  ultConstCache = m;
  return m;
}

export function ultConst(key: string, fallback = ''): string {
  return ultConstMap().get(key) ?? fallback;
}

/** GuildUltConstantData.bossIds 的四条（客户端 MonsterData / FubenBossConfig 都有行）。 */
export function ultBossIds(): string[] {
  return ultConst('bossIds')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

export function ultBossId(): string {
  return ultBossIds()[0] ?? 'G_bp002001';
}

/** 每日免费挑战次数（1801.freeCount 与 1802/1813 的 freeCount 同源）。 */
export function ultFreeCount(): number {
  const n = Number(ultConst('challengeFreeCount', '3'));
  return Number.isFinite(n) ? n : 3;
}

/** 挑战花费（绑钻）；1801 里 freeCount=0 时客户端显示的文案用它。 */
export function ultChallengeCost(): number {
  const n = Number(ultConst('challengeCosts', '50'));
  return Number.isFinite(n) ? n : 50;
}

// ---- 进程内台账（重启复位；不写玩家存档）----

export interface UltLogEntry {
  playerId: string;
  playerName: string;
  /** buff 组（GuildUltBuffData.fromId，1..6） */
  group: string;
  /** 升级后命中的 GuildUltBuffData 行 id（1823 的 strValue3） */
  buffId: string;
  lv: number;
  at: number;
}

export interface UltState {
  /** 预奖励状态：1 未达成 / 2 可领取（默认）/ 3 已领取。见文件头 ①。 */
  claimed: number;
  /** 每组 buff 当前命中的行 id（缺省 = 该组 buffLv==0 的初始行） */
  buff: Record<string, string>;
  log: UltLogEntry[];
}

const ultStates = new Map<string, UltState>();

function guildIdOf(p: PlayerRecord | null | undefined): string {
  return p?.guild?.id ? String(p.guild.id) : '';
}

export function ultStateOf(p: PlayerRecord | null | undefined): UltState | null {
  const gid = guildIdOf(p);
  if (!gid || !p?.guild) return null;
  let st = ultStates.get(gid);
  if (!st) {
    // batch26h TC-020：优先读存档 guild.ultBuff（1818 落盘），缺省 claimed=2/空 buff。
    const saved = p.guild.ultBuff;
    st = { claimed: saved?.claimed ?? 2, buff: saved?.buff ?? {}, log: saved?.log ?? [] };
    ultStates.set(gid, st);
  }
  p.guild.ultBuff = st;
  return st;
}

/** 测试用：清空台账。 */
export function ultReset(): void {
  ultStates.clear();
}

// ---- buff 表辅助 ----

function ultBuffById(): Map<string, GlBuffRow> {
  const m = new Map<string, GlBuffRow>();
  for (const r of glBuffRows('ult')) if (r.id) m.set(r.id, r);
  return m;
}

/** 每组（fromId）的初始行 = 该组 buffLv==0 的那一行。 */
export function ultBuffBaseRows(): GlBuffRow[] {
  return glBuffRows('ult').filter((r) => r.buffLv === 0 && r.id);
}

// ---- 1801 ----

/** 当日 24 点（本地时区）的毫秒残量，client-hot 直接塞给 TimerComp.startTimer(ms)。 */
export function ultCloseMs(now = Date.now()): number {
  const d = new Date(now);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
  return Math.max(0, end - now);
}

export function ultBossInfoPayload(p: PlayerRecord | null) {
  const room = p ? glRoomOf('ult', p) : null;
  const st = p ? ultStateOf(p) : null;
  return {
    bossId: ultBossId(),
    closeTime: String(ultCloseMs()),
    status: st ? st.claimed : 2,
    freeCount: Math.max(0, ultFreeCount() - (room?.starts ?? 0)),
  };
}

// ---- 1806 ----

/** 伙伴技能方案（客户端回调忽略响应体，只判 code；方案下标 0..2）。 */
export function ultSkillProgram(p: PlayerRecord | null, d: Record<string, unknown> | null): boolean {
  if (!p) return false;
  const partnerId = String(d?.strValue ?? '');
  const idx = Number(d?.intValue ?? 0);
  if (!partnerId) return false;
  if (!Number.isFinite(idx) || idx < 0 || idx > 2) return false;
  return true;
}

// ---- 1810 ----

/** 房间内「准备」：把 playerId 放进 room.ready（去重），成功后由 index.ts 扇出 1813。 */
export function ultReady(p: PlayerRecord | null, d: Record<string, unknown> | null): { ok: boolean; reason: string; room: GlRoom | null } {
  const room = p ? glRoomOf('ult', p) : null;
  if (!p) return { ok: false, reason: 'no-player', room: null };
  if (!room) return { ok: false, reason: 'no-room', room: null };
  const roomId = String(d?.roomId ?? '');
  if (roomId && roomId !== room.roomId) return { ok: false, reason: 'wrong-room', room };
  if (room.startedAt) return { ok: false, reason: 'started', room };
  if (!room.ready.includes(p.id)) room.ready.push(p.id);
  return { ok: true, reason: 'ready', room };
}

// ---- 1812 ----

type View = Record<string, unknown>;

function idOfView(v: View): string {
  const pm = (v['playerMsg'] ?? {}) as Record<string, unknown>;
  return String(pm['id'] ?? '');
}

/**
 * Room.playerInfo 的一行：客户端按 TalentsDuty[vocation][currSkillIndex] 查图集，
 * playerMsgOf 没填 currSkillIndex，这里补上并 clamp（越界下标会拿到 undefined 图集名）。
 */
function roomViewOf(v: View): View {
  const pm = { ...((v['playerMsg'] ?? {}) as Record<string, unknown>) };
  const idx = Number(pm['currSkillIndex'] ?? 0);
  pm['currSkillIndex'] = Number.isFinite(idx) ? Math.min(2, Math.max(0, Math.trunc(idx))) : 0;
  const voc = Number(pm['vocation'] ?? 0);
  pm['vocation'] = Number.isFinite(voc) ? voc : 0;
  return { ...v, playerMsg: pm };
}

export function ultRoomRow(p: PlayerRecord | null, room: GlRoom | null, views: View[]) {
  const byId = new Map<string, View>();
  for (const v of views) {
    const id = idOfView(v);
    if (id) byId.set(id, v);
  }
  const playerInfo: View[] = [];
  if (room) {
    for (const t of room.teams) {
      for (const id of t.members) {
        if (!id) continue;
        const v = byId.get(id);
        if (v && !playerInfo.some((x) => idOfView(x) === id)) playerInfo.push(roomViewOf(v));
      }
    }
  }
  // 自己一定在列表里：客户端 rooms 列表为空会 setData(undefined) 崩，且 btnLookRoom 要能点
  if (p && !playerInfo.some((x) => idOfView(x) === p.id)) {
    playerInfo.push(roomViewOf(viewPlayerOf(p) as unknown as View));
  }
  const capped = playerInfo.slice(0, 5);
  return {
    roomId: room?.roomId ?? '',
    roomName: (p?.guild?.name ?? '') + ' 终极 Boss',
    zhanli: capped.reduce((s, v) => s + Number(((v['playerMsg'] ?? {}) as View)['zhanli'] ?? 0), 0),
    mapId: room?.mapId ?? glCfg('ult').mapId,
    allocationType: 0,
    join: 0,
    playerInfo: capped,
    leaderId: room?.leaderId ?? p?.id ?? '',
    playersNum: capped.length,
    ready: room?.ready ?? [],
    pwd: 0,
    canReady: room?.startedAt ? 0 : 1,
    myApplyStatus: 0,
    ceng: 0,
    teamMode: 0,
  };
}

export function ultRoomListPayload(p: PlayerRecord | null, views: View[]) {
  // 列表即「进入房间列表面板」：顺手把本公会房间物化出来，roomId 才不会为空
  // （客户端 btnLookRoom 会把 o.roomId 回传给 1813/1810，空串会让后续全部落空）。
  const room = p ? glEnsureRoom('ult', p) : null;
  return { mapId: room?.mapId ?? glCfg('ult').mapId, room: [ultRoomRow(p, room, views)] };
}

// ---- 1818 / 1817 ----

function harmOf(p: PlayerRecord | null): number {
  const pm = p ? (playerMsgOf(p) as unknown as View) : {};
  return Number(pm['zhanli'] ?? 0);
}

/** 伤害展示值：本仓库没有真战斗，用等级/战力曲线合成（保证非空字符串，客户端只当文本渲染）。 */
function hurtStringOf(p: PlayerRecord | null): string {
  return String(Math.max(1, harmOf(p) * 3));
}

/** 解析 "10004,10" 这类花费；10004 = 绑钻 → 本仓库用 p.gold 顶替（先例 server/src/fuwen.ts:286）。 */
function parseCost(raw: string): { currency: number; count: number } | null {
  const parts = String(raw || '').split(',');
  const currency = Number(parts[0]);
  const count = Number(parts[1]);
  if (!Number.isFinite(currency) || !Number.isFinite(count) || count <= 0) return null;
  return { currency, count };
}

/**
 * buff 升级（1818）：客户端点的是 buff 行上的 nextId，所以校验「目标 == 当前行的 nextId」，
 * 花费取**当前行**的 levelUpCost（与陈山/圣痕同一口径：成本写在当前等级那一行）。
 */
export function ultBuffUp(p: PlayerRecord | null, targetIdRaw: string): { ok: boolean; reason: string; group?: string; buffId?: string; lv?: number } {
  const st = p ? ultStateOf(p) : null;
  if (!p) return { ok: false, reason: 'no-player' };
  if (!st) return { ok: false, reason: 'no-guild' };
  const byId = ultBuffById();
  const base = ultBuffBaseRows();
  const currentIdOf = (group: string): string => {
    if (st.buff[group]) return st.buff[group];
    const b = base.find((r) => r.fromId === group);
    return b ? b.id : '';
  };
  const target = byId.get(String(targetIdRaw || ''));
  if (!target) return { ok: false, reason: 'invalid-target' };
  const group = target.fromId;
  const cur = byId.get(currentIdOf(group));
  if (!cur) return { ok: false, reason: 'no-base-row' };
  if (cur.nextId !== target.id) return { ok: false, reason: 'not-next' };
  const cost = parseCost(cur.levelUpCost);
  if (!cost) return { ok: false, reason: 'no-cost' };
  const have = cost.currency === 10004 ? Number(p.gold ?? 0) : Number(p.money ?? 0);
  if (have < cost.count) return { ok: false, reason: 'no-money' };
  if (cost.currency === 10004) { p.gold -= cost.count; addDiamondSpent(p, cost.count); }
  else p.money -= cost.count;
  st.buff[group] = target.id;
  st.log.push({ playerId: p.id, playerName: p.name, group, buffId: target.id, lv: target.buffLv, at: Date.now() });
  if (st.log.length > 40) st.log.splice(0, st.log.length - 40);
  return { ok: true, reason: 'up', group, buffId: target.id, lv: target.buffLv };
}

/**
 * Batch26F TC-026：终极 Boss Buff 当前档汇总（与 guildLongBuffBonus 同构，读 GuildUltBuffData）。
 * 1818 升级只扣 p.gold 并写进程内 ultStates 台账（见文件头诚实边界：不写存档、重启复位）。
 */
export function guildUltBuffBonus(p: PlayerRecord | null | undefined): GuildBuffBonus {
  const zero: GuildBuffBonus = { attackStrenVal: 0, magicStrenVal: 0, attackStrenRate: 0, magicStrenRate: 0, mingZhongRate: 0, baoJiRate: 0 };
  if (!p) return zero;
  const st = ultStateOf(p) ?? null;
  const byId = ultBuffById();
  const out = { ...zero };
  for (const base of ultBuffBaseRows()) {
    const cur = byId.get(st?.buff[base.fromId] ?? base.id) ?? base;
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

/** 1817 GuildLongBuff：buffList 按台账反映当前命中的行。
 *  Batch26F TC-026：attrs = 当前档汇总（不再恒空），与 combatStatsOf 同源 guildUltBuffBonus。 */
export function ultBuffPayload(p: PlayerRecord | null) {
  const st = p ? ultStateOf(p) : null;
  const byId = ultBuffById();
  const base = ultBuffBaseRows();
  const curRows = base.map((r) => byId.get(st?.buff[r.fromId] ?? r.id) ?? r);
  return {
    buffList: curRows.map((cur, i) => ({ buffId: cur.id || base[i].id, buffLv: cur.buffLv })),
    attrs: glBuffAttrs(curRows),
    endTime: '0',
    count: 0,
    reCount: 0,
  };
}

// ---- 1819 ----

export function ultRankPayload(p: PlayerRecord | null, views: View[]) {
  const g = p?.guild ?? null;
  const guildLv = Math.max(1, Number(g?.lv ?? 1) || 1);
  const guildHarm = Math.max(1, harmOf(p) * (g?.members.length ?? 1));
  const guildRows = [{
    rank: 1,
    name: g?.name ?? (p?.name ?? '冒险团'),
    lv: guildLv,
    personNumber: Math.max(1, g?.members.length ?? views.length ?? 1),
    harm: guildHarm,
  }];
  const arenaRow = (rank: number) => ({
    id: p?.id ?? '',
    name: p?.name ?? '',
    lv: p?.lv ?? 1,
    fight: harmOf(p),
    score: Math.max(0, (p?.lv ?? 1) * 10),
    isRobot: 0,
    rank,
    curTouxinag: String(((playerMsgOf(p ?? null) as unknown as View)['touxiangId'] ?? '')),
    curChenghao: '',
    playerInfo: p ? (viewPlayerOf(p) as unknown as View) : {},
    vocation: p?.vocation ?? 0,
    serverId: '1',
    fan: 0,
    tbcLv: 0,
    curTouXiangKuang: '',
    ascriptionSerId: '1',
    hurtString: hurtStringOf(p),
  });
  return {
    guildRank: { rankList: guildRows, myRank: 1 },
    personRank: { arenaRankPlayer: [arenaRow(1)], myRank: 1, myScore: Math.max(0, (p?.lv ?? 1) * 10), maxRank: 1 },
    innerRank: { arenaRankPlayer: [arenaRow(1)], myRank: 1, myScore: Math.max(0, (p?.lv ?? 1) * 10), maxRank: 1 },
    guildMaxHurt: guildHarm,
    guildMaxHurtTime: '',
    guildName: g?.name ?? '',
    playerMsg: playerMsgOf(p ?? ({ id: '', name: '', lv: 1 } as unknown as PlayerRecord)),
    playerGuild: g?.name ?? '',
    playerHurt: harmOf(p) * 3,
    playerHurtTime: '',
    verNum: 1,
  };
}

// ---- 1821 ----

/** 开局准备倒计时（客户端 getConstantIntVal("FubenReadyTime") = 20000 ms）。 */
export const ULT_READY_MS = 20000;

export function ultLeftMs(p: PlayerRecord | null, now = Date.now()): number {
  const room = p ? glRoomOf('ult', p) : null;
  if (!room || !room.startedAt) return 0;
  return Math.max(0, ULT_READY_MS - (now - room.startedAt));
}

// ---- 1823 ----

export function ultBuffRecordPayload(p: PlayerRecord | null) {
  const st = p ? ultStateOf(p) : null;
  const base = ultBuffBaseRows();
  const rows = (st?.log ?? []).slice(-20).reverse().map((e) => ({
    strValue: e.playerName,
    strValue2: '-1',
    strValue3: e.buffId,
    intValue: e.lv,
  }));
  if (!rows.length) {
    rows.push({
      strValue: p?.name ?? '',
      strValue2: '-1',
      strValue3: base[0]?.id ?? '100',
      intValue: 0,
    });
  }
  return { bosslist: rows };
}

// ---- 1824 ----

/** 预奖励领取：只有当前 ==2 时置 3；回「领取后的状态」。 */
export function ultClaim(p: PlayerRecord | null): number {
  const st = p ? ultStateOf(p) : null;
  if (!st) return 2;
  if (st.claimed === 2) st.claimed = 3;
  return st.claimed;
}

/** 房间内「免费次数」快照（1801/1802 同源）。 */
export function ultRoomFreeCount(p: PlayerRecord | null): number {
  const room = p ? glRoomOf('ult', p) : null;
  return Math.max(0, ultFreeCount() - (room?.starts ?? 0));
}

