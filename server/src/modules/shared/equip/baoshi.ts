/**
 * 第 210 轮：宝石系统 1961–1977 真模型。
 *
 * 真实数据源：14 张 BaoShi*.txt（60 颗宝石 / 43 个槽 / 63 条部位洗练 / 4 颗多彩 / 64 级多彩升级 / 64 级改造 / 权重与常量）。
 * 关键事实：客户端的宝石列表直接由 BaoShiData 按 `slotcolor` 过滤生成，玩家没有「宝石背包」；
 * 唯一需要存档的是插槽状态、部位洗练状态和多彩状态。
 *
 * 诚实边界（文档同步标注）：
 *  - 仓库没有 BaoShi 专属礼盒台账，1966.awardState 恒 1、1969 空 ack（不编造礼包）。
 *  - 宝石之尘 50001 是数字 tempId（与 I0050001 硬肉干不是同一物），多彩材料 I0000001/I0000002 在 ItemData 中悬空；
 *    都由 handler 用专用通道发放/扣除，不经过 grantFwItem（会吞数字 id）。
 *  - 洗练抽哪些词条、多彩升级是否成功、改造预览是可随机的；本模块用配置 weight + Math.random 做真实抽取，
 *    但「官方是否按此公式」无证据，文档按推断标注。
 *  - 属性统计 baoShiAttrStatistics 只填宝石/多彩面板显示用 attrName/attrNum（数值直接取配置）；
 *    net 键映射沿用客户端 NetAttConst，未登记词条不进 net 属性（不编造数字）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { firstFreeSlot } from '../../../core/bagslot.ts';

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
  } catch { rows = []; }
  cache.set(name, rows);
  return rows;
}
function intOf(v: unknown, fallback = 0): number { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function strOf(v: unknown): string { return String(v ?? '').trim(); }
// 配置表里数组列有的用 ';' 分隔（mainAttr/qualityAttr），有的用 ','（mainType/slotcolor/costItem 对），两套都要认。
function listOf(v: unknown): string[] { return strOf(v).split(/[;,]/).map((s) => s.trim()).filter(Boolean); }
function numListOf(v: unknown): number[] { return listOf(v).map((s) => Number(s) || 0); }

export interface BsGemAttrs { id: string; attrs: Array<{ strValue: string; strValue2: string }> }
export interface BsSlotState { unlock?: number; gem?: string; attrs?: Array<{ strValue: string; strValue2: string }>; pending?: Array<{ strValue: string; strValue2: string }> }
export interface BsPartState { lv?: number; exp?: number; attr?: Array<{ strValue: string; strValue2: string }>; pending?: Array<{ strValue: string; strValue2: string }>; event?: { count: number; id: string; endAt: number } }
export interface BsDuoState { unlock?: number; lv?: number; upgradeLucky?: number; remoldLucky?: number; attrs?: Array<{ it1: number; it2: number }>; tempAttrs?: Array<{ it1: number; it2: number }> }
export interface BsSave { slots?: Record<string, BsSlotState>; parts?: Record<string, BsPartState>; duo?: Record<string, BsDuoState> }

export function bsStateOf(p: any): BsSave {
  p = p || {};
  if (!p.baoshi || typeof p.baoshi !== 'object') p.baoshi = {};
  const s = p.baoshi as BsSave;
  if (!s.slots) s.slots = {};
  if (!s.parts) s.parts = {};
  if (!s.duo) s.duo = {};
  return s;
}

export function bsReset(p: any): void { if (p) p.baoshi = {} as BsSave; }
export function bsGemRows(): Row[] { return readTable('BaoShiData'); }
export function bsSlotRows(): Row[] { return readTable('BaoShiChaCaoData'); }
export function bsDuoRows(): Row[] { return readTable('BaoShiDuoCaiData'); }
export function bsPartRows(): Row[] { return readTable('BaoShiBuWeiChaCaoData'); }
export function bsDuoUpRows(): Row[] { return readTable('BaoShiDuoCaiUpData'); }
export function bsDuoGaiZaoRows(): Row[] { return readTable('BaoShiDuoCaiGaiZaoData'); }
export function bsGemRow(realIdOrId: unknown): Row | null {
  const key = strOf(realIdOrId);
  if (!key) return null;
  const rows = bsGemRows();
  return (
    rows.find((r) => strOf(r.realId) === key) ??
    rows.find((r) => strOf(r.id) === key && intOf(r.stage) === 1) ??
    rows.find((r) => strOf(r.id) === key) ??
    null
  );
}
export function bsSlotRow(slotId: unknown): Row | null { return bsSlotRows().find((r) => strOf(r.slotId) === strOf(slotId)) ?? null; }
export function bsDuoRow(id: unknown): Row | null { return bsDuoRows().find((r) => strOf(r.id) === strOf(id)) ?? null; }
export function bsDuoUpRow(id: unknown, lv: number): Row | null { return readTable('BaoShiDuoCaiUpData').find((r) => strOf(r.id) === strOf(id) && intOf(r.stage) === lv) ?? null; }
export function bsGaiZaoRow(id: unknown, lv: number): Row | null { return readTable('BaoShiDuoCaiGaiZaoData').find((r) => strOf(r.id) === strOf(id) && intOf(r.xlLv) === lv) ?? null; }

function bsConst(key: string): string { return strOf(readTable('BaoShiConstData').find((r) => strOf(r.key) === key)?.value); }
export function bsConstInt(key: string, fallback = 0): number { return intOf(bsConst(key), fallback); }
export function bsLuckyItem(): { tempId: string; count: number } {
  const [tempId, count] = bsConst('luckyItem').split(',');
  return { tempId: strOf(tempId), count: intOf(count) };
}

/** 宝石的默认属性：place=1 取 mainAttrPars 一条，place=2 取 mainAttrPars + specialAttrPars2 两条。
 *  属性名按客户端 getBaoShiInfo（client-hot/BaoShiManager.ts：BaoShiShouXingData 里 place==宝石系 id 且
 *  vocation 含本职业的那一行）取 mainAttr/specialAttr；缺表时回退 BaoShiXiLianData.mainAttr 首项
 *  （都是配置真数据，不是编造）。镶嵌界面列表正是按这套口径预览的（BaoShiXiangQianDlg.renderItem →
 *  getBaoShiInfo(+gem.id) + getBaoShiAddition2 取 mainAttrPars/specialAttrPars2）。 */
