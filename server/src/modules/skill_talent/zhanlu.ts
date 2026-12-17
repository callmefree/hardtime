import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 137 轮：ZhanLu「圣主」整族（1261 / 1262 / 1263 / 1264 / 1265 / 1267 / 1268 / 1269 / 1271 / 1272）。
 *
 * 整族 hot-only：旧表 proto/msgmap.json 的 req 侧完全没有这 10 个号 → index.ts 每个 handler 先判 isHot()。
 * 客户端硬约束（逐条读 client-hot 得到，违反即崩或面板不可达）：
 *   ① ZhanLuDataPush.zhanHunList 必须**恰好 8 项且顺序 == shengZhuAllType 行序**（index 1..8）：
 *      RoleZhanLuView.setZhanHunData 用 children.length 循环且 zhanHunCfgData[t].name 无判空；
 *      zhanHunId 必须是 hl_00X 字面量（setZHMsgInfo 按 id 精确匹配，写错静默无效）。
 *   ② wuHunId 必须是 "sq_001"，wuHunLv ∈ 0..100：setSkillData 里 getWuHunDataById(wuHunId+"0"+wuHunLv)
 *      之后直接读 .skillPos，落空即 TypeError；wuHunLv 还决定品质区间（0-19/20-39/40-59/60-79/80-150）。
 *   ③ zhSkillList 至少 1 项（ZhanHunSkillList.find 无判空），技能栏恒 3 槽（index 0..2）；
 *      ZhanHunSkill.skillId 是 **string**（客户端 getRealSkillIcon(skillId)）。空 repeated 编码后不上线，
 *      客户端拿到 undefined 就崩 —— 所以 8 / 3 / 17 三个数组在服务端一律显式构造。
 *   ④ 1263 / 1264 的 resp 是 Int2StrMsg，两轴必须同时给：intValue = 新的**等级**、intValue2 = 新的**星级**
 *      （升级回包漏 intValue2 → 星级变 undefined → 图标 atlas 崩）。注意 Int2StrMsg 的 intValue 是 3 号字段。
 *   ⑤ 1267 绝不能回 it>5：客户端 0==code 后无条件 skillLv=it 再 refresh，refresh 里
 *      getSkillCfgByLvId(12001, lv).name 与 getData(shengZhuSkillData, tid+"00"+lv) 都不判空。
 *      顶 5 级必须回非 0 code（0==t 不成立就不 refresh）。
 *   ⑥ 1267 的 str 传的是 tid（12001）而不是行 id（12001001）；1268 的 skillId 是 string。
 *   ⑦ 1271 的请求只有 (it1=mainType, it2=subType)，没有行 id：subType0 桶里同时混了
 *      mainType0 的 id 1..20 与 mainType1 的 id 27..34，必须双条件过滤。
 *   ⑧ 1265 / 1271 的 list 必须非空（NetClient 是 if(0==n && t && t.list.length>0) 才合并 + emit），
 *      CardSjResp.id 必须是 shengZhuJiNian.id 的字符串形式，且与登录载荷 CardSj.uuid 同源。
 *   ⑨ status 值域只允许 0 未达成 / 1 可领 / 2 已领（客户端只有这三个分支）。
 *   ⑩ 等级门槛：客户端 canUpQiLingLvAndStar 要求 playerData.level >= 60 且 player.level > playerLv(=60)，
 *      canWuHunShengji 要求 player.level > 55 → 服务端按配置行的 playerLv 做「严格大于」校验。
 *
 * 诚实边界：
 *   - 升级/升星/圣技/圣器的**材料**（I0030044 裂光余烬 / I0030046 混沌结晶 / I0030047 淬火晶簇 /
 *     I0030048 奥术卷轴）只写日志不扣除；只扣配置里的货币（10002 = 绑金 → p.money，
 *     10004 = 绑钻 → p.gold），与第 136 轮 GuildUltBoss 的 buff 升级口径一致。
 *   - server/data/config 里**没有 shengZhuShengHuaData.txt**（客户端 ZhanLuMaxDlg / ZhanLuManager /
 *     ConfigManager 都引用它）→ 1272 只做协议级模拟（shenghuaLv 0..10，不参与任何属性计算），
 *     真机上「升华页」UI 不可达，按 BaoShi 式如实标注，不进验收判据。
 *   - 1261 的属性是**展示值**（按当前等级/星级查表累加），不写进角色战斗属性。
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

