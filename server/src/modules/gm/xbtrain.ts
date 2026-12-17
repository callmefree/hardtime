import { addDiamondSpent } from '../../core/spend.ts';
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { condProgress } from '../shared/activity/progcond.ts';

/**
 * 新兵训练营 XbTrain：C2S 591 -> S2C 592 / 593 / 594 / 595 / 596 / 597。
 *
 * 配置（server/data/config，反引号分列、前两行表头）：
 *  - xinBingTargetData.txt：id|day|finishCondition|finishConditionPars|awards|describe（69 行）
 *  - xinBingSupplyData.txt：id|day|moneyType|oldPrice|currPrice|buyNum|awards|describe（19 行）
 *  - xinBingGiftData.txt：id|day|giftId|oldPrice|currPrice|buyNum|awards|describe（19 行）
 *  - xinBingCostData.txt：id|finishCondition|finishConditionPars|awards|describe（11 行）
 *  - xinBingSponsorData.txt：id|finishCondition|finishConditionPars|awards|describe（11 行）
 *
 * 客户端契约（client-hot/XbTrainManager.ts）：
 *  - 请求类型 C2S_591{intValue:1..5, strValue:行 id}：1 Target / 2 Supply / 3 Gift / 4 Sponsor / 5 Consume
 *    （客户端枚举 XbTrainToggleType 是 0..4，发送前 +1，Consume=5 / Sponsor=4 是硬编码）；
 *  - 592/595/596 载荷是 Accepttask{list:Int2Msg[], status, id}；593/594 是 IntStrMsg{intValue,strValue}；
 *  - 597 / S2C_4 是 XinBingInfo{5 个数组 + day}，initXbTrainMsg 第一句读 t.day；
 *  - onGetSelDayInfo 对 s<3 会用 getXbConfig(s,row).day 过滤，行 id 必须命中配置，否则 null.day 抛错；
 *  - sortGift 用 strValue - n.strValue 排序，strValue 必须是数字串。
 *
 * 诚实边界：
 *  1. finishCondition（F_KillMonsterByQuality / F_CostGold / F_RechargeLimit 等）没有通用求值器，
 *     本实现只按「day<=curDay 且未领」推进状态，条件串仅做展示，不统计真实击杀/消耗/充值。
 *  2. 付费礼包（gift.currPrice>0）客户端走充值通道（sendRechargeById），不经过 591；
 *     服务端对这类行直接拒绝，不模拟支付。
 *  3. 开服天数：登录 S2C_4 固定下发 day:1（openTime=now），所以本轮 curDay 恒为 1，
 *     只开放 day<=1 的行；这是与登录载荷自洽的诚实边界。
 */

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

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

/** "10001,100;I0020005,10" -> [["10001",100],["I0020005",10]]，跳过空段与 0 数量。 */
export function xbAwards(spec: string): [string, number][] {
    const out: [string, number][] = [];
    for (const one of String(spec ?? '').split(';')) {
        const seg = one.split(',');
        const id = (seg[0] ?? '').trim();
        const n = Math.floor(Number((seg[1] ?? '').trim()));
        if (id && Number.isFinite(n) && n > 0) out.push([id, n]);
    }
    return out;
}

export function xbTargetRows(): Row[] { return readTable('xinBingTargetData'); }
export function xbSupplyRows(): Row[] { return readTable('xinBingSupplyData'); }
export function xbGiftRows(): Row[] { return readTable('xinBingGiftData'); }
export function xbConsumeRows(): Row[] { return readTable('xinBingCostData'); }
export function xbSponsorRows(): Row[] { return readTable('xinBingSponsorData'); }

export interface XbState {
    claimed?: Record<string, number>;
    supply?: Record<string, number>;
    gift?: Record<string, number>;
}

export function xbStateOf(p: PlayerRecord | null | undefined): XbState {
    const anyP = p as unknown as { xbTrain?: XbState } | null | undefined;
    if (!anyP) return {};
    if (!anyP.xbTrain) anyP.xbTrain = {};
    return anyP.xbTrain;
}

/** 开服天数：与登录 S2C_4 的 day 字段保持一致（当前固定 1）。 */
export function xbCurDay(): number {
    return 1;
}

function rowDay(row: Row): number {
    const n = Number(row.day);
    return Number.isFinite(n) && n > 0 ? n : 1;
}