function defaultGemAttrs(gem: Row, p?: any): Array<{ strValue: string; strValue2: string }> {
  const voc = strOf(p?.vocation);
  const sxRows = readTable('BaoShiShouXingData').filter((r) => strOf(r.place) === strOf(gem.id));
  const sx = (voc ? sxRows.find((r) => numListOf(r.vocation).includes(intOf(voc))) : undefined) ?? sxRows[0];
  const xilian = readTable('BaoShiXiLianData').find((r) => strOf(r.realId) === strOf(gem.realId));
  const first = listOf(sx?.mainAttr)[0] || listOf(xilian?.mainAttr)[0] || 'attackStrenVal';
  const second = listOf(sx?.specialAttr)[0] || listOf(xilian?.mainAttr)[1];
  const out: Array<{ strValue: string; strValue2: string }> = [{ strValue: first, strValue2: String(intOf(gem.mainAttrPars)) }];
  if (intOf(gem.place) === 2 && second) out.push({ strValue: second, strValue2: String(intOf(gem.specialAttrPars2)) });
  return out;
}

/** 对外：某颗宝石（realId 或系 id）对某玩家（按职业）的默认属性。迁移脚本与单测用同一口径。 */
export function bsDefaultGemAttrs(p: any, gem: unknown): Array<{ strValue: string; strValue2: string }> {
  const row = bsGemRow(gem);
  return row ? defaultGemAttrs(row, p) : [];
}

function rollGemAttrs(gem: Row): Array<{ strValue: string; strValue2: string }> {
  const xl = readTable('BaoShiXiLianData').find((r) => strOf(r.realId) === strOf(gem.realId));
  if (!xl) return defaultGemAttrs(gem);
  const names = listOf(xl.mainAttr);
  const vals = numListOf(xl.mainAttrPars);
  const weights = numListOf(xl.weight);
  if (!names.length) return defaultGemAttrs(gem);
  const count = intOf(gem.place) === 2 ? 2 : 1;
  const used = new Set<number>();
  const out: Array<{ strValue: string; strValue2: string }> = [];
  for (let i = 0; i < count; i++) {
    let total = 0;
    const pool: number[] = [];
    for (let k = 0; k < names.length; k++) if (!used.has(k)) { total += Math.max(1, weights[k] ?? 1); pool.push(k); }
    let roll = Math.floor(Math.random() * total);
    let pick = pool[pool.length - 1] ?? 0;
    for (const k of pool) { roll -= Math.max(1, weights[k] ?? 1); if (roll < 0) { pick = k; break; } }
    used.add(pick);
    out.push({ strValue: names[pick], strValue2: String(vals[pick] ?? 0) });
  }
  return out;
}

function gemInfo(realId: string, attrs: Array<{ strValue: string; strValue2: string }>): any {
  return { id: strOf(realId), baoShiAttr: attrs.map((a) => ({ strValue: String(a.strValue), strValue2: String(a.strValue2) })) };
}

function partRealId(mainType: number, xlLv: number): Row | null {
  return readTable('BaoShiBuWeiChaCaoData').find((r) => intOf(r.xlLv) === xlLv && listOf(r.mainType).map(Number).includes(mainType)) ?? null;
}

function rollPartAttrs(mainType: number, xlLv: number): Array<{ strValue: string; strValue2: string }> {
  const row = partRealId(mainType, xlLv);
  if (!row) return [];
  const weights = numListOf(row.attrWeight);
  const pools: Array<[string[], number[]]> = [];
  for (let i = 0; i < 5; i++) {
    const names = listOf(row['qualityAttr_' + i]);
    const vals = numListOf(row['qualityAttr_' + i + 'Pars']);
    if (names.length) pools.push([names, vals]);
  }
  if (!pools.length) return [];
  const total = pools.reduce((n, _p, i) => n + Math.max(1, weights[i] ?? 0), 0);
  let roll = Math.floor(Math.random() * total);
  let pick = pools.length - 1;
  for (let i = 0; i < pools.length; i++) { roll -= Math.max(1, weights[i] ?? 0); if (roll < 0) { pick = i; break; } }
  const [names, vals] = pools[pick];
  const idx = Math.floor(Math.random() * names.length);
  return [{ strValue: names[idx], strValue2: String(vals[idx] ?? 0) }];
}

function rollDuoAttrs(id: string, lv: number, count: number, forceBest = false): Array<{ it1: number; it2: number }> {
  const row = bsGaiZaoRow(id, lv);
  if (!row) return [];
  const weights = numListOf(row.attrWeight);
  const out: Array<{ it1: number; it2: number }> = [];
  const used = new Set<string>();
  for (let n = 0; n < count; n++) {
    let total = 0;
    const pool: number[] = [];
    for (let i = 0; i < 5; i++) {
      const names = listOf(row['qualityAttr_' + i]);
      if (!names.length) continue;
      const w = Math.max(1, weights[i] ?? 0);
      total += w;
      for (let j = 0; j < names.length; j++) if (!used.has(i + ':' + j)) pool.push(i * 100 + j);
    }
    if (!pool.length || total <= 0) break;
    let pickBucket = 0;
    if (!forceBest) {
      let roll = Math.floor(Math.random() * total);
      for (let i = 0; i < 5; i++) { const w = Math.max(1, weights[i] ?? 0); roll -= w; if (roll < 0) { pickBucket = i; break; } }
    }
    let candidates = pool.filter((x) => Math.floor(x / 100) === pickBucket);
    if (!candidates.length) candidates = pool;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    used.add(Math.floor(pick / 100) + ':' + (pick % 100));
    out.push({ it1: Math.floor(pick / 100), it2: pick % 100 });
  }
  return out;
}

