// 副本/房间/组队模块（165 个 C2S 号）：副本列表与进入、房间创建/申请/加入/踢出/解散、准备/开本/结算、
// 组队副本与团本匹配、大秘境/幻境/魔塔/年兽、首通与亲交领取、战利品分配（203/218）、幻境战场与多人联机房间。
//
// 与 combat_scene 的边界（见 docs/refactor-modules-plan.md §13）：地图实例/AOI/刷怪与击杀结算在 combat_scene，
// 本模块只经 deps 调 enterMapAt，副本视野/副本图判定/房间清理直接 import modules/shared/fuben/copyview.ts；
// 两模块互不 import（r344 S5/S6 起，房间生命周期与视图扇出都已在本模块内）。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 1833 重复键：只搬生效项（原 index.ts 表内第 2 处），第 1 处死代码在本次迁移中删除（对象字面量 last-wins，不可达）。
import { type Ctx, type Handler } from '../../core/types.ts';
import { readFileSync } from 'node:fs';
import type { ServerDeps } from '../../core/deps.ts';
import { grantKindOf } from '../../core/grant.ts';
import { bossListOf } from './fubenconfig.ts';
import { buildBossInfo323 } from '../shared/fuben/bossinfo323.ts';
import { registerHandlers } from '../../core/router.ts';
import { a7FubenEndTimePayload, a7GuildLongPopPayload, a7MotaKickPayload } from '../shared/activity/actpush7.ts';
import { b4MotaLuanRuAmount } from '../shared/misc/b4misc.ts';
import { bfEnterScene, bfKillPayload } from '../shared/activity/bfscene.ts';
import {
  boxListBody,
  copyViewBody,
  curSeason,
  daMiJingBody,
  fubenRowOf,
  nianShouBody,
  seasonBody,
  teamFubenBody,
  type CopyViewBody,
  type CopyViewOpts,
  type ScenePeer,
} from '../shared/fuben/copyscene.ts';
import {
  dmjAchClaim,
  dmjAchPayload,
  dmjBossInfoPayload,
  dmjParseRewards,
  dmjRankPayload,
  dmjReadyMs,
  dmjWeekPayload,
} from './damijing.ts';
import { fbFreeConsume, fbFreeGate } from '../shared/fuben/fbfree.ts';
import { broadcastCopyViewAt, isCopyMap, leaveRoomInstanceOnExit } from '../shared/fuben/copyview.ts';
import {
  fcClaimFirstClear,
  fcQingJiaoClaim,
  fcQingJiaoClaimAll,
  fcQingJiaoList,
  fcYiJianQingJiaoPayload,
} from './fubenclaim.ts';
import {
  fwClaimKey,
  fwClaimed,
  fwDay,
  fwIsTeamMap,
  fwMarkClaimed,
  fwOtherRewardPayload,
  fwRewardItems,
  fwSettlePayload,
} from './fubenewai.ts';
import {
  ff348Plan,
  ffAllocApply,
  ffAllocStateOf,
  ffFollowTarget,
  ffKuafuExpPayload,
  ffMapVerNum,
  ffMinRoom,
  ffParse342,
  ffParse347,
  ffParse348,
  ffReadyTeamPayload,
  ffStartRoomCheck,
  ffSweepReward,
  ffConsumeFubenTickets,
  ffZhanlingRedList,
  teamFubenStatusRowsFor,
  type FfAllocState,
} from './fubenflow.ts';
import { npcStatusPayload } from './fubennpc.ts';
import {
  fpAllocView,
  fpAllocationItem,
  fpAllocationLog,
  fpAllocationRst,
  fpCopyMapSettle,
  fpGuildBossEnd,
  fpHeroDWLoot,
  fpIsGuildBossMap,
  fpRoom,
  fpTeamFubenStatus,
} from './fubenpush.ts';
import {
  mjMaxCeng,
  mzAdd,
  mzEnd,
  mzRemove,
  mzStart,
  mzTeamPayload,
  partnersPayload,
  setProgramIndex,
  skillYuShePayload,
} from './fubenroom.ts';
import { fsBody } from './fubenstat.ts';
import { gmSweepCheck } from '../shared/misc/gmisc.ts';
import { glDmgOf, glSceneOfMap } from '../guild/guildlong.ts';
import { guildPeers } from '../guild/guildsync.ts';
import {
  hjEnter,
  hjInfoPayload,
  hjIsSceneMap,
  hjMapName,
  hjOpenNow,
  hjPlayerMap,
  hjPosPayload,
  hjSceneLeft,
  hjPowerPayload,
  hjSetScene,
  hjTaskClaim,
  hjTaskPayload,
  hjTasks,
  hjTeamDrop,
  hjTeamJoin,
  hjTeamOf,
  hjToggleGuildAtt,
  hjXianPayload,
} from './hjzc.ts';
import { hjFloorOf, hjMonsterPayload } from './huanjing.ts';
import { mhWordBossPayload } from '../shared/misc/mainuihand.ts';
import { getMap } from '../../core/maps.ts';
import { hjParseJoin, hjValidMap } from '../shared/activity/miscact.ts';
import {
  MOTA_NOTICE_JOIN_OK,
  MOTA_NOTICE_JOIN_REJECT,
  MOTA_NOTICE_JOIN_REMOVE,
  motaActivityPayload,
  motaApply,
  motaApplyIds,
  motaBossPayload,
  motaBroadcastPayload,
  motaEmptyState,
  motaMemberView,
  motaNoticePayload,
  motaKillRankPayload,
  motaPlayerInfoPayload,
  motaPosPayload,
  motaSettlePayload,
  motaSign,
  motaStateOf,
  motaTeamPayload,
  type MotaPeer,
} from '../shared/guild/mota.ts';
import { mpJoin, mpLeave } from '../../core/multiplayer.ts';
import { mzStatPayload } from './mzstat.ts';
import { psSet } from '../shared/partner/partnerslot.ts';
import { onlineIds } from '../social/logic.ts';
import { applyExp, applyLevelCaps, attrsOf } from '../../core/progress.ts';
import { P } from '../../core/proto-adapter.ts';
import {
  addRobotToRoom,
  allRooms,
  applicantsOf,
  applyToRoom,
  createRoom,
  dealApplies,
  getRoom,
  groupPlayers,
  isAllReady,
  isMember,
  kickFromRoom,
  leaveRoom,
  memberOf,
  partnerCatalog,
  partnerPlayers,
  removeRobotFromRoom,
  removeRoom,
  roomPayload,
  setFollow,
  setReadyOf,
  type RoomState,
} from '../shared/room/rooms.ts';
import { roomPeers } from '../shared/room/roomsync.ts';
import { isVirtualItem } from '../shared/shop/shop.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { scaleGoldMoney, scaleGold } from '../../core/rates.ts';
import {
  tfbMatchCancel,
  tfbMatchStart,
  tfbProgramOf,
  tfbReadyMs,
  tfbSetProgram,
  tfbStatusPayload,
} from './teamfb.ts';
import {
  tbDonate,
  tbDonateType,
  tbEnsureAccountShared,
  tbGiftClaim,
  tbGiftPayload,
  tbOpenPayload,
  tbPanelPayload,
  tbRankClaim,
  tbRankPayload,
  tbSignAwardClaim,
  tbSignClaim,
  tbSignPayload,
  tbSyncAccountShared,
  tbTaskClaim,
  tbZhanlingClaim,
} from './tuanben.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 21 个字段（register 参数类型；纯类型，零运行时）。 */
type FubenRoomDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addCangPinItem'
  | 'addItemToBag'
  | 'pushWalletAll'
  | 'revivePlayer'
  | 'boughtFund'
  | 'consumeItems'
  | 'countItem'
  | 'ctxsOfPlayer'
  | 'enterMapAt'
  | 'equipLvOf'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'guildViews'
  | 'hjViewPlayer'
  | 'liveCtxs'
  | 'motaTickNotice'
  | 'pushBag0'
  | 'pushItemStock'
  | 'scenePeersOf'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as FubenRoomDeps['ackCode'];
let addCangPinItem = null as unknown as FubenRoomDeps['addCangPinItem'];
let addItemToBag = null as unknown as FubenRoomDeps['addItemToBag'];
let pushWalletAll = null as unknown as FubenRoomDeps['pushWalletAll'];
let revivePlayer = null as unknown as FubenRoomDeps['revivePlayer'];
let boughtFund = null as unknown as FubenRoomDeps['boughtFund'];
let consumeItems = null as unknown as FubenRoomDeps['consumeItems'];
let countItem = null as unknown as FubenRoomDeps['countItem'];
let ctxsOfPlayer = null as unknown as FubenRoomDeps['ctxsOfPlayer'];
let enterMapAt = null as unknown as FubenRoomDeps['enterMapAt'];
let equipLvOf = null as unknown as FubenRoomDeps['equipLvOf'];
let grantFwItem = null as unknown as FubenRoomDeps['grantFwItem'];
let grantSignItems = null as unknown as FubenRoomDeps['grantSignItems'];
let guildViews = null as unknown as FubenRoomDeps['guildViews'];
let hjViewPlayer = null as unknown as FubenRoomDeps['hjViewPlayer'];
let liveCtxs = null as unknown as FubenRoomDeps['liveCtxs'];
let motaTickNotice = null as unknown as FubenRoomDeps['motaTickNotice'];
let pushBag0 = null as unknown as FubenRoomDeps['pushBag0'];
let pushItemStock = null as unknown as FubenRoomDeps['pushItemStock'];
let scenePeersOf = null as unknown as FubenRoomDeps['scenePeersOf'];
let world = null as unknown as FubenRoomDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 189：玩家级副本领取账本（324 首杀 + 325/339 亲交）。老档没有该字段 → 惰性建空对象。 */
function claimStateOf(p: PlayerRecord): {
  claimed?: Record<string, true>;
  qingjiao?: Record<string, { count: number; done: boolean }>;
} {
  if (!p.fubenClaim) p.fubenClaim = {};
  return p.fubenClaim;
}

/**
 * batch47：本连接当前的 323 状态位（combat_scene 的 bossInfo323 与这里共用 buildBossInfo323）。
 *
 * 为什么 324 要自己算一份：324 的 resp 是 null，客户端只能靠 S2C_323 的 BossInfo.firstKill 刷新
 * 目标列表红点（client-hot/FubenManager.ts getBossIsFirstKill + FubenView RedDot.forcedShow）。
 * 旧实现「领到奖」与「离开副本后在城里补领」两条路径都不推 323（或只推全 2/0），
 * 于是「领了首杀但 ! 还在」——这正是用户实测「开完箱图标一直带 !」的第二半原因。
 */
function bossInfo323RowsOf(ctx: Ctx, p: PlayerRecord, mapId: string): ReturnType<typeof buildBossInfo323> {
  const bosses = bossListOf(mapId);
  const st = p.fubenClaim as { claimed?: Record<string, true>; firstKillPaid?: Record<string, true>; firstKillDoneDay?: Record<string, string> } | undefined;
  const pid = String(p.id ?? '');
  const today = new Date().toISOString().slice(0, 10);
  const dead = new Set<string>();
  for (const m of ctx.monsters.values()) if (m.dead) dead.add(String(m.tId ?? ''));
  const opened = new Set<string>();
  const boxes = ctx.scene?.bossBoxes ?? (ctx as unknown as { bossBoxes?: Map<string, { bossId: string; opened: boolean }> }).bossBoxes;
  if (boxes) for (const b of boxes.values()) if (b.opened) opened.add(b.bossId);
  const paid = new Set<string>();
  for (const bid of bosses) {
    if (st?.claimed?.[pid + '|' + bid] || st?.firstKillPaid?.[bid] === true || st?.firstKillDoneDay?.[bid] === today) paid.add(bid);
  }
  return buildBossInfo323({ bosses, dead, opened, paid });
}

/** 视野载荷的上下文参数：楼层/队长/挑战标记来自房间态，击杀数取自场景共享怪表。 */
function copyViewOptsOf(ctx: Ctx): CopyViewOpts {
  const room = ctx.roomId ? getRoom(ctx.roomId) : null;
  const mapId = String(ctx.player?.mapId ?? '');
  const bossSet = new Set(fubenRowOf(mapId)?.boss ?? []);
  const dead = [...ctx.monsters.values()].filter((m) => m.dead);
  return {
    floor: Number(room?.ceng ?? 0) || 0,
    leaderId: String(room?.leaderId ?? ctx.player?.id ?? ''),
    isChallenge: Number(room?.isChallenge ?? 0) || 0,
    bossKill: dead.filter((m) => (bossSet.size ? bossSet.has(String(m.tId ?? '')) : /^Bs/.test(String(m.tId ?? '')))).length,
    monsterKill: dead.length,
  };
}

function fbAllocBattleKey(ctx: Ctx, p: PlayerRecord): string {
  const roomId = String(ctx.roomId ?? "");
  return roomId ? "room:" + roomId : "solo:" + String(p.id) + ":" + String(p.mapId ?? "");
}

/** RoomState.members 是 RoomMember[]，而 fubenflow 的 FfRoomSlim 要 string[]（成员 id）—— 必须适配，
 *  否则 includes(playerId) 恒 false，347 永远回 not_member、348 永远 code=-1。 */
function fbRoomSlim(room: RoomState | null | undefined) {
  if (!room) return null;
  return {
    roomId: room.roomId,
    mapId: room.mapId,
    leaderId: room.leaderId,
    members: room.members.map((m) => String(m.id)),
    rejects: room.rejects,
    startedAt: room.startedAt,
  };
}

/** 本地已配置的副本 id 列表（server/data/fuben.json 的键） */
function fubenIds(): string[] {
  try {
    const raw = JSON.parse(readFileSync(new URL('../../../data/fuben.json', import.meta.url).pathname, 'utf8'));
    return Object.keys(raw ?? {});
  } catch {
    return [];
  }
}

/** 189：把 fc* 得到的 {tempId,count} 行真正入库。口径与 grantReward 一致：
 *  I 前缀 / 装备 → addItemToBag（自动推 S2C_10 增量，I 还带 S2C_33 获得提示）；
 *  10010 → 经验；10011/10002 → 钱；10003 → 金；其余数字 id 跳过（10009 之类是伪 id，塞进背包会变砖）。 */
function grantDropRows(ctx: Ctx, rows: Array<{ tempId: string; count: number }>): void {
  const p = ctx.player;
  if (!p) return;
  let touched = false;
  for (const row of rows) {
    const tempId = String(row.tempId ?? '').trim();
    const count = Math.max(1, Math.floor(Number(row.count) || 0));
    if (!tempId) continue;
    switch (grantKindOf(tempId)) {
      case 'exp':
        applyExp(p, count); // 21B：经验必须过 maxLvOf 闸门
        break;
      case 'money':
        p.money += scaleGoldMoney(count);
        touched = true;
        break;
      case 'gold':
        p.gold += scaleGold(count);
        touched = true;
        break;
      case 'huan':
      case 'rep':
      case 'contrib':
      case 'wallet':
      case 'item':
        grantFwItem(ctx, tempId, count);
        break;
      default:
        ctx.log('GRANT DROP ' + (p.name ?? '-') + ' item=' + tempId + ' n=' + count);
        break;
    }
  }
  // 第 228 轮：原实现改完钱袋不推送（调用方 324/325/339 只回 ack），首杀/亲交领到 `10002,100` 时 HUD 不动。
  if (touched) pushWalletAll(ctx, p);
}

/** 年兽/特殊副本倒计时族（752/1417/1496/1642/1786/1822/1843）：载荷同构，只是 msgId 不同。 */
function replyNianShou(ctx: Ctx, msgId: number, uuid: number): void {
  const mapId = String(ctx.player?.mapId ?? '');
  const body = nianShouBody(mapId);
  // 第 184 轮：七个年兽/特殊副本号共用同一 body，但必须写字面量发送点，
  // 否则覆盖率门禁看不到（变量 msgId 不计入 s2cSent）。
  switch (msgId) {
    case 752: ctx.send(752, body, 0, uuid); break;
    case 1417: ctx.send(1417, body, 0, uuid); break;
    case 1496: ctx.send(1496, body, 0, uuid); break;
    case 1642: ctx.send(1642, body, 0, uuid); break;
    case 1786: ctx.send(1786, body, 0, uuid); break;
    case 1822: ctx.send(1822, body, 0, uuid); break;
    case 1843: ctx.send(1843, body, 0, uuid); break;
    default: ctx.send(msgId, body, 0, uuid); break;
  }
  // 第 189 轮 Batch-A7：1796 副本结束时间（客户端 Number(str) - 1e3*svrSec，str 必须 13 位毫秒）。
  // nianShouBody.closeTime 是「剩余秒数」，这里换算成绝对毫秒；取不到正数就不发（不编倒计时）。
  {
    const closeSec = Number((body as { closeTime?: unknown }).closeTime ?? 0);
    if (Number.isFinite(closeSec) && closeSec > 0) {
      const end = a7FubenEndTimePayload(Date.now() + closeSec * 1000);
      if (end.ok) ctx.push(1796, end.body, 0, 0);
      else ctx.log('A7 1796 skip map=' + mapId + ' ' + end.reason);
    } else ctx.log('A7 1796 skip map=' + mapId + ' no-close-time');
  }
  ctx.log("NIANSHOU " + msgId + " map=" + mapId);
}

/** 房间状态推送用的 msgId：按房间地图家族选（团本 T_f* → 703，英雄/普通副本 → 303）。
 * 客户端 FubenRoomDlg/FubenManager 只监听 303，TeamFubenManager/TeamFubenRoomDlg 只监听 703。 */
function roomPushId(mapId?: string): number {
  if (mapId !== undefined && !fwIsTeamMap(String(mapId ?? ''))) return 303;
  return 703;
}

function sendRoomList(ctx: Ctx, uuid: number, mapId: string): void {
  const list = allRooms()
    .filter((r) => !mapId || r.mapId === mapId)
    .map((r) => roomPayload(r));
  // 301 与 701 共用 RoomList 结构，按调用方 msgId 字面量回（第 184 轮门禁字面量化）。
  const body = { mapId, room: list };
  const msgId = ctx.lastMsgId === 701 ? 701 : 301;
  if (msgId === 701) ctx.send(701, body, 0, uuid);
  else ctx.send(301, body, 0, uuid);
  ctx.log(`ROOM LIST ${msgId} map=${mapId || '*'} n=${list.length}`);
}

// ── P5-4 S5：副本房间域从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 第 83 轮：魔塔同会在线成员（含自己）——1403/1418/1422/1424/1164 的名册与位置来源 */
function motaPeerList(ctx: Ctx): MotaPeer[] {
  const gid = ctx.player?.guild?.id ?? '';
  const peers = gid ? guildPeers(liveCtxs, gid, [ctx]) : [ctx];
  const out: MotaPeer[] = [];
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    out.push({ player: q as unknown as MotaPeer['player'], x: Number(c.px ?? 0), y: Number(c.py ?? 0), itemFlag: 0 });
  }
  return out;
}

