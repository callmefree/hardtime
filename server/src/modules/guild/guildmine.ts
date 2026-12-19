// 第 95 轮：公会矿场（KuangChang / GuildMine）面板族 11 号。
//   1981 GuildMineInfo      1982 IntMsg{it:0 报名 / 1 取消报名}   1983 GuildMineScheduleInfo
//   1984 GuildMineRankList  1985 GuildMinePlayerRankList          1986 GuildmineSignUpPlayerInfo
//   1987 IdMsg{str:mapId}   2015 GuildMineHofInfo                 2016 IdMsg{str:season} 领奖
//   2017 IdsMsg{strs:赛季}  2018 IdsListMsg{ids:[IdsMsg]}
//
// 客户端语义（client-hot/GuildMine*.ts、GuildBossDlg.ts、GuildManager.ts）：
//   1981：GuildMineContDlg.refresh 主载荷。phase 1 报名中 / 2 待开战 / 3 战斗中 / 4 已结束；
//         timeList[].time 与 closeTime 都是「秒」（new Date(1e3*t.time)、startTimer(1e3*秒)），
//         timeList[].type 1 周赛 / 2 月赛（客户端 filter(2==type)[0] 取月赛槽，必须存在一条）。
//         guildList[].serverId 必须 sN 形态（i.serverId.match(/s(\d+)/)[1] 不判空）。
//         mapUuid 会被 1987 原样回传，服务端回的 IdMsg.str 由 HexGameManager.showDlg 当 curMapId。
//         signUpAward：1 = 有蒙层（未领）/ 0 = 已领（客户端 k.active = 1==signUpAward）。
//   1982：sendMsgCallBack(it:0 报名 / it:1 取消报名)，msgmap 无 resp 类型 → 只回 code；成功后扇出 1981。
//   1983：GuildMineScheduleInfo{list:[{week, list[GuildMineRankInfo]}]}。
//   1984：str = 日期槽 time + "000"（毫秒串），只做回显；GuildMineRecordDlg 用它渲染公会榜。
//   1985：rankList.find(x=>x.playerInfo.playerMsg.id==selfId) 不判空 → 名次表必须包含自己，
//         否则 GuildMineRecordDlg.refresh 抛 TypeError。
//   1986：GuildmineSignUpPlayerInfo{playersList[ViewPlayer]}，客户端读 playerMsg.name/lv/zhanli/touxiangId。
//   1987：code 0 才进战场；本轮只回 mapId，Hex 战场（1988–1990 / 2012–2014 / 2019–2022 + 地图数据）未实现。
//   2015/2016：名人堂。awardStatus 0 未达成 / 1 可领 / 2 已领；2016 无 resp 类型 → 空 ack，
//         客户端收到 code 0 后自己重发 2015（onUpdateAward → onGetSeasonData）。
//   2017：GuildManager.dealMsg_2017 存 kuangSeasonList，getKuangSeasonList() 再 reverse 显示。
//   2018：与 1981.timeList 同长同序，第 i 项 = 第 i 个日期槽可选技能 id。
//
// 配置表：KuangChangConst（key / value）、KuangChangAward（排名档位，本轮只用 mingrentang 单条）、
//   KuangChangInfo（说明文本，客户端本地读）。**KuangChangTime 在客户端缓存里只有表名、没有数据行**
//   → GuildMineScheduleDlg.initEvent 的 getAllData("KuangChangTime").filter 与
//   GuildMineHofDlg.onShowSeasonInfo 的 .find 都会抛 TypeError，属上游配置数据缺陷，服务端无法绕过
//   （与第 89 轮宝石头饰同类），已记入 docs/status.md 的诚实边界。
//
// 周期模型（本地确定性，官方排期表缺失）：以 2026-01-05T05:00Z 为周一 05:00 锚点，
//   每周一 05:00 开报名 → 周六 12:00 截止 → 周六 20:00 开战 30 分钟 → 当周结束。
//   月赛槽取当月最后一个周日 20:00（已过则取下月），只用于 timeList 展示与 1987 的 mapId 选择。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { viewPlayerOf } from '../../core/playerview.ts';

const SEP = String.fromCharCode(96);

function readTable(name: string): string[][] {
  const raw = readFileSync(new URL('../../../data/config/' + name, import.meta.url).pathname, 'utf8');
  return raw
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .slice(2)
    .map((l) => l.split(SEP));
}

