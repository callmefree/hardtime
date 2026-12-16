/**
 * 第 226 轮 Phase 2：本地模拟充值（recharge）纯逻辑模块。
 *
 * 口径变更：项目卡 P7（用户 2026-11-20 授权，按 R8 自批准）把「充值族一律不做」改成
 *   「本地模拟充值」——不接任何支付平台、不生成可进支付 SDK 的订单号，只做「玩家用自己的
 *   代金券/源晶兑换 → 服务端真扣真发 → 落真实台账」的闭环。所有数值口径若仓库内无来源，
 *   一律标注「本地设计值 · 非官方还原」，并在 docs/status.md 登记。
 *
 * 三个入口（都不新增协议号）：
 *   A. C2S_476（RechargePopDlg intValue3=0 扣 99999 代金券 / YuanjingRechargePopDlg intValue3=1 扣 11003 源晶）
 *   B. C2S_9 GM 子命令 pay <rechargeId> [giftId]（via='gm'，不扣资源，用于测试与补单）
 *   C. C2S_477 / 1611 领首充奖励（本模块按 GiftData.itemId/itemId2/itemId3 真发）
 *   D. C2S_2133 / 2134 充值礼包第一/二页（第 227 轮：ChongZhiGift1Data / ChongZhiGift2Data 真扣真发）
 *
 * 数据源（全部在仓库内，server/data/config）：
 *   RechargeData.txt   充值档 496 行：rmb/gold/money/magic/magicPars/canUseYuanJing
 *   GiftData.txt       礼包 432 行：type=4 首充 3 行（201/202/203，price 6/30/68）、type=38 TBC 首充 3 行
 *                      （303000..303002，price 30/68/128），每行 itemId/itemId2/itemId3 = 3 槽奖励串
 *   ChongZhiSignData.txt   充值签到 6 行（verNum=0 → id 1/2/3；verNum=1 → id 1001/1002/1003）
 *   ChongZhiTotalData.txt  累计充值 7 行：finishConditionPars=`chongzhi_huodong,<阈值>`
 *
 * 本地设计值 · 非官方还原（仓库内无来源，逐条登记）：
 *   ① 槽位解锁条件：GiftData.buyCondition/buyConditionPars 全表为空，没有任何解锁条件列。
 *      口径 = 「购买了该档（giftId 行 price 与 RechargeData.rmb 一致）⇒ 该档三槽同时解锁（[1,1,1]）」，
 *      玩家可逐槽领三份奖励。若后续抓到真实 buyCondition（或官方说明），只改 rcSlotsAfterPurchase 一处。
 *   ② 货币映射：服务端只有 p.money / p.gold 两个钱包。奖励串里的 10001/10002 都记入 p.money，
 *      10003/10004 都记入 p.gold；下发统一用 canonical 10001 / 10003（index.ts pushAttrs）。
 *      理由：10002/10004 是客户端的「绑定货币」显示位，服务端没有第二个钱包，写 10004 只会点亮
 *      一个无法扣费的显示位，属于假数据（R5）。
 *   ③ 充值签到：ChongZhiSignData 没有阈值列 ⇒ 每档的开启条件定为「该账号充值总额 >= 1 元」。
 *   ④ orderId 规则：`RC-<yyyyMMddHHmmss>-<playerId 后 6 位>-<seq 4 位>`，纯 ASCII 定长 24，
 *      服务端单点生成、绝不下发给客户端当支付凭据（474 的三段式 str 会进真实支付 SDK，本模块不碰 474）。
 *
 * 不可为（保持归档）：真实支付平台回调、广告补签/翻倍（无广告 SDK）、跨服充值同步、平台订单核对、
 *   VIP 充值体系（不在本仓库）。见 docs/status.md 第 226 轮。
 */
import { readFileSync } from 'node:fs';
import { gmParseRewards } from '../misc/gmisc.ts';
import type { B4Grant, B4Result, B4Spend } from '../misc/b4misc.ts';

const SEP = String.fromCharCode(96);
type Row = Record<string, string>;
const cache = new Map<string, Row[] | null>();

/** 惰性读配置表；文件不存在返回 null（把「表不存在」与「表为空」区分开）。 */
function table(name: string): Row[] | null {
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  let rows: Row[] | null = null;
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
    rows = null;
  }
  cache.set(name, rows);
  return rows;
}

function intOf(v: unknown, def: number): number {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}
function strOf(v: unknown): string {
  return v === undefined || v === null ? '' : String(v).trim();
}

/** ItemData.txt 里真实存在的两种充值代币（99999=代金券，11003=源晶）。 */
export const RC_ITEM_RMB = '99999';
export const RC_ITEM_YUANJING = '11003';
export const RC_GIFT_TYPE_SHOUCHONG = 4;
export const RC_GIFT_TYPE_TBC = 38;
export const RC_SLOT_COUNT = 3;
/** 订单表上限（超出时按 at 淘汰最旧的），避免 world.json 无界膨胀。 */
export const RC_MAX_ORDERS = 200;
/** 幂等窗口：同档位 + 同支付方式在 3 秒内重复到达（客户端连点 / 重发）只算一单。 */
export const RC_DUP_WINDOW_MS = 3000;

export type RcVia = 'rmb_item' | 'yuanjing' | 'gm' | 'free';

export interface RcOrder {
  id: string;
  rechargeId: number;
  rmb: number;
  gold: number;
  money: number;
  magic: string;
  magicPars: string;
  via: RcVia;
  /** 本单买的是哪个 GiftData 行（0 = 纯充值档没带赠品）。
   *  幂等窗口必须按 rechargeId+giftId+via 三元组比较：同一档位在不同赠品页签上
   *  连续下单（例如先买 202 再买 303000 的 30 元档）是两笔真实订单，不能吞掉。 */
  giftId?: number;
  /** 本次实际扣掉的代币（gm 入口为 {tempId:'',count:0}）。 */
  cost: { tempId: string; count: number };
  at: number;
  /** 机器可读标记：1 = 本地模拟充值（不是真实支付流水）。 */
  sim: 1;
}

