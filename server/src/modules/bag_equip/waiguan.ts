/** 第 129 轮：外观 WaiGuan 族（C2S_521 解锁 / 523 穿戴 / 525 升级 / 526 卸下，S2C_524 状态推送）。
 *
 * 客户端契约（client-hot 单行压缩包，按符号名检索）：
 *   WaiGuanManager.initWaiGuans(t) 是**整表替换**，登录扩展 waiGuans 必须把 0..5 六个 type 全部下发，
 *     否则 S2C_524 只会替换已存在的桶（waiGuanChange 按 type 遍历 this.waiGuans），3/4/5 面板永远空。
 *   getUseingCfgByType(type) 只认 status==3；返回 null 时 ChatManager 与 MTClueDialogueDlg 会直接取 .id
 *     （全库仅这两处未判空，且都取头像 type=0）——所以每个角色必须常穿一件头像，526 也不允许卸头像。
 *   getShowCfgByType(type) = 配置行 与 已下发条目 的交集（先按下发条目建 Map，再遍历配置行），
 *     所以面板能看到多少行由下发条目决定；本实现按 type 全量下发（未拥有的 status=0 Locked），
 *     这样面板可浏览全部条目，SkinView.onDataChanged 里对 curSkinData.status 的无守卫读取也不会崩。
 *   Skin 桶客户端不过滤 NoUsing，且 checkUseSkin() 会把唯一 status==3 的皮肤写进 net_pifuId 并换资源，
 *     因此同一 type 只允许一个 status==3；皮肤初始 lv=0（PiFuAdvenData 的 lv 从 0 起，maxStar 是上限）。
 *   TouXiangView.isMaxLv：cfg.maxLv==0 直接算满级；否则用 cfg.id+"_"+lv 查 *UplvData，查不到也算满级
 *     ——能不能升级完全由升级表行决定，本模块 wgUpgradeCost 与它同口径（皮肤走 PiFuAdvenData 的 (id, lv) 行）。
 *
 * 属性：mainAttr/mainAttrPars 只被客户端用于面板文案（SkinView.updateAttribItem / MaxLvDlg.freshUI），
 *   本轮不把外观加成接进战斗属性管道（诚实边界，docs 同步标注）。
 *
 * job/race：配置里 0 视为通配；非 0 时按角色职业/种族限制解锁与穿戴。官方是否允许跨种族解锁没有证据，
 *   本轮按配置列的字面含义限制，拒绝原因回 job-mismatch / race-mismatch。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

export const WG_TOUXIANG = 0;
export const WG_CHENGHAO = 1;
export const WG_SKIN = 2;
export const WG_TOUXIANGKUANG = 3;
export const WG_CHATQIPAO = 4;
export const WG_SKILLEFFECT = 5;
export const WG_TYPES = [0, 1, 2, 3, 4, 5];

/** WaiGuanStatus：0 Locked / 1 Unlocked / 2 Active（本轮不用）/ 3 Using / 4 NoUsing（本轮不发） */
const ST_LOCKED = 0;
const ST_UNLOCKED = 1;
const ST_USING = 3;

export interface WgCost {
  tempId: string;
  count: number;
}

export interface WgRow {
  id: string;
  name: string;
  /** WaiGuanType 枚举（0 头像 / 1 称号 / 2 皮肤 / 3 头像框 / 4 气泡 / 5 技能特效），注意不是配置里的 waiGuanType 列 */
  type: number;
  cost: WgCost | null;
  sort: number;
  /** 头像/称号/头像框/气泡是 maxLv，皮肤是 maxStar；0 表示不可升级 */
  maxLv: number;
  job: number;
  race: number;
  /** 配置里的 wgDefault=1（初始拥有） */
  def: boolean;
  ignore: string;
  hideTitle: boolean;
  /** PiFuData 的 type 列：0=默认皮肤（客户端按 job/race 严格匹配才显示），1=冒险皮肤 */
  defaultSkin: boolean;
}

export interface WgItemState {
  type: number;
  status: number;
  lv: number;
  time?: number;
}

export interface WgState {
  seeded?: boolean;
  items: Record<string, WgItemState>;
  using: Record<string, string>;
}

export interface WgPlan {
  ok: boolean;
  reason: string;
  cost: WgCost | null;
}

