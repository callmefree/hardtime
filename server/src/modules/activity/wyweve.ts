import { addDiamondSpent } from '../../core/spend.ts';
// 万圣夜 WYWEve 活动（1.0.486 新增）C2S handler：2151/2152/2153/2154/2155/2156/2157/2158/
// 2159/2161/2162/2163/2181。配置表 WYW*（12 张）已由 P6-2 从官方 1.0.486 包（94730）入库到
// server/data/config，本模块的签到档位/累签/通行证/礼包/兑换/常量全部改读真表（verNum=1 一套）；
// 领取类仍只推进本地台账、不写官方奖励物品（奖励发放路径不在本批范围，见 docs/STATUS.md）。
//
// 证据（client-486，每文件一行 System.register，offset 为字符下标）：
//   WYWEveManager.ts
//     @2684 dealMsg_2151(code,e)：awards.some(state==2) || leiJiAwards.some(state==2) ⇒ 签到红点；
//            ⇒ QDInfo.awards[].state / leiJiAwards[].state 用 TBActivityManager 的 TBSignState：
//            0 NoSign / 1 UnClaimable / 2 Claimable / 3 Claimed（TBActivityManager.ts @779 枚举）。
//     @2432 onSetGift1Red(t)：`for(const s of t.list) e.set(s.strValue,s.intValue)`，再与
//            WYWGift1Data[].buyNum 比较 ⇒ 2156 的 list 每行 {strValue=礼包 id, intValue=已买次数}。
//     @3290 dealMsg_2161(code,e)：timeType∈{1,4} 时 nianShowJoinRed = e.enterCount>0；
//            timeType∈{0,3} 时按捐献道具是否足够；⇒ enterCount 是「今日剩余进入次数」。
//     @3720 dealMsg_2181(code,e)：`openVerNum = e.it` ⇒ 2181 回 IntMsg{it=活动版本号}。
//     @4014 dealMsg_2153(code,e)：`e.list[].it2==1` ⇒ 战令红点；it2=1 即「可领取」。
//     @4186 dealMsg_2158(code,e)：`exRedPoint = e.ydAllcount>0` ⇒ ydAllcount 是兑换币余额。
//     @2182 initData()：登录后主动发 C2S_2151/2153/2158/2161/2181（无请求体），并 sendMsgCallBack
//            2156 {it:0}。
//   WYWEveSignView.ts
//     @4540 updatePanel(code,e)：`this.qdData=e`；@5197 getStatus(day) 在 awards 里找 qdIndex==day
//            返回 state；@5325 getStatus1(id) 在 leiJiAwards 里找 id==配置 id 返回 state。
//     @4212 getPanelReward(code,e)：`const a = 0==e.id ? WYWSignedData : WYWSignedAwardData`
//            ⇒ 2152 的 IntStrs.id 必须是「表选择器」：0=每日签到，非 0=累签；strs 是配置行 id。
//     @1804 initView：qianDaoData = WYWSignedData.filter(verNum==WYWEveManager.openVerNum)。
//   WYWEvePassDlg.ts
//     @3055 updatePanel(code,e)：status/count/list；list 按 it1 升序排序，getStatus(id) 取
//            [it2,it3]；renderRewardItem：it2/it3 0=未达成 1=可领 2=已领。
//     @6121 getReward(track,id)：`sendMsg(C2S_2154,{it1:-1,it2:track})`（track 0 普通档 / 1 高级档）。
//     @2495 监听 S2C_2155 后立刻重发 2153 ⇒ 2155 的 resp 仍是 FundInfo。
//   SpringBuyVitDlg.ts @4224：wywEve 分支 `sendMsg(C2S_2155,{it:buyNeedMoney/moneyTimes})`
//            ⇒ 2155 的 it 是「要补的活跃度点数」，货币单价由客户端 buyHuoYueDu 决定。
//   WYWEveGiftDlg.ts
//     @3531 showPanelData(t)：`for(const l of t.list){const t=getData(表,l.strValue); ... l.status=
//            -1===t.buyNum?lt : l.intValue>=t.buyNum?at : 0===t.currPrice?st:lt}` ⇒ 已买次数与 buyNum 比较。
//     @8471 购买：`sendMsgCallBack(C2S_2157,{intValue:this.type,strValue:i.strValue})`，只看 code。
//   WYWEveExchangeDlg.ts
//     @5130 showPanelData(t)：ydcount/ydAllcount + huodongdata[{strValue=兑换 id,intValue=已兑换数}]；
//            @4844 免费档 `sendMsgCallBack(C2S_2159,{intValue:x.buyNum,strValue:i.strValue})`。
//     @5871 getNewData：`sendMsgCallBack(C2S_2158,null,...)`。
//   WYWEveBuyCountDlg.ts @1391：付费档按步进器数量发 2159 {intValue:数量,strValue:兑换 id}。
//   WYWEveRuQinDlg.ts
//     @4512 onShowNianShouInfo(code,e)：donate 是百分比（progress=donate/100、文案 donate+"%"）；
//            @3161 timeArray=["00:00-12:00","12:00-12:15","12:15-14:00","14:00-20:00","20:00-20:15",
//            "20:15-23:59"]，timeType 直接索引它 ⇒ timeType 是当天的时段序号 0..5；
//            @5917 remainingTime 交给 startTimer（毫秒）。
//     @7691 button_join：`sendMsgCallBack(C2S_2162,null,(t,e)=>{0==e&&closeDlg()})`，表里 req/resp
//            都没有 2162 ⇒ 只能 ack（空载荷帧）。
//     @7482 button_juanxian：`sendMsg(C2S_2163,{it:count})`；S2C_2163 IntMsg{it=捐献百分比}。
//   WYWEveRevelryView.ts @2824：`showPanelData(t){this.ydcount=t.ydcount; ...}`。
//
// 已知边界（写进汇报）：
//   1) WYWSignedView/PassDlg/GiftDlg/ExchangeDlg 都用配置驱动的列表渲染（qianDaoData 等来自 WYW*），
//      P6-2 入库后客户端列表可渲染；服务端帧按官方行 id/阈值下发。
//   2) 通行证高级档没有充值通道（RechargeData 无 4190 档），status 恒 0，2154 it2=1 一律 -1。
//   3) 年兽血量/击杀没有事件源 ⇒ nianshouHp 恒 100（与既有 746 口径一致）；2161 的 ranklist 用
//      「自己一行」占位，真实排行应走 2164（客户端 WYWEveRankDlg 自行发 C2S_2164，不在本模块范围）。
//   4) 2164 只有响应类型、没有请求类型；本模块只在 2162 join 成功后主动推一帧 ArenaRankInfo。
import { type Ctx, type Handler, type PlayerRecord } from '../../core/types.ts';
import type { ServerDeps } from '../../core/deps.ts';
import { registerHandlers } from '../../core/router.ts';
import { viewPlayerOf } from '../../core/playerview.ts';
import { configRows, configConst, cfgInt } from '../../core/configtable.ts';