/** 第 170 轮：按 id 取 ViewPlayer——在线用真实视图，离线名册成员用公会成员记录拼最小视图。
 *  1403{it:1} 只发待审申请人、{it:0} 只发名册，不再把整个在线公会成员都当申请列表
 *  （旧实现在 >=2 人同时在线时申请红点恒亮）。 */
function motaViewsByIds(ctx: Ctx, ids: string[]): Record<string, unknown>[] {
  const want = ids.map(String).filter((x) => x !== '');
  if (!want.length) return [];
  const online = guildViews(ctx);
  const members = ctx.player?.guild?.members ?? [];
  const out: Record<string, unknown>[] = [];
  for (const id of want) {
    const v = online.find((x) => String((x as any)?.playerMsg?.id ?? '') === id);
    if (v) {
      out.push(v);
      continue;
    }
    const m = members.find((x) => x.id === id);
    if (m) out.push(motaMemberView(m) as unknown as Record<string, unknown>);
  }
  return out;
}

/** 第 83 轮：魔塔报名/阶段变化后按公会扇出 1401（GuildMoTaManager.dealMsg_1401 只吃 code=0） */
function broadcastMota(guildId: string, trigger: Ctx): void {
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const st = motaStateOf(q);
    if (!st) continue;
    c.send(1401, motaActivityPayload(q, st, q.guild?.members.length ?? 1), 0, 0);
    n++;
  }
  if (n) trigger.log('MOTA SYNC -> ' + n + ' peer(s) guild=' + guildId);
}

/** 1416 只发给当事人（入队成功 / 被拒 / 被移出三类走这里）。 */
function motaNoticeOne(playerId: string, kind: number, trigger?: Ctx): void {
  const sid = String(playerId ?? '');
  if (!sid) return;
  const body = motaNoticePayload(kind, 0);
  let n = 0;
  for (const c of ctxsOfPlayer(sid)) if (c.player) { c.push(1416, body, 0, 0); n++; }
  if (trigger) trigger.log('MOTA NOTICE 1416 one kind=' + kind + ' pid=' + sid + ' -> ' + n);
}

/** 第 81 轮：副本房间家族的共用动作（784/791/797 在 msgmap 里都没有响应类型，客户端只看 code）。
 * FubenRoomDlg 监听 S2C_308/309/797 的 0==code 关界面，所以当事人一律补推 S2C_308。 */
function fubenDissolve(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  if (ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  for (const c of peers) {
    c.roomId = '';
    c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
  }
  removeRoom(room.roomId);
  ctx.roomId = '';
  mpLeave(ctx);
  ctx.log("FUBEN ROOM DISSOLVE " + room.roomId + " by " + (ctx.player?.name ?? '?') + " peers=" + peers.length);
}

/** 退出房间（自己）或踢人（房主）：离开者收 S2C_308 关界面，房主离队则整房解散。 */
function fubenExit(ctx: Ctx, room: RoomState, targetId: string, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  const target = String(targetId || meId);
  if (!target) return ackCode(ctx, msgId, -1, uuid);
  if (target !== meId && ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  const { dissolved } = leaveRoom(room, target);
  for (const c of ctxsOfPlayer(target)) {
    c.roomId = '';
    c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: target }, 0, 0);
  }
  if (dissolved) {
    for (const c of peers) {
      c.roomId = '';
      c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
    }
    removeRoom(room.roomId);
    ctx.roomId = '';
    mpLeave(ctx);
    ctx.log("FUBEN ROOM DISSOLVE " + room.roomId + " (leader left) peers=" + peers.length);
    return;
  }
  if (target === meId) {
    ctx.roomId = '';
    mpLeave(ctx);
  }
  broadcastRoom(room, ctx);
  maybeLaunchRoom(room, ctx);
  ctx.log("FUBEN ROOM " + msgId + " LEAVE " + room.roomId + " " + target + " (" + room.members.length + "/" + room.playersNum + ")");
}

/** 房内全员准备就绪后统一切入 `${mapId}#r:${roomId}`（保留 c.roomId）。 */
function maybeLaunchRoom(room: RoomState, trigger?: Ctx): boolean {
  if (!room.startedAt || room.launchedAt) return false;
  const def = getMap(room.mapId);
  if (!def) return false;
  if (!isAllReady(room, onlineIds())) return false;
  room.launchedAt = Date.now();
  const peers = roomPeers(liveCtxs, room.roomId, trigger ? [trigger] : []);
  for (const c of peers) {
    c.roomId = room.roomId;
    enterMapAt(c, room.mapId, def.x, def.y, 0);
  }
  trigger?.log(`ROOM LAUNCH ${room.roomId} map=${room.mapId} peers=${peers.length}`);
  return true;
}

