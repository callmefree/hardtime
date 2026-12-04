// 第 83 轮：纷争魔塔（GuildMoTa）—— 报名 / 战场信息 / 广播 / 队伍 / 结算 / 目标追踪 / 击杀榜
//
// 客户端硬约束（读 client-hot 源码定下来的）：
//  ① GuildMoTaStage 枚举 sign=0 / preMatch=1 / mainMatch=2 / rest=3 / mainReady=4，
//     GuildMoTaItem.setData 按它 switch，onShowDate 用 30 - closeTime/1e3/60 画进度条
//     → 1401.closeTime 是「剩余毫秒」的字符串，且必须 < 30 分钟才不会让进度变负。
//  ② GuildMoTaMainView.showBossInfo 读 moTaCeng / playerScore / guildScore / leftime(秒) /
//     addScore / playerInfo[] / bossInfo[] / ResInfo[]；leftime 交给 Timer.startTimer(秒)。
//  ③ GuildMoTaMainView.showBroadcast 直接取 e.guildMoTaBroadcast.length（不判空）
//     → 1420 必须发数组，空也要发 []。
//  ④ GuildMoTaManager.updatePlayerPos（1426 Str2Msg）读 strValue=x / strValue2=y；
//     onUpdateTargetPos（1427 Int2StrMsg）读 intValue=x / intValue2=y。
//  ⑤ GuildMoTaApplyDlg 把 1403.players 按 3 个一组切页，每项当 ViewPlayer 用；
//     GuildMoTaDataDlg 读 1424.guildHramRank。
//  ⑥ 1164 PVPKillRankList 给 PVPKillMostView 显示击杀榜（playerId / name / killCount）。
import { readFileSync } from 'node:fs';
import { playerMsgOf, viewPlayerOf, zhanliOf } from '../../../core/playerview.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

const tableCache = new Map<string, Table>();

function table(name: string): Table {
  const hit = tableCache.get(name);
  if (hit) return hit;
  const url = new URL('../../../../data/config/' + name, import.meta.url);
  const raw = readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  const head = (lines[0] ?? '').split(SEP);
  const rows = lines.slice(2).map((l) => l.split(SEP));
  const t = { head, rows };
  tableCache.set(name, t);
  return t;
}

function col(head: string[], row: string[], name: string, fallback = ''): string {
  const i = head.indexOf(name);
  if (i < 0) return fallback;
  const v = row[i];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}

