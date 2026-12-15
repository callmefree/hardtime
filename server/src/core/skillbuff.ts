/** 技能 → 自身 buff 的解析（r379 Batch 19Q）。
 *
 * 背景（/workspace/.tmp/19m2/report.md §④）：`skillBuffInfo()` 只用 `BuffData.skillId` 反查 buff id。
 * 官服 `BuffData.txt` 里 `skillId` 列**只登记了 18 个基础技能 id**（20005/20006/…/80013），
 * 圣骑士的 `60002 神圣祝福` / `60003 王者圣印` 两行虽然存在（`sszf` / `wzsy`，`lastTime=120000`），
 * 但 `skillId` 列为空 ⇒ 反查 miss ⇒ 返回 null ⇒ **一条 S2C_112 都不发**。
 * 客户端 `SkillManager.onBuffSkillUsed`（client-hot offset 5763–6432）只靠 S2C_112 写 `buffSkillId`，
 * 拿不到帧 ⇒ `buffSkillCanUse()` 恒 true ⇒ 自动战斗按 CD 重放（实测 3.045s / 10s，官服 121s）。
 *
 * 兜底口径（严格受限，宁可不猜）：`BuffData.skillId` 查不到时，按 `SkillData.name` → `BuffData.name`
 * **唯一同名**才命中。要求同时满足：
 *   ① 该技能 `onlySpell=1 && duration>0`（= 官服语义上的「自身增益」，与 19M 报告的 201 条候选集同口径）；
 *   ② 该 buff 行的 `skillId` 为空（非空说明它是**别的技能**登记的 buff，按名字借过来会串味）；
 *   ③ 同名 buff 行**恰好 1 条**（多同名 6 条 / 无同名 116 条一律不处理，见报告清单）。
 *
 * 帧形照官服 `20261124-s1` 的 20005001/20007001（`captures/official/…/frames-decoded.jsonl` #1/#5/#16）：
 *   add:    {layer:1, uuid, tId, letfTime:"120100", type:0, skillId:"60002", releaserId, skillUUID:"60002001", skillEffectId:""}
 *   remove: {layer:1, uuid, tId, type:1, skillId:"60002", releaserId, skillUUID:"60002001", skillEffectId:""}
 * 即 `skillId` = **基础 id**（客户端 `getSkill()` 拿它当 `skillInfo` 的 key，见报告 §⑧）、
 * `skillUUID` = realId、`letfTime` = duration+100。字段形态由既有 `pushBuff()` 产出，本模块只负责
 * 「该不该有 buff、是哪个 tId、时长多少」。
 */

import type { TalentBonus } from './bonus.ts';

/** `BuffData.txt` 里一行 buff 的解析结果（只取本逻辑要用的列）。 */
export interface BuffRow {
  /** BuffData.id（客户端 buffData 的 key，如 `sszf`）。 */
  tId: string;
  /** BuffData.name（如 `神圣祝福`），用于同名兜底。 */
  name: string;
  /** BuffData.skillId（官方只登记了 18 个基础技能 id，多数为空）。 */
  skillId: string;
  /** BuffData.lastTime（毫秒，-1 = 永久）。 */
  lastTime: number;
  /** BuffData.buffEffect（分号分段、逗号分列；首列是**技能/特效资源 id**，见 resolveSkillBuff ②）。 */
  buffEffect: string;
  /** BuffData.icon（绝大多数是 `id` 或 `技能id_a`；少数规范行直接写技能基础 id，见 resolveSkillBuff ②）。 */
  icon: string;
  /** BuffData.causeType（0 = 增益 / 1 = 减益，缺失默认 '0'）。 */
  causeType: string;
  /** BuffData.buffSkill（触发后客户端自动施放优先的技能 id，如 emzh='100014'）。 */
  buffSkill: string;
  /** BuffData.channel（同 channel buff 互斥，如 sqsPose）。 */
  channel: string;
  /** BuffData.counter（26K TC-027：1=计时器型续放刷新，0=叠层型）。 */
  counter: number;
  /** BuffData.count（叠层上限，默认 1；<=0 无上限）。 */
  count: number;
  /** BuffData.disperseIndex（-1 不可驱散，1/2 为可驱散等级，缺失默认 -1）。 */
  disperseIndex: number;
  /** BuffData.deleteMode（全表恒 0；非 0 时按通用移除模式处理）。 */
  deleteMode: number;
  /** BuffData.cBuffType（2/3 时 pars 控制位钳制上限 ∞，见 BuffManager）。 */
  cBuffType: number;
  /** BuffData.pars 原始串（BUFFTAG 位掩码，逗号分隔）。 */
  parsRaw: string;
  /** BuffData.pars 解析结果。 */
  pars: BuffPars;
}

/** `SkillData.txt` 里一行技能的解析结果（只取本逻辑要用的列）。 */
/** BuffData.pars 位掩码（client-hot-486/Const.ts BUFFTAG 顺序）。 */
export interface BuffPars {
  move: number; attack: number; yincang: number; yinchang: number;
  freeze: number; skill: number; color: number; effect: number;
  fly: number; headEffect: number;
}

export const ZERO_BUFF_PARS: BuffPars = { move: 0, attack: 0, yincang: 0, yinchang: 0, freeze: 0, skill: 0, color: 0, effect: 0, fly: 0, headEffect: 0 };

/** 解析 BuffData.pars（逗号分隔数值串；空/缺失 ⇒ 全 0）。 */
export function parseBuffPars(raw: string): BuffPars {
  const s = String(raw ?? '').trim();
  if (!s) return { ...ZERO_BUFF_PARS };
  const v = s.split(',').map((x) => { const n = Number(String(x).trim()); return Number.isFinite(n) ? n : 0; });
  const at = (i: number) => (i < v.length ? v[i] : 0);
  return { move: at(0), attack: at(1), yincang: at(2), yinchang: at(3), freeze: at(4), skill: at(5), color: at(6), effect: at(7), fly: at(8), headEffect: at(9) };
}