function splitList(v: string): string[] {
  return v ? v.split(';').map((x) => x.trim()).filter((x) => x.length > 0) : [];
}

/** 「I0030044,10」/「10002,200」→ { id, n } */
function parseCostPair(v: string): { id: string; n: number } | null {
  if (!v) return null;
  const parts = v.split(',');
  const id = (parts[0] ?? '').trim();
  const n = Number((parts[1] ?? '').trim());
  if (!id) return null;
  if (!Number.isFinite(n) || n <= 0) return null;
  return { id, n };
}

/** 「10004,5;I0030044,5」→ 多段奖励 */
function parseRewards(v: string): Array<{ id: string; n: number }> {
  const out: Array<{ id: string; n: number }> = [];
  for (const seg of v.split(';')) {
    const one = parseCostPair(seg.trim());
    if (one) out.push(one);
  }
  return out;
}

// ---- 表访问 ----

export interface ZlHunRow {
  hunId: string;
  lv: number;
  playerLv: number;
  costItem: string;
  costCurrency: string;
  mainAttr: string[];
  mainAttrPars: string[];
  attrPars: string[];
}

export interface ZlStarRow {
  hunId: string;
  star: number;
  costItem: string;
  costCurrency: string;
  seniorAttr: string[];
  seniorAttrPars: string[];
}

export interface ZlWhRow {
  lv: number;
  playerLv: number;
  skillPos: number;
  costItem: string;
  costCurrency: string;
  mainAttr: string[];
  mainAttrPars: string[];
  seniorAttr: string[];
  seniorAttrPars: string[];
}

export interface ZlSkillRow {
  tid: string;
  lv: number;
  attr: string[];
  attrVal: string[];
  attr1: string[];
  attr1Val: string[];
  costItem: string;
}

export interface ZlJiNianRow {
  id: string;
  mainType: number;
  subType: number;
  count: number;
  rewards: string;
  name: string;
}

/** 8 系 id，按 shengZhuAllType 的 index 升序（客户端槽位顺序）。 */
export function zlHunIds(): string[] {
  const t = table('shengZhuAllType.txt');
  const rows = t.rows
    .map((r) => ({ id: col(t.head, r, 'id'), index: Number(col(t.head, r, 'index', '0')) }))
    .filter((r) => r.id);
  rows.sort((a, b) => a.index - b.index);
  return rows.map((r) => r.id);
}

/** 17 个圣技 tid（shengZhuSkillUnlockData 行序）。 */
export function zlSkillTids(): string[] {
  const t = table('shengZhuSkillUnlockData.txt');
  return t.rows.map((r) => col(t.head, r, 'tid')).filter((x) => x.length > 0);
}

export const ZL_WUHUN_ID = 'sq_001';
export const ZL_SKILL_SLOTS = 3;
export const ZL_MAX_STAR = 5;
export const ZL_MAX_SKILL_LV = 5;
export const ZL_MAX_SHENGHUA = 10;

/** 该系的开放等级（shengZhuAllType.playerLv，默认 60）。升星没有独立等级列，沿用同一门槛。 */
export function zlHunOpenLv(hunId: string): number {
  const t = table('shengZhuAllType.txt');
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== hunId) continue;
    return Number(col(t.head, r, 'playerLv', '60'));
  }
  return 60;
}

