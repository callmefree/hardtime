// 任务模块（32 个 C2S 号）：任务列表/接取/提交/放弃、每日任务、主线自动接取、剧情推进（1391/1393）、
// 新手引导链与任务奖励发放；托管（tuoguan）侧的接取/领取入口也在这里。
//
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerTask(deps) 注入。
import { type Handler } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { adFinished } from '../shared/activity/actplay.ts';
import { adClaim } from '../shared/activity/adlw.ts';
import { b4PlotBattleEnter, b4TanBaoDraw } from '../shared/misc/b4misc.ts';
import { dailyClaim } from '../shared/task/dailytask.ts';
import { hySign } from '../activity/halfyear.ts';
import {
  hytClaim,
  hytHydTick,
  hytOnAdvert,
  hytOnSign,
  hytPanel,
  hytReadyRows,
  hytRow,
} from '../shared/task/hytask.ts';
import { getMap } from '../../core/maps.ts';
import {
  PLOT_MAP,
  PLOT_SCRIPT,
  plotBossOf,
  plotSpawns,
} from '../shared/task/plot.ts';
import { isHot } from '../../core/proto.ts';
import {
  hyAddHyd,
  hyAddTask,
  hyClaim,
  hyPanel,
} from '../shared/activity/springdaily.ts';
import {
  TASK_COMPLETE,
  TASK_PASSED,
  getTask,
  goalOf,
} from '../shared/task/tasks.ts';
import {
  xsBigPrizePayload,
  xsChooseBigPrize,
  xsClaimTask,
  xsExchangeBuy,
  xsExchangePayload,
  xsFlip,
  xsFlipCost,
  xsGiftClaim,
  xsGiftPayload,
  xsOpenPayload,
  xsPrizePayload,
  xsResetRound,
  xsSign,
  xsSignedPayload,
  xsTaskPayload,
  xsTaskRedPayload,
} from './xinshou.ts';
import { zlAddPoints as zhanLingAddPoints } from '../recharge_gift/zhanling.ts';

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let PLOT_HOME_MAP = null as unknown as ServerDeps['PLOT_HOME_MAP'];
let SPAWNS = null as unknown as ServerDeps['SPAWNS'];
let acceptTaskCore = null as unknown as ServerDeps['acceptTaskCore'];
let ackCode = null as unknown as ServerDeps['ackCode'];
let autoAcceptMainlineTasks = null as unknown as ServerDeps['autoAcceptMainlineTasks'];
let b4Commit = null as unknown as ServerDeps['b4Commit'];
let consumeItems = null as unknown as ServerDeps['consumeItems'];
let countItem = null as unknown as ServerDeps['countItem'];
let enterMapAt = null as unknown as ServerDeps['enterMapAt'];
let grantFwItem = null as unknown as ServerDeps['grantFwItem'];
let grantReward = null as unknown as ServerDeps['grantReward'];
let grantSignItems = null as unknown as ServerDeps['grantSignItems'];
let pushRedPoint = null as unknown as ServerDeps['pushRedPoint'];
let world = null as unknown as ServerDeps['world'];

