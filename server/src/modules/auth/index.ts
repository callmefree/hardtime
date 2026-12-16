// 账号/登录模块（11 个 C2S 号）：登录（1）、创角/选角（2/3）、心跳（5）、握手（7/23）、
// 账号校验（35/38/39/41）、冷启动标记（1344）。
//
// 为什么最后迁：1/3 是进角色主链路，触达几乎所有 push API（属性/背包/任务/红点/场景），
// 其余 13 个模块的 deps 先落地后，这里才能只补 authPlayer / enterRole 两个入口。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
import { type Ctx, type Handler } from '../../core/types.ts';
import { ATT } from '../../core/attrs.ts';
import { applyExp, attrsOf } from '../../core/progress.ts';
import { mpJoin } from '../../core/multiplayer.ts';
import { wornEquipSlots } from '../../core/playerview.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { accountHasPassword, consumeLoginTicket, consumeReconnectTicket, ticketlessLoginAllowed } from '../../core/accounts.ts';
import { type B4Result } from '../shared/misc/b4misc.ts';
import { dspBindInvite } from '../shared/misc/fwdsp.ts';
import { getMap } from '../../core/maps.ts';
import { pmCrossLogin41 } from '../shared/recharge/paymisc.ts';
import { PLOT_MAP } from '../shared/task/plot.ts';
import { blankResp } from '../../core/proto.ts';
import { P } from '../../core/proto-adapter.ts';
import { hgStartType } from '../shared/activity/returnactivity.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { wvIdMsg, wvMapChangeRes } from '../shared/combat/worldview.ts';
import { gjSettleExpired } from '../tuoguan/tuoguanstate.ts';
import { cleanupSocial, friendIds } from '../social/logic.ts';
import { today } from '../activity/signin.ts';
import { strenBonus } from '../shared/equip/strengthen.ts';
import { fgEnsurePlayerInitialForge } from '../shared/equip/forgeinitial.ts';
import { swAttrs, swPointsOf } from '../gm/shengwang.ts';
import { combatAttrsOf } from '../shared/combat/combatstat.ts';
import { talentNormalize, talentPointsTotal } from '../skill_talent/talent.ts';
import { csEyePets } from '../gm/charstate.ts';
import { ssMailList } from '../shared/social/socialstate.ts';
import { applyCreatePlayer, defaultSkinOf, skinResIdOf } from '../../core/createplayer.ts';
import { WG_SKIN, wgEnsure } from '../bag_equip/waiguan.ts';
import { csInfo } from '../blacksmith/chenshan.ts';
import { daTingRolePayload } from '../activity/qqhall.ts';
import { shengHenListPayload } from '../bag_equip/shenghen.ts';
import { a4RedInt4, a4SpringVer } from '../activity/a4push.ts';
import { pvpLoad } from '../arena/arenapvp.ts';
import { acRankPayload, acStatusPayload } from '../arena/arenacross.ts';
import { ybInfoPayload, ybListPayload, ybRewardPayload } from '../skill_talent/yongbing.ts';
import { qsPayload } from '../bag_equip/qshuanhua.ts';
import { allRooms } from '../shared/room/rooms.ts';
import { clearGuaJiInfo, clearGuaJiStop } from '../combat_scene/index.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 13 个字段（register 参数类型；纯类型，零运行时）。 */
type AuthDeps = Pick<ServerDeps,
  | 'PLOT_HOME_MAP'
  | 'ackCode'
  | 'liveCtxs'
  | 'equipLvOf'
  | 'pushFullPlayerSnapshot'
  | 'pushBuff'
  | 'loginBatch'
  | 'pushRedPoint'
  | 'broadcastArenaRank'
  | 'b4Commit'
  | 'ctxsOfPlayer'
  | 'noteColdStart'
  | 'world'
  | 'onClientSceneReady'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let PLOT_HOME_MAP = null as unknown as AuthDeps['PLOT_HOME_MAP'];
let ackCode = null as unknown as AuthDeps['ackCode'];
let liveCtxs = null as unknown as AuthDeps['liveCtxs'];
let equipLvOf = null as unknown as AuthDeps['equipLvOf'];
let pushFullPlayerSnapshot = null as unknown as AuthDeps['pushFullPlayerSnapshot'];
let pushBuff = null as unknown as AuthDeps['pushBuff'];
let loginBatch = null as unknown as AuthDeps['loginBatch'];
let pushRedPoint = null as unknown as AuthDeps['pushRedPoint'];
let broadcastArenaRank = null as unknown as AuthDeps['broadcastArenaRank'];
let b4Commit = null as unknown as AuthDeps['b4Commit'];
let ctxsOfPlayer = null as unknown as AuthDeps['ctxsOfPlayer'];
let noteColdStart = null as unknown as AuthDeps['noteColdStart'];
let world = null as unknown as AuthDeps['world'];
let onClientSceneReady = null as unknown as AuthDeps['onClientSceneReady'];

// Batch 16B：本连接 C2S_1 已验过的票据。同一条连接重发 C2S_1（客户端重入 main 场景）时幂等放行，
// 不把「同一次登录」误判成「票据复用」；换连接再发同一张票仍然会走 consumeLoginTicket → USED。
const connTickets = new WeakMap<Ctx, string>();

// ── P5-1 S1：从 index.ts 下沉（逐字搬运，共享依赖仍经 register 注入）──

