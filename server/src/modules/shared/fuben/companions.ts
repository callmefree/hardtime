// 21F：副本「援助小伙伴」——官服录像实证的友方随行单位（f1012 监狱 = 洛瑞安 / 塞勒纳斯）。
//
// 证据（2026-12-08 用户提供官服圣骑士录像：/workspace/.tmp/21f/f145/f195/f255.jpg）：
//   进监狱后玩家身边出现两名玩家形态友军，头顶名字「洛瑞安」「塞勒纳斯」，各有玩家式血条
//   （1492/1492、1471/1471）与出手读条（1.61s / 1.72s），跟随玩家并对 boss 打出伤害。
//
// 客户端渲染结论（client-hot）：
//   · 有名字/血条/读条、会跟随的友军只能走 S2C_16 AroundPlayer → THING_USER（MapManager.addUsers
//     第 5122 行起；名字与血量全部取自 playerMsg，见 NetDataManager.createByEyeUser）。
//   · 走 S2C_46 的 THING_FOLLOWER（MapManager.addEyePets）时名字/模型必须来自 ZhaoHuanWuData，
//     该表 1139 行全是宠物（黑斑豹/小鬼…），没有洛瑞安/塞勒纳斯 ⇒ 这条通道不可能承载本功能。
//   · 走 S2C_17 的怪物名字取 MonsterData 行（MapManager 第 8466 行 net_name=t.name），MonsterMsg
//     的 monsterName 客户端不读；MonsterData 无此二人 ⇒ 也不是怪物通道。
//
// 所以本模块只出「状态 + 决策」，帧的构造与下发留在 index.ts（与 core/scene.ts 同一分层，
// 覆盖率门禁只认 index.ts 里的字面量 ctx.send）。
//
// 数值口径：血量与出手间隔取自录像画面；伤害（attack 列）没有官服数值样本，属**本地设计值·非官方还原**，
// 只保证量级（单次 46/52，约 1.6~1.7s 一次，不抢玩家主输出）。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

export interface CompanionAttr {
  key: number;
  value: string;
}

export interface CompanionDef {
  id: string;
  mapId: string;
  name: string;
  vocation: number;
  sex: number;
  lv: number;
  maxHp: number;
  /** batch46D1：官服 S2C_16 面板 key23/25（两伙伴均 1000；表可覆盖） */
  maxMp: number;
  attack: number;
  intervalMs: number;
  followDistance: number;
  pifuId: string;
  touxiangId: string;
  chenghaoId: string;
  zhanli: number;
  skillId: string;
  skillIds?: string[];
  attrs?: CompanionAttr[];
}

export interface CompanionState {
  def: CompanionDef;
  /** 场景实体 id（= S2C_16 playerMsg.id，也用于 S2C_14 / S2C_111 / S2C_21） */
  id: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  /** batch46D1：真实蓝量状态（初始 key25=1000；扣蓝在 46D2 接入） */
  mp: number;
  maxMp: number;
  /** 下一次可出手的时间戳（ms） */
  nextAttackAt: number;
  /** 下一次可步进的时间戳（ms；batch46B 步频预算） */
  nextMoveAt: number;
  /** batch46D2：技能 realId → 下次可施放时间（受 SkillData.cd 与增益 duration 约束） */
  skillReadyAt?: Record<string, number>;
  /** batch46D2：下一次可放技能的时间戳（ms；官服伙伴约 1s 一次技能节奏的保守口径） */
  nextSkillAt?: number;
  /** batch46D2：伙伴回蓝基线（ms；复用 mpRegenStep 7.5%/s） */
  mpAt?: number;
  /** batch47：跟随帧日志节流时间戳（200ms 一帧全打会刷爆日志，只每 2s 记一条） */
  moveLogAt?: number;
  /** batch49：最近一次交战时刻（ms；出手/受伤时更新，驱动「脱战不施放治疗/进攻」的宽限期） */
  combatAt?: number;
}

/** batch46D2：伙伴技能轮转所需的表内元数据（SkillData 行按 realId 懒解析）。 */
export interface CompanionSkillMeta {
  baseId: string;
  realId: string;
  name: string;
  mpCost: number;
  cdMs: number;
  castingTimeMs: number;
  scope: string;
  needTarget: boolean;
  durationMs: number;
  distanceYards: number;
  /** T2 自身周围 / T3 友方周围的半径（格；mainAttrScopePars 第3段码/6） */
  radiusCells: number;
  /** mainAttrScopePars 第5段首值（最多目标数） */
  maxTargets: number;
  /** T5/T3 直接治疗（desc1 恢复生命，非 HoT） */
  isHeal: boolean;
  /** T0/T3/T5 且非治疗的友方/自身增益 */
  isBuff: boolean;
  /** desc1 含「伤害」（否则为控制/嘲讽等无伤技能） */
  hasDamage: boolean;
  /** 例：60011 愤怒之剑仅对生命值低于 20% 目标使用 */
  requireLowHpPct: number | null;
  /** desc1 的「半径N码」AoE（如 20022 暴风雪目标半径 15 码） */
  aoeRadiusCells: number;
}

