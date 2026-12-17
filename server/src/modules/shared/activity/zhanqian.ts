import { addDiamondSpent } from '../../../core/spend.ts';
/**
 * 第 196 轮：团队副本战前签到 ZhanQian（2141 / 2142）
 *
 *  2141  -          -> QDInfo        面板：14 天 ZhanQianSignData，state 见 TBSignState
 *  2142  IntStrMsg  -> IdsMsg        领取 {strValue:ZhanQianSignData.id, intValue:0 补签/普通}
 *
 * 配置契约（server/data/config/ZhanQianSignData.txt）：
 *  - 表头 id / day / item，14 数据行；item 是 'tempId,count;...'（含 10202 数字货币）。
 *  - ZhanQianConstData 的 openTimeDay=14 是本活动周期；openCondition=1004,1 是客户端
 *    TeamFbActivityManager.getActivityOpen() 的跨服序号门槛，服务端不消费。
 *
 * 周期口径：与团本 TB 相同的固定锚点滚动窗口（保证单机常开、可测试）。官方开服日历
 * 没有下发通道，因此用 openTimeDay 天一轮从 2025-01-01 UTC 滚动，day=1..N 从窗口起点算。
 * 1216 的 zhanqianTime 由 tuanben.ts 取 zqWindow().endSec 对齐本周期。
 *
 * 状态口径（客户端 TeamFbActivityManager.TFA_SignState）：
 *  1 UnClaimable（未来）/ 2 Claimable（今天）/ 3 Claimed（已签）/ 6 MakeupSign（漏签可补）。
 * 客户端 getStatus(day) 是按 qdIndex 找 awards 行，找不到才回 1；所以 14 行必须全发。
 *
 * 诚实边界：
 *  - 补签不校验广告回执：客户端补签先走 AdManager.showAd('GGFL10017')，成功后才发
 *    C2S_2142{intValue:0}；服务端没有广告 SDK 回执，无法区分「看广告」与「直接发帧」，
 *    因此与团本 1202 同口径，只校验 day <= 今天。
 *  - 客户端 getActivityOpen() 还要求 1216.otherSeverIndex == openCondition 的 1004；
 *    本服 tbOpenPayload 发的是 1，所以面板不会自动预拉数据，但 TeamFbActivityDlg 固定
 *    包含 TeamFbSignView，打开面板时 refresh() 会自己发 2141，功能仍可达。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = String.fromCharCode(96);
const DAY_MS = 86400e3;

type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
    const hit = cache.get(name);
    if (hit) return hit;
    let rows: Row[] = [];
    try {
        const txt = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

function intOf(v: unknown, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function strOf(v: unknown): string {
    return v === undefined || v === null ? '' : String(v);
}

/** 'I0020011,30;10202,30' -> [['I0020011',30],['10202',30]] */
export function zqItems(spec: unknown): [string, number][] {
    return strOf(spec)
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .map((s) => {
            const p = s.split(',');
            return [strOf(p[0]).trim(), Math.max(0, intOf(p[1], 0))] as [string, number];
        })
        .filter((x) => x[0].length > 0 && x[1] > 0);
}

/** ZhanQianConstData 的单值（key -> value）。 */
export function zqConst(key: string): string {
    const row = readTable('ZhanQianConstData').find((r) => r.key === key);
    return row ? strOf(row.value) : '';
}

export function zqDays(): number {
    return Math.min(60, Math.max(1, intOf(zqConst('openTimeDay'), 14)));
}

/** 与 TB 相同的服务器纪元锚点；14 天一轮滚动，保证活动常开。 */
export const ZQ_ANCHOR_MS = Date.UTC(2025, 0, 1);

export function zqWindow(now = Date.now()) {
    const days = zqDays();
    const period = days * DAY_MS;
    const start = ZQ_ANCHOR_MS + Math.floor((now - ZQ_ANCHOR_MS) / period) * period;
    const end = start + period;
    return {
        start,
        end,
        day: Math.min(days, Math.floor((now - start) / DAY_MS) + 1),
        left: Math.max(0, Math.ceil((end - now) / 1000)),
        endSec: Math.floor(end / 1000),
    };
}

/** 14 天配置行，按 day 升序。 */
export function zqRows(): Row[] {
    return readTable('ZhanQianSignData')
        .filter((r) => intOf(r.day, 0) > 0)
        .sort((a, b) => intOf(a.day, 0) - intOf(b.day, 0));
}

