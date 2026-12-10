/**
 * 第 86 轮：英雄纪元 heroJiYuan 家族（14 号 C2S + 2 号 S2C 推送）
 *
 *  1541  -            -> QDInfo              签到/活动主面板（红点源）
 *  1542  IntStrMsg    -> IntStrs             领当日签到奖（strs = 签到表 id 字符串）
 *  1543  IntMsg{it}   -> IntStrMsgList       礼包列表 it:0 = Gift1 / it:1 = Gift2
 *  1544  IntStrMsg    -> IntStrMsg           买礼包 {intValue:type, strValue:giftId}
 *  1545  -            -> SCInfoList          兑换商店列表（客户端只读 limitlist）
 *  1546  IntStrMsg    -> Int4StrMsg          商店购买 {intValue:count, strValue:shopId}
 *  1547  -            -> HeroJiYuanGoldInfo  奖池 + 每日任务列表
 *  1548  -            -> HeroJiYuanRankInfo  排行榜
 *  1549  IntMsg{it}   -> IdsMsg              扭蛋抽奖（it = 抽几次 1/5/10，strs 长度恒等于 it）
 *  1550  IntMsg{it}   -> HeroJiYuanCollectInfo 扭蛋收藏面板
 *  1551  IdMsg{str}   -> （无）              领取某一组（code 0 / -1，正文恒空）
 *  1552  -            -> NewYearInfo         兑换页（代币 + 商品已购数）
 *  1553  IntStrMsg    -> （无）              兑换购买 {intValue:count, strValue:id}（code 0 / -1）
 *  1556  IdMsg{str}   -> （无）              领取每日任务 {str:taskId}
 *  1554  （只推）     -> Int2Msg             it1=actOpenState / it2=exOpenState
 *  1555  （只推）     -> Accepttask          status 2 才会亮任务红点
 *
 * 载荷不变量（客户端这些回调都不判空，缺 repeated 字段会直接 TypeError）：
 *  1. QDInfo.awards 必须非空 —— dealMsg_1541 是 e.awards.some(x => 2 == x.state)；
 *     awards[].qdIndex 必须等于 HeroJiYuanSignedData 的 **id**（SignedView 用 getStatus(i.id) 反查）。
 *  2. QDInfo.hdEndTime / IntStrMsgList.hdEndTime / HeroJiYuanGoldInfo.endTime /
 *     HeroJiYuanRankInfo.endTime / NewYearInfo.hdEndTime 都是**毫秒字符串**，
 *     客户端一律 Number(t) / 1e3 后再喂 Timer。
 *  3. IntStrs.strs 必须是 HeroJiYuanSignedData 的 id 字符串数组 —— SignedView.getPanelReward
 *     对每个 s 做 getData(HeroJiYuanSignedData, s) 再取 s.item 拼奖励面板，给别的 id 会弹空面板。
 *  4. HeroJiYuanCollectInfo.list[].list 是 IntStrMsg（strValue = HeroEggData.id，intValue = 可抽数），
 *     EggsCollectList.id 是 **HeroEggGroupData 的 id 字符串**（renderItem 用它反查 iconId 列）；
 *     该 config 的 iconId 列存的是 "蛋id,权重;" 串，蛋 id 必须从这一列取，comb 列只是箱子归属。
 *  5. SCInfo.limitlist[].itemId 是 HeroJiYuanShopData 的 shopId **字符串**，
 *     type 被客户端当作「已购数量」用（-1 的 lifeMaxCount 表示不限购）。
 *  6. ArenaRankPlayer 的 curTouxinag / curChenghao / curTouXiangKuang 在 HOT proto 里是 string，
 *     回数字会在编码期 verify 失败（第 80 轮踩过同一个坑）。
 *
 * 活动结束时间：activityOpenTimeData 里**没有**英雄纪元的活动 key（只有 chunjie_bigHongBao /
 * yuanzhengwaiyu_huodong 等），所以只能合成一个进程内固定的 7 天窗口，重启会重新计时。
 *
 * 诚实边界（第 228 轮改写）：本家族现在**写存档**（落 p.hjy）：
 *   - 1549 真扣扭蛋币 niudanCost、按 HeroEggData.weight 加权抽、记 p.hjy.eggs、type=3 空蛋档发 award 列；
 *   - 1551 按「集齐 iconId 列全部蛋」判定，真发 HeroEggGroupData.awards，记 p.hjy.claimed；
 *   - 1553 真扣英魂 exChangeItemId（单价 currPrice × 数量），真发 HeroJiYuanExchangeData.awards，记 p.hjy.exch。
 * 仍是「本地设计值·非官方还原」的只有两处：buyNum<0 组的领取上限按 1 次、niuDanChouNum 的语义推断。
 * 既存缺口（本轮不动）：1542 签到 / 1544 礼包 / 1546 商店 / 1556 任务仍只回 code，
 * 所以扭蛋币 I0120033 目前只能靠 GM 或老存档获得。
 */
