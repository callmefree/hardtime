/**
 * 第208轮：半周年任务 1887 / 1888 / 1889
 *
 *  1887  -          -> RobotAccepttask  全量任务面板（HalfYearTaskData 54 条真配置）
 *  1888  IntStrMsg  -> RobotAccepttask  领取 {intValue:type, strValue:id}
 *  1889  （推送）    -> Accepttask       单行进度/状态更新
 *
 * 配置契约（server/data/config/HalfYearTaskData.txt）：
 *  - 表头 id / dec / finishCondition / finishConditionPars / awards / type / day / verNum / blink；
 *    54 条数据行 = 27 个任务 × verNum 0/1（两套版本各一份，id 1..27 与 1001..1027）。
 *  - day=1 为每日任务（UTC+8 日切，dayClaim/当日计数重置）；day=0 为活动累计任务
 *    （allClaim/累计计数跨日保留）。客户端 HalfYearTaskItem 只认 status 1/2/3：
 *    1 未完成、2 可领取、3 已领取。
 *
 * 诚实边界（本轮只接有真实事件源的条件族）：
 *  - 已接：F_HdSign（halfyear 签到台账）、F_Hyd（halfyear 战令积分，按日高水位取增量）、
 *    F_GetItem / F_CostItem（道具获得/消耗中心钩子，按 tempId 计数）、
 *    F_CopyMapSucc（maybeFubenClear 真实通关）、F_Advert（497 广告领取成功）、
 *    F_KillMonsterMType（onMonsterDead 的 MonsterData.mainType）。
 *  - 未接：F_CostCoin / F_CostBindGold / F_Finish_Huozhan / F_ShopItem / F_GuildJXCount /
 *    F_EquipForgeNum / F_Upgrade_XunLianY / F_ArtifactCore / F_BaoShiRefine /
 *    F_KillMonsterByQuality / F_ArenaChallengeNum / F_CqTianfuCount / F_ActivateCard。
 *    这些族没有活动期台账（或没有可判定的目标），进度恒 0，绝不编造。
 *  - 活动窗口 banzhounian_huodong 已过期；与既有 1887 桩一致，面板本身不按窗口拦截
 *    （客户端只在活动开启时请求，服务端保证直接发帧也能返回结构合法数据）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { hyStateOf } from '../../activity/halfyear.ts';

const SEP = String.fromCharCode(96);

type Row = Record<string, string>;
let cache: Row[] | null = null;

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
    if (name === 'HalfYearTaskData' && cache) return cache;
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
    if (name === 'HalfYearTaskData') cache = rows;
    return rows;
}

function intOf(v: unknown, fallback: number): number {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) ? n : fallback;
}

function strOf(v: unknown): string {
    return String(v ?? '').trim();
}

/** awards 列：'I0120068,20' 或 'I1,2;I2,3'。 */
function parseAwards(raw: unknown): [string, number][] {
    const out: [string, number][] = [];
    for (const seg of strOf(raw).split(';')) {
        const parts = seg.split(',');
        const id = strOf(parts[0]);
        const n = Math.max(0, intOf(parts[1], 0));
        if (id.length > 0 && n > 0) out.push([id, n]);
    }
    return out;
}

export interface HyTaskRow {
    id: string;
    dec: string;
    cond: string;
    pars: string;
    awards: [string, number][];
    type: number;
    day: number;
    verNum: number;
    blink: string;
}

export function hytTasks(): HyTaskRow[] {
    return readTable('HalfYearTaskData')
        .filter((r) => strOf(r.id).length > 0 && intOf(r.verNum, 0) === 0)
        .map((r) => ({
            id: strOf(r.id),
            dec: strOf(r.dec),
            cond: strOf(r.finishCondition),
            pars: strOf(r.finishConditionPars),
            awards: parseAwards(r.awards),
            type: intOf(r.type, 1),
            day: intOf(r.day, 1),
            verNum: intOf(r.verNum, 0),
            blink: strOf(r.blink),
        }));
}

export function hytTaskOf(idRaw: unknown): HyTaskRow | null {
    const id = strOf(idRaw);
    return hytTasks().find((t) => t.id === id) ?? null;
}

/** UTC+8 日切键，与 zgzl / zqt / 客户端每日倒计时同口径。 */
export function hytDayKey(now = Date.now()): string {
    return new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
}

