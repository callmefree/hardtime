/**
 * 第 94 轮：五一活动 LabourDay（冬幕盛宴）13 号（916–924 / 926 / 927 / 1762 / 1763）
 *
 *  916  -            -> QDInfo            签到面板（LabourDaySignedData 14 天，无累计档）
 *  917  IntStrMsg    -> IntStrs           领签到 {strValue:LabourDaySignedData.id}；strs 回已领 id
 *  918  -            -> FundInfo          战令面板（LabourDayPassData 12 档 + 活跃度）
 *  919  Int2Msg      -> IntStrs           领战令 {it2:0 普通档 / 1 超级档}（it1 恒 -1，服务端自选可领档）
 *  920  IntMsg{it}   -> FundInfo          买活跃度 {it:缺口点数}（客户端 1 点 = 1 绑金）
 *  921  IntMsg{it}   -> IntStrMsgList     礼包已购次数（it:0 LabourDayGiftData / 1 LabourDayHonorGiftData）
 *  922  IntStrMsg    -> IntMsg            买礼包 {intValue:组, strValue:礼包 id}
 *  923  -            -> NewYearInfo       兑换面板（LabourDayExchangeData + 兑换币 I0120040）
 *  924  IntStrMsg    -> （无回包）          兑换 {intValue:数量, strValue:LabourDayExchangeData.id}
 *  926  -            -> TanBaoInfo        寻宝面板（LabourDayXunBaoData 轮次 + LabourDayJackpotData 奖池）
 *  927  IntMsg{it}   -> TanBaoInfo        寻宝 {it:1 单抽 / 10 十连}，items 回本次奖励
 *  1762 IntStrMsg    -> IntStrMsg         循环礼包领取（累计充值条件，本地恒不达成）
 *  1763  -            -> RobotAccepttask   循环礼包列表（LabourDayGift3Data）
 *
 * 载荷不变量（客户端这些消费者都不判空）：
 *  1. QDInfo.awards[].qdIndex = LabourDaySignedData.day（客户端拿它和 qdIndex 比对）；state 3 已领 / 2 可领 / 1 未开启。
 *     签到按 day 顺序解锁：day <= 已签数 + 1 才可领（与 MT 1681 一致）。
 *  2. FundInfo.list[].it1 = LabourDayPassData.id（int），it2 普通档状态、it3 超级档状态（0 未达成 / 1 可领 / 2 已领）；
 *     status 0 未购战令 / 1 已购；count 是当前活跃度（SpringBuyVitDlg 用 info.count 算缺口）。
 *  3. IntStrMsgList.list[]（921）= {strValue:礼包 id, intValue:已购次数}；客户端用 buyNum > 已购次数 判红点。
 *  4. NewYearInfo.huodongdata[] = {strValue:兑换 id, intValue:今日已兑换次数}；ydcount 是今日总次数、
 *     ydAllcount 必须是背包兑换币（exChangeItemId）实时数量 —— LabourDayBuyView 用它算最大可买数。
 *  5. TanBaoInfo.tanBaoJiangChi[] = {intValue:LabourDayJackpotData.id, strValue:该奖池行累计中奖次数}；
 *     必须覆盖当前轮 treasureType 的**每一行**（客户端 setData 按 id 回写不判空）。
 *     tanBaoLunCi = LabourDayXunBaoData.roundNum、tanBaoCount 本轮已抽次数、tanBaoSumCount 累计抽奖次数。
 *
 * 与客户端一致的规则：
 *  - 走完一轮（tanBaoCount >= changeDrawNum）自动进下一轮，treasureType 随之在 1/2 之间切换（奖池不同）。
 *  - 礼包/兑换只结算 currPrice == 0（免费）或 moneyType == 10004（绑钻）；20028 等人民币档客户端自己走
 *    sendRechargeById，服务端不碰也不提价。
 *  - 兑换每日次数按本地日期重置（LabourState.day），buyNum == -1 表示不限次数。
 *
 * 诚实边界：
 *  - activityOpenTimeData 的 wuYi_huodong 窗口是 2025-09/2025-10（秒级），本地时钟已过期；服务端照常服务各面板，
 *    hdEndTime 给「配置未过期用配置，否则 now + 7 天」的毫秒字符串（与 smbz/mt 同策略）。
 *  - 循环礼包 1762/1763 依赖累计充值（f_NewYuanjingRecharge），本地没有充值流水：1763 只回结构（status 恒 1），
 *    1762 恒回 code -1。
 *  - 战令购买（FundInfo.status == 1）走客户端充值通道 sendRechargeById("4128")，服务端不处理。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
// 第 265 轮：循环礼包（1762/1763）与 1446/1864 共用 yuanjing 引擎（family 'ld'）。
import { yjClaim, yjSnapshot, yjTaskRowOf } from '../shared/recharge/yuanjing.ts';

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

/** 奖励串按数量倍数展开（兑换/礼包批量结算）。 */
export function labourItems(spec: string, times = 1): [string, number][] {
    const t = Math.max(1, Math.floor(times));
    return pairs(spec).map(([id, n]) => [id, n * t] as [string, number]);
}