import { readFileSync } from 'node:fs';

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

/** 玩家侧最小信息（避免为此引入 store 的循环依赖）。 */
export interface HjyPlayer {
    id: string;
    name: string;
    lv: number;
    vocation?: number;
}

export const HJY_ACT_NAME = '英雄纪元';

/** 合成活动结束时间：毫秒，进程内固定。 */
export const HJY_END_MS = Date.now() + 7 * 86400e3;

/** 服务器本地日期串 YYYY-MM-DD（与 activity/signin.ts 的 today() 同口径）。 */
export function hjyDayKey(d: Date = new Date()): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function hjyDayDiff(anchor: string, nowMs: number): number {
    const a = Date.parse(anchor + 'T00:00:00');
    if (!Number.isFinite(a)) return 0;
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return Math.floor((d.getTime() - a) / 86400e3);
}

export function hjySigninRows(): Row[] {
    return readTable('HeroJiYuanSignedData');
}

/** 第 20O 轮：纪元签到进度日 = 1 + (今天 - 首日锚点)，封顶到签到表行数。 */
export function hjySigninDayOf(p: HjyPlayerEx | null | undefined, nowMs: number = Date.now()): number {
    const s = hjyStateOf(p);
    const rows = hjySigninRows();
    const n = Math.max(1, rows.length);
    if (typeof s.signAnchor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.signAnchor)) s.signAnchor = hjyDayKey(new Date(nowMs));
    return Math.max(1, Math.min(n, 1 + hjyDayDiff(s.signAnchor, nowMs)));
}

/**
 * 1541 QDInfo。state 取值按**官服抓包**（captures/official/20261202-c1 的 S2C_1541：
 * loginDays=0 + awards 依次 6/6/6/2/1/1/1）与客户端 heroJiYuanSignedView.renderItem 反推，
 * 与命运序章 1521 同一套编码：
 *   1 = 未到该天（按钮显示「领取」但置灰；官方抓包在活动未开时只回 hdEndTime、awards 为空）
 *   2 = 今日可领（按钮可点 ⇒ 客户端发 C2S_1542 {strValue:id}）
 *   3 = 已领取（客户端显示已领印章、按钮隐藏）
 *   6 = 已过去但没签（客户端显示「补签」按钮，点它看广告后发 C2S_1542 {strValue:id,intValue:0}）
 *
 * 旧实现（第 86 轮至 20N）恒发 state=1、loginDays=0 ⇒ 客户端按钮永远置灰、点不动，
 * 这就是「纪元签到无法领取」的直接原因（awards 里没有任何 state==2 的档）。
 */
export function hjySignedPayload(p?: HjyPlayerEx | null) {
    const s = hjyStateOf(p ?? null);
    const rows = hjySigninRows();
    const claimed = new Set(s.signed ?? []);
    const day = hjySigninDayOf(p ?? null);
    const awards = (rows.length ? rows : [{ id: '1', day: '1', item: '' }]).map((r, i) => {
        const id = String(r.id || i + 1);
        const d = intOf(r.day, i + 1);
        const state = claimed.has(id) ? 3 : d < day ? 6 : d === day ? 2 : 1;
        return { qdIndex: intOf(id, i + 1), state };
    });
    return {
        loginDays: (s.signed ?? []).length,
        difday: 0,
        awards,
        leiJiAwards: [] as { id: string; state: number }[],
        hdEndTime: String(HJY_END_MS),
    };
}

