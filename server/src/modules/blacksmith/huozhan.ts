// 火战 / 货栈（Huozhan）：C2S_501 搜索 / C2S_502 刷新·放弃 / C2S_503 成交 / C2S_504 订单板快照（+ S2C_505 奖励推送）。
// 客户端入口：HuozhanDlg.ts（三页签订单板）、HuoZhanManager.ts（红点 / 每日重置）、HuozhanRewardDlg.ts（S2C_505）。
//
// 客户端读取契约（逐条来自 client-hot/HuozhanDlg.ts、client-hot/HuoZhanManager.ts）：
//  1. leftRefreshCount 必须是恒定 3 条（HuozhanDlg.renderListItem 用 leftRefreshCount[tab.selectIndex].it1 无判空）；
//     it1 = 当日剩余「免费（广告）刷新次数」，it2 = 剩余「付费刷新次数」。
//  2. goodOrders[].key 与 orderInfos[].type 只能是 1/2/3：客户端只用这三个键预分配 Map（越界会 TypeError）。
//  3. orderInfos[].infos[i] 三个字段：strValue = HuozhanData.id（客户端 getData 后取 .classify/.type/.param，
//     undefined 会抛错）、strValue2 = 订单实例 id（成交/刷新时原样回传）、strValue3 = 仅 classify==2 的格子做倒计时。
//  4. orderInfos[].orderCount 必须 <= HuozhanConstData.finishLimit（页签1=10）/ finishLimit2（页签2/3=20）。
//  5. S2C_501/S2C_502 的回包 Str3Msg 与 orderInfos 同形，且必须回显请求 uuid（客户端 sendMsgCallBack 依赖它）。
//  6. S2C_503 的 Int2Msg：it1 = 成交订单所在页签（1..3），it2 = 成交后的累计成交数。
//
// 诚实边界：
//  - 订单板「抽哪几条配置」没有官方算法（原游戏按服务端随机池 + 每日刷新）。这里用
//    hash32(玩家 id + 日期 + 序列号 + 页签 + 槽位) 稳定抽取，属**合成数据**，不是官方随机。
//  - 广告刷新（C2S_502 intValue=0）由客户端广告 SDK 回调后触发，服务端只能「信任 + 按 advertData.times 封顶」。
//  - type=2/3 订单的物品校验做了近似：type3 的 tempId 白名单（param[1]）是精确校验；
//    type2 只校验「装备类物品（tempId 以 E 开头）+ 数量」，等级/品质/部位区间未校验（ItemData 列映射未确证）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const cfgUrl = (name: string) => new URL('../../../data/config/' + name, import.meta.url).pathname;

/** 一页签的槽位数（客户端 orderMap 预分配 [null,null,null]） */
export const HZ_SLOTS = 3;
/**
 * 每页签「推荐订单」条数 = 4（官服实证：四样本 22 帧 S2C_504 的 goodOrders[].list 恒 4 条，
 * 且逐日换池 —— 1902 是 oeder_1_125/118/121/137，s1 是 oeder_1_125/130/119/136）。
 * 说明：不是客户端硬需求（HuozhanDlg.updateBetter 按 betterEquipNode.children 长度循环，
 * 缺项只是不显示），但官服恒 4，按官服口径补满。
 */
export const HZ_GOOD_ORDERS = 4;
/** 页签数（客户端 _orderMap 只 set 1..3） */
export const HZ_TABS = 3;
/** 每日免费（广告）刷新次数：ConstantData 无对应键，取客户端页面默认展示上限 3（合成值，见文件头诚实边界） */
const HZ_FREE_PER_TAB = 3;

export interface HzDef {
  id: string;
  name: string;
  explain: string;
  classify: number;
  quality: number;
  type: number;
  /** param 是「;分列、,分项」的二维数组：type1=[[tempId,count]]、type2=[[lvLo,lvHi],[quality..],[mainType..],[count]]、type3=[[lvLo,lvHi],[tempId..],[count]] */
  params: string[][];
  icon: string;
  award: string;
  bindGoldConsume: number;
  superStarEquip: string;
}

export interface HzSlot {
  /** 订单实例 id（客户端原样回传，成交/刷新时用它定位槽位） */
  uid: string;
  /** HuozhanData.id */
  cfgId: string;
}

