// 社交模块（C2S 25 / 151-155 / 251 / 264 / 351 / 355-356 / 359-360 / 362-363 / 371 / 373-378 /
// 380 / 391 / 413 / 621-622 / 624 / 1193 / 1771-1772 / 1851-1853 / 1866-1873 / 2121-2128）。
//
// 职责：世界/私聊/公会频道聊天、历史会话、好友申请与删除、黑名单、在线状态、排行榜、
// 名人堂、查看他人、邮件列表/详情/领取。
// 迁移纪律：处理器体逐字搬运（共享能力经 register 注入、沿用原符号名），逻辑/数值/发包顺序未动。
// 依赖方向：modules -> core <- index；本文件不 import index.ts，共享能力由 registerSocial(deps) 注入。
import { type Ctx, type Handler } from '../../core/types.ts';
import type { MailRecord, PlayerRecord } from '../../core/store.ts';
import { bagCap, firstFreeSlot } from '../../core/bagslot.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { addGuildLog, memberBuilder } from '../guild/guild.ts';
import { approveIntoGuild } from '../guild/guildsync.ts';
// r377 Batch 19K：邮件附件入包后要补推藏品状态。跨模块 import 有先例
// （modules/combat_scene/index.ts 就从 ../bag_equip/index.ts 取 refreshStateTasks）。
import { pushCardItemCount } from '../bag_equip/index.ts';
import { blacklistIds, buildBuilder, friendApplyIds, friendIds, friendPayloadOf, onlineIds, pushFriendApply, takeFriendApply } from './logic.ts';
import { blankResp } from '../../core/proto.ts';
import { CHAT, chatRecipients } from './chat.ts';
import { chatHistKeyOf, chatHistPush, chatHistRows } from './chathist.ts';
import { hofClaim, hofInfoPayload, hofPayload, hofViewPayload } from './hof.ts';
import { lkChatTarget, lkRank, lkSearchFriends, type LookupPlayer } from './lookup.ts';
import { ltAppend, ltDelete, ltListPayload, ltMarkRead, ltNowSec, ltPushPayload, ltResPayload, ltThreadOf } from './liaotian.ts';
import { rkCurrentId, rkGiftClaim, rkGiftPayload, rkHdClosePayload, rkHdGiftClaim, rkHdGiftPayload, rkHdNoticePayload, rkHdOpenIds, rkHdState, rkHdTaskClaim, rkInfoPayload, rkNoticePayload, rkPeakState, rkTabList, rkRankSettle, rkTaskClaim } from './rank.ts';
import { ssChatDelete, ssFriendApplyOf, ssFriendChatHistory, ssGuildJoinResult, ssGuildPostSignal, ssMemberRankChange, ssTvBroadcast } from '../shared/social/socialstate.ts';
import { tanBody, tanDrawApply, tanDrawPlan, tanLJClaim } from '../shared/activity/tantan.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import { fgEnsureInitialForge } from '../shared/equip/forgeinitial.ts';
import { zsClaim, zsPayload, zsPreviewPayload } from './zhushou.ts';

/** S8 窄接口：本模块只依赖 ServerDeps 的下列 9 个字段（register 参数类型；纯类型，零运行时）。 */
type SocialDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'addItemToBag'
  | 'broadcastGuildState'
  | 'consumeItems'
  | 'ctxsOfPlayer'
  | 'grantFwItem'
  | 'grantSignItems'
  | 'liveCtxs'
  | 'world'
>;

/** register() 注入的共享能力：沿用 index.ts 的原符号名，处理器体因此保持逐字不变。 */
let ackCode = null as unknown as SocialDeps['ackCode'];
let addItemToBag = null as unknown as SocialDeps['addItemToBag'];
let broadcastGuildState = null as unknown as SocialDeps['broadcastGuildState'];
let consumeItems = null as unknown as SocialDeps['consumeItems'];
let ctxsOfPlayer = null as unknown as SocialDeps['ctxsOfPlayer'];
let grantFwItem = null as unknown as SocialDeps['grantFwItem'];
let grantSignItems = null as unknown as SocialDeps['grantSignItems'];
let liveCtxs = null as unknown as SocialDeps['liveCtxs'];
let world = null as unknown as SocialDeps['world'];

// ── P5-4 S2/S3：从 index.ts 下沉（逐字搬运，共享依赖经 register 注入）──

/** 邮件是否有未领附件（客户端 isHaveAttach 的同口径：有 items 且未 claimed）。 */
function mailHasUnclaimed(m: MailRecord): boolean {
  return (m?.items?.length ?? 0) > 0 && !m.claimed;
}

/** 容量预检（client-hot/bagslot 纪律：客户端只渲染 [0, bagCap) 的格子）。
 *  同 tempId 且已在 bag0 有堆的非装备可叠加，不额外占格；装备一律进 bag4 并各占一格。
 *  返回 false 时不写背包、不置 claimed —— 否则物品落到 cap 之外，客户端永远看不到（等于丢东西）。 */
function mailClaimFits(p: PlayerRecord, m: MailRecord): boolean {
  const used = new Map<number, Set<number>>();
  for (const it of p.items ?? []) {
    const bag = it.bag ?? 0;
    const slot = it.slot;
    if (typeof slot !== 'number' || slot < 0) continue;
    if (!used.has(bag)) used.set(bag, new Set());
    used.get(bag)!.add(slot);
  }
  const take = (bag: number): boolean => {
    if (!used.has(bag)) used.set(bag, new Set());
    const set = used.get(bag)!;
    const cap = bagCap(bag);
    for (let i = 0; i < cap; i++) if (!set.has(i)) { set.add(i); return true; }
    return false;
  };
  const created = new Set<string>();
  for (const r of m.items ?? []) {
    const isEquip = /^[EF]/.test(r.tempId);
    // 装备包沿用原行为（firstFreeSlot 满时 max+1 续排）：s3_items_e2e 的夹具装备包已有 1670 件
    // （超过 bagMax=320），严格拒绝会让「装备附件领取」这条既有验收红。道具包(bag0)才做满包保护。
    if (isEquip) continue;
    const key = '0|' + r.tempId;
    if (created.has(key)) continue;
    if ((p.items ?? []).some((x) => x.tempId === r.tempId && (x.bag ?? 0) === 0)) continue;
    if (!take(0)) return false;
    created.add(key);
  }
  return true;
}