export interface SkillRow {
  /** SkillData.realId（如 `60002001`，即 C2S_111 的 skillId）。 */
  realId: string;
  /** SkillData.name（如 `神圣祝福`）。 */
  name: string;
  /** SkillData.id（基础 id，如 `60002`）。 */
  baseId: string;
  /** SkillData.duration（毫秒，0 = 无持续时间）。 */
  duration: number;
  /** SkillData.onlySpell（1 = 自身增益型施法，客户端据此写 buffSkillId）。 */
  onlySpell: boolean;
  /** SkillData.skillPosition（如 `增益` / `群体 增益` / `单体 持续`）：② 只对含「增益」的技能开，避免 DoT 串味。 */
  skillPosition: string;
  /** SkillData.needTarget（1 = 需要目标）。 */
  needTarget: boolean;
  /** SkillData.vocation（职业 id）。 */
  vocation: number;
  /** SkillData.Parameter（分号分隔的技能参数列表）。 */
  parameter: string;
  /** SkillData.desc1（技能说明文案，含 s1/s2 语义，用于治疗/友方技能识别）。 */
  desc1: string;
  /** SkillData.mainAttrScope（如 T0/T1/T2/T3/T4/T5）。 */
  mainAttrScope: string;
  /** 26D (TC-006): T2/T3/T4/T5 从 mainAttrScopePars 第 5 段提取的基础目标数上限（0 = 未配置）。 */
  baseTargetMax: number;
  /** 26D (TC-009): 从 SkillData.desc1 提取的伤害学派（暗影/火焰/神圣/自然/冰霜/奥术/物理）。 */
  dmgSchool: string;
  /** 26L (TC-028): SkillData.mainAttrScopePars 原文 + 通用形状解析（jx/sx/yx，单位=码）。 */
  scopeParsRaw: string;
  scopeShape: string;
  scopeLenYards: number;
  scopeWidthYards: number;
  scopeSort: string;
  scopeSortDesc: boolean;
  /** 26L (TC-028): SkillData.distance（码；1码=10px，1格=60px ⇒ 格=码/6）。 */
  distanceYards: number;
  /** 26L: SkillData.skillType（0=普通攻击 NORMAL_ATK，Const.ts SkillType）。 */
  skillType: number;
  /** 26L (TC-029): releaseRule（1=释放点取目标位置，SkillNetworkManager.doRequestSkill）。 */
  releaseRule: number;
  /** 26L (TC-029) 登记字段：targetRule/breakSkill/crossBlock/delayHit/interval/controlSkill/energyDamage/subSkillType。
   *  客户端逐字段取证分类见 batch26l 报告：均为展示/表现/无引用，本批只解析登记、不接结算（解析便于后续抓包接线）。 */
  subSkillType: number;
  targetRule: number;
  breakSkill: boolean;
  crossBlock: number;
  delayHit: boolean;
  intervalMs: number;
  controlSkill: boolean;
  energyDamage: number;
}

export interface BuffTableIndex {
  /** 26C：BuffData.id → buff 行（触发型 buff 按 tId 查 lastTime / buffSkill）。 */
  byId: Map<string, BuffRow>;
  /** BuffData.skillId → buff（同 id 多行时**首行优先**，与旧实现逐字同口径）。 */
  bySkillId: Map<string, { tId: string; lastTime: number }>;
  /** BuffData.name → 所有同名行（兜底要求恰好 1 行）。 */
  byName: Map<string, BuffRow[]>;
  /** BuffData.buffEffect 首列（= 技能基础 id，如 xiejiashu 的 `100002,0,1,2,0`）→ 关联 buff 行。 */
  byEffect: Map<string, BuffRow[]>;
  /** BuffData.icon **逐字等于**技能基础 id（如 zryj_dly 的 `90002`）→ 关联 buff 行。 */
  byIcon: Map<string, BuffRow[]>;
}

export interface SkillTableIndex {
  /** SkillData.realId → 技能行。 */
  byRealId: Map<string, SkillRow>;
}

/** `skillBuffInfo()` 的返回值（调用方据此推 S2C_112）。 */
export interface SkillBuffInfo {
  /** BuffData.id，进 S2C_112 的 `tId`。 */
  tId: string;
  /** 基础技能 id（`SkillData.id`），进 S2C_112 的 `skillId`（**不是** realId）。 */
  baseSkillId: string;
  /** buff 时长（毫秒）；调用方 +100 作为 `letfTime`，与官服 120100 对齐。 */
  durationMs: number;
  /** true = `onlySpell=1 && duration>0`，即**自身增益型**施法（与伤害技能区分，调用方据此决定是否发帧）。 */
  selfBuff: boolean;
}

const SEP = '\u0060';

const cells = (line: string): string[] => line.replace(/\r$/, '').split(SEP);