export interface RcState {
  /** 累计充值元数：唯一权威来源（le/加载链 leap 派生字段都从这里取值）。 */
  total: number;
  /** 玩家内自增序号（orderId 尾号）。 */
  seq: number;
  orders: Record<string, RcOrder>;
  /** GiftData.id -> 3 槽状态（-1 未拥有 / 0 未解锁 / 1 可领 / 2 已领）。 */
  gifts?: Record<string, number[]>;
  tbcGifts?: Record<string, number[]>;
  /** 第 227 轮：ChongZhiGift1Data.id 原文 -> 已购次数（S2C_2133 tab0 的 intValue 源）。 */
  gift1?: Record<string, number>;
  /** 第 227 轮：ChongZhiGift2Data.id 原文 -> 已购次数（S2C_2133 tab1 的 intValue 源）。 */
  gift2?: Record<string, number>;
  /** 已用掉折扣角标的 RechargeData.id（S2C_479 的 strs 源）。 */
  used?: Record<string, number>;
  /** 已领的充值签到 id（ChongZhiSignData.id）。 */
  sign?: number[];
  /** ChongZhiTotalData.id -> 1（已领）。 */
  totalClaimed?: Record<string, number>;
  lastOrderId?: string;
}

export interface RcRechargeRow {
  id: number;
  rmb: number;
  gold: number;
  money: number;
  magic: string;
  magicPars: string;
  canUseYuanJing: boolean;
  /** 第 20S 轮：纯充值档（无 GiftData 赠品）的直发道具串（RechargeData.itemId，12 行有值）。 */
  itemId: string;
}

export interface RcGiftRow {
  id: number;
  type: number;
  price: number;
  gold: number;
  itemId: string;
  itemId2: string;
  itemId3: string;
  /** 第 20M 轮：GiftData.limit = 永久购买次数上限（-1 / 0 = 不限）。 */
  limit: number;
}

/** RechargeData 行；id 不在表里返回 null。 */
export function rcRechargeRow(idRaw: unknown): RcRechargeRow | null {
  const id = intOf(idRaw, -1);
  if (id <= 0) return null;
  const rows = table('RechargeData');
  if (!rows) return null;
  const row = rows.find((r) => intOf(r.id, -1) === id);
  if (!row) return null;
  return {
    id,
    rmb: intOf(row.rmb, 0),
    gold: intOf(row.gold, 0),
    money: intOf(row.money, 0),
    magic: strOf(row.magic),
    magicPars: strOf(row.magicPars),
    canUseYuanJing: intOf(row.canUseYuanJing, 0) === 1,
    itemId: strOf(row.itemId),
  };
}

/** GiftData 行；id 不在表里返回 null。 */
export function rcGiftRow(idRaw: unknown): RcGiftRow | null {
  const id = intOf(idRaw, -1);
  if (id <= 0) return null;
  const rows = table('GiftData');
  if (!rows) return null;
  const row = rows.find((r) => intOf(r.id, -1) === id);
  if (!row) return null;
  return {
    id,
    type: intOf(row.type, -1),
    price: intOf(row.price, 0),
    gold: intOf(row.gold, 0),
    itemId: strOf(row.itemId),
    itemId2: strOf(row.itemId2),
    itemId3: strOf(row.itemId3),
    limit: intOf(row.limit, 0),
  };
}

/** 某 type 的 gift 行（单测钉表规模用：type=4 → 3 行，type=38 → 3 行）。 */
export function rcGiftRowsOfType(type: number): RcGiftRow[] {
  const rows = table('GiftData');
  if (!rows) return [];
  const out: RcGiftRow[] = [];
  for (const r of rows) {
    if (intOf(r.type, -1) !== type) continue;
    const g = rcGiftRow(intOf(r.id, 0));
    if (g) out.push(g);
  }
  return out;
}

function pad(n: number, width: number): string {
  let s = String(Math.trunc(Math.abs(n)));
  while (s.length < width) s = '0' + s;
  return s;
}

/** orderId：RC-<yyyyMMddHHmmss>-<playerId 后 6 位>-<seq 4 位>，定长 24、纯 ASCII（本地设计值）。 */
export function rcOrderId(playerId: string, seq: number, now: number = Date.now()): string {
  const d = new Date(now);
  const stamp = String(d.getUTCFullYear()) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2) + pad(d.getUTCHours(), 2) + pad(d.getUTCMinutes(), 2) + pad(d.getUTCSeconds(), 2);
  const tailRaw = strOf(playerId).replace(/[^0-9A-Za-z]/g, '');
  let tail = tailRaw.slice(-6);
  while (tail.length < 6) tail = '0' + tail;
  return 'RC-' + stamp + '-' + tail + '-' + pad(seq, 4);
}

export function rcDefaultState(): RcState {
  return { total: 0, seq: 0, orders: {}, gifts: {}, tbcGifts: {}, gift1: {}, gift2: {}, used: {}, sign: [], totalClaimed: {} };
}

function digitsOf(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!v || typeof v !== 'object') return out;
  for (const k of Object.keys(v as Record<string, unknown>)) {
    const n = intOf((v as Record<string, unknown>)[k], 0);
    if (n > 0) out[k] = n;
  }
  return out;
}