export function zqRowOf(idRaw: unknown): Row | null {
    const id = strOf(idRaw);
    return zqRows().find((r) => strOf(r.id) === id) ?? null;
}

/** 玩家存档：一轮活动一份（窗口起点变化即重置）。 */
export interface ZqState {
    anchor?: number;
    /** 已领 ZhanQianSignData.id */
    sign?: string[];
    /** 第 201 轮：团本战备任务/礼包的日切键（UTC+8 日期） */
    day?: string;
    /** 第 201 轮：当日已领的每日任务 id（type=1） */
    dayClaim?: string[];
    /** 第 201 轮：本轮已领的战备任务 id（type=2，day=0 累计型） */
    seasonClaim?: string[];
    /** 第 201 轮：当日 / 本轮击杀次数（tId -> 次数），多 tid 任务按 # 汇总 */
    kills?: Record<string, number>;
    killsAll?: Record<string, number>;
    /** 第 201 轮：当日 / 本轮按 mainType 的击杀次数（F_KillMonsterMType） */
    mtype?: Record<string, number>;
    mtypeAll?: Record<string, number>;
    /** batch60：当日 / 本轮按 MonsterData.quality 的击杀次数（F_KillMonsterByQuality） */
    quality?: Record<string, number>;
    qualityAll?: Record<string, number>;
    /** 第 201 轮：累计活跃度（按「当日值创新高」累加，见 zqtHydTick） */
    hydSum?: number;
    /** 第 201 轮：活跃度累计用到的当日高水位 */
    hydDay?: string;
    hydHigh?: number;
    /** 第 201 轮：礼包已购次数，键是 tab（'0' 军备礼包 / '1' 战备礼包）-> giftId -> 次数 */
    gift?: Record<string, Record<string, number>>;
    /** 第 256 轮：战备通行证（ZhanQianPassData）普通轨已领档位 id */
    passClaim?: number[];
    /** 第 256 轮：本轮已买的活跃度点数（2149），计入 2147 的 count */
    passBuy?: number;
}

function emptyState(anchor?: number): ZqState {
    return { anchor, sign: [] };
}

export function zqStateOf(p: PlayerRecord | null | undefined, now = Date.now()): ZqState {
    const win = zqWindow(now);
    if (!p) return emptyState(win.start);
    let st = p.zhanQian;
    if (!st || st.anchor !== win.start) {
        st = emptyState(win.start);
        p.zhanQian = st;
    }
    st.sign = st.sign ?? [];
    return st;
}

/** QDInfo（2141）：客户端只读 loginDays 和 awards[].qdIndex/state。 */
export function zqSignPayload(p: PlayerRecord | null | undefined, now = Date.now()) {
    const st = zqStateOf(p, now);
    const win = zqWindow(now);
    const signed = new Set(st.sign ?? []);
    const awards = zqRows().map((r) => {
        const id = strOf(r.id);
        const day = intOf(r.day, 0);
        let state = 1;
        if (signed.has(id)) state = 3;
        else if (day === win.day) state = 2;
        else if (day < win.day) state = 6;
        return { qdIndex: day, state };
    });
    return {
        loginDays: win.day,
        difday: win.day,
        awards: awards.length ? awards : [{ qdIndex: 1, state: 2 }],
        leiJiAwards: [] as { id: string; state: number }[],
        hdEndTime: String(win.end),
    };
}

export interface ZqClaimResult {
    ok: boolean;
    reason?: string;
    id: string;
    strs: string[];
    grants: [string, number][];
}

/** 2142：领今天或补签过去（day <= 今天）。strs 必须是 ZhanQianSignData.id。 */
export function zqClaim(p: PlayerRecord | null | undefined, idRaw: unknown, now = Date.now()): ZqClaimResult {
    const id = strOf(idRaw);
    const empty: ZqClaimResult = { ok: false, reason: 'no-player', id, strs: [], grants: [] };
    if (!p) return empty;
    const row = zqRowOf(id);
    if (!row) return { ...empty, reason: 'unknown-id' };
    const st = zqStateOf(p, now);
    const win = zqWindow(now);
    if ((st.sign ?? []).includes(id)) return { ...empty, reason: 'already' };
    if (intOf(row.day, 0) > win.day) return { ...empty, reason: 'future' };
    st.sign = [...(st.sign ?? []), id];
    return { ok: true, id, strs: [id], grants: zqItems(row.item) };
}

