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
 *  1549  IntMsg{it}   -> IdsMsg              扭蛋抽奖（it = 1 牛蛋 / 2 龙蛋）
 *  1550  IntMsg{it}   -> HeroJiYuanCollectInfo 扭蛋收藏面板
 *  1551  IdMsg{str}   -> （无）              领取某一组（空 ack）
 *  1552  -            -> NewYearInfo         兑换页（代币 + 商品已购数）
 *  1553  IntStrMsg    -> （无）              兑换购买 {intValue:count, strValue:id}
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
 * 诚实边界：本轮只做「只读信息 + code 0 应答」。领取/购买类（1542/1544/1546/1551/1553/1556）
 * 都不写玩家存档，因此重复领取不会报错、也不会真的发道具；签到 state 一律 1（未达成）、
 * 礼包/商店已购数一律 0、扭蛋可抽数一律 1，重启无副作用。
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

/** 1541 QDInfo：签到档 + 活动倒计时。state 1 = 未达成（不亮红点）。 */
export function hjySignedPayload() {
    const rows = readTable('HeroJiYuanSignedData');
    const awards = rows.map((r, i) => ({ qdIndex: intOf(r.id, i + 1), state: 1 }));
    return {
        loginDays: 0,
        difday: 0,
        awards: awards.length ? awards : [{ qdIndex: 1, state: 1 }],
        leiJiAwards: [] as { id: string; state: number }[],
        hdEndTime: String(HJY_END_MS),
    };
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
export function hjyGiftPayload(type: unknown) {
    const list = hjyGiftRows(type).map((r) => ({ strValue: r.id, intValue: 0 }));
    return { list, hdEndTime: String(HJY_END_MS) };
}

/** 1544 IntStrMsg：intValue = 本次买到几件（1 = 成功，0 = 礼包 id 不存在）。 */
export function hjyGiftBuyPayload(type: unknown, giftId: unknown) {
    const key = String(giftId ?? '');
    const hit = hjyGiftRows(type).some((r) => r.id === key);
    return { intValue: hit ? 1 : 0, strValue: key };
}

/** 1545 SCInfoList：limitlist 每行 = 一个 shopId，type 被客户端当作已购数量。 */
export function hjyShopPayload() {
    const limitlist = readTable('HeroJiYuanShopData').map((r) => ({
        itemId: r.shopId,
        count: intOf(r.itemCount, 0),
        counter: 0,
        type: 0,
        countweek: 0,
        openStatus: 1,
        monthCount: 0,
        currentPeriodLimit: intOf(r.lifeMaxCount, 0),
        limitCount: intOf(r.buylv, 0),
    }));
    return { itemlist: [] as { key: string; value: number; verNum: number }[], limitlist, curYouQingLun: 0 };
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

/** 1549 IdsMsg：每组取第一颗去重后的蛋，最多三颗（客户端只拿 strs 播抽奖动画）。 */
export function hjyEggDrawPayload(box: unknown) {
    const strs: string[] = [];
    for (const row of hjyEggRows(box)) {
        const ids = hjyEggIdsOf(row);
        if (ids.length && !strs.includes(ids[0])) strs.push(ids[0]);
        if (strs.length >= 3) break;
    }
    return { strs };
}

/** 1550 HeroJiYuanCollectInfo：list[].id = 组 id，list[].list = 该组蛋（IntStrMsg）。 */
export function hjyEggCollectPayload(box: unknown) {
    const list = hjyEggRows(box).map((r) => ({
        id: r.id,
        status: 1,
        list: hjyEggIdsOf(r).map((eggId) => ({ strValue: eggId, intValue: 1 })),
    }));
    return { list, niuDanChouNum: 0 };
}

/** 1552 NewYearInfo：huodongdata = HeroJiYuanExchangeData 的 id + 已购数。 */
export function hjyExchangePayload() {
    const huodongdata = readTable('HeroJiYuanExchangeData').map((r) => ({ strValue: r.id, intValue: 0 }));
    return { huodongdata, ydcount: 0, ydAllcount: 0, hdEndTime: String(HJY_END_MS) };
}

/** 1553 只回 code，不吃 return 值；这里给测试/文档留一个可断言的形状。 */
export function hjyExchangeBuyPayload(exchId: unknown, count: unknown) {
    const key = String(exchId ?? '');
    const hit = readTable('HeroJiYuanExchangeData').some((r) => r.id === key);
    return { ok: hit, id: key, count: Math.max(1, intOf(count, 1)) };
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
