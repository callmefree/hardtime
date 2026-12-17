import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 148 轮：元旦 / 新春（Special / QingRen）活动族 672 / 673 / 675 / 676 / 666 / 1666 / 995。
 *
 * 672/675 = NewYearInfo 面板（huodongdata 必非空，客户端直接 .sort()/.setData()）；
 * 673/676 = 领取/购买受理（回 IntMsg{it:已领次数}）；
 * 666/1666 = 鱼店直购入口（两表/热更表均无 resp，只回 code 帧）；
 * 995 = 符文福利购买（SImap -> Int4StrMsg，仅热更表有类型）。
 * 配置表：NewYearQianDaoData / DuiHuanData / JingXiData / ZhuFuData / BannerData
 * 与 QingRen* 镜像，opentime 取 SystemOpenData 对应 id 的第二段（秒）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();
const DAY_MS = 86400000;

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const cells = line.split(SEP);
      const row: Row = {};
      head.forEach((k, i) => { row[k] = cells[i] ?? ''; });
      return row;
    });
  } catch { rows = []; }
  cache.set(name, rows);
  return rows;
}

/** kind 对应 client-hot 的 type: 1 签到 / 4 兑换 / 8 祝福 / 9 精喜 */
export type NyKind = 1 | 4 | 8 | 9;
const TABLE_SUFFIX: Record<number, string> = { 1: 'QianDao', 4: 'DuiHuan', 8: 'ZhuFu', 9: 'JingXi' };
const OPEN_KEY: Record<string, string> = {
  'ny1': 'so_ydqiandao', 'ny4': 'so_yuandan', 'ny8': 'so_yuandan', 'ny9': 'so_yuandan',
  'qr1': 'so_qrqiandao', 'qr4': 'so_qrduihuan', 'qr8': 'so_qrqiandao', 'qr9': 'so_qrqiandao',
};

export function nyPrefix(qingRen: boolean): string { return qingRen ? 'QingRen' : 'NewYear'; }
export function nyRows(kind: number, qingRen: boolean): Row[] {
  return readTable(nyPrefix(qingRen) + (TABLE_SUFFIX[kind] ?? 'DuiHuan') + 'Data');
}
export function nyCoinId(qingRen: boolean): string {
  const rows = readTable(nyPrefix(qingRen) + 'BannerData');
  return (rows.find((r) => r.key === 'hdItemId')?.value) || (qingRen ? 'I0120009' : 'I0120001');
}
/** 活动结束时间（毫秒字符串）；过期则顺延 7 天，避免客户端把页签全隐藏。 */
export function nyEndMs(kind: number, qingRen: boolean, now = Date.now()): number {
  const key = OPEN_KEY[(qingRen ? 'qr' : 'ny') + kind] ?? '';
  const row = readTable('SystemOpenData').find((r) => r.id === key);
  const parts = String(row?.opentime ?? '').split(',');
  let start = Number(parts[0] ?? 0) * 1000;
  let end = Number(parts[1] ?? 0) * 1000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= 0) return now + 7 * DAY_MS;
  if (end <= now) end = now + 7 * DAY_MS;
  if (start > now) start = now - DAY_MS;
  return end;
}

