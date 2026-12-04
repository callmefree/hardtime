// 第 165 轮：铁匠铺纯计算层（精造 61 / 精造重置 69 / 重铸 67 / 突魄 68）。
//
// 数据来源（全部反引号分隔，第 1 行表头、第 2 行类型、第 3 行起数据）：
//   EquipsStageData.txt     档位：itemLevel 区间、jingZaoCost（每档精造石数）、jingZaoLucky（幸运上限）、
//                           chongzhi_zi / chongzhi_cheng / chongzhi_hong（3/4/5 品质重置锤）
//   JingzaoData.txt         精造候选属性：place / vocation / lvs 过滤；attrKey 是 ItemAttData.id；
//                           qualityParam_4 是 4 档基准值；zhanli_* 是 1..5 品质的 8 职业战力
//   chongZhuCostData.txt    重铸花费：quality + chongzhuCount 决定 money/材料，chongzhuCountMax 是次数上限
//   EquipsTuPoCostData.txt  突魄花费：按装备当前等级取行（lv 是字符串列，60 起）
//
// 诚实边界：表里没有「精造属性条数」和「品质权重」，N=4 与 [50,28,14,6,2] 是按客户端锁规则
// （最多 2 锁且至少保留 2 个未锁位）反推的；重铸只重掷数值、不换属性键；
// 属性值 = round(qualityParam_4 * 品质 / 4 * 特殊位倍率)。
import { readFileSync } from 'node:fs';
import { getEquip, type EquipDef } from '../shared/equip/equips.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);

export interface ForgeAttr {
  attrName: string;
  attrParam: string;
  quality: number;
}

export interface Str2 {
  strValue: string;
  strValue2: string;
}

export interface ForgeStage {
  stage: number;
  lvMin: number;
  lvMax: number;
  stoneCost: number;
  luckyMax: number;
  stoneItem: string;
  resetItems: Array<{ tempId: string; count: number } | null>;
  /** 第 226 轮：1304 清腐化的真实消耗（EquipsStageData.jinghua 列 = 客户端确认弹窗显示的那笔）。 */
  jinghuaCost: CostPair | null;
  /** 第 226 轮：腐化/精炼消耗（EquipsStageData.fuhua 列，归 C2S_1303 侧；1304 只清状态不扣这笔）。 */
  fuhuaCost: CostPair | null;
}

export interface JingzaoRow {
  id: string;
  place: number[];
  vocation: number[];
  lvMin: number;
  lvMax: number;
  attrKey: string;
  attrName: string;
  base: number;
  /** 8 个职业 x 5 个品质的战力 */
  zhanli: number[][];
}

export interface CostPair {
  tempId: string;
  count: number;
}

export interface ForgePlan {
  ok: boolean;
  reason: string;
  lv: number;
  ratio: number;
  stage: ForgeStage;
  moneyNeed: number;
  stoneNeed: number;
  stoneItem: string;
  slots: number;
}

export interface RollResult {
  attrs: ForgeAttr[];
  score: number[];
  lucky: number;
  hitLucky: boolean;
}

export interface ChongZhuCost {
  money: number;
  item: CostPair;
  max: number;
}

export const FG_SLOTS = 4;
export const FG_BASE_MONEY = 30;

const ZC_KEYS = ['Zhanshi', 'Fashi', 'Mushi', 'Daozei', 'Lieren', 'Shengqi', 'Saman', 'Emolieshou'];
const QUALITY_WEIGHTS = [50, 28, 14, 6, 2];

type Table = { head: string[]; rows: string[][] };
const cache = new Map<string, Table>();
const candCache = new Map<string, JingzaoRow[]>();

function loadTable(name: string): Table {
  const hit = cache.get(name);
  if (hit) return hit;
  const empty: Table = { head: [], rows: [] };
  try {
    const file = new URL('../../../data/config/' + name, import.meta.url).pathname;
    const lines = readFileSync(file, 'utf8').split(NL).map((x) => x.replace(/\r$/, ''));
    if (lines.length < 3) { cache.set(name, empty); return empty; }
    const head = lines[0].split(SEP);
    const rows: string[][] = [];
    for (let i = 2; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      rows.push(lines[i].split(SEP));
    }
    const t = { head, rows };
    cache.set(name, t);
    return t;
  } catch {
    cache.set(name, empty);
    return empty;
  }
}

