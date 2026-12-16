/**
 * r381 Batch 19Y：地面陷阱类技能的**周期伤害结算**（首个消费者 = 圣骑士 60004x 圣焰）。
 *
 * 19U 诊断（/workspace/.tmp/19u/report.md §B）坐实的缺口：`trappush.ts` 只是「可见陷阱实体」台账，
 * 施法瞬间只有主目标那一次伤害（隔离服实测 +80ms 一帧 S2C_111，之后 5s 零帧），而 SkillData.desc1
 * 写的是「每秒造成 s1攻击强度+s2 点神圣伤害，持续 3 秒」。
 *
 * 定时器生命周期（19J 教训，r374 Batch 19J）：**不得挂 scene.timers**。
 *   scene.timers 由 `sceneDestroy`（`core/scene.ts:212-223`）统一 clearTimeout —— 玩家登录后 1.9s 换图
 *   就会把旧场景销毁，挂在里面的周期任务会静默消失。本模块因此把实例挂在**模块级注册表**，
 *   由三处显式清理：① 实例自身到期；② 玩家离场/断线（`dotReleaseOwner`）；③ 发起者离线时下一跳自注销。
 *   同时**不创建任何 setInterval**：每跳用 setTimeout 自我续约，玩家离场后下一跳立刻 return 并注销。
 *
 * 帧形（官服无同类周期伤害样本 ⇒ 按我方既有 S2C_111 结算帧形状，字段集合与官方 23001001 周期帧逐字段一致：
 *   id/skillId/actors/selfX/selfY/releaseX/releaseY/targetX/targetY/dir/time/attackType/startSing/
 *   transient/targetId/castingTime/needChong/targetPixesX/targetPixesY）。标 inferred。
 */
import { attackersOf, type MonsterState } from '../../core/scene.ts';
import { combatStatsOf, rollPlayerAttack } from '../shared/combat/combatstat.ts';
import { CELL_PX, dotTickDamage, pxToCell, trapDotInfoOf, type TrapDotInfo } from './trapdot.ts';
import { HATE_MS } from '../../core/combat-consts.ts';

/** 一跳的上下文：由 combat_scene 的 111 处理器注入（本模块不 import index.ts）。 */
export interface DotHost {
  /** 玩家 id 的全部在线连接（同账号多开都要看到血条变化）。 */
  ctxsOfPlayer: (playerId: string) => any[];
  /** 同场景可见连接（S2C_111 扇出用）。 */
  sceneOthers: (ctx: any, x: number, y: number) => any[];
  /** 击杀结算（掉落/经验/任务都在里面，只走一次）。 */
  onMonsterDead: (ctx: any, monsterId: string) => void;
}

export interface DotInstance {
  /** 唯一 id（日志/清理用） */
  id: string;
  ownerId: string;
  mapId: string;
  sceneKey: string;
  info: TrapDotInfo;
  /** 施法点（逻辑格，由 releaseX/Y 像素换算；S2C_31 / sceneOthers 用） */
  x: number;
  y: number;
  /** 施法点（像素，C2S_111 releaseX / |releaseY| 原值；命中判定与 S2C_111 回放帧用，r383 20C） */
  px: number;
  py: number;
  /** 施法方向（S2C_111 的 dir 原样回放） */
  dir: number;
  startedAt: number;
  /** 已经跳了几次（日志用） */
  ticks: number;
  /** 当前这一跳的定时器（到期/清理时 clearTimeout） */
  timer: ReturnType<typeof setTimeout> | null;
  /** 已注销（避免重复清理） */
  done: boolean;
}

const live = new Map<string, DotInstance>();
let host: DotHost | null = null;
let seq = 0;

export function dotBindHost(h: DotHost): void {
  host = h;
}

export function dotCount(): number {
  return live.size;
}

/** 只给单测/探针用：清空注册表并停掉所有定时器。 */
export function dotResetForTest(): void {
  for (const inst of live.values()) {
    if (inst.timer) clearTimeout(inst.timer);
    inst.timer = null;
    inst.done = true;
  }
  live.clear();
  seq = 0;
}

function retire(inst: DotInstance): void {
  inst.done = true;
  if (inst.timer) { clearTimeout(inst.timer); inst.timer = null; }
  live.delete(inst.id);
}

/**
 * 玩家离场 / 断线 / 换图时调用：注销该玩家（可限定场景）的全部周期实例。
 * 返回清掉的条数（日志用）。
 */
export function dotReleaseOwner(playerId: unknown, sceneKey?: unknown): number {
  const pid = String(playerId ?? '');
  const sk = sceneKey === undefined ? null : String(sceneKey ?? '');
  if (!pid) return 0;
  let n = 0;
  for (const inst of [...live.values()]) {
    if (inst.ownerId !== pid) continue;
    if (sk !== null && inst.sceneKey !== sk) continue;
    retire(inst);
    n += 1;
  }
  return n;
}

/**
 * 施法时登记一片地面周期伤害。不是该类技能（trapDotInfoOf 返回 null）时返回 null。
 * 同一 (owner, map) 只保留一片（SkillData.desc1：「同一时间只能保留一片圣焰」）。
 */
