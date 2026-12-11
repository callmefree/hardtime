/**
 * 职业天赋（VocationTalentData / TalentOpenData / ConstantData）—— r322 Stage 2
 *
 * 客户端权威链路（全部实证于 client-hot，行号为反编译单行文件内的语义位置）：
 * - `TalentManager.initTalentData(res)`：res = **S2C_4 LoginPlayerExtendRes**
 *   ⇒ `currentTalentIndex = res.currSkillIndex`（tag14）、`vocationTalentList = res.vTalents`（tag15），
 *   天赋总点数 = `playerData.netData.getNumber(20013)`。
 *   `refreshTalentGameData()` 按 `getTalentMsgFromId(id)` 在 `vTalents` 里找同 id 的 TalentMsg，
 *   把 `lv = msg.exp`、`itemId = msg.itemId` 回填 ⇒ **重登恢复已学天赋只能靠 tag15**（发空=重登后天赋全 0）。
 * - `VocationTalentDlgUI.onUpgradeBtnClick()`：`C2S_191 {strValue: talentId, intValue: 0}` —— 天赋唯一加点入口；
 *   `NetClient` netFun[S2C_191] 在 `intValue == 0` 时交 `TalentManager.talentUpgrade(t)`，
 *   后者 `talentGameData[Number(t.strValue)].lv += 1` ⇒ **回包必须带 strValue = talentId、intValue = 0**。
 * - `VocationTalentView.onUseBtnClick()`：`C2S_190 {it: talentIndex}`，其中 `talentIndex` 是
 *   `TalentOpenData.sort` 里选中的那一档 ⇒ **it 是 ascription（天赋方案/树序号），不是节点序号**；
 *   回包 S2C_190 `{it}` → `TalentManager.talentUse(t)` 只切 `currentTalentIndex`。
 * - `VocationTalentView.onResetBtnClick()`：`C2S_192 {it1: talentIndex, it2: 0}`，
 *   本地算价 `2 × max(spent − 20, 0)`，上限 `ConstantData.resetTianfu_Cost`（实测 50）；回包 `{it1, it2: 0}`
 *   → `TalentManager.talentReset(t)` 把**该 ascription 下所有节点 lv 归零**。
 * - 节点可点判据（VocationTalentDlgUI.refreshDes）：`preTelent` 等级 ≥ `preTelentLv`、
 *   `getTalentPointFromAscription(ascription) ≥ needPoint`、角色等级 ≥ `ConstantData.TalentUnlockLevel`（实测 10）、
 *   `huchi` 互斥列表里的天赋 lv 必须为 0。
 * - 点数余量判据（同文件 onUpgradeBtnClick）：`getAllTalentPNum() − getTalentPointFromAscription(ascription) > 0`，
 *   `getAllTalentPNum()` = **总点数**（+ 该 ascription 的额外点数）⇒ 20013 必须下发总点数，剩余由客户端自己减。
 *
 * 本仓口径（标 inferred 的部分）：
 * - **总点数 = 角色等级 × 1 点/级**（三张天赋表都没有「按级给点」列，取最直观曲线）+ GM `addtalent` 追加
 *   （`p.talentExtra`），标 **inferred**。
 * - `needPoint` 按客户端语义当「该树累计投入门槛」，不是单次加点消耗。
 * - 加点余量按客户端同一公式（**按 ascription** 而非全树总和）校验，避免「客户端放行、服务端拒绝」的状态漂移。
 */

import { readFileSync } from 'node:fs';
import { ZERO_TALENT, ZERO_TALENT_SKILL, type TalentBonus, type TalentSkillMod } from '../../core/bonus.ts';
import {
  buildBuffIndex,
  buildSkillIndex,
  resolveExtendedSkillBuff,
  resolveSkillBuff,
  type BuffTableIndex,
  type SkillTableIndex,
} from '../../core/skillbuff.ts';

/** 天赋点获取曲线：每级 1 点（inferred，见文件头）。 */
export const TALENT_POINT_PER_LV = 1;

export type TalentRow = {
  realId: number;
  id: number;
  lv: number;
  name: string;
  profession: number;
  ascription: number;
  preTelent: number;
  preTelentLv: number;
  needPoint: number;
  maxLv: number;
  skillId: string[];
  skillEffect: string;
  row: number;
  col: number;
  desc: string;
  huchi: number[];
};

