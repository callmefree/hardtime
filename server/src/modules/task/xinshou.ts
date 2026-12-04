/**
 * 第 100 轮：新手活动 XinShou 18 号（1171–1188）
 *
 *  1171  -           -> QDInfo            签到面板（XinShouSignedData 5 天）
 *  1172  IntStrMsg   -> IntStrs           领签到 {strValue:id, intValue:0 走广告档}；strs 回已领 id
 *  1173  IntMsg{it}  -> IntStrMsgList     礼包已购次数（it:0 XinShouGift1Data / 1 XinShouGift2Data）
 *  1174  IntStrMsg   -> IntMsg            领免费礼包 {intValue:组, strValue:礼包 id}；it 回领取后已购次数
 *  1175  -           -> NewYearInfo       兑换面板（XinShouExchangeData + 兑换币 I0120016）
 *  1176  IntStrMsg   -> （无回包）         兑换 {intValue:数量, strValue:兑换 id}
 *  1177  -           -> Int2Msg           活动开关 {it1:签到活动 1 开, it2:兑换 1 开}
 *  1178  -           -> ZhuanPanInfo      翻牌面板（XinShouPrizeData 35 位 + 大奖）
 *  1179  -           -> IntStrMsgList     大奖列表（XinShouBigPrizeData 10 档 + 切换进度）
 *  1180  IdMsg       -> IdMsg             选大奖 {str:XinShouBigPrizeData.id}
 *  1181  -           -> IntMsg            重置一轮（35 位翻完 / 换大奖后）；it 回新一轮轮次
 *  1182  IntMsg{it}  -> IdMsg             翻一张牌 {it:pos}；str 回 XinShouPrizeData.id（'18' = 大奖）
 *  1183  -           -> Accepttask        任务 1 红点（status 2 有可领）
 *  1184  -           -> RobotAccepttask   任务 1 列表（XinShouTask1Data）
 *  1185  IntStrMsg   -> IntStrMsg         领任务 1 奖励 {strValue:任务 id}
 *  1186  -           -> Accepttask        任务 2 红点
 *  1187  -           -> RobotAccepttask   任务 2 列表（XinShouTask2Data）
 *  1188  IntStrMsg   -> IntStrMsg         领任务 2 奖励 {strValue:任务 id}
 *
 * 载荷不变量（客户端这些消费者都不判空）：
 *  1. QDInfo.awards[].qdIndex 必须等于 XinShouSignedData.id（XinShouSignedView.getStatus 拿 qdIndex == id 比对）；
 *     state 3 已领 / 2 可领 / 1 未开启，签到按 id 顺序解锁。
 *  2. IntStrMsgList.list[]（1173）= {strValue:礼包 id, intValue:已购次数}；客户端 buyNum > 已购 判红点。
 *  3. IntStrMsgList.list[]（1179）= {strValue:大奖 id, intValue:已累计翻牌数}；XinShouBigPrizeDlg 用
 *     changeCount - count 算还差多少张，<=0 显示「可换」。
 *  4. ZhuanPanInfo.prize.list[] = {intValue:pos, strValue:XinShouPrizeData.id}，pos 1..35；curLun 从 1 起。
 *  5. NewYearInfo.ydAllcount 必须是背包兑换币（exChangeItemId）实时数量（XinShouBuyView 用它算最大可买数）。
 *
 * 与客户端一致的规则：
 *  - 签到按 id 顺序领；观景广告档 intValue:0 与普通领取同一份奖励。
 *  - 礼包/兑换只结算 currPrice == 0（免费）或兑换币扣费；20039+ 人民币档客户端自己走 sendRechargeById，服务端不碰。
 *  - 翻牌每人每张牌扣 zhuanPanCost（I0120015,1）；35 位全翻完客户端会发 1181 进下一轮。
 *  - 大奖切换消耗按 changeCount 累计（每次翻牌 +1），minCount 是选中所需最小累计。
 *
 * 诚实边界：
 *  - XinShouActData 没有活动时间列，hdEndTime 给 startAt + 14 天（过期则 now + 7 天，与 smbz/mt/labourday 同策略）。
 *  - 任务进度按本地账号拟合：F_CreatePlayerCount = 同账号角色数，F_EquipSuitAllPlayer = 同账号角色装备强化等级之和。
 *  - 抽奖/翻牌奖励只进背包与 S2C_44 弹窗，不做保底与跨轮大奖池继承。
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
            const cells = line.split(SEP);
            const row: Row = {};
            head.forEach((k, i) => { row[k] = cells[i] ?? ''; });
            return row;
        });
    } catch {
        rows = [];
    }
    cache.set(name, rows);
    return rows;
}

/** 'a,1;b,2' -> [['a',1],['b',2]] */
function pairs(spec: string): [string, number][] {
    const out: [string, number][] = [];
    for (const one of String(spec ?? '').split(';')) {
        const s = one.trim();
        if (!s) continue;
        const p = s.split(',');
        out.push([String(p[0] ?? ''), Number(p[1] ?? 0) || 0]);
    }
    return out;
}

