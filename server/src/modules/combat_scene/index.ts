import { addDiamondSpent } from '../../core/spend.ts';
// 战斗与场景模块（78 个 C2S 号）：普攻/技能释放与结算、buff/蓝耗、怪物上线与移动、刷怪与击杀掉落、
// 场景同屏与 AOI（S2C_13/14/15/16/17）、传送与传送门、复活、托管/挂机与幻境战场收割、竞技场 PK 预览与回放。
//
// 与 fuben_room 的边界（见 docs/refactor-modules-plan.md §13）：房间生命周期在 fuben_room，副本视野扇出/
// 副本图判定/房间清理在 modules/shared/fuben/copyview.ts；两模块互不 import（只 import 其子文件与 shared）。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 1833 重复键已在 Batch 4A 随 fuben_room 处理（对象字面量 last-wins，死代码已删），本模块不含 1833。
import { type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { AOI_RING_MAX, AOI_RING_MIN, CRIT_MUL, CRIT_RATE, HATE_MS, MIN_PAIR_DIST, MONSTER_SPEED_WIRE, MONSTER_SPEED_WIRE_OFFICIAL, PROVOKED_MS, TIME_SCALE } from '../../core/combat-consts.ts';
import { activeBuffBonusOf, buffWireTimings, buildBuffIndex, buildSkillIndex, hasBuffStatRule, parseScopePars, parseSkillParams, resolveExtendedSkillBuff, resolveSkillBuff, resolveSkillHeal, scopeContains, type BuffTableIndex, type SkillBuffInfo, type SkillHealInfo, type SkillTableIndex } from '../../core/skillbuff.ts';
import { respawnMonsterId } from '../../core/monster-id.ts';
import { CellClaims, pickFreeCell } from '../../core/monster-move.ts';
import { isActFuBen } from '../shared/activity/actfuben.ts';
import { a7BfMatchEndPayload, a7BfNoticePayload } from '../shared/activity/actpush7.ts';
import {
  acBattleStartPayload,
  acClaimReward,
  acLogPayload,
  acOwnResult,
  acParseRewards,
  acQuickChallenge,
  acRankPayload,
  acReplayPayload,
  acResultPayload,
  acStatusPayload,
  acTakePending,
} from '../arena/arenacross.ts';
import {
  arenaRewardList,
  arenaStatusFor,
  buyChallenge,
  challengeLogFor,
  claimMilestone,
  claimShengya,
  duelArchiveOf,
  peekChallenge,
  pvpPreviewWin,
  pvpScoreOf,
  pvpSignUp,
  pvpStore,
  resolveDuel,
  setChallenge,
  shengyaFor,
  takeChallenge,
} from '../arena/arenapvp.ts';
import { arenaRankBody, officialArenaRows } from '../arena/arenarank.ts';
import { asProgram, asSignUp, asUsedPayload } from '../arena/arenasignup.ts';
import {
  bfCancel,
  bfClaimTask,
  bfCloseMatch,
  bfHonorPayload,
  bfInfoPayload,
  bfJunXianPayload,
  bfJunXianRewardPayload,
  bfKillFlagPayload,
  bfLogPayload,
  bfMatchPayload,
  bfPartnersPayload,
  bfRankPayload,
  bfReady,
  bfSetTeam,
  bfSettleOne,
  bfSign,
  bfSignedIds,
  bfStatePayload,
  bfTaskPayload,
  bfTeamPayload,
} from '../shared/activity/battlefront.ts';
import {
  bfBattleDataPayload,
  bfEnterScene,
  bfPosEntry,
  bfPosPayload,
  bfSceneKeyOf,
  bfSceneMove,
  bfSceneSa,
  bfStrongholdPayload,
} from '../shared/activity/bfscene.ts';
import { loadBossPoints, loadTbcBossPoints } from './boss.ts';
import { clCombatLogListOf } from '../shared/combat/combatlog.ts';
import { combatStrenOf, combatStatsOf, rollPlayerAttack, ryhjCritRate } from '../shared/combat/combatstat.ts';
import { fubenRowOf, isBigMiJingMap } from '../shared/fuben/copyscene.ts';
import { getRoom } from '../shared/room/rooms.ts';
import { broadcastCopyView, broadcastCopyViewAt, isCopyMap, leaveRoomInstanceOnExit } from '../shared/fuben/copyview.ts';
import { ATT } from '../../core/attrs.ts';
import { type Ctx } from '../../core/types.ts';
import { readFileSync } from 'node:fs';
import { fwDay, fwIsTeamMap, fwRewardItems, fwSettlePayload } from '../fuben_room/fubenewai.ts';
import { pushHgReady } from '../activity/index.ts';
import { refreshStateTasks } from '../bag_equip/index.ts';
import { bossDropsOf, bossListOf } from '../fuben_room/fubenconfig.ts';
import { buildBossInfo323 } from '../shared/fuben/bossinfo323.ts';
import { fbAllocBattleKey, fbAllocStateFresh, fbPlayerOf } from '../fuben_room/index.ts';
import { dmjAddClear, dmjKillPayload, dmjLootPayload, dmjPassPayload } from '../fuben_room/damijing.ts';
import { fpAllocView, fpAllocationRewards, fpCopyMapSettle } from '../fuben_room/fubenpush.ts';
import { hjFloorOf, hjRows } from '../fuben_room/huanjing.ts';
import {
  hjHarvest, hjIsSceneMap, hjPlayerMap, hjPosPayload, hjPowerPayload, hjTaskOnePayload,
} from '../fuben_room/hjzc.ts';
import { fsHit } from '../fuben_room/fubenstat.ts';
import {
  gbAddDamage,
  gbListBody,
  gbRowOfMap,
  gbRungsUnlocked,
} from '../guild/guildboss.ts';
import { glDmgAdd, glSceneOfMap } from '../guild/guildlong.ts';
import { getMap, getTransfer, isDungeonMap } from '../../core/maps.ts';
import { getMonster } from '../../core/monsters.ts';
import { isMoTaMap, motaPreHurtAdd } from '../shared/guild/mota.ts';
import { TASK_COMPLETE, advanceTaskCount, getTask, goalOf } from '../shared/task/tasks.ts';
import { dailyOnKill } from '../shared/task/dailytask.ts';
import { dspDaoshiProgressPushes } from '../shared/misc/fwdsp.ts';
import { fateTaskPushes } from '../shared/activity/fate.ts';
import { lzLoginTaskPushes } from '../activity/lunzhi.ts';
import { rkTabList } from '../social/rank.ts';
import { gjNoteKill } from '../tuoguan/tuoguanstate.ts';
import { hytOnCopy, hytOnKill, hytRow } from '../shared/task/hytask.ts';
import { zgOnKill } from '../shared/activity/zgzl.ts';
import { zqtOnKill } from '../shared/activity/zhanqian.ts';
import { swApplyKill } from '../gm/shengwang.ts';
import { gouLootPayload, gouStateOf } from '../shared/activity/miscact.ts';
import { hgOnCopy } from '../shared/activity/hgact.ts';
import { a7HjSettleRowPayload } from '../shared/activity/actpush7.ts';
import { mpClamp, mpTargets } from '../../core/multiplayer.ts';
import { PLOT_MAP, plotBossOf, plotCrossed } from '../shared/task/plot.ts';
import { respOnly } from '../../core/proto.ts';
import { P } from '../../core/proto-adapter.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { SCENE_DROP_TTL_MS, attackersOf, sceneAddTimer, sceneMonster, type MonsterState } from '../../core/scene.ts';
import { applyExp, applyLevelCaps, attrsOf, expGain, fullParamAttrsOf } from '../../core/progress.ts';
import { zhanliOf } from '../../core/playerview.ts';
import { rollDrops } from '../../core/drops.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { OFFICIAL_POINTS, OFFICIAL_SPAWNS } from '../../core/spawn-official.ts';
import { dungeonBossPoints, dungeonMonsterId } from '../../core/dungeon-spawn.ts';
import { scClearByBaseId, scOnCast, scRealId, skillBaseId } from '../skill_talent/skillcd.ts';
import { talentBonusOf, talentBuffTimeOf, talentSkillModOf } from '../../core/bonus.ts';
import { grantLhzqShield } from '../skill_talent/lhzq.ts';
import { ssBossRefresh, ssGuaJiLog, ssGuaJiStatistics } from '../shared/social/socialstate.ts';
import { gateSpawn, isGateCollect } from '../tbc/tbcgate.ts';
import { tpAdd } from './trappush.ts';
import { dotAdd, dotBindHost } from './trapdotrun.ts';
import { cellCenterPx, pxToCell } from './trapdot.ts';
import { effectiveSkillMpCost, skillExpendOf, skillMpCost, skillSpendOf } from './skillmp.ts';
import { companionHealBaseOf } from '../shared/fuben/companions.ts';
import {
  tgClaim,
  tgKillNote,
  tgPayload,
  tgRows,
  tgTaskBody,
} from '../tuoguan/tuoguan.ts';
import {
  teApplySet,
  teBZuanExchange,
  teBagItems,
  teClueEcho,
  teClueKnown,
  teConstantNum,
  teCostRows,
  teDianJinFree,
  teDianJinReq,
  teGuaJiInfoResp,
} from '../tuoguan/tuoguanex.ts';
import {
  gjBlankSetMapId,
  gjInfoFields,
  gjLeftMs,
  gjRunOf,
  gjSettle,
  gjStart,
  gjStatsBody,
} from '../tuoguan/tuoguanstate.ts';
import {
  sjGiftBuy,
  sjGiftPayload,
  sjInfoPayload,
  sjJoin,
  sjRankPayload,
  wbBuyApply,
  wbBuyCost,
  wbChallenge,
  wbInfoPayload,
  wbListPayload,
  wbLogPayload,
  wbOpenRow,
  wbRankPayload,
  wbRedPayload,
  wbTeamPayload,
  wbTicketId,
} from '../shared/combat/worldboss.ts';
import { wvAroundTrap, wvMoveReq, wvPositionResp } from '../shared/combat/worldview.ts';
import { scaleGoldMoney, scaleGold } from '../../core/rates.ts';
import { grantKindOf } from '../../core/grant.ts';
// batch48：宝箱开启即结算该 boss 首杀奖励（纯逻辑模块，无网络/写盘副作用）。
import { fcClaimFirstClear } from '../fuben_room/fubenclaim.ts';

// r338 Batch 7A（P4 第一片）：回放确定性骰点。
// 只有设置了 REPLAY_RNG_SEED 时，才把战斗骰点切到可播种 PRNG（mulberry32）；
// 未设置时 rng() 直接返回 Math.random()，调用次数/顺序不变 ⇒ 生产与验收路径逐字节一致。
// 起因：relogin 样本单刀被闪避/招架（6.5%）会让 18/19/22/423/572 整串缺号，
// 见 /workspace/.tmp/b6f/REPORT.md §3。
const RNG_SEED = process.env.REPLAY_RNG_SEED ?? '';
let rngState = RNG_SEED === '' ? 0 : Number(RNG_SEED) >>> 0;
// r361 Batch 18A：怪物重生 id 的进程内单调序号（同毫秒多只同种怪重生不再撞 id）。
let respawnSeq = 0;
let rngOverride: (() => number) | null = null;
/** 26C：单测注入可重复随机数源（传 null 恢复生产/REPLAY_RNG_SEED 口径）。 */
export function setCombatRngForTest(fn: (() => number) | null): void {
  rngOverride = fn;
}
function rng(): number {
  if (rngOverride) return rngOverride();
  if (RNG_SEED === '') return Math.random();
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 23 个字段（register 参数类型；纯类型，零运行时）。 */
type CombatSceneDeps = Pick<ServerDeps,
  | 'SPAWNS'
  | 'ackCode'
  | 'addItemToBag'
  | 'armGuaJiStop'
  | 'broadcastArenaRank'
  | 'consumeItems'
  | 'countItem'
  | 'ctxsOfPlayer'
  | 'equipLvOf'
  | 'dailyPush'
  | 'enterMapAt'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'liveCtxs'
  | 'pushAttrs'
  | 'pushBuff'
  | 'disperseBuffs'
  | 'hasControlBuff'
  | 'hasBuff'
  | 'pushFullPlayerSnapshot'
  | 'pushGoldAll'
  | 'pushMoneyAll'
  | 'pushWalletAll'
  | 'onSummonCast'
  | 'revivePlayer'
  | 'sceneOthers'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let SPAWNS = null as unknown as CombatSceneDeps['SPAWNS'];
let ackCode = null as unknown as CombatSceneDeps['ackCode'];
let addItemToBag = null as unknown as CombatSceneDeps['addItemToBag'];
let armGuaJiStop = null as unknown as CombatSceneDeps['armGuaJiStop'];
let broadcastArenaRank = null as unknown as CombatSceneDeps['broadcastArenaRank'];
let consumeItems = null as unknown as CombatSceneDeps['consumeItems'];
let countItem = null as unknown as CombatSceneDeps['countItem'];
let ctxsOfPlayer = null as unknown as CombatSceneDeps['ctxsOfPlayer'];
let equipLvOf = null as unknown as CombatSceneDeps['equipLvOf'];
let dailyPush = null as unknown as CombatSceneDeps['dailyPush'];
let enterMapAt = null as unknown as CombatSceneDeps['enterMapAt'];
let grantFwItem = null as unknown as CombatSceneDeps['grantFwItem'];
let grantSignItems = null as unknown as CombatSceneDeps['grantSignItems'];
let liveCtxs = null as unknown as CombatSceneDeps['liveCtxs'];
let pushAttrs = null as unknown as CombatSceneDeps['pushAttrs'];
let pushBuff = null as unknown as CombatSceneDeps['pushBuff'];
let hasBuff = null as unknown as CombatSceneDeps['hasBuff'];
let removeBuff: CombatSceneDeps['removeBuff'] = undefined;
let disperseBuffsFn: CombatSceneDeps['disperseBuffs'] = undefined;
let hasControlBuff: CombatSceneDeps['hasControlBuff'] = undefined;
let pushFullPlayerSnapshot = null as unknown as CombatSceneDeps['pushFullPlayerSnapshot'];
let pushGoldAll = null as unknown as CombatSceneDeps['pushGoldAll'];
let pushMoneyAll = null as unknown as CombatSceneDeps['pushMoneyAll'];
let pushWalletAll = null as unknown as CombatSceneDeps['pushWalletAll'];
// 21G：召唤技能落地（实体/帧在 index.ts）
let onSummonCast = null as unknown as CombatSceneDeps['onSummonCast'];
let revivePlayer = null as unknown as CombatSceneDeps['revivePlayer'];
let sceneOthers = null as unknown as CombatSceneDeps['sceneOthers'];
let world = null as unknown as CombatSceneDeps['world'];

// ── Batch 46C：友方 actor 解析 / 直接治疗 / 友方 buff 下发 ──
type CompanionEntity = NonNullable<Ctx['companions']>[number];
interface FriendlyEntity {
  kind: 'player' | 'companion';
  id: string;
  hp: number;
  maxHp: number;
  ctx?: Ctx;
  owner?: Ctx;
  companion?: CompanionEntity;
}

/** 当前请求涉及的连接（测试/生产都用 liveCtxs 注册表；ctx 自身始终纳入）。 */
function allSceneCtxs(ctx: Ctx): Ctx[] {
  const out: Ctx[] = [ctx];
  const seen = new Set<Ctx>([ctx]);
  if (liveCtxs) {
    try {
      for (const c of liveCtxs as Iterable<Ctx>) {
        if (c && !seen.has(c)) { seen.add(c); out.push(c); }
      }
    } catch { /* 非法夹具：只保留 ctx */ }
  }
  return out;
}

function ctxsForPlayerId(id: string): Ctx[] {
  const out: Ctx[] = [];
  const seen = new Set<Ctx>();
  try {
    const arr = typeof ctxsOfPlayer === 'function' ? ctxsOfPlayer(id) : [];
    if (Array.isArray(arr)) for (const c of arr) { if (c && !seen.has(c)) { seen.add(c); out.push(c); } }
  } catch { /* 测试夹具无该依赖时不报错 */ }
  if (liveCtxs) {
    try {
      for (const c of liveCtxs as Iterable<Ctx>) {
        if (c?.player?.id === id && !seen.has(c)) { seen.add(c); out.push(c); }
      }
    } catch { /* ignore */ }
  }
  return out;
}

/** 以现有连接/实体注册表确认友方实体：同图在线玩家或同图伙伴。找不到返回 null。 */
function friendlyEntityOf(ctx: Ctx, id: string): FriendlyEntity | null {
  if (!id || !ctx.player) return null;
  const mapId = String(ctx.player.mapId ?? '');
  for (const c of ctxsForPlayerId(id)) {
    if (!c.player || c === ctx) continue;
    if (String(c.player.mapId ?? '') !== mapId) continue;
    if (c.dead) continue;
    return { kind: 'player', id, hp: c.hp, maxHp: c.maxHp, ctx: c };
  }
  for (const c of allSceneCtxs(ctx)) {
    if (!c.companions?.length) continue;
    if (c !== ctx && String(c.player?.mapId ?? '') !== mapId) continue;
    const cp = c.companions.find((x) => x.id === id);
    if (cp) return { kind: 'companion', id, hp: Number(cp.hp), maxHp: Number(cp.maxHp), owner: c, companion: cp };
  }
  return null;
}

/** 施法者面板攻击强度/法术强度 × 表内 s1% + s2（Batch 46C：表内证据，不猜）。 */
function healAmountOf(ctx: Ctx, heal: SkillHealInfo): number {
  const p = ctx.player;
  if (!p) return 0;
  const st = combatStrenOf(p);
  const base = heal.stat === 'attack' ? st.attackStren : st.magicStren;
  return Math.max(1, Math.round(base * heal.pct) + Math.round(heal.flat));
}

/** 范围内友方实体（T0 群体光环类技能：客户端 targetList 只给自己，服务端按表内半径找友方）。 */
function nearbyFriendlyEntities(ctx: Ctx, radiusCells: number): FriendlyEntity[] {
  const out: FriendlyEntity[] = [];
  if (!(radiusCells > 0) || !ctx.player) return out;
  const mapId = String(ctx.player.mapId ?? '');
  const seen = new Set<string>();
  const add = (e: FriendlyEntity) => { if (!seen.has(e.id)) { seen.add(e.id); out.push(e); } };
  add({ kind: 'player', id: ctx.player.id, hp: ctx.hp, maxHp: ctx.maxHp, ctx });
  for (const c of allSceneCtxs(ctx)) {
    if (!c.player) continue;
    if (c !== ctx && String(c.player.mapId ?? '') !== mapId) continue;
    if (c !== ctx && !c.dead && Math.hypot((Number(c.px) || 0) - ctx.px, (Number(c.py) || 0) - ctx.py) <= radiusCells + 1e-9) {
      add({ kind: 'player', id: c.player.id, hp: c.hp, maxHp: c.maxHp, ctx: c });
    }
    for (const cp of c.companions ?? []) {
      if (!(Number(cp.hp) > 0)) continue;
      if (Math.hypot(Number(cp.x) - ctx.px, Number(cp.y) - ctx.py) <= radiusCells + 1e-9) {
        add({ kind: 'companion', id: cp.id, hp: Number(cp.hp), maxHp: Number(cp.maxHp), owner: c, companion: cp });
      }
    }
  }
  return out;
}

const companionBuffState = new Map<string, {
  uuid: string; tId: string; baseSkillId: string; skillUUID: string; releaserId: string;
  owner: Ctx; timer: NodeJS.Timeout | null;
}>();
let friendlyBuffSeq = 0;

/** 友方 buff S2C_112 广播：施法者连接 + 同场景可见连接（形状对齐 f1012：id=受术者、releaserId=施法者、skillUUID=realId）。 */
function broadcastFriendlyBuff112(caster: Ctx, body: Record<string, unknown>): void {
  caster.send(112, body, 0, 0);
  try {
    for (const q of sceneOthers(caster, caster.px, caster.py)) q.send(112, body, 0, 0);
  } catch { /* 测试夹具无 sceneOthers 时只发施法者 */ }
}

/** 伙伴不是连接、没有 playerBuffs，这里按伙伴实体维护活跃 buff 并推 S2C_112（add/remove）。 */
function pushBuffToCompanion(
  caster: Ctx, owner: Ctx, cp: CompanionEntity, tId: string, wireMs: number,
  skillId: string, skillUUID: string, timerMs: number, releaserId: string,
): void {
  const key = cp.id + '|' + tId;
  const prev = companionBuffState.get(key);
  if (prev) {
    if (prev.timer) clearTimeout(prev.timer);
    companionBuffState.delete(key);
    broadcastFriendlyBuff112(caster, {
      id: cp.id,
      buffs: [{ layer: 1, uuid: prev.uuid, tId: prev.tId, type: 1, skillId: prev.baseSkillId, releaserId: prev.releaserId, skillUUID: prev.skillUUID, skillEffectId: '' }],
    });
  }
  const uuid = 'b-' + tId + '-' + Date.now().toString(36) + '-' + (++friendlyBuffSeq).toString(36);
  const rec: { uuid: string; tId: string; baseSkillId: string; skillUUID: string; releaserId: string; owner: Ctx; timer: NodeJS.Timeout | null } = {
    uuid, tId, baseSkillId: skillId, skillUUID, releaserId, owner, timer: null,
  };
  companionBuffState.set(key, rec);
  broadcastFriendlyBuff112(caster, {
    id: cp.id,
    buffs: [{ layer: 1, uuid, tId, letfTime: String(wireMs), type: 0, skillId, releaserId, skillUUID, skillEffectId: '' }],
  });
  caster.log('BUFF ADD ' + tId + ' -> companion ' + cp.id + ' ' + wireMs + 'ms');
  if (timerMs > 0) {
    const t = setTimeout(() => {
      const cur = companionBuffState.get(key);
      if (!cur || cur.uuid !== uuid) return;
      companionBuffState.delete(key);
      broadcastFriendlyBuff112(caster, {
        id: cp.id,
        buffs: [{ layer: 1, uuid, tId, type: 1, skillId, releaserId, skillUUID, skillEffectId: '' }],
      });
    }, timerMs);
    if (typeof t.unref === 'function') t.unref();
    rec.timer = t;
  }
}

/**
 * batch46D1：伙伴 HP/MP 状态变化的下发通道（S2C_11 AttributeChangeResp）。
 * 官服 f1012 抓包形状：`{id: 伙伴id, attrs: [{key:24,value:currHp},{key:25,value:currMp}]}`，
 * 单独 MP 变化时也有仅 key25 的帧。发令者 source + 伙伴主人 owner + 同场景可见连接都收同一份。
 * 本批只接通道与治疗回血触发；扣蓝/承伤触发在 46D2/D3。
 */
export function pushCompanionAttrs(
  source: Ctx, owner: Ctx, cp: CompanionEntity, keys: Array<'hp' | 'mp'> = ['hp', 'mp'],
): void {
  const attrs: Array<{ key: number; value: string }> = [];
  for (const k of keys) {
    if (k === 'hp') attrs.push({ key: ATT.currHp, value: String(Math.max(0, Math.trunc(Number(cp.hp) || 0))) });
    if (k === 'mp') {
      const mp = Number(cp.mp);
      const cur = Number.isFinite(mp) ? mp : Number(cp.maxMp) || 0;
      attrs.push({ key: ATT.currMp, value: String(Math.max(0, Math.trunc(cur))) });
    }
  }
  if (!attrs.length) return;
  const body = { id: cp.id, attrs };
  const sent = new Set<Ctx>();
  const emit = (q: Ctx | undefined) => { if (!q || sent.has(q)) return; sent.add(q); q.send(11, body, 0, 0); };
  emit(owner);
  emit(source);
  try {
    for (const q of sceneOthers(source, cp.x, cp.y)) emit(q);
  } catch { /* 测试夹具无 sceneOthers 时只发 source/owner */ }
}

function companionDirBetween(fromX: number, fromY: number, toX: number, toY: number): number {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (!dx && !dy) return 0;
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((Math.round(deg / 45) % 8) + 8) % 8;
}

/**
 * batch46D2：伙伴技能施放统一出口（由 index.ts companionTick 按 skillQuick 顺序选中后调用）。
 *
 * 复用 46C 通道：
 *   · 友方技能（T0/T3/T5 && needTarget=0）只结算友方实体，绝不把当前怪并入（46A 口径）；
 *   · 治疗按 SkillData.Parameter 表内系数 × 伙伴面板 16/17 强度（表内证据，未有未满血官服样本）；
 *   · 增益推 S2C_112（player 走 pushBuff，伙伴走 pushBuffToCompanion），releaserId=伙伴 id；
 *   · 伤害/控制走 S2C_111 actors（与既有伙伴普攻/玩家 111 同形），死亡后 onMonsterDead 记主人击杀。
 * 扣蓝先推 S2C_11{key25}（官服 f1012 施法前约 10ms 的蓝量帧），治疗回血在 111 之后补 11{hp,mp}（46D1）。
 */
export function companionCastSkill(
  owner: Ctx,
  cp: CompanionEntity,
  skillId: string,
  targetIds: string[],
  primaryId?: string,
  now = Date.now(),
): { ok: boolean; reason?: string } {
  const p = owner.player;
  if (!p) return { ok: false, reason: 'no-player' };
  const sIdx = ensureSkillTableIndex();
  const row = sIdx.byRealId.get(skillId);
  if (!row) return { ok: false, reason: 'no-skill' };
  const friendlySkill = !row.needTarget
    && (row.mainAttrScope === 'T0' || row.mainAttrScope === 'T3' || row.mainAttrScope === 'T5');
  const healInfo = resolveSkillHeal(skillId, sIdx);
  const ids = [...new Set(targetIds.map(String).filter(Boolean))];
  const monsterIds: string[] = [];
  const friendIds: string[] = [];
  for (const id of ids) {
    const mm = owner.monsters?.get(id);
    if (!friendlySkill && mm) {
      if (!mm.dead && Number(mm.hp) > 0) monsterIds.push(id);
      continue;
    }
    if (id === p.id) { friendIds.push(id); continue; }
    const ent = friendlyEntityOf(owner, id);
    if (ent) friendIds.push(id);
  }
  if (!monsterIds.length && !friendIds.length) return { ok: false, reason: 'no-target' };
  const cost = skillMpCost(skillId);
  if (Number(cp.mp) < cost) return { ok: false, reason: 'mp' };
  if (cost > 0) {
    cp.mp = Math.max(0, Number(cp.mp) - cost);
    cp.mpAt = now;
    pushCompanionAttrs(owner, owner, cp, ['mp']);
  }
  const healAmt = healInfo
    ? Math.max(1, Math.round(companionHealBaseOf(cp.def, healInfo.stat) * healInfo.pct) + Math.round(healInfo.flat))
    : 0;
  const damageSkill = !healInfo && !friendlySkill && /伤害/.test(String(row.desc1 ?? ''));
  const tauntSkill = /嘲讽/.test(String(row.desc1 ?? ''));
  const tauntSec = Number(String(row.desc1 ?? '').match(/持续(\d+)秒/)?.[1] ?? 5) || 5;
  const actors: Array<Record<string, unknown>> = [];
  const healedCompanions: Array<{ owner: Ctx; companion: CompanionEntity }> = [];
  const deadMonsters: string[] = [];
  const monsterById = new Map<string, MonsterState>();
  for (const id of monsterIds) {
    const m = owner.monsters!.get(id)!;
    monsterById.set(id, m);
    const mdef = getMonster(m.tId);
    let hurt = 0;
    let death = 0;
    let attackResult = 0;
    if (damageSkill) {
      const coef = SKILL_DMG_COEF[skillId] ?? 1;
      hurt = Math.max(1, Math.round((Number(cp.def.attack) || 1) * coef * (0.9 + Math.random() * 0.2)));
      m.hp = Math.max(0, m.hp - hurt);
      death = m.hp === 0 ? 1 : 0;
      if (death) m.dead = true;
      attackResult = 1;
      if (death) deadMonsters.push(id);
    }
    if (tauntSkill && !damageSkill) {
      m.tauntTargetId = String(cp.id);
      m.tauntUntil = Math.max(m.tauntUntil ?? 0, now + tauntSec * 1000);
    }
    if (damageSkill && hurt > 0) {
      m.hateTargetId = String(cp.id);
      m.hateUntil = Math.max(m.hateUntil ?? 0, now + HATE_MS);
    }
    actors.push({
      id, death, attackResult, curHp: m.hp, hurt, hatredName: tauntSkill && !damageSkill ? String(cp.def.name ?? '') : '', status: 1,
      monsterExp: death ? Number(mdef?.exp ?? 0) : 0,
    });
  }
  for (const id of friendIds) {
    let curHp = 0;
    if (id === p.id) {
      curHp = owner.hp;
      if (healInfo && !owner.dead && owner.hp > 0) {
        const before = owner.hp;
        owner.hp = Math.min(owner.maxHp, owner.hp + healAmt);
        curHp = owner.hp;
        if (curHp !== before) owner.log('HEAL ' + skillId + ' -> ' + id + ' +' + (curHp - before) + ' hp=' + curHp + '/' + owner.maxHp);
      }
    } else {
      const ent = friendlyEntityOf(owner, id);
      if (!ent) continue;
      curHp = ent.hp;
      if (healInfo) {
        if (ent.kind === 'player' && ent.ctx) {
          if (!ent.ctx.dead && ent.ctx.hp > 0) {
            const before = ent.ctx.hp;
            ent.ctx.hp = Math.min(ent.maxHp, ent.ctx.hp + healAmt);
            curHp = ent.ctx.hp;
            if (curHp !== before) owner.log('HEAL ' + skillId + ' -> ' + id + ' +' + (curHp - before) + ' hp=' + curHp + '/' + ent.maxHp);
          } else curHp = ent.ctx.hp;
        } else if (ent.companion) {
          if (Number(ent.companion.hp) > 0) {
            const before = Number(ent.companion.hp);
            ent.companion.hp = Math.min(ent.maxHp, before + healAmt);
            curHp = Number(ent.companion.hp);
            if (curHp !== before) {
              owner.log('HEAL ' + skillId + ' -> ' + id + ' +' + (curHp - before) + ' hp=' + curHp + '/' + ent.maxHp);
              if (ent.owner && !healedCompanions.some((x) => x.companion.id === ent.companion!.id)) {
                healedCompanions.push({ owner: ent.owner, companion: ent.companion });
              }
            }
          } else curHp = Number(ent.companion.hp);
        }
      }
    }
    actors.push({
      id, death: 0, attackResult: healInfo ? 1 : 0, curHp, hurt: 0,
      hatredName: '', status: 1, monsterExp: 0,
    });
  }
  if (!actors.length) return { ok: false, reason: 'no-actor' };
  const primary = (primaryId && actors.some((a) => String(a.id) === String(primaryId)) ? String(primaryId) : '')
    || String(actors[0].id);
  const primaryMonster = monsterById.get(primary);
  const sx = Math.round((Number(cp.x) + 0.5) * 60);
  const sy = Math.round((Number(cp.y) + 0.5) * 60);
  const tx = primaryMonster ? Math.round((Number(primaryMonster.x) + 0.5) * 60) : sx;
  const ty = primaryMonster ? Math.round((Number(primaryMonster.y) + 0.5) * 60) : sy;
  const dir = primaryMonster
    ? companionDirBetween(Number(cp.x), Number(cp.y), Number(primaryMonster.x), Number(primaryMonster.y))
    : 0;
  const hasMonster = monsterIds.length > 0;
  const body = {
    id: cp.id,
    skillId,
    actors,
    selfX: sx,
    selfY: sy,
    releaseX: sx,
    releaseY: sy,
    targetX: tx,
    targetY: ty,
    dir,
    time: now,
    attackType: hasMonster ? 1 : 0,
    startSing: -1,
    transient: 0,
    targetId: primary,
    castingTime: 0,
    needChong: 0,
    targetPixesX: 0,
    targetPixesY: 0,
    skillEffectId: '',
  };
  owner.send(111, body, 0, 0);
  try {
    for (const q of sceneOthers(owner, cp.x, cp.y)) q.send(111, body, 0, 0);
  } catch { /* 测试夹具无 sceneOthers */ }
  for (const h of healedCompanions) pushCompanionAttrs(owner, h.owner, h.companion, ['hp', 'mp']);

  // 46C 友方增益通道：给自己/队友/伙伴都推 S2C_112，releaserId 用伙伴 id。
  const sbf = skillBuffInfo(skillId);
  if (sbf && friendlySkill) {
    const { wireMs, timerMs } = buffWireTimings(sbf.durationMs, sbf.tId, null, TIME_SCALE);
    const recipients: FriendlyEntity[] = [];
    const seenRecipients = new Set<string>();
    const addRecipient = (e: FriendlyEntity | null) => {
      if (e && !seenRecipients.has(e.id)) { seenRecipients.add(e.id); recipients.push(e); }
    };
    for (const id of friendIds) {
      if (id === p.id) addRecipient({ kind: 'player', id, hp: owner.hp, maxHp: owner.maxHp, ctx: owner });
      else addRecipient(friendlyEntityOf(owner, id));
    }
    // T0 群体光环（60009 坚定光环：自身周围所有友方）：actors 仍只含自己（f1012），112 扩到范围内友方。
    if (row.mainAttrScope === 'T0'
      && /周围|范围/.test(String(row.desc1 ?? '')) && /友方/.test(String(row.desc1 ?? ''))) {
      const sc = parseScopePars(row.scopeParsRaw);
      if (sc.radiusCells > 0) for (const e of nearbyFriendlyEntities(owner, sc.radiusCells)) addRecipient(e);
    }
    let needSnap = false;
    for (const rec of recipients) {
      if (rec.kind === 'player' && rec.ctx === owner) {
        pushBuff(owner, sbf.tId, wireMs, sbf.baseSkillId, skillId, timerMs, cp.id);
        needSnap = true;
        continue;
      }
      if (rec.kind === 'player' && rec.ctx) {
        pushBuff(rec.ctx, sbf.tId, wireMs, sbf.baseSkillId, skillId, timerMs, cp.id);
        pushFullPlayerSnapshot(rec.ctx);
      } else if (rec.kind === 'companion' && rec.owner && rec.companion) {
        pushBuffToCompanion(owner, rec.owner, rec.companion, sbf.tId, wireMs, sbf.baseSkillId, skillId, timerMs, cp.id);
      }
    }
    if (needSnap) pushFullPlayerSnapshot(owner);
  }

  // 31 陷阱实体（60004 圣焰 / 20022 暴风雪；模板=trap+realId，命中 TrapData 才发）。
  try {
    const mapId = String(p.mapId ?? '');
    const trapCell = row.releaseRule === 1 && primaryMonster
      ? { x: Math.round(Number(primaryMonster.x)), y: Math.round(Number(primaryMonster.y)) }
      : { x: Math.round(Number(cp.x)), y: Math.round(Number(cp.y)) };
    const trap = tpAdd(mapId, cp.id, skillId, trapCell.x, trapCell.y, dir, now);
    if (trap) {
      const tb = wvAroundTrap([trap]);
      owner.send(31, tb, 0, 0);
      for (const q of sceneOthers(owner, cp.x, cp.y)) q.send(31, tb, 0, 0);
      owner.log('COMPANION TRAP ' + cp.id + ' ' + trap.templateId + ' at ' + trapCell.x + ',' + trapCell.y);
    }
  } catch { /* 陷阱下发失败不影响技能结算 */ }

  for (const id of deadMonsters) onMonsterDead(owner, id);
  return { ok: true };
}

/** 击杀存档节流时间戳（毫秒）。迁移前全仓仅本模块 1 个处理器读写，故随模块搬为模块内活绑定（非按值快照）。 */
let tgKillSaveAt = 0;

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

// r301：官服技能伤害系数（tools/extract-skill-coef.mjs 从官服实录反解，勿手改）。
//   官服同一把法杖、同一等级，四个技能对怪 SUCCESS 伤害中位分别是 152 / 206 / 226 / 405，
//   而我方 r300 之前 hurt = 攻击掷值 × 状态倍率（中位 72）—— 技能系数根本没进公式，差 2~5 倍。
//   系数表 = 官服该技能中位伤害 / 官服攻击面板中值（net_minAttack 58 / net_maxAttack 90 ⇒ 74）。
//   表里没有的技能按 1 处理（官服实录未出现 ⇒ 无可反解样本，宁可不猜）。
const SKILL_DMG_COEF: Record<string, number> = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../../../data/skill-damage-coef.json', import.meta.url).pathname, 'utf8')) as {
      skills?: Record<string, { coef?: number }>;
    };
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(j.skills ?? {})) {
      const c = Number(v?.coef);
      if (Number.isFinite(c) && c > 0) out[k] = c;
    }
    return out;
  } catch {
    return {};
  }
})();

