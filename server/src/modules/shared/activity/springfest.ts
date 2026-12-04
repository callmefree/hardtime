// 第 189 轮 Batch-B3a：春节族余项 744 兑换 / 756 礼物(第 3 页) / 757 礼物清单 / 761 传家宝。
//
// 客户端契约（全部实读过 client-hot 源码）：
//  744 SpringExchangeDlg + SpringBuyCountDlg
//      C2S_744 IntStrMsg{intValue=数量, strValue=SpringExchangeData.id}，两表都**没有** resp 类型
//      ⇒ 只能走 ackCode（0=成功 / -1=失败），成功后客户端自己再发 C2S_743 重拉面板。
//      价格口径：SpringExchangeData.currPrice × 数量，货币是 SpringConstData.exchangeCost = I0120058
//      （道具货币，走 0 号背包），**不是** 数值金币；currPrice=0 的免费档客户端直接发 intValue=buyNum。
//      面板数据在 S2C_743 NewYearInfo：huodongdata[{intValue=已买次数, strValue=兑换行 id}]、
//      ydcount=今日已兑换数（ConstantData.chunjieTodayMax 是上限，缺省 200）、ydAllcount=货币余额。
//  756 SpringNewGiftDlg（type==2 第 3 页）
//      C2S_756 只有 HOT 表有：req/resp 都是 IntStrMsg。intValue=whetherCirculate?1:0（客户端
//      'let t=null==a.whetherCirculate?0:1'），strValue=SpringGift3Data.id。客户端**不看**回调
//      （用 T.sendMsg，没有 callBack），刷新靠 S2C_755 Accepttask 单行回推（SpringManager.updateYuanJingData）。
//  757 SpringManager（initData 登录即发 C2S_757）+ SpringNewGiftDlg.showToggleType
//      两表都没有 req 类型 ⇒ decodeReq 恒 null；HOT 有 resp RobotAccepttask{repeated Accepttask robotTask}。
//      Accepttask{repeated Int2Msg list, int32 status, string id}：id=SpringGift3Data.id、status 1=未达标
//      2=可领 3=已领、list[0].it2=当前进度（客户端 formatStr(describe,...,it2)，it1 附带写目标值）。
//      **必须每行都带 list[0]**：客户端 renderItem 直接读 i.list[0].it2，空数组会抛异常。
//      id 必须是纯数字字符串——SpringManager.sortByStatusAndId 里做 t.id - e.id 的数值相减。
//  761 ChuanJiaBaoView
//      C2S_761 只有 HOT 表有：req IdMsg{str=部位 place}、resp IntStrMsg{intValue=新等级, strValue=place}。
//      NetClient 收到 code==0 就把 playerData.chuanJiaBaoData[place] 写成 intValue（等级），
//      所以响应里的等级必须是我们**真实落库**的等级，不能是"配置上限"之类的假值。
//      客户端按钮：lv==0 显示「解锁」、lv==1 显示「升级」、lv>=2 直接禁用（box_s.active = lv<2）。
//      阶梯配置 chuanJiaBaoUplvData（key='1'+place 起，16 行）：activateItem 为空表示该档免费。
//
// 诚实边界：
//  - 744 / 761 的数据源全部是本仓库已有的权威状态（道具背包 p.items、角色等级 p.lv、配置表），
//    所以是真结算，不做任何数值编造。
//  - 756 / 757 依赖「累计充值源晶（chunjie_huodong）」，本仓库没有任何充值流水台账
//    （与 server/src/labourday.ts:484 的 1763 同一条边界）。台账字段 p.spring.recharge 存在时
//    才真正求值；缺失时 757 仍然回完整结构（status 恒 1，保证客户端不炸），needsState=true，
//    756 一律 code=-1 —— 由 handler 打日志说明"充值流水未接"。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

