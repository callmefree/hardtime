// 服务端共享能力接口（Stage 1 起按模块实际用量逐批扩充）。
//
// 目标：modules/*.ts 不再直接 import index.ts（那会形成循环），而是由 index.ts 在启动时
// 构造一个 ServerDeps 传进每个模块的 register(deps)。模块内所有「跨模块能力」都从这里取：
//   - world / liveCtxs：存档与在线连接集合；
//   - send / push / ack / ackCode：单连接回包四件套（rollback 点：转发到 Ctx 上的同名方法）；
//   - pushAttrs / addItems / enterMapAt：属性变更、入包、换图的公共后置动作；
//   - broadcast*：房间/公会/场景的扇出。
//
// 约束：本文件不允许 import 任何 server/src 下的实现文件（只用 import type），否则依赖图会
// 从「modules -> core <- index」退化成「modules <-> index」。
import type { Ctx, ReqBody, SpawnPoint } from './types.ts';
import type { TaskDef } from '../modules/shared/task/tasks.ts';
import type { ItemRecord, MailRecord, PlayerRecord, World } from './store.ts';
import type { RoomState } from '../modules/shared/room/rooms.ts';
import type { CopyViewBody, CopyViewOpts } from '../modules/shared/fuben/copyscene.ts';
import type { MonsterState } from './scene.ts';
import type { FfAllocState } from '../modules/fuben_room/fubenflow.ts';
import type { MotaPeer } from '../modules/shared/guild/mota.ts';
import type { GjRun } from '../modules/tuoguan/tuoguanstate.ts';
import type { MotaState } from '../modules/shared/guild/mota.ts';
import type { LookupPlayer } from '../modules/social/lookup.ts';
import type { Listing } from '../modules/shop/auction.ts';
import type { B4Result } from '../modules/shared/misc/b4misc.ts';
import type { GlScene } from '../modules/guild/guildlong.ts';

