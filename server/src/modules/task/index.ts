// 任务模块（32 个 C2S 号）：任务列表/接取/提交/放弃、每日任务、主线自动接取、剧情推进（1391/1393）、
// 新手引导链与任务奖励发放；托管（tuoguan）侧的接取/领取入口也在这里。
//
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerTask(deps) 注入。
import { type Ctx, type Handler } from '../../core/types.ts';
import type { ItemRecord, PlayerRecord, TaskState } from '../../core/store.ts';
import { firstFreeSlot } from '../../core/bagslot.ts';
import { applyExp, applyLevelCaps, attrsOf } from '../../core/progress.ts';
import { scaleGold, scaleGoldMoney } from '../../core/rates.ts';
import { isEquipId, getEquip } from '../shared/equip/equips.ts';
import { rollEquipInstance } from '../../core/equiprandom.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { wvItemsResp } from '../shared/combat/worldview.ts';
import { taskEnvOf } from '../shared/task/taskenv.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { grantKindOf } from '../../core/grant.ts';
import { registerHandlers } from '../../core/router.ts';
import { adFinished } from '../shared/activity/actplay.ts';
import { adClaim } from '../shared/activity/adlw.ts';
import { b4PlotBattleEnter, b4TanBaoDraw } from '../shared/misc/b4misc.ts';
import { dailyClaim } from '../shared/task/dailytask.ts';
import { hySign } from '../activity/halfyear.ts';
import { yjClaim, yjSnapshot } from '../shared/recharge/yuanjing.ts';
import { rcStateOf } from '../shared/recharge/recharge.ts';
import type { B4Result } from '../../core/deps.ts';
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
import {
  hyAddHyd,
  hyAddTask,
  hyClaim,
  hyPanel,
} from '../shared/activity/springdaily.ts';
import {
  TASK_ACCEPTED,
  TASK_COMPLETE,
  TASK_PASSED,
  getTask,
  goalOf,
  stateProgressOf,
  taskCountOf,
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

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 14 个字段（register 参数类型；纯类型，零运行时）。 */
type TaskDeps = Pick<ServerDeps,
  | 'PLOT_HOME_MAP'
  | 'SPAWNS'
  | 'ackCode'
  | 'b4Commit'
  | 'consumeItems'
  | 'countItem'
  | 'enterMapAt'
  | 'equipLvOf'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'pushAttrs'
  | 'pushBag0'
  | 'pushRedPoint'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let PLOT_HOME_MAP = null as unknown as TaskDeps['PLOT_HOME_MAP'];
let SPAWNS = null as unknown as TaskDeps['SPAWNS'];
let ackCode = null as unknown as TaskDeps['ackCode'];
let b4Commit = null as unknown as TaskDeps['b4Commit'];
let consumeItems = null as unknown as TaskDeps['consumeItems'];
let countItem = null as unknown as TaskDeps['countItem'];
let enterMapAt = null as unknown as TaskDeps['enterMapAt'];
let equipLvOf = null as unknown as TaskDeps['equipLvOf'];
let grantFwItem = null as unknown as TaskDeps['grantFwItem'];
let grantSignItems = null as unknown as TaskDeps['grantSignItems'];
let pushAttrs = null as unknown as TaskDeps['pushAttrs'];
let pushBag0 = null as unknown as TaskDeps['pushBag0'];
let pushRedPoint = null as unknown as TaskDeps['pushRedPoint'];
let world = null as unknown as TaskDeps['world'];

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

function grantReward(ctx: Ctx, def: ReturnType<typeof getTask>) {
  const p = ctx.player;
  if (!p || !def) return;
  // 第 189 轮：真正入库的行收进 S2C_32 奖励面板（10010/10011/10002/10003 是伪 tempId，不进面板）。
  const granted: Array<{ tempId: string; count: number }> = [];
  // 第 288 轮（Slice 4）：任务奖励里的经验/货币以前只改存档不推帧、更不走 applyExp
  //   ⇒ 交完「剿灭鼠人」经验条不动、10010 经验堆在 p.exp 里永远不升级（客户端只认 net_lv/net_exp/net_maxExp）。
  //   这里改成和击杀经验同一条通道：先记账，函数结尾统一 applyExp + pushAttrs（顺带补 10001/10002/10003/10004 镜像键）。
  let rewardExp = 0;
  let walletDirty = false;
  const kinds = (def.finishResult || '').split(';');
  const pars = (def.finishResultPars || '').split(';');
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i].trim();
    const par = (pars[i] ?? '').trim();
    if (!kind || !par) continue;
    const cols = par.split(',');
    if (kind === 'addItem' || kind === 'addItem_Vocation' || kind === 'addVocationItem') {
      let tempId = cols[0];
      if (kind !== 'addItem') {
        const arr = tempId.split(kind === 'addItem_Vocation' ? '&' : '#');
        tempId = arr[(p.vocation || 1) - 1] ?? arr[0];
      }
      const count = Number(cols[1] || 1) || 1;
      if (isEquipId(tempId)) {
        // 装备进「装备包」（维度 4），带 mainAttr/specificAttr/appAttr 让客户端能算属性。
        // r358 Batch 15C：random=1 的装备（全部新兵/任务装，EquipData.mainAttr 为空）以前只发空 mainAttr，
        //   isRandomAttr 却是 1 ⇒ 客户端显示「随机装备」但没有任何词条、穿上也不涨属性；
        //   而掉落路径（core/drops.ts）早就用 rollEquipInstance 掷真值（官服 lv9 实例 29~51 战力标定）。
        //   这里改成与掉落同一个掷点器（等级取玩家等级，与掉落取怪等级同口径）。
        const bag = 4;
        const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
        const slot = firstFreeSlot(p.items, bag);
        const info = getEquip(tempId);
        const rolled = info?.random === 1 ? rollEquipInstance(tempId, p.lv, uuid) : null;
        const rec: ItemRecord = {
          uuid, tempId, count, bag, slot,
          ...(rolled ? { itemLv: rolled.itemLv, random: rolled.random } : {}),
        };
        p.items.push(rec);
        ctx.send(10, {
          addList: [{
            tempId, uuid, count, createTime: String(Date.now()),
            currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot,
            isBind: 1, isLock: 0,
            itemLv: rolled?.itemLv ?? info?.needLv ?? 1,
            zhanli: rolled?.random.zhanli ?? info?.zhanli ?? 0,
            isRandomAttr: info?.random ? 1 : 0,
            mainAttr: rolled?.random.mainAttr ?? info?.mainAttr ?? [],
            specificAttr: rolled?.random.specificAttr ?? info?.specificAttr ?? [],
            appAttr: rolled?.random.appAttr ?? info?.appAttr ?? [],
          }],
          delList: [], uptList: [], operate: 1,
        }, 0, 0);
        granted.push({ tempId, count });
        ctx.log(`GRANT EQUIP ${tempId} ${info?.name ?? '?'} -> bag4#${slot} random=${rolled ? (rolled.random.mainAttr.length + rolled.random.specificAttr.length + rolled.random.appAttr.length) + ' attrs lv' + rolled.itemLv : 'no'}`);
      } else {
        switch (grantKindOf(tempId)) {
          case 'exp':
            rewardExp += count; // 经验：函数结尾统一 applyExp
            break;
          case 'money':
            p.money += scaleGoldMoney(count);
            walletDirty = true;
            break;
          case 'gold':
            p.gold += scaleGold(count);
            walletDirty = true;
            break;
          case 'huan':
          case 'rep':
          case 'contrib':
          case 'wallet':
            grantFwItem(ctx, tempId, count);
            break;
          case 'item':
            if (grantFwItem(ctx, tempId, count)) granted.push({ tempId, count });
            break;
          default:
            ctx.log('GRANT DROP ' + (p.name ?? '-') + ' item=' + tempId + ' n=' + count);
            break;
        }
      }
    } else if (kind === 'gold') {
      p.gold += scaleGold(Number(cols[0] || 0));
      walletDirty = true;
    } else if (kind === 'money' || kind === 'addBindMoney') {
      p.money += scaleGoldMoney(Number(cols[0] || 0));
      walletDirty = true;
    }
  }
  // 第 288 轮：经验走 applyExp（连续升级 + 升级回满血蓝），属性一帧推给客户端。
  if (rewardExp > 0 || walletDirty) {
    const r = applyExp(p, rewardExp);
    // r369 Batch 19E（P0，19D 根因）：任务奖励升级是**最容易走到**的升级路径（v01 三次升级全在这里：
    //   02:36 lv4 / 02:38 lv5 / 02:40 lv6），旧实现只 pushAttrs ⇒ 客户端 net_maxHp 涨到 460/486，
    //   服务端 ctx.maxHp 仍是 313 ⇒ 血量百分比恒 68%/64% < 0.8 ⇒ 自动进食条件永久为真。
    //   这里把 ctx 与存档的 hp/mp 一起同步（与击杀/副本路径同一个 helper），并落盘。
    if (r.leveled) {
      applyLevelCaps(ctx, p, r);
      world.save();
    }
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
    ctx.log('TASK REWARD ' + def.id + ' exp+' + rewardExp + ' -> lv=' + r.lv + ' exp=' + r.exp + '/' + r.maxExp + ' money=' + p.money + ' gold=' + p.gold + (r.leveled ? ' LEVELUP' : ''));
  }
  // 第 189 轮：奖励面板 S2C_32（只含真正入包/入装备包的行）。
  const panel = wvItemsResp(granted);
  if (panel.items.length) ctx.send(32, panel, 0, 0);
}
/** 接取一条任务并把状态机初值推给客户端。C2S_421 与「主线自动接取」共用同一段逻辑，
 *  避免两条入口的状态机漂移。返回 false 表示这条任务当前不可接（id 无效 / 已做过 / 已在列表）。
 *
 *  r288（Slice 4）新增的第二条调用链见 autoAcceptMainlineTasks：官服 4 份抓包里 C2S_421 是 0 帧，
 *  但玩家始终有主线任务 —— 主线是服务端接好后用 Accepttask 家族推下来，不是玩家点出来的。
 */
