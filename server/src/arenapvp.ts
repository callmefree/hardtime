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

import { fitScore } from './arenarank.ts';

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
}

const states = new Map<string, PvpRecord>();
const pending = new Map<string, string>();
let duelSeq = 0;

function stateOf(pid: string): PvpRecord {
  let r = states.get(pid);
  if (!r) { r = { challengeCount: 0, winCount: 0, score: 0, logs: [] }; states.set(pid, r); }
  return r;
}

/** 单测重置：清空全部进程内 PvP 状态（不影响 world.json）。 */
export function resetPvp(): void { states.clear(); pending.clear(); duelSeq = 0; }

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
export function resolveDuel(attacker: PvpPlayer, defender: PvpPlayer | null, hot: boolean): DuelResult {
  const a = attacker;
  const b = defender ?? robot();
  const fa = fitScore(a);
  const fb = fitScore(b);
  const aWins = fa > fb || (fa === fb && a.id <= b.id);
  const sa = stateOf(a.id);
  const sb = stateOf(b.id);
  sa.challengeCount += 1;
  if (b.id !== 'pvp-robot') sb.challengeCount += 1;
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
    isattack: 1, res: aRes, score: sa.score, scoreChange: aChange, rank: 1, rankChange: 0,
    name: a.name, lv: a.lv, fight: fa, curTouxinag: '', vocation: a.vocation,
    scoretarget: sb.score, scoreChangetarget: bChange, ranktarget: 2, rankChangetarget: 0,
    nametarget: b.name, lvtarget: b.lv, fighttarget: fb, curTouxinagtarget: '', vocationtarget: b.vocation,
    itemList: [], serverId: '1', serverIdtarget: '1', id: duelId, timestamp: ts,
  };
  const defenderBody: Record<string, unknown> = {
    isattack: 0, res: bRes, score: sb.score, scoreChange: bChange, rank: 2, rankChange: 0,
    name: b.name, lv: b.lv, fight: fb, curTouxinag: '', vocation: b.vocation,
    scoretarget: sa.score, scoreChangetarget: aChange, ranktarget: 1, rankChangetarget: 0,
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

/** 640 ArenaRankStatus：挑战次数/胜场读共享 pvpState；leftTime/reward 为本地拟合值。 */
export function arenaStatusFor(pid: string | null | undefined, hot: boolean): Record<string, unknown> {
  const s = pid ? stateOf(pid) : { challengeCount: 0, winCount: 0, score: 0, logs: [] };
  const body: Record<string, unknown> = {
    tiaozhanCount: Math.max(0, 5 - s.challengeCount),
    arenaReward: [ { count: 1, rewardstate: 0 }, { count: 3, rewardstate: 0 } ],
    winCount: s.winCount, isBaoMing: 0, baomingCount: 0, leftTime: '0', canBuyCount: 0,
  };
  if (hot) body.type = 0;
  return body;
}

/** 643 ArenaShengYaStatus：生涯分/胜场读共享 pvpState。 */
export function shengyaFor(pid: string | null | undefined): Record<string, unknown> {
  const s = pid ? stateOf(pid) : { winCount: 0, score: 0 };
  return { shengyaList: [ { intValue: s.score, strValue: String(s.winCount) } ], historyScore: s.score };
}