interface Tbl { cols: Map<string, number>; rows: string[][]; }
const CACHE = new Map<string, Tbl>();
function table(name: string): Tbl {
  let t = CACHE.get(name);
  if (t) return t;
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8').split(NL);
    (lines[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为 0 行 */ }
  t = { cols, rows };
  CACHE.set(name, t);
  return t;
}
function at(t: Tbl, f: string[], k: string): string {
  const i = t.cols.get(k);
  return i === undefined ? '' : String(f[i] ?? '').trim();
}
function intOf(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

/* ==================== 通用：奖励行 / 货币归类 ==================== */

export interface SfAward { tempId: string; count: number; }

/** "I0030056,1;10004,10" -> [{tempId:'I0030056',count:1},{tempId:'10004',count:10}]（; 分隔，空段跳过） */
export function sfAwardsOf(raw: string): SfAward[] {
  const out: SfAward[] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const s = seg.trim();
    if (!s) continue;
    const cols = s.split(',');
    const id = String(cols[0] ?? '').trim();
    if (!id) continue;
    const n = intOf(cols[1], 1);
    if (n <= 0) continue;
    out.push({ tempId: id, count: n });
  }
  return out;
}

/** 数字奖励 id 的落账口径（与 server/src/index.ts:11789-11795、:7919 完全一致）。 */
export type SfGrantKind = 'item' | 'money' | 'gold' | 'huan' | 'exp' | 'skip';
export function sfGrantKind(tempId: string): SfGrantKind {
  const id = String(tempId ?? '').trim();
  if (!id) return 'skip';
  if (id === '10010') return 'exp';
  if (id === '10001' || id === '10002' || id === '10011') return 'money';
  if (id === '10003' || id === '10004') return 'gold';
  if (id === '10023') return 'huan';
  if (id.startsWith('I') || id.startsWith('E') || id.startsWith('SC')) return 'item';
  return 'skip';
}

/* ==================== 背包（bag=0）道具账 ==================== */

/** 0 号背包里某道具的数量（与 pushBag0 同口径：只看 bag=0）。 */
export function sfBagCount(p: any, tempId: string): number {
  if (!p || !Array.isArray(p.items)) return 0;
  let n = 0;
  for (const it of p.items) {
    if (it && it.tempId === tempId && (it.bag ?? 0) === 0) n += Math.max(0, intOf(it.count, 0));
  }
  return n;
}

/** 扣 0 号背包道具；不足返回 false 且不改动。 */
export function sfBagSpend(p: any, tempId: string, need: number): boolean {
  const n = Math.max(0, intOf(need, 0));
  if (n <= 0) return true;
  if (!p || !Array.isArray(p.items)) return false;
  if (sfBagCount(p, tempId) < n) return false;
  let left = n;
  for (const it of p.items) {
    if (left <= 0) break;
    if (!it || it.tempId !== tempId || (it.bag ?? 0) !== 0) continue;
    const take = Math.min(left, Math.max(0, intOf(it.count, 0)));
    it.count -= take;
    left -= take;
  }
  p.items = p.items.filter((it: any) => !(it && it.tempId === tempId && (it.bag ?? 0) === 0 && intOf(it.count, 0) <= 0));
  return true;
}

/* ==================== 配置：SpringConstData / ConstantData ==================== */

export function sfConst(key: string): string {
  const t = table('SpringConstData');
  const hit = t.rows.find((f) => at(t, f, 'key') === key);
  return hit ? at(t, hit, 'value') : '';
}

/** 兑换货币道具 id（SpringConstData.exchangeCost = I0120058）。 */
export function sfExchangeCurrency(): string {
  return sfConst('exchangeCost') || 'I0120058';
}

/** 今日兑换上限（ConstantData.chunjieTodayMax，缺表按 200）。 */
export function sfTodayMax(): number {
  const t = table('ConstantData');
  const hit = t.rows.find((f) => at(t, f, 'key') === 'chunjieTodayMax');
  const n = intOf(hit ? at(t, hit, 'value') : 0, 0);
  return n > 0 ? n : 200;
}

/* ==================== 配置：SpringExchangeData（744 / 743） ==================== */

export interface SfExchangeRow {
  id: string;
  /** 单价（兑换货币道具个数） */
  currPrice: number;
  /** 限购次数，-1=不限 */
  buyNum: number;
  awards: SfAward[];
  describe: string;
  verNum: number;
}

function exchangeRowOf(f: string[], t: Tbl): SfExchangeRow {
  return {
    id: at(t, f, 'id'),
    currPrice: Math.max(0, intOf(at(t, f, 'currPrice'), 0)),
    buyNum: intOf(at(t, f, 'buyNum'), -1),
    awards: sfAwardsOf(at(t, f, 'awards')),
    describe: at(t, f, 'describe'),
    verNum: intOf(at(t, f, 'verNum'), -1),
  };
}

export function sfExchangeRows(): SfExchangeRow[] {
  const t = table('SpringExchangeData');
  return t.rows.map((f) => exchangeRowOf(f, t)).filter((r) => !!r.id);
}
export function sfExchangeRowOf(idRaw: unknown): SfExchangeRow | undefined {
  const id = String(idRaw ?? '').trim();
  if (!id) return undefined;
  return sfExchangeRows().find((r) => r.id === id);
}

/* ==================== 配置：SpringGift3Data（756 / 757） ==================== */

export interface SfGiftRow {
  id: string;
  /** F_HdYuanjingRecharge（一次性）/ f_NewYuanjingLoopRecharge（循环） */
  cond: string;
  pars: string[];
  /** 1=循环礼包（客户端 showToggleType 会把它挪到最后） */
  cycle: number;
  awards: SfAward[];
  describe: string;
}

function giftRowOf(f: string[], t: Tbl): SfGiftRow {
  return {
    id: at(t, f, 'id'),
    cond: at(t, f, 'finishCondition'),
    pars: at(t, f, 'finishConditionPars').split(',').map((x) => x.trim()).filter(Boolean),
    cycle: intOf(at(t, f, 'whetherCirculate'), 0),
    awards: sfAwardsOf(at(t, f, 'awards')),
    describe: at(t, f, 'describe'),
  };
}

export function sfGiftRows(): SfGiftRow[] {
  const t = table('SpringGift3Data');
  return t.rows.map((f) => giftRowOf(f, t)).filter((r) => !!r.id);
}
export function sfGiftRowOf(idRaw: unknown): SfGiftRow | undefined {
  const id = String(idRaw ?? '').trim();
  if (!id) return undefined;
  return sfGiftRows().find((r) => r.id === id);
}

/** 一次性档的门槛（finishConditionPars 第 2 段，单位元）；解析不出来给 0。 */
export function sfGiftNeedOf(row: SfGiftRow): number {
  return Math.max(0, intOf(row.pars[1], 0));
}
/** 循环档：pars = [活动 key, 次数上限, 总额上限, 每档金额]。 */
export function sfGiftCycleOf(row: SfGiftRow): { maxTimes: number; cap: number; per: number } {
  return {
    maxTimes: Math.max(1, intOf(row.pars[1], 1)),
    cap: Math.max(0, intOf(row.pars[2], 0)),
    per: Math.max(1, intOf(row.pars[3], 1)),
  };
}

/* ==================== 配置：chuanJiaBaoData / chuanJiaBaoUplvData（761） ==================== */

export interface SfCjbRow { place: string; name: string; needLv: number; maxLv: number; isTouFang: number; obtainWay: string; }

export function sfCjbRows(): SfCjbRow[] {
  const t = table('chuanJiaBaoData');
  return t.rows.map((f) => ({
    place: at(t, f, 'place'),
    name: at(t, f, 'name'),
    needLv: intOf(at(t, f, 'needLv'), 0),
    maxLv: intOf(at(t, f, 'lv'), 0),
    isTouFang: intOf(at(t, f, 'isTouFang'), 0),
    obtainWay: at(t, f, 'obtainWay'),
  })).filter((r) => !!r.place);
}
export function sfCjbRowOf(placeRaw: unknown): SfCjbRow | undefined {
  const key = String(placeRaw ?? '').trim();
  if (!key) return undefined;
  return sfCjbRows().find((r) => r.place === key);
}

/** 传家宝等级上限：客户端 chuanJiaBaoData.lv 是部位等级（60），真正能升的档位只有 0→1→2。 */
export const SF_CJB_MAX_LV = 2;

/** 升到 nextLv 需要的激活道具（key='1'+place / '2'+place）；配置为空表示免费档。 */
export function sfCjbCostOf(placeRaw: unknown, nextLv: number): SfAward | null {
  const place = String(placeRaw ?? '').trim();
  if (!place) return null;
  const t = table('chuanJiaBaoUplvData');
  const key = String(Math.max(1, intOf(nextLv, 1))) + place;
  const hit = t.rows.find((f) => at(t, f, 'key') === key);
  if (!hit) return null;
  const rows = sfAwardsOf(at(t, hit, 'activateItem'));
  return rows.length ? rows[0] : null;
}

/* ==================== 玩家台账 p.spring ==================== */

export interface SfState {
  /** 自然日（UTC+8），跨日只清 dayCount，其余台账保留 */
  day: string;
  /** 当日已兑换件数（chunjieTodayMax 上限） */
  dayCount: number;
  /** 兑换行 id -> 已买次数 */
  exchange: Record<string, number>;
  /** 礼物 3 页 id -> 已领次数（一次性档 0/1，循环档 0..maxTimes） */
  gift3: Record<string, number>;
  /** 传家宝 place -> 等级（0/1/2） */
  cjb: Record<string, number>;
  /** 累计充值源晶（元）—— 本仓库没有充值流水，缺省 undefined 即"未接" */
  recharge?: number;
  /** 年兽捐献进度百分比（0..100，748 真扣真发，见 sfDonateApply） */
  nianDonate?: number;
}

export function sfDayKey(now = Date.now()): string {
  const d = new Date(now + 8 * 3600e3);
  return d.toISOString().slice(0, 10);
}

function numMap(raw: any): Record<string, number> {
  const out: Record<string, number> = {};
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(raw)) out[k] = Math.max(0, intOf(raw[k], 0));
  }
  return out;
}

