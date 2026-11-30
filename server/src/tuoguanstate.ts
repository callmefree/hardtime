/**
 * r315：`S2C_404` 托管三态状态机 + 结算持久化 —— **纯逻辑层**（不 import index.ts / 不碰 ws / 不写盘）。
 *
 * ## 为什么需要这一层
 * r314 的托管状态只活在连接内存里（`ctx.tuoGuanOn / tuoGuanAt / tuoGuanStats`）：
 * 断线重登就丢，于是 `404` 永远回 `status=0`，官服的 `status=2`（已结束待结算）从来不可达。
 * 本层把状态落到 `p.tuoguan.run`，并统一三处载荷（`404` 的 status/items/logs/logtj/leftTime、
 * `406/407` 的统计块）的唯一算法来源。
 *
 * ## 官服实证（2026-11-23/24 四样本帧级解码，详见 docs/r315-plan.md §二）
 * - `status=1`（托管中）：`startTime` 毫秒串、`leftTime` = 上限剩余毫秒串、`mapId` 当前图、
 *   `items` 按 tempId 聚合（0→18 行随击杀增长）、`logs` 快照上限 **100** 条、`logtj` 累计。
 * - `status=2`（已结束待结算）：`leftTime` / `mapId` / `guajiSet.mapId` **全部省略**，
 *   `beforeMap` 保留，`items/logs/logtj` 冻结；**跨 53 分钟重复查询仍是 2**（不会自行消解）。
 * - 上限：`startMs + robotBossFreeTime(2h)` 到点时服务端**主动推** `S2C_402{it:1}`，
 *   随后客户端 `C2S_404` 拿到 `status=2`。
 * - `logtj.rate` 单位是**每分钟**（`值 / 已挂分钟数`，取证见 plan §2.6②），不是每小时 —— 旧实现差 60×。
 *
 * ## 拍板口径（2026-12-01）
 * - `loot` 只是**展示台账**：不写 bag7、不发 `S2C_10`、`C2S_409` 不改状态。
 * - `2 → 0` 本轮**没有入口**：`2` 只能被 `C2S_402{it:0}` 开新 run **覆盖**成 1，且新 run 全量清零。
 * - 离线到期：`state=1` 时下线、重登已过 `startMs+capMs` ⇒ 结算 `endMs = startMs + capMs`（不是 now）。
 *
 * ## 存档形态（`PlayerRecord.tuoguan.run`，全 optional，老档缺省 = state 0）
 * 不写迁移脚本、不动 `WorldFile.version`：读侧归一化（`gjRunOf`）负责清洗脏档，
 * 老档缺 `run` 时 `404` 行为与 r314 逐字节一致。
 */

import { teConstantNum } from './tuoguanex.ts';

/** `logs` 环形缓冲上限：官服 `404.logs` 快照恒 ≤100（1902/s1 中段与结算都是 100 条）。 */
export const GJ_LOG_MAX = 100;
/** `loot` 聚合键上限：官服 `items` 18~19 行，留 3× 余量。 */
export const GJ_LOOT_MAX = 60;
/** 单条日志文本上限（`TuoGuanNoticeData` 文案 + `@` 分段实测 50B 内，留 2× 余量）。 */
export const GJ_LOG_TEXT_MAX = 120;
/** `TuoGuanNoticeData` 的可用 type 区间（客户端 `getData(...).des` 直接取，越界 TypeError）。 */
export const GJ_NOTICE_MIN = 1;
export const GJ_NOTICE_MAX = 25;
/**
 * 统计速率的分母下限（毫秒）：官服首刀发生在 `startTime` 后约 0.12s，
 * 仍按真实微小时长算（`7 / 0.002min = 3500`）。这里取 100ms 既保留该口径又不制造除零。
 */
export const GJ_MIN_ELAPSED_MS = 100;

export type GjState = 0 | 1 | 2;

export interface GjLog {
  /** `TuoGuanNoticeData.id`（1..25） */
  type: number;
  /** 406 的 `log` 原文：`HH:MM:SS@arg1@arg2…` */
  log: string;
}

export interface GjStats {
  money: number;
  exp: number;
  monsterNum: number;
  bossNum: number;
}