/** 开始副本（309/709/797 StartGame）：清准备列表并置 startedAt + join=1，扇通知后刷房态，等全员点准备切图。 */
function fubenStart(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  if (ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  if (ctx.player) {
    const tk = ffConsumeFubenTickets(ctx.player, room.mapId, Number(room.allocationType ?? 0) === 3);
    if (!tk.ok) {
      ctx.log(`FUBEN ROOM START DENY ${room.roomId} ${ctx.player.name} map=${room.mapId} reason=no-ticket`);
      return ackCode(ctx, msgId, -1, uuid);
    }
    if (tk.consumed.length) {
      for (const c of tk.consumed) pushItemStock(ctx, ctx.player, c.tempId);
      world.save();
    }
  }
  room.startedAt = Date.now();
  room.launchedAt = 0;
  room.join = 1;
  room.ready = [];
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  if (msgId === 309) {
    for (const c of peers) c.push(309, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  } else if (msgId === 709) {
    for (const c of peers) c.push(709, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  } else {
    for (const c of peers) c.push(797, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  }
  broadcastRoom(room, ctx);
  ctx.log("FUBEN ROOM START " + room.roomId + " msg=" + msgId + " map=" + room.mapId + " ceng=" + Number(room.ceng ?? 0) + " peers=" + peers.length);
}

/** 申请/加入（783 带密码加入、785 大秘境申请、322 普通房申请共用）：走 applyToRoom 的统一校验链。
 * 客户端这三个号都不带响应类型，只判 code；成功后再靠 S2C_303（myApplyStatus）刷按钮态。 */
function fubenJoin(ctx: Ctx, room: RoomState, d: Record<string, unknown> | null, msgId: number, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const res = applyToRoom(room, p, {
    pwd: String(d?.pwd ?? ''),
    iszhuzhan: Number(d?.iszhuzhan ?? 0),
    magnificationCount: Number(d?.magnificationCount ?? 0),
  });
  if (res.code !== 0) {
    ctx.log("FUBEN ROOM " + msgId + " DENY " + room.roomId + " " + p.name + " reason=" + res.reason);
    return ackCode(ctx, msgId, res.code, uuid);
  }
  if (res.joined) {
    ctx.roomId = room.roomId;
    mpJoin(ctx);
  }
  ackCode(ctx, msgId, 0, uuid);
  broadcastRoom(room, ctx);
  if (!res.joined) pushFubenApply(room);
  ctx.log("FUBEN ROOM " + msgId + " " + room.roomId + " " + p.name + " -> " + res.reason);
}

/** 大秘境/普通副本的申请红点走 S2C_786（FubenApplyDlg 只听 786；713 是组队副本那条线）。 */
function pushFubenApply(room: RoomState): void {
  const body = { playerInfo: applicantsOf(room) };
  for (const c of ctxsOfPlayer(room.leaderId)) c.push(786, body, 0, 0);
}

/**
 * 第 261 轮：TBC 阵亡面板的「离开」出口（C2S_1502 / C2S_1792，两表都无 req/resp 类型）。
 * 客户端 TBCEveReliveDlg.onExitClick 在 code==0 时把 net_dead 置回 0 并关面板，所以出口必须
 * 带 uuid 回一帧（这里复用 enterMapAt 的 S2C_201，与 C2S_214「退出副本」同一条路径）；
 * 复活本身不带 uuid，避免 22 帧抢走 1502 的回调。
 */
function tbReliveExit(msgId: number, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const from = String(p.mapId ?? '');
  if (ctx.dead) revivePlayer(ctx, 'tb-relive ' + msgId);
  const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
  const oldRoom = String(ctx.roomId ?? '');
  ctx.roomId = undefined;
  enterMapAt(ctx, back, NaN, NaN, uuid);
  leaveRoomInstanceOnExit(ctx, oldRoom);
  if (oldRoom && from !== back) broadcastCopyViewAt(from, oldRoom, String(p.id), String(p.guild?.id ?? ''));
  ctx.log(`TB RELIVE EXIT ${msgId} from=${from} -> ${back}`);
}

/** 203 战利品分配台账（第 189 轮 Batch-C2）：一次副本战斗一个 key。
 *  团队 → room:<roomId>；单刷 → solo:<playerId>:<mapId>。
 *  只服务 218 的「谁已落定」；真发奖走既有 202，不持久化、重启即清。 */
const fbAllocLedger = new Map<string, FfAllocState>();

const FB_ALLOC_TTL_MS = 30 * 60 * 1000;

/** 最后一次选择超过 30 分钟就当新战斗（避免上一局残留把 218 点亮）。 */
function fbAllocStateFresh(key: string): FfAllocState {
  const st = ffAllocStateOf(fbAllocLedger.get(key));
  const last = st.picks.reduce((m, x) => (x.at > m ? x.at : m), 0);
  if (last && Date.now() - last > FB_ALLOC_TTL_MS) {
    fbAllocLedger.delete(key);
    return { picks: [] };
  }
  return st;
}

/** A5 接线用：分配面板里的 playerMsg 要走真实玩家档案（world 只有 byId，没有 players Map）。 */
const fbPlayerOf = (id: string): PlayerRecord | null => world.byId(String(id)) ?? null;

function copyViewPayloadFor(ctx: Ctx): CopyViewBody {
  return copyViewBody(ctx as unknown as ScenePeer, scenePeersOf(ctx) as unknown as ScenePeer[], copyViewOptsOf(ctx));
}

/** 幻境战场队伍载荷（S2C_2099 MzTeam）：playerInfo 按队伍顺序取在线成员的 ViewPlayer，
 * leaderId 恒为队首，time 是本场剩余秒数（客户端 showTeam 直接 setTeamPlayer(e.playerInfo)），mzId = 战场 mapId。 */
function hjTeamBody(mapId: string, self: PlayerRecord | null | undefined): Record<string, unknown> {
  const team = hjTeamOf(mapId);
  const info: unknown[] = [];
  for (const id of team) {
    const c = ctxsOfPlayer(id)[0];
    if (c && c.player) info.push(hjViewPlayer(c.player));
  }
  if (!info.length && self) info.push(hjViewPlayer(self));
  return {
    playerInfo: info,
    leaderId: String(team[0] ?? (self ? self.id : '')),
    time: String(hjSceneLeft(mapId)),
    mzId: mapId,
  };
}

/** 申请列表红点：S2C_713 ApplyRoom 的 playerInfo 非空 → 客户端亮 fubenApply 红点 */
function pushApplyList(room: RoomState): void {
  const body = { playerInfo: applicantsOf(room) };
  for (const c of ctxsOfPlayer(room.leaderId)) c.push(713, body, 0, 0);
}

/** 把一次房间状态变更扇出给同房间的所有在线连接（外加触发者，例如还没入队的申请人）。
 * 每个连接拿到的载荷是「按自己算的」——myApplyStatus 只有申请者本人是 1。 */
function broadcastRoom(room: RoomState, trigger?: Ctx): void {
  const peers = roomPeers(liveCtxs, room.roomId, trigger ? [trigger] : []);
  // 房态推送号：按房间类型（英雄/普通房 303，团本 703）；房间创建时已显式写入 pushId
  const msgId = room.pushId ?? roomPushId(room.mapId);
  for (const c of peers) c.push(msgId, roomPayload(room, String(c.player?.id ?? '')), 0, 0);
  trigger?.log(`ROOM SYNC ${room.roomId} -> ${peers.length} peer(s) via S2C_${msgId}`);
}

const handlers: Record<number, Handler> = {
  301: (d, ctx, uuid) => sendRoomList(ctx, uuid, String(d?.mapId ?? '')),
  701: (d, ctx, uuid) => sendRoomList(ctx, uuid, String(d?.mapId ?? '')),
  // 302 建房（sendMsgCallBack，必须回显 uuid）
  302: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = createRoom(String(d?.mapId ?? p.mapId), memberOf(p), {
      pwd: d?.pwd, allocationType: d?.allocationType, join: d?.join,
      teamMode: Number(d?.teamMode ?? 0),
      // batch62：英雄/普通副本房客户端 FubenRoomDlg/FubenManager 只监听 S2C_303
      pushId: 303,
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(302, roomPayload(room), 0, uuid);
    ctx.log(`ROOM CREATE ${room.roomId} map=${room.mapId} leader=${p.name}`);
  },
  // 303 查房间
  303: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(303, null, -1, uuid);
    ctx.send(303, roomPayload(room), 0, uuid);
  },
  // 304 加入房间（无配对响应 → 推 S2C_303 给申请者与房主）
  304: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return;
    if (!room.members.some((m) => m.id === p.id)) room.members.push(memberOf(p));
    room.applies.set(p.id, 1);
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    broadcastRoom(room, ctx);
    ctx.log(`ROOM JOIN ${room.roomId} ${p.name}（${room.members.length}/${room.playersNum}）`);
  },
  // 305 准备/取消准备（JoinRoom{mapId,roomId,type}；1.0.486 语义 0=准备 / 1=取消；proto3 省略 0）
  305: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 305, -1, uuid);
    // 两表的 305 请求类型都是 JoinRoom{mapId,roomId,pwd,type}：只读 roomId/type，
    // 没带 roomId 时按本连接当前房兜底（客户端正常路径一定带）。
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room || !isMember(room, p.id)) return ackCode(ctx, 305, -1, uuid);
    const rawType = d?.type !== undefined ? Number(d.type) : 0;
    const ready = setReadyOf(room, p.id, rawType);
    ackCode(ctx, 305, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`ROOM READY ${room.roomId} ${p.name} -> ${ready}`);
    maybeLaunchRoom(room, ctx);
  },
  // 306/307 退出/踢人/解散（与 791 共用 fubenExit / fubenDissolve）
  306: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 306, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 306, uuid);
    else fubenExit(ctx, room, target, 306, uuid);
  },
  307: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 307, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 307, uuid);
    else fubenExit(ctx, room, target, 307, uuid);
  },
  // 308 是服务端推送（被踢通知），客户端不会发；保留空实现避免落进通用兜底
  308: (_d, ctx, uuid) => ctx.send(308, { mapId: '', roomId: '', playerId: '' }, 0, uuid),
  // 309 开始副本 → 清准备并置 join=1，扇 S2C_309 给全房打开准备确认框
  309: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 309, -1, uuid);
    fubenStart(ctx, room, 309, uuid);
  },
  // 310 匹配（单机：直接建一个房间当成匹配成功）。
  // r349 Batch 11C：两表 resp 都没有 310（PROTO_DROP 冻结 noResp 条目）——ctx.send(310, roomPayload)
  // 会被 encodeResp 抛错吞帧，客户端 sendMsgCallBack 回调永不触发（FubenMatchDlg.ts:3078/:3896 按 code
  // 分支进 isMatching/复位）。按客户端行为改为：code=0 空体 ack（ProtoUtil.decode 对无 resp 号回 null，
  // 回调仍触发）+ 补推 S2C_311（FubenManager 收 311 → emit FB_ROOM → 匹配框自动关闭）。
  310: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 310, -1, uuid);
    const mapId = String(d?.mapId ?? p.mapId);
    const room = createRoom(mapId, memberOf(p), { join: 0, pushId: 303 });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ackCode(ctx, 310, 0, uuid);
    broadcastRoom(room, ctx);
    // 匹配框的关闭链路只认 S2C_311（FubenManager S2C_311 → emit FB_ROOM）：703 只刷新 TeamFuben 房间页。
    ctx.push(311, roomPayload(room), 0, 0);
    ctx.log(`ROOM MATCH ${mapId} -> ${room.roomId}`);
  },
  // 311 当前房间
  311: (_d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ctx.send(311, null, -1, uuid);
    ctx.send(311, roomPayload(room), 0, uuid);
  },
  // 312 申请/取消申请（intValue 0 申请 / 1 取消；带 strValue 时操作指定玩家）。
  // r349 Batch 11C：两表 resp 都没有 312（PROTO_DROP 冻结 noResp 条目）——ctx.send(312, IntStrMsg)
  // 会被 encodeResp 抛错吞帧。客户端 FubenApplyDlg onCheckApply/onCheckAllApply 只看 code==0
  // 后重拉 313，帧体不参与判定 ⇒ 改空体 ackCode（回显 uuid 闭合回调）。
  312: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 312, -1, uuid);
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room) {
      const target = String(d?.strValue ?? p.id);
      room.applies.set(target, Number(d?.intValue ?? 0) === 1 ? 2 : 0);
      ctx.log(`ROOM APPLY ${room.roomId} ${target} -> ${room.applies.get(target)}`);
    }
    ackCode(ctx, 312, 0, uuid);
  },
  // 313 房主看申请列表 → ApplyRoom{playerInfo[]}
  313: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    const list = room ? room.members.filter((m) => room.applies.has(m.id)).map((m) => ({
      playerMsg: { lv: m.lv, race: 1, vocation: m.vocation, sex: m.sex, id: m.id, name: m.name, zhanli: m.zhanli, serverId: m.serverId, group: '' },
      attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 0, masterName: '',
    })) : [];
    ctx.send(313, { playerInfo: list }, 0, uuid);
  },
  // 316 同意/拒绝申请 → IntStrMsg（intValue 回写 join 状态）
  316: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room) {
      const target = String(d?.strValue ?? '');
      room.applies.set(target, Number(d?.intValue ?? 0));
      ctx.log(`ROOM APPLY DEAL ${room.roomId} ${target} -> ${d?.intValue}`);
    }
    ctx.send(316, { intValue: Number(d?.intValue ?? 0), strValue: String(d?.strValue ?? '') }, 0, uuid);
  },

  // ---- 组队副本（HOT 表 TeamFuben 家族：702/703/704/705/706/707/709/712/713/714/716/717/719/720/1012/1013）----
  // 客户端消费者：client-hot/TeamFubenCreateRoomDlg.ts（702）、TeamFubenManager.ts（703/721 与 S2C_703 事件）、
  // TeamFubenRoomDlg.ts（704/705/706/707/709/716/717/719/720/1012/1013）、TeamFubenApplyDlg.ts（712/713/714）。
  // 702 建房（CreateRoom → Room）：客户端拿回包写 myRoomData 并开 TeamFubenRoomDlg（viewType=1）
  702: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = createRoom(String(d?.mapId ?? p.mapId), memberOf(p), {
      pwd: String(d?.pwd ?? ''),
      allocationType: Number(d?.allocationType ?? 0),
      join: Number(d?.join ?? 0),
      teamMode: Number(d?.teamMode ?? 0),
      magnificationCount: Number(d?.Magnification ?? 0), // HOT CreateRoom 的字段名就是 Magnification（大写）
      // batch62：团本房客户端 TeamFubenRoomDlg/TeamFubenManager 只监听 S2C_703
      pushId: 703,
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(702, roomPayload(room, p.id), 0, uuid);
    ctx.log(`TEAM ROOM CREATE ${room.roomId} map=${room.mapId} teamMode=${room.teamMode} join=${room.join} pwd=${room.pwd.length}`);
  },
  // 703 查房（IdMsg → Room）：TeamFubenManager.openFBRoom 用它决定 viewType（自己房=1 / 观战=0）
  703: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(703, null, -1, uuid);
    ctx.send(703, roomPayload(room, String(ctx.player?.id ?? '')), 0, uuid);
  },
  // 704 申请/加入（JoinRoom）：join==0 或自动同意 → 直接入队；否则进申请列表等房主 712
  704: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return ackCode(ctx, 704, -1, uuid);
    const res = applyToRoom(room, p, {
      pwd: String(d?.pwd ?? ''),
      iszhuzhan: Number(d?.iszhuzhan ?? 0),
      magnificationCount: Number(d?.magnificationCount ?? 0),
    });
    if (res.code !== 0) {
      ctx.log(`TEAM ROOM APPLY DENY ${room.roomId} ${p.name} reason=${res.reason}`);
      return ackCode(ctx, 704, res.code, uuid);
    }
    ctx.roomId = room.roomId;
    if (res.joined) mpJoin(ctx);
    ackCode(ctx, 704, 0, uuid);
    // 申请者本人也要收 703（myApplyStatus=1 才显示「取消申请」）
    broadcastRoom(room, ctx);
    if (!res.joined) pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY ${room.roomId} ${p.name} -> ${res.reason}（${room.members.length}/${room.playersNum}）`);
  },
  // 705 准备/取消准备（JoinRoom{type 0 准备 / 1 取消准备}；proto3 省略 type=0 为 undefined）
  705: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room || !isMember(room, p.id)) return ackCode(ctx, 705, -1, uuid);
    const ready = setReadyOf(room, p.id, d?.type === undefined ? 0 : Number(d.type));
    ackCode(ctx, 705, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM READY ${room.roomId} ${p.name} -> ${ready}`);
    maybeLaunchRoom(room, ctx);
  },
  // 706 退出房间（KickRoom{playerId}）：当事人收 S2C_708 关界面
  706: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 706, -1, uuid);
    const target = String(d?.playerId ?? p?.id ?? '');
    ackCode(ctx, 706, 0, uuid);
    const { dissolved } = leaveRoom(room, target);
    for (const c of ctxsOfPlayer(target)) {
      c.roomId = '';
      c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: target }, 0, 0);
    }
    if (dissolved) {
      const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
      for (const c of peers) {
        c.roomId = '';
        c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
      }
      removeRoom(room.roomId);
      ctx.log(`TEAM ROOM DISSOLVE ${room.roomId}（房主离队）peers=${peers.length}`);
    } else {
      broadcastRoom(room, ctx);
      maybeLaunchRoom(room, ctx);
      ctx.log(`TEAM ROOM LEAVE ${room.roomId} ${target}（${room.members.length}/${room.playersNum}）`);
    }
  },
  // 707 解散（无 playerId）或踢人（带 playerId，仅房主）
  707: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 707, -1, uuid);
    const meId = String(p?.id ?? '');
    if (meId && room.leaderId !== meId) {
      ctx.log(`TEAM ROOM 707 DENY ${room.roomId} ${meId}（非房主）`);
      return ackCode(ctx, 707, -1, uuid);
    }
    const targetId = String(d?.playerId ?? '');
    ackCode(ctx, 707, 0, uuid);
    if (!targetId) {
      const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
      for (const c of peers) {
        c.roomId = '';
        c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
      }
      ctx.roomId = '';
      mpLeave(ctx);
      removeRoom(room.roomId);
      ctx.log(`TEAM ROOM DISSOLVE ${room.roomId} by ${p?.name ?? '?'} peers=${peers.length}`);
      return;
    }
    const ok = kickFromRoom(room, targetId);
    for (const c of ctxsOfPlayer(targetId)) {
      c.roomId = '';
      c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: targetId }, 0, 0);
    }
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM KICK ${room.roomId} ${targetId} ok=${ok}`);
  },
  // 709 开始副本（StartGame → 无响应类型，S2C_709 通知全房，客户端 0==code 打开准备倒计时框）
  709: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 709, -1, uuid);
    fubenStart(ctx, room, 709, uuid);
  },
  // 710 组队副本匹配 / 取消（RoomMatch{mapId, types[], type}；msgmap 无 resp 类型 ⇒ ack）
  //   type 0 开始：登记匹配态 + 本地建单人大厅（本服无跨玩家撮合引擎，与已实现的 C2S_310 同口径）
  //   type 1 取消：清匹配态；若自己独占临时大厅则解散并推 S2C_308 关面板
  710: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 710, -1, uuid);
    if (Number(d?.type ?? 0) === 1) {
      const had = tfbMatchCancel(p);
      const room = getRoom(String(ctx.roomId ?? ''));
      const solo = !!room && room.leaderId === p.id && room.members.length <= 1 && room.robots.length === 0;
      ctx.log(`TEAM FUBEN CANCEL ${p.name} had=${had} solo=${solo}`);
      if (solo && room) return fubenDissolve(ctx, room, 710, uuid);
      return ackCode(ctx, 710, 0, uuid);
    }
    const res = tfbMatchStart(p, String(d?.mapId ?? ''), Array.isArray(d?.types) ? (d?.types as number[]) : []);
    if (!res.ok || !res.state) {
      ctx.log(`TEAM FUBEN MATCH DENY ${p.name} map=${String(d?.mapId ?? '')} reason=${res.reason}`);
      return ackCode(ctx, 710, -1, uuid);
    }
    ackCode(ctx, 710, 0, uuid);
    const cur = getRoom(String(ctx.roomId ?? ''));
    if (!cur || cur.leaderId !== p.id) {
      const room = createRoom(res.state.mapId, memberOf(p), { join: 0, pushId: roomPushId(res.state.mapId) });
      ctx.roomId = room.roomId;
      mpJoin(ctx);
      ctx.push(room.pushId ?? roomPushId(room.mapId), roomPayload(room, p.id), 0, 0);
      ctx.log(`TEAM FUBEN MATCH ${res.state.mapId} types=[${res.state.types.join(',')}] -> ${room.roomId}`);
    } else {
      ctx.log(`TEAM FUBEN MATCH ${res.state.mapId} types=[${res.state.types.join(',')}] keep ${cur.roomId}`);
    }
    // 第 189 轮 Batch-A5：建/留房间后推 711 Room，让客户端大厅拿到真实 ginfoList（不再只靠 roomPushId 的私有帧）。
    const lobby = getRoom(String(ctx.roomId ?? ''));
    const r711 = fpRoom(lobby, String(p.id));
    if (r711.ok && r711.body) ctx.push(711, r711.body, 0, 0);
  },
  // 715 组队副本准备倒计时（空包 → IntMsg{it 毫秒}；客户端 progBar = it / FubenReadyTime，it<=0 立刻关面板）
  715: (_d, ctx, uuid) => {
    const ms = tfbReadyMs();
    ctx.send(715, { it: ms }, 0, uuid);
    ctx.log(`TEAM FUBEN READY ${ms}ms`);
  },
  // 712 处理申请（IntStrMsg{strValue playerId?, intValue 0 同意 / 1 拒绝}；无 strValue = 全部）
  712: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 712, -1, uuid);
    if (p && room.leaderId !== p.id) return ackCode(ctx, 712, -1, uuid);
    const agree = Number(d?.intValue ?? 0) === 0;
    const targetId = String(d?.strValue ?? '');
    const n = dealApplies(room, targetId, agree);
    ackCode(ctx, 712, 0, uuid);
    if (agree) {
      for (const [id, st] of room.applies) {
        if (st !== 1) continue;
        if (isMember(room, id)) for (const c of ctxsOfPlayer(id)) { c.roomId = room.roomId; mpJoin(c); }
      }
    } else {
      for (const c of ctxsOfPlayer(targetId)) c.roomId = '';
    }
    broadcastRoom(room, ctx);
    pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY DEAL ${room.roomId} ${agree ? 'agree' : 'reject'} ${targetId || '*'} n=${n}`);
  },
  // 713 申请列表（IdMsg → ApplyRoom{playerInfo}）：TeamFubenApplyDlg 每次刷新都发
  713: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(713, null, -1, uuid);
    ctx.send(713, { playerInfo: applicantsOf(room) }, 0, uuid);
    ctx.log(`TEAM ROOM APPLY LIST ${room.roomId} n=${applicantsOf(room).length}`);
  },
  // 714 切换加入方式（IntStrMsg{strValue roomId, intValue 0 自由加入/1 申请加入} → IntStrMsg{intValue}）
  714: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(714, { strValue: '', intValue: 0 }, -1, uuid);
    const v = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    room.join = v;
    room.autoAgree = v === 1 ? 0 : 1;
    ctx.send(714, { strValue: room.roomId, intValue: room.join }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM JOIN MODE ${room.roomId} join=${room.join} autoAgree=${room.autoAgree}`);
  },
  // 716 取消申请（IdMsg）：客户端只判 code，随后本地恢复「申请」按钮
  716: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 716, -1, uuid);
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 716, -1, uuid);
    const had = room.applies.delete(p.id);
    ackCode(ctx, 716, 0, uuid);
    ctx.roomId = '';
    broadcastRoom(room, ctx);
    pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY CANCEL ${room.roomId} ${p.name} had=${had}`);
  },
  // 717 伙伴/佣兵列表（无请求载荷 → Partners{players[]}）：FubenHuobanView 用 players 渲染可入队佣兵
  717: (_d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    const mapId = String(room?.mapId ?? p?.mapId ?? '');
    const roster = partnerPlayers(p, { mapId });
    ctx.send(717, { players: roster, skillPrograms: roster.map(() => ({ list: [{ intValue: 1, strValue: '方案一' }, { intValue: 2, strValue: '方案二' }] })), skillDefPrograms: [], moNengDefPrograms: [] }, 0, uuid);
    ctx.log(`TEAM ROOM PARTNERS n=${roster.length} map=${mapId}`);
  },
  // 718 队员伙伴方案设定（HOT IntStrMsg{strValue 队员id, intValue 方案序号}）
  718: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 718, -1, uuid);
    const target = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0) || 0;
    const r = tfbSetProgram(p, target, idx);
    ackCode(ctx, 718, r.ok ? 0 : -1, uuid);
    ctx.log(`TEAM FUBEN PROGRAM SET ${p.name} target=${target} idx=${idx} ok=${r.ok} reason=${r.reason}`);
  },
  // 719 邀请玩家（IdMsg{str playerId}）：记录邀请并把房间推给对方（客户端只判 code）
  719: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.str ?? '');
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room || !target) return ackCode(ctx, 719, -1, uuid);
    if (!room.invites.includes(target)) room.invites.push(target);
    ackCode(ctx, 719, 0, uuid);
    for (const c of ctxsOfPlayer(target)) c.push(room.pushId ?? roomPushId(room.mapId), roomPayload(room, target), 0, 0);
    ctx.log(`TEAM ROOM INVITE ${room.roomId} ${target} by ${p?.name ?? '?'}`);
  },
  // 720 组内玩家（Str2Msg{strValue gid, strValue2 roomId} → AroundPlayer{players}）
  720: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue2 ?? ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    if (!room) return ctx.send(720, null, -1, uuid);
    const players = groupPlayers(room, gid);
    ctx.send(720, { players }, 0, uuid);
    ctx.log(`TEAM ROOM GROUP ${room.roomId} gid=${gid} n=${players.length}`);
  },
  // 723 队员伙伴方案切换（IntStrMsg{strValue 队员id, intValue 方案序号}）
  //   客户端回调是三元签名但 NetClient 只传 (payload, code)，第三参恒 undefined ⇒ 只判 code，不设计载荷
  723: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 723, -1, uuid);
    const target = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0) || 0;
    const r = tfbSetProgram(p, target, idx);
    ackCode(ctx, 723, r.ok ? 0 : -1, uuid);
    ctx.log(`TEAM FUBEN PROGRAM SWITCH ${p.name} target=${target} idx=${idx} ok=${r.ok} reason=${r.reason} was=${tfbProgramOf(p, target)}`);
  },
  // 730 组队副本状态（空包 → Id2Msg{str1, str2} 两个时间串）
  //   诚实边界：TeamYaZhiData.txt 本仓 0 数据行（压阵未开放）⇒ 两个字段为空串，客户端只做字符串拼接
  730: (_d, ctx, uuid) => {
    const body = tfbStatusPayload();
    ctx.send(730, body, 0, uuid);
    ctx.log(`TEAM FUBEN STATUS str1='${body.str1}' str2='${body.str2}'`);
  },
  // 1011 收藏/取消收藏招募队（IntStr3Msg{intValue 1 收藏 / 0 取消, strValue teamId, strValue2 serverId, strValue3 佣兵id}
  //   → IntStr3Msg 回写{strValue teamId, intValue isCollect}）。客户端 YongbingRecruitDlg.updateCollectData
  //   只认 code==0，然后按 strValue 找到行改 isCollect。
  1012: (d, ctx, uuid) => {
    const gid = String(d?.strValue ?? '');
    const leave = Number(d?.intValue ?? 0) === 1;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room || !gid) return ctx.send(1012, { str: gid }, -1, uuid);
    if (ctx.player && room.leaderId !== ctx.player.id) return ctx.send(1012, { str: gid }, -1, uuid);
    const ok = leave ? removeRobotFromRoom(room, gid) : addRobotToRoom(room, gid, ctx.player);
    if (!ok) {
      ctx.log(`TEAM ROOM ROBOT ${leave ? 'LEAVE' : 'JOIN'} MISS ${room.roomId} ${gid}`);
      return ctx.send(1012, { str: gid }, -1, uuid);
    }
    ctx.send(1012, { str: gid }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM ROBOT ${leave ? 'LEAVE' : 'JOIN'} ${room.roomId} ${gid}（${room.members.length}+${room.robots.length}/${room.playersNum}）`);
  },
  // 342 跟随队长寻路（Id2Msg{str1=mapId, str2=队长 id} → Int3Msg{it1,it2,it3}，HOT-only）
  // 客户端 it3==0 → 弹 team_follow_err_tip + stopFollowing()；it3!=0 → startAutoMove(mapId, it1, it2)。
  // 全仓库没有可走格/碰撞体系，只能三级回退：队长当前格 → MapConfig.inPoints 出生点 → 失败。
  342: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(342, { it1: 0, it2: 0, it3: 0 }, -1, uuid);
    const req = ffParse342(d, String(p.id));
    if (!req.ok) {
      ctx.send(342, { it1: 0, it2: 0, it3: 0 }, -1, uuid);
      ctx.log("FUBEN FOLLOW 342 " + p.name + " reject=" + (req.reason ?? "-") + " map=" + req.mapId + " lead=" + req.leaderId);
      return;
    }
    const lead = world.byId(req.leaderId);
    const res = ffFollowTarget({
      selfMapId: req.mapId,
      leader: lead
        ? { id: String(lead.id), mapId: String(lead.mapId ?? ""), x: Number(lead.mapX ?? 0), y: Number(lead.mapY ?? 0) }
        : null,
    });
    ctx.send(342, { it1: res.it1, it2: res.it2, it3: res.it3 }, 0, uuid);
    ctx.log("FUBEN FOLLOW 342 " + p.name + " -> lead=" + req.leaderId + " src=" + res.source + " (" + res.it1 + "," + res.it2 + ") err=" + (res.reason ?? "-"));
  },
  // 1013 设置跟随（Str2Msg{strValue gid, strValue2 followGid}）：客户端只判 code
  1013: (d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    const followGid = String(d?.strValue2 ?? '');
    if (!room || !gid) return ackCode(ctx, 1013, -1, uuid);
    const ok = setFollow(room, gid, followGid);
    ackCode(ctx, 1013, ok ? 0 : -1, uuid);
    if (ok) broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM FOLLOW ${room.roomId} ${gid} -> ${followGid || '-'} ok=${ok}`);
  },
  // ---- 副本房间（第 81 轮，HOT 表大秘境/木桩/伙伴家族：782–797 / 200 / 322–341 / 1071–1081）----
  // 契约见 docs/fuben-room-hot.md。三条客户端硬约束：
  //  ①782 回包必须是完整 Room 且带 ceng/isChallenge（FubenRoomDlg title 按 isChallenge 二选一文案）；
  //  ②1071 的 MzTeam 就是木桩「房间」（XunlianDlg 拿它当 roomData，本地写 mapId='fxlc1001' 后再开 FubenRoomDlg）；
  //  ③327/1072 的 Partners.skillPrograms 与 players 同长、按下标对应，每项是 IntStrMsgList（客户端读 .list）。
  // 782 建房（CreateMjRoom → Room）：ceng 上限取 FubenConfig.maxCeng，非大秘境图强制 0。
  782: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const mapId = String(d?.mapId ?? p.mapId ?? '');
    const maxCeng = mjMaxCeng(mapId);
    const want = Number(d?.ceng ?? 0);
    const ceng = maxCeng > 0 ? Math.min(Math.max(1, want || 1), maxCeng) : 0;
    const room = createRoom(mapId, memberOf(p), {
      pwd: String(d?.pwd ?? ''),
      allocationType: Number(d?.allocationType ?? 0),
      join: Number(d?.join ?? 0),
      teamMode: Number(d?.teamMode ?? 0),
      ceng,
      isChallenge: Number(d?.isChallenge ?? 0),
      // FubenRoomDlg（大秘境/普通副本）只监听 S2C_303，与组队副本的 703 分开
      pushId: 303,
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(782, roomPayload(room, p.id), 0, uuid);
    ctx.log("FUBEN MJ CREATE " + room.roomId + " map=" + mapId + " ceng=" + ceng + "/" + maxCeng + " challenge=" + Number(room.isChallenge ?? 0) + " join=" + room.join);
  },
  // 783 加入房间（JoinRoom{mapId,roomId,pwd}）：带密码房必须 pwd 相符，无响应类型只判 code。
  783: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return ackCode(ctx, 783, -1, uuid);
    fubenJoin(ctx, room, d, 783, uuid);
  },
  // 784 退出房间（KickRoom{playerId=selfId}）：回调 0 后客户端 onDissRoom 自己关界面。
  784: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 784, -1, uuid);
    fubenExit(ctx, room, String(d?.playerId ?? ''), 784, uuid);
  },
  // 785 申请加入大秘境房（IdMsg{str roomId}）：成功进申请列表，房主收 S2C_786 红点。
  785: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ''));
    if (!room) return ackCode(ctx, 785, -1, uuid);
    fubenJoin(ctx, room, d, 785, uuid);
  },
  // 786 申请列表（IdMsg{str roomId} → ApplyRoom）：FubenApplyDlg 用 playerInfo.length 决定红点与按钮。
  786: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(786, null, -1, uuid);
    ctx.send(786, { playerInfo: applicantsOf(room) }, 0, uuid);
    ctx.log("FUBEN APPLY LIST " + room.roomId + " n=" + applicantsOf(room).length);
  },
  // 787 集结列表（RoomConditions{mapId} → RoomList）：FubenMeetingView tab3 与 301/701 同时发。
  787: (d, ctx, uuid) => {
    const mapId = String(d?.mapId ?? '');
    const room = allRooms().filter((r) => !mapId || r.mapId === mapId).map((r) => roomPayload(r));
    ctx.send(787, { mapId, room }, 0, uuid);
    ctx.log("FUBEN MEETING LIST 787 map=" + (mapId || '*') + " n=" + room.length);
  },
  // 791 解散（无 playerId）/ 退出 / 踢人（KickRoom{playerId}）：三个按钮共用这一个号。
  791: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 791, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 791, uuid);
    else fubenExit(ctx, room, target, 791, uuid);
  },
  // 797 开始副本（StartGame）：S2C_797 扇全房，客户端 0==code 关界面并进战斗加载。
  797: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 797, -1, uuid);
    fubenStart(ctx, room, 797, uuid);
  },
  // 322 普通副本房申请加入（IdMsg{str roomId}）：与 785 同一条申请链，只是客户端走 else 分支。
  322: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ''));
    if (!room) return ackCode(ctx, 322, -1, uuid);
    fubenJoin(ctx, room, d, 322, uuid);
  },
  // 794 大秘境房 同意/拒绝申请（IntStrMsg{strValue playerId, intValue 0 同意/1 拒绝}）：无 resp → 空 ack。
  // 客户端 FubenApplyDlg.onCheckApply/onCheckAllApply 走 794（普通房走 312），回包后自己再发 786 刷新列表。
  794: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 794, -1, uuid);
    if (p && room.leaderId !== p.id) return ackCode(ctx, 794, -1, uuid);
    const agree = Number(d?.intValue ?? 0) === 0;
    const targetId = String(d?.strValue ?? '');
    const n = dealApplies(room, targetId, agree);
    ackCode(ctx, 794, 0, uuid);
    if (agree) {
      for (const [id, st] of room.applies) {
        if (st !== 1) continue;
        if (isMember(room, id)) for (const c of ctxsOfPlayer(id)) { c.roomId = room.roomId; mpJoin(c); }
      }
    } else {
      for (const c of ctxsOfPlayer(targetId)) c.roomId = '';
    }
    broadcastRoom(room, ctx);
    pushFubenApply(room);
    ctx.log("FUBEN APPLY DEAL " + room.roomId + " " + (agree ? "agree" : "reject") + " " + (targetId || "*") + " n=" + n);
  },
  // 796 大秘境房 切换加入方式（IntStrMsg{strValue roomId, intValue 0 自由加入/1 申请加入} → IntStrMsg{strValue, intValue}）。
  // 客户端 onToggleEvent 用回包 intValue 写 roomData.join，所以必须回显。
  796: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(796, null, -1, uuid);
    const v = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    room.join = v;
    room.autoAgree = v === 1 ? 0 : 1;
    ctx.send(796, { strValue: room.roomId, intValue: room.join }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("FUBEN JOIN MODE " + room.roomId + " join=" + room.join);
  },
  // 327 / 1072 伙伴列表（无 req → Partners）：普通房与木桩房各用一号，载荷完全一样。
  // 1072 是木桩（XunlianDlg 打开的木桩房间），客户端 FubenRoomDlg.refresh 里按 roomData.mapId 选号。
  327: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    const mapId = String(room?.mapId ?? p?.mapId ?? '');
    const body = partnersPayload(p, mapId);
    ctx.send(327, body, 0, uuid);
    ctx.log("FUBEN PARTNERS 327 " + (p?.name ?? '?') + " map=" + mapId + " n=" + body.players.length);
  },
  1072: (d, ctx, uuid) => {
    const p = ctx.player;
    const body = partnersPayload(p, 'fxlc1001');
    ctx.send(1072, body, 0, uuid);
    ctx.log("FUBEN PARTNERS 1072 " + (p?.name ?? '?') + " n=" + body.players.length);
  },
  // 200 伙伴技能预设（IntMsg{it scene} → SkillYuSheList）：id = 伙伴 playerId，客户端按 id 反查列表项。
  200: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(200, null, -1, uuid);
    const scene = Number(d?.it ?? 1);
    const room = getRoom(String(ctx.roomId ?? ''));
    const ids = room && room.robots.length ? room.robots.map((g) => g.gid) : partnerCatalog(p, { mapId: room?.mapId ?? p.mapId }).map((r) => r.gid);
    ctx.send(200, skillYuShePayload(p.id, ids, scene || 1), 0, uuid);
    ctx.log("FUBEN SKILL PRESET " + p.name + " scene=" + scene + " n=" + ids.length);
  },
  // 328 伙伴入队（IntStrMsg{strValue 伙伴id, intValue 方案序号}）：回调 0 后客户端 onJoinedSucc 刷房态。
  328: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    const prog = Number(d?.intValue ?? 0);
    if (!p || !room || !gid) return ackCode(ctx, 328, -1, uuid);
    if (!addRobotToRoom(room, gid, p)) {
      ctx.log("FUBEN HUOBAN JOIN MISS " + room.roomId + " " + gid);
      return ackCode(ctx, 328, -1, uuid);
    }
    if (prog) setProgramIndex(p.id, gid, prog);
    ackCode(ctx, 328, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("FUBEN HUOBAN JOIN " + room.roomId + " " + gid + " prog=" + prog + " (" + room.members.length + "+" + room.robots.length + "/" + room.playersNum + ")");
  },
  // 329 伙伴离队（IdMsg{str 伙伴id}）：FubenRoomDlg 移除按钮。
  329: (d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.str ?? '');
    if (!room || !gid) return ackCode(ctx, 329, -1, uuid);
    const ok = removeRobotFromRoom(room, gid);
    ackCode(ctx, 329, ok ? 0 : -1, uuid);
    if (ok) broadcastRoom(room, ctx);
    ctx.log("FUBEN HUOBAN LEAVE " + room.roomId + " " + gid + " ok=" + ok);
  },
  // 334 / 1081 切换伙伴技能方案（IntStrMsg{strValue 伙伴id, intValue 方案}）：普通房 / 木桩各一号。
  334: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 334, -1, uuid);
    const idx = setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 334, 0, uuid);
    ctx.log("FUBEN SKILL SWITCH 334 " + p.name + " " + gid + " -> " + idx);
  },
  1081: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1081, -1, uuid);
    const idx = setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1081, 0, uuid);
    ctx.log("FUBEN SKILL SWITCH 1081 " + p.name + " " + gid + " -> " + idx);
  },
  // 341 组队入口开关（IdMsg{str mapId} → Int2Msg{it1}）：it1 = 该图我房当前人数。
  // 客户端 FubenCreateRoom2Dlg 里 btnNotChoose.active = it1 < 5，且 label 显示「还需 5-it1 人」；
  // 单机满不了 5 人，回 5 会让「去组队」按钮常亮提示缺人 → 这里按真实人数回。
  341: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? '');
    const room = allRooms().find((r) => r.leaderId === String(ctx.player?.id ?? '') && (!mapId || r.mapId === mapId));
    const it1 = room ? room.members.length + room.robots.length : 0;
    ctx.send(341, { it1, it2: 0 }, 0, uuid);
    ctx.log("FUBEN TEAM MODE 341 map=" + (mapId || '*') + " players=" + it1);
  },
  // 1071 木桩队伍（IntMsg{it 5} → MzTeam）：木桩没有独立房态，这条 MzTeam 就是客户端眼里的「房间」。
  1071: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1071, null, -1, uuid);
    const body = mzTeamPayload(p);
    ctx.send(1071, body, 0, uuid);
    // 第 191 轮：1079 木桩队伍成员（MzTeam）。客户端 TeamFubenManager.teamFubenMuZhuangPlayerArr(t)
    // 直接吃 MzTeam 载荷，与 1071 同源。
    ctx.push(1079, body, 0, 0);
    ctx.log("FUBEN MUZHUANG TEAM " + p.name + " n=" + body.playerInfo.length + " mzId=" + (body.mzId || '-') + " it=" + Number(d?.it ?? 0));
  },
  // 1073 木桩加伙伴（Int2StrMsg{strValue 伙伴id, intValue2 方案} → MzTeam）：入队成功后回最新队伍。
  // r349 Batch 11C P8：失败（mzAdd false）不再复用上一帧队态发全量 MzTeam（§22.16.4 踩坑 2——
  // code=-1 应答曾把已成功加入的伙伴列表原样回发）。客户端 FubenRoomDlg S2C_1073 只在 0==t 时消费载荷，
  // FubenHuobanItem 回调也只判 code ⇒ 失败发空体即可（回调闭合 + 面板不刷新，与官服对齐）。
  1073: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1073, null, -1, uuid);
    const ok = mzAdd(p, gid);
    if (ok && Number(d?.intValue2 ?? 0)) setProgramIndex(p.id, gid, Number(d.intValue2));
    if (ok) ctx.send(1073, mzTeamPayload(p), 0, uuid);
    else ctx.send(1073, null, -1, uuid);
    ctx.log("FUBEN MUZHUANG JOIN " + p.name + " " + gid + " ok=" + ok);
  },
  // 1074 木桩移除伙伴（IntStrMsg{strValue 伙伴id} → MzTeam）。
  1074: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1074, null, -1, uuid);
    const ok = mzRemove(p, gid);
    ctx.send(1074, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("FUBEN MUZHUANG LEAVE " + p.name + " " + gid + " ok=" + ok);
  },
  // 1075 木桩开打（IdMsg{str mapId}）：置 startedAt 后推 S2C_1075（客户端 0==code 关界面进战斗）。
  1075: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1075, -1, uuid);
    const mapId = String(d?.str ?? 'fxlc1001');
    mzStart(p, mapId);
    ackCode(ctx, 1075, 0, uuid);
    // S2C_1075 是 IdMsg（客户端只读 code，回包即关界面进战斗），正文按 IdMsg 结构给 str
    for (const c of ctxsOfPlayer(p.id)) c.push(1075, { str: mapId }, 0, 0);
    ctx.log("FUBEN MUZHUANG START " + p.name + " map=" + mapId);
  },
  // 1076/1077 木桩选关开始/结束（IdMsg{str muzhuangID}，客户端只判 code，无 resp 类型 → 纯 ack）。
  // 1078 木桩队伍面板（IntMsg{it:5} → MzTeam）：与 1071 同一队态，热更表专用通道。
  1076: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1076, -1, uuid);
    const mapId = String(d?.str ?? '');
    mzStart(p, mapId);
    ackCode(ctx, 1076, 0, uuid);
    ctx.log("FUBEN MUZHUANG START 1076 " + p.name + " map=" + mapId);
  },
  1077: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1077, -1, uuid);
    mzEnd(p);
    ackCode(ctx, 1077, 0, uuid);
    ctx.log("FUBEN MUZHUANG END 1077 " + p.name);
  },
  1078: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1078, null, -1, uuid);
    const body = mzTeamPayload(p);
    ctx.send(1078, body, 0, uuid);
    ctx.log("FUBEN MUZHUANG TEAM 1078 " + p.name + " n=" + body.playerInfo.length + " mzId=" + (body.mzId || '-'));
  },
  // 1080 木桩伤害统计（无 req → MzHarmInfo）。客户端 HurtTongMuZhuangJi.btnClick 发无包体 C2S_1080，
  // HurtMuZhuangDetailedDlg 用 _listIndex 选行、HurtMuZhuangRecordDlg 直接铺 mzHarmList；
  1080: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1080, -1, uuid);
    const body = mzStatPayload(p);
    ctx.send(1080, body, 0, uuid);
    const rows = (body.mzHarmList as unknown[]) ?? [];
    ctx.log("MUZHUANG STAT 1080 " + p.name + " rows=" + rows.length);
  },
    // 1119 公会伙伴技能方案（IntStrMsg{strValue:伙伴id, intValue:方案序号} → hot 表无 resp）