function readTable(name: string): { head: string[]; rows: string[][] } {
  try {
    // CRLF：表头字段名会带尾部 `\r`（如 `openLv\r`），不洗掉会让 head.indexOf 全部落空。
    const text = readFileSync(new URL(`../../../data/config/${name}.txt`, import.meta.url).pathname, 'utf8').replace(/\r/g, '');
    const lines = text.split('\n').filter((l) => l.trim());
    const head = (lines[0] ?? '').replace(/^\uFEFF/, '').split('`');
    return { head, rows: lines.slice(2).map((l) => l.split('`')) };
  } catch {
    return { head: [], rows: [] };
  }
}

let _rows: TalentRow[] | null = null;
let _byKey: Map<string, TalentRow> | null = null;

export function talentRows(): TalentRow[] {
  if (_rows) return _rows;
  const { head, rows } = readTable('VocationTalentData');
  const ix = (k: string) => head.indexOf(k);
  const num = (r: string[], k: string) => Number(r[ix(k)]) || 0;
  const list: TalentRow[] = [];
  for (const r of rows) {
    const id = num(r, 'id');
    if (!id) continue;
    list.push({
      realId: num(r, 'realId'),
      id,
      lv: num(r, 'lv'),
      name: String(r[ix('name')] ?? ''),
      profession: num(r, 'profession'),
      ascription: num(r, 'ascription'),
      preTelent: num(r, 'preTelent'),
      preTelentLv: num(r, 'preTelentLv'),
      needPoint: num(r, 'needPoint'),
      maxLv: num(r, 'maxLv'),
      skillId: String(r[ix('skillId')] ?? '').split(/[;,]/).map((s) => s.trim()).filter(Boolean),
      skillEffect: String(r[ix('skillEffect')] ?? '').trim(),
      row: num(r, 'row'),
      col: num(r, 'col'),
      desc: String(r[ix('desc')] ?? '').trim(),
      huchi: String(r[ix('huchi')] ?? '')
        .split(/[;,]/)
        .map((s) => Number(s) || 0)
        .filter((n) => n > 0),
    });
  }
  _rows = list;
  _byKey = new Map(list.map((r) => [`${r.id}:${r.lv}`, r]));
  return list;
}

/** (id, lv) 精确取行；lv 0 按 1 级行（客户端 getSingleTalentDataFromIdAndLv(id, lv||1) 同口径）。 */
export function talentRow(id: number, lv: number): TalentRow | undefined {
  talentRows();
  const at = _byKey!;
  return at.get(`${id}:${Math.max(1, lv)}`);
}

/** 某职业的全部天赋根行（lv=1 那批，一个节点一行）。 */
export function talentRoots(vocation: number): TalentRow[] {
  return talentRows().filter((r) => r.lv === 1 && r.profession === Number(vocation));
}

/** TalentOpenData：某职业的天赋方案（ascription）列表与各自开启等级。 */
export function talentOpenAscriptions(vocation: number): Array<{ ascription: number; openLv: number }> {
  const { head, rows } = readTable('TalentOpenData');
  const ix = (k: string) => head.indexOf(k);
  const row = rows.find((r) => Number(r[ix('vocation')]) === Number(vocation));
  if (!row) return [];
  const sorts = String(row[ix('sort')] ?? '').split(';').map((s) => Number(s) || 0);
  const opens = String(row[ix('openLv')] ?? '').split(';').map((s) => Number(s) || 0);
  return sorts.filter((n) => n > 0).map((a, i) => ({ ascription: a, openLv: Number(opens[i] ?? 1) || 1 }));
}

let _consts: Map<string, number> | null = null;

/** ConstantData 的整数常量（`TalentUnlockLevel`=10、`resetTianfu_Cost`=50）。 */
export function talentConst(key: string, fallback: number): number {
  if (!_consts) {
    _consts = new Map();
    const constText = readFileSync(new URL('../../../data/config/ConstantData.txt', import.meta.url).pathname, 'utf8').replace(/\r/g, '');
    for (const line of constText.split('\n')) {
      const t = line.replace(/^\uFEFF/, '').trim();
      if (!t) continue;
      const [k, v] = t.split('`');
      const n = Number(v);
      if (k && Number.isFinite(n)) _consts.set(k.trim(), n);
    }
  }
  return _consts.get(key) ?? fallback;
}

