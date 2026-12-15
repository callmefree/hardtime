// 21G：玩家召唤物（术士召唤恶魔）——服务端驱动的常驻/限时随行单位。
//
// 取证（client-hot，2026-12-08）：
//   · client-hot/MapManager.ts:11219 `addEyePets(e)`：S2C_46 AroundMonster 逐行
//     `getData(ZhaoHuanWuData, t.tId)`，**查不到就 return（整帧丢弃）** ⇒ tId 必须是真实表行；
//     建 THING_FOLLOWER，字段 id/belongTo(owner)/x/y/dir/moveSpeed/curHp/maxHp/lv/death/points。
//   · client-hot/ThingFollower.ts:1 全类无 AI：不跟随、不索敌、不出手，只吃服务端 S2C_13 的走点、
//     S2C_111 的动作 ⇒ 跟随/索敌/伤害/死亡全部由服务端驱动（与 21F 副本援助同一结论）。
//   · client-hot/SkillControl.ts:17133 `playPetsAction`：施法者放技能时按 SkillData.petAction
//     （召唤类 = 'appear'）让**已存在**的 follower 播动作 ⇒ 46 必须先于 111 到达。
//   · client-hot/SkillControl.ts:18000 `haveZhaoHuanWu()` 读 net_monster_type==888，本表 0 行，不用。
//
// 表口径：
//   · 模板 = ZhaoHuanWuData 的 `model + 等级`（CorraDlg/CorraInfoDlg 同法：`model+'1'`）；
//     术士三系模板 ss_xg(小鬼)/ss_xkxz(虚空行者)/ss_emws(恶魔卫士)，每个 1..60 级行；
//   · 等级取主人等级（clamp 1..60）：技能本身 maxLv=1（100005/6/7），而表恰好按 1..60 分档，
//     与 21B 的 60 级上限一致；官服无召唤物抓包样本，此映射标 inferred；
//   · 生命/攻击/防御/攻速/移速全部取 ZhaoHuanWuData 行；desc1 的「继承 100% 耐力/80% 护甲/
//     30% 生命/100% 法强」没有可依的换算列（ZhaoHuanWuData 是独立数值行），**未实现**，标 inferred；
//   · 存在时长取 SkillData.duration（100005/6/7 为空 = 常驻；100017/100018 = 15000ms）；
//   · 邪犬(100017)/暴君(100018) 在 ZhaoHuanWuData 与 MonsterData 都没有专属行（全表 grep 0 命中），
//     客户端 addEyePets 对未知 tId 会整帧丢弃 ⇒ 只能借用 ss_emws 模板（名字/模型显示为恶魔卫士），
//     属**本地设计值·非官方还原**，日志与协议都带 fallback 标记；
//   · 同时只允许一只（同类互斥替换）：重放召唤先删旧实体再刷新的。
import { readFileSync } from 'node:fs';
import { CRIT_MUL } from '../../core/combat-consts.ts';
import type { TalentBonus } from '../../core/bonus.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

/** 召唤技能规格（base = SkillData.id，realId = SkillData.realId）。 */
export interface SummonSpec {
  /** SkillData.id（100005 等） */
  baseSkill: number;
  /** 技能名（日志用） */
  name: string;
  /** ZhaoHuanWuData 模板前缀（= 表 model 列） */
  model: string;
  /** 出手技能 realId（SkillData.realId）：51010001 火焰箭 / 51006001 近战 */
  attackSkill: string;
  /** 远程（判定距离更远，出手动画走 skill） */
  ranged: boolean;
  /** 0 = 常驻；>0 = 限时（ms） */
  durationMs: number;
  /** 同时存在上限（当前全部为 1） */
  maxCount: number;
  /** 无专属模板、借用其它模板时的说明（空 = 表里有专属行） */
  fallback: string;
  /** 26B (TC-001): 对应的 BuffData 天赋增益 id（如 xgBuff / emzq / xqBuff） */
  buffId?: string;
  /** buffEffectPromote 各槽位语义：dmg / atkSpeed / crit */
  buffSlots?: ReadonlyArray<'dmg' | 'atkSpeed' | 'crit'>;
}