/**
 * 1542 IntStrs{id, strs}：领签到。strs 必须是 HeroJiYuanSignedData.id —— 客户端
 * getPanelReward 对每个 s 做 getData(HeroJiYuanSignedData, s).item 拼奖励面板，再去 getNewData()（重发 1541）。
 *
 * 第 20O 轮修「纪元签到无法领取 + 可无限领」：
 *   - 旧实现只 echo 一份 payload，不发奖、不记账 ⇒ 即使按钮能点，领了也不会变已领、也拿不到东西；
 *   - 现在：data.signed 记账，同日只能正常签一次（signLastDay 闸门），过去漏签档可补签，未来档拒绝。
 */
export function hjySigninClaim(p: HjyPlayerEx | null | undefined, dayId: unknown) {
    const key = String(dayId ?? '');
    const rows = hjySigninRows();
    const row = rows.find((r) => String(r.id) === key) ?? rows.find((r) => String(r.day) === key);
    const miss = (code: string) => ({ ok: false, code, id: intOf(key, 0), strs: [] as string[], grants: [] as [string, number][], makeup: false });
    if (!row) return miss('no-row');
    const s = hjyStateOf(p ?? null);
    const id = String(row.id || key);
    const d = intOf(row.day, 1);
    if ((s.signed ?? []).includes(id)) return miss('claimed');
    const cur = hjySigninDayOf(p ?? null);
    if (d > cur) return miss('future');
    const makeup = d < cur;
    if (!makeup) {
        const today = hjyDayKey();
        if ((s.signLastDay ?? '') === today) return miss('today-claimed');
        s.signLastDay = today;
    }
    s.signed = [...(s.signed ?? []), id];
    return { ok: true, code: makeup ? 'makeup' : 'ok', id: intOf(id, 0), strs: [id], grants: hjyItems(row.item), makeup };
}

/** 1542 IntStrs：strs = 被领的那几天在 HeroJiYuanSignedData 里的 id。 */
export function hjySignedRewardPayload(dayId: unknown) {
    const key = String(dayId ?? '');
    const rows = readTable('HeroJiYuanSignedData');
    const ids = rows.filter((r) => r.id === key || r.day === key).map((r) => r.id);
    return { id: intOf(key, 0), strs: ids };
}

/** 礼包表：1543{it:0} = Gift1Data（每日/限时礼包），{it:1} = Gift2Data（充值档礼包）。 */
export function hjyGiftRows(type: unknown): Row[] {
    return readTable(intOf(type, 0) === 1 ? 'HeroJiYuanGift2Data' : 'HeroJiYuanGift1Data');
}

/** 1543 IntStrMsgList：intValue = 已购数量，客户端用 buyNum > intValue 亮红点。 */
export function hjyGiftPayload(type: unknown, p?: HjyPlayerEx | null) {
    const t = intOf(type, 0) === 1 ? 1 : 0;
    const gifts = (p?.hjy as { gifts?: Record<string, number> } | undefined)?.gifts ?? {};
    const list = hjyGiftRows(t).map((r) => ({ strValue: r.id, intValue: gifts[`${t}_${r.id}`] ?? 0 }));
    return { list, hdEndTime: String(HJY_END_MS) };
}

