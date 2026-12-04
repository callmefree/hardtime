/**
 * 第 209 轮：回归活动（HuiGui）任务真模型 —— 1351 全量面板 + 1332/1333 签到 + 1335 领取。
 *
 * 真实数据源：
 *   - HuiGuiActRWData.txt：162 行 = 6 个回归阶段 × 27 条（type1 签到 7 / type2 副本 10 / type3 活跃度或指定图 10）。
 *     条件族只有 4 种：F_HgSign / F_CopyMapSuccType / F_CopyMapSucc / F_HydCount。
 *   - HuiGuiActQDData.txt：7 天签到奖励。
 *   - FubenConfig.mainType：2 = 英雄副本，4 = 大秘境（通关台账按 mainType 累加）。
 *   - springdaily.hyStateOf().day：当日日常活跃度，用高水位把增量累进 hyd（与 zqtHydTick 同口径）。
 *
 * 推断边界（文档同步标注）：
 *   - 回归阶段 serProgress（1..6）按玩家首次进入活动起的自然日推进，1 天 1 阶段，clamp 1..6；
 *     仓库没有「回归玩家标记/阶段推进」的原始台账，这是唯一可自洽的规则。
 *   - 签到第 N 天同样按首次进入起算的自然日解锁（1..7）。
 */
import { readFileSync } from 'node:fs';
import { hyStateOf } from './modules/shared/springdaily.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

