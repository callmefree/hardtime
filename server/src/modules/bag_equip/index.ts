import { addDiamondSpent } from '../../core/spend.ts';
// 背包/装备模块（80 个 C2S 号：背包格位、穿戴/脱下、整理、仓库、分解、宝石镶嵌、时装外观、掉落拾取）。
//
// 纯逻辑在 bagslot.ts（格位分配）、bank.ts（仓库分页）、equips.ts / equiplv.ts（装备明细）、
// baoshi.ts（宝石账本）、playerview.ts / waiguan.ts（外观）、droploot.ts（拾取）、attrpush 系列（属性增量）；
// 本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerBagEquip(deps) 注入。
// 唯一例外：89（批量分解）读 lastRawIds 改成 takeLastRawIds()——该数组由 index.ts 的帧解析器维护，
//   模块不能按值持有（否则永远读到注册时那份空数组）；语义等价：原实现取整个数组后清空。
import { type Ctx, type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import {
  effectiveBag,
  firstFreeSlot,
  itemEntry,
  slotViewOf,
} from '../../core/bagslot.ts';
import { uptEntry, uptFrame } from '../../core/itemframe.ts';
import {
  BANK_BAG,
  bankIconIds,
  bankPages,
  bankStateOf,
  bankTabList,
  clearBankPage,
  depositToBank,
  moveFrame,
  setBankState,
  withdrawFromBank,
} from './bank.ts';
import {
  bsActivate,
  bsDuoPanel,
  bsDuoRemold,
  bsDuoRemoldSave,
  bsDuoUnlock,
  bsDuoUpgrade,
  bsGemRefine,
  bsInlay,
  bsResolveSlot,
  bsPanel,
  bsPartActivate,
  bsPartRoll,
  bsPartSave,
  bsRemove,
} from '../shared/equip/baoshi.ts';
import { cardInfoOf, getCard, getCardByEquipId, lvCostOf, starCostOf } from './cards.ts';
import { ATT } from '../../core/attrs.ts';
import { getEquip, isEquipId } from '../shared/equip/equips.ts';
import { fgEnsureInitialForge } from '../shared/equip/forgeinitial.ts';
import {
  fwActivate,
  fwBreak,
  fwCountsOf,
  fwDraw,
  fwEnable,
  fwInfoOf,
  fwInfoPayload,
  fwListPayload,
  fwRankUp,
  fwRow,
  fwUpgrade,
} from './fuwen.ts';
import { gmDecomposeItems } from '../shared/misc/gmisc.ts';
import {
  hhApply,
  hhClaimBox,
  hhInfoPayload,
  hhRenamePlan,
  hhSavePlan,
  hhUnlock,
} from './huanhua.ts';
import { buffHealOf, getItem, healOf } from '../../core/items.ts';
import { ITEM_USE_CD_CODE, itemUseCdLeftMs } from '../../core/itemcd.ts';
import { styleOf } from '../../core/playerstyle.ts';
import { mountInfoPayload, mountSetRiding } from '../shared/mount/mountride.ts';
import { getMount } from '../shared/mount/mounts.ts';
import { viewPlayerOf } from '../../core/playerview.ts';
import { applyExp, attrsOf } from '../../core/progress.ts';
import {
  qsCancel,
  qsPayload,
  qsRowById,
  qsUnlock,
  qsUse,
} from './qshuanhua.ts';
import {
  shengHenInfo,
  shengHenLevelOf,
  shengHenListPayload,
  shengHenResetCost,
  shengHenResetRefund,
  shengHenResetUnlockLv,
  shengHenUpCost,
} from './shenghen.ts';
import {
  sqCoreDecompose,
  sqCoreEquip,
  sqCoreLock,
  sqCoreNewPayload,
  sqCorePayload,
  sqHeCheng,
  sqInfoPayload,
  sqJiCheng,
  sqOperate,
  sqPifuActivate,
  sqPifuWear,
  sqSlotList,
  sqTalentPointPayload,
  sqTalentResetCheck,
  sqTalentUpgradeCheck,
} from './shenqi.ts';
import { type ItemRecord, type PlayerRecord } from '../../core/store.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { allShop } from '../shared/shop/shop.ts';
import { tgRowOf, tgTaskBody } from '../tuoguan/tuoguan.ts';
import {
  WG_TYPES,
  wgPayload,
  wgStateOf,
  wgUnequip,
  wgUnlockApply,
  wgUnlockPlan,
  wgUpgradeApply,
  wgUpgradePlan,
  wgWear,
} from './waiguan.ts';
import { wvPlayerStyle } from '../shared/combat/worldview.ts';
import { mpTargetsOf } from '../../core/multiplayer.ts';
import { swPointsOf } from '../gm/shengwang.ts';
import { P } from '../../core/proto-adapter.ts';
import { getTask, goalOf, stateProgressOf, TASK_ACCEPTED, TASK_COMPLETE, TASK_PASSED } from '../shared/task/tasks.ts';
import { taskEnvOf } from '../shared/task/taskenv.ts';
import { scaleGoldMoney, scaleGold } from '../../core/rates.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 20 个字段（register 参数类型；纯类型，零运行时）。 */
type BagEquipDeps = Pick<ServerDeps,
  | 'takeLastRawIds'
  | 'ackCode'
  | 'addCangPinItem'
  | 'addItemToBag'
  | 'bagItemInfoOf'
  | 'consumeItems'
  | 'countItem'
  | 'ctxsOfPlayer'
  | 'equipLvOf'
  | 'grantFwItem'
  | 'liveCtxs'
  | 'pushAttrs'
  | 'pushBag0'
  | 'pushBuff'
  | 'loginBatch'
  | 'pushFullPlayerSnapshot'
  | 'pushItemStock'
  | 'pushMountInfo'
  | 'sceneOthers'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let takeLastRawIds = null as unknown as BagEquipDeps['takeLastRawIds'];
let ackCode = null as unknown as BagEquipDeps['ackCode'];
let addCangPinItem = null as unknown as BagEquipDeps['addCangPinItem'];
let addItemToBag = null as unknown as BagEquipDeps['addItemToBag'];
let bagItemInfoOf = null as unknown as BagEquipDeps['bagItemInfoOf'];
let consumeItems = null as unknown as BagEquipDeps['consumeItems'];
let countItem = null as unknown as BagEquipDeps['countItem'];
let ctxsOfPlayer = null as unknown as BagEquipDeps['ctxsOfPlayer'];
let equipLvOf = null as unknown as BagEquipDeps['equipLvOf'];
let grantFwItem = null as unknown as BagEquipDeps['grantFwItem'];
let liveCtxs = null as unknown as BagEquipDeps['liveCtxs'];
let pushAttrs = null as unknown as BagEquipDeps['pushAttrs'];
let pushBag0 = null as unknown as BagEquipDeps['pushBag0'];
let pushBuff = null as unknown as BagEquipDeps['pushBuff'];
let loginBatch = null as unknown as BagEquipDeps['loginBatch'];
let pushFullPlayerSnapshot = null as unknown as BagEquipDeps['pushFullPlayerSnapshot'];
let pushItemStock = null as unknown as BagEquipDeps['pushItemStock'];
let pushMountInfo = null as unknown as BagEquipDeps['pushMountInfo'];
let sceneOthers = null as unknown as BagEquipDeps['sceneOthers'];
let world = null as unknown as BagEquipDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 第210轮：宝石支付通道。10002=绑金(p.money)、10004=金币(p.gold)，wallets 里已存在的数字 id 走钱包，
 *  其余（50001 宝石之尘、I0000001/I0000002/I0030108/I0030109 等）按背包 tempId 扣。
 *  不能用 grantFwItem：它对纯数字 id 只认 10002/10004/10201/10202，会把 50001 静默吞掉。 */
function bsCurrencyOf(p: PlayerRecord, id: string): number {
  if (id === '10001' || id === '10002') return Number(p.money ?? 0);
  if (id === '10003' || id === '10004') return Number(p.gold ?? 0);
  if (/^[0-9]+$/.test(id)) {
    const num = Number(id);
    if (num >= 10000 && num < 20000) {
      const w = (p as any).wallets?.[id];
      if (typeof w === 'number') return w;
    }
  }
  return -1;
}

function bsPushMoney(ctx: Ctx, p: PlayerRecord, id: string, value: number): void {
  if (id === '10001' || id === '10002') pushAttrs(ctx, p.id, [{ key: 10001, value: String(value) }, { key: 10002, value: String(value) }], 0);
  else if (id === '10003' || id === '10004') pushAttrs(ctx, p.id, [{ key: 10003, value: String(value) }, { key: 10004, value: String(value) }], 0);
  else pushAttrs(ctx, p.id, [{ key: Number(id), value: String(value) }], 0);
}

/** 先按 id 聚合全量校验，全部够才逐项扣；货币走 pushAttrs，道具走 consumeItems + pushItemStock。 */
function bsSpend(ctx: Ctx, p: PlayerRecord, costs: Array<{ tempId: string; count: number }> = []): boolean {
  const agg = new Map<string, number>();
  for (const c of costs) {
    const id = String(c?.tempId ?? '').trim();
    const n = Math.max(0, Math.trunc(Number(c?.count) || 0));
    if (!id || n <= 0) continue;
    agg.set(id, (agg.get(id) ?? 0) + n);
  }
  for (const [id, n] of agg) {
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) {
      if (cur < n) {
        ctx.log('BAOSHI spend-fail src=currency id=' + id + ' need=' + n + ' have=' + cur);
        return false;
      }
    } else {
      const have = countItem(p, id);
      if (have < n) {
        ctx.log('BAOSHI spend-fail src=item id=' + id + ' need=' + n + ' have=' + have);
        return false;
      }
    }
  }
  for (const [id, n] of agg) {
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) {
      const left = cur - n;
      if (id === '10001' || id === '10002') p.money = left;
      else if (id === '10003' || id === '10004') { p.gold = left; addDiamondSpent(p, n); }
      else (p as any).wallets[id] = left;
      bsPushMoney(ctx, p, id, left);
    } else {
      consumeItems(p, [{ tempId: id, count: n }]);
      pushItemStock(ctx, p, id);
    }
  }
  return true;
}

function bsRefund(ctx: Ctx, p: PlayerRecord, refunds: Array<{ tempId: string; count: number }> = []): void {
  for (const c of refunds) {
    const id = String(c?.tempId ?? '').trim();
    const n = Math.max(0, Math.trunc(Number(c?.count) || 0));
    if (!id || n <= 0) continue;
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) {
      const left = cur + n;
      if (id === '10001' || id === '10002') p.money = left;
      else if (id === '10003' || id === '10004') p.gold = left;
      else (p as any).wallets[id] = left;
      bsPushMoney(ctx, p, id, left);
    } else pushBag0(ctx, id, n);
  }
}

function bsSnap(p: PlayerRecord): any { return p.baoshi ? JSON.parse(JSON.stringify(p.baoshi)) : undefined; }

function bsRestore(p: PlayerRecord, snap: any): void { p.baoshi = snap; }

/** 第 164 轮：装备对比的占位 ItemInfo —— 只为让 equipList/cpEquipList 不是 undefined，tempId 空字符串时客户端 getRoleItemInfo 返回 null。 */
const EQUIP_COMPARE_PLACEHOLDER = {
  tempId: '', uuid: '', count: 0, currIndexX: 0, currIndexY: 0,
  isBind: 0, itemLv: 0, zhanli: 0, isRandomAttr: 0, mainAttr: [],
};

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

/** Bags the client asks for right after S2C_3; we answer each with an empty bag.
 *  Batch29D BG-015：增 9（runePackage）——客户端 NetClient.ts S2C_3 回包遍历 11 维
 *  [0,4,1,2,3,5,6,7,8,9,10] 逐个 C2S_8，含 9；旧表缺 9 致登录首批不下发符文包、
 *  且 pushExtend 的 bagsAnswered 齐套判定恒差一位。0 号包由登录后另行请求，不在此表。 */