export const talentUnlockLevel = () => talentConst('TalentUnlockLevel', 10);
export const talentResetMaxCost = () => talentConst('resetTianfu_Cost', 50);

/** 玩家可用的天赋方案（含开启等级判定）。 */
export function talentAscriptionsOf(p: { lv: number; vocation: number }) {
  return talentOpenAscriptions(p.vocation).filter((a) => Number(p.lv) >= a.openLv);
}

/** 默认方案 = TalentOpenData.sort 第一档。 */
export function talentDefaultIndex(p: { vocation: number; talentIndex?: number }): number {
  if (typeof p.talentIndex === 'number' && p.talentIndex > 0) return p.talentIndex;
  const all = talentOpenAscriptions(p.vocation);
  return all.length ? all[0].ascription : 1;
}

type TalentState = { lv: number; talents?: Record<string, number>; talentExtra?: number };

/** 总点数 = 等级 × 1（inferred）+ GM 追加。 */
export function talentPointsTotal(p: TalentState): number {
  return Math.max(0, Math.trunc(Number(p.lv) || 0) * TALENT_POINT_PER_LV) + Math.max(0, Math.trunc(Number(p.talentExtra) || 0));
}

/** 某方案已投入点数（= 该 ascription 下所有节点等级之和，与客户端 getTalentPointFromAscription 同口径）。 */
export function talentSpentIn(p: TalentState & { vocation: number }, ascription: number): number {
  let n = 0;
  for (const r of talentRoots(p.vocation)) {
    if (r.ascription !== ascription) continue;
    n += Math.max(0, Math.trunc(Number(p.talents?.[r.id] ?? 0) || 0));
  }
  return n;
}

/** 全部方案已投入点数（仅用于日志/对账）。 */
export function talentSpentTotal(p: TalentState & { vocation: number }): number {
  let n = 0;
  for (const r of talentRoots(p.vocation)) n += Math.max(0, Math.trunc(Number(p.talents?.[r.id] ?? 0) || 0));
  return n;
}

export function talentLvOf(p: TalentState, id: number): number {
  return Math.max(0, Math.trunc(Number(p.talents?.[id] ?? 0) || 0));
}

/**
 * S2C_4 tag15 `vTalents`：只发**已学**（lv>0）的节点。
 * TalentMsg = {string id, int32 exp, string itemId}，客户端把 `exp` 当等级用（refreshTalentGameData）。
 */
export function talentListOf(p: TalentState & { vocation: number }): Array<{ id: string; exp: number; itemId: string }> {
  const out: Array<{ id: string; exp: number; itemId: string }> = [];
  for (const r of talentRoots(p.vocation)) {
    const lv = talentLvOf(p, r.id);
    if (lv > 0) out.push({ id: String(r.id), exp: lv, itemId: '' });
  }
  return out;
}

export type TalentAddResult = { ok: boolean; reason: string; lv: number; maxLv: number; id: number };

/** 天赋加点（C2S_191 天赋分支）。校验顺序对齐客户端 VocationTalentDlgUI 的按钮放行条件。 */
export function talentAdd(p: TalentState & { vocation: number }, id: number): TalentAddResult {
  const fail = (reason: string, cur = talentLvOf(p, id), maxLv = talentRow(id, 1)?.maxLv ?? 0): TalentAddResult => ({
    ok: false, reason, lv: cur, maxLv, id,
  });
  const root = talentRow(id, 1);
  if (!root) return fail('unknown-talent');
  if (root.profession !== Number(p.vocation)) return fail('vocation-mismatch', talentLvOf(p, id), root.maxLv);
  const cur = talentLvOf(p, id);
  if (cur >= root.maxLv) return fail('max-level', cur, root.maxLv);
  if (!talentRow(id, cur + 1)) return fail('no-next-row', cur, root.maxLv);
  if (Number(p.lv) < talentUnlockLevel()) return fail('level-locked', cur, root.maxLv);
  const at = talentRow(id, cur) as TalentRow;
  if (at.preTelent && talentLvOf(p, at.preTelent) < at.preTelentLv) return fail('pre-talent', cur, root.maxLv);
  if (talentSpentIn(p, at.ascription) < at.needPoint) return fail('need-point', cur, root.maxLv);
  for (const h of at.huchi) if (talentLvOf(p, h) > 0) return fail('huchi', cur, root.maxLv);
  // 余量：与客户端同一条式子（总点数 − 该方案已投入），标 inferred（客户端就是这么判的）。
  if (talentPointsTotal(p) - talentSpentIn(p, at.ascription) <= 0) return fail('no-point', cur, root.maxLv);
  p.talents = p.talents ?? {};
  p.talents[String(id)] = cur + 1;
  return { ok: true, reason: '', lv: cur + 1, maxLv: root.maxLv, id };
}

