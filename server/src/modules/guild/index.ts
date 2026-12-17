import { addDiamondSpent } from '../../core/spend.ts';
// 公会模块（148 个 C2S 号：创建/申请/职位、捐献、公会龙 GuildLong、矿战、公会战房间、仓库、日志）。
//
// 纯逻辑在 guild.ts（成员/职位/申请台账）、guildlong.ts（公会龙场景）、guildmine.ts（矿战）、
// guildwar.ts（公会战房间）、store.ts（guild 存档结构）；本文件只保留「取字段 + 回执 + 落库」的接线。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerGuildHandlers(deps) 注入。
// 导出名不叫 registerGuild：index.ts 已经从 guildsync.ts 引入了同名函数（会重复声明）。
import { type Handler, type ReqBody, type Ctx } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { b4CorssServerIdsRes } from '../shared/misc/b4misc.ts';
import { firstFreeSlot } from '../../core/bagslot.ts';
import { fgEnsureInitialForge } from '../shared/equip/forgeinitial.ts';
// r377 Batch 19K：公会仓一键取回的藏品道具入包后要补推 S2C_84 状态。
import { pushCardItemCount } from '../bag_equip/index.ts';
import { bfSceneActorOf } from '../shared/activity/bfscene.ts';
import { ATT } from '../../core/attrs.ts';
import { fbFreeConsume } from '../shared/fuben/fbfree.ts';
import {
  addGuildLog,
  donateDayOf,
  donateRowOf,
  guildDonate,
  guildInfoPayload,
  guildUpLv,
  memberBuilder,
  newGuild,
} from './guild.ts';
import {
  ga1119Apply,
  ga1123Apply,
  ga1123Resp,
  ga187Check,
  ga187NormalizeReq,
  ga187Resp,
} from './guildact.ts';
import {
  gbAward,
  gbBox,
  gbEnterGate,
  gbListBody,
  gbMapState,
  gbSummon,
} from './guildboss.ts';
import {
  gbAccBody,
  gbLogBody,
  gbMapIdOf,
  gbRankBody,
} from './guildbossharm.ts';
import {
  guildLogPayload,
  guildLongInfoPayload,
  guildLongReadyPayload,
  guildWarDetailPayload,
} from './guildinfo.ts';
import {
  jinTieListPayload,
  jtInfoPayload,
  jtRowOf,
  jtSend,
  myJinTieListPayload,
} from './guildjintie.ts';
import {
  glAddPartner,
  glBuffInfoPayload,
  glBuffUp,
  glCfg,
  glDmgReset,
  glEmptyRoom,
  glEnsureRoom,
  glJoin,
  glKick,
  glKickPartner,
  glQuit,
  glRankPayload,
  glReady,
  glRoomId,
  glRoomListPayload,
  glRoomOf,
  glRoomPayload,
  glSceneOfMap,
  glSetPartnerProgram,
  glStart,
  glTeamPlayers,
  type GlScene,
} from './guildlong.ts';
import {
  gmBuildCtx,
  gmCancelSign,
  gmClaimHof,
  gmHofPayload,
  gmInfoPayload,
  gmMonthActive,
  gmMonthMapId,
  gmPlayerRankPayload,
  gmRankPayload,
  gmSchedulePayload,
  gmSeasonListPayload,
  gmSeasons,
  gmSign,
  gmSignupPlayersPayload,
  gmSkillsPayload,
  gmWeekMapId,
} from './guildmine.ts';
import { gmBattleLogPayload, gmEndPayload } from './guildminehex.ts';
import { guildMoTaLogPayload } from './guildmotamore.ts';
import { motaHarmGuildRankPayload, motaHarmPlayerRankPayload } from './guildmotarank.ts';
import {
  gsCreateGate,
  gsGradePayload,
  gsGradePlan,
  gsInviteAnswer,
  gsNameCheck,
  gsOneKeyPick,
  gsOneKeyThresholdOf,
  gsSkillKnown,
  gsSkillUpPayload,
  gsSkillUpgradePlan,
} from './guildskill.ts';
import {
  allGuilds,
  applyToGuild,
  approveIntoGuild,
  cancelApply,
  dropGuild,
  findGuild,
  guildListBody,
  guildPeers,
  quitGuild,
  registerGuild,
} from './guildsync.ts';
import {
  ultBossInfoPayload,
  ultBuffPayload,
  ultBuffRecordPayload,
  ultBuffUp,
  ultClaim,
  ultLeftMs,
  ultRankPayload,
  ultReady,
  ultRoomListPayload,
  ultSkillProgram,
} from './guildult.ts';
import {
  gwAccPayload,
  gwActivityPayload,
  gwAssignLane,
  gwAutoAllocate,
  gwBattleFieldPayload,
  gwBattleLogPayload,
  gwBoxPayload,
  gwChallenge,
  gwCombatLogListOf,
  gwCrossRankPayload,
  gwDatePayload,
  gwEmptyState,
  gwFightResultPayload,
  gwGuildRankPayload,
  gwJoinPayload,
  gwLaneSlots,
  gwLeaderArrayPayload,
  gwMaybeStartBattle,
  gwOpenBox,
  gwPartnersPayload,
  gwPlayerArrayPayload,
  gwRankOfScore,
  gwRankPayload,
  gwRemoveFromTeam,
  gwResultPayload,
  gwRoster,
  gwServerPayload,
  gwSetTeamSlot,
  gwSign,
  gwStateOf,
  gwTeamsOf,
  gwTick,
  gwUnassignLane,
} from './guildwar.ts';
import {
  hexAction,
  hexBattleStart,
  hexChangeSkill,
  hexCommonInfoPayload,
  hexMapInfoPayload,
  hexMarkListPayload,
  hexMarkOp,
  hexSelectSkill,
  hexSkillPayload,
} from '../hex/hexfield.ts';
import {
  hexBattleLogPayload,
  hexBuzhenSave,
  hexMoveStart,
  hexPartnersPayload,
  hexSpeedUp,
} from '../hex/hexmove.ts';
import {
  hexArrivalPayload,
  hexBombPayload,
  hexDamagedBuildingPayload,
  hexEnterFrames,
  hexLeavePayload,
  hexLogPayload,
  hexPlayerInfoPayload,
} from '../hex/hexpush.ts';
import { getMap } from '../../core/maps.ts';
import { motaTargetPayload } from '../shared/guild/mota.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import { P } from '../../core/proto-adapter.ts';
import { ssGuildInvitesOf } from '../shared/social/socialstate.ts';
import { type PlayerRecord } from '../../core/store.ts';
import { lmFlagValidate } from '../tbc/tbcminigame.ts';
import {
  ztChallengeOne,
  ztChallengePayload,
  ztClaimCard,
  ztClaimChallenge,
  ztClaimLicheng,
  ztClaimTaskReward,
  ztJiachengPayload,
  ztLichengPayload,
  ztResetTalents,
  ztRewardPayload,
  ztRoleListPayload,
  ztSummary,
  ztTalentPayload,
  ztUpgradeTalent,
} from './zhantuan.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 15 个字段（register 参数类型；纯类型，零运行时）。 */
type GuildDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'broadcastGuildState'
  | 'consumeItems'
  | 'countItem'
  | 'ctxsOfPlayer'
  | 'dailyPush'
  | 'enterMapAt'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'guildViews'
  | 'liveCtxs'
  | 'pushAttrs'
  | 'pushGoldAll'
  | 'pushItemStock'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此逐字不变。 */
let ackCode = null as unknown as GuildDeps['ackCode'];
let broadcastGuildState = null as unknown as GuildDeps['broadcastGuildState'];
let consumeItems = null as unknown as GuildDeps['consumeItems'];
let countItem = null as unknown as GuildDeps['countItem'];
let ctxsOfPlayer = null as unknown as GuildDeps['ctxsOfPlayer'];
let dailyPush = null as unknown as GuildDeps['dailyPush'];
let enterMapAt = null as unknown as GuildDeps['enterMapAt'];
let grantFwItem = null as unknown as GuildDeps['grantFwItem'];
let grantSignItems = null as unknown as GuildDeps['grantSignItems'];
let guildViews = null as unknown as GuildDeps['guildViews'];
let liveCtxs = null as unknown as GuildDeps['liveCtxs'];
let pushAttrs = null as unknown as GuildDeps['pushAttrs'];
let pushGoldAll = null as unknown as GuildDeps['pushGoldAll'];
let pushItemStock = null as unknown as GuildDeps['pushItemStock'];
let world = null as unknown as GuildDeps['world'];