export interface HyTaskState {
    /** 最近一次访问的 UTC+8 日切键 */
    day?: string;
    /** 当日任务已领 id（day=1） */
    dayClaim?: string[];
    /** 累计任务已领 id（day=0） */
    allClaim?: string[];
    /** 当日获得道具计数：tempId -> n */
    get?: Record<string, number>;
    /** 活动累计获得道具计数 */
    getAll?: Record<string, number>;
    /** 当日消耗道具计数 */
    cost?: Record<string, number>;
    /** 活动累计消耗道具计数 */
    costAll?: Record<string, number>;
    /** 当日副本通关次数 */
    copy?: number;
    /** 活动累计副本通关次数 */
    copyAll?: number;
    /** 当日签到次数（lane 0 真实签到成功） */
    sign?: number;
    /** 活动累计签到次数 */
    signAll?: number;
    /** 当日广告领取次数 */
    ad?: number;
    /** 活动累计广告领取次数 */
    adAll?: number;
    /** 当日按 mainType 击杀计数 */
    mtype?: Record<string, number>;
    /** 活动累计按 mainType 击杀计数 */
    mtypeAll?: Record<string, number>;
    /** 战令积分日高水位（用于把累计积分拆成当日增量） */
    hydHigh?: number;
    /** 当日活跃度增量 */
    hydToday?: number;
    /** 活动累计活跃度增量 */
    hydSum?: number;
}

/** 取（并按 UTC+8 日切初始化）任务台账。 */
export function hytEnsure(p: PlayerRecord, now = Date.now()): HyTaskState {
    const st = (p.hyTask ??= {});
    const dk = hytDayKey(now);
    if (st.day !== dk) {
        st.day = dk;
        st.dayClaim = [];
        st.get = {};
        st.cost = {};
        st.copy = 0;
        st.sign = 0;
        st.ad = 0;
        st.mtype = {};
        st.hydToday = 0;
        st.hydHigh = Math.max(0, intOf(hyStateOf(p).passCount, 0));
    }
    st.dayClaim = st.dayClaim ?? [];
    st.allClaim = st.allClaim ?? [];
    st.get = st.get ?? {};
    st.getAll = st.getAll ?? {};
    st.cost = st.cost ?? {};
    st.costAll = st.costAll ?? {};
    st.copy = Math.max(0, intOf(st.copy, 0));
    st.copyAll = Math.max(0, intOf(st.copyAll, 0));
    st.sign = Math.max(0, intOf(st.sign, 0));
    st.signAll = Math.max(0, intOf(st.signAll, 0));
    st.ad = Math.max(0, intOf(st.ad, 0));
    st.adAll = Math.max(0, intOf(st.adAll, 0));
    st.mtype = st.mtype ?? {};
    st.mtypeAll = st.mtypeAll ?? {};
    st.hydHigh = Math.max(0, intOf(st.hydHigh, 0));
    st.hydToday = Math.max(0, intOf(st.hydToday, 0));
    st.hydSum = Math.max(0, intOf(st.hydSum, 0));
    return st;
}

/** 累计活跃度：战令积分创新高时把增量同时计入当日与活动累计（真实事件的下界）。 */
export function hytHydTick(p: PlayerRecord | null | undefined, now = Date.now()): { today: number; sum: number } {
    if (!p) return { today: 0, sum: 0 };
    const st = hytEnsure(p, now);
    const cur = Math.max(0, intOf(hyStateOf(p).passCount, 0));
    const high = Math.max(0, intOf(st.hydHigh, 0));
    if (cur > high) {
        const add = cur - high;
        st.hydToday = Math.max(0, intOf(st.hydToday, 0)) + add;
        st.hydSum = Math.max(0, intOf(st.hydSum, 0)) + add;
        st.hydHigh = cur;
    }
    return { today: Math.max(0, intOf(st.hydToday, 0)), sum: Math.max(0, intOf(st.hydSum, 0)) };
}

function tailInt(pars: string): number {
    const i = pars.lastIndexOf(',');
    return i >= 0 ? intOf(pars.slice(i + 1), 0) : intOf(pars, 0);
}

function headStr(pars: string): string {
    const i = pars.indexOf(',');
    return (i >= 0 ? pars.slice(0, i) : pars).trim();
}