const SKILL_BUFF_CACHE = new Map<string, SkillBuffInfo | null>();

/** 表索引缓存（首次调用时读盘，之后复用）。表缺失时留空索引 ⇒ 解析恒 null（与旧实现同口径）。 */
let buffTableIndex: BuffTableIndex | null = null;

let skillTableIndex: SkillTableIndex | null = null;

/**
 * r379 Batch 19Q：本次施法对应的自身 buff（无则 null）。
 *
 * 19M 诊断（/workspace/.tmp/19m2/report.md §④）坐实的缺口：旧实现只按 `BuffData.skillId` 反查，
 * 而官服表里该列只登记了 18 个基础技能 id —— 圣骑士 60002/60003 两行 `skillId` 为空 ⇒ 返回 null
 * ⇒ `S2C_112` 一条不发 ⇒ 客户端 `SkillManager.buffSkillId` 永远空 ⇒ `buffSkillCanUse()` 恒 true
 * ⇒ 自动战斗按 CD 重放（实测 3.045s/10s，官服 121s）。
 *
 * 修法：解析逻辑下沉到 `core/skillbuff.ts`（纯函数、可单测），查表顺序 = ① `BuffData.skillId`（行为不变）
 * → ② `SkillData.name` 与 `BuffData.name` **唯一同名**兜底 → ③ 都没有则 null（不臆造）。
 * 多同名 6 条 / 无同名 116 条一律不处理（清单见 19Q 报告）。帧形与官服 20005001/20007001 逐字段对齐，
 * 由既有 `pushBuff()` 产出（`skillId`=基础 id、`skillUUID`=realId、`letfTime`=duration+100）。
 */
function ensureSkillTableIndex(): SkillTableIndex {
  if (!skillTableIndex) {
    try {
      skillTableIndex = buildSkillIndex(readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8'));
    } catch {
      skillTableIndex = { byRealId: new Map() };
    }
  }
  return skillTableIndex;
}

function skillBuffInfo(castSkillId: string): SkillBuffInfo | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  if (SKILL_BUFF_CACHE.has(key)) return SKILL_BUFF_CACHE.get(key) ?? null;
  if (!buffTableIndex) {
    try {
      buffTableIndex = buildBuffIndex(readFileSync(new URL('../../../data/config/BuffData.txt', import.meta.url).pathname, 'utf8'));
    } catch {
      buffTableIndex = { byId: new Map(), bySkillId: new Map(), byName: new Map(), byEffect: new Map(), byIcon: new Map() };
    }
  }
  const sIdx = ensureSkillTableIndex();
  const res = resolveSkillBuff(key, buffTableIndex, sIdx)
    ?? resolveExtendedSkillBuff(key, buffTableIndex, sIdx);
  SKILL_BUFF_CACHE.set(key, res);
  return res;
}

/** 26C：结算对单只怪的真实扣血（公会 Boss / 副本统计 / 魔塔 / 公会龙 / 击杀判定共用）。 */
function recordMonsterDamage(
  ctx: Ctx,
  p2: PlayerRecord,
  m: MonsterState,
  mdef: ReturnType<typeof getMonster>,
  hurt: number,
): number {
  m.hp = Math.max(0, m.hp - hurt);
  const gbRowHit = gbRowOfMap(String(p2.mapId ?? ''));
  if (gbRowHit && String(gbRowHit.bossTid) === String(m.tId)) {
    const hr = gbAddDamage(p2, gbRowHit, hurt);
    if (hr.ok) {
      const prevDmg = Math.max(0, hr.dmg - Math.min(hurt, hr.dmg));
      const prevUnlocked = gbRungsUnlocked(gbRowHit, prevDmg);
      m.hp = Math.max(0, hr.hp - hr.dmg);
      m.maxHp = hr.hp;
      if (hr.unlocked > prevUnlocked || hr.killed) {
        const gid = String(p2.guild?.id ?? '');
        let pushed = 0;
        for (const c of liveCtxs) {
          if (!c.player || String(c.player.guild?.id ?? '') !== gid) continue;
          c.send(274, gbListBody(c.player), 0, 0);
          pushed += 1;
        }
        if (!pushed) ctx.send(274, gbListBody(p2), 0, 0);
      }
      if (hr.killed) ctx.log(`GUILD BOSS KILLED ${gbRowHit.id} dmg=${hr.dmg}/${hr.hp} week=${hr.weekDmg}`);
    }
  }
  fsHit(p2, String(p2.mapId ?? ''), hurt, fubenRowOf(String(p2.mapId ?? ''))?.boss.includes(m.tId) === true);
  if (isMoTaMap(String(p2.mapId ?? '')) && p2.preHurt) motaPreHurtAdd(p2, hurt);
  const glm = glSceneOfMap(String(p2.mapId ?? ''));
  if (glm) glDmgAdd(glm, p2, hurt);
  m.hateUntil = Date.now() + HATE_MS;
  m.provokedUntil = Date.now() + PROVOKED_MS;
  p2.lastTargetId = String(m.id);
  p2.lastTargetAt = Date.now();
  m.hateTargetId = String(p2.id);
  attackersOf(m).add(String(p2.id));
  if (process.env.AI_DEBUG) ctx.log(`HIT ${m.id} hp=${m.hp} hate=${m.hateUntil}`);
  if (String(p2.mapId ?? '') === PLOT_MAP && m.maxHp > 0) plotPushOnHp(ctx, p2, m.hp / m.maxHp);
  const death = m.hp === 0 ? 1 : 0;
  if (death) {
    m.dead = true;
    tgKillNote(ctx.player!, m.tId);
    if (Date.now() - tgKillSaveAt >= 5000) {
      tgKillSaveAt = Date.now();
      world.save();
    }
  }
  return death;
}

/** 26C：按 BuffData.lastTime 与 26B applyBuffDurationTalent 施加触发型 buff 并推 S2C_112。 */
function applyTriggeredBuff(
  ctx: Ctx,
  buffKey: string,
  castSkillBase: string,
  castSkillId: string,
  tb: ReturnType<typeof talentBonusOf>,
): boolean {
  if (!buffTableIndex) skillBuffInfo('60003001');
  const bRow = buffTableIndex?.byId.get(buffKey);
  const baseDur = bRow ? bRow.lastTime : 5000;
  const { wireMs, timerMs } = buffWireTimings(baseDur, buffKey, tb, TIME_SCALE);
  const wireSkillId = bRow?.skillId || castSkillBase;
  pushBuff(ctx, buffKey, wireMs, wireSkillId, castSkillId, timerMs);
  if (buffKey === 'emzh' && bRow?.buffSkill && (tb.skills[bRow.buffSkill]?.singingSkillClearDamagePromote ?? 0) > 0) {
    ctx.send(114, { intValue: -1, intValue2: wireMs, strValue: bRow.buffSkill, strValue2: '0' }, 0, 0);
  }
  const faliWeaken = tb.buffSkillFaliWeaken?.[buffKey];
  if (faliWeaken) {
    for (const targetSid of Object.keys(faliWeaken)) {
      ctx.send(116, { intValue: 0, strValue: targetSid }, 0, 0);
    }
  }
  return hasBuffStatRule(buffKey) || Boolean(tb.conditionalBuffMod?.[buffKey]);
}

/** 26C (TC-004)：王者圣印（60003）命中后按 30% + triggerSkillPromote 概率触发额外神圣伤害。 */
function tryWzsyProc(
  ctx: Ctx,
  p2: PlayerRecord,
  m: MonsterState,
  mdef: ReturnType<typeof getMonster>,
  atk: number,
  genDmgFactor: number,
  castSkillBase: string,
  d: Record<string, unknown>,
  triggeredFrames: Array<{ body: Record<string, unknown>; deadId: string | null }>,
): void {
  if (m.dead || castSkillBase === '60003' || !hasBuff(ctx, 'wzsy')) return;
  const prob = Math.max(0, Math.min(1, 0.30 + talentSkillModOf(p2, '60003').triggerSkillPromote));
  if (!(prob > 0 && rng() < prob)) return;
  if (!skillTableIndex) skillBuffInfo('60003001');
  const learned = (p2.skills ?? []).find((s) => String(s.id) === '60003');
  const realId = scRealId('60003', learned?.lv ?? 1);
  const sr = skillTableIndex?.byRealId.get(realId) ?? skillTableIndex?.byRealId.get('60003001');
  const params = sr ? parseSkillParams(sr.parameter) : [0.084, 2];
  const pct = params[0] ?? 0.084;
  const flat = params[1] ?? 2;
  const hurt = Math.max(1, Math.round((atk * pct + flat) * genDmgFactor));
  const death = recordMonsterDamage(ctx, p2, m, mdef, hurt);
  triggeredFrames.push({
    deadId: death ? m.id : null,
    body: {
      ...(respOnly(111, d) ?? {}),
      id: p2.id,
      skillId: realId,
      source: 2,
      isTrigger: 1,
      startSing: -1,
      transient: 0,
      needChong: 0,
      targetPixesX: 0,
      targetPixesY: 0,
      skillEffectId: '',
      attackType: 1,
      time: Date.now(),
      actors: [{
        id: m.id,
        death,
        attackResult: 1,
        curHp: m.hp,
        hurt,
        hatredName: '',
        status: 1,
        monsterExp: death ? (mdef?.exp ?? 0) : 0,
      }],
    },
  });
}

/** r315：清掉 enterRole 后那次 404 主动推（重入 enterRole / 已请求过 404 / 断线时调）。 */
function clearGuaJiInfo(ctx: Ctx): void {
  if (ctx.pendingGuaJiInfo) {
    clearTimeout(ctx.pendingGuaJiInfo);
    ctx.pendingGuaJiInfo = undefined;
  }
}

/** r315：清掉托管上限定时器（手动停止 / 重入 enterRole / 断线时调）。 */
function clearGuaJiStop(ctx: Ctx): void {
  if (ctx.pendingGuaJiStop) {
    clearTimeout(ctx.pendingGuaJiStop);
    ctx.pendingGuaJiStop = undefined;
  }
}

/**
 * r315：`S2C_404` 载荷（`GuaJiInfoResp`）的唯一构造点 —— 请求回包与 enterRole 后主动推共用。
 *
 * `state=0`：完全走 `teGuaJiInfoResp` 的默认值（r313 口径），与 r314 逐字节一致；
 * `state=1/2`：用 `gjInfoFields` 覆盖 status/items/logs/startTime/logtj/mapId/leftTime/beforeMap，
 *   `status=2` 时还把 `guajiSet.mapId` 清空（官服该帧确实省略，`p.tuoGuanSet` 本体不动）。
 */
function guaJiInfoBody(ctx: Ctx, run: ReturnType<typeof gjRunOf>, now: number) {
  const p = ctx.player;
  // 第 189 轮 Batch-B2：guajiSet 必须是完整 6 字段 GuaJiSet（原 {} 会让客户端 AIManager 的
  // .sort()/.indexOf/.push 直接崩），统一由 tuoguanex.ts 的 teGuaJiInfoResp 兜默认值。
  const base = teGuaJiInfoResp(p?.tuoGuanSet, {
    player: p,
    now: run.startMs || now,
    mapId: String(p?.mapId ?? ''),
    status: 0,
  });
  const extra = gjInfoFields(run, { now });
  if (!extra) return base;
  return {
    ...base,
    ...extra,
    ...(gjBlankSetMapId(run) ? { guajiSet: { ...base.guajiSet, mapId: '' } } : {}),
  };
}

/**
 * 第 256 轮：642 回放用的逐帧载荷——出场名单来自结算留档（FightResult 里没有双方 id），
 * 胜负用留档的 aWins，保证「回放看到的胜负」与「当年那场结算」一致，不会重算。
 */
function pvpReplayCombat(arc: { a: { id: string; name: string; lv: number; vocation: number }; b: { id: string; name: string; lv: number; vocation: number }; aWins: boolean; id: string }): Record<string, unknown> {
  const log = {
    id: arc.id,
    res: arc.aWins ? 1 : 2,
    playerInfo: [arc.a],
    playerInfotarget: [arc.b],
  };
  return clCombatLogListOf(log, { resolve: (id: string) => world.byId(id), winner: arc.aWins ? 1 : 2 });
}

/** r313：由配置表与玩家进度驱动推送 1062（道士）/ 657·658（轮值）/ 1532（命运序章）/ 1867（巅峰榜） */
function pushProgressTasks(ctx: Ctx, forceLogin = false): void {
  const p = ctx.player;
  if (!p) return;
  const lv = Number(p.lv ?? 1);
  const zl = zhanliOf(p);
  const lvChanged = forceLogin || (ctx.lastTaskLv !== undefined && ctx.lastTaskLv !== lv);
  const zlChanged = forceLogin || (ctx.lastTaskZhanli !== undefined && ctx.lastTaskZhanli !== zl);
  ctx.lastTaskLv = lv;
  ctx.lastTaskZhanli = zl;
  if (forceLogin) {
    for (const pu of lzLoginTaskPushes(p)) ctx.send(pu.id, pu.body as Record<string, unknown>, 0, 0);
    for (const row of fateTaskPushes(p, ['F_YuanjingRechargeReward', 'F_EverydaySignin'])) {
      ctx.push(1532, row, 0, 0);
    }
  }
  if (lvChanged) {
    for (const row of dspDaoshiProgressPushes(p, ['F_PlayerLv'])) ctx.push(1062, row, 0, 0);
    if (!forceLogin) ctx.send(1867, rkTabList(p, world.allPlayers()), 0, 0);
  }
  if (zlChanged) {
    for (const row of dspDaoshiProgressPushes(p, ['F_PlayerFight'])) ctx.push(1062, row, 0, 0);
    for (const row of fateTaskPushes(p, ['F_PlayerFight'])) ctx.push(1532, row, 0, 0);
  }
}

/** 怪物死亡结算：掉钱 + 给经验 + 8 秒后原地重生。 */
/**
 * r320：击杀贡献者（拍板 2）。返回「同场景内、仍然在线且存活、对这只怪造成过伤害」的连接；
 * 击杀者自己一定在内（`C2S_111` 命中时会写 attackers）。单人场景恒为 `[ctx]`，与 r319 等价。
 */
function killContributors(ctx: Ctx, m: MonsterState): Ctx[] {
  const killer = String(ctx.player?.id ?? '');
  const skey = String(ctx.scene?.key ?? '');
  const out: Ctx[] = [];
  // 用 liveCtxs（活跃连接的真源）而不是 sc.peers（可能残留顶号/重连的旧 Ctx 实例）：
  // 击杀者必须用当前 ctx 本身，否则 applyExp 会写到失效的旧 player 对象上。
  for (const q of liveCtxs) {
    if (!q.player || String(q.scene?.key ?? '') !== skey) continue;
    const qid = String(q.player.id ?? '');
    if (qid === killer) {
      // r319：击杀者死亡时 onMonsterDead 仍照常结算（不判 ctx.dead）—— 保持逐帧同构，
      // 所以击杀者无条件入列，且用当前 ctx（不是 peers 里的旧实例）。
      if (!out.includes(ctx)) out.push(ctx);
      continue;
    }
    // 其余贡献者按拍板 2「同场景存活的伤害贡献者」筛选
    if (q.dead) continue;
    if (attackersOf(m).has(qid)) out.push(q);
  }
  if (!out.includes(ctx) && ctx.player) out.push(ctx);
  return out;
}

