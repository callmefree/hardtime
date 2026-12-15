/**
 * r320 Stage 1：场景级实体表（SceneInstance）。
 *
 * 背景（docs/r320-plan.md §2）：r319 之前 `ctx.monsters` / `ctx.drops` 是 **per-connection** 的
 * `Map`，`startMonsterAI(ctx)` 也是每连接一个 `setInterval`。后果是两名玩家同屏时：
 *   ① 各自世界里有一份互不相干的怪（A 打死的怪在 B 屏幕上还站着）；
 *   ② 怪物仇恨隐式绑定「持有该 ctx 的玩家」，无法追别人；
 *   ③ 掉落在各自连接里，别人既看不见也捡不到。
 * 本模块把这些实体上提到**场景实例**：同一场景内所有连接共享同一份 `monsters` / `drops`，
 * 场景无人时整体销毁（拍板 1）。
 *
 * 硬约束（为什么本文件里没有任何 `send`）：
 *   `tools/coverage-hot.mjs` 的覆盖率门禁只认 `server/src/index.ts` 里的**字面量** `ctx.send(<id>)` /
 *   `<recv>.send(<id>` / `ctx.push(<id>)`。协议号写成变量会被算成「未下发」，S2C 缺口数字就不跟着
 *   真实现下降。因此本模块只做「状态 + 收件人选择」，**所有帧的构造与下发留在 index.ts**，
 *   与 `multiplayer.ts` 的 `mpSetEmit` 是同一套分层。
 *
 * 场景分层（tier，键由 index.ts 的 sceneTierOf 计算后传入）：
 *   public —— 主城/野外，键 = `mapId`，进程内共享；无人即销毁。
 *   guild  —— 帮派 Boss（fbp001..005）/ 公会龙（fns003/004）/ 终极 Boss（fbp006），
 *             键 = `mapId#g:<guildId>`（无公会退化成 `#p:<playerId>`）。同公会共享同一只 Boss，
 *             血量真源仍是存档里的 `guild.boss[row.id]`，无人销毁后重进可按台账续接。
 *   room   —— 有 roomId 的副本/活动本/魔塔，键 = `mapId#r:<roomId>`。
 *   solo   —— 无 roomId 的副本/活动本/剧情图/魔塔，键 = `mapId#p:<playerId>`，
 *             彻底隔绝两个单开玩家在同一张单人副本里互见（r319 遗留缺陷）。
 */
import type { ItemRecord } from './store.ts';

export type SceneTier = 'public' | 'guild' | 'room' | 'solo';

/** index.ts 的 Ctx 在结构上满足本接口（TypeScript 结构化类型，无需 extends）。 */
export interface SceneMember {
  connId: number;
  player: { id: string; mapId?: string } | null;
  px: number;
  py: number;
  roomId?: string;
  /** 倒地期间不再被怪追打（与 index.ts 的 Ctx.dead 同义） */
  dead?: boolean;
}

/**
 * 怪物实例。r320 起从 index.ts 迁入本模块（字段与 r319 逐字一致），只新增两个多人字段：
 *   attackers    —— 对本怪造成过伤害的玩家 id（受击记入，重生清空）。拍板 2：击杀时对
 *                   「同场景存活且造成过伤害」的玩家共享击杀任务计数与经验。
 *   hateTargetId —— 当前仇恨目标（玩家 id）。r319 没有这个字段，仇恨只能隐式指向「持有该
 *                   ctx 的玩家」；有了它怪才能追同场景的另一个人。
 */
