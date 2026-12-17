// 第 102 轮：前线战场（魔墟战场 Battlefront / moxiZhanChang 家族）。
//
// 客户端模块：BattlefrontMainView（大厅）/ BattlefrontSignDlg（报名 + 出战伙伴）/ BattlefrontTaskDlg /
//             BattlefrontMatchDlg / BattlefrontRiZhiDlg / BattlefrontRankDlg / BattlefrontMilitaryRankDlg /
//             BattlefrontView（战场内景，未覆盖）。
//
// 本轮覆盖 21 号：
//   1141 任务列表（RobotAccepttask）      1142 任务进度推送（Accepttask）
//   1143 领任务奖励（IdMsg -> IdMsg）      1144 战场公告推送（BattlefrontNotice）
//   1145 阶段推送（BattlefrontStateInfo）  1146 我的战场信息（BattlefrontInfo）
//   1147 设置出战伙伴（BattlefrontTeam）   1148 伙伴候选（BattlefrontPartners）
//   1149 我的队伍（BattlefrontTeam）       1150 匹配成功（BattlefrontMatch）
//   1151 准备（JoinRoom -> IdsMsg）        1152 战报（BattlefrontLog）
//   1153 战场排行（BattlefrontRankInfo）   1154 取消报名（无 resp，空 ack 推送）
//   1158 开战提示（IntMsg，it=3 关匹配框） 1160 击杀最多旗标（IntStrMsg 推送）
//   1161 报名（无 resp，空 ack 推送）      1162 荣誉值提示（IntMsg 推送）
//   1191 军衔详情（JunXianReq）            1192 军衔升变（Int2StrMsg）
//   1193 查看玩家（IdMsg -> AccPlayerInfo）
//
// 未覆盖（下一轮）：1155 BattlefieldData / 1156 强据点 / 1157 结算 SA / 1159 位置 / 1163 移动 / 1164 击杀播报
// —— 这些是 fmxzc10001 场景内的实时战斗数据，需要 AOI + 场景实例配合。
//
// 三条载荷不变量（踩过的坑）：
//   1) BattlefrontInfo.currJunXian 必须是 junXianCfgData 的**行 id**（junxian_lb / junxian_ts ...），
//      客户端拿它 getData 后直接读 lianmengName/buluoName 与 junXianOrder（取图集名），空串才走默认文案。
//   2) BattlefrontRankInfo.rankPlayerInfo 不能为空：BattlefrontRankDlg.initializePage 取 t[2]/t[0]/t[1]，
//      少于 3 条会 TypeError；plane 必须是能 replace(/[^0-9]/g) 的字符串（单服给 '1'）。
//   3) BattlefrontLog.logInfoList 不能为空：BattlefrontRiZhiDlg.refresh 直接读 t.logInfoList.length；
//      proto3 + defaults:false 下空 repeated 根本不会落键，客户端读到 undefined 就崩。
//      所以未参战时也下发一条**占位记录**（数值全 0，pvpStartTime=0），参战后按场次回放。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { viewPlayerOf, zhanliOf } from '../../../core/playerview.ts';
import { partnerPlayers } from '../room/rooms.ts';

const SEP = '\u0060';