const authPlayer = (p: PlayerRecord) => ({
  lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex, id: p.id, name: p.name,
  // r364 Batch 18K：官服 S2C_1 players[].items 是**已穿页按槽位展开的定长 16 数组**
  //（captures/official/20261206-0015-newbie-pal：16 项，第 i 项 = BodyEquipParts 槽位 i，
  //  空槽是空 ItemInfo 子消息、实槽 currIndexX=3/currIndexY=槽位；20261202-c1 的 lv2 号同样 16 项）。
  // 客户端 client-hot/HomeEnterDlg.ts selectLeftCallBack 把 s.items 直接当 equipList、并硬编码
  // currEquipUse:2，UserModelComp.showPlayer 因此按 v[5](YIFU)/v[10](KUZI) 裸下标取模型；
  // 旧实现发「bag2+bag3 稀疏拼接」⇒ v[5]/v[10] 落空、选角页裸上身（b18j §1）。
  // 官服形状本就是已穿页装备，故服务端照发即可，客户端无需改动。
  // currEquipUse 官服未发（undefined→0）；piFuId 官服恒有（PFID00067/PFID00094）；tbcLv=0、qsHuanHuaId 空串。
  items: wornEquipSlots(p),
  // r363 Batch 18D：官服 S2C_24 恒发 {20029:'3'}（客户端 usingEquipIndex=3），已穿页就是 bag=3；
  // 旧实现硬编码 2 与 20029 打架，面板会渲染空页（b17c §2.3）。这里与 equipUse 同源。
  currEquipUse: Number((p as PlayerRecord & { equipUse?: number }).equipUse) === 3 ? 3 : 2,
  // 官服 S2C_1 piFuId 是 PiFuAdvenData.trueId（PFID00094/PFID00067），不是 PiFuData.id（PFID0033/PFID0008）。
  // 客户端 updateUserSkin 用 getData(PiFuAdvenData, piFuId) 反查，发 PiFuData.id 会查不到、皮肤不生效。
  // 18K：官服每份抓包都带 piFuId（含 lv16 老号），本地老档 waiGuan 里没有皮肤位 ⇒ 回落到同族/同职业默认皮肤，
  // 否则选角页 skin 缺失会退回裸模（与 items 缺槽同因）。
  piFuId: skinResIdOf(p.waiGuan?.using?.['2'] ?? '') || skinResIdOf(defaultSkinOf(p.race, p.vocation)),
  tbcLv: 0,
  qsHuanHuaId: p.qsHuanHua?.using ?? '',
});