export interface GjBeforeMap {
  mapId: string;
  x: number;
  y: number;
}

export interface GjRun {
  state: GjState;
  /** 本次托管开始毫秒（= 404.startTime 的来源）；state=0 时为 0 */
  startMs: number;
  /** state=2 时写：结束毫秒（手动停止 = now；上限/离线到期 = startMs+capMs） */
  endMs?: number;
  /** 开托管所在图（state=1 时 = 404.mapId / guajiSet.mapId）；state=2 时置空（官服省略） */
  mapId?: string;
  /** = 404.beforeMap（托管前所在地） */
  beforeMap?: GjBeforeMap;
  /** 本次上限毫秒（robotBossFreeTime + 特权 + 加时）* 3600000 */
  capMs?: number;
  /** 累计收益（= 407 末值；state=2 时冻结） */
  stats?: GjStats;
  /** tempId -> count 聚合（= 404.items 来源，仅台账） */
  loot?: Record<string, number>;
  /** 最近战报环形缓冲（≤100，与 406 下发内容同源） */
  logs?: GjLog[];
}

/** 三态零值（不共享引用，调用方可以随便改）。 */
export function gjEmptyRun(): GjRun {
  return { state: 0, startMs: 0, stats: gjZeroStats(), loot: {}, logs: [] };
}

export function gjZeroStats(): GjStats {
  return { money: 0, exp: 0, monsterNum: 0, bossNum: 0 };
}

/** 非负整数（收益/次数一律 floor，避免浮点脏值写进存档）。 */
function int0(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function finiteMs(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * 本次托管的默认上限毫秒。
 * 官服 `leftTime` 起始 `7199967`（≈2h）、`ConstantData.robotBossFreeTime=2`（**小时**）
 * ⇒ `2 * 3600000 = 7,200,000ms`。特权加时长（`addTgTime`）与加时间任务（`tgTaskAddTime`）
 * 在客户端按**分钟**累加，由调用方折进 `capMs` 传入；`GUAJI_CAP_MS` 是单测/E2E 的秒级覆盖开关
 * （生产不设；即便误设也夹到 ≥1s，不会把托管变成瞬时）。
 */
export function gjCapDefaultMs(overrideRaw: unknown = process.env.GUAJI_CAP_MS): number {
  const override = finiteMs(overrideRaw);
  if (override > 0) return Math.max(1000, override);
  const hours = Math.max(1, teConstantNum('robotBossFreeTime', 2));
  return Math.max(60000, hours * 3600000);
}

/* ==================== 读：归一化 ==================== */

/**
 * 读 `p.tuoguan.run` 并归一化（纯读，不改玩家对象）。
 *
 * 归一化规则（对应 plan §4.2，专治老档/脏档，绝不抛）：
 *  - 无 `run` / 非对象 ⇒ state 0；
 *  - `state` 不在 {0,1,2} ⇒ 0；`state=1` 但 `startMs` 非法 ⇒ 0（防把面板永久锁在「托管中」）；
 *  - `startMs` 比 now 还晚 60s 以上 ⇒ 视为时钟脏档 ⇒ 0；
 *  - `logs` 丢非对象/`type∉[1,25]`/`log` 非字符串，单条截断 120 字符，保留最后 100 条；
 *  - `loot` 丢空 tempId / `count<=0`，最多 60 键（多的按插入序截断）。
 */
export function gjRunOf(p: any, now: number = Date.now()): GjRun {
  const raw = p && typeof p === 'object' ? (p.tuoguan && p.tuoguan.run) : null;
  if (!raw || typeof raw !== 'object') return gjEmptyRun();
  const stateRaw = Number((raw as any).state);
  let state: GjState = stateRaw === 1 ? 1 : stateRaw === 2 ? 2 : 0;
  const startMs = finiteMs((raw as any).startMs);
  if (state === 1 && (!startMs || startMs > now + 60000)) state = 0;
  if (state === 2 && !startMs) state = 0;
  if (state === 0) return gjEmptyRun();
  const endMs = finiteMs((raw as any).endMs);
  const capMs = finiteMs((raw as any).capMs);
  const bm = (raw as any).beforeMap;
  const beforeMap: GjBeforeMap | undefined = bm && typeof bm === 'object' && String((bm as any).mapId ?? '')
    ? {
        mapId: String((bm as any).mapId),
        x: Number((bm as any).x) || 0,
        y: Number((bm as any).y) || 0,
      }
    : undefined;
  return {
    state,
    startMs,
    ...(endMs ? { endMs } : {}),
    mapId: typeof (raw as any).mapId === 'string' ? (raw as any).mapId : '',
    ...(beforeMap ? { beforeMap } : {}),
    ...(capMs ? { capMs } : {}),
    stats: gjNormalizeStats((raw as any).stats),
    loot: gjNormalizeLoot((raw as any).loot),
    logs: gjNormalizeLogs((raw as any).logs),
  };
}

export function gjState(p: any, now: number = Date.now()): GjState {
  return gjRunOf(p, now).state;
}

function gjNormalizeStats(raw: any): GjStats {
  if (!raw || typeof raw !== 'object') return gjZeroStats();
  return {
    money: int0(raw.money),
    exp: int0(raw.exp),
    monsterNum: int0(raw.monsterNum),
    bossNum: int0(raw.bossNum),
  };
}

function gjNormalizeLoot(raw: any): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  let n = 0;
  for (const [k, v] of Object.entries(raw)) {
    const tempId = String(k ?? '').trim();
    const count = int0(v);
    if (!tempId || count <= 0) continue;
    if (n >= GJ_LOOT_MAX) break;
    out[tempId] = count;
    n++;
  }
  return out;
}

function gjNormalizeLogs(raw: any): GjLog[] {
  if (!Array.isArray(raw)) return [];
  const out: GjLog[] = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object') continue;
    const type = Number((it as any).type);
    const log = (it as any).log;
    if (!Number.isInteger(type) || type < GJ_NOTICE_MIN || type > GJ_NOTICE_MAX) continue;
    if (typeof log !== 'string' || !log) continue;
    out.push({ type, log: log.length > GJ_LOG_TEXT_MAX ? log.slice(0, GJ_LOG_TEXT_MAX) : log });
  }
  return out.length > GJ_LOG_MAX ? out.slice(out.length - GJ_LOG_MAX) : out;
}

