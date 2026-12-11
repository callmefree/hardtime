// 第 149 轮：愚人节活动剩余族 902/904/906/908/911/1862/1863/1865 的只读载荷。
// 与 server/src/activities.ts（901/903/905/907/1851/1856/1861）同族同风格：
// 全部按真实配置表组装、重复字段强制 >=1 行（protobufjs defaults:false 下空 repeated 解码为
// undefined，客户端直接 sort()/setData()/.length 会 TypeError）。不写玩家存档、不直接发奖。
// 全部 HOT-only：OLD 表 msgmap 无这些号，handler 侧统一 ackCode 空帧。

import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96); // 反引号

type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(String.fromCharCode(13) + String.fromCharCode(10)).join(String.fromCharCode(10));
    const lines = txt.split(String.fromCharCode(10)).filter((l) => l.length > 0);
    if (lines.length >= 3) {
      const cols = lines[0].split(SEP);
      rows = lines.slice(2).map((line) => {
        const cells = line.split(SEP);
        const row: Row = {};
        cols.forEach((c, i) => { row[c] = cells[i] ?? ''; });
        return row;
      });
    }
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

function idsOf(name: string, filter?: (r: Row) => boolean): string[] {
  return readTable(name).filter(filter ?? (() => true)).map((r) => String(r.id ?? '')).filter((s) => s !== '');
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** 902 签到奖励领取回执：strs 必须是 AprilFoolsSignedData 的真实 id。 */
export function afSignedStrs(idRaw: string | number | undefined): { id: number; strs: string[] } {
  const all = idsOf('AprilFoolsSignedData', (r) => String(r.verNum ?? '0') === '0');
  const want = String(idRaw ?? '');
  const strs = all.includes(want) ? [want] : (all.length ? all.slice(0, 5) : ['1']);
  return { id: Number(want) || 1, strs };
}

export type SignClaimResult = {
  ok: boolean;
  reason?: string;
  items: [string, number][];
  payload: { id: number; strs: string[] };
};

function parseSignItems(raw: string | undefined): [string, number][] {
  const items: [string, number][] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',');
    const tid = (parts[0] ?? '').trim();
    const cnt = Math.floor(Number(parts[1] ?? 0) || 0);
    if (tid && cnt > 0) items.push([tid, cnt]);
  }
  return items;
}

/** 902 愚人节签到真实领取：校验 AprilFoolsSignedData(verNum=0)，防重复落 p.aprilFools.signClaimed。 */
export function afSignedClaim(p: AfPlayer | null | undefined, idRaw: unknown): SignClaimResult {
  const id = String(idRaw ?? '').trim();
  const row = readTable('AprilFoolsSignedData').find(
    (r) => String(r.verNum ?? '0') === '0' && String(r.id ?? '') === id
  );
  if (!p || !row) return { ok: false, reason: 'no-config', items: [], payload: { id: 0, strs: [] } };
  const af = ((p as unknown as Record<string, unknown>).aprilFools ??= {}) as { signClaimed?: string[] };
  af.signClaimed ??= [];
  if (af.signClaimed.includes(id)) {
    return { ok: false, reason: 'already-claimed', items: [], payload: { id: 0, strs: [] } };
  }
  const items = parseSignItems(row.item);
  if (!items.length) return { ok: false, reason: 'bad-config', items: [], payload: { id: 0, strs: [] } };
  af.signClaimed.push(id);
  return { ok: true, items, payload: { id: 0, strs: [id] } };
}

/** 904 通行证/基金奖励：id=0 普通档、id=1 超级档；strs 取对应档次的真实配置 id。 */
/** 904 愚人节通行证真实领取：track 0=免费档(rewards) / 1=高级档(superRewards，点即开通)。 */
export function afPassClaim(p: AfPlayer | null | undefined, it1Raw: unknown, it2Raw: unknown): SignClaimResult {
  const track = Number(it2Raw) === 1 ? 1 : 0;
  if (!p) return { ok: false, reason: 'no-player', items: [], payload: { id: track, strs: [] } };
  const rows = readTable('AprilFoolsPassData').filter((r) => String(r.verNum ?? '0') === '0');
  if (!rows.length) return { ok: false, reason: 'no-config', items: [], payload: { id: track, strs: [] } };
  const af = ((p as unknown as Record<string, unknown>).aprilFools ??= {}) as { passClaimed?: string[] };
  af.passClaimed ??= [];
  const wantId = it1Raw != null && Number(it1Raw) > 0 ? String(Number(it1Raw)) : null;
  const strs: string[] = [];
  const items: [string, number][] = [];
  for (const row of rows) {
    const id = String(row.id ?? '').trim();
    if (!id) continue;
    if (wantId && id !== wantId) continue;
    const key = track + ':' + id;
    if (af.passClaimed.includes(key)) continue;
    const rowItems = parseSignItems(track === 1 ? row.superRewards : row.rewards);
    if (!rowItems.length) continue;
    af.passClaimed.push(key);
    strs.push(id);
    items.push(...rowItems);
  }
  if (!strs.length) return { ok: false, reason: 'already-claimed', items: [], payload: { id: track, strs: [] } };
  return { ok: true, items, payload: { id: track, strs } };
}

