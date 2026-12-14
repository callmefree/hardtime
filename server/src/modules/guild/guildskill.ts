/**
 * 第 189 轮 Batch-B5：帮派四个 C2S 缺口号的纯逻辑（231 / 254 / 262 / 282 / 283）。
 *
 * 本模块只做「配置表读取 / 升级判定 / 花费解析 / 回包形状 / 一键取回筛选」，
 * 不 import index.ts、不碰 store 运行态、不写库：落库与推送由 index.ts 的 handler 执行
 * （与 gmisc.ts / b4misc.ts / tuoguanex.ts 同惯例）。表缺失时返回 null/空数组而不是抛错。
 *
 * 客户端契约（client-hot 逐条核对）：
 *  231 GuildCreateDlg.createGuild → C2S_231 IdMsg{str:名字}，code==0 后自己再发 C2S_233。
 *      建会门槛：FamilyConstData.createLv（等级）、createCost（非绑钻石）、rollFreeCount（字数上限）。
 *  254 GuildInviteListDlg → C2S_254 IntStrMsg{intValue:1 同意 / 0 拒绝, strValue:帮派 id}；
 *      两表 resp 都是 null → 只能 ack，客户端同意后自己关窗并 showDlg(GuildDlg)。
 *  262 GuildSkillsViewUI.onUpLvBtn → C2S_262 IdMsg{str:技能 id}；
 *      resp IntStrMsg{strValue:技能 id, intValue:新等级}，客户端按 strValue 命中行后改 listlv。
 *      花费来自 FamilySkillCfg「当前等级那一行」：costContribute（贡献）或 costItem（I0030097,N）。
 *      等级上限 = min(FamilySkillCfg.maxLv, FamilyData[帮派等级].skilllv)。
 *  282 GuildCangKuView 一键取回 → C2S_282 IntMsg{it:筛选下标}；
 *      筛选值来自 ConstantData.oneKeyGuildFliter = 20,40,60,80,100,120,140,-1（-1 = 不限）。
 *  283 GuildSkillUpGradeDlg.onUpJie → C2S_283 IdMsg{str:技能 id}；
 *      resp IntStrMsg{strValue:技能 id, intValue:新品阶}；门槛与花费来自
 *      GuildSkillUpGradeData[grade+1]：skillLv = 当前技能等级下限，cost = I0030097,100;10002,1000。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../data/config/', import.meta.url);

export interface GsTable {
  head: string[];
  data: string[][];
}

function readTable(name: string): GsTable | null {
  let txt: string;
  try {
    txt = readFileSync(new URL(name, CONFIG_DIR), 'utf8');
  } catch {
    return null;
  }
  const lines = txt.replace(/\r\n/g, '\n').split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const data: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    data.push(line.split(SEP).map((c) => c.trim()));
  }
  return { head, data };
}

function col(t: GsTable | null, name: string): number {
  if (!t) return -1;
  return t.head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
}

function num(v: string | undefined): number {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : 0;
}

let cacheSkill: GsTable | null | undefined;
let cacheGuildLv: GsTable | null | undefined;
let cacheGrade: GsTable | null | undefined;
let cacheEquips: GsTable | null | undefined;
let cacheConst: Map<string, string> | undefined;
let cacheFamilyConst: Map<string, string> | undefined;

function tblSkill(): GsTable | null { if (cacheSkill === undefined) cacheSkill = readTable('FamilySkillCfg.txt'); return cacheSkill; }
function tblGuildLv(): GsTable | null { if (cacheGuildLv === undefined) cacheGuildLv = readTable('FamilyData.txt'); return cacheGuildLv; }
function tblGrade(): GsTable | null { if (cacheGrade === undefined) cacheGrade = readTable('GuildSkillUpGradeData.txt'); return cacheGrade; }
function tblEquips(): GsTable | null { if (cacheEquips === undefined) cacheEquips = readTable('EquipsData.txt'); return cacheEquips; }

/** ConstantData 单列 key/value（只读一次）；表缺失返回空 Map。 */
export function gsConst(key: string): string {
  if (!cacheConst) {
    cacheConst = new Map();
    const t = readTable('ConstantData.txt');
    if (t) {
      const ki = col(t, 'key');
      const vi = col(t, 'value');
      if (ki >= 0 && vi >= 0) for (const r of t.data) cacheConst.set(String(r[ki] ?? ''), String(r[vi] ?? ''));
    }
  }
  return cacheConst.get(key) ?? '';
}

