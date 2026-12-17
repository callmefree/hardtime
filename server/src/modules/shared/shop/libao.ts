// 福利页「礼包」tab（client-hot/LiBaoView.ts）服务端账本：列表 + 免费礼包领取。
//
// 客户端证据（逐字）：
//   getNewData: `sendMsgCallBack(C2S_493,{it:tabIndex+1}, (e,i)=>{ ... b.getGiftByType(tabIndex+1,e) ... timer.startTimer(Number(e.str)) })`
//   renderGiftListItem: `let p=this.findBuyCount(i.id),I=i.limit` / `findBuyCount` 读 gtData.list[].intValue；
//     `p>=i.limit` 时按钮变「已领」；点击 `0==i.price ? sendMsg(C2S_500,{str:i.id}) : sendRechargeById(i.id)`。
//   getReward1(S2C_500): 读 `e.str` 去 getGiftRewardById → 弹奖励面板并重发 493 ⇒ 回包必须带 str=giftId。
// 故 493 要回「该 type 全部礼包 + 已购次数 + 距刷新秒数(str)」，500 只结算 price==0 的免费档并真发 itemId/gold。
// 存档：p.giftBought = { [GiftData.id]: 已领次数 }（新增字段，老档缺省 0）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface GiftRow {
  id: string;
  type: number;
  price: number;
  limit: number;
  items: [string, number][];
  gold: number;
  name: string;
}

let _rows: GiftRow[] | null = null;

function parseItems(spec: string): [string, number][] {
  const out: [string, number][] = [];
  for (const part of String(spec ?? '').split(/[;|]/)) {
    const c = part.split(',');
    if (c.length < 2) continue;
    const tempId = (c[0] ?? '').trim();
    const count = Math.trunc(Number((c[1] ?? '').trim()) || 0);
    if (!tempId || count <= 0) continue;
    out.push([tempId, count]);
  }
  return out;
}

export function giftRows(): GiftRow[] {
  if (_rows) return _rows;
  let txt = '';
  try { txt = readFileSync(new URL('GiftData.txt', CONFIG_DIR).pathname, 'utf8').replace(/\r\n/g, '\n'); } catch { txt = ''; }
  const lines = txt.split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const col = (n: string) => head.findIndex((h) => h.toLowerCase() === n.toLowerCase());
  const iId = col('id'); const iType = col('type'); const iPrice = col('price'); const iLimit = col('limit');
  const iItems = col('itemId'); const iGold = col('gold'); const iName = col('name');
  const num = (c: string[], i: number) => (i >= 0 ? Math.trunc(Number((c[i] ?? '').trim()) || 0) : 0);
  const rows: GiftRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    const c = line.split(SEP);
    const id = String(c[iId] ?? '').trim();
    if (!id) continue;
    rows.push({
      id,
      type: num(c, iType),
      price: num(c, iPrice),
      limit: iLimit >= 0 && String(c[iLimit] ?? '').trim() !== '' ? num(c, iLimit) : -1,
      items: parseItems(c[iItems] ?? ''),
      gold: num(c, iGold),
      name: String(c[iName] ?? '').trim(),
    });
  }
  _rows = rows;
  return rows;
}

export function giftRowOf(idRaw: unknown): GiftRow | null {
  const id = String(idRaw ?? '').trim();
  if (!id) return null;
  return giftRows().find((r) => r.id === id) ?? null;
}

function boughtOf(p: PlayerRecord | null): Record<string, number> {
  const raw = (p as unknown as { giftBought?: unknown } | null)?.giftBought;
  return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
}

function dayKey(now: number): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function weekKey(now: number): string {
  const d = new Date(now);
  const diff = (d.getDay() + 6) % 7;
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff).getTime());
}

let _typeById: Map<string, number> | null = null;
function giftTypeOf(id: string): number {
  if (!_typeById) {
    _typeById = new Map();
    for (const r of giftRows()) _typeById.set(r.id, r.type);
  }
  return _typeById.get(id) ?? -1;
}

/** 同步每日/每周礼包限购台账：type=1 按自然日重置、type=2 按周一 00:00 重置。
 *  老档没有 period key ⇒ 视为首次同步，清掉当日/当周类型条目（旧档只有已领免费礼包）。 */
function syncGiftBought(p: PlayerRecord, now: number): Record<string, number> {
  const raw = boughtOf(p);
  const next: Record<string, number> = { ...raw };
  const holder = p as unknown as { giftBought?: Record<string, number>; giftBoughtDayKey?: string; giftBoughtWeekKey?: string };
  const dk = dayKey(now);
  const wk = weekKey(now);
  let changed = false;
  if (holder.giftBoughtDayKey !== dk) {
    for (const k of Object.keys(next)) if (giftTypeOf(k) === 1) delete next[k];
    holder.giftBoughtDayKey = dk;
    changed = true;
  }
  if (holder.giftBoughtWeekKey !== wk) {
    for (const k of Object.keys(next)) if (giftTypeOf(k) === 2) delete next[k];
    holder.giftBoughtWeekKey = wk;
    changed = true;
  }
  if (changed) holder.giftBought = next;
  return next;
}