export function zlHunLvRow(hunId: string, lv: number): ZlHunRow | null {
  const t = table('shengZhuUpLv.txt');
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== hunId) continue;
    if (Number(col(t.head, r, 'lv', '-1')) !== lv) continue;
    return {
      hunId,
      lv,
      playerLv: Number(col(t.head, r, 'playerLv', '60')),
      costItem: col(t.head, r, 'costItem'),
      costCurrency: col(t.head, r, 'costCurrency'),
      mainAttr: splitList(col(t.head, r, 'mainAttr')),
      mainAttrPars: splitList(col(t.head, r, 'mainAttrPars')),
      attrPars: splitList(col(t.head, r, 'attrPars')),
    };
  }
  return null;
}

export function zlHunMaxLv(hunId: string): number {
  const t = table('shengZhuUpLv.txt');
  let max = 0;
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== hunId) continue;
    const lv = Number(col(t.head, r, 'lv', '0'));
    if (Number.isFinite(lv) && lv > max) max = lv;
  }
  return max;
}

export function zlHunStarRow(hunId: string, star: number): ZlStarRow | null {
  const t = table('shengZhuUpStar.txt');
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== hunId) continue;
    if (Number(col(t.head, r, 'star', '-1')) !== star) continue;
    return {
      hunId,
      star,
      costItem: col(t.head, r, 'costItem'),
      costCurrency: col(t.head, r, 'costCurrency'),
      seniorAttr: splitList(col(t.head, r, 'seniorAttr')),
      seniorAttrPars: splitList(col(t.head, r, 'seniorAttrPars')),
    };
  }
  return null;
}

export function zlWuHunRow(lv: number): ZlWhRow | null {
  const t = table('shengZhuSQUpLv.txt');
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== ZL_WUHUN_ID) continue;
    if (Number(col(t.head, r, 'lv', '-1')) !== lv) continue;
    return {
      lv,
      playerLv: Number(col(t.head, r, 'playerLv', '55')),
      skillPos: Number(col(t.head, r, 'skillPos', '1')),
      costItem: col(t.head, r, 'costItem'),
      costCurrency: col(t.head, r, 'costCurrency'),
      mainAttr: splitList(col(t.head, r, 'mainAttr')),
      mainAttrPars: splitList(col(t.head, r, 'mainAttrPars')),
      seniorAttr: splitList(col(t.head, r, 'seniorAttr')),
      seniorAttrPars: splitList(col(t.head, r, 'seniorAttrPars')),
    };
  }
  return null;
}

export function zlWuHunMaxLv(): number {
  const t = table('shengZhuSQUpLv.txt');
  let max = 0;
  for (const r of t.rows) {
    if (col(t.head, r, 'id') !== ZL_WUHUN_ID) continue;
    const lv = Number(col(t.head, r, 'lv', '0'));
    if (Number.isFinite(lv) && lv > max) max = lv;
  }
  return max;
}

export function zlSkillRow(tid: string, lv: number): ZlSkillRow | null {
  const t = table('shengZhuSkillData.txt');
  for (const r of t.rows) {
    if (col(t.head, r, 'tid') !== tid) continue;
    if (Number(col(t.head, r, 'lv', '-1')) !== lv) continue;
    return {
      tid,
      lv,
      attr: splitList(col(t.head, r, 'attr')),
      attrVal: splitList(col(t.head, r, 'attrVal')),
      attr1: splitList(col(t.head, r, 'attr1')),
      attr1Val: splitList(col(t.head, r, 'attr1Val')),
      costItem: col(t.head, r, 'costItem'),
    };
  }
  return null;
}

export function zlJiNianRows(): ZlJiNianRow[] {
  const t = table('shengZhuJiNian.txt');
  return t.rows
    .map((r) => ({
      id: col(t.head, r, 'id'),
      mainType: Number(col(t.head, r, 'mainType', '0')),
      subType: Number(col(t.head, r, 'subType', '0')),
      count: Number(col(t.head, r, 'count', '0')),
      rewards: col(t.head, r, 'rewards'),
      name: col(t.head, r, 'name'),
    }))
    .filter((r) => r.id.length > 0 && Number.isFinite(r.count));
}