interface TableSpec {
  table: string;
  id: number;
  name: number;
  item: number;
  sort: number;
  maxLv: number;
  job: number;
  race: number;
  def: number;
  ignore: number;
  hideTitle: number;
  skinType: number;
}

/** 六张主表的列序（列名见各文件第一行表头，索引从 0 起） */
const SPECS: Record<string, TableSpec> = {
  '0': { table: 'TouXiangData.txt', id: 0, name: 1, item: 3, sort: 9, maxLv: 14, job: 11, race: 12, def: 10, ignore: 16, hideTitle: -1, skinType: -1 },
  '1': { table: 'ChengHaoData.txt', id: 0, name: 1, item: 3, sort: 9, maxLv: 14, job: 11, race: 12, def: 10, ignore: -1, hideTitle: 15, skinType: -1 },
  '2': { table: 'PiFuData.txt', id: 0, name: 1, item: 3, sort: 11, maxLv: 10, job: 12, race: 13, def: -1, ignore: 17, hideTitle: -1, skinType: 6 },
  '3': { table: 'TouXiangKuangData.txt', id: 0, name: 1, item: 3, sort: 8, maxLv: 13, job: 10, race: 11, def: 9, ignore: -1, hideTitle: -1, skinType: -1 },
  '4': { table: 'ChatQiPaoData.txt', id: 0, name: 1, item: 3, sort: 8, maxLv: 13, job: 10, race: 11, def: 9, ignore: -1, hideTitle: -1, skinType: -1 },
  '5': { table: 'SkillEffectData.txt', id: 0, name: 1, item: 5, sort: 24, maxLv: -1, job: 25, race: -1, def: -1, ignore: -1, hideTitle: -1, skinType: -1 },
};

/** 四张升级表（trueId/id/name/lv/bassAttr/bassAttrPars/ConsMate），皮肤走 PiFuAdvenData */
const UPLV_TABLES: Record<string, string> = {
  '0': 'TouXiangUplvData.txt',
  '1': 'ChengHaoUplvData.txt',
  '3': 'TouXiangKuangUplvData.txt',
  '4': 'ChatQiPaoUplvData.txt',
};

const tableCache = new Map<string, string[][]>();

function readTable(name: string): string[][] {
  const hit = tableCache.get(name);
  if (hit) return hit;
  const text = readFileSync(new URL('../../../data/config/' + name, import.meta.url).pathname, 'utf8');
  const lines = text.split('\n').filter((l) => l.trim());
  const rows = lines.slice(2).map((l) => l.split('\u0060'));
  tableCache.set(name, rows);
  return rows;
}

function col(r: string[], i: number): string {
  return i >= 0 ? String(r[i] ?? '') : '';
}

function num(r: string[], i: number, dflt = 0): number {
  const v = Number(col(r, i));
  return Number.isFinite(v) ? v : dflt;
}

/** 消耗串形如 "I0070001,1" 或 "I0070001,2;I0080001,1"；"-1" / 空串表示没有消耗 */
export function wgParseCost(raw: string): WgCost | null {
  const s = String(raw ?? '').trim();
  if (!s || s === '-1') return null;
  const first = s.split(';').filter(Boolean)[0];
  if (!first) return null;
  const parts = first.split(',');
  const tempId = String(parts[0] ?? '').trim();
  const count = Number(parts[1] ?? 0);
  if (!tempId || !(count > 0)) return null;
  return { tempId, count };
}

export function wgRows(type: number): WgRow[] {
  const spec = SPECS[String(type)];
  if (!spec) return [];
  return readTable(spec.table).map((r) => ({
    id: col(r, spec.id),
    name: col(r, spec.name),
    type,
    cost: wgParseCost(col(r, spec.item)),
    sort: num(r, spec.sort),
    maxLv: spec.maxLv >= 0 ? num(r, spec.maxLv) : 0,
    job: num(r, spec.job, -1),
    race: spec.race >= 0 ? num(r, spec.race, -1) : 0,
    def: spec.def >= 0 && col(r, spec.def) === '1',
    ignore: col(r, spec.ignore),
    hideTitle: spec.hideTitle >= 0 && col(r, spec.hideTitle) === '1',
    defaultSkin: spec.skinType >= 0 && col(r, spec.skinType) === '0',
  })).filter((r) => r.id.length > 0);
}

