import { addDiamondSpent } from '../../core/spend.ts';
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { hyEndMs } from './halfyear.ts';

/**
 * 半周年庆典 · 集卡（藏品）抽奖：C2S 1881 / 1882 / 1886，S2C 复用 1881 / 1882 / 1886。
 *
 * 数据来源（server/data/config，反引号分隔、前两行是表头）：
 *  - HalfYearCangPinData.txt：id|jiangChiId|award|changeCount|weight|quality|drawProb
 *  - HalfYearCangPinRewardData.txt：id|Number|item（累计抽数门槛 -> 档位奖励）
 *  - HalfYearConstData.txt：cangPinMian / cangPinGuang / cangPinJing / cangPinZuan /
 *    cangPinJingCi / cangPinJingCi1（key/value）
 *
 * 客户端契约（client-hot/HalfYearCollectionDlg.ts）：
 *  - 1881 的 prizeList 至少一条（setSplash 直接 prizeList[0].totalCount，无判空）；
 *  - 1881 的 leiJiAwards.list 决定档位按钮：2=已领 / 1=达标未领 / 0=未达标，
 *    首个满足 intValue<=1 的 strValue 作为 HalfYearCangPinRewardData 的 id；
 *  - 1882 成功必须返回非空 itemList（空数组会让按钮 isCanCall 停在 false）；
 *  - 1882 请求 intValue2：0 免费 / 1 广告 / 2 绑金（money） / 3 绑钻（gold），
 *    intValue=1 表示十连（免费与广告只能单抽）；
 *  - 1886 客户端无消费点，只作为领取回调（回调里仅判 code）。
 *
 * 诚实边界：
 *  1. 官方 drawProb 列合计 9950/10000（0.5% 空门）。空 itemList 会卡死客户端，
 *     因此本实现把 weight 归一化后必出一件。
 *  2. changeCount（15 / 100 / -1）疑似重复奖励转积分，语义未知，本轮不做。
 *  3. 广告次数只按 cangPinGuang 做每日上限，没有广告平台校验通道。
 *  4. 奖励发放走通用入包（bag0），不额外写入藏品容器。
 */

const SEP = String.fromCharCode(96);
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
        const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
        rows = lines.slice(2).map((line) => {
            const cells = line.split(SEP);
            const row: Row = {};
            head.forEach((k, i) => { row[k] = (cells[i] ?? '').trim(); });
            return row;
        });
    } catch {
        rows = [];
    }
    cache.set(name, rows);
    return rows;
}

/** a,1;b,2 -> [[a,1],[b,2]] */
function pairs(spec: string): [string, number][] {
    const out: [string, number][] = [];
    for (const one of String(spec ?? '').split(';')) {
        const s = one.trim();
        if (!s) continue;
        const p = s.split(',');
        const tempId = String(p[0] ?? '').trim();
        if (!tempId) continue;
        out.push([tempId, Number(p[1] ?? 0) || 0]);
    }
    return out;
}

function num(v: string | undefined, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) && String(v ?? '') !== '' ? n : fallback;
}

// ---- 配置 ----

export interface CangPinRow {
    id: string;
    pool: string;
    tempId: string;
    count: number;
    weight: number;
    quality: number;
}

/** 某奖池的可抽条目：award 列只取第一件作为产出。 */
export function hcPoolRows(poolId: string): CangPinRow[] {
    const pool = String(poolId ?? '1');
    const out: CangPinRow[] = [];
    for (const r of readTable('HalfYearCangPinData')) {
        const id = String(r.id ?? '');
        if (!id) continue;
        if (String(r.jiangChiId ?? '') !== pool) continue;
        const first = pairs(String(r.award ?? ''))[0];
        if (!first) continue;
        out.push({
            id,
            pool,
            tempId: first[0],
            count: Math.max(1, first[1] || 1),
            weight: Math.max(1, num(r.weight, 1)),
            quality: num(r.quality, 1),
        });
    }
    return out;
}

/** 累计抽数门槛档位（id 升序，需 >=1 件奖励，客户端直接取 item[0][0]）。 */
export function hcRewardRows(): { id: string; need: number; items: [string, number][] }[] {
    return readTable('HalfYearCangPinRewardData')
        .filter((r) => String(r.id ?? '') !== '')
        .map((r) => ({ id: String(r.id), need: Math.max(0, num(r.Number, 0)), items: pairs(String(r.item ?? '')) }))
        .filter((r) => r.items.length > 0)
        .sort((a, b) => a.need - b.need);
}