/** 解析 `BuffData.txt` 全文 → 索引。表头按列名定位（不写死列序）。 */
export function buildBuffIndex(text: string): BuffTableIndex {
  const byId = new Map<string, BuffRow>();
  const bySkillId = new Map<string, { tId: string; lastTime: number }>();
  const byName = new Map<string, BuffRow[]>();
  const byEffect = new Map<string, BuffRow[]>();
  const byIcon = new Map<string, BuffRow[]>();
  const lines = text.split('\n');
  if (lines.length < 2) return { byId, bySkillId, byName, byEffect, byIcon };
  const hdr = cells(lines[0]);
  const iId = hdr.indexOf('id'), iName = hdr.indexOf('name');
  const iSk = hdr.indexOf('skillId'), iLast = hdr.indexOf('lastTime');
  const iEff = hdr.indexOf('buffEffect');
  const iIcon = hdr.indexOf('icon');
  const iCause = hdr.indexOf('causeType');
  const iBuffSkill = hdr.indexOf('buffSkill');
  const iChannel = hdr.indexOf('channel');
  const iCounter = hdr.indexOf('counter'), iCount = hdr.indexOf('count');
  const iDisp = hdr.indexOf('disperseIndex'), iDel = hdr.indexOf('deleteMode');
  const iCb = hdr.indexOf('cBuffType'), iPars = hdr.indexOf('pars');
  for (let i = 2; i < lines.length; i++) {
    const c = cells(lines[i] ?? '');
    const tId = String(c[iId] ?? '').trim();
    if (!tId) continue;
    const row: BuffRow = {
      tId,
      name: String(c[iName] ?? '').trim(),
      skillId: String(c[iSk] ?? '').trim(),
      lastTime: Number(c[iLast]) || 0,
      buffEffect: String(c[iEff] ?? '').trim(),
      icon: String(c[iIcon] ?? '').trim(),
      causeType: iCause >= 0 ? String(c[iCause] ?? '0').trim() || '0' : '0',
      buffSkill: iBuffSkill >= 0 ? String(c[iBuffSkill] ?? '').trim() : '',
      channel: iChannel >= 0 ? String(c[iChannel] ?? '').trim() : '',
      counter: iCounter >= 0 && Number.isFinite(Number(c[iCounter])) ? Math.trunc(Number(c[iCounter])) : 0,
      count: iCount >= 0 && String(c[iCount] ?? '').trim() !== '' && Number.isFinite(Number(c[iCount])) ? Math.trunc(Number(c[iCount])) : 1,
      disperseIndex: iDisp >= 0 && String(c[iDisp] ?? '').trim() !== '' && Number.isFinite(Number(c[iDisp])) ? Math.trunc(Number(c[iDisp])) : -1,
      deleteMode: iDel >= 0 && Number.isFinite(Number(c[iDel])) ? Math.trunc(Number(c[iDel])) : 0,
      cBuffType: iCb >= 0 && String(c[iCb] ?? '').trim() !== '' && Number.isFinite(Number(c[iCb])) ? Math.trunc(Number(c[iCb])) : 0,
      parsRaw: iPars >= 0 ? String(c[iPars] ?? '').trim() : '',
      pars: parseBuffPars(iPars >= 0 ? String(c[iPars] ?? '') : ''),
    };
    if (!byId.has(tId)) byId.set(tId, row);
    // 旧实现：`if (sk && tid && !has(sk)) set(...)` ⇒ 同一 skillId 多行时首行优先。
    if (row.skillId && !bySkillId.has(row.skillId)) bySkillId.set(row.skillId, { tId: row.tId, lastTime: row.lastTime });
    if (row.name) {
      const list = byName.get(row.name);
      if (list) list.push(row);
      else byName.set(row.name, [row]);
    }
    // buffEffect 首列 = 效果资源 id，规范表里与技能基础 id 同源（xiejiashu 的 100002、zrwqsm 的 70002…）。
    for (const seg of row.buffEffect.split(';')) {
      const head = String(seg).split(',')[0].trim();
      if (!head || head === '0') continue;
      const list = byEffect.get(head);
      if (list) list.push(row);
      else byEffect.set(head, [row]);
    }
    if (row.icon) {
      const list = byIcon.get(row.icon);
      if (list) list.push(row);
      else byIcon.set(row.icon, [row]);
    }
  }
  return { byId, bySkillId, byName, byEffect, byIcon };
}

/**
 * 26L (TC-028): 通用范围形状解析 —— SkillData/TrapData.mainAttrScopePars（Skill 与 Trap 共用同一形状码）。
 * 客户端真源：SkillControl.getRangeTarget("jx"->getRectangeThings / "sx"->getSectorThings / "yx"->getAroundThings) +
 *  ThingManager 三函数；单位：参数是「码」（getAroundThings `(10*i)**2`，1码=10px；1格=60px ⇒ 格=码/6）。
 * mainAttrScopePars 五段以 `;` 分隔：[0]=类别位（如 0,1,4,5） [1]=形状码 [2]=长度/半径(码，jx 为 长,宽) [3]=排序码 [4]=上限,排序次位。
 * sx2/sx3/txy 与 T23 多峰形位移点不在客户端 getRangeTarget 分派内（无引用），本批只登记形状码、scopeContains 恒不接（见报告）。
 */
export const YARDS_PER_CELL_SCOPE = 6;
export const SECTOR_HALF_ANGLE_DEG = 30;
export const DIR_STEP: ReadonlyArray<{ x: number; y: number }> = [
  { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 }, { x: 1, y: 1 },
  { x: 0, y: 1 }, { x: -1, y: 1 }, { x: -1, y: 0 }, { x: -1, y: -1 },
];

export interface ScopePars {
  raw: string;
  /** 第1段类别位原文（如 `0,1,4,5`）。 */
  kindRaw: string;
  shape: string;
  /** jx/sx/yx 的长度或半径（码）；非数值形状段为 0。 */
  lenYards: number;
  /** jx 宽度（码）；其余 0。 */
  widthYards: number;
  halfWidthYards: number;
  /** 半径（格）= lenYards/6（yx 半径 / sx 長 / jx 長同口径，均为码→格）。 */
  radiusCells: number;
  sort: string;
  sortDesc: boolean;
  maxTargets: number;
}

export function parseScopePars(raw: string): ScopePars {
  const s = String(raw ?? '').trim();
  const seg = s ? s.split(';').map((x) => x.trim()) : [];
  const kindRaw = seg[0] ?? '';
  const shape = seg[1] ?? '';
  const seg2 = String(seg[2] ?? '').split(',').map((x) => x.trim());
  const lenYards = shape === 'yx' || shape === 'sx' || shape === 'sx2' || shape === 'sx3' || shape === 'jx' ? (Number(seg2[0]) || 0) : 0;
  const widthYards = shape === 'jx' ? (Number(seg2[1]) || 0) : 0;
  const sort = String(seg[3] ?? '');
  const seg4 = String(seg[4] ?? '').split(',').map((x) => x.trim());
  return {
    raw: s, kindRaw, shape, lenYards, widthYards,
    halfWidthYards: shape === 'jx' ? Math.ceil(widthYards / 2) : 0,
    radiusCells: lenYards / YARDS_PER_CELL_SCOPE,
    sort, sortDesc: seg4[1] === '1',
    maxTargets: Math.trunc(Number(seg4[0]) || 0),
  };
}

/** 26L (TC-028): 通用形状判定（格坐标）。origin=释放点格心，pt=目标格心，dir=八方向 idx（ThingConst）。
 *  - yx：欧氏距 <= 半径(码/6)；sx：投影 in [0,len码] 且偏角<=30°（client getSectorThings 默认半角）；
 *  - jx：投影 in [0,len码] 且横距 < 半宽码（client getRectangeThings：`Math.abs(...)<10*g`，g=ceil(s/2)）；
 *  - 其余形状码（sx2/sx3/txy/数值点集）：客户端 getRangeTarget 不分派 ⇒ 恒 false 由调用方决定是否接（本批不接）。 */
