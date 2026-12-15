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
  /** 下一次可出手的时间戳（ms） */
  nextAttackAt: number;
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
    maxHp: 1654, attack: 93, intervalMs: 1700, followDistance: 3,
    pifuId: 'PFID0036', touxiangId: 'TXID0037', chenghaoId: 'CHID0026', zhanli: 6815,
    skillId: '60000001',
    skillIds: ['60000', '60001', '60002', '60003', '60004', '60005', '60008', '60009', '60011', '60012', '60017'],
    attrs: COMPANION_ATTRS.Cp_f1012_1,
  },
  {
    id: 'Cp_f1012_2', mapId: 'f1012', name: '塞勒纳斯', vocation: 2, sex: 1, lv: 1,
    maxHp: 1609, attack: 22, intervalMs: 1600, followDistance: 3,
    pifuId: 'PFID0003', touxiangId: 'TXID0020', chenghaoId: 'CHID0026', zhanli: 7749,
    skillId: '20004001',
    skillIds: ['20001', '20004', '20005', '20007', '20016', '20018', '20022'],
    attrs: COMPANION_ATTRS.Cp_f1012_2,
  },
];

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
      out.push({
        id,
        mapId: str('mapId'),
        name: str('name'),
        vocation: num('vocation', 1),
        sex: num('sex', 1),
        lv: num('lv', 1),
        maxHp: num('maxHp', 1),
        attack: num('attack', 1),
        intervalMs: Math.max(300, num('attackIntervalMs', 1700)),
        followDistance: Math.max(1, num('followDistance', 3)),
        pifuId: str('pifuId'),
        touxiangId: str('touxiangId'),
        chenghaoId: str('chenghaoId'),
        zhanli: num('zhanli', 1100),
        skillId: str('skillId') || '10000001',
        skillIds: skillRaw ? skillRaw.split(',').map((s) => s.trim()).filter(Boolean) : [],
        attrs: COMPANION_ATTRS[id] ?? [],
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
  return defs.map((def, i) => {
    const off = i % 2 === 0 ? -1 : 1;
    return {
      def,
      id: `${def.id}-${base}`,
      x: Math.max(0, Math.round(px) + off),
      y: Math.round(py),
      hp: def.maxHp,
      maxHp: def.maxHp,
      nextAttackAt: 0,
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
 * 一帧决策（纯函数，便于单测）：
 *   ① 先归队：离玩家太远（> followDistance）就朝玩家走一格，> WARP 直接瞬移；
 *   ② 身边有活怪且没在归队路上 → 按 intervalMs 出手；
 *   ③ 否则跟着玩家站定。
 * 返回的 action 由 index.ts 翻译成 S2C_14 / S2C_19 / S2C_111。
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
      const nx = Math.round(player.x) + (c.x <= player.x ? -1 : 1);
      const ny = Math.round(player.y);
      out.push({ kind: 'warp', id: c.id, fromX: c.x, fromY: c.y, x: Math.max(0, nx), y: ny });
      c.x = Math.max(0, nx);
      c.y = ny;
      continue;
    }
    if (followD > c.def.followDistance) {
      const nx = Math.max(0, stepToward(c.x, player.x));
      const ny = Math.max(0, stepToward(c.y, player.y));
      if (nx !== c.x || ny !== c.y) {
        out.push({ kind: 'move', id: c.id, fromX: c.x, fromY: c.y, x: nx, y: ny });
        c.x = nx;
        c.y = ny;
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