function onMonsterDead(ctx: Ctx, id: string) {
  const m = ctx.monsters.get(id);
  const p = ctx.player;
  if (!m || !p) return;
  // r320 幂等：多人同帧命中同一只怪时 C2S_111 会对每个 death actor 调一次本函数。
  // 没有这道闸，掉落/经验/任务会被结算 N 次（装备直接复制）。重生时清回 false。
  if (m.settled) {
    ctx.log(`KILL skip(dup) ${m.id} by ${p.id}`);
    return;
  }
  m.settled = true;
  // 第 260 轮：剧情战斗 BOSS 死亡 → S2C_1392（客户端 showOverDlg，2 tick 后弹结局框，随后才发 C2S_1393）。
  //   1392 在 msgmap 里没有 resp 类型 ⇒ 只能发空载荷帧；只认 FubenConfig.boss 那一只，避免杂怪误触。
  if (String(p.mapId ?? '') === PLOT_MAP && m.tId === plotBossOf(PLOT_MAP)) {
    if (ctx.plotOverPushed) {
      ctx.log('PLOT 1392 skip(dup) map=' + PLOT_MAP + ' tId=' + m.tId);
    } else {
      ctx.plotOverPushed = true;
      ctx.push(1392, null, 0, 0);
      ctx.log('PLOT 1392 boss dead map=' + PLOT_MAP + ' tId=' + m.tId);
    }
  }
  // r321 Stage 2：大秘境击杀进度上提至场景级 sc.dmjKills，击杀时向同场景全员推送 S2C_806。
  const dmjMap = String(p.mapId ?? '');
  if (isBigMiJingMap(dmjMap)) {
    const sc = ctx.scene;
    const kills = sc ? (sc.dmjKills ??= { boss: 0, mob: 0 }) : (ctx.dmjKills ??= { boss: 0, mob: 0 });
    if (fubenRowOf(dmjMap)?.boss.includes(m.tId)) kills.boss += 1;
    else kills.mob += 1;
    ctx.dmjKills = { ...kills };
    const kBody = dmjKillPayload(kills.boss, kills.mob);
    if (sc) {
      for (const qc of sc.peers) {
        const q = qc as unknown as Ctx;
        if (liveCtxs.has(q)) q.push(806, kBody, 0, 0);
      }
    } else {
      ctx.push(806, kBody, 0, 0);
    }
  }
  // r320（拍板 2）：击杀奖励对「同场景存活且造成过伤害」的每个连接各结算一次。
  //   单人场景下 contributors 恰为 [ctx]，逐行与 r319 等价（含 pushAttrs / S2C_423 / 1889 的收件人）。
  //   注意：掉落（rollDrops/S2C_18）与托管 406/407 不进这个循环 —— 掉落实体是场景级的、只能掷一次，
  //   托管统计只认击杀连接（否则旁观者的托管台账会被别人的击杀污染）。
  // 怪定义只取一次（掉落 rollDrops 要用）。`gain` 保存击杀者那份经验给托管 406/407 ——
  // 托管统计只认击杀连接，所以必须在循环里单独记住 ctx 自己的结果，不能用别人的。
  // 保持 expGain 全文件只调用一次（check-killreward 的静态门禁：禁止两套经验口径）。
  const def = getMonster(m.tId);
  let gain = 0;
  const contributors = killContributors(ctx, m);
  for (const qc of contributors) {
    const qp = qc.player!;
    // 任务进度：同 tid 的击杀任务累加
    // 第 269 轮：kill-filter（F_KillMonsterSType/MType/ByQuality）按怪物表列比对。
    // 第 20J 轮：进度是**单标量**（客户端 count=[0]；官服 1550 帧 423 恒 {it1:0}）。
    //   多 tid（`Mb1001001#Mb1001002,3,1`）是「这几只任杀」的同一个目标，不是每 tid 一格；
    //   旧实现按 indexOf(tid) 分槽 ⇒ 推 [{it1:0,it2:0},{it1:1,it2:2}]，客户端 %s 拿到整个数组
    //   String([0,2]) 渲染成「0,2/3」：玩家读成 0.2/3，第 3 只时读成 0.3/3 却已完成。
    for (const t of qp.tasks ?? []) {
      const def = getTask(t.id);
      if (!def) continue;
      const goal = goalOf(def);
      if (goal.kind === 'kill') {
        if (goal.tids.indexOf(m.tId) < 0) continue;
      } else if (goal.kind === 'kill-filter' && goal.filter) {
        const md = getMonster(m.tId) as unknown as Record<string, string> | undefined;
        const v = String(md?.[goal.filter.field] ?? '').trim();
        if (!v || v !== goal.filter.value) continue;
      } else continue;
      // 第 269 轮：计数夹到 need。原来会一路涨到 99/10、15/1，客户端任务栏显示成 99/10 很奇怪。
      const next = advanceTaskCount(t, goal);
      if (next == null) continue; // 已满且已置可提交：不再累加也不再推
      const done = next >= goal.need;
      if (done) t.status = TASK_COMPLETE;
      qc.send(423, { id: t.id, status: t.status, list: [{ it1: 0, it2: next }] }, 0, 0);
      qc.log(`TASK PROGRESS ${t.id} ${next}/${goal.need}${done ? ' COMPLETE' : ''}${goal.kind === 'kill-filter' ? ` [${goal.filter?.field}=${goal.filter?.value}]` : ''}`);
    }
    // 第 290 轮（Slice 5）：每日任务击杀推进（TH002 普通怪 1200 / TH003 稀有 8）。
    //   每日任务不在 qp.tasks 里（由 dailytask.ts 台账管理），所以单独推 S2C_423；官服也是普通 Accepttask。
    for (const row of dailyOnKill(qp, m.tId, Date.now())) {
      qc.send(423, { id: row.id, status: row.status, list: row.list }, 0, 0);
      qc.log('DAILY PROGRESS ' + row.id + ' ' + row.list[0].it2 + (row.status === TASK_COMPLETE ? ' COMPLETE' : ''));
    }

    // 经验（服务端权威，等级/经验写回本地存档）——数值取 MonsterData.exp。
    // r320：按各自等级独立结算（`inferred`：官服无多人合击样本，沿用单人公式）。
    const qg = expGain(qp.lv, def?.lv ?? qp.lv, def?.exp ?? 1);
    // 击杀者自己那份经验留给托管 406/407。用 playerId 判定而不是 qc === ctx：
    // 场景 peers 里可能残留同玩家的旧 Ctx 实例（顶号/重连），引用相等不可靠。
    if (String(qp.id) === String(p.id)) gain = qg;
    const qr = applyExp(qp, qg);
    pushAttrs(qc, qp.id, [
      ...attrsOf(qr, { money: qp.money, gold: qp.gold, equipLv: equipLvOf(qp), stren: strenBonus(qp.strengLvs) }),
      ...fullParamAttrsOf(qp, qr, zhanliOf(qp)),
    ]);
    // r381 Batch 19Y（A）：S2C_33 = 「获得经验 X」飘字（**不是**入包提示）。
    //   官服逐帧对齐（19U §A.5 + 本批复核）：20261123-1902 全段 184 帧恒 {it1:0,it2:7}、
    //   20261124-s1 全段 1391 帧恒 {it1:0,it2:13}，两个数都等于该图怪的 MonsterData.exp；
    //   且 s1 的 1391 帧与「actors 里 monsterExp>0 的击杀数 1391」一一相等、时间差中位 -10~-15ms
    //   （33 与 111 同批下发，33 在前）。客户端 NetClient @19617 的文案是 SCRIPTFANYI000036 = 经验X。
    //   我方此前把它当入包提示（it2=物品数量），现已从 pushBag0 / 拾取货币两处移除，改在这里发。
    qc.send(33, { it1: 0, it2: qg }, 0, 0);
    // 第 193 轮：声望。MonsterData.shengWang 是官方列（`type,amount,chance`），chance 为百分比；
    // 只有真的掉了点才推 S2C_11（10011.. 不在 pushAttrs 的货币白名单里，会走通用属性通道），
    // 升级时再补 S2C_225 单行（客户端 netFun[S2C_225] 按 it1 替换行并触发 SHENGWANG_LV_CHANGE）。
    const swKill = swApplyKill(qp, m.tId);
    if (swKill.ok) {
      if (swKill.attrs.length) pushAttrs(qc, qp.id, swKill.attrs, 0);
      for (const row of swKill.levelUps) qc.push(225, row, 0, 0);
      qc.log(`SHENGWANG ${m.tId} ` + swKill.gains.map((g) => `${g.type}+${g.amount}`).join(',') +
        (swKill.levelUps.length ? ` levelup=${swKill.levelUps.map((u) => `${u.it1}->${u.it2}`).join(',')}` : ''));
    }
    // 第 195 轮：追赶助力击杀进度（F_KillMonsterByTid）。只记当日 tid 次数，不重复发奖；
    // 进度在 C2S_2062 时按 TbJiaSuTaskData 的 finishConditionPars 汇总。
    zgOnKill(qp, m.tId);
    // 第 201 轮：团本战备击杀台账（F_KillMonsterByTid 按 tid、F_KillMonsterMType 按 MonsterData.mainType）。
    zqtOnKill(qp, m.tId, m.mainType, Date.now(), getMonster(m.tId)?.quality ?? '');
    // 第208轮：半周年 F_KillMonsterMType 台账（按 mainType），新可领任务补推 1889。
    for (const rid of hytOnKill(qp, m.tId, m.mainType)) {
      const body = hytRow(qp, rid);
      if (body) qc.push(1889, body, 0, 0);
    }
    if (qr.leveled) {
      // r369 Batch 19E：ctx 与存档的 hp/mp 一起写（旧实现只改 ctx ⇒ 退出重登时 p.hp 还是旧上限值，
      //   客户端一上线血量百分比就 < 80%，自动进食立刻开吃 —— 19D §2「重登先吃两个」）。
      applyLevelCaps(qc, qp, qr);
      qc.log(`LEVEL UP -> lv ${qr.lv} maxHp ${qr.maxHp}`);
      // 第 289 轮：F_PlayerLevel 类任务（TaskData 里只有 TH015「分享1次游戏」，pars=34）
      //   以前升级后要等 2 秒 tick 才复核；升级当帧立刻算一次。
      refreshStateTasks(qc, 'levelup');
      pushProgressTasks(qc);
    }
  }
  // 掉落：按 server/data/drops.json 的怪物分级表掷（官方 lootId 在客户端配置里无表可查）
  // r316 Stage 2：传入怪等级 monLv —— 装备实例 itemLv = 怪等级（官服拾取帧实测 8~9，模板恒 1）。
  const roll = rollDrops(m.tId, Number(def?.lv) || 1);
  // 第 267 轮的护栏，r316 Stage 1 后仍**保留但已不触发**：drops.json 的 money 现在是官服口径恒 1/杀
  //（四样本实测 1.009~1.0139，与怪物等级无关，见 docs/r316-plan.md §2.5/§2.9.4），
  // 而 moneyCap = 10+lv*3 最小也是 13 ⇒ 正常情况下永远不会 clamp。
  // 留着它的理由：drops.json 由 tools/fit-config.py 自动生成，一旦有人把某个怪写成高额固定值，
  // 这里就是最后一道「单只怪别灌爆经济」的护栏。真触发时会打 `DROP money clamp` 日志。
  const moneyCap = 10 + (def?.lv ?? 1) * 3;
  if (roll.money > moneyCap) {
    ctx.log(`DROP money clamp ${roll.money} -> ${moneyCap} (monLv=${def?.lv ?? 1})`);
    roll.money = moneyCap;
  }
  // r309 官服掉落口径（20261124-s1 实测）：钱不是杀怪直接入账，而是作为**地上掉落物**下发
  //   S2C_18{itemList:[{uuId,tId:'10002',count,x,y,canPickup:0,owner:'',protectedTime:'0'}]}（官方 190 帧全是这形状），
  //   客户端靠近后发 C2S_55 拾取，服务端才回 S2C_21（移除实体）+ S2C_10（入包）+ S2C_15（货币）+ S2C_55（回执）。
  //   我方此前「杀怪即加钱」既没有地上实体也没有 21/15 链，官服对拍里 18/10/15/33 四个号都缺帧。
  const droppedItems: Array<{ uuId: string; tId: string; count: number; x: number; y: number; canPickup: number; owner: string; protectedTime: string }> = [];
  // batch33：宝箱链 Boss 的掉落改走宝箱开箱发放（官服形态：不直接发地面掉落、不直入背包）。
  // isBoxBoss 由 bossListOf 判定；非宝箱图/杂兵保持原地面掉落路径不变。
  const isBoxBoss = (isCopyMap(dmjMap) || fwIsTeamMap(dmjMap)) && bossListOf(dmjMap).includes(m.tId);
  if (isBoxBoss) {
    ctx.log(`DROP BOX ${m.tId} money=${roll.money} items=${roll.items.map((d) => `${d.tempId}x${d.count}`).join(',') || '(none)'}`);
  } else if (roll.money > 0) {
    const moneyDropId = `money-${id}-${Date.now().toString(36)}`;
    ctx.drops.set(moneyDropId, { tId: '10002', count: roll.money, x: m.x, y: m.y, expireAt: Date.now() + SCENE_DROP_TTL_MS });
    // r320 Stage 2（拍板 3）：先到先得 —— canPickup=1 / owner=''，不设保护期
    droppedItems.push({ uuId: moneyDropId, tId: '10002', count: roll.money, x: m.x, y: m.y, canPickup: 1, owner: '', protectedTime: '0' });
  }
  for (let i = 0; !isBoxBoss && i < roll.items.length; i++) {
    const d = roll.items[i];
    const dropId = `drop-${id}-${i}-${Date.now().toString(36)}`;
    const x = m.x + (i === 0 ? 0 : i);
    // r316 Stage 2：装备实例属性随掉落物一起进 ctx.drops（地面帧 S2C_18 只有基本字段，
    // 属性在拾取时才写进 ItemRecord 并下发 S2C_10，与官服拾取链一致）。
    ctx.drops.set(dropId, { tId: d.tempId, count: d.count, x, y: m.y, itemLv: d.itemLv, random: d.random, expireAt: Date.now() + SCENE_DROP_TTL_MS });
    // r320 Stage 2（拍板 3）：同上，先到先得
    droppedItems.push({ uuId: dropId, tId: d.tempId, count: d.count, x, y: m.y, canPickup: 1, owner: '', protectedTime: '0' });
  }
  if (droppedItems.length) {
    const dropBody = { mapId: String(p.mapId), itemList: droppedItems };
    ctx.send(18, dropBody, 0, 0);
    // r320 Stage 2：地面掉落是场景共享实体 —— 击杀者收到帧还不够，
    // 同场景其他人也要看到这批掉落物，否则他们看不见、也拾不到（拍板 3 先到先得）。
    for (const q of sceneOthers(ctx, m.x, m.y)) q.send(18, dropBody, 0, 0);
    ctx.log(`DROP ${m.tId} money=${roll.money} items=${roll.items.map((d) => `${d.tempId}x${d.count}`).join(',') || '(none)'} drops=${droppedItems.length}`);
    // r312：官服野外杀怪掉落触发篝火每日计数推送 S2C_572（20000 绑金 / 30000 黑铁残片 / 40000 精造石 / 50000 蓝水晶 / 60000 丝线）
    if (!isCopyMap(dmjMap) && !isActFuBen(dmjMap) && dmjMap !== PLOT_MAP) {
      const WILD_BONFIRE_DROP_SKILLS: Record<string, string> = {
        '10002': '20000', I0020004: '30000', I0020005: '40000', I0030012: '50000', I0030010: '60000',
      };
      const st = gouStateOf(p).get(0)!;
      const bumped = new Set<string>();
      for (const di of droppedItems) {
        const sk = WILD_BONFIRE_DROP_SKILLS[di.tId];
        if (!sk || bumped.has(sk)) continue;
        bumped.add(sk);
        st.loot[sk] = (st.loot[sk] ?? 0) + 1;
        ctx.push(572, gouLootPayload(sk, st.loot[sk], 0), 0, 0);
      }
    }
  } else {
    ctx.log(`DROP ${m.tId} money=0 items=(none)`);
  }
  // r313（Stage 3b）：托管运行中逐刀推 406(type=15)/407。开关关闭时本函数首行直接 return，
  // 所以未开托管的回放（20261124-s1）这两号仍是 0 帧 —— 与官服实录一致。
  tuoguanKillReport(ctx, m.tId, gain, roll.money, roll.items);
  world.save();
  // 副本：清光当前地图所有怪就结算
  maybeFubenClear(ctx);
  // r321 Stage 2：副本 / 团本图内怪物一经击杀不重生（含 spawns.json 配了 respawnSec 的 f1001），并同步视野击杀计数。
  // 第 19X 轮（P0）：boss 死亡后按客户端读法更新「副本目标」状态 —— 重推一帧 S2C_321，bossInfo
  //   带上死亡 boss 且 death=1。客户端 `FubenView.updateBossDieInfo` 用 `every(death==1)` 判通关
  //   横幅、`renderItem` 用 `e.death` 把行置灰；S2C_323 只喂 `bossInfoData` 的首杀红点，不参与列表
  //   渲染（19T §2 已证）。只对「本图 boss」推：FubenConfig.boss 里没有的杂兵死亡不刷列表。
  if ((isCopyMap(dmjMap) || fwIsTeamMap(dmjMap)) && bossListOf(dmjMap).includes(m.tId)) {
    // batch33：Boss 死 → 先登记宝箱（幂等：同 boss 只生一只），再按官服序推 321 → 17 → 323。
    // 任务口径「先 321 再 17」；宝箱状态先登记（321 的 boxCount 据此含本箱），帧序为登记后推 321、17、323。
    const boxes = boxesOfScene(ctx);
    const already = [...boxes.values()].some((b) => b.bossId === m.tId);
    if (!already) {
      const boxId = 'M' + (418630 + boxes.size * 2);
      // batch45：官服录制实证 S2C_17 宝箱与 Boss 死亡位置一致（不再偏移 +2,-1）。
      const bx = Math.max(1, Math.round(m.x));
      const by = Math.max(1, Math.round(m.y));
      boxes.set(boxId, { bossId: m.tId, x: bx, y: by, opened: false, drops: { money: roll.money, items: roll.items.map((d) => ({ tempId: d.tempId, count: d.count })) } });
      pushBossInfo(ctx, dmjMap);
      const boxBody = { monsterMsgList: [bossBoxMsg(boxId, m.tId, bx, by)] };
      ctx.send(17, boxBody, 0, 0);
      for (const q of sceneOthers(ctx, bx, by)) q.send(17, boxBody, 0, 0);
      pushBossInfo323(ctx, dmjMap, 0);
      ctx.log('BOSS BOX SPAWN ' + boxId + ' boss=' + m.tId + ' at=' + bx + ',' + by);
    } else {
      pushBossInfo(ctx, dmjMap);
    }
  }
  if (isCopyMap(dmjMap) || fwIsTeamMap(dmjMap)) {
    broadcastCopyView(ctx);
    return;
  }
  if ((gbRowOfMap(dmjMap) || glSceneOfMap(dmjMap)) && m.respawnSec === 0) return;
  // 重生（用新 id：客户端移除过的实体 id 不会被重新添加）
  const respawnTimer = setTimeout(() => {
    if (!ctx.monsters.has(id)) return;
    // 副本已结算就不再重生，避免通关后场上又冒出怪
    if ((ctx.fubenCleared || !!ctx.scene?.clearedBy.size) && (isCopyMap(String(ctx.player?.mapId ?? '')) || isActFuBen(String(ctx.player?.mapId ?? '')))) return;
    // r292：官服实例怪（instId 记录在 homeKey）重生保留官服原 id —— 官服同实例重现中位 5.45s
    //（20261124-s1 实测），即官服死后就是同一个 id 复活；换合成 id 会让回放 targetId 永远命不中。
    // 非官方实例怪仍走 tId-rXXXX 合成 id（客户端对移除过的 id 不重加的语义由 S2C_17 重播兜底）。
    // r361 Batch 18A：id 里带进程内单调序号 —— 一簇 5 只同种怪同帧被打死时，旧实现 5 只抢同一个
    //   `${tId}-r<同毫秒>` id，delete+set 后只剩最后一只，簇再也回不到 5 只（见 core/monster-id.ts）。
    const nid = respawnMonsterId(m.tId, Date.now(), ++respawnSeq, m.homeKey);
    ctx.monsters.delete(id);
    m.id = nid;
    m.hp = m.maxHp;
    m.dead = false;
    // 回到出生点，避免死在被引走的地方后重生在那儿
    if (m.homeX !== undefined) m.x = m.homeX;
    if (m.homeY !== undefined) m.y = m.homeY;
    // r292：官方实例图不走 AOI 环重生（aoiEnabledFor 已放行 OFFICIAL_SPAWNS.instances 图，此分支不会进），
    // 保险起见仍按 homeKey 区分：官方实例原地复活，保持官服「同点位同 id」节奏
    if (!m.homeKey && ctx.player && aoiEnabledFor(String(ctx.player.mapId ?? ''))) {
      const pos = aoiRingPos(ctx);
      m.x = pos.x; m.y = pos.y; m.homeX = pos.x; m.homeY = pos.y;
    }
    // r367 Batch 18L（P1）：重生落点也要过占格检查。
    //   18I §6 P1：旧实现 `m.x = m.homeX` 原地复活、完全不过 CellClaims ⇒ 围殴时玩家站着连杀，
    //   怪就在同一格反复重生，叠格无法靠追击/让位消除（真机实测 (40,10) 双怪同格）。
    //   这里用**本场景所有活怪**（含其他怪刚走到的位置）建占格表 + 最小中心距 MIN_PAIR_DIST(1.5 格)，
    //   落点被占就顺延到最近空格；全占则退回出生点（宁可回到原点也不叠格）。
    //   官方实例图（homeKey）保持原地复活不动 —— 官服「同点位同 id」节奏依赖它（见上方注释）。
    if (!m.homeKey && ctx.scene) {
      const scope = ctx.scene.key;
      const claims = new CellClaims();
      const occupied: Array<{ x: number; y: number }> = [];
      for (const other of ctx.scene.monsters.values()) {
        if (other.dead || other === m) continue;
        claims.claim(scope, other.x, other.y, other.id);
        occupied.push({ x: other.x, y: other.y });
      }
      const spot = pickFreeCell({
        want: { x: m.x, y: m.y },
        player: { x: Number(ctx.px), y: Number(ctx.py) },
        minDist: 0, maxDist: Infinity, claims, scope, owner: m.id,
        scan: { x: m.x, y: m.y },
        minSep: MIN_PAIR_DIST, occupied,
      });
      if (spot && (spot.x !== m.x || spot.y !== m.y)) {
        ctx.log(`RESPAWN SHIFT ${m.id} ${m.x},${m.y} -> ${spot.x},${spot.y}`);
        m.x = spot.x; m.y = spot.y;
      }
    }
    m.nextAttackAt = 0;
    m.nextPatrolAt = 0;
    m.nextChaseAt = 0;
    // r320：重生即新的一轮生命周期 —— 清死亡结算标记与伤害贡献者（拍板 2 要求「重生清空」）。
    m.settled = false;
    attackersOf(m).clear();
    m.hateTargetId = undefined;
    m.hateUntil = 0;
    ctx.monsters.set(nid, m);
    // r301 官服重生帧形实测（20261124-s1 全量）：怪重生**不走 S2C_17**（进图段行 290 之后 17 帧恒 0），
    //   同 id 复活直接发 S2C_19 PositionResp{id,x,y,dir}（6 个死亡样本 100% 一致，重生帧 599/738/919/…）。
    //   17 的 monsterMsg 大对象会让客户端重新走 addMonster 全量建实体，官服语义是「位置更新」。
    //   AOI 合成图（非官方实例）仍走 17：那些 id 每次重生都换新，客户端需要完整实体描述。
    if (m.homeKey) {
      // r301 官服复活双帧序（20261124-s1 行 599/600 实测）：先 S2C_19 PositionResp{id,x,y,dir} 纠位，
      //   紧跟 S2C_22 ReliveResp{id,death:0,x,y,curHp,maxHp,group,curMp,maxMp,moveSpeed} 主复活帧
      //   （客户端 thingReliveResp 走 addMonster 重建实体；官服段1 x1233 全部 monster/death=0）。
      const dx = Number(ctx.px) - m.x;
      const dy = Number(ctx.py) - m.y;
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const rdir = ((Math.round(deg / 45) % 8) + 8) % 8;
      // r320：重生帧同样扇给同场景（否则队友那边这只怪永远躺在地上）。
      const r19 = { id: m.id, x: m.x, y: m.y, dir: rdir };
      // ReliveResp 的 curHp/maxHp/curMp/maxMp 是 int64（官服 wire 是 varint），必须传数字：
      // 传字符串会被 verify 拒（实测 !! encode S2C_22 failed: curHp: integer|Long expected）。
      const r22 = {
        id: m.id, death: 0, x: m.x, y: m.y,
        curHp: Number(m.hp), maxHp: Number(m.maxHp),
        group: 'm', curMp: 0, maxMp: Number(m.maxHp),
        moveSpeed: MONSTER_SPEED_WIRE_OFFICIAL,
      };
      ctx.send(19, r19, 0, 0);
      ctx.send(22, r22, 0, 0);
      for (const q of sceneOthers(ctx, m.x, m.y)) {
        q.send(19, r19, 0, 0);
        q.send(22, r22, 0, 0);
        // 旁观者的 S2C_17 视野去重集合要放行这个 id，否则下一次增量推送会漏掉它
        if (q.announced) q.announced.delete(String(m.id));
      }
    } else {
      const r17 = {
        monsterMsgList: [{
          id: m.id, tId: m.tId, x: m.x, y: m.y, dir: 4, moveSpeed: MONSTER_SPEED_WIRE, lv: m.lv,
          death: 0, canRelive: 0, curHp: String(m.hp), maxHp: String(m.maxHp),
          reliveTime: 0, monsterName: '', group: '', belongTo: '',
          buffs: [], canSeenPlayerIds: [], points: [],
        }],
      };
      ctx.send(17, r17, 0, 0);
      for (const q of sceneOthers(ctx, m.x, m.y)) q.send(17, r17, 0, 0);
    }
  }, Math.max(200, Math.round(((m.respawnSec ?? 8) * 1000) / TIME_SCALE)));
  if (ctx.scene) sceneAddTimer(ctx.scene, respawnTimer);
}

/**
 * 第 19X 轮（P0）：S2C_321 的「刷怪前预演」列表 —— 场景里还没有实体时按配置合成 bossInfo。
 *
 * 为什么需要：客户端 `FubenView.refresh()`（进副本后立刻）先发 `C2S_323`+`C2S_321`，而服务端刷怪在
 * `enterMapAt` 的 1600ms 定时器里 ⇒ 321 到得比怪早 0.7s（v01 实测 11:32:28.566 vs 11:32:29.298）。
 * 旧实现此时只查 `SPAWNS`（spawns.json 只有 f1001/f1002 两个 f 键）⇒ f1012 产出 0 行 ⇒ 整帧早退不发 ⇒
 * 左侧「副本目标」栏永远 0 行（19T §2）。
 *
 * 合成规则：
 *  · 坐标/顺序取 `dungeonBossPoints`（官方点位优先，缺的才落旧兜底）—— 与 spawnForMap 同源；
 *  · id 取 `dungeonMonsterId`（`M${300000 + 序号}`）—— 与 spawnForMap 的实体 id 逐字相同，
 *    刷怪后客户端按 id 原地更新，不会出现两套实体；
 *  · 血量取 MonsterData.maxHp、lv 取 MonsterData.lv、death=0。
 * 客户端渲染依据：`FubenView.renderItem` 只读 `MonsterData[e.tId].name`/`monsteHead` 与 `e.death`，
 *  `updateBossDieInfo(bossInfo)` 用 `every(death==1)` 判通关横幅 —— 字段就这些，无需自造。
 */
function dungeonBossInfoPreview(mapId: string): ReturnType<typeof monsterMsg>[] {
  const mid = String(mapId ?? '');
  if (!isCopyMap(mid) && !fwIsTeamMap(mid)) {
    const fromTable = SPAWNS[mid] ?? [];
    if (fromTable.length) {
      return fromTable.map((s, i) => {
        const def = getMonster(s.tId);
        return monsterMsg({
          id: `${s.tId}-p${i}`, tId: s.tId, lv: def?.lv ?? 1,
          hp: def?.maxHp ?? 30, maxHp: def?.maxHp ?? 30, x: s.x, y: s.y, dead: false,
        } as MonsterState);
      });
    }
  }
  // 副本图：FubenConfig.boss 是客户端「副本目标」列表的唯一真源（FubenBossConfig 同 id）。
  const bosses = bossListOf(mid);
  if (!bosses.length) return [];
  return dungeonBossPoints(mid, bosses, OFFICIAL_POINTS[mid]).map((b, i) => {
    const def = getMonster(b.tId);
    const id = dungeonMonsterId(b.tId, i);
    return monsterMsg({
      id, tId: b.tId, lv: def?.lv ?? 1,
      hp: def?.maxHp ?? 30, maxHp: def?.maxHp ?? 30, x: b.x, y: b.y, dead: false,
    } as MonsterState);
  });
}

/**
 * 第 19X 轮（P0）：向本连接重推一帧 S2C_321「副本目标」状态。
 *
 * 与 321 handler 共用同一份 monsterMsg 形状，唯一差别是**已死的 boss 也带上并标 death=1**
 * （handler 里对活怪列表也用同一个 monsterMsg 调用，只是 death 取 m.dead）。
 * 触发点：boss 被击杀后（onMonsterDead 的副本分支）。客户端侧消费点：
 *  · `FubenView.updateBossDieInfo(bossInfo)` → `every(death==1)` 才亮通关横幅；
 *  · `FubenView.renderItem` → `getChild(t,'die').active = 1==e.death`（置灰 + 隐藏「前往」）。
 */
/**
 * batch33：Boss 死亡宝箱结算链辅助（官服 f1001 实测形态，batch31 §5）。
 *  状态存场景级 SceneInstance.bossBoxes（见 core/scene.ts），与现有副本场景状态同口径：
 *  同场景重连/换人仍拒绝重复开箱；场景销毁即随场景丢弃，不落存档。unopenedBoxCount = 未开箱数，
 *  与官服 321 的 boxCount 递减（4→3→2→1→0）同口径：boxCount = 已生成未开的宝箱数（不是剩余 Boss 数）。
 */
function boxesOfScene(ctx: Ctx): Map<string, { bossId: string; x: number; y: number; opened: boolean; drops?: { money: number; items: Array<{ tempId: string; count: number }> } }> {
  const sc = ctx.scene;
  if (sc) return (sc.bossBoxes ??= new Map());
  return ((ctx as unknown as { bossBoxes?: Map<string, { bossId: string; x: number; y: number; opened: boolean; drops?: { money: number; items: Array<{ tempId: string; count: number }> } }> }).bossBoxes ??= new Map());
}

/** batch62：发放单个宝箱掉落（542 单开与 345/729 一键共用同一掷骰/入包口径）。 */
function grantBoxContents(ctx: Ctx, p: PlayerRecord, box: { bossId: string; drops?: { money: number; items: Array<{ tempId: string; count: number }> } }): Array<{ tempId: string; count: number }> {
  const itemRows: Array<{ tempId: string; count: number }> = [];
  if (box.drops) {
    if (box.drops.money > 0) { p.money += scaleGoldMoney(box.drops.money); itemRows.push({ tempId: '10002', count: box.drops.money }); }
    for (const it of box.drops.items) {
      const ok = addItemToBag(ctx, it.tempId, it.count);
      if (ok) itemRows.push({ tempId: it.tempId, count: it.count });
    }
  } else {
    for (const tid of bossDropsOf(box.bossId)) {
      if (tid === '10002') { p.money += scaleGoldMoney(80); itemRows.push({ tempId: '10002', count: 80 }); continue; }
      if (tid === '10001') { p.money += scaleGoldMoney(1); itemRows.push({ tempId: '10001', count: 1 }); continue; }
      const ok = addItemToBag(ctx, tid, 1);
      if (ok) itemRows.push({ tempId: tid, count: 1 });
    }
  }
  return itemRows;
}

/**
 * batch62：一键开启宝箱（C2S_345 英雄副本 / C2S_729 团本）。
 * 客户端判定语义（client-hot/FubenBoxDlg.ts、TeamFubenBoxDlg.ts，无官服帧 ⇒ 证据等级=客户端判定）：
 *  - 队长/团队模式（teamMode==1）：必须全部宝箱 CLAIMABLE（Boss 全击杀且都未开）才可一键；
 *  - 默认模式：至少存在 1 个 CLAIMABLE 即可；
 *  - 成功 code=0（345 后客户端关窗；729 后客户端自行重拉 727），失败 code=-1。
 */