export interface CompanionPlayer { x: number; y: number }
export interface CompanionMonster { id: string; x: number; y: number; hp: number; dead?: boolean }

export type CompanionAction =
  | { kind: 'move'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'warp'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'attack'; id: string; targetId: string; targetX: number; targetY: number };

/** 索敌半径（格）：与怪物 AI 的 AGGRESSIVE 贴身口径不同，援助单位站在玩家身侧打最近的目标。 */
export const COMPANION_ATTACK_RANGE = 3.2;
/**
 * 掉队硬瞬移距离（格；batch47 由 7 提到 24）。
 *
 * batch46B 的 7 格阈值 + 「走到 followDistance 就停」在实测里把正常跑动变成「走两步→瞬移」：
 * 伙伴 1 秒只有 1 次决策，玩家 5 格/秒，伙伴走到距玩家 3 格就停（实际每秒只前进 ~2 格），
 * 下一秒距离必然 >7 ⇒ 每 1~2 秒一次 S2C_19，真机看到的就是「只会瞬移」。
 * 官服 f1012（/workspace/.tmp/prison1215/frames.jsonl）400s 只有 7 帧 S2C_19、32 帧 S2C_13，
 * 且 13 帧是多格长路径（92,13→66,35 这种 35 格直线，下一帧 6.8s 后才来）⇒ 官方正常跑动/走楼梯
 * 都不用瞬移，而是发一条长路径让伙伴自己走过去。24 格只会在跨层/脚本级大跳时出现，留作兜底。
 */
export const COMPANION_WARP_DIST = 24;
/**
 * batch48：玩家 C2S_13 长路径 → 伙伴跟随用的插值位置（纯函数）。
 *
 * 官方/客户端都是 200ms/格 走路径；服务端 ctx.px 是终点。伙伴按经过时间沿路点插值，
 * 路径走完（steps >= 总格数）返回终点并清空路径。返回浮点格坐标，调用方自行取整。
 */
export function companionPlayerPosAt(
  path: { pts: Array<{ x: number; y: number }>; at: number } | undefined,
  now: number,
  fallback: { x: number; y: number },
): { x: number; y: number; done: boolean } {
  if (!path || path.pts.length < 2) return { ...fallback, done: true };
  const pts = path.pts;
  const segs: Array<{ ax: number; ay: number; bx: number; by: number; len: number }> = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const len = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, len });
    total += len;
  }
  const steps = Math.floor(Math.max(0, now - path.at) / COMPANION_PLAYER_STEP_MS);
  if (!(total > 0) || steps >= total) return { ...fallback, done: true };
  let remain = steps;
  for (const s of segs) {
    if (remain <= s.len) {
      const t = s.len > 0 ? remain / s.len : 1;
      return { x: s.ax + (s.bx - s.ax) * t, y: s.ay + (s.by - s.ay) * t, done: false };
    }
    remain -= s.len;
  }
  return { ...fallback, done: true };
}

/** 归队移动步进间隔（ms；batch46B 复用 29B 召唤物步频口径，略快于玩家 200ms/格）。 */
export const COMPANION_MOVE_INTERVAL_MS = 180;
/**
 * batch47：跟随帧节奏（ms），与玩家自身 C2S_13 的 ~200ms/格 同频。
 * 1000ms tick 里每帧最多 5 格虽然「够快」，但客户端看到的是「停 1 秒 → 走 5 格」；
 * 200ms 一帧、每帧 1 格后，客户端 Thing.addWalkPath→notifyWalk 直接改 tween 目标（无队列，
 * client-hot/Thing.ts addWalkPath 只读 points[1]），视觉上就是连续跟随、不断档。
 */
export const COMPANION_FOLLOW_MS = 200;
/** batch47：跟随站位偏移（格）——官服 f1012 出生/瞬移落点都是玩家两侧 x±1、y+1。 */
export const COMPANION_STAND_OFFSET_X = 1;
export const COMPANION_STAND_OFFSET_Y = 1;
/** 玩家步频下限（ms/格，客户端移动 200ms/格口径；归队步进不得慢于它）。 */
export const COMPANION_PLAYER_STEP_MS = 200;
/** 单次 tick 内多连步上限（格；防慢 tick 一帧甩满全场，与 warp 兜底互补）。 */
export const COMPANION_MAX_STEPS_PER_TICK = 5;
/** batch46D2：官服 f1012 MP 扣减事件间隔实测：瞬发技能约 1s 一次（0.6~1.0s），保守取 1000ms 公共节奏。 */
export const COMPANION_SKILL_GCD_MS = 1000;
/** batch46D2：SkillData.cd=0 的长读条技能（20016 寒冰箭）f1012 实测起始间隔 2.81~2.83s，保守取 2800ms。 */
export const COMPANION_CD_FALLBACK_MS = 2800;
/**
 * batch49：伙伴「普通攻击」节奏下限（ms）。
 *
 * 官服 f1012 400s 录制（prison1215）：洛瑞安 60000001 相邻间隔 = 2.2s / 3.6s 交替（均值 2.9s）；
 * 私服表内 attackIntervalMs=1700 + 1s tick ⇒ 固定 2s 一发，比官服密 1.45 倍。
 * 取官服最小观测间隔 2200ms 作下限（只抬高、不改表内值，也不发明数值）。
 */