export function scopeContains(p: ScopePars, origin: { x: number; y: number }, pt: { x: number; y: number }, dir: number): boolean {
  const step = DIR_STEP[((Math.trunc(Number(dir)) || 0) % 8 + 8) % 8]!;
  const dx = pt.x - origin.x;
  const dy = pt.y - origin.y;
  // 逻辑格 Y 向下为正、像素 Y 向上为正：客户端 sx 用 (n - a.y)，sxrot 等价于逻辑 dy 取负。统一转像素向：py = -dy。
  const py = -dy;
  const px = dx;
  const projCells = step.x * px + step.y * py;
  const distCells = Math.hypot(dx, dy);
  if (p.shape === 'yx') {
    return p.radiusCells > 0 && distCells <= p.radiusCells + 1e-9;
  }
  if (p.shape === 'sx') {
    if (!(p.lenYards > 0)) return false;
    if (projCells < 0 || projCells * YARDS_PER_CELL_SCOPE > p.lenYards + 1e-9) return false;
    if (distCells <= 0) return true;
    const ux = px / distCells; const uy = py / distCells;
    const norm = Math.hypot(step.x, step.y) || 1;
    const cos = (ux * step.x + uy * step.y) / norm;
    return cos >= Math.cos((SECTOR_HALF_ANGLE_DEG * Math.PI) / 180) - 1e-9;
  }
  if (p.shape === 'jx') {
    if (!(p.lenYards > 0) || !(p.halfWidthYards >= 0)) return false;
    if (projCells < 0 || projCells * YARDS_PER_CELL_SCOPE > p.lenYards + 1e-9) return false;
    const crossCells = Math.abs(step.x * py - step.y * px) / (Math.hypot(step.x, step.y) || 1);
    // client 原文严格小于：横距(码) < 半宽(码)。半宽为 0 时同轴命中需横距=0 已被 < 排除 —— 表内 jx 宽恒>0。
    return crossCells * YARDS_PER_CELL_SCOPE < p.halfWidthYards - 1e-9 || (p.halfWidthYards === 0 && crossCells * YARDS_PER_CELL_SCOPE <= 0);
  }
  return false;
}

/** 解析 `SkillData.txt` 全文 → 索引。表头按列名定位（不写死列序）。 */
export function buildSkillIndex(text: string): SkillTableIndex {
  const byRealId = new Map<string, SkillRow>();
  const lines = text.split('\n');
  if (lines.length < 2) return { byRealId };
  const hdr = cells(lines[0]);
  const iReal = hdr.indexOf('realId'), iName = hdr.indexOf('name');
  const iId = hdr.indexOf('id'), iDur = hdr.indexOf('duration'), iOnly = hdr.indexOf('onlySpell');
  const iPos = hdr.indexOf('skillPosition');
  const iNeed = hdr.indexOf('needTarget'), iVoc = hdr.indexOf('vocation'), iPar = hdr.indexOf('Parameter');
  const iScope = hdr.indexOf('mainAttrScope'), iScopePars = hdr.indexOf('mainAttrScopePars'), iDesc1 = hdr.indexOf('desc1');
  const iDist = hdr.indexOf('distance'), iSkillType = hdr.indexOf('skillType'), iRelRule = hdr.indexOf('releaseRule');
  const iSub = hdr.indexOf('subSkillType'), iTgtRule = hdr.indexOf('targetRule'), iBrk = hdr.indexOf('breakSkill');
  const iCross = hdr.indexOf('crossBlock'), iDelay = hdr.indexOf('delayHit'), iIv = hdr.indexOf('interval');
  const iCtrl = hdr.indexOf('controlSkill'), iEnergy = hdr.indexOf('energyDamage');
  const numAt = (c: string[], i: number) => (i >= 0 && String(c[i] ?? '').trim() !== '' && Number.isFinite(Number(c[i])) ? Number(c[i]) : 0);
  for (let i = 2; i < lines.length; i++) {
    const c = cells(lines[i] ?? '');
    const realId = String(c[iReal] ?? '').trim();
    if (!realId) continue;
    const mainAttrScope = iScope >= 0 ? String(c[iScope] ?? '').trim() : '';
    const scopePars = iScopePars >= 0 ? String(c[iScopePars] ?? '').trim() : '';
    let baseTargetMax = 0;
    if ((mainAttrScope === 'T2' || mainAttrScope === 'T3' || mainAttrScope === 'T4' || mainAttrScope === 'T5') && scopePars) {
      const seg4 = scopePars.split(';')[4] ?? '';
      const g = Math.trunc(Number(seg4.split(',')[0]) || 0);
      if (g > 0) baseTargetMax = g;
    }
    const desc1 = iDesc1 >= 0 ? String(c[iDesc1] ?? '') : '';
    const schoolMatch = desc1.match(/(暗影|火焰|神圣|自然|冰霜|奥术|物理)伤害/);
    byRealId.set(realId, {
      realId,
      name: String(c[iName] ?? '').trim(),
      baseId: String(c[iId] ?? '').trim(),
      duration: Number(c[iDur]) || 0,
      onlySpell: String(c[iOnly] ?? '').trim() === '1',
      skillPosition: String(c[iPos] ?? '').trim(),
      needTarget: iNeed >= 0 ? String(c[iNeed] ?? '').trim() === '1' : false,
      vocation: iVoc >= 0 ? Number(c[iVoc]) || 0 : 0,
      parameter: iPar >= 0 ? String(c[iPar] ?? '').trim() : '',
      desc1,
      mainAttrScope,
      baseTargetMax,
      dmgSchool: schoolMatch ? schoolMatch[1] : '',
      scopeParsRaw: scopePars,
      scopeShape: parseScopePars(scopePars).shape,
      scopeLenYards: parseScopePars(scopePars).lenYards,
      scopeWidthYards: parseScopePars(scopePars).widthYards,
      scopeSort: parseScopePars(scopePars).sort,
      scopeSortDesc: parseScopePars(scopePars).sortDesc,
      distanceYards: numAt(c, iDist),
      skillType: Math.trunc(numAt(c, iSkillType)),
      releaseRule: Math.trunc(numAt(c, iRelRule)),
      subSkillType: Math.trunc(numAt(c, iSub)),
      targetRule: Math.trunc(numAt(c, iTgtRule)),
      breakSkill: Math.trunc(numAt(c, iBrk)) === 1,
      crossBlock: Math.trunc(numAt(c, iCross)),
      delayHit: Math.trunc(numAt(c, iDelay)) === 1,
      intervalMs: Math.trunc(numAt(c, iIv)),
      controlSkill: Math.trunc(numAt(c, iCtrl)) === 1,
      energyDamage: Math.trunc(numAt(c, iEnergy)),
    });
  }
  return { byRealId };
}