/** 1544 礼包购买校验：type=0 扣游戏内货币（10004 等），type=1 充值档按 20M 规则直发不扣费。 */
export function hjyGiftBuy(p: HjyPlayerEx | null | undefined, type: unknown, giftId: unknown) {
    const t = intOf(type, 0) === 1 ? 1 : 0;
    const key = String(giftId ?? '');
    const no = { ok: false, code: '', id: key, type: t, cost: [] as { tempId: string; count: number }[], grants: [] as [string, number][] };
    if (!p) return { ...no, code: 'no-player' };
    const row = hjyGiftRows(t).find((r) => r.id === key);
    if (!row) return { ...no, code: 'no-row' };
    const s = hjyStateOf(p) as HjyState & { gifts?: Record<string, number> };
    const gifts = s.gifts ?? {};
    const gKey = `${t}_${key}`;
    const bought = gifts[gKey] ?? 0;
    const limit = intOf(row.buyNum, -1);
    if (limit >= 0 && bought >= limit) return { ...no, code: 'limit' };
    const price = Math.max(0, intOf(row.currPrice, 0));
    const moneyType = String(row.moneyType ?? '').trim();
    const cost = (t === 0 && price > 0 && moneyType) ? [{ tempId: moneyType, count: price }] : [];
    return { ok: true, code: 'ok', id: key, type: t, cost, grants: hjyItems(row.awards) };
}

export function hjyGiftCommit(p: HjyPlayerEx | null | undefined, type: unknown, giftId: unknown): number {
    if (!p) return 0;
    const t = intOf(type, 0) === 1 ? 1 : 0;
    const gKey = `${t}_${String(giftId ?? '')}`;
    const s = hjyStateOf(p) as HjyState & { gifts?: Record<string, number> };
    const gifts = s.gifts ?? (s.gifts = {});
    gifts[gKey] = (gifts[gKey] ?? 0) + 1;
    return gifts[gKey];
}

/** 1544 IntStrMsg：intValue = 本次买到几件（1 = 成功，0 = 礼包 id 不存在）。 */
export function hjyGiftBuyPayload(type: unknown, giftId: unknown) {
    const key = String(giftId ?? '');
    const hit = hjyGiftRows(type).some((r) => r.id === key);
    return { intValue: hit ? 1 : 0, strValue: key };
}

/** 1545 SCInfoList：limitlist 每行 = 一个 shopId，type 被客户端当作已购数量。 */
export function hjyShopPayload(p?: HjyPlayerEx | null) {
    const shop = (p?.hjy as { shop?: Record<string, number> } | undefined)?.shop ?? {};
    const limitlist = readTable('HeroJiYuanShopData').map((r) => ({
        itemId: r.shopId,
        count: intOf(r.itemCount, 0),
        counter: 0,
        type: shop[r.shopId] ?? 0,
        countweek: 0,
        openStatus: 1,
        monthCount: 0,
        currentPeriodLimit: intOf(r.lifeMaxCount, 0),
        limitCount: intOf(r.buylv, 0),
    }));
    return { itemlist: [] as { key: string; value: number; verNum: number }[], limitlist, curYouQingLun: 0 };
}

/** 1546 商店购买校验：扣 moneyType（10004/10003）× currPrice × n，记 p.hjy.shop。 */
export function hjyShopBuy(p: HjyPlayerEx | null | undefined, shopId: unknown, count: unknown) {
    const key = String(shopId ?? '');
    const no = { ok: false, code: '', id: key, n: 0, cost: [] as { tempId: string; count: number }[], grants: [] as [string, number][] };
    if (!p) return { ...no, code: 'no-player' };
    const row = readTable('HeroJiYuanShopData').find((r) => r.shopId === key);
    if (!row) return { ...no, code: 'no-row' };
    const s = hjyStateOf(p) as HjyState & { shop?: Record<string, number> };
    const shop = s.shop ?? {};
    const bought = shop[key] ?? 0;
    const limit = intOf(row.lifeMaxCount, -1);
    let n = Math.max(1, Math.min(999, intOf(count, 1)));
    if (limit >= 0) n = Math.min(n, limit - bought);
    if (n <= 0) return { ...no, code: 'limit' };
    const price = Math.max(0, intOf(row.currPrice, 0));
    const moneyType = String(row.moneyType ?? '').trim();
    const cost = (price > 0 && moneyType) ? [{ tempId: moneyType, count: price * n }] : [];
    const itemId = String(row.itemId ?? '').trim();
    const itemCount = Math.max(1, intOf(row.itemCount, 1)) * n;
    return { ok: true, code: 'ok', id: key, n, cost, grants: itemId ? [[itemId, itemCount] as [string, number]] : [] };
}

