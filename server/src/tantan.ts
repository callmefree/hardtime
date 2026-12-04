/**
 * 第 262 轮：弹珠小游戏 1852 / 1853 真账本（AprilFools 弹珠页 TanTanView）。
 *
 * 协议（proto/hot/gamepb.proto）：
 *   1852 IntMsg{it}          it=0 免费单抽 / 1 单抽 / 10 十连  → resp IntStrList（每抽一条）
 *   1853 IdMsg{str:LJ.id}    累计档领取                        → resp XunBaoInfo（整面板，与 1851 同构）
 *   1851 (bodyless)          面板刷新                          → resp XunBaoInfo
 *   S2C_44 ItemsResp{items}  发奖弹窗（TantanRewardDlg 按 5*n+t 与 1852.list 逐条配对）
 * ⇒ 1851 / 1852 / 1853 三号都只在热更表存在（老表 proto/msgmap.json 全缺），handler 必须 isHot() 门控。
 *
 * 配置（server/data/config）：
 *   AprilFoolsDanZhuData    id|Type|weight|reward|chanceTxt|minCount|bigReward|verNum|awardCount
 *                           verNum=0 为当前期（30 行：Type1=1-10 / Type2=11-20 / Type3=21-30）
 *   AprilFoolsDanZhuLJData  id|count|item|verNum，verNum=0 五档 60/120/180/240/300
 *   AprilFoolsConstData     旧赛季 20 键 + 第 262 轮追加 5 键（tanXianCost / tanXianCost10 /
 *                           tanXianFreeCount / doubleProbability / fenLieProbability）
 *
 * 客户端消费点（bundle index.js，TanTanView）：
 *   - Msg_1852 只做动画：list[i].strValue 必须是 AprilFoolsDanZhuData 现存 id（.Type 直读不判空），
 *     Type 当袋口下标（1→0 / 2→随机1|2 / 3→3），intValue>1 表示双倍。
 *   - Msg_1851 / 1853 共用同一渲染函数：leijiReward 必须 >=5 行（renderItem 按 strValue 匹配 LJ.id）、
 *     xunBaoNineGridInfo 必须 >=1 行（TantanAwardPreView.gridArr.some 不判空）。
 *
 * 台账 p.aft = { sum, free, freeDay, leiji[], grid[] }：
 *   sum     累计抽取次数（十连 +10），进度条 = sum / LJ 末档 count(300)
 *   free    当日剩余免费次数（跨日按 tanXianFreeCount 重置）
 *   freeDay 免费次数所属日（UTC+8 日键，与客户端本地 0 点 timer 对齐）
 *   leiji   已领累计档 id 列表 → leijiReward[].intValue：2=已领 / 1=可领 / 0=未达
 *   grid    最近 9 次抽中的 AprilFoolsDanZhuData.id（xunBaoNineGridInfo 用）
 *
 * 本地设计值·非官方还原（R5 标注，客户端不读这些字段，只影响产出数量）：
 *   1. sum 语义 = 抽取次数（十连 +10）—— 由 barSp.fillRange = sum/300 与 LJ 档位 60/120/…/300 反推。
 *   2. intValue>1 = 双倍（doubleProbability，缺键退化 0）—— 由 Msg_1852 / TantanRewardDlg 的 >1 判定反推。
 *   3. awardCount 解释为「该行单次产出份数」（reward 的 count × awardCount，缺省/负值按 1）。
 *   4. minCount>0 且 bigReward=1 的行解释为「第 minCount 抽保底该行」（当前期只有 id=21，minCount=201）。
 *   5. 免费次数按 UTC+8 日切重置（客户端 timer 用设备本地 0 点；容器 TZ=UTC，故显式 +8）。
 *   6. xunBaoNineGridInfo 内容 = 最近 9 抽的 id，intValue 恒 1（官方九宫格语义未还原）。
 * 未建模（deferred-external，无线上样本）：官方 RNG 权重归一方式、十连保底序列、稀有投放上限 ——
 *   captures/ 里 1852/1853 样本为 0，只能等真机抓包（弹珠页在整包内无 showDlg 入口）。
 */