/** GM 测试钩子：清空本轮签到台账。 */
export function zqReset(p: PlayerRecord | null | undefined): number {
    if (!p) return 0;
    const old = p.zhanQian?.sign?.length ?? 0;
    p.zhanQian = { anchor: zqWindow().start, sign: [] };
    return old;
}

/* ============================================================================
 * 第 201 轮：团本战备（ZhanQian 任务与礼包，2143 / 2144 / 2145 / 2146）
 *
 *  2143  -                            -> RobotAccepttask  任务面板（按 ZhanQianTaskData 全 13 条）
 *  2144  IntStrMsg{intValue:type,strValue:id} -> RobotAccepttask  领任务奖励
 *  2145  IntMsg{it:tab}               -> IntStrMsgList    礼包列表（tab0=ZhanQianGift2Data / tab1=ZhanQianGift1Data）
 *  2146  IntStrMsg{intValue:type,strValue:id} -> IntMsg   买礼包
 *
 * 客户端契约（client-hot/TeamFbTaskView.ts / TeamFbTaskItem.ts / TeamFbLiBaoView.ts）：
 *  - 2143 的 robotTask 行是 Accepttask{id,status,list}；TeamFbTaskView.updateInfo 用
 *    ZhanQianTaskData[ id ].type 过滤当前页签，按 status 排序（2 可领 > 1 进行中 > 3 已领）。
 *  - 2144 成功后客户端弹奖励面板，再自己发一次 2143 刷新，所以 2144 的 body 必须是新的
 *    全量 RobotAccepttask（不是单行）。
 *  - 2145 的 list 行是 IntStrMsg{strValue:礼包 id, intValue:已购次数}；客户端
 *    showPanelData 用 buyNum 与 intValue 算 status（0 已售罄 / 1 可买 / 2 免费领 / 3 已售罄）。
 *  - 2146 的 tab0 走货币购买，tab1 只在 currPrice==0（免费礼包）时才由客户端发帧，
 *    付费档走 sendRechargeById 的充值链路，服务端收不到（见诚实边界）。
 *
 * 诚实边界：
 *  - 只实现有真实台账的条件族：F_HdSign（本活动签到）、F_KillMonsterByTid（击杀台账）、
 *    F_KillMonsterMType（按 MonsterData.mainType 计次）、F_Hyd（当日活跃度 / 累计活跃度）。
 *    F_ArtifactCore / F_BaoShiRefine / F_ArtifactLv / F_EquipYsPut / F_EquipOneOf 这五族
 *    本服没有对应模型，进度恒 0（不编造进度，也不给「可领」状态）。
 *  - 累计活跃度（F_Hyd 且 day=0）用「当日值创新高即累加」估算：每次读面板或领奖时
 *    比较 hyStateOf(p).day 与记录的高水位，高出部分计入 hydSum。跨日会重置高水位，
 *    因此只统计「被读到过的增量」，属于真实事件的下界而不是精确总量。
 *  - tab1 付费礼包（currPrice>0）服务端一律拒绝（reason=paid）：没有支付回调就无法
 *    证明购买，宁可让玩家充值链路走不通，也不凭空发奖。
 * ==========================================================================*/

import { hyStateOf } from './springdaily.ts';

export interface ZqTaskRow {
    id: string;
    dec: string;
    cond: string;
    pars: string;
    awards: [string, number][];
    type: number;
    day: number;
    blink: string;
}

export interface ZqGiftRow {
    /** tab：0 = 军备礼包（ZhanQianGift2Data，货币购买）/ 1 = 战备礼包（ZhanQianGift1Data，充值） */
    tab: number;
    id: string;
    moneyType: string;
    giftId: string;
    oldPrice: number;
    currPrice: number;
    buyNum: number;
    awards: [string, number][];
    describe: string;
}

/** UTC+8 日切键，与 zgzl / 客户端每日倒计时同口径。 */
export function zqtDayKey(now = Date.now()): string {
    return new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
}

export function zqtTasks(): ZqTaskRow[] {
    return readTable('ZhanQianTaskData')
        .filter((r) => strOf(r.ID).length > 0)
        .map((r) => ({
            id: strOf(r.ID).trim(),
            dec: strOf(r.dec),
            cond: strOf(r.finishCondition).trim(),
            pars: strOf(r.finishConditionPars).trim(),
            awards: zqItems(r.awards),
            type: intOf(r.type, 1),
            day: intOf(r.day, 1),
            blink: strOf(r.blink),
        }));
}

