import { addDiamondSpent } from '../../core/spend.ts';
// 运营活动/日常模块（184 个 C2S 号）：签到（日/周/累计/补签）、日常活跃与红点、节日活动
// （春节/新年/愚人节/劳动节/十一/半周年/元旦）、轮值活动（XunHuan/TBCLunZhi）、回归召回、
// 命运 Fate（1521-1538）、平台活动（QQ/微信/支付宝）、外域 WYHD、活动小游戏（钓鱼/整理/抽奖）。
//
// 付费面（充值/首充/累充/礼包/战令/基金）已拆到 modules/recharge_gift.ts（见 docs/refactor-modules-plan.md §10）。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerActivity(deps) 注入。
import { registerWywCombat } from './wywecombat.ts';
import { registerWyweve } from './wyweve.ts';
import { join } from 'node:path';
import { type Ctx, type Handler } from '../../core/types.ts';
import { afExchangeBuy, afExchangeCoinId, afNewYearPayload } from '../shared/activity/aprilremain.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { actEndTime, actFundPayload, actIntPayload, actPassBuy, actPayload } from '../shared/activity/activities.ts';
import {
  adPlayStatus,
  fishFinish,
  fishStart,
  guiNaFinish,
  guiNaStart,
} from '../shared/activity/actplay.ts';
import { apWyhdAdvRowPush, apWyhdDailyRedPush } from '../shared/activity/actpush.ts';
import { a7GouExpPayload, a7GouLootPayload } from '../shared/activity/actpush7.ts';
import { adRemaining, adRowsForLevel, adUsed } from '../shared/activity/adlw.ts';
import {
  afBody,
  afDrawApply,
  afDrawPlan,
  afLeijiClaim,
  afStarApply,
  afStarPlan,
} from './aprilfools.ts';
import { afEggsBuy, afEggsDraw, afSignedClaim } from '../shared/activity/aprilremain.ts';
import { b4TbcLunZhi } from '../shared/misc/b4misc.ts';
import { dgDonate, dgEmbassyId, dgHeroState, dgItemContribution, dgMingWangList, dgReturn, dgState, dgUpgrade, dgVerNum } from './dashiguan.ts';
import { elevenFundPayload, elevenSignedClaim } from './elevenactivity.ts';
import { xunBaoPayload as elevenXunBaoPayload } from './elevenxunbao.ts';
import {
  fateActStatePayload,
  fateMibaoOpen,
  fateMibaoPayload,
  fateMibaoPick,
  fateMibaoReset,
  fateQipanDice,
  fateQipanMove,
  fateQipanPayload,
  fateQipanSurprise,
  fateSigninClaim,
  fateSigninPayload,
  fateTaskClaim,
  fateTaskPayload,
  fateTaskPush,
} from '../shared/activity/fate.ts';
import {
  haiWaiClaim,
  haiWaiClaimRewards,
  haiWaiEnsure,
  haiWaiStatusOf,
  shoutongPayload,
} from './haiwaiactive.ts';
import {
  hyCangPinTaskPayload,
  hyChooseBig,
  hyExchangePayload,
  hyFlip,
  hyFlipCost,
  hyOpenPayload,
  hyPassBuy,
  hyPassPayload,
  hyPrizeListPayload,
  hyQdPayload,
  hyResetRound,
  hyZhuanPayload,
} from './halfyear.ts';
import {
  hcBlankInfo,
  hcClaim,
  hcDraw,
  hcInfoPayload,
} from './halfyearcangpin.ts';
import {
  hgClaim,
  hgHydTick,
  hgPanel,
  hgRowBody,
  hgRowOf,
  hgSign,
  hgSignPanel,
  parseAwards,
} from '../shared/activity/hgact.ts';
import {
  hjBoxClaim,
  hjChallengeRow,
  hjRankPayload,
  tfClaim,
  tfShouTongRows,
} from '../shared/activity/hjx.ts';
import { jhzPayload } from './jiheyuanzheng.ts';
import {
  labourExchangeBuy,
  labourExchangePayload,
  labourFuId,
  labourHydBuy,
  labourPassPayload,
  labourSign,
  labourSignedPayload,
  labourXunBaoCost,
  labourXunBaoDraw,
  labourXunBaoPayload,
} from './labourday.ts';
import {
  lzClaim,
  lzFishShopList,
  lzFishCountPayload as lzXhFishCount,
  lzGuiNaPayload as lzXhGuiNa,
  lzInfoPayload as lzhPanelPayload,
} from './lunzhi.ts';
import { getMap } from '../../core/maps.ts';
import {
  bcParse,
  gouAddLevelExp,
  gouExpPayload,
  gouExpRate,
  gouParseUpgrade,
  gouPayload,
  gouSkillPayload,
  gouUpgrade,
  mxClaim,
  mxStateOf,
  mxTaskPayload,
  trParse,
  trPayload,
  trRosterSize,
  trSetCollect,
} from '../shared/activity/miscact.ts';
import {
  alipayActivitiesPayload,
  alipayPcRewardPayload,
  dxActivitiesPayload,
  wxActivitiesPayload,
} from './platformactivities.ts';
import { applyExp, attrsOf, setExpRateOfHook, setLevelUpHook } from '../../core/progress.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { combatAttrsOf } from '../shared/combat/combatstat.ts';
import type { PlayerRecord } from '../../core/store.ts';
import { blankResp } from '../../core/proto.ts';
import { P } from '../../core/proto-adapter.ts';
import { qdClaim, qdInfoPayload } from './qiriqiandao.ts';
import {
  corraActivatePayload,
  corraCarryPayload,
  corraListPayload,
  daTingRolePayload,
} from './qqhall.ts';
import {
  hgCJBuy,
  hgCJDrawPayload,
  hgCJExchangeWindow,
  hgCJRewardItemsPayload,
  hgDhApply,
  hgDhCurrency,
  hgDrawPayload,
  hgGiftClaim,
  hgGiftPayload,
  hgInvitePayload,
  hgNewYearPayload,
  hgSeverListPayload,
  hgStatePayload,
} from '../shared/activity/returnactivity.ts';
import { isVirtualItem, purseOf } from '../shared/shop/shop.ts';
import {
  dailyState,
  maxSignDay,
  qdDailyRows,
  qdTotalRows,
  signDaily,
  signTotal,
  totalState,
} from './signin.ts';
import {
  sfCjbCostOf,
  sfCjbResp,
  sfCjbUnlock,
  sfDonateApply,
  sfDonateQuote,
  sfNewYearInfo,
} from '../shared/activity/springfest.ts';
import { springHarmBody, springPeakGiftGrant, springPeakGiftPayload } from './springharm.ts';
import { springPeakTaskClaim, springRankPayload } from './springpeak.ts';
import { prizeIdPayload, zhuanPanPayload, zhuanPanResetPayload } from './springprize.ts';
import {
  tbcExchangePayload,
  tbcNianDonate,
  tbcNianEnter,
  tbcNianPayload,
  tbcPassBuy,
  tbcPassPayload,
  tbcRankPayload,
  tbcSignClaim,
  tbcSignPayload,
} from '../tbc/tbc.ts';
import { collectExists } from '../tbc/tbcgate.ts';
import { scaleGoldMoney, scaleGold } from '../../core/rates.ts';
import {
  lzAcceptRows,
  lzCoinPayload,
  lzFishShopPayload,
  lzInfoPayload,
  lzIntStrRows,
  lzShopRows,
} from '../tbc/tbclunzhi.ts';
import {
  lmFishFinish,
  lmFishStart,
  lmFishStatus,
  lmGuiNaFinish,
  lmGuiNaStart,
  lmGuiNaStatus,
} from '../tbc/tbcminigame.ts';
import { guiNaRankPayload, tbcGuiNaRankPayload } from '../tbc/tbcrank.ts';
import {
  advClaimPayload,
  dailyClaimPayload,
  dailyPayload,
  dailyWeekPayload,
  passBuyPayload,
  signAllPayload,
  signClaimPayload,
  signPayload,
} from '../shared/activity/wyhd.ts';
import {
  xyCanAfford,
  xyInfo,
  xyLvPlan,
  xyRankPlan,
  xyState,
} from './xunlianying.ts';
import {
  zgClaim,
  zgClaimGift,
  zgOnSignin,
  zgPanel,
} from '../shared/activity/zgzl.ts';
import {
  zqClaim,
  zqPassBuy,
  zqPassPayload,
  zqSignPayload,
  zqtClaim,
  zqtPanel,
} from '../shared/activity/zhanqian.ts';
import { zhBind, zhBindPayload, zhReward } from '../shared/activity/zhaohui.ts';
import { springPassBuy, springPassPayload } from '../recharge_gift/springgift.ts';

/** 911 / 1435 / 1328 / 750 购买战令活跃度公共步骤：校验扣绑钻 → save → 推 S2C_15，返回面板体（保留各处字面量 ctx.send/push 以满足静态覆盖扫描）。 */
function buyPassPoints(
  ctx: Ctx,
  tag: string,
  msgId: number,
  pointsRaw: unknown,
  buy: (p: PlayerRecord, pts: unknown) => { ok: boolean; points: number; cost: number; count: number },
  payload: (p: PlayerRecord) => Record<string, unknown>,
): Record<string, unknown> | null {
  const p = ctx.player;
  if (!p) return null;
  const r = buy(p, pointsRaw);
  if (!r.ok) return null;
  world.save();
  if (r.cost > 0) {
    pushAttrs(ctx, String(p.id ?? ''), [
      { key: 10003, value: String(p.gold ?? 0) },
      { key: 10004, value: String(p.gold ?? 0) },
    ], 0);
  }
  ctx.log(tag + ' ' + msgId + ' buy points=' + r.points + ' cost=' + r.cost + ' count=' + r.count);
  return payload(p);
}
// r349 Batch 11C：拍卖成交给卖家推 156（YJListInfo）——与 social/auth 同源构造。
import { mailboxAppend, ssMailList } from '../shared/social/socialstate.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 24 个字段（register 参数类型；纯类型，零运行时）。 */
type ActivityDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addCangPinItem'
  | 'addItemToBag'
  | 'auctionAll'
  | 'auctionPage'
  | 'broadcastAuction'
  | 'consumeItems'
  | 'countItem'
  | 'dailyPush'
  | 'enterMapAt'
  | 'equipLvOf'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'liveCtxs'
  | 'noteColdStart'
  | 'pushAttrs'
  | 'pushBag0'
  | 'pushGoldAll'
  | 'pushItemStock'
  | 'pushMoneyAll'
  | 'pushRedPoint'
  | 'pushWalletAll'
  | 'springBag0Snapshot'
  | 'springGrantAwards'
  | 'springPushBag0Spend'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as ActivityDeps['ackCode'];
let addCangPinItem = null as unknown as ActivityDeps['addCangPinItem'];
let addItemToBag = null as unknown as ActivityDeps['addItemToBag'];
let auctionAll = null as unknown as ActivityDeps['auctionAll'];
let auctionPage = null as unknown as ActivityDeps['auctionPage'];
let broadcastAuction = null as unknown as ActivityDeps['broadcastAuction'];
let consumeItems = null as unknown as ActivityDeps['consumeItems'];
let countItem = null as unknown as ActivityDeps['countItem'];
let dailyPush = null as unknown as ActivityDeps['dailyPush'];
let enterMapAt = null as unknown as ActivityDeps['enterMapAt'];
let equipLvOf = null as unknown as ActivityDeps['equipLvOf'];
let grantFwItem = null as unknown as ActivityDeps['grantFwItem'];
let grantSignItems = null as unknown as ActivityDeps['grantSignItems'];
let liveCtxs = null as unknown as ActivityDeps['liveCtxs'];
let noteColdStart = null as unknown as ActivityDeps['noteColdStart'];
let pushAttrs = null as unknown as ActivityDeps['pushAttrs'];
let pushBag0 = null as unknown as ActivityDeps['pushBag0'];
let pushGoldAll = null as unknown as ActivityDeps['pushGoldAll'];
let pushItemStock = null as unknown as ActivityDeps['pushItemStock'];
let pushMoneyAll = null as unknown as ActivityDeps['pushMoneyAll'];
let pushRedPoint = null as unknown as ActivityDeps['pushRedPoint'];
let pushWalletAll = null as unknown as ActivityDeps['pushWalletAll'];
let springBag0Snapshot = null as unknown as ActivityDeps['springBag0Snapshot'];
let springGrantAwards = null as unknown as ActivityDeps['springGrantAwards'];
let springPushBag0Spend = null as unknown as ActivityDeps['springPushBag0Spend'];
let world = null as unknown as ActivityDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 第209轮：把回归任务新增可领行推 1342（客户端 updateTask 只按 id 替换）。 */
function pushHgReady(ctx: Ctx, ids: string[], now: number): void {
  const p = ctx.player;
  if (!p || !ids.length) return;
  for (const id of ids) {
    const row = hgRowOf(id);
    if (row) ctx.push(1342, hgRowBody(p, row, now), 0, 0);
  }
}

/** 领完奖励推一帧最新的 451，红点/按钮立刻刷新 */
function pushQdInfo(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const days = p.loginDays ?? 0;
  ctx.send(451, {
    ...(blankResp(451) ?? {}),
    loginDays: days,
    difday: Math.max(0, 31 - days),
    awards: qdDailyRows().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, p.qdClaimed ?? []) })),
    leiJiAwards: qdTotalRows().map((r) => ({ id: r.id, state: totalState(r, days, p.qdTotalClaimed ?? []) })),
  }, 0, 0);
}

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

