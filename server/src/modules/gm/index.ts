// GM 模块（C2S 9 / 12 / 29 / 30 / 40 / 56 / 57 / 71 / 86 / 87 / 123 / 172 / 215 / 338 / 591 /
// 941 / 990 / 1051-1053 / 1364 / 1366 / 1368 / 1428）。
//
// 纯逻辑在 gmisc.ts（指令解析/校验/快照）、charstate.ts（属性统计）、attrstat.ts、
// mainmanager.ts / mainuihand.ts（主界面握手载荷）；本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerGm(deps) 注入。
import { type Handler } from '../../core/types.ts';
import type { ItemRecord } from '../../core/store.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { uptEntry, uptFrame } from '../../core/itemframe.ts';
import { ATT } from '../../core/attrs.ts';
import { join } from 'node:path';
import { afReset, afStateOf } from '../activity/aprilfools.ts';
import { applyExp, attrsOf } from '../../core/progress.ts';
import { attrStatPayload } from './attrstat.ts';
import { bsDuoForceUnlock, bsGrant } from '../shared/equip/baoshi.ts';
import { fgEnsureInitialForge } from '../shared/equip/forgeinitial.ts';
import { cfReset } from '../shared/recharge/careerfund.ts';
import { combatAttrsOf } from '../shared/combat/combatstat.ts';
import { pushCompanionAttrs } from '../combat_scene/index.ts';
import { csAttrStatistics, csCardAttrEntries, csCardItemList } from './charstate.ts';
import { dreamPanelPayload, qqAwardPayload, qqWanKaPayload, sanduanPayload } from './mainmanager.ts';
import { zhanliOf } from '../../core/playerview.ts';
import { fbFreeGrant } from '../shared/fuben/fbfree.ts';
import { firstFreeSlot } from '../../core/bagslot.ts';
import { gbDamage, gbFund, gbJx, gbReset } from '../guild/guildboss.ts';
import { getEquip, isEquipId } from '../shared/equip/equips.ts';
import { getItem } from '../../core/items.ts';
import { getMonster } from '../../core/monsters.ts';
import { gjCapDefaultMs, gjStart } from '../tuoguan/tuoguanstate.ts';
import { gmAllowed, gmAuctionServerIds, gmBossStatus, gmCardCollectState, gmCommandAllow, gmDeathSnapshot, gmEquipTabValid, gmFeedbackCheck, gmFeedbackTypeValid, gmGiftCodeCheck, gmKnownCommands, gmLockToggleReq, gmMoveApply, gmMoveParse, gmNameCheck, gmNameTypeValid, gmParseCommand } from '../shared/misc/gmisc.ts';
import { hgAdd } from '../shared/activity/hgact.ts';
import { hyAddTask } from '../shared/activity/springdaily.ts';
import { hytAdd, hytReset } from '../shared/task/hytask.ts';
import { MAX_STREN_LV, STREN_PARTS, STREN_TYPE_EQUIP, strenBonusSplit } from '../shared/equip/strengthen.ts';
import { mhClaimPre, mhCleanPayload, mhMotaPayload, mhPreOnePayload, mhPrePayload } from '../shared/misc/mainuihand.ts';
import { motaStateOf } from '../shared/guild/mota.ts';
import { purseOf } from '../shared/shop/shop.ts';
import { rcStateOf } from '../shared/recharge/recharge.ts';
import { SCENE_DROP_TTL_MS } from '../../core/scene.ts';
import { scReset, scSet } from '../skill_talent/skillcd.ts';
import { STAR_MAX, starCostOf, starNext } from './starup.ts';
import { swAdd, swReset } from './shengwang.ts';
import { talentPointsTotal } from '../skill_talent/talent.ts';
import { tanReset, tanSetSum } from '../shared/activity/tantan.ts';
import { xbAction } from './xbtrain.ts';
import { yjReset } from '../shared/recharge/yuanjing.ts';
import { zgOnKill, zgOnSignin, zgReset } from '../shared/activity/zgzl.ts';
import { zqReset, zqtHydTick, zqtOnKill, zqtReset } from '../shared/activity/zhanqian.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 16 个字段（register 参数类型；纯类型，零运行时）。 */
type GmDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'armGuaJiStop'
  | 'bagItemInfoOf'
  | 'consumeItems'
  | 'countItem'
  | 'equipLvOf'
  | 'grantFwItem'
  | 'motaTickNotice'
  | 'pushAttrs'
  | 'pushBag0'
  | 'pushGoldAll'
  | 'pushItemStock'
  | 'pushMoneyAll'
  | 'revivePlayer'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此保持逐字不变。 */
let ackCode = null as unknown as GmDeps['ackCode'];
let addItemToBag = null as unknown as GmDeps['addItemToBag'];
let armGuaJiStop = null as unknown as GmDeps['armGuaJiStop'];
let bagItemInfoOf = null as unknown as GmDeps['bagItemInfoOf'];
let consumeItems = null as unknown as GmDeps['consumeItems'];
let countItem = null as unknown as GmDeps['countItem'];
let equipLvOf = null as unknown as GmDeps['equipLvOf'];
let grantFwItem = null as unknown as GmDeps['grantFwItem'];
let motaTickNotice = null as unknown as GmDeps['motaTickNotice'];
let pushAttrs = null as unknown as GmDeps['pushAttrs'];
let pushBag0 = null as unknown as GmDeps['pushBag0'];
let pushGoldAll = null as unknown as GmDeps['pushGoldAll'];
let pushItemStock = null as unknown as GmDeps['pushItemStock'];
let pushMoneyAll = null as unknown as GmDeps['pushMoneyAll'];
let revivePlayer = null as unknown as GmDeps['revivePlayer'];
let world = null as unknown as GmDeps['world'];