const handlers: Record<number, Handler> = {
  497: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(497, uuid);
    const r = adFinished(p, d?.str);
    // 广告福利白送（server/src/adlw.ts）：本次广告落一次 per-id 使用，未超 advertData.times 就发奖。
    // 超上限 / 未登记广告位 / 等级不符 ⇒ code -1（客户端只判 code，不会误解为成功）。
    const c = adClaim(p, r.adId);
    let granted = 0;
    if (c.ok) for (const [tid, cnt] of c.items) if (grantFwItem(ctx, tid, cnt)) granted++;
    world.save();
    if (c.ok) ctx.ack(497, uuid);
    else ackCode(ctx, 497, -1, uuid);
    if (c.ok) pushRedPoint(ctx);
    // 第208轮：半周年 F_Advert 台账（只有真实发奖成功才记），新可领任务补推 1889。
    if (c.ok) for (const rid of hytOnAdvert(p)) {
      const body = hytRow(p, rid);
      if (body && isHot()) ctx.push(1889, body, 0, 0);
    }
    ctx.log(`AD DONE id=${r.adId || '-'} plays=${r.plays} grant=${c.ok ? 'ok' : c.reason} items=${granted} used=${c.used}/${c.times} left=${c.remaining}`);
  },
  // ---- 组队副本房间（server/src/rooms.ts）----
  // 301/701 房间列表（RoomList{mapId, room[]}；客户端用 sendMsg 发，靠 S2C 事件渲染）
  319: (d, ctx, uuid) => {
    const p = ctx.player;
    const tId = String(d?.str ?? '');
    const mapId = String(p?.mapId ?? '');
    const live = [...ctx.monsters.values()].find((m) => String(m.tId) === tId);
    const hit = live ?? (SPAWNS[mapId] ?? []).find((s) => String(s.tId) === tId);
    // 第 260 轮：剧情 BOSS 的跨图寻路。客户端 showSecondStage 是**在主城**发起
    //   sendMsgCallBack(C2S_319,{str:'Xs_Bs000001'})，拿到 it1/it2 后才 startAutoMoveToMap('jq1001',…)；
    //   若这里回主城坐标，玩家走不到剧情图。所以本图查不到该 tId 时用 plotSpawns 的落点兜底。
    const pt = hit ?? (tId === plotBossOf(PLOT_MAP) ? plotSpawns(PLOT_MAP)[0] : undefined);
    // 第 282 轮：客户端点「攻击」（skipBtn2 确认）后发 C2S_319 —— 这是剧本战斗的起跑信号，
    //   随后 startAutoMoveToMap 把玩家送到 BOSS 脚下自动战斗。
    if (mapId === PLOT_MAP && tId === plotBossOf(PLOT_MAP) && !ctx.plotScript) {
      const boss = [...ctx.monsters.values()].find((mm) => String(mm.tId) === tId && !mm.dead);
      ctx.plotScript = { startedAt: Date.now(), step: 0, bossId: String(boss?.id ?? '') };
      ctx.log('PLOT SCRIPT start boss=' + (boss?.id ?? '-') + ' steps=' + PLOT_SCRIPT.map((s) => s.atSec + 's/' + s.hpRate).join(','));
    }
    const m = getMap(mapId);
    const x = Math.round(Number(pt?.x ?? m?.x ?? 0)) || 0;
    const y = Math.round(Number(pt?.y ?? m?.y ?? 0)) || 0;
    ctx.send(319, { it1: x, it2: y }, 0, uuid);
    ctx.log("COPY GOTO " + (tId || "-") + " -> " + x + "," + y);
  },
  // 320 / 789 副本内视野（IdMsg{str: mapId} → CopyMapViewPlayer）：789 是大秘境版，额外带楼层与挑战标记
  1327: (_d, ctx, uuid) => {
    // 第208轮：1327 与 1887 同源（HalfYearManager.yuanJingInfo=e.robotTask），改用真配置面板。
    if (!isHot()) return ackCode(ctx, 1327, 0, uuid);
    ctx.send(1327, hytPanel(ctx.player), 0, uuid);
  },
  1887: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1887, 0, uuid);
    const body = hytPanel(ctx.player);
    ctx.send(1887, body, 0, uuid);
    ctx.log('HYT 1887 panel rows=' + body.robotTask.length);
  },
  1312: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1312, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = hySign(p, id, lane);
    if (!r.ok) {
      ctx.send(1312, { id: r.lane, strs: r.strs }, -1, uuid);
      ctx.log("HALFYEAR SIGN REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    // 第208轮：只有 lane 0 真实签到计入 F_HdSign；签到积分进入 F_Hyd，并补推新可领任务。
    if (lane === 0) hytOnSign(p);
    hytHydTick(p);
    for (const rid of hytReadyRows(p)) {
      const body = hytRow(p, rid);
      if (body && isHot()) ctx.push(1889, body, 0, 0);
    }
    world.save();
    ctx.send(1312, { id: r.lane, strs: r.strs }, 0, uuid);
    ctx.log("HALFYEAR SIGN " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1313 战令面板 FundInfo（HalfYearPassData 12 档；it2 免费档 / it3 付费档：0 未达 1 可领 2 已领）
  1326: (d, ctx, uuid) => ctx.send(1326, { intValue: Number(d?.intValue) || 0, strValue: String(d?.strValue ?? '') }, 0, uuid),
  // 1328 战令刷新 FundInfo（客户端只用它触发 1313 重取）
  1171: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1171, -1, uuid);
    ctx.send(1171, xsSignedPayload(p), 0, uuid);
  },
  // 1172 领签到 {strValue:XinShouSignedData.id, intValue:0 走广告档} -> IntStrs{id, strs:已领 id}
  1172: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1172, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsSign(p, id);
    if (!r.ok) {
      ctx.send(1172, { id: 0, strs: r.strs }, -1, uuid);
      ctx.log("XINSHOU SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1172, { id: 1, strs: r.strs }, 0, uuid);
    ctx.log("XINSHOU SIGN " + p.name + " id=" + id);
  },
  // 1173 礼包已购次数 IntStrMsgList（it:0 XinShouGift1Data / 1 XinShouGift2Data）
  1173: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1173, -1, uuid);
    ctx.send(1173, xsGiftPayload(Number(d?.it) === 1 ? 1 : 0, p), 0, uuid);
  },
  // 1174 领免费礼包 {intValue:组, strValue:礼包 id} -> IntMsg{it:领取后已购次数}
  1174: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1174, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = xsGiftClaim(lane, p, id);
    if (!r.ok) {
      ctx.send(1174, { it: r.bought }, -1, uuid);
      ctx.log("XINSHOU GIFT REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1174, { it: r.bought }, 0, uuid);
    ctx.log("XINSHOU GIFT " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1175 兑换面板 NewYearInfo（XinShouExchangeData + 兑换币 exChangeItemId）
  1175: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1175, -1, uuid);
    ctx.send(1175, xsExchangePayload(p), 0, uuid);
  },
  // 1176 兑换 {intValue:数量, strValue:兑换 id}（无 resp 类型，只回空 ack）
  1176: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1176, -1, uuid);
    const id = String(d?.strValue ?? '');
    const qty = Number(d?.intValue) || 1;
    const r = xsExchangeBuy(p, id, qty);
    if (!r.ok) {
      ackCode(ctx, 1176, -1, uuid);
      ctx.log("XINSHOU EXCHANGE REJECT " + p.name + " id=" + id + " qty=" + qty);
      return;
    }
    if (r.cost.length) consumeItems(p, r.cost);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1176, 0, uuid);
    ctx.log("XINSHOU EXCHANGE " + p.name + " id=" + id + " qty=" + qty);
  },
  // 1177 活动开关 Int2Msg{it1:签到活动 1 开, it2:兑换 1 开}
  1177: (_d, ctx, uuid) => {
    if (!ctx.player) return ackCode(ctx, 1177, -1, uuid);
    ctx.send(1177, xsOpenPayload(), 0, uuid);
  },
  // 1178 翻牌面板 ZhuanPanInfo（35 位 + 大奖；本轮已翻的牌回 pos -> 奖励 id）
  1178: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1178, -1, uuid);
    ctx.send(1178, xsPrizePayload(p), 0, uuid);
  },
  // 1179 大奖列表 IntStrMsgList（XinShouBigPrizeData 10 档 + 累计翻牌进度）
  1179: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1179, -1, uuid);
    ctx.send(1179, xsBigPrizePayload(p), 0, uuid);
  },
  // 1180 选大奖 {str:大奖 id} -> IdMsg{str}（回选中的大奖 id）
  1180: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1180, -1, uuid);
    const id = String(d?.str ?? '');
    const r = xsChooseBigPrize(p, id);
    if (r.ok) world.save();
    ctx.send(1180, { str: r.ok ? id : '' }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU BIG PRIZE " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  // 1181 重置一轮（35 位翻完 / 换大奖后）-> IntMsg{it:新一轮轮次}
  1181: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1181, -1, uuid);
    const r = xsResetRound(p);
    world.save();
    ctx.send(1181, { it: r.lun }, 0, uuid);
    ctx.log("XINSHOU RESET ROUND " + p.name + " lun=" + r.lun);
  },
  // 1182 翻一张牌 {it:pos} -> IdMsg{str:XinShouPrizeData.id}（'18' = 大奖格）
  1182: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1182, -1, uuid);
    const pos = Number(d?.it) || 0;
    if (pos <= 0) return ctx.send(1182, null, -1, uuid);
    const r = xsFlip(p, pos);
    if (!r.ok) return ctx.send(1182, null, -1, uuid);
    if (!r.already) {
      const cost = xsFlipCost();
      if (!consumeItems(p, [cost])) {
        // 没有票就不该翻：把刚记下的牌面回滚
        const st = p.xinshou ?? {};
        if (st.flipped) delete st.flipped[String(pos)];
        world.save();
        ctx.send(1182, null, -1, uuid);
        ctx.log("XINSHOU FLIP REJECT " + p.name + " pos=" + pos + " cost=" + cost.tempId);
        return;
      }
      grantSignItems(ctx, p, { items: r.items });
      if (r.items.length) ctx.push(44, { weidu: 0, items: r.items.map(([tempId, count]) => ({ tempId, uuid: '', count })) });
      world.save();
    }
    ctx.send(1182, { str: r.awardId }, 0, uuid);
    ctx.log("XINSHOU FLIP " + p.name + " pos=" + pos + " award=" + r.awardId);
  },
  // 1183 / 1186 任务红点 Accepttask{status:2 有可领}
  1183: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1183, -1, uuid);
    ctx.send(1183, xsTaskRedPayload(1, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1184 任务 1 列表 RobotAccepttask（XinShouTask1Data）
  1184: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1184, -1, uuid);
    ctx.send(1184, xsTaskPayload(1, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1185 领任务 1 奖励 {strValue:任务 id} -> IntStrMsg{intValue:1 成功, strValue:id}
  1185: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1185, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsClaimTask(1, p, world.listByAccount(p.accountId), id);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.items });
      world.save();
    }
    ctx.send(1185, { intValue: r.ok ? 1 : 0, strValue: id }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU TASK1 CLAIM " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  1186: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1186, -1, uuid);
    ctx.send(1186, xsTaskRedPayload(2, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1187 任务 2 列表 RobotAccepttask（XinShouTask2Data）
  1187: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1187, -1, uuid);
    ctx.send(1187, xsTaskPayload(2, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1188 领任务 2 奖励
  1188: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1188, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsClaimTask(2, p, world.listByAccount(p.accountId), id);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.items });
      world.save();
    }
    ctx.send(1188, { intValue: r.ok ? 1 : 0, strValue: id }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU TASK2 CLAIM " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },

  // 第 146 轮：训练营（XunlianDlg / XunlianItem / XunlianUpDlg）两号族。
  // 客户端口径（client-hot/XunlianUpDlg.ts sendActive）：组 {it: verNum} 发 581（等级页）或 582（阶级页），
  // 回调里一律读响应的 it1 写回 xunliandata.it1 / .it2 —— 所以 582 也必须把「新阶级」放在 it1。
  // 旧表（proto/msgmap.json）581/582 的响应只有 IntMsg{it}，故按 isHot() 分支。
  // C2S_581 IntMsg{it:verNum} -> S2C_581 it1=新营地等级、it2=当前阶级（成本取 XunlianData1 下一等级行）
  424: (d, ctx, uuid) => {
    ctx.send(424, hyPanel(ctx.player, Date.now()), 0, uuid);
  },
  // 425 IdsMsg：领取日档（it=1）/ 周档（it=2）中已达标且本周期未领的档位，
  // 回包 strs 必须是 HuoYueDuData 第一列原文（客户端用 getData(HuoYueDuData, strs[i]) 查 rewards）。
  425: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const r = hyClaim(p, d?.it, Date.now());
    if (!r.ok) return ctx.send(20, { errorNum: -1, param: ['参数错误'] }, -1, 0);
    // 第 222 轮：无可领档位时绝不能回 {strs: []}——空 repeated 在 proto3 下编码 0 字节，frame 的 len 写 0，
    // 客户端 SocketManager 见 len=0 就把 body 置 null，而 MeiRiRenWuDlg.getPanelReward 在 code=0 时才读
    // e.strs.length ⇒ TypeError。这里按「无可领」回拒绝帧（客户端 0!=code 直接 return，不再崩）。
    if (r.granted.length === 0) {
      ctx.log('SPRING DAILY 425 it=' + r.type + ' nothing-claimable');
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    for (const rw of r.rewards) grantFwItem(ctx, rw.id, rw.count);
    world.save();
    ctx.send(425, { strs: r.granted }, 0, uuid);
    // r318 Stage 2a：领完必须回推 424 —— 面板的「已领」形态（档位图标/进度条）只认 424 的 dayIndex/weekIndex，
    // 而 425 回包本身不带这两个字段。422 领取日常已经是「回包 + 推 424」的同一套做法，425 此前漏了这一步：
    // 领完不重开面板就仍显示「可领」，玩家会以为没领到（真机上表现为可重复点）。
    ctx.send(424, hyPanel(p, Date.now()), 0, 0);
    ctx.log('SPRING DAILY 425 it=' + r.type + ' granted=[' + r.granted.join(',') + '] rewards=' + r.rewards.length);
    pushRedPoint(ctx);
  },
  // 第 188 轮：426 面板实化（原来的空桩 status:0/time:now/list:[] 会让面板恒按「未购买 + 全未达成」渲染）。
  // ZhanLingPanel{status,time,zlHyd,list[],period} 语义见 server/src/zhanling.ts 顶部。
  421: (d, ctx) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const def = getTask(id);
    if (!p || !def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if ((p.doneTasks ?? []).includes(id)) return ctx.send(20, { errorNum: -1, param: ['该任务已完成'] }, 0, 0);
    acceptTaskCore(ctx, p, id, 'C2S_421');
  },

  // C2S_422 IdMsg{str:taskId}：提交已完成的任务
  422: (d, ctx) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const def = getTask(id);
    // 第 290 轮（Slice 5）：每日任务（type=3，TH*）走独立台账，不占 p.tasks 列表 ——
    //   客户端 MeiRiRenWuDlg 的 btnLingQu 发的就是 C2S_422{str:'THxxx'}（源码逐字：
    //   bindNodeClick(w,()=>{h.sendMsg(_.C2S_422,{str:i.config.id})})），而它们从不在 p.tasks 里。
    //   领取只发活跃度（finishResultPars），不 grantReward；领完置 status=3 让客户端显示「已完成」。
    if (p) {
      const dres = dailyClaim(p, id, Date.now());
      if (dres.reason !== 'not-daily') {
        if (!dres.ok) {
          ctx.send(20, { errorNum: -1, param: [] }, 0, 0);
          ctx.log('DAILY CLAIM REJECT ' + id + ' ' + dres.reason);
          return;
        }
        const now = Date.now();
        const hyd = hyAddHyd(p, dres.hyd, now);
        world.save();
        ctx.send(422, { id, strs: [] }, 0, 0);
        // 客户端 btnLingQu 用的是 sendMsg（无回调），不会自己再拉 424；这里主动补一帧面板，
        // 让「已完成」状态、活跃度条、可领红点当帧刷新。
        ctx.send(424, hyPanel(p, now), 0, 0);
        ctx.log('DAILY CLAIM ' + id + ' hyd+' + dres.hyd + ' => day=' + hyd.day + ' week=' + hyd.week);
        pushRedPoint(ctx);
        return;
      }
    }
    if (!p || !def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const t = (p.tasks ?? []).find((x) => x.id === id);
    if (!t) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    // 第 288 轮（Slice 4）：提交必须真的「可提交」。以前无条件放行 —— 客户端一个过期包、
    //   或者 423 还没到就点了提交按钮，服务端照样发奖，等于跳过整条任务进度。
    //   现在按服务端状态机拒绝，并回 S2C_20 让客户端弹提示（客户端 submitTaskCallBack 只认 code==0）。
    const gsub = goalOf(def);
    const subCount = Array.isArray(t.count) ? Number(t.count[0] ?? 0) : 0;
    if (t.status !== TASK_COMPLETE) {
      ctx.send(20, { errorNum: -1, param: ['任务尚未完成'] }, 0, 0);
      ctx.log('TASK SUBMIT REJECT ' + id + ' status=' + t.status + ' count=' + subCount + '/' + gsub.need + ' kind=' + gsub.kind);
      return;
    }
    // 第 288 轮：F_SubmitItem（交物品，69 行）在提交时真的扣道具。
    //   finishConditionPars 形如 `I0050001,3`（tempId,count），goalOf 已解析成 state:'item'/arg/need。
    //   扣完要推 S2C_10 增量：剩余堆走 uptList（curr==tar），扣空的格走 delList，否则客户端数量停在旧值。
    if (gsub.kind === 'state' && gsub.state === 'item') {
      const tempId = String(gsub.arg ?? '');
      const needN = Math.max(1, Number(gsub.need) || 1);
      const snap = (p.items ?? []).filter((it) => it.tempId === tempId)
        .map((it) => ({ uuid: String(it.uuid ?? ''), count: Number(it.count ?? 0), bag: Number(it.bag ?? 0), slot: Number(it.slot ?? 0) }));
      if (!consumeItems(p, [{ tempId, count: needN }])) {
        ctx.send(20, { errorNum: -1, param: ['道具不足'] }, 0, 0);
        ctx.log('TASK SUBMIT REJECT ' + id + ' items ' + tempId + ' need=' + needN + ' have=' + countItem(p, tempId));
        return;
      }
      const left = new Map((p.items ?? []).filter((it) => it.tempId === tempId).map((it) => [String(it.uuid ?? ''), Number(it.count ?? 0)]));
      const delList: Record<string, unknown>[] = [];
      const uptList: Record<string, unknown>[] = [];
      for (const s of snap) {
        const c = left.get(s.uuid);
        if (c == null || c <= 0) delList.push({ tempId, uuid: s.uuid, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
        else if (c !== s.count) uptList.push({ tempId, uuid: s.uuid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot, isBind: 1, isLock: 0 });
      }
      if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
      ctx.log('TASK SUBMIT CONSUME ' + id + ' ' + tempId + ' x' + needN + ' del=' + delList.length + ' upt=' + uptList.length);
    }
    t.status = TASK_PASSED;
    p.tasks = p.tasks!.filter((x) => x.id !== id);
    if (!(p.doneTasks ?? []).includes(id)) p.doneTasks = [...(p.doneTasks ?? []), id];
    // 第 172 轮：完成任务给每日 / 每周活跃度（425 的数据来源之一，封顶见 springdaily.ts）
    hyAddTask(p, Date.now());
    // 第 188 轮：同一任务也给战令活跃度（426 zlHyd 的来源）
    zhanLingAddPoints(p, Date.now());
    grantReward(ctx, def);
    world.save();
    ctx.log(`TASK SUBMIT ${id} ${def.name}`);
    ctx.send(422, { id, strs: [] }, 0, 0);
    // 下一环直接变可接
    const next = def.nextTask;
    if (next && getTask(next)) {
      if (!(p.acceptable ?? []).includes(next) && !(p.doneTasks ?? []).includes(next)) {
        p.acceptable = [...(p.acceptable ?? []), next];
      }
      world.save();
      ctx.send(428, { str: next }, 0, 0);
      // 第 288 轮（Slice 4）：主线链自动续接 —— 官服玩家提交完任务后，下一环直接出现在「进行中」，
      //   而不是停在「可接任务」等玩家去点 NPC（抓包里 C2S_421 恒 0 帧）。
      autoAcceptMainlineTasks(ctx, p);
    }
  },






  // C2S_214 IdMsg{str:mapId}：副本「退出」（无配对响应，靠服务端推 S2C_201 换图）
  1391: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1391, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1391, -1, uuid);
    const r = b4PlotBattleEnter(d);
    if (!r.ok) return ackCode(ctx, 1391, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ackCode(ctx, 1391, 0, uuid);
    // 第 283 轮：剧情进场必须真的把玩家切进 jq1001，否则客户端停在自己的 stage2 覆盖层上——
    //   实测症状＝HUD 已出（MainUI 起）但背景是剧情模糊底图、地图永不渲染、摇杆也没有任何 C2S_14。
    //   客户端 PlotMainUI.showSecondStage() 拿到 code=0 后只做「isBattle=true + 播 10005 对白」，
    //   切图是**服务端责任**：后续 skipBtn2 发 C2S_319(Xs_Bs000001) → startAutoMoveToMap('jq1001',…)，
    //   _doAutoMove 只有在 curMapId 已是 jq1001 才会走「同图寻路」，否则去 searchCrossMapPath(m1001→jq1001)
    //   必然为空 ⇒ 只弹一句 SCRIPTFANYI000453 然后静默卡死。
    const toMap = String(d?.str ?? '') || PLOT_MAP;
    if (getMap(toMap) && String(p.mapId ?? '') !== toMap) enterMapAt(ctx, toMap, NaN, NaN, 0);
    ctx.log('B4 1391 plot enter str=' + toMap + ' map=' + String(p.mapId ?? ''));
  },
  // ---- 第 260 轮：主线剧情战斗收尾（1393 plotOver / 1394 切换自动战斗） ----
  // 客户端 plotOver(): sendMsgCallBack(C2S_1393, null, cb => { Msg.lookPlot=2; closeDlg('PlotMainUI'); showDlg('MainUI'); ... })
  // 回调只在 code==0 时执行；msgmap 里 1393/1394 连 resp 类型都没有 ⇒ 只能发 code=0 的空载荷帧（ctx.ack）。
  1393: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1393, -1, uuid);
    // 记成「已看完」⇒ 之后登录 S2C_3.lookPlot=2，客户端不再进 PlotMainUI。
    p.plotDone = 2;
    // 第 282 轮：剧情收尾必须把玩家送回出生图。客户端 plotOver() 只做
    //   Msg.lookPlot=2; INIT_MANAGER; closeDlg('PlotMainUI'); showDlg('MainUI')，**不发切图**，
    //   而剧情 BOSS 图 jq1001 没有地图瓦片（resId 5006 官方资源里就是空的），留在原地就是一块黑图。
    //   出生图取 LoginMap 的官方落点（m1001 = 新手森林），坐标走 MapConfig.inPoints。
    const from = String(p.mapId ?? '');
    if (from === PLOT_MAP) {
      ctx.hp = Math.max(1, Number(ctx.maxHp ?? 100));
      p.hp = ctx.hp;
      ctx.dead = false;
      if (p) p.lastHurtAt = 0;
    }
    ackCode(ctx, 1393, 0, uuid);
    if (from === PLOT_MAP) {
      const home = PLOT_HOME_MAP;
      enterMapAt(ctx, home, NaN, NaN, 0);
      ctx.log('PLOT 1393 return home ' + home + ' hp=' + ctx.hp);
    }
    ctx.log('PLOT 1393 over lv=' + p.lv + ' map=' + String(p.mapId ?? ''));
  },
  1884: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1884, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1884, -1, uuid);
    const r = b4TanBaoDraw(d, p.tanbao, { player: { items: p.items, money: p.money, gold: p.gold } });
    if (!r.ok) return ackCode(ctx, 1884, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1884, r.payload, 0, uuid);
    // 1885 十连寻宝结果面板：客户端 HalfYearXunBaoDlg.showTenReward(e) 读 e.items 弹 LabourDayShowRewardView，
    // 只在十连时补一帧 TanBaoInfo（与 1884 同一份真实抽取结果，不重复发奖）。
    if (r.flags?.ten) ctx.send(1885, r.payload, 0, uuid);
    ctx.log('B4 1884 tanbao draws=' + String(d?.it ?? 1) + ' sum=' + (p.tanbao ? p.tanbao.sumCount : 0));
  },
  // ---- 第208轮：1888 半周年任务领取（HalfYearTaskData 54 行真配置；hytClaim 校验 id/type/进度/重复） ----
  1888: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1888, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1888, -1, uuid);
    const id = String(d?.strValue ?? '');
    const type = Number(d?.intValue ?? 0);
    const r = hytClaim(p, id, type);
    if (!r.ok) {
      ctx.log('HYT 1888 reject id=' + (id || '-') + ' type=' + String(type) + ' reason=' + r.reason);
      return ackCode(ctx, 1888, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of r.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(1888, r.panel, 0, uuid);
    if (r.row) ctx.push(1889, r.row, 0, 0);
    ctx.log('HYT 1888 claim id=' + r.id + ' type=' + type + ' grants=' + granted + '/' + r.awards.length);
  },
  // ---- 第 189 轮 Batch-B6：跨服握手 / 充值下单确认 / 春节大奖 / 微信支付宝平台（8 号）----
  // 41 与 825 两表都没有 resp 类型，只能 ack；474/476/739/775/821/822 有 resp，回包走字面量 ctx.send。
};

export function registerTask(deps: ServerDeps): void {
  PLOT_HOME_MAP = deps.PLOT_HOME_MAP;
  SPAWNS = deps.SPAWNS;
  acceptTaskCore = deps.acceptTaskCore;
  ackCode = deps.ackCode;
  autoAcceptMainlineTasks = deps.autoAcceptMainlineTasks;
  b4Commit = deps.b4Commit;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  enterMapAt = deps.enterMapAt;
  grantFwItem = deps.grantFwItem;
  grantReward = deps.grantReward;
  grantSignItems = deps.grantSignItems;
  pushRedPoint = deps.pushRedPoint;
  world = deps.world;
  registerHandlers(handlers, 'modules/task.ts');
}
