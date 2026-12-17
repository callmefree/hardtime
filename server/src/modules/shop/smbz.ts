/**
 * 第 90 轮：神秘宝藏（shenmibaozang）家族 9 号（签到 / 兑换 / 礼包 / 版本号）
 *
 *  1281  -            -> QDInfo            签到面板（SMBZSignedData 每日档）
 *  1282  IntStrMsg    -> IntStrs           领签到 {strValue:SMBZSignedData.id}
 *  1283  -            -> NewYearInfo       兑换面板（SMBZExchangeData + 兑换币 I0120017）
 *  1284  IntStrMsg    -> （无回包）          兑换 {intValue:数量, strValue:SMBZExchangeData.id}
 *  1285  -            -> Int2Msg           活动开启状态 {it1:活动, it2:兑换}（服务器主动推 + 客户端可要）
 *  1286  -            -> Accepttask        礼包列表 {list:[{it1:SMBZGiftData.id, it2:状态}]}
 *  1287  IntMsg{it}   -> IntMsg            领免费礼包 {it:SMBZGiftData.id}
 *  1288  IdMsg{str}   -> IntMsg            取活动内容版本号 {str:'shenmibaozang_huodong'} -> {it:verNum}
 *  1289  -            -> HuodongVerNumRes  批量取活动内容版本号 {verNums:[{strValue:key, intValue:verNum}]}
 *
 * 载荷不变量（客户端这些消费者都不判空）：
 *  1. QDInfo.awards[].qdIndex = SMBZSignedData.day；state 用 TBSignState 同一套枚举
 *     （2 = 可领、3 = 已领、6 = 看广告再领一次），未达成的日期回 1。
 *  2. IntStrs.strs 里每一项都是 **SMBZSignedData.id 字符串**：SMBZSignedView.getPanelReward
 *     拿它去 getData(SMBZSignedData, str) 反查 item 拼奖励面板，回别的 id 面板就是空的。
 *  3. NewYearInfo.ydAllcount = 背包里兑换币（SMBZActData.exChangeItemId）的实时数量，
 *     ydcount = 本周期已兑换次数；huodongdata[].strValue = SMBZExchangeData.id、intValue = 已购次数。
 *  4. Accepttask.list[].it1 = SMBZGiftData.id（int），it2 状态：1 可领/可买、2 已领、0 未解锁。
 *  5. Int2Msg（1285）的 it1/it2 只取 0/1：客户端 0==t 分支里直接赋给 actOpenState/exOpenState。
 *
 * 与客户端一致的规则：
 *  - 签到按 SMBZSignedData.day 顺序解锁：day <= 已签数 + 1 才可领。
 *  - 兑换只按 currPrice（兑换币个数）× 数量扣费，buyNum != -1 时超出部分截断。
 *  - 礼包只结算 currPrice == 0 的免费档（付费档客户端走 sendRechargeById，服务端不碰）。
 *
 * 诚实边界：
 *  - 内容版本号 verNum 固定回 0（SMBZ*Data 里 0/1 是两套内容，activityOpenTimeData 的第 5 列是
 *    serverDay 而不是 verNum），因此客户端展示的永远是 verNum == 0 那套签到/兑换/礼包。
 *  - 活动开关直接用 activityOpenTimeData 的绝对时间算（shenmibaozang_huodong / shenmibaozang_duihuan），
 *    本地时间是 2026-11，这两个窗口（2026-04）已过期，所以 1285 会诚实回 0；服务端仍照常服务各面板，
 *    方便联机验证，不像客户端那样把入口藏掉。
 *  - 兑换币数量来自背包实时统计，没有独立钱包；礼包/兑换的限购只记在本地存档里。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = '\u0060';

type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
    const hit = cache.get(name);
    if (hit) return hit;
    let rows: Row[] = [];
    try {
        const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

/** SMBZActData 是 key/value 表。 */
export function smbzConst(key: string): string {
    for (const r of readTable('SMBZActData')) if (r.key === key) return r.value ?? '';
    return '';
}

/** 兑换币道具 id（默认 I0120017）。 */
export function smbzCoinId(): string {
    return smbzConst('exChangeItemId') || 'I0120017';
}

/** 内容版本号：SMBZ*Data 里 0/1 是两套内容，这里固定用 0（见文件头「诚实边界」）。 */
export function smbzVerNum(): number {
    return 0;
}

function activityWindow(key: string): { open: number; end: number } {
    for (const r of readTable('activityOpenTimeData')) {
        if (r.id === key) return { open: Number(r.opentime) || 0, end: Number(r.endtime) || 0 };
    }
    return { open: 0, end: 0 };
}

