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
import type { PlayerRecord } from './store.ts';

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
        const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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
