// 幻化（HuanHua）族：691 解锁 / 692 应用外观 / 693 宝箱领取 / 694 方案保存 / 695 方案改名 / 696 面板同步。
// 客户端（client-hot/HuanhuaManager.ts）口径：
//   - S2C_696 HuanHuaResp{huanHua:[{id,state}], lockNum, rewardState:[{strValue:boxId,intValue:status}],
//     huanHuaSuit:[{id,name,suit:[{intValue:部位,strValue:幻化装备id}]}], gatherState}
//     其中 state 0=Locked / 1=UnLocked / 2=CanUnlock / 3=NoUse / 4=Using；box status 0=未达成 / 1=可领 / 2=已领。
//   - UnlockHuanDlg 691 发 {huanHuaId,isEquip,itemId}，解锁价 = HuanhuaData.unlockCost（幻化币 net_huanCoin=10023）。
//   - HuanhuaView 692 发 {weidu,equipList:[{uuid,huanhuaId,huanHEquipId}]}，费用 = Σ max(0,lv-25)*HuanhuaCostData[equipMainType].huanHuaCostBase。
//   - HuanCollectRewardDlg 693 发 {str:boxId}；门槛 = HuanhuaBoxData.unlockNum（已解锁幻化数量）。
//   - HuanhuaPlan 694 发 {str:planId,list:[{intValue:部位,strValue:幻化装备id}]}；695 发 {strValue:planId,strValue2:新名字} 并回显 Str2Msg。
// 诚实边界：幻化币按「属性通道 10023」建模（本仓库用 p.huanCoin 顶替，登录与变动时 pushAttrs 同步）；
// 692 只在映射真的变化时收费（重复下发同一次外观不扣费，探针可幂等）；
// 方案列表先给 8 个 HuanHuaPlanData type=0 的自定义方案，方案 1 预置一行占位部位（客户端 initHuanSuitSelf 直接读 e.suit.length，
// 空 repeated 被 protobuf 省略成 undefined 会抛 TypeError），占位行 strValue 为空串表示该部位没有幻化外观。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const url = (name: string) => new URL(`../../../data/config/${name}`, import.meta.url).pathname;

interface RawTable {
  cols: Map<string, number>;
  rows: string[][];
}