let _constMap: Map<string, string> | null = null;
function constMap(): Map<string, string> {
  if (_constMap) return _constMap;
  const m = new Map<string, string>();
  try {
    for (const r of readTable('KuangChangConst.txt')) m.set(String(r[0] ?? '').trim(), String(r[1] ?? '').trim());
  } catch {
    // 配置表缺失时退化为空表，所有取值走默认值
  }
  _constMap = m;
  return m;
}

/** KuangChangConst 的 key/value 取值 */
export function gmConst(key: string, fallback = ''): string {
  const v = constMap().get(key);
  return v === undefined || v === '' ? fallback : v;
}

/** array;, 列：先按分号切、再按逗号切（joinCondition = 5,150000,20 → [[5,150000,20]]） */
export function gmNested(key: string): string[][] {
  const v = gmConst(key, '');
  if (!v) return [];
  return v
    .split(';')
    .map((x) => x.split(',').map((y) => y.trim()))
    .filter((x) => x.length > 0 && x[0] !== '');
}

/** 报名门槛：金木/人数 5 人、总战力 150000、捐献 20（KuangChangConst.joinCondition） */
export function gmJoinCondition(): { members: number; zhanli: number; juanxian: number } {
  const row = gmNested('joinCondition')[0] ?? [];
  return { members: Number(row[0] ?? 0), zhanli: Number(row[1] ?? 0), juanxian: Number(row[2] ?? 0) };
}

/** 每周报名奖励（weekSignupReward = I0010007,2） */
export function gmSignReward(): [string, number][] {
  return gmNested('weekSignupReward').map((x) => [x[0], Number(x[1] ?? 1)] as [string, number]);
}

/** 每周取消报名上限（cancelSignupCount = 10） */
export function gmCancelLimit(): number {
  return Number(gmConst('cancelSignupCount', '10')) || 10;
}

/** 每日免费/付费恢复礼包 id 列表（recoverBag = 136;137;138;139），客户端按 verNum 下标取 */
export function gmRecoverBag(): string[] {
  return gmNested('recoverBag').map((x) => x[0] ?? '');
}

export function gmWeekMapId(): string {
  return gmConst('weekMapId', 'cczdz1001');
}

export function gmMonthMapId(): string {
  return gmConst('monthMapId', 'cczdz1002');
}

/** 名人堂奖励（mingrentang = I0010007,1） */
export function gmHofReward(): [string, number][] {
  return gmNested('mingrentang').map((x) => [x[0], Number(x[1] ?? 1)] as [string, number]);
}

// ---------------- 周期 ----------------

const WEEK_MS = 7 * 86400000;
const DAY_MS = 86400000;
/** 锚点：2026-01-05T05:00:00Z 是周一 05:00（官方「每周一 5:00 开报名」） */
const CYCLE_EPOCH = Date.UTC(2026, 0, 5, 5, 0, 0);
const SIGN_END = 5 * DAY_MS + 7 * 3600000;
const BATTLE_AT = 5 * DAY_MS + 15 * 3600000;
const BATTLE_LEN = 30 * 60000;
const MONTH_LEN = 45 * 60000;

export interface GmWeek {
  /** 周期序号（从锚点起算，可为负） */
  index: number;
  key: string;
  start: number;
  signEnd: number;
  battleAt: number;
  battleEnd: number;
  end: number;
}

export function gmWeekByIndex(index: number): GmWeek {
  const start = CYCLE_EPOCH + index * WEEK_MS;
  return {
    index,
    key: 'W' + String(index + 1),
    start,
    signEnd: start + SIGN_END,
    battleAt: start + BATTLE_AT,
    battleEnd: start + BATTLE_AT + BATTLE_LEN,
    end: start + WEEK_MS,
  };
}

export function gmWeekOf(now = Date.now()): GmWeek {
  return gmWeekByIndex(Math.floor((now - CYCLE_EPOCH) / WEEK_MS));
}

/** 当前阶段：1 报名中 / 2 待开战 / 3 战斗中 / 4 已结束 */
export function gmPhase(now = Date.now()): number {
  const w = gmWeekOf(now);
  if (now < w.signEnd) return 1;
  if (now < w.battleAt) return 2;
  if (now < w.battleEnd) return 3;
  return 4;
}

