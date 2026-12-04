/**
 * 第 138 轮：XingTu「星图」族（1591 / 1592 / 1593 / 1594）。
 *
 * 整族 hot-only：旧表 proto/msgmap.json 的 req/resp 两侧都完全没有 1591-1606 → index.ts 每个 handler 先判 isHot()。
 * 客户端硬约束（逐条读 client-hot 得到）：
 *   ① 1594 / 登录载荷 xingTuInfo(IdsMsg) 的 strs 每项必须是 **7 位 realId**（5 位 nodeId + 2 位等级）：
 *      XingTuManager.initXingTuInfo 逐项 getXTJiaChengCfg(realId) 再 getXingTuConfig(r.id)，
 *      任一落空就 continue —— 少给节点等于整张星图少块。所以这里**恒发全部 48 个节点**，未点亮的用 "00" 后缀。
 *   ② 1592（重置）的 strs 也走 resetXingtu：它按 realId 取 cfg 拿到 id/maxLv 后把 curLv 置 0，
 *      所以只发已点亮节点的 **等级 0 realId**（id+"00"），避免残留旧 realId 让 labLv 显示错等级。
 *   ③ 1591 的 req 是 IntStrMsg{intValue=0 普通/1 一键, strValue=nodeId}，resp 也是 IntStrMsg，
 *      客户端 onXingTuUpgrade 用 {strValue=nodeId, intValue=新等级} 调 updateXingtuInfo(nodeId, lv)
 *      → 必须回 5 位 nodeId（不是 realId），等级必须 <= maxLv(=20)。
 *   ④ 1593 的 XingTuAttrsInfo.attrs 是 AttrTypeStatistics{type=1 基础 / 2 高级 / 3 特殊, attrs[]}：
 *      客户端 showProps 只认这三个 type，attrName 必须是 XingTuJiaChengData.magicAttrs 里出现过的真键
 *      （getMagicAttrTxt 无判空），attrNum 是字符串。
 *   ⑤ 升级门槛：checkUnlocked = 无前置 或 任一前置节点 curLv >= weight（XingTuData.precondition "10000,1"），
 *      且当前等级 < maxLv，且当前等级那一行的 cost（I0030077,n）付得起。
 *
 * 诚实边界：
 *   - 一键升级（intValue=1）在服务端按「能升多少升多少」循环，与普通升级**同价**（不额外折扣）。
 *   - 1593 的属性是**展示值**（按当前等级逐级累加 XingTuJiaChengData.magicAttrsPars），不写进战斗属性。
 *   - cuiCanCount / shanYaoCount / xingHuiCount / qiJiCount 四个计数客户端只做文案展示，
 *     这里取「点亮节点数 / type1 点亮数 / type2 点亮数 / 满级节点数」的近似口径。
 *   - 1592 重置消耗取 XingTuResetData(xingtu_reset_1) = 10004,50 → 扣 p.gold（绑钻），与其它轮口径一致。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

const cache = new Map<string, Table>();

function table(name: string): Table {
  const hit = cache.get(name);
  if (hit) return hit;
  const raw = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n').filter((l) => l.length > 0);
  const t: Table = { head: (lines[0] ?? '').split(SEP), rows: lines.slice(2).map((l) => l.split(SEP)) };
  cache.set(name, t);
  return t;
}

function col(head: string[], row: string[], name: string, fallback = ''): string {
  const i = head.indexOf(name);
  if (i < 0) return fallback;
  const v = row[i];
  return v === undefined || v === null || v === '' ? fallback : String(v);
}

function ints(v: string): number[] {
  return v ? v.split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n)) : [];
}

/** 「10000,1」→ 前置节点 10000 需要 1 级；「I0030077,10」→ 道具 id + 数量 */
function pairs(v: string): Array<{ id: string; n: number }> {
  return v
    ? v.split(';').map((s) => s.trim()).filter((s) => s.length > 0).map((s) => {
        const [id, n] = s.split(',');
        return { id: String(id ?? '').trim(), n: Number(n ?? 0) };
      })
    : [];
}

