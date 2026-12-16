// 第 182 轮：技能方案（SkillOrderData 中 typeValue=2 的 Custom 行）切换 / 改名 / 登录载荷。
// 客户端 SkillPresetView 的页签下标 = getSkillOrderByTypeValue(Custom) 的行序号（只按 typeValue 排序，
// 因此就是表内出现顺序）；C2S_196 的 it1=1 传页签序号、it1=0 传 SkillOrderData.id。
// C2S_198 是 sendMsgCallBack，回包 IntStrMsg.strValue 即最终方案名。
import { readFileSync } from 'node:fs';
import { talentDefaultIndex, talentListOf, talentNormalize, talentRows } from './talent.ts';

const SEP = String.fromCharCode(96);
const TABLE = 'SkillOrderData.txt';

export interface SpRow {
  id: string;
  vocation: number;
  order: number;
  typeValue: number;
  txt: string;
  skillIds: string[];
  skillGift: number;
  giftIds: string[];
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
let allRowsCache: SpRow[] | null = null;

/** 全量 SkillOrderData 行（typeValue=1 Recommend + typeValue=2 Custom）。 */
export function spAllRows(): SpRow[] {
  if (allRowsCache) return allRowsCache;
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
    const typeValue = Number(c[3] ?? 0);
    if (typeValue !== 1 && typeValue !== 2) continue;
    out.push({
      id: String(c[0] ?? ''),
      vocation: Number(c[1] ?? 0),
      order: Number(c[2] ?? 0),
      typeValue,
      txt: String(c[4] ?? ''),
      skillGift: Number(c[5] ?? 0),
      skillIds: String(c[6] ?? '').split(',').map((x) => x.trim()).filter((x) => x.length > 0),
      giftIds: String(c[7] ?? '').split(',').map((x) => x.trim()).filter((x) => x.length > 0),
      unclock: Number(c[8] ?? 0),
      isDefault: Number(c[9] ?? 0),
    });
  }
  allRowsCache = out;
  return out;
}

export function spAnyRowById(idRaw: string): SpRow | null {
  const id = String(idRaw ?? '').trim();
  if (!id) return null;
  return spAllRows().find((r) => r.id === id) ?? null;
}