/** 活动 / 兑换两个窗口的开启状态（按服务器时间与配置绝对时间比）。 */
export function smbzOpenState(): { act: number; ex: number; end: number } {
    const now = Math.floor(Date.now() / 1000);
    const a = activityWindow('shenmibaozang_huodong');
    const e = activityWindow('shenmibaozang_duihuan');
    const inWin = (w: { open: number; end: number }) => (w.open > 0 && w.end > 0 && now >= w.open && now <= w.end ? 1 : 0);
    return { act: inWin(a), ex: inWin(e), end: Math.max(a.end, e.end) };
}

/** 1285 的载荷：活动 / 兑换开关。 */
export function smbzOpenPayload(): { it1: number; it2: number } {
    const o = smbzOpenState();
    return { it1: o.act, it2: o.ex };
}

function verRows(name: string): Row[] {
    const ver = smbzVerNum();
    return readTable(name).filter((r) => Number(r.verNum ?? 0) === ver);
}

export function smbzSignRows(): Row[] { return verRows('SMBZSignedData'); }
export function smbzExchangeRows(): Row[] { return verRows('SMBZExchangeData'); }
export function smbzGiftRows(): Row[] { return verRows('SMBZGiftData'); }

export function smbzSignRow(id: string): Row | undefined { return smbzSignRows().find((r) => r.id === id); }
export function smbzExchangeRow(id: string): Row | undefined { return smbzExchangeRows().find((r) => r.id === id); }
export function smbzGiftRow(id: string): Row | undefined { return smbzGiftRows().find((r) => r.id === id); }

/** "I0120017,5;I0010007,2;10004,50" -> [['I0120017',5], ...] */
export function smbzItems(spec: string, times = 1): [string, number][] {
    const out: [string, number][] = [];
    for (const part of String(spec ?? '').split(';')) {
        const p = part.trim();
        if (!p) continue;
        const [tid, n] = p.split(',');
        if (!tid) continue;
        out.push([tid, (Number(n) || 0) * times]);
    }
    return out;
}

/** 活动存档（按内容版本号隔离，版本换了就重来）。 */
export interface SmbzState {
    ver?: number;
    sign?: string[];
    gift?: Record<string, number>;
    ex?: Record<string, number>;
    day?: string;
    today?: number;
}

function dayKey(): string {
    const d = new Date(Date.now() + 8 * 3600e3);
    return d.toISOString().slice(0, 10);
}

export function smbzStateOf(p: PlayerRecord | null | undefined): SmbzState {
    const ver = smbzVerNum();
    if (!p) return { ver, sign: [], gift: {}, ex: {}, day: dayKey(), today: 0 };
    p.smbz = p.smbz ?? {};
    if (p.smbz.ver !== ver) {
        p.smbz = { ver };
    }
    const st = p.smbz;
    st.sign = st.sign ?? [];
    st.gift = st.gift ?? {};
    st.ex = st.ex ?? {};
    if (st.day !== dayKey()) {
        st.day = dayKey();
        st.today = 0;
    }
    st.today = st.today ?? 0;
    return st;
}

export function smbzReset(): void {
    cache.clear();
}

/** 1281 QDInfo：签到面板。 */
export function smbzSignPayload(p: PlayerRecord) {
    const st = smbzStateOf(p);
    const rows = smbzSignRows();
    const claimed = new Set(st.sign ?? []);
    const loginDays = (st.sign ?? []).length;
    const awards = rows.map((r) => {
        const day = Number(r.day) || 0;
        const state = claimed.has(r.id) ? 3 : day <= loginDays + 1 ? 2 : 1;
        return { qdIndex: day, state };
    });
    const win = smbzOpenState();
    return {
        loginDays,
        difday: Math.max(0, rows.length - loginDays),
        awards,
        leiJiAwards: [] as unknown[],
        hdEndTime: String(win.end * 1000),
    };
}

/** 1282 领签到：回该档的奖励串（客户端按 SMBZSignedData.id 反查）。 */
export function smbzSignClaim(p: PlayerRecord, id: string): { ok: boolean; id: number; strs: string[]; items: [string, number][] } {
    const st = smbzStateOf(p);
    const row = smbzSignRow(id);
    if (!row) return { ok: false, id: 0, strs: [], items: [] };
    if ((st.sign ?? []).includes(id)) return { ok: false, id: 0, strs: [], items: [] };
    const day = Number(row.day) || 0;
    if (day > (st.sign ?? []).length + 1) return { ok: false, id: 0, strs: [], items: [] };
    st.sign = [...(st.sign ?? []), id];
    return { ok: true, id: 0, strs: [id], items: smbzItems(row.item) };
}