function int(v: string, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ---- 配置表 ----

/** MoTaData 的唯一一行（id = mota）：mapId 是预选赛图，first/second/threeFloorMap 是一二三层的战场图 */
export interface MotaRow {
  id: string;
  openWeek: string;
  mapId: string;
  firstFloorMap: string;
  secondFloorMap: string;
  threeFloorMap: string;
  guildNum: number;
  peopleNumber: string;
  guildCombatCount: number;
  guildTierCount: number;
}

let motaRowCache: MotaRow | null = null;

export function motaRow(): MotaRow {
  if (motaRowCache) return motaRowCache;
  const t = table('MoTaData.txt');
  const head = t.head;
  const row = t.rows.find((r) => col(head, r, 'id') === 'mota') ?? t.rows[0] ?? [];
  motaRowCache = {
    id: col(head, row, 'id', 'mota'),
    openWeek: col(head, row, 'openWeek'),
    mapId: col(head, row, 'mapId', 'fzmt001'),
    firstFloorMap: col(head, row, 'firstFloorMap', 'fzmtzs_001'),
    secondFloorMap: col(head, row, 'secondFloorMap', 'fzmtzs_002'),
    threeFloorMap: col(head, row, 'threeFloorMap', 'fzmtzs_003'),
    guildNum: int(col(head, row, 'guildNum'), 4),
    peopleNumber: col(head, row, 'peopleNumber', '5;25'),
    guildCombatCount: int(col(head, row, 'guildCombatCount'), 10),
    guildTierCount: int(col(head, row, 'guildTierCount'), 8),
  };
  return motaRowCache;
}

let constCache: Map<string, string> | null = null;

function constTable(): Map<string, string> {
  if (constCache) return constCache;
  const t = table('MoTaConstData.txt');
  const m = new Map<string, string>();
  for (const r of t.rows) {
    const k = col(t.head, r, 'key');
    if (k) m.set(k, col(t.head, r, 'value'));
  }
  constCache = m;
  return m;
}

export function motaConstStr(key: string, fallback = ''): string {
  const v = constTable().get(key);
  return v === undefined || v === '' ? fallback : v;
}

let mtConstCache: Map<string, string> | null = null;

/** MTConstData.txt 的 key/value 表（与 MoTaConstData 是两张不同的表：前者是客户端 MTConstData 面板常量）。
 *  第 263 轮新增：1697 的门图 id 只在这张表里（MTConstData.huodongfuben = S_f1022）；
 *  TBCConstData.huodongfuben 是另一回事（= 三个 TBC 活动图 S_f1019,S_f1020,S_f1021，见 actfuben.ts）。 */
function mtConstTable(): Map<string, string> {
  if (mtConstCache) return mtConstCache;
  const t = table('MTConstData.txt');
  const m = new Map<string, string>();
  for (const r of t.rows) {
    const k = col(t.head, r, 'key');
    if (k) m.set(k, col(t.head, r, 'value'));
  }
  mtConstCache = m;
  return m;
}

/** 第 263 轮：魔塔活动副本图 —— MTConstData 的 huodongfuben（= S_f1022 哀嚎试炼）。
 *  注：这里取到的图 id 是**真的被客户端用**的 —— client-hot/FubenView.ts 的 S2C_1697 handler 把
 *  payload.str 直接赋给 this.menId 并点亮 menNode，MTManager 另把它当 toast 播（SCRIPTFANYI000605）。
 *  与 mota.ts 早期「客户端不解析内容」的结论不同（那条只对 1421 的广播体成立）。 */
export function mtGateFubenMapId(): string {
  return mtConstTable().get('huodongfuben') ?? '';
}

export function motaConstInt(key: string, fallback = 0): number {
  const v = constTable().get(key);
  return v === undefined ? fallback : int(v, fallback);
}

/** x,y 坐标串（"62,42;160,45;..." 取第 index 个） */
export function motaPoint(key: string, index: number, fallback: [number, number] = [62, 42]): [number, number] {
  const raw = motaConstStr(key);
  const parts = raw.split(';').map((s) => s.trim()).filter(Boolean);
  const pick = parts[index % Math.max(1, parts.length)] ?? '';
  const xy = pick.split(',');
  if (xy.length < 2) return fallback;
  return [int(xy[0], fallback[0]), int(xy[1], fallback[1])];
}

export interface MotaBossRow {
  bossTid: string;
  name: string;
  mapId: string;
  bossRid: string;
  bossHp: number;
  bossRefresh: number;
  produceScore: number;
}

let bossRowsCache: MotaBossRow[] | null = null;

export function motaBossRows(): MotaBossRow[] {
  if (bossRowsCache) return bossRowsCache;
  const t = table('MoTaBossData.txt');
  bossRowsCache = t.rows
    .map((r) => ({
      bossTid: col(t.head, r, 'bossTid'),
      name: col(t.head, r, 'name'),
      mapId: col(t.head, r, 'mapId'),
      bossRid: col(t.head, r, 'bossRid'),
      bossHp: int(col(t.head, r, 'bossHp')),
      bossRefresh: int(col(t.head, r, 'bossRefresh')),
      produceScore: int(col(t.head, r, 'produceScore')),
    }))
    .filter((b) => b.bossTid.length > 0);
  return bossRowsCache;
}

export function motaBossRowsOf(mapId: string): MotaBossRow[] {
  return motaBossRows().filter((b) => b.mapId === mapId);
}

export interface MotaCollectRow {
  id: string;
  layer: number;
  x: number;
  y: number;
  name: string;
  icon: string;
  showType: number;
}

let collectCache: MotaCollectRow[] | null = null;

export function motaCollectRows(): MotaCollectRow[] {
  if (collectCache) return collectCache;
  const t = table('MoTaCollectData.txt');
  collectCache = t.rows
    .map((r) => {
      const xy = col(t.head, r, 'coordinate').split(',');
      return {
        id: col(t.head, r, 'id'),
        layer: int(col(t.head, r, 'layer'), 1),
        x: int(xy[0], 0),
        y: int(xy[1], 0),
        name: col(t.head, r, 'name'),
        icon: col(t.head, r, 'icon'),
        showType: int(col(t.head, r, 'showType'), 0),
      };
    })
    .filter((c) => c.id.length > 0);
  return collectCache;
}

/** 魔塔战场图（fzmt001 预选赛 + fzmtzs_00N 三层战场） */
export function isMoTaMap(mapId: string): boolean {
  return /^fzmt/i.test(String(mapId ?? ''));
}

/** 层号 1..3 对应的战场图 */
export function motaFloorMap(ceng: number): string {
  const row = motaRow();
  const n = Math.min(3, Math.max(1, Math.trunc(ceng) || 1));
  if (n === 1) return row.firstFloorMap;
  if (n === 2) return row.secondFloorMap;
  return row.threeFloorMap;
}

/** 层号 1..3 对应的出生点配置键 */
function motaBirthKey(ceng: number): string {
  const n = Math.min(3, Math.max(1, Math.trunc(ceng) || 1));
  if (n === 1) return 'firstFloorRandomBirth';
  if (n === 2) return 'secondFloorRandomBirth';
  return 'threeFloorRandomBirth';
}

// ---- 阶段机 ----
// 跟公会战一样用「压缩周期」而不是真实每周六的时间窗：真实时间窗会让面板在绝大多数时刻
// 都是 rest，本地单机永远走不到预选赛/正赛。周期顺序对齐客户端枚举：
// sign(0) → preMatch(1) → mainReady(4) → mainMatch(2) → rest(3) → sign(0)
export const MOTA_SIGN = 0;
export const MOTA_PRE = 1;
export const MOTA_MATCH = 2;
export const MOTA_REST = 3;
export const MOTA_READY = 4;

/** 第 198 轮：1416 跑马灯五类（客户端 GuildMoTaManager.dealMsg_1416 按 intValue 分支） */
export const MOTA_NOTICE_REMIND = 1;
export const MOTA_NOTICE_SIGN_OPEN = 2;
export const MOTA_NOTICE_JOIN_OK = 3;
export const MOTA_NOTICE_JOIN_REJECT = 4;
export const MOTA_NOTICE_JOIN_REMOVE = 5;

/**
 * 1416 IntStrMsg：只有 type=1 读 strValue 当毫秒数（客户端 /1e3/60 取整成「N 分钟后开启报名」），
 * 其余四类只读 intValue —— strValue 必须发空串，发 '0' 会让别的文案带上无意义数字。
 */
export function motaNoticePayload(kind: number, leftMs = 0) {
  const k = Math.trunc(Number(kind) || 0);
  const s = k === MOTA_NOTICE_REMIND ? String(Math.max(0, Math.trunc(Number(leftMs) || 0))) : '';
  return { intValue: k, strValue: s };
}

const SIGN_MS = Number(process.env.MOTA_SIGN_MS ?? 10 * 60 * 1000);
const PRE_MS = Number(process.env.MOTA_PRE_MS ?? 10 * 60 * 1000);
const READY_MS = Number(process.env.MOTA_READY_MS ?? 3 * 60 * 1000);
const MATCH_MS = Number(process.env.MOTA_MATCH_MS ?? 20 * 60 * 1000);
const REST_MS = Number(process.env.MOTA_REST_MS ?? 5 * 60 * 1000);

function phaseLen(phase: number): number {
  if (phase === MOTA_SIGN) return SIGN_MS;
  if (phase === MOTA_PRE) return PRE_MS;
  if (phase === MOTA_READY) return READY_MS;
  if (phase === MOTA_MATCH) return MATCH_MS;
  return REST_MS;
}

function nextPhase(phase: number): number {
  if (phase === MOTA_SIGN) return MOTA_PRE;
  if (phase === MOTA_PRE) return MOTA_READY;
  if (phase === MOTA_READY) return MOTA_MATCH;
  if (phase === MOTA_MATCH) return MOTA_REST;
  return MOTA_SIGN;
}

export interface MotaState {
  guildId: string;
  phase: number;
  phaseEndsAt: number;
  guildSign: boolean;
  signPlayers: string[];
  ceng: number;
  guildScore: number;
  kills: Map<string, number>;
  collected: string[];
  matchCount: number;
  /** 第 170 轮：已批准入队的名册（上限 motaMaxTeam()，客户端按 5 人一车切页） */
  roster: string[];
  /** 第 170 轮：申请自动同意开关（C2S_1413 落档，1403.isAutoAgree 回显） */
  autoAgree: number;
}

function defaultState(guildId: string): MotaState {
  const now = Date.now();
  return {
    guildId,
    phase: MOTA_SIGN,
    phaseEndsAt: now + SIGN_MS,
    guildSign: false,
    signPlayers: [],
    ceng: 1,
    guildScore: 0,
    kills: new Map<string, number>(),
    collected: [],
    matchCount: 0,
    roster: [],
    autoAgree: 0,
  };
}

export function motaEmptyState(): MotaState {
  return defaultState('');
}

const states = new Map<string, MotaState>();

export function motaStateOf(p: { guild?: { id?: string } } | null | undefined): MotaState | null {
  const gid = p?.guild?.id ? String(p.guild.id) : '';
  if (!gid) return null;
  let st = states.get(gid);
  if (!st) {
    st = defaultState(gid);
    states.set(gid, st);
  }
  return st;
}

export function motaReset(): void {
  states.clear();
}

/**
 * 第 199 轮：1421 晋级弹窗（客户端 GuildMoTaJinJiPopDlg.refresh 用 guild_mota_txt1 =
 * SCRIPTFANYI000540「恭喜您的公会积分位于第 %s 名，成功晋级即将前往第 %s 层」，
 * 第一个参数是名次、第二个是层数）。名次按「同层已存在的公会状态」实时排名：
 * 本服只有真实在场的公会参与排名，不虚构其它公会。
 */
export function motaRankOf(st: MotaState): number {
  const peers = [...states.values()].filter((s) => s.ceng === st.ceng);
  peers.sort((a, b) => (Number(b.guildScore) || 0) - (Number(a.guildScore) || 0)
    || String(a.guildId).localeCompare(String(b.guildId)));
  const i = peers.findIndex((s) => s.guildId === st.guildId);
  return i < 0 ? 1 : i + 1;
}

/** 1421 IntStrMsg：intValue=名次，strValue=层数（客户端两个 %s 依序取这两个字段）。 */
export function motaPromotePayload(rank: number, ceng: number) {
  return {
    intValue: Math.max(1, Math.trunc(Number(rank) || 1)),
    strValue: String(Math.max(1, Math.trunc(Number(ceng) || 1))),
  };
}

/** 推进阶段；返回是否发生变化（变了就要 world.save()） */
export function motaTick(st: MotaState, now = Date.now()): boolean {
  let changed = false;
  let guard = 0;
  while (now >= st.phaseEndsAt && guard < 8) {
    guard += 1;
    const next = nextPhase(st.phase);
    if (st.phase === MOTA_MATCH) {
      st.matchCount += 1;
      st.ceng = st.ceng >= 3 ? 1 : st.ceng + 1;
      st.collected = [];
    }
    if (next === MOTA_SIGN) {
      // 新赛季：报名清空，积分按层保留（名次逻辑下一轮做）
      st.guildSign = false;
      st.signPlayers = [];
    }
    st.phase = next;
    st.phaseEndsAt += phaseLen(next);
    changed = true;
  }
  if (st.phaseEndsAt < now) st.phaseEndsAt = now + phaseLen(st.phase);
  return changed;
}

/** 报名：isGuildSign 时是公会报名（会长/副会长），否则玩家报名（需公会已报名） */
export function motaSign(p: { id: string }, st: MotaState, isGuildSign: boolean): boolean {
  if (st.phase !== MOTA_SIGN && st.phase !== MOTA_PRE) return false;
  if (isGuildSign) {
    if (st.guildSign) return false;
    st.guildSign = true;
    if (!st.signPlayers.includes(p.id)) st.signPlayers.push(p.id);
    st.guildScore += 100;
    return true;
  }
  if (!st.guildSign) return false;
  if (st.signPlayers.includes(p.id)) return false;
  st.signPlayers.push(p.id);
  st.guildScore += 100;
  return true;
}

export function motaIsInGame(st: MotaState, playerId: string): boolean {
  return st.phase === MOTA_MATCH && st.signPlayers.includes(playerId);
}

// ---- 第 170 轮：入队申请 / 名册 / 自动同意（1404 / 1413） ----
//
// 客户端契约（client-hot/GuildMoTaApplyDlg.ts / GuildMoTaTeamInfoDlg.ts）：
//   1403{it:1} 申请列表：players 按 3 个一页切，checkRedPoint 用 players.length>0 点红点。
//   1403{it:0} 名册面板：getPlayerTb 读 players + rankInfo（intValue 1 置顶 / 2 次顶 / 0 尾巴）。
//   1404{intValue:1|2, strValue:playerId} 同意/拒绝单人；{intValue:4|5, str:''} 全部同意/拒绝；
//           {intValue:3, strValue:playerId} 名册面板「拉队员」，客户端只在 curGuildPhase==0 发。
//   1413{it:0|1} 自动同意开关；回显走 1403.isAutoAgree，客户端没有 S2C_1413 消费者。
//   1404 两表都没有 resp 类型 → 成功只能 push 空帧（addEvent(S2C_1404) 只判 code 再重发 1403）。
export function motaMaxTeam(): number {
  const parts = String(motaRow().peopleNumber || '5;25').split(';');
  const n = Number(parts[1] ?? parts[0]);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n / 5) : 5;
}

