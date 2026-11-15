/**
 * 第 92 轮：MT（魔塔）联动活动 22 号（1681–1705 段）
 *
 *  1681  -            -> QDInfo            签到面板（MTSignedData 每日 + MTSignedAwardData 累计）
 *  1682  IntStrMsg    -> IntStrs           领签到 {intValue:0 每日 / 1 累计, strValue:表 id}
 *  1683  -            -> ZhanLingPanel     战令面板（MTPassData + 活跃度 zlHyd）
 *  1684  Int2Msg      -> IntStrs           领战令 {it2:0 免费档 / 1 超级档}（it1 恒 -1，服务端自选可领档）
 *  1685  IntMsg{it}   -> IntStrMsgList     礼包 1/2 已购次数（it:0 礼包1 / 1 礼包2）
 *  1686  IntStrMsg    -> IntMsg            领免费礼包 {intValue:组 0/1, strValue:礼包 id}
 *  1687  -            -> MtGayDuiHuanInfo  兑换面板（MTExchangeData + 兑换币 I0120036）
 *  1688  IntStrMsg    -> （无回包）          兑换 {intValue:数量, strValue:MTExchangeData.id}
 *  1689  -            -> IntMsg            保留（客户端无消费者，恒回 it:0）
 *  1690  IntMsg{it}   -> ZhanLingPanel     买活跃度 {it:缺口点数}
 *  1692  -            -> RobotAccepttask   任务列表（MTTaskData，进度由存档推导）
 *  1693  -            -> Accepttask        单条任务状态（服务端主动推）
 *  1694  IdMsg{str}   -> （无回包）          领任务奖励
 *  1695  IdMsg{str}   -> MtDayChouJiangInfo 抽奖面板 {str:池 id}
 *  1696  Int2StrMsg   -> FuWenChouJiangRes 抽奖 {strValue:池, intValue:0 单抽 / 1 十连, intValue2:1}
 *  1697  -            -> IdMsg             传送门广播（纯提示，客户端不解析内容）
 *  1699  -            -> （无回包）          领累抽大奖（drawCount 门槛）
 *  1700  -            -> IntMsg            内容版本号 openVerNum {it:0}（客户端从不请求，服务端推）
 *  1702  -            -> IntMsg            活动总开关 {it:1}
 *  1703  -            -> Accepttask        累充礼包单条更新（服务端主动推）
 *  1704  IntStrMsg    -> IntStrMsg         领累充礼包 {strValue:LeiChongData.awardId}
 *  1705  -            -> RobotAccepttask   累充礼包列表
 *
 * 载荷不变量（客户端这些消费者都不判空）：
 *  1. QDInfo.awards[].qdIndex = MTSignedData.day；state 2 可领 / 3 已领 / 1 未开启。
 *     leiJiAwards[].id 是 MTSignedAwardData.id 字符串，state 同枚举。
 *  2. ZhanLingPanel.list[].it1 = MTPassData.id（int）、it2 免费档状态、it3 超级档状态（0 未开启 / 1 可领 / 2 已领）。
 *     status：0 未购战令、1 已购（客户端据此决定购买按钮与超级奖励可领性）。
 *  3. IntStrMsgList.list[]（1685）= {strValue: MTGift1/2Data.id, intValue: 已购次数}；客户端用 buyNum > 已购 判红点。
 *  4. MtGayDuiHuanInfo.huodongdata[] = {strValue: MTExchangeData.id, intValue: 已兑换次数, intValue2: 0（非 1 = 显示）}；
 *     ydAllcount 必须是背包兑换币实时数量（MTBuyCountDlg 用它算最大可买数）。
 *  5. MtDayChouJiangInfo.zhongJiangCount 要覆盖该池**每一行** MTAwardData（客户端 filter(...)[0].intValue 不判空）。
 *     luckyNum 是档数（客户端再乘 MTPoolConstData.luckValue）。
 *  6. Accepttask.id 一律字符串（1703 用 === 比对），list[0].it2 = 当前进度、it1 = 目标值。
 *
 * 与客户端一致的规则：
 *  - 每日签到按 day 顺序解锁：day <= 已签数 + 1 才可领；累计档要求已签数 >= day。
 *  - 战令活跃度来自本活动内的行为（签到 +50 / 兑换 +20 / 抽奖 +5 / 任务 +10），conditionPara 即门槛。
 *  - 礼包与兑换只结算 currPrice == 0（免费档）；付费档客户端走 sendRechargeById，服务端不碰也不提价。
 *  - 抽奖按 MTAwardData.weight 加权，changeCount 限制单件可中次数；cost 取 MTPoolConstData.singleCall/tenCalls。
 *
 * 诚实边界：
 *  - 内容版本号固定 0（MTSignedData/MTPassData 等表 0/1 是两套内容，本地没有切换入口），1700 恒回 it:0。
 *  - activityOpenTimeData 的 mtliandong_huodong1..3 是 2026-04 的窗口，本地时间已过期；服务端仍照常服务各面板
 *    （与 smbz 同策略），但 1702 恒回 1 让客户端把整条链路跑起来。
 *  - 累充礼包（1703/1704/1705）没有充值系统支撑，一律 status=1（未达成）、1704 恒回 -1；只保证结构合法。
 *  - 机缘段 1711–1728（好感度 / 线索 / 钓鱼）留给下一轮，1721 恒回空结构。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from './store.ts';

const SEP = '\u0060';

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

/** 把 'A,1;B,2' 形态的奖励串拆成 [tempId, count][]（0 或空的项丢掉）。 */
function pairs(spec: string): [string, number][] {
    const out: [string, number][] = [];
    for (const seg of String(spec ?? '').split(';')) {
        const s = seg.trim();
        if (!s) continue;
        const bits = s.split(',');
        const id = (bits[0] ?? '').trim();
        const n = Number((bits[1] ?? '0').trim()) || 0;
        if (id && n > 0) out.push([id, n]);
    }
    return out;
}