export interface MonsterState {
  id: string;
  tId: string;
  lv: number;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  dead: boolean;
  /** 死亡后多少秒重生 */
  respawnSec?: number;
  /** 出生点：巡逻半径以它为圆心 */
  homeX?: number;
  homeY?: number;
  /** r292：官服实例 id（M787382 等）。重生时用它恢复原 id，保持官服「同 id 同点位」节奏 */
  homeKey?: string;
  /** 下一次可以攻击的时间戳（ms）：由 MonsterData.attackSpeed 决定间隔 */
  nextAttackAt?: number;
  /** r311：下一次巡逻移动时间戳（与攻击 CD 解耦，官服同怪移动中位 8.4s） */
  nextPatrolAt?: number;
  /** r311：下一次追击移动时间戳（与 AI_TICK 解耦） */
  nextChaseAt?: number;
  /** 仇恨截止时间（ms）：期间即使超出索敌半径也会追过来（被玩家打 或 自己出手都续期） */
  hateUntil?: number;
  /**
   * r362 Batch 18F：**被玩家打过**的截止时间（ms）。只有玩家造成伤害才写，怪物自己出手不写。
   *
   * 为什么要与 hateUntil 分开：18F 首跑实测「AGGRO_MAX_HOSTILE=2 仍然会慢慢破」—— 因为旧实现把
   * 怪物出手也算作 provoked，而 provoked 是**封顶豁免**的：2 只扑上来咬人后变成豁免，空出的名额
   * 又放进第 3 只，22s 内累计 3 只咬到人（P1b 实测 engaged=3）。官服口径是「被玩家打到的怪照常
   * 反击」，怪物主动咬人不在豁免之列。
   */
  provokedUntil?: number;
  /**
   * batch34：仇恨消退后的「回巢截止时间」（ms）。仇恨（hateUntil/provokedUntil）双双到期且离家 >
   * PATROL_RADIUS 时置位；期间强制非仇恨（不重新索敌），只走回家路径；回到 PATROL_RADIUS 内即清除。
   * 回巢途中被玩家打（伤害路径重写 hateUntil）会自动退出回巢。无脱战回血（batch31 §4.5）。
   * （r362 旧义为「牵引绳脱战冷却」，batch34 已废除 6 格硬脱战，字段名沿用兼容。）
   */
  leashUntil?: number;
  /** batch34：回巢寻路连续失败计数；达 3 次即瞬移回出生点兜底（见 sceneStep returning 分支的 RETURN STUCK 日志）。 */
  returnStuck?: number;
  /**
   * r362 Batch 18F 旧「追击预算」字段（已废除，见 combat-consts 的 batch34 说明）：不再累计、不再触发脱战，
   * 仅保留字段兼容旧探针/夹具的裸对象写法。脱战改由仇恨消退触发回巢（leashUntil）。
   */
  chaseGain?: number;
  /**
   * r362 Batch 18F：连续「想追但追不动」的次数（牵引绳把它钉在绳上、或周围全被占）。
   * 达到 3 次即脱战回家 —— 否则会出现「永远 hostile、永远站着不动」的僵尸仇恨。
   */
  chaseStuck?: number;
  /** r320：当前仇恨目标玩家 id（受击时写攻击者；目标离场/死亡时由场景 AI 重选） */
  hateTargetId?: string;
  /**
   * batch46D3：伙伴嘲讽（SkillData 60012001 正义责难，T2 周围 30 码，desc1「强行攻击自己，持续5秒」）。
   * 官服 f1012 证据：嘲讽 S2C_111 actors.hatredName=洛瑞安，随后该怪普攻/技能改打洛瑞安 4.0~6.4s。
   * tauntUntil 期间优先级高于 hateTargetId；到期后回落到最近的仇恨目标（伤害写入）。
   */
  tauntTargetId?: string;
  tauntUntil?: number;
  /**
   * r320：造成过伤害的玩家 id 集（重生清空）。仅用于击杀归属判定，不参与索敌。
   * 可选：所有创建点都通过 `sceneMonster()` 工厂建实体，但探针/回放夹具里会直接 `as MonsterState`
   * 造裸对象，所以这里留可选并用 `attackersOf()` 惰性兜底，避免 undefined.add 崩掉。
   */
  attackers?: Set<string>;
  /**
 * r385 Batch 20L：副本 Boss 技能状态。
 *   nextSkillAt —— 下一次可放技能的时间戳（ms）；undefined 表示还没进过战斗（首次进战斗给 5s 宽限）。
 *   casting     —— 正在读条的技能：到 endsAt 后的第一个 AI tick 结算（官服是先 startSing=1 再 3s 后 hit 帧）。
 */
  nextSkillAt?: number;
  casting?: { skillId: string; name: string; endsAt: number; releaseX: number; releaseY: number; dir: number; dirRad: number; shape: 'sector' | 'circle'; radius: number; halfAngle: number; damagePct: number };
/** 第 201 轮：团本战备击杀台账按 MonsterData.mainType 记，onMonsterDead 会读 */
  mainType?: string;
  /** r320：本只怪是否已做过死亡结算（掉落/经验/重生只做一次，重生时清空） */
  settled?: boolean;
}

/**
 * 地面掉落。r320 起从 `ctx.drops` 上提到场景，字段与 r319 一致，新增：
 *   ownerId / protectUntil —— 拍板 3 选 A（先到先得），这两个字段**默认不写**，仅作后续
 *                             「击杀者归属 + 保护期」扩展的落点。
 *   expireAt               —— 拍板 3 的 120s TTL（`inferred` 本地设计值，官服无样本）。
 */
export interface SceneDrop {
  tId: string;
  count: number;
  x: number;
  y: number;
  itemLv?: number;
  random?: ItemRecord['random'];
  /** 预留：归属玩家 id（当前恒 undefined = 先到先得） */
  ownerId?: string;
  /** 预留：保护期截止（当前恒 undefined = 无保护期） */
  protectUntil?: number;
  /** 过期时刻（ms），到点由 sceneExpireDrops 回收 */
  expireAt: number;
}