/** 术士召唤技能表（官方 SkillData：vocation=10，roleLv 6/10/30/40）。 */
const SPECS: SummonSpec[] = [
  { baseSkill: 100005, name: '召唤小鬼', model: 'ss_xg', attackSkill: '51010001', ranged: true, durationMs: 0, maxCount: 1, fallback: '', buffId: 'xgBuff', buffSlots: ['dmg', 'crit'] },
  { baseSkill: 100006, name: '召唤虚空行者', model: 'ss_xkxz', attackSkill: '51006001', ranged: false, durationMs: 0, maxCount: 1, fallback: '' },
  { baseSkill: 100007, name: '召唤恶魔卫士', model: 'ss_emws', attackSkill: '51006001', ranged: false, durationMs: 0, maxCount: 1, fallback: '', buffId: 'emzq', buffSlots: ['dmg'] },
  { baseSkill: 100017, name: '召唤邪犬', model: 'ss_emws', attackSkill: '51006001', ranged: false, durationMs: 15000, maxCount: 1, fallback: 'ZhaoHuanWuData/MonsterData 无邪犬行，借用 ss_emws', buffId: 'xqBuff', buffSlots: ['dmg', 'atkSpeed'] },
  { baseSkill: 100018, name: '召唤暴君', model: 'ss_emws', attackSkill: '51006001', ranged: false, durationMs: 15000, maxCount: 1, fallback: 'ZhaoHuanWuData/MonsterData 无暴君行，借用 ss_emws' },
];

/** 全部召唤技能 id（探针/文档用）。 */
export const SUMMON_BASE_SKILLS = SPECS.map((s) => s.baseSkill);

/** realId（如 100007001）→ 规格；非召唤技能返回 null。 */
export function summonSpecOf(realId: string): SummonSpec | null {
  const raw = String(realId ?? '').trim();
  if (!raw) return null;
  for (const s of SPECS) if (raw.startsWith(String(s.baseSkill))) return s;
  return null;
}

export interface SummonTemplate {
  id: string;
  name: string;
  lv: number;
  hp: number;
  minAtk: number;
  maxAtk: number;
  defense: number;
  /** 每秒回血（表 hpReplyVal，lv1=25..lv59=500） */
  hpReply: number;
  /** 出手间隔（ms，表 attackSpeedVal 是秒） */
  intervalMs: number;
  /** 倍速（表 moveSpeed 是格/秒，线上 0.01 单位） */
  moveSpeed: number;
  resId: string;
  scale: number;
}

interface Rows { head: string[]; rows: string[][] }
const CACHE = new Map<string, Rows | null>();

function readTable(name: string): Rows | null {
  const hit = CACHE.get(name);
  if (hit !== undefined) return hit;
  let out: Rows | null = null;
  try {
    const text = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8');
    const lines = text.split(NL);
    const head = (lines[0] || '').split(SEP).map((h) => h.trim());
    const rows: string[][] = [];
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && String(f[0]).trim()) rows.push(f);
    }
    out = { head, rows };
  } catch { out = null; }
  CACHE.set(name, out);
  return out;
}

function cell(t: Rows, f: string[], key: string): string {
  const i = t.head.indexOf(key);
  return i < 0 ? '' : String(f[i] ?? '').trim();
}

/** model + 等级 → 模板 id；表里没有该等级行时退到 1 级（缺表返回空串）。 */
export function summonTemplateId(model: string, lv: number): string {
  const m = String(model ?? '').trim();
  if (!m) return '';
  const t = readTable('ZhaoHuanWuData');
  if (!t) return '';
  const want = Math.max(1, Math.min(60, Math.trunc(Number(lv) || 1)));
  const ids = new Set(t.rows.map((f) => cell(t, f, 'id')));
  if (ids.has(m + want)) return m + want;
  for (let l = want; l >= 1; l--) if (ids.has(m + l)) return m + l;
  for (let l = want + 1; l <= 60; l++) if (ids.has(m + l)) return m + l;
  return '';
}

