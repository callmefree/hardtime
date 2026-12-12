// 充值/礼包/战令/基金模块（61 个 C2S 号）：首充、累充、VIP/尊享、限时礼包、战令、职业基金、
// 购买次数与春节/新年/国庆/半周年/劳动节/TBC/轮值活动的付费面（充值回执、礼包购买、战令购买/领取、基金领取）。
//
// 本模块是 r324 从 activity(245) 按「客户端消费模块」拆出的付费面（见 docs/refactor-modules-plan.md §10）。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerRechargeGift(deps) 注入。
import { join } from 'node:path';
import { type Ctx, type Handler } from '../../core/types.ts';
import { nyCoinId, nyFishBuy, nyFishCostIds } from './newyearactivity.ts';
import { lzFishShopPayload } from '../tbc/tbclunzhi.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { actPayload } from '../shared/activity/activities.ts';
import { afGiftClaim, afPassClaim } from '../shared/activity/aprilremain.ts';
import { elevenExchangeClaim, elevenGiftClaim, elevenPassClaim } from '../activity/elevenactivity.ts';
import {
  fateGiftBuy,
  fateGiftPayload,
  fateShopBuy,
  fateShopPayload,
} from '../shared/activity/fate.ts';
import {
  hyExchangeBuy,
  hyExchangeItemId,
  hyGiftClaim,
  hyGiftPayload,
  hyPassClaim,
  hyPassPayload,
} from '../activity/halfyear.ts';
import {
  labourGift3Payload,
  labourGiftBuy,
  labourGiftPayload,
  labourPassClaim,
  labourPassPayload,
} from '../activity/labourday.ts';
import {
  nyClaim,
  nyFishValid,
  nyFuwenPayload,
  nyPanelPayload,
} from './newyearactivity.ts';
import { blankResp } from '../../core/proto.ts';
import { P } from '../../core/proto-adapter.ts';
import { zxClaimDaily, zxOwnedPayload } from '../shared/recharge/zunxiang.ts';
import {
  sfAccepttask,
  sfExchangeApply,
  sfExchangeCurrency,
  sfGiftClaim756,
  sfQuestList757,
  sfRechargeOf,
} from '../shared/activity/springfest.ts';
import { passRows, springGifts, springPassPayload } from './springgift.ts';
import {
  tbcExchangeBuy,
  tbcExchangeCoinId,
  tbcGiftBuy,
  tbcGiftPayload,
  tbcPassClaim,
  tbcPassPayload,
} from '../tbc/tbc.ts';
import { tgVotClaim, tgVotInfo, tgVotRowFor } from './timegift.ts';
import {
  giftBuyPayload,
  giftListPayload,
  passClaimPayload,
  passPayload,
  zunBuyPayload,
} from '../shared/activity/wyhd.ts';
import { zlApplyBuy as zhanLingApplyBuy, zlBuyCheck as zhanLingBuyCheck, zlClaim as zhanLingClaim, zlPanel as zhanLingPanel } from './zhanling.ts';
import { loadFundData } from '../shared/recharge/fund.ts';
import {
  zqPassClaim,
  zqPassPayload,
  zqtGiftBuy,
  zqtGiftList,
} from '../shared/activity/zhanqian.ts';
import { zhClaim, zhInfoPayload } from '../shared/activity/zhaohui.ts';
import { scaleGold } from '../../core/rates.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 15 个字段（register 参数类型；纯类型，零运行时）。 */
type RechargeGiftDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'boughtFund'
  | 'consumeItems'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'pushAttrs'
  | 'pushGoldAll'
  | 'pushMoneyAll'
  | 'pushItemStock'
  | 'pushRedPoint'
  | 'springBag0Snapshot'
  | 'springGrantAwards'
  | 'springPushBag0Spend'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as RechargeGiftDeps['ackCode'];
let addItemToBag = null as unknown as RechargeGiftDeps['addItemToBag'];
let boughtFund = null as unknown as RechargeGiftDeps['boughtFund'];
let consumeItems = null as unknown as RechargeGiftDeps['consumeItems'];
let grantFwItem = null as unknown as RechargeGiftDeps['grantFwItem'];
let grantSignItems = null as unknown as RechargeGiftDeps['grantSignItems'];
let pushAttrs = null as unknown as RechargeGiftDeps['pushAttrs'];
let pushGoldAll = null as unknown as RechargeGiftDeps['pushGoldAll'];
let pushMoneyAll = null as unknown as RechargeGiftDeps['pushMoneyAll'];
let pushItemStock = null as unknown as RechargeGiftDeps['pushItemStock'];
let pushRedPoint = null as unknown as RechargeGiftDeps['pushRedPoint'];
let springBag0Snapshot = null as unknown as RechargeGiftDeps['springBag0Snapshot'];
let springGrantAwards = null as unknown as RechargeGiftDeps['springGrantAwards'];
let springPushBag0Spend = null as unknown as RechargeGiftDeps['springPushBag0Spend'];
let world = null as unknown as RechargeGiftDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 基金（fundData）：type 分组，id 升序给出档位序号 */
function fundRows(type: number) {
  const rows = loadFundData().filter((r) => r.type === type).sort((a, b) => a.id - b.id);
  return rows.map((r, i) => ({
    idx: i,
    id: r.id,
    cfgId: String(r.id),
    conditionPara: r.conditionPara,
    items: r.rewards,
    superItems: r.superRewards,
    // 用 conditionPara（需充值额）判断档位是否解锁：0 视为无条件
    state: r.conditionPara <= 0 ? 1 : 0,
  }));
}

/** 第 188 轮：426 回包体。period 是热更表新增字段（APK 表 ZhanLingPanel 只有 status/time/zlHyd/list），
 *  老表按 isHot 裁掉，避免 SEND_KEY_DROP_OLD 静默丢键。 */