export type TalentResetResult = { ok: boolean; reason: string; ascription: number; spent: number; cost: number };

/** 天赋方案重置（C2S_192）：按客户端公式扣绑金，把该方案所有节点等级归零。 */
export function talentReset(p: TalentState & { vocation: number; money: number }, ascription: number): TalentResetResult {
  const spent = talentSpentIn(p, ascription);
  const cost = Math.min(2 * Math.max(spent - 20, 0), talentResetMaxCost());
  const money = Number(p.money) || 0;
  const fail = (reason: string): TalentResetResult => ({ ok: false, reason, ascription, spent, cost });
  if (!talentOpenAscriptions(Number(p.vocation)).some((a) => a.ascription === ascription)) return fail('unknown-ascription');
  if (spent <= 0) return fail('nothing-to-reset');
  if (money < cost) return fail('no-money');
  p.money = money - cost;
  for (const r of talentRoots(Number(p.vocation))) {
    if (r.ascription === ascription) p.talents![String(r.id)] = 0;
  }
  return { ok: true, reason: '', ascription, spent, cost };
}

/**
 * 20V：VocationTalentData 中未写入 skillEffect 列的纯被动属性天赋（按表 desc 列提取，表为唯一来源）。
 * 注：主属性转攻强/法强按角色基础四维（combatstat.ts r357 标定：liLiang=31, minJie=18, zhiLi=123）折算，标 inferred。
 */
type PassiveStatFn = (lv: number, out: TalentBonus, base: { liLiang: number; minJie: number; zhiLi: number }) => void;

const addAtkFrom = (k: 'liLiang' | 'minJie', ratePerLv: number): PassiveStatFn =>
  (lv, out, b) => { out.attackStren += Math.round(b[k] * ratePerLv * lv); };
const addMagFrom = (k: 'zhiLi' | 'liLiang', ratePerLv: number): PassiveStatFn =>
  (lv, out, b) => { out.magicStren += Math.round(b[k] * ratePerLv * lv); };

