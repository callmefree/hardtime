// 服务端核心公共类型（Stage 0 纯类型抽离，无运行时副作用）。
//
// 背景：index.ts 曾是 2 万行的单文件，Ctx / Handler 这类被所有 handler 共享的类型
// 无法只留在入口文件里。这里集中声明，后续 modules/*.ts 一律从本文件 import type，
// 避免每个模块重复声明造成形状漂移。
//
// 约束：本文件只放类型，不放实现；Node 的 type stripping 会把整个文件擦成空模块。
import type { WebSocket } from 'ws';
import type { PlayerRecord, World } from './store.ts';
import type { MonsterState, SceneDrop, SceneInstance, SceneTier } from './scene.ts';

// 场景 / 存档实体的类型转发：模块只从这里取，禁止各自 import 具体实现文件，
// 否则以后拆 scene/store 时会出现第二份形状定义。
export type { MonsterState, SceneDrop, SceneInstance, SceneTier, PlayerRecord };

export interface Ctx {
  ws: WebSocket;
  connId: number;
  /** 第 190 轮：连接对端地址（GM 指令只对内网/本机开放，判定见 server/src/gmisc.ts 的 gmIsLocalAddr） */
  peer?: string;
  accountId: string;
  /** batch37：门禁开服时间回落（router 经 ctx.world.openServerTime() 取真实开服原点）。 */
  world?: World;
  player: PlayerRecord | null;
  bagsAnswered: Set<number>;
  extPushed: boolean;
  /** 第 75 轮：S2C_49 VersionInfo 是否已推（HOT 表专用，pushVersionInfo 幂等用） */
  versionInfoPushed?: boolean;
  /** r314 Stage 1：本连接出现过 C2S_1344（客户端冷启动标记）⇒ enterRole 后推 S2C_49；重连连接恒 false */
  coldStartSeen?: boolean;
  /** r314：本次 enterRole 来自 C2S_38 重连握手（ReLoginManager）⇒ 永不推 S2C_49，也不接受 lookPlot 兜底 */
  viaReconnect?: boolean;
  /** r314：C2S_35 校验通过的角色 id（新 WS 重连上紧跟 C2S_38 若未带 str 的兜底） */
  reconnectRoleId?: string;
  /** r314 Stage 1：最近一次 C2S_1344 到达时刻（1344→49 短窗守卫基准） */
  coldStartAt?: number;
  /** r314 Stage 1：本次 enterRole 排定的 S2C_49 延时推送（重入 enterRole/断线时清理，防泄漏/串帧） */
  pendingVerInfo?: ReturnType<typeof setTimeout>;
  /** r314 Stage 3：本次 enterRole 排定的登录批推送定时器（同上清理） */
  pendingBatch?: ReturnType<typeof setTimeout>[];
  /**
   * r374 Batch 19J（P0，19J 根因）：玩家 Tick 的启动定时器（enterRole 后 +2s 的 setTimeout）。
   *
   * **为什么单独放一个字段**：r320 把它和 spawnT 一起 sceneAddTimer(ctx.scene, tickT)，于是
   * 它继承的是「场景内延时任务」语义 —— 场景销毁时统一 clearTimeout。而真实客户端在登录后
   * 1.9s 就会踩点传送（C2S_211），此时旧场景 peers 归零 ⇒ sceneDestroy ⇒ **tickT 被取消，
   * playerTick 从未启动**。v01 实测：登录 +1.94s 换图，此后 6 分钟零回蓝、零 AOI、零红点。
   *
   * 玩家 Tick 是**连接级**生命周期（跟 ws 走，不跟场景走），所以由本字段持有，
   * 在 enterRole 重入与断线时显式清理（见 clearLoginTimers / startPlayerTick）。
   */
  pendingPlayerTick?: ReturnType<typeof setTimeout>;
  /** r314 Stage 3：本次 enterRole 登录批已覆盖的号——连接内已请求过的号走请求回包，批跳过（防双推） */
  loginBatchDone?: Set<number>;
  /**
   * r314 Stage 5：`1336` 的去重粒度细化为「协议号:type」。客户端 type=1（货币档 HuiGuiActCQData）与
   * type=2（充值档 HuiGuiActRYData）是两个独立页签，`ReturnActivityManager` 分别用
   * `onSetGift1Red` / `onSetGift2Red` 消费、各自发 `C2S_1336{it:1}` / `{it:2}`，互不依赖。
   * 因此只回了 it:1 的请求不该把批里的 it:2 也一起压掉（旧按协议号去重会压掉两帧）。
   */
  loginBatchGiftType?: Set<number>;
  /** r314 Stage 1：本次 enterRole 时刻（1344 短窗守卫基准） */
  lastEnterRoleAt?: number;
  /**
   * r320：**当前所在场景实例**。`ctx.monsters` / `ctx.drops` 不再是每连接一份，
   * 而是与同场景所有人共享（scene.monsters / scene.drops）。保留 `ctx.monsters` 作为
   * 只读转发属性（见文件末尾 defineProperties），让 r319 的 14 处调用点零改动即可编译，
   * 语义从「我的怪」变成「我们场景的怪」——这正是本轮的修复目标。
   */
  scene?: SceneInstance;
  monsters: Map<string, MonsterState>;
  /** r301：官方实例图「已下发实体描述」的怪 id 集（官服 17 是增量流：进入视野才推一次）。 */
  announced?: Set<string>;
  /** r301：进图批已推过的地图（同一次进图 spawnForMap 会重复触发，17 要去重）。 */
  announcedMap?: string;
  /** r310：上次法力结算时刻（回蓝按经过秒数连续结算）。 */
  mpAt?: number;
  /** r311：上次脱战回血结算时刻（解耦 AI_TICK 后仍保持 5s 节流）。 */
  hpAt?: number;
  /** r311：自动进食持续回复（ItemRecoveryHpBuff，jinshiBloodPercent=0.8）。 */
  foodHeal?: { perTick: number; intervalMs: number; until: number; nextAt: number };
  /** r369 Batch 19E：本连接每种道具上次成功使用的时刻（tempId -> ms），C2S_6 的 useCDPars 冷却用。
   *  官服口径：冷却内重复使用回 S2C_6 code=10000 且不扣物品（19D 抓包 136 次拒绝全部落在 47~283ms）。 */
  itemUseAt?: Map<string, number>;
  /** r320 Stage 2：地面掉落上提到场景，与同场景所有人共享（先到先得，120s TTL） */
  drops: Map<string, SceneDrop>;
  /** 玩家当前位置（逻辑格），由 C2S_13 MoveReq 更新 */
  px: number;
  py: number;
  /**
   * batch48：客户端 C2S_13 的长路径会一次把 ctx.px 设到终点（自动寻路/上下楼常 20~35 格），
   * 伙伴若直接按终点追就会判定为「瞬移」并甩 S2C_19。这里保留原始路点与到达时刻，
   * 伙伴按 200ms/格 沿路径插值跟随，与客户端自己的 TweenPos 同速；路径走完自动清除。
   */
  playerPath?: { pts: Array<{ x: number; y: number }>; at: number };
  hp: number;
  mp: number;
  maxHp: number;
  /** r357 Batch 15A：法力上限。此前 Ctx 没有这个字段，S2C_11 的 net_maxMp(23) 被 String(undefined)
   *  拼成字面量 "undefined" 下发（真机蓝球 NaN%）——见 docs/STATUS.md 15A 节。 */
  maxMp: number;
  /** 第 269 轮：state 类任务上次复核时间（aiStep 里 2 秒一次） */
  taskTickAt?: number;
  /** r358 Batch 15C：上次按等级同步技能时的等级（变化才按 SkillData.roleLv 补学并推 S2C_193） */
  skillLvAt?: number;
  /** r313：上次定期下发 S2C_531 活动红点时间 */
  redAt?: number;
  /**
   * 托管是否运行中（C2S_402 it=0 开 / it=1 关 + 上限到点自动停）。**只是加速缓存**：
   * r315 起状态真相在存档 `p.tuoguan.run`（见 server/src/tuoguanstate.ts），406/407 记账前仍要复核 state。
   */
  tuoGuanOn?: boolean;
  /** r315：本连接已经回过一次 C2S_404（客户端主动请求）⇒ enterRole 后那帧主动推取消，避免双帧 */
  guaJiInfoServed?: boolean;
  /** r315：enterRole 后 +8.5s 的 S2C_404 主动推（重入 enterRole / 断线时清理） */
  pendingGuaJiInfo?: NodeJS.Timeout;
  /** r315：托管上限到点定时器（先落盘 state=2，再主动推 S2C_402{it:1}） */
  pendingGuaJiStop?: NodeJS.Timeout;
  /** r313：上次任务进度推送时的等级/战力（变更才推 1062/1532/1867） */
  lastTaskLv?: number;
  lastTaskZhanli?: number;
  /** 玩家是否处于死亡状态（死亡时不再被怪追打） */
  dead?: boolean;
  /** 第 267 轮：上一次下发的战斗属性指纹（minAtk/maxAtk/defense），变了才补推 1/3/2 三键 */
  combatSig?: string;
  /** 第 267 轮：进图后重播 S2C_17 的截止时间（加载幕期间的怪物帧会被客户端丢弃） */
  bcastUntil?: number;
  /** 第 267 轮：上一次重播 S2C_17 的时间 */
  bcastAt?: number;
  /** 第 267 轮：任务怪池指纹（变了才打日志，否则每 2 秒刷一行） */
  questPoolSig?: string;
  /** 当前副本是否已结算过（防止重复发奖） */
  fubenCleared?: boolean;
  /** 第 260 轮：剧情战斗已推到的血线（1 = 满血；进 jq1001 时复位）。用严格不等式去重，保证同一血线只推一次。 */
  plotRate?: number;
  /** 第 260 轮：剧情 BOSS 的 S2C_1392（结局框）是否已推过。BOSS 的 respawnSec=0 会重生，
   *  不去重就会二次弹结局框；进/出 jq1001 时复位。 */
  plotOverPushed?: boolean;
  /**
   * 第 19X 轮（P0）：本连接已经拿到过「刷怪前预演」的 S2C_321（bossInfo 按配置合成、场景里还没有实体）。
   * 存的是那张图的 mapId。spawnForMap 真实体就绪后据此补推一帧真实 321 并清空。
   *
   * 背景（/workspace/.tmp/19t/report.md §2）：客户端进本 +0.7s 就发 C2S_321，而刷怪在 +1.6s，
   * 旧实现此时 list 为空 ⇒ **整帧不发** ⇒ 左侧「副本目标」栏永远 0 行；刷怪后也没有任何补推点。
   */
  bossInfoPending?: string;
  /** batch33：无场景夹具时的宝箱状态兜底（真实运行走 SceneInstance.bossBoxes）。 */
  bossBoxes?: Map<string, { bossId: string; x: number; y: number; opened: boolean; drops?: { money: number; items: Array<{ tempId: string; count: number }> } }>;
  /** 第 282 轮：剧本战斗时间轴（见 plot.ts PLOT_SCRIPT）。玩家在剧情图里点「攻击」后才起跑。 */
  plotScript?: { startedAt: number; step: number; bossId: string };
  /**
   * 21F：副本「援助小伙伴」的运行时实体（f1012 监狱 = 洛瑞安 / 塞勒纳斯）。
   *
   * 结构由 modules/shared/fuben/companions.ts 的 CompanionState 定义；这里只写核心侧需要的
   * 结构形状（core 不允许 import modules，依赖方向 modules -> core <- index）。
   */
  companions?: Array<{
    id: string;
    def: {
      id: string; mapId: string; name: string; vocation: number; sex: number; lv: number;
      maxHp: number; maxMp?: number; attack: number; intervalMs: number; followDistance: number;
      skillId?: string; skillIds?: string[]; attrs?: Array<{ key: number; value: string }>;
    };
    x: number;
    y: number;
    hp: number;
    maxHp: number;
    /** batch46D1：真实蓝量状态（S2C_11 key25） */
    mp: number;
    maxMp: number;
    nextAttackAt: number;
    /** batch46B 起：下一次可步进时间戳（步频预算）；batch47 跟随帧 200ms 一帧 */
    nextMoveAt: number;
    /** batch46D2：技能 realId → 下次可施放时间 / 公共技能节奏 / 回蓝基线 */
    skillReadyAt?: Record<string, number>;
    nextSkillAt?: number;
    mpAt?: number;
    /** batch47：跟随帧日志节流时间戳 */
    moveLogAt?: number;
  }>;
  /** 本次进副本的时间戳（用于结算展示耗时） */
  fubenEnterAt?: number;
  /** 第 140 轮：大秘境本次进图后的击杀计数（806 用；BOSS 由 FubenConfig.boss 判定） */
  dmjKills?: { boss: number; mob: number };
  /** 第 140 轮：大秘境当前层数（进图时取自房间 ceng，单人无房间记 1） */
  dmjCeng?: number;
  /** 第 166 轮：幻境当前挑战层数（949 选层后写入，950/951 面板读取） */
  hjCeng?: number;
  /** 当前所在组队房间 id（多连接广播按它筛选同房间成员） */
  roomId?: string;
  /** 最近一条收到的 msgId（少数共享结构的响应要据此决定回哪个 id） */
  lastMsgId?: number;
  /** 怪物 AI 定时器 */
  /** r320：玩家自身 Tick（回蓝/进食/回血/任务/剧情/红点）。怪物 AI 已上提到 scene.aiTimer。 */
  playerTimer: NodeJS.Timeout | null;
  /** batch47：副本援助伙伴的跟随帧定时器（200ms，与玩家 C2S_13 步频同频；仅 f1012 类有伙伴的图会起） */
  companionTimer?: NodeJS.Timeout | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  /**
   * 服务端主动推送：msgId 在 msgmap 里只有请求类型时（如 S2C_554）回退用请求类型编码。
   * 与 send 的唯一区别是编码调用 encodePush；有响应类型的 id 走 push 也等价。
   */
  push(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  /** 只回一个空载荷的 ack 帧（msgId 在 msgmap 里没有响应类型时用，客户端只需 code=0 触发回调） */
  ack(msgId: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

// 消息分发函数签名：data 是 decodeReq 的结果（无请求体时为 null），uuid 必须原样回显。
export type Handler = (data: Record<string, unknown> | null, ctx: Ctx, uuid: number) => void;

// 请求体类型（少数 handler 需要显式标注）。
export type ReqBody = Record<string, unknown> | null;

/** 刷怪点（`server/data/spawns.json` 的条目）；`instId` 是 r292 起的官服实例 id（M787388 等），回放对拍用。 */
export interface SpawnPoint {
  tId: string;
  x: number;
  y: number;
  respawnSec: number;
  instId?: string;
}