/** 只读快照：跨日只把 dayCount 归零，不回写存档（面板读取不该改档）。 */
export function sfStateOf(p: any, now = Date.now()): SfState {
  const cur = (p && p.spring) || {};
  const day = sfDayKey(now);
  const same = String(cur.day ?? '') === day;
  const st: SfState = {
    day,
    dayCount: same ? Math.max(0, intOf(cur.dayCount, 0)) : 0,
    exchange: numMap(cur.exchange),
    gift3: numMap(cur.gift3),
    cjb: numMap(cur.cjb),
  };
  if (typeof cur.recharge === 'number' && Number.isFinite(cur.recharge)) st.recharge = Math.max(0, cur.recharge);
  if (typeof cur.nianDonate === 'number' && Number.isFinite(cur.nianDonate)) st.nianDonate = Math.max(0, Math.min(100, cur.nianDonate));
  return st;
}

/** 回写台账（只在真正结算成功后调用）。 */
export function sfStateSave(p: any, st: SfState): void {
  if (!p) return;
  const out: SfState = { day: st.day, dayCount: st.dayCount, exchange: st.exchange, gift3: st.gift3, cjb: st.cjb };
  if (st.recharge !== undefined) out.recharge = st.recharge;
  // 注意：sfStateSave 是按白名单重建 p.spring 的，任何新台账字段必须同时加进这里，
  // 否则下一次 744/756 结算就会把它整键抹掉（第 228 轮 nianDonate 就踩在这个坑上）。
  if (st.nianDonate !== undefined) out.nianDonate = st.nianDonate;
  p.spring = out;
}