// ── 第 241 轮：908 愚人节兑换真实化 ──
function afExchangeBuyHandler(d: any, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, 908, -1, uuid);
  const payId = afExchangeCoinId();
  // 扣前快照：支付币摞的 uuid -> 数量/槽位（1054 同口径，扣完只发变化项）
  const snap = new Map<string, { count: number; bag: number; slot: number }>();
  for (const it of p.items) {
    if (it.tempId !== payId) continue;
    snap.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
  }
  const r = afExchangeBuy(p, d?.strValue, d?.intValue); // 客户端只发 {intValue:数量, strValue:id}
  if (!r.ok) {
    ctx.log('APRIL 908 reject id=' + String(d?.strValue ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, 908, -1, uuid);
  }
  // 1) 支付币扣减增量：整摞消失进 delList、数量变化进 uptList
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
  for (const [u, s] of snap) {
    const c = alive.get(u);
    if (c === undefined) delList.push({ uuid: u, tempId: payId, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
    else if (c !== s.count) uptList.push({ uuid: u, tempId: payId, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
  // 2) 产物发放：10002→money、10023→幻化币属性、10001/10004→对应钱包，其余 I/SC→背包
  for (const a of r.awards) {
    if (a.tempId === '10023') {
      p.huanCoin = (p.huanCoin ?? 0) + a.count;
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin) }], 0);
    } else {
      grantFwItem(ctx, a.tempId, a.count);
    }
  }
  world.save();
  ackCode(ctx, 908, 0, uuid);
  ctx.log('APRIL 908 ok id=' + String(d?.strValue ?? '-') + ' cost=' + r.cost + ' pay=' + payId
    + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(',') + ' used=' + r.used);
}

/** 20T：名望等级变化后重算并下发属性帧（面板与实战同源）。
 *
 * 为什么不能只发 481/483 回包：客户端面板的攻击/护甲/血上限读 S2C_11 的 1/2/3/18 与
 * net_naiLi(5)/net_shanDuo(14)/net_attackStren(16)/net_magicStren(17)；名望升级只改服务端台账，
 * 不补这一帧就会「升了级但属性没变」。ctx 血上限同步下调到新上限内，避免血条超界。
 */
function pushFameAttrs(ctx: Ctx, self: PlayerRecord, target: PlayerRecord): void {
  const r = applyExp(target, 0);
  if (target.id === self.id) {
    const before = ctx.hp;
    ctx.maxHp = r.maxHp;
    ctx.hp = Math.max(0, Math.min(before, r.maxHp));
    target.hp = ctx.hp;
  }
  const attrs = attrsOf(r, {
    money: target.money,
    gold: target.gold,
    equipLv: equipLvOf(target),
    stren: strenBonus(target.strengLvs),
  });
  attrs.push(...combatAttrsOf(target)); // net_minAttack(1)/net_defense(2)/net_maxAttack(3)
  if (target.id === self.id) attrs.push({ key: 24, value: String(ctx.hp) });
  pushAttrs(ctx, target.id, attrs);
}

/** 20T：在线玩家连接（483 帮别人升名望时，要把属性帧推给被升级者本人）。 */
function ctxOfPlayer(id: string): Ctx | null {
  for (const c of liveCtxs) if (c.player && c.player.id === id) return c;
  return null;
}
const handlers: Record<number, Handler> = {
  663: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(663, uuid);
    const st = guiNaStart(p, d?.it);
    world.save();
    ctx.ack(663, uuid);
    ctx.send(661, lzXhGuiNa(), 0, 0);
    ctx.log(`ACT GUINA START it=${Number(d?.it ?? 0)} plays=${st.guiNa?.plays ?? 0}`);
  },
  664: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(664, uuid);
    const r = guiNaFinish(p, d?.str);
    world.save();
    ctx.ack(664, uuid);
    ctx.send(661, lzXhGuiNa(), 0, 0);
    ctx.log(`ACT GUINA FINISH s=${r.seconds} best=${p.actPlay?.guiNa?.bestS ?? 0}`);
  },
  669: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(669, uuid);
    const r = fishStart(p, d?.strValue, d?.strValue2, d?.intValue);
    if (!r.ok) {
      ackCode(ctx, 669, -1, uuid);
      ctx.log(`ACT FISH START DENY fish=${r.fishId || '-'} reason=${r.reason ?? 'no-feed'}`);
      return;
    }
    if (r.feedSpent) pushAttrs(ctx, p.id, [{ key: Number(r.feedSpent.id), value: String(r.feedSpent.after) }], 0);
    world.save();
    ctx.ack(669, uuid);
    ctx.send(668, lzXhFishCount(p), 0, 0);
    ctx.log(`ACT FISH START fish=${r.fishId || '-'} random=${r.random ? 1 : 0} quick=${r.quick ? 1 : 0} casts=${p.actPlay?.fish?.casts ?? 0}`);
  },
  670: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(670, uuid);
    const r = fishFinish(p, d?.strValue, d?.strValue2);
    // AC-010：真收获入包已在 fishFinish 落 p.items；这里补 S2C_10 入包增量帧，客户端只判 code。
    if (r.grants.length > 0) {
      const got = p.items.filter((it) => r.grants.some((g) => g.tempId === it.tempId));
      ctx.send(10, { addList: got.map((it) => ({ uuid: it.uuid, tempId: it.tempId, count: it.count, currIndexX: Number(it.bag ?? 0), currIndexY: Number(it.slot ?? 0) })), delList: [], uptList: [], operate: 1 }, 0, 0);
    }
    world.save();
    ctx.ack(670, uuid);
    ctx.send(668, lzXhFishCount(p), 0, 0);
    ctx.log(`ACT FISH DONE fish=${r.fishId || '-'} random=${r.random ? 1 : 0} inBag=${r.inBag ? 1 : 0} grants=${r.grants.map((g) => g.tempId + 'x' + g.count).join(',') || '-'} catches=${r.catches}`);
  },
  496: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(496, uuid);
    const r = adPlayStatus(p, d?.it);
    world.save();
    ctx.ack(496, uuid);
    ctx.log(`AD PLAY STATUS ${r.status}`);
  },
  1011: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = trParse(d);
    if (!p || !r.ok) { ackCode(ctx, 1011, -1, uuid); ctx.log('YB 1011 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    trSetCollect(r.teamId, String(p.id), r.collect);
    const body = trPayload(r.teamId, r.collect, r.serverId, r.yongbingId);
    ctx.send(1011, body, 0, uuid);
    ctx.log('YB 1011 ' + p.name + ' team=' + r.teamId + ' collect=' + r.collect + ' n=' + trRosterSize(r.teamId));
  },
  // 1012 佣兵入队/离队（IntStr3Msg{strValue gid, intValue 1 离队 / 0 入队} → IdMsg{str gid}）
  541: (d, ctx, uuid) => {
    const menId = String(d?.str ?? "");
    // batch33：Boss 宝箱（场景 bossBoxes 中未开）→ 回 intValue=0（官服 seq27994 同形）；发奖在 542。
    const sceneBoxes = (ctx.scene?.bossBoxes ?? (ctx as unknown as { bossBoxes?: Map<string, { opened: boolean }> }).bossBoxes) as Map<string, { opened: boolean }> | undefined;
    const box = sceneBoxes?.get(menId);
    if (box && !box.opened) {
      ctx.send(541, { intValue: 0, strValue: menId }, 0, uuid);
      ctx.log("BOSS BOX CHECK 541 " + menId + " ok=1");
      return;
    }
    // 第 263 轮收紧：intValue=1 要求 id 真实存在于 CollectData（官方采集物表），不再「非空即成功」。
    //   CollectData 的 mapId 列 87 行全空 ⇒ 只能做到「id 存在」这一层判据（不绑定地图）；
    //   客户端 collectResp() 不读回包 ⇒ 零客户端回归。
    const ok = collectExists(menId);
    ctx.send(541, { intValue: ok ? 1 : 0, strValue: menId }, 0, uuid);
    ctx.log("COPY COLLECT " + (menId || "-") + (ok ? " known=1" : " unknown=0"));
  },
  // 571 篝火升级（IntMsg{it: verNum 0 经典 / 1 TBC} → GouHuoMsg 全量）。
  //   客户端 BonFireDlg.onClickUpgrade 只发 {it: version}；gouhuoSkill 恒非空避免 refreshList 崩。
  571: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 571, -1, uuid);
    const r = gouParseUpgrade(d);
    if (!r.ok) { ackCode(ctx, 571, -1, uuid); ctx.log('BONFIRE 571 bad-ver ' + p.name); return; }
    const up = gouUpgrade(p, r.ver);
    if (!up.ok) {
      ackCode(ctx, 571, -1, uuid);
      ctx.log('BONFIRE 571 reject ' + p.name + ' ver=' + r.ver + ' ' + up.reason);
      return;
    }
    ctx.send(571, gouPayload(p, r.ver), 0, uuid);
    for (const s of up.unlocked) ctx.send(574, gouSkillPayload(s.skillId, s.skillLv, s.loot, r.ver), 0, 0);
    // 第 189 轮 Batch-A7：572 掉率 / 573 经验 —— 客户端是覆盖赋值，必须传绝对值（up.unlocked[].loot 与 574 同源）
    for (const s of up.unlocked) {
      const loot = a7GouLootPayload(s.skillId, s.loot, r.ver);
      if (!loot.ok) { ctx.log('A7 572 skip ' + s.skillId + ' ' + loot.reason); continue; }
      ctx.push(572, loot.body, 0, 0);
    }
    const ex = a7GouExpPayload(up.state.exp, r.ver);
    if (ex.ok) ctx.push(573, ex.body, 0, 0);
    else ctx.log('A7 573 skip ' + ex.reason);
    ctx.log('BONFIRE 571 ' + p.name + ' ver=' + r.ver + ' lv=' + up.state.lv + ' exp=' + up.state.exp + ' unlock=' + up.unlocked.length);
  },
  // 752/1417/1496/1642/1786/1822/1843 特殊副本倒计时（NianShouMapMsg{hpRate, closeTime 秒}）
  901: (_d, ctx, uuid) => ctx.send(901, actPayload('apr', 'qd'), 0, uuid),
  // ---- 第 149 轮：愚人节签到/战令/礼包/兑换/砸蛋剩余族 902/904/906/908/911/1862/1863/1865 ----
  // 全部 HOT-only；载荷按真实配置表组装，重复字段 >=1 行；不写存档、不直接发奖。
  902: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 902, -1, uuid);
    const r = afSignedClaim(p, d?.strValue);
    if (!r.ok) return ackCode(ctx, 902, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(902, r.payload, 0, uuid);
    ctx.push(901, actPayload('apr', 'qd'), 0, uuid);
    ctx.log('APRIL 902 sign id=' + String(d?.strValue ?? '-'));
  },
  908: (d, ctx, uuid) => afExchangeBuyHandler(d, ctx, uuid),
  911: (d, ctx, uuid) => {
    const body = buyPassPoints(ctx, 'APRIL', 911, d?.it, (p, pts) => actPassBuy('apr', p, pts), (p) => actFundPayload('apr', p));
    if (!body) return ackCode(ctx, 911, -1, uuid);
    ctx.send(911, body, 0, uuid);
    ctx.push(903, body, 0, 0);
  },
  1862: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1862, -1, uuid);
    const r = afEggsBuy(p, d?.it);
    if (!r.ok) {
      ctx.log('APRIL 1862 eggs reject reason=' + (r.reason ?? '?') + ' it=' + String(d?.it ?? '-'));
      return ackCode(ctx, 1862, -1, uuid);
    }
    // AC-009（batch28c）：真扣 niuDanCost 币 + 按 award 列真发奖 + 落盘（原只回 strs 不扣不发）
    if (r.cost) pushItemStock(ctx, p, r.cost.tempId);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1862, { strs: r.strs }, 0, uuid);
    ctx.log('APRIL 1862 eggs it=' + String(d?.it ?? '-') + ' ids=' + r.strs.join(','));
  },
  // ---- 第 151 轮：七日签到 1941/1942（HOT-only，载荷见 server/src/qiriqiandao.ts）----
  1941: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1941, -1, uuid);
    ctx.send(1941, qdInfoPayload(p), 0, uuid);
    ctx.log('QIRIQIANDao 1941 info');
  },
  1942: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1942, -1, uuid);
    const r = qdClaim(p, d?.str);
    if (!r.ok) {
      // 第 20O 轮：拒绝要留痕（旧实现连点 7 次全 success、且一件奖励都不发）。
      ctx.log('QIRIQIANDao 1942 REJECT id=' + String(d?.str ?? '-') + ' why=' + (r.reason ?? '-'));
      return ackCode(ctx, 1942, -1, uuid);
    }
    // 第 20O 轮：七日签到真发奖（sevenDaySignedData.item；旧实现只在客户端弹面板，服务端零发货）。
    if (r.items.length) {
      grantSignItems(ctx, p, { items: r.items });
      world.save();
    }
    // 第 195 轮：七日签到也计入追赶助力 F_EverydaySignin。
    zgOnSignin(p);
    world.save();
    ctx.send(1942, r.payload, 0, uuid);
    ctx.log('QIRIQIANDao 1942 claim id=' + String(d?.str ?? '-') + ' items=' + r.items.map(([t, n]) => t + 'x' + n).join(',') + ' claimed=' + (p.qiriqiandao?.claimed ?? []).length);
  },
  /** 第 189 轮：战令商店购买 229（SImap{key=shopId,value=count,verNum} → Int4StrMsg）。
   * 客户端只认回调 code==0；扣款走背包账（战令币 I0030041），发货 addItemToBag + pushItemStock。
   * 229 只在热更表（proto/hot）注册。 */
  // ---- 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（纯 HOT）----
  1473: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1473, -1, uuid);
    haiWaiEnsure(p);
    ctx.send(1473, haiWaiStatusOf(p), 0, uuid);
    ctx.log('HAIWAI 1473 status');
  },
  1471: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1471, -1, uuid);
    ctx.send(1471, shoutongPayload(p), 0, uuid);
    ctx.log('HAIWAI 1471 list');
  },
  1472: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1472, -1, uuid);
    if (!haiWaiClaim(p, d?.str)) return ackCode(ctx, 1472, -1, uuid);
    const rewards = haiWaiClaimRewards(d?.str);
    if (rewards.length) {
      grantSignItems(ctx, p, { items: rewards });
      ctx.send(32, { items: rewards.map(([tempId, count]) => ({ tempId, count })) }, 0, 0);
    }
    world.save();
    ctx.send(1472, shoutongPayload(p), 0, uuid);
    ctx.log('HAIWAI 1472 claim ' + String(d?.str ?? '-'));
  },
  // ---- 第 151 轮：TbcLunZhiManager 轮制活动族 1652 + 推送 1653-1661/1667/1668（纯 HOT）----
  1652: (_d, ctx, uuid) => {
    ctx.send(1652, lzInfoPayload(), 0, uuid);
    ctx.log('TBCLZ 1652 info');
  },
  1653: (_d, ctx, uuid) => {
    const r = lzAcceptRows('LbMbZeroTbcData');
    ctx.send(1653, r[0], 0, uuid);
  },
  1654: (_d, ctx, uuid) => {
    const r = lzAcceptRows('LbMbSecondTbcData');
    ctx.send(1654, r[0], 0, uuid);
  },
  1655: (_d, ctx, uuid) => {
    ctx.send(1655, lzIntStrRows('LbBuJiTbcData')[0], 0, uuid);
  },
  1656: (_d, ctx, uuid) => {
    ctx.send(1656, lzIntStrRows('LbTeHuiTbcData')[0], 0, uuid);
  },
  1657: (_d, ctx, uuid) => {
    ctx.send(1657, lzAcceptRows('LbXiaoFeiTbcData')[0], 0, uuid);
  },
  1658: (_d, ctx, uuid) => {
    ctx.send(1658, lzAcceptRows('LbLeijiTbcData')[0], 0, uuid);
  },
  1659: (_d, ctx, uuid) => {
    ctx.send(1659, lzShopRows()[0], 0, uuid);
  },
  1660: (_d, ctx, uuid) => {
    ctx.send(1660, lzCoinPayload(), 0, uuid);
  },
  1661: (_d, ctx, uuid) => {
    ctx.send(1661, lmGuiNaStatus(ctx.player), 0, uuid);
  },
  1663: (d, ctx, uuid) => {
    const r = lmGuiNaStart(ctx.player, Number(d?.it ?? 0));
    if (!r.ok) return ackCode(ctx, 1663, -1, uuid);
    ctx.push(1661, lmGuiNaStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1663, 0, uuid);
  },
  1664: (d, ctx, uuid) => {
    const r = lmGuiNaFinish(ctx.player, d?.str);
    if (!r.ok) return ackCode(ctx, 1664, -1, uuid);
    for (const [tid, n] of r.rewards) { if (/^\d+$/.test(tid)) pushBag0(ctx, tid, n); else addItemToBag(ctx, tid, n); }
    world.save();
    ctx.push(1661, lmGuiNaStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1664, 0, uuid);
  },
  1667: (d, ctx, uuid) => {
    ctx.send(1667, lzFishShopPayload(String(d?.strValue ?? '1')), 0, uuid);
  },
  1668: (_d, ctx, uuid) => {
    ctx.send(1668, lmFishStatus(ctx.player), 0, uuid);
  },
  1669: (d, ctx, uuid) => {
    const r = lmFishStart(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 1669, -1, uuid);
    ctx.push(1668, lmFishStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1669, 0, uuid);
  },
  1670: (d, ctx, uuid) => {
    const r = lmFishFinish(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 1670, -1, uuid);
    for (const [tid, n] of r.rewards) { if (/^\d+$/.test(tid)) pushBag0(ctx, tid, n); else addItemToBag(ctx, tid, n); }
    world.save();
    ctx.push(1668, lmFishStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1670, 0, uuid);
  },
  // ---- 第 152 轮：回流/召回活动 ZhaoHui 族 1751-1755（HOT-only；1752/1754/1755 无 resp 走 ack）----
  1753: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1753, { isBindPlayer: 0, isReward: 0 }, 0, uuid);
    ctx.send(1753, zhBindPayload(p), 0, uuid);
    ctx.log('ZHAOHUI 1753 bind info');
  },
  1754: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1754, -1, uuid);
    const r = zhBind(p, d?.str);
    if (!r.ok) return ackCode(ctx, 1754, -1, uuid);
    world.save();
    ackCode(ctx, 1754, 0, uuid);
    ctx.log('ZHAOHUI 1754 bind code=' + String(d?.str ?? ''));
  },
  1755: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1755, -1, uuid);
    const r = zhReward(p);
    if (!r.ok) return ackCode(ctx, 1755, -1, uuid);
    for (const [tid, n] of r.items) {
      if (tid === '10004') p.gold = (p.gold ?? 0) + n;
      else addItemToBag(ctx, tid, n);
    }
    world.save();
    ackCode(ctx, 1755, 0, uuid);
    ctx.log('ZHAOHUI 1755 reward');
  },
  907: (_d, ctx, uuid) => ctx.send(907, afNewYearPayload(ctx.player, actEndTime('apr')), 0, uuid),
  1861: (_d, ctx, uuid) => ctx.send(1861, actPayload('apr', 'int'), 0, uuid),
  // 1311/1313/1315/1317 与 1312/1314/1316/1318/1319/1320–1326/1328/1329 已由第 101 轮的真实实现接管
  // （见下方「半周年活动（HalfYear…）」段）；1327/1887 已由第208轮 hytask 真面板接管，1330/1883 仍是结构桩。
  1330: (_d, ctx, uuid) => ctx.send(1330, actPayload('hy', 'int'), 0, uuid),
  1883: (_d, ctx, uuid) => ctx.send(1883, actPayload('hy', 'tanbao'), 0, uuid),
  1431: (_d, ctx, uuid) => ctx.send(1431, actPayload('eve', 'qd'), 0, uuid),
  1438: (_d, ctx, uuid) => ctx.send(1438, actPayload('eve', 'newyear'), 0, uuid),
  1450: (_d, ctx, uuid) => ctx.send(1450, actPayload('eve', 'int'), 0, uuid),
  // ---- 第 147 轮：国庆活动 Eleven 签到/通行证/礼包/兑换 1432/1434/1435/1437/1439（HOT-only）----
  1432: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1432, -1, uuid);
    const r = elevenSignedClaim(p as unknown as Record<string, unknown>, d);
    if (!r.ok) return ackCode(ctx, 1432, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1432, r.payload, 0, uuid);
    ctx.push(1431, actPayload('eve', 'qd'), 0, uuid);
    ctx.log('ELEVEN 1432 signed reward id=' + String(d?.strValue ?? '-'));
  },
  1435: (d, ctx, uuid) => {
    const body = buyPassPoints(ctx, 'ELEVEN', 1435, d?.it, (p, pts) => actPassBuy('eve', p, pts), (p) => actFundPayload('eve', p));
    if (!body) return ackCode(ctx, 1435, -1, uuid);
    ctx.send(1435, body, 0, uuid);
    ctx.push(1433, body, 0, 0);
  },
  1331: (_d, ctx, uuid) => {
    // r362 Batch 18B：把玩家传进去 —— lv<5 的新号回 intValue=0（隐藏回归活动入口），见 hgStatePayload。
    ctx.send(1331, hgStatePayload(Date.now(), false, ctx.player), 0, uuid);
    const p = ctx.player;
    if (!p) return;
    const now = Date.now();
    // 1351 全量任务快照（162 行真配置）；顺手刷一次活跃度高水位，保证 F_HydCount 进度不滞后。
    hgHydTick(p, now);
    const panel = hgPanel(p, now);
    ctx.push(1351, panel, 0, 0);
    world.save();
    ctx.log('HG 1351 rows=' + panel.taskData.length + ' stage=' + panel.serProgress);
  },
  1336: (d, ctx, uuid) => {
    // r314 Stage 3+5：请求回包按 **type 粒度** 计入登录批去重。客户端冷启动 _init 会发 it:1/it:2 两次
    // ⇒ 两帧回包（与官服冷启动 1336×2 一致）；type=1/2 是两个独立页签（onSetGift1Red/2Red 各管一个），
    // 所以只把「本次请求的那个 type」标记为已覆盖，批里另一个 type 仍然补推（见 scheduleLoginBatch）。
    const ty = Number(d?.it ?? 1) === 2 ? 2 : 1;
    ctx.loginBatchGiftType?.add(ty);
    ctx.send(1336, hgGiftPayload(ty, Date.now(), false, ctx.player), 0, uuid);
  },
  1340: (_d, ctx, uuid) => ctx.send(1340, hgNewYearPayload(ctx.player), 0, uuid),
  1349: (_d, ctx, uuid) => ctx.send(1349, hgInvitePayload(), 0, uuid),
  // ---- 第 130 轮：回归活动 ReturnActivity 剩余 13 号（1332/1333/1335/1337/1338/1339/1341/1343/1345/1346/1347/1348/1350，只读）----
  // 1337/1338 复用 hgGiftPayload（2=充值档 HuiGuiActRYData / 1=货币档 HuiGuiActCQData），1350 复用 hgInvitePayload；
  // 1339 同时 push 一份 S2C_44（客户端预览分支读 this.reward.items）；1341/1347/1348 在 msgmap 里没有 resp
  // 类型（1348 连 req 都没登记），只能 ctx.ack —— 用 ctx.send 会 encode 失败丢帧，客户端回调面板卡死。
  1332: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1332, -1, uuid);
    const now = Date.now();
    hgHydTick(p, now);
    world.save();
    ctx.send(1332, hgSignPanel(p, now), 0, uuid);
  },
  1333: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1333, -1, uuid);
    const now = Date.now();
    const r = hgSign(p, d?.strValue, d?.intValue, now);
    if (!r.ok) {
      ctx.log('HG 1333 reject id=' + String(d?.strValue ?? '') + ' mode=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '-'));
      return ackCode(ctx, 1333, -1, uuid);
    }
    for (const a of parseAwards(r.item ?? '')) grantFwItem(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1333, { strs: [String(r.id ?? '')] }, 0, uuid);
    ctx.push(1332, hgSignPanel(p, now), 0, 0);
    pushHgReady(ctx, hgHydTick(p, now), now);
    ctx.log('HG 1333 sign id=' + r.id + ' mode=' + String(d?.intValue ?? ''));
  },
  1335: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1335, -1, uuid);
    const now = Date.now();
    const r = hgClaim(p, d?.str, now);
    if (!r.ok) {
      ctx.log('HG 1335 reject id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '-'));
      return ackCode(ctx, 1335, -1, uuid);
    }
    for (const a of r.awards ?? []) grantFwItem(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1335, { str: String(r.id ?? '') }, 0, uuid);
    // 客户端领完后不主动刷新，必须把本次已领行推 1342（status=3），否则按钮仍停在可领。
    if (r.row) ctx.push(1342, hgRowBody(p, r.row, now), 0, 0);
    pushHgReady(ctx, hgHydTick(p, now), now);
    ctx.log('HG 1335 claim id=' + r.id + ' awards=' + String(r.awards?.length ?? 0));
  },
  // r314 Stage 5：1337/1338 从「只读回整包」升级为**真领取**（否则 1336 开启态点亮红点后点领取领不到东西）。
  // 客户端 ReturnActivityLBView 点「领取」：货币档(it=1) 发 C2S_1338{str:id}、充值档(it=2) 发 C2S_1337{str:id}，
  // 两者回包都是整包 TuanBenGiftResp（客户端拿回包直接 showPanelData 刷新面板），所以结算后回最新整包。
  // 只结算免费档（currPrice==0），付费档由 sendRechargeById 走充值链路，这里拒绝并回 -1。
  1337: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hgGiftClaim(p, 2, d?.str);
    if (!p || !r.ok) {
      ctx.log('HG 1337 reject ' + (p?.name ?? '-') + ' id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '?'));
      return ctx.send(1337, hgGiftPayload(2, Date.now(), false, p), -1, uuid);
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants.map((g) => [g.tempId, g.count] as [string, number]) });
    world.save();
    ctx.send(1337, hgGiftPayload(2, Date.now(), false, p), 0, uuid);
    ctx.log('HG 1337 claim ' + p.name + ' id=' + String(d?.str ?? '') + ' grants=' + JSON.stringify(r.grants));
  },
  1338: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hgGiftClaim(p, 1, d?.str);
    if (!p || !r.ok) {
      ctx.log('HG 1338 reject ' + (p?.name ?? '-') + ' id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '?'));
      return ctx.send(1338, hgGiftPayload(1, Date.now(), false, p), -1, uuid);
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants.map((g) => [g.tempId, g.count] as [string, number]) });
    world.save();
    ctx.send(1338, hgGiftPayload(1, Date.now(), false, p), 0, uuid);
    ctx.log('HG 1338 claim ' + p.name + ' id=' + String(d?.str ?? '') + ' grants=' + JSON.stringify(r.grants));
  },
  1339: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1339, -1, uuid);
    // AC-008：it=2 预览（客户端 huigui_btn_02 只弹 S2C_44 已有 reward.items）：不扣费不发奖、不写台账。
    if (Number(d?.it ?? 0) === 2) {
      ctx.send(1339, { id: '', strs: (hgCJDrawPayload(0)).strs }, 0, uuid);
      ctx.push(44, hgCJRewardItemsPayload(), 0, 0);
      return;
    }
    const r = hgCJBuy(p, d?.it);
    if (!r.ok) {
      ctx.log('HG 1339 reject ' + p.name + ' it=' + String(d?.it ?? '-') + ' reason=' + (r.reason ?? '?') + ' gold=' + String(p.gold ?? 0));
      return ackCode(ctx, 1339, -1, uuid);
    }
    // 真扣真发：绑钻已在 hgCJBuy 内扣（10004）；奖励走 grantSignItems 真入包/钱包（与 2159 同口径）。
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    if (r.cost) pushGoldAll(ctx, p, 0);
    ctx.send(1339, { id: '', strs: r.strs }, 0, uuid);
    ctx.push(44, hgCJRewardItemsPayload(r.items), 0, 0);
    ctx.log('HG 1339 ok ' + p.name + ' it=' + String(d?.it ?? '-') + ' n=' + r.strs.length + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : '-') + ' gold=' + String(p.gold ?? 0) + ' items=' + r.items.map((x) => x[0] + 'x' + x[1]).join(','));
  },
  // 1341 兑换购买：req IntStrMsg{intValue=份数, strValue=行 id}，无 resp 类型（只能 ack）。
  // 客户端 code==0 才重发 1340 + 关面板 ⇒ 必须先真扣真发再回 0。
  1341: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1341, -1, uuid);
    const id = String(d?.strValue ?? '');
    const cur = hgDhCurrency();
    const snap = springBag0Snapshot(p, cur);
    const r = hgDhApply(p, id, d?.intValue);
    if (!r.ok) {
      ctx.log('HG 1341 fail id=' + id + ' n=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '?') +
        ' bag=' + String(r.bag ?? 0) + ' remain=' + String(r.remain ?? -1));
      return ackCode(ctx, 1341, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    springPushBag0Spend(ctx, cur, snap);
    world.save();
    ctx.log('HG 1341 ok id=' + id + ' n=' + r.count + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : '-') +
      ' remain=' + r.remain + ' bag=' + String(r.bag ?? 0) + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 1341, 0, uuid);
  },
  1343: (_d, ctx, uuid) => ctx.send(1343, hgDrawPayload(ctx.player), 0, uuid),
  1345: (_d, ctx, uuid) => ctx.send(1345, hgCJExchangeWindow(), 0, uuid),
  1346: (_d, ctx, uuid) => ctx.send(1346, hgSeverListPayload(), 0, uuid),
  1347: (_d, ctx, uuid) => ctx.ack(1347, uuid),
  1348: (_d, ctx, uuid) => ctx.ack(1348, uuid),
  1350: (_d, ctx, uuid) => ctx.send(1350, hgInvitePayload(), 0, uuid),
  // ---- 第 108 轮：跨服活动/战前红点 TeamFbActivityManager 族 2141/2143/2145/2147（只读红点）----
  // 由 S2C_1216（tbOpenPayload，已有 handler）getActivityOpen() 门槛拉起，四个号只推导布尔红点、不写存档。
  2141: (_d, ctx, uuid) => {
    ctx.send(2141, zqSignPayload(ctx.player), 0, uuid);
  },
  2142: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{strValue:id,intValue:0 补签}，resp=IdsMsg{strs:[id]}。
    // 第三个参数是 now，绝不能把 intValue 传进去：普通领取的 intValue 缺省为 0 会让窗口
    // 锚点回落到 1970 附近，2141 的 state 全错（补签也会被当作 1969 年窗口）。
    const r = zqClaim(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2142, -1, uuid);
    for (const [tid, n] of r.grants) grantFwItem(ctx, tid, n);
    world.save();
    ctx.send(2142, { strs: r.strs }, 0, uuid);
    ctx.log('ZHANQIAN 2142 claim id=' + r.id + ' grants=' + r.grants.length);
  },
  // 第 201 轮：2143/2145 由占位红点改成真表实现（ZhanQianTaskData 13 条 / Gift2 5 条 + Gift1 7 条）。
  2143: (_d, ctx, uuid) => {
    // HOT resp=RobotAccepttask。
    const panel = zqtPanel(ctx.player);
    ctx.send(2143, panel, 0, uuid);
    ctx.log('ZHANQIAN 2143 tasks=' + panel.robotTask.length);
  },
  2144: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{intValue:type,strValue:id} resp=RobotAccepttask（全量面板）。
    const r = zqtClaim(ctx.player, d?.strValue, d?.intValue);
    if (!r.ok || !r.panel) return ackCode(ctx, 2144, -1, uuid);
    let granted = 0;
    for (const [tid, n] of r.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(2144, r.panel, 0, uuid);
    ctx.log('ZHANQIAN 2144 claim id=' + r.id + ' grants=' + granted + '/' + r.awards.length);
  },
  2149: (d, ctx, uuid) => {
    // HOT req=IntMsg{it:点数} resp=FundInfo；1 点 = ZhanQianConstData.buyHuoYueDu 首位（实测 5）绑金，扣 p.gold。
    const pl = ctx.player;
    const r = zqPassBuy(pl, d?.it);
    if (!r.ok) {
      ctx.log('ZHANQIAN 2149 reject ' + String(r.reason ?? 'unknown') + ' want=' + String(d?.it ?? '-'));
      return ackCode(ctx, 2149, -1, uuid);
    }
    world.save();
    if (r.cost > 0 && pl) {
      // 10003/10004 都映射 p.gold（index.ts:1449 同口径），扣款后必须回读余额，否则 HUD 不动。
      pushAttrs(ctx, String(pl.id ?? ''), [
        { key: 10003, value: String(pl.gold ?? 0) },
        { key: 10004, value: String(pl.gold ?? 0) },
      ], 0);
    }
    const body = zqPassPayload(pl);
    ctx.send(2149, body, 0, uuid);
    ctx.log('ZHANQIAN 2149 buy points=' + r.points + ' cost=' + r.cost + ' count=' + body.count + ' cap=' + r.max);
  },
  // ---- 第 109 轮：平台活动数据 ActManager / WX-Alipay-DX 族 773/777/824/828（只读，见 server/src/platformactivities.ts）----
  // ActManager._init 按 platform/pcPlatform 互斥分支拉起；四号均无请求体，只读状态不写存档。
  773: (_d, ctx, uuid) => ctx.send(773, wxActivitiesPayload(ctx.player), 0, uuid),
  777: (_d, ctx, uuid) => ctx.send(777, dxActivitiesPayload(ctx.player), 0, uuid),
  824: (_d, ctx, uuid) => ctx.send(824, alipayActivitiesPayload(ctx.player), 0, uuid),
  828: (_d, ctx, uuid) => ctx.send(828, alipayPcRewardPayload(ctx.player), 0, uuid),

  1363: (d, ctx, uuid) => ctx.send(1363, daTingRolePayload(), 0, uuid),
  1371: (_d, ctx, uuid) => ctx.send(1371, corraListPayload(), 0, uuid),
  1372: (d, ctx, uuid) => ctx.send(1372, corraActivatePayload(d?.str), 0, uuid),
  1373: (d, ctx, uuid) => ctx.send(1373, corraCarryPayload(d?.str), 0, uuid),
  // ---- 第 203 轮：愚人节星耀寻宝 1857/1858/1859 + 909 族实化（真实台账 server/src/aprilfools.ts）----
  // 九号共用 XunBaoInfo。
  // starLv/starNum/leijiReward 来自 p.af 台账；九宫格与宝箱仍是占位（见模块头注释）。
  909: (_d, ctx, uuid) => {
    ctx.send(909, afBody(ctx.player), 0, uuid);
  },
  910: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 910, -1, uuid);
    const c = afLeijiClaim(p, d?.str);
    if (!c.ok) {
      ctx.log('APRILFOOLS 910 reject ' + String(d?.str ?? '') + ' ' + String(c.reason ?? ''));
      return ackCode(ctx, 910, -1, uuid);
    }
    let granted = 0;
    if (c.row?.item && grantFwItem(ctx, c.row.item[0], c.row.item[1])) granted++;
    world.save();
    ctx.send(910, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 910 claim id=' + String(c.row?.id ?? '') + ' grants=' + granted + ' sum=' + c.state.sum);
  },
  912: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 912, -1, uuid);
    const plan = afDrawPlan(d?.it1);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 912 reject count=' + String(d?.it1 ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 912, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 912 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 912, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(912, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 912 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum + ' starNum=' + dr.state.starNum);
  },
  913: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 913, -1, uuid);
    const plan = afDrawPlan(d?.it);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 913 reject count=' + String(d?.it ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 913, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 913 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 913, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(913, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 913 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum);
  },
  914: (_d, ctx, uuid) => {
    ctx.send(914, afBody(ctx.player), 0, uuid);
  },
  // 1857 升星（星满后 confirm）；1858 拉状态；1859 星耀寻宝抽取 Int2Msg{it1:1|10,it2:skip}
  1857: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1857, -1, uuid);
    const plan = afStarPlan(p);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 1857 reject lv=' + plan.lv + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1857, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 1857 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1857, -1, uuid);
    }
    const up = afStarApply(p);
    world.save();
    ctx.send(1857, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 1857 starup ' + plan.lv + '->' + up.state.starLv + ' left=' + up.state.starNum);
  },
  1858: (_d, ctx, uuid) => {
    ctx.send(1858, afBody(ctx.player), 0, uuid);
  },
  1859: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1859, -1, uuid);
    const plan = afDrawPlan(d?.it1);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 1859 reject count=' + String(d?.it1 ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1859, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 1859 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1859, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(1859, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 1859 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum + ' starNum=' + dr.state.starNum);
  },
  // ---- 第 113 轮：春节转盘 SpringPrizeDrawDlg 族 738/740/741/742（只读，见 server/src/springprize.ts）----
  // 738/741 是 bodyless；742 回调读 IdMsg.str；740 换大奖无回调。740/742 的 resp 仅在
  // MessageProto 枚举出现、client-hot 无 S2C_740/S2C_742 业务引用，不计入「已下发」口径。
  738: (_d, ctx, uuid) => ctx.send(738, zhuanPanPayload(), 0, uuid),
  740: (d, ctx, uuid) => ctx.send(740, prizeIdPayload(d), 0, uuid),
  741: (_d, ctx, uuid) => ctx.send(741, zhuanPanResetPayload(), 0, uuid),
  742: (d, ctx, uuid) => ctx.send(742, prizeIdPayload(d), 0, uuid),
  // ---- 第 114 轮：国庆寻宝 ElevenXunBaoView 族 1441/1442/1443/1444/1445（只读，见 server/src/elevenxunbao.ts）----
  // 1441/1445 bodyless；1442/1443/1444 带请求体但回包 XunBaoInfo 有标量字段，
  // 统一 ctx.send(id,payload,0,uuid)，不用 ackCode（ackCode 会丢回包体）。
  1441: (_d, ctx, uuid) => ctx.send(1441, elevenXunBaoPayload(), 0, uuid),
  1442: (_d, ctx, uuid) => ctx.send(1442, elevenXunBaoPayload(), 0, uuid),
  1443: (_d, ctx, uuid) => ctx.send(1443, elevenXunBaoPayload(), 0, uuid),
  1444: (_d, ctx, uuid) => ctx.send(1444, elevenXunBaoPayload(), 0, uuid),
  1445: (_d, ctx, uuid) => ctx.send(1445, elevenXunBaoPayload(), 0, uuid),
  // ---- 第 115 轮 / 第 228 轮：春节巅峰榜 SpringPeakRankSubView 族 2042/2044/2047（见 server/src/springpeak.ts）----
  // 2044/2047 的 HOT 表只有 req(IdMsg) 没有 resp ⇒ 结果只能靠帧头 code（ackCode(0/-1)），正文恒空。
  // 2042 的 taskId/taskScore/taskStatus 现在取真台账：hd_chongqian 用 476 累计充值 rmb，
  // hd_costgold 因仓库无「累计消耗货币」台账恒 0（标 unwired，不编造）。
  2042: (d, ctx, uuid) => ctx.send(2042, springRankPayload(d?.str, Date.now(), ctx.player, world.allPlayers()), 0, uuid),
  2044: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2044, -1, uuid);
    const id = String(d?.str ?? '');
    const r = springPeakTaskClaim(p, id);
    if (!r.ok) {
      ctx.log('SPRING 2044 fail id=' + id + ' reason=' + (r.reason ?? '?') + ' need=' + String(r.row?.need ?? 0) +
        ' progress=' + String(r.progress ?? 0) + ' source=' + String(r.source ?? '?'));
      return ackCode(ctx, 2044, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    ctx.log('SPRING 2044 ok id=' + (r.row?.id ?? '') + ' need=' + String(r.row?.need ?? 0) +
      ' progress=' + String(r.progress ?? 0) + ' source=' + String(r.source ?? '?') + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 2044, 0, uuid);
  },
  2047: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2047, -1, uuid);
    const rank = String(d?.str ?? '');
    const r = springPeakGiftGrant(p, rank);
    if (!r.ok) {
      ctx.log('SPRING 2047 fail rank=' + rank + ' reason=' + (r.reason ?? '?'));
      return ackCode(ctx, 2047, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    ctx.log('SPRING 2047 ok rank=' + rank + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 2047, 0, uuid);
  },
  // ---- 第 173 轮：春节伤害榜 749 + 巅峰榜礼包态 2046（见 server/src/springharm.ts）----
  // 749 双表都要回真榜：SpringHarmDlg 裸 .sort() 且 rank>100 点奖会崩，helper 保证非空、rank 1..100，
  // 真人 playerInfo 走 viewPlayerOf，机器人整字段省略（{} 会让 UserModelComp.showPlayer 解 playerMsg.race 崩）。
  749: (_d, ctx, uuid) => {
    ctx.send(749, springHarmBody(ctx, liveCtxs, true), 0, uuid);
  },
  2046: (_d, ctx, uuid) => {
    ctx.send(2046, springPeakGiftPayload(ctx.player), 0, uuid);
  },
  // ---- 第 116 轮：外域活动 WYHD 族 1571/1576/1579/1587（纯读状态查询，见 server/src/wyhd.ts）----
  // 1571/1576/1579 无请求体；1587 带 IntMsg{it:配置id}（客户端传 1）。四个都回完整 payload，
  // 用 ctx.send（不是 ackCode）。time/endTime/hdEndTime 一律绝对毫秒（登录 serverTime=Date.now()）。
  1571: (_d, ctx, uuid) => ctx.send(1571, signPayload(ctx.player), 0, uuid),
  1579: (_d, ctx, uuid) => ctx.send(1579, dailyPayload(ctx.player), 0, uuid),
  // ---- 第 131 轮：外域活动 WYHD 剩余 10 号（1572/1573/1574/1577/1578/1581/1582/1583/1585/1588）----
  // 语义（batch28b 更新）：1572/1574/1585 已真发奖；1577/1581/1582/1583 本批补真发奖
  // （AC-001~004，helper 返 items 走 grantSignItems），台账照常落盘防重领；面板状态仍自洽。
  // 回调式接口（客户端 sendMsgCallBack）：1572/1573/1574/1581/1582/1583/1585 必须带请求 uuid 回。
  // 1577/1588 走 sendMsg + addEvent，但也照常带 uuid（sendMsgCallBack 兼容）。
  1572: (d, ctx, uuid) => {
    const r = signClaimPayload(ctx.player, d?.strValue, d?.intValue);
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    if (r.first) world.save();
    ctx.send(1572, { id: r.id, strs: r.strs }, 0, uuid);
    if (r.first) ctx.send(1571, signPayload(ctx.player), 0, 0);
  },
  1578: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = passBuyPayload(p, d?.it);
    if (!r.ok && r.reason === 'money') return ctx.send(20, { errorNum: -1, param: ['货币不足'] }, 0, uuid);
    // 第 19Z 轮：货币推送必须在应答帧**之后**（客户端回调表按 uuid 单次消费、不校验 msgId，
    // 15 先到会抢走 1578 的回调）。pushMoneyAll 本身已恒发 uuid=0，这里顺带把顺序摆正。
    ctx.send(1578, r.body, 0, uuid);
    if (r.ok) {
      pushMoneyAll(ctx, p, 0);
      world.save();
    }
  },
  // 1581 的 HOT 表没有 resp 类型（msgmap.resp 为 undefined），带包体会 encode 失败：
  // 客户端 S2C_1581 监听器只判 code、不读 body，因此用 ctx.push 回空帧。
  1581: (d, ctx, uuid) => {
    const r = dailyClaimPayload(ctx.player, d?.str);
    // batch28b AC-002：真发奖走 grantSignItems；客户端 upAward 只判 code，不发 S2C_32，仍回空帧。
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    if (r.strs.length) world.save();
    ctx.push(1581, null, 0, uuid);
    // 第 189 轮 Batch-A6：领取后台账（p.wyhd.daily）变化 ⇒ 重算每日红点；全领完 status=0（客户端不点亮）。
    if (r.strs.length) {
      const wyhdRed = apWyhdDailyRedPush(ctx.player);
      if (wyhdRed.ok) ctx.send(1580, wyhdRed.payload, 0, 0);
    }
  },
  1582: (_d, ctx, uuid) => {
    const r = dailyWeekPayload(ctx.player);
    // batch28b AC-003：真发奖走 grantSignItems；客户端 upAwardWeek 按配置自弹奖励面板，
    // 服务端绝不发 S2C_32（避免双弹）；helper 已做幂等门槛，重复调用 items 为空。
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    world.save();
    ctx.send(1582, { strs: r.strs }, 0, uuid);
  },
  1583: (d, ctx, uuid) => {
    const r = advClaimPayload(ctx.player, d?.str);
    // batch28b AC-004：真发奖走 grantSignItems；客户端领奖回执只判 code，不发 S2C_32。
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    world.save();
    ctx.send(1583, { str: r.str }, 0, uuid);
    // 第 189 轮 Batch-A6：领取后该探险行 status 由 1 变 3，必须单独推 1584
    //（1583 的回调客户端只判 code，不会自己改行状态；行状态唯一来源是 1586 全量 / 1584 单行）。
    // 前置：id 已在 maoxianInfo 里 = 登录时 1586 已到，否则这一帧被静默丢弃（无害）。
    const advRow = apWyhdAdvRowPush(ctx.player, r.str);
    if (advRow.ok) ctx.send(1584, advRow.payload, 0, 0);
  },
  1585: (_d, ctx, uuid) => {
    const r = signAllPayload(ctx.player);
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    if (r.count > 0) world.save();
    ctx.send(1585, { it: r.it }, 0, uuid);
    if (r.count > 0) ctx.send(1571, signPayload(ctx.player), 0, 0);
  },
  1662: (_d, ctx, uuid) => ctx.send(1662, tbcGuiNaRankPayload(ctx.player, world.allPlayers(), false), 0, uuid),
  1665: (_d, ctx, uuid) => ctx.send(1665, tbcGuiNaRankPayload(ctx.player, world.allPlayers(), true), 0, uuid),
  // ---- 半周年活动（HalfYear，server/src/halfyear.ts）第 101 轮：1311–1330 二十号 ----
  // 三套换皮活动里只有半周年带真实领取：签到/累计签到/战令/礼包/兑换/翻牌全部落 p.halfyear。
  // 1319/1325/1326/1328/1329 是结构桩（客户端没有 1319/1325/1326 的调用点，1328 只借它刷新 1313）。
  1311: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1311, -1, uuid);
    ctx.send(1311, hyQdPayload(p), 0, uuid);
  },
  // 1312 领签到 {strValue:HalfYearSignedData.id, intValue:0 每日档 / 1 累计档}
  //      -> IntStrs{id:档位(0/1), strs:已领 id}；客户端用 id 决定去哪个表查奖励
  1317: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1317, -1, uuid);
    ctx.send(1317, hyExchangePayload(p), 0, uuid);
  },
  // 1318 兑换 {intValue:数量, strValue:兑换 id}（msgmap 没有 resp 类型，只回空 ack 帧）
  1319: (_d, ctx, uuid) => ctx.send(1319, actIntPayload(), 0, uuid),
  // 1320 翻牌面板 ZhuanPanInfo（35 格 + 大奖格 18）
  1320: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1320, -1, uuid);
    ctx.send(1320, hyZhuanPayload(p), 0, uuid);
  },
  // 1321 大奖列表 IntStrMsgList（HalfYearZhuanPanPrizeData 15 档 + 已获得次数）
  1321: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1321, -1, uuid);
    ctx.send(1321, hyPrizeListPayload(p), 0, uuid);
  },
  // 1322 选大奖 {str:大奖 id} -> IdMsg{str}
  1322: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1322, -1, uuid);
    const id = String(d?.str ?? '');
    const r = hyChooseBig(p, id);
    if (r.ok) world.save();
    ctx.send(1322, { str: r.ok ? id : '' }, r.ok ? 0 : -1, uuid);
    ctx.log("HALFYEAR BIG PRIZE " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  // 1323 重置一轮 -> IntMsg{it:新一轮轮次}
  1323: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1323, -1, uuid);
    const r = hyResetRound(p);
    world.save();
    ctx.send(1323, { it: r.lun }, 0, uuid);
    ctx.log("HALFYEAR RESET ROUND " + p.name + " lun=" + r.lun);
  },
  // 1324 翻一格 {it:pos} -> IdMsg{str:奖励 id}（'18' = 大奖格）；命中时同时推 S2C_44 奖励弹窗
  1324: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1324, -1, uuid);
    const pos = Number(d?.it) || 0;
    if (pos <= 0) return ctx.send(1324, null, -1, uuid);
    const cost = hyFlipCost();
    const drawn = p.halfyear?.flipped?.[String(pos)];
    if (!drawn && countItem(p, cost.tempId) < cost.count) {
      ctx.send(1324, null, -1, uuid);
      ctx.log("HALFYEAR FLIP REJECT " + p.name + " pos=" + pos + " cost=" + cost.tempId);
      return;
    }
    const r = hyFlip(p, pos);
    if (!r.ok) return ctx.send(1324, null, -1, uuid);
    if (!r.already) {
      consumeItems(p, [cost]);
      grantSignItems(ctx, p, { items: r.items });
      if (r.items.length) ctx.push(44, { weidu: 0, items: r.items.map(([tempId, count]) => ({ tempId, uuid: '', count })) });
      world.save();
    }
    ctx.send(1324, { str: r.awardId }, 0, uuid);
    ctx.log("HALFYEAR FLIP " + p.name + " pos=" + pos + " award=" + r.awardId);
  },
  // 1325 藏品任务 Accepttask（结构桩：客户端没有调用点）
  1325: (_d, ctx, uuid) => ctx.send(1325, hyCangPinTaskPayload(), 0, uuid),
  // 1326 任务奖励回显 IntStrMsg（结构桩）
  1328: (d, ctx, uuid) => {
    const body = buyPassPoints(ctx, 'HALFYEAR', 1328, d?.it, hyPassBuy, hyPassPayload);
    if (!body) return ackCode(ctx, 1328, -1, uuid);
    ctx.send(1328, body, 0, uuid);
    ctx.push(1313, body, 0, 0);
  },
  // 1329 活动开关 IntMsg{it:1}
  1329: (_d, ctx, uuid) => ctx.send(1329, hyOpenPayload(), 0, uuid),
  // ==== 第 125 轮：半周年集卡（藏品）抽奖 1881 / 1882 / 1886 ====
  // 语义、权重归一化与诚实边界见 server/src/halfyearcangpin.ts 顶部。
  // 1881 面板（HalfYearManager.initData 主动拉取，请求无包体）-> FuWenChouJiangInfo
  //   prizeList 至少一条：客户端 setSplash 直接读 prizeList[0].totalCount，无判空。
  1881: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1881, hcBlankInfo(), -1, uuid);
    ctx.send(1881, hcInfoPayload(p), 0, uuid);
    ctx.log('HYCANP 1881 ' + p.name);
  },
  // 1882 抽奖 Int2StrMsg{strValue:奖池 id, intValue:1=十连, intValue2:0 免费/1 广告/2 绑金/3 绑钻}
  //   -> FuWenChouJiangRes；成功时 itemList 必须非空，否则客户端动画不播且按钮停在禁用态。
  1882: (d, ctx, uuid) => {
    const p = ctx.player;
    const poolId = String(d?.strValue ?? '1');
    const ten = Number(d?.intValue ?? 0) === 1;
    const kind = Number(d?.intValue2 ?? 0);
    if (!p) {
      return ctx.send(1882, {
        zhjCount: 0, zhaoHuanCount: 0, freeCount: 0, adCount: 0, prizeId: poolId,
        itemList: [], bindGoldCount: 0, csCount: 0, totalCount: 0, todayCount: 0,
      }, -1, uuid);
    }
    const r = hcDraw(p, poolId, ten, kind);
    if (!r.ok) {
      ctx.send(1882, r.body, -1, uuid);
      ctx.log('HYCANP 1882 REJECT ' + p.name + ' kind=' + kind + ' ten=' + (ten ? 1 : 0) + ' why=' + r.reason);
      return;
    }
    for (const [tid, n] of r.awards) addCangPinItem(ctx, tid, n);
    world.save();
    ctx.send(1882, r.body, 0, uuid);
    ctx.log('HYCANP 1882 ' + p.name + ' kind=' + kind + ' times=' + r.times
      + ' total=' + Number((r.body as any).totalCount ?? 0) + ' money=' + r.costMoney + ' gold=' + r.costGold);
  },
  // 1886 领取累计档位 IdMsg{str:HalfYearCangPinRewardData.id} -> FuWenChouJiangInfo。
  //   已领视为成功（幂等，不再发奖）；未达标/非法 id 回 -1，客户端只判 code。
  1886: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ctx.send(1886, hcBlankInfo(), -1, uuid);
    const r = hcClaim(p, id);
    if (!r.ok) {
      ctx.send(1886, hcInfoPayload(p), -1, uuid);
      ctx.log('HYCANP 1886 REJECT ' + p.name + ' id=' + id + ' why=' + r.reason);
      return;
    }
    if (!r.already) {
      for (const [tid, n] of r.items) addCangPinItem(ctx, tid, n);
      world.save();
    }
    ctx.send(1886, hcInfoPayload(p), 0, uuid);
    ctx.log('HYCANP 1886 ' + p.name + ' id=' + id + (r.already ? ' already' : ' ok'));
  },
  // ==== 第 86 轮：英雄纪元 heroJiYuan（14 号 C2S + 1554/1555 两条只推号）====
  // 语义、六条载荷不变量与诚实边界见 server/src/herojiyuan.ts 顶部。
  // 第 228 轮：1549/1550/1551/1552/1553 走真存档（p.hjy），扭蛋与兑换真扣真发；
  // 1542/1544/1546/1556 仍是只回 code 的既存缺口（见 herojiyuan.ts 文件头「既存缺口」）。
  1521: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1521, fateSigninPayload(p), 0, uuid);
    // 1531 是「活动页 / 兑换页开关」，客户端只在推送里收（FateActManager 监听 S2C_1531）
    ctx.push(1531, fateActStatePayload(p), 0, 0);
  },
  // 1522 IntStrMsg{strValue:签到表 id, intValue:0 = 看广告补签} -> IntStrs{id, strs}
  // 客户端 getPanelReward 先判 0==code，再用 strs 里每个 id 查 FateSingInData.item 拼奖励面板，
  // 所以 strs 必须是**签到表 id**；失败回 code=-1（不会弹空奖励面板）。
  1522: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateSigninClaim(p, d?.strValue, Number(d?.intValue ?? -1) === 0);
    if (!p || !r.ok) {
      ctx.send(1522, { id: r.id, strs: [] }, -1, uuid);
      // 第 20O 轮：拒绝也要留痕（旧实现只回 -1，日志里看不出「同一天又领一次」还是「未来档」）。
      ctx.log('FATE SIGNIN REJECT ' + (p?.name ?? '-') + ' id=' + String(d?.strValue ?? '') + ' why=' + r.code);
      return;
    }
    grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1522, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("FATE SIGNIN " + p.name + " id=" + r.id + (r.makeup ? ' makeup' : '') + " claimed=" + (p.fate?.signinClaimed ?? []).length);
  },
  1523: (_d, ctx, uuid) => ctx.send(1523, fateQipanPayload(ctx.player), 0, uuid),
  // 1524 IntMsg{it:1 普通骰 / 2 定制骰} -> IntMsg{it}
  // 客户端 onDiceBackBtn 只在 0==code 时把 it 存成 diceType 并播动画，落点由客户端算完走 1525 上报，
  // 第 20O 轮改：**没有骰子就回 -1**（旧实现没骰子也回 0 并放行 ⇒ 任何人都能无限投掷，
  // 客户端按钮置灰只是视觉，点击照样发帧）。骰子来源 = FateChessboardRwData 的 F_EverydaySignin 任务
  // （每日签到 → I0120029 x1）+ 副本任务，见 1533/1534。
  1524: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanDice(p, d?.it);
    if (!p) return ackCode(ctx, 1524, -1, uuid);
    if (!r.ok) {
      ackCode(ctx, 1524, -1, uuid);
      ctx.log('FATE QIPAN DICE REJECT ' + p.name + ' it=' + Number(d?.it ?? 0) + ' need=' + (r.cost[0]?.tempId ?? '-'));
      return;
    }
    if (r.cost.length && consumeItems(p, r.cost)) {
      for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
      world.save();
    }
    ctx.send(1524, { it: r.it }, 0, uuid);
    ctx.log('FATE QIPAN DICE ' + p.name + ' it=' + r.it + ' pay=' + (r.cost[0] ? r.cost[0].tempId + 'x' + r.cost[0].count : '-'));
  },
  // 1525 Int3Msg{it1:diceType, it2:落点(1 基), it3:是否绕圈}：只有 req 类型，落点记账后推 1525。
  // （FateActManager 的 dealMsg_1523 不带参数，只重算棋盘红点，所以推什么载荷都安全。）
  1525: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanMove(p, d?.it1, d?.it2, d?.it3);
    if (p) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
    }
    ctx.push(1525, { it1: r.dice, it2: r.pos + 1, it3: r.loops > 0 ? 1 : 0 }, 0, 0);
    ctx.log("FATE QIPAN MOVE " + (p?.name ?? "-") + " -> " + (r.pos + 1) + " loops=" + r.loops
      + " got=" + r.grants.map((g) => g[0] + "x" + g[1]).join(","));
  },
  // 1526 Int2Msg{it1:惊喜格(1 基), it2:额外步数}：同样只有 req 类型，只回空 ack。
  1526: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanSurprise(p, d?.it1, d?.it2);
    if (p) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
    }
    ctx.ack(1526, uuid);
    ctx.log("FATE QIPAN SURPRISE " + (p?.name ?? "-") + " -> " + (r.pos + 1) + " +" + r.steps);
  },
  1533: (_d, ctx, uuid) => ctx.send(1533, fateTaskPayload(ctx.player), 0, uuid),
  // 1534 IntStrMsg{strValue:任务 id} -> IntStrMsg{strValue, intValue:status}；成功推 1532（3 = 已领取）。
  1534: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateTaskClaim(p, d?.strValue);
    if (p && r.ok) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
      ctx.push(1532, fateTaskPush(r.id, r.status), 0, 0);
      ctx.log("FATE TASK CLAIM " + p.name + " task=" + r.id);
    }
    ctx.send(1534, { strValue: r.id, intValue: r.status }, r.ok ? 0 : -1, uuid);
  },
  1535: (_d, ctx, uuid) => ctx.send(1535, fateMibaoPayload(ctx.player), 0, uuid),
  // 1536 IntsStrsMsg{strValue1..4, intValue1:轮次}：只有 req 类型。**成功必须推 1536**
  // （客户端监听 S2C_1536：0==code 时清空 selectIdArr 并重发 1535 切到开箱界面）。
  1536: (d, ctx, uuid) => {
    const ids = [d?.strValue1, d?.strValue2, d?.strValue3, d?.strValue4].map((x) => String(x ?? ''));
    const lunci = Number(d?.intValue1 ?? 1);
    const r = fateMibaoPick(ctx.player, ids, lunci);
    if (!r.ok) {
      ackCode(ctx, 1536, -1, uuid);
      ctx.log("FATE MIBAO PICK REJECT " + (ctx.player?.name ?? "-") + " code=" + r.code + " ids=" + ids.join(","));
      return;
    }
    world.save();
    ctx.push(1536, { strValue1: '', strValue2: '', strValue3: '', strValue4: '', intValue1: lunci }, 0, 0);
    ctx.log("FATE MIBAO PICK " + (ctx.player?.name ?? "-") + " sel=" + r.sel.join(","));
  },
  1537: (d, ctx, uuid) => {
    const r = fateMibaoReset(ctx.player, d?.it);
    if (r.ok) world.save();
    ackCode(ctx, 1537, r.ok ? 0 : -1, uuid);
  },
  // 1538 Int2Msg{it1:轮次, it2:箱号} -> IdMsg{str:奖励道具 id}
  // 客户端回调签名是 (t, e)：t = 正文（读 t.str）、e = code，所以正文必须带 str。
  1538: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateMibaoOpen(p, d?.it1, d?.it2);
    if (!p || !r.ok) {
      ctx.send(1538, { str: '' }, -1, uuid);
      ctx.log("FATE MIBAO OPEN REJECT " + (p?.name ?? "-") + " code=" + r.code);
      return;
    }
    if (r.cost.length && consumeItems(p, r.cost)) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1538, { str: r.itemId }, 0, uuid);
    ctx.log("FATE MIBAO OPEN " + p.name + " box=" + Number(d?.it2 ?? 0) + " item=" + r.itemId);
  },
  // ---- 团本活动 TuanBen（第 88 轮：TBActivity 家族 1201–1216，服务端语义见 server/src/tuanben.ts）----
  // 1201 签到面板 QDInfo：awards[].qdIndex 是 TbSignData.day，leiJiAwards[].id 是 TbSignRewardData.id。
  1481: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1481, -1, uuid);
    ctx.send(1481, tbcSignPayload(p), 0, uuid);
  },
  // 1482 领签到：{strValue:id, intValue:0 每日档 / 1 累计档} -> IdStrs{id, strs}（id '0' = 每日档）
  1482: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcSignClaim(p, String(d?.strValue ?? ''), Number(d?.intValue ?? 0));
    if (!p || !r.ok) {
      ctx.send(1482, { id: 0, strs: [] }, -1, uuid);
      ctx.log("TBC SIGN REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1482, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("TBC SIGN " + p.name + " id=" + r.id);
  },
  // 1483 通行证面板 FundInfo：list[].it1 = TBCPassData.id，it2 普通档 / it3 高级档（0 未达成 / 1 可领 / 2 已领）
  1485: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcPassBuy(p, Number(d?.it ?? 0));
    if (!p || !r.ok) return ackCode(ctx, 1485, -1, uuid);
    world.save();
    ctx.send(1485, tbcPassPayload(p), 0, uuid);
    ctx.log("TBC PASS BUY " + p.name + " cost=" + r.cost + " count=" + r.count);
  },
  // 1486 礼包列表：{it:0 TBCGift1Data / 1 TBCGift2Data} -> IntStrMsgList（strValue=礼包 id、intValue=已购次数）
  1488: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1488, -1, uuid);
    ctx.send(1488, tbcExchangePayload(p), 0, uuid);
  },
  // 1489 兑换：{intValue:数量, strValue:TBCExchangeData.id} ->（无 resp 类型，只回 code）
  1490: (_d, ctx, uuid) => {
    ctx.send(1490, { it: 0 }, 0, uuid);
  },
  // 1491 年兽入侵面板 NianShouInfo：donate / nianshouHp 是百分比，remainingTime 是毫秒
  1491: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1491, -1, uuid);
    ctx.send(1491, tbcNianPayload(p), 0, uuid);
  },
  // 1492 进年兽副本：无 req / 无 resp，只回空 ack（客户端判 code 后关界面）
  1492: (_d, ctx, uuid) => {
    // Batch26F TC-016：每日上限校验（TBCConstData.killNianShowCount=1）。
    // 客户端 button_join 只判 code==0 关界面，超限必须回负码（ackCode -1），且不累加、不 save。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1492, -1, uuid);
    const used = tbcNianEnter(p);
    if (used < 0) {
      ctx.log('TBC NIAN ENTER REJECT ' + p.name + ' enter=' + (p.tbc?.enter ?? 0));
      return ackCode(ctx, 1492, -1, uuid);
    }
    world.save();
    ctx.log('TBC NIAN ENTER ' + p.name + ' enter=' + used);
    ctx.ack(1492, uuid);
  },
  // 1493 捐献：{it:道具个数} -> IntMsg{it:新的捐献百分比}
  1493: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcNianDonate(p, Number(d?.it ?? 0));
    if (!p || !r.ok) {
      ctx.send(1493, { it: Math.round(p ? (p.tbc?.donate ?? 0) : 0) }, -1, uuid);
      ctx.log("TBC DONATE REJECT " + (p?.name ?? "-") + " why=" + (r.reason ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1493, { it: r.donate }, 0, uuid);
    ctx.log("TBC DONATE " + p.name + " percent=" + r.donate + " gained=" + r.gained);
  },
  // 1494 年兽排行 ArenaRankInfo
  1494: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1494, -1, uuid);
    ctx.send(1494, tbcRankPayload(p), 0, uuid);
  },
  // 1497 打开年兽木桩房（MzTeam，复用 fubenroom 的木桩队伍）
  1689: (_d, ctx, uuid) => ctx.send(1689, { it: 0 }, 0, uuid),
  // 1705 累充礼包列表 RobotAccepttask（无请求体）
  916: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 916, -1, uuid);
    ctx.send(916, labourSignedPayload(p), 0, uuid);
  },
  // 917 领签到 IntStrMsg{strValue:id} -> IntStrs{id, strs}（客户端拿 strs 反查 LabourDaySignedData.item）
  917: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 917, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = labourSign(p, id);
    if (!r.ok) {
      ctx.send(917, null, -1, uuid);
      ctx.log("LABOUR SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(917, { id: 1, strs: r.strs }, 0, uuid);
    ctx.push(916, labourSignedPayload(p));
    ctx.log("LABOUR SIGN " + p.name + " id=" + id);
  },
  // 918 战令面板 FundInfo（status 0 未购 / 1 已购；count 是当前活跃度）
  920: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 920, -1, uuid);
    const gap = Number(d?.it ?? 0);
    const r = labourHydBuy(p, gap, p.gold ?? 0);
    if (r.ok && r.cost > 0) { p.gold = Math.max(0, (p.gold ?? 0) - r.cost); addDiamondSpent(p, r.cost); }
    if (r.ok) world.save();
    ctx.send(920, labourPassPayload(p), r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(918, labourPassPayload(p));
    ctx.log("LABOUR VIT " + p.name + " gap=" + gap + " ok=" + (r.ok ? 1 : 0) + " cost=" + r.cost);
  },
  // 921 礼包已购次数 IntMsg{it:0 LabourDayGiftData / 1 LabourDayHonorGiftData} -> IntStrMsgList
  923: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 923, -1, uuid);
    ctx.send(923, labourExchangePayload(p, countItem(p, labourFuId())), 0, uuid);
  },
  // 924 兑换 IntStrMsg{intValue:数量, strValue:兑换 id}；HOT 表没有 resp 类型 → 只回空 ack
  924: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 924, -1, uuid);
    const fu = labourFuId();
    const has = countItem(p, fu);
    const id = String(d?.strValue ?? '');
    const r = labourExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 924, -1, uuid);
      ctx.log("LABOUR EX REJECT " + p.name + " id=" + id + " fu=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: fu, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 924, 0, uuid);
    ctx.push(923, labourExchangePayload(p, countItem(p, fu)));
    ctx.log("LABOUR EX " + p.name + " id=" + id + " cost=" + r.cost);
  },
  // 926 寻宝面板 TanBaoInfo（tanBaoJiangChi 覆盖当前轮 treasureType 的每一行奖池）
  926: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 926, -1, uuid);
    ctx.send(926, labourXunBaoPayload(p), 0, uuid);
  },
  // 927 寻宝 IntMsg{it:1 单抽 / 10 十连} -> TanBaoInfo（items 回本次奖励，客户端 showRewadr 直接弹）
  927: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 927, -1, uuid);
    const times = Number(d?.it ?? 0) >= 10 ? 10 : 1;
    const cost = labourXunBaoCost(times >= 10);
    const need = cost.reduce((a, [, n]) => a + n, 0);
    const has = cost.length ? countItem(p, cost[0][0]) : 0;
    const r = labourXunBaoDraw(p, times, has);
    if (!r.ok || has < need) {
      ctx.send(927, labourXunBaoPayload(p), -1, uuid);
      ctx.log("LABOUR XB REJECT " + p.name + " times=" + times + " has=" + has + " need=" + need);
      return;
    }
    for (const [tid, n] of r.need) consumeItems(p, [{ tempId: tid, count: n }]);
    grantSignItems(ctx, p, { items: r.items.map((i) => [i.tempId, i.count] as [string, number]) });
    world.save();
    ctx.send(927, r.payload, 0, uuid);
    ctx.push(926, r.payload);
    // 第 189 轮 Batch-A7：928 十连结果（客户端 items[0] / 轮次 / 奖池 id 都是硬读，直接复用真实抽奖载荷）
    if (times >= 10) ctx.push(928, r.payload, 0, 0);
    ctx.log("LABOUR XB " + p.name + " times=" + times + " items=" + r.items.length);
  },
  // 1763 循环礼包列表 RobotAccepttask（LabourDayGift3Data）
  581: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const ver = Number(d?.it ?? 0) || 0;
    const plan = xyLvPlan(p, ver);
    if (!plan.ok || !xyCanAfford(p, plan.items, countItem) || !consumeItems(p, plan.items)) {
      ctx.log('XUNLIAN 581 REJECT ' + p.name + ' ver=' + String(ver) + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items));
      return ackCode(ctx, 581, -1, uuid);
    }
    const st = xyState(p, ver);
    st.lv = plan.next;
    world.save();
    ctx.send(581, xyInfo(p, ver), 0, uuid);
    ctx.log('XUNLIAN 581 LV ' + p.name + ' ver=' + String(ver) + ' ->' + String(st.lv) + ' cost=' + JSON.stringify(plan.items));
  },
  // C2S_582 IntMsg{it:verNum} -> S2C_582 it1=新阶级、it2=当前营地等级（成本取 XunlianData2 下一阶级行）
  582: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const ver = Number(d?.it ?? 0) || 0;
    const plan = xyRankPlan(p, ver);
    if (!plan.ok || !xyCanAfford(p, plan.items, countItem) || !consumeItems(p, plan.items)) {
      ctx.log('XUNLIAN 582 REJECT ' + p.name + ' ver=' + String(ver) + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items));
      return ackCode(ctx, 582, -1, uuid);
    }
    const st = xyState(p, ver);
    st.rankLv = plan.next;
    world.save();
    ctx.send(582, { it1: st.rankLv, it2: st.lv }, 0, uuid);
    ctx.log('XUNLIAN 582 RANK ' + p.name + ' ver=' + String(ver) + ' ->' + String(st.rankLv) + ' lv=' + String(st.lv) + ' cost=' + JSON.stringify(plan.items));
  },