/** LabourDayConstData 的键值表（key/value 两列）。 */
export function labourConst(key: string): string {
    const row = readTable('LabourDayConstData').find((r) => r.key === key);
    return row ? String(row.value ?? '') : '';
}

/** 兑换币（LabourDayConstData.exChangeItemId = I0120040 福字）。 */
export function labourFuId(): string {
    return labourConst('exChangeItemId') || 'I0120040';
}

/** 寻宝消耗（xunBaoCost / xunBaoCost10，形如 I0120041,1）。 */
export function labourXunBaoCost(ten: boolean): [string, number][] {
    const spec = labourConst(ten ? 'xunBaoCost10' : 'xunBaoCost');
    const hit = pairs(spec);
    return hit.length ? hit : [['I0120041', ten ? 10 : 1] as [string, number]];
}

/** 活动结束时间（毫秒）：activityOpenTimeData.wuYi_huodong.endtime 是秒；已过期就顺延 7 天。 */
export function labourEndMs(): number {
    const row = readTable('activityOpenTimeData').find((r) => String(r.id) === 'wuYi_huodong');
    const sec = Number(row?.endtime ?? 0) || 0;
    const ms = sec * 1000;
    return ms > Date.now() ? ms : Date.now() + 7 * 864e5;
}

// ---- 配置表 ----

export function labourSignedRows(): Row[] { return readTable('LabourDaySignedData'); }
export function labourPassRows(): Row[] { return readTable('LabourDayPassData'); }
export function labourGift3Rows(): Row[] { return readTable('LabourDayGift3Data'); }
export function labourExchangeRows(): Row[] { return readTable('LabourDayExchangeData'); }
export function labourXunBaoRows(): Row[] { return readTable('LabourDayXunBaoData'); }
export function labourJackpotRows(): Row[] { return readTable('LabourDayJackpotData'); }

/** 礼包表：type 0 = LabourDayGiftData，1 = LabourDayHonorGiftData（后者带 giftId 列，价格/奖励列同名）。 */
export function labourGiftRows(type: number): Row[] {
    return readTable(type === 1 ? 'LabourDayHonorGiftData' : 'LabourDayGiftData');
}

// ---- 存档 ----

/** 玩家在五一活动里的存档（PlayerRecord.labour）。 */
export interface LabourState {
    /** 已领签到（LabourDaySignedData.id） */
    sign?: string[];
    /** 战令：是否已购 / 活跃度 / 已领普通档 / 已领超级档（LabourDayPassData.id） */
    pass?: { bought?: boolean; hyd?: number; free?: string[]; super?: string[] };
    /** 礼包已购次数（LabourDayGiftData.id / LabourDayHonorGiftData.id） */
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    /** 兑换今日次数（LabourDayExchangeData.id） */
    ex?: Record<string, number>;
    /** 兑换次数所属日期（YYYYMMDD，跨天清零） */
    day?: string;
    /** 寻宝：当前轮次 / 本轮已抽 / 累计抽 / 各奖池行中奖次数 */
    xb?: { round?: number; count?: number; sum?: number; got?: Record<string, number> };
}