export interface HzState {
  day: string;
  serial: number;
  refresh: Array<{ free: number; paid: number }>;
  slots: Array<Array<HzSlot | null>>;
  /** 每个槽位当日的广告刷新次数（客户端把它显示在格子上，且跨换单累计） */
  ads: number[][];
  finish: number[];
}

let _rows: HzDef[] | null = null;
let _consts: Map<string, string> | null = null;

function splitParams(raw: string): string[][] {
  return raw
    .split(';')
    .filter((x) => x !== '')
    .map((col) => col.split(',').map((x) => x.trim()));
}

/** 读 HuozhanData.txt（720 行；列 id/name/explain/classify/quality/type/param/icon/award/bindGoldConsume/superStarEquip） */
export function hzRows(): HzDef[] {
  if (_rows) return _rows;
  const out: HzDef[] = [];
  try {
    const lines = readFileSync(cfgUrl('HuozhanData.txt'), 'utf8').replace(/\r\n/g, '\n').split('\n');
    const cols = new Map<string, number>();
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    const at = (f: string[], k: string) => (f[cols.get(k) ?? -1] ?? '').trim();
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      const id = (f[cols.get('id') ?? 0] ?? '').trim();
      if (!id) continue;
      out.push({
        id,
        name: at(f, 'name'),
        explain: at(f, 'explain'),
        classify: Number(at(f, 'classify')) || 0,
        quality: Number(at(f, 'quality')) || 0,
        type: Number(at(f, 'type')) || 0,
        params: splitParams(at(f, 'param')),
        icon: at(f, 'icon'),
        award: at(f, 'award'),
        bindGoldConsume: Number(at(f, 'bindGoldConsume')) || 0,
        superStarEquip: at(f, 'superStarEquip'),
      });
    }
  } catch {
    // 表缺失时退化成空表：501/502 会以 -1 失败，504 仍能返回空订单板而不是 500
  }
  _rows = out;
  return _rows;
}

/** 某页签（classify）的候选订单配置 */
export function hzRowsOf(classify: number): HzDef[] {
  return hzRows().filter((r) => r.classify === classify);
}

export function hzDefOf(id: string): HzDef | null {
  if (!id) return null;
  return hzRows().find((r) => r.id === id) ?? null;
}

/** 读 HuozhanConstData.txt（key`value 两列） */
export function hzConsts(): Map<string, string> {
  if (_consts) return _consts;
  const m = new Map<string, string>();
  try {
    const lines = readFileSync(cfgUrl('HuozhanConstData.txt'), 'utf8').replace(/\r\n/g, '\n').split('\n');
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      const k = (f[0] ?? '').trim();
      if (k) m.set(k, (f[1] ?? '').trim());
    }
  } catch {
    // 缺失时用兜底常量
  }
  _consts = m;
  return m;
}

export function hzConst(key: string): string {
  return hzConsts().get(key) ?? '';
}

export function hzConstInt(key: string): number {
  return Number(hzConst(key)) || 0;
}

let _constant: Map<string, string> | null = null;

/** ConstantData.txt 的 key\`value 表（刷新/悬赏消耗等通用常量都在这张表里，不是 HuozhanConstData） */
function hzConstantTable(): Map<string, string> {
  if (_constant) return _constant;
  const m = new Map<string, string>();
  try {
    const text = readFileSync(cfgUrl('ConstantData.txt'), 'utf8').replace(/\r\n/g, '\n');
    for (const line of text.split('\n').slice(2)) {
      if (!line.trim()) continue;
      const f = line.split(SEP);
      const k = (f[0] ?? '').trim();
      if (k) m.set(k, (f[1] ?? '').trim());
    }
  } catch {
    // 表缺失时返回空表，调用方用兜底值
  }
  _constant = m;
  return m;
}

/** ConstantData 的整型常量 */
export function hzConstantInt(key: string, fallback: number): number {
  const v = hzConstantTable().get(key);
  const n = Number(v);
  return Number.isFinite(n) && v !== '' ? n : fallback;
}

let _adCap: Map<number, number> | null = null;