const handlers: Record<number, Handler> = {
  // ---- 聊天（CHANNEL_TAG: 0 当前/1 世界/2 分组/3 公会/4 私聊/5 全部/6 市场）----
  // C2S_351 LiaotianReq 用 sendMsgCallBack，必须回显 uuid；世界频道广播给所有在线连接。
  232: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(232, uuid);
    const gid = String(d?.strValue ?? '');
    const apply = Number(d?.intValue ?? 0) === 1;
    const g = findGuild(gid);
    if (!g) return ctx.ack(232, uuid);
    if (apply) applyToGuild(g, p); else cancelApply(g, p.id);
    world.save();
    ctx.ack(232, uuid);
    broadcastGuildState(gid, ctx);
    ctx.log(`GUILD ${apply ? 'APPLY' : 'CANCEL'} ${p.name} -> ${gid}`);
  },
  // 253 IntStrMsg{intValue:autoOnly, strValue:名字} → BangPaiListResp{list}
  253: (d, ctx, uuid) => {
    const body = guildListBody(allGuilds(), String(d?.strValue ?? ''), Number(d?.intValue ?? 0) === 1);
    ctx.send(253, body, 0, uuid);
    ctx.log(`GUILD LIST n=${body.list.length} filter=${String(d?.strValue ?? '')}`);
  },
  // 233 帮派信息
  233: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    ctx.send(233, guildInfoPayload(p), 0, uuid);
    ctx.log(`GUILD INFO ${p.guild ? p.guild.name : '(无帮派)'}`);
  },
  // 237 Str2Msg：没帮派时是「创建」（strValue=帮派名, strValue2=公告）；
  //     已有帮派时 GuildInfoView.onSave 发的是「改公告」（strValue=公告, strValue2=guildId）
  237: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const a = String(d?.strValue ?? '');
    const b = String(d?.strValue2 ?? '');
    if (p.guild) {
      p.guild.notice = a;
      addGuildLog(p.guild, 'bangpai_126', `${p.name}`);
      world.save();
      ctx.send(233, guildInfoPayload(p), 0, uuid);
      ctx.send(234, { otherCount: 0, lv: p.guild.lv, info: p.guild.notice, money: String(p.guild.money) }, 0, 0);
      ctx.log(`GUILD NOTICE ${a}`);
      broadcastGuildState(p.guild.id, ctx);
      return;
    }
    p.guild = newGuild(p, a, b);
    registerGuild(p.guild);
    world.save();
    ctx.send(233, guildInfoPayload(p), 0, uuid);
    ctx.send(234, { otherCount: 0, lv: p.guild.lv, info: p.guild.notice, money: String(p.guild.money) }, 0, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }] }, 0, 0);
    ctx.log(`GUILD CREATE ${p.guild.name} id=${p.guild.id}`);
  },
  // 240 成员列表（intValue = 贡献类型，0 周 / 1 总，客户端自己按类型读 weekCount/allCount）
  240: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const g = p.guild;
    const list = g ? g.members.map(memberBuilder) : [];
    ctx.send(240, {
      time: String(Math.floor(Date.now() / 1000)),
      list,
      Information: [],
    }, 0, uuid);
    ctx.log(`GUILD MEMBERS n=${list.length} type=${Number(d?.intValue ?? 0)}`);
  },
  // 250 申请列表（第 221 轮：列表为空时整帧不发——空 repeated 编码 0 字节 ⇒ 客户端 body=null，
  // dealMsg_250 的 0==t 分支里 e.list 会抛 TypeError；空列表由 S2C_233 的 list 字段承载，那里 0 字节字段解码为 []）
  250: (_d, ctx, _uuid) => {
    const list = ctx.player?.guild?.applies ?? [];
    if (!list.length) { ctx.log('GUILD APPLY LIST empty (no frame)'); return; }
    ctx.send(250, { list }, 0, _uuid);
  },
  // 251 IntStrs{id:0 同意 / 1 拒绝, strs:[申请者id]}
  249: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    // r349 Batch 11C P0：入会设置权限——FamilyPurviewData rank1/rank2 才有 249；
    // 客户端入口 GuildApplyListDlg 只从「审批」页（rank<3 可见）打开。越权回 S2C_20 错误。
    const me249 = g.members.find((m) => m.id === p.id);
    if (!me249 || me249.rank > 2) {
      ctx.log(`GUILD SET DENY by ${p.name} rank=${me249?.rank ?? '-'}`);
      return ctx.send(20, { errorNum: -1, param: ['只有会长/副会长可以修改入会设置'] }, 0, uuid);
    }
    g.auto = Number(d?.it1 ?? 0);
    g.limitLv = Number(d?.it2 ?? 10);
    world.save();
    ctx.send(249, { it1: g.auto, it2: g.limitLv }, 0, uuid);
    ctx.log(`GUILD SET auto=${g.auto} limitLv=${g.limitLv}`);
  },
  // 239 IntMsg{it:10002 绑金 / 10004 绑钻} 捐献
  // r318 Stage 2a（r290 §5 P0-3）：数值/每日次数/资金上限全部改由 Familydonateitem + FamilyConstData.maxMoney 驱动，
  //   写死的 DONATE_COST{1000,100} / DONATE_CONTRIB{100,200} 与「无每日次数、无资金上限」已删。
  //   顺手修掉 P1-10：客户端 GuildJuanXianUI 按表显示「捐 500 / +50」，此前服务端扣 1000 / 给 100。
  //   TH008（公会捐献 1 次）在这里推进 —— 与 P0-3 同一条链路，一起验。
  239: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const r = guildDonate(p, d?.it, Date.now());
    if (!r.ok) {
      const why = r.reason === 'day-limit' ? '今日捐献次数已用完' : r.reason === 'currency' ? '货币不足' : '参数错误';
      ctx.log(`GUILD 239 reject reason=${r.reason} used=${r.used ?? '-'}/${r.limit ?? '-'} player=${p.name}`);
      return ctx.send(20, { errorNum: -1, param: [why] }, 0, uuid);
    }
    const row = r.row!;
    addGuildLog(g, 'bangpai_e170', `${p.name},${row.count},${row.type},${g.money}`);
    // r318 Stage 2a：TH008 日常进度（Familydonateitem 捐献成功 = 1 次）
    dailyPush(ctx, 'donate');
    world.save();
    ctx.ack(239, uuid);
    ctx.send(234, { otherCount: 0, lv: g.lv, info: g.notice, money: String(g.money) }, 0, 0);
    ctx.send(11, {
      id: p.id,
      attrs: [{ key: 20002, value: g.id }, { key: 20003, value: g.name }, { key: 20001, value: String(r.gongXian ?? 0) }, { key: ATT.money, value: String(p.money) }, { key: ATT.gold, value: String(p.gold) }],
    }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD DONATE ${row.type} cost=${row.count} contribute=${row.contribute} money=${p.money} gold=${p.gold} guildMoney=${g.money} used=${r.used}/${r.limit}`);
  },
  // 第 186 轮：238（无包体）帮派升级 —— 扣帮派资金（FamilyUpLv.cost）、lv+1，成功后回 IntStrMsg{intValue:1, strValue:新资金}
  // 并给同帮在线成员各推一帧 238（客户端 GuildInfoView / GuildUpLvUI 的 refreshLv 只认 code=0 且 intValue==1）。
  238: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p || !p.guild) return ackCode(ctx, 238, -1, uuid);
    // r349 Batch 11C P0：升级权限——FamilyPurviewData rank1/rank2 才有 238；
    // 客户端同口径（GuildInfoView refreshJob：rank>2 隐藏 guildup_upBtn）。越权回 -1（无 resp 改动）。
    const me238 = p.guild.members.find((m) => m.id === p.id);
    if (!me238 || me238.rank > 2) {
      ctx.log(`GUILD 238 up-lv DENY by ${p.name} rank=${me238?.rank ?? '-'}`);
      return ackCode(ctx, 238, -1, uuid);
    }
    const r = guildUpLv(p);
    if (!r.ok) {
      ackCode(ctx, 238, -1, uuid);
      ctx.log('GUILD 238 up-lv reject reason=' + String(r.reason ?? '') + ' lv=' + String(p.guild.lv) + ' money=' + String(p.guild.money));
      return;
    }
    world.save();
    const body = { intValue: 1, strValue: String(r.money ?? 0) };
    ctx.send(238, body, 0, uuid);
    for (const c of guildPeers(liveCtxs, p.guild.id, [ctx])) c.push(238, body, 0, 0);
    ctx.log('GUILD 238 up-lv lv=' + String(r.lv) + ' money=' + String(r.money));
  },
  // 258 捐献日志 JuanxianResp{money, count[Int2Msg], list[Int2StrMsg]}
  258: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!g) return ctx.send(258, { money: '0', count: [{ it1: 10002, it2: 0 }, { it1: 10004, it2: 0 }], list: [{ strValue: p?.name ?? '冒险者', intValue: 0, intValue2: 10002 }] }, 0, uuid);
    const don = g.donate ?? { money: 0, gold: 0 };
    // r318 Stage 2a：剩余次数 = Familydonateitem.everyCount - 当日已捐（此前写死 MAX=5，与表的 10/8 不符）
    const day = donateDayOf(g, Date.now());
    const left = (type: number) => {
      const row = donateRowOf(type);
      if (!row) return 0;
      const used = Number(day.counts[String(row.id)] ?? 0);
      return Math.max(0, row.everyCount - used);
    };
    ctx.send(258, {
      money: String(g.money),
      count: [{ it1: 10002, it2: left(10002) }, { it1: 10004, it2: left(10004) }],
      list: [{ strValue: p?.name ?? '冒险者', intValue: don.money * 1000, intValue2: 10002 }],
    }, 0, uuid);
    ctx.log(`GUILD DONATE LOG money=${don.money} gold=${don.gold} left=${left(10002)}/${left(10004)}`);
  },
  // 259 捐献排行 Str2MsgList{list:[{strValue:名字, strValue2:贡献}]}
  259: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const list = g
      ? g.members.map((m) => ({ strValue: m.name, strValue2: String(m.tatalContributor) }))
      : [{ strValue: p?.name ?? '冒险者', strValue2: '0' }];
    ctx.send(259, { list: list.length ? list : [{ strValue: '冒险者', strValue2: '0' }] }, 0, uuid);
  },
  // 263 IntMsg{it:0 全部} 帮派动态 GuildLogInfo{list[GuildLog]}
  263: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const list = (g?.log ?? []).slice(0, 30);
    ctx.send(263, { list: list.length ? list : [{ eventId: 'bangpai_126', eventParam: `${Date.now()}`.slice(0, 13) + ',帮派已创建' }] }, 0, uuid);
    ctx.log(`GUILD LOG n=${list.length}`);
  },
  // 248 退出帮派（无响应体，成功后推 233 + 属性清空）
  248: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p?.guild) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const g = p.guild;
    const gid = g.id;
    const name = g.name;
    const empty = quitGuild(g, p);
    if (empty) dropGuild(gid);
    world.save();
    if (!empty) broadcastGuildState(gid, ctx);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: '' }, { key: 20003, value: '' }] }, 0, 0);
    ctx.log(`GUILD QUIT ${name} empty=${empty}`);
  },
  // 264 推送消息（与 356 共用形状，客户端登录后拉取，空 repeated 会编码 0 字节）
  // 264 帮派频道历史（客户端 ChatManager 进游戏且 hasGuild 时发 C2S_264，guild 变化时也发）。
  // 第 228 轮去伪造：原实现硬编码一条 senderId:'sys' 的「欢迎回来，帮派频道已开启。」，
  // 会被 _handleGuildChatHistroy 当真消息写进玩家聊天历史。现在只回本进程真实发生过的该帮派消息，
  // 没有就回 code=-1（客户端回调 if(0==e) 直接跳过）。
  265: (_d, ctx, uuid) => {
    const p = ctx.player;
    // 第 189 轮 Batch-A3：S2C_255 BangPaiListResp「邀请我入会的帮派列表」。
    // GuildInviteListDlg 只从这里取数据（同意时回 C2S_254{intValue:1,strValue:id}），
    // 而邀请记录挂在公会对象上（guild.ts:48 的 g.invites 存被邀请人 id），故扫全量公会。
    // 没有邀请时不发：空 repeated 在 defaults:false 下解成 undefined，客户端遍历直接崩。
    if (p) {
      try {
        const inv = ssGuildInvitesOf(p.id, allGuilds());
        if (inv.list.length) ctx.send(255, inv, 0, uuid);
      } catch (e) {
        ctx.log('GUILD 255 fail ' + String(e));
      }
    }
    // 客户端 respProtoMap 里没有 265，任何载荷都解不出来；回 ack 让回调结束即可
    ctx.ack(265, uuid);
  },
  // 266 帮派技能：OLD IntStrMsgList{list:[IntStrMsg{intValue,strValue}]}；
  // HOT 1.0.482 BattlefrontTeam{partnerIds:[Int2StrMsg{strValue,intValue,intValue2}]}。
  // GuildSkillsViewUI.onShowSkillInfo / GuildManager.onGetSkillRed 都读 t.partnerIds，
  // 以 strValue 作技能 id、intValue 作等级、intValue2 作品阶；默认 OLD 路径逐字节不变。
  266: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const sk = g?.skills ?? {};
    const gr = g?.skillGrades ?? {};
    const list = Object.entries(sk).map(([id, lv]) => ({ intValue: lv, strValue: id }));
    const rows = list.length ? list : [{ intValue: 0, strValue: '1' }];
    // 第 189 轮 Batch-B5：intValue2 是技能品阶（283 升阶写 g.skillGrades），客户端存进 listGrade；
    // 恒发 0 会让升阶后重开面板又显示 0 阶。
    ctx.send(266, { partnerIds: rows.map((r) => ({ strValue: r.strValue, intValue: r.intValue, intValue2: Number(gr[r.strValue] ?? 0) || 0 })) }, 0, uuid);
    ctx.log(`GUILD SKILLS n=${list.length}`);
  },
  // 267 一键申请入会（无响应体，GuildListView.autoGo）
  267: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (p && !p.guild) {
      const g = allGuilds().find((x) => (x.auto ?? 1) === 1 && !x.members.some((m) => m.id === p.id));
      if (g && applyToGuild(g, p)) {
        world.save();
        broadcastGuildState(g.id, ctx);
      }
    }
    ctx.ack(267, uuid);
    ctx.log('GUILD AUTO APPLY');
  },
  // 269 摧毁装备 IdMsg{str:uuid}
  269: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return;
    const g = p.guild;
    const src = g?.store?.find((x) => x.uuid === id) ? 'store' : 'bag';
    const it = src === 'store' ? g!.store!.find((x) => x.uuid === id) : p.items.find((x) => x.uuid === id);
    if (!it) return ctx.send(20, { errorNum: -1, param: ['物品不存在'] }, 0, uuid);
    if (src === 'store') g!.store = g!.store!.filter((x) => x.uuid !== id);
    else p.items = p.items.filter((x) => x.uuid !== id);
    world.save();
    ctx.ack(269, uuid);
    ctx.send(10, { addList: [], delList: [{ uuid: id, currIndexX: src === 'store' ? 0 : Number(it.bag ?? 0), currIndexY: it.slot ?? 0 }], uptList: [], operate: 1 }, 0, 0);
    if (src === 'bag') pushCardItemCount(ctx, p, it.tempId);
    ctx.log(`DESTROY ${it.tempId} from ${src}`);
  },
  // 270 帮派仓库列表 ItemsResp{weidu, items[]}
  270: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const items = (g?.store ?? []).map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i }));
    ctx.send(270, { weidu: 0, items }, 0, uuid);
    ctx.log(`GUILD STORE LIST n=${items.length}`);
  },
  // 271 召唤帮派 Boss IntStrMsg{intValue:1 帮派资金 / 0 绑钻, strValue:mapId}
  //     第 257 轮：从纯回显改成真扣费 + 真状态（见 server/src/guildboss.ts 头部诚实边界）。
  //     成功推 274 让客户端重画列表；失败只回 code=-1 并记 reason（客户端只判 code）。
  271: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 271, -1, uuid);
    // kind 必须先归一：guildboss.gbSummon 里 `intOf(payKind,0)===1 ? 1 : 0`，若这里用原始值判分支，
    // 客户端传 intValue=2 就会「扣绑钻却推 233（帮派资金）」。
    const kind = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const r = gbSummon(p, kind, d?.strValue);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 271 reject ${r.reason} map=${String(d?.strValue ?? '-')} pay=${kind}`);
      return ackCode(ctx, 271, -1, uuid);
    }
    world.save();
    if ((r.cost ?? 0) > 0) {
      // 帮派资金走 231/283 的 S2C_233 口径；绑钻是玩家货币，走 10003/10004（CURRENCY_KEYS ⇒ S2C_15）
      if (kind === 1) ctx.send(233, guildInfoPayload(p), 0, 0);
      else pushAttrs(ctx, p.id, [{ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) }], 0);
    }
    ctx.send(271, { intValue: kind, strValue: r.id ?? '' }, 0, uuid);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 271 summon ${r.id} pay=${kind} cost=${r.cost ?? 0} money=${p.guild?.money ?? 0} gold=${p.gold}`);
  },
  // 272 开帮派宝箱 IdMsg{str:mapId}
  //     第 257 轮：从「回显一张刷新帧」改成真扣帮派资金 + 真发 box 阶梯奖励
  //     （GuildBossData.box 第 n 项的 cost 从 guild.money 扣，itemId 入包，最多 maxChest 个）。
  272: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 272, -1, uuid);
    const r = gbBox(p, d?.str);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 272 reject ${r.reason} map=${String(d?.str ?? '-')} need=${r.cost ?? 0} money=${p.guild?.money ?? 0}`);
      return ackCode(ctx, 272, -1, uuid);
    }
    if (r.boxItem) grantFwItem(ctx, r.boxItem, 1);
    world.save();
    ctx.send(272, { str: r.id ?? '' }, 0, uuid);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 272 box ${r.id} cost=${r.cost ?? 0} item=${r.boxItem ?? '-'} money=${p.guild?.money ?? 0}`);
  },
  // ===== 第 189 轮 Batch-B5：建会 / 接受邀请 / 技能升级 / 仓库一键取回 / 技能升阶 =====
  // 231 IdMsg{str:帮派名}：建会。两表 req 都有、resp 都没有 → 只 ack（客户端 code==0 后自己再发 233）。
  // 门槛取 FamilyConstData：createLv(等级) / createCost(非绑钻石，走 p.gold=10003) / rollFreeCount(名字字数)。
  231: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 231, -1, uuid);
    if (p.guild) return ackCode(ctx, 231, -1, uuid);
    const gate = gsCreateGate(p.lv, p.gold ?? 0);
    const nm = gsNameCheck(String(d?.str ?? ''), gate.maxChars);
    if (!nm.ok) { ctx.log('GUILD CREATE reject name ' + nm.reason); return ackCode(ctx, 231, -1, uuid); }
    if (!gate.ok) { ctx.log('GUILD CREATE reject gate ' + gate.reason + ' lv=' + p.lv + ' gold=' + (p.gold ?? 0)); return ackCode(ctx, 231, -1, uuid); }
    if (allGuilds().some((g) => g.name === nm.name)) { ctx.log('GUILD CREATE reject dup ' + nm.name); return ackCode(ctx, 231, -1, uuid); }
    p.gold = Math.max(0, (p.gold ?? 0) - gate.cost);
    addDiamondSpent(p, gate.cost);
    p.guild = newGuild(p, nm.name, '');
    p.guild.skills = {};
    p.guild.skillGrades = {};
    const me0 = p.guild.members.find((m) => m.id === p.id);
    if (me0) me0.gongXian = 0;
    registerGuild(p.guild);
    world.save();
    ackCode(ctx, 231, 0, uuid);
    pushGoldAll(ctx, p, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }, { key: 20001, value: '0' }] }, 0, 0);
    addGuildLog(p.guild, 'bangpai_126', p.name);
    ctx.log('GUILD CREATE ' + p.guild.name + ' id=' + p.guild.id + ' cost=' + gate.cost);
  },
  // 254 IntStrMsg{intValue:1 同意 / 0 拒绝, strValue:帮派 id}：两表 resp 都没有 → 只 ack。
  254: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 254, -1, uuid);
    const gid = String(d?.strValue ?? '');
    const act = gsInviteAnswer(d?.intValue);
    if (!act || !gid) return ackCode(ctx, 254, -1, uuid);
    const g = allGuilds().find((x) => x.id === gid);
    if (!g || !(g.invites ?? []).some((iv) => iv.id === p.id)) {
      ctx.log('GUILD INVITE ANSWER reject ' + gid + ' ' + String(act) + ' (无邀请)');
      return ackCode(ctx, 254, -1, uuid);
    }
    g.invites = (g.invites ?? []).filter((iv) => iv.id !== p.id);
    if (act === 'reject') {
      world.save();
      ctx.log('GUILD INVITE ANSWER reject ' + g.name);
      return ackCode(ctx, 254, 0, uuid);
    }
    if (p.guild) return ackCode(ctx, 254, -1, uuid);
    approveIntoGuild(g, p);
    p.guild.skills ??= {};
    p.guild.skillGrades ??= {};
    const me1 = p.guild.members.find((m) => m.id === p.id);
    if (me1 && me1.gongXian === undefined) me1.gongXian = 0;
    world.save();
    ackCode(ctx, 254, 0, uuid);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }, { key: 20001, value: String(me1?.gongXian ?? 0) }] }, 0, 0);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: p.guild.members.map(memberBuilder), Information: [] }, 0, 0);
    addGuildLog(p.guild, 'bangpai_e169', p.name);
    broadcastGuildState(p.guild.id, ctx);
    ctx.log('GUILD INVITE ANSWER accept ' + p.guild.name + ' by ' + p.name);
  },
  // 262 IdMsg{str:技能 id} → IntStrMsg{strValue:技能 id, intValue:新等级}。
  // 花费取 FamilySkillCfg「当前等级那一行」：costContribute 扣可用贡献（20001），costItem 扣道具。
  262: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 262, -1, uuid);
    const sid = String(d?.str ?? '');
    if (!gsSkillKnown(sid)) return ackCode(ctx, 262, -1, uuid);
    g.skills ??= {};
    const cur = Number(g.skills[sid] ?? 0) || 0;
    const plan = gsSkillUpgradePlan(sid, cur, g.lv);
    const me2 = g.members.find((m) => m.id === p.id);
    if (me2 && me2.gongXian === undefined) me2.gongXian = 0;
    if (!plan.ok) { ctx.log('GUILD SKILL 262 reject ' + sid + ' ' + String(plan.reason) + ' lv=' + cur + ' guildLv=' + g.lv); return ackCode(ctx, 262, -1, uuid); }
    const have = Number(me2?.gongXian ?? 0) || 0;
    if (plan.contribute > 0 && have < plan.contribute) { ctx.log('GUILD SKILL 262 reject contrib have=' + have + ' need=' + plan.contribute); return ackCode(ctx, 262, -1, uuid); }
    if (plan.items.length && !consumeItems(p, plan.items)) { ctx.log('GUILD SKILL 262 reject items'); return ackCode(ctx, 262, -1, uuid); }
    if (plan.contribute > 0 && me2) me2.gongXian = have - plan.contribute;
    g.skills[sid] = plan.nextLv;
    world.save();
    ctx.send(262, gsSkillUpPayload(sid, plan.nextLv), 0, uuid);
    if (me2) pushAttrs(ctx, p.id, [{ key: 20001, value: String(me2.gongXian ?? 0) }], 0);
    if (plan.items.length) ctx.send(10, { addList: [], delList: [], uptList: [], operate: 1 }, 0, 0);
    ctx.log('GUILD SKILL UP ' + sid + ' ' + cur + '->' + plan.nextLv + ' contrib=' + plan.contribute + ' gongXian=' + String(me2?.gongXian ?? '-'));
  },
  // 282 IntMsg{it:筛选下标}：帮派仓库一键取回。
  // 下标按 ConstantData.oneKeyGuildFliter=20,40,60,80,100,120,140,-1，-1 表示不限。
  282: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 282, -1, uuid);
    g.store ??= [];
    const threshold = gsOneKeyThresholdOf(Number(d?.it ?? 0));
    const r = gsOneKeyPick(g.store, threshold);
    if (!r.pick.length) { ctx.log('GUILD STORE 282 nothing threshold=' + threshold); return ackCode(ctx, 282, 0, uuid); }
    const addList: Array<Record<string, unknown>> = [];
    for (const it of r.pick) {
      const slot = firstFreeSlot(p.items, 0);
      const got = { ...it, bag: 0, slot } as never as { forgeAttr?: unknown[]; forgeScore?: number[] };
      fgEnsureInitialForge(got as never);
      p.items.push(got as never);
      addList.push({ tempId: it.tempId, uuid: it.uuid, count: it.count ?? 1, currIndexX: 0, currIndexY: slot, isBind: 1, ...(got.forgeAttr?.length ? { forgeAttr: got.forgeAttr } : {}), ...(got.forgeScore?.length ? { forgeScore: got.forgeScore } : {}) });
    }
    g.store = r.keep;
    world.save();
    ackCode(ctx, 282, 0, uuid);
    ctx.send(10, { addList, delList: [], uptList: [], operate: 1 }, 0, 0);
    // r377 Batch 19K：公会仓可能存着藏品道具（mainType===13），一键取回后补推 S2C_84 状态。
    const cardIds = new Set<string>();
    for (const it of r.pick) {
      const tid = String(it.tempId ?? '');
      if (tid && !cardIds.has(tid)) { cardIds.add(tid); pushCardItemCount(ctx, p, tid); }
    }
    ctx.send(270, { weidu: 0, items: g.store.map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i })) }, 0, 0);
    ctx.log('GUILD STORE 282 take=' + r.pick.length + ' keep=' + r.keep.length + ' threshold=' + threshold);
  },
  // 283 IdMsg{str:技能 id} → IntStrMsg{strValue:技能 id, intValue:新品阶}。
  // 门槛与花费取 GuildSkillUpGradeData[grade+1]：skillLv 是当前技能等级下限，cost=I0030097,100;10002,1000。
  283: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 283, -1, uuid);
    const sid = String(d?.str ?? '');
    if (!gsSkillKnown(sid)) return ackCode(ctx, 283, -1, uuid);
    g.skills ??= {};
    g.skillGrades ??= {};
    const curLv = Number(g.skills[sid] ?? 0) || 0;
    const curGrade = Number(g.skillGrades[sid] ?? 0) || 0;
    const plan = gsGradePlan(curGrade, curLv);
    if (!plan.ok) { ctx.log('GUILD GRADE 283 reject ' + sid + ' ' + String(plan.reason) + ' grade=' + curGrade + ' lv=' + curLv); return ackCode(ctx, 283, -1, uuid); }
    const items = plan.items.filter((x) => /^[A-Za-z]/.test(x.tempId));
    let needMoney = 0;
    let needGold = 0;
    for (const x of plan.items) {
      if (/^[A-Za-z]/.test(x.tempId)) continue;
      if (x.tempId === '10001' || x.tempId === '10002') needMoney += x.count;
      else if (x.tempId === '10003' || x.tempId === '10004') needGold += x.count;
    }
    if (needMoney > (p.money ?? 0)) { ctx.log('GUILD GRADE 283 reject money need=' + needMoney + ' have=' + p.money); return ackCode(ctx, 283, -1, uuid); }
    if (needGold > (p.gold ?? 0)) { ctx.log('GUILD GRADE 283 reject gold need=' + needGold + ' have=' + p.gold); return ackCode(ctx, 283, -1, uuid); }
    if (items.length && !consumeItems(p, items)) { ctx.log('GUILD GRADE 283 reject items'); return ackCode(ctx, 283, -1, uuid); }
    if (needMoney > 0) p.money -= needMoney;
    if (needGold > 0) { p.gold -= needGold; addDiamondSpent(p, needGold); }
    g.skillGrades[sid] = plan.nextGrade;
    world.save();
    ctx.send(283, gsGradePayload(sid, plan.nextGrade), 0, uuid);
    const attrs: Array<{ key: number; value: string }> = [];
    if (needMoney > 0) attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });
    if (needGold > 0) attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });
    if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
    ctx.log('GUILD GRADE UP ' + sid + ' ' + curGrade + '->' + plan.nextGrade + ' money=' + needMoney + ' gold=' + needGold);
  },
  // 273 帮派 Boss 伤害奖励领取 IdMsg{str:mapId}（客户端 respProtoMap[273]=IdMsg，不是 ArenaRankInfo）
  //     第 257 轮：从纯回显改成真结算 —— 击杀 + 本周未领 + 周贡献达 awardsCondition 才发 GuildBossData.awards，
  //     发完把该 Boss 复位成未召唤（guild.boss[id] 只留 claim 周键）。失败一律 code=-1，客户端只判 code。
  273: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 273, -1, uuid);
    const r = gbAward(p, d?.str);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 273 reject ${r.reason} map=${String(d?.str ?? '-')} short=${r.cost ?? 0}`);
      return ackCode(ctx, 273, -1, uuid);
    }
    let granted = 0;
    for (const [itemId, n] of r.items ?? []) if (grantFwItem(ctx, itemId, n)) granted += 1;
    world.save();
    // 273 的响应体只有 IdMsg.str；客户端拿到 code==0 会重发 274 重画（宝箱/战报状态一起翻新）。
    ctx.send(273, { str: r.id ?? '' }, 0, uuid);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 273 award ${r.id} items=${granted}/${(r.items ?? []).length} gongXian=${p.guild?.members?.find((m) => m.id === p.id)?.gongXian ?? 0}`);
  },
  // 275 帮派 Boss 伤害排行 ArenaRankInfo{arenaRankPlayer[], myRank, myScore}
  //     第 145 轮：榜单改由 server/src/guildbossharm.ts 统一合成（自己 + 两个伙伴，行内带伤害分与完整
  //     ViewPlayer），让 GuildBossHarmDlg 的伤害列、276 战报、281 详情三处数值一致且可反查。
  275: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str);
    // 未登录兜底不带 maxRank（旧表 ArenaRankInfo 无该字段）
    if (!p) return ctx.send(275, { arenaRankPlayer: [], myRank: 1, myScore: 0 }, -1, uuid);
    const body = gbRankBody(p, mapId);
    ctx.send(275, body, 0, uuid);
    ctx.log(`GUILD BOSS RANK ${mapId} n=${body.arenaRankPlayer.length} my=${body.myScore}`);
  },
  // 276 帮派 Boss 战报 BangPaiBossLog{logs[{name,intValue,int2Value}]}：客户端 logs.reverse()，必须 >= 1 行
  276: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str);
    if (!p) return ctx.send(276, null, -1, uuid);
    const body = gbLogBody(p, mapId);
    ctx.send(276, body, 0, uuid);
    ctx.log(`GUILD BOSS HARM LOG ${mapId} n=${body.logs.length}`);
  },
  // 281 帮派 Boss 角色伤害详情 AccPlayerInfo{playerInfo[], id, longValue[]}：
  //     longValue 与 playerInfo 等长（GuildRoleDlg 在 isShowHurt 时无条件读 i.hurt.toString()）
  281: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str1);
    const want = String(d?.str2 ?? '');
    if (!p) return ctx.send(281, { playerInfo: [], id: want, longValue: [] }, -1, uuid);
    const body = gbAccBody(p, mapId, want);
    ctx.send(281, body, 0, uuid);
    ctx.log(`GUILD BOSS HARM ROLE ${mapId} want=${want || '-'} id=${body.id} hurt=${body.longValue[0]}`);
  },
  // 274 帮派 Boss 列表 BangPaiBossListResp{bossInfo[]}
  //     第 257 轮：旧实现返回一条写死的 {mapId:'m1003'}，而客户端 renderBossItem 用 N.getData(GuildBossData,
  //     i.mapId) 反查配置行、再读 s.needDamage 算进度条 ⇒ getData 拿不到 'm1003' 直接抛
  //     「Cannot read properties of undefined (reading 'needDamage')」。现在逐 GuildBossData 行出真状态，
  //     mapId = 配置 id（fbp001…），与 271/272/273 的入参完全同一套键。
  274: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(274, { bossInfo: [] }, -1, uuid);
    const body = gbListBody(p);
    ctx.send(274, body, 0, uuid);
    ctx.log(`GUILD BOSS LIST n=${body.bossInfo.length} on=${body.bossInfo.filter((x) => x.enable === 1).length} money=${p.guild?.money ?? 0}`);
  },
  // ---- 玩家菜单（第 77 轮，client-hot/PlayerMenuManager.ts）----
  // 25 Str2Msg{strValue:serverId, strValue2:playerId} → ViewPlayer：
  //    客户端 lookOtherPlayer 的 sendMsgCallBack 要求 code==0 且载荷非空，才弹 OtherRoleInfo。
  241: (d, ctx, uuid) => changeGuildRank(ctx, 241, uuid, String(d?.strValue ?? ''), Number(d?.intValue ?? 0)),
  // 245 Id2Msg{str1:目标id, str2:帮派id} 转让会长（doMenu 按钮 20 → changeGuildPos(id) 不带职位 → 走 245）
  245: (d, ctx, uuid) => changeGuildRank(ctx, 245, uuid, String(d?.str1 ?? d?.strValue ?? ''), 4),
  // 243 Str2Msg{strValue:目标id, strValue2:帮派id} 踢人（PlayerMenuManager.outGuild，会长确认后发）
  243: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const id = String(d?.strValue ?? '');
    if (!p || !g || !id) return ctx.ack(243, uuid);
    const me = g.members.find((m) => m.id === p.id);
    const tgt = g.members.find((m) => m.id === id);
    if (!me || me.rank !== 1 || !tgt || tgt.id === p.id) {
      ctx.log(`GUILD KICK reject ${id || '(empty)'} by ${p.name} rank=${me?.rank ?? '-'}`);
      return ctx.ack(243, uuid);
    }
    const name = tgt.name;
    g.members = g.members.filter((m) => m.id !== id);
    g.applies = (g.applies ?? []).filter((a) => a.id !== id);
    g.invites = (g.invites ?? []).filter((x) => x.id !== id);
    const rec = world.byId(id);
    if (rec) rec.guild = undefined;
    addGuildLog(g, 'bangpai_126', `踢出成员${name}`);
    world.save();
    ctx.ack(243, uuid);
    // 被踢的人若在线上：清掉他自己的帮派引用，刷一次 233（空帮派）+ 属性清空
    for (const c of liveCtxs) {
      if (c.player?.id !== id) continue;
      c.player.guild = undefined;
      c.send(233, guildInfoPayload(c.player), 0, 0);
      c.send(11, { id: c.player.id, attrs: [{ key: 20002, value: '' }, { key: 20003, value: '' }] }, 0, 0);
    }
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD KICK ${name} by ${p.name} members=${g.members.length}`);
  },
  // 256 IdMsg{str:目标玩家id} 邀请入会（PlayerMenuManager.inviteJoinGuild）
  //     受邀人收到的是 S2C_235 IntMsg{it}＝邀请数（GuildManager.dealMsg_235 写 familyApply 亮红点）
  256: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const id = String(d?.str ?? '');
    if (!p || !g || !id) return ctx.ack(256, uuid);
    const me = g.members.find((m) => m.id === p.id);
    const tgt = world.byId(id);
    if (!me || me.rank > 3 || !tgt || tgt.guild || tgt.id === p.id) {
      ctx.log(`GUILD INVITE reject ${id} by ${p.name} rank=${me?.rank ?? '-'} targetGuild=${tgt?.guild?.id ?? '-'}`);
      return ctx.ack(256, uuid);
    }
    g.invites ??= [];
    if (!g.invites.some((x) => x.id === id)) {
      g.invites.push({ id: tgt.id, name: tgt.name, lv: tgt.lv, vocation: tgt.vocation, zhanli: zhanliOf(tgt) });
    }
    world.save();
    ctx.ack(256, uuid);
    for (const c of liveCtxs) if (c.player?.id === id) c.send(235, { it: g.invites.length }, 0, 0);
    ctx.log(`GUILD INVITE ${tgt.name} -> ${g.name} n=${g.invites.length}`);
  },
  // 247 弹劾会长（PlayerMenuManager.tanhe，空请求体）→ IdMsg{str:帮派id}
  //     会长自己点会失败（code!=-1）；其他成员每人一票，记在 g.impeach.votes
  247: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const me = g.members.find((m) => m.id === p.id);
    if (me && me.rank === 1) {
      ctx.log(`GUILD TANHE reject self-leader ${p.name}`);
      return ctx.send(247, null, -1, uuid);
    }
    g.impeach ??= { votes: [], startAt: Date.now() };
    g.impeach.startAt ??= Date.now();
    if (!g.impeach.votes.includes(p.id)) g.impeach.votes.push(p.id);
    addGuildLog(g, 'bangpai_126', `${p.name}发起弹劾投票`);
    world.save();
    ctx.send(247, { str: g.id }, 0, uuid);
    ctx.log(`GUILD TANHE ${g.name} votes=${g.impeach.votes.length}/${g.members.length}`);
  },
  // ---- 公会战（第 80 轮，HOT 表 GuildWar 家族 1101–1122；契约见 docs/guild-war-hot.md）----
  // 三处客户端硬约束：①1101.guildRank 必须是 GongHuiZhanData 的行号（GuildBattleItem.setData
  // 立刻 getData(GongHuiZhanData, guildRank).rankName，不判空）；②1108/1111 的 myServerId 必须形如
  // s1（GuildDuiJueDlg.onShowGuildInfo 走 match(/s(\d+)/)[1]）；③1103 槽位里的玩家必须在 279
  // 名册内（GuildPlayerBuZhenDlg → GuildManager.getPlayerInfo 只查 roleInfo，唯一写入点是 279）。
  279: (d, ctx, uuid) => {
    const p = ctx.player;
    const reqId = String(d?.str ?? "");
    if (!p) return ctx.send(279, { playerInfo: [], id: reqId, longValue: [] }, -1, uuid);
    ctx.send(279, gwAccPayload(p, reqId), 0, uuid);
    ctx.log("GUILD WAR ROSTER " + p.name + " req=" + (reqId || "-") + " n=" + gwRoster(p).length);
  },
  // 1101 活动信息（IdMsg{str guildId} → GuildActivityInfo）：顺带推进阶段（报名够人转战斗、超时/次数用尽结算）
  1101: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      ctx.send(1101, gwActivityPayload(null, gwEmptyState(), 0), 0, uuid);
      return ctx.log("GUILD WAR ACTIVITY no-guild id=" + String(d?.str ?? "-"));
    }
    let changed = gwTick(p, st);
    if (gwMaybeStartBattle(st, p.guild?.members.length ?? 0)) changed = true;
    if (changed) world.save();
    ctx.send(1101, gwActivityPayload(p, st, p.guild?.members.length ?? 1), 0, uuid);
    ctx.log("GUILD WAR ACTIVITY " + st.guildId + " phase=" + st.phase + " sign=" + st.signPlayers.length + " star=" + st.star + " score=" + st.rankScore);
  },
  // 1102 报名（IntMsg{it} → JoinGuildWarInfo）：it=0 公会报名（会长/副会长，自己同时入列）、it=1 玩家报名
  1102: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1102, gwJoinPayload(null, gwEmptyState()), -1, uuid);
    const isGuildSign = Number(d?.it ?? 0) === 0;
    const me = p.guild?.members.find((m) => m.id === p.id);
    const isLeader = me?.rank === 1 || me?.rank === 2;
    if (isGuildSign && !isLeader) {
      ctx.send(1102, gwJoinPayload(p, st), -1, uuid);
      return ctx.log("GUILD WAR SIGN reject guild-sign not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
    }
    if (!gwSign(p, st, isGuildSign)) {
      ctx.send(1102, gwJoinPayload(p, st), -1, uuid);
      return ctx.log("GUILD WAR SIGN reject " + p.name + " guildSign=" + isGuildSign + " phase=" + st.phase + " settled=" + st.settled);
    }
    const started = gwMaybeStartBattle(st, p.guild?.members.length ?? 0);
    world.save();
    ctx.send(1102, gwJoinPayload(p, st), 0, uuid);
    broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR SIGN " + p.name + " guildSign=" + isGuildSign + " n=" + st.signPlayers.length + " phase=" + st.phase + (started ? " BATTLE-STARTED" : ""));
  },
  // 1103 我的队伍（IdMsg{str playerId} → GuildPlayerArray）：3 lane × 3 slot，空槽必须发 playerId:""
  1103: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1103, null, -1, uuid);
    const teams = gwTeamsOf(p);
    ctx.send(1103, gwPlayerArrayPayload(p, teams), 0, uuid);
    ctx.log("GUILD WAR MY TEAM " + p.name + " req=" + String(d?.str ?? "-") + " filled=" + teams.flat().filter(Boolean).length);
  },
  // 1104 我方队伍增删（Int3StrMsg{intValue 1 放/0 删, intValue2 lane, intValue3 slot, strValue playerId}；无 resp → 空 ack）
  1104: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(1104, uuid);
    const add = Number(d?.intValue ?? 0) === 1;
    const pid = String(d?.strValue ?? "");
    const lane = Math.min(2, Math.max(0, Number(d?.intValue2 ?? 0)));
    const slot = Math.min(2, Math.max(0, Number(d?.intValue3 ?? 0)));
    const ok = add ? gwSetTeamSlot(p, lane, slot, pid) : gwRemoveFromTeam(p, pid);
    if (ok) world.save();
    ackCode(ctx, 1104, ok ? 0 : -1, uuid);
    ctx.send(1103, gwPlayerArrayPayload(p, gwTeamsOf(p)), 0, 0);
    ctx.log("GUILD WAR TEAM " + (add ? "SET" : "DEL") + " " + p.name + " pid=" + (pid || "-") + " lane=" + lane + " slot=" + slot + " ok=" + ok);
  },
  // 1105 会长布阵（无 req → GuildLeaderArray）：4 条 lane 的槽位数来自 GongHuiZhanData.guildPKJobCount
  1105: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1105, null, -1, uuid);
    ctx.send(1105, gwLeaderArrayPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR LEADER ARRAY " + st.guildId + " lanes=" + gwLaneSlots(gwRankOfScore(st.rankScore)).join(",") + " sign=" + st.signPlayers.length);
  },
  // 1106 会长布阵增删（Int3StrMsg；无 resp → 空 ack + 1105 刷新）
  1106: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.ack(1106, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (!(me?.rank === 1 || me?.rank === 2)) {
      ackCode(ctx, 1106, -1, uuid);
      return ctx.log("GUILD WAR LANE reject not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
    }
    const add = Number(d?.intValue ?? 0) === 1;
    const pid = String(d?.strValue ?? "");
    const teamId = Number(d?.intValue2 ?? 0);
    const slot = Number(d?.intValue3 ?? 0);
    const ok = add ? gwAssignLane(p, st, teamId, slot, pid) : gwUnassignLane(st, pid);
    if (ok) world.save();
    ackCode(ctx, 1106, ok ? 0 : -1, uuid);
    ctx.send(1105, gwLeaderArrayPayload(p, st), 0, 0);
    broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR LANE " + (add ? "SET" : "DEL") + " " + p.name + " pid=" + (pid || "-") + " lane=" + teamId + " slot=" + slot + " ok=" + ok);
  },
  // 1107 一键布阵（req/resp 都没有 → 空 ack + 1105 刷新）
  1107: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ackCode(ctx, 1107, -1, uuid);
    if (p && st) {
      const me = p.guild?.members.find((m) => m.id === p.id);
      if (me?.rank === 1 || me?.rank === 2) {
        const n = gwAutoAllocate(p, st);
        world.save();
        ctx.send(1105, gwLeaderArrayPayload(p, st), 0, 0);
        ctx.log("GUILD WAR AUTO-ALLOCATE " + p.name + " placed=" + n);
      } else {
        ctx.log("GUILD WAR AUTO-ALLOCATE reject not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
      }
    }
    ctx.ack(1107, uuid);
  },
  // 1108 进入战场（无 req → EnterBattleFieldInfo）：只读视图，结算由 1109 挑战次数/超时驱动
  1108: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1108, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    ctx.send(1108, gwBattleFieldPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR BATTLEFIELD " + st.guildId + " phase=" + st.phase + " teams=" + st.signPlayers.length + " myStar=" + st.star);
  },
  // 1109 发起挑战（Int3Str3Msg → GuildCrossRankList）：战斗期计一次挑战，次数用尽立即结算整轮
  1109: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1109, null, -1, uuid);
    const target = String(d?.strValue ?? "");
    const r = gwChallenge(p, st);
    if (r.ok) world.save();
    // 1113 与 1109 的先后不能换：客户端 dealMsg_1109 → onGuildTZSuccess 会立刻 showDlg(GuildBattleView)
    // 并播放 guildPKComList（只由 dealMsg_1113 写入），晚到就播空。
    if (r.ok && st.logs.length > 0) {
      const payload = gwCombatLogListOf(st, (id) => world.byId(id));
      for (const c of ctxsOfPlayer(p.id)) c.push(1113, payload, 0, 0);
      ctx.log('GUILD WAR 1113 push ' + p.name + ' logs=' + payload.logInfo.length);
    }
    ctx.send(1109, gwCrossRankPayload(p, st), r.ok ? 0 : -1, uuid);
    if (r.settled) broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR CHALLENGE " + p.name + " target=" + (target || "-") + " ok=" + r.ok + " n=" + st.challenges + " settled=" + st.settled + " star=" + st.star);
  },
  // 1110 单场战果详情（IdMsg{str logId} → GuildWarFightResult）
  1110: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    const logId = String(d?.str ?? "");
    if (!p || !st) {
      return ctx.send(1110, { battleType: 0, resultType: 0, itemList: [], id: logId, pkTime: 0, detail: [] }, -1, uuid);
    }
    ctx.send(1110, gwFightResultPayload(p, st, logId), 0, uuid);
    ctx.log("GUILD WAR FIGHT RESULT " + (logId || "-") + " logs=" + st.logs.length);
  },
  // 1111 战报（IntMsg{it} 0 进攻 / 1 防守 → GuildWarBattleLog）
  1111: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    const tab = Number(d?.it ?? 0) === 1 ? 1 : 0;
    if (!p || !st) return ctx.send(1111, null, -1, uuid);
    ctx.send(1111, gwBattleLogPayload(p, st, tab), 0, uuid);
    ctx.log("GUILD WAR BATTLE LOG " + st.guildId + " tab=" + tab + " n=" + st.logs.filter((l) => l.battleType === tab).length);
  },
  // 1114 个人战功榜（无 req → GuildWarPlayerRankInfo）
  1114: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      // 第253轮补漏：个人战功榜拒绝帧空壳 body→null（与 1103/1105/1109/1111/1115 同构）；探针与客户端均只在 code=0 读 body
      return ctx.send(1114, null, -1, uuid);
    }
    const body = gwRankPayload(p, st);
    ctx.send(1114, body, 0, uuid);
    ctx.log("GUILD WAR PLAYER RANK " + st.guildId + " n=" + body.guildWarRankPlayer.length + " myRank=" + body.myRank);
  },
  // 1115 公会段位榜（无 req → GuildWarRankInfo）
  1115: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1115, null, -1, uuid);
    const body = gwGuildRankPayload(p, st);
    ctx.send(1115, body, 0, uuid);
    ctx.log("GUILD WAR GUILD RANK " + st.guildId + " myRank=" + body.myRank + " star=" + st.star);
  },
  // 1116 宝库（无 req → GuildWarBoxList）：休战期（已结算）才 isBoxOpen=1
  1116: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1116, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    ctx.send(1116, gwBoxPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR BOX " + st.guildId + " opened=" + st.boxesOpened + " isBoxOpen=" + (st.settled ? 1 : 0));
  },
  // 1117 开宝库（IntMsg{it 格子下标}；无 resp → 空 ack + 1116 刷新）
  1117: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (p && st) {
      const got = gwOpenBox(p, st, Number(d?.it ?? 0));
      if (got) {
        world.save();
        ctx.send(1116, gwBoxPayload(p, st), 0, 0);
        ctx.log("GUILD WAR BOX OPEN " + p.name + " idx=" + got.index + " tempId=" + got.itemInfo.tempId + " x" + got.itemInfo.count);
      } else {
        ctx.log("GUILD WAR BOX OPEN reject " + p.name + " idx=" + Number(d?.it ?? 0) + " opened=" + st.boxesOpened + " settled=" + st.settled);
      }
    }
    ctx.ack(1117, uuid);
  },
  // 第 187 轮：1112 公会战战报详情（IdMsg{str:战报 id} → GuildWarFightDetailList）
  // 数据源是 gwState.logs（1104 挑战结算时写入的 attacker/defender/Zhanli/pkTime），不是凭空造行；
  1112: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1112, -1, uuid);
    const body = guildWarDetailPayload(p, d?.str);
    ctx.send(1112, body, 0, uuid);
    ctx.log("GUILD WAR 1112 detail " + p.name + " req=" + String(d?.str ?? "-") + " n=" + body.detail.length);
  },
  // 1118 伙伴选择（无 req → GuildWarPartners）：与 279 同源，选中即可塞进 1104 的槽位
  1118: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1118, null, -1, uuid);
    const body = gwPartnersPayload(p);
    ctx.send(1118, body, 0, uuid);
    ctx.log("GUILD WAR PARTNERS " + p.name + " n=" + body.players.length);
  },
  // 客户端回调是 (extra, payload, code)，只用 code==0，所以只能 ackCode。
  // 伙伴 id 目录取 gwRoster(p)（1118 下发的就是自己 + 两个 '-hbN' 伙伴）。
  1119: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1119, -1, uuid);
    const roster = gwRoster(p).map((v) => v.playerMsg.id);
    const r = ga1119Apply(p, d, undefined, roster);
    if (!r.ok) {
      ctx.log("GUILD HUOBAN 1119 reject " + r.code + " " + r.reason + " partner=" + (r.partnerId || '-') + " idx=" + r.idx);
      return ackCode(ctx, 1119, r.code, uuid);
    }
    world.save();
    ackCode(ctx, 1119, 0, uuid);
    ctx.log("GUILD HUOBAN 1119 " + p.name + " " + r.partnerId + " -> " + r.idx);
  },
  1120: (_d, ctx, uuid) => {
    const body = gwDatePayload();
    ctx.send(1120, body, 0, uuid);
    ctx.log("GUILD WAR DATE phase=" + body.currentPhase + " n=" + body.guildWarDateInfo.length);
  },
  // 1121 跨服列表（无 req → GuildServerList）
  1121: (_d, ctx, uuid) => {
    const body = gwServerPayload();
    ctx.send(1121, body, 0, uuid);
    ctx.log("GUILD WAR SERVER n=" + body.serverInfo.length);
  },
  // intValue 是实际等级(80/100/120/150)，合法集由 GongHuiZhanConstData.diffPercentLv 派生。
  // 客户端回调是空函数，回执只作留痕。
  1123: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1123, -1, uuid);
    const r = ga1123Apply(p, d);
    if (!r.ok) {
      ctx.log("GUILD DUIJUE 1123 reject " + r.code + " " + r.reason + " lv=" + r.level + " target=" + (r.targetId || '-') + " svr=" + (r.serverId || '-'));
      return ctx.send(1123, ga1123Resp(r), r.code, uuid);
    }
    world.save();
    ctx.send(1123, ga1123Resp(r), 0, uuid);
    ctx.log("GUILD DUIJUE 1123 " + p.name + " lv=" + r.level + " idx=" + r.levelIndex + " target=" + r.targetId + "@" + r.serverId);
  },
  1122: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1122, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    const body = gwResultPayload(p, st);
    ctx.send(1122, body, 0, uuid);
    ctx.log("GUILD WAR RESULT " + st.guildId + " settled=" + st.settled + " star=" + st.star + " score=" + st.rankScore);
  },
  // 277 帮派 Boss 地图页（无请求体 → BangPaiBossMap）：currHp 按公会等级取 GuildBossData 行
  // r320 Stage 1（拍板 4）：277 改读该公会自己的真实台账 —— 旧实现用 guildBossMapBody(lv)
  // 恒返回满血/满宝箱，且倒计时走 copyscene 的全局 eventDeadlines['gboss:<rowId>']，
  // 公会 A 的场次窗口会被公会 B 复用（跨公会串扰）。现在 currHp = bossHp - slot.dmg、
  // surplusBoxNum = maxChest - slot.box、lefttime 按 `guildId:rowId` 独立记账。
  277: (_d, ctx, uuid) => {
    const p = ctx.player;
    const lv = Number(p?.guild?.lv ?? 0) || 0;
    const mapId = String(p?.mapId ?? '') || undefined;
    // 未进 Boss 图时按「当前图 → 兜底第一行」取；进了 fbp00X 就精确到那张图
    const body = gbMapState(p, mapId);
    ctx.send(277, body, 0, uuid);
    ctx.log("GUILD BOSS MAP lv=" + lv + " hp=" + body.currHp + " box=" + body.boxNum
      + " surplus=" + body.surplusBoxNum + " left=" + body.lefttime);
  },
  // 第 120 轮：1405/1407 个人伤害榜 — GuildMoTaJinJiDlg / GuildMoTaRankDlg onShowPersonRank
  1405: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1405, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  1407: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1407, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  // 第 120 轮：1406/1408 公会伤害榜 — onShowGuildRank（players 必须真 ViewPlayer）
  1406: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1406, motaHarmGuildRankPayload(ctx.player, views), 0, uuid); },
  1408: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1408, motaHarmGuildRankPayload(ctx.player, views), 0, uuid); },
  // 第 121 轮：1410 公会战日志（RiZhiDlg，本公会行 id 必须等于客户端 guildInfo.guildId）
  1410: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1410, guildMoTaLogPayload(ctx.player, views), 0, uuid); },
  // 第 121 轮：1425 个人伤害详情（GuildMoTaDataDlg，复用 R120 个人榜 builder）
  1425: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1425, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  // 1427 目标追踪（IntStrMsg{intValue 1 开始/2 结束, strValue playerId} → Int2StrMsg{intValue=x, intValue2=y}）
  1427: (d, ctx, uuid) => {
    const p = ctx.player;
    const targetId = String(d?.strValue ?? '');
    const mode = Number(d?.intValue ?? 1);
    let x = ctx.px;
    let y = ctx.py;
    let fromScene = false;
    if (mode === 1 && targetId) {
      // 第 103 轮：先认「有活连接的同一目标」（魔塔 / 公会队友，坐标以连接上的实时位置为准），
      // 没有活连接（例如战场里的合成佣兵）才落到前线战场场景坐标。
      // 反过来写会让魔塔队友被战场里的同名残留 actor 抢走坐标（第 103 轮验收 mota 就是这样红的）。
      const live = guildPeers(liveCtxs, p?.guild?.id ?? '', [ctx]).find((c) => String(c.player?.id ?? '') === targetId);
      if (live) {
        // 用存档坐标（mapX/mapY）而不是连接上的 px/py：战场里 1163 只更新 mapX/mapY 与场景 actor，
        // 连接上的 px/py 会停留在登录时的位置（第 103 轮全量验收 bfscene 的「1427 坐标与 1159 一致」就是这样红的）。
        const lp = (live.player ?? {}) as { mapX?: number; mapY?: number };
        x = Number.isFinite(lp.mapX) ? Number(lp.mapX) : live.px;
        y = Number.isFinite(lp.mapY) ? Number(lp.mapY) : live.py;
      } else {
        const sceneHit = p ? bfSceneActorOf(p, targetId) : null;
        if (sceneHit) {
          x = sceneHit.x;
          y = sceneHit.y;
          fromScene = true;
        }
      }
    }
    ctx.send(1427, motaTargetPayload(x, y, targetId), 0, uuid);
    ctx.log('MOTA TARGET ' + (p?.name ?? '-') + ' mode=' + mode + ' target=' + (targetId || '-') + ' -> ' + x + ',' + y + (fromScene ? ' bf' : ''));
  },
  // ==== 第 84 轮：公会长队（1622–1638）与公会终极 Boss（1802–1818，编号 +800 同构）====
  // 语义与客户端硬约束见 server/src/guildlong.ts 顶部；房态变化统一由 glXxxReq 里的
  // broadcastGuildLong(guildId, scene, ctx) 扇出 S2C_1633 / S2C_1813。
  1622: (d, ctx, uuid) => glRoomReq('long', 1622, d, ctx, uuid),
  1624: (d, ctx, uuid) => glPartnerReq('long', 1624, d, ctx, uuid, true),
  1625: (d, ctx, uuid) => glPartnerReq('long', 1625, d, ctx, uuid, false),
  1627: (d, ctx, uuid) => glJoinReq('long', 1627, d, ctx, uuid),
  1628: (d, ctx, uuid) => glQuitReq('long', 1628, d, ctx, uuid),
  1629: (d, ctx, uuid) => glKickReq('long', 1629, d, ctx, uuid),
  1631: (d, ctx, uuid) => glStartReq('long', 1631, d, ctx, uuid),
  1633: (d, ctx, uuid) => glRoomReq('long', 1633, d, ctx, uuid),
  1634: (d, ctx, uuid) => glAroundReq('long', 1634, d, ctx, uuid),
  1637: (_d, ctx, uuid) => {
    const p = ctx.player;
    // 未登录连接没有 player → count 必须兜底 0，否则 countItem 读 null.items 抛错、整帧发不出去
    ctx.send(1637, glBuffInfoPayload('long', p, (t) => (p ? countItem(p, t) : 0)), 0, uuid);
  },
  // ==== 第 139 轮：长队剩余 5 号（1626 伙伴方案 / 1630 准备 / 1632 房间列表 / 1638 Buff 升级 / 1639 排行榜）====
  1626: (d, ctx, uuid) => {
    const pid = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const ok = glSetPartnerProgram('long', ctx.player, pid, idx);
    ackCode(ctx, 1626, ok ? 0 : -1, uuid);
    ctx.log('GUILD LONG PARTNER PROGRAM ' + (ctx.player?.name ?? '-') + ' partner=' + (pid || '-') + ' idx=' + idx + ' ok=' + ok);
  },
  1630: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = glReady('long', p);
    ackCode(ctx, 1630, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      broadcastGuildLong(String(p?.guild?.id ?? ''), 'long', ctx);
      broadcastGuildRoomDetail(String(p?.guild?.id ?? ''), 'long', 'room', ctx);
    }
    ctx.log('GUILD LONG READY ' + (p?.name ?? '-') + ' room=' + String(d?.roomId ?? '-') + ' ok=' + r.ok + ' reason=' + r.reason + ' ready=' + (r.room?.ready.length ?? 0));
  },
  1632: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = p ? glRoomOf('long', p) ?? glEnsureRoom('long', p) : null;
    const body = glRoomListPayload(p, room, guildViews(ctx));
    ctx.send(1632, body, 0, uuid);
    ctx.log('GUILD LONG ROOM LIST ' + (p?.name ?? '-') + ' rooms=' + body.room.length + ' map=' + String(d?.mapId ?? '-'));
  },
  1638: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = glBuffUp('long', p, String(d?.str ?? ''), (t) => countItem(p as PlayerRecord, t), (need) => consumeItems(p as PlayerRecord, need));
    // r393 Batch 20R（P0）：**扣了料必须落库**。glBuffUp 里 consume() 已扣 p.items、台账也推了一档，
    //   改前这里只 ack + push(1637)，全仓 83 条扣费 handler 里唯一缺 world.save() 的一条 ⇒
    //   内存里白得一级 Buff（后续任意 save 就把它写成既成事实），重启又变成「材料扣了却没升级」。
    if (r.ok) world.save();
    ackCode(ctx, 1638, r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(1637, glBuffInfoPayload('long', p, (t) => countItem(p as PlayerRecord, t)), 0, 0);
    ctx.log('GUILD LONG BUFF ' + (p?.name ?? '-') + ' ' + (r.from || '-') + '->' + (r.to || '-') + ' ok=' + r.ok + ' reason=' + r.reason + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : '-'));
  },
  1639: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1639, glRankPayload(p, guildViews(ctx)), 0, uuid);
    ctx.log('GUILD LONG RANK ' + (p?.name ?? '-') + ' guild=' + (p?.guild?.name ?? '-') + ' lv=' + (p?.guild?.lv ?? 0));
  },
  // 第 187 轮：公会信息三号 1621 长队信息 / 1641 准备倒计时 / 1773 助守日志（server/src/guildinfo.ts）
  // 1621 GuildLongInfo{status,endTime,rank[]}：GuildBossDlg.onShowGuildLong → GuildLongItem.setData，
  // endTime 必须毫秒时间戳、rank[] 不能为空（客户端 rankPage.setData 直接遍历）。
  1621: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1621, -1, uuid);
    const views = guildViews(ctx);
    // guildViews 不含请求者自身（内部排除 [ctx]），榜单要能看到自己，这里补一条。
    if (!views.some((v) => String((v.playerMsg as Record<string, unknown> | undefined)?.id ?? '') === String(p.id))) {
      views.push(viewPlayerOf(p) as unknown as Record<string, unknown>);
    }
    const body = guildLongInfoPayload(p, views);
    ctx.send(1621, body, 0, uuid);
    ctx.log("GUILD 1621 long-info " + p.name + " status=" + body.status + " rank=" + body.rank.length);
  },
  // 1641 IntMsg{it 毫秒倒计时}：it<=0 时客户端立刻关房并清 ready，准备期必须回正数。
  1641: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1641, -1, uuid);
    const body = guildLongReadyPayload(p);
    ctx.send(1641, body, 0, uuid);
    ctx.log("GUILD 1641 long-ready " + p.name + " it=" + body.it);
  },
  // 1773 GuildLogInfo：如实透出公会日志（客户端按 zhushou_diarys 白名单自行过滤）。
  1773: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1773, -1, uuid);
    const body = guildLogPayload(p);
    ctx.send(1773, body, 0, uuid);
    ctx.log("GUILD 1773 zhu-shou-log " + p.name + " n=" + body.list.length);
  },
  1802: (d, ctx, uuid) => glRoomReq('ult', 1802, d, ctx, uuid),
  1804: (d, ctx, uuid) => glPartnerReq('ult', 1804, d, ctx, uuid, true),
  1805: (d, ctx, uuid) => glPartnerReq('ult', 1805, d, ctx, uuid, false),
  1807: (d, ctx, uuid) => glJoinReq('ult', 1807, d, ctx, uuid),
  1808: (d, ctx, uuid) => glQuitReq('ult', 1808, d, ctx, uuid),
  1809: (d, ctx, uuid) => glKickReq('ult', 1809, d, ctx, uuid),
  1811: (d, ctx, uuid) => glStartReq('ult', 1811, d, ctx, uuid),
  1813: (d, ctx, uuid) => glRoomReq('ult', 1813, d, ctx, uuid),
  1814: (d, ctx, uuid) => glAroundReq('ult', 1814, d, ctx, uuid),
  1817: (_d, ctx, uuid) => ctx.send(1817, ultBuffPayload(ctx.player), 0, uuid),
  // ==== 第 136 轮：公会终极 Boss 剩余 9 号（1801 / 1806 / 1810 / 1812 / 1818 / 1819 / 1821 / 1823 / 1824）====
  // 载荷不变量与客户端硬约束见 server/src/guildult.ts 文件头（尤其 1801.status 默认 2 的理由）。
  // 1806/1818 在 hot 表没有 resp 类型 → 只能用 ackCode（写字面量 ctx.send 会让 deadSends 门禁红）；
  // 1810 相反必须 ctx.send(1810, null, …)（空载荷不查类型且能计 s2cSent）。
  1801: (_d, ctx, uuid) => {
    const body = ultBossInfoPayload(ctx.player);
    ctx.send(1801, body, 0, uuid);
    ctx.log('GUILD ULT BOSS INFO ' + (ctx.player?.name ?? '-') + ' status=' + body.status + ' free=' + body.freeCount + ' boss=' + body.bossId);
  },
  1806: (d, ctx, uuid) => {
    const ok = ultSkillProgram(ctx.player, d);
    ackCode(ctx, 1806, ok ? 0 : -1, uuid);
    ctx.log('GUILD ULT SKILL PROGRAM ' + (ctx.player?.name ?? '-') + ' partner=' + String(d?.strValue ?? '-') + ' idx=' + String(d?.intValue ?? '-') + ' ok=' + ok);
  },
  1810: (d, ctx, uuid) => {
    const r = ultReady(ctx.player, d);
    if (!r.ok) return ackCode(ctx, 1810, -1, uuid);
    ctx.send(1810, null, 0, uuid);
    broadcastGuildLong(String(ctx.player?.guild?.id ?? ''), 'ult', ctx);
    ctx.log('GUILD ULT READY ' + (ctx.player?.name ?? '-') + ' ready=' + (r.room?.ready.length ?? 0));
  },
  1812: (d, ctx, uuid) => {
    const body = ultRoomListPayload(ctx.player, guildViews(ctx));
    ctx.send(1812, body, 0, uuid);
    ctx.log('GUILD ULT ROOM LIST ' + (ctx.player?.name ?? '-') + ' map=' + body.mapId + ' players=' + (body.room[0]?.playersNum ?? 0));
  },
  1818: (d, ctx, uuid) => {
    const r = ultBuffUp(ctx.player, String(d?.str ?? ''));
    if (r.ok) world.save();
    ackCode(ctx, 1818, r.ok ? 0 : -1, uuid);
    if (r.ok && ctx.player) ctx.push(1817, ultBuffPayload(ctx.player), 0, 0);
    ctx.log('GUILD ULT BUFF UP ' + (ctx.player?.name ?? '-') + ' target=' + String(d?.str ?? '-') + ' ok=' + r.ok + ' reason=' + r.reason + (r.ok ? ' lv=' + r.lv : ''));
  },
  1819: (_d, ctx, uuid) => {
    const body = ultRankPayload(ctx.player, guildViews(ctx));
    ctx.send(1819, body, 0, uuid);
    ctx.log('GUILD ULT RANK ' + (ctx.player?.name ?? '-') + ' guildRows=' + body.guildRank.rankList.length + ' personRows=' + body.personRank.arenaRankPlayer.length);
  },
  1821: (_d, ctx, uuid) => {
    const it = ultLeftMs(ctx.player);
    // 未开始不发帧：it=0 会让客户端立刻关面板并弹 SCRIPTFANYI000936（见 guildult.ts 文件头 ⑤）
    if (it > 0) ctx.send(1821, { it }, 0, uuid);
    ctx.log('GUILD ULT COUNTDOWN ' + (ctx.player?.name ?? '-') + ' it=' + it);
  },
  1823: (_d, ctx, uuid) => {
    const body = ultBuffRecordPayload(ctx.player);
    ctx.send(1823, body, 0, uuid);
    ctx.log('GUILD ULT BUFF RECORD ' + (ctx.player?.name ?? '-') + ' rows=' + body.bosslist.length);
  },
  1824: (_d, ctx, uuid) => {
    const it = ultClaim(ctx.player);
    ctx.send(1824, { it }, 0, uuid);
    ctx.log('GUILD ULT CLAIM ' + (ctx.player?.name ?? '-') + ' it=' + it);
  },
  // ---- 第 162 轮：公会旗帜 284/285（285 无 resp 类型，只 ack）----
  284: (_d, ctx, uuid) => {
    ctx.send(284, { str: String(ctx.player?.guild?.flag ?? '') }, 0, uuid);
  },
  285: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p?.guild) return ackCode(ctx, 285, -1, uuid);
    const flag = lmFlagValidate(d?.str);
    if (!flag) return ackCode(ctx, 285, -1, uuid);
    p.guild.flag = flag;
    world.save();
    return ackCode(ctx, 285, 0, uuid);
  },
  // ---- 第 118 轮：公会津贴 GuildJinTie 族（1951/1952 列表 + 第 179 轮 1953/1954/1955 赠送，见 server/src/guildjintie.ts）----
  // 1951/1952 均 bodyless，回真实台账渲染的 payload；items 各 >=1 行，time 毫秒，reCount=剩余可送总数。
  // 1953 赠送（模式 1 单类型 / 模式 2 一键全送），消耗 1 个 wuPinId 道具并发 S2C_1956 推送；
  // 1954 津贴详情（GuildJinTieInfo，getInfo >=1 行）；1955 HOT 表无 resp 类型只回 code 帧。
  1951: (_d, ctx, uuid) => {
    return ctx.send(1951, jinTieListPayload(Date.now(), ctx.player), 0, uuid);
  },
  1952: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1952, myJinTieListPayload(), 0, uuid);
    return ctx.send(1952, myJinTieListPayload(p, (t) => countItem(p, t)), 0, uuid);
  },
  1953: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1953, { strs: [String(d?.strValue ?? '')] }, -1, uuid);
    const mode = d?.intValue;
    const typeId = String(d?.strValue ?? '');
    const r = jtSend(p, mode, typeId, (t) => countItem(p, t), (need) => consumeItems(p, need), Date.now(), (pp) => ({ id: String(pp.id ?? ''), name: String(pp.name ?? '') }));
    if (!r.ok) {
      console.log('GUILDJINTIE 1953 reject mode=' + String(mode) + ' type=' + typeId + ' reason=' + r.reason);
      return ctx.send(1953, { strs: [typeId || 'JinTie011'] }, -1, uuid);
    }
    world.save();
    for (const id of r.strs) {
      const row = jtRowOf(id);
      if (row?.wuPinId) pushItemStock(ctx, p, row.wuPinId);
    }
    ctx.send(1953, { strs: r.strs }, 0, uuid);
    ctx.push(1956, { strs: r.strs }, 0, 0);
    console.log('GUILDJINTIE 1953 send mode=' + String(mode) + ' strs=' + r.strs.join(','));
  },
  1954: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1954, jtInfoPayload(p, d?.str, Date.now()), 0, uuid);
    return ctx.send(1954, jtInfoPayload(p, d?.str, Date.now(), (pp) => ({ id: String(pp.id ?? ''), name: String(pp.name ?? '') })), 0, uuid);
  },
  1955: (_d, ctx, uuid) => {
    return ackCode(ctx, 1955, 0, uuid);
  },
  // ---- 公会矿场（GuildMine，server/src/guildmine.ts）第 95 轮：1981–1987 / 2015–2018 十一号 ----
  // 契约见 docs/guildmine-hot.md。三条载荷不变量：
  //   ①timeList[].time 与 closeTime 都是「秒」（客户端 new Date(1e3*t) 与 startTimer(1e3*x)）；
  //   ②guildList[].serverId 必须 sN 形态（GuildMineContDlg 走 match(/s(\d+)/)[1] 不判空）；
  //   ③1985 的名次表必须包含自己（GuildMineRecordDlg 对 rankList.find(selfId) 不判空）。
  // 1981 GuildMineInfo：主面板，无请求体。phase 1 报名 / 2 待开战 / 3 战斗中 / 4 已结束。
  1981: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1981, gmInfoPayload(c), 0, uuid);
  },
  // 1982 IntMsg{it:0 报名 / it:1 取消报名} -> 无 resp 类型，只回 code；成功后扇出 1981。
  // 报名奖励（KuangChangConst.weekSignupReward）每周只发一次，用存档 awardWeek 去重。
  1982: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1982, -1, uuid);
    const it = Number(d?.it ?? 0);
    const r = it === 1 ? gmCancelSign(p) : gmSign(p);
    if (!r.ok) {
      ackCode(ctx, 1982, -1, uuid);
      ctx.log('GUILDMINE SIGN REJECT ' + p.name + ' it=' + String(it) + ' reason=' + r.reason);
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1982, 0, uuid);
    broadcastGuildMine(p.guild?.id ?? '', ctx);
    ctx.log('GUILDMINE SIGN ' + p.name + ' it=' + String(it) + ' items=' + String(r.items.length));
  },
  // 1983 GuildMineScheduleInfo{list:[{week, list:GuildMineRankInfo}]}：4 个周赛各一份公会榜
  1983: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1983, gmSchedulePayload(c), 0, uuid);
  },
  // 1984 GuildMineRankList：str 是日期槽毫秒串（客户端 time+'000'），只做回显，榜按当前周期算
  1984: (d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1984, gmRankPayload(c), 0, uuid);
    ctx.log('GUILDMINE GUILD RANK slot=' + String(d?.str ?? ''));
  },
  // 1985 GuildMinePlayerRankList：带 myRank，且自己必在 rankList 内
  1985: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmPlayerRankPayload(c);
    ctx.send(1985, body, 0, uuid);
    ctx.log('GUILDMINE PLAYER RANK my=' + String(body.myRank) + ' n=' + String(body.rankList.length));
  },
  // 第 122 轮：Hex 战报/公会榜/个人榜/结算四个只读面板（2002/2012/2013/2014）。
  // 2002 GuildMineBattleList：战报按 battleTime 倒序，teamData 首行对齐当前角色。
  2002: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmBattleLogPayload(c);
    ctx.send(2002, body, 0, uuid);
    ctx.log('GUILDMINE HEX BATTLE LOG n=' + String(body.battleLogs.length));
  },
  // 2012 GuildMineRankList / 2013 GuildMinePlayerRankList 复用 1984/1985 的榜体，客户端面板单独订阅这两个号。
  2012: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(2012, gmRankPayload(c), 0, uuid);
  },
  2013: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmPlayerRankPayload(c);
    ctx.send(2013, body, 0, uuid);
    ctx.log('GUILDMINE HEX PLAYER RANK my=' + String(body.myRank));
  },
  // 2014 GuildMineEndInfo：结算 guildInfo.serverId 必须 sN（客户端 match(/s(\d+)/) 无判空）。
  2014: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmEndPayload(c);
    ctx.send(2014, body, 0, uuid);
    ctx.log('GUILDMINE HEX END guild=' + String(body.guildInfo.name));
  },
  // ---- 第 133 轮：Hex 战场核心族（1994 / 2000 / 2009 / 2010 / 2019 / 2020 / 2021 / 2025 / 2026）----
  //   ①1994.reliveEndTime 与 2010.stageRemainTime 都是「毫秒时间戳」（客户端 SvrTimeUtils.svrCurTime 同单位）；
  //   ②2010.stage 取 1 Preview / 2 Safe / 3 Battle / 4 End，只有 End 客户端才弹结算（2014 已实现）；
  //   ③2019.mySkills.strs 与 2025.marks 都必须存在（客户端无条件取 .length）；
  //   ④2026/2021/2009 没有 resp 类型 → 只回 code，联动帧用 push。
  // 1994 GuildMinePlayerCommonInfo：order 非 0 时客户端弹淘汰台，reliveEndTime>0 时弹复活倒计时。
  1994: (_d, ctx, uuid) => {
    const body = hexCommonInfoPayload(ctx.player ?? null);
    ctx.send(1994, body, 0, uuid);
    ctx.log('HEX 1994 tili=' + String(body.curTili) + ' order=' + String(body.order) + ' relive=' + String(body.reliveEndTime));
  },
  // 2000 IntStr2Msg 双向：intValue 0 攻城 / 1 打队伍，成功回 {intValue,strValue,strValue2=endTime 毫秒串}
  2000: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(2000, null, -1, uuid);
    const r = hexBattleStart(p, d?.intValue ?? 0, d?.strValue ?? '', d?.strValue2 ?? '');
    if (!r.ok || !r.payload) {
      ctx.send(2000, null, -1, uuid);
      ctx.log('HEX 2000 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(2000, r.payload, 0, uuid);
    if (r.payload.intValue === 0) {
      // 攻城：建筑掉血（2003，客户端按 belongTo 与 ownerId 比较后重刷边界）+ 炸弹特效（2023，HexMarquee.showHexBomb）
      ctx.push(2003, hexDamagedBuildingPayload(p, r.payload.strValue), 0, 0);
      ctx.push(2023, hexBombPayload(1), 0, 0);
    }
    ctx.log('HEX 2000 battle type=' + String(r.payload.intValue) + ' build=' + r.payload.strValue + ' end=' + r.payload.strValue2);
  },
  // 2005 退出矿场小游戏（batch26i TC-023）：客户端 HexMiningBattleGameUI.quitMinigBattle 只发不听回调，
  // 随后自发 1981 拉矿场信息、exitCount 由 1994 读取 ⇒ 服务端只记 exitCount 并回空 ack，不推 1994。
  2005: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2005, -1, uuid);
    const r = hexAction(p, 0);
    world.save();
    ctx.ack(2005, uuid);
    ctx.log('HEX 2005 quit ' + p.name + ' exit=' + String(p.hexfield?.exitCount ?? 0) + ' ' + r.reason);
  },
  // 2009 IntMsg{it:0 撤退 / 1 复活}：无 resp 类型，只回 code；成功后推 1994 刷新个人通用信息。
  2009: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2009, -1, uuid);
    const r = hexAction(p, d?.it ?? 0);
    if (!r.ok) {
      ackCode(ctx, 2009, -1, uuid);
      ctx.log('HEX 2009 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 2009, 0, uuid);
    ctx.push(1994, hexCommonInfoPayload(p), 0, 0);
    // 撤退 = 离开战场：2008 让客户端把本单位从行军表里摘掉（removeUnit 的键是玩家 id，不是队伍 id）
    if (r.reason === 'retreat') ctx.push(2008, hexLeavePayload(p.id), 0, 0);
    ctx.log('HEX 2009 ' + p.name + ' ' + r.reason + ' exit=' + String(p.hexfield?.exitCount ?? 0));
  },
  // 2010 GuildMineMapInfo：HexTopTxt 每 60 秒拉一次阶段与剩余时间。
  2010: (_d, ctx, uuid) => {
    const body = hexMapInfoPayload(ctx.player ?? null);
    ctx.send(2010, body, 0, uuid);
    ctx.log('HEX 2010 stage=' + String(body.stage) + ' remainTo=' + body.stageRemainTime);
  },
  // 2019 IdMsg{str:specialSkillId} -> GuildMineSkill（客户端 refresh 读 mySkills.strs 不判空）
  2019: (d, ctx, uuid) => {
    const body = hexSkillPayload(ctx.player ?? null);
    ctx.send(2019, body, 0, uuid);
    ctx.log('HEX 2019 skill=' + String(d?.str ?? '') + ' mine=' + String(body.mySkills.strs.length));
  },
  // 2020 IntStr4Msg{intValue 槽位, strValue2..4 当前三个技能} 换（重掷）技能 -> 回同样的 GuildMineSkill
  2020: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(2020, null, -1, uuid);
    const r = hexChangeSkill(p, d?.intValue ?? -1, [d?.strValue2 ?? '', d?.strValue3 ?? '', d?.strValue4 ?? '']);
    if (!r.ok) {
      ctx.send(2020, null, -1, uuid);
      ctx.log('HEX 2020 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(2020, hexSkillPayload(p), 0, uuid);
    ctx.log('HEX 2020 change idx=' + String(d?.intValue ?? -1) + ' -> ' + String(r.skillId ?? '') + ' ' + r.reason);
  },
  // 2021 Id2Msg{str1 specialSkillId, str2 skillId}：无 resp 类型，只回 code + 空帧；客户端收到后自己重发 2019。
  2021: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2021, -1, uuid);
    const r = hexSelectSkill(p, d?.str2 ?? d?.str1 ?? '');
    if (!r.ok) {
      ackCode(ctx, 2021, -1, uuid);
      ctx.log('HEX 2021 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.push(2021, null, 0, uuid);
    ctx.log('HEX 2021 select=' + String(d?.str2 ?? '') + ' mine=' + String(p.hexfield?.mySkills?.length ?? 0) + ' ' + r.reason);
  },
  // 2025 MineWarMarkList：marks 必须 >=1 行才下发。
  // 客户端 HexGameManager.onUpdateMarkInfo 在 code 0 分支里无条件 for 循环 i.marks.length
  // （markCount 那行虽有判空，循环没有），空 repeated 会被 protobuf 省略成 undefined 直接抛 TypeError，
  // 所以没有标记时不下发任何帧（HexMarkListDlg 收到的是空的既有列表，不崩）。
  2025: (_d, ctx, uuid) => {
    const body = hexMarkListPayload(ctx.player ?? null);
    if (!body.marks.length) {
      ctx.log('HEX 2025 marks=0 (skip empty frame)');
      return;
    }
    ctx.send(2025, body, 0, uuid);
    ctx.log('HEX 2025 marks=' + String(body.marks.length));
  },
  // 2026 IntStr4Msg 标记操作：无 resp 类型 → 只回 code，随后推 2026（HexMarkDlg 收到即关窗）与 2025 刷新标记列表。
  2026: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2026, -1, uuid);
    const r = hexMarkOp(p, d?.intValue ?? 0, d?.strValue ?? '', d?.strValue2 ?? '', d?.strValue3 ?? '', d?.strValue4 ?? '');
    if (!r.ok) {
      ackCode(ctx, 2026, -1, uuid);
      ctx.log('HEX 2026 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.push(2026, null, 0, uuid);
    const marks = hexMarkListPayload(p).marks;
    if (marks.length) ctx.push(2025, hexMarkListPayload(p), 0, 0);
    // 2022 调试日志通道：标记操作留痕（客户端 D.error 逐条打印，不影响 UI）
    ctx.push(2022, hexLogPayload(['hex mark ' + r.reason + ' by ' + p.name + ' marks=' + String(marks.length)]), 0, 0);
    ctx.log('HEX 2026 ' + p.name + ' ' + r.reason + ' marks=' + String(marks.length));
  },
  // ---- 第 134 轮：Hex 战场行军 / 布阵 / 战报族（1993 / 1995 / 1996 / 1997 / 2006）----
  // 1991 GuildMinePlayers（队伍同步）仍未实现（诚实边界见 server/src/hexmove.ts 文件头），所以 1993/1997
  // 的 teamId 允许是空串：客户端拿不到 team.id 时会原样发空，服务端按「自己的队伍」处理并把 id 回灌。
  // 1993 Int2StrMsg{strValue teamId, intValue2 r, intValue q} -> S2C_1993 MineTeamMoveReq{id,points,speed}
  1993: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1993, null, -1, uuid);
    const r = hexMoveStart(p, d?.strValue ?? '', d?.intValue ?? 0, d?.intValue2 ?? 0);
    if (!r.ok || !r.payload) {
      ctx.send(1993, null, -1, uuid);
      ctx.log('HEX 1993 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(1993, r.payload, 0, uuid);
    const pts = r.payload.points;
    const lastPt = pts[pts.length - 1];
    ctx.log('HEX 1993 move ' + p.name + ' team=' + r.payload.id + ' to=' + String(lastPt.x) + ',' + String(lastPt.y) + ' pts=' + String(pts.length));
    // 到达推送（1998 TeamMsg + 2011 单人刷新）：按「格子数 / 速度」估一个 600ms~8s 的本地延时，
    // 没有服务端时钟同步（诚实边界见 server/src/hexpush.ts）；连接已经关掉就跳过这次推送。
    const prev = pts[pts.length - 2] ?? lastPt;
    const dist = Math.max(1, Math.abs(lastPt.x - prev.x) + Math.abs(lastPt.y - prev.y));
    const delay = Math.min(8000, Math.max(600, Math.round((dist * 1000) / Math.max(1, r.payload.speed))));
    const ws = ctx.ws;
    setTimeout(() => {
      if (ws.readyState !== 1) return;
      try {
        const team = hexArrivalPayload(p);
        if (team) ctx.push(1998, team, 0, 0);
        const one = hexPlayerInfoPayload(p);
        if (one) ctx.push(2011, one, 0, 0);
        ctx.log('HEX 1998 arrived ' + p.name + ' delay=' + String(delay) + 'ms');
      } catch (e) {
        ctx.log('!! HEX 1998 push failed:', (e as Error).message);
      }
    }, delay);
  },
  // 1995 无 body -> Partners：HexBuzhenDlg 的 huobanView.refresh(players, skillPrograms) 直接吃这个包
  1995: (_d, ctx, uuid) => {
    const body = hexPartnersPayload(ctx.player);
    ctx.send(1995, body, 0, uuid);
    ctx.log('HEX 1995 partners=' + String(body.players.length));
  },
  // 1996 Int2StrList{partnerIds:[{strValue 伙伴id, intValue 技能序号, intValue2 魔能序号}]}
  // 热更表 1996 没有 resp 类型 -> 只回 code，成功后推 1994 让客户端刷新布阵列表。
  1996: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1996, -1, uuid);
    const rows = ((d?.partnerIds ?? []) as { strValue?: unknown; intValue?: unknown; intValue2?: unknown }[]).map((x) => ({
      playerId: x?.strValue ?? '',
      skillIdx: x?.intValue ?? 0,
      nomengIdx: x?.intValue2 ?? 0,
    }));
    const r = hexBuzhenSave(p, rows);
    if (!r.ok) {
      ackCode(ctx, 1996, -1, uuid);
      ctx.log('HEX 1996 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 1996, 0, uuid);
    ctx.push(1994, hexCommonInfoPayload(p), 0, 0);
    ctx.log('HEX 1996 buzhen ' + p.name + ' n=' + String(r.count));
  },
  // 1997 IntStrMsg{strValue teamId} -> S2C_1997 TeamMsg：speedUpCD 是毫秒时间戳（HexSpeedView 减 svrCurTime）
  1997: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1997, null, -1, uuid);
    const r = hexSpeedUp(p, d?.strValue ?? '');
    if (!r.ok || !r.payload) {
      ctx.send(1997, null, -1, uuid);
      ctx.log('HEX 1997 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(1997, r.payload, 0, uuid);
    ctx.log('HEX 1997 speedup ' + p.name + ' cd=' + String(r.payload.speedUpCD) + ' speed=' + String(r.payload.moveSpeed));
  },
  // 2006 IdMsg{str logId} -> MineWarCombatLog：HexRiZhiXiangQingDlg 的 btn_hf（回放）
  2006: (d, ctx, uuid) => {
    const body = hexBattleLogPayload(ctx.player ?? null, d?.str ?? '');
    if (!body) return ctx.send(2006, null, -1, uuid);
    ctx.send(2006, body, 0, uuid);
    ctx.log('HEX 2006 log=' + body.battleLogs.id + ' teams=' + String(body.battleLogs.teamData.length));
  },
  // ---- 第 135 轮：Hex 进场与推送族（C2S_1992 → 1988/1991/1994/2010/2025/2024/1999/2004）----
  // 1992 在两张 msgmap 里都没有 req/resp 类型（客户端 HexGameManager.initMsg 发的三个空包里第一个），
  // 所以只能回一个 code=0 的空帧，再把整套战场状态推下去；帧顺序见 server/src/hexpush.ts:hexEnterFrames。
  1992: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1992, -1, uuid);
    const frames = hexEnterFrames(p, world.allPlayers());
    ctx.push(1992, null, 0, uuid);
    // 第 184 轮：矿战进场帧按号字面量化（1994/2010/2025 已在别处计过，走 default）。
    for (const f of frames) {
      switch (f.id) {
        case 1988: ctx.push(1988, f.body, 0, 0); break;
        case 1991: ctx.push(1991, f.body, 0, 0); break;
        case 1999: ctx.push(1999, f.body, 0, 0); break;
        case 2004: ctx.push(2004, f.body, 0, 0); break;
        case 2024: ctx.push(2024, f.body, 0, 0); break;
        default: ctx.push(f.id, f.body, 0, 0); break;
      }
    }
    world.save();
    ctx.log('HEX 1992 enter ' + p.name + ' frames=' + frames.map((f) => String(f.id)).join(','));
  },
  // 1986 GuildmineSignUpPlayerInfo{playersList[ViewPlayer]}：本周已报名成员
  1986: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmSignupPlayersPayload(c);
    ctx.send(1986, body, 0, uuid);
    ctx.log('GUILDMINE SIGNUP PLAYERS n=' + String(body.playersList.length));
  },
  // 1987 IdMsg{str:mapUuid} -> IdMsg{str:地图 id}：code 0 后客户端 HexGameManager.showDlg(str) 进战场。
  // 本轮 Hex 战场（1988–1990 / 2012–2014 / 2019–2022 + 六边形地图数据）未实现，这里只做入口回显。
  1987: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1987, -1, uuid);
    const mapId = gmMonthActive() ? gmMonthMapId() : gmWeekMapId();
    ctx.send(1987, { str: mapId }, 0, uuid);
    ctx.log('GUILDMINE ENTER ' + p.name + ' map=' + mapId + ' req=' + String(d?.str ?? ''));
  },
  // 2015 GuildMineHofInfo{eventName, awardStatus, guildList}：赛季名人堂，无请求体；
  // awardStatus 0 未达成 / 1 可领 / 2 已领（客户端据此决定按钮态）。
  2015: (d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const season = String(d?.str ?? '') || gmSeasons(c.now)[0];
    const body = gmHofPayload(c, season);
    ctx.send(2015, body, 0, uuid);
    ctx.log('GUILDMINE HOF ' + season + ' status=' + String(body.awardStatus));
  },
  // 2016 IdMsg{str:赛季} -> 无 resp 类型，只回 code；客户端收到 code 0 后自己重发 2015 刷新
  2016: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2016, -1, uuid);
    const season = String(d?.str ?? '') || gmSeasons()[0];
    const r = gmClaimHof(p, season);
    if (!r.ok) {
      ackCode(ctx, 2016, -1, uuid);
      ctx.log('GUILDMINE HOF REJECT ' + p.name + ' season=' + season + ' reason=' + r.reason);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 2016, 0, uuid);
    ctx.log('GUILDMINE HOF CLAIM ' + p.name + ' season=' + season);
  },
  // 2017 IdsMsg{strs:赛季列表}：GuildManager 存 kuangSeasonList，getKuangSeasonList() 再 reverse
  2017: (_d, ctx, uuid) => {
    ctx.send(2017, gmSeasonListPayload(), 0, uuid);
  },
  // 2018 IdsListMsg{ids:[{strs}]}：与 1981.timeList 同长同序，第 i 项 = 第 i 个日期槽可选技能
  2018: (_d, ctx, uuid) => {
    ctx.send(2018, gmSkillsPayload(), 0, uuid);
  },
  // {strValue:召集id,strValue2:当前地图,strValue3:坐标}，但 reqProtoMap 是 SkillQuick
  // → 三个 str* 全被 protobufjs 丢掉，服务端恒定收到空包（d=null）。
  // 因此这里只登记「玩家点了前往」，不伪造召集数据；回包只保证类型合法
  // （client-hot/NetClient.ts 的 netFun 表里根本没有 S2C_187 消费者）。
  187: (d, ctx, uuid) => {
    const p = ctx.player;
    const req = ga187NormalizeReq(d);
    const r = ga187Check(req);
    if (!p) return ackCode(ctx, 187, -1, uuid);
    if (!r.ok) {
      ctx.log("GUILD ZHAOJI 187 reject " + r.code + " " + r.reason + " map=" + req.mapId);
      return ackCode(ctx, 187, r.code, uuid);
    }
    ctx.send(187, ga187Resp(req, true), 0, uuid);
    ctx.log("GUILD ZHAOJI 187 " + p.name + " wire=" + (req.wireEmpty ? 'empty' : req.skillId) + " map=" + (req.mapId || '-') + " at=" + (req.xy || '-'));
  },
  // C2S_209 IdMsg{str:dungeonId}：副本大厅「免费进入」
  209: (d, ctx, uuid) => {
    ctx.roomId = undefined;
    const p = ctx.player;
    const mapId = String(d?.str ?? '');
    // r318 Stage 2b（P0-2）：帮派 BOSS 图（GuildBossData.mapId）进图前必须校验召唤态。
    //   此前 209 只做免费次数 + enterMapAt ⇒ 没召唤也能进「空图」，且图内根本没刷 Boss。
    {
      const gate = gbEnterGate(p, mapId);
      if (gate.row) {
        if (!gate.ok) {
          const why = gate.reason === 'not-summoned' ? '帮派 BOSS 尚未召唤' : gate.reason === 'already-killed' ? '本周 BOSS 已击杀' : '不可进入';
          ctx.log(`GUILD BOSS 209 reject reason=${gate.reason} map=${mapId} hp=${gate.hp} dmg=${gate.dmg}`);
          return ctx.send(20, { errorNum: -1, param: [why] }, -1, uuid);
        }
      }
    }
    // 第 192 轮：只对 getMap 认识的图扣免费次数；无效地图仍交给 enterMapAt 回 S2C_20，不白扣。
    if (p && mapId && getMap(mapId)) {
      const left = fbFreeConsume(p, mapId);
      if (left >= 0) {
        world.save();
        ctx.push(315, { key: mapId, value: left }, 0, uuid);
        ctx.log(`FUBEN FREE ${mapId} left=${left}`);
      }
    }
    enterMapAt(ctx, mapId, NaN, NaN, uuid);
  },
  // ---- 第 169 轮：战团 ZhanTuan 族 1561 / 1562 / 1563 / 1564 / 1565（热更表独有）
  // C2S_1561 无包体：战团角色列表 -> S2C_1561 ZhanTuanRoleList（客户端 sendMsgCallBack，roleInfos 必须 >= 1 行）
  1561: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1561, -1, uuid);
    const sum = ztSummary(p);
    ctx.send(1561, ztRoleListPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1561 map=${sum.mapId} status=${sum.status} elapsed=${sum.elapsedMs}`);
  },
  // C2S_1562 无包体：卡片加成 -> S2C_1562 ZhanTuanJiachengInfo（jiacheng 恒 >= 1 行，可领卡片置 status 1 出红点）
  1562: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1562, -1, uuid);
    const sum = ztSummary(p);
    ctx.send(1562, ztJiachengPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1562 claimable=${sum.cardClaimable} claimed=${sum.cardClaimed}`);
  },
  // C2S_1563 IdMsg{str:卡片 uuid}：领取卡片加成（无 resp 类型，ack 空帧；成功后推一次 1562 刷新红点）
  1563: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1563, -1, uuid);
    const cardId = String(d?.str ?? '');
    if (!ztClaimCard(p, cardId)) return ackCode(ctx, 1563, -1, uuid);
    world.save();
    ackCode(ctx, 1563, 0, uuid);
    ctx.push(1562, ztJiachengPayload(p), 0, 0);
    ctx.log(`ZHANTUAN 1563 claim ${cardId}`);
  },
  // C2S_1564 IntMsg{it:职业}：机器人任务 -> S2C_1564 ZhanTuanRewardInfo（robotTask.list 必须 >= 1 行）
  1564: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1564, -1, uuid);
    ctx.send(1564, ztRewardPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1564 vocation=${Number(d?.it ?? 0)} claimed=${ztSummary(p).taskClaimed}`);
  },
  // C2S_1565 IdMsg{str:任务 id}：领取机器人任务（resp IdMsg，回发任务 id 让 Manager 置 CLAIMED）
  1565: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1565, -1, uuid);
    const taskId = String(d?.str ?? '');
    const r = ztClaimTaskReward(p, taskId);
    if (!r.ok) return ackCode(ctx, 1565, -1, uuid);
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1565, { str: taskId }, 0, uuid);
    ctx.push(1564, ztRewardPayload(p), 0, 0);
    ctx.log(`ZHANTUAN 1565 claim ${taskId} items=${r.items.length}`);
  },
  // ---- r350 Batch 13A：1.0.486 战团扩展（传承挑战 / 历程碑 / 转场天赋），证据见 zhantuan.ts 顶部 ----
  // C2S_1567 IdMsg{str:挑战类型|null} -> S2C_1567 ChuanChengChallengeInfo（客户端 sendMsgCallBack；str 空 = 全部类型）
  1567: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1567, -1, uuid);
    const type = String(d?.str ?? '');
    const body = ztChallengePayload(p, type || undefined);
    ctx.send(1567, body, 0, uuid);
    ctx.log(`ZHANTUAN 1567 challenge type=${type || '*'} n=${body.challengeInfo.length}`);
  },
  // C2S_1568 Id2Msg{str1:类型, str2:任务 id} -> S2C_1568 Id2Msg 回显（客户端按回包 str1/str2 置已领）
  1568: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1568, -1, uuid);
    const type = String(d?.str1 ?? '');
    const taskId = String(d?.str2 ?? '');
    if (!ztClaimChallenge(p, type, taskId)) return ackCode(ctx, 1568, -1, uuid);
    world.save();
    ctx.send(1568, { str1: type, str2: taskId }, 0, uuid);
    ctx.push(1566, ztChallengeOne(p, type), 0, 0);
    ctx.log(`ZHANTUAN 1568 claim ${type}/${taskId}`);
  },
  // C2S_1569 无包体：历程碑任务 -> S2C_1569 TaskDataAndSerProgress（客户端 ZTLiChengBeiView.refresh）
  1569: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1569, -1, uuid);
    const body = ztLichengPayload(p);
    ctx.send(1569, body, 0, uuid);
    ctx.log(`ZHANTUAN 1569 licheng n=${body.taskData.length} done=${body.serProgress}`);
  },
  // C2S_1570 IdMsg{str:null} -> S2C_1570 ZhanTuanZhuanChangInfo（转场天赋等级）
  1570: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1570, -1, uuid);
    const body = ztTalentPayload(p);
    ctx.send(1570, body, 0, uuid);
    ctx.log(`ZHANTUAN 1570 talent types=${body.zhuanchang.length}`);
  },
  // C2S_2191 Id2Msg{str1:类型, str2:天赋 id} -> S2C_2191 Id2Msg（客户端 onTalentUpgrade 本地 lv+1）
  2191: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2191, -1, uuid);
    const type = String(d?.str1 ?? '');
    const talentId = String(d?.str2 ?? '');
    if (!ztUpgradeTalent(p, type, talentId)) return ackCode(ctx, 2191, -1, uuid);
    world.save();
    ctx.send(2191, { str1: type, str2: talentId }, 0, uuid);
    ctx.log(`ZHANTUAN 2191 talent ${type}/${talentId}`);
  },
  // C2S_2192 IdMsg{str:任务 id} -> S2C_2192 IdMsg 回显（历程碑领取）
  2192: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2192, -1, uuid);
    const taskId = String(d?.str ?? '');
    if (!ztClaimLicheng(p, taskId)) return ackCode(ctx, 2192, -1, uuid);
    world.save();
    ctx.send(2192, { str: taskId }, 0, uuid);
    ctx.log(`ZHANTUAN 2192 licheng claim ${taskId}`);
  },
  // C2S_2193 IdMsg{str:""} -> S2C_2193 IdMsg（重置转场天赋；成功后补推 1570 让面板重算）
  2193: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2193, -1, uuid);
    const n = ztResetTalents(p);
    world.save();
    ctx.send(2193, { str: '' }, 0, uuid);
    ctx.push(1570, ztTalentPayload(p), 0, 0);
    ctx.log(`ZHANTUAN 2193 talent reset n=${n}`);
  },
  // ---- 第 189 轮 Batch-B4：1194 客服跨服列表（HOT-only，只读） ----
  1194: (d, ctx, uuid) => {
    const r = b4CorssServerIdsRes(gwServerPayload(), d?.it);
    ctx.send(1194, r.payload, 0, uuid);
    ctx.log('B4 1194 kf it=' + String(d?.it ?? '-') + ' strs=' + r.payload.serverIds.strs.length);
  },
};

/** 第 80 轮：公会战状态变化（报名/布阵/结算）后把 1101 扇出给同公会其他在线成员。
 * 每个收件人各自算一份载荷（客户端按连接缓存 phase/star），触发连接自己已有 handler 响应。 */
function broadcastGuildWar(guildId: string, trigger: Ctx): void {
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const st = gwStateOf(q);
    if (!st) continue;
    c.send(1101, gwActivityPayload(q, st, q.guild?.members.length ?? 1), 0, 0);
    n++;
  }
  if (n) trigger.log('GUILD WAR SYNC -> ' + n + ' peer(s) guild=' + guildId);
}

/** 第 84 轮：公会长队/公会长队终极 Boss 房态变化后按公会扇出 S2C_1633 / S2C_1813。
 * 面板（GuildLongTeamInfoDlg / GuildUltBossTeamInfoDlg）initEvent 只监听这一条，且只在
 * viewType==1（自己已在房内）时才处理——所以对全公会推，由客户端自己决定要不要用。 */
function broadcastGuildLong(guildId: string, scene: GlScene, trigger: Ctx): void {
  if (!guildId) return;
  const peers = guildPeers(liveCtxs, guildId);
  const views = guildViews(trigger);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const body = glRoomPayload(q, glRoomOf(scene, q), views);
    // 第 184 轮：房态推送号字面量化，避免变量 msgId 被覆盖率门禁漏计。
    if (scene === 'ult') c.push(1813, body, 0, 0);
    else c.push(1633, body, 0, 0);
    n++;
  }
  if (n) trigger.log('GUILD LONG SYNC -> ' + n + ' peer(s) scene=' + scene + ' guild=' + guildId);
}

/** 第 181 轮：公会房间详情 / 踢人推送（热更表独有 S2C_1635·1636 / S2C_1815·1816）。
 * GuildManager.dealMsg_1635 会直接 showDlg(GuildLongTeamInfoDlg) 并置 longRoomData，所以只推给
 * 当前在房内的成员；dealMsg_1636 在 e.playerId == selfId 时收起面板并弹 000951，故只推给当事人。
 * 1640/1820（GuildLongPopDlg 把 strValue 当伤害数字）没有真实战斗结算，留到有结算的轮次。 */
function broadcastGuildRoomDetail(guildId: string, scene: GlScene, kind: 'room' | 'kick', trigger: Ctx, kickedId = ''): void {
  if (!guildId) return;
  const peers = guildPeers(liveCtxs, guildId);
  const views = guildViews(trigger);
  const cfgMap = glCfg(scene).mapId;
  const cfgRoom = glRoomId(scene, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const room = glRoomOf(scene, q);
    if (kind === 'room') {
      if (!room) continue;
      // 只给队位里有自己的成员：面板会直接弹出来
      if (!room.teams.some((t) => t.members.includes(q.id))) continue;
      // 消息号写字面量：tools/check-coverage-hot.mjs 只统计 send/push 后的数字字面量
      if (scene === 'ult') c.push(1815, glRoomPayload(q, room, views), 0, 0);
      else c.push(1635, glRoomPayload(q, room, views), 0, 0);
      n++;
    } else {
      if (!kickedId || q.id !== kickedId) continue;
      const kickBody = { mapId: room?.mapId ?? cfgMap, roomId: room?.roomId ?? cfgRoom, playerId: kickedId };
      if (scene === 'ult') c.push(1816, kickBody, 0, 0);
      else c.push(1636, kickBody, 0, 0);
      n++;
    }
  }
  if (n) trigger.log('GUILD ROOM DETAIL -> ' + n + ' peer(s) kind=' + kind + ' scene=' + scene + ' target=' + (kickedId || '-'));
}

/** 第 95 轮：公会矿场报名状态变化后按公会扇出 S2C_1981。
 * GuildMineContDlg.refreshData 只在 code=0 且载荷为真时刷新，故每条连接各自算载荷。 */
function broadcastGuildMine(guildId: string, trigger: Ctx): void {
  if (!guildId) return;
  const all = world.allPlayers();
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    c.send(1981, gmInfoPayload(gmBuildCtx(q, all)), 0, 0);
    n++;
  }
  if (n) trigger.log('GUILDMINE SYNC -> ' + n + ' peer(s) guild=' + guildId);
}

/** 1622/1802（以及同号的 1633/1813 拉取）打开组队面板：把公会房间物化出来并回当前房态。 */
function glRoomReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  // 第 181 轮：旧表 proto/msgmap.json 里 1622/1802/1633/1813 连 resp 类型都没有，
  // 原实现直接 ctx.send 会打 "encode S2C_1622 failed: no response type for msgId 1622"（客户端永远等不到回包），
  // 故旧表只回空 ack。
  const p = ctx.player;
  if (!p?.guild) {
    ctx.send(msgId, glEmptyRoom(String(d?.str ?? '')), 0, uuid);
    ctx.log('GUILD LONG ROOM no-guild scene=' + scene + ' msg=' + msgId + ' map=' + String(d?.str ?? '-'));
    return;
  }
  const room = glEnsureRoom(scene, p);
  ctx.send(msgId, glRoomPayload(p, room, guildViews(ctx)), 0, uuid);
  ctx.log('GUILD LONG ROOM ' + p.name + ' scene=' + scene + ' room=' + (room?.roomId ?? '-') + ' teams=' + (room?.teams.length ?? 0));
}

/** 1627/1807 加入房间（无 resp 类型 → 只回空 ack；成功后扇 1633/1813）。 */
function glJoinReq(scene: GlScene, msgId: number, _d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const r = glJoin(scene, p);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    broadcastGuildLong(String(p.guild?.id ?? ''), scene, ctx);
    broadcastGuildRoomDetail(String(p.guild?.id ?? ''), scene, 'room', ctx);
  }
  ctx.log('GUILD LONG JOIN ' + p.name + ' scene=' + scene + ' ok=' + r.ok + ' reason=' + r.reason + ' teams=' + (r.room?.teams.length ?? 0));
}

/** 1628/1808 退出自己的队位（KickRoom{playerId=selfId}）：队长退出 = 整队消失。 */
function glQuitReq(scene: GlScene, msgId: number, _d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const ok = glQuit(scene, p);
  ackCode(ctx, msgId, ok ? 0 : -1, uuid);
  if (ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 退出者自己的队伍面板要收起来（playerId==selfId 时客户端 closeDlg）
    broadcastGuildRoomDetail(gid, scene, 'kick', ctx, String(p.id));
  }
  ctx.log('GUILD LONG QUIT ' + p.name + ' scene=' + scene + ' ok=' + ok);
}

/** 1629/1809 踢人（带 playerId）或解散（playerId 为空串）。 */
function glKickReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const target = String(d?.playerId ?? '');
  const r = glKick(scene, p, target);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 解散（target 为空）没有具体当事人，客户端靠下次拉取刷新
    if (target && !r.disbanded) broadcastGuildRoomDetail(gid, scene, 'kick', ctx, target);
  }
  ctx.log('GUILD LONG ' + (r.disbanded ? 'DISBAND' : 'KICK ' + (target || '-')) + ' by=' + p.name + ' scene=' + scene + ' ok=' + r.ok);
}

/** 1631/1811 开始（StartGame）：只有 leaderId（公会会长）能开，非会长回 -1。 */
function glStartReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const r = glStart(scene, p);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 第 207 轮：客户端 btnEnter 发的就是 1631/1811（自带宽 mapId），开始成功后把发起者送进 Boss 图，
    //   并复位本场伤害台账 —— 1640/1820 的「本次造成伤害」从这里起算，数值只来自 C2S_111 的真实扣血。
    const glMid = String((d as any)?.mapId ?? '').trim() || String(glRoomOf(scene, p)?.mapId ?? '');
    if (glSceneOfMap(glMid)) {
      glDmgReset(scene, p);
      enterMapAt(ctx, glMid, NaN, NaN, 0);
      ctx.log('GUILD LONG ENTER ' + glMid + ' scene=' + scene + ' by=' + p.name);
    }
    // 第 136 轮：终极 Boss 开始后向全公会推 S2C_1821（GuildUltBossEnterDlg 靠它进倒计时条）
    if (scene === 'ult' && gid) {
      const it = ultLeftMs(p);
      let n = 0;
      for (const c of guildPeers(liveCtxs, gid)) {
        c.push(1821, { it }, 0, 0);
        n++;
      }
      if (n) ctx.log('GUILD ULT COUNTDOWN PUSH -> ' + n + ' peer(s) it=' + it);
    }
  }
  ctx.log('GUILD LONG START ' + p.name + ' scene=' + scene + ' ok=' + r.ok + ' reason=' + r.reason);
}

/** 1624/1804 把伙伴放进自己队位；1625/1805 踢出（两条都没有 resp 类型）。 */
function glPartnerReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number, add: boolean): void {
  const p = ctx.player;
  // 1624/1804 是 IntStrMsg（伙伴 id 在 strValue），1625/1805 是 IdMsg（在 str）
  const partnerId = String(add ? d?.strValue ?? '' : d?.str ?? '');
  const ok = p ? (add ? glAddPartner(scene, p, partnerId) : glKickPartner(scene, p, partnerId)) : false;
  ackCode(ctx, msgId, ok ? 0 : -1, uuid);
  if (ok) {
    const gid = String(p?.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
  }
  ctx.log('GUILD LONG PARTNER ' + (add ? 'ADD ' : 'KICK ') + partnerId + ' by=' + (p?.name ?? '-') + ' scene=' + scene + ' ok=' + ok);
}

/** 1634/1814 AroundPlayer：某队（str1 = 队长 playerId）的 5 个队位。 */
function glAroundReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  const gid = String(d?.str1 ?? '');
  const body = glTeamPlayers(scene, p, guildViews(ctx), gid);
  ctx.send(msgId, body, 0, uuid);
  ctx.log('GUILD LONG AROUND ' + (p?.name ?? '-') + ' scene=' + scene + ' gid=' + (gid || '-') + ' n=' + body.players.length);
}

/** 第 77 轮：241/245 的公会职位调整（client-hot/PlayerMenuManager.changeGuildPos/doMenu）。
 * 241 的 intValue 是客户端按钮映射后的真实 rank：会长项(14)→1、副会长(15)→2、长老(16)→3、成员(17)→4；
 * 245 是「转让会长」按钮(20) 的分支——G.showPop 后调 changeGuildPos(id) 不带职位，故无 intValue。
 * 因此 rank 1 与 245 都按转让处理（目标升会长、自己降为成员）。
 * 只有会长（rank 1）能改，改完给自己推 240 并扇出给其他在线成员。 */
function changeGuildRank(ctx: Ctx, msgId: number, uuid: number, targetId: string, posRaw: number): void {
  const p = ctx.player;
  const g = p?.guild;
  if (!p || !g) {
    ctx.log(`GUILD RANK ${msgId} reject no-guild`);
    return ctx.send(msgId, null, -1, uuid);
  }
  const me = g.members.find((m) => m.id === p.id);
  if (!me || me.rank !== 1) {
    ctx.log(`GUILD RANK ${msgId} reject not-leader ${p.name} rank=${me?.rank ?? '-'}`);
    return ctx.send(msgId, null, -1, uuid);
  }
  const tgt = g.members.find((m) => m.id === targetId);
  if (!tgt || tgt.id === p.id) {
    ctx.log(`GUILD RANK ${msgId} reject target ${targetId || '(empty)'}`);
    return ctx.send(msgId, null, -1, uuid);
  }
  // 客户端 doMenu 的真实取值：会长(14)→241 pos=1、副会长(15)→2、长老(16)→3、成员(17)→4；
  // 转让会长(20) 走 changeGuildPos(id) 无第二参 → C2S_245。所以 1 与 245 都是「转让会长」。
  const transfer = msgId === 245 || posRaw === 1 || posRaw >= 20;
  const pos = transfer ? 1 : posRaw >= 2 && posRaw <= 4 ? posRaw : 4;
  const before = tgt.rank;
  tgt.rank = pos;
  if (transfer) me.rank = 4;
  addGuildLog(g, 'bangpai_126', `${p.name}${transfer ? '转让会长给' : '调整职位'}${tgt.name}`);
  world.save();
  ctx.ack(msgId, uuid);
  ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
  broadcastGuildState(g.id, ctx);
  ctx.log(`GUILD RANK ${tgt.name} ${before} -> ${pos} by ${p.name}${transfer ? ' (TRANSFER)' : ''}`);
}

export function registerGuildHandlers(deps: GuildDeps): void {
  ackCode = deps.ackCode;
  broadcastGuildState = deps.broadcastGuildState;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  dailyPush = deps.dailyPush;
  enterMapAt = deps.enterMapAt;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  guildViews = deps.guildViews;
  liveCtxs = deps.liveCtxs;
  pushAttrs = deps.pushAttrs;
  pushGoldAll = deps.pushGoldAll;
  pushItemStock = deps.pushItemStock;
  world = deps.world;
  registerHandlers(handlers, 'modules/guild.ts');
}
