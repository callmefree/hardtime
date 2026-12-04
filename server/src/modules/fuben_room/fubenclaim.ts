/**
 * 第 189 轮 Batch-B2：副本「BOSS 首杀奖励（324）/ 亲交（325）/ 一键亲交（339）」纯逻辑。
 *
 * 设计约定（接线方必须知道）：
 *  - 本模块只做「状态 + 配表 → 结果行」的纯运算：不 import index.ts，不碰网络、不写盘、不发包。
 *    唯一的副作用是首次读取 server/data/config/*.txt 并在进程内缓存（可被 fcPrimeTable/fcClearTables 重置）。
 *  - 324 / 325 / 339 在 OLD 与 HOT 两套 msgmap 里 resp 都是 null，服务端只能回 ack（code=0）；
 *    真正的收益账本由本模块给出，接线方负责发物品 + world.save()。
 *  - 状态是一个可 JSON 序列化的对象（建议挂在玩家记录上，或 world 级账本）：
 *      { claimed?:  { [playerId|bossId]: true },                 // 324 首杀已领
 *        qingjiao?: { [playerId|mapId]:  { count: number, done: boolean } } }  // 325/339 亲交已领
 *    键里已经带了 playerId，因此同一份 state 既可以放在单个玩家记录上（playerId 冗余但无害），
 *    也可以做全局账本；两种存法都能用。
 *  - 所有 claim 函数都不改入参 state：返回新对象，接线方写回（p.fubenClaim = r.state; world.save()）。
 *  - 配表缺失 / 空表时全部函数不抛异常，只返回空结果 + ok:false reason，便于离线单测。
 *
 * 亲交语义（与 326 / 337 的客户端消费对齐）：
 *  - 每次成功的亲交把该图 count+1 且 done=true；重复亲交同一张图返回 { ok:false, reason:'claimed' }。
 *  - 每张图本次「出哪个 BOSS、掉哪些物品」是确定性的：按该图 firstDrops 非空的 BOSS 列表做
 *    (count-1) % 列表长度 取模。这样 337 的 resultList 不需要额外状态就能从 count 复原，
 *    claim（发物品）与 list（展示）永远一致。
 *  - 326 行 {mapId,isFree,isSatisfy,count}：count=已亲交次数，isFree=首次免费(count===0)，isSatisfy=还能再亲交(done?0:1)。
 *  - 337 行 {mapId,resultList:[{bossId,items}]}：只列 count>0 的图，且 mapId 必须在 FubenConfig 里
 *    （客户端 FubenQingJiaoItem 会拿 mapId 查 FubenConfig，查不到直接崩）。无数据时返回一行
 *    {mapId:'', resultList:[]}：客户端遇到空 mapId 会跳过配表查询，且列表非空才会触发 onScollEnd 启用按钮。
 */
import { readFileSync } from 'node:fs';

const SEP = '`';
const CONFIG_DIR = new URL('../../../data/config/', import.meta.url);
const BOSS_TABLE = 'FubenBossConfig.txt';
const MAP_TABLE = 'MapConfig.txt';
const FUBEN_TABLE = 'FubenConfig.txt';

export interface FcDrop { tempId: string; count: number }

export interface FcBossRow { id: string; mapId: string; firstDrops: string; items: FcDrop[] }

export interface FcFirstClearState { claimed?: Record<string, true> }
export interface FcQingJiaoRecord { count: number; done: boolean }
export interface FcQingJiaoState { qingjiao?: Record<string, FcQingJiaoRecord> }
export type FcState = FcFirstClearState & FcQingJiaoState;

export interface FcQingJiaoListRow { mapId: string; isFree: number; isSatisfy: number; count: number; done: boolean }

export interface FcBossResult { bossId: string; items: FcDrop[] }
export interface FcQingJiaoResultRow { mapId: string; resultList: FcBossResult[] }

export interface FcFirstClearResult {
  ok: boolean;
  reason?: 'claimed' | 'unknown_boss' | 'no_player';
  playerId: string;
  bossId: string;
  mapId: string;
  rows: FcDrop[];
  state: FcState;
}

export interface FcQingJiaoClaimResult {
  ok: boolean;
  reason?: 'claimed' | 'unknown_map' | 'no_player';
  playerId: string;
  mapId: string;
  bossId: string;
  rows: FcDrop[];
  record: FcQingJiaoRecord;
  state: FcState;
}