/** 存档里的 p.recharge 归一化：任何形状异常都退化到默认值，绝不抛错（老存档没有这个字段）。 */
export function rcStateOf(raw: unknown): RcState {
  const st = rcDefaultState();
  if (!raw || typeof raw !== 'object') return st;
  const o = raw as Record<string, unknown>;
  st.total = Math.max(0, intOf(o.total, 0));
  st.seq = Math.max(0, intOf(o.seq, 0));
  st.lastOrderId = strOf(o.lastOrderId) || undefined;
  if (o.orders && typeof o.orders === 'object') {
    for (const k of Object.keys(o.orders as Record<string, unknown>)) {
      const r = (o.orders as Record<string, unknown>)[k];
      if (!r || typeof r !== 'object') continue;
      const ro = r as Record<string, unknown>;
      const id = strOf(ro.id) || k;
      st.orders[id] = {
        id,
        rechargeId: intOf(ro.rechargeId, 0),
        rmb: intOf(ro.rmb, 0),
        gold: intOf(ro.gold, 0),
        money: intOf(ro.money, 0),
        magic: strOf(ro.magic),
        magicPars: strOf(ro.magicPars),
        via: (strOf(ro.via) as RcVia) || 'gm',
        giftId: intOf(ro.giftId, 0),
        cost: { tempId: strOf((ro.cost as Record<string, unknown> | undefined)?.tempId), count: intOf((ro.cost as Record<string, unknown> | undefined)?.count, 0) },
        at: intOf(ro.at, 0),
        sim: 1,
      };
    }
  }
  const slots = (v: unknown): Record<string, number[]> => {
    const out: Record<string, number[]> = {};
    if (!v || typeof v !== 'object') return out;
    for (const k of Object.keys(v as Record<string, unknown>)) {
      const arr = (v as Record<string, unknown>)[k];
      if (!Array.isArray(arr) || arr.length !== RC_SLOT_COUNT) continue;
      const nums = arr.map((x) => intOf(x, -1));
      out[k] = nums.map((n) => (n === 0 || n === 1 || n === 2 ? n : -1));
    }
    return out;
  };
  st.gifts = slots(o.gifts);
  st.tbcGifts = slots(o.tbcGifts);
  // 礼包台账必须在这里重建：state:{recharge:next} 每次落库都走本函数归一化，漏一处就会把已购次数擦成 0。
  st.gift1 = digitsOf(o.gift1);
  st.gift2 = digitsOf(o.gift2);
  st.used = digitsOf(o.used);
  st.totalClaimed = digitsOf(o.totalClaimed);
  if (Array.isArray(o.sign)) st.sign = o.sign.map((x) => intOf(x, 0)).filter((n) => n > 0);
  return st;
}

/** 某档的首充槽位（缺省 = 全 -1 = 未购买）。 */
export function rcSlotsOf(state: RcState, giftId: number | string, tbc: boolean = false): number[] {
  const key = strOf(giftId);
  const pool = tbc ? state.tbcGifts : state.gifts;
  const raw = pool ? pool[key] : undefined;
  if (!Array.isArray(raw) || raw.length !== RC_SLOT_COUNT) return Array.from({ length: RC_SLOT_COUNT }, () => -1);
  return raw.slice();
}

/** 购买该档后的槽位：本地设计值 ① —— 三槽同时解锁（GiftData.buyCondition 全表为空）。 */
/** 购买后槽位：只解锁第 0 槽（客户端 RechargeManager 的 475 handler 本地硬编码 [1,0,0]），
 *  其余槽由「领完上一槽」逐级解锁（见 rcClaimSlot），已领(2)的槽不回退。 */
export function rcSlotsAfterPurchase(prev: number[]): number[] {
  const out = prev.slice();
  for (let i = 0; i < RC_SLOT_COUNT; i++) if (out[i] === undefined || out[i] < 0) out[i] = 0;
  if (out[0] !== 2) out[0] = 1;
  return out;
}

/** S2C_479 的已用折扣档 id（字符串、升序稳定）。 */
export function rcUsedIds(state: RcState): string[] {
  const ids = Object.keys(state.used ?? {}).filter((k) => (state.used ?? {})[k] > 0);
  ids.sort((a, b) => intOf(a, 0) - intOf(b, 0));
  return ids;
}

export interface RcWallet {
  money: number;
  gold: number;
}

/** 奖励串拆成「真道具」与「货币增量」（本地设计值 ②：10001/10002 → 钱，10003/10004 → 金）。 */
export function rcSplitAwards(raw: string): { items: B4Grant[]; wallet: RcWallet } {
  const items: B4Grant[] = [];
  const wallet: RcWallet = { money: 0, gold: 0 };
  for (const g of gmParseRewards(raw)) {
    if (g.tempId === '10001' || g.tempId === '10002') wallet.money += g.count;
    else if (g.tempId === '10003' || g.tempId === '10004') wallet.gold += g.count;
    else items.push({ tempId: g.tempId, count: g.count, uuid: '' });
  }
  return { items, wallet };
}

export interface RcResult extends B4Result {
  /** true = 本次真的落了副作用；false = 被拒或幂等命中（reason 说明原因）。 */
  applied: boolean;
  orderId: string;
  total: number;
  nextState: RcState;
  /** 本次发放的货币增量（index.ts 负责加进 p.money/p.gold 并 pushAttrs）。 */
  wallet?: RcWallet;
}

function rcOk(extra: Partial<RcResult> = {}): RcResult {
  return { ok: true, code: 0, applied: true, orderId: '', total: 0, nextState: rcDefaultState(), ...extra };
}
function rcFail(reason: string, extra: Partial<RcResult> = {}): RcResult {
  return { ok: false, code: -1, applied: false, reason, orderId: '', total: 0, nextState: rcDefaultState(), ...extra };
}

export interface RcApplyInput {
  playerId: string;
  /** 存档里的 p.recharge（可以是 undefined / 脏数据）。 */
  state?: unknown;
  /** 入口 A 的扣费依据：某 tempId 当前持有点数；gm 入口不调用。 */
  countOf?: (tempId: string) => number;
  /** 周期限购覆盖：type1/2 福利页日/周礼包与 WYHD 日/周礼包按周期台账计数；
   *  返回 number 时替代订单历史计数，undefined 回退订单计数（其余永久/活动期限购口径不变）。 */
  giftBoughtOf?: (giftId: number) => number | undefined;
}