export const COMPANION_ATTACK_OBSERVED_MS = 2200;
/**
 * batch49：脱战宽限期（ms）——官方 f1012 400s 录制里，伙伴最后一次伤害后仍在 +5s~+10s
 * 继续放神光术（98.7/104.5/110.3 打完 → 115.3、120.3 仍治疗），之后整段静默（脱战施法率
 * 洛瑞安 1.1/min、塞勒纳斯 0.4/min，且塞勒纳斯脱战只做 120s 增益维护）。
 * 取实测尾巴上限 10s：超过它就不再放治疗/进攻/陷阱，只保留增益到期刷新。
 */
export const COMPANION_COMBAT_GRACE_MS = 10000;
/**
 * batch48：不进自动轮转的技能（客户端 skillQuick 仍保留，S2C_16 逐格不变）。
 *
 * 官服 f1012 400s 录制：伙伴 1 的 111 施法帧里 60002（神圣祝福）/60017（光耀审判）0 次；
 * 私服旧实现按 quick 全轮转会额外甩这两种特效（v01 实测 16 次光耀审判/局）。
 * 这是「运行时可施放集合」与「客户端栏位」的差异，不改栏位、只从 AI 轮转剔除。
 */
export const COMPANION_SKILL_AUTO_SKIP: ReadonlySet<string> = new Set(['60002001', '60017001']);
/**
 * batch48：官服 f1012 真实施法起始间隔（prison1215 400s 录制，S2C_111 的 transient=1/startSing=1
 * 才算一次施法；source=3 的每秒帧是引导/持续伤害 tick，不能当施法）。
 *
 * 私服 batch46D2 的口径是「SkillData.cd + 1s 公共节奏」，实测高频技能比官服快 2~3 倍：
 *   20004 奥术风暴 5.0s vs 6.4s；60001 神圣打击 6.0s vs 4.8s（被其它技能挤占后仍偏快）。
 * 这里取官服**同战斗段内**施法起点间隔的下限（只抬高、不降低表内 cd），不发明新数值。
 * 键为 SkillData.realId；未列出的技能仍按 companionSkillCooldownMs 的表内口径。
 *
 * batch50 更正两处 batch48 误算（官服 prison1215 逐帧复核）：
 *   · 20022 暴风雪：同战斗段施法起点间隔 9.21 / 10.24 / 10.25s，
 *     16.84s 是把跨战斗空档（281.7→298.5）当冷却、又把 6s 引导叠进去；表内 cd=9000 本已吻合。
 *   · 20016 寒冰箭：同战斗段最小间隔 2.79~2.82s（3.81/6.42s 是被 20004/20018 挤占后的空档），
 *     6.42 是 20004 的中位数被误抄；表内 cd=0 + 2s 读条的 2800ms 兜底本已吻合。
 */
export const COMPANION_SKILL_CD_OBSERVED_MS: Record<string, number> = {
  '60000001': 3600, // 普通攻击：官服 20 次/265s，中位间隔 3.61s
  '60001001': 4800, // 神圣打击：8 次/265s，中位 4.82s
  '60004001': 5800, // 圣焰：11 次/265s，中位 5.84s
  '60005001': 5800, // 神光术：20 次/265s，中位 5.82s
  '60012001': 33000, // 正义责难：3 次/265s，中位 33.69s
  // batch49：愤怒之剑 3 次/265s，相邻间隔 134.47s / 75s（表内 cd=10000 偏快 7 倍，v01 实测每 10s 一发）。
  '60011001': 75000,
  '20004001': 6400, // 奥术风暴：11 次/292s，同战斗段中位 6.43s
  '20016001': 2800, // 寒冰箭：表内 cd=0，同战斗段最小间隔 2.79~2.82s（2s 读条 + ~0.8s）
  '20018001': 6600, // 霜刺连击：10 次/292s，同战斗段中位 6.62s
  '20022001': 9000, // 暴风雪：表内 cd=9s，同战斗段间隔 9.21~10.25s（不叠加 6s 引导）
};

