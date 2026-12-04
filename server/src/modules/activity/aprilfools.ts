/**
 * 第 112 轮：愚人节寻宝 AprilFoolsXunBaoView 族（909 / 910 / 912 / 913 / 914）占位。
 * 第 203 轮：升级为真实台账模型，并接上同玩法的星耀寻宝面板 1857 / 1858 / 1859。
 *
 * 九个号共用 XunBaoInfo 回包（proto/hot/gamepb.proto:2840）：
 *   909  (bodyless)                 面板刷新
 *   910  IdMsg{str:档位id}          累计箱领取（按 AprilFoolsXunBaoData.count 次数门槛）
 *   912  Int2Msg{it1:1|10,it2:skip} 抽取
 *   913  IntMsg{it:1|10}            九宫格继续抽（按抽取次数处理）
 *   914  (bodyless)                 继续
 *   1857 (bodyless)                 星耀升星
 *   1858 (bodyless)                 拉星耀状态（AprilFoolsZhuanPanView.refresh 触发）
 *   1859 Int2Msg{it1:1|10,it2:skip} 星耀寻宝抽取
 *
 * 只有 starLv / starNum / leijiReward / xunBaoSumCount / xunBaoState 是真实台账字段：
 *   - sum     累计寻宝次数，来自玩家真实抽取（AprilFoolsXunBaoData.count 是档位门槛）
 *   - starLv  星耀等级 1..7（AprilFoolsXingYaoYLData.startLv），升到 7 后 stop
 *   - starNum 星耀值，每次抽取按 addNum（"1~3" → 1..3 随机）累加；升星消耗 needNum（不足不许升）
 *   - leiji   已领取的累计档位 id 列表 → leijiReward[].intValue：2=已领 / 1=可领 / 0=未达
 *
 * 仍未建模（保持占位，不外发假数据）：
 *   - xunBaoNineGridInfo 九宫格逐格进度（AprilFoolsXingYaoData 的 weight/awardCount 语义未在
 *     客户端侧确认，属另一套 AprilFoolsDrawAwardView 逻辑）→ 固定 9 行 intValue=0
 *   - baoXiangCount / baoXiangQuality / xunBaoDouble（宝箱与双倍）→ 恒 0
 *   - items 恒空：抽取本身不发道具，奖励走累计档（客户端 items 非空才弹 ShowRewardView）
 *   - freeCount 恒 3：全仓无配置来源，沿用第 112 轮占位值，AprilFoolsZhuanPanView / DrawAwardView
 *     都不读该字段（已按 S2C 切片确认）
 *
 * 载荷不变量（protobufjs defaults:false）：
 *  1. leijiReward (IntStrMsg[]) 必须 >=5 行：客户端 onShowAward 用 slice(0,5).every(x=>2==x.intValue)
 *     判满档，renderItem 用 find(x=>x.strValue==cfg.id) 匹配配置 id。
 *  2. xunBaoNineGridInfo 必须 >=1 行：DrawAwardView.refresh 用 filter/find/setData。
 *  3. 所有号 resp=XunBaoInfo 且旧表 req/resp 全缺 ⇒ 只能 isHot() 下 ctx.send，旧表走 ackCode。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

export function readTable(name: string): Row[] {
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

/** "tempId,count" → [tempId, count]；空串/格式不对返回 null。 */
export function parsePair(raw: unknown): [string, number] | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const parts = s.split(',');
  if (parts.length < 2) return null;
  const id = parts[0].trim();
  const n = Number(parts[1]);
  if (!id || !Number.isFinite(n) || n <= 0) return null;
  return [id, Math.trunc(n)];
}

/** "1~3" / "2" → [min, max]（含端点）；非法回 [1,1]。 */
function parseRange(raw: unknown): [number, number] {
  const s = String(raw ?? '').trim();
  const parts = s.split('~');
  const lo = Number(parts[0]);
  const hi = parts.length > 1 ? Number(parts[1]) : lo;
  if (!Number.isFinite(lo) || lo <= 0) return [1, 1];
  const a = Math.max(1, Math.trunc(lo));
  const b = Number.isFinite(hi) && hi >= a ? Math.trunc(hi) : a;
  return [a, b];
}

export function constOf(key: string): string {
  const row = readTable('AprilFoolsConstData').find((r) => String(r.key ?? '') === key);
  return String(row?.value ?? '').trim();
}

/** 累计档位：AprilFoolsXunBaoData（id/count/item/verNum），verNum=0 为当前期，按 count 升序。 */
export interface AfLeijiRow {
  id: string;
  count: number;
  item: [string, number] | null;
}