function readTable(name: string): string[][] {
  const txt = readFileSync(new URL('../../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  return txt
    .split('\n')
    .slice(2)
    .filter((l) => l.length > 0)
    .map((l) => l.split(SEP));
}

function pairsOf(spec: string): [string, number][] {
  return spec
    .split(';')
    .filter((s) => s.length > 0)
    .map((s) => {
      const a = s.split(',');
      return [a[0], Number(a[1])] as [string, number];
    });
}

// ---- moxiZhanChangConstData（key / value） ----
const constMap = new Map<string, string>();
for (const r of readTable('moxiZhanChangConstData.txt')) if (r[0]) constMap.set(r[0], r[1] ?? '');

export function bfConst(key: string): string {
  return constMap.get(key) ?? '';
}
export function bfConstInt(key: string, fallback = 0): number {
  const raw = constMap.get(key);
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}
export function bfConstList(key: string): string[] {
  return bfConst(key).split(';').filter((s) => s.length > 0);
}
export function bfConstPairs(key: string): [number, number][] {
  return bfConstList(key).map((s) => {
    const a = s.split(',');
    return [Number(a[0]), Number(a[1])] as [number, number];
  });
}
export function bfConstNums(key: string): number[] {
  return bfConstList(key).map((s) => Number(s));
}

// ---- moxiZhanChangInfoData（单行 mxzc） ----
export interface BfInfoRow {
  mapId: string;
  openWeek: number[];
  openTime: string;
  duration: number;
  winningValue: number;
  peopleNumber: number;
  partnerNumber: number;
}
const infoRow: BfInfoRow = (() => {
  const r = readTable('moxiZhanChangInfoData.txt')[0] ?? [];
  return {
    mapId: r[1] ?? 'fmxzc10001',
    openWeek: (r[12] ?? '3,5').split(',').map((x) => Number(x)),
    openTime: r[13] ?? '20:00~22:00',
    duration: Number(r[14] ?? 600),
    winningValue: Number(r[15] ?? 2000),
    peopleNumber: Number(r[16] ?? 20),
    partnerNumber: Number(r[17] ?? 2),
  };
})();
export function bfInfo(): BfInfoRow {
  return { ...infoRow, openWeek: [...infoRow.openWeek] };
}

// ---- 阶段机：0 = 未开放（报名期也不可匹配）/ 1 = 报名与匹配 / 2 = 战斗中 ----
// 官方开放窗：moxiZhanChangInfoData.openWeek(3,5 = 周三/周五) + openTime(20:00~22:00)。
// 本地为了可测放宽：BF_FORCE_OPEN=1 恒报名期；有匹配房间时也保持报名期；窗外的 left 是距离开放的秒数。
let phaseOverride = 0;
export function bfSetPhaseOverride(phase: number): void {
  phaseOverride = phase;
}
export function bfPhase(): { phase: number; left: number } {
  if (phaseOverride > 0) return { phase: phaseOverride, left: infoRow.duration };
  if (process.env.BF_FORCE_OPEN === '1') return { phase: 1, left: infoRow.duration };
  const now = new Date();
  const day = now.getDay();
  const parts = infoRow.openTime.split('~');
  const toSec = (t: string): number => {
    const a = (t ?? '0:0').split(':');
    return Number(a[0]) * 3600 + Number(a[1]) * 60;
  };
  const startSec = toSec(parts[0] ?? '20:00');
  const endSec = toSec(parts[1] ?? '22:00');
  const cur = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  if (infoRow.openWeek.includes(day) && cur >= startSec && cur < endSec) {
    return { phase: 1, left: endSec - cur };
  }
  if (matchState) return { phase: 1, left: infoRow.duration };
  const wait = cur < startSec ? startSec - cur : 86400 - cur + startSec;
  return { phase: 0, left: wait };
}

// ---- moxiZhanChangTaskData（3 条：参与战场 / 击杀 / 胜利） ----
export interface BfTask {
  id: string;
  desc: string;
  awards: [string, number][];
  condition: string;
  pars: number[];
}
const taskRows: BfTask[] = readTable('moxiZhanChangTaskData.txt').map((r) => ({
  id: r[0],
  desc: r[2] ?? '',
  awards: pairsOf(r[3] ?? ''),
  condition: r[4] ?? '',
  pars: (r[5] ?? '')
    .split(',')
    .filter((s) => s.length > 0)
    .map((s) => Number(s)),
}));
export function bfTasks(): BfTask[] {
  return taskRows.map((t) => ({ ...t, awards: t.awards.map((a) => [a[0], a[1]] as [string, number]), pars: [...t.pars] }));
}

// ---- junXianCfgData（14 段军衔；range 是「按荣誉从高到低的百分位区间」） ----
export interface BfJunXian {
  id: string;
  buluoName: string;
  lianmengName: string;
  order: number;
  lo: number;
  hi: number;
}
const junXianRows: BfJunXian[] = readTable('junXianCfgData.txt').map((r) => {
  const rng = (r[4] ?? '-1').split(',');
  return {
    id: r[0],
    buluoName: r[1] ?? '',
    lianmengName: r[2] ?? '',
    order: Number(r[3] ?? 0),
    lo: rng.length > 1 ? Number(rng[0]) : -1,
    hi: rng.length > 1 ? Number(rng[1]) : -1,
  };
});
export function bfJunXianRows(): BfJunXian[] {
  return junXianRows.map((r) => ({ ...r }));
}
const JUNXIAN_TOP = 'junxian_ts';
export function bfJunXianOf(honor: number): string {
  const limit = Math.max(1, bfConstInt('honorLimit', 2500));
  if (honor >= limit) return JUNXIAN_TOP;
  const p = ((limit - honor) / limit) * 100;
  for (const r of junXianRows) {
    if (r.lo >= 0 && p >= r.lo && p < r.hi) return r.id;
  }
  return 'junxian_lb';
}

// ---- 玩家存档（store.PlayerRecord.battlefront） ----
export interface BfTeamSlot {
  id: string;
  idx: number;
}
export interface BfState {
  honor: number;
  score: number;
  weekHonor: number;
  lastWeekHonor: number;
  kills: number;
  battles: number;
  wins: number;
  claimed: Record<string, number>;
  team: BfTeamSlot[];
  signed: number;
}
function defaultState(): BfState {
  return {
    honor: 0,
    score: 0,
    weekHonor: 0,
    lastWeekHonor: 0,
    kills: 0,
    battles: 0,
    wins: 0,
    claimed: {},
    team: [],
    signed: 0,
  };
}
export function bfStateOf(p: PlayerRecord): BfState {
  // 注意：必须**原地**补默认值并返回同一个对象。曾经每次返回合并副本，导致
  // 「取到 state 再改字段」的调用方（单测里有）改的是废对象，存档没变。
  const box = p as unknown as { battlefront?: Partial<BfState> };
  if (!box.battlefront) {
    box.battlefront = defaultState();
    return box.battlefront as BfState;
  }
  const st = box.battlefront as BfState;
  const d = defaultState();
  for (const k of ['honor', 'score', 'weekHonor', 'lastWeekHonor', 'kills', 'battles', 'wins', 'signed'] as const) {
    if (typeof st[k] !== 'number') st[k] = d[k];
  }
  if (!st.claimed || typeof st.claimed !== 'object') st.claimed = {};
  if (!Array.isArray(st.team)) st.team = [];
  else st.team = st.team.map((t) => ({ id: String(t.id ?? ''), idx: Number(t.idx ?? 0) })).filter((t) => t.id.length > 0);
  return st;
}

// ---- 任务进度 ----
function taskProgressOf(st: BfState, condition: string): number {
  if (condition === 'F_CompleteBattle') return st.battles;
  if (condition === 'F_KillPlayer') return st.kills;
  if (condition === 'F_CompleteBattleAndWin') return st.wins;
  return 0;
}
function taskNeedOf(t: BfTask): number {
  return Math.max(1, t.pars[0] ?? 1);
}
function taskStatusOf(st: BfState, t: BfTask): number {
  if (st.claimed[t.id]) return 3;
  return taskProgressOf(st, t.condition) >= taskNeedOf(t) ? 2 : 1;
}
export function bfTaskPayload(p: PlayerRecord): { robotTask: unknown[] } {
  const st = bfStateOf(p);
  return {
    robotTask: taskRows.map((t) => {
      const need = taskNeedOf(t);
      const prog = Math.min(taskProgressOf(st, t.condition), need);
      return { id: t.id, status: taskStatusOf(st, t), list: [{ it1: prog, it2: prog }] };
    }),
  };
}
export function bfClaimTask(
  p: PlayerRecord,
  id: string
): { ok: boolean; awards?: [string, number][]; task?: BfTask } {
  const st = bfStateOf(p);
  const t = taskRows.find((r) => r.id === id);
  if (!t) return { ok: false };
  if (taskStatusOf(st, t) !== 2) return { ok: false };
  st.claimed[id] = 1;
  return { ok: true, awards: t.awards, task: t };
}

// ---- 大厅 ----
export function bfInfoPayload(p: PlayerRecord): Record<string, unknown> {
  const st = bfStateOf(p);
  return {
    currJunXian: bfJunXianOf(st.honor),
    honorValue: st.honor,
    match: signedIds.has(p.id) ? 1 : 0,
    weekHonor: st.weekHonor,
    score: st.score,
    lastWeekHonor: st.lastWeekHonor,
  };
}
export function bfStatePayload(): Record<string, unknown> {
  const ph = bfPhase();
  return { phase: ph.phase, leftTime: String(ph.left) };
}
export function bfNoticePayload(type: number, tempId: string, team: number): Record<string, unknown> {
  return { type, tempId, team };
}
export function bfKillFlagPayload(playerId: string, open: number): Record<string, unknown> {
  return { strValue: playerId, intValue: open };
}
export function bfHonorPayload(honor: number): Record<string, unknown> {
  // 1162 的响应类型是 IntStrMsg：客户端用 e.intValue 弹「荣誉 +N」，正文必须落 intValue
  return { intValue: honor, strValue: '' };
}

// ---- 出战伙伴（报名弹窗） ----
export function bfPartnersPayload(p: PlayerRecord): { players: unknown[]; skillPrograms: unknown[] } {
  const players = [viewPlayerOf(p), ...partnerPlayers(p)];
  return { players, skillPrograms: players.map(() => ({ list: [] })) };
}
export function bfTeamPayload(p: PlayerRecord): { partnerIds: unknown[] } {
  const st = bfStateOf(p);
  return { partnerIds: st.team.map((t) => ({ intValue: t.idx, intValue2: -1, strValue: t.id })) };
}
export function bfSetTeam(p: PlayerRecord, list: unknown[]): { ok: boolean } {
  const st = bfStateOf(p);
  const known = new Map(partnerCatalogIds(p).map((id) => [id, true]));
  const next: BfTeamSlot[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const e = raw as { strValue?: string; intValue?: number };
    const id = String(e?.strValue ?? '');
    if (!id || !known.has(id)) continue;
    if (next.some((x) => x.id === id)) continue;
    if (next.length >= infoRow.partnerNumber) break;
    next.push({ id, idx: Number(e?.intValue ?? 0) });
  }
  st.team = next;
  return { ok: true };
}
function partnerCatalogIds(owner?: PlayerRecord): string[] {
  return partnerPlayers(owner).map((v) => String((v as { playerMsg?: { id?: string } }).playerMsg?.id ?? '')).filter((s) => s.length > 0);
}

// ---- 排行榜 ----
function robots(count: number, prefix: string, owner?: PlayerRecord): unknown[] {
  const base = partnerPlayers(owner);
  if (!base.length) return [];
  const out: unknown[] = [];
  for (let i = 0; i < count; i++) {
    const src = base[i % base.length] as { playerMsg?: Record<string, unknown> };
    const msg = { ...(src.playerMsg ?? {}) };
    const name = '战场战士' + String(i + 1);
    msg.id = prefix + '-' + String(i + 1);
    msg.name = name;
    msg.serverId = '1';
    out.push({ ...(src as Record<string, unknown>), playerMsg: msg });
  }
  return out;
}
export function bfRankPayload(p: PlayerRecord): Record<string, unknown> {
  const st = bfStateOf(p);
  const selfView = viewPlayerOf(p);
  const selfZhanli = zhanliOf(p);
  const rows: { id: string; name: string; lv: number; score: number; zhanli: number; me: boolean; view: unknown }[] = [
    { id: p.id, name: p.name, lv: p.lv, score: st.score, zhanli: selfZhanli, me: true, view: selfView },
  ];
  const bots = robots(9, 'bf-bot', p) as { playerMsg?: { id?: string; name?: string; lv?: number; zhanli?: number } }[];
  bots.forEach((v, i) => {
    rows.push({
      id: String(v.playerMsg?.id ?? ''),
      name: String(v.playerMsg?.name ?? ''),
      lv: Number(v.playerMsg?.lv ?? 1),
      score: Math.max(0, 120 - i * 12),
      zhanli: Number(v.playerMsg?.zhanli ?? 0),
      me: false,
      view: v,
    });
  });
  rows.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));
  const myIdx = rows.findIndex((r) => r.me);
  const total = Math.max(1, rows.length);
  const rankPlayerInfo = rows.map((r, i) => ({
    rank: i + 1,
    floor: 0,
    times: 0,
    playerInfo: [
      {
        id: r.id,
        name: r.name,
        lv: r.lv,
        zhanli: r.zhanli,
        touxiangId: '',
        talent: 0,
        race: 0,
        vocation: 0,
        chengHaoId: '',
        serverId: '1',
        tbcLv: 0,
        touxiangKuangId: '',
      },
    ],
    playerOtherInfo: [r.view],
    hurt: r.score,
    hurtStr: String(r.score),
  }));
  return {
    rankPlayerInfo,
    myRank: myIdx + 1,
    myScore: st.score,
    myRankPercent: (((myIdx + 1) / total) * 100).toFixed(2),
    plane: '1',
  };
}