/** 奖励串乘倍数（兑换/礼包按数量结算）。 */
export function mtItems(spec: string, times = 1): [string, number][] {
    const t = Math.max(1, Math.floor(times));
    return pairs(spec).map(([id, n]) => [id, n * t] as [string, number]);
}

/** MTConstData 的键值表（key/value 两列）。 */
export function mtConst(key: string): string {
    const row = readTable('MTConstData').find((r) => r.key === key);
    return row ? String(row.value ?? '') : '';
}

export function mtConstInt(key: string, fallback: number): number {
    const v = Number(mtConst(key));
    return Number.isFinite(v) && v !== 0 ? v : fallback;
}

/** 兑换币道具（MTConstData.exChangeItemId）。 */
export function mtCoinId(): string {
    return mtConst('exChangeItemId') || 'I0120036';
}

/** 抽奖消耗道具（MTPoolConstData.singleCall / tenCalls）。 */
export function mtDrawCost(ten: boolean): [string, number][] {
    return pairs(mtConst2('MTPoolConstData', ten ? 'tenCalls' : 'singleCall'));
}

/** 抽奖池常量（MTPoolConstData 也是 key/value 两列）。 */
export function mtConst2(table: string, key: string): string {
    const row = readTable(table).find((r) => r.key === key);
    return row ? String(row.value ?? '') : '';
}

export function mtPoolConstInt(key: string, fallback: number): number {
    const v = Number(mtConst2('MTPoolConstData', key));
    return Number.isFinite(v) && v !== 0 ? v : fallback;
}

/** 内容版本号：本地固定 0（表里 0/1 是两套内容，没有切换入口）。 */
export function mtVerNum(): number {
    return 0;
}

/** 活动结束秒（activityOpenTimeData 的 mtliandong_all 段）；取不到时给 now + 7 天。 */
export function mtEndTime(): number {
    const row = readTable('activityOpenTimeData').find((r) => String(r.key ?? r.id ?? '').indexOf('mtliandong_all') >= 0);
    if (row) {
        const cols = Object.values(row);
        const nums = cols.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 1e9);
        if (nums.length) return Math.max(...nums);
    }
    return Math.floor(Date.now() / 1000) + 7 * 86400;
}

function verRows(table: string): Row[] {
    const ver = mtVerNum();
    const rows = readTable(table).filter((r) => Number(r.verNum ?? 0) === ver);
    return rows.length ? rows : readTable(table);
}