/** 模板行（ZhaoHuanWuData）；查不到返回 null。 */
export function summonTemplateOf(tId: string): SummonTemplate | null {
  const id = String(tId ?? '').trim();
  if (!id) return null;
  const t = readTable('ZhaoHuanWuData');
  if (!t) return null;
  const f = t.rows.find((r) => cell(t, r, 'id') === id);
  if (!f) return null;
  const num = (k: string, d = 0) => {
    const n = Number(cell(t, f, k));
    return Number.isFinite(n) ? n : d;
  };
  const lv = Math.max(1, Math.trunc(num('lv', 1)));
  const hp = Math.max(1, Math.trunc(num('hpVal', 1)));
  const minAtk = Math.max(1, Math.trunc(num('minAttackVal', 1)));
  const maxAtk = Math.max(minAtk, Math.trunc(num('maxAttackVal', minAtk)));
  const as = num('attackSpeedVal', 2);
  return {
    id,
    name: cell(t, f, 'name') || id,
    lv,
    hp,
    minAtk,
    maxAtk,
    // ZhaoHuanWuData 的 defenseVal 全为 0，护甲实际填在 wuShiDefenseVal（lv*50，lv59=2950）
    defense: Math.max(0, Math.trunc(num('defenseVal', 0))) || Math.max(0, Math.trunc(num('wuShiDefenseVal', 0))),
    hpReply: Math.max(0, Math.trunc(num('hpReplyVal', 0))),
    intervalMs: Math.max(600, Math.round((as > 0 ? as : 2) * 1000)),
    moveSpeed: num('moveSpeed', 0.5),
    resId: cell(t, f, 'resId') || cell(t, f, 'model') || id,
    scale: num('modleScale', 1) || 1,
  };
}

export interface SummonState {
  spec: SummonSpec;
  /** ZhaoHuanWuData 模板 id（ss_emws1 等），进 S2C_46 的 tId */
  tId: string;
  /** 场景实体 id（S2C_46/13/111/21 共用） */
  id: string;
  ownerId: string;
  name: string;
  resId: string;
  lv: number;
  scale: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  minAtk: number;
  maxAtk: number;
  defense: number;
  /** 每秒回血（hpReplyVal） */
  hpReply: number;
  intervalMs: number;
  moveSpeed: number;
  /** 0 = 常驻 */
  expiresAt: number;
  nextAttackAt: number;
  nextMoveAt: number;
  nextRegenAt?: number;
  /** 最近一次被打的时刻（怪物反击用；index.ts 维护） */
  lastHurtAt?: number;
  /** 下一次可被怪物反击的时间戳（index.ts 维护；本地设计值·inferred） */
  nextHurtAt?: number;
  /** 26B (TC-001): 天赋 buffEffectPromote 伤害增幅（如 25009 emzq / 25011 xqBuff / 25013 xgBuff） */
  dmgPromote?: number;
  /** 26B (TC-001): 天赋 buffEffectPromote 暴击率加成（如 25016 xgBuff） */
  critRate?: number;
}

let seq = 0;

/** 主人继承属性（SkillData desc1：100% 耐力、80% 护甲、30% 生命、100% 法术强度；换算系数标 inferred）。 */
export interface SummonOwnerStats {
  maxHp?: number;
  defense?: number;
  stamina?: number;
  magicStren?: number;
}

/** 1 耐力 → 10 HP（inferred，无官服召唤物面板拆解样本）。 */
export const SUMMON_HP_PER_STAMINA = 10;

/** 刷出一只召唤物（纯状态，不下发帧）。 */
export function spawnSummon(
  ownerId: string,
  spec: SummonSpec,
  ownerLv: number,
  px: number,
  py: number,
  now: number,
  ownerStats?: SummonOwnerStats,
  talentBonus?: Pick<TalentBonus, 'buffEffectPromote'> | null,
): SummonState | null {
  const tId = summonTemplateId(spec.model, ownerLv);
  const tpl = summonTemplateOf(tId);
  if (!tpl) return null;
  const base = String(ownerId ?? 'p').replace(/[^A-Za-z0-9_-]/g, '');
  seq = (seq + 1) % 100000;
  const inhHp = Math.max(0, Math.round((ownerStats?.maxHp ?? 0) * 0.3))
    + Math.max(0, Math.round((ownerStats?.stamina ?? 0) * SUMMON_HP_PER_STAMINA));
  const inhDef = Math.max(0, Math.round((ownerStats?.defense ?? 0) * 0.8));
  const inhMag = Math.max(0, Math.round(ownerStats?.magicStren ?? 0));
  const maxHp = tpl.hp + inhHp;
  let dmgPromote = 0;
  let atkSpeedPromote = 0;
  let critRate = 0;
  if (spec.buffId && spec.buffSlots && talentBonus?.buffEffectPromote) {
    const promo = talentBonus.buffEffectPromote[spec.buffId] ?? [];
    for (let i = 0; i < spec.buffSlots.length; i += 1) {
      const v = Number(promo[i]) || 0;
      if (!v) continue;
      const kind = spec.buffSlots[i];
      if (kind === 'dmg') dmgPromote += v;
      else if (kind === 'atkSpeed') atkSpeedPromote += v;
      else if (kind === 'crit') critRate += v;
    }
  }
  const intervalMs = atkSpeedPromote > 0
    ? Math.max(400, Math.round(tpl.intervalMs / (1 + atkSpeedPromote)))
    : tpl.intervalMs;
  return {
    spec, tId, id: 'sm-' + base + '-' + seq,
    ownerId: String(ownerId ?? ''),
    name: tpl.name, resId: tpl.resId, lv: tpl.lv, scale: tpl.scale,
    x: Math.max(0, Math.round(px) + 1), y: Math.max(0, Math.round(py)),
    hp: maxHp, maxHp,
    minAtk: tpl.minAtk + inhMag, maxAtk: tpl.maxAtk + inhMag,
    defense: tpl.defense + inhDef,
    hpReply: tpl.hpReply,
    intervalMs, moveSpeed: tpl.moveSpeed,
    expiresAt: spec.durationMs > 0 ? now + spec.durationMs : 0,
    nextAttackAt: 0,
    nextMoveAt: 0,
    nextRegenAt: now + 1000,
    dmgPromote,
    critRate,
  };
}