function zhanLingBody(p: any) {
  const body = zhanLingPanel(p, Date.now()) as Record<string, unknown>;
  return body;
}

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

// ── 第 241 轮：666/1666 鱼店购买真实化（F67 帧序：扣材料 S2C_10 增量 → 发奖 → world.save → ack → push 667/1667） ──
function fishShopBuy(d: any, ctx: Ctx, uuid: number, qingRen: boolean): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, qingRen ? 1666 : 666, -1, uuid);
  const id = qingRen ? 1666 : 666;
  const idRaw = d?.strValue;
  const qty = Math.max(1, Math.floor(Number(d?.intValue2 ?? 1) || 1));
  // 扣前快照：材料摞的 uuid -> 数量/槽位，扣完只发变化项（与 1054 hcSpend 同口径）
  const snap = new Map<string, Map<string, { count: number; bag: number; slot: number }>>();
  for (const tid of nyFishCostIds(idRaw, qingRen)) {
    const m = new Map<string, { count: number; bag: number; slot: number }>();
    for (const it of p.items) {
      if (it.tempId !== tid) continue;
      m.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
    }
    snap.set(tid, m);
  }
  const r = nyFishBuy(p, idRaw, qingRen, qty);
  if (!r.ok) {
    ctx.log('FISH ' + id + ' reject id=' + String(idRaw ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, id, -1, uuid);
  }
  // 1) 材料扣减增量：整摞消失进 delList、数量变化进 uptList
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
  // 2) 产物：10002→money、10023→幻化币属性、其余 I/SC→背包（grantFwItem 全口径）
  for (const a of r.awards) grantFwItem(ctx, a.tempId, a.count);
  world.save();
  ackCode(ctx, id, 0, uuid);
  // 3) 无 resp 号：push 667/1667 让客户端刷新鱼店（复用已下发号，覆盖率零漂移）
  const payload = lzFishShopPayload(String(idRaw ?? ''), r.used); // 667/1667 同构 {intValue,strValue}
  ctx.send(qingRen ? 1667 : 667, payload, 0, 0);
  ctx.log('FISH ' + id + ' ok id=' + String(idRaw ?? '-') + ' qty=' + qty + ' used=' + r.used
    + ' cost=' + r.cost.map((c) => c.tempId + 'x' + c.count).join(',') + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
}
// ── 第 242 轮：673/676 元旦/新春领取真实化（扣费由 nyClaim 完成，这里补快照扣减增量 + 发奖 + 落盘）──
function nyClaimReward(d: any, ctx: Ctx, uuid: number, qingRen: boolean): void {
  const id = qingRen ? 676 : 673;
  const p = ctx.player;
  if (!p) return ackCode(ctx, id, -1, uuid);
  const kind = Number(d?.intValue ?? 1);
  const coin = nyCoinId(qingRen);
  // 扣前快照：活动币摞 uuid -> 数量/槽位（1054/fishShopBuy 同口径，扣完只发变化项）
  const snap = new Map<string, { count: number; bag: number; slot: number }>();
  for (const it of p.items) {
    if (it.tempId !== coin) continue;
    snap.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
  }
  const beforeMoney = p.money ?? 0;
  const beforeGold = p.gold ?? 0;
  const r = nyClaim(p, kind, qingRen, d?.strValue, d?.intValue2);
  if (!r.ok) {
    ctx.log('NEWYEAR ' + id + ' reject kind=' + kind + ' id=' + String(d?.strValue ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, id, -1, uuid);
  }
  // 1) 活动币扣减增量：整摞消失进 delList、数量变化进 uptList
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
  for (const [u, s] of snap) {
    const c = alive.get(u);
    if (c === undefined) delList.push({ uuid: u, tempId: coin, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
    else if (c !== s.count) uptList.push({ uuid: u, tempId: coin, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
  // 2) 产物发放：10002→money、10003/10004→gold、10023→幻化币、10201/10202→wallets、其余 I/SC→背包
  for (const a of r.awards ?? []) {
    if (a.tempId === '10003') { p.gold = (p.gold ?? 0) + a.count; }
    else if (a.tempId === '10023') {
      p.huanCoin = (p.huanCoin ?? 0) + a.count;
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin) }], 0);
    } else {
      grantFwItem(ctx, a.tempId, a.count);
    }
  }
  // 3) 货币变化补推送（nyClaim 直接改 p.money/p.gold，需显式推让 HUD 刷新）
  if ((p.money ?? 0) !== beforeMoney) pushMoneyAll(ctx, p, 0);
  if ((p.gold ?? 0) !== beforeGold) pushGoldAll(ctx, p, 0);
  world.save();
  ctx.send(id, { it: r.used }, 0, uuid);
  ctx.log('NEWYEAR ' + id + ' ok kind=' + kind + ' id=' + String(d?.strValue ?? '-') + ' used=' + r.used
    + ' awards=' + (r.awards ?? []).map((a) => a.tempId + 'x' + a.count).join(','));
}

const handlers: Record<number, Handler> = {
  904: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 904, -1, uuid);
    const r = afPassClaim(p, d?.it1, d?.it2);
    if (!r.ok) return ackCode(ctx, 904, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(904, r.payload, 0, uuid);
    ctx.log('APRIL 904 pass track=' + r.payload.id + ' tiers=' + r.payload.strs.join(','));
  },
  906: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 906, -1, uuid);
    const r = afGiftClaim(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 906, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(906, r.payload, 0, uuid);
    ctx.log('APRIL 906 gift type=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  1751: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1751, { recallID: '', isRecall: 0, rewardData: [{ it1: 0, it2: 0, it3: 0 }] }, 0, uuid);
    ctx.send(1751, zhInfoPayload(p), 0, uuid);
    ctx.log('ZHAOHUI 1751 info');
  },
  1752: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1752, -1, uuid);
    const r = zhClaim(p, d?.it);
    if (!r.ok) return ackCode(ctx, 1752, -1, uuid);
    for (const [tid, n] of r.items) {
      if (tid === '10004') p.gold = (p.gold ?? 0) + n;
      else addItemToBag(ctx, tid, n);
    }
    world.save();
    ackCode(ctx, 1752, 0, uuid);
    ctx.push(1751, zhInfoPayload(p));
    ctx.log('ZHAOHUI 1752 claim id=' + r.id);
  },
  903: (_d, ctx, uuid) => ctx.send(903, actPayload('apr', 'fund', null, ctx.player), 0, uuid),
  905: (d, ctx, uuid) => ctx.send(905, actPayload('apr', 'gift', d, ctx.player), 0, uuid),
  1433: (_d, ctx, uuid) => ctx.send(1433, actPayload('eve', 'fund', null, ctx.player), 0, uuid),
  1436: (d, ctx, uuid) => ctx.send(1436, actPayload('eve', 'gift', d, ctx.player), 0, uuid),
  1434: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1434, -1, uuid);
    const r = elevenPassClaim(p, d?.it1, d?.it2);
    if (!r.ok) return ackCode(ctx, 1434, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1434, r.payload, 0, uuid);
    ctx.log('ELEVEN 1434 pass track=' + r.payload.id + ' tiers=' + r.payload.strs.join(','));
  },
  1437: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1437, -1, uuid);
    const r = elevenGiftClaim(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 1437, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1437, r.payload, 0, uuid);
    ctx.log('ELEVEN 1437 gift type=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  1439: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.push(1439, null, -1, uuid);
    const r = elevenExchangeClaim(p, d?.intValue, d?.strValue);
    if (!r.ok) return ctx.push(1439, null, -1, uuid);
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.push(1439, null, 0, uuid);
    ctx.log('ELEVEN 1439 exchange count=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  // ---- 第 148 轮：元旦/新春活动族 672/673（元旦）+ 675/676（新春）+ 666/1666（鱼店）+ 995（符文福利）----
  672: (d, ctx, uuid) => ctx.send(672, nyPanelPayload(ctx.player, Number(d?.it ?? 1), false), 0, uuid),
  673: (d, ctx, uuid) => {
    return nyClaimReward(d, ctx, uuid, false);
  },
  675: (d, ctx, uuid) => {
    ctx.send(675, nyPanelPayload(ctx.player, Number(d?.it ?? 1), true), 0, uuid);
  },
  676: (d, ctx, uuid) => {
    return nyClaimReward(d, ctx, uuid, true);
  },
  666: (d, ctx, uuid) => {
    return fishShopBuy(d, ctx, uuid, false);
  },
  1666: (d, ctx, uuid) => {
    return fishShopBuy(d, ctx, uuid, true);
  },
  995: (d, ctx, uuid) => {
    ctx.send(995, nyFuwenPayload(d), 0, uuid);
    ctx.log('NEWYEAR 995 fuwen key=' + String(d?.key ?? '-'));
  },
  // ---- 第 107 轮：回归活动 ReturnActivity / HuiGui 族 1331/1336/1340/1344/1349（只读查询，见 server/src/returnactivity.ts）----
  2145: (d, ctx, uuid) => {
    // HOT req=IntMsg{it:tab} resp=IntStrMsgList；tab0=军备礼包(Gift2)/tab1=战备礼包(Gift1)/其它回空列表。
    const list = zqtGiftList(ctx.player, d?.it);
    ctx.send(2145, { ...list, hdEndTime: '' }, 0, uuid);
    ctx.log('ZHANQIAN 2145 gifts tab=' + String(d?.it ?? '-') + ' rows=' + list.list.length);
  },
  2146: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{intValue:tab,strValue:giftId} resp=IntMsg{it:已购次数}。
    const b = zqtGiftBuy(ctx.player, d?.intValue, d?.strValue);
    if (!b.ok) {
      ctx.log('ZHANQIAN 2146 reject ' + String(d?.strValue ?? '-') + ' ' + String(b.reason ?? 'unknown'));
      return ackCode(ctx, 2146, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of b.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    // 货币礼包（tab0 的 10202）扣款后必须回读余额，否则客户端商店余额不动。
    if (b.cost > 0 && b.costCur.length > 0) {
      const left = Math.max(0, Number((ctx.player?.wallets ?? {})[b.costCur] ?? 0) || 0);
      // key 必须是整数（AttributeChangeResp.attrs.key 是 int32，传字符串会 verify 失败丢帧）。
      pushAttrs(ctx, String(ctx.player?.id ?? ''), [{ key: Number(b.costCur) || 0, value: String(left) }], 0);
    }
    ctx.send(2146, { it: b.count }, 0, uuid);
    ctx.log('ZHANQIAN 2146 buy ' + b.id + ' tab=' + String(d?.intValue ?? '-') + ' cost=' + b.cost + ' grants=' + granted + '/' + b.awards.length + ' count=' + b.count);
  },
  // 第 256 轮：2147/2148/2149 由占位回包改成 ZhanQianPassData 真表实现（20 档 · 双轨）。
  // 诚实边界：客户端 TeamFbPassView.rechargeId='4184' 在 RechargeData.txt 496 行里 0 命中 ⇒ 本仓没有
  // 「购买通行证」通道，高级轨一律未购（status=0 / it3=0 / 2148 track=1 回 -1），见 zhanqian.ts 顶部注释。
  2147: (_d, ctx, uuid) => {
    // HOT resp=FundInfo；count 与战备任务族（F_Hyd）同源，取 zqtHydTick 的累计活跃度 + 已买点数。
    const body = zqPassPayload(ctx.player);
    ctx.send(2147, body, 0, uuid);
    ctx.log('ZHANQIAN 2147 pass status=' + body.status + ' count=' + body.count + ' tiers=' + body.list.length);
  },
  2148: (d, ctx, uuid) => {
    // HOT req=Int2Msg{it1:-1,it2:track} resp=IntStrs{id,strs}；客户端 it1 恒 -1（档位 id 丢弃）⇒ 整轨一次领完。
    const r = zqPassClaim(ctx.player, d?.it1, d?.it2);
    if (!r.ok) {
      ctx.log('ZHANQIAN 2148 reject ' + String(r.reason ?? 'unknown') + ' track=' + String(d?.it2 ?? '-') + (r.superTrack ? ' no-recharge' : ''));
      return ackCode(ctx, 2148, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of r.items) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(2148, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log('ZHANQIAN 2148 claim tiers=' + r.strs.join(',') + ' grants=' + granted + '/' + r.items.length);
  },
  1576: (_d, ctx, uuid) => ctx.send(1576, passPayload(ctx.player), 0, uuid),
  1573: (_d, ctx, uuid) => ctx.send(1573, giftListPayload(ctx.player, _d?.it), 0, uuid),
  // 1574 买满/未知礼包也回 code 0：客户端回调只判 code，真正的可买状态由 1573 的 list 推，
  // 回 -1 只会弹一条无意义的错误提示。
  1574: (d, ctx, uuid) => {
    const r = giftBuyPayload(ctx.player, d?.intValue, d?.strValue);
    // AC-007：needSign 门槛未满足回负码拒绝（客户端回调只判 code，负码不弹奖励面板、列表由 1573 推）。
    if (!r.ok && r.reason === 'need-sign') {
      ctx.log('WYHD 1574 reject need-sign gift=' + String(d?.strValue ?? '-') + ' type=' + String(d?.intValue ?? '-'));
      return ackCode(ctx, 1574, -1, uuid);
    }
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    if (r.ok) world.save();
    ctx.send(1574, { it: r.it }, 0, uuid);
    if (r.ok) ctx.send(1573, giftListPayload(ctx.player, d?.intValue), 0, 0);
  },
  1577: (d, ctx, uuid) => {
    const r = passClaimPayload(ctx.player, d?.it2);
    // batch28b AC-001：真发奖走 grantSignItems（背包 S2C_10/钱包推送）。
    // 客户端 getPanelReward 只判 code 后重发 1576、从不自弹奖励面板，故不发 S2C_32。
    if (r.items.length > 0) grantSignItems(ctx, ctx.player, { items: r.items });
    if (r.strs.length) world.save();
    ctx.send(1577, { strs: r.strs }, 0, uuid);
  },
  1588: (d, ctx, uuid) => {
    const r = zunBuyPayload(ctx.player, d?.it);
    world.save();
    ctx.send(1588, { it: r.it }, 0, uuid);
  },
  // ---- 第 119 轮：TBC 轮制排行榜 1662/1665（bodyless，共用 GuiNaRankInfo，复用 mtFavorRank）----
  1313: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1313, -1, uuid);
    ctx.send(1313, hyPassPayload(p), 0, uuid);
  },
  // 1314 领战令 {it1:-1（客户端不传档位）, it2:0 免费档 / 1 付费档} -> IntStrs{id:lane, strs:[档位 id]}
  1314: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1314, -1, uuid);
    const lane = Number(d?.it2) === 1 ? 1 : 0;
    const r = hyPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(1314, { id: lane, strs: [] }, -1, uuid);
      ctx.log("HALFYEAR PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1314, { id: lane, strs: [r.rowId] }, 0, uuid);
    ctx.log("HALFYEAR PASS " + p.name + " lane=" + lane + " row=" + r.rowId);
  },
  // 1315 礼包已购次数 IntStrMsgList（it:0 Gift1Data / 1 Gift2Data）
  1315: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1315, -1, uuid);
    ctx.send(1315, hyGiftPayload(Number(d?.it) === 1 ? 1 : 0, p), 0, uuid);
  },
  // 1316 领免费礼包 {intValue:组, strValue:礼包 id} -> IntMsg{it:领取后已购次数}
  1316: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1316, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = hyGiftClaim(lane, p, id);
    if (!r.ok) {
      ctx.send(1316, { it: r.bought }, -1, uuid);
      ctx.log("HALFYEAR GIFT REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1316, { it: r.bought }, 0, uuid);
    ctx.log("HALFYEAR GIFT " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1317 兑换面板 NewYearInfo（HalfYearExchangeData + 庆典币 exChangeItemId）
  1318: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1318, -1, uuid);
    const id = String(d?.strValue ?? '');
    const qty = Number(d?.intValue) || 1;
    const snap = springBag0Snapshot(p, hyExchangeItemId());
    const r = hyExchangeBuy(p, id, qty);
    if (!r.ok) {
      ackCode(ctx, 1318, -1, uuid);
      ctx.log("HALFYEAR EXCHANGE REJECT " + p.name + " id=" + id + " qty=" + qty);
      return;
    }
    if (r.cost.length && !consumeItems(p, r.cost)) {
      ackCode(ctx, 1318, -1, uuid);
      return;
    }
    for (const c of r.cost) springPushBag0Spend(ctx, c.tempId, snap);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1318, 0, uuid);
    ctx.log("HALFYEAR EXCHANGE " + p.name + " id=" + id + " qty=" + qty);
  },
  // 1319 版本号兜底（客户端没有调用点，与 1330 同口径回 999）
  1527: (_d, ctx, uuid) => ctx.send(1527, fateShopPayload(ctx.player), 0, uuid),
  // 1528 IntStrMsg{intValue:数量, strValue:兑换 id}：只有 req 类型 → 空 ack 当成功、带 code=-1 当失败。
  1528: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateShopBuy(p, d?.strValue, d?.intValue);
    if (!p || !r.ok) {
      ackCode(ctx, 1528, -1, uuid);
      return;
    }
    if (r.cost.length && consumeItems(p, r.cost)) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ackCode(ctx, 1528, 0, uuid);
    ctx.log("FATE SHOP BUY " + p.name + " id=" + String(d?.strValue ?? "") + " n=" + r.grants.length);
  },
  1529: (d, ctx, uuid) => ctx.send(1529, fateGiftPayload(ctx.player, d?.it), 0, uuid),
  // 1530 IntStrMsg{intValue:type, strValue:礼包 id} -> IntMsg{it:1 买到}：只结算 currPrice == 0 的免费档。
  1530: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateGiftBuy(p, d?.intValue, d?.strValue);
    if (p && r.ok) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
      ctx.log("FATE GIFT BUY " + p.name + " type=" + Number(d?.intValue ?? 0) + " id=" + String(d?.strValue ?? ""));
    }
    ctx.send(1530, { it: r.it }, r.ok ? 0 : -1, uuid);
  },
  1483: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1483, -1, uuid);
    ctx.send(1483, tbcPassPayload(p), 0, uuid);
  },
  // 1484 领通行证奖励：{it1:-1, it2:0 普通 / 1 高级} -> IdStrs（一次领完该档所有可领档位）
  1484: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcPassClaim(p, Number(d?.it2 ?? 0));
    if (!p || !r.ok) {
      ctx.send(1484, { id: 0, strs: [] }, -1, uuid);
      ctx.log("TBC PASS CLAIM REJECT " + (p?.name ?? "-"));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1484, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("TBC PASS CLAIM " + p.name + " n=" + r.strs.length + " type=" + r.id);
  },
  // 1485 买活跃度：{it:要补的点数} -> FundInfo（客户端只判 code 后重发 1483）
  1486: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1486, -1, uuid);
    ctx.send(1486, tbcGiftPayload(p, Number(d?.it ?? 0)), 0, uuid);
  },
  // 1487 领免费礼包：{intValue:type, strValue:giftId} -> IntMsg{it:已购次数}
  1487: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcGiftBuy(p, Number(d?.intValue ?? 0), String(d?.strValue ?? ''));
    if (!p || !r.ok) {
      ctx.send(1487, { it: 0 }, -1, uuid);
      ctx.log("TBC GIFT REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1487, { it: r.count }, 0, uuid);
    ctx.log("TBC GIFT " + p.name + " id=" + String(d?.strValue ?? '') + " n=" + r.count);
  },
  // 1488 兑换面板 NewYearInfo：ydAllcount = 背包庆典币数量，ydcount = 今日已兑换次数
  1489: (d, ctx, uuid) => {
    const p = ctx.player;
    const coin = tbcExchangeCoinId();
    const snap = p ? springBag0Snapshot(p, coin) : [];
    const r = tbcExchangeBuy(p, String(d?.strValue ?? ''), Number(d?.intValue ?? 0));
    if (!p || !r.ok) {
      ackCode(ctx, 1489, -1, uuid);
      ctx.log("TBC EX REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? '') + " why=" + (r.reason ?? ''));
      return;
    }
    if (r.cost > 0) springPushBag0Spend(ctx, coin, snap);
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1489, 0, uuid);
    ctx.log("TBC EX " + p.name + " id=" + String(d?.strValue ?? '') + " cost=" + r.cost + " today=" + r.today);
  },
  // 1490 年兽结算（只推号，客户端申请时给一帧空壳避免 null）
  918: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 918, -1, uuid);
    ctx.send(918, labourPassPayload(p), 0, uuid);
  },
  // 919 领战令 Int2Msg{it1:-1, it2:0 普通档 / 1 超级档} -> IntStrs（客户端不传档位 id，服务端自选第一个可领档）
  919: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 919, -1, uuid);
    const lane = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const r = labourPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(919, null, -1, uuid);
      ctx.log("LABOUR PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(919, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(918, labourPassPayload(p));
    ctx.log("LABOUR PASS " + p.name + " lane=" + lane + " id=" + r.id);
  },
  // 920 买活跃度 IntMsg{it:缺口点数} -> FundInfo（客户端 1 点 = 1 绑钻，p.gold 就是 10004）
  921: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 921, -1, uuid);
    ctx.send(921, labourGiftPayload(p, Number(d?.it ?? 0) === 1 ? 1 : 0), 0, uuid);
  },
  // 922 买礼包 IntStrMsg{intValue:组, strValue:礼包 id} -> IntMsg{it:已购次数}（免费档 / 10004 绑钻档）
  922: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 922, -1, uuid);
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = labourGiftBuy(p, type, id, p.gold ?? 0);
    if (!r.ok) {
      ctx.send(922, { it: r.it }, -1, uuid);
      ctx.log("LABOUR GIFT REJECT " + p.name + " type=" + type + " id=" + id);
      return;
    }
    if (r.price > 0) p.gold = Math.max(0, (p.gold ?? 0) - r.price);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(922, { it: r.it }, 0, uuid);
    ctx.push(921, labourGiftPayload(p, type));
    ctx.log("LABOUR GIFT " + p.name + " type=" + type + " id=" + id + " price=" + r.price);
  },
  // 923 兑换面板 NewYearInfo（ydAllcount = 背包福字实时数量，LabourDayBuyView 用它算最大可买数）
  1763: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1763, -1, uuid);
    ctx.send(1763, labourGift3Payload(p), 0, uuid);
  },
  // ---- 新手活动（XinShou，server/src/xinshou.ts）第 100 轮：1171–1188 十八号 ----
  // 1171 签到面板 QDInfo（XinShouSignedData 5 天；客户端进界面就发，无请求体）
  744: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 744, -1, uuid);
    const id = String(d?.strValue ?? '');
    const cur = sfExchangeCurrency();
    const snap = springBag0Snapshot(p, cur);
    const r = sfExchangeApply(p, id, d?.intValue);
    if (!r.ok) {
      ctx.log('SPRING 744 fail id=' + id + ' n=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '?') + ' day=' + (p.spring?.dayCount ?? 0));
      return ackCode(ctx, 744, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    springPushBag0Spend(ctx, cur, snap);
    world.save();
    ctx.log('SPRING 744 ok id=' + id + ' n=' + r.count + ' cost=' + (r.cost?.count ?? 0) + ' remain=' + r.remain + ' day=' + (p.spring?.dayCount ?? 0) + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 744, 0, uuid);
  },
  // 756 领取礼物三页的档：客户端用 T.sendMsg 发（无回调、不读响应），刷新只认 S2C_755 单行回推。
  // intValue 是客户端算的 whetherCirculate?1:0（只用于客户端自己分页），服务端以 strValue=行 id 为准。
  756: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(756, uuid);
    const id = String(d?.strValue ?? '');
    const r = sfGiftClaim756(p, id);
    if (!r.ok) {
      ctx.log('SPRING 756 fail id=' + id + ' reason=' + (r.reason ?? '?') + ' recharge=' + String(sfRechargeOf(p) ?? 'unwired'));
      return ctx.send(756, { intValue: 0, strValue: id }, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    if (r.view) ctx.push(755, sfAccepttask(r.view), 0, 0);
    ctx.log('SPRING 756 ok id=' + id + ' times=' + r.times + ' got=' + (got.join(',') || '-'));
    ctx.send(756, { intValue: 1, strValue: id }, 0, uuid);
  },
  // 757 礼物三页全量：无 req 类型（客户端发的 {it:type} 到不了这里，decodeReq 恒 null）。
  // 结构照发（16 行、每行 list[0] 必填），充值流水未接时 status 恒 1 并打一条日志说明现状。
  757: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 757, -1, uuid);
    const r = sfQuestList757(p);
    ctx.send(757, { robotTask: r.robotTask }, 0, uuid);
    if (r.needsState) ctx.log('SPRING 757 needsState: p.spring.recharge 未接（本仓库无充值流水）→ 一次性 15 档 status 恒 1');
  },
  // 761 传家宝解锁/升级：req IdMsg{str=place}、resp IntStrMsg{intValue=等级, strValue=place}。
  // 客户端 code==0 才写 chuanJiaBaoData[place]=intValue，所以只能回真实落库等级。
  426: (d, ctx, uuid) => {
    ctx.send(426, zhanLingBody(ctx.player), 0, uuid);
  },
  // 427 Int2Msg{it1:-1,it2:track}：客户端只传轨，一次领完该轨全部可领档；回包 IntStrs{id:track,strs:[档位 id]}。
  427: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const r = zhanLingClaim(p, d?.it2, Date.now());
    if (!r.ok) {
      ctx.log('ZHANLING 427 reject reason=' + r.reason + ' track=' + String(r.track));
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    for (const g of r.granted) grantFwItem(ctx, g[0], g[1]);
    world.save();
    ctx.send(427, { id: r.track, strs: r.ids }, 0, uuid);
    // 领完立刻刷新面板，让 426 的 it2/it3 从 1（可领）变 2（已领）。
    ctx.send(426, zhanLingBody(p), 0, 0);
    ctx.log('ZHANLING 427 track=' + String(r.track) + ' claimed=[' + r.ids.join(',') + '] items=' + String(r.granted.length));
    pushRedPoint(ctx);
  },
  // 430 仅热更表：IntMsg{it:缺多少活跃度}，价格 = it × ZhanLingCLData.buyHuoYueDu(3)，货币 COST_MONEY_TYPE.GOLD_B=10004（=p.gold）。
  430: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 430, -1, uuid);
    const chk = zhanLingBuyCheck(p, d?.it, Date.now());
    if (!chk.ok || Number(p.gold ?? 0) < chk.cost) {
      ackCode(ctx, 430, -1, uuid);
      ctx.log('ZHANLING 430 reject reason=' + chk.reason + ' cost=' + String(chk.cost) + ' gold=' + String(p.gold ?? 0));
      return;
    }
    p.gold = Math.max(0, Number(p.gold ?? 0) - chk.cost);
    zhanLingApplyBuy(p, chk.points, Date.now());
    pushGoldAll(ctx, p, 0);
    world.save();
    ackCode(ctx, 430, 0, uuid);
    ctx.send(426, zhanLingBody(p), 0, 0);
    ctx.log('ZHANLING 430 buy=' + String(chk.points) + ' cost=' + String(chk.cost) + ' gold=' + String(p.gold));
  },
  // ---- 第 160 轮：轮制活动 XunHuan 非 TBC 族（651 领取/购买 + 652 主面板 + 662/665 排行榜）----
  603: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 603, -1, uuid);
    const id = String(d?.str ?? '');
    const row = tgVotRowFor(p);
    const now = Date.now();
    if (!row || id !== row.id) {
      ctx.log('TIMEGIFT 603 reject id=' + id + ' expect=' + (row?.id ?? 'none'));
      return ctx.send(603, tgVotInfo(p, now), -1, uuid);
    }
    const r = tgVotClaim(p, now);
    if (r.ok) {
      for (const [tid, n] of r.awards) {
        if (tid === '10003' || tid === '10004') {
          p.gold += scaleGold(n);
          pushAttrs(ctx, p.id, [{ key: Number(tid), value: String(p.gold) }], 0);
        } else {
          grantFwItem(ctx, tid, n);
        }
      }
      world.save();
    }
    ctx.log('TIMEGIFT 603 id=' + id + ' ok=' + r.ok + ' reason=' + (r.reason ?? '') + ' int=' + r.info.intValue);
    return ctx.send(603, r.info, r.ok ? 0 : -1, uuid);
  },
  604: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 604, -1, uuid);
    return ctx.send(604, tgVotInfo(p), 0, uuid);
  },
  // ---- 第 175 轮：名人堂 Hof 621 / 622 / 624（见 server/src/hof.ts）----
  // OLD MingRenTangRes{list:[MingRenTangInfo]}；HOT MingRenTangData{list:[MingRenTangRes{list,verNum}]}。
  // info.id 必须是配置表 mingRenTangData.id（MRT0001...），客户端 initHofMsg 以此建 Map；
  // 旧实现用玩家 id 冒充，导致名人堂每一行都匹配不到 info、永远 state=1。
  734: (d, ctx, uuid) => {
    // 春节礼包列表：it 0/1 两套；intValue = 已购买次数（客户端据此算红点）
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 0) === 1 ? 1 : 0;
    const rows = springGifts(type === 1 ? 2 : 1);
    const bought = p.springGift ?? {};
    ctx.send(734, { list: rows.map((r) => ({ intValue: bought[`${type}:${r.id}`] ?? 0, strValue: r.id })) }, 0, uuid);
    ctx.log(`SPRING GIFT LIST type=${type} rows=${rows.length}`);
  },

  735: (d, ctx, uuid) => {
    // 购买春节礼包：intValue=type(0/1)，strValue=礼包 id
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const row = springGifts(type === 1 ? 2 : 1).find((r) => r.id === id);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const key = `${type}:${id}`;
    const bought = p.springGift ?? {};
    const n = bought[key] ?? 0;
    if (row.buyNum >= 0 && n >= row.buyNum) {
      ctx.log(`SPRING GIFT sold out ${key} buyNum=${row.buyNum}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (row.currPrice > 0) {
      if (p.gold < row.currPrice) {
        ctx.log(`SPRING GIFT no money ${key} need=${row.currPrice} have=${p.gold}`);
        return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      }
      p.gold -= row.currPrice;
    }
    for (const [tid, cnt] of row.awards) grantSignItems(ctx, p, { items: [[tid, cnt]] });
    p.springGift = { ...bought, [key]: n + 1 };
    world.save();
    ctx.send(735, { it: 0 }, 0, uuid);
    ctx.send(734, { list: springGifts(type === 1 ? 2 : 1).map((r) => ({ intValue: p.springGift?.[`${type}:${r.id}`] ?? 0, strValue: r.id })) }, 0, 0);
    ctx.log(`SPRING GIFT BUY ${key} price=${row.currPrice} items=${row.awards.map(([t, c]) => `${t}x${c}`).join(',')}`);
  },

  736: (_d, ctx, uuid) => {
    // 春节战令信息（FundInfo：status 0 未购买 / 1 已购买）
    const p = ctx.player;
    if (!p) return;
    const body = springPassPayload(p);
    ctx.send(736, { ...(blankResp(736) ?? {}), ...body }, 0, uuid);
    ctx.log(`SPRING PASS INFO bought=${!!p.springPass} count=${body.count} rows=${body.list.length}`);
  },

  737: (d, ctx, uuid) => {
    // 领取战令奖励：it1=SpringPassData.id，it2=0 基础 / 1 进阶
    const p = ctx.player;
    if (!p) return;
    const id = Number(d?.it1 ?? 0);
    const tier = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const row = passRows().find((r) => r.id === id);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const pts = Math.max(Number(p.springPassCount ?? 0), Number(p.lv ?? 0));
    if (pts < row.conditionPara) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (tier === 1 && !p.springPass) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const key = tier === 1 ? `${id}:1` : `${id}`;
    const claimed = p.springPassClaimed ?? [];
    if (claimed.includes(key)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = tier === 1 ? row.superRewards : row.rewards;
    for (const [tid, n] of items) grantSignItems(ctx, p, { items: [[tid, n]] });
    p.springPassClaimed = [...claimed, key];
    world.save();
    ctx.send(737, { id: tier, strs: [String(id)] }, 0, uuid);
    ctx.log(`SPRING PASS CLAIM id=${id} tier=${tier} items=${items.map(([t, n]) => `${t}x${n}`).join(',')}`);
  },

  491: (d, ctx, uuid) => {
    // 基金（HuoDongDlg→JiJinView）：it = 基金类型（1/2/3，对应 fundData.type）
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const rows = fundRows(type);
    const bought = boughtFund(p, type);
    const claimed = p.fundClaimed ?? [];
    ctx.send(491, {
      ...(blankResp(491) ?? {}),
      type,
      status: bought ? 1 : 0,
      // 官服抓包 captures/official/20261202-c1 S2C_491（type=1，lv=18，12 档）：count=18 = 玩家进度值，
      // 不是「可领档数」（否则应为 3）。客户端 JiJinView.updatePanel 用它画进度条与本档 conditionPara 比。
      // 逐 type 的进度量纲无官服样本（type5 最高 49000 等），统一按 p.lv 下发（inferred，与本文件 492 的
      // lv>=conditionPara 闸门同口径，保证「进度条到哪、档位就能领到哪」）。
      count: Math.trunc(Number(p.lv) || 0),
      list: rows.map((r) => {
        const open = p.lv >= r.conditionPara ? 1 : 0;
        return {
          it1: r.id,
          it2: claimed.includes(`${type}:${r.id}`) ? 2 : open,
          it3: bought ? (claimed.includes(`${type}:${r.id}:1`) ? 2 : open) : 0,
        };
      }),
    }, 0, uuid);
    ctx.log(`FUND INFO type=${type} bought=${bought} rows=${rows.length} claimable=${rows.filter((r) => p.lv >= r.conditionPara).length}`);
  },

  492: (d, ctx, uuid) => {
    // 领取基金奖励：it1=类型, it2=档位 id（客户端恒 -1）, it3=0 普通 / 1 超级
    // 第 20Q 轮：客户端 JiJinView.getReward(t) 只发 `{it1:index2type[tab], it2:-1, it3:t}`
    //   （t=0 普通档 / 1 超级档，档位 id 在调用点 e.id 被丢弃）⇒ 服务端不能拿 it2 当 cfgId，
    //   否则 row 恒查不到、一律回 ErrorMsg -1（v01 2026-12-08 04:38 起 32 次 492 全 -1）。
    //   现语义：it2>0 仍按显式 id（探针/旧客户端兼容）；否则在该轨里取第一行「等级够且未领」的档位。
    const p = ctx.player;
    if (!p) return;
   const type = Number(d?.it1 ?? 1);
    const wantId = Math.trunc(Number(d?.it2 ?? -1));
   const tier = Number(d?.it3 ?? 0) === 1 ? 1 : 0;
    const rows = fundRows(type);
    const explicit = wantId > 0 ? rows.find((r) => r.id === wantId) : undefined;
    if (wantId > 0 && !explicit) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const claimed0 = p.fundClaimed ?? [];
    const row = explicit ?? rows.find((r) => p.lv >= r.conditionPara
      && !claimed0.includes(`${type}:${r.id}${tier === 1 ? ':1' : ''}`));
    if (!row) {
      ctx.log(`FUND CLAIM none type=${type} tier=${tier} lv=${p.lv} claimed=${claimed0.length}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const cfgId = row.id;
    if (p.lv < row.conditionPara) {
      ctx.log(`FUND CLAIM locked type=${type} id=${cfgId} needLv=${row.conditionPara} lv=${p.lv}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (!boughtFund(p, type)) {
      ctx.log(`FUND CLAIM not bought type=${type}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const key = `${type}:${cfgId}${tier === 1 ? ':1' : ''}`;
    const claimed = p.fundClaimed ?? [];
    if (claimed.includes(key)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = tier === 1 ? row.superItems : row.items;
    for (const [tid, n] of items) grantSignItems(ctx, p, { items: [[tid, n]] });
    p.fundClaimed = [...claimed, key];
    world.save();
    ctx.send(492, { id: tier, type, strs: [row.cfgId] }, 0, uuid);
    ctx.log(`FUND CLAIM type=${type} id=${cfgId} tier=${tier} items=${items.map(([t, n]) => `${t}x${n}`).join(',')}`);
  },






  // 498 尊享每日领取（ZunXiangView.buyBtn：statu==0 时发 {it: cfg.id}）。
  // 第 20Q 轮：旧实现只把 it 原样回声（面板靠客户端 cfg 自己弹，服务端零发奖、不记领取），
  // 真机表现「尊享领取没效果 / 绑钻不增加」。现在按 zunXiangData.dayGold/copyMapVouchers/
  // copyLuckyCoin 真发货 + 每日一次闸门（zxClaimDaily），重复领取回 ErrorMsg -1。
  498: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = Math.trunc(Number(d?.it ?? 0));
    if (!p || !Number.isFinite(id) || id <= 0) { ctx.send(498, { it: 0 }, 0, uuid); return; }
    const r = zxClaimDaily(p, id);
    if (!r.ok) {
      ctx.log('ZUNXIANG 498 reject id=' + id + ' why=' + (r.reason ?? '-'));
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    for (const [tid, n] of r.items) grantSignItems(ctx, p, { items: [[tid, n]] });
    world.save();
    ctx.send(498, { it: id }, 0, uuid);
    // 客户端 getPanelReward 只弹面板、不重拉状态（zx 调查 §9 第 3 条）⇒ 必须补推 494，
    // 否则按钮停在「领取今日奖励」、玩家会一直点（用户 13:04 截图正是这个观感）。
    ctx.send(494, zxOwnedPayload(p), 0, 0);
    ctx.log('ZUNXIANG 498 claim id=' + id + ' items=' + r.items.map(([t, n]) => t + 'x' + n).join(','));
  },
  // 748 年兽捐献：客户端 button_juanxian 发 {it: togSel.isChecked ? juanXianCostMax : 1}，
  // 回 IntMsg{it: 捐献进度百分比}（客户端 onShowJuanXianPro 用 e.it 直接当百分比画进度条与 "N%"）。
  // 第 228 轮去回显：原来把请求值原样回传（捐 20 就显示 20%，实际什么都没扣没发）。
  // 现在走 SpringConstData 真值：juanXianCost='I0120051,1' 扣料、juanXianReward='I0090165,1' 发奖、
  // 进度落 p.spring.nianDonate（sfDonateApply），746 的 donate 字段同口径读它。
};

export function registerRechargeGift(deps: RechargeGiftDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  boughtFund = deps.boughtFund;
  consumeItems = deps.consumeItems;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  pushAttrs = deps.pushAttrs;
  pushGoldAll = deps.pushGoldAll;
  pushMoneyAll = deps.pushMoneyAll;
  pushItemStock = deps.pushItemStock;
  pushRedPoint = deps.pushRedPoint;
  springBag0Snapshot = deps.springBag0Snapshot;
  springGrantAwards = deps.springGrantAwards;
  springPushBag0Spend = deps.springPushBag0Spend;
  world = deps.world;
  registerHandlers(handlers, 'modules/recharge_gift.ts');
}

// P5-1：index 仍需调用，文件末尾 export 保持函数声明行逐字不变。
export { fundRows };