/** 累计充值额：台账里没有就返回 undefined（=本仓库未接充值流水）。 */
export function sfRechargeOf(p: any): number | undefined {
  const v = p && p.spring ? p.spring.recharge : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.trunc(v)) : undefined;
}

/* ==================== 744 兑换 ==================== */

export interface SfExchangeQuote {
  ok: boolean;
  code: number;
  /** 拒绝原因（便于 handler 打日志） */
  reason?: 'no-player' | 'no-row' | 'bad-count' | 'sold-out' | 'over-limit' | 'day-limit' | 'no-money' | 'no-award';
  row?: SfExchangeRow;
  /** 实际结算件数 */
  count?: number;
  cost?: SfAward;
  /** 本次发放（未乘件数前的模板行 × 件数） */
  grants?: SfAward[];
  /** 限购剩余（-1=不限） */
  remain?: number;
  /** 今日剩余件数 */
  dayLeft?: number;
}

/** 只校验不落账：面板/失败分支都用它，保证失败的 744 不写脏存档。 */
export function sfExchangeQuote(p: any, idRaw: unknown, countRaw: unknown, now = Date.now()): SfExchangeQuote {
  if (!p) return { ok: false, code: -1, reason: 'no-player' };
  const row = sfExchangeRowOf(idRaw);
  if (!row) return { ok: false, code: -1, reason: 'no-row' };
  const st = sfStateOf(p, now);
  const bought = Math.max(0, intOf(st.exchange[row.id], 0));
  const remain = row.buyNum < 0 ? -1 : Math.max(0, row.buyNum - bought);
  const dayLeft = Math.max(0, sfTodayMax() - st.dayCount);
  const want = intOf(countRaw, 0);
  // 免费档客户端直接把 buyNum 当件数发（SpringExchangeDlg: currPrice==0 → intValue=V.buyNum），
  // 限量行照抄没问题；不限量行（buyNum=-1）客户端不会走这条，兜底按 1 件。
  let count = want;
  if (count <= 0 && row.currPrice === 0) count = row.buyNum > 0 ? row.buyNum : 1;
  if (count <= 0) return { ok: false, code: -1, reason: 'bad-count', row, remain, dayLeft };
  if (remain === 0) return { ok: false, code: -1, reason: 'sold-out', row, count, remain, dayLeft };
  if (remain > 0 && count > remain) return { ok: false, code: -1, reason: 'over-limit', row, count, remain, dayLeft };
  if (count > dayLeft) return { ok: false, code: -1, reason: 'day-limit', row, count, remain, dayLeft };
  if (!row.awards.length) return { ok: false, code: -1, reason: 'no-award', row, count, remain, dayLeft };
  const cost: SfAward = { tempId: sfExchangeCurrency(), count: row.currPrice * count };
  if (cost.count > 0 && sfBagCount(p, cost.tempId) < cost.count) {
    return { ok: false, code: -1, reason: 'no-money', row, count, cost, remain, dayLeft };
  }
  const grants = row.awards.map((a) => ({ tempId: a.tempId, count: a.count * count }));
  return { ok: true, code: 0, row, count, cost, grants, remain, dayLeft };
}

