/**
 * 第 82 轮：副本内视野与宝箱（AOI 深化）。
 *
 * 覆盖消息（HOT 表）：
 *   C2S_320 / 789 → S2C_320 / S2C_789 CopyMapViewPlayer（副本内在场玩家，AOI 视野）
 *   C2S_330       → S2C_330 TeamFuBenPlayer（团本队伍分车）
 *   C2S_343 / 727 → S2C_343 / S2C_727 CopyBoxList（英雄副本 / 团本宝箱）
 *   C2S_336       → S2C_336 IntMsg{it}（自己的死亡次数）
 *   C2S_277       → S2C_277 BangPaiBossMap（帮派 Boss 地图页）
 *   C2S_752/1417/1496/1642/1786/1822/1843 → S2C_* NianShouMapMsg（特殊副本倒计时）
 *   C2S_781       → S2C_781 DaMiJingInfo（大秘境面板）
 *   C2S_803       → S2C_803 IntStrMsg{intValue: 赛季}
 *
 * 客户端硬约束（逐条实测，见 docs/copy-scene-hot.md）：
 *   1. CopyMapViewPlayer.players 与 dis 必须同长同序；dis 1 = 视野内（fb_yuan）、2 = 视野外（fb_li）。
 *   2. playerMsg.touxiangId / touxiangKuangId 必须是字符串：FubenView.updatePlayers 判的是
 *      "" != s.playerMsg.touxiangId，undefined 会走进 UIPlayerHead.init 分支。
 *   3. CopyBoxList.boxes[i].state 用 RewardState（0 UNCLAIMED / 1 CLAIMABLE / 2 CLAIMED）；
 *      FubenView.changeBoxInfo 按 teamMode==FubenTeamType.Team(1) 走团队红点、否则走个人红点。
 *   4. DaMiJingInfo.damijinglist[0].list 的 strValue 是副本 id（客户端按 fubenCfg3[t].id 反查），
 *      intValue=isOpen、intValue2=ceng、strValue2=='0' 才算双倍。
 *   5. 倒计时字段（NianShouMapMsg.closeTime / BangPaiBossMap.lefttime）是"剩余秒数"，
 *      客户端 timer.startTimer(n, -1, true) 直接当秒数倒计。
 */
import { readFileSync } from 'node:fs';
import { viewPlayerOf } from '../../../core/playerview.ts';
import { getMap } from '../../../core/maps.ts';
import type { PlayerRecord } from '../../../core/store.ts';

/** 视野半径（逻辑格）。copyViewBody 用它把同伴标成 1（视野内）/ 2（视野外）。 */
export const COPY_VIEW_RANGE = Number(process.env.COPY_VIEW_RANGE ?? 12);

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