function enterRole(ctx: Ctx, id: string, uuid: number, opts?: { viaReconnect?: boolean }) {
    const p = world.byId(id);
    if (!p) {
      ctx.log(`login for unknown role ${id}`);
      return ctx.send(3, null, -4, uuid);
    }
    // v0.1 D3：角色归属校验 —— 当前连接必须先用 C2S_1/C2S_35 建立 accountId，
    // 且只能进入该 accountId 名下的角色（防同进程内跨号enterRole）。
    if (!ctx.accountId) {
      ctx.log(`enter role ${id} denied: no account`);
      return ctx.send(3, null, -4, uuid);
    }
    if (String(p.accountId ?? '') !== String(ctx.accountId)) {
      ctx.log(`enter role ${id} denied: account ${ctx.accountId} != owner ${String(p.accountId ?? '-')}`);
      return ctx.send(3, null, -4, uuid);
    }
    clearLoginTimers(ctx);
    const sameRole = ctx.player?.id === p.id;
    ctx.player = p;
    // r354 Batch 13E（P7 ⑤）：进角即水合竞技场 PvP 台账（改前只在进程内存，重启归零）。
    pvpLoad(p);
    ctx.viaReconnect = !!opts?.viaReconnect;
    ctx.guaJiInfoServed = false;
    if (ctx.viaReconnect) ctx.coldStartSeen = false;
    // r315：离线到期先结算再继续登录（state=1 且已过 startMs+capMs ⇒ state=2，endMs=startMs+capMs）。
    // 不做这步，`leftTime` 会算成负数、面板把「早已到点的托管」当成还在挂，且永远等不到停止定时器
    //（定时器只在连接内存在，进程早退时已经没了）。
    const gjExpire = gjSettleExpired(p, { now: Date.now() });
    if (gjExpire.settled) {
      world.save();
      world.flushNow(); // r315 收尾：1→2（离线到期）同样是切换点，进服即落盘，别留 1s 窗口
      ctx.log(`TUOGUAN offline settle endMs=${gjExpire.run.endMs} stats=${JSON.stringify(gjExpire.run.stats ?? {})} role=${p.id}`);
    }
    ctx.tuoGuanOn = gjExpire.run.state === 1;
    // 第 223 轮：惰性清洗旧存档里的假好友/已删玩家 id（幂等，changed 才写盘）
    const socialClean = cleanupSocial(p);
    if (socialClean.changed) {
      world.save();
      ctx.log('SOCIAL CLEAN removed=' + socialClean.removed.join(','));
    }
    // batch55：存量挑战装备补齐首次精造属性（官服口径=挑战装备掉落自带；已有 forgeAttr 不覆盖），
    // 必须在 S2C_3 面板 attrs 计算前完成，面板/背包/铁匠铺选装同源。
    const forgeInitN = fgEnsurePlayerInitialForge(p);
    if (forgeInitN > 0) {
      world.save();
      ctx.log(`FORGE INIT backfill ${forgeInitN} item(s) role=${p.id}`);
    }
    // batch56：天赋存量校正（登录即裁）。batch52 曾按 giftIds 全量写天赋，低等级角色会出现
    // 某档已投入 > 总点数（lv24/52 点 → 未使用 −28）。这里按同一裁剪口径重算：超出可用点数的
    // 档位按拓扑序保留前缀、超出部分跳过；合法档位原样保留；技能栏 skillQuick 不动。
    const tn = talentNormalize(p);
    if (tn.changed) {
      world.save();
      ctx.log(
        `TALENT NORMALIZE role=${p.id} lv=${p.lv} before=${tn.before} after=${tn.after} ` +
          tn.ascriptions.map((a) => `asc${a.ascription}:${a.before}->${a.after}/budget${a.budget}`).join(' '),
      );
    }
    // 第 103 轮：连接坐标从存档坐标起算，保证 1426（我的位置）与 1427（目标坐标）同源；
    // 客户端正常流程登录后立刻发 209 进图，此后以 201 下发的坐标为准。同连接重连（doResumeGame）保留实时坐标。
    if (!sameRole || !Number.isFinite(ctx.px) || ctx.px <= 0) {
      if (Number.isFinite(p.mapX) && Number(p.mapX) > 0) ctx.px = Number(p.mapX);
      if (Number.isFinite(p.mapY) && Number(p.mapY) > 0) ctx.py = Number(p.mapY);
    }
    ctx.bagsAnswered.clear();
    ctx.log(`enter role ${p.id} ${p.name}`);
    // 签到：每天第一次登录 +1 天（同一天重连不重复计）
    const tday = today();
    if (p.lastLoginDay !== tday) {
      p.loginDays = (p.loginDays ?? 0) + 1;
      p.lastLoginDay = tday;
      world.save();
      ctx.log(`SIGN LOGIN day=${p.loginDays} (${tday})`);
    }
    ctx.send(3, {
      ...(blankResp(3) ?? {}),
      lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex,
      vipLv: undefined, // r297 官服对齐：官服 S2C_3 wire 无 field7（vipLv），blankResp 显式 0 会被编码
      // PlayerData.init 用 name.split(".") 取 [1] 作为显示名，所以必须带前缀段
      id: p.id, name: `.${p.name}`,
      // 第 260 轮：主线剧情战斗开关（gamepb.proto:75 int32 lookPlot = 19）。
      // 客户端 LoadingUI/MainManager 判 lookPlot != 1 才进 PlotMainUI ⇒ 不下发就永远看不到剧情（第 259 轮取证：
      // 全仓 grep lookPlot 命中 0）。1=播剧情、2=已看完（客户端 plotOver 自己也会把 Msg.lookPlot 本地置 2）。
      lookPlot: Number(p.plotDone) === 2 ? 2 : 1,
      // 属性必须按等级算（之前硬编码 100/50，导致 lv3 还显示 x/100）
      attrs: (() => {
        const r0 = applyExp(p, 0);
        ctx.maxHp = r0.maxHp;
        // r357 Batch 15A：法力上限同样落进 ctx。此前只写了 ctx.mp，Ctx 又没有 maxMp 字段，
        //   S2C_11 的 net_maxMp(23) 走 fullCombatAttrsOf(p, …, ctx.maxMp) 时是 undefined，
        //   String(undefined) 直接下发字面量 "undefined"（客户端 MainQuickCellUI 用
        //   Math.max(1, getNumber(net_maxMp)) ⇒ Number("undefined")=NaN ⇒ 蓝球 NaN%，
        //   除战士走 net_nuQi=19 外六个职业全中）。见 docs/STATUS.md 15A。
        ctx.maxMp = r0.maxMp;
        // r357 Batch 15A：一次性迁移。旧档 hp/mp 按老上限存（lv149 = 3060/1530），新上限
        // 抬到 9744/1530 后若保留旧 hp，登录第一帧就落到「HP < 80%」自动进食分支，
        // 真机表现为「重登后硬肉干少 2 个」（loops L11 实测 241→239）。
        // 只补满一次并打标；之后玩家掉血、吃食物、死亡都照常按玩家自己的状态算。
        if (Number(p.attrCurveV2 ?? 0) !== 1) {
          p.attrCurveV2 = 1;
          p.hp = r0.maxHp;
          p.mp = r0.maxMp;
          try { world.save(); } catch { /* 落盘失败不阻塞登录 */ }
        }
        ctx.hp = Math.min(p.hp ?? r0.maxHp, r0.maxHp) || r0.maxHp;
        // r310 官服口径：maxMp 是 lv 相关值（官服 lv16 = 1000；我方 lv149 = 1530），
        // 旧代码把 currMp 硬夹到 100 ⇒ 开局蓝条只有 maxMp 的 6%，且技能消耗永远打不出去（官服 currMp=maxMp）。
        ctx.mp = Math.min(p.mp ?? r0.maxMp, r0.maxMp) || r0.maxMp;
        // r369 Batch 19E（P0，19C 根因）：回蓝基线在登录这一刻就建立。
        //   旧实现只有「满蓝」才会写 ctx.mpAt（playerTick 的 else-if），而玩家 tick 是登录 +2s 才起，
        //   登录后 2s 内放过技能就把 mp 打空 ⇒ mpAt 永远 undefined ⇒ steps 恒 0 ⇒ 蓝停在 0。
        //   这里与 playerTick 的兜底（mpRegenStep 返回 now）双保险。
        ctx.mpAt = Date.now();
        // r369 Batch 19E（P0，19D）：存档血蓝必须落在**当前上限内**并回写，避免每次登录都带着越界值。
        //   19D 现场 world.json 是 lv6 / hp=313（旧上限值，客户端一上线血量百分比就 < 80%）。
        //   注：hp 低于上限本身是合法状态（真实掉血），这里只做「越界夹取 + 死亡 0 复原」的落库一致性，
        //   不做强制满血 —— 区分不了「bug 遗留的旧上限值」与「真的残血」，强行满血会掩盖真实伤害。
        if (p.hp !== ctx.hp || p.mp !== ctx.mp) {
          p.hp = ctx.hp;
          p.mp = ctx.mp;
          try { world.save(); } catch { /* 落盘失败不阻塞登录 */ }
        }
        return [
          ...attrsOf(r0, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
          // 第 193 轮：12 个声望点数（net key 10011..10057）。登录 S2C_3 是客户端建 NetData 的
          // 唯一入口，缺这组 key 时 ShengWangShopDlg 的进度条会一直显示 0，直到打怪掉声望才被 S2C_11 补上。
          ...swAttrs(p),
          { key: ATT.currHp, value: String(ctx.hp) },
          { key: ATT.nuQi, value: '100' },
          { key: ATT.currMp, value: String(ctx.mp) },
          // r357 Batch 15A：net_speed(32) 从本地设计值 40 改成官服实测 30.0
          //   （4 段官服 S2C_3 恒为 30.0；客户端 Thing.doAction 用距离/(net_speed/100) 算移动时长）。
          { key: ATT.speed, value: '30.0' },
          // 第 267 轮：角色面板「伤害 x-y / 护甲 z」读的三键，装备真参与后才不是 0-0
          ...combatAttrsOf(p),
          { key: ATT.name, value: p.name },
          // net_mountId(20054)：正在展示的坐骑，缺了角色就不会骑上去
          { key: 20054, value: p.mountShowId ?? '' },
          // 帮派：hasGuild() 就是判 net_guild_id(20002) 是否非空，缺了会当成没帮派
          { key: 20002, value: p.guild?.id ?? '' },
          { key: 20003, value: p.guild?.name ?? '' },
          // 第 189 轮 Batch-B5：可用帮派贡献（262 学技能的花费判定读 net_guild_gongxian）。
          { key: 20001, value: String(p.guild?.members?.find((m) => m.id === p.id)?.gongXian ?? 0) },
          // 第 141 轮：幻化币（NetAttConst net_huanCoin=10023），HuanhuaView 的解锁/幻化消耗读它
          { key: 10023, value: String(p.huanCoin ?? 0) },
          // r322 Stage 2：天赋总点数（net_talent_point=20013）。S2C_3 是客户端建 NetData 的唯一入口，
          // TalentManager.initTalentData 读 netData.getNumber(20013) 当 TotalTalentPointNum，
          // 缺键/恒 0 ⇒ getAllTalentPNum()-spent() <= 0 ⇒ 加点按钮永久灰（天赋界面能开但点不动）。
          { key: 20013, value: String(talentPointsTotal(p)) },
        ];
      })(),
      backageNum: 60,
      // r297 官服对齐：currencies 按官服键序全键下发（28 键，20261124-s1 S2C_3 实测）——
      // 声望系键值走 swPointsOf 真台账；钱包 10002/10004/10201/10202；其余官服占位键补 0。
      currencies: [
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
      ],
      mapId: String(p.mapId), mapX: p.mapX, mapY: p.mapY,
      group: '', gm: process.env.RD_GM === "1" ? 1 : 0, buffs: [],
      roleCreateTime: String(p.createdAt), serverId: 1,
    }, 0, uuid);
    // 第 189 轮：服务器时间同步 S2C_28（毫秒串）。客户端收到即 triggerByOpenDay/triggerByTimeQuJian，
    // 开服天数、时段活动、限时商店都靠它，缺帧就得等别的推送才刷新。
    ctx.send(28, wvIdMsg(), 0, 0);
    // 第 189 轮 Batch-A2：召唤物（眼位宠物）视野 S2C_46。服务端目前没有召唤物实体，如实推一帧空列表
    // （客户端 addEyePets 对 monsterMsgList for 0 次，是合法空态）。
    ctx.push(46, csEyePets([]), 0, 0);
    // 第 189 轮 Batch-A3：邮件列表 S2C_156 YJListInfo。客户端 SocialManager.handleNewMailData 按 mailType
    // 存 mailInfoMap（MailDlg 只从这里取数），登录补一帧，否则「新邮件」红点要等玩家手动打开邮件面板才出现。
    // 两表同形；空箱不发（空 repeated 被 defaults:false 解成 undefined，客户端 concat 会崩）。
    // 156：空邮箱不发（空 repeated 被 defaults:false 解成 undefined，客户端 concat 会崩）
    if ((p.mails ?? []).length) ctx.send(156, ssMailList(1, p.mails ?? []), 0, 0);
    // 沉山·衬衣等级/星级：S2C_3 的类型是 LoginPlayerRes，里面没有 chenyiLvStar 字段（客户端 initChenyi(t.chenyiLvStar)
    // 在登录这一步恒为 undefined），真正生效的是 S2C_563 —— NetClient netFun[563] 调 ChenyiManager.updateChenyi(t)
    // 并 emit CHENYI_ACTIVE，面板与红点都靠它。所以登录后补一帧 563。
    {
      const cs = csInfo(p);
      ctx.send(563, { it1: cs.it1, it2: cs.it2 });
    }
    // ---- 第 189 轮 Batch-A4：登录补推的纯状态帧（红点/大厅/圣痕/春节版本号）----
    // 1362 大厅角色奖励态：客户端 DaTingManager 对 S2C_1362 与 S2C_1363 共用同一 handler，
    // getIsShowRed/getSingDataStatus 都靠 rewardData.list（空表会让 .find 返回 undefined 后取 .intValue 崩）。
    ctx.send(1362, daTingRolePayload(), 0, 0);
    // 570 圣痕列表：客户端 ChenyiManager S2C_570 与 S2C_566 共用 dealMsg_566（e.list 必须有）。
    ctx.send(570, shengHenListPayload(p), 0, 0);
    // 671/674 春节·情人签到红点：Int4StrMsg 四位分别对应签到/惊喜/祝福/兑换，数值取自真实台账
    // （NewYearQianDao/NewYearDuiHuan 等的 buyNum 与已领次数），不造假红点。
    ctx.send(671, a4RedInt4(p, false), 0, 0);
    ctx.send(674, a4RedInt4(p, true), 0, 0);
    // 754 春节内容版本号：客户端 SpringManager.dealMsg_754 写 openVerNum=N.it，未推则活动面板全锁。
    ctx.send(754, a4SpringVer(), 0, 0);
    // 跨服三人竞技场（第 127 轮）：登录补 961 榜 + 970 报名/次数/奖励态。
    // ArenaCrossServerManager.isBaoMing 初值是 -1，ArenaCrossServerView 的 challenge 按钮据此判定
    // 「未报名」，不推 970 会让已报名玩家永远被弹回报名面板。
    ctx.send(961, acRankPayload(ctx, liveCtxs), 0, 0);
    ctx.send(970, acStatusPayload(p.id, true), 0, 0);
    // 佣兵（第 128 轮）：面板顶部好友币/招募次数只由 S2C_1001 写入（ybFriendCoinMax 初值 0），
    // 且 YongbingManager 的 _initMsg 闩要靠首帧 1001 触发客户端补发 1003/1007；
    // 服务端登录就推 1001 + 1003 + 1007，进面板时数据已就位。
    ctx.send(1001, ybInfoPayload(p), 0, 0);
    ctx.send(1003, ybListPayload(p), 0, 0);
    ctx.send(1007, ybRewardPayload(p), 0, 0);
    // 全身幻化（第 143 轮）：客户端只在 ITEM_CHANGE 时发 C2S_699，打开面板本身不发请求，
    // 所以登录必须补推一帧列表，否则 QuanShenHuanhua 的 qsHuanhuaInfos 是空 Map、面板全空。
    ctx.send(699, qsPayload(p), 0, 0);
    // 真实服在角色登录后立刻下发扩展数据；客户端收到 S2C_3 后马上发 8 次 C2S_8，
    // 若 S2C_4 排在背包之后，背包初始化路径会因外观/技能数据缺失而崩溃。
    // 运行时属性只能靠 S2C_11 写进客户端的 playerData.netData：
    // 登录包 S2C_3.attrs 走的是 updateAttrData（只刷新数值字段），
    // 而 setMount()/setDead() 读的是 netData，所以进图前补一帧。
    // 顺序很关键：必须在 S2C_4（doEnterMap → 创建角色节点 → UserModelComp.setMount）之前送达。
    ctx.send(11, {
      id: p.id,
      attrs: [
        { key: 20054, value: p.mountShowId ?? '' }, // net_mountId：坐骑外观
        { key: 5011, value: '0' },                  // net_dead
        { key: 24, value: String(ctx.hp) },         // net_currHp
        { key: 25, value: String(ctx.mp) },         // net_currMp
      ],
    }, 0, 0);
    ctx.bagsAnswered.clear();
    ctx.extPushed = false;
    ctx.versionInfoPushed = false;
    ctx.redAt = Date.now();
    delete ctx.foodHeal;
    // r368 Batch 18Q（P0）：pushFullPlayerSnapshot（S2C_11 + S2C_24）必须排在 loginBatch.pushExtend（S2C_4）之后。
    // 官服 20261124-s1 实测帧序：S2C_3 → S2C_4 → S2C_8 ×11 → S2C_11 → S2C_24（18P 报告 §2）。
    // 排在 S2C_4 之前时，客户端 PlayerAttrChangeManager.setPlayerAttr 首句
    //   if(null==n||null==l)return;（GlobalData.player 只在 S2C_4 里由 NetClient 建）
    // 会把整帧丢掉 ⇒ net_usingEquipIndex(20029) 停在 PlayerData 构造默认值 2 ⇒ 首次开角色面板读空页 bag2
    // ⇒ 紫短裤裸模、装备格全空（18P 真机 02:10 取证）。后移不会丢任何现有能力：原先这两帧本来就全被丢弃。
    // 坐骑仍靠 S2C_3.attrs 的 20054 经 initMainData→parseData 写入，该路径不过 GlobalData.player 守卫。
    pushBuff(ctx, 'pvp_jianshang', -1);
    loginBatch.pushExtend(ctx);
    pushFullPlayerSnapshot(ctx);
    pushRedPoint(ctx);
    if (opts?.viaReconnect && !ctx.roomId) {
      const activeRoom = allRooms().find(
        (r) => (r.launchedAt ?? 0) > 0 && r.mapId === String(p.mapId ?? '') && r.members.some((m) => m.id === p.id),
      );
      if (activeRoom) {
        ctx.roomId = activeRoom.roomId;
        ctx.log(`RECONNECT ROOM RESTORE ${activeRoom.roomId} map=${activeRoom.mapId} player=${p.id}`);
      }
    }
    mpJoin(ctx);
    broadcastArenaRank();
    socialBroadcastOnline(p, true);
}

/**
 * r314：清掉本次 enterRole 的 Stage 1/3 定时器（重入 enterRole / 断线时调用，防泄漏与串帧）。
 * r315：一并清托管相关的两个定时器（`enterRole+8.5s` 的 404 主动推、上限到点自动停）。
 * 注意**不**清 `guaJiInfoServed`：那是「本连接是否已回包」的事实，由 enterRole 显式复位。
 */
function clearLoginTimers(ctx: Ctx) {
  if (ctx.pendingVerInfo) { clearTimeout(ctx.pendingVerInfo); ctx.pendingVerInfo = undefined; }
  for (const t of ctx.pendingBatch ?? []) clearTimeout(t);
  ctx.pendingBatch = undefined;
  // r374 Batch 19J：玩家 Tick 的启动定时器是**连接级**的，必须在断线/重入 enterRole 时清掉。
  //   19J 之前它挂在 scene.timers 上，换图就被连带取消（根因）；现在改由本字段持有，
  //   清理责任回到这里 —— 否则断线后会有一个 2s 后对已关闭 ws 起 tick 的野定时器。
  if (ctx.pendingPlayerTick) { clearTimeout(ctx.pendingPlayerTick); ctx.pendingPlayerTick = undefined; }
  clearGuaJiInfo(ctx);
  clearGuaJiStop(ctx);
}

// 第 224 轮：371 的待处理申请从内存 Map 改为存档台账 PlayerRecord.friendApplyIn（social.ts 统一读写），
// 重启后 377 的 friendShenhelist 仍能看到待处理行；出向申请不重复落库，由对方台账反查避免双写漂移。
/** 380 上下线：只发给把 p 当好友且当前在线的连接；intValue=FriendType.MyFriend=1。 */
function socialBroadcastOnline(p: { id: string }, online: boolean): void {
  for (const c of liveCtxs) {
    if (!c.player || !friendIds(c.player).includes(p.id)) continue;
    c.send(380, { ...(blankResp(380) ?? {}), strValue: p.id, intValue: 1, intValue2: online ? 1 : 0 }, 0, 0);
  }
}

const handlers: Record<number, Handler> = {
  1344: (_d, ctx, uuid) => {
    // r314 Stage 1：C2S_1344 是客户端「冷启动」标记 —— 全客户端只有 ReturnActivityManager._init→initEvent
    // 与 GuideManager._init 两个发送点（单例首次 getInstance 时无条件发，重连不重建单例 ⇒ 重连不发；
    // 回归活动面板开合走 1331/1336/1340/1349，不会误发 1344）。官服 32 连接闭环（去重后口径）：
    // 49>0 ⟺ 出现过 1344，且冷启动 1344 在 enterRole 后 +0.4~0.7s 到达。这里只记账不回推 49：
    // 49 的排定在 enterRole 批（见 enterRole 尾部的 Stage 1 块），锚定 1344 到达后 +500ms
    // （官服实测 1344 → 49 = +0.47~0.51s）。
    noteColdStart(ctx, '1344');
    ctx.send(1344, { it: hgStartType() }, 0, uuid);
  },
  7: (_d, ctx) => {
    ctx.log('C2S_7 (无响应类型)');
    onClientSceneReady(ctx);
  },
  23: (_d, ctx) => ctx.log('C2S_23 (无响应类型)'),

  39: (d, ctx, uuid) => ctx.send(39, { str: String(d?.str ?? '') }, 0, uuid),
  // ---- 第 150 轮：大使馆 DaShiGuan 481/482/483（481 双表、482/483 仅 HOT）----
  1: (d, ctx, uuid) => {
    const accountId = String(d?.accId ?? '');
    // v0.1 D3：ALLOW_ACC 留空=局域网自由建号；非空=仅放行白名单 accId。
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowAcc.length && !allowAcc.includes(accountId)) {
      ctx.log(`auth deny account=${accountId || '-'} (ALLOW_ACC)`);
      return ctx.send(1, null, -4, uuid);
    }
    // Batch 16B：已设密的账号必须带 HTTP 登录/注册拿到的一次性票据（LoginAuthReq.token，
    // 客户端 Patch L 写回隐藏 txtPar 后由官方 onEnterGame 填进 PlatformManager）。未设密的老号不拦，
    // 否则首登设密这条迁移路径就断了。失败回现有 -4 并关闭连接（客户端 LoadingUI 显示登录失败，不重试）。
    if (accountHasPassword(world, accountId) && !ticketlessLoginAllowed()) {
      const rawTicket = String((d as Record<string, unknown> | null)?.['token'] ?? '');
      const sameConn = ctx.accountId === accountId && !!rawTicket && connTickets.get(ctx) === rawTicket;
      if (!sameConn) {
        const chk = consumeLoginTicket(rawTicket, accountId);
        if (!chk.ok) {
          // 红线：只记结论码，绝不打印票据内容。
          ctx.log(`auth deny account=${accountId || '-'} ticket=${chk.code}`);
          ctx.send(1, null, -4, uuid);
          ctx.ws.close(4001, 'login ticket required');
          return;
        }
        connTickets.set(ctx, rawTicket);
      }
    }
    ctx.accountId = accountId;
    const players = world.listByAccount(accountId);
    // 第 282 轮：兜底救出卡在剧情图的存档。剧情看完（plotDone=2）却仍停在 jq1001 的档
    //   （上次在过场里直接杀进程/断线）在登录时按官方落点拉回出生图，否则那块图没有瓦片，永远黑屏。
    for (const pl of players) {
      if (Number(pl.plotDone) === 2 && String(pl.mapId ?? '') === PLOT_MAP) {
        const home = getMap(PLOT_HOME_MAP);
        pl.mapId = PLOT_HOME_MAP;
        pl.x = Number(home?.x ?? pl.x ?? 0);
        pl.y = Number(home?.y ?? pl.y ?? 0);
        world.save();
        ctx.log(`PLOT FIX stuck plot map player=${pl.id} -> ${PLOT_HOME_MAP} at ${pl.x},${pl.y}`);
      }
    }
    const now = Date.now();
    ctx.log(`auth account=${accountId} players=${players.length}`);
    // batch36：openTime 下发真实开服时间（world.openServerTime()，客户端 svrOpenTime←t.openTime），禁 now 恒第 1 天。
    ctx.send(1, { openTime: world.openServerTime(), serverTime: now, players: players.map(authPlayer) }, 0, uuid);
  },

  // C2S_5 ping (IdMsg{str}) -> S2C_5 IdMsg{str: server time}; uuid must echo
  5: (_d, ctx, uuid) => ctx.send(5, { str: String(Date.now()) }, 0, uuid),

  // C2S_2 CreatePlayerReq -> S2C_2 LoginAuthRes with the new role list
  2: (d, ctx, uuid) => {
    if (!ctx.accountId) return ctx.send(2, null, -4, uuid);
    const p = world.create({
      accountId: ctx.accountId,
      name: String(d?.name ?? 'hero'),
      race: Number(d?.race ?? 1),
      vocation: Number(d?.vocation ?? 1),
      sex: Number(d?.sex ?? 1),
    });
    // v0.1 D4：新号默认跳过主线剧情（plotDone=2），S2C_3.lookPlot 直接给 2。
    if (process.env.NEW_ROLE_SKIP_PLOT === '1') {
      p.plotDone = 2;
      world.save();
      ctx.log(`NEW ROLE skip plot ${p.id}`);
    }
    // r363 Batch 18D：创角按官方 CreatePlayerData 落地 —— 新兵套装**直接穿在已穿页**（bag=3）+ 官方默认皮肤。
    // 官方证据（captures/official/20261206-0015-newbie-pal）：S2C_8 weidu=3 是已穿页（12 件槽位唯一，
    // 含 0 主手 / 5 衣服 / 10 裤子），weidu=4 才是装备背包；S2C_24 恒带 {20029:'3'} ⇒ 客户端渲染第 3 页。
    // S2C_1 piFuId = PiFuAdvenData.trueId（圣骑士 PFID0033→PFID00094，法师 PFID0008→PFID00067）。
    // 旧的 NEW_ROLE_STARTER_KIT（E01000001/E00000004 塞 bag=4 等玩家点穿）按 18D 拍板去掉。
    const starter = applyCreatePlayer(p);
    if (starter.skinId) {
      const w = wgEnsure(p);
      const resId = skinResIdOf(starter.skinId);
      w.items[starter.skinId] = { type: WG_SKIN, status: 3, lv: 0, time: 0 };
      w.using[String(WG_SKIN)] = starter.skinId;
      // 选角页/主城整身外观读 waiGuan.using['2']（PiFuData.id）；S2C_1 piFuId 再经 PiFuAdvenData 映射成官服 trueId。
      if (resId) ctx.log(`NEW ROLE skin ${p.id} ${starter.skinId} -> ${resId}`);
    }
    world.save();
    ctx.log(`NEW ROLE starter equip ${p.id} worn(bag=3)=${starter.equips} skin=${starter.skinId || '-'}`);
    ctx.log(`created ${p.id} ${p.name} race=${p.race} voc=${p.vocation}`);
    // 第 189 轮 Batch-B3c：创角请求自带邀请码（CreatePlayerReq.yqm），角色建好后落绑定。
    const yqmCode = String((d as { yqm?: unknown })?.yqm ?? '').trim().toUpperCase();
    if (yqmCode) {
      const inv = dspBindInvite(p, yqmCode, { players: world.allPlayers() });
      ctx.log(`Invite bind ${p.id} code=${yqmCode} -> ${inv.ok ? 'ok:' + String(inv.invitedBy ?? '') : 'reject ' + String(inv.code ?? '') + ' ' + String(inv.reason ?? '')}`);
    }
    const now = Date.now();
    ctx.send(2, {
      openTime: world.openServerTime(), serverTime: now,
      players: world.listByAccount(ctx.accountId).map(authPlayer),
    }, 0, uuid);
  },

  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  3: (d, ctx, uuid) => {
    const rid = String(d?.str ?? '');
    // 第 189 轮：同一角色还有别的在线连接 → 先发 S2C_37（重连握手，客户端回 C2S_38 全量回放）。
    // 只在登录这条路上发；38 再发 37 会 37→38→37 死循环。
    if (rid && ctxsOfPlayer(rid).some((c) => c !== ctx)) ctx.send(37, wvMapChangeRes(), 0, 0);
    return enterRole(ctx, rid, uuid);
  },
  // C2S_35：断线/切后台恢复握手（ReLoginManager 订阅 S2C_37 code==0 后才发 C2S_38 全量恢复）。
  // 先回 S2C_37 并在新 WS 上补齐 ctx.accountId，不提前 enterRole（避免与紧随其后的 C2S_38 双重进入）。
  35: (d, ctx, uuid) => {
    const rid = String(d?.reconnetUseId || ctx.player?.id || '');
    const p = rid ? world.byId(rid) : undefined;
    if (!p) {
      ctx.log(`RELOGIN 35 reject unknown role=${rid}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    // v0.1 D3：重连握手必须与存档归属一致，且同样受 ALLOW_ACC 约束；
    // 客户端 d.accId 只用于一致性校验，绝不作为新的身份来源。
    const owner = String(p.accountId ?? '');
    const claim = String(d?.accId ?? '');
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (claim && claim !== owner) {
      ctx.log(`RELOGIN 35 reject account mismatch claim=${claim} owner=${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (allowAcc.length && !allowAcc.includes(owner)) {
      ctx.log(`RELOGIN 35 reject account=${owner} (ALLOW_ACC)`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    // Batch 16B：断线重连同样验票，否则「跳过 C2S_1 直接发 C2S_35」就是一条绕过路径。
    // 这里用重连口径：已消费的票在 24h 窗口内仍可续用（每次重连滑动续期），未消费的票按 5 分钟票期。
    if (accountHasPassword(world, owner) && !ticketlessLoginAllowed()) {
      const rawTicket = String((d as Record<string, unknown> | null)?.['token'] ?? '');
      const chk = consumeReconnectTicket(rawTicket, owner);
      if (!chk.ok) {
        ctx.log(`RELOGIN 35 reject role=${p.id} ticket=${chk.code}`);
        ctx.send(37, wvMapChangeRes(), -4, uuid);
        ctx.ws.close(4001, 'login ticket required');
        return;
      }
    }
    if (ctx.accountId && ctx.accountId !== owner) {
      ctx.log(`RELOGIN 35 reject cross-account ${ctx.accountId} -> ${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (!ctx.accountId) ctx.accountId = owner;
    ctx.reconnectRoleId = p.id;
    ctx.log(`RELOGIN 35 ok role=${p.id} ${p.name} conn=#${ctx.connId} -> S2C_37`);
    ctx.send(37, wvMapChangeRes(), 0, 0);
  },
  // C2S_38：ReLoginManager.requestResetData() 回调帧；重放 enterRole(viaReconnect=true，不推 S2C_49) 后再回 ack。
  38: (d, ctx, uuid) => {
    const rid = String(d?.str || ctx.player?.id || ctx.reconnectRoleId || '');
    enterRole(ctx, rid, 0, { viaReconnect: true });
    ackCode(ctx, 38, ctx.player ? 0 : -4, uuid);
  },


  // C2S_22 ReliveReq{type}：客户端复活面板按钮（0=原地复活 / 其他=付费/回城）
  // 客户端 ReliveBianQiangDlg.sendRelive 用 sendMsgCallBack 发，回调按 uuid 匹配，
  // 所以响应必须回显请求 uuid，否则面板不会关闭。
  41: (d, ctx, uuid) => {
    const r = pmCrossLogin41(d, true);
    if (!r.ok) { ctx.log('B6 41 reject ' + String(r.reason)); return ackCode(ctx, 41, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ackCode(ctx, 41, 0, uuid);
    ctx.log('B6 41 cross-login ok hot=true');
  },
};

export function registerAuth(deps: AuthDeps): void {
  PLOT_HOME_MAP = deps.PLOT_HOME_MAP;
  ackCode = deps.ackCode;
  liveCtxs = deps.liveCtxs;
  equipLvOf = deps.equipLvOf;
  pushFullPlayerSnapshot = deps.pushFullPlayerSnapshot;
  pushBuff = deps.pushBuff;
  loginBatch = deps.loginBatch;
  pushRedPoint = deps.pushRedPoint;
  broadcastArenaRank = deps.broadcastArenaRank;
  b4Commit = deps.b4Commit;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  noteColdStart = deps.noteColdStart;
  world = deps.world;
  onClientSceneReady = deps.onClientSceneReady;
  registerHandlers(handlers, 'modules/auth.ts');
}

// P5-1：clearLoginTimers/socialBroadcastOnline 仍被 index 的连接关闭路径调用，
// 以文件末尾 export 保持两个函数声明行逐字不变。
export { clearLoginTimers, socialBroadcastOnline };
