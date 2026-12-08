/**
 * 第 87 轮：命运序章 Fate 家族（16 号 C2S + 1531/1532 两条只推 S2C）
 *
 *  1521  -            -> QDInfo           签到面板（红点：awards/leiJiAwards 里有 state==2）
 *  1522  IntStrMsg    -> IntStrs          领当日签到 {strValue:签到表 id, intValue:1 = 看广告补签}
 *  1523  -            -> QipanInfo        命运棋盘（curIndex 1 基、curQuanCount 圈数、list 每格累计次数）
 *  1524  IntMsg{it}   -> IntMsg{it}       骰子 {it:1 普通骰 / 2 定制骰}，回显 it = diceType
 *  1525  Int3Msg      -> （无）           走完骰子 {it1:diceType, it2:落点(1 基), it3:是否绕圈}
 *  1526  Int2Msg      -> （无）           踩到惊喜格 {it1:惊喜落点(1 基), it2:额外步数}
 *  1527  -            -> NewYearInfo      兑换商店（huodongdata = 兑换表 id + 已兑换数）
 *  1528  IntStrMsg    -> （无）           兑换 {intValue:数量, strValue:兑换 id}
 *  1529  IntMsg{it}   -> IntStrMsgList    礼包 {it:0 Gift1 / 1 Gift2}，intValue = 已购数
 *  1530  IntStrMsg    -> IntMsg           买礼包 {intValue:type, strValue:礼包 id}
 *  1533  -            -> RobotAccepttask  骰子任务（FateChessboardRwData）
 *  1534  IntStrMsg    -> IntStrMsg        领任务 {strValue:任务 id}
 *  1535  -            -> MibaoInfo        秘宝自选/开箱面板
 *  1536  IntsStrsMsg  -> （无）           自选四个秘宝 {strValue1..4, intValue1:轮次}
 *  1537  IntMsg{it}   -> （无）           重置自选 {it:轮次}
 *  1538  Int2Msg      -> IdMsg            开箱 {it1:轮次, it2:箱号 1..16}，str = 道具 id
 *  1531  （只推）     -> Int2Msg          it1 = 活动页开关 / it2 = 兑换页开关
 *  1532  （只推）     -> Accepttask       status 2 才亮任务红点（领完推 3）
 *
 * 载荷不变量（客户端这些消费者都不判空，缺 repeated 字段直接 TypeError）：
 *  1. QDInfo.awards 必须非空，且 awards[].qdIndex = **FateSingInData.id**（FateSigninView.getStatus
 *     拿渲染行的 i.id 反查）。state 语义（第 20O 轮按官服 20261123-1902 的 S2C_1521 实测校正）：
 *     1 未到该天（按钮显示「领取」但置灰）、2 今日可领（可点）、3 已领取（已领印章）、
 *     6 已过去但没签（显示「补签」按钮，看广告后发 1522 intValue:0）。旧注释的「1 已领 / 5 未到」是错的。
 *  2. QDInfo.hdEndTime / QipanInfo.hdEndTime / IntStrMsgList.hdEndTime / NewYearInfo.hdEndTime /
 *     MibaoInfo.hdEndTime 都是**毫秒字符串**，客户端一律 Number(t)/1e3 后喂 Timer。
 *  3. IntStrs.strs 必须是 FateSingInData.id 字符串 —— FateSigninView.getPanelReward 逐个
 *     getData(FateSingInData, s) 取 .item 拼奖励面板，给别的 id 只会弹空面板。
 *  4. QipanInfo.curIndex 是 **1 基**格号（客户端 _diceCount = curIndex-1，再按 0 基下标画高亮）；
 *     QipanInfo.list 的 Int2Strs.id 必须是 **FateChessboardData.id**（客户端 n.id == e.id 才显示 +次数）。
 *  5. 1525 的 it2 也是 1 基（客户端发 t[t.length-1]+1），it3 = 1 表示绕过了终点格（圈数 +1）。
 *  6. MibaoInfo.mibaoZixuanIdNum 是 IntStrMsg（strValue = FateTreasureData.id，intValue = 已选次数），
 *     客户端 checkMibaoZixuanLock 用它判断 changeCount 上限；长度 0 时改成只比 lun。
 *  7. 1536 成功必须**推** S2C_1536（客户端监听它清空 selectIdArr 并重发 1535），不是回包。
 *
 * 与客户端一致的规则：
 *  - 自选秘宝按稀有度限件：type 4 最多 1 件、3 最多 2 件、2 最多 3 件、1 最多 4 件（= 5-type，
 *    与 FateActManager.onSelectReward 同式）；lun > 当前轮次的秘宝不可选（checkMibaoZixuanLock）。
 *  - 开箱消耗 mibaoCostItemId，箱号 1..16 的钥匙数取自 FateConstantData 的 singleRaffleCost。
 *  - 棋盘普通骰消耗 qipanCost[0]，定制骰消耗 qipanCost[1]（客户端只负责动画，落点由 1525 上报）。
 *  - 礼包 currPrice > 0 走充值通道（客户端 sendRechargeById），服务端只结算 currPrice == 0 的免费档。
 *
 * 诚实边界：任务完成条件只实现 F_EverydaySignin（有签到记录）与 F_PlayerFight（1000+lv*20），
 * 其余条件一律 status=1（未完成）；秘宝轮次固定 1（lun 1 以外的秘宝锁着）；活动结束时间是
 * 进程内固定的 14 天窗口（FateConstantData 里没有结束时间列，重启会重新计时）。
 */