export function labourStateOf(p: PlayerRecord | null | undefined): LabourState {
    if (!p) return {};
    const rec = p as unknown as { labour?: LabourState };
    if (!rec.labour || typeof rec.labour !== 'object') rec.labour = {};
    return rec.labour;
}

/** 清空一名玩家的五一活动存档（单测/复位用）。 */
export function labourReset(p: PlayerRecord | null | undefined): void {
    if (!p) return;
    delete (p as unknown as { labour?: LabourState }).labour;
}

/** 本地日期串（兑换次数跨天清零用）。 */
function todayKey(): string {
    const d = new Date();
    const p2 = (n: number) => (n < 10 ? '0' + n : String(n));
    return String(d.getFullYear()) + p2(d.getMonth() + 1) + p2(d.getDate());
}

/** 战令活跃度（跨天不清，活动周期内累计）。 */
function passOf(st: LabourState): { bought?: boolean; hyd?: number; free?: string[]; super?: string[] } {
    if (!st.pass || typeof st.pass !== 'object') st.pass = {};
    return st.pass;
}

export function labourHydAdd(p: PlayerRecord, n: number): number {
    const ps = passOf(labourStateOf(p));
    ps.hyd = Math.max(0, Number(ps.hyd ?? 0) + Math.floor(n));
    return ps.hyd;
}

function listOf(v: string[] | undefined): string[] {
    return Array.isArray(v) ? v : [];
}

function addTo(arr: string[] | undefined, id: string): string[] {
    const next = listOf(arr).slice();
    if (next.indexOf(id) < 0) next.push(id);
    return next;
}

/** 兑换次数按本地日期重置（进入面板与兑换前都调一次）。 */
function rollDay(st: LabourState): void {
    const key = todayKey();
    if (st.day !== key) {
        st.day = key;
        st.ex = {};
    }
    if (!st.ex) st.ex = {};
}
// ---- 签到（916 / 917）----

export function labourSignedPayload(p: PlayerRecord) {
    const st = labourStateOf(p);
    const signed = new Set(listOf(st.sign));
    const rows = labourSignedRows();
    const done = rows.filter((r) => signed.has(String(r.id))).length;
    const awards = rows.map((r) => {
        const id = String(r.id);
        const day = Number(r.day) || Number(r.id) || 0;
        const state = signed.has(id) ? 3 : (day <= done + 1 ? 2 : 1);
        return { qdIndex: day, state };
    });
    return { loginDays: done, difday: Math.max(0, rows.length - (done + 1)), awards, leiJiAwards: [] as { id: string; state: number }[], hdEndTime: String(labourEndMs()) };
}

/** 领签到：day 顺序解锁（day <= 已签数 + 1），返回 strs = 本次领到的 id 与奖励。 */
export function labourSign(p: PlayerRecord, id: string): { ok: boolean; strs: string[]; items: [string, number][] } {
    const fail = { ok: false, strs: [] as string[], items: [] as [string, number][] };
    const st = labourStateOf(p);
    const row = labourSignedRows().find((r) => String(r.id) === String(id));
    if (!row) return fail;
    if (listOf(st.sign).indexOf(String(id)) >= 0) return fail;
    const done = listOf(st.sign).length;
    if ((Number(row.day) || 0) > done + 1) return fail;
    st.sign = addTo(st.sign, String(id));
    labourHydAdd(p, 50);
    return { ok: true, strs: [String(id)], items: pairs(row.item) };
}

// ---- 战令（918 / 919 / 920）----

