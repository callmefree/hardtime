// 第 103 轮：前线战场「场景内」（fmxzc10001 的 AOI 视野 / 强据点 / 击杀播报 / 结算 SA）。
//
// 覆盖消息（HOT 表）：
//   C2S_1155 -> S2C_1155 BattlefieldData          （BattlefrontRiZhiInfoDlg 的「战场数据」tab）
//   C2S_1156 -> S2C_1156 BattlefieldStrongholdInfo（BattlefrontView / MapShowDlg 的五个强据点 + 双方资源）
//   C2S_1159 -> S2C_1159 BattlefieldPosInfo       （进场注册 + 立刻回全场位置，并向同场景其它连接广播进场）
//   C2S_1163 MoveReq -> S2C_1163 MoveReq          （原地记录坐标 + 向同场景其它连接广播移动，AOI 视野）
//   C2S_1164 -> S2C_1164 PVPKillRankList          （击杀播报：全场击杀榜）
//   C2S_1427 IntStrMsg -> S2C_1427 Int2StrMsg     （跟随目标：回目标当前坐标）
//   S2C_1157 BattlefieldSA                        （结算推送，由 1151 全员准备后的结算发出）
//
// 客户端硬约束（逐条实测，见 docs/bfscene-hot.md）：
//   1) BattlefieldStrongholdInfo.leftime 是「剩余秒数」字符串：客户端直接 startTimer(Number(e.leftime), -1, true)。
//   2) 五个据点的值只能是 0/1/2（0 = 中立、1 = 红方、2 = 蓝方）：
//      BattlefrontView.getOccupyStrongholdCount(n) 直接筛 value == 1 / 2 的条目。
//   3) score.it1 = 红方资源、score.it2 = 蓝方；maxResource 来自 moxiZhanChangInfoData.winningValue(2000)，
//      达到上限后客户端把数字染成绿色（>= maxResource）。
//   4) BattlefieldPosInfo.battlefieldPosInfoList[].type 只能是 1 / 2（2 用 zhanchang_icon_08，其余 09），
//      客户端会跳过自己（playerMsg.id == 自己），所以列表里带自己也无害。
//   5) PVPKillRankList.rankInfo 全是 0 击杀时客户端直接清空（0 == max），因此场景里必须有保底击杀来源。
//   6) BattlefieldSA.pvpStartTime 是 int64，必须发毫秒**数字**（发字符串会 verify 失败整帧丢失）。
//
// 设计取舍（本地确定性模拟，见 docs 的诚实边界）：
//   - 场景按 mapId 建（fmxzc10001），跨连接共享：两个真实连接在同场景互见、互收移动广播，这就是真实 AOI 语义。
//   - 场景里常驻 4 个合成佣兵（红 2 / 蓝 2）提供保底击杀与坐标，否则单机客户端看不到任何敌我单位。
//   - 据点归属按战斗内 tick（每 20 秒一次）确定性漂移，双方资源随之增长，到 duration(600s) 自动开新一轮。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { viewPlayerOf } from '../../../core/playerview.ts';
import { partnerPlayers } from '../room/rooms.ts';
import { bfInfo, bfConstNums } from './battlefront.ts';

/** 据点漂移与资源增长的节拍（秒）。客户端只读 leftime 倒计时，不感知这个节拍。 */
export const BF_SCENE_TICK_SEC = 20;
/** 每个据点每个节拍为所属阵营增加多少资源。 */
const HOLD_GAIN = 15;

export interface BfActor {
  id: string;
  name: string;
  x: number;
  y: number;
  /** 1 = 红方、2 = 蓝方（客户端只认这两个值） */
  type: number;
  kills: number;
  deaths: number;
  cure: number;
  hurt: number;
  bot: boolean;
  joinedAt: number;
}

export interface BfScene {
  mapId: string;
  startedAt: number;
  endsAt: number;
  round: number;
  actors: Map<string, BfActor>;
  /** [redFarm, blueFarm, logging, smithy, mine]，每个 0 / 1 / 2 */
  holds: number[];
  scoreRed: number;
  scoreBlue: number;
  tick: number;
  lastTickAt: number;
}

export const BF_HOLD_KEYS = ['redFarm', 'blueFarm', 'logging', 'smithy', 'mine'];

interface SceneCfg {
  mapId: string;
  duration: number;
  winningValue: number;
  redBirth: { x: number; y: number };
  blueBirth: { x: number; y: number };
}

function numPair(spec: string, dx: number, dy: number): { x: number; y: number } {
  const a = spec.split(';');
  return { x: Number(a[0] ?? dx) || dx, y: Number(a[1] ?? dy) || dy };
}