/* ------------------------------------------------------------------ *
 * 官方 1.0.486 WYW* 配置表（P6-2：server/data/config 已入库 12 张）
 *
 * 表口径（client-486 WYWEveManager.ts @initCfg / WYWEveSignView.ts @initView）：
 *  - 各表用 verNum 过滤当前活动版本；2181 的 it 即 WYWEveManager.openVerNum。
 *    1.0.486 包里 verNum=1 是当前「万圣夜」一套（id 1..20 / 1001..1012 / 1..8），
 *    verNum=0 是上一套（id 101..120 等），客户端 filter 掉，本模块也只读 verNum=1。
 *  - WYWSignedData：id/day/item/verNum；WYWSignedAwardData：id/day/item/verNum（累签 need=day）。
 *  - WYWPassData：id/type/conditionPara/rewards/superRewards/verNum（conditionPara=活跃度阈值）。
 *  - WYWGift1Data / WYWGift2Data：id/currPrice/buyNum/.../verNum（currPrice=0 为免费档）。
 *  - WYWExchangeData：id/currPrice/buyNum/awards/.../verNum（buyNum=-1 不限购）。
 *  - WYWConstData：key/value（exChangeItemId / juanXianCost / buyHuoYueDu / killNianShowCount）。
 * 表里查不到的字段保留本地兜底，并在 docs/STATUS.md 列名。
 * ------------------------------------------------------------------ */

/** 当前活动版本号（2181 回包；WYW* 表 verNum 过滤条件）。 */
export const WYWEVE_VER = 1;

/** 按 verNum 过滤当前活动版本的配置行（缺表时返回 []，走本地兜底）。 */
function wywRows(name: string): Array<Record<string, string>> {
  return configRows(name).filter((r) => cfgInt(r, 'verNum', WYWEVE_VER) === WYWEVE_VER);
}

function parseWywItems(raw: unknown): [string, number][] {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  const out: [string, number][] = [];
  for (const part of s.split(';')) {
    const [tidRaw, cntRaw] = part.split(',');
    const tid = String(tidRaw ?? '').trim();
    const cnt = Math.max(0, Math.floor(Number(cntRaw) || 0));
    if (tid && cnt > 0) out.push([tid, cnt]);
  }
  return out;
}

export interface WywSignRow { id: string; day: number }
export interface WywLeijiRow { id: string; need: number }
export interface WywPassRow { id: string; need: number }

const WYWEVE_SIGN_ITEMS = new Map<string, [string, number][]>();
const WYWEVE_LEIJI_ITEMS = new Map<string, [string, number][]>();
const WYWEVE_PASS_ITEMS = new Map<string, [string, number][]>();
export interface WywExchangeRow { id: string; price: number; limit: number; awards?: [string, number][] }
export interface WywGiftRow { id: string; price: number; buyNum: number }

/** 每日签到档位（官方 WYWSignedData，verNum=1，20 天）。 */
export const WYWEVE_SIGN_ROWS: WywSignRow[] = (() => {
  const raw = wywRows('WYWSignedData');
  for (const r of raw) {
    const id = String(r.id ?? '').trim();
    if (id) WYWEVE_SIGN_ITEMS.set(id, parseWywItems(r.item));
  }
  const rows = raw
    .map((r) => ({ id: String(r.id ?? '').trim(), day: cfgInt(r, 'day', 0) }))
    .filter((r) => r.id && r.day > 0)
    .sort((a, b) => a.day - b.day);
  return rows.length > 0 ? rows : [1, 2, 3, 4, 5, 6, 7].map((d) => ({ id: String(d), day: d }));
})();

/** 每日签到档位数（=官方表当前版本的 day 数；缺表兜底 7）。 */
export const WYWEVE_SIGN_DAYS = WYWEVE_SIGN_ROWS.length;

/** 累签档位（官方 WYWSignedAwardData，need=表里的 day）。 */
export const WYWEVE_LEIJI: ReadonlyArray<WywLeijiRow> = (() => {
  const raw = wywRows('WYWSignedAwardData');
  for (const r of raw) {
    const id = String(r.id ?? '').trim();
    if (id) WYWEVE_LEIJI_ITEMS.set(id, parseWywItems(r.item));
  }
  const rows = raw
    .map((r) => ({ id: String(r.id ?? '').trim(), need: cfgInt(r, 'day', 0) }))
    .filter((r) => r.id && r.need > 0)
    .sort((a, b) => a.need - b.need);
  return rows.length > 0 ? rows : [
    { id: '1', need: 3 },
    { id: '2', need: 5 },
    { id: '3', need: 7 },
  ];
})();

