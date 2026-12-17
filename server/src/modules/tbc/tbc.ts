import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 89 轮：TBC 前夕活动（tbcqianxi）家族 15 号（签到 / 通行证 / 礼包 / 兑换 / 年兽入侵 / 排行）
 *
 *  1481  -            -> QDInfo            签到面板（TBCSignedData 每日档 + TBCSignedAwardData 累计档）
 *  1482  IntStrMsg    -> IdStrs            领签到 {strValue:id, intValue:0 每日 / 1 累计}
 *  1483  -            -> FundInfo          通行证面板（TBCPassData）
 *  1484  Int2Msg      -> IdStrs            领通行证奖励 {it1:-1, it2:0 普通档 / 1 高级档}
 *  1485  IntMsg{it}   -> FundInfo          买活跃度 {it:要补的点数}
 *  1486  IntMsg{it}   -> IntStrMsgList     礼包列表 {it:0 TBCGift1Data / 1 TBCGift2Data}
 *  1487  IntStrMsg    -> IntMsg            领免费礼包 {intValue:type, strValue:giftId}
 *  1488  -            -> NewYearInfo       兑换面板（TBCExchangeData + 庆典币 I0120026）
 *  1489  IntStrMsg    -> （无回包）          兑换 {intValue:数量, strValue:TBCExchangeData.id}
 *  1491  -            -> NianShouInfo      年兽入侵面板（阶段 / 血量 / 捐献 / 进入次数 / 排行）
 *  1493  IntMsg{it}   -> IntMsg            捐献 {it:捐献道具个数} -> {it:新的捐献百分比}
 *  1494  -            -> ArenaRankInfo     年兽排行
 *  1497  IntMsg{it}   -> MzTeam            打开年兽木桩房（复用 fubenroom 的木桩队伍）
 *  1498  Int2StrMsg   -> MzTeam            木桩加伙伴 {strValue:伙伴 id, intValue:3, intValue2:技能序号}
 *  1499  IntStrMsg    -> MzTeam            木桩移除伙伴 {intValue:3, strValue:伙伴 id}
 *
 * 载荷不变量（客户端这些消费者都不判空）：
 *  1. QDInfo.awards[].qdIndex = TBCSignedData.day；state 用 TBSignState
 *     （1 UnClaimable / 2 Claimable / 3 Claimed）；leiJiAwards[].id = TBCSignedAwardData.id。
 *  2. IdStrs.id 在签到里是**字符串档位**：'0' 表示每日签到（客户端据此查 TBCSignedData），
 *     其他值查 TBCSignedAwardData。
 *  3. FundInfo.list[].it1 = TBCPassData.id，it2 = 普通档状态，it3 = 高级档状态，
 *     状态枚举 0 未达成 / 1 可领 / 2 已领（TBCEvePassDlg 用 2 画已领框、1 高亮 findCount）。
 *  4. NewYearInfo.ydAllcount = 背包里庆典币数量（不是累计），ydcount = 今日已兑换次数；
 *     huodongdata[].strValue = TBCExchangeData.id、intValue = 已购次数。
 *  5. NianShouInfo.donate / nianshouHp 都是**百分比整数**（客户端 progress = x/100、文案 "x%"），
 *     remainingTime 是**毫秒**（客户端 startTimer 直接用），timeType 用 TimelineType
 *     （0 FIRST_DONATE / 1 FIRST_KILL_NIAN / 2 NIAN_REST_PERIOD_1 / 3 SECOND_DONATE
 *     / 4 SECOND_KILL_NIAN / 5 NIAN_REST_PERIOD_2；2/5 时客户端不画血量条）。
 *  6. MzTeam 由 fubenroom 的 mzTeamPayload 生成（playerInfo 的伙伴必须是 partnerPlayers() 里的
 *     ViewPlayer，playerview.viewPlayerOf 读不到佣兵的 items 会抛异常）。
 *
 * 与客户端一致的规则：
 *  - 签到每日档：day <= loginDays 才可领；累计档：达到 day 天数才可领。
 *  - 通行证活跃度来源只实现「买活跃度」（TBCConstData buyHuoYueDu 第一位是每点价格）。
 *  - 兑换只结算 currPrice == 0 的批次也可（付费档客户端走 TBCEveBuyCountDlg，同样发 1489），
 *    单价是庆典币数量；超出 buyNum 的批次拒绝。
 *  - 礼包只结算 currPrice == 0 的免费档（付费档客户端走 sendRechargeById，服务端不碰）。
 *  - 捐献：1 个 juanXianCost 道具 = 1% 捐献进度，满 100% 后停。
 *
 * 诚实边界：
 *  - 活动周期是**固定锚点滚动的 14 天窗口**（activityOpenTimeData 里的绝对时间是 2025 年的，
 *    本地无法真实开窗），窗口内 day 1..14 用来推年兽阶段。
 *  - 年兽血量/击杀是**确定性合成**（击杀次数来自本地记录，血量 = 100 - 击杀*25），没有真实战斗回填。
 *  - 排行榜是确定性合成榜（自己固定第 7 名 + 8 个假玩家），不接真实排行服务。
 */