// ---- 烤肉（KaoRou，server/src/kaorou.ts）第 97 轮：1901–1924 二十号 ----
  // 1901 IdMsg{str:目标玩家id} -> GrillMeatInfo（主界面/布阵/详情三处都会发，回的是「该玩家所在烤位」）
  2062: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2062, -1, uuid);
    const panel = zgPanel(p);
    ctx.send(2062, panel, 0, uuid);
    ctx.log('ZGZL 2062 stage task=' + panel.taskInfo.strValue + ' status=' + panel.taskInfo.intValue2 +
      ' progress=' + panel.taskInfo.intValue + ' dayReward=' + panel.dayReward);
  },
  2063: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2063, -1, uuid);
    const id = String(d?.str ?? '');
    const r = zgClaim(p, id);
    if (!r.ok || !r.panel) {
      ackCode(ctx, 2063, -1, uuid);
      ctx.log('ZGZL 2063 reject ' + id + ' ' + String(r.reason ?? 'unknown'));
      return;
    }
    let granted = 0;
    for (const [tid, cnt] of r.awards) if (grantFwItem(ctx, tid, cnt)) granted += 1;
    world.save();
    ctx.send(2063, r.panel.taskInfo, 0, uuid);
    ctx.push(2062, r.panel, 0, 0);
    if (r.done) ctx.push(2061, { it: 0 }, 0, 0);
    ctx.log('ZGZL 2063 claim ' + id + ' next=' + r.panel.taskInfo.strValue + ' grants=' + granted + '/' + r.awards.length + (r.done ? ' DONE' : ''));
  },
  2064: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2064, -1, uuid);
    const r = zgClaimGift(p);
    if (!r.ok || !r.panel || !r.gift) {
      ackCode(ctx, 2064, -1, uuid);
      ctx.log('ZGZL 2064 reject ' + String(r.reason ?? 'unknown'));
      return;
    }
    let granted = 0;
    for (const [tid, cnt] of r.awards) if (grantFwItem(ctx, tid, cnt)) granted += 1;
    world.save();
    ctx.send(2064, { str: r.gift.id }, 0, uuid);
    ctx.push(2062, r.panel, 0, 0);
    ctx.log('ZGZL 2064 gift ' + r.gift.id + ' grants=' + granted + '/' + r.awards.length);
  },
  162: (d, ctx, uuid) => {
    // AuctionBuyReq{str:挂牌id, price, ly}：没有配对响应，客户端靠 S2C_10 与重拉列表刷新
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const list = auctionAll();
    const idx = list.findIndex((l) => l.id === id);
    if (idx < 0) return ctx.send(20, { errorNum: -1, param: ['该商品已售出'] }, 0, uuid);
    const l = list[idx];
    const cost = l.price * l.count;
    const purse = l.currency === 1 ? 'gold' : 'money';
    const have = Number((p as any)[purse] ?? 0);
    if (have < cost) return ctx.send(20, { errorNum: -1, param: ['货币不足'] }, 0, uuid);
    (p as any)[purse] = have - cost;
    list.splice(idx, 1);
    addItemToBag(ctx, l.tempId, l.count);
    // r349 Batch 11C P1：成交后卖家货款入账 + 双方成交记录 + 卖家邮件/156 通知（11A 登记 broken）。
    // 依据：MailTitleAndBodyData.txt 有官方行 market_title（【拍卖行】出售成功）/ market_body3|4
    // （成功出售goodsName{p{0}}，获得p{1}金币|钻石）；客户端 MailComDlg.refresh 把 msg 拆成
    // "<模板行id>,<下标>#<值>,..." 再按 p{n}/goodsName{p{n}} 渲染 ⇒ msg 按该格式拼。
    // 169 RecordsList 的 BSRecords：AuctionRecordInfoItem 按 type==0 走 auction_5（买家）/ 否则 auction_13
    // （卖家），currencyType 0=钻石 1=金币（与 Listing.currency 0=金币 1=钻石相反）。
    const seller = world.byId(l.sellerId);
    if (seller && seller.id !== p.id) {
      (seller as any)[purse] = Number((seller as any)[purse] ?? 0) + cost;
      const curType = l.currency === 1 ? 0 : 1;
      const rec = { id: l.tempId, currencyType: curType, type: 1, bindMoney: 0, pmDate: Date.now(), nobindMoney: cost };
      seller.auctionRecords = [...(seller.auctionRecords ?? []), rec].slice(-50);
      p.auctionRecords = [...(p.auctionRecords ?? []), { ...rec, type: 0 }].slice(-50);
      const bodyId = l.currency === 1 ? 'market_body4' : 'market_body3';
      const mail = {
        id: `au-sold-${l.id}`, type: 1, status: 0, title: 'market_title',
        msg: `${bodyId},0#${l.tempId}~${l.count},1#${cost}`, items: [], createdAt: Date.now(),
      };
      seller.mails = mailboxAppend(seller.mails ?? [], mail);
      for (const c of liveCtxs) {
        if (c.player?.id !== seller.id) continue;
        c.push(156, ssMailList(1, [mail]), 0, 0);
        pushAttrs(c, seller.id, [
          { key: 10001, value: String(seller.money ?? 0) }, { key: 10002, value: String(seller.money ?? 0) },
          { key: 10003, value: String(seller.gold ?? 0) }, { key: 10004, value: String(seller.gold ?? 0) },
        ], 0);
      }
    }
    world.save();
    ctx.log(`AUCTION BUY ${l.tempId} x${l.count} cost=${cost}${purse} seller=${l.sellerId} paid=${seller && seller.id !== p.id ? cost : 0}`);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), { money: p.money, gold: p.gold, equipLv: 0 }));
    ctx.send(163, auctionPage(ctx, {}), 0, 0);
    broadcastAuction(ctx);
  },

  // ---- 春节活动余项：743 NewYearInfo / 746 NianShouInfo（客户端登录即发，无请求体）----
  // 743 是 SpringExchangeDlg 的面板（SpringExchangeData 51 行）：huodongdata[{intValue=已买次数, strValue=行 id}]
  // 必须逐行覆盖，缺一行客户端就少一行货；ydcount=今日已兑换件数、ydAllcount=背包里 I0120058 的余额。
  // 672 是新年版 NewYearDuiHuanView 的独立面板（nyPanelPayload → NewYearDuiHuanData 12 行），两条互不干扰。
  743: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(743, p ? sfNewYearInfo(p) : { huodongdata: [], ydcount: 0, ydAllcount: 0 }, 0, uuid);
  },
  746: (d, ctx, uuid) => {
    // 第 228 轮：donate 不再是硬编码 0，读 748 真扣真发写下的 p.spring.nianDonate（0..100 百分比）。
    // nianshouHp 仍是 100：本仓库没有年兽血量/击杀事件源（746 的 enterCount 同理无台账）。
    const p = ctx.player;
    const donate = Math.max(0, Math.min(100, Number(p?.spring?.nianDonate ?? 0) || 0));
    ctx.send(746, {
      ranklist: { arenaRankPlayer: [], myRank: 0, myScore: 0 },
      myRank: 0,
      timeType: 0,
      time: 0,
      nianshouHp: 100,
      donate,
      enterCount: 0,
    }, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B3a：春节余项 744 兑换 / 756 礼物三页 / 757 礼物清单 / 761 传家宝 ----
  // 全部语义在 server/src/springfest.ts（纯逻辑，探针 tools/check-springfest.mjs 84 条断言）。
  // 744 两表都没有 resp 类型 ⇒ 只能 ack；756/757/761 只有 HOT 表有类型。
  761: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 761, -1, uuid);
    const place = String(d?.str ?? '');
    const curLv = p.spring?.cjb?.[place] ?? 0;
    const cost = sfCjbCostOf(place, curLv + 1);
    const snap = cost ? springBag0Snapshot(p, cost.tempId) : [];
    const r = sfCjbUnlock(p, place);
    if (!r.ok) {
      ctx.log('SPRING 761 fail place=' + place + ' reason=' + (r.reason ?? '?') + ' lv=' + String(r.lv ?? curLv));
      return ctx.send(761, sfCjbResp(place, r.lv ?? curLv), -1, uuid);
    }
    if (r.cost) springPushBag0Spend(ctx, r.cost.tempId, snap);
    world.save();
    ctx.log('SPRING 761 ok place=' + place + ' lv=' + r.lv + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : 'free'));
    ctx.send(761, sfCjbResp(place, Number(r.lv ?? 0)), 0, uuid);
  },
  // ---- 第 178 轮：装备升星 71 / 符文属性统计 990 / 集结远征开放态 1461（三个号旧表都没有）----
  // 71：IntStrMsg{strValue:uuid} -> Int2Msg{it1:星, it2:进度}；成本取 EquipsStarUpData 当前 (星,进度) 行。
  1461: (_d, ctx, uuid) => {
    const body = jhzPayload();
    ctx.send(1461, body, 0, uuid);
    ctx.log('JIHZ 1461 open=' + body.intValue + ' end=' + body.strValue);
  },
  // ---- 20N：大使馆名望 481（冒险团，同服共享）/ 482（MingWangList）/ 483（英雄名望，角色级）----
  // 现场（v01 2026-12-08 09:28）：白菜连点 481 ×116 全部 ok=1；旧实现不看 type/ItemId（捐献不扣道具）、
  // 升级又把 need 加上去（自给自足）⇒ 可无限点。口径与证据见 modules/activity/dashiguan.ts 头注释。
  481: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 481, -1, uuid);
    const ver = dgVerNum(d);
    const id = dgEmbassyId(d, ver);
    // 冒险团声望同服共享（客户端 DaShiGuanUpLvDlg 底部「同服共享·服务器下全角色共享」）⇒ 台账落 world.embassy，不进角色存档。
    const st = dgState(world.embassy(), ver);
    const type = Number(d?.type ?? 1);
    let ok = false;
    let reason = '';
    if (type === 0) {
      // type=0：点贡献道具（客户端 sendBagItemMsg）→ 扣 1 个，换 DaShiGuanItemData.contribution 贡献度，不动等级。
      const itemId = String(d?.ItemId ?? '');
      if (!dgItemContribution(itemId, ver)) reason = 'baditem';
      else if (!consumeItems(p, [{ tempId: itemId, count: 1 }])) reason = 'noitem';
      else {
        ok = dgDonate(st, ver, itemId) > 0;
        pushItemStock(ctx, p, itemId);
      }
    } else {
      // type=1：快捷升级 → 贡献度达到「当前等级那一行的 need」才升级，并扣掉该门槛（inferred，官服无 481 样本）。
      const r = dgUpgrade(st, ver, id, 2);
      ok = r.ok;
      reason = r.reason ?? '';
      // r318 Stage 2a：TH011（大使馆处升级 1 次名望）。
      // inferred：条件是 F_EmbassyTypeVer（pars=1,2,1），官服样本里没有这条日常的进度轨迹，
      //   这里按「本人 481 升级成功 = 1 次」计；483（带 playerId，帮他人/英雄升级）不计。
      //   若将来对拍发现官方按 (type,ver) 分档计数，只改这一处判据。
      if (ok) dailyPush(ctx, 'embassy');
    }
    if (ok) world.save();
    ctx.send(481, dgReturn(p, st, d), ok ? 0 : -1, uuid);
    // 20T：升级（type=1）改等级 ⇒ 属性重算下发；捐献（type=0）不动等级，不推。
    if (ok && type !== 0) pushFameAttrs(ctx, p, p);
    ctx.log('DASHIGUAN 481 type=' + type + ' id=' + id + ' ok=' + (ok ? 1 : 0) + (reason ? ' reason=' + reason : '')
      + ' lv=' + st.lv + ' domate=' + st.domate);
  },
  482: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 482, -1, uuid);
    // r314 Stage 3：请求回包计入登录批去重（官服冷启动 482 恰 1 帧）。
    ctx.loginBatchDone?.add(482);
    if (Number(p.plotDone) !== 2) noteColdStart(ctx, 'lookPlot');
    ctx.send(482, dgMingWangList(p, world.embassy()), 0, uuid);
    ctx.log('DASHIGUAN 482 mingwang list');
  },
  483: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 483, -1, uuid);
    const ver = dgVerNum(d);
    const id = dgEmbassyId(d, ver);
    const pid = String(d?.playerId ?? '');
    // 英雄名望是角色级进度（官服 482 type=3 行按 playerId 一人一份）；483 可帮同服角色升（客户端 tab1 选中他人）。
    const target = pid ? world.byId(pid) : p;
    if (!target) {
      ctx.log('DASHIGUAN 483 playerId=' + (pid || '-') + ' ok=0 reason=notarget');
      return ctx.send(483, dgReturn(p, dgHeroState(p, ver), d), -1, uuid);
    }
    const st = dgHeroState(target, ver);
    const type = Number(d?.type ?? 1);
    let ok = false;
    let reason = '';
    if (type === 0) {
      const itemId = String(d?.ItemId ?? '');
      if (!dgItemContribution(itemId, ver)) reason = 'baditem';
      else if (!consumeItems(p, [{ tempId: itemId, count: 1 }])) reason = 'noitem';
      else {
        ok = dgDonate(st, ver, itemId) > 0;
        pushItemStock(ctx, p, itemId);
      }
    } else {
      const r = dgUpgrade(st, ver, id, 3);
      ok = r.ok;
      reason = r.reason ?? '';
    }
    if (ok) world.save();
    // 483 回包的 playerId 必须是被升级者：客户端 dealMsg_483 → setDashiGuanLv(e, 3) 按它找 daShiGuanMap 行。
    ctx.send(483, dgReturn(target, st, { ...(d ?? {}), playerId: String(target.id) }), ok ? 0 : -1, uuid);
    // 20T：英雄名望升级同样改属性（升级者可能不是本人，推给被升级者的在线连接）。
    if (ok && type !== 0) {
      const tctx = target.id === p.id ? ctx : ctxOfPlayer(target.id);
      if (tctx && tctx.player) pushFameAttrs(tctx, tctx.player, target);
    }
    ctx.log('DASHIGUAN 483 type=' + type + ' id=' + id + ' playerId=' + target.id + ' ok=' + (ok ? 1 : 0)
      + (reason ? ' reason=' + reason : '') + ' lv=' + st.lv + ' domate=' + st.domate);
  },
  // 495 广告数据（AdManager.requestAdData）：两表都没有 req 但都有 resp=IntStrList，
  // 客户端把 list 灌进 adDataMap（strValue=广告位 id、intValue=已看次数），GuangGaoFuLiView 据此:
  //   let f=getShowAdNum(i.id); let t=i.times-f; show t/times; 点击守卫 i.times-f<=0 才提示「次数已满」。
  // batch60 根因：旧实现把 intValue 当作「剩余次数」下发（= times−used），于是 f=times ⇒ 显示 0/times
  // 且点击恒「今日观看次数已满」（用户实测 0/3 不变）。这里改回官服/客户端口径 intValue=已用次数（adUsed）：
  // 新号 f=0 显示 times/times 可点；点一次后 (times−1)/times；用到上限 f=times 才拒绝。
  // （adRemaining 仍用于红点/快照，不用于 495。）
  495: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(495, { list: [], str: '0' }, 0, uuid);
    const lv = Math.trunc(Number(p.lv) || 1);
    const list = adRowsForLevel(lv).map((r) => ({ intValue: adUsed(p, r.id), strValue: r.id }));
    ctx.send(495, { list, str: '0' }, 0, uuid);
    ctx.log('AD DATA slots=' + list.length + ' used=' + list.map((x) => x.intValue).join(','));
  },
  // ---- 404 挂机面板 GuaJiInfoResp ----
  // r315：状态真相在存档 `p.tuoguan.run`（0 未托管 / 1 托管中 / 2 已结束待结算），不再读连接内存。
  //   `status` 由 run 直接映射；`state=0` 时保留 r313 的老载荷（teGuaJiInfoResp 默认值），
  //   保证「从未托管 / 老 world.json」的 404 与 r314 逐字节一致。
  // 406/407 严格门控（r313 实证）：官服 20261124-s1（全段没发过 C2S_402/403）里 406/407 恒 0 帧；
  //   20261123-1902（有 402 开托管）里 406 x5935 / 407 x6694。所以只在 `state=1` 补这两帧。
  // 应答延迟：官服对 C2S_404 的应答迟到 7.5~9.6s（s1 三次登录实测），我们默认**立即回**
  //   （真机 8s 白屏不可接受，客户端对早到/晚到无状态依赖）；GUAJI_REPLY_DELAY_MS 可复现官服时序。
  651: (d, ctx, uuid) => {
    const p = ctx.player;
    const kind = d?.intValue ?? 0;
    const id = String(d?.strValue ?? '');
    const r = lzClaim(p, kind, id);
    if (!r.ok) return ctx.send(651, { intValue: r.kind, strValue: r.id }, -1, uuid);
    // batch60：目标/累计型领取真发 awards（旧实现只记 claimed 不发奖）。
    for (const [tid, cnt] of r.awards) grantFwItem(ctx, tid, cnt);
    world.save();
    // 第 184 轮：轮制活动八条推送按号字面量化（lunzhi.ts 只产出这八个号）。
    for (const pu of r.pushes) {
      switch (pu.id) {
        case 653: ctx.send(653, pu.body, 0, 0); break;
        case 654: ctx.send(654, pu.body, 0, 0); break;
        case 655: ctx.send(655, pu.body, 0, 0); break;
        case 656: ctx.send(656, pu.body, 0, 0); break;
        case 657: ctx.send(657, pu.body, 0, 0); break;
        case 658: ctx.send(658, pu.body, 0, 0); break;
        case 659: ctx.send(659, pu.body, 0, 0); break;
        case 660: ctx.send(660, pu.body, 0, 0); break;
        default: ctx.send(pu.id, pu.body, 0, 0); break;
      }
    }
    ctx.send(651, { intValue: r.kind, strValue: r.id }, 0, uuid);
    ctx.log('LUNZHI 651 kind=' + r.kind + ' id=' + r.id + ' pushes=' + r.pushes.length);
  },
  652: (_d, ctx, uuid) => {
    ctx.send(652, lzhPanelPayload(ctx.player), 0, uuid);
    // 667 是 S2C 单行刷新：客户端处理器直接读 lzhdFishShopInfo（无判空），必须在 652 之后发。
    for (const row of lzFishShopList(ctx.player).slice(0, 3)) ctx.send(667, row, 0, 0);
  },
  662: (_d, ctx, uuid) => {
    ctx.send(662, guiNaRankPayload(ctx.player, world.allPlayers(), false), 0, uuid);
  },
  665: (_d, ctx, uuid) => {
    ctx.send(665, guiNaRankPayload(ctx.player, world.allPlayers(), true), 0, uuid);
  },
  // ---- 第 176 轮：限时礼包 TimeGift 603 领取 / 604 查询（601/602 是登录与补推的 S2C）----
  // 603：HOT IdMsg{str:配置 id} -> IntStrMsg{intValue:0 可买/1 可领/2 无按钮, strValue:到期时间戳秒}；
  // 客户端 LimitGiftDlg.btnGet 用 sendMsgCallBack，只判 code==0 后把回包赋给 votLimitGiftInfo。
  // 604：HOT 无请求体 -> IntStrMsg，同 votLimitGiftInfo。
  942: (d, ctx, uuid) => {
    const body = hjRankPayload(ctx.player, d?.it);
    ctx.send(942, body, 0, uuid);
    ctx.log("HUANJING RANK 942 type=" + String(body.rankType) + " rows=" + (body.DreamRankPlayer as unknown[]).length + " my=" + String(body.myRank));
  },
  // 943 幻境宝箱：领离线收益（HuanjingConst.offlineItem × 累积时长 / offlineTime），真实入包并落档
  943: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 943, -1, uuid);
    const res = hjBoxClaim(p, Date.now());
    if (!res.ok) {
      ctx.send(943, { list: [], hdEndTime: res.hdEndTime }, -1, uuid);
      ctx.log("HUANJING BOX 943 -> " + res.reason);
      return;
    }
    for (const it of res.items) {
      if (it.tempId === "10004") p.gold += scaleGold(it.count);
      else if (it.tempId === "10002") p.money += scaleGoldMoney(it.count);
      else { addItemToBag(ctx, it.tempId, it.count); pushItemStock(ctx, p, it.tempId); }
    }
    world.save();
    ctx.send(943, { list: res.items.map((it) => ({ intValue: it.count, strValue: it.tempId })), hdEndTime: res.hdEndTime }, 0, uuid);
    pushWalletAll(ctx, p, uuid);
    ctx.log("HUANJING BOX 943 claim " + res.items.map((it) => it.tempId + "x" + it.count).join(","));
  },
  // 949 幻境下一层挑战：Int2StrMsg{intValue:type,intValue2:层,strValue:mapId}，无 resp → 只回 code；
  // 校验命中 HuanjingPassRewardData 且地图存在后真的换图（否则面板停在旧层），层数写 ctx.hjCeng 给 950/951。
  949: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 949, -1, uuid);
    const mapId = String(d?.strValue ?? "").trim();
    const type = Number(d?.intValue ?? 0) || 0;
    const ceng = Number(d?.intValue2 ?? 0) || 0;
    const row = hjChallengeRow(mapId, type, ceng);
    if (!row || !getMap(row.mapId)) {
      ackCode(ctx, 949, -1, uuid);
      ctx.log("HUANJING CHALLENGE 949 reject map=" + mapId + " type=" + type + " ceng=" + ceng);
      return;
    }
    ctx.hjCeng = row.ceng;
    enterMapAt(ctx, row.mapId, 0, 0);
    ackCode(ctx, 949, 0, uuid);
    ctx.log("HUANJING CHALLENGE 949 " + p.name + " map=" + row.mapId + " type=" + row.type + " ceng=" + row.ceng);
  },
  // ---- 第 166 轮：团本分层首通 1513（列表）/ 1514（领取），载荷 DaMiJingList{list[Int2Str2Msg]} ----
  // 行语义：strValue=mapId、intValue=层数、intValue2 0 未开放 / 1 可领 / 2 已领、strValue2=层名。
  // 首通进度按「同图低层已领才开放本层」单调链近似（TuanBenCengData.needPreLayer 同语义）。
  1513: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1513, -1, uuid);
    const list = tfShouTongRows(p);
    ctx.send(1513, { list }, 0, uuid);
    ctx.log("TF SHOUTONG 1513 rows=" + list.length + " open=" + list.filter((r) => r.intValue2 === 1).length);
  },
  1514: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1514, -1, uuid);
    const r = tfClaim(p, d?.strValue, d?.intValue);
    const gain: string[] = [];
    if (r.ok) {
      for (const it of r.items) {
        // 首通奖励 TuanBenCengData.reward 形如 "10203,400"：数字 id 落钱包（无对应钱包时按惯例落 money），
        // I 前缀走背包 + pushItemStock（同 802 领奖的既有发货惯例）。
        if (isVirtualItem(it.tempId)) {
          const purse = purseOf(Number(it.tempId)) ?? 'money';
          p[purse] = (p[purse] ?? 0) + it.count;
        } else {
          addItemToBag(ctx, it.tempId, it.count);
          pushItemStock(ctx, p, it.tempId);
        }
        gain.push(it.tempId + 'x' + it.count);
      }
      world.save();
      if (gain.length) pushWalletAll(ctx, p, uuid);
    }
    const list = tfShouTongRows(p);
    ctx.send(1514, { list }, r.ok ? 0 : -1, uuid);
    ctx.log("TF SHOUTONG 1514 " + p.name + " " + String(d?.strValue ?? "-") + "#" + String(d?.intValue ?? "-") + " -> " + r.reason + (gain.length ? " gain=" + gain.join(",") : "") + " open=" + list.filter((x) => x.intValue2 === 1).length);
  },
  // ---- 第 167 轮：托管加时间 TuoGuan 410 / 411 / 412 + 一键助手 yiJianZhuShou 1771 / 1772 / 413 ----
  // 六号只存在于热更表（proto/hot/msgmap.json）：410 resp=RobotAccepttask、411 resp=Accepttask（服务端推送）、
  // 412 IdMsg→IdMsg、413 IntMsg→ItemsResp、1771 无 req/resp=IntStrList、1772 IntStrMsg→IntMsg。
  611: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '');
    if (!p) return ctx.send(611, { str: taskId }, -1, uuid);
    const r = mxClaim(p, taskId);
    if (!r.ok) {
      ctx.send(611, { str: taskId }, r.code, uuid);
      ctx.log('MAOXIAN 611 reject ' + p.name + ' ' + taskId + ' code=' + r.code);
      return;
    }
    for (const a of r.awards) {
      if (isVirtualItem(a.tempId)) pushBag0(ctx, a.tempId, a.count);
      else addItemToBag(ctx, a.tempId, a.count);
    }
    world.save();
    ctx.send(611, { str: taskId }, 0, uuid);
    const st = mxStateOf(p, taskId);
    ctx.send(612, mxTaskPayload(taskId, st.status, st.progress), 0, 0);
    ctx.log('MAOXIAN 611 claim ' + p.name + ' ' + taskId + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
  },
  // 543 打断采集（IdMsg{str thingId}，两表都无 resp → 只回 code）。客户端不等回调，
  //   这里的价值是服务端感知中断；本模块不持有采集态，只做载荷校验与日志。
  543: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = bcParse(d);
    if (!p || !r.ok) { ackCode(ctx, 543, -1, uuid); ctx.log('COPY BREAK reject ' + (p ? p.name : '-')); return; }
    ackCode(ctx, 543, 0, uuid);
    ctx.log('COPY BREAK ' + p.name + ' thing=' + r.thingId);
  },
  // 542 线索对话：req/resp 同形 IdMsg{str}，只 echo，不推进剧情（客户端没有 S2C_542 消费者）。
  750: (d, ctx, uuid) => {
    const body = buyPassPoints(ctx, 'SPRING', 750, d?.it, springPassBuy, (p) => ({ ...(blankResp(750) ?? {}), ...springPassPayload(p) }));
    if (!body) return ackCode(ctx, 750, -1, uuid);
    ctx.send(750, body, 0, uuid);
    ctx.push(736, body, 0, 0);
  },

  451: (_d, ctx, uuid) => {
    // 福利→签到（QianDaoView，31 天周期，qdIndex 用的是 day）
    const p = ctx.player;
    if (!p) return;
    const days = p.loginDays ?? 0;
    const claimed = p.qdClaimed ?? [];
    const claimedT = p.qdTotalClaimed ?? [];
    const info = {
      ...(blankResp(451) ?? {}),
      loginDays: days,
      difday: Math.max(0, 31 - days),
      awards: qdDailyRows().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, claimed) })),
      leiJiAwards: qdTotalRows().map((r) => ({ id: r.id, state: totalState(r, days, claimedT) })),
    };
    ctx.send(451, info, 0, uuid);
    ctx.log(`QD INFO days=${days} daily=${info.awards.filter((a) => a.state === 2).length} total=${info.leiJiAwards.filter((a) => a.state === 2).length}`);
  },

  452: (d, ctx, uuid) => {
    // 领取每日签到：strValue=QianDaoDayRewardData.id，intValue 1=补签
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const row = qdDailyRows().find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const claimed = p.qdClaimed ?? [];
    if (claimed.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const makeup = Number(d?.intValue ?? 0) === 1;
    // 第 232 轮：makeup 只表示「补领过去漏签的一天」这一语义，不是跳过天数门槛的通行证。
    // 原实现 `if (!makeup && row.day > days)` 让 intValue=1 能直接领取任意未来档（31 档全部提前领完），
    // 属越权路径；仓库内没有补签卡/补签消耗配置，故不做扣除（本地设计值·非官方还原）。
    if (row.day > days) {
      ctx.log(`QD CLAIM too early id=${id} day=${row.day} login=${days} makeup=${makeup ? 1 : 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    grantSignItems(ctx, p, row);
    p.qdClaimed = [...claimed, id];
    // 第 195 轮：任意一次签到领取计入追赶助力 F_EverydaySignin（当日只记 1 次）。
    zgOnSignin(p);
    // r318 Stage 2a：TH001（每日签到 1 次）。与追赶助力 2061 的 F_EverydaySignin 是同一事件源，各自记一份。
    dailyPush(ctx, 'signin');
    world.save();
    ctx.send(452, { strs: [id] }, 0, uuid);
    ctx.log(`QD CLAIM ${makeup ? '(makeup) ' : ''}id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    pushQdInfo(ctx);
    pushRedPoint(ctx);
  },

  453: (d, ctx, uuid) => {
    // 领取累计签到奖励：str=LeiJiRewardData.id
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const row = qdTotalRows().find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const claimedT = p.qdTotalClaimed ?? [];
    if (claimedT.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (row.day > days) {
      ctx.log(`QD TOTAL too early id=${id} day=${row.day} login=${days}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    grantSignItems(ctx, p, row);
    p.qdTotalClaimed = [...claimedT, id];
    world.save();
    ctx.send(453, { strs: [id] }, 0, uuid);
    ctx.log(`QD TOTAL id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    pushQdInfo(ctx);
  },

  // 455 福利→签到「一键签到」（QianDaoView.yiJianQinJiao，第 20D 轮补）。
  //   客户端证据：client-hot/QianDaoView.ts 的 yiJianQinJiao() 是
  //   `sendMsgCallBack(f.C2S_455, null, (e) => { 0==e && this.refresh(null) })` —— 空请求体、回调 uuid，
  //   **只判 code**；收到 0 之后它自己再发 C2S_451 刷新面板，所以服务端必须先把奖真发掉再回 ack。
  //   帧形态约束：proto/hot/msgmap.json 的 req/resp 都没有 455 ⇒ 不能 ctx.send（没类型可编码，
  //   生产 send 会 encodeResp 抛错吞帧），只能 ackCode(code=0) 的空体帧。
  //   旧行为：455 未注册 ⇒ index.ts 的未注册分支直接 return ⇒ 一帧不回 ⇒ 按钮点了没任何反应
  //   （v01 2026-12-08 01:07 CST 13 秒内空转 16 次，uuid 722→742）。
  455: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 455, 0, uuid);
    const days = p.loginDays ?? 0;
    let claimed = p.qdClaimed ?? [];
    let claimedT = p.qdTotalClaimed ?? [];
    const gotDaily: string[] = [];
    const gotTotal: string[] = [];
    // 与 451 的 state==2 同一判据（dailyState/totalState）：已过天数且未领过的全领。
    for (const r of qdDailyRows()) {
      if (claimed.includes(r.id) || r.day > days) continue;
      grantSignItems(ctx, p, r);
      claimed = [...claimed, r.id];
      gotDaily.push(r.id);
    }
    for (const r of qdTotalRows()) {
      if (claimedT.includes(r.id) || r.day > days) continue;
      grantSignItems(ctx, p, r);
      claimedT = [...claimedT, r.id];
      gotTotal.push(r.id);
    }
    if (gotDaily.length) p.qdClaimed = claimed;
    if (gotTotal.length) p.qdTotalClaimed = claimedT;
    if (gotDaily.length || gotTotal.length) {
      // 与 452 同口径：一次签到事件计入追赶助力 F_EverydaySignin 与每日任务 TH001。
      zgOnSignin(p);
      dailyPush(ctx, 'signin');
      world.save();
    }
    ackCode(ctx, 455, 0, uuid);
    ctx.log(`QD ONECLICK login=${days} daily=${gotDaily.length}[${gotDaily.join(',')}] total=${gotTotal.length}[${gotTotal.join(',')}]`);
    pushQdInfo(ctx);
    pushRedPoint(ctx);
  },

  731: (_d, ctx, uuid) => {
    // 签到信息：awards=每日，leiJiAwards=累计。state 3 已领 / 2 可领 / 1 未到
    const p = ctx.player;
    if (!p) return;
    const days = p.loginDays ?? 0;
    const claimed = p.signClaimed ?? [];
    const claimedT = p.signTotalClaimed ?? [];
    const info = {
      ...(blankResp(731) ?? {}),
      loginDays: days,
      difday: Math.max(0, maxSignDay() - days),
      awards: signDaily().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, claimed) })),
      leiJiAwards: signTotal().map((r) => ({ id: r.id, state: totalState(r, days, claimedT) })),
    };
    ctx.send(731, info, 0, uuid);
    ctx.log(`SIGN INFO days=${days} daily=${info.awards.filter((a) => a.state === 2).length} total=${info.leiJiAwards.filter((a) => a.state === 2).length}`);
  },

  732: (d, ctx, uuid) => {
    // 领取：intValue 0=每日，1=累计；strValue=配置 id
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const kind = Number(d?.intValue ?? 0);
    const rows = kind === 1 ? signTotal() : signDaily();
    const row = rows.find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) {
      ctx.log(`SIGN CLAIM unknown id=${id} kind=${kind}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const listKey = kind === 1 ? 'signTotalClaimed' : 'signClaimed';
    const claimed = p[listKey] ?? [];
    if (claimed.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (row.day > days) {
      ctx.log(`SIGN CLAIM too early id=${id} day=${row.day} login=${days}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    // 第 228 轮修资金口径：SpringSignedData 第 3-9 行七天全发 `10004,20/20/30/…`（绑钻），
    // 原实现在这里只认 10003，10004 落进 money 袋（金币袋）⇒ 绑钻记成金币且重登也改不回来。
    // 口径与服务端 canonical 一致：10001/10002 归 money，10003/10004 归 gold（progress.ts:74 起同口径）。
    let walletTouched = false;
    for (const [tid, n] of row.items) {
      if (isVirtualItem(tid)) {
        if (tid === '10010') applyExp(p, n); // 21B：经验过上限闸门
        else if (tid === '10003' || tid === '10004') { p.gold += scaleGold(n); walletTouched = true; }
        else { p.money += scaleGoldMoney(n); walletTouched = true; }
      } else {
        addItemToBag(ctx, tid, n);
      }
    }
    p[listKey] = [...claimed, id];
    // 第 195 轮：福利签到/累计签到都算「领取 1 次签到奖励」（F_EverydaySignin）。
    zgOnSignin(p);
    world.save();
    // 第 228 轮：签到发的是真钱，落库后必须推一次四键钱包（原来只发 732/731，HUD 不刷新）
    // 第 19Z 轮：应答帧先发，货币推送后发（否则 15 抢 732 的回调）。
    ctx.send(732, { id: kind, strs: [id] }, 0, uuid);
    if (walletTouched) pushWalletAll(ctx, p);
    ctx.log(`SIGN CLAIM kind=${kind} id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    // 顺手刷新一次信息，红点/按钮状态立刻变
    const d2 = { ...(blankResp(731) ?? {}), loginDays: days, difday: Math.max(0, maxSignDay() - days),
      awards: signDaily().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, p.signClaimed ?? []) })),
      leiJiAwards: signTotal().map((r) => ({ id: r.id, state: totalState(r, days, p.signTotalClaimed ?? []) })) };
    ctx.send(731, d2, 0, 0);
  },




  // C2S_13/14 MoveReq：客户端权威移动，这里只记录坐标给怪物 AI 用
  // 第 103 轮：同时写存档坐标（mapX/mapY），否则 1426（连接坐标）与 1427（目标坐标）会漂成两套值。
  748: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(748, { it: 0 }, 0, uuid);
    const snap = springBag0Snapshot(p, sfDonateQuote(p, 1).costTempId);
    const q = sfDonateApply(p, d ? d.it : undefined);
    if (!q.ok) {
      ctx.log('SPRING 748 reject reason=' + (q.reason ?? '?') + ' want=' + q.want + ' cost=' + q.costCount);
      // 失败也回当前真实进度（code=0 让客户端画面与服务端一致，绝不回一个假百分比）。
      // 注意：不能拿 q.percent - q.want 反推——满进度时 q.percent 已被 clamp 到 100，减 want 会算出比真实进度更小的值。
      const cur = Math.max(0, Math.min(100, Number(p.spring?.nianDonate ?? 0) || 0));
      return ctx.send(748, { it: cur }, 0, uuid);
    }
    springPushBag0Spend(ctx, q.costTempId, snap);
    const got = springGrantAwards(ctx, q.grants);
    world.save();
    ctx.log('SPRING 748 ok want=' + q.want + ' cost=' + q.costCount + ' percent=' + q.percent + ' got=' + (got.join(',') || '-'));
    ctx.send(748, { it: q.percent }, 0, uuid);
  },
  1651: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1651, -1, uuid);
    const shape = b4TbcLunZhi(d);
    if (!shape.ok) return ackCode(ctx, 1651, -1, uuid);
    const r = lzClaim(p, shape.payload.intValue, shape.payload.strValue);
    if (!r.ok) {
      ctx.send(1651, { intValue: r.kind, strValue: r.id }, -1, uuid);
      ctx.log('B4 1651 fail kind=' + shape.payload.intValue + ' id=' + shape.payload.strValue + ' ' + String(r.reason ?? ''));
      return;
    }
    for (const [tid, cnt] of r.awards) grantFwItem(ctx, tid, cnt);
    world.save();
    for (const pu of r.pushes) ctx.send(pu.id, pu.body, 0, 0);
    ctx.send(1651, { intValue: r.kind, strValue: r.id }, 0, uuid);
    ctx.log('B4 1651 kind=' + r.kind + ' id=' + r.id + ' pushes=' + r.pushes.length);
  },
  // ---- 第 189 轮 Batch-B4：1698 乱入奖励量（只读，近似：min(50, ΣMotaState.kills)） ----
};

export function registerActivity(deps: ActivityDeps): void {
  // 第 20D 轮：篝火经验来源（官服脚本 SCRIPTFANYI000355：「角色升级、日常任务、每 10 钻石 topup」）。
  // 官服 S2C_49.gouHuoInfo 的 gouHuoExp 恒为 ConstantData.fireExp(5) 的整数倍（70/240/260），
  // 而客户端 BonfireManager.updateBonFireData 对 S2C_573 的 it1 是**覆盖赋值**，所以必须发绝对值。
  // 挂在这里而不是 core/progress.ts：依赖方向只允许 modules -> core。
  // AC-011：篝火经验倍率钩子（10000 exp 技能）。
  setExpRateOfHook((hp) => gouExpRate(hp as never, 0));
  setLevelUpHook((hookCtx, hp, gained) => {
    const exp = gouAddLevelExp(hp, gained);
    if (exp < 0) return;
    hookCtx.send(573, gouExpPayload(exp, 0), 0, 0);
  });
  ackCode = deps.ackCode;
  addCangPinItem = deps.addCangPinItem;
  addItemToBag = deps.addItemToBag;
  auctionAll = deps.auctionAll;
  auctionPage = deps.auctionPage;
  broadcastAuction = deps.broadcastAuction;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  dailyPush = deps.dailyPush;
  enterMapAt = deps.enterMapAt;
  equipLvOf = deps.equipLvOf;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  liveCtxs = deps.liveCtxs;
  noteColdStart = deps.noteColdStart;
  pushAttrs = deps.pushAttrs;
  pushBag0 = deps.pushBag0;
  pushGoldAll = deps.pushGoldAll;
  pushItemStock = deps.pushItemStock;
  pushMoneyAll = deps.pushMoneyAll;
  pushRedPoint = deps.pushRedPoint;
  pushWalletAll = deps.pushWalletAll;
  springBag0Snapshot = deps.springBag0Snapshot;
  springGrantAwards = deps.springGrantAwards;
  springPushBag0Spend = deps.springPushBag0Spend;
  world = deps.world;
  registerHandlers(handlers, 'modules/activity.ts');
  // r351 Batch 13A：1.0.486 万圣夜入侵 / 伙伴镜像（2164/2166/2167/2168/2169/2170）单独成文件。
  registerWywCombat(deps);
  // r351 Batch 13A：1.0.486 万圣夜活动面板族（2151–2159/2161/2162/2163/2181）单独成文件。
  registerWyweve(deps);
}

// P5-1：index 仍需调用，文件末尾 export 保持函数声明行逐字不变。
export { pushHgReady };
