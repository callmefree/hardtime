/**
 * 第 88 轮：团本活动 TuanBen（TB）家族 14 号（TBActivity 面板：签到 / 捐献 / 战令 / 排行 / 礼包 / 副本开放）
 *
 *  1201  -          -> QDInfo           签到面板（TbSignData 每日档 + TbSignRewardData 累计档）
 *  1202  IntStrMsg  -> IdsMsg           领每日签到 {strValue:TbSignData.id, intValue:1 普通 / 2 看广告补签}
 *  1203  IdMsg{str} -> IdsMsg           领累计签到 {str:TbSignRewardData.id}
 *  1205  IntStrMsg  -> Int2Msg          捐献 {strValue:道具 id, intValue:当前持有数} -> {it1:新等级, it2:捐献值}
 *  1206  IntMsg{it} -> JuanXianPanel    嘉奖/劫境面板 {it:1 嘉奖(Jiake) / 2 劫境(JieJing)}
 *  1207  Int2Msg    -> JuanXianPanel    领任务奖励 {it1:面板 type, it2:TbTaskData.ID}
 *  1208  IntMsg{it} -> （无回包）        领战令等级奖励 {it:面板 type}，领完推 1206
 *  1209  -          -> TuanBenRankResp  排行榜
 *  1210  -          -> IntMsg{it}       领排行奖励，it = 领取后的状态（3 = 已领）
 *  1211  IntMsg{it} -> TuanBenGiftResp  礼包列表 {it:1 充值档 / 2 货币档}
 *  1212  IdMsg{str} -> TuanBenGiftResp  领货币免费礼包
 *  1213  IdMsg{str} -> TuanBenGiftResp  领充值免费礼包
 *  1215  -          -> TuanBenRankResp  排行榜刷新（与 1209 完全同参）
 *  1216  -          -> TbCopyMapStatus  团本开放状态（**客户端靠它自动 initActivityMsg**）
 *
 * 载荷不变量（客户端这些消费者都不判空，缺 repeated 字段直接 TypeError）：
 *  1. QDInfo.awards 的 qdIndex = **TbSignData.day**（TBSignItem 按 day 渲染、TBActivityManager
 *     dealMsg_1201 用 qdIndex 反查 _signInfoMap）；leiJiAwards[].id = **TbSignRewardData.id**。
 *     state 用 TBSignState：0 NoSign / 1 UnClaimable / 2 Claimable / 3 Claimed / 4 ClaimableAgain
 *     / 5 ClaimedAgain / 6 MakeupSign（可补签）。
 *  2. JuanXianPanel.endTime / TuanBenRankResp.endTime 是 **int64 绝对秒**（客户端 t = endTime - svrCurTime
 *     再 startTimer(t)）；TbCopyMapStatus 的 huodongTime / leftTime / tbcLeftTime / zhanqianTime 是
 *     **字符串秒**，客户端一律 1e3*Number(x)。
 *  3. JuanXianPanel.infos[].status 用 RewardState：0 UNCLAIMED / 1 CLAIMABLE / 2 CLAIMED
 *     （TBActivityManager 的 s.UNCLAIMED 就是 Const.ts 的 RewardState，**不是** TBSignState）。
 *  4. TbCopyMapStatus.status[].strValue 必须是 FubenConfig 的 **mapId**（客户端 getData(FubenConfig,
 *     strValue) 取 mainType / isTuanBenSy），intValue = 1 开放，intValue2 = 开放结束秒（int32）。
 *  5. TuanBenRankResp.rankPlayer[] 必须非空且 rankPlayer[0].playerInfo 是完整 ViewPlayer ——
 *     活动结束后客户端拿它画冠军立绘（TBMingLuoView.updateInfo 直接 showPlayer(t)）。
 *  6. TuanBenGiftResp.gift[].it1 = 礼包 id、it2 = 状态、it3 = 已购次数；客户端 isMaxCount 由
 *     buyNum 与 buyCount 自己算，it2 只用于置灰。
 *
 * 与客户端一致的规则：
 *  - 捐献道具单价取 TbConstData.juanXianCost（'11006,1;11007,5'），一次捐献把**持有全部**换成分；
 *    等级 = 满足 conditionPara <= 捐献值 的最大 level（满级后每 juanXianValue 点再升一级，
 *    与 TBActivityManager.getNewProgressValue 的 level > maxLevel 分支同式）。
 *  - 战令等级领取只认 level <= 当前等级、conditionPara <= 捐献值、且未被 received 覆盖的档。
 *  - 排行奖励门槛 TbConstData.lankNeedCoin（1000）= 总捐献值；奖励档按 TbRankData.rank 区间。
 *  - 礼包只结算 currPrice == 0 的免费档（付费档客户端走 sendRechargeById，服务端不碰）。
 *
 * 诚实边界：
 *  - 活动周期是**固定锚点滚动的 7 天窗口**（TbConstData.activeCloseTime），保证单机永远在线可测；
 *    没有服务端下发时间以外的真实开服日历。
 *  - 任务进度只实现 F_TbSign（签到次数）与 F_CostItem（捐献过的道具数），其余条件恒 0
 *    （消灭/通关/活跃度这些要靠战斗与任务系统回填）。
 *  - 排行榜是**确定性合成榜**（自己固定第 7 名 + 9 个假玩家），不接真实排行服务。
 *  - 1216 的 severPhase / otherSeverIndex 是常量，没有真实的跨服阶段机。
 */