function oneClickOpenBoxes(ctx: Ctx, p: PlayerRecord, msgId: number, uuid: number, defaultTeamMode: number): void {
  const mapId = String(p.mapId ?? '');
  const bosses = bossListOf(mapId);
  const boxes = boxesOfScene(ctx);
  const room = ctx.roomId ? getRoom(ctx.roomId) : null;
  const teamMode = Number(room?.teamMode ?? defaultTeamMode) === 1 ? 1 : 0;
  const dead = new Set<string>();
  for (const m of ctx.monsters.values()) if (m.dead) dead.add(String(m.tId ?? ''));
  const states = bosses.map((bossId) => {
    const list = [...boxes.entries()].filter(([, b]) => String(b.bossId) === bossId);
    const opened = list.some(([, b]) => b.opened);
    const claimable = !opened && list.length > 0 && dead.has(String(bossId));
    return { bossId, opened, claimable, boxId: list.find(([, b]) => !b.opened)?.[0] ?? list[0]?.[0] ?? '' };
  });
  const claimable = states.filter((s) => s.claimable);
  const ok = teamMode === 1
    ? states.length > 0 && states.every((s) => s.claimable)
    : claimable.length > 0;
  if (!ok) {
    ackCode(ctx, msgId, -1, uuid);
    ctx.log('BOSS BOX ONECLICK reject msg=' + msgId + ' map=' + mapId + ' teamMode=' + teamMode + ' claimable=' + claimable.length + '/' + states.length);
    return;
  }
  let opened = 0;
  for (const s of claimable) {
    const box = boxes.get(s.boxId);
    if (!box || box.opened) continue;
    box.opened = true;
    opened += 1;
    const itemRows = grantBoxContents(ctx, p, box);
    ctx.send(202, { items: itemRows.map((r2) => ({ tempId: r2.tempId, count: r2.count })), type: 0, curIndex: 0, monsterId: s.boxId, msg: [], playerMsg: [] }, 0, 0);
    ctx.send(21, { strs: [s.boxId] }, 0, 0);
    for (const q of sceneOthers(ctx, box.x, box.y)) q.send(21, { strs: [s.boxId] }, 0, 0);
    ctx.log('BOSS BOX OPEN ' + s.boxId + ' boss=' + box.bossId + ' items=' + itemRows.map((x) => x.tempId + 'x' + x.count).join(',') + ' remaining=' + unopenedBoxCount(ctx));
    autoClaimBossFirstKill(ctx, p, box.bossId);
  }
  pushWalletAll(ctx, p, uuid);
  pushBossInfo(ctx, mapId);
  pushBossInfo323(ctx, mapId, 0);
  world.save();
  ackCode(ctx, msgId, 0, uuid);
  ctx.log('BOSS BOX ONECLICK ' + msgId + ' map=' + mapId + ' teamMode=' + teamMode + ' opened=' + opened);
}

function unopenedBoxCount(ctx: Ctx): number {
  let n = 0;
  for (const b of boxesOfScene(ctx).values()) if (!b.opened) n += 1;
  return n;
}

/**
 * 321 的 leftime：MapConfig.allTime（分钟）换算毫秒减去已停留时长；缺表/无进图戳兜底 600000（旧值）。
 * 口径核对：官服 f1001（allTime=30）进图首帧 leftime=1799799≈30min，与 30*60*1000 一致（batch31 解析）。
 */
function copyLeftimeMs(ctx: Ctx, mapId: string): string {
  const row = getMap(String(mapId));
  const totalMin = Number((row as unknown as { allTime?: number } | undefined)?.allTime ?? 0);
  const enteredAt = Number(ctx.fubenEnterAt ?? 0);
  if (!(totalMin > 0)) return '600000';
  const totalMs = totalMin * 60000;
  if (!(enteredAt > 0)) return String(totalMs);
  return String(Math.max(0, totalMs - (Date.now() - enteredAt)));
}

/** 宝箱实体下发体（官服 seq27950 逐字段同形：Cj50050102，boxMonsterId=Boss tId）。 */
function bossBoxMsg(id: string, bossId: string, x: number, y: number) {
  return {
    id, tId: 'Cj50050102', x, y, dir: 0, moveSpeed: 0, lv: 0, death: 0, canRelive: 0,
    curHp: '0', maxHp: '0', reliveTime: 0, monsterName: '宝箱', group: '3', belongTo: '',
    buffs: [], canSeenPlayerIds: [], points: [], boxMonsterId: bossId,
    curEnergy: 0, maxEnergy: 0, currMp: 0, maxMp: 0,
  };
}

/**
 * 323 状态位翻转（官服实测时序，batch31 §5 + parse7）：
 *  · 未击杀：firstKill=0, free=1（若该 boss 不在玩家首杀/免费名单；已首杀过的玩家见下）；
 *  · 已击杀未开箱：firstKill=1, free=1；
 *  · 开箱后：firstKill=跨重进首次通关时=2、否则=1，free=0；324 领首杀后该 boss firstKill=2,free=0。
 * 玩家侧已领首杀账本（p.fubenClaim.claimed / firstKillDoneDay）在 fuben_room 的 resolveBossInfo323 计算。
 */
function bossInfo323(ctx: Ctx, mapId: string, p: PlayerRecord): Array<{ bossId: string; firstKill: number; free: number; freeEveryDay: number }> {
  const bosses = bossListOf(mapId);
  const claim = (p.fubenClaim ?? {}) as { claimed?: Record<string, true>; firstKillDoneDay?: Record<string, string> };
  const pid = String(p.id ?? '');
  const today = new Date().toISOString().slice(0, 10);
  const boxes = boxesOfScene(ctx);
  const openedBoss = new Set<string>();
  let firstKillPaidBoss: string | null = null;
  for (const b of boxes.values()) if (b.opened) openedBoss.add(b.bossId);
  for (const bid of bosses) if (claim.firstKillDoneDay?.[bid] === today) { firstKillPaidBoss = bid; break; }
  // 当日已领首杀的 boss 集合（重进同图仍可推出 firstKill=2，见 324 台账 firstKillDoneDay）。
  const doneToday = new Set(bosses.filter((bid) => claim.firstKillDoneDay?.[bid] === today));
  // 本图已死 boss 集合（一次遍历建表，避免每 boss 全表扫描）。
  const deadBoss = new Set<string>();
  for (const m of ctx.monsters.values()) if (m.dead) deadBoss.add(String(m.tId ?? ''));
  // batch47：行构造抽到 shared/fuben/bossinfo323.ts（fuben_room 的 324 也要推同一份状态）；
  // paid 三闸（claimed / 当日 firstKillDoneDay / firstKillPaidBoss 兜底）口径与原实现逐字一致。
  const paidBoss = new Set<string>();
  for (const bossId of bosses) {
    const killKey = pid + '|' + bossId;
    if (!!claim.claimed?.[killKey] || doneToday.has(bossId) || firstKillPaidBoss === bossId) paidBoss.add(bossId);
  }
  return buildBossInfo323({ bosses, dead: deadBoss, opened: openedBoss, paid: paidBoss });
}

/**
 * batch48：开箱即结算首杀奖励。
 *
 * 官服证据（prison1215）：323 只在「开箱 542」后推（free 1→0），首杀奖励入口在
 * FubenDropsDlg 的「领取」按钮（C2S_324，str1=mapId/str2=bossId），客户端没有本地翻转，
 * 只有服务端推 323 firstKill>1 才会灭红点。私服用户「全杀全开」但从未点过 324
 * （v01 日志全程无 C2S_324），所以「!」一直亮。这里把「开该 boss 的箱」视为结算点：
 * 自动发 firstDrops 并写 firstKillPaid/DoneDay，随后 pushBossInfo323 推 firstKill=2。
 * 324 仍保留（幂等：firstKillPaid 已置位时只回 ack+323，不重复发奖）。
 */
function grantFirstKillRows(ctx: Ctx, p: PlayerRecord, rows: Array<{ tempId: string; count: number }>): void {
  let touched = false;
  for (const row of rows) {
    const tempId = String(row.tempId ?? '').trim();
    const count = Math.max(1, Math.floor(Number(row.count) || 0));
    if (!tempId) continue;
    switch (grantKindOf(tempId)) {
      case 'exp': applyExp(p, count); break;
      case 'money': p.money += scaleGoldMoney(count); touched = true; break;
      case 'gold': p.gold += scaleGold(count); touched = true; break;
      case 'item':
        addItemToBag(ctx, tempId, count);
        break;
      case 'huan':
      case 'rep':
      case 'contrib':
      case 'wallet':
        grantFwItem(ctx, tempId, count);
        break;
      default:
        ctx.log('GRANT FIRSTKILL DROP ' + (p.name ?? '-') + ' item=' + tempId + ' n=' + count);
        break;
    }
  }
  if (touched) pushWalletAll(ctx, p, 0);
}

/** 返回 true 表示本次真的发了首杀奖励（首次）；false = 已领过/配表缺失，不重复发。 */
function autoClaimBossFirstKill(ctx: Ctx, p: PlayerRecord, bossId: string): boolean {
  const r = fcClaimFirstClear((p.fubenClaim ?? {}) as never, String(p.id ?? ''), bossId);
  if (!r.ok) return false;
  const next = r.state as unknown as { firstKillPaid?: Record<string, true>; firstKillDoneDay?: Record<string, string> };
  next.firstKillPaid ??= {};
  next.firstKillDoneDay ??= {};
  next.firstKillPaid[bossId] = true;
  next.firstKillDoneDay[bossId] = new Date().toISOString().slice(0, 10);
  p.fubenClaim = next as PlayerRecord['fubenClaim'];
  grantFirstKillRows(ctx, p, r.rows);
  ctx.log('FUBEN FIRSTKILL AUTO map=' + String(p.mapId ?? '') + ' boss=' + bossId + ' drops=' + r.rows.length);
  return true;
}

function pushBossInfo323(ctx: Ctx, mapId: string, uuid: number): void {
  const p = ctx.player;
  ctx.send(323, { mapId, bossInfo: p ? bossInfo323(ctx, mapId, p) : bossListOf(mapId).map((id) => ({ bossId: id, firstKill: 0, free: 1, freeEveryDay: 0 })) }, 0, uuid);
}
/** batch45：S2C_321 bossInfo 仅列本图 FubenConfig.boss 成员，过滤走廊/秘境小怪。 */
function bossInfoFromScene(ctx: Ctx, mapId: string) {
  const bossIds = bossListOf(mapId);
  const bossSet = new Set(bossIds);
  const monsters = bossSet.size > 0
    ? [...ctx.monsters.values()].filter((m) => bossSet.has(m.tId))
    : [...ctx.monsters.values()];
  return monsters.map((m) => monsterMsg(m, false, m.dead ? 1 : 0));
}

function pushBossInfo(ctx: Ctx, mapId: string): void {
  const list = bossInfoFromScene(ctx, mapId);
  if (!list.length) return;
  ctx.send(321, { bossInfo: list, leftime: copyLeftimeMs(ctx, mapId), boxCount: unopenedBoxCount(ctx) }, 0, 0);
  ctx.log('COPY MAP MONSTER BOSSDEAD ' + mapId + ' n=' + list.length
    + ' dead=' + list.filter((m) => Number(m.death) === 1).length + ' box=' + unopenedBoxCount(ctx));
}

/**
 * 第 19X 轮（P0）：刷怪完成后补推 S2C_321。
 *
 * 触发条件：本连接请求过 321 且当时场景里还没有实体（`ctx.bossInfoPending === mapId`）。
 * 补推一次即清标记（`spawnForMap` 一次进图会触发 2~3 次，不能重复刷帧）。
 * 返回是否真的补推了 —— 便于单测/日志断言。
 */
function resyncBossInfoIfPending(ctx: Ctx, mapId: string): boolean {
  if (ctx.bossInfoPending !== String(mapId)) return false;
  const list = bossInfoFromScene(ctx, mapId);
  if (!list.some((m) => Number(m.death) === 0)) return false;
  ctx.send(321, { bossInfo: list, leftime: copyLeftimeMs(ctx, mapId), boxCount: unopenedBoxCount(ctx) }, 0, 0);
  ctx.bossInfoPending = undefined;
  ctx.log('COPY MAP MONSTER RESYNC ' + String(mapId) + ' n=' + list.length);
  return true;
}

/** 第 266 轮：这张图是否走 AOI 环形刷怪（只有配了怪表的野外图）。 */
function aoiEnabledFor(mapId: string): boolean {
  // 第 272 轮：官方点位库覆盖的图不再走 AOI 环（那是临时补丁，会刷在玩家脸上）
  if (OFFICIAL_POINTS[mapId]?.length) return false;
  // r292：官方实例刷怪表覆盖的图同样走真点位（AOI 环会用合成 id 顶掉官服实例）
  if (OFFICIAL_SPAWNS.instances[mapId]?.length) return false;
  if (!(SPAWNS[mapId]?.length)) return false;
  if (isCopyMap(mapId) || isActFuBen(mapId)) return false;
  if (mapId === PLOT_MAP) return false;
  if (glSceneOfMap(mapId) || isMoTaMap(mapId)) return false;
  // r318 Stage 2b：帮派 BOSS 图必须走自己那唯一的 Boss 点位，被 AOI 环清掉就变「进图无怪」。
  if (gbRowOfMap(mapId)) return false;
  return true;
}

/** 玩家身边一环的随机落点（逻辑格）。 */
function aoiRingPos(ctx: Ctx): { x: number; y: number } {
  const ang = Math.random() * Math.PI * 2;
  const rad = AOI_RING_MIN + Math.random() * (AOI_RING_MAX - AOI_RING_MIN);
  let x = Math.round(ctx.px + Math.cos(ang) * rad);
  let y = Math.round(ctx.py + Math.sin(ang) * rad);
  if (x === ctx.px && y === ctx.py) x += 1;
  if (x < 1) x = 1;
  if (y < 1) y = 1;
  return { x, y };
}

/**
 * r313（Stage 3b）：托管运行中的击杀战报 —— 官方 406(type=15) + 407 逐刀下发。
 * 官服实录 `19:04:04@Mb1003025@10010,13;10002,1;F02000009,1` 的形状是
 *   时间 @ 怪物 tId @ 收益串，收益串第一项固定 `10010,{经验}`（ItemData.10010 = 经验），
 *   随后是 `10002,{绑金}` 与每件掉落 `{tempId},{count}`。
 * 全部数字取自本次击杀的真实结算（expGain / rollDrops），不补零不编造。
 *
 * r315：累计与 `logtj` 的计算搬到 `tuoguanstate.gjNoteKill/gjStatsBody`（与 404 结算同源），
 * 这里只负责「拼 406 文案 → 记账 → 下发 406/407」；`state≠1` 时既不记账也不喷帧。
 */
function tuoguanKillReport(ctx: Ctx, tId: string, expGain: number, money: number, items: { tempId: string; count: number }[]): void {
  const p = ctx.player;
  if (!ctx.tuoGuanOn || !p) return;
  const now = Date.now();
  const gains: string[] = [`10010,${Math.max(0, expGain)}`];
  if (money > 0) gains.push(`10002,${money}`);
  for (const it of items) gains.push(`${it.tempId},${it.count}`);
  try {
    const lg = ssGuaJiLog(15, [tId, gains.join(';')], now);
    const rec = gjNoteKill(p, { now, type: lg.type, log: lg.log, money, exp: expGain, items });
    if (!rec) return;
    ctx.send(406, lg, 0, 0);
    ctx.send(407, ssGuaJiStatistics(gjStatsBody(rec.run, now)), 0, 0);
    if (rec.droppedLoot) ctx.log('TUOGUAN loot full, dropped=' + rec.droppedLoot + ' (cap 60)');
  } catch (e) {
    ctx.log('TUOGUAN 406/407 skip: ' + (e instanceof Error ? e.message : String(e)));
  }
}

function fubenRewards(mapId: string): { exp: number; money: number; rewards: { tId: string; count: number }[] } {
  try {
    // r349 Batch 11C P6：模块在 modules/combat_scene/（root → modules/<域>/ = 两层），相对路径必须 ../../../data
    // （AGENTS §2.10：'../data' 是 root 口径，下沉两层后要再加两级）。原路径解析到不存在的
    // server/src/modules/data/ 或空 server/src/data/ ⇒ 永远走兜底 50/200/I0050001x3（11A s5 ⑧c）。
    const raw = JSON.parse(readFileSync(new URL('../../../data/fuben.json', import.meta.url).pathname, 'utf8'));
    const row = raw?.[mapId];
    if (row) return { exp: Number(row.exp ?? 0), money: Number(row.money ?? 0), rewards: Array.isArray(row.rewards) ? row.rewards : [] };
  } catch { /* 表缺失时走兜底 */ }
  return { exp: 50, money: 200, rewards: [{ tId: 'I0050001', count: 3 }] };
}

/**
 * batch51：副本通关判定 —— 有配置 Boss 的图以「全部配置 Boss 已死」为准，不再要求小怪全灭。
 *
 * 现场（v01 2026-12-16 03:54–04:01 UTC，f1012 监狱）：
 *   · batch20Z 起每张副本额外刷 56 只小怪（`COPY MOBS f1012 n=56`），用户按副本目标杀完 4 只 Boss、
 *     开完 4 箱后 `COPY MAP MONSTER BOSSDEAD f1012 n=4 dead=4`，但 maybeFubenClear 的「全场景怪全死」
 *     判定仍被存活小怪拦着 ⇒ 日志无 `FUBEN CLEAR`、无 S2C_202、`fubenClears.f1012` 不 +1，
 *     任务 TM1003034「监狱：首领」(F_CopyMapSucc f1012,1) 一直 0/1；退出走 C2S_214 只推 349/340
 *     不计通关（同日志 04:00:57 `FUBEN LEAVE`）。
 *   客户端口径：`client-hot/FubenView.ts` 的 updateBossDieInfo 用 `bossInfo.every(t => t.death==1)`
 *   切「通关后退出提示」，通关语义是 Boss 全死而非小怪全死（S2C_321 的 bossInfo 也只含 FubenConfig.boss）。
 *   无 Boss 配置的图保留旧的「全场景怪全死」兜底；有配置 Boss 的图必须每个 Boss 都真实死亡，
 *   Boss 未刷出时条件不成立（不假通关）。
 */
function fubenClearConditionMet(mapId: string, mons: Map<string, { tId?: string; dead?: boolean }>): boolean {
  const bosses = bossListOf(mapId);
  if (bosses.length > 0) {
    return bosses.every((bid) => {
      for (const m of mons.values()) if (String(m.tId ?? '') === bid && m.dead) return true;
      return false;
    });
  }
  for (const m of mons.values()) if (!m.dead) return false;
  return true;
}

function maybeFubenClear(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(p.mapId ?? '');
  const teamMap = fwIsTeamMap(mapId);
  // 第 140 轮：大秘境（isBigMiJingMap）也走同一套通关结算；r321 Stage 2 纳入团本（fwIsTeamMap）。
  if (!isCopyMap(mapId) && !isActFuBen(mapId) && !teamMap) return;
  const sc = ctx.scene;
  const mons = sc ? sc.monsters : ctx.monsters;
  if (!fubenClearConditionMet(mapId, mons as unknown as Map<string, { tId?: string; dead?: boolean }>)) return;

  // r321 Stage 2：同场景全员独立结算（sc.clearedBy 严格幂等防重复领取，掉线队友不卡死其余人）。
  const peers = sc ? ([...liveCtxs].filter((q) => !!q.player && q.scene === sc)) : [ctx];
  const fubenCfg = fubenRowOf(mapId);
  let settledAny = false;

  for (const qc of peers) {
    const qp = qc.player;
    if (!qp || String(qp.mapId ?? '') !== mapId) continue;
    const pid = String(qp.id);
    if (qc.fubenCleared || (sc && sc.clearedBy.has(pid))) continue;

    qc.fubenCleared = true;
    if (sc) sc.clearedBy.add(pid);
    settledAny = true;

    // 第269轮：副本通关次数台账（任务条件 F_CopyMapSucc 的真实数据源，按 mapId 计数）。
    if (!qp.fubenClears) qp.fubenClears = {};
    qp.fubenClears[mapId] = (qp.fubenClears[mapId] ?? 0) + 1;
    // 第208轮：半周年 F_CopyMapSucc 台账（真实首通），新可领任务补推 1889。
    for (const rid of hytOnCopy(qp)) {
      const body = hytRow(qp, rid);
      if (body) qc.push(1889, body, 0, 0);
    }
    // 第209轮：回归活动 F_CopyMapSuccType / F_CopyMapSucc（mainType 2=英雄副本、4=大秘境）。
    pushHgReady(qc, hgOnCopy(qp, mapId, fubenCfg?.mainType ?? 0, Date.now()), Date.now());

    if (teamMap) {
      const day = fwDay();
      const st = (qp.fubenSettle ??= {});
      const fresh = String(st[mapId] ?? '') !== day;
      const items: Record<string, unknown>[] = [];
      const granted: string[] = [];
      if (fresh) {
        for (const it of fwRewardItems(mapId)) {
          if (grantFwItem(qc, it.tempId, it.count)) {
            granted.push(it.tempId + 'x' + it.count);
            items.push({ tempId: it.tempId, count: it.count, uuid: `fb-${mapId}-${it.tempId}`, isBind: 1, itemLv: 1 });
          }
        }
        st[mapId] = day;
      }
      refreshStateTasks(qc, 'fuben-clear');
      qc.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
      const settle = fwSettlePayload(mapId, true, fresh);
      qc.send(318, settle, 0, 0);
      qc.log(`TEAM FUBEN CLEAR ${mapId} fresh=${fresh ? 1 : 0} items=${granted.join(',')} clears=${qp.fubenClears[mapId]}`);
      {
        const cs = fpCopyMapSettle(mapId, true);
        if (cs.ok && cs.body) qc.push(728, cs.body, 0, 0);
      }
      continue;
    }

    const bigMj = isBigMiJingMap(mapId);
    const enterAt = qc.fubenEnterAt || ctx.fubenEnterAt || 0;
    const clearSecs = enterAt ? Math.round((Date.now() - enterAt) / 1000) : 0;
    const ceng = Number(qc.dmjCeng ?? ctx.dmjCeng ?? 1) || 1;
    // 大秘境：层数取自进图时记的 dmjCeng（房间 ceng 或单人 1），击杀数落成成就进度
    if (bigMj) dmjAddClear(qp, mapId, ceng, clearSecs, 0);
    const cfg = fubenRewards(mapId);
    const items: Record<string, unknown>[] = [];

    const r = applyExp(qp, cfg.exp);
    qp.money += scaleGoldMoney(cfg.money);
    qc.send(11, {
      id: qp.id,
      attrs: attrsOf(r, { money: qp.money, gold: qp.gold, equipLv: equipLvOf(qp), stren: strenBonus(qp.strengLvs) }),
    }, 0, 0);
    // r369 Batch 19E：升级血蓝上限同步（ctx + 存档同源，见 core/progress.ts applyLevelCaps）。
    if (r.leveled) applyLevelCaps(qc, qp, r);

    for (const rw of cfg.rewards) {
      if (!addItemToBag(qc, rw.tId, rw.count)) continue;
      items.push({ tempId: rw.tId, count: rw.count, uuid: `fb-${mapId}-${rw.tId}`, isBind: 1, itemLv: 1 });
    }
    items.push({ tempId: '10001', count: cfg.money, uuid: `fb-money-${Date.now()}`, isBind: 1, itemLv: 1 });

    qc.log(`FUBEN CLEAR ${mapId} exp=${cfg.exp} money=${cfg.money} items=${cfg.rewards.map((x) => `${x.tId}x${x.count}`).join(',')} time=${clearSecs}s clears=${qp.fubenClears[mapId]}`);
    // 第269轮：通关后立刻刷一次 state 类任务（F_CopyMapSucc 这类进度要即时可见）。
    refreshStateTasks(qc, 'fuben-clear');
    qc.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
    // 第 189 轮 Batch-A5：通关后的 213 分配汇总（AllocationRewardsResp）——无赢家时构造器返回 no-data，整帧不发。
    {
      const av = fpAllocView(fbAllocStateFresh(fbAllocBattleKey(qc, qp)), mapId, fbPlayerOf);
      const rw = fpAllocationRewards(av, fbPlayerOf, true);
      if (rw.ok && rw.body) {
        qc.push(213, rw.body, 0, 0);
        qc.log("FUBEN ALLOC 213 " + mapId + " rows=" + av.items.length + " winner=" + av.items.filter((x) => x.winner.value !== "").length);
      }
    }
    // 第 189 轮 Batch-A7：952 幻境通关结算（(type,ceng) 必须命中 HuanjingPassRewardData 真实行，否则客户端 previewList 崩）
    {
      const hceng = Number(qc.hjCeng ?? 0) >= 1 ? Number(qc.hjCeng) : hjFloorOf(mapId);
      const hrow = hjRows().find((x) => x.mapId === mapId && x.ceng === hceng) ?? null;
      const st952 = a7HjSettleRowPayload(hrow, true, false);
      if (st952.ok) {
        qc.push(952, st952.body, 0, 0);
        // batch26j TC-025：通关写档最高层（941 one/three/five 的真源）；胜利才推进，失败不降层。
        if (hrow && st952.body?.intValue3 === 1) {
          const hp = (qp.huanjingPass ??= {}) as Record<string, number>;
          const key = String(hrow.type);
          const cur = Number(hp[key] ?? 0) || 0;
          if (hceng > cur) { hp[key] = hceng; qc.log('HJ PASS ' + qp.name + ' type=' + key + ' ceng=' + hceng); }
        }
      } else qc.log('A7 952 skip map=' + mapId + ' ceng=' + hceng + ' ' + st952.reason);
    }
    // 第 140 轮：大秘境结算三连 —— 800 通关信息（MjPassInfo）/ 799 奖励待领（HeroDWLootList）/
    // 806 击杀进度末帧（取场景级 dmjKills）。客户端 FubenMJPassInfoDlg、FubenReward1Dlg 分别监听 800/799。
    if (bigMj) {
      const kills = sc?.dmjKills ?? qc.dmjKills ?? { boss: 0, mob: 0 };
      qc.push(800, dmjPassPayload(qp, { mapId, ceng, timeMs: clearSecs * 1000, deaths: 0, isChallenge: 0 }), 0, 0);
      qc.push(799, dmjLootPayload(qp, cfg.rewards), 0, 0);
      qc.push(806, dmjKillPayload(kills.boss, kills.mob), 0, 0);
      qc.log('DAMIJING CLEAR ' + mapId + ' ceng=' + ceng + ' kills=' + kills.boss + '/' + kills.mob + ' time=' + clearSecs + 's');
    }
  }
  if (settledAny) world.save();
}


// ── P5-4 S6：战斗场景域从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/**
 * 第 229 轮（P7 / R4 本服化）：本服 1v1 的逐帧战斗载荷（S2C_637 CombatLogList）。
 * 客户端 netFun[S2C_637] = initCombatLit(body) 然后立刻 onQuickChallenge() 发 C2S_638，
 * 而 635 的 netFun onTZSuccess 会打开 ArenaBattleView 并 playBattle —— playBattle 读的是
 * 此前 initCombatLit 写下的 CombatList，为空就 closeDlg。所以 637 必须先于 635 下发。
 * 胜方用 pvpPreviewWin（与 resolveDuel 同规则），保证播放出的胜负与 638 结算一致。
 * 逐帧数值是本地设计值·非官方还原（血线按 statsOf 的 maxHp 线性下降）；
 * 未命中存档的对手（机器人陪练）按 lv 合成快照。
 */
function pvpCombatPreview(p: PlayerRecord, targetId: string): Record<string, unknown> {
  const def = targetId ? world.byId(targetId) : undefined;
  const self = { id: String(p.id), name: String(p.name ?? ''), lv: Number(p.lv ?? 1), vocation: Number(p.vocation ?? 1) };
  const other = def ? { id: String(def.id), name: String(def.name ?? ''), lv: Number(def.lv ?? 1), vocation: Number(def.vocation ?? 1) } : null;
  const win = pvpPreviewWin(self, other);
  const log = {
    id: 'pvp-preview-' + self.id,
    res: win ? 1 : 2,
    playerInfo: [self],
    playerInfotarget: [other ?? { id: 'pvp-robot', name: '竞技场陪练', lv: 5, vocation: 1 }],
  };
  return clCombatLogListOf(log, { resolve: (id: string) => world.byId(id) });
}

/**
 * 组装一条 S2C_17 用的 MonsterMsg。
 * 第 19X 轮：新增 `deathOverride` —— S2C_321 的「副本目标」列表要把已死的 boss 也带上并标 death=1
 * （客户端 `updateBossDieInfo` 用 `every(death==1)` 判通关横幅、`renderItem` 用 `e.death` 置灰）。
 * 不传时与旧行为逐字一致（恒 0）。
 */
function monsterMsg(m: MonsterState, officialMap = false, deathOverride?: number) {
  return {
    id: m.id,
    tId: m.tId,
    x: m.x,
    y: m.y,
    dir: 4,
    // 第 266 轮：原来是写死的 100 ⇒ 客户端 net_speed=1px/s，怪走一格要 60s，实际表现为「瞬移/滑行」。
    // r301：官方实例图按官服实测 25（MonsterData.moveSpeed 0.25×100，官服 17 帧 32/32 样本全 25）。
    moveSpeed: officialMap ? MONSTER_SPEED_WIRE_OFFICIAL : MONSTER_SPEED_WIRE,
    lv: m.lv,
    death: deathOverride === undefined ? 0 : deathOverride,
    // r309 官服 S2C_17 逐字段实测（20261124-s1 全部 32 个 monsterMsg 样本）：
    //   canRelive=1（不是 0）、group='3'、reliveTime=0、maxMp=maxHp、currMp=0、curEnergy=maxEnergy=0。
    //   我方此前 canRelive=0/group=''/maxMp=0 三处与官服不同；energy 官服本身就是 0（MonsterData.energy 列
    //   在官方表里也是空值），所以「能量待接表」这条其实是伪缺口，按实测写 0 即可。
    canRelive: 1,
    curHp: String(m.hp),
    maxHp: String(m.maxHp),
    reliveTime: 0,
    monsterName: '',
    group: '3',
    belongTo: '',
    buffs: [],
    canSeenPlayerIds: [],
    points: [],
    curEnergy: 0,
    maxEnergy: 0,
    currMp: 0,
    maxMp: Number(m.maxHp),
  };
}