function cell(t: Table, row: string[], name: string): string {
  const at = t.head.indexOf(name);
  if (at < 0) return '';
  return row[at] ?? '';
}

function intOf(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function intArr(raw: string): number[] {
  return (raw || '')
    .split(/[;,]/)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x));
}

/** 花费串形如 10002,500;I0030024,2 或 I0030028,1，返回 [{tempId,count}] */
export function fgParseCost(raw: string): CostPair[] {
  const out: CostPair[] = [];
  for (const seg of (raw || '').split(';')) {
    const parts = seg.split(',');
    if (parts.length < 2) continue;
    const tempId = (parts[0] || '').trim();
    const count = Number(parts[1]);
    if (!tempId || !Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

export function fgHash32(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 按装备等级取档位（EquipsStageData.itemLevel 是 1;19 这样的闭区间）。 */
export function fgStageOf(lv: number): ForgeStage {
  const t = loadTable('EquipsStageData.txt');
  const lvSafe = Number.isFinite(lv) && lv > 0 ? lv : 1;
  let pick: string[] | null = null;
  for (const row of t.rows) {
    const rng = intArr(cell(t, row, 'itemLevel'));
    if (rng.length < 2) continue;
    if (lvSafe >= rng[0] && lvSafe <= rng[1]) { pick = row; break; }
  }
  if (!pick && t.rows.length) pick = t.rows[t.rows.length - 1];
  if (!pick) {
    return { stage: 1, lvMin: 1, lvMax: 19, stoneCost: 1, luckyMax: 5, stoneItem: 'I0020005', resetItems: [null, null, null], jinghuaCost: null, fuhuaCost: null };
  }
  const rng = intArr(cell(t, pick, 'itemLevel'));
  const reset = ['chongzhi_zi', 'chongzhi_cheng', 'chongzhi_hong'].map((k) => {
    const list = fgParseCost(cell(t, pick, k));
    return list.length ? list[0] : null;
  });
  return {
    stage: intOf(cell(t, pick, 'stage'), 1) || 1,
    lvMin: rng[0] ?? 1,
    lvMax: rng[1] ?? 199,
    stoneCost: intOf(cell(t, pick, 'jingZaoCost'), 1) || 1,
    luckyMax: intOf(cell(t, pick, 'jingZaoLucky'), 5) || 5,
    stoneItem: cell(t, pick, 'item_jingzao') || 'I0020005',
    resetItems: reset,
    jinghuaCost: fgParseCost(cell(t, pick, 'jinghua'))[0] ?? null,
    fuhuaCost: fgParseCost(cell(t, pick, 'fuhua'))[0] ?? null,
  };
}

/** 装备当前等级：随机属性装备看实例等级，固定属性装备看配置等级；再叠加强化与突魄。 */
export function fgItemLv(it: { itemLv?: number; upLv?: number; leapEquipLv?: number }, cfg: EquipDef | null): number {
  const base = cfg && cfg.random === 1 ? (it.itemLv ?? cfg.itemLv) : (cfg?.itemLv ?? 1);
  return Math.max(1, base + (it.upLv ?? 0) + (it.leapEquipLv ?? 0));
}

/**
 * r322 Stage 1（P1-1）：**客户端面板等级** —— `JingzaoDlg` 的消耗是用 `itemInfo.itemLv` 算的
 * （`getItemStageBylV()` → `jingZaoCost` 档位 + `floor(lv/10+1)` 倍率），而 `itemInfo.itemLv`
 * 由 `bagItemInfoOf` 下发成 `it.itemLv ?? cfg.itemLv`。改前 fgPlan 用 `fgItemLv`（再叠 upLv + leapEquipLv），
 * 装备升级/突魄过的件会**比面板显示的等级高**，服务端多扣钱、客户端显示的消耗对不上（真机表现为「点了扣的钱比面板多」）。
 * 计费一律按面板等级；`fgItemLv` 仍保留给「装备实际等级」语义（68 突魄花费等）。
 */
export function fgPanelLv(it: { itemLv?: number }, cfg: EquipDef | null): number {
  const base = cfg && cfg.random === 1 ? (it.itemLv ?? cfg.itemLv) : (cfg?.itemLv ?? 1);
  return Math.max(1, Number(base) || 1);
}

/** 精造候选属性池：place 交集 + 等级区间（vocation 传 0 表示不过滤）。 */
export function fgCandidates(itemLv: number, place: number[], vocation: number): JingzaoRow[] {
  const t = loadTable('JingzaoData.txt');
  const lv = Number.isFinite(itemLv) && itemLv > 0 ? itemLv : 1;
  const out: JingzaoRow[] = [];
  for (const row of t.rows) {
    const places = intArr(cell(t, row, 'place'));
    if (place.length && places.length && !places.some((p) => place.includes(p))) continue;
    const lvs = intArr(cell(t, row, 'lvs'));
    if (lvs.length >= 2 && (lv < lvs[0] || lv > lvs[1])) continue;
    const vocs = intArr(cell(t, row, 'vocation'));
    if (vocation > 0 && vocs.length > 0 && !vocs.includes(vocation)) continue;
    const attrKey = cell(t, row, 'attrKey');
    if (!attrKey) continue;
    const zhanli: number[][] = [];
    for (const k of ZC_KEYS) {
      const arr = intArr(cell(t, row, 'zhanli_' + k));
      while (arr.length < 5) arr.push(arr.length ? arr[arr.length - 1] : 0);
      zhanli.push(arr.slice(0, 5));
    }
    out.push({
      id: cell(t, row, 'id'),
      place: places,
      vocation: vocs,
      lvMin: lvs[0] ?? 1,
      lvMax: lvs[1] ?? 199,
      attrKey,
      attrName: cell(t, row, 'attrName'),
      base: intOf(cell(t, row, 'qualityParam_4'), 0),
      zhanli,
    });
  }
  return out;
}

/** 某件装备的候选池（按 tempId 缓存） */
export function fgCandidatesOf(tempId: string): JingzaoRow[] {
  const hit = candCache.get(tempId);
  if (hit) return hit;
  const cfg = getEquip(tempId);
  const list = cfg ? fgCandidates(cfg.itemLv, cfg.place, 0) : [];
  candCache.set(tempId, list);
  return list;
}

/** 属性值：round(base * 品质 / 4 * 倍率)，至少 1 */
export function fgValueOf(base: number, quality: number, ratio = 1): string {
  const q = Math.min(5, Math.max(1, quality));
  const v = Math.round(((base || 0) * q * ratio) / 4);
  return String(Math.max(1, v));
}

/** 8 职业战力：按每条属性的属性键找候选行，取 zhanli[职业][品质-1] 求和 */
export function fgScoreOf(attrs: ForgeAttr[], tempId: string): number[] {
  const cands = fgCandidatesOf(tempId);
  const out = [0, 0, 0, 0, 0, 0, 0, 0];
  for (const a of attrs) {
    const hit = cands.find((c) => c.attrKey === a.attrName);
    if (!hit) continue;
    const q = Math.min(5, Math.max(1, a.quality)) - 1;
    for (let v = 0; v < out.length; v++) out[v] += hit.zhanli[v]?.[q] ?? 0;
  }
  return out;
}

function pickQuality(): number {
  const total = QUALITY_WEIGHTS.reduce((a, b) => a + b, 0);
  let roll = Math.floor(Math.random() * total);
  for (let i = 0; i < QUALITY_WEIGHTS.length; i++) {
    roll -= QUALITY_WEIGHTS[i];
    if (roll < 0) return i + 1;
  }
  return 1;
}

/** 装备的精造花费方案（锁的条数影响石头数量：每锁一次翻倍） */
export function fgPlan(cfg: EquipDef | null, it: { itemLv?: number; upLv?: number; leapEquipLv?: number; lucky?: number }, lockCount: number, prevRows: number): ForgePlan {
  // P1-1：计费按**客户端面板等级**（见 fgPanelLv 注释），不再叠 upLv/leapEquipLv
  const lv = fgPanelLv(it, cfg);
  const stage = fgStageOf(lv);
  const ratio = cfg && cfg.otherPlace === 1 ? 2 : 1;
  const quality = cfg?.quality ?? 1;
  const locks = Math.max(0, Math.min(2, lockCount))
  const moneyNeed = FG_BASE_MONEY * Math.floor(lv / 10 + 1) * quality * ratio;
  const stoneNeed = stage.stoneCost * Math.max(0, quality - 1) * ratio * Math.pow(2, locks);
  return {
    ok: true,
    reason: '',
    lv,
    ratio,
    stage,
    moneyNeed,
    stoneNeed,
    stoneItem: stage.stoneItem,
    slots: prevRows >= 1 ? prevRows : FG_SLOTS,
  };
}

/** 精造重掷：锁定下标的属性保留，其余重掷；幸运满值时本次必出品质 5 并把幸运清零 */
export function fgRoll(
  it: { lucky?: number; itemLv?: number; upLv?: number; leapEquipLv?: number },
  cfg: EquipDef | null,
  locks: number[],
  prev: ForgeAttr[],
): RollResult {
  const plan = fgPlan(cfg, it, locks.length, prev.length);
  const cands = cfg ? fgCandidates(cfg.itemLv, cfg.place, 0) : [];
  const safeLocks = locks.filter((i) => Number.isInteger(i) && i >= 0 && i < plan.slots);
  const luckyBefore = it.lucky ?? 0;
  const hitLucky = plan.stage.luckyMax > 0 && luckyBefore + 1 >= plan.stage.luckyMax;
  const used = new Set<string>();
  for (const i of safeLocks) {
    const row = prev[i];
    if (row) used.add(row.attrName);
  }
  const attrs: ForgeAttr[] = [];
  const fallbackKey = cfg ? 'attackStrenVal' : 'attackStrenVal';
  for (let i = 0; i < plan.slots; i++) {
    const locked = safeLocks.includes(i) ? prev[i] : null;
    if (locked) {
      attrs.push({ attrName: locked.attrName, attrParam: locked.attrParam, quality: locked.quality });
      continue;
    }
    const quality = hitLucky ? 5 : pickQuality();
    let cand = cands.find((c) => !used.has(c.attrKey));
    if (!cand && cands.length) cand = cands[Math.floor(Math.random() * cands.length)];
    const attrName = cand ? cand.attrKey : fallbackKey;
    const base = cand ? cand.base : 30;
    used.add(attrName);
    attrs.push({ attrName, attrParam: fgValueOf(base, quality, plan.ratio), quality });
  }
  const score = fgScoreOf(attrs, cfg ? cfg.tempId : '');
  const lucky = hitLucky ? 0 : Math.min(plan.stage.luckyMax, luckyBefore + 1);
  return { attrs, score, lucky, hitLucky };
}

/** 未精造过的装备也要有 4 条属性（客户端 JingzaoDlg.updateCurAttrs 裸读长度），按 uuid 稳定生成 */
export function fgDefaultForge(tempId: string, uuid: string): ForgeAttr[] {
  const cfg = getEquip(tempId);
  if (!cfg) return [];
  const cands = fgCandidatesOf(tempId);
  if (!cands.length) return [];
  const used = new Set<string>();
  const attrs: ForgeAttr[] = [];
  for (let i = 0; i < FG_SLOTS; i++) {
    const h = fgHash32(uuid + '|' + tempId + '|' + i);
    let cand = cands[h % cands.length];
    let guard = 0;
    while (used.has(cand.attrKey) && guard < cands.length) {
      cand = cands[(h + ++guard) % cands.length];
    }
    used.add(cand.attrKey);
    const quality = (h % 5) + 1;
    attrs.push({ attrName: cand.attrKey, attrParam: fgValueOf(cand.base, quality, cfg.otherPlace === 1 ? 2 : 1), quality });
  }
  return attrs;
}

/** 重铸花费：按 quality + 当前次数取行，超过最大次数用最后一行 */
export function fgChongZhuCost(quality: number, count: number): ChongZhuCost | null {
  const t = loadTable('chongZhuCostData.txt');
  const rows = t.rows
    .filter((r) => intOf(cell(t, r, 'quality')) === quality)
    .sort((a, b) => intOf(cell(t, a, 'chongzhuCount')) - intOf(cell(t, b, 'chongzhuCount')));
  if (!rows.length) return null;
  const exact = rows.find((r) => intOf(cell(t, r, 'chongzhuCount')) === count);
  const row = exact ?? rows[rows.length - 1];
  const cost = fgParseCost(cell(t, row, 'chongzhuCost'));
  if (!cost.length) return null;
  const moneySeg = cost.find((c) => c.tempId === '10002') ?? null;
  const itemSeg = cost.find((c) => c.tempId !== '10002') ?? null;
  const max = rows.reduce((m, r) => Math.max(m, intOf(cell(t, r, 'chongzhuCountMax'))), 0);
  return {
    money: moneySeg ? moneySeg.count : 0,
    item: itemSeg ?? { tempId: '', count: 0 },
    max,
  };
}

/** 重铸重掷：只重掷数值，属性键沿用当前（或配置默认）的附加属性 */
export function fgReforgeRoll(prev: Str2[]): Str2[] {
  const out: Str2[] = [];
  for (const a of prev) {
    const base = Number(a.strValue2);
    const safeBase = Number.isFinite(base) && base > 0 ? base : 1;
    const factor = 0.6 + Math.random() * 0.8;
    out.push({ strValue: a.strValue, strValue2: String(Math.max(1, Math.round(safeBase * factor))) });
  }
  return out;
}

/** 突魄花费：按装备当前等级取行 */
export function fgLeapCost(lv: number): { money: number; item: CostPair } | null {
  const t = loadTable('EquipsTuPoCostData.txt');
  const row = t.rows.find((r) => intOf(cell(t, r, 'lv')) === lv);
  if (!row) return null;
  const spirit = fgParseCost(cell(t, row, 'upgradeCostspirit'));
  if (!spirit.length) return null;
  return { money: intOf(cell(t, row, 'upgradeCostBindMoney')), item: spirit[0] };
}

/** 突魄等级上限（EquipsData.maxTzUpgrade，0 表示这件装备不能突魄） */
export function fgLeapMax(cfg: EquipDef | null): number {
  return cfg ? cfg.maxTzUpgrade ?? 0 : 0;
}

/** 精造重置花费：品质 3/4/5 对应 chongzhi_zi/cheng/hong */
export function fgResetCost(quality: number, lv: number): CostPair | null {
  const stage = fgStageOf(lv);
  const at = quality - 3;
  if (at < 0 || at > 2) return null;
  return stage.resetItems[at] ?? null;
}

export function fgZeroScore(): number[] {
  return [0, 0, 0, 0, 0, 0, 0, 0];
}

/**
 * 第 218 轮：精造继承（C2S_62 Id2Msg{str1 目标装备 uuid, str2 被继承装备 uuid}）。
 *
 * 口径来自官方文案 ScriptFanYiData `SCRIPTFANYI001258`：「继承成功后两件装备消耗的精造石和精造属性会互换」，
 * 与客户端 client-hot/JingzaoView.ts 的 S2C_62 处理器完全一致（本地互换 stone / lucky / forgeAttr / forgeScore 四项）。
 * 因此服务端必须真互换并落盘，否则重登后客户端会回落到互换前的存档值。
 *
 * pendingForge 是按互换前属性算出的未保存预览，互换后两边都失真，一并清空（与 69 重置同口径）。
 * 41/48 行以外不改其它字段：appAttr（重铸）与 random（随机实例）不参与继承。
 */
export interface ForgeCarrier {
  forgeAttr?: ForgeAttr[];
  forgeScore?: number[];
  lucky?: number;
  stone?: number;
  pendingForge?: ForgeAttr[];
}

/**
 * 精造继承花费：ConstantData.InheritanceCostBM（实测 500）。
 * 货币口径：客户端 JingzaoDlg.onShowJiCheng 用 MONEY_B(=10002) 显示，本仓库把 10002 映射到 p.money
 * （同 index.ts 点金 472 的 pushAttrs key 10002、hecheng.ts hcCurrencyField）。缺键返回 0（不凭空造价）。
 */
export function fgInheritCost(): number {
  const t = loadTable('ConstantData.txt');
  for (const row of t.rows) {
    if (cell(t, row, 'key').trim() === 'InheritanceCostBM') {
      const n = Number(cell(t, row, 'value').trim());
      return Number.isFinite(n) && n > 0 ? n : 0;
    }
  }
  return 0;
}

export function fgSwapForge(a: ForgeCarrier, b: ForgeCarrier): boolean {
  if (!a || !b || a === b) return false;
  const keep = { forgeAttr: a.forgeAttr, forgeScore: a.forgeScore, lucky: a.lucky, stone: a.stone };
  a.forgeAttr = b.forgeAttr;
  a.forgeScore = b.forgeScore;
  a.lucky = b.lucky;
  a.stone = b.stone;
  b.forgeAttr = keep.forgeAttr;
  b.forgeScore = keep.forgeScore;
  b.lucky = keep.lucky;
  b.stone = keep.stone;
  delete a.pendingForge;
  delete b.pendingForge;
  return true;
}