let leijiCache: AfLeijiRow[] | null = null;
export function afLeijiRows(): AfLeijiRow[] {
  if (leijiCache) return leijiCache;
  const all = readTable('AprilFoolsXunBaoData');
  const zero = all.filter((r) => String(r.verNum ?? '') === '0');
  const src = zero.length ? zero : all;
  leijiCache = src
    .map((r) => ({ id: String(r.id ?? '').trim(), count: Math.max(0, Math.trunc(Number(r.count) || 0)), item: parsePair(r.item) }))
    .filter((r) => r.id !== '')
    .sort((a, b) => a.count - b.count || a.id.localeCompare(b.id));
  return leijiCache;
}

/** 星耀等级配置：AprilFoolsXingYaoYLData（startLv/quality/needNum/addNum/costItems）。 */
export interface AfStarRow {
  lv: number;
  quality: string;
  needNum: number;
  addMin: number;
  addMax: number;
  cost: [string, number] | null;
}

let starCache: AfStarRow[] | null = null;
export function afStarRows(): AfStarRow[] {
  if (starCache) return starCache;
  starCache = readTable('AprilFoolsXingYaoYLData')
    .map((r) => {
      const [lo, hi] = parseRange(r.addNum);
      return {
        lv: Math.trunc(Number(r.startLv) || 0),
        quality: String(r.quality ?? '').trim(),
        needNum: Math.max(0, Math.trunc(Number(r.needNum) || 0)),
        addMin: lo,
        addMax: hi,
        cost: parsePair(r.costItems),
      };
    })
    .filter((r) => r.lv >= 1)
    .sort((a, b) => a.lv - b.lv);
  return starCache;
}

export function afStarRowOf(lv: number): AfStarRow | null {
  const n = Math.trunc(Number(lv) || 0);
  return afStarRows().find((r) => r.lv === n) ?? null;
}

export function afFirstLv(): number {
  const rows = afStarRows();
  return rows.length ? rows[0].lv : 1;
}

export function afMaxLv(): number {
  const rows = afStarRows();
  return rows.length ? rows[rows.length - 1].lv : 1;
}

/** 抽取消耗：count>=10 用 xunBaoCost10，否则 xunBaoCost（AprilFoolsConstData）。 */
export function afDrawCost(count: number): [string, number] | null {
  const key = Number(count) >= 10 ? 'xunBaoCost10' : 'xunBaoCost';
  return parsePair(constOf(key));
}

export interface AfState {
  sum: number;
  starLv: number;
  starNum: number;
  leiji: string[];
}

/** 读取（并在必要时初始化）玩家台账；p 为空时返回一份只读默认值。 */
export function afStateOf(p: any): AfState {
  const first = afFirstLv();
  if (!p) return { sum: 0, starLv: first, starNum: 0, leiji: [] };
  const raw = (p.af ?? {}) as any;
  const sum = Math.max(0, Math.trunc(Number(raw.sum) || 0));
  const starNum = Math.max(0, Math.trunc(Number(raw.starNum) || 0));
  const lvRaw = Math.trunc(Number(raw.starLv) || 0);
  const starLv = lvRaw >= 1 ? lvRaw : first;
  const leiji = Array.isArray(raw.leiji) ? raw.leiji.map((x: any) => String(x)).filter((x: string) => x !== '') : [];
  return { sum, starLv, starNum, leiji };
}

function afWrite(p: any, st: AfState): void {
  if (!p) return;
  p.af = { sum: st.sum, starLv: st.starLv, starNum: st.starNum, leiji: st.leiji.slice() };
}

/** 累计档位状态：2=已领 / 1=可领 / 0=未达。 */
export function afLeijiStateOf(st: AfState, row: AfLeijiRow): number {
  if (st.leiji.includes(row.id)) return 2;
  return st.sum >= row.count ? 1 : 0;
}

/** 九宫格行数（AprilFoolsConstData.geZiCountMax=9），恒 >=1 行。 */
function gridRows() {
  const n = Math.max(1, Math.min(81, Number(constOf('geZiCountMax')) || 9));
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ intValue: 0, strValue: '' });
  return rows;
}

/** XunBaoInfo 回包（九个号共用）。p 为空时给默认值，保证客户端渲染不崩。 */
export function afBody(p: any) {
  const st = afStateOf(p);
  const leijiReward = afLeijiRows().map((r) => ({ strValue: r.id, intValue: afLeijiStateOf(st, r) }));
  return {
    xunBaoSumCount: st.sum,
    leijiReward,
    xunBaoState: leijiReward.some((x) => x.intValue === 1) ? 1 : 0,
    baoXiangCount: 0,
    baoXiangQuality: 0,
    xunBaoDouble: 0,
    xunBaoNineGridInfo: gridRows(),
    items: [],
    starLv: st.starLv,
    starNum: st.starNum,
    freeCount: 3,
  };
}

/** 兼容第 112 轮的旧导出名。 */
export function xunBaoPayload(p?: any) {
  return afBody(p ?? null);
}

