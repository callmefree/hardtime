// 第 99 轮：世界 Boss 双族（试炼 WorldBoss 1831–1844 / TBC 世界 Boss 1782–1794）。
//
// 试炼（TrialField，客户端 worldBossDlg / WorldBossSubView / WorldBossManager / WorldBossDayRankView）：
//   1834 -> TrialFieldListInfo{bosslist:[IntStr3Msg]}
//         strValue = 该行的**首个怪 id**（worldBossDlg 用 worldBossData.bossId[0].indexOf(strValue) 反查行，
//         点击后把这个字符串原样回给 1835，所以它必须能被反查到）；strValue2 = 行名；
//         strValue3 = 倒计时**秒数字符串**（未开 = 距离开放的秒数）；intValue = 1 开放 / 0 未开。
//   1835 IdMsg{str = 1834 的 strValue 或怪物 id} -> TrialFieldInfo
//         bossId 必须是 MonsterData 里存在的怪 id（客户端拿去查 resId 做 spine）；
//         time 是**剩余秒数**（WorldBossSubView 用 startTimer(Number(time))，< 1800 秒时按钮变「即将结束」并禁用）；
//         nandu = 我的当前难度（1..10，10 关全清后 = 999 无尽，客户端显示「无尽」）；
//         awardStatus = [{it1: 2 已领 / 0 未达, it2: 行下标 + 1}]（客户端按 it2 == 奖励行下标 + 1 匹配）；
//         maxHurtRange 是**小数**（客户端 *100 显示百分比）；rank = 0 表示未上榜。
//   1836 -> 无 resp：进入战斗（空 ack，code = 0 时客户端关界面）
//   1837 IdMsg{str = 怪物 id} -> Partners{players:[ViewPlayer]}（客户端只读 players，拿去填助战列表）
//   1838 -> Partners（助战候选，客户端 1838 回调 code=0 后用它刷新助战面板）
//   1831 IdMsg{str = 怪物 id} -> DreamRankResp（单日伤害榜）
//   1832 -> TrialFieldChallengeLog（我的挑战日志）
//   1833 -> Int3Msg{it1,it2,it3}（红点三元组，**推送**：客户端 C2S_1833 只是「请刷新」）
//   1842 IntMsg{it = 步数} -> 空 ack（买挑战次数）
//   1844 -> IntStrMsg{strValue = 伤害数字}（战果弹窗 GuildLongPopDlg 只读 strValue 做 formatNum）
//
// TBC 世界 Boss（客户端 TBCWorldBossDlg / TBCWorldBossRankDlg / TBCWorldBossShopDlg）：
//   1782 -> Int4StrMsg{intValue = HP 百分比, intValue2 = 状态倒计时秒, intValue3 = 今日剩余击杀次数,
//                      intValue4 = 状态（0/1 未开、2 开启、3 结束）, strValue = 地图 Boss id}
//   1784 -> ArenaRankInfo（按当日伤害排名）
//   1787 IntMsg{it = 3 参加} -> MzTeam（客户端拿它当 roomData 直接开 FubenRoomDlg）
//   1793 -> IntStrMsgList{list:[{strValue: giftId, intValue: 剩余可买}]}
//   1794 IdMsg{str = giftId} -> 无 resp（空 ack，客户端收到后重发 1793）
//
// 世界 Boss 的 HP 与击杀是**进程内跨连接共享态**（SjShared）：1782 的 HP 百分比与 1784 的排行都读它，
// 因此 A 连接参加战斗后 B 连接立刻能看到血量下降与排行变化——这是本轮「跨连接同步」的落点。
import fs from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { viewPlayerOf, zhanliOf } from '../../../core/playerview.ts';
import { partnerPlayers } from '../room/rooms.ts';
import { PK_WB_KEY, pkTeamViewPlayers } from '../../skill_talent/partner.ts';

const SEP = '\u0060';
const WEEK = 7 * 86400000;

interface Cache {
  [name: string]: string[][];
}
const cache: Cache = {};

/** 配置表读取：Tab 分行 / 反引号分列 / 前两行是表头与类型行（与仓库其它模块一致）。 */
function readTable(name: string): string[][] {
  if (cache[name]) return cache[name];
  const url = new URL('../../../../data/config/' + name + '.txt', import.meta.url);
  const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
  const rows = text
    .split('\n')
    .filter((l) => l.length > 0)
    .slice(2)
    .map((l) => l.split(SEP));
  cache[name] = rows;
  return rows;
}

