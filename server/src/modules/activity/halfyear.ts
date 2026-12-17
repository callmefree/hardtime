import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 101 轮：半周年活动 HalfYear 20 号（1311–1330）
 *
 * 换皮关系：HalfYear / AprilFools / Eleven 在客户端是完全镜像的三套 Manager（见
 * server/src/activities.ts 顶部）。第 85 轮只给三套做了只读结构桩，本轮把 hy 的 1311–1330
 * 全部落成**真实实现**（签到 / 战令 / 礼包 / 兑换 / 翻牌 / 大奖），apr 与 eve 继续用只读桩。
 *
 *  1311  -           -> QDInfo            签到面板（HalfYearSignedData 14 天 + SignedAwardData 累计 4 档）
 *  1312  IntStrMsg   -> IntStrs           领签到 {strValue:id, intValue:0 每日档 / 1 累计档}
 *  1313  -           -> FundInfo          战令面板（HalfYearPassData 12 档，免费档 + 付费档两列）
 *  1314  Int2Msg     -> IntStrs           领战令 {it1:-1（忽略）, it2:0 免费档 / 1 付费档}
 *  1315  IntMsg{it}  -> IntStrMsgList     礼包已购次数（it:0 Gift1Data / 1 Gift2Data）
 *  1316  IntStrMsg   -> IntMsg            领免费礼包 {intValue:组, strValue:id}；it 回领取后已购次数
 *  1317  -           -> NewYearInfo       兑换面板（HalfYearExchangeData + 庆典币 I0120047）
 *  1318  IntStrMsg   -> （无回包）         兑换 {intValue:数量, strValue:id}，只回空 ack
 *  1319  -           -> IntMsg            版本号兜底（客户端没有调用点，结构同 1330）
 *  1320  -           -> ZhuanPanInfo      翻牌面板（HalfYearZhuanPanData 35 格 + 大奖格 18）
 *  1321  -           -> IntStrMsgList     大奖列表（HalfYearZhuanPanPrizeData 15 档 + 已获得次数）
 *  1322  IdMsg       -> IdMsg             选大奖 {str:大奖 id}
 *  1323  -           -> IntMsg            重置一轮；it 回新一轮轮次
 *  1324  IntMsg{it}  -> IdMsg             翻一格 {it:pos}；str 回奖励 id（'18' = 大奖格）
 *  1325  -           -> Accepttask        藏品任务（结构桩：客户端无调用点）
 *  1326  IntStrMsg   -> IntStrMsg         任务奖励回显（结构桩）
 *  1327  -           -> RobotAccepttask   源晶任务（沿用 activities.ts 桩，见 index.ts）
 *  1328  IntMsg      -> FundInfo          战令刷新（客户端只借它触发 1313 重取）
 *  1329  -           -> IntMsg            活动开关 {it:1}
 *  1330  -           -> IntMsg            openVerNum（沿用 activities.ts 的 999）
 *
 * 载荷不变量（客户端这些消费者都不判空，缺 repeated 会直接 TypeError）：
 *  1. QDInfo.awards[].qdIndex 必须等于 SignedData.day，state 语义：1 未开启 / 2 可领 / 3 已领 /
 *     6 漏签可补（HalfYearSignedView 的补签按钮与 HalfYearSignedDlg 的 no_qian 都认 6）。
 *  2. IntStrs.id 是**档位**（0 每日签到 / 1 累计签到），客户端拿它选表：
 *     0 走 HalfYearSignedData，其余走 HalfYearSignedAwardData；strs 是已领 id 列表。
 *  3. FundInfo.list[] = {it1:PassData.id, it2:免费档状态, it3:付费档状态}，0 未达 / 1 可领 / 2 已领；
 *     count 是累计积分（进度条），status 1 = 已购战令。
 *  4. ZhuanPanInfo.prize.list[] = {intValue:pos, strValue:HalfYearZhuanPanData.id}，pos 1..35；
 *     strValue '18' 是「大奖格」标记（HalfYearPrizeDrawDlg 看到 '18' 用 bigRewardId 的 award 显示）。
 *  5. NewYearInfo.ydAllcount 必须是背包庆典币实时数量（ExchangeDlg 用它算够不够买）。
 *
 * 与客户端一致的规则：
 *  - 签到必须按天推进：只能领 days+1 那天，漏签的日子回 state 6（客户端补签走广告，服务端照收）；
 *  - 累计签到按 SignedAwardData.day 对 days 判定，领过回 3；
 *  - 战令 1314 只带 lane（it1 是 -1）：免费/付费各取「第一条达标且未领」的档位；
 *  - 礼包/兑换只结算 currPrice == 0（免费）或扣庆典币；人民币档客户端自己走 sendRechargeById；
 *  - 翻牌扣 zhuanPanCost（I0120046,1），同一格重复翻不扣费也不重复发奖；
 *  - 1323 重置只清牌面并 +1 轮，已获得的大奖次数跨轮保留（1321 的 count 用它）。
 *
 * 诚实边界：
 *  - 战令积分 passCount 只由本活动内行为累积（签到 +10、买礼包 +buyHuoYueDu），没有接全局活跃度；
 *  - 大奖格固定取 ConstData.bigRewardId（18），选中大奖时返回 '18' 并发该档 award；
 *  - 1325/1326/1328/1329 是结构桩（客户端要么没有调用点，要么只借它触发别的消息）；
 *  - 活动的 1881/1883/1887/1889（藏品/探宝/源晶任务）仍是第 85 轮桩，不在本批范围。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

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