/**
 * 本批**只启用圣焰 60004x**（派发口径：其余同类技能只列清单写报告，不在本批改行为）。
 *
 * 全表普查（SkillData × TrapData，可玩职业 vocation 1..10 且 desc1 含「每秒/每N秒」）只有 5 个：
 *   60004 圣焰（圣骑士，本批已修）  70004 雷鸣图腾（萨满，每秒×4s）
 *   70008 闪电图腾（萨满，每2s×12s） 90004 龙卷风（德鲁伊，每2s×6s）  90020 月神之怒（德鲁伊，每秒×4s）
 * 它们同样缺周期伤害，但**本批不改**：70008 有 trapSkill/随机目标分支、90004/90020 需要形态判定，
 * 都属于「改一处帧序就要重跑回放锚点」的活，留到后续批次（清单见 19Y 报告）。
 */
const DOT_ENABLED = /^60004\d{3}$/;

export function dotAdd(
  ownerId: unknown,
  mapId: unknown,
  sceneKey: unknown,
  skillId: unknown,
  x: unknown,
  y: unknown,
  dir: unknown,
  now = Date.now(),
  extraDurationMs = 0,
): DotInstance | null {
  const rid = String(skillId ?? '').trim();
  if (!DOT_ENABLED.test(rid)) return null;
  const baseInfo = trapDotInfoOf(rid);
  if (!baseInfo) return null;
  const extra = Number(extraDurationMs) || 0;
  const info = extra > 0 ? { ...baseInfo, durationMs: baseInfo.durationMs + extra } : baseInfo;
  const oid = String(ownerId ?? '');
  const mid = String(mapId ?? '');
  if (!oid || !mid) return null;
  // 「同一时间只能保留一片」：同 owner 同图的旧实例先注销
  for (const old of [...live.values()]) {
    if (old.ownerId === oid && old.mapId === mid) retire(old);
  }
  const inst: DotInstance = {
    id: 'dot' + (++seq) + '-' + mid,
    ownerId: oid,
    mapId: mid,
    sceneKey: String(sceneKey ?? ''),
    info,
    // r383 20C：入参 x/y = C2S_111 releaseX/releaseY 的**像素**原值（Y 取绝对值：客户端发 -node.y）。
    px: Math.abs(Number(x) || 0),
    py: Math.abs(Number(y) || 0),
    x: pxToCell(x, y).x,
    y: pxToCell(x, y).y,
    dir: Math.trunc(Number(dir) || 0),
    startedAt: now,
    ticks: 0,
    timer: null,
    done: false,
  };
  live.set(inst.id, inst);
  // 第一跳与施法瞬间的直伤拉开一个间隔（desc1 口径「每秒」）
  schedule(inst, info.intervalMs);
  return inst;
}

function schedule(inst: DotInstance, delayMs: number): void {
  if (inst.done) return;
  inst.timer = setTimeout(() => {
    inst.timer = null;
    try { tick(inst); } catch { /* 单跳异常不得打断后续跳（也不能让进程挂掉） */ }
  }, Math.max(50, Math.round(delayMs)));
  // 不阻止进程退出（隔离服探针跑完就退，别被 3s 的地面伤害吊住）
  (inst.timer as unknown as { unref?: () => void }).unref?.();
}