export function mtSignRows(): Row[] { return verRows('MTSignedData'); }
export function mtSignAwardRows(): Row[] { return verRows('MTSignedAwardData'); }
export function mtPassRows(): Row[] { return verRows('MTPassData'); }
export function mtTaskRows(): Row[] { return verRows('MTTaskData'); }
export function mtExchangeRows(): Row[] { return verRows('MTExchangeData'); }
export function mtGiftRows(type: number): Row[] {
    return verRows(type === 0 ? 'MTGift1Data' : 'MTGift2Data');
}
export function mtPoolRows(): Row[] { return readTable('MTPoolData'); }
export function mtPoolRow(id: string): Row | undefined {
    return mtPoolRows().find((r) => String(r.id) === String(id));
}
export function mtAwardRows(poolId: string): Row[] {
    const ver = mtVerNum();
    const rows = readTable('MTAwardData').filter((r) => String(r.jiangChiId) === String(poolId) && Number(r.verNum ?? 0) === ver);
    return rows.length ? rows : readTable('MTAwardData').filter((r) => String(r.jiangChiId) === String(poolId));
}

/** 累充礼包（1704/1705 用 LeiChongData；客户端表名 MTLeiChongData 在仓库里没有同名 txt）。 */
export function mtGift3Rows(): Row[] { return readTable('LeiChongData'); }

/** 玩家在 MT 活动里的存档（PlayerRecord.mt）。 */
export interface MtState {
    /** 内容版本号（固定 0，仅记录用） */
    ver?: number;
    /** 已领每日签到（MTSignedData.id） */
    sign?: string[];
    /** 已领累计签到（MTSignedAwardData.id） */
    signTotal?: string[];
    /** 礼包 1/2 已购次数（MTGift1Data.id / MTGift2Data.id） */
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    /** 累充礼包已领（LeiChongData.awardId） */
    gift3?: Record<string, number>;
    /** 兑换次数（MTExchangeData.id） */
    ex?: Record<string, number>;
    /** 已领任务奖励（MTTaskData.id） */
    taskClaimed?: string[];
    /** 是否已购战令 */
    passBought?: boolean;
    /** 已领战令免费档 / 超级档（MTPassData.id） */
    passFree?: string[];
    passSuper?: string[];
    /** 战令活跃度（ztLingHyd） */
    hyd?: number;
    /** 各池累计抽奖次数（MTPoolData.id） */
    draws?: Record<string, number>;
    /** 已领累抽大奖的池 */
    drawGot?: string[];
    /** 各奖品行中奖次数（MTAwardData.id） */
    prize?: Record<string, number>;
}

export function mtStateOf(p: PlayerRecord | null | undefined): MtState {
    if (!p) return {};
    const rec = p as unknown as { mt?: MtState };
    if (!rec.mt || typeof rec.mt !== 'object') rec.mt = {};
    return rec.mt;
}

/** 清空一名玩家的 MT 存档（单测/复位用）。 */
export function mtReset(p: PlayerRecord | null | undefined): void {
    if (!p) return;
    delete (p as unknown as { mt?: MtState }).mt;
}

/** 加战令活跃度。 */
export function mtHydAdd(p: PlayerRecord, n: number): number {
    const st = mtStateOf(p);
    st.hyd = Math.max(0, Number(st.hyd ?? 0) + Math.floor(n));
    return st.hyd;
}

function listOf(v: string[] | undefined): string[] {
    return Array.isArray(v) ? v : [];
}

function addTo(arr: string[] | undefined, id: string): string[] {
    const next = listOf(arr).slice();
    if (next.indexOf(id) < 0) next.push(id);
    return next;
}

// ---- 签到（1681 / 1682）----

export function mtSignPayload(p: PlayerRecord) {
    const st = mtStateOf(p);
    const signed = new Set(listOf(st.sign));
    const rows = mtSignRows();
    const done = rows.filter((r) => signed.has(String(r.id))).length;
    const awards = rows.map((r) => {
        const id = String(r.id);
        const day = Number(r.day) || 0;
        const state = signed.has(id) ? 3 : (day <= done + 1 ? 2 : 1);
        return { qdIndex: day, state };
    });
    const gotTotal = new Set(listOf(st.signTotal));
    const leiJiAwards = mtSignAwardRows().map((r) => {
        const id = String(r.id);
        const need = Number(r.day) || 0;
        const state = gotTotal.has(id) ? 3 : (done >= need ? 2 : 1);
        return { id, state };
    });
    return { loginDays: done, difday: Math.max(0, rows.length - (done + 1)), awards, leiJiAwards, hdEndTime: String(mtEndTime()) };
}