function acceptTaskCore(ctx: Ctx, p: PlayerRecord, id: string, why = 'C2S_421'): boolean {
  const def = getTask(id);
  if (!def) return false;
  // 已完成的任务不能再接一次（否则 doneTasks 会堆重复项，实测出现过 TM1001003 ×3）
  if ((p.doneTasks ?? []).includes(id)) return false;
  p.acceptable = (p.acceptable ?? []).filter((x) => x !== id);
  if (!p.tasks) p.tasks = [];
  // 第 288 轮：重复接取要回包。以前直接 return，客户端 addTask 回调永远等不到 → 接取按钮转圈。
  const ex = p.tasks.find((t) => t.id === id);
  if (ex) {
    ctx.send(421, { intValue: ex.status, strValue: id, strValue2: '' }, 0, 0);
    ctx.log('TASK ACCEPT dup ' + id + ' status=' + ex.status);
    return false;
  }
  const goal = goalOf(def);
  // 第 20J 轮：进度的唯一槽。客户端 addTaskById 建的是 count=[0]，官服 423 恒 {it1:0}；
  //   以前按 goal.tids.length 建数组（多 tid 任务 = 2 格），客户端 %s 把整个数组 String([0,2])
  //   渲染成「0,2/3」，玩家读成 0.2/3、3 杀完成时读成 0.3/3。
  const t: TaskState = { id, status: TASK_ACCEPTED, count: [0] };
  p.tasks.push(t);
  world.save();
  ctx.log(`TASK ACCEPT ${id} ${def.name} via=${why}`);
  // 客户端 addTask 吃 IntStr2Msg：strValue=任务 id，intValue=状态
  ctx.send(421, { intValue: t.status, strValue: id, strValue2: '' }, 0, 0);
  // 第 269 轮：接任务时按条件类型决定初值。
  //   talk  —— 无条件，接了就算可提交（单机版没有 NPC 对话链路，客户端靠 S2C_423 切可提交态）；
  //   state —— 立刻用服务端状态算一次（交物品 / 等级 / 副本通关 / 活跃度），够了直接可提交；
  //   auto  —— 条件在仓库里没有可复算数据源：兜底置可提交，但日志留 TASK READY(auto) 审计行。
  if (goal.kind === 'state') {
    const env = taskEnvOf(ctx);
    const cur = stateProgressOf(goal, env);
    t.count = [cur];
    if (goal.need > 0 && cur >= goal.need) t.status = TASK_COMPLETE;
    world.save();
    ctx.send(423, { id, status: t.status, list: [{ it1: 0, it2: cur }] }, 0, 0);
    ctx.log(`TASK READY(state) ${id} ${cur}/${goal.need} ${goal.state}=${goal.arg ?? ''}`);
  } else if (goal.kind === 'talk' || goal.kind === 'auto') {
    t.status = TASK_COMPLETE;
    t.count = [1];
    world.save();
    ctx.send(423, { id, status: TASK_COMPLETE, list: [{ it1: 0, it2: 1 }] }, 0, 0);
    ctx.log(goal.kind === 'talk'
      ? `TASK READY(talk) ${id}`
      : `TASK READY(auto) ${id} cond=${def.finishCondition} pars=${def.finishConditionPars}`);
  }
  return true;
}
/** 新手开场首环：**不**由服务端代接，保持「可接」态，等玩家自己点 NPC 接（Batch 18Q）。
 *
 *  依据（官服 001 录屏逐帧 + 三份诊断报告 /workspace/.tmp/b18n|b18o|b18p/report.md）：
 *    · 官服 t=9~17 任务条是「点击前往接取新的主线任务」= mainTask 为空、任务在 acceptable；
 *    · t=17 点西兰斯 → TaskNpcDlg 里出现「剿灭鼠人」任务行 → t=18 详情 → 点「接取任务」→ C2S_421；
 *    · 若服务端提前代接，TaskNpcDlg 的 listTask 恒空（client-hot/TaskManager.ts checkNpcTask 只遍历
 *      acceptabletasks），GuideData2 的 welcome 链 firsttask1（点任务行）/ firsttask2（点接取任务）
 *      找不到目标节点 ⇒ 整条 welcome 链在 firsttask3 之前断掉 ⇒ 退回 PlayerControl 的 setskill 旁路
 *      （该组 isCanSkip=1 无遮罩、首帧纯气泡，热点与右下「设置快捷食物」重叠）⇒ 技能引导全程失效。
 *  只豁免「还没做过任何主线的新号首环」；做完首环之后的主线链（TM1001003…）照旧自动续接，
 *  保持 r288 定下的「提交完任务下一环直接进进行中」口径。
 */
