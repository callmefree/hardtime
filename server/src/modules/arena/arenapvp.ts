// M4 长尾（第 72 轮）：竞技场实时 PvP 跨连接对战。
// 对齐 client-hot 真实闭环：
//   ArenaFightDlg  C2S_635 {str1:对手id} -> S2C_635 ArenaRankInfo (netFun onTZSuccess -> ArenaBattleView)
//   ArenaBattleView.finish  C2S_638 {str:huifangId} -> S2C_638 FightResult (ArenaResultDlg)
//   ArenaRiZhiDlg  C2S_636 -> S2C_636 ChallengeLog / C2S_642 -> S2C_637 CombatLogList
//   ArenaManager  S2C_640 ArenaRankStatus / S2C_643 ArenaShengYaStatus / S2C_631 榜单
// GAP：632-643 的 blankResp 编码均为 0 字节（repeated 空 + 标量 0），GENERIC 兜底直接
//   skip 不发，客户端 sendMsgCallBack 一直转圈；且无任何跨连接对战结算。
// 本模块：模块级共享 pending(挑战关系) + 每玩家 pvpState(次数/胜场/积分/战报)，
//   resolveDuel 一次产出攻守双视角 FightResult，638 结算时双连接各收一份。
// 诚实边界：胜负/积分/名次变化均为本地拟合（按 fitScore 比较），不宣称官方一致；
//   631 榜单仍用 arenarank.ts 的等级拟合分（保护第 70 轮验收断言 myScore==fitScore），
//   PvP 战斗积分独立维护，尚未回写榜单；不含实时战斗过程同步（只有结算双端下发）。

import { readFileSync } from 'node:fs';
import { fitScore } from './arenarank.ts';

// 第 185 轮：竞技场奖励台账（里程碑 639 / 生涯奖励 644）与购买挑战次数（641 本服 / 971 跨服）。
// 配置：arenaChallengeData（count`rewards 里程碑）、arenaShengYaData（id`jifen`rewards 生涯档）、
// arenaConstData（tiaoZhanMax=5、tiaoZhanBuy / crossTiaoZhanBuy = "序号,价格;..." 共 10 档）。
// 诚实边界：购买价按客户端同口径（价格表末尾 window 求和，货币 10004 绑钻）；
//   台账与 pvp 状态一样是进程内内存，重启后回到初始（与既有 tiaozhanCount 口径一致）。
const SEP = String.fromCharCode(96);
const ARENA_TOP = 5;
const BUY_SLOTS = 10;

function cfgRows(name: string): string[][] {
  try {
    const lines = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const out: string[][] = [];
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && String(f[0]).trim()) out.push(f);
    }
    return out;
  } catch { return []; }
}

let constCache: Map<string, string> | null = null;
/** arenaConstData 的 key`value 取值（缺键回空串）。 */
export function arenaConstVal(key: string): string {
  if (!constCache) {
    constCache = new Map();
    for (const r of cfgRows('arenaConstData.txt')) constCache.set(String(r[0]).trim(), String(r[1] ?? '').trim());
  }
  return constCache.get(key) ?? '';
}

/** 里程碑（arenaChallengeData）：按 count 升序，未配置时回空数组。 */
export function arenaMilestones(): Array<{ count: number; rewards: string }> {
  return cfgRows('arenaChallengeData.txt')
    .map((r) => ({ count: Number(r[0] ?? 0), rewards: String(r[1] ?? '').trim() }))
    .filter((x) => Number.isFinite(x.count) && x.count > 0)
    .sort((a, b) => a.count - b.count);
}

/** 生涯奖励档（arenaShengYaData）：id / jifen / rewards。 */
export function arenaShengyaRows(): Array<{ id: string; jifen: number; rewards: string }> {
  return cfgRows('arenaShengYaData.txt')
    .map((r) => ({ id: String(r[0] ?? '').trim(), jifen: Number(r[1] ?? 0), rewards: String(r[2] ?? '').trim() }))
    .filter((x) => x.id && Number.isFinite(x.jifen) && x.jifen > 0)
    .sort((a, b) => a.jifen - b.jifen);
}