/**
 * 解析「这次施法该不该带自身 buff」。
 *
 * 查表顺序（第一步与旧实现逐字等价，只有 miss 后才多走一步；r399 Batch 21E 加 ②）：
 *   ① `BuffData.skillId == baseId`（官服 18 个已登记技能，行为不变）；
 *   ② 表关联：`BuffData.buffEffect` 首列 == baseId（如 `xiejiashu` 的 `100002,0,1,2,0`、`zrwqsm` 的 `70002`）。
 *      多行命中时只取「lastTime 与技能 duration 相等」的唯一一行，否则视为歧义不猜；
 *   ③ 名字兜底（19Q）：`SkillData.name` → `BuffData.name` 唯一同名，且该 buff 行 `skillId` 为空；
 *   ④ 都没有 ⇒ null（保持现状，不臆造 buff）。
 *
 * 为什么 ② 必须排在 ③ 前：名字兜底只解决「表里名字恰好一致」的 9 个 base id，术士 100002 邪甲术
 * 能命中纯属巧合，其它职业（涂毒 tudu/rtudu 两条同名、自然武器 70002 叫「自然武器-萨满」）全靠名字就全灭。
 * 官服表里**唯一**稳定的关联是 BuffData.buffEffect 首列 = 技能基础 id，列值不依赖命名。
 */
export function resolveSkillBuff(castSkillId: string, buff: BuffTableIndex, skill: SkillTableIndex): SkillBuffInfo | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  const baseId = sd?.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  if (!baseId) return null;
  const durationOf = (fallback: number): number => ((sd?.duration ?? 0) > 0 ? sd!.duration : fallback);
  /** `onlySpell=1 && duration>0` ⇒ 自身增益型（调用方据此对「带怪物目标」的施法也发帧）。 */
  const selfBuff = !!(sd && sd.onlySpell && sd.duration > 0);
  // ① 官服已登记：行为与 19Q 之前逐字一致。
  const direct = buff.bySkillId.get(baseId);
  if (direct) return { tId: direct.tId, baseSkillId: baseId, durationMs: durationOf(direct.lastTime), selfBuff };
  if (!sd || !sd.onlySpell || !(sd.duration > 0) || !sd.name) return null;
  // ② 只对 skillPosition 含「增益」的技能开（= 官服语义的自身/群体增益）。单体持续/流血 DoT 不开，
  //    否则 30021 暗影噬魂会因为某条神器 buff 的 buffEffect 首列恰好是 30021 被借走（19Q 棘轮实测串味）。
  const gainType = sd.skillPosition.includes('增益');
  // ② 表关联（不看名字）：buffEffect 首列 == baseId。多行命中时只接受「时长与技能 duration 相等」的唯一一行。
  const linked = buff.byEffect.get(baseId) ?? [];
  const iconLinked = buff.byIcon.get(baseId) ?? [];
  // ②a icon 逐字等于技能 id（规范行：zryj_dly `90002`），唯一命中即接受。
  if (gainType && !linked.length && iconLinked.length === 1) {
    return { tId: iconLinked[0].tId, baseSkillId: baseId, durationMs: durationOf(iconLinked[0].lastTime), selfBuff };
  }
  if (gainType && linked.length === 1) return { tId: linked[0].tId, baseSkillId: baseId, durationMs: durationOf(linked[0].lastTime), selfBuff };
  if (gainType && linked.length > 1) {
    const sameDur = linked.filter((b) => b.lastTime === sd.duration);
    if (sameDur.length === 1) return { tId: sameDur[0].tId, baseSkillId: baseId, durationMs: durationOf(sameDur[0].lastTime), selfBuff };
    return null;
  }
  // ③ 同名兜底：同名行必须唯一、未被别的技能登记。
  const hits = buff.byName.get(sd.name) ?? [];
  if (hits.length !== 1) return null;
  const hit = hits[0];
  if (hit.skillId) return null;
  return { tId: hit.tId, baseSkillId: baseId, durationMs: durationOf(hit.lastTime), selfBuff };
}

/**
 * 26B：解析防御/减伤/护盾/光环/姿态类技能对应的自身 buff（不改变 `resolveSkillBuff` 的 19Q/21E 棘轮）。
 * 仅处理职业 1..10 的技能（排除 99xxx TBC 特殊技能及纯 DoT/控制），过滤掉敌方减益与 `_qs` 怪物副本行。
 */