/**
 * 一次充值结算的完整语义（474 免支付直发 / 476 源晶·代金券抵扣 / GM 补单共用同一套）：
 *   1 校验 RechargeData/GiftData/price → 2 扣费（按 via）→ 3 幂等 + 限购 → 4 生成发货计划
 *   （赠品 itemId + 首充送 magicPars）→ 5 生成 orderId 写台账 → 6 累计 total → 7 首充槽位解锁。
 *
 * 第 20S 轮相对 20M 的三处修正（都有 v01 日志 / 客户端代码实锤，详见 docs/STATUS.md 20S 小节）：
 *   A. **不再限定赠品类型**：20M 的 rcApply 只放行 type 4/38，而 YuanjingRechargePopDlg 的 476
 *      源晶抵扣框会带任意礼包 —— v01 日志 04:55:44 UTC `C2S_476 {4100,400,1,"timeGift1003"}`
 *      被旧 rcApply 以 bad-gift-type 拒成 code=-1（玩家点「确认」零反应）。现在任意 GiftData
 *      都能走 476，且**按 itemId 真发**（旧 rcApply 只加钱包、不发赠品 ⇒ 扣了源晶不给货）。
 *   B. **首充送（magic=firstResource 的 magicPars）真发且每档只发一次**：客户端 RechargeDlg /
 *      ZuanRechargeDlg 的角标直接读 magicPars（"首充送 N 钻石"），S2C_479 用 used 列表隐藏角标
 *      ⇒ 官方语义是「该档首单额外送一次」。20M 只把 id 记进 used、不发奖，等于把这笔首充送吞掉。
 *      magicPars 只在 magic=firstResource 时被当作奖励串解析；fundBuy / zunXiangBuy 等 36 行的
 *      magicPars 是业务参数（单个数字），**不参与发奖**。
 *   C. **首充档（type 4/38）也发档位货币**：20M 的 rcFreeBuy 把 slotsGift 的 wallet 恒置 0，
 *      买 6 元首充不给 60 钻；而 476 的 rcApply 给。两条路径语义漂移 ⇒ 统一发 RechargeData.gold/money，
 *      赠品三槽仍只解锁、由 477/1611 领（不双发）。
 *
 * 本地设计值 · 非官方还原（沿用第 226 轮口径）：orderId 形状、3s 幂等窗口、槽位解锁规则、
 *   以及「首充送 = 该档首单额外发一份 magicPars」的判定；官方真实支付流水/回调不可复现。
 */
export type RcSettleVia = 'free' | 'rmb_item' | 'yuanjing' | 'gm';

export interface RcSettleReq {
  rechargeId: number;
  giftId: number;
  via: RcSettleVia;
  /** 仅单测/补单用：指定 orderId 以验证幂等。 */
  orderId?: string;
}

export function rcSettle(input: RcApplyInput, req: RcSettleReq, now: number = Date.now(), ledgerPrefix = '476|'): RcResult {
  const st = rcStateOf(input.state);
  const row = rcRechargeRow(req.rechargeId);
  if (!row) return rcFail('no-row', { nextState: st, total: st.total });
  if (row.rmb <= 0) return rcFail('bad-rmb', { nextState: st, total: st.total });
  let gift: RcGiftRow | null = null;
  if (req.giftId > 0) {
    gift = rcGiftRow(req.giftId);
    if (!gift) return rcFail('no-gift', { nextState: st, total: st.total });
    // 20S：不限赠品类型（20M 只放行 type 4/38，476 源晶抵扣框的礼包族会被误拒）。
    if (gift.price !== row.rmb) return rcFail('price-mismatch', { nextState: st, total: st.total });
  }
  let cost: B4Spend[] = [];
  let costOne: { tempId: string; count: number } = { tempId: '', count: 0 };
  if (req.via === 'rmb_item') {
    cost = [{ tempId: RC_ITEM_RMB, count: row.rmb }];
    costOne = { tempId: RC_ITEM_RMB, count: row.rmb };
  } else if (req.via === 'yuanjing') {
    if (!row.canUseYuanJing) return rcFail('no-yuanjing', { nextState: st, total: st.total });
    cost = [{ tempId: RC_ITEM_YUANJING, count: row.rmb }];
    costOne = { tempId: RC_ITEM_YUANJING, count: row.rmb };
  } else if (req.via !== 'gm' && req.via !== 'free') {
    return rcFail('bad-via', { nextState: st, total: st.total });
  }
  if (cost.length && input.countOf) {
    for (const c of cost) if (input.countOf(c.tempId) < c.count) return rcFail('insufficient', { nextState: st, total: st.total });
  }
  const seq = st.seq + 1;
  const orderId = strOf(req.orderId) || rcOrderId(input.playerId, seq, now);
  // 幂等回执必须带 payload：客户端 476 的 netFun 直接解 IdMsg 取 str 当订单号，
  // 0 字节帧会让它拿 null（第 226 轮 e2e 实测）。
  if (st.orders[orderId]) return { ok: true, code: 0, applied: false, reason: 'duplicate', orderId, total: st.total, nextState: st, payload: { str: orderId } };
  const last = st.lastOrderId ? st.orders[st.lastOrderId] : undefined;
  if (last && last.rechargeId === row.id && last.via === req.via && Number(last.giftId ?? 0) === req.giftId && now - (last.at ?? 0) <= RC_DUP_WINDOW_MS) {
    return { ok: true, code: 0, applied: false, reason: 'duplicate', orderId: last.id, total: st.total, nextState: st, payload: { str: last.id } };
  }
  // 限购放在幂等窗口之后：连点两下的第二下要报 duplicate（不是 limit），语义才对得上客户端。
  if (gift && gift.limit > 0) {
    let bought = 0;
    const periodBought = input.giftBoughtOf ? input.giftBoughtOf(gift.id) : undefined;
    if (typeof periodBought === 'number') bought = periodBought;
    else for (const k of Object.keys(st.orders)) if (Number(st.orders[k]?.giftId ?? 0) === gift.id) bought += 1;
    if (bought >= gift.limit) return rcFail('limit', { nextState: st, total: st.total });
  }
  const slotsGift = !!gift && (gift.type === RC_GIFT_TYPE_SHOUCHONG || gift.type === RC_GIFT_TYPE_TBC);
  const grants: B4Grant[] = [];
  const wallet: RcWallet = { money: 0, gold: 0 };
  if (gift && !slotsGift) {
    // 礼包族：发 GiftData.itemId（客户端 getGiftRewardById / 获得面板读的同一份）。
    const split = rcSplitAwards(gift.itemId);
    grants.push(...split.items);
    wallet.money += split.wallet.money;
    wallet.gold += split.wallet.gold;
    wallet.gold += Math.max(0, gift.gold);
  } else {
    // 无赠品的纯充值档：发 RechargeData.itemId + 档位货币；首充档（slotsGift）只发档位货币，
    // 三槽奖励由 477 / 1611 逐槽领（不双发）。
    if (!gift) {
      const split = rcSplitAwards(row.itemId);
      grants.push(...split.items);
      wallet.money += split.wallet.money;
      wallet.gold += split.wallet.gold;
    }
    wallet.money += Math.max(0, row.money);
    wallet.gold += Math.max(0, row.gold);
  }
  // 首充送：每档只发一次（S2C_479 的 used 列表就是它的「已用」台账）。
  const usedBefore = (st.used ?? {})[String(row.id)] ?? 0;
  let firstBonus = false;
  if (!usedBefore && row.magic === 'firstResource' && row.magicPars) {
    const split = rcSplitAwards(row.magicPars);
    if (split.items.length || split.wallet.money || split.wallet.gold) {
      grants.push(...split.items);
      wallet.money += split.wallet.money;
      wallet.gold += split.wallet.gold;
      firstBonus = true;
    }
  }
  const order: RcOrder = {
    id: orderId,
    rechargeId: row.id,
    rmb: row.rmb,
    gold: row.gold,
    money: row.money,
    magic: row.magic,
    magicPars: row.magicPars,
    via: req.via,
    giftId: req.giftId,
    cost: costOne,
    at: now,
    sim: 1,
  };
  const next: RcState = { ...st, orders: { ...st.orders }, gifts: { ...(st.gifts ?? {}) }, tbcGifts: { ...(st.tbcGifts ?? {}) }, used: { ...(st.used ?? {}) } };
  next.total = st.total + row.rmb;
  next.seq = seq;
  next.orders[orderId] = order;
  next.lastOrderId = orderId;
  const keys = Object.keys(next.orders);
  if (keys.length > RC_MAX_ORDERS) {
    keys.sort((a, b) => (next.orders[a]?.at ?? 0) - (next.orders[b]?.at ?? 0));
    for (const k of keys.slice(0, keys.length - RC_MAX_ORDERS)) delete next.orders[k];
  }
  if (gift) {
    const tbc = gift.type === RC_GIFT_TYPE_TBC;
    const prev = rcSlotsOf(st, gift.id, tbc);
    const after = rcSlotsAfterPurchase(prev);
    if (tbc) next.tbcGifts![String(gift.id)] = after;
    else next.gifts![String(gift.id)] = after;
  }
  if (row.magicPars) next.used![String(row.id)] = 1;
  return rcOk({
    orderId,
    total: next.total,
    nextState: next,
    grants,
    wallet,
    spend: cost,
    ledger: { [ledgerPrefix + orderId]: 1 },
    state: { recharge: next },
    payload: { str: orderId },
    flags: { sim: true, gift: !!gift, slotsGift, firstBonus, free: req.via === 'free' },
  });
}