/** 906 愚人节礼包真实领取/购买：type 0=Gift1 / 1=Gift2，校验 buyNum 限购并落 p.aprilFools.giftBought。 */
export function afGiftClaim(
  p: AfPlayer | null | undefined,
  typeRaw: unknown,
  idRaw: unknown
): { ok: boolean; reason?: string; items: [string, number][]; payload: { it: number } } {
  const type = Number(typeRaw) === 1 ? 1 : 0;
  const id = String(idRaw ?? '').trim();
  const table = type === 0 ? 'AprilFoolsGift1Data' : 'AprilFoolsGift2Data';
  const row = readTable(table).find((r) => String(r.verNum ?? '0') === '0' && String(r.id ?? '') === id);
  if (!p || !row) return { ok: false, reason: 'no-config', items: [], payload: { it: -1 } };
  const af = ((p as unknown as Record<string, unknown>).aprilFools ??= {}) as { giftBought?: Record<string, number> };
  af.giftBought ??= {};
  const key = type + ':' + id;
  const bought = af.giftBought[key] ?? 0;
  const buyNum = Number(row.buyNum ?? -1);
  if (buyNum > 0 && bought >= buyNum) return { ok: false, reason: 'limit', items: [], payload: { it: -1 } };
  const items = parseSignItems(row.awards);
  if (!items.length) return { ok: false, reason: 'bad-config', items: [], payload: { it: -1 } };
  af.giftBought[key] = bought + 1;
  return { ok: true, items, payload: { it: 0 } };
}

export function afPassStrs(it1Raw: number | undefined, it2Raw: number | undefined): { id: number; strs: string[] } {
  const superTier = Number(it1Raw) === 1 || Number(it2Raw) === 1;
  const rows = readTable('AprilFoolsPassData').filter((r) => String(r.verNum ?? '0') === '0');
  const ids = rows.map((r) => String(r.id ?? '')).filter((s) => s !== '');
  return { id: superTier ? 1 : 0, strs: ids.length ? ids : ['1'] };
}

/** 906 礼包购买回执：返回已购次数（只读口径恒 0），回 IntMsg{it}。 */
export function afGiftAck(_typeRaw: number | undefined, _idRaw: string | undefined): { it: number } {
  return { it: 0 };
}

/** 908 兑换是否合法（无 resp，仅判 code）。 */
export function afExchangeValid(idRaw: string | undefined): boolean {
  const id = String(idRaw ?? '');
  return idsOf('AprilFoolsExchangeData').includes(id);
}

// ── 第 241 轮：908 愚人节兑换真实化（R5/R6：支付币 id、扣费数量、产物全取仓库配置） ──
import type { PlayerRecord as AfPlayer } from '../../../core/store.ts';
export type AfBuy = { ok: boolean; reason?: string; used: number; payId: string; cost: number; awards: Array<{ tempId: string; count: number }> };

/** 支付币 id：AprilFoolsConstData.duihuanItemId（仓库内真实配置，当前 I0120056）。 */
export function afExchangeCoinId(): string {
  const row = readTable('AprilFoolsConstData').find((r) => String(r.key ?? '') === 'duihuanItemId');
  return String(row?.value ?? '').trim();
}

/** 907 NewYearInfo：愚人节兑换面板，按 AprilFoolsExchangeData + p.newyear['ny:april:*'] + 背包兑换币数量回包。 */
export function afNewYearPayload(p: AfPlayer | null | undefined, hdEndTime: string) {
  const payId = afExchangeCoinId();
  const st = (p?.newyear ?? {}) as Record<string, number>;
  const rows = readTable('AprilFoolsExchangeData');
  let ydcount = 0;
  const huodongdata = rows.map((r) => {
    const id = String(r.id ?? '').trim();
    const bought = Math.max(0, Math.floor(Number(st['ny:april:' + id] ?? 0) || 0));
    ydcount += bought;
    return { strValue: id, intValue: bought };
  });
  const ydAllcount = payId
    ? (p?.items ?? []).filter((i) => i.tempId === payId).reduce((n, i) => n + Math.max(0, Number(i.count) || 0), 0)
    : 0;
  return { huodongdata, ydcount, ydAllcount, hdEndTime };
}