export function resolveExtendedSkillBuff(castSkillId: string, buff: BuffTableIndex, skill: SkillTableIndex): SkillBuffInfo | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  if (!sd || !sd.name || sd.duration === 0) return null;
  const baseId = sd.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  if (!baseId || baseId.startsWith('99')) return null;
  if (sd.vocation && (sd.vocation < 1 || sd.vocation > 10)) return null;

  const isBuffPos = /增益|减伤|生存|护盾|姿态|变形|免疫/.test(sd.skillPosition);
  // 永久自身持续姿态（duration < 0 且不需要目标，如 60006 正义怒火 / 60024 神圣意志）同样放行
  const isSelfSustained = sd.skillPosition === '单体 持续' && !sd.needTarget && (!sd.onlySpell || sd.duration < 0);
  if (!isBuffPos && !isSelfSustained) return null;

  const allow = (b: BuffRow) => b.causeType === '0' && !b.tId.endsWith('_qs');
  const byEff = (buff.byEffect.get(baseId) ?? []).filter(allow);
  const byIc = (buff.byIcon.get(baseId) ?? []).filter(allow);
  const byNm = (buff.byName.get(sd.name) ?? []).filter((b) => !b.skillId && allow(b));

  let picked: BuffRow | null = null;
  if (byEff.length === 1) picked = byEff[0];
  else if (byEff.length > 1) {
    const same = byEff.filter((b) => b.lastTime === sd.duration);
    if (same.length === 1) picked = same[0];
  }
  if (!picked && byIc.length === 1) picked = byIc[0];
  if (!picked && byNm.length === 1) picked = byNm[0];
  if (!picked) return null;

  const durationMs = sd.duration < 0 ? -1 : (sd.duration > 0 ? sd.duration : picked.lastTime);
  const selfBuff = !!(sd.onlySpell || !sd.needTarget);
  return { tId: picked.tId, baseSkillId: baseId, durationMs, selfBuff };
}

/**
 * 26B (TC-003)：按施法者天赋计算 buff 实际时长。
 * - 永久 buff (`< 0`) 保持 `-1`；
 * - `buffTime[tId]`（天赋触发 buff 的明确时长）覆盖基础时长；
 * - `buffTimePro[tId]` 在其基础上叠加延长毫秒数。
 */
export function applyBuffDurationTalent(
  baseDurationMs: number,
  tId: string,
  tb?: Pick<TalentBonus, 'buffTime' | 'buffTimePro'> | null,
): number {
  if (baseDurationMs < 0) return -1;
  let dur = baseDurationMs;
  if (tb) {
    const override = Number(tb.buffTime?.[tId] ?? 0);
    if (Number.isFinite(override) && override > 0) dur = override;
    const delta = Number(tb.buffTimePro?.[tId] ?? 0);
    if (Number.isFinite(delta) && delta !== 0) dur = Math.max(0, dur + delta);
  }
  return dur;
}

/** 计算 buff 下发 wireMs 与计时器 timerMs（永久 buff 保持 -1）。 */
export function buffWireTimings(
  baseDurationMs: number,
  tId: string,
  tb: Pick<TalentBonus, 'buffTime' | 'buffTimePro'> | null | undefined,
  timeScale: number,
): { wireMs: number; timerMs: number } {
  const effMs = applyBuffDurationTalent(baseDurationMs, tId, tb);
  const wireMs = effMs < 0 ? -1 : (effMs > 0 ? effMs + 100 : 120100);
  const timerMs = wireMs < 0 ? -1 : Math.max(200, Math.round(wireMs / timeScale));
  return { wireMs, timerMs };
}

/** 解析 `SkillData.Parameter`（如 `2%;2%` / `1%;20` / `25%;10`）为数值数组，百分号自动除以 100。 */
export function parseSkillParams(raw: string): number[] {
  const s = String(raw ?? '').trim();
  if (!s) return [];
  return s.split(';').map((seg) => {
    const t = seg.trim();
    if (!t) return 0;
    if (t.endsWith('%')) {
      const n = Number(t.slice(0, -1).trim());
      return Number.isFinite(n) ? n / 100 : 0;
    }
    const n = Number(t);
    return Number.isFinite(n) ? n : 0;
  });
}

/** 友方直接治疗技能解析结果（Batch 46C）。 */
export interface SkillHealInfo {
  /** 恢复量基数：desc1 写「攻击强度」→ attack（面板 key16）；「法术强度」→ spell（面板 key17）。 */
  stat: 'attack' | 'spell';
  /** s1（Parameter 第 1 段，百分号已转小数）。 */
  pct: number;
  /** s2（Parameter 第 2 段固定值）。 */
  flat: number;
  /** T3/T5 群体/范围技能（targetList 可含多个友方）。 */
  group: boolean;
  /** 证据等级：table = 仅 SkillData 表内数值（Parameter/desc1），未有官服未满血样本可反解系数。 */
  evidence: 'table';
}

/**
 * Batch 46C：识别「瞬发直接治疗」技能并给出表内系数。
 * 只接 SkillData 里 mainAttrScope ∈ T3/T5、needTarget=0、desc1 明确「恢复/回复…生命」的技能；
 * 文案含持续/每 N 秒/增益状态/总计/触发条件（生命值小于 X% 时）的 HoT/治疗石/护盾类不在此直接结算，
 * 返回 null（登记缺口，不猜数值）。
 *
 * 证据：f1012 官服 60005001 神光术 S2C_111 actor.curHp 1917→1917（上限）/ 1878→1917 等，只证明
 * 「治疗会更新目标 curHp 且封顶 maxHp」；该样本每次被治疗目标都已到/接近满血，无法反解系数。
 * 因此系数直接取 SkillData.Parameter（神光术 lv1 = 10%;20；治疗术 lv1 = 10%;20；圣光普照 lv1 =
 * 12.8%;40），基数按 desc1 的「攻击强度/法术强度」对应面板 key16/key17 —— 表内证据，非拍脑袋。
 */
export function resolveSkillHeal(castSkillId: string, skill: SkillTableIndex): SkillHealInfo | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  if (!sd) return null;
  if (sd.mainAttrScope !== 'T3' && sd.mainAttrScope !== 'T5') return null;
  if (sd.needTarget) return null;
  const desc = String(sd.desc1 ?? '');
  if (!desc || !/恢复|回复/.test(desc) || !/生命/.test(desc)) return null;
  // HoT / 持续治疗 / 条件触发（治疗石）/ 护盾不是瞬发直接治疗：不在这里猜，登记缺口。
  if (/持续|每\s*\d+\s*秒|增益状态|总计|小于|低于|护盾|吸收/.test(desc)) return null;
  let stat: 'attack' | 'spell' | null = null;
  if (desc.includes('攻击强度')) stat = 'attack';
  else if (desc.includes('法术强度')) stat = 'spell';
  if (!stat) return null;
  const params = parseSkillParams(sd.parameter);
  const pct = Number(params[0] ?? 0);
  const flat = Number(params[1] ?? 0);
  if (!(pct > 0)) return null;
  return { stat, pct, flat, group: sd.mainAttrScope === 'T3', evidence: 'table' };
}