export function zqtTaskOf(idRaw: unknown): ZqTaskRow | null {
    const id = strOf(idRaw).trim();
    return zqtTasks().find((t) => t.id === id) ?? null;
}

function zqtGiftTable(tab: number): string {
    return tab === 0 ? 'ZhanQianGift2Data' : 'ZhanQianGift1Data';
}

export function zqtGiftRows(tabRaw: unknown): ZqGiftRow[] {
    const tab = intOf(tabRaw, -1);
    if (tab !== 0 && tab !== 1) return [];
    const name = zqtGiftTable(tab);
    return readTable(name)
        .filter((r) => strOf(r.id).trim().length > 0)
        .map((r) => ({
            tab,
            id: strOf(r.id).trim(),
            moneyType: strOf(r.moneyType).trim(),
            giftId: strOf(r.giftId).trim(),
            oldPrice: intOf(r.oldPrice, 0),
            currPrice: intOf(r.currPrice, 0),
            buyNum: intOf(r.buyNum, 0),
            awards: zqItems(r.awards),
            describe: strOf(r.describe),
        }));
}

export function zqtGiftOf(tabRaw: unknown, idRaw: unknown): ZqGiftRow | null {
    const id = strOf(idRaw).trim();
    return zqtGiftRows(tabRaw).find((g) => g.id === id) ?? null;
}

/** 取（并按日 / 按窗口）初始化任务台账。 */
function zqtEnsure(p: PlayerRecord, now = Date.now()): ZqState {
    const st = zqStateOf(p, now);
    const dk = zqtDayKey(now);
    if (st.day !== dk) {
        st.day = dk;
        st.dayClaim = [];
        st.kills = {};
        st.mtype = {};
        st.quality = {};
        st.hydHigh = 0;
    }
    st.dayClaim = st.dayClaim ?? [];
    st.seasonClaim = st.seasonClaim ?? [];
    st.kills = st.kills ?? {};
    st.killsAll = st.killsAll ?? {};
    st.mtype = st.mtype ?? {};
    st.mtypeAll = st.mtypeAll ?? {};
    st.quality = st.quality ?? {};
    st.qualityAll = st.qualityAll ?? {};
    st.gift = st.gift ?? {};
    return st;
}

/** 累计活跃度：当日值创新高即把增量计入 hydSum（真实事件的下界）。 */
export function zqtHydTick(p: PlayerRecord | null | undefined, now = Date.now()): number {
    if (!p) return 0;
    const st = zqtEnsure(p, now);
    const today = Math.max(0, intOf(hyStateOf(p, now).day, 0));
    const high = Math.max(0, intOf(st.hydHigh, 0));
    if (today > high) {
        st.hydSum = Math.max(0, intOf(st.hydSum, 0)) + (today - high);
        st.hydHigh = today;
    }
    st.hydSum = Math.max(0, intOf(st.hydSum, 0));
    return st.hydSum;
}

function zqtTodaySignId(p: PlayerRecord, now: number): string {
    const win = zqWindow(now);
    const row = zqRows().find((r) => intOf(r.day, 0) === win.day);
    return row ? strOf(row.id).trim() : '';
}

/** 任务进度：只对有台账的条件族返回真实值，其余恒 0。 */
export function zqtProgress(p: PlayerRecord, row: ZqTaskRow, now = Date.now()): { cur: number; target: number } {
    const st = zqtEnsure(p, now);
    const daily = row.day === 1;
    const pars = row.pars;
    const tail = (() => {
        const i = pars.lastIndexOf(',');
        return i >= 0 ? intOf(pars.slice(i + 1).trim(), 0) : intOf(pars, 0);
    })();
    if (row.cond === 'F_HdSign') {
        const target = Math.max(1, tail || 1);
        const todayId = zqtTodaySignId(p, now);
        const signed = todayId.length > 0 && (st.sign ?? []).includes(todayId);
        return { cur: signed ? 1 : 0, target };
    }
    if (row.cond === 'F_KillMonsterByTid') {
        const target = Math.max(1, tail || 1);
        const tids = (() => {
            const i = pars.lastIndexOf(',');
            return (i >= 0 ? pars.slice(0, i) : pars).split('#').map((s) => s.trim()).filter((s) => s.length > 0);
        })();
        const src = daily ? st.kills ?? {} : st.killsAll ?? {};
        const cur = tids.reduce((n, t) => n + Math.max(0, intOf(src[t], 0)), 0);
        return { cur, target };
    }
    if (row.cond === 'F_KillMonsterMType') {
        const parts = pars.split(',');
        const mt = strOf(parts[0]).trim();
        const target = Math.max(1, intOf(parts[1], 0) || 1);
        const src = daily ? st.mtype ?? {} : st.mtypeAll ?? {};
        return { cur: Math.max(0, intOf(src[mt], 0)), target };
    }
    if (row.cond === 'F_Hyd') {
        const target = Math.max(1, intOf(pars, 0) || 1);
        if (daily) return { cur: Math.max(0, intOf(hyStateOf(p, now).day, 0)), target };
        return { cur: zqtHydTick(p, now), target };
    }
    // 无模型的五族（神器核心 / 宝石洗练 / 神器等级 / 深渊套装 / 埃辛诺斯套装）
    return { cur: 0, target: Math.max(1, tail || 1) };
}