function readTable(name: string): Table {
  const raw = readFileSync(new URL('../../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const head = (lines[0] ?? '').split(SEP);
  const rows = lines.slice(2).filter((l) => l.trim().length > 0).map((l) => l.split(SEP));
  return { head, rows };
}

function field(row: string[], head: string[], name: string): string {
  const i = head.indexOf(name);
  return i >= 0 ? String(row[i] ?? '') : '';
}

export interface FubenRow {
  mapId: string;
  /** FubenConfig.boss 列（';' 分隔的 Bs… id），客户端 FubenView.bossList 也吃这一列 */
  boss: string[];
  monsterCount: number;
  maxCeng: number;
  mainType: number;
  isShow: number;
}

let fubenCache: Map<string, FubenRow> | null = null;

export function fubenRowOf(mapId: string): FubenRow | null {
  if (!fubenCache) {
    const { head, rows } = readTable('FubenConfig.txt');
    fubenCache = new Map();
    for (const row of rows) {
      const id = field(row, head, 'id');
      if (!id) continue;
      fubenCache.set(id, {
        mapId: id,
        boss: field(row, head, 'boss').split(/[;,]/).map((s) => s.trim()).filter(Boolean),
        monsterCount: Number(field(row, head, 'monsterCount')) || 0,
        maxCeng: Number(field(row, head, 'maxCeng')) || 0,
        mainType: Number(field(row, head, 'mainType')) || 0,
        isShow: Number(field(row, head, 'isShow')) || 0,
      });
    }
  }
  return fubenCache.get(String(mapId)) ?? null;
}

/** 大秘境图：MapConfig.special == 8（fmj1001..fmj1025）。 */
export function isBigMiJingMap(mapId: string): boolean {
  return getMap(String(mapId))?.special === 8;
}

let miJingIds: string[] | null = null;

/** 与客户端 fubenCfg3 同口径：FubenConfig.isShow == 4 的行。 */
export function miJingFubenIds(): string[] {
  if (!miJingIds) {
    const { head, rows } = readTable('FubenConfig.txt');
    miJingIds = rows.filter((r) => field(r, head, 'isShow') === '4').map((r) => field(r, head, 'id')).filter(Boolean);
  }
  return miJingIds;
}

let seasonCache: number | null = null;

/** 当前赛季：damiJingSaiJiData 里 seasonOpen == 1 的 seasonId（没有就退化成 1）。 */
export function curSeason(): number {
  if (seasonCache === null) {
    const { head, rows } = readTable('damiJingSaiJiData.txt');
    const open = rows.find((r) => field(r, head, 'seasonOpen') === '1');
    seasonCache = Number(open ? field(open, head, 'seasonId') : 0) || 1;
  }
  return seasonCache;
}

/** 大秘境币上限（damiJingConstData.mijingbiMax）。 */
function miJingBiMax(): number {
  const { head, rows } = readTable('damiJingConstData.txt');
  const row = rows.find((r) => field(r, head, 'key') === 'mijingbiMax');
  return Number(row ? field(row, head, 'value') : 0) || 2000;
}

// ---- 场景视野 ----

/** 参与场景视图的最小连接面（index.ts 的 Ctx 结构上满足它）。 */
export interface ScenePeer {
  player: PlayerRecord | null;
  px: number;
  py: number;
  dead?: boolean;
}

export interface CopyViewOpts {
  /** 大秘境层数（RoomState.ceng） */
  floor?: number;
  leaderId?: string;
  /** 1 = 大秘境挑战模式（客户端显示挑战图标） */
  isChallenge?: number;
  /** 已击杀 Boss 数（客户端 lbBossKill） */
  bossKill?: number;
  /** 已击杀小怪数（客户端 lbMonsterKill） */
  monsterKill?: number;
  daoshi?: { playerId: string; post: number }[];
}

/** ViewPlayer + 两个头像字符串字段（客户端 "" != touxiangId 判空，undefined 会进 init 分支）。 */
function sceneViewOf(p: PlayerRecord, dead: boolean): Record<string, unknown> {
  const v = viewPlayerOf(p) as Record<string, unknown>;
  const msg = v.playerMsg as Record<string, unknown>;
  msg.touxiangId = String(msg.touxiangId ?? '');
  msg.touxiangKuangId = String(msg.touxiangKuangId ?? '');
  if (dead) msg.death = 1;
  return v;
}

export interface CopyViewBody {
  players: Record<string, unknown>[];
  dis: number[];
  leaderId: string;
  floor: number;
  daoshi: { playerId: string; post: number }[];
  ischallenge: number;
  monsterNum: { it1: number; it2: number };
}

/** CopyMapViewPlayer：自己排第一，其余按距离升序；dis 与 players 同长同序。 */
export function copyViewBody(self: ScenePeer, peers: ScenePeer[], opts: CopyViewOpts = {}): CopyViewBody {
  const me = self.player;
  const range2 = COPY_VIEW_RANGE * COPY_VIEW_RANGE;
  const others = peers
    .filter((q) => q !== self && q.player)
    .map((q) => {
      const dx = (q.px ?? 0) - (self.px ?? 0);
      const dy = (q.py ?? 0) - (self.py ?? 0);
      return { q, d2: dx * dx + dy * dy };
    })
    .sort((a, b) => a.d2 - b.d2);
  const ordered = me ? [self, ...others.map((x) => x.q)] : others.map((x) => x.q);
  const players = ordered.filter((q) => q.player).map((q) => sceneViewOf(q.player!, !!q.dead));
  const dis = ordered.filter((q) => q.player).map((q) => {
    if (q === self) return 1;
    const dx = (q.px ?? 0) - (self.px ?? 0);
    const dy = (q.py ?? 0) - (self.py ?? 0);
    return dx * dx + dy * dy <= range2 ? 1 : 2;
  });
  return {
    players,
    dis,
    leaderId: String(opts.leaderId || me?.id || ''),
    floor: Number(opts.floor ?? 0) || 0,
    daoshi: opts.daoshi ?? [],
    ischallenge: Number(opts.isChallenge ?? 0) || 0,
    monsterNum: { it1: Number(opts.bossKill ?? 0) || 0, it2: Number(opts.monsterKill ?? 0) || 0 },
  };
}

export interface TeamFubenBody {
  players: Record<string, unknown>[];
  leaderId: string;
  daoshi: { playerId: string; post: number }[];
}

/** TeamFuBenPlayer：FuBenTeam{teamGroup: FuBenTeamSing[], iszhuzhan}，一车最多 5 人。 */
export function teamFubenBody(self: ScenePeer, peers: ScenePeer[], leaderId: string, opts: { zhuZhan?: boolean } = {}): TeamFubenBody {
  const me = self.player;
  const range2 = COPY_VIEW_RANGE * COPY_VIEW_RANGE;
  const others = peers.filter((q) => q !== self && q.player);
  const ordered = me ? [self, ...others] : others;
  const group = ordered.slice(0, 5).filter((q) => q.player).map((q) => {
    const p = q.player!;
    let dis = 1;
    if (q !== self) {
      const dx = (q.px ?? 0) - (self.px ?? 0);
      const dy = (q.py ?? 0) - (self.py ?? 0);
      dis = dx * dx + dy * dy <= range2 ? 1 : 2;
    }
    return {
      dis,
      name: p.name,
      id: p.id,
      vocation: p.vocation,
      lv: p.lv,
      touxiangId: '',
      death: q.dead ? 1 : 0,
      isHaveTeamWish: 0,
      wishReviveCount: 0,
      tbcLv: 0,
      touxiangKuangId: '',
    };
  });
  return {
    players: [{ teamGroup: group, iszhuzhan: opts.zhuZhan ? 1 : 0 }],
    leaderId: String(leaderId || me?.id || ''),
    daoshi: [],
  };
}

// ---- 宝箱 ----

export interface CopyBoxListBody {
  boxes: { bossId: string; collectId: string[]; collectTempId: string; state: number; boxCount: number }[];
  playerId: string;
  magnificationCount: number;
  teamMode: number;
  allocationType: number;
}

/**
 * CopyBoxList：每个 Boss 一个宝箱格，state 用 RewardState（0 UNCLAIMED / 1 CLAIMABLE / 2 CLAIMED）。
 * 官服口径（client-hot/FubenBoxDlg + FubenBoxMonsterItem + RuleData）：
 *  - 未击杀 Boss → UNCLAIMED(0)，boxCount=0；
 *  - Boss 已击杀、宝箱尚未开启 → CLAIMABLE(1)，boxCount=倍率数（默认 1）；
 *  - 已开启/已领 → CLAIMED(2)，boxCount=0。
 * 兼容旧档：opened 下标数组（p.fubenBoxes）仍按 CLAIMED 处理。
 * teamMode 1 = 团本/队长模式（FubenTeamType.Team），0 = 英雄副本默认模式。
 */
export function boxListBody(
  mapId: string,
  opened: number[] = [],
  opts: {
    playerId?: string;
    teamMode?: number;
    allocationType?: number;
    magnification?: number;
    /** 本图已击杀 Boss 的 tId 集合（场景 monsters 中 dead 的 Boss） */
    deadBoss?: Iterable<string>;
    /** 场景/玩家已开启宝箱对应的 Boss id 集合 */
    openedBoss?: Iterable<string>;
  } = {},
): CopyBoxListBody {
  const row = fubenRowOf(mapId);
  const bosses = row?.boss ?? [];
  const dead = new Set<string>([...(opts.deadBoss ?? [])].map((s) => String(s)));
  const openedIds = new Set<string>([...(opts.openedBoss ?? [])].map((s) => String(s)));
  const mult = Math.max(1, Number(opts.magnification ?? 0) || 1);
  return {
    boxes: bosses.map((bossId, i) => {
      const claimed = opened.includes(i) || openedIds.has(String(bossId));
      const claimable = !claimed && dead.has(String(bossId));
      return {
        bossId,
        collectId: [],
        collectTempId: '',
        state: claimed ? 2 : (claimable ? 1 : 0),
        boxCount: claimable ? mult : 0,
      };
    }),
    playerId: String(opts.playerId ?? ''),
    // batch63：与 boxCount 的 mult（最小 1）对齐。旧的 0 会让 TeamFubenBoxDlg.getBoxsCount 把总数算成
    // boxes.length*0=0（击杀 Boss 后显示 N/0，isOpen=false）⇒ 队长模式一键开箱被客户端拦下。
    // 客户端仅 e.magnificationCount>1 时才显示 2bei/3bei 多倍图标（TeamFubenBoxDlg.ts setCopyBoxList：
    // this.MagnificationIcon.node.active = e.magnificationCount>1），故缺省/单倍归一为 1 不会误显多倍图标。
    magnificationCount: mult,
    teamMode: Number(opts.teamMode ?? 0) || 0,
    allocationType: Number(opts.allocationType ?? 4) || 0,
  };
}

// ---- 特殊副本倒计时 ----

const eventDeadlines = new Map<string, number>();

/** 特殊副本（年兽 / 帮派 Boss / 集结等）单场时长：30 分钟。 */
export const EVENT_WINDOW_MS = 30 * 60 * 1000;

function deadlineOf(key: string, now: number, windowMs = EVENT_WINDOW_MS): number {
  let until = eventDeadlines.get(key) ?? 0;
  if (until <= now) {
    until = now + windowMs;
    eventDeadlines.set(key, until);
  }
  return until;
}

/** 测试用：清掉倒计时缓存。 */
export function resetEventWindows(): void {
  eventDeadlines.clear();
}

export interface NianShouBody {
  hpRate: number;
  closeTime: number;
}

/** NianShouMapMsg：hpRate 是血量百分比，closeTime 是剩余秒数（客户端直接倒计）。 */
export function nianShouBody(mapId: string, now = Date.now()): NianShouBody {
  const until = deadlineOf('nian:' + String(mapId || ''), now);
  return { hpRate: 100, closeTime: Math.max(1, Math.round((until - now) / 1000)) };
}

// ---- 帮派 Boss ----

interface GuildBossRow {
  id: string;
  name: string;
  level: number;
  mapId: string;
  bossTid: string;
  bossHp: number;
  maxChest: number;
}

let guildBossRows: GuildBossRow[] | null = null;

function guildBossRowsOf(): GuildBossRow[] {
  if (!guildBossRows) {
    const { head, rows } = readTable('GuildBossData.txt');
    guildBossRows = rows.map((r) => ({
      id: field(r, head, 'id'),
      name: field(r, head, 'name'),
      level: Number(field(r, head, 'level')) || 1,
      mapId: field(r, head, 'mapId'),
      bossTid: field(r, head, 'bossTid'),
      bossHp: Number(field(r, head, 'bossHp')) || 0,
      maxChest: Number(field(r, head, 'maxChest')) || 0,
    })).filter((r) => !!r.id);
  }
  return guildBossRows;
}

/** 按帮派等级挑一档 Boss（GuildBossData.level 从小到大，取 <= 等级的最高档）。 */
export function guildBossRowFor(guildLv: number): GuildBossRow | null {
  const rows = guildBossRowsOf();
  let pick: GuildBossRow | null = null;
  for (const r of rows) if (r.level <= Math.max(1, Number(guildLv) || 1)) pick = r;
  return pick ?? rows[0] ?? null;
}

/** BangPaiBossMap{currHp, surplusBoxNum, boxNum, lefttime(剩余毫秒)}。 */
export function guildBossMapBody(guildLv: number, now = Date.now()): Record<string, unknown> {
  const row = guildBossRowFor(guildLv);
  const hp = row?.bossHp ?? 1050000;
  const chest = row?.maxChest ?? 60;
  const until = deadlineOf('gboss:' + String(row?.id ?? ''), now);
  return {
    currHp: hp,
    surplusBoxNum: chest,
    boxNum: chest,
    lefttime: Math.max(1000, Math.round(until - now)),
  };
}

// ---- 大秘境面板 ----

/** DaMiJingInfo：每周秘境币 / 每张图的开放状态与层数 / 赛季。 */
export function daMiJingBody(verNum = 0): Record<string, unknown> {
  const season = curSeason();
  const ids = Number(verNum) === 1 ? [] : miJingFubenIds();
  const list = ids.map((id) => ({ intValue: 1, intValue2: 0, strValue: id, strValue2: '1' }));
  return {
    miJingBiCount: miJingBiMax(),
    damijinglist: [{ list }],
    dmjChallengelist: [],
    lastWeekMJBCount: 0,
    lastWeekMJBTime: 0,
    mijingBiRace: '100',
    curSeason: season,
  };
}

/** S2C_803 IntStrMsg：intValue = 当前赛季号。 */
export function seasonBody(): { intValue: number; strValue: string } {
  return { intValue: curSeason(), strValue: '' };
}