/** 当前阶段的结束时刻（秒级倒计时用，客户端 startTimer(1e3 * x)） */
export function gmCloseAt(now = Date.now()): number {
  const w = gmWeekOf(now);
  if (now < w.signEnd) return w.signEnd;
  if (now < w.battleAt) return w.battleAt;
  if (now < w.battleEnd) return w.battleEnd;
  return w.end;
}

/** 当月最后一个周日 20:00（已过则取下月）：月赛槽 */
export function gmMonthBattleAt(now = Date.now()): number {
  const d = new Date(now);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const pick = (yy: number, mm: number): number => {
    const last = new Date(Date.UTC(yy, mm + 1, 0, 20, 0, 0));
    last.setUTCDate(last.getUTCDate() - last.getUTCDay());
    return last.getTime();
  };
  let t = pick(y, m);
  if (t + MONTH_LEN < now) t = pick(y, m + 1);
  return t;
}

/** 月赛是否正在进行（用于 1987 选 monthMapId） */
export function gmMonthActive(now = Date.now()): boolean {
  const t = gmMonthBattleAt(now);
  return now >= t && now < t + MONTH_LEN;
}

export interface GmSlot {
  /** 毫秒（下发时转秒） */
  time: number;
  /** 1 周赛 / 2 月赛 */
  type: number;
  isNextGame: number;
  gameState: number;
}

function slotState(w: GmWeek, now: number): number {
  if (now < w.signEnd) return 1;
  if (now < w.battleEnd) return 2;
  return 3;
}

/** 日期槽：未来 4 个周赛 + 1 个月赛（客户端要求 type=2 的槽必须存在） */
export function gmSlots(now = Date.now()): GmSlot[] {
  const w = gmWeekOf(now);
  const out: GmSlot[] = [];
  for (let k = 0; k < 4; k++) {
    const wk = gmWeekByIndex(w.index + k);
    out.push({ time: wk.battleAt, type: 1, isNextGame: 0, gameState: slotState(wk, now) });
  }
  const mt = gmMonthBattleAt(now);
  out.push({ time: mt, type: 2, isNextGame: 0, gameState: mt + MONTH_LEN < now ? 3 : 0 });
  let marked = false;
  for (const s of out) {
    if (!marked && s.gameState !== 3 && s.gameState !== 4) {
      s.isNextGame = 1;
      marked = true;
    }
  }
  return out;
}

// ---------------- 存档 ----------------

export interface GmSave {
  /** 本周已报名（值 = 周期 key，取消后清空） */
  week?: string;
  /** 取消报名已用次数所属周期 */
  cancelWeek?: string;
  cancelNum?: number;
  /** 报名奖励已领的周期 */
  awardWeek?: string;
  /** 已领名人堂奖励的赛季 */
  hof?: string[];
}

function save(p: PlayerRecord): GmSave {
  if (!p.guildMine) p.guildMine = {};
  return p.guildMine;
}

export function gmSigned(p: PlayerRecord | null | undefined, weekKey = gmWeekOf().key): boolean {
  return String(p?.guildMine?.week ?? '') === weekKey;
}

export function gmCancelLeft(p: PlayerRecord | null | undefined, weekKey = gmWeekOf().key): number {
  const s = p?.guildMine;
  const used = String(s?.cancelWeek ?? '') === weekKey ? Number(s?.cancelNum ?? 0) : 0;
  return Math.max(0, gmCancelLimit() - used);
}

export interface GmActionResult {
  ok: boolean;
  reason: string;
  /** 需要发放的道具（由 index.ts 调 grantSignItems） */
  items: [string, number][];
}

/** 1982 it:0 报名：需有公会、处于报名阶段、本周未报名 */
export function gmSign(p: PlayerRecord, now = Date.now()): GmActionResult {
  const week = gmWeekOf(now);
  if (!p.guild) return { ok: false, reason: 'no-guild', items: [] };
  if (gmPhase(now) !== 1) return { ok: false, reason: 'phase', items: [] };
  if (gmSigned(p, week.key)) return { ok: false, reason: 'signed', items: [] };
  const s = save(p);
  s.week = week.key;
  const items: [string, number][] = [];
  if (String(s.awardWeek ?? '') !== week.key) {
    s.awardWeek = week.key;
    for (const it of gmSignReward()) items.push(it);
  }
  return { ok: true, reason: 'ok', items };
}