/** 待审申请 = 已报名但还没进名册的人 */
export function motaApplyIds(st: MotaState): string[] {
  return st.signPlayers.filter((id) => !st.roster.includes(id));
}

/** 名册成员的最小 ViewPlayer（离线成员没有 liveCtx，用公会成员记录拼） */
export function motaMemberView(m: { id: string; name: string; lv: number; vocation: number; zhanli: number }) {
  return {
    playerMsg: {
      lv: m.lv, race: 0, vocation: m.vocation, sex: 0, id: m.id, name: m.name,
      x: 0, y: 0, px: 0, py: 0, speed: 0, currHp: 1, maxHp: 1, currMp: 1, maxMp: 1,
      death: 0, serverId: 's1', zhanli: m.zhanli, touxiangId: '', touxiangKuangId: '',
    },
    addZhanli: 0,
    currSkillIndex: 0,
    isLook: 0,
    equipList: [],
    cpEquipList: [],
    currEquipUse: 0,
    weidu: 0,
  };
}

/**
 * 1404 入队审批。kind：1 同意单人 / 2 拒绝单人 / 3 拉队员 / 4 全部同意 / 5 全部拒绝。
 * 返回 true 表示有落档变化（调用方负责 world.save()）。
 */
export function motaApply(st: MotaState, kind: number, targetId: string, members: string[]): boolean {
  const max = motaMaxTeam();
  const add = (id: string): boolean => {
    const sid = String(id ?? '');
    if (!sid || st.roster.includes(sid) || st.roster.length >= max) return false;
    st.roster.push(sid);
    return true;
  };
  const target = String(targetId ?? '');
  if (kind === 1) {
    if (!st.signPlayers.includes(target)) return false;
    return add(target);
  }
  if (kind === 3) {
    if (!members.includes(target)) return false;
    if (!st.signPlayers.includes(target)) st.signPlayers.push(target);
    return add(target);
  }
  if (kind === 2) {
    if (!st.signPlayers.includes(target)) return false;
    st.signPlayers = st.signPlayers.filter((x) => x !== target);
    st.roster = st.roster.filter((x) => x !== target);
    return true;
  }
  if (kind === 4) {
    let changed = false;
    for (const id of motaApplyIds(st).slice()) changed = add(id) || changed;
    return changed;
  }
  if (kind === 5) {
    const before = st.signPlayers.length;
    st.signPlayers = st.signPlayers.filter((id) => st.roster.includes(id));
    return st.signPlayers.length !== before;
  }
  return false;
}