/** 购买价序列（10 档），cross=true 取 crossTiaoZhanBuy，否则 tiaoZhanBuy。 */
export function arenaBuyPrices(cross: boolean): number[] {
  const raw = arenaConstVal(cross ? 'crossTiaoZhanBuy' : 'tiaoZhanBuy');
  return raw.split(';')
    .map((s) => s.trim()).filter(Boolean)
    .map((s) => Number(String(s.split(',')[1] ?? '0').trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

/** 解析奖励串 "10004,20;I0030023,20"。 */
export function arenaRewardList(s: string): Array<{ id: string; count: number }> {
  const out: Array<{ id: string; count: number }> = [];
  for (const part of String(s ?? '').split(';')) {
    const t = part.trim();
    if (!t) continue;
    const f = t.split(',');
    const id = String(f[0] ?? '').trim();
    const count = Number(f[1] ?? 0);
    if (id && Number.isFinite(count) && count > 0) out.push({ id, count });
  }
  return out;
}

export interface PvpPlayer {
  id: string;
  name: string;
  lv: number;
  vocation: number;
}

export interface PvpRecord {
  challengeCount: number;
  winCount: number;
  score: number;
  logs: Record<string, unknown>[];
  /** 第 185 轮：已购买挑战次数（0..10，canBuyCount = 10 - bought）。 */
  bought: number;
  /** 第 185 轮：已领里程碑 count 列表（arenaChallengeData.count）。 */
  claimedMilestones: number[];
  /** 第 185 轮：已领生涯奖励档 id 列表（arenaShengYaData.id）。 */
  claimedShengya: string[];
  /** 第 290 轮：是否已报名（C2S_633）。客户端 ArenaThisSeverView 用 isBaoMing==-1 判「未报名」。 */
  signedUp: boolean;
}

const states = new Map<string, PvpRecord>();

/** r354 Batch 13E（P7 ⑤/⑨）：落盘形态（写进 PlayerRecord.pvp）。logs 只留最近 PVP_LOG_KEEP 条，
 *  避免 world.json 膨胀；回放档案（duels，双视角 1-2KB/场）仍只在内存，重启后 642 继续诚实拒绝。 */
export interface PvpSave {
  challengeCount: number;
  winCount: number;
  score: number;
  bought: number;
  claimedMilestones: number[];
  claimedShengya: string[];
  signedUp: boolean;
  logs: Record<string, unknown>[];
}
const PVP_LOG_KEEP = 10;

/** 首次触达某玩家时把存档里的台账水合进进程内 states（进程内已有条目则不回灌旧档）。
 *  诚实边界：arenaChallengeData 里程碑 claimedMilestones 一起落盘，重启后 639/644 不会重复发奖。 */
export function pvpLoad(p: { id?: string; pvp?: Partial<PvpSave> } | null | undefined): void {
  if (!p || !p.id) return;
  const pid = String(p.id);
  if (states.has(pid)) return;
  const saved = p.pvp;
  if (!saved) return;
  const s = stateOf(pid);
  s.challengeCount = Math.max(0, Number(saved.challengeCount) || 0);
  s.winCount = Math.max(0, Number(saved.winCount) || 0);
  s.score = Number(saved.score) || 0;
  s.bought = Math.max(0, Number(saved.bought) || 0);
  s.claimedMilestones = Array.isArray(saved.claimedMilestones) ? saved.claimedMilestones.map(Number).filter((n) => Number.isFinite(n)) : [];
  s.claimedShengya = Array.isArray(saved.claimedShengya) ? saved.claimedShengya.map(String) : [];
  s.signedUp = saved.signedUp === true;
  s.logs = Array.isArray(saved.logs) ? saved.logs.slice(-PVP_LOG_KEEP) : [];
}

/** 把进程内台账写回存档对象（调用方随后 world.save()）。返回写入的台账（便于日志/探针）。 */
export function pvpStore(p: { id?: string; pvp?: PvpSave } | null | undefined): PvpSave | null {
  if (!p || !p.id) return null;
  const s = stateOf(String(p.id));
  const snap: PvpSave = {
    challengeCount: s.challengeCount, winCount: s.winCount, score: s.score, bought: s.bought,
    claimedMilestones: s.claimedMilestones.slice(), claimedShengya: s.claimedShengya.slice(),
    signedUp: s.signedUp, logs: s.logs.slice(-PVP_LOG_KEEP),
  };
  p.pvp = snap;
  return snap;
}
/**
 * r358 Batch 15C：某角色的**当前竞技场积分**（631 榜单每行 score 的数据源）。
 * 进程内台账优先（对局刚结算、尚未回写存档时是最新值），否则读存档 p.pvp.score，都没有 = 0。
 * 语义依据：服务器配置 RuleData.txt:24「初始 1V1 竞技场积分为 0 点…600 分以上周日重置为 600」。
 */
export function pvpScoreOf(p: { id?: string; pvp?: { score?: number } } | null | undefined): number {
  if (!p || !p.id) return 0;
  const s = states.get(String(p.id));
  if (s) return Math.max(0, Number(s.score) || 0);
  return Math.max(0, Number(p.pvp?.score) || 0);
}

const pending = new Map<string, string>();
let duelSeq = 0;

/**
 * 第 256 轮：战斗回放档案（C2S_642 ArenaRiZhiDlg 回放入口）。
 * 为什么必须单独存：resolveDuel 写进 logs 的 FightResult 只有 name/lv/fight/vocation（协议字段就这么宽），
 * **没有双方 id**，而 637 CombatLogList 的出场名单必须按 id 建时间线 ⇒ 无法从战报反推。
 * 所以结算时把 {a, b, aWins, 双视角 body} 留档，642 才能还原「谁打谁、谁赢」。
 * 诚实边界：档案是进程内内存、只保留最近 DUEL_KEEP 场（重启即失效，失效时 642 回到诚实拒绝）。
 */
export interface DuelArchive {
  id: string;
  a: PvpPlayer;
  b: PvpPlayer;
  aWins: boolean;
  attackerBody: Record<string, unknown>;
  defenderBody: Record<string, unknown>;
}

const duels = new Map<string, DuelArchive>();
const DUEL_KEEP = 64;

/** 642 回放查档；未知 id 返回 null（调用方据此诚实拒绝，而不是回一帧假回放）。 */
export function duelArchiveOf(duelId: string): DuelArchive | null {
  const v = duels.get(String(duelId ?? '').trim());
  return v ?? null;
}

/** 当前留档数量（探针/单测用）。 */
export function duelArchiveSize(): number {
  return duels.size;
}

function stateOf(pid: string): PvpRecord {
  let r = states.get(pid);
  if (!r) {
    r = { challengeCount: 0, winCount: 0, score: 0, logs: [], bought: 0, claimedMilestones: [], claimedShengya: [], signedUp: false };
    states.set(pid, r);
  }
  if (!Array.isArray(r.claimedMilestones)) r.claimedMilestones = [];
  if (!Array.isArray(r.claimedShengya)) r.claimedShengya = [];
  if (!Number.isFinite(r.bought)) r.bought = 0;
  if (typeof r.signedUp !== 'boolean') r.signedUp = false;
  return r;
}

/**
 * 第 290 轮：C2S_633 报名。官服口径（arena.md 取证）：isBaoMing 是客户端唯一写入口，
 * 初值 -1 表示未报名（ArenaThisSeverView 见 -1 就弹报名面板），报名成功后由服务端推 1。
 */
export function pvpSignUp(pid: string | null | undefined): boolean {
  if (!pid) return false;
  const s = stateOf(String(pid));
  s.signedUp = true;
  return true;
}

/** 单测重置：清空全部进程内 PvP 状态（不影响 world.json）。 */
export function resetPvp(): void { states.clear(); pending.clear(); duels.clear(); duelSeq = 0; }

/** 635 记录一次挑战关系（defenderId 为空串表示无可挑战真人，退化为机器人陪跑）。 */
export function setChallenge(attackerId: string, defenderId: string): void {
  pending.set(attackerId, defenderId);
}

/** 638 取出并消费挑战关系；无记录返回 null。 */
export function takeChallenge(attackerId: string): string | null {
  const v = pending.get(attackerId);
  pending.delete(attackerId);
  return v === undefined ? null : v;
}

/** 只读查看挑战关系（不消费）：637 逐帧战斗载荷预览用。 */
export function peekChallenge(attackerId: string): string | null {
  const v = pending.get(attackerId);
  return v === undefined ? null : v;
}

/**
 * 预览胜方：与 resolveDuel 完全同规则（fitScore 高者胜；相等时 id 字序小者胜）。
 * 用途：637 CombatLogList 必须先于 638 结算下发给客户端播放，播放出的胜负要与结算一致。
 */
export function pvpPreviewWin(a: PvpPlayer, b: PvpPlayer | null): boolean {
  const fa = fitScore(a);
  const fb = b ? fitScore(b) : fitScore(robot());
  const bid = b ? b.id : 'pvp-robot';
  return fa > fb || (fa === fb && a.id <= bid);
}

export interface DuelResult {
  attackerBody: Record<string, unknown>;
  defenderBody: Record<string, unknown>;
  winnerId: string;
  defenderId: string;
}

function robot(): PvpPlayer {
  return { id: 'pvp-robot', name: '竞技场陪练', lv: 5, vocation: 1 };
}

/**
 * 结算一场对战：attacker 发起 638，defender 为被挑战方（null 退化为机器人）。
 * 产出攻守双视角 FightResult，并各写一份日志进共享 states，供 636 查询。
 * 双视角字段严格对齐 proto/gamepb.proto FightResult 的 name 与 target 成对语义。
 */
/** r354 Batch 13E（P7 ③）：638 战报里的 rank/ranktarget 优先用 631 真实榜位（调用方从 officialArenaRows 取）。
 *  缺省仍 1/2 —— 纯逻辑单测（tools/check-arena-pvp.mjs --unit）不传参，保住既有断言。
 *  诚实边界：fitScore 不随 PvP 积分变化 ⇒ rankChange 恒 0（客户端 ArenaResultDlg 显示「不变」）。 */
export interface DuelRanks { a?: number; b?: number }

export function resolveDuel(attacker: PvpPlayer, defender: PvpPlayer | null, hot: boolean, ranks: DuelRanks = {}): DuelResult {
  const a = attacker;
  const b = defender ?? robot();
  const fa = fitScore(a);
  const fb = fitScore(b);
  const aWins = fa > fb || (fa === fb && a.id <= b.id);
  const sa = stateOf(a.id);
  const sb = stateOf(b.id);
  sa.challengeCount += 1;
  // r349 Batch 11C P9：被挑战方不扣挑战次数（tiaoZhanMax 是主动挑战资源；防守仍计胜负分/战报）。
  // 官方无样本 ⇒ 本地设计值（inferred），对齐「5 人互打时被动方无谓失去当日次数」的缺陷登记。
  const aChange = aWins ? 10 : -5;
  const bChange = aWins ? -5 : 10;
  if (aWins) { sa.winCount += 1; sa.score += aChange; sb.score += bChange; }
  else { sb.winCount += 1; sa.score += aChange; sb.score += bChange; }
  duelSeq += 1;
  const duelId = 'duel-' + duelSeq + '-' + Date.now();
  const ts = String(Date.now());
  const aRes = aWins ? 1 : 2;
  const bRes = aWins ? 2 : 1;
  const attackerBody: Record<string, unknown> = {
    isattack: 1, res: aRes, score: sa.score, scoreChange: aChange, rank: Math.max(1, Number(ranks.a ?? 1)), rankChange: 0,
    name: a.name, lv: a.lv, fight: fa, curTouxinag: '', vocation: a.vocation,
    scoretarget: sb.score, scoreChangetarget: bChange, ranktarget: Math.max(1, Number(ranks.b ?? 2)), rankChangetarget: 0,
    nametarget: b.name, lvtarget: b.lv, fighttarget: fb, curTouxinagtarget: '', vocationtarget: b.vocation,
    itemList: [], serverId: '1', serverIdtarget: '1', id: duelId, timestamp: ts,
  };
  const defenderBody: Record<string, unknown> = {
    isattack: 0, res: bRes, score: sb.score, scoreChange: bChange, rank: Math.max(1, Number(ranks.b ?? 2)), rankChange: 0,
    name: b.name, lv: b.lv, fight: fb, curTouxinag: '', vocation: b.vocation,
    scoretarget: sa.score, scoreChangetarget: aChange, ranktarget: Math.max(1, Number(ranks.a ?? 1)), rankChangetarget: 0,
    nametarget: a.name, lvtarget: a.lv, fighttarget: fa, curTouxinagtarget: '', vocationtarget: a.vocation,
    itemList: [], serverId: '1', serverIdtarget: '1', id: duelId, timestamp: ts,
  };
  // HOT 表 FightResult 追加 tbcLv/curTouXiangKuang/curTouXiangKuangTarget；OLD 表 coerce 按字段名静默丢弃。
  if (hot) {
    attackerBody.tbcLv = a.lv; attackerBody.curTouXiangKuang = ''; attackerBody.curTouXiangKuangTarget = '';
    defenderBody.tbcLv = b.lv; defenderBody.curTouXiangKuang = ''; defenderBody.curTouXiangKuangTarget = '';
  }
  sa.logs.push({ ...attackerBody });
  sb.logs.push({ ...defenderBody });
  // 第 256 轮：留档供 642 回放（只留最近 DUEL_KEEP 场，超出按插入序淘汰最旧的）
  duels.set(duelId, { id: duelId, a, b, aWins, attackerBody, defenderBody });
  while (duels.size > DUEL_KEEP) {
    const oldest = duels.keys().next();
    if (oldest.done) break;
    duels.delete(oldest.value);
  }
  return { attackerBody, defenderBody, winnerId: aWins ? a.id : b.id, defenderId: b.id };
}

/** 636 ChallengeLog：无战报时下发一条系统占位（id=pvp-empty）保证协议非空帧，避免客户端解引用空帧。 */
export function challengeLogFor(pid: string | null | undefined): Record<string, unknown> {
  const logs = pid ? stateOf(pid).logs : [];
  if (!logs.length) {
    return { singleLog: [ { id: 'pvp-empty', isattack: 0, res: 0, name: '', nametarget: '', timestamp: '0', score: 0, lv: 0, fight: 0 } ] };
  }
  return { singleLog: logs.map((x) => ({ ...x })) };
}

/** 已购买次数可买上限：10 - bought（客户端 buyPrices 也是 10 档）。 */
export function canBuyCountOf(pid: string): number {
  const s = stateOf(pid);
  return Math.max(0, Math.min(BUY_SLOTS, BUY_SLOTS - Number(s.bought || 0)));
}

/**
 * 640 ArenaRankStatus：挑战次数/胜场读共享 pvpState。
 * 第 185 轮起 arenaReward 由 arenaChallengeData 里程碑真实驱动（state 2 已领 / 1 可领 / 0 未达），
 * canBuyCount 由购买台账驱动（购买后递减），不再写死 0。
 */
export function arenaStatusFor(pid: string | null | undefined, hot: boolean): Record<string, unknown> {
  const s = pid ? stateOf(pid) : null;
  const claimed = s?.claimedMilestones ?? [];
  const win = Number(s?.winCount ?? 0);
  const body: Record<string, unknown> = {
    tiaozhanCount: Math.max(0, ARENA_TOP - Number(s?.challengeCount ?? 0)),
    arenaReward: arenaMilestones().map((m) => ({
      count: m.count,
      rewardstate: claimed.includes(m.count) ? 2 : win >= m.count ? 1 : 0,
    })),
    // 第 290 轮：报名态语义按官服实测修正 —— 未报名 isBaoMing=-1（客户端据此弹报名面板）、
    //   报名后 1；以前恒 0 会让挑战按钮跳过报名、报名红点（ArenaManager.onGetArenaBtnRed(2)）永不亮。
    winCount: win,
    isBaoMing: s?.signedUp ? 1 : -1,
    baomingCount: s?.signedUp ? 1 : 0,
    leftTime: '',
    canBuyCount: pid ? canBuyCountOf(pid) : 0,
  };
  if (hot) body.type = s?.signedUp ? 0 : -1;
  return body;
}

/**
 * 643 ArenaShengYaStatus：shengyaList 的每一行必须是 arenaShengYaData 的奖励档
 * （intValue = 状态 2 已领 / 1 可领 / 0 未达，strValue = 档 id），客户端 renderSyItem 用它
 * 直接 getData(arenaShengYaData, strValue) 并读 jifen/rewards；historyScore 是生涯分。
 */
export function shengyaFor(pid: string | null | undefined): Record<string, unknown> {
  const s = pid ? stateOf(pid) : null;
  const score = Number(s?.score ?? 0);
  const claimed = s?.claimedShengya ?? [];
  const rows = arenaShengyaRows().map((r) => ({
    intValue: claimed.includes(r.id) ? 2 : score >= r.jifen ? 1 : 0,
    strValue: r.id,
  }));
  return { shengyaList: rows, historyScore: score };
}

export interface ArenaClaimResult { ok: boolean; reason?: 'unmet' | 'claimed' | 'unknown' | 'no-player'; rewards: string }

/** 639 里程碑领奖：winCount 达标且未领才成功。 */
export function claimMilestone(pid: string | null | undefined, countRaw: number): ArenaClaimResult {
  if (!pid) return { ok: false, reason: 'no-player', rewards: '' };
  const count = Number(countRaw);
  const m = arenaMilestones().find((x) => x.count === count);
  if (!m) return { ok: false, reason: 'unknown', rewards: '' };
  const s = stateOf(pid);
  if (s.claimedMilestones.includes(count)) return { ok: false, reason: 'claimed', rewards: '' };
  if (Number(s.winCount) < count) return { ok: false, reason: 'unmet', rewards: '' };
  s.claimedMilestones.push(count);
  return { ok: true, rewards: m.rewards };
}

/** 644 生涯奖励领奖：historyScore >= jifen 且未领才成功。 */
export function claimShengya(pid: string | null | undefined, idRaw: string): ArenaClaimResult {
  if (!pid) return { ok: false, reason: 'no-player', rewards: '' };
  const id = String(idRaw ?? '').trim();
  const r = arenaShengyaRows().find((x) => x.id === id);
  if (!r) return { ok: false, reason: 'unknown', rewards: '' };
  const s = stateOf(pid);
  if (s.claimedShengya.includes(id)) return { ok: false, reason: 'claimed', rewards: '' };
  if (Number(s.score) < r.jifen) return { ok: false, reason: 'unmet', rewards: '' };
  s.claimedShengya.push(id);
  return { ok: true, rewards: r.rewards };
}

export interface ArenaBuyResult { ok: boolean; reason?: 'bad-count' | 'no-slot' | 'no-player' | 'no-money'; cost: number; count: number; tiaozhanCount: number; canBuyCount: number }

/**
 * 641 / 971 购买挑战次数。价格口径对齐客户端 ArenaBuyCountDlg.changeInput：
 * 价格表共 10 档，可买 canBuy 次，买 k 次 = 末尾 10 档里倒数第 canBuy .. canBuy-k+1 档求和。
 * cross 只影响取 tiaoZhanBuy 还是 crossTiaoZhanBuy（本服/跨服），两者共用同一 pvpState。
 */
export function buyChallenge(pid: string | null | undefined, cross: boolean, countRaw: number, gold = Number.POSITIVE_INFINITY): ArenaBuyResult {
  const fail = (reason: ArenaBuyResult['reason'], cost = 0): ArenaBuyResult => ({
    ok: false, reason, cost,
    count: 0,
    tiaozhanCount: pid ? Math.max(0, ARENA_TOP - Number(stateOf(pid).challengeCount)) : 0,
    canBuyCount: pid ? canBuyCountOf(pid) : 0,
  });
  if (!pid) return fail('no-player');
  const k = Math.floor(Number(countRaw));
  if (!Number.isFinite(k) || k <= 0) return fail('bad-count');
  const s = stateOf(pid);
  const canBuy = canBuyCountOf(pid);
  // challengeCount 是「已用次数」，可补买上限 = 已用次数（补满到 5 次），再受购买配额限制。
  const used = Math.max(0, Math.min(ARENA_TOP, Number(s.challengeCount)));
  const max = Math.min(used, canBuy);
  if (k > max) return fail('no-slot');
  const prices = arenaBuyPrices(cross);
  const n = prices.length;
  let cost = 0;
  for (let i = 0; i < k; i++) {
    const idx = n - canBuy + i;
    if (idx >= 0 && idx < n) cost += Number(prices[idx] || 0);
  }
  if (Number(gold) < cost) return fail('no-money', cost);
  s.bought = Number(s.bought || 0) + k;
  s.challengeCount = Math.max(0, Number(s.challengeCount) - k);
  return {
    ok: true, cost, count: k,
    tiaozhanCount: Math.max(0, ARENA_TOP - Number(s.challengeCount)),
    canBuyCount: canBuyCountOf(pid),
  };
}