export interface SceneInstance {
  key: string;
  mapId: string;
  tier: SceneTier;
  monsters: Map<string, MonsterState>;
  drops: Map<string, SceneDrop>;
  /** 引用计数即 peers.size（拍板 1：归零立即销毁） */
  peers: Set<SceneMember>;
  /** 场景怪物 AI 定时器（每场景一个，不再每连接一个） */
  aiTimer: ReturnType<typeof setInterval> | null;
  /** 场景内排定的延时任务（延迟刷怪 / 怪物重生 / 死亡兜底复活），场景销毁时统一取消 */
  timers: Set<ReturnType<typeof setTimeout>>;
  /** 首次刷怪是否已完成（后进玩家走「补快照」分支，不重复刷） */
  spawned: boolean;
  /** r320 Stage 2：上次扫过期掉落的时间戳（sceneStep 里每 5s 扫一次） */
  lastDropScanAt: number;
  /**
   * 本场景实例里已经拿过通关结算的玩家 id。用它而不是单个布尔：
   *   · 同房间两人都该各拿一次奖励（布尔会让第二个人拿不到）；
   *   · 同一实例内不能重复领（玩家退出再进同一房间不能刷第二遍）；
   *   · 场景无人销毁后自然清空，单人副本重进可再领 —— 与 r319 的 per-connection 行为一致。
   */
  clearedBy: Set<string>;
  /** r321 Stage 2：大秘境场景级击杀计数（跨队友共享，S2C_806/800 共用） */
  dmjKills?: { boss: number; mob: number };
  /**
   * batch33：Boss 死亡宝箱结算链的场景级状态（官服 f1001 实测形态，batch31 §5）。
   * 键 = 宝箱实体 id（如 M418632）；bossId = 该宝箱对应的 FubenConfig.boss 条目（tId）。
   * `opened` 是 541/542 的幂等闸：同一箱只能开一次，断线重连/换人进同一场景仍拒绝重复开箱。
   * 场景销毁（无人）即随场景丢弃，与现有副本状态口径一致；不落存档。
   */
  bossBoxes?: Map<string, { bossId: string; x: number; y: number; opened: boolean; drops?: { money: number; items: Array<{ tempId: string; count: number }> } }>;
  createdAt: number;
}

/** 取（必要时惰性建）某只怪的伤害贡献者集合。 */
export function attackersOf(m: MonsterState): Set<string> {
  if (!m.attackers) m.attackers = new Set<string>();
  return m.attackers;
}

/** 统一建怪入口：保证 r320 新增字段一定有初值（旧代码里的裸对象字面量也建议走这里）。 */
export function sceneMonster(init: Omit<MonsterState, 'attackers' | 'settled'> & Partial<Pick<MonsterState, 'attackers' | 'settled'>>): MonsterState {
  return { ...init, attackers: init.attackers ?? new Set<string>(), settled: init.settled ?? false };
}

/** 拍板 3：地面掉落 120 秒过期（`inferred` 本地设计值）。 */
export const SCENE_DROP_TTL_MS = Math.max(1000, Number(process.env.SCENE_DROP_TTL_MS ?? 120000) || 120000);

const scenes = new Map<string, SceneInstance>();

/** 取或建场景实例。同一 key 恒返回同一实例。 */
export function sceneEnsure(key: string, mapId: string, tier: SceneTier): SceneInstance {
  const k = String(key);
  let sc = scenes.get(k);
  if (!sc) {
    sc = {
      key: k,
      mapId: String(mapId),
      tier,
      monsters: new Map(),
      drops: new Map(),
      peers: new Set(),
      aiTimer: null,
      timers: new Set(),
      spawned: false,
      lastDropScanAt: 0,
      clearedBy: new Set(),
      dmjKills: { boss: 0, mob: 0 },
      createdAt: Date.now(),
    };
    scenes.set(k, sc);
  } else {
    // 同一 key 的 mapId/tier 恒一致；留一手防御，避免 resolver 变更后旧实例挂错图
    sc.mapId = String(mapId);
    sc.tier = tier;
  }
  return sc;
}

export function sceneGet(key: string): SceneInstance | undefined {
  return scenes.get(String(key));
}

/** 销毁场景实例（停定时器 + 清全部实体）。调用方负责先 peers.delete。 */
export function sceneDestroy(key: string): void {
  const k = String(key);
  const sc = scenes.get(k);
  if (!sc) return;
  if (sc.aiTimer) { clearInterval(sc.aiTimer); sc.aiTimer = null; }
  for (const t of sc.timers) clearTimeout(t);
  sc.timers.clear();
  sc.peers.clear();
  sc.monsters.clear();
  sc.drops.clear();
  scenes.delete(k);
}

/** 登记一个场景内延时任务；场景销毁时统一取消，避免断线/切图后向旧场景写状态。 */
export function sceneAddTimer(sc: SceneInstance, t: ReturnType<typeof setTimeout>): void {
  sc.timers.add(t);
}

/** 到期掉落的 id 列表（并就地删除）。Stage 2 的 S2C_21 广播用它。 */
export function sceneExpireDrops(sc: SceneInstance, now = Date.now()): string[] {
  const out: string[] = [];
  for (const [id, d] of sc.drops) {
    if (Number(d.expireAt) > now) continue;
    sc.drops.delete(id);
    out.push(id);
  }
  return out;
}

/** 诊断/探针用：当前全部场景键（`check-coop-combat --unit` 断言隔离矩阵）。 */
export function sceneKeys(): string[] { return [...scenes.keys()]; }
export function sceneCount(): number { return scenes.size; }
/** 测试用：清空注册表（不动 peers 的定时器，仅单测用）。 */
export function sceneReset(): void {
  for (const k of [...scenes.keys()]) sceneDestroy(k);
}
