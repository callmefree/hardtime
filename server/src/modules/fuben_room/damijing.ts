// 第 140 轮：大秘境（DamiJing）十三号族。
//
// 覆盖消息（HOT 表；旧表 proto/msgmap.json 里 12 号整段不存在，仅 317 有 oldResp=IntMsg）：
//   C2S_317 空包 → IntMsg{it}         普通副本准备倒计时（毫秒，客户端 FubenEnterDlg.refresh 的 else 分支）
//   C2S_790 IdMsg{str roomId} → Room  按房间 id 拉房态（FubenManager.openDMJRoom 的回调分支）
//   C2S_792 IdMsg{str mapId}          大秘境 Boss 信息（无 resp 类型，只能回空帧）
//   C2S_793 JoinRoom                  大秘境房「准备」（与 305 同一条链）
//   C2S_795 空包 → IntMsg{it}         大秘境准备倒计时（毫秒，isBigMiJing 分支）
//   C2S_798 IdMsg{str mapId} → DmjCopyMapMonster  大秘境 Boss 面板
//   S2C_799 HeroDWLootList            通关战利品分配（纯推送）
//   S2C_800 MjPassInfo                通关结算（层数/用时/死亡/队伍，纯推送）
//   C2S_801 空包 → IntStrList         赛季成就进度（str=进度，list=[{strValue:成就id,intValue:0/1/2}]）
//   C2S_802 IdMsg{str 成就id} → IdMsg 领取成就
//   C2S_804 IdMsg{str mapId} → DreamRankResp   大秘境排行榜（FubenRankDlg selectTab 固定 5）
//   C2S_805 IntMsg{it verNum} → DmjWeekRank    每周层数/用时/名次
//   S2C_806 Int2Msg{it1 BOSS 已杀,it2 小怪已杀} 击杀进度（纯推送）
//
// 客户端硬约束（逐条实测，见 docs/damijing-hot.md）：
//   ① 317 / 795 的 IntMsg.it 必须是毫秒：FubenEnterDlg.onStartTime 里 leftTime=t.it，
//     initTime() 用 progBar.progress = leftTime / ConstLeftTime(FubenReadyTime=20000) 并每秒减 1000；
//     it=0 会立刻关面板并弹 SCRIPTFANYI000936（准备超时）。
//   ② 798 的 bossInfo 不能空：FubenView 直接读 bossInfo[0].death，空 repeated 被 protobufjs 省略成 undefined 会崩。
//   ③ 799 的 msg[curIndex] 必须存在且带 item[]：FubenReward1Dlg.refresh 用 list1.selectedId=curIndex 触发
//     list1SelectedEvent → list2.setData(s.item)，再读 lootAllData[bidIndex].leftime；msg 为空时 curIndex 只能是 -1。
//     同时 playerMsg 不能空：showTeamPerson 无参调用会直接遍历 teamPersonData。
//   ④ 800 的 playerInfo 至少 1 行：onShowPerson 遍历并读 playerMsg.name/lv/vocation 与 reliveTime。
//   ⑤ 801 的 str 必须可 Number（refreshView 用 Number(chengjiuData.str)/maxRewardCount），
//     list 用 strValue 比对成就 id 取 intValue（0 未达成 / 1 可领 / 2 已领）。
//   ⑥ 804 的 DreamRankPlayer 为空时客户端走 tipsNode 分支（不崩）；玩家名 / 职业 / 头像取自 playerInfo[i]。
//   ⑦ 805 的 mapId 必须命中 FubenConfig（showPlayerInfo 里 getData(FubenConfig,mapId).name 无判空），
//     players 是 ViewPlayer[] 且 playerMsg 齐全（FubenWeekRankTopItem 读 playerMsg.chenghaoId/name）。
//   ⑧ 806 的阈值来自 FubenConfig.boss.length 与 monsterCount，只用于染色，不参与结算。
//
// 诚实边界：
//   ① 大秘境没有小怪表（全配置无 Dmj 小怪行），806 的 it2 只在真杀掉非 BOSS 怪时增长，
//      FubenConfig.monsterCount=30 的阈值实际不可达，属官方表缺失。
//   ② 792 在热更表没有 resp 类型，客户端 ProtoUtil.decode 恒 null → 只能断言「帧已发、code=0」。
//   ③ 没有跨玩家周榜与全服排行：804 只回自己一条 + myRank，805 的 curRanking 恒 1、curRank 恒 100（100%）。
//   ④ 成就进度按「累计通关层数」记账（官方成就条件 conditionPara 只有 7/12/16 三个档，语义未公开）。
//   ⑤ 门票（FubenConfig.tickets=I0020001,35）本轮不扣，留 TODO；通关奖励沿用 server/data/fuben.json 的副本奖励表。
import { readFileSync } from 'node:fs';
import { getMap } from '../../core/maps.ts';
import { getMonster } from '../../core/monsters.ts';
import { playerMsgOf, viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const url = (name: string) => new URL('../../../data/config/' + name, import.meta.url).pathname;

interface RawTable {
  cols: Map<string, number>;
  rows: string[][];
}

function readTable(name: string): RawTable {
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(url(name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch {
    // 表缺失时退化成空表：面板拿到 0 进度而不是 500
  }
  return { cols, rows };
}

function at(t: RawTable, f: string[], k: string): string {
  const i = t.cols.get(k);
  return i === undefined ? '' : String(f[i] ?? '').trim();
}

let constCache: Map<string, string> | null = null;

function constVal(key: string, fallback: string): string {
  if (!constCache) {
    constCache = new Map();
    const t = readTable('ConstantData.txt');
    for (const f of t.rows) {
      const k = String(f[t.cols.get('key') ?? 0] ?? '').trim();
      if (k) constCache.set(k, String(f[t.cols.get('value') ?? 1] ?? '').trim());
    }
  }
  return constCache.get(key) ?? fallback;
}

/** 准备倒计时毫秒数（ConstantData.FubenReadyTime，与客户端 ConstLeftTime 同源）。 */
export function dmjReadyMs(): number {
  const n = Number(constVal('FubenReadyTime', '20000'));
  return Number.isFinite(n) && n > 0 ? n : 20000;
}

// ---- MapConfig.verNum：客户端 GameUtils.getMapVerNumType() 同口径 ----
let mapVerCache: Map<string, number> | null = null;

export function dmjVerNum(mapId: string): number {
  if (!mapVerCache) {
    mapVerCache = new Map();
    const t = readTable('MapConfig.txt');
    for (const f of t.rows) mapVerCache.set(at(t, f, 'id'), Number(at(t, f, 'verNum')) || 0);
  }
  return mapVerCache.get(String(mapId)) ?? 0;
}

/** 客户端 FubenMJChengJiuView: mijingVer = getMapVerNumType() + 1，成就表按 seasonType 过滤。 */
export function dmjSeasonType(mapId: string): number {
  return dmjVerNum(mapId) + 1;
}

// ---- damiJingChengJiuData ----
export interface DmjAchRow {
  seasonType: number;
  id: string;
  conditionPara: number;
  rewards: Array<{ tempId: string; count: number }>;
}

/**
 * "10004,100;I0030024,50" -> [{tempId,count}]
 * 也接受已解析好的数组（DmjAchRow.rewards 在表读取阶段就已解析，handler 里直接透传即可）。
 */
export function dmjParseRewards(
  raw: string | Array<{ tempId: string; count: number }>,
): Array<{ tempId: string; count: number }> {
  if (Array.isArray(raw)) {
    return raw
      .map((r) => ({ tempId: String(r?.tempId ?? '').trim(), count: Math.max(0, Number(r?.count) || 0) }))
      .filter((r) => !!r.tempId && r.count > 0);
  }
  return String(raw ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const p = s.split(',');
      return { tempId: String(p[0] ?? '').trim(), count: Number(p[1] ?? 0) || 0 };
    })
    .filter((r) => !!r.tempId);
}

let achCache: DmjAchRow[] | null = null;

function achAll(): DmjAchRow[] {
  if (!achCache) {
    const t = readTable('damiJingChengJiuData.txt');
    achCache = t.rows
      .map((f) => ({
        seasonType: Number(at(t, f, 'seasonType')) || 0,
        id: at(t, f, 'id'),
        conditionPara: Number(at(t, f, 'conditionPara')) || 0,
        rewards: dmjParseRewards(at(t, f, 'rewards')),
      }))
      .filter((r) => !!r.id)
      .sort((a, b) => a.conditionPara - b.conditionPara);
  }
  return achCache;
}

/** 抓取当前赛季（seasonType）的成就行，按 conditionPara 升序（客户端按门槛从小到大摆）。 */
export function dmjAchRows(seasonType: number): DmjAchRow[] {
  return achAll().filter((r) => r.seasonType === Number(seasonType));
}

export interface DmjRankRewardRow {
  rank: number;
  from: number;
  to: number;
  rewards: Array<{ tempId: string; count: number }>;
}

/** damiJingRankRewardData：rewardRange 是 "0,5" 形式的区间（客户端按区间反查名次段文案）。 */
export function dmjRankRewardRows(seasonType: number): DmjRankRewardRow[] {
  const t = readTable('damiJingRankRewardData.txt');
  return t.rows
    .filter((f) => (Number(at(t, f, 'seasonType')) || 0) === Number(seasonType))
    .map((f) => {
      const range = at(t, f, 'rewardRange').split(',');
      return {
        rank: Number(at(t, f, 'rank')) || 0,
        from: Number(range[0] ?? 0) || 0,
        to: Number(range[1] ?? 0) || 0,
        rewards: dmjParseRewards(at(t, f, 'rewards')),
      };
    })
    .sort((a, b) => a.from - b.from);
}

// ---- 玩家台账 ----
export interface DmjClear {
  /** 历史最高层 */
  best: number;
  /** 最近一次通关层数 */
  ceng: number;
  /** 最近一次通关用时（秒） */
  time: number;
  /** 最近一次通关死亡次数 */
  deaths: number;
  /** 通关次数 */
  times: number;
}

export interface DmjSave {
  /** 成就进度计数（累计通关层数） */
  points?: number;
  /** 成就领取状态：成就 id -> 0 未达成 / 1 可领 / 2 已领（缺省按 points 现算） */
  ach?: Record<string, number>;
  /** 每张图的通关记录 */
  clears?: Record<string, DmjClear>;
  /** 每周最好成绩：verNum -> {ceng,time} */
  week?: Record<string, { ceng: number; time: number }>;
}

/** 物化台账（首次访问时建空对象，避免各处 ?? {}）。 */
export function dmjStateOf(p: PlayerRecord): DmjSave {
  if (!p.dmj) p.dmj = { points: 0, ach: {}, clears: {}, week: {} };
  const s = p.dmj as DmjSave;
  if (!s.ach) s.ach = {};
  if (!s.clears) s.clears = {};
  if (!s.week) s.week = {};
  if (typeof s.points !== 'number') s.points = 0;
  return s;
}

export function dmjPointsOf(p: PlayerRecord): number {
  return dmjStateOf(p).points ?? 0;
}

/** 成就状态：已领优先，其次按门槛现算。 */
export function dmjAchStatus(p: PlayerRecord, row: DmjAchRow): number {
  const s = dmjStateOf(p);
  if (s.ach?.[row.id] === 2) return 2;
  return (s.points ?? 0) >= row.conditionPara ? 1 : 0;
}

/** 记录一次通关：累加成就进度、刷新最高层与本周成绩。返回本次记录。 */
export function dmjAddClear(p: PlayerRecord, mapId: string, ceng: number, secs: number, deaths: number): DmjClear {
  const s = dmjStateOf(p);
  const lv = Math.max(1, Number(ceng) || 1);
  const prev = s.clears![mapId] ?? { best: 0, ceng: 0, time: 0, deaths: 0, times: 0 };
  const next: DmjClear = {
    best: Math.max(prev.best, lv),
    ceng: lv,
    time: Math.max(0, Math.round(Number(secs) || 0)),
    deaths: Math.max(0, Math.round(Number(deaths) || 0)),
    times: prev.times + 1,
  };
  s.clears![mapId] = next;
  s.points = (s.points ?? 0) + lv;
  const ver = String(dmjVerNum(mapId));
  const w = s.week![ver];
  if (!w || lv > w.ceng || (lv === w.ceng && (!w.time || next.time < w.time))) {
    s.week![ver] = { ceng: lv, time: next.time };
  }
  return next;
}

// ---- 载荷 ----

/** IntStrList{str:进度, list:[{strValue:成就 id, intValue:状态}]} */
export function dmjAchPayload(p: PlayerRecord, mapId: string): Record<string, unknown> {
  const rows = dmjAchRows(dmjSeasonType(mapId));
  return {
    str: String(dmjPointsOf(p)),
    list: rows.map((r) => ({ strValue: r.id, intValue: dmjAchStatus(p, r) })),
  };
}

export interface DmjClaimResult {
  ok: boolean;
  reason: string;
  row: DmjAchRow | null;
}

/** 领取成就：只有状态 1（可领）能领，领完置 2（幂等）。 */
export function dmjAchClaim(p: PlayerRecord, idRaw: string, mapId: string): DmjClaimResult {
  const id = String(idRaw ?? '').trim();
  const rows = dmjAchRows(dmjSeasonType(mapId));
  const row = rows.find((r) => r.id === id) ?? null;
  if (!row) return { ok: false, reason: 'bad-id', row: null };
  const st = dmjAchStatus(p, row);
  if (st === 2) return { ok: false, reason: 'claimed', row };
  if (st !== 1) return { ok: false, reason: 'not-reach', row };
  const s = dmjStateOf(p);
  s.ach![id] = 2;
  return { ok: true, reason: 'ok', row };
}

export interface DmjMonsterView {
  id: string;
  tId: string;
  x: number;
  y: number;
  lv: number;
  hp: number;
  maxHp: number;
}

/** 按 FubenConfig.boss 造一条 MonsterMsg（没有活体实例时用）。 */
export function dmjBossRows(mapId: string): DmjMonsterView[] {
  const row = fubenBossList(mapId);
  const def = getMap(mapId);
  const bx = def?.x ?? 20;
  const by = def?.y ?? 20;
  return row.map((tId, i) => {
    const md = getMonster(tId);
    return {
      id: tId + '-d' + i,
      tId,
      x: bx + (i % 3) * 3,
      y: by - 3 - Math.floor(i / 3) * 3,
      lv: md?.lv ?? 1,
      hp: md?.maxHp ?? 100,
      maxHp: md?.maxHp ?? 100,
    };
  });
}

let bossCache: Map<string, string[]> | null = null;

function fubenBossList(mapId: string): string[] {
  if (!bossCache) {
    bossCache = new Map();
    const t = readTable('FubenConfig.txt');
    for (const f of t.rows) {
      bossCache.set(at(t, f, 'id'), at(t, f, 'boss').split(';').map((s) => s.trim()).filter(Boolean));
    }
  }
  return bossCache.get(String(mapId)) ?? [];
}

function monsterRow(m: DmjMonsterView): Record<string, unknown> {
  return {
    id: m.id,
    tId: m.tId,
    x: Math.round(m.x) || 0,
    y: Math.round(m.y) || 0,
    dir: 4,
    moveSpeed: 100,
    lv: m.lv,
    death: 0,
    canRelive: 0,
    curHp: String(Math.max(0, Math.round(m.hp))),
    maxHp: String(Math.max(0, Math.round(m.maxHp))),
    reliveTime: 0,
    canSeenPlayerIds: [],
    buffs: [],
    monsterName: '',
    group: '',
    belongTo: '',
    points: [],
  };
}

export interface DmjBossOpts {
  /** 剩余时间（毫秒），客户端 TimerComp.startTimer 按毫秒倒计 */
  leftime?: number;
  boxCount?: number;
  time?: number;
  allocationType?: number;
  teamMode?: number;
  leaderId?: string;
  rewardStatus?: number;
}

/** DmjCopyMapMonster：bossInfo 恒非空（空 repeated 会让 FubenView 读 bossInfo[0].death 崩）。 */
export function dmjBossInfoPayload(
  mapId: string,
  live: DmjMonsterView[] | null,
  opts: DmjBossOpts = {},
): Record<string, unknown> {
  const rows = live && live.length ? live : dmjBossRows(mapId);
  const body: Record<string, unknown> = {
    bossInfo: rows.map(monsterRow),
    leftime: String(Math.max(1000, Math.round(Number(opts.leftime ?? 600000) || 600000))),
    boxCount: Number(opts.boxCount ?? 1) || 0,
    allocationType: Number(opts.allocationType ?? 0) || 0,
    teamMode: Number(opts.teamMode ?? 0) || 0,
    leaderId: String(opts.leaderId ?? ''),
    rewardStatus: Number(opts.rewardStatus ?? 0) || 0,
  };
  // r349 Batch 11C：time 只有大秘境 DmjCopyMapMonster（798）才有（客户端 gamepb field4）；
  // 951 CopyMapMonster 无该字段（PROTO_DROP fieldDrops）——不回 time 让 951 编码不再丢键。
  if (opts.time !== undefined) body.time = Number(opts.time) || 0;
  return body;
}

export interface DmjPassOpts {
  mapId: string;
  ceng: number;
  /** 用时（毫秒，客户端 refresh 里 /1000 后格式化） */
  timeMs: number;
  deaths: number;
  isChallenge?: number;
}

/** MjPassInfo：playerInfo 至少 1 行（onShowPerson 无判空遍历）。 */
export function dmjPassPayload(p: PlayerRecord, opts: DmjPassOpts): Record<string, unknown> {
  const vp = viewPlayerOf(p) as unknown as Record<string, unknown>;
  return {
    mapId: String(opts.mapId),
    ceng: Math.max(1, Number(opts.ceng) || 1),
    playerInfo: [{ ...vp, reliveTime: Math.max(0, Math.round(Number(opts.deaths) || 0)) }],
    time: Math.max(0, Math.round(Number(opts.timeMs) || 0)),
    deathCount: Math.max(0, Math.round(Number(opts.deaths) || 0)),
    isChallenge: Number(opts.isChallenge ?? 0) || 0,
  };
}

/** HeroDWLootList：msg[curIndex] 必须存在且带 item[]；playerMsg 非空。 */
export function dmjLootPayload(
  p: PlayerRecord,
  rewards: Array<{ tId: string; count: number }>,
): Record<string, unknown> {
  const items = rewards.map((r, i) => ({
    item: {
      tempId: String(r.tId),
      uuid: 'dmj-loot-' + String(p.id) + '-' + i,
      count: Math.max(1, Number(r.count) || 1),
      isBind: 1,
      itemLv: 1,
    },
    needNum: 0,
    type: 1,
    index: i,
  }));
  const row = { index: 0, item: items, status: 0, leftime: 0 };
  return {
    msg: [row],
    type: 0,
    curIndex: 0,
    monsterId: '',
    playerMsg: [playerMsgOf(p)],
    fubenType: 0,
    itemid: '',
  };
}

/** DreamRankResp：只回自己一条（没有跨玩家排行），myRank<1 时客户端显示「未上榜」。 */
export function dmjRankPayload(p: PlayerRecord, mapId: string): Record<string, unknown> {
  const s = dmjStateOf(p);
  const c = s.clears?.[String(mapId)];
  const pm = playerMsgOf(p) as unknown as Record<string, unknown>;
  const info = {
    id: String(p.id),
    name: String(p.name ?? ''),
    lv: Number(p.lv) || 1,
    zhanli: zhanliOf(p),
    touxiangId: String(pm.touxiangId ?? ''),
    touxiangKuangId: String(pm.touxiangKuangId ?? ''),
    vocation: Number(p.vocation) || 0,
    serverId: '1',
    talent: 0,
    race: Number(p.race) || 0,
    chengHaoId: '',
    tbcLv: 0,
  };
  const row = {
    rank: 1,
    floor: c ? c.best : 0,
    times: c ? c.time : 0,
    playerInfo: [info],
    playerOtherInfo: [],
    hurt: 0,
    hurtStr: '0',
  };
  return {
    rankType: 5,
    myRank: c ? 1 : 0,
    DreamRankPlayer: c ? [row] : [],
    bossId: '',
    sllyRank: '',
    sllyNanDu: '',
    sllyHurt: '',
  };
}

/** DmjWeekRank：mapId 必须命中 FubenConfig；players 是 ViewPlayer[]（playerMsg 齐全）。 */
export function dmjWeekPayload(p: PlayerRecord, verNum: number): Record<string, unknown> {
  const s = dmjStateOf(p);
  const w = s.week?.[String(Number(verNum) || 0)];
  const mapId = dmjMapOfVer(Number(verNum) || 0);
  return {
    mapId,
    curRank: 100,
    curWeekCeng: w ? w.ceng : 0,
    curWeekTime: w ? w.time : 0,
    lastRank: 100,
    lastWeekCeng: 0,
    lastWeekTime: 0,
    players: [viewPlayerOf(p)],
    curRanking: 1,
    lastRanking: 0,
  };
}

/** 版本号 -> 第一张该版本的大秘境图（fmj1001 段 verNum 0 / fmj1020 段 verNum 1）。 */
export function dmjMapOfVer(verNum: number): string {
  const t = readTable('FubenConfig.txt');
  const ids = t.rows
    .filter((f) => (Number(at(t, f, 'isShow')) || 0) === 4)
    .map((f) => at(t, f, 'id'))
    .filter(Boolean);
  const hit = ids.find((id) => dmjVerNum(id) === Number(verNum));
  return hit ?? ids[0] ?? 'fmj1001';
}

/** S2C_806：it1 = 已杀 BOSS 数、it2 = 已杀小怪数（只用于客户端染色）。 */
export function dmjKillPayload(bossKills: number, mobKills: number): { it1: number; it2: number } {
  return {
    it1: Math.max(0, Math.round(Number(bossKills) || 0)),
    it2: Math.max(0, Math.round(Number(mobKills) || 0)),
  };
}

/** 单元测试用：清空模块级缓存。 */
export function dmjReset(): void {
  constCache = null;
  mapVerCache = null;
  achCache = null;
  bossCache = null;
}