export interface AfPlan {
  ok: boolean;
  reason?: string;
  count: number;
  pay: [string, number] | null;
}

/** 抽取前置校验（不写台账）：count 只能是 1 或 10，且抽取消耗必须可读。 */
export function afDrawPlan(countRaw: unknown): AfPlan {
  const n = Math.trunc(Number(countRaw) || 0);
  if (n !== 1 && n !== 10) return { ok: false, reason: 'bad-count', count: 0, pay: null };
  const pay = afDrawCost(n);
  if (!pay) return { ok: false, reason: 'no-cost', count: n, pay: null };
  return { ok: true, count: n, pay };
}

export interface AfDrawResult {
  ok: boolean;
  reason?: string;
  count: number;
  gain: number;
  state: AfState;
}

/** 抽取落账（调用方必须先扣 pay 的道具）：sum += count，starNum += 每次 1..addMax 的随机值。 */
export function afDrawApply(p: any, countRaw: unknown, rand: () => number = Math.random): AfDrawResult {
  if (!p) return { ok: false, reason: 'no-player', count: 0, gain: 0, state: afStateOf(null) };
  const plan = afDrawPlan(countRaw);
  if (!plan.ok) return { ok: false, reason: plan.reason, count: plan.count, gain: 0, state: afStateOf(p) };
  const st = afStateOf(p);
  const row = afStarRowOf(st.starLv) ?? afStarRows()[0] ?? null;
  const lo = row ? row.addMin : 1;
  const hi = row ? Math.max(lo, row.addMax) : lo;
  let gain = 0;
  for (let i = 0; i < plan.count; i++) {
    const r = Number(rand());
    const t = Number.isFinite(r) ? Math.min(0.999999, Math.max(0, r)) : 0;
    gain += lo + Math.floor(t * (hi - lo + 1));
  }
  st.sum += plan.count;
  st.starNum += gain;
  afWrite(p, st);
  return { ok: true, count: plan.count, gain, state: st };
}

export interface AfStarPlan {
  ok: boolean;
  reason?: string;
  lv: number;
  nextLv: number;
  needNum: number;
  pay: [string, number] | null;
}

/** 升星前置校验（不写台账）：starNum >= needNum(当前级) 且存在下一级。 */
export function afStarPlan(p: any): AfStarPlan {
  const st = afStateOf(p);
  const row = afStarRowOf(st.starLv);
  if (!row) return { ok: false, reason: 'unknown-lv', lv: st.starLv, nextLv: 0, needNum: 0, pay: null };
  const next = afStarRowOf(st.starLv + 1);
  if (!next) return { ok: false, reason: 'max-lv', lv: st.starLv, nextLv: 0, needNum: row.needNum, pay: row.cost };
  if (st.starNum < row.needNum) return { ok: false, reason: 'not-enough', lv: st.starLv, nextLv: next.lv, needNum: row.needNum, pay: row.cost };
  return { ok: true, lv: st.starLv, nextLv: next.lv, needNum: row.needNum, pay: row.cost };
}

/** 升星落账（调用方必须先扣 pay）：starLv→nextLv，starNum 扣掉本级 needNum（余量保留）。 */
export function afStarApply(p: any): AfStarPlan & { state: AfState } {
  const plan = afStarPlan(p);
  if (!plan.ok) return { ...plan, state: afStateOf(p) };
  const st = afStateOf(p);
  st.starLv = plan.nextLv;
  st.starNum = Math.max(0, st.starNum - plan.needNum);
  afWrite(p, st);
  return { ...plan, state: st };
}

export interface AfClaimResult {
  ok: boolean;
  reason?: string;
  row?: AfLeijiRow;
  state: AfState;
}

/** 累计档位领取：次数达标且未领过才成功。 */
export function afLeijiClaim(p: any, idRaw: unknown): AfClaimResult {
  if (!p) return { ok: false, reason: 'no-player', state: afStateOf(null) };
  const id = String(idRaw ?? '').trim();
  const row = afLeijiRows().find((r) => r.id === id);
  if (!row) return { ok: false, reason: 'unknown-id', state: afStateOf(p) };
  const st = afStateOf(p);
  if (st.leiji.includes(row.id)) return { ok: false, reason: 'already', row, state: st };
  if (st.sum < row.count) return { ok: false, reason: 'not-ready', row, state: st };
  st.leiji.push(row.id);
  afWrite(p, st);
  return { ok: true, row, state: st };
}

/** 清空台账（GM/单测用），返回清掉的累计档条数。 */
export function afReset(p: any): number {
  if (!p) return 0;
  const st = afStateOf(p);
  const n = st.leiji.length;
  p.af = { sum: 0, starLv: afFirstLv(), starNum: 0, leiji: [] };
  return n;
}