/** 通行证档位（官方 WYWPassData：id 1001..1012 为配置行 id，conditionPara 为活跃度阈值）。 */
export const WYWEVE_PASS_ROWS: WywPassRow[] = (() => {
  const raw = wywRows('WYWPassData');
  for (const r of raw) {
    const id = String(r.id ?? '').trim();
    if (id) WYWEVE_PASS_ITEMS.set(id, parseWywItems(r.rewards));
  }
  const rows = raw
    .map((r) => ({ id: String(r.id ?? '').trim(), need: cfgInt(r, 'conditionPara', 0) }))
    .filter((r) => r.id && r.need > 0)
    .sort((a, b) => a.need - b.need);
  return rows.length > 0 ? rows : [100, 200, 300, 400, 500, 600].map((need, i) => ({ id: String(i + 1), need }));
})();

/** 通行证阈值列表（兼容旧导出；顺序同 WYWEVE_PASS_ROWS）。 */
export const WYWEVE_PASS_TIERS: readonly number[] = WYWEVE_PASS_ROWS.map((r) => r.need);

/** 兑换行（官方 WYWExchangeData：currPrice=每件兑换币，buyNum=-1 不限购）。 */
export const WYWEVE_EXCHANGE_ROWS: ReadonlyArray<WywExchangeRow> = (() => {
  const rows = wywRows('WYWExchangeData')
    .map((r) => ({ id: String(r.id ?? '').trim(), price: cfgInt(r, 'currPrice', 0), limit: cfgInt(r, 'buyNum', 0), awards: parseWywItems(r.awards) }))
    .filter((r) => r.id);
  return rows.length > 0 ? rows : [
    { id: '1', price: 2, limit: -1 },
    { id: '2', price: 5, limit: 1 },
    { id: '3', price: 0, limit: 1 },
  ];
})();

/** 礼包页（0/1 对应 WYWGift1Data/WYWGift2Data；price=currPrice，buyNum=-1 不限购）。 */
export const WYWEVE_GIFT_ROWS: Readonly<Record<number, ReadonlyArray<WywGiftRow>>> = (() => {
  const read = (name: string): WywGiftRow[] => wywRows(name)
    .map((r) => ({ id: String(r.id ?? '').trim(), price: cfgInt(r, 'currPrice', 0), buyNum: cfgInt(r, 'buyNum', 0) }))
    .filter((r) => r.id);
  const g1 = read('WYWGift1Data');
  const g2 = read('WYWGift2Data');
  return {
    0: g1.length > 0 ? g1 : [{ id: '1', price: 100, buyNum: 1 }, { id: '2', price: 100, buyNum: 1 }],
    1: g2.length > 0 ? g2 : [{ id: '101', price: 100, buyNum: 1 }, { id: '102', price: 100, buyNum: 1 }],
  };
})();