const PASSIVE_STAT_TALENTS: Record<number, PassiveStatFn> = {
  1001: (lv, o) => { o.jiSuRate += 0.01 * lv; },
  1023: addAtkFrom('liLiang', 0.02),
  3001: (lv, o) => { o.geDangRate += 0.01 * lv; o.zhaoJiaRate += 0.01 * lv; },
  3022: addAtkFrom('liLiang', 0.02),
  5003: (lv, o) => { o.mingZhongRate += 0.01 * lv; },
  5012: (lv, o) => { o.jianShangRate -= 0.01 * lv; }, // damagePromote 已在 skillEffect
  5014: (lv, o) => { o.baoJiRate += 0.01 * lv; },
  5018: addMagFrom('zhiLi', 0.02),
  6016: (lv, o) => { o.shanDuoRate += 0.005 * lv; }, // damagePromote 已在 skillEffect
  6020: addMagFrom('zhiLi', 0.02),
  8021: addMagFrom('zhiLi', 0.02),
  9001: (lv, o) => { o.jiSuRate += 0.01 * lv; },
  9021: addMagFrom('zhiLi', 0.02),
  10002: (lv, o) => { o.shanDuoRate += 0.01 * lv; },
  10018: addAtkFrom('minJie', 0.02),
  11002: (lv, o) => { o.shanDuoRate += 0.01 * lv; },
  11019: addAtkFrom('minJie', 0.02),
  13018: addAtkFrom('minJie', 0.02),
  14001: (lv, o) => { o.jianShangRate += 0.005 * lv; },
  14019: addAtkFrom('minJie', 0.02),
  16001: (lv, o) => { o.geDangRate += 0.01 * lv; o.zhaoJiaRate += 0.01 * lv; o.renXingRate += 0.01 * lv; },
  16020: addAtkFrom('liLiang', 0.02),
  17019: addAtkFrom('liLiang', 0.02),
  19001: (lv, o) => { o.jingZhunRate += 0.005 * lv; o.mingZhongRate += 0.005 * lv; },
  19018: addMagFrom('zhiLi', 0.02),
  20001: (lv, o) => { o.jiSuRate += 0.005 * lv; o.baoJiRate += 0.005 * lv; },
  20021: addMagFrom('zhiLi', 0.02),
  21001: (lv, o) => { o.baoJiRate += 0.01 * lv; },
  22001: (lv, o) => { o.zhaoJiaRate += 0.01 * lv; o.shanDuoRate += 0.01 * lv; },
  22010: (lv, o) => { o.renXingRate += 0.02 * lv; },
  22020: addAtkFrom('minJie', 0.02),
  23000: (_lv, o) => { o.baoJiRate += 0.02; },
  23001: (_lv, o) => { o.jiSuRate += 0.03; o.zengShangRate -= 0.4; },
  23022: (lv, o) => { o.zengShangRate += 0.01 * lv; },
  23027: addMagFrom('liLiang', 0.02),
  24001: (lv, o) => { o.jianShangRate += 0.01 * lv; o.hpRate += lv === 1 ? 0.01 : 0.025; },
  24002: (lv, o) => { o.shanDuoRate += 0.01 * lv; o.jiSuRate += 0.01 * lv; },
  24012: (lv, o) => { o.renXingRate += 0.02 * lv; },
  24026: addMagFrom('liLiang', 0.02),
  25005: (lv, o) => { o.zengShangRate += 0.015 * lv; },
  25022: addMagFrom('zhiLi', 0.02),
  26011: (lv, o) => { o.zengShangRate += 0.015 * lv; },
  25019: (_lv, out) => { out.lhzqCapRate = Math.max(out.lhzqCapRate, 0.15); },
  26022: addMagFrom('zhiLi', 0.02),
};

let _buffIdx: BuffTableIndex | null = null;
let _skillIdx: SkillTableIndex | null = null;