/** 1982 it:1 取消报名：需本周已报名且还有取消次数 */
export function gmCancelSign(p: PlayerRecord, now = Date.now()): GmActionResult {
  const week = gmWeekOf(now);
  if (!p.guild) return { ok: false, reason: 'no-guild', items: [] };
  if (!gmSigned(p, week.key)) return { ok: false, reason: 'not-signed', items: [] };
  if (gmCancelLeft(p, week.key) <= 0) return { ok: false, reason: 'limit', items: [] };
  const s = save(p);
  s.week = '';
  if (String(s.cancelWeek ?? '') !== week.key) {
    s.cancelWeek = week.key;
    s.cancelNum = 0;
  }
  s.cancelNum = Number(s.cancelNum ?? 0) + 1;
  return { ok: true, reason: 'ok', items: [] };
}

// ---------------- 名次 / 赛季 ----------------

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const FILLER_GUILDS: { id: string; name: string; lv: number; serverId: string }[] = [
  { id: 'gm-f1', name: '龙骧军', lv: 18, serverId: 's2' },
  { id: 'gm-f2', name: '虎贲营', lv: 16, serverId: 's1' },
  { id: 'gm-f3', name: '铁壁阁', lv: 14, serverId: 's3' },
  { id: 'gm-f4', name: '苍梧盟', lv: 12, serverId: 's2' },
  { id: 'gm-f5', name: '长风寨', lv: 11, serverId: 's3' },
];

export interface GmGuildRow {
  rank: number;
  name: string;
  icon: string;
  lv: number;
  score: number;
  serverId: string;
  guildFlagId: string;
  guildId: string;
  isEliminated: number;
}

function guildScore(id: string, weekKey: string): number {
  return 500 + (hash32(id + '|' + weekKey) % 4500);
}

/** 公会榜：真实公会（自己那家必在）+ 合成对手，按分数降序取前 size 名 */
export function gmGuildRows(self: { id: string; name: string; lv: number } | null, weekKey: string, size = 5): GmGuildRow[] {
  const rows: GmGuildRow[] = FILLER_GUILDS.map((g) => ({
    rank: 0,
    name: g.name,
    icon: '',
    lv: g.lv,
    score: guildScore(g.id, weekKey),
    serverId: g.serverId,
    guildFlagId: '1',
    guildId: g.id,
    isEliminated: 0,
  }));
  if (self) {
    rows.push({
      rank: 0,
      name: self.name || '我的公会',
      icon: '',
      lv: self.lv,
      score: guildScore(self.id, weekKey),
      serverId: 's1',
      guildFlagId: '1',
      guildId: self.id,
      isEliminated: 0,
    });
  }
  rows.sort((a, b) => b.score - a.score);
  const limit = Math.max(1, size);
  let out = rows.slice(0, limit);
  // 自己公会必须在榜内（GuildMineRecordDlg 对 guildList.find(selfGuildId) 不判空）：
  // 若排名落在榜外，顶掉最后一名再重排，而不是把名次表撑长。
  if (self) {
    const mine = rows.find((r) => r.guildId === self.id);
    if (mine && !out.some((r) => r.guildId === self.id)) {
      out = out.slice(0, limit - 1);
      out.push(mine);
      out.sort((a, b) => b.score - a.score);
    }
  }
  out.forEach((r, i) => {
    r.rank = i + 1;
    r.isEliminated = i === out.length - 1 && out.length > 3 ? 1 : 0;
  });
  return out;
}

export interface GmPlayerRow {
  rank: number;
  killNum: number;
  dieNum: number;
  damage: number;
  score: number;
  playerInfo: Record<string, unknown>;
}

function normView(v: ReturnType<typeof viewPlayerOf>): Record<string, unknown> {
  return { ...v, playerMsg: { ...v.playerMsg, serverId: 's1' } };
}