/* ==================== 转移 ==================== */

/**
 * `0 → 1`：`C2S_402{it:0}` 开托管。
 *
 * **全量清零重开**（拍板口径，对应官服 1902 stop→start：`items=[]`、`logs=[]`、`logtj` 全 0）：
 * 上一轮 `loot` **不并入**新 run —— 本轮 `loot` 只是展示台账，不是待领物品池。
 * 直接覆盖 `p.tuoguan.run`（保留 `claimed/addMs/kills` 等旧字段）。
 */
export function gjStart(
  p: any,
  o: { now: number; mapId?: string; x?: number; y?: number; capMs?: number },
): GjRun {
  const now = finiteMs(o.now) || Date.now();
  const mapId = String(o.mapId ?? '');
  const run: GjRun = {
    state: 1,
    startMs: now,
    mapId,
    beforeMap: { mapId, x: Number(o.x) || 0, y: Number(o.y) || 0 },
    capMs: finiteMs(o.capMs) || gjCapDefaultMs(undefined),
    stats: gjZeroStats(),
    loot: {},
    logs: [],
  };
  if (p && typeof p === 'object') (p.tuoguan ??= {}).run = run;
  return run;
}

/**
 * `1 → 2` 结算（幂等：非 1 态原样返回）。
 *
 * `endMs`：正常停止取 now；**超过上限**（定时器迟到 / 离线到期）夹到 `startMs+capMs`，
 * 保证 `leftTime` 永不为负、结算窗口不会超过官方 2h 预算。
 * `mapId` 置空：官服 `status=2` 帧确实省略了 `404.mapId` 与 `guajiSet.mapId`。
 */
