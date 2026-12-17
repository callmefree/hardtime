import { addDiamondSpent } from '../../core/spend.ts';
// 商城模块（91 个 C2S 号：商城/拍卖行/福文/圣魔币/元境礼包/累充与充值礼包/B4 平台活动/箱子开奖）。
//
// 纯逻辑在 shop.ts（商品与钱包）、auction.ts（挂牌/分页）、recharge.ts（充值礼包与钱包落账）、
// yuanjing.ts（元境档位）、smbz.ts、smshopinfo.ts、fwdsp.ts、platad.ts、paymisc.ts、treasure.ts、
// boxes.ts、hecheng.ts、careerfund.ts、leichong.ts、magicbox.ts、zhanlingshop.ts、actpush.ts、b4misc.ts；
// 本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 唯一例外：997 的 lastRawIds 读取改成 takeLastRawIds()——该数组由 index.ts 的帧解析器维护，
//   模块不能按值持有（否则永远读到注册时那份空数组），语义等价：原实现取首元素后清空。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerShop(deps) 注入。
import { type Ctx, type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { grantKindOf } from '../../core/grant.ts';
// r377 Batch 19K：宝箱开出的藏品道具入包后要补推 S2C_84 状态（跨模块 import 有先例，见 social/index.ts）。
import { pushCardItemCount } from '../bag_equip/index.ts';
import { apShouChongSlotPush } from '../shared/activity/actpush.ts';
import { tgMarkBought, tgNormalPayload, tgSpecialPayload } from '../recharge_gift/timegift.ts';
import { afEggsRecordP } from '../shared/activity/aprilremain.ts';
import { auctionInfo, type Listing } from './auction.ts';
import { zunXiangIds } from './zunxiang.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { fgEnsureInitialForge } from '../shared/equip/forgeinitial.ts';
import { rcPushRechargeOk, rcPushRechargeOkFree, rcWalletCommit } from '../shared/recharge/wallet.ts';
import {
  b4DiJingBuy,
  b4MotaPreHurtQuit,
  b4PlatQqDaTing,
  b4PlatQqWanKa,
  b4RaceChange,
  b4SanDuanClaim,
  type B4Result,
} from '../shared/misc/b4misc.ts';
import { firstFreeSlot } from '../../core/bagslot.ts';
import { getBox, rollBox } from './boxes.ts';
import { cfClaim, cfInfoPayload } from '../shared/recharge/careerfund.ts';
import {
  dspChooseVocation,
  dspDaoshiClaim,
  dspDaoshiPayload,
  dspDaoshiRowPayload,
  dspFuliClaim,
  dspFuliPayload,
  dspInviteCode,
  dspInviteCodeValid,
  dspInvitePayload,
  dspInvitedCountOf,
  dspResolveCode,
} from '../shared/misc/fwdsp.ts';
import {
  hcCheck,
  hcCostIds,
  hcCurrencyField,
  hcMaxCount,
  hcSpend,
} from './hecheng.ts';
import { lcClaimDay, lcClaimSum, lcInfoPayload, parseLcAwards } from './leichong.ts';
import { giftBoughtCount, giftClaim, giftListPayload, giftMarkBought, giftRowOf } from '../shared/shop/libao.ts';
import {
  mbActivate,
  mbAttrsPayload,
  mbClear,
  mbCuiShengItem,
  mbCuiShengPayload,
  mbFangAnPayload,
  mbRename,
  mbSchemePayload,
  mbSetSlot,
  mbSetUse,
  mbSlotOf,
  mbUpgrade,
} from './magicbox.ts';
import {
  pmAlipayClub825,
  pmHwPaySign822,
  pmRechargeOrder474,
  pmSpringBigPrize739,
  pmWxClub775,
  pmWxSignature821,
} from '../shared/recharge/paymisc.ts';
import {
  adReceiptPayload,
  alipayClaim,
  alipayPcClaim,
  dxDesktopClaim,
  wxClubClaim,
  wxInviteBind,
  zunxiangPayload as zunxiangListPayload,
} from './platad.ts';
import { blankResp } from '../../core/proto.ts';
import {
  rcApply,
  rcClaimSlot,
  rcFreeBuy,
  rcGainItems,
  rcGift2MarkPaidByGiftId,
  rcGift2Rows,
  rcGiftBuy,
  rcGiftListPayload,
  rcSignClaim,
  rcSignPayload,
  rcSlotsOf,
  rcStateOf,
  rcTotalClaim,
  rcTotalPayload,
  rcRechargeRow,
} from '../shared/recharge/recharge.ts';
import { zxActivate, zxOwnedPayload } from '../shared/recharge/zunxiang.ts';
import {
  allShop,
  allSmShop,
  allSwShop,
  getShop,
  getSmShop,
  getSwShop,
  isVirtualItem,
  purseOf,
  readShopBought,
  recordShopBought,
} from '../shared/shop/shop.ts';
import {
  smbzCoinId,
  smbzExchangeBuy,
  smbzExchangePayload,
  smbzGiftBoughtByGiftId,
  smbzGiftClaim,
  smbzGiftMarkPaidByGiftId,
  smbzGiftPayload,
  smbzOpenPayload,
  smbzSignClaim,
  smbzSignPayload,
  smbzVerListPayload,
  smbzVerPayload,
} from './smbz.ts';
import {
  fuwenRedPayload,
  payload2031,
  payload228,
  payload994,
} from './smshopinfo.ts';
import { missRewardsPayload, updateTreasurePayload } from './treasure.ts';
import { giftBoughtByGiftId, giftListPayload as wyhdGiftListPayload, giftMarkPaidByGiftId, zunxiangPayload } from '../shared/activity/wyhd.ts';
import { zlMarkPassBought, zlPanel, zlPassRechargeId, zlStateOf } from '../recharge_gift/zhanling.ts';
import { yjClaim, yjSnapshot, yjTaskRowOf } from '../shared/recharge/yuanjing.ts';
import { zlShopApply } from './zhanlingshop.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 17 个字段（register 参数类型；纯类型，零运行时）。 */
type ShopDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addCangPinItem'
  | 'addItemToBag'
  | 'auctionAll'
  | 'auctionPage'
  | 'b4Commit'
  | 'broadcastAuction'
  | 'consumeItems'
  | 'countItem'
  | 'dailyPush'
  | 'grantSignItems'
  | 'pushAttrs'
  | 'pushItemStock'
  | 'pushRedPoint'
  | 'pushWalletAll'
  | 'world'
  | 'takeLastRawIds'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as ShopDeps['ackCode'];
let addCangPinItem = null as unknown as ShopDeps['addCangPinItem'];
let addItemToBag = null as unknown as ShopDeps['addItemToBag'];
let auctionAll = null as unknown as ShopDeps['auctionAll'];
let auctionPage = null as unknown as ShopDeps['auctionPage'];
let b4Commit = null as unknown as ShopDeps['b4Commit'];
let broadcastAuction = null as unknown as ShopDeps['broadcastAuction'];
let consumeItems = null as unknown as ShopDeps['consumeItems'];
let countItem = null as unknown as ShopDeps['countItem'];
let dailyPush = null as unknown as ShopDeps['dailyPush'];
let grantSignItems = null as unknown as ShopDeps['grantSignItems'];
let pushAttrs = null as unknown as ShopDeps['pushAttrs'];
let pushItemStock = null as unknown as ShopDeps['pushItemStock'];
let pushRedPoint = null as unknown as ShopDeps['pushRedPoint'];
let pushWalletAll = null as unknown as ShopDeps['pushWalletAll'];
let world = null as unknown as ShopDeps['world'];
let takeLastRawIds = null as unknown as ShopDeps['takeLastRawIds'];

/**
 * RW-011：按 core/grant.ts grantKindOf 的入账口径统一扣费，并返回应答帧之后执行的刷新推送。
 * 返回 null 表示余额不足或货币类型不支持（已打日志，调用方直接回 S2C_20 错误）。
 */
function shopSpend(ctx: Ctx, p: PlayerRecord, moneyType: number, total: number, tag: string): (() => void) | null {
  const id = String(moneyType);
  if (moneyType === 0) {
    const me = p.guild?.members?.find((m) => m.id === p.id);
    const have = Number(me?.gongXian ?? 0);
    if (!me || have < total) {
      ctx.log(`${tag} NO CONTRIB gongXian=${have} need=${total}`);
      return null;
    }
    me.gongXian = have - total;
    const left = me.gongXian;
    return () => pushAttrs(ctx, p.id, [{ key: 20001, value: String(left) }], 0);
  }
  if (moneyType === 3) {
    p.wallets = p.wallets ?? {};
    const useKey = '20083' in p.wallets ? '20083' : ('3' in p.wallets ? '3' : '20083');
    const have = Number(p.wallets[useKey] ?? 0);
    if (have < total) {
      ctx.log(`${tag} NO GUILD_HONOR ${useKey}=${have} need=${total}`);
      return null;
    }
    p.wallets[useKey] = have - total;
    const left = p.wallets[useKey];
    return () => pushAttrs(ctx, p.id, [{ key: 20083, value: String(left) }], 0);
  }
  const kind = grantKindOf(id);
  if (kind === 'money') {
    const have = Number(p.money ?? 0);
    if (have < total) { ctx.log(`${tag} NO MONEY money=${have} need=${total}`); return null; }
    p.money = have - total;
    return () => pushWalletAll(ctx, p);
  }
  if (kind === 'gold') {
    const have = Number(p.gold ?? 0);
    if (have < total) { ctx.log(`${tag} NO MONEY gold=${have} need=${total}`); return null; }
    p.gold = have - total;
    addDiamondSpent(p, total);
    return () => pushWalletAll(ctx, p);
  }
  if (kind === 'huan') {
    const have = Number(p.huanCoin ?? 0);
    if (have < total) { ctx.log(`${tag} NO HUAN huanCoin=${have} need=${total}`); return null; }
    p.huanCoin = have - total;
    const left = p.huanCoin;
    return () => pushAttrs(ctx, p.id, [{ key: 10023, value: String(left) }], 0);
  }
  if (kind === 'contrib') {
    const me = p.guild?.members?.find((m) => m.id === p.id);
    const have = Number(me?.gongXian ?? 0);
    if (!me || have < total) { ctx.log(`${tag} NO CONTRIB gongXian=${have} need=${total}`); return null; }
    me.gongXian = have - total;
    const left = me.gongXian;
    return () => pushAttrs(ctx, p.id, [{ key: 20001, value: String(left) }], 0);
  }
  if (kind === 'wallet') {
    p.wallets = p.wallets ?? {};
    const have = Number(p.wallets[id] ?? 0);
    if (have < total) { ctx.log(`${tag} NO WALLET ${id}=${have} need=${total}`); return null; }
    p.wallets[id] = have - total;
    const left = p.wallets[id];
    return () => pushAttrs(ctx, p.id, [{ key: moneyType, value: String(left) }], 0);
  }
  if (kind === 'item') {
    const have = countItem(p, id);
    if (have < total) { ctx.log(`${tag} NO ITEM ${id}=${have} need=${total}`); return null; }
    const snap = (p.items ?? [])
      .filter((it) => it.tempId === id)
      .map((it) => ({ uuid: it.uuid, count: it.count, bag: it.bag ?? 0, slot: it.slot ?? 0 }));
    consumeItems(p, [{ tempId: id, count: total }]);
    const now = new Map((p.items ?? []).filter((it) => it.tempId === id).map((it) => [it.uuid, it.count]));
    const delList: Record<string, unknown>[] = [];
    const uptList: Record<string, unknown>[] = [];
    for (const s of snap) {
      const c = now.get(s.uuid);
      if (c === undefined) delList.push({ tempId: id, uuid: s.uuid, count: 0, currIndexX: s.bag, currIndexY: s.slot });
      else if (c !== s.count) uptList.push({ tempId: id, uuid: s.uuid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
    }
    return () => { if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0); };
  }
  ctx.log(`${tag} UNSUPPORTED moneyType=${moneyType}`);
  return null;
}

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 第 226 轮：玩家某 tempId 的现存量（给 recharge.ts 的 countOf 注入用）。 */
function rcCountOf(p: PlayerRecord, tempId: string): number {
  let n = 0;
  for (const it of p.items ?? []) if (it.tempId === tempId) n += it.count;
  return n;
}

/**
 * 第 20S 轮：充值到账的「获得面板」S2C_32（ItemsResp{items:[{tempId,count}]}）。
 *
 * 客户端唯一消费点 client-hot/NetClient.ts：`netFun[S2C_32]=function(n,t){t&&q.showRewardPanel(t.items)}`
 * （PopManager.showRewardPanel → ShowRewardDlg，逐行 ItemCell.init({tempId,count})）。
 * 官服样本里 S2C_32 出现在任务奖励与分解（captures/official/20261123-1902 seq 4993），充值到账后
 * 用户侧没有任何「获得」反馈（12:56 证据：「源晶充值能充进去但没有获得动画/提示」）⇒ 本条推送补齐。
 * 帧形只写 items 两个字段（与 19Y 分解面板逐字同形，不写 wvItemsResp 的零值尾巴）。
 */
function rcPushGain32(ctx: Ctx, r: { grants?: Array<{ tempId: string; count: number }>; wallet?: { money?: number; gold?: number } }): void {
  const items = rcGainItems(r.grants, r.wallet);
  if (items.length) ctx.send(32, { items }, 0, 0);
}

/** batch60：474/476 付费礼包限购钩子。
 *  - 福利页 GiftData type=1(日)/2(周) → libao 周期台账；
 *  - WYHD 日/周礼包（GiftData type37 的子集）→ WYHD 台账（保持 batch59 口径）；
 *  - 充值礼包第二页（ChongZhiGift2Data.giftId，如 11801/type48）→ 返回 undefined 走 rcSettle 订单计数；
 *  - 其余 GiftData 礼包（type19/33/37非WYHD/45/46/47…）→ 统一 libao 台账（按 GiftData.id 永久计数）。 */
function paidGiftBoughtOf(p: PlayerRecord, giftId: number, now: number): number | undefined {
  if (!(giftId > 0)) return undefined;
  const row = giftRowOf(giftId);
  if (row && (row.type === 1 || row.type === 2)) return giftBoughtCount(p, giftId, now);
  const wy = giftBoughtByGiftId(p, giftId, now);
  if (wy !== undefined) return wy;
  const sb = smbzGiftBoughtByGiftId(p, giftId);
  if (sb !== undefined) return sb;
  if (rcGift2Rows().some((r) => String(r.giftId) === String(giftId))) return undefined;
  if (row) return giftBoughtCount(p, giftId, now);
  return undefined;
}

/** batch60：付费档成功结算后把次数记到对应礼包台账（福利页日/周、WYHD 日/周、充值礼包第二页、其余 GiftData 统一台账）。 */
function paidGiftAfterBuy(p: PlayerRecord, giftId: number, now: number): void {
  if (!(giftId > 0)) return;
  const row = giftRowOf(giftId);
  if (row && (row.type === 1 || row.type === 2)) { giftMarkBought(p, giftId, now); return; }
  if (giftMarkPaidByGiftId(p, giftId, now) !== undefined) return;
  if (smbzGiftMarkPaidByGiftId(p, giftId) !== undefined) return;
  const st2 = rcGift2MarkPaidByGiftId(rcStateOf(p.recharge), giftId);
  if (st2) { p.recharge = st2; return; }
  if (row) giftMarkBought(p, giftId, now);
}

/** batch60：付费礼包成功结算后推送对应礼包列表刷新（否则客户端面板计数停在旧值，「买完仍 1/1」）。
 *  WYHD → 1573（日+周）；充值礼包第二页 → 2133；其余 GiftData → 493{it:type}（面板持久监听 S2C_493 回写计数）。 */
function pushGiftRefresh(ctx: Ctx, p: PlayerRecord, giftId: number, now: number): void {
  if (!(giftId > 0)) return;
  const row = giftRowOf(giftId);
  if (giftBoughtByGiftId(p, giftId, now) !== undefined) {
    ctx.send(1573, wyhdGiftListPayload(p, 0, now), 0, 0);
    ctx.send(1573, wyhdGiftListPayload(p, 1, now), 0, 0);
    return;
  }
  if (smbzGiftBoughtByGiftId(p, giftId) !== undefined) {
    ctx.push(1286, smbzGiftPayload(p), 0, 0);
    return;
  }
  if (rcGift2Rows().some((r) => String(r.giftId) === String(giftId))) {
    ctx.send(2133, rcGiftListPayload(rcStateOf(p.recharge), 1), 0, 0);
    return;
  }
  if (row) ctx.send(493, giftListPayload(p, row.type, now), 0, 0);
}

/** batch60：活跃度战令进阶礼包一次性限购（RechargeActiveData activty_zhanling → 2105）。
 *  'bought' = 已解锁付费轨（应在购买入口直接拒绝，避免 128 元连买 3 次）；'' = 非该单。 */
function payPassState(p: PlayerRecord, rechargeId: number, now: number): 'bought' | '' {
  if (!(rechargeId > 0)) return '';
  const pid = zlPassRechargeId();
  if (pid <= 0 || rechargeId !== pid) return '';
  return zlStateOf(p, now).passBought ? 'bought' : '';
}

/** batch59：474/476 扣掉源晶(11003)/代金券(99999)后补发 S2C_10 库存增量，
 *  否则客户端 ItemManager 仍显示旧余额（用户实测 2996 买多次不减少）。 */
function pushSpentItems(ctx: Ctx, p: PlayerRecord, r: { spend?: Array<{ tempId: string; count: number }> }): void {
  for (const s of r.spend ?? []) {
    if (!s || !s.tempId || s.tempId === 'money' || s.tempId === 'gold' || s.tempId.startsWith('wallet:')) continue;
    pushItemStock(ctx, p, s.tempId);
  }
}

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

/** 166/161/164：我的出售 */
function auctionMine(ctx: Ctx) {
  const me = ctx.player?.id ?? '';
  const list = auctionAll().filter((l) => l.sellerId === me);
  return { pmList: list.map(auctionInfo), totalCount: list.length, pmUnionList: [] };
}

const handlers: Record<number, Handler> = {
  // ---- 第 189 轮 Batch-B3c：道士 1061 任务/身份/称号（IdMsg{str=DaoShiRenWuData.id} → IdMsg）----
  // 三个发送点（身份/称号/任务领取）都发该表的行 id；成功后推 S2C_1062 让客户端按 id 覆盖行状态。
  // 副本通关三族没有服务端台账 → 这些行返回 needsState(-4)，不伪造进度。
  1061: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1061, -1, uuid);
    const r = dspDaoshiClaim(p, d?.str);
    if (!r.ok) {
      ctx.log('Daoshi 1061 reject ' + String(r.code) + ' id=' + String(r.id ?? '') + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 1061, r.code, uuid);
    }
    for (const a of r.awards) addItemToBag(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1061, dspDaoshiPayload(0, r.id), 0, uuid);
    const row = dspDaoshiRowPayload(p, r.id);
    if (row) ctx.push(1062, row, 0, 0);
    ctx.log('Daoshi 1061 ' + p.name + ' id=' + r.id + ' -> ' + (r.awards.map((a) => a.tempId + 'x' + a.count).join(',') || '(无奖励)'));
  },
  // 1131 邀请面板（空包 → IntStrMsgList）：list 至少 1 行（客户端直接 forEach，null 会抛），
  // hdEndTime 是毫秒字符串；人数按 invite.invitedBy 反推。
  1131: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1131, -1, uuid);
    const invited = dspInvitedCountOf(world.allPlayers(), p.id);
    const body = dspInvitePayload(p, Date.now(), undefined, invited);
    ctx.send(1131, body, 0, uuid);
    ctx.log('Invite 1131 ' + p.name + ' code=' + String(body.list[0]?.strValue ?? '-') + ' invited=' + invited + ' tiers=' + body.list.length);
  },
  1863: (_d, ctx, uuid) => {
    ctx.send(1863, afEggsRecordP(ctx.player), 0, uuid);
    ctx.log('APRIL 1863 eggs record');
  },
  // 第 264 轮：1865 从 aprilremain 的纯回显改成真判定（AprilFoolsYuanJingData 与 ElevenGift3Data 同构，同一个 yjClaim）。
  1865: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1865, -1, uuid);
    const r = yjClaim('apr', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1865 reject ' + String(r.reason) + ' id=' + r.id + ' total=' + String(rcStateOf(p.recharge).total));
      return ackCode(ctx, 1865, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1865, r.payload, 0, uuid);
    const row = yjTaskRowOf('apr', p, r.id);
    if (row) ctx.push(1864, row, 0, 0);
    ctx.log('GIFT3 1865 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 154 轮：SMshopInfo 商店信息族 228/994/2031 + QDInfo 2131（纯 HOT）----
  228: (d, ctx, uuid) => {
    ctx.send(228, payload228(d?.it, Date.now(), ctx.player), 0, uuid);
    ctx.log('SMSHOP 228 zhanling ver=' + String(d?.it ?? '-'));
  },
  229: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 229, -1, uuid);
    const r = zlShopApply(p, d?.key, d?.value, Date.now());
    if (!r.ok || !r.row || !r.grantItem) return ackCode(ctx, 229, -1, uuid);
    if (r.spendItem) pushItemStock(ctx, p, r.spendItem);
    // 奖励可能是 I 道具 / SC 藏品 / IE 装备，addCangPinItem 逐类分流（装备分支自己推 S2C_10 addList）。
    addCangPinItem(ctx, r.grantItem, r.grantCount ?? 1);
    pushItemStock(ctx, p, r.grantItem);
    world.save();
    ctx.send(229, {
      intValue: r.count ?? 1,
      intValue2: 0,
      intValue3: r.remain?.period ?? -1,
      intValue4: 0,
      strValue: r.row.shopId,
    }, 0, uuid);
    ctx.log('ZLSHOP 229 buy ' + r.row.shopId + ' x' + r.count + ' cost ' + r.spendCount + ' ' + r.spendItem);
  },
  994: (d, ctx, uuid) => {
    ctx.send(994, payload994(d?.intValue), 0, uuid);
    ctx.log('SMSHOP 994 fuwen job=' + String(d?.intValue ?? '-'));
  },
  2031: (_d, ctx, uuid) => {
    ctx.send(2031, payload2031(), 0, uuid);
    ctx.log('SMSHOP 2031 dijing');
  },
  // 第 226 轮：2131 从「复用七日签到载荷」改为充值签到真表（ChongZhiSignData，verNum 分组）。
  // 客户端 RechargeQianDaoView.getStatus(day) 按 qdIndex 取 state：0 未达成 / 1 可领 / 3 已领。
  2131: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2131, -1, uuid);
    ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, uuid);
    ctx.log('RECHARGEQD 2131 sign info');
  },
  // 第 227 轮：2133 充值礼包列表（第一/二页）。载荷 IntStrMsgList{list[{intValue=已购次数, strValue=配置 id 原文}], hdEndTime=''}。
  // 第三页 tab2 在仓库里没有表，且客户端 renderItem 对 type=2 读 i.id（proto 的 IntStrMsg 没有 id 字段）
  // 再对 undefined 取 .awards 必崩 ⇒ 恒回空 list（空数组 truthy，setData([]) 不触发 renderItem）。
  2133: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2133, -1, uuid);
    const tab = Number(d?.it ?? 0);
    ctx.send(2133, rcGiftListPayload(rcStateOf(p.recharge), tab), 0, uuid);
    ctx.log('RECHARGE 2133 gift list tab=' + tab);
  },
  // 2134 购买一行礼包（IntStrMsg{intValue=tab, strValue=配置 id 原文} → IntMsg{it=已购次数}）。
  // 限购 buyNum（>=1）就是幂等闸门，重复点击天然被 limit 挡住，不需要 3 秒去重窗口；
  // Gift2 付费行的入口是客户端 IAP（sendRechargeById），这里一律 iap-only，绝不生成支付订单。
  2134: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2134, -1, uuid);
    const tab = Number(d?.intValue ?? 0);
    const id = String(d?.strValue ?? '');
    const r = rcGiftBuy({
      playerId: String(p.id),
      state: p.recharge,
      currencyOf: (cur) => (cur === '10004' || cur === '10003' ? p.gold : cur === '10002' || cur === '10001' ? p.money : -1),
    }, { tab, id });
    if (!r.ok) {
      ctx.log('RECHARGE 2134 reject ' + String(r.reason) + ' tab=' + tab + ' id=' + id);
      return ackCode(ctx, 2134, -1, uuid);
    }
    b4Commit(ctx, p, r);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2134, r.payload, 0, uuid);
    ctx.send(2133, rcGiftListPayload(rcStateOf(p.recharge), tab), 0, 0);
    ctx.log('RECHARGE 2134 gift buy tab=' + tab + ' id=' + id + ' bought=' + r.bought);
  },
  // 2132 IntStrMsg{strValue=ChongZhiSignData.id} → IntStrs{id, strs=已领 id 串}；客户端拿 strs 回查表再弹奖励面板。
  2132: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2132, -1, uuid);
    const id = Number(d?.strValue ?? 0);
    const r = rcSignClaim({ state: p.recharge }, { id });
    if (!r.ok) { ctx.log('RECHARGE 2132 reject ' + String(r.reason) + ' id=' + id); return ackCode(ctx, 2132, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2132, r.payload, 0, uuid);
    ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, 0);
    ctx.log('RECHARGE 2132 sign claim id=' + id + ' grants=' + (r.grants ?? []).length);
  },
  // 2137 IntStrMsg{intValue:0 awards/1 tbcAwards, strValue=ChongZhiTotalData.id} → IntStrMsg 回执。
  2137: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2137, -1, uuid);
    const id = String(d?.strValue ?? '');
    const tbc = Number(d?.intValue ?? 0) === 1;
    const r = rcTotalClaim({ state: p.recharge }, { id, tbc });
    if (!r.ok) { ctx.log('RECHARGE 2137 reject ' + String(r.reason) + ' id=' + id); return ackCode(ctx, 2137, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2137, r.payload, 0, uuid);
    ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);
    ctx.log('RECHARGE 2137 total claim id=' + id + ' tbc=' + (tbc ? 1 : 0));
  },
  // 2138 累计充值全量（客户端 initData 用 sendMsgCallBack(C2S_2138) 拉，resp 是 RobotAccepttask）。
  2138: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2138, -1, uuid);
    ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, uuid);
    ctx.log('RECHARGEQD 2138 total info');
  },
  // 1851：弹珠面板（第 262 轮从 activities.ts 静态桩换成 tantan.ts 真台账；与 1853 同构）。
  1856: (_d, ctx, uuid) => ctx.send(1856, yjSnapshot('apr', ctx.player), 0, uuid),
  // 第 264 轮：1448 从 actRobotPayload 桩（id 'eve-task-1..3'，客户端 showToggleType 不判空会崩）换成真台账。
  1448: (_d, ctx, uuid) => ctx.send(1448, yjSnapshot('eve', ctx.player), 0, uuid),
  // 第 186 轮：996（无包体）符文福利红点 -> IntMsg{it:1 有买得起的兑换行 / 0 无}（RedPointManager.deal996 只读 it）
  996: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 996, -1, uuid);
    const body = fuwenRedPayload(p);
    ctx.send(996, body, 0, uuid);
    ctx.log('FUWEN 996 red=' + String(body.it));
  },
  // 1969 礼盒：仓库没有任何宝箱奖励配置与台账，只回空 ack（客户端收到后自己重发 1966）。
  1969: (_d, ctx, uuid) => ackCode(ctx, 1969, 0, uuid),
  // ---- 第 189 轮 Batch-B3b：平台推广族 771 微信圈 / 772 邀请码 / 778 桌面 / 811 尊享 / 812 广告回执 / 823 支付宝 / 829 PC ----
  // 全部 hot-only（OLD 两侧都没有类型），首行 isHot 分流；778 无 resp 类型只能 ack。
  771: (d, ctx, uuid) => {
    const r = wxClubClaim(ctx.player, Number(d?.intValue ?? 0), String(d?.strValue ?? ''),
      (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    if (r.body) ctx.send(771, r.body, r.code, uuid);
    else ackCode(ctx, 771, r.code, uuid);
  },
  // 772 绝不能 ack：空载荷解成 null 后客户端读 t.it 直接抛异常，成功失败都必须带 { it }。
  772: (d, ctx, uuid) => {
    const r = wxInviteBind(ctx.player, String(d?.str ?? ''), Date.now());
    if (r.code === 0) world.save();
    ctx.send(772, r.body ?? { it: 0 }, r.code, uuid);
  },
  778: (d, ctx, uuid) => {
    // 该号在 msgmap 里没有 resp 类型：ctx.send 会 encode 失败丢帧，只能 ack。
    const r = dxDesktopClaim(ctx.player, String(d?.str ?? ''), (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    ctx.ack(778, uuid);
  },
  811: (_d, ctx, uuid) => {
    // 第 20Q 轮：只下发已拥有档（官服 811 对未购号是空 list）；未购档若带 -1 仍会被 VipManager 计入特权。
    ctx.send(811, zxOwnedPayload(ctx.player), 0, uuid);
  },
  812: (_d, ctx, uuid) => {
    ctx.send(812, adReceiptPayload(ctx.player, Date.now()), 0, uuid);
  },
  823: (d, ctx, uuid) => {
    const r = alipayClaim(ctx.player, Number(d?.intValue ?? 0), String(d?.strValue ?? ''),
      (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    if (r.body) ctx.send(823, r.body, r.code, uuid);
    else ackCode(ctx, 823, r.code, uuid);
  },
  829: (d, ctx, uuid) => {
    const r = alipayPcClaim(ctx.player, String(d?.str ?? ''), (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    ctx.send(829, r.body ?? { it: 0 }, r.code, uuid);
  },
  1587: (d, ctx, uuid) => ctx.send(1587, zunxiangPayload(d?.it), 0, uuid),
  // ---- 第 117 轮：遗失的宝藏 Treasure 族 1381/1382（纯读占位，见 server/src/treasure.ts）----
  // 1381 bodyless 回 MissRewardsList（day/week 各 1 行有效占位）；1382 伪领取回空 IdMsg，
  // 客户端收到 code 0 只重发 1381，无存档无发物。
  1381: (_d, ctx, uuid) => ctx.send(1381, missRewardsPayload(), 0, uuid),
  1382: (d, ctx, uuid) => ctx.send(1382, updateTreasurePayload(d), 0, uuid),
  // ---- 神秘宝藏（shenmibaozang，server/src/smbz.ts）----
  // 1288 取活动内容版本号 IdMsg{str} -> IntMsg{it}（客户端 ShenMiBaoZangManager 首次进界面就发）
  1288: (d, ctx, uuid) => {
    ctx.send(1288, smbzVerPayload(), 0, uuid);
    ctx.log("SMBZ VER " + String(d?.str ?? ''));
  },
  // 1289 批量版本号 HuodongVerNumRes{verNums:[{strValue:key,intValue:verNum}]}（客户端无消费者，只保证非空）
  1289: (_d, ctx, uuid) => ctx.send(1289, smbzVerListPayload(), 0, uuid),
  // 1281 签到面板 QDInfo，同时补推 1285（活动/兑换开关，客户端只监听这个号）
  1281: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1281, -1, uuid);
    ctx.send(1281, smbzSignPayload(p), 0, uuid);
    ctx.push(1285, smbzOpenPayload());
  },
  // 1282 领签到 IntStrMsg{strValue:SMBZSignedData.id} -> IntStrs{strs:[id]}（客户端拿 strs 反查 item）
  1282: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1282, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = smbzSignClaim(p, id);
    if (!r.ok) {
      ctx.send(1282, { id: 0, strs: [] }, -1, uuid);
      ctx.log("SMBZ SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1282, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(1281, smbzSignPayload(p));
    ctx.log("SMBZ SIGN " + p.name + " id=" + id + " items=" + r.items.length);
  },
  // 1283 兑换面板 NewYearInfo（ydAllcount = 背包里兑换币的实时数量）
  1283: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1283, -1, uuid);
    ctx.send(1283, smbzExchangePayload(p, countItem(p, smbzCoinId())), 0, uuid);
  },
  // 1284 兑换 IntStrMsg{intValue:数量,strValue:SMBZExchangeData.id}；HOT 表没有 resp 类型 → 只回空 ack
  1284: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1284, -1, uuid);
    const coin = smbzCoinId();
    const has = countItem(p, coin);
    const id = String(d?.strValue ?? '');
    const r = smbzExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 1284, -1, uuid);
      ctx.log("SMBZ EX REJECT " + p.name + " id=" + id + " reason=" + String(r.reason ?? '') + " coin=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: coin, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1284, 0, uuid);
    ctx.push(1283, smbzExchangePayload(p, countItem(p, coin)));
    ctx.log("SMBZ EX " + p.name + " id=" + id + " cost=" + r.cost + " count=" + r.count);
  },
  // 1285 活动/兑换开关 Int2Msg{it1:活动, it2:兑换}
  1285: (_d, ctx, uuid) => ctx.send(1285, smbzOpenPayload(), 0, uuid),
  // 1286 礼包列表 Accepttask{list:[{it1:SMBZGiftData.id,it2:状态}]}
  1286: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1286, -1, uuid);
    ctx.send(1286, smbzGiftPayload(p), 0, uuid);
  },
  // 1287 领免费礼包 IntMsg{it:SMBZGiftData.id} -> IntMsg{it}（付费档客户端走充值，不发这个号）
  1287: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1287, -1, uuid);
    const id = Number(d?.it ?? 0);
    const r = smbzGiftClaim(p, id);
    if (!r.ok) {
      ctx.send(1287, { it: id }, -1, uuid);
      ctx.log("SMBZ GIFT REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1287, { it: r.it }, 0, uuid);
    ctx.push(1286, smbzGiftPayload(p));
    ctx.log("SMBZ GIFT " + p.name + " id=" + id + " items=" + r.items.length);
  },
  // 1690 买活跃度 IntMsg{it:缺口} -> ZhanLingPanel（单价取 MTConstData.buyHuoYueDu 第一段）
  1704: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1704, -1, uuid);
    const r = yjClaim('mt', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1704 reject ' + String(r.reason) + ' id=' + r.id + ' str=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 1704, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1704, r.payload, 0, uuid);
    const row = yjTaskRowOf('mt', p, r.id);
    if (row) ctx.push(1703, row, 0, 0);
    ctx.log('GIFT3 1704 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // 1762 循环礼包领取 IntStrMsg{intValue:0/1, strValue:LabourDayGift3Data.id} -> IntStrMsg
  // 第 265 轮：与 1447 同模板走 yuanjing 真台账（family 'ld'，循环档 pars 带 wuYi_huodong）
  1762: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1762, -1, uuid);
    const r = yjClaim('ld', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1762 reject ' + String(r.reason) + ' id=' + r.id + ' str=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 1762, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1762, r.payload, 0, uuid);
    const row = yjTaskRowOf('ld', p, r.id);
    if (row) ctx.push(1761, row, 0, 0);
    ctx.log('GIFT3 1762 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 魔盒（MagicBox，server/src/magicbox.ts）第 91 轮：1293–1302 九号 ----
  // 1293 淬升列表 -> MoHeCuiShengInfo{list:[CuiShengItemInfo]}（客户端进界面就发，无请求体）
  1293: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1293, -1, uuid);
    ctx.send(1293, mbCuiShengPayload(p), 0, uuid);
  },
  // 1294 升级 IntStrMsg{intValue:1 升一级 / 2 一键升满, strValue:monengId} -> CuiShengItemInfo
  1294: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1294, -1, uuid);
    const id = String(d?.strValue ?? '');
    const all = Number(d?.intValue ?? 1) === 2;
    const r = mbUpgrade(p, id, all);
    if (!r.ok || !r.item) {
      // 失败也回**真值**（客户端拿回包重绘详情，回 lv=1 会让界面把已升级的魔能显示成 1 级）
      ctx.send(1294, mbCuiShengItem(p, id) ?? { monengId: id, lv: 1, status: 1, enable: 0, list: [], suitlist: [] }, -1, uuid);
      ctx.log("MAGICBOX UP REJECT " + p.name + " id=" + id + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1294, r.item, 0, uuid);
    ctx.log("MAGICBOX UP " + p.name + " id=" + id + " lv=" + String(r.lv ?? 0) + " all=" + String(all));
  },
  // 1295 激活 Id2Msg{str1:monengId, str2:套装部件 id（仅 monengType 4）} -> CuiShengItemInfo
  1295: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1295, -1, uuid);
    const id = String(d?.str1 ?? '');
    const r = mbActivate(p, id, String(d?.str2 ?? ''));
    if (!r.ok || !r.item) {
      ctx.send(1295, mbCuiShengItem(p, id) ?? { monengId: id, lv: 1, status: 1, enable: 0, list: [], suitlist: [] }, -1, uuid);
      ctx.log("MAGICBOX ACT REJECT " + p.name + " id=" + id + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1295, r.item, 0, uuid);
    ctx.log("MAGICBOX ACT " + p.name + " id=" + id + " suit=" + String(d?.str2 ?? ''));
  },
  // 1296 取方案 IntMsg{it:方案序号} -> MoHeMoNengInfo{id:使用中序号, list:该方案 4 槽, name}
  1296: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1296, -1, uuid);
    ctx.send(1296, mbSchemePayload(p, Number(d?.it ?? 0)), 0, uuid);
  },
  // 1297 属性总览 -> AttrStatisticsResp{attrs:[{attrName,attrNum}], verNum}（使用中方案 4 槽累加）
  1297: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1297, -1, uuid);
    ctx.send(1297, mbAttrsPayload(p), 0, uuid);
  },
  // 1298 切换使用方案 IntMsg{it} -> IntMsg{it}（客户端 code==0 时用回包的 it 当 useIndex）
  1298: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1298, -1, uuid);
    const page = Number(d?.it ?? 0);
    if (!mbSetUse(p, page)) {
      ctx.send(1298, { it: Number(mbFangAnPayload(p).curFangAn ?? 0) }, -1, uuid);
      ctx.log("MAGICBOX USE REJECT " + p.name + " page=" + String(page));
      return;
    }
    world.save();
    ctx.send(1298, { it: page }, 0, uuid);
    ctx.log("MAGICBOX USE " + p.name + " page=" + String(page));
  },
  // 1299 设置方案槽位 Int2StrMsg{intValue:方案, intValue2:monengType, strValue:monengId|空串清空} -> IdMsg{str}
  // 回包必须回显该槽当前值（客户端直接 setId = e.str）；失败也回显，避免界面停在非法值
  1299: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1299, -1, uuid);
    const page = Number(d?.intValue ?? 0);
    const type = Number(d?.intValue2 ?? 0);
    const r = mbSetSlot(p, page, type, String(d?.strValue ?? ''));
    if (!r.ok) {
      ctx.send(1299, { str: mbSlotOf(p, page, type) }, -1, uuid);
      ctx.log("MAGICBOX SLOT REJECT " + p.name + " page=" + String(page) + " type=" + String(type) + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1299, { str: String(r.slot ?? '') }, 0, uuid);
    ctx.log("MAGICBOX SLOT " + p.name + " page=" + String(page) + " type=" + String(type) + " id=" + String(r.slot ?? ''));
  },
  // 1301 方案改名 IntStrMsg{intValue:方案, strValue:名字} -> IntStrMsg{intValue, strValue}
  1301: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1301, -1, uuid);
    const r = mbRename(p, Number(d?.intValue ?? 0), String(d?.strValue ?? ''));
    if (!r.ok) {
      ctx.send(1301, { intValue: Number(d?.intValue ?? 0), strValue: '' }, -1, uuid);
      ctx.log("MAGICBOX RENAME REJECT " + p.name + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1301, { intValue: Number(r.page ?? 0), strValue: String(r.name ?? '') }, 0, uuid);
    ctx.log("MAGICBOX RENAME " + p.name + " page=" + String(r.page ?? 0) + " name=" + String(r.name ?? ''));
  },
  // 1302 方案列表 -> MoHeFangAnInfo{curFangAn, fangAnList:[{intValue:序号, strValue:名字}]}
  // 客户端 dealMsg_1302 直接 e.fangAnList.forEach，必须回真载荷
  1302: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1302, -1, uuid);
    ctx.send(1302, mbFangAnPayload(p), 0, uuid);
  },
  // 1304 清腐化 IdMsg{str:装备 uuid} -> 两版 msgmap 都无 resp 类型，成功只能空 ack（客户端只读 code，不读 body）。
  // 消耗取自 EquipsStageData.jinghua 列（客户端 mohe_btn_03 确认弹窗显示的就是这笔）：先校验 → 再扣费 → 再删 fuhua → 落盘 → ack。
  1304: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1304, -1, uuid);
    const id = String(d?.str ?? '');
    const r = mbClear(p, id);
    if (!r.ok) {
      ackCode(ctx, 1304, -1, uuid);
      ctx.log('MAGICBOX CLEAR REJECT ' + p.name + ' uuid=' + id + ' reason=' + String(r.msg ?? ''));
      return;
    }
    world.save();
    ackCode(ctx, 1304, 0, uuid);
    ctx.log('MAGICBOX CLEAR ' + p.name + ' uuid=' + id + ' cost=' + String(r.cost?.tempId ?? 'none') + 'x' + String(r.cost?.count ?? 0));
  },
  // ---- 第 189 轮 Batch-B3c：符文 991 选职业 / 992 福利列表 / 997 福利领取（配套）----
  // 991 两表都没有 resp 类型 ⇒ 只能 ackCode；992 只有 HOT 有 resp ⇒ isHot 门；997 两表都没有 req/resp，
  // 请求体靠 index.ts 的 raw wire 解析（与 C2S_89 同一段，field1 string）。
  991: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 991, -1, uuid);
    const r = dspChooseVocation(p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('Fuwen 991 reject ' + String(r.code) + ' pool=' + String(r.prizeId ?? '') + ' job=' + String(r.job ?? '') + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 991, r.code, uuid);
    }
    world.save();
    ackCode(ctx, 991, 0, uuid);
    ctx.log('Fuwen 991 ' + p.name + ' pool=' + r.prizeId + ' job=' + r.job + ' assembly=' + (r.assembly ?? []).join(';'));
  },
  992: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 992, -1, uuid);
    ctx.send(992, dspFuliPayload(p), 0, uuid);
    ctx.log('Fuwen 992 ' + p.name + ' total=' + String(p.fuwen?.total ?? 0));
  },
  // 997 领取：请求体只有 field1 string = FuWenFuliData.id；成功 ack，失败 ackCode 带码。
  997: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 997, -1, uuid);
    const id = takeLastRawIds()[0] ?? '';  // 共享状态：index 的 lastRawIds 由帧解析器维护，只能经 deps 取

    if (!id) return ackCode(ctx, 997, -1, uuid);
    const r = dspFuliClaim(p, id);
    if (!r.ok) {
      ctx.log('Fuwen 997 reject ' + String(r.code) + ' id=' + id + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 997, r.code, uuid);
    }
    for (const a of r.awards) addItemToBag(ctx, a.tempId, a.count);
    world.save();
    ctx.ack(997, uuid);
    ctx.log('Fuwen 997 ' + p.name + ' id=' + id + ' -> ' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
  },
  // ---- 社交：好友（client-hot/SocialManager.ts）；第 223 轮起只存真实玩家 id ----
  // 377 好友列表 HaoYouListResp{blacklist,friendlist,LianxiRen}
  163: (d, ctx, uuid) => ctx.send(163, auctionPage(ctx, d), 0, uuid),
  171: (d, ctx, uuid) => ctx.send(171, auctionPage(ctx, d), 0, uuid),
  166: (d, ctx, uuid) => ctx.send(166, auctionMine(ctx), 0, uuid),
  // 169 成交记录：r349 Batch 11C——读本人 auctionRecords（162 成交时给买卖双方各写一条，最近 50 条）。
  // BSRecords.id 是物品 tempId（客户端 AuctionRecordInfoItem getCfgById(this.id)），pmDate 毫秒。
  169: (d, ctx, uuid) => {
    const p = ctx.player;
    const records = (p?.auctionRecords ?? []).slice().reverse();
    ctx.send(169, { recordsList: records }, 0, uuid);
    ctx.log(`AUCTION RECORDS n=${records.length}`);
  },
  170: (d, ctx, uuid) => ctx.send(170, { moneyPrice: 1000, goldPrice: 100, GSdate: 0 }, 0, uuid),
  164: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    // AuctionShelvesReq：itemX/itemY 是背包格子坐标，itemName 是名字（客户端填的）
    const x = Number(d?.itemX ?? 0);
    const y = Number(d?.itemY ?? 0);
    const uuidStr = String(d?.id ?? '');
    const rec = p.items.find((it) => it.uuid === uuidStr)
      ?? p.items.find((it) => (it.bag ?? 0) === x && (it.slot ?? 0) === y);
    if (!rec) return ctx.send(20, { errorNum: -1, param: ['物品不存在'] }, 0, uuid);
    // BG-001 同类 (batch27b)：count/ykPrice 直进挂牌存档，旧口径 Math.max(1,Number(...)) 非数字时得 NaN
    // 并经 rec.count-=NaN 落盘 null，与 C2S_6 同形。必须有限正整数才接受，非法拒绝且不扣不建挂牌。
    const countRaw = Number(d?.count ?? 1);
    const priceRaw = Number(d?.ykPrice ?? 1);
    if (!Number.isInteger(countRaw) || countRaw <= 0 || !Number.isInteger(priceRaw) || priceRaw <= 0) {
      ctx.log(`AUCTION SHELF REJECT bad count=${String(d?.count)} price=${String(d?.ykPrice)}`);
      return ctx.send(20, { errorNum: -1, param: ['参数非法'] }, 0, uuid);
    }
    const count = Math.min(countRaw, rec.count);
    if (!Number.isInteger(count) || count <= 0) {
      return ctx.send(20, { errorNum: -1, param: ['物品不存在'] }, 0, uuid);
    }
    const price = priceRaw;
    const listing: Listing = {
      id: `au-${p.id}-${Date.now().toString(36)}`,
      sellerId: p.id,
      tempId: rec.tempId,
      count,
      price,
      currency: Number(d?.type ?? 0) === 1 ? 1 : 0,
      date: Date.now(),
    };
    rec.count -= count;
    const bag = rec.bag ?? 0;
    const slot = rec.slot ?? 0;
    const delList = rec.count <= 0 ? [{ tempId: rec.tempId, uuid: rec.uuid, count: 0, currIndexX: bag, currIndexY: slot }] : [];
    const uptList = rec.count > 0 ? [{ tempId: rec.tempId, uuid: rec.uuid, count: rec.count, currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot }] : [];
    if (rec.count <= 0) p.items = p.items.filter((it) => it.uuid !== rec.uuid);
    auctionAll().push(listing);
    p.auctions = [...(p.auctions ?? []), listing.id];
    world.save();
    if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
    pushCardItemCount(ctx, p, rec.tempId);
    ctx.log(`AUCTION SHELF ${rec.tempId} x${count} price=${price} currency=${listing.currency}`);
    ctx.send(164, auctionMine(ctx), 0, uuid);
    broadcastAuction(ctx);
  },
  161: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const list = auctionAll();
    const idx = list.findIndex((l) => l.id === id);
    // r349 Batch 11C P0：越权下架修复——只允许挂牌者本人下架（mp5 s7 ⑧ broken：
    // 任何连接发 161 都能把别人的挂牌拿走）。非本人回 S2C_20 错误（与 162 售罄同形），
    // 不回 161 成功帧（客户端「我的出售」页只该被本人操作刷新）。
    if (p && idx >= 0 && list[idx].sellerId !== p.id) {
      ctx.log(`AUCTION DOWN DENY ${id} by ${p.name} (seller=${list[idx].sellerId})`);
      return ctx.send(20, { errorNum: -1, param: ['只能下架自己挂牌的商品'] }, 0, uuid);
    }
    if (p && idx >= 0) {
      const l = list[idx];
      list.splice(idx, 1);
      p.auctions = (p.auctions ?? []).filter((x) => x !== id);
      addItemToBag(ctx, l.tempId, l.count);
      world.save();
      ctx.log(`AUCTION DOWN ${l.tempId} x${l.count}`);
      // 只在状态真的变了才扇出：无效下架（id 不存在）不应误推给其他连接
      broadcastAuction(ctx);
    }
    ctx.send(161, auctionMine(ctx), 0, uuid);
  },
  // ---- 493 礼包列表 GiftList（LiBaoView）：it=type(tabIndex+1)，回该 type 全部礼包 + 已购次数 + 刷新倒计时 ----
  // 第 20Q 轮：旧实现恒回 {list:[],str:tabIndex} ⇒ 客户端 getGiftByType 拿到空 serverData 只按本地表兜底，
  // 「已领/剩余次数」永远错、免费档点 500 后没反应（v01 04:40 C2S_493 回字节 4）。
  493: (d, ctx, uuid) => ctx.send(493, giftListPayload(ctx.player, d?.it), 0, uuid),
  // 500 礼包领取/免费档（LiBaoView.renderGiftListItem：price==0 时 sendMsg(C2S_500,{str:id})）。
  // 第 20Q 轮：该号原本注册在 combat_scene 的通用回声 handler（只把 str 原样回，零发奖）⇒ 客户端弹了
  // 奖励面板但钱包/背包一件不动。现改由本模块按 GiftData 真发 itemId/gold 并记 p.giftBought。
  500: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 500, -1, uuid);
    const r = giftClaim(p, id);
    if (!r.ok) {
      ctx.log('LIBAO 500 reject id=' + (id || '-') + ' why=' + (r.reason ?? '-'));
      return ackCode(ctx, 500, -1, uuid);
    }
    for (const [tid, n] of r.items) grantSignItems(ctx, p, { items: [[tid, n]] });
    world.save();
    ctx.send(500, { str: id }, 0, uuid);
    ctx.log('LIBAO 500 claim id=' + id + ' n=' + r.bought + ' items=' + r.items.map(([t, n]) => t + 'x' + n).join(','));
  },
  // 321 副本 Boss 面板：客户端要读 bossInfo[0].tId，空数组会抛 TypeError
  // ([PAT]dispatch 321 Cannot read properties of undefined (reading 'tId'))。
  // 现已由 C2S_321 handler（本文件 :707）用 ctx.monsters 活怪或 SPAWNS[mapId] 临时造
  // bossInfo 下发，不再走通用兜底空包跳过；M2 拟合刷怪表已覆盖全部副本图。
  // ---- 494 尊享特权 ZunxiangInfo / 424 每日任务面板 / 426 战令面板 / 652 轮值活动 ----
  494: (d, ctx, uuid) => {
    // list[].intValue 必须是 zunXiangData 配置里真实存在的 id（客户端 VipManager.getCountByTypeName
    // 会拿它去 getData(zunXiangData, id)，查不到就 undefined.addDjCount 崩），intValue2 = 状态（0 未激活）
    // 第 20Q 轮：只下发已拥有档 + 本期领没领（0 可领 / 1 已领）。客户端 refrehBtnStatus 只遍历 list，
    // 未下发档的 statu 保持 -1 → 显示价格按钮；这与官服 811 对未购号的空 list 同形。
    ctx.send(494, zxOwnedPayload(ctx.player), 0, uuid);
  },
  // ---- 第 161 轮：主界面初始化握手族 338 / 1051 / 1052 / 1053 / 1054 / 1145 / 1428 / 1833 ----
  // MainUI.start() / MainDaTing.start() 每次进主城都会连发这 8 个号；旧表 proto/msgmap.json 里整段缺失，
  // 因此一律 isHot() 分流为空 ack（否则旧表 encode 会打 no response type）。
  1054: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1054, -1, uuid);
    const tempId = String(d?.strValue ?? '');
    const chk = hcCheck(p, tempId, d?.intValue);
    if (!chk.ok) {
      ctx.log('HECHENG 1054 reject id=' + tempId + ' want=' + String(d?.intValue ?? -1) + ' reason=' + chk.reason);
      return ackCode(ctx, 1054, -1, uuid);
    }
    const row = chk.row;
    const n = chk.count;
    // 扣前快照（uuid -> 数量/槽位/背包），扣完只发变化项
    const snap = new Map<string, Map<string, { count: number; bag: number; slot: number }>>();
    for (const tid of hcCostIds(row)) {
      if (hcCurrencyField(tid)) continue;
      const m = new Map<string, { count: number; bag: number; slot: number }>();
      for (const it of p.items) {
        if (it.tempId !== tid) continue;
        m.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
      }
      snap.set(tid, m);
    }
    const money0 = Number(p.money ?? 0);
    const gold0 = Number(p.gold ?? 0);
    if (!hcSpend(p, row, n)) {
      ctx.log('HECHENG 1054 reject id=' + tempId + ' reason=spend-race');
      return ackCode(ctx, 1054, -1, uuid);
    }
    // 1) 货币：10001/10002 -> money，10003/10004 -> gold（与 grantFwItem / mhClaimPre 同口径）
    const attrs: Array<{ key: number; value: string }> = [];
    if (Number(p.money ?? 0) !== money0) attrs.push({ key: 10001, value: String(p.money ?? 0) }, { key: 10002, value: String(p.money ?? 0) });
    if (Number(p.gold ?? 0) !== gold0) attrs.push({ key: 10003, value: String(p.gold ?? 0) }, { key: 10004, value: String(p.gold ?? 0) });
    if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
    // 2) 材料扣减：整摞消失进 delList、数量变化进 uptList（与 springPushBag0Spend 同口径）
    const delList: Array<Record<string, unknown>> = [];
    const uptList: Array<Record<string, unknown>> = [];
    const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
    for (const [tid, m] of snap) {
      for (const [u, s] of m) {
        const c = alive.get(u);
        if (c === undefined) delList.push({ uuid: u, tempId: tid, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
        else if (c !== s.count) uptList.push({ uuid: u, tempId: tid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
      }
    }
    if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
    // 3) 产物：I 前缀走 0 号包，pushBag0 自带 S2C_10 增量与 S2C_33 获得提示
    addItemToBag(ctx, tempId, n);
    world.save();
    ackCode(ctx, 1054, 0, uuid);
    ctx.log('HECHENG 1054 ok id=' + tempId + ' count=' + n + ' max=' + hcMaxCount(p, row) + ' ceiling=' + row.ceiling
      + ' needLv=' + row.needLv + ' cost=' + row.cost.map((c) => c.tempId + 'x' + c.count * n).join(','));
  },
  // 477 首充回调：两侧都无 resp 类型 ⇒ 只能 ackCode；奖励来自客户端本地 GiftData 预览，
  // 第 226 轮：477 按 GiftData 真发首充奖励（P7 解禁）。请求 IntStrMsg{intValue=槽位 0..2, strValue=GiftData.id}；
  // 两表 477 都没有 resp 类型（proto/msgmap.json resp=-）⇒ 成功只 ackCode(477,0)（与真实服务端同形），
  // 槽位迁移改由 S2C_478 推送，物品由 S2C_10 下发，客户端 showRewardPanel 为空时会自行回落。
  477: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 477, -1, uuid);
    const giftId = Number(d?.strValue ?? 0);
    const slot = Number(d?.intValue ?? -1);
    const r = rcClaimSlot({ state: p.recharge }, { giftId, slot, tbc: false });
    if (!r.ok) { ctx.log('RECHARGE 477 reject ' + String(r.reason) + ' gift=' + giftId + ' slot=' + slot); return ackCode(ctx, 477, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ackCode(ctx, 477, 0, uuid);
    const push = apShouChongSlotPush(giftId, slot, 2, false);
    if (push.ok) ctx.send(478, push.payload, 0, 0);
    // 20S：rcClaimSlot 会把「下一槽」从 0 置 1（逐级解锁），但旧实现只推本槽 ⇒ 按钮一直是灰的，
    // 只有重登被 S2C_4 的登录台账纠正。这里把解锁后的下一槽同帧补推。
    const slotsAfter = rcSlotsOf(rcStateOf(p.recharge), giftId, false);
    const nxt = slot + 1;
    if (nxt >= 0 && nxt < slotsAfter.length) {
      const pn = apShouChongSlotPush(giftId, nxt, slotsAfter[nxt], false);
      if (pn.ok) ctx.send(478, pn.payload, 0, 0);
    }
    ctx.log('RECHARGE 477 claim gift=' + giftId + ' slot=' + slot + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 189 轮 Batch-B3c：1132 创角邀请码校验（IdMsg{str} → 无 resp，只能 ackCode）----
  // 发生在创角页，ctx.player 基本恒为 null；真正的绑定落在 2: 创建角色的 yqm 字段。
  1132: (d, ctx, uuid) => {
    const code = String((d as { str?: unknown })?.str ?? '').trim().toUpperCase();
    if (!dspInviteCodeValid(code)) return ackCode(ctx, 1132, -4, uuid);
    const p = ctx.player;
    if (p && code === dspInviteCode(p)) return ackCode(ctx, 1132, 10600, uuid);
    if (!dspResolveCode(world.allPlayers(), code)) return ackCode(ctx, 1132, 10600, uuid);
    ackCode(ctx, 1132, 0, uuid);
    ctx.log('Invite 1132 validate ok code=' + code);
  },
  // C2S_151 邮件列表：{it: mailType} -> S2C_151 YJListInfo
  102: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const def = getBox(id);
    if (!def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.boxes = p.boxes ?? {};
    const left = (p.boxes[id] ?? 0) - 1;
    if (left < 0) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.boxes[id] = left;
    const rewards = rollBox(def);
    // 入包：按 tempId 堆叠，装备（F/E 前缀）单独占格
    const addList: any[] = [];
    for (const r of rewards) {
      const isEquip = /^[EF]/.test(r.tempId);
      const exist = isEquip ? undefined : p.items.find((x) => x.tempId === r.tempId && (x.bag ?? 0) === 0);
      if (exist) {
        exist.count += r.count;
        addList.push({ tempId: r.tempId, uuid: exist.uuid, count: exist.count, currIndexX: 0, currIndexY: exist.slot ?? 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
      } else {
        const slot = firstFreeSlot(p.items, 0);
        const it = { uuid: `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, tempId: r.tempId, count: r.count, bag: 0, slot };
        fgEnsureInitialForge(it as never);
        p.items.push(it);
        const itForge = it as { forgeAttr?: unknown[]; forgeScore?: number[] };
        addList.push({ tempId: r.tempId, uuid: it.uuid, count: r.count, currIndexX: 0, currIndexY: slot, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [], ...(itForge.forgeAttr?.length ? { forgeAttr: itForge.forgeAttr } : {}), ...(itForge.forgeScore?.length ? { forgeScore: itForge.forgeScore } : {}) });
      }
    }
    world.save();
    ctx.log(`BOX OPEN ${id} ${def.name} -> ${rewards.map((r) => `${r.tempId}x${r.count}`).join(',')} left=${left}`);
    ctx.send(102, { id, count: left, boxRewards: rewards.map((r) => ({ key: r.tempId, value: r.count })) }, 0, uuid);
    ctx.send(10, { addList, delList: [], uptList: [], operate: 1 }, 0, 0);
    // r377 Batch 19K：宝箱可能开出藏品道具（mainType===13），入包后补推 S2C_84 状态，
    // 否则开箱拿到的藏品永远停在 status=0、客户端激活钮不出现（19H 根因同型）。
    const cardIds = new Set<string>();
    for (const r of rewards) {
      const tid = String(r.tempId ?? '');
      if (tid && !cardIds.has(tid)) { cardIds.add(tid); pushCardItemCount(ctx, p, tid); }
    }
    if (left === 0) ctx.send(102, { id, count: 0, boxRewards: [] }, 0, uuid);
  },
  // C2S_221（空包）：商店限购刷新 -> S2C_221 SCInfoList.limitlist（key 是 shopId）
  221: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const limitlist = allShop().map((r) => {
      const bought = readShopBought(p.shopBought![r.shopId], now);
      return {
        itemId: r.shopId,
        count: r.personLimit < 0 ? -1 : Math.max(0, r.personLimit - bought.day),
        // counter/type 对应客户端 serverLimitCount/lifeCount：ShopDlg 里三者有一个为 0 就显示「已售罄」
        counter: -1,
        type: r.lifeLimit < 0 ? -1 : Math.max(0, r.lifeLimit - bought.life),
        countweek: r.weekLimit < 0 ? -1 : Math.max(0, r.weekLimit - bought.week),
        openStatus: 0,
      };
    });
    ctx.send(221, { itemlist: [], limitlist }, 0, uuid);
  },
  // C2S_226 Int2Msg{it1:Maintype, it2:subtype}：神秘商店列表 -> S2C_226 SMshopInfo
  226: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const main = Number(d?.it1 ?? 1);
    const sub = Number(d?.it2 ?? 1);
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const rows = allSmShop().filter((r) => r.mainType === main && r.subType === sub);
    let rest = 0;
    let total = 0;
    const limitlist = rows.map((r) => {
      const b = readShopBought(p.shopBought![r.shopId], now);
      const bought = r.weekLimit >= 0 ? b.week : b.day;
      const lim = r.weekLimit >= 0 ? r.weekLimit : r.personLimit;
      const left = lim < 0 ? r.maxBuyCount : Math.max(0, lim - bought);
      rest += left;
      total += lim < 0 ? r.maxBuyCount : lim;
      return { itemId: r.shopId, count: left, counter: r.maxBuyCount, type: -1, countweek: left, openStatus: 0 };
    });
    ctx.log(`SM LIST ${main}/${sub} rows=${rows.length} rest=${rest}/${total}`);
    ctx.send(226, { buyCount: rest, buyCount2: total, limitlist }, 0, uuid);
  },
  // C2S_227 SImap{key:shopId, value:1}：神秘商店购买 -> S2C_227 Int4StrMsg
  227: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const shopId = String(d?.key ?? '');
    const count = Math.max(1, Number(d?.value ?? 1) || 1);
    const row = getSmShop(shopId);
    if (!row) {
      ctx.log(`SM BUY unknown shopId=${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const cur = readShopBought(p.shopBought[shopId], now);
    const bought = row.weekLimit >= 0 ? cur.week : cur.day;
    const lim = row.weekLimit >= 0 ? row.weekLimit : row.personLimit;
    if (lim >= 0 && bought + count > lim) {
      ctx.log(`SM LIMIT ${shopId} bought=${bought} lim=${lim}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const total = row.price * count;
    const pushRefresh = shopSpend(ctx, p, row.moneyType, total, 'SM');
    if (!pushRefresh) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const next = recordShopBought(cur, count, now);
    p.shopBought[shopId] = next;
    if (!isVirtualItem(row.itemShowId)) addItemToBag(ctx, row.itemShowId, row.itemCount * count);
    world.save();
    ctx.log(`SM BUY ${shopId} ${row.itemName} x${count} cost=${total} (moneyType=${row.moneyType})`);
    // 第 19Z 轮：货币推送移到应答帧之后（见 tools/check-answer-uuid.mjs R3）。
    const after = row.weekLimit >= 0 ? next.week : next.day;
    ctx.send(227, {
      strValue: shopId,
      intValue: lim < 0 ? row.maxBuyCount : Math.max(0, lim - after),
      intValue2: row.maxBuyCount,
      intValue3: -1,
      intValue4: 0,
    }, 0, uuid);
    // 第 19Z 轮：钱包刷新放在应答帧之后（同 handler 内，仍属于本次购买）。
    pushRefresh();
  },
  // 第 155 轮：职业基金 CareerStationOrder 931/932（HOT-only，old 表 -/- 空 ack）
  931: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const type = Number(d?.it ?? 0);
    const info = cfInfoPayload(p, type);
    ctx.send(931, { ...(blankResp(931) ?? {}), ...info }, 0, uuid);
    ctx.log(`CAREER FUND INFO type=${type} status=${info.status} rows=${info.list.length}`);
  },
  932: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const type = Number(d?.it1 ?? 0);
    const rowRaw = d?.it2;
    const tier = Number(d?.it3 ?? 0) === 1 ? 1 : 0;
    const res = cfClaim(p, type, rowRaw, tier);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (res.items.length) grantSignItems(ctx, p, { items: res.items });
    world.save();
    ctx.send(932, { id: res.tier, type, strs: res.cfgIds }, 0, uuid);
    if (res.items.length) {
      const merged = new Map<string, number>();
      for (const [tid, n] of res.items) merged.set(tid, (merged.get(tid) ?? 0) + n);
      ctx.send(32, { items: [...merged.entries()].map(([tempId, count]) => ({ tempId, count })) }, 0, 0);
    }
    ctx.log(`CAREER FUND CLAIM type=${type} tier=${tier} ids=[${res.cfgIds.join(',')}] items=${res.items.map(([t, n]) => t + 'x' + n).join(',')}`);
    pushRedPoint(ctx);
  },
  // 第 155 轮：累充 LeiChong 1091/1092/1093（HOT-only，old 表 -/- 空 ack）
  1091: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    ctx.send(1091, lcInfoPayload(p), 0, uuid);
    ctx.log('LEICHONG INFO ' + p.name);
  },
  1092: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const day = Number(d?.it ?? 0);
    const res = lcClaimDay(p, day);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = parseLcAwards(res.awards);
    if (items.length > 0) grantSignItems(ctx, p, { items });
    world.save();
    ctx.send(1092, { it: day }, 0, uuid);
    ctx.send(1091, lcInfoPayload(p), 0, 0);
    ctx.log('LEICHONG CLAIM DAY ' + p.name + ' day=' + day);
  },
  1093: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const it = Number(d?.it ?? 0);
    const res = lcClaimSum(p, it);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = parseLcAwards(res.awards);
    if (items.length > 0) grantSignItems(ctx, p, { items });
    world.save();
    ctx.send(1093, { it }, 0, uuid);
    ctx.send(1091, lcInfoPayload(p), 0, 0);
    ctx.log('LEICHONG CLAIM SUM ' + p.name + ' it=' + it);
  },
  223: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const limitlist = allSwShop().map((r) => {
      const bought = readShopBought(p.shopBought![r.shopId], now);
      return {
        itemId: r.shopId,
        count: r.personLimit < 0 ? -1 : Math.max(0, r.personLimit - bought.day),
        counter: r.maxBuyCount > 0 ? r.maxBuyCount : -1,
        type: r.lifeLimit < 0 ? -1 : Math.max(0, r.lifeLimit - bought.life),
        countweek: -1,
        openStatus: 0,
      };
    });
    ctx.send(223, { itemlist: [], limitlist }, 0, uuid);
  },
  // C2S_224 SImap{key:count, value:shopId}：声望商店购买 -> S2C_224 Int3StrMsg
  224: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // `SImap{string key=1; int32 value=2}`：官方客户端 `ShengWangShopManager.quickBuy`
    // 写的是 `{key:count, value:shopId}`，可 shopId 是字符串、value 是 int32 → **编码后变 0**。
    // 所以这里两种顺序都认：value 能当 shopId 就用 value，否则把 key 当 shopId。
    let shopId = String(d?.value ?? '');
    let count = Math.max(1, Number(d?.key ?? 1) || 1);
    if (!getSwShop(shopId) && getSwShop(String(d?.key ?? ''))) {
      shopId = String(d?.key ?? '');
      count = Math.max(1, Number(d?.value ?? 1) || 1);
    }
    const row = getSwShop(shopId);
    if (!row) {
      ctx.log(`SW BUY unknown shopId=${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const bought = readShopBought(p.shopBought[shopId], now);
    if (row.personLimit >= 0 && bought.day + count > row.personLimit) {
      ctx.log(`SW LIMIT ${shopId} bought=${bought.day} day=${row.personLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (row.lifeLimit >= 0 && bought.life + count > row.lifeLimit) {
      ctx.log(`SW LIMIT ${shopId} bought=${bought.life} life=${row.lifeLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const purse = purseOf(row.moneyType);
    if (!purse) {
      ctx.log(`SW UNSUPPORTED moneyType=${row.moneyType} ${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const total = row.price * count;
    if ((p[purse] ?? 0) < total) {
      ctx.log(`SW NO MONEY ${purse}=${p[purse]} need=${total}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p[purse] -= total;
    const after = recordShopBought(bought, count, now);
    p.shopBought[shopId] = after;
    if (!isVirtualItem(row.itemId)) addItemToBag(ctx, row.itemId, row.itemCount * count);
    world.save();
    ctx.log(`SW BUY ${shopId} ${row.itemName} x${count} cost=${total}${purse}`);
    ctx.send(224, {
      strValue: shopId,
      intValue: row.personLimit < 0 ? -1 : Math.max(0, row.personLimit - after.day),
      intValue2: row.maxBuyCount > 0 ? row.maxBuyCount : -1,
      intValue3: row.lifeLimit < 0 ? -1 : Math.max(0, row.lifeLimit - after.life),
    }, 0, uuid);
    pushWalletAll(ctx, p);
  },
  // C2S_222 SImap{key:count, value:shopId}：购买 -> S2C_222 Int4StrMsg + S2C_10/S2C_11
  222: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // SImap{string key=1; int32 value=2}：客户端把 shopId 放在 key、购买数量放在 value
    const shopId = String(d?.key ?? '');
    const count = Math.max(1, Number(d?.value ?? 1) || 1);
    const row = getShop(shopId);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.shopBought = p.shopBought ?? {};
    const now = Date.now();
    const bought = readShopBought(p.shopBought[shopId], now);
    if (row.personLimit >= 0 && bought.day + count > row.personLimit) {
      ctx.log(`SHOP LIMIT ${shopId} day=${bought.day} lim=${row.personLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (row.weekLimit >= 0 && bought.week + count > row.weekLimit) {
      ctx.log(`SHOP LIMIT ${shopId} week=${bought.week} lim=${row.weekLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (row.lifeLimit >= 0 && bought.life + count > row.lifeLimit) {
      ctx.log(`SHOP LIMIT ${shopId} life=${bought.life} lim=${row.lifeLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const unit = row.price;
    const total = unit * count;
    const pushRefresh = shopSpend(ctx, p, row.moneyType, total, 'SHOP');
    if (!pushRefresh) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const after = recordShopBought(bought, count, now);
    p.shopBought[shopId] = after;
    const got = isVirtualItem(row.itemId) ? false : addItemToBag(ctx, row.itemId, row.itemCount * count);
    if (!got) ctx.log(`SHOP virtual item ${row.itemId} (${row.itemName}) x${row.itemCount * count} — 未入包`);
    // 第 290 轮：每日任务 F_ShopItem（TH006，1 次商店购买）推进。
    dailyPush(ctx, 'shop');
    world.save();
    ctx.log(`SHOP BUY ${shopId} ${row.itemName} x${count} cost=${total} moneyType=${row.moneyType}`);
    const leftDay = row.personLimit < 0 ? -1 : Math.max(0, row.personLimit - after.day);
    const leftWeek = row.weekLimit < 0 ? -1 : Math.max(0, row.weekLimit - after.week);
    const leftLife = row.lifeLimit < 0 ? -1 : Math.max(0, row.lifeLimit - after.life);
    ctx.send(222, {
      strValue: shopId,
      intValue: leftDay,
      intValue2: -1,
      intValue3: leftLife,
      intValue4: leftWeek,
    }, 0, uuid);
    pushRefresh();
  },
  // ---- 第 189 轮 Batch-B4：1361 转职确认（费用客户端本地判，服务端只记账） ----
  1361: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1361, -1, uuid);
    const r = b4RaceChange(d?.it, p.b4Ledger ?? null);
    if (!r.ok) return ackCode(ctx, 1361, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1361, r.payload, 0, uuid);
    ctx.log('B4 1361 race change it=' + String(d?.it ?? '-'));
  },
  // ---- 第 189 轮 Batch-B4：1365 QQ 大厅页签（只回显，客户端只看 code 后拉 1364） ----
  1365: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1365, -1, uuid);
    const r = b4PlatQqDaTing(d);
    if (!r.ok) return ackCode(ctx, 1365, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1365, r.payload, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1367 QQ 玩卡领取 ----
  1367: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1367, -1, uuid);
    const r = b4PlatQqWanKa(d);
    if (!r.ok) return ackCode(ctx, 1367, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1367, r.payload, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1369 大厅三段领取（成功必须回 it=2，客户端 2=已领/按钮禁用） ----
  1369: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1369, -1, uuid);
    const r = b4SanDuanClaim(d, !!(p.b4Ledger && p.b4Ledger['1369|claim']));
    if (!r.ok) return ackCode(ctx, 1369, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1369, r.payload, 0, uuid);
    ctx.log('B4 1369 sanduan claim it=' + r.payload.it);
  },
  // ---- 第 189 轮 Batch-B4：1415 魔塔预伤害退出（降级：无 1412 生产者，只清标记） ----
  1415: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1415, -1, uuid);
    const r = b4MotaPreHurtQuit(p.preHurt);
    b4Commit(ctx, p, r);
    world.save();
    ackCode(ctx, 1415, 0, uuid);
    ctx.log('B4 1415 mota quit map=' + String(d?.str ?? '-') + ' cleared=' + (r.flags?.cleared ? 1 : 0));
  },
  // ---- 第 264 轮：1447 十一活动源晶累充礼包领取（条件判定真做，见 server/src/yuanjing.ts） ----
  // 客户端 sendMsg(C2S_1447, {intValue: whetherCirculate?1:0, strValue: id}) 无回调 ⇒ 成功后必须推 1446 单行，
  // 否则面板进度/红点不刷新（ElevenGiftDlg 只在 Msg_1446 / Msg_1448 里更新）。
  1447: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1447, -1, uuid);
    const r = yjClaim('eve', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1447 reject ' + String(r.reason) + ' id=' + r.id + ' total=' + String(rcStateOf(p.recharge).total));
      return ackCode(ctx, 1447, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1447, r.payload, 0, uuid);
    const row = yjTaskRowOf('eve', p, r.id);
    if (row) ctx.push(1446, row, 0, 0);
    ctx.log('GIFT3 1447 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 189 轮 Batch-B4：1611 TBC 首充（msgmap 无 resp，只能 ack） ----
  // 第 226 轮：1611 按 GiftData type=38 真发 TBC 首充奖励（与 477 同构，只是表分支不同）。
  1611: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1611, -1, uuid);
    const giftId = Number(d?.strValue ?? 0);
    const slot = Number(d?.intValue ?? -1);
    const r = rcClaimSlot({ state: p.recharge }, { giftId, slot, tbc: true });
    if (!r.ok) { ctx.log('RECHARGE 1611 reject ' + String(r.reason) + ' gift=' + giftId + ' slot=' + slot); return ackCode(ctx, 1611, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ackCode(ctx, 1611, 0, uuid);
    const push = apShouChongSlotPush(giftId, slot, 2, true);
    if (push.ok) ctx.send(1612, push.payload, 0, 0);
    // 20S：与 477 同修 —— 领取后补推被解锁的下一槽（否则 TBC 首充按钮一直灰到重登）。
    const slotsAfter = rcSlotsOf(rcStateOf(p.recharge), giftId, true);
    const nxt = slot + 1;
    if (nxt >= 0 && nxt < slotsAfter.length) {
      const pn = apShouChongSlotPush(giftId, nxt, slotsAfter[nxt], true);
      if (pn.ok) ctx.send(1612, pn.payload, 0, 0);
    }
    ctx.log('RECHARGE 1611 claim gift=' + giftId + ' slot=' + slot + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 189 轮 Batch-B4：2032 地晶商店购买（DiJingShopData 36 行真表） ----
  2032: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2032, -1, uuid);
    const shopId = String(d?.key ?? '');
    const bought: Record<string, number> = {};
    bought[shopId] = (p.b4Ledger && p.b4Ledger['dijingshop|' + shopId]) || 0;
    const r = b4DiJingBuy(d, { items: p.items, money: p.money, gold: p.gold, wallets: p.wallets }, bought);
    if (!r.ok) return ackCode(ctx, 2032, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(2032, r.payload, 0, uuid);
    ctx.log('B4 2032 dijing shop=' + shopId + ' n=' + String(r.payload.intValue));
  },
  474: (d, ctx, uuid) => {
    if (!d) return ackCode(ctx, 474, -1, uuid);
    const p = ctx.player;
    // ── 第 20M 轮：付费入口「点一下就发货」（用户 2026-12-08 拍板） ──
    // 客户端每个「￥价格」按钮的唯一出口是 RechargeManager.sendRechargeById →
    // sendRechargeMsg → C2S_474 Int3Str3Msg{intValue=RechargeData.id, intValue2=GiftData.id}
    // （client-js/RechargeManager.ts: 单行 bundle 的 sendRecharge / sendRechargeMsg 两个静态方法）。
    // 官服在这一帧之后向支付平台下单、等平台回调核销再推 475；本服没有支付平台 ⇒ 收到即结算。
    // 回执帧形逐字照官服拒绝分支（captures/traffic-1795067545722.jsonl：msgId=474 s2c code=-1 hex=""）：
    // 客户端 NetClient.onDealMessage 对 code<0 + 空载荷既不弹错误（a.length>0 才解 S2C_20），
    // RechargeManager 的回调 `if(0==i&&r)` 也不成立 ⇒ 绝不进 cc.sys.isNative 的 C.pay 支付 SDK。
    // 发货与 UI 刷新全部由随后的推送帧完成（475 → RECHARGE_SUCCESS 98 个弹窗消费点、601/602 限时礼包下架）。
    if (p) {
      const rechargeId = Number(d.intValue ?? 0);
      const giftId = Number(d.intValue2 ?? 0);
      const now = Date.now();
      const passId = zlPassRechargeId();
      const isPass = passId > 0 && rechargeId === passId;
      // batch60：活跃度战令进阶礼包一次性限购（旧实现无闸门 ⇒ 128 元连买 3 次仍可买、passBought 恒 false）。
      if (isPass && payPassState(p, rechargeId, now) === 'bought') {
        ctx.log('20M 474 pass-already-bought recharge=' + rechargeId);
        return ackCode(ctx, 474, -1, uuid);
      }
      const free = rcFreeBuy({ playerId: String(p.id), state: p.recharge, giftBoughtOf: (gid) => paidGiftBoughtOf(p, gid, now) }, { rechargeId, giftId }, now);
      if (free.ok) {
        if (!free.applied) {
          ctx.log('20M 474 dup ' + String(free.reason) + ' ' + free.orderId + ' gift=' + giftId);
          return ackCode(ctx, 474, -1, uuid);
        }
        b4Commit(ctx, p, free as B4Result);
        rcWalletCommit(ctx, p, free.wallet);
        paidGiftAfterBuy(p, giftId, now);
        // batch60：购买进阶礼包成功 → 解锁付费轨并推 426；付费礼包 → 推对应礼包列刷新计数。
        if (isPass && zlMarkPassBought(p, now)) {
          ctx.send(426, zlPanel(p, now), 0, 0);
          ctx.log('ZHANLING pass-unlocked recharge=' + rechargeId);
        }
        pushGiftRefresh(ctx, p, giftId, now);
        // 20S：giftId=0（钻石页）也走这条，475 依旧不发（见 wallet.ts 注释），反馈靠 S2C_32。
        rcPushRechargeOkFree(ctx, p, giftId, rechargeId);
        rcPushGain32(ctx, free);
        pushSpentItems(ctx, p, free);
        // 第 20Q 轮：充值表 magic=zunXiangBuy（4001/4002/4003/4115，magicPars=档位 id）结算成功后
        // 才激活尊享档；「立刻获得 300」由 RechargeData.gold 在 rcFreeBuy 时已进钱包，不重复发。
        {
          const rcRow = rcRechargeRow(rechargeId);
          if (rcRow && rcRow.magic === 'zunXiangBuy') {
            const a = zxActivate(p, rcRow.magicPars);
            ctx.log('ZUNXIANG activate id=' + String(a.row?.id ?? '-') + ' first=' + (a.first ? 1 : 0));
            // 购买成功后客户端不会自己拉尊享状态（474 不 emit RECHARGE_SUCCESS），必须推 494。
            ctx.send(494, zxOwnedPayload(p), 0, 0);
          }
        }
        world.save();
        // 与 476 同一套到账后刷新帧序（第 226 / 264 / 265 轮口径）。
        ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, 0);
        ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);
        ctx.push(1448, yjSnapshot('eve', p), 0, 0);
        ctx.push(1856, yjSnapshot('apr', p), 0, 0);
        ctx.push(1705, yjSnapshot('mt', p), 0, 0);
        ctx.push(1763, yjSnapshot('ld', p), 0, 0);
        // 限时礼包（601/602）：把 giftId 命中的配置行标成已购并整表重发，客户端 status=1 即不再弹。
        const bought = giftId > 0 ? tgMarkBought(p, giftId) : [];
        if (bought.length) world.save();
        const nu = tgNormalPayload(p);
        const sp = tgSpecialPayload(p);
        if (nu.gift.length) ctx.send(601, nu, 0, 0);
        if (sp.gift.length) ctx.send(602, sp, 0, 0);
        ctx.log('20M 474 FREE ok ' + free.orderId + ' recharge=' + rechargeId + ' gift=' + giftId +
          ' total=' + String(free.total) + ' grants=' + String((free.grants ?? []).length) +
          ' money+=' + String(free.wallet?.money ?? 0) + ' gold+=' + String(free.wallet?.gold ?? 0) +
          ' tg=' + bought.join('|'));
        return ackCode(ctx, 474, -1, uuid);
      }
      ctx.log('20M 474 not-free ' + String(free.reason) + ' recharge=' + rechargeId + ' gift=' + giftId);
    }
    // 原路径：真实订单号只能来自支付平台下单接口；没有接入时保持 undefined ⇒ 模块回 no-table ⇒
    // 客户端不会进支付路径。
    const order: string | undefined = undefined;
    const r = pmRechargeOrder474(d, true, { order });
    if (!r.ok) { ctx.log('B6 474 reject ' + String(r.reason)); return ackCode(ctx, 474, -1, uuid); }
    const p2 = ctx.player;
    if (p2) { b4Commit(ctx, p2, r as B4Result); world.save(); }
    ctx.send(474, r.payload, 0, uuid);
  },
  // 第 226 轮：476 从「只回执」改为本地模拟充值真实到账（P7 解禁：充值族按本地模拟充值实现）。
  // 客户端只在两个充值弹窗里发这一帧：RechargePopDlg 固定 intValue3=0（弹窗本地显示代金券 99999 × rmb），
  // YuanjingRechargePopDlg 固定 intValue3=1（本地显示源晶 11003 × rmb）；没有支付平台 ⇒ 服务端按 RechargeData.rmb
  // 真扣对应道具、按 gold/money 真发、写 recharge 台账（每单 sim=1 标记非官方还原）。
  476: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 476, -1, uuid);
    const rechargeId = Number(d?.intValue ?? 0);
    const giftId = Number(d?.intValue2 ?? 0);
    const v3 = Number(d?.intValue3 ?? 0);
    if (v3 !== 0 && v3 !== 1) { ctx.log('RECHARGE 476 bad intValue3=' + v3); return ackCode(ctx, 476, -1, uuid); }
    const via: 'rmb_item' | 'yuanjing' = v3 === 1 ? 'yuanjing' : 'rmb_item';
    const now = Date.now();
    const passId = zlPassRechargeId();
    const isPass = passId > 0 && rechargeId === passId;
    if (isPass && payPassState(p, rechargeId, now) === 'bought') {
      ctx.log('RECHARGE 476 pass-already-bought recharge=' + rechargeId);
      return ackCode(ctx, 476, -1, uuid);
    }
    const r = rcApply(
      { playerId: String(p.id), state: p.recharge, countOf: (tempId: string) => rcCountOf(p, tempId), giftBoughtOf: (gid) => paidGiftBoughtOf(p, gid, now) },
      { rechargeId, giftId, via },
      now,
    );
    if (!r.ok) { ctx.log('RECHARGE 476 reject ' + String(r.reason) + ' id=' + rechargeId + ' gift=' + giftId + ' via=' + via); return ackCode(ctx, 476, -1, uuid); }
    if (!r.applied) { ctx.log('RECHARGE 476 duplicate ' + r.orderId); return ctx.send(476, r.payload, 0, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    paidGiftAfterBuy(p, giftId, now);
    if (isPass && zlMarkPassBought(p, now)) {
      ctx.send(426, zlPanel(p, now), 0, 0);
      ctx.log('ZHANLING pass-unlocked(476) recharge=' + rechargeId);
    }
    pushGiftRefresh(ctx, p, giftId, now);
    world.save();
    ctx.send(476, r.payload, 0, uuid);
    // 20S：476 与 474 共用同一套到账推送（475 只在 giftId>0 发；479 有 used 就发），
    // 再补 S2C_32 获得面板 —— 源晶抵扣「确认」后玩家要能看见拿到什么（用户 12:56 证据）。
    rcPushRechargeOkFree(ctx, p, giftId, rechargeId);
    rcPushGain32(ctx, r);
    pushSpentItems(ctx, p, r);
    // 第 20Q 轮：476（代金券/源晶弹窗）是购买尊享的第二条出口，同样要激活并推 494；
    // 官方无 magic 之外的激活依据，这里与 474 共用 RechargeData.magic=zunXiangBuy / magicPars=档位。
    {
      const rcRow = rcRechargeRow(rechargeId);
      if (rcRow && rcRow.magic === 'zunXiangBuy') {
        const a = zxActivate(p, rcRow.magicPars);
        ctx.log('ZUNXIANG activate(476) id=' + String(a.row?.id ?? '-') + ' first=' + (a.first ? 1 : 0));
        ctx.send(494, zxOwnedPayload(p), 0, 0);
      }
    }
    // 限时礼包（601/602）：源晶抵扣买下的 tg 礼包同样要下架，否则弹窗还在、能重复买。
    {
      const bought = giftId > 0 ? tgMarkBought(p, giftId) : [];
      if (bought.length) world.save();
      const nu = tgNormalPayload(p);
      const sp = tgSpecialPayload(p);
      if (nu.gift.length) ctx.send(601, nu, 0, 0);
      if (sp.gift.length) ctx.send(602, sp, 0, 0);
    }
    ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, 0);
    ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);
    // 第 264/265 轮：充值到账后推累充礼包四族全量快照（进度值与红点都只由全量帧刷新：
    // 1448 十一活动 / 1856 愚人节 / 1705 魔塔联动 / 1763 五一循环礼包）。
    ctx.push(1448, yjSnapshot('eve', p), 0, 0);
    ctx.push(1856, yjSnapshot('apr', p), 0, 0);
    ctx.push(1705, yjSnapshot('mt', p), 0, 0);
    ctx.push(1763, yjSnapshot('ld', p), 0, 0);
    ctx.log('RECHARGE 476 ok ' + r.orderId + ' total=' + r.total + ' via=' + via);
  },
  739: (d, ctx, uuid) => {
    const p = ctx.player;
    const counts: Record<string, number> = {};
    if (p && p.b4Ledger) for (const k of Object.keys(p.b4Ledger)) if (k.startsWith('739|')) counts[k.slice(4)] = p.b4Ledger[k];
    const r = pmSpringBigPrize739({ counts, hdEndTime: undefined });
    if (!r.ok) { ctx.log('B6 739 reject ' + String(r.reason)); return ackCode(ctx, 739, -1, uuid); }
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(739, r.payload, 0, uuid);
  },
  775: (d, ctx, uuid) => {
    if (!d) return ackCode(ctx, 775, -1, uuid);
    // 微信 session_key 解密器属于平台侧能力，服务端没有 ⇒ 恒 no-table，绝不回空 str 让客户端 JSON.parse 抛错。
    const decode: ((e: string, i: string, k: string) => string) | undefined = undefined;
    const r = pmWxClub775(d, decode);
    if (!r.ok) { ctx.log('B6 775 reject ' + String(r.reason)); return ackCode(ctx, 775, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(775, r.payload, 0, uuid);
  },
  821: (d, ctx, uuid) => {
    const signature: string | undefined = undefined;
    const r = pmWxSignature821(d, signature);
    if (!r.ok) { ctx.log('B6 821 reject ' + String(r.reason)); return ackCode(ctx, 821, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(821, r.payload, 0, uuid);
  },
  822: (d, ctx, uuid) => {
    if (!d) return ackCode(ctx, 822, -1, uuid);
    const r = pmHwPaySign822(d);
    if (!r.ok) { ctx.log('B6 822 reject ' + String(r.reason)); return ackCode(ctx, 822, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(822, r.payload, 0, uuid);
  },
  825: (d, ctx, uuid) => {
    const r = pmAlipayClub825(d);
    if (!r.ok) { ctx.log('B6 825 reject ' + String(r.reason)); return ackCode(ctx, 825, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    // 两表 resp 都是空 ⇒ 只 ack，不能 ctx.send(825, …)。
    ackCode(ctx, 825, 0, uuid);
  },
};

export function registerShop(deps: ShopDeps): void {
  ackCode = deps.ackCode;
  addCangPinItem = deps.addCangPinItem;
  addItemToBag = deps.addItemToBag;
  auctionAll = deps.auctionAll;
  auctionPage = deps.auctionPage;
  b4Commit = deps.b4Commit;
  broadcastAuction = deps.broadcastAuction;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  dailyPush = deps.dailyPush;
  grantSignItems = deps.grantSignItems;
  pushAttrs = deps.pushAttrs;
  pushItemStock = deps.pushItemStock;
  pushRedPoint = deps.pushRedPoint;
  pushWalletAll = deps.pushWalletAll;
  world = deps.world;
  takeLastRawIds = deps.takeLastRawIds;
  registerHandlers(handlers, 'modules/shop.ts');
}