/** 单连接回包/推送/空 ack：等价于 ctx.send / ctx.push / ctx.ack，抽出来是为了模块不依赖 Ctx 类。 */
export interface SendApi {
  send(ctx: Ctx, msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  push(ctx: Ctx, msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  ack(ctx: Ctx, msgId: number, uuid?: number): void;
}

/** 服务端在启动时注入给每个模块的共享能力集合（只增不改语义；新增字段必须同步 index.ts 的构造点）。 */
export interface ServerDeps extends SendApi {
  /** 存档根对象（单例）。模块只调 world.save()/world.byId() 等既有方法，不自己读文件。 */
  world: World;
  /** 在线连接集合（广播扇出用）。只读遍历，增删仍由 index.ts 的连接生命周期管理。 */
  liveCtxs: Set<Ctx>;
  /** 属性下发（S2C_1/2/3 三键 + 昵称等），等价于 index.ts 的 pushAttrs。 */
  pushAttrs(ctx: Ctx, id: string, attrs: { key: number; value: string }[], uuid?: number): void;
  /** 换图/传送统一入口（含场景加入、S2C_201、视野重播等后置动作）。 */
  enterMapAt(ctx: Ctx, mapId: string, x: number, y: number, uuid?: number): void;
  /** 入包：按 tempId 堆叠，返回是否成功（背包满/非法 id 为 false）。 */
  addItems(ctx: Ctx, tempId: string, count: number): boolean;
  /** 入包到 bag 0 并推 S2C_33 入包提示（任务奖励等「立刻可见」场景）。 */
  addItemsBag0(ctx: Ctx, tempId: string, count: number): boolean;
  /** 给单个玩家推当前货币（money/gold/bind 等），uuid 决定是否回显请求号。 */
  pushMoney(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 房间扇出：房间成员全体推 S2C_303/304 等（index.ts 的 broadcastRoom）。 */
  broadcastRoom(room: RoomState, trigger?: Ctx): void;
  /** 通用扇出：对在线连接集合里满足 filter 的连接各发一帧。 */
  broadcast(msgId: number, body: Record<string, unknown> | null, filter?: (c: Ctx) => boolean): number;
  /** 存档落盘（等价 world.save()；单独列出来是为了模块不直接拿 world 时也能存档）。 */
  save(): void;

  // ── Batch 1 / gm 起用：带 code 的回执与钱包/背包后置推送 ──────────────────────────
  /** 带 code 的回执：code=0 等价 ctx.ack，非 0 走 ctx.push(msgId, null, code, uuid)（index.ts 的 ackCode）。 */
  ackCode(ctx: Ctx, msgId: number, code: number, uuid?: number): void;
  /** 背包里某 tempId 的总数量（跨所有背包维度）。 */
  countItem(p: PlayerRecord, tempId: string): number;
  /** 批量扣道具：任一项不足则整体失败并返回 false（不改动存档）。 */
  consumeItems(p: PlayerRecord, need: Array<{ tempId: string; count: number }>): boolean;
  /** 按 tempId 推 S2C_33 入包/出包行（addList/delList/uptList）。 */
  pushItemStock(ctx: Ctx, p: PlayerRecord, tempId: string): void;
  /** 背包行 ItemInfo 组装（含装备明细/锁/绑定等），opts.forList 决定是否带 createTime。 */
  bagItemInfoOf(
    it: ItemRecord,
    bag: number,
    slot: number,
    createdAt: number | string,
    opts?: { forList?: boolean; withTar?: boolean },
  ): Record<string, unknown>;
  /** 入包到 0 号背包并推 S2C_33（等价 addItemToBag 的 0 号分支）。 */
  pushBag0(ctx: Ctx, tempId: string, count: number): void;
  /** 代金券/源晶等「框架发放」入包口：10002/10004 走货币，I 前缀装备走背包，其余拒绝。 */
  grantFwItem(ctx: Ctx, tempId: string, count: number): boolean;
  /** 通用入包口（含羁绊等 onGet 钩子），返回是否成功。 */
  addItemToBag(ctx: Ctx, tempId: string, count: number): boolean;
  /** 推 money 双键（10001/10002）。 */
  pushMoneyAll(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 推 gold 双键（10003/10004）。 */
  pushGoldAll(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 已穿装备（bag 2/3）的平均等级，用于属性面板 equipLv。 */
  equipLvOf(p: PlayerRecord): number;
  /** 复活并重推血量（reason 只进日志）。 */
  revivePlayer(ctx: Ctx, reason: string, uuid?: number): void;
  /** 停挂机（run 缺省取当前玩家托管状态）。 */
  armGuaJiStop(ctx: Ctx, run?: GjRun): void;
  /** 魔塔 tick 并推公告，返回状态是否变化。 */
  motaTickNotice(st: MotaState, trigger: Ctx): boolean;

  // ── Batch 1 / misc 起用：签到发奖、春节发奖、跨服挑战请求归一化 ──────────────────
  /** 签到奖励发放（虚拟币进钱包、实物进背包，末尾统一补推钱包四键）。 */
  grantSignItems(ctx: Ctx, p: PlayerRecord, row: { items: [string, number][] }): void;
  /** 活动发奖（exp/money/gold/道具混发），返回实际发放明细串。 */
  springGrantAwards(ctx: Ctx, list: Array<{ tempId: string; count: number }>): string[];
  /** 跨服挑战请求体归一化（teamInfo/id/type/yingDiId）。 */
  krChallengeReqOf(d: unknown): { team: Array<{ playerId: string; skillIdx: number }>; id: string; type: number; yingdiId: string };

  // ── Batch 1 / social 起用：公会扇出、邮件领取、多端连接、查看他人 ────────────────
  /** 公会状态扇出（S2C_233/250 等），trigger 是发起者连接（不会重复发给自己）。 */
  broadcastGuildState(guildId: string, trigger: Ctx): void;
  /** 邮件附件领取（含 S2C_10 增量与回执），msgId 决定回哪个号。 */
  claimMail(ctx: Ctx, id: string, uuid: number, msgId: number): void;
  /** 同一玩家的所有在线连接（多端同步用）。 */
  ctxsOfPlayer(playerId: string): Ctx[];
  /** 查看他人列表（全服玩家 + 在线标记）。 */
  lookupRows(): LookupPlayer[];
  /** 邮件附件入包，返回发放明细行（形状由 index.ts 决定，模块只做透传）。 */
  mailClaimItems(ctx: Ctx, m: MailRecord): unknown[];
  // ── Batch 2 / shop 起用：商城/拍卖/仓库/日常事件/累充钱包 ────────────────────────
  /** 仓库存入（addCangPinItem）：写进仓库维度，返回是否成功。 */
  addCangPinItem(ctx: Ctx, tempId: string, count: number): boolean;
  /** 拍卖行当前挂牌（world.auction() 的活引用；调用方可直接 push 新挂牌）。 */
  auctionAll(): Listing[];
  /** 我的出售载荷（S2C_166/164/161 的 pmList 部分）。 */
  auctionMine(ctx: Ctx): Record<string, unknown>;
  /** 拍卖分页载荷（S2C_163/171 的 pmList/pmUnionList/totalCount）。 */
  auctionPage(ctx: Ctx, d: unknown): Record<string, unknown>;
  /** 市场变更扇出：给其他在线连接各推一帧 S2C_163（载荷按各自 player.id 单独算）。 */
  broadcastAuction(trigger: Ctx): void;
  /** B4 事务提交（账本/发放/状态落库 + 后续推送），等价 index.ts 的 b4Commit。 */
  b4Commit(ctx: Ctx, p: PlayerRecord, r: B4Result): void;
  /** 日常事件 → S2C_423 逐行进度推送，返回命中的行数。 */
  dailyPush(ctx: Ctx, key: string): number;
  /** 红点刷新扇出。 */
  pushRedPoint(ctx: Ctx): void;
  /** 推 wallet 四键（10001/10002 同值、10003/10004 同值）。 */
  pushWalletAll(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 玩家某 tempId 的现存数量（充值礼包 countOf 注入用）。 */
  rcCountOf(p: PlayerRecord, tempId: string): number;
  /** 本地模拟充值成功后的同步推送：475 → 478/1612 槽位 → 479 角标。 */
  rcPushRechargeOk(ctx: Ctx, p: PlayerRecord, giftId: number): void;
  /** 充值钱包落账：p.money/p.gold 实加 + 10001..10004 四键推送。 */
  rcWalletCommit(ctx: Ctx, p: PlayerRecord, w?: { money?: number; gold?: number }): void;
  /** 尊享档位 id 列表（zunXiangData 表，进程内缓存）。 */
  zunXiangIds(): string[];
  /** 帧解析时捞到的原始 id 列表（无 req 体型的号靠它取参）；取出后清空 index 侧副本。 */
  takeLastRawIds(): string[];
  // ── Batch 2 / blacksmith 起用：强化/锻造/分解/坐骑信息 ──────────────────────────
  /** 冷启动提示（source 区分入口：1344 主界面 / lookPlot 查看他人）。 */
  noteColdStart(ctx: Ctx, source: '1344' | 'lookPlot'): void;
  /** 锻造回显：把当前装备的锻造/继承状态推回客户端。 */
  pushForgeEcho(ctx: Ctx, p: PlayerRecord, it: ItemRecord, uuid?: number): void;
  /** 坐骑信息推送（S2C 号与时序由 index.ts 决定）。 */
  pushMountInfo(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 某维度/部位的当前强化等级。 */
  strengthLvOf(p: PlayerRecord, weidu: number, part: number): number;
  /** 强化总览载荷（S2C_72）。 */
  strengthVerPayload(p: PlayerRecord): Record<string, unknown>;
  // ── Batch 2 / skill_talent 起用：技能列表与场景扇出 ──────────────────────────────
  /** 跨服展示用 ViewPlayer（playerMsg.serverId 统一成 sN 形态）。 */
  hjViewPlayer(p: PlayerRecord): unknown;
  /** 登录与技能升级共用的技能行（S2C_193 SkillsMsg 的 skillList）。 */
  loginSkillList(p: PlayerRecord): Array<Record<string, unknown>>;
  /** 同一场景的在线连接（含自己）；用于场景内广播，调用方自己判 c !== ctx。 */
  scenePeersOf(ctx: Ctx): Ctx[];
  // ── Batch 3A / bag_equip 起用：背包维度、外观/掉落/任务扇出、宝石事务回滚 ─────────
  /** 背包维度编号表（1..8，与客户端 ItemManager 的维度一致）。 */
  BAG_IDS: number[];
  /** 装备对比占位行（equipList 为空时客户端对比面板要有一行）。 */
  EQUIP_COMPARE_PLACEHOLDER: Record<string, unknown>;
  /** 掉落物被拾取后，把 S2C_90 删除帧扇出给同场景其他连接。 */
  broadcastDropRemoval(picker: Ctx, ids: string[]): void;
  /** 宝石事务回滚（退回已扣成本）。 */
  bsRefund(ctx: Ctx, p: PlayerRecord, refunds?: Array<{ tempId: string; count: number }>): void;
  /** 宝石钱包快照（失败回滚用）；无宝石态返回 undefined。 */
  bsSnap(p: PlayerRecord): unknown;
  /** 宝石钱包回滚到快照。 */
  bsRestore(p: PlayerRecord, snap: unknown): void;
  /** 宝石事务扣费：任一项不足返回 false 且不改存档。 */
  bsSpend(ctx: Ctx, p: PlayerRecord, costs?: Array<{ tempId: string; count: number }>): boolean;
  /** 战斗 buff 推送（tId/wireMs 来自技能表）。 */
  pushBuff(ctx: Ctx, tId: string, wireMs: number, skillId?: string, skillUUID?: string, timerMs?: number): void;
  /** 单张卡牌道具的数量推送。 */
  pushCardItemCount(ctx: Ctx, p: PlayerRecord, tempId: string): void;
  /** 货币包一次性多键推送。 */
  pushCurrencyPack(ctx: Ctx, p: PlayerRecord, uuid?: number): void;
  /** 扩展属性（经验等）增量推送，带 extPushed 去重。 */
  pushExtend(ctx: Ctx): void;
  /** 全量玩家快照（换装/装扮后整体重推 S2C_4 增量）。 */
  pushFullPlayerSnapshot(ctx: Ctx): void;
  /** 符文（福文）持有态推送 S2C_989。 */
  pushFw989(ctx: Ctx, p: PlayerRecord, runeId: string): void;
  /** 外观推送（type 决定时装/坐骑等类别）。 */
  pushWaiGuan(p: PlayerRecord, type: number): void;
  /** 状态机任务刷新（why 只进日志）。 */
  refreshStateTasks(ctx: Ctx, why: string): void;
  // ── Batch 3A / guild 起用：公会扇出、公会龙/矿战/战场房间、官职变更 ──────────────
  /** 公会龙（GuildLong）状态扇出；scene 区分 long（公会龙）/ ult（终极 BOSS）。 */
  broadcastGuildLong(guildId: string, scene: GlScene, trigger: Ctx): void;
  /** 公会矿战状态扇出。 */
  broadcastGuildMine(guildId: string, trigger: Ctx): void;
  /** 公会战场房间/踢人扇出（kind 决定是推房间还是踢人；kickedId 只在 kick 时有值）。 */
  broadcastGuildRoomDetail(guildId: string, scene: GlScene, kind: 'room' | 'kick', trigger: Ctx, kickedId?: string): void;
  /** 公会战状态扇出。 */
  broadcastGuildWar(guildId: string, trigger: Ctx): void;
  /** 官职变更：落库 + 扇出（posRaw 按客户端语义夹取）。 */
  changeGuildRank(ctx: Ctx, msgId: number, uuid: number, targetId: string, posRaw: number): void;
  /** 公会龙「周围玩家」查询回包（msgId 决定推 1634/1814）。 */
  glAroundReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会龙入场（join）。 */
  glJoinReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会龙踢人。 */
  glKickReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会龙伙伴上场/下场（add=true 加，false 移除）。 */
  glPartnerReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number, add: boolean): void;
  /** 公会龙退出。 */
  glQuitReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会龙房间信息（房间/成员/准备态）。 */
  glRoomReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会龙开战。 */
  glStartReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void;
  /** 公会成员视图（真实档案 + 在线标记），扇出与列表共用。 */
  guildViews(ctx: Ctx): Record<string, unknown>[];
  // ── Batch 3B / recharge_gift 起用：基金档位、战令面板体、春节/新年版面与 0 号背包回滚 ──
  /** 基金档位行（fundData 按 type 过滤、按 id 升序；items/superItems 为 [tempId, count] 对）。 */
  fundRows(type: number): Array<{
    idx: number;
    id: number;
    cfgId: string;
    conditionPara: number;
    items: [string, number][];
    superItems: [string, number][];
    state: number;
  }>;
  /** 离线替代：等级达到该基金最低档要求即视为已购买。 */
  boughtFund(p: PlayerRecord, type: number): boolean;
  /** 战令面板体（426 回包；老表按 isHot 裁掉 period 键）。 */
  zhanLingBody(p: PlayerRecord): Record<string, unknown>;
  /** 鱼店购买（qingRen 区分新年 / 春节两套号段与回执）。 */
  fishShopBuy(d: ReqBody, ctx: Ctx, uuid: number, qingRen: boolean): void;
  /** 新年/春节兑换奖励领取（qingRen 区分号段）。 */
  nyClaimReward(d: ReqBody, ctx: Ctx, uuid: number, qingRen: boolean): void;
  /** 0 号背包某 tempId 的当前行快照（发放前取，失败时用于回滚）。 */
  springBag0Snapshot(p: PlayerRecord, tempId: string): Array<{ uuid: string; count: number; slot?: number }>;
  /** 按快照把 0 号背包多发的部分扣回（差额回滚）。 */
  springPushBag0Spend(ctx: Ctx, tempId: string, snap: Array<{ uuid: string; count: number; slot?: number }>): void;
  // ── Batch 3B / activity 起用：活动兑换购买、HG 红点、签到信息推送 ──
  /** 活动兑换购买（愚人节/春节等共用，d 为原始请求体）。 */
  afExchangeBuyHandler(d: ReqBody, ctx: Ctx, uuid: number): void;
  /** HG/海归红点就绪推送（ids 为可领条目，now 为服务器毫秒）。 */
  pushHgReady(ctx: Ctx, ids: string[], now: number): void;
  /** 签到信息推送（S2C 号与时序由 index.ts 决定）。 */
  pushQdInfo(ctx: Ctx): void;
  // ── Batch 4A / task 起用：任务奖励/接取/主线自动接取、刷怪表与剧情家园图 ──
  /** 刷怪点表（server/data/spawns.json，按 mapId 分组）。 */
  SPAWNS: Record<string, SpawnPoint[]>;
  /** 剧情「家园图」id（主线 1391/1393 的家园传送点）。 */
  PLOT_HOME_MAP: string;
  /** 任务奖励发放（exp/money/道具 + 状态推进）。 */
  grantReward(ctx: Ctx, def: TaskDef | undefined): void;
  /** 接取任务核心（422/421 共用；why 只进日志）。 */
  acceptTaskCore(ctx: Ctx, p: PlayerRecord, id: string, why?: string): boolean;
  /** 主线自动接取（状态机推进后补接后续主线）。 */
  autoAcceptMainlineTasks(ctx: Ctx, p: PlayerRecord): void;
  // ── Batch 4A / fuben_room 起用：房间生命周期、副本视图扇出、魔塔/年兽/战利品台账 ──
  /** 副本视图扇出到指定房间（playerId/guildId 为空表示全房间/全公会）。 */
  broadcastCopyViewAt(mapId: string, roomId: string, playerId?: string, guildId?: string): void;
  /** 魔塔状态扇出（guildId 为空时按全局）。 */
  broadcastMota(guildId: string, trigger: Ctx): void;
  /** 副本领取态（首通/亲交），按玩家懒初始化。 */
  claimStateOf(p: PlayerRecord): { claimed?: Record<string, true>; qingjiao?: Record<string, { count: number; done: boolean }> };
  /** 副本视野载荷的上下文参数（楼层/队长/挑战标记/击杀数）。 */
  copyViewOptsOf(ctx: Ctx): CopyViewOpts;
  /** 副本视野载荷（S2C_200/203 的 body）。 */
  copyViewPayloadFor(ctx: Ctx): CopyViewBody;
  /** 战利品分配台账 key（团队 room:<roomId> / 单刷 solo:<playerId>:<mapId>）。 */
  fbAllocBattleKey(ctx: Ctx, p: PlayerRecord): string;
  /** 战利品分配台账（进程内，重启即清）。 */
  fbAllocLedger: Map<string, FfAllocState>;
  /** 取台账并按 30 分钟 TTL 判新战斗。 */
  fbAllocStateFresh(key: string): FfAllocState;
  /** 分配面板用的真实玩家档案（world 只有 byId）。 */
  fbPlayerOf(id: string): PlayerRecord | null;
  /** RoomState → fubenflow 的 FfRoomSlim（members 收成 id 数组）。 */
  fbRoomSlim(room: RoomState | null | undefined): { roomId: string; mapId: string; leaderId: string; members: string[]; rejects: string[]; startedAt: number } | null;
  /** 副本解散（清房间 + 扇出）。 */
  fubenDissolve(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void;
  /** 退出副本房间（targetId 为空表示自己退）。 */
  fubenExit(ctx: Ctx, room: RoomState, targetId: string, msgId: number, uuid: number): void;
  /** 本地已配置的副本 id 列表（server/data/fuben.json 的键）。 */
  fubenIds(): string[];
  /** 加入副本房间（含申请/直入两条路径）。 */
  fubenJoin(ctx: Ctx, room: RoomState, d: Record<string, unknown> | null, msgId: number, uuid: number): void;
  /** 开本（全员就绪后切图）。 */
  fubenStart(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void;
  /** 副本掉落行入包（I 前缀/装备走背包，10010 经验、10011/10002 钱、10003/10004 金）。 */
  grantDropRows(ctx: Ctx, rows: Array<{ tempId: string; count: number }>): void;
  /** 幻境战场队伍载荷（S2C_2099 MzTeam）。 */
  hjTeamBody(mapId: string, self: PlayerRecord | null | undefined): Record<string, unknown>;
  /** 副本图判定（f1001 普通副本 / fmj1001 大秘境）。 */
  isCopyMap(mapId: string): boolean;
  /** 离开房间实例（切图/退本时清实例与视野）。 */
  leaveRoomInstanceOnExit(ctx: Ctx, oldRoomId: string): void;
  /** 房间到齐后统一切图，返回是否真的开本。 */
  maybeLaunchRoom(room: RoomState, trigger?: Ctx): boolean;
  /** 魔塔公告单发（kind 决定文案）。 */
  motaNoticeOne(playerId: string, kind: number, trigger?: Ctx): void;
  /** 魔塔同场对手列表。 */
  motaPeerList(ctx: Ctx): MotaPeer[];
  /** 按 id 批量取魔塔对手视图。 */
  motaViewsByIds(ctx: Ctx, ids: string[]): Record<string, unknown>[];
  /** 申请列表扇出（房主视角）。 */
  pushApplyList(room: RoomState): void;
  /** 副本申请列表扇出。 */
  pushFubenApply(room: RoomState): void;
  /** 年兽回执（msgId 决定回哪个号）。 */
  replyNianShou(ctx: Ctx, msgId: number, uuid: number): void;
  /** 房态推送号（HOT 703 / OLD 303）。 */
  roomPushId(): number;
  /** 房间列表回包（按 mapId 过滤）。 */
  sendRoomList(ctx: Ctx, uuid: number, mapId: string): void;
  /** TBC 复活退出（msgId 决定回哪个号）。 */
  tbReliveExit(msgId: number, ctx: Ctx, uuid: number): void;
  // ── Batch 4B / combat_scene 起用：战斗结算常量、场景同屏扇出、托管/挂机、PK 回放 ──
  /** 暴击率（环境变量 CRIT_RATE，默认 0.007）。 */
  CRIT_RATE: number;
  /** 暴击倍率（固定 1.5）。 */
  CRIT_MUL: number;
  /** 仇恨超时毫秒（固定 30000）。 */
  HATE_MS: number;
  /** 全局时间缩放（环境变量 TIME_SCALE，默认 1）。 */
  TIME_SCALE: number;
  /** 技能伤害系数表（skillId → 系数）。 */
  SKILL_DMG_COEF: Record<string, number>;
  /** 战场同图连接（except 为排除者）。 */
  bfScenePeers(mapId: string, except?: Ctx): Ctx[];
  /** 当前图存活 boss 的 id 列表。 */
  bossListOf(mapId: string): string[];
  /** 竞技场排行扇出。 */
  broadcastArenaRank(): void;
  /** 清掉 enterRole 后那次挂机信息主动推。 */
  clearGuaJiInfo(ctx: Ctx): void;
  /** 清托管（停挂机并回执）。 */
  clearGuaJiStop(ctx: Ctx): void;
  /** 传送落地（msgId 决定回哪个号；bossId 决定副本实例）。 */
  doTransfer(ctx: Ctx, msgId: number, mapIdRaw: unknown, transferIdRaw: unknown, bossIdRaw: unknown, uuid: number): void;
  /** 传送门召唤（同图玩家一起过图）。 */
  gateSummon(ctx: Ctx): void;
  /** 挂机信息回包体（S2C_404）。 */
  guaJiInfoBody(ctx: Ctx, run: GjRun, now: number): Record<string, unknown>;
  /** 幻境战场收割 tick（reqMapId 为空按玩家当前图）。 */
  hjHarvestTick(ctx: Ctx, reqMapId?: string): void;
  /** 怪物上线/移动的 S2C_17 体。 */
  monsterMsg(m: MonsterState, officialMap?: boolean): Record<string, unknown>;
  /** 怪物死亡结算（掉落/经验/任务推进）。 */
  onMonsterDead(ctx: Ctx, id: string): void;
  /** 血量变化后的剧情触发推送。 */
  plotPushOnHp(ctx: Ctx, p: PlayerRecord, cur: number): void;
  /** PK 战斗预览体。 */
  pvpCombatPreview(p: PlayerRecord, targetId: string): Record<string, unknown>;
  /** PK 回放体（arena 战报）。 */
  pvpReplayCombat(arc: { a: { id: string; name: string; lv: number; vocation: number }; b: { id: string; name: string; lv: number; vocation: number }; aWins: boolean; id: string }): Record<string, unknown>;
  /** 同屏其他玩家（按坐标半径过滤）。 */
  sceneOthers(ctx: Ctx, x: number, y: number): Ctx[];
  /** 技能 buff 静态信息（castSkillId 决定基础技能与时长）。 */
  skillBuffInfo(castSkillId: string): { tId: string; baseSkillId: string; durationMs: number } | null;
  /** 技能蓝耗。 */
  skillMpCost(skillId: string): number;
  // ── Batch 4B / auth 起用：登录/创角/断线重登的玩家摘要与进角色 ──
  /** S2C_1/3 的 players[] 元素（lv/race/vocation/sex/id/name + 已穿装备明细）。 */
  authPlayer(p: PlayerRecord): Record<string, unknown>;
  /** 进角色（登录/创角/断线重登共用；viaReconnect 只影响重连分支）。 */
  enterRole(ctx: Ctx, id: string, uuid: number, opts?: { viaReconnect?: boolean }): void;
}