export function gjSettle(p: any, o: { now: number; capMs?: number }): GjRun {
  const now = finiteMs(o.now) || Date.now();
  const run = gjRunOf(p, now);
  if (run.state !== 1) return run;
  const cap = finiteMs(o.capMs) || finiteMs(run.capMs) || gjCapDefaultMs(undefined);
  const endMs = Math.min(now, run.startMs + cap);
  const settled: GjRun = {
    ...run,
    state: 2,
    endMs,
    mapId: '',
    capMs: cap,
    stats: { ...(run.stats ?? gjZeroStats()) },
    loot: { ...(run.loot ?? {}) },
    logs: [...(run.logs ?? [])],
  };
  if (p && typeof p === 'object') (p.tuoguan ??= {}).run = settled;
  return settled;
}

/**
 * 离线到期：`state=1` 时下线、重登已过 `startMs+capMs` ⇒ 自动结算，`endMs = startMs + capMs`。
 * 返回 `settled=true` 时调用方应落盘（并**不要**补推 `S2C_402{it:1}`：那次交付由 404 推送完成）。
 */
export function gjSettleExpired(
  p: any,
  o: { now: number; capMs?: number },
): { run: GjRun; settled: boolean } {
  const now = finiteMs(o.now) || Date.now();
  const run = gjRunOf(p, now);
  if (run.state !== 1) return { run, settled: false };
  const cap = finiteMs(o.capMs) || finiteMs(run.capMs) || gjCapDefaultMs(undefined);
  if (now < run.startMs + cap) return { run, settled: false };
  const settled = gjSettle(p, { now: run.startMs + cap, capMs: cap });
  return { run: settled, settled: true };
}

export interface GjKillInput {
  now: number;
  /** 406 的 type（官服运行期实测只有 15） */
  type: number;
  /** 与 406 下发的 `log` 原文**完全一致**（`HH:MM:SS@arg1@arg2…`） */
  log: string;
  /** 本次击杀获得的绑定金币 */
  money: number;
  /** 本次击杀获得的经验 */
  exp: number;
  /** 本次击杀掉落（已按 tempId 聚合过也行，本函数会再聚合） */
  items?: Array<{ tempId: string; count: number }>;
}

/**
 * 托管运行中的单次击杀记账：累计 `stats` + 追加 `logs`（环形 100）+ 聚合 `loot`（≤60 键）。
 * 只认 `state=1`：`0`（没托管）与 `2`（已结算）一律返回 null，杜绝结算后继续记账。
 */
export function gjNoteKill(
  p: any,
  o: GjKillInput,
): { run: GjRun; droppedLoot: number } | null {
  const now = finiteMs(o.now) || Date.now();
  const run = gjRunOf(p, now);
  if (run.state !== 1) return null;
  const stats = run.stats ?? gjZeroStats();
  stats.money += int0(o.money);
  stats.exp += int0(o.exp);
  stats.monsterNum += 1;
  const logs = run.logs ?? [];
  const type = Number(o.type);
  if (Number.isInteger(type) && type >= GJ_NOTICE_MIN && type <= GJ_NOTICE_MAX && typeof o.log === 'string' && o.log) {
    logs.push({ type, log: o.log.length > GJ_LOG_TEXT_MAX ? o.log.slice(0, GJ_LOG_TEXT_MAX) : o.log });
    if (logs.length > GJ_LOG_MAX) logs.splice(0, logs.length - GJ_LOG_MAX);
  }
  const loot = run.loot ?? {};
  let droppedLoot = 0;
  for (const it of o.items ?? []) {
    const tempId = String(it?.tempId ?? '').trim();
    const count = int0(it?.count);
    if (!tempId || count <= 0) continue;
    if (Object.prototype.hasOwnProperty.call(loot, tempId)) {
      loot[tempId] += count;
      continue;
    }
    if (Object.keys(loot).length >= GJ_LOOT_MAX) {
      droppedLoot++;
      continue;
    }
    loot[tempId] = count;
  }
  const next: GjRun = { ...run, stats, loot, logs };
  if (p && typeof p === 'object') (p.tuoguan ??= {}).run = next;
  return { run: next, droppedLoot };
}

/* ==================== 组装：404 / 407 载荷 ==================== */

/** `capMs` 生效值（run 自带优先，其次默认；永远 ≥1s）。 */
export function gjCapMsOf(run: GjRun): number {
  return finiteMs(run.capMs) || gjCapDefaultMs(undefined);
}