import { constOf, parsePair, readTable } from './modules/activity/aprilfools.ts';

const VER = '0';

/** 抽中池行（AprilFoolsDanZhuData，verNum=0）。 */
export interface TanRow {
  id: string;
  type: number;
  weight: number;
  reward: [string, number] | null;
  minCount: number;
  bigReward: number;
  awardCount: number;
}

let tanCache: TanRow[] | null = null;

/** 当前期抽奖池（verNum=0；该期不存在时退化全表），按 id 数值升序。 */
export function tanRows(): TanRow[] {
  if (tanCache) return tanCache;
  const all = readTable('AprilFoolsDanZhuData');
  const zero = all.filter((r) => String(r.verNum ?? '').trim() === VER);
  const src = zero.length ? zero : all;
  tanCache = src
    .map((r) => ({
      id: String(r.id ?? '').trim(),
      type: Math.trunc(Number(r.Type) || 0),
      weight: Math.max(0, Math.trunc(Number(r.weight) || 0)),
      reward: parsePair(r.reward),
      minCount: Math.max(0, Math.trunc(Number(r.minCount) || 0)),
      bigReward: Math.trunc(Number(r.bigReward) || 0),
      awardCount: Math.trunc(Number(r.awardCount) || 0),
    }))
    .filter((r) => r.id !== '')
    .sort((a, b) => Number(a.id) - Number(b.id) || a.id.localeCompare(b.id));
  return tanCache;
}

export function tanRowOf(id: unknown): TanRow | null {
  const key = String(id ?? '').trim();
  if (!key) return null;
  return tanRows().find((r) => r.id === key) ?? null;
}

/** 累计档位行（AprilFoolsDanZhuLJData，verNum=0），按 count 升序。 */
export interface TanLJRow {
  id: string;
  count: number;
  item: [string, number] | null;
}

let ljCache: TanLJRow[] | null = null;

export function tanLJRows(): TanLJRow[] {
  if (ljCache) return ljCache;
  const all = readTable('AprilFoolsDanZhuLJData');
  const zero = all.filter((r) => String(r.verNum ?? '').trim() === VER);
  const src = zero.length ? zero : all;
  ljCache = src
    .map((r) => ({ id: String(r.id ?? '').trim(), count: Math.max(0, Math.trunc(Number(r.count) || 0)), item: parsePair(r.item) }))
    .filter((r) => r.id !== '')
    .sort((a, b) => a.count - b.count || Number(a.id) - Number(b.id));
  return ljCache;
}

export function tanLJRowOf(id: unknown): TanLJRow | null {
  const key = String(id ?? '').trim();
  if (!key) return null;
  return tanLJRows().find((r) => r.id === key) ?? null;
}

/** 抽取消耗：count>=10 用 tanXianCost10，否则 tanXianCost；缺键返回 null（不猜）。 */
export function tanCost(count: number): [string, number] | null {
  const key = Number(count) >= 10 ? 'tanXianCost10' : 'tanXianCost';
  return parsePair(constOf(key));
}

/** 每日免费次数（tanXianFreeCount）；缺键返回 0（不给假免费）。 */
export function tanFreeMax(): number {
  const n = Math.trunc(Number(constOf('tanXianFreeCount')) || 0);
  return Math.max(0, n);
}

/** 双倍概率（doubleProbability），缺键 0。 */
export function tanDoubleRate(): number {
  const n = Number(constOf('doubleProbability'));
  return Number.isFinite(n) && n > 0 ? Math.min(1, n) : 0;
}

export interface TanState {
  sum: number;
  free: number;
  freeDay: string;
  leiji: string[];
  grid: string[];
}

const GRID_KEEP = 9;

/** 本地设计值：免费次数按 UTC+8 日切（客户端 timer 用设备本地 0 点，容器 TZ=UTC 会差 8h）。 */
const TAN_DAY_OFFSET_MIN = 480;