export interface HytProgress {
    cur: number;
    target: number;
    daily: boolean;
}

/** 任务进度：只对有真实台账的条件族返回真值，其余恒 0。 */
export function hytProgress(p: PlayerRecord, row: HyTaskRow, now = Date.now()): HytProgress {
    const st = hytEnsure(p, now);
    const daily = row.day === 1;
    const pars = row.pars;
    if (row.cond === 'F_HdSign') {
        const target = Math.max(1, intOf(headStr(pars), 1) || 1);
        return { cur: daily ? st.sign ?? 0 : st.signAll ?? 0, target, daily };
    }
    if (row.cond === 'F_Hyd') {
        const t = hytHydTick(p, now);
        return { cur: daily ? t.today : t.sum, target: Math.max(1, intOf(pars, 1)), daily };
    }
    if (row.cond === 'F_GetItem') {
        const id = headStr(pars);
        const src = daily ? st.get ?? {} : st.getAll ?? {};
        return { cur: Math.max(0, intOf(src[id], 0)), target: Math.max(1, tailInt(pars)), daily };
    }
    if (row.cond === 'F_CostItem') {
        const id = headStr(pars);
        const src = daily ? st.cost ?? {} : st.costAll ?? {};
        return { cur: Math.max(0, intOf(src[id], 0)), target: Math.max(1, tailInt(pars)), daily };
    }
    if (row.cond === 'F_CopyMapSucc') {
        return { cur: daily ? st.copy ?? 0 : st.copyAll ?? 0, target: Math.max(1, tailInt(pars)), daily };
    }
    if (row.cond === 'F_Advert') {
        return { cur: daily ? st.ad ?? 0 : st.adAll ?? 0, target: Math.max(1, intOf(pars, 1)), daily };
    }
    if (row.cond === 'F_KillMonsterMType') {
        const mt = headStr(pars);
        const src = daily ? st.mtype ?? {} : st.mtypeAll ?? {};
        return { cur: Math.max(0, intOf(src[mt], 0)), target: Math.max(1, tailInt(pars)), daily };
    }
    return { cur: 0, target: Math.max(1, tailInt(pars) || 1), daily };
}

export function hytStatus(p: PlayerRecord, row: HyTaskRow, now = Date.now()): number {
    const st = hytEnsure(p, now);
    const claimed = row.day === 1 ? st.dayClaim ?? [] : st.allClaim ?? [];
    if (claimed.includes(row.id)) return 3;
    const pr = hytProgress(p, row, now);
    return pr.cur >= pr.target ? 2 : 1;
}

export interface HytRowPayload {
    id: string;
    status: number;
    list: { it1: number; it2: number }[];
}

export function hytRow(p: PlayerRecord | null | undefined, idRaw: unknown, now = Date.now()): HytRowPayload | null {
    if (!p) return null;
    const row = hytTaskOf(idRaw);
    if (!row) return null;
    const pr = hytProgress(p, row, now);
    // 客户端 HalfYearTaskItem 读 list[0].it2 作为当前进度，目标由 getTaskConditions(配置) 反解。
    return { id: row.id, status: hytStatus(p, row, now), list: [{ it1: pr.target, it2: pr.cur }] };
}

/** 1887：全量 RobotAccepttask（客户端按 type 自己分页签）。 */
export function hytPanel(p: PlayerRecord | null | undefined, now = Date.now()) {
    if (!p) return { robotTask: [] as HytRowPayload[] };
    hytHydTick(p, now);
    return {
        robotTask: hytTasks().map((row) => {
            const pr = hytProgress(p, row, now);
            return { id: row.id, status: hytStatus(p, row, now), list: [{ it1: pr.target, it2: pr.cur }] };
        }),
    };
}

export interface HytClaimResult {
    ok: boolean;
    reason?: string;
    id: string;
    awards: [string, number][];
    panel?: { robotTask: HytRowPayload[] };
    row?: HytRowPayload | null;
}