const cfg: SceneCfg = (() => {
  const info = bfInfo();
  // moxiZhanChangInfoData 只有一行 mxzc：列 2 = blueBirth、列 3 = redBirth（形如 230;50）
  const row = (() => {
    try {
      const SEP = String.fromCharCode(96);
      const lines = readFileSync(new URL('../../../../data/config/moxiZhanChangInfoData.txt', import.meta.url), 'utf8')
        .replace(/\r\n/g, '\n')
        .split('\n');
      return (lines[2] ?? '').split(SEP);
    } catch {
      return [] as string[];
    }
  })();
  const blue = numPair(row[2] ?? '230;50', 230, 50);
  const red = numPair(row[3] ?? '23;51', 23, 51);
  return {
    mapId: info.mapId || 'fmxzc10001',
    duration: info.duration > 0 ? info.duration : 600,
    winningValue: info.winningValue > 0 ? info.winningValue : 2000,
    redBirth: red,
    blueBirth: blue,
  };
})();

export function bfSceneCfg(): SceneCfg {
  return { ...cfg, redBirth: { ...cfg.redBirth }, blueBirth: { ...cfg.blueBirth } };
}

/** 客户端用 curMapId.includes('fmxzc') 判定战场图（BattlefrontView / MapShowDlg 同款）。 */
export function bfIsBattleMap(mapId: string): boolean {
  return String(mapId ?? '').includes('fmxzc');
}

/** 这些消息只在战场图里有意义；玩家所在图不是战场图时统一落到配置的战场图（本地单场景简化）。 */
export function bfSceneKeyOf(p: PlayerRecord | null | undefined): string {
  const m = String(p?.mapId ?? '');
  return bfIsBattleMap(m) ? m : cfg.mapId;
}

function factionOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 100000;
  return h % 2 === 1 ? 1 : 2;
}

function partnerView(idx: number, owner?: PlayerRecord | null): Record<string, unknown> {
  const base = partnerPlayers(owner ?? undefined);
  const src = (base[idx % base.length] ?? {}) as { playerMsg?: Record<string, unknown> };
  return { ...(src as Record<string, unknown>), playerMsg: { ...(src.playerMsg ?? {}) } };
}

function botsFor(mapId: string, now: number): BfActor[] {
  const defs: { name: string; type: number; kills: number; dx: number; dy: number }[] = [
    { name: '战场·炎刃', type: 1, kills: 5, dx: 0, dy: 0 },
    { name: '战场·铁壁', type: 1, kills: 2, dx: 2, dy: 1 },
    { name: '战场·霜语', type: 2, kills: 4, dx: 0, dy: 0 },
    { name: '战场·游侠', type: 2, kills: 1, dx: -2, dy: -1 },
  ];
  return defs.map((d, i) => {
    const birth = d.type === 1 ? cfg.redBirth : cfg.blueBirth;
    return {
      id: mapId + '-bot-' + String(i + 1),
      name: d.name,
      x: Math.max(0, birth.x + d.dx),
      y: Math.max(0, birth.y + d.dy),
      type: d.type,
      kills: d.kills,
      deaths: 0,
      cure: 0,
      hurt: 0,
      bot: true,
      joinedAt: now,
    };
  });
}

function holdOf(tick: number, idx: number): number {
  const v = (tick * 3 + idx * 7) % 11;
  if (v < 4) return 1;
  if (v < 8) return 2;
  return 0;
}

const scenes = new Map<string, BfScene>();

export function bfSceneOf(mapId: string, now = Date.now()): BfScene {
  const key = bfIsBattleMap(mapId) ? mapId : cfg.mapId;
  let sc = scenes.get(key);
  if (!sc) {
    sc = {
      mapId: key,
      startedAt: now,
      endsAt: now + cfg.duration * 1000,
      round: 1,
      actors: new Map(),
      holds: [0, 0, 0, 0, 0],
      scoreRed: 0,
      scoreBlue: 0,
      tick: 0,
      lastTickAt: now,
    };
    for (const b of botsFor(key, now)) sc.actors.set(b.id, b);
    scenes.set(key, sc);
  }
  advanceScene(sc, now);
  return sc;
}

export function bfSceneReset(mapId?: string): void {
  if (mapId === undefined) scenes.clear();
  else scenes.delete(mapId);
}

