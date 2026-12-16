/**
 * 第 116 轮：外域活动 WYHD 族 1571 / 1576 / 1579 / 1587（纯读状态查询）
 *
 * 客户端打开外域活动各分页时主动发 C2S，服务端只读配置回包，无领取/购买副作用：
 *   1571 (bodyless) -> QDInfo           签到面板（WYHDSignDlg）
 *   1576 (bodyless) -> ZhanLingPanel    战令通行证面板（WYHDPassDlg）
 *   1579 (bodyless) -> YzwyDayShiLianInfo 每日试炼/日常任务（WYHDDailyDlg）
 *   1587 IntMsg{it}  -> ZunxiangInfo     尊享状态（WYHDZunXiangDlg，it=配置 id=1）
 *
 * 时间单位（重要）：登录帧 S2C_1 的 serverTime 是 Date.now()（毫秒），客户端
 * SvrTimeUtils.svrCurTime = serverTime + 流逝（毫秒），各界面直接
 * Number(time|endTime) - getSvrTime()/svrCurTime，并把差值交给 startTimer(毫秒)。
 * 因此 time / endTime / hdEndTime 一律下发「绝对毫秒」字符串；activityOpenTimeData
 * 的 yuanzhengwaiyu_huodong endtime 是秒，需 *1000。
 *
 * 载荷不变量（protobufjs defaults:false，客户端 .some()/.sort()/.setData 不判空）：
 *  - QDInfo.awards / leiJiAwards 必须 >=1 行；state 恒 !=2 保持红点不亮；
 *    difday 必须能配上 WYHDSignData.id（兜底 1）。
 *  - ZhanLingPanel.list >=1 行；it2 !=1 保持红点不亮；period=1 配 WYHDPassData.type；
 *    status=0 让 nodeBuy 显示；time 为将来毫秒让 passOpen() 不提前关闭。
 *  - YzwyDayShiLianInfo.list >=1 行且 id 是 WYHDDailyDayData 的真实任务 id；
 *    status !=2、poolNum/weekIndex=0 保持红点不亮。
 *  - ZunxiangInfo.list >=1 行，intValue 配配置 id；intValue2=-1（未购）让红点不亮。
 */
import { readFileSync } from 'node:fs';
import { dailyDayKey } from '../task/dailytask.ts';
import { weekDayKey } from '../shop/shop.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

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

/** 活动结束绝对毫秒：yuanzhengwaiyu_huodong.endtime(秒)*1000，取不到给 now+7d。 */
function endMs(now = Date.now()): number {
  const row = readTable('activityOpenTimeData').find((r) => String(r.id ?? '') === 'yuanzhengwaiyu_huodong');
  const sec = Number(row?.endtime ?? 0);
  if (Number.isFinite(sec) && sec > 1e9) return sec * 1000;
  return now + 7 * 86400e3;
}

/** 解析表内 'tempId,count;...' 为 [tempId, count][]。 */
export function parseWyhdItems(raw: string | undefined): [string, number][] {
  if (!raw) return [];
  const out: [string, number][] = [];
  for (const part of String(raw).split(';')) {
    const [tidRaw, cntRaw] = part.split(',');
    const tid = (tidRaw ?? '').trim();
    const cnt = Number(cntRaw ?? 0);
    if (tid && Number.isFinite(cnt) && cnt > 0) out.push([tid, Math.trunc(cnt)]);
  }
  return out;
}

