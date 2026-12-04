// 第 161 轮：主界面初始化握手族（HOT-only —— 旧表 proto/msgmap.json 里 338/1051/1052/1053/1054/1145/1428/1833 全部缺失）
//   C2S_338  IntMsg{it:mapVerNumType} -> S2C_338  IntMsg{it:0|1}  副本清扫红点（1 = 当日还有未清扫副本）
//   C2S_1051 bodyless                 -> S2C_1051 RobotAccepttask{robotTask: Accepttask[]}  功能预告列表
//   C2S_1052 IdMsg{str:id}            -> S2C_1052 IdMsg{str:id}    领取某条预告奖励（成功后推 S2C_1053 status=3）
//   C2S_1053 bodyless                 -> S2C_1053 Accepttask       单条预告状态（RedPointManager.deal1053）
//   C2S_1054 IntStrMsg{intValue:数量,strValue:装备id} -> 装备合成（本轮不建模，见 docs 诚实边界）
//   C2S_1145 bodyless                 -> S2C_1145 BattlefrontStateInfo（复用 battlefront.ts 的 bfStatePayload）
//   C2S_1428 bodyless                 -> S2C_1428 IntStrMsg{intValue:阶段, strValue:结束绝对秒}  跨服矿场图标
//   C2S_1833 bodyless                 -> S2C_1833 Int3Msg{it1,it2,it3}  世界 Boss 红点
// 数据：SystemOpenData.txt 里 isForetell=1 共 24 行（是功能预告面板可渲染行），每行 foretellReward 形如 "10004,20"。
// 客户端硬约束（client-hot/GongnengPreDlg.ts renderItem）：
//   1) 每行 id 必须是真实 SystemOpenData 主键（renderItem 与 RedPointManager.deal1051 都直接 getData(...).verNum/.foretellSort，无判空）；
//   2) 该行必须 isForetell（否则 renderItem 直接 return，白渲染）、且 foretellReward 非空（renderItem 读 foretellReward[0][0]/[0][1] 无判空）；
//   3) status 语义 1 = 未达成（置灰）、2 = 可领（红点 + 可点）、3 = 已领（显「前往」）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';
import { motaStateOf } from '../guild/mota.ts';
import { wbSaveOf, wbConstInt } from '../combat/worldboss.ts';

const SEP = String.fromCharCode(96);
const cfgPath = (name: string) => new URL('../../../../data/config/' + name, import.meta.url).pathname;

interface SysTable {
  cols: string[];
  rows: string[][];
}

let _sys: SysTable | null = null;

function sysTable(): SysTable {
  if (_sys) return _sys;
  const lines = readFileSync(cfgPath('SystemOpenData.txt'), 'utf8').split(/\r?\n/);
  const cols = String(lines[0] ?? '').split(SEP);
  const rows = lines
    .slice(2)
    .map((l) => l.split(SEP))
    .filter((f) => String(f[0] ?? '') !== '');
  _sys = { cols, rows };
  return _sys;
}

function colOf(t: SysTable, row: string[], name: string): string {
  const i = t.cols.indexOf(name);
  if (i < 0) return '';
  return String(row[i] ?? '');
}

/** 取一行 SystemOpenData（找不到返回 null） */
export function mhSysRow(id: string): string[] | null {
  if (!id) return null;
  const t = sysTable();
  return t.rows.find((r) => String(r[0] ?? '') === id) ?? null;
}

/** 系统开放等级：condPars 优先，其次第 5 列（与 chenshan.ts csOpenLv 同口径） */
export function mhSysOpenLv(id: string, fallback = 1): number {
  const t = sysTable();
  const row = mhSysRow(id);
  if (!row) return fallback;
  const v = Number(colOf(t, row, 'condPars')) || Number(row[4] ?? '') || 0;
  return v > 0 ? v : fallback;
}

function sysOpenById(id: string, lv: number): boolean {
  return lv >= mhSysOpenLv(id, 1);
}