/** 「a,3;b,5」-> [['a',3],['b',5]]（配置里的 array;, 约定）。 */
function pairs(spec: string): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const part of String(spec ?? '').split(';')) {
    const one = part.trim();
    if (!one) continue;
    const kv = one.split(',');
    const key = (kv[0] ?? '').trim();
    if (!key) continue;
    out.push([key, Number(kv[1] ?? 0) || 0]);
  }
  return out;
}

/** 「a,b,c」-> ['a','b','c']（配置里 array, 约定：纯逗号数组，不带数量）。 */
function cols(spec: string): string[] {
  return String(spec ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// ---------------------------------------------------------------- 试炼：配置

export interface WbRow {
  id: string;
  name: string;
  resId: string;
  bossIds: string[];
  previousId: string;
}

let rowCache: WbRow[] | null = null;

/** worldBossData：5 行试炼首领，每行 11 个怪（第 1..10 关 + 第 11 个是无尽 999）。 */
export function wbRows(): WbRow[] {
  if (rowCache) return rowCache;
  rowCache = readTable('worldBossData').map((r) => ({
    id: r[0] ?? '',
    name: r[1] ?? '',
    resId: r[2] ?? '',
    bossIds: cols(r[3] ?? ''),
    previousId: r[4] ?? '',
  }));
  return rowCache;
}

/** 用 1834 的 strValue（首个怪 id）、行 id 或任意怪 id 反查试炼首领行。 */
export function wbRowByKey(key: string): WbRow | null {
  const k = String(key ?? '').trim();
  const rows = wbRows();
  if (!k) return rows[0] ?? null;
  return rows.find((r) => r.id === k || r.bossIds[0] === k || r.bossIds.includes(k)) ?? null;
}

let constCache: Map<string, string> | null = null;

function wbConstMap(): Map<string, string> {
  if (!constCache) {
    constCache = new Map();
    for (const r of readTable('worldBossConstData')) constCache.set((r[0] ?? '').trim(), (r[1] ?? '').trim());
  }
  return constCache;
}

export function wbConst(key: string): string {
  return wbConstMap().get(key) ?? '';
}

export function wbConstInt(key: string, fallback: number): number {
  const n = Number(wbConst(key));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** 挑战次数购买阶梯：price = 1,10;2,15;3,20;4,25;5,30 -> [{n:1,cost:10},...]。 */
export function wbPrices(): Array<{ n: number; cost: number }> {
  return pairs(wbConst('price'))
    .map(([a, b]) => ({ n: Number(a) || 0, cost: b }))
    .filter((x) => x.n > 0);
}

export function wbTicketId(): string {
  return wbConst('challengeItem') || 'I0020136';
}

export function wbCostItem(): string {
  return wbConst('costItem') || '10004';
}

let roleNumCache: Map<number, number> | null = null;

/** worldBossRoleNum：难度 -> 队伍人数（1..10、999）。 */
export function wbRoleNum(nandu: number): number {
  if (!roleNumCache) {
    roleNumCache = new Map();
    for (const r of readTable('worldBossRoleNum')) roleNumCache.set(Number(r[0]), Number(r[1]) || 0);
  }
  const n = roleNumCache.get(Number(nandu)) ?? roleNumCache.get(999) ?? 5;
  return n > 0 ? n : 5;
}

let hpCache: Map<string, number> | null = null;

/** MonsterData.maxHP（第 11 列）——试炼首领血量，用于算伤害百分比与通关。 */
export function wbMonsterHp(id: string): number {
  if (!hpCache) {
    hpCache = new Map();
    for (const r of readTable('MonsterData')) hpCache.set(r[0] ?? '', Number(r[10]) || 0);
  }
  const n = hpCache.get(String(id)) ?? 0;
  return n > 0 ? n : 2000000;
}

export interface WbAward {
  id: string;
  monsterId: string;
  nandu: number;
  range: number;
  rewards: Array<[string, number]>;
}

let awardCache: WbAward[] | null = null;

/** worldBossDamageAward：按（怪 id + 难度）分档的伤害奖励，range 是血量百分比。 */
export function wbAwards(): WbAward[] {
  if (awardCache) return awardCache;
  awardCache = readTable('worldBossDamageAward').map((r) => ({
    id: r[0] ?? '',
    monsterId: r[1] ?? '',
    nandu: Number(r[2]) || 0,
    range: Number(r[3]) || 0,
    rewards: pairs(r[4] ?? ''),
  }));
  return awardCache;
}

export function wbAwardsOf(monsterId: string, nandu: number): WbAward[] {
  return wbAwards().filter((a) => a.monsterId === monsterId && a.nandu === Number(nandu));
}

// ---------------------------------------------------------------- 试炼：时间窗与进度

/** 试炼周期起点（worldBossConstData.opentime，毫秒）。 */
export function wbEpoch(): number {
  return wbConstInt('opentime', Date.UTC(2026, 0, 6));
}

/**
 * 每个首领一周一换：以 opentime 所在周为 rows[0]，之后每周顺延一行。
 * 开放窗口 = 本周，窗口结束即轮换（客户端 1834 用 strValue3 做倒计时）。
 */
export function wbWindowOf(row: WbRow): { isOpen: boolean; remain: number; startsAt: number } {
  const rows = wbRows();
  const n = Math.max(1, rows.length);
  const idx = Math.max(0, rows.findIndex((r) => r.id === row.id));
  const epoch = wbEpoch();
  const now = Date.now();
  const weeks = Math.floor((now - epoch) / WEEK);
  const cur = ((weeks % n) + n) % n;
  const startOfWeek = epoch + weeks * WEEK;
  if (cur === idx) {
    return { isOpen: true, remain: Math.max(0, Math.round((startOfWeek + WEEK - now) / 1000)), startsAt: startOfWeek };
  }
  const delta = ((idx - cur) % n + n) % n;
  const startsAt = startOfWeek + delta * WEEK;
  return { isOpen: false, remain: Math.max(0, Math.round((startsAt - now) / 1000)), startsAt };
}

/** 每日重置键（本地日期）。 */
export function wbDayKey(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

export interface WbSave {
  day?: string;
  tries?: number;
  bought?: number;
  clear?: Record<string, number>;
  dmg?: Record<string, number>;
  claimed?: string[];
  logs?: { ts?: number; nandu?: number; bossName?: string; hurt?: number }[];
  tbcHurt?: number;
  tbcKills?: number;
  gift?: Record<string, number>;
}

/**
 * 取（并按日重置）玩家试炼存档：
 *   tries / bought / dmg / tbcHurt / tbcKills 按日清零；clear（通关进度）、claimed（已领奖励）、
 *   logs（战报）、gift（礼包购买）跨日保留——与客户端「历史战报 / 通关进度」的口径一致。
 */
export function wbSaveOf(p: PlayerRecord): WbSave {
  if (!p.worldBoss) p.worldBoss = {};
  const s = p.worldBoss;
  const day = wbDayKey();
  if (s.day !== day) {
    s.day = day;
    s.tries = wbConstInt('numberOfChallenges', 3);
    s.bought = 0;
    s.dmg = {};
    s.tbcHurt = 0;
    s.tbcKills = 0;
  }
  if (typeof s.tries !== 'number') s.tries = wbConstInt('numberOfChallenges', 3);
  if (typeof s.bought !== 'number') s.bought = 0;
  if (!s.clear) s.clear = {};
  if (!s.dmg) s.dmg = {};
  if (!s.claimed) s.claimed = [];
  if (!s.logs) s.logs = [];
  if (!s.gift) s.gift = {};
  return s;
}

/** 我在该首领行的当前难度：已通关 n 关 -> n+1（上限 10），10 关全清 -> 999 无尽。 */
export function wbStageOf(p: PlayerRecord, row: WbRow): number {
  const s = wbSaveOf(p);
  const cleared = Number(s.clear?.[row.id] ?? 0) || 0;
  if (cleared >= 10) return 999;
  return Math.min(10, Math.max(1, cleared + 1));
}

/** 难度 -> 怪 id（999 无尽取第 11 个）。 */
export function wbMonsterOf(row: WbRow, stage: number): string {
  const ids = row.bossIds;
  if (!ids.length) return row.id;
  if (Number(stage) >= 999) return ids[Math.min(ids.length - 1, 10)] ?? ids[ids.length - 1];
  const i = Math.max(0, Math.min(9, Math.floor(Number(stage) || 1) - 1));
  return ids[i] ?? ids[0];
}

/** 伤害 = 首领血量的 2%–10%（由玩家 id / 怪 / 难度 / 已造成伤害 / 日期 决定，确定性可复现）。 */
function strHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rollHurt(p: PlayerRecord, monsterId: string, stage: number, done: number, hp: number): number {
  const seed = strHash(p.id + '|' + monsterId + '|' + stage + '|' + done + '|' + wbDayKey());
  const base = 0.02 + (seed % 800) / 10000;
  const bump = Math.min(0.03, zhanliOf(p) / 400000);
  return Math.max(1, Math.round(hp * (base + bump)));
}

// ---------------------------------------------------------------- 试炼：载荷

/** 1834：试炼首领列表（客户端按 intValue==1 优先、再按 strValue3 升序排；batch61 strValue3=剩余毫秒，客户端直接 startTimer）。 */
export function wbListPayload() {
  const bosslist = wbRows().map((r) => {
    const w = wbWindowOf(r);
    return {
      strValue: r.bossIds[0] ?? r.id,
      strValue2: r.name,
      strValue3: String(w.remain * 1000),
      intValue: w.isOpen ? 1 : 0,
    };
  });
  return { bosslist };
}

/** 我今日在该怪上的累计伤害（试炼 / TBC 共用同一存档字段的两个子集）。 */
function dmgOf(p: PlayerRecord, monsterId: string): number {
  return Number(wbSaveOf(p).dmg?.[monsterId] ?? 0) || 0;
}

/** 1835：试炼详情（排行按「全服玩家在该怪上的累计伤害」现算）。 */
export function wbInfoPayload(p: PlayerRecord, key: string, all: PlayerRecord[]) {
  const row = wbRowByKey(key) ?? wbRows()[0];
  const w = wbWindowOf(row);
  const stage = wbStageOf(p, row);
  const monsterId = wbMonsterOf(row, stage);
  const hp = wbMonsterHp(monsterId);
  const s = wbSaveOf(p);
  const mine = dmgOf(p, monsterId);
  let better = 0;
  let total = 0;
  for (const q of all) {
    if (q.id === p.id) continue;
    const d = dmgOf(q, monsterId);
    if (d > 0) total += 1;
    if (d > mine) better += 1;
  }
  if (mine > 0) total += 1;
  const rank = mine > 0 ? better + 1 : 0;
  const denom = Math.max(1, total);
  const range = rank > 0 ? Math.max(1, Math.ceil((rank / denom) * 100)) + '%' : '100%';
  const awards = wbAwardsOf(monsterId, stage);
  const claimed = s.claimed ?? [];
  const awardStatus = awards.map((a, i) => ({ it1: claimed.includes(a.id) ? 2 : 0, it2: i + 1 }));
  return {
    bossId: monsterId,
    isOpen: w.isOpen ? 1 : 0,
    time: String(w.isOpen ? w.remain * 1000 : 0),
    rank,
    range,
    maxHurt: mine,
    maxHurtRange: (mine / hp).toFixed(4),
    awardStatus,
    nandu: stage,
    challengeNum: Number(s.tries ?? 0),
    buyNum: Number(s.bought ?? 0),
    listValue: row.bossIds,
  };
}

/** 1837 / 1838：助战队伍（人数取 worldBossRoleNum[难度]，超出部分只在 1838 里给出）。 */
export function wbTeamPayload(p: PlayerRecord, key: string, all = true) {
  const row = wbRowByKey(key) ?? wbRows()[0];
  const want = Math.max(1, Math.min(5, wbRoleNum(wbStageOf(p, row))));
  const mates = partnerPlayers(p);
  // 1837（code = 参战队伍）：玩家用 1840 配过战灵队伍就用真实队伍，否则退回按难度自动配人；
  // 1838（all = 候选名单）始终回全量佣兵表，不能受队伍影响。
  const team = all ? [] : pkTeamViewPlayers(p, PK_WB_KEY);
  const picked = team.length > 0
    ? team
    : (all ? mates.slice(0, Math.max(1, mates.length)) : mates.slice(0, Math.max(0, want - 1)));
  const players = [viewPlayerOf(p), ...picked];
  return {
    players,
    skillPrograms: players.map(() => ({ list: [{ intValue: 1, strValue: '' }], hdEndTime: String(Date.now() + 86400000) })),
    skillDefPrograms: [],
    moNengDefPrograms: [],
  };
}

/** 1831：试炼伤害榜（我的总分 + 前 10 名；人数不足时补 3 个确定性机器人占位）。 */
export function wbRankPayload(p: PlayerRecord, all: PlayerRecord[], key = '') {
  const row = wbRowByKey(key) ?? wbRows()[0];
  const stage = wbStageOf(p, row);
  const monsterId = wbMonsterOf(row, stage);
  const rows = all
    .map((q) => ({ q, hurt: dmgOf(q, monsterId), floor: wbStageOf(q, row) }))
    .filter((x) => x.hurt > 0)
    .sort((a, b) => b.hurt - a.hurt);
  const myHurt = dmgOf(p, monsterId);
  const myRank = myHurt > 0 ? (rows.findIndex((x) => x.q.id === p.id) + 1 || rows.length + 1) : 0;
  const list = rows.slice(0, 10).map((x, i) => ({
    rank: i + 1,
    floor: x.floor,
    times: 1,
    playerInfo: [
      {
        id: x.q.id,
        name: x.q.name,
        lv: x.q.lv ?? 1,
        zhanli: zhanliOf(x.q),
        touxiangId: '',
        talent: 0,
        race: 0,
      },
    ],
    playerOtherInfo: [viewPlayerOf(x.q)],
    hurt: x.hurt,
    hurtStr: String(x.hurt),
  }));
  return {
    rankType: 1,
    myRank,
    DreamRankPlayer: list,
    bossId: monsterId,
    sllyRank: String(myRank),
    sllyNanDu: String(stage),
    sllyHurt: String(myHurt),
    // r349 Batch 11C：删 myScore/maxRank —— DreamRankResp 无该字段（PROTO_DROP fieldDrops），
    // 客户端 WorldBossDayRankView 只读 myRank/sllyRank/sllyNanDu/sllyHurt/DreamRankPlayer。
  };
}

/** 1832：我的挑战日志（客户端按 timestamp 毫秒字符串分天显示）。 */
export function wbLogPayload(p: PlayerRecord) {
  const s = wbSaveOf(p);
  const logs = (s.logs ?? []).slice(-20).reverse();
  return {
    singleLog: logs.map((l) => ({
      timestamp: String(l.ts ?? Date.now()),
      nandu: Number(l.nandu ?? 1) || 1,
      vocations: [Number(p.vocation ?? 1) || 1],
      levels: [Number(p.lv ?? 1) || 1],
      bossName: String(l.bossName ?? ''),
      hurt: Number(l.hurt ?? 0) || 0,
    })),
  };
}

/** 1833：红点三元组（it1 首次开放 / it2 可挑战 / it3 有奖励可领）。 */
export function wbRedPayload(p: PlayerRecord) {
  const s = wbSaveOf(p);
  const open = wbRows().some((r) => wbWindowOf(r).isOpen);
  const canFight = open && (Number(s.tries ?? 0) > 0 || true);
  const claimed = s.claimed ?? [];
  const canReward = wbAwards().some((a) => {
    if (claimed.includes(a.id)) return false;
    const d = Number(s.dmg?.[a.monsterId] ?? 0);
    return d > 0 && d >= wbMonsterHp(a.monsterId) * a.range;
  });
  return { it1: 1, it2: canFight ? 1 : 0, it3: canReward ? 1 : 0 };
}

// ---------------------------------------------------------------- 试炼：动作

export interface WbFight {
  ok: boolean;
  reason: string;
  useTicket: boolean;
  hurt: number;
  monsterId: string;
  stage: number;
  cleared: boolean;
  awards: Array<[string, number]>;
}

/**
 * 1836 挑战：优先扣每日免费次数，没次数时用门票（useTicket=true，由调用方扣道具）。
 * 伤害写进 s.dmg（累计），累计达到首领血量即通关该关；伤害奖励按 range 达标自动发放
 * （客户端 awardStatus 只有 0 / 2 两态，没有「达标未领」的中间态，所以服务端达标即发放）。
 */
export function wbChallenge(p: PlayerRecord, key: string, tickets: number): WbFight {
  const row = wbRowByKey(key) ?? wbRows()[0];
  const fail: WbFight = {
    ok: false,
    reason: '',
    useTicket: false,
    hurt: 0,
    monsterId: '',
    stage: 0,
    cleared: false,
    awards: [],
  };
  if (!wbWindowOf(row).isOpen) return { ...fail, reason: 'closed' };
  const s = wbSaveOf(p);
  const stage = wbStageOf(p, row);
  const monsterId = wbMonsterOf(row, stage);
  const hp = wbMonsterHp(monsterId);
  const free = Number(s.tries ?? 0);
  if (free <= 0 && Number(tickets) <= 0) return { ...fail, reason: 'no_try' };
  const useTicket = free <= 0;
  if (!useTicket) s.tries = free - 1;
  const done = Number(s.dmg?.[monsterId] ?? 0);
  const hurt = rollHurt(p, monsterId, stage, done, hp);
  if (!s.dmg) s.dmg = {};
  s.dmg[monsterId] = done + hurt;
  if (!s.logs) s.logs = [];
  s.logs.push({ ts: Date.now(), nandu: stage, bossName: row.name, hurt });
  if (s.logs.length > 40) s.logs = s.logs.slice(-40);
  let cleared = false;
  const total = Number(s.dmg[monsterId]);
  if (total >= hp && stage < 999) {
    if (!s.clear) s.clear = {};
    const cur = Number(s.clear[row.id] ?? 0) || 0;
    s.clear[row.id] = Math.max(cur, stage);
    cleared = true;
  }
  const got: Array<[string, number]> = [];
  if (!s.claimed) s.claimed = [];
  for (const a of wbAwardsOf(monsterId, stage)) {
    if (s.claimed.includes(a.id)) continue;
    if (total >= hp * a.range) {
      s.claimed.push(a.id);
      got.push(...a.rewards);
    }
  }
  return { ok: true, reason: '', useTicket, hurt, monsterId, stage, cleared, awards: got };
}

export interface WbBuy {
  ok: boolean;
  reason: string;
  cost: number;
  item: string;
  added: number;
}

/** 1842 买挑战次数的**纯报价**（不落存档，调用方先校验货币再 Apply）。 */
export function wbBuyCost(p: PlayerRecord, n: number): WbBuy {
  const s = wbSaveOf(p);
  const max = wbConstInt('buyNumber', 5);
  const bought = Number(s.bought ?? 0);
  const step = Math.max(1, Math.floor(Number(n) || 1));
  const base: WbBuy = { ok: false, reason: '', cost: 0, item: wbCostItem(), added: 0 };
  if (bought + step > max) return { ...base, reason: 'limit' };
  const prices = wbPrices();
  let cost = 0;
  for (let i = 0; i < step; i++) {
    const pr = prices[bought + i] ?? prices[prices.length - 1];
    cost += pr ? pr.cost : 10;
  }
  return { ok: true, reason: '', cost, item: wbCostItem(), added: step };
}

/** 1842 真正落存档：次数 +n、已买次数 +n。 */
export function wbBuyApply(p: PlayerRecord, n: number): void {
  const s = wbSaveOf(p);
  const step = Math.max(1, Math.floor(Number(n) || 1));
  s.bought = Number(s.bought ?? 0) + step;
  s.tries = Number(s.tries ?? 0) + step;
}

/** 当前开放（本周）的试炼首领行；都不开放时退回第一行。 */
export function wbOpenRow(): WbRow {
  const rows = wbRows();
  return rows.find((r) => wbWindowOf(r).isOpen) ?? rows[0];
}

// ---------------------------------------------------------------- TBC 世界 Boss

export interface SjRow {
  id: string;
  openWeek: number[];
  openTime: string;
  endTime: string;
  tickets: Array<[string, number]>;
  maxPeople: number;
  partnerNum: number;
  mapId: string;
  mapBossId: string;
  participationAward: Array<[string, number]>;
  joinMaxNum: number;
}

/** shiJieBossData：单行，配世界 Boss 的开放时段与入场规则。 */
export function sjRow(): SjRow {
  const r = readTable('shiJieBossData')[0] ?? [];
  return {
    id: r[0] ?? 'sjbs',
    openWeek: cols(r[1] ?? '').map((x) => Number(x) || 0).filter((x) => x > 0),
    openTime: r[3] ?? '12:00~14:00',
    endTime: r[4] ?? '14:00~14:30',
    tickets: pairs(r[5] ?? ''),
    maxPeople: Number(r[6] ?? 5) || 5,
    partnerNum: Number(r[7] ?? 2) || 2,
    mapId: r[8] ?? 'fns005',
    mapBossId: r[9] ?? 'Hd_tbc00002',
    participationAward: pairs(r[10] ?? ''),
    joinMaxNum: Number(r[11] ?? 5) || 5,
  };
}

export interface SjGift {
  id: string;
  giftId: string;
  oldPrice: number;
  price: number;
  buyNum: number;
  awards: Array<[string, number]>;
  describe: string;
}

/** shiJieBossGift：世界 Boss 商店礼包（price=0 表示免费/活动价已到底）。 */
export function sjGifts(): SjGift[] {
  return readTable('shiJieBossGift').map((r) => ({
    id: r[0] ?? '',
    giftId: r[1] ?? '',
    oldPrice: Number(r[2] ?? 0) || 0,
    price: Number(r[3] ?? 0) || 0,
    buyNum: Number(r[4] ?? 1) || 1,
    awards: pairs(r[5] ?? ''),
    describe: r[7] ?? '',
  }));
}

/**
 * 「1;1」/「2;5」/「6;10」-> [起始名次, 结束名次]。
 * 注意 shiJieBossAward 的 rewardRange 是 array; 约定（先按分号切、每段再按逗号切），
 * 与 worldBossRankAward 的 rank1（array, 约定）口径不同，别混用 pairs()。
 */
function rangeCol(spec: string): [number, number] {
  const parts = String(spec ?? '')
    .split(';')
    .map((s) => Number(String(s).split(',')[0]) || 0);
  const a = parts[0] ?? 0;
  const b = parts.length > 1 ? parts[1] : a;
  return [a, b];
}

/** shiJieBossAward：按名次区间的伤害排行奖励（客户端自行按 rank 落在哪个区间取奖励）。 */
export function sjAwards() {
  return readTable('shiJieBossAward').map((r) => ({
    id: r[0] ?? '',
    range: rangeCol(r[1] ?? ''),
    rewards: pairs(r[2] ?? ''),
  }));
}

function hhmm(spec: string): { h: number; m: number } {
  const first = String(spec ?? '').split('~')[0] ?? '';
  const kv = first.split(':');
  return { h: Number(kv[0]) || 0, m: Number(kv[1]) || 0 };
}

/**
 * 世界 Boss 时段状态：0/1 未开、2 开启（remain = 距关闭秒数）、3 结束。
 * 本地联调钩子 SJBOSS_FORCE_OPEN=1：强制处于开启态（探针/验收用它跑参加战斗与跨连接共享血量，
 * 否则一天里只有 12:00~14:30 才能验到这条链路）。
 */
export function sjPhase(now = Date.now()): { state: number; remain: number } {
  if (process.env.SJBOSS_FORCE_OPEN === '1') return { state: 2, remain: 7200 };
  const row = sjRow();
  const d = new Date(now);
  const dow = d.getDay() === 0 ? 7 : d.getDay();
  if (row.openWeek.length && !row.openWeek.includes(dow)) return { state: 0, remain: 0 };
  const open = hhmm(row.openTime);
  const close = hhmm(String(row.endTime ?? '').split('~')[1] ?? row.endTime);
  const startMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), open.h, open.m, 0, 0).getTime();
  const endMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), close.h, close.m, 0, 0).getTime();
  if (now < startMs) return { state: 1, remain: Math.round((startMs - now) / 1000) };
  if (now < endMs) return { state: 2, remain: Math.round((endMs - now) / 1000) };
  return { state: 3, remain: 0 };
}