function readTable(name: string): RawTable {
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(url(name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch {
    // 表缺失时退化成空表：面板拿到空列表而不是 500
  }
  return { cols, rows };
}

const num = (v: string | undefined): number => {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
};
const numList = (v: string | undefined): number[] =>
  String(v ?? '')
    .split(/[,;&]/)
    .map((s) => s.trim())
    .filter((s) => s !== '')
    .map(num)
    .filter((n) => Number.isFinite(n));
const strList = (v: string | undefined): string[] =>
  String(v ?? '')
    .split(/[,;&]/)
    .map((s) => s.trim())
    .filter((s) => s !== '');

export interface HhRow {
  id: string;
  vocation: number[];
  place: number[];
  /** 解锁所需装备（幻化来自装备） */
  tempIds: string[];
  /** 解锁所需道具（幻化来自道具） */
  itemId: string;
  /** 解锁消耗的幻化币（net_huanCoin=10023） */
  unlockCost: number;
  showEquipId: string;
  equipMainType: number;
  canShow2: number;
}

export interface HhBox {
  id: number;
  /** 门槛：已解锁幻化数量 */
  unlockNum: number;
  rewards: Array<{ tempId: string; count: number }>;
}

export interface HhPlan {
  id: number;
  /** 0 = 自定义方案（玩家可存），1 = 系统套装 */
  type: number;
  vocation: number;
  text: string;
  suit: Array<{ part: number; equipId: string }>;
}

const ROWS: HhRow[] = (() => {
  const t = readTable('HuanhuaData.txt');
  const c = (n: string) => t.cols.get(n) ?? -1;
  const I = c('huanHuaId');
  if (I < 0) return [];
  const out: HhRow[] = [];
  for (const f of t.rows) {
    const id = String(f[I] ?? '').trim();
    if (!id) continue;
    out.push({
      id,
      vocation: numList(f[c('vocation')]),
      place: numList(f[c('place')]),
      tempIds: strList(f[c('tempIds')]),
      itemId: String(f[c('itemId')] ?? '').trim(),
      unlockCost: num(f[c('unlockCost')]),
      showEquipId: String(f[c('showEquipId')] ?? '').trim(),
      equipMainType: num(f[c('equipMainType')]),
      canShow2: num(f[c('canShow2')]),
    });
  }
  return out;
})();

const COST_BASE: Map<number, number> = (() => {
  const t = readTable('HuanhuaCostData.txt');
  const c = (n: string) => t.cols.get(n) ?? -1;
  const m = new Map<number, number>();
  if (c('equipMainType') < 0) return m;
  for (const f of t.rows) m.set(num(f[c('equipMainType')]), num(f[c('huanHuaCostBase')]));
  return m;
})();

export const HH_BOXES: HhBox[] = (() => {
  const t = readTable('HuanhuaBoxData.txt');
  const c = (n: string) => t.cols.get(n) ?? -1;
  const out: HhBox[] = [];
  if (c('id') < 0) return out;
  for (const f of t.rows) {
    const id = num(f[c('id')]);
    if (!id) continue;
    const rewards = String(f[c('huanHuaReward')] ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const [tid, cnt] = s.split(',');
        return { tempId: String(tid ?? '').trim(), count: num(cnt) || 1 };
      })
      .filter((r) => r.tempId);
    out.push({ id, unlockNum: num(f[c('unlockNum')]), rewards });
  }
  return out;
})();

export const HH_PLANS: HhPlan[] = (() => {
  const t = readTable('HuanHuaPlanData.txt');
  const c = (n: string) => t.cols.get(n) ?? -1;
  const out: HhPlan[] = [];
  if (c('id') < 0) return out;
  for (const f of t.rows) {
    const id = num(f[c('id')]);
    if (!id) continue;
    const suit = String(f[c('huanHuaSuit')] ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const bar = s.lastIndexOf(';');
        return { equipId: s.slice(0, bar).trim(), part: num(s.slice(bar + 1)) };
      })
      .filter((r) => r.equipId);
    out.push({
      id,
      type: num(f[c('type')]),
      vocation: num(f[c('vocation')]),
      text: String(f[c('text')] ?? '').trim(),
      suit,
    });
  }
  return out;
})();

export function hhRowById(id: string): HhRow | undefined {
  return ROWS.find((r) => r.id === id);
}
export function hhCostBase(equipMainType: number): number {
  return COST_BASE.get(equipMainType) ?? 0;
}
/** 客户端 HuanhuaView 的收费口径：max(0, 角色等级 - 25) * huanHuaCostBase */
export function hhApplyCost(level: number, equipMainType: number): number {
  return Math.max(0, level - 25) * hhCostBase(equipMainType);
}

export interface HhPlanSave {
  name: string;
  suit: Array<{ part: number; equipId: string }>;
}
export interface HhState {
  unlocked: Record<string, number>;
  plans: Record<string, HhPlanSave>;
  boxes: Record<string, number>;
}

export function hhState(p: PlayerRecord): HhState {
  p.huanhua ??= {};
  p.huanhua.unlocked ??= {};
  p.huanhua.plans ??= {};
  p.huanhua.boxes ??= {};
  return p.huanhua as HhState;
}

/** 解锁所需的装备/道具玩家是否持有 */
export function hhOwns(p: PlayerRecord, row: HhRow): boolean {
  const items = p.items ?? [];
  if (row.itemId && items.some((i) => i.tempId === row.itemId && (i.count ?? 0) > 0)) return true;
  return row.tempIds.some((t) => items.some((i) => i.tempId === t && (i.count ?? 0) > 0));
}

/**
 * 0 = Locked / 1 = UnLocked / 2 = CanUnlock（客户端 HuanHuaStatus）
 *
 * 2026-11-22 真机取证：H1000014 / H1000023 这类「整件幻化」行 place=0、tempIds 为空、只有 itemId，
 * 旧客户端 HuanhuaManager._init / initHuanhuaInfos 会直接读 place.length / tempIds.length 抛
 * `TypeError: Cannot read properties of null (reading 'length')`（dispatch 696 报一次）。
 * 修法在客户端侧（tools/repack.py 补丁 10-12 给三处加 null 兜底），服务端语义保持原样。
 */