// 1120 活动日历（无 req → GuildWarDateList）：3 条，保证 findPhaseIndex 恒落在 0/1
    // 1123 公会对决难度（IntStr2Msg{intValue:等级, strValue:对方id, strValue2:对方serverId} → IntMsg{it}）
// 1122 上届战果（无 req → GuildPKResultInfo）：本服不跨服 → serverId 恒空，客户端据此不弹结算框
  // ---- 第 82 轮：副本内视野与宝箱（server/src/copyscene.ts）----
  // 319 寻路坐标（IdMsg{str: 怪/采集点 tId} → Int2Msg{it1,it2}）：先查本连接活怪，再查刷怪表
  320: (d, ctx, uuid) => {
    const body = copyViewPayloadFor(ctx);
    ctx.send(320, body, 0, uuid);
    ctx.log("COPY VIEW 320 req=" + String(d?.str ?? "") + " n=" + body.players.length);
  },
  789: (d, ctx, uuid) => {
    const body = copyViewPayloadFor(ctx);
    ctx.send(789, body, 0, uuid);
    ctx.log("COPY VIEW 789 req=" + String(d?.str ?? "") + " n=" + body.players.length + " challenge=" + Number(body.ischallenge ?? 0));
  },
  // 330 团本分车（IdMsg{str: mapId} → TeamFuBenPlayer）：一车 5 人、iszhuzhan 标主战
  330: (d, ctx, uuid) => {
    const p = ctx.player;
    const peers = scenePeersOf(ctx);
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const body = teamFubenBody(ctx as unknown as ScenePeer, peers as unknown as ScenePeer[], String(room?.leaderId ?? p?.id ?? ""));
    ctx.send(330, body, 0, uuid);
    ctx.log("TEAM FUBEN PLAYERS req=" + String(d?.str ?? "") + " n=" + body.players.length);
  },
  // 336 自己的死亡次数（无请求体 → IntMsg{it}）：客户端 selfDeadCount 用它决定复活弹窗
  339: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.ack(339, uuid); return; }
    const ver = Number(d?.it ?? 0) || 0;
    const r = fcQingJiaoClaimAll(claimStateOf(p), String(p.id), fubenIds());
    if (r.ok) {
      p.fubenClaim = r.state;
      for (const row of r.rows) for (const b of row.resultList) grantDropRows(ctx, b.items);
      world.save();
    }
    ctx.ack(339, uuid);
    ctx.log(`QINJIAO ALL 339 ver=${ver} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} maps=${r.rows.length}`);
  },
  // 337 一键亲交（IntMsg{it: verNumTab} → YiJianQinJiaoResult）：189 起按账本出真实结果行
  337: (d, ctx, uuid) => {
    const p = ctx.player;
    const body = fcYiJianQingJiaoPayload(p ? claimStateOf(p) : {}, p ? String(p.id) : '', fubenIds());
    ctx.send(337, body, 0, uuid);
    ctx.log(`QINJIAO ALL 337 ver=${Number(d?.it ?? 0)} rows=${body.qinjiaoResult.length}`);
  },
  // ⚠ 338 在本 handler 表里重复定义：index.ts 后段的主界面握手版（MAINUI 338 mhCleanPayload）覆盖了本处，
  //   所以这里的亲交红点语义**当前不可达**（JS 对象字面量同键后写生效）。要让 338 回亲交红点必须合并进
  //   主界面那个块（会把可清理红点与亲交可交数取大者，改变主界面语义），本轮按「不猜产品意图」保留原样。
  //   亲交入口的可见性本来就由 326 的 isSatisfy 控制，不缺 338。
  // // 338 一键亲交红点（IntMsg{it} → IntMsg{it}）：0 = 没有可交
  // 338: (d, ctx, uuid) => {
  //   ctx.send(338, { it: 0 }, 0, uuid);
  //   ctx.log("QINJIAO RED ver=" + Number(d?.it ?? 0));
  // },
  // 203 战利品分配选择（AllocationChoose{currIndex,itemIndex,num}，两表均无 resp → 只能 ack）
  // 客户端三语义：num∈{10,100,1000,10000} 竞价；num==-1 放弃；num∈{0,1,2} 掷点。
  // 这里只落「谁在哪一行选了什么」，真发奖仍走既有 202（maybeFubenClear），218 从这本台账取「已落定的人」。
  203: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 203, -1, uuid);
    const key = fbAllocBattleKey(ctx, p);
    const r = ffAllocApply(fbAllocStateFresh(key), d, { playerId: String(p.id) });
    if (!r.ok) {
      ctx.log("FUBEN ALLOC 203 reject " + p.name + " reason=" + (r.reason ?? "-") + " cur=" + r.key);
      return ackCode(ctx, 203, -1, uuid);
    }
    fbAllocLedger.set(key, r.state);
    ctx.ack(203, uuid);
    ctx.log("FUBEN ALLOC 203 " + p.name + " kind=" + r.kind + " key=" + r.key + " cost=" + r.cost + " n=" + r.state.picks.length);
    // 第 189 轮 Batch-A5：203 落定后按同一本台账推 205 竞价日志 / 206 结果 / 208 行信息 / 216（HOT）英雄副战利品。
    // 客户端 FubenReward1Dlg 从不主动请求这四帧，只监听 —— 所以不再注册 keyed handler，全部走这里的真实事件点。
    const view = fpAllocView(r.state, String(p.mapId ?? ''), fbPlayerOf);
    const a5i = view.items.findIndex((it) => it.winner.value !== '' || it.playerBid.length > 0);
    if (a5i >= 0) {
      const lg = fpAllocationLog(view, a5i, 0, fbPlayerOf);
      if (lg.ok && lg.body) ctx.push(205, lg.body, 0, 0);
      // leftimeMs=0 ⇒ type=1（已出结果），不伪造倒计时；倒计时由 204 已有的真实窗口负责。
      const rs = fpAllocationRst(view, a5i, 0, fbPlayerOf);
      if (rs.ok && rs.body) ctx.push(206, rs.body, 0, 0);
      const li = fpAllocationItem(view, a5i);
      if (li.ok && li.body) ctx.push(208, li.body, 0, 0);
    }
    const room = getRoom(String(ctx.roomId ?? ''));
    const at = Math.min(2, Math.max(0, Number(room?.allocationType ?? 0) || 0));
    const dw = fpHeroDWLoot(view, 0, at, fbPlayerOf, true);
    if (dw.ok && dw.body) ctx.push(216, dw.body, 0, 0);
    // 第 191 轮：1511 英雄副本「独狼模式」战利品分配（客户端 TeamFubenManager 收到后开
    // TeamFuBenSoloRewardDlg 并关掉 TeamOtherRewardDlg）。同一份 HeroDWLootList 台账，
    // 仅在房间确实独占时补一帧；216 照旧发，双通道互不覆盖。
    if (dw.ok && dw.body && room) {
      const solo = room.leaderId === p.id && room.members.length <= 1 && room.robots.length === 0;
      if (solo) ctx.push(1511, dw.body, 0, 0);
    }
  },
  // 218 分配行已落定名单（无请求体 → GrillTeam{teamInfo}，HOT-only）
  // 客户端 refreshPersonReward 只读 teamInfo[i].strValue（== 玩家 id），且 teamInfo.length 无守卫
  // ⇒ 空数组在 defaults:false 下被整段省略 → 客户端收到 undefined 直接抛，必须至少 1 行（ffReadyTeamPayload 已兜底）。
  218: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.ack(218, uuid); return; }
    const st = fbAllocStateFresh(fbAllocBattleKey(ctx, p));
    const ids = Array.from(new Set(st.picks.map((x) => x.playerId)));
    ctx.send(218, ffReadyTeamPayload(ids), 0, uuid);
    ctx.log("FUBEN ALLOC 218 " + p.name + " ready=" + ids.length);
  },
  // 343 英雄副本宝箱（无请求体 → CopyBoxList）
  343: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(343, null, -1, uuid);
    const mapId = String(p.mapId ?? "");
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const dead = new Set<string>();
    for (const m of ctx.monsters.values()) if (m.dead) dead.add(String(m.tId ?? ''));
    const opened = new Set<string>();
    const sceneBoxes = ctx.scene?.bossBoxes ?? (ctx as unknown as { bossBoxes?: Map<string, { bossId: string; opened: boolean }> }).bossBoxes;
    if (sceneBoxes) for (const b of sceneBoxes.values()) if (b.opened) opened.add(String(b.bossId));
    const body = boxListBody(mapId, p.fubenBoxes ?? [], {
      playerId: String(p.id),
      teamMode: Number(room?.teamMode ?? (fwIsTeamMap(mapId) ? 1 : 0)),
      allocationType: Number(room?.allocationType ?? 4) || 4,
      deadBoss: dead,
      openedBoss: opened,
    });
    ctx.send(343, body, 0, uuid);
    ctx.log("COPY BOX 343 " + mapId + " n=" + body.boxes.length + " dead=" + dead.size + " opened=" + opened.size + " teamMode=" + body.teamMode);
  },
  // 727 团本宝箱（无请求体 → CopyBoxList）：teamMode 按房间下发，分配方式沿用房间
  727: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(727, null, -1, uuid);
    const mapId = String(p.mapId ?? "");
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const dead = new Set<string>();
    for (const m of ctx.monsters.values()) if (m.dead) dead.add(String(m.tId ?? ''));
    const opened = new Set<string>();
    const sceneBoxes = ctx.scene?.bossBoxes ?? (ctx as unknown as { bossBoxes?: Map<string, { bossId: string; opened: boolean }> }).bossBoxes;
    if (sceneBoxes) for (const b of sceneBoxes.values()) if (b.opened) opened.add(String(b.bossId));
    const body = boxListBody(mapId, p.fubenBoxes ?? [], {
      playerId: String(p.id),
      // 727 是团本宝箱入口：非团本地图恒 teamMode=1；团本地图取房间实际值（缺省 1）
      teamMode: fwIsTeamMap(mapId) ? Number(room?.teamMode ?? 1) : 1,
      allocationType: Number(room?.allocationType ?? 0) || 0,
      magnification: Number(room?.magnificationCount ?? 0) || 0,
      deadBoss: dead,
      openedBoss: opened,
    });
    ctx.send(727, body, 0, uuid);
    ctx.log("COPY BOX 727 " + mapId + " n=" + body.boxes.length + " teamMode=" + body.teamMode);
  },
  // 347 回放 / 再来一次 → 打开准备房（StartGame{mapId,roomId} → Room，HOT-only）
  // 客户端只发 {roomId}（无 mapId、无回调）⇒ mapId 只能从房间 / 当前所在图兜底。
  347: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(347, uuid);
    const req = ffParse347(d);
    let room = getRoom(req.roomId || String(ctx.roomId ?? ""));
    const mapId = String(room?.mapId || req.mapId || p.mapId || "");
    if (!mapId) return ctx.send(347, ffMinRoom({ mapId: "", leaderId: String(p.id) }), -1, uuid);
    if (!room) {
      room = createRoom(mapId, memberOf(p), {
        allocationType: 3,
        teamMode: ffMapVerNum(mapId) ? 1 : 0,
        join: 1,
        pushId: roomPushId(mapId),
      });
      ctx.roomId = room.roomId;
      mpJoin(ctx);
      ctx.log("FUBEN REPLAY 347 create " + room.roomId + " map=" + mapId);
    }
    const chk = ffStartRoomCheck(fbRoomSlim(room), String(p.id));
    if (!chk.ok) {
      ctx.send(347, ffMinRoom({ roomId: room.roomId, mapId, leaderId: String(p.id) }), -1, uuid);
      ctx.log("FUBEN REPLAY 347 " + p.name + " reject=" + (chk.reason ?? "-") + " room=" + room.roomId);
      return;
    }
    if (room.launchedAt && chk.action === "enter") {
      room.launchedAt = 0;
      room.ready = [];
    }
    ctx.send(347, roomPayload(room, String(p.id)), 0, uuid);
    ctx.log("FUBEN REPLAY 347 " + p.name + " room=" + room.roomId + " action=" + chk.action + " alloc=" + room.allocationType);
  },
  // 348 准备 / 拒绝（JoinRoom{type 0 准备 / 1 拒绝, roomId}，两表均无 resp → 只能 ack）
  348: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 348, -1, uuid);
    const req = ffParse348(d);
    const room = getRoom(req.roomId || String(ctx.roomId ?? ""));
    const plan = ff348Plan(req, fbRoomSlim(room), String(p.id));
    if (!room || plan.code !== 0) return ackCode(ctx, 348, -1, uuid);
    let dissolved = false;
    if (plan.action === "ready") {
      // r321：与 705/305/793 统一为 0=准备 / 1=拒绝
      setReadyOf(room, String(p.id), 0);
    } else if (plan.leave) {
      if (!room.rejects.includes(String(p.id))) room.rejects.push(String(p.id));
      dissolved = leaveRoom(room, String(p.id)).dissolved;
      ctx.roomId = "";
      mpLeave(ctx);
      if (dissolved) removeRoom(room.roomId);
    }
    ackCode(ctx, 348, 0, uuid);
    if (plan.broadcast && !dissolved) {
      broadcastRoom(room, ctx);
      maybeLaunchRoom(room, ctx);
    }
    ctx.log("FUBEN READY 348 " + p.name + " " + (plan.action ?? "-") + " room=" + room.roomId + " ready=" + room.ready.length + " dissolved=" + (dissolved ? 1 : 0));
  },
  // 346 再来一次 / 战斗回放（无请求体 → Room）：有房回房态，单刷回最小可用 Room
  346: (_d, ctx, uuid) => {
    const p = ctx.player;
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    if (room) return ctx.send(346, roomPayload(room, String(p?.id ?? "")), 0, uuid);
    ctx.send(346, {
      roomId: "", leaderId: String(p?.id ?? ""), allocationType: 4, teamMode: 0,
      reject: [], daoshi: [], ceng: 0, isChallenge: 0, miJingSeason: 0,
    }, 0, uuid);
    ctx.log("FUBEN REPLAY solo " + String(p?.id ?? "-"));
  },
  // 541 采集（IdMsg{str: menId} → IntStrMsg{intValue: 成功, strValue: menId}）
  752: (_d, ctx, uuid) => replyNianShou(ctx, 752, uuid),
  1417: (_d, ctx, uuid) => replyNianShou(ctx, 1417, uuid),
  1496: (_d, ctx, uuid) => replyNianShou(ctx, 1496, uuid),
  1642: (_d, ctx, uuid) => replyNianShou(ctx, 1642, uuid),
  1786: (_d, ctx, uuid) => replyNianShou(ctx, 1786, uuid),
  1822: (_d, ctx, uuid) => replyNianShou(ctx, 1822, uuid),
  1843: (_d, ctx, uuid) => replyNianShou(ctx, 1843, uuid),
  // 781 大秘境面板（IntMsg{it: verNumTab} → DaMiJingInfo）
  781: (d, ctx, uuid) => {
    const body = daMiJingBody(Number(d?.it ?? 0));
    ctx.send(781, body, 0, uuid);
    ctx.log("DAMIJING INFO ver=" + Number(d?.it ?? 0) + " season=" + curSeason() + " maps=" + body.damijinglist.length);
  },
  // 803 赛季号（IntMsg{it: 客户端版本号} → IntStrMsg{intValue: 赛季}）
  803: (d, ctx, uuid) => {
    const body = seasonBody();
    ctx.send(803, body, 0, uuid);
    ctx.log("DAMIJING SEASON ver=" + Number(d?.it ?? 0) + " -> " + body.intValue);
  },
  // ── 第 140 轮：大秘境 DamiJing 十三号族 ─────────────────────────────────
  // 317/795 开局准备倒计时（无请求体 → IntMsg{it: 毫秒}）：FubenEnterDlg.initTime 用
  // progBar.progress = leftTime / ConstLeftTime（ConstantData FubenReadyTime = 20000）并每秒减 1000；
  // it 为 0 会立刻 onClickCloseBtn + SCRIPTFANYI000936（准备超时）→ 必须给正毫秒。
  317: (_d, ctx, uuid) => {
    ctx.send(317, { it: dmjReadyMs() }, 0, uuid);
    ctx.log("DAMIJING READY 317 ms=" + dmjReadyMs());
  },
  795: (_d, ctx, uuid) => {
    ctx.send(795, { it: dmjReadyMs() }, 0, uuid);
    ctx.log("DAMIJING READY 795 ms=" + dmjReadyMs());
  },
  // 790 打开大秘境房间（IdMsg{str: roomId} → Room）：客户端 0==code 才开 FubenRoomDlg，
  // 回包必须是完整 Room（playersNum 与 playerInfo 长度一致）
  790: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ""));
    if (!room) return ackCode(ctx, 790, -1, uuid);
    ctx.send(790, roomPayload(room, String(ctx.player?.id ?? "")), 0, uuid);
    ctx.log("DAMIJING ROOM 790 " + room.roomId + " map=" + room.mapId + " n=" + room.members.length);
  },
  // 792 BOSS 信息（IdMsg{str: mapId}）：hot 表没有响应类型 → 空帧推送（ProtoUtil.decode 恒 null）
  792: (_d, ctx, uuid) => {
    ctx.push(792, null, 0, uuid);
    ctx.log("DAMIJING BOSS 792 ack");
  },
  // 793 准备/取消准备（JoinRoom{mapId,roomId,type}；0=准备 / 1=取消；proto3 省略 0）：无响应类型 → 空帧 + 全房广播
  793: (d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 793, -1, uuid);
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ""));
    if (!room || !isMember(room, pl.id)) return ackCode(ctx, 793, -1, uuid);
    const ready = setReadyOf(room, pl.id, d?.type === undefined ? 0 : Number(d.type));
    ctx.push(793, null, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("DAMIJING READY 793 " + room.roomId + " " + pl.name + " -> " + ready);
    maybeLaunchRoom(room, ctx);
  },
  // 798 BOSS 实时血量（IdMsg{str: mapId} → DmjCopyMapMonster）：bossInfo 必须 >= 1 行
  // （FubenView 直接读 bossInfo[0].death），leftime 必须是能 Number 的字符串
  798: (d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 798, -1, uuid);
    const mapId = String(d?.str ?? pl.mapId ?? "");
    const body = dmjBossInfoPayload(mapId, [...ctx.monsters.values()], { allocationType: 4, teamMode: 0, time: 0 });
    ctx.send(798, body, 0, uuid);
    ctx.log("DAMIJING BOSS 798 " + mapId + " n=" + body.bossInfo.length + " box=" + body.boxCount);
  },
  // 801 成就面板（无请求体 → IntStrList{str: 进度, list: [{strValue: 成就id, intValue: 0/1/2}]}）
  801: (_d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 801, -1, uuid);
    const body = dmjAchPayload(pl, String(pl.mapId ?? ""));
    ctx.send(801, body, 0, uuid);
    ctx.log("DAMIJING ACH 801 points=" + body.str + " n=" + body.list.length);
  },
  // 802 领成就奖励（IdMsg{str: 成就id}）：无响应类型 → 空帧；领完客户端会重发 801
  802: (d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 802, -1, uuid);
    const res = dmjAchClaim(pl, String(d?.str ?? ""), String(pl.mapId ?? ""));
    if (res.ok && res.row) {
      for (const rw of dmjParseRewards(res.row.rewards)) {
        if (rw.tempId === "10004") pl.gold += scaleGold(rw.count);
        else if (rw.tempId === "10002") pl.money += scaleGoldMoney(rw.count);
        else { addItemToBag(ctx, rw.tempId, rw.count); pushItemStock(ctx, pl, rw.tempId); }
      }
      world.save();
    }
    ctx.push(802, null, res.ok ? 0 : -1, uuid);
    ctx.log("DAMIJING ACH CLAIM " + String(d?.str ?? "-") + " -> " + res.reason);
  },
  // 804 排行榜（无请求体 → DreamRankResp）：DreamRankPlayer 为空时客户端显示未上榜
  804: (_d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 804, -1, uuid);
    const body = dmjRankPayload(pl, String(pl.mapId ?? ""));
    ctx.send(804, body, 0, uuid);
    ctx.log("DAMIJING RANK 804 rows=" + body.DreamRankPlayer.length + " my=" + body.myRank);
  },
  // 805 周榜（IntMsg{it: 赛季 verNum} → DmjWeekRank）：mapId 必须命中 FubenConfig
  805: (d, ctx, uuid) => {
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 805, -1, uuid);
    const body = dmjWeekPayload(pl, Number(d?.it ?? 0));
    ctx.send(805, body, 0, uuid);
    ctx.log("DAMIJING WEEK 805 " + body.mapId + " ceng=" + body.curWeekCeng);
  },
  // 1063 团本在场刷新（无请求体 → Int2Msg）：客户端收到 330 后必发，回当前人数
  1063: (_d, ctx, uuid) => {
    const n = scenePeersOf(ctx).length;
    ctx.send(1063, { it1: n, it2: 0 }, 0, uuid);
    ctx.log("TEAM FUBEN REFRESH n=" + n);
  },

  // 1512 团本援战按钮（无请求体 → IdMsg）：客户端只判 code，str 恒空
  1512: (_d, ctx, uuid) => ctx.send(1512, { str: "" }, 0, uuid),
  // 2053 投掷道具（IdMsg{str: tempId}，无响应类型）：只回空 ack
  // batch26i TC-023：客户端 TeamMapFubenView.btnThrow 只发不听回调、无二次回包链，
  // 且本仓库无投掷物消耗/效果台账（无配置锚点）⇒ 恒空 ack 且不扣道具；补效果需官服抓包后另开项。
  2053: (d, ctx, uuid) => {
    ctx.ack(2053, uuid);
    ctx.log("COPY THROW " + String(d?.str ?? "-"));
  },
  // ==== 第 83 轮：纷争魔塔（GuildMoTa 1401/1402/1403/1418/1420/1422/1424/1426/1427/1164）====
  // 客户端语义与硬约束全部写在 server/src/mota.ts 顶部注释里。阶段机与公会战一致是「压缩周期」，
  // 由 MOTA_SIGN_MS / MOTA_PRE_MS / MOTA_READY_MS / MOTA_MATCH_MS / MOTA_REST_MS 控制（默认 10/10/3/20/5 分钟）。
  // 1401 活动信息（IdMsg{str guildId} → GuildMoTaInfo）：顺带推进阶段
  1401: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) {
      ctx.send(1401, motaActivityPayload(null, motaEmptyState(), 0), 0, uuid);
      return ctx.log('MOTA ACTIVITY no-guild id=' + String(d?.str ?? '-'));
    }
    if (motaTickNotice(st, ctx)) world.save();
    ctx.send(1401, motaActivityPayload(p, st, p.guild?.members.length ?? 1), 0, uuid);
    ctx.log('MOTA ACTIVITY ' + st.guildId + ' phase=' + st.phase + ' sign=' + st.signPlayers.length + ' ceng=' + st.ceng + ' score=' + st.guildScore);
  },
  // 1402 报名（IntMsg{it}：it=1 玩家报名 / it=0 公会报名 → SignUpGuildMoTaInfo）
  1402: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const body = (q: typeof p, s: typeof st) => ({
      isGuildSignUp: s?.guildSign ? 1 : 0,
      isPlayerSignUp: q && s && s.signPlayers.includes(String(q.id)) ? 1 : 0,
      signUpCount: s ? s.signPlayers.length : 0,
      closeTime: s ? String(Math.max(0, s.phaseEndsAt - Date.now())) : '0',
    });
    if (!p || !st) return ctx.send(1402, body(null, null), -1, uuid);
    const isGuildSign = Number(d?.it ?? 0) === 0;
    const me = p.guild?.members.find((m) => m.id === p.id);
    const isLeader = me?.rank === 1 || me?.rank === 2;
    if (isGuildSign && !isLeader) {
      ctx.send(1402, body(p, st), -1, uuid);
      return ctx.log('MOTA SIGN reject guild-sign not-leader ' + p.name + ' rank=' + (me?.rank ?? '-'));
    }
    if (!motaSign(p, st, isGuildSign)) {
      ctx.send(1402, body(p, st), -1, uuid);
      return ctx.log('MOTA SIGN reject ' + p.name + ' guildSign=' + isGuildSign + ' phase=' + st.phase + ' n=' + st.signPlayers.length);
    }
    world.save();
    ctx.send(1402, body(p, st), 0, uuid);
    broadcastMota(st.guildId, ctx);
    ctx.log('MOTA SIGN ' + p.name + ' guildSign=' + isGuildSign + ' n=' + st.signPlayers.length + ' phase=' + st.phase);
  },
  // 1403 名册/申请列表（IntMsg{it}：it=1 申请列表 / it=0 关闭面板 → GuildMoTaPlayerInfo）
  1403: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const infoType = Number(d?.it ?? 1);
    if (!p || !st) return ctx.send(1403, motaPlayerInfoPayload(null, motaEmptyState(), [], infoType), 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const views = motaViewsByIds(ctx, infoType === 1 ? motaApplyIds(st) : st.roster);
    ctx.send(1403, motaPlayerInfoPayload(p, st, views, infoType), 0, uuid);
    ctx.log('MOTA PLAYER INFO ' + p.name + ' type=' + infoType + ' n=' + views.length
      + ' apply=' + motaApplyIds(st).length + ' roster=' + st.roster.length + ' auto=' + st.autoAgree);
  },
  // 1404 入队审批（IntStrMsg{intValue:kind, strValue:playerId}，两表都没有 resp 类型）
  // 客户端 GuildMoTaApplyDlg / GuildMoTaTeamInfoDlg 的 addEvent(S2C_1404) 只判 code==0，然后重发 1403；
  // 所以成功路径必须 push 空帧（ctx.send 会抛 "no response type for msgId 1404"）。
  1404: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.push(1404, null, -1, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (!(me?.rank === 1 || me?.rank === 2)) {
      ctx.push(1404, null, -1, uuid);
      return ctx.log('MOTA APPLY reject not-leader ' + p.name + ' rank=' + (me?.rank ?? '-'));
    }
    if (motaTickNotice(st, ctx)) world.save();
    const kind = Number(d?.intValue ?? 0);
    const target = String(d?.strValue ?? '');
    const members = (p.guild?.members ?? []).map((m) => m.id);
    // 第 189 轮 Batch-A7：kind=5 的剔除集 = 调用前的「已报名但不在名册」= motaApplyIds（调用后这些人已消失）
    const drop5 = kind === 5 ? motaApplyIds(st).slice() : [];
    // 第 198 轮：kind=4「全部同意」只通知本次真正新增进名册的人
    const rosterBefore = st.roster.slice();
    const changed = motaApply(st, kind, target, members);
    if (changed) world.save();
    ctx.push(1404, null, changed || kind === 4 || kind === 5 ? 0 : -1, uuid);
    ctx.log('MOTA APPLY ' + p.name + ' kind=' + kind + ' target=' + (target || '-')
      + ' changed=' + (changed ? 1 : 0) + ' apply=' + motaApplyIds(st).length + ' roster=' + st.roster.length);
    if (changed) broadcastMota(st.guildId, ctx);
    // 第 198 轮：1416 三/四/五类 = 审批结果本身（入队成功 / 报名被拒 / 被移出）
    if (changed) {
      if (kind === 1 || kind === 3) motaNoticeOne(target, MOTA_NOTICE_JOIN_OK, ctx);
      else if (kind === 2) motaNoticeOne(target, MOTA_NOTICE_JOIN_REJECT, ctx);
      else if (kind === 4) {
        for (const id of st.roster) if (!rosterBefore.includes(id)) motaNoticeOne(id, MOTA_NOTICE_JOIN_OK, ctx);
      } else if (kind === 5) {
        for (const id of drop5) motaNoticeOne(id, MOTA_NOTICE_JOIN_REMOVE, ctx);
      }
      ctx.log('MOTA NOTICE 1416 apply kind=' + kind + ' target=' + (target || '-'));
    }
    // 第 189 轮 Batch-A7：1419 只推当事人（客户端判 e.str==selfId 才弹「您已被移出纷争魔塔参赛队伍」）
    if (changed) {
      const kicked = kind === 2 ? [target] : kind === 5 ? drop5 : [];
      for (const kid of kicked) {
        const one = a7MotaKickPayload(kid);
        if (!one.ok) continue;
        for (const kc of ctxsOfPlayer(kid)) if (kc.player) kc.push(1419, one.body, 0, 0);
      }
      if (kicked.length) ctx.log('A7 1419 kick ' + kicked.join(',') + ' kind=' + kind);
    }
  },
  // 1413 自动同意开关（IntMsg{it:0|1}；无 resp 类型 → 空 ack，回显走 1403.isAutoAgree）
  1413: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.ack(1413, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (me?.rank === 1 || me?.rank === 2) {
      if (motaTickNotice(st, ctx)) world.save();
      st.autoAgree = Number(d?.it ?? 0) === 1 ? 1 : 0;
      world.save();
      ctx.log('MOTA AUTO ' + p.name + ' auto=' + st.autoAgree);
    }
    ctx.ack(1413, uuid);
  },
  // 1418 战场信息（无 req → GuildMoTaBossInfo）：Boss / 资源点 / 在场玩家 / 剩余秒数 / 积分
  1418: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1418, motaBossPayload(null, motaEmptyState(), []), 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const peers = motaPeerList(ctx);
    ctx.send(1418, motaBossPayload(p, st, peers), 0, uuid);
    ctx.log('MOTA BOSS INFO ' + p.name + ' ceng=' + st.ceng + ' peers=' + peers.length);
  },
  // 1420 战场广播（无 req → GuildMoTaBroadcastInfo）：客户端直接读 .length，空也必须发数组
  1420: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1420, { guildMoTaBroadcast: [] }, 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const peers = motaPeerList(ctx);
    ctx.send(1420, motaBroadcastPayload(p, st, peers), 0, uuid);
    ctx.log('MOTA BROADCAST ' + p.name + ' phase=' + st.phase + ' peers=' + peers.length);
  },
  // 1422 队伍查看（IdMsg{str mapId} → TeamFuBenPlayer）：GuildMoTaTeamLookDlg
  1422: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1422, null, -1, uuid);
    const views = guildViews(ctx);
    ctx.send(1422, motaTeamPayload(p, views), 0, uuid);
    ctx.log('MOTA TEAM LOOK ' + p.name + ' map=' + String(d?.str ?? '-') + ' n=' + views.length);
  },
  // 1424 公会榜（无 req → GuildMoTaSettleInfo）：GuildMoTaDataDlg 读 guildHramRank
  1424: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1424, { guildHramRank: [], playerScoreThird: 0, curCeng: 1, awards: [], playerScoreFirst: 0, playerScoreSecond: 0 }, 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const views = guildViews(ctx);
    ctx.send(1424, motaSettlePayload(p, st, views), 0, uuid);
    ctx.log('MOTA SETTLE ' + p.name + ' ceng=' + st.ceng + ' rows=' + views.length);
  },
  // 第 121 轮：1423 结算推送（Manager→SettlementDlg，复用 R120 结算 builder；带非空 awards 供 ItemCell 初始化）
  1423: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const views = guildViews(ctx);
    const payload = st ? motaSettlePayload(p, st, views) : { guildHramRank: [{ id: String(p?.guild?.id ?? 'g1'), name: String(p?.guild?.name ?? '魔塔公会'), serverId: 's1', score: 8000, rank: 1, ceng: 1 }], playerScoreThird: 0, curCeng: 1, awards: [], playerScoreFirst: 8000, playerScoreSecond: 0 };
    payload.awards = [{ tempId: 'I0010007', uuid: 'mota-award-1', count: 30, createTime: String(Date.now()), itemLv: 1 }];
    ctx.send(1423, payload, 0, uuid);
  },
  // 1426 我的坐标（无 req → Str2Msg{strValue=x, strValue2=y}）：GuildMoTaManager.updatePlayerPos
  1426: (_d, ctx, uuid) => {
    ctx.send(1426, motaPosPayload(ctx.px, ctx.py), 0, uuid);
    ctx.log('MOTA POS ' + (ctx.player?.name ?? '-') + ' ' + ctx.px + ',' + ctx.py);
  },
  // 1164 击杀榜（无 req → PVPKillRankList）：PVPKillMostView 显示同场击杀数
  1164: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p) return ctx.send(1164, { rankInfo: [] }, 0, uuid);
    if (st) {
      const peers = motaPeerList(ctx);
      ctx.send(1164, motaKillRankPayload(st, peers), 0, uuid);
      ctx.log('MOTA KILL RANK ' + p.name + ' rows=' + peers.length);
      return;
    }
    // 第 103 轮：不在魔塔房间里时同一个号被前线战场复用（BattlefrontView.showKillPlayerInfo）
    const sc = bfEnterScene(p);
    ctx.send(1164, bfKillPayload(sc), 0, uuid);
    ctx.log('BFSCENE 1164 ' + p.name + ' actors=' + sc.actors.size);
  },
  1623: (_d, ctx, uuid) => ctx.send(1623, partnersPayload(ctx.player), 0, uuid),
  1803: (_d, ctx, uuid) => ctx.send(1803, partnersPayload(ctx.player), 0, uuid),
  // ==== 第 85 轮：活动中心（愚人节 901/903/905/907/1851/1856/1861、半周年 1311–1330/1883/1887、十一活动 1431–1450）====
  // 三套活动在客户端是换皮镜像（消息骨架一致，只有寻宝/探宝各一号专属），载荷与四条不变量
  // 见 server/src/activities.ts 顶部。全部只读：所有领取状态回「未领取/未购买」，不写玩家存档。
  1201: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1201, tbSignPayload(p), 0, uuid);
    ctx.log("TB SIGN PANEL " + (p?.name ?? "-"));
  },
  // 1202 领每日签到：{strValue:TbSignData.id, intValue:1 普通 / 2 补签} -> IdsMsg{strs}
  // 客户端拿 strs 的每个 id 回查 TbSignData.item 拼奖励面板，回包后自己重发 1201。
  1202: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbSignClaim(p, String(d?.strValue ?? ''));
    if (!p || !r.ok) {
      ctx.send(1202, null, -1, uuid);
      ctx.log("TB SIGN CLAIM REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1202, { strs: r.strs }, 0, uuid);
    ctx.log("TB SIGN CLAIM " + p.name + " id=" + r.id);
  },
  // 1203 领累计签到：{str:TbSignRewardData.id} -> IdsMsg{strs}（同样回 id，客户端查 TbSignRewardData.item）
  1203: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbSignAwardClaim(p, String(d?.str ?? ''));
    if (!p || !r.ok) {
      ctx.send(1203, null, -1, uuid);
      ctx.log("TB SIGN AWARD REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1203, { strs: r.strs }, 0, uuid);
    ctx.log("TB SIGN AWARD " + p.name + " id=" + r.id);
  },
  // 1205 捐献：{strValue:道具 id, intValue:客户端持有的总数} -> Int2Msg{it1:新等级, it2:捐献值}
  // 客户端只读 it1 播升级动画，进度条用本地值，所以必须同时推 1206 刷新 juanxianMap。
  1205: (d, ctx, uuid) => {
    const p = ctx.player;
    const itemId = String(d?.strValue ?? '');
    if (!p) { ctx.send(1205, { it1: 1, it2: 0 }, -1, uuid); return; }
    const peers = p.accountId && typeof world.listByAccount === 'function' ? world.listByAccount(p.accountId) : [];
    if (peers.length) tbEnsureAccountShared(p, peers);
    const type = tbDonateType(itemId);
    const want = Math.max(0, Math.floor(Number(d?.intValue ?? 0) || 0));
    const have = countItem(p, itemId);
    const n = Math.min(want || have, have);
    const r = tbDonate(p, itemId, n);
    if (!r.ok) {
      const panel = tbPanelPayload(p, type);
      ctx.send(1205, { it1: panel.level, it2: panel.jinduValue }, -1, uuid);
      ctx.log("TB DONATE REJECT " + p.name + " item=" + itemId + " type=" + type + " want=" + want + " have=" + have);
      return;
    }
    if (n > 0) {
      const before = (p.items ?? [])
        .filter((i) => i.tempId === itemId)
        .map((i) => ({ uuid: i.uuid, tempId: i.tempId, bag: i.bag ?? 0, slot: i.slot ?? 0 }));
      if (consumeItems(p, [{ tempId: itemId, count: n }])) {
        pushItemStock(ctx, p, itemId);
        // consumeItems 会把 count<=0 的格子从 p.items 删掉，pushItemStock 找不到已删格子，需补发 delList
        const afterIds = new Set((p.items ?? []).filter((i) => i.tempId === itemId).map((i) => i.uuid));
        const delList = before
          .filter((b) => !afterIds.has(b.uuid))
          .map((b) => ({ uuid: b.uuid, tempId: b.tempId, count: 0, bag: b.bag, curr: b.slot, tar: b.slot }));
        if (delList.length) ctx.send(10, { addList: [], delList, uptList: [], operate: 2 }, 0, 0);
      }
    }
    if (peers.length) tbSyncAccountShared(p, peers);
    world.save();
    ctx.send(1205, { it1: r.it1, it2: r.it2 }, 0, uuid);
    ctx.push(1206, tbPanelPayload(p, type), 0, 0);
    ctx.log("TB DONATE " + p.name + " item=" + itemId + " type=" + type + " n=" + n + " jindu=" + r.it2 + " lv=" + r.it1);
  },
  // 1206 嘉奖 / 劫境面板：{it:1 嘉奖(Jiake) / 2 劫境(JieJing)} -> JuanXianPanel
  // infos[].status 用 RewardState（0 未完成 / 1 可领 / 2 已领），不是 TBSignState。
  1206: (d, ctx, uuid) => {
    const p = ctx.player;
    if (p?.accountId && typeof world.listByAccount === 'function') {
      tbEnsureAccountShared(p, world.listByAccount(p.accountId));
    }
    ctx.send(1206, tbPanelPayload(p, d?.it), 0, uuid);
  },
  // 1207 领任务奖励：{it1:面板 type, it2:TbTaskData.ID} -> JuanXianPanel（同 1206 载荷）
  1207: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbTaskClaim(p, d?.it1, d?.it2);
    if (!p || !r.ok) {
      ctx.send(1207, tbPanelPayload(p, d?.it1), -1, uuid);
      ctx.log("TB TASK CLAIM REJECT " + (p?.name ?? "-") + " type=" + Number(d?.it1 ?? 0) + " id=" + Number(d?.it2 ?? 0));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1207, tbPanelPayload(p, d?.it1), 0, uuid);
    ctx.log("TB TASK CLAIM " + p.name + " id=" + r.id);
  },
  // 1208 领战令等级奖励：{it:面板 type}，没有响应类型 -> 空 ack + 推 1206 刷新
  1208: (d, ctx, uuid) => {
    const p = ctx.player;
    const peers = p?.accountId && typeof world.listByAccount === 'function' ? world.listByAccount(p.accountId) : [];
    if (p && peers.length) tbEnsureAccountShared(p, peers);
    const type = Number(d?.it ?? 1) === 2 ? 2 : 1;
    const r = tbZhanlingClaim(p, type);
    if (!p || !r.ok) {
      ackCode(ctx, 1208, -1, uuid);
      ctx.log("TB ZHANLING REJECT " + (p?.name ?? "-") + " type=" + type);
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    if (p && peers.length) tbSyncAccountShared(p, peers);
    world.save();
    ackCode(ctx, 1208, 0, uuid);
    ctx.push(1206, tbPanelPayload(p, type), 0, 0);
    ctx.log("TB ZHANLING CLAIM " + p.name + " type=" + type + " lv=" + r.level);
  },
  // 1209 / 1215 排行榜 TuanBenRankResp（同参）。count 是百分比，endTime 是绝对秒。
  1209: (_d, ctx, uuid) => {
    ctx.send(1209, tbRankPayload(ctx.player), 0, uuid);
  },
  // 1210 领排行奖励（无载荷）-> IntMsg{it:领取后的状态，3 = 已领}，客户端随后自己发 1215。
  1210: (_d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbRankClaim(p);
    if (!p || !r.ok) {
      // 第243轮：失败帧必须 0 字节。客户端 onDealMessage 在 code<0 时
      // 无条件按 S2C_20=ErrorMsg 解码 body，若这里发 IntMsg{it:1}=0801，
      // protobufjs 用 repeated string param(=1,wire2) 读 varint tag 0x08
      // 会把 0x01 当长度读越界，抛 RangeError: index out of range 2+1>2。
      // 空 body 触发 a.length>0 守卫跳过解码（与 F81 code=0 空帧 TypeError 不同分支）。
      ctx.send(1210, null, -1, uuid);
      ctx.log("TB RANK CLAIM REJECT " + (p?.name ?? "-") + " it=" + r.it);
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1210, { it: r.it }, 0, uuid);
    ctx.log("TB RANK CLAIM " + p.name);
  },
  // 1211 礼包列表：{it:1 充值档 / 2 货币档} -> TuanBenGiftResp{type, gift[{it1:id,it2:状态,it3:已购}], endTime}
  1211: (d, ctx, uuid) => {
    ctx.send(1211, tbGiftPayload(ctx.player, d?.it), 0, uuid);
  },
  // 1212 领货币免费礼包 {str:id} -> TuanBenGiftResp（回刷新后的列表）
  1212: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbGiftClaim(p, 2, d?.str);
    if (!p || !r.ok) {
      ctx.send(1212, tbGiftPayload(p, 2), -1, uuid);
      ctx.log("TB GIFT MONEY REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1212, tbGiftPayload(p, 2), 0, uuid);
    ctx.log("TB GIFT MONEY " + p.name + " id=" + String(d?.str ?? ''));
  },
  // 1213 领充值免费礼包 {str:id} -> TuanBenGiftResp（付费档客户端走 sendRechargeById，服务端不碰）
  1213: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbGiftClaim(p, 1, d?.str);
    if (!p || !r.ok) {
      ctx.send(1213, tbGiftPayload(p, 1), -1, uuid);
      ctx.log("TB GIFT RECHARGE REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1213, tbGiftPayload(p, 1), 0, uuid);
    ctx.log("TB GIFT RECHARGE " + p.name + " id=" + String(d?.str ?? ''));
  },
  // 1215 排行榜刷新（与 1209 完全同参，客户端从 TBMingLuoView 单独发）
  1215: (_d, ctx, uuid) => {
    ctx.send(1215, tbRankPayload(ctx.player), 0, uuid);
  },
  // 1216 团本开放状态 TbCopyMapStatus：status[].strValue 必须是 FubenConfig.mapId，
  // 且 huodongTime（字符串秒）必须晚于服务器当前时间 —— 客户端只有活动未结束才会自动 initActivityMsg。
  1216: (_d, ctx, uuid) => {
    ctx.send(1216, tbOpenPayload(), 0, uuid);
  },
  // ---- TBC 前夕活动（server/src/tbc.ts，第 89 轮）：签到 / 通行证 / 礼包 / 兑换 / 年兽 / 排行 ----
  // 1481 签到面板 QDInfo：awards[].qdIndex = TBCSignedData.day，state 用 TBSignState（1/2/3）。
  1497: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1497, -1, uuid);
    ctx.send(1497, mzTeamPayload(p), 0, uuid);
    ctx.log("TBC MZ OPEN " + p.name);
  },
  // 1498 木桩加伙伴：Int2StrMsg{strValue:伙伴 id, intValue:3, intValue2:技能序号} -> MzTeam
  1498: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1498, -1, uuid);
    const ok = mzAdd(p, String(d?.strValue ?? ''));
    ctx.send(1498, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("TBC MZ ADD " + p.name + " hb=" + String(d?.strValue ?? ''));
  },
  // 1499 木桩移除伙伴：IntStrMsg{intValue:3, strValue:伙伴 id} -> MzTeam
  1499: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1499, -1, uuid);
    const ok = mzRemove(p, String(d?.strValue ?? ''));
    ctx.send(1499, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("TBC MZ DEL " + p.name + " hb=" + String(d?.strValue ?? ''));
  },


  // ---- 魔塔联动（MT，server/src/mt.ts）第 92 轮：1681–1725 二十一号 ----
  // 1681 签到面板 QDInfo（无请求体，客户端 MTManager 进界面就发）
  1788: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1788, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid);
    const ok = mzAdd(p, gid);
    if (ok && Number(d?.intValue2 ?? 0)) setProgramIndex(p.id, gid, Number(d.intValue2));
    ctx.send(1788, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("LIKEDAO 1788 add " + p.name + " hb=" + gid + " ok=" + (ok ? 1 : 0));
  },
  // 1789 世界 Boss 移除伙伴：IntStrMsg{intValue:5, strValue:伙伴 id} -> MzTeam
  1789: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1789, null, -1, uuid);
    const ok = mzRemove(p, gid);
    ctx.send(1789, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("LIKEDAO 1789 del " + p.name + " hb=" + gid + " ok=" + (ok ? 1 : 0));
  },
  // 1790 世界 Boss 切伙伴方案：IntStrMsg{strValue:伙伴 id, intValue:方案} -> 无 resp（ack-only）
  1790: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1790, -1, uuid);
    setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1790, 0, uuid);
    ctx.log("LIKEDAO 1790 skill " + p.name + " " + gid);
  },
  // 1500 年兽/tbceve 切伙伴方案：IntStrMsg{strValue:伙伴 id, intValue:方案} -> 无 resp（ack-only）
  1500: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1500, -1, uuid);
    setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1500, 0, uuid);
    ctx.log("LIKEDAO 1500 skill " + p.name + " " + gid);
  },

  // ---- 前线战场（魔墟战场 Battlefront 1141–1193）第 102 轮 ----
  // 1141 -> RobotAccepttask：战场任务列表（3 条：参战 3 场 / 击杀 1 人 / 胜利 1 场）
  2091: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2091, { robotTask: [] }, 0, uuid); return; }
    ctx.send(2091, hjTaskPayload(p), 0, uuid);
    ctx.log('HJZC 2091 ' + p.name + ' tasks=' + hjTasks().length);
  },
  // 2094 同场景玩家（IdMsg{str:mapId} → Partners）：players 不含自己，skillPrograms 与 players 同长
  2094: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    const others = [...liveCtxs].filter((c) => c !== ctx && c.player && hjPlayerMap(c.player) === mapId);
    const players = others.map((c) => hjViewPlayer(c.player as PlayerRecord));
    ctx.send(2094, {
      players,
      skillPrograms: players.map(() => ({ list: [] })),
      skillDefPrograms: [],
      moNengDefPrograms: [],
    }, 0, uuid);
    ctx.log('HJZC 2094 ' + (p ? p.name : '-') + ' map=' + mapId + ' others=' + players.length);
  },
  // 2096 队主踢人（Id2Msg{str1:mapId,str2:targetId}，无 resp → 只回 code）
  2096: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str1 ?? (p ? hjPlayerMap(p) : ''));
    const targetId = String(d?.str2 ?? '');
    if (!p || !targetId || targetId === p.id || hjTeamOf(mapId)[0] !== p.id) { ackCode(ctx, 2096, -1, uuid); return; }
    const r = hjTeamDrop(mapId, targetId);
    ackCode(ctx, 2096, r.ok ? 0 : -1, uuid);
    if (r.ok) for (const c of ctxsOfPlayer(targetId)) c.push(2099, hjTeamBody(mapId, c.player), 0, 0);
    ctx.log('HJZC 2096 kick ' + targetId + ' by ' + p.name + ' ok=' + r.ok);
  },
  // 2098 进入战场（IntStrMsg{intValue:战场序号,strValue:mapId}，无 resp）：登记队伍 + 计当日进场次数
  2098: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.strValue ?? (p ? hjPlayerMap(p) : ''));
    if (!p || !hjIsSceneMap(mapId)) { ackCode(ctx, 2098, -1, uuid); return; }
    // 已在本场 → 恒回 0（每日进场次数只做计数，本地不拦重复进场，否则反复进场会把自己锁死）
    const sameMap = hjPlayerMap(p) === mapId;
    const enter = hjEnter(p);
    // 只记战场场景标记，不改 p.mapId：fhjzc* 不在 MapConfig，改了会污染 returnMapId（见 hjzc.hjPlayerMap 注释）
    hjSetScene(p, mapId);
    hjTeamJoin(p, mapId);
    ackCode(ctx, 2098, enter.ok || sameMap ? 0 : -1, uuid);
    for (const c of ctxsOfPlayer(p.id)) c.push(2102, hjPowerPayload(p), 0, 0);
    // 第 191 轮：532 跑马灯（MarqueeData 10002「%s进入了%s(%s线)战场」）。客户端取
    // strs[1].split('.')[1] 当区服名、strs[2] 查 HJZCMapData.mapname、strs[3]+1 当线号；
    // 区服名沿用仓库统一 serverId 's1'，本服单线 ⇒ 线号恒 1（strs[3]='0'）。
    for (const other of world.allPlayers()) {
      for (const c of ctxsOfPlayer(other.id)) c.push(532, { strs: ['10002', 's1.s1', mapId, '0'] }, 0, 0);
    }
    ctx.log('HJZC 2098 ' + p.name + ' map=' + mapId + ' enter=' + enter.used + '/' + enter.max + ' ok=' + enter.ok);
  },
  // 2099 队伍（IdMsg{str:mapId} → MzTeam）
  2099: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    if (p && hjIsSceneMap(mapId)) hjTeamJoin(p, mapId);
    ctx.send(2099, hjTeamBody(mapId, p), 0, uuid);
    ctx.log('HJZC 2099 ' + (p ? p.name : '-') + ' map=' + mapId + ' team=' + hjTeamOf(mapId).length);
  },
  // 2100 战场节点（无 req → MapObjPositionInfo）：回全部节点（MapShowDlg.showHuiJinZCInfo 画采集物/据点）
  2100: (d, ctx, uuid) => {
    const p = ctx.player;
    const raw = d && typeof d === 'object' ? (d as Record<string, unknown>).str : undefined;
    const mapId = String(raw ?? (p ? hjPlayerMap(p) : ''));
    ctx.send(2100, hjPosPayload(mapId), 0, uuid);
    ctx.log('HJZC 2100 ' + (p ? p.name : '-') + ' map=' + mapId);
  },
  // 2101 战场信息（无 req → HuiJinInfo）：剩余秒 + 三类节点冷却 + 五个任务当前计数
  2101: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2101, { targetData: [], leftime: 0, boxRefTime: 0, jyRefTime: 0, oreRefTime: 0 }, 0, uuid); return; }
    ctx.send(2101, hjInfoPayload(p, Date.now(), hjPlayerMap(p)), 0, uuid);
    ctx.log('HJZC 2101 ' + p.name + ' map=' + p.mapId);
  },
  // 2102 战场能量（无 req → Int3Msg{it1:能量,it2:今日进场次数,it3:关闭标记 0 开放 / 1 已结束}）
  // 客户端 HuiJinZhanChangDlg 用 isOpen = (0 == e.it3) 决定开始按钮，所以这里不是人数上限。
  2102: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2102, { it1: 0, it2: 0, it3: hjOpenNow() ? 0 : 1 }, 0, uuid); return; }
    ctx.send(2102, hjPowerPayload(p), 0, uuid);
  },
  // 2104 公会属性开关（IntMsg{it}，无 resp → 只回 code；it 是「取反指令」）
  2104: (d, ctx, uuid) => {
    const p = ctx.player;
    const v = d ? d.it : undefined;
    if (!p || typeof v !== 'number') { ackCode(ctx, 2104, -1, uuid); return; }
    const next = hjToggleGuildAtt(p);
    ackCode(ctx, 2104, 0, uuid);
    ctx.log('HJZC 2104 ' + p.name + ' guildAtt=' + next);
  },
  // 2093 任务领奖（IdMsg{str:taskId} → IdMsg{str:taskId}）。客户端 HJZCMuBiaoDlg 收到 S2C_2093
  // 只做一次「重新拉 2091」，所以必须用 ctx.send 发（ackCode 既不计数也不会触发刷新）；
  // 奖励按 HJZCTaskData.awards 真实入包（数字 id 走 pushBag0，I 前缀走 addItemToBag）。
  // ---- 第 195 轮：追赶助力 2061–2064（HOT-only；2061 由登录链推送，无 handler）----
  2093: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '');
    if (!p) { ctx.send(2093, { str: taskId }, -1, uuid); return; }
    const r = hjTaskClaim(p, taskId);
    if (!r.ok) {
      ctx.send(2093, { str: taskId }, r.code, uuid);
      ctx.log('HJZC 2093 reject ' + p.name + ' ' + taskId + ' code=' + r.code);
      return;
    }
    for (const [tempId, count] of r.awards) {
      if (isVirtualItem(tempId)) pushBag0(ctx, tempId, count);
      else addItemToBag(ctx, tempId, count);
    }
    world.save();
    ctx.send(2093, { str: taskId }, 0, uuid);
    // 客户端会自己再拉一次 2091，这里顺手推一份，让「已领」状态立刻可见（多一帧无害）
    ctx.send(2091, hjTaskPayload(p), 0, uuid);
    ctx.log('HJZC 2093 claim ' + p.name + ' ' + taskId + ' awards=' + r.awards.map((a) => a[0] + 'x' + a[1]).join(','));
  },
  // 2095 伙伴方案入队（IntStr2Msg{intValue 方案序号, strValue 伙伴id, strValue2 副本id}，HOT 无 resp → 只回 code）。
  2095: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjParseJoin(d);
    if (!p || !r.ok) { ackCode(ctx, 2095, -1, uuid); ctx.log('HJZC 2095 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    // 客户端 _fubenId 只会是 HJZCMapData 里的真实战场 id（HJZCRoomDlg.refresh 用
    // getAllData(HJZCMapData)[_selectId].mapId），前缀校验不足以拦住脏值；用表名反查兜底，
    // 否则会凭空生成一个不存在的战场场景。
    if (!hjMapName(r.mapId)) { ackCode(ctx, 2095, -1, uuid); ctx.log('HJZC 2095 unknown-map ' + r.mapId); return; }
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room && hjValidMap(r.mapId)) {
      if (!addRobotToRoom(room, r.partnerId, p)) {
        ackCode(ctx, 2095, -1, uuid);
        ctx.log('HJZC 2095 join miss ' + room.roomId + ' ' + r.partnerId);
        return;
      }
    }
    psSet(p, 'skill', 0, r.partnerId, r.idx);
    world.save();
    ackCode(ctx, 2095, 0, uuid);
    if (room) broadcastRoom(room, ctx);
    ctx.log('HJZC 2095 ' + p.name + ' id=' + r.partnerId + ' map=' + r.mapId + ' idx=' + r.idx);
  },
  // 2105 选服列表（IdMsg{str:mapId} → IntStrList{list:[{intValue:该场在线人数,strValue:分线号}], str:mapId}）。
  // 客户端 getXianData 直接对 t.list 做 unshift，空 repeated 在 defaults:false 下会被省略成 undefined
  // → TypeError，所以这里恒给 1 行（未知图给 intValue 0，面板显示 0 人在线而不是崩）。
  2105: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    if (!hjIsSceneMap(mapId)) { ctx.send(2105, hjXianPayload(mapId, 0), 0, uuid); ctx.log('HJZC 2105 unknown map=' + mapId); return; }
    const online = [...liveCtxs].filter((c) => c.player && hjPlayerMap(c.player) === mapId).length;
    ctx.send(2105, hjXianPayload(mapId, online), 0, uuid);
    ctx.log('HJZC 2105 ' + (p ? p.name : '-') + ' map=' + mapId + ' online=' + online);
  },
  // ---- 收尾：最后几条「客户端会发」的消息 ----
  // 401 稀有 Boss 面板 BossPanelResp{list:Int3StrMsg{intValue=状态(0 存活),intValue2=刷新秒,intValue3=次数,strValue=点位 id}, type=页签}
  217: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.ack(217, uuid); return; }
    const mapId = String(p.mapId ?? "");
    // batch26i TC-022：读玩家真实 tbcLv（客户端 MainMiniMap TBC 支只读 intValue2/strValue2）。
    const body = ffKuafuExpPayload({ mapId, level: Number(p.lv ?? 0), tbcLv: Number((p as { tbcLv?: number } | null)?.tbcLv ?? 0) });
    ctx.send(217, body, 0, uuid);
    ctx.log("KUAFU EXP 217 " + p.name + " map=" + mapId + " lv=" + p.lv + " -> " + body.intValue + "/" + body.strValue + " " + body.intValue2 + "/" + body.strValue2);
  },
  // 721 组队副本状态 TeamFuBenStatus{teamFubenlist:Int4StrMsg}（strValue=副本 id）
  // ⚠️ 绝不能用 fubenIds()：那是 server/data/fuben.json 的单人副本命名空间（f1001..f1033 裸前缀），
  // 而客户端 TeamFubenManager.getSingFuBenStatus() 按 strValue==配置 id 匹配，组队行全是 `T_f1001..T_f1031`
  // 与 `T_syf1001..T_syf1031` ⇒ 两套命名空间零重叠，getSingFuBenStatus() 恒返回 null，
  // TeamFuBenView / TeamFubenAgainDlg / TeamFubenCengDlg 裸读 `.intValue` 抛 TypeError，
  // cc.EventTarget.emit 不 try/catch ⇒ showSubView 链断掉，真机点「团本」页签直接关面板（r316 Stage 0 实证 P0）。
  // 行集与 4 个 int 全由 FubenConfig / TuanBenCengData 驱动，见 fubenflow.teamFubenStatusRows()。
  //
  // r322 Stage 0（D1 + D8）：**只有 intValue2 按玩家解锁态覆写**，行集与另外 3 个 int 仍是纯配置投影
  // （`teamFubenStatusRows()` 一行不改 ⇒ `tools/check-teamfuben721.mjs` 的官服逐字段对拍继续成立）。
  // 客户端 `TeamFuBenView.refreshSingleItem` 里 `at = 0 == Q.intValue2`：at 为真 ⇒ 按钮整片置灰
  // （`setAllGray`）+ `rt()` 走未解锁分支弹 SCRIPTFANYI002273..002280；intValue2 != 0 才放行建房。
  // 官服 50 行恒 0 是「样本号都没达标」，不是「恒 0 的配置投影」。解锁口径见 fubenflow.teamFubenUnlocked()。
  721: (_d, ctx, uuid) => {
    const p = ctx.player;
    const rows = teamFubenStatusRowsFor({
      lv: Number(p?.lv ?? 0),
      tbcLv: Number((p as { tbcLv?: number } | null)?.tbcLv ?? 0),
      equipLv: p ? equipLvOf(p) : 0,
      clears: p?.fubenClears ?? {},
    });
    ctx.send(721, { teamFubenlist: rows }, 0, uuid);
    // 第 189 轮 Batch-A5：721 之后按同一份行逐行推 722。客户端 S2C_722 按 strValue 命中后**整行替换**
    // teamFubenStatus[i]，所以 722 必须带与 721 相同的 4 个 int；给 {} 会把刚设的 intValue 覆盖成 0。
    for (const row of rows) {
      const st = fpTeamFubenStatus(row.strValue, row, true);
      if (st.ok && st.body) ctx.push(722, st.body, 0, 0);
    }
    ctx.log("TEAM FUBEN LIST 721 " + rows.length + " rows -> 722");
  },
  // 726 团本许愿列表（C2S_726 无请求体；HOT 才有 IntStrMsgList resp）。
  // 本服无许愿台账（TeamFubenWishList 恒 no-data）⇒ 只回空 ack，绝不发 {list:[]}（OLD 无 resp 会抛）。
  726: (_d, ctx, uuid) => ctx.ack(726, uuid),
  // 431 团本战令红点（无请求体 → IntStrMsgList{list,hdEndTime}，HOT-only）
  // 客户端 redCheckObject 同时登记 mainType 与 teamZhanling[0] 两种键 ⇒ 每组发两行（ffZhanlingRedList 已处理）。
  // 口径与 491/492 共用一本账（p.funds 已购 / p.fundClaimed 已领），领完自动消失；claim key 必须与 492 逐字一致。
  431: (_d, ctx, uuid) => {
    const p = ctx.player;
    const claimedSet = new Set(p?.fundClaimed ?? []);
    const res = ffZhanlingRedList({
      level: Number(p?.lv ?? 0),
      bought: (g) => (p ? boughtFund(p, Number(g)) : false),
      claimed: (k) => claimedSet.has(k),
    });
    ctx.send(431, { list: res.list, hdEndTime: res.hdEndTime }, 0, uuid);
    ctx.log("TEAM ZHANLING 431 " + (p?.name ?? "-") + " red=" + (res.detail.filter((x) => x.red).map((x) => x.group).join(",") || "-") + " n=" + res.list.length);
  },
    // 187 公会召集（SkillQuick → SkillQuick）：客户端 onBtnClickGo 发的是