export function mtSignClaim(p: PlayerRecord, id: string, total: boolean): { ok: boolean; strs: string[]; items: [string, number][] } {
    const st = mtStateOf(p);
    const fail = { ok: false, strs: [] as string[], items: [] as [string, number][] };
    if (total) {
        const row = mtSignAwardRows().find((r) => String(r.id) === String(id));
        if (!row) return fail;
        if (listOf(st.signTotal).indexOf(String(id)) >= 0) return fail;
        const done = listOf(st.sign).length;
        if (done < (Number(row.day) || 0)) return fail;
        st.signTotal = addTo(st.signTotal, String(id));
        mtHydAdd(p, 50);
        return { ok: true, strs: [String(id)], items: pairs(row.item) };
    }
    const rows = mtSignRows();
    const row = rows.find((r) => String(r.id) === String(id));
    if (!row) return fail;
    if (listOf(st.sign).indexOf(String(id)) >= 0) return fail;
    const done = listOf(st.sign).length;
    if ((Number(row.day) || 0) > done + 1) return fail;
    st.sign = addTo(st.sign, String(id));
    mtHydAdd(p, 50);
    return { ok: true, strs: [String(id)], items: pairs(row.item) };
}

// ---- 战令（1683 / 1684 / 1690）----

export function mtPassPayload(p: PlayerRecord) {
    const st = mtStateOf(p);
    const hyd = Math.max(0, Number(st.hyd ?? 0));
    const free = new Set(listOf(st.passFree));
    const sup = new Set(listOf(st.passSuper));
    const list = mtPassRows().map((r) => {
        const id = String(r.id);
        const need = Number(r.conditionPara) || 0;
        const f = free.has(id) ? 2 : (hyd >= need ? 1 : 0);
        const s = sup.has(id) ? 2 : (st.passBought && hyd >= need ? 1 : 0);
        return { it1: Number(r.id) || 0, it2: f, it3: s };
    });
    return { status: st.passBought ? 1 : 0, time: String(mtEndTime()), zlHyd: hyd, list, period: 1 };
}

/** lane: 0 = 免费档，1 = 超级档（客户端 it2；档位 id 客户端不传，服务端取第一个可领档）。 */
export function mtPassClaim(p: PlayerRecord, lane: number): { ok: boolean; id: number; strs: string[]; items: [string, number][] } {
    const st = mtStateOf(p);
    const fail = { ok: false, id: 0, strs: [] as string[], items: [] as [string, number][] };
    if (lane === 1 && !st.passBought) return fail;
    const hyd = Math.max(0, Number(st.hyd ?? 0));
    const claimed = new Set(listOf(lane === 1 ? st.passSuper : st.passFree));
    const row = mtPassRows().find((r) => !claimed.has(String(r.id)) && hyd >= (Number(r.conditionPara) || 0));
    if (!row) return fail;
    const id = String(row.id);
    if (lane === 1) st.passSuper = addTo(st.passSuper, id);
    else st.passFree = addTo(st.passFree, id);
    const items = pairs(lane === 1 ? row.superRewards : row.rewards);
    return { ok: true, id: Number(row.id) || 0, strs: [id], items };
}

/** 买活跃度：gap 点，单价取 MTConstData.buyHuoYueDu 的第一段（5,1 -> 每点 5 个 10004）。 */
export function mtVitalityCost(gap: number): { itemId: string; count: number } {
    const g = Math.max(0, Math.floor(gap));
    const unit = Number((mtConst('buyHuoYueDu').split(',')[0] ?? '5')) || 5;
    return { itemId: '10004', count: g * unit };
}

export function mtVitalityBuy(p: PlayerRecord, gap: number, has: number): { ok: boolean; points: number; cost: number } {
    const cost = mtVitalityCost(gap);
    if (cost.count <= 0 || has < cost.count) return { ok: false, points: 0, cost: cost.count };
    mtHydAdd(p, gap);
    return { ok: true, points: Math.max(0, Math.floor(gap)), cost: cost.count };
}

// ---- 礼包 1/2（1685 / 1686）----