export interface XtNode {
  id: string;
  type: number;
  version: number;
  cx: number;
  cy: number;
  /** 前置节点：任一达标即解锁（checkUnlocked 的口径） */
  pre: Array<{ id: string; lv: number }>;
  sub: string[];
}

let _nodes: XtNode[] | null = null;

export function xtNodes(): XtNode[] {
  if (_nodes) return _nodes;
  const t = table('XingTuData.txt');
  _nodes = t.rows
    .filter((r) => col(t.head, r, 'id'))
    .map((r) => ({
      id: col(t.head, r, 'id'),
      type: Number(col(t.head, r, 'type', '1')),
      version: Number(col(t.head, r, 'version', '1')),
      cx: Number(col(t.head, r, 'coordinateX', '0')),
      cy: Number(col(t.head, r, 'coordinateY', '0')),
      pre: pairs(col(t.head, r, 'precondition')).map((p) => ({ id: p.id, lv: p.n })),
      sub: col(t.head, r, 'subordinate') ? col(t.head, r, 'subordinate').split(',').filter(Boolean) : [],
    }));
  return _nodes;
}

export function xtNodeOf(idRaw: string): XtNode | null {
  const id = String(idRaw ?? '').trim();
  return xtNodes().find((n) => n.id === id) ?? null;
}

/** 5 位 nodeId + 2 位等级 = 7 位 realId（XingTuJiaChengData 的 realid 口径） */
export function xtRealId(nodeId: string, lv: number): string {
  return nodeId + String(Math.max(0, Math.trunc(lv))).padStart(2, '0');
}

interface XtRow {
  realid: string;
  id: string;
  lv: number;
  maxLv: number;
  cost: Array<{ id: string; n: number }>;
  attr: string;
  attrNum: number;
}

let _rows: Map<string, XtRow> | null = null;

function rows(): Map<string, XtRow> {
  if (_rows) return _rows;
  const t = table('XingTuJiaChengData.txt');
  const m = new Map<string, XtRow>();
  for (const r of t.rows) {
    const realid = col(t.head, r, 'realid');
    if (!realid) continue;
    m.set(realid, {
      realid,
      id: col(t.head, r, 'id'),
      lv: Number(col(t.head, r, 'lv', '0')),
      maxLv: Number(col(t.head, r, 'maxLv', '20')),
      cost: pairs(col(t.head, r, 'cost')),
      attr: col(t.head, r, 'magicAttrs'),
      attrNum: Number(col(t.head, r, 'magicAttrsPars', '0')),
    });
  }
  _rows = m;
  return m;
}

export function xtRowOf(realId: string): XtRow | null {
  return rows().get(realId) ?? null;
}

export function xtMaxLv(nodeId: string): number {
  const r = xtRowOf(xtRealId(nodeId, 0));
  return r?.maxLv ?? 20;
}

/** 当前等级那一行的升级消耗（等级 0 的行 = 0→1 的代价；满级行 cost 为空即不可再升） */
export function xtCost(nodeId: string, lv: number): Array<{ id: string; n: number }> {
  const r = xtRowOf(xtRealId(nodeId, lv));
  return r ? r.cost : [];
}

/** 台账：nodeId -> 已点亮等级（缺省 0） */
export function xtStateOf(p: PlayerRecord | null | undefined): Record<string, number> {
  if (!p) return {};
  if (!p.xingTu) p.xingTu = { lv: {} };
  if (!p.xingTu.lv) p.xingTu.lv = {};
  return p.xingTu.lv;
}

export function xtLvOf(p: PlayerRecord | null | undefined, nodeId: string): number {
  const st = xtStateOf(p);
  const v = st[nodeId];
  return Number.isFinite(v) ? Number(v) : 0;
}

export function xtLitCount(p: PlayerRecord | null | undefined): number {
  return Object.values(xtStateOf(p)).filter((n) => Number(n) > 0).length;
}