export function labourPassPayload(p: PlayerRecord) {
    const st = labourStateOf(p);
    const ps = passOf(st);
    const hyd = Math.max(0, Number(ps.hyd ?? 0));
    const free = new Set(listOf(ps.free));
    const sup = new Set(listOf(ps.super));
    const list = labourPassRows().map((r) => {
        const id = String(r.id);
        const need = Number(r.conditionPara) || 0;
        const f = free.has(id) ? 2 : (hyd >= need ? 1 : 0);
        const s = sup.has(id) ? 2 : (ps.bought && hyd >= need ? 1 : 0);
        return { it1: Number(r.id) || 0, it2: f, it3: s };
    });
    return { status: ps.bought ? 1 : 0, type: 1, count: hyd, list };
}

/** lane: 0 = 普通档，1 = 超级档（客户端 it2）；档位 id 客户端不传（batch57：一次领完该层全部达标未领档）。 */
export function labourPassClaim(p: PlayerRecord, lane: number): { ok: boolean; id: number; strs: string[]; items: [string, number][] } {
    const fail = { ok: false, id: 0, strs: [] as string[], items: [] as [string, number][] };
    const st = labourStateOf(p);
    const ps = passOf(st);
    if (lane === 1 && !ps.bought) return fail;
    const hyd = Math.max(0, Number(ps.hyd ?? 0));
    const claimed = new Set(listOf(lane === 1 ? ps.super : ps.free));
    const ids: string[] = [];
    const items: [string, number][] = [];
    for (const row of labourPassRows()) {
        if (claimed.has(String(row.id)) || hyd < (Number(row.conditionPara) || 0)) continue;
        const id = String(row.id);
        if (lane === 1) ps.super = addTo(ps.super, id);
        else ps.free = addTo(ps.free, id);
        ids.push(id);
        items.push(...pairs(lane === 1 ? row.superRewards : row.rewards));
    }
    if (!ids.length) return fail;
    return { ok: true, id: Number(ids[0]) || 0, strs: ids, items };
}

/** 买活跃度：客户端 SpringBuyVitDlg 按 1 点 = 1 绑金计价，it 就是要补的点数（LabourDayConstData.buyHuoYueDu = 5,1 是别的活动口径）。 */
export function labourHydCost(gap: number): number {
    return Math.max(0, Math.floor(gap));
}

export function labourHydBuy(p: PlayerRecord, gap: number, purse: number): { ok: boolean; points: number; cost: number } {
    const cost = labourHydCost(gap);
    if (cost <= 0 || purse < cost) return { ok: false, points: 0, cost };
    labourHydAdd(p, Math.floor(gap));
    return { ok: true, points: Math.max(0, Math.floor(gap)), cost };
}

// ---- 礼包（921 / 922）----

function giftBoughtOf(st: LabourState, type: number): Record<string, number> {
    if (type === 1) {
        if (!st.gift2) st.gift2 = {};
        return st.gift2;
    }
    if (!st.gift1) st.gift1 = {};
    return st.gift1;
}

export function labourGiftPayload(p: PlayerRecord, type: number) {
    const st = labourStateOf(p);
    const bought = giftBoughtOf(st, type);
    const list = labourGiftRows(type).map((r) => ({ intValue: Number(bought[String(r.id)] ?? 0) || 0, strValue: String(r.id) }));
    return { list, hdEndTime: String(labourEndMs()) };
}

/** 买礼包：currPrice == 0 免费；moneyType == '10004' 扣绑钻（purse = p.gold）；20028 等人民币档一律拒绝。 */
export function labourGiftBuy(p: PlayerRecord, type: number, id: string, purse: number): { ok: boolean; it: number; price: number; moneyType: string; items: [string, number][] } {
    const fail = { ok: false, it: 0, price: 0, moneyType: '', items: [] as [string, number][] };
    const row = labourGiftRows(type).find((r) => String(r.id) === String(id));
    if (!row) return fail;
    const price = Number(row.currPrice) || 0;
    const moneyType = String(row.moneyType ?? '');
    if (price > 0) {
        if (moneyType !== '10004') return fail;
        if (purse < price) return fail;
    }
    const st = labourStateOf(p);
    const bought = giftBoughtOf(st, type);
    const limit = row.buyNum === undefined || row.buyNum === '' ? -1 : Number(row.buyNum);
    const used = Number(bought[String(row.id)] ?? 0) || 0;
    if (limit >= 0 && used >= limit) return fail;
    bought[String(row.id)] = used + 1;
    if (price > 0) labourHydAdd(p, 20);
    return { ok: true, it: used + 1, price, moneyType, items: pairs(row.awards) };
}