/** batch46D3：官服 f1012 全程未出现伙伴死亡/复活样本（最低 HP 仍 1608/1643）⇒ 1 血保底、不死亡。 */
export const COMPANION_HP_FLOOR = 1;
/** batch46D3：伙伴面板防御 = S2C_16 attrs key2（官服 f1012 洛瑞安 4074 / 塞勒纳斯 2770）。 */
export function companionDefenseOf(def: CompanionDef): number {
  const row = (def.attrs ?? []).find((a) => Number(a.key) === 2);
  const v = Number(row?.value);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
/** batch46D3：伙伴扣血结果（不死亡，1 血保底）；hurt 为实际掉血量。 */
export function companionApplyHurt(hp: number, hurt: number): { hp: number; hurt: number } {
  const before = Math.max(COMPANION_HP_FLOOR, Math.trunc(Number(hp) || 0));
  const d = Math.max(0, Math.trunc(Number(hurt) || 0));
  const after = Math.max(COMPANION_HP_FLOOR, before - d);
  return { hp: after, hurt: before - after };
}

const CACHE = new Map<string, CompanionDef[]>();

/**
 * 内置兜底（21F）。`server/data/` 在 .gitignore 里（配置表不进 git），干净 checkout / CI 里没有
 * FubenCompanionData.txt；为了让「拉仓库 + 起服」也能刷出援助单位，这里内嵌同一份两行配置。
 * 磁盘表存在时**永远以表为准**（表可改运营数值，不用改代码）。
 * 数值口径同文件头：名字/血量取官服录像；攻击力是本地设计值·非官方还原。
 */
// batch45：官服 f1012 录制 S2C_16 (idx71/idx76) 实测面板属性。
const COMPANION_ATTRS: Record<string, CompanionAttr[]> = {
  Cp_f1012_1: [
    { key: 1, value: '308' }, { key: 2, value: '4074' }, { key: 3, value: '568' },
    { key: 5, value: '548' }, { key: 6, value: '2110' }, { key: 7, value: '390' },
    { key: 8, value: '197' }, { key: 16, value: '3084' }, { key: 18, value: '1654' },
    { key: 23, value: '1000' }, { key: 24, value: '1654' }, { key: 25, value: '1000' },
    { key: 32, value: '30.0' }, { key: 35, value: '483' },
  ],
  Cp_f1012_2: [
    { key: 1, value: '881' }, { key: 2, value: '2770' }, { key: 3, value: '1325' },
    { key: 5, value: '550' }, { key: 6, value: '485' }, { key: 7, value: '406' },
    { key: 8, value: '2407' }, { key: 17, value: '3181' }, { key: 18, value: '1609' },
    { key: 23, value: '1000' }, { key: 24, value: '1609' }, { key: 25, value: '1000' },
    { key: 32, value: '30.0' }, { key: 35, value: '284' },
  ],
};

const FALLBACK: CompanionDef[] = [
  {
    id: 'Cp_f1012_1', mapId: 'f1012', name: '洛瑞安', vocation: 6, sex: 1, lv: 1,
    maxHp: 1654, maxMp: 1000, attack: 93, intervalMs: 1700, followDistance: 3,
    pifuId: 'PFID0036', touxiangId: 'TXID0037', chenghaoId: 'CHID0026', zhanli: 6815,
    skillId: '60000001',
    skillIds: ['60000', '60001', '60002', '60003', '60004', '60005', '60008', '60009', '60011', '60012', '60017'],
    attrs: COMPANION_ATTRS.Cp_f1012_1,
  },
  {
    id: 'Cp_f1012_2', mapId: 'f1012', name: '塞勒纳斯', vocation: 2, sex: 1, lv: 1,
    maxHp: 1609, maxMp: 1000, attack: 22, intervalMs: 1600, followDistance: 3,
    pifuId: 'PFID0003', touxiangId: 'TXID0020', chenghaoId: 'CHID0026', zhanli: 7749,
    skillId: '20004001',
    skillIds: ['20001', '20004', '20005', '20007', '20016', '20018', '20022'],
    attrs: COMPANION_ATTRS.Cp_f1012_2,
  },
];

/**
 * batch46D1：官服 f1012 抓包 S2C_16（reassembled idx71/76）逐格抄录的 skillList/skillQuick。
 * 键为 CompanionDef.id；skillList 的顺序与 type（0 仅主技能 60000/20001）均以抓包为准，
 * skillQuick 为 index 0..N-1 顺序。其他副本/新增伙伴无官服样本，fallback 不发 skillQuick。
 */
const COMPANION_SKILL_LAYOUT: Record<string, { skills: Array<{ id: string; type: number }>; quick: string[] }> = {
  Cp_f1012_1: {
    skills: [
      { id: '60009', type: 1 }, { id: '60008', type: 1 }, { id: '60017', type: 1 },
      { id: '60005', type: 1 }, { id: '60004', type: 1 }, { id: '60003', type: 1 },
      { id: '60002', type: 1 }, { id: '60012', type: 1 }, { id: '60001', type: 1 },
      { id: '60000', type: 0 }, { id: '60011', type: 1 },
    ],
    quick: ['60003', '60004', '60005', '60002', '60008', '60009', '60011', '60012', '60001', '60017'],
  },
  Cp_f1012_2: {
    skills: [
      { id: '20005', type: 1 }, { id: '20016', type: 1 }, { id: '20004', type: 1 },
      { id: '20001', type: 0 }, { id: '20022', type: 1 }, { id: '20007', type: 1 },
      { id: '20018', type: 1 },
    ],
    quick: ['20007', '20005', '20004', '20022', '20018', '20016'],
  },
};

export function companionSkillListOf(def: CompanionDef) {
  const layout = COMPANION_SKILL_LAYOUT[def.id];
  if (layout) return layout.skills.map((s) => ({ id: s.id, lv: 1, exp: 0, type: s.type }));
  // 无官服样本：保持旧口径（skillIds 原顺序，首个 type=0），不臆造快捷栏。
  return (def.skillIds ?? []).map((id, i) => ({ id, lv: 1, exp: 0, type: i === 0 ? 0 : 1 }));
}

export function companionSkillQuickOf(def: CompanionDef) {
  const layout = COMPANION_SKILL_LAYOUT[def.id];
  return (layout?.quick ?? []).map((skillId, index) => ({ index, skillId }));
}

let COMPANION_SKILL_TABLE: Map<string, CompanionSkillMeta> | null = null;

/**
 * batch46D2：从 SkillData.txt 懒解析伙伴快捷栏用到的 lv1 realId（baseId + '001'）。
 * 表缺失/解析失败时返回空表（伙伴不自动放技能，保持旧行为，不猜数值）。
 */
function companionSkillTable(): Map<string, CompanionSkillMeta> {
  if (COMPANION_SKILL_TABLE) return COMPANION_SKILL_TABLE;
  const out = new Map<string, CompanionSkillMeta>();
  COMPANION_SKILL_TABLE = out;
  try {
    const want = new Set<string>();
    for (const layout of Object.values(COMPANION_SKILL_LAYOUT)) {
      for (const base of layout.quick) want.add(base + '001');
      // batch48：主技能（60000 普通攻击）只在 skillList 不在 quick，轮转兜底也要读它的 cd/蓝耗。
      for (const s of layout.skills) want.add(String(s.id) + '001');
    }
    const lines = readFileSync(new URL('../../../../data/config/SkillData.txt', import.meta.url), 'utf8').split(/\r?\n/);
    const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
    const col = (name: string) => head.indexOf(name);
    const iReal = col('realId'), iName = col('name'), iId = col('id'), iExp = col('expend');
    const iCd = col('cd'), iCast = col('castingTime'), iScope = col('mainAttrScope'), iNeed = col('needTarget');
    const iDur = col('duration'), iDist = col('distance'), iPars = col('mainAttrScopePars');
    const iDesc = col('desc1'), iPos = col('skillPosition');
    for (let i = 2; i < lines.length; i++) {
      const c = lines[i].split(SEP);
      const realId = String(c[iReal] ?? '').trim();
      if (!realId || !want.has(realId)) continue;
      const num = (idx: number) => (idx >= 0 ? Number(String(c[idx] ?? '').trim()) || 0 : 0);
      const str = (idx: number) => (idx >= 0 ? String(c[idx] ?? '').trim() : '');
      const exp = str(iExp);
      const mpCost = exp.startsWith('1;') ? Math.max(0, Math.trunc(Number(exp.slice(2)) || 0)) : 0;
      const scope = str(iScope);
      const needTarget = str(iNeed) === '1';
      const desc1 = str(iDesc);
      const rawPars = str(iPars);
      const seg = rawPars.split(';');
      const lenYards = Number(seg[2] ?? 0) || 0;
      const maxTargets = Math.trunc(Number(String(seg[4] ?? '').split(',')[0]) || 0);
      const isHeal = (scope === 'T5' || scope === 'T3') && !needTarget
        && /恢复|回复/.test(desc1) && /生命/.test(desc1)
        && !/持续|每\s*\d+\s*秒|增益状态|总计|小于|低于|护盾|吸收/.test(desc1);
      const isBuff = !isHeal && !needTarget && (scope === 'T0' || scope === 'T3' || scope === 'T5');
      const hasDamage = !isHeal && /伤害/.test(desc1);
      const lowM = desc1.match(/生命值低于\s*(\d+(?:\.\d+)?)\s*%/);
      const aoeM = desc1.match(/半径\s*(\d+(?:\.\d+)?)\s*码/);
      const maxM = desc1.match(/最多\s*(\d+)\s*个/);
      out.set(realId, {
        baseId: str(iId) || realId.slice(0, -3),
        realId,
        name: str(iName),
        mpCost,
        cdMs: num(iCd),
        castingTimeMs: num(iCast),
        scope,
        needTarget,
        durationMs: num(iDur),
        distanceYards: num(iDist),
        radiusCells: lenYards > 0 ? lenYards / 6 : 0,
        maxTargets: maxTargets > 0 ? maxTargets : (maxM ? Number(maxM[1]) || 0 : 0),
        isHeal,
        isBuff,
        hasDamage,
        requireLowHpPct: lowM ? Number(lowM[1]) || null : null,
        aoeRadiusCells: aoeM ? (Number(aoeM[1]) || 0) / 6 : 0,
      });
    }
  } catch {
    // 表不可读：返回空表（调用方不施放技能，保持旧行为）
  }
  return out;
}

/** batch46D2：按官方 skillQuick 顺序返回该伙伴可用的技能元数据（未知伙伴返回空数组）。 */
export function companionSkillMetasOf(def: { id: string; skillId?: string }): CompanionSkillMeta[] {
  const layout = COMPANION_SKILL_LAYOUT[def.id];
  if (!layout) return [];
  const table = companionSkillTable();
  const out: CompanionSkillMeta[] = [];
  for (const base of layout.quick) {
    const meta = table.get(base + '001');
    // batch48：quick 里 60002/60017 是客户端栏位（S2C_16 抓包逐格一致），但官服 f1012 400s
    // 运行时录制里伙伴从未施放它们（0 帧）；私服按 quick 全轮转会多出两种特效，故只从自动轮转剔除。
    if (meta && !COMPANION_SKILL_AUTO_SKIP.has(meta.realId)) out.push(meta);
  }
  // 主技能（skillId，如 60000001 普通攻击）官服 20 次/265s，必须作为兜底填充进轮转；
  // 它不在 skillQuick 里，所以客户端栏位保持不变。
  const main = def.skillId ? table.get(String(def.skillId)) : undefined;
  if (main && !COMPANION_SKILL_AUTO_SKIP.has(main.realId) && !out.some((m) => m.realId === main.realId)) out.push(main);
  return out;
}

/**
 * batch49：该伙伴是否有「官服真实存在」的普通攻击。
 *
 * 官服 f1012 400s 录制里塞勒纳斯（法师）的 S2C_111 只有 5 个技能
 * （20004/20005/20007/20016/20018/20022），**0 条普攻帧**；而私服表里她的 skillId 是
 * 20004001（奥术风暴），普攻分支每 1.6~2s 就发一条 skillId=20004001 的 S2C_111 ⇒
 * 客户端每 2 秒播一次「奥术风暴」特效，这正是「伙伴技能像没 CD、一直在甩技能」的主因。
 * 判定口径：主技能 SkillData.name === '普通攻击' 才算有普攻。
 */
export function companionHasBasicAttack(def: { id: string; skillId?: string }): boolean {
  const sid = String(def.skillId ?? '').trim();
  if (!sid) return false;
  const meta = companionSkillTable().get(sid);
  if (meta) return /普通攻击/.test(meta.name);
  // 表缺失（干净 checkout）兜底：真·普攻 realId 形如 60000001 / 10000001。
  return /0000001$/.test(sid);
}

/**
 * batch46D2：技能实际冷却口径（表内证据 + f1012 间隔实测）。
 *   · 增益：cd 与 duration 取大（官服 20005/20007/60003 均按 120s 到期再放）；duration<0 永久只放一次；
 *   · 伤害/控制：SkillData.cd；cd=0 的长读条技能按 f1012 实测 20016 间隔 2.8s 兜底；
 *   · 其余无 cd 瞬发按 1s 公共节奏。
 */
export function companionSkillCooldownMs(meta: CompanionSkillMeta): number {
  let base: number;
  if (meta.isBuff) {
    if (meta.durationMs < 0) base = Number.POSITIVE_INFINITY;
    else if (meta.durationMs > 0) base = Math.max(meta.cdMs, meta.durationMs);
    else base = meta.cdMs > 0 ? meta.cdMs : COMPANION_SKILL_GCD_MS;
  } else if (meta.cdMs > 0) base = meta.cdMs;
  else if (meta.castingTimeMs > 0) base = Math.max(meta.castingTimeMs, COMPANION_CD_FALLBACK_MS);
  else base = COMPANION_SKILL_GCD_MS;
  // batch48：官服观测间隔只作下限（表内 cd 更长的仍用表内值）。
  const observed = COMPANION_SKILL_CD_OBSERVED_MS[meta.realId];
  return observed && Number.isFinite(base) ? Math.max(base, observed) : base;
}

/** batch46D2：伙伴治疗量（表内 Parameter 系数 × 伙伴面板 16/17 强度，兜底 def.attack）。 */
export function companionHealBaseOf(def: { attack: number; attrs?: CompanionAttr[] }, stat: 'attack' | 'spell'): number {
  const key = stat === 'attack' ? 16 : 17;
  const row = (def.attrs ?? []).find((a) => Number(a.key) === key);
  const v = Number(row?.value);
  return Number.isFinite(v) && v > 0 ? v : Number(def.attack) || 1;
}

/** 读磁盘表；文件不存在/不可读返回 null（由调用方决定退回内置兜底）。 */
function tableRows(): CompanionDef[] | null {
  try {
    const lines = readFileSync(new URL('../../../../data/config/FubenCompanionData.txt', import.meta.url), 'utf8').split(NL);
    const head = (lines[0] || '').split(SEP).map((h) => h.trim());
    const col = (name: string) => head.indexOf(name);
    const out: CompanionDef[] = [];
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (!f[0] || !String(f[0]).trim()) continue;
      const num = (name: string, d = 0) => {
        const n = Number(f[col(name)]);
        return Number.isFinite(n) ? n : d;
      };
      const id = String(f[col('id')] ?? '').trim();
      const str = (name: string) => {
        const idx = col(name);
        return idx >= 0 ? String(f[idx] ?? '').trim() : '';
      };
      const skillRaw = str('skillIds');
      const attrs = COMPANION_ATTRS[id] ?? [];
      const attrNum = (key: number, d: number) => {
        const row = attrs.find((a) => Number(a.key) === key);
        const v = Number(row?.value);
        return Number.isFinite(v) && v > 0 ? v : d;
      };
      out.push({
        id,
        mapId: str('mapId'),
        name: str('name'),
        vocation: num('vocation', 1),
        sex: num('sex', 1),
        lv: num('lv', 1),
        maxHp: num('maxHp', 1),
        maxMp: num('maxMp', attrNum(23, 1000)) || attrNum(23, 1000),
        attack: num('attack', 1),
        intervalMs: Math.max(300, num('attackIntervalMs', 1700)),
        followDistance: Math.max(1, num('followDistance', 3)),
        pifuId: str('pifuId'),
        touxiangId: str('touxiangId'),
        chenghaoId: str('chenghaoId'),
        zhanli: num('zhanli', 1100),
        skillId: str('skillId') || '10000001',
        skillIds: skillRaw ? skillRaw.split(',').map((s) => s.trim()).filter(Boolean) : [],
        attrs,
      });
    }
    return out;
  } catch {
    return null;
  }
}

