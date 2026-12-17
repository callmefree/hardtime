// 第 97 轮：烤肉 KaoRou —— 篝火烤位争夺玩法（1901-1924 二十号）
//
// 客户端调用点（client-hot，逐个函数名都在下面注释里）：
//   KaoRouManager.initDatas()      -> C2S_1912 + C2S_1901{str:myId} + C2S_1920
//   KaoRouMainDlg.refresh()        -> C2S_1912 + C2S_1901{str:myId}；点 state[i].strValue -> C2S_1901{str:id}
//   KaoRouFormationDlg.refresh()   -> C2S_1901{str:myId}（读 stamina）+ C2S_1903（伙伴列表）+ C2S_200{it}
//      布阵保存 C2S_1902 GrillTeam；出征 C2S_1907（跨服）/ C2S_1909（本服）/ C2S_1915（保护阵容）
//   KaoRouHarvestDlg.refresh()     -> C2S_1911；行内按钮 C2S_1916{str} / C2S_1914{str} / C2S_1917{str}
//   KaoRouFriendDlg.refresh()      -> C2S_1905 Int3Str2Msg{intValue:页签, intValue2:页码, intValue3:列表类型, strValue:方向}
//   KaoRouRiZhiDlg.initView()      -> C2S_1910；回放按钮 C2S_1918{str:logId}
//   KaoRouBuyTLDlg.refresh()       -> C2S_1922；购买 C2S_1923{str:itemId}
//   KaoRouBagDlg.refresh()         -> C2S_1912；领取 C2S_1913（msgmap 里没有类型，只回空 ack 帧）
//   KaoRouDlg.refresh()            -> C2S_1921{str:占领者} 取驻战阵容
//   KaoRouBattleView.onFinish()    -> C2S_1906{str:logId} 取回放数据；服务端再推 S2C_1906 让客户端开结算
//
// 三条载荷不变量（都是客户端硬读、不判空的）：
//   1. GrillMeatInfo.playerName 必须含 "."：KaoRouMainDlg.updateView 走
//      t.playerName.split(".")[1]，裸名字会得到 undefined 再被 formatStr 拼成 "undefined"。
//   2. collectEndTime / refMeatTime 都是「秒级时间戳字符串」，refMeatTime 用 "-1" 表示不显示刷新倒计时；
//      KaoRouMainDlg 走 Number(x) - getSvrTimeSecond() 直接算剩余秒，所以绝不能发毫秒。
//   3. GrillMeatInfo.viewPlayer / leaderPlayer 与 GrillSuiCongTeam.SuiCongTeamInfo 本轮一律为空：
//      KaoRouMainDlg.setPlayerNode 与 KaoRouHarvestDlg.renderItem 都会走
//      getWaiGuanInfoByType(Skin).find(e=>e.id==playerMsg.pifuId).lv —— 对 find 结果不判空。
//      而 S2C_4 的 waiGuans 三个桶都是空数组（server/src/index.ts:6219），find 恒 undefined -> TypeError。
//      要恢复这几块展示，得先给登录包补一条 Skin 外观行，属于后续轮次的活。
//   4. state 是 3 条 Int2StrMsg，下标 = 烤位序号：intValue2 = 1/2/3 对应客户端绿/蓝/红三种文案，
//      strValue = 该烤位占领者 playerId（空串表示无人，客户端点击只在非空时才发 1901）。
import { readFileSync } from 'node:fs';
import { partnerCatalog, partnerPlayers } from '../shared/room/rooms.ts';
import { playerMsgOf, viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';
import { clCombatLogListOf, type ClCombatLogList } from '../shared/combat/combatlog.ts';

const SEP = '\u0060';
const CONFIG = '../../../data/config/';

/** 烤肉场景图：客户端 KaoRouManager 里写死 C.mapId = "kr4001"。 */
export const KR_MAP = 'kr4001';
/** 一张图三个烤位（大肉/中肉/小肉），对应客户端 state[] 的三条。 */
export const KR_SPOTS = 3;
/** 单次采集时长：官方没有配表，取 30 分钟，和烤肉收益的「中肉/大肉」节奏一致。 */
export const KR_COLLECT_MS = 30 * 60 * 1000;
/** 邻居列表每页条数（KaoRouFriendDlg 只显示 x/y 页码，条数由服务端定）。 */
export const KR_PAGE = 10;

const cache = new Map<string, string[][]>();

function readTable(name: string): string[][] {
  const hit = cache.get(name);
  if (hit) return hit;
  const url = new URL(CONFIG + name + '.txt', import.meta.url);
  const text = readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text.split('\n').filter((l) => l.trim().length > 0);
  const body = rows.slice(2).map((l) => l.split(SEP));
  cache.set(name, body);
  return body;
}

/** KaoRouConstData：key/value 两列。 */
function krConstMap(): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of readTable('KaoRouConstData')) {
    if (r.length < 2) continue;
    out.set(String(r[0]).trim(), String(r[1] ?? ''));
  }
  return out;
}