/** 兑币道具（官方 WYWConstData.exChangeItemId）。 */
export const WYWEVE_EXCHANGE_ITEM = configConst('WYWConstData', 'exChangeItemId') || 'I0120026';
/** 捐献道具（官方 WYWConstData.juanXianCost 第一段；表内为 I0120073,1）。 */
export const WYWEVE_DONATE_ITEM = (configConst('WYWConstData', 'juanXianCost').split(',')[0] ?? '').trim() || 'I0120025';
/** 买活跃度单价（官方 WYWConstData.buyHuoYueDu 第一段，1.0.486 = 2）。 */
export const WYWEVE_POINT_GOLD = (() => {
  const n = Number((configConst('WYWConstData', 'buyHuoYueDu').split(',')[0] ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : 5;
})();
/** 每日可进入年兽副本次数（官方 WYWConstData.killNianShowCount，1.0.486 = 1）。 */
export const WYWEVE_ENTER_MAX = (() => {
  const n = Number(configConst('WYWConstData', 'killNianShowCount'));
  return Number.isFinite(n) && n >= 0 ? n : 3;
})();
/** 每日兑换上限（WYWConstData 没有 banzhounianTodayMax ⇒ 本地设计值·非官方还原，STATUS 列名）。 */
export const WYWEVE_TODAY_MAX = 100;

/** 活动结束时间兜底（本地设计值·非官方还原）：activityOpenTimeData 的 wlkqianxi_huodong 未随本批换表，仍 now+7d。 */
const WINDOW_MS = 7 * 86400e3;

/* ------------------------------------------------------------------ *
 * 玩家台账（store.ts 预留给本模块的 p.wyweve）
 * ------------------------------------------------------------------ */

/** p.wyweve 的运行时形状；字段语义见 store.ts 注释与本文件顶部。 */
export interface WyweveState {
  /** 已领每日签到行 id（"1".."7"） */
  signed: string[];
  /** 已领累签行 id（WYWEVE_LEIJI.id） */
  claimed: string[];
  /** 礼包 id -> 已买次数 */
  gift: Record<string, number>;
  /** 兑换 id -> 已兑换件数 */
  exchange: Record<string, number>;
  /** 通行证领取台账：key = "n:<档位id>"（普通档）/ "s:<档位id>"（高级档），value = 1 已领 */
  pass: Record<string, number>;
  /** 捐献百分比（0..100） */
  donate: number;
  /** 累计捐献道具数 */
  donateItems: number;
  /** 累计活跃度（买点数累加；2153 count 的唯一来源） */
  vit: number;
  /** 今日已进入年兽副本次数（enterCount = WYWEVE_ENTER_MAX - kill） */
  kill: number;
  /** 每日重置的日键（UTC 日期串，仓库惯例 new Date(now).toISOString().slice(0,10)） */
  day: string;
  /** 今日已兑换件数（2158.ydcount） */
  exToday: number;
  /** batch28c AC-005 已真发兑换标记（"id:累计件数"），历史补发脚本据此幂等跳过 */
  paid28cExchange?: string[];
  /** 最近一次进入年兽副本的时间戳 */
  joinAt: number;
}

function intOf(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

function dayKeyOf(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** 取/建台账（原地写回 p.wyweve，跨日重置今日计数；调用方负责 world.save()）。 */
export function wyweveStateOf(p: PlayerRecord, now = Date.now()): WyweveState {
  const holder = p as unknown as { wyweve?: Partial<WyweveState> };
  const cur = holder.wyweve ?? {};
  const st: WyweveState = {
    signed: Array.isArray(cur.signed) ? cur.signed.map(String) : [],
    claimed: Array.isArray(cur.claimed) ? cur.claimed.map(String) : [],
    gift: cur.gift && typeof cur.gift === 'object' ? cur.gift : {},
    exchange: cur.exchange && typeof cur.exchange === 'object' ? cur.exchange : {},
    pass: cur.pass && typeof cur.pass === 'object' ? cur.pass : {},
    donate: Math.max(0, Math.min(100, intOf(cur.donate, 0))),
    donateItems: Math.max(0, intOf(cur.donateItems, 0)),
    vit: Math.max(0, intOf(cur.vit, 0)),
    kill: Math.max(0, intOf(cur.kill, 0)),
    day: typeof cur.day === 'string' ? cur.day : '',
    exToday: Math.max(0, intOf(cur.exToday, 0)),
    joinAt: Math.max(0, intOf(cur.joinAt, 0)),
  };
  const today = dayKeyOf(now);
  if (st.day !== today) {
    // 每日重置：今日进入次数 / 今日兑换件数（本地设计；累计额度不重置）。
    st.day = today;
    st.kill = 0;
    st.exToday = 0;
  }
  holder.wyweve = st;
  return st;
}

/* ------------------------------------------------------------------ *
 * 2151 / 2152 签到
 * ------------------------------------------------------------------ */

/** 活动结束绝对毫秒（本地设计：无 wlkqianxi_huodong 行时 now+7d；客户端各界面用 startTimer(毫秒)）。 */
export function wyweveEndMs(now = Date.now()): number {
  return now + WINDOW_MS;
}

/** 每日签到的可领日：已签天数 + 1（即 awards 里唯一 state=2 的那一行）。 */
function nextSignDay(st: WyweveState): number {
  if (WYWEVE_SIGN_DAYS <= 0) return 0;
  return Math.min(WYWEVE_SIGN_DAYS, st.signed.length + 1);
}

/** 累签某档的状态：3 已领 / 2 可领 / 1 未达成（TBSignState 口径）。 */
function leijiState(st: WyweveState, row: { id: string; need: number }): number {
  if (st.claimed.includes(row.id)) return 3;
  return st.signed.length >= row.need ? 2 : 1;
}

/** 2151 QDInfo：awards/leiJiAwards 必非空（客户端 .some()/.find 直接遍历）。 */
export function wyweveQdPayload(p: PlayerRecord | null | undefined, now = Date.now()) {
  const st = p ? wyweveStateOf(p, now) : null;
  const next = st ? nextSignDay(st) : 1;
  const awards = WYWEVE_SIGN_ROWS.map((row, i) => {
    const state = st ? (st.signed.includes(row.id) ? 3 : row.day === next ? 2 : 1) : i === 0 ? 2 : 1;
    return { qdIndex: row.day, state };
  });
  const leiJiAwards = WYWEVE_LEIJI.map((row) => ({ id: row.id, state: st ? leijiState(st, row) : 1 }));
  return {
    loginDays: st ? st.signed.length : 0,
    // difday 语义（客户端 WYHD 界面用）在 WYWEve 视图里未被读取（SignView.updatePanel 只读 loginDays），
    // 这里按「已签天数」给值，属 inferred。
    difday: st ? st.signed.length : 0,
    awards,
    leiJiAwards,
    hdEndTime: String(wyweveEndMs(now)),
  };
}

/** 2152 每日签到领取：必须正好是下一可领日，重复/超前/越界一律拒绝。 */
export function wyweveSignDaily(p: PlayerRecord, idRaw: unknown, now = Date.now()): { ok: boolean; strs: string[]; items: [string, number][] } {
  const st = wyweveStateOf(p, now);
  const id = String(idRaw ?? '');
  const row = WYWEVE_SIGN_ROWS.find((r) => r.id === id);
  if (!row) return { ok: false, strs: [], items: [] };
  if (st.signed.includes(id)) return { ok: false, strs: [], items: [] };
  if (row.day !== nextSignDay(st)) return { ok: false, strs: [], items: [] };
  st.signed.push(id);
  return { ok: true, strs: [id], items: WYWEVE_SIGN_ITEMS.get(id) ?? [] };
}

/** 2152 累签领取：达成天数足够且未领过才成功。 */
export function wyweveSignLeiji(p: PlayerRecord, idRaw: unknown, now = Date.now()): { ok: boolean; strs: string[]; items: [string, number][] } {
  const st = wyweveStateOf(p, now);
  const id = String(idRaw ?? '');
  const row = WYWEVE_LEIJI.find((r) => r.id === id);
  if (!row) return { ok: false, strs: [], items: [] };
  if (st.claimed.includes(id)) return { ok: false, strs: [], items: [] };
  if (st.signed.length < row.need) return { ok: false, strs: [], items: [] };
  st.claimed.push(id);
  return { ok: true, strs: [id], items: WYWEVE_LEIJI_ITEMS.get(id) ?? [] };
}

/* ------------------------------------------------------------------ *
 * 2153 / 2154 / 2155 通行证
 * ------------------------------------------------------------------ */

function passClaimKey(track: number, id: number): string {
  return (track === 1 ? 's:' : 'n:') + String(id);
}

/** 2153 FundInfo{status,type,count,list[{it1,it2,it3}]}。status 恒 0（未购）：无 4190 充值档。 */
export function wywevePassPayload(p: PlayerRecord | null | undefined, now = Date.now()) {
  const st = p ? wyweveStateOf(p, now) : null;
  const count = st ? st.vit : 0;
  const list = WYWEVE_PASS_ROWS.map((row) => {
    const id = Number(row.id);
    const claimed = st ? st.pass[passClaimKey(0, id)] === 1 : false;
    return { it1: id, it2: claimed ? 2 : count >= row.need ? 1 : 0, it3: 0 };
  });
  return { status: 0, type: 1, count, list };
}

/** 2154 领取通行证奖励：track 0 普通档（一次领完所有达标未领档）；track 1 高级档无通道 ⇒ 拒绝。 */
export function wywevePassClaim(p: PlayerRecord | null | undefined, trackRaw: unknown, now = Date.now()): { ok: boolean; strs: string[]; items: [string, number][] } {
  if (!p) return { ok: false, strs: [], items: [] };
  const track = intOf(trackRaw, 0);
  if (track !== 0) return { ok: false, strs: [], items: [] };
  const st = wyweveStateOf(p, now);
  const strs: string[] = [];
  const items: [string, number][] = [];
  WYWEVE_PASS_ROWS.forEach((row) => {
    const id = Number(row.id);
    if (st.vit < row.need) return;
    if (st.pass[passClaimKey(0, id)] === 1) return;
    st.pass[passClaimKey(0, id)] = 1;
    strs.push(row.id);
    items.push(...(WYWEVE_PASS_ITEMS.get(row.id) ?? []));
  });
  return { ok: strs.length > 0, strs, items };
}

/** 2155 买活跃度：it = 要补的点数；1 点 = WYWEVE_POINT_GOLD 绑金，封顶到末档阈值。 */
export function wywevePassBuy(p: PlayerRecord | null | undefined, pointsRaw: unknown, now = Date.now()): {
  ok: boolean;
  reason?: string;
  points: number;
  cost: number;
} {
  const cap = WYWEVE_PASS_TIERS[WYWEVE_PASS_TIERS.length - 1] ?? 0;
  if (!p) return { ok: false, reason: 'no-player', points: 0, cost: 0 };
  const st = wyweveStateOf(p, now);
  if (st.vit >= cap) return { ok: false, reason: 'max', points: 0, cost: 0 };
  let want = intOf(pointsRaw, 0);
  if (want <= 0) return { ok: false, reason: 'bad-points', points: 0, cost: 0 };
  if (st.vit + want > cap) want = cap - st.vit;
  const cost = want * WYWEVE_POINT_GOLD;
  const gold = Math.max(0, intOf(p.gold, 0));
  if (gold < cost) return { ok: false, reason: 'gold', points: want, cost };
  p.gold = gold - cost;
  addDiamondSpent(p, cost);
  st.vit += want;
  return { ok: true, points: want, cost };
}
/* ------------------------------------------------------------------ *
 * 2156 / 2157 礼包页
 * ------------------------------------------------------------------ */

/** 2156 IntStrMsgList：list 每行 {strValue=礼包 id, intValue=已买次数} + hdEndTime。 */
export function wyweveGiftPayload(p: PlayerRecord | null | undefined, pageRaw: unknown, now = Date.now()) {
  const page = intOf(pageRaw, 0);
  const st = p ? wyweveStateOf(p, now) : null;
  const rows = WYWEVE_GIFT_ROWS[page] ?? [];
  const list = rows.map((row) => ({
    strValue: row.id,
    intValue: st ? Math.max(0, intOf(st.gift[row.id], 0)) : 0,
  }));
  return { list, hdEndTime: String(wyweveEndMs(now)) };
}

/** 2157 购买礼包：page=it(intValue)、礼包 id=strValue；未拥有/已买满/绑金不足一律拒绝且不改状态。 */
export function wyweveGiftBuy(
  p: PlayerRecord | null | undefined,
  pageRaw: unknown,
  idRaw: unknown,
  now = Date.now(),
): { ok: boolean; reason?: string; count: number; cost: number } {
  if (!p) return { ok: false, reason: 'no-player', count: 0, cost: 0 };
  const page = intOf(pageRaw, 0);
  const rows = WYWEVE_GIFT_ROWS[page] ?? [];
  const id = String(idRaw ?? '');
  const row = rows.find((r) => r.id === id);
  if (!row) return { ok: false, reason: 'no-gift', count: 0, cost: 0 };
  const st = wyweveStateOf(p, now);
  const bought = Math.max(0, intOf(st.gift[id], 0));
  // buyNum=-1 = 不限购（官方 WYWGift2Data 多行为 -1，客户端只比 buyNum > 已买次数）。
  if (row.buyNum >= 0 && bought >= row.buyNum) return { ok: false, reason: 'limit', count: bought, cost: 0 };
  const cost = Math.max(0, row.price);
  const gold = Math.max(0, intOf(p.gold, 0));
  if (gold < cost) return { ok: false, reason: 'gold', count: bought, cost };
  p.gold = gold - cost;
  addDiamondSpent(p, cost);
  st.gift[id] = bought + 1;
  return { ok: true, count: bought + 1, cost };
}

/* ------------------------------------------------------------------ *
 * 2158 / 2159 兑换（狂欢页）
 * ------------------------------------------------------------------ */

/** 2158 NewYearInfo：huodongdata 每行 {intValue=已兑换件数, strValue=兑换 id}。 */
export function wyweveExchangePanel(
  p: PlayerRecord | null | undefined,
  now = Date.now(),
  countOf?: (tempId: string) => number,
) {
  const st = p ? wyweveStateOf(p, now) : null;
  const huodongdata = WYWEVE_EXCHANGE_ROWS.map((row) => ({
    intValue: st ? Math.max(0, intOf(st.exchange[row.id], 0)) : 0,
    strValue: row.id,
  }));
  return {
    huodongdata,
    ydcount: st ? st.exToday : 0,
    ydAllcount: p && countOf ? Math.max(0, countOf(WYWEVE_EXCHANGE_ITEM)) : 0,
    hdEndTime: String(wyweveEndMs(now)),
  };
}

/** 2159 兑换：qty=intValue（<=0 视为 1）、id=strValue；限购/每日上限/币不足一律拒绝。AC-005（batch28c）：扣币与 awards 发货同一步，awards 按成交 qty 倍增。 */
export function wyweveExchangeBuy(
  p: PlayerRecord | null | undefined,
  qtyRaw: unknown,
  idRaw: unknown,
  now = Date.now(),
  countOf?: (tempId: string) => number,
): { ok: boolean; reason?: string; qty: number; cost: number; awards: [string, number][] } {
  if (!p) return { ok: false, reason: 'no-player', qty: 0, cost: 0, awards: [] };
  const id = String(idRaw ?? '');
  const row = WYWEVE_EXCHANGE_ROWS.find((r) => r.id === id);
  if (!row) return { ok: false, reason: 'no-row', qty: 0, cost: 0, awards: [] };
  const st = wyweveStateOf(p, now);
  const awards: [string, number][] = (row.awards ?? []).map(([tid, c]) => [tid, c]);
  const got = Math.max(0, intOf(st.exchange[id], 0));
  let qty = intOf(qtyRaw, 1);
  if (qty <= 0) qty = 1;
  if (row.limit >= 0) qty = Math.min(qty, row.limit - got);
  if (qty <= 0) return { ok: false, reason: 'limit', qty: 0, cost: 0, awards };
  const left = WYWEVE_TODAY_MAX - st.exToday;
  if (left <= 0) return { ok: false, reason: 'today', qty: 0, cost: 0, awards };
  if (qty > left) qty = left;
  const cost = Math.max(0, row.price) * qty;
  if (cost > 0 && (!countOf || countOf(WYWEVE_EXCHANGE_ITEM) < cost)) {
    return { ok: false, reason: 'coin', qty, cost, awards };
  }
  st.exchange[id] = got + qty;
  st.exToday += qty;
  // AC-005（batch28c）：awards 按实际成交 qty 倍增真发；paid28cExchange 记已付笔数防历史补发重发（同 28b paid28b 口径）
  const scaled = awards.map(([tid, c]): [string, number] => [tid, c * qty]);
  (st.paid28cExchange ??= []).push(id + ':' + (got + qty));
  return { ok: true, qty, cost, awards: scaled };
}

/* ------------------------------------------------------------------ *
 * 2161 / 2162 / 2163 年兽入侵
 * ------------------------------------------------------------------ */

/** 当天时段（TimelineType 0..5）：本地设计·非官方还原。客户端 WYWEveRuQinDlg.timeArray 直接以
 *  timeType 索引：0 00:00-12:00 捐献 / 1 12:00-12:15 击杀 / 2 12:15-14:00 休息 /
 *  3 14:00-20:00 捐献 / 4 20:00-20:15 击杀 / 5 20:15-23:59 休息（按 UTC+8 分钟切段）。 */
const WYWEVE_PHASES: ReadonlyArray<{ start: number; end: number; type: number }> = [
  { start: 0, end: 720, type: 0 },
  { start: 720, end: 735, type: 1 },
  { start: 735, end: 840, type: 2 },
  { start: 840, end: 1200, type: 3 },
  { start: 1200, end: 1215, type: 4 },
  { start: 1215, end: 1440, type: 5 },
];

export function wywevePhaseOf(now = Date.now()): { type: number; remainingTime: number } {
  const mins = Math.floor(((now + 8 * 3600e3) % 86400e3) / 60000);
  for (const ph of WYWEVE_PHASES) {
    if (mins >= ph.start && mins < ph.end) {
      return { type: ph.type, remainingTime: Math.max(0, (ph.end - mins) * 60000) };
    }
  }
  return { type: 5, remainingTime: Math.max(0, (1440 - mins) * 60000) };
}

/** 2164 ArenaRankInfo：自己一行占位（真实排行未接；客户端 WYWEveRankDlg 自行发 C2S_2164）。 */
export function wyweveRankPayload(p: PlayerRecord | null | undefined) {
  const list = p
    ? [{
      id: p.id,
      name: p.name,
      lv: Math.max(1, intOf(p.lv, 1)),
      fight: 0,
      score: 0,
      isRobot: 0,
      rank: 1,
      curTouxinag: '',
      curChenghao: '',
      playerInfo: viewPlayerOf(p),
      vocation: Math.max(1, intOf(p.vocation, 1)),
      serverId: 's1',
      fan: 0,
      tbcLv: 0,
      curTouXiangKuang: '',
    }]
    : [];
  return { arenaRankPlayer: list, myRank: list.length ? 1 : 0, myScore: 0, maxRank: 100 };
}

/** 2161 NianShouInfo：donate / enterCount / remainingTime / timeType 是客户端真正读的字段；
 *  nianshouHp 恒 100（本仓库没有年兽血量/击杀事件源，与既有 746 口径一致）。 */
export function wyweveNianShouPayload(p: PlayerRecord | null | undefined, now = Date.now()) {
  const st = p ? wyweveStateOf(p, now) : null;
  const phase = wywevePhaseOf(now);
  const kill = st ? st.kill : 0;
  return {
    ranklist: wyweveRankPayload(p),
    myRank: 0,
    timeType: phase.type,
    time: phase.remainingTime,
    nianshouHp: 100,
    donate: st ? Math.max(0, Math.min(100, st.donate)) : 0,
    enterCount: Math.max(0, WYWEVE_ENTER_MAX - kill),
    remainingTime: phase.remainingTime,
  };
}

/** 2162 join：还有剩余次数才成功（成功后才推 2164）。 */
export function wyweveNianJoin(p: PlayerRecord | null | undefined, now = Date.now()): { ok: boolean; remaining: number } {
  if (!p) return { ok: false, remaining: 0 };
  const st = wyweveStateOf(p, now);
  const remaining = Math.max(0, WYWEVE_ENTER_MAX - st.kill);
  if (remaining <= 0) return { ok: false, remaining: 0 };
  st.kill += 1;
  st.joinAt = now;
  return { ok: true, remaining: remaining - 1 };
}

/** 2163 捐献：units 个捐献道具 = units% 进度（封顶 100）。 */
export function wyweveDonate(
  p: PlayerRecord | null | undefined,
  unitsRaw: unknown,
  now = Date.now(),
): { ok: boolean; reason?: string; donate: number; cost: number } {
  if (!p) return { ok: false, reason: 'no-player', donate: 0, cost: 0 };
  const st = wyweveStateOf(p, now);
  const donate = Math.max(0, Math.min(100, st.donate));
  if (donate >= 100) return { ok: false, reason: 'max', donate, cost: 0 };
  let want = intOf(unitsRaw, 0);
  if (want <= 0) want = 1;
  if (donate + want > 100) want = 100 - donate;
  return { ok: true, donate: donate + want, cost: want };
}

/* ------------------------------------------------------------------ *
 * Handler 表
 * ------------------------------------------------------------------ */

const handlers: Record<number, Handler> = {
  // 2151 签到面板：无请求体（客户端 WYWEveManager.initData 的 sendMsg(C2S_2151)）
  2151: (_d, ctx, uuid) => {
    ctx.send(2151, wyweveQdPayload(ctx.player), 0, uuid);
  },

  // 2152 签到/累签领取：IntStrMsg{intValue:0 签到/1 累签, strValue:配置 id} -> IntStrs{id:表选择器}
  2152: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2152, -1, uuid);
    const kind = intOf(d?.intValue, 0) === 1 ? 1 : 0;
    const r = kind === 1 ? wyweveSignLeiji(p, d?.strValue) : wyweveSignDaily(p, d?.strValue);
    if (!r.ok) {
      ctx.log('WYWEVE 2152 reject kind=' + kind + ' id=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 2152, -1, uuid);
    }
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    // 客户端 getPanelReward：0==id 取 WYWSignedData，非 0 取 WYWSignedAwardData（见文件头 @4212）。
    ctx.send(2152, { id: kind, strs: r.strs }, 0, uuid);
    ctx.send(2151, wyweveQdPayload(p), 0, uuid);
    ctx.log('WYWEVE 2152 claim kind=' + kind + ' id=' + r.strs.join(','));
  },

  // 2153 通行证面板：无请求体 -> FundInfo（客户端 WYWEvePassDlg.updatePanel）
  2153: (_d, ctx, uuid) => {
    ctx.send(2153, wywevePassPayload(ctx.player), 0, uuid);
  },

  // 2154 领通行证奖励：Int2Msg{it1:-1, it2:0 普通档/1 高级档} -> IntStrs（客户端只判 code 再重发 2153）
  2154: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2154, -1, uuid);
    const track = intOf(d?.it2, 0);
    const r = wywevePassClaim(p, track);
    if (!r.ok) {
      ctx.log('WYWEVE 2154 reject track=' + track + ' (no super-pass channel / nothing claimable)');
      return ackCode(ctx, 2154, -1, uuid);
    }
    if (r.items.length > 0) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(2154, { id: track, strs: r.strs }, 0, uuid);
    ctx.send(2153, wywevePassPayload(p), 0, uuid);
    ctx.log('WYWEVE 2154 claim track=' + track + ' tiers=' + r.strs.join(','));
  },

  // 2155 买活跃度：IntMsg{it:要补的点数} -> FundInfo（客户端 SpringBuyVitDlg.wywEve 分支）
  2155: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2155, -1, uuid);
    const before = Math.max(0, intOf(p.gold, 0));
    const r = wywevePassBuy(p, d?.it);
    if (!r.ok) {
      ctx.log('WYWEVE 2155 reject reason=' + (r.reason ?? '?') + ' want=' + r.points + ' cost=' + r.cost + ' gold=' + before);
      return ackCode(ctx, 2155, -1, uuid);
    }
    world.save();
    pushGoldAll(ctx, p);
    ctx.send(2155, wywevePassPayload(p), 0, uuid);
    ctx.log('WYWEVE 2155 buy points=' + r.points + ' cost=' + r.cost + ' count=' + String(p.wyweve?.vit ?? 0));
  },

  // 2156 礼包页：IntMsg{it:0/1} -> IntStrMsgList{list,hdEndTime}（客户端 WYWEveGiftDlg.getNewData）
  2156: (d, ctx, uuid) => {
    const page = intOf(d?.it, 0);
    if (!(page in WYWEVE_GIFT_ROWS)) return ackCode(ctx, 2156, -1, uuid);
    ctx.send(2156, wyweveGiftPayload(ctx.player, page), 0, uuid);
  },

  // 2157 买礼包：IntStrMsg{intValue:页, strValue:礼包 id} -> IntMsg{it:已买次数}
  2157: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2157, -1, uuid);
    const r = wyweveGiftBuy(p, d?.intValue, d?.strValue);
    if (!r.ok) {
      ctx.log('WYWEVE 2157 reject reason=' + (r.reason ?? '?') + ' page=' + String(d?.intValue ?? '') + ' id=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 2157, -1, uuid);
    }
    world.save();
    if (r.cost > 0) pushGoldAll(ctx, p);
    ctx.send(2157, { it: r.count }, 0, uuid);
    ctx.log('WYWEVE 2157 buy id=' + String(d?.strValue ?? '') + ' count=' + r.count + ' cost=' + r.cost);
  },

  // 2158 兑换/狂欢面板：无请求体 -> NewYearInfo（WYWEveExchangeDlg / WYWEveRevelryView）
  2158: (_d, ctx, uuid) => {
    const p = ctx.player;
    const countOf = p ? (tempId: string) => countItem(p, tempId) : undefined;
    ctx.send(2158, wyweveExchangePanel(p, Date.now(), countOf), 0, uuid);
  },

  // 2159 兑换：IntStrMsg{intValue:数量, strValue:兑换 id}；两表都没有 resp 类型 ⇒ 只 ack（客户端只看 code）
  2159: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2159, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = wyweveExchangeBuy(p, d?.intValue, id, Date.now(), (tempId) => countItem(p, tempId));
    if (!r.ok) {
      ctx.log('WYWEVE 2159 reject reason=' + (r.reason ?? '?') + ' id=' + id + ' qty=' + r.qty + ' cost=' + r.cost);
      return ackCode(ctx, 2159, -1, uuid);
    }
    if (r.cost > 0 && !consumeItems(p, [{ tempId: WYWEVE_EXCHANGE_ITEM, count: r.cost }])) {
      // 扣币失败必须回滚台账（consumeItems 失败时不改存档，这里只撤销刚写入的计数）。
      const st = wyweveStateOf(p);
      st.exchange[id] = Math.max(0, intOf(st.exchange[id], 0) - r.qty);
      st.exToday = Math.max(0, st.exToday - r.qty);
      // AC-005：扣币失败须同步撤销已付标记（否则历史补发会误判已发、漏补）
      if (st.paid28cExchange) { const k = id + ':' + intOf(st.exchange[id], 0) + r.qty; st.paid28cExchange = st.paid28cExchange.filter((x) => x !== k); }
      ctx.log('WYWEVE 2159 consume failed id=' + id + ' qty=' + r.qty + ' cost=' + r.cost);
      return ackCode(ctx, 2159, -1, uuid);
    }
    if (r.cost > 0) pushItemStock(ctx, p, WYWEVE_EXCHANGE_ITEM);
    // AC-005（batch28c）：扣币与发货同一步——修复前只扣币不发 awards，玩家扣兑换币拿不到兑换物
    if (r.awards.length > 0) grantSignItems(ctx, p, { items: r.awards });
    world.save();
    ctx.ack(2159, uuid);
    ctx.log('WYWEVE 2159 exchange id=' + id + ' qty=' + r.qty + ' cost=' + r.cost);
  },

  // 2161 年兽入侵面板：无请求体 -> NianShouInfo（WYWEveRuQinDlg / WYWEveManager.dealMsg_2161）
  2161: (_d, ctx, uuid) => {
    ctx.send(2161, wyweveNianShouPayload(ctx.player), 0, uuid);
  },

  // 2162 参加年兽副本：无请求体、两表都没有 req/resp 类型 ⇒ 只 ack；成功后再推 2164
  2162: (_d, ctx, uuid) => {
    const p = ctx.player;
    const r = wyweveNianJoin(p);
    if (!p || !r.ok) {
      ctx.log('WYWEVE 2162 join reject remaining=' + r.remaining);
      return ackCode(ctx, 2162, -1, uuid);
    }
    world.save();
    ctx.ack(2162, uuid);
    // 客户端 WYWEveRuQinDlg.onShowTopThree 消费 2164；ArenaRankInfo 至少给一行（repeated 空会被编码成 undefined）。
    ctx.send(2164, wyweveRankPayload(p), 0, 0);
    ctx.log('WYWEVE 2162 join ok remaining=' + r.remaining);
  },

  // 2163 捐献：IntMsg{it:道具个数} -> IntMsg{it:当前捐献百分比}
  2163: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2163, -1, uuid);
    const cur = Math.max(0, Math.min(100, intOf(p.wyweve?.donate, 0)));
    const r = wyweveDonate(p, d?.it);
    if (!r.ok) {
      ctx.log('WYWEVE 2163 reject reason=' + (r.reason ?? '?') + ' donate=' + cur);
      return ctx.send(2163, { it: cur }, -1, uuid);
    }
    if (r.cost > 0 && !consumeItems(p, [{ tempId: WYWEVE_DONATE_ITEM, count: r.cost }])) {
      ctx.log('WYWEVE 2163 consume failed cost=' + r.cost + ' donate=' + cur);
      return ctx.send(2163, { it: cur }, -1, uuid);
    }
    const st = wyweveStateOf(p);
    st.donate = r.donate;
    st.donateItems += r.cost;
    if (r.cost > 0) pushItemStock(ctx, p, WYWEVE_DONATE_ITEM);
    world.save();
    ctx.send(2163, { it: st.donate }, 0, uuid);
    ctx.log('WYWEVE 2163 donate=' + st.donate + '% cost=' + r.cost);
  },

  // 2181 活动版本号：IntMsg{it} -> WYWEveManager.openVerNum（客户端按配置 verNum 过滤列表）
  2181: (_d, ctx, uuid) => {
    // 官方 1.0.486 当前活动版本 = 1（WYW* 表 verNum=1 一套；客户端按该号过滤列表）。
    ctx.send(2181, { it: WYWEVE_VER }, 0, uuid);
  },
};