function duoInfo(p: any, id: string): any {
  const st = bsStateOf(p);
  const d = st.duo?.[id] ?? {};
  const cfg = bsDuoRow(id);
  const lv = intOf(d.lv);
  const attrs = d.attrs?.length ? d.attrs : rollDuoAttrs(id, lv, 4);
  if (!d.attrs?.length && cfg) { d.attrs = attrs; st.duo![id] = d; }
  return {
    id: strOf(id), lv,
    upgradeLucky: intOf(d.upgradeLucky), remoldLucky: intOf(d.remoldLucky),
    unlock: intOf(d.unlock),
    attr: attrs.map((a) => ({ it1: intOf(a.it1), it2: intOf(a.it2) })),
    tempAttr: (d.tempAttrs ?? []).map((a) => ({ it1: intOf(a.it1), it2: intOf(a.it2) })),
  };
}

/**
 * Batch 27D BG-005：部位洗练词缀结算（只算已保存 attr，pending 不算）。
 * 证据：BaoShiChaCaoView.renderItemShuXing 先 getMagicNameById 查不到才读 BWCiTiaoData.desc，
 * 同读 strValue2 显示数值 ⇒ bs_* 的 strValue2 是率值。BWCiTiaoData 160 行 attr 全为
 * addBuffBySourceType、duration 全 -1；BuffData 同名行无 pars，效果率只在 BuWeiChaCaoData pars。
 * 普通属性名按名汇总进既有通道；attackmagic/limingzhi 率 = pars × 对应色宝石 stage 和
 * （desc「等级之和的 N%」；无宝石为 0 属推断口径）。boss/jingying/highHp/lowHp 条件效果登记不做。
 */