/** 该地图的援助单位配置（缺表 = 0 行 = 不刷，等价旧行为）。 */
export function companionDefsOf(mapId: string): CompanionDef[] {
  const map = String(mapId ?? '');
  if (!map) return [];
  let all = CACHE.get('*');
  if (!all) {
    all = tableRows() ?? FALLBACK;
    CACHE.set('*', all);
  }
  return all.filter((d) => d.mapId === map && d.id);
}

/** 生成本次进图的实体：id 带玩家后缀，避免两个连接/两次进图的 id 串味。 */
export function spawnCompanions(playerId: string, defs: CompanionDef[], px: number, py: number): CompanionState[] {
  const base = String(playerId ?? 'p').replace(/[^A-Za-z0-9_-]/g, '');
  // batch46B：官服 f1012 抓包玩家 (94,14) 时伙伴出生在两侧 (93,15)/(95,15) ⇒ 相对关系 x±1、y+1。
  // 其他副本暂无样本：统一保持同一相对关系（登记在报告，不按地图硬编）。
  return defs.map((def, i) => {
    const off = i % 2 === 0 ? -1 : 1;
    const maxMp = Number(def.maxMp) > 0 ? Number(def.maxMp) : 1000;
    return {
      def,
      id: `${def.id}-${base}`,
      x: Math.max(0, Math.round(px) + off),
      y: Math.max(0, Math.round(py) + 1),
      hp: def.maxHp,
      maxHp: def.maxHp,
      mp: maxMp,
      maxMp,
      nextAttackAt: 0,
      nextMoveAt: 0,
      skillReadyAt: {},
      nextSkillAt: 0,
    };
  });
}