// ---- 战报（BattlefieldSA；空 repeated 会让客户端读到 undefined，必须至少一条） ----
function saOf(p: PlayerRecord, startMs: number, type: number, honor: number, points: number): Record<string, unknown> {
  return {
    type,
    points,
    honor,
    isNegative: 0,
    initialPoints: bfConstNums('basicPoints')[0] ?? 0,
    initialHonor: bfConstNums('basicHonors')[0] ?? 0,
    score: { it1: points, it2: honor },
    // pvpStartTime 是 int64：发毫秒**数字**（发字符串会 verify 失败，整帧丢失，客户端连战报都收不到）
    pvpStartTime: startMs,
    battlefieldData: {
      battlefieldInfoList: [
        {
          type: 1,
          teamData: [{ killCount: 0, deathCount: 0, cureCount: 0, hurtCount: 0, playerInfo: viewPlayerOf(p) }],
        },
        {
          type: 2,
          teamData: (robots(1, 'bf-log', p) as { playerMsg?: Record<string, unknown> }[]).map((v) => ({
            killCount: 0,
            deathCount: 0,
            cureCount: 0,
            hurtCount: 0,
            playerInfo: v,
          })),
        },
      ],
    },
  };
}
export function bfLogPayload(p: PlayerRecord): { logInfoList: unknown[] } {
  const st = bfStateOf(p);
  const maxLog = Math.max(1, bfConstInt('logNumber', 20));
  const count = Math.min(Math.max(st.battles, 1), maxLog);
  const out: unknown[] = [];
  const base = Date.now() - 3600e3;
  for (let i = 0; i < count; i++) {
    if (st.battles === 0) {
      out.push(saOf(p, 0, 1, 0, 0));
      break;
    }
    const per = Math.max(1, Math.floor(st.honor / Math.max(1, st.battles)));
    out.push(saOf(p, base + i * 600e3, i % 2 === 0 ? 1 : 2, per, per));
  }
  return { logInfoList: out };
}