// ---- 兑换（923 / 924）----

export function labourExchangePayload(p: PlayerRecord, fu: number) {
    const st = labourStateOf(p);
    rollDay(st);
    const ex = st.ex ?? {};
    let total = 0;
    const huodongdata = labourExchangeRows().map((r) => {
        const used = Number(ex[String(r.id)] ?? 0) || 0;
        total += used;
        return { strValue: String(r.id), intValue: used };
    });
    return { huodongdata, ydcount: total, ydAllcount: Math.max(0, Math.floor(fu)), hdEndTime: String(labourEndMs()) };
}

export function labourExchangeCost(row: Row, qty: number): number {
    return (Number(row.currPrice) || 0) * Math.max(1, Math.floor(qty));
}

export function labourExchangeBuy(p: PlayerRecord, id: string, qty: number, fu: number): { ok: boolean; cost: number; items: [string, number][] } {
    const fail = { ok: false, cost: 0, items: [] as [string, number][] };
    const row = labourExchangeRows().find((r) => String(r.id) === String(id));
    if (!row) return fail;
    const st = labourStateOf(p);
    rollDay(st);
    const ex = st.ex ?? {};
    const used = Number(ex[String(row.id)] ?? 0) || 0;
    const limit = row.buyNum === undefined || row.buyNum === '' ? -1 : Number(row.buyNum);
    let n = Math.max(1, Math.floor(qty || 1));
    if (limit >= 0) n = Math.min(n, limit - used);
    if (n <= 0) return fail;
    const cost = labourExchangeCost(row, n);
    if (fu < cost) return fail;
    ex[String(row.id)] = used + n;
    labourHydAdd(p, 20 * n);
    return { ok: true, cost, items: labourItems(row.awards, n) };
}

// ---- 寻宝（926 / 927）----

function xbRoundRow(round: number): Row | undefined {
    const rows = labourXunBaoRows();
    return rows.find((r) => (Number(r.roundNum) || 0) === round) ?? rows[rows.length - 1];
}

function xbTier(round: number): number {
    const n = Number(xbRoundRow(round)?.treasureType ?? 0) || 1;
    return n === 2 ? 2 : 1;
}

function xbNeed(round: number): number {
    const n = Number(xbRoundRow(round)?.changeDrawNum ?? 0) || 0;
    return n > 0 ? n : 1;
}

export function labourJackpotOf(tier: number): Row[] {
    const rows = labourJackpotRows().filter((r) => (Number(r.treasureType) || 1) === tier);
    return rows.length ? rows : labourJackpotRows();
}

function xbOf(st: LabourState): { round: number; count: number; sum: number; got: Record<string, number> } {
    if (!st.xb || typeof st.xb !== 'object') st.xb = {};
    const xb = st.xb;
    const round = Math.max(1, Math.floor(Number(xb.round ?? 1)) || 1);
    const count = Math.max(0, Math.floor(Number(xb.count ?? 0)) || 0);
    const sum = Math.max(0, Math.floor(Number(xb.sum ?? 0)) || 0);
    if (!xb.got || typeof xb.got !== 'object') xb.got = {};
    return { round, count, sum, got: xb.got };
}

function saveXb(st: LabourState, round: number, count: number, sum: number): void {
    if (!st.xb || typeof st.xb !== 'object') st.xb = {};
    st.xb.round = round;
    st.xb.count = count;
    st.xb.sum = sum;
}