export interface MhPreRow {
  id: string;
  status: number;
  list: Array<{ it1: number; it2: number }>;
}

interface PreDef {
  id: string;
  name: string;
  sort: number;
  openLv: number;
  /** 原样保留 foretellReward 字符串，如 "10004,20" 或 "I0030001,50;10004,10" */
  reward: string;
  cmd: string;
}

let _preDefs: PreDef[] | null = null;

/** isForetell=1 的预告定义，按 foretellSort 升序（客户端 sortById 也会再排一次） */
export function mhPreDefs(): PreDef[] {
  if (_preDefs) return _preDefs;
  const t = sysTable();
  const defs: PreDef[] = [];
  for (const row of t.rows) {
    if (colOf(t, row, 'isForetell') !== '1') continue;
    const id = String(row[0] ?? '');
    if (!id) continue;
    defs.push({
      id,
      name: colOf(t, row, 'name'),
      sort: Number(colOf(t, row, 'foretellSort')) || 9999,
      openLv: mhSysOpenLv(id, 1),
      reward: colOf(t, row, 'foretellReward'),
      cmd: colOf(t, row, 'cmd'),
    });
  }
  defs.sort((a, b) => (a.sort === b.sort ? (a.id < b.id ? -1 : 1) : a.sort - b.sort));
  _preDefs = defs;
  return defs;
}

function claimedMap(p: PlayerRecord | null | undefined): Record<string, number> {
  if (!p) return {};
  if (!p.mainui) p.mainui = {};
  if (!p.mainui.pre) p.mainui.pre = {};
  return p.mainui.pre;
}

/** 单条预告状态：3 已领 / 2 可领（等级达标且未领）/ 1 未达成 */
export function mhPreStatus(p: PlayerRecord | null | undefined, def: PreDef): number {
  if (!p) return 1;
  const claimed = claimedMap(p);
  if (Number(claimed[def.id] ?? 0) > 0) return 3;
  return (p.lv ?? 0) >= def.openLv ? 2 : 1;
}

/** 预告行：status 与 list 都至少 1 行，避免 defaults:false 下的 undefined */
export function mhPreRow(p: PlayerRecord | null | undefined, def: PreDef): MhPreRow {
  return { id: def.id, status: mhPreStatus(p, def), list: [{ it1: 1, it2: Math.max(1, Number(p?.lv ?? 1)) }] };
}

/** 1051 载荷：RobotAccepttask{robotTask}，恒 >= 1 行（面板 renderItem 需要真实 SystemOpenData 行） */
export function mhPrePayload(p: PlayerRecord | null | undefined): { robotTask: MhPreRow[] } {
  const rows = mhPreDefs().map((d) => mhPreRow(p, d));
  if (rows.length === 0) rows.push({ id: 'so_family', status: 1, list: [{ it1: 1, it2: 1 }] });
  return { robotTask: rows };
}

/** 1053 载荷：单条 Accepttask（找不到 id 时退回第一条，保证面板不空转） */
export function mhPreOnePayload(p: PlayerRecord | null | undefined, idRaw: string): MhPreRow | null {
  const id = String(idRaw ?? '').trim();
  const defs = mhPreDefs();
  const def = defs.find((d) => d.id === id) ?? null;
  if (!def) return null;
  return mhPreRow(p, def);
}

export interface MhClaimResult {
  ok: boolean;
  reason?: string;
  id?: string;
  status?: number;
  rewards?: Array<{ tempId: string; count: number }>;
}