const handlers: Record<number, Handler> = {
  9: (d, ctx, uuid) => {
    // 第 19Z 轮：GM 指令的「应答帧」是 ack(9)。它必须**先于**本条指令触发的属性/背包推送发出，
    // 否则带 uuid 的 S2C_15 先到会抢走 9 的回调（客户端回调表按 uuid 单次消费、不校验 msgId）。
    // GmDlg 只上行不读回执，提前 ack 无行为差异；失败/拒绝路径同样先 ack 再记日志。
    ctx.ack(9, uuid);
    // 客户端 GmDlg 只上行、不读回执 ⇒ 恒 ack。
    // 第 190 轮：私服给朋友玩，充值链路不可用，改成 GM 指令发货币；只实现「发放」这一小撮，
    // 其余命令仍按原样只记日志（没有 GM 权限模型，不做危险操作）。
    const cmd = gmParseCommand(d?.str);
    const p = ctx.player;
    const known = gmKnownCommands().includes(cmd.cmd) ? 1 : 0;
    // 第 190 轮：发令口只对内网/本机开放（用户口径）。非内网连接一律只记日志、不执行、不回错帧
    //（GmDlg 只上行不读回执，回 -1 也没有意义）。act=deny#<peer> 便于事后审计。
    // v0.1 D2：ALLOW_GM=0 关网段放行；GM_ACCS 命中的 accId 例外放行（Docker NAT 后仍可自测）。
    const local = gmAllowed(ctx.peer, ctx.accountId);
    let act = local ? 'log' : 'deny#' + (ctx.peer || '-');
    if (p && local) {
      const n = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1] ?? cmd.args[0]) || 0)));
      if (cmd.cmd === 'addItem' || cmd.cmd === 'giveItem') {
        // addItem,<tempId>,<count>：10002=钻石、10004=绑钻、I*/装备=进背包（与 grantFwItem 同口径）
        const tempId = String(cmd.args[0] ?? '').trim();
        const cnt = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        // 第 232 轮：代金券 99999 / 源晶 11003 是 ItemData 里真实存在的数字道具，但 grantFwItem
        // 把「纯数字且非 10002/10004/10201/10202」一律当非法 id 丢弃，导致充值族（476）没有前置造数
        // 通道、真机验收卡死。这里只放宽 GM 发放口：凡 ItemData 里确有其行的数字 id 走 0 号包
        //（与 I 前缀同一条 pushBag0 路径），unknown 数字 id 仍然拒绝；生产奖励路径不变。
        let okItem = grantFwItem(ctx, tempId, cnt);
        if (!okItem && /^[0-9]+$/.test(tempId) && getItem(tempId)) {
          pushBag0(ctx, tempId, cnt);
          okItem = true;
        }
        act = okItem ? `give ${tempId}x${cnt}` : `fail ${tempId}x${cnt}`;
      } else if (cmd.cmd === 'addDiamond' || cmd.cmd === 'giveDiamond') {
        // 快捷别名：addDiamond,<count> → 钻石（money, key 10002）
        act = n > 0 && grantFwItem(ctx, '10002', n) ? `diamond+${n}` : 'fail diamond';
      } else if (cmd.cmd === 'addGold' || cmd.cmd === 'giveGold') {
        // 快捷别名：addGold,<count> → 绑钻（gold, key 10004）
        act = n > 0 && grantFwItem(ctx, '10004', n) ? `gold+${n}` : 'fail gold';
      } else if (cmd.cmd === 'adReset') {
        // 清空广告白送台账（重测用）
        p.adWelfare = { used: {}, total: 0, at: Date.now() };
        world.save();
        act = 'ad-reset';
      } else if (cmd.cmd === 'fbFree') {
        // fbFree,<mapId>,<n>：给当日副本免费次数加 n（仅内网；用于 315 联调）
        const mapId = String(cmd.args[0] ?? '').trim();
        const cnt = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        const g = fbFreeGrant(p, mapId, cnt);
        if (g.ok) {
          world.save();
          ctx.push(315, { key: mapId, value: g.left }, 0, 0);
          act = `fbFree ${mapId}+${cnt} left=${g.left}`;
        } else {
          act = `fail fbFree ${mapId} ${g.reason ?? 'unknown'}`;
        }
      } else if (cmd.cmd === 'swAdd') {
        // swAdd,<type>,<n>：给某个声望类型加 n 点（仅内网；用于 225 联调）。
        // 回包只推被改的那一行属性 + 等级，避免把 12 行全刷一遍。
        const type = Number(cmd.args[0]);
        const n = Math.max(0, Math.min(1_000_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        const sw = swAdd(p, type, n);
        if (sw.ok) {
          world.save();
          pushAttrs(ctx, p.id, [{ key: Number(sw.type), value: String(sw.points) }], 0);
          ctx.push(225, { it1: sw.type, it2: sw.level }, 0, 0);
          act = `swAdd ${sw.type}+${n} points=${sw.points} lv=${sw.level}`;
        } else {
          act = `fail swAdd ${cmd.args[0] ?? '-'} ${sw.reason ?? 'unknown'}`;
        }
      } else if (cmd.cmd === 'swReset') {
        // swReset：清空声望点数（重测用）。客户端要等下次登录或收到 225 才看到回到 lv1。
        act = swReset(p) ? 'sw-reset' : 'fail sw-reset';
        if (act === 'sw-reset') world.save();
      } else if (cmd.cmd === 'cdReset') {
        // cdReset：清空技能 CD 台账（重测用）。登录 S2C_193 的 cdTime 随之为 0。
        const cleared = scReset(p);
        world.save();
        act = 'cd-reset ' + cleared;
      } else if (cmd.cmd === 'cdSet') {
        // cdSet,<技能id>,<毫秒>：把剩余 CD 设成指定值（重测用）。技能 id 走 scRealId 规则。
        const set = scSet(p, cmd.args[0] ?? '10004', 1, Number(cmd.args[1] ?? 0));
        if (set) {
          world.save();
          act = 'cd-set ' + set.realId + ' left=' + Math.max(0, set.until - Date.now());
        } else {
          act = 'fail cd-set ' + (cmd.args.join('|') || '-');
        }
      } else if (cmd.cmd === 'zgzlSignin') {
        // zgzlSignin：模拟一次签到领取，把当日 F_EverydaySignin 置 1（仅内网，用于 2061–2064 联调）。
        act = zgOnSignin(p) ? 'zgzl-signin' : 'zgzl-signin already';
        if (act === 'zgzl-signin') world.save();
      } else if (cmd.cmd === 'zgzlKill') {
        // zgzlKill,<tid>,<n>：给当日击杀台账加 n 次（仅内网；F_KillMonsterByTid 用）。
        const tid = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const total = zgOnKill(p, tid, n);
        if (total > 0) {
          world.save();
          act = 'zgzl-kill ' + tid + ' day=' + total;
        } else {
          act = 'fail zgzl-kill ' + (tid || '-');
        }
      } else if (cmd.cmd === 'zgzlHyd') {
        // zgzlHyd,<n>：给当日活跃度加 n（仅内网；F_HydCount 用 hyStateOf(p).day）。
        const n = Math.max(0, Math.min(100, Math.trunc(Number(cmd.args[0]) || 0)));
        const hy = hyAddTask(p, Date.now(), n);
        world.save();
        act = 'zgzl-hyd day=' + hy.day;
      } else if (cmd.cmd === 'zgzlReset') {
        // zgzlReset：清空追赶助力台账（重测用）。
        act = zgReset(p) ? 'zgzl-reset' : 'fail zgzl-reset';
        if (act === 'zgzl-reset') world.save();
      } else if (cmd.cmd === 'gbFund') {
        // gbFund,<n>：给帮派资金加 n（联调帮派 Boss 召唤/宝箱扣费，正式玩法不经过这里）。
        const v = gbFund(p, cmd.args[0]);
        if (v >= 0) { world.save(); act = 'gb-fund money=' + v; }
        else act = 'fail gb-fund no-guild';
      } else if (cmd.cmd === 'gbDamage') {
        // gbDamage,<mapId>,<n>：直接给某帮派 Boss 记 n 点伤害（不召唤也能记，冲 needDamage 用）。
        const d = gbDamage(p, cmd.args[0], cmd.args[1]);
        if (d >= 0) { world.save(); act = 'gb-damage ' + String(cmd.args[0] ?? '-') + '=' + d; }
        else act = 'fail gb-damage';
      } else if (cmd.cmd === 'gbJx') {
        // gbJx,<n>：把本周捐献次数置成 n（274/233 的 weekJXNum 来源），273 门槛验收用。
        const n = gbJx(p, cmd.args[0]);
        if (n >= 0) { world.save(); act = 'gb-jx ' + n; }
        else act = 'fail gb-jx no-guild';
      } else if (cmd.cmd === 'plotDone') {
        // plotDone：把主线剧情标成已看完（登录 S2C_3.lookPlot=2，重测 PlotMainUI 前先打 plotReset）。
        p.plotDone = 2;
        world.save();
        act = 'plot-done ' + p.id;
      } else if (cmd.cmd === 'plotReset') {
        // plotReset：把主线剧情标成未看 + 清本连接的血线台账（重测 1395/1392/1393 用）。
        p.plotDone = 0;
        delete ctx.plotRate;
        world.save();
        act = 'plot-reset ' + p.id;
      } else if (cmd.cmd === 'hp') {
        // hp,<n>：把当前血量置成 n（重测 TBC 阵亡面板 1501/1791 用：hp,1 后让怪一击打死）。
        // 只动本连接的血量快照（ctx.hp 是战斗真源），并推 11 让客户端血条同步。
        const n0 = Math.max(0, Math.min(999999999, Math.trunc(Number(cmd.args[0]) || 0)));
        ctx.hp = n0;
        p.hp = n0;
        ctx.send(11, { id: p.id, attrs: [{ key: ATT.currHp, value: String(n0) }] }, 0, 0);
        act = 'hp ' + n0;
      } else if (cmd.cmd === 'companionHp') {
        // companionHp,<伙伴名或id>,<hp>：batch46D1 隔离探针造一个受伤伙伴，验证治疗后 HP 真实变化 + S2C_11。
        const who = String(cmd.args[0] ?? '').trim();
        const cp = (ctx.companions ?? []).find((x) => x.id === who || x.def?.name === who);
        if (cp) {
          const maxHp = Number(cp.maxHp) || 0;
          const n0 = Math.max(0, Math.min(maxHp > 0 ? maxHp : 999999999, Math.trunc(Number(cmd.args[1]) || 0)));
          const before = Number(cp.hp);
          if (n0 !== before) {
            cp.hp = n0;
            pushCompanionAttrs(ctx, ctx, cp, ['hp', 'mp']);
          }
          act = `companionHp ${cp.def?.name ?? cp.id} ${before}->${n0}`;
        } else act = 'fail companionHp ' + (who || '-');
      } else if (cmd.cmd === 'tp') {
        // tp,<x>,<y>：把服务端的玩家坐标挪过去（重测阵亡/进场类链路用，配合 hp 让最近的怪一击打死）。
        // 只改本连接的服务端坐标（ctx.px/py 是怪物 AI 的判断真源）；客户端自身位置由后续进图帧纠正。
        const tx0 = Math.trunc(Number(cmd.args[0]) || 0);
        const ty0 = Math.trunc(Number(cmd.args[1]) || 0);
        ctx.px = tx0;
        ctx.py = ty0;
        act = 'tp ' + tx0 + ',' + ty0;
      } else if (cmd.cmd === 'setstren') {
        // setstren,<weidu>,<buwei>,<lv>（r322 Stage 1 新增）：直接置某部位强化等级。
        // 用途：门禁要把某部位顶到 MAX_STREN_LV-2 验证「满级拦截」，也方便真机把面板推到指定阶；
        // 只写 p.strengLvs 一个键 + 回推属性，不动钱/材料（那是被测链路自己该扣的）。
        const wd = Math.max(0, Math.trunc(Number(cmd.args[0]) || 0));
        const bw = Math.max(0, Math.min(STREN_PARTS - 1, Math.trunc(Number(cmd.args[1]) || 0)));
        const lv = Math.max(0, Math.min(MAX_STREN_LV, Math.trunc(Number(cmd.args[2]) || 0)));
        p.strengLvs = p.strengLvs ?? {};
        p.strengLvs[`${wd}:${bw}`] = lv;
        world.save();
        pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
          money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
          stren: strenBonusSplit(p.strengLvs, [STREN_TYPE_EQUIP]),
        }), 0);
        act = `setstren ${wd}:${bw} = ${lv}`;
      } else if (cmd.cmd === 'addtalent') {
        // addtalent,<n>（r322 Stage 2 新增）：追加天赋点。默认曲线是「等级 × 1（inferred）」，
        // 这个 GM 只动 p.talentExtra（总点数 = 等级 × 1 + extra），不碰已加点数，
        // 用来验证「点数够就能加、加到上限 / needPoint 门槛会拒」。
        const n0 = Math.max(0, Math.min(999, Math.trunc(Number(cmd.args[0]) || 0)));
        p.talentExtra = Math.max(0, Math.trunc(Number(p.talentExtra) || 0)) + n0;
        world.save();
        pushAttrs(ctx, p.id, [{ key: 20013, value: String(talentPointsTotal(p)) }]);
        act = `addtalent +${n0} total=${talentPointsTotal(p)}`;
      } else if (cmd.cmd === 'setlv') {
        // setlv,<n>（r292 新增，GM_WRITE 白名单外补登记）：把等级直接置成 n（官服回放对拍用——
        // 官服样本是 lv16/17，镜像角色 lv110 一刀秒怪 ⇒ 111 targetId 永远打在 dead 怪上，
        // 与官服「数刀杀一只」节奏完全对不上）。只动 p.lv 与经验归零，血量按新等级重算。
        const n0 = Math.max(1, Math.min(300, Math.trunc(Number(cmd.args[0]) || 0)));
        p.lv = n0;
        p.exp = 0;
        // r363 Batch 18D：上限必须走 maxHpOf（含装备 hpVal），且 net_maxHp(18) 必须一起推 ——
        // 旧实现只推 lv/currHp，客户端血条上限停在旧等级（升级看起来「上限没涨」）。
        const r0 = applyExp(p, 0);
        ctx.maxHp = r0.maxHp;
        ctx.hp = r0.maxHp;
        p.hp = r0.maxHp;
        ctx.maxMp = r0.maxMp;
        ctx.mp = r0.maxMp;
        p.mp = r0.maxMp;
        pushAttrs(ctx, p.id, attrsOf({ ...r0, leveled: true }, { money: p.money, gold: p.gold }));
        world.save();
        act = 'setlv ' + n0;
      } else if (cmd.cmd === 'tanSum') {
        // tanSum,<n>：把弹珠累计抽取次数置成 n（1853 累计档门槛 60/120/180/240/300 验收用）。
        const n = tanSetSum(p, cmd.args[0]);
        world.save();
        act = 'tantan-sum ' + n;
      } else if (cmd.cmd === 'tanReset') {
        // tanReset：清空弹珠台账（累计次数/免费次数/已领累计档/最近抽中）。
        tanReset(p);
        world.save();
        act = 'tantan-reset ' + p.id;
      } else if (cmd.cmd === 'yjReset') {
        // yjReset：清空两族源晶累充礼包台账（1446/1447、1864/1865 验收与复位用）。
        act = 'gift3-reset n=' + yjReset(p);
        world.save();
      } else if (cmd.cmd === 'yjTotal') {
        // yjTotal：只读回显当前累计充值元数（充值台账 RcState.total 是礼包条件的唯一真源，排障用）。
        act = 'gift3-total ' + String(rcStateOf(p.recharge).total);
      } else if (cmd.cmd === 'gbReset') {
        // gbReset：清空本公会全部帮派 Boss 台账（重测 271–274 用）。
        const n = gbReset(p);
        if (n >= 0) { world.save(); act = 'gb-reset ' + n; }
        else act = 'fail gb-reset no-guild';
      } else if (cmd.cmd === 'zqReset') {
        // zqReset：清空战前签到台账（重测用，仅内网闸门内）。
        zqReset(p);
        world.save();
        act = 'zq-reset';
      } else if (cmd.cmd === 'zqtReset') {
        // zqtReset：只清团本战备任务/礼包台账（保留战前签到，重测 2143–2146 用）。
        zqtReset(p);
        world.save();
        act = 'zqt-reset';
      } else if (cmd.cmd === 'hytReset') {
        // hytReset：清空半周年任务台账（重测 1887/1888/1889 用）。
        const n = hytReset(p);
        world.save();
        act = 'hyt-reset ' + n;
      } else if (cmd.cmd === 'hytAdd') {
        // hytAdd,<任务id>,<n>：给半周年任务进度加 n（按该任务的进度桶；F_HdSign/F_Hyd/F_CopyMapSucc/F_Advert 也支持）。
        const id = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const cur = hytAdd(p, id, n);
        if (cur > 0) {
          world.save();
          act = 'hyt-add ' + id + '=' + cur;
        } else {
          act = 'fail hyt-add ' + (id || '-');
        }
      } else if (cmd.cmd === 'hgReset') {
        // hgReset：清空回归活动台账（重测 1332/1333/1335/1351 用）。
        p.hgAct = undefined;
        world.save();
        act = 'hg-reset';
      } else if (cmd.cmd === 'hgAdd') {
        // hgAdd,<sign|copytype|map|hyd>,<key>,<n>：给回归任务进度加 n（sign 的 key 传 - 即可）。
        const kind = String(cmd.args[0] ?? '').trim();
        const key = String(cmd.args[1] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[2]) || 1)));
        const ready = hgAdd(p, kind, key, n, Date.now());
        world.save();
        act = 'hg-add ' + kind + ',' + key + ',' + n + ' ready=' + ready.length;
      } else if (cmd.cmd === 'bsReset') {
        // bsReset：清空宝石台账（插槽/部位洗练/多彩），重测 1961–1977 用。
        p.baoshi = undefined;
        world.save();
        act = 'bs-reset';
      } else if (cmd.cmd === 'wearEquip') {
        // wearEquip,<tempId>[,<bag>[,<itemLv>[,<minAtk>[,<maxAtk>[,<def>]]]]]（r295 新增）：
        // 直接把装备放进「已穿戴」bag（默认 3=bodyEquip2，官服 lv16 玩家的 8 件全在 bag=3，
        // 20261124-s1 的 S2C_1 实测）。combatStatsOf 只认 bag 2/3，GM addItem 的 bag=4 是背包
        // 不参与攻防。minAtk/maxAtk/def 是装备实例洗练值（官服 S2C_1 items[].mainAttr 直接给了
        // 真值：法杖 minAttackVal=53/maxAttackVal=80、防具 defenseVal=35~41）——random=1 模板
        // 静态表全空，实例属性只能这样带进来。
        const eqId = String(cmd.args[0] ?? '').trim();
        const bagW = Math.max(2, Math.min(3, Math.trunc(Number(cmd.args[1]) || 3)));
        const itemLvW = Math.max(1, Math.min(300, Math.trunc(Number(cmd.args[2]) || 0)));
        const minAtkW = Math.max(0, Math.trunc(Number(cmd.args[3]) || 0));
        const maxAtkW = Math.max(0, Math.trunc(Number(cmd.args[4]) || 0));
        const defW = Math.max(0, Math.trunc(Number(cmd.args[5]) || 0));
        if (isEquipId(eqId) && getEquip(eqId)) {
          const slot = firstFreeSlot(p.items, bagW);
          const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
          const mainAttrW: Array<{ strValue: string; strValue2: string }> = [];
          if (minAtkW > 0) mainAttrW.push({ strValue: 'minAttackVal', strValue2: String(minAtkW) });
          if (maxAtkW > 0) mainAttrW.push({ strValue: 'maxAttackVal', strValue2: String(maxAtkW) });
          if (defW > 0) mainAttrW.push({ strValue: 'defenseVal', strValue2: String(defW) });
          const rec: ItemRecord = { uuid, tempId: eqId, count: 1, bag: bagW, slot, itemLv: itemLvW || undefined, mainAttr: mainAttrW.length ? mainAttrW : undefined };
          fgEnsureInitialForge(rec);
          p.items.push(rec);
          ctx.send(10, {
            addList: [bagItemInfoOf(rec, bagW, slot, p.createdAt, { withTar: true })],
            delList: [], uptList: [], operate: 1,
          }, 0, 0);
          world.save();
          act = `wear ${eqId} bag${bagW}#${slot} lv${itemLvW} atk${minAtkW}~${maxAtkW} def${defW}`;
        } else act = `fail wear ${eqId}`;
      } else if (cmd.cmd === 'tuoguanSeed') {
        // tuoguanSeed,<ageSec>[,<money>,<exp>,<mons>,<boss>]（r314 Stage 4）：回放态预置「托管已挂秒数 + 累计基线」，
        // 让 407 的 moneyRate/expRate 分母与官服一致（官服 20261123-1902 窗口起点反解已挂 ≈2376s ≈ 40min，跨会话累计）。
        // r317 订正：原注释写 ≈158905s≈44h，那是 r315 之前 per-hour 公式下的凑值；速率口径改 per-minute 后
        // 旧值会让速率塌成 0/4（docs/r315-plan.md §11.1），数值口径由 tools/check-tuoguan407.mjs --unit 锁定。
        // ⚠ 测试钩子边界：只在 REPLAY_HOSTING_SEED=1 时生效（默认关）。只预置 ctx 态（断线即清），不置
        // tuoGuanOn —— 开托管仍只认产品路径 C2S_402{it:0}（它会把起点清零），所以夹具顺序是 402 → 本命令覆盖分母/基线。
        // 线上开托管永远从 0 起算，不调本命令时 402/403/406/407 行为完全不变。
        if (process.env.REPLAY_HOSTING_SEED !== '1') {
          act = 'deny#tuoguanSeed-not-enabled';
        } else {
          const seedAge = Math.max(0, Math.trunc(Number(cmd.args[0]) || 0));
          const num = (i: number) => Math.max(0, Math.trunc(Number(cmd.args[i]) || 0));
          // r315：状态真相已搬到存档 run ⇒ 夹具必须写 run（把 startMs 回拨 seedAge、stats 预置官服基线），
          // 否则 407 的速率分母仍按「刚开托管」算、404 也会回 status=0。
          const seedRun = gjStart(p, { now: Date.now() - seedAge * 1000, mapId: String(p.mapId ?? ''), x: ctx.px, y: ctx.py });
          seedRun.stats = { money: num(1), exp: num(2), monsterNum: num(3), bossNum: num(4) };
          // 回拨 startMs 会立刻越过 2h 上限 ⇒ 上限到点定时器会 0ms 开火把 run 结算成 state=2
          //（实测：不扩 capMs 时 406/407 一帧都不发）。夹具必须同时把 capMs 撑到「回拨 + 一个完整上限」。
          seedRun.capMs = Math.max(Number(seedRun.capMs) || 0, seedAge * 1000 + gjCapDefaultMs());
          ctx.tuoGuanOn = true;
          armGuaJiStop(ctx, seedRun);
          act = `tuoguanSeed age=${seedAge} stats=${JSON.stringify(seedRun.stats)}`;
        }
      } else if (cmd.cmd === 'setstat') {
        // setstat,<maxHp>,<maxMp>[,<defense>]（r310/r311）：回放态把血蓝上限与护甲钉到官服真值（官服 lv16 = 1488/1000/418）。
        // 产品成长公式不动；不调本命令时行为完全不变。
        const mh = Math.trunc(Number(cmd.args[0]) || 0);
        const mm2 = Math.trunc(Number(cmd.args[1]) || 0);
        const df = Math.trunc(Number(cmd.args[2]) || 0);
        if (mh > 0 || mm2 > 0 || df > 0) {
          p.statOverride = {
            ...(mh > 0 ? { maxHp: mh } : {}),
            ...(mm2 > 0 ? { maxMp: mm2 } : {}),
            ...(df > 0 ? { defense: df } : {}),
          };
          const r0 = applyExp(p, 0);
          if (mh > 0) { if (ctx.dead) revivePlayer(ctx, 'gm setstat'); ctx.maxHp = mh; ctx.hp = mh; p.hp = mh; delete ctx.foodHeal; }
          if (mm2 > 0) { ctx.maxMp = mm2; ctx.mp = mm2; p.mp = mm2; ctx.mpAt = Date.now(); }
          pushAttrs(ctx, p.id, attrsOf(r0, { money: p.money, gold: p.gold, equipLv: equipLvOf(p) }));
          if (df > 0) {
            ctx.combatSig = undefined;
            pushAttrs(ctx, p.id, combatAttrsOf(p));
          }
          act = `setstat hp=${mh || '-'} mp=${mm2 || '-'} def=${df || '-'}`;
        } else act = 'fail setstat';
      } else if (cmd.cmd === 'setatk') {
        // setatk,<n>（r321）：把玩家攻击钉到 n（仅内网闸门内）。多 Boss 副本/团本验收要一刀秒，
        // 否则 400 万血首领要打上百刀。只写 statOverride.attack，不碰等级/装备/成长公式。
        const n0 = Math.max(0, Math.min(999999999, Math.trunc(Number(cmd.args[0]) || 0)));
        if (n0 > 0) {
          p.statOverride = { ...(p.statOverride ?? {}), attack: n0 };
          ctx.combatSig = undefined;
          world.save();
          act = 'setatk ' + n0;
        } else act = 'fail setatk';
      } else if (cmd.cmd === 'addDrop') {
        // addDrop,<uuId>,<tId>,<count>,<x>,<y>（r309）：把「官服 S2C_18 公告过的掉落物」按官服原 uuid/坐标
        // 注入我方世界。回放器只重放 C2S，官服 C2S_55 拾取的 uuid 在我方世界里本不存在 ⇒ 拾取链
        // （21 移除 / 10 入包 / 15 货币 / 33 提示）整段对不出来。这是回放态的补齐，不改产品行为。
        const [du, dt, dc, dx, dy] = cmd.args;
        if (du && dt) {
          ctx.drops.set(String(du), {
            tId: String(dt),
            count: Math.max(1, Math.trunc(Number(dc) || 1)),
            x: Math.trunc(Number(dx) || 0),
            y: Math.trunc(Number(dy) || 0),
            expireAt: Date.now() + SCENE_DROP_TTL_MS,
          });
          act = `addDrop ${du} ${dt}x${dc || 1}@${dx},${dy}`;
        } else act = 'fail addDrop';
      } else if (cmd.cmd === 'bsAdd') {
        // bsAdd,<tempId>,<n>：发宝石之尘 50001 / 多彩材料 I0000001 等（纯数字与 I 前缀都进 0 号包）。
        const id = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        if (id) {
          bsGrant(p, id, n);
          pushBag0(ctx, id, n);
          world.save();
          act = 'bs-add ' + id + '=' + n;
        } else act = 'fail bs-add';
      } else if (cmd.cmd === 'bsUnlock') {
        // bsUnlock,<id>：GM 测试钩子，跳过 60 级门槛直接解锁多彩槽（e2e 覆盖 1974–1976 用）。
        const id = String(cmd.args[0] ?? '').trim();
        if (id && bsDuoForceUnlock(p, id)) act = 'bs-unlock ' + id;
        else act = 'fail bs-unlock';
        world.save();
      } else if (cmd.cmd === 'zqtKill') {
        // zqtKill,<tid>,<n>：给团本战备击杀台账加 n 次（mainType 按 MonsterData 现查，缺失记空串）。
        const tid = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const mdef = tid ? getMonster(tid) : undefined;
        const add = zqtOnKill(p, tid, mdef?.mainType ?? '', Date.now());
        if (add > 0) {
          world.save();
          act = 'zqt-kill ' + tid + ' mainType=' + (mdef?.mainType ?? '-') + ' n=' + n;
        } else {
          act = 'fail zqt-kill ' + (tid || '-');
        }
      } else if (cmd.cmd === 'zqtHyd') {
        // zqtHyd,<n>：给当日活跃度加 n 并同步团本战备累计（F_Hyd 用）。
        const n = Math.max(0, Math.min(100, Math.trunc(Number(cmd.args[0]) || 0)));
        const hy = hyAddTask(p, Date.now(), n);
        zqtHydTick(p, Date.now());
        world.save();
        act = 'zqt-hyd day=' + hy.day;
      } else if (cmd.cmd === 'afReset') {
        // afReset：清空愚人节寻宝台账（次数/星耀/累计档），仅内网 gmIsLocalAddr 闸门内。
        const cleared = afReset(p);
        world.save();
        act = 'af-reset leiji=' + cleared;
      } else if (cmd.cmd === 'afGive') {
        // afGive,<tempId>,<n>：发道具（默认 I0120055 寻宝券），用于本地验证 1859/912 的抽取链。
        const tid = String(cmd.args[0] ?? '').trim() || 'I0120055';
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const okGive = grantFwItem(ctx, tid, n);
        void okGive;
        world.save();
        act = 'af-give ' + tid + 'x' + n;
      } else if (cmd.cmd === 'afStar') {
        // afStar,<n>：直接设定星耀值（不动等级），用于本地验证 1857 升星。
        const n = Math.max(0, Math.min(1000000, Math.trunc(Number(cmd.args[0]) || 0)));
        const st = afStateOf(p);
        st.starNum = n;
        p.af = { sum: st.sum, starLv: st.starLv, starNum: st.starNum, leiji: st.leiji.slice() };
        world.save();
        act = 'af-star lv=' + st.starLv + ' num=' + n;
      } else if (cmd.cmd === 'cfReset') {
        // cfReset：清空 931/932 职业基金领取台账（重测用）。历轮验收会把 type=8 的 30 档领空，
        // 清空后 932 才又能走「真扣真发」路径；不动 tasks/superTier 之外任何字段。
        const n = cfReset(p);
        world.save();
        act = 'cf-reset ' + n;
      } else if (cmd.cmd === 'motaNext') {
        // motaNext：把当前魔塔阶段立刻推进一格（仅内网；用于本地验证 1416 的两类阶段事件）。
        const mst = motaStateOf(p);
        if (mst) {
          mst.phaseEndsAt = Date.now() - 1;
          const moved = motaTickNotice(mst, ctx);
          if (moved) world.save();
          act = 'mota-next phase=' + mst.phase + ' left=' + Math.max(0, mst.phaseEndsAt - Date.now());
        } else {
          act = 'mota-next no-guild';
        }
      }
    }
    // 第 232 轮：addItem 族原先不落盘（重启即丢），真机验收第三证「存档回读」因此取不到。
    // 其余 22 条 GM 子命令本来都 world.save()，这里让成功的发放也落盘，口径一致。
    if (act.startsWith('give ')) world.save();
    ctx.log('GM ' + (p?.name ?? '-') + ' level=' + gmCommandAllow(cmd.cmd) + ' known=' + known + ' cmd=' + cmd.cmd + ' args=' + cmd.args.join('|') + ' act=' + act);
  },
  12: (d, ctx, uuid) => {
    // 装备页签（0 背包 / 4 宠物装备）：只做页签合法性门禁，不做整理排序。
    if (!gmEquipTabValid(Number(d?.it))) return ackCode(ctx, 12, -1, uuid);
    ctx.ack(12, uuid);
  },
  29: (d, ctx, uuid) => {
    // 改名：客户端 0==e 才关窗并提示成功 ⇒ 校验失败必须走 ackCode(-1)，否则玩家看到「成功」但名字没变。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 29, -1, uuid);
    const strValue = String(d?.strValue ?? '');
    const intValue = Number(d?.intValue);
    if (!gmNameTypeValid(intValue)) return ackCode(ctx, 29, -1, uuid);
    // 第 189 轮 Batch-B1：重名快照直接扫 world.players（store 没有按名索引，角色量级很小）。
    const others = world.allPlayers().filter((x) => x.id !== p.id).map((x) => String(x.name ?? ''));
    const chk = gmNameCheck(strValue, others);
    if (!chk.ok) return ackCode(ctx, 29, -1, uuid);
    p.name = strValue;
    world.save();
    ctx.ack(29, uuid);
  },
  30: (d, ctx, uuid) => {
    // 礼包兑换码：GiftData.txt 432 行没有任何码列 ⇒ gmGiftCodeCheck 恒 no_code_table，绝不回假成功。
    const r = gmGiftCodeCheck(d?.str);
    if (!r.ok) return ackCode(ctx, 30, -1, uuid);
    ctx.ack(30, uuid);
  },
  40: (d, ctx, uuid) => {
    // BUG(0)/建议(1) 反馈：响应类型就是 IntStrMsg，回显类型位 + trim 后的正文。
    const intValue = Number(d?.intValue);
    if (!gmFeedbackTypeValid(intValue)) return ackCode(ctx, 40, -1, uuid);
    const f = gmFeedbackCheck(d?.strValue);
    if (!f.ok) return ackCode(ctx, 40, -1, uuid);
    ctx.send(40, { intValue, strValue: f.text }, 0, uuid);
  },
  56: (d, ctx, uuid) => {
    // 装备锁切换：响应 IntMsg{it} = 切换后的 0/1。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 56, -1, uuid);
    const req = gmLockToggleReq(d);
    if (!req.ok) return ackCode(ctx, 56, -1, uuid);
    const it = p.items.find((x) => x.uuid === req.uuid);
    if (!it) return ackCode(ctx, 56, -1, uuid);
    const next = (it.lock ?? 0) === 1 ? 0 : 1;
    it.lock = next;
    world.save();
    ctx.log('ITEM LOCK ' + it.tempId + ' -> ' + next);
    ctx.send(56, { it: next }, 0, uuid);
  },
  57: (d, ctx, uuid) => {
    // 背包两格交换：MoveItemReq → MoveItemReq + S2C_10 位移帧（客户端靠 10 号刷新格子）。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 57, -1, uuid);
    const parsed = gmMoveParse(d);
    if (!parsed.ok || !parsed.req) return ackCode(ctx, 57, -1, uuid);
    const req = parsed.req;
    const before: Array<{ uuid: string; tempId: string; count: number; bag: number; slot: number }> = [];
    for (const c of req.uuid ? [req.uuid] : []) {
      const x = p.items.find((v) => v.uuid === c);
      if (x) before.push({ uuid: x.uuid, tempId: x.tempId, count: x.count, bag: x.bag ?? 0, slot: x.slot ?? -1 });
    }
    const occupantProbe = p.items.find((x) => x.uuid !== req.uuid && (x.bag ?? 0) === req.to.x && (x.slot ?? -1) === req.to.y);
    if (occupantProbe) before.push({ uuid: occupantProbe.uuid, tempId: occupantProbe.tempId, count: occupantProbe.count, bag: occupantProbe.bag ?? 0, slot: occupantProbe.slot ?? -1 });
    const res = gmMoveApply(p.items, req);
    if (!res.moved) return ackCode(ctx, 57, -1, uuid);
    // gmMoveApply 返回的是浅拷贝（...it），落库必须按 changed 把 bag/slot 写回真实记录。
    for (const c of res.changed) {
      const live = p.items.find((x) => x.uuid === c.uuid);
      const next = res.items.find((x) => x.uuid === c.uuid);
      if (!live || !next) continue;
      live.bag = next.bag;
      live.slot = next.slot;
    }
    world.save();
    const mover = p.items.find((x) => x.uuid === req.uuid);
    if (mover) ctx.send(57, { Id: mover.uuid, currIndexX: mover.bag ?? 0, currIndexY: mover.slot ?? -1, tarIndexX: req.to.x, tarIndexY: req.to.y }, 0, uuid);
    // r390 Batch 20I：背包两格互换 = 同一批物品换位置，改发官服同形的 uptList（addList/delList 空、operate=0）。
    //   改前是 add（新位置）+ del（旧位置）两份数据，客户端 add 支不写已穿页号 u、也不清旧格
    //   （ItemManager.ts:1 changeItemInfo add 支只覆盖 itemsInfo[curr]），旧格留影。
    //   官服样本没有 C2S_57（四样本 0 条），形状按 52 的同族位移帧推断 = inferred。
    const uptList = res.changed.map((c) => {
      const live = p.items.find((x) => x.uuid === c.uuid)!;
      const b = before.find((x) => x.uuid === c.uuid);
      const toBag = live.bag ?? 0;
      const toSlot = live.slot ?? -1;
      return uptEntry(bagItemInfoOf(live, toBag, toSlot, p.createdAt, { withTar: true }), b ? b.bag : toBag, b ? b.slot : toSlot);
    });
    ctx.send(10, uptFrame(uptList), 0, 0);
  },
  71: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 71, -1, uuid);
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return ctx.send(71, null, -1, uuid);
    const cur = { star: target.star ?? 0, progress: target.starProgress ?? 0 };
    if (cur.star >= STAR_MAX) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    const weapon = getEquip(target.tempId)?.mainType === 1;
    const cost = starCostOf(cur.star, cur.progress, weapon);
    if (!cost) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    if (p.money < cost.money) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    if (cost.count > 0 && countItem(p, cost.item) < cost.count) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    p.money -= cost.money;
    if (cost.count > 0) {
      consumeItems(p, [{ tempId: cost.item, count: cost.count }]);
      pushItemStock(ctx, p, cost.item);
    }
    const nx = starNext(cur.star, cur.progress);
    target.star = Math.min(nx.star, STAR_MAX);
    target.starProgress = nx.progress;
    world.save();
    ctx.send(71, { it1: target.star, it2: target.starProgress }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    ctx.log('EQUIP STAR ' + target.tempId + ' -> ' + target.star + '-' + target.starProgress + ' money=' + cost.money + ' item=' + cost.item + 'x' + cost.count);
  },
  // 990：无包体 -> AttrStatisticsResp（符文页打开的属性统计）
  86: (d, ctx, uuid) => {
    // Batch-A2：藏品属性汇总（AttrStatisticsResp），只算已激活卡（status=2）的等级成长。
    const p = ctx.player;
    if (!p) return;
    const verNum = Number(d?.it ?? 0);
    const cards = Object.entries(p.cards ?? {})
      .filter(([, v]) => (v?.status ?? 0) === 2)
      .map(([id, v]) => ({ id, lv: v?.lv ?? 0 }));
    ctx.send(86, csAttrStatistics(csCardAttrEntries(cards), verNum), 0, uuid);
  },
  87: (d, ctx, uuid) => {
    // 藏品卡片状态：只有 hot 表有这个号的 req/resp（旧表两栏都没有）。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 87, -1, uuid);
    const typeStr = String(d?.str ?? '').trim();
    if (!/^-?\d+$/.test(typeStr)) return ackCode(ctx, 87, -1, uuid);
    const st = gmCardCollectState(undefined, typeStr);
    if (!st) return ackCode(ctx, 87, -1, uuid);
    const verNum = Number(d?.verNum ?? 0);
    const has = p.cards?.[String(st.id)];
    ctx.send(87, { id: String(st.id), num: has ? has.num : st.num, status: has ? has.status : st.status, verNum }, 0, uuid);
    // Batch-A2：S2C_90 卡数量增量（cardItemInfo），id 必须是 CangPinData 的卡 id（p.cards 的 key 就是）。
    const rows = Object.entries(p.cards ?? {}).map(([id, v]) => ({ id, count: v?.num ?? 0 }));
    const cl = csCardItemList(rows);
    if (cl.list.length) ctx.send(90, cl, 0, 0);
  },
  123: (d, ctx, uuid) => {
    // 复活变强面板：数据源是 p.lastDeath（死亡分支写入），damageInfo 至少 1 行否则客户端裸读崩溃。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 123, -1, uuid);
    const snap = gmDeathSnapshot(p.lastDeath);
    if (!snap) return ackCode(ctx, 123, -1, uuid);
    ctx.send(123, snap, 0, uuid);
  },
  172: (_d, ctx, uuid) => {
    // 拍卖服务器类型：空 strs 会让客户端 canBuyReq 抛错 ⇒ 必须有兜底行。
    ctx.send(172, { strs: gmAuctionServerIds(['s1']) }, 0, uuid);
  },
  215: (d, ctx, uuid) => {
    // 西游 BOSS 刷新：响应 IntMsg{it: BOSS 数字 id}，客户端 XiYouBossDlg 按 xiyoushuaxinData.cost 扣绑金（Z[1][refreshTimes]）。
    const st = gmBossStatus(undefined, d?.str);
    if (!st.found) return ackCode(ctx, 215, -1, uuid);
    const p = ctx.player;
    if (p && st.refreshCost?.length) {
      const rec = p as typeof p & { xiyouRefresh?: Record<string, number> };
      rec.xiyouRefresh = rec.xiyouRefresh ?? {};
      const key = st.monsterId ?? String(st.id);
      const times = Number(rec.xiyouRefresh[key] ?? 0);
      const cost = st.refreshCost[times] ?? st.refreshCost[st.refreshCost.length - 1] ?? 0;
      if (cost > 0 && p.money < cost) return ackCode(ctx, 215, -1, uuid);
      if (cost > 0) p.money -= cost;
      rec.xiyouRefresh[key] = times + 1;
      world.save();
      ctx.send(215, { it: st.id }, 0, uuid);
      if (cost > 0) pushMoneyAll(ctx, p, uuid);
      return;
    }
    ctx.send(215, { it: st.id }, 0, uuid);
  },
  // C2S_314 IdMsg{str:mapId}：副本扫荡。第228轮：真结算（fuben.json 真表 + 315 次数账本）。
  // 次数不足 / 未知图 / 无奖励表 ⇒ code=-1，不扣次数、不发奖、不推 202。
  // 诚实边界：client-hot 里 FubenSweepDlg 无任何打开点（refresh 调用者为 0 ⇒ mapId 恒 ""），
  // 本号目前只能由协议层直接触发，属协议补全而非可玩功能；两版 msgmap 均无 314 的 resp 类型 ⇒ 只回帧头 code。
  338: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 338, -1, uuid); return; }
    const body = mhCleanPayload(p);
    ctx.send(338, body, 0, uuid);
    ctx.log("MAINUI 338 mapVer=" + String(d?.it ?? -1) + " cleanRed=" + body.it);
  },
  591: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 591, -1, uuid);
    const type = Number(d?.intValue ?? 0);
    const id = String(d?.strValue ?? '');
    const r = xbAction(p, type, id, (key) => purseOf(Number(key)));
    if (!r.ok) {
      ctx.log('XBTRAIN 591 reject type=' + type + ' id=' + id + ' reason=' + (r.reason ?? ''));
      return ackCode(ctx, 591, -1, uuid);
    }
    for (const [tid, n] of r.awards) grantFwItem(ctx, tid, n);
    world.save();
    ctx.send(591, { intValue: type, strValue: id }, 0, uuid);
    ctx.log('XBTRAIN 591 ok type=' + type + ' id=' + id + ' push=' + r.pushId + ' awards=' + r.awards.length);
    // 覆盖率扫描器只认字面量号，这里按 pushId 分流写死，别改成 ctx.send(r.pushId, ...)。
    switch (r.pushId) {
      case 592: return ctx.send(592, r.payload, 0, 0);
      case 593: return ctx.send(593, r.payload, 0, 0);
      case 594: return ctx.send(594, r.payload, 0, 0);
      case 595: return ctx.send(595, r.payload, 0, 0);
      case 596: return ctx.send(596, r.payload, 0, 0);
      default: return;
    }
  },
  // ---- 第 182 轮：技能方案 196 切换 / 198 改名（见 server/src/skillpreset.ts）----
  // 196 两表都有 req=Int2Msg / resp=SkillUseRes：it1=1 走页签序号、it1=0 走 SkillOrderData.id；
  // 回包直接喂 SkillManager.skillOrderUseResp（读 index/talentList/skillQuick/currSkillIndex/indexName/equipUse）。
  941: (_d, ctx, uuid) => ctx.send(941, dreamPanelPayload(ctx.player), 0, uuid),
  990: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 990, -1, uuid);
    const body = attrStatPayload(p);
    ctx.send(990, body, 0, uuid);
    ctx.log('ATTRSTAT 990 attrs=' + body.attrs.length);
  },
  // 1461：无包体 -> IntStrMsg{intValue:1 开启/0 关闭, strValue:结束时间戳秒}
  1051: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1051, -1, uuid); return; }
    const body = mhPrePayload(p);
    ctx.send(1051, body, 0, uuid);
    ctx.log("MAINUI 1051 preRows=" + body.robotTask.length + " claimable=" + body.robotTask.filter((r) => r.status === 2).length);
  },
  1052: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1052, -1, uuid); return; }
    const res = mhClaimPre(p, String(d?.str ?? ''));
    if (!res.ok) {
      ctx.log("MAINUI 1052 claim " + String(d?.str ?? '') + " rejected=" + String(res.reason));
      ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
      return;
    }
    // 奖励：数字 id 进货币（10001/10002 绑金、10003/10004 绑钻），I/E 前缀进背包
    for (const rw of res.rewards ?? []) {
      if (/^[0-9]+$/.test(rw.tempId)) {
        if (rw.tempId === '10001' || rw.tempId === '10002') {
          p.money += rw.count;
          pushMoneyAll(ctx, p, uuid);
        } else {
          p.gold = (p.gold ?? 0) + rw.count;
          pushGoldAll(ctx, p, uuid);
        }
      } else {
        addItemToBag(ctx, rw.tempId, rw.count);
      }
    }
    world.save();
    ctx.send(1052, { str: res.id ?? '' }, 0, uuid);
    const one = mhPreOnePayload(p, String(res.id ?? ''));
    if (one) ctx.push(1053, one, 0, 0);
    ctx.log("MAINUI 1052 claim " + String(res.id ?? '') + " rewards=" + (res.rewards ?? []).map((r) => r.tempId + 'x' + r.count).join(','));
  },
  1053: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1053, -1, uuid); return; }
    // 单条状态：优先还没领的那条（status 2），没有就退回第一条（面板必须拿到真实 SystemOpenData id）
    const rows = mhPrePayload(p).robotTask;
    const one = rows.find((r) => r.status === 2) ?? rows[0];
    ctx.send(1053, one, 0, uuid);
    ctx.log("MAINUI 1053 preOne=" + String(one?.id ?? '-') + " status=" + String(one?.status ?? -1));
  },
  // 第 216 轮：1054 装备合成——按 HechengData 真扣材料、真发产物。
  // 此前只回空 ack，客户端 updateView 只判 code==0 就刷新材料，等于告诉玩家合成成功而背包没变。
  // 帧序：货币属性帧 -> 材料 delList/uptList -> 产物 addList -> 回 code 0（客户端收 0 后才重画）。
  1364: (_d, ctx, uuid) => ctx.send(1364, qqAwardPayload(), 0, uuid),
  1366: (_d, ctx, uuid) => ctx.send(1366, qqWanKaPayload(), 0, uuid),
  1368: (d, ctx, uuid) => ctx.send(1368, sanduanPayload(d?.it), 0, uuid),
  // ---- 第 111 轮：QQ 大厅·坐骑/宠物状态查询族 1363/1371/1372/1373（只读，见 server/src/qqhall.ts）----
  // 1363 由大厅角色奖励面板拉起；1371 坐骑面板 refresh（bodyless）；1372/1373 激活/骑乘按钮。
  // 四号全为只读占位帧：列表取真实配置表，carry 三态在回包里推导，不写存档。
  1428: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1428, -1, uuid); return; }
    const body = mhMotaPayload(p);
    ctx.send(1428, body, 0, uuid);
    ctx.log("MAINUI 1428 mota stage=" + body.intValue + " end=" + body.strValue);
  },
};

export function registerGm(deps: GmDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  armGuaJiStop = deps.armGuaJiStop;
  bagItemInfoOf = deps.bagItemInfoOf;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  equipLvOf = deps.equipLvOf;
  grantFwItem = deps.grantFwItem;
  motaTickNotice = deps.motaTickNotice;
  pushAttrs = deps.pushAttrs;
  pushBag0 = deps.pushBag0;
  pushGoldAll = deps.pushGoldAll;
  pushItemStock = deps.pushItemStock;
  pushMoneyAll = deps.pushMoneyAll;
  revivePlayer = deps.revivePlayer;
  world = deps.world;
  registerHandlers(handlers, 'modules/gm.ts');
}