// ---- 军衔 ----
export function bfJunXianPayload(p: PlayerRecord): Record<string, unknown> {
  const st = bfStateOf(p);
  const id = bfJunXianOf(st.honor);
  return {
    playerInfo: viewPlayerOf(p),
    currJunXian: id,
    currKillCount: st.kills,
    currRank: '',
    sqKillCount: st.kills,
    sqJunXian: id,
    totalKillCount: st.kills,
    maxJunXian: id,
    buluoOrLianmeng: 1,
    endTime: Date.now() + 7 * 864e5,
  };
}
export function bfJunXianRewardPayload(p: PlayerRecord): Record<string, unknown> {
  const st = bfStateOf(p);
  return { strValue: bfJunXianOf(st.honor), intValue: 1, intValue2: 1 };
}

// ---- 匹配（跨连接共享进程内状态） ----
// 报名集合按 playerId 记；两人以上报名即开房（本地双开即可走到匹配/准备/结算）。
// 一房两人：报名顺序决定红/蓝（先报名者在红队）。
interface BfMatch {
  roomId: string;
  startedAt: number;
  closeAt: number;
  signed: string[];
  ready: string[];
  settled: number;
}
const signedIds = new Set<string>();
const signedAt = new Map<string, number>();
let matchState: BfMatch | null = null;
let matchSeq = 0;