/** 一跳：找发起者的在线连接 → 按半径取活怪 → 逐个扣血 → 推 S2C_111。 */
function tick(inst: DotInstance): void {
  if (inst.done) return;
  const h = host;
  if (!h) { retire(inst); return; }
  const now = Date.now();
  const elapsed = now - inst.startedAt;
  // 到期：本次跳完就注销（跳数 = durationMs / intervalMs）
  const finished = elapsed >= inst.info.durationMs;
  // 发起者必须还在线且仍在同一张图（否则直接注销 —— 玩家离场清理）
  const owners = h.ctxsOfPlayer(inst.ownerId).filter((c) => c && c.player);
  const caster = owners.find((c) => String(c.player.mapId ?? '') === inst.mapId && String(c.scene?.key ?? '') === inst.sceneKey)
    ?? owners.find((c) => String(c.player.mapId ?? '') === inst.mapId);
  if (!caster) {
    retire(inst);
    return;
  }
  const monsters: Map<string, MonsterState> = caster.monsters;
  const inRange: MonsterState[] = [];
  // r383 20C：全部在**像素**口径比较（client getAroundThings：thing.node.position 到释放点 dist² <= (10*参数)²）。
  //   怪物 m.x/m.y 是逻辑格，格心像素 = (m.x+0.5)*60（client logicPos2PixesPos）；释放点 = inst.px/py（像素，非格）。
  const mpx = (m: MonsterState) => (m.x + 0.5) * CELL_PX;
  const mpy = (m: MonsterState) => (m.y + 0.5) * CELL_PX;
  for (const m of monsters.values()) {
    if (m.dead) continue;
    const d = Math.hypot(mpx(m) - inst.px, mpy(m) - inst.py);
    if (d <= inst.info.radiusPx) inRange.push(m);
  }
  // 官方 AoE 取「最近的 N 个」（client SkillControl.getRangeTarget 的 1 = 按曼哈顿距离升序）
  inRange.sort((a, b) => Math.abs(mpx(a) - inst.px) + Math.abs(mpy(a) - inst.py) - (Math.abs(mpx(b) - inst.px) + Math.abs(mpy(b) - inst.py)));
  const picked = inRange.slice(0, inst.info.maxTargets);
  inst.ticks += 1;
  if (picked.length) {
    const cs = combatStatsOf(caster.player);
    const atk = rollPlayerAttack(cs);
    const hurt = dotTickDamage(atk, inst.info.pct, inst.info.flat);
    const actors: Array<Record<string, unknown>> = [];
    const deaths: string[] = [];
    for (const m of picked) {
      m.hp = Math.max(0, m.hp - hurt);
      m.hateUntil = now + HATE_MS;
      m.provokedUntil = now;
      m.hateTargetId = inst.ownerId;
      attackersOf(m).add(inst.ownerId);
      const death = m.hp === 0 ? 1 : 0;
      if (death) { m.dead = true; deaths.push(m.id); }
      actors.push({
        id: m.id,
        death,
        attackResult: 1,
        curHp: m.hp,
        hurt,
        hatredName: '',
        status: 1,
        monsterExp: 0,
      });
    }
    // batch58：周期帧必须带 source=2（官服周期/追加伤害口径），不能是 source=0。
    //   客户端 client-hot-486/SkillNetworkManager.ts:1@4219：source=0 走 handleSkillSource；
    //   60004 圣焰 skillType=1(SHUNFUA)/startSing=-1(Normal) 会刷新 SkillManager.lastClickSkill
    //   (@6228) 并置 player.IsSkillIng=true (@7331)；ThingUser.ts:1@2232 要 1020ms 才复位，
    //   SkillControl.ts:1@9821 / PlayerControl.ts:1@11752 在 IsSkillIng 期间拒绝非默认技能与选目标。
    //   旧帧每 1s 一跳恰好续上窗口 ⇒ 3 秒 DoT 全程站桩（用户实测 2026-12-16）。
    //   官服抓包（f1012/f1002/s1/1948/1902）周期/追加伤害帧一律 source=2、startSing=-1、attackType=0；
    //   source=2 走 handleBuffSource + handleCombatResult（@4349/@7492），不碰 IsSkillIng/lastClickSkill，
    //   伤害飘字与血条仍正常；source=3 会在 handleCombatResult 每跳重播技能特效，故不选。
    //   官服无玩家 60004 样本 ⇒ 帧形按官方 source=2 周期帧口径（inferred）；skillId 60004001 在表内已知。
    const body: Record<string, unknown> = {
      id: inst.ownerId,
      skillId: inst.info.realId,
      actors,
      // 帧里的坐标与 C2S_111 同口径 = 像素（Y 为正；客户端读取时再取负），不是逻辑格
      selfX: inst.px,
      selfY: inst.py,
      releaseX: inst.px,
      releaseY: inst.py,
      targetX: inst.px,
      targetY: inst.py,
      dir: inst.dir,
      time: now,
      source: 2,
      attackType: 0,
      startSing: -1,
      // 官服 source=2 周期帧只写到 field14（attackType/startSing），不写 transient/targetId/
      // castingTime/needChong/targetPixesX/Y（proto3 显式 0 也会落 wire，少写才同形）。
    };
    // 发起者的全部在线连接 + 同场景旁观者各收一帧（客户端靠 actors[].hurt/curHp 飘字与刷血条）
    const seen = new Set<number>();
    for (const c of h.ctxsOfPlayer(inst.ownerId)) {
      if (seen.has(c.connId)) continue;
      seen.add(c.connId);
      c.send(111, body, 0, 0);
    }
    for (const q of h.sceneOthers(caster, inst.x, inst.y)) {
      if (seen.has(q.connId)) continue;
      seen.add(q.connId);
      q.send(111, body, 0, 0);
    }
    for (const id of deaths) {
      try { h.onMonsterDead(caster, id); } catch { /* 单只怪的结算失败不影响其它 */ }
    }
    caster.log('DOT ' + inst.info.realId + ' tick=' + inst.ticks + ' hit=' + picked.length + ' hurt=' + hurt + ' death=' + deaths.length);
  } else {
    caster.log('DOT ' + inst.info.realId + ' tick=' + inst.ticks + ' hit=0 (no target in ' + inst.info.radiusPx + 'px=' + inst.info.radiusCells + 'c of ' + inst.px + ',' + inst.py + ')');
  }
  if (finished) { retire(inst); return; }
  schedule(inst, inst.info.intervalMs);
}

/** 只给探针/单测用：手工推进一跳（不等定时器）。 */
export function dotTickForTest(instId: string): void {
  const inst = live.get(instId);
  if (!inst) return;
  if (inst.timer) { clearTimeout(inst.timer); inst.timer = null; }
  tick(inst);
}
