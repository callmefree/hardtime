import { addDiamondSpent } from '../../../core/spend.ts';
/**
 * 第 85 轮：活动中心（愚人节 AprilFools / 半周年 HalfYear / 十一活动 Eleven，共 21 号）
 *
 * 三套活动在客户端是**完全镜像**的三份 Manager（换皮活动），消息骨架一致，只有「寻宝/探宝」
 * 各有一号专属载荷：
 *
 *   apr  901 QDInfo  903 FundInfo  905{it:0|1} IntStrMsgList  907 NewYearInfo
 *        1851 XunBaoInfo  1856{it:3} RobotAccepttask  1861 IntMsg
 *   hy   1311      1313      1315      1317      1883 TanBaoInfo
 *        1887 RobotAccepttask  1327 RobotAccepttask  1330 IntMsg
 *   eve  1431      1433      1436      1438      -  1448 RobotAccepttask  1450 IntMsg
 *
 * 载荷不变量（客户端这些回调都不判空，缺 repeated 字段会直接 TypeError）：
 *  1. QDInfo.awards 必须非空 —— dealMsg_901 是 e.awards.some(x => 2 == x.state)；
 *  2. FundInfo.list 必须是非数组 —— dealMsg_903 直接 e.list.length 遍历；
 *  3. RobotAccepttask.robotTask 必须非空 —— 1887 是 e.robotTask.some(x => 2 == x.status)；
 *  4. IntStrMsgList.list 同理 —— onSetGift1Red 里 for (const s of t.list)。
 *
 * 配置取值口径：
 *  - 签到奖励行 = <Prefix>SignedData（apr/hy/eve 都有，列 id/day/item）；
 *  - 累计签到 = <Prefix>SignedAwardData（只有 hy/eve 有）；
 *  - 通行证/基金 = <Prefix>PassData（列 id/type/conditionPara/index）；
 *  - 礼包 = <Prefix>Gift1Data / <Prefix>Gift2Data（列 id/buyNum/moneyType）；
 *  - 活动结束时间 = activityOpenTimeData 里 openKey 的 endtime（绝对秒）。
 *
 * 诚实边界：本轮只做**只读信息**。签到/基金/礼包的领取类 C2S（如 902/904/906 之类）不在缺口
 * 清单里、客户端也没发，所以所有 state 一律回「未领取/未购买」，完全不写玩家存档，重启无副作用。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';

export type ActCamp = 'apr' | 'hy' | 'eve';
export type ActKind = 'qd' | 'fund' | 'gift' | 'newyear' | 'robot' | 'int' | 'xunbao' | 'tanbao';

type Row = Record<string, string>;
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

interface CampCfg {
    /** 配置表前缀：AprilFools / HalfYear / Eleven */
    prefix: string;
    /** activityOpenTimeData 里的活动 id，用来取 endtime */
    openKey: string;
    /** 礼包表：905{it:0} → Gift1Data，{it:1} → Gift2Data */
    giftTables: string[];
    /** 是否有累计签到奖励表 */
    hasSignedAward: boolean;
}

export const ACT_CAMPS: Record<ActCamp, CampCfg> = {
    apr: { prefix: 'AprilFools', openKey: 'aprilFools_huodong', giftTables: ['AprilFoolsGift1Data', 'AprilFoolsGift2Data'], hasSignedAward: false },
    hy: { prefix: 'HalfYear', openKey: 'banzhounian_huodong', giftTables: ['HalfYearGift1Data', 'HalfYearGift2Data'], hasSignedAward: true },
    eve: { prefix: 'Eleven', openKey: 'guoqing_huodong', giftTables: ['ElevenGift1Data', 'ElevenGift2Data'], hasSignedAward: true },
};

/** 活动结束时间（activityOpenTimeData.endtime，绝对秒）；查不到回 '0'。 */
export function actEndTime(camp: ActCamp): string {
    const row = readTable('activityOpenTimeData').find((r) => r.id === ACT_CAMPS[camp].openKey);
    return row && row.endtime ? row.endtime : '0';
}

function intOf(v: string | undefined, fallback: number): number {
    const n = Number(v);
    return Number.isFinite(n) && v !== '' && v !== undefined ? n : fallback;
}