export interface FcQingJiaoClaimAllResult {
  ok: boolean;
  reason?: 'nothing' | 'no_player';
  playerId: string;
  rows: FcQingJiaoResultRow[];
  state: FcState;
}

/* ------------------------------------------------------------------ 配表读取 */

const tableCache = new Map<string, string[][] | null>();
let bossRowsCache: FcBossRow[] | null = null;
let bossIndexCache: Map<string, FcBossRow> | null = null;
let mapIdCache: Set<string> | null = null;
let fubenIdCache: Set<string> | null = null;

function resetCache(): void {
  bossRowsCache = null;
  bossIndexCache = null;
  mapIdCache = null;
  fubenIdCache = null;
}

function parseTable(raw: string): string[][] {
  const out: string[][] = [];
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    // 0 = 列名，1 = 类型，数据从 2 开始
    if (i < 2) continue;
    const line = lines[i];
    if (!line || !line.trim()) continue;
    out.push(line.split(SEP));
  }
  return out;
}

/** 测试钩子：注入某张表的原始文本；raw=null 表示模拟「表文件缺失 / 空表」。 */
export function fcPrimeTable(name: string, raw: string | null): void {
  tableCache.set(name, raw === null ? null : parseTable(raw));
  resetCache();
}

/** 测试钩子：清空所有配表缓存，恢复真实读盘。 */
export function fcClearTables(): void {
  tableCache.clear();
  resetCache();
}

function readTable(name: string): string[][] {
  if (tableCache.has(name)) return tableCache.get(name) ?? [];
  let rows: string[][] = [];
  try {
    rows = parseTable(readFileSync(new URL(name, CONFIG_DIR), 'utf8'));
  } catch {
    rows = [];
  }
  tableCache.set(name, rows);
  return rows;
}

/* ------------------------------------------------------------------ 首杀配表 */

