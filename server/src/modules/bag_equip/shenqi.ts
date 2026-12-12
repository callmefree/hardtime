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
const CFG = new URL('../../../data/config/', import.meta.url);

export interface SqPlayer {
  lv: number;
  money?: number;
  gold?: number;
  shenqi?: Record<string, SqState>;
  shenqiCore?: Record<string, number>;
  shenqiTalent?: Record<string, number>;
  shenqiExtraTalentPoint?: number;
  shenqiPifu?: Record<string, string>;
  /** 第 183 轮：器灵穿戴槽（slot -> core uuid），不移动背包道具。 */
  shenqiCoreEquip?: Record<string, string>;
  /** 第 183 轮：器灵锁定（uuid -> 0/1）。 */
  shenqiCoreLock?: Record<string, number>;
  /** 第 183 轮：器灵 tempId 反查（uuid -> ShenqiCoreData.ID）。 */
  shenqiCoreTemp?: Record<string, string>;
  /** batch26h TC-017：继承后新核的定向词条覆盖（uuid -> {baseAttr,smallAttr,middleAttr} 首行区间串）。 */
  shenqiCoreInherit?: Record<string, { baseAttr?: string; smallAttr?: string; middleAttr?: string }>;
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

let _pifus: Record<string, string>[] | null = null;
let _upRows: Record<string, string>[] | null = null;
let _talents: Record<string, string>[] | null = null;
let _sqData: Record<string, string>[] | null = null;
let _sqConsts: Map<string, string> | null = null;
function pifus(): Record<string, string>[] {
  if (!_pifus) _pifus = loadTable('ShenqiPiFuData');
  return _pifus;
}
function upRows(): Record<string, string>[] {
  if (!_upRows) _upRows = loadTable('shengZhuSQUpLv');
  return _upRows;
}
function talents(): Record<string, string>[] {
  if (!_talents) _talents = loadTable('ShenqiTalentData');
  return _talents;
}
function sqDataRows(): Record<string, string>[] {
  if (!_sqData) _sqData = loadTable('ShenqiData');
  return _sqData;
}
function sqConst(key: string, fallback = ''): string {
  if (!_sqConsts) {
    _sqConsts = new Map(loadTable('ShenqiConstantData').map((r) => [String(r.key ?? '').trim(), String(r.value ?? '').trim()]));
  }
  return _sqConsts.get(key) ?? fallback;
}

/** 客户端 ShenqiTypeData 的真实主键集合（10001..10020）；2071/2083/2085 的 id 必须落在这里。 */
let _realIds: string[] | null = null;
export function sqRealIds(): string[] {
  if (!_realIds) {
    const ids = typeRows()
      .map((r) => String(r.realId ?? '').trim())
      .filter((x) => x !== '' && Number.isFinite(Number(x)));
    ids.sort((a, b) => Number(a) - Number(b));
    _realIds = ids.length ? ids : ['10001'];
  }
  return _realIds;
}

/** 本职业在 ShenqiTypeData 里的 realId 行（每职业 2 行）；职业缺失/查不到时只退前 2 行。
 *  客户端 refreshTalentData 用 getTypesFromJob(vocation) 只建这 2 个 realId 的天赋树，2071 必须同集合，
 *  否则 checkShenqiLv(id) 永远不命中、天赋树全锁（第 235 轮真机实测）。 */
export function sqProfessionRealIds(p: SqPlayer): string[] {
  const voc = Number(p.vocation ?? 0) || 0;
  const rows = typeRows().filter((r) => Number(r.profession) === voc && Number.isFinite(Number(r.realId)));
  const ids = rows.map((r) => String(r.realId ?? '').trim()).filter(Boolean).sort((a, b) => Number(a) - Number(b));
  // 职业缺失/查不到时只退前 2 行（不推全 20 行：每行还带 pifuInfo，全量会把 2071 帧撑到几十 KB）。
  return ids.length ? ids : sqRealIds().slice(0, 2);
}

/** 把任意 id 归一成本职业 realId 键（本地映射口径·非官方）：
 *  realId 原样；老存档 hl_00N / hl_00N001 → 本职业第 N 行；裸序号 → 全表第 N 行；其它 → 本职业首行。 */
export function sqTypeKey(p: SqPlayer, idRaw?: unknown): string {
  const prof = sqProfessionRealIds(p);
  const fallback = prof[0] ?? '10001';
  const raw = String(idRaw ?? '').trim();
  if (!raw) return fallback;
  const all = sqRealIds();
  if (all.includes(raw)) return raw;
  const legacy = /^hl_(\d{3})/.exec(raw);
  if (legacy) {
    const n = Number(legacy[1]);
    if (Number.isInteger(n) && n >= 1) return prof[(n - 1) % prof.length] ?? fallback;
    return fallback;
  }
  const num = Number(raw);
  if (Number.isInteger(num) && num >= 0) {
    if (all.includes(String(num))) return String(num);
    if (num < all.length) return all[num];
  }
  return fallback;
}

/** 老存档把神契状态记在 hl_00N 键下；出口搬进 realId 键后删掉 legacy 键（随 World.save 写回）。
 *  返回搬迁条数，供登录日志打印；冲突时保留已有 realId 状态。 */
function defaultPifuIdFor(type: string): string {
  const rows = pifus().filter((r) => String(r.type ?? '').trim() === type);
  const def = rows.find((r) => String(r.unlock ?? '').trim() === '0') ?? rows[0];
  return def?.id ?? 'SQPI11001';
}

export function sqMigrateState(p: SqPlayer): number {
  let n = 0;
  const st = p.shenqi;
  if (st) {
    for (const k of Object.keys(st)) {
      if (!k.startsWith('hl_')) continue;
      const target = sqTypeKey(p, k);
      if (!st[target]) { st[target] = st[k]; n += 1; }
      delete st[k];
    }
  }
  const pf = p.shenqiPifu;
  if (pf) {
    const allReal = new Set(sqRealIds());
    for (const k of Object.keys(pf)) {
      if (k.startsWith('hl_')) {
        const target = sqTypeKey(p, k);
        const val = String(pf[k] ?? '').trim();
        const valid = pifus().some((r) => String(r.type ?? '').trim() === target && r.id === val);
        if (!pf[target]) { pf[target] = valid ? val : defaultPifuIdFor(target); n += 1; }
        delete pf[k];
      } else if (k.startsWith('PFID')) {
        delete pf[k];
        n += 1;
      } else if (allReal.has(k)) {
        const val = String(pf[k] ?? '').trim();
        const valid = pifus().some((r) => String(r.type ?? '').trim() === k && r.id === val);
        if (!valid) { pf[k] = defaultPifuIdFor(k); n += 1; }
      }
    }
  }
  return n;
}

function stateOf(p: SqPlayer, id: string): SqState {
  const st = p.shenqi ?? (p.shenqi = {});
  if (!st[id]) st[id] = { status: 0, level: 1, starLv: 0, gongMingLv: 0, gongMingVal: 0, enable: 0, skin: '' };
  return st[id];
}
function pifuRows(p: SqPlayer, type: string): { id: string; status: number; enable: number }[] {
  const owned = p.shenqiPifu ?? {};
  const chosen = owned[type];
  const rows = pifus().filter((r) => String(r.type ?? '').trim() === type);
  const list = rows.length ? rows : pifus().slice(0, 1);
  const out = list.map((r) => {
    const isDefault = String(r.unlock ?? '').trim() === '0';
    return {
      id: r.id,
      status: isDefault || owned[r.id] === '1' ? 1 : 0,
      enable: chosen ? (chosen === r.id ? 1 : 0) : (isDefault ? 1 : 0),
    };
  });
  if (!out.length) out.push({ id: 'SQPI11001', status: 1, enable: 1 });
  if (!out.some((r) => r.enable)) out[0].enable = 1;
  return out;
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
function talentLv1Rows(type: string): Record<string, string>[] {
  return talents().filter((r) => String(r.type ?? '').trim() === type && Number(r.lv ?? 0) === 1);
}
function talentRows(p: SqPlayer, type: string) {
  const lvMap = p.shenqiTalent ?? {};
  const roots = talentLv1Rows(type);
  return roots.map((r) => {
    const id = String(r.id ?? '').trim();
    return {
      id,
      lv: Number(lvMap[id] ?? 0) || 0,
      exp: 0,
      itemId: '',
    };
  });
}

/** 2071/2072 响应：本职业在客户端 ShenqiTypeData 里的 realId 行（每职业 2 行）。
 *  第 235 轮纠偏：旧实现下发 hl_00N001，客户端 getTypeFromRealId 查不到 → onTalentChanged 抛 TypeError。 */
export function sqInfoPayload(p: SqPlayer) {
  sqMigrateState(p);
  const keys = sqProfessionRealIds(p);
  const info = keys.map((id) => {
    const st = stateOf(p, id);
    return {
      id,
      status: st.status,
      level: st.level,
      starLv: st.starLv,
      gongMingLv: st.gongMingLv,
      gongMingVal: st.gongMingVal,
      talents: talentRows(p, id),
      slots: slotRows(st),
      enable: st.enable,
      pifuInfo: pifuRows(p, id),
    };
  });
  if (!info.length) {
    const id = sqTypeKey(p, '');
    const st = stateOf(p, id);
    info.push({ id, status: st.status, level: st.level, starLv: st.starLv,
      gongMingLv: st.gongMingLv, gongMingVal: st.gongMingVal, talents: talentRows(p, id), slots: slotRows(st),
      enable: st.enable, pifuInfo: pifuRows(p, id) });
  }
  return { info };
}

export interface SqOpResult { ok: boolean; payload: { info: unknown[] }; }
/** 2072 op：1 激活 / 2 升级 / 3 突破。状态落在 p.shenqi[id]。 */
export function sqOperate(p: SqPlayer, idRaw: unknown, opRaw: unknown): SqOpResult {
  if (idRaw === undefined || idRaw === null || String(idRaw).trim() === '') return { ok: false, payload: sqInfoPayload(p) };
  const op = Number(opRaw ?? 0) || 0;
  if (op !== 1 && op !== 2 && op !== 3) return { ok: false, payload: sqInfoPayload(p) };
  const id = sqTypeKey(p, idRaw);
  const st = stateOf(p, id);
  if (op === 1) st.status = 1;
  else if (op === 2 && st.status) {
    // 升级上限取 shengZhuSQUpLv 全表最大 lv（该表是 sq_001 单行系列，与 realId 无对应关系）。
    const max = upRows().reduce((m, r) => Math.max(m, Number(r.lv ?? 0)), 0);
    if (st.level < (max || 100)) st.level++;
  } else if (op === 3 && st.status) st.starLv++;
  st.enable = 1;
  return { ok: true, payload: sqInfoPayload(p) };
}

export function sqTalentSpentPoints(p: SqPlayer, type: string): number {
  const map = p.shenqiTalent ?? {};
  let spent = 0;
  for (const r of talentLv1Rows(type)) {
    const id = String(r.id ?? '').trim();
    spent += Math.max(0, Number(map[id] ?? 0) || 0);
  }
  return spent;
}

export function sqTalentAvailablePoints(p: SqPlayer, type: string): number {
  const st = p.shenqi?.[type];
  if (!st || !st.status) return 0;
  let pts = Number(p.shenqiExtraTalentPoint ?? 0) || 0;
  const lv = Number(st.level ?? 0) || 0;
  for (const r of sqDataRows()) {
    if (String(r.type ?? '').trim() !== type) continue;
    const rowLv = Number(r.lv ?? 0);
    const tp = Number(r.talentPoint ?? 0) || 0;
    if (tp > 0 && rowLv < lv) pts += tp;
  }
  const owned = p.shenqiPifu ?? {};
  for (const r of pifus()) {
    if (String(r.type ?? '').trim() !== type) continue;
    const tp = Number(r.talentPoint ?? 0) || 0;
    if (tp > 0 && owned[r.id] === '1') pts += tp;
  }
  return pts;
}

export function sqResetTalentCost(): { costType: string; costAmount: number } {
  const raw = sqConst('resetTalentCost', '10004,100');
  const [costTypeRaw, amtRaw] = raw.split(',');
  return {
    costType: String(costTypeRaw ?? '10004').trim() || '10004',
    costAmount: Math.max(0, Math.trunc(Number(amtRaw ?? 100) || 100)),
  };
}

export interface SqResetResult {
  ok: boolean;
  reason?: string;
  costType: string;
  costAmount: number;
  payload: { str: string };
  commit: () => void;
}

/** 2077 重置天赋：校验已投入点数 > 0 与重置费(ShenqiConstantData.resetTalentCost)。 */
export function sqTalentResetCheck(p: SqPlayer, typeRaw: unknown): SqResetResult {
  const t = sqTypeKey(p, typeRaw);
  const { costType, costAmount } = sqResetTalentCost();
  const spent = sqTalentSpentPoints(p, t);
  if (spent <= 0) {
    return { ok: false, reason: 'no_spent_points', costType, costAmount, payload: { str: t }, commit: () => {} };
  }
  return {
    ok: true,
    costType,
    costAmount,
    payload: { str: t },
    commit: () => {
      const map = p.shenqiTalent ?? (p.shenqiTalent = {});
      for (const r of talentLv1Rows(t)) {
        const id = String(r.id ?? '').trim();
        if (id) delete map[id];
      }
    },
  };
}

export function sqTalentReset(p: SqPlayer, typeRaw: unknown): { str: string } {
  const r = sqTalentResetCheck(p, typeRaw);
  if (r.ok) r.commit();
  return r.payload;
}

export interface SqUpgradeResult {
  ok: boolean;
  reason?: string;
  payload: { strValue: string; strValue2: string };
}

/** 2078 升级天赋：校验激活、节点归属、上限、ignore、needLv、needPoint、前置天赋与可用点数。 */
export function sqTalentUpgradeCheck(p: SqPlayer, typeRaw: unknown, talentRaw: unknown): SqUpgradeResult {
  const t = sqTypeKey(p, typeRaw);
  const tid = String(talentRaw ?? '').trim();
  const fail = (reason: string): SqUpgradeResult => ({ ok: false, reason, payload: { strValue: t, strValue2: tid } });
  const st = p.shenqi?.[t];
  if (!st || !st.status) return fail('shenqi_locked');
  const lv1 = talentLv1Rows(t).find((r) => String(r.id ?? '').trim() === tid);
  if (!lv1) return fail('unknown_talent');
  if (String(lv1.ignore ?? '').trim() === '1') return fail('ignored');
  const map = p.shenqiTalent ?? (p.shenqiTalent = {});
  const curLv = Math.max(0, Number(map[tid] ?? 0) || 0);
  const maxLv = Math.max(1, Number(lv1.maxLv ?? 5) || 5);
  if (curLv >= maxLv) return fail('max_lv');
  const nextRow = talents().find(
    (r) => String(r.type ?? '').trim() === t && String(r.id ?? '').trim() === tid && Number(r.lv ?? 0) === curLv + 1,
  ) ?? lv1;
  const needLv = Math.max(0, Number(nextRow.needLv ?? 0) || 0);
  if ((Number(st.level ?? 0) || 0) < needLv) return fail('need_lv');
  const spent = sqTalentSpentPoints(p, t);
  const needPoint = Math.max(0, Number(nextRow.needPoint ?? 0) || 0);
  if (spent < needPoint) return fail('need_point');
  const preRaw = String(nextRow.precondition ?? '').trim();
  if (preRaw) {
    const conds = preRaw.split(';').map((seg) => {
      const [pid, req] = seg.split(',');
      return { pid: String(pid ?? '').trim(), req: Math.max(1, Number(req ?? 1) || 1) };
    }).filter((x) => x.pid);
    if (conds.length > 0) {
      const allRequired = String(nextRow.preCondType ?? '').trim() === '1';
      const met = (c: { pid: string; req: number }) => (Number(map[c.pid] ?? 0) || 0) >= c.req;
      if (allRequired ? !conds.every(met) : !conds.some(met)) return fail('precondition');
    }
  }
  const cost = Math.max(1, Number(nextRow.cost ?? 1) || 1);
  const avail = sqTalentAvailablePoints(p, t);
  if (avail - spent < cost) return fail('insufficient_points');
  map[tid] = curLv + 1;
  return { ok: true, payload: { strValue: t, strValue2: tid } };
}

/** 2078 升级天赋：回显 {strValue:type,strValue2:talentId}。 */
export function sqTalentUpgrade(p: SqPlayer, typeRaw: unknown, talentRaw: unknown): { strValue: string; strValue2: string } {
  return sqTalentUpgradeCheck(p, typeRaw, talentRaw).payload;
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
  const pick = (bonus: number, ov?: string) => {
    const r = rows.find((x) => Number(x.bonusType) === bonus);
    if (!r) return [];
    const pair = attrPair(r);
    if (ov) pair.strValue2 = ov;
    return [pair];
  };
  const inh = p.shenqiCoreInherit?.[uuid];
  return { baseAttr: pick(1, inh?.baseAttr), smallAttr: pick(2, inh?.smallAttr), middleAttr: pick(3, inh?.middleAttr),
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
  if (p.shenqiCoreInherit) delete p.shenqiCoreInherit[uuid];
  if (p.shenqiCoreEquip) {
    for (const k of Object.keys(p.shenqiCoreEquip)) if (p.shenqiCoreEquip[k] === uuid) delete p.shenqiCoreEquip[k];
  }
}
/** 2079 载荷：真实 core 行优先；空时保留占位行（客户端 .map(t=>t.uuid) 不能吃空 repeated）。 */
export function sqCorePayload(p: SqPlayer) {
  const cores = Object.keys(p.shenqiCore ?? {}).filter((u) => Number(p.shenqiCore?.[u] ?? 0) > 0 && u !== 'sq-core-placeholder');
  // batch26i TC-023：2080 排序口径收敛到载荷层——品质降序、同品质 uuid 升序（稳定）。
  cores.sort((a, b) => {
    const qa = coreQualityOf(p, a); const qb = coreQualityOf(p, b);
    if (qa !== qb) return qb - qa;
    return a < b ? -1 : a > b ? 1 : 0;
  });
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
  const id = sqTypeKey(p, idRaw);
  return { id, slots: slotRows(stateOf(p, id)) };
}

/**
 * 2083 批量：返回「已激活 type」的插槽帧；一个都没激活时退回第一个 type。
 * 客户端 updateSlotData(t,e) 直接写 _shenqiSlotData，2069/2071 面板按 type 取插槽。
 */
export function sqSlotList(p: SqPlayer) {
  const keys = sqProfessionRealIds(p);
  const on = keys.filter((t) => stateOf(p, t).status);
  const list = (on.length ? on : [keys[0] ?? sqTypeKey(p, '')]).map((t) => sqSlotPayload(p, t));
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
/** batch26h TC-021：isEquipped/isLock 查询（分解候选 0==isEquipped&&0==isLock 的服务端镜像）。 */
function isEquippedCore(p: SqPlayer, uuid: string): boolean { return Object.values(p.shenqiCoreEquip ?? {}).includes(uuid); }
function isLockedCore(p: SqPlayer, uuid: string): boolean { return Number(p.shenqiCoreLock?.[uuid] ?? 0) ? 1 : 0; }
/** ShenqiConstantData.inheritCost 按品质取费：value[quality-1]=[序号,货币,数量]。 */
export function sqInheritCost(quality: number): { costType: string; costAmount: number } {
  const raw = sqConst('inheritCost', '1,10002,1000;2,10002,2000;3,10002,4000;4,10002,8000;5,10002,16000');
  const segs = raw.split(';').map((s) => s.trim()).filter(Boolean); const seg = segs.find((s) => Number(s.split(',')[0]) === Math.trunc(quality)) ?? segs[Math.max(0, Math.min(4, Math.trunc(quality) - 1))] ?? '1,10002,1000';
  const parts = seg.split(',').map((s) => s.trim());
  return { costType: parts[1] || '10002', costAmount: Math.max(0, Math.trunc(Number(parts[2]) || 0)) };
}
/** C2S_2081/2087：分解，按品质读 ShenqiCoreDecData，toggles 可筛掉部分产出。batch26h TC-021：已锁定/已穿戴拒绝（code=-1）。 */
export function sqCoreDecompose(p: SqPlayer, uuidRaw: unknown, toggles?: number[]): SqSimpleResult & { items: Array<{ tempId: string; count: number }> } {
  const uuid = String(uuidRaw ?? '');
  if (!hasCore(p, uuid)) return { ok: false, reason: 'no-core', items: [] };
  if (Number(p.shenqiCoreLock?.[uuid] ?? 0)) return { ok: false, reason: 'locked', items: [] };
  if (isEquippedCore(p, uuid)) return { ok: false, reason: 'equipped', items: [] };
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
/** C2S_2075：继承。a=源核(itemLeft) b=目标核(itemRight)。batch26h TC-017：attIndex[3] 定向（1=该段取目标核区间）、目标品质 inheritCost 扣绑金由调用方执行、异 realIds/任一已穿戴/任一已锁定拒绝。返回 costType/costAmount 供 index.ts 经 bsSpend 扣费并推 S2C_15。 */
export interface SqJiChengResult extends SqSimpleResult { uuid?: string; tempId?: string; costType: string; costAmount: number; attIndex: number[] }
export function sqJiCheng(p: SqPlayer, aRaw: unknown, bRaw: unknown, attRaw?: unknown[]): SqJiChengResult {
  const a = String(aRaw ?? '');
  const b = String(bRaw ?? '');
  const fail = (reason: string): SqJiChengResult => ({ ok: false, reason, costType: '10002', costAmount: 0, attIndex: [0, 0, 0] });
  if (!a || !b || a === b || !hasCore(p, a) || !hasCore(p, b)) return fail('bad-cores');
  const attArr = Array.isArray(attRaw) ? attRaw : [];
  const attIndex = [0, 1, 2].map((i) => (Number(attArr[i] ?? 0) ? 1 : 0));
  if (!attIndex.some((x) => x === 1)) return fail('no-att');
  if (isEquippedCore(p, a) || isEquippedCore(p, b)) return fail('equipped');
  if (isLockedCore(p, a) || isLockedCore(p, b)) return fail('locked');
  const rowA = coreCfg().get(coreTempOf(p, a));
  const rowB = coreCfg().get(coreTempOf(p, b));
  if (rowA && rowB && String(rowA.realIds ?? '').trim() !== String(rowB.realIds ?? '').trim()) return fail('series-mismatch');
  const qualityB = Number(rowB?.quality ?? coreQualityOf(p, b)) || 2;
  const { costType, costAmount } = sqInheritCost(qualityB);
  const pickInterval = (qa: number, qb: number, bonus: number, useB: boolean): string | undefined => {
    const q = useB ? qb : qa;
    const r = coreAttrRows().find((x) => Number(x.quality) === q && Number(x.bonusType) === bonus);
    return r ? String(r.interval ?? '') : undefined;
  };
  const qa = coreQualityOf(p, a); const qb = qualityB;
  const inherit = { baseAttr: pickInterval(qa, qb, 1, attIndex[0] === 1), smallAttr: pickInterval(qa, qb, 2, attIndex[1] === 1), middleAttr: pickInterval(qa, qb, 3, attIndex[2] === 1) };
  const purse = costType === '10004' ? Number(p.gold ?? 0) : Number(p.money ?? 0);
  if (purse < costAmount) return fail('no-money');
  const tempId = coreTempOf(p, b) || coreTempOf(p, a) || '1000121';
  removeCore(p, a);
  removeCore(p, b);
  const uuid = makeCore(p, tempId);
  (p.shenqiCoreInherit ??= {})[uuid] = inherit;
  return { ok: true, uuid, tempId, costType, costAmount, attIndex };
}
/** S2C_2089：it1=ascription（ShenqiTypeData 第三列），it2=该神器已投入天赋点数。 */
export function sqTalentPointPayload(p: SqPlayer, typeRaw?: unknown): { it1: number; it2: number } {
  const base = sqTypeKey(p, typeRaw);
  const row = typeRows().find((r) => String(r.realId ?? '').trim() === base) ?? typeRows()[0];
  const it1 = Number(row?.ascription ?? 1) || 1;
  const it2 = sqTalentSpentPoints(p, base);
  return { it1, it2 };
}
export function sqCoreConfigCounts() {
  return { coreCfg: coreCfg().size, coreAttr: coreAttrRows().length, heCheng: heChengRows().length, dec: decCfg().size, type: typeRows().length };
}

export interface SqPifuOpResult {
  ok: boolean;
  reason?: string;
  materials: { tempId: string; count: number }[];
  payload: { id: string; pifuInfo: { id: string; status: number; enable: number }[] };
  commit: () => void;
}

/** 2085 穿戴/卸下皮肤：仅限已解锁或默认(unlock=0)的 ShenqiPiFuData SQPI* 主键。 */
export function sqPifuWear(p: SqPlayer, typeRaw: unknown, skinRaw: unknown): SqPifuOpResult {
  sqMigrateState(p);
  const t = sqTypeKey(p, typeRaw);
  const skin = String(skinRaw ?? '').trim();
  const row = pifus().find((r) => String(r.type ?? '').trim() === t && r.id === skin);
  if (!row) {
    return { ok: false, reason: 'unknown_skin', materials: [], payload: { id: t, pifuInfo: pifuRows(p, t) }, commit: () => {} };
  }
  const owned = p.shenqiPifu ?? (p.shenqiPifu = {});
  const unlocked = String(row.unlock ?? '').trim() === '0' || owned[skin] === '1';
  if (!unlocked) {
    return { ok: false, reason: 'skin_locked', materials: [], payload: { id: t, pifuInfo: pifuRows(p, t) }, commit: () => {} };
  }
  owned[t] = skin;
  return { ok: true, materials: [], payload: { id: t, pifuInfo: pifuRows(p, t) }, commit: () => {} };
}

/** 2086 激活皮肤：解析 ShenqiPiFuData.itemid，校验后由调用方扣材料再 commit 解锁。 */
export function sqPifuActivate(p: SqPlayer, typeRaw: unknown, skinRaw: unknown): SqPifuOpResult {
  sqMigrateState(p);
  const t = sqTypeKey(p, typeRaw);
  const skin = String(skinRaw ?? '').trim();
  const row = pifus().find((r) => String(r.type ?? '').trim() === t && r.id === skin);
  if (!row) {
    return { ok: false, reason: 'unknown_skin', materials: [], payload: { id: t, pifuInfo: pifuRows(p, t) }, commit: () => {} };
  }
  const owned = p.shenqiPifu ?? (p.shenqiPifu = {});
  if (String(row.unlock ?? '').trim() === '0' || owned[skin] === '1') {
    return { ok: false, reason: 'already_unlocked', materials: [], payload: { id: t, pifuInfo: pifuRows(p, t) }, commit: () => {} };
  }
  const materials = parsePairs(String(row.itemid ?? ''));
  const result = {
    ok: true,
    materials,
    payload: { id: t, pifuInfo: pifuRows(p, t) },
    commit: () => {
      owned[skin] = '1';
      result.payload = { id: t, pifuInfo: pifuRows(p, t) };
    },
  };
  return result;
}

/** 兼容导出：2085/2086 皮肤载荷。 */
export function sqPifuPayload(p: SqPlayer, typeRaw: unknown, skinRaw: unknown) {
  return sqPifuWear(p, typeRaw, skinRaw).payload;
}