export interface BsCitaoBonus {
 [key: string]: number;
 defenseVal: number; hpVal: number; hpRate: number; naiLiVal: number;
 attackStrenVal: number; magicStrenVal: number;
 liLiangVal: number; minJieVal: number; zhiLiVal: number;
 jianShangRate: number;
 attackStrenRate: number; magicStrenRate: number; liLiangMinJieZhiLiRate: number;
 bossDamageRate: number; jingyingDamageRate: number; highHpDamageRate: number; lowHpWeakenRate: number;
 raw: Record<string, number>;
}
export function bsCitaoBonusOf(p: any): BsCitaoBonus {
 const out: BsCitaoBonus = { defenseVal: 0, hpVal: 0, hpRate: 0, naiLiVal: 0, attackStrenVal: 0, magicStrenVal: 0, liLiangVal: 0, minJieVal: 0, zhiLiVal: 0, jianShangRate: 0, attackStrenRate: 0, magicStrenRate: 0, liLiangMinJieZhiLiRate: 0, bossDamageRate: 0, jingyingDamageRate: 0, highHpDamageRate: 0, lowHpWeakenRate: 0, raw: {} };
 if (!p) return out;
 const st = bsStateOf(p);
 const citao = new Map<string, Row>();
 for (const r of readTable('BaoShiBWCiTiaoData')) { const id = strOf(r.id); if (id) citao.set(id, r); }
 const lvlByColor = new Map<number, number>();
 for (const row of bsSlotRows()) { const color = intOf(row.slotcor); if (color <= 0) continue; const gem = strOf(st.slots?.[strOf(row.slotId)]?.gem); if (!gem) continue; lvlByColor.set(color, (lvlByColor.get(color) ?? 0) + intOf(bsGemRow(gem)?.stage)); }
 const best = new Map<string, number>();
 for (const ps of Object.values(st.parts ?? {})) {
  for (const a of ps.attr ?? []) {
   const name = strOf(a.strValue); const v = Number(a.strValue2) || 0;
   if (!name || !Number.isFinite(v) || v === 0) continue;
   const crow = citao.get(name);
   if (crow) {
    const group = strOf(crow.attrVal);
    if (!group || strOf(crow.attr) !== 'addBuffBySourceType') { out.raw[name] = (out.raw[name] ?? 0) + v; continue; }
    if (group.startsWith('bs_attackmagic')) { const n = parseInt(group.replace('bs_attackmagic', ''), 10); const rate = Number.isFinite(n) ? v * (lvlByColor.get(n) ?? 0) : 0; out.attackStrenRate += rate; out.magicStrenRate += rate; out.raw[name] = (out.raw[name] ?? 0) + v; }
    else if (group.startsWith('bs_limingzhi')) { const n = parseInt(group.replace('bs_limingzhi', ''), 10); out.liLiangMinJieZhiLiRate += Number.isFinite(n) ? v * (lvlByColor.get(n) ?? 0) : 0; out.raw[name] = (out.raw[name] ?? 0) + v; }
    else { if (v > (best.get(group) ?? 0)) best.set(group, v); out.raw[name] = v; }
    continue;
   }
   if (out[name] !== undefined) out[name] = Number(out[name]) + v; else out.raw[name] = (out.raw[name] ?? 0) + v;
  }
 }
 out.bossDamageRate = best.get('bs_bossDamage') ?? 0;
 out.jingyingDamageRate = best.get('bs_jingyingDamage') ?? 0;
 out.highHpDamageRate = best.get('bs_highHpDamage') ?? 0;
 out.lowHpWeakenRate = best.get('bs_lowHpWeaken') ?? 0;
 return out;
}
export function bsCitaoHpOf(p: any, rawHp: number): number {
 if (!p) return 0;
 const b = bsCitaoBonusOf(p);
 // batch40：naiLiVal 已并入 fourDimOf 的 naiLi_total（HP 公式 2×），这里只留 hpVal/hpRate。
 const flat = Math.round(b.hpVal);
 if (!flat && !b.hpRate) return 0;
 return Math.round((rawHp + flat) * (1 + b.hpRate)) - rawHp;
}
/** 1966 全量主面板。43 槽 + 13 部位（客户端 getBuWeiInfo 过滤 14/15）+ 属性统计。 */
export function bsPanel(p: any, now = Date.now()): any {
  const st = bsStateOf(p);
  const slots = bsSlotRows().map((row) => {
    const id = strOf(row.slotId);
    const s = st.slots?.[id] ?? {};
    const gem = strOf(s.gem);
    const attrs = s.attrs?.length ? s.attrs : (gem ? defaultGemAttrs(bsGemRow(gem) ?? {}, p) : []);
    const unLock = gem ? 2 : (intOf(s.unlock) > 0 || intOf(row.unlock) > 0 ? 1 : 0);
    return { id, unLock, baoshi: gem ? gemInfo(gem, attrs) : { id: '', baoShiAttr: [] } };
  });
  const parts: any[] = [];
  const seen = new Set<number>();
  for (const row of bsSlotRows()) {
    const mt = intOf(row.mainType);
    if (mt === 14 || mt === 15 || seen.has(mt)) continue;
    seen.add(mt);
    const ps = st.parts?.[String(mt)] ?? {};
    const attr = ps.attr ?? [];
    parts.push({
      buWeiAndIndex: { strValue: String(mt), intValue: 0 },
      chaCaoAttr: attr.map((a) => ({ strValue: String(a.strValue), strValue2: String(a.strValue2) })),
      chaCaoLvExp: { it1: intOf(ps.lv), it2: intOf(ps.exp) },
      event: ps.event
        ? { intValue: intOf(ps.event.count), strValue: strOf(ps.event.id), strValue2: String(ps.event.endAt) }
        // 客户端 setEventInfo 直接读 ev.strValue，null 会抛 TypeError；空对象走 getData 未命中分支即不显示。
        : { intValue: 0, strValue: '', strValue2: '0' },
      realId: strOf(partRealId(mt, intOf(ps.lv))?.realId ?? ''),
    });
  }
  const totals = new Map<string, number>();
  for (const s of slots) for (const a of s.baoshi.baoShiAttr) {
    const n = Number(a.strValue2) || 0;
    totals.set(a.strValue, (totals.get(a.strValue) ?? 0) + n);
  }
  const stats = Array.from(totals, ([attrName, total]) => ({ attrName, attrNum: String(total) }));
  // BaoShiChaCaoView.shwoBaoShiList 读的是顶层 chaCaoLvExp（不是每个部位自己的），但 1966 不带「当前选中部位」；
  // 取已洗练等级最高的部位作为面板经验条（服务端没有选择态，这是能自洽的唯一口径，文档标注为推断）。
  const topPart = parts.reduce((best, x) => (intOf(x.chaCaoLvExp.it1) > intOf(best.chaCaoLvExp.it1) ? x : best), parts[0] ?? { chaCaoLvExp: { it1: 0, it2: 0 } });
  return {
    baoShiChaCaoInfo: slots,
    // 1969 礼盒：仓库没有任何礼盒奖励配置与台账，awardState 恒 1（非 0 客户端不显示可领）。
    awardState: 1,
    chaCaoAttrInfo: parts,
    baoShiAttrStatistics: { attrs: stats, verNum: 0 },
    chaCaoLvExp: { it1: intOf(topPart.chaCaoLvExp.it1), it2: intOf(topPart.chaCaoLvExp.it2) },
  };
}

/** 1977 多彩面板。 */
export function bsDuoPanel(p: any): any {
  const st = bsStateOf(p);
  return { duoCaiBaoShi: bsDuoRows().map((r) => duoInfo(p, strOf(r.id))) };
}

export interface BsResult { ok: boolean; reason?: string; body?: any; costs?: Array<{ tempId: string; count: number }>; refunds?: Array<{ tempId: string; count: number }>; guaranteed?: boolean }

/** 1961 激活插槽：返回被请求槽的 unlock 列表（客户端只读 intValue 写当前选中槽），真实状态靠随后的 1966。 */
export function bsActivate(p: any, ids: unknown): BsResult {
  const rows = Array.isArray(ids) ? ids : [];
  const st = bsStateOf(p);
  const costs: Array<{ tempId: string; count: number }> = [];
  let bad = false;
  for (const raw of rows) {
    const id = strOf(raw);
    const row = bsSlotRow(id);
    if (!row) { bad = true; continue; }
    if (intOf(row.unlock) > 0) continue;
    const entry = st.slots![id] ?? {};
    if (intOf(entry.unlock) > 0) continue;
    entry.unlock = 1;
    st.slots![id] = entry;
    for (const key of ['costItem', 'costItem2']) {
      const pair = listOf(row[key]);
      if (pair.length >= 2) costs.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) });
    }
  }
  return { ok: !bad, reason: bad ? 'unknown-slot' : undefined, body: { list: rows.map((r) => ({ intValue: 1, strValue: strOf(r) })), str: '' }, costs };
}