/** 第 163 轮：210（界面/飞行传送）与 211（踩点传送）共用。MapTransferData 以 (mapId,id) 为键，
 *  换图效果只能靠 S2C_201 推（两个号都没有 resp 类型，ctx.send(210/211) 会 encode 失败）。 */
function doTransfer(ctx: Ctx, msgId: number, mapIdRaw: unknown, transferIdRaw: unknown, bossIdRaw: unknown, uuid: number): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(mapIdRaw ?? '');
  const transferId = String(transferIdRaw ?? '');
  const bossId = String(bossIdRaw ?? '');
  if (!transferId) {
    // r383 Batch 20B（P0）：**悬赏 boss「前往」= 空 transferId + bossId**，不是坏包。
    //   客户端证据 client-hot/XiYouBossDlg.ts：点击「前往」→ `MapManager.sendMapFly("", monsterConfig.id)`
    //     → `sendMsg(C2S_210, {currMapId, transferId: e || "", bossId: t || ""})`。
    //   官方抓包 6 个会话 **0 帧 C2S_210**（没人点过），所以没有回包形状可抄 ⇒ 只能按客户端代码语义实现，
    //   与客户端 CmdUtils 的「monster」命令同一口径：用 MonsterData.mapId + referPoints 定位。
    //   v01 日志 `/tmp/v01-0112.log`：17:02:48 起 15 次 `TRANSFER 210 skip empty transferId boss=Xy1003101`，
    //   客户端每次都被吞掉、面板停在同一格（用户看到的「点前往没反应」）。
    const boss = bossId ? getMonster(bossId) : undefined;
    if (!boss || !boss.mapId) {
      ctx.log(`TRANSFER ${msgId} skip empty transferId map=${mapId} boss=${bossId} (no MonsterData.mapId)`);
      return ctx.ack(msgId, uuid);
    }
    const bmap = getMap(boss.mapId);
    if (!bmap) {
      ctx.log(`TRANSFER ${msgId} boss map missing ${boss.mapId} boss=${bossId}`);
      return ctx.ack(msgId, uuid);
    }
    // referPoints 是官方参考点（Xy1003101 → m1003 136,49），与 instance/点位表同源；缺列时退回图出生点。
    const bx = Number(boss.referX) > 0 ? Number(boss.referX) : Number(bmap.x);
    const by = Number(boss.referY) > 0 ? Number(boss.referY) : Number(bmap.y);
    if (String(p.mapId) === boss.mapId && Number(p.mapX) === bx && Number(p.mapY) === by) {
      ctx.log(`TRANSFER ${msgId} skip already at boss ${bossId} ${bx},${by}`);
      return ctx.ack(msgId, uuid);
    }
    ctx.log(`TRANSFER ${msgId} bounty-boss ${bossId} ${mapId} -> ${boss.mapId} ${bx},${by}`);
    enterMapAt(ctx, boss.mapId, bx, by, uuid);
    return ctx.ack(msgId, uuid);
  }
  const row = getTransfer(mapId, transferId);
  if (!row) {
    // r321 Stage 0：世界地图 MapWorldDlg.sendMapFly 直接传 transferId=目标 mapId。
    // 仅放行 C2S_210 且目标在 MapConfig 存在并属于常规公共图（special=2，禁止直传副本/公会Boss/活动受限图）。
    const direct = msgId === 210 ? getMap(transferId) : undefined;
    const isPublicTarget = !!direct && direct.special === 2
      && !isDungeonMap(direct.id) && !isActFuBen(direct.id) && !fwIsTeamMap(direct.id) && !gbRowOfMap(direct.id);
    if (!isPublicTarget) {
      ctx.log(`TRANSFER ${msgId} unknown map=${mapId} id=${transferId}`);
      return ctx.ack(msgId, uuid);
    }
    if (String(p.mapId) === direct.id && Number(p.mapX) === direct.x && Number(p.mapY) === direct.y) {
      ctx.log(`TRANSFER ${msgId} skip already at ${direct.id} ${direct.x},${direct.y}`);
      return ctx.ack(msgId, uuid);
    }
    ctx.log(`TRANSFER ${msgId} world ${mapId} -> ${direct.id} ${direct.x},${direct.y}${bossId ? ' boss=' + bossId : ''}`);
    enterMapAt(ctx, direct.id, direct.x, direct.y, uuid);
    return ctx.ack(msgId, uuid);
  }
  const target = getMap(row.targetId);
  if (!target) {
    ctx.log(`TRANSFER ${msgId} target map missing ${row.targetId}`);
    return ctx.ack(msgId, uuid);
  }
  if (bossId && !getMonster(bossId)) ctx.log(`TRANSFER ${msgId} unknown bossId=${bossId} (仅记录，不建房间)`);
  // 防回环：已在目标格上就不要再发 201，否则 PlayerControl 每步都会重复触发
  if (String(p.mapId) === row.targetId && Number(p.mapX) === row.targetX && Number(p.mapY) === row.targetY) {
    ctx.log(`TRANSFER ${msgId} skip already at ${row.targetId} ${row.targetX},${row.targetY}`);
    return ctx.ack(msgId, uuid);
  }
  ctx.log(`TRANSFER ${msgId} ${mapId}#${transferId} -> ${row.targetId} ${row.targetX},${row.targetY}${bossId ? ' boss=' + bossId : ''}`);
  enterMapAt(ctx, row.targetId, row.targetX, row.targetY, uuid);
  ctx.ack(msgId, uuid);
}

/*** 第 263 轮：采集完成落在传送门上时召唤 TBC 首领（S2C_17）。幂等按 tId 扫 ctx.monsters
 * （键是实例 id，不是 tId），坐标与重生秒数见 server/src/tbcgate.ts 头注释（本地设计值）。 */
function gateSummon(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(p.mapId ?? '');
  const sp = gateSpawn(mapId);
  if (!sp) {
    ctx.log('GATE SUMMON skip(not-gate-map) ' + mapId);
    return;
  }
  if ([...ctx.monsters.values()].some((m) => String(m.tId) === sp.tId)) {
    ctx.log('GATE SUMMON skip(dup) ' + mapId + ' ' + sp.tId);
    return;
  }
  const def = getMonster(sp.tId);
  if (!def) {
    ctx.log('GATE SUMMON skip(no MonsterData) ' + sp.tId);
    return;
  }
  const id = sp.tId + '-g0';
  const m: MonsterState = sceneMonster({
    id, tId: sp.tId, lv: def.lv, hp: def.maxHp, maxHp: def.maxHp,
    x: sp.x, y: sp.y, dead: false, respawnSec: sp.respawnSec,
    homeX: sp.x, homeY: sp.y,
  });
  ctx.monsters.set(id, m);
  ctx.send(17, { monsterMsgList: [monsterMsg(m)] }, 0, 0);
  ctx.log('GATE SUMMON ' + mapId + ' ' + sp.tId + '@' + sp.x + ',' + sp.y + ' hp=' + def.maxHp + ' def=' + id);
}

/** 同一个战场场景里的其它连接（AOI 广播用；不含触发者自己）。 */
function bfScenePeers(mapId: string, except?: Ctx): Ctx[] {
  const key = String(mapId ?? "");
  const out: Ctx[] = [];
  for (const c of liveCtxs) {
    if (c === except) continue;
    const p = c.player;
    if (!p) continue;
    if (bfSceneKeyOf(p) !== key) continue;
    out.push(c);
  }
  return out;
}

/** 幻境战场采集钩子（C2S_13/14 写入新坐标后调用）：走到宝箱/矿石节点 2 格内即采集（每节点 60 秒冷却），
 * 命中则推进当日任务进度并补推 2092（单条任务，客户端 updateTaskData 按 id 覆盖）、
 * 2102（能量）、2100（节点刷新，MapShowDlg 的采集物消失/倒计时重来）。 */
function hjHarvestTick(ctx: Ctx, reqMapId = ''): void {
  const p = ctx.player;
  if (!p) return;
  // 场景图以「请求里的 mapId」为准（C2S_13/14 的载荷带 mapId），其次取登记的场景标记；
  // 不用 p.mapId：客户端在幻境战场里走动时服务端并未做真实换图（fhjzc* 不在 MapConfig）。
  const mapId = hjIsSceneMap(reqMapId) ? reqMapId : hjPlayerMap(p);
  if (!hjIsSceneMap(mapId)) return;
  const hs = hjHarvest(p, Date.now(), mapId);
  if (!hs.ok) return;
  const one = hjTaskOnePayload(p, String(hs.taskId ?? ''));
  for (const c of ctxsOfPlayer(p.id)) {
    if (one) c.push(2092, one, 0, 0);
    c.push(2102, hjPowerPayload(p), 0, 0);
  }
  for (const c of [...liveCtxs]) {
    if (c === ctx || !c.player || hjPlayerMap(c.player) !== mapId) continue;
    c.push(2100, hjPosPayload(mapId), 0, 0);
  }
  ctx.log('HJZC harvest ' + p.name + ' ' + String(hs.tid) + ' ' + String(hs.cond) + '=' + String(hs.count));
}

/** 客户端 PlotMainUI.showFightDialogue2 只认这三条（其它 PoltConstantData 行由客户端本地 showFightDialogue 渲染，
 *  服务端推了也会被 switch 静默丢弃）⇒ 血线只推这三条，避免往链路上灌无效帧。 */
const PLOT_CLIENT_DIALOGUES = new Set(['10009', '10010', '10011']);

/** 第 260 轮：剧情战斗血线对白。prev = 上次推到的血线（1=满血），cur = 本次实时血量比。
 *  用严格不等式（cur <= blood < prev）保证「同一血线只推一次」，不需要额外的去重表。 */
function plotPushOnHp(ctx: Ctx, p: PlayerRecord, cur: number): void {
  const prev = Number(ctx.plotRate ?? 1);
  const rate = Math.max(0, Math.min(1, Number.isFinite(cur) ? cur : 1));
  if (!(rate < prev)) return;
  const ids = plotCrossed(prev, rate).filter((id) => PLOT_CLIENT_DIALOGUES.has(id));
  ctx.plotRate = rate;
  // 1395 只有热更表有 resp 类型（proto/hot/gamepb.proto），旧表 encodePush 会抛错再被吞。
  //   台账照常推进（血线语义与表无关）。
  for (const id of ids) {
    ctx.push(1395, { str: id }, 0, 0);
    ctx.log('PLOT 1395 ' + id + ' hpRate=' + rate.toFixed(3) + ' map=' + String(p.mapId ?? ''));
  }
}