import { readFileSync } from 'node:fs';
import { mergeGrantItems } from '../../core/grant.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';
import { zqWindow } from '../shared/activity/zhanqian.ts';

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

/** '11006,100;I0020001,10' -> [['11006',100],['I0020001',10]] */
export function tbItems(spec: unknown): [string, number][] {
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

/** TbConstData 的单值（key -> value）。 */
export function tbConst(key: string): string {
    const row = readTable('TbConstData').find((r) => r.key === key);
    return row ? strOf(row.value) : '';
}

export function tbConstInt(key: string, fallback: number): number {
    const v = tbConst(key);
    return v === '' ? fallback : intOf(v, fallback);
}

/** 捐献道具单价表：juanXianCost = '11006,1;11007,5'。 */
export function tbCostMap(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [t, c] of tbItems(tbConst('juanXianCost'))) out[t] = Math.max(1, c);
    return out;
}

export function tbCostValue(itemId: string): number {
    return tbCostMap()[itemId] ?? 0;
}

export function tbCostItems(): { tempId: string; count: number }[] {
    return tbItems(tbConst('juanXianCost')).map(([tempId, count]) => ({ tempId, count }));
}

export const TB_ANCHOR_MS = Date.UTC(2025, 0, 1);

/** 活动周期：activeCloseTime 天一轮，固定锚点滚动（保证活动常开，单机可测）。 */
export function tbWindow(now = Date.now()) {
    const days = Math.max(1, tbConstInt('activeCloseTime', 7));
    const period = days * 86400e3;
    const start = TB_ANCHOR_MS + Math.floor((now - TB_ANCHOR_MS) / period) * period;
    const end = start + period;
    return {
        start,
        end,
        day: Math.min(days, Math.floor((now - start) / 86400e3) + 1),
        left: Math.max(0, Math.ceil((end - now) / 1000)),
        endSec: Math.floor(end / 1000),
    };
}

/** 玩家存档：一轮活动一份（周期不同即重置）。 */
export interface TbState {
    /** 本周期起点（ms），周期变了就整份重置 */
    anchor?: number;
    /** 已领 TbSignData.id */
    sign?: string[];
    /** 已领 TbSignRewardData.id */
    signAward?: string[];
    /** '1' 嘉奖 / '2' 劫境 -> 累计捐献值 */
    jindu?: Record<string, number>;
    /** '1' / '2' -> 已领到的战令等级 */
    received?: Record<string, number>;
    /** TbTaskData.ID -> 1 已领 */
    tasks?: Record<string, number>;
    /** 累计捐献过的道具数（tempId -> 数量，任务 F_CostItem 用） */
    cost?: Record<string, number>;
    /** 货币礼包 id -> 已购次数 */
    money?: Record<string, number>;
    /** 充值礼包 id -> 已领次数 */
    recharge?: Record<string, number>;
    /** 排行奖励状态：1 未达标 / 2 可领 / 3 已领 */
    rankStatus?: number;
    /** 是否已按账号合并过共享进度（jindu/received/cost） */
    sharedMerged?: boolean;
}