// 188 快捷技能 QuickMoveResp{skillQuick:[{index,skillId,auto}]}：第228轮改成真台账。
  // 189 副本 BOSS 首杀奖励：C2S_324 Id2Msg{str1:mapId, str2:bossId}
  // 两套表 resp 都是 null（OLD/HOT 同）→ 只能 ack；发奖在服务端内部按 FubenBossConfig.firstDrops 完成。
  // 客户端 FubenDropsDlg 只关心 code==0，重复领取也回 ack，避免点了没反应。
  324: (d, ctx, uuid) => {
    const p = ctx.player;
    const bossId = String(d?.str2 ?? '').trim();
    const mapId = String(d?.str1 ?? '').trim();
    if (!p) { ctx.ack(324, uuid); return; }
    // batch33：宝箱链图（bossListOf 非空且场景已登记宝箱）的 324 是通关首领奖励：
    // 须全 Boss 死且全箱已开，且每个 boss 只发一次（firstKillPaid 幂等）；条件不满足不发帧、不发奖，只 ack。
    const bosses = bossListOf(mapId);
    const sceneBoxes = (ctx.scene?.bossBoxes ?? (ctx as unknown as { bossBoxes?: Map<string, { bossId: string; opened: boolean }> }).bossBoxes) as Map<string, { bossId: string; opened: boolean }> | undefined;
    const hasBoxes = bosses.length > 0 && !!sceneBoxes && sceneBoxes.size > 0;
    if (hasBoxes) {
      const allOpened = bosses.every((bid) => {
        let spawned = false;
        for (const b of sceneBoxes!.values()) if (b.bossId === bid) { spawned = true; if (!b.opened) return false; }
        return spawned;
      });
      const allDead = bosses.every((bid) => [...ctx.monsters.values()].some((m) => m.tId === bid && m.dead));
      const claim = claimStateOf(p) as { claimed?: Record<string, true>; firstKillPaid?: Record<string, true>; firstKillDoneDay?: Record<string, string> };
      claim.firstKillPaid ??= {};
      claim.firstKillDoneDay ??= {};
      const already = claim.firstKillPaid[bossId] === true;
      if (!allOpened || !allDead || !bosses.includes(bossId) || already) {
        ctx.ack(324, uuid);
        // batch47：拒绝也要推一帧 323 —— 客户端红点只认 323.BossInfo.firstKill，不推就等于
        // 「点了领取没反应、! 一直亮」。（本行注释自 batch33 起就有，但代码一直没真推。）
        ctx.send(323, { mapId, bossInfo: bossInfo323RowsOf(ctx, p, mapId) }, 0, 0);
        ctx.log(`FUBEN FIRSTCLEAR 324 reject map=${mapId} boss=${bossId} opened=${allOpened ? 1 : 0} dead=${allDead ? 1 : 0} already=${already ? 1 : 0}`);
        return;
      }
      const r = fcClaimFirstClear(claimStateOf(p), String(p.id), bossId);
      if (r.ok) {
        p.fubenClaim = r.state;
        const st = claimStateOf(p) as { firstKillPaid?: Record<string, true>; firstKillDoneDay?: Record<string, string> };
        (st.firstKillPaid ??= {})[bossId] = true;
        st.firstKillDoneDay ??= {};
        // 323 的 firstKill=2 需在重进后仍可推出：记当日（与客户端同日口径，见 combat bossInfo323）。
        st.firstKillDoneDay[bossId] = new Date().toISOString().slice(0, 10);
        grantDropRows(ctx, r.rows);
        // 通关奖励走 S2C_32 下发（官服 seq32118 同形：ItemsResp{items:[{tempId,count}]}）。
        ctx.send(32, { items: r.rows.map((x) => ({ tempId: x.tempId, count: x.count })) }, 0, uuid);
        // batch47：只把「确实领过的 boss」置 2/0，其余按 开箱 1/0、已死未开 1/1 推 ——
        // 旧实现一律 2/0 会把其它 boss 的「可领首杀」红点一起抹掉（同图多 boss 各自首杀）。
        ctx.send(323, { mapId, bossInfo: bossInfo323RowsOf(ctx, p, mapId) }, 0, 0);
        pushWalletAll(ctx, p, uuid);
        world.save();
        ctx.ack(324, uuid);
        ctx.log(`FUBEN FIRSTCLEAR 324 map=${mapId} boss=${bossId} ok=1 drops=${r.rows.length}`);
        return;
      }
      ctx.ack(324, uuid);
      ctx.log(`FUBEN FIRSTCLEAR 324 map=${mapId} boss=${bossId} ok=0 reason=${r.reason ?? '-'} already-claimed`);
      return;
    }
    const r = fcClaimFirstClear(claimStateOf(p), String(p.id), bossId);
    if (r.ok) {
      p.fubenClaim = r.state;
      grantDropRows(ctx, r.rows);
      world.save();
    }
    // batch47：出本后在城里补领首杀（场景已销毁 ⇒ hasBoxes=false 走这条）时，旧实现不推 323，
    // 客户端的 firstKill 缓存一直停在 1 ⇒ 回本看目标列表仍然带「!」。这里补推一次。
    if (bossListOf(mapId).length) {
      ctx.send(323, { mapId, bossInfo: bossInfo323RowsOf(ctx, p, mapId) }, 0, 0);
    }
    ctx.ack(324, uuid);
    ctx.log(`FUBEN FIRSTCLEAR 324 map=${mapId} boss=${bossId} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} drops=${r.rows.length}`);
  },
  // 189 副本亲交：C2S_325 IdMsg{str: mapId}。两套表 resp 都是 null → 只 ack。
  // 真实效果靠 326 的账本体现（客户端 FubenQingJiaoDlg 点完立刻再发 326 刷新按钮）。
  325: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? '').trim();
    if (!p) { ctx.ack(325, uuid); return; }
    const r = fcQingJiaoClaim(claimStateOf(p), String(p.id), mapId);
    if (r.ok) {
      p.fubenClaim = r.state;
      grantDropRows(ctx, r.rows);
      world.save();
    }
    ctx.ack(325, uuid);
    ctx.log(`QINJIAO 325 map=${mapId} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} boss=${r.bossId || '-'} drops=${r.rows.length}`);
  },
  // 326 亲交/秘境信息 QinJiaoInfo{list:QinJiao{mapId,isFree,isSatisfy,count}} —— 每个副本一条
  // 189：不再回固定值，按玩家账本出 count/isFree/isSatisfy。OLD req=null、HOT req=IntMsg → 用 _d 通吃。
  326: (_d, ctx, uuid) => {
    const p = ctx.player;
    const list = fcQingJiaoList(p ? claimStateOf(p) : {}, p ? String(p.id) : '', fubenIds());
    ctx.send(326, { list }, 0, uuid);
  },
  // 321 副本 Boss 信息 CopyMapMonster{bossInfo:MonsterMsg[],leftime,boxCount}
  // 用当前地图的怪实例代替 Boss；没有怪时不发（客户端读 bossInfo[0].tId 会崩）
  1833: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1833, -1, uuid); return; }
    const body = mhWordBossPayload(p);
    ctx.send(1833, body, 0, uuid);
    ctx.log("MAINUI 1833 wbRed=" + body.it1 + "/" + body.it2 + "/" + body.it3);
  },
  // ---- 第 159 轮：幻境副本 HuanJingFubenView 950 / 951（无包体）----
  // 950 与 320/789 同构：copyViewBody 保证 players/dis 非空同长同序、头像字段为字符串；
  // floor 优先取房间 ceng，房间没有 ceng 时按地图配置给最小层。
  950: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 950, -1, uuid); return; }
    const opts = copyViewOptsOf(ctx);
    // 第 166 轮：949 选层后写 ctx.hjCeng，面板层数以它为准（房间 ceng / 地图最小层依次兜底）
    const floor = Number(ctx.hjCeng ?? 0) >= 1
      ? Number(ctx.hjCeng)
      : Number(opts.floor) >= 1 ? Number(opts.floor) : hjFloorOf(String(p.mapId ?? ''));
    const body = copyViewBody(ctx as unknown as ScenePeer, scenePeersOf(ctx) as unknown as ScenePeer[], { ...opts, floor });
    ctx.send(950, body, 0, uuid);
    ctx.log("HUANJING VIEW 950 map=" + String(p.mapId ?? '') + " floor=" + floor + " n=" + body.players.length);
  },
  // 951 boss 面板：leftime 必须 Number-able、boxCount 必须存在、bossInfo 至少 1 行。
  951: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 951, -1, uuid); return; }
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const ceng = Number(ctx.hjCeng ?? 0) >= 1
      ? Number(ctx.hjCeng)
      : Number(room?.ceng ?? 0) >= 1 ? Number(room.ceng) : hjFloorOf(String(p.mapId ?? ''));
    const body = hjMonsterPayload(String(p.mapId ?? ''), ceng, String(room?.leaderId ?? p.id));
    ctx.send(951, body, 0, uuid);
    ctx.log("HUANJING VIEW 951 map=" + String(p.mapId ?? '') + " ceng=" + ceng + " boss=" + (Array.isArray(body.bossInfo) ? body.bossInfo.length : 0));
  },
  // ---- 第 166 轮：幻境 / 团本分层延续族 —— 942 幻境排行 / 943 幻境宝箱 / 949 下一层挑战 ----
  // 五号（942/943/949/1513/1514）只存在于热更表（旧表 req/resp 全缺）；2052 无 resp 类型，只能 ack
  // （ctx.send 会撞 "no response type for msgId"，帧发不出去）。
  // 942 的 rankType 必须原样回显请求值 —— 客户端 rankMap 以 rankType 为键，三个页签各取一份。
  2051: (d, ctx, uuid) => {
    const body = npcStatusPayload(d?.str);
    ctx.send(2051, body, 0, uuid);
    ctx.log('FUBENNPC 2051 ' + body.strValue + ' status=' + String(body.intValue));
  },
  // 第 186 轮：2052 IdMsg{str:npcId} 「requestBoss」，无 resp（客户端点完直接关闭面板）
  2052: (d, ctx, uuid) => {
    ackCode(ctx, 2052, 0, uuid);
    ctx.log('FUBENNPC 2052 requestBoss ' + String(d?.str ?? ''));
  },
  // C2S_1 LoginAuthReq -> S2C_1 LoginAuthRes {openTime, serverTime, players[]}
  214: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 第 168 轮：团本图（FubenConfig.mainType 非 0）不是 isCopyMap，maybeFubenClear 永远到不了，
    // 因此在「退出副本」这条唯一出口上补一次 S2C_318 结算面板；同一张图同一自然日只发一次物品。
    const from = String(p.mapId ?? '');
    if (fwIsTeamMap(from)) {
      const alreadySettled = !!ctx.scene?.clearedBy.has(String(p.id));
      const inRoom = !!String(ctx.roomId ?? '').trim();
      if (!alreadySettled && !inRoom) {
        const day = fwDay();
        const st = (p.fubenSettle ??= {});
        const fresh = String(st[from] ?? '') !== day;
        const granted: string[] = [];
        if (fresh) {
          for (const it of fwRewardItems(from)) if (grantFwItem(ctx, it.tempId, it.count)) granted.push(it.tempId + 'x' + it.count);
          st[from] = day;
          world.save();
        }
        const settle = fwSettlePayload(from, true, fresh);
        ctx.send(318, settle, 0, 0);
        ctx.log(`FUBEN SETTLE 318 ${from} fresh=${fresh ? 1 : 0} items=${granted.join(',')}`);
        const cs = fpCopyMapSettle(from, true);
        if (cs.ok && cs.body) ctx.push(728, cs.body, 0, 0);
      }
    } else if (isCopyMap(from)) {
      // 非团队普通/英雄副本离开 → 349（同一份结算模型的 OLD 侧副本）——无奖励行时构造器返回 no-data，整帧不发。
      const cs = fpCopyMapSettle(from, true);
      if (cs.ok && cs.body) ctx.push(349, cs.body, 0, 0);
    }
    // 第 197 轮：副本离开 → 340 伤害统计（HurtTongjiResp，HOT-only；无有效行时不发空帧）。
    // 第 207 轮：公会龙 / 终极 Boss 图不算「副本伤害榜」（它们有自己的 1640/1820 飘字），避免两个弹窗互抢。
    if (fubenRowOf(from) && !glSceneOfMap(from)) {
      const fbStat = fsBody(from, world.allPlayers());
      if (fbStat) {
        ctx.push(340, fbStat, 0, 0);
        ctx.log("FUBEN STAT 340 " + from + " rows=" + fbStat.hurt.length);
      }
    }
    // 帮派 Boss 图离开（唯一真实出口；客户端没有「结算」请求）→ 280 GuildBossMapEndMsg。
    if (fpIsGuildBossMap(from)) {
      const gb = fpGuildBossEnd(p, from, 0, 0, 0);
      if (gb.ok && gb.body) {
        ctx.push(280, gb.body, 0, 0);
        ctx.log("GUILD BOSS END 280 " + from + " harm=" + Number(gb.body.longValue ?? 0));
      }
    }
    // 第 207 轮：公会龙 / 终极 Boss 图离开 → 1640 / 1820 伤害飘字（HOT-only）。
    //   strValue = 该玩家在本图累计的真实扣血（C2S_111 的实际 hurt，进图时复位）；没打过就不飘字，避免空图也弹窗。
    //   不能靠 Boss 死亡触发：Mt_Bs5003001 的 maxHP 是 6000 万，20 分钟场次打不死。
    {
      const gsc = glSceneOfMap(from);
      if (gsc) {
        let n = 0;
        for (const c of liveCtxs) {
          const cp = c.player;
          if (!cp || String(cp.mapId ?? '') !== from) continue;
          const dmg = glDmgOf(gsc, cp);
          if (dmg <= 0) continue;
          const pop = a7GuildLongPopPayload(dmg);
          if (!pop.ok) continue;
          if (gsc === 'long') c.push(1640, pop.body, 0, 0);
          else c.push(1820, pop.body, 0, 0);
          n += 1;
        }
        if (n) ctx.log('GUILD LONG POP ' + gsc + ' map=' + from + ' -> ' + n);
      }
    }
    // returnMapId 可能是历史遗留的未知地图（例如活动图未登记进 MapConfig）→ 回主城兜底
    const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
    ctx.log(`FUBEN LEAVE ${String(d?.str ?? '')} -> ${back}`);
    const oldRoom = String(ctx.roomId ?? '');
    ctx.roomId = undefined;
    enterMapAt(ctx, back, NaN, NaN, uuid);
    leaveRoomInstanceOnExit(ctx, oldRoom);
    if (oldRoom && from !== back) broadcastCopyViewAt(from, oldRoom, String(p.id), String(p.guild?.id ?? ''));
  },
  // C2S_331 IdMsg{str:itemid}：团本额外奖励面板（客户端收到 202/216/799 且当前图是团本时自动发一次）
  // 注意：绝不能在这里回推 202/216/799 —— 客户端会再发 331，形成无限回环。
  331: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 331, -1, uuid);
    const mapId = String(p.mapId ?? '');
    if (!fwIsTeamMap(mapId)) return ackCode(ctx, 331, 0, uuid);
    const itemId = String(d?.str ?? '');
    ctx.send(331, fwOtherRewardPayload(mapId, itemId, true), 0, uuid);
    ctx.log(`FUBEN EWAI 331 ${mapId} itemid=${itemId}`);
  },
  // C2S_332 IntStrMsg{intValue 1 领取 / 0 放弃, strValue itemId}：无 resp 类型，ack 空帧即关面板
  332: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 332, -1, uuid);
    const mapId = String(p.mapId ?? '');
    if (!fwIsTeamMap(mapId)) return ackCode(ctx, 332, 0, uuid);
    const take = Number(d?.intValue ?? 0) === 1;
    const itemId = String(d?.strValue ?? '');
    const key = fwClaimKey(mapId, itemId);
    const granted: string[] = [];
    if (take && !fwClaimed(p, key)) {
      for (const it of fwRewardItems(mapId)) if (grantFwItem(ctx, it.tempId, it.count)) granted.push(it.tempId + 'x' + it.count);
      fwMarkClaimed(p, key);
      world.save();
    }
    ackCode(ctx, 332, 0, uuid);
    ctx.log(`FUBEN EWAI 332 ${mapId} take=${take ? 1 : 0} granted=${granted.join(',')}`);
  },
  // C2S_323 IdMsg{str:mapId}：副本首领信息 -> S2C_323 MapBossInfo
  314: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? '');
    const chk = gmSweepCheck(mapId);
    if (!chk.ok || !p) return ackCode(ctx, 314, -1, uuid);
    const gate = fbFreeGate(p, mapId);
    if (!gate.ok) { ctx.log('SWEEP REJECT ' + mapId + ' ' + String(gate.reason ?? '')); return ackCode(ctx, 314, -1, uuid); }
    const cfg = ffSweepReward(mapId);
    if (!cfg) { ctx.log('SWEEP REJECT ' + mapId + ' no-reward-table'); return ackCode(ctx, 314, -1, uuid); }
    // 有物品或有钱才值得发 202；两者皆空说明该行没有可用奖励，按拒绝处理（不发空奖励帧）。
    if (cfg.rewards.length === 0 && cfg.money <= 0) { ctx.log('SWEEP REJECT ' + mapId + ' empty-reward'); return ackCode(ctx, 314, -1, uuid); }
    const left = fbFreeConsume(p, mapId);
    if (left < 0) { ctx.log('SWEEP REJECT ' + mapId + ' race'); return ackCode(ctx, 314, -1, uuid); }
    const items: Record<string, unknown>[] = [];
    const r = applyExp(p, cfg.exp);
    p.money += scaleGoldMoney(cfg.money);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
    }, 0, 0);
    // r369 Batch 19E：升级血蓝上限同步（ctx + 存档同源，见 core/progress.ts applyLevelCaps）。
    if (r.leveled) applyLevelCaps(ctx, p, r);
    for (const pair of cfg.rewards) {
      const tId = pair[0];
      const count = pair[1];
      // 第 228 轮复核修正：奖励表里可能是 SC 前缀藏品（f1013 的 SC0000044/SC0000045），addItemToBag 对 SC 返回 false
      // 会被 continue 静默丢弃，而此时 fbFreeConsume 已经扣了次数 ⇒ 必须用 addCangPinItem（对 I/E/F 行为完全一致）。
      if (!addCangPinItem(ctx, tId, count)) { ctx.log('SWEEP DROP-SKIP ' + mapId + ' ' + tId + 'x' + count); continue; }
      items.push({ tempId: tId, count, uuid: 'fb-' + mapId + '-' + tId, isBind: 1, itemLv: 1 });
    }
    if (cfg.money > 0) items.push({ tempId: '10001', count: cfg.money, uuid: 'fb-money-' + Date.now(), isBind: 1, itemLv: 1 });
    world.save();
    ctx.push(315, { key: mapId, value: Math.max(0, left) }, 0, uuid);
    ctx.log('SWEEP ' + mapId + ' exp=' + cfg.exp + ' money=' + cfg.money + ' items=' + cfg.rewards.map((x) => x[0] + 'x' + x[1]).join(',') + ' left=' + left);
    ctx.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
    ctx.ack(314, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1391 剧情战斗进场（PoltData 无 jq1001 行，只做形状校验） ----
  1394: (d, ctx, uuid) => {
    // 客户端用 sendMsgCallBack(D.S2C_1394, ...) 发这个号（自身的 bug 用法），不回 ack 它的回调会一直挂着。
    ackCode(ctx, 1394, 0, uuid);
  },
  // ---- 第 261 轮：TBC 阵亡面板的两个出口（roadmap 族 tbc-relive）----
  // 1502：活动副本（S_f1019/20/21）阵亡面板的「离开」；1792：世界 Boss（fns005）阵亡面板的「离开」。
  // 两号在 hot/old 两表都没有 req/resp 类型 ⇒ 只能靠 enterMapAt 的 S2C_201 带 uuid 回包（同 214 口径）。
  1502: (_d, ctx, uuid) => tbReliveExit(1502, ctx, uuid),
  1792: (_d, ctx, uuid) => tbReliveExit(1792, ctx, uuid),
  // ---- 第 189 轮 Batch-B4：1651 TBC 轮制领取（降级：复用 lunzhi.lzClaim 650 族结算链路） ----
  1698: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1698, -1, uuid);
    const st = motaStateOf(p);
    const r = b4MotaLuanRuAmount(st);
    ctx.send(1698, r.payload, 0, uuid);
    ctx.log('B4 1698 luanru it=' + r.payload.it + ' guild=' + (st ? st.guildId : '-'));
  },
  // ---- 第 189 轮 Batch-B4：1884 半周年寻宝单抽/十连（三张真表齐全） ----
};