export interface RcApplyReq {
  rechargeId: number;
  giftId: number;
  via: RcVia;
  /** 仅单测/补单用：指定 orderId 以验证幂等。 */
  orderId?: string;
}

/** C2S_476（RechargePopDlg intValue3=0 代金券 / YuanjingRechargePopDlg intValue3=1 源晶）：真扣真发。 */
export function rcApply(input: RcApplyInput, req: RcApplyReq, now: number = Date.now()): RcResult {
  return rcSettle(input, { rechargeId: req.rechargeId, giftId: req.giftId, via: req.via, orderId: req.orderId }, now, '476|');
}

export interface RcFreeReq {
  rechargeId: number;
  giftId: number;
  /** 仅单测/补单用。 */
  orderId?: string;
}

/**
 * C2S_474（RechargeManager.sendRechargeMsg）：本服没有支付平台 ⇒ 收到即结算，不扣任何货币。
 * 与 476 的唯一差别是 via='free'、cost 恒空；校验/台账/首充槽位/首充送与 rcSettle 完全同构。
 */
export function rcFreeBuy(input: RcApplyInput, req: RcFreeReq, now: number = Date.now()): RcResult {
  return rcSettle(input, { rechargeId: req.rechargeId, giftId: req.giftId, via: 'free', orderId: req.orderId }, now, '474|free|');
}

/** S2C_32 获得面板（ItemsResp{items:[{tempId,count}]}）的载荷：真道具 + 两种货币。
 *  client-hot/NetClient.ts 的 netFun[S2C_32]=function(n,t){t&&q.showRewardPanel(t.items)}；
 *  10001/10003 在 ItemData.txt 里有真实行（金币/钻石，iconId 10001/10003），ItemCell 能正常渲染，
 *  所以充值到账的「获得提示」可以连货币一起展示（与任务奖励只发真道具不同：那条路径的伪 tempId 是 10010/10011）。
 */
export function rcGainItems(grants: B4Grant[] | undefined, wallet: RcWallet | undefined): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const g of grants ?? []) {
    if (!g) continue;
    const n = intOf(g.count, 0);
    if (n > 0) out.push({ tempId: strOf(g.tempId), count: n });
  }
  const money = intOf(wallet?.money, 0);
  if (money > 0) out.push({ tempId: '10001', count: money });
  const gold = intOf(wallet?.gold, 0);
  if (gold > 0) out.push({ tempId: '10003', count: gold });
  return out;
}

export interface RcClaimReq {
  giftId: number;
  slot: number;
  tbc?: boolean;
}

/**
 * 领首充奖励（C2S_477 type=4 / C2S_1611 type=38）：按 GiftData.itemId/itemId2/itemId3 真发。
 * 槽位状态机：-1 未拥有（没买过该档）/ 0 未解锁 / 1 可领 / 2 已领。
 * 两个号在双表里都没有 resp 类型 ⇒ 不给 payload，调用方只 ackCode。
 */