export interface SummonPlayer { x: number; y: number; lastTargetId?: string }
export interface SummonMonster { id: string; x: number; y: number; hp: number; dead?: boolean }

export type SummonAction =
  | { kind: 'move'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'warp'; id: string; fromX: number; fromY: number; x: number; y: number }
  | { kind: 'attack'; id: string; targetId: string; targetX: number; targetY: number }
  | { kind: 'regen'; id: string; hp: number; maxHp: number; heal: number }
  | { kind: 'expire'; id: string; reason: string };

/** 跟随时与主人的距离（格）：超过就归队。 */
export const SUMMON_FOLLOW_DIST = 2.5;
/** 以主人为中心的拴绳半径（格，inferred；手机竖屏宽 720px = 12 格，半屏 6 格）：超出就放弃目标强制归队。 */
export const SUMMON_LEASH_DIST = 5;
/** 掉队瞬移距离（格，inferred；超过半屏即瞬移回主人身边，避免跑出视野）。 */
export const SUMMON_WARP_DIST = 7;
/** 归队移动步进间隔（ms，inferred；略快于玩家 200ms/格以便及时跟上）。 */
export const SUMMON_MOVE_INTERVAL_MS = 180;
/** 玩家步频下限（ms/格，inferred；客户端移动 200ms/格口径，归队步进不得慢于它）。 */
export const SUMMON_PLAYER_STEP_MS = 200;
/** 单次 tick 内多连步上限（格，inferred；防 1000ms 慢 tick 下一帧甩满全场，与 warp 兜底互补）。 */
export const SUMMON_MAX_STEPS_PER_TICK = 5;
/** 近战索敌半径（格）；远程的小鬼用更长半径。 */
export const SUMMON_MELEE_RANGE = 2.2;
export const SUMMON_RANGED_RANGE = 9;

/** 13 帧格心像素点（与 sendMonsterStep 同口径：px=(x+.5)*60, py=(y+.5)*60 正数）。 */
export function summonCellPoint(x: number, y: number): { x: number; y: number; px: number; py: number } {
  const gx = Math.trunc(x);
  const gy = Math.trunc(y);
  return { x: gx, y: gy, px: Math.round((gx + 0.5) * 60), py: Math.round((gy + 0.5) * 60) };
}

/**
 * S2C_13 走点帧构造（与 sendMonsterStep 同形）：起点+终点直线插步，points≥2，每点带格心 px/py。
 * 客户端 ThingFollower.addWalkPath 逐点读 px/py 作像素终点、Thing.addWalkPath 只读 points[1]；
 * 单点无 px/py 会以 (0,0) 为终点（朝地图原点走）。warp 同形：19 瞬移格坐标 + 本帧走点到新格。
 */
export function summonStepPoints(fromX: number, fromY: number, toX: number, toY: number): Array<{ x: number; y: number; px: number; py: number }> {
  const fx = Math.trunc(fromX);
  const fy = Math.trunc(fromY);
  const tx = Math.trunc(toX);
  const ty = Math.trunc(toY);
  const steps = Math.max(1, Math.max(Math.abs(tx - fx), Math.abs(ty - fy)));
  const pts: Array<{ x: number; y: number; px: number; py: number }> = [summonCellPoint(fx, fy)];
  for (let st = 1; st <= steps; st++) {
    const ix = Math.round(fx + ((tx - fx) * st) / steps);
    const iy = Math.round(fy + ((ty - fy) * st) / steps);
    pts.push(summonCellPoint(ix, iy));
  }
  return pts;
}

