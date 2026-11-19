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
  /** 第 183 轮：器灵穿戴槽（slot -> core uuid），不移动背包道具。 */
  shenqiCoreEquip?: Record<string, string>;
  /** 第 183 轮：器灵锁定（uuid -> 0/1）。 */
  shenqiCoreLock?: Record<string, number>;
  /** 第 183 轮：器灵 tempId 反查（uuid -> ShenqiCoreData.ID）。 */
  shenqiCoreTemp?: Record<string, string>;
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
/** 第 183 轮：器灵新表（从客户端热更包复制进 server/data/config）。 */
function loadRows(name: string): Record<string, string>[] {
  return loadTable(name);
}
let _coreCfg: Map<string, Record<string, string>> | null = null;
let _coreAttr: Record<string, string>[] | null = null;
let _hecheng: Record<string, string>[] | null = null;
let _decCfg: Map<number, string> | null = null;
let _typeCfg: Record<string, string>[] | null = null;
function coreCfg(): Map<string, Record<string, string>> {
  if (!_coreCfg) _coreCfg = new Map(loadRows('ShenqiCoreData').map((r) => [r.ID, r]));
  return _coreCfg;
}
function coreAttrRows(): Record<string, string>[] {
  if (!_coreAttr) _coreAttr = loadRows('ShenqiCoreAttrData');
  return _coreAttr;
}
function heChengRows(): Record<string, string>[] {
  if (!_hecheng) _hecheng = loadRows('ShenqiHeChengData');
  return _hecheng;
}
function decCfg(): Map<number, string> {
  if (!_decCfg) _decCfg = new Map(loadRows('ShenqiCoreDecData').map((r) => [Number(r.quality), String(r.chanWu ?? '')]));
  return _decCfg;
}
function typeRows(): Record<string, string>[] {
  if (!_typeCfg) _typeCfg = loadRows('ShenqiTypeData');
  return _typeCfg;
}
function parsePairs(spec: unknown): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const seg of String(spec ?? '').split(';')) {
    const parts = seg.split(',').map((x) => x.trim());
    const n = Number(parts[1]);
    if (parts[0] && Number.isFinite(n) && n > 0) out.push({ tempId: parts[0], count: n });
  }
  return out;
}
function coreTempOf(p: SqPlayer, uuid: string): string {
  return p.shenqiCoreTemp?.[uuid] ?? (p.items ?? []).find((i) => i.uuid === uuid)?.tempId ?? '';
}
function coreQualityOf(p: SqPlayer, uuid: string): number {
  const row = coreCfg().get(coreTempOf(p, uuid));
  return Number(row?.quality ?? 2) || 2;
}
function attrPair(row: Record<string, string>): { strValue: string; strValue2: string } {
  return { strValue: String(row.tpis ?? row.mainAttr ?? ''), strValue2: String(row.interval ?? '0') };
}
function coreAttrsOf(p: SqPlayer, uuid: string) {
  const quality = coreQualityOf(p, uuid);
  const rows = coreAttrRows().filter((r) => Number(r.quality) === quality);
  const pick = (bonus: number) => {
    const r = rows.find((x) => Number(x.bonusType) === bonus);
    return r ? [attrPair(r)] : [];
  };
  return { baseAttr: pick(1), smallAttr: pick(2), middleAttr: pick(3),
    bigAttr: { strValue: '', strValue2: '0' }, coreAttr: { strValue: '', strValue2: '0' },
    bigAttrExtra: [] as Array<{ strValue: string; strValue2: string }>,
    coreAttrExtra: [] as Array<{ strValue: string; strValue2: string }> };
}
let _coreSeq = 0;
function newCoreUuid(): string {
  _coreSeq += 1;
  return 'sq-core-' + Date.now().toString(36) + '-' + _coreSeq;
}
function hasCore(p: SqPlayer, uuid: string): boolean {
  if (!uuid || uuid === 'sq-core-placeholder') return false;
  return Number(p.shenqiCore?.[uuid] ?? 0) > 0 || (p.items ?? []).some((i) => i.uuid === uuid);
}
function makeCore(p: SqPlayer, tempId: string): string {
  const uuid = newCoreUuid();
  (p.shenqiCore ??= {})[uuid] = 1;
  (p.shenqiCoreTemp ??= {})[uuid] = tempId;
  return uuid;
}
function removeCore(p: SqPlayer, uuid: string): void {
  if (p.shenqiCore) delete p.shenqiCore[uuid];
  if (p.shenqiCoreTemp) delete p.shenqiCoreTemp[uuid];
  if (p.shenqiCoreLock) delete p.shenqiCoreLock[uuid];
  if (p.shenqiCoreEquip) {
    for (const k of Object.keys(p.shenqiCoreEquip)) if (p.shenqiCoreEquip[k] === uuid) delete p.shenqiCoreEquip[k];
  }
}
/** 2079 载荷：真实 core 行优先；空时保留占位行（客户端 .map(t=>t.uuid) 不能吃空 repeated）。 */
export function sqCorePayload(p: SqPlayer) {
  const cores = Object.keys(p.shenqiCore ?? {}).filter((u) => Number(p.shenqiCore?.[u] ?? 0) > 0 && u !== 'sq-core-placeholder');
  const uuids = cores.length ? cores : (p.items ?? []).filter((i) => String(i.uuid ?? '').startsWith('sq-core-')).map((i) => i.uuid);
  const equipped = new Set(Object.values(p.shenqiCoreEquip ?? {}));
  const list = (uuids.length ? uuids : ['sq-core-placeholder']).map((uuid) => ({
    tempId: uuid === 'sq-core-placeholder' ? 'kc_week_1' : (coreTempOf(p, uuid) || 'kc_week_1'),
    uuid,
    count: uuid === 'sq-core-placeholder' ? 1 : Math.max(1, Number(p.shenqiCore?.[uuid] ?? 1)),
    ...coreAttrsOf(p, uuid),
    isEquipped: equipped.has(uuid) ? 1 : 0,
    isLock: Number(p.shenqiCoreLock?.[uuid] ?? 0) ? 1 : 0,
  }));
  return { list };
}
/**
 * 2082 NewSQCoreResult：新获得器灵时的展示帧。
 * coreData.list 与 items 都必须非空——客户端 ShenQiCoreRewardDlg.updateItemList 直接读
 * e.items.length，空/缺字段就是 undefined.length（TypeError）。
 */