function emptyState(anchor?: number): TbState {
    return {
        anchor, sign: [], signAward: [], jindu: { '1': 0, '2': 0 }, received: { '1': 0, '2': 0 },
        tasks: {}, cost: {}, money: {}, recharge: {}, rankStatus: 0,
    };
}

/** 取（必要时重置）玩家本轮的 TB 状态；p 为空回临时态，不写盘。 */
export function tbStateOf(p: PlayerRecord | null | undefined): TbState {
    const win = tbWindow();
    if (!p) return emptyState(win.start);
    let st = p.tuanben;
    if (!st || st.anchor !== win.start) {
        st = emptyState(win.start);
        p.tuanben = st;
    }
    st.sign = st.sign ?? [];
    st.signAward = st.signAward ?? [];
    st.jindu = st.jindu ?? { '1': 0, '2': 0 };
    st.received = st.received ?? { '1': 0, '2': 0 };
    st.tasks = st.tasks ?? {};
    st.cost = st.cost ?? {};
    st.money = st.money ?? {};
    st.recharge = st.recharge ?? {};
    return st;
}

function jinduOf(st: TbState, type: number): number {
    return Math.max(0, intOf(st.jindu?.[String(type)], 0));
}

function receivedOf(st: TbState, type: number): number {
    return Math.max(0, intOf(st.received?.[String(type)], 0));
}

function cloneShared(st: TbState) {
    return {
        jindu: { '1': jinduOf(st, 1), '2': jinduOf(st, 2) },
        received: { '1': receivedOf(st, 1), '2': receivedOf(st, 2) },
        cost: { ...(st.cost ?? {}) },
    };
}

/**
 * 读前确保同账号所有角色的共享字段（jindu/received/cost）已合并。
 * 规则：已标记 sharedMerged 的角色为基准；未标记的角色按 jindu/cost 求和、received 取最大合并后写回。
 * sign/signAward/tasks/money/recharge/rankStatus 仍按角色独立，绝不覆盖。
 */
export function tbEnsureAccountShared(p: PlayerRecord | null | undefined, peers: PlayerRecord[]): void {
    if (!p || !peers.length) return;
    const all = peers.some((x) => x.id === p.id) ? peers : [p, ...peers];
    if (all.length <= 1) {
        const st = tbStateOf(p);
        st.sharedMerged = true;
        return;
    }
    const states = all.map((x) => tbStateOf(x));
    const baseIdx = states.findIndex((s) => s.sharedMerged === true);
    const merged = baseIdx >= 0
        ? cloneShared(states[baseIdx])
        : { jindu: { '1': 0, '2': 0 }, received: { '1': 0, '2': 0 }, cost: {} as Record<string, number> };

    let changed = baseIdx < 0;
    for (let i = 0; i < states.length; i++) {
        if (i === baseIdx) continue;
        const s = states[i];
        if (s.sharedMerged) continue;
        changed = true;
        merged.jindu['1'] += jinduOf(s, 1);
        merged.jindu['2'] += jinduOf(s, 2);
        merged.received['1'] = Math.max(merged.received['1'], receivedOf(s, 1));
        merged.received['2'] = Math.max(merged.received['2'], receivedOf(s, 2));
        for (const [k, v] of Object.entries(s.cost ?? {})) {
            merged.cost[k] = (merged.cost[k] ?? 0) + Math.max(0, intOf(v, 0));
        }
    }
    if (!changed) return;
    for (const s of states) {
        s.jindu = { ...merged.jindu };
        s.received = { ...merged.received };
        s.cost = { ...merged.cost };
        s.sharedMerged = true;
    }
}