function intOf(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function strOf(v: unknown): string {
  return String(v ?? '').trim();
}

/** UTC+8 日键，与 hytask / 战前签到等活动的日切口径一致。 */
export function hgDayKey(now: number): string {
  const d = new Date(now + 8 * 3600000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

/** 活动窗口（毫秒）。窗口已过期时 returnactivity.windowMs 会顺延，保证面板可开。 */
export function hgWindow(now: number): { startMs: number; endMs: number } {
  // 与 returnactivity.ts 共用同一份 HuiGuiActCLData 口径，避免两处起止时间不一致。
  // 这里独立读表，避免循环 import（returnactivity 不属于 hgact 的依赖方向）。
  const rows = readTable('HuiGuiActCLData');
  const get = (key: string) => strOf(rows.find((r) => r.key === key)?.value);
  const startSec = intOf(get('huiguiStartDate'), 0);
  const endSec = intOf(get('huiguiEndDate'), 0);
  let startMs = startSec > 0 ? startSec * 1000 : now - 7 * 86400000;
  let endMs = endSec > 0 ? endSec * 1000 : now + 7 * 86400000;
  if (endMs <= now) endMs = now + 7 * 86400000;
  if (startMs > now) startMs = now - 86400000;
  return { startMs, endMs: Math.max(endMs, startMs + 86400000) };
}

export interface HgActState {
  /** 第 228 轮：Regression 兑换（1341）购买台账 —— key=HuiGuiActDHData.id，值=已购份数。 */
  dh?: Record<string, number>;
  /** 首次进入回归活动的时间（毫秒）；阶段与签到日都从这里起算。 */
  startAt?: number;
  /** 签到档 id -> 1 已领（可看广告翻倍） / 2 已翻倍。 */
  sign?: Record<string, number>;
  /** 任务 id -> 1 已领取。 */
  claim?: Record<string, number>;
  /** FubenConfig.mainType -> 通关次数（英雄 2 / 大秘境 4）。 */
  mtype?: Record<string, number>;
  /** 指定地图 id -> 通关次数（F_CopyMapSucc）。 */
  maps?: Record<string, number>;
  /** 活动期累计日常活跃度（高水位增量）。 */
  hyd?: number;
  /** 当日活跃度高水位与日键。 */
  hydHigh?: number;
  hydDay?: string;
}

/** 取/建玩家回归台账；首次调用写入 startAt。 */
export function hgEnsure(p: any, now: number): HgActState {
  if (!p) return {};
  const st: HgActState = p.hgAct ?? (p.hgAct = {});
  if (!st.startAt || !Number.isFinite(st.startAt)) st.startAt = now;
  st.sign = st.sign ?? {};
  st.claim = st.claim ?? {};
  st.mtype = st.mtype ?? {};
  st.maps = st.maps ?? {};
  st.hyd = intOf(st.hyd, 0);
  return st;
}

/** UTC+8 自然日序号（用于按日推进阶段/签到，而不是按 24h 滚动）。 */
function hgDayNo(now: number): number {
  return Math.floor((now + 8 * 3600000) / 86400000);
}

/** 回归阶段 1..6：首次进入起每个 UTC+8 自然日推进一格。 */
export function hgStage(p: any, now: number): number {
  const st = hgEnsure(p, now);
  const days = hgDayNo(now) - hgDayNo(intOf(st.startAt, now)) + 1;
  return Math.max(1, Math.min(6, days));
}

/** 签到可解锁到第几天（1..7），同样按 UTC+8 自然日。 */
export function hgLoginDay(p: any, now: number): number {
  const st = hgEnsure(p, now);
  const days = hgDayNo(now) - hgDayNo(intOf(st.startAt, now)) + 1;
  return Math.max(1, Math.min(7, days));
}

export function hgSignRows(): Row[] {
  return readTable('HuiGuiActQDData').filter((r) => strOf(r.id).length > 0);
}

function signRowOf(id: string): Row | null {
  return hgSignRows().find((r) => strOf(r.id) === id) ?? null;
}

function signedCount(st: HgActState): number {
  let n = 0;
  for (const v of Object.values(st.sign ?? {})) if (intOf(v, 0) >= 1) n++;
  return n;
}

/** 单档签到状态：0 未解锁 / 2 可领 / 6 已领可翻倍 / 3 已领完。 */
export function hgSignState(p: any, id: string, now: number): number {
  const st = hgEnsure(p, now);
  const row = signRowOf(id);
  if (!row) return 0;
  if (intOf(row.day, 0) > hgLoginDay(p, now)) return 0;
  const v = intOf((st.sign ?? {})[id], 0);
  if (v >= 2) return 3;
  if (v === 1) return 6;
  return 2;
}

/** 1332 QDInfo：真实 7 天签到状态。 */
export function hgSignPanel(p: any, now: number) {
  const rows = hgSignRows();
  const awards = rows.map((r) => ({ qdIndex: intOf(r.day, 1), state: hgSignState(p, strOf(r.id), now) }));
  return {
    loginDays: hgLoginDay(p, now),
    difday: 0,
    awards,
    // 累计签到奖励（HuiGuiActSeverJDData）在本仓库没有对应的领取协议与台账，
    // 这里给空数组：客户端 getStatus1 对缺失 id 返回 1（不可领），不会伪造「已领」。
    leiJiAwards: [],
    hdEndTime: String(hgWindow(now).endMs),
  };
}

export interface HgSignResult {
  ok: boolean;
  reason?: string;
  id?: string;
  item?: string;
  state?: number;
}

/**
 * 领取签到档。mode：0 普通领取（-> 可看广告翻倍）/ 1|2 广告翻倍（-> 已领完）。
 * 两种模式各发一次配置奖励，合计 2 倍；重复请求按状态拒绝。
 */
export function hgSign(p: any, idRaw: unknown, modeRaw: unknown, now: number): HgSignResult {
  const id = strOf(idRaw);
  const mode = intOf(modeRaw, 0);
  const row = signRowOf(id);
  if (!row) return { ok: false, reason: 'unknown-id' };
  const st = hgEnsure(p, now);
  if (intOf(row.day, 0) > hgLoginDay(p, now)) return { ok: false, reason: 'locked' };
  const cur = intOf((st.sign ?? {})[id], 0);
  if (mode === 0) {
    if (cur !== 0) return { ok: false, reason: 'signed' };
    (st.sign ?? {})[id] = 1;
  } else {
    if (cur !== 1) return { ok: false, reason: 'not-ad-ready' };
    (st.sign ?? {})[id] = 2;
  }
  return { ok: true, id, item: strOf(row.item), state: hgSignState(p, id, now) };
}

export interface HgRow {
  id: string;
  condition: string;
  pars: string;
  awards: string;
  type: number;
  stage: number;
}

export function hgRows(): HgRow[] {
  return readTable('HuiGuiActRWData')
    .filter((r) => strOf(r.ID).length > 0 && strOf(r.finishCondition).length > 0)
    .map((r) => ({
      id: strOf(r.ID),
      condition: strOf(r.finishCondition),
      pars: strOf(r.finishConditionPars),
      awards: strOf(r.awards),
      type: intOf(r.type, 0),
      stage: intOf(r.serProgress, 0),
    }));
}

export function hgRowOf(idRaw: unknown): HgRow | null {
  const id = strOf(idRaw);
  return hgRows().find((r) => r.id === id) ?? null;
}

/** 条件目标值（对应客户端 TaskManager.getTaskConditions 的反解口径）。 */
export function hgTarget(row: HgRow): number {
  const cols = row.pars.split(',').map((s) => s.trim());
  if (row.condition === 'F_CopyMapSuccType' || row.condition === 'F_CopyMapSucc') return intOf(cols[1], 0);
  return intOf(cols[0], 0);
}

/** 当前进度。只接有真实事件源的 4 个族，其余（本表没有）恒 0。 */
export function hgProgress(p: any, row: HgRow, now: number): number {
  const st = hgEnsure(p, now);
  switch (row.condition) {
    case 'F_HgSign':
      return signedCount(st);
    case 'F_CopyMapSuccType': {
      const mainType = strOf(row.pars.split(',')[0]);
      return intOf((st.mtype ?? {})[mainType], 0);
    }
    case 'F_CopyMapSucc': {
      const mapId = strOf(row.pars.split(',')[0]);
      return intOf((st.maps ?? {})[mapId], 0);
    }
    case 'F_HydCount':
      return intOf(st.hyd, 0);
    default:
      return 0;
  }
}

export function hgRowBody(p: any, row: HgRow, now: number) {
  const cur = hgProgress(p, row, now);
  const target = hgTarget(row);
  const claimed = intOf((hgEnsure(p, now).claim ?? {})[row.id], 0) > 0;
  const status = claimed ? 3 : cur >= target ? 2 : 1;
  // 客户端 HalfYear/TeamFb 同套读法：list[0].it2 是当前进度，it1 是目标。
  return { id: row.id, status, list: [{ it1: target, it2: cur }] };
}

/** 1351 TaskDataAndSerProgress：162 行全量 + 当前阶段。 */
export function hgPanel(p: any, now: number) {
  return {
    taskData: hgRows().map((r) => hgRowBody(p, r, now)),
    serProgress: hgStage(p, now),
  };
}

/**
 * 登录 S2C_4 的 hgHuoDongTask / hgSerProgress（仅 HOT 表有这两个 tag）。
 * 没有台账时只给空数组 + 第 1 阶段：登录不能替玩家「开活动」，startAt 必须由
 * 玩家真正打开回归面板（C2S_1331）时才落库，否则未参加回归的号也会被算进 7 天。
 */
export function hgLoginPanel(p: any, now: number) {
  if (!p?.hgAct) return { taskData: [], serProgress: 1 };
  return hgPanel(p, now);
}

export interface HgClaimResult {
  ok: boolean;
  reason?: string;
  id?: string;
  row?: HgRow;
  awards?: Array<{ tempId: string; count: number }>;
}

export function parseAwards(raw: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const part of strOf(raw).split(';')) {
    const cols = part.split(',');
    const tempId = strOf(cols[0]);
    const count = intOf(cols[1], 0);
    if (tempId && count > 0) out.push({ tempId, count });
  }
  return out;
}

/** 1335 领取：只允许当前阶段、未领、进度达标。 */
export function hgClaim(p: any, idRaw: unknown, now: number): HgClaimResult {
  const id = strOf(idRaw);
  const row = hgRowOf(id);
  if (!row) return { ok: false, reason: 'unknown-id' };
  const st = hgEnsure(p, now);
  if (row.stage !== hgStage(p, now)) return { ok: false, reason: 'stage' };
  if (intOf((st.claim ?? {})[id], 0) > 0) return { ok: false, reason: 'claimed' };
  if (hgProgress(p, row, now) < hgTarget(row)) return { ok: false, reason: 'not-ready' };
  (st.claim ?? {})[id] = 1;
  return { ok: true, id, row, awards: parseAwards(row.awards) };
}

/** 当前阶段里「进度达标但未领」的任务 id（用于 1342 增量推送）。 */
export function hgReadyIds(p: any, now: number): string[] {
  const st = hgEnsure(p, now);
  const stage = hgStage(p, now);
  return hgRows()
    .filter((r) => r.stage === stage && !(intOf((st.claim ?? {})[r.id], 0) > 0))
    .filter((r) => hgProgress(p, r, now) >= hgTarget(r))
    .map((r) => r.id);
}

/** 副本通关钩子：按 mapId + mainType 双记账。 */
export function hgOnCopy(p: any, mapIdRaw: unknown, mainTypeRaw: unknown, now: number): string[] {
  const mapId = strOf(mapIdRaw);
  const mainType = intOf(mainTypeRaw, 0);
  if (!p) return [];
  const st = hgEnsure(p, now);
  if (mapId) (st.maps ?? {})[mapId] = intOf((st.maps ?? {})[mapId], 0) + 1;
  if (mainType > 0) {
    const k = String(mainType);
    (st.mtype ?? {})[k] = intOf((st.mtype ?? {})[k], 0) + 1;
  }
  return hgReadyIds(p, now);
}

/** 日常活跃度钩子：当日高水位增量累进 hyd。 */
export function hgHydTick(p: any, now: number): string[] {
  if (!p) return [];
  const st = hgEnsure(p, now);
  const dk = hgDayKey(now);
  if (st.hydDay !== dk) {
    st.hydDay = dk;
    st.hydHigh = 0;
  }
  const hy = hyStateOf(p, now);
  const cur = Math.max(0, Math.floor(intOf(hy.day, 0)));
  if (cur > intOf(st.hydHigh, 0)) {
    st.hyd = intOf(st.hyd, 0) + (cur - intOf(st.hydHigh, 0));
    st.hydHigh = cur;
  }
  return hgReadyIds(p, now);
}

/** GM / 测试：hgAdd,<sign|copytype|map|hyd>,<key>,<n>。 */
export function hgAdd(p: any, kindRaw: unknown, keyRaw: unknown, nRaw: unknown, now: number): string[] {
  if (!p) return [];
  const kind = strOf(kindRaw);
  const key = strOf(keyRaw);
  const n = Math.max(0, Math.floor(intOf(nRaw, 0)));
  const st = hgEnsure(p, now);
  if (kind === 'sign') {
    const rows = hgSignRows().slice(0, Math.min(7, n));
    for (const r of rows) {
      const id = strOf(r.id);
      if (intOf((st.sign ?? {})[id], 0) === 0) (st.sign ?? {})[id] = 1;
    }
  } else if (kind === 'copytype') {
    (st.mtype ?? {})[key] = intOf((st.mtype ?? {})[key], 0) + n;
  } else if (kind === 'map') {
    (st.maps ?? {})[key] = intOf((st.maps ?? {})[key], 0) + n;
  } else if (kind === 'hyd') {
    st.hyd = intOf(st.hyd, 0) + n;
  }
  return hgReadyIds(p, now);
}