import { readFileSync } from 'node:fs';
import { zhanliOf } from '../../../core/playerview.ts';

const SEP = '\u0060';

export type Row = Record<string, string>;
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

/** "I0120031,1;I0020001,20;10004,20" -> [['I0120031',1],['I0020001',20],['10004',20]] */
export function fateItems(spec: unknown): [string, number][] {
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

/** 活动结束时间：毫秒，进程内固定 14 天（FateConstantData 没有结束时间列）。 */
export const FATE_END_MS = Date.now() + 14 * 86400e3;
export const FATE_END_TEXT = String(FATE_END_MS);

/** FateConstantData 的单值（key -> value 首行）。 */
export function fateConst(key: string): string {
    const row = readTable('FateConstantData').find((r) => r.key === key);
    return row ? strOf(row.value) : '';
}

/** qipanCost = "I0120029,I0120030"：普通骰 / 定制骰。 */
export function fateDiceItems(): [string, string] {
    const list = fateConst('qipanCost').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    return [list[0] ?? 'I0120029', list[1] ?? 'I0120030'];
}

export function fateMibaoItem(): string {
    return fateConst('mibaoCostItemId') || 'I0120031';
}

export function fateTokenItem(): string {
    return fateConst('exChangeItemId') || 'I0120032';
}

/** singleRaffleCost = "1,1;2,1;...;16,5"：第 index 箱（1..16）消耗的钥匙数。 */
export function fateBoxCost(index: number): number {
    for (const seg of fateConst('singleRaffleCost').split(';')) {
        const p = seg.split(',');
        if (intOf(p[0], -1) === index) return Math.max(1, intOf(p[1], 1));
    }
    return 1;
}

/** 棋盘格子数（FateChessboardData 行数，当前 48）。 */
export function fateBoardSize(): number {
    return readTable('FateChessboardData').length;
}

export interface FateState {
    /** 第几天可签（1 起）。第 20O 轮起只是**旧档兼容字段**：真实天数由 signinAnchor + 自然日算；
     *  旧档没有 anchor 时按它兜底当锚点日。 */
    signinDay?: number;
    /** 第 20O 轮：签到首日锚点 YYYY-MM-DD（首次打开面板的本地日期）。「今天是第几天」=
     *  1 + (今天 - 锚点) 的自然日差，所以漏签会自然出现 6（可补签）档。 */
    signinAnchor?: string;
    /** 第 20O 轮：最近一次「当日签到」成功的本地日期 YYYY-MM-DD —— 同一天只能领一次。 */
    signinLastDay?: string;
    /** 已领的签到表 id */
    signinClaimed?: string[];
    /** 棋盘当前格（0 基） */
    qipanPos?: number;
    qipanLoops?: number;
    /** 每格落点累计次数：key = FateChessboardData.id */
    qipanLand?: Record<string, number>;
    gift1?: Record<string, number>;
    gift2?: Record<string, number>;
    exchange?: Record<string, number>;
    exchangeTotal?: number;
    /** 任务 id -> status（3 = 已领取） */
    tasks?: Record<string, number>;
    mibaoStatus?: number;
    mibaoLunci?: number;
    mibaoSel?: string[];
    mibaoOpenIndex?: number[];
    mibaoOpenItems?: string[];
    mibaoPick?: Record<string, number>;
    actOpen?: number;
    exOpen?: number;
}

export interface FatePlayer {
    id?: string;
    lv?: number;
    items?: { tempId: string; count: number }[];
    fate?: FateState;
}

/** 取出（并按需创建）玩家的命运活动状态。 */
export function fateStateOf(p: FatePlayer | null | undefined): FateState {
    if (!p) return {};
    if (!p.fate) p.fate = {};
    const s = p.fate;
    if (!s.signinClaimed) s.signinClaimed = [];
    if (!s.qipanLand) s.qipanLand = {};
    if (!s.gift1) s.gift1 = {};
    if (!s.gift2) s.gift2 = {};
    if (!s.exchange) s.exchange = {};
    if (!s.tasks) s.tasks = {};
    if (!s.mibaoSel) s.mibaoSel = [];
    if (!s.mibaoOpenIndex) s.mibaoOpenIndex = [];
    if (!s.mibaoOpenItems) s.mibaoOpenItems = [];
    if (!s.mibaoPick) s.mibaoPick = {};
    if (s.signinDay === undefined) s.signinDay = 1;
    if (s.qipanPos === undefined) s.qipanPos = 0;
    if (s.qipanLoops === undefined) s.qipanLoops = 0;
    if (s.mibaoStatus === undefined) s.mibaoStatus = 0;
    if (s.mibaoLunci === undefined) s.mibaoLunci = 1;
    // 第 20O 轮：「今天是第几天」的锚点。首次取到状态就落锚（存档日期串），
    // 之后每天 +1 天 —— 只有这样才能既让漏签出现（6 可补签），又能把「同一天只能领一次」做实。
    if (typeof s.signinAnchor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.signinAnchor)) {
        s.signinAnchor = fateDayKey();
    }
    return s;
}