/** 写后把共享字段（jindu/received/cost）同步给同账号其他角色，不碰 sign/tasks 等角色独立字段。 */
export function tbSyncAccountShared(p: PlayerRecord | null | undefined, peers: PlayerRecord[]): void {
    if (!p || !peers.length) return;
    const src = tbStateOf(p);
    src.sharedMerged = true;
    const snap = cloneShared(src);
    for (const peer of peers) {
        if (!peer || peer.id === p.id) continue;
        const dst = tbStateOf(peer);
        dst.jindu = { ...snap.jindu };
        dst.received = { ...snap.received };
        dst.cost = { ...snap.cost };
        dst.sharedMerged = true;
    }
}

// ---------------- 签到 ----------------

export function tbSignRows(): Row[] {
    return readTable('TbSignData');
}

export function tbSignAwardRows(): Row[] {
    return readTable('TbSignRewardData');
}

/** QDInfo（1201）：每日档按 day 排，state 见 TBSignState。 */
export function tbSignPayload(p: PlayerRecord | null | undefined) {
    const st = tbStateOf(p);
    const win = tbWindow();
    const signed = new Set(st.sign ?? []);
    const awards = tbSignRows().map((r) => {
        const id = strOf(r.id);
        const day = intOf(r.day, 0);
        let state = 1;
        if (signed.has(id)) state = 3;
        else if (day === win.day) state = 2;
        else if (day < win.day) state = 6;
        return { qdIndex: day, state };
    });
    const got = new Set(st.signAward ?? []);
    const leiJiAwards = tbSignAwardRows().map((r) => {
        const id = strOf(r.id);
        const day = intOf(r.day, 0);
        let state = 1;
        if (got.has(id)) state = 3;
        else if (win.day >= day) state = 2;
        return { id, state };
    });
    return {
        loginDays: win.day,
        difday: win.day,
        awards: awards.length ? awards : [{ qdIndex: 1, state: 2 }],
        leiJiAwards,
        hdEndTime: String(win.end),
    };
}

/** 1202：领每日签到。strs 必须是 TbSignData.id（客户端拿它取 .item 拼奖励面板）。 */
export function tbSignClaim(p: PlayerRecord | null | undefined, id: string) {
    const empty = { ok: false, id: strOf(id), strs: [] as string[], grants: [] as [string, number][] };
    if (!p) return empty;
    const row = tbSignRows().find((r) => strOf(r.id) === strOf(id));
    if (!row) return empty;
    const st = tbStateOf(p);
    if ((st.sign ?? []).includes(strOf(id))) return empty;
    // 只能签「今天」或「今天之前漏掉的」（客户端把它们显示成 Claimable / MakeupSign）
    if (intOf(row.day, 0) > tbWindow().day) return empty;
    st.sign = [...(st.sign ?? []), strOf(id)];
    return { ok: true, id: strOf(id), strs: [strOf(id)], grants: tbItems(row.item) };
}

/** 1203：领累计签到。strs 必须是 TbSignRewardData.id。 */
export function tbSignAwardClaim(p: PlayerRecord | null | undefined, id: string) {
    const empty = { ok: false, id: strOf(id), strs: [] as string[], grants: [] as [string, number][] };
    if (!p) return empty;
    const row = tbSignAwardRows().find((r) => strOf(r.id) === strOf(id));
    if (!row) return empty;
    const st = tbStateOf(p);
    if ((st.signAward ?? []).includes(strOf(id))) return empty;
    if (tbWindow().day < intOf(row.day, 0)) return empty;
    st.signAward = [...(st.signAward ?? []), strOf(id)];
    return { ok: true, id: strOf(id), strs: [strOf(id)], grants: tbItems(row.item) };
}
// ---------------- 捐献 / 战令 ----------------

/** 某面板的等级行，按 level 升序。 */
export function tbJuanxianRows(type: number): Row[] {
    return readTable('TbJuanxianData')
        .filter((r) => intOf(r.type, 0) === type)
        .sort((a, b) => intOf(a.level, 0) - intOf(b.level, 0));
}