// ---- 存档 ----

export interface ZlHunSave { lv: number; star: number; state?: number }
export interface ZlSave {
  huns?: Record<string, ZlHunSave>;
  wuHun?: { lv: number; shenghuaLv: number; state?: number };
  skills?: Record<string, number>;
  slots?: (string | null)[];
  jiNian?: Record<string, { num: number; status: number }>;
}

/** 取（并首次物化）玩家台账：默认 8 系全 0 级 0 星、圣器 0 级、17 个圣技全 1 级、技能栏前 3 槽。 */
export function zlStateOf(p: PlayerRecord | null | undefined): ZlSave | null {
  if (!p) return null;
  if (!p.zhanlu) p.zhanlu = {};
  const st = p.zhanlu;
  if (!st.huns) st.huns = {};
  for (const id of zlHunIds()) {
    const cur = st.huns[id];
    if (!cur) st.huns[id] = { lv: 0, star: 0, state: 0 };
    else {
      if (!Number.isFinite(cur.lv)) cur.lv = 0;
      if (!Number.isFinite(cur.star)) cur.star = 0;
    }
  }
  if (!st.wuHun) st.wuHun = { lv: 0, shenghuaLv: 0, state: 0 };
  if (!Number.isFinite(st.wuHun.lv)) st.wuHun.lv = 0;
  if (!Number.isFinite(st.wuHun.shenghuaLv)) st.wuHun.shenghuaLv = 0;
  if (!st.skills) st.skills = {};
  const tids = zlSkillTids();
  for (const tid of tids) {
    const lv = Number(st.skills[tid] ?? 1);
    st.skills[tid] = Number.isFinite(lv) && lv >= 1 && lv <= ZL_MAX_SKILL_LV ? Math.trunc(lv) : 1;
  }
  if (!Array.isArray(st.slots) || st.slots.length !== ZL_SKILL_SLOTS) {
    st.slots = [tids[0] ?? '', tids[1] ?? '', tids[2] ?? ''];
  }
  if (!st.jiNian) st.jiNian = {};
  return st;
}

/** 测试用：清表缓存之外不动存档；这里只清内部缓存。 */
export function zlReset(): void {
  cache.clear();
}

// ---- 载荷 ----

/** 累计进度（1271 的三类条件都用它）。 */
export function zlProgress(p: PlayerRecord | null): { hunLv: number; hunStar: number; whLv: number } {
  const st = zlStateOf(p);
  if (!st) return { hunLv: 0, hunStar: 0, whLv: 0 };
  let hunLv = 0;
  let hunStar = 0;
  for (const id of zlHunIds()) {
    const r = st.huns?.[id];
    hunLv += r?.lv ?? 0;
    hunStar += r?.star ?? 0;
  }
  return { hunLv, hunStar, whLv: st.wuHun?.lv ?? 0 };
}

function progressOfRow(p: PlayerRecord | null, row: ZlJiNianRow): number {
  const pr = zlProgress(p);
  if (row.mainType === 0 && row.subType === 0) return pr.hunLv;
  if (row.mainType === 0 && row.subType === 1) return pr.hunStar;
  if (row.mainType === 1 && row.subType === 0) return pr.whLv;
  return 0;
}