/** 1283 NewYearInfo：兑换面板。 */
export function smbzExchangePayload(p: PlayerRecord, coinCount: number) {
    const st = smbzStateOf(p);
    const rows = smbzExchangeRows();
    const huodongdata = rows.map((r) => ({ strValue: r.id, intValue: Number((st.ex ?? {})[r.id] ?? 0) }));
    const win = smbzOpenState();
    return { huodongdata, ydcount: st.today ?? 0, ydAllcount: coinCount, hdEndTime: String(win.end * 1000) };
}

/** 1284 兑换：按 currPrice × 数量扣兑换币。 */
export function smbzExchangeBuy(p: PlayerRecord, id: string, qty: number, coinCount: number): {
    ok: boolean;
    cost: number;
    items: [string, number][];
    count: number;
    reason?: string;
} {
    const st = smbzStateOf(p);
    const row = smbzExchangeRow(id);
    if (!row) return { ok: false, cost: 0, items: [], count: 0, reason: 'bad-id' };
    const price = Number(row.currPrice) || 0;
    const buyNum = Number(row.buyNum ?? -1);
    let n = Math.floor(Number(qty) || 0);
    if (n <= 0) n = 1;
    const bought = Number((st.ex ?? {})[id] ?? 0);
    if (buyNum !== -1) {
        const left = buyNum - bought;
        if (left <= 0) return { ok: false, cost: 0, items: [], count: bought, reason: 'sold-out' };
        if (n > left) n = left;
    }
    const cost = price * n;
    if (cost > coinCount) return { ok: false, cost, items: [], count: bought, reason: 'no-coin' };
    st.ex = st.ex ?? {};
    st.ex[id] = bought + n;
    st.today = (st.today ?? 0) + n;
    return { ok: true, cost, items: smbzItems(row.awards, n), count: bought + n };
}

/** 1286 Accepttask：礼包列表。 */
export function smbzGiftPayload(p: PlayerRecord) {
    const st = smbzStateOf(p);
    const list = smbzGiftRows().map((r) => {
        const id = String(r.id);
        const bought = Number((st.gift ?? {})[id] ?? 0);
        const buyNum = Number(r.buyNum ?? 1) || 1;
        return { it1: Number(id) || 0, it2: bought >= buyNum ? 2 : 1 };
    });
    return { list, status: 0, id: 'shenmibaozang_huodong' };
}

/** 1287 领免费礼包（付费档客户端不发这个号）。 */
export function smbzGiftClaim(p: PlayerRecord, id: number): { ok: boolean; it: number; items: [string, number][] } {
    const st = smbzStateOf(p);
    const row = smbzGiftRow(String(id));
    if (!row) return { ok: false, it: id, items: [] };
    if (Number(row.currPrice) > 0) return { ok: false, it: id, items: [] };
    const bought = Number((st.gift ?? {})[String(id)] ?? 0);
    const buyNum = Number(row.buyNum ?? 1) || 1;
    if (bought >= buyNum) return { ok: false, it: id, items: [] };
    st.gift = st.gift ?? {};
    st.gift[String(id)] = bought + 1;
    return { ok: true, it: id, items: smbzItems(row.awards) };
}


/** batch60：付费档经 474/476 成功后回写 SMBZ 礼包台账（SMBZGiftData.giftId == GiftData.id，
 *  如 201401/201402；客户端 1286 读 st.gift 判「可领/已领」，旧实现付费购买不回写 ⇒ 买完仍显示可买）。 */
export function smbzGiftBoughtByGiftId(p: PlayerRecord, giftIdRaw: unknown): number | undefined {
  const gid = String(giftIdRaw ?? '').trim();
  if (!gid) return undefined;
  const row = smbzGiftRows().find((r) => String(r.giftId ?? '') === gid);
  if (!row) return undefined;
  return Number((smbzStateOf(p).gift ?? {})[String(row.id)] ?? 0) || 0;
}

export function smbzGiftMarkPaidByGiftId(p: PlayerRecord, giftIdRaw: unknown): number | undefined {
  const gid = String(giftIdRaw ?? '').trim();
  if (!gid) return undefined;
  const row = smbzGiftRows().find((r) => String(r.giftId ?? '') === gid);
  if (!row) return undefined;
  const st = smbzStateOf(p);
  st.gift = st.gift ?? {};
  const id = String(row.id);
  const n = Math.max(0, Math.trunc(Number(st.gift[id] ?? 0) || 0)) + 1;
  st.gift[id] = n;
  return n;
}
/** 1288 版本号。 */
export function smbzVerPayload(): { it: number } {
    return { it: smbzVerNum() };
}

/** 1289 批量版本号（客户端没有消费者，按 key/verNum 成对发）。 */
export function smbzVerListPayload() {
    return {
        verNums: [
            { strValue: 'shenmibaozang_huodong', intValue: smbzVerNum() },
            { strValue: 'shenmibaozang_duihuan', intValue: smbzVerNum() },
        ],
    };
}