function ensureBuffSkillTables(): { buff: BuffTableIndex; skill: SkillTableIndex } {
  if (!_buffIdx) {
    try {
      _buffIdx = buildBuffIndex(readFileSync(new URL('../../../data/config/BuffData.txt', import.meta.url).pathname, 'utf8'));
    } catch {
      _buffIdx = { byId: new Map(), bySkillId: new Map(), byName: new Map(), byEffect: new Map(), byIcon: new Map() };
    }
  }
  if (!_skillIdx) {
    try {
      _skillIdx = buildSkillIndex(readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8'));
    } catch {
      _skillIdx = { byRealId: new Map() };
    }
  }
  return { buff: _buffIdx, skill: _skillIdx };
}

function resolvePoseBuffId(poseName: string, skillIds: string[]): string {
  const { buff, skill } = ensureBuffSkillTables();
  for (const sid of skillIds) {
    const info = resolveSkillBuff(`${sid}001`, buff, skill) ?? resolveExtendedSkillBuff(`${sid}001`, buff, skill);
    if (info?.tId) return info.tId;
  }
  const byNm = buff.byName.get(poseName) ?? [];
  if (byNm.length === 1) return byNm[0].tId;
  return '';
}

/** 26D (TC-009): 对无 skillEffect 且未手写进 PASSIVE_STAT_TALENTS 的行按 desc 通用提取学派增伤与姿态条件增减伤。 */
function applyPassiveDescFallback(row: TalentRow, out: TalentBonus): void {
  const desc = row.desc;
  if (!desc) return;
  const schoolRe = /(暗影|火焰|神圣|自然|冰霜|奥术)伤害增幅提高(\d+(?:\.\d+)?)%/g;
  let sm: RegExpExecArray | null;
  while ((sm = schoolRe.exec(desc)) !== null) {
    const school = sm[1];
    const pct = Number(sm[2]) / 100;
    if (school && Number.isFinite(pct) && pct !== 0) {
      out.schoolDamagePromote[school] = (out.schoolDamagePromote[school] ?? 0) + pct;
    }
  }
  const poseMatch = desc.match(/^([^\s下]+)下额外提供(\d+(?:\.\d+)?)%伤害减免(?:，|,)但造成的伤害额外降低(\d+(?:\.\d+)?)%/);
  if (poseMatch) {
    const poseBuffId = resolvePoseBuffId(poseMatch[1], row.skillId);
    const dr = Number(poseMatch[2]) / 100;
    const dmgDown = Number(poseMatch[3]) / 100;
    if (poseBuffId && (dr || dmgDown)) {
      const mod = (out.conditionalBuffMod[poseBuffId] ??= { jianShangRate: 0, zengShangRate: 0 });
      if (Number.isFinite(dr)) mod.jianShangRate += dr;
      if (Number.isFinite(dmgDown)) mod.zengShangRate -= dmgDown;
    }
  }
}

function ensureSkillMod(skills: Record<string, TalentSkillMod>, sid: string): TalentSkillMod {
  return (skills[sid] ??= {
    ...ZERO_TALENT_SKILL,
    addBuffRandom: [],
    critAddBuff: [],
    critTriggerSkillRandom: [],
  });
}

/** 20V：聚合当前激活天赋方案（talentDefaultIndex）下所有已加点天赋的属性与技能强化。 */
export function computeTalentBonus(
  p: { vocation?: number; talentIndex?: number; talents?: Record<string, number> } | null | undefined,
  baseStats = { liLiang: 31, minJie: 18, zhiLi: 123 },
): TalentBonus {
  if (!p?.talents) return ZERO_TALENT;
  const entries = Object.entries(p.talents).filter(([, v]) => Number(v) > 0);
  if (!entries.length) return ZERO_TALENT;

  const voc = Number(p.vocation) || 1;
  const activeAsc = talentDefaultIndex({ vocation: voc, talentIndex: p.talentIndex });
  const out: TalentBonus = {
    ...ZERO_TALENT,
    skills: {},
    buffEffectPromote: {},
    buffTime: {},
    buffTimePro: {},
    buffSkillFaliWeaken: {},
    conditionalBuffMod: {},
    schoolDamagePromote: {},
  };

  for (const [idStr, lvRaw] of entries) {
    const id = Number(idStr);
    const lv = Math.max(0, Math.trunc(Number(lvRaw) || 0));
    if (!id || lv <= 0) continue;
    const row = talentRow(id, lv);
    if (!row || row.profession !== voc || row.ascription !== activeAsc) continue;

    const passiveFn = PASSIVE_STAT_TALENTS[id];
    if (passiveFn) {
      passiveFn(lv, out, baseStats);
    } else if (!row.skillEffect) {
      applyPassiveDescFallback(row, out);
    }

    if (!row.skillEffect) continue;
    const rowBuffKeys: string[] = [];
    const rowFaliWeaken: Array<{ targetSkillId: string; rate: number }> = [];
    for (const part of row.skillEffect.split(';')) {
      const comma = part.indexOf(',');
      if (comma <= 0) continue;
      const key = part.slice(0, comma).trim();
      const val = part.slice(comma + 1).trim();
      if (key === 'critPromoteSkill') {
        // 26G (TC-011): 同 key 两行 desc 语义相反，必须逐行分流(表为唯一真源，客户端 0 引用):
        // 1009 desc「暴击伤害提高5%」-> critDamagePromote(暴伤);
        // 24011 desc「暴击率提高3%，暴击伤害提高5%」且同行另有 critDamagePromote 列 -> 本 key 进 critPromote(暴率)。
        const [rateStr, idsStr] = val.split('#');
        const rate = Number(rateStr) || 0;
        const toCritRate = /暴击率/.test(row.desc);
        if (rate && idsStr) {
          for (const sid of idsStr.split('|').map((s) => s.trim()).filter(Boolean)) {
            const sm = ensureSkillMod(out.skills, sid);
            if (toCritRate) sm.critPromote += rate;
            else sm.critDamagePromote += rate;
          }
        }
        continue;
      }
      if (key === 'buffEffectPromote') {
        const segs = val.split('#');
        const bKey = (segs[0] ?? '').trim();
        const nums = segs.slice(1).map((s) => Number(s) || 0);
        if (bKey && nums.some((n) => n !== 0)) {
          const arr = (out.buffEffectPromote[bKey] ??= []);
          for (let i = 0; i < nums.length; i += 1) arr[i] = (arr[i] ?? 0) + nums[i];
        }
        continue;
      }
      if (key === 'buffTime') {
        const [bKeyRaw, msRaw] = val.split('#');
        const bKey = (bKeyRaw ?? '').trim();
        const ms = Number(msRaw) || 0;
        if (bKey && Number.isFinite(ms) && ms > 0) out.buffTime[bKey] = ms;
        continue;
      }
      if (key === 'buffTimePro') {
        const [bKeyRaw, msRaw] = val.split('#');
        const bKey = (bKeyRaw ?? '').trim();
        const ms = Number(msRaw) || 0;
        if (bKey && Number.isFinite(ms) && ms !== 0) {
          out.buffTimePro[bKey] = (out.buffTimePro[bKey] ?? 0) + ms;
        }
        continue;
      }
      if (key === 'triggerSkillPromote') {
        const [sidRaw, probRaw] = val.split('#');
        const sid = (sidRaw ?? '').trim();
        const prob = Number(probRaw) || 0;
        if (sid && Number.isFinite(prob) && prob !== 0) {
          ensureSkillMod(out.skills, sid).triggerSkillPromote += prob;
        }
        continue;
      }
      if (key === 'addBuffRandom' || key === 'critAddBuff') {
        const [bKeyRaw, probRaw] = val.split('#');
        const bKey = (bKeyRaw ?? '').trim();
        const prob = Number(probRaw) || 0;
        if (bKey && Number.isFinite(prob) && prob > 0 && row.skillId.length > 0) {
          rowBuffKeys.push(bKey);
          for (const sid of row.skillId) {
            const m = ensureSkillMod(out.skills, sid);
            if (key === 'addBuffRandom') m.addBuffRandom.push({ buffKey: bKey, prob });
            else m.critAddBuff.push({ buffKey: bKey, prob });
          }
        }
        continue;
      }
      if (key === 'skillFaliConsumeWeaken') {
        const [targetSidRaw, rateRaw] = val.split('#');
        const targetSkillId = (targetSidRaw ?? '').trim();
        const rate = Number(rateRaw) || 0;
        if (targetSkillId && Number.isFinite(rate) && rate !== 0) {
          rowFaliWeaken.push({ targetSkillId, rate });
        }
        continue;
      }
      if (key === 'critTriggerSkillRandom') {
        const [probRaw, targetRaw] = val.split('#');
        const prob = Number(probRaw) || 0;
        const targetSkillId = (targetRaw ?? '').trim();
        if (targetSkillId && Number.isFinite(prob) && prob > 0 && row.skillId.length > 0) {
          for (const sid of row.skillId) {
            ensureSkillMod(out.skills, sid).critTriggerSkillRandom.push({ targetSkillId, prob });
          }
        }
        continue;
      }
      const num = Number(val);
      if (!Number.isFinite(num) || num === 0) continue;
      if (row.skillId.length > 0) {
        for (const sid of row.skillId) {
          const m = ensureSkillMod(out.skills, sid);
          if (key === 'damagePromote') m.damagePromote += num;
          else if (key === 'cd') m.cdDeltaMs += num;
          else if (key === 'critPromote') m.critPromote += num;
          else if (key === 'critDamagePromote') m.critDamagePromote += num;
          else if (key === 'curePromote') m.curePromote += num;
          else if (key === 'critCurePromote') m.critCurePromote += num;
          else if (key === 'consumFaliRate') m.consumFaliRate += num;
          else if (key === 'consumNuqi') m.consumNuqi += num;
          else if (key === 'consumNuqiRate') m.consumNuqiRate += num;
          else if (key === 'hitPromote') m.hitPromote += num;
          else if (key === 'targetAdd') m.targetAdd += Math.trunc(num);
          else if (key === 'singingSkillClearDamagePromote') m.singingSkillClearDamagePromote += num;
        }
      } else {
        if (key === 'damagePromote') out.zengShangRate += num;
        else if (key === 'critPromote') out.baoJiRate += num;
      }
    }
    if (rowFaliWeaken.length > 0 && rowBuffKeys.length > 0) {
      for (const bKey of new Set(rowBuffKeys)) {
        const map = (out.buffSkillFaliWeaken[bKey] ??= {});
        for (const fw of rowFaliWeaken) {
          map[fw.targetSkillId] = (map[fw.targetSkillId] ?? 0) + fw.rate;
        }
      }
    }
  }
  return out;
}
