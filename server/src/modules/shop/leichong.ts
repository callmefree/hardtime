// 第 155 轮：累充 LeiChong 1091/1092/1093 载荷与领取状态（HOT-only，OLD 表 -/-）。
// 1091 bodyless -> LeichongInfoMsg{leftTime:int64(ms), day:int32, statusArray:int32[], sumStatusArray:int32[], huodongId:string}
// 1092 IntMsg{it=day}   领当日奖；1093 IntMsg{it=0 日箱/1 满5累计箱} 领累计奖（callback-only）。
// 配置 LeiChongCfgData.txt(id huodongId day rmb awards describe) + LeiChongData.txt(awardId huodongId awards dayNum describe)。
// 与 mt.ts 的 MT 累充礼包（1704/1705 用 LeiChongData）状态隔离：这里只用 p.leiChong109。
import { readFileSync } from 'node:fs';
import { rcStateOf } from '../shared/recharge/recharge.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CACHE = new Map<string, { cols: Map<string, number>; rows: string[][] }>();
function table(name: string) {
  let t = CACHE.get(name);
  if (t) return t;
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').split(NL);
    (lines[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为空 */ }
  t = { cols, rows }; CACHE.set(name, t); return t;
}
function at(t: ReturnType<typeof table>, f: string[], k: string): string {
  const i = t.cols.get(k); return i === undefined ? '' : String(f[i] ?? '').trim();
}
function intOf(v: unknown, d = 0): number { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; }

export const LC_HUODONG = 'leichong1';
export const LC_DAYS = 5;

export interface LcPlayer { recharge?: unknown; leiChong109?: { claimedDays?: number[]; claimedSum?: number[]; recharge?: number }; }

export function lcCfgRows(huodongId = LC_HUODONG) {
  const t = table('LeiChongCfgData');
  const rows = t.rows.filter((r) => !huodongId || at(t, r, 'huodongId') === huodongId);
  return rows.sort((a, b) => intOf(at(t, a, 'day')) - intOf(at(t, b, 'day'))).map((r) => ({
    id: at(t, r, 'id'), day: intOf(at(t, r, 'day'), 1),
    rmb: intOf(at(t, r, 'rmb')), awards: at(t, r, 'awards'), describe: at(t, r, 'describe'),
  }));
}

export function lcSumRows(huodongId = LC_HUODONG) {
  const t = table('LeiChongData');
  const rows = t.rows.filter((r) => !huodongId || at(t, r, 'huodongId') === huodongId);
  return rows.sort((a, b) => intOf(at(t, a, 'dayNum')) - intOf(at(t, b, 'dayNum'))).map((r) => ({
    awardId: at(t, r, 'awardId'), awards: at(t, r, 'awards'),
    dayNum: at(t, r, 'dayNum'), describe: at(t, r, 'describe'),
  }));
}

function stateOf(p: LcPlayer) {
  if (!p.leiChong109) p.leiChong109 = {};
  return p.leiChong109;
}

export function rechargedOf(p: LcPlayer): number {
  const st = p.leiChong109;
  return Math.max(rcStateOf(p.recharge).total, st?.recharge ?? 0);
}

export function parseLcAwards(awards: string): [string, number][] {
  const items: [string, number][] = [];
  for (const part of String(awards || '').split(';')) {
    const [tid, nRaw] = part.split(',').map((s) => s.trim());
    const n = intOf(nRaw, 0);
    if (tid && n > 0) items.push([tid, n]);
  }
  return items;
}

/** 1091 LeichongInfoMsg：statusArray 长 5（每日），sumStatusArray 长 2（日箱/累计箱）。 */
export function lcInfoPayload(p: LcPlayer, now = Date.now()) {
  const st = stateOf(p);
  const cfg = lcCfgRows();
  const sum = lcSumRows();
  const recharged = rechargedOf(p);
  const statusArray: number[] = [];
  for (let d = 1; d <= LC_DAYS; d++) {
    const row = cfg.find((r) => r.day === d);
    const need = row ? row.rmb : 0;
    const unlocked = recharged >= need;
    statusArray.push(st.claimedDays?.includes(d) ? 2 : unlocked ? 1 : 0);
  }
  const dayBoxDone = st.claimedSum?.includes(0) ? 2 : 1;
  const sumDone = st.claimedSum?.includes(1) ? 2 : 1;
  const sumStatusArray = [dayBoxDone, sumDone];
  return {
    leftTime: now + 7 * 86400 * 1000, // int64 当 number 传（毫秒绝对时间）
    day: recharged > 0 ? LC_DAYS : 0,
    statusArray,
    sumStatusArray,
    huodongId: LC_HUODONG,
  };
}

export interface LcClaim { ok: boolean; awards: string; }

/** 1092 领当日奖 it=day(1..5)：有钱（recharge>=rmb）才能领；无充值通道时本地按 lv 模拟累计充值额。 */
export function lcClaimDay(p: LcPlayer & { lv?: number }, dayRaw: unknown): LcClaim {
  const day = intOf(dayRaw, 0);
  const row = lcCfgRows().find((r) => r.day === day);
  if (!row) return { ok: false, awards: '' };
  if (rechargedOf(p) < row.rmb) return { ok: false, awards: '' };
  const st = stateOf(p);
  if (!st.claimedDays) st.claimedDays = [];
  if (st.claimedDays.includes(day)) return { ok: false, awards: '' };
  st.claimedDays.push(day);
  return { ok: true, awards: row.awards };
}

/** 1093 领累计箱 it=0 日箱 / 1 满 5 累计箱。 */
export function lcClaimSum(p: LcPlayer, itRaw: unknown): LcClaim {
  const it = intOf(itRaw, 0) === 1 ? 1 : 0;
  const row = lcSumRows().find((r) => intOf(r.dayNum) === (it === 1 ? 5 : 0));
  if (!row) return { ok: false, awards: '' };
  const recharged = rechargedOf(p);
  const cfg = lcCfgRows();
  if (it === 0) {
    if (recharged <= 0 || (cfg[0] && recharged < cfg[0].rmb)) return { ok: false, awards: '' };
  } else {
    if (cfg.length < LC_DAYS || !cfg.slice(0, LC_DAYS).every((r) => recharged >= r.rmb)) {
      return { ok: false, awards: '' };
    }
  }
  const st = stateOf(p);
  if (!st.claimedSum) st.claimedSum = [];
  if (st.claimedSum.includes(it)) return { ok: false, awards: '' };
  st.claimedSum.push(it);
  return { ok: true, awards: row.awards };
}
