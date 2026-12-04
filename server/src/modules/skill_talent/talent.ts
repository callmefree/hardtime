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
  row: number;
  col: number;
  huchi: number[];
};

function readTable(name: string): { head: string[]; rows: string[][] } {
  // CRLF：表头字段名会带尾部 `\r`（如 `openLv\r`），不洗掉会让 head.indexOf 全部落空。
  const text = readFileSync(new URL(`../../../data/config/${name}.txt`, import.meta.url).pathname, 'utf8').replace(/\r/g, '');
  const lines = text.split('\n').filter((l) => l.trim());
  const head = (lines[0] ?? '').replace(/^\uFEFF/, '').split('`');
  return { head, rows: lines.slice(2).map((l) => l.split('`')) };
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
      row: num(r, 'row'),
      col: num(r, 'col'),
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