/** 距下次重置的毫秒数（client-hot/TimerComp.ts startTimer 以 ms 倒计时，LiBaoView 直接把 Number(str)
 *  交给 timer，不再乘 1000）：tab1 日→次日 0 点；tab2 周→下周一 0 点。 */
export function giftResetSec(now: number = Date.now(), type = 1): number {
  const d = new Date(now);
  let next: Date;
  if (Math.trunc(Number(type)) === 2) {
    const add = (8 - d.getDay()) % 7 || 7; // 0=周日；下周一
    next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 0, 0, 0, 0);
  } else {
    next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0);
  }
  return Math.max(0, next.getTime() - now);
}

/** 当前周期已购/已领次数（自动按日/周重置；未命中行返回 0）。 */
export function giftBoughtCount(p: PlayerRecord | null, idRaw: unknown, now: number = Date.now()): number {
  if (!p) return 0;
  const row = giftRowOf(idRaw);
  const id = row ? row.id : String(idRaw ?? '').trim();
  if (!id) return 0;
  return Math.max(0, Math.trunc(Number(syncGiftBought(p, now)[id]) || 0));
}

/** 付费档经 474/476 成功后记一次已购次数（调用方负责限购校验与落盘）。 */
export function giftMarkBought(p: PlayerRecord | null, idRaw: unknown, now: number = Date.now()): number {
  if (!p) return 0;
  const row = giftRowOf(idRaw);
  const id = row ? row.id : String(idRaw ?? '').trim();
  if (!id) return 0;
  const map = syncGiftBought(p, now);
  const n = Math.max(0, Math.trunc(Number(map[id]) || 0)) + 1;
  (p as unknown as { giftBought?: Record<string, number> }).giftBought = { ...map, [id]: n };
  return n;
}

/**
 * C2S_493 回包：type 下全部礼包（付费档也下，客户端按 price 渲染「购买」）。
 * batch60：旧实现只服务 type 1/2，其余面板（BaoShiGiftPackDlg 洗炼/多彩 type47、FuwenGiftPackDlg type19、
 * ShenQiGiftPackDlg type45/46、秘宝 type33、金币 type37 …）发 C2S_493{it:T} 后拿到空 list，
 * 客户端 endCount = limit - (map.get(id)||0) 恒为满 ⇒「买完仍 1/1」（用户实测）。
 * 这些面板只把 list 当 strValue→intValue 的已购次数映射（渲染用自己的本地组件表/配置），
 * 服务端按 GiftData 的 type 列返回对应行即可让计数回写。非 GiftData 面板（如传家宝 type15）
 * 拿到额外行会按 id 查不到而跳过，不影响其自身状态。
 * 周期：type1 按日、type2 按周重置；其余按永久（GiftData.limit 即一次性/永久上限）。
 */
export function giftListPayload(p: PlayerRecord | null, typeRaw: unknown, now: number = Date.now()): { list: Array<{ strValue: string; intValue: number; intValue2: number }>; str: string } {
  const type = Math.trunc(Number(typeRaw ?? 1)) || 1;
  const bought = p ? syncGiftBought(p, now) : {};
  const rows = giftRows().filter((r) => r.type === type);
  return {
    list: rows.map((r) => ({ strValue: r.id, intValue: Math.max(0, Math.trunc(Number(bought[r.id]) || 0)), intValue2: 0 })),
    str: String(giftResetSec(now, type)),
  };
}

export interface GiftClaim {
  ok: boolean;
  reason?: 'no-player' | 'unknown-id' | 'not-free' | 'limit';
  items: [string, number][];
  row: GiftRow | null;
  bought: number;
}

/** C2S_500：只结算 price==0 的免费礼包；limit<0 视为不限次。 */
export function giftClaim(p: PlayerRecord | null, idRaw: unknown, now: number = Date.now()): GiftClaim {
  const row = giftRowOf(idRaw);
  if (!p) return { ok: false, reason: 'no-player', items: [], row, bought: 0 };
  if (!row) return { ok: false, reason: 'unknown-id', items: [], row, bought: 0 };
  const map = syncGiftBought(p, now);
  const bought = Math.max(0, Math.trunc(Number(map[row.id]) || 0));
  if (row.price !== 0) return { ok: false, reason: 'not-free', items: [], row, bought };
  if (row.limit >= 0 && bought >= row.limit) return { ok: false, reason: 'limit', items: [], row, bought };
  const items: [string, number][] = [];
  for (const [tid, n] of row.items) items.push([tid, n]);
  if (row.gold > 0) items.push(['10003', row.gold]);
  const next = { ...map, [row.id]: bought + 1 };
  (p as unknown as { giftBought?: unknown }).giftBought = next;
  return { ok: true, items, row, bought: bought + 1 };
}