const handlers: Record<number, Handler> = {
  336: (_d, ctx, uuid) => {
    const n = Number(ctx.player?.fubenDeaths ?? 0) || 0;
    ctx.send(336, { it: n }, 0, uuid);
    ctx.log("FUBEN SELF DEAD n=" + n);
  },
  // 189 一键亲交：C2S_339 IntMsg{it: verNum} —— HOT 才有 req；OLD 两表 resp 均为 null。
  // 客户端按钮只在 337 列表非空时可点；点完自己回灌 326/337/338，这里只负责发奖 + ack。
  1834: (_d, ctx, uuid) => {
    ctx.send(1834, wbListPayload(), 0, uuid);
    ctx.log("WORLDBOSS 1834 list");
  },
  // 1835 IdMsg{str:首领 key 或怪 id} -> TrialFieldInfo（难度/排行/伤害/奖励状态）
  1835: (d, ctx, uuid) => {
    const p = ctx.player;
    const key = String(d?.str ?? '').trim();
    if (!p) {
      ctx.send(1835, { bossId: "SL_BS1000001", isOpen: 0, time: "0", rank: 0, range: "100%", maxHurt: 0, maxHurtRange: "0.0000", awardStatus: [], nandu: 1, challengeNum: 0, buyNum: 0, listValue: [] }, 0, uuid);
      return;
    }
    const body = wbInfoPayload(p, key, world.allPlayers());
    ctx.send(1835, body, 0, uuid);
    ctx.log("WORLDBOSS 1835 " + p.name + " boss=" + body.bossId + " nandu=" + body.nandu + " rank=" + body.rank + " hurt=" + body.maxHurt);
  },
  // 1836 -> 无 resp：挑战本周开放的首领（空 ack；成功后补推 1844 战果与 1833 红点）
  1836: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1836, -1, uuid);
    const row = wbOpenRow();
    const r = wbChallenge(p, row.id, countItem(p, wbTicketId()));
    if (!r.ok) {
      ackCode(ctx, 1836, -1, uuid);
      ctx.log("WORLDBOSS 1836 fail " + p.name + " " + r.reason);
      return;
    }
    if (r.useTicket) consumeItems(p, [{ tempId: wbTicketId(), count: 1 }]);
    if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ackCode(ctx, 1836, 0, uuid);
    ctx.push(1844, { intValue: r.hurt, strValue: String(r.hurt) });
    ctx.push(1833, wbRedPayload(p));
    world.save();
    ctx.log("WORLDBOSS 1836 " + p.name + " boss=" + r.monsterId + " stage=" + r.stage + " hurt=" + r.hurt + " clear=" + (r.cleared ? 1 : 0) + " award=" + r.awards.length);
  },
  // 1837 IdMsg{str:怪 id} -> Partners：助战队伍（人数取 worldBossRoleNum[难度]）
  1837: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1837, { players: [] }, 0, uuid);
    ctx.send(1837, wbTeamPayload(p, String(d?.str ?? ''), false), 0, uuid);
  },
  // 1838 -> Partners：助战候选列表（客户端 code=0 后刷新助战面板）
  1838: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1838, { players: [] }, 0, uuid);
    ctx.send(1838, wbTeamPayload(p, "", true), 0, uuid);
    ctx.log("WORLDBOSS 1838 partner " + p.name);
  },
  // 1832 -> TrialFieldChallengeLog：我的挑战日志
  1832: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1832, { singleLog: [] }, 0, uuid);
    const body = wbLogPayload(p);
    ctx.send(1832, body, 0, uuid);
    ctx.log("WORLDBOSS 1832 log " + p.name + " n=" + body.singleLog.length);
  },
  // 1833 -> Int3Msg 红点三元组（客户端只负责刷新，服务端推 S2C_1833）
  1831: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1831, { rankType: 1, myRank: 0, DreamRankPlayer: [], bossId: "", sllyRank: "0", sllyNanDu: "1", sllyHurt: "0" }, 0, uuid);
      return;
    }
    const body = wbRankPayload(p, world.allPlayers(), String(d?.str ?? ''));
    ctx.send(1831, body, 0, uuid);
    ctx.log("WORLDBOSS 1831 rank " + p.name + " my=" + body.myRank + " n=" + body.DreamRankPlayer.length);
  },
  // 1842 IntMsg{it:步数} -> 无 resp：买挑战次数（扣 costItem）
  1842: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1842, -1, uuid);
    const step = Math.max(1, Math.floor(Number(d?.it ?? 1) || 1));
    const q = wbBuyCost(p, step);
    if (!q.ok) {
      ackCode(ctx, 1842, -1, uuid);
      ctx.log("WORLDBOSS 1842 fail " + p.name + " " + q.reason);
      return;
    }
    const virtual = q.item === "10004" || q.item === "10003";
    if (virtual) {
      if (p.gold < q.cost) {
        ackCode(ctx, 1842, -1, uuid);
        ctx.log("WORLDBOSS 1842 poor " + p.name + " need=" + q.cost + " gold=" + p.gold);
        return;
      }
      p.gold -= q.cost;
      addDiamondSpent(p, q.cost);
    } else if (!consumeItems(p, [{ tempId: q.item, count: q.cost }])) {
      ackCode(ctx, 1842, -1, uuid);
      ctx.log("WORLDBOSS 1842 noitem " + p.name + " need=" + q.cost + " " + q.item);
      return;
    }
    wbBuyApply(p, step);
    ackCode(ctx, 1842, 0, uuid);
    pushGoldAll(ctx, p, uuid);
    world.save();
    ctx.log("WORLDBOSS 1842 buy " + p.name + " step=" + step + " cost=" + q.cost);
  },

  // 1782 -> Int4StrMsg：TBC 世界 Boss 面板（HP 百分比 / 状态 / 剩余次数）
  1782: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1782, { intValue: 100, intValue2: 0, intValue3: 5, intValue4: 0, strValue: "Hd_tbc00002" }, 0, uuid);
      return;
    }
    const body = sjInfoPayload(p);
    ctx.send(1782, body, 0, uuid);
    ctx.log("SJBOSS 1782 " + p.name + " hp=" + body.intValue + "% state=" + body.intValue4 + " left=" + body.intValue3);
  },
  // 1784 -> ArenaRankInfo：世界 Boss 伤害排行
  1784: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1784, { arenaRankPlayer: [], myRank: 0, myScore: 0, maxRank: 0 }, 0, uuid);
      return;
    }
    const body = sjRankPayload(p, world.allPlayers());
    ctx.send(1784, body, 0, uuid);
    ctx.log("SJBOSS 1784 rank " + p.name + " my=" + body.myRank + " score=" + body.myScore);
  },
  // 1787 IntMsg{it:3} -> MzTeam：参加世界 Boss（扣入场名额 + 对共享血量造成伤害）
  1787: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1787, -1, uuid);
    const r = sjJoin(p);
    if (!r.ok) {
      ackCode(ctx, 1787, -1, uuid);
      ctx.log("SJBOSS 1787 fail " + p.name + " " + r.reason);
      return;
    }
    if (r.ticketUsed) consumeItems(p, [{ tempId: r.ticketUsed[0], count: r.ticketUsed[1] }]);
    if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ctx.send(1787, { playerInfo: r.players, leaderId: p.id, time: "300", mzId: "sb-" + p.id }, 0, uuid);
    world.save();
    ctx.log("SJBOSS 1787 join " + p.name + " it=" + Number(d?.it ?? 0) + " hurt=" + r.hurt + " map=" + r.mapId);
  },
  // 1783 进世界 Boss 影分身（batch26i TC-023）：LikeDaoYingMapManager.getEnterFuBenMsgId 的 worldboss 支，
  // FubenRoomDlg.btn3 sendMsgCallBack 只判 code。与 1787 共用 sjJoin（扣名额+门票+伤害），
  // 成功后推 1782（1783 的 S2C 监听即 initData→拉 1782 刷红点），joinMaxNum 已满回 -1 不扣。
  1783: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1783, -1, uuid);
    const r = sjJoin(p);
    if (!r.ok) {
      ackCode(ctx, 1783, -1, uuid);
      ctx.log('SJBOSS 1783 fail ' + p.name + ' ' + r.reason);
      return;
    }
    if (r.ticketUsed) consumeItems(p, [{ tempId: r.ticketUsed[0], count: r.ticketUsed[1] }]);
    if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    world.save();
    ctx.ack(1783, uuid);
    ctx.send(1782, sjInfoPayload(p), 0, 0);
    ctx.log('SJBOSS 1783 join ' + p.name + ' hurt=' + r.hurt + ' map=' + r.mapId);
  },
  // 1793 -> IntStrMsgList：世界 Boss 商店（strValue=giftId、intValue=剩余可买）
  1793: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1793, { list: [] }, 0, uuid);
    const body = sjGiftPayload(p);
    ctx.send(1793, body, 0, uuid);
    ctx.log("SJBOSS 1793 shop " + p.name + " n=" + body.list.length);
  },
  // 1794 IdMsg{str:giftId} -> 无 resp：买礼包（客户端收到后重发 1793）
  1794: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1794, -1, uuid);
    const r = sjGiftBuy(p, String(d?.str ?? ''));
    if (r.ok) {
      if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1794, r.ok ? 0 : -1, uuid);
    ctx.log("SJBOSS 1794 gift " + p.name + " gift=" + r.giftId + " price=" + r.price + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },

  // ---- 世界 Boss / 年兽伙伴钩子（LikeDaoYing 1788/1789/1790 + tbceve 1500）第 153 轮 ----
  // 四个号在 OLD 表 req/resp 全无（纯 HOT-only）：OLD 统一回 -1 空帧，避免 encodeResp 找不到类型。
  // 1788 世界 Boss 加伙伴：Int2StrMsg{strValue:伙伴 id, intValue:3, intValue2:方案} -> MzTeam
  1141: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1141, { robotTask: [] }, 0, uuid);
      return;
    }
    ctx.send(1141, bfTaskPayload(p), 0, uuid);
    ctx.log("BATTLEFRONT 1141 " + p.name);
  },
  // 1143 IdMsg{str:任务 id} -> IdMsg：领任务奖励（status 必须为 2 才可领；成功后补推 1142 status=3）
  1143: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    if (!p) {
      ctx.send(1143, { str: id }, -1, uuid);
      return;
    }
    const r = bfClaimTask(p, id);
    if (!r.ok) {
      ctx.send(1143, { str: id }, -1, uuid);
      ctx.log("BATTLEFRONT 1143 fail " + p.name + " id=" + id);
      return;
    }
    if (r.awards && r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ctx.send(1143, { str: id }, 0, uuid);
    ctx.push(1142, { id, status: 3, list: [] }, 0, 0);
    world.save();
    ctx.log("BATTLEFRONT 1143 " + p.name + " id=" + id + " awards=" + (r.awards ? r.awards.length : 0));
  },
  // 1146 -> BattlefrontInfo：大厅信息（currJunXian 必须是 junXianCfgData 行 id）
  1146: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1146, { currJunXian: "junxian_lb", honorValue: 0, match: 0, weekHonor: 0, score: 0, lastWeekHonor: 0 }, 0, uuid);
      return;
    }
    const body = bfInfoPayload(p);
    ctx.send(1146, body, 0, uuid);
    ctx.log("BATTLEFRONT 1146 " + p.name + " junxian=" + String(body.currJunXian) + " honor=" + String(body.honorValue) + " match=" + String(body.match));
  },
  // 1147 BattlefrontTeam -> 无 resp：设置出战伙伴（客户端靠 S2C_1147 关报名弹窗并发 SIGN_UP）
  1147: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1147, -1, uuid);
    const list = Array.isArray(d?.partnerIds) ? d.partnerIds : [];
    bfSetTeam(p, list);
    world.save();
    ackCode(ctx, 1147, 0, uuid);
    ctx.push(1147, bfTeamPayload(p), 0, 0);
    ctx.log("BATTLEFRONT 1147 " + p.name + " partners=" + JSON.stringify(list));
  },
  // 1148 -> BattlefrontPartners：出战伙伴候选（players[0] 是自己，其余是佣兵；skillPrograms 与 players 同长同序）
  1148: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1148, { players: [], skillPrograms: [] }, 0, uuid);
      return;
    }
    ctx.send(1148, bfPartnersPayload(p), 0, uuid);
  },
  // 1149 不注册 handler（batch26j TC-024）：client-hot-486 全量扫描无 C2S_1149 发送点、
  // 无 S2C_1149 监听点（仅 MessageProto 枚举 + respProtoMap 登记 BattlefrontTeam），是死帧。
  // 1147（BattlefrontTeam 写入）仍在上面，队伍状态经 1147 回包 + 1148 候选名单同步，不经 1149。
  // 1151 JoinRoom -> IdsMsg：战场准备（strs = 已准备玩家 id；全员准备即结算并推 1152/1162/1160/1145）
  1151: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1151, -1, uuid);
    const roomId = String(d?.roomId ?? "");
    const r = bfReady(p, roomId);
    if (!r.ok) {
      ackCode(ctx, 1151, -1, uuid);
      ctx.log("BATTLEFRONT 1151 fail " + p.name + " room=" + roomId);
      return;
    }
    ctx.send(1151, { strs: r.ready }, 0, uuid);
    ctx.log("BATTLEFRONT 1151 " + p.name + " ready=" + r.ready.join(",") + " all=" + (r.allReady ? 1 : 0));
    if (!r.allReady) return;
    const ids = bfSignedIds();
    let top = "";
    for (let i = 0; i < ids.length; i++) {
      const c = ctxsOfPlayer(ids[i])[0];
      if (!c || !c.player) continue;
      const win = i === 0;
      const s = bfSettleOne(c.player, win);
      if (win) top = ids[i];
      c.push(1152, bfLogPayload(c.player), 0, 0);
      // 第 103 轮：结算同时下发战场内结算单 S2C_1157（BattlefieldSA），客户端弹 BattlefrontRiZhiInfoDlg
      c.push(1157, bfSceneSa(c.player, win), 0, 0);
      c.push(1162, bfHonorPayload(s.honor), 0, 0);
      c.push(1160, bfKillFlagPayload(top, 1), 0, 0);
      c.push(1145, bfStatePayload(), 0, 0);
      // 第 189 轮 Batch-A7：1144 阵营提示（type 1 红 / 2 蓝；本服无 CollectData 据点台账，type 3/4 一律不推）
      const nt = a7BfNoticePayload(win ? 1 : 2, '', 0);
      if (nt.ok) c.push(1144, nt.body, 0, 0);
      else c.log('A7 1144 skip ' + nt.reason);
      // 第 189 轮 Batch-A7：1158 it=3 静默收匹配窗（it=1/2 需 matchState.closeAt，暂无只读 accessor）
      const me158 = a7BfMatchEndPayload(3);
      if (me158.ok) c.push(1158, me158.body, 0, 0);
      c.log("BATTLEFRONT settle " + c.player.name + " win=" + (win ? 1 : 0) + " honor=+" + s.honor + " score=" + s.points);
    }
    bfCloseMatch();
    world.save();
  },
  // 1152 -> BattlefrontLog：战报（logInfoList 至少 1 条，空 repeated 不落键会让客户端读到 undefined）
  1152: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1152, { logInfoList: [] }, 0, uuid);
      return;
    }
    ctx.send(1152, bfLogPayload(p), 0, uuid);
  },
  // 1153 -> BattlefrontRankInfo：战场榜（rankPlayerInfo >= 3 条，plane 必须是可 replace 的字符串）
  1153: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1153, { rankPlayerInfo: [], myRank: 0, myScore: 0, myRankPercent: "0", plane: "1" }, 0, uuid);
      return;
    }
    const body = bfRankPayload(p);
    ctx.send(1153, body, 0, uuid);
    ctx.log("BATTLEFRONT 1153 " + p.name + " rank=" + String(body.myRank) + " score=" + String(body.myScore));
  },
  // 1154 -> 无 resp：取消报名（空 ack + 推 1154 code0 让大厅恢复报名按钮，并推 1146 刷新 match 标记）
  1154: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.push(1154, null, -1, uuid);
      return;
    }
    const r = bfCancel(p);
    world.save();
    ctx.push(1154, null, 0, uuid);
    ctx.push(1146, bfInfoPayload(p), 0, 0);
    ctx.log("BATTLEFRONT 1154 " + p.name + " cancelled=" + (r.cancelled ? 1 : 0));
  },
  // 1161 -> 无 resp：报名（空 ack + 推 1146；两人以上报名即开房，向所有报名者推 1150 匹配成功）
  1161: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.push(1161, null, -1, uuid);
      return;
    }
    const r = bfSign(p, String(d?.mapId ?? ""));
    world.save();
    ctx.push(1161, null, 0, uuid);
    ctx.push(1146, bfInfoPayload(p), 0, 0);
    if (r.started) {
      // 每个报名者的每个活连接各推一份匹配成功；按 connId 去重，且把请求本体 ctx 放进目标集合 ——
      // 验收在同一 world 上反复跑时会留下同一玩家的多条连接，重复推会让客户端连弹两次匹配框。
      const sent = new Set<number>();
      const targets: Ctx[] = [ctx];
      for (const id of bfSignedIds()) targets.push(...ctxsOfPlayer(id));
      for (const c of targets) {
        if (!c.player || sent.has(c.connId)) continue;
        sent.add(c.connId);
        c.push(1150, bfMatchPayload(c.player), 0, 0);
      }
    }
    ctx.log("BATTLEFRONT 1161 " + p.name + " signed started=" + (r.started ? 1 : 0));
  },
  // 1191 -> JunXianReq：军衔详情（currJunXian/maxJunXian 都是 junXianCfgData 行 id；endTime 是毫秒时间戳）
  1191: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1191, { playerInfo: null, currJunXian: "junxian_lb", currKillCount: 0, currRank: "", sqKillCount: 0, sqJunXian: "junxian_lb", totalKillCount: 0, maxJunXian: "junxian_lb", buluoOrLianmeng: 1, endTime: Date.now() + 86400000 }, 0, uuid);
      return;
    }
    ctx.send(1191, bfJunXianPayload(p), 0, uuid);
  },
  // 1192 -> Int2StrMsg：军衔升变（strValue = 新军衔行 id、intValue = 升/平/降 0/1/2、intValue2 = 阵营 1 联盟 0 部落）
  1192: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1192, { strValue: "junxian_lb", intValue: 1, intValue2: 1 }, 0, uuid);
      return;
    }
    ctx.send(1192, bfJunXianRewardPayload(p), 0, uuid);
    ctx.log("BATTLEFRONT 1192 " + p.name);
  },
  // 1193 IdMsg{str:玩家 id} -> AccPlayerInfo：查看玩家（军衔弹窗点自己头像）
  1155: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1155, { battlefieldInfoList: [] }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1155, bfBattleDataPayload(sc, p), 0, uuid);
    ctx.log("BFSCENE 1155 " + p.name + " map=" + sc.mapId);
  },
  // 1156 强据点 + 双方资源（无 req → BattlefieldStrongholdInfo，leftime 是剩余秒数字符串）
  1156: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1156, { redFarm: 0, blueFarm: 0, logging: 0, smithy: 0, mine: 0, score: { it1: 0, it2: 0 }, leftime: "0" }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1156, bfStrongholdPayload(sc), 0, uuid);
    ctx.log("BFSCENE 1156 " + p.name + " holds=" + sc.holds.join(",") + " score=" + sc.scoreRed + "/" + sc.scoreBlue);
  },
  // 1159 场景位置（无 req → BattlefieldPosInfo）：进场注册 + 回全场位置 + 向同场景其它连接广播自己进场
  1159: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1159, { battlefieldPosInfoList: [] }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1159, bfPosPayload(sc, p), 0, uuid);
    const self = sc.actors.get(p.id);
    if (self) {
      for (const c of bfScenePeers(sc.mapId, ctx)) c.push(1159, { battlefieldPosInfoList: [bfPosEntry(sc, self)] }, 0, 0);
    }
    ctx.log("BFSCENE 1159 " + p.name + " map=" + sc.mapId + " actors=" + sc.actors.size);
  },
  // 1163 移动（MoveReq → MoveReq）：记录坐标并广播给同场景其它连接（客户端对 id==selfId 的推送直接 return）
  1163: (d, ctx, uuid) => {
    const p = ctx.player;
    const body = d && typeof d === "object" ? (d as Record<string, unknown>) : null;
    if (!p) {
      ctx.send(1163, { id: "", mapId: "", points: [] }, 0, uuid);
      return;
    }
    const r = bfSceneMove(p, body);
    // 第 103 轮：bfSceneMove 写的是存档坐标（mapX/mapY），连接坐标要同步，不然 1426 与 1427 会不一致。
    ctx.px = Number(p.mapX ?? ctx.px);
    ctx.py = Number(p.mapY ?? ctx.py);
    ctx.send(1163, r.body, 0, uuid);
    const sceneMapId = String(r.body.mapId ?? bfSceneKeyOf(p));
    for (const c of bfScenePeers(sceneMapId, ctx)) c.push(1163, r.body, 0, 0);
    ctx.log("BFSCENE 1163 " + p.name + " pts=" + ((r.body.points as unknown[]) ?? []).length);
  },
  // ==== 第 104 轮：幻境战场 HJZC（fhjzc10001–10003 的据点 / 采集 / 队伍 / 战场能量）====
  // 客户端调用点见 server/src/hjzc.ts 顶部；三条硬约束：
  // ① 2100 只发 CollectData 里存在的 Cj* 节点（MonsterData 没有 Hjzc* 行，发 boss 会让 MapShowDlg 的
  //    getData(MonsterData,tid).quality 取空崩），据点用 Cj50050105 段、矿石 503 段、宝箱 501 段；
  // ② 2101 的 leftime/boxRefTime/jyRefTime/oreRefTime 与 2099 的 time 都是剩余秒数（客户端 startTimer 直接吃）；
  // ③ 2091 的 status=2 表示「已达标」（HuiJinBattleManager.dealMsg_2091 用它点亮 taskRed）。
  // 2091 任务进度（无 req → RobotAccepttask{robotTask[{id,status,list[{it1,it2}]}]}）
  401: (_d, ctx, uuid) => {
    const tabType = Number((_d as { it?: number } | undefined)?.it ?? 0);
    const pts = tabType === 1 ? loadTbcBossPoints() : loadBossPoints();
    const list = pts.map((b) => ({ strValue: b.id, intValue: 0, intValue2: 0, intValue3: 1 }));
    ctx.send(401, { list, type: tabType }, 0, uuid);
    // 第 189 轮 Batch-A3：S2C_405 稀有精英刷新（Int2StrMsg）。客户端 BossManager.refreshBoss
    // 按 strValue=MonsterPointData.id 更新存活状态（intValue 0=存活）、intValue2 是**秒**（自己 ×1000）。
    // 服务端没有 BOSS 重生计时器，就按面板同一份事实（全部存活、剩余 0 秒）逐点同步一帧；
    // 只在 it=0 的那次请求发（客户端初始化会连发 it=0 / it=1 两次，避免重复 16 帧）。
    if (tabType === 0) {
      for (const b of loadBossPoints()) ctx.send(405, ssBossRefresh(b.id, true, 0), 0, 0);
    }
    ctx.log(`BOSS PANEL type=${tabType} n=${list.length}`);
  },
  // 217 跨服经验加成提示（无请求体 → Int2Str2Msg，HOT-only）
  // 客户端 MainMiniMap.btnexpkf：默认区读 intValue/strValue，TBC 区读 intValue2/strValue2；
  // strValue<=0 → 显示「无加成」，否则把两个数格式化成「加成 xx%」。strValue 必须是字符串数字。
  // 350 副本「再次挑战」按钮的刷新帧（第 20D 轮补）。
  //   客户端证据：client-hot/FubenView.ts 点按钮时发 C2S_350（空体），
  //   收到 S2C_350 后调用 changeTiaozhanBtn() 复位按钮；proto/hot/msgmap.json 的 req/resp 都没有 350，
  //   所以只能回 ack 空体帧（不能 ctx.send，没类型可编码）。旧行为：未注册 ⇒ 一帧不回 ⇒ 按钮永远不复位。
  350: (_d, ctx, uuid) => {
    ackCode(ctx, 350, 0, uuid);
  },
  321: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? ctx.player?.mapId ?? '');
    // 第 19X 轮（P0）：**死掉的 boss 也要进列表**，并把 death 置 1。
    //   旧实现 `.filter((m) => !m.dead)` 把已死的剔掉 —— 客户端 `updateBossDieInfo` 用
    //   `bossInfo.every(death==1)` 判「通关横幅」，剔掉后列表长度会缩、`every` 永远不成立；
    //   `renderItem` 也是按行读 `e.death` 决定置灰（die 节点 active=1==e.death）。
    //   官方表里「副本目标」是 FubenConfig.boss 的固定条目集合，击杀只改状态、不删行。
    //   19T §2 已证：客户端只认 S2C_321 的 bossInfo，S2C_323(MapBossInfo) 只喂 bossInfoData 首杀红点。
    let list = bossInfoFromScene(ctx, mapId);
    const hasSceneBoss = list.length > 0;
    if (!list.length) {
      // 客户端进副本后立刻要 321，但刷怪是 1.5 s 后才做 → 没实例时按配置预演一份。
      // 19T 实证：旧兜底只查 SPAWNS，而 spawns.json 只有 f1001/f1002 两个 f 键 ⇒ f1012 这类图
      //   产出 0 行 ⇒ 早退把**整帧丢弃** ⇒ 客户端 bossList 永远 0 行（「副本目标」栏空）。
      //   兜底顺序：spawns.json → 副本 boss 配置（FubenConfig.boss + 官方点位/旧兜底坐标）。
      //   id 用与 spawnForMap 完全相同的规则（dungeonMonsterId），刷怪后真实体同 id ⇒ 客户端原地更新。
      list = dungeonBossInfoPreview(mapId);
    }
    if (list.length === 0) { ctx.log(`321 skip: ${mapId} 没有刷怪配置`); return; }
    ctx.send(321, { bossInfo: list, leftime: copyLeftimeMs(ctx, mapId), boxCount: list.length && !hasSceneBoss ? bossListOf(mapId).length : unopenedBoxCount(ctx) }, 0, uuid);
    // 场景里此刻还没有实体 ⇒ 记一笔，spawnForMap 刷出真怪后补推真实 321（客户端 sendMsg 无回调，
    // 服务端只能自己记）。已有实体时这一帧就是真值，清掉待补标记。
    ctx.bossInfoPending = hasSceneBoss ? undefined : mapId;
    ctx.log(`COPY MAP MONSTER ${mapId} n=${list.length} dead=${list.filter((m) => Number(m.death) === 1).length}`);
  },
  // 7 / 23 / 182：没有配对响应类型，仅记录（客户端发了不等回包）
  404: (_d, ctx, uuid) => {
    const p = ctx.player;
    const now = Date.now();
    const run = gjRunOf(p, now);
    const body = guaJiInfoBody(ctx, run, now);
    if (run.state === 1) {
      // 官方打开面板时会补一条「开始托管」日志（type=1，文案只有时间一个占位）。
      ctx.send(406, ssGuaJiLog(1, []), 0, 0);
      ctx.send(407, ssGuaJiStatistics(gjStatsBody(run, now)), 0, 0);
    }
    // 本连接已经拿到过面板 ⇒ 取消 enterRole 后那次主动推，避免「请求回包 + 主动推」双帧。
    ctx.guaJiInfoServed = true;
    clearGuaJiInfo(ctx);
    const replyDelay = Number(process.env.GUAJI_REPLY_DELAY_MS ?? 0) || 0;
    if (replyDelay > 0) setTimeout(() => ctx.send(404, body, 0, uuid), replyDelay);
    else ctx.send(404, body, 0, uuid);
    ctx.log(`TUOGUAN 404 status=${run.state} logs=${(run.logs ?? []).length} loot=${Object.keys(run.loot ?? {}).length} left=${gjLeftMs(run, now)}`);
  },
  // 第 172 轮：424 的 dayHyd / weekHyd / dayIndex / weekIndex 改由活跃度台账（server/src/springdaily.ts）
  // 推导——客户端只认 424 的 index 判「已领」，若仍恒 0 则 425 发过的档位无法回显、可被无限重复领取。
  631: (_d, ctx, uuid) => {
    ctx.send(631, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, uuid);
    // 第 290 轮：与官服一致，631 之后主动补推 640/643（uuid 用 0，别吃掉 631 自己的回调 uuid）。
    if (ctx.player) {
      ctx.push(640, arenaStatusFor(ctx.player.id, true), 0, 0);
      ctx.push(643, shengyaFor(ctx.player.id), 0, 0);
    }
  },
  // ---- 第 72 轮：竞技场实时 PvP 长尾（632-643）----
  // client-hot 闭环：ArenaFightDlg C2S_635{str1:对手id} 挑战 -> netFun[S2C_635] onTZSuccess 开战斗界面；
  // ArenaBattleView.finish 发 C2S_638{str:huifangId} -> 双端收 S2C_638 FightResult（ArenaResultDlg）；
  // ArenaRiZhiDlg 发 C2S_636 取 S2C_636 ChallengeLog、C2S_642 回放触发 S2C_637 CombatLogList；
  // ArenaManager 监听 S2C_640 ArenaRankStatus / S2C_643 ArenaShengYaStatus。
  //  GAP（修复前）：632/634/635/636/637/638/640/643 无 handler，blankResp 编码 0 字节被
  //  GENERIC 兜底 skip 不发，客户端 sendMsgCallBack 一直转圈，且无任何跨连接对战结算。
  //  纯逻辑见 server/src/arenapvp.ts；OLD/默认路径逐字节不变（HOT 追加字段靠 coerce 静默丢）。
  // 632 ArenaRankInfo：报名/刷新榜单（ArenaSignUpDlg.onRefreshView 要求 >=3 行）。
  632: (_d, ctx, uuid) => {
    ctx.send(632, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, uuid);
    // 第 290 轮（Slice 5）：官服实测 C2S_631 → 服务端主动推 640(60B)+643(233B) 再回 631；
    //   客户端从不发 640/643，挑战次数/报名态/生涯页全靠这两帧。以前只在 639/641 成功后补推。
    if (ctx.player) {
      ctx.push(640, arenaStatusFor(ctx.player.id, true), 0, 0);
      ctx.push(643, shengyaFor(ctx.player.id), 0, 0);
    }
  },
  // 第 290 轮（Slice 5）：633 报名（ArenaSignUpDlg 报名按钮）。
  //   客户端 ArenaSignUpDlg 报名走 sendMsgCallBack(C2S_633,null,cb)，回调里只做 toast + 632/631 刷新，
  //   **服务端必须回 code=0 的空帧**（不回包 uuid 回调永远转圈），且 isBaoMing 的唯一写入口是 S2C_640
  //   ⇒ 报名成功后补推 640（arenaStatusFor 读签名态）。修复前 server/src 全文 633 零出现，1v1 报名死锁。
  633: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 633, -1, uuid); return; }
    const st = pvpSignUp(p.id);
    // r354 Batch 13E（P7 ⑤）：报名态落盘（重启后 isBaoMing 不再回到 -1）。
    pvpStore(p);
    world.save();
    ctx.send(640, arenaStatusFor(p.id, true), 0, 0);
    ctx.send(643, shengyaFor(p.id), 0, 0);
    ackCode(ctx, 633, 0, uuid);
    ctx.log('ARENA 633 signup player=' + p.id + ' ok=' + String(st));
  },
  // 645 / 973 IntStrMsg{intValue:方案, strValue:伙伴id}：普通/跨服两条路的技能方案选择。
  // 两者都只回 code + 推 199（技能标签）/1300（魔能标签）给本玩家所有连接（带 Arena scene=6）。
  645: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 645, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = asProgram(p.id, id, idx, 0);
    ackCode(ctx, 645, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      // 199/1300 都有响应类型（Int2StrMsg），send(uuid=0) 与 push 出帧字节一致；
      // 用 send 让 coverage 的 <var>.send(<id>) 扫描能计入这两个 S2C 下发号。
      c.send(199, asUsedPayload(id, idx), 0, 0);
      c.send(1300, asUsedPayload(id, idx), 0, 0);
    }
    ctx.log("ARENASIGNUP 645 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  973: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 973, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = asProgram(p.id, id, idx, 1);
    ackCode(ctx, 973, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      // 199/1300 都有响应类型（Int2StrMsg），send(uuid=0) 与 push 出帧字节一致；
      // 用 send 让 coverage 的 <var>.send(<id>) 扫描能计入这两个 S2C 下发号。
      c.send(199, asUsedPayload(id, idx), 0, 0);
      c.send(1300, asUsedPayload(id, idx), 0, 0);
    }
    ctx.log("ARENASIGNUP 973 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 963 Int3Str3Msg{strValue/strValue2/strValue3=三人id, intValue/intValue2/intValue3=各人方案}:
  // 跨服三人报名：校验三人互异且都在佣兵表、方案 1..9，成功后推 S2C_962 刷榜。
  963: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 963, -1, uuid); return; }
    const entries = [
      { id: String(d?.strValue ?? ""), program: Number(d?.intValue ?? 0) },
      { id: String(d?.strValue2 ?? ""), program: Number(d?.intValue2 ?? 0) },
      { id: String(d?.strValue3 ?? ""), program: Number(d?.intValue3 ?? 0) },
    ];
    const ok = asSignUp(p.id, 1, entries);
    ackCode(ctx, 963, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      c.push(962, arenaRankBody(c, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, 0);
      // 报名态变化必须立刻同步 970：跨服面板的 button_challenge 依赖 isBaoMing/baomingCount，
      // 停在旧值会让玩家反复被弹回报名面板或报「未满 3 人」。
      c.send(970, acStatusPayload(p.id, true), 0, 0);
    }
    ctx.log("ARENASIGNUP 963 " + p.name + " ids=" + entries.map((e) => e.id).join(',') + " ok=" + ok);
  },
  1145: (_d, ctx, uuid) => {
    const body = bfStatePayload();
    ctx.send(1145, body, 0, uuid);
    ctx.log("MAINUI 1145 bf phase=" + String(body.phase) + " left=" + String(body.leftTime));
  },
  410: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 410, -1, uuid);
    const body = tgPayload(p);
    ctx.send(410, body, 0, uuid);
    // 官服 C2S_410 后同步推未完成托管加时间任务 S2C_411（1/2/5/6）
    for (const r of tgRows()) {
      const tb = tgTaskBody(p, r);
      if (tb.status !== 3) ctx.push(411, tb, 0, 0);
    }
    ctx.log("TUOGUAN 410 tasks=" + body.robotTask.length + " claimable=" + body.robotTask.filter((t) => t.status === 2).length);
  },
  // 412 领取加时间档：先落档再回 IdMsg{str:id}（客户端 onUpdateTask 用 i.str 回定位并置 status=3），
  // 随后推 411 Accepttask 让 MainGuaJiBtnView 刷新单条。条件未满时只回 code=-1，不改状态。
  412: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 412, -1, uuid);
    const r = tgClaim(p, d?.str);
    if (!r.ok || !r.row) {
      ackCode(ctx, 412, -1, uuid);
      ctx.log("TUOGUAN 412 reject " + String(d?.str ?? "-") + " -> " + r.reason);
      return;
    }
    world.save();
    ctx.send(412, { str: r.row.id }, 0, uuid);
    ctx.push(411, tgTaskBody(p, r.row), 0, 0);
    ctx.log("TUOGUAN 412 claim " + p.name + " id=" + r.row.id + " +" + r.addMs + "ms total=" + String(p.tuoguan?.addMs ?? 0));
  },
  // 1771 一键助手列表：intValue 是状态码（客户端按 [1,3,4,6,5,2] 排序），strValue 是 ziDongRiChang 行 id。
  403: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 403, -1, uuid);
    const r = teApplySet(p, d);
    if (!r.ok) {
      ackCode(ctx, 403, -1, uuid);
      ctx.log("TUOGUAN 403 reject " + r.reason + " player=" + p.name);
      return;
    }
    p.tuoGuanSet = r.set;
    world.save();
    ctx.send(403, r.set, 0, uuid);
    ctx.log("TUOGUAN 403 save " + p.name + " map=" + r.set.mapId + " mons=" + r.set.monsterId.length + " jump=" + r.set.jumpBossId.length);
  },
  // 409 托管背包列表：只取 bag=7，空包回 {weidu:0, items:[]}（客户端只判 items.length，安全）。
  409: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 409, -1, uuid);
    const it = Math.trunc(Number(d?.it ?? 0)) || 0;
    const body = teBagItems(p, p, it);
    ctx.send(409, body, 0, uuid);
    ctx.log("TUOGUAN 409 bag it=" + it + " weidu=" + body.weidu + " n=" + body.items.length);
  },
  // 471 匕钻兑换：HOT req=Int2Msg{it1=tab,it2=数量}。
  // 两侧都没有 resp 类型，成功失败都只用 ackCode；客户端只判 code，余额靠 pushAttrs 刷新。
  471: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 471, -1, uuid);
    const r = teBZuanExchange(p, Number(d?.it1 ?? -1), Number(d?.it2 ?? 0));
    if (!r.ok) {
      ackCode(ctx, 471, -1, uuid);
      ctx.log("BZUAN 471 reject " + r.reason + " player=" + p.name + " tab=" + String(d?.it1 ?? "-") + " amt=" + String(d?.it2 ?? "-"));
      return;
    }
    p.money = r.state.money;
    p.gold = r.state.gold;
    p.wallets = r.state.wallets;
    world.save();
    for (const a of r.attrs) pushAttrs(ctx, p.id, [a], uuid);
    ackCode(ctx, 471, 0, uuid);
    ctx.log("BZUAN 471 ok " + p.name + " tab=" + r.tab + " " + r.from + "->" + r.to + " amt=" + r.amount + " fromLeft=" + r.fromLeft + " toLeft=" + r.toLeft + " collapsed=" + (r.collapsed ? 1 : 0));
  },
  // 472 点金：只做 tab0（免费优先、其次按 DianjinCostData 扣金币）。HOT resp=BindMoneyInfo 7 字段。
  // 广告分支（intValue=0 + adToken）服务端无签名链路校验 ⇒ 拒绝；tab2/tab3 依赖六个缺失的 ConstantData 键 ⇒ 不做。
  472: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 472, -1, uuid);
    const req = teDianJinReq(d);
    if (!req.ok) {
      ackCode(ctx, 472, -1, uuid);
      ctx.log("DIANJIN 472 reject " + req.reason + " player=" + p.name);
      return;
    }
    const dayKey = new Date().toISOString().slice(0, 10);
    const r = teDianJinFree(p, dayKey, teCostRows(), teConstantNum("DJFreeNum", 0), teConstantNum("DJMaxNum", 0), {
      daySpiritCount: 0,
      dayMoneyCount: 0,
    });
    if (!r.ok) {
      ackCode(ctx, 472, -1, uuid);
      ctx.log("DIANJIN 472 reject " + r.reason + " player=" + p.name + " free=" + r.freeUsed + " paid=" + r.paidUsed);
      return;
    }
    p.money = r.state.money;
    p.gold = r.state.gold;
    p.dianjin = r.state.dianjin;
    // r318 Stage 2a：TH009（点石成金 5 次）—— 只在真扣费成功路径推进，拒绝路径不记。
    dailyPush(ctx, 'dianjin');
    world.save();
    const m = r.bindMoneyInfo;
    ctx.send(472, m, 0, uuid);
    pushWalletAll(ctx, p, uuid);
    // 第 191 轮：480 点金面板顶部金币数（客户端 DianJinDlg.updateTotalJB 读 playerData.dianJinMin），
    // 真实来源就是 p.gold（ATT 10003）；两侧都有 IntMsg resp，不需要 isHot 守卫。
    ctx.push(480, { it: p.gold }, 0, 0);
    ctx.log("DIANJIN 472 " + (r.free ? "free" : "paid") + " " + p.name + " count=" + r.count + " cost=" + r.cost + " level=" + r.level + " freeUsed=" + r.freeUsed + " paidUsed=" + r.paidUsed);
  },
  // batch62：一键开启宝箱（英雄副本 345 / 团本 729；无请求体、无响应类型 → 只回 code）。
  // 证据等级：无官服帧，按 client-hot/FubenBoxDlg.ts 与 TeamFubenBoxDlg.ts 判定语义实现。
  345: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 345, -1, uuid);
    oneClickOpenBoxes(ctx, p, 345, uuid, fwIsTeamMap(String(p.mapId ?? '')) ? 1 : 0);
  },
  729: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 729, -1, uuid);
    oneClickOpenBoxes(ctx, p, 729, uuid, 1);
  },
  // 611 冒险领奖（IdMsg{str 任务配置 id} → IdMsg{str 同 id}）；客户端靠随后 S2C_612 刷新行状态。
  542: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 542, -1, uuid);
    const r = teClueEcho(d);
    if (!r.ok) {
      ackCode(ctx, 542, r.code, uuid);
      ctx.log("CLUE 542 reject " + r.reason + " player=" + p.name + " str=" + r.str);
      return;
    }
    ctx.send(542, { str: r.str }, 0, uuid);
    ctx.log("CLUE 542 echo " + p.name + " id=" + r.str + " known=" + (teClueKnown(r.str) ? 1 : 0));
    // batch33：542 第二义（宝箱）—— str 命中场景未开宝箱则走开箱结算（202+10+21+542+321+323）；
    // 任务口径为「541 通过 → 542 发奖」，此处以 542 为唯一发奖点，541 只回校验码（见 activity 541 条）。
    {
      const boxes = boxesOfScene(ctx);
      const box = boxes.get(r.str);
      if (box && !box.opened) {
        box.opened = true;
        // 掉落内容沿用现有 Boss 掉落表：优先发放 Boss 死时冻结的 roll 结果（与旧直掉同一掷骰，不改数值）；
        // 夹具/旧场景无冻结结果时回退 FubenBossConfig.drops 池（10002 按官服常见 80 计，仅兼容路径）。
        const itemRows = grantBoxContents(ctx, p, box);
        ctx.send(202, { items: itemRows.map((r2) => ({ tempId: r2.tempId, count: r2.count })), type: 0, curIndex: 0, monsterId: r.str, msg: [], playerMsg: [] }, 0, 0);
        pushWalletAll(ctx, p, uuid);
        ctx.send(21, { strs: [r.str] }, 0, 0);
        for (const q of sceneOthers(ctx, box.x, box.y)) q.send(21, { strs: [r.str] }, 0, 0);
        ctx.send(542, { str: r.str }, 0, uuid);
        ctx.log('BOSS BOX OPEN ' + r.str + ' boss=' + box.bossId + ' items=' + itemRows.map((x) => x.tempId + 'x' + x.count).join(',') + ' remaining=' + unopenedBoxCount(ctx));
        // batch48：开箱即结算该 boss 首杀（客户端红点只认 323.firstKill，见 helper 注释）。
        autoClaimBossFirstKill(ctx, p, box.bossId);
        pushBossInfo(ctx, String(p.mapId ?? ''));
        pushBossInfo323(ctx, String(p.mapId ?? ''), 0);
        world.save();
        return;
      }
    }
    // 第 263 轮：542 的第二义 —— CollectData 采集完成（CollectDlg → SkillControl.collectFinish 发来的 str=thingId）。
    //   只有「str 是传送门 id」才召唤首领；MT 线索对白（Cj50050272/3/4）与其它采集物一律只 echo（回归断言依赖这一条）。
    if (isGateCollect(r.str)) {
      ctx.log("GATE COLLECT " + r.str + " map=" + String(p.mapId ?? ""));
      gateSummon(ctx);
    }
  },
  // 962 ArenaRankInfo：跨服榜单刷新（ArenaSignUpDlg.onRefreshView 监听 632/962 同一回调）；
  // 该号只有响应类型（bodyless），直接回一份与 632 同构的榜单即可。
  962: (_d, ctx, uuid) => {
    ctx.send(962, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, uuid);
  },
  // ---- 第 127 轮：跨服三人竞技场 ArenaCrossServerView 族 961 / 964 / 965 / 966 / 968 / 969 / 972 + 推送 970 ----
  // 框架在 server/src/arenacross.ts；客户端逐条契约见该文件头注释。
  // 961 无包体：跨服榜首刷（>=3 行、每行 3 人），同时补推 970（报名/次数/奖励态）。
  961: (_d, ctx, uuid) => {
    const body = acRankPayload(ctx, liveCtxs);
    ctx.send(961, body, 0, uuid);
    const p = ctx.player;
    if (p) for (const c of ctxsOfPlayer(p.id)) c.send(970, acStatusPayload(p.id, true), 0, 0);
    ctx.log("ACROSS 961 " + String(p?.name ?? "?") + " myRank=" + String(body.myRank) + " rows=" + String((body.crossArenaRankPlayer as unknown[]).length));
  },
  // 964 Int2Msg{it1:0 初始化 / 1 刷新}：同一份榜单，刷新只换对手列表。
  964: (d, ctx, uuid) => {
    const body = acRankPayload(ctx, liveCtxs);
    ctx.send(964, body, 0, uuid);
    ctx.log("ACROSS 964 " + String(ctx.player?.name ?? "?") + " it1=" + String(d?.it1 ?? 0) + " zhanliSum=" + String(body.zhanliSum));
  },
  // 965 Str3Msg{accountId, serverId, ascriptSerId} -> CrossArenaRankInfo（语义=开战双方）：
  // group 1 我方 / group 2 对手，各恰 3 人；同时结算。
  // 帧序（第 229 轮 P7/R4 修正）：965 开战名单 -> 967 逐帧战斗载荷 -> 播放器播完由 onFinish 发
  // C2S_968{str:""} -> 968 handler 用 acTakePending 幂等回放同一场 -> 结算框。
  // **这里不主动推 968**：客户端 S2C_968 会立刻 showDlg(ArenaThreeResultDlg)，结算框会盖在
  // ArenaThreeBattleView 之上（第 229 轮复核 P1-1），并与 onFinish 的 968 请求叠加。
  965: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.strValue1 ?? "");
    const out = acBattleStartPayload(ctx, target, liveCtxs);
    ctx.send(965, out.body, 0, uuid);
    // 第 229 轮（P7 / R4 本服化）：补推 967 CombatLogList（逐帧战斗载荷）+ 970 状态刷新。
    if (p) {
      for (const c of ctxsOfPlayer(p.id)) {
        c.push(967, clCombatLogListOf(out.log, { resolve: (id: string) => world.byId(id) }), 0, 0);
        c.send(970, acStatusPayload(p.id, true), 0, 0);
      }
    }
    ctx.log("ACROSS 965 " + String(p?.name ?? "?") + " target=" + target + " log=" + out.log.id + " res=" + String(out.log.res) + " score=" + String(out.log.score));
  },
  // 966 无包体 -> CrossChallengeLog：最近 5 场倒序，每行 playerInfo/playerInfotarget 各 3 人。
  966: (_d, ctx, uuid) => {
    ctx.send(966, acLogPayload(String(ctx.player?.id ?? "")), 0, uuid);
    ctx.log("ACROSS 966 " + String(ctx.player?.name ?? "?"));
  },
  // 968 IdMsg{str}：str 非空且命中已存结算 -> 幂等回放该场；str 空（快速挑战）/未命中 -> 重新结算一场。
  968: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    // 第 229 轮：967 下发后，客户端播完战斗会发 C2S_968{str:""} 来要这一场的结果。
    // 直接走快速挑战会再结算一场（积分二次变动），所以先用 965/637 结算时记下的 pending 幂等回放；
    // 没有 pending（例如探针直接发 968{str:""}）才真结算一场，保留既有语义。
    const pend = p && !id ? acTakePending(p.id) : null;
    // 非空 id 只在自己的 logs 里找（byId 是全局表，越过它会看到别人的战报）；查不到就退最近一场，绝不新结算。
    const stored = pend ? acResultPayload(p.id, pend) : (p && id ? (acOwnResult(p.id, id) ?? acResultPayload(p.id)) : null);
    const body = stored ?? acQuickChallenge(ctx, liveCtxs);
    ctx.send(968, body, 0, uuid);
    if (p) for (const c of ctxsOfPlayer(p.id)) {
      c.send(970, acStatusPayload(p.id, true), 0, 0);
      c.push(961, acRankPayload(c, liveCtxs), 0, 0);
    }
    ctx.log("ACROSS 968 " + String(p?.name ?? "?") + " id=" + id + (stored ? " replay" : " quick") + " score=" + String(body.score));
  },
  // 969 IntMsg{it:count} 领取胜场里程碑奖励（回调式、无 resp 类型 -> 只回 code）。
  969: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 969, -1, uuid); return; }
    const count = Number(d?.it ?? 0);
    const r = acClaimReward(p.id, count);
    ackCode(ctx, 969, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      for (const e of acParseRewards(r.rewards)) {
        // 货币按既有口径：10002=money、10003/10004=gold；I 前缀走背包。
        // 11001 / 11004 这类数字 id 的货币道具没有建模（全库无对应入包通道），只在日志里留痕。
        if (e.id.startsWith("I")) addItemToBag(ctx, e.id, e.count);
        else if (e.id === "10002") { p.money += scaleGoldMoney(e.count); pushMoneyAll(ctx, p, uuid); }
        else if (e.id === "10003" || e.id === "10004") { p.gold += scaleGold(e.count); pushGoldAll(ctx, p, uuid); }
      }
      world.save();
      for (const c of ctxsOfPlayer(p.id)) c.send(970, acStatusPayload(p.id, true), 0, 0);
    }
    ctx.log("ACROSS 969 " + p.name + " count=" + count + " ok=" + r.ok + " rewards=" + r.rewards);
  },
  // 972 IdMsg{str:logId} -> IdMsg{str:回放 id}：必须非空（空串会清掉客户端 huifangId，与 968{str:""} 撞车）。
  // 诚实边界：回放重演依赖 967 CombatLogList（未实现），本轮只回传 id。
  972: (d, ctx, uuid) => {
    const id = String(d?.str ?? "");
    ctx.send(972, acReplayPayload(id), 0, uuid);
    ctx.log("ACROSS 972 " + String(ctx.player?.name ?? "?") + " huifang=" + id);
  },
  // 634 ArenaRankInfo：ArenaFightDlg 刷新对手 / ArenaBattleView 战后刷新。
  634: (_d, ctx, uuid) => {
    ctx.send(634, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, uuid);
  },
  // 635 ArenaRankInfo：记录挑战关系，回合法非空帧触发 netFun onTZSuccess -> 战斗界面。
  // r354 Batch 13E（P7 ⑦）：目标白名单。改前 targetId 不校验，假 id 直接落到 arenapvp.resolveDuel
  //   的 defender ?? robot() 分支 ⇒ 稳定刷 +10 分 / +1 胜场（fitScore(robot)=1100，lv>=5 恒胜）。
  // 客户端依据（client-hot/ArenaFightDlg.ts）：renderItem 对每一行都 f.active=!0 激活 btn_tz，
  //   点击只发 C2S_635{str1:i.id,str2:null}（普通 sendMsg，不是 sendMsgCallBack）⇒ 服务端回 code!=0 时
  //   NetClient.ts 的 0==n&&onTZSuccess(t) 不执行、ArenaManager 的 0==e&&closeDlg 也不执行，
  //   界面原地停留、不卡死；再补一帧 S2C_20 让客户端 showErrorByCode 弹提示（ErrorData 10365「请选择对手」）。
  // 白名单：'' = 快速挑战/陪练路径（历史探针用 '' 走机器人）；world.byId 命中 = 真人；
  //   arenarank 的机器人行 id（20 位数字 + robotNN）= 榜单里的机器人陪练。
  635: (d, ctx, uuid) => {
    const p = ctx.player;
    const targetId = String(d?.str1 ?? '');
    if (p && targetId && !world.byId(targetId) && !/^[0-9]{20}robot[0-9]+$/.test(targetId)) {
      ctx.push(635, null, -1, uuid);
      ctx.send(20, { errorNum: 10365, param: [] }, 0, uuid);
      ctx.log('ARENA 635 reject target=' + targetId + ' by ' + String(p.name));
      return;
    }
    if (p) {
      setChallenge(p.id, targetId);
      // 第 229 轮：先下发 637 逐帧载荷，再回 635 开战名单（顺序反了客户端 playBattle 拿不到 CombatList 会立刻关界面）。
      for (const c of ctxsOfPlayer(p.id)) c.push(637, pvpCombatPreview(p, targetId), 0, 0);
    }
    ctx.send(635, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, uuid);
    if (p) ctx.log('ARENA 635 ' + String(p.name) + ' target=' + (targetId || '-') + ' preview=637');
  },
  // 636 ChallengeLog：共享战报（无战报下发系统占位保非空帧）。
  636: (_d, ctx, uuid) => {
    ctx.send(636, challengeLogFor(ctx.player?.id), 0, uuid);
  },
  // 637 CombatLogList：netFun initCombatLit(e) 读 e.list，必须非空。
  637: (_d, ctx, uuid) => {
    const p = ctx.player;
    // 第 229 轮：回该玩家当前挑战关系对应的逐帧载荷（只读 peek，不消费 pending）。
    // 无挑战关系/无玩家时退化为单人空时间线，保持非空帧（客户端 initCombatLit 读 e.list）。
    if (p) ctx.send(637, pvpCombatPreview(p, peekChallenge(p.id) ?? ''), 0, uuid);
    else ctx.send(637, { list: [ { playerId: '', list: [] } ] }, 0, uuid);
  },
  // 638 FightResult：核心——结算一次挑战，攻击方 + 被挑战方（在线）各收一份双视角结果。
  638: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.ack(638, uuid); return; }
    // 第 256 轮：642 回放播完后客户端 onFinish 会带 huifangId 发 638{str:duelId}。
    // 命中留档就回当年那份结果（按本人视角），**不再结算**：否则「反复看回放」= 反复刷积分/次数。
    // 正常挑战路径的 str 是空串（ArenaBattleView 里 huifangId 初始为 ''），不会走到这里。
    const replayId = String(d?.str ?? '').trim();
    const arc = replayId ? duelArchiveOf(replayId) : null;
    if (arc) {
      const mine = String(p.id) === String(arc.a.id) ? arc.attackerBody : arc.defenderBody;
      ctx.send(638, mine, 0, uuid);
      ctx.log('ARENA 638 replay ' + replayId + ' viewer=' + p.id + ' (no-settle)');
      return;
    }
    const targetId = takeChallenge(p.id);
    let defenderCtx: Ctx | undefined;
    let defenderRec: { id: string; name: string; lv: number; vocation: number } | null = null;
    if (targetId) {
      for (const c of liveCtxs) {
        if (c !== ctx && c.player && c.player.id === targetId) { defenderCtx = c; break; }
      }
      // r354 Batch 13E（P7 ⑧）：**只打在线目标**。改前 defenderRec 会回落到 world.allPlayers() 的离线档案，
      //   离线方被扣分/改胜负却当场收不到任何帧（s8 ㉔ partial）。客户端依据（client-hot/ArenaBattleView.ts）：
      //   onFinish 发完 638 后 waitTime>3 自行 closeDlg(ArenaBattleView)，ArenaManager 只在 0==code 时弹
      //   ArenaResultDlg ⇒ 回 code=-1 的表现是「战斗界面自关、无结算弹窗」，因此必须补 S2C_20 提示
      //   （ErrorData 10195「对方不在线」），否则玩家只看到界面消失、不知道为什么没结算。
      defenderRec = defenderCtx?.player ?? null;
      if (!defenderRec) {
        ctx.push(638, null, -1, uuid);
        ctx.send(20, { errorNum: 10195, param: [] }, 0, uuid);
        ctx.log('ARENA 638 reject offline target=' + targetId + ' by ' + String(p.name));
        return;
      }
    }
    // r354 Batch 13E（P7 ③）：战报 rank/ranktarget 用 631 的真实榜位（改前恒 1/2 是本地拟合占位）。
    // r358 Batch 15C：榜分改由 PvP 积分驱动后，这里的榜位也必须用同一 scoreOf（否则 638 战报的 rank
    //   还是按 fitScore 算出来的旧名次，与 631 对不上 —— mp5 s8 ⑫ 实测 A 638 rank=5 vs 631 rank=199）。
    const board = officialArenaRows(world.allPlayers(), pvpScoreOf);
    const rankOf = (id: string) => Number(board.find((x) => String(x.id) === String(id))?.rank ?? 0) || undefined;
    const r = resolveDuel(p, defenderRec, true, { a: rankOf(p.id), b: defenderRec ? rankOf(defenderRec.id) : undefined });
    ctx.send(638, r.attackerBody, 0, uuid);
    if (defenderCtx) {
      defenderCtx.send(638, r.defenderBody, 0, 0);
      defenderCtx.send(640, arenaStatusFor(defenderCtx.player?.id, true), 0, 0);
      defenderCtx.send(643, shengyaFor(defenderCtx.player?.id), 0, 0);
    }
    ctx.send(640, arenaStatusFor(p.id, true), 0, 0);
    ctx.send(643, shengyaFor(p.id), 0, 0);
    broadcastArenaRank();
    ctx.log('ARENA PVP duel ' + p.id + ' vs ' + r.defenderId + ' winner=' + r.winnerId);
    // 第 290 轮：每日任务 F_ArenaChallengeNum（TH016，3 次竞技场挑战）推进。
    // r354 Batch 13E（P7 ⑤/⑨）：PvP 台账（次数/胜场/积分/战报/领奖记录）改为一律落盘 ——
    //   改前只在进程内存，重启后 643 historyScore 归 0，且 claimedMilestones/claimedShengya 一起丢，
    //   639/644 可对同一档重复发奖。攻守双方各写各的台账。
    pvpStore(p);
    if (defenderCtx?.player) pvpStore(defenderCtx.player);
    dailyPush(ctx, 'arena');
    world.save();
  },
  // 640 ArenaRankStatus：挑战次数/胜场读共享 pvpState。
  640: (_d, ctx, uuid) => {
    ctx.send(640, arenaStatusFor(ctx.player?.id, true), 0, uuid);
  },
  // 643 ArenaShengYaStatus：生涯分/胜场读共享 pvpState。
  643: (_d, ctx, uuid) => {
    ctx.send(643, shengyaFor(ctx.player?.id), 0, uuid);
  },
  // 第 185 轮：本服竞技场里程碑领奖 639 / 购买挑战次数 641 / 生涯奖励领奖 644 / 跨服购买次数 971。
  // 三者都是回调式（无 resp 类型），只回 code；成功后按需补推 640 / 643 让客户端状态即时刷新。
  // 639 IntMsg{it:count}：winCount 达到 arenaChallengeData.count 才可领，奖励按表发放。
  639: (d, ctx, uuid) => {
    const p = ctx.player;
    const count = Number(d?.it ?? 0);
    const r = claimMilestone(p?.id, count);
    if (r.ok && p) {
      for (const rw of arenaRewardList(r.rewards)) grantFwItem(ctx, rw.id, rw.count);
      pvpStore(p); // r354 Batch 13E（P7 ⑤）：领奖记录必须落盘，否则重启后同一档可重复领
      world.save();
      ctx.send(640, arenaStatusFor(p.id, true), 0, 0);
    }
    ackCode(ctx, 639, r.ok ? 0 : -1, uuid);
    ctx.log('ARENA 639 milestone=' + String(count) + ' ok=' + String(r.ok) + ' reason=' + String(r.reason ?? ''));
  },
  // 641 IntMsg{it:购买次数}：本服补买挑战次数，价格取 arenaConstData.tiaoZhanBuy（货币 10004 绑钻）。
  641: (d, ctx, uuid) => {
    const p = ctx.player;
    const k = Number(d?.it ?? 0);
    const r = buyChallenge(p?.id, false, k, Number(p?.gold ?? 0));
    if (!r.ok || !p) {
      ackCode(ctx, 641, -1, uuid);
      ctx.log('ARENA 641 buy k=' + String(k) + ' reject=' + String(r.reason ?? '') + ' cost=' + String(r.cost));
    } else {
      p.gold = Math.max(0, Number(p.gold ?? 0) - r.cost);
      addDiamondSpent(p, r.cost);
      pushGoldAll(ctx, p, 0);
      pvpStore(p); // r354 Batch 13E（P7 ⑤）：购买次数台账落盘
      world.save();
      ctx.send(640, arenaStatusFor(p.id, true), 0, 0);
      ackCode(ctx, 641, 0, uuid);
      ctx.log('ARENA 641 buy k=' + String(r.count) + ' cost=' + String(r.cost) + ' canBuy=' + String(r.canBuyCount) + ' left=' + String(r.tiaozhanCount));
    }
  },
  // 644 IdMsg{str:arenaShengYaData.id}：生涯分达标才可领（客户端 tab4 的领取按钮）。
  644: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const r = claimShengya(p?.id, id);
    if (r.ok && p) {
      for (const rw of arenaRewardList(r.rewards)) grantFwItem(ctx, rw.id, rw.count);
      pvpStore(p); // r354 Batch 13E（P7 ⑤）：生涯领奖记录落盘
      world.save();
      ctx.send(643, shengyaFor(p.id), 0, 0);
    }
    ackCode(ctx, 644, r.ok ? 0 : -1, uuid);
    ctx.log('ARENA 644 shengya=' + id + ' ok=' + String(r.ok) + ' reason=' + String(r.reason ?? ''));
  },
  // 971 IntMsg{it:购买次数}：跨服补买挑战次数，价格取 crossTiaoZhanBuy。
  971: (d, ctx, uuid) => {
    const p = ctx.player;
    const k = Number(d?.it ?? 0);
    const r = buyChallenge(p?.id, true, k, Number(p?.gold ?? 0));
    if (!r.ok || !p) {
      ackCode(ctx, 971, -1, uuid);
      ctx.log('ARENA 971 buy k=' + String(k) + ' reject=' + String(r.reason ?? '') + ' cost=' + String(r.cost));
    } else {
      p.gold = Math.max(0, Number(p.gold ?? 0) - r.cost);
      addDiamondSpent(p, r.cost);
      pushGoldAll(ctx, p, 0);
      world.save();
      ctx.send(640, arenaStatusFor(p.id, true), 0, 0);
      ackCode(ctx, 971, 0, uuid);
      ctx.log('ARENA 971 buy k=' + String(r.count) + ' cost=' + String(r.cost) + ' canBuy=' + String(r.canBuyCount) + ' left=' + String(r.tiaozhanCount));
    }
  },
  // 第 186 轮：2051 IdMsg{str:npcId} -> IntStrMsg{strValue:npcId, intValue:功能组}（HOT-only）
  22: (d, ctx, uuid) => {
    if (!ctx.player) return;
    const type = Number(d?.type ?? 0);
    const p = ctx.player;
    const mapId = String(p.mapId ?? '');
    // 第 269 轮：安全复活（type!=0）在副本里必须「复活 + 离开副本」，否则回到首领堆里 2 秒再死，
    // 形成死亡循环（真机实测：暗熔之国 f1011 原地复活 3 次全部秒死）。原地复活（type==0）保持原地。
    if (type !== 0 && (isCopyMap(mapId) || isActFuBen(mapId) || fwIsTeamMap(mapId))) {
      revivePlayer(ctx, `client type=${type} exit`, undefined);
      const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
      const oldRoom = String(ctx.roomId ?? '');
      ctx.roomId = undefined;
      enterMapAt(ctx, back, NaN, NaN, uuid);
      leaveRoomInstanceOnExit(ctx, oldRoom);
      if (oldRoom && mapId !== back) broadcastCopyViewAt(mapId, oldRoom, String(p.id), String(p.guild?.id ?? ''));
      ctx.log(`RELIVE EXIT ${mapId} -> ${back}`);
      return;
    }
    revivePlayer(ctx, `client type=${type}`, uuid);
  },




  // C2S_421 IdMsg{str:taskId}：在 NPC 那里接任务（手动接支线/重复任务；主线由服务端自动接，见 autoAcceptMainlineTasks）
  323: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? '');
    pushBossInfo323(ctx, mapId, uuid);
    ctx.log(`BOSS INFO ${mapId} ${bossListOf(mapId).length} bosses`);
  },
  // C2S_201 Int2StrMsg{intValue:x, intValue2:y, strValue:mapId}：传送 / fly2Pos
  201: (d, ctx, uuid) =>
    enterMapAt(ctx, String(d?.strValue ?? ''), Number(d?.intValue ?? 0), Number(d?.intValue2 ?? 0), uuid),

  // C2S_211 Str2Msg{strValue:当前图, strValue2:transferId}：踩点传送（无 resp 类型 → 只 ack）
  211: (d, ctx, uuid) =>
    doTransfer(ctx, 211, d?.strValue, d?.strValue2, '', uuid),
  // C2S_210 TransferResp{currMapId, transferId, bossId}：界面/NPC 传送（无 resp 类型 → 只 ack）
  210: (d, ctx, uuid) =>
    doTransfer(ctx, 210, d?.currMapId, d?.transferId, d?.bossId, uuid),





  // C2S_223（无请求体）：声望商店限购 -> S2C_223 SCInfoList
  13: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; if (ctx.player) { ctx.player.mapX = last.x; ctx.player.mapY = last.y; } }
    // batch48：保留原始路点给伙伴插值跟随（长路径不再被当成瞬移）。
    if (pts.length >= 2) ctx.playerPath = { pts: pts.map((q) => ({ x: Number(q.x) || 0, y: Number(q.y) || 0 })), at: Date.now() };
    // 第 189 轮：先 S2C_14（客户端只读 points[0] 落地）再 S2C_19（校正到批次终点）。
    // 顺序不能反，否则对手会被拽回本批路点起点；客户端 S2C_14 自带 selfId 跳过，扇出必须排除自己。
    if (ctx.player) {
      const mx = mpClamp(ctx.px);
      const my = mpClamp(ctx.py);
      const b14 = wvMoveReq(ctx.player.id, String(ctx.player.mapId ?? ''), pts, { x: mx, y: my });
      const b19 = wvPositionResp(ctx.player.id, mx, my, 0);
      for (const q of mpTargets(ctx)) {
        q.send(14, b14, 0, 0);
        q.send(19, b19, 0, 0);
      }
    }
    // 第 104 轮：幻境战场走到宝箱/矿石旁即采集（节点 60 秒冷却）
    hjHarvestTick(ctx, String(d?.mapId ?? ''));
  },
  14: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; if (ctx.player) { ctx.player.mapX = last.x; ctx.player.mapY = last.y; } }
    if (pts.length >= 2) ctx.playerPath = { pts: pts.map((q) => ({ x: Number(q.x) || 0, y: Number(q.y) || 0 })), at: Date.now() };
    if (ctx.player) {
      const mx = mpClamp(ctx.px);
      const my = mpClamp(ctx.py);
      const b14 = wvMoveReq(ctx.player.id, String(ctx.player.mapId ?? ''), pts, { x: mx, y: my });
      const b19 = wvPositionResp(ctx.player.id, mx, my, 0);
      for (const q of mpTargets(ctx)) {
        q.send(14, b14, 0, 0);
        q.send(19, b19, 0, 0);
      }
    }
    hjHarvestTick(ctx, String(d?.mapId ?? ''));
  },




  402: (d, ctx, uuid) => {
    // 第 219 轮定性：托管开关确认，不是状态查询。
    // 客户端契约（client-hot/AIManager.ts 的 S2C_402 消费点，逐字）：
    //   if (1==e.it) { playerData.tuoGuanStatus=0; … resetData(); }
    //   else        { playerData.tuoGuanStatus=1; 记录 mapId/gjPoint; startGuaJi(); }
    // 所以 it=0 是**开启托管**、it=1 是**停止托管**。r313（Stage 3b）把这条状态真正落到 session 上：
    // 官方 20261123-1902 / 1920-relogin 的实录里 C2S_402{it:0} 之前 406/407 一帧都没有，之后
    // 406 随每次击杀一条、407 每刀一条地喷出来（x5935 / x6694）；而没开过托管的 20261124-s1
    // 全段 406/407 恒 0 帧。⇒ 406/407 必须严格由本开关门控，否则「未开托管多喷帧」。
    //
    // r315：状态落存档（`p.tuoguan.run`），三态转移见 server/src/tuoguanstate.ts：
    //   it=0 ⇒ 0→1（全量清零重开：stats/loot/logs 全空，不并入上一轮；官服 1902 stop→start 口径）
    //   it=1 ⇒ 1→2（结算：endMs=now 且夹到 startMs+capMs；mapId 置空，官服 status=2 帧省略该字段）
    // `2` 本轮**没有**回 0 的入口（无官服 C2S_409 实录 + 不动 bag7），只能被 it=0 覆盖成 1。
    const v = d ? d.it : undefined;
    const cancel = v === 1 ? 1 : 0;
    const p = ctx.player;
    const now = Date.now();
    if (p) {
      if (cancel) {
        const run = gjSettle(p, { now });
        if (run.state === 2) {
          // r315 收尾：状态切换点必须「立刻落盘」，不能只 markDirty 等 1s debounce ——
          // 实测 SIGKILL 打在切换点后 120ms 时，存档里还是旧的 state=1（见 tools/check-tuoguanpersist.mjs
          // P2 的失败基线）。停托管是低频人工动作，多一次原子写没有成本。
          world.save();
          world.flushNow();
          ctx.log(`TUOGUAN 402 stop -> state=2 endMs=${run.endMs} stats=${JSON.stringify(run.stats ?? {})}`);
        } else {
          ctx.log('TUOGUAN 402 stop (no active run)');
        }
        ctx.tuoGuanOn = false;
        clearGuaJiStop(ctx);
      } else {
        const run = gjStart(p, { now, mapId: String(p.mapId ?? ''), x: ctx.px, y: ctx.py });
        world.save();
        world.flushNow(); // r315 收尾：0→1 是切换点，立刻落盘（理由同上面的 it=1 分支）
        ctx.tuoGuanOn = true;
        armGuaJiStop(ctx, run);
        ctx.log(`TUOGUAN 402 start -> state=1 capMs=${run.capMs} map=${run.mapId} at ${run.beforeMap?.x},${run.beforeMap?.y}`);
      }
    }
   ctx.send(402, { it: cancel }, 0, uuid);
  },
  // 500 礼包领取已移交 modules/shop/index.ts（LiBaoView price==0 免费档，按 GiftData 真发奖）；
  // 同一 msgId 不得两处注册（router 重复即抛错），故此处只留注释。
  // 642 竞技场战报回放：client-hot ArenaRiZhiDlg 的 btn_hf 先 lookRiZhi=true 再发 IdMsg{str:battleId}，
  // S2C_642 的回调只有 `0==e && (huifangId = n.str, closeDlg(ArenaRiZhiDlg))` —— 它**不开**战斗界面。
  // 开战界面唯一入口是 ArenaPkManager.onTZSuccess（由 S2C_635 驱动，lookRiZhi=true 时无条件 showDlg），
  // 所以回放必须按「637(CombatLogList) -> 635(ArenaRankInfo) -> 642{str:duelId} code=0」三帧下发，
  // 少任何一帧客户端都只会关掉战报弹窗、永远不播。
  // 第 256 轮：战斗内核 v0 上线后，出场名单/胜负来自 arenapvp 的结算留档（duelArchiveOf）。
  // 无档案（进程重启后旧战报、伪造 id）才回到诚实拒绝：code=-1 + 空串（非 0 字节帧）。
  642: (d, ctx, uuid) => {
    const p = ctx.player;
    const rid = String(d?.str ?? '').trim();
    const arc = rid ? duelArchiveOf(rid) : null;
    if (!p || !arc) {
      ctx.log('ARENA 642 reject no-combat-log id=' + (rid || '-'));
      ctx.send(642, { str: '' }, -1, uuid);
      return;
    }
    // 顺序硬约束：637 必须先到（客户端 playBattle 读 initCombatLit 写下的 CombatList）
    for (const c of ctxsOfPlayer(p.id)) c.push(637, pvpReplayCombat(arc), 0, 0);
    ctx.send(635, arenaRankBody(ctx, liveCtxs, true, world.allPlayers(), pvpScoreOf), 0, 0);
    ctx.send(642, { str: rid }, 0, uuid);
    ctx.log('ARENA 642 replay ' + rid + ' viewer=' + p.id);
  },









  // C2S_111 ReleaseSkill -> S2C_111 ReleaseSkillResp（伤害与死亡都走 actors）
  111: (d, ctx, uuid) => {
    if (!ctx.player || !d) return;
    // 第 194 轮 M1-a：客户端传的 skillId 就是 realId（formatStr('%s%s', id, pad3(lv))）。
    // 先落 CD 台账，再把 120 推给同一请求；不拦截施法（服务端原本不校验 CD）。
    const castSkillId = String((d as any).skillId ?? '').trim();
    const sing = Number((d as any).startSing ?? -1);
    // r311 官服吟唱起手（20261124-s1 20015001/20017001 43/43 样本实测）：
    //   startSing=1 是客户端起手读条请求，官服仅回显 S2C_111（actors=[]、不扣蓝、不结算伤害、不入 CD）；
    //   读条结束发 startSing=0（或瞬发 startSing=-1）才真正扣蓝、算伤、触发 CD。
    if (sing === 1) {
      ctx.send(111, {
        ...(respOnly(111, d) ?? {}),
        id: ctx.player.id,
        startSing: 1,
        transient: Number((d as any).transient ?? 1),
        needChong: Number((d as any).needChong ?? 0),
        targetPixesX: Number((d as any).targetPixesX ?? 0),
        targetPixesY: Number((d as any).targetPixesY ?? 0),
        skillEffectId: '',
        time: Date.now(),
        actors: [],
      }, 0, uuid);
      return;
    }
    const castCdMs = scOnCast(ctx.player, castSkillId);
    // r310 官服蓝耗（20261124-s1 实测 S2C_11 的 currMp 轨迹）：官服 lv16 maxMp=1000，每次施法扣
    // SkillData.expend 的「类型1;数量」（奥术风暴 150 / 烈焰冲击 100 / 火球 50 / 炎爆 150），
    // 扣完立刻推 S2C_11{currMp}——官服 11 帧 298 条里 245 条就是这条蓝流。我方此前完全不扣蓝。
    const castSkillBase = skillBaseId(castSkillId);
    const tbCast = talentBonusOf(ctx.player);
    const castSm = talentSkillModOf(ctx.player, castSkillBase);
    const castSkillRow = ensureSkillTableIndex().byRealId.get(castSkillId);
    const { type: expendType } = skillExpendOf(castSkillId);
    let buffFaliWeaken = 0;
    for (const [bKey, sMap] of Object.entries(tbCast.buffSkillFaliWeaken ?? {})) {
      const w = Number(sMap[castSkillBase] ?? 0);
      if (w > 0 && hasBuff(ctx, bKey)) buffFaliWeaken += w;
    }
    // 26G (TC-010): expend 类型0=怒气走 consumNuqiRate(比例)+consumNuqi(绝对点数); 类型1=法力维持原蓝耗链。
    const mpCost = expendType === 0
      ? skillSpendOf(castSkillId, { consumNuqiRate: castSm.consumNuqiRate, consumNuqi: castSm.consumNuqi, consumFaliRate: castSm.consumFaliRate })
      : effectiveSkillMpCost(skillMpCost(castSkillId), castSm.consumFaliRate, buffFaliWeaken);
    if (mpCost > 0) {
      ctx.mp = Math.max(0, ctx.mp - mpCost);
      ctx.player.mp = ctx.mp;
      ctx.send(11, { id: ctx.player.id, attrs: [{ key: ATT.currMp, value: String(ctx.mp) }] }, 0, 0);
    }
    // r292 官服对齐：官服 S2C_111 单帧 actors 分布 1x6023/0x789/2x128...（平均 1.07）——
    // 官服只结算 targetId 主目标（targetList 是广播范围，不是结算清单）。此前按 targetList
    // 全结算会把 AoE 5 目标全扣血，与官服节奏错位。改为：主目标 targetId 必结（活怪扣血/death），
    // targetList 其余目标按官服 2~5 actor 的少量出现保留结算但排在主目标之后。
    // b46a 官服对齐：自身/友方技能（SkillData.mainAttrScope ∈ T0/T3/T5 且 needTarget=0）以 targetList
    //   为准，绝不把 targetId 当前怪并入结算。客户端 SkillNetworkManager.doRequestSkill 的
    //   getRangeTarget：T0 targetList=[自己]，T3/T5 只收范围内 THING_USER（自己必在）；自动战斗时
    //   SkillControl.useSkill 的 targetId 仍是当前怪（client-hot-486/SkillNetworkManager.ts:1、
    //   SkillControl.ts:1）。s1 20007001×27 / f1012 20007001、20005001 官服 S2C_111.actors 只含自己/
    //   友方、attackType=0；伤害类技能（T1/T2/T4 及 T0 needTarget=1 的献祭等）保持 r292 口径不变。
    const primary = d?.targetId ? String(d.targetId) : '';
    const friendlySkill = !!castSkillRow && !castSkillRow.needTarget
      && (castSkillRow.mainAttrScope === 'T0' || castSkillRow.mainAttrScope === 'T3' || castSkillRow.mainAttrScope === 'T5');
    const primaryIsMonster = !!primary && ctx.monsters.has(primary);
    const rawTargetList = Array.isArray(d.targetList) ? d.targetList.map(String).filter((x) => !!x) : [];
    let targets = rawTargetList.length ? rawTargetList.slice() : (primary ? [primary] : []);
    if (friendlySkill) {
      // 自身/友方技能：targetList 为准；仅当 targetList 为空且 targetId 不是怪时才兜底，避免怪被并入。
      if (!rawTargetList.length && primaryIsMonster) targets = [];
    } else if (primary && !targets.includes(primary)) targets.unshift(primary);
    // 26L (TC-028): 服务端权威范围/距离过滤（通用，非按单技能特例）。
    //  客户端真源：SkillControl.getRangeTarget(jx/sx/yx 分派) + useSkill 的 distance 门控（checkPosCanAttack，(10n)^2，n=码）；
    //  服务端格坐标与怪物格心比较，码→格 ÷6（1码=10px，1格=60px）。只过滤怪物目标；玩家自身条目与非怪 id 不动。
    //  接线条件（宁缺毋滥、防误杀合法帧）：
    //   ① mainAttrScope=T2/T3/T4/T5 且 parsed 形状 ∈ {yx,sx,jx} 且 第1段含敌方位 `1`（getRangeTarget 中段1含 1 才走敌方 c=1）；
    //   ② 普攻（skillType=0）或 needTarget/T1 才按 distanceYards 校验施法距（无目标自身增益不查距）。
    //  释放点：releaseRule=1 取目标格（client doRequestSkill N=target），否则自身格；dir 缺省 2（DIR_RIGHT）。
    //  sx2/sx3/txy 等未在客户端 getRangeTarget 分派的形状码本批不接（登记待抓包）。
    if (castSkillRow && targets.length) {
      const scope = castSkillRow.mainAttrScope;
      const parsed = parseScopePars(castSkillRow.scopeParsRaw);
      const dir111 = Number((d as any)?.dir ?? 2);
      const isNormalAtk = castSkillRow.skillType === 0;
      const enemyKind = parsed.kindRaw.split(',').map((x) => x.trim()).includes('1');
      const useShape = (scope === 'T2' || scope === 'T3' || scope === 'T4' || scope === 'T5') && enemyKind && (parsed.shape === 'yx' || parsed.shape === 'sx' || parsed.shape === 'jx') && parsed.lenYards > 0;
      const useDist = castSkillRow.distanceYards > 0 && (isNormalAtk || castSkillRow.needTarget || scope === 'T1');
      if (useShape || useDist) {
        // 施法者位置：优先客户端上报的 selfX/selfY（像素口径，与 ctx.px/py 格坐标换算后比对）；
        // |selfX|<=200 视为格坐标误发（老探针）⇒ 该帧坐标不可信，本帧不做位置过滤、只保留形状判定口径不变。
        const selfRawX = Number((d as any)?.selfX ?? NaN); const selfRawY = Number((d as any)?.selfY ?? NaN);
        const hasPxSelf = Number.isFinite(selfRawX) && Math.abs(selfRawX) > 200;
        const selfCell = hasPxSelf ? pxToCell(selfRawX, selfRawY) : { x: Math.round(Number(ctx.px)), y: Math.round(Number(ctx.py)) };
        const relRawX = (d as any)?.releaseX; const relRawY = (d as any)?.releaseY;
        const relCell = relRawX !== undefined && relRawX !== null && Number.isFinite(Number(relRawX)) && Math.abs(Number(relRawX)) > 200
          ? pxToCell(Number(relRawX), Number(relRawY))
          : selfCell;
        const priMon = primary ? ctx.monsters.get(primary) : undefined;
        const originCell = castSkillRow.releaseRule === 1 && priMon ? { x: Math.round(Number(priMon.x)), y: Math.round(Number(priMon.y)) } : relCell;
        const distCellsMax = castSkillRow.distanceYards / 6;
        targets = targets.filter((tid) => {
          const mm = ctx.monsters.get(tid);
          if (!mm) return true;
          if (useDist && hasPxSelf) {
            // 有可信像素坐标才查距：useSkill 只对所选主目标查 distance；T2+ 次目标由形状半径管辖。
            // T1/普攻 targetList 本就只有主目标，全员查距等价于只查主目标。无像素坐标（老合成帧）不查距。
            const distForAll = isNormalAtk || scope === 'T1' || !useShape;
            if (distForAll || tid === primary) {
              const dd = Math.hypot(mm.x - selfCell.x, mm.y - selfCell.y);
              if (dd > distCellsMax + 1e-9) return false;
            }
          }
          if (useShape) {
            if (!scopeContains(parsed, originCell, { x: Number(mm.x), y: Number(mm.y) }, dir111)) return false;
          }
          return true;
        });
      }
    }
    if (castSkillRow && castSkillRow.baseTargetMax > 0) {
      const maxTargets = Math.max(1, castSkillRow.baseTargetMax + Math.max(0, Math.trunc(castSm.targetAdd)));
      if (targets.length > maxTargets) targets = targets.slice(0, maxTargets);
    }
    const emzhActive = castSm.singingSkillClearDamagePromote > 0 && hasBuff(ctx, 'emzh');
    const schoolPromote = castSkillRow?.dmgSchool ? (tbCast.schoolDamagePromote?.[castSkillRow.dmgSchool] ?? 0) : 0;
    // Batch 46C：直接治疗技能（T5 单体 / T3 群体，按 SkillData.desc1 + Parameter 表内系数）。
    const healInfo = castSkillRow ? resolveSkillHeal(castSkillId, ensureSkillTableIndex()) : null;
    const healAmt = healInfo ? healAmountOf(ctx, healInfo) : 0;
    const triggeredBuffKeys: string[] = [];
    const triggeredSkillResets: string[] = [];
    const triggered111Frames: Array<{ body: Record<string, unknown>; deadId: string | null }> = [];
    const hasMonsterTarget = targets.some((id) => ctx.monsters.has(id));
    // batch46D1：伙伴治疗回血后挂起的 S2C_11 下发（等 S2C_111 先发，顺序对齐官服 f1012 idx864→866）。
    const healedCompanions: Array<{ owner: Ctx; companion: CompanionEntity }> = [];
    const actors = targets.map((id) => {
      if (id === ctx.player!.id) {
        if (healInfo && !ctx.dead && ctx.hp > 0) {
          const before = ctx.hp;
          ctx.hp = Math.min(ctx.maxHp, ctx.hp + healAmt);
          if (ctx.hp !== before) ctx.log('HEAL ' + castSkillId + ' -> ' + id + ' +' + (ctx.hp - before) + ' hp=' + ctx.hp + '/' + ctx.maxHp);
        }
        return {
          id: ctx.player!.id,
          death: 0,
          // f1012 官服 60005001 治疗 actor：attackResult=1；友方 buff 技能 actor.attackResult=0（如 20005001/20007001）。
          attackResult: healInfo ? 1 : 0,
          curHp: ctx.hp,
          hurt: 0,
          hatredName: '',
          status: 1,
          monsterExp: 0,
        };
      }
      const m = ctx.monsters.get(id);
      if (!m) {
        // Batch 46C：targetList 里的同图队友/援助伙伴也是合法友方 actor（不再被过滤丢弃）。
        const friend = friendlyEntityOf(ctx, id);
        if (!friend) return null;
        let curHp = friend.hp;
        if (healInfo) {
          if (friend.kind === 'player' && friend.ctx) {
            if (!friend.ctx.dead && friend.ctx.hp > 0) {
              const before = friend.ctx.hp;
              friend.ctx.hp = Math.min(friend.maxHp, friend.ctx.hp + healAmt);
              curHp = friend.ctx.hp;
              if (curHp !== before) ctx.log('HEAL ' + castSkillId + ' -> ' + id + ' +' + (curHp - before) + ' hp=' + curHp + '/' + friend.maxHp);
            } else curHp = friend.ctx.hp;
          } else if (friend.companion) {
            if (Number(friend.companion.hp) > 0) {
              const before = Number(friend.companion.hp);
              friend.companion.hp = Math.min(friend.maxHp, before + healAmt);
              curHp = Number(friend.companion.hp);
              if (curHp !== before) {
                ctx.log('HEAL ' + castSkillId + ' -> ' + id + ' +' + (curHp - before) + ' hp=' + curHp + '/' + friend.maxHp);
                if (friend.owner && !healedCompanions.some((x) => x.companion.id === friend.companion!.id)) {
                  healedCompanions.push({ owner: friend.owner, companion: friend.companion });
                }
              }
            } else curHp = Number(friend.companion.hp);
          }
        }
        return {
          id: friend.id,
          death: 0,
          attackResult: healInfo ? 1 : 0,
          curHp,
          hurt: 0,
          hatredName: '',
          status: 1,
          monsterExp: 0,
        };
      }
      if (m.dead) return null;
      const p2 = ctx.player!;
      const cs = combatStatsOf(p2);
      const atk = rollPlayerAttack(cs);
      const mdef111 = getMonster(m.tId);
      const mdice = rng();
      let attackResult = 1; // SUCCESS
      let hurtMul = 1;
      // 26G (TC-010): hitPromote(6002 暴风雪命中+1/2/3%) 折减怪物闪避门槛(按技能 id 隔离, 下限 0); 格挡带维持原表值上界? 不动。
      const hitPromote = Number(castSm.hitPromote) || 0;
      const shanBiEff = Math.max(0, Number(mdef111?.shanBi ?? 0) - hitPromote);
      if (mdice < shanBiEff) { attackResult = 3; hurtMul = 0; } // DODGE
      else if (mdice < shanBiEff + Number(mdef111?.zhaoJia ?? 0)) { attackResult = 6; hurtMul = 0.55; } // ZHAOJIA（21D/22E：直接用表值 zhaoJia）
      const tb = tbCast;
      const bb = activeBuffBonusOf(ctx);
      const buffCrit = bb.baoJiRate || (hasBuff(ctx, 'ryhj') ? ryhjCritRate() : 0);
      // Batch27C BG-003：套装 baoJiRate 并入施法暴击率（与面板键9同源 cs.suitCritRate；不改伤害公式其余部分）。
      const critRate = Math.max(0, Math.min(1, CRIT_RATE + tb.baoJiRate + castSm.critPromote + buffCrit + (cs.suitCritRate ?? 0)));
      const crit = attackResult === 1 && rng() < critRate;
      if (crit) { attackResult = 2; hurtMul = CRIT_MUL + castSm.critDamagePromote + bb.critDamagePromote; }
      const skillCoef = SKILL_DMG_COEF[castSkillId] ?? 1;
      const genDmgFactor = Math.max(0.1, 1 + tb.zengShangRate + bb.zengShangRate);
      const singClearPromo = emzhActive ? castSm.singingSkillClearDamagePromote : 0;
      const dmgFactor = Math.max(0.1, 1 + tb.zengShangRate + bb.zengShangRate + castSm.damagePromote + singClearPromo + schoolPromote);
      const hurt = Math.round(atk * hurtMul * skillCoef * dmgFactor);
      if (hurt > 0 && tb.lhzqCapRate > 0) grantLhzqShield(ctx, hurt, ctx.maxHp, tb.lhzqCapRate);
      const death = recordMonsterDamage(ctx, p2, m, mdef111, hurt);
      // r301 官服战斗流锚点：攻击结算处同步补推 S2C_11{currHp/currMp}。
      ctx.send(11, { id: ctx.player.id, attrs: [
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
      // 26C (TC-002/TC-004/TC-005)：命中后按概率触发 addBuffRandom、critAddBuff、critTriggerSkillRandom 与王者圣印（60003）
      if (attackResult !== 3) {
        for (const spec of castSm.addBuffRandom) {
          if (spec.prob >= 1 || rng() < spec.prob) triggeredBuffKeys.push(spec.buffKey);
        }
        if (crit) {
          for (const spec of castSm.critAddBuff) {
            if (spec.prob >= 1 || rng() < spec.prob) triggeredBuffKeys.push(spec.buffKey);
          }
          for (const spec of castSm.critTriggerSkillRandom) {
            if (spec.prob >= 1 || rng() < spec.prob) triggeredSkillResets.push(spec.targetSkillId);
          }
        }
        tryWzsyProc(ctx, p2, m, mdef111, atk, genDmgFactor, castSkillBase, d as Record<string, unknown>, triggered111Frames);
      }
      return {
        id: m.id,
        death,
        attackResult,
        curHp: m.hp,
        hurt,
        hatredName: '',
        status: 1,
        monsterExp: death ? (mdef111?.exp ?? 0) : 0,
      };
    }).filter(Boolean);
    if (!hasMonsterTarget && castSm.addBuffRandom.length > 0) {
      for (const spec of castSm.addBuffRandom) {
        if (spec.prob >= 1 || rng() < spec.prob) triggeredBuffKeys.push(spec.buffKey);
      }
    }
    const castBody = {
      // r301 官服 wire 形状（7292 帧全量字段普查）：官服 111 只写
      //   id/skillId/actors/selfX/selfY/releaseX/releaseY/targetX/targetY/dir/time/attackType/
      //   startSing/transient/targetId/castingTime/needChong/targetPixesX/targetPixesY/skillEffectId，
      //   从不写 source/isTrigger/buffCount（field 4/18/19 wire 全无）。blankResp 的全 0 预填会把
      //   这三个 0 显式写上 wire（protobufjs 对显式 0 也编码），与官服字节形状不符 → 改为
      //   「官服出现过的字段 ⊕ 请求回显(respOnly) ⊕ 结算结果」构造，不再用 blankResp 展开。
      ...(respOnly(111, d) ?? {}),
      id: ctx.player.id,
      // 官服 111 每一帧都带 startSing（7292/7292，值域 -1/0/1）；请求没带时默认 -1（Normal），
      // 否则客户端 SkillControl.useSkillResp 首行 setValue(net_skill_status, undefined) 会把动作整包丢掉。
      startSing: Number(d?.startSing ?? -1),
      transient: Number((d as any).transient ?? 0),
      needChong: Number((d as any).needChong ?? 0),
      targetPixesX: Number((d as any).targetPixesX ?? 0),
      targetPixesY: Number((d as any).targetPixesY ?? 0),
      skillEffectId: '',
      ...(actors.length ? { attackType: targets.some((id) => ctx.monsters.has(id)) ? 1 : 0 } : {}),
      time: Date.now(),
      actors,
    };
    // r320：施法者**只收一帧**（客户端 doRequestSkill 不本地预播动作，重复帧会重播 VFX/CD/音效）。
    // 同场景旁观者收同一份 body（uuid=0），他们靠这一帧播对手技能 + 刷怪物血条。
    // 21G：术士召唤技能先刷出召唤物（S2C_46），再回 111 —— client-hot/SkillControl.ts:17133
    //   playPetsAction 在 111 到达时按 SkillData.petAction（召唤类='appear'）找**已存在**的 follower，
    //   反序就只能看到站桩，出场动作丢失。
    try { onSummonCast(ctx, castSkillId); } catch (e) { ctx.log('SUMMON ERROR ' + (e as Error).message); }
    ctx.send(111, castBody, 0, uuid);
    for (const q of sceneOthers(ctx, ctx.px, ctx.py)) q.send(111, castBody, 0, 0);
    // batch46D1：伙伴回血后推 S2C_11（hp+mp 一起，形状对齐官服 f1012 常见帧；仅真实变化才推）。
    for (const h of healedCompanions) pushCompanionAttrs(ctx, h.owner, h.companion, ['hp', 'mp']);
    // 技能增益 buff（如 20005001 aszh / 20007001 ryhj / 100002001 邪甲术）：推 S2C_112 + 属性快照。
    // r399 Batch 21E：真机自动战斗走 client-hot/SkillControl.ts 的 `ut.doRequestSkill(c, a, !1)`，
    //   a = selectNearestTarget() 的**怪物**；SkillNetworkManager.doRequestSkill 无条件 `M.targetId = e.id`
    //   （只有 mainAttrScope=T0 的 targetList 是自己的 id）⇒ 服务端 targets 里恒有怪 ⇒ 旧条件
    //   `!targets.some(monsters.has)` 把**所有自身增益技能**的 112 帧全吃掉，客户端 buffSkillId 永远空
    //   ⇒ 按 CD 重放。19Q 的探针用 targetId=自己，正好绕过了这条分支，所以只在表解析层被修过。
    //   改法：自身增益型（onlySpell=1 && duration>0）**不看目标**都发帧；其余技能维持旧条件（零回归）。
    {
      const sbf = skillBuffInfo(castSkillId);
      let needSnap = false;
      if (sbf && (sbf.selfBuff || !targets.some((id) => ctx.monsters.has(id)))) {
        const { wireMs, timerMs } = buffWireTimings(sbf.durationMs, sbf.tId, tbCast, TIME_SCALE);
        // 非友方技能维持原口径，只给施法者推 buff。
        if (!friendlySkill) { pushBuff(ctx, sbf.tId, wireMs, sbf.baseSkillId, castSkillId, timerMs); needSnap = true; }
        // Batch 46C：友方技能 buff 下发给 targetList 里的同图队友/伙伴；T0 群体光环按表内半径扩到范围内友方。
        const selfEntity: FriendlyEntity = { kind: 'player', id: ctx.player.id, hp: ctx.hp, maxHp: ctx.maxHp, ctx };
        const recipients: FriendlyEntity[] = [];
        const seenRecipients = new Set<string>();
        const addRecipient = (e: FriendlyEntity | null) => {
          if (e && !seenRecipients.has(e.id)) { seenRecipients.add(e.id); recipients.push(e); }
        };
        if (friendlySkill) {
          for (const tid of targets) {
            if (tid === ctx.player.id) addRecipient(selfEntity);
            else if (!ctx.monsters.has(tid)) addRecipient(friendlyEntityOf(ctx, tid));
          }
          if (castSkillRow && castSkillRow.mainAttrScope === 'T0'
            && /周围|范围/.test(castSkillRow.desc1) && /友方/.test(castSkillRow.desc1)) {
            const sc = parseScopePars(castSkillRow.scopeParsRaw);
            if (sc.radiusCells > 0) for (const e of nearbyFriendlyEntities(ctx, sc.radiusCells)) addRecipient(e);
          }
          if (sbf.selfBuff || recipients.length === 0) addRecipient(selfEntity);
        }
        for (const rec of recipients) {
          if (rec.kind === 'player' && rec.ctx === ctx) {
            pushBuff(ctx, sbf.tId, wireMs, sbf.baseSkillId, castSkillId, timerMs);
            needSnap = true;
          } else if (rec.kind === 'player' && rec.ctx) {
            pushBuff(rec.ctx, sbf.tId, wireMs, sbf.baseSkillId, castSkillId, timerMs, ctx.player.id);
            pushFullPlayerSnapshot(rec.ctx);
          } else if (rec.kind === 'companion' && rec.owner && rec.companion) {
            pushBuffToCompanion(ctx, rec.owner, rec.companion, sbf.tId, wireMs, sbf.baseSkillId, castSkillId, timerMs, ctx.player.id);
          }
        }
      }
      if (emzhActive) {
        if (removeBuff?.(ctx, 'emzh')) needSnap = true;
        ctx.send(114, { intValue: 0, intValue2: 0, strValue: castSkillBase, strValue2: '1' }, 0, 0);
      }
      if (triggeredBuffKeys.length > 0) {
        for (const bKey of new Set(triggeredBuffKeys)) {
          if (applyTriggeredBuff(ctx, bKey, castSkillBase, castSkillId, tbCast)) needSnap = true;
        }
      }
      if (castSkillRow && castSkillRow.skillPosition.includes('驱散') && disperseBuffsFn) {
        if (disperseBuffsFn(ctx, 1, 1) > 0) needSnap = true;
      }
      if (needSnap) pushFullPlayerSnapshot(ctx);
      if (triggeredSkillResets.length > 0) {
        const uniqResets = [...new Set(triggeredSkillResets)];
        for (const sid of uniqResets) scClearByBaseId(ctx.player, sid);
        ctx.send(115, { strs: uniqResets }, 0, 0);
      }
      for (const tf of triggered111Frames) {
        ctx.send(111, tf.body, 0, 0);
        for (const q of sceneOthers(ctx, ctx.px, ctx.py)) q.send(111, tf.body, 0, 0);
      }
    }
    // 第 194 轮 M1-a：120 当前剩余 CD（旧表没有 resp，只能 HOT 下发）
    if (castCdMs > 0) {
      ctx.push(120, { strValue: castSkillId, intValue: castCdMs }, 0, uuid);
    }
    // 第 194 轮 M1-a：31 陷阱实体。模板 = 'trap'+realId，命中 TrapData 才发；
    // 台账按地图保存，同一张图的其他在线玩家也收一帧（客户端 addTraps 按 id 去重）。
    {
      const mapId = String(ctx.player.mapId ?? '');
      // r383 Batch 20C（v01 实测 hit=0 的根因）：C2S_111 的 releaseX/Y 是**像素**（client SkillNetworkManager.doRequestSkill
      //   `releaseX:N.x, releaseY:-N.y`，N = 自身 node.position，或 releaseRule==1 时的目标位置；圣焰 SkillData/TrapData
      //   releaseRule 均空 ⇒ 落在**施法者自己脚下**，与 desc1「自身周围15码」一致，不是目标坐标）。
      //   - S2C_31 的 x/y 要给**逻辑格**（ThingTrap.init → setLogicPos(net_x, net_y)，特效位置 logicPos2PixesPos）；
      //   - 周期伤害用像素判距（trapdotrun.ts），像素原样传入。19Y 把像素当格用，31 落在 7890,4050 格（地图外，火圈不可见）。
      const rawRX = (d as any).releaseX ?? (d as any).selfX;
      const rawRY = (d as any).releaseY ?? (d as any).selfY;
      // 请求没带坐标（旧探针/异常客户端）⇒ 退回施法者当前格心，避免落到 0,0
      const relPx = rawRX === undefined || rawRX === null
        ? cellCenterPx(ctx.px, ctx.py)
        : { x: Math.abs(Number(rawRX) || 0), y: Math.abs(Number(rawRY) || 0) };
      const relCell = pxToCell(relPx.x, relPx.y);
      const tx = relCell.x;
      const ty = relCell.y;
      const trap = tpAdd(mapId, ctx.player.id, castSkillId, tx, ty, Number((d as any).dir ?? 0));
      if (trap) {
        const trapBody = wvAroundTrap([trap]);
        ctx.send(31, trapBody, 0, uuid);
        for (const c of liveCtxs) {
          if (c.connId === ctx.connId) continue;
          if (!c.player || c.player.mapId !== mapId) continue;
          c.send(31, trapBody, 0, 0);
        }
        ctx.log('TRAP 31 ' + trap.templateId + ' id=' + trap.id + ' at cell ' + tx + ',' + ty + ' (release px ' + relPx.x + ',' + relPx.y + ')');
      }
      // r381 Batch 19Y：地面周期伤害（圣焰 60004x）。19U 诊断坐实「只发陷阱实体、零周期伤害」，
      //   SkillData.desc1 要求「每秒 s1攻击强度+s2 点，持续 3 秒」。周期参数解析见 trapdot.ts
      //   （duration/interval 两列在 60004x 是空的，只能从文案反解 ⇒ inferred）。
      //   定时器挂模块级注册表（不是 scene.timers，19J 教训），玩家离场由 dotReleaseOwner 显式清理。
      const dot = dotAdd(ctx.player.id, mapId, String(ctx.scene?.key ?? ''), castSkillId, relPx.x, relPx.y, Number((d as any).dir ?? 0), Date.now(), talentBuffTimeOf(ctx.player, castSkillBase));
      if (dot) ctx.log('DOT ADD ' + dot.info.realId + ' id=' + dot.id + ' r=' + dot.info.radiusCells + 'c n=' + dot.info.maxTargets
        + ' ' + dot.info.intervalMs + 'ms x' + (dot.info.durationMs / dot.info.intervalMs) + (dot.info.inferred ? ' (timing inferred from desc1)' : ''));
    }
    for (const a of actors as any[]) {
      if (!a.death) continue;
      onMonsterDead(ctx, a.id);
    }
    for (const tf of triggered111Frames) {
      if (tf.deadId) onMonsterDead(ctx, tf.deadId);
    }
  },

};

export function registerCombatScene(deps: CombatSceneDeps): void {
  SPAWNS = deps.SPAWNS;
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  armGuaJiStop = deps.armGuaJiStop;
  broadcastArenaRank = deps.broadcastArenaRank;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  equipLvOf = deps.equipLvOf;
  dailyPush = deps.dailyPush;
  enterMapAt = deps.enterMapAt;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  liveCtxs = deps.liveCtxs;
  pushAttrs = deps.pushAttrs;
  pushBuff = deps.pushBuff;
  hasBuff = deps.hasBuff;
  removeBuff = deps.removeBuff;
  disperseBuffsFn = deps.disperseBuffs;
  hasControlBuff = deps.hasControlBuff;
  pushFullPlayerSnapshot = deps.pushFullPlayerSnapshot;
  pushGoldAll = deps.pushGoldAll;
  pushMoneyAll = deps.pushMoneyAll;
  pushWalletAll = deps.pushWalletAll;
  onSummonCast = deps.onSummonCast;
  revivePlayer = deps.revivePlayer;
  sceneOthers = deps.sceneOthers;
  world = deps.world;
  // r381 Batch 19Y：地面周期伤害的宿主能力（只用已注入的 4 个 deps，不新增 ServerDeps 字段）。
  dotBindHost({
    ctxsOfPlayer: (id: string) => ctxsOfPlayer(id),
    sceneOthers: (c: Ctx, x: number, y: number) => sceneOthers(c, x, y),
    onMonsterDead: (c: Ctx, id: string) => onMonsterDead(c, id),
  });
  registerHandlers(handlers, 'modules/combat_scene.ts');
}

// P5-1：clearGuaJiInfo/clearGuaJiStop 同时被 index（定时器）与 auth（clearLoginTimers）调用，
// 以文件末尾 export 保持两个函数声明行逐字不变（与 wallet.ts 同一做法）。
export { clearGuaJiInfo, clearGuaJiStop, guaJiInfoBody };

// P5-4 S6：index 仍需调用（玩家 Tick 的 AOI 补怪 / 剧情血线），文件末尾 export 保持声明行逐字不变。
export { aoiEnabledFor, aoiRingPos, monsterMsg, onMonsterDead, plotPushOnHp, pushProgressTasks, resyncBossInfoIfPending };