function stepToward(from: number, to: number): number {
  const d = to - from;
  if (Math.abs(d) < 1) return Math.round(to);
  return from + Math.sign(d);
}

/**
 * 沿方向连走预算步（29B 步频）：按距上次步进时间补步，单 tick 上限 SUMMON_MAX_STEPS_PER_TICK，
 * 且不得越过目标；时间预算不足 1 步时也给 1 步（保持跟随不断流）。返回终点与步数。
 * 旧逻辑每 1000ms AI tick 只走 1 格（1 格/秒）必掉队靠 warp；现按 180ms 步进间隔折算预算，
 * 1000ms tick 约补 5 步（≥玩家 200ms/格步频），warp>7 格兜底保留。
 */
function budgetSteps(s: SummonState, now: number, needed: number): number {
  const elapsed = Math.max(0, now - (s.nextMoveAt - SUMMON_MOVE_INTERVAL_MS));
  const byTime = Math.floor(elapsed / SUMMON_MOVE_INTERVAL_MS);
  const budget = Math.min(SUMMON_MAX_STEPS_PER_TICK, Math.max(1, byTime));
  return Math.max(0, Math.min(budget, needed));
}

/** 一帧决策（纯函数，便于单测）：限时到期 → 归队 → 索敌出手。 */
export function summonStep(
  states: SummonState[],
  player: SummonPlayer,
  monsters: SummonMonster[],
  now: number,
): SummonAction[] {
  const out: SummonAction[] = [];
  for (const s of states) {
    if (s.expiresAt > 0 && now >= s.expiresAt) { out.push({ kind: 'expire', id: s.id, reason: 'duration' }); continue; }
    if (s.hp <= 0) { out.push({ kind: 'expire', id: s.id, reason: 'dead' }); continue; }
    if (s.hpReply > 0 && now >= (s.nextRegenAt ?? 0)) {
      s.nextRegenAt = now + 1000;
      if (s.hp < s.maxHp) {
        const before = s.hp;
        s.hp = Math.min(s.maxHp, s.hp + s.hpReply);
        const heal = s.hp - before;
        if (heal > 0) out.push({ kind: 'regen', id: s.id, hp: s.hp, maxHp: s.maxHp, heal });
      }
    }
    const followD = Math.hypot(player.x - s.x, player.y - s.y);
    if (followD > SUMMON_WARP_DIST) {
      const nx = Math.max(0, Math.round(player.x) + 1);
      const ny = Math.max(0, Math.round(player.y));
      out.push({ kind: 'warp', id: s.id, fromX: s.x, fromY: s.y, x: nx, y: ny });
      s.x = nx; s.y = ny;
      continue;
    }
    // 超出拴绳半径：放弃当前目标，强制归队，不让召唤物留在屏幕外打怪。
    if (followD <= SUMMON_LEASH_DIST) {
      // 主人目标优先，其次最近的活怪；都要在各自射程内，且怪须在主人拴绳内（29B 收紧：远程不再豁免，inferred）。
      const range = s.spec.ranged ? SUMMON_RANGED_RANGE : SUMMON_MELEE_RANGE;
      const withinLeash = (m: SummonMonster) => Math.hypot(m.x - player.x, m.y - player.y) <= SUMMON_LEASH_DIST;
      let target: SummonMonster | null = null;
      if (player.lastTargetId) {
        const t = monsters.find((m) => m.id === player.lastTargetId && !m.dead && m.hp > 0);
        if (t && Math.hypot(t.x - s.x, t.y - s.y) <= range && withinLeash(t)) target = t;
      }
      if (!target) {
        let bestD = Infinity;
        for (const m of monsters) {
          if (m.dead || m.hp <= 0 || !withinLeash(m)) continue;
          const d = Math.hypot(m.x - s.x, m.y - s.y);
          if (d <= range && d < bestD) { bestD = d; target = m; }
        }
      }
      if (target && now >= s.nextAttackAt) {
        // 46F：按真实间隔续期，避免 1s tick 把非整秒间隔向上取整（如 1.5s 变 2s）。
        // nextAttackAt 保留上一拍的计划时刻，按 interval 相位推进到「下一拍 > now」；
        // 首次出手（nextAttackAt=0）从 now 起算。
        const interval = Math.max(1, Math.round(s.intervalMs));
        const due = s.nextAttackAt;
        let next = due > 0 ? due + interval : now + interval;
        if (next <= now) next += (Math.floor((now - next) / interval) + 1) * interval;
        s.nextAttackAt = next;
        out.push({ kind: 'attack', id: s.id, targetId: target.id, targetX: target.x, targetY: target.y });
        continue;
      }
      // 29B 近战追怪：射程外但拴绳内、且是主人当前目标（或近战最近候选不在射程）时走向目标，到 2.2 再出手。
      // 旧逻辑：候选不在射程直接落到归队步 ⇒ 近战永远等怪贴脸。追怪步同样走步频预算（多步连走）。
      if (!s.spec.ranged && now >= s.nextMoveAt) {
        const chaseTarget = (player.lastTargetId
          ? monsters.find((m) => m.id === player.lastTargetId && !m.dead && m.hp > 0)
          : null) ?? target;
        if (chaseTarget && withinLeash(chaseTarget)) {
          const td = Math.hypot(chaseTarget.x - s.x, chaseTarget.y - s.y);
          if (td > SUMMON_MELEE_RANGE) {
            const needed = Math.max(Math.abs(Math.round(chaseTarget.x) - s.x), Math.abs(Math.round(chaseTarget.y) - s.y));
            const n = budgetSteps(s, now, needed);
            let moved = false;
            for (let i = 0; i < n; i++) {
              const cx = Math.max(0, stepToward(s.x, chaseTarget.x));
              const cy = Math.max(0, stepToward(s.y, chaseTarget.y));
              if (cx === s.x && cy === s.y) break;
              out.push({ kind: 'move', id: s.id, fromX: s.x, fromY: s.y, x: cx, y: cy });
              s.x = cx; s.y = cy; moved = true;
            }
            if (moved) { s.nextMoveAt = now + SUMMON_MOVE_INTERVAL_MS; continue; }
          }
        }
      }
    }
    if (followD > SUMMON_FOLLOW_DIST) {
      if (now < s.nextMoveAt) continue;
      // 29B 步频：一次 tick 沿方向补预算多步（下限步频由 budgetSteps 按 180ms 折算，上限 5），逐格下发 move 动作。
      const needed = Math.max(Math.abs(Math.round(player.x) - s.x), Math.abs(Math.round(player.y) - s.y));
      const n = budgetSteps(s, now, needed);
      for (let i = 0; i < n; i++) {
        const nx = Math.max(0, stepToward(s.x, player.x));
        const ny = Math.max(0, stepToward(s.y, player.y));
        if (nx === s.x && ny === s.y) break;
        out.push({ kind: 'move', id: s.id, fromX: s.x, fromY: s.y, x: nx, y: ny });
        s.x = nx; s.y = ny;
      }
      if (n > 0) s.nextMoveAt = now + SUMMON_MOVE_INTERVAL_MS;
    }
  }
  return out;
}