/** 'a,1;b,2' -> [['a',1],['b',2]]（空列返回空数组） */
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

/** 'a,b' -> ['a','b'] */
function arrCol(spec: string): string[] {
    return String(spec ?? '').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
}

function num(v: string | undefined, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) && String(v ?? '') !== '' ? n : fallback;
}

// ---- 配置访问 ----
/** HalfYearConstData 是 key/value 表。 */
export function hyConst(key: string): string {
    const row = readTable('HalfYearConstData').find((r) => String(r.key) === key);
    return row ? String(row.value ?? '') : '';
}

/** 全局 ConstantData（key/value，banzhounianTodayMax 在这里而不是 HalfYearConstData）。 */
export function hyGlobal(key: string, fallback: string): string {
    const row = readTable('ConstantData').find((r) => String(r.key) === key);
    const v = row ? String(row.value ?? '') : '';
    return v !== '' ? v : fallback;
}

/** 兑换币（庆典币）id。 */
export function hyExchangeItemId(): string {
    return hyConst('exChangeItemId') || 'I0120047';
}

/** 每日兑换上限（banzhounianTodayMax）。 */
export function hyTodayMax(): number {
    return num(hyGlobal('banzhounianTodayMax', '200'), 200);
}

/** 翻牌消耗：zhuanPanCost 形如 'I0120046,1'。 */
export function hyFlipCost(): { tempId: string; count: number } {
    const p = pairs(hyConst('zhuanPanCost'));
    const first = p[0] ?? ['I0120046', 1];
    return { tempId: first[0], count: Math.max(1, first[1] || 1) };
}

/** 大奖格 id（ConstData.bigRewardId，默认 18）。 */
export function hyBigCell(): number {
    return num(hyConst('bigRewardId'), 18);
}

function verRows(name: string, ver: string): Row[] {
    return readTable(name).filter((r) => String(r.verNum ?? '0') === ver);
}

/** 每日签到表（verNum 0 免费档）。 */
export function hySignedRows(): Row[] {
    return verRows('HalfYearSignedData', '0');
}

/** 累计签到表（verNum 0）。 */
export function hySignedAwardRows(): Row[] {
    return verRows('HalfYearSignedAwardData', '0');
}

/** 战令档位表（verNum 0）。 */
export function hyPassRows(): Row[] {
    return verRows('HalfYearPassData', '0');
}

/** 兑换表（主档 verNum 是 -1，进阶档是 1）。 */
export function hyExchangeRows(): Row[] {
    return verRows('HalfYearExchangeData', '-1');
}

/** 礼包表：lane 0 -> Gift1Data（按金额），lane 1 -> Gift2Data（按 giftId）。 */
export function hyGiftRows(lane: number): Row[] {
    return verRows(lane === 1 ? 'HalfYearGift2Data' : 'HalfYearGift1Data', '0');
}

/** 翻牌格表：只保留 pos 非空的行（末尾有一条 pos 全空的占位行）。 */
export function hyZhuanRows(): Row[] {
    return readTable('HalfYearZhuanPanData').filter((r) => String(r.pos ?? '').trim() !== '');
}