export function hjyShopCommit(p: HjyPlayerEx | null | undefined, shopId: unknown, n: number): number {
    if (!p) return 0;
    const key = String(shopId ?? '');
    const s = hjyStateOf(p) as HjyState & { shop?: Record<string, number> };
    const shop = s.shop ?? (s.shop = {});
    shop[key] = (shop[key] ?? 0) + Math.max(0, intOf(n, 0));
    return shop[key];
}

/** 1546 Int4StrMsg：intValue = 购买数量（0 = 商品不存在）。 */
export function hjyShopBuyPayload(shopId: unknown, count: unknown) {
    const key = String(shopId ?? '');
    const hit = readTable('HeroJiYuanShopData').some((r) => r.shopId === key);
    const num = Math.max(1, intOf(count, 1));
    return { intValue2: 0, intValue3: 0, intValue: hit ? num : 0, strValue: key, intValue4: 0, intValue5: 0, intValue6: 0 };
}

/** 1547 HeroJiYuanGoldInfo：奖池 + HeroGoldTaskData 四问。status 1 = 未完成（不亮红点）。 */
export function hjyGoldPayload() {
    const list = readTable('HeroGoldTaskData').map((r) => ({
        id: r.id,
        status: 1,
        list: [{ it1: 0, it2: 1 }],
    }));
    // HeroJiYuanGoldInfo.endTime 在 proto 里是 int64 —— 这里的 **必须是 number**，
    // 传字符串会在编码期 verify 失败（HeroJiYuanGoldInfo.endTime: integer|Long expected）。
    return { poolNum: 0, endTime: HJY_END_MS, list };
}

/** 1555 Accepttask 推送：status 3 = 已领取（客户端只在 2 时亮红点）。 */
export function hjyTaskClaimPayload(taskId: unknown) {
    return { id: String(taskId ?? ''), status: 3, list: [] as { it1: number; it2: number }[] };
}

/** 1554 Int2Msg 推送：it1 = 活动页签开关，it2 = 兑换页签开关。 */
export function hjyActStatePayload() {
    return { it1: 1, it2: 1 };
}

const RANK_ROBOTS = [
    { name: '凌霄渡', score: 3200, lv: 60, fight: 8200, vocation: 1 },
    { name: '踏雪寻梅', score: 2600, lv: 55, fight: 7400, vocation: 2 },
    { name: '逐月行', score: 1800, lv: 48, fight: 6100, vocation: 3 },
];

/** 1548 HeroJiYuanRankInfo：三名机器人与自己。 */
export function hjyRankPayload(p: HjyPlayer | null) {
    const arenaRankPlayer = RANK_ROBOTS.map((r, i) => ({
        id: 'hjy-r' + (i + 1),
        name: r.name,
        lv: r.lv,
        fight: r.fight,
        score: r.score,
        isRobot: 1,
        rank: i + 1,
        curTouxinag: '',
        curChenghao: '',
        vocation: r.vocation,
        serverId: 's1',
        fan: 0,
        tbcLv: 0,
        curTouXiangKuang: '',
    }));
    const myScore = p ? Math.max(0, intOf(p.lv, 1) * 20) : 0;
    if (p) {
        arenaRankPlayer.push({
            id: p.id,
            name: p.name,
            lv: intOf(p.lv, 1),
            fight: myScore,
            score: myScore,
            isRobot: 0,
            rank: RANK_ROBOTS.length + 1,
            curTouxinag: '',
            curChenghao: '',
            vocation: intOf(p.vocation, 0),
            serverId: 's1',
            fan: 0,
            tbcLv: 0,
            curTouXiangKuang: '',
        });
    }
    return {
        arenaRankPlayer,
        myRank: p ? RANK_ROBOTS.length + 1 : 0,
        myScore,
        status: 1,
        // int64：同样必须是 number（见 hjyGoldPayload 的注释）
        endTime: HJY_END_MS,
    };
}