/** ZhanLuDataPush（登录载荷 tag56 与 1270 推送共用）。 */
export function zlPayload(p: PlayerRecord | null) {
  const st = zlStateOf(p);
  const ids = zlHunIds();
  const tids = zlSkillTids();
  const zhanHunList = ids.map((id) => {
    const r = st?.huns?.[id];
    return { zhanHunId: id, zhanHunLv: r?.lv ?? 0, zhanHunStar: r?.star ?? 0, state: r?.state ?? 0 };
  });
  const slots = st?.slots ?? [];
  const zhSkillList = Array.from({ length: ZL_SKILL_SLOTS }, (_, i) => {
    const raw = slots[i];
    const tid = raw && tids.includes(String(raw)) ? String(raw) : (tids[i] ?? '');
    return { index: i, skillId: tid, skillLv: st?.skills?.[tid] ?? 1 };
  });
  return {
    zhanHunList,
    wuHun: {
      wuHunId: ZL_WUHUN_ID,
      wuHunLv: st?.wuHun?.lv ?? 0,
      state: st?.wuHun?.state ?? 0,
      shenghuaLv: st?.wuHun?.shenghuaLv ?? 0,
    },
    zhSkillList,
  };
}

const BASE_ATTRS = new Set(['naiLiVal', 'hpVal', 'defenseVal', 'attackStrenVal', 'magicStrenVal']);

function numStr(n: number): string {
  const v = Math.round(n * 10000) / 10000;
  return String(v);
}

function pushAttr(map: Map<string, number>, names: string[], vals: string[]): void {
  const n = Math.min(names.length, vals.length);
  for (let i = 0; i < n; i++) {
    const name = names[i];
    const v = Number(vals[i]);
    if (!name || !Number.isFinite(v)) continue;
    map.set(name, (map.get(name) ?? 0) + v);
  }
}

/** ZhanLuInfo：面板展示值（type1 基础 / type2 高级与 PVP），按当前等级星级查表累加。 */
export function zlInfoPayload(p: PlayerRecord | null) {
  const st = zlStateOf(p);
  const base = new Map<string, number>();
  const adv = new Map<string, number>();
  for (const id of zlHunIds()) {
    const r = st?.huns?.[id];
    const lvRow = zlHunLvRow(id, r?.lv ?? 0);
    if (lvRow) pushAttr(base, lvRow.mainAttr, lvRow.mainAttrPars);
    const starRow = zlHunStarRow(id, r?.star ?? 0);
    if (starRow) pushAttr(adv, starRow.seniorAttr, starRow.seniorAttrPars);
  }
  const whRow = zlWuHunRow(st?.wuHun?.lv ?? 0);
  if (whRow) {
    pushAttr(adv, whRow.mainAttr, whRow.mainAttrPars);
    pushAttr(adv, whRow.seniorAttr, whRow.seniorAttrPars);
  }
  for (const tid of zlSkillTids()) {
    const lv = st?.skills?.[tid] ?? 1;
    const row = zlSkillRow(tid, lv);
    if (!row) continue;
    pushAttr(base, row.attr, row.attrVal);
    pushAttr(adv, row.attr1, row.attr1Val);
  }
  const toRows = (m: Map<string, number>) => Array.from(m.entries())
    .filter(([name, v]) => name.length > 0 && Number.isFinite(v) && v !== 0)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([attrName, attrNum]) => ({ attrName, attrNum: numStr(attrNum) }));
  // 两组都要给：缺 type 2 面板只剩基础行（客户端按 type 分桶渲染）
  return {
    attrs: [
      { type: 1, attrs: toRows(base) },
      { type: 2, attrs: toRows(adv) },
    ],
  };
}

/** ZhanHunSjList：34 行纪念（CardSjResp），id 用 shengZhuJiNian.id 字符串。 */
export function zlSjListPayload(p: PlayerRecord | null) {
  const st = zlStateOf(p);
  const list = zlJiNianRows().map((row) => {
    const done = st?.jiNian?.[row.id];
    const num = progressOfRow(p, row);
    const status = done?.status === 2 ? 2 : num >= row.count ? 1 : 0;
    return { id: row.id, num, status, verNum: 1 };
  });
  return { list };
}

/** 登录载荷 tag57 用的 CardSj（uuid 与 zlSjListPayload 的 id 同源）。 */
export function zlLoginCardsj(p: PlayerRecord | null) {
  return zlSjListPayload(p).list.map((r) => ({ uuid: r.id, status: r.status, num: r.num, verNum: r.verNum }));
}