/** 表内整数列读取（空串/undefined 走默认值）。 */
function intOf(v: unknown, def: number): number {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

/** 1571 签到面板 QDInfo（第 131 轮起按玩家台账算 state：1 未达成 / 2 可领 / 3 已领）。 */
export function signPayload(p?: WyhdPlayer) {
  const days = readTable('WYHDSignData');
  const ids = days.map((r) => String(r.id ?? '')).filter((x) => x !== '');
  const difday = ids.includes('1') ? '1' : (ids[0] ?? '1');
  const st = p ? wyhdStateOf(p) : null;
  const login = signLoginDays();
  const awards = days.slice(0, 30).map((r, i) => {
    const day = intOf(r.day, i + 1) || i + 1;
    if (!st) return { qdIndex: day, state: 1 };
    const claimed = st.sign.includes(String(r.id ?? ''));
    return { qdIndex: day, state: claimed ? 3 : day <= login ? 2 : 1 };
  });
  const leiji = readTable('WYHDSignDayData').map((r, i) => {
    const id = String(r.id ?? '') || String(i + 1);
    const claimed = st ? st.signLei.includes(id) : false;
    return { id, state: claimed ? 3 : 1 };
  });
  return {
    loginDays: login,
    difday: Number(difday) || 1,
    awards: awards.length ? awards : [{ qdIndex: 1, state: 1 }],
    leiJiAwards: leiji.length ? leiji : [{ id: '1', state: 1 }],
    hdEndTime: String(endMs()),
  };
}

/** 1587 尊享状态 ZunxiangInfo（it=配置 id；intValue2=-1 未购，红点不亮）。 */
export function zunxiangPayload(raw: unknown) {
  const cfg = readTable('WYHDZunXiangData');
  const fallback = Number(cfg[0]?.id ?? 1) || 1;
  const v = Number(raw);
  const id = Number.isFinite(v) && v > 0 ? v : fallback;
  return { list: [{ strValue: '', intValue2: -1, intValue: id }] };
}
/* ------------------------------------------------------------------ *
 * 第 131 轮：WYHD 剩余 10 号（1572 / 1573 / 1574 / 1577 / 1578 /
 * 1581 / 1582 / 1583 / 1585 / 1588）—— 轻状态领取台账
 *
 * 客户端契约（client-hot 实读）：
 *  - 1572 IntStrMsg{intValue:0 每日签到 / 1 累计补签, strValue:天数或累计 id}
 *        -> IntStrs{id, strs:[奖励配置 id]}: WYHDSignDlg.getPanelReward 拿 strs 去
 *        WYHDSignData(或 WYHDSignDayData) 反查 item 弹奖励面板，然后重发 1571 刷新。
 *        注意 addEvent 监听器签名是 (code, body)，sendMsgCallBack 是 (body, code)。
 *  - 1573 IntMsg{it:0 每日礼包(WYHDGiftDayData) / 1 每周礼包(WYHDGiftWeekData)}
 *        -> GiftList{list[{intValue:已买次数, strValue:礼包配置 id}], str:距活动结束毫秒}
 *        客户端按 intValue 与配置 buyNum/currPrice 算 status，再 setData；str 直接交给 TimerComp.startTimer（按 ms 倒计时）。
 *  - 1574 IntStrMsg{intValue:礼包类型, strValue:礼包配置 id} -> IntMsg{it}
 *  - 1576 bodyless -> ZhanLingPanel（本轮开始按玩家台账算 it2/it3）
 *  - 1577 Int2Msg{it1:-1, it2:0 免费档 / 1 基金档} -> IntStrs{strs}
 *  - 1578 IntMsg{it:购买基金花费} -> ZhanLingPanel（买完基金立刻回最新面板）
 *  - 1581 IdMsg{str:任务 id} -> IdsMsg{strs}；1582 bodyless -> IdsMsg{strs}（周奖励）
 *  - 1583 IdMsg{str:冒险任务 id} -> IdMsg{str}
 *  - 1585 bodyless -> IntMsg{it:1 有可签 / 0 已签完}
 *  - 1588 IntMsg{it:尊享配置 id} -> IntMsg{it}
 *
 * 诚实边界（写进 docs）：本轮只做「协议 + 领取台账」，奖励**不发包**（不写背包、
 * 不加货币）；面板状态、已领标记、次数因此自洽，真正的发奖链路留待后续轮。
 * 战令等级 zlHyd 暂以玩家等级近似（真实战令经验曲线未拟合）。
 * ------------------------------------------------------------------ */

/** 玩家台账（store.ts 的 wyhd 字段），全部按需惰性初始化。 */
export interface WyhdState {
  sign: string[];
  signLei: string[];
  gift: Record<string, number>;
  giftDayKey?: string;
  giftWeekKey?: string;
  pass: string[];
  passFund: boolean;
  daily: string[];
  dailyWeek: boolean;
  adv: string[];
  zunId: string;
  /** batch28b：live 已发过奖的领取键（与台账平行的已付标记，供 migrate-28b-wyhd 跳过防双发）。 */
  paid28bPass?: string[];
  paid28bDaily?: string[];
  paid28bAdv?: string[];
  paid28bDailyWeek?: boolean;
}

export interface WyhdPlayer {
  lv?: number;
  money?: number;
  wyhd?: Partial<WyhdState>;
}

/** 取/建玩家台账（原地挂到玩家对象上，调用方负责 world.save()）。 */
export function wyhdStateOf(p: WyhdPlayer): WyhdState {
  const cur = (p.wyhd ?? {}) as Partial<WyhdState>;
  const st: WyhdState = {
    sign: Array.isArray(cur.sign) ? cur.sign : [],
    signLei: Array.isArray(cur.signLei) ? cur.signLei : [],
    gift: cur.gift && typeof cur.gift === 'object' ? cur.gift : {},
    giftDayKey: typeof cur.giftDayKey === 'string' ? cur.giftDayKey : undefined,
    giftWeekKey: typeof cur.giftWeekKey === 'string' ? cur.giftWeekKey : undefined,
    pass: Array.isArray(cur.pass) ? cur.pass : [],
    passFund: cur.passFund === true,
    daily: Array.isArray(cur.daily) ? cur.daily : [],
    dailyWeek: cur.dailyWeek === true,
    adv: Array.isArray(cur.adv) ? cur.adv : [],
    zunId: typeof cur.zunId === 'string' ? cur.zunId : '',
    paid28bPass: Array.isArray(cur.paid28bPass) ? cur.paid28bPass : [],
    paid28bDaily: Array.isArray(cur.paid28bDaily) ? cur.paid28bDaily : [],
    paid28bAdv: Array.isArray(cur.paid28bAdv) ? cur.paid28bAdv : [],
    paid28bDailyWeek: cur.paid28bDailyWeek === true,
  };
  p.wyhd = st;
  return st;
}

/** 签到每天可领（登录天数口径：本轮固定第 1 天起，loginDays 见 signPayload）。 */
function signLoginDays(): number {
  return 1;
}

/** WYHDSignData 行（id 字符串，day 数字，item 'tempId,count;...'）。 */
function signRows(): Row[] {
  return readTable('WYHDSignData');
}

function rowOfDay(day: number): Row | undefined {
  const rows = signRows();
  return rows.find((r) => intOf(r.day, -1) === day) ?? rows.find((r) => intOf(r.id, -1) === day);
}

/** 1572：领取（intValue 0 每日签到 / 1 累计补签）。返回 { id, strs } 与是否真的新领。 */
export function signClaimPayload(p: WyhdPlayer, dayRaw: unknown, isLeiRaw: unknown) {
  const st = wyhdStateOf(p);
  // 客户端 IntStrMsg{strValue: 天数或累计 id, intValue: 0 每日签到 / 1 累计补签}
  const day = intOf(dayRaw, 0);
  const isLei = intOf(isLeiRaw, 0) === 1;
  if (isLei) {
    const row = readTable('WYHDSignDayData').find((r) => intOf(r.id, -1) === day);
    const id = row ? String(row.id ?? '') : String(day);
    const first = !st.signLei.includes(id);
    if (first) st.signLei.push(id);
    const items = first ? parseWyhdItems(row?.item) : [];
    return { id: day, strs: [id], first, items };
  }
  const row = rowOfDay(day);
  const id = row ? String(row.id ?? '') : String(day);
  const valid = !st.sign.includes(id) && day > 0 && day <= signLoginDays() + 30;
  if (valid) st.sign.push(id);
  const items = valid ? parseWyhdItems(row?.item) : [];
  return { id: day, strs: [id], first: valid, items };
}

/** 1585：一键领取全部可领签到日（登录天数内、未领过）。 */
export function signAllPayload(p: WyhdPlayer) {
  const st = wyhdStateOf(p);
  const days = signLoginDays();
  let n = 0;
  const items: [string, number][] = [];
  for (const row of signRows().slice(0, Math.max(1, days))) {
    const id = String(row.id ?? '');
    if (!id || st.sign.includes(id)) continue;
    st.sign.push(id);
    items.push(...parseWyhdItems(row.item));
    n++;
  }
  return { it: n > 0 ? 1 : 0, count: n, items };
}

/** 按服务器本地 00:00 / 周一 00:00 重置每日/每周礼包已购次数。 */
function syncGiftPeriod(st: WyhdState, now = Date.now()) {
  const dk = dailyDayKey(now);
  const wk = weekDayKey(now);
  if (st.giftDayKey !== dk) {
    for (const k of Object.keys(st.gift)) {
      if (k.startsWith('0:')) delete st.gift[k];
    }
    st.giftDayKey = dk;
  }
  if (st.giftWeekKey !== wk) {
    for (const k of Object.keys(st.gift)) {
      if (k.startsWith('1:')) delete st.gift[k];
    }
    st.giftWeekKey = wk;
  }
}

/** 1573：礼包列表。type 0=每日(WYHDGiftDayData) / 1=每周(WYHDGiftWeekData)。 */
export function giftListPayload(p: WyhdPlayer, typeRaw: unknown, now = Date.now()) {
  const st = wyhdStateOf(p);
  syncGiftPeriod(st, now);
  const type = intOf(typeRaw as string | undefined, 0) === 1 ? 1 : 0;
  const rows = readTable(type === 1 ? 'WYHDGiftWeekData' : 'WYHDGiftDayData');
  const list = rows.map((r, i) => {
    const id = String(r.id ?? '') || String(i + 1);
    return { intValue: st.gift[type + ':' + id] ?? 0, strValue: id };
  });
  return {
    list: list.length ? list : [{ intValue: 0, strValue: '1' }],
    str: String(Math.max(0, endMs(now) - now)),
  };
}

/** 按 GiftData.id 反查 WYHD 日/周礼包行（客户端付费档经 RechargeManager.sendRechargeById 走 474/476）。 */
function wyhdGiftRowByGiftId(giftIdRaw: unknown): { type: number; row: Row } | null {
  const gid = String(giftIdRaw ?? '').trim();
  if (!gid) return null;
  for (const type of [0, 1] as const) {
    const rows = readTable(type === 1 ? 'WYHDGiftWeekData' : 'WYHDGiftDayData');
    const row = rows.find((r) => String(r.giftId ?? '') === gid);
    if (row) return { type, row };
  }
  return null;
}

/** 周期限购计数（474/476 的 rcSettle.giftBoughtOf 钩子）：未命中 WYHD 礼包返回 undefined。 */
export function giftBoughtByGiftId(p: WyhdPlayer, giftIdRaw: unknown, now = Date.now()): number | undefined {
  const hit = wyhdGiftRowByGiftId(giftIdRaw);
  if (!hit) return undefined;
  const st = wyhdStateOf(p);
  syncGiftPeriod(st, now);
  return st.gift[hit.type + ':' + String(hit.row.id ?? '')] ?? 0;
}

/** 付费档经 474/476 成功后记一次已购（调用方负责落盘）；未命中返回 undefined。 */
export function giftMarkPaidByGiftId(p: WyhdPlayer, giftIdRaw: unknown, now = Date.now()): number | undefined {
  const hit = wyhdGiftRowByGiftId(giftIdRaw);
  if (!hit) return undefined;
  const st = wyhdStateOf(p);
  syncGiftPeriod(st, now);
  const key = hit.type + ':' + String(hit.row.id ?? '');
  const n = (st.gift[key] ?? 0) + 1;
  st.gift[key] = n;
  return n;
}

/** AC-007：needSign 前置门槛（客户端 WYHDGiftDlg.needSignList/needSignId 原口径服务端化）。
 *  同 needSign 组仅「当前可买行」可买：未售罄（buyNum-bought>0，-1 不限购视为未售罄）行中 id 最大者
 *  ——needSignId 取组内 max(id)，needSignList 仅当 buyNum-bought>0 或 id==needSignId 时显示该行；
 *  故组内任一时刻至多一行可见、且须先买满当前可见行（id 从大到小依次解锁）才轮到下一行。
 *  无 needSign（空/0）不受限。handler 回负码拒绝、不写台账、不发奖。 */
export function giftBuyableId(rows: Row[], st: WyhdState, type: number, needSign: number): string {
  let best = '';
  for (const r of rows) {
    if (intOf(r.needSign, 0) !== needSign) continue;
    const id = String(r.id ?? '');
    const buyNum = intOf(r.buyNum, 1);
    const bought = st.gift[type + ':' + id] ?? 0;
    if (!(buyNum < 0 || bought < buyNum)) continue; // 已售罄不算
    if (!best || Number(id) > Number(best)) best = id;
  }
  return best;
}

/** 1574：领取/购买礼包（免费档及付费档点即发，记次数并返 awards）。AC-007：needSign 门槛校验。 */
export function giftBuyPayload(p: WyhdPlayer, typeRaw: unknown, giftIdRaw: unknown, now = Date.now()) {
  const st = wyhdStateOf(p);
  syncGiftPeriod(st, now);
  const type = intOf(typeRaw as string | undefined, 0) === 1 ? 1 : 0;
  const key = type + ':' + String(giftIdRaw ?? '');
  const rows = readTable(type === 1 ? 'WYHDGiftWeekData' : 'WYHDGiftDayData');
  const row = rows.find((r) => String(r.id ?? '') === String(giftIdRaw ?? ''));
  if (!row) return { it: 0, ok: false, reason: 'no-row', items: [] as [string, number][] };
  const buyNum = intOf(row.buyNum, 1);
  const got = st.gift[key] ?? 0;
  if (buyNum >= 0 && got >= buyNum) return { it: got, ok: false, reason: 'sold-out', items: [] as [string, number][] };
  const needSign = intOf(row.needSign, 0);
  if (needSign > 0 && giftBuyableId(rows, st, type, needSign) !== String(row.id ?? '')) {
    return { it: got, ok: false, reason: 'need-sign', items: [] as [string, number][] };
  }
  st.gift[key] = got + 1;
  const items = parseWyhdItems(row.awards);
  return { it: st.gift[key], ok: true, reason: '', items };
}

/** 战令等级近似：以玩家等级为进度（真实战令经验曲线未拟合）。 */
export function passLvOf(p: WyhdPlayer): number {
  const rows = passRows();
  const maxCond = rows.reduce((m, r) => Math.max(m, intOf(r.conditionPara, 0)), 0);
  return Math.min(maxCond, Math.max(0, intOf(String(p.lv ?? 0), 0)));
}

function passRows(): Row[] {
  return readTable('WYHDPassData').filter((r) => intOf(r.type, 1) === 1);
}

/** 1576 / 1578：战令面板。it2=免费档状态、it3=基金档状态（0 未达成 / 1 可领 / 2 已领）。 */
export function passPayload(p?: WyhdPlayer) {
  const rows = passRows();
  const lv = p ? passLvOf(p) : 0;
  const st = p ? wyhdStateOf(p) : null;
  const fund = st ? st.passFund : false;
  const list = rows.map((r, i) => {
    const id = intOf(r.id, i + 1);
    const cond = intOf(r.conditionPara, 0);
    const claimedFree = st ? st.pass.includes('0:' + id) : false;
    const claimedSuper = st ? st.pass.includes('1:' + id) : false;
    const it2 = claimedFree ? 2 : lv >= cond ? 1 : 0;
    const it3 = claimedSuper ? 2 : fund && lv >= cond ? 1 : 0;
    return { it1: id, it2, it3 };
  });
  return {
    status: fund ? 1 : 0,
    time: String(endMs()),
    zlHyd: lv,
    list: list.length ? list : [{ it1: 1, it2: 0, it3: 0 }],
    period: 1,
  };
}

/**
 * 1577：领取战令奖励（it1 保留 -1 语义，it2 0 免费档 / 1 基金档）。返回新领的配置 id 与奖励 items。
 * batch28b AC-001：items = 各新领档位的 rewards（免费档）/ superRewards（基金档）展开，
 * 由 handler 走 grantSignItems 真发奖（此前只记台账不发奖）。多档展开带重复 tempId，
 * 与 1585 signAllPayload 口径一致，handler 逐项入账等效。
 */
export function passClaimPayload(p: WyhdPlayer, it2Raw: unknown) {
  const st = wyhdStateOf(p);
  const track = intOf(it2Raw as string | undefined, 0) === 1 ? 1 : 0;
  if (track === 1 && !st.passFund) return { strs: [] as string[], items: [] as [string, number][] };
  const lv = passLvOf(p);
  const got: string[] = [];
  const items: [string, number][] = [];
  for (const r of passRows()) {
    const id = intOf(r.id, 0);
    const cond = intOf(r.conditionPara, 0);
    const key = track + ':' + id;
    if (lv < cond || st.pass.includes(key)) continue;
    st.pass.push(key);
    st.paid28bPass!.push(key);
    got.push(String(id));
    items.push(...parseWyhdItems(track === 1 ? r.superRewards : r.rewards));
  }
  return { strs: got, items };
}

/** 1578：购买战令基金（花费 it；成功后 status=1，基金档解锁）。 */
export function passBuyPayload(p: WyhdPlayer, costRaw: unknown) {
  const st = wyhdStateOf(p);
  if (st.passFund) return { ok: false, reason: 'bought', cost: 0, body: passPayload(p) };
  const cost = Math.max(0, intOf(costRaw as string | undefined, 0));
  const have = Math.max(0, intOf(String(p.money ?? 0), 0));
  if (cost > have) return { ok: false, reason: 'money', cost, body: passPayload(p) };
  p.money = have - cost;
  st.passFund = true;
  return { ok: true, reason: '', cost, body: passPayload(p) };
}

/** 1579：每日试炼（本轮按台账给 status：0 未完成 / 2 已领）。 */
export function dailyPayload(p?: WyhdPlayer) {
  const st = p ? wyhdStateOf(p) : null;
  const rows = readTable('WYHDDailyDayData');
  const list = rows.map((r, i) => {
    const id = String(r.id ?? '') || 'WY' + (i + 1);
    const claimed = st ? st.daily.includes(id) : false;
    return { id, status: claimed ? 2 : 0, list: [{ it1: 1, it2: 0 }] };
  });
  return {
    poolNum: 0,
    endTime: endMs(),
    list: list.length ? list : [{ id: 'WY001', status: 0, list: [{ it1: 1, it2: 0 }] }],
    weekIndex: st && st.dailyWeek ? 1 : 0,
    shareWeekReward: 0,
  };
}

/** 1581：领取日常任务奖励。batch28b AC-002：首次领取返 awards items 供真发奖，重复/未知返空。 */
export function dailyClaimPayload(p: WyhdPlayer, taskIdRaw: unknown) {
  const st = wyhdStateOf(p);
  const id = String(taskIdRaw ?? '');
  const row = readTable('WYHDDailyDayData').find((r) => String(r.id ?? '') === id);
  if (!row) return { strs: [] as string[], items: [] as [string, number][] };
  if (st.daily.includes(id)) return { strs: [id], items: [] as [string, number][] };
  st.daily.push(id);
  st.paid28bDaily!.push(id);
  return { strs: [id], items: parseWyhdItems(row.awards) };
}

/**
 * 1582：一键领取本周奖励（batch28b AC-003）。
 * 幂等门槛：st.dailyWeek 已为 true 时不再发奖（items 空），但 strs 仍按旧口径回
 * WYHDDailyDayData 任务 id 全集——客户端 upAwardWeek 按 strs 逐个查 WYHDDailyWeekData
 * 弹奖励面板，重复回全集只会重弹同一面板、不重复入包（items 空保证不重复发奖）。
 * 首次领取：dailyWeek 置 true，items = 全部 WYHDDailyWeekData.rewards 展开。
 */
export function dailyWeekPayload(p: WyhdPlayer) {
  const st = wyhdStateOf(p);
  const ids = readTable('WYHDDailyDayData').map((r) => String(r.id ?? '')).filter((x) => x !== '');
  const strs = ids.length ? ids : ['WY001'];
  if (st.dailyWeek) return { strs, items: [] as [string, number][] };
  st.dailyWeek = true;
  st.paid28bDailyWeek = true;
  const items: [string, number][] = [];
  for (const r of readTable('WYHDDailyWeekData')) items.push(...parseWyhdItems(r.rewards));
  return { strs, items };
}

/**
 * 1583：冒险任务领取（回 IdMsg，客户端只看 code）。batch28b AC-004：首次领取返奖励 items。
 * 列口径：客户端 getConfig 直接返回 WYHDAdventureData 行，showAwardList 读 `e.awards`
 * 展示、章节奖励行（每组首行）例外地 `a.awards=a.normalAward`（WYHDAdventureDlg.listInit）。
 * 实测全表 71 行：awards 非空 66 行、normalAward 非空 5 行且与 awards 互不重叠，
 * 故领取发奖 = awards（66 行任务）+ normalAward（5 行章节奖励行），两列合并即全表奖励面。
 */
export function advClaimPayload(p: WyhdPlayer, idRaw: unknown) {
  const st = wyhdStateOf(p);
  const id = String(idRaw ?? '');
  const row = readTable('WYHDAdventureData').find((r) => String(r.id ?? '') === id);
  if (!row || st.adv.includes(id)) return { str: id, items: [] as [string, number][] };
  st.adv.push(id);
  st.paid28bAdv!.push(id);
  return { strs: [id], str: id, items: [...parseWyhdItems(row.awards), ...parseWyhdItems(row.normalAward)] };
}

/** 1588：购买尊享（回 IntMsg；面板随后自己重发 1587 刷新）。 */
export function zunBuyPayload(p: WyhdPlayer, idRaw: unknown) {
  const st = wyhdStateOf(p);
  const id = String(idRaw ?? '') || String(readTable('WYHDZunXiangData')[0]?.id ?? '1');
  st.zunId = id;
  return { it: intOf(id, 1) };
}