export function registerFubenRoom(deps: FubenRoomDeps): void {
  ackCode = deps.ackCode;
  addCangPinItem = deps.addCangPinItem;
  addItemToBag = deps.addItemToBag;
  pushWalletAll = deps.pushWalletAll;
  revivePlayer = deps.revivePlayer;
  boughtFund = deps.boughtFund;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  enterMapAt = deps.enterMapAt;
  equipLvOf = deps.equipLvOf;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  guildViews = deps.guildViews;
  hjViewPlayer = deps.hjViewPlayer;
  liveCtxs = deps.liveCtxs;
  motaTickNotice = deps.motaTickNotice;
  pushBag0 = deps.pushBag0;
  pushItemStock = deps.pushItemStock;
  scenePeersOf = deps.scenePeersOf;
  world = deps.world;
  registerHandlers(handlers, 'modules/fuben_room.ts');
}

// P5-1：index 仍需调用，文件末尾 export 保持函数声明行逐字不变。
export { copyViewOptsOf, fbAllocBattleKey, roomPushId };

// P5-4 S5：index 仍需调用（连接关闭扇出 / 副本通关结算），文件末尾 export 保持声明行逐字不变。
export { broadcastRoom, fbAllocStateFresh, fbPlayerOf, maybeLaunchRoom };