export function krConst(key: string): string {
  return krConstMap().get(key) ?? '';
}

export function krConstInt(key: string, fallback: number): number {
  const raw = krConst(key).trim();
  // 注意 Number('') === 0（有限值），缺键时必须先判空再转，否则回退值永远用不上
  if (raw.length === 0) return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? v : fallback;
}

/** KaoRouConstData 里的 "3,50;2,45;1,5" 这种「值,权重;值,权重」串。 */
function krConstPairs(key: string): Array<{ k: number; w: number }> {
  const raw = krConst(key);
  const out: Array<{ k: number; w: number }> = [];
  for (const seg of raw.split(';')) {
    const parts = seg.split(',');
    if (parts.length < 2) continue;
    const k = Number(parts[0]);
    const w = Number(parts[1]);
    if (Number.isFinite(k) && Number.isFinite(w)) out.push({ k, w });
  }
  return out;
}

/** KaoRouRewardData：kid / type(1 大肉 2 中肉 3 小肉) / drops / dropid / verNum(0 地面 1 TBC) / time */
export interface KrRewardRow {
  kid: string;
  type: number;
  drops: string;
  dropid: string;
  verNum: number;
}
function krRewardRows(): KrRewardRow[] {
  return readTable('KaoRouRewardData').map((r) => ({
    kid: String(r[0] ?? ''),
    type: Number(r[1] ?? 0),
    drops: String(r[2] ?? ''),
    dropid: String(r[3] ?? ''),
    verNum: Number(r[4] ?? 0),
  })).filter((r) => r.kid.length > 0);
}

