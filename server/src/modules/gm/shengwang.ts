// ShengWangData.txt 解析 + 声望台账（第 193 轮）
// 数据源：MonsterData.shengWang（`type,amount,chance`）是官方击杀掉落列，
// 触发点是 onMonsterDead 的唯一怪物死亡出口。等级按累计点数阈值换算：
// lv1 need=100 表示「到 100 点升 lv2」，lv4 need=20000 表示「到 20000 点升 lv5」。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { getMonster } from '../../core/monsters.ts';

const FILE = new URL('../../../data/config/ShengWangData.txt', import.meta.url).pathname;
const SEP = String.fromCharCode(96);
const MAX_POINTS = 1_000_000_000;

export interface SwLevel {
  lv: number;
  /** 升到下一级所需的累计点数；最高级为 null */
  need: number | null;
  title: string;
}

export interface SwType {
  type: number;
  name: string;
  levels: SwLevel[];
}

export interface SwRow {
  it1: number;
  it2: number;
}

export interface SwAttr {
  key: number;
  value: string;
}

export interface SwAddResult {
  ok: boolean;
  reason?: string;
  type?: number;
  points?: number;
  oldPoints?: number;
  level?: number;
  oldLevel?: number;
  leveled?: boolean;
}

export interface SwGain {
  type: number;
  amount: number;
}

export interface SwKillResult {
  ok: boolean;
  gains: SwGain[];
  attrs: SwAttr[];
  levelUps: SwRow[];
}

let cache: SwType[] | null = null;

/** 12 个声望类型（10011..10057），每类 5 级，顺序按表里首次出现。 */
export function swTypes(): SwType[] {
  if (cache) return cache;
  const lines = readFileSync(FILE, 'utf8').split(/\r?\n/);
  const header = lines[0].split(SEP);
  const col = (n: string) => header.indexOf(n);
  const iType = col('type');
  const iName = col('name');
  const iLv = col('lv');
  const iLvName = col('lv_name');
  const iNeed = col('need');
  const map = new Map<number, SwType>();
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const c = lines[i].split(SEP);
    const type = Number(c[iType]);
    const lv = Number(c[iLv]);
    if (!Number.isFinite(type) || !Number.isFinite(lv)) continue;
    let row = map.get(type);
    if (!row) {
      row = { type, name: c[iName] ?? '', levels: [] };
      map.set(type, row);
    }
    const needRaw = String(c[iNeed] ?? '').trim();
    const need = needRaw === '' ? null : Number(needRaw);
    row.levels.push({ lv, need: need !== null && Number.isFinite(need) ? need : null, title: c[iLvName] ?? '' });
  }
  for (const row of map.values()) row.levels.sort((a, b) => a.lv - b.lv);
  cache = [...map.values()];
  return cache;
}

/** 未知 type 返回 1（客户端 getShengWangLvByType 缺省也是 1）。 */
export function swLevelOf(type: number, points: number): number {
  const row = swTypes().find((t) => t.type === type);
  if (!row) return 1;
  let level = 1;
  const pts = Number.isFinite(points) ? points : 0;
  for (const lv of row.levels) {
    if (lv.need !== null && pts >= lv.need) level = Math.max(level, lv.lv + 1);
  }
  const maxLv = row.levels.reduce((m, x) => Math.max(m, x.lv), 1);
  return Math.min(level, maxLv);
}

export function swPointsOf(p: PlayerRecord | null | undefined, type: number): number {
  const raw = Number(p?.shengWang?.points?.[String(type)] ?? 0);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

/** 登录 S2C_4 的 repeated Int2Msg shengWangLv：12 行，未获得也是 lv1。 */
export function swRows(p: PlayerRecord | null | undefined): SwRow[] {
  return swTypes().map((t) => ({ it1: t.type, it2: swLevelOf(t.type, swPointsOf(p, t.type)) }));
}

/** S2C_11 的 12 个 key：客户端 getNetValue(type) 读的就是这些点数值。 */
export function swAttrs(p: PlayerRecord | null | undefined): SwAttr[] {
  return swTypes().map((t) => ({ key: t.type, value: String(swPointsOf(p, t.type)) }));
}

/** 加声望点（绝对值累计）。数量上限 1e9，避免 GM 误输入把存档撑爆。 */
export function swAdd(p: PlayerRecord | null | undefined, typeRaw: unknown, amountRaw: unknown): SwAddResult {
  if (!p) return { ok: false, reason: 'no-player' };
  const type = Number(typeRaw);
  const amount = Math.floor(Number(amountRaw));
  if (!Number.isFinite(type) || !swTypes().some((t) => t.type === type)) {
    return { ok: false, reason: 'unknown-type' };
  }
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, reason: 'bad-amount' };
  const oldPoints = swPointsOf(p, type);
  const points = Math.min(MAX_POINTS, oldPoints + amount);
  const oldLevel = swLevelOf(type, oldPoints);
  const level = swLevelOf(type, points);
  if (!p.shengWang) p.shengWang = { points: {} };
  if (!p.shengWang.points) p.shengWang.points = {};
  p.shengWang.points[String(type)] = points;
  return { ok: true, type, points, oldPoints, level, oldLevel, leveled: level > oldLevel };
}

export function swReset(p: PlayerRecord | null | undefined): boolean {
  if (!p) return false;
  p.shengWang = { points: {} };
  return true;
}

/** 解析 MonsterData.shengWang：`type,amount,chance`，chance 是百分比（10 = 10%）。 */
export function swRollKill(tId: string, rand: () => number = Math.random): SwGain[] {
  const raw = String(getMonster(String(tId))?.shengWang ?? '').trim();
  if (!raw) return [];
  const out: SwGain[] = [];
  for (const part of raw.split(';')) {
    const bits = part.split(',');
    if (bits.length < 3) continue;
    const type = Number(bits[0]);
    const amount = Math.floor(Number(bits[1]));
    const chance = Number(bits[2]);
    if (!Number.isFinite(type) || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(chance)) continue;
    if (rand() * 100 < chance) out.push({ type, amount });
  }
  return out;
}

/** 一次击杀的完整结算：掉落判定 → 加点 → 汇总需要推送的 attrs / 升级行。 */
export function swApplyKill(
  p: PlayerRecord | null | undefined,
  tId: string,
  rand: () => number = Math.random,
): SwKillResult {
  const gains = p ? swRollKill(tId, rand) : [];
  const attrs: SwAttr[] = [];
  const levelUps: SwRow[] = [];
  for (const gain of gains) {
    const r = swAdd(p, gain.type, gain.amount);
    if (!r.ok) continue;
    attrs.push({ key: gain.type, value: String(r.points) });
    if (r.leveled) levelUps.push({ it1: gain.type, it2: Number(r.level) });
  }
  return { ok: gains.length > 0, gains, attrs, levelUps };
}