/** QDInfo（901 / 1311 / 1431）：签到天数 + 每日奖励状态 + 累计奖励状态。 */
export function actQdPayload(camp: ActCamp) {
    const cfg = ACT_CAMPS[camp];
    // 签到表有两档：verNum=0 免费档（id 1..N）、verNum=1 进阶档（id 1001+）。客户端用 qdIndex
    // 反查 state（AprilFoolsSignedView: find(i => i.qdIndex == day).state ?? 1），进阶档走另一张
    // SignedAwardData，所以这里只取免费档，保证 qdIndex 从 1 连续递增。
    const signed = readTable(cfg.prefix + 'SignedData').filter((r) => String(r.verNum ?? '0') === '0');
    const awards = signed.map((r, i) => ({ qdIndex: intOf(r.day, intOf(r.id, i + 1)), state: 1 }));
    const leiJiAwards = cfg.hasSignedAward
        ? readTable(cfg.prefix + 'SignedAwardData').map((r, i) => ({ id: String(r.id ?? '') || String(i + 1), state: 0 }))
        : [];
    return {
        loginDays: Math.max(1, signed.length),
        difday: 0,
        // 客户端 e.awards.some(...) 不判空，这里必须至少回一行（配置缺失时的兜底）
        awards: awards.length ? awards : [{ qdIndex: 1, state: 1 }],
        leiJiAwards,
        hdEndTime: actEndTime(camp),
    };
}

type ActPassPlayer = {
    gold?: number;
    aprilFools?: { passClaimed?: string[]; giftBought?: Record<string, number>; passCount?: number };
    elevenAct?: { passClaimed?: string[]; giftBought?: Record<string, number>; passCount?: number };
} | null | undefined;

/** FundInfo（903 / 1313 / 1433）：通行证/基金档位；有玩家存档时按台账回已领状态 it2/it3=2。 */
export function actFundPayload(camp: ActCamp, p?: ActPassPlayer) {
    const rows = readTable(ACT_CAMPS[camp].prefix + 'PassData');
    const st = camp === 'apr' ? p?.aprilFools : camp === 'eve' ? p?.elevenAct : undefined;
    const claimed = st?.passClaimed;
    const count = Math.max(0, Number(st?.passCount ?? 0));
    const list = rows.map((r, i) => {
        const id = String(r.id ?? i + 1);
        const freeClaimed = claimed?.includes('0:' + id) ? 2 : 0;
        const superClaimed = claimed?.includes('1:' + id) ? 2 : intOf(r.id, i + 1);
        return {
            it1: intOf(r.index, i + 1),
            it2: freeClaimed,
            it3: superClaimed,
        };
    });
    return { status: 0, type: 0, count, list: list.length ? list : [{ it1: 1, it2: 0, it3: 1 }] };
}