export interface SjShared {
  day: string;
  hp: number;
  hpMax: number;
  kills: number;
}

/** 世界 Boss 共享态：当日血量与击杀数由全服连接共享（1782 百分比与 1784 排行都读它）。 */
let shared: SjShared | null = null;

export function sjState(): SjShared {
  const day = wbDayKey();
  if (!shared || shared.day !== day) {
    const hpMax = wbMonsterHp(sjRow().mapBossId);
    shared = { day, hp: hpMax, hpMax, kills: 0 };
  }
  return shared;
}

/** 仅测试用：把共享态恢复为满血（探针每次从同一基线起跑）。 */
export function sjReset(): void {
  shared = null;
}

/** 1782：世界 Boss 面板。 */
export function sjInfoPayload(p: PlayerRecord) {
  const st = sjState();
  const ph = sjPhase();
  const row = sjRow();
  const s = wbSaveOf(p);
  const pct = Math.max(0, Math.min(100, Math.round((st.hp / Math.max(1, st.hpMax)) * 100)));
  const left = Math.max(0, row.joinMaxNum - Number(s.tbcKills ?? 0));
  return {
    intValue: pct,
    intValue2: ph.remain,
    intValue3: left,
    intValue4: ph.state,
    strValue: row.mapBossId,
  };
}