/** 1963 只带宝石 realId，先定位它在哪个槽。 */
export function bsSlotOfGem(p: any, gemId: unknown): string {
  const id = strOf(gemId);
  if (!id) return '';
  const st = bsStateOf(p);
  for (const [sid, v] of Object.entries(st.slots ?? {})) if (strOf((v as BsSlotState).gem) === id) return sid;
  return '';
}

/** 按「客户端实际发来的 id」定位宝石行。
 *  BaoShiData 的 10 个 stage 共用同一个 id（1001/1002/…1009 全是 id=1000），realId 才是唯一行键。
 *  client-hot/BaoShiXiangQianDlg.ts:onQinRuClick 发的 str2 是列表行的 `id`（= 系 id，如 1000），
 *  官方实抓 2026-11-19（captures/traffic-17951132xx 与 17951133xx 六份）中 1962 发的是 realId（如 2001）；
 *  两种都要能吃。系 id 不带 stage ⇒ 按客户端列表口径推断：
 *  refresh 里空槽走 qianRuList(chaCaoData)（默认 stage=1），已镶嵌槽走 qianRuList(chaCaoData, 当前宝石.stage)
 *  （只列同 stage、同槽色），所以替换时 stage 必然等于当前宝石 stage。 */
function bsResolveGemRow(gemId: unknown, stageHint: number): Row | null {
  const key = strOf(gemId);
  if (!key) return null;
  const exact = bsGemRows().find((r) => strOf(r.realId) === key);
  if (exact) return exact;
  const family = bsGemRows().filter((r) => strOf(r.id) === key);
  if (!family.length) return null;
  return family.find((r) => intOf(r.stage) === stageHint) ?? family[0];
}

/** 1962/1963/1964：镶嵌 / 升级 / 替换。升级从下一 stage 取成本；替换取累计差额，负数作为退款。 */
export function bsInlay(p: any, slotId: unknown, gemId: unknown, mode: 'inlay' | 'replace' | 'upgrade'): BsResult {
  const st = bsStateOf(p);
  const slot = bsSlotRow(slotId);
  if (!slot) return { ok: false, reason: 'unknown-slot' };
  const sid = strOf(slotId);
  const cur = strOf(st.slots?.[sid]?.gem);
  let gemRow: Row | null = null;
  if (mode === 'inlay' && cur) return { ok: false, reason: 'occupied' };
  if (mode !== 'upgrade' && !(intOf(st.slots?.[sid]?.unlock) > 0 || intOf(slot.unlock) > 0)) return { ok: false, reason: 'locked' };
  if (mode === 'upgrade') {
    const curRow = bsGemRow(cur);
    if (!curRow) return { ok: false, reason: 'no-gem' };
    gemRow = bsGemRows().find((r) => strOf(r.id) === strOf(curRow.id) && intOf(r.stage) === intOf(curRow.stage) + 1) ?? null;
    if (!gemRow) return { ok: false, reason: 'max-level' };
  } else {
    // 替换时客户端只列当前宝石同 stage 的同色宝石 ⇒ 用当前宝石 stage 兜住「系 id 不带 stage」的坑，
    // 否则 3 级槽换成另一颗 3 级宝石会被静默解析成 1 级行（属性与累计成本一起错位）。
    const curStage = mode === 'replace' && cur ? intOf(bsGemRow(cur)?.stage) : 0;
    gemRow = bsResolveGemRow(gemId, curStage > 0 ? curStage : 1);
    if (!gemRow) return { ok: false, reason: 'unknown-gem' };
    const colors = numListOf(gemRow.slotcolor);
    if (!colors.includes(intOf(slot.slotcor))) return { ok: false, reason: 'color' };
    // BaoShiData.lv 是宝石自身的等级需求列，仓库里没有对应的等级门槛语义证据，不做编造式拦截。
  }
  const costs: Array<{ tempId: string; count: number }> = [];
  const refunds: Array<{ tempId: string; count: number }> = [];
  const pushCost = (row: Row | null) => {
    if (!row) return;
    if (strOf(row.costItem) && intOf(row.quantity) > 0) costs.push({ tempId: strOf(row.costItem), count: intOf(row.quantity) });
    if (strOf(row.costItem2) && intOf(row.quantity2) > 0) costs.push({ tempId: strOf(row.costItem2), count: intOf(row.quantity2) });
  };
  if (mode === 'replace' && cur) {
    const oldRow = bsGemRow(cur);
    const sumOf = (row: Row | null) => {
      if (!row) return { dust: 0, money: 0 };
      let dust = 0, money = 0;
      for (const r of bsGemRows()) if (strOf(r.id) === strOf(row.id) && intOf(r.stage) <= intOf(row.stage)) { dust += intOf(r.quantity); money += intOf(r.quantity2); }
      return { dust, money };
    };
    const a = sumOf(oldRow), b = sumOf(gemRow);
    const dd = b.dust - a.dust, dm = b.money - a.money;
    if (dd > 0) costs.push({ tempId: '50001', count: dd }); else if (dd < 0) refunds.push({ tempId: '50001', count: -dd });
    if (dm > 0) costs.push({ tempId: '10002', count: dm }); else if (dm < 0) refunds.push({ tempId: '10002', count: -dm });
  } else pushCost(gemRow);
  const entry = st.slots![sid] ?? {};
  entry.gem = strOf(gemRow!.realId);
  if (mode === 'upgrade' && entry.attrs?.length) {
    const xl = readTable('BaoShiXiLianData').find((r) => strOf(r.realId) === strOf(gemRow!.realId));
    const names = listOf(xl?.mainAttr);
    const vals = numListOf(xl?.mainAttrPars);
    entry.attrs = entry.attrs.map((a, idx) => {
      const k = names.indexOf(a.strValue);
      const val = k >= 0 ? vals[k] : (idx === 0 ? intOf(gemRow!.mainAttrPars) : intOf(gemRow!.specialAttrPars2));
      return { strValue: a.strValue, strValue2: String(val ?? 0) };
    });
  } else {
    entry.attrs = defaultGemAttrs(gemRow!, p);
  }
  delete entry.pending;
  st.slots![sid] = entry;
  return { ok: true, body: gemInfo(entry.gem, entry.attrs), costs, refunds };
}