function exchangeRow(id: string): Row | null {
  return readTable('AprilFoolsExchangeData').find((r) => String(r.id) === id) ?? null;
}

/** 908 兑换购买：currPrice=支付币数量(int)、buyNum=限购、awards=产物，全部取自仓库配置。
 *  原子扣支付币（先校验再扣）+ 写 p.newyear 限购台账；发奖/推送/world.save() 由调用方负责（F67 帧序）。
 *  客户端 AprilFoolsBuyView 只发 {intValue:数量, strValue:id}，无版本字段；verNum 列由客户端配置视图筛选，
 *  服务端只验 id 存在与配置合法，不做期号过滤（无可证伪的版本入参，避免误拒合法兑换）。 */
export function afExchangeBuy(
  p: AfPlayer | null | undefined, idRaw: unknown, qtyRaw: unknown
): AfBuy {
  const id = String(idRaw ?? '').trim();
  const row = exchangeRow(id);
  const payId = afExchangeCoinId();
  const empty: AfBuy = { ok: false, used: 0, payId, cost: 0, awards: [] };
  if (!p || !row || !payId) return { ...empty, reason: 'no-config' };
  const qty = Math.max(1, Math.floor(Number(qtyRaw ?? 1) || 1));
  const key = 'ny:april:' + id;
  const st = (p.newyear ??= {});
  const used = Number(st[key] ?? 0) || 0;
  const limit = row.buyNum === undefined || row.buyNum === '' ? -1 : Number(row.buyNum);
  const price = Math.max(0, Math.floor(Number(row.currPrice ?? 0) || 0));
  const cost = price * qty;
  const awards: Array<{ tempId: string; count: number }> = [];
  for (const seg of String(row.awards ?? '').split(';')) {
    const parts = seg.split(',');
    const tid = (parts[0] ?? '').trim();
    const c = Math.floor(Number(parts[1] ?? 0) || 0);
    if (tid && c > 0) awards.push({ tempId: tid, count: c * qty });
  }
  if (!awards.length || price <= 0) return { ...empty, reason: 'bad-config', used, cost, awards };
  if (limit >= 0 && used + qty > limit) return { ...empty, reason: 'limit', used, cost, awards };
  const have = (p.items ?? []).filter((i) => i.tempId === payId).reduce((n, i) => n + (Number(i.count) || 0), 0);
  if (have < cost) return { ok: false, reason: 'not-enough', used, cost, awards };
  let left = cost;
  for (const it of (p.items ?? []) as Array<{ tempId?: string; count?: number }>) {
    if (left <= 0) break;
    if (it.tempId !== payId) continue;
    const take = Math.min(Number(it.count) || 0, left);
    it.count = (Number(it.count) || 0) - take;
    left -= take;
  }
  p.items = ((p.items ?? []) as Array<{ count?: number }>).filter((i) => (Number(i.count) || 0) > 0);
  st[key] = used + qty;
  return { ok: true, used: used + qty, payId, cost, awards };
}

/** 1862 砸蛋：按次数从 AprilFoolsEggsData 真实 id 中确定性抽取，strs 必非空。 */
export function afEggsDraw(itRaw: number | undefined): { strs: string[] } {
  const ids = idsOf('AprilFoolsEggsData');
  const n = Math.max(1, Math.min(10, Number(itRaw) || 1));
  if (!ids.length) return { strs: ['1'] };
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(ids[hash32('egg-' + String(itRaw) + '-' + i) % ids.length]);
  return { strs: out };
}

/** 1863 砸蛋累计记录：list 每项对应一个 AprilFoolsEggsData id，intValue 为确定性累计次数。 */
export function afEggsRecord(): { list: { intValue: number; strValue: string }[]; str: string } {
  const ids = idsOf('AprilFoolsEggsData');
  const list = (ids.length ? ids : ['1']).map((id) => ({ intValue: hash32('rec-' + id) % 20, strValue: id }));
  return { list, str: String(list.reduce((n, r) => n + r.intValue, 0)) };
}

/** 1865 源晶礼包回执：回显 id 与「是否流通」标记。 */
export function afYuanJingGift(idRaw: string | undefined, circulateRaw: number | undefined): { intValue: number; strValue: string } {
  return { intValue: Number(circulateRaw) === 1 ? 1 : 0, strValue: String(idRaw ?? '') };
}