/** 'a,b' -> ['a','b'] */
function arrCol(spec: string): string[] {
    return String(spec ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

/** XinShouActData 是 key/value 表。 */
export function xsConst(key: string): string {
    const row = readTable('XinShouActData').find((r) => String(r.key) === key);
    return row ? String(row.value ?? '') : '';
}

/** 兑换币（星源）id，缺省 I0120016。 */
export function xsFuId(): string {
    return xsConst('exChangeItemId') || 'I0120016';
}

/** 翻牌消耗：zhuanPanCost 形如 'I0120015,1'。 */
export function xsFlipCost(): { tempId: string; count: number } {
    const p = pairs(xsConst('zhuanPanCost'));
    const first = p[0] ?? ['I0120015', 1];
    return { tempId: first[0], count: Math.max(1, first[1] || 1) };
}

export interface XsState {
    /** 首次开启时间（决定 hdEndTime） */
    startAt?: number;
    signed?: string[];
    task1?: Record<string, number>;
    task2?: Record<string, number>;
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    ex?: Record<string, number>;
    exDay?: string;
    exToday?: number;
    /** 当前轮次，1 起 */
    lun?: number;
    /** pos -> XinShouPrizeData.id */
    flipped?: Record<string, string>;
    bigPrize?: string;
    /** 每个大奖 id 累计的翻牌数（切换进度） */
    bigCount?: Record<string, number>;
    /** 累计翻牌总数（跨轮） */
    flips?: number;
}

export function xsStateOf(p: PlayerRecord): XsState {
    if (!p.xinshou) p.xinshou = {};
    const st = p.xinshou;
    if (!st.startAt) st.startAt = Date.now();
    if (!st.lun || st.lun < 1) st.lun = 1;
    return st;
}

export function xsReset(p: PlayerRecord): void {
    delete p.xinshou;
}

/** 活动结束时间（毫秒）；本地没有活动时间列，按首次开启 + 14 天，过期则顺延 7 天。 */
export function xsEndMs(p: PlayerRecord): number {
    const st = xsStateOf(p);
    const end = Number(st.startAt ?? Date.now()) + 14 * 864e5;
    return end > Date.now() ? end : Date.now() + 7 * 864e5;
}

function today(): string {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// ---- 签到 ----
export function xsSignedRows(): Row[] {
    return readTable('XinShouSignedData');
}

export function xsSignedPayload(p: PlayerRecord) {
    const st = xsStateOf(p);
    const signed = new Set(st.signed ?? []);
    const rows = xsSignedRows();
    const done = rows.filter((r) => signed.has(String(r.id))).length;
    const awards = rows.map((r) => {
        const id = String(r.id);
        const day = Number(r.day) || Number(r.id) || 0;
        const state = signed.has(id) ? 3 : (day <= done + 1 ? 2 : 1);
        return { qdIndex: day, state };
    });
    return { loginDays: done, difday: Math.max(0, rows.length - (done + 1)), awards, leiJiAwards: [] as { id: string; state: number }[], hdEndTime: String(xsEndMs(p)) };
}

export function xsSign(p: PlayerRecord, id: string): { ok: boolean; strs: string[]; items: [string, number][] } {
    const st = xsStateOf(p);
    const rows = xsSignedRows();
    const row = rows.find((r) => String(r.id) === id);
    if (!row) return { ok: false, strs: [], items: [] };
    st.signed = st.signed ?? [];
    if (st.signed.includes(id)) return { ok: false, strs: st.signed.slice(), items: [] };
    const done = st.signed.length;
    const day = Number(row.day) || Number(row.id) || 0;
    if (day > done + 1) return { ok: false, strs: st.signed.slice(), items: [] };
    st.signed.push(id);
    return { ok: true, strs: st.signed.slice(), items: pairs(row.item) };
}

// ---- 任务 ----
function xsTaskTable(lane: number): string {
    return lane === 2 ? 'XinShouTask2Data' : 'XinShouTask1Data';
}

export function xsTaskRows(lane: number): Row[] {
    return readTable(xsTaskTable(lane));
}

/** 任务进度：只拟合两种 finishCondition（配置表里也只有这两种）。 */
export function xsProgress(p: PlayerRecord, siblings: PlayerRecord[], cond: string): number {
    if (cond === 'F_CreatePlayerCount') return siblings.length;
    if (cond === 'F_EquipSuitAllPlayer') {
        let n = 0;
        for (const one of siblings) {
            for (const it of one.items ?? []) n += Number(it.upLv) || 0;
        }
        return n;
    }
    return 0;
}

function xsTaskState(p: PlayerRecord, siblings: PlayerRecord[], lane: number, row: Row): number {
    const st = xsStateOf(p);
    const id = String(row.id);
    const claimed = lane === 2 ? (st.task2 ?? {}) : (st.task1 ?? {});
    if (claimed[id]) return 3;
    const need = Number(arrCol(row.finishConditionPars)[0] ?? 0) || 0;
    return xsProgress(p, siblings, String(row.finishCondition ?? '')) >= need ? 2 : 1;
}

export function xsTaskPayload(lane: number, p: PlayerRecord, siblings: PlayerRecord[]) {
    const robotTask = xsTaskRows(lane).map((row) => {
        const need = Number(arrCol(row.finishConditionPars)[0] ?? 0) || 0;
        return {
            id: String(row.id),
            status: xsTaskState(p, siblings, lane, row),
            list: [{ it1: 0, it2: Math.min(need, xsProgress(p, siblings, String(row.finishCondition ?? ''))) }],
        };
    });
    return { robotTask };
}

export function xsTaskRedPayload(lane: number, p: PlayerRecord, siblings: PlayerRecord[]) {
    const any = xsTaskRows(lane).some((row) => xsTaskState(p, siblings, lane, row) === 2);
    return { list: [] as { it1: number; it2: number }[], status: any ? 2 : 1, id: '' };
}

export function xsClaimTask(lane: number, p: PlayerRecord, siblings: PlayerRecord[], id: string): { ok: boolean; items: [string, number][] } {
    const st = xsStateOf(p);
    const row = xsTaskRows(lane).find((r) => String(r.id) === id);
    if (!row) return { ok: false, items: [] };
    if (xsTaskState(p, siblings, lane, row) !== 2) return { ok: false, items: [] };
    const bucket = lane === 2 ? (st.task2 = st.task2 ?? {}) : (st.task1 = st.task1 ?? {});
    bucket[id] = 1;
    return { ok: true, items: pairs(row.awards) };
}

// ---- 礼包 ----
function xsGiftTable(lane: number): string {
    return lane === 1 ? 'XinShouGift2Data' : 'XinShouGift1Data';
}

export function xsGiftRows(lane: number): Row[] {
    return readTable(xsGiftTable(lane));
}

export function xsGiftPayload(lane: number, p: PlayerRecord) {
    const st = xsStateOf(p);
    const owned = lane === 1 ? (st.gift2 ?? {}) : (st.gift1 ?? {});
    const list = xsGiftRows(lane).map((r) => ({ strValue: String(r.id), intValue: Number(owned[String(r.id)] ?? 0) }));
    return { list, hdEndTime: String(xsEndMs(p)) };
}

/** 免费礼包领取（currPrice == 0）；人民币档客户端自己走充值，服务端恒失败。 */
export function xsGiftClaim(lane: number, p: PlayerRecord, id: string): { ok: boolean; bought: number; items: [string, number][] } {
    const st = xsStateOf(p);
    const owned = lane === 1 ? (st.gift2 = st.gift2 ?? {}) : (st.gift1 = st.gift1 ?? {});
    const row = xsGiftRows(lane).find((r) => String(r.id) === id);
    if (!row) return { ok: false, bought: 0, items: [] };
    const bought = Number(owned[id] ?? 0);
    const limit = Number(row.buyNum ?? 0);
    if (Number(row.currPrice ?? 0) !== 0) return { ok: false, bought, items: [] };
    if (limit >= 0 && bought >= limit) return { ok: false, bought, items: [] };
    owned[id] = bought + 1;
    return { ok: true, bought: bought + 1, items: pairs(row.awards) };
}

// ---- 兑换 ----
export function xsExchangeRows(): Row[] {
    return readTable('XinShouExchangeData');
}

export function xsExchangePayload(p: PlayerRecord) {
    const st = xsStateOf(p);
    const owned = st.ex ?? {};
    const fu = xsFuId();
    let fuCount = 0;
    for (const it of p.items ?? []) if (String(it.tempId) === fu) fuCount += Number(it.count) || 0;
    const day = today();
    if (st.exDay !== day) { st.exDay = day; st.exToday = 0; }
    const huodongdata = xsExchangeRows().map((r) => ({ strValue: String(r.id), intValue: Number(owned[String(r.id)] ?? 0) }));
    return { huodongdata, ydcount: Number(st.exToday ?? 0), ydAllcount: fuCount, hdEndTime: String(xsEndMs(p)) };
}

/** 兑换结算：校验次数与兑换币，返回本次扣费与奖励；调用方负责真正扣币/发奖。 */
export function xsExchangeBuy(p: PlayerRecord, id: string, qty: number): { ok: boolean; cost: { tempId: string; count: number }[]; items: [string, number][] } {
    const st = xsStateOf(p);
    const row = xsExchangeRows().find((r) => String(r.id) === id);
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    if (!row) return { ok: false, cost: [], items: [] };
    const owned = st.ex = st.ex ?? {};
    const bought = Number(owned[id] ?? 0);
    const limit = Number(row.buyNum ?? -1);
    if (limit >= 0 && bought + n > limit) return { ok: false, cost: [], items: [] };
    const price = Number(row.currPrice ?? 0) || 0;
    const fu = xsFuId();
    let fuCount = 0;
    for (const it of p.items ?? []) if (String(it.tempId) === fu) fuCount += Number(it.count) || 0;
    const need = price * n;
    if (need > fuCount) return { ok: false, cost: [], items: [] };
    const day = today();
    if (st.exDay !== day) { st.exDay = day; st.exToday = 0; }
    owned[id] = bought + n;
    st.exToday = Number(st.exToday ?? 0) + n;
    const items: [string, number][] = [];
    for (const [tempId, count] of pairs(row.awards)) items.push([tempId, count * n]);
    return { ok: true, cost: need > 0 ? [{ tempId: fu, count: need }] : [], items };
}

// ---- 翻牌 ----
export function xsPrizeRows(): Row[] {
    return readTable('XinShouPrizeData');
}

export function xsBigPrizeRows(): Row[] {
    return readTable('XinShouBigPrizeData');
}

export function xsPrizePayload(p: PlayerRecord) {
    const st = xsStateOf(p);
    const flipped = st.flipped ?? {};
    const list = Object.entries(flipped).map(([pos, awardId]) => ({ intValue: Number(pos) || 0, strValue: String(awardId) }));
    list.sort((a, b) => a.intValue - b.intValue);
    const hd = String(xsEndMs(p));
    return { prize: { list, hdEndTime: hd }, bigRewardId: String(st.bigPrize ?? ''), curLun: Number(st.lun ?? 1), hdEndTime: hd };
}

function rollPrize(): string {
    const rows = xsPrizeRows().filter((r) => Number(r.type ?? 0) === 0);
    const total = rows.reduce((n, r) => n + (Number(r.weight ?? 0) || 0), 0);
    if (!rows.length) return '';
    if (total <= 0) return String(rows[0].id);
    let pick = Math.floor(Math.random() * total) + 1;
    for (const r of rows) {
        pick -= Number(r.weight ?? 0) || 0;
        if (pick <= 0) return String(r.id);
    }
    return String(rows[rows.length - 1].id);
}

/** 翻一张牌：已翻过的牌直接回原结果、不再扣费。 */
export function xsFlip(p: PlayerRecord, pos: number): { ok: boolean; already: boolean; awardId: string; items: [string, number][] } {
    const st = xsStateOf(p);
    st.flipped = st.flipped ?? {};
    const key = String(Math.floor(Number(pos) || 0));
    if (st.flipped[key]) return { ok: true, already: true, awardId: st.flipped[key], items: [] };
    const row = xsPrizeRows().find((r) => String(r.pos) === key);
    if (!row) return { ok: false, already: false, awardId: '', items: [] };
    let awardId = '';
    let items: [string, number][] = [];
    if (Number(row.type ?? 0) === 1) {
        // 大奖格：用当前选中的大奖配置
        awardId = String(row.id);
        const big = xsBigPrizeRows().find((r) => String(r.id) === String(st.bigPrize ?? ''));
        if (big) items = pairs(big.award);
    } else {
        awardId = String(row.id);
        items = pairs(row.award);
    }
    st.flipped[key] = awardId;
    st.flips = Number(st.flips ?? 0) + 1;
    const big = String(st.bigPrize ?? '');
    if (big) {
        st.bigCount = st.bigCount ?? {};
        st.bigCount[big] = Number(st.bigCount[big] ?? 0) + 1;
    }
    return { ok: true, already: false, awardId, items };
}

export function xsBigPrizePayload(p: PlayerRecord) {
    const st = xsStateOf(p);
    const flips = Number(st.flips ?? 0);
    const list = xsBigPrizeRows().map((r) => {
        const id = String(r.id);
        const need = Number(r.changeCount ?? 0) || 0;
        return { strValue: id, intValue: Math.min(need, flips) };
    });
    return { list, hdEndTime: String(xsEndMs(p)) };
}

/** 选大奖：lun 不能超过当前轮，minCount 需要累计翻牌达标，changeCount 是切换消耗（已达成即 0 消耗）。 */
export function xsChooseBigPrize(p: PlayerRecord, id: string): { ok: boolean } {
    const st = xsStateOf(p);
    const row = xsBigPrizeRows().find((r) => String(r.id) === id);
    if (!row) return { ok: false };
    if (Number(row.lun ?? 0) > Number(st.lun ?? 1)) return { ok: false };
    const flips = Number(st.flips ?? 0);
    if (flips < (Number(row.minCount ?? 0) || 0)) return { ok: false };
    st.bigPrize = id;
    return { ok: true };
}

/** 重置一轮：清空牌面、轮次 +1。 */
export function xsResetRound(p: PlayerRecord): { ok: boolean; lun: number } {
    const st = xsStateOf(p);
    st.flipped = {};
    st.lun = Number(st.lun ?? 1) + 1;
    return { ok: true, lun: st.lun };
}

/** 活动开关：签到与兑换都开。 */
export function xsOpenPayload() {
    return { it1: 1, it2: 1 };
}