// ---- 载荷构造 ----

export interface MotaPeer {
  player: { id: string; name: string; lv: number; vocation?: number; sex?: number };
  x: number;
  y: number;
  itemFlag?: number;
}

function serverTag(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s) return 's1';
  return /^s\d+$/.test(s) ? s : 's' + s;
}

function normView(p: any): any {
  const v = viewPlayerOf(p);
  v.playerMsg = { ...(v.playerMsg ?? {}), serverId: serverTag(v.playerMsg?.serverId) };
  return v;
}

/** 1401 GuildActivityInfo 的魔塔版本 */
export function motaActivityPayload(p: any, st: MotaState, activeMembers: number, now = Date.now()) {
  const signed = p?.id ? st.signPlayers.includes(String(p.id)) : false;
  const inSign = st.phase === MOTA_SIGN || st.phase === MOTA_PRE;
  return {
    phase: st.phase,
    closeTime: String(Math.max(0, st.phaseEndsAt - now)),
    activeMembers,
    motaStartTime: String(now),
    isGuildSignUp: st.guildSign ? 1 : 0,
    isPlayerSignUp: signed ? 1 : 0,
    signUpCount: st.signPlayers.length,
    guildRank: String(Math.min(8, Math.max(1, 1 + st.matchCount))),
    isJinJi: 1,
    isJoinPreMatch: signed && (st.phase === MOTA_PRE || st.phase === MOTA_READY) ? 1 : 0,
    isJoinGame: signed && st.phase === MOTA_MATCH ? 1 : 0,
    isCanJu: signed && inSign ? 1 : 0,
  };
}