function advanceScene(sc: BfScene, now: number): void {
  if (now >= sc.endsAt) {
    sc.round += 1;
    sc.startedAt = now;
    sc.endsAt = now + cfg.duration * 1000;
    sc.holds = [0, 0, 0, 0, 0];
    sc.scoreRed = 0;
    sc.scoreBlue = 0;
    sc.tick = 0;
    sc.lastTickAt = now;
    return;
  }
  const step = BF_SCENE_TICK_SEC * 1000;
  let guard = 0;
  while (now - sc.lastTickAt >= step && guard < 10000) {
    sc.tick += 1;
    sc.lastTickAt += step;
    guard += 1;
    const next = sc.holds.map((_v, i) => holdOf(sc.tick, i));
    sc.holds = next;
    for (const h of sc.holds) {
      if (h === 1) sc.scoreRed += HOLD_GAIN;
      else if (h === 2) sc.scoreBlue += HOLD_GAIN;
    }
    if (sc.scoreRed > cfg.winningValue) sc.scoreRed = cfg.winningValue;
    if (sc.scoreBlue > cfg.winningValue) sc.scoreBlue = cfg.winningValue;
  }
}

export function bfSceneLeftSec(sc: BfScene, now = Date.now()): number {
  return Math.max(0, Math.ceil((sc.endsAt - now) / 1000));
}

/** 进场：把真实玩家登记成场景里的单位（同 id 幂等，坐标取存档位置）。 */
export function bfEnterScene(p: PlayerRecord, now = Date.now()): BfScene {
  const sc = bfSceneOf(bfSceneKeyOf(p), now);
  const old = sc.actors.get(p.id);
  const type = old ? old.type : factionOf(p.id);
  const birth = type === 1 ? cfg.redBirth : cfg.blueBirth;
  const x = Number.isFinite(p.mapX) && p.mapX > 0 ? p.mapX : birth.x;
  const y = Number.isFinite(p.mapY) && p.mapY > 0 ? p.mapY : birth.y;
  sc.actors.set(p.id, {
    id: p.id,
    name: p.name,
    x,
    y,
    type,
    kills: old ? old.kills : 0,
    deaths: old ? old.deaths : 0,
    cure: old ? old.cure : 0,
    hurt: old ? old.hurt : 0,
    bot: false,
    joinedAt: old ? old.joinedAt : now,
  });
  return sc;
}

export function bfLeaveScene(mapId: string, id: string): void {
  const sc = scenes.get(bfIsBattleMap(mapId) ? mapId : cfg.mapId);
  if (sc) sc.actors.delete(id);
}

export function bfSceneActors(sc: BfScene): BfActor[] {
  return [...sc.actors.values()];
}

export function bfSceneTopKiller(sc: BfScene): BfActor | null {
  let top: BfActor | null = null;
  for (const a of sc.actors.values()) if (!top || a.kills > top.kills) top = a;
  return top && top.kills > 0 ? top : null;
}

function viewOf(actor: BfActor, p: PlayerRecord | null): Record<string, unknown> {
  const base = p && p.id === actor.id ? viewPlayerOf(p) : partnerView(actor.bot ? 0 : 1, p);
  const msg = { ...((base as { playerMsg?: Record<string, unknown> }).playerMsg ?? {}) };
  msg.id = actor.id;
  msg.name = actor.name;
  msg.x = actor.x;
  msg.y = actor.y;
  msg.serverId = 's1';
  return { ...(base as Record<string, unknown>), playerMsg: msg };
}

/** BattlefieldPosInfo 的一条：type 只给 1 / 2，isKillMost 标击杀最多的单位。 */
export function bfPosEntry(sc: BfScene, actor: BfActor, viewer: PlayerRecord | null = null): Record<string, unknown> {
  const top = bfSceneTopKiller(sc);
  return {
    type: actor.type,
    playerInfo: viewOf(actor, viewer && actor.id === viewer.id ? viewer : null),
    isKillMost: top && top.id === actor.id ? 1 : 0,
  };
}

export function bfPosPayload(sc: BfScene, viewer: PlayerRecord | null = null): { battlefieldPosInfoList: unknown[] } {
  return { battlefieldPosInfoList: bfSceneActors(sc).map((a) => bfPosEntry(sc, a, viewer)) };
}

export function bfStrongholdPayload(sc: BfScene, now = Date.now()): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  BF_HOLD_KEYS.forEach((k, i) => {
    out[k] = sc.holds[i] ?? 0;
  });
  out.score = { it1: sc.scoreRed, it2: sc.scoreBlue };
  out.leftime = String(bfSceneLeftSec(sc, now));
  return out;
}