function todayKey(now: number = Date.now()): string {
  return new Date(now + TAN_DAY_OFFSET_MIN * 60000).toISOString().slice(0, 10);
}

/** 读取（并在跨日时重置免费次数）玩家台账；p 为空时给只读默认值。 */
export function tanStateOf(p: any, now: number = Date.now()): TanState {
  const day = todayKey(now);
  if (!p) return { sum: 0, free: tanFreeMax(), freeDay: day, leiji: [], grid: [] };
  const raw = (p.aft ?? {}) as any;
  const sum = Math.max(0, Math.trunc(Number(raw.sum) || 0));
  const freeDay = String(raw.freeDay ?? '').trim();
  const freeRaw = Math.max(0, Math.trunc(Number(raw.free) || 0));
  const free = freeDay === day ? freeRaw : tanFreeMax();
  const leiji = Array.isArray(raw.leiji) ? raw.leiji.map((x: any) => String(x)).filter((x: string) => x !== '') : [];
  const grid = Array.isArray(raw.grid) ? raw.grid.map((x: any) => String(x)).filter((x: string) => x !== '') : [];
  return { sum, free, freeDay: day, leiji, grid: grid.slice(-GRID_KEEP) };
}

function tanWrite(p: any, st: TanState): void {
  if (!p) return;
  p.aft = { sum: st.sum, free: st.free, freeDay: st.freeDay, leiji: st.leiji.slice(), grid: st.grid.slice(-GRID_KEEP) };
}

/** 累计档位状态：2=已领 / 1=可领 / 0=未达。 */
export function tanLJStateOf(st: TanState, row: TanLJRow): number {
  if (st.leiji.includes(row.id)) return 2;
  return st.sum >= row.count ? 1 : 0;
}

/** XunBaoInfo 回包（1851 / 1853 共用）。字段齐全，保证客户端渲染不崩。 */
export function tanBody(p: any) {
  const st = tanStateOf(p);
  const leijiReward = tanLJRows().map((r) => ({ strValue: r.id, intValue: tanLJStateOf(st, r) }));
  // 恒 9 格：抽过的格 intValue=1（客户端按 Type 找袋口），空位 intValue=0 占位 —— 不判空的 gridArr.some 能安全跑。
  const grid = st.grid.map((id) => ({ intValue: 1, strValue: id }));
  while (grid.length < GRID_KEEP) grid.push({ intValue: 0, strValue: '' });
  return {
    xunBaoSumCount: st.sum,
    leijiReward,
    xunBaoState: leijiReward.some((x) => x.intValue === 1) ? 1 : 0,
    baoXiangCount: 0,
    baoXiangQuality: 0,
    xunBaoDouble: 0,
    xunBaoNineGridInfo: grid,
    items: [],
    starLv: 0,
    starNum: 0,
    freeCount: st.free,
  };
}

export interface TanPlan {
  ok: boolean;
  reason?: string;
  count: number;
  free: boolean;
  pay: [string, number] | null;
}

/** 抽取前置校验（不写台账、不扣道具）：it 只能是 0 / 1 / 10；0 需要当日免费次数 > 0。 */
export function tanDrawPlan(p: any, itRaw: unknown): TanPlan {
  const n = Math.trunc(Number(itRaw));
  if (n !== 0 && n !== 1 && n !== 10) return { ok: false, reason: 'bad-it', count: 0, free: false, pay: null };
  if (n === 0) {
    const st = tanStateOf(p);
    if (st.free <= 0) return { ok: false, reason: 'no-free', count: 1, free: true, pay: null };
    return { ok: true, count: 1, free: true, pay: null };
  }
  const pay = tanCost(n);
  if (!pay) return { ok: false, reason: 'no-cost', count: n, free: false, pay: null };
  return { ok: true, count: n, free: false, pay };
}

export interface TanItem {
  tempId: string;
  count: number;
}

export interface TanDrawResult {
  ok: boolean;
  reason?: string;
  count: number;
  list: { intValue: number; strValue: string }[];
  items: TanItem[];
  state: TanState;
}