function giftBoughtOf(st: MtState, type: number): Record<string, number> {
    if (type === 0) {
        if (!st.gift1) st.gift1 = {};
        return st.gift1;
    }
    if (!st.gift2) st.gift2 = {};
    return st.gift2;
}

export function mtGiftPayload(p: PlayerRecord, type: number) {
    const st = mtStateOf(p);
    const bought = giftBoughtOf(st, type);
    const list = mtGiftRows(type).map((r) => ({ intValue: Number(bought[String(r.id)] ?? 0) || 0, strValue: String(r.id) }));
    return { list, hdEndTime: String(mtEndTime()) };
}

export function mtGiftBuy(p: PlayerRecord, type: number, id: string): { ok: boolean; it: number; items: [string, number][] } {
    const row = mtGiftRows(type).find((r) => String(r.id) === String(id));
    if (!row) return { ok: false, it: 0, items: [] };
    // 付费档由客户端走 sendRechargeById 结算，这里只认 currPrice == 0 的免费档
    if ((Number(row.currPrice) || 0) !== 0) return { ok: false, it: 0, items: [] };
    const st = mtStateOf(p);
    const bought = giftBoughtOf(st, type);
    const limit = row.buyNum === '' || row.buyNum === undefined ? -1 : Number(row.buyNum);
    const used = Number(bought[String(row.id)] ?? 0) || 0;
    if (limit >= 0 && used >= limit) return { ok: false, it: 0, items: [] };
    bought[String(row.id)] = used + 1;
    return { ok: true, it: used + 1, items: pairs(row.awards) };
}

// ---- 兑换（1687 / 1688）----

export function mtExchangePayload(p: PlayerRecord, coin: number) {
    const st = mtStateOf(p);
    const ex = st.ex ?? {};
    let total = 0;
    const huodongdata = mtExchangeRows().map((r) => {
        const used = Number(ex[String(r.id)] ?? 0) || 0;
        total += used;
        return { strValue: String(r.id), intValue: used, intValue2: 0 };
    });
    return { huodongdata, ydcount: total, ydAllcount: Math.max(0, Math.floor(coin)), hdEndTime: String(mtEndTime()) };
}

export function mtExchangeCost(row: Row, qty: number): number {
    return (Number(row.currPrice) || 0) * Math.max(1, Math.floor(qty));
}

export function mtExchangeBuy(p: PlayerRecord, id: string, qty: number, has: number): { ok: boolean; items: [string, number][] } {
    const row = mtExchangeRows().find((r) => String(r.id) === String(id));
    if (!row) return { ok: false, items: [] };
    const st = mtStateOf(p);
    if (!st.ex) st.ex = {};
    const used = Number(st.ex[String(row.id)] ?? 0) || 0;
    const limit = row.buyNum === '' || row.buyNum === undefined ? -1 : Number(row.buyNum);
    let n = Math.max(1, Math.floor(qty || 1));
    if (limit >= 0) n = Math.min(n, limit - used);
    if (n <= 0) return { ok: false, items: [] };
    const cost = mtExchangeCost(row, n);
    if (has < cost) return { ok: false, items: [] };
    st.ex[String(row.id)] = used + n;
    mtHydAdd(p, 20 * n);
    return { ok: true, items: mtItems(row.awards, n) };
}

// ---- 任务（1692 / 1693 / 1694）----

function mtTaskProgress(st: MtState, cond: string): number {
    switch (cond) {
        case 'F_MtDaySignin':
            return listOf(st.sign).length;
        case 'F_MtDayDuiHuan': {
            let n = 0;
            for (const k of Object.keys(st.ex ?? {})) n += Number((st.ex ?? {})[k] ?? 0) || 0;
            return n;
        }
        default:
            return 0;
    }
}

function mtTaskEntry(st: MtState, row: Row) {
    const claimed = listOf(st.taskClaimed).indexOf(String(row.id)) >= 0;
    const need = Math.max(1, Number(row.finishConditionPars) || 1);
    const got = mtTaskProgress(st, String(row.finishCondition ?? ''));
    const status = claimed ? 3 : (got >= need ? 2 : 1);
    return { id: String(row.id), status, list: [{ it1: need, it2: Math.min(got, need) }] };
}

export function mtTaskPayload(p: PlayerRecord) {
    const st = mtStateOf(p);
    return { robotTask: mtTaskRows().map((r) => mtTaskEntry(st, r)) };
}