/** 第 211 轮：1781 TBC 世界 Boss 开闭播报。
 *  客户端 ActManager：intValue=1 且 intValue2=2 且系统 so_anyingzhizhan 开启 ⇒ 开播报并 tbcWorldBossIsOpen=true
 *  （随后自己发 C2S_1793 拉商店）；intValue != 1 或 intValue2 != 2/1 ⇒ 视为关闭。
 *  intValue2=2 表示「战斗进行中」（sjPhase state=2），=1 表示「准备中」也允许开系统（客户端同样接受 1）。
 *  本仓库没有独立的播报事件源，用 sjPhase 的真实当日窗口作为状态源，不凭空造公告。
 */
export function wb1781Notice() {
  const ph = sjPhase();
  const open = ph.state === 2 || ph.state === 1;
  return {
    strValue: String(ph.remain),
    intValue: open ? 1 : 0,
    intValue2: ph.state,
  };
}

/** 1784：世界 Boss 伤害排行（当日累计伤害，降序）。 */
export function sjRankPayload(p: PlayerRecord, all: PlayerRecord[]) {
  const rows = all
    .map((q) => ({ q, hurt: Number(wbSaveOf(q).tbcHurt ?? 0) }))
    .filter((x) => x.hurt > 0)
    .sort((a, b) => b.hurt - a.hurt);
  const mine = Number(wbSaveOf(p).tbcHurt ?? 0);
  const myRank = mine > 0 ? rows.findIndex((x) => x.q.id === p.id) + 1 : 0;
  const list = rows.slice(0, 20).map((x, i) => ({
    id: x.q.id,
    name: x.q.name,
    lv: x.q.lv ?? 1,
    fight: zhanliOf(x.q),
    score: x.hurt,
    isRobot: 0,
    rank: i + 1,
    curTouxinag: '',
    curChenghao: '',
    playerInfo: viewPlayerOf(x.q),
    vocation: Number(x.q.vocation ?? 1) || 1,
    serverId: 's1',
    fan: 0,
    skillPrograms: { list: [{ intValue: 1, strValue: '' }] },
    tbcLv: 0,
    curTouXiangKuang: '',
    // proto ArenaRankPlayer.ascriptionSerId 是 string（写 0 会让整帧 verify 失败、客户端收不到榜）
    ascriptionSerId: 's1',
    hurtString: String(x.hurt),
    monengId: 0,
    monengPrograms: { list: [] },
  }));
  return { arenaRankPlayer: list, myRank, myScore: mine, maxRank: list.length };
}