/** 等级 = 满足 conditionPara <= 捐献值 的最大 level；最后一档也满足后，每 juanXianValue 点再升一级。 */
export function tbLevelOf(type: number, jindu: number): number {
    const rows = tbJuanxianRows(type);
    if (!rows.length) return 1;
    const top = rows[rows.length - 1];
    const maxLevel = Math.max(1, intOf(top.level, 1));
    const topCond = Math.max(0, intOf(top.conditionPara, 0));
    let best = 1;
    for (const r of rows) {
        const lv = intOf(r.level, 0);
        const cond = intOf(r.conditionPara, 0);
        if (cond <= jindu && lv > best) best = lv;
    }
    if (jindu < topCond) return best;
    // 顶级档也解锁了：按 juanXianValue 继续加级。
    // batch23j：这里必须 +1。客户端 TBActivityManager.getNewProgressValue 的 level>maxLevel 分支是
    //   progress = jinduValue - cond(顶级行) - juanXianValue * (level - maxLevel - 1)，
    // 而 TBJieJingView.init 在 level > maxLevel 时把进度条上限换成 juanXianValue（200）。
    // 也就是说面板里的 level 是「当前正在填的那一级」，已到达的等级 = level - 1（Header 文案
    // SCRIPTFANYI002323 就是 "{level-1}级"）。少这一级的表现正是实测的「300/200」：
    // jindu 16000、顶级 10100、step 200 ⇒ level 60 ⇒ 16000-10100-200*(60-31-1)=300（越界）。
    // +1 之后 level 61 ⇒ 100/200，且等级文案从 59 级修正为 60 级。
    const step = Math.max(1, tbConstInt('juanXianValue', 200));
    return maxLevel + 1 + Math.floor((jindu - topCond) / step);
}

/** 可领的等级档（cond <= 捐献值、level <= 当前等级、未被 received 覆盖）。 */
export function tbClaimableRows(type: number, jindu: number, received: number): Row[] {
    const level = tbLevelOf(type, jindu);
    return tbJuanxianRows(type).filter((r) => {
        const lv = intOf(r.level, 0);
        return lv <= level && lv > received && intOf(r.conditionPara, 0) <= jindu;
    });
}

/** 任务进度：只实现 F_TbSign（签到次数）与 F_CostItem（捐献过的道具数）。 */
function tbTaskProgress(st: TbState, row: Row): number {
    const cond = strOf(row.finishCondition);
    const pars = strOf(row.finishConditionPars);
    if (cond === 'F_TbSign') return (st.sign ?? []).length;
    if (cond === 'F_CostItem') {
        const tempId = pars.split(',')[0]?.trim() ?? '';
        return Math.max(0, intOf(st.cost?.[tempId], 0));
    }
    return 0;
}

function tbTaskNeed(row: Row): number {
    const parts = strOf(row.finishConditionPars).split(',');
    const last = parts[parts.length - 1] ?? '';
    return Math.max(1, intOf(last.trim(), 1));
}

/** JuanXianPanel（1206/1207）：等级 + 捐献值 + 战令/任务状态。 */
export function tbPanelPayload(p: PlayerRecord | null | undefined, typeRaw: unknown) {
    const type = intOf(typeRaw, 1) === 2 ? 2 : 1;
    const st = tbStateOf(p);
    const jindu = jinduOf(st, type);
    const win = tbWindow();
    const infos = readTable('TbTaskData')
        .filter((r) => intOf(r.type, 0) === type)
        .map((r) => {
            const id = strOf(r.ID);
            const progress = tbTaskProgress(st, r);
            const need = tbTaskNeed(r);
            const claimed = (st.tasks ?? {})[id] === 1;
            const status = claimed ? 2 : progress >= need ? 1 : 0;
            return { taskId: intOf(id, 0), count: progress, status };
        });
    return {
        type,
        level: tbLevelOf(type, jindu),
        jinduValue: jindu,
        receivedLevel: receivedOf(st, type),
        infos,
        endTime: win.endSec,
    };
}