function tanPick(rand: () => number): TanRow | null {
  // 保底行（bigReward=1）不进权池，只在第 minCount 抽强制命中。
  const pool = tanRows().filter((r) => r.bigReward !== 1 && r.weight > 0);
  if (!pool.length) return null;
  let total = 0;
  for (const r of pool) total += r.weight;
  const raw = Number(rand());
  const t = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  let acc = t * total;
  for (const r of pool) {
    acc -= r.weight;
    if (acc < 0) return r;
  }
  return pool[pool.length - 1];
}

/**
 * 抽取落账（调用方必须先按 plan.pay 扣道具）。
 * 返回 list（IntStrList.list，逐抽一条）与 items（S2C_44 发奖，顺序与 list 逐条对应）。
 */
export function tanDrawApply(p: any, itRaw: unknown, rand: () => number = Math.random): TanDrawResult {
  const plan = tanDrawPlan(p, itRaw);
  const base = tanStateOf(p);
  if (!p) return { ok: false, reason: 'no-player', count: 0, list: [], items: [], state: base };
  if (!plan.ok) return { ok: false, reason: plan.reason, count: plan.count, list: [], items: [], state: base };
  const st = tanStateOf(p);
  const big = tanRows().find((r) => r.bigReward === 1 && r.minCount > 0) ?? null;
  const dblRate = tanDoubleRate();
  const list: { intValue: number; strValue: string }[] = [];
  const items: TanItem[] = [];
  for (let i = 0; i < plan.count; i++) {
    const ordinal = st.sum + 1;
    const row = big && ordinal === big.minCount ? big : tanPick(rand);
    if (!row) return { ok: false, reason: 'no-row', count: plan.count, list: [], items: [], state: base };
    st.sum += 1;
    const dbl = dblRate > 0 && Number(rand()) < dblRate;
    const copies = Math.max(1, row.awardCount);
    const n = (row.reward ? row.reward[1] : 0) * copies * (dbl ? 2 : 1);
    list.push({ intValue: dbl ? 2 : 1, strValue: row.id });
    items.push({ tempId: row.reward ? row.reward[0] : '', count: Math.max(1, n) });
    st.grid.push(row.id);
    if (st.grid.length > GRID_KEEP) st.grid.splice(0, st.grid.length - GRID_KEEP);
  }
  if (plan.free) st.free = Math.max(0, st.free - 1);
  st.freeDay = todayKey();
  tanWrite(p, st);
  return { ok: true, count: plan.count, list, items, state: st };
}

export interface TanClaimResult {
  ok: boolean;
  reason?: string;
  row: TanLJRow | null;
  state: TanState;
}

/** 累计档领取（幂等：已领 → already，未达 → not-ready）。 */
export function tanLJClaim(p: any, idRaw: unknown): TanClaimResult {
  const base = tanStateOf(p);
  const id = String(idRaw ?? '').trim();
  const row = tanLJRowOf(id);
  if (!p) return { ok: false, reason: 'no-player', row: null, state: base };
  if (!row) return { ok: false, reason: 'no-row', row: null, state: base };
  const st = tanStateOf(p);
  if (st.leiji.includes(row.id)) return { ok: false, reason: 'already', row, state: st };
  if (st.sum < row.count) return { ok: false, reason: 'not-ready', row, state: st };
  st.leiji.push(row.id);
  tanWrite(p, st);
  return { ok: true, row, state: st };
}

/** GM：把累计抽取次数置成 n（保留免费次数/已领档位/最近抽中；重测累计档门槛用）。 */
export function tanSetSum(p: any, nRaw: unknown): number {
  const n = Math.max(0, Math.trunc(Number(nRaw) || 0));
  if (!p) return n;
  const st = tanStateOf(p);
  st.sum = n;
  tanWrite(p, st);
  return n;
}

/** GM：清空弹珠台账。 */
export function tanReset(p: any): void {
  if (p) delete p.aft;
}