export function wgRow(type: number, id: string): WgRow | null {
  const want = String(id ?? '');
  if (!want) return null;
  return wgRows(type).find((r) => r.id === want) ?? null;
}

function uplvRow(type: number, key: string): WgCost | null {
  const table = UPLV_TABLES[String(type)];
  if (!table) return null;
  for (const r of readTable(table)) {
    if (String(r[0] ?? '') !== key) continue;
    return wgParseCost(col(r, 6));
  }
  return null;
}

/** 皮肤升星行：PiFuAdvenData 按 (id, lv) 取，列 9 是 ConsMate */
function skinAdvenCost(id: string, lv: number): WgCost | null {
  for (const r of readTable('PiFuAdvenData.txt')) {
    if (String(r[1] ?? '') !== id) continue;
    if (num(r, 3) !== lv) continue;
    return wgParseCost(col(r, 9));
  }
  return null;
}

/** 与客户端 isMaxLv 同口径：maxLv<=0 / lv>=maxLv / 查不到升级行 都算满级（返回 null） */
export function wgUpgradeCost(type: number, id: string, lv: number): WgCost | null {
  const row = wgRow(type, id);
  if (!row || row.maxLv <= 0) return null;
  if (lv >= row.maxLv) return null;
  return type === WG_SKIN ? skinAdvenCost(row.id, lv) : uplvRow(type, row.id + '_' + lv);
}

export function wgUpgradeMax(type: number, id: string): number {
  const row = wgRow(type, id);
  return row ? row.maxLv : 0;
}

export function wgStateOf(p: PlayerRecord): WgState {
  if (!p.waiGuan) p.waiGuan = {};
  const w = p.waiGuan;
  if (!w.items) w.items = {};
  if (!w.using) w.using = {};
  return w as WgState;
}

function jobOk(row: WgRow, p: PlayerRecord): boolean {
  return row.job <= 0 || row.job === p.vocation;
}

function raceOk(row: WgRow, p: PlayerRecord): boolean {
  return row.race <= 0 || row.race === p.race;
}

/** 首次访问时按配置写初始拥有：非皮肤看 wgDefault + job/race 通配，皮肤看 type=0 且 job/race 严格匹配 */
export function wgEnsure(p: PlayerRecord): WgState {
  const st = wgStateOf(p);
  if (st.seeded) return st;
  st.seeded = true;
  for (const type of WG_TYPES) {
    for (const row of wgRows(type)) {
      const own = type === WG_SKIN
        ? row.defaultSkin && row.job === p.vocation && row.race === p.race && row.ignore !== '1'
        : row.def && jobOk(row, p) && raceOk(row, p);
      if (!own) continue;
      st.items[row.id] = { type, status: ST_UNLOCKED, lv: type === WG_SKIN ? 0 : 1, time: 0 };
    }
    if (!st.using[String(type)]) {
      const owned = wgRows(type).filter((r) => !!st.items[r.id]).sort((a, b) => a.sort - b.sort);
      if (owned.length) {
        st.items[owned[0].id].status = ST_USING;
        st.using[String(type)] = owned[0].id;
      }
    }
  }
  // 头像必须常穿：没有任何默认头像匹配时，退让到第一条「无消耗」头像（客户端两处未判空会崩）
  if (!st.using[String(WG_TOUXIANG)]) {
    const free = wgRows(WG_TOUXIANG).filter((r) => !r.cost).sort((a, b) => a.sort - b.sort)[0];
    if (free) {
      st.items[free.id] = { type: WG_TOUXIANG, status: ST_USING, lv: 1, time: 0 };
      st.using[String(WG_TOUXIANG)] = free.id;
    }
  }
  return st;
}

/** S2C_524 WaiGuans：该 type 的**完整**列表（客户端整桶替换），未拥有的发 status=0 以便面板可浏览 */
export function wgPayload(p: PlayerRecord, type: number) {
  const st = wgEnsure(p);
  const usingId = st.using[String(type)] ?? '';
  const waiGuan = wgRows(type).map((row) => {
    const it = st.items[row.id];
    const owned = !!it;
    const lv = owned ? it.lv : type === WG_SKIN ? 0 : 1;
    const status = owned ? (usingId === row.id ? ST_USING : ST_UNLOCKED) : ST_LOCKED;
    return { id: row.id, time: owned ? (it.time ?? 0) : 0, status, lv };
  });
  return { type, waiGuan };
}