/** ZhanHunSkillRes：17 行技能等级（strValue=tid 字符串，intValue=等级 1..5）。 */
export function zlSkillInfoPayload(p: PlayerRecord | null) {
  const st = zlStateOf(p);
  return {
    skillList: zlSkillTids().map((tid) => ({ intValue: st?.skills?.[tid] ?? 1, strValue: tid })),
  };
}

/** ZhanHunSkillPush：技能栏 3 槽（按 index 升序）。 */
export function zlSkillSlotsPayload(p: PlayerRecord | null) {
  const st = zlStateOf(p);
  const tids = zlSkillTids();
  const slots = st?.slots ?? [];
  return {
    zhSkillList: Array.from({ length: ZL_SKILL_SLOTS }, (_, i) => {
      const raw = slots[i];
      const tid = raw && tids.includes(String(raw)) ? String(raw) : (tids[i] ?? '');
      return { index: i, skillId: tid, skillLv: st?.skills?.[tid] ?? 1 };
    }),
  };
}

// ---- 货币与材料 ----

function canPayCurrency(p: PlayerRecord, pair: { id: string; n: number }): boolean {
  if (pair.id === '10002' || pair.id === '10001') return (p.money ?? 0) >= pair.n;
  return (p.gold ?? 0) >= pair.n;
}

function payCurrency(p: PlayerRecord, pair: { id: string; n: number }): boolean {
  if (!canPayCurrency(p, pair)) return false;
  if (pair.id === '10002' || pair.id === '10001') p.money -= pair.n;
  else { p.gold -= pair.n; addDiamondSpent(p, pair.n); }
  return true;
}

function parseCostItems(raw: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const part of String(raw ?? '').split(';')) {
    const seg = part.trim().split(',');
    if (seg.length < 2) continue;
    const tempId = seg[0].trim();
    const count = Number(seg[1]) || 0;
    if (tempId && count > 0) out.push({ tempId, count });
  }
  return out;
}

function hasItemsAll(p: PlayerRecord, items: Array<{ tempId: string; count: number }>): boolean {
  for (const req of items) {
    let have = 0;
    for (const it of p.items ?? []) if (it.tempId === req.tempId) have += Number(it.count ?? 0);
    if (have < req.count) return false;
  }
  return true;
}

function consumeItemsAll(p: PlayerRecord, items: Array<{ tempId: string; count: number }>): boolean {
  if (!hasItemsAll(p, items)) return false;
  for (const req of items) {
    let left = req.count;
    for (const it of p.items ?? []) {
      if (it.tempId !== req.tempId || left <= 0) continue;
      const take = Math.min(Number(it.count ?? 0), left);
      it.count -= take;
      left -= take;
    }
  }
  p.items = (p.items ?? []).filter((it) => Number(it.count ?? 0) > 0);
  return true;
}

function payCostAndItems(
  p: PlayerRecord,
  costCurrencyRaw: string,
  costItemRaw: string,
): { ok: true; consumed: Array<{ tempId: string; count: number }> } | { ok: false; reason: 'cost' | 'material' } {
  const cost = parseCostPair(costCurrencyRaw);
  const mats = parseCostItems(costItemRaw);
  if (cost && !canPayCurrency(p, cost)) return { ok: false, reason: 'cost' };
  if (mats.length && !hasItemsAll(p, mats)) return { ok: false, reason: 'material' };
  if (cost) payCurrency(p, cost);
  if (mats.length) consumeItemsAll(p, mats);
  return { ok: true, consumed: mats };
}

// ---- 1262 圣器升级 ----

export interface ZlResult { ok: boolean; reason: string; consumed?: Array<{ tempId: string; count: number }> }