/** 扭蛋：HeroEggGroupData.comb 是箱子归属（1 牛蛋 / 2 龙蛋），iconId 列才是 "蛋id,权重;" 串。 */
export function hjyEggRows(box: unknown): Row[] {
    const want = String(intOf(box, 1));
    return readTable('HeroEggGroupData').filter((r) => r.comb === want);
}

/** 从 iconId 列解析蛋 id 列表（"1,1;2,1;3,1;" -> ['1','2','3']）。 */
export function hjyEggIdsOf(row: Row): string[] {
    return String(row.iconId || '')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
        .map((s) => s.split(',')[0])
        .filter((s) => s.length > 0);
}

/* ==================== 第 228 轮：玩家侧状态（蛋 / 领取 / 兑换） ==================== */

export interface HjyState {
  eggs?: Record<string, number>;
  claimed?: Record<string, number>;
  draws?: number;
  exch?: Record<string, number>;
  exchTotal?: number;
  /** 第 20O 轮：签到已领档 id（HeroJiYuanSignedData.id） */
  signed?: string[];
  /** 第 20O 轮：签到首日锚点 YYYY-MM-DD（决定「今天是第几天」） */
  signAnchor?: string;
  /** 第 20O 轮：最近一次「当日签到」成功的本地日期 —— 同一天只能领一次 */
  signLastDay?: string;
}

export interface HjyPlayerEx extends HjyPlayer {
  items?: { tempId: string; count: number }[];
  hjy?: HjyState;
}

export function hjyStateOf(p: HjyPlayerEx | null | undefined): HjyState {
  if (!p) return {};
  if (!p.hjy) p.hjy = {};
  const s = p.hjy;
  if (!s.eggs) s.eggs = {};
  if (!s.claimed) s.claimed = {};
  if (!s.exch) s.exch = {};
  if (s.draws === undefined) s.draws = 0;
  if (s.exchTotal === undefined) s.exchTotal = 0;
  if (!s.signed) s.signed = [];
  return s;
}

export function hjyItemCount(p: HjyPlayerEx | null | undefined, tempId: string): number {
  return (p?.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + Math.max(0, intOf(i.count, 0)), 0);
}

export function hjyConst(key: string): string {
  return String(readTable('HeroJiYuanConstData').find((r) => r.key === key)?.value ?? '').trim();
}

export function hjyTokenItem(): string {
  return hjyConst('exChangeItemId') || 'I0120034';
}

export function hjyDrawCost(): [string, number] {
  const seg = hjyConst('niudanCost').split(',');
  const tid = String(seg[0] ?? '').trim();
  return [tid || 'I0120033', Math.max(1, intOf(seg[1], 1))];
}

export function hjyItems(raw: unknown): [string, number][] {
  const out: [string, number][] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const part = seg.split(',');
    const tid = String(part[0] ?? '').trim();
    const n = Math.max(0, intOf(part[1], 0));
    if (tid && n > 0) out.push([tid, n]);
  }
  return out;
}

export function hjyEggSpecsOf(row: Row): { id: string; need: number }[] {
  const out: { id: string; need: number }[] = [];
  for (const seg of String(row.iconId ?? '').split(';')) {
    const part = seg.split(',');
    const id = String(part[0] ?? '').trim();
    if (!id) continue;
    out.push({ id, need: Math.max(1, intOf(part[1], 1)) });
  }
  return out;
}

/** 组领取上限：buyNum>0 用它；-1/0（不限购）在本活动按每组 1 次结算（本地设计值·非官方还原）。 */
export function hjyGroupLimit(row: Row): number {
  const n = intOf(row.buyNum, 1);
  return n > 0 ? n : 1;
}