/** 744 结算：校验 → 扣货币 → 记台账。发货由 handler 按 grants 调 addItemToBag/pushAttrs。 */
export function sfExchangeApply(p: any, idRaw: unknown, countRaw: unknown, now = Date.now()): SfExchangeQuote {
  const q = sfExchangeQuote(p, idRaw, countRaw, now);
  if (!q.ok || !q.row || !q.count || !q.cost) return q;
  if (q.cost.count > 0 && !sfBagSpend(p, q.cost.tempId, q.cost.count)) {
    return { ...q, ok: false, code: -1, reason: 'no-money' };
  }
  const st = sfStateOf(p, now);
  // 跨日快照的 dayCount 已经是 0，直接累加即可
  st.dayCount += q.count;
  st.exchange[q.row.id] = Math.max(0, intOf(st.exchange[q.row.id], 0)) + q.count;
  sfStateSave(p, st);
  return { ...q, remain: q.row.buyNum < 0 ? -1 : Math.max(0, q.row.buyNum - st.exchange[q.row.id]), dayLeft: Math.max(0, sfTodayMax() - st.dayCount) };
}

/** 743 NewYearInfo：兑换面板全量数据（缺这条 744 买完客户端刷不出列表）。 */
export function sfNewYearInfo(p: any, now = Date.now()): { huodongdata: { intValue: number; strValue: string }[]; ydcount: number; ydAllcount: number } {
  const st = sfStateOf(p, now);
  return {
    huodongdata: sfExchangeRows().map((r) => ({ intValue: Math.max(0, intOf(st.exchange[r.id], 0)), strValue: r.id })),
    ydcount: st.dayCount,
    ydAllcount: sfBagCount(p, sfExchangeCurrency()),
  };
}

/* ==================== 757 礼物 3 页清单 / 756 领取 ==================== */

/** 客户端 status：1=未达标 2=可领 3=已领（SpringManager.onSetGift3Red 只认 2）。 */
export const SF_ST_TODO = 1;
export const SF_ST_CAN = 2;
export const SF_ST_DONE = 3;

export interface SfGiftStatus {
  /** Accepttask.id（SpringGift3Data.id，纯数字串） */
  id: string;
  status: number;
  /** list[0].it1 = 目标值 */
  it1: number;
  /** list[0].it2 = 当前进度（客户端 formatStr(describe,...,it2) 直接显示） */
  it2: number;
  /** 循环档总可领次数（一次性档恒 1） */
  total: number;
  /** 已领次数 */
  claimed: number;
}