/** 911(apr) / 1435(eve) 战令买点数：1 点 = 1 绑钻（10004 → p.gold），封顶到末档 conditionPara。 */
export function actPassBuy(
    camp: 'apr' | 'eve',
    p: ActPassPlayer,
    pointsRaw: unknown,
): { ok: boolean; reason?: string; points: number; cost: number; count: number; max: number } {
    const rows = readTable(ACT_CAMPS[camp].prefix + 'PassData');
    const cap = rows.reduce((m, r) => Math.max(m, intOf(r.conditionPara, 0)), 0);
    const empty = { ok: false, reason: 'no-player', points: 0, cost: 0, count: 0, max: cap };
    if (!p) return empty;
    if (cap <= 0) return { ...empty, reason: 'no-config' };
    const key = camp === 'apr' ? 'aprilFools' : 'elevenAct';
    const rec = p as Record<string, unknown>;
    const st = (rec[key] ??= {}) as { passCount?: number };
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

/** IntStrMsgList（905{it} / 1315{it} / 1436{it}）：礼包列表，strValue = 礼包 id，intValue = 已购次数。 */
export function actGiftPayload(camp: ActCamp, idx: number, p?: ActPassPlayer) {
    const cfg = ACT_CAMPS[camp];
    const name = cfg.giftTables[idx] ?? cfg.giftTables[0];
    const rows = readTable(name);
    const bought = camp === 'apr' ? p?.aprilFools?.giftBought : camp === 'eve' ? p?.elevenAct?.giftBought : undefined;
    const list = rows.map((r) => {
        const id = String(r.id ?? '');
        return { intValue: bought?.[idx + ':' + id] ?? 0, strValue: id };
    });
    return { list: list.length ? list : [{ intValue: 0, strValue: '1' }], hdEndTime: actEndTime(camp) };
}

/** NewYearInfo（907 / 1317 / 1438）：兑换页；ydAllcount 是「可兑换次数」，恒 0。 */
export function actNewYearPayload(camp: ActCamp) {
    return { huodongdata: [], ydcount: 0, ydAllcount: 0, hdEndTime: actEndTime(camp) };
}

/** RobotAccepttask（1856 / 1327 / 1887 / 1448）：机器人接任务面板，三条确定性任务。 */
export function actRobotPayload(camp: ActCamp) {
    return {
        robotTask: [1, 2, 3].map((i) => ({ id: camp + '-task-' + i, status: 0, list: [] })),
    };
}

/**
 * 内容版本号（IntMsg.it），第 212 轮修正：**必须回 0**，不能回「足够大的版本号」。
 *
 * 客户端所有活动页签都是**等值**过滤，不是「小于等于」：
 *   AprilFoolsSignedView  `e.verNum == t`
 *   AprilFoolsXunBaoView  `i.verNum == t` 然后立刻 `xunBaoTotalCfg[len - 1].count`
 *   AprilFoolsZhuanPanView 同上
 *   HalfYearSignedDlg / HalfYearXunBaoDlg  `verNum == openVerNum`
 *   ActivitySignedView    `t.verNum == openVerNum`
 * 而 server/data/config 里这些族只有 verNum 0/1 两套内容、没有任何切换入口，
 * 所以回 999 会让每一列都被过滤成空：签到/通行证/礼包列表全空，
 * 寻宝与转盘还会对空数组取 `[length - 1].count` 直接 TypeError（面板打不开）。
 * 取 0 与 server/src/mt.ts 的 mtVerNum() 同口径（那边注释已写明「表里 0/1 是两套内容，没有切换入口」）。
 */
export function actOpenVerNum(): number {
    return 0;
}

/** IntMsg（1861 愚人节 / 1330 半周年 / 1450 十一活动）：客户端拿它当 openVerNum 用。 */
export function actIntPayload() {
    return { it: actOpenVerNum() };
}

/** XunBaoInfo（1851，愚人节寻宝）：客户端只读 freeCount，其余按结构合法补齐。 */
export function actXunBaoPayload() {
    return {
        freeCount: 3,
        xunBaoSumCount: 0,
        xunBaoState: 0,
        baoXiangCount: 0,
        baoXiangQuality: 0,
        xunBaoDouble: 0,
        starLv: 0,
        starNum: 0,
        leijiReward: [],
        xunBaoNineGridInfo: [],
        items: [],
    };
}

/** TanBaoInfo（1883，半周年探宝）：客户端 handler 不读正文，回结构合法空盘即可。 */
export function actTanBaoPayload() {
    return { tanBaoLunCi: 1, tanBaoCount: 0, tanBaoSumCount: 0, tanBaoJiangChi: [], items: [] };
}

/** 统一入口：kind + camp + 请求体（gift 用 d.it 选礼包表）。 */
export function actPayload(camp: ActCamp, kind: ActKind, body: unknown, p?: ActPassPlayer): Record<string, unknown> {
    switch (kind) {
        case 'qd':
            return actQdPayload(camp);
        case 'fund':
            return actFundPayload(camp, p);
        case 'gift': {
            const it = (body as { it?: number } | null | undefined)?.it;
            return actGiftPayload(camp, Number(it) === 1 ? 1 : 0, p);
        }
        case 'newyear':
            return actNewYearPayload(camp);
        case 'robot':
            return actRobotPayload(camp);
        case 'int':
            return actIntPayload();
        case 'xunbao':
            return actXunBaoPayload();
        case 'tanbao':
            return actTanBaoPayload();
        default:
            return {};
    }
}

/** 本轮落地清单（探针单测与文档共用一份事实）。 */
export const ACT_MSGS: { id: number; camp: ActCamp; kind: ActKind }[] = [
    { id: 901, camp: 'apr', kind: 'qd' },
    { id: 903, camp: 'apr', kind: 'fund' },
    { id: 905, camp: 'apr', kind: 'gift' },
    { id: 907, camp: 'apr', kind: 'newyear' },
    { id: 1851, camp: 'apr', kind: 'xunbao' },
    { id: 1856, camp: 'apr', kind: 'robot' },
    { id: 1861, camp: 'apr', kind: 'int' },
    { id: 1311, camp: 'hy', kind: 'qd' },
    { id: 1313, camp: 'hy', kind: 'fund' },
    { id: 1315, camp: 'hy', kind: 'gift' },
    { id: 1317, camp: 'hy', kind: 'newyear' },
    { id: 1327, camp: 'hy', kind: 'robot' },
    { id: 1330, camp: 'hy', kind: 'int' },
    { id: 1883, camp: 'hy', kind: 'tanbao' },
    { id: 1887, camp: 'hy', kind: 'robot' },
    { id: 1431, camp: 'eve', kind: 'qd' },
    { id: 1433, camp: 'eve', kind: 'fund' },
    { id: 1436, camp: 'eve', kind: 'gift' },
    { id: 1438, camp: 'eve', kind: 'newyear' },
    { id: 1448, camp: 'eve', kind: 'robot' },
    { id: 1450, camp: 'eve', kind: 'int' },
];