/** 1403 GuildMoTaPlayerInfo：players 是 ViewPlayer 列表（客户端 3 个一组切页） */
export function motaPlayerInfoPayload(p: any, st: MotaState, views: any[], infoType: number) {
  const bonusAttr = motaConstStr('bonusAttribute', 'attackStrenBuffAppVal;magicStrenBuffAppVal;hpBuffAppVal').split(';');
  const bonusVal = motaConstStr('battlePowerBonus', '40;40;200').split(';');
  // 第 170 轮：rankInfo 的 intValue 是「岗位」而不是序号——客户端 GuildMoTaTeamInfoDlg.checkPost
  // 把 1 解成「置顶」、2 解成「次顶」、其余都塞到队尾；旧实现发 100+i*10 让所有人落进队尾，
  // 名册顺序与真实队伍顺序脱节。现在按名册顺序给 1/2/0。空 repeated 在 defaults:false 下会被
  // 省略成 undefined，客户端 checkPost 直接 for..of 会崩，故恒发至少 1 行。
  const postIds = infoType === 1
    ? motaApplyIds(st)
    : st.roster.filter((id) => views.some((v: any) => String(v?.playerMsg?.id ?? '') === String(id)));
  const posts = postIds.length
    ? postIds.map((id, i) => ({ intValue: i === 0 ? 1 : i === 1 ? 2 : 0, strValue: String(id) }))
    : [{ intValue: 0, strValue: '' }];
  return {
    players: views,
    rankInfo: posts,
    infoType,
    isAutoAgree: st.autoAgree,
    bonusBeilv: bonusAttr.map((name, i) => ({ intValue: int(bonusVal[i], 0), strValue: name })),
  };
}