/** 单行状态求值；progress=undefined 表示本仓库未接充值流水 → 恒判未达标（与 1763 同口径）。 */
export function sfGiftStatusOf(row: SfGiftRow, claimedRaw: unknown, progress: number | undefined): SfGiftStatus {
  const claimed = Math.max(0, intOf(claimedRaw, 0));
  if (row.cycle === 1) {
    const c = sfGiftCycleOf(row);
    const reached = progress === undefined ? 0 : Math.min(c.maxTimes, Math.floor(Math.min(progress, c.cap || progress) / c.per));
    const it2 = progress === undefined ? 0 : Math.min(progress, c.cap || progress) % c.per;
    let status = SF_ST_TODO;
    if (claimed >= c.maxTimes) status = SF_ST_DONE;
    else if (claimed < reached) status = SF_ST_CAN;
    return { id: row.id, status, it1: c.per, it2, total: c.maxTimes, claimed };
  }
  const need = sfGiftNeedOf(row);
  const status = claimed > 0 ? SF_ST_DONE : (progress !== undefined && progress >= need ? SF_ST_CAN : SF_ST_TODO);
  return { id: row.id, status, it1: need, it2: progress === undefined ? 0 : Math.min(progress, need), total: 1, claimed };
}

/** 757 面板：Accepttask 行必须带 list[0]（客户端 renderItem 直接读 i.list[0].it2）。 */
export function sfGiftView(p: any): SfGiftStatus[] {
  const st = sfStateOf(p);
  const progress = sfRechargeOf(p);
  return sfGiftRows().map((r) => sfGiftStatusOf(r, st.gift3[r.id], progress));
}

export function sfAccepttask(st: SfGiftStatus) {
  return { id: st.id, status: st.status, list: [{ it1: st.it1, it2: st.it2 }] };
}

export interface SfQuestList {
  ok: boolean;
  /** 充值流水未接（true 时 handler 打日志说明现状；结构照发，客户端才不会崩） */
  needsState: boolean;
  robotTask: ReturnType<typeof sfAccepttask>[];
}

export function sfQuestList757(p: any): SfQuestList {
  const rows = sfGiftView(p);
  const needsState = sfRechargeOf(p) === undefined;
  return { ok: !needsState, needsState, robotTask: rows.map(sfAccepttask) };
}

export interface SfGiftClaim {
  ok: boolean;
  code: number;
  reason?: 'no-player' | 'no-row' | 'need-target' | 'no-ledger' | 'not-ready' | 'max-times' | 'no-award';
  row?: SfGiftRow;
  /** 领取后该行的最新状态（handler 用它回推 S2C_755） */
  view?: SfGiftStatus;
  grants?: SfAward[];
  /** 循环档第几次领取 */
  times?: number;
}

/** 756 领取：只认 SpringGift3Data 里真实达标（status==2）的行。 */
export function sfGiftClaim756(p: any, idRaw: unknown, now = Date.now()): SfGiftClaim {
  if (!p) return { ok: false, code: -1, reason: 'no-player' };
  const row = sfGiftRowOf(idRaw);
  if (!row) return { ok: false, code: -1, reason: 'no-row' };
  const progress = sfRechargeOf(p);
  if (progress === undefined) return { ok: false, code: -1, reason: 'no-ledger', row };
  const st = sfStateOf(p, now);
  const view = sfGiftStatusOf(row, st.gift3[row.id], progress);
  if (view.status === SF_ST_DONE) {
    return { ok: false, code: -1, reason: row.cycle === 1 ? 'max-times' : 'not-ready', row, view };
  }
  if (view.status !== SF_ST_CAN) return { ok: false, code: -1, reason: 'not-ready', row, view };
  if (!row.awards.length) return { ok: false, code: -1, reason: 'no-award', row, view };
  const times = view.claimed + 1;
  st.gift3[row.id] = times;
  sfStateSave(p, st);
  const after = sfGiftStatusOf(row, times, progress);
  return { ok: true, code: 0, row, view: after, grants: row.awards.map((a) => ({ ...a })), times };
}

/* ==================== 761 传家宝 ==================== */

export interface SfCjbResult {
  ok: boolean;
  code: number;
  reason?: 'no-player' | 'no-place' | 'level' | 'max' | 'no-item' | 'bad-lv';
  place?: string;
  /** 结算后等级（= 响应 intValue） */
  lv?: number;
  cost?: SfAward | null;
  row?: SfCjbRow;
}