/** 捐献道具对应的面板类型：1 甲壳之证 (11006) / 2 结晶之证 (11007)。 */
export function tbDonateType(itemId: string): 1 | 2 {
    const key = strOf(itemId);
    const items = tbCostItems();
    const idx = items.findIndex((x) => x.tempId === key);
    if (idx === 1 || key === '11007') return 2;
    return 1;
}

/** 1205：捐献。count 是本次实际扣掉的道具数（调用方先用 consumeItems 核对过）。 */
export function tbDonate(p: PlayerRecord | null | undefined, itemId: string, count: number) {
    const type = tbDonateType(itemId);
    const empty = { ok: false, it1: 1, it2: 0, type };
    if (!p) return empty;
    const value = tbCostValue(strOf(itemId));
    const n = Math.max(0, Math.floor(intOf(count, 0)));
    if (!value || n <= 0) return empty;
    const st = tbStateOf(p);
    st.jindu = st.jindu ?? { '1': 0, '2': 0 };
    st.cost = st.cost ?? {};
    const key = strOf(itemId);
    const typeKey = String(type);
    st.jindu[typeKey] = jinduOf(st, type) + n * value;
    st.cost[key] = Math.max(0, intOf(st.cost[key], 0)) + n;
    const level = tbLevelOf(type, jinduOf(st, type));
    return { ok: true, it1: level, it2: jinduOf(st, type), type };
}

/** 顶级之后的「延伸奖励」（面板右侧终极格 maxNode 展示的奖励）：
 *  TbConstData.jiaKeYanShen（甲壳=11006 'I0090070,1;I0010007,1'）/ jieJingYanShen（结晶=11007
 *  'I0090071,1;I0090063,1'）。每多一级领一次，与 TBZhanlingItem.initMaxData 的
 *  `getJuanXianConst(type==Jiake?'jiaKeYanShen':'jieJingYanShen')` 逐字一致。 */
export function tbYanShenItems(type: number): [string, number][] {
    return tbItems(tbConst(intOf(type, 1) === 1 ? 'jiaKeYanShen' : 'jieJingYanShen'));
}

/** 1208：领战令/战令等级奖励（玩家点的是「当前等级」那一条，服务端一次领完所有可领档）。 */
export function tbZhanlingClaim(p: PlayerRecord | null | undefined, typeRaw: unknown) {
    const empty = { ok: false, grants: [] as [string, number][], level: 0, ext: 0 };
    if (!p) return empty;
    const type = intOf(typeRaw, 1) === 2 ? 2 : 1;
    const st = tbStateOf(p);
    const jindu = jinduOf(st, type);
    const received = receivedOf(st, type);
    const rows = tbClaimableRows(type, jindu, received);
    const level = tbLevelOf(type, jindu);
    const current = Math.max(0, level - 1); // 已到达等级 = 客户端 Header 的 "{level-1}级"
    const table = tbJuanxianRows(type);
    const maxLevel = table.length ? Math.max(1, intOf(table[table.length - 1].level, 1)) : 0;
    // batch23j：顶级之后的延伸奖励次数，与 TBZhanlingItem.initMaxData 的两个分支逐字对齐：
    //   receivedLevel >= maxLevel → level - receivedLevel - 1；否则 → level - maxLevel - 1。
    // 旧实现只看 TbJuanxianData 表行 ⇒ 顶级后 rows 恒空、1208 恒 REJECT（v01 10:36:18–24 连发 4 次）。
    const ext = Math.max(0, received >= maxLevel ? level - received - 1 : level - maxLevel - 1);
    if (!rows.length && ext <= 0) return empty;
    const grants: [string, number][] = [];
    for (const r of rows) grants.push(...tbItems(r.rewards));
    if (ext > 0) {
        for (const [tid, n] of tbYanShenItems(type)) grants.push([tid, n * ext]);
    }
    // 已领等级 = 本次发过奖励的最高档（表内行按 level，顶级后按 current = level-1）。
    // 表内行在 jindu < 顶级时 level == 最高可领行（best），与 current(l-1) 不等，必须各行取一遍。
    let next = received;
    for (const r of rows) next = Math.max(next, intOf(r.level, 0));
    if (ext > 0) next = Math.max(next, current);
    st.received = st.received ?? { '1': 0, '2': 0 };
    st.received[String(type)] = next;
    return { ok: true, grants: mergeGrantItems(grants), level: next, ext };
}

