/**
 * 第 156 轮：神器 ShenQi 族 2071 / 2072 / 2077 / 2078 / 2079 / 2085 / 2086。
 *
 * 纯 HOT：2071..2086 在旧表 proto/msgmap.json 连 req 都没有，handler 一律先判 isHot()。
 * 客户端契约（client-hot/ShenQiManager.ts）：
 *  - 2071 → ShenQiInfoList.info 必须是数组；每行 id 必须与 ShenqiTypeData 主键一致（getTypeFromRealId）。
 *  - 2072 IntStrMsg{intValue:op,strValue:id}：op 1 激活 / 2 升级 / 3 突破。
 *  - 2077 IdMsg{str:天赋体系 type} → IdMsg{str}，2078 Str2Msg{strValue:type,strValue2:talentId} → 回显。
 *  - 2079 → DaoLingQiList.list 必须是数组，每行带 uuid（客户端 .map(t=>t.uuid)）。
 *  - 2085/2086 Str2Msg{strValue:皮肤 type,strValue2:皮肤 id} → ShenQiPiFuList{id,pifuInfo[]}，
 *    其中 id 必须能在 _shenqiInfos 里 find 到（用 type 映射），pifuInfo 必须有 enable 行。
 *
 * 本地配置：shengZhuSQUpLv.txt（主表 sq_001 的 lv0..100）、shengZhuAllType.txt（hl_001..008），
 * PiFuData.txt（PFID0001..）、shengZhuSkillData.txt（天赋 tid）、TalentOpenData.txt（天赋开放等级）。
 * 真机客户端的 ShenqiTypeData 主键是形如 hl_001 + 三位序号的「realId」，这里用 AllType.id 补零到 7 位
 * （hl_001001），与客户端 getRealId(type, lv) = type + padStart(lv,3) 的形态一致；若真机表不同，
 * 服务端按 id 前缀 hl_ 做宽松匹配，保证 getShenQiInfo(id) 与 onSetDefaultPiFu 不崩。
 */
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CFG = new URL('../data/config/', import.meta.url);

export interface SqPlayer {
  lv: number;
  money?: number;
  gold?: number;
  shenqi?: Record<string, SqState>;
  shenqiCore?: Record<string, number>;
  shenqiTalent?: Record<string, number>;
  shenqiPifu?: Record<string, string>;
}
export interface SqState {
  status: number; // 0 未激活 / 1 已激活
  level: number;
  starLv: number;
  gongMingLv: number;
  gongMingVal: number;
  enable: number;
  skin: string;
}

function loadTable(name: string): Record<string, string>[] {
  const lines = readFileSync(new URL(name + '.txt', CFG), 'utf8').split(NL);
  const cols = lines[0].split(SEP).map((x) => x.trim());
  const out: Record<string, string>[] = [];
  for (let i = 2; i < lines.length; i++) {
    const f = lines[i].replace(String.fromCharCode(13), '').split(SEP);
    if (!f[0] || !f[0].trim()) continue;
    const row: Record<string, string> = {};
    cols.forEach((c, j) => { row[c] = (f[j] ?? '').trim(); });
    out.push(row);
  }
  return out;
}

let _types: string[] | null = null;
let _pifus: Record<string, string>[] | null = null;
let _upRows: Record<string, string>[] | null = null;
let _talents: Record<string, string>[] | null = null;
function types(): string[] {
  if (!_types) _types = loadTable('shengZhuAllType').map((r) => r.id).filter(Boolean);
  return _types;
}
function pifus(): Record<string, string>[] {
  if (!_pifus) _pifus = loadTable('PiFuData');
  return _pifus;
}
function upRows(): Record<string, string>[] {
  if (!_upRows) _upRows = loadTable('shengZhuSQUpLv');
  return _upRows;
}
function talents(): Record<string, string>[] {
  if (!_talents) _talents = loadTable('shengZhuSkillData');
  return _talents;
}

/** 服务端使用的 realId：type + 三位 lv（客户端 getRealId 同形态）。 */
export function sqRealId(type: string, lv = 1): string {
  return type + String(lv).padStart(3, '0');
}
/** 客户端可能发 hl_001 / hl_001001 / 数字 type 序号，统一归属到 hl_001 类型。 */
export function sqBaseType(idRaw: unknown): string {
  const id = String(idRaw ?? '');
  const direct = types().find((t) => id === t);
  if (direct) return direct;
  const prefix = types().find((t) => id.startsWith(t));
  if (prefix) return prefix;
  const num = Number(id);
  if (Number.isInteger(num) && num >= 0 && num < types().length) return types()[num];
  return types()[0] || 'hl_001';
}