export function bfResetMatch(): void {
  signedIds.clear();
  signedAt.clear();
  matchState = null;
  matchSeq = 0;
}
export function bfSignedIds(): string[] {
  return [...signedIds];
}
export function bfIsSigned(id: string): boolean {
  return signedIds.has(id);
}
export function bfStartedAt(): number {
  return matchState?.startedAt ?? 0;
}
export function bfMatchRoom(): string {
  return matchState?.roomId ?? '';
}

function robotViewNo(name: string, idx: number, owner?: PlayerRecord): Record<string, unknown> {
  const base = (partnerPlayers(owner)[0] ?? viewPlayerOf({ id: 'bf-r-' + String(idx), name, lv: 1, race: 1, vocation: 1, sex: 1, exp: 0, mapId: '', mapX: 0, mapY: 0, money: 0, gold: 0, createdAt: 0, accountId: '', items: [], tasks: [], acceptable: [], doneTasks: [] } as unknown as PlayerRecord)) as { playerMsg?: Record<string, unknown> };
  const msg = { ...(base.playerMsg ?? {}) };
  msg.id = 'bf-r-' + String(idx);
  msg.name = name;
  msg.serverId = '1';
  msg.lv = 60;
  return { ...(base as Record<string, unknown>), playerMsg: msg };
}

