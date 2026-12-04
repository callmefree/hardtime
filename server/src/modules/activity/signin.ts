// 签到（SpringSignedDlg）：每日签到 + 累计签到奖励。
// 配置：SpringSignedData.txt / SpringSignedAwardData.txt（列 `id`day`item`verNum）
import { readFileSync } from 'node:fs';

export interface SignRow {
  id: string;
  day: number;
  /** 期数（仅 QianDaoDayRewardData 有） */
  qi?: number;
  /** item 列拆成 [[tempId, count], ...] */
  items: [string, number][];
}

function parse(file: string): SignRow[] {
  const text = readFileSync(new URL(`../../../data/config/${file}`, import.meta.url).pathname, 'utf8');
  const lines = text.split('\n').filter((l) => l.trim());
  const out: SignRow[] = [];
  for (const line of lines.slice(2)) {
    const c = line.split('`');
    if (c.length < 3) continue;
    const items: [string, number][] = [];
    for (const pair of c[2].split(';')) {
      const [tid, n] = pair.split(',');
      if (tid) items.push([tid.trim(), Number(n) || 1]);
    }
    const qi = c[4] !== undefined && c[4].trim() !== '' ? Number(c[4]) : undefined;
    out.push({ id: c[0].trim(), day: Number(c[1]) || 0, items, qi });
  }
  return out.sort((a, b) => a.day - b.day);
}

let daily: SignRow[] | null = null;
let total: SignRow[] | null = null;

export function signDaily(): SignRow[] {
  daily ??= parse('SpringSignedData.txt');
  return daily;
}

export function signTotal(): SignRow[] {
  total ??= parse('SpringSignedAwardData.txt');
  return total;
}

/** 签到活动的总天数 = 累计奖励表的最后一天 */
export function maxSignDay(): number {
  const rows = signTotal();
  return rows.length ? rows[rows.length - 1].day : 7;
}

/** 每日签到的 state：3 已领 / 2 可领 / 1 未到 */
export function dailyState(row: SignRow, loginDays: number, claimed: string[]): number {
  if (claimed.includes(row.id)) return 3;
  return row.day <= loginDays ? 2 : 1;
}

/** 累计奖励的 state：同上 */
export function totalState(row: SignRow, loginDays: number, claimed: string[]): number {
  if (claimed.includes(row.id)) return 3;
  return row.day <= loginDays ? 2 : 1;
}

/** 今天（服务器本地时区）的日期串，用于「一天只记一次登录」 */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── 福利「签到」（QianDaoView）：QianDaoDayRewardData / LeiJiRewardData ──
// daily 行：id`day`item`ress`qi，按 qi（期数，net_qiandaolunshu，默认 1）过滤
// 累计行：id`day`item`ress
let qdDaily: SignRow[] | null = null;
let qdTotal: SignRow[] | null = null;

export function qdDailyRows(qi = 1): SignRow[] {
  qdDaily ??= parse('QianDaoDayRewardData.txt').filter((r) => !r.qi || r.qi === 1);
  return qdDaily;
}

export function qdTotalRows(): SignRow[] {
  qdTotal ??= parse('LeiJiRewardData.txt');
  return qdTotal;
}