function stepToward(from: number, to: number): number {
  if (to > from) return from + 1;
  if (to < from) return from - 1;
  return from;
}

function nearestMonster(c: CompanionState, monsters: CompanionMonster[]): CompanionMonster | null {
  let best: CompanionMonster | null = null;
  let bestD = Infinity;
  for (const m of monsters) {
    if (m.dead || m.hp <= 0) continue;
    const d = Math.hypot(m.x - c.x, m.y - c.y);
    if (d <= COMPANION_ATTACK_RANGE && d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

/**
 * 归队步频预算（batch46B，复用 29B summon.ts 同口径）：
 * 按距上次步进时间折算本 tick 可走格数，上限 COMPANION_MAX_STEPS_PER_TICK，且不得越过目标。
 * 旧逻辑 1 秒 tick 只走 1 格（1 格/秒）必被玩家 5 格/秒甩开；现按 180ms/步折算。
 * batch47 起跟随帧跑 200ms 节奏（每帧 1 格）；1000ms tick 的调用只做兜底（最多补 5 步）。
 */
function budgetSteps(c: CompanionState, now: number, needed: number): number {
  // batch47：跟随帧 200ms 一帧，按 elapsed 折算会因「nextMoveAt=0 / 漏一拍」放大成 5 格甩步；
  // 这里把折算窗钳到 2 拍（最多补 2 格），保证每帧 1~2 格、视觉连续。
  const raw = Math.max(0, now - (c.nextMoveAt - COMPANION_MOVE_INTERVAL_MS));
  const elapsed = Math.min(raw, COMPANION_MOVE_INTERVAL_MS * 2);
  const byTime = Math.floor(elapsed / COMPANION_MOVE_INTERVAL_MS);
  const budget = Math.min(COMPANION_MAX_STEPS_PER_TICK, Math.max(1, byTime));
  return Math.max(0, Math.min(budget, needed));
}

/**
 * 跟随站位格（batch47）：玩家两侧 x±1、y+1（官服 f1012 出生即 93,15/95,15）。
 * 两名伙伴按索引左右分开，互不重叠，也不再「贴到玩家格上」。
 */
export function companionStandCell(index: number, player: CompanionPlayer): { x: number; y: number } {
  const off = index % 2 === 0 ? -COMPANION_STAND_OFFSET_X : COMPANION_STAND_OFFSET_X;
  return {
    x: Math.max(0, Math.round(player.x) + off),
    y: Math.max(0, Math.round(player.y) + COMPANION_STAND_OFFSET_Y),
  };
}

/** batch47：一次决策里允许哪些动作（跟随帧只要 move、1s tick 只要 attack，避免同一帧双份扣血/双份走点）。 */
export interface CompanionStepOpts {
  move?: boolean;
  attack?: boolean;
}

/**
 * 一帧决策（纯函数，便于单测）：
 *   ① 先归队：走到「站位格」（玩家两侧 x±1、y+1），按步频预算连走多步（一帧一条路径）；
 *      batch47 起不再「走到 followDistance 内就停」——那个提前停会让伙伴每秒少走 3 格，
 *      玩家 5 格/秒时 1~2 秒必定掉出 COMPANION_WARP_DIST，实测表现为「走两步→瞬移」。
 *      > WARP（24 格，只在跨层/脚本大跳时）才瞬移兜底。
 *   ② 到位后身边有活怪 → 按 intervalMs 出手；
 *   ③ 否则跟着玩家站定。
 * 返回的 action 由 index.ts 翻译成 S2C_13 多点路径 / S2C_19（仅 warp 兜底）/ S2C_111。
 */
export function companionStep(
  states: CompanionState[],
  player: CompanionPlayer,
  monsters: CompanionMonster[],
  now: number,
  opts: CompanionStepOpts = {},
): CompanionAction[] {
  const doMove = opts.move !== false;
  const doAttack = opts.attack !== false;
  const out: CompanionAction[] = [];
  for (let idx = 0; idx < states.length; idx++) {
    const c = states[idx];
    if (doMove) {
      const stand = companionStandCell(idx, player);
      if (Math.hypot(stand.x - c.x, stand.y - c.y) > COMPANION_WARP_DIST) {
        // 官服 f1012 出生相对关系 x±1、y+1；掉队瞬移同样贴回站位格。
        out.push({ kind: 'warp', id: c.id, fromX: c.x, fromY: c.y, x: stand.x, y: stand.y });
        c.x = stand.x;
        c.y = stand.y;
        c.nextMoveAt = now + COMPANION_MOVE_INTERVAL_MS;
        continue;
      }
      if (c.x !== stand.x || c.y !== stand.y) {
        // 正在归队：本帧不出手（与 batch46B 同语义），走到站位格即停。
        if (now < c.nextMoveAt) continue;
        const fromX = c.x;
        const fromY = c.y;
        const needed = Math.max(Math.abs(stand.x - c.x), Math.abs(stand.y - c.y));
        const n = budgetSteps(c, now, needed);
        let moved = 0;
        for (let i = 0; i < n; i++) {
          const nx = Math.max(0, stepToward(c.x, stand.x));
          const ny = Math.max(0, stepToward(c.y, stand.y));
          if (nx === c.x && ny === c.y) break;
          c.x = nx;
          c.y = ny;
          moved += 1;
        }
        if (moved > 0) {
          c.nextMoveAt = now + COMPANION_MOVE_INTERVAL_MS;
          out.push({ kind: 'move', id: c.id, fromX, fromY, x: c.x, y: c.y });
        }
        continue;
      }
    }
    if (!doAttack) continue;
    // 归队路上不参战（与 batch46B 同语义）：走点由 200ms 跟随帧负责，这里只判断「是否已到位」。
    if (!doMove) {
      const stand0 = companionStandCell(idx, player);
      if (c.x !== stand0.x || c.y !== stand0.y) continue;
    }
    // batch49：普攻帧的「有没有资格」由 index.ts 的发帧口按 companionHasBasicAttack 判
    // （塞勒纳斯官服 400s 里 0 条普攻帧）；这里只管节奏。
    const m = nearestMonster(c, monsters);
    if (m && now >= c.nextAttackAt) {
      c.nextAttackAt = now + Math.max(c.def.intervalMs, COMPANION_ATTACK_OBSERVED_MS);
      out.push({ kind: 'attack', id: c.id, targetId: m.id, targetX: m.x, targetY: m.y });
    }
  }
  return out;
}

/** 朝目标的方向（0=上 1=右上 … 7=左上；与怪物 AI 同一公式，见 docs/combat-normal-attack.md §5）。 */
export function companionDir(fromX: number, fromY: number, toX: number, toY: number): number {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (!dx && !dy) return 0;
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((Math.round(deg / 45) % 8) + 8) % 8;
}
