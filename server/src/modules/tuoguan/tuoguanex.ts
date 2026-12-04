/**
 * 第 189 轮 Batch-B2：托管 / 兑换 / 首充族（403 / 404 / 409 / 471 / 472 / 477 / 542）纯逻辑层。
 *
 * 设计约束（父代理指定）：
 *  1. 全部是纯函数：玩家状态、配置行、日键都由调用方显式传入，配置表只从 data/config 只读加载；
 *     不 import server/src/index.ts，也不碰全局 world / ctx / ws。
 *  2. 回包形状严格按 proto/gamepb.proto（OLD）与 proto/hot/gamepb.proto（HOT）核对，不臆造字段：
 *     GuaJiSet 只有 6 个字段（autoTransfer / autoBuyDrug / monsterId / mapId / gjPoint / jumpBossId），没有第 7 个。
 *  3. 配置表里没有的键（jingbiRate / jingPoRate / moNengJingPoRate / jingPoNum / jinbiNum / jingbiExchangeMax）
 *     一律不补：472 的 tab2 / tab3 只能守死，不许服务端编造汇率。
 *  4. 471 / 472 的请求在两表里不同形（OLD IntMsg / IntStrMsg，HOT Int2Msg / IntStr2Msg），
 *     所以本模块只导出与协议无关的语义函数，由 index.ts 的 handler 用 isHot() 分支解包后调用。
 *  5. 货币记账沿用仓库既有折中：10001/10002 -> p.money、10003/10004 -> p.gold，其余数字货币（10201/10202 …）
 *     落 p.wallets[<货币 id>]。客户端只从 netData（属性表）读这几个 key，所以 handler 必须把结果里的 attrs
 *     逐条 pushAttrs，推 ItemInfo 是无效动作；tab0（10003 -> 10004）因此在同一 p.gold 上塌陷成 no-op，
 *     结果用 collapsed=true 如实暴露，不假装扣两次。
 *
 * 客户端证据（本轮只读调研，路径见 /workspace/.tmp/r189/）：
 *  - TuoGuanGuaJiDlg.js:369-390 onGoClick：先改自己 playerData.tuoGuanSet 再 C2S_403；回调 code==0 && body
 *    就整体覆盖 tuoGuanSet，随后 C2S_402{it:0}；:361 进面板即 C2S_404。
 *  - TuoGuanBagDlg.js:186-196 getAllItems：C2S_409{it: nodeFenJieSel.active?1:0}，回调只判
 *    code==0 && body.items.length>0 才 showRewardPanel(body.items)。
 *  - BZuanExchangeDlg.js:155-226：ConstantData.huobiduihuan 三行 1:1，请求 it1=tab(0..2)、it2=数量。
 *  - DianJinDlg.js:440-493：C2S_472{intValue,strValue,strValue2}；tab0 普通 intValue=次数、strValue=''；
 *    广告分支 intValue=0 + strValue=adToken（服务端无从验证 ⇒ 拒绝）；付费按钮 intValue=1、strValue=''。
 *  - NetClient S2C_472：playerData.djCount = resp.smDjCount，用于 DianjinCostData[djCount+1] 查表，
 *    所以 resp.smDjCount 必须是「今日已付费次数」，resp.djCount 是免费计数（落 playerData.djFreeCount）。
 *  - ShouChongDlg.js:339-355：C2S_477{intValue,strValue}，奖励列表来自客户端本地 GiftData 预览，
 *    服务端只需要如实 ack（真发奖依赖支付 SDK，本仓库没有支付通道）。
 *  - MTClueDialogueDlg.js:151-171：C2S_542{str:thingId}，无回调、无 S2C_542 消费者 ⇒ echo + 合法性校验即可。
 */
import { readFileSync } from 'node:fs';

/** 配置表分隔符：反引号（与 server/src/tuoguan.ts 同款约定）。 */
const SEP = String.fromCharCode(96);

type CfgRow = Record<string, string>;

const cfgCache = new Map<string, CfgRow[]>();

/** 读 data/config/<name>：第 0 行表头、第 1 行类型声明、第 2 行起数据；读失败返回空表。 */
function cfgRows(name: string): CfgRow[] {
  const hit = cfgCache.get(name);
  if (hit) return hit;
  let rows: CfgRow[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name, import.meta.url).pathname, 'utf8').replace(/\r/g, '');
    const all = txt.split('\n').filter((l) => l.length > 0);
    const head = (all[0] ?? '').split(SEP);
    rows = all.slice(2).map((l) => {
      const c = l.split(SEP);
      const o: CfgRow = {};
      head.forEach((h, i) => {
        o[h] = c[i] ?? '';
      });
      return o;
    });
  } catch {
    rows = [];
  }
  cfgCache.set(name, rows);
  return rows;
}