function fakeFoe(idx: number): PlayerRecord {
  const id = 'gm-foe-' + String(idx);
  return {
    id,
    accountId: id,
    name: '矿工' + String(idx + 1) + '号',
    race: 1,
    vocation: 1,
    sex: 1,
    lv: 60 + idx * 3,
    exp: 0,
    mapId: 'cczdz1001',
    mapX: 0,
    mapY: 0,
    money: 0,
    gold: 0,
    createdAt: 0,
    items: [],
    tasks: [],
    acceptable: [],
    doneTasks: [],
  } as unknown as PlayerRecord;
}

/** 个人榜：按分数降序；自己必在表内（客户端 rankList.find(selfId) 不判空） */
export function gmPlayerRows(
  p: PlayerRecord | null,
  mates: PlayerRecord[],
  weekKey: string,
  size = 10,
): GmPlayerRow[] {
  const entries: { id: string; view: Record<string, unknown>; score: number }[] = [];
  const seen = new Set<string>();
  const push = (x: PlayerRecord) => {
    if (seen.has(x.id)) return;
    seen.add(x.id);
    entries.push({
      id: x.id,
      view: normView(viewPlayerOf(x)),
      score: 200 + (hash32(x.id + '|' + weekKey) % 1800),
    });
  };
  if (p) push(p);
  for (const m of mates) push(m);
  for (let i = 0; i < 2; i++) push(fakeFoe(i));
  entries.sort((a, b) => b.score - a.score);
  const out = entries.slice(0, Math.max(1, size));
  return out.map((e, i) => ({
    rank: i + 1,
    killNum: (hash32(e.id + 'k') % 9) + 1,
    dieNum: hash32(e.id + 'd') % 5,
    damage: 5000 + (hash32(e.id + 'dm') % 40000),
    score: e.score,
    playerInfo: e.view,
  }));
}

/** 赛季名列表（最新在前）。2017 下发后客户端 reverse() 再按页取 */
export function gmSeasons(now = Date.now()): string[] {
  const d = new Date(now);
  const out: string[] = [];
  for (let k = 0; k < 3; k++) {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - k, 1));
    out.push('S' + String(t.getUTCFullYear()) + '_' + String(t.getUTCMonth() + 1).padStart(2, '0'));
  }
  return out;
}

/** 名人堂领奖状态：0 未达成 / 1 可领 / 2 已领 */
export function gmHofStatus(p: PlayerRecord | null, season: string, now = Date.now()): number {
  if (!p) return 0;
  if ((p.guildMine?.hof ?? []).includes(season)) return 2;
  return gmSeasons(now).includes(season) ? 1 : 0;
}

/** 2016 领名人堂奖励 */
export function gmClaimHof(p: PlayerRecord, season: string, now = Date.now()): GmActionResult {
  if (!p.guild) return { ok: false, reason: 'no-guild', items: [] };
  if (gmHofStatus(p, season, now) !== 1) return { ok: false, reason: 'status', items: [] };
  const s = save(p);
  s.hof = [...(s.hof ?? []), season];
  return { ok: true, reason: 'ok', items: gmHofReward() };
}

// ---------------- 载荷 ----------------

export interface GmCtxView {
  p: PlayerRecord | null;
  guild: PlayerRecord['guild'] | null;
  weekKey: string;
  now: number;
  signCount: number;
  signMates: PlayerRecord[];
}

/** 一次性收集 payload 需要的公会态（报名人数、报名成员） */
export function gmBuildCtx(p: PlayerRecord | null, allPlayers: PlayerRecord[], now = Date.now()): GmCtxView {
  const weekKey = gmWeekOf(now).key;
  const guild = p?.guild ?? null;
  const gid = guild?.id ?? '';
  const mates = gid ? allPlayers.filter((x) => x.guild?.id === gid && gmSigned(x, weekKey)) : [];
  return { p, guild, weekKey, now, signCount: mates.length, signMates: mates };
}