/** 寻宝面板：tanBaoJiangChi 覆盖当前轮 treasureType 的每一行奖池（客户端按 id 回写不判空）。 */
export function labourXunBaoPayload(p: PlayerRecord, items: { tempId: string; uuid: string; count: number }[] = []) {
    const st = labourStateOf(p);
    const xb = xbOf(st);
    const tier = xbTier(xb.round);
    const tanBaoJiangChi = labourJackpotOf(tier).map((r) => ({ intValue: Number(r.id) || 0, strValue: String(Number(xb.got[String(r.id)] ?? 0) || 0) }));
    return {
        tanBaoLunCi: xb.round,
        tanBaoCount: xb.count,
        tanBaoJiangChi,
        items,
        tanBaoSumCount: xb.sum,
    };
}

/** 确定性伪随机（同一次抽奖可复算，方便探针断言）。 */
function nextSeed(seed: number): number {
    return (seed * 1103515245 + 12345) % 2147483647;
}

/** 按 weight 加权抽一行；changeCount > 0 时限制单件可中次数（LabourDayJackpotData 里是 -1 = 不限）。 */
function pickJackpot(rows: Row[], got: Record<string, number>, seed: number): Row | null {
    const pool = rows.filter((r) => {
        const cap = Number(r.changeCount) || 0;
        return cap <= 0 || (Number(got[String(r.id)] ?? 0) || 0) < cap;
    });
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

/** 单抽/十连：has 是寻宝道具（xunBaoCost 的 tempId）当前数量；返回本次奖励与刷新后的面板。 */
export function labourXunBaoDraw(p: PlayerRecord, times: number, has: number) {
    const ten = Math.floor(times) >= 10;
    const need = labourXunBaoCost(ten);
    const cost = need.reduce((a, [, n]) => a + n, 0);
    const st = labourStateOf(p);
    const empty = { ok: false, need, items: [] as { tempId: string; uuid: string; count: number }[], payload: labourXunBaoPayload(p) };
    if (!need.length || has < cost) return empty;
    const xb = xbOf(st);
    let round = xb.round;
    let count = xb.count;
    let sum = xb.sum;
    const got = xb.got;
    const agg: Record<string, number> = {};
    let seed = sum * 7919 + 12345;
    const n = ten ? 10 : 1;
    let drawn = 0;
    for (let i = 0; i < n; i++) {
        const rows = labourJackpotOf(xbTier(round));
        if (!rows.length) break;
        seed = nextSeed(seed);
        const row = pickJackpot(rows, got, seed);
        if (!row) break;
        const id = String(row.id);
        got[id] = (Number(got[id] ?? 0) || 0) + 1;
        for (const [tid, k] of pairs(row.reward)) agg[tid] = (agg[tid] ?? 0) + k;
        drawn += 1;
        count += 1;
        sum += 1;
        if (count >= xbNeed(round)) {
            round += 1;
            count = 0;
        }
    }
    if (!drawn) return empty;
    saveXb(st, round, count, sum);
    labourHydAdd(p, 5 * drawn);
    const items = Object.keys(agg).map((tid, i) => ({ tempId: tid, uuid: 'xb-' + tid + '-' + sum + '-' + i, count: agg[tid] }));
    return { ok: true, need, items, payload: labourXunBaoPayload(p, items) };
}

// ---- 循环礼包（1762 / 1763）第 265 轮：改用 yuanjing 引擎（family 'ld'）----

/** 单行（id = LabourDayGift3Data.id，纯数字 1..16）。 */
export function labourGift3One(id: string) {
    return yjTaskRowOf('ld', null, id);
}

/** 全量快照 S2C_1763：RobotAccepttask{robotTask}，status 由累计充值台账真推。 */
export function labourGift3Payload(p?: PlayerRecord | null) {
    return yjSnapshot('ld', p ?? null);
}

/** 领取：委托 yuanjing.yjClaim（累计充值真源 = recharge 台账 RcState.total）。 */
export function labourGift3Claim(p: PlayerRecord, id: string, circulate?: unknown) {
    const r = yjClaim('ld', p, id, circulate);
    return { ok: r.ok, items: (r.grants ?? []).map((g) => [g.tempId, g.count] as [string, number]), result: r };
}