/** 1594 / 登录载荷：全部 48 个节点，每项是当前的 7 位 realId（未点亮 = id+"00"） */
export function xtInitPayload(p: PlayerRecord | null | undefined): { strs: string[] } {
  return { strs: xtNodes().map((n) => xtRealId(n.id, xtLvOf(p, n.id))) };
}

/** 1592：只回已点亮节点的等级 0 realId（客户端按 realId 反查 cfg 后把 curLv 置 0） */
export function xtResetPayload(p: PlayerRecord | null | undefined): { strs: string[] } {
  const st = xtStateOf(p);
  return { strs: Object.keys(st).filter((id) => Number(st[id]) > 0).map((id) => xtRealId(id, 0)) };
}

export function xtCanReset(p: PlayerRecord | null | undefined): boolean {
  return xtLitCount(p) > 0;
}

/** 重置消耗：XingTuResetData(key=xingtu_reset_<ver>) 的 id 列 */
export function xtResetCost(): { tempId: string; count: number } {
  const t = table('XingTuResetData.txt');
  const row = t.rows.find((r) => col(t.head, r, 'key') === 'xingtu_reset_1') ?? t.rows[0];
  const cost = row ? pairs(col(t.head, row, 'id'))[0] : undefined;
  return { tempId: cost?.id ?? '10004', count: cost?.n ?? 50 };
}

/** checkUnlocked 的服务端镜像：无前置，或任一前置节点等级 >= weight */
export function xtUnlocked(p: PlayerRecord | null | undefined, nodeId: string): boolean {
  const node = xtNodeOf(nodeId);
  if (!node) return false;
  if (node.pre.length === 0) return true;
  return node.pre.some((e) => xtLvOf(p, e.id) >= e.lv);
}

export interface XtPlan {
  ok: boolean;
  reason: string;
  /** 5 位 nodeId */
  nodeId: string;
  from: number;
  to: number;
  maxLv: number;
  /** 需要扣除的道具（已按等级逐级累加合并） */
  costs: Array<{ tempId: string; count: number }>;
}

function mergeCosts(out: Map<string, number>, cost: Array<{ id: string; n: number }>): void {
  for (const c of cost) out.set(c.id, (out.get(c.id) ?? 0) + c.n);
}

/** 只算不动档：quick=true 时按「能升多少升多少」循环，普通升级只算一级 */
export function xtPlanUp(
  p: PlayerRecord | null | undefined,
  nodeIdRaw: string,
  quick: boolean,
  countItem: (tempId: string) => number,
): XtPlan {
  const nodeId = String(nodeIdRaw ?? '').trim();
  const base: XtPlan = { ok: false, reason: 'bad-node', nodeId, from: 0, to: 0, maxLv: 0, costs: [] };
  if (!p) return { ...base, reason: 'no-player' };
  if (!xtNodeOf(nodeId)) return base;
  const maxLv = xtMaxLv(nodeId);
  const from = xtLvOf(p, nodeId);
  const out: XtPlan = { ok: false, reason: 'locked', nodeId, from, to: from, maxLv, costs: [] };
  if (!xtUnlocked(p, nodeId)) return out;
  if (from >= maxLv) return { ...out, reason: 'max-lv' };
  const bag = new Map<string, number>();
  const costs = new Map<string, number>();
  let lv = from;
  for (;;) {
    if (lv >= maxLv) break;
    const cost = xtCost(nodeId, lv);
    if (cost.length === 0) break;
    let enough = true;
    for (const c of cost) {
      const have = countItem(c.id) - (bag.get(c.id) ?? 0);
      if (have < c.n) { enough = false; break; }
    }
    if (!enough) break;
    for (const c of cost) bag.set(c.id, (bag.get(c.id) ?? 0) + c.n);
    mergeCosts(costs, cost);
    lv += 1;
    if (!quick) break;
  }
  if (lv === from) {
    const plain = xtCost(nodeId, from);
    const lack = plain.find((c) => countItem(c.id) < c.n);
    return { ...out, reason: lack ? 'no-item' : 'no-cost' };
  }
  return {
    ok: true,
    reason: quick ? 'ok-quick' : 'ok',
    nodeId,
    from,
    to: lv,
    maxLv,
    costs: [...costs.entries()].map(([tempId, count]) => ({ tempId, count })),
  };
}