/** 各入口传的「槽」标识口径不一：1967/1965/1968/1970–1972 传槽 id（"1".."43"），
 *  1963（client-hot/BaoShiShengJiDlg.ts:UpLevelClick 发 gemInfo.id，即槽条目 id）也传槽 id；
 *  而官方实抓 2026-11-19 的探针 1963 传的是宝石 realId。槽 id 与宝石 realId 值域不相交
 *  （"1".."43" vs 1001..6010）⇒ 先当槽 id、再当宝石 realId 反查，两条路都能走通。 */
export function bsResolveSlot(p: any, v: unknown): string {
  const key = strOf(v);
  if (!key) return '';
  if (bsSlotRow(key)) return key;
  return bsSlotOfGem(p, key);
}

/** 1965/1968 宝石洗练：预览写 pending，保存提交 attrs。 */
export function bsGemRefine(p: any, slotId: unknown, save: boolean): BsResult {
  const st = bsStateOf(p);
  const sid = strOf(slotId);
  const gem = strOf(st.slots?.[sid]?.gem);
  const row = bsGemRow(gem);
  if (!row) return { ok: false, reason: 'no-gem' };
  const entry = st.slots![sid]!;
  if (save) {
    if (!entry.pending?.length) return { ok: false, reason: 'no-preview' };
    entry.attrs = entry.pending;
    delete entry.pending;
    return { ok: true, body: gemInfo(gem, entry.attrs) };
  }
  entry.pending = rollGemAttrs(row);
  const xl = readTable('BaoShiXiLianData').find((r) => strOf(r.realId) === strOf(row.realId));
  const costs: Array<{ tempId: string; count: number }> = [];
  if (xl) {
    for (const key of ['refine', 'refine2']) {
      const pair = listOf(xl[key]);
      if (pair.length >= 2) costs.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) });
    }
  }
  return { ok: true, body: gemInfo(gem, entry.pending), costs };
}

/** Batch27E BG-011：1967 唯一重置入口按表扣重置材料。
 *  客户端 ChaCaoItem.chongZhiClick 弹 getBaoShiResetStr（返尘合计 + resetItem + resetItem2 明示）
 *  后发 C2S_1967；BaoShiData.resetItem2 形如 '10004,50'（42 行非空，当前宝石等级行），resetItem 全表空。
 *  cntOf 未传（旧调用/探针兼容）时不查料、只回 costs 不清槽外状态（行为与 Batch27E 前一致在「清槽」上）；
 *  传入时以「有效余额」查料才清槽——数字货币走钱包（10001/10002→money、10003/10004→gold，
 *  与 bsSpend/bsCurrencyOf 同通道），其余走 cntOf（背包）。这样 10004 这类绑钻重置费在纯函数层也能判足。 */
export function bsRemoveBalanceOf(p: any, tempId: string, cntOf?: (tempId: string) => number): number {
  if (tempId === '10001' || tempId === '10002') return intOf(p?.money);
  if (tempId === '10003' || tempId === '10004') return intOf(p?.gold);
  if (/^[0-9]+$/.test(tempId)) {
    const w = p?.wallets?.[tempId];
    if (typeof w === 'number') return w;
  }
  return cntOf ? cntOf(tempId) : 0;
}

export function bsRemove(p: any, slotId: unknown, cntOf?: (tempId: string) => number): BsResult {
  const st = bsStateOf(p);
  const sid = strOf(slotId);
  if (!bsSlotRow(sid)) return { ok: false, reason: 'unknown-slot' };
  // 重置材料 = 当前宝石行 resetItem + resetItem2（两列同形 'id,count'；空列不产生）
  const gem = strOf(st.slots?.[sid]?.gem);
  const row = gem ? bsGemRow(gem) : null;
  const costs: Array<{ tempId: string; count: number }> = [];
  for (const key of ['resetItem', 'resetItem2']) {
    const pair = listOf(row?.[key]);
    if (pair.length >= 2 && intOf(pair[1]) > 0) costs.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) });
  }
  if (costs.length) {
    if (!cntOf) return { ok: false, reason: 'reset-nocurrency', costs };
    for (const c of costs) {
      if (bsRemoveBalanceOf(p, c.tempId, cntOf) < c.count) return { ok: false, reason: 'reset-nocurrency', costs };
    }
  }
  // 只清宝石与洗练结果，保留玩家花过钱的激活态（否则卸下一次就得重新开槽）。
  const keep = intOf(st.slots?.[sid]?.unlock);
  st.slots![sid] = keep > 0 ? { unlock: keep } : {};
  return { ok: true, costs };
}

const BW_EXP = () => readTable('BaoShiBWXiLianLvData');
function bwNeedExp(lv: number): number { return intOf(BW_EXP().find((r) => intOf(r.lv) === lv)?.needExp, 0); }
function bwMaxLv(): number { return Math.max(0, ...BW_EXP().map((r) => intOf(r.lv))); }