/** 登录扩展 waiGuans：六个桶缺一不可 */
export function wgAllPayloads(p: PlayerRecord) {
  return WG_TYPES.map((type) => wgPayload(p, type));
}

export function wgUsingId(p: PlayerRecord, type: number): string {
  const st = wgEnsure(p);
  return st.using[String(type)] ?? '';
}

export function wgOwnedCount(p: PlayerRecord, type: number): number {
  const st = wgEnsure(p);
  return wgRows(type).filter((r) => !!st.items[r.id]).length;
}

export function wgUnlockPlan(p: PlayerRecord, type: number, id: string): WgPlan {
  const row = wgRow(type, id);
  if (!row) return { ok: false, reason: 'unknown-waiguan', cost: null };
  const st = wgEnsure(p);
  if (st.items[row.id]) return { ok: false, reason: 'already-owned', cost: null };
  if (!row.cost) return { ok: false, reason: 'not-unlockable', cost: null };
  if (!jobOk(row, p)) return { ok: false, reason: 'job-mismatch', cost: null };
  if (!raceOk(row, p)) return { ok: false, reason: 'race-mismatch', cost: null };
  return { ok: true, reason: '', cost: row.cost };
}

export function wgUnlockApply(p: PlayerRecord, type: number, id: string): void {
  const st = wgStateOf(p);
  st.items[id] = { type, status: ST_UNLOCKED, lv: type === WG_SKIN ? 0 : 1, time: 0 };
}

export function wgWear(p: PlayerRecord, type: number, id: string): WgPlan {
  const row = wgRow(type, id);
  if (!row) return { ok: false, reason: 'unknown-waiguan', cost: null };
  const st = wgEnsure(p);
  const it = st.items[row.id];
  if (!it) return { ok: false, reason: 'not-owned', cost: null };
  if (!jobOk(row, p)) return { ok: false, reason: 'job-mismatch', cost: null };
  if (!raceOk(row, p)) return { ok: false, reason: 'race-mismatch', cost: null };
  const key = String(type);
  if (st.using[key] === row.id) return { ok: false, reason: 'already-using', cost: null };
  const prev = st.using[key];
  if (prev && st.items[prev]) st.items[prev].status = ST_UNLOCKED;
  it.status = ST_USING;
  st.using[key] = row.id;
  return { ok: true, reason: '', cost: null };
}

export function wgUpgradePlan(p: PlayerRecord, type: number, id: string): WgPlan {
  const st = wgEnsure(p);
  const it = st.items[id];
  if (!it) return { ok: false, reason: 'not-owned', cost: null };
  const cost = wgUpgradeCost(type, id, it.lv);
  if (!cost) return { ok: false, reason: 'max-lv', cost: null };
  return { ok: true, reason: '', cost };
}

export function wgUpgradeApply(p: PlayerRecord, type: number, id: string): void {
  const st = wgStateOf(p);
  const it = st.items[id];
  if (it) it.lv += 1;
}

/** 526 卸下：只接受 IdMsg.str；头像（type=0）拒绝，否则 ChatManager 会拿到 null */
export function wgUnequip(p: PlayerRecord, id: string): WgPlan {
  const st = wgEnsure(p);
  const it = st.items[id];
  if (!it) return { ok: false, reason: 'not-owned', cost: null };
  if (it.status !== ST_USING) return { ok: false, reason: 'not-using', cost: null };
  if (it.type === WG_TOUXIANG) return { ok: false, reason: 'avatar-required', cost: null };
  it.status = ST_UNLOCKED;
  for (const type of WG_TYPES) if (st.using[String(type)] === id) delete st.using[String(type)];
  return { ok: true, reason: '', cost: null };
}

/** 给日志/探针用的摘要 */
export function wgSummary(p: PlayerRecord) {
  const st = wgEnsure(p);
  return WG_TYPES.map((type) => ({ type, using: st.using[String(type)] ?? '', owned: wgOwnedCount(p, type), rows: wgRows(type).length }));
}