/** 服务器本地日期串 YYYY-MM-DD（与 modules/activity/signin.ts 的 today() 同口径）。 */
export function fateDayKey(d: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 从锚点到 now 的自然日差（0 = 当天）。 */
function fateDayDiff(anchor: string, nowMs: number): number {
    const a = Date.parse(anchor + 'T00:00:00');
    if (!Number.isFinite(a)) return 0;
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return Math.floor((d.getTime() - a) / 86400e3);
}

/**
 * 第 20O 轮：签到进度日 = 1 + 自然日差，封顶到签到表的行数。
 *   - 与官服 1521 抓包同形（20261123-1902：1/2=6 漏签、3=2 今日可领、4..7=1 未到）；
 *   - 旧档没有 anchor 时 fateStateOf 会补上（= 第一次开工那天），不会因为缺字段永远停在第 1 天。
 */
export function fateSigninDayOf(p: FatePlayer | null | undefined, nowMs: number = Date.now()): number {
    const s = fateStateOf(p);
    const n = Math.max(1, fateSigninRows().length);
    const legacy = Math.max(1, Math.min(n, intOf(s.signinDay, 1)));
    const cur = legacy + fateDayDiff(s.signinAnchor ?? fateDayKey(), nowMs);
    return Math.max(1, Math.min(n, cur));
}

export function fateItemCount(p: FatePlayer | null | undefined, tempId: string): number {
    return (p?.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

/** 探针用：清空本活动的存档状态（直接删键，存档里不留空壳）。 */
export function fateReset(p: FatePlayer | null | undefined): void {
    if (p) delete p.fate;
}

export function fateTableSizes() {
    return {
        signin: readTable('FateSingInData').length,
        exchange: readTable('FateExchangeData').length,
        treasure: readTable('FateTreasureData').length,
        task: readTable('FateChessboardRwData').length,
        gift1: readTable('FateGift1Data').length,
        gift2: readTable('FateGift2Data').length,
        board: fateBoardSize(),
    };
}

// ---------------- 1521 / 1522 签到 ----------------

export function fateSigninRows(): Row[] {
    return readTable('FateSingInData');
}

/**
 * 1521 QDInfo。state 取值按**官服抓包**（captures/official/20261123-1902 + 20261202-c1 的 S2C_1521）
 * 与客户端 FateSigninView.renderItem 反推：
 *   1 = 未到该天（按钮显示「领取」但置灰）
 *   2 = 今日可领（按钮可点）
 *   3 = 已领取（显示已领印章）
 *   6 = 已过去但没签（显示「补签」按钮，点它看广告发 1522 intValue=0）
 * 官服原始帧 59 字节里只出现 6/2/1 三种；3 由「领取成功后 1521 该档变 3」推定。
 */
export function fateSigninPayload(p: FatePlayer | null | undefined) {
    const s = fateStateOf(p);
    const claimed = new Set(s.signinClaimed ?? []);
    const day = fateSigninDayOf(p);
    const rows = fateSigninRows();
    const awards = (rows.length ? rows : [{ id: '1', day: '1', item: '' }]).map((r, i) => {
        const id = strOf(r.id) || String(i + 1);
        const d = intOf(r.day, i + 1);
        const state = claimed.has(id) ? 3 : d < day ? 6 : d === day ? 2 : 1;
        return { qdIndex: intOf(id, i + 1), state };
    });
    return {
        loginDays: (s.signinClaimed ?? []).length,
        // r313：官服 20261124-s1 的 S2C_1521 实测只有 loginDays/awards/hdEndTime 三个字段，
        // 没有 difday（客户端 FateSigninView 也只读这三个）⇒ 不再下发 difday，避免 wire 多字段。
        awards,
        leiJiAwards: [] as { id: string; state: number }[],
        hdEndTime: FATE_END_TEXT,
    };
}

/**
 * 1522 IntStrs{id, strs}：strs = 被领那天在 FateSingInData 里的 id（客户端拿它反查 item 拼奖励面板）。
 *
 * 第 20O 轮修「签到可以不受限制直接领取完成」：
 *   - 旧实现 signinDay 每领一次 +1，没有任何日期闸门 ⇒ 连点 7 次一天领完全部 7 天。
 *   - 现在 progress 由 fateSigninDayOf（自然日）算出，且**同一天只能正常签一次**（signinLastDay 闸门），
 *     这不依赖 ad 参数（客户端正常签发的 1522 不带 intValue，wire 上是 0，跟补签分不开 ⇒ 用行自身的天数判定：
 *       d === cur ⇒ 当日签到（一天一次）；d < cur ⇒ 补签（把过去漏签的那天补上，一天可补多天但总量封顶 7）；
 *       d > cur ⇒ 拒绝（未来档）。
 *   - 失败一律 code=-1（IntStrs 空 strs），客户端 getPanelReward 先判 0==code。
 */
export function fateSigninClaim(p: FatePlayer | null | undefined, dayId: unknown, ad = false) {
    const key = strOf(dayId);
    const rows = fateSigninRows();
    const row = rows.find((r) => strOf(r.id) === key) ?? rows.find((r) => strOf(r.day) === key);
    const miss = (code: string) => ({ ok: false, code, id: intOf(key, 0), strs: [] as string[], grants: [] as [string, number][], makeup: false });
    if (!row) return miss('no-row');
    const s = fateStateOf(p);
    const id = strOf(row.id);
    const d = intOf(row.day, 1);
    if ((s.signinClaimed ?? []).includes(id)) {
        return miss('claimed');
    }
    const cur = fateSigninDayOf(p);
    if (d > cur) return miss('future');
    const makeup = d < cur;
    if (!makeup) {
        const today = fateDayKey();
        if ((s.signinLastDay ?? '') === today) return miss('today-claimed');
        s.signinLastDay = today;
    }
    s.signinClaimed = [...(s.signinClaimed ?? []), id];
    return { ok: true, code: ad || makeup ? 'makeup' : 'ok', id: intOf(id, 0), strs: [id], grants: fateItems(row.item), makeup };
}

// ---------------- 1523 – 1526 命运棋盘 ----------------

/** 1523 QipanInfo。 */
export function fateQipanPayload(p: FatePlayer | null | undefined) {
    const s = fateStateOf(p);
    const size = Math.max(1, fateBoardSize());
    const pos = (((s.qipanPos ?? 0) % size) + size) % size;
    const land = s.qipanLand ?? {};
    const list = Object.keys(land)
        .filter((k) => (land[k] ?? 0) > 0)
        .map((k) => ({ id: intOf(k, 0), type: land[k] ?? 0, strs: [] as string[] }));
    return { curIndex: pos + 1, curQuanCount: s.qipanLoops ?? 0, list, hdEndTime: FATE_END_TEXT };
}

/** 1524：骰子只校验材料并回显 diceType（客户端自己摇普通骰，落点由 1525 上报）。 */
export function fateQipanDice(p: FatePlayer | null | undefined, diceType: unknown) {
    const type = intOf(diceType, 1) === 2 ? 2 : 1;
    const items = fateDiceItems();
    const need = { tempId: type === 2 ? items[1] : items[0], count: 1 };
    const ok = fateItemCount(p, need.tempId) >= need.count;
    return { ok, it: type, cost: ok ? [need] : ([] as { tempId: string; count: number }[]) };
}

/** 1525：落点由客户端上报（1 基），服务端记位置、记次数并发该格奖励。 */
export function fateQipanMove(p: FatePlayer | null | undefined, diceType: unknown, cell: unknown, looped: unknown) {
    const s = fateStateOf(p);
    const size = Math.max(1, fateBoardSize());
    const rows = readTable('FateChessboardData');
    const c = (((intOf(cell, 1) - 1) % size) + size) % size;
    s.qipanPos = c;
    if (intOf(looped, 0) !== 0) s.qipanLoops = (s.qipanLoops ?? 0) + 1;
    const row = rows[c];
    const grants: [string, number][] = [];
    if (row) {
        s.qipanLand = { ...(s.qipanLand ?? {}) };
        const id = strOf(row.id) || String(c + 1);
        s.qipanLand[id] = (s.qipanLand[id] ?? 0) + 1;
        if (intOf(row.type, 0) === 0) grants.push(...fateItems(row.awards));
    }
    return { ok: true, pos: c, loops: s.qipanLoops ?? 0, dice: intOf(diceType, 1), grants };
}

/** 1526：惊喜格额外前进 steps 格（服务端按 1 基格号换算）。 */
export function fateQipanSurprise(p: FatePlayer | null | undefined, cell: unknown, steps: unknown) {
    const s = fateStateOf(p);
    const size = Math.max(1, fateBoardSize());
    const rows = readTable('FateChessboardData');
    const from = (((intOf(cell, 1) - 1) % size) + size) % size;
    const step = Math.max(0, intOf(steps, 0));
    const to = (from + step) % size;
    s.qipanPos = to;
    const grants: [string, number][] = [];
    const seen = new Set<number>();
    for (const idx of [from, to]) {
        if (seen.has(idx)) continue;
        seen.add(idx);
        const row = rows[idx];
        if (!row) continue;
        s.qipanLand = { ...(s.qipanLand ?? {}) };
        const id = strOf(row.id) || String(idx + 1);
        s.qipanLand[id] = (s.qipanLand[id] ?? 0) + 1;
        if (intOf(row.type, 0) === 0) grants.push(...fateItems(row.awards));
    }
    return { ok: true, pos: to, steps: step, grants };
}

// ---------------- 1527 / 1528 兑换商店 ----------------

export function fateExchangeRows(): Row[] {
    return readTable('FateExchangeData');
}

/** 1527 NewYearInfo：huodongdata = 兑换表 id + 已兑换数；ydAllcount = 手上代币数。 */
export function fateShopPayload(p: FatePlayer | null | undefined) {
    const s = fateStateOf(p);
    const ex = s.exchange ?? {};
    const huodongdata = fateExchangeRows().map((r) => ({ strValue: strOf(r.id), intValue: ex[strOf(r.id)] ?? 0 }));
    return {
        huodongdata,
        ydcount: s.exchangeTotal ?? 0,
        ydAllcount: fateItemCount(p, fateTokenItem()),
        hdEndTime: FATE_END_TEXT,
    };
}

/** 1528：currPrice > 0 的档位按代币扣费，buyNum = -1 表示不限购。 */
export function fateShopBuy(p: FatePlayer | null | undefined, id: unknown, count: unknown) {
    const key = strOf(id);
    const n = Math.max(1, intOf(count, 1));
    const empty = { ok: false, cost: [] as { tempId: string; count: number }[], grants: [] as [string, number][] };
    const row = fateExchangeRows().find((r) => strOf(r.id) === key);
    if (!row) return empty;
    const s = fateStateOf(p);
    const limit = intOf(row.buyNum, -1);
    const bought = (s.exchange ?? {})[key] ?? 0;
    if (limit >= 0 && bought + n > limit) return empty;
    const price = Math.max(0, intOf(row.currPrice, 0));
    if (price > 0) {
        const need = { tempId: fateTokenItem(), count: price * n };
        if (fateItemCount(p, need.tempId) < need.count) return empty;
        s.exchange = { ...(s.exchange ?? {}) };
        s.exchange[key] = bought + n;
        s.exchangeTotal = (s.exchangeTotal ?? 0) + n;
        return { ok: true, cost: [need], grants: fateItems(row.awards).map(([t, c]) => [t, c * n] as [string, number]) };
    }
    s.exchange = { ...(s.exchange ?? {}) };
    s.exchange[key] = bought + n;
    s.exchangeTotal = (s.exchangeTotal ?? 0) + n;
    return { ok: true, cost: [] as { tempId: string; count: number }[], grants: fateItems(row.awards).map(([t, c]) => [t, c * n] as [string, number]) };
}

// ---------------- 1529 / 1530 礼包 ----------------

export function fateGiftRows(type: unknown): Row[] {
    return readTable(intOf(type, 0) === 1 ? 'FateGift2Data' : 'FateGift1Data');
}

/** 1529 IntStrMsgList：intValue = 已购数（客户端 buyNum > intValue 才亮红点）。 */
export function fateGiftPayload(p: FatePlayer | null | undefined, type: unknown) {
    const t = intOf(type, 0) === 1 ? 1 : 0;
    const s = fateStateOf(p);
    const bucket = (t === 1 ? s.gift2 : s.gift1) ?? {};
    const list = fateGiftRows(t).map((r) => ({ strValue: strOf(r.id), intValue: bucket[strOf(r.id)] ?? 0 }));
    return { list, hdEndTime: FATE_END_TEXT };
}

/** 1530：只结算 currPrice == 0 的免费档（付费档客户端走 sendRechargeById）。 */
export function fateGiftBuy(p: FatePlayer | null | undefined, type: unknown, giftId: unknown) {
    const t = intOf(type, 0) === 1 ? 1 : 0;
    const key = strOf(giftId);
    const row = fateGiftRows(t).find((r) => strOf(r.id) === key);
    if (!row) return { ok: false, it: 0, grants: [] as [string, number][] };
    if (Math.max(0, intOf(row.currPrice, 0)) > 0) return { ok: false, it: 0, grants: [] as [string, number][] };
    const s = fateStateOf(p);
    const bucket = t === 1 ? (s.gift2 ?? (s.gift2 = {})) : (s.gift1 ?? (s.gift1 = {}));
    const bought = bucket[key] ?? 0;
    if (bought >= Math.max(1, intOf(row.buyNum, 1))) return { ok: false, it: 0, grants: [] as [string, number][] };
    bucket[key] = bought + 1;
    return { ok: true, it: 1, grants: fateItems(row.awards) };
}

// ---------------- 1533 / 1534 / 1532 骰子任务 ----------------

export function fateTaskRows(): Row[] {
    return readTable('FateChessboardRwData');
}

function fateTaskIdOf(row: Row): string {
    return strOf(row.ID) || strOf(row.id);
}

/** status：1 未完成 / 2 可领取 / 3 已领取。 */
export function fateTaskStatus(p: FatePlayer | null | undefined, row: Row): number {
    const s = fateStateOf(p);
    const id = fateTaskIdOf(row);
    if ((s.tasks ?? {})[id] === 3) return 3;
    const kind = strOf(row.finishCondition);
    const pars = strOf(row.finishConditionPars);
    if (kind === 'F_EverydaySignin') return (s.signinClaimed ?? []).length > 0 ? 2 : 1;
    if (kind === 'F_PlayerFight') {
        const zl = p ? zhanliOf({ lv: intOf(p.lv, 1) } as any) : 0;
        return zl >= intOf(pars, 1e9) ? 2 : 1;
    }
    return 1;
}

/** 骰子任务当前进度（it2）。 */
export function fateTaskProgress(p: FatePlayer | null | undefined, row: Row): number {
    const kind = strOf(row.finishCondition);
    if (kind === 'F_PlayerFight') return p ? zhanliOf({ lv: intOf(p.lv, 1) } as any) : 0;
    if (kind === 'F_EverydaySignin') return (fateStateOf(p).signinClaimed ?? []).length;
    return 0;
}

/** 1533 RobotAccepttask。 */
export function fateTaskPayload(p: FatePlayer | null | undefined) {
    const robotTask = fateTaskRows().map((r) => ({
        id: fateTaskIdOf(r),
        status: fateTaskStatus(p, r),
        list: [{ it1: 0, it2: fateTaskProgress(p, r) }],
    }));
    return { robotTask };
}

/** 1534 IntStrMsg{strValue:任务 id, intValue:领取后状态}。 */
export function fateTaskClaim(p: FatePlayer | null | undefined, taskId: unknown) {
    const key = strOf(taskId);
    const row = fateTaskRows().find((r) => fateTaskIdOf(r) === key);
    if (!row) return { ok: false, id: key, status: 0, grants: [] as [string, number][] };
    const status = fateTaskStatus(p, row);
    if (status !== 2) return { ok: false, id: key, status, grants: [] as [string, number][] };
    const s = fateStateOf(p);
    s.tasks = { ...(s.tasks ?? {}) };
    s.tasks[key] = 3;
    return { ok: true, id: key, status: 3, grants: fateItems(row.awards) };
}

/** 1532 Accepttask 推送（status 2 亮红点、3 收灯）。 */
export function fateTaskPush(taskId: unknown, status: number, progress = 0) {
    return { id: strOf(taskId), status, list: [{ it1: 0, it2: progress }] };
}

/** 依 FateChessboardRwData 配置驱动生成未领任务推送列表（可按 finishCondition 过滤）。 */
export function fateTaskPushes(p: FatePlayer | null | undefined, condFilter?: string[]) {
    const out: Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> = [];
    for (const r of fateTaskRows()) {
        const cond = strOf(r.finishCondition);
        if (condFilter && !condFilter.includes(cond)) continue;
        const st = fateTaskStatus(p, r);
        if (st === 3) continue;
        out.push(fateTaskPush(fateTaskIdOf(r), st, fateTaskProgress(p, r)));
    }
    return out;
}

/** 1531 Int2Msg 推送：it1 = 活动页开关，it2 = 兑换页开关。 */
export function fateActStatePayload(p: FatePlayer | null | undefined) {
    const s = fateStateOf(p);
    return { it1: s.actOpen ?? 1, it2: s.exOpen ?? 1 };
}

// ---------------- 1535 – 1538 秘宝 ----------------

export function fateTreasureRows(): Row[] {
    return readTable('FateTreasureData');
}

export function fateTreasure(id: unknown): Row | undefined {
    const k = strOf(id);
    return fateTreasureRows().find((r) => strOf(r.id) === k);
}

/** 1535 MibaoInfo：mibaoGameStatus 0 自选 / 1 开箱。 */
export function fateMibaoPayload(p: FatePlayer | null | undefined) {
    const s = fateStateOf(p);
    const pick = s.mibaoPick ?? {};
    return {
        mibaoGameStatus: s.mibaoStatus ?? 0,
        mibaoGameLunci: s.mibaoLunci ?? 1,
        mibaoZixuanId: [...(s.mibaoSel ?? [])],
        boxOpenIndex: [...(s.mibaoOpenIndex ?? [])],
        boxOpenItemId: [...(s.mibaoOpenItems ?? [])],
        hdEndTime: FATE_END_TEXT,
        mibaoZixuanIdNum: fateTreasureRows().map((r) => ({ strValue: strOf(r.id), intValue: pick[strOf(r.id)] ?? 0 })),
    };
}

/** 1536：自选四件，稀有度上限 = 5 - type（与 FateActManager.onSelectReward 同式）。 */
export function fateMibaoPick(p: FatePlayer | null | undefined, ids: string[], lunci: number) {
    const s = fateStateOf(p);
    const uniq = [...new Set((ids ?? []).map((x) => strOf(x)).filter((x) => x.length > 0))];
    if (uniq.length !== 4) return { ok: false, code: 'need4', sel: [] as string[] };
    if (lunci !== (s.mibaoLunci ?? 1)) return { ok: false, code: 'lunci', sel: [] as string[] };
    const rows = fateTreasureRows();
    const perType: Record<number, number> = {};
    for (const id of uniq) {
        const row = rows.find((r) => strOf(r.id) === id);
        if (!row) return { ok: false, code: 'id', sel: [] as string[] };
        if (intOf(row.lun, 1) > lunci) return { ok: false, code: 'lock', sel: [] as string[] };
        const t = intOf(row.type, 1);
        perType[t] = (perType[t] ?? 0) + 1;
        if (perType[t] > Math.max(1, 5 - t)) return { ok: false, code: 'rarity', sel: [] as string[] };
    }
    s.mibaoSel = uniq;
    s.mibaoStatus = 1;
    s.mibaoPick = { ...(s.mibaoPick ?? {}) };
    for (const id of uniq) s.mibaoPick[id] = (s.mibaoPick[id] ?? 0) + 1;
    return { ok: true, code: 'ok', sel: uniq };
}

/** 1537：重置自选，回到 mibaoGameStatus = 0。 */
export function fateMibaoReset(p: FatePlayer | null | undefined, lunci: unknown) {
    const s = fateStateOf(p);
    if (intOf(lunci, s.mibaoLunci ?? 1) !== (s.mibaoLunci ?? 1)) return { ok: false };
    s.mibaoSel = [];
    s.mibaoStatus = 0;
    return { ok: true };
}

/** 1538：开第 index 箱（1..16），钥匙数取自 singleRaffleCost，奖励按自选列表轮转。 */
export function fateMibaoOpen(p: FatePlayer | null | undefined, lunci: unknown, index: unknown) {
    const s = fateStateOf(p);
    const idx = intOf(index, 0);
    const bad = { ok: false, code: 'bad', itemId: '', cost: [] as { tempId: string; count: number }[], grants: [] as [string, number][] };
    if (intOf(lunci, s.mibaoLunci ?? 1) !== (s.mibaoLunci ?? 1)) return { ...bad, code: 'lunci' };
    if ((s.mibaoStatus ?? 0) !== 1) return { ...bad, code: 'status' };
    if (!(idx >= 1 && idx <= 16)) return { ...bad, code: 'index' };
    if ((s.mibaoOpenIndex ?? []).includes(idx)) return { ...bad, code: 'opened' };
    const sel = s.mibaoSel ?? [];
    if (sel.length !== 4) return { ...bad, code: 'sel' };
    const cost = { tempId: fateMibaoItem(), count: fateBoxCost(idx) };
    if (fateItemCount(p, cost.tempId) < cost.count) return { ...bad, code: 'cost', cost: [cost] };
    const row = fateTreasureRows().find((r) => strOf(r.id) === sel[(idx - 1) % sel.length]);
    if (!row) return { ...bad, code: 'row' };
    const grants = fateItems(row.awards);
    s.mibaoOpenIndex = [...(s.mibaoOpenIndex ?? []), idx];
    s.mibaoOpenItems = [...(s.mibaoOpenItems ?? []), strOf(grants[0]?.[0])];
    return { ok: true, code: 'ok', itemId: strOf(grants[0]?.[0]), cost: [cost], grants };
}