/** 大奖表（verNum 0，15 档）。 */
export function hyPrizeRows(): Row[] {
    return verRows('HalfYearZhuanPanPrizeData', '0');
}

/** 藏品积分奖励表（1325 结构桩用）。 */
export function hyCangPinRewardRows(): Row[] {
    return readTable('HalfYearCangPinRewardData');
}

/** 活动结束时间（毫秒字符串）。activityOpenTimeData 已过期则顺延 7 天，与 sMbZ/mt/labourday 同策略。 */
export function hyEndMs(): number {
    const row = readTable('activityOpenTimeData').find((r) => String(r.id) === 'banzhounian_huodong');
    const sec = num(row?.endtime, 0);
    const ms = sec > 0 ? sec * 1000 : 0;
    return ms > Date.now() ? ms : Date.now() + 7 * 864e5;
}

// ---- 存档 ----
export interface HyState {
    /** 首次开启时间（只用于兜底 endTime） */
    startAt?: number;
    /** 已领的 SignedData.id */
    signed?: string[];
    /** 已签到天数（驱动「下一天可领」与累计档） */
    days?: number;
    /** 已领的 SignedAwardData.id */
    leiji?: string[];
    passBought?: boolean;
    passFree?: string[];
    passPaid?: string[];
    /** 战令积分（本活动内累积） */
    passCount?: number;
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    /** 兑换：id -> 已换次数 */
    ex?: Record<string, number>;
    exDay?: string;
    exToday?: number;
    /** 翻牌：轮次 1 起 */
    lun?: number;
    /** pos -> 奖励 id（'18' = 大奖格） */
    flipped?: Record<string, string>;
    bigPrize?: string;
    /** 每个大奖 id 已获得次数（1321 的 count） */
    won?: Record<string, number>;
    /** 累计翻牌数（跨轮） */
    flips?: number;
}

export function hyStateOf(p: PlayerRecord): HyState {
    if (!p.halfyear) p.halfyear = {};
    const st = p.halfyear;
    if (!st.startAt) st.startAt = Date.now();
    if (!st.lun || st.lun < 1) st.lun = 1;
    return st;
}

export function hyReset(p: PlayerRecord): void {
    delete p.halfyear;
}