export function zqtStatus(p: PlayerRecord, row: ZqTaskRow, now = Date.now()): number {
    const st = zqtEnsure(p, now);
    const claimed = row.day === 1 ? st.dayClaim ?? [] : st.seasonClaim ?? [];
    if (claimed.includes(row.id)) return 3;
    const pr = zqtProgress(p, row, now);
    return pr.cur >= pr.target ? 2 : 1;
}

/** 2143：全量 RobotAccepttask（客户端按 ZhanQianTaskData.type 自己过滤页签）。 */
export function zqtPanel(p: PlayerRecord | null | undefined, now = Date.now()) {
    if (!p) return { robotTask: [] as { id: string; status: number; list: { it1: number; it2: number }[] }[] };
    zqtHydTick(p, now);
    const rows = zqtTasks().map((row) => {
        const pr = zqtProgress(p, row, now);
        // TeamFbTaskItem 读 list[0].it2 作为当前进度（目标由 getTaskConditions 反解），旧实现把 it1/it2 写反。
        return { id: row.id, status: zqtStatus(p, row, now), list: [{ it1: pr.target, it2: pr.cur }] };
    });
    return { robotTask: rows };
}

export interface ZqtClaimResult {
    ok: boolean;
    reason?: string;
    id: string;
    awards: [string, number][];
    panel?: { robotTask: { id: string; status: number; list: { it1: number; it2: number }[] }[] };
}

export function zqtClaim(p: PlayerRecord | null | undefined, idRaw: unknown, typeRaw?: unknown, now = Date.now()): ZqtClaimResult {
    const id = strOf(idRaw).trim();
    const empty: ZqtClaimResult = { ok: false, reason: 'no-player', id, awards: [] };
    if (!p) return empty;
    const row = zqtTaskOf(id);
    if (!row) return { ...empty, reason: 'unknown-id' };
    if (typeRaw !== undefined && typeRaw !== null && strOf(typeRaw).trim().length > 0 && intOf(typeRaw, -1) !== row.type) {
        return { ...empty, reason: 'bad-type' };
    }
    const st = zqtEnsure(p, now);
    const claimed = row.day === 1 ? st.dayClaim ?? [] : st.seasonClaim ?? [];
    if (claimed.includes(id)) return { ...empty, reason: 'already' };
    const pr = zqtProgress(p, row, now);
    if (pr.cur < pr.target) return { ...empty, reason: 'not-ready' };
    if (row.day === 1) st.dayClaim = [...claimed, id];
    else st.seasonClaim = [...claimed, id];
    return { ok: true, id, awards: row.awards, panel: zqtPanel(p, now) };
}

export function zqtGiftBought(p: PlayerRecord | null | undefined, tab: number, idRaw: unknown): number {
    if (!p) return 0;
    const id = strOf(idRaw).trim();
    const g = p.zhanQian?.gift?.[String(tab)];
    return Math.max(0, intOf(g?.[id], 0));
}

/** 2145：礼包列表（tab0 军备礼包 / tab1 战备礼包；其它 tab 回空列表）。 */
export function zqtGiftList(p: PlayerRecord | null | undefined, tabRaw: unknown): { list: { strValue: string; intValue: number }[] } {
    const tab = intOf(tabRaw, -1);
    const rows = zqtGiftRows(tab);
    return { list: rows.map((g) => ({ strValue: g.id, intValue: zqtGiftBought(p, tab, g.id) })) };
}