/** 26K TC-027：通用叠层结算。counter=1 计时器型 ⇒ 单条刷新（层恒 1，与官服抓包一致）；
 *  其余 ⇒ 层数 +1 并按 count 封顶（count<=0 无上限）。纯函数，不读表。 */
export function applyBuffStack(counter: number, curLayers: number, count: number): { layers: number; refresh: boolean } {
  if (counter === 1) return { layers: 1, refresh: true };
  const cur = Number.isFinite(curLayers) ? Math.max(0, Math.trunc(curLayers)) : 0;
  const cap = Number.isFinite(count) ? Math.trunc(count) : 1;
  const next = cur + 1;
  return { layers: cap > 0 ? Math.min(next, cap) : next, refresh: false };
}

/** 26K TC-027：通用驱散选择。按 causeType（0 增益/1 减益）与 disperseIndex 等级（-1 锁定永不入选）
 *  选出可驱散条目（保持入参顺序）；level<=0 表示不驱散。纯函数，不读表。 */
export function disperseBuffs<T extends { tId: string }>(
  entries: Iterable<T>,
  rowOf: (tId: string) => { causeType?: string; disperseIndex?: number } | undefined | null,
  causeType: 0 | 1,
  level: number,
): T[] {
  if (!(level > 0)) return [];
  const want = String(causeType);
  const out: T[] = [];
  for (const e of entries) {
    const r = e ? rowOf(e.tId) : undefined;
    if (!r) continue;
    const di = Number(r.disperseIndex);
    if (!Number.isFinite(di) || di < 1 || di > level) continue;
    if (String(r.causeType ?? '0') !== want) continue;
    out.push(e);
  }
  return out;
}

export interface ActiveBuffEntry {
  tId: string;
  baseSkillId?: string;
  skillUUID?: string;
  /** S2C_112.releaserId：buff 施加者（默认=目标自身；友方技能给队友/伙伴时是施法者 id）。 */
  releaserId?: string;
  until: number;
  /** 26K TC-027：当前叠层数（counter 型恒 1，叠层型 1..count）；缺失视为 1。 */
  layers?: number;
}

export interface BuffStatBonus {
  jianShangRate: number;
  zengShangRate: number;
  baoJiRate: number;
  critDamagePromote: number;
  jiSuRate: number;
  geDangRate: number;
  shanDuoRate: number;
  mingZhongRate: number;
  jingZhunRate: number;
  defenseRate: number;
  defenseFlat: number;
  attackStrenRate: number;
  magicStrenRate: number;
}

export const ZERO_BUFF_BONUS: BuffStatBonus = {
  jianShangRate: 0,
  zengShangRate: 0,
  baoJiRate: 0,
  critDamagePromote: 0,
  jiSuRate: 0,
  geDangRate: 0,
  shanDuoRate: 0,
  mingZhongRate: 0,
  jingZhunRate: 0,
  defenseRate: 0,
  defenseFlat: 0,
  attackStrenRate: 0,
  magicStrenRate: 0,
};

type BuffRuleFn = (p: number[], promo: number[], out: BuffStatBonus, tb?: TalentBonus | null) => void;

const pAt = (p: number[], i: number, def = 0) => (Number.isFinite(p[i]) ? p[i] : def);
const prAt = (pr: number[], i: number) => (Number.isFinite(pr[i]) ? pr[i] : 0);