const NEWBIE_FIRST_MAINLINES = new Set(['TM1001002']);

/** 该角色是否仍处在「新手开场」阶段（一条主线都没接过/做过）。 */
function inNewbieOpening(p: PlayerRecord): boolean {
  if ((p.tasks ?? []).length > 0) return false;
  const done = p.doneTasks ?? [];
  if (done.length > 0) return false;
  return true;
}

/** 主线任务（TaskData.type=1）服务端自动接取并推 S2C_421。
 *
 *  依据：官服 4 份抓包（20261123-1902 / 20261124-s1 等）里 **C2S_421 = 0 帧**，但主线任务一直在玩家列表里，
 *  推送走的是 Accepttask 家族（respProtoMap 411/423）；客户端 TaskDlg 的「可接任务」页签只是给
 *  NPC 手动接支线用的。r288 真机实证：canAcceptTasks 有 1 条（TM1001002）、客户端 playerData 里也读到了，
 *  但「已接任务」页为空、HUD 追踪条空白 —— 因为服务端从来没替玩家接。
 *  这里在登录载荷之后、以及每次提交任务之后跑一遍，只吃 type=1 的主线；支线/重复任务仍由 C2S_421 手动接。
 *  r368 Batch 18Q：新手开场首环（NEWBIE_FIRST_MAINLINES）例外，保持可接态（见上一条注释）。
 */