/** "10004,1;I0020005,1" -> [{tempId, count}] */
function krDrops(spec: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const seg of spec.split(';')) {
    const parts = seg.split(',');
    if (parts.length < 2) continue;
    const tempId = String(parts[0]).trim();
    const count = Number(parts[1]);
    if (!tempId || !Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

/** 确定性哈希：同一玩家 + 同一烤位永远得到同一套收益，便于探针断言。 */
function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function secOf(ms: number): string {
  return String(Math.floor(ms / 1000));
}

// ---- 烤位状态（进程内，跨连接共享）----

export interface KrMember {
  playerId: string;
  skillIdx: number;
}

export interface KrSpot {
  spotId: string;
  mapId: string;
  idx: number;
  /** 1 大肉 / 2 中肉 / 3 小肉（KaoRouRewardData.type） */
  meatType: number;
  /** 占领者（团长）playerId，空串 = 空闲 */
  occupyId: string;
  team: KrMember[];
  /** 驻战（防守）阵容 */
  defenseId: string;
  defenseTeam: KrMember[];
  /** 0 空闲 / 1 布阵中（有人但未开始采集）/ 2 采集中 / 3 采集结束待领取 */
  state: number;
  collectEnd: number;
  rewardId: string;
  logId: string;
  updatedAt: number;
}

const spots = new Map<string, KrSpot>();

function newSpot(idx: number): KrSpot {
  return {
    spotId: KR_MAP + '-' + (idx + 1),
    mapId: KR_MAP,
    idx,
    meatType: idx + 1,
    occupyId: '',
    team: [],
    defenseId: '',
    defenseTeam: [],
    state: 0,
    collectEnd: 0,
    rewardId: '',
    logId: '',
    updatedAt: 0,
  };
}

export function krReset(): void {
  spots.clear();
  for (let i = 0; i < KR_SPOTS; i++) spots.set(KR_MAP + '-' + (i + 1), newSpot(i));
  logMap.clear();
}
// 注意：这里不在模块顶层直接调 krReset()——logMap 在后文才初始化（TDZ），
// 烤位由 krSpots() 懒建，探针/单测需要归零时显式调 krReset()。

export function krSpots(): KrSpot[] {
  const out: KrSpot[] = [];
  for (let i = 0; i < KR_SPOTS; i++) {
    const id = KR_MAP + '-' + (i + 1);
    let s = spots.get(id);
    if (!s) { s = newSpot(i); spots.set(id, s); }
    out.push(s);
  }
  return out;
}

export function krSpotOf(spotId: string): KrSpot | undefined {
  return krSpots().find((s) => s.spotId === spotId);
}

/** 我（或某个玩家）参与队伍的烤位。 */
export function krSpotOfPlayer(playerId: string): KrSpot | undefined {
  return krSpots().find((s) => s.occupyId === playerId || s.team.some((m) => m.playerId === playerId));
}

/** 采集是否已经结束（懒计算：state 2 -> 3）。 */
function krTouch(s: KrSpot, now = Date.now()): KrSpot {
  if (s.state === 2 && s.collectEnd > 0 && now >= s.collectEnd) s.state = 3;
  return s;
}

export function krMeatTypeOfSpot(spotId: string): number {
  return krSpotOf(spotId)?.meatType ?? 0;
}

// ---- 玩家侧存档 ----

interface KrSave {
  team?: KrMember[];
  defense?: KrMember[];
  stamina?: number;
  stamAt?: number;
  buys?: number;
  items?: Array<{ tempId: string; count: number }>;
  claimed?: string[];
  logs?: string[];
}

function saveOf(p: PlayerRecord): KrSave {
  const anyP = p as unknown as { kaorou?: KrSave };
  if (!anyP.kaorou) anyP.kaorou = {};
  return anyP.kaorou;
}

export function krResetPlayer(p: PlayerRecord): void {
  delete (p as unknown as { kaorou?: KrSave }).kaorou;
}

/** 默认队伍：自己 + 两个佣兵（客户端 KaoRouFormationDlg 只有 2 个伙伴槽 + 团长位）。 */
export function krTeamOf(p: PlayerRecord): KrMember[] {
  const s = saveOf(p);
  if (s.team && s.team.length > 0) return s.team;
  const mates = partnerCatalog(p);
  s.team = [
    { playerId: p.id, skillIdx: 0 },
    { playerId: mates[0]?.gid ?? '', skillIdx: 0 },
    { playerId: mates[1]?.gid ?? '', skillIdx: 0 },
  ];
  return s.team;
}

export function krSetTeam(p: PlayerRecord, members: KrMember[]): boolean {
  const limit = krConstInt('teamMemberLimit', 4);
  const cleaned: KrMember[] = [];
  for (const m of members) {
    if (!m.playerId) continue;
    if (cleaned.some((x) => x.playerId === m.playerId)) continue;
    cleaned.push({ playerId: m.playerId, skillIdx: Number.isFinite(m.skillIdx) ? m.skillIdx : 0 });
    if (cleaned.length >= limit) break;
  }
  if (cleaned.length === 0) return false;
  saveOf(p).team = cleaned;
  return true;
}

/** 驻战（防守）阵容：默认把团长换成佣兵，让挑战方有对手可打。 */
export function krDefenseOf(p: PlayerRecord): KrMember[] {
  const s = saveOf(p);
  if (s.defense && s.defense.length > 0) return s.defense;
  const mates = partnerCatalog(p);
  s.defense = [
    { playerId: mates[2]?.gid ?? '', skillIdx: 0 },
    { playerId: mates[1]?.gid ?? '', skillIdx: 0 },
  ];
  return s.defense;
}

export function krSetDefense(p: PlayerRecord, members: KrMember[]): boolean {
  const limit = krConstInt('teamMemberLimit', 4);
  const cleaned: KrMember[] = [];
  for (const m of members) {
    if (!m.playerId) continue;
    if (cleaned.some((x) => x.playerId === m.playerId)) continue;
    cleaned.push({ playerId: m.playerId, skillIdx: Number.isFinite(m.skillIdx) ? m.skillIdx : 0 });
    if (cleaned.length >= limit) break;
  }
  saveOf(p).defense = cleaned;
  return true;
}

/** 体力：autoRestoreStamina="1,30" = 每 30 分钟恢复 1 点，上限 staminaLimit。 */
export function krStamina(p: PlayerRecord): number {
  const s = saveOf(p);
  const limit = krConstInt('staminaLimit', 100);
  if (typeof s.stamina !== 'number') { s.stamina = limit; s.stamAt = Date.now(); return limit; }
  const restore = krConstPairs('autoRestoreStamina');
  const per = restore.length > 0 ? restore[0].k : 1;
  const minutes = restore.length > 0 ? restore[0].w : 30;
  const step = Math.max(1, per);
  const period = Math.max(1, minutes) * 60 * 1000;
  const from = s.stamAt ?? Date.now();
  if (s.stamina < limit) {
    const ticks = Math.floor((Date.now() - from) / period);
    if (ticks > 0) {
      s.stamina = Math.min(limit, s.stamina + ticks * step);
      s.stamAt = from + ticks * period;
    }
  }
  return s.stamina;
}

function krSpendStamina(p: PlayerRecord, n: number): boolean {
  const cur = krStamina(p);
  if (cur < n) return false;
  const s = saveOf(p);
  s.stamina = cur - n;
  if (typeof s.stamAt !== 'number') s.stamAt = Date.now();
  return true;
}

export function krStaminaLimit(): number {
  return krConstInt('staminaLimit', 100);
}

// ---- 战斗日志（进程内，1906/1910/1918 共用）----

export interface KrLog {
  logId: string;
  spotId: string;
  timestamp: string;
  isattack: number;
  res: number;
  score: number;
  scoreChange: number;
  rank: number;
  rankChange: number;
  scoretarget: number;
  scoreChangetarget: number;
  ranktarget: number;
  rankChangetarget: number;
  attackerName: string;
  attackerId: string;
  attackerVocation: number;
  attackerLv: number;
  attackerFight: number;
  defenderName: string;
  defenderId: string;
  defenderVocation: number;
  defenderLv: number;
  defenderFight: number;
  /** 出征当刻的 1907 排名载荷快照：1918 回放要复刻同一形状（只把 isHuiFang 改成 1），否则客户端拿不到 logId。
   *  注意字段名不能叫 rank——KrLog.rank 是本场名次（number），krFightResultOf 直接把它写进 1906 载荷，
   *  被对象覆盖会让 CrossFightResult 编码失败（verify rank: integer expected），1906 静默不回包。 */
  rankSnap?: Record<string, unknown>;
}

const logMap = new Map<string, KrLog>();

function krLogId(seed: string): string {
  return 'krlg' + String(hash32(seed) % 100000000).padStart(8, '0');
}

function krArenaPlayer(id: string, name: string, lv: number, vocation: number, fight: number, serverId = 's1') {
  return {
    id,
    name,
    lv,
    fight,
    curTouxinag: '',
    curChenghao: '',
    vocation,
    tbcLv: 0,
    curTouXiangKuang: '',
  };
}

function krFightResultOf(log: KrLog) {
  return {
    isattack: log.isattack,
    res: log.res,
    score: log.score,
    scoreChange: log.scoreChange,
    rank: log.rank,
    rankChange: log.rankChange,
    serverId: 's1',
    itemList: [],
    id: log.logId,
    timestamp: log.timestamp,
    scoretarget: log.scoretarget,
    scoreChangetarget: log.scoreChangetarget,
    ranktarget: log.ranktarget,
    rankChangetarget: log.rankChangetarget,
    serverIdtarget: 's1',
    playerInfo: [krArenaPlayer(log.attackerId, log.attackerName, log.attackerLv, log.attackerVocation, log.attackerFight)],
    playerInfotarget: [krArenaPlayer(log.defenderId, log.defenderName, log.defenderLv, log.defenderVocation, log.defenderFight)],
  };
}

/** 1908 CombatLogList：KrLog 里双方都留了 id（attackerId/defenderId），足以还原出场名单。
 *  战斗帧本身来自 server/src/combatlog.ts 的通用内核（PLAYER+MOVE+SKILL+STATE，本地设计值·非官方还原）。 */
export function krCombatLogOf(
  logId: string,
  resolve?: (id: string) => PlayerRecord | undefined,
): ClCombatLogList | null {
  const log = logMap.get(logId);
  if (!log) return null;
  return clCombatLogListOf(
    {
      id: log.logId,
      res: log.res,
      playerInfo: [krArenaPlayer(log.attackerId, log.attackerName, log.attackerLv, log.attackerVocation, log.attackerFight)],
      playerInfotarget: [krArenaPlayer(log.defenderId, log.defenderName, log.defenderLv, log.defenderVocation, log.defenderFight)],
    },
    { resolve },
  );
}

/** 1918 回放：出征当刻的 1907 载荷 + isHuiFang=1。客户端 S2C_1907 → KaoRouManager.onCrossTZSuccess
 *  无条件 showDlg(KaoRouBattleView)，视图按 dataSource.logId 在播完后发 C2S_1906 取结算。 */
export function krReplayRankOf(logId: string): Record<string, unknown> | null {
  const log = logMap.get(logId);
  if (!log || !log.rankSnap) return null;
  return { ...log.rankSnap, isHuiFang: 1 };
}

/** batch26j TC-024：1906/1918 是只读查询（客户端播完回放后取结算），不得写玩家日志。
 *  挑战落账只发生在 krChallenge（日志生成时 unshift），这里仅按 logId 还原载荷。 */
export function krFightPayload(_p: PlayerRecord, logId: string) {
  const log = logMap.get(logId);
  if (!log) return null;
  return krFightResultOf(log);
}

export function krLogPayload(p: PlayerRecord) {
  const s = saveOf(p);
  const ids = s.logs ?? [];
  const single: unknown[] = [];
  for (const id of ids) {
    const log = logMap.get(id);
    if (log) single.push(krFightResultOf(log));
  }
  return { singleLog: single };
}

// ---- 视图拼装 ----

function viewById(id: string, players: PlayerRecord[]) {
  if (!id) return null;
  const pr = players.find((x) => x.id === id);
  if (pr) {
    const v = viewPlayerOf(pr);
    return { ...v, playerMsg: { ...v.playerMsg, serverId: 's1' } };
  }
  const mates = partnerPlayers();
  const idx = partnerCatalog().findIndex((r) => r.gid === id);
  if (idx >= 0) return mates[idx];
  return null;
}

function nameOf(id: string, players: PlayerRecord[]): string {
  const pr = players.find((x) => x.id === id);
  if (pr) return pr.name;
  const mate = partnerCatalog().find((r) => r.gid === id);
  return mate ? mate.name : id;
}

function zhanliOfId(id: string, players: PlayerRecord[]): number {
  const pr = players.find((x) => x.id === id);
  if (pr) return zhanliOf(pr);
  const mate = partnerCatalog().find((r) => r.gid === id);
  return mate ? mate.zhanli : 0;
}

/** 烤位的收益行：同一 (spotId, 玩家) 永远同一行，便于探针幂等断言。 */
function krRewardRowOf(s: KrSpot): KrRewardRow | undefined {
  const rows = krRewardRows().filter((r) => r.type === s.meatType);
  if (rows.length === 0) return undefined;
  const h = hash32(s.spotId + ':' + s.meatType);
  return rows[h % rows.length];
}

/** 某玩家在该烤位能领到的收益（团长 100%，队员按 shouYiRate 折算，至少 1 个）。 */
function krClaimsOf(s: KrSpot, playerId: string): Array<{ tempId: string; count: number }> {
  const row = krRewardRowOf(s);
  if (!row) return [];
  const base = krDrops(row.drops);
  const isLeader = s.occupyId === playerId;
  const rate = krConst('shouYiRate');
  const r = Number(rate);
  const factor = isLeader ? 1 : (Number.isFinite(r) && r > 0 ? r : 0.2);
  return base.map((d) => ({ tempId: d.tempId, count: Math.max(1, Math.round(d.count * factor)) }));
}

function krStateOfSpot(s: KrSpot): number {
  if (!s.occupyId) return 0;
  return s.state;
}

/** 1901 / 1921 / 1924 的 GrillMeatInfo。 */
export function krInfoPayload(p: PlayerRecord | null, targetId: string, players: PlayerRecord[]) {
  const tid = String(targetId ?? '').trim();
  const who = tid && tid === (p?.id ?? '') ? p : players.find((x) => x.id === tid) ?? null;
  const mine = krSpotOfPlayer(tid);
  const spot = mine ? krTouch(mine) : undefined;
  const state = krSpots().map((s) => {
    krTouch(s);
    return { strValue: s.occupyId, intValue2: s.occupyId ? (s.state === 0 ? 1 : s.state) : 1, intValue: s.idx + 1 };
  });
  const body: Record<string, unknown> = {
    grillMeatState: spot ? krStateOfSpot(spot) : 0,
    grillMeatType: spot ? spot.meatType : 0,
    collectEndTime: spot && spot.collectEnd > 0 ? secOf(spot.collectEnd) : '0',
    viewPlayer: [],
    occupyPlayer: [],
    playerId: tid,
    rewardId: spot ? spot.rewardId : '',
    stamina: p ? krStamina(p) : 0,
    state,
    refMeatTime: spot && spot.collectEnd > 0 ? secOf(spot.collectEnd) : '-1',
    // 客户端 split(".")[1]，必须带点
    playerName: 'kr.' + (who ? who.name : nameOf(tid, players)),
  };
  if (spot && spot.occupyId) {
    const occ = viewById(spot.occupyId, players);
    if (occ) body.occupyPlayer = [occ];
  }
  if (spot && spot.defenseId) {
    const def = viewById(spot.defenseId, players);
    if (def) body.zhuZhanPlayer = def;
  }
  return body;
}

/** 1903 Partners：可入队的佣兵/伙伴 + 每人一套技能方案（与 717/200 同源）。 */
export function krPartnerPayload(owner?: PlayerRecord | string) {
  const list = partnerPlayers(owner);
  const players = list;
  const programs = list.map((v) => ({ list: [{ intValue: 0, strValue: String((v as { playerMsg?: { id?: string } }).playerMsg?.id ?? '') }] }));
  return { players, skillPrograms: programs, skillDefPrograms: [], moNengDefPrograms: [] };
}

/** 1905 LinJuList：邻居列表（按战力降序、确定性分页）。 */
export function krNeighbors(p: PlayerRecord, it1: number, page: number, listType: number, players: PlayerRecord[]) {
  const unlock = krConstInt('grillMeatUnlockLv', 25);
  const candidates = players
    .filter((x) => x.lv >= unlock)
    .sort((a, b) => (zhanliOf(b) - zhanliOf(a)) || a.id.localeCompare(b.id));
  const pageSize = KR_PAGE;
  const total = candidates.length;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  const pg = Math.min(Math.max(1, Math.trunc(page) || 1), maxPage);
  const slice = candidates.slice((pg - 1) * pageSize, pg * pageSize);
  const linJuInfo = slice.map((x) => {
    const s = krSpotOfPlayer(x.id);
    const spot = s ? krTouch(s) : undefined;
    return {
      id: x.id,
      name: x.name,
      lv: x.lv,
      vocation: x.vocation,
      serverId: 's1',
      zhanli: zhanliOf(x),
      touxiang: '',
      tbcLv: 0,
      touxiangKuangId: '',
      grillMeatType: spot ? spot.meatType : 0,
      accountId: x.accountId ?? '',
      grillMeatState: spot ? krStateOfSpot(spot) : 0,
      linJuState: spot && spot.occupyId === x.id ? 2 : 1,
      linJuZhanLingState: spot ? 1 : 0,
    };
  });
  return {
    linJuInfo,
    isLeftPage: pg > 1 ? 1 : 0,
    isRightPage: pg < maxPage ? 1 : 0,
    maxPage,
  };
}

/** 1907/1909/1915 的出征：占位型玩法，胜负由双方阵容战力总和决定。 */
export interface KrChallengeReq {
  id: string;
  type: number;
  yingdiId: string;
  team: KrMember[];
}

export function krChallenge(p: PlayerRecord, req: KrChallengeReq, players: PlayerRecord[], local: boolean) {
  const chest = krConstInt('battleDrop', 10);
  if (!krSpendStamina(p, 1)) return { ok: false as const, reason: 'stamina' };
  const team = req.team.length > 0 ? req.team : krTeamOf(p);
  const myPower = team.reduce((sum, m) => sum + zhanliOfId(m.playerId, players), 0);
  const targetId = String(req.yingdiId || req.id || '').trim();
  const targetSpot = krSpotOfPlayer(targetId) ?? krSpots().find((s) => s.occupyId === targetId);
  const defTeam = targetSpot ? (targetSpot.defenseTeam.length > 0 ? targetSpot.defenseTeam : krDefenseOf(
    players.find((x) => x.id === targetSpot.occupyId) ?? p,
  )) : krDefenseOf(p);
  const defPower = defTeam.reduce((sum, m) => sum + zhanliOfId(m.playerId, players), 0) + chest;
  const won = myPower > defPower;
  const seat = targetSpot ?? krSpots().find((s) => !s.occupyId) ?? krSpots()[0];
  const logId = krLogId(p.id + ':' + seat.spotId + ':' + String(Date.now()) + ':' + (won ? 'w' : 'l'));
  const now = Date.now();
  const defenderId = seat.occupyId || '';
  const log: KrLog = {
    logId,
    spotId: seat.spotId,
    timestamp: secOf(now),
    isattack: 1,
    res: won ? 1 : 0,
    score: myPower,
    scoreChange: won ? chest : 0,
    rank: 1,
    rankChange: won ? 1 : 0,
    scoretarget: defPower,
    scoreChangetarget: won ? -chest : 0,
    ranktarget: won ? 2 : 1,
    rankChangetarget: won ? 1 : 0,
    attackerName: p.name,
    attackerId: p.id,
    attackerVocation: p.vocation,
    attackerLv: p.lv,
    attackerFight: myPower,
    defenderName: defenderId ? nameOf(defenderId, players) : '篝火守卫',
    defenderId: defenderId || 'kr-guard',
    defenderVocation: 1,
    defenderLv: 1,
    defenderFight: defPower,
  };
  logMap.set(logId, log);
  const s = saveOf(p);
  if (!s.logs) s.logs = [];
  s.logs.unshift(logId);
  if (s.logs.length > 40) s.logs.length = 40;

  let gained: Array<{ tempId: string; count: number }> = [];
  if (won) {
    // 一个玩家同时只能占一个烤位：换位成功时释放旧烤位，
    // 否则 krSpotOfPlayer 会命中旧烤位（1901 显示错位、1914 踢人踢空）。
    for (const other of krSpots()) {
      if (other.spotId === seat.spotId) continue;
      if (other.occupyId !== p.id) continue;
      other.occupyId = '';
      other.team = [];
      other.defenseId = '';
      other.defenseTeam = [];
      other.state = 0;
      other.collectEnd = 0;
      other.rewardId = '';
    }
    seat.occupyId = p.id;
    seat.team = team;
    seat.defenseId = p.id;
    seat.defenseTeam = krDefenseOf(p);
    seat.state = 2;
    seat.collectEnd = now + KR_COLLECT_MS;
    seat.logId = logId;
    seat.updatedAt = now;
    const row = krRewardRowOf(seat);
    seat.rewardId = row ? row.kid : '';
    gained = krClaimsOf(seat, p.id);
  }
  const rankPayload = local
    ? null
    : {
      crossArenaRankPlayer: krSpots().filter((x) => x.occupyId).map((x) => {
        const own = players.find((q) => q.id === x.occupyId);
        return {
          id: x.occupyId,
          name: nameOf(x.occupyId, players),
          lv: own?.lv ?? 1,
          fight: team.reduce((sum, m) => sum + zhanliOfId(m.playerId, players), 0),
          score: x.meatType,
          isRobot: 0,
          rank: x.idx + 1,
          curTouxinag: '',
          curChenghao: '',
          vocation: own?.vocation ?? 1,
          serverId: 's1',
          fan: 0,
          tbcLv: 0,
          curTouXiangKuang: '',
        };
      }),
      myRank: won ? 1 : 0,
      myScore: myPower,
      isHuiFang: 0,
      zhanliSum: myPower,
      logId,
      teamId: seat.idx,
    };
  // 留快照给 1918 回放（1907 的载荷含 logId/teamId/isHuiFang，回放要复刻同一形状）。
  if (rankPayload) log.rankSnap = rankPayload;
  return { ok: true as const, won, spotId: seat.spotId, logId, rankPayload, gained, targetId };
}

/** 1911 GrillSuiCongTeam：随从队伍。行渲染依赖 guishuPlayer.pifuId，本轮恒空。 */
export function krHarvestPayload() {
  return { SuiCongTeamInfo: [] };
}

/** 烤肉背包（1912 / 1917 共用 ItemInfo 列表）。 */
function krItemInfos(items: Array<{ tempId: string; count: number }>) {
  return items.map((it, i) => ({
    tempId: it.tempId,
    uuid: 'kr-' + it.tempId + '-' + String(i),
    count: it.count,
    currIndexX: 0,
    currIndexY: i,
    isBind: 0,
    itemLv: 1,
    zhanli: 0,
    isRandomAttr: 1,
    mainAttr: [],
  }));
}

export function krBagPayload(p: PlayerRecord) {
  const s = saveOf(p);
  return { items: krItemInfos(s.items ?? []) };
}

/** 1917 预览：某玩家在我烤位上尚未领取的收益。 */
export function krPreviewPayload(p: PlayerRecord, playerId: string, players: PlayerRecord[]) {
  const spot = krSpotOfPlayer(p.id);
  if (!spot) return { items: [] };
  krTouch(spot);
  const claimed = saveOf(p).claimed ?? [];
  if (claimed.includes(spot.spotId + ':' + playerId)) return { items: [] };
  const target = playerId && spot.team.some((m) => m.playerId === playerId) ? playerId : spot.occupyId;
  return { items: krItemInfos(krClaimsOf(spot, target)) };
}

/** 1916 领取：把某队员的收益放进我的烤肉背包，记 claimed 防重复。 */
export function krClaim(p: PlayerRecord, playerId: string, players: PlayerRecord[]) {
  const spot = krSpotOfPlayer(p.id);
  if (!spot) return { ok: false as const, gained: [] as Array<{ tempId: string; count: number }> };
  krTouch(spot);
  if (spot.state !== 3) return { ok: false as const, gained: [] as Array<{ tempId: string; count: number }> };
  const target = playerId && spot.team.some((m) => m.playerId === playerId) ? playerId : spot.occupyId;
  const key = spot.spotId + ':' + target;
  const s = saveOf(p);
  if (!s.claimed) s.claimed = [];
  if (s.claimed.includes(key)) return { ok: false as const, gained: [] as Array<{ tempId: string; count: number }> };
  const gained = krClaimsOf(spot, target);
  if (gained.length === 0) return { ok: false as const, gained };
  if (!s.items) s.items = [];
  for (const g of gained) {
    const hit = s.items.find((x) => x.tempId === g.tempId);
    if (hit) hit.count += g.count;
    else s.items.push({ tempId: g.tempId, count: g.count });
  }
  s.claimed.push(key);
  return { ok: true as const, gained, target };
}

/** 1920 IdsMsg：我队伍里还有收益可领的 playerId。 */
export function krHarvestIds(p: PlayerRecord) {
  const spot = krSpotOfPlayer(p.id);
  if (!spot) return [] as string[];
  krTouch(spot);
  if (spot.state !== 3) return [] as string[];
  const claimed = saveOf(p).claimed ?? [];
  const out: string[] = [];
  for (const m of spot.team) {
    if (claimed.includes(spot.spotId + ':' + m.playerId)) continue;
    if (krClaimsOf(spot, m.playerId).length === 0) continue;
    out.push(m.playerId);
  }
  if (out.length === 0 && spot.occupyId && !claimed.includes(spot.spotId + ':' + spot.occupyId)) out.push(spot.occupyId);
  return out;
}

/** 1913：把烤肉背包清空交给调用方入包。 */
export function krTakeItems(p: PlayerRecord) {
  const s = saveOf(p);
  const items = s.items ?? [];
  s.items = [];
  return items;
}

/** 1914 踢人：只有团长能踢队员。 */
export function krKick(p: PlayerRecord, playerId: string): boolean {
  const spot = krSpotOfPlayer(p.id);
  if (!spot || spot.occupyId !== p.id) return false;
  const before = spot.team.length;
  // 只移除被踢的人：团长自己不能从队伍里掉出去（否则队伍变成「无团长」，
  // 客户端 KaoRouMainDlg 的 leaderPlayer / 队伍头部会整块空掉）
  spot.team = spot.team.filter((m) => m.playerId !== playerId);
  if (spot.team.length === before) return false;
  seatRefresh(spot);
  return true;
}

function seatRefresh(spot: KrSpot): void {
  spot.updatedAt = Date.now();
  if (spot.team.length === 0) {
    spot.occupyId = '';
    spot.state = 0;
    spot.collectEnd = 0;
  }
}

/** 1922 IntMsg{it}：今日已买体力次数。 */
export function krBuyInfo(p: PlayerRecord) {
  return { it: saveOf(p).buys ?? 0 };
}

/**
 * 1923 购买体力。
 * tiLiBuy="1,10;2,10;3,20;..." 是「第 N 次:单价」，tiLiBuyhuifu 是每次恢复点数，
 * tiLiBuywupin="10201;10003" 是两种可支付的货币道具（KaoRouBuyTLDlg 的两个 ItemCell），
 * 所以这里只按背包材料结算，不掺 p.gold。
 */
export function krBuy(p: PlayerRecord, itemId: string, has: (id: string) => number) {
  const s = saveOf(p);
  const buys = s.buys ?? 0;
  const limit = krConstInt('tiLiBuycishu', 10);
  const items = krConst('tiLiBuywupin').split(';').map((x) => x.trim()).filter((x) => x.length > 0);
  const want = String(itemId ?? '').trim();
  const payId = want || items[0] || '10201';
  if (buys >= limit) return { ok: false as const, it: buys, cost: { tempId: payId, count: 0 }, add: 0 };
  let cost = 0;
  for (const seg of krConst('tiLiBuy').split(';')) {
    const parts = seg.split(',');
    if (parts.length < 2) continue;
    if (Number(parts[0]) === buys + 1) { cost = Number(parts[1]); break; }
  }
  if (!Number.isFinite(cost) || cost <= 0) cost = 10;
  if (has(payId) < cost) return { ok: false as const, it: buys, cost: { tempId: payId, count: cost }, add: 0 };
  s.buys = buys + 1;
  const add = krConstInt('tiLiBuyhuifu', 10);
  s.stamina = Math.min(krStaminaLimit(), krStamina(p) + add);
  s.stamAt = Date.now();
  return { ok: true as const, it: s.buys, cost: { tempId: payId, count: cost }, add };
}

/** 1901 的体力展示需要常数，导出给探针断言用。 */
export function krUnlockLv(): number {
  return krConstInt('grillMeatUnlockLv', 25);
}

export function krTeamMemberNames(p: PlayerRecord, players: PlayerRecord[]): string[] {
  return krTeamOf(p).map((m) => nameOf(m.playerId, players));
}

export function krPlayerMsgOf(p: PlayerRecord) {
  return playerMsgOf(p);
}
