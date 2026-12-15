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
  skillIds: string[];
  attrs: CompanionAttr[];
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
}

export interface CompanionPlayer { x: number; y: number }
export interface CompanionMonster { id: string; x: number; y: number; hp: number; dead?: boolean }

export type CompanionAction =
  | { kind: 'move'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'warp'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'attack'; id: string; targetId: string; targetX: number; targetY: number };

/** 索敌半径（格）：与怪物 AI 的 AGGRESSIVE 贴身口径不同，援助单位站在玩家身侧打最近的目标。 */
export const COMPANION_ATTACK_RANGE = 3.2;
/** 掉队超过这个距离直接瞬移归队，避免玩家跑远后单位卡在墙里永远追不上。 */
export const COMPANION_WARP_DIST = 7;
/** 归队移动步进间隔（ms；batch46B 复用 29B 召唤物步频口径，略快于玩家 200ms/格）。 */
export const COMPANION_MOVE_INTERVAL_MS = 180;
/** 玩家步频下限（ms/格，客户端移动 200ms/格口径；归队步进不得慢于它）。 */
export const COMPANION_PLAYER_STEP_MS = 200;
/** 单次 tick 内多连步上限（格；防慢 tick 一帧甩满全场，与 warp 兜底互补）。 */
export const COMPANION_MAX_STEPS_PER_TICK = 5;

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
 * 旧逻辑 1 秒 tick 只走 1 格（1 格/秒）必被玩家 5 格/秒甩开；现按 180ms/步折算，1000ms tick 约补 5 步。
 */
function budgetSteps(c: CompanionState, now: number, needed: number): number {
  const elapsed = Math.max(0, now - (c.nextMoveAt - COMPANION_MOVE_INTERVAL_MS));
  const byTime = Math.floor(elapsed / COMPANION_MOVE_INTERVAL_MS);
  const budget = Math.min(COMPANION_MAX_STEPS_PER_TICK, Math.max(1, byTime));
  return Math.max(0, Math.min(budget, needed));
}

/**
 * 一帧决策（纯函数，便于单测）：
 *   ① 先归队：离玩家太远（> followDistance）按步频预算朝玩家连走多步（一帧一条多点路径）；
 *      > WARP 才瞬移兜底（不再常规单步）；
 *   ② 身边有活怪且没在归队路上 → 按 intervalMs 出手；
 *   ③ 否则跟着玩家站定。
 * 返回的 action 由 index.ts 翻译成 S2C_13 多点路径 / S2C_19（仅 warp 兜底）/ S2C_111。
 */
export function companionStep(
  states: CompanionState[],
  player: CompanionPlayer,
  monsters: CompanionMonster[],
  now: number,
): CompanionAction[] {
  const out: CompanionAction[] = [];
  for (const c of states) {
    const followD = Math.hypot(player.x - c.x, player.y - c.y);
    if (followD > COMPANION_WARP_DIST) {
      // 官服 f1012 出生相对关系 x±1、y+1；掉队瞬移同样贴回玩家两侧 y+1。
      const nx = Math.max(0, Math.round(player.x) + (c.x <= player.x ? -1 : 1));
      const ny = Math.max(0, Math.round(player.y) + 1);
      out.push({ kind: 'warp', id: c.id, fromX: c.x, fromY: c.y, x: nx, y: ny });
      c.x = nx;
      c.y = ny;
      c.nextMoveAt = now + COMPANION_MOVE_INTERVAL_MS;
      continue;
    }
    if (followD > c.def.followDistance) {
      if (now < c.nextMoveAt) continue;
      const fromX = c.x;
      const fromY = c.y;
      const needed = Math.max(Math.abs(Math.round(player.x) - c.x), Math.abs(Math.round(player.y) - c.y));
      const n = budgetSteps(c, now, needed);
      let moved = 0;
      for (let i = 0; i < n; i++) {
        // 走到 followDistance 内就停，保持随行站位（不贴到玩家格上）。
        if (Math.hypot(player.x - c.x, player.y - c.y) <= c.def.followDistance) break;
        const nx = Math.max(0, stepToward(c.x, player.x));
        const ny = Math.max(0, stepToward(c.y, player.y));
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
    const m = nearestMonster(c, monsters);
    if (m && now >= c.nextAttackAt) {
      c.nextAttackAt = now + c.def.intervalMs;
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