function autoAcceptMainlineTasks(ctx: Ctx, p: PlayerRecord): void {
  let n = 0;
  const newbie = inNewbieOpening(p);
  for (const id of [...(p.acceptable ?? [])]) {
    const def = getTask(id);
    if (!def) continue;
    if (String(def.type) !== '1') continue;
    if (newbie && NEWBIE_FIRST_MAINLINES.has(id)) {
      ctx.log(`TASK AUTOTAKE skip-newbie-first ${id} ${def.name}（保持可接，等玩家点 NPC 接）`);
      continue;
    }
    if (acceptTaskCore(ctx, p, id, 'mainline-auto')) n++;
  }
  if (n > 0) {
    world.save();
    ctx.log(`TASK AUTOTAKE mainline n=${n} left=${(p.acceptable ?? []).join(',') || '-'}`);
  }
}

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
    // 第 20Q 轮：只有 addItem 档真的发到东西才推红点；dianJin/refHuoZhan/qianDao 只是放行闸门，
    // 每次看广告都重推 531/1889 属于噪声（顾问实测 getShowAdNum 与 495 同源）。
    if (c.ok && granted > 0) pushRedPoint(ctx);
    // 第208轮：半周年 F_Advert 台账（只有真实发奖成功才记），新可领任务补推 1889。
    if (c.ok && granted > 0) for (const rid of hytOnAdvert(p)) {
      const body = hytRow(p, rid);
      if (body) ctx.push(1889, body, 0, 0);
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
    // batch25i：HalfYearManager.yuanJingInfo 读 HalfYearGift3Data（16 档），切到 yjPanel('hy')。
    ctx.send(1327, yjSnapshot('hy', ctx.player), 0, uuid);
  },
  1887: (_d, ctx, uuid) => {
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
      if (body) ctx.push(1889, body, 0, 0);
    }
    world.save();
    ctx.send(1312, { id: r.lane, strs: r.strs }, 0, uuid);
    ctx.log("HALFYEAR SIGN " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1313 战令面板 FundInfo（HalfYearPassData 12 档；it2 免费档 / it3 付费档：0 未达 1 可领 2 已领）
  1326: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1326, -1, uuid);
    const r = yjClaim('hy', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1326 reject ' + String(r.reason) + ' id=' + r.id + ' total=' + String(rcStateOf(p.recharge).total));
      return ackCode(ctx, 1326, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1326, r.payload, 0, uuid);
    ctx.push(1327, yjSnapshot('hy', p), 0, 0);
    ctx.log('GIFT3 1326 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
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
        // 没有票就不该翻：完整回滚 xsFlip 已写入的 flipped/flips/bigCount（AC-006，防 0 券刷 flips 解锁大奖）
        const st = p.xinshou ?? {};
        if (st.flipped) delete st.flipped[String(pos)];
        st.flips = Math.max(0, Number(st.flips ?? 0) - 1);
        const bigId = String(st.bigPrize ?? '');
        if (bigId && st.bigCount && st.bigCount[bigId] != null) {
          st.bigCount[bigId] = Math.max(0, Number(st.bigCount[bigId] ?? 0) - 1);
          if (st.bigCount[bigId] === 0) delete st.bigCount[bigId];
        }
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
    const subCount = taskCountOf(t.count);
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

export function registerTask(deps: TaskDeps): void {
  PLOT_HOME_MAP = deps.PLOT_HOME_MAP;
  SPAWNS = deps.SPAWNS;
  ackCode = deps.ackCode;
  b4Commit = deps.b4Commit;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  enterMapAt = deps.enterMapAt;
  equipLvOf = deps.equipLvOf;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  pushAttrs = deps.pushAttrs;
  pushBag0 = deps.pushBag0;
  pushRedPoint = deps.pushRedPoint;
  world = deps.world;
  registerHandlers(handlers, 'modules/task.ts');
}

export { acceptTaskCore, autoAcceptMainlineTasks };