/** firstDrops 文本 → 物品行；跳过空项与 count<=0 的项，兼容全角分号/逗号与多余空白。 */
export function fcParseFirstDrops(raw: unknown): FcDrop[] {
  const text = String(raw ?? '').replace(/[；│丨]/g, ';').replace(/[，]/g, ',').trim();
  if (!text) return [];
  const out: FcDrop[] = [];
  for (const chunk of text.split(';')) {
    const cell = chunk.trim();
    if (!cell) continue;
    const parts = cell.split(/[,:|\s]+/).filter((x) => x.length > 0);
    if (parts.length < 2) continue;
    const tempId = parts[0].trim();
    const count = Math.floor(Number(parts[1]));
    if (!tempId) continue;
    if (!Number.isFinite(count) || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

/** FubenBossConfig 全表（556 行）：{id, mapId, firstDrops 原文, items 解析结果}。 */
export function fcFirstClearRows(): FcBossRow[] {
  if (bossRowsCache) return bossRowsCache;
  const rows: FcBossRow[] = [];
  for (const cells of readTable(BOSS_TABLE)) {
    const id = String(cells[0] ?? '').trim();
    if (!id) continue;
    const firstDrops = String(cells[6] ?? '').trim();
    rows.push({ id, mapId: String(cells[2] ?? '').trim(), firstDrops, items: fcParseFirstDrops(firstDrops) });
  }
  bossRowsCache = rows;
  return rows;
}

function bossIndex(): Map<string, FcBossRow> {
  if (bossIndexCache) return bossIndexCache;
  const index = new Map<string, FcBossRow>();
  for (const row of fcFirstClearRows()) if (!index.has(row.id)) index.set(row.id, row);
  bossIndexCache = index;
  return index;
}

function mapIdSet(): Set<string> {
  if (mapIdCache) return mapIdCache;
  const ids = new Set<string>();
  for (const cells of readTable(MAP_TABLE)) {
    const id = String(cells[0] ?? '').trim();
    if (id) ids.add(id);
  }
  mapIdCache = ids;
  return ids;
}

function fubenIdSet(): Set<string> {
  if (fubenIdCache) return fubenIdCache;
  const ids = new Set<string>();
  for (const cells of readTable(FUBEN_TABLE)) {
    const id = String(cells[0] ?? '').trim();
    if (id) ids.add(id);
  }
  fubenIdCache = ids;
  return ids;
}

/** MapConfig 的 id 全集（亲交 mapId 合法性来源）。 */
export function fcMapIds(): string[] {
  return [...mapIdSet()];
}

export function fcIsLegalMap(mapId: unknown): boolean {
  const id = String(mapId ?? '').trim();
  return id.length > 0 && mapIdSet().has(id);
}

export function fcIsLegalBoss(bossId: unknown): boolean {
  const id = String(bossId ?? '').trim();
  return id.length > 0 && bossIndex().has(id);
}

/** 某张图里 firstDrops 非空的 BOSS（亲交出奖池）。 */
export function fcBossDropsOf(mapId: string): FcBossRow[] {
  const id = String(mapId ?? '').trim();
  if (!id) return [];
  return fcFirstClearRows().filter((row) => row.mapId === id && row.items.length > 0);
}

function fcPickBoss(mapId: string, count: number): FcBossRow | undefined {
  const list = fcBossDropsOf(mapId);
  if (!list.length) return undefined;
  const n = Math.max(1, Math.floor(count) || 1);
  const i = ((n - 1) % list.length + list.length) % list.length;
  return list[i];
}

/* ------------------------------------------------------------------ 状态键 */

export function fcFirstClearKey(playerId: string, bossId: string): string {
  return `${String(playerId ?? '').trim()}|${String(bossId ?? '').trim()}`;
}

export function fcQingJiaoKey(playerId: string, mapId: string): string {
  return `${String(playerId ?? '').trim()}|${String(mapId ?? '').trim()}`;
}

function stateOf(state: FcState | null | undefined): FcState {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return {};
  return state;
}

function trimToInt(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/* ------------------------------------------------------------------ 324 首杀 */

/** 324：领 BOSS 首杀奖励。合法 bossId = FubenBossConfig 的 id 列；同一 (playerId,bossId) 只能领一次。 */
export function fcClaimFirstClear(state: FcState | null | undefined, playerId: string, bossId: string): FcFirstClearResult {
  const base = stateOf(state);
  const pid = String(playerId ?? '').trim();
  const bid = String(bossId ?? '').trim();
  const empty: FcFirstClearResult = { ok: false, playerId: pid, bossId: bid, mapId: '', rows: [], state: base };
  if (!pid) return { ...empty, reason: 'no_player' };
  const boss = bid ? bossIndex().get(bid) : undefined;
  if (!boss) return { ...empty, reason: 'unknown_boss' };
  const claimed = base.claimed ?? {};
  const key = fcFirstClearKey(pid, bid);
  const hit = { ...empty, mapId: boss.mapId };
  if (claimed[key]) return { ...hit, reason: 'claimed' };
  const rows = boss.items.map((item) => ({ ...item }));
  const next: FcState = { ...base, claimed: { ...claimed, [key]: true as const } };
  return { ok: true, playerId: pid, bossId: bid, mapId: boss.mapId, rows, state: next };
}

/** 某个玩家已经领过的首杀 BOSS id 列表（调试 / 面板用）。 */
export function fcClaimedFirstClears(state: FcState | null | undefined, playerId: string): string[] {
  const pid = String(playerId ?? '').trim();
  if (!pid) return [];
  const prefix = `${pid}|`;
  return Object.keys(stateOf(state).claimed ?? {}).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length));
}

/* ------------------------------------------------------------------ 325 / 339 亲交 */

/** 325：单图亲交。合法 mapId = MapConfig 的 id 列；同一 (playerId,mapId) 重复亲交返回 claimed。 */
export function fcQingJiaoClaim(state: FcState | null | undefined, playerId: string, mapId: string): FcQingJiaoClaimResult {
  const base = stateOf(state);
  const pid = String(playerId ?? '').trim();
  const mid = String(mapId ?? '').trim();
  const recs = base.qingjiao ?? {};
  const key = fcQingJiaoKey(pid, mid);
  const prev = recs[key];
  const record: FcQingJiaoRecord = prodRecord(prev);
  const empty: FcQingJiaoClaimResult = { ok: false, playerId: pid, mapId: mid, bossId: '', rows: [], record, state: base };
  if (!pid) return { ...empty, reason: 'no_player' };
  if (!mid || !mapIdSet().has(mid)) return { ...empty, reason: 'unknown_map' };
  if (prev && prev.done) return { ...empty, reason: 'claimed' };
  const count = trimToInt(prev?.count) + 1;
  const boss = fcPickBoss(mid, count);
  const nextRecord: FcQingJiaoRecord = { count, done: true };
  const next: FcState = { ...base, qingjiao: { ...recs, [key]: nextRecord } };
  return {
    ok: true,
    playerId: pid,
    mapId: mid,
    bossId: boss ? boss.id : '',
    rows: boss ? boss.items.map((item) => ({ ...item })) : [],
    record: { ...nextRecord },
    state: next,
  };
}

function prodRecord(prev: FcQingJiaoRecord | undefined): FcQingJiaoRecord {
  if (!prev) return { count: 0, done: false };
  return { count: trimToInt(prev.count), done: !!prev.done };
}

function normMaps(maps: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  if (!Array.isArray(maps)) return out;
  for (const raw of maps) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (mapIdSet().has(id)) out.push(id);
  }
  return out;
}

/** 339：一键亲交。对 maps 里所有还没 done 的图逐张走 325 语义；返回 337 形状的结果行。 */
export function fcQingJiaoClaimAll(state: FcState | null | undefined, playerId: string, maps: string[]): FcQingJiaoClaimAllResult {
  const pid = String(playerId ?? '').trim();
  if (!pid) return { ok: false, reason: 'no_player', playerId: pid, rows: [], state: stateOf(state) };
  let cur = stateOf(state);
  const rows: FcQingJiaoResultRow[] = [];
  for (const mapId of normMaps(maps)) {
    const r = fcQingJiaoClaim(cur, pid, mapId);
    if (!r.ok) continue;
    cur = r.state;
    rows.push({ mapId, resultList: r.bossId ? [{ bossId: r.bossId, items: r.rows }] : [] });
  }
  if (!rows.length) return { ok: false, reason: 'nothing', playerId: pid, rows, state: cur };
  return { ok: true, playerId: pid, rows, state: cur };
}

/** 326 回包行：{mapId,isFree,isSatisfy,count}（额外带 done 便于服务端判断）。空列表也给 1 行占位。 */
export function fcQingJiaoList(state: FcState | null | undefined, playerId: string, maps: string[]): FcQingJiaoListRow[] {
  const base = stateOf(state);
  const pid = String(playerId ?? '').trim();
  const recs = base.qingjiao ?? {};
  const rows: FcQingJiaoListRow[] = normMaps(maps).map((mapId) => {
    const rec = recs[fcQingJiaoKey(pid, mapId)];
    const count = trimToInt(rec?.count);
    const done = !!rec?.done;
    return { mapId, isFree: count === 0 ? 1 : 0, isSatisfy: done ? 0 : 1, count, done };
  });
  if (!rows.length) rows.push({ mapId: '', isFree: 0, isSatisfy: 0, count: 0, done: false });
  return rows;
}

/** 337 回包行：{mapId,resultList:[{bossId,items}]}。只列已亲交且 FubenConfig 里存在的图，无数据给 1 行占位。 */
export function fcYiJianQingJiaoList(state: FcState | null | undefined, playerId: string, maps: string[]): FcQingJiaoResultRow[] {
  const base = stateOf(state);
  const pid = String(playerId ?? '').trim();
  const recs = base.qingjiao ?? {};
  const fubenIds = fubenIdSet();
  const rows: FcQingJiaoResultRow[] = [];
  for (const mapId of normMaps(maps)) {
    const rec = recs[fcQingJiaoKey(pid, mapId)];
    const count = trimToInt(rec?.count);
    if (!rec || count <= 0) continue;
    if (!fubenIds.has(mapId)) continue;
    const boss = fcPickBoss(mapId, count);
    rows.push({ mapId, resultList: boss && boss.items.length ? [{ bossId: boss.id, items: boss.items.map((item) => ({ ...item })) }] : [] });
  }
  if (!rows.length) rows.push({ mapId: '', resultList: [] });
  return rows;
}

/** 337 的完整回包体 {state,qinjiaoResult}：state=0 表示有数据/已完成，客户端按它显示标题。 */
export function fcYiJianQingJiaoPayload(state: FcState | null | undefined, playerId: string, maps: string[]): { state: number; qinjiaoResult: FcQingJiaoResultRow[] } {
  const rows = fcYiJianQingJiaoList(state, playerId, maps);
  return { state: 0, qinjiaoResult: rows };
}