export function bfKillPayload(sc: BfScene): { rankInfo: unknown[] } {
  const rows = bfSceneActors(sc)
    .slice()
    .sort((a, b) => b.kills - a.kills || (a.id < b.id ? -1 : 1))
    .map((a) => ({ playerId: a.id, name: a.name, killCount: a.kills }));
  return { rankInfo: rows };
}

export function bfBattleDataPayload(sc: BfScene, viewer: PlayerRecord | null = null): { battlefieldInfoList: unknown[] } {
  const team = (type: number): Record<string, unknown> => {
    const data = bfSceneActors(sc)
      .filter((a) => a.type === type)
      .map((a) => ({
        killCount: a.kills,
        deathCount: a.deaths,
        cureCount: a.cure,
        hurtCount: a.hurt,
        playerInfo: viewOf(a, viewer && a.id === viewer.id ? viewer : null),
      }));
    return { type, teamData: data };
  };
  return { battlefieldInfoList: [team(1), team(2)] };
}

/** 结算：BattlefieldSA（1157 推送 / 1152 战报共用同一形状）。 */
export function bfSceneSa(p: PlayerRecord, win: boolean, now = Date.now()): Record<string, unknown> {
  const sc = bfSceneOf(bfSceneKeyOf(p), now);
  const honors = bfConstNums('basicHonors');
  const points = bfConstNums('basicPoints');
  const actor = sc.actors.get(p.id);
  if (actor) {
    actor.kills += win ? 1 : 0;
    if (!win) actor.deaths += 1;
  }
  return {
    type: win ? 1 : 2,
    points: win ? (points[1] ?? 100) : (points[2] ?? -40),
    honor: win ? (honors[1] ?? 240) : (honors[2] ?? 120),
    battlefieldData: bfBattleDataPayload(sc, p),
    score: { it1: sc.scoreRed, it2: sc.scoreBlue },
    // pvpStartTime 是 int64：发毫秒数字（字符串会 verify 失败整帧丢失）
    pvpStartTime: sc.startedAt,
    isNegative: 0,
    initialPoints: points[0] ?? 0,
    initialHonor: honors[0] ?? 0,
  };
}

/** 移动：记录坐标回包（客户端对 id == selfId 的 S2C_1163 直接 return，回包无害）。 */
export function bfSceneMove(p: PlayerRecord, body: Record<string, unknown> | null, now = Date.now()): { ok: boolean; body: Record<string, unknown> } {
  const sc = bfEnterScene(p, now);
  const points = Array.isArray((body as { points?: unknown })?.points) ? ((body as { points: unknown[] }).points as Record<string, unknown>[]) : [];
  const last = points.length > 0 ? points[points.length - 1] : null;
  const actor = sc.actors.get(p.id);
  if (actor && last) {
    const x = Number(last.x ?? last.px ?? actor.x);
    const y = Number(last.y ?? last.py ?? actor.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      actor.x = x;
      actor.y = y;
      p.mapX = x;
      p.mapY = y;
    }
  }
  return {
    ok: true,
    body: {
      id: p.id,
      mapId: sc.mapId,
      points: points.map((pt) => ({ x: Number(pt.x ?? 0), y: Number(pt.y ?? 0), px: Number(pt.px ?? 0), py: Number(pt.py ?? 0) })),
    },
  };
}

/** 目标是否在当前战场场景里（1427 用来区分「战场目标」与「公会/魔塔目标」）。 */
export function bfSceneActorOf(p: PlayerRecord, targetId: string, now = Date.now()): BfActor | null {
  const sc = bfSceneOf(bfSceneKeyOf(p), now);
  return sc.actors.get(String(targetId ?? '')) ?? null;
}

/** 跟随目标：把目标的当前坐标回给调用方（客户端 startAutoMoveToMap(mapId, e.intValue, e.intValue2)）。 */
export function bfFollowPos(p: PlayerRecord, targetId: string, now = Date.now()): Record<string, unknown> {
  const sc = bfSceneOf(bfSceneKeyOf(p), now);
  const t = sc.actors.get(String(targetId ?? ''));
  if (!t) return { strValue: String(targetId ?? ''), intValue: 0, intValue2: 0 };
  return { strValue: t.id, intValue: t.x, intValue2: t.y };
}

/** 击杀：本地用不到真实伤害结算，但保留入口给探针/后续战斗使用。 */
export function bfSceneKill(p: PlayerRecord, victimId: string, now = Date.now()): void {
  const sc = bfSceneOf(bfSceneKeyOf(p), now);
  const killer = sc.actors.get(p.id);
  if (killer) killer.kills += 1;
  const victim = sc.actors.get(String(victimId ?? ''));
  if (victim) victim.deaths += 1;
}