function partRow(p: any, mainType: number): BsPartState {
  const st = bsStateOf(p);
  const key = String(mainType);
  const ps = st.parts![key] ?? {};
  st.parts![key] = ps;
  return ps;
}
function partInfo(p: any, mainType: number, attrOverride?: Array<{ strValue: string; strValue2: string }>): any {
  const ps = partRow(p, mainType);
  // 1970 的响应要带「本次抽到的新词条」（客户端 showNextInfo 直接把 chaCaoAttr[0] 画在右侧预览栏），
  // 而 ps.attr 只有 1971 保存后才更新，所以抽词条时要显式传 pending。
  const shown = attrOverride ?? ps.attr ?? [];
  return {
    buWeiAndIndex: { strValue: String(mainType), intValue: 0 },
    chaCaoAttr: shown.map((a) => ({ strValue: String(a.strValue), strValue2: String(a.strValue2) })),
    chaCaoLvExp: { it1: intOf(ps.lv), it2: intOf(ps.exp) },
    event: ps.event
      ? { intValue: intOf(ps.event.count), strValue: strOf(ps.event.id), strValue2: String(ps.event.endAt) }
      : { intValue: 0, strValue: '', strValue2: '0' },
    realId: strOf(partRealId(mainType, intOf(ps.lv))?.realId ?? ''),
  };
}
function partCosts(mainType: number, lv: number): Array<{ tempId: string; count: number }> {
  const row = partRealId(mainType, lv);
  if (!row) return [];
  const out: Array<{ tempId: string; count: number }> = [];
  for (const key of ['refine', 'refine2']) {
    const pair = listOf(row[key]);
    if (pair.length >= 2) out.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) });
  }
  return out;
}

/** 1972 激活部位洗练。 */
export function bsPartActivate(p: any, mainType: unknown): BsResult {
  const mt = intOf(mainType);
  if (!readTable('BaoShiBuWeiChaCaoData').some((r) => listOf(r.mainType).map(Number).includes(mt))) return { ok: false, reason: 'unknown-part' };
  const ps = partRow(p, mt);
  if (ps.attr?.length) return { ok: false, reason: 'already' };
  ps.lv = 0; ps.exp = 0; ps.attr = rollPartAttrs(mt, 0);
  return { ok: true, body: partInfo(p, mt), costs: partCosts(mt, 0) };
}

/** 1970 部位单抽：扣成本 + 加经验，溢出按配置需Exp 升级；event 用 ShiJianData 加权抽取。 */
export function bsPartRoll(p: any, mainType: unknown): BsResult {
  const mt = intOf(mainType);
  const ps = partRow(p, mt);
  if (!ps.attr?.length) return { ok: false, reason: 'not-active' };
  const lv = intOf(ps.lv);
  if (lv >= bwMaxLv()) return { ok: false, reason: 'max-lv' };
  const costs = partCosts(mt, lv);
  // 事件 id=1（客户端 setEventInfo 里调 changeItemCount(1) 显示少收 1 个材料）：本次洗练少收 1 个，消耗一次机会。
  const now = Date.now();
  const curEvent = ps.event;
  if (curEvent && strOf(curEvent.id) === '1' && intOf(curEvent.count) > 0 && intOf(curEvent.endAt) > now) {
    if (costs[0] && costs[0].count > 0) costs[0] = { ...costs[0], count: costs[0].count - 1 };
    curEvent.count = intOf(curEvent.count) - 1;
    if (intOf(curEvent.count) <= 0) delete ps.event;
  }
  ps.pending = rollPartAttrs(mt, lv);
  const gain = bsConstInt('refineExp', 1);
  let exp = intOf(ps.exp) + Math.max(1, gain);
  let level = lv;
  while (level < bwMaxLv() && exp >= bwNeedExp(level)) { exp -= bwNeedExp(level); level += 1; }
  ps.lv = level; ps.exp = exp;
  const events = readTable('BaoShiBWShiJianData');
  // 只在没有生效中的事件时重掷，否则会把「灵光一现」剩余次数冲掉。
  if (events.length && (!ps.event || intOf(ps.event.endAt) <= now || intOf(ps.event.count) <= 0)) {
    let total = 0; const weights = events.map((r) => { const w = Math.max(1, intOf(r.weight)); total += w; return w; });
    let roll = Math.floor(Math.random() * total);
    let pick = events.length - 1;
    for (let i = 0; i < events.length; i++) { roll -= weights[i]; if (roll < 0) { pick = i; break; } }
    const ev = events[pick];
    ps.event = { count: intOf(ev.count), id: strOf(ev.id), endAt: Date.now() + intOf(ev.time) * 1000 };
  }
  return { ok: true, body: partInfo(p, mt, ps.pending), costs: costs.filter((c) => c.count > 0) };
}

/** 1971 保存部位洗练。 */
export function bsPartSave(p: any, mainType: unknown): BsResult {
  const mt = intOf(mainType);
  const ps = partRow(p, mt);
  if (!ps.pending?.length) return { ok: false, reason: 'no-preview' };
  ps.attr = ps.pending;
  delete ps.pending;
  return { ok: true, body: partInfo(p, mt) };
}

/** 1973 解锁多彩槽；1974 升级（按 probability 判定成功，minCount 保底，luckyItem 跳过费用）；1975/1976 改造预览/保存。 */
export function bsDuoUnlock(p: any, id: unknown): BsResult {
  const row = bsDuoRow(id);
  if (!row) return { ok: false, reason: 'unknown-duo' };
  // BaoShiDuoCaiData.unlock=checkLv / unlockPars=60：解锁要求玩家等级达到 60。
  if (strOf(row.unlock) === 'checkLv' && intOf(p?.lv) < intOf(row.unlockPars)) return { ok: false, reason: 'lv' };
  const st = bsStateOf(p);
  const key = strOf(row.id);
  const d = st.duo![key] ?? {};
  if (intOf(d.unlock) > 0) return { ok: false, reason: 'already' };
  d.unlock = 1; d.lv = 0; d.upgradeLucky = 0; d.remoldLucky = 0; d.attrs = rollDuoAttrs(key, 0, intOf(row.maxLv) > 0 ? 4 : 0);
  st.duo![key] = d;
  return { ok: true, body: duoInfo(p, key), costs: [['costItem', 'costItem2']].flat().map((k) => {
    const pair = listOf(row[k]); return pair.length >= 2 ? { tempId: strOf(pair[0]), count: intOf(pair[1]) } : { tempId: '', count: 0 };
  }).filter((c) => c.tempId && c.count > 0) };
}