/** 1418 GuildMoTaBossInfo：战场信息（Boss / 资源点 / 在场玩家 / 计时 / 积分） */
export function motaBossPayload(p: any, st: MotaState, peers: MotaPeer[], now = Date.now()) {
  const floorMap = motaFloorMap(st.ceng);
  const bosses = motaBossRowsOf(floorMap);
  const [bx, by] = motaPoint(motaBirthKey(st.ceng), 0);
  const bossInfo = bosses.map((b, i) => {
    const [x, y] = motaPoint(motaBirthKey(st.ceng), i);
    return {
      id: b.bossTid,
      tId: b.bossRid || b.bossTid,
      x: bosses.length > 1 ? x : bx,
      y: bosses.length > 1 ? y : by,
      monsterName: b.name,
      death: 0,
      updateTime: String(now),
    };
  });
  const ResInfo = motaCollectRows()
    .filter((c) => c.layer === st.ceng && c.showType !== 1)
    .map((c) => ({ resourceId: c.id, x: c.x, y: c.y, status: st.collected.includes(c.id) ? 1 : 0 }));
  const playerInfo = peers.map((q) => ({
    playerId: String(q.player.id),
    playerName: String(q.player.name),
    x: Math.trunc(q.x),
    y: Math.trunc(q.y),
    killFlag: st.kills.get(String(q.player.id)) ?? 0,
    itemFlag: q.itemFlag ?? 0,
  }));
  const myScore = 200 + st.signPlayers.indexOf(String(p?.id ?? '')) * 50;
  const leftime = Math.max(0, Math.ceil((st.phaseEndsAt - now) / 1000));
  const guildMoTaHarmList = bossInfo.map((b) => ({
    bossId: b.id,
    guildHarmInfo: [
      {
        guildId: st.guildId,
        guildName: String(p?.guild?.name ?? '魔塔公会'),
        guildHarm: st.guildScore,
        guildPlayerHarmInfo: st.signPlayers.map((id, i) => {
          const peer = peers.find((q) => String(q.player.id) === String(id));
          return {
            playerId: String(id),
            playerName: String(peer?.player.name ?? id),
            vocation: num(peer?.player.vocation, 0),
            playerHarm: 100 + i * 10,
          };
        }),
      },
    ],
  }));
  return {
    bossInfo,
    ResInfo,
    playerInfo,
    leftime: String(leftime),
    guildScore: st.guildScore,
    playerScore: myScore,
    moTaCeng: st.ceng,
    addScore: 0,
    guildMoTaHarmList,
  };
}