/** 上限剩余毫秒（`status=1` 才有意义；其余恒 0，绝不返回负数）。 */
export function gjLeftMs(run: GjRun, now: number): number {
  if (run.state !== 1) return 0;
  const cap = gjCapMsOf(run);
  return Math.max(0, run.startMs + cap - (finiteMs(now) || Date.now()));
}

/**
 * `logtj`（GuJiStatistics）：累计值 + **每分钟**速率。
 *
 * 官服取证（plan §2.6②）：`rate = 累计值 / 已挂分钟数`，用 `floor` 与官方逐点一致
 * （`5440/120.1min=45.3→45`、`4637/44.7=103.7? → 44` 这类点只与 floor 相符）。
 * `expString/expRateString` 必须是可 `Number()` 的字符串（客户端 `formatNum2` 直接转万/亿）。
 */
export function gjStatsBody(run: GjRun, now: number): {
  money: number;
  moneyRate: number;
  exp: number;
  expRate: number;
  monsterNum: number;
  bossNum: number;
  expString: string;
  expRateString: string;
} {
  const st = run.stats ?? gjZeroStats();
  const endRef = run.state === 2 ? finiteMs(run.endMs) || run.startMs : finiteMs(now) || Date.now();
  const elapsedMs = Math.max(GJ_MIN_ELAPSED_MS, endRef - run.startMs);
  const perMin = (v: number): number => Math.floor((int0(v) / elapsedMs) * 60000);
  return {
    money: st.money,
    moneyRate: perMin(st.money),
    exp: st.exp,
    expRate: perMin(st.exp),
    monsterNum: st.monsterNum,
    bossNum: st.bossNum,
    expString: String(st.exp),
    expRateString: String(perMin(st.exp)),
  };
}

/** `404.items`：`loot` 聚合行（只台账、客户端不读；顺序 = JS 对象键序，整数样式键在前）。 */
export function gjLootRows(run: GjRun): Array<{ tempId: string; count: number }> {
  const loot = run.loot ?? {};
  const rows: Array<{ tempId: string; count: number }> = [];
  for (const [tempId, count] of Object.entries(loot)) {
    const n = int0(count);
    if (!tempId || n <= 0) continue;
    rows.push({ tempId, count: n });
  }
  return rows;
}

/**
 * `S2C_404`（GuaJiInfoResp）中**由状态机拥有**的字段。
 *
 * `state=0` 返回 `null` ⇒ 调用方保留 r314 的老行为（`teGuaJiInfoResp` 的默认值），
 * 这样「老档 / 从未托管」的 404 载荷与 r314 逐字节一致，既有探针不受影响。
 *
 * `state=1`：`mapId` 当前图、`leftTime` 剩余毫秒串、`items/logs/logtj` 真值。
 * `state=2`：`mapId=''`、`leftTime=''`（官服两字段都省略），`beforeMap` 保留，其余冻结。
 */
export function gjInfoFields(
  run: GjRun,
  o: { now: number },
): null | {
  status: number;
  items: Array<{ tempId: string; count: number }>;
  logs: GjLog[];
  startTime: string;
  logtj: ReturnType<typeof gjStatsBody>;
  mapId: string;
  leftTime: string;
  beforeMap?: GjBeforeMap;
} {
  if (run.state === 0) return null;
  const now = finiteMs(o.now) || Date.now();
  return {
    status: run.state,
    items: gjLootRows(run),
    logs: (run.logs ?? []).slice(-GJ_LOG_MAX),
    startTime: String(run.startMs),
    logtj: gjStatsBody(run, now),
    mapId: run.state === 1 ? String(run.mapId ?? '') : '',
    leftTime: run.state === 1 ? String(gjLeftMs(run, now)) : '',
    ...(run.beforeMap ? { beforeMap: run.beforeMap } : {}),
  };
}

/** `status=2` 时 `guajiSet.mapId` 也要清空（官服该帧确实省略），`p.tuoGuanSet` 本体不动。 */
export function gjBlankSetMapId(run: GjRun): boolean {
  return run.state === 2;
}
