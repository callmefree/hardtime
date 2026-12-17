import { addDiamondSpent } from '../../core/spend.ts';
// 锻造/强化模块（27 个 C2S 号：强化、升星、锻造、继承、分解、洗练、坐骑信息）。
//
// 纯逻辑在 strengthen.ts（强化）、starup.ts（升星）、forge.ts（锻造/继承/洗练）、decompose.ts（分解）、
// equips.ts（装备明细）、bagslot.ts（空格位）、progress.ts（属性重算）；本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerBlacksmith(deps) 注入。
import { type Ctx, type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { bagCap, firstFreeSlot } from '../../core/bagslot.ts';
import { uptEntry, uptFrame } from '../../core/itemframe.ts';
import { type ItemRecord, type PlayerRecord } from '../../core/store.ts';
import { ts } from '../../core/time.ts';
import { getMount } from '../shared/mount/mounts.ts';
import {
  csApplyReset,
  csCanAfford,
  csLvUpPlan,
  csOpenLv,
  csPay,
  csRefundMoney,
  csResetCost,
  csResetPreview,
  csResetUnlockLv,
  csStarUpPlan,
  csState,
} from './chenshan.ts';
import { decAggregate, decCommit, decGuardReason } from './decompose.ts';
import { planEquipRefine } from './refine.ts';
import { csStrengthVerList } from '../gm/charstate.ts';
import { getEquip, isEquipId } from '../shared/equip/equips.ts';
import {
  fgChongZhuCost,
  fgInheritCost,
  fgItemLv,
  fgPanelLv,
  fgLeapCost,
  fgLeapMax,
  fgPlan,
  fgReforgeRoll,
  fgResetCost,
  fgRoll,
  fgScoreOf,
  fgSwapForge,
} from './forge.ts';
import {
  hzAdCap,
  hzCheckSubmit,
  hzCostOf,
  hzFindSlot,
  hzFinishLimit,
  hzInfoPayload,
  hzItemInfos,
  hzNeedOf,
  hzRegen,
  hzRewardOf,
  hzState,
  hzStr3Of,
} from './huozhan.ts';
import { mountActivate, mountUpgrade } from '../shared/mount/mountride.ts';
import { loadMaJiuLv } from '../shared/mount/mounts.ts';
import { EQUIP_SLOT_COUNT, equipTargetPage, viewPlayerOf, wornEquipBag, zhanliOf } from '../../core/playerview.ts';
import { pushPlayerStyle } from '../../core/playerstyle.ts';
import { applyExp, attrsOf, fourDimOf } from '../../core/progress.ts';
import { combatStatsOf } from '../shared/combat/combatstat.ts';
import {
  MAX_STREN_LV,
  STREN_PARTS,
  STREN_TYPE_EQUIP,
  costOfType,
  maxStrenLvOf,
  nextSuitThreshold,
  strenBonus,
  strenBonusSplit,
  strenNeedLvOk,
  suitLvOf,
} from '../shared/equip/strengthen.ts';
import { spiritItemIdOf, upgradeRow, upgradeRowFor } from './upgrade.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 14 个字段（register 参数类型；纯类型，零运行时）。 */
type BlacksmithDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'bagItemInfoOf'
  | 'consumeItems'
  | 'countItem'
  | 'dailyPush'
  | 'equipLvOf'
  | 'noteColdStart'
  | 'pushAttrs'
  | 'pushBag0'
  | 'pushItemStock'
  | 'pushMoneyAll'
  | 'pushMountInfo'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as BlacksmithDeps['ackCode'];
let addItemToBag = null as unknown as BlacksmithDeps['addItemToBag'];
let bagItemInfoOf = null as unknown as BlacksmithDeps['bagItemInfoOf'];
let consumeItems = null as unknown as BlacksmithDeps['consumeItems'];
let countItem = null as unknown as BlacksmithDeps['countItem'];
let dailyPush = null as unknown as BlacksmithDeps['dailyPush'];
let equipLvOf = null as unknown as BlacksmithDeps['equipLvOf'];
let noteColdStart = null as unknown as BlacksmithDeps['noteColdStart'];
let pushAttrs = null as unknown as BlacksmithDeps['pushAttrs'];
let pushBag0 = null as unknown as BlacksmithDeps['pushBag0'];
let pushItemStock = null as unknown as BlacksmithDeps['pushItemStock'];
let pushMoneyAll = null as unknown as BlacksmithDeps['pushMoneyAll'];
let pushMountInfo = null as unknown as BlacksmithDeps['pushMountInfo'];
let world = null as unknown as BlacksmithDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

function strengthLvOf(p: PlayerRecord, weidu: number, part: number): number {
  return p.strengLvs?.[`${weidu}:${part}`] ?? 0;
}

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

/**
 * r322 Stage 1（P1-3）：铁匠铺 54/61/67/68/69 改完统一「回推这一件 + 回推属性」。
 *
 * 改前这些号只回业务帧（54 StrengSuitInfo / 61 ForgeResp / 67 ReforgeResp / 68 LeapResp / 69）：
 *   · 不推 S2C_10 ⇒ 背包/穿戴格里的 itemLv/zhanli/mainAttr 仍是改前的旧快照，要等下次登录才对；
 *   · 不推属性 ⇒ 角色面板的 20024 战力与 3016 装等停在旧值（真机表现为「强化了战力不涨」）。
 * 这里统一一份：`addList` 带 `withTar` 的实例真值 + `attrsOf`（含 streng/equipLv/zhanli）。
 */
function pushForgeEcho(ctx: Ctx, p: PlayerRecord, it: ItemRecord, uuid = 0): void {
  const bag = Number(it.bag ?? 3);
  const slot = Number(it.slot ?? 0);
  // 第 19Z 轮：S2C_10 是纯推送，**恒 uuid=0**（官服 13260/13260 帧全为 0，见 /workspace/.tmp/19z/pushids.mjs）。
  // 带请求 uuid 会抢走本请求应答帧的回调（客户端回调表按 uuid 单次消费、不校验 msgId）。
  ctx.send(10, {
    addList: [bagItemInfoOf(it, bag, slot, p.createdAt, { withTar: true })],
    delList: [], uptList: [], operate: 1,
  }, 0, 0);
  const r = applyExp(p, 0);
  // batch53：精造属性计入角色面板 —— 推完整战斗键（1/2/3 攻防、5-8 四维、16/17 攻强法强、18 血上限）。
  // 旧实现只推 attrsOf（缺 1/2/3/5-8），且 16/17 只算强化，精造攻强变化根本传不到面板。
  const cs = combatStatsOf(p);
  const fd = fourDimOf(p);
  if (Number.isFinite(r.maxHp) && r.maxHp > 0) {
    ctx.maxHp = r.maxHp;
    if (ctx.hp > ctx.maxHp) ctx.hp = ctx.maxHp;
  }
  pushAttrs(ctx, p.id, attrsOf(r, {
    money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
    stren: strenBonus(p.strengLvs, [STREN_TYPE_EQUIP]),
    extraAttrs: [
      { key: 1, value: String(cs.minAtk) },
      { key: 2, value: String(cs.defense) },
      { key: 3, value: String(cs.maxAtk) },
      { key: 5, value: String(fd.naiLi) },
      { key: 6, value: String(fd.liLiang) },
      { key: 7, value: String(fd.minJie) },
      { key: 8, value: String(fd.zhiLi) },
    ],
  }), uuid);
}
/** r314 Stage 3：StrengthVerList 载荷（72 请求回包与登录批共用，单一事实源）。
 *
 * r378 Batch 19P（按 19N 诊断 P0-1）：补齐官服 20261124-s1 line 143 的四个字段。
 *   ① `equips` 只取**已穿页**（`wornEquipBag`）—— 官服 ItemsResp.items 的 currIndexX 恒 = 已穿页、
 *      currIndexY = 槽位、itemsN = 已穿件数（8）。旧实现把 bag2+bag3 两页都塞进来，件数会翻倍，
 *      而英雄页格子按 `currIndexY === part` 找件，两页同槽位会互相遮蔽。
 *   ② `usingEquipIndex` = 已穿页（官服实测 3，本服旧实现恒 0 ⇒ 英雄页背景图取错下标）。
 *   ③ `playerInfo` = ViewPlayer 快照 —— 客户端 `selectJobCallBack` 裸读
 *      `curStrengthInfo.playerInfo.playerMsg.chenghaoId`，缺了就是 TypeError（切英雄就崩）。
 *   ④ typeLvs / 分组形状在 charstate.csStrengthVerList 里统一按官服给。 */
function strengthVerPayload(p: PlayerRecord) {
  const bag = wornEquipBag(p);
  const equips = (p.items ?? [])
    .filter((it) => (it.bag ?? 0) === bag)
    .map((it) => bagItemInfoOf(it, bag, it.slot ?? 0, p.createdAt, { forList: true }));
  return csStrengthVerList({
    playerId: p.id,
    strengLvs: p.strengLvs,
    equips,
    usingEquipIndex: bag,
    playerInfo: viewPlayerOf(p, { isLook: true }),
  });
}

const handlers: Record<number, Handler> = {
  // 第 126 轮：沉山·衬衣（ChenYiDlg「衬衣」页 / ChenYiUpDlg）四号族 561/562/565/564。
  // 客户端口径：升级与升星只发裸请求，数值全靠 S2C_561/562 的 IntMsg.it（NetClient 直接 emit CHENYI_LV_UP/STARLV_UP）；
  // 重置分两步——C2S_565 拿返还清单（ChenyiResetItems.items 里出现 count<=0 客户端会弹 chenyi_fanhuan_tip 并中断），
  // 确认弹窗后 C2S_564 扣 ConstantData.chenyi_chongzhi(I0020125,1)，回 Int2Msg{it1:新等级,it2:新星级}。
  // C2S_561（无包体）-> S2C_561 IntMsg{it:升级后的等级}
  561: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 561, -1, uuid);
    if (Number(p.lv ?? 0) < csOpenLv()) {
      ctx.log('CHENSHAN 561 REJECT ' + p.name + ' why=not-open lv=' + String(p.lv));
      return ackCode(ctx, 561, -1, uuid);
    }
    const plan = csLvUpPlan(p);
    if (!plan.ok || !csCanAfford(p, plan, countItem)) {
      ctx.log('CHENSHAN 561 REJECT ' + p.name + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
      return ackCode(ctx, 561, -1, uuid);
    }
    if (plan.items.length) consumeItems(p, plan.items);
    csPay(p, plan);
    const st = csState(p);
    st.lv = Number(plan.next ?? st.lv);
    world.save();
    ctx.send(561, { it: st.lv }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 561 LV ' + p.name + ' ->' + String(st.lv) + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
  },
  // C2S_562（无包体）-> S2C_562 IntMsg{it:升星后的星级}（ChenShanStarData：star 1..25，star25 的 cost 为空=满星）
  562: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 562, -1, uuid);
    if (Number(p.lv ?? 0) < csOpenLv()) {
      ctx.log('CHENSHAN 562 REJECT ' + p.name + ' why=not-open lv=' + String(p.lv));
      return ackCode(ctx, 562, -1, uuid);
    }
    const plan = csStarUpPlan(p);
    if (!plan.ok || !csCanAfford(p, plan, countItem)) {
      ctx.log('CHENSHAN 562 REJECT ' + p.name + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
      return ackCode(ctx, 562, -1, uuid);
    }
    if (plan.items.length) consumeItems(p, plan.items);
    csPay(p, plan);
    const st = csState(p);
    st.star = Number(plan.next ?? st.star);
    world.save();
    ctx.send(562, { it: st.star }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 562 STAR ' + p.name + ' ->' + String(st.star) + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
  },
  // C2S_565（无包体）-> S2C_565 ChenyiResetItems{items}：重置预览
  565: (_d, ctx, uuid) => {
    const p = ctx.player;
    const fail = (why: string) => {
      ctx.log('CHENSHAN 565 REJECT ' + (p ? p.name : '?') + ' why=' + why);
      ctx.send(565, null, -1, uuid);
    };
    if (!p) return fail('no-player');
    const pre = csResetPreview(p);
    if (!pre.ok) return fail(String(pre.reason ?? 'blocked'));
    const items = pre.items.map((it, i) => ({
      tempId: it.tempId,
      uuid: 'chenshan-reset-' + String(i + 1),
      count: it.count,
      createTime: String(Date.now()),
    }));
    ctx.send(565, { items }, 0, uuid);
    ctx.log('CHENSHAN 565 PREVIEW ' + p.name + ' lv=' + String(csState(p).lv) + ' star=' + String(csState(p).star) + ' items=' + JSON.stringify(pre.items));
  },
  // C2S_564（无包体）-> S2C_564 Int2Msg{it1:1,it2:1}：重置确认（扣 chenyi_chongzhi，材料回包、货币返账）
  564: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 564, -1, uuid);
    if (Number(p.lv ?? 0) <= csResetUnlockLv()) {
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=level-gate lv=' + String(p.lv));
      return ackCode(ctx, 564, -1, uuid);
    }
    const fee = csResetCost();
    if (!fee.length || !consumeItems(p, fee)) {
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=no-fee need=' + JSON.stringify(fee));
      return ackCode(ctx, 564, -1, uuid);
    }
    const r = csApplyReset(p);
    if (!r.ok) {
      // 前置条件不满足：把刚扣的重置券退回，保持存档一致
      for (const it of fee) addItemToBag(ctx, it.tempId, it.count);
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=' + String(r.reason ?? 'blocked'));
      return ackCode(ctx, 564, -1, uuid);
    }
    for (const it of r.items) addItemToBag(ctx, it.tempId, it.count);
    csRefundMoney(p, r.money, r.gold);
    world.save();
    const st = csState(p);
    ctx.send(564, { it1: st.lv, it2: st.star }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 564 RESET ' + p.name + ' ->lv1/star1 refund=' + JSON.stringify(r.items) + ' money=' + String(r.money) + ' gold=' + String(r.gold) + ' fee=' + JSON.stringify(fee));
  },
  // C2S_504（无请求体）-> S2C_504 HuoZhanInfo：三页签 × 三格的货栈订单板快照。
  // HuozhanDlg.onShowHuoZhanInfo 与 HuoZhanManager.dealMsg_504 都监听；leftRefreshCount 必须恒定 3 条
  // （HuozhanDlg.renderListItem 直接 leftRefreshCount[tab.selectIndex].it1，无判空）。
  504: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(504, null, -1, uuid);
      return;
    }
    const body = hzInfoPayload(p);
    ctx.send(504, body, 0, uuid);
    const st = hzState(p);
    ctx.log('HUOZHAN 504 board ' + p.name + ' finish=' + JSON.stringify(st.finish));
  },
  // C2S_501 Int2Msg{it1:页签1..3, it2:槽位0..2} -> S2C_501 Str3Msg：换单。
  // 扣次数顺序与客户端 searchOrder 一致：先 it1（免费/广告），再 it2（付费）。
  501: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { strValue1: '', strValue2: '', strValue3: '' };
    if (!p) return ctx.send(501, empty, -1, uuid);
    const tab = Number(d?.it1 ?? 0);
    const slot = Number(d?.it2 ?? -1);
    if (!(tab >= 1 && tab <= 3) || !(slot >= 0 && slot < 3)) return ctx.send(501, empty, -1, uuid);
    const st = hzState(p);
    const r = st.refresh[tab - 1];
    if (r.free > 0) r.free -= 1;
    else if (r.paid > 0) r.paid -= 1;
    else return ctx.send(501, empty, -1, uuid);
    const next = hzRegen(p, st, tab, slot);
    world.save();
    ctx.send(501, hzStr3Of(next), 0, uuid);
    ctx.log('HUOZHAN 501 search tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
      + ' free=' + String(r.free) + ' paid=' + String(r.paid));
  },
  // C2S_502 IntStr2Msg{intValue:0 广告刷新 / 1 付费刷新 / 2 放弃订单, strValue:订单实例 id, strValue2:广告标记}
  //   -> S2C_502 Str3Msg（新订单；放弃订单只回 code=0）。消耗口径见 hzCostOf（与客户端展示同源）。
  502: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { strValue1: '', strValue2: '', strValue3: '' };
    if (!p) return ctx.send(502, empty, -1, uuid);
    const mode = Number(d?.intValue ?? -1);
    const uidS = String(d?.strValue ?? '');
    const st = hzState(p);
    const hit = hzFindSlot(st, uidS);
    if (!hit) return ctx.send(502, empty, -1, uuid);
    const { tab, slot } = hit;
    // 2 = 放弃订单：清空该格，不扣次数、不退款（客户端 onGiveUpOrder 只判 code）
    if (mode === 2) {
      st.slots[tab - 1][slot] = null;
      st.ads[tab - 1][slot] = 0;
      world.save();
      ctx.send(502, empty, 0, uuid);
      ctx.log('HUOZHAN 502 giveup tab=' + String(tab) + ' slot=' + String(slot) + ' ' + uidS);
      return;
    }
    const r = st.refresh[tab - 1];
    if (mode === 0) {
      // 广告刷新：服务端只能信任客户端 SDK 回调，按 advertData.times 封顶
      if ((st.ads[tab - 1][slot] ?? 0) >= hzAdCap(tab)) return ctx.send(502, empty, -1, uuid);
      if (r.free <= 0) return ctx.send(502, empty, -1, uuid);
      r.free -= 1;
      st.ads[tab - 1][slot] = (st.ads[tab - 1][slot] ?? 0) + 1;
      const next = hzRegen(p, st, tab, slot);
      world.save();
      ctx.send(502, hzStr3Of(next), 0, uuid);
      ctx.log('HUOZHAN 502 ad tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
        + ' ads=' + String(st.ads[tab - 1][slot]) + ' free=' + String(r.free));
      return;
    }
    if (mode === 1) {
      const cost = hzCostOf(tab, r.paid);
      const have = cost.currency === 'gold' ? p.gold : p.money;
      if (have < cost.amount) return ctx.send(502, empty, -1, uuid);
      if (cost.currency === 'gold') { p.gold -= cost.amount; addDiamondSpent(p, cost.amount); }
      else p.money -= cost.amount;
      if (r.paid > 0) r.paid -= 1;
      st.ads[tab - 1][slot] = 0;
      const next = hzRegen(p, st, tab, slot);
      world.save();
      ctx.send(502, hzStr3Of(next), 0, uuid);
      ctx.log('HUOZHAN 502 paid tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
        + ' cost=' + cost.currency + 'x' + String(cost.amount) + ' paid=' + String(r.paid));
      return;
    }
    return ctx.send(502, empty, -1, uuid);
  },
  // C2S_503 IdStrs{id:订单实例 id, strs:物品 uuid[]} -> S2C_503 Int2Msg{it1:页签, it2:成交后累计数}。
  // 旧表（proto/msgmap.json）里 503 没有响应类型，encodeResp 会抛「no response type for msgId 503」，
  // 所以旧表只回 ack 帧（客户端回调只看 code）。
  503: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { it1: 0, it2: 0 };
    const fail = (why: string) => {
      ctx.log('HUOZHAN 503 reject ' + (p?.name ?? '?') + ' why=' + why);
      return ctx.send(503, empty, -1, uuid);
    };
    if (!p) return fail('no-player');
    const uidS = String(d?.id ?? '');
    const raw = (d as { strs?: unknown } | null)?.strs;
    const uuids = Array.isArray(raw) ? raw.map((x) => String(x)) : [];
    const st = hzState(p);
    const hit = hzFindSlot(st, uidS);
    if (!hit) return fail('order-not-found');
    const { tab, slot, def } = hit;
    if ((st.finish[tab - 1] ?? 0) >= hzFinishLimit(tab)) return fail('finish-limit ' + String(st.finish[tab - 1]));
    const recs: Array<{ uuid: string; tempId: string; count: number }> = [];
    for (const u of uuids) {
      const rec = (p.items ?? []).find((it) => it.uuid === u);
      if (!rec || recs.some((x) => x.uuid === u)) return fail('item ' + u);
      recs.push(rec as { uuid: string; tempId: string; count: number });
    }
    const why = hzCheckSubmit(def, recs);
    if (why) return fail('check ' + why);
    const need = hzNeedOf(def);
    let left = need.count;
    for (const rec of recs) {
      if (left <= 0) break;
      const take = Math.min(rec.count ?? 0, left);
      rec.count -= take;
      left -= take;
    }
    p.items = (p.items ?? []).filter((it) => (it.count ?? 0) > 0);
    const reward = hzRewardOf(def);
    for (const it of reward.items) addItemToBag(ctx, it.tempId, it.count);
    for (const it of reward.surpriseItems) addItemToBag(ctx, it.tempId, it.count);
    st.finish[tab - 1] = (st.finish[tab - 1] ?? 0) + 1;
    st.slots[tab - 1][slot] = null;
    st.ads[tab - 1][slot] = 0;
    // r318 Stage 2a：TH012（完成 1 次货栈订单）—— 只在成交成功（已扣料、已发奖）路径推进。
    dailyPush(ctx, 'huozhan');
    world.save();
    const body = { it1: tab, it2: st.finish[tab - 1] };
    ctx.send(503, body, 0, uuid);
    // S2C_505 HuoZhanReward：纯推送（NetClient.netFun 直接 showDlg(HuozhanRewardDlg)）
    ctx.push(505, {
      items: hzItemInfos(reward.items, 'order' + String(tab)),
      surpriseItems: hzItemInfos(reward.surpriseItems, 'star' + String(tab)),
    }, 0, 0);
    ctx.log('HUOZHAN 503 finish ' + p.name + ' tab=' + String(tab) + ' cfg=' + def.id + ' order=' + uidS
      + ' reward=' + JSON.stringify(reward.items) + ' count=' + String(st.finish[tab - 1]));
  },
  // 54 强化连锁升阶：OLD C2S IntMsg{it} → S2C Int2Msg{it1,it2}；
  // HOT 1.0.482 C2S/S2C 均为 StrengSuitInfo{type,verNum,playerId,level}。
  // QiangHuaLianSuoDlg.onUpJie 回调用 t.level 作阶数，并原样带 t.type/verNum/playerId
  // 回查 strengthenMap；level 取服务端真实 state（该维度 10 部位最小等级），不伪造官方数值。
  //
  // r322 Stage 1（D5，P0-4）：改前是「10 个部位各 +1、**不扣任何费用**、回包 level = 最小等级」——
  //   ① 只覆盖 10 个部位（客户端面板是 16 部位，6 个部位永远练不上去）；
  //   ② 白送：`StrenExpendLvData` 的绑金与部位材料一分不扣，等于无限免费强化；
  //   ③ 回包 level 不是「阶」而是最小等级，`QiangHuaLianSuoDlg` 拿它去比 `StrenTaoZhuangData.suitLv` 永远对不上。
  // 现口径：**逐阶推进 + 全 16 部位逐级真扣费**，只推到下一个阶阈值（`StrenTaoZhuangData.strengLv`），
  // 回包 level = 真实 suitLv（`suitLvOf`，取 16 部位最低级判阶，inferred）。钱/材料不够就停在当前阶，不白送。
  54: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // C2S 54：OLD 表是 IntMsg{it}，HOT 表 1.0.482 换成 StrengSuitInfo{type,verNum,playerId,level}，
    // 维度在 type 里（此前只读 it，热更客户端点任何维度都回落成 2）。
    const weidu = Number(d?.it ?? d?.type ?? 2);
    // r393 Batch 20R（P0）：消耗行与满级哨兵都按**强化口径**取（与 C2S_53 同源，见 strengthen.ts 的 costOfType）：
    //   type=2 装备(StrenExpendLvData, 600 级) / type=3 英雄(HeroStrenExpendLvData, 300 级)，
    //   verNum=1 是 TBC 线（材料 I0020013）。改前恒按装备表 ver0 扣，英雄页直接「强化已满级」。
    const strenType = Number(d?.type ?? STREN_TYPE_EQUIP);
    const verNum = Number(d?.verNum ?? 0);
    const maxLv = maxStrenLvOf(strenType);
    const tbcLv = Number((p as { tbcLv?: number } | null)?.tbcLv ?? 0);
    p.strengLvs = p.strengLvs ?? {};
    const lvOf = (part: number) => p.strengLvs?.[`${weidu}:${part}`] ?? 0;
    const minLv = () => {
      let m = Infinity;
      for (let i = 0; i < STREN_PARTS; i++) m = Math.min(m, lvOf(i));
      return Number.isFinite(m) ? m : 0;
    };
    const target = nextSuitThreshold(p.strengLvs, weidu, strenType) ?? maxLv;
    let goldSpent = 0;
    let steps = 0;
    let stop = '';
    // 一级一级地推：**同一级的所有部位全付得起才一起升**（避免出现半级台阶、也避免阶判定被单个部位卡住）
    while (minLv() < target) {
      const cur = minLv();
      if (cur >= maxLv) { stop = '强化已满级'; break; }
      const row = costOfType(strenType, cur, verNum);
      if (!row) { stop = '强化已满级'; break; }
      if (!strenNeedLvOk(row, p.lv, tbcLv)) { stop = `需要等级 ${row.needLv}`; break; }
      const todo = [];
      for (let part = 0; part < STREN_PARTS; part++) if (lvOf(part) === cur) todo.push(part);
      // 预检：金币与 16 部位材料是否都够（不够就整级不动，绝不半扣）
      let goldNeed = 0;
      const mats = new Map<string, number>();
      for (const part of todo) {
        goldNeed += row.gold;
        const need = row.parts[part];
        if (need) mats.set(need.tempId, (mats.get(need.tempId) ?? 0) + need.count);
      }
      if (goldNeed > p.money) { stop = '绑金不足'; break; }
      let short = '';
      for (const [tempId, count] of mats) {
        if (countItem(p, tempId) < count) { short = `${tempId} x${count}`; break; }
      }
      if (short) { stop = `材料不足（需要 ${short}）`; break; }
      p.money -= goldNeed;
      goldSpent += goldNeed;
      for (const [tempId, count] of mats) { consumeItems(p, [{ tempId, count }]); pushItemStock(ctx, p, tempId); }
      for (const part of todo) p.strengLvs[`${weidu}:${part}`] = cur + 1;
      steps += 1;
    }
    const level = suitLvOf(p.strengLvs, weidu, strenType);
    world.save();
    ctx.log(`STRENGTH LINK weidu=${weidu} min=${minLv()} target=${target} steps=${steps} gold=${goldSpent} suitLv=${level}${stop ? ' stop=' + stop : ''}`);
    ctx.send(54, {
      type: Number(d?.type ?? 0),
      verNum: Number(d?.verNum ?? 0),
      playerId: String(d?.playerId ?? ''),
      level,
    }, 0, uuid);
    // P1-3：一件装备都没变（部位等级是玩家状态），但属性/装等/战力必须回推，否则面板停在旧值。
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, [STREN_TYPE_EQUIP]),
    }), uuid);
  },
  // ---- 第 164 轮：装备分解 Decompose 族 59 / 60 / 66（铁匠铺 DecomposeDlg / DecomposeGoodsPreDlg）----
  // 59 确认分解（两表都有 req 类型、都无 resp）：删装备 + 入材料，回执走 ack。
  59: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 59, -1, uuid);
    const raw = d && Array.isArray(d.items) ? d.items : [];
    // r322 Stage 1（P0-6）：**分解守卫**。客户端只按「自动分解设置」离线筛一遍，
    // 任意被改包/旧版客户端都能把身上装备、锁着的、镶宝石的、精造过的装备一起发过来；
    // 服务端不挡 = 直接销毁玩家资产（不可恢复）。四类一律跳过（不是整单失败，其余照分解）。
    //   ① 已穿（bag 2/3）；② 上锁（it.lock）；③ 镶过宝石（p.baoshi 台账里出现过该 uuid）；
    //   ④ 精造/升星过（stone>0 或 star>0，或 forgeAttr 与默认不同）。
    const gemLedger = JSON.stringify(p.baoshi ?? {});
    const guarded: string[] = [];
    const uuids = raw.map((x) => String(x)).filter((id) => {
      const it = p.items.find((y) => y.uuid === id);
      if (!it) return false;
      const why = decGuardReason(it, gemLedger);
      if (why) { guarded.push(id + ':' + why); return false; }
      return true;
    });
    const r = decCommit(p.items, uuids);
    if (!r.ok) return ackCode(ctx, 59, -1, uuid);
    // batch60：装备分解累计次数（冒险指南 F_Decompose 真实进度源：按成功移除的件数累加）。
    p.decomposeTotal = Math.max(0, Math.trunc(Number(p.decomposeTotal) || 0)) + Math.max(0, r.removed.length);
    // r322 Stage 1（P0-6）：回包补 delList —— 改前只 ack，客户端的分解列表靠本地删，
    // 重开面板时又会从 S2C_4 的背包快照里把已分解的格子画回来（「分解无幽灵格」的根因）。
    const gone = p.items.filter((x) => r.removed.includes(x.uuid));
    p.items = p.items.filter((x) => !r.removed.includes(x.uuid));
    // r381 Batch 19Y（A）：分解的「获得面板」S2C_32。19U 诊断坐实官服在 C2S_59 之后 +141ms 必发一帧
    //   S2C_32 ItemsResp（captures/official/20261123-1902 seq 4993：{"items":[{"tempId":"I0100002","count":27},
    //   {"tempId":"I0100001","count":18}]}），客户端唯一入口是 NetClient @19549 的
    //   netFun[S2C_32]=function(n,t){t&&q.showRewardPanel(t.items)}。我方此前只有任务奖励会发，
    //   分解路径 0 帧 ⇒ 玩家看不到「获得 X」结算面板（19U §A.4）。
    //   帧形照官服逐字段：官服 28 字节帧里**只有 items[{tempId,count}]**（field2），没有 weidu、
    //   没有 uuid/槽位 —— 实测把 wvItemsResp 的完整行塞进去会多编码 0800/1200/2800/3000/4800/5000/7001/7800/800101
    //   共 9 段零值（protobufjs 对显式 0 也编码），与官服 hex 120c0a084930313030303032181b 不符。
    //   所以这里只写官服实际出现的两个字段。
    const decItems = r.materials.map((m) => ({ tempId: m.strValue, count: m.intValue }));
    if (decItems.length) ctx.send(32, { items: decItems }, 0, 0);
    for (const m of r.materials) {
      if (m.strValue.startsWith('I')) pushBag0(ctx, m.strValue, m.intValue);
    }
    world.save();
    // 第 19Z 轮：S2C_10 恒 uuid=0（官服 13260/13260），应答由末尾的 ackCode(59) 承担。
    ctx.send(10, {
      addList: [],
      delList: gone.map((it) => ({
        tempId: it.tempId, uuid: it.uuid, count: it.count,
        currIndexX: Number(it.bag ?? 0), currIndexY: Number(it.slot ?? 0),
      })),
      uptList: [], operate: 1,
    }, 0, 0);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, [STREN_TYPE_EQUIP]),
    }), uuid);
    ctx.log(`DECOMPOSE 59 items=${r.removed.length} mats=${r.materials.length} guarded=${guarded.length}${guarded.length ? ' (' + guarded.join(',') + ')' : ''}`);
    ackCode(ctx, 59, 0, uuid);
  },
  // 60 自动分解设置（DecomposeSet 原样落档，无 resp）：客户端拿 0 码后把同一对象写回 playerData.decomposeSetData。
  60: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 60, -1, uuid);
    const q = d && Array.isArray(d.qualityInfo) ? d.qualityInfo : [];
    p.decomposeSet = {
      qualityInfo: q.map((x) => ({ it1: Number(x?.it1 ?? 0) || 0, it2: Number(x?.it2 ?? 0) || 0, it3: Number(x?.it3 ?? 0) || 0 })),
      isHigtScore: Number(d?.isHigtScore ?? 0) || 0,
      isBind: Number(d?.isBind ?? 0) || 0,
      isUnlockedHuanhuaEquip: Number(d?.isUnlockedHuanhuaEquip ?? 0) || 0,
      isMonengEquip: Number(d?.isMonengEquip ?? 0) || 0,
    };
    // 第 165 轮：保存后按协议回推 S2C_65 DecomposeSet（客户端 NetClient 会写入 playerData.decomposeSetData）；
    // DecomposeDlg.initAutoSet 对 qualityInfo 裸下标 [0..3]，所以必须恰好 4 行。旧表无 isMonengEquip 字段。
    while (p.decomposeSet.qualityInfo.length < 4) p.decomposeSet.qualityInfo.push({ it1: 0, it2: 0, it3: 0 });
    p.decomposeSet.qualityInfo.length = 4;
    world.save();
    const ds = p.decomposeSet;
    const body65: Record<string, unknown> = {
      qualityInfo: ds.qualityInfo.map((x) => ({ it1: x.it1, it2: x.it2, it3: x.it3 })),
      isHigtScore: ds.isHigtScore, isBind: ds.isBind, isUnlockedHuanhuaEquip: ds.isUnlockedHuanhuaEquip,
    };
    body65.isMonengEquip = ds.isMonengEquip;
    ctx.push(65, body65, 0, 0);
    ctx.log(`DECOMPOSE 60 set quality=${ds.qualityInfo.length}`);
    ackCode(ctx, 60, 0, uuid);
  },
  // 66 分解材料预览（仅热更表有 resp=IntStrMsgList；旧表无 req/resp，客户端不发）：list 至少 1 行，空则 -1。
  66: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 66, -1, uuid);
    const raw = d && Array.isArray(d.items) ? d.items : [];
    const tempIds: string[] = [];
    for (const x of raw) {
      const it = p.items.find((y) => y.uuid === String(x));
      if (it) tempIds.push(it.tempId);
    }
    const list = decAggregate(tempIds);
    if (list.length === 0) return ackCode(ctx, 66, -1, uuid);
    ctx.send(66, { list, hdEndTime: '' }, 0, uuid);
    ctx.log(`DECOMPOSE 66 preview items=${tempIds.length} mats=${list.length}`);
  },
  // ---- 第 165 轮：铁匠铺 精造 61 / 精造重置 69 / 重铸 67 / 突魄 68 ----
  // 61 精造：type=0 扣费并重掷（结果存 pendingForge），type=1 才算落库（客户端不发属性，只能靠服务端缓存）。
  // 两表都有 ForgeReq/ForgeResp，所以不 gate isHot。
  61: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 61, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.equipUUID ?? ''));
    if (!it) return ackCode(ctx, 61, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 61, -1, uuid);
    // batch53：RuleData「拥有精造属性的装备可进行精造」+ EquipsData.jingZao=1 才是可精造装备；
    // 非精造装备按错误表 e_equip15(10315) 拒绝。
    if (!cfg.jingZao) return ackCode(ctx, 61, -1, uuid);
    const type = Number(d?.type ?? 0) || 0;
    const locks = Array.isArray(d?.lockIndex)
      ? (d!.lockIndex as unknown[]).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    // batch53：未精造装备默认无属性（官服 42412 件样本 0 条 forgeAttr），不再伪造 4 条。
    // 允许首次精造直接为该装备生成属性（接受「打造→精造属性出现」），但 type=1 必须有本次落库内容，
    // 无 pending 时按错误表 e_equip16(10316)「该装备没有可以保存的精造属性」拒绝。
    const stored = it.forgeAttr && it.forgeAttr.length ? it.forgeAttr : [];
    if (type === 1) {
      if (!it.pendingForge || !it.pendingForge.length) {
        ctx.log('FORGE 61 save reject ' + it.tempId + ' no-pending');
        return ackCode(ctx, 61, -1, uuid);
      }
      const committed = it.pendingForge;
      it.forgeAttr = committed.map((a) => ({ attrName: a.attrName, attrParam: a.attrParam, quality: a.quality }));
      it.forgeScore = fgScoreOf(it.forgeAttr, it.tempId, fgPanelLv(it, cfg));
      delete it.pendingForge;
      // r318 Stage 2a：TH013（完成 3 次装备精造）—— **只挂 type=1 落库分支**。
      //   type=0 是「扣费重掷」，结果只进 pendingForge，玩家可以重掷 N 次再落库一次，
      //   挂在重掷上会把次数刷成 N；官服「完成 3 次精造」语义是 3 次真正被采纳的精造。
      dailyPush(ctx, 'forge');
      world.save();
      ctx.send(61, { type: 1, forgeAttr: it.forgeAttr, lucky: it.lucky ?? 0, stone: it.stone ?? 0, equipUUID: it.uuid, score: it.forgeScore }, 0, uuid);
      // r322 Stage 1（P1-3）：落库后回推这一件 + 属性（改前只回 61，背包/面板要等重登才刷新）
      pushForgeEcho(ctx, p, it, uuid);
      ctx.log('FORGE 61 save ' + it.tempId + ' attrs=' + it.forgeAttr.length + ' lucky=' + (it.lucky ?? 0));
      return;
    }
    // 锁只能锁已存在的属性槽；未精造装备忽略 lockIndex（防止凭空锁 0 个槽仍翻倍扣石）。
    const safeLocks = stored.length ? locks.filter((i) => i < stored.length) : [];
    const plan = fgPlan(cfg, it, safeLocks.length, stored.length);
    if (p.money < plan.moneyNeed) return ackCode(ctx, 61, -1, uuid);
    if (plan.stoneNeed > 0 && countItem(p, plan.stoneItem) < plan.stoneNeed) return ackCode(ctx, 61, -1, uuid);
    p.money -= plan.moneyNeed;
    if (plan.stoneNeed > 0) {
      consumeItems(p, [{ tempId: plan.stoneItem, count: plan.stoneNeed }]);
      pushItemStock(ctx, p, plan.stoneItem);
    }
    const roll = fgRoll(it, cfg, safeLocks, stored);
    it.pendingForge = roll.attrs;
    it.lucky = roll.lucky;
    it.stone = (it.stone ?? 0) + plan.stoneNeed;
    world.save();
    ctx.send(61, { type: 0, forgeAttr: roll.attrs, lucky: roll.lucky, stone: it.stone, equipUUID: it.uuid, score: roll.score }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('FORGE 61 roll ' + it.tempId + ' locks=' + safeLocks.length + ' money=' + plan.moneyNeed + ' stone=' + plan.stoneNeed + ' lucky=' + roll.lucky + (roll.hitLucky ? ' HIT' : ''));
  },
  // 69 精造重置：RuleData「重置成功装备记录的精造石使用数量变为0，精造幸运值变为0，同时会重新随机该装备的精造属性」，
  // 消耗档位对应的重塑之锤（品质 3/4/5）。仅热更表有该号。
  69: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 69, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.str ?? ''));
    if (!it) return ackCode(ctx, 69, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 69, -1, uuid);
    if ((it.stone ?? 0) <= 0 || cfg.quality <= 2) return ackCode(ctx, 69, -1, uuid);
    const cost = fgResetCost(cfg.quality, fgItemLv(it, cfg));
    if (!cost) return ackCode(ctx, 69, -1, uuid);
    if (countItem(p, cost.tempId) < cost.count) return ackCode(ctx, 69, -1, uuid);
    consumeItems(p, [{ tempId: cost.tempId, count: cost.count }]);
    pushItemStock(ctx, p, cost.tempId);
    const roll = fgRoll({ itemLv: it.itemLv, lucky: 0 }, cfg, [], []);
    it.forgeAttr = roll.attrs;
    it.forgeScore = roll.score;
    it.lucky = 0;
    it.stone = 0;
    delete it.pendingForge;
    world.save();
    ctx.send(69, { type: 0, forgeAttr: it.forgeAttr, score: it.forgeScore, lucky: 0, stone: 0, equipUUID: it.uuid }, 0, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('FORGE 69 reset ' + it.tempId + ' cost=' + cost.tempId + 'x' + cost.count);
  },
  // 67 重铸：type=0 扣费重掷（存 pendingAppAttr 并回次数），type=1 落库。仅热更表有 ReforgeReq/ReforgeResp。
  67: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 67, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.equipUUID ?? ''));
    if (!it) return ackCode(ctx, 67, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 67, -1, uuid);
    // 客户端门槛是 quality>=3 && random==1 && refineJieji<=0，但 EquipsData 里 random=1 的行 appAttr 全空，
    // 固定属性装备反而带 appAttr_0..2；重铸本来就是重掷附加属性，所以按「有可重掷的 appAttr 行」放行。
    if (cfg.quality < 3 || (it.refineJieji ?? 0) > 0) return ackCode(ctx, 67, -1, uuid);
    const prev = it.appAttr && it.appAttr.length ? it.appAttr : cfg.appAttr;
    if (!prev.length) return ackCode(ctx, 67, -1, uuid);
    const type = Number(d?.type ?? 0) || 0;
    if (type === 1) {
      const committed = it.pendingAppAttr && it.pendingAppAttr.length ? it.pendingAppAttr : prev;
      it.appAttr = committed.map((a) => ({ strValue: a.strValue, strValue2: a.strValue2 }));
      delete it.pendingAppAttr;
      world.save();
      ctx.send(67, { type: 1, appAttr: it.appAttr, count: it.reForgeCount ?? 0, equipUUID: it.uuid }, 0, uuid);
      pushForgeEcho(ctx, p, it, uuid);
      ctx.log('REFORGE 67 save ' + it.tempId + ' count=' + (it.reForgeCount ?? 0));
      return;
    }
    const count = it.reForgeCount ?? 0;
    const row = fgChongZhuCost(cfg.quality, count);
    if (!row) return ackCode(ctx, 67, -1, uuid);
    if (count >= row.max) return ackCode(ctx, 67, -1, uuid);
    const multiples = cfg.mainType === 1 || cfg.mainType === 5 ? 2 : 1;
    const moneyNeed = row.money * multiples;
    const itemNeed = row.item.count * multiples;
    if (p.money < moneyNeed) return ackCode(ctx, 67, -1, uuid);
    if (itemNeed > 0 && row.item.tempId && countItem(p, row.item.tempId) < itemNeed) return ackCode(ctx, 67, -1, uuid);
    p.money -= moneyNeed;
    if (itemNeed > 0 && row.item.tempId) {
      consumeItems(p, [{ tempId: row.item.tempId, count: itemNeed }]);
      pushItemStock(ctx, p, row.item.tempId);
    }
    const rolled = fgReforgeRoll(prev);
    it.pendingAppAttr = rolled;
    it.reForgeCount = count + 1;
    world.save();
    ctx.send(67, { type: 0, appAttr: rolled, count: it.reForgeCount, equipUUID: it.uuid }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('REFORGE 67 roll ' + it.tempId + ' count=' + it.reForgeCount + ' money=' + moneyNeed + ' item=' + row.item.tempId + 'x' + itemNeed);
  },
  // 68 突魄：0 预览 / 1 真突魄。客户端 updateNextBaseAttrs 是裸下标读 itemInfo.mainAttr，
  // 而 itemInfoOf 的 mainAttr 来自 EquipsData 配置，故这里只回空数组（安全版），只把等级推上去。
  68: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 68, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.strValue ?? ''));
    if (!it) return ackCode(ctx, 68, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 68, -1, uuid);
    const cur = it.leapEquipLv ?? 0;
    const max = fgLeapMax(cfg);
    const type = Number(d?.intValue ?? 0) || 0;
    // r322 Stage 1（P1-2）：**预览给真值**。改前 mainAttr/appAttr/specificAttr 一律回空数组
    // （理由是「客户端 updateNextBaseAttrs 裸下标读 mainAttr，空数组会崩」），但空数组同样让面板显示
    // 「突魄后无变化」，而客户端本来就只按行渲染。这里回**这件装备实例的真实属性**（实例 → 存档 → 配表），
    // 至少「当前→下一级」面板不会骗人。
    // ⚠ 诚实边界：没有 `EquipsTuPoData`（逐级突魄加成表，仓库只有 `EquipsTuPoCostData` 花费表），
    // 因此下一级属性无法真算，这里回的是当前实例值（**inferred**），不编造增量。
    const realAttrs = () => ({
      mainAttr: (it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : (cfg.mainAttr ?? [])))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
      specificAttr: (it.random?.specificAttr?.length ? it.random.specificAttr : (cfg.specificAttr ?? []))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
      appAttr: (it.appAttr?.length ? it.appAttr : (it.random?.appAttr?.length ? it.random.appAttr : (cfg.appAttr ?? [])))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
    });
    if (max <= 0 || cur >= max) {
      ctx.send(68, { ...realAttrs(), leapEquipLv: cur, isMaxLv: 1 }, 0, uuid);
      ctx.log('LEAP 68 max ' + it.tempId + ' cur=' + cur + ' max=' + max);
      return;
    }
    if (type === 0) {
      ctx.send(68, { ...realAttrs(), leapEquipLv: cur + 1, isMaxLv: 0 }, 0, uuid);
      ctx.log('LEAP 68 preview ' + it.tempId + ' -> ' + (cur + 1));
      return;
    }
    const cost = fgLeapCost(fgItemLv(it, cfg));
    if (!cost) return ackCode(ctx, 68, -1, uuid);
    if (p.money < cost.money) return ackCode(ctx, 68, -1, uuid);
    if (cost.item.count > 0 && countItem(p, cost.item.tempId) < cost.item.count) return ackCode(ctx, 68, -1, uuid);
    p.money -= cost.money;
    if (cost.item.count > 0) {
      consumeItems(p, [{ tempId: cost.item.tempId, count: cost.item.count }]);
      pushItemStock(ctx, p, cost.item.tempId);
    }
    it.leapEquipLv = cur + 1;
    world.save();
    ctx.send(68, { ...realAttrs(), leapEquipLv: it.leapEquipLv, isMaxLv: it.leapEquipLv >= max ? 1 : 0 }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('LEAP 68 up ' + it.tempId + ' -> ' + it.leapEquipLv + ' money=' + cost.money + ' item=' + cost.item.tempId + 'x' + cost.item.count);
  },
  // ---- 63 装备升级 / 64 装备洗练（铁匠铺 EquipUpgradeDlg）----
  // r393 Batch 20R（P0）：改前**只扣绑金**、不扣精气石、不乘 otherPlace 的 ×2、也不卡 maxUpgradeJieji，
  //   且非默认版本线的装备还按默认线的行取价（EquipsUpgradeData 1..99 是默认线、100..199 是另一条线）。
  //   官方口径全在客户端 `EquipUpgradeDlg.showUpgradeCost`：绑金 = upgradeCostBindMoney × (otherPlace==1 ? 2 : 1)，
  //   道具 = (verNum 默认 ? I0030030 : ConstantData.spiritItemV1) × upgradeCostspirit × 同一个倍数，
  //   行号 = upgradeJieji + (verNum 默认 ? 0 : 99)，门槛 = itemCfg.maxUpgradeJieji。
  63: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return ctx.send(20, { errorNum: -1, param: ['未找到装备'] }, 0, uuid);
    const cfg = getEquip(target.tempId);
    const curJieji = target.upLv ?? 0;
    const next = curJieji + 1;
    if (cfg && cfg.maxUpgradeJieji > 0 && next > cfg.maxUpgradeJieji) {
      return ctx.send(20, { errorNum: -1, param: ['已达最高升级阶'] }, 0, uuid);
    }
    const verNum = cfg?.verNum ?? 0;
    // 客户端按**当前**阶查下一阶的价（EquipUpgradeDlg.showUpgradeCost：upgradeCfg[upgradeJieji + (ver?99:0)]）
    const row = upgradeRowFor(verNum, curJieji);
    if (!row) return ctx.send(20, { errorNum: -1, param: ['已达最高强化等级'] }, 0, uuid);
    const mult = cfg?.otherPlace === 1 ? 2 : 1;
    const moneyNeed = row.costMoney * mult;
    const spiritItem = spiritItemIdOf(verNum);
    const spiritNeed = row.costSpirit * mult;
    if (p.money < moneyNeed) return ctx.send(20, { errorNum: -1, param: ['金币不足'] }, 0, uuid);
    if (spiritNeed > 0 && countItem(p, spiritItem) < spiritNeed) {
      return ctx.send(20, { errorNum: -1, param: [`精气石不足（需要 ${spiritItem} x${spiritNeed}）`] }, 0, uuid);
    }
    p.money -= moneyNeed;
    if (spiritNeed > 0) {
      consumeItems(p, [{ tempId: spiritItem, count: spiritNeed }]);
      pushItemStock(ctx, p, spiritItem);
    }
    target.upLv = next;
    world.save();
    ctx.log(`EQUIP UPGRADE ${target.tempId} -> +${next} cost=${moneyNeed} spirit=${spiritItem}x${spiritNeed} ver=${verNum} mult=${mult}`);
    // Batch27D BG-006：回包带实例真实属性（random → 静态 → 表，与 bagItemInfoOf 同链）；
    //   客户端 EquipUpgradeDlg.onRefreshUpgrade 读 jieji/mainAttr/specificAttr 写回重绘，空数组会清面板。
    const info63 = bagItemInfoOf(target, Number(target.bag ?? 4), Number(target.slot ?? 0), p.createdAt, { withTar: true }) ?? {};
    ctx.send(63, { mainAttr: (info63.mainAttr ?? []).map((x: any) => ({ strValue: String(x.strValue ?? ''), strValue2: String(x.strValue2 ?? '') })), specificAttr: (info63.specificAttr ?? []).map((x: any) => ({ strValue: String(x.strValue ?? ''), strValue2: String(x.strValue2 ?? '') })), spirit: row.costSpirit, jieji: next, equipUUID: target.uuid, upgradeEquipLv: next }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
  },
  64: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return ctx.send(20, { errorNum: -1, param: ['未找到装备'] }, 0, uuid);
    const cfg = getEquip(target.tempId);
    const curJieji = Number(target.refineJieji ?? 0);
    const rawApp = target.random?.appAttr?.length
      ? target.random.appAttr
      : (target.appAttr?.length ? target.appAttr : (cfg?.appAttr ?? []));
    const appAttr = rawApp.map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '0') }));
    const plan = planEquipRefine(curJieji, appAttr, cfg);
    if (!plan.ok) {
      return ctx.send(20, { errorNum: -1, param: [plan.reason ?? '洗练失败'] }, 0, uuid);
    }
    if (p.money < plan.moneyNeed) {
      return ctx.send(20, { errorNum: -1, param: ['绑金不足'] }, 0, uuid);
    }
    for (const m of plan.mats) {
      if (countItem(p, m.tempId) < m.count) {
        return ctx.send(20, { errorNum: -1, param: [`材料不足（需要 ${m.tempId} x${m.count}）`] }, 0, uuid);
      }
    }
    p.money -= plan.moneyNeed;
    if (plan.mats.length && !consumeItems(p, plan.mats)) {
      p.money += plan.moneyNeed;
      return ctx.send(20, { errorNum: -1, param: ['材料不足'] }, 0, uuid);
    }
    for (const m of plan.mats) pushItemStock(ctx, p, m.tempId);
    target.refineJieji = plan.nextJieji;
    if (target.random?.appAttr?.length) target.random.appAttr = plan.nextAppAttr;
    else target.appAttr = plan.nextAppAttr;
    world.save();
    ctx.log(`EQUIP REFINE ${target.tempId} -> +${plan.nextJieji} cost=${plan.moneyNeed} mats=${JSON.stringify(plan.mats)}`);
    ctx.send(64, { appAttr: plan.nextAppAttr, jieji: plan.nextJieji, equipUUID: target.uuid, refine: [] }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
  },
  // C2S_52 EquipPutOnReq{uuid, currIndexX/Y(来源格), tarIndexX/Y(目标格)}：穿装备
  // 客户端装备包维度是 4，身上是 2(bodyEquip1)/3(bodyEquip2)；这里只改 bag 字段并回 S2C_10
  52: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => x.uuid === uuid);
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const info = isEquipId(it.tempId) ? getEquip(it.tempId) : null;
    // BG-002 (batch27b)：穿戴前校验是装备（配表有行且有 place）。旧口径 info=null（材料/道具/
    // 未配表 tempId）时 ty 回落 0 仍无条件写 bag=2/3，已穿页被非装备占用一格。非装备拒绝且不写。
    if (!info || !info.place?.length) {
      ctx.log(`EQUIP PUTON REJECT non-equip ${it.tempId} uuid=${uuid}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const cx = Number(d?.currIndexX ?? it.bag ?? 0);
    const cy = Number(d?.currIndexY ?? 0);
    // r397 Batch 21A（P0）：目标**页**只由服务端按「当前装备页」决定，目标**格**取配表 place[0]。
    //   改前是 `tx = info?.pType ?? 2` —— pType 是配表分类列、不是页号（5272 行里 2=3399 / 3=1873，
    //   同一部位两种取值都有），于是同一套装备被劈到 bag2/bag3 两页：客户端 S2C_10 的 u=目标页 把
    //   页签切到错误那一页，页面只剩那页的几件（v01 2026-12-08 10:55:35 只剩 3 件），非当前页的件
    //   还不计战斗属性（combatstat 只算 equipUse 页）。客户端证据：tips 穿戴与装备包拖拽两条路径都发
    //   tarIndexX/Y=-1（ItemManager.ts:20046/20120），唯一显式传 tar 的一键穿戴传的正是 pType
    //   （NewItemView.ts:3950）⇒ 请求里的页号一律不采信，统一归一到当前页。
    const tx = equipTargetPage(p, it);
    const tyWant = Number(d?.tarIndexY ?? -1);
    const ty = Number.isInteger(tyWant) && tyWant >= 0 && tyWant < EQUIP_SLOT_COUNT
      ? tyWant
      : Math.max(0, Math.min(EQUIP_SLOT_COUNT - 1, Number(info?.place?.[0] ?? 0) || 0));
    // 目标格若已有装备，先换下来回装备包
    // 第 225 轮 P0：换下的装备原来只改 bag=4 不改 slot（还留着身上 0..15 的格号），
    // 帧里又写死 currIndexY: 0，既覆盖装备包第 0 格又和存档坐标分叉。改为显式分配空位。
    const occupied = p.items.find((x) => x !== it && x.bag === tx && (x.slot ?? -1) === ty);
    it.bag = tx;
    it.slot = ty;
    let occupiedSlot = -1;
    if (occupied) {
      // r390 Batch 20I：官服样本（captures/official/20261123-1902 seq4867）是**真互换** —— 换下件回到
      //   入场件让出的源格（4#23），我们此前用 firstFreeSlot 另挑空格，帧里也就只能发 add（客户端据此
      //   把「换下件」当成新入包，而不是位移）。源维度不是装备包（4）或该格仍被占用时退回 firstFreeSlot，
      //   保住「换下件不得与其他装备包道具撞格」这条硬不变量。
      const srcFree = cx === 4 && cy >= 0 && cy < bagCap(4) && !p.items.some((x) => x !== occupied && x.bag === cx && (x.slot ?? -1) === cy);
      occupiedSlot = srcFree ? cy : firstFreeSlot(p.items.filter((x) => x !== occupied), 4);
      occupied.bag = 4;
      occupied.slot = occupiedSlot;
    }
    world.save();
    ctx.log(`EQUIP PUTON ${it.tempId} ${info?.name ?? ''} bag ${cx}#${cy} -> ${tx}#${ty}`);
    // r317：回包必须带**这件装备**的实例属性，不能只发表值。改前这里取 info.needLv/zhanli/mainAttr，
    // 而 random=1 的 4088 行表里 needLv=1、zhanli 空、mainAttr 空 ⇒ 一件 lv9/战力 40 的掉落实例，
    // 客户端收到的 S2C_10 会把它刷成「Lv.1 / 战力 0 / 无属性」空壳（真机详情页回退）。
    // 统一走 bagItemInfoOf（r313 就有的正确优先级：random → ItemRecord.mainAttr → 表）。
    // r390 Batch 20I（P0）：穿/换装改发官服同形的 uptList（operate=0、两条位移、条目不带 createTime）。
    //   证据：1902 seq4867 uptList=[4#23->3#0, 3#0->4#23]、addList/delList 空、operate=0，逐字节可复现。
    //   客户端只在 upt 支写「已穿页号」u（ItemManager.ts:1 changeItemInfo）⇒ 只有 upt 帧才会驱动
    //   RoleZhuangBeiView.onItemChange -> selectIndexWithNotify -> updateEquipCell + updatePlayer。
    const uptList = [uptEntry(bagItemInfoOf(it, tx, ty, p.createdAt, { withTar: true }), cx, cy)];
    // 换下的旧件同样要带实例属性（改前只有 mainAttr: []，旧件在装备包里会显示成无属性）
    if (occupied) uptList.push(uptEntry(bagItemInfoOf(occupied, 4, occupiedSlot, p.createdAt, { withTar: true }), tx, ty));
    ctx.send(10, uptFrame(uptList), 0, 0);
    // 战力/属性回流（客户端会用 S2C_11 刷新 HUD）
    const r = applyExp(p, 0);
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
    // r369 Batch 19E（P0，19A）：穿装备后补发自己的 S2C_34（官服帧序 S2C_10 → S2C_34 → S2C_11/24/15）。
    //   客户端 S2C_10 的 handler 只改本地槽位数组、不碰 net_weapon ⇒ 不补这帧「换武器后人物身上不变」。
    pushPlayerStyle(ctx, p);
  },
  // C2S_51 EquipTakeOffReq{uuid, currIndexX/Y}：脱装备，回到装备包维度 4
  51: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => x.uuid === uuid);
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const cx = Number(d?.currIndexX ?? it.bag ?? 0);
    const cy = Number(d?.currIndexY ?? it.slot ?? 0);
    // 第 225 轮 P0：原来硬编码 slot=0，每脱一件都塞装备包第 0 格（客户端 addList 直接覆盖）。
    const slot4 = firstFreeSlot(p.items.filter((x) => x !== it), 4);
    it.bag = 4;
    it.slot = slot4;
    world.save();
    ctx.log(`EQUIP TAKEOFF ${it.tempId} bag ${cx}#${cy} -> 4#${slot4}`);
    // r317：脱装回包同样要带实例属性（改前 mainAttr: [] ⇒ 脱下的实例在装备包里变空壳）
    // r390 Batch 20I：脱装同改 uptList 单条位移（身上 3#slot -> 装备包 4#slot4）。
    //   ⚠ 官服四样本里没有 C2S_51 帧（只有 C2S_52 的 12 条），本条形状按 52 的同族位移帧推断 = inferred；
    //   落点仍走 firstFreeSlot(4)（与 51 原有语义一致，不改存档行为）。
    ctx.send(10, uptFrame([uptEntry(bagItemInfoOf(it, 4, slot4, p.createdAt, { withTar: true }), cx, cy)]), 0, 0);
    // 第 287 轮（Slice 3）：脱装后必须补 S2C_11。客户端 PlayerAttrChangeManager 只消费
    // S2C_11，不在本地重算（client-hot/PlayerAttrChangeManager.ts 的 updateAttr），
    // 原来只有 52 穿上时推属性、51 脱下不推，属性面板会一直显示穿着的加成。
    const r = applyExp(p, 0);
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
    // r369 Batch 19E（P0，19A）：脱装备后同样补发 S2C_34 —— 主手空了就是 zhuWeapon=''（客户端清空武器槽）。
    pushPlayerStyle(ctx, p);
  },
  // C2S_55 PickMsg{uuid[]}：拾取地面掉落。回包 uuid 是「还没捡起来的」，空数组表示全捡完。
  53: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const weidu = Number(d?.weidu) || 2;
    const buwei = Number(d?.buwei) || 0;
    const cur = strengthLvOf(p, weidu, buwei);
    // r393 Batch 20R（P0）：消耗行必须按客户端 `ConfigManager.getCostByLv(type, Lv, verNum)` 取
    // （client-hot/ConfigManager.ts:30585，调用点 RoleQiangHuaView.ts 的 updateCost/checkStrengthenRed）：
    //   · type 决定**表**：2 = StrenExpendLvData（装备 601 行/600 级）、3 = HeroStrenExpendLvData（英雄 301 行/300 级）；
    //   · 行只按 (Lv, verNum) 命中，**不看 weiDu**（两表 weiDu 列恒 2，挑战页 type 仍是 2）；
    //   · verNum=1 是 TBC 线（needLv 1001+，材料 I0020013）—— 改前恒读 ver0，等于「黑铁残片顶星陨石」，
    //     真机表现即用户口径「消耗数量也没有按官方来」。
    const strenType = Number(d?.type ?? STREN_TYPE_EQUIP);
    const verNum = Number(d?.verNum ?? 0);
    const maxLv = maxStrenLvOf(strenType);
    const tbcLv = Number((p as { tbcLv?: number } | null)?.tbcLv ?? 0);
    // 53 是「刷新」号，不只是「成功」号：客户端 RoleQiangHuaView.onClickQianghua 的回包里遍历
    // t.list 读 buwei/lv，只有回包才会把界面刷成服务端真实等级。所以失败分支也必须回 53（带当前 lv），
    // 否则材料/等级/金币不足时该号整族无回包 —— 界面上强化等级停在旧值，探针也只能看到一条错误帧。
    const replyLv = (lv: number) =>
      ctx.send(
        53,
        {
          list: [{
            weidu, buwei, lv,
            verNum: Number(d?.verNum ?? 0),
            playerId: String(d?.playerId ?? ''),
            type: Number(d?.type ?? 0),
          }],
        },
        0,
        uuid,
      );
    const fail = (msg: string) => {
      ctx.send(20, { errorNum: -1, param: [msg] }, 0, uuid);
      replyLv(cur);
    };
    // r322 Stage 1（P0-3）：**按 d.count 连升**（客户端「强化 N 次」一次发 count，改前只升 1 级且照扣一次费），
    // 并显式用**该口径的**满级哨兵卡顶（改前只靠 costOf 未命中兜底，表里 Lv600 是满级哨兵，命中不了就静默返回）。
    const want = Math.max(1, Math.min(100, Math.trunc(Number(d?.count ?? 1)) || 1));
    p.strengLvs = p.strengLvs ?? {};
    let lv = cur;
    let spentGold = 0;
    let spentPart = 0;
    let lastErr = '';
    /** 本次真正扣掉的材料（tempId → 数量），用于回推库存帧 */
    const spent = new Map<string, number>();
    for (let n = 0; n < want; n++) {
      if (lv >= maxLv) { lastErr = '强化已满级'; break; }
      const row = costOfType(strenType, lv, verNum);
      if (!row) { lastErr = '强化已满级'; break; }
      if (!strenNeedLvOk(row, p.lv, tbcLv)) { lastErr = `需要等级 ${row.needLv}`; break; }
      if (row.gold > p.money) { lastErr = '绑金不足'; break; }
      const part = row.parts[buwei];
      const need = part ? [{ tempId: part.tempId, count: part.count }] : [];
      if (!consumeItems(p, need)) { lastErr = `材料不足（需要 ${part?.tempId} x${part?.count}）`; break; }
      p.money -= row.gold;
      spentGold += row.gold;
      if (part) {
        spentPart += 1;
        spent.set(part.tempId, (spent.get(part.tempId) ?? 0) + part.count);
      }
      lv += 1;
      // 第 290 轮：每日任务 F_EquipStreng（TH005，5 次装备强化）推进（每成功 1 级算 1 次）。
      dailyPush(ctx, 'strengthen');
    }
    if (lv === cur) return fail(lastErr || '强化失败');
    p.strengLvs[`${weidu}:${buwei}`] = lv;
    // r318 Stage 2a：dailyPush 挂在上面的成功分支里，world.save 之前 —— 进度不会等下轮存档。
    world.save();
    // 强化改的是「部位等级」，没有单件回包可推；属性侧必须带 zhanli（D4）与按部位分流的强化加成（D6）。
    // r393 Batch 20R（P0）：扣掉的材料必须回推库存帧 —— 强化面板的「黑铁残片 拥有/需要」读的是客户端本地
    //   itemsInfo（client-hot/RoleQiangHuaView.ts updateCost → ItemManager.getAllItemCountById），只有 S2C_10
    //   的 upt/del 才会改它；改前这里只发空帧 `{operate:1}`（无 add/del/upt）⇒ 服务端扣了、界面纹丝不动，
    //   真机口径就是「自动强化不消耗黑铁残片」。库存帧必须排在 53 回包**之前**，客户端回调里的
    //   updateCost() 才读到新数量（回调即 53 帧）。
    for (const tempId of spent.keys()) pushItemStock(ctx, p, tempId);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, [STREN_TYPE_EQUIP]),
    }), uuid);
    ctx.send(10, { addList: [], delList: [], uptList: [], operate: 1 }, 0, 0);
    // OLD StrengthResp{weidu,buwei,lv}；HOT 1.0.482 StrengthResps{list:[StrengthRespVer]}，
    // RoleQiangHuaView.onClickQianghua 回调遍历 t.list 读 i.buwei/i.lv，verNum/playerId/type 原样回显请求。
    replyLv(lv);
    console.log(`${ts()} [#${ctx.connId}] STREN ${weidu}:${buwei} ${cur} -> ${lv} (+${lv - cur}) gold=${spentGold} parts=${spentPart} type=${strenType} ver=${verNum} mats=${JSON.stringify(Object.fromEntries(spent))}${lastErr ? ' stop=' + lastErr : ''}`);
  },
  // C2S_58 / C2S_189：装备方案切换、技能自动/手动切换（1.0.482 热更客户端测绘）。
  // 请求与响应同号且同型：58 = IntMsg{it} / 189 = IntStrMsg{intValue,strValue}；
  // proto/msgmap.json 与 proto/hot/msgmap.json 两表对这两个号完全一致，无需适配。
  // 此前无 handler → generic 兜底回全零包且都非空帧会真下发：58 是 {it:0}(0800,2B)、
  // 189 是 {intValue:0,strValue:''}(08001200,4B)。客户端 netFun[S2C_58] 把 t.it 写进
  // skillPresetPlan.equipUse（本应是 selectIndex+2>=2，收到 0 会错位）；netFun[S2C_189]
  // 交给 SkillManager.skillAutoOrHandChange(t)，后者用 strValue 索引 skillInfo、
  // 把 type 设为 intValue —— strValue='' 永不命中、intValue 恒 0 让「手动」按钮失效。
  // 与 190/191/192 同构：generic 全零包会把错值喂给消费者，故必须原样回显合法请求值；
  // 拿不到值只回空 ack（ack 不写 traffic log，客户端 0==n&&t 守卫会安全跳过），
  // 不回空字符串帧以免 skillInfo[''] 误命中。
  // 实测 protobufjs 的 fromObject+encode 会显式写出 0 值字段（0800），
  // decodeReq(defaults:false) 能拿到 intValue:0；客户端 189 自动按钮发 intValue:0
  // 也是合法值，必须原样回显（校验用 typeof==='number'，不能用 truthy 把 0 挡掉）。
  // 58 切换装备页（`RoleZhuangBeiView.reqUseEquip()` 发 `{it: equipTab.selectIndex+2}` ⇒ 2 冒险 / 3 挑战）。
  // r322 Stage 1（P0-5）：改前是**纯回显**，服务端不留状态 ⇒
  //   ① 客户端切页后重登又回到第 2 页；② 切页只是「视觉操作」（两页装备同时计入攻防，护甲翻倍）。
  // 现落库 `p.equipUse`，`combatstat.combatStatsOf` / `playerview.zhanliOf` 只算当前页。
  // 取不到合法值时回 0 号帧不写库（客户端 0 码守卫会忽略本地切换，避免把面板打成 undefined）。
  58: (d, ctx, uuid) => {
    const v = d ? d.it : undefined;
    if (typeof v !== 'number' || (v !== 2 && v !== 3)) { ctx.ack(58, uuid); return; }
    const p = ctx.player;
    if (!p) { ctx.send(58, { it: v }, 0, uuid); return; }
    p.equipUse = v;
    world.save();
    ctx.send(58, { it: v }, 0, uuid);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, [STREN_TYPE_EQUIP]),
      // batch41（equippage1215）：切页成功后同步 S2C_24 的 20029(net_usingEquipIndex)，
      // 否则客户端 playerData.usingEquipIndex 停在旧页，重开装备面板仍跳回旧页。
      extraAttrs: [{ key: 20029, value: String(v) }],
    }), uuid);
    // r369 Batch 19E（P0，19A）：切装备页后武器可能换成另一页的那把 ⇒ 必须重发 S2C_34。
    pushPlayerStyle(ctx, p);
    ctx.log(`EQUIP USE 58 -> page ${v} (zhanli=${zhanliOf(p)})`);
  },
  // C2S_62 / C2S_402 / C2S_498 / C2S_500 / C2S_642 / C2S_748：EventCenter.emit 回退层消费者。
  // 1.0.482 热更客户端 NetClient.onDealMessage 分发：netFun[n] 存在则走 netFun，
  // 否则 c.instance.emit(n, e, o, l)（c = EventCenter）；这 6 个号都不在 netFun 121 注册表，
  // 而是 UI 经 EventProxy.addEvent(S2C_N, cb) 订阅（事件名 = 数字 msgId，与 emit(n,...) 对齐）。
  // req/resp 四表同名（proto/msgmap.json 与 proto/hot/msgmap.json 对这 6 号完全一致）：
  //   62 = Id2Msg{str1,str2}、402 / 498 / 748 = IntMsg{it}、500 / 642 = IdMsg{str}。
  // → 合法请求值原样回显，让真实 UI 流程（继承 / 托管 / 副本领奖 / 礼包 / 战报回放 / 年兽）
  //   拿到自己发出去的值（500 getGiftRewardById(e.str)、642 huifangId=n.str、748 e.it/100）。
  // 与 58/189（netFun 层、回调有 0==n&&t 守卫、缺值回空 ack）行为不同：addEvent 层回调
  // 402 / 500 / 642 / 748 直接解引用 body 字段且无 body 守卫，而 S2C len=0 时空 ack 会让
  // onDealMessage 的 a=null → o=null → 回调拿到 body=null 触发 TypeError。故缺值路径回
  // 「零值非空帧」（IntMsg{it:0}=0800、IdMsg{str:''}=0a00、Id2Msg 空=0a001200），与改前
  // GENERIC_RESP 兜底一致、body 非 null、监听器解引用安全；合法值路径仍原样回显。
  // 实测 protobufjs encodeResp 对零值对象编码为非空帧（见 docs/hot-s2c-consumers.md）。
  // 62 精造继承（第 218 轮起不再是纯回显）：str1 目标装备、str2 被继承装备，互换已消耗精造石与精造属性。
  // 口径：ScriptFanYiData SCRIPTFANYI001258「继承成功后两件装备消耗的精造石和精造属性会互换」+
  // client-hot/JingzaoView.ts 的 S2C_62 处理器（本地互换 stone/lucky/forgeAttr/forgeScore 四项）。
  // 失败仍回「零值非空帧」（addEvent 层回调要求 body 非 null），但 code=-1，客户端 0==t 守卫不会本地互换。
  62: (d, ctx, uuid) => {
    const a = d ? d.str1 : undefined;
    const b = d ? d.str2 : undefined;
    const zeros = () => ctx.send(62, { str1: '', str2: '' }, -1, uuid);
    const p = ctx.player;
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b || a === b || !p) return zeros();
    const ia = p.items.find((x) => x.uuid === a);
    const ib = p.items.find((x) => x.uuid === b);
    if (!ia || !ib || !getEquip(ia.tempId) || !getEquip(ib.tempId)) return zeros();
    // 花费：ConstantData.InheritanceCostBM（客户端 JingzaoDlg 用 MONEY_B=10002 显示，本仓库 10002 即 p.money）
    const cost = fgInheritCost();
    if (p.money < cost) return zeros();
    fgSwapForge(ia, ib);
    if (cost > 0) p.money -= cost;
    world.save();
    ctx.send(62, { str1: a, str2: b }, 0, uuid);
    if (cost > 0) pushMoneyAll(ctx, p, uuid);
    ctx.log(`FORGE 62 jicheng ${ia.tempId}(${a}) <-> ${ib.tempId}(${b}) stone=${ia.stone ?? 0}/${ib.stone ?? 0}`);
  },
  // C2S_681（无载荷）：坐骑升级，消耗 maJiuLvData 的绑金 + 材料
  681: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const cur = p.maJiuLv ?? 0;
    const def = loadMaJiuLv().get(cur + 1);
    if (!def) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    if (p.lv < def.trainingLevel) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    if (p.money < def.bindMoney) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    for (const c of def.cost) {
      if (countItem(p, c.tempId) < c.count) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    }
    p.money -= def.bindMoney;
    consumeItems(p, def.cost);
    p.maJiuLv = cur + 1;
    world.save();
    ctx.log(`MOUNT LEVEL ${cur} -> ${p.maJiuLv} cost=${def.bindMoney}money + ${def.cost.map((c) => c.tempId + 'x' + c.count).join(',')}`);
    ctx.send(681, { it: p.maJiuLv }, 0, uuid);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
  },
  // ---- 第 142 轮：坐骑骑乘族（server/src/mountride.ts）----
  // C2S_685 IdMsg{str: 坐骑道具的 tempId}：用道具激活坐骑。热更表没有 resp 类型 → 空 ack 只回 code，
  // 客户端 MountTipDlg.onActiveMount 只判 code，成功后 emit MOUNT_NEW_UPDATE 刷面板。
  685: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 旧表（proto/msgmap.json）没有 685 的请求类型，包体会被丢弃（日志 <- C2S_685 ?? bytes=0），
    // 因此旧表只回空 ack，不做任何状态变更。
    const tempId = String(d?.str ?? '');
    const r = mountActivate(p, tempId);
    if (!r.ok) {
      ctx.log(`MOUNT 685 activate fail ${r.reason} temp=${tempId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 685 activate ${r.def?.id} ${r.def?.name} term=${r.def?.term} refund=${r.refund ?? 0}`);
    ctx.ack(685, uuid);
    if (r.refund) {
      ctx.send(11, {
        id: p.id,
        attrs: attrsOf(applyExp(p, 0), {
          money: p.money, gold: p.gold, equipLv: equipLvOf(p),
          stren: strenBonus(p.strengLvs),
          extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
        }),
      }, 0, 0);
    }
    pushMountInfo(ctx, p);
  },
  // C2S_688 IdMsg{str: 坐骑 id}：坐骑进阶。回 IntStrMsg{strValue: 坐骑 id, intValue: 新等级}
  // （客户端 onUpGradeMount 读 e.intValue 写 mountItem.level，e.strValue 与 net_mountId 相等时再发 686 常驻骑乘）。
  688: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 旧表没有 688 的请求类型（包体同样被丢弃），只回空 ack。
    const id = String(d?.str ?? '');
    const r = mountUpgrade(p, id);
    if (!r.ok) {
      ctx.log(`MOUNT 688 upgrade fail ${r.reason} id=${id} lv=${r.level}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 688 upgrade ${id} ${getMount(id)?.name ?? ''} -> ${r.level} cost=${r.cost?.gold ?? 0}gold`);
    ctx.send(688, { strValue: id, intValue: r.level }, 0, uuid);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
  },
  // ══ 第 189 轮 Batch-B1：13 个 C2S 缺口号 ══════════════════════════════
  // 9/12/29/30/40/56/57/87/89/123/172/215/314；72/86 是 Batch-A2 的两个读请求，一并挂在这里。
  // 纯逻辑在 server/src/gmisc.ts（校验/归一化/载荷形状），本块只做取字段 + 回执 + 落库。
  72: (_d, ctx, uuid) => {
    // Batch-A2：强化等级总表（StrengthVerList）；OLD 表连 message 都没有 ⇒ 必须 isHot 拦。
    const p = ctx.player;
    if (!p) return;
    // r314 Stage 3：请求回包计入本次 enterRole 的登录批去重（官服冷启动 72 恰 1 帧，批不再补推）。
    ctx.loginBatchDone?.add(72);
    if (Number(p.plotDone) !== 2) noteColdStart(ctx, 'lookPlot');
    ctx.send(72, strengthVerPayload(p), 0, uuid);
  },
};

export function registerBlacksmith(deps: BlacksmithDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  bagItemInfoOf = deps.bagItemInfoOf;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  dailyPush = deps.dailyPush;
  equipLvOf = deps.equipLvOf;
  noteColdStart = deps.noteColdStart;
  pushAttrs = deps.pushAttrs;
  pushBag0 = deps.pushBag0;
  pushItemStock = deps.pushItemStock;
  pushMoneyAll = deps.pushMoneyAll;
  pushMountInfo = deps.pushMountInfo;
  world = deps.world;
  registerHandlers(handlers, 'modules/blacksmith.ts');
}

// P5-1：index 仍需调用，文件末尾 export 保持函数声明行逐字不变。
export { strengthLvOf, strengthVerPayload };