/** 761：解锁/升级一个部位。客户端只把响应里的 intValue 写成 chuanJiaBaoData[place]（等级）。 */
export function sfCjbUnlock(p: any, placeRaw: unknown, now = Date.now()): SfCjbResult {
  if (!p) return { ok: false, code: -1, reason: 'no-player' };
  const place = String(placeRaw ?? '').trim();
  const row = sfCjbRowOf(place);
  if (!row) return { ok: false, code: -1, reason: 'no-place' };
  const st = sfStateOf(p, now);
  const cur = Math.max(0, intOf(st.cjb[place], 0));
  if (cur >= SF_CJB_MAX_LV) return { ok: false, code: -1, reason: 'max', place, lv: cur, row };
  if (intOf(p.lv, 0) < row.needLv) return { ok: false, code: -1, reason: 'level', place, lv: cur, row };
  const next = cur + 1;
  const cost = sfCjbCostOf(place, next);
  if (cost && !sfBagSpend(p, cost.tempId, cost.count)) {
    return { ok: false, code: -1, reason: 'no-item', place, lv: cur, cost, row };
  }
  st.cjb[place] = next;
  sfStateSave(p, st);
  return { ok: true, code: 0, place, lv: next, cost, row };
}

/** S2C_761 IntStrMsg{intValue=等级, strValue=部位} */
export function sfCjbResp(place: string, lv: number): { intValue: number; strValue: string } {
  return { intValue: Math.max(0, intOf(lv, 0)), strValue: String(place) };
}

/** 表规模自检（探针用，避免配置缺表时静默通过）。 */
export function sfTableSizes(): { exchange: number; gift3: number; cjb: number; uplv: number } {
  return {
    exchange: sfExchangeRows().length,
    gift3: sfGiftRows().length,
    cjb: sfCjbRows().length,
    uplv: table('chuanJiaBaoUplvData').rows.length,
  };
}

/* ==================== 748 年兽捐献（SpringConstData 真值） ==================== */

export interface SfDonateQuote {
  ok: boolean;
  reason?: string;
  /** 本次捐献单位数（客户端只发 1 或 juanXianCostMax=20） */
  want: number;
  /** 消耗：juanXianCost 的单位价 × want */
  costTempId: string;
  costCount: number;
  /** 奖励：juanXianReward × want */
  grants: SfAward[];
  /** 捐献进度百分比（0..100） */
  percent: number;
}

/** SpringConstData：juanXianCost='I0120051,1' / juanXianCostMax=20 / juanXianReward='I0090165,1'。
 *  进度口径：每捐 1 个单位 = +1%，上限 100（本地设计值·非官方还原，官方公式不在仓库内）。 */
export function sfDonateQuote(p: any, countRaw: unknown): SfDonateQuote {
  const cost = String(sfConst('juanXianCost') || 'I0120051,1').split(',').map((s) => s.trim());
  const reward = String(sfConst('juanXianReward') || 'I0090165,1').split(',').map((s) => s.trim());
  const max = Math.max(1, intOf(sfConst('juanXianCostMax'), 20));
  const want = Math.min(max, Math.max(1, intOf(countRaw, 1)));
  const costTempId = cost[0] || 'I0120051';
  const costCount = Math.max(1, intOf(cost[1], 1)) * want;
  const grantTempId = reward[0] || 'I0090165';
  const grantCount = Math.max(1, intOf(reward[1], 1)) * want;
  const st = sfStateOf(p);
  const cur = Math.max(0, Math.min(100, intOf(st.nianDonate, 0)));
  const q: SfDonateQuote = {
    ok: true,
    want,
    costTempId,
    costCount,
    grants: [{ tempId: grantTempId, count: grantCount }],
    percent: Math.min(100, cur + want),
  };
  if (cur >= 100) { q.ok = false; q.reason = 'full'; }
  else if (sfBagCount(p, costTempId) < costCount) { q.ok = false; q.reason = 'insufficient'; }
  return q;
}

/** 真扣真发：扣 juanXianCost、发 juanXianReward、进度 +want（≤100），台账写 p.spring.nianDonate。 */
export function sfDonateApply(p: any, countRaw: unknown): SfDonateQuote {
  const q = sfDonateQuote(p, countRaw);
  if (!q.ok) return q;
  if (!sfBagSpend(p, q.costTempId, q.costCount)) return { ...q, ok: false, reason: 'insufficient' };
  const st = sfStateOf(p);
  st.nianDonate = q.percent;
  sfStateSave(p, st);
  return q;
}