const BUFF_STAT_RULES: Record<string, BuffRuleFn> = {
  ryhj: (p, pr, o) => { o.baoJiRate += pAt(p, 0, 0.02) * (1 + prAt(pr, 0)); },
  bhghxg: (p, pr, o) => { o.jianShangRate += pAt(p, 0, 0.01) * (1 + prAt(pr, 0)); },
  jdghxg: (p, pr, o) => {
    const mul = 1 + prAt(pr, 0);
    o.mingZhongRate += pAt(p, 0, 0.005) * mul;
    o.jingZhunRate += pAt(p, 1, 0.005) * mul;
    o.jiSuRate += prAt(pr, 2);
  },
  wle: (p, pr, o) => {
    o.jianShangRate += pAt(p, 0, 0.2) + prAt(pr, 0);
    o.zengShangRate += prAt(pr, 2);
    o.baoJiRate += prAt(pr, 3);
  },
  bumiejuexin_ss: (p, pr, o) => { o.jianShangRate += pAt(p, 0, 0.25) + prAt(pr, 0); },
  shengdun: (p, _pr, o) => { o.geDangRate += pAt(p, 0, 1); },
  dunpaiGedang: (p, _pr, o) => { o.geDangRate += pAt(p, 0, 1); },
  shanbi: (p, pr, o) => { o.shanDuoRate += pAt(p, 0, 0.15); o.jianShangRate += prAt(pr, 1); },
  ranshao: (p, _pr, o, tb) => {
    o.baoJiRate += pAt(p, 0, 0.3);
    o.jiSuRate += prAt(tb?.buffEffectPromote?.rszh ?? [], 0);
  },
  ayxt: (p, _pr, o, tb) => {
    o.zengShangRate += pAt(p, 0, 0.15);
    o.jiSuRate += prAt(tb?.buffEffectPromote?.qhayxt ?? [], 0);
  },
  zrwqsm: (_p, pr, o) => { o.baoJiRate += prAt(pr, 1); o.critDamagePromote += prAt(pr, 2); },
  wzsy: (_p, _pr, o, tb) => { o.attackStrenRate += prAt(tb?.buffEffectPromote?.zhsy ?? [], 0); },
  zryj_dly: (p, pr, o) => {
    o.defenseRate += pAt(p, 0, 0.02) * (1 + prAt(pr, 0));
    o.zengShangRate += pAt(p, 1, 0.01) * (1 + prAt(pr, 1));
    o.jianShangRate += pAt(p, 2, 0.005) * (1 + prAt(pr, 2));
  },
  yhpf_dly: (p, pr, o) => {
    o.defenseRate += pAt(p, 0, 0.05);
    o.jianShangRate += pAt(p, 1, 0.1) + prAt(pr, 0) + prAt(pr, 3);
    o.shanDuoRate += prAt(pr, 2);
  },
  xxt_dly: (p, pr, o) => {
    o.jianShangRate += pAt(p, 0, 0.1) + prAt(pr, 1);
    o.zengShangRate -= pAt(p, 1, 0.1) + prAt(pr, 4);
    o.shanDuoRate += pAt(p, 2, 0.05) + prAt(pr, 2);
  },
  lbxt_dly: (p, pr, o) => {
    o.zengShangRate += pAt(p, 0, 0.02) + prAt(pr, 1);
    o.critDamagePromote += prAt(pr, 3);
  },
  zrxt_dly: (p, pr, o) => {
    o.jiSuRate += pAt(p, 0, 0.03) + prAt(pr, 1);
    o.zengShangRate += pAt(p, 1, 0.05) + prAt(pr, 0);
  },
  huntingForm: (p, pr, o) => {
    o.zengShangRate += pAt(p, 0, 0.05) + prAt(pr, 1);
    o.jiSuRate += pAt(p, 1, 0.05) + prAt(pr, 3);
  },
  evilEnergyForm: (p, pr, o) => {
    o.jianShangRate += pAt(p, 0, 0.1) + prAt(pr, 1);
    o.zengShangRate -= pAt(p, 1, 0.1) + prAt(pr, 2);
  },
  fightPose: (p, _pr, o) => { o.zengShangRate += pAt(p, 0, 0.05); },
  scbn: (p, _pr, o) => { o.jianShangRate += pAt(p, 0, 0.2); },
  dnhtsm: (p, _pr, o) => { o.jianShangRate += pAt(p, 0, 0.2); },
  stsm: (_p, pr, o) => { o.baoJiRate += prAt(pr, 2); },
  eMoBianXing: (p, pr, o) => { o.baoJiRate += pAt(p, 2, 0.1) + prAt(pr, 2); },
  sysh: (_p, pr, o) => { o.critDamagePromote += prAt(pr, 3); },
  kb_Bear_dly: (_p, pr, o) => { o.baoJiRate += prAt(pr, 0); },
  sjs: (p, pr, o) => { if (prAt(pr, 0) > 0) o.defenseFlat += Math.round(pAt(p, 0, 105) * prAt(pr, 0)); },
  xlzh: (p, _pr, o, tb) => {
    const promo = prAt(tb?.buffEffectPromote?.xlzh ?? [], 0);
    if (promo > 0) o.defenseFlat += Math.round(pAt(p, 0, 105) * promo);
  },
  // 26C (TC-002/TC-005): addBuffRandom / critAddBuff 触发的增益 buff 效果
  lllb: (_p, pr, o) => { o.jianShangRate += prAt(pr, 0); },
  mrjl: (_p, pr, o) => { o.jiSuRate += prAt(pr, 0); },
  // inferred: 16016 lumang / 26018 qhhj_ss 原义为目标增减伤，当前无怪物 debuff 表，近似挂入己方减伤/增伤通道
  lumang: (_p, pr, o) => { o.jianShangRate += prAt(pr, 0); },
  qhhj_ss: (_p, pr, o) => { o.zengShangRate += prAt(pr, 0); },
  jili: (_p, pr, o) => { o.geDangRate += prAt(pr, 0); },
  qhtlgj: (_p, pr, o) => { o.jianShangRate += prAt(pr, 0); },
  ycjf: (_p, pr, o) => { o.zengShangRate += prAt(pr, 0); },
  kyms_dly: (_p, pr, o) => { o.jianShangRate += prAt(pr, 0); },
  // 26D (TC-009): 圣骑士持续姿态（60006 正义怒火 / 60024 神圣意志）
  zynhPose: (p, _pr, o) => {
    o.zengShangRate -= pAt(p, 0, 0.1);
    o.jianShangRate += pAt(p, 1, 0.1);
  },
  ssyzPose: (p, _pr, o) => { o.zengShangRate += pAt(p, 0, 0.03); },
};

export function hasBuffStatRule(tId: string): boolean {
  return Object.prototype.hasOwnProperty.call(BUFF_STAT_RULES, tId);
}

/** 26B：汇总玩家当前所有有效 buff 经天赋 `buffEffectPromote` 放大后的实时属性与战斗加成。 */
export function computeActiveBuffBonus(
  activeBuffs: Iterable<ActiveBuffEntry>,
  tb: TalentBonus | null | undefined,
  skillIdx: SkillTableIndex | null | undefined,
  now = Date.now(),
): BuffStatBonus {
  const out: BuffStatBonus = { ...ZERO_BUFF_BONUS };
  const seen = new Set<string>();
  for (const b of activeBuffs) {
    if (!b || !b.tId || b.until <= now || seen.has(b.tId)) continue;
    seen.add(b.tId);
    const rule = BUFF_STAT_RULES[b.tId];
    const cond = tb?.conditionalBuffMod?.[b.tId];
    if (!rule && !cond) continue;
    if (rule) {
      const realId = b.skillUUID || (b.baseSkillId ? `${b.baseSkillId}001` : '');
      const sr = realId && skillIdx ? skillIdx.byRealId.get(realId) : undefined;
      const params = sr ? parseSkillParams(sr.parameter) : [];
      const promo = tb?.buffEffectPromote?.[b.tId] ?? [];
      rule(params, promo, out, tb);
    }
    if (cond) {
      out.jianShangRate += cond.jianShangRate;
      out.zengShangRate += cond.zengShangRate;
    }
  }
  return out;
}

let buffBonusHook: ((ctx: unknown) => BuffStatBonus) | null = null;

/** 启动时注入玩家活跃 buff 加成取值器（index.ts 绑定）；传 null 可卸下（单测隔离）。 */
export function setBuffBonusHook(fn: ((ctx: unknown) => BuffStatBonus) | null): void {
  buffBonusHook = fn;
}

export function activeBuffBonusOf(ctx: unknown): BuffStatBonus {
  if (!ctx || !buffBonusHook) return ZERO_BUFF_BONUS;
  try {
    const b = buffBonusHook(ctx);
    return b && Number.isFinite(b.jianShangRate) ? b : ZERO_BUFF_BONUS;
  } catch {
    return ZERO_BUFF_BONUS;
  }
}