export function zlWuHunUp(p: PlayerRecord | null): ZlResult & { it: number } {
  const st = zlStateOf(p);
  if (!p || !st) return { ok: false, reason: 'no-player', it: 0 };
  const cur = st.wuHun?.lv ?? 0;
  const row = zlWuHunRow(cur);
  if (!row) return { ok: false, reason: 'no-row', it: cur };
  if (cur >= zlWuHunMaxLv()) return { ok: false, reason: 'max', it: cur };
  if (p.lv <= row.playerLv) return { ok: false, reason: 'level', it: cur };
  const paid = payCostAndItems(p, row.costCurrency, row.costItem);
  if (!paid.ok) return { ok: false, reason: paid.reason, it: cur };
  st.wuHun = { lv: cur + 1, shenghuaLv: st.wuHun?.shenghuaLv ?? 0, state: st.wuHun?.state ?? 0 };
  return { ok: true, reason: 'ok', it: cur + 1, consumed: paid.consumed };
}

// ---- 1263 / 1264 战魂升级 / 升星 ----

export function zlHunUp(p: PlayerRecord | null, hunIdRaw: string): ZlResult & { lv: number; star: number } {
  const st = zlStateOf(p);
  const cur0 = { lv: 0, star: 0 };
  if (!p || !st) return { ok: false, reason: 'no-player', ...cur0 };
  const hunId = String(hunIdRaw ?? '');
  const ids = zlHunIds();
  const save = st.huns?.[hunId];
  if (!save || !ids.includes(hunId)) return { ok: false, reason: 'bad-id', ...cur0 };
  const cur = { lv: save.lv ?? 0, star: save.star ?? 0 };
  const row = zlHunLvRow(hunId, cur.lv);
  if (!row) return { ok: false, reason: 'no-row', ...cur };
  if (cur.lv >= zlHunMaxLv(hunId)) return { ok: false, reason: 'max', ...cur };
  if (p.lv <= row.playerLv) return { ok: false, reason: 'level', ...cur };
  const paid = payCostAndItems(p, row.costCurrency, row.costItem);
  if (!paid.ok) return { ok: false, reason: paid.reason, ...cur };
  st.huns![hunId] = { lv: cur.lv + 1, star: cur.star, state: save.state ?? 0 };
  return { ok: true, reason: 'ok', lv: cur.lv + 1, star: cur.star, consumed: paid.consumed };
}

export function zlHunStarUp(p: PlayerRecord | null, hunIdRaw: string): ZlResult & { lv: number; star: number } {
  const st = zlStateOf(p);
  const cur0 = { lv: 0, star: 0 };
  if (!p || !st) return { ok: false, reason: 'no-player', ...cur0 };
  const hunId = String(hunIdRaw ?? '');
  const ids = zlHunIds();
  const save = st.huns?.[hunId];
  if (!save || !ids.includes(hunId)) return { ok: false, reason: 'bad-id', ...cur0 };
  const cur = { lv: save.lv ?? 0, star: save.star ?? 0 };
  const row = zlHunStarRow(hunId, cur.star);
  if (!row) return { ok: false, reason: 'no-row', ...cur };
  if (cur.star >= ZL_MAX_STAR) return { ok: false, reason: 'max', ...cur };
  // 升星表没有 playerLv 列 → 沿用该系 AllType.playerLv（严格大于），与升级轴同一门槛。
  if (p.lv <= zlHunOpenLv(hunId)) return { ok: false, reason: 'level', ...cur };
  const paid = payCostAndItems(p, row.costCurrency, row.costItem);
  if (!paid.ok) return { ok: false, reason: paid.reason, ...cur };
  st.huns![hunId] = { lv: cur.lv, star: cur.star + 1, state: save.state ?? 0 };
  return { ok: true, reason: 'ok', lv: cur.lv, star: cur.star + 1, consumed: paid.consumed };
}

// ---- 1267 圣技升级 ----