export function rcClaimSlot(input: RcClaimInput, req: RcClaimReq, now: number = Date.now()): RcResult {
  const st = rcStateOf(input.state);
  const tbc = !!req.tbc;
  const gift = rcGiftRow(req.giftId);
  if (!gift) return rcFail('no-gift', { nextState: st, total: st.total });
  if (gift.type !== (tbc ? RC_GIFT_TYPE_TBC : RC_GIFT_TYPE_SHOUCHONG)) return rcFail('bad-gift-type', { nextState: st, total: st.total });
  const slot = intOf(req.slot, -1);
  if (slot < 0 || slot >= RC_SLOT_COUNT) return rcFail('bad-slot', { nextState: st, total: st.total });
  const slots = rcSlotsOf(st, gift.id, tbc);
  const cur = slots[slot];
  if (cur === -1) return rcFail('no-order', { nextState: st, total: st.total });
  if (cur === 0) return rcFail('locked', { nextState: st, total: st.total });
  if (cur === 2) return rcFail('claimed', { nextState: st, total: st.total });
  if (cur !== 1) return rcFail('bad-slot', { nextState: st, total: st.total });
  const raw = slot === 0 ? gift.itemId : slot === 1 ? gift.itemId2 : gift.itemId3;
  const split = rcSplitAwards(raw);
  if (!split.items.length && split.wallet.money === 0 && split.wallet.gold === 0) return rcFail('no-awards', { nextState: st, total: st.total });
  const next: RcState = { ...st, gifts: { ...(st.gifts ?? {}) }, tbcGifts: { ...(st.tbcGifts ?? {}) } };
  const after = slots.slice();
  after[slot] = 2;
  // 逐级解锁：领完第 N 槽才解锁第 N+1 槽（否则槽 1/2 永远停在 0，客户端按钮一直灰）。
  const nxtSlot = slot + 1;
  if (nxtSlot < RC_SLOT_COUNT && after[nxtSlot] === 0) after[nxtSlot] = 1;
  if (tbc) next.tbcGifts![String(gift.id)] = after;
  else next.gifts![String(gift.id)] = after;
  const prefix = tbc ? '1611' : '477';
  return rcOk({
    orderId: '',
    total: next.total,
    nextState: next,
    grants: split.items,
    wallet: split.wallet,
    ledger: { [prefix + '|' + gift.id + '|' + slot]: 1 },
    state: { recharge: next },
    flags: { tbc, slot },
  });
}

export interface RcClaimInput {
  state?: unknown;
}

export interface RcSignRow {
  id: number;
  day: number;
  awards: string;
  desc: string;
  verNum: number;
}

/** ChongZhiSignData 行（按 verNum 分组；group 不存在时退化到最小 verNum 组）。 */
export function rcSignRows(verNum: number = 0): RcSignRow[] {
  const rows = table('ChongZhiSignData');
  if (!rows) return [];
  const all: RcSignRow[] = rows
    .map((r) => ({ id: intOf(r.id, 0), day: intOf(r.day, 0), awards: strOf(r.awards), desc: strOf(r.desc), verNum: intOf(r.verNum, 0) }))
    .filter((r) => r.id > 0 && r.day > 0);
  if (!all.length) return [];
  let group = all.filter((r) => r.verNum === verNum);
  if (!group.length) {
    const minVer = all.reduce((m, r) => Math.min(m, r.verNum), all[0].verNum);
    group = all.filter((r) => r.verNum === minVer);
  }
  group.sort((a, b) => a.day - b.day);
  return group;
}

/**
 * S2C_2131 QDInfo：充值签到面板。
 * 客户端 RechargeQianDaoView.getStatus(day) 用 awards[] 里 qdIndex==day 的 state；1=可领、3=已领、0=未达成。
 * 本地设计值 ③：ChongZhiSignData 没有阈值列 ⇒ 开启条件定为「累计充值 >= 1 元」。
 */
export function rcSignPayload(state: RcState, verNum: number = 0): { loginDays: number; difday: number; awards: Array<{ qdIndex: number; state: number }> } {
  const rows = rcSignRows(verNum);
  const claimed = state.sign ?? [];
  const open = state.total >= 1;
  // 客户端 RechargeQianDaoView：1=按钮禁用（未达成文案）、2=可点领取、3=已领（显示已领图标 / 广告补签）。
  const awards = rows.map((r) => ({ qdIndex: r.day, state: claimed.includes(r.id) ? 3 : open ? 2 : 1 }));
  return { loginDays: rows.length, difday: 0, awards };
}

/** C2S_2132 IntStrMsg{strValue=签到 id} → IntStrs{id, strs=已领 id 串}。intValue=0（看广告补签）无广告 SDK ⇒ 拒绝。 */
export function rcSignClaim(input: RcClaimInput, req: { id: number; ad?: boolean }, now: number = Date.now()): RcResult {
  const st = rcStateOf(input.state);
  if (req.ad) return rcFail('no-ad-sdk', { nextState: st, total: st.total });
  const id = intOf(req.id, -1);
  const row = rcSignRows().find((r) => r.id === id) ?? rcSignRows(1).find((r) => r.id === id);
  if (!row) return rcFail('no-row', { nextState: st, total: st.total });
  if ((st.sign ?? []).includes(id)) return rcFail('claimed', { nextState: st, total: st.total });
  if (st.total < 1) return rcFail('locked', { nextState: st, total: st.total });
  const split = rcSplitAwards(row.awards);
  const next: RcState = { ...st, sign: [...(st.sign ?? []), id] };
  // 只回本次领取的这一档：客户端 RechargeQianDaoView.getPanelReward 会把 strs 里每个 id 的 awards
  // 全部当「本次奖励」弹一遍，回全量会变成历史奖励重复展示。
  const strs = [String(id)];
  return rcOk({
    orderId: '',
    total: next.total,
    nextState: next,
    grants: split.items,
    wallet: split.wallet,
    ledger: { ['2132|' + id]: 1 },
    state: { recharge: next },
    payload: { id, strs },
    flags: { sign: true },
  });
}

export interface RcTotalRow {
  id: string;
  threshold: number;
  /** pars 段数异常（第 7 行 `chongzhi_huodong,7,4000,300`）：保留行但不参与领取判定。 */
  dirty: boolean;
  awards: string;
  tbcAwards: string;
  whetherCirculate: boolean;
}