export interface SjJoin {
  ok: boolean;
  reason: string;
  hurt: number;
  awards: Array<[string, number]>;
  players: unknown[];
  mapId: string;
  mapBossId: string;
  ticketUsed?: [string, number];
}

/**
 * 1787 参加世界 Boss（客户端 it:3）：扣一次入场名额，对共享血量造成确定性伤害，
 * 回 MzTeam 形状的房间载荷给客户端开 FubenRoomDlg（真实战斗场景仍是下一轮的事）。
 */
export function sjJoin(p: PlayerRecord): SjJoin {
  const row = sjRow();
  const ph = sjPhase();
  const s = wbSaveOf(p);
  const fail: SjJoin = { ok: false, reason: '', hurt: 0, awards: [], players: [], mapId: row.mapId, mapBossId: row.mapBossId };
  if (ph.state !== 2) return { ...fail, reason: 'closed' };
  if (Number(s.tbcKills ?? 0) >= row.joinMaxNum) return { ...fail, reason: 'limit' };
  let ticketUsed: [string, number] | undefined;
  if (row.tickets.length) {
    const countOf = (tid: string) => (p.items ?? []).reduce((n, it) => n + (it.tempId === tid ? Number(it.count ?? 0) : 0), 0);
    // TBCWorldBossDlg.ts 使用 { checkMoreItem: t }，I0020135 / I0020137 任一满足即可入场
    const hit = row.tickets.find(([tid, cnt]) => countOf(tid) >= cnt);
    if (!hit) return { ...fail, reason: 'no-ticket' };
    ticketUsed = hit;
  }
  const st = sjState();
  const hurt = rollHurt(p, row.mapBossId, 1, Number(s.tbcHurt ?? 0), st.hpMax);
  s.tbcKills = Number(s.tbcKills ?? 0) + 1;
  s.tbcHurt = Number(s.tbcHurt ?? 0) + hurt;
  st.hp = Math.max(0, st.hp - hurt);
  st.kills += 1;
  const mates = partnerPlayers(p).slice(0, Math.max(0, row.partnerNum));
  return {
    ok: true,
    reason: '',
    hurt,
    awards: row.participationAward,
    players: [viewPlayerOf(p), ...mates],
    mapId: row.mapId,
    mapBossId: row.mapBossId,
    ticketUsed,
  };
}