/** 1420 GuildMoTaBroadcastInfo：showBroadcast 直接读 .length → 必须发数组 */
export function motaBroadcastPayload(p: any, st: MotaState, peers: MotaPeer[], now = Date.now()) {
  const list: any[] = [];
  // type 1 = 准备阶段倒计时（客户端只在自己刚进场时处理，isNormalEnter=false）
  if (st.phase === MOTA_READY) {
    list.push({ type: 1, leftime: String(motaConstInt('moTaReadyTime', 180000)), playerName: '', playerId: '', killCount: 0 });
  }
  // type 2 = 战局开始 / 进行中（切换 isFzmtOpen）
  if (st.phase === MOTA_MATCH) {
    list.push({ type: 2, leftime: String(Math.max(0, Math.ceil((st.phaseEndsAt - now) / 1000))), playerName: '', playerId: '', killCount: 0 });
  }
  // type 3 = 有玩家进入战场（公会内可见）
  for (const q of peers.slice(0, 3)) {
    list.push({
      type: 3,
      leftime: '0',
      playerName: String(q.player.name),
      playerId: String(q.player.id),
      guildName: String(p?.guild?.name ?? ''),
      killCount: 0,
    });
  }
  return { guildMoTaBroadcast: list };
}

/** 1422 TeamFuBenPlayer：客户端队伍查看框（一车最多 5 人） */
export function motaTeamPayload(p: any, views: any[]) {
  const cars: any[][] = [];
  const all = views.slice(0, 20);
  for (let i = 0; i < all.length; i += 5) cars.push(all.slice(i, i + 5));
  const players = cars.map((car) => ({
    teamGroup: car.map((v, i) => {
      const msg = v?.playerMsg ?? {};
      return {
        dis: i + 1,
        name: String(msg.name ?? ''),
        id: String(msg.id ?? ''),
        vocation: num(msg.vocation, 0),
        lv: num(msg.lv, 1),
        touxiangId: String(msg.touxiangId ?? ''),
        death: 0,
        isHaveTeamWish: 0,
        wishReviveCount: 0,
        tbcLv: 0,
        touxiangKuangId: String(msg.touxiangKuangId ?? ''),
      };
    }),
    iszhuzhan: car.length > 0 && String(car[0]?.playerMsg?.id ?? '') === String(p?.id ?? '') ? 1 : 0,
  }));
  return { players, leaderId: String(p?.id ?? ''), daoshi: [] };
}