function today(): string {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// ---- 签到（1311 / 1312）----
export function hyQdPayload(p: PlayerRecord) {
    const st = hyStateOf(p);
    const signed = new Set(st.signed ?? []);
    const days = Number(st.days ?? 0);
    const signedRows = hySignedRows();
    const awards = signedRows.map((r) => {
        const id = String(r.id);
        const day = num(r.day, num(r.id, 0));
        let state = 1;
        if (signed.has(id)) state = 3;
        else if (day === days + 1) state = 2;
        else if (day <= days) state = 6;
        return { qdIndex: day, state };
    });
    const leiji = new Set(st.leiji ?? []);
    const leiJiAwards = hySignedAwardRows().map((r) => {
        const id = String(r.id);
        const day = num(r.day, 0);
        const state = leiji.has(id) ? 3 : (days >= day ? 2 : 1);
        return { id, state };
    });
    return {
        loginDays: days,
        difday: Math.max(0, signedRows.length - days),
        awards: awards.length ? awards : [{ qdIndex: 1, state: 2 }],
        leiJiAwards,
        hdEndTime: String(hyEndMs()),
    };
}

/** 领签到：lane 0 = 每日档（SignedData），lane 1 = 累计档（SignedAwardData）。 */
export function hySign(p: PlayerRecord, id: string, lane: number): { ok: boolean; lane: number; strs: string[]; items: [string, number][] } {
    const st = hyStateOf(p);
    if (lane === 1) {
        const row = hySignedAwardRows().find((r) => String(r.id) === id);
        st.leiji = st.leiji ?? [];
        if (!row || st.leiji.includes(id)) return { ok: false, lane: 1, strs: st.leiji.slice(), items: [] };
        if (Number(st.days ?? 0) < num(row.day, 0)) return { ok: false, lane: 1, strs: st.leiji.slice(), items: [] };
        st.leiji.push(id);
        return { ok: true, lane: 1, strs: st.leiji.slice(), items: pairs(row.item) };
    }
    const row = hySignedRows().find((r) => String(r.id) === id);
    st.signed = st.signed ?? [];
    if (!row || st.signed.includes(id)) return { ok: false, lane: 0, strs: st.signed.slice(), items: [] };
    const day = num(row.day, num(row.id, 0));
    if (day > Number(st.days ?? 0) + 1) return { ok: false, lane: 0, strs: st.signed.slice(), items: [] };
    st.signed.push(id);
    st.days = Math.max(Number(st.days ?? 0), day);
    st.passCount = Number(st.passCount ?? 0) + 10;
    return { ok: true, lane: 0, strs: st.signed.slice(), items: pairs(row.item) };
}

// ---- 战令（1313 / 1314 / 1328）----
export function hyPassPayload(p: PlayerRecord) {
    const st = hyStateOf(p);
    const free = new Set(st.passFree ?? []);
    const paid = new Set(st.passPaid ?? []);
    const count = Number(st.passCount ?? 0);
    const list = hyPassRows().map((r) => {
        const id = String(r.id);
        const need = num(r.conditionPara, 0);
        const reach = count >= need;
        return {
            it1: num(r.id, 0),
            it2: free.has(id) ? 2 : (reach ? 1 : 0),
            it3: paid.has(id) ? 2 : (reach && st.passBought ? 1 : 0),
        };
    });
    return { status: st.passBought ? 1 : 0, type: 0, count, list };
}

/** 1328 买战令活跃度：1 点 = 1 绑钻（10004 → p.gold），封顶到末档 conditionPara。 */
export function hyPassBuy(
    p: PlayerRecord | null | undefined,
    pointsRaw: unknown,
): { ok: boolean; reason?: string; points: number; cost: number; count: number; max: number } {
    const rows = hyPassRows();
    const cap = rows.reduce((m, r) => Math.max(m, num(r.conditionPara, 0)), 0);
    const empty = { ok: false, reason: 'no-player', points: 0, cost: 0, count: 0, max: cap };
    if (!p) return empty;
    if (cap <= 0) return { ...empty, reason: 'no-config' };
    const st = hyStateOf(p);
    const count = Math.max(0, Number(st.passCount ?? 0));
    if (count >= cap) return { ...empty, reason: 'max', count, max: cap };
    let want = Math.floor(Number(pointsRaw ?? 0));
    if (!Number.isFinite(want) || want <= 0) return { ...empty, reason: 'bad-points', count, max: cap };
    if (count + want > cap) want = cap - count;
    const cost = want;
    const gold = Math.max(0, Math.floor(Number(p.gold ?? 0)));
    if (gold < cost) return { ...empty, reason: 'gold', points: want, cost, count, max: cap };
    p.gold = gold - cost;
    addDiamondSpent(p, cost);
    st.passCount = count + want;
    return { ok: true, points: want, cost, count: st.passCount, max: cap };
}

/** 领战令：lane 0 免费档 reward，lane 1 付费档 superRewards；一次领完该层全部达标未领档
 *  （batch57：客户端 1314 只传 lane、it1 恒 -1，点任一可领图标即全部收取）。 */
export function hyPassClaim(p: PlayerRecord, lane: number): { ok: boolean; rowId: string; ids: string[]; items: [string, number][] } {
    const st = hyStateOf(p);
    const count = Number(st.passCount ?? 0);
    const bucket = lane === 1 ? (st.passPaid = st.passPaid ?? []) : (st.passFree = st.passFree ?? []);
    if (lane === 1 && !st.passBought) return { ok: false, rowId: '', ids: [], items: [] };
    const rows = hyPassRows().slice().sort((a, b) => num(a.conditionPara, 0) - num(b.conditionPara, 0));
    const ids: string[] = [];
    const items: [string, number][] = [];
    for (const row of rows) {
        const id = String(row.id);
        if (bucket.includes(id)) continue;
        if (count < num(row.conditionPara, 0)) continue;
        bucket.push(id);
        ids.push(id);
        items.push(...pairs(lane === 1 ? row.superRewards : row.rewards));
    }
    if (!ids.length) return { ok: false, rowId: '', ids: [], items: [] };
    return { ok: true, rowId: ids[0], ids, items };
}

// ---- 礼包（1315 / 1316）----
export function hyGiftPayload(lane: number, p: PlayerRecord) {
    const st = hyStateOf(p);
    const owned = lane === 1 ? (st.gift2 ?? {}) : (st.gift1 ?? {});
    const list = hyGiftRows(lane).map((r) => ({ strValue: String(r.id), intValue: Number(owned[String(r.id)] ?? 0) }));
    return { list, hdEndTime: String(hyEndMs()) };
}

/** 领免费礼包（currPrice == 0）；人民币档客户端自己走充值，服务端恒失败。 */
export function hyGiftClaim(lane: number, p: PlayerRecord, id: string): { ok: boolean; bought: number; items: [string, number][] } {
    const st = hyStateOf(p);
    const owned = lane === 1 ? (st.gift2 = st.gift2 ?? {}) : (st.gift1 = st.gift1 ?? {});
    const row = hyGiftRows(lane).find((r) => String(r.id) === id);
    if (!row) return { ok: false, bought: 0, items: [] };
    const bought = Number(owned[id] ?? 0);
    const limit = num(row.buyNum, -1);
    if (num(row.currPrice, 0) !== 0) return { ok: false, bought, items: [] };
    if (limit >= 0 && bought >= limit) return { ok: false, bought, items: [] };
    owned[id] = bought + 1;
    st.passCount = Number(st.passCount ?? 0) + Math.max(1, num(hyConst('buyHuoYueDu'), 1));
    return { ok: true, bought: bought + 1, items: pairs(row.awards) };
}

// ---- 兑换（1317 / 1318）----
/** 背包里兑换币的数量（客户端 ydAllcount 同口径）。 */
export function hyCoinCount(p: PlayerRecord): number {
    const fu = hyExchangeItemId();
    let n = 0;
    for (const it of p.items ?? []) if (String(it.tempId) === fu) n += Number(it.count) || 0;
    return n;
}

export function hyExchangePayload(p: PlayerRecord) {
    const st = hyStateOf(p);
    const owned = st.ex ?? {};
    const day = today();
    if (st.exDay !== day) { st.exDay = day; st.exToday = 0; }
    const huodongdata = hyExchangeRows().map((r) => ({ strValue: String(r.id), intValue: Number(owned[String(r.id)] ?? 0) }));
    return {
        huodongdata,
        ydcount: Number(st.exToday ?? 0),
        ydAllcount: hyCoinCount(p),
        hdEndTime: String(hyEndMs()),
    };
}

/** 兑换结算：校验限购/每日上限/庆典币，返回扣费与奖励；调用方负责真正扣币发奖。 */
export function hyExchangeBuy(p: PlayerRecord, id: string, qty: number): { ok: boolean; cost: { tempId: string; count: number }[]; items: [string, number][] } {
    const st = hyStateOf(p);
    const row = hyExchangeRows().find((r) => String(r.id) === id);
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    if (!row) return { ok: false, cost: [], items: [] };
    const owned = st.ex = st.ex ?? {};
    const bought = Number(owned[id] ?? 0);
    const limit = num(row.buyNum, -1);
    if (limit >= 0 && bought + n > limit) return { ok: false, cost: [], items: [] };
    const day = today();
    if (st.exDay !== day) { st.exDay = day; st.exToday = 0; }
    if (Number(st.exToday ?? 0) + n > hyTodayMax()) return { ok: false, cost: [], items: [] };
    const need = (num(row.currPrice, 0) || 0) * n;
    if (need > hyCoinCount(p)) return { ok: false, cost: [], items: [] };
    owned[id] = bought + n;
    st.exToday = Number(st.exToday ?? 0) + n;
    const items: [string, number][] = [];
    for (const [tempId, count] of pairs(row.awards)) items.push([tempId, count * n]);
    return { ok: true, cost: need > 0 ? [{ tempId: hyExchangeItemId(), count: need }] : [], items };
}

// ---- 翻牌（1320–1324）----
export function hyZhuanPayload(p: PlayerRecord) {
    const st = hyStateOf(p);
    const flipped = st.flipped ?? {};
    const hd = String(hyEndMs());
    const list = Object.keys(flipped)
        .map((pos) => ({ intValue: Number(pos) || 0, strValue: String(flipped[pos]) }))
        .sort((a, b) => a.intValue - b.intValue);
    return {
        prize: { list, hdEndTime: hd },
        bigRewardId: String(st.bigPrize ?? ''),
        curLun: Number(st.lun ?? 1),
        hdEndTime: hd,
    };
}

/** 按 weight 抽一格普通奖励。 */
function rollCell(): string {
    const rows = hyZhuanRows().filter((r) => num(r.type, 0) === 0 && pairs(r.award).length > 0);
    const total = rows.reduce((n, r) => n + Math.max(0, num(r.weight, 0)), 0);
    if (!rows.length) return '';
    if (total <= 0) return String(rows[0].id);
    let pick = Math.floor(Math.random() * total) + 1;
    for (const r of rows) {
        pick -= Math.max(0, num(r.weight, 0));
        if (pick <= 0) return String(r.id);
    }
    return String(rows[rows.length - 1].id);
}

export function hyFlip(p: PlayerRecord, pos: number): { ok: boolean; already: boolean; awardId: string; items: [string, number][] } {
    const st = hyStateOf(p);
    st.flipped = st.flipped ?? {};
    const key = String(Math.floor(Number(pos) || 0));
    if (st.flipped[key]) return { ok: true, already: true, awardId: st.flipped[key], items: [] };
    const row = hyZhuanRows().find((r) => String(r.pos) === key);
    if (!row) return { ok: false, already: false, awardId: '', items: [] };
    const big = hyPrizeRows().find((r) => String(r.id) === String(st.bigPrize ?? ''));
    let awardId = String(row.id);
    let items: [string, number][] = [];
    if (num(row.type, 0) === 1 && Number(key) === hyBigCell() && big) {
        // 大奖格：回 '18' 让客户端用 bigRewardId 的 award 渲染，同时标记已获得一次
        awardId = String(hyBigCell());
        items = pairs(big.award);
        st.won = st.won ?? {};
        const id = String(st.bigPrize ?? '');
        st.won[id] = Number(st.won[id] ?? 0) + 1;
    } else if (num(row.type, 0) === 1 && Number(key) === hyBigCell()) {
        // 没选大奖时大奖格退化成普通格，避免出现空奖励
        awardId = rollCell();
        const pick = hyZhuanRows().find((r) => String(r.id) === awardId);
        items = pick ? pairs(pick.award) : [];
    } else {
        items = pairs(row.award);
    }
    st.flipped[key] = awardId;
    st.flips = Number(st.flips ?? 0) + 1;
    return { ok: true, already: false, awardId, items };
}

export function hyPrizeListPayload(p: PlayerRecord) {
    const st = hyStateOf(p);
    const won = st.won ?? {};
    const list = hyPrizeRows().map((r) => ({ strValue: String(r.id), intValue: Number(won[String(r.id)] ?? 0) }));
    return { list, hdEndTime: String(hyEndMs()) };
}

/** 选大奖：轮次不能超过当前轮，且累计翻牌数要达到 minCount。 */
export function hyChooseBig(p: PlayerRecord, id: string): { ok: boolean } {
    const st = hyStateOf(p);
    const row = hyPrizeRows().find((r) => String(r.id) === id);
    if (!row) return { ok: false };
    if (num(row.lun, 0) > Number(st.lun ?? 1)) return { ok: false };
    if (Number(st.flips ?? 0) < num(row.minCount, 0)) return { ok: false };
    st.bigPrize = id;
    return { ok: true };
}

/** 重置一轮：清牌面、轮次 +1；大奖与已获得次数保留。 */
export function hyResetRound(p: PlayerRecord): { ok: boolean; lun: number } {
    const st = hyStateOf(p);
    st.flipped = {};
    st.lun = Number(st.lun ?? 1) + 1;
    return { ok: true, lun: st.lun };
}

// ---- 结构桩（1325 / 1326 / 1329）----
/** 1325 Accepttask：藏品积分奖励档位（客户端没有调用点，按配置给结构合法列表）。 */
export function hyCangPinTaskPayload() {
    const list = hyCangPinRewardRows().map((r, i) => ({ it1: num(r.id, i + 1), it2: 0 }));
    return { list: list.length ? list : [{ it1: 1, it2: 0 }], status: 1, id: '' };
}

/** 1329 活动开关：半周年恒开。 */
export function hyOpenPayload() {
    return { it: 1 };
}