import { readFileSync } from 'node:fs';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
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

function intOf(v: unknown, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function strOf(v: unknown): string {
    return v === undefined || v === null ? '' : String(v);
}

/** '10023,10;I0020001,50' -> [['10023',10],['I0020001',50]] */
export function tbcItems(spec: unknown): [string, number][] {
    return strOf(spec)
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .map((s) => {
            const part = s.split(',');
            return [strOf(part[0]).trim(), Math.max(0, intOf(part[1], 0))] as [string, number];
        })
        .filter((x) => x[0].length > 0 && x[1] > 0);
}

export function tbcConst(key: string): string {
    const row = readTable('TBCConstData').find((r) => r.key === key);
    return row ? strOf(row.value) : '';
}

export function tbcConstInt(key: string, fallback: number): number {
    const v = tbcConst(key);
    return v === '' ? fallback : intOf(v, fallback);
}

export const TBC_ANCHOR_MS = Date.UTC(2025, 0, 1);
export const TBC_WINDOW_DAYS = 14;

/** 活动窗口：14 天一轮、固定锚点滚动（保证活动常开，单机可测）。 */
export function tbcWindow(now = Date.now()) {
    const period = TBC_WINDOW_DAYS * 86400e3;
    const start = TBC_ANCHOR_MS + Math.floor((now - TBC_ANCHOR_MS) / period) * period;
    const end = start + period;
    return {
        start,
        end,
        day: Math.min(TBC_WINDOW_DAYS, Math.floor((now - start) / 86400e3) + 1),
        left: Math.max(0, Math.ceil((end - now) / 1000)),
        endSec: Math.floor(end / 1000),
    };
}

/** 年兽阶段（TimelineType），窗口 day 1..14 映射到 0..5。 */
export function tbcStageOf(day: number): number {
    if (day <= 3) return 0;
    if (day === 4) return 1;
    if (day <= 6) return 2;
    if (day <= 9) return 3;
    if (day === 10) return 4;
    return 5;
}

export function tbcSignRows(): Row[] {
    return readTable('TBCSignedData');
}

export function tbcSignAwardRows(): Row[] {
    return readTable('TBCSignedAwardData');
}

export function tbcPassRows(): Row[] {
    return readTable('TBCPassData');
}

export function tbcGiftRows(type: number): Row[] {
    return readTable(type === 1 ? 'TBCGift2Data' : 'TBCGift1Data');
}

export function tbcExchangeRows(): Row[] {
    return readTable('TBCExchangeData');
}

export function tbcRankRows(): Row[] {
    return readTable('TBCRankData');
}

/** 背包里某 tempId 的总数量（跨所有背包维度）。 */
export function tbcCount(p: PlayerRecord, tempId: string): number {
    return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

export interface TbcState {
    /** 本周期起点（ms），周期变了整份重置 */
    anchor?: number;
    /** 已领 TBCSignedData.id */
    sign?: string[];
    /** 已领 TBCSignedAwardData.id */
    signAward?: string[];
    /** 通行证活跃度 */
    pass?: number;
    /** 已购活跃度点数（仅统计用） */
    passBuy?: number;
    /** 已领普通档 TBCPassData.id */
    passNormal?: string[];
    /** 已领高级档 TBCPassData.id */
    passSuper?: string[];
    /** TBCGift1Data.id -> 已购次数 */
    gift1?: Record<string, number>;
    /** TBCGift2Data.id -> 已购次数 */
    gift2?: Record<string, number>;
    /** TBCExchangeData.id -> 已购次数 */
    ex?: Record<string, number>;
    /** 兑换计数日期 YYYY-MM-DD */
    exDay?: string;
    /** 今日兑换次数 */
    exToday?: number;
    /** 捐献百分比 0..100 */
    donate?: number;
    /** 击杀年兽次数 */
    kills?: number;
    /** 今日进入年兽副本次数 */
    enter?: number;
    /** 进入计数日期 */
    enterDay?: string;
}

function emptyTbc(anchor?: number): TbcState {
    return {
        anchor, sign: [], signAward: [], pass: 0, passBuy: 0, passNormal: [], passSuper: [],
        gift1: {}, gift2: {}, ex: {}, exDay: '', exToday: 0, donate: 0, kills: 0, enter: 0, enterDay: '',
    };
}

function todayKey(now = Date.now()): string {
    return new Date(now).toISOString().slice(0, 10);
}

/** 取（必要时重置）玩家本轮 TBC 状态；p 为空回临时态，不写盘。 */
export function tbcStateOf(p: PlayerRecord | null | undefined): TbcState {
    const win = tbcWindow();
    if (!p) return emptyTbc(win.start);
    let st = p.tbc;
    if (!st || st.anchor !== win.start) {
        st = emptyTbc(win.start);
        p.tbc = st;
    }
    st.sign = st.sign ?? [];
    st.signAward = st.signAward ?? [];
    st.pass = st.pass ?? 0;
    st.passBuy = st.passBuy ?? 0;
    st.passNormal = st.passNormal ?? [];
    st.passSuper = st.passSuper ?? [];
    st.gift1 = st.gift1 ?? {};
    st.gift2 = st.gift2 ?? {};
    st.ex = st.ex ?? {};
    st.donate = st.donate ?? 0;
    st.kills = st.kills ?? 0;
    st.exToday = st.exToday ?? 0;
    st.enter = st.enter ?? 0;
    const day = todayKey();
    if (st.exDay !== day) {
        st.exDay = day;
        st.exToday = 0;
    }
    if (st.enterDay !== day) {
        st.enterDay = day;
        st.enter = 0;
    }
    return st;
}

/** 累计登录天数（没有记录时按 1 天算，保证签到面板第一天就能领）。 */
export function tbcLoginDays(p: PlayerRecord): number {
    return Math.max(1, p.loginDays ?? 1);
}

/** 1481：QDInfo 签到面板。 */
export function tbcSignPayload(p: PlayerRecord) {
    const st = tbcStateOf(p);
    const days = tbcLoginDays(p);
    const win = tbcWindow();
    const awards = tbcSignRows().map((r) => {
        const d = intOf(r.day, 0);
        return {
            qdIndex: d,
            state: st.sign.includes(r.id) ? 3 : d <= days ? 2 : 1,
        };
    });
    const leiJiAwards = tbcSignAwardRows().map((r) => {
        const d = intOf(r.day, 0);
        return {
            id: strOf(r.id),
            state: st.signAward.includes(r.id) ? 3 : d <= days ? 2 : 1,
        };
    });
    return {
        loginDays: days,
        difday: Math.max(0, tbcSignRows().length - days),
        awards,
        leiJiAwards,
        hdEndTime: String(win.endSec * 1000),
    };
}

/** 1482：领签到。kind=0 每日档（id 是 TBCSignedData.id）/ 1 累计档（id 是 TBCSignedAwardData.id）。 */
export function tbcSignClaim(p: PlayerRecord, id: string, kind: number) {
    const st = tbcStateOf(p);
    const days = tbcLoginDays(p);
    if (kind === 1) {
        const row = tbcSignAwardRows().find((r) => r.id === id);
        if (!row) return { ok: false, reason: 'bad-id' };
        if (intOf(row.day, 0) > days) return { ok: false, reason: 'not-enough-days' };
        if (st.signAward.includes(id)) return { ok: false, reason: 'done' };
        st.signAward.push(id);
        return { ok: true, id: Number(id) || 0, strs: [strOf(row.item)], items: tbcItems(row.item) };
    }
    const row = tbcSignRows().find((r) => r.id === id);
    if (!row) return { ok: false, reason: 'bad-id' };
    if (intOf(row.day, 0) > days) return { ok: false, reason: 'not-enough-days' };
    if (st.sign.includes(id)) return { ok: false, reason: 'done' };
    st.sign.push(id);
    return { ok: true, id: 0, strs: [strOf(row.item)], items: tbcItems(row.item) };
}

/** 通行证档位状态：0 未达成 / 1 可领 / 2 已领。 */
function passState(count: number, need: number, claimed: boolean): number {
    if (claimed) return 2;
    return count >= need ? 1 : 0;
}

/** 1483 / 1485：FundInfo 通行证面板。 */
export function tbcPassPayload(p: PlayerRecord) {
    const st = tbcStateOf(p);
    const count = st.pass ?? 0;
    const list = tbcPassRows().map((r) => {
        const id = strOf(r.id);
        const need = intOf(r.conditionPara, 0);
        return {
            it1: intOf(id, 0),
            it2: passState(count, need, st.passNormal.includes(id)),
            it3: passState(count, need, st.passSuper.includes(id)),
        };
    });
    return {
        status: (st.passBuy ?? 0) > 0 || (st.passSuper ?? []).length > 0 ? 0 : 0,
        type: 1,
        count,
        list,
    };
}

/** 通行证是否购买高级档（本地没有充值链路，按「领过高级档」判定）。 */
export function tbcPassBought(p: PlayerRecord): boolean {
    return (tbcStateOf(p).passSuper ?? []).length > 0;
}

/** 1484：领通行证奖励（一次领完该档所有可领档位）。 */
export function tbcPassClaim(p: PlayerRecord, type: number) {
    const st = tbcStateOf(p);
    const count = st.pass ?? 0;
    const claimed = type === 1 ? st.passSuper : st.passNormal;
    const strs: string[] = [];
    const items: [string, number][] = [];
    for (const r of tbcPassRows()) {
        const id = strOf(r.id);
        if (count < intOf(r.conditionPara, 0)) continue;
        if (claimed.includes(id)) continue;
        const spec = type === 1 ? r.superRewards : r.rewards;
        for (const it of tbcItems(spec)) items.push(it);
        claimed.push(id);
        strs.push(id);
    }
    if (!strs.length) return { ok: false, reason: 'nothing' };
    return { ok: true, id: Math.max(0, Math.floor(type)), strs, items };
}

/** 1485：买活跃度（客户端发的 it = 要补的点数，金币单价取 TBCConstData buyHuoYueDu 第一位）。 */
export function tbcPassBuy(p: PlayerRecord, points: number) {
    const st = tbcStateOf(p);
    const n = Math.max(1, Math.floor(points));
    const raw = tbcConst('buyHuoYueDu');
    const per = Math.max(1, intOf(raw.split(',')[0], 1));
    const cost = n * per;
    if ((p.gold ?? 0) < cost) return { ok: false, reason: 'gold', cost };
    p.gold = (p.gold ?? 0) - cost;
    addDiamondSpent(p, cost);
    st.pass = (st.pass ?? 0) + n;
    st.passBuy = (st.passBuy ?? 0) + n;
    return { ok: true, cost, count: st.pass };
}

/** 1486：礼包列表（IntStrMsgList；list 每项 strValue=礼包 id、intValue=已购次数）。 */
export function tbcGiftPayload(p: PlayerRecord, type: number) {
    const st = tbcStateOf(p);
    const booked = type === 1 ? st.gift2 : st.gift1;
    const list = tbcGiftRows(type).map((r) => ({
        strValue: strOf(r.id),
        intValue: booked[strOf(r.id)] ?? 0,
    }));
    return { list, hdEndTime: String(tbcWindow().endSec * 1000) };
}

/** 1487：领免费礼包（只结算 currPrice == 0；付费档客户端走 sendRechargeById）。 */
export function tbcGiftBuy(p: PlayerRecord, type: number, giftId: string) {
    const st = tbcStateOf(p);
    const booked = type === 1 ? st.gift2 : st.gift1;
    const row = tbcGiftRows(type).find((r) => r.id === giftId);
    if (!row) return { ok: false, reason: 'bad-id' };
    if (intOf(row.currPrice, 0) > 0) return { ok: false, reason: 'paid' };
    const limit = intOf(row.buyNum, 1);
    const got = booked[giftId] ?? 0;
    if (limit >= 0 && got >= limit) return { ok: false, reason: 'limit' };
    booked[giftId] = got + 1;
    return { ok: true, count: got + 1, items: tbcItems(row.awards) };
}

/** 1488/1489 兑换币 id。 */
export function tbcExchangeCoinId(): string {
    return tbcConst('exChangeItemId') || 'I0120026';
}

/** 1488：NewYearInfo 兑换面板。 */
export function tbcExchangePayload(p: PlayerRecord) {
    const st = tbcStateOf(p);
    const coin = tbcExchangeCoinId();
    const huodongdata = tbcExchangeRows().map((r) => ({
        strValue: strOf(r.id),
        intValue: st.ex[strOf(r.id)] ?? 0,
    }));
    return {
        huodongdata,
        ydcount: st.exToday ?? 0,
        ydAllcount: tbcCount(p, coin),
        hdEndTime: String(tbcWindow().endSec * 1000),
    };
}

/** 兑换今日上限（TBCConstData 没这张配置时按 100 兜底）。 */
export function tbcExchangeTodayMax(): number {
    const v = tbcConstInt('banzhounianTodayMax', 100);
    return v > 0 ? v : 100;
}

/** 1489：兑换。qty = 数量（<=0 视为 1，客户端免费档会传 buyNum=-1）。 */
export function tbcExchangeBuy(p: PlayerRecord, id: string, qty: number) {
    const st = tbcStateOf(p);
    const row = tbcExchangeRows().find((r) => r.id === id);
    if (!row) return { ok: false, reason: 'bad-id' };
    const limit = intOf(row.buyNum, -1);
    const got = st.ex[id] ?? 0;
    let n = Math.floor(qty);
    if (!Number.isFinite(n) || n <= 0) n = 1;
    if (limit >= 0) n = Math.min(n, limit - got);
    if (n <= 0) return { ok: false, reason: 'limit' };
    const max = tbcExchangeTodayMax();
    if ((st.exToday ?? 0) + n > max) n = Math.max(0, max - (st.exToday ?? 0));
    if (n <= 0) return { ok: false, reason: 'today' };
    const price = Math.max(0, intOf(row.currPrice, 0));
    const cost = price * n;
    const coin = tbcExchangeCoinId();
    if (cost > 0) {
        if (tbcCount(p, coin) < cost) return { ok: false, reason: 'coin', cost };
        let left = cost;
        for (const it of p.items ?? []) {
            if (left <= 0) break;
            if (it.tempId !== coin) continue;
            const take = Math.min(it.count, left);
            it.count -= take;
            left -= take;
        }
        p.items = (p.items ?? []).filter((i) => i.count > 0);
    }
    st.ex[id] = got + n;
    st.exToday = (st.exToday ?? 0) + n;
    const items: [string, number][] = [];
    for (let k = 0; k < n; k++) for (const it of tbcItems(row.awards)) items.push(it);
    return { ok: true, cost, count: st.ex[id], today: st.exToday, items };
}

/** 合成排行榜：自己固定第 7 名 + 8 个确定性假玩家。 */
export function tbcRankPayload(p: PlayerRecord) {
    const st = tbcStateOf(p);
    const score = Math.round((st.donate ?? 0) * 3 + (st.kills ?? 0) * 120);
    const self = {
        id: p.id,
        name: p.name,
        lv: p.lv,
        fight: zhanliOf(p),
        score,
        isRobot: 0,
        rank: 7,
        curTouxinag: '',
        curChenghao: '',
        playerInfo: normView(viewPlayerOf(p)),
        vocation: p.vocation ?? 1,
        serverId: 's1',
        fan: 0,
        tbcLv: 0,
        curTouXiangKuang: '',
    };
    const robots = [
        { name: '年兽克星', lv: 180, score: 980 },
        { name: '除夕守夜人', lv: 172, score: 860 },
        { name: '爆竹小将', lv: 165, score: 740 },
        { name: '灯笼阿福', lv: 158, score: 620 },
        { name: '岁岁平安', lv: 150, score: 520 },
        { name: '红包装满', lv: 142, score: 420 },
        { name: '财神驾到', lv: 135, score: 330 },
        { name: '团团圆圆', lv: 128, score: 240 },
    ].map((r, i) => ({
        id: 'tbc-robot-' + (i + 1),
        name: r.name,
        lv: r.lv,
        fight: 1200 + r.lv * 20,
        score: r.score,
        isRobot: 1,
        rank: i + 1,
        curTouxinag: '',
        curChenghao: '',
        playerInfo: null,
        vocation: (i % 5) + 1,
        serverId: 's1',
        fan: 0,
        tbcLv: 0,
        curTouXiangKuang: '',
    }));
    const list = [self as Record<string, unknown>, ...robots]
        .sort((a, b) => Number(b.score) - Number(a.score))
        .map((r, i) => ({ ...r, rank: i + 1 }));
    return {
        arenaRankPlayer: list,
        myRank: self.rank,
        myScore: score,
        maxRank: 100,
    };
}

/** 1491：NianShouInfo 年兽入侵面板。 */
export function tbcNianPayload(p: PlayerRecord) {
    const st = tbcStateOf(p);
    const win = tbcWindow();
    const rank = tbcRankPayload(p);
    return {
        ranklist: rank,
        myRank: rank.myRank,
        timeType: tbcStageOf(win.day),
        time: win.left * 1000,
        nianshouHp: Math.max(0, 100 - (st.kills ?? 0) * 25),
        donate: Math.max(0, Math.min(100, Math.round(st.donate ?? 0))),
        // Batch26F TC-016：客户端 TBCEveManager.dealMsg_1491 用 enterCount>0 点亮参战红点、
        // TBCEveRuQinDlg.handleKillNianShou 把 enterCount 存 killNSCountToday 并在进本时 <=0 拦截，
        // 故 enterCount 是**剩余**次数（上限=TBCConstData.killNianShowCount=1），不是已用。
        enterCount: Math.max(0, tbcNianMax() - (st.enter ?? 0)),
        remainingTime: win.left * 1000,
    };
}

/** 1493：捐献。units = 道具个数，1 个 = 1% 捐献进度，同时消耗 juanXianCost 道具。 */
export function tbcNianDonate(p: PlayerRecord, units: number) {
    const st = tbcStateOf(p);
    let n = Math.floor(units);
    if (!Number.isFinite(n) || n <= 0) n = 1;
    const cost = tbcItems(tbcConstInt('juanXianCost', 0) ? tbcConst('juanXianCost') : 'I0120025,1');
    const need = cost.map(([tempId, c]) => ({ tempId, count: c * n }));
    for (const need1 of need) {
        if (tbcCount(p, need1.tempId) < need1.count) return { ok: false, reason: 'item', cost: need };
    }
    for (const need1 of need) {
        let left = need1.count;
        for (const it of p.items ?? []) {
            if (left <= 0) break;
            if (it.tempId !== need1.tempId) continue;
            const take = Math.min(it.count, left);
            it.count -= take;
            left -= take;
        }
    }
    p.items = (p.items ?? []).filter((i) => i.count > 0);
    const before = st.donate ?? 0;
    st.donate = Math.min(100, before + n);
    const reward = tbcItems(tbcConst('juanXianReward') || 'I0090111,1');
    return {
        ok: true,
        donate: Math.round(st.donate),
        gained: st.donate - before,
        items: reward.map(([tempId, c]) => [tempId, c * n] as [string, number]),
    };
}

/** 每日年兽可进入次数：TBCConstData.killNianShowCount（1.0.486 = 1），缺表回退 1。 */
export function tbcNianMax(): number {
    const n = tbcConstInt('killNianShowCount', 1);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

/**
 * 1492 进年兽副本：今日已用 >= 上限则拒绝（返回 -1，不累加）。
 * 客户端 TBCEveRuQinDlg.button_join 先判 killNSCountToday<=0 本地拦，再 sendMsgCallBack(1492)
 * 只认 code==0 关界面；服务端必须二次校验，超限回负码（activity handler 走 ackCode）。
 */
export function tbcNianEnter(p: PlayerRecord): number {
    const st = tbcStateOf(p);
    const used = st.enter ?? 0;
    if (used >= tbcNianMax()) return -1;
    st.enter = used + 1;
    return st.enter;
}

/** 击杀年兽（本地没有战斗回填，提供确定性入口给探针/后续战斗系统）。 */
export function tbcNianKill(p: PlayerRecord): number {
    const st = tbcStateOf(p);
    st.kills = (st.kills ?? 0) + 1;
    return st.kills;
}

/** ViewPlayer 的 serverId 统一成 sN 形态（客户端有多处 match(/s(\d+)/)）。 */
function normView(v: Record<string, any>) {
    const msg = (v.playerMsg ?? {}) as Record<string, any>;
    const raw = String(msg.serverId ?? '1');
    const tag = /^s\d+$/.test(raw) ? raw : 's' + (raw.replace(/[^0-9]/g, '') || '1');
    return { ...v, playerMsg: { ...msg, serverId: tag } };
}

/** 测试用：清表缓存。 */
export function tbcReset(): void {
    cache.clear();
}