/** 1424 GuildMoTaSettleInfo：公会内排名（客户端 GuildMoTaDataDlg 读 guildHramRank） */
export function motaSettlePayload(p: any, st: MotaState, views: any[]) {
  const rows = views.map((v, i) => {
    const msg = v?.playerMsg ?? {};
    return {
      id: String(msg.id ?? ''),
      name: String(msg.name ?? ''),
      serverId: serverTag(msg.serverId),
      score: Math.max(0, 200 + (st.signPlayers.indexOf(String(msg.id ?? '')) >= 0 ? 50 : 0) - i * 10),
      rank: i + 1,
      ceng: st.ceng,
    };
  });
  rows.sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });
  const scores = rows.map((r) => r.score);
  return {
    guildHramRank: rows,
    playerScoreThird: scores[2] ?? 0,
    curCeng: st.ceng,
    awards: [],
    playerScoreFirst: scores[0] ?? 0,
    playerScoreSecond: scores[1] ?? 0,
  };
}

/** 1426 Str2Msg：客户端 updatePlayerPos 读 strValue=x / strValue2=y */
export function motaPosPayload(x: number, y: number) {
  return { strValue: String(Math.trunc(x)), strValue2: String(Math.trunc(y)) };
}

/** 1427 Int2StrMsg：客户端 onUpdateTargetPos 读 intValue=x / intValue2=y */
export function motaTargetPayload(x: number, y: number, targetId: string) {
  return { intValue: Math.trunc(x), intValue2: Math.trunc(y), strValue: String(targetId ?? '') };
}

/** 第 204 轮：1412 魔塔预伤害弹窗（IntStrMsg）——strValue=本阶段累计真实伤害，intValue=阶段剩余秒数
 *  客户端 GuildMoTaPreHurtDlg.refresh：lbHurt=strValue；intValue>0 才启动倒计时，到点 onQuit 发 C2S_1415。 */
export function motaPreHurtPayload(damage: unknown, leftSec: unknown) {
  const dmg = Math.max(0, Math.trunc(Number(damage) || 0));
  const left = Math.max(0, Math.trunc(Number(leftSec) || 0));
  return { strValue: String(dmg), intValue: left };
}

/** 第 204 轮：进魔塔层图时初始化/续用预伤害标记。
 *  key = 本阶段结束时间戳；阶段一旦推进就整份重置（旧阶段伤害不带到新阶段）。
 *  返回本次应有的剩余秒数（>=0）。 */
export function motaPreHurtTouch(p: any, mapId: string, nowMs: number, key: number): number {
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const k = Math.trunc(Number(key) || 0);
  const cur = p?.preHurt;
  if (!cur || Math.trunc(Number(cur.key) || 0) !== k) {
    p.preHurt = { mapId: String(mapId ?? ''), at: now, damage: 0, left: 0, key: k };
  } else {
    cur.mapId = String(mapId ?? '');
    cur.at = now;
    cur.damage = Math.max(0, Math.trunc(Number(cur.damage) || 0));
  }
  const leftSec = k > 0 ? Math.max(0, Math.round((k - now) / 1000)) : 0;
  p.preHurt.left = leftSec;
  return leftSec;
}

/** 第 204 轮：把一次真实扣血记进预伤害台账（只在魔塔层图内生效），返回累计伤害。 */
export function motaPreHurtAdd(p: any, hurt: unknown): number {
  const cur = p?.preHurt;
  if (!cur) return 0;
  const add = Math.max(0, Math.trunc(Number(hurt) || 0));
  cur.damage = Math.max(0, Math.trunc(Number(cur.damage) || 0)) + add;
  return cur.damage;
}

/** 1164 PVPKillRankList：击杀榜（同一场内） */
export function motaKillRankPayload(st: MotaState, peers: MotaPeer[]) {
  const rows = peers.map((q) => ({
    playerId: String(q.player.id),
    name: String(q.player.name),
    killCount: st.kills.get(String(q.player.id)) ?? 0,
  }));
  rows.sort((a, b) => b.killCount - a.killCount);
  return { rankInfo: rows };
}