export interface ZqtGiftResult {
    ok: boolean;
    reason?: string;
    id: string;
    awards: [string, number][];
    costCur: string;
    cost: number;
    count: number;
}

export function zqtGiftBuy(p: PlayerRecord | null | undefined, tabRaw: unknown, idRaw: unknown, now = Date.now()): ZqtGiftResult {
    const id = strOf(idRaw).trim();
    const empty: ZqtGiftResult = { ok: false, reason: 'no-player', id, awards: [], costCur: '', cost: 0, count: 0 };
    if (!p) return empty;
    const tab = intOf(tabRaw, -1);
    const g = zqtGiftOf(tab, id);
    if (!g) return { ...empty, reason: 'unknown-id' };
    const st = zqtEnsure(p, now);
    const bucket = { ...(st.gift?.[String(tab)] ?? {}) };
    const bought = Math.max(0, intOf(bucket[g.id], 0));
    if (g.buyNum >= 0 && bought >= g.buyNum) return { ...empty, reason: 'sold-out' };
    // tab1（充值礼包）：只有 currPrice==0 的免费档能由服务端直接发；付费档没有支付回调，拒绝。
    if (tab === 1 && g.currPrice > 0) return { ...empty, reason: 'paid' };
    const costCur = g.moneyType;
    const cost = Math.max(0, g.currPrice);
    if (cost > 0 && costCur.length > 0) {
        const wallets = { ...(p.wallets ?? {}) };
        const has = Math.max(0, intOf(wallets[costCur], 0));
        if (has < cost) return { ...empty, reason: 'no-money' };
        wallets[costCur] = has - cost;
        p.wallets = wallets;
    }
    bucket[g.id] = bought + 1;
    st.gift = { ...(st.gift ?? {}), [String(tab)]: bucket };
    return { ok: true, id: g.id, awards: g.awards, costCur, cost, count: bought + 1 };
}

/** 击杀钩子：同时记 tid 与 mainType 的「当日 / 本轮」次数（供 4 个条件族取数）。 */
export function zqtOnKill(p: PlayerRecord | null | undefined, tIdRaw: unknown, mainTypeRaw: unknown, now = Date.now(), qualityRaw?: unknown): number {
    if (!p) return 0;
    const tid = strOf(tIdRaw).trim();
    if (tid.length === 0) return 0;
    const mt = strOf(mainTypeRaw).trim();
    const q = strOf(qualityRaw).trim();
    const st = zqtEnsure(p, now);
    const add = (m: Record<string, number> | undefined, key: string) => {
        const o = m ?? {};
        o[key] = Math.max(0, intOf(o[key], 0)) + 1;
        return o;
    };
    st.kills = add(st.kills, tid);
    st.killsAll = add(st.killsAll, tid);
    if (mt.length > 0) {
        st.mtype = add(st.mtype, mt);
        st.mtypeAll = add(st.mtypeAll, mt);
    }
    if (q.length > 0) {
        st.quality = add(st.quality, q);
        st.qualityAll = add(st.qualityAll, q);
    }
    return st.kills[tid];
}


// ---- 第 256 轮：2147/2148/2149 战备通行证（ZhanQianPassData 20 档 · FundInfo）----
//
// 数据源（全在仓库内）：server/data/config/ZhanQianPassData.txt
//   hdr = id|type|conditionPara|rewards|superRewards|index|verNum，20 条数据行，conditionPara 50..1500；
//   rewards/superRewards 形如 'I0010069,2' 或 'I0010069,5;10202,100'（走 zqItems 解析）。
//   单价：ZhanQianConstData.buyHuoYueDu = '5,1' ⇒ 1 点活跃度 = 5 绑金（客户端 SpringBuyVitDlg 同口径）。
//
// count（当前活跃度）口径：复用 zqtHydTick 的「累计活跃度」+ 本轮已买点数（st.passBuy）。
//   为什么不新造计数：zqtHydTick 已经按「当日活跃度创新高即累加增量」记账（第 201 轮），
//   F_Hyd 任务族（战备任务）就在用它；2147 的 count 与战备任务进度同源，玩家看到的两个数字才自洽。
//
// 诚实边界（R5）：
//   ① 高级轨（it2=1）无购买通道 —— 客户端 TeamFbPassView.rechargeId = '4184'，而 server/data/config/
//      RechargeData.txt 496 行里没有任何一列的 '4184'（全表实测 0 命中）⇒ 本地模拟充值台账
//      （RcState.orders[].rechargeId）永远不可能产生「已购通行证」凭据。所以 status 恒 0（未购），
//      2148 的 it2=1 一律回 -1 并记日志，绝不伪造「已购高级轨」或「高级轨可领」。
//   ② 客户端 getReward(t,i) 只发 {it1:-1, it2:track}，档位 id 被丢弃 ⇒ 2148 只能「该轨一次领完所有达标未领档」。
//   ③ 因为 status 恒 0，客户端 SpringBuyVitDlg（2149 的唯一入口）在本仓不会被点开 ⇒ 2148/2149 属
//      「协议层可用 + 服务端真扣真发」，客户端可达性受限，见 docs/status.md 第 256 轮。