/** 每页签单格广告刷新上限：advertData 的 GGFL10008/GGFL10011/GGFL10014.times（客户端 ADMax 同源） */
export function hzAdCap(tab: number): number {
  if (!_adCap) {
    const m = new Map<number, number>();
    const keys = ['GGFL10008', 'GGFL10011', 'GGFL10014'];
    try {
      const text = readFileSync(cfgUrl('advertData.txt'), 'utf8').replace(/\r\n/g, '\n');
      const lines = text.split('\n');
      const cols = new Map<string, number>();
      (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
      for (const line of lines.slice(2)) {
        if (!line.trim()) continue;
        const f = line.split(SEP);
        const id = (f[cols.get('id') ?? 0] ?? '').trim();
        const idx = keys.indexOf(id);
        if (idx < 0) continue;
        m.set(idx + 1, Number((f[cols.get('times') ?? 1] ?? '').trim()) || 0);
      }
    } catch {
      // 缺失时按客户端默认上限 3
    }
    _adCap = m;
  }
  return _adCap.get(tab) ?? 3;
}

/** 每日成交上限：页签 1 = finishLimit(10)，页签 2/3 = finishLimit2(20) */
export function hzFinishLimit(tab: number): number {
  if (tab === 1) return hzConstInt('finishLimit') || 10;
  return hzConstInt('finishLimit2') || 20;
}

/** 广告（免费）刷新每次的成本对照表：XSCostMoney/RSCostMoney/FTCostMoney 与 XSCostBGold/RSCostBGold/FTCostBGold */
export function hzCostOf(tab: number, paid: number): { currency: 'money' | 'gold'; amount: number } {
  const i = Math.max(0, Math.min(HZ_TABS - 1, tab - 1));
  const money = [
    hzConstantInt('XSCostMoney', 25),
    hzConstantInt('RSCostMoney', 50),
    hzConstantInt('FTCostMoney', 100),
  ];
  const bgold = [
    hzConstantInt('XSCostBGold', 2),
    hzConstantInt('RSCostBGold', 5),
    hzConstantInt('FTCostBGold', 10),
  ];
  // 与 HuozhanDlg 的消耗展示同口径：还有付费次数时（it2>0）第二页签扣绑钻、其余扣金币；否则一律扣绑钻
  if (paid > 0) return tab === 2 ? { currency: 'gold', amount: bgold[i] || 5 } : { currency: 'money', amount: money[i] || 50 };
  return { currency: 'gold', amount: bgold[i] || 3 };
}

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 服务器本地日期 yyyy-mm-dd（每日 0 点换板） */
export function hzDay(now = Date.now()): string {
  const d = new Date(now);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

/** 次日 0 点的毫秒时间戳：classify==2 的格子用它做「距刷新」倒计时 */
export function hzResetMs(now = Date.now()): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

function emptyAds(): number[][] {
  return [0, 1, 2].map(() => [0, 0, 0]);
}

/** 给某槽位抽一条订单配置：同页签三格互不相同（客户端三格重复会显示重复订单） */
export function hzPick(state: HzState, playerId: string, tab: number, slot: number, bump: number): HzSlot | null {
  const pool = hzRowsOf(tab);
  if (!pool.length) return null;
  const key = playerId + '|' + state.day + '|' + String(tab) + '|' + String(slot) + '|' + String(bump);
  let idx = hash32(key) % pool.length;
  const used = new Set<string>();
  for (let s = 0; s < HZ_SLOTS; s++) {
    if (s === slot) continue;
    const o = state.slots[tab - 1]?.[s];
    if (o) used.add(o.cfgId);
  }
  for (let k = 0; k < pool.length && used.has(pool[idx].id); k++) idx = (idx + 1) % pool.length;
  return { uid: 'hz-' + state.day.split('-').join('') + '-t' + String(tab) + '-s' + String(slot) + '-' + String(bump % 100000), cfgId: pool[idx].id };
}

/** 取（必要时初始化/换板）玩家货栈状态；每日 0 点按 hzDay 重置 */
export function hzState(p: PlayerRecord): HzState {
  const day = hzDay();
  const cur = (p as { huozhan?: HzState }).huozhan;
  if (cur && cur.day === day && Array.isArray(cur.slots) && cur.slots.length === HZ_TABS) return cur;
  const st: HzState = {
    day,
    serial: 0,
    refresh: [0, 1, 2].map(() => ({ free: HZ_FREE_PER_TAB, paid: 0 })),
    slots: [0, 1, 2].map(() => [null, null, null]),
    ads: emptyAds(),
    finish: [0, 0, 0],
  };
  // 订单板初始为空板（不预填）：官服四样本 22 帧 S2C_504 全部只有 goodOrders + leftRefreshCount、
  // 无 orderInfos，说明官方开局九格都是空格，订单只由 C2S_501 搜索 / C2S_502 刷新生成。
  // 老存档里已有的非空格保持原样（真实订单），继续按 orderInfos 下发。
  (p as { huozhan?: HzState }).huozhan = st;
  return st;
}

/** 重新生成某槽位的订单（501 搜索 / 502 刷新）；返回新槽位内容 */
export function hzRegen(p: PlayerRecord, st: HzState, tab: number, slot: number): HzSlot | null {
  st.serial = (st.serial + 1) % 100000;
  const next = hzPick(st, p.id, tab, slot, st.serial);
  st.slots[tab - 1][slot] = next;
  return next;
}

/** 槽位里订单的 classify==2 才有倒计时（其余给空串，客户端 if(t) 会跳过） */
export function hzTimeStr(cfgId: string): string {
  const def = hzDefOf(cfgId);
  if (!def || def.classify !== 2) return '';
  return String(hzResetMs());
}

/** 订单实例 -> S2C_501/S2C_502 回包 Str3Msg（strValue1 必须是表内 id，否则客户端 getData 得 undefined 后 .classify 抛错） */
export function hzStr3Of(slot: HzSlot | null): { strValue1: string; strValue2: string; strValue3: string } {
  if (!slot) return { strValue1: '', strValue2: '', strValue3: '' };
  return { strValue1: slot.cfgId, strValue2: slot.uid, strValue3: hzTimeStr(slot.cfgId) };
}

/**
 * S2C_504 HuoZhanInfo：三页签 × 推荐订单 + 页签订单格 + 页签成交数 + 三页签刷新次数。
 *
 * 官服口径（四样本 22 帧 S2C_504 实测，见 docs/r314-plan.md §7）：
 *  - `goodOrders` 恒 3 组 × **4 条**（HZ_GOOD_ORDERS），按日换池；
 *  - **整包无 `orderInfos`** —— 官方开局九格全空，订单只由 501/502 生成后再随请求回包下发。
 * 客户端安全性已实测：`HuoZhanInfo` 生成的 decoder 把 `orderInfos` 初始化为 `[]`
 * （`this.orderInfos=[]` + `emptyArray` 原型默认），缺失字段解出来是空数组而非 undefined，
 * `processOrderInfos` / `HuoZhanManager.onCheckHuoZhanFinish` 的 `for...of` 安全。
 *
 * 因此这里**不阉割功能**：只有板面上真有一张订单（槽位非空）时才带 `orderInfos`，
 * 把订单实例 id / 配置 id / 倒计时 / 格子广告次数 / 页签成交数如实下发；
 * 空板时按官服口径省略该字段。501/502/503 的生成、接取、刷新、成交链路一行未改。
 */
export function hzInfoPayload(p: PlayerRecord): {
  goodOrders: Array<{ key: number; list: string[] }>;
  orderInfos?: Array<{ type: number; infos: Array<{ strValue: string; strValue2: string; strValue3: string; intValue: number }>; orderCount: number }>;
  leftRefreshCount: Array<{ it1: number; it2: number }>;
} {
  const st = hzState(p);
  const goodOrders = [1, 2, 3].map((k) => ({
    key: k,
    list: hzRowsOf(k).slice(0, HZ_GOOD_ORDERS).map((r) => r.id),
  }));
  const hasOrder = st.slots.some((row) => row.some((o) => !!o));
  const orderInfos = [0, 1, 2].map((i) => {
    const tab = i + 1;
    const infos = [0, 1, 2].map((s) => {
      const slot = st.slots[i]?.[s] ?? null;
      const s3 = hzStr3Of(slot);
      return { strValue: s3.strValue1, strValue2: s3.strValue2, strValue3: s3.strValue3, intValue: st.ads[i]?.[s] ?? 0 };
    });
    return { type: tab, infos, orderCount: st.finish[i] ?? 0 };
  });
  const leftRefreshCount = [0, 1, 2].map((i) => ({ it1: st.refresh[i]?.free ?? 0, it2: st.refresh[i]?.paid ?? 0 }));
  return hasOrder ? { goodOrders, orderInfos, leftRefreshCount } : { goodOrders, leftRefreshCount };
}

/** 按订单实例 id 定位槽位（找不到返回 null） */
export function hzFindSlot(st: HzState, uid: string): { tab: number; slot: number; def: HzDef } | null {
  if (!uid) return null;
  for (let t = 1; t <= HZ_TABS; t++) {
    for (let s = 0; s < HZ_SLOTS; s++) {
      const o = st.slots[t - 1]?.[s];
      if (o && o.uid === uid) {
        const def = hzDefOf(o.cfgId);
        if (def) return { tab: t, slot: s, def };
      }
    }
  }
  return null;
}

/** "I0030001,5;I0030059,10" -> [{tempId,count}] */
export function hzParseItems(raw: string): Array<{ tempId: string; count: number }> {
  return raw
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((pair) => {
      const f = pair.split(',');
      return { tempId: (f[0] ?? '').trim(), count: Number(f[1] ?? '1') || 1 };
    })
    .filter((x) => x.tempId);
}

/** 订单要求：kind=item（type1，指定 tempId）/ equip（type2，任意装备）/ tempIds（type3，白名单 tempId） */
export function hzNeedOf(def: HzDef): { kind: 'item' | 'equip' | 'tempIds'; tempId: string; tempIds: string[]; count: number } {
  if (def.type === 1) {
    return { kind: 'item', tempId: def.params[0]?.[0] ?? '', tempIds: [], count: Number(def.params[0]?.[1] ?? '1') || 1 };
  }
  if (def.type === 3) {
    return { kind: 'tempIds', tempId: '', tempIds: def.params[1] ?? [], count: Number(def.params[2]?.[0] ?? '1') || 1 };
  }
  return { kind: 'equip', tempId: '', tempIds: [], count: Number(def.params[3]?.[0] ?? '1') || 1 };
}

/** 成交物品校验（近似口径见文件头）：返回 null 表示通过，否则返回失败原因 */
export function hzCheckSubmit(def: HzDef, items: Array<{ uuid: string; tempId: string; count: number }>): string | null {
  const need = hzNeedOf(def);
  const total = items.reduce((n, it) => n + (it.count ?? 0), 0);
  if (items.length === 0) return 'empty';
  if (total < need.count) return 'count ' + String(total) + '<' + String(need.count);
  if (need.kind === 'item') {
    if (!need.tempId) return 'cfg-no-tempId';
    if (items.some((it) => it.tempId !== need.tempId)) return 'tempId-mismatch';
  } else if (need.kind === 'tempIds') {
    const white = new Set(need.tempIds);
    if (items.some((it) => !white.has(it.tempId))) return 'tempId-not-in-list';
  } else if (items.some((it) => !it.tempId.startsWith('E'))) {
    return 'not-equip';
  }
  return null;
}

/** 奖励 -> ItemInfo 行（S2C_505 用；客户端只读 tempId/uuid/count/currIndexX/currIndexY/isBind） */
export function hzItemInfos(list: Array<{ tempId: string; count: number }>, tag: string): Array<Record<string, unknown>> {
  return list.map((it, i) => ({
    tempId: it.tempId,
    uuid: 'hz-' + tag + '-' + String(i + 1),
    count: it.count,
    createTime: String(Date.now()),
    currIndexX: 0,
    currIndexY: 0,
    isBind: 0,
    itemLv: 1,
    zhanli: 0,
    isRandomAttr: 0,
    mainAttr: [],
  }));
}

/** 成交奖励 + 超级货单额外奖励（superStarEquip 非空时给 HuozhanConstData.superStarReward） */
export function hzRewardOf(def: HzDef): { items: Array<{ tempId: string; count: number }>; surpriseItems: Array<{ tempId: string; count: number }> } {
  const items = hzParseItems(def.award);
  const surprise = def.superStarEquip ? hzParseItems(hzConst('superStarReward')) : [];
  return { items, surpriseItems: surprise };
}