function hjyEggPool(): Array<{ id: string; weight: number; type: number; award: string }> {
  return readTable('HeroEggData')
    .map((r) => ({ id: String(r.id ?? '').trim(), weight: Math.max(0, intOf(r.weight, 0)), type: intOf(r.type, 0), award: String(r.award ?? '') }))
    .filter((x) => x.id.length > 0 && x.weight > 0);
}

/** 1549 结算（纯函数）：it ∈ {1,5,10}；扣 niudanCost；strs 长度恒等于 it（客户端 aniList 用它选动画）。 */
export function hjyEggDraw(p: HjyPlayerEx | null | undefined, times: unknown) {
  const [costId, per] = hjyDrawCost();
  const n = intOf(times, 0);
  const empty = { ok: false, n: 0, cost: [] as { tempId: string; count: number }[], strs: [] as string[], grants: [] as [string, number][], eggIds: [] as string[] };
  if (!p || !(n === 1 || n === 5 || n === 10)) return empty;
  const need = per * n;
  if (hjyItemCount(p, costId) < need) return { ...empty, n };
  const pool = hjyEggPool();
  const total = pool.reduce((s, x) => s + x.weight, 0);
  if (!pool.length || total <= 0) return empty;
  const strs: string[] = [];
  const grants: [string, number][] = [];
  const eggIds: string[] = [];
  for (let i = 0; i < n; i++) {
    let r = Math.random() * total;
    let pick = pool[pool.length - 1];
    for (const x of pool) { r -= x.weight; if (r <= 0) { pick = x; break; } }
    strs.push(pick.id);
    if (pick.type === 3) { for (const g of hjyItems(pick.award)) grants.push(g); } else { eggIds.push(pick.id); }
  }
  return { ok: true, n, cost: [{ tempId: costId, count: need }], strs, grants, eggIds };
}

export function hjyEggAdd(p: HjyPlayerEx | null | undefined, ids: string[]): number {
  if (!p) return 0;
  const s = hjyStateOf(p);
  const eggs = s.eggs ?? (s.eggs = {});
  let n = 0;
  for (const id of ids) { if (!id) continue; eggs[id] = (eggs[id] ?? 0) + 1; n++; }
  s.draws = (s.draws ?? 0) + ids.length;
  return n;
}

/** 1550 HeroJiYuanCollectInfo：status 0 未集齐 / 1 可领 / 2 已领；list[].intValue = 拥有数量。 */
export function hjyEggCollectPayload(p: HjyPlayerEx | null | undefined, box: unknown) {
  const s = hjyStateOf(p);
  const eggs = s.eggs ?? {};
  const claimed = s.claimed ?? {};
  const list = hjyEggRows(box).map((r) => {
    const groupId = String(r.id ?? '');
    const specs = hjyEggSpecsOf(r);
    const got = claimed[groupId] ?? 0;
    const full = specs.length > 0 && specs.every((x) => (eggs[x.id] ?? 0) >= x.need);
    const status = got >= hjyGroupLimit(r) ? 2 : full ? 1 : 0;
    return { id: groupId, status, list: specs.map((x) => ({ strValue: x.id, intValue: eggs[x.id] ?? 0 })) };
  });
  const [costId, per] = hjyDrawCost();
  return { list, niuDanChouNum: Math.floor(hjyItemCount(p, costId) / per) };
}

/** 1551 判定（纯函数）：集齐且未达上限才 ok；奖励由 handler 用 springGrantAwards 真发。 */
export function hjyEggClaim(p: HjyPlayerEx | null | undefined, groupId: unknown) {
  const key = String(groupId ?? '');
  const no = { ok: false, reason: '', id: key, grants: [] as [string, number][] };
  if (!p) return { ...no, reason: 'no-player' };
  const row = readTable('HeroEggGroupData').find((r) => String(r.id ?? '') === key);
  if (!row) return { ...no, reason: 'no-row' };
  const s = hjyStateOf(p);
  const got = (s.claimed ?? {})[key] ?? 0;
  const limit = hjyGroupLimit(row);
  if (got >= limit) return { ...no, reason: 'limit' };
  const specs = hjyEggSpecsOf(row);
  if (!specs.length) return { ...no, reason: 'no-egg-config' };
  const eggs = s.eggs ?? {};
  const miss = specs.filter((x) => (eggs[x.id] ?? 0) < x.need).map((x) => x.id);
  if (miss.length) return { ...no, reason: 'not-collected:' + miss.join('|') };
  return { ok: true, reason: 'ok', id: key, grants: hjyItems(row.awards) };
}