/** GM 测试钩子：跳过等级门槛与成本直接解锁多彩槽，只为 e2e 覆盖 1974–1976；玩家路径仍走 1973 的 checkLv 门槛。 */
export function bsDuoForceUnlock(p: any, id: unknown): boolean {
  const row = bsDuoRow(id);
  if (!row) return false;
  const st = bsStateOf(p);
  const key = strOf(row.id);
  const d = st.duo![key] ?? {};
  if (intOf(d.unlock) > 0) return true;
  d.unlock = 1; d.lv = 0; d.upgradeLucky = 0; d.remoldLucky = 0; d.attrs = [];
  st.duo![key] = d;
  return true;
}

export function bsDuoUpgrade(p: any, id: unknown, useRetention: boolean): BsResult {
  const st = bsStateOf(p);
  const key = strOf(id);
  const d = st.duo![key] ?? {};
  if (intOf(d.unlock) <= 0) return { ok: false, reason: 'locked' };
  const meta = bsDuoRow(key);
  if (!meta) return { ok: false, reason: 'unknown-duo' };
  const lv = intOf(d.lv);
  if (lv >= intOf(meta.maxLv, 15)) return { ok: false, reason: 'max-lv' };
  const row = bsDuoUpRow(key, lv);
  if (!row) return { ok: false, reason: 'max-lv' };
  st.duo![key] = d;
  const costs: Array<{ tempId: string; count: number }> = [];
  if (!useRetention) {
    for (const k of ['costItem', 'costItem2']) {
      const pair = listOf(row[k]);
      if (pair.length >= 2) costs.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) });
    }
  }
  const probability = Math.min(1, Math.max(0, Number(row.probability) || 0));
  const minCount = Math.max(1, intOf(row.minCount, 1));
  const lucky = intOf(d.upgradeLucky) + 1;
  if (Math.random() < probability || lucky >= minCount) {
    d.lv = lv + 1; d.upgradeLucky = 0; d.attrs = rollDuoAttrs(key, lv + 1, 4);
  } else d.upgradeLucky = lucky;
  if (useRetention) {
    const keep = listOf(row.retentionLevelItem);
    if (keep.length >= 2) costs.push({ tempId: strOf(keep[0]), count: intOf(keep[1]) });
  }
  return { ok: true, body: duoInfo(p, key), costs };
}

export function bsDuoRemold(p: any, id: unknown, lockIdx: number): BsResult {
  const st = bsStateOf(p);
  const key = strOf(id);
  const d = st.duo![key] ?? {};
  st.duo![key] = d;
  if (intOf(d.unlock) <= 0) return { ok: false, reason: 'locked' };
  const lv = intOf(d.lv);
  const row = bsGaiZaoRow(key, lv);
  if (!row) return { ok: false, reason: 'no-gai-zao' };
  const prev = d.attrs ?? [];
  const count = prev.length || 4;
  const min = bsConstInt('gaiZaoMinCount', 30);
  // 改造保底：gaiZaoMinCount 次未出高品质后，下一轮强制最高品质档（qualityAttr_0）；出保底后计数归零。
  const guarantee = intOf(d.remoldLucky) >= min;
  const temp = rollDuoAttrs(key, lv, count, guarantee);
  const lock = Number.isInteger(lockIdx) && lockIdx >= 0 && lockIdx < prev.length ? lockIdx : -1;
  if (lock >= 0 && temp[lock]) temp[lock] = prev[lock];
  d.tempAttrs = temp;
  const multiple = lock >= 0 ? 2 : 1;
  const costs: Array<{ tempId: string; count: number }> = [];
  for (const k of ['refine', 'refine2']) {
    const pair = listOf(row[k]);
    if (pair.length >= 2) costs.push({ tempId: strOf(pair[0]), count: intOf(pair[1]) * multiple });
  }
  d.remoldLucky = guarantee ? 0 : Math.min(min, intOf(d.remoldLucky) + 1);
  return { ok: true, body: duoInfo(p, key), costs, guaranteed: guarantee };
}

export function bsDuoRemoldSave(p: any, id: unknown): BsResult {
  const st = bsStateOf(p);
  const key = strOf(id);
  const d = st.duo![key] ?? {};
  st.duo![key] = d;
  if (!d.tempAttrs?.length) return { ok: false, reason: 'no-preview' };
  d.attrs = d.tempAttrs; d.tempAttrs = []; d.remoldLucky = 0;
  return { ok: true, body: duoInfo(p, key) };
}

/** GM 发放宝石之尘/多彩材料等数字或 I 前缀物品（只加存档，不构包；handler 调 pushBag0 发包）。 */
export function bsGrant(p: any, tempId: string, count: number): void {
  const id = strOf(tempId);
  const n = intOf(count);
  if (!id || n <= 0) return;
  const items = (p?.items ?? []) as Array<{ uuid: string; tempId: string; count: number; bag?: number; slot?: number }>;
  const rec = items.find((i) => i.tempId === id && (i.bag ?? 0) === 0);
  if (rec) rec.count += n;
  else items.push({ uuid: 'bs-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 10000), tempId: id, count: n, bag: 0, slot: firstFreeSlot(items, 0) });
  if (p) p.items = items;
}