export function zlSkillUp(p: PlayerRecord | null, tidRaw: string): ZlResult & { it: number } {
  const st = zlStateOf(p);
  if (!p || !st) return { ok: false, reason: 'no-player', it: 0 };
  const tid = String(tidRaw ?? '');
  if (!zlSkillTids().includes(tid)) return { ok: false, reason: 'bad-tid', it: 0 };
  const cur = st.skills?.[tid] ?? 1;
  if (cur >= ZL_MAX_SKILL_LV) return { ok: false, reason: 'max', it: cur };
  const row = zlSkillRow(tid, cur);
  if (!row) return { ok: false, reason: 'no-row', it: cur };
  const paid = payCostAndItems(p, '', row.costItem);
  if (!paid.ok) return { ok: false, reason: paid.reason, it: cur };
  st.skills![tid] = cur + 1;
  return { ok: true, reason: 'ok', it: cur + 1, consumed: paid.consumed };
}

// ---- 1268 圣技装配 ----

export function zlSkillWear(p: PlayerRecord | null, tidRaw: string, idxRaw: number): ZlResult {
  const st = zlStateOf(p);
  if (!p || !st) return { ok: false, reason: 'no-player' };
  const tid = String(tidRaw ?? '');
  const idx = Number(idxRaw);
  if (!Number.isFinite(idx) || idx < 0 || idx >= ZL_SKILL_SLOTS) return { ok: false, reason: 'bad-index' };
  if (!zlSkillTids().includes(tid)) return { ok: false, reason: 'bad-tid' };
  if (!Array.isArray(st.slots)) st.slots = [];
  while (st.slots.length < ZL_SKILL_SLOTS) st.slots.push(null);
  st.slots[idx] = tid;
  return { ok: true, reason: 'ok' };
}

// ---- 1271 纪念领取 ----

/** 按 (mainType, subType) 领取：同一桶内挑「已达成且未领」的最小 count 行。 */
export function zlClaim(p: PlayerRecord | null, mainType: number, subType: number): ZlResult & { rowId: string } {
  const st = zlStateOf(p);
  if (!p || !st) return { ok: false, reason: 'no-player', rowId: '' };
  const rows = zlJiNianRows()
    .filter((r) => r.mainType === mainType && r.subType === subType)
    .sort((a, b) => a.count - b.count);
  if (!rows.length) return { ok: false, reason: 'no-bucket', rowId: '' };
  for (const row of rows) {
    const num = progressOfRow(p, row);
    const claimed = st.jiNian?.[row.id]?.status === 2;
    if (claimed || num < row.count) continue;
    if (!st.jiNian) st.jiNian = {};
    st.jiNian[row.id] = { num, status: 2 };
    return { ok: true, reason: 'ok', rowId: row.id };
  }
  return { ok: false, reason: 'none-claimable', rowId: '' };
}

/** 1265 / 1271 的奖励段：绑钻直接入账，物品交给 index.ts 的 addItemToBag。 */
export function zlRewards(rowId: string): Array<{ id: string; n: number }> {
  const row = zlJiNianRows().find((r) => r.id === rowId);
  if (!row) return [];
  return parseRewards(row.rewards);
}

// ---- 1272 升华（协议级模拟：配置表 shengZhuShengHuaData 本地缺失）----

export function zlShengHua(p: PlayerRecord | null): ZlResult & { it: number } {
  const st = zlStateOf(p);
  if (!p || !st) return { ok: false, reason: 'no-player', it: 0 };
  const cur = st.wuHun?.shenghuaLv ?? 0;
  if (cur >= ZL_MAX_SHENGHUA) return { ok: false, reason: 'max', it: cur };
  if ((st.wuHun?.lv ?? 0) < 10) return { ok: false, reason: 'need-wuhun-lv', it: cur };
  if ((p.money ?? 0) < 5000) return { ok: false, reason: 'cost', it: cur };
  p.money -= 5000;
  st.wuHun = { lv: st.wuHun?.lv ?? 0, shenghuaLv: cur + 1, state: st.wuHun?.state ?? 0 };
  return { ok: true, reason: 'ok', it: cur + 1 };
}