const BAG_IDS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** 登录首批齐套判定：需等齐的维度数 = BAG_IDS 长（9 维，含 runePackage）。 */
export const BAG_LOGIN_COUNT = BAG_IDS.length;
/** r320 Stage 2：S2C_21 地面掉落移除广播（拾取者已在 C2S_55 自己发过，这里只扇给其他人）。 */
function broadcastDropRemoval(picker: Ctx, ids: string[]): void {
  if (!ids.length) return;
  const body = { strs: ids };
  picker.send(21, body, 0, 0);
  for (const q of sceneOthers(picker, picker.px, picker.py)) q.send(21, body, 0, 0);
}
/**
 * r377 Batch 19K：藏品道具入包时补推 S2C_84 状态（0 未获得 → 1 可激活）。
 *
 * 为什么必须补：客户端藏品 status **只**由服务端 S2C_49 / S2C_84 给出，没有「背包有道具 ⇒ status=1」
 * 的本地推断（client-hot/CangPinJihuoDlg.ts 的 updateBtnState 判 status==1 才显示激活钮），而 S2C_49
 * 全量快照一个连接只推一次（server/src/index.ts 的 pushVersionInfo 有 versionInfoPushed 幂等门）。
 * 于是「登录之后才拿到藏品道具」的号 status 永远停在 0，激活钮不出现、C2S_81 永远不发（19H 根因）。
 *
 * 帧序：本函数必须在 S2C_90 之前调用。官服 20261124-s1 seq 3494/3495 就是 84(CardInfo) → 90(IntStrList)。
 *
 * status 口径与 cards.ts 的 cardsPayload 逐字一致：已激活 2 > 背包里有对应道具 1 > 未获得 0。
 * 已激活的卡再捡到同名道具时必须继续发 2，否则会把客户端视图从「已激活」降级成「可激活」。
 * 同理 status===0 一律不发：增量通道只负责「往上抬」，归零的权威来源是 S2C_49 全量快照，
 * 在这里发 0 只会把客户端已有的 1/2 误降级。
 */
function pushCardState(ctx: Ctx, p: PlayerRecord, tempId: string): void {
  const card = getCardByEquipId(tempId);
  if (!card) return;
  const s = p.cards?.[card.id];
  const status = s?.status === 2 ? 2 : p.items.some((i) => i.tempId === card.equipId) ? 1 : 0;
  if (status === 0) return;
  ctx.send(84, cardInfoOf(card.id, status, s?.lv ?? 0, s?.star ?? 0), 0, 0);
}
/** r313：藏品道具（ItemData.mainType===13，如 I0110108）入包/变更时推 S2C_90 数量增量。
 *  r377 Batch 19K：同点先补 S2C_84 状态（顺序对齐官服 84 → 90），否则客户端激活钮不出现。 */
function pushCardItemCount(ctx: Ctx, p: PlayerRecord, tempId: string): void {
  const def = getItem(tempId);
  if (!def || def.mainType !== 13) return;
  pushCardState(ctx, p, tempId);
  ctx.send(90, { list: [{ intValue: countItem(p, tempId), strValue: tempId }] }, 0, 0);
}
// r301 官服货币包锚点：官服杀怪掉钱推的 S2C_15 是「28 键全包」（20261124-s1 段1 x2041 帧、
// 每键 x2041 同序 = S2C_3 currencies 键序），不是单键增量。杀怪掉钱路径用它对齐帧形状。
function pushCurrencyPack(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [
    { key: 10011, value: String(swPointsOf(p, 10011)) },
    { key: 10013, value: String(swPointsOf(p, 10013)) },
    { key: 10056, value: '0' },
    { key: 10012, value: String(swPointsOf(p, 10012)) },
    { key: 10018, value: String(swPointsOf(p, 10018)) },
    { key: 10057, value: '0' },
    { key: 10015, value: String(swPointsOf(p, 10015)) },
    { key: 10019, value: String(swPointsOf(p, 10019)) },
    { key: 10055, value: '0' },
    { key: 10020, value: String(swPointsOf(p, 10020)) },
    { key: 10014, value: String(swPointsOf(p, 10014)) },
    { key: 10054, value: '0' },
    { key: 11005, value: String(p.wallets?.[11005] ?? 0) },
    { key: 10061, value: String(p.wallets?.[10061] ?? 0) },
    { key: 10060, value: String(p.wallets?.[10060] ?? 0) },
    { key: 11004, value: String(p.wallets?.[11004] ?? 0) },
    { key: 10039, value: String(p.wallets?.[10039] ?? 0) },
    { key: 10062, value: String(p.wallets?.[10062] ?? 0) },
    { key: 10034, value: String(p.wallets?.[10034] ?? 0) },
    { key: ATT.money, value: String(p.money) },
    { key: ATT.gold, value: String(p.gold) },
    { key: 10201, value: String(p.wallets?.[10201] ?? 0) },
    { key: 10040, value: String(p.wallets?.[10040] ?? 0) },
    { key: 10065, value: String(p.wallets?.[10065] ?? 0) },
    { key: 10036, value: String(p.wallets?.[10036] ?? 0) },
    { key: 10037, value: String(p.wallets?.[10037] ?? 0) },
    { key: 10202, value: String(p.wallets?.[10202] ?? 0) },
    { key: 10066, value: String(p.wallets?.[10066] ?? 0) },
    ...((p.wallets?.[10017] ?? 0) > 0 ? [{ key: 10017, value: String(p.wallets?.[10017] ?? 0) }] : []),
  ], uuid);
}
/** 第 191 轮：989 FuWenInfo 单行推送（HOT only）。激活/升级/登录后按 skillId 分桶同步客户端。 */
function pushFw989(ctx: Ctx, p: PlayerRecord, runeId: string): void {
  const row = fwRow(runeId);
  if (!row) return;
  ctx.send(989, fwInfoOf(p, row, (id) => countItem(p, id)), 0, 0);
}
/** 第 129 轮：外观状态变更后按 type 推 S2C_524 WaiGuans（客户端 waiGuanChange 是整桶替换）。 */
function pushWaiGuan(p: PlayerRecord, type: number): void {
  if (!WG_TYPES.includes(type)) return;
  const body = wgPayload(p, type);
  for (const c of ctxsOfPlayer(p.id)) c.send(524, body, 0, 0);
  // 第 189 轮：524 只刷新自己面板；别人眼里的模型要 S2C_34 PlayerStyle 扇出（武器/宠物 id 已按真表校验）。
  // r369 Batch 19E（P0，19A 附带缺陷）：旧实现 `wvPlayerStyle(p)` **不传 opt** ⇒ zhuWeapon/fuWeapon 恒空串，
  //   每换一次外观（皮肤/称号/宠物）就把同场景别人模型上的武器清空一次；而且从不发给自己。
  //   现在武器按已穿页真实槽位给（core/playerstyle.styleOf），自己与同场景视野内的人都发。
  if (p.mapId) {
    const b34 = styleOf(p);
    for (const c of ctxsOfPlayer(p.id)) c.send(34, b34, 0, 0);
    for (const q of mpTargetsOf(p.id)) q.send(34, b34, 0, 0);
  }
}
/** 第 269 轮：state 类任务的进度刷新——只有 status/count 真变了才推 S2C_423。 */
function refreshStateTasks(ctx: Ctx, why: string): void {
  const p = ctx.player;
  if (!p || !p.tasks?.length) return;
  const env = taskEnvOf(ctx);
  for (const t of p.tasks) {
    if (t.status === TASK_PASSED) continue;
    const def = getTask(t.id);
    if (!def) continue;
    const g = goalOf(def);
    if (g.kind !== 'state') continue;
    const cur = stateProgressOf(g, env);
    const prevStatus = t.status;
    const prevCount = JSON.stringify(t.count ?? []);
    if (!Array.isArray(t.count) || !t.count.length) t.count = [0];
    t.count[0] = cur;
    if (g.need > 0 && cur >= g.need) t.status = TASK_COMPLETE;
    else if (t.status === TASK_COMPLETE) t.status = TASK_ACCEPTED;
    if (t.status === prevStatus && JSON.stringify(t.count) === prevCount) continue;
    world.save();
    ctx.send(423, { id: t.id, status: t.status, list: [{ it1: 0, it2: cur }] }, 0, 0);
    ctx.log(`TASK STATE ${t.id} ${cur}/${g.need} ${t.status === TASK_COMPLETE ? 'COMPLETE' : 'progress'} (${why})`);
  }
}