function hcConst(key: string, fallback: number): number {
    const row = readTable('HalfYearConstData').find((r) => String(r.key) === key);
    return Math.max(0, num(row?.value, fallback));
}

export function hcDailyFree(): number { return hcConst('cangPinMian', 1); }
export function hcDailyAd(): number { return hcConst('cangPinGuang', 2); }
export function hcGoldPrice(): number { return Math.max(1, hcConst('cangPinJing', 3000)); }
export function hcDrillPrice(): number { return Math.max(1, hcConst('cangPinZuan', 80)); }
export function hcGoldCap(): number { return hcConst('cangPinJingCi', 20); }
export function hcDrillCap(): number { return hcConst('cangPinJingCi1', 50); }

// ---- 存档 ----

export interface HcState {
    /** 日切日期 yyyy-m-d */
    day?: string;
    /** 今日剩余免费次数 */
    free?: number;
    /** 今日剩余广告次数 */
    ad?: number;
    /** 今日已用绑金抽次数 */
    gold?: number;
    /** 今日已用绑钻抽次数 */
    drill?: number;
    /** 累计抽数（跨天，驱动档位） */
    total?: number;
    /** 今日抽数 */
    today?: number;
    /** 已领取的档位 id */
    claimed?: string[];
}

function today(): string {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

export function hcStateOf(p: PlayerRecord): HcState {
    if (!p.halfyear) p.halfyear = {};
    const hf = p.halfyear;
    if (!hf.cangpin) hf.cangpin = {};
    const s = hf.cangpin;
    const day = today();
    if (s.day !== day) {
        s.day = day;
        s.free = hcDailyFree();
        s.ad = hcDailyAd();
        s.gold = 0;
        s.drill = 0;
        s.today = 0;
    }
    if (!Array.isArray(s.claimed)) s.claimed = [];
    if (!Number.isFinite(Number(s.total))) s.total = 0;
    return s;
}

export function hcReset(p: PlayerRecord): void {
    if (p.halfyear) delete p.halfyear.cangpin;
}

// ---- 1881 面板 ----

export function hcInfoPayload(p: PlayerRecord) {
    const s = hcStateOf(p);
    const total = Number(s.total ?? 0);
    const claimed = new Set(s.claimed ?? []);
    const rows = hcRewardRows();
    const list = rows.map((r) => ({ intValue: claimed.has(r.id) ? 2 : (total >= r.need ? 1 : 0), strValue: r.id }));
    return {
        freeCount: Number(s.free ?? 0),
        adCount: Number(s.ad ?? 0),
        prizeList: [{
            startTime: Date.now(),
            endTime: hyEndMs(),
            prizeId: '1',
            zhjCount: 0,
            zhaoHuanCount: 0,
            csCount: 0,
            totalCount: total,
            todayCount: Number(s.today ?? 0),
            jcVocationType: 0,
        }],
        bindGoldCount: Number(s.gold ?? 0),
        leiJiAwards: { list: list.length ? list : [{ intValue: 0, strValue: '1' }], str: '' },
        bindDrillCount: Number(s.drill ?? 0),
    };
}

/** 未登录/无存档时的结构合法兜底（客户端仍有 prizeList[0]）。 */
export function hcBlankInfo() {
    return {
        freeCount: 0,
        adCount: 0,
        prizeList: [{ startTime: Date.now(), endTime: hyEndMs(), prizeId: '1', zhjCount: 0, zhaoHuanCount: 0, csCount: 0, totalCount: 0, todayCount: 0, jcVocationType: 0 }],
        bindGoldCount: 0,
        leiJiAwards: { list: [{ intValue: 0, strValue: '1' }], str: '' },
        bindDrillCount: 0,
    };
}

// ---- 1882 抽奖 ----

export interface HcDrawOk {
    ok: true;
    times: number;
    costMoney: number;
    costGold: number;
    awards: [string, number][];
    body: Record<string, unknown>;
}

export interface HcDrawFail {
    ok: false;
    reason: string;
    body: Record<string, unknown>;
}

export type HcDrawResult = HcDrawOk | HcDrawFail;

function nextRand(seed: number): { r: number; seed: number } {
    const s = (seed * 1103515245 + 12345) % 2147483647;
    return { r: s / 2147483647, seed: s };
}

function drawBody(s: HcState, poolId: string, itemList: { fuwenId: string; fuwenCount: number; spId: string; spCount: number }[]) {
    return {
        zhjCount: 0,
        zhaoHuanCount: 0,
        freeCount: Number(s.free ?? 0),
        adCount: Number(s.ad ?? 0),
        prizeId: String(poolId ?? '1'),
        itemList,
        bindGoldCount: Number(s.gold ?? 0),
        csCount: 0,
        totalCount: Number(s.total ?? 0),
        todayCount: Number(s.today ?? 0),
    };
}

/**
 * 抽奖：kind 0 免费 / 1 广告 / 2 绑金（消耗 money） / 3 绑钻（消耗 gold），ten 十连。
 * 校验全部在扣费与计数之前完成，失败不动存档。
 */
export function hcDraw(p: PlayerRecord, poolId: string, ten: boolean, kind: number): HcDrawResult {
    const s = hcStateOf(p);
    const pool = hcPoolRows(poolId);
    const fail = (reason: string): HcDrawFail => ({
        ok: false,
        reason,
        // 失败也要结构合法：客户端只在 0==code 时才播动画，但按钮复位依赖本次响应
        body: drawBody(s, poolId, []),
    });
    if (!pool.length) return fail('no-pool');
    const times = ten ? 10 : 1;
    let costMoney = 0;
    let costGold = 0;
    if (kind === 0) {
        if (times !== 1) return fail('free-single-only');
        const left = Number(s.free ?? 0);
        if (left <= 0) return fail('no-free');
        s.free = left - 1;
    } else if (kind === 1) {
        if (times !== 1) return fail('ad-single-only');
        const left = Number(s.ad ?? 0);
        if (left <= 0) return fail('no-ad');
        s.ad = left - 1;
    } else if (kind === 2) {
        const used = Number(s.gold ?? 0);
        if (used + times > hcGoldCap()) return fail('gold-cap');
        costMoney = hcGoldPrice() * times;
        if (Number(p.money ?? 0) < costMoney) return fail('no-money');
        p.money = Number(p.money ?? 0) - costMoney;
        s.gold = used + times;
    } else if (kind === 3) {
        const used = Number(s.drill ?? 0);
        if (used + times > hcDrillCap()) return fail('drill-cap');
        costGold = hcDrillPrice() * times;
        if (Number(p.gold ?? 0) < costGold) return fail('no-gold');
        p.gold = Number(p.gold ?? 0) - costGold;
        addDiamondSpent(p, costGold);
        s.drill = used + times;
    } else {
        return fail('bad-kind');
    }
    const totalWeight = pool.reduce((a, r) => a + r.weight, 0);
    let seed = (Number(s.total ?? 0) * 7919 + (Date.now() % 2147483647) + 1) % 2147483647;
    if (!seed) seed = 12345;
    const awards: [string, number][] = [];
    for (let i = 0; i < times; i++) {
        const roll = nextRand(seed);
        seed = roll.seed || 12345;
        const target = roll.r * totalWeight;
        let acc = 0;
        let pick = pool[pool.length - 1];
        for (const r of pool) {
            acc += r.weight;
            if (target < acc) {
                pick = r;
                break;
            }
        }
        awards.push([pick.tempId, pick.count]);
    }
    s.total = Number(s.total ?? 0) + times;
    s.today = Number(s.today ?? 0) + times;
    const itemList = awards.map(([tid, n]) => ({ fuwenId: tid, fuwenCount: n, spId: '', spCount: 0 }));
    return { ok: true, times, costMoney, costGold, awards, body: drawBody(s, poolId, itemList) };
}

// ---- 1886 领取档位 ----

export interface HcClaimResult {
    ok: boolean;
    reason: string;
    already: boolean;
    items: [string, number][];
}

/** 领取累计档位：已领视为成功但不再发奖（客户端回调只判 code）。 */
export function hcClaim(p: PlayerRecord, rewardId: string): HcClaimResult {
    const s = hcStateOf(p);
    const id = String(rewardId ?? '').trim();
    const row = hcRewardRows().find((r) => r.id === id);
    if (!row) return { ok: false, reason: 'bad-id', already: false, items: [] };
    const claimed = s.claimed ?? (s.claimed = []);
    if (claimed.includes(id)) return { ok: true, reason: 'already', already: true, items: [] };
    if (Number(s.total ?? 0) < row.need) return { ok: false, reason: 'not-reached', already: false, items: [] };
    claimed.push(id);
    return { ok: true, reason: '', already: false, items: row.items };
}