function teInt(v: unknown, def: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : def;
}

function teStrArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const s = (typeof x === 'string' ? x : String(x ?? '')).trim();
    if (s) out.push(s);
  }
  return out;
}

/* ==================== 配置表读取（只读、带缓存） ==================== */

/** ConstantData 单键原文（key/value 两列），未命中返回空串。 */
export function teConstant(key: string): string {
  const row = cfgRows('ConstantData.txt').find((r) => String(r.key ?? '').trim() === key);
  return String(row?.value ?? '').trim();
}

export function teConstantNum(key: string, def: number): number {
  return teInt(teConstant(key), def);
}

export interface TeCostRow {
  times: number;
  cost: number;
}

/** 472 付费档位表：DianjinCostData.txt（times 取 `times`，金币消耗取 `cost`）。 */
export function teCostRows(): TeCostRow[] {
  return cfgRows('DianjinCostData.txt')
    .map((r) => ({ times: teInt(r.times, 0), cost: teInt(r.cost, -1) }))
    .filter((r) => r.times > 0);
}

/** 档位 -> 金币消耗；缺档返回 -1（调用方必须按「查不到就拒绝」处理，不许兜底成 0 免费）。 */
export function teCostOf(level: number, rows: TeCostRow[] = teCostRows()): number {
  const hit = rows.find((r) => r.times === teInt(level, -1));
  return hit ? hit.cost : -1;
}

export interface TeExchangeRow {
  /** 客户端 tab 下标（0 起），与 huobiduihuan 的行顺序一致。 */
  tab: number;
  /** 扣哪种货币/虚拟道具 id。 */
  from: number;
  /** 加哪种货币/虚拟道具 id。 */
  to: number;
  /** 配置第三列，仅用于客户端显示 '1:rate'；实际加减恒为 1:1。 */
  rate: number;
  raw: string;
}