/** ChongZhiTotalData 行；阈值取 finishConditionPars 的第二段（活动名,阈值）。 */
export function rcTotalRows(): RcTotalRow[] {
  const rows = table('ChongZhiTotalData');
  if (!rows) return [];
  const out: RcTotalRow[] = [];
  for (const r of rows) {
    const id = strOf(r.id);
    if (!id) continue;
    const pars = strOf(r.finishConditionPars).split(',').map((s) => s.trim()).filter((s) => s.length > 0);
    const dirty = pars.length !== 2;
    const threshold = dirty ? 0 : intOf(pars[1], 0);
    out.push({ id, threshold, dirty, awards: strOf(r.awards), tbcAwards: strOf(r.tbcAwards), whetherCirculate: intOf(r.whetherCirculate, 0) === 1 });
  }
  return out;
}

/**
 * S2C_2138 RobotAccepttask：累计充值全量。
 * status：1 未达成 / 2 可领 / 3 已领（客户端 RechargeTotalView.renderItem 逐值分支）；
 * list[0].it2 是进度数字（客户端直接塞进 describe 文案）。
 */
export function rcTotalPayload(state: RcState): { robotTask: Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> } {
  const claimed = state.totalClaimed ?? {};
  const robotTask = rcTotalRows().map((r) => {
    if (r.dirty) return { id: r.id, status: 1, list: [{ it1: 0, it2: 0 }] };
    if ((claimed[r.id] ?? 0) > 0) return { id: r.id, status: 3, list: [{ it1: 0, it2: Math.min(state.total, r.threshold) }] };
    const reached = r.threshold > 0 && state.total >= r.threshold;
    return { id: r.id, status: reached ? 2 : 1, list: [{ it1: 0, it2: Math.min(state.total, r.threshold) }] };
  });
  return { robotTask };
}

/** C2S_2137 IntStrMsg{intValue=0 awards / 1 tbcAwards, strValue=档 id}。 */
export function rcTotalClaim(input: RcClaimInput, req: { id: string; tbc?: boolean }, now: number = Date.now()): RcResult {
  const st = rcStateOf(input.state);
  const id = strOf(req.id);
  const row = rcTotalRows().find((r) => r.id === id);
  if (!row) return rcFail('no-row', { nextState: st, total: st.total });
  if (row.dirty) return rcFail('dirty-row', { nextState: st, total: st.total });
  if ((st.totalClaimed ?? {})[id]) return rcFail('claimed', { nextState: st, total: st.total });
  if (row.threshold <= 0 || st.total < row.threshold) return rcFail('not-reached', { nextState: st, total: st.total });
  const raw = req.tbc ? row.tbcAwards : row.awards;
  const split = rcSplitAwards(raw);
  const next: RcState = { ...st, totalClaimed: { ...(st.totalClaimed ?? {}) } };
  next.totalClaimed![id] = 1;
  return rcOk({
    orderId: '',
    total: next.total,
    nextState: next,
    grants: split.items,
    wallet: split.wallet,
    ledger: { ['2137|' + id + (req.tbc ? '|tbc' : '')]: 1 },
    state: { recharge: next },
    payload: { intValue: req.tbc ? 1 : 0, strValue: id },
    flags: { total: true },
  });
}

/* ---------- 第 227 轮：充值礼包族（C2S_2133 / C2S_2134 / S2C_2135 / S2C_2136） ----------
 * verNum 固定 0 = 本地设计值·非官方还原。仓库内没有「当前活动版本」的可信来源：
 * activityOpenTimeData.txt（24 行）没有 chongzhi_huodong 行、server/data/config 下没有 SysOpenData 表、
 * grep so_chongzhihuodong 在 .txt/.json 里 0 命中（该键只在 APK 内）。而 verNum=1 组的货币 10202/10201
 * 全仓无产出通道（server/src/tuoguanex.ts:159-161 明写），选 1 等于整表不可买。
 * 台账宿主 = RcState.gift1 / gift2：与 p.recharge 同一份存档、同一次 world.save()，不新开字段。
 */
export const RC_GIFT_VER = 0;

export interface RcGift1Row {
  id: string;
  moneyType: string;
  oldPrice: number;
  currPrice: number;
  buyNum: number;
  awards: string;
  describe: string;
  limitShare: number;
  verNum: number;
}

export interface RcGift2Row {
  id: string;
  giftId: string;
  oldPrice: number;
  currPrice: number;
  buyNum: number;
  awards: string;
  limitShare: number;
  describe: string;
  verNum: number;
}

function giftPick(rows: Row[], verNum: number): Row[] {
  const hit = rows.filter((r) => intOf(r.verNum, 0) === verNum);
  if (hit.length > 0) return hit;
  const min = Math.min(...rows.map((r) => intOf(r.verNum, 0)));
  return rows.filter((r) => intOf(r.verNum, 0) === min);
}

export function rcGift1Rows(verNum: number = RC_GIFT_VER): RcGift1Row[] {
  const rows = table('ChongZhiGift1Data');
  if (!rows || rows.length === 0) return [];
  return giftPick(rows, verNum).map((r) => ({
    id: strOf(r.id),
    moneyType: strOf(r.moneyType),
    oldPrice: intOf(r.oldPrice, 0),
    currPrice: intOf(r.currPrice, 0),
    buyNum: intOf(r.buyNum, 1),
    awards: strOf(r.awards),
    describe: strOf(r.describe),
    limitShare: intOf(r.limitShare, -1),
    verNum: intOf(r.verNum, 0),
  }));
}

export function rcGift2Rows(verNum: number = RC_GIFT_VER): RcGift2Row[] {
  const rows = table('ChongZhiGift2Data');
  if (!rows || rows.length === 0) return [];
  return giftPick(rows, verNum).map((r) => ({
    id: strOf(r.id),
    giftId: strOf(r.giftId),
    oldPrice: intOf(r.oldPrice, 0),
    currPrice: intOf(r.currPrice, 0),
    buyNum: intOf(r.buyNum, 1),
    awards: strOf(r.awards),
    limitShare: intOf(r.limitShare, -1),
    describe: strOf(r.describe),
    verNum: intOf(r.verNum, 0),
  }));
}