const handlers: Record<number, Handler> = {
  // 268 帮派仓库存取 MoveEquipReq{Id:装备uuid, type:0 取出(QU) / 1 存入(CUN)}
  // Batch27E BG-011：存/取按 EquipsData.guildPrice1/guildPrice2 结帮贡（客户端 EquipTipsBodyView/
  //   GuildEquipDlg needGuildBi 显示价 + 确认弹窗 currency:1；GuildItemType{QU:0,CUN:1}；存入 +价、取出 -价，
  //   帮贡键 20001=gongXian（grant 11002 contrib 同键，guild skill 262 同口径推帧）。
  268: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    g.store ??= [];
    const id = String(d?.Id ?? '');
    const type = Number(d?.type ?? 0);
    const me = g.members?.find((m) => m.id === p.id);
    const priceOf = (tempId: string, isIn: boolean) => {
      const def = getEquip(tempId);
      const v = isIn ? def?.guildPrice1 : def?.guildPrice2;
      return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
    };
    const settle = (delta: number) => {
      if (!me || delta === 0) return;
      me.gongXian = Math.max(0, Math.trunc(Number(me.gongXian ?? 0)) + delta);
      pushAttrs(ctx, p.id, [{ key: 20001, value: String(me.gongXian) }], 0);
    };
    if (type === 1) {
      const it = p.items.find((x) => x.uuid === id);
      if (!it) return ctx.send(20, { errorNum: -1, param: ['背包里没有这件装备'] }, 0, uuid);
      const price = priceOf(String(it.tempId ?? ''), true);
      p.items = p.items.filter((x) => x.uuid !== id);
      g.store.push({ ...it, bag: 8, slot: g.store.length });
      settle(price);
      world.save();
      ctx.send(268, { Id: id, type }, 0, uuid);
      ctx.send(10, { addList: [], delList: [{ uuid: id, currIndexX: Number(it.bag ?? 0), currIndexY: it.slot ?? 0 }], uptList: [], operate: 1 }, 0, 0);
      pushCardItemCount(ctx, p, it.tempId);
      ctx.log(`GUILD STORE IN ${it.tempId} n=${g.store.length} price=${price} gongXian=${String(me?.gongXian ?? '-')}`);
    } else if (type === 0) {
      const it = g.store.find((x) => x.uuid === id);
      if (!it) return ctx.send(20, { errorNum: -1, param: ['仓库里没有这件装备'] }, 0, uuid);
      const price = priceOf(String(it.tempId ?? ''), false);
      if (price > 0 && Math.trunc(Number(me?.gongXian ?? 0)) < price) {
        ctx.log(`GUILD STORE OUT DENY ${it.tempId} need=${price} have=${String(me?.gongXian ?? 0)}`);
        return ctx.send(20, { errorNum: -1, param: ['帮派贡献不足'] }, 0, uuid);
      }
      g.store = g.store.filter((x) => x.uuid !== id);
      const slot = firstFreeSlot(p.items, 0);
      const got = { ...it, bag: 0, slot };
      fgEnsureInitialForge(got as never);
      p.items.push(got);
      settle(-price);
      world.save();
      ctx.send(268, { Id: id, type }, 0, uuid);
      ctx.send(10, {
        addList: [{ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: 0, currIndexY: slot, isBind: 1 }],
        delList: [], uptList: [], operate: 1,
      }, 0, 0);
      // r377 Batch 19K：公会仓单件取出后补推藏品状态（84 在 90 之前，对齐官服 seq 3494/3495）。
      pushCardItemCount(ctx, p, it.tempId);
      ctx.log(`GUILD STORE OUT ${it.tempId} n=${g.store.length} price=${price} gongXian=${String(me?.gongXian ?? '-')}`);
    } else {
      ctx.log(`GUILD STORE BADTYPE type=${String(d?.type ?? '-')}`);
      return ctx.send(20, { errorNum: -1, param: ['参数错误'] }, 0, uuid);
    }
    ctx.send(270, { weidu: 0, items: g.store.map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i })) }, 0, 0);
  },
  // ---- 第 156 轮：神器 ShenQi 族 2071/2072/2077/2078/2079/2085/2086（纯 HOT）----
  2071: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2071, -1, uuid);
    ctx.send(2071, sqInfoPayload(p), 0, uuid);
    ctx.log('SHENQI 2071 info');
  },
  2072: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2072, -1, uuid);
    const r = sqOperate(p, d?.strValue, d?.intValue);
    if (!r.ok) return ackCode(ctx, 2072, -1, uuid);
    world.save();
    ctx.send(2072, r.payload, 0, uuid);
    ctx.log('SHENQI 2072 op=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  2077: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2077, -1, uuid);
    const r = sqTalentResetCheck(p, d?.str);
    if (!r.ok) return ackCode(ctx, 2077, -1, uuid);
    if (r.costAmount > 0 && !bsSpend(ctx, p, [{ tempId: r.costType, count: r.costAmount }])) {
      return ackCode(ctx, 2077, -1, uuid);
    }
    r.commit();
    world.save();
    ctx.send(2077, r.payload, 0, uuid);
    ctx.log('SHENQI 2077 reset type=' + String(d?.str ?? '-'));
  },
  2078: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2078, -1, uuid);
    const r = sqTalentUpgradeCheck(p, d?.strValue, d?.strValue2);
    if (!r.ok) return ackCode(ctx, 2078, -1, uuid);
    world.save();
    ctx.send(2078, r.payload, 0, uuid);
    ctx.log('SHENQI 2078 talent ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  2079: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2079, -1, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    // 2083 插槽表：客户端 updateSlotData(t,e) 按 id 写 _shenqiSlotData，2071/2069 面板从这里取插槽。
    for (const s of sqSlotList(p)) ctx.send(2083, s, 0, 0);
    ctx.log('SHENQI 2079 cores');
  },
  2085: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2085, -1, uuid);
    const r = sqPifuWear(p, d?.strValue, d?.strValue2);
    if (!r.ok) return ackCode(ctx, 2085, -1, uuid);
    world.save();
    ctx.send(2085, r.payload, 0, uuid);
    ctx.log('SHENQI 2085 pifu ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  2086: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2086, -1, uuid);
    const r = sqPifuActivate(p, d?.strValue, d?.strValue2);
    if (!r.ok) return ackCode(ctx, 2086, -1, uuid);
    if (r.materials.length > 0) {
      if (!consumeItems(p, r.materials)) return ackCode(ctx, 2086, -1, uuid);
      for (const m of r.materials) pushItemStock(ctx, p, m.tempId);
    }
    r.commit();
    world.save();
    ctx.send(2086, r.payload, 0, uuid);
    ctx.log('SHENQI 2086 pifu ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  // 2080 排序（batch26i TC-023）：客户端 ShenQiBagDlg.button_sort 只发不听回调，
  // 排序靠服务端推 S2C_2079（ShenQiManager.dealMsg_2079 刷新列表）。HOT 无 2080 req/resp ⇒ 只回空 ack 再推 2079。
  2080: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2080, -1, uuid);
    ctx.ack(2080, uuid);
    ctx.send(2079, sqCorePayload(p), 0, 0);
    ctx.log('SHENQI 2080 sort');
  },
  // ---- 第 183 轮：神器 ShenQi 器灵续族 2073/2074/2075/2081/2087/2088 + S2C 2089（纯 HOT）----
  // 2074/2075/2087 的 HOT msgmap 无 resp 类型：只能 ctx.push(字面量 id,null,0,uuid) 回 code-only，
  // 不能用 ackCode（其 msgId 是变量，覆盖率扫描器看不见），也不能 ctx.send（会触发 no response type）。
  2073: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2073, -1, uuid);
    const r = sqCoreEquip(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2073, -1, uuid);
    world.save();
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2073 equip slot=' + String(d?.intValue ?? '-') + ' uuid=' + String(d?.strValue ?? '-'));
  },
  2074: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2074, -1, uuid);
    const r = sqHeCheng(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2074, -1, uuid);
    const ok = consumeItems(p, r.materials);
    if (!ok) return ackCode(ctx, 2074, -1, uuid);
    for (const m of r.materials) pushItemStock(ctx, p, m.tempId);
    world.save();
    ctx.push(2074, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    // 2082 新器灵展示：客户端 ShenQiCoreRewardDlg 读 coreData.list 与 items（两者都必须非空）。
    if (r.uuid) ctx.send(2082, sqCoreNewPayload(p, r.uuid), 0, 0);
    ctx.log('SHENQI 2074 hecheng recipe=' + String(d?.strValue ?? '-') + ' n=' + String(d?.intValue ?? '-'));
  },
  2075: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2075, -1, uuid);
    const r = sqJiCheng(p, d?.strValue, d?.strValue2, [d?.intValue, d?.intValue2, d?.intValue3]);
    if (!r.ok) return ackCode(ctx, 2075, -1, uuid);
    if (r.costAmount > 0 && !bsSpend(ctx, p, [{ tempId: r.costType, count: r.costAmount }])) return ackCode(ctx, 2075, -1, uuid);
    world.save();
    ctx.push(2075, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    if (r.uuid) ctx.send(2082, sqCoreNewPayload(p, r.uuid), 0, 0);
    ctx.log('SHENQI 2075 jicheng a=' + String(d?.strValue ?? '-') + ' b=' + String(d?.strValue2 ?? '-'));
  },
  2081: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2081, -1, uuid);
    const r = sqCoreDecompose(p, d?.str);
    if (!r.ok) return ackCode(ctx, 2081, -1, uuid);
    for (const it of r.items) grantFwItem(ctx, it.tempId, it.count);
    world.save();
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2081 dec uuid=' + String(d?.str ?? '-'));
  },
  2087: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2087, -1, uuid);
    const toggles = [d?.intValue, d?.intValue2, d?.intValue3, d?.intValue4].map((x) => Number(x ?? 0));
    const r = sqCoreDecompose(p, d?.strValue, toggles);
    if (!r.ok) return ackCode(ctx, 2087, -1, uuid);
    for (const it of r.items) grantFwItem(ctx, it.tempId, it.count);
    world.save();
    ctx.push(2087, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2087 dec uuid=' + String(d?.strValue ?? '-'));
  },
  2088: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2088, -1, uuid);
    const r = sqCoreLock(p, d?.strValue, d?.intValue);
    ctx.send(2088, { intValue: r.val, strValue: r.uuid }, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log('SHENQI 2088 lock uuid=' + String(d?.strValue ?? '-') + ' val=' + String(r.val));
  },
  2089: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2089, -1, uuid);
    ctx.send(2089, sqTalentPointPayload(p, d?.str), 0, uuid);
    ctx.log('SHENQI 2089 talent point');
  },
  // ---- 第 210 轮：宝石系统 1961–1977（BaoShi* 14 张表；HOT-only）----
  1961: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1961, -1, uuid);
    const snap = bsSnap(p);
    const r = bsActivate(p, d?.strs);
    if (!r.ok) { ctx.log('BAOSHI 1961 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1961, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1961, -1, uuid); }
    world.save();
    ctx.send(1961, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1961 slots=' + JSON.stringify(d?.strs ?? []) + ' cost=' + JSON.stringify(r.costs ?? []));
  },
  1962: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1962, -1, uuid);
    const snap = bsSnap(p);
    const r = bsInlay(p, d?.str1, d?.str2, 'inlay');
    if (!r.ok) { ctx.log('BAOSHI 1962 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1962, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1962, -1, uuid); }
    world.save();
    ctx.send(1962, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1962 inlay slot=' + String(d?.str1 ?? '-') + ' gem=' + String(d?.str2 ?? '-'));
  },
  1963: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1963, -1, uuid);
    // 客户端发槽 id（BaoShiShengJiDlg.UpLevelClick 发 gemInfo.id = 槽 id），官方实抓里探针发的是宝石 realId ⇒ 两种都收。
    const slot = bsResolveSlot(p, d?.str);
    if (!slot) { ctx.log('BAOSHI 1963 no-slot gem=' + String(d?.str ?? '-')); return ackCode(ctx, 1963, -1, uuid); }
    const snap = bsSnap(p);
    const r = bsInlay(p, slot, d?.str, 'upgrade');
    if (!r.ok) { ctx.log('BAOSHI 1963 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1963, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1963, -1, uuid); }
    world.save();
    ctx.send(1963, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1963 upgrade slot=' + slot + ' gem=' + String(d?.str ?? '-'));
  },
  1964: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1964, -1, uuid);
    const snap = bsSnap(p);
    const r = bsInlay(p, d?.str1, d?.str2, 'replace');
    if (!r.ok) { ctx.log('BAOSHI 1964 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1964, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1964, -1, uuid); }
    bsRefund(ctx, p, r.refunds);
    world.save();
    ctx.send(1964, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1964 replace slot=' + String(d?.str1 ?? '-') + ' gem=' + String(d?.str2 ?? '-'));
  },
  1965: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1965, -1, uuid);
    // Batch27D BG-007 登记确认现状（任务书：定性待 BG-014 抓包，本批不改扣费时点）：
    //   现行「预览即扣（bsSpend 本帧）、保存免费（1968 无扣费）」保持不变，仅在此登记；
    //   孰对孰错待官服抓包一次完整洗练（1965→1968）看扣减帧位置后另批定性。
    const snap = bsSnap(p);
    const r = bsGemRefine(p, d?.strValue, false);
    if (!r.ok) { ctx.log('BAOSHI 1965 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1965, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1965, -1, uuid); }
    world.save();
    ctx.send(1965, r.body, 0, uuid);
    ctx.log('BAOSHI 1965 preview slot=' + String(d?.strValue ?? '-'));
  },
  1966: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1966, -1, uuid);
    ctx.send(1966, bsPanel(p), 0, uuid);
  },
  1967: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1967, -1, uuid);
    // Batch27E BG-011：重置按 BaoShiData.resetItem/resetItem2 扣材料（客户端 ChaCaoItem.chongZhiClick
    // 确认弹窗 getBaoShiResetStr 明示两列后才发 1967，唯一发送方），扣费走 bsSpend 原子校验。
    const snap = bsSnap(p);
    const r = bsRemove(p, d?.str, (id) => countItem(p, id));
    if (!r.ok) { ctx.log('BAOSHI 1967 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1967, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs ?? [])) { bsRestore(p, snap); return ackCode(ctx, 1967, -1, uuid); }
    world.save();
    ctx.ack(1967, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1967 reset slot=' + String(d?.str ?? '-') + ' cost=' + JSON.stringify(r.costs ?? []));
  },
  1968: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1968, -1, uuid);
    const r = bsGemRefine(p, d?.strValue, true);
    if (!r.ok) { ctx.log('BAOSHI 1968 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1968, -1, uuid); }
    world.save();
    ctx.send(1968, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1968 save slot=' + String(d?.strValue ?? '-'));
  },
  1970: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1970, -1, uuid);
    // Batch27E BG-009：intValue2 为跳过动画参数（BaoShiChaCaoXiLianDlg.onXiLianClick 发
    // isSkip?1:2，onSkipBtn 只切界面显示），合法域 {1,2}；非域拒绝。数值结果与该参数无关，
    // luckyItem(创世棱柱) 客户端只显示库存绿/红、无扣除证据，本批不猜扣。
    const skip = Number(d?.intValue2 ?? 2);
    if (skip !== 1 && skip !== 2) { ctx.log('BAOSHI 1970 reject skip=' + String(d?.intValue2 ?? '-') + ' (want 1/2)'); return ackCode(ctx, 1970, -1, uuid); }
    const snap = bsSnap(p);
    const r = bsPartRoll(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1970 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1970, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1970, -1, uuid); }
    world.save();
    ctx.send(1970, r.body, 0, uuid);
    ctx.log('BAOSHI 1970 roll part=' + String(d?.strValue ?? '-') + ' skip=' + String(d?.intValue2 ?? 0) + ' cost=' + JSON.stringify(r.costs ?? []));
  },
  1971: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1971, -1, uuid);
    const r = bsPartSave(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1971 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1971, -1, uuid); }
    world.save();
    ctx.send(1971, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1971 save part=' + String(d?.strValue ?? '-'));
  },
  1972: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1972, -1, uuid);
    const snap = bsSnap(p);
    const r = bsPartActivate(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1972 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1972, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1972, -1, uuid); }
    world.save();
    ctx.send(1972, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1972 activate part=' + String(d?.strValue ?? '-'));
  },
  1973: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1973, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoUnlock(p, d?.str);
    if (!r.ok) { ctx.log('BAOSHI 1973 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1973, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1973, -1, uuid); }
    world.save();
    ctx.send(1973, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1973 unlock duo=' + String(d?.str ?? '-'));
  },
  1974: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1974, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoUpgrade(p, d?.strValue, Number(d?.intValue) === 1);
    if (!r.ok) { ctx.log('BAOSHI 1974 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1974, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1974, -1, uuid); }
    world.save();
    ctx.send(1974, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1974 upgrade duo=' + String(d?.strValue ?? '-') + ' keep=' + String(d?.intValue ?? 0));
  },
  1975: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1975, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoRemold(p, d?.strValue, Number(d?.intValue ?? -1));
    if (!r.ok) { ctx.log('BAOSHI 1975 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1975, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1975, -1, uuid); }
    world.save();
    ctx.send(1975, r.body, 0, uuid);
    // 这里不能推 1977：客户端 BaoShiGaiZaoDlg 正在用 S2C_1975 的 tempAttr 做预览，全量面板会把它冲掉。
    ctx.log('BAOSHI 1975 remold duo=' + String(d?.strValue ?? '-') + ' lock=' + String(d?.intValue ?? -1) + ' lucky=' + String(r.guaranteed ? 'hit' : '-'));
  },
  1976: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1976, -1, uuid);
    const r = bsDuoRemoldSave(p, d?.str);
    if (!r.ok) { ctx.log('BAOSHI 1976 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1976, -1, uuid); }
    world.save();
    ctx.send(1976, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1976 save duo=' + String(d?.str ?? '-'));
  },
  1977: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1977, -1, uuid);
    ctx.send(1977, bsDuoPanel(p), 0, uuid);
  },
  // ---- 第 110 轮：MainManager 登录态查询族 699/941/1364/1366/1368（只读，见 server/src/mainmanager.ts）----
  // EnterGameSuc 登录帧拉起；699/941 全渠道，1364/1366/1368 仅 QQ 渠道。五号全无请求体（1368 带 IntMsg.it 回显）。
  // 699 全身幻化列表（第 143 轮实化）：bodyless -> WholeHuanHuaResp{huanHua:[{id,state}]}
  // 客户端 HuanhuaManager 在 ITEM_CHANGE 命中 qs 锁道具时补发，面板靠它初始化 qsHuanhuaInfos。
  699: (_d, ctx, uuid) => (ctx.send(699, qsPayload(ctx.player), 0, uuid)),
  // C2S_566 英雄圣痕列表（无 body）-> S2C_566 ShengHenList{list[ShengHenInfo]}。
  // typeLv 必须 >= ConstantData.heroShengHenOpen 的第二列（180），否则 ChenyiDlg 不显示圣痕页签。
  566: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(566, null, -1, uuid);
      return;
    }
    ctx.send(566, shengHenListPayload(p), 0, uuid);
    ctx.log('SHENGHEN 566 list lv=' + String(shengHenLevelOf(p)));
  },
  // C2S_567 IdMsg{str:playerId} -> S2C_567 ShengHenInfo：升 1 级，扣「当前等级那一行」的 costItem/costCurrency。
  567: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const id = String(d?.str ?? '');
    if (id && id !== p.id) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const cur = shengHenLevelOf(p);
    const cost = shengHenUpCost(p);
    if (!cost) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const lackItem = cost.costItems.find((c) => countItem(p, c.tempId) < c.count);
    const lackCur = cost.currencies.find((c) => (c.id === 10003 ? p.gold : p.money) < c.count);
    if (lackItem || lackCur) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (cost.costItems.length) consumeItems(p, cost.costItems);
    for (const c of cost.currencies) {
      if (c.id === 10003) { p.gold -= c.count; addDiamondSpent(p, c.count); }
      else p.money -= c.count;
    }
    p.shenghen = { level: cur + 1 };
    world.save();
    const body = shengHenInfo(p);
    ctx.send(567, body, 0, uuid);
    ctx.log('SHENGHEN 567 uplv ' + p.name + ' ' + cur + '->' + String(body.level) + ' cost=' + JSON.stringify(cost.costItems) + JSON.stringify(cost.currencies));
  },
  // C2S_568 IdMsg{str:playerId} -> S2C_568 ChenyiResetItems：重置预览，退还 1..(level-1) 的升阶材料。
  // 客户端只有在 playerData.level > chenyi_chongzhi2(45) 时才显示重置按钮，服务端同口径校验。
  568: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(568, null, -1, uuid);
      return;
    }
    const id = String(d?.str ?? '');
    if ((id && id !== p.id) || p.lv <= shengHenResetUnlockLv()) {
      ctx.send(568, null, -1, uuid);
      return;
    }
    const items = shengHenResetRefund(p).map((it, i) => ({
      tempId: it.tempId,
      uuid: 'shenghen-reset-' + String(i + 1),
      count: it.count,
      createTime: String(Date.now()),
    }));
    ctx.send(568, { items }, 0, uuid);
    ctx.log('SHENGHEN 568 reset preview ' + p.name + ' items=' + String(items.length));
  },
  // C2S_569 IdMsg{str:playerId} -> S2C_569 ShengHenInfo：重置确认，扣 ConstantData.chenyi_chongzhi 后等级回 1 级并退材料。
  569: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const id = String(d?.str ?? '');
    if ((id && id !== p.id) || p.lv <= shengHenResetUnlockLv()) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const fee = shengHenResetCost();
    if (!fee.length || !consumeItems(p, fee)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const refund = shengHenResetRefund(p);
    for (const it of refund) addItemToBag(ctx, it.tempId, it.count);
    const before = shengHenLevelOf(p);
    p.shenghen = { level: 1 };
    world.save();
    const body = shengHenInfo(p);
    ctx.send(569, body, 0, uuid);
    ctx.log('SHENGHEN 569 reset ' + p.name + ' ' + before + '->1 refund=' + JSON.stringify(refund) + ' fee=' + JSON.stringify(fee));
  },
  // ---- 符文（FuWen，server/src/fuwen.ts）第 96 轮：981–988 八号 ----
  // 981 -> FuWenChouJiangInfo：免费/广告次数 + 每个奖池的累计/今日计数（FuwenCallDlg.refresh 一进来就发）
  981: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(981, null, -1, uuid);
      return;
    }
    ctx.send(981, fwInfoPayload(p, (id) => countItem(p, id)), 0, uuid);
    ctx.log('Fuwen 981 ' + p.name);
  },
  // 982 Int2StrMsg{strValue:奖池id, intValue:十连?, intValue2:0免费/1道具/2广告/3绑金} -> FuWenChouJiangRes
  982: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(982, { zhjCount: 0, zhaoHuanCount: 0, freeCount: 0, adCount: 0, prizeId: '1', itemList: [], bindGoldCount: 0, csCount: 0, totalCount: 0, todayCount: 0 }, -1, uuid);
      return;
    }
    const ten = Number(d?.intValue ?? 0) === 1;
    const kind = Number(d?.intValue2 ?? 1);
    const r = fwDraw(p, String(d?.strValue ?? '1'), ten, kind, (id) => countItem(p, id));
    if (!r.ok) {
      ctx.send(982, r.body, -1, uuid);
      ctx.log('Fuwen 982 REJECT ' + p.name + ' prize=' + r.body.prizeId + ' kind=' + kind + ' ten=' + (ten ? 1 : 0));
      return;
    }
    if (r.scroll) {
      consumeItems(p, [{ tempId: r.scroll.id, count: r.scroll.n }]);
      pushItemStock(ctx, p, r.scroll.id);
    }
    for (const g of r.gained) addItemToBag(ctx, g, 1);
    world.save();
    // Batch29D BG-016：zhjCount=券余额须在扣券后复算（fwDraw 纯函数回包时券未扣），
    // 其余计数（保底剩余/total/today）在 fwDraw 里已按抽后 total 算好；失败/免费/广告/绑金路径
    // 同走此复算，保证 982 回包四计数与随后 981 的 prizeList 逐字段一致。
    const sNow = p.fuwen ?? {};
    r.body.zhjCount = fwCountsOf(sNow.total ?? 0, sNow.today ?? 0, (id) => countItem(p, id)).zhjCount;
    ctx.send(982, r.body, 0, uuid);
    ctx.log('Fuwen 982 ' + p.name + ' prize=' + r.body.prizeId + ' n=' + r.body.itemList.length + ' total=' + r.body.totalCount);
  },
  // 983 IdMsg{str:skillId} -> FuWenInfoList（skillId = FuWenData.skill 列，如 10008；空 list 让客户端隐藏整块）
  983: (d, ctx, uuid) => {
    const p = ctx.player;
    const skillId = String(d?.str ?? '');
    if (!p) {
      ctx.send(983, { list: [] }, -1, uuid);
      return;
    }
    const body = fwListPayload(p, skillId, (id) => countItem(p, id));
    // 空 repeated 编码 0 字节 ⇒ 客户端 body=null；SkillInfoDlgUI.onGetFuWenInfo 的 `e && 0==e.list.length` 短路失效后会读 e.list 抛 TypeError ⇒ 该技能没有符文时回 code=-1。
    if (body.list.length === 0) {
      ctx.send(983, { list: [] }, -1, uuid);
      ctx.log('Fuwen 983 ' + p.name + ' skill=' + skillId + ' empty');
      return;
    }
    ctx.send(983, body, 0, uuid);
    ctx.log('Fuwen 983 ' + p.name + ' skill=' + skillId + ' n=' + body.list.length);
  },
  // 984 IdMsg{str:fuwenId} -> FuWenInfo：激活吃掉背包里 1 个该符文本体
  984: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 984, -1, uuid);
    const r = fwActivate(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(984, r.info, -1, uuid);
      else ackCode(ctx, 984, -1, uuid);
      ctx.log('Fuwen 984 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(984, r.info, 0, uuid);
    pushFw989(ctx, p, id);
    ctx.log('Fuwen 984 ACTIVATE ' + p.name + ' id=' + id);
  },
  // 985 IntStrMsg{intValue:0 单件(strValue=fuwenId) / 1 一键(strValue=skillId)} -> FuWenInfo
  985: (d, ctx, uuid) => {
    const p = ctx.player;
    const str = String(d?.strValue ?? '');
    const all = Number(d?.intValue ?? 0) === 1;
    if (!p) return ackCode(ctx, 985, -1, uuid);
    const r = fwUpgrade(p, str, all, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(985, r.info, -1, uuid);
      else ackCode(ctx, 985, -1, uuid);
      ctx.log('Fuwen 985 REJECT ' + p.name + ' key=' + str + ' all=' + (all ? 1 : 0));
      return;
    }
    for (const c of r.costs ?? (r.cost ? [r.cost] : [])) {
      consumeItems(p, [{ tempId: c.id, count: c.n }]);
      pushItemStock(ctx, p, c.id);
    }
    world.save();
    ctx.send(985, r.info, 0, uuid);
    pushFw989(ctx, p, String(r.info.id ?? ''));
    ctx.log('Fuwen 985 UPGRADE ' + p.name + ' id=' + r.info.id + ' lv=' + r.info.lv);
  },
  // 986 IdMsg{str:fuwenId} -> FuWenInfo：升阶（jieji+1）
  986: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 986, -1, uuid);
    const r = fwRankUp(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(986, r.info, -1, uuid);
      else ackCode(ctx, 986, -1, uuid);
      ctx.log('Fuwen 986 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(986, r.info, 0, uuid);
    ctx.log('Fuwen 986 RANKUP ' + p.name + ' id=' + id + ' jieji=' + r.info.jieji);
  },
  // 987 IntStrMsg{strValue:fuwenId, intValue:0 启用 / 1 卸下} -> FuWenInfo
  987: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.strValue ?? '');
    const off = Number(d?.intValue ?? 0) === 1;
    if (!p) return ackCode(ctx, 987, -1, uuid);
    const r = fwEnable(p, id, off, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(987, r.info, -1, uuid);
      else ackCode(ctx, 987, -1, uuid);
      ctx.log('Fuwen 987 REJECT ' + p.name + ' id=' + id);
      return;
    }
    world.save();
    ctx.send(987, r.info, 0, uuid);
    ctx.log('Fuwen 987 ENABLE ' + p.name + ' id=' + id + ' off=' + (off ? 1 : 0));
  },
  // 988 IdMsg{str:fuwenId} -> FuWenInfo：突破（吃同 type quality+1 的符文本体）
  988: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 988, -1, uuid);
    const r = fwBreak(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(988, r.info, -1, uuid);
      else ackCode(ctx, 988, -1, uuid);
      ctx.log('Fuwen 988 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(988, r.info, 0, uuid);
    ctx.log('Fuwen 988 BREAK ' + p.name + ' id=' + id + ' -> ' + r.info.id);
  },
  // ---- 第 141 轮：幻化 HuanHua 族 691/692/693/694/695 + 696 面板同步（语义见 server/src/huanhua.ts）----
  // 幻化币走属性通道 10023（CURRENCY_KEYS 已收录 → S2C_15），面板与按钮状态都读它。
  // 696 面板同步：huanHua 全表 1430 行（state 0 未解锁 / 1 已解锁 / 2 可解锁）+ 44 个宝箱状态 + 8 个自定义方案。
  696: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      return ctx.send(696, {
        huanHua: [],
        lockNum: 0,
        rewardState: [{ strValue: '1', intValue: 0 }],
        huanHuaSuit: [{ id: '1', name: '方案1', suit: [{ intValue: 0, strValue: '' }] }],
        gatherState: [],
      }, 0, uuid);
    }
    ctx.send(696, hhInfoPayload(p), 0, uuid);
  },
  // 691 解锁：扣 1 件解锁材料（HuanhuaData.itemId 或 tempIds 之一）+ unlockCost 幻化币 -> S2C_691 IdMsg{str}
  691: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(691, uuid);
    const want = String(d?.huanHuaId ?? '');
    const r = hhUnlock(p, want);
    if (!r.ok) {
      ctx.log(`HUANHUA 691 fail ${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], uuid);
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 691 unlock ${want} cost=${r.cost ?? 0} item=${r.consumed?.tempId ?? '-'} coin=${p.huanCoin ?? 0}`);
    ctx.send(691, { str: want }, 0, uuid);
  },
  // 692 应用外观：equipList[{uuid,huanhuaId,huanHEquipId}] 写到装备记录上（ItemInfo.huanHEquipId），
  // 只在映射变化时按 max(0,lv-25)*huanHuaCostBase 收费（重复下发同一次外观不扣费）
  692: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(692, uuid);
    const raw = Array.isArray(d?.equipList) ? (d?.equipList as Array<Record<string, unknown>>) : [];
    const list = raw.map((x) => ({
      uuid: String(x?.uuid ?? ''),
      huanhuaId: String(x?.huanhuaId ?? ''),
      huanHEquipId: String(x?.huanHEquipId ?? ''),
    }));
    const r = hhApply(p, list);
    if (!r.ok) {
      ctx.log(`HUANHUA 692 fail cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: ['幻化币不足'] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      const upt = list
        .map((x) => p.items.find((it) => it.uuid === x.uuid))
        .filter((it): it is NonNullable<typeof it> => !!it)
        // 第 225 轮：原来不带 curr/tar 坐标 → 客户端按 (0,0) 处理并清空原格。
        .map((it) => itemEntry(it, {
          isBind: 0, isLock: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [],
          huanHEquipId: it.huanHEquipId ?? '',
        }));
      if (upt.length) ctx.send(10, { addList: [], delList: [], uptList: upt, operate: 1 }, 0, 0);
      // 第 19Z 轮：货币推送恒 uuid=0（见 tools/check-answer-uuid.mjs R3）。
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], 0);
    }
    ctx.log(`HUANHUA 692 apply parts=${list.length} changed=${r.changed ?? 0} cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
    ctx.ack(692, uuid);
  },
  // 693 领宝箱：门槛 = 已解锁幻化数量 >= HuanhuaBoxData.unlockNum -> 发奖（10004 绑钻 / 10023 幻化币 / 其余入包）
  693: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(693, uuid);
    const boxId = String(d?.str ?? '');
    const r = hhClaimBox(p, boxId);
    if (!r.ok) {
      ctx.log(`HUANHUA 693 fail box=${boxId} reason=${r.reason} unlocked=${Object.keys(p.huanhua?.unlocked ?? {}).length}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const got: string[] = [];
    for (const rw of r.rewards ?? []) {
      if (rw.tempId === '10023') p.huanCoin = (p.huanCoin ?? 0) + rw.count;
      else if (rw.tempId === '10004') p.gold = (p.gold ?? 0) + rw.count;
      else if (rw.tempId === '10002') p.money = (p.money ?? 0) + rw.count;
      else addCangPinItem(ctx, rw.tempId, rw.count);
      got.push(`${rw.tempId}x${rw.count}`);
    }
    world.save();
    pushAttrs(ctx, p.id, [
      { key: 10001, value: String(p.money ?? 0) },
      { key: 10002, value: String(p.money ?? 0) },
      { key: 10003, value: String(p.gold ?? 0) },
      { key: 10004, value: String(p.gold ?? 0) },
      { key: 10023, value: String(p.huanCoin ?? 0) },
    ], uuid);
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 693 claim box=${boxId} rewards=${got.join(',') || '-'} coin=${p.huanCoin ?? 0}`);
    ctx.send(693, { str: boxId }, 0, uuid);
  },
  // 694 保存方案：IntStrList{str:planId, list:[{intValue:部位,strValue:幻化装备id}]} -> S2C_694 IdMsg{str:planId}
  694: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(694, uuid);
    const planId = String(d?.str ?? '');
    const raw = Array.isArray(d?.list) ? (d?.list as Array<Record<string, unknown>>) : [];
    const list = raw.map((x) => ({ intValue: Number(x?.intValue ?? 0) || 0, strValue: String(x?.strValue ?? '') }));
    const r = hhSavePlan(p, planId, list);
    if (!r.ok) {
      ctx.log(`HUANHUA 694 fail plan=${planId} reason=${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 694 save plan=${planId} parts=${list.length}`);
    ctx.send(694, { str: planId }, 0, uuid);
  },
  // 695 方案改名：Str2Msg{strValue:planId, strValue2:新名字} -> 回显 Str2Msg（客户端 sendPbMsgCallBack 直接取 strValue2）
  695: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(695, uuid);
    const planId = String(d?.strValue ?? '');
    const r = hhRenamePlan(p, planId, String(d?.strValue2 ?? ''));
    if (!r.ok) {
      ctx.log(`HUANHUA 695 fail plan=${planId} reason=${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    ctx.log(`HUANHUA 695 rename plan=${planId} name=${r.name ?? ''}`);
    ctx.send(695, { strValue: planId, strValue2: r.name ?? '' }, 0, uuid);
  },
  // ---- 第 143 轮：全身幻化 WholeHuanHua 族 697 / 698 / 700 ----
  // 697 解锁：IdMsg{str: huanHuaId}。扣 1 件 SpecialHuanhuaData.itemId 材料 + unlockCost 点幻化币(10023)。
  //   客户端 UnlockQSHuanDlg.onClick 上报后立刻关窗，且 client-hot/NetClient.ts **没有 netFun[697]**，
  //   列表刷新只能靠服务端补推 S2C_699（netFun[699] => initQSHuanhuaInfos），否则解锁后条目还是 Locked。
  697: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsUnlock(p, want);
    if (!r.ok) {
      ctx.log(`QSHUANHUA 697 fail id=${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      if (r.consumed) pushItemStock(ctx, p, r.consumed.tempId);
      // 第 19Z 轮：货币推送恒 uuid=0（见 tools/check-answer-uuid.mjs R3）。
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], 0);
    }
    ctx.push(699, qsPayload(p), 0, 0);
    ctx.log(`QSHUANHUA 697 unlock id=${want} cost=${r.cost ?? 0} item=${r.consumed?.tempId ?? '-'} coin=${p.huanCoin ?? 0} changed=${r.changed ? 1 : 0}`);
    ctx.send(697, qsPayload(p), 0, uuid);
  },
  // 698 使用全身幻化：IdMsg{str: id}。要求已解锁 + 职业/种族匹配，扣 max(0, lv-25)*huanHuaCostBase(99) 幻化币。
  //   客户端 EventProxy.addEvent(S2C_698) => HuanhuaManager.initQSHuanhuaInfos(resp)，所以回包就是全量列表。
  698: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsUse(p, want);
    if (!r.ok) {
      ctx.log(`QSHUANHUA 698 fail id=${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0} lv=${p.lv}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      // 第 19Z 轮：货币推送恒 uuid=0（见 tools/check-answer-uuid.mjs R3）。
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], 0);
    }
    const row = qsRowById(want);
    ctx.log(`QSHUANHUA 698 use id=${want} model=${row?.modelId ?? '-'} cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0} changed=${r.changed ? 1 : 0}`);
    ctx.send(698, qsPayload(p), 0, uuid);
  },
  // 700 取消使用：IdMsg{str: id}。客户端 showPop(qsHuanhua_cancel_tip) 确认后上报，回包同样全量列表。
  700: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsCancel(p, want);
    if (r.changed) world.save();
    ctx.log(`QSHUANHUA 700 cancel id=${want} changed=${r.changed ? 1 : 0}`);
    ctx.send(700, qsPayload(p), 0, uuid);
  },
  // 客户端 PlayerData 用登录载荷 skillQuick 建栏位，QuickBarManager 每次改动上传全量，
  // 回包又会被 initSkillQuickData 覆盖 ⇒ 服务端必须存下来原样回显，否则玩家每次重登丢栏位、
  // 且任何一次上传都会被旧的硬编码 [{index:0,skillId:'10004'}] 顶掉第 0 格。
  // 本地取舍：index 收 0..15、skillId 只收 1..8 位数字、同 index 后者覆盖、最多 16 条；
  // 空列表回 code=-1（客户端只处理 code==0，本地已清空；同时避免 code=0 + 0 字节空帧）。
  188: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 188, -1, uuid);
    const raw = Array.isArray(d?.skillQuick) ? d.skillQuick : [];
    const byIndex = new Map<number, { index: number; skillId: string; auto: number }>();
    for (const x of raw) {
      const idx = Math.trunc(Number(x?.index) || 0);
      const sid = String(x?.skillId ?? '').trim();
      if (!(idx >= 0 && idx <= 15)) continue;
      if (!/^[0-9]{1,8}$/.test(sid)) continue;
      byIndex.set(idx, { index: idx, skillId: sid, auto: Math.trunc(Number(x?.auto) || 0) });
    }
    const rows = Array.from(byIndex.values()).sort((a, b) => a.index - b.index).slice(0, 16);
    // 第 228 轮复核修正：空栏必须「先拒绝后写盘」——旧顺序是先 p.skillQuick = rows 再 world.save()
    // 才判空，等于被拒的请求把玩家已有栏位清空并落盘（失败分支半写入）。
    if (rows.length === 0) { ctx.log('SKILLQUICK 188 reject empty'); return ackCode(ctx, 188, -1, uuid); }
    p.skillQuick = rows;
    world.save();
    ctx.log('SKILLQUICK 188 n=' + rows.length);
    ctx.send(188, { skillQuick: rows }, 0, uuid);
  },
  // ---- 461 自动进食道具选择：第 220 轮真实化（落库，重登不丢）----
  461: (d, ctx, uuid) => {
    // 合法候选来自 ShopData type=4 的普通商城行（buylv 第一段 0 = SHANGCHENG_NOMAL，
    // 第二段 = needLv），与客户端 ZiDongJinShiBtnView.autoSetFood() 的筛选口径一致。
    // 选中 id 必须落库，否则重登时 S2C_4 写死 I0050001 会把选择打回默认
    // （第 218 轮 62 同形态假完成）。非法值仍回零值非空帧（addEvent 回调读 e.str）但 code=-1。
    const want = String(d?.str ?? '');
    const p = ctx.player;
    const legal = want && p && [...allShop().values()].some((r) => {
      if (r.type !== 4) return false;
      const seg = String(r.raw[12] ?? '').split(',');
      return Number(seg[0]) === 0 && r.needLv <= (p.lv ?? 1) && r.itemId === want;
    });
    if (!legal) { ctx.send(461, { str: '' }, -1, uuid); return; }
    p.zidongjinshiId = want;
    world.save();
    ctx.send(461, { str: want }, 0, uuid);
    ctx.log('ZIDONGJINSHI 461 set ' + want);
  },
  // ---- 第 129 轮：外观 WaiGuan 族 521 解锁 / 523 穿戴 / 525 升级 / 526 卸下 + 推送 524 ----
  // 框架在 server/src/waiguan.ts；客户端逐条契约（S2C_524 与登录扩展都是整桶替换、头像必须常穿、
  // 面板可见行 = 配置行 与 下发条目 的交集）见该文件头注释。
  // 三个改状态号在 msgmap 里都没有 resp 类型，成功失败都只回 code，随后按 type 推一份 S2C_524。
  521: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 521, -1, uuid); return; }
    const plan = wgUnlockPlan(p, type, id);
    if (!plan.ok || (plan.cost && !consumeItems(p, [plan.cost]))) {
      ackCode(ctx, 521, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 521 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + (plan.ok ? "no-item:" + String(plan.cost?.tempId) : plan.reason));
      pushWaiGuan(p, type);
      return;
    }
    wgUnlockApply(p, type, id);
    world.save();
    ackCode(ctx, 521, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 521 " + String(p.name) + " unlock type=" + String(type) + " id=" + id + " cost=" + (plan.cost ? plan.cost.tempId + "x" + String(plan.cost.count) : "-"));
  },
  523: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 523, -1, uuid); return; }
    const plan = wgWear(p, type, id);
    if (!plan.ok) {
      ackCode(ctx, 523, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 523 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + plan.reason);
      pushWaiGuan(p, type);
      return;
    }
    world.save();
    ackCode(ctx, 523, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 523 " + String(p.name) + " wear type=" + String(type) + " id=" + id);
  },
  525: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 525, -1, uuid); return; }
    const plan = wgUpgradePlan(p, type, id);
    if (!plan.ok || !plan.cost || !consumeItems(p, [plan.cost])) {
      ackCode(ctx, 525, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 525 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + (plan.ok ? "no-item:" + String(plan.cost?.tempId) : plan.reason));
      pushWaiGuan(p, type);
      return;
    }
    wgUpgradeApply(p, type, id);
    world.save();
    ackCode(ctx, 525, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 525 " + String(p.name) + " up type=" + String(type) + " id=" + id + " cost=" + plan.cost.tempId + "x" + String(plan.cost.count) + " lv=" + String(wgStateOf(p).items[id]?.lv ?? -1));
  },
  // 526 IdMsg{str:id} 卸下：头像拒绝（ChatManager 与 MTClueDialogueDlg 对 getUseingCfgByType(0) 无守卫）。
  526: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    if (!p) { ackCode(ctx, 526, -1, uuid); return; }
    const type = wgStateOf(p).items[id]?.type ?? -1;
    const plan = wgUnequip(p, id);
    if (!plan.ok) {
      ackCode(ctx, 526, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 526 " + String(p.name) + " id=" + id + " reject=" + plan.reason);
      pushWaiGuan(p, type);
      return;
    }
    world.save();
    ackCode(ctx, 526, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 526 " + String(p.name) + " unequip type=" + String(type) + " id=" + id);
  },
  // C2S_8 IntMsg{it: bagId} -> S2C_8 ItemsResp
  8: (d, ctx, uuid) => {
    const it = Number(d?.it ?? 0);
    // v0.1：登录首批 C2S_8 在 ItemManager._init() 之前到达会被清空（装备/背包全空）。
    // 首批延迟 1.2s 再回，保证 initItemInfo 落在 _init 之后；后续翻包/变更立即回。
    const first = !ctx.bagsAnswered.has(it);
    ctx.bagsAnswered.add(it);
    const reply = () => {
      const bagItems = ctx.player ? ctx.player.items.filter((it2) => effectiveBag(it2) === it) : [];
      const bagView = it === 5
        ? bagItems.map((it2) => (typeof it2.slot === 'number' && it2.slot >= 0 ? it2.slot : 0))
        : slotViewOf(bagItems, it);
      const items = ctx.player
        ? bagItems.map((it2, i) => bagItemInfoOf(it2, effectiveBag(it2), bagView[i], ctx.player!.createdAt, { forList: true }))
        : [];
      ctx.send(8, { weidu: it, items }, 0, uuid);
      if (ctx.bagsAnswered.size >= BAG_IDS.length && !ctx.extPushed) loginBatch.pushExtend(ctx);
    };
    if (first) setTimeout(reply, 1200);
    else reply();
  },
  // ── 银行/仓库（第 78 轮）──────────────────────────────────────────────
  // 551 bankCQ{type:1 存入 / 0 取出, id:itemUuid, tabIndex:页}：银行只收装备，位移走 S2C_10。
  551: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(551, uuid);
    const id = String(d?.id ?? '');
    const deposit = Number(d?.type ?? 1) === 1;
    const page = Number(d?.tabIndex ?? 0);
    const r = deposit ? depositToBank(p, id, page) : withdrawFromBank(p, id);
    if (!r.ok) {
      ctx.log(`BANK 551 ${deposit ? '存入' : '取出'} 拒绝: ${r.reason}`);
      return ctx.ack(551, uuid);
    }
    world.save();
    ctx.send(10, moveFrame(r.item, r.fromBag, r.fromSlot), 0, 0);
    ctx.log(`BANK ${deposit ? '存入' : '取出'} ${r.item.tempId} ${r.fromBag}#${r.fromSlot} -> ${r.toBag}#${r.toSlot} (页 ${page})`);
    ctx.ack(551, uuid);
  },
  // 552（无载荷）→ BankTabList{list:IntStr2Msg[]}：只回已解锁页，客户端自己补「锁着的那一页」占位
  552: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(552, { list: [] }, 0, uuid);
    const list = bankTabList(p);
    ctx.send(552, { list }, 0, uuid);
    ctx.log(`BANK 页列表 ${list.length} 页: ${list.map((x) => `${x.intValue}=${x.strValue}/${x.strValue2}`).join(' ')}`);
  },
  // 553 IntStrMsg{intValue:页}：解锁下一页，代价取 yinHangData（type 0 绑钻 10004 / type 1 储物契约）
  553: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(553, uuid);
    const st = bankStateOf(p);
    const defs = bankPages();
    const page = Number(d?.intValue ?? st.unlocked);
    if (page !== st.unlocked || page >= defs.length) {
      ctx.log(`BANK 553 解锁拒绝: 请求页 ${page}，下一未解锁页 ${st.unlocked}，总页数 ${defs.length}`);
      return ctx.ack(553, uuid);
    }
    const def = defs[page];
    // r393 Batch 20R（20R 审计）：**先两笔一起校验、再一起扣**。改前是「先 p.gold -= costGold，
    //   再 consumeItems(储物契约)；契约不足就 return（在 world.save 之前）」⇒ 绑钻在内存里被扣掉、
    //   页没解锁也没回滚，后续任意一次 save 就把它写进存档（玩家白丢绑钻）。
    //   现表里每页只有一种花费（绑钻或契约），所以现状从未触发；这里按不变量改死，防后续配置混用。
    const needGold = def.costGold > 0 ? def.costGold : 0;
    const needItemCount = def.costItemId && def.costItemCount > 0 ? def.costItemCount : 0;
    if (needGold > 0 && p.gold < needGold) {
      ctx.log(`BANK 553 解锁拒绝: 绑钻不足 ${p.gold} < ${needGold}`);
      ctx.send(20, { errorNum: -1, param: ['绑钻不足'] }, 0, 0);
      return ctx.ack(553, uuid);
    }
    if (needItemCount > 0 && countItem(p, def.costItemId) < needItemCount) {
      ctx.log(`BANK 553 解锁拒绝: 道具不足 ${def.costItemId} x${needItemCount}`);
      ctx.send(20, { errorNum: -1, param: ['储物契约不足'] }, 0, 0);
      return ctx.ack(553, uuid);
    }
    if (needGold > 0) {
      p.gold -= needGold;
      addDiamondSpent(p, needGold);
      pushAttrs(ctx, p.id, [{ key: ATT.gold, value: String(p.gold) }]);
    }
    if (needItemCount > 0) {
      consumeItems(p, [{ tempId: def.costItemId, count: needItemCount }]);
      pushItemStock(ctx, p, def.costItemId);
    }
    st.unlocked = page + 1;
    setBankState(p, st);
    world.save();
    ctx.log(`BANK 解锁第 ${page} 页「${def.name}」 -> 已解锁 ${st.unlocked} 页（花费 绑钻${def.costGold} / ${def.costItemId || '-'}x${def.costItemCount}）`);
    ctx.ack(553, uuid);
  },
  // 554 IntStr2Msg{intValue:页, strValue:新页名, strValue2:图标id}：改名/改图标。
  // 同一 id 也用于服务端 → 客户端的「刷新页列表」通知（S2C_554{intValue:0}），
  // msgmap 里 554 没有响应类型，所以推送走 ctx.push（encodePush 回退请求类型）。
  554: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(554, uuid);
    const st = bankStateOf(p);
    const page = Number(d?.intValue ?? 0);
    const name = String(d?.strValue ?? '').trim();
    const iconId = String(d?.strValue2 ?? '').trim();
    if (!Number.isFinite(page) || page < 0 || page >= st.unlocked) {
      ctx.log(`BANK 554 改名拒绝: 页 ${page} 未解锁（已解锁 ${st.unlocked}）`);
      ctx.send(20, { errorNum: -1, param: ['该页未解锁'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    if (!name || name.length > 12) {
      ctx.log(`BANK 554 改名拒绝: 页名长度 ${name.length}（要求 1..12）`);
      ctx.send(20, { errorNum: -1, param: ['页名需 1-12 个字'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    if (!bankIconIds().has(iconId)) {
      ctx.log(`BANK 554 改名拒绝: 图标 id ${iconId} 不在 yinHangIconData`);
      ctx.send(20, { errorNum: -1, param: ['图标不存在'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    st.pages[page] = { name, iconId };
    setBankState(p, st);
    world.save();
    ctx.log(`BANK 改名 页${page} -> 「${name}」 图标 ${iconId}`);
    ctx.ack(554, uuid);
    // 通知同一个 BankDlg 刷新页列表（客户端 S2C_554 处理器：0==intValue → getPageData()）
    ctx.push(554, { intValue: 0, strValue: '', strValue2: '' });
  },
  // 555 Int2Msg{it1:bank(6), it2:页}：一键清空该页（全部搬回装备包/背包）
  555: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(555, uuid);
    const page = Number(d?.it2 ?? 0);
    const bankBag = Number(d?.it1 ?? BANK_BAG);
    if (bankBag !== BANK_BAG) ctx.log(`BANK 555 注意: it1=${bankBag}（客户端传${BANK_BAG}）`);
    const { moved, blocked } = clearBankPage(p, page);
    if (!moved.length) {
      ctx.log(`BANK 555 清空页${page}: 该页没有可搬走的道具（受阻 ${blocked.length}）`);
      return ctx.ack(555, uuid);
    }
    world.save();
    // r390 Batch 20I：银行页一键清空 = 同一批物品从 6（bank）搬回背包，改发官服同形的 uptList
    //   （addList/delList 空、operate=0）。官服样本没有 C2S_555，形状按 52 的同族位移帧推断 = inferred。
    ctx.send(10, uptFrame(moved.map(({ item: it, fromSlot }) => uptEntry({
      tempId: it.tempId, uuid: it.uuid, count: it.count,
      currIndexX: it.bag ?? 0, currIndexY: it.slot ?? 0,
      tarIndexX: it.bag ?? 0, tarIndexY: it.slot ?? 0, isBind: 1, isLock: 0,
    }, BANK_BAG, fromSlot))), 0, 0);
    ctx.log(`BANK 555 清空页${page}: 搬回 ${moved.length} 件${blocked.length ? `，背包满留下 ${blocked.length} 件` : ''}`);
    ctx.ack(555, uuid);
  },
  55: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const want = (Array.isArray(d?.uuid) ? d.uuid : []) as string[];
    const addList: Record<string, unknown>[] = [];
    const uptList: Record<string, unknown>[] = [];
    const removed: string[] = [];
    let gotMoney = 0;
    for (const id of want) {
      // r320 Stage 2（拍板 3）：单线程同步 get + delete 原子摘除。
      // 两连接并发拾同一 uuid 时，只有先到者能拿到 drop，后到者 get 落空直接 continue —— 从根上杜绝复制。
      const drop = ctx.drops.get(id);
      if (!drop) continue;
      ctx.drops.delete(id);
      removed.push(id);
      // r309 官服：钱是可拾取掉落物（tId 10002 绑钻 / 10003 金币），拾取时才入账
      if (drop.tId === '10002' || drop.tId === '10003') {
        if (drop.tId === '10002') p.money += scaleGoldMoney(drop.count); else p.gold += scaleGold(drop.count);
        gotMoney += drop.count;
        continue;
      }
      if (isEquipId(drop.tId)) {
        const slot = firstFreeSlot(p.items, 4);
        // r316 Stage 2：把击杀时掷出的装备实例属性落进存档（random/ itemLv/ zhanli），
        // bagItemInfoOf 优先读实例属性；没有实例（GM addDrop 回放夹具）时仍回落配置表。
        const rec: ItemRecord = { uuid: id, tempId: drop.tId, count: drop.count, bag: 4, slot, itemLv: drop.itemLv, random: drop.random };
        fgEnsureInitialForge(rec);
        p.items.push(rec);
        addList.push(bagItemInfoOf(rec, 4, slot, p.createdAt, { withTar: true }));
        continue;
      }
      let rec = p.items.find((it) => it.tempId === drop.tId && (it.bag ?? 0) === 0);
      if (rec) {
        rec.count += drop.count;
        uptList.push(itemEntry(rec, { isBind: 1, isLock: Number(rec.lock ?? 0), isRandomAttr: 0 }));
      } else {
        const slot = firstFreeSlot(p.items, 0);
        rec = { uuid: id, tempId: drop.tId, count: drop.count, bag: 0, slot };
        p.items.push(rec);
        addList.push(bagItemInfoOf(rec, effectiveBag(rec), slot, p.createdAt, { withTar: true }));
      }
    }
    world.save();
    // 官服拾取四连帧顺序（20261124-s1 三次拾取实测）：21（移除地上实体）→ 10（入包）→ 15（货币）→ 55（回执）。
    // r320 Stage 2：地面掉落场景共享 —— 移除帧要广播给同场景所有人，否则别人屏幕上还留着已捡走的掉落物。
    // 拾取者本人仍在最前面收到 21，四连帧顺序不变。
    if (removed.length) broadcastDropRemoval(ctx, removed);
    if (addList.length || uptList.length) {
      ctx.send(10, { addList, delList: [], uptList, operate: 0 }, 0, 0);
      const cardIds = new Set<string>();
      for (const e of [...addList, ...uptList]) {
        const tid = String(e.tempId ?? '');
        if (tid && !cardIds.has(tid)) { cardIds.add(tid); pushCardItemCount(ctx, p, tid); }
      }
    }
    if (gotMoney > 0) {
      pushCurrencyPack(ctx, p);
      // r381 Batch 19Y（A）：拾取货币不再发 S2C_33 —— 官服 33 的语义是「获得经验 X」
      //   （客户端文案 SCRIPTFANYI000036 = 经验X），与拾取货币无关（19U §A.5）。
      //   货币入账证据仍是上面这帧 S2C_15 全包（28 键，含 money/gold）。
    }
    if (removed.length || addList.length || uptList.length || gotMoney > 0) {
      const row6 = tgRowOf('6');
      if (row6) ctx.push(411, tgTaskBody(p, row6), 0, 0);
      pushFullPlayerSnapshot(ctx);
    }
    ctx.send(55, { uuid: [] }, 0, uuid);
    // 第 289 轮：「交物品」类任务（F_SubmitItem）以前只能等 aiStep 的 2 秒节流 tick 复核，
    //   拾取后进度条要延迟 0~2s 才动。这里拾到东西立刻复核一次（没变化的不会推帧）。
    if (addList.length || uptList.length) refreshStateTasks(ctx, 'pickup');
  },
  // C2S_6 UseItemReq{tid, count, uuid, indexNum}：使用道具。
  // r369 Batch 19E（P0，19D 根因之二）：官服是**有配对响应**的 —— 每次 C2S_6 必回一帧
  //   S2C_6（空载荷，只有 code）：成功 code=0、useCDPars 冷却内 code=10000 且不扣物品
  //   （20261124-1948-* 实测 272 请求 / 272 回执，136 成功 + 136 拒绝，拒绝全部落在成功后 47~283ms）。
  //   旧实现 0 帧回执 ⇒ 客户端 ItemManager.sendUseItem 的 `0==e&&setCd(...)` 永不执行 ⇒
  //   5.5s 使用 CD 从不武装 ⇒ 配合 19D 的血上限不同步，4 分半吃掉 1163 个硬肉干。
  6: (d, ctx, msgUuid) => {
    const p = ctx.player;
    if (!p) return;
    const tid = String(d?.tid ?? '');
    // BG-001 (batch27b)：count 必须有限正整数才接受。旧口径 Math.max(1,Number(count)) 在
    // count 非数字串时得 NaN、Math.max(1,NaN)=NaN，it.count-=NaN 后 NaN 落盘为 null 污染存档。
    // 客户端 sendUseItem 恒发数字（正常路径），畸形/改包请求直接拒绝且不扣不写。
    const wantRaw = Number(d?.count ?? 1);
    if (!Number.isInteger(wantRaw) || wantRaw <= 0) {
      ctx.log(`ITEM USE REJECT bad count=${String(d?.count)} tid=${tid}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const want = wantRaw;
    // d.uuid 是**道具实例** uuid（背包里那件物品），与帧 uuid（回调配对用）不是同一个字段。
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => (uuid ? x.uuid === uuid : x.tempId === tid));
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const def = getItem(it.tempId);
    if (!def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (def.needLv > p.lv) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    // 使用冷却（官服口径）：ItemData.useCDPars 毫秒内重复使用 ⇒ S2C_6 code=10000 且**不扣物品**。
    //   客户端只对 useCDPars>0 的道具登记 CD（sendUseItem 的 u.useCDPars 分支），与这里同一判据。
    const useNow = Date.now();
    const cdLeft = itemUseCdLeftMs(def, ctx.itemUseAt?.get(it.tempId), useNow);
    if (cdLeft > 0) {
      ctx.log(`ITEM USE REJECT ${it.tempId} ${def.name} cd_left=${cdLeft}ms`);
      return ackCode(ctx, 6, ITEM_USE_CD_CODE, msgUuid);
    }
    const n = Math.min(want, it.count);
    it.count -= n;
    const slot = typeof it.slot === 'number' ? it.slot : firstFreeSlot(p.items, it.bag ?? 0);
    const removed = it.count <= 0;
    if (removed) p.items = p.items.filter((x) => x !== it);

    // 效果：治疗药水立即回血，食物按持续时间折算成即时回血（暂不实现 buff 条）
    const heal = healOf(def) + buffHealOf(def);
    const isBuff = buffHealOf(def) > 0;
    if (heal > 0) {
      ctx.hp = Math.min(ctx.maxHp, ctx.hp + heal);
      p.hp = ctx.hp;
    }
    // 持续恢复类食物（ItemRecoveryHpBuff）挂上 recoveryHpMp buff（BuffData 里「定时回血回蓝」，6 秒）
    if (isBuff) pushBuff(ctx, 'recoveryHpMp', 6000);
    world.save();
    ctx.log(`ITEM USE ${it.tempId} ${def.name} x${n} heal=${heal} hp=${ctx.hp}/${ctx.maxHp}`);

    if (heal > 0) {
      const r = applyExp(p, 0);
      ctx.send(11, { id: p.id, attrs: [
        ...attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
    }
    ctx.send(10, {
      addList: [],
      delList: removed
        ? [{ uuid: it.uuid, tempId: it.tempId, count: 1, currIndexX: effectiveBag(it), currIndexY: slot }]
        : [],
      uptList: removed
        ? []
        : [itemEntry(it, { isBind: 1, isLock: Number(it.lock ?? 0), isRandomAttr: 0 })],
      operate: 1,
    }, 0, 0);
    // r369 Batch 19E：成功回执 S2C_6（空载荷 + code=0，帧 uuid 原样回显），官服顺序 112 → 10 → 6。
    //   客户端 ItemManager.sendUseItem 的回调是 `0==e && setCd(useCD||tempId, useCDPars)` ⇒
    //   这一帧就是 5.5s 使用冷却的**唯一**武装点，缺了它自动进食会无限连吃（19D 实测 1163 次）。
    ctx.itemUseAt ??= new Map();
    ctx.itemUseAt.set(it.tempId, useNow);
    ackCode(ctx, 6, 0, msgUuid);
  },
  // C2S_81 IdMsg{str: cardId} 激活藏品：无配对响应，结果靠 S2C_84(CardInfo) 回流。
  81: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const def = getCard(id);
    // r377 Batch 19K：拒绝帧回真实 ErrorData 码（code=0 + body.errorNum），不再是 code=-1 的空壳。
    // 客户端 onDealMessage 在 code<0 时把 body 按 S2C_20 解、showErrorByCode(errorNum) 查不到码就只
    // console.error 静默 —— 玩家看不到任何提示。改成 code=0 带真实 errorNum 后走正常 S2C_20 通道弹文案
    //（先例：modules/combat_scene/index.ts:1938 的 ctx.send(20, { errorNum: 10365, param: [] }, 0, uuid)）。
    if (!def) return ctx.send(20, { errorNum: 10000, param: [] }, 0, 0);
    if (def.playerLv > p.lv) return ctx.send(20, { errorNum: 10024, param: [] }, 0, 0);
    if (p.cards?.[id]?.status === 2) return ctx.send(20, { errorNum: 10033, param: [] }, 0, 0);
    // 激活需要背包里有对应藏品道具（ItemData 里 mainType 13「藏品」，id 形如 IE…），激活即消耗
    const src = p.items.find((x) => x.tempId === def.equipId);
    if (!src) return ctx.send(20, { errorNum: 10025, param: [] }, 0, 0);
    src.count -= 1;
    const removed = src.count <= 0;
    if (removed) p.items = p.items.filter((x) => x !== src);
    p.cards = p.cards ?? {};
    p.cards[id] = { status: 2, lv: p.cards[id]?.lv ?? 0, star: p.cards[id]?.star ?? 0, num: p.cards[id]?.num ?? 0 };
    world.save();
    ctx.log(`CARD ACTIVATE ${id} ${def.name} type=${def.type} consume=${def.equipId}`);
    if (removed) {
      ctx.send(10, {
        addList: [], uptList: [], operate: 1,
        delList: [{ uuid: src.uuid, tempId: src.tempId, count: 1, currIndexX: Number(src.bag ?? 0), currIndexY: src.slot ?? 0 }],
      }, 0, 0);
    }
    if (getItem(def.equipId)?.mainType === 13) pushCardItemCount(ctx, p, def.equipId);
    else ctx.send(84, cardInfoOf(id, 2, p.cards[id].lv, p.cards[id].star), 0, 0);
  },
  // C2S_82 升级 / C2S_83 升星
  82: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const st = p.cards?.[id];
    if (!st || st.status !== 2) return ctx.send(20, { errorNum: 10034, param: [] }, 0, 0);
    // 消耗校验：CangPinLvData 的 (id, lv) 行给出升级材料与货币；下一级无行视为已满级
    const cost = lvCostOf(id, st.lv);
    if (!cost || !lvCostOf(id, st.lv + 1)) {
      return ctx.send(20, { errorNum: 10022, param: [] }, 0, 0);
    }
    const lackItem = cost.items.find((c) => countItem(p, c.tempId) < c.count);
    const lackCur = cost.currencies.find((c) => (c.id === 10003 ? p.gold : p.money) < c.count);
    if (lackItem) return ctx.send(20, { errorNum: 10021, param: [] }, 0, 0);
    if (lackCur) return ctx.send(20, { errorNum: 10023, param: [] }, 0, 0);
    for (const c of cost.items) {
      let left = c.count;
      for (const it of p.items) {
        if (it.tempId !== c.tempId || left <= 0) continue;
        const take = Math.min(it.count ?? 0, left);
        it.count -= take;
        left -= take;
      }
      pushItemStock(ctx, p, c.tempId);
      p.items = p.items.filter((x) => (x.count ?? 0) > 0);
    }
    for (const c of cost.currencies) {
      if (c.id === 10003) { p.gold -= c.count; addDiamondSpent(p, c.count); }
      else p.money -= c.count;
      pushAttrs(ctx, p.id, [{ key: c.id, value: String(c.id === 10003 ? p.gold : p.money) }]);
    }
    st.lv += 1;
    world.save();
    ctx.log(`CARD UPLV ${id} -> lv ${st.lv} cost=${JSON.stringify(cost.items) + JSON.stringify(cost.currencies)}`);
    if (!cost.items.some((c) => getItem(c.tempId)?.mainType === 13)) {
      ctx.send(84, cardInfoOf(id, st.status, st.lv, st.star), 0, 0);
    }
    for (const c of cost.items) pushCardItemCount(ctx, p, c.tempId);
  },
  83: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const st = p.cards?.[id];
    if (!st || st.status !== 2) return ctx.send(20, { errorNum: 10034, param: [] }, 0, 0);
    const cost = starCostOf(id, st.star, Number(d?.verNum ?? 0));
    if (!cost || (!cost.items.length && !cost.currencies.length)) {
      return ctx.send(20, { errorNum: !cost ? 10029 : 10030, param: [] }, 0, 0);
    }
    const lackItem = cost.items.find((c) => countItem(p, c.tempId) < c.count);
    if (lackItem) return ctx.send(20, { errorNum: 10021, param: [] }, 0, 0);
    const curOf = (cid: number) => (cid === 10003 || cid === 10004 ? p.gold : cid === 10001 || cid === 10002 ? p.money : Number(p.wallets?.[String(cid)] ?? 0));
    const lackCur = cost.currencies.find((c) => curOf(c.id) < c.count);
    if (lackCur) return ctx.send(20, { errorNum: 10023, param: [] }, 0, 0);
    for (const c of cost.items) {
      let left = c.count;
      for (const it of p.items) {
        if (it.tempId !== c.tempId || left <= 0) continue;
        const take = Math.min(it.count ?? 0, left);
        it.count -= take;
        left -= take;
      }
      // 先于过滤推 S2C_10，使 count<=0 的堆进入 delList；过滤后再推 S2C_90 保证 countItem 归 0。
      pushItemStock(ctx, p, c.tempId);
      p.items = p.items.filter((x) => (x.count ?? 0) > 0);
    }
    for (const c of cost.currencies) {
      if (c.id === 10003 || c.id === 10004) { p.gold -= c.count; addDiamondSpent(p, c.count); }
      else if (c.id === 10001 || c.id === 10002) p.money -= c.count;
      else {
        p.wallets = p.wallets ?? {};
        p.wallets[String(c.id)] = Math.max(0, Number(p.wallets[String(c.id)] ?? 0) - c.count);
      }
      pushAttrs(ctx, p.id, [{ key: c.id, value: String(curOf(c.id)) }]);
    }
    st.star += 1;
    world.save();
    ctx.log(`CARD UPSTAR ${id} -> star ${st.star} cost=${JSON.stringify(cost.items)}${JSON.stringify(cost.currencies)}`);
    if (!cost.items.some((c) => getItem(c.tempId)?.mainType === 13)) {
      ctx.send(84, cardInfoOf(id, st.status, st.lv, st.star), 0, 0);
    }
    for (const c of cost.items) pushCardItemCount(ctx, p, c.tempId);
  },
  101: (_d, ctx, uuid) => ctx.send(101, { uuid: 0, status: 0, num: 0, index: 0 }, 0, uuid),
  // C2S_103 Int2Msg{it1,it2}：装备信息显隐开关（热更表独有；it2=-1 是读，it1=1 是写）
  103: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const it1 = Number(d?.it1 ?? 0);
    const it2 = Number(d?.it2 ?? -1);
    if (it1 === 1 && (it2 === 0 || it2 === 1)) {
      p.showViewInfo = it2;
      world.save();
    }
    const it = Number(p.showViewInfo ?? 0) ? 1 : 0;
    ctx.send(103, { it }, 0, uuid);
    ctx.log(`VIEW INFO it1=${it1} it2=${it2} -> ${it}`);
  },
  // C2S_70 IdMsg{str:装备 tempId}：装备对比（热更表独有，返回"谁穿着/穿过这件装备"的候选角色）
  70: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 70, -1, uuid);
    const tempId = String(d?.str ?? '');
    const seen = new Set<string>();
    const viewPlayer: ReturnType<typeof viewPlayerOf>[] = [];
    const add = (pp: typeof p | null | undefined) => {
      if (!pp || seen.has(pp.id)) return;
      seen.add(pp.id);
      const v = viewPlayerOf(pp);
      // 客户端 EquipCompareManager.getRoleItemInfo 直接读 equipList/cpEquipList 的 .length，
      // defaults:false 下空 repeated 会被编码成 undefined —— 两个列表都必须至少 1 行。
      if (!v.equipList.length) v.equipList = [EQUIP_COMPARE_PLACEHOLDER] as unknown as typeof v.equipList;
      if (!v.cpEquipList.length) v.cpEquipList = [EQUIP_COMPARE_PLACEHOLDER] as unknown as typeof v.cpEquipList;
      viewPlayer.push(v);
    };
    // 本人必须在列表里（roleSelector 会给本人职业补一条 roleId=自己，找不到就直接空白）
    add(p);
    for (const c of liveCtxs) add(c.player);
    ctx.send(70, { viewPlayer }, 0, uuid);
    ctx.log(`EQUIP COMPARE ${tempId} candidates=${viewPlayer.length}`);
  },
  189: (d, ctx, uuid) => {
    // Batch26F TC-012：client-hot-486 SkillInfoDlgUI.onAutoSkillBtnClick 发 {intValue:0, strValue:skillId}（关自动）、
    // onHandSkillBtnClick 发 {intValue:1,...}（开自动）；S2C_189 回包经 NetClient -> SkillManager.skillAutoOrHandChange
    // 写 skillInfo[].type 并刷 autoSkillList，SkillInfoDlgUI.skillAutoOrHandChange(0) 关自动按钮 / (1) 开自动按钮。
    // 必须落 p.skills[].type + save，重登后 playerview.skillListOf 透传（缺省 1=自动），否则切手动重启即忘。
    const iv = d ? d.intValue : undefined;
    const sv = d ? d.strValue : undefined;
    if (typeof iv !== 'number' || typeof sv !== 'string' || !sv || (iv !== 0 && iv !== 1)) { ctx.ack(189, uuid); return; }
    const p = ctx.player;
    const sk = p?.skills?.find((s) => String(s.id) === sv);
    if (!p || !sk) { ctx.ack(189, uuid); return; }
    (sk as { type?: number }).type = iv;
    world.save();
    ctx.send(189, { intValue: iv, strValue: sv }, 0, uuid);
  },
  // C2S_682 IntMsg{it}：坐骑列表（MountManager.initData 每次进游戏都发）
  682: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    return ctx.send(682, mountInfoPayload(p), 0, uuid);
  },
  // C2S_684（无载荷）：坐骑栏位信息，stablesLv 就是坐骑等级
  684: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const ids = p.mounts ?? [];
    ctx.send(684, { mountIds: { strs: ids }, haveCount: ids.length, stablesLv: p.maJiuLv ?? 0 }, 0, uuid);
  },
  // C2S_683 IntStrMsg{strValue:mountId, intValue:1 展示 / 0 取消}
  683: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const show = Number(d?.intValue ?? 0) === 1;
    if (show) {
      if (!getMount(id)) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
      p.mounts = p.mounts ?? [];
      if (!p.mounts.includes(id)) p.mounts.push(id);
      p.mountShowId = id;
    } else if (p.mountShowId === id) {
      p.mountShowId = '';
    }
    world.save();
    ctx.log(`MOUNT ${show ? 'SHOW' : 'HIDE'} ${id} ${getMount(id)?.name ?? ''}`);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
    pushMountInfo(ctx, p);
    // 第 215 轮：补 S2C_683 空帧。客户端 MountTipDlg.onUpdateMountShow(t,e) 只读 code（e 未用），
    //   服务端此前完整处理了展示/取消却不回包，回调永远等不到 → 界面卡在 showTag 状态。
    //   该号两表均无 resp 类型，只能走 ctx.ack（无 body）。
    ctx.ack(683, uuid);
  },
  // C2S_686（无包体）：上骑。S2C_686 IdsMsg{strs:[实体 id]}，NetClient 遍历 strs 让对应 Thing 播上骑。
  686: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = mountSetRiding(p, true);
    if (!r.ok) {
      ctx.log(`MOUNT 686 ride fail ${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 686 ride ${r.id} ${getMount(r.id)?.name ?? ''}`);
    const body = { strs: [p.id] };
    ctx.send(686, body, 0, uuid);
    // 同图其它连接也要看到这匹马（无 AOI 精算，按 mapId 全量广播，见 mountride.ts 诚实边界 ③）
    for (const c of liveCtxs) {
      if (c.connId === ctx.connId) continue;
      if (!c.player || c.player.mapId !== p.mapId) continue;
      c.send(686, body, 0, 0);
    }
  },
  // C2S_687（无包体）：下骑，回包同 686。
  687: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = mountSetRiding(p, false);
    world.save();
    ctx.log(`MOUNT 687 unride was=${r.id}`);
    const body = { strs: [p.id] };
    ctx.send(687, body, 0, uuid);
    for (const c of liveCtxs) {
      if (c.connId === ctx.connId) continue;
      if (!c.player || c.player.mapId !== p.mapId) continue;
      c.send(687, body, 0, 0);
    }
  },
  89: (d, ctx, uuid) => {
    // 分解预览：客户端列表空就关窗 ⇒ 空输入直接 -1；只预览，不扣不加。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 89, -1, uuid);
    // HOT/OLD 表里 89 都没有 req 类型 ⇒ decodeReq(89) 恒 null，客户端实际把 uuid 列表塞在
    // 一个通用 IdMsg{str} 里上行（check-batch189b 探针照此模拟）；这里从 raw C2S 帧兜底取值。
    const rawIds = takeLastRawIds();  // 共享状态：index 的 lastRawIds 由帧解析器维护，只能经 deps 取（取后清空，同原实现）
    const rows: Array<{ tempId: string; count: number }> = [];
    for (const u of rawIds) {
      const x = p.items.find((v) => v.uuid === String(u));
      if (x) rows.push({ tempId: x.tempId, count: x.count });
    }
    const out = gmDecomposeItems({ items: rows });
    if (out.empty) return ackCode(ctx, 89, -1, uuid);
    ctx.send(89, { list: out.rows, hdEndTime: '' }, 0, uuid);
  },
};

export function registerBagEquip(deps: BagEquipDeps): void {
  takeLastRawIds = deps.takeLastRawIds;
  ackCode = deps.ackCode;
  addCangPinItem = deps.addCangPinItem;
  addItemToBag = deps.addItemToBag;
  bagItemInfoOf = deps.bagItemInfoOf;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  equipLvOf = deps.equipLvOf;
  grantFwItem = deps.grantFwItem;
  liveCtxs = deps.liveCtxs;
  pushAttrs = deps.pushAttrs;
  pushBag0 = deps.pushBag0;
  pushBuff = deps.pushBuff;
  loginBatch = deps.loginBatch;
  pushFullPlayerSnapshot = deps.pushFullPlayerSnapshot;
  pushItemStock = deps.pushItemStock;
  pushMountInfo = deps.pushMountInfo;
  sceneOthers = deps.sceneOthers;
  world = deps.world;
  registerHandlers(handlers, 'modules/bag_equip.ts');
}

export { broadcastDropRemoval, pushCardItemCount, refreshStateTasks };