export function mtTaskOne(p: PlayerRecord, id: string) {
    const st = mtStateOf(p);
    const row = mtTaskRows().find((r) => String(r.id) === String(id));
    return row ? mtTaskEntry(st, row) : null;
}

export function mtTaskClaim(p: PlayerRecord, id: string): { ok: boolean; items: [string, number][] } {
    const st = mtStateOf(p);
    const row = mtTaskRows().find((r) => String(r.id) === String(id));
    if (!row) return { ok: false, items: [] };
    const entry = mtTaskEntry(st, row);
    if (entry.status !== 2) return { ok: false, items: [] };
    st.taskClaimed = addTo(st.taskClaimed, String(row.id));
    mtHydAdd(p, 10);
    return { ok: true, items: pairs(row.reward) };
}

// ---- 抽奖（1695 / 1696 / 1699）----

function prizeMap(st: MtState): Record<string, number> {
    if (!st.prize) st.prize = {};
    return st.prize;
}

function drawsOf(st: MtState, poolId: string): number {
    return Number((st.draws ?? {})[String(poolId)] ?? 0) || 0;
}

/** 确定性伪随机（同一次抽奖结果可复算，方便探针断言）。 */
function nextSeed(seed: number): number {
    return (seed * 1103515245 + 12345) % 2147483647;
}

/** 按 weight 加权抽一行，changeCount 限制单件可中次数。 */
function pickAward(rows: Row[], prize: Record<string, number>, seed: number): Row | null {
    const pool = rows.filter((r) => (Number(prize[String(r.id)] ?? 0) || 0) < Math.max(1, Number(r.changeCount) || 1));
    if (!pool.length) return rows.length ? rows[seed % rows.length] : null;
    let total = 0;
    for (const r of pool) total += Math.max(0, Number(r.weight) || 0);
    if (total <= 0) return pool[seed % pool.length];
    let x = seed % total;
    for (const r of pool) {
        x -= Math.max(0, Number(r.weight) || 0);
        if (x < 0) return r;
    }
    return pool[pool.length - 1];
}

export function mtDrawPayload(p: PlayerRecord, poolId: string) {
    const st = mtStateOf(p);
    const rows = mtAwardRows(poolId);
    const prize = st.prize ?? {};
    const zhongJiangCount = rows.map((r) => ({ strValue: String(r.id), intValue: Number(prize[String(r.id)] ?? 0) || 0 }));
    const bigRows = rows.filter((r) => Number(r.quality) === 2);
    const isBigAward = bigRows.some((r) => (Number(prize[String(r.id)] ?? 0) || 0) > 0) ? 1 : 0;
    const draws = drawsOf(st, poolId);
    return {
        luckyNum: draws,
        drawNum: draws,
        prizeList: [] as unknown[],
        isGetDrawAward: listOf(st.drawGot).indexOf(String(poolId)) >= 0 ? 1 : 0,
        isBigAward,
        zhongJiangCount,
    };
}

/** 单抽/十连：has 是抽奖道具（MTPoolConstData.singleCall/tenCalls 的 tempId）当前数量。 */
export function mtDraw(p: PlayerRecord, poolId: string, ten: boolean, has: number): { ok: boolean; need: [string, number][]; items: [string, number][]; prizeId: string; prizes: string[] } {
    const need = mtDrawCost(ten);
    const cost = need.reduce((a, [, n]) => a + n, 0);
    const empty = { ok: false, need, items: [] as [string, number][], prizeId: '', prizes: [] as string[] };
    if (!need.length || has < cost) return empty;
    const rows = mtAwardRows(poolId);
    if (!rows.length) return empty;
    const st = mtStateOf(p);
    const prize = prizeMap(st);
    let seed = drawsOf(st, poolId) * 7919 + 12345;
    const times = ten ? 10 : 1;
    const prizes: string[] = [];
    const items: [string, number][] = [];
    const agg: Record<string, number> = {};
    for (let i = 0; i < times; i++) {
        seed = nextSeed(seed);
        const row = pickAward(rows, prize, seed);
        if (!row) break;
        const id = String(row.id);
        prizes.push(id);
        prize[id] = (Number(prize[id] ?? 0) || 0) + 1;
        const spec = Number(row.quality) === 2 && String(row.bigAward ?? '') !== '' ? String(row.bigAward) : String(row.award ?? '');
        for (const [tid, n] of pairs(spec)) agg[tid] = (agg[tid] ?? 0) + n;
    }
    if (!prizes.length) return empty;
    for (const k of Object.keys(agg)) items.push([k, agg[k]]);
    if (!st.draws) st.draws = {};
    st.draws[String(poolId)] = drawsOf(st, poolId) + prizes.length;
    mtHydAdd(p, 5 * prizes.length);
    return { ok: true, need, items, prizeId: prizes[0], prizes };
}