/** Custom 行（typeValue=2）：页签顺序沿用表内出现顺序。 */
export function spRows(): SpRow[] {
  if (rowsCache) return rowsCache;
  rowsCache = spAllRows().filter((r) => r.typeValue === 2);
  return rowsCache;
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

/** 推荐方案快捷栏：按 SkillOrderData.skillIds 顺序（客户端 QuickSkillMaxNumber=14）。 */
export function spRecommendQuick(row: SpRow | null): SpQuick[] {
  if (!row) return [];
  return row.skillIds.slice(0, 14).map((skillId, i) => ({
    index: i,
    skillId,
    auto: String(skillId) === '10000' ? 0 : 1,
  }));
}

/** 推荐方案天赋：SkillOrderData.giftIds 是 VocationTalentData.realId（含等级行），按 id 取最大 lv。 */
export function spRecommendTalents(row: SpRow | null, vocation?: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!row) return out;
  const byReal = new Map(talentRows().map((r) => [String(r.realId), r]));
  for (const rid of row.giftIds) {
    const t = byReal.get(String(rid));
    if (!t) continue;
    if (vocation !== undefined && Number(vocation) > 0 && t.profession !== Number(vocation)) continue;
    const id = String(t.id);
    out[id] = Math.max(out[id] ?? 0, Number(t.lv) || 0);
  }
  return out;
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

export interface SpSelectPlayer {
  skillPreset?: SpState;
  skills?: { id: string }[];
  skillQuick?: { index?: number; skillId?: string; auto?: number }[];
  talents?: Record<string, number>;
  talentIndex?: number;
  vocation?: number;
  lv?: number;
}

export function spQuickOfState(p: SpSelectPlayer | null): SpQuick[] {
  const bar = Array.isArray(p?.skillQuick) ? p!.skillQuick! : [];
  return bar
    .map((s, i) => ({
      index: Number(s?.index ?? i),
      skillId: String(s?.skillId ?? ''),
      auto: String(s?.skillId ?? '') === '10000' ? 0 : 1,
    }))
    .filter((s) => s.skillId.length > 0)
    .sort((a, b) => a.index - b.index)
    .slice(0, 14);
}

export function spSelect(p: SpSelectPlayer | null, it1Raw: unknown, it2Raw: unknown): SpResult {
  if (!p) return { ok: false, reason: 'no-player' };
  const st = spStateOf(p);
  const it1 = Number(it1Raw ?? 0);
  let idx = -1;
  let recommend: SpRow | null = null;
  if (it1 === 1) idx = Number(it2Raw ?? -1);
  else if (it1 === 0) {
    const any = spAnyRowById(String(it2Raw ?? ''));
    if (!any) return { ok: false, reason: 'no-preset' };
    if (any.typeValue === 1) recommend = any;
    else idx = spIndexByOrderId(any.id);
  } else return { ok: false, reason: 'bad-mode' };
  if (recommend) {
    const r = recommend;
    const voc = Number(p.vocation ?? 0);
    if (r.vocation !== 0 && voc > 0 && r.vocation !== voc) return { ok: false, reason: 'vocation-mismatch' };
    const quick = spRecommendQuick(r);
    const presetTalents = spRecommendTalents(r, voc || r.vocation);
    p.skillQuick = quick.map((s) => ({ ...s }));
    // batch56：推荐方案 giftIds 是完整成型 build（如防护骑士 15/16 = 52 点），只覆盖**本方案档位**，
    // 保留其它档位已投资；随后按可用总点数裁剪（低等级不会顶成负余量）。
    const asc = r.skillGift > 0 ? r.skillGift : talentDefaultIndex(p as any);
    const rootAsc = new Map<string, number>();
    for (const t of talentRows()) if (t.lv === 1) rootAsc.set(String(t.id), t.ascription);
    const merged: Record<string, number> = {};
    for (const [id, lv] of Object.entries(p.talents ?? {})) {
      const a = rootAsc.get(String(id));
      if (a === undefined || a !== asc) merged[id] = lv;
    }
    for (const [id, lv] of Object.entries(presetTalents)) merged[id] = lv;
    p.talents = merged;
    if (r.skillGift > 0) p.talentIndex = r.skillGift;
    talentNormalize(p as any); // 回包/存档都以裁剪后的天赋为准
    const tIdx = r.skillGift > 0 ? r.skillGift : talentDefaultIndex(p as any);
    return {
      ok: true,
      body: {
        talentList: [{ currIndex: tIdx, talents: talentListOf(p as any) }],
        skillQuick: quick,
        index: st.idx,
        currSkillIndex: tIdx,
        indexName: r.txt,
        equipUse: 0,
      },
    };
  }
  const row = spRowByIndex(idx);
  if (!row) return { ok: false, reason: 'no-preset' };
  st.idx = idx;
  const body = spUseRow(st, idx, spLearned(p));
  const actual = spQuickOfState(p);
  if (actual.length > 0) body.skillQuick = actual;
  const tIdx = talentDefaultIndex(p as any);
  body.currSkillIndex = tIdx;
  body.talentList = [{ currIndex: tIdx, talents: talentListOf(p as any) }];
  return { ok: true, body };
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
export function spTalentSet(p: SpSelectPlayer | null): unknown[] {
  const st = spStateOf(p);
  const rows = spRows();
  const fb = spLearned(p);
  const idx = spRowByIndex(st.idx) ? st.idx : 0;
  const inner = rows.map((row, i) => {
    const base = spUseRow(st, i, fb);
    if (i !== idx || !p) return base;
    const actual = spQuickOfState(p);
    if (actual.length > 0) base.skillQuick = actual;
    const tIdx = talentDefaultIndex(p as any);
    base.currSkillIndex = tIdx;
    base.talentList = [{ currIndex: tIdx, talents: talentListOf(p as any) }];
    return base;
  });
  return [{ index: idx, skillTalent: inner }];
}