export function rcGiftRowOf(tab: number, idRaw: unknown, verNum: number = RC_GIFT_VER): RcGift1Row | RcGift2Row | null {
  const id = strOf(idRaw);
  if (!id) return null;
  const rows = tab === 1 ? rcGift2Rows(verNum) : tab === 0 ? rcGift1Rows(verNum) : [];
  return rows.find((r) => r.id === id) ?? null;
}

/** 已购次数（台账读；缺失/脏值一律 0）。 */
export function rcGiftBought(state: RcState, tab: number, idRaw: unknown): number {
  const id = strOf(idRaw);
  if (!id) return 0;
  const book = tab === 1 ? state.gift2 : tab === 0 ? state.gift1 : undefined;
  return Math.max(0, intOf(book?.[id], 0));
}

/** S2C_2133 载荷：IntStrMsgList{list[{intValue=已购次数, strValue=配置 id 原文}], hdEndTime}。
 *  tab 0/1 → 对应表；tab 2 及其它 → 空 list（客户端 renderItem 对 type=2 读 i.id 而 proto 无此字段，必崩）。
 *  hdEndTime 恒空串：仓库内没有活动结束时间来源，不编造。 */
export function rcGiftListPayload(state: RcState, tabRaw: unknown, verNum: number = RC_GIFT_VER): { list: Array<{ intValue: number; strValue: string }>; hdEndTime: string } {
  const tab = intOf(tabRaw, 0);
  const list: Array<{ intValue: number; strValue: string }> = [];
  if (tab === 0 || tab === 1) {
    const rows = tab === 1 ? rcGift2Rows(verNum) : rcGift1Rows(verNum);
    for (const r of rows) list.push({ intValue: rcGiftBought(state, tab, r.id), strValue: r.id });
  }
  return { list, hdEndTime: '' };
}

export interface RcGiftBuyInput {
  playerId: string;
  state?: unknown;
  /** 钱包余额取值：'10001'/'10002' → p.money，'10003'/'10004' → p.gold，其它 -1（无该货币）。 */
  currencyOf?: (cur: string) => number;
}
export interface RcGiftBuyReq { tab: number; id: string; verNum?: number; }
export interface RcGiftBuyResult extends B4Result {
  applied: boolean;
  bought: number;
  nextState: RcState;
}

function rcGiftFail(reason: string, st: RcState): RcGiftBuyResult {
  return { ok: false, code: -1, reason, applied: false, bought: 0, nextState: st };
}

/** 充值礼包第二页（ChongZhiGift2Data，付费行经 474/476 走 GiftData.giftId）：按 giftId 找 tab1 行并记一次已购。
 *  返回更新后的 RcState（未命中返回 null，调用方不写）。 */
export function rcGift2MarkPaidByGiftId(state: unknown, giftIdRaw: unknown): RcState | null {
  const gid = strOf(giftIdRaw);
  if (!gid) return null;
  const row = rcGift2Rows().find((r) => r.giftId === gid);
  if (!row) return null;
  const st = rcStateOf(state);
  const next: RcState = { ...st, gift2: { ...(st.gift2 ?? {}) } };
  const id = String(row.id);
  next.gift2![id] = Math.max(0, intOf(next.gift2![id], 0)) + 1;
  return next;
}

/** C2S_2134 购买一行礼包：买满 buyNum 即封口（buyNum>=1 ⇒ 限购天然就是幂等闸门，不用 3 秒窗口）。
 *  判定链顺序固定为 bad-tab → no-third-page → no-row → limit → iap-only/unsupported-currency → insufficient，
 *  每步一个 reason 便于日志与探针断言。 */
export function rcGiftBuy(input: RcGiftBuyInput, req: RcGiftBuyReq): RcGiftBuyResult {
  const st = rcStateOf(input.state);
  const tab = intOf(req.tab, -1);
  const id = strOf(req.id);
  const verNum = req.verNum == null ? RC_GIFT_VER : intOf(req.verNum, RC_GIFT_VER);
  if (tab !== 0 && tab !== 1 && tab !== 2) return rcGiftFail('bad-tab', st);
  if (tab === 2) return rcGiftFail('no-third-page', st);
  const row = rcGiftRowOf(tab, id, verNum);
  if (!row) return rcGiftFail('no-row', st);
  const bought = rcGiftBought(st, tab, id);
  const buyNum = intOf(row.buyNum, 1);
  if (buyNum > 0 && bought >= buyNum) return rcGiftFail('limit', st);
  const cost = Math.max(0, intOf(row.currPrice, 0));
  const spend: B4Spend[] = [];
  if (cost > 0) {
    if (tab === 1) return rcGiftFail('iap-only', st);
    const moneyType = strOf((row as RcGift1Row).moneyType);
    let key = '';
    if (moneyType === '10003' || moneyType === '10004') key = 'gold';
    else if (moneyType === '10001' || moneyType === '10002') key = 'money';
    if (!key) return rcGiftFail('unsupported-currency', st);
    const bal = input.currencyOf ? input.currencyOf(moneyType) : -1;
    if (bal < cost) return rcGiftFail('insufficient', st);
    spend.push({ tempId: key, count: cost });
  }
  const { items, wallet } = rcSplitAwards(row.awards);
  const next = rcStateOf(st);
  if (tab === 0) next.gift1 = { ...(next.gift1 ?? {}) };
  else next.gift2 = { ...(next.gift2 ?? {}) };
  const book = tab === 0 ? (next.gift1 as Record<string, number>) : (next.gift2 as Record<string, number>);
  book[id] = bought + 1;
  const ledger: Record<string, number> = {};
  ledger['2134|' + tab + '|' + id + '|' + String(bought + 1)] = 1;
  return {
    ok: true,
    code: 0,
    applied: true,
    bought: bought + 1,
    nextState: next,
    spend,
    grants: items,
    wallet,
    ledger,
    state: { recharge: next },
    payload: { it: bought + 1 },
  };
}