/** 落档：把节点等级写成 to（扣道具由 handler 用 consumeItems 完成） */
export function xtApplyUp(p: PlayerRecord, plan: XtPlan): number {
  const st = xtStateOf(p);
  st[plan.nodeId] = plan.to;
  return plan.to;
}

/** 1591 的 resp：IntStrMsg{strValue=nodeId, intValue=新等级} */
export function xtUpPayload(nodeId: string, lv: number): { strValue: string; intValue: number } {
  return { strValue: nodeId, intValue: lv };
}

/** 基础 / 高级 / 特殊 属性分组（客户端 showProps 只认 type 1/2/3） */
const BASE_KEYS = new Set([
  'attackStrenVal', 'magicStrenVal', 'defenseVal', 'hpVal', 'liLiangVal', 'minJieVal', 'zhiLiVal',
]);
const SPECIAL_KEYS = new Set([
  'hunLuanShangHaiVal', 'hunLuanVal', 'hunLuanKangXingVal', 'huoYanResistanceVal',
  'bingShuangResistanceVal', 'anYingResistanceVal', 'liLiangMinJieZhiLiVal',
  'baoJiPVPRate', 'mingZhongPVPRate', 'jiSuPVPRate', 'shanDuoPVPRate', 'zhaoJiaPVPRate',
  'jingZhunPVPRate', 'renXingPVPRate', 'geDangPVP', 'playerHarmDeRate',
]);

function attrType(key: string): number {
  if (BASE_KEYS.has(key)) return 1;
  if (SPECIAL_KEYS.has(key)) return 3;
  return 2;
}

/** 1593：按当前等级把每一级的 magicAttrs/magicAttrsPars 累加起来，按 type 1/2/3 分组 */
export function xtAttrsPayload(p: PlayerRecord | null | undefined): {
  attrs: Array<{ type: number; attrs: Array<{ attrName: string; attrNum: string }> }>;
  dianLiangCount: number;
  cuiCanCount: number;
  shanYaoCount: number;
  xingHuiCount: number;
  qiJiCount: number;
} {
  const sum: Record<number, Map<string, number>> = { 1: new Map(), 2: new Map(), 3: new Map() };
  let lit = 0;
  let maxed = 0;
  let type1 = 0;
  let type2 = 0;
  for (const node of xtNodes()) {
    const lv = xtLvOf(p, node.id);
    if (lv <= 0) continue;
    lit += 1;
    if (node.type === 1) type1 += 1;
    if (node.type === 2) type2 += 1;
    if (lv >= xtMaxLv(node.id)) maxed += 1;
    // magicAttrsPars 是「该等级时的累计值」（实测 lv20 = 13200 单调递增），不是每级增量 → 只取当前等级那一行。
    const row = xtRowOf(xtRealId(node.id, lv));
    if (!row || !row.attr) continue;
    for (const key of row.attr.split(';').map((s) => s.trim()).filter(Boolean)) {
      const m = sum[attrType(key)];
      m.set(key, (m.get(key) ?? 0) + row.attrNum);
    }
  }
  const group = (type: number) => ({
    type,
    attrs: [...sum[type].entries()].map(([attrName, n]) => ({ attrName, attrNum: String(Math.trunc(n * 10000) / 10000) })),
  });
  return {
    attrs: [group(1), group(2), group(3)],
    dianLiangCount: lit,
    cuiCanCount: lit,
    shanYaoCount: type1,
    xingHuiCount: type2,
    qiJiCount: maxed,
  };
}
