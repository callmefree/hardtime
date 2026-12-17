import { addDiamondSpent } from '../../core/spend.ts';
// 杂项模块（C2S 1541-1553 / 1556 / 1681-1688 / 1690 / 1692 / 1694-1696 / 1699-1700 / 1702 / 1705 /
// 1711-1713 / 1721-1722 / 1724-1728 / 1901-1903 / 1905-1907 / 1909-1918 / 1920-1924）。
//
// 职责：英雄羁绊（hjx）、魔塔/烤肉/MT 小游戏、跨服挑战（kr*）与 adlw / zgzl 等残差系统。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerMisc(deps) 注入。
import { type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { join } from 'node:path';
import { hjyActStatePayload, hjyDrawCost, hjyEggAdd, hjyEggClaim, hjyEggClaimCommit, hjyEggCollectPayload, hjyEggDraw, hjyExchangeBuy, hjyExchangeCommit, hjyExchangePayload, hjyGiftBuy, hjyGiftBuyPayload, hjyGiftCommit, hjyGiftPayload, hjyGoldPayload, hjyRankPayload, hjyShopBuy, hjyShopBuyPayload, hjyShopCommit, hjyShopPayload, hjySignedPayload, hjySigninClaim, hjySignedRewardPayload, hjyTaskClaimPayload, hjyTokenItem } from './herojiyuan.ts';
import { krBagPayload, krBuy, krBuyInfo, krChallenge, krClaim, krCombatLogOf, krFightPayload, krHarvestIds, krHarvestPayload, krInfoPayload, krKick, krLogPayload, krNeighbors, krPartnerPayload, krPreviewPayload, krReplayRankOf, krSetDefense, krSetTeam, krTakeItems } from './kaorou.ts';
import { registerAnyin } from './anyin.ts';
import { mtClaimFavor, mtCoinId, mtDraw, mtDrawAwardClaim, mtDrawCost, mtDrawPayload, mtEnterGame, mtExchangeBuy, mtExchangePayload, mtFavorRank, mtFindClue, mtFinishGame, mtGift3Payload, mtGiftBuy, mtGiftPayload, mtGiveFavor, mtHgdPayload, mtOpenPayload, mtPassClaim, mtPassPayload, mtSearchPayload, mtSignClaim, mtSignPayload, mtSmallGamePayload, mtTaskClaim, mtTaskOne, mtTaskPayload, mtUnlockRole, mtVerPayload, mtVitalityBuy, mtVitalityCost } from '../shared/activity/mt.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 8 个字段（register 参数类型；纯类型，零运行时）。 */
type MiscDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'consumeItems'
  | 'countItem'
  | 'grantSignItems'
  | 'pushItemStock'
  | 'springGrantAwards'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此保持逐字不变。 */
let ackCode = null as unknown as MiscDeps['ackCode'];
let addItemToBag = null as unknown as MiscDeps['addItemToBag'];
let consumeItems = null as unknown as MiscDeps['consumeItems'];
let countItem = null as unknown as MiscDeps['countItem'];
let grantSignItems = null as unknown as MiscDeps['grantSignItems'];
let pushItemStock = null as unknown as MiscDeps['pushItemStock'];
let springGrantAwards = null as unknown as MiscDeps['springGrantAwards'];
let world = null as unknown as MiscDeps['world'];

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

/** 第 97 轮：1907/1909/1915 共用 —— 把 GrillTiaoZhanTeam 的 teamInfo 拆成布阵成员（intValue=技能方案序号，strValue=玩家/佣兵 id） */
function krChallengeReqOf(d: any) {
  const list = (d?.teamInfo ?? []) as Array<{ intValue?: number; strValue?: string }>;
  return {
    team: list
      .map((x) => ({ playerId: String(x.strValue ?? ''), skillIdx: Number(x.intValue ?? 0) }))
      .filter((x) => x.playerId.length > 0),
    id: String(d?.id ?? ''),
    type: Number(d?.type ?? 0),
    // HOT proto 里是大写 D（string yingDiId = 4），写成 yingdiId 会被 protobufjs 静默丢掉
    yingdiId: String(d?.yingDiId ?? d?.yingdiId ?? ''),
  };
}

const handlers: Record<number, Handler> = {
  1541: (_d, ctx, uuid) => {
    // 第 20O 轮：旧实现恒发 state=1、loginDays=0（客户端按钮全灰 ⇒「纪元签到无法领取」），
    // 现在按官服 20261202-c1 的 S2C_1541 同形给出 3/6/2/1 四态与已签天数。
    const body = hjySignedPayload(ctx.player);
    ctx.send(1541, body, 0, uuid);
    ctx.log("HJY SIGNED " + (ctx.player?.name ?? "-") + " day=" + body.awards.filter((a) => a.state === 2).map((a) => a.qdIndex).join(','));
  },
  // 1542 IntStrMsg{strValue:签到表 id} -> IntStrs{id, strs}；strs 必须是签到表 id 字符串，
  // 客户端拿每个 s 去 getData(HeroJiYuanSignedData, s) 再取 item 拼奖励面板。
  // 第 20O 轮：旧实现只 echo，不发奖、不记账 ⇒ 领了等于没领；现在真扣真发 + 落 p.hjy.signed。
  1542: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjySigninClaim(p, d?.strValue);
    if (!p || !r.ok) {
      ctx.send(1542, { id: r.id, strs: [] }, -1, uuid);
      ctx.log('HJY SIGNIN REJECT ' + (p?.name ?? '-') + ' id=' + String(d?.strValue ?? '') + ' why=' + r.code);
      return;
    }
    if (r.grants.length) springGrantAwards(ctx, r.grants.map(([tempId, count]) => ({ tempId, count })));
    world.save();
    ctx.send(1542, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log('HJY SIGNIN ' + p.name + ' id=' + r.id + (r.makeup ? ' makeup' : '') +
      ' got=' + r.grants.map((g) => g[0] + 'x' + g[1]).join(',') + ' signed=' + (p.hjy?.signed ?? []).length);
  },
  // 1543 IntMsg{it:0 每日礼包 / 1 充值礼包} -> IntStrMsgList
  1543: (d, ctx, uuid) => ctx.send(1543, hjyGiftPayload(d?.it, ctx.player), 0, uuid),
  // 1544 的**响应类型是 IntMsg（只有 it），不是 IntStrMsg** —— msgmap.resp["1544"] = IntMsg，
  // 回 strValue/intValue 会被编码期丢掉（PROTO_DROP resp msgId=1544 keys=...）。客户端只判 0==code
  // 后重发 1543，所以正文用 it=1 表示「这一件买到了」。
  1544: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyGiftBuy(p, d?.intValue, d?.strValue);
    if (!p || !r.ok) {
      ctx.send(1544, { it: 0 }, -1, uuid);
      ctx.log('HJY GIFT BUY REJECT ' + (p?.name ?? '-') + ' type=' + r.type + ' id=' + r.id + ' why=' + r.code);
      return;
    }
    if (r.cost.length) {
      const paid = consumeItems(p, r.cost);
      if (!paid) {
        ctx.send(1544, { it: 0 }, -1, uuid);
        ctx.log('HJY GIFT BUY REJECT ' + p.name + ' type=' + r.type + ' id=' + r.id + ' why=pay-fail');
        return;
      }
      for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    const items = r.grants.map(([tempId, count]) => ({ tempId, count }));
    if (items.length) springGrantAwards(ctx, items);
    const bought = hjyGiftCommit(p, r.type, r.id);
    world.save();
    ctx.send(1544, { it: 1 }, 0, uuid);
    if (items.length) ctx.send(32, { items }, 0, 0);
    ctx.log('HJY GIFT BUY ' + p.name + ' type=' + r.type + ' id=' + r.id + ' bought=' + bought + ' got=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  1545: (_d, ctx, uuid) => ctx.send(1545, hjyShopPayload(ctx.player), 0, uuid),
  1546: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyShopBuy(p, d?.strValue, d?.intValue);
    if (!p || !r.ok) {
      ctx.send(1546, { intValue2: 0, intValue3: 0, intValue: 0, strValue: r.id, intValue4: 0, intValue5: 0, intValue6: 0 }, -1, uuid);
      ctx.log('HJY SHOP BUY REJECT ' + (p?.name ?? '-') + ' shop=' + r.id + ' why=' + r.code);
      return;
    }
    if (r.cost.length) {
      const paid = consumeItems(p, r.cost);
      if (!paid) {
        ctx.send(1546, { intValue2: 0, intValue3: 0, intValue: 0, strValue: r.id, intValue4: 0, intValue5: 0, intValue6: 0 }, -1, uuid);
        ctx.log('HJY SHOP BUY REJECT ' + p.name + ' shop=' + r.id + ' why=pay-fail');
        return;
      }
      for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    const items = r.grants.map(([tempId, count]) => ({ tempId, count }));
    if (items.length) springGrantAwards(ctx, items);
    const bought = hjyShopCommit(p, r.id, r.n);
    world.save();
    ctx.send(1546, { intValue2: 0, intValue3: 0, intValue: r.n, strValue: r.id, intValue4: 0, intValue5: 0, intValue6: 0 }, 0, uuid);
    if (items.length) ctx.send(32, { items }, 0, 0);
    ctx.log('HJY SHOP BUY ' + p.name + ' shop=' + r.id + ' n=' + r.n + ' bought=' + bought + ' got=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  // 1547 奖池/任务面板：同时补推 1554（活动/兑换页签开关），客户端 dealMsg_1554 才把兑换页放开。
  1547: (_d, ctx, uuid) => {
    ctx.send(1547, hjyGoldPayload(), 0, uuid);
    ctx.push(1554, hjyActStatePayload(), 0, 0);
  },
  1548: (_d, ctx, uuid) => ctx.send(1548, hjyRankPayload(ctx.player), 0, uuid),
  // 1549 IntMsg{it:抽几次(1/5/10)} -> IdsMsg{strs:抽到的 HeroEggData id，长度恒等于 it}
  // 客户端拿 strs.length 去 aniList[] 取动画名，长度不对会把 undefined 传给 spine.play。
  1549: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyEggDraw(p, d?.it);
    if (!p || !r.ok) {
      ctx.send(1549, null, -1, uuid);
      const [costId] = hjyDrawCost();
      ctx.log('HJY EGG DRAW ' + (p?.name ?? '-') + ' it=' + Number(d?.it ?? 0) + ' REJECT' +
        (p ? ' need=' + (r.cost[0]?.count ?? 0) + ' have=' + countItem(p, costId) : ' no-player'));
      return;
    }
    let paid = false;
    if (!r.cost.length) paid = true;
    else {
      paid = consumeItems(p, r.cost);
      if (paid) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    if (!paid) { ctx.send(1549, null, -1, uuid); ctx.log('HJY EGG DRAW ' + p.name + ' REJECT pay-fail'); return; }
    if (r.grants.length) springGrantAwards(ctx, r.grants.map(([tempId, count]) => ({ tempId, count })));
    hjyEggAdd(p, r.eggIds);
    world.save();
    ctx.send(1549, { strs: r.strs }, 0, uuid);
    ctx.log('HJY EGG DRAW ' + p.name + ' it=' + r.n + ' eggs=' + (r.eggIds.join(',') || '-') +
      ' pay=' + (r.cost[0] ? r.cost[0].tempId + 'x' + r.cost[0].count : '-') +
      ' bonus=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  // 1550 IntMsg{it:1/2 箱子} -> HeroJiYuanCollectInfo；status 1 = 红点源（客户端 onSetGoldEgg1Red）。
  1550: (d, ctx, uuid) => ctx.send(1550, hjyEggCollectPayload(ctx.player, d?.it), 0, uuid),
  // 1551 IdMsg{str:组 id}：msgmap 只有 req 类型 → 用帧头 code 表示结果（0 成功 / -1 拒绝），正文恒空。
  // 客户端 sendMsgCallBack(C2S_1551, …, (t, e) => { 0 == e && this.getNewData(this.selectIndex) })。
  1551: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyEggClaim(p, d?.str);
    if (!p || !r.ok) {
      ackCode(ctx, 1551, -1, uuid);
      ctx.log('HJY EGG CLAIM ' + (p?.name ?? '-') + ' group=' + r.id + ' REJECT ' + r.reason);
      return;
    }
    const grants = r.grants.map(([tempId, count]) => ({ tempId, count }));
    if (grants.length) springGrantAwards(ctx, grants);
    const times = hjyEggClaimCommit(p, r.id);
    world.save();
    ackCode(ctx, 1551, 0, uuid);
    ctx.log('HJY EGG CLAIM ' + p.name + ' group=' + r.id + ' times=' + times +
      ' rewards=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  // 1552 NewYearInfo：huodongdata[].intValue = 已购数、ydAllcount = 手上英魂、ydcount = 累计兑换数。
  1552: (_d, ctx, uuid) => ctx.send(1552, hjyExchangePayload(ctx.player), 0, uuid),
  // 1553 IntStrMsg{intValue:数量, strValue:兑换 id}：只有 req 类型 → code 0 成功 / -1 拒绝。
  // 客户端成功后只 emit(HERO_EXCHANGE_REFRESH) + 关界面，不弹奖励面板 ⇒ 服务端必须真扣真发。
  1553: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyExchangeBuy(p, d?.strValue, d?.intValue);
    if (!p || !r.ok) {
      ackCode(ctx, 1553, -1, uuid);
      ctx.log('HJY EXCH BUY ' + (p?.name ?? '-') + ' id=' + r.id + ' n=' + r.n + ' REJECT ' + r.reason +
        (p ? ' have=' + countItem(p, hjyTokenItem()) : ''));
      return;
    }
    let paid = false;
    if (!r.cost.length) paid = true;
    else {
      paid = consumeItems(p, r.cost);
      if (paid) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    if (!paid) { ackCode(ctx, 1553, -1, uuid); ctx.log('HJY EXCH BUY ' + p.name + ' REJECT pay-fail id=' + r.id); return; }
    if (r.grants.length) springGrantAwards(ctx, r.grants.map(([tempId, count]) => ({ tempId, count })));
    const total = hjyExchangeCommit(p, r.id, r.n);
    world.save();
    ackCode(ctx, 1553, 0, uuid);
    ctx.log('HJY EXCH BUY ' + p.name + ' id=' + r.id + ' n=' + r.n +
      ' pay=' + (r.cost[0] ? r.cost[0].tempId + 'x' + r.cost[0].count : '-') +
      ' got=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-') +
      ' total=' + total + ' left=' + countItem(p, hjyTokenItem()));
  },
  // 1556 IdMsg{str:任务 id} -> 空 ack；顺手推 1555（status 3 = 已领取，客户端只在 2 时亮红点）。
  1556: (d, ctx, uuid) => {
    ctx.ack(1556, uuid);
    const body = hjyTaskClaimPayload(d?.str);
    ctx.push(1555, body, 0, 0);
    ctx.log("HJY TASK CLAIM " + (ctx.player?.name ?? "-") + " task=" + body.id);
  },
  // ==== 第 14 轮：命运序章 Fate（16 号 C2S + 1531 / 1532 两条只推号）====
  // 语义、七条载荷不变量与诚实边界见 server/src/fate.ts 顶部。本家族**写存档**：
  // 签到 / 棋盘落点 / 兑换 / 礼包 / 任务 / 秘宝都落 p.fate，奖励真发货（grantSignItems → S2C_10 帧）。
  1681: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1681, -1, uuid);
    ctx.send(1681, mtSignPayload(p), 0, uuid);
  },
  // 1682 领签到 IntStrMsg{intValue:0 每日/1 累计, strValue:表 id} -> IntStrs{id, strs}（客户端拿 strs 反查 item）
  1682: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1682, -1, uuid);
    const id = String(d?.strValue ?? '');
    const total = Number(d?.intValue ?? 0) === 1;
    const r = mtSignClaim(p, id, total);
    if (!r.ok) {
      ctx.send(1682, { id: total ? 1 : 0, strs: [] }, -1, uuid);
      ctx.log("MT SIGN REJECT " + p.name + " id=" + id + " total=" + (total ? 1 : 0));
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1682, { id: total ? 1 : 0, strs: r.strs }, 0, uuid);
    ctx.push(1681, mtSignPayload(p));
    ctx.log("MT SIGN " + p.name + " id=" + id + " total=" + (total ? 1 : 0) + " n=" + r.strs.length);
  },
  // 1683 战令面板 ZhanLingPanel（无请求体）
  1683: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1683, -1, uuid);
    ctx.send(1683, mtPassPayload(p), 0, uuid);
  },
  // 1684 领战令 Int2Msg{it1:-1, it2:0 免费档/1 超级档} -> IntStrs（客户端不传档位 id；batch57 一次领完该层全部达标未领档）
  1684: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1684, -1, uuid);
    const lane = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const r = mtPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(1684, null, -1, uuid);
      ctx.log("MT PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1684, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(1683, mtPassPayload(p));
    ctx.log("MT PASS " + p.name + " lane=" + lane + " ids=[" + r.strs.join(',') + "]");
  },
  // 1685 礼包红点 IntMsg{it:0 礼包1/1 礼包2} -> IntStrMsgList{list:[{strValue:id,intValue:已购次数}]}
  1685: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1685, -1, uuid);
    ctx.send(1685, mtGiftPayload(p, Number(d?.it ?? 0) === 1 ? 1 : 0), 0, uuid);
  },
  // 1686 领免费礼包 IntStrMsg{intValue:组 0/1, strValue:礼包 id} -> IntMsg{it}
  1686: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1686, -1, uuid);
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = mtGiftBuy(p, type, id);
    if (!r.ok) {
      ctx.send(1686, { it: r.it }, -1, uuid);
      ctx.log("MT GIFT REJECT " + p.name + " type=" + type + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1686, { it: r.it }, 0, uuid);
    ctx.push(1685, mtGiftPayload(p, type));
    ctx.log("MT GIFT " + p.name + " type=" + type + " id=" + id);
  },
  // 1687 兑换面板 MtGayDuiHuanInfo（ydAllcount = 背包兑换币实时数量，客户端 MTBuyCountDlg 用它算上限）
  1687: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1687, -1, uuid);
    ctx.send(1687, mtExchangePayload(p, countItem(p, mtCoinId())), 0, uuid);
  },
  // 1688 兑换 IntStrMsg{intValue:数量, strValue:兑换 id}；HOT 表没有 resp 类型 → 只回空 ack
  1688: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1688, -1, uuid);
    const coin = mtCoinId();
    const has = countItem(p, coin);
    const id = String(d?.strValue ?? '');
    const r = mtExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 1688, -1, uuid);
      ctx.log("MT EX REJECT " + p.name + " id=" + id + " coin=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: coin, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1688, 0, uuid);
    ctx.push(1687, mtExchangePayload(p, countItem(p, coin)));
    ctx.log("MT EX " + p.name + " id=" + id + " cost=" + r.cost);
  },
  // 1689 客户端无消费者（空转刷新信号）
  1690: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1690, -1, uuid);
    const gap = Number(d?.it ?? 0);
    const cost = mtVitalityCost(gap);
    // 10004 是绑钻（虚拟货币，存 p.gold），不是背包里的一格
    const virtual = cost.itemId === '10004';
    const has = virtual ? p.gold : countItem(p, cost.itemId);
    const r = mtVitalityBuy(p, gap, has);
    if (r.ok && r.cost > 0) {
      if (virtual) { p.gold = Math.max(0, p.gold - r.cost); addDiamondSpent(p, r.cost); }
      else consumeItems(p, [{ tempId: cost.itemId, count: r.cost }]);
    }
    if (r.ok) world.save();
    ctx.send(1690, mtPassPayload(p), r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(1683, mtPassPayload(p));
    ctx.log("MT VIT " + p.name + " gap=" + gap + " ok=" + (r.ok ? 1 : 0) + " cost=" + r.cost);
  },
  // 1692 任务列表 RobotAccepttask（无请求体）
  1692: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1692, -1, uuid);
    ctx.send(1692, mtTaskPayload(p), 0, uuid);
  },
  // 1694 领任务奖 IdMsg{str:任务 id}；HOT 表没有 resp 类型 → 只回空 ack
  1694: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1694, -1, uuid);
    const id = String(d?.str ?? '');
    const r = mtTaskClaim(p, id);
    if (!r.ok) {
      ackCode(ctx, 1694, -1, uuid);
      ctx.log("MT TASK REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1694, 0, uuid);
    ctx.push(1693, mtTaskOne(p, id));
    ctx.log("MT TASK " + p.name + " id=" + id);
  },
  // 1695 抽奖面板 IdMsg{str:池 id} -> MtDayChouJiangInfo
  1695: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1695, -1, uuid);
    const pool = String(d?.str ?? '') || "1";
    ctx.send(1695, mtDrawPayload(p, pool), 0, uuid);
  },
  // 1696 抽奖 Int2StrMsg{strValue:池, intValue:0 单抽/1 十连, intValue2:1} -> FuWenChouJiangRes
  1696: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1696, -1, uuid);
    const pool = String(d?.strValue ?? '') || "1";
    const ten = Number(d?.intValue ?? 0) === 1;
    const cost = mtDrawCost(ten);
    const need = cost.reduce((a, [, n]) => a + n, 0);
    const has = cost.length ? countItem(p, cost[0][0]) : 0;
    const r = mtDraw(p, pool, ten, has);
    if (!r.ok || has < need) {
      ctx.send(1696, null, -1, uuid);
      ctx.log("MT DRAW REJECT " + p.name + " pool=" + pool + " ten=" + (ten ? 1 : 0) + " has=" + has + " need=" + need);
      return;
    }
    for (const [tid, n] of r.need) consumeItems(p, [{ tempId: tid, count: n }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    const itemList = r.items.map(([tid, n]) => ({ fuwenId: tid, fuwenCount: n, spId: "", spCount: 0 }));
    const draws = mtDrawPayload(p, pool).drawNum;
    ctx.send(1696, { prizeId: r.prizeId, itemList, totalCount: draws, todayCount: r.prizes.length }, 0, uuid);
    ctx.push(1695, mtDrawPayload(p, pool));
    ctx.log("MT DRAW " + p.name + " pool=" + pool + " ten=" + (ten ? 1 : 0) + " prize=" + r.prizeId + " n=" + r.prizes.length);
  },
  // 1699 领累抽大奖（drawCount 门槛）；HOT 表没有 resp 类型 → 只回空 ack
  1699: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1699, -1, uuid);
    const pool = String(d?.str ?? '') || "1";
    const r = mtDrawAwardClaim(p, pool);
    if (!r.ok) {
      ackCode(ctx, 1699, -1, uuid);
      ctx.log("MT DRAW AWARD REJECT " + p.name + " pool=" + pool + " draws=" + r.draws + " need=" + r.drawCount);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1699, 0, uuid);
    ctx.push(1695, mtDrawPayload(p, pool));
    ctx.log("MT DRAW AWARD " + p.name + " pool=" + pool);
  },
  // 1700 活动版本号 IntMsg{it:openVerNum}（客户端从不请求，服务端主动推；这里同时留一个可直接取的入口）
  1700: (_d, ctx, uuid) => ctx.send(1700, mtVerPayload(), 0, uuid),
  // 1702 活动开启 IntMsg{it:1}（回 1 客户端才会批量拉 1681/1683/1687/1692/1721/1695/1685）
  1702: (_d, ctx, uuid) => {
    ctx.send(1702, mtOpenPayload(), 0, uuid);
    ctx.push(1700, mtVerPayload());
    ctx.log("MT OPEN -> " + (ctx.player ? ctx.player.name : "-"));
  },
  // 1704 累充礼包领取 IntStrMsg{intValue:whetherCirculate, strValue:MTLeiChongData.id} -> IntStrMsg
  // 第 265 轮：与 1447 同模板走 yuanjing 真台账（累计充值真源 = recharge 台账 RcState.total）
  1705: (_d, ctx, uuid) => ctx.send(1705, mtGift3Payload(ctx.player), 0, uuid),
  // 1711 进入小游戏 IdMsg{str:MTGameMainData.id} -> Str2Msg{strValue:主玩法 id, strValue2:当前该打的子关 id}
  1711: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1711, -1, uuid);
    const r = mtEnterGame(p, String(d?.str ?? ''));
    ctx.send(1711, { strValue: r.mainId, strValue2: r.subId }, r.ok ? 0 : -1, uuid);
    ctx.log("MT GAME ENTER " + p.name + " main=" + r.mainId + " sub=" + r.subId + " ok=" + (r.ok ? 1 : 0));
  },
  // 1712 小游戏通关 Str2Msg{strValue:主玩法 id, strValue2:子关 id}（无 resp 类型，只回空 ack；重复上报幂等）
  1712: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1712, -1, uuid);
    const mainId = String(d?.strValue ?? '');
    const subId = String(d?.strValue2 ?? '');
    const r = mtFinishGame(p, mainId, subId);
    if (!r.ok) return ackCode(ctx, 1712, -1, uuid);
    world.save();
    ackCode(ctx, 1712, 0, uuid);
    ctx.push(1713, mtSmallGamePayload(p));
    ctx.log("MT GAME CLEAR " + p.name + " main=" + mainId + " sub=" + subId + " cleared=" + String(r.cleared));
  },
  // 1713 小游戏列表（无请求体）-> MTSmallGameInfo{gameInfo:[3 条 Int3StrMsg]}
  1713: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1713, -1, uuid);
    ctx.send(1713, mtSmallGamePayload(p), 0, uuid);
  },
  // 1721 机缘角色列表 MTSearchForData{mTRoleData:[3 条]}（isSearchFor 直接来自存档，MTFubenView 会读 payload）
  1721: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1721, mtSearchPayload(p), 0, uuid);
  },
  // 1722 解锁机缘角色 IdMsg{str:roleID}（无 resp 类型，code 0 客户端才弹机缘面板）
  1722: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1722, -1, uuid);
    const roleID = String(d?.str ?? '');
    const r = mtUnlockRole(p, roleID);
    if (!r.ok) return ackCode(ctx, 1722, -1, uuid);
    world.save();
    ackCode(ctx, 1722, 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR UNLOCK " + p.name + " role=" + roleID + " state=" + String(r.state));
  },
  // 1724 找线索 Id2Msg{str1:roleID, str2:sta}（无 resp 类型，code 0 客户端关窗；2 -> 3）
  1724: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1724, -1, uuid);
    const roleID = String(d?.str1 ?? '');
    const r = mtFindClue(p, roleID);
    if (!r.ok) return ackCode(ctx, 1724, -1, uuid);
    world.save();
    ackCode(ctx, 1724, 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR CLUE " + p.name + " role=" + roleID + " state=" + String(r.state));
  },
  // 1725 机缘面板 IdMsg{str:roleID} -> MTHgdInfo{haogandu, xiansuoId, awards[3 档 state]}
  1725: (d, ctx, uuid) => {
    const p = ctx.player;
    const roleID = String(d?.str ?? '');
    ctx.send(1725, mtHgdPayload(p, roleID), 0, uuid);
  },
  // 1726 赠送好感度道具 IntStr3Msg{strValue:roleID, strValue2:sta, strValue3:道具 id, intValue:数量} -> MTHgdInfo
  1726: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1726, -1, uuid);
    const roleID = String(d?.strValue ?? '');
    const itemId = String(d?.strValue3 ?? '');
    const qty = Math.max(1, Math.floor(Number(d?.intValue ?? 1) || 1));
    const r = mtGiveFavor(p, roleID, itemId, qty, countItem(p, itemId));
    if (!r.ok) {
      ctx.send(1726, mtHgdPayload(p, roleID), -1, uuid);
      ctx.log("MT FAVOR GIVE REJECT " + p.name + " role=" + roleID + " item=" + itemId + " qty=" + String(qty) + " need=" + String(r.need));
      return;
    }
    consumeItems(p, [{ tempId: itemId, count: r.need }]);
    pushItemStock(ctx, p, itemId);
    world.save();
    ctx.send(1726, mtHgdPayload(p, roleID), 0, uuid);
    ctx.log("MT FAVOR GIVE " + p.name + " role=" + roleID + " item=" + itemId + " qty=" + String(r.need) + " add=" + String(r.add));
  },
  // 1727 好感度排行 Id2Msg{str1:roleID, str2:sta} -> GuiNaRankInfo{rankplayer[], diaoyuRank, diaoyuSorce}
  1727: (d, ctx, uuid) => {
    const p = ctx.player;
    const roleID = String(d?.str1 ?? '');
    const sta = String(d?.str2 ?? '');
    if (!p) return ctx.send(1727, { rankplayer: [], diaoyuRank: 0, diaoyuSorce: 0 }, 0, uuid);
    ctx.send(1727, mtFavorRank(p, roleID, sta), 0, uuid);
  },
  // 1728 领取好感度档位 IntStr2Msg{strValue:roleID, strValue2:sta, intValue:档位 id} -> MTHgdInfo
  1728: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1728, -1, uuid);
    const roleID = String(d?.strValue ?? '');
    const sta = String(d?.strValue2 ?? '');
    const tier = Number(d?.intValue ?? 0) || 0;
    const r = mtClaimFavor(p, roleID, sta, tier);
    if (!r.ok) {
      ctx.send(1728, mtHgdPayload(p, roleID), -1, uuid);
      ctx.log("MT FAVOR CLAIM REJECT " + p.name + " role=" + roleID + " tier=" + String(tier));
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1728, mtHgdPayload(p, roleID), 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR CLAIM " + p.name + " role=" + roleID + " tier=" + String(tier) + " items=" + String(r.items.length));
  },

  // ---- 五一活动（LabourDay，server/src/labourday.ts）第 94 轮：916–927 / 1762 / 1763 十三号 ----
  // 916 签到面板 QDInfo（LabourDaySignedData 14 天，无累计档 → leiJiAwards 恒空）
  1901: (d, ctx, uuid) => {
    const all = world.allPlayers();
    const p = ctx.player;
    const target = String(d?.str ?? '').trim() || (p ? p.id : '');
    if (!p) return ctx.send(1901, krInfoPayload(null, target, all), 0, uuid);
    ctx.send(1901, krInfoPayload(p, target, all), 0, uuid);
    ctx.log("KAOROU 1901 info " + p.name + " target=" + target);
  },
  // 1902 GrillTeam{teamInfo:[{intValue:技能方案序号, strValue:玩家id}]} -> 布阵保存（无 resp，只回空 ack）
  1902: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1902, -1, uuid);
    const list = (d?.teamInfo ?? []) as Array<{ intValue?: number; strValue?: string }>;
    const ok = krSetTeam(p, list.map((x) => ({ playerId: String(x.strValue ?? ''), skillIdx: Number(x.intValue ?? 0) })));
    world.save();
    ackCode(ctx, 1902, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1902 team " + p.name + " n=" + list.length + " ok=" + (ok ? 1 : 0));
  },
  // 1903 -> Partners：可入队的佣兵/伙伴（KaoRouFormationDlg 用 players + skillPrograms 渲染伙伴列表）
  1903: (_d, ctx, uuid) => {
    ctx.send(1903, krPartnerPayload(ctx.player), 0, uuid);
  },
  // 1905 Int3Str2Msg{intValue:页签, intValue2:页码, intValue3:列表类型, strValue:方向('0'/'1'/'-1')} -> LinJuList
  1905: (d, ctx, uuid) => {
    const p = ctx.player;
    const page = Number(d?.intValue2 ?? 1);
    const listType = Number(d?.intValue3 ?? 1);
    const tab = Number(d?.intValue ?? 0);
    if (!p) return ctx.send(1905, null, -1, uuid);
    const body = krNeighbors(p, tab, page, listType, world.allPlayers());
    ctx.send(1905, body, 0, uuid);
    ctx.log("KAOROU 1905 neighbor " + p.name + " page=" + page + "/" + body.maxPage + " n=" + body.linJuInfo.length);
  },
  // 1906 IdMsg{str:logId} -> CrossFightResult（KaoRouBattleView.onFinish 打完发，推 0 才关战场开结算）
  1906: (d, ctx, uuid) => {
    const p = ctx.player;
    const logId = String(d?.str ?? '');
    if (!p) return ctx.send(1906, { id: logId, res: 0, itemList: [], playerInfo: [], playerInfotarget: [] }, -1, uuid);
    const body = krFightPayload(p, logId);
    if (!body) return ctx.send(1906, { id: logId, res: 0, itemList: [], playerInfo: [], playerInfotarget: [] }, -1, uuid);
    world.save();
    ctx.send(1906, body, 0, uuid);
    ctx.log("KAOROU 1906 replay " + p.name + " log=" + logId + " res=" + body.res);
  },
  // 1907 GrillTiaoZhanTeam{teamInfo, id, type, yingdiId} -> CrossArenaRankInfo（跨服出征：先推 1908 战斗日志，再回排名）
  // 第 256 轮：1908 从「只做形状校验、调用点 0」接成真帧。顺序不可换——客户端 S2C_1907 处理器
  // （KaoRouManager.onCrossTZSuccess）无条件 showDlg(KaoRouBattleView)，视图 start() 立刻按
  // ArenaPkManager.CombatList 开播，日志晚到就是空播。同理**不能**再在开播前推 1906：
  // S2C_1906 的处理器是 closeDlg(KaoRouBattleView)+showDlg(KaoRouResultDlg)，会把战场关掉；
  // 有真回放时结算由客户端播完自己发 C2S_1906{str:logId} 取（KaoRouBattleView.onFinish）。
  1907: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1907, null, -1, uuid);
    const req = krChallengeReqOf(d);
    const r = krChallenge(p, req, world.allPlayers(), false);
    if (!r.ok) {
      ctx.send(1907, null, -1, uuid);
      ctx.log("KAOROU 1907 REJECT " + p.name + " reason=" + r.reason);
      return;
    }
    world.save();
    const cl = krCombatLogOf(r.logId, (id) => world.byId(id));
    if (cl) ctx.push(1908, cl, 0, 0);
    ctx.send(1907, r.rankPayload, 0, uuid);
    if (!cl) {
      const fight = krFightPayload(p, r.logId);
      if (fight) ctx.push(1906, fight);
    }
    ctx.log("KAOROU 1907 fight " + p.name + " spot=" + r.spotId + " win=" + (r.won ? 1 : 0) + " log=" + r.logId + " combat=" + (cl ? "1908" : "none"));
  },
  // 1909 GrillTiaoZhanTeam -> 本服擂台出征（无 resp 类型：回空 ack + 推 1906）
  1909: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1909, -1, uuid);
    const r = krChallenge(p, krChallengeReqOf(d), world.allPlayers(), true);
    if (!r.ok) {
      ackCode(ctx, 1909, -1, uuid);
      ctx.log("KAOROU 1909 REJECT " + p.name + " reason=" + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 1909, 0, uuid);
    const fight = krFightPayload(p, r.logId);
    if (fight) ctx.push(1906, fight);
    ctx.log("KAOROU 1909 fight " + p.name + " spot=" + r.spotId + " win=" + (r.won ? 1 : 0));
  },
  // 1910 -> CrossChallengeLog{singleLog:CrossFightResult[]}（战报页，按时间倒序最多 40 条）
  1910: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1910, null, -1, uuid);
    const body = krLogPayload(p);
    ctx.send(1910, body, 0, uuid);
    ctx.log("KAOROU 1910 logs " + p.name + " n=" + body.singleLog.length);
  },
  // 1911 -> GrillSuiCongTeam（随从队伍：行渲染依赖 guishuPlayer.pifuId，本轮恒空，见 docs/kaorou-hot.md）
  // 恒空 repeated 编码 0 字节 ⇒ 客户端 body=null，KaoRouHarvestDlg.updateView 读 t.SuiCongTeamInfo 抛 TypeError ⇒ 没有随从队伍时回 code=-1（客户端只在 code==0 时动 UI）。
  1911: (_d, ctx, uuid) => {
    const body = krHarvestPayload();
    const has = Array.isArray(body.SuiCongTeamInfo) && body.SuiCongTeamInfo.length > 0;
    ctx.send(1911, body, has ? 0 : -1, uuid);
  },
  // 1912 -> GrillMeatItemInfo{items}（烤肉背包）
  1912: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1912, null, -1, uuid);
    ctx.send(1912, krBagPayload(p), 0, uuid);
  },
  // 1913（msgmap 无 req/resp 类型）-> 领取烤肉背包：全部入包后只回空 ack 帧
  1913: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1913, -1, uuid);
    const items = krTakeItems(p);
    let moved = 0;
    for (const it of items) {
      if (addItemToBag(ctx, it.tempId, it.count)) moved += 1;
      pushItemStock(ctx, p, it.tempId);
    }
    world.save();
    ackCode(ctx, 1913, items.length > 0 ? 0 : -1, uuid);
    ctx.log("KAOROU 1913 take-bag " + p.name + " n=" + moved);
  },
  // 1914 IdMsg{str:playerId} -> 踢出队员（无 resp：只回空 ack）
  1914: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1914, -1, uuid);
    const ok = krKick(p, String(d?.str ?? ''));
    world.save();
    ackCode(ctx, 1914, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1914 kick " + p.name + " id=" + String(d?.str ?? '') + " ok=" + (ok ? 1 : 0));
  },
  // 1915 GrillTiaoZhanTeam -> 保存驻战（保护）阵容（无 resp：只回空 ack）
  1915: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1915, -1, uuid);
    const req = krChallengeReqOf(d);
    const ok = krSetDefense(p, req.team);
    world.save();
    ackCode(ctx, 1915, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1915 defense " + p.name + " n=" + req.team.length);
  },
  // 1916 IdMsg{str:playerId} -> 领取该队员在「我的烤位」上的收益，推 1912 + 1920 刷新背包与红点
  1916: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1916, -1, uuid);
    const r = krClaim(p, String(d?.str ?? ''), world.allPlayers());
    world.save();
    ackCode(ctx, 1916, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      ctx.push(1912, krBagPayload(p));
      const hids = krHarvestIds(p);
      ctx.push(1920, { strs: hids }, hids.length > 0 ? 0 : -1);
    }
    ctx.log("KAOROU 1916 claim " + p.name + " id=" + String(d?.str ?? '') + " ok=" + (r.ok ? 1 : 0));
  },
  // 1917 IdMsg{str:playerId} -> GrillMeatItemInfo 预览（行内点奖励图标）
  1917: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1917, null, -1, uuid);
    ctx.send(1917, krPreviewPayload(p, String(d?.str ?? ''), world.allPlayers()), 0, uuid);
  },
  // 1918 IdMsg{str:logId} -> IdMsg{str:logId}（战报回放；第 256 轮起真的推回放内容）
  // 客户端 KaoRouRiZhiDlg 的 btn_hf：lookRiZhi=!0 + C2S_1918{str:logId}，回包只是开关，
  // 真正开战场靠服务端推 1907（onCrossTZSuccess），播放靠先到的 1908（initCombatLit）。
  1918: (d, ctx, uuid) => {
    const logId = String(d?.str ?? '');
    const p = ctx.player;
    if (!p) return ctx.send(1918, null, -1, uuid);
    const body = krFightPayload(p, logId);
    world.save();
    const cl = krCombatLogOf(logId, (id) => world.byId(id));
    const rank = krReplayRankOf(logId);
    if (cl) ctx.push(1908, cl, 0, 0);
    if (rank) ctx.push(1907, rank, 0, 0);
    ctx.send(1918, { str: body ? logId : '' }, body ? 0 : -1, uuid);
    ctx.log("KAOROU 1918 replay " + p.name + " log=" + logId + " combat=" + (cl ? "1908" : "none") + " rank=" + (rank ? 1 : 0));
  },
  // 1920 -> IdsMsg{strs}：我队伍里还有收益可领的 playerId（客户端 filter 非空后判红点）
  1920: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1920, { strs: [] }, -1, uuid);
    // 空 strs 编码 0 字节 ⇒ 客户端 body=null，KaoRouManager 的 e.strs.filter 抛 TypeError ⇒ 没有可领收益时回 code=-1。
    const ids = krHarvestIds(p);
    ctx.send(1920, { strs: ids }, ids.length > 0 ? 0 : -1, uuid);
  },
  // 1921 IdMsg{str:占领者} -> GrillMeatInfo（KaoRouDlg 用 zhuZhanPlayer 画驻战阵容）
  1921: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.str ?? '').trim();
    if (!p) return ctx.send(1921, krInfoPayload(null, target, world.allPlayers()), 0, uuid);
    ctx.send(1921, krInfoPayload(p, target, world.allPlayers()), 0, uuid);
  },
  // 1922 -> IntMsg{it:今日已买体力次数}
  1922: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1922, { it: 0 }, -1, uuid);
    const buy = krBuyInfo(p);
    ctx.send(1922, buy, buy.it > 0 ? 0 : -1, uuid);
  },
  // 1923 IdMsg{str:货币道具id} -> 买体力（无 resp：ack + 推 1922 刷新次数）
  1923: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1923, -1, uuid);
    const r = krBuy(p, String(d?.str ?? ''), (id) => countItem(p, id));
    if (!r.ok) {
      ackCode(ctx, 1923, -1, uuid);
      ctx.log("KAOROU 1923 REJECT " + p.name + " pay=" + r.cost.tempId + " cost=" + r.cost.count + " it=" + r.it);
      return;
    }
    consumeItems(p, [{ tempId: r.cost.tempId, count: r.cost.count }]);
    pushItemStock(ctx, p, r.cost.tempId);
    world.save();
    ackCode(ctx, 1923, 0, uuid);
    // 首次购买（buys=0）时 IntMsg{it:0} 编码 0 字节 ⇒ 客户端 body=null，KaoRouBuyTLDlg.updateView 读 e.it 抛 TypeError ⇒ it=0 时回 code=-1（客户端 tiLiBuy 第一档就是 0 次的价格，表现正确）。
    const buy = krBuyInfo(p);
    ctx.push(1922, buy, buy.it > 0 ? 0 : -1);
    ctx.log("KAOROU 1923 buy-stamina " + p.name + " add=" + r.add + " it=" + r.it);
  },
  // 1924 Int2StrMsg{intValue:列表类型, intValue2:页码, strValue:目标玩家id} -> GrillMeatInfo（邻居左右翻页）
  1924: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.strValue ?? '').trim();
    if (!p) return ctx.send(1924, krInfoPayload(null, target, world.allPlayers()), -1, uuid);
    const page = Number(d?.intValue2 ?? 1);
    const listType = Number(d?.intValue ?? 1);
    if (!target || page <= 0) {
      ctx.send(1924, krInfoPayload(p, p.id, world.allPlayers()), -1, uuid);
      ctx.log("KAOROU 1924 REJECT " + p.name + " page=" + page + " target=" + target);
      return;
    }
    const nb = krNeighbors(p, 0, page, listType, world.allPlayers());
    const pick = nb.linJuInfo.find((x) => x.id !== p.id) ?? nb.linJuInfo[0] ?? null;
    const body = pick ? krInfoPayload(p, pick.id, world.allPlayers()) : krInfoPayload(p, p.id, world.allPlayers());
    ctx.send(1924, body, 0, uuid);
    ctx.log("KAOROU 1924 switch " + p.name + " page=" + page + " pick=" + (pick ? pick.id : '-'));
  },

  // ---- 排行榜（PeakRank / HuoDongRank，server/src/rank.ts）第 98 轮：1866–1873 + 2121–2128 十六号 ----
  // 两族共用 DianFeng* 载荷：1866–1873 是「巅峰排行」，2121–2128 是「活动排行」。
  // 唯一的口径差异：1866 的 intValue 1=开启，2121 的 intValue 0=开启（客户端 isOpen 判断相反）。
  // 1866 -> IntStr2Msg{intValue:1=开启, strValue:当前榜, strValue2:本期结束毫秒}
};

export function registerMisc(deps: MiscDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  grantSignItems = deps.grantSignItems;
  pushItemStock = deps.pushItemStock;
  springGrantAwards = deps.springGrantAwards;
  world = deps.world;
  registerHandlers(handlers, 'modules/misc.ts');
  // r351 Batch 13A：1.0.486 暗阴 NPC / 表内保留号 2178/2179/1217/1218 单独成文件，注册进同一 router。
  registerAnyin(deps);
}