/** 1981 GuildMineInfo */
export function gmInfoPayload(c: GmCtxView) {
  const phase = gmPhase(c.now);
  const cond = gmJoinCondition();
  const members = c.guild?.members ?? [];
  const memberNum = members.length;
  // batch63：m 是存档 GuildMember（没有装备明细可实时算），优先用入会/申请时已写入的真实战力 m.zhanli；
  // 仅旧档 zhanli=0/缺失（无装备数据的兜底）才按基础斜率 1000+lv*20 估算，故保留公式并注释。
  const zhanli = members.reduce((n, m) => n + (Number(m.zhanli ?? 0) || 1000 + Number(m.lv ?? 1) * 20), 0);
  const juanxian = members.reduce((n, m) => n + Number(m.tatalContributor ?? 0), 0);
  const signed = gmSigned(c.p, c.weekKey);
  const award = signed && String(c.p?.guildMine?.awardWeek ?? '') === c.weekKey ? 0 : 1;
  const slots = gmSlots(c.now).map((s) => ({
    time: String(Math.floor(s.time / 1000)),
    type: s.type,
    isNextGame: s.isNextGame,
    gameState: s.gameState === 3 && !signed && s.time < c.now ? 4 : s.gameState,
    gameStateYue: 0,
  }));
  const self = c.guild ? { id: c.guild.id, name: c.guild.name, lv: c.guild.lv } : null;
  return {
    phase,
    closeTime: String(Math.floor(gmCloseAt(c.now) / 1000)),
    guildMembers: memberNum,
    guildZhanLi: String(zhanli),
    guildJuanXian: juanxian,
    timeList: slots,
    name: c.guild?.name ?? '矿场争夺战',
    isPlayerSignUp: signed ? 1 : 0,
    signUpCount: c.signCount,
    signUpAward: award,
    guildList: gmGuildRows(self, c.weekKey),
    isJoinYue: gmMonthActive(c.now) ? 1 : 0,
    cancelSignNum: gmCancelLeft(c.p, c.weekKey),
    mapUuid: gmMonthActive(c.now) ? gmMonthMapId() : gmWeekMapId(),
    isWeiHu: zhanli >= cond.zhanli && juanxian >= cond.juanxian && memberNum >= cond.members ? 0 : 1,
  };
}

/** 1983 GuildMineScheduleInfo：4 个周赛各一份公会榜 */
export function gmSchedulePayload(c: GmCtxView) {
  const w = gmWeekOf(c.now);
  const self = c.guild ? { id: c.guild.id, name: c.guild.name, lv: c.guild.lv } : null;
  const list: { week: number; list: GmGuildRow[] }[] = [];
  for (let k = 0; k < 4; k++) {
    const wk = gmWeekByIndex(w.index + k);
    list.push({ week: k + 1, list: gmGuildRows(self, wk.key) });
  }
  return { list };
}

/** 1984 GuildMineRankList（str 是日期槽毫秒串，仅回显） */
export function gmRankPayload(c: GmCtxView) {
  const self = c.guild ? { id: c.guild.id, name: c.guild.name, lv: c.guild.lv } : null;
  return { zhanqu: '1', guildList: gmGuildRows(self, c.weekKey) };
}

/** 1985 GuildMinePlayerRankList：带自己名次 */
export function gmPlayerRankPayload(c: GmCtxView) {
  const rows = gmPlayerRows(c.p, c.signMates, c.weekKey);
  const mine = rows.find((r) => String((r.playerInfo as any)?.playerMsg?.id ?? '') === String(c.p?.id ?? ''));
  return { zhanqu: '1', rankList: rows, myRank: mine ? mine.rank : 0 };
}

/** 1986 GuildmineSignUpPlayerInfo：本周报名成员 */
export function gmSignupPlayersPayload(c: GmCtxView) {
  return { playersList: c.signMates.map((x) => normView(viewPlayerOf(x))) };
}

/** 2015 GuildMineHofInfo */
export function gmHofPayload(c: GmCtxView, season: string) {
  const self = c.guild ? { id: c.guild.id, name: c.guild.name, lv: c.guild.lv } : null;
  return {
    eventName: season,
    awardStatus: gmHofStatus(c.p, season, c.now),
    guildList: gmGuildRows(self, season),
  };
}

/** 2017 IdsMsg：赛季列表 */
export function gmSeasonListPayload(now = Date.now()) {
  return { strs: gmSeasons(now) };
}

/** 2018 IdsListMsg：与 timeList 同长同序的技能 id 列表（KuangChangSkillData 本地缺失 → 客户端不画行） */
export function gmSkillsPayload(now = Date.now()) {
  const slots = gmSlots(now);
  return {
    ids: slots.map((s) => ({
      strs: s.type === 2 ? ['kc_month_1', 'kc_month_2'] : ['kc_week_1', 'kc_week_2', 'kc_week_3'],
    })),
  };
}