/** 累抽大奖：drawCount 门槛（MTPoolConstData.drawCount，默认 500）。 */
export function mtDrawAwardClaim(p: PlayerRecord, poolId: string): { ok: boolean; items: [string, number][]; drawCount: number; draws: number } {
    const st = mtStateOf(p);
    const need = mtPoolConstInt('drawCount', 500);
    const draws = drawsOf(st, poolId);
    const fail = { ok: false, items: [] as [string, number][], drawCount: need, draws };
    if (draws < need) return fail;
    if (listOf(st.drawGot).indexOf(String(poolId)) >= 0) return fail;
    st.drawGot = addTo(st.drawGot, String(poolId));
    return { ok: true, items: pairs(mtConst2('MTPoolConstData', 'baodiCount')), drawCount: need, draws };
}

// ---- 累充礼包（1703 / 1704 / 1705）----

/** 累充礼包行：LeiChongData（客户端表名 MTLeiChongData，仓库里没有同名 txt）。 */
function mtGift3Entry(row: Row) {
    return { id: String(row.awardId ?? ''), status: 1, list: [] as unknown[] };
}

export function mtGift3Payload() {
    return { robotTask: mtGift3Rows().map((r) => mtGift3Entry(r)) };
}

export function mtGift3One(id: string) {
    const row = mtGift3Rows().find((r) => String(r.awardId) === String(id));
    return row ? mtGift3Entry(row) : null;
}

/** 累充礼包领取：没有充值系统支撑，一律不达成（只回结构，回 code -1）。 */
export function mtGift3Claim(p: PlayerRecord, id: string): { ok: boolean; items: [string, number][] } {
    const row = mtGift3Rows().find((r) => String(r.awardId) === String(id));
    if (!row) return { ok: false, items: [] };
    const st = mtStateOf(p);
    if ((Number(st.gift3?.[String(id)] ?? 0) || 0) > 0) return { ok: false, items: [] };
    return { ok: false, items: [] };
}

// ---- 活动开关 / 版本号（1702 / 1700 / 1689 / 1697）----

export function mtOpenPayload() {
    return { it: 1 };
}

export function mtVerPayload() {
    return { it: mtVerNum() };
}

// ---- 机缘（1721 / 1725 结构性桩，完整语义留给下一轮）----

/** 三名联动角色（MTJiJieConstantData.liandongjuese）+ 好感度类型（haoganleixing）。 */
export function mtRoles(): { roleID: string; sta: string }[] {
    const raw = mtConst2('MTJiJieConstantData', 'liandongjuese');
    const ids = raw.split(/[,;]/).map((s) => s.trim()).filter((s) => s.length > 0);
    const map = mtConst2('MTJiJieConstantData', 'haoganleixing').split(';').map((s) => s.split(',')).filter((p) => p.length >= 2);
    const out: { roleID: string; sta: string }[] = [];
    for (const id of ids) {
        const hit = map.find((p) => p[0].trim() === id);
        out.push({ roleID: id, sta: hit ? hit[1].trim() : '1' });
    }
    return out;
}

export function mtSearchPayload() {
    return { mTRoleData: mtRoles().map((r) => ({ roleID: r.roleID, isSearchFor: 1 })) };
}

/** 机缘面板（1725）：线索 id 取该角色类型对应的 MTJiJieClueData.id，奖励 4 档 state 恒 0。 */
export function mtHgdPayload(sta: string) {
    const clues = readTable('MTJiJieClueData');
    const xiansuoId = String(clues[0]?.id ?? '1');
    const favors = readTable('MTJiJieFavorabilityData').filter((r) => String(r.sta) === String(sta));
    const awards = favors.map((r) => ({ qdIndex: Number(r.id) || 0, state: 0 }));
    return { haogandu: 0, xiansuoId, awards };
}