export function hhRowState(p: PlayerRecord, row: HhRow): number {
  const st = hhState(p);
  if (st.unlocked[row.id]) return 1;
  return hhOwns(p, row) ? 2 : 0;
}

export function hhUnlockedCount(p: PlayerRecord): number {
  return Object.keys(hhState(p).unlocked).length;
}

/** 宝箱状态：0 未达成 / 1 可领 / 2 已领（client-hot/HuanCollectRewardDlg.ts） */
export function hhBoxStatus(p: PlayerRecord, box: HhBox): number {
  const st = hhState(p);
  if (st.boxes[String(box.id)] === 2) return 2;
  return hhUnlockedCount(p) >= box.unlockNum ? 1 : 0;
}

/** 玩家自己的自定义方案（HuanHuaPlanData type=0，客户端 huanHPlanSelf 的 tab 来源） */
export function hhCustomPlans(): HhPlan[] {
  const list = HH_PLANS.filter((r) => r.type === 0);
  return list.length ? list : [{ id: 1, type: 0, vocation: 0, text: '方案1', suit: [] }];
}

/** S2C_696 HuanHuaResp：客户端 initHuanhuaInfos 直接吃这五个字段 */
export function hhInfoPayload(p: PlayerRecord) {
  const st = hhState(p);
  const huanHua = ROWS.map((r) => ({ id: r.id, state: hhRowState(p, r) }));
  const lockNum = ROWS.reduce((n, r) => n + (hhRowState(p, r) === 0 ? 1 : 0), 0);
  const rewardState = HH_BOXES.map((b) => ({ strValue: String(b.id), intValue: hhBoxStatus(p, b) }));
  const huanHuaSuit = hhCustomPlans().map((pl, idx) => {
    const saved = st.plans[String(pl.id)] ?? { name: st.plans[String(pl.id)]?.name ?? '', suit: [] };
    const suit = (saved.suit ?? []).map((s) => ({ intValue: s.part, strValue: s.equipId ?? '' }));
    // 客户端 initHuanSuitSelf 直接读 e.suit.length：空 repeated 会被 protobuf 省略成 undefined
    const rows = suit.length ? suit : (idx === 0 ? [{ intValue: 0, strValue: '' }] : []);
    return { id: String(pl.id), name: saved.name || pl.text, suit: rows };
  }).filter((x) => x.suit.length > 0);
  return {
    huanHua,
    lockNum,
    // rewardState 空表时客户端 sortByStatus 会读 undefined，至少有 1 行（表一直在）
    rewardState: rewardState.length ? rewardState : [{ strValue: '1', intValue: 0 }],
    huanHuaSuit,
    gatherState: [] as Array<{ it1: number; it2: number; it3: number }>,
  };
}

export interface HhResult {
  ok: boolean;
  reason?: 'no-cfg' | 'already' | 'no-item' | 'no-coin' | 'no-plan' | 'bad-name' | 'not-ready' | 'claimed';
  cost?: number;
  consumed?: { tempId: string; count: number };
  rewards?: Array<{ tempId: string; count: number }>;
  name?: string;
  planId?: string;
  changed?: number;
}

/** 691 解锁：扣一件解锁材料 + 幻化币 */
export function hhUnlock(p: PlayerRecord, huanHuaId: string): HhResult {
  const row = hhRowById(String(huanHuaId ?? ''));
  if (!row) return { ok: false, reason: 'no-cfg' };
  const st = hhState(p);
  if (st.unlocked[row.id]) return { ok: false, reason: 'already' };
  const items = p.items ?? [];
  const cost = row.unlockCost;
  let consume: { tempId: string; count: number } | null = null;
  if (row.itemId && items.some((i) => i.tempId === row.itemId && (i.count ?? 0) > 0)) consume = { tempId: row.itemId, count: 1 };
  else {
    const hit = row.tempIds.find((t) => items.some((i) => i.tempId === t && (i.count ?? 0) > 0));
    if (hit) consume = { tempId: hit, count: 1 };
  }
  if (!consume) return { ok: false, reason: 'no-item' };
  if ((p.huanCoin ?? 0) < cost) return { ok: false, reason: 'no-coin', cost };
  // 先扣材料（只扣 1 件，不动其它同 id 堆叠）
  let left = consume.count;
  for (const it of items) {
    if (left <= 0) break;
    if (it.tempId !== consume.tempId) continue;
    const take = Math.min(it.count ?? 0, left);
    it.count -= take;
    left -= take;
  }
  p.items = items.filter((i) => (i.count ?? 0) > 0);
  p.huanCoin = (p.huanCoin ?? 0) - cost;
  st.unlocked[row.id] = 1;
  return { ok: true, cost, consumed: consume };
}