/* ------------------------------------------------------------------ *
 * deps 注入（AGENTS §2.2：沿用 index.ts 的原符号名）
 * ------------------------------------------------------------------ */

type WyweveDeps = Pick<ServerDeps,
  | 'ackCode'
  | 'consumeItems'
  | 'countItem'
  | 'grantSignItems'
  | 'pushGoldAll'
  | 'pushItemStock'
  | 'world'
>;

let ackCode = null as unknown as WyweveDeps['ackCode'];
let consumeItems = null as unknown as WyweveDeps['consumeItems'];
let countItem = null as unknown as WyweveDeps['countItem'];
let grantSignItems = null as unknown as WyweveDeps['grantSignItems'];
let pushGoldAll = null as unknown as WyweveDeps['pushGoldAll'];
let pushItemStock = null as unknown as WyweveDeps['pushItemStock'];
let world = null as unknown as WyweveDeps['world'];

export function registerWyweve(deps: WyweveDeps): void {
  ackCode = deps.ackCode;
  consumeItems = deps.consumeItems;
  countItem = deps.countItem;
  grantSignItems = deps.grantSignItems;
  pushGoldAll = deps.pushGoldAll;
  pushItemStock = deps.pushItemStock;
  world = deps.world;
  registerHandlers(handlers, 'modules/activity/wyweve.ts');
}

export { handlers };