/** 1207：领任务奖励。 */
export function tbTaskClaim(p: PlayerRecord | null | undefined, typeRaw: unknown, taskIdRaw: unknown) {
    const empty = { ok: false, grants: [] as [string, number][], id: intOf(taskIdRaw, 0) };
    if (!p) return empty;
    const type = intOf(typeRaw, 1) === 2 ? 2 : 1;
    const id = intOf(taskIdRaw, 0);
    const row = readTable('TbTaskData').find((r) => intOf(r.ID, 0) === id && intOf(r.type, 0) === type);
    if (!row) return empty;
    const st = tbStateOf(p);
    if ((st.tasks ?? {})[String(id)] === 1) return empty;
    if (tbTaskProgress(st, row) < tbTaskNeed(row)) return empty;
    st.tasks = { ...(st.tasks ?? {}), [String(id)]: 1 };
    return { ok: true, grants: tbItems(row.awards), id };
}

// ---------------- 排行榜 ----------------

const TB_RANK_NAMES = ['赤霄·疾风', '墨白·守夜', '霜刃·逐日', '青岚·踏月', '孤舟·听潮', '长歌·破晓', '夜阑·燃灯', '流萤·问雪', '断岳·横槊'];

/** TuanBenRankResp（1209 / 1215）：确定性合成榜，自己固定第 7 名。 */
export function tbRankPayload(p: PlayerRecord | null | undefined) {
    const st = tbStateOf(p);
    const win = tbWindow();
    const myNum = jinduOf(st, 1) + jinduOf(st, 2);
    const need = Math.max(1, tbConstInt('lankNeedCoin', 1000));
    const status = st.rankStatus && st.rankStatus > 0 ? st.rankStatus : myNum >= need ? 2 : 1;
    const rankPlayer: Record<string, unknown>[] = [];
    const myRank = 7;
    const selfView = p ? viewPlayerOf(p) : null;
    for (let i = 1; i <= 9; i++) {
        const rank = i < myRank ? i : i + 1;
        const name = TB_RANK_NAMES[i - 1] ?? '团本玩家' + rank;
        rankPlayer.push({
            rank,
            name,
            lv: 60 + i,
            zhanli: 120000 - i * 5000,
            playerInfo: selfView,
            gongxian: Math.max(0, myNum + (myRank - rank) * 120),
            id: 'tb-rank-' + rank,
            tbcLv: 20,
        });
    }
    rankPlayer.push({
        rank: myRank,
        name: p ? p.name : '我',
        lv: p ? p.lv : 1,
        zhanli: p ? zhanliOf(p) : 0,
        playerInfo: selfView,
        gongxian: myNum,
        id: p ? p.id : '',
        tbcLv: 20,
    });
    rankPlayer.sort((a, b) => intOf(a.rank, 0) - intOf(b.rank, 0));
    return {
        count: Math.min(100, Math.max(0, Math.round(myNum / 20))),
        myRank,
        status,
        myNum,
        rankPlayer,
        endTime: win.endSec,
    };
}

/** 1210：领排行奖励（myRank 固定第 7 名，命中 TbRankData 里 4,10 这一档）。 */
export function tbRankClaim(p: PlayerRecord | null | undefined) {
    const empty = { ok: false, it: 0, grants: [] as [string, number][] };
    if (!p) return empty;
    const st = tbStateOf(p);
    const myNum = jinduOf(st, 1) + jinduOf(st, 2);
    const need = Math.max(1, tbConstInt('lankNeedCoin', 1000));
    const status = st.rankStatus && st.rankStatus > 0 ? st.rankStatus : myNum >= need ? 2 : 1;
    if (status !== 2) return { ok: false, it: status, grants: [] as [string, number][] };
    const myRank = 7;
    const row = readTable('TbRankData').find((r) => {
        const rng = strOf(r.rank).split(',').map((s) => intOf(s.trim(), 0));
        const lo = rng[0] ?? 0;
        const hi = rng[1] ?? lo;
        return myRank >= lo && (hi < 0 || myRank <= hi);
    });
    st.rankStatus = 3;
    return { ok: true, it: 3, grants: row ? tbItems(row.rewards) : [] };
}