/** 692 应用外观：把幻化装备写到装备记录上（huanHEquipId 字段），只在映射变化时收费 */
export function hhApply(p: PlayerRecord, list: Array<{ uuid: string; huanhuaId: string; huanHEquipId: string }>): HhResult {
  const items = p.items ?? [];
  // 先算差量与费用，扣费成功后才落档：否则钱不够时会留下半套外观
  const plan: Array<{ it: (typeof items)[number]; want: string }> = [];
  let cost = 0;
  for (const e of list) {
    const it = items.find((x) => x.uuid === String(e?.uuid ?? ''));
    if (!it) continue;
    const want = String(e?.huanHEquipId ?? '');
    if ((it.huanHEquipId ?? '') === want) continue;
    if (want) {
      const row = hhRowById(String(e?.huanhuaId ?? '')) ?? ROWS.find((r) => r.showEquipId === want);
      cost += hhApplyCost(p.lv ?? 1, row?.equipMainType ?? 0);
    }
    plan.push({ it, want });
  }
  if (!plan.length) return { ok: true, cost: 0, changed: 0 };
  if ((p.huanCoin ?? 0) < cost) return { ok: false, reason: 'no-coin', cost, changed: 0 };
  for (const step of plan) step.it.huanHEquipId = step.want || undefined;
  p.huanCoin = (p.huanCoin ?? 0) - cost;
  return { ok: true, cost, changed: plan.length };
}

/** 693 领宝箱：门槛按已解锁幻化数量 */
export function hhClaimBox(p: PlayerRecord, boxIdRaw: string): HhResult {
  const id = num(boxIdRaw);
  const box = HH_BOXES.find((b) => b.id === id);
  if (!box) return { ok: false, reason: 'no-cfg' };
  const st = hhState(p);
  if (st.boxes[String(box.id)] === 2) return { ok: false, reason: 'claimed' };
  if (hhUnlockedCount(p) < box.unlockNum) return { ok: false, reason: 'not-ready' };
  st.boxes[String(box.id)] = 2;
  return { ok: true, rewards: box.rewards.map((r) => ({ ...r })) };
}

export function hhPlanExists(planId: string): boolean {
  return hhCustomPlans().some((pl) => String(pl.id) === String(planId));
}

/** 694 保存方案：部位 0..15，equipId 属幻化装备 id（客户端发 huanHEquipId） */
export function hhSavePlan(p: PlayerRecord, planId: string, list: Array<{ intValue: number; strValue: string }>): HhResult {
  const id = String(planId ?? '');
  if (!hhPlanExists(id)) return { ok: false, reason: 'no-plan' };
  const st = hhState(p);
  const prev = st.plans[id] ?? { name: '', suit: [] };
  const suit: Array<{ part: number; equipId: string }> = [];
  for (const e of list ?? []) {
    const part = num(String(e?.intValue ?? ''));
    const equipId = String(e?.strValue ?? '');
    if (part < 0 || part > 15 || !equipId) continue;
    suit.push({ part, equipId });
  }
  st.plans[id] = { name: prev.name || (hhCustomPlans().find((x) => String(x.id) === id)?.text ?? ''), suit };
  return { ok: true, planId: id };
}

/** 695 方案改名：客户端 sendPbMsgCallBack 回显 Str2Msg{strValue:planId,strValue2:name} */
export function hhRenamePlan(p: PlayerRecord, planId: string, name: string): HhResult {
  const id = String(planId ?? '');
  if (!hhPlanExists(id)) return { ok: false, reason: 'no-plan' };
  const clean = String(name ?? '').trim().slice(0, 12);
  if (!clean) return { ok: false, reason: 'bad-name' };
  const st = hhState(p);
  const prev = st.plans[id] ?? { name: '', suit: [] };
  st.plans[id] = { name: clean, suit: prev.suit ?? [] };
  return { ok: true, planId: id, name: clean };
}
