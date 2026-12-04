// 第 182 轮：技能方案（SkillOrderData 中 typeValue=2 的 Custom 行）切换 / 改名 / 登录载荷。
// 客户端 SkillPresetView 的页签下标 = getSkillOrderByTypeValue(Custom) 的行序号（只按 typeValue 排序，
// 因此就是表内出现顺序）；C2S_196 的 it1=1 传页签序号、it1=0 传 SkillOrderData.id。
// C2S_198 是 sendMsgCallBack，回包 IntStrMsg.strValue 即最终方案名。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const TABLE = 'SkillOrderData.txt';

export interface SpRow {
  id: string;
  vocation: number;
  order: number;
  typeValue: number;
  txt: string;
  skillIds: string[];
  unclock: number;
  isDefault: number;
}

export interface SpState {
  idx: number;
  names: Record<string, string>;
}

export interface SpQuick {
  index: number;
  skillId: string;
  auto: number;
}

export interface SpTalent {
  currIndex: number;
  talents: unknown[];
}

export interface SpUseRow {
  talentList: SpTalent[];
  skillQuick: SpQuick[];
  index: number;
  currSkillIndex: number;
  indexName: string;
  equipUse: number;
}

let rowsCache: SpRow[] | null = null;

export function spRows(): SpRow[] {
  if (rowsCache) return rowsCache;
  let raw = '';
  try {
    raw = readFileSync(new URL('../../../data/config/' + TABLE, import.meta.url), 'utf8');
  } catch {
    raw = '';
  }
  const out: SpRow[] = [];
  const lines = raw.split(/\r?\n/);
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const c = line.split(SEP);
    if (c.length < 10) continue;
    if (Number(c[3]) !== 2) continue; // 2 = SkillOrderType.Custom
    out.push({
      id: String(c[0] ?? ''),
      vocation: Number(c[1] ?? 0),
      order: Number(c[2] ?? 0),
      typeValue: Number(c[3] ?? 0),
      txt: String(c[4] ?? ''),
      skillIds: String(c[6] ?? '').split(',').map((x) => x.trim()).filter((x) => x.length > 0),
      unclock: Number(c[8] ?? 0),
      isDefault: Number(c[9] ?? 0),
    });
  }
  rowsCache = out;
  return out;
}

export function spCount(): number {
  return spRows().length;
}

export function spRowByIndex(idx: number): SpRow | null {
  const rows = spRows();
  if (!Number.isInteger(idx) || idx < 0 || idx >= rows.length) return null;
  return rows[idx];
}

export function spIndexByOrderId(idRaw: string): number {
  const id = String(idRaw ?? '').trim();
  if (!id) return -1;
  const rows = spRows();
  for (let i = 0; i < rows.length; i++) if (rows[i].id === id) return i;
  return -1;
}

export function spStateOf(p: { skillPreset?: SpState } | null | undefined): SpState {
  if (!p) return { idx: 0, names: {} };
  const cur = p.skillPreset;
  if (cur && typeof cur.idx === 'number' && cur.names && typeof cur.names === 'object') return cur;
  const st: SpState = { idx: 0, names: {} };
  if (p) p.skillPreset = st;
  return st;
}

export function spNameOf(st: SpState, idx: number): string {
  const row = spRowByIndex(idx);
  const own = st.names[String(idx)];
  if (own) return own;
  return row ? row.txt : '';
}

/** 快捷栏：SkillOrderData 的 Custom 行 skillIds 全为空（配置里留给玩家自己排），
 *  而协议没有「保存快捷栏」的 C2S，服务端拿不到玩家排布 —— 因此按已学技能兜底，
 *  auto 一律 0（与 S2C_193 里 type:0 的口径一致，客户端 skillOrderUseResp 会写回 skillInfo.type）。 */
export function spSkillQuick(row: SpRow | null, fallback: string[] = []): SpQuick[] {
  const ids = row && row.skillIds.length > 0 ? row.skillIds : fallback;
  const quick = ids.slice(0, 8).map((skillId, i) => ({ index: i, skillId, auto: 0 }));
  // 空 repeated 在 protobufjs defaults:false 下会被省略成 undefined，
  // 客户端 skillOrderUseResp 会把它直接交给 initSkillQuickData，因此至少给 1 行。
  return quick.length > 0 ? quick : [{ index: 0, skillId: '', auto: 0 }];
}

export function spUseRow(st: SpState, idx: number, fallback: string[] = []): SpUseRow {
  const row = spRowByIndex(idx);
  return {
    talentList: [{ currIndex: -1, talents: [] }],
    skillQuick: spSkillQuick(row, fallback),
    index: idx,
    currSkillIndex: 0,
    indexName: spNameOf(st, idx),
    equipUse: 0,
  };
}

/** 已学技能 id 列表（快捷栏兜底用） */
export function spLearned(p: { skills?: { id: string }[] } | null | undefined): string[] {
  if (!p || !Array.isArray(p.skills)) return [];
  return p.skills.map((s) => String(s?.id ?? '')).filter((x) => x.length > 0);
}

export interface SpResult {
  ok: boolean;
  body?: SpUseRow;
  reason?: string;
}

export function spSelect(p: { skillPreset?: SpState; skills?: { id: string }[] } | null, it1Raw: unknown, it2Raw: unknown): SpResult {
  if (!p) return { ok: false, reason: 'no-player' };
  const st = spStateOf(p);
  const it1 = Number(it1Raw ?? 0);
  let idx = -1;
  if (it1 === 1) idx = Number(it2Raw ?? -1);
  else if (it1 === 0) idx = spIndexByOrderId(String(it2Raw ?? ''));
  else return { ok: false, reason: 'bad-mode' };
  if (!spRowByIndex(idx)) return { ok: false, reason: 'no-preset' };
  st.idx = idx;
  return { ok: true, body: spUseRow(st, idx, spLearned(p)) };
}

export interface SpRenameResult {
  ok: boolean;
  idx: number;
  name: string;
  reason?: string;
}

export function spSanitizeName(raw: unknown): string {
  const s = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return s.length > 12 ? s.slice(0, 12) : s;
}

export function spRename(p: { skillPreset?: SpState } | null, idxRaw: unknown, nameRaw: unknown): SpRenameResult {
  const idx = Number(idxRaw ?? -1);
  if (!p) return { ok: false, idx, name: '', reason: 'no-player' };
  if (!spRowByIndex(idx)) return { ok: false, idx, name: '', reason: 'no-preset' };
  const name = spSanitizeName(nameRaw);
  if (!name) return { ok: false, idx, name: '', reason: 'empty-name' };
  const st = spStateOf(p);
  st.names[String(idx)] = name;
  return { ok: true, idx, name };
}

// 登录载荷：LoginPlayerExtendRes.skillTalentSet[0].index = 当前方案，skillTalent[i] = 第 i 个方案的
// talentList / skillQuick / indexName；客户端 updateSkillPreset 用它们填 skillPresetPlan。
export function spTalentSet(p: { skillPreset?: SpState; skills?: { id: string }[] } | null): unknown[] {
  const st = spStateOf(p);
  const rows = spRows();
  const fb = spLearned(p);
  const inner = rows.map((row, i) => spUseRow(st, i, fb));
  const idx = spRowByIndex(st.idx) ? st.idx : 0;
  return [{ index: idx, skillTalent: inner }];
}