export function bfSign(p: PlayerRecord, mapId?: string): { ok: boolean; started: boolean } {
  if (signedIds.has(p.id)) return { ok: true, started: matchState !== null };
  signedIds.add(p.id);
  signedAt.set(p.id, Date.now());
  const st = bfStateOf(p);
  st.signed = 1;
  if (mapId) st.team = st.team;
  if (signedIds.size >= 2 && !matchState) {
    matchSeq += 1;
    const order = [...signedAt.entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]);
    matchState = {
      roomId: 'bfroom' + String(matchSeq),
      startedAt: 0,
      closeAt: Date.now() + 60e3,
      signed: order,
      ready: [],
      settled: 0,
    };
    return { ok: true, started: true };
  }
  return { ok: true, started: false };
}

export function bfCancel(p: PlayerRecord): { ok: boolean; cancelled: boolean } {
  const had = signedIds.delete(p.id);
  signedAt.delete(p.id);
  const st = bfStateOf(p);
  st.signed = 0;
  if (matchState) {
    matchState.signed = matchState.signed.filter((x) => x !== p.id);
    matchState.ready = matchState.ready.filter((x) => x !== p.id);
    if (matchState.signed.length < 2) matchState = null;
  }
  return { ok: true, cancelled: had };
}

export function bfReady(p: PlayerRecord, roomId: string): { ok: boolean; allReady: boolean; ready: string[]; room: string } {
  if (!matchState) return { ok: false, allReady: false, ready: [], room: '' };
  if (roomId && roomId !== matchState.roomId) return { ok: false, allReady: false, ready: [...matchState.ready], room: matchState.roomId };
  if (!matchState.signed.includes(p.id)) return { ok: false, allReady: false, ready: [...matchState.ready], room: matchState.roomId };
  if (!matchState.ready.includes(p.id)) matchState.ready.push(p.id);
  const all = matchState.ready.length >= matchState.signed.length;
  if (all) matchState.startedAt = Date.now();
  return { ok: true, allReady: all, ready: [...matchState.ready], room: matchState.roomId };
}

export function bfMatchPayload(p: PlayerRecord): Record<string, unknown> {
  const m = matchState;
  if (!m) {
    return { roomId: '', closeTime: Date.now(), redlist: [], bluelist: [], readyPlayers: [] };
  }
  const redHalf = Math.ceil(m.signed.length / 2);
  const red = m.signed.slice(0, redHalf);
  const blue = m.signed.slice(redHalf);
  // 补机器人把两队各补到 3 人（BattlefrontMatch 的两列在客户端是列表渲染，空列表也不崩，但补上更像真实战场）
  const fill = (ids: string[], tag: string): unknown[] => {
    const out: unknown[] = [];
    ids.forEach((id) => {
      if (id === p.id) out.push(viewPlayerOf(p));
      else out.push(robotViewNo('战场对手' + tag, out.length + 1));
    });
    while (out.length < 3) out.push(robotViewNo('战场对手' + tag, out.length + 1));
    return out;
  };
  return {
    roomId: m.roomId,
    closeTime: m.closeAt,
    redlist: fill(red, 'R'),
    bluelist: fill(blue, 'B'),
    readyPlayers: [...m.ready],
  };
}

// 结算：胜方 honor 用 basicHonors[1]，负方 basicHonors[2]；kill 记 1 人（保证任务链可推进）。
export interface BfSettleResult {
  win: boolean;
  honor: number;
  points: number;
  kills: number;
  dead: boolean;
}
export function bfSettleOne(p: PlayerRecord, win: boolean): BfSettleResult {
  const st = bfStateOf(p);
  const basics = bfConstNums('basicHonors');
  const honors = bfConstNums('basicPoints');
  const honor = win ? (basics[1] ?? 240) : (basics[2] ?? 120);
  const points = win ? (honors[1] ?? 100) : (honors[2] ?? -40);
  const kills = win ? 1 : 0;
  st.battles += 1;
  if (win) st.wins += 1;
  st.kills += kills;
  st.honor += honor;
  st.weekHonor += honor;
  st.score = Math.max(0, st.score + points);
  return { win, honor, points, kills, dead: !win };
}
export function bfCloseMatch(): void {
  if (matchState) matchState.settled = 1;
  signedIds.clear();
  signedAt.clear();
  matchState = null;
}