/**
 * FamilyConstData 单列 key/value（建会门槛 createLv / createCost / rollFreeCount 都在这张表里，
 * 不在 ConstantData —— 两者是不同的表，别混用）。
 */
export function gsFamilyConst(key: string): string {
  if (!cacheFamilyConst) {
    cacheFamilyConst = new Map();
    const t = readTable('FamilyConstData.txt');
    if (t) {
      const ki = col(t, 'key');
      const vi = col(t, 'value');
      if (ki >= 0 && vi >= 0) for (const r of t.data) cacheFamilyConst.set(String(r[ki] ?? ''), String(r[vi] ?? ''));
    }
  }
  return cacheFamilyConst.get(key) ?? '';
}

/** '10004,300;I0020001,50' / 'I0030097,100;10002,1000' -> [{tempId,count}]；空串返回 []。 */
export function gsParseCost(raw: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const seg of String(raw ?? '').split(';')) {
    const s = seg.trim();
    if (!s) continue;
    const [id, c] = s.split(',');
    const tempId = String(id ?? '').trim();
    const count = num(c);
    if (!tempId || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

/** FamilyData：帮派等级 -> 可用技能等级上限（skilllv）与仓库格数（points）。 */
export function gsGuildLvRow(lv: number): { lv: number; skilllv: number; points: number; maxCount: number } | null {
  const t = tblGuildLv();
  if (!t) return null;
  const li = col(t, 'lv');
  const si = col(t, 'skilllv');
  const pi = col(t, 'points');
  const mi = col(t, 'maxCount');
  const want = Math.max(1, Math.trunc(lv) || 1);
  for (const r of t.data) if (num(r[li]) === want) return { lv: want, skilllv: num(r[si]), points: num(r[pi]), maxCount: num(r[mi]) };
  return null;
}

/** FamilySkillCfg：某技能的配置（按等级升序）。id 不存在返回 []。 */
export function gsSkillRows(id: string): Array<{ id: string; lv: number; maxLv: number; needLv: number; contribute: number; item: string; name: string }> {
  const t = tblSkill();
  if (!t || !id) return [];
  const iId = col(t, 'id');
  const iLv = col(t, 'lv');
  const iMax = col(t, 'maxLv');
  const iNeed = col(t, 'needLv');
  const iCon = col(t, 'costContribute');
  const iItem = col(t, 'costItem');
  const iName = col(t, 'name');
  const rows: Array<{ id: string; lv: number; maxLv: number; needLv: number; contribute: number; item: string; name: string }> = [];
  for (const r of t.data) {
    if (String(r[iId] ?? '') !== id) continue;
    rows.push({
      id, lv: num(r[iLv]), maxLv: num(r[iMax]), needLv: num(r[iNeed]),
      contribute: num(r[iCon]), item: String(r[iItem] ?? ''), name: String(r[iName] ?? ''),
    });
  }
  rows.sort((a, b) => a.lv - b.lv);
  return rows;
}

/** 全部技能 id（FamilySkillCfg 里 lv==0 的那批，客户端 getFamilyAllSkill 也是这么筛的）。 */
export function gsSkillIds(): string[] {
  const t = tblSkill();
  if (!t) return [];
  const iId = col(t, 'id');
  const iLv = col(t, 'lv');
  const ids: string[] = [];
  for (const r of t.data) {
    const id = String(r[iId] ?? '');
    if (!id || num(r[iLv]) !== 0) continue;
    if (!ids.includes(id)) ids.push(id);
  }
  ids.sort((a, b) => Number(a) - Number(b));
  return ids;
}

/**
 * 262 的下一次升级计划。curLv = 当前等级（0 起），guildLv = 帮派等级。
 * 返回 null 表示已满级 / 技能不存在；否则给出 needLv（帮派等级门槛）与花费（贡献或道具）。
 */
export function gsSkillUpgradePlan(id: string, curLv: number, guildLv: number): {
  ok: boolean; nextLv: number; needLv: number; contribute: number; items: Array<{ tempId: string; count: number }>; maxLv: number; reason?: string;
} {
  const rows = gsSkillRows(id);
  if (!rows.length) return { ok: false, nextLv: curLv, needLv: 0, contribute: 0, items: [], maxLv: 0, reason: 'no-skill' };
  const cfgCap = rows[rows.length - 1]?.maxLv ?? 0;
  const gCap = gsGuildLvRow(guildLv)?.skilllv ?? 0;
  const maxLv = Math.min(cfgCap || gCap, gCap || cfgCap);
  const lv = Math.max(0, Math.trunc(curLv) || 0);
  if (maxLv > 0 && lv >= maxLv) return { ok: false, nextLv: lv, needLv: 0, contribute: 0, items: [], maxLv, reason: 'max-lv' };
  const row = rows.find((r) => r.lv === lv);
  if (!row) return { ok: false, nextLv: lv, needLv: 0, contribute: 0, items: [], maxLv, reason: 'no-row' };
  if (row.needLv > 0 && guildLv < row.needLv) return { ok: false, nextLv: lv + 1, needLv: row.needLv, contribute: row.contribute, items: gsParseCost(row.item), maxLv, reason: 'guild-lv' };
  return { ok: true, nextLv: lv + 1, needLv: row.needLv, contribute: row.contribute, items: gsParseCost(row.item), maxLv };
}

/** 262 回包：IntStrMsg{strValue:技能 id, intValue:新等级}。 */
export function gsSkillUpPayload(id: string, lv: number) {
  return { strValue: String(id ?? ''), intValue: Math.max(0, Math.trunc(lv) || 0) };
}

/** GuildSkillUpGradeData 里 grade+1 这一行（客户端 updateAttrSuit 也是 getData(grade+1)）。 */
export function gsGradeRow(grade: number): { grade: number; skillLv: number; cost: Array<{ tempId: string; count: number }>; skillVal: number } | null {
  const t = tblGrade();
  if (!t) return null;
  const gi = col(t, 'skillGrade');
  const li = col(t, 'skillLv');
  const ci = col(t, 'cost');
  const vi = col(t, 'skillVal');
  const want = Math.max(1, Math.trunc(grade) || 1);
  for (const r of t.data) {
    if (num(r[gi]) !== want) continue;
    return { grade: want, skillLv: num(r[li]), cost: gsParseCost(String(r[ci] ?? '')), skillVal: num(r[vi]) };
  }
  return null;
}

/** 283 的升阶计划：curGrade 当前品阶、skillLv 当前技能等级。 */
export function gsGradePlan(curGrade: number, skillLv: number): {
  ok: boolean; nextGrade: number; needSkillLv: number; items: Array<{ tempId: string; count: number }>; maxGrade: number; reason?: string;
} {
  const t = tblGrade();
  const maxGrade = t ? t.data.reduce((m, r) => Math.max(m, num(r[col(t, 'skillGrade')])), 0) : 0;
  const grade = Math.max(0, Math.trunc(curGrade) || 0);
  const next = grade + 1;
  if (maxGrade > 0 && next > maxGrade) return { ok: false, nextGrade: grade, needSkillLv: 0, items: [], maxGrade, reason: 'max-grade' };
  const row = gsGradeRow(next);
  if (!row) return { ok: false, nextGrade: grade, needSkillLv: 0, items: [], maxGrade, reason: 'no-row' };
  if (skillLv < row.skillLv) return { ok: false, nextGrade: next, needSkillLv: row.skillLv, items: row.cost, maxGrade, reason: 'skill-lv' };
  return { ok: true, nextGrade: next, needSkillLv: row.skillLv, items: row.cost, maxGrade };
}

/** 283 回包：IntStrMsg{strValue:技能 id, intValue:新品阶}。 */
export function gsGradePayload(id: string, grade: number) {
  return { strValue: String(id ?? ''), intValue: Math.max(0, Math.trunc(grade) || 0) };
}

/** ConstantData.oneKeyGuildFliter -> 数字数组（末位 -1 = 不限）。 */
export function gsOneKeyLevels(): number[] {
  const raw = gsConst('oneKeyGuildFliter') || '20,40,60,80,100,120,140,-1';
  return raw.split(',').map((s) => num(s)).filter((n, i, a) => Number.isFinite(n) && a.indexOf(n) === i);
}

/** 筛选下标 -> 等级阈值；-1 或越界返回 0（0 = 不限）。 */
export function gsOneKeyThresholdOf(index: number): number {
  const lv = gsOneKeyLevels();
  const i = Math.trunc(index) || 0;
  if (i < 0 || i >= lv.length) return 0;
  const v = lv[i];
  return v > 0 ? v : 0;
}

/** EquipsData：装备的 itemLv / needLv（客户端一键取回按 20/40… 分级）。 */
export function gsEquipLevel(tempId: string): number {
  const t = tblEquips();
  if (!t || !tempId) return 0;
  const ti = col(t, 'tempId');
  const il = col(t, 'itemLv');
  const nl = col(t, 'needLv');
  for (const r of t.data) {
    if (String(r[ti] ?? '') !== tempId) continue;
    const a = num(r[il]);
    const b = num(r[nl]);
    return a > 0 ? a : b;
  }
  return 0;
}

export interface GsStoreItem { uuid: string; tempId: string; count?: number; [k: string]: unknown }

/**
 * 282 一键取回：threshold<=0 表示不限，否则只取 itemLv<=threshold 的装备。
 * 返回 { pick, keep }，调用方按 uuid 把 pick 从帮派仓库搬到玩家背包。
 */
export function gsOneKeyPick(items: GsStoreItem[], threshold: number): { pick: GsStoreItem[]; keep: GsStoreItem[] } {
  const lim = Math.trunc(threshold) || 0;
  const pick: GsStoreItem[] = [];
  const keep: GsStoreItem[] = [];
  for (const it of items ?? []) {
    const lv = gsEquipLevel(String(it?.tempId ?? ''));
    if (lim <= 0 || (lv > 0 && lv <= lim)) pick.push(it);
    else if (lv > 0) keep.push(it);
    else keep.push(it);
  }
  return { pick, keep };
}

/** 帮派贡献（net_guild_gongxian = 20001）单属性帧。 */
export function gsContributionAttr(id: string, value: number) {
  return { id: String(id ?? ''), attrs: [{ key: 20001, value: String(Math.max(0, Math.trunc(value) || 0)) }] };
}

/** 建会门槛：等级（batch36 修正错位——客户端入口 so_family=14 级为权威，优先 SystemOpenData，回落 FamilyConstData.createLv）、非绑钻石、名字字数上限。 */
export function gsCreateGate(playerLv: number, gold: number): { ok: boolean; needLv: number; cost: number; maxChars: number; reason?: string } {
  const soLv = (() => { try { const t = readTable('SystemOpenData.txt'); if (!t) return 0; const ki = col(t, 'id'); const pi = col(t, 'openPars'); const row = t.data.find((r) => String(r[ki] ?? '') === 'so_family'); return row ? num(String(row[pi] ?? '').split(';')[0]) : 0; } catch { return 0; } })();
  const needLv = soLv || num(gsFamilyConst('createLv')) || 1;
  const cost = num(gsFamilyConst('createCost')) || 0;
  const maxChars = num(gsFamilyConst('rollFreeCount')) || 8;
  const lv = num(playerLv);
  const g = num(gold);
  if (lv < needLv) return { ok: false, needLv, cost, maxChars, reason: 'lv' };
  if (g < cost) return { ok: false, needLv, cost, maxChars, reason: 'gold' };
  return { ok: true, needLv, cost, maxChars };
}

/** 建会名字校验：非空、去空白后长度 <= maxChars。 */
export function gsNameCheck(raw: string, maxChars: number): { ok: boolean; name: string; reason?: string } {
  const name = String(raw ?? '').trim();
  if (!name) return { ok: false, name, reason: 'empty' };
  const limit = Math.max(1, Math.trunc(maxChars) || 8);
  if ([...name].length > limit) return { ok: false, name, reason: 'too-long' };
  return { ok: true, name };
}

/** 254 判定：intValue 1 同意 / 0 拒绝（客户端只有这两个动作）。 */
export function gsInviteAnswer(intValue: unknown): 'accept' | 'reject' | null {
  const v = Number(intValue ?? -1);
  if (v === 1) return 'accept';
  if (v === 0) return 'reject';
  return null;
}

/** 262/283 的技能 id 必须是 FamilySkillCfg 里真实存在的（客户端 listLvId 就是从表里取的）。 */
export function gsSkillKnown(id: string): boolean {
  return gsSkillIds().includes(String(id ?? ''));
}

/** 表规模自检（探针 unit 段用）。 */
export function gsTableSizes() {
  return {
    skillIds: gsSkillIds().length,
    skillRows: gsSkillIds().reduce((s, id) => s + gsSkillRows(id).length, 0),
    guildLvRows: tblGuildLv()?.data.length ?? 0,
    gradeRows: tblGrade()?.data.length ?? 0,
    oneKeyLevels: gsOneKeyLevels(),
    createCost: num(gsFamilyConst('createCost')),
    createLv: num(gsFamilyConst('createLv')),
  };
}