// ---------------- 礼包 ----------------

/** TuanBenGiftResp（1211/1212/1213）：type 1 = 充值档、2 = 货币档。 */
export function tbGiftPayload(p: PlayerRecord | null | undefined, typeRaw: unknown) {
    const type = intOf(typeRaw, 1) === 2 ? 2 : 1;
    const st = tbStateOf(p);
    const win = tbWindow();
    const bought = type === 2 ? st.money ?? {} : st.recharge ?? {};
    const rows = readTable(type === 2 ? 'TbMoneyGiftData' : 'TbRechargeGiftData');
    const gift = rows.map((r) => {
        const id = intOf(r.id, 0);
        const buyNum = intOf(r.buyNum, 0);
        const buyCount = Math.max(0, intOf(bought[String(id)], 0));
        const maxed = buyNum >= 0 && buyCount >= buyNum;
        const free = intOf(r.currPrice, 0) === 0;
        return { it1: id, it2: maxed ? 3 : free ? 2 : 0, it3: buyCount };
    });
    return {
        type,
        gift: gift.length ? gift : [{ it1: 1, it2: 0, it3: 0 }],
        endTime: win.endSec,
    };
}

/** 1212/1213：只结算免费档（currPrice == 0），付费档走充值回调。 */
export function tbGiftClaim(p: PlayerRecord | null | undefined, typeRaw: unknown, idRaw: unknown) {
    const type = intOf(typeRaw, 1) === 2 ? 2 : 1;
    const id = intOf(idRaw, 0);
    const empty = { ok: false, type, grants: [] as [string, number][] };
    if (!p) return empty;
    const rows = readTable(type === 2 ? 'TbMoneyGiftData' : 'TbRechargeGiftData');
    const row = rows.find((r) => intOf(r.id, 0) === id);
    if (!row) return empty;
    if (intOf(row.currPrice, 0) > 0) return empty;
    const st = tbStateOf(p);
    const key = String(id);
    const bought = type === 2 ? st.money ?? {} : st.recharge ?? {};
    const buyNum = intOf(row.buyNum, 1);
    const have = Math.max(0, intOf(bought[key], 0));
    if (buyNum >= 0 && have >= buyNum) return empty;
    if (type === 2) st.money = { ...(st.money ?? {}), [key]: have + 1 };
    else st.recharge = { ...(st.recharge ?? {}), [key]: have + 1 };
    return { ok: true, type, grants: tbItems(row.awards) };
}

// ---------------- 团本开放状态 ----------------

/** FubenConfig 里所有团本图（isTuanBenSy 非空）。 */
export function tbCopyMaps(): Row[] {
    return readTable('FubenConfig').filter((r) => strOf(r.isTuanBenSy) !== '' && strOf(r.isTuanBenSy) !== '0');
}

/** TbCopyMapStatus（1216）：客户端收到它且活动未结束才会自动 initActivityMsg。 */
export function tbOpenPayload() {
    const win = tbWindow();
    const status = tbCopyMaps().map((r) => ({
        strValue: strOf(r.id),
        intValue: 1,
        intValue2: win.endSec,
    }));
    return {
        status: status.length ? status : [{ strValue: 'T_f1001', intValue: 1, intValue2: win.endSec }],
        huodongTime: String(win.endSec),
        leftTime: String(win.left),
        severPhase: 2,
        severIndex: 1,
        otherSeverPhase: 0,
        otherSeverIndex: 1,
        tbcLeftTime: String(win.left),
        // 第 196 轮：战前签到是独立的 14 天周期（ZhanQianConstData.openTimeDay），
        // 不能复用 TB 的 7 天窗口，否则面板倒计时会比实际早 7 天归零。
        zhanqianTime: String(zqWindow().endSec),
    };
}