function claimKey(kind: 'target' | 'sponsor' | 'consume', id: string): string {
    return kind + ':' + id;
}

function xbClaimed(p: PlayerRecord, kind: 'target' | 'sponsor' | 'consume', id: string): boolean {
    return Boolean(xbStateOf(p).claimed?.[claimKey(kind, id)]);
}

function xbBought(p: PlayerRecord, kind: 'supply' | 'gift', id: string): number {
    const st = xbStateOf(p);
    const rec = kind === 'supply' ? st.supply : st.gift;
    const n = Number(rec?.[id] ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Accepttask 行：target/consume/sponsor 共用。it1=目标值，it2=当前进度（截断到目标）。 */
function acceptRow(id: string, status: number, progress = 0, target = 0) {
    return { id, status, list: [{ it1: target, it2: progress }] };
}

/** batch60：目标行进度按 finishCondition 实时复算（旧实现恒 0 且按 day 判可领 ⇒ 0/2000 也能领）。 */
export function xbTargetPayload(p: PlayerRecord): ReturnType<typeof acceptRow>[] {
    const cur = xbCurDay();
    return xbTargetRows().map((r) => {
        const id = String(r.id);
        const pr = condProgress(p, r.finishCondition, r.finishConditionPars);
        const claimed = xbClaimed(p, 'target', id);
        const status = claimed ? 3 : (rowDay(r) <= cur && pr.known && pr.cur >= pr.target ? 2 : 1);
        return acceptRow(id, status, pr.known ? Math.min(pr.cur, pr.target) : 0, pr.target);
    });
}

export function xbSupplyPayload(p: PlayerRecord) {
    return xbSupplyRows().map((r) => ({ strValue: String(r.id), intValue: xbBought(p, 'supply', String(r.id)) }));
}

export function xbGiftPayload(p: PlayerRecord) {
    return xbGiftRows().map((r) => ({ strValue: String(r.id), intValue: xbBought(p, 'gift', String(r.id)) }));
}

export function xbSponsorPayload(p: PlayerRecord) {
    return xbSponsorRows().map((r) => {
        const id = String(r.id);
        const pr = condProgress(p, r.finishCondition, r.finishConditionPars);
        const claimed = xbClaimed(p, 'sponsor', id);
        return acceptRow(id, claimed ? 3 : (pr.known && pr.cur >= pr.target ? 2 : 1), pr.known ? Math.min(pr.cur, pr.target) : 0, pr.target);
    });
}

export function xbConsumePayload(p: PlayerRecord) {
    return xbConsumeRows().map((r) => {
        const id = String(r.id);
        const pr = condProgress(p, r.finishCondition, r.finishConditionPars);
        const claimed = xbClaimed(p, 'consume', id);
        return acceptRow(id, claimed ? 3 : (pr.known && pr.cur >= pr.target ? 2 : 1), pr.known ? Math.min(pr.cur, pr.target) : 0, pr.target);
    });
}

export function xbInfoPayload(p: PlayerRecord) {
    return {
        day: xbCurDay(),
        xbTargetInfo: xbTargetPayload(p),
        xbSupplyInfo: xbSupplyPayload(p),
        xbGiftInfo: xbGiftPayload(p),
        xbSponsorInfo: xbSponsorPayload(p),
        xbConsumeInfo: xbConsumePayload(p),
    };
}

/** 登录 S2C_4（LoginPlayerExtendRes tag39-43）只带 5 个数组，day 由 pushExtend 自己发。 */
export function xbLoginPayloads(p: PlayerRecord) {
    return {
        xbTargetInfo: xbTargetPayload(p),
        xbSupplyInfo: xbSupplyPayload(p),
        xbGiftInfo: xbGiftPayload(p),
        xbSponsorInfo: xbSponsorPayload(p),
        xbConsumeInfo: xbConsumePayload(p),
    };
}

export interface XbActionResult {
    ok: boolean;
    pushId: number;
    payload: unknown;
    awards: [string, number][];
    reason?: string;
}

const REJECT = (pushId: number, reason: string): XbActionResult => ({ ok: false, pushId, payload: null, awards: [], reason });

/** 591 受理：type 1..5 分别是 target / supply / gift / sponsor / consume。 */
export function xbAction(p: PlayerRecord, typeRaw: unknown, idRaw: unknown, purse: (key: string) => 'money' | 'gold' | null): XbActionResult {
    const type = Number(typeRaw);
    const id = String(idRaw ?? '').trim();
    if (!type || type < 1 || type > 5 || !id) return REJECT(0, 'bad-request');
    const cur = xbCurDay();

    if (type === 1) {
        const row = xbTargetRows().find((r) => String(r.id) === id);
        if (!row) return REJECT(592, 'no-row');
        if (rowDay(row) > cur) return REJECT(592, 'not-open-day');
        if (xbClaimed(p, 'target', id)) return REJECT(592, 'claimed');
        {
            const pr = condProgress(p, row.finishCondition, row.finishConditionPars);
            if (!pr.known || pr.cur < pr.target) return REJECT(592, 'not-ready');
        }
        const st = xbStateOf(p);
        if (!st.claimed) st.claimed = {};
        st.claimed[claimKey('target', id)] = 1;
        return { ok: true, pushId: 592, payload: acceptRow(id, 3), awards: xbAwards(row.awards) };
    }

    if (type === 2) {
        const row = xbSupplyRows().find((r) => String(r.id) === id);
        if (!row) return REJECT(593, 'no-row');
        if (rowDay(row) > cur) return REJECT(593, 'not-open-day');
        const buyNum = Math.max(1, Math.floor(Number(row.buyNum) || 1));
        const bought = xbBought(p, 'supply', id);
        if (bought >= buyNum) return REJECT(593, 'sold-out');
        const price = Math.max(0, Math.floor(Number(row.currPrice) || 0));
        if (price > 0) {
            const key = String(row.moneyType ?? '').trim();
            const p2 = purse(key);
            if (!p2) return REJECT(593, 'bad-currency');
            if (p2 === 'money' && p.money < price) return REJECT(593, 'no-money');
            if (p2 === 'gold' && p.gold < price) return REJECT(593, 'no-money');
            if (p2 === 'money') p.money -= price; else { p.gold -= price; addDiamondSpent(p, price); }
        }
        const st = xbStateOf(p);
        if (!st.supply) st.supply = {};
        st.supply[id] = bought + 1;
        return { ok: true, pushId: 593, payload: { strValue: id, intValue: bought + 1 }, awards: xbAwards(row.awards) };
    }

    if (type === 3) {
        const row = xbGiftRows().find((r) => String(r.id) === id);
        if (!row) return REJECT(594, 'no-row');
        if (rowDay(row) > cur) return REJECT(594, 'not-open-day');
        const price = Math.max(0, Math.floor(Number(row.currPrice) || 0));
        if (price > 0) return REJECT(594, 'need-recharge');
        const buyNum = Math.max(1, Math.floor(Number(row.buyNum) || 1));
        const bought = xbBought(p, 'gift', id);
        if (bought >= buyNum) return REJECT(594, 'sold-out');
        const st = xbStateOf(p);
        if (!st.gift) st.gift = {};
        st.gift[id] = bought + 1;
        return { ok: true, pushId: 594, payload: { strValue: id, intValue: bought + 1 }, awards: xbAwards(row.awards) };
    }

    const rows = type === 4 ? xbSponsorRows() : xbConsumeRows();
    const pushId = type === 4 ? 595 : 596;
    const row = rows.find((r) => String(r.id) === id);
    if (!row) return REJECT(pushId, 'no-row');
    const kind = type === 4 ? 'sponsor' : 'consume';
    if (xbClaimed(p, kind, id)) return REJECT(pushId, 'claimed');
    {
        const pr = condProgress(p, row.finishCondition, row.finishConditionPars);
        if (!pr.known || pr.cur < pr.target) return REJECT(pushId, 'not-ready');
    }
    const st = xbStateOf(p);
    if (!st.claimed) st.claimed = {};
    st.claimed[claimKey(kind, id)] = 1;
    return { ok: true, pushId, payload: acceptRow(id, 3), awards: xbAwards(row.awards) };
}

export function xbRowCounts() {
    return {
        target: xbTargetRows().length,
        supply: xbSupplyRows().length,
        gift: xbGiftRows().length,
        consume: xbConsumeRows().length,
        sponsor: xbSponsorRows().length,
    };
}