function stateOf(p: PlayerRecord | null | undefined): Record<string, number> {
  if (!p) return {};
  if (!p.newyear) p.newyear = {};
  return p.newyear;
}
function keyOf(kind: number, qingRen: boolean, id: string): string {
  return (qingRen ? 'qr:' : 'ny:') + kind + ':' + id;
}
export function nyUsed(p: PlayerRecord | null | undefined, kind: number, qingRen: boolean, id: string): number {
  return Number(stateOf(p)[keyOf(kind, qingRen, id)] ?? 0) || 0;
}
function coinCount(p: PlayerRecord | null | undefined, tempId: string): number {
  return (p?.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

/** NewYearInfo：huodongdata 至少 1 行（默认值兜底），ydAllcount = 活动币实时数量。 */
export function nyPanelPayload(p: PlayerRecord | null | undefined, kind: number, qingRen: boolean, now = Date.now()) {
  const rows = nyRows(kind, qingRen);
  const list = (rows.length ? rows : [{ id: '1' }]).map((r) => ({
    strValue: String(r.id ?? '1'),
    intValue: nyUsed(p, kind, qingRen, String(r.id ?? '1')),
  }));
  return {
    huodongdata: list,
    ydcount: list.reduce((n, r) => n + r.intValue, 0),
    ydAllcount: coinCount(p, nyCoinId(qingRen)),
    hdEndTime: String(nyEndMs(kind, qingRen, now)),
  };
}

export type NyClaim = { ok: boolean; reason?: string; used: number; awards?: ShopPair[] };
/** 领取 / 购买受理：免费档直接记账；付费档按 moneyType 扣货币或活动币。 */
export function nyClaim(
  p: PlayerRecord | null | undefined, kind: number, qingRen: boolean,
  idRaw: unknown, qtyRaw: unknown, now = Date.now()
): NyClaim {
  const id = String(idRaw ?? '').trim();
  const rows = nyRows(kind, qingRen);
  const row = rows.find((r) => String(r.id) === id);
  if (!p || !row) return { ok: false, reason: 'no-row', used: 0 };
  const key = keyOf(kind, qingRen, id);
  const st = stateOf(p);
  const used = Number(st[key] ?? 0) || 0;
  const limit = row.buyNum === undefined || row.buyNum === '' ? -1 : Number(row.buyNum);
  const qty = Math.max(1, Math.floor(Number(qtyRaw ?? 1) || 1));
  // 第242轮修正：限购按 qty 计（对齐 nyFishBuy :191），否则 intValue2>1 时扣费/发奖×qty 但限购只+1，可绕过 buyNum。
  if (limit >= 0 && used + qty > limit) return { ok: false, reason: 'limit', used };
  const price = Number(row.currPrice ?? 0) || 0;
  if (price > 0) {
    const moneyType = String(row.moneyType ?? '');
    const total = price * qty;
    if (moneyType === '10003') {
      if ((p.gold ?? 0) < total) return { ok: false, reason: 'gold', used };
      p.gold = (p.gold ?? 0) - total;
      addDiamondSpent(p, total);
    } else if (moneyType === '10002' || moneyType === '10004') {
      if ((p.money ?? 0) < total) return { ok: false, reason: 'money', used };
      p.money = (p.money ?? 0) - total;
    } else {
      const coin = nyCoinId(qingRen);
      if (coinCount(p, coin) < total) return { ok: false, reason: 'coin', used };
      let left = total;
      for (const it of p.items ?? []) {
        if (left <= 0) break;
        if (it.tempId !== coin) continue;
        const take = Math.min(it.count ?? 0, left);
        it.count = (it.count ?? 0) - take;
        left -= take;
      }
    }
  }
  st[key] = used + qty;
  // 第242轮：领取类也要真发奖——awards 取配置行，数量随 qty 放大（与 nyFishBuy 同口径）。
  const awards = parsePairs(row.awards).map((a) => ({ tempId: a.tempId, count: a.count * qty }));
  return { ok: true, used: used + qty, awards };
}

/** 666 / 1666 鱼店入口：配置行存在性校验（真实扣发交由 nyFishBuy）。 */
export function nyFishValid(idRaw: unknown, qingRen: boolean): boolean {
  const id = String(idRaw ?? '').trim();
  const table = qingRen ? 'LbFishShopTbcData' : 'LbFishShopData';
  return readTable(table).some((r) => String(r.id) === id);
}

// ── 第 241 轮：666/1666 鱼店购买真实化（R5/R6：全部取仓库内配置，无自设计值） ──
export type ShopPair = { tempId: string; count: number };
export type ShopBuy = { ok: boolean; reason?: string; used: number; cost: ShopPair[]; awards: ShopPair[] };

/** 配置行 'I0070008,1;10002,200' → [{tempId,count}]（分号分段、逗号分隔，坏段丢弃）。 */
function parsePairs(raw: string | undefined): ShopPair[] {
  const out: ShopPair[] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',');
    const tempId = (parts[0] ?? '').trim();
    const count = Math.floor(Number(parts[1] ?? 0) || 0);
    if (tempId && count > 0) out.push({ tempId, count });
  }
  return out;
}