/** 1888：领取任务奖励；校验 id/type/已领/进度，成功后返回全量面板 + 单行。 */
export function hytClaim(p: PlayerRecord | null | undefined, idRaw: unknown, typeRaw?: unknown, now = Date.now()): HytClaimResult {
    const id = strOf(idRaw);
    const empty: HytClaimResult = { ok: false, reason: 'no-player', id, awards: [] };
    if (!p) return empty;
    const row = hytTaskOf(id);
    if (!row) return { ...empty, reason: 'unknown-id' };
    if (typeRaw !== undefined && typeRaw !== null && strOf(typeRaw).length > 0 && intOf(typeRaw, -1) !== row.type) {
        return { ...empty, reason: 'bad-type' };
    }
    const st = hytEnsure(p, now);
    const claimed = row.day === 1 ? st.dayClaim ?? [] : st.allClaim ?? [];
    if (claimed.includes(id)) return { ...empty, reason: 'already' };
    const pr = hytProgress(p, row, now);
    if (pr.cur < pr.target) return { ...empty, reason: 'not-ready' };
    if (row.day === 1) st.dayClaim = [...claimed, id];
    else st.allClaim = [...claimed, id];
    return { ok: true, id, awards: row.awards, panel: hytPanel(p, now), row: hytRow(p, id, now) };
}

function hytReadyIds(p: PlayerRecord, now: number): string[] {
    return hytTasks().filter((row) => hytStatus(p, row, now) === 2).map((row) => row.id);
}

/** 当前所有可领取任务 id（签到等外部事件后用它补推 1889）。 */
export function hytReadyRows(p: PlayerRecord | null | undefined, now = Date.now()): string[] {
    return p ? hytReadyIds(p, now) : [];
}

function hytDiffReady(before: Set<string>, p: PlayerRecord, now: number): string[] {
    return hytReadyIds(p, now).filter((id) => !before.has(id));
}

/** 击杀钩子：按 MonsterData.mainType 计数，返回新变成可领取的任务 id。 */
export function hytOnKill(p: PlayerRecord | null | undefined, tIdRaw: unknown, mainTypeRaw: unknown, now = Date.now()): string[] {
    if (!p) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    const mt = strOf(mainTypeRaw);
    if (mt.length > 0) {
        st.mtype = st.mtype ?? {};
        st.mtypeAll = st.mtypeAll ?? {};
        st.mtype[mt] = Math.max(0, intOf(st.mtype[mt], 0)) + 1;
        st.mtypeAll[mt] = Math.max(0, intOf(st.mtypeAll[mt], 0)) + 1;
    }
    return hytDiffReady(before, p, now);
}

/** 获得道具钩子（addItemToBag 成功后调用）。 */
export function hytOnGet(p: PlayerRecord | null | undefined, tempIdRaw: unknown, countRaw: unknown, now = Date.now()): string[] {
    if (!p) return [];
    const id = strOf(tempIdRaw);
    const n = Math.max(0, intOf(countRaw, 0));
    if (id.length === 0 || n <= 0) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    st.get = st.get ?? {};
    st.getAll = st.getAll ?? {};
    st.get[id] = Math.max(0, intOf(st.get[id], 0)) + n;
    st.getAll[id] = Math.max(0, intOf(st.getAll[id], 0)) + n;
    return hytDiffReady(before, p, now);
}

/** 消耗道具钩子（consumeItems 成功后调用）。 */
export function hytOnCost(p: PlayerRecord | null | undefined, tempIdRaw: unknown, countRaw: unknown, now = Date.now()): string[] {
    if (!p) return [];
    const id = strOf(tempIdRaw);
    const n = Math.max(0, intOf(countRaw, 0));
    if (id.length === 0 || n <= 0) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    st.cost = st.cost ?? {};
    st.costAll = st.costAll ?? {};
    st.cost[id] = Math.max(0, intOf(st.cost[id], 0)) + n;
    st.costAll[id] = Math.max(0, intOf(st.costAll[id], 0)) + n;
    return hytDiffReady(before, p, now);
}

/** 副本通关钩子（maybeFubenClear 首次清图时调用）。 */
export function hytOnCopy(p: PlayerRecord | null | undefined, now = Date.now()): string[] {
    if (!p) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    st.copy = Math.max(0, intOf(st.copy, 0)) + 1;
    st.copyAll = Math.max(0, intOf(st.copyAll, 0)) + 1;
    return hytDiffReady(before, p, now);
}