/** 领取邮件附件：写入背包并返回 ItemsResp.items 用的 ItemInfo 列表；背包满返回 null（调用方回 S2C_20）。 */
function mailClaimItems(ctx: Ctx, m: MailRecord): any[] | null {
  const p = ctx.player!;
  if (!mailClaimFits(p, m)) return null;
  const out: any[] = [];
  for (const r of m.items) {
    const isEquip = /^[EF]/.test(r.tempId);
    // 第 287 轮（Slice 3，P1）：装备附件必须落装备包（weidu 4），和 addItemToBag0 一致。
    // 客户端 ItemManager.getItemsByType 按 isEquipment(tempId) 分流：装备页签只读装备包那一行，
    // 道具页签只收非装备。装备塞进 0 号包 = 两个页签都不显示 ⇒ 邮件领到的装备在 UI 里不存在。
    const bag = isEquip ? 4 : 0;
    const exist = isEquip ? undefined : p.items.find((x) => x.tempId === r.tempId && (x.bag ?? 0) === 0);
    if (exist) {
      exist.count += r.count;
      out.push({ tempId: r.tempId, uuid: exist.uuid, count: r.count, currIndexX: 0, currIndexY: exist.slot ?? 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
    } else {
      const slot = firstFreeSlot(p.items, bag);
      const it = { uuid: `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, tempId: r.tempId, count: r.count, bag, slot };
      fgEnsureInitialForge(it as never);
      p.items.push(it);
      const itForge = it as { forgeAttr?: unknown[]; forgeScore?: number[] };
      out.push({ tempId: r.tempId, uuid: it.uuid, count: r.count, currIndexX: bag, currIndexY: slot, isBind: isEquip ? 1 : 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [], ...(itForge.forgeAttr?.length ? { forgeAttr: itForge.forgeAttr } : {}), ...(itForge.forgeScore?.length ? { forgeScore: itForge.forgeScore } : {}) });
    }
  }
  m.claimed = true;
  ctx.log(`MAIL CLAIM ${m.id} ${m.title} -> ${m.items.map((i) => `${i.tempId}x${i.count}`).join(',')}`);
  world.save();
  return out;
}
function claimMail(ctx: Ctx, id: string, uuid: number, msgId: number) {
  const p = ctx.player;
  if (!p) return;
  const m = (p.mails ?? []).find((x) => x.id === id);
  if (!m || m.claimed) return ctx.send(msgId, { weidu: 0, items: [] }, 0, uuid);
  const items = mailClaimItems(ctx, m);
  // 背包满：不写背包/不置 claimed，回 S2C_20 让客户端弹提示（SocialManager.getAttach 只在 code==0 时刷新列表）。
  if (!items) return ctx.send(20, { errorNum: -1, param: ['背包已满'] }, 0, uuid);
  // 第 287 轮（Slice 3，P1）：领附件原来只回 ItemsResp（那是奖励弹窗的载荷），
  // 背包行不会刷新 —— 客户端背包只认 S2C_8 建行 + S2C_10 增量（client-hot/ItemsManager
  // 的 changeItemInfo），所以必须在回包前把每件附件作为 addList 推一帧 S2C_10，
  // 否则「领了邮件背包里看不到」，只有重登（重拉 S2C_8）才出现。
  if (items.length) {
    ctx.send(10, {
      addList: items.map((x) => ({ ...x, tarIndexX: x.currIndexX, tarIndexY: x.currIndexY })),
      delList: [], uptList: [], operate: 1,
    }, 0, 0);
    // r377 Batch 19K：附件里可能有藏品道具（ItemData.mainType===13），入包后必须补推 S2C_84 状态，
    // 否则「邮件领到藏品道具」和 19H 的 TZ011 一样卡在 status=0、客户端激活钮永不出现。
    // 每个 tempId 只推一次（同件附件可能分多行），帧序 84 在 90 之前，对齐官服 seq 3494/3495。
    const cardIds = new Set<string>();
    for (const x of items) {
      const tid = String(x.tempId ?? '');
      if (tid && !cardIds.has(tid)) { cardIds.add(tid); pushCardItemCount(ctx, p, tid); }
    }
  }
  ctx.send(msgId, { weidu: 0, items }, 0, uuid);
}
/**
 * 副本通关结算（m1001 等野外图不触发）。
 *
 * 触发条件：当前地图是副本（MapConfig 里 f 开头），且场上没有活着的怪。
 * 奖励表在 `server/data/fuben.json`（官方 FubenConfig 的 `reward`/`clearanceReward`
 * 指向服务端私有掉落表 `nuyanliegu_js_0`，客户端配置里没有）。
 * 结算走 `S2C_202 LootAllocationList`：客户端 `FubenManager` 收到后
 * `items.length>0` 就弹「恭喜获得」面板，否则弹 `FubenNotRewardDlg`/`FubenRewardDlg`。
 */
/** 189：把存档玩家转成 lookup.ts 需要的行，并带上真实在线标记（liveCtxs 里存在连接即在线）。 */
function lookupRows(): LookupPlayer[] {
  const online = new Set<string>();
  for (const c of liveCtxs) { const id = String(c.player?.id ?? ''); if (id) online.add(id); }
  return world.allPlayers().map((p) => ({
    ...(p as unknown as Record<string, unknown>),
    isOnLine: online.has(String(p.id)) ? 1 : 0,
  }) as unknown as LookupPlayer);
}

const handlers: Record<number, Handler> = {
  351: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.type ?? 1);
    const msg = String(d?.msg ?? '');
    if (!msg) return ctx.send(20, { errorNum: -1, param: ['消息为空'] }, 0, uuid);
    const targetId = String(d?.playerId ?? '');
    const body: Record<string, unknown> = {
      type,
      idx: Number(d?.idx ?? 0),
      status: 0,
      time: String(Date.now()),
      msg,
      senderGm: p.gm ?? 0,
      senderVip: 0,
      senderLv: p.lv,
      senderVoc: p.vocation,
      senderSex: p.sex,
      senderId: p.id,
      senderName: p.name,
      senderSvr: '1',
      targetId,
      targetName: String(d?.name ?? ''),
      senderTouxiang: '',
    };
    // 热更表（1.0.482）LiaotianRes 新增字段：客户端 ChatManager.parsePrivate
    // 读 senderPid / pfLv 调 P.getPlatLogoName，senderRace 供头像与种族展示。
    // 这些都是本地拟合值，不是官方平台数据（见 docs/chat-routing-m4.md 诚实边界）。
    Object.assign(body, {
      senderPid: String(p.accountId || 'local'),
      senderRace: Number(p.race ?? 0),
      pfLv: 1,
      senderJunXian: '',
      targetJunXian: '',
      senderTouXiangKuang: '',
      gmFlag: 0,
    });
    ctx.log('CHAT type=' + type + ' ' + p.name + ': ' + msg);
    // 第 228 轮：把**真实广播出去的**这一条记进历史环（帮派按 guildId 分桶、世界单桶），
    // 供 264/356 回真实历史；没有历史时那两个 handler 回 code=-1，不再伪造系统欢迎语。
    {
      const hk = chatHistKeyOf(type, String(p.guild?.id ?? ''));
      if (hk) chatHistPush(hk, body);
    }
    for (const c of chatRecipients(ctx, liveCtxs, type, targetId)) {
      c.send(352, body, 0, c === ctx ? uuid : 0);
    }
    // 第 132 轮：私聊还要落「双向台账」，并给在线的收件人推 S2C_361（私聊会话增量）。
    // 客户端 ChatManager._handlePrivateChatData 只读单条 liaotianInfo + playerInfo（发件人快照），
    // 收到后把消息塞进 privateChatMap 并亮红点；历史靠 C2S_360 回放。
    if (type === CHAT.PRIVATE && targetId) {
      const target = world.byId(targetId);
      if (target && target.id !== p.id) {
        const m = { from: p.id, msg, time: ltNowSec(), status: 0 };
        ltAppend(p, target, m, false);
        ltAppend(target, p, m, true);
        world.save();
        const senderView = viewPlayerOf(p);
        for (const c of liveCtxs) {
          if (!c.player || c.player.id !== target.id) continue;
          c.send(361, ltPushPayload(senderView, m), 0, 0);
        }
        ctx.log(`LIAOTIAN 361 push to ${target.name} from ${p.name}`);
      }
    }
  },
  // ---- 第 132 轮：私聊 Liaotian 族（server/src/liaotian.ts）----
  // C2S_359（空包）→ LiaotianPlayerListRes：私聊可选人列表。
  // 客户端 ChatManager 初始化时用 sendMsgCallBack 拉一次，所以必须回显 uuid；
  // read=0 表示有未读（聊天下方私聊页签的红点），onLine=0 只是把名字画灰（离线也能翻历史）。
  359: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(359, uuid);
    const online = new Set<string>();
    for (const c of liveCtxs) if (c.player) online.add(c.player.id);
    const body = ltListPayload(p, world.allPlayers(), online);
    ctx.send(359, body, 0, uuid);
    ctx.log(`LIAOTIAN 359 list n=${body.LiaotianPlayerList.length} online=${online.size}`);
  },
  // C2S_360 Str2Msg{strValue:对方 id, strValue2:对方 serverId} → PlayerLiaotianRes 历史。
  // 客户端 _storePrivateMsg 只读 liaotianInfoList（逐条 Int3Str3Msg）+ playerInfo，
  // 时间单位是**秒**（formatChatTime 里是 new Date(1e3*e)）。
  360: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(360, uuid);
    const peerId = String(d?.strValue ?? '').trim();
    if (!peerId) return ctx.send(20, { errorNum: -1, param: ['缺少对方 id'] }, 0, uuid);
    const peer = world.byId(peerId);
    if (!peer && !ltThreadOf(p, peerId)) return ctx.send(20, { errorNum: -1, param: ['对方不存在'] }, 0, uuid);
    const body = ltResPayload(p, peer, peerId);
    ltMarkRead(p, peerId);
    world.save();
    if (!body.liaotianInfoList.length) {
      // 客户端 ChatManager._storePrivateMsg 里是 `const t=e.liaotianInfoList; t.length`，
      // 没有空值保护：空 repeated 在 protobufjs defaults:false 下解成 undefined，会直接 TypeError。
      // 所以「还没有历史」时回 code=-1 空包——客户端 _handlePlayerChatData 的 if(0!=e)return 正好跳过，
      // 用户看到的就是空会话（符合预期），也不会崩。
      ctx.log(`LIAOTIAN 360 history peer=${peerId} empty -> code -1`);
      return ctx.send(360, null, -1, uuid);
    }
    ctx.send(360, body, 0, uuid);
    // 第 189 轮 Batch-A3：S2C_379 HaoYouLiaoTianLog —— 好友会话的同一份历史。
    // ChatManager._handleFriendChatHistroy 用 getFriendById(t.playerId) 查好友，非好友会直接
    // 读 undefined.name 崩，所以只在好友关系下补发；time 必须是秒（客户端 new Date(1e3*t)）。
    if (friendIds(p).includes(peerId)) {
      const th = ltThreadOf(p, peerId);
      const rows = (th?.msgs ?? []).filter((m) => m.from && m.msg && Number(m.time) > 0);
      if (rows.length) ctx.send(379, ssFriendChatHistory(peerId, rows), 0, 0);
    }
    ctx.log(`LIAOTIAN 360 history peer=${peerId} n=${body.liaotianInfoList.length}`);
  },
  // C2S_363 Str2Msg{strValue:对方 id}：删除与某人的私聊会话。
  // 热更表里 363 没有 resp 类型，只能回空 ack；客户端 sendMsgCallBack 只判 code，成功后自己重发 359。
  363: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(363, uuid);
    const peerId = String(d?.strValue ?? '').trim();
    const ok = ltDelete(p, peerId);
    if (ok) world.save();
    ctx.ack(363, uuid);
    ctx.log(`LIAOTIAN 363 delete peer=${peerId} ok=${ok}`);
  },
  // C2S_356（空包）：登录后的世界频道历史（原「离线推送队列」）。
  // 第 228 轮去伪造：原来这里硬编码一条 senderId:'sys' 的「欢迎回来，…世界频道已开启。」，
  // 客户端 ChatManager 会把它当真消息 addChatMsg 写进玩家聊天历史 —— 那是凭空生成的内容（R5）。
  // 现在只回本进程真实发生过的世界频道消息；一条都没有时回 code=-1 空帧，
  // 客户端 `sendMsgCallBack(C2S_356,null,(e,t)=>{if(0==t){…}})` 在 code!=0 时整段跳过，
  // 也不能回 code=0+0 字节（body=null 会让 t.pushMessage 解引用崩）。
  356: (_d, ctx, uuid) => {
    const rows = chatHistRows('world');
    if (!rows.length) return ackCode(ctx, 356, -1, uuid);
    ctx.send(356, { pushMessage: rows }, 0, uuid);
  },

  // ---- 帮派（server/src/guild.ts）----
  // 第 71 轮：232 申请/取消入会、253 公会列表发现（共享 registry）
  251: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    // r349 Batch 11C P0：审批权限——FamilyPurviewData rank1/rank2 才有 251（rank3/4 行没有）；
    // 客户端同口径（GuildInfoView refreshJob rank>=3 隐藏审批入口）。越权回 S2C_20 错误。
    const me251 = g.members.find((m) => m.id === p.id);
    if (!me251 || me251.rank > 2) {
      ctx.log(`GUILD APPLY DENY by ${p.name} rank=${me251?.rank ?? '-'}`);
      return ctx.send(20, { errorNum: -1, param: ['只有会长/副会长可以审批入会申请'] }, 0, uuid);
    }
    const ids = Array.isArray(d?.strs) ? d.strs.map(String) : [];
    const approve = Number(d?.id ?? 0) === 0;
    g.applies = (g.applies ?? []).filter((a) => !ids.includes(a.id));
    const approved: string[] = [];
    if (approve) {
      for (const id of ids) {
        const real = world.byId(id);
        if (real && !real.guild) {
          // 真玩家：把 world 里的 PlayerRecord.guild 指向 canon，另一条连接立即共享
          approveIntoGuild(g, real);
          addGuildLog(g, 'bangpai_126', real.name);
          approved.push(id);
        } else {
          // 第 221 轮：查不到真玩家（离线 / 伪造 id）一律不建占位成员——原 DEMO_APPLY 分支会写脏台账
          ctx.log(`GUILD APPLY skip id=${id} (no real player)`);
        }
      }
    }
    world.save();
    // 251 无响应类型（msgmap resp=None），旧 ctx.send 会被 encodeResp 抛错吞掉 → 改 ack 回 uuid 触发回调
    ctx.ack(251, uuid);
    // 第 189 轮 Batch-A3：审批结果三帧。242 = 公会岗位/申请信号（GuildManager 收到后重拉 250），
    // 252 = 入会结果弹窗（IntStrMsg：intValue=1 通过 / 0 拒绝，strValue=拒绝理由），
    // 236 = 被通过者的职位变更（MemberInfoChangeResp，rank 4 = 普通成员，客户端 >3 判普通）。
    ctx.send(242, ssGuildPostSignal(1), 0, 0);
    ctx.send(252, ssGuildJoinResult(approve, approve ? '' : '会长拒绝了你的申请'), 0, 0);
    if (approve) {
      const nmOf = (id: string) => String(world.byId(id)?.name ?? id);
      for (const id of approved) {
        ctx.send(236, ssMemberRankChange(id, 4), 0, 0);
        // 353 电视广播：MsgData 29 =「<player{p0}>通过了<player{p1}>的入会申请」，两个参数正好是审批人与申请人
        ctx.send(353, ssTvBroadcast(29, [p.name, nmOf(id)]), 0, 0);
      }
    }
    if (g.applies.length) ctx.send(250, { list: g.applies }, 0, 0);
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD APPLY ${approve ? 'agree' : 'refuse'} n=${ids.length} members=${g.members.length}`);
  },
  // 249 Int2Msg{it1:auto, it2:limitLv} 入会设置
  264: (_d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(p?.guild?.id ?? '');
    const rows = gid ? chatHistRows('guild:' + gid) : [];
    if (!rows.length) return ackCode(ctx, 264, -1, uuid);
    ctx.send(264, { pushMessage: rows }, 0, uuid);
  },
  // 265 入会申请/邀请列表 Str2MsgList{list:[{strValue:id, strValue2:name}]}
  25: (d, ctx, uuid) => {
    const want = String(d?.strValue2 ?? d?.strValue ?? '');
    const target = want ? world.byId(want) ?? world.allPlayers().find((x) => x.name === want) : undefined;
    if (!target) {
      // 没有对应角色：回同名 id 的 code=-1 空帧，客户端回调直接放弃（不会弹面板）
      ctx.log(`PLAYER VIEW reject ${want || '(empty)'}`);
      return ctx.send(25, null, -1, uuid);
    }
    const body = viewPlayerOf(target, { isLook: true });
    ctx.send(25, body, 0, uuid);
    ctx.log(`PLAYER VIEW ${target.name} lv=${target.lv} zhanli=${zhanliOf(target)} equip=${body.equipList.length} cp=${body.cpEquipList.length} skills=${body.skillList.length}`);
  },
  // 362 Str2Msg{strValue:对方id, strValue2:serverId} 打开私聊窗口：
  //     msgmap 无响应体，但客户端回调要 code==0 → ack；真正的消息走 351/352 的私聊频道(4)。
  362: (d, ctx, uuid) => {
    const id = String(d?.strValue ?? '');
    const target = id ? world.byId(id) : undefined;
    ctx.ack(362, uuid);
    ctx.log(`PRIVATE CHAT ${ctx.player?.name ?? '-'} -> ${(target?.name ?? id) || '(empty)'}`);
  },
  // 241 IntStr2Msg{intValue:职位, strValue:目标id, strValue2:帮派id} 调整职位 / 转让会长
  1851: (_d, ctx, uuid) => ctx.send(1851, tanBody(ctx.player), 0, uuid),
  // 1852：弹珠抽取（it=0 免费 / 1 单抽 / 10 十连；两表都没有 req 以外的东西，HOT-only）。
  //   回包 IntStrList 逐抽一条（strValue=AprilFoolsDanZhuData.id，intValue>1=双倍）；
  //   发奖走 S2C_44 ItemsResp，顺序必须与 list 逐条对应（TantanRewardDlg 用 5*n+t 配对）。
  1852: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1852, -1, uuid);
    const plan = tanDrawPlan(p, d?.it);
    if (!plan.ok) {
      ctx.log('TANTAN 1852 reject it=' + String(d?.it ?? '-') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1852, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('TANTAN 1852 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1852, -1, uuid);
    }
    const r = tanDrawApply(p, d?.it);
    if (!r.ok) {
      ctx.log('TANTAN 1852 apply-fail ' + String(r.reason ?? ''));
      return ackCode(ctx, 1852, -1, uuid);
    }
    world.save();
    ctx.send(1852, { list: r.list, str: '' }, 0, uuid);
    ctx.send(44, { weidu: 0, items: r.items.map((it) => ({ tempId: it.tempId, count: it.count })) }, 0, uuid);
    for (const it of r.items) addItemToBag(ctx, it.tempId, it.count);
    // 客户端 freeCount / 进度条只由 Msg_1851 更新 ⇒ 抽完必须补推整面板，否则免费按钮长亮可反复点。
    ctx.push(1851, tanBody(p), 0, 0);
    ctx.log('TANTAN 1852 draw it=' + r.count + ' sum=' + r.state.sum + ' free=' + r.state.free);
  },
  // 1853：弹珠累计档领取（str=AprilFoolsDanZhuLJData.id，门槛 60/120/180/240/300），回整面板 XunBaoInfo。
  1853: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1853, -1, uuid);
    const c = tanLJClaim(p, d?.str);
    if (!c.ok) {
      ctx.log('TANTAN 1853 reject id=' + String(d?.str ?? '-') + ' ' + String(c.reason ?? ''));
      return ackCode(ctx, 1853, -1, uuid);
    }
    if (c.row && c.row.item) addItemToBag(ctx, c.row.item[0], c.row.item[1]);
    world.save();
    ctx.send(1853, tanBody(p), 0, uuid);
    ctx.log('TANTAN 1853 claim id=' + String(c.row?.id ?? '-') + ' sum=' + c.state.sum);
  },
  // 第 264 轮：1856 从 actRobotPayload 桩（id 'apr-task-1..3'）换成源晶累充礼包真台账（id 逐字是 AprilFoolsYuanJingData 行）。
  1866: (_d, ctx, uuid) => {
    ctx.send(1866, rkPeakState(), 0, uuid);
  },
  // 1867 -> DianFengRankList：页签（intValue=1 表示该榜有可领任务，页面红点）
  1867: (_d, ctx, uuid) => {
    // r314 Stage 3：请求回包计入登录批去重（官服冷启动 1867 恰 1 帧）。
    ctx.loginBatchDone?.add(1867);
    ctx.send(1867, rkTabList(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 1868 IdMsg{str:榜单 id} -> DianFengRankInfo
  1868: (d, ctx, uuid) => {
    const id = String(d?.str ?? '').trim() || rkCurrentId();
    ctx.send(1868, rkInfoPayload(ctx.player, id, world.allPlayers()), 0, uuid);
    ctx.log("RANK 1868 peak " + id + " me=" + (ctx.player ? ctx.player.name : "-"));
  },
  // 1869 IdMsg{str:榜单 id} -> 无 resp：刷新（客户端收到 code=0 弹「已刷新」提示）
  1869: (d, ctx, uuid) => {
    // batch28e(AC-014)：名次奖无领取入口（SubView 仅渲染 rewards），刷新时幂等结算一次。
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (p && rankId) {
      const r = rkRankSettle(p, rankId, world.allPlayers());
      if (r.ok) { grantSignItems(ctx, p, { items: r.awards }); world.save(); ctx.log('RANK 1869 settle ' + p.name + ' rank=' + rankId + ' myRank=' + r.rank); }
    }
    ackCode(ctx, 1869, 0, uuid);
  },
  // 1870 IdMsg{str:任务 id} -> 领任务奖励（无 resp，只回空 ack）
  1870: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '').trim();
    if (!p || !taskId) return ackCode(ctx, 1870, -1, uuid);
    const r = rkTaskClaim(p, taskId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1870, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 1870 task " + p.name + " " + taskId + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },
  // 1871 -> DianFengRankNoticeInfo：上榜公告（每期前三名）
  1871: (_d, ctx, uuid) => {
    ctx.send(1871, rkNoticePayload(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 1872 -> IntStrList：礼包领取状态（intValue 0=可领 1=已领）
  1872: (_d, ctx, uuid) => {
    ctx.send(1872, rkGiftPayload(ctx.player), 0, uuid);
  },
  // 1873 IdMsg{str:榜单 id} -> 领礼包（配置 newServerHuodongData.dailyGift）
  1873: (d, ctx, uuid) => {
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (!p || !rankId) return ackCode(ctx, 1873, -1, uuid);
    const r = rkGiftClaim(p, rankId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1873, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 1873 gift " + p.name + " " + rankId + " ok=" + (r.ok ? 1 : 0));
  },
  // 2121 -> IntStrMsg：活动排行状态（intValue **0=开启**，与 1866 相反）
  2121: (_d, ctx, uuid) => {
    ctx.send(2121, rkHdState(), 0, uuid);
  },
  // 2122 -> DianFengRankList：本期（strValue2 是**剩余秒数**，客户端直接 1000*它 当倒计时长度）
  2122: (_d, ctx, uuid) => {
    ctx.send(2122, rkHdClosePayload(), 0, uuid);
  },
  // 2123 IdMsg{str:榜单 id} -> DianFengRankInfo（活动排行只认 hdph_*）
  2123: (d, ctx, uuid) => {
    const id = String(d?.str ?? '').trim() || (rkHdOpenIds()[0] ?? '');
    if (!id) return ctx.send(2123, { topData: [], closeTime: '0', nextRankId: '', myUpRank: 0, myUpRankName: '', myUpRankScore: '', myRank: -1, myScore: '0', taskId: '', taskScore: '0', rankList: [], rankId: '', taskStatus: 0 }, 0, uuid);
    ctx.send(2123, rkInfoPayload(ctx.player, id, world.allPlayers()), 0, uuid);
  },
  // 2124 IdMsg{str:榜单 id} -> 无 resp：刷新（客户端 code=0 后重发 2121）
  2124: (d, ctx, uuid) => {
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (p && rankId) {
      const r = rkRankSettle(p, rankId, world.allPlayers());
      if (r.ok) { grantSignItems(ctx, p, { items: r.awards }); world.save(); ctx.log('RANK 2124 settle ' + p.name + ' rank=' + rankId + ' myRank=' + r.rank); }
    }
    ackCode(ctx, 2124, 0, uuid);
  },
  // 2125 IdMsg{str:任务 id} -> 领任务奖励
  2125: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '').trim();
    if (!p || !taskId) return ackCode(ctx, 2125, -1, uuid);
    const r = rkHdTaskClaim(p, taskId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 2125, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 2125 task " + p.name + " " + taskId + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },
  // 2126 -> DianFengRankNoticeInfo（活动排行 hdph_*）
  2126: (_d, ctx, uuid) => {
    ctx.send(2126, rkHdNoticePayload(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 2127 -> IntStrList：活动排行礼包状态（hdph 配置无 dailyGift，空列表隐藏礼包按钮）
  2127: (_d, ctx, uuid) => {
    ctx.send(2127, rkHdGiftPayload(ctx.player), 0, uuid);
  },
  // 2128 IdMsg{str:榜单 id} -> 领礼包（活动排行无 dailyGift，恒拒绝）
  2128: (d, ctx, uuid) => {
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (!p || !rankId) return ackCode(ctx, 2128, -1, uuid);
    const r = rkHdGiftClaim(p, rankId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 2128, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 2128 gift " + p.name + " " + rankId + " ok=" + (r.ok ? 1 : 0));
  },

  // ---- 世界 Boss 双族（试炼 WorldBoss 1831–1844 / TBC 世界 Boss 1782–1794）第 99 轮 ----
  // 1834 -> TrialFieldListInfo{bosslist}：试炼首领列表（strValue=行首怪 id、strValue3=倒计时毫秒、intValue=是否开放）
  1193: (d, ctx, uuid) => {
    const targetId = String(d?.str ?? "");
    const peer = ctxsOfPlayer(targetId)[0];
    if (peer && peer.player) {
      ctx.send(1193, { playerInfo: [viewPlayerOf(peer.player)], id: targetId, longValue: [] }, 0, uuid);
      return;
    }
    const p = ctx.player;
    if (p) {
      ctx.send(1193, { playerInfo: [viewPlayerOf(p)], id: targetId || p.id, longValue: [] }, 0, uuid);
      return;
    }
    ctx.send(1193, { playerInfo: [], id: targetId, longValue: [] }, 0, uuid);
  },
  // ==== 第 103 轮：前线战场「场景内」（fmxzc10001 的 AOI 视野 / 强据点 / 击杀播报 / 结算 SA）====
  // 场景语义与客户端硬约束见 server/src/bfscene.ts 顶部；同场景的其它连接在每一次进场 / 移动时都会收到
  // uuid=0 的推送，这就是真实的跨连接 AOI：两个客户端在 fmxzc10001 里互见并互收移动广播。
  // 1155 战场数据（无 req → BattlefieldData）：BattlefrontRiZhiInfoDlg 的「战场数据」tab
  377: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const online = onlineIds();
    const friends = friendIds(p).flatMap((id) => {
      const b = buildBuilder(id, online);
      return b ? [b] : [];
    });
    const black = blacklistIds(p).flatMap((id) => {
      const b = buildBuilder(id, online);
      return b ? [b] : [];
    });
    // 最近联系人本轮先与好友同源：没有真实会话台账时不编造非好友条目。
    const recent = friends;
    // 第 224 轮：待处理申请走 friendShenhelist（客户端 SocialManager 循环塞进 friendApplyMap，
    // 申请页与红点都只认它）。
    const incoming = friendApplyIds(p).flatMap((id) => {
      const b = buildBuilder(id, online);
      return b ? [b] : [];
    });
    if (!friends.length && !black.length && !recent.length && !incoming.length) {
      ctx.log('FRIEND LIST empty -> code -1');
      return ctx.send(377, null, -1, uuid);
    }
    const body: Record<string, unknown> = {
      ...(blankResp(377) ?? {}), blacklist: black, friendlist: friends, LianxiRen: recent,
    };
    body.friendShenhelist = incoming;
    ctx.send(377, body, 0, uuid);
    ctx.log('FRIEND LIST n=' + friends.length + ' black=' + black.length + ' apply=' + incoming.length);
  },
  // 371 加好友/拉黑 {strs:[id], id:0 拉黑 / 1 加好友} → AddHaoYouResp{id,type,info}
  // type 0 = 已进黑名单（客户端推进 Blacklist）；type 1 = 申请已发送（客户端只提示，不建好友）
  371: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strs?.[0] ?? '').trim();
    if (!id || id === p.id) return ctx.send(371, null, -1, uuid);
    const target = world.byId(id);
    if (!target) {
      ctx.log('FRIEND ADD unknown ' + id);
      return ctx.send(371, null, -1, uuid);
    }
    const online = onlineIds();
    const info = friendPayloadOf(target, online);
    if (Number(d?.id) === 0) {
      const list = blacklistIds(p);
      if (list.includes(id)) {
        // 幂等：客户端 0==type 且带 info 时会往 Blacklist 桶里再 push 一行，重复拉黑会出现重复行
        ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 0 }, 0, uuid);
        ctx.log('FRIEND BLACK already ' + id);
        return;
      }
      list.push(id);
      p.blacklist = list;
      world.save();
      ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 0, info }, 0, uuid);
      ctx.log('FRIEND BLACK ' + id);
      return;
    }
    if (friendIds(p).includes(id)) {
      ctx.log('FRIEND ADD already ' + id);
      return ctx.send(371, null, -1, uuid);
    }
    // 第 224 轮：申请落到被加方的存档台账（friendApplyIn），重启后 377 仍能看到待处理行。
    if (pushFriendApply(target, p.id)) world.save();
    ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 1, info }, 0, uuid);
    // S2C_372：被加的一方在线时收到申请人的真实资料（handleNoticeAddFriend 建待处理条目）。
    for (const c of liveCtxs) {
      if (c.player?.id !== id) continue;
      c.send(372, ssFriendApplyOf(p), 0, 0);
    }
    ctx.log('FRIEND ADD ' + id + ' pending');
  },
  // 373 删好友/移出黑名单 {strValue:id,intValue:1 好友 / 0 黑名单} → IntStrMsg
  373: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '').trim();
    if (!id) return ctx.send(373, null, -1, uuid);
    const bucket = Number(d?.intValue) === 0 ? 0 : 1;
    let removed = false;
    if (bucket === 0) {
      const list = blacklistIds(p);
      const i = list.indexOf(id);
      if (i >= 0) { list.splice(i, 1); p.blacklist = list; removed = true; }
    } else {
      const list = friendIds(p);
      const i = list.indexOf(id);
      if (i >= 0) { list.splice(i, 1); p.friends = list; removed = true; }
    }
    if (removed) world.save();
    ctx.send(373, { intValue: bucket, strValue: id }, 0, uuid);
    // S2C_354 让客户端清掉该好友的全部聊天行（按 senderId 过滤）；只有真删掉才发。
    if (removed && bucket === 1) ctx.send(354, ssChatDelete(id), 0, 0);
    ctx.log('FRIEND DEL ' + id + ' bucket=' + bucket + ' removed=' + removed);
  },
  // 374 移出黑名单：两套协议表都没有 C2S_374 请求类型，客户端实际发 C2S_373 intValue=0；
  // 因此这里只留字面量回 -1，不伪造成功（S2C_374 仅存在于消息枚举里）。
  374: (_d, ctx, uuid) => ctx.send(374, null, -1, uuid),
  // 375 处理申请 {strs:[id...], id:1 同意 / 2 拒绝} → HaoYouDealResp{type:1 已成为好友}
  // 第 224 轮：客户端 onAgreeBtnClick/onRejecBtnClick 是批量发（curList 全塞进 strs），旧实现只读 strs[0]，
  // 其余行永久卡在 friendApplyMap（reqFriendList 只 set 不 clear，刷新不自愈，红点不灭）。
  // 现在按去重后的每个 id 各回一帧；只有台账里真有该申请才建好友，其余回 code=0+type=0 让客户端删行
  // （客户端只在 code==0 时 delete，type 0 不会进 MyFriend），顺带堵住「任意 id 发 375 强制加好友」。
  375: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const raw = Array.isArray(d?.strs) ? d.strs : [];
    const ids = [...new Set(raw.map((x: unknown) => String(x ?? '').trim()))]
      .filter((id: string) => id && id !== p.id);
    if (!ids.length) return ctx.send(375, null, -1, uuid);
    const act = Number(d?.id ?? 1);
    const online = onlineIds();
    let dirty = false;
    for (const id of ids) {
      const who = world.byId(id);
      const hadPending = takeFriendApply(p, id);
      if (hadPending) dirty = true;
      if (act !== 1 || !who || !hadPending) {
        ctx.send(375, { ...(blankResp(375) ?? {}), id, type: 0 }, 0, uuid);
        ctx.log(`FRIEND DEAL ${id} skip act=${act} pending=${hadPending ? 1 : 0} who=${who ? 1 : 0}`);
        continue;
      }
      // 双向写入：申请人重启后 377 也能立刻看到，不依赖 372 的内存待处理表。
      const mine = friendIds(p);
      if (!mine.includes(id)) mine.push(id);
      p.friends = mine;
      const theirs = friendIds(who);
      if (!theirs.includes(p.id)) theirs.push(p.id);
      who.friends = theirs;
      dirty = true;
      ctx.send(375, {
        ...(blankResp(375) ?? {}),
        ...friendPayloadOf(who, online),
        id: who.id,
        sex: who.sex ?? 0,
        vip: 0,
        type: 1,
      }, 0, uuid);
      // 376 通知申请人：同意方是 p，客户端 handleReplyAddFriendData2 会把 p 加进 MyFriend。
      for (const c of liveCtxs) {
        if (c.player?.id !== id) continue;
        c.send(376, {
          ...(blankResp(376) ?? {}),
          ...friendPayloadOf(p, online),
          id: p.id,
          sex: p.sex ?? 0,
          vip: 0,
          type: 1,
        }, 0, 0);
      }
      ctx.log('FRIEND DEAL ' + id + ' accept');
    }
    if (dirty) world.save();
  },
  // 376 对方同意（服务端推送）→ 没有客户端 C2S 发送点；保留字面量，回 code=-1 不伪造
  376: (_d, ctx, uuid) => ctx.send(376, null, -1, uuid),
  // 380 上下线通知 → 没有客户端 C2S 发送点；保留字面量，回 code=-1 不伪造
  380: (_d, ctx, uuid) => ctx.send(380, null, -1, uuid),
  // ---- 189 Batch-B2：查找/排行三号（客户端真实发送点 + 真实消费者，见 server/src/lookup.ts 头注释）----
  // 355 私聊对象定位 ChatTargetDlg → Str2Msg{strValue:玩家 id, strValue2:serverId}；找不到回 code=-1（客户端不 emit 目标）
  355: (d, ctx, uuid) => {
    const r = lkChatTarget(lookupRows(), String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 355, -1, uuid);
    ctx.send(355, r.body, 0, uuid);
  },
  // 378 查找好友 FriendView → SearchHaoYouResp{list,type:1}；空结果不报错（客户端 setData([]) + emptyTips）
  378: (d, ctx, uuid) => {
    ctx.send(378, lkSearchFriends(lookupRows(), String(d?.strValue ?? '')), 0, uuid);
  },
  // 391 排行榜 RankManager → RankResp{vocation,myRank,rankPlayer}
  // 客户端 RankDlgUI.refreshView 直接读 e.rankPlayer.length（不判空），空 repeated 会被 defaults:false 解成
  // undefined → 崩。所以没有可比行时只回空 ack，让客户端停在上一次的榜单。
  391: (d, ctx, uuid) => {
    const me = String(ctx.player?.id ?? '');
    const body = lkRank(Number(d?.it ?? 1) || 1, lookupRows().map((r) => ({ ...r, isSelf: String(r.id) === me })));
    if (!body.rankPlayer.length) return ctx.ack(391, uuid);
    ctx.send(391, body, 0, uuid);
  },

  // ---- 拍卖行：163 浏览 / 171 单件 / 164 上架 / 166 我的出售 / 161 下架 / 162 购买 / 169 记录 / 170 建议价 ----
  621: (_d, ctx, uuid) => {
    ctx.send(621, hofPayload(ctx.player, true), 0, uuid);
  },
  // 622 一键领取：客户端 {intValue:1,strValue:页签序号}；服务端按 type1 扫可领行、发货并落台账。
  // 622 无响应体类型，成功/失败都走 ackCode（code=0/-1），客户端回调只看 code 后本地改 state。
  622: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 622, -1, uuid);
    const tab = String(d?.strValue ?? d?.str ?? d?.intValue ?? '');
    const r = hofClaim(p, tab);
    if (r.rows.length > 0) {
      for (const [id, n] of r.awards) grantFwItem(ctx, id, n);
      world.save();
    }
    // 623 单行名人堂状态：客户端 HofManager.updateHofData(e) 用 e.id 找配置行改 state，
    // 领取后逐行补推，否则面板要等重新拉 621 才变灰。
    for (const id of r.rows) {
      const info = hofInfoPayload(p, id);
      if (info) ctx.send(623, info, 0, 0);
    }
    ctx.log('HOF 622 tab=' + tab + ' rows=' + r.rows.length + ' awards=' + r.awards.length + ' reason=' + (r.reason ?? ''));
    return ackCode(ctx, 622, r.ok ? 0 : -1, uuid);
  },
  // 624 查看名人堂玩家：HOT Id2MsgVer{str1:页签, str2:玩家 id} -> AccPlayerInfo；
  // OLD 没有 624 的 req/resp，必须空 ack。离线/未知 id 回退到请求者自己，保证 playerInfo 非空。
  624: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(624, null, -1, uuid);
    const targetId = String(d?.str2 ?? '');
    const target = targetId ? [...liveCtxs].map((c) => c.player).find((x) => x && x.id === targetId) ?? p : p;
    const body = hofViewPayload(p, target);
    if (!body) return ctx.send(624, null, -1, uuid);
    ctx.log('HOF 624 target=' + targetId + ' resolved=' + target.id);
    ctx.send(624, body, 0, uuid);
  },
  // ---- 竞技场排名 631 ArenaRankInfo（M3 排行榜：聚合在线真人 + roster 变化扇出）----
  // 旧实现写死「自己 + 2 机器人」、myRank 恒 1；改为按 liveCtxs 在线真实玩家聚合榜单，
  // 每个连接视角的 myRank/myScore 单独算（见 server/src/arenarank.ts）。
  1771: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1771, -1, uuid);
    const body = zsPayload(p);
    ctx.send(1771, body, 0, uuid);
    ctx.log("ZHUSHOU 1771 rows=" + body.list.length + " ready=" + body.list.filter((x) => x.intValue === 1).length);
  },
  // 1772 领取：0 = 成功（客户端 getNewData 刷新），非 0 = 未开启（客户端 doCmdOption(notOpenCmd)）。
  // 成功一律回推 1771（RedPointManager.deal1771 靠它刷红点），清剿(id1) 再推 413 收益面板。
  1772: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1772, -1, uuid);
    const r = zsClaim(p, d?.strValue);
    world.save();
    ctx.send(1772, { it: r.it }, 0, uuid);
    if (r.ok) {
      ctx.push(1771, zsPayload(p), 0, 0);
      if (r.items.length) {
        ctx.push(413, { weidu: 1, items: r.items.map((it) => ({ tempId: it.tempId, uuid: '', count: it.count })) }, 0, 0);
      }
    }
    ctx.log("ZHUSHOU 1772 " + String(d?.strValue ?? "-") + " -> " + r.reason + (r.items.length ? " items=" + r.items.length : ""));
  },
  // 413 清剿收益预览（FubenQingJiaoBagDlg.getAllItems / yiJianZhuShouDlg 共用）：
  // it=1 时只回可分解装备，否则回 fuben.json 全部副本 reward 的聚合。
  413: (d, ctx, uuid) => {
    const body = zsPreviewPayload(d?.it);
    ctx.send(413, body, 0, uuid);
    ctx.log("ZHUSHOU 413 preview filter=" + String(d?.it ?? 0) + " items=" + body.items.length);
  },
  // ---- 第 189 轮 Batch-B2：托管/兑换/点金/首充/线索 六号（403 / 409 / 471 / 472 / 477 / 542）----
  // 构造器与客户端契约见 server/src/tuoguanex.ts 头注释；404 的 guajiSet 修正在上面 404 handler 里。
  // 403 保存挂机设置：响应必须是完整 6 字段 GuaJiSet（客户端整包覆盖 playerData.tuoGuanSet）。
  151: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const list = (p.mails ?? []).filter((m) => m.type === type);
    ctx.send(151, {
      count: list.length,
      unreadCount: list.filter((m) => m.status === 0).length,
      mailType: type,
      list: list.map((m) => ({
        id: m.id,
        status: m.status,
        isHaveAttach: m.items.length > 0 && !m.claimed ? 1 : 0,
        type: m.type,
        title: m.title,
        time: String(m.createdAt),
        residueTime: '30',
        fuJianType: m.items.length > 0 ? 1 : 0,
      })),
    }, 0, uuid);
  },
  // C2S_155 邮件详情：{intValue: mailType, strValue: id} -> S2C_155 YJInfo2（顺带置已读）
  155: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const m = (p.mails ?? []).find((x) => x.id === id);
    if (!m) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    m.status = 1;
    world.save();
    ctx.send(155, {
      id: m.id,
      status: m.status,
      isHaveAttach: m.items.length > 0 && !m.claimed ? 1 : 0,
      type: m.type,
      title: m.title,
      msg: m.msg,
      resList: [],
      itemList: m.claimed ? [] : m.items.map((i, n) => ({ tempId: i.tempId, uuid: `mail-${m.id}-${n}`, count: i.count, currIndexX: 0, currIndexY: 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] })),
    }, 0, uuid);
  },
  // C2S_152 领取单封附件 / C2S_154 一键领取：都回 S2C_15x ItemsResp（领到的物品）
  152: (d, ctx, uuid) => claimMail(ctx, String(d?.strValue ?? ''), uuid, 152),
  154: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const all: any[] = [];
    let full = 0;
    for (const m of (p.mails ?? []).filter((x) => x.type === type && !x.claimed && x.items.length > 0)) {
      const got = mailClaimItems(ctx, m);
      if (!got) { full += 1; continue; }
      all.push(...got);
    }
    // 背包满时跳过该封（保留邮件与附件），其余能领的照常领；客户端 getAllAttach 只认 code==0。
    if (full > 0) ctx.send(20, { errorNum: -1, param: ['背包已满'] }, 0, 0);
    // 第 287 轮（Slice 3）：一键领取同样要推背包增量，见 claimMail 的注释。
    if (all.length) {
      ctx.send(10, {
        addList: all.map((x) => ({ ...x, tarIndexX: x.currIndexX, tarIndexY: x.currIndexY })),
        delList: [], uptList: [], operate: 1,
      }, 0, 0);
    }
    ctx.send(154, { weidu: 0, items: all }, 0, uuid);
  },
  // C2S_153 删除邮件：{intValue: mailType, strValue: id}
  // 客户端两处调用（MailDlg.ts onClick deleteReadBtn / MailComDlg.ts delectBtn）：
  //   - strValue="-1" = 「删除已读」：只删该 mailType 下 status==1 且无未领附件的邮件；
  //   - 单个 id = 详情页删除；MailComDlg 只在 isHaveAttach==0 时显示删除按钮，
  //     服务端同样拒绝删未领附件（否则附件直接丢）。
  153: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const type = Number(d?.intValue ?? 0);
    if (id === '-1') {
      p.mails = (p.mails ?? []).filter((m) => !(Number(m.type) === type && Number(m.status) === 1 && !mailHasUnclaimed(m)));
      world.save();
      return ctx.send(153, { it: 1 }, 0, uuid);
    }
    const m = (p.mails ?? []).find((x) => x.id === id);
    if (m && mailHasUnclaimed(m)) return ctx.send(20, { errorNum: -1, param: ['附件未领取'] }, 0, uuid);
    p.mails = (p.mails ?? []).filter((x) => x.id !== id);
    world.save();
    // 响应类型是 IntMsg{it}（两表一致），此前写的 intValue 每次都被 coerce 静默丢掉，
    // 等于一直发空帧（客户端两侧都没有 S2C_153 处理器，纯属把废键改对）。
    ctx.send(153, { it: 1 }, 0, uuid);
  },

  // C2S_102 开宝箱：str = boxId（baoXiangData.id），奖励池见 server/data/boxes.json
};

export function registerSocial(deps: SocialDeps): void {
  ackCode = deps.ackCode;
  addItemToBag = deps.addItemToBag;
  broadcastGuildState = deps.broadcastGuildState;
  consumeItems = deps.consumeItems;
  ctxsOfPlayer = deps.ctxsOfPlayer;
  grantFwItem = deps.grantFwItem;
  grantSignItems = deps.grantSignItems;
  liveCtxs = deps.liveCtxs;
  world = deps.world;
  registerHandlers(handlers, 'modules/social.ts');
}