/** ConstantData.huobiduihuan = 10003,10004,1;10201,10003,1;10201,10202,1（三行，全 1:1）。 */
export function teExchangeRows(raw?: string): TeExchangeRow[] {
  const txt = raw === undefined ? teConstant('huobiduihuan') : String(raw);
  const out: TeExchangeRow[] = [];
  for (const seg of txt.split(';')) {
    if (!seg.trim()) continue;
    const c = seg.split(',').map((s) => Number(s.trim()));
    if (c.length < 2 || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
    out.push({
      tab: out.length,
      from: Math.floor(c[0]),
      to: Math.floor(c[1]),
      rate: Number.isFinite(c[2]) && c[2] > 0 ? Math.floor(c[2]) : 1,
      raw: seg.trim(),
    });
  }
  return out;
}

/** 便于 unit 检查：本模块实际读到的表规模。 */
export function teTableSizes(): Record<string, number> {
  return {
    constant: cfgRows('ConstantData.txt').length,
    dianjinCost: cfgRows('DianjinCostData.txt').length,
    advert: cfgRows('advertData.txt').length,
    gift: cfgRows('GiftData.txt').length,
    clue: cfgRows('MTJiJieSearchForCluesData.txt').length,
    exchangeRows: teExchangeRows().length,
  };
}

/* ==================== 货币 / 背包 ==================== */

/**
 * 货币记在哪：
 *  - 10001 / 10002 -> p.money、10003 / 10004 -> p.gold（仓库既有折中，见 guild.ts:125 DONATE_CURRENCY、
 *    index.ts:6270、chenshan.ts:317）；
 *  - 其余数字货币（10201 / 10202 …）走 p.wallets[<货币 id>]。
 *    注意客户端 BZuanExchangeDlg 读的是 getPlayerValue(net_yuanshengCoin=10201) —— 它们是「属性 key」，
 *    由 S2C_11 attrs 通道下发，不是 ItemInfo 入包；本仓库目前没有任何 10201/10202 的产出通道，
 *    所以 p.wallets 缺省为空（余额 0），不许编造。
 */
export type TeCurField = 'money' | 'gold' | 'wallet';

export function teCurField(cur: number): TeCurField {
  const id = teInt(cur, -1);
  if (id === 10001 || id === 10002) return 'money';
  if (id === 10003 || id === 10004) return 'gold';
  return 'wallet';
}

/** p.wallets 归一化：只认普通对象，键统一转字符串、值统一转数字；缺省空对象。 */
export function teWalletOf(p: unknown): Record<string, number> {
  const w = (p as any)?.wallets;
  const out: Record<string, number> = {};
  if (!w || typeof w !== 'object' || Array.isArray(w)) return out;
  for (const k of Object.keys(w)) out[String(k)] = teInt((w as any)[k], 0);
  return out;
}

/** 托管背包 bag 下标：ItemIndex.tuoguan = 7（client-hot/ItemConst.ts）。 */
export const TE_TUOGUAN_BAG = 7;

function teBags(p: unknown): any[] {
  const items = (p as any)?.items;
  return Array.isArray(items) ? items : [];
}

export function teBalance(p: unknown, cur: number): number {
  const f = teCurField(cur);
  if (f === 'money') return Math.max(0, teInt((p as any)?.money, 0));
  if (f === 'gold') return Math.max(0, teInt((p as any)?.gold, 0));
  return Math.max(0, teInt(teWalletOf(p)[String(teInt(cur, 0))], 0));
}

/** 扣减货币：money/gold 走玩家字段，其余扣 p.wallets[<货币 id>]（不就地改入参）。 */
function teSubCur(p: any, cur: number, amt: number): { ok: boolean; p: any } {
  const f = teCurField(cur);
  if (f === 'money') {
    const has = teInt(p?.money, 0);
    return has < amt ? { ok: false, p } : { ok: true, p: { ...p, money: has - amt } };
  }
  if (f === 'gold') {
    const has = teInt(p?.gold, 0);
    return has < amt ? { ok: false, p } : { ok: true, p: { ...p, gold: has - amt } };
  }
  const key = String(teInt(cur, 0));
  const wallets = { ...teWalletOf(p) };
  const has = teInt(wallets[key], 0);
  if (has < amt) return { ok: false, p };
  wallets[key] = has - amt;
  return { ok: true, p: { ...p, wallets } };
}

/** 发放货币：money/gold 加字段，其余加进 p.wallets[<货币 id>]（客户端从 netData 读，不入包）。 */
function teAddCur(p: any, cur: number, amt: number): { p: any } {
  const f = teCurField(cur);
  if (f === 'money') return { p: { ...p, money: teInt(p?.money, 0) + amt } };
  if (f === 'gold') return { p: { ...p, gold: teInt(p?.gold, 0) + amt } };
  const key = String(teInt(cur, 0));
  const wallets = { ...teWalletOf(p) };
  wallets[key] = teInt(wallets[key], 0) + amt;
  return { p: { ...p, wallets } };
}

/* ==================== 403 / 404：托管挂机设置 GuaJiSet ==================== */

/** GuaJiSet 的全部字段（proto/gamepb.proto:1236-1243 == proto/hot/gamepb.proto:1523-1530，只有这 6 个）。 */
export const TE_GUJISET_FIELDS = ['autoTransfer', 'autoBuyDrug', 'monsterId', 'mapId', 'gjPoint', 'jumpBossId'] as const;

export interface TeGuaJiSet {
  autoTransfer: number;
  autoBuyDrug: number;
  monsterId: string[];
  mapId: string;
  gjPoint: { it1: number; it2: number };
  jumpBossId: string[];
}

function teMapOf(p: any): string {
  return String(p?.mapId ?? p?.playerData?.mapId ?? p?.curMapId ?? '').trim();
}

/**
 * 把任意来源的 guajiSet 补成完整 GuaJiSet（403 回包 / 404 guajiSet 字段共用）：
 *  - autoTransfer / autoBuyDrug 缺省 0：proto3 int32 缺省即 0，客户端 onGoClick 自己会写成 1，服务端不代填；
 *  - monsterId / jumpBossId 缺省 []：AIManager 对它们直接 .sort() / .indexOf / .push，undefined 必崩；
 *  - gjPoint 缺省 {it1:0, it2:0}：AIManager 读 tuoGuanSet.gjPoint.it1 / .it2；
 *  - mapId 缺省取玩家当前图（p.mapId / p.curMapId），都没有则空串（客户端只会打「丢失关机托管 mapId」日志，不崩）。
 */
export function teNormalizeSet(src: any, p?: any): TeGuaJiSet {
  const o = src && typeof src === 'object' ? src : {};
  const gp = o.gjPoint && typeof o.gjPoint === 'object' ? o.gjPoint : {};
  const mapRaw = typeof o.mapId === 'string' ? o.mapId.trim() : '';
  return {
    autoTransfer: teInt(o.autoTransfer, 0),
    autoBuyDrug: teInt(o.autoBuyDrug, 0),
    monsterId: teStrArr(o.monsterId),
    mapId: mapRaw || teMapOf(p),
    gjPoint: { it1: teInt(gp.it1, 0), it2: teInt(gp.it2, 0) },
    jumpBossId: teStrArr(o.jumpBossId),
  };
}

/** 玩家当前生效的 GuaJiSet：p.tuoGuanSet 优先，从未设置过则返回带默认值的完整对象（不是 {}）。 */
export function teSetOf(p: any): TeGuaJiSet {
  const src = p?.tuoGuanSet ?? p?.playerData?.tuoGuanSet ?? null;
  return teNormalizeSet(src, p);
}

export interface TeApplyResult {
  ok: boolean;
  /** ok 时的原因码：'ok' / 'no-player' / 'bad-body'。 */
  reason: string;
  /** 合并后的完整 GuaJiSet（即使 ok=false 也给出可用的兜底值）。 */
  set: TeGuaJiSet;
  /** 合并后新的玩家记录（不就地修改入参）。 */
  state: any;
}

/**
 * 403 保存挂机设置：把客户端整包 body 合并进 state.tuoGuanSet。
 *  - 客户端原值优先：body 显式给出的字段（含空数组）直接采用，不给就沿用服务端旧值；
 *  - 不伪造 gjPoint：body 自带 gjPoint 就逐个取（缺的子字段按 proto 走 0），body 没带才沿用旧坐标；
 *  - body.mapId 为空串时保留旧值（空 mapId 会让托管落不到图，客户端只会打警告日志）。
 */
export function teApplySet(state: any, body: any): TeApplyResult {
  const base = teSetOf(state);
  if (!state || typeof state !== 'object') return { ok: false, reason: 'no-player', set: base, state };
  if (!body || typeof body !== 'object') return { ok: false, reason: 'bad-body', set: base, state };
  const has = (k: string): boolean => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined && body[k] !== null;
  const mapRaw = has('mapId') && typeof body.mapId === 'string' ? body.mapId.trim() : '';
  const set: TeGuaJiSet = {
    autoTransfer: has('autoTransfer') ? teInt(body.autoTransfer, 0) : base.autoTransfer,
    autoBuyDrug: has('autoBuyDrug') ? teInt(body.autoBuyDrug, 0) : base.autoBuyDrug,
    monsterId: has('monsterId') ? teStrArr(body.monsterId) : base.monsterId,
    mapId: mapRaw || base.mapId || teMapOf(state),
    gjPoint: has('gjPoint')
      ? { it1: teInt((body.gjPoint as any)?.it1, 0), it2: teInt((body.gjPoint as any)?.it2, 0) }
      : base.gjPoint,
    jumpBossId: has('jumpBossId') ? teStrArr(body.jumpBossId) : base.jumpBossId,
  };
  return { ok: true, reason: 'ok', set, state: { ...state, tuoGuanSet: set } };
}

export interface TeGuaJiInfo {
  status: number;
  items: any[];
  logs: any[];
  startTime: string;
  logtj: any;
  mapId: string;
  leftTime: string;
  guajiSet: TeGuaJiSet;
}

/**
 * 404 回包 GuaJiInfoResp：guajiSet 必须是完整 GuaJiSet，不能是 {}。
 * 原来的 guajiSet:{} 会让客户端把 tuoGuanSet 覆盖成空对象，随后 AIManager 读
 * monsterId 得到 undefined 直接崩（.sort / .indexOf 全部炸）。
 */
export function teGuaJiInfoResp(set: any, opts: { now?: number; mapId?: string; status?: number; player?: any } = {}): TeGuaJiInfo {
  const gs = teNormalizeSet(set, opts.player);
  const mapId = gs.mapId || String(opts.mapId ?? '').trim() || teMapOf(opts.player) || 'm1001';
  return {
    status: teInt(opts.status, 0),
    items: [],
    logs: [],
    startTime: String(opts.now === undefined ? Date.now() : opts.now),
    logtj: {},
    mapId,
    leftTime: '0',
    guajiSet: gs,
  };
}

/* ==================== 409：托管背包 / 挂机奖励列表 ItemsResp ==================== */

export interface TeItemsResp {
  weidu: number;
  items: Array<{ tempId: string; uuid: string; count: number }>;
}

/**
 * 409 回包 ItemsResp{weidu, items}：只取托管背包（bag 7）里 count>0 的物品。
 * 客户端只判 code==0 && body.items.length>0 才 showRewardPanel(body.items)，空数组是安全的，
 * 不需要放占位物品（占位会凭空多出一格假奖励）。
 * it===1 是客户端的「分解筛选」页签，只在调用方显式给了 isEquip 判定时才过滤，否则如实回全部。
 */
export function teBagItems(state: any, p: any, it: number = 0, isEquip?: (tempId: string) => boolean): TeItemsResp {
  const pl = p ?? state;
  const wantEquip = teInt(it, 0) === 1 && typeof isEquip === 'function';
  const items: TeItemsResp['items'] = [];
  for (const rec of teBags(pl)) {
    if (teInt(rec?.bag, 0) !== TE_TUOGUAN_BAG) continue;
    const count = teInt(rec?.count, 0);
    if (count <= 0) continue;
    const tempId = String(rec?.tempId ?? '').trim();
    if (!tempId) continue;
    if (wantEquip && !(isEquip as (t: string) => boolean)(tempId)) continue;
    items.push({ tempId, uuid: String(rec?.uuid ?? ''), count });
  }
  return { weidu: items.length > 0 ? 1 : 0, items };
}

/* ==================== 471：BZuan 兑换 ==================== */

export interface TeBZuanResult {
  ok: boolean;
  /** 'ok' / 'no-player' / 'bad-tab' / 'bad-amount' / 'insufficient'。 */
  reason: string;
  state: any;
  tab: number;
  from: number;
  to: number;
  amount: number;
  rate: number;
  /** true = from/to 落在同一个余额字段（10003 -> 10004 在本仓库都是 p.gold），算术上是 no-op，不许假装扣两次。 */
  collapsed: boolean;
  fromLeft: number;
  toLeft: number;
  /** 兑换后应推给客户端的属性：[{key:from,value:fromLeft},{key:to,value:toLeft}]：客户端只从 netData 读 10003/10004/10201/10202。 */
  attrs: { key: number; value: string }[];
}

/**
 * 471 BZuan 兑换：按 ConstantData.huobiduihuan 的 tab 行，扣 from、加 to，恒 1:1。
 * 客户端 BZuanExchangeDlg 的加减运算本来就是 1:1（配置第三列只用于显示 '1:rate'），
 * 所以这里也按 1:1 结算，rate 只在回包里带出配置原值供日志比对。
 * 记账位置见 teCurField：10003/10004 落 p.gold（tab0 因此塌陷成 no-op），10201/10202 落 p.wallets[id]。
 * 客户端只从 netData 读这几个 key（GlobalData.getPlayerValue），所以 handler 必须把返回的 attrs 逐条 pushAttrs，
 * 推物品是不会被看到的。注意本仓库没有任何 10201/10202 的产出通道 ⇒ tab1/tab2 在现网数据下必然 insufficient，
 * 这是如实拒绝，不是编造余额。
 */
export function teBZuanExchange(state: any, tab: number, amount: number): TeBZuanResult {
  const rows = teExchangeRows();
  const t = teInt(tab, -1);
  const amt = teInt(amount, 0);
  const fail = (reason: string, extra: Partial<TeBZuanResult> = {}): TeBZuanResult => ({
    ok: false,
    reason,
    state,
    tab: t,
    from: extra.from ?? 0,
    to: extra.to ?? 0,
    amount: extra.amount ?? 0,
    rate: extra.rate ?? 1,
    collapsed: extra.collapsed ?? false,
    fromLeft: extra.fromLeft ?? 0,
    toLeft: extra.toLeft ?? 0,
    attrs: extra.attrs ?? [],
  });
  if (!state || typeof state !== 'object') return fail('no-player');
  // 客户端只有 0..2 三个页签；配置行不足时同样按实际行数守死（不许越界取行）。
  if (t < 0 || t > 2 || t >= rows.length) return fail('bad-tab');
  const row = rows[t];
  if (amt <= 0) return fail('bad-amount', { from: row.from, to: row.to, rate: row.rate });
  // 同一个余额字段且（不是 wallets，或本来就是同一个货币 id）才算塌陷：tab0 gold->gold 真塌陷；tab2 wallet 10201->10202 是两个不同键，不算。
  const fFrom = teCurField(row.from);
  const fTo = teCurField(row.to);
  const collapsed = fFrom === fTo && (fFrom !== 'wallet' || teInt(row.from, 0) === teInt(row.to, 0));
  const bal = teBalance(state, row.from);
  const head = { from: row.from, to: row.to, rate: row.rate, amount: amt, collapsed };
  if (bal < amt) return fail('insufficient', { ...head, fromLeft: bal });
  const sub = teSubCur(state, row.from, amt);
  if (!sub.ok) return fail('insufficient', { ...head, fromLeft: bal });
  const added = teAddCur(sub.p, row.to, amt);
  const fromLeft = teBalance(added.p, row.from);
  const toLeft = teBalance(added.p, row.to);
  return {
    ok: true,
    reason: 'ok',
    state: added.p,
    tab: t,
    from: row.from,
    to: row.to,
    amount: amt,
    rate: row.rate,
    collapsed,
    fromLeft,
    toLeft,
    attrs: [
      { key: row.from, value: String(fromLeft) },
      { key: row.to, value: String(toLeft) },
    ],
  };
}

/* ==================== 472：点金 DianJin（只做 tab0 免费 / 付费） ==================== */

export interface TeDianJinState {
  /** 日键：new Date(now).toISOString().slice(0, 10)（仓库既有惯例，见 tbc.ts / smzb.ts）。 */
  dayKey: string;
  /** 今日已用免费次数。 */
  freeUsed: number;
  /** 今日已付费次数（DianjinCostData 的查表依据）。 */
  paidUsed: number;
  /** 今日已看广告次数（广告分支本模块不实现，只记账位）。 */
  adUsed: number;
}

/** 取今日点金台账：跨日自动清零（不就地改 state，返回值总是全新的对象）。 */
export function teDianJinStateOf(state: any, dayKey: string): TeDianJinState {
  const key = String(dayKey ?? '');
  const cur = state?.dianjin;
  if (cur && typeof cur === 'object' && String(cur.dayKey ?? '') === key) {
    return {
      dayKey: key,
      freeUsed: Math.max(0, teInt(cur.freeUsed, 0)),
      paidUsed: Math.max(0, teInt(cur.paidUsed, 0)),
      adUsed: Math.max(0, teInt(cur.adUsed, 0)),
    };
  }
  return { dayKey: key, freeUsed: 0, paidUsed: 0, adUsed: 0 };
}

export interface TeDianJinResult {
  ok: boolean;
  /** 'ok-free' / 'ok-paid' / 'no-player' / 'limit' / 'no-cost-row' / 'no-gold'。 */
  reason: string;
  state: any;
  /** 本次实际发放的绑定金（item 10002，本仓库落 p.money）数量；拒绝时 0。 */
  count: number;
  /** 本次消耗的 DianjinCostData 档位（times）；免费次数内为 0。 */
  level: number;
  /** 本次扣的金币；免费次数内为 0。 */
  cost: number;
  /** true = 走的是每天免费的 DJFreeNum 次数。 */
  free: boolean;
  beiLv: number;
  freeUsed: number;
  paidUsed: number;
  adUsed: number;
  freeLeft: number;
  totalUsed: number;
  freeNum: number;
  maxNum: number;
  /** == freeUsed（BindMoneyInfo.djCount，客户端落 playerData.djFreeCount）。 */
  djCount: number;
  /** == paidUsed（BindMoneyInfo.smDjCount，客户端落 playerData.djCount，即 DianjinCostData 查表键）。 */
  smDjCount: number;
  /** == adUsed。 */
  djAdCount: number;
  bindMoneyInfo: {
    count: number;
    beiLv: number;
    djAdCount: number;
    djCount: number;
    smDjCount: number;
    daySpiritCount: number;
    dayMoneyCount: number;
  };
}

/**
 * 472 tab0 单次点金：免费次数优先，其次按 DianjinCostData 付费。
 *  - 每日重置：state.dianjin.dayKey != dayKey 即清零（免费、付费分别计数）；
 *  - 免费段：freeUsed < freeNum 时 cost=0、count=base*beiLv；
 *  - 付费段：level = paidUsed+1，cost 取 costRows 里 times===level 的行；缺档直接拒绝（不许编造 0 元档）；
 *  - 上限：freeUsed+paidUsed >= maxNum 直接拒绝；
 *  - 基础数量/倍率由调用方传入（ConstantData 没有 jinbiNum 之类数量键，默认 1，不编造）。
 * 金额直接记进返回的 state（10002 按仓库惯例落 p.money），handler 只需 pushAttrs，不要再调 grantFwItem 免得双发。
 */
export function teDianJinFree(
  state: any,
  dayKey: string,
  costRows: TeCostRow[],
  freeNum: number,
  maxNum: number,
  opts: { baseCount?: number; beiLv?: number; daySpiritCount?: number; dayMoneyCount?: number } = {},
): TeDianJinResult {
  const st0 = teDianJinStateOf(state, dayKey);
  const fn = Math.max(0, teInt(freeNum, 0));
  const mx = Math.max(0, teInt(maxNum, 0));
  const baseCount = Math.max(0, teInt(opts.baseCount === undefined ? 1 : opts.baseCount, 0));
  const beiLv = Math.max(1, teInt(opts.beiLv === undefined ? 1 : opts.beiLv, 1));
  const rows = Array.isArray(costRows) ? costRows : [];
  const daySpiritCount = teInt(opts.daySpiritCount, 0);
  const dayMoneyCount = teInt(opts.dayMoneyCount, 0);
  const mk = (
    ok: boolean,
    reason: string,
    st: TeDianJinState,
    nextState: any,
    count: number,
    level: number,
    cost: number,
    free: boolean,
  ): TeDianJinResult => {
    const freeLeft = Math.max(0, fn - st.freeUsed);
    return {
      ok,
      reason,
      state: nextState,
      count,
      level,
      cost,
      free,
      beiLv,
      freeUsed: st.freeUsed,
      paidUsed: st.paidUsed,
      adUsed: st.adUsed,
      freeLeft,
      totalUsed: st.freeUsed + st.paidUsed,
      freeNum: fn,
      maxNum: mx,
      djCount: st.freeUsed,
      smDjCount: st.paidUsed,
      djAdCount: st.adUsed,
      bindMoneyInfo: {
        count,
        beiLv,
        djAdCount: st.adUsed,
        djCount: st.freeUsed,
        smDjCount: st.paidUsed,
        daySpiritCount,
        dayMoneyCount,
      },
    };
  };
  if (!state || typeof state !== 'object') return mk(false, 'no-player', st0, state, 0, 0, 0, false);
  if (mx > 0 && st0.freeUsed + st0.paidUsed >= mx) return mk(false, 'limit', st0, state, 0, 0, 0, false);
  const gain = baseCount * beiLv;
  if (st0.freeUsed < fn) {
    const st: TeDianJinState = { ...st0, freeUsed: st0.freeUsed + 1 };
    const next = { ...state, dianjin: st, money: teInt(state?.money, 0) + gain };
    return mk(true, 'ok-free', st, next, gain, 0, 0, true);
  }
  const level = st0.paidUsed + 1;
  const cost = teCostOf(level, rows);
  if (cost < 0) return mk(false, 'no-cost-row', st0, state, 0, level, 0, false);
  if (teInt(state?.gold, 0) < cost) return mk(false, 'no-gold', st0, state, 0, level, cost, false);
  const st: TeDianJinState = { ...st0, paidUsed: st0.paidUsed + 1 };
  const next = { ...state, dianjin: st, gold: teInt(state?.gold, 0) - cost, money: teInt(state?.money, 0) + gain };
  return mk(true, 'ok-paid', st, next, gain, level, cost, false);
}

export interface TeDianJinReq {
  ok: boolean;
  /** 'ok' / 'bad-body' / 'bad-amount' / 'ad-unsupported'。 */
  reason: string;
  /** 要执行的点金次数（tab0 普通路径的 intValue）。 */
  amount: number;
  /** true = 广告分支（intValue=0 且 strValue=adToken），服务端没有 token 校验能力，必须拒绝。 */
  ad: boolean;
  /** true = intValue=1，与按钮「付费 1 次」协议同形，只能靠 freeUsed 状态消歧。 */
  ambiguous: boolean;
}

/**
 * C2S_472 请求解包后的语义分类（tab0 之外一律不做）：
 *  - intValue > 0 且 strValue 空：普通点金，amount = intValue（DianJinDlg tab0 送的就是次数）；
 *  - intValue == 0 且 strValue 非空：广告分支，拿不到可验证的 adToken ⇒ ad-unsupported；
 *  - 其余：bad-amount。
 */
export function teDianJinReq(body: any): TeDianJinReq {
  const bad = (reason: string, ad = false): TeDianJinReq => ({ ok: false, reason, amount: 0, ad, ambiguous: false });
  if (!body || typeof body !== 'object') return bad('bad-body');
  const iv = teInt((body as any).intValue, 0);
  const sv = typeof (body as any).strValue === 'string' ? (body as any).strValue.trim() : '';
  if (iv === 0) return sv ? bad('ad-unsupported', true) : bad('bad-amount');
  if (iv < 0) return bad('bad-amount');
  return { ok: true, reason: 'ok', amount: iv, ad: false, ambiguous: iv === 1 };
}

/* ==================== 477 / 542：只 ack 的回调 ==================== */

const TE_ACK_ONLY = new Set([477, 542]);

/** 477 / 542 在两张表里都没有 resp 类型（msgmap resp=undefined）⇒ 只能用 ctx.ack / ackCode。 */
export function teIsAckOnly(msgId: number): boolean {
  return TE_ACK_ONLY.has(teInt(msgId, -1));
}

/**
 * 只 ack 的回调 code：0 = 成功（客户端走 code==0 分支），-1 = 失败（与 index.ts 的 ackCode 一致）。
 * 非 ack-only 的号返回 -1，提醒调用方写错了 msgId。
 */
export function teClaimsAck(msgId: number, ok: boolean = true): number {
  if (!teIsAckOnly(msgId)) return -1;
  return ok ? 0 : -1;
}

export interface TeAckResult {
  ok: boolean;
  /** 直接交给 ctx.ack / ackCode 的 code。 */
  code: number;
  reason: string;
  intValue: number;
  str: string;
}

/**
 * 477 首充回调：C2S_477{intValue, strValue}（两侧 IntStrMsg）。
 * 奖励列表来自客户端本地 GiftData 预览，服务端不掌握支付结果（本仓库无支付 SDK）⇒ 如实 ack，绝不发奖。
 */
export function teShouChongReq(body: any): TeAckResult {
  const code = (ok: boolean): number => teClaimsAck(477, ok);
  if (!body || typeof body !== 'object') return { ok: false, code: code(false), reason: 'bad-body', intValue: 0, str: '' };
  const iv = teInt((body as any).intValue, -1);
  const sv = typeof (body as any).strValue === 'string' ? (body as any).strValue : '';
  if (iv < 0) return { ok: false, code: code(false), reason: 'bad-intValue', intValue: 0, str: sv };
  return { ok: true, code: code(true), reason: 'ok', intValue: iv, str: sv };
}

/** 542 的 id 白名单表：MTJiJieSearchForCluesData.txt（3 行，Cj 开头的线索 id）。 */
export function teClueKnown(str: string): boolean {
  const id = String(str ?? '').trim();
  if (!id) return false;
  return cfgRows('MTJiJieSearchForCluesData.txt').some((r) => String(r.id ?? '').trim() === id);
}

/**
 * 542 线索对话 echo：C2S_542{str:thingId}（两侧 IdMsg）。客户端没有 callback、也没有 S2C_542 消费者，
 * 服务端只要把 id 原样回显并给出合法 code 即可；非法 id（空串 / 超长 / 含可疑字符）回 -1 便于日志定位。
 */
export function teClueEcho(body: any): TeAckResult {
  const code = (ok: boolean): number => teClaimsAck(542, ok);
  if (!body || typeof body !== 'object') return { ok: false, code: code(false), reason: 'bad-body', intValue: 0, str: '' };
  const raw = (body as any).str;
  const sv = typeof raw === 'string' ? raw.trim() : '';
  if (!sv) return { ok: false, code: code(false), reason: 'empty-id', intValue: 0, str: '' };
  if (sv.length > 32 || !/^[A-Za-z0-9_]+$/.test(sv)) {
    return { ok: false, code: code(false), reason: 'bad-id', intValue: 0, str: sv };
  }
  return { ok: true, code: code(true), reason: 'ok', intValue: 0, str: sv };
}