/** 朝目标方向（0=上 1=右上 … 7=左上；与怪物 AI/21F 同一公式）。 */
export function summonDir(fromX: number, fromY: number, toX: number, toY: number): number {
  const dx = toX - fromX;
  const dy = toY - fromY;
  if (!dx && !dy) return 0;
  const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return ((Math.round(deg / 45) % 8) + 8) % 8;
}

/** 召唤物出手伤害（表 min~max 掷值；技能系数/主人法强继承无表可依 ⇒ 标 inferred）。 */
export function summonAttackDamage(s: SummonState, roll: number): number {
  const lo = Math.max(1, s.minAtk);
  const hi = Math.max(lo, s.maxAtk);
  const r = Number.isFinite(roll) ? Math.abs(roll) % 1 : 0;
  const base = Math.max(1, Math.round(lo + (hi - lo) * r));
  const mul = 1 + (Number(s.dmgPromote) || 0);
  return mul !== 1 ? Math.max(1, Math.round(base * mul)) : base;
}

/** 26B (TC-001): 含召唤物暴击率（如 25016 小鬼激励）的完整出手判定。 */
export function rollSummonHit(s: SummonState, roll: number, critRoll: number): { hurt: number; crit: boolean; attackResult: number } {
  const base = summonAttackDamage(s, roll);
  const cr = Math.max(0, Math.min(1, Number(s.critRate) || 0));
  const crit = cr > 0 && critRoll < cr;
  const hurt = crit ? Math.max(1, Math.round(base * CRIT_MUL)) : base;
  return { hurt, crit, attackResult: crit ? 2 : 1 };
}