/** 1793：世界 Boss 商店（剩余可买次数）。 */
export function sjGiftPayload(p: PlayerRecord) {
  const s = wbSaveOf(p);
  return {
    list: sjGifts().map((g) => ({
      strValue: g.giftId,
      intValue: Math.max(0, g.buyNum - Number(s.gift?.[g.id] ?? 0)),
    })),
  };
}

export interface SjGiftBuy {
  ok: boolean;
  reason: string;
  awards: Array<[string, number]>;
  price: number;
  giftId: string;
}

/** 1794 买礼包：price>0 的档在正式服走充值，本地直接按限购发放（已买的记在 s.gift）。 */
export function sjGiftBuy(p: PlayerRecord, giftId: string) {
  const key = String(giftId ?? '').trim();
  const g = sjGifts().find((x) => x.giftId === key) ?? sjGifts().find((x) => x.id === key);
  const fail: SjGiftBuy = { ok: false, reason: 'unknown', awards: [], price: 0, giftId: key };
  if (!g) return fail;
  const s = wbSaveOf(p);
  const got = Number(s.gift?.[g.id] ?? 0);
  if (got >= g.buyNum) return { ...fail, reason: 'limit', price: g.price, giftId: g.giftId };
  if (!s.gift) s.gift = {};
  s.gift[g.id] = got + 1;
  return { ok: true, reason: '', awards: g.awards, price: g.price, giftId: g.giftId };
}