export function sqCoreNewPayload(p: SqPlayer, uuidRaw: unknown) {
  const uuid = String(uuidRaw ?? '');
  const rows = sqCorePayload(p).list;
  const row = rows.find((r) => r.uuid === uuid) ?? rows[0] ?? { tempId: 'kc_week_1', uuid: uuid || 'sq-core-placeholder', count: 1 };
  return {
    coreData: { list: [row] },
    items: [{ tempId: String((row as { tempId?: string }).tempId ?? 'kc_week_1'), uuid: String((row as { uuid?: string }).uuid ?? uuid), count: 1 }],
  };
}

/** 2083 SQSlotList：某个神器 type 的 3 个插槽（客户端按 id 建 _shenqiSlotData，id = realId）。 */
export function sqSlotPayload(p: SqPlayer, idRaw: unknown) {
  const id = sqRealId(sqBaseType(idRaw), 1);
  return { id, slots: slotRows(stateOf(p, id)) };
}

/**
 * 2083 批量：返回「已激活 type」的插槽帧；一个都没激活时退回第一个 type。
 * 客户端 updateSlotData(t,e) 直接写 _shenqiSlotData，2069/2071 面板按 type 取插槽。
 */
export function sqSlotList(p: SqPlayer) {
  const on = types().filter((t) => stateOf(p, sqRealId(t, 1)).status);
  const list = (on.length ? on : [types()[0] ?? 'hl_001']).map((t) => sqSlotPayload(p, t));
  return list;
}
export interface SqSimpleResult { ok: boolean; reason?: string }
/** C2S_2073：slot 1..3，uuid 必须存在；只写映射不移动背包道具。 */
export function sqCoreEquip(p: SqPlayer, slotRaw: unknown, uuidRaw: unknown): SqSimpleResult {
  const slot = Number(slotRaw ?? 0);
  const uuid = String(uuidRaw ?? '');
  if (!Number.isInteger(slot) || slot < 1 || slot > 3) return { ok: false, reason: 'bad-slot' };
  if (!hasCore(p, uuid)) return { ok: false, reason: 'no-core' };
  (p.shenqiCoreEquip ??= {})[String(slot)] = uuid;
  return { ok: true };
}
/** C2S_2088：锁定/解锁，回显 uuid+val。 */
export function sqCoreLock(p: SqPlayer, uuidRaw: unknown, valRaw: unknown): SqSimpleResult & { uuid: string; val: number } {
  const uuid = String(uuidRaw ?? '');
  const val = Number(valRaw ?? 0) ? 1 : 0;
  if (!hasCore(p, uuid)) return { ok: false, reason: 'no-core', uuid, val };
  (p.shenqiCoreLock ??= {})[uuid] = val;
  return { ok: true, uuid, val };
}
/** C2S_2081/2087：分解，按品质读 ShenqiCoreDecData，toggles 可筛掉部分产出。 */
export function sqCoreDecompose(p: SqPlayer, uuidRaw: unknown, toggles?: number[]): SqSimpleResult & { items: Array<{ tempId: string; count: number }> } {
  const uuid = String(uuidRaw ?? '');
  if (!hasCore(p, uuid)) return { ok: false, reason: 'no-core', items: [] };
  const quality = coreQualityOf(p, uuid);
  const all = parsePairs(decCfg().get(quality) ?? 'I0030118,1');
  const items = all.filter((_, i) => !toggles || toggles.length === 0 || Number(toggles[i] ?? 1) !== 0);
  const out = items.length ? items : [{ tempId: 'I0030118', count: 1 }];
  removeCore(p, uuid);
  return { ok: true, items: out };
}
/** C2S_2074：返回应扣材料与新核 tempId；材料是否足够在模块内判定，实际扣减在 index.ts。 */
export function sqHeCheng(p: SqPlayer, countRaw: unknown, recipeRaw: unknown): SqSimpleResult & { materials: Array<{ tempId: string; count: number }>; uuid?: string; tempId?: string } {
  const recipe = String(recipeRaw ?? '');
  const row = heChengRows().find((r) => r.id === recipe);
  if (!row) return { ok: false, reason: 'no-recipe', materials: [] };
  const n = Math.max(1, Math.min(100, Number(countRaw ?? 1) || 1));
  const materials = parsePairs(row.synthesisWupin).map((m) => ({ tempId: m.tempId, count: m.count * n }));
  if (!materials.length) return { ok: false, reason: 'no-material', materials };
  for (const m of materials) {
    const owned = (p.items ?? []).filter((i) => i.tempId === m.tempId).reduce((s, i) => s + Number(i.count ?? 0), 0);
    if (owned < m.count) return { ok: false, reason: 'not-enough', materials };
  }
  const tempId = parsePairs(row.target)[0]?.tempId ?? '1000121';
  const uuid = makeCore(p, tempId);
  return { ok: true, materials, uuid, tempId };
}
/** C2S_2075：两个不同 uuid 继承，产出新核。 */
export function sqJiCheng(p: SqPlayer, aRaw: unknown, bRaw: unknown): SqSimpleResult & { uuid?: string } {
  const a = String(aRaw ?? '');
  const b = String(bRaw ?? '');
  if (!a || !b || a === b || !hasCore(p, a) || !hasCore(p, b)) return { ok: false, reason: 'bad-cores' };
  const tempId = coreTempOf(p, a) || coreTempOf(p, b) || '1000121';
  removeCore(p, a);
  removeCore(p, b);
  return { ok: true, uuid: makeCore(p, tempId) };
}
/** S2C_2089：it1=ascription（ShenqiTypeData 第三列），it2=该神器已投入天赋点数。 */
export function sqTalentPointPayload(p: SqPlayer, typeRaw?: unknown): { it1: number; it2: number } {
  const base = typeRaw === undefined ? (types()[0] ?? 'hl_001') : sqBaseType(typeRaw);
  const idx = Math.max(0, types().indexOf(base));
  const row = typeRows()[idx] ?? typeRows()[0];
  const it1 = Number(row?.ascription ?? 1) || 1;
  const it2 = Object.entries(p.shenqiTalent ?? {}).filter(([, v]) => Number(v) > 0).length;
  return { it1, it2 };
}
export function sqCoreConfigCounts() {
  return { coreCfg: coreCfg().size, coreAttr: coreAttrRows().length, heCheng: heChengRows().length, dec: decCfg().size, type: typeRows().length };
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