function stateOf(p: SqPlayer, id: string): SqState {
  const st = p.shenqi ?? (p.shenqi = {});
  if (!st[id]) st[id] = { status: 0, level: 1, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 0, skin: '' };
  return st[id];
}
function pifuRows(p: SqPlayer, type: string): { id: string; status: number; enable: number }[] {
  const owned = p.shenqiPifu ?? {};
  const chosen = owned[type];
  const rows = pifus().filter((r) => String(r.type ?? '') === String(typeToPifuType(type)));
  const list = rows.length ? rows : pifus().slice(0, 1);
  const out = list.map((r, i) => ({
    id: r.id,
    status: r.unlock === '1' || owned[r.id] ? 1 : 0,
    enable: chosen ? (chosen === r.id ? 1 : 0) : (i === 0 ? 1 : 0),
  }));
  if (!out.length) out.push({ id: 'PFID0001', status: 1, enable: 1 });
  if (!out.some((r) => r.enable)) out[0].enable = 1;
  return out;
}
function typeToPifuType(type: string): number {
  const idx = types().indexOf(type);
  return idx < 0 ? 0 : idx % 4; // 皮肤表 type 分组有限，按类型轮转映射到已有分组
}
function slotRows(st: SqState): { slotIndex: number; unlock: number; coreId: string; templateId: string }[] {
  const n = 3;
  const out: { slotIndex: number; unlock: number; coreId: string; templateId: string }[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      slotIndex: i + 1,
      unlock: st.status ? (i === 0 ? 1 : st.level >= (i + 1) * 10 ? 1 : 0) : 0,
      coreId: '',
      templateId: String(i + 1),
    });
  }
  return out;
}
function talentRows(p: SqPlayer, type: string) {
  const lvMap = p.shenqiTalent ?? {};
  const roots = talents().filter((r) => String(r.tid ?? '').startsWith(String(typeToTalentPrefix(type))));
  const rows = (roots.length ? roots : talents().slice(0, 3)).slice(0, 8).map((r, i) => ({
    id: String(r.id ?? 12001001 + i),
    lv: lvMap[String(r.id ?? i)] ?? 0,
    exp: 0,
    itemId: String(r.itemid ?? ''),
  }));
  return rows.length ? rows : [{ id: '12001001', lv: 0, exp: 0, itemId: '' }];
}
function typeToTalentPrefix(type: string): number {
  const idx = types().indexOf(type);
  return 12001 + (idx < 0 ? 0 : idx);
}

/** 2071/2072 响应：所有神器（每种 type 一个 realId 行）。 */
export function sqInfoPayload(p: SqPlayer) {
  const info = types().map((t) => {
    const id = sqRealId(t, 1);
    const st = stateOf(p, id);
    return {
      id,
      status: st.status,
      level: st.level,
      starLv: st.starLv,
      gongMingLv: st.gongMingLv,
      gongMingVal: st.gongMingVal,
      talents: talentRows(p, t),
      slots: slotRows(st),
      enable: st.enable,
      pifuInfo: pifuRows(p, t),
    };
  });
  if (!info.length) {
    const st = stateOf(p, sqRealId('hl_001', 1));
    info.push({ id: sqRealId('hl_001', 1), status: st.status, level: st.level, starLv: st.starLv,
      gongMingLv: st.gongMingLv, gongMingVal: st.gongMingVal, talents: [], slots: slotRows(st),
      enable: st.enable, pifuInfo: [{ id: 'PFID0001', status: 1, enable: 1 }] });
  }
  return { info };
}

export interface SqOpResult { ok: boolean; payload: { info: unknown[] }; }
/** 2072 op：1 激活 / 2 升级 / 3 突破。状态落在 p.shenqi[id]。 */
export function sqOperate(p: SqPlayer, idRaw: unknown, opRaw: unknown): SqOpResult {
  const id = String(idRaw ?? '');
  const op = Number(opRaw ?? 0) || 0;
  if (!id || (op !== 1 && op !== 2 && op !== 3)) return { ok: false, payload: sqInfoPayload(p) };
  const st = stateOf(p, id);
  if (op === 1) st.status = 1;
  else if (op === 2 && st.status) {
    const max = upRows().filter((r) => r.id === sqBaseType(id)).reduce((m, r) => Math.max(m, Number(r.lv ?? 0)), 0);
    if (st.level < (max || 100)) st.level++;
  } else if (op === 3 && st.status) st.starLv++;
  st.enable = 1;
  return { ok: true, payload: sqInfoPayload(p) };
}

/** 2077 重置天赋：回显 type（str）。 */
export function sqTalentReset(p: SqPlayer, typeRaw: unknown): { str: string } {
  const t = sqBaseType(typeRaw);
  const map = p.shenqiTalent ?? (p.shenqiTalent = {});
  for (const k of Object.keys(map)) if (k.startsWith(t)) delete map[k];
  return { str: t };
}
/** 2078 升级天赋：回显 {strValue:type,strValue2:talentId}。 */
export function sqTalentUpgrade(p: SqPlayer, typeRaw: unknown, talentRaw: unknown): { strValue: string; strValue2: string } {
  const t = sqBaseType(typeRaw);
  const tid = String(talentRaw ?? '');
  const map = p.shenqiTalent ?? (p.shenqiTalent = {});
  map[tid] = (map[tid] ?? 0) + 1;
  return { strValue: t, strValue2: tid };
}

/** 2079 器灵核心列表：defaults:false 下空 repeated 会被省略，客户端 _shenqiCoreData=e.list 随后
 * .map(t=>t.uuid) 会 TypeError；所以无真实核心时给一行占位 core（tempId/uuid/count 齐全）。 */
export function sqCorePayload(_p: SqPlayer) {
  return { list: [{ tempId: 'kc_week_1', uuid: 'sq-core-placeholder', count: 1,
    baseAttr: [], smallAttr: [], middleAttr: [], bigAttrExtra: [], coreAttrExtra: [], isEquipped: 0, isLock: 0 }] };
}

/** 2085/2086 皮肤切换/解锁：id 用 type 对应的 realId，pifuInfo 保证有 enable 行。 */
export function sqPifuPayload(p: SqPlayer, typeRaw: unknown, skinRaw: unknown) {
  const t = sqBaseType(typeRaw);
  const id = sqRealId(t, 1);
  const skin = String(skinRaw ?? '').trim();
  const owned = p.shenqiPifu ?? (p.shenqiPifu = {});
  const rows = pifuRows(p, t);
  if (skin && rows.some((r) => r.id === skin)) {
    owned[t] = skin;
    rows.forEach((r) => { r.enable = r.id === skin ? 1 : 0; });
  }
  return { id, pifuInfo: rows };
}