export interface ZqPassRow {
    id: number;
    /** conditionPara：解锁该档所需的累计活跃度 */
    need: number;
    /** index：面板排序位 */
    index: number;
    verNum: number;
    rewards: [string, number][];
    superRewards: [string, number][];
}

export function zqPassRows(): ZqPassRow[] {
    return readTable('ZhanQianPassData')
        .filter((r) => intOf(r.id, 0) > 0 && intOf(r.conditionPara, 0) > 0)
        .map((r) => ({
            id: intOf(r.id, 0),
            need: intOf(r.conditionPara, 0),
            index: intOf(r.index, intOf(r.id, 0)),
            verNum: intOf(r.verNum, 0),
            rewards: zqItems(r.rewards),
            superRewards: zqItems(r.superRewards),
        }))
        .sort((a, b) => a.index - b.index || a.id - b.id);
}

/** 2148/2149 落账用的状态扩展（挂在 ZqState 上，窗口切换时随整份状态重置）。 */
function zqPassState(p: PlayerRecord, now: number): ZqState {
    const st = zqStateOf(p, now);
    st.passClaim = st.passClaim ?? [];
    st.passBuy = Math.max(0, intOf(st.passBuy, 0));
    return st;
}

/** 当前活跃度 = 累计活跃度（真实事件派生）+ 本轮已买点数。 */
export function zqPassCount(p: PlayerRecord | null | undefined, now = Date.now()): number {
    if (!p) return 0;
    const st = zqPassState(p, now);
    return Math.max(0, zqtHydTick(p, now)) + st.passBuy;
}

/** 高级轨是否已购：本仓无购买通道（RechargeData 无 4184 档），恒 false —— 见顶部诚实边界①。 */
export function zqPassBought(_p: PlayerRecord | null | undefined): boolean {
    return false;
}

/** 2147：FundInfo{status,type,count,list[{it1,it2,it3}]}；it1=档位 id，it2=普通轨状态，it3=高级轨（恒 0 未达）。 */
export function zqPassPayload(p: PlayerRecord | null | undefined, now = Date.now()) {
    const count = zqPassCount(p, now);
    const claimed = new Set((p ? zqPassState(p, now).passClaim : []) ?? []);
    const list = zqPassRows().map((row) => ({
        it1: row.id,
        it2: claimed.has(row.id) ? 2 : count >= row.need ? 1 : 0,
        it3: 0,
    }));
    return { status: zqPassBought(p) ? 1 : 0, type: 1, count, list };
}

export interface ZqPassClaimResult {
    ok: boolean;
    reason?: string;
    /** 最后一次发放的档位 id（IntStrs.id），无则 0 */
    id: number;
    strs: string[];
    items: [string, number][];
    /** 是否因高级轨被拒（调用方据此写 no-recharge 日志） */
    superTrack: boolean;
    panel: { status: number; type: number; count: number; list: { it1: number; it2: number; it3: number }[] };
}