function fishRow(id: string, qingRen: boolean): Row | null {
  return readTable(qingRen ? 'LbFishShopTbcData' : 'LbFishShopData').find((r) => String(r.id) === id) ?? null;
}

/** 鱼店材料的 tempId 列表（供扣前快照推 S2C_10 增量）。 */
export function nyFishCostIds(idRaw: unknown, qingRen: boolean): string[] {
  const row = fishRow(String(idRaw ?? '').trim(), qingRen);
  return row ? parsePairs(row.currPrice).map((c) => c.tempId) : [];
}

/** 鱼店购买：currPrice=背包材料「道具id,数量」、buyNum=限购、awards=产物，全部取自仓库配置表。
 *  原子扣材料（先全量校验再扣，无部分扣）+ 写 p.newyear 限购台账；推送与 world.save() 由调用方负责（F67 帧序）。 */
export function nyFishBuy(
  p: PlayerRecord | null | undefined, idRaw: unknown, qingRen: boolean, qtyRaw: unknown
): ShopBuy {
  const id = String(idRaw ?? '').trim();
  const row = fishRow(id, qingRen);
  const empty: ShopBuy = { ok: false, used: 0, cost: [], awards: [] };
  if (!p || !row) return { ...empty, reason: 'no-row' };
  const qty = Math.max(1, Math.floor(Number(qtyRaw ?? 1) || 1));
  const key = keyOf(qingRen ? 12 : 11, qingRen, id); // 与 nyClaim 的 ny:<1|4|8|9> 命名空间隔离
  const st = stateOf(p);
  const used = Number(st[key] ?? 0) || 0;
  const limit = row.buyNum === undefined || row.buyNum === '' ? -1 : Number(row.buyNum);
  const cost = parsePairs(row.currPrice);
  const awards = parsePairs(row.awards).map((a) => ({ tempId: a.tempId, count: a.count * qty }));
  if (limit >= 0 && used + qty > limit) return { ...empty, reason: 'limit', used, cost, awards };
  if (!cost.length || !awards.length) return { ...empty, reason: 'bad-config', used, cost, awards };
  for (const c of cost) {
    const have = (p.items ?? []).filter((i) => i.tempId === c.tempId).reduce((n, i) => n + (Number(i.count) || 0), 0);
    if (have < c.count * qty) return { ok: false, reason: 'not-enough', used, cost, awards };
  }
  for (const c of cost) {
    let left = c.count * qty;
    for (const it of (p.items ?? []) as Array<{ tempId?: string; count?: number }>) {
      if (left <= 0) break;
      if (it.tempId !== c.tempId) continue;
      const take = Math.min(Number(it.count) || 0, left);
      it.count = (Number(it.count) || 0) - take;
      left -= take;
    }
  }
  p.items = ((p.items ?? []) as Array<{ count?: number }>).filter((i) => (Number(i.count) || 0) > 0);
  st[key] = used + qty;
  return { ok: true, used: used + qty, cost, awards };
}

/** 995 符文福利回包（客户端不读正文，给结构合法的全 0 帧）。 */
export function nyFuwenPayload(d: unknown) {
  const key = String((d as { key?: unknown } | null)?.key ?? '');
  const value = Math.max(1, Math.floor(Number((d as { value?: unknown } | null)?.value ?? 1) || 1));
  return { intValue: 0, intValue2: 0, intValue3: 0, strValue: key, intValue4: value, intValue5: 0, intValue6: 0 };
}

export function nyResetAll(p: PlayerRecord | null | undefined): void {
  if (p) p.newyear = {};
}