/** 广告领取钩子（497 code=0 时调用）。 */
export function hytOnAdvert(p: PlayerRecord | null | undefined, now = Date.now()): string[] {
    if (!p) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    st.ad = Math.max(0, intOf(st.ad, 0)) + 1;
    st.adAll = Math.max(0, intOf(st.adAll, 0)) + 1;
    return hytDiffReady(before, p, now);
}

/** 签到钩子：lane 0 签到成功后累加当日/累计签到次数，返回新可领任务 id。 */
export function hytOnSign(p: PlayerRecord | null | undefined, now = Date.now()): string[] {
    if (!p) return [];
    const before = new Set(hytReadyIds(p, now));
    const st = hytEnsure(p, now);
    st.sign = Math.max(0, intOf(st.sign, 0)) + 1;
    st.signAll = Math.max(0, intOf(st.signAll, 0)) + 1;
    return hytDiffReady(before, p, now);
}

/** GM 测试钩子：按任务 id 给对应条件族加 n（只支持有计数器的族）。 */
export function hytAdd(p: PlayerRecord | null | undefined, idRaw: unknown, nRaw: unknown, now = Date.now()): number {
    if (!p) return 0;
    const row = hytTaskOf(idRaw);
    const n = Math.max(0, Math.min(1e7, intOf(nRaw, 0)));
    if (!row || n <= 0) return 0;
    const st = hytEnsure(p, now);
    const daily = row.day === 1;
    // GM 一次等价于「真实事件发生 n 次」：当日桶与累计桶同时推进（与 hytOnGet 等钩子同口径），
    // 返回值仍按该任务自己的 day 桶取，便于 GM 回显。
    if (row.cond === 'F_GetItem') {
        const id = headStr(row.pars);
        st.get = st.get ?? {};
        st.getAll = st.getAll ?? {};
        st.get[id] = Math.max(0, intOf(st.get[id], 0)) + n;
        st.getAll[id] = Math.max(0, intOf(st.getAll[id], 0)) + n;
        return daily ? st.get[id] : st.getAll[id];
    }
    if (row.cond === 'F_CostItem') {
        const id = headStr(row.pars);
        st.cost = st.cost ?? {};
        st.costAll = st.costAll ?? {};
        st.cost[id] = Math.max(0, intOf(st.cost[id], 0)) + n;
        st.costAll[id] = Math.max(0, intOf(st.costAll[id], 0)) + n;
        return daily ? st.cost[id] : st.costAll[id];
    }
    if (row.cond === 'F_KillMonsterMType') {
        const mt = headStr(row.pars);
        st.mtype = st.mtype ?? {};
        st.mtypeAll = st.mtypeAll ?? {};
        st.mtype[mt] = Math.max(0, intOf(st.mtype[mt], 0)) + n;
        st.mtypeAll[mt] = Math.max(0, intOf(st.mtypeAll[mt], 0)) + n;
        return daily ? st.mtype[mt] : st.mtypeAll[mt];
    }
    if (row.cond === 'F_CopyMapSucc') {
        st.copy = Math.max(0, intOf(st.copy, 0)) + n;
        st.copyAll = Math.max(0, intOf(st.copyAll, 0)) + n;
        return daily ? st.copy : st.copyAll;
    }
    if (row.cond === 'F_Advert') {
        st.ad = Math.max(0, intOf(st.ad, 0)) + n;
        st.adAll = Math.max(0, intOf(st.adAll, 0)) + n;
        return daily ? st.ad : st.adAll;
    }
    if (row.cond === 'F_HdSign') {
        st.sign = Math.max(0, intOf(st.sign, 0)) + n;
        st.signAll = Math.max(0, intOf(st.signAll, 0)) + n;
        return daily ? st.sign : st.signAll;
    }
    if (row.cond === 'F_Hyd') {
        st.hydToday = Math.max(0, intOf(st.hydToday, 0)) + n;
        st.hydSum = Math.max(0, intOf(st.hydSum, 0)) + n;
        return daily ? st.hydToday : st.hydSum;
    }
    return 0;
}

/** GM 测试钩子：清空半周年任务台账（保留 halfyear 签到/战令本身）。 */
export function hytReset(p: PlayerRecord | null | undefined): number {
    if (!p) return 0;
    const st = p.hyTask;
    const n = (st?.dayClaim?.length ?? 0) + (st?.allClaim?.length ?? 0);
    delete p.hyTask;
    return n;
}