/** 解析 "10004,20" / "I0030001,50;10004,10" 形式的奖励串 */
export function mhParseReward(reward: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const chunk of String(reward ?? '').split(';')) {
    const parts = chunk.split(',');
    const tempId = String(parts[0] ?? '').trim();
    const count = Number(String(parts[1] ?? '').trim());
    if (!tempId || !Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

/**
 * 1052 领取：只改台账（status 3）并回传奖励明细，实际入包/入货币由 index.ts handler 用现成
 * addItemToBag / pushAttrs 落地；未达成或已领一律 ok:false（客户端回调只判 code）。
 */
export function mhClaimPre(p: PlayerRecord, idRaw: string): MhClaimResult {
  const id = String(idRaw ?? '').trim();
  const def = mhPreDefs().find((d) => d.id === id) ?? null;
  if (!def) return { ok: false, reason: 'unknown-id' };
  const status = mhPreStatus(p, def);
  if (status === 3) return { ok: false, reason: 'claimed', id, status };
  if (status === 1) return { ok: false, reason: 'locked', id, status };
  const claimed = claimedMap(p);
  claimed[def.id] = 3;
  return { ok: true, id, status: 3, rewards: mhParseReward(def.reward) };
}

function dayKey(now = Date.now()): string {
  const d = new Date(now);
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
}

/** 338 载荷：副本清扫红点（1 = 达到副本开放等级且当日还没有清扫记录） */
export function mhCleanPayload(p: PlayerRecord | null | undefined, now = Date.now()): { it: number } {
  if (!p) return { it: 0 };
  if (!sysOpenById('so_fuben', p.lv ?? 0)) return { it: 0 };
  if (!p.mainui) p.mainui = {};
  return { it: p.mainui.cleanDay === dayKey(now) ? 0 : 1 };
}

/** 338 清扫落账（客户端在副本内清扫后再次登录/重新请求时应把红点关掉） */
export function mhMarkClean(p: PlayerRecord | null | undefined, now = Date.now()): void {
  if (!p) return;
  if (!p.mainui) p.mainui = {};
  p.mainui.cleanDay = dayKey(now);
}

/** 1428 载荷：跨服矿场图标（intValue 0 隐藏 / 1 备战 / 2 战斗中；strValue 结束绝对秒） */
export function mhMotaPayload(p: PlayerRecord | null | undefined): { intValue: number; strValue: string } {
  const st = motaStateOf(p ?? null);
  if (!st) return { intValue: 0, strValue: '' };
  const phase = Number(st.phase ?? 0);
  if (phase <= 0) return { intValue: 0, strValue: '' };
  const stage = phase >= 2 ? 2 : 1;
  const endSec = Math.max(0, Math.floor(Number(st.phaseEndsAt ?? 0) / 1000));
  return { intValue: stage, strValue: String(endSec) };
}

export interface MhWbRed {
  it1: number;
  it2: number;
  it3: number;
}

/** 1833 载荷：世界 Boss 红点（it1 首次开放 / it2 可挑战 / it3 奖励可领） */
export function mhWordBossPayload(p: PlayerRecord | null | undefined): MhWbRed {
  if (!p) return { it1: 0, it2: 0, it3: 0 };
  if (!sysOpenById('so_worldboss', p.lv ?? 0)) return { it1: 0, it2: 0, it3: 0 };
  const s = wbSaveOf(p);
  const tries = Number(s.tries ?? 0);
  const maxTries = Math.max(1, wbConstInt('numberOfChallenges', 3));
  const cleared = Object.keys(s.clear ?? {}).length;
  const claimed = (s.claimed ?? []).length;
  return {
    // it1 = 当天一次都没挑战（首次开放红点，wbSaveOf 跨日会把 tries 重置为上限）；
    // it2 = 今天还有次数（可挑战）；it3 = 有通关未领奖（奖励红）
    it1: tries >= maxTries && cleared === 0 ? 1 : 0,
    it2: tries > 0 ? 1 : 0,
    it3: cleared > claimed ? 1 : 0,
  };
}

/** 世界 Boss 每日次数上限（供探针断言与 1833 口径复用） */
export function mhWbMaxTries(): number {
  return Math.max(1, wbConstInt('numberOfChallenges', 3));
}