/** 2148：track=0 普通轨一次领完所有达标未领档；track=1（高级轨）无购买通道 ⇒ 拒绝。 */
export function zqPassClaim(p: PlayerRecord | null | undefined, it1Raw: unknown, it2Raw: unknown, now = Date.now()): ZqPassClaimResult {
    const track = intOf(it2Raw, 0);
    const empty: ZqPassClaimResult = {
        ok: false, reason: 'no-player', id: 0, strs: [], items: [], superTrack: track === 1,
        panel: { status: 0, type: 1, count: 0, list: [] },
    };
    if (!p) return empty;
    const st = zqPassState(p, now);
    const panel = zqPassPayload(p, now);
    if (track !== 0) return { ...empty, reason: 'no-super', panel };
    const oneId = intOf(it1Raw, -1);
    if (track === 0 && oneId >= 0) {
        // 客户端固定发 it1=-1（档位 id 被丢弃）；带具体 id 的调用方只有探针/GM，按「该档优先」收窄。
        const one = zqPassRows().find((r) => r.id === oneId);
        if (!one) return { ...empty, reason: 'unknown-id', panel };
        if (st.passClaim.includes(one.id)) return { ...empty, reason: 'already', panel };
        if (panel.count < one.need) return { ...empty, reason: 'not-ready', panel };
        st.passClaim = [...st.passClaim, one.id];
        return { ok: true, id: one.id, strs: [String(one.id)], items: one.rewards, superTrack: false, panel: zqPassPayload(p, now) };
    }
    const rows = zqPassRows();
    const claimed = new Set(st.passClaim);
    const ready = rows.filter((r) => !claimed.has(r.id) && panel.count >= r.need);
    if (ready.length === 0) return { ...empty, reason: 'nothing', panel };
    const items: [string, number][] = [];
    for (const r of ready) {
        st.passClaim = [...st.passClaim, r.id];
        for (const [tid, n] of r.rewards) items.push([tid, n]);
    }
    return {
        ok: true, id: ready[ready.length - 1].id, strs: ready.map((r) => String(r.id)), items,
        superTrack: false, panel: zqPassPayload(p, now),
    };
}

export interface ZqPassBuyResult {
    ok: boolean;
    reason?: string;
    /** 本次买到的点数 */
    points: number;
    /** 扣掉的绑金（p.gold） */
    cost: number;
    count: number;
    /** 封顶后的最终活跃度（用于日志/探针） */
    max: number;
}

/** 2149：it = 要买的活跃度点数；1 点 = ZhanQianConstData.buyHuoYueDu 首位（实测 5）绑金，封顶到末档 conditionPara。 */
export function zqPassBuy(p: PlayerRecord | null | undefined, pointsRaw: unknown, now = Date.now()): ZqPassBuyResult {
    const rows = zqPassRows();
    const cap = rows.length > 0 ? rows[rows.length - 1].need : 0;
    const empty: ZqPassBuyResult = { ok: false, reason: 'no-player', points: 0, cost: 0, count: 0, max: cap };
    if (!p) return empty;
    const st = zqPassState(p, now);
    if (cap <= 0) return { ...empty, reason: 'no-config' };
    const per = Math.max(1, intOf(String(zqConst('buyHuoYueDu') || '').split(',')[0], 1));
    const count = zqPassCount(p, now);
    if (count >= cap) return { ...empty, reason: 'max', count, max: cap };
    let want = intOf(pointsRaw, 0);
    if (want <= 0) return { ...empty, reason: 'bad-points', count, max: cap };
    if (count + want > cap) want = cap - count;
    const cost = want * per;
    const gold = Math.max(0, intOf(p.gold, 0));
    if (gold < cost) return { ...empty, reason: 'gold', points: want, cost, count, max: cap };
    p.gold = gold - cost;
    addDiamondSpent(p, cost);
    st.passBuy += want;
    return { ok: true, points: want, cost, count: zqPassCount(p, now), max: cap };
}

/** GM 测试钩子：只清任务/礼包台账，保留签到记录。 */
export function zqtReset(p: PlayerRecord | null | undefined, now = Date.now()): number {
    if (!p) return 0;
    // r318 Stage 2b：`now` 可注入 —— 否则探针用固定 NOW 造状态、这里却按真实时钟取窗口，
    // 一过 14 天战前签到窗口边界（同一段 NOW 与今天的窗口不同）就会把状态当成跨窗重置，
    // 表现为「zqtReset 返回 0 / 签到记录丢失」的假红（r318 实测：UTC 零点边界前后结论翻转）。
    const st = zqStateOf(p, now);
    let n = (st.dayClaim?.length ?? 0) + (st.seasonClaim?.length ?? 0) + Object.keys(st.gift ?? {}).length;
    st.dayClaim = [];
    st.seasonClaim = [];
    st.kills = {};
    st.killsAll = {};
    st.mtype = {};
    st.mtypeAll = {};
    st.quality = {};
    st.qualityAll = {};
    st.gift = {};
    st.hydSum = 0;
    st.hydHigh = 0;
    n += (st.passClaim?.length ?? 0) > 0 || (st.passBuy ?? 0) > 0 ? 1 : 0;
    st.passClaim = [];
    st.passBuy = 0;
    return n;
}
