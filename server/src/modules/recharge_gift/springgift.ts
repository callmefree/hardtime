import { addDiamondSpent } from '../../core/spend.ts';
import { readFileSync } from 'node:fs';

/** 春节礼包 / 战令的配置：SpringGift1Data、SpringGift2Data、SpringPassData */

export interface GiftRow {
  id: string;
  /** 货币类型（moneyType，空 = 默认货币） */
  moneyType: string;
  oldPrice: number;
  currPrice: number;
  /** 单账号可购买次数（-1 = 不限） */
  buyNum: number;
  awards: [string, number][];
  describe: string;
}

export interface PassRow {
  id: number;
  type: number;
  /** 解锁条件（等级） */
  conditionPara: number;
  rewards: [string, number][];
  superRewards: [string, number][];
}

function pairs(cell: string): [string, number][] {
  return (cell ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [t, n] = x.split(',');
      return [t.trim(), Number(n) || 1] as [string, number];
    });
}

function readRows(file: string, skipVer = false): string[][] {
  const raw = readFileSync(new URL(`../../../data/config/${file}`, import.meta.url).pathname, 'utf8');
  const lines = raw.split('\n').filter((l) => l.trim());
  const header = lines[0].split('`').map((h) => h.trim());
  const rows = lines.slice(2).map((l) => l.split('`'));
  if (!skipVer) return rows;
  // verNum 双份行：只保留 verNum=0 的那套（春节活动当前版本）；verNum 列位置按表头定位
  const vi = header.indexOf('verNum');
  if (vi < 0) return rows;
  return rows.filter((c) => (c[vi] ?? '0').trim() === '0');
}

let gift1: GiftRow[] | null = null;
let gift2: GiftRow[] | null = null;
let pass: PassRow[] | null = null;

function giftRows(file: string, setter: (v: GiftRow[]) => void): GiftRow[] {
  const out = readRows(file, true).map((c) => ({
    id: (c[0] ?? '').trim(),
    moneyType: (c[1] ?? '').trim(),
    oldPrice: Number(c[2]) || 0,
    currPrice: Number(c[3]) || 0,
    buyNum: Number(c[4]) || 0,
    awards: pairs(c[5]),
    describe: (c[6] ?? '').trim(),
  }));
  setter(out);
  return out;
}

export function springGifts(type: number): GiftRow[] {
  if (type === 1) {
    if (!gift1) gift1 = giftRows('SpringGift1Data.txt', (v) => (gift1 = v));
    return gift1;
  }
  if (!gift2) gift2 = giftRows('SpringGift2Data.txt', (v) => (gift2 = v));
  return gift2;
}

export function passRows(): PassRow[] {
  if (pass) return pass;
  pass = readRows('SpringPassData.txt', true).map((c) => ({
    id: Number(c[0]) || 0,
    type: Number(c[1]) || 0,
    conditionPara: Number(c[2]) || 0,
    rewards: pairs(c[3]),
    superRewards: pairs(c[4]),
  }));
  return pass;
}

type SpringPassPlayer = {
  lv?: number;
  gold?: number;
  springPass?: boolean;
  springPassCount?: number;
  springPassClaimed?: string[];
};

export function springPassPayload(p: SpringPassPlayer) {
  const rows = passRows();
  const claimed = p.springPassClaimed ?? [];
  const bought = !!p.springPass;
  const pts = Math.max(Number(p.springPassCount ?? 0), Number(p.lv ?? 0));
  return {
    type: 1,
    status: bought ? 1 : 0,
    count: Math.max(0, Number(p.springPassCount ?? 0)),
    list: rows.map((r) => {
      const open = pts >= r.conditionPara ? 1 : 0;
      return {
        it1: r.id,
        it2: claimed.includes(String(r.id)) ? 2 : open,
        it3: bought ? (claimed.includes(String(r.id) + ':1') ? 2 : open) : 0,
      };
    }),
  };
}

/** 750 春节战令买活跃度：SpringBuyVitDlg 按 1 点 = 1 绑钻（10004 → p.gold）扣费，不免费解锁 springPass。 */
export function springPassBuy(
  p: SpringPassPlayer | null | undefined,
  pointsRaw: unknown,
): { ok: boolean; reason?: string; points: number; cost: number; count: number; max: number } {
  const rows = passRows();
  const cap = rows.reduce((m, r) => Math.max(m, r.conditionPara), 0);
  const empty = { ok: false, reason: 'no-player', points: 0, cost: 0, count: 0, max: cap };
  if (!p) return empty;
  if (cap <= 0) return { ...empty, reason: 'no-config' };
  const count = Math.max(0, Number(p.springPassCount ?? 0));
  if (count >= cap) return { ...empty, reason: 'max', count, max: cap };
  let want = Math.floor(Number(pointsRaw ?? 0));
  if (!Number.isFinite(want) || want <= 0) return { ...empty, reason: 'bad-points', count, max: cap };
  if (count + want > cap) want = cap - count;
  const cost = want;
  const gold = Math.max(0, Math.floor(Number(p.gold ?? 0)));
  if (gold < cost) return { ...empty, reason: 'gold', points: want, cost, count, max: cap };
  p.gold = gold - cost;
  addDiamondSpent(p, cost);
  p.springPassCount = count + want;
  return { ok: true, points: want, cost, count: p.springPassCount, max: cap };
}