export function hjyEggClaimCommit(p: HjyPlayerEx | null | undefined, groupId: unknown): number {
  if (!p) return 0;
  const key = String(groupId ?? '');
  const s = hjyStateOf(p);
  const claimed = s.claimed ?? (s.claimed = {});
  claimed[key] = (claimed[key] ?? 0) + 1;
  return claimed[key];
}

/** 1552 NewYearInfo：huodongdata[].intValue = 已购数；ydcount = 累计件数；ydAllcount = 手上英魂。 */
export function hjyExchangePayload(p: HjyPlayerEx | null | undefined) {
  const s = hjyStateOf(p);
  const ex = s.exch ?? {};
  const huodongdata = readTable('HeroJiYuanExchangeData').map((r) => ({ strValue: r.id, intValue: ex[r.id] ?? 0 }));
  return { huodongdata, ydcount: s.exchTotal ?? 0, ydAllcount: hjyItemCount(p, hjyTokenItem()), hdEndTime: String(HJY_END_MS) };
}

/** 1553 结算（纯函数）：限购夹取 + 扣 currPrice×n 英魂 + 奖励按 n 倍放大。 */
export function hjyExchangeBuy(p: HjyPlayerEx | null | undefined, exchId: unknown, count: unknown) {
  const key = String(exchId ?? '');
  const no = { ok: false, reason: '', id: key, n: 0, cost: [] as { tempId: string; count: number }[], grants: [] as [string, number][] };
  if (!p) return { ...no, reason: 'no-player' };
  const row = readTable('HeroJiYuanExchangeData').find((r) => String(r.id ?? '') === key);
  if (!row) return { ...no, reason: 'no-row' };
  const s = hjyStateOf(p);
  const bought = (s.exch ?? {})[key] ?? 0;
  const limit = intOf(row.buyNum, -1);
  let n = Math.max(1, Math.min(999, intOf(count, 1)));
  if (limit >= 0) n = Math.min(n, limit - bought);
  if (n <= 0) return { ...no, reason: 'limit' };
  const price = Math.max(0, intOf(row.currPrice, 0));
  const coin = hjyTokenItem();
  const need = price * n;
  if (need > 0 && hjyItemCount(p, coin) < need) return { ...no, reason: 'no-coin' };
  return { ok: true, reason: 'ok', id: key, n, cost: need > 0 ? [{ tempId: coin, count: need }] : [], grants: hjyItems(row.awards).map(([t, c]) => [t, c * n] as [string, number]) };
}

export function hjyExchangeCommit(p: HjyPlayerEx | null | undefined, exchId: unknown, n: number): number {
  if (!p) return 0;
  const key = String(exchId ?? '');
  const s = hjyStateOf(p);
  const ex = s.exch ?? (s.exch = {});
  ex[key] = (ex[key] ?? 0) + Math.max(0, intOf(n, 0));
  s.exchTotal = (s.exchTotal ?? 0) + Math.max(0, intOf(n, 0));
  return s.exchTotal;
}
/** 配置表行数（探针 --unit 用，避免直接读盘）。 */
export function hjyTableSizes() {
    return {
        signed: readTable('HeroJiYuanSignedData').length,
        gift1: readTable('HeroJiYuanGift1Data').length,
        gift2: readTable('HeroJiYuanGift2Data').length,
        shop: readTable('HeroJiYuanShopData').length,
        exchange: readTable('HeroJiYuanExchangeData').length,
        eggGroup: readTable('HeroEggGroupData').length,
        egg: readTable('HeroEggData').length,
        task: readTable('HeroGoldTaskData').length,
    };
}
