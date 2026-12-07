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
}

/** `SkillData.txt` 里一行技能的解析结果（只取本逻辑要用的列）。 */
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
}

export interface BuffTableIndex {
  /** BuffData.skillId → buff（同 id 多行时**首行优先**，与旧实现逐字同口径）。 */
  bySkillId: Map<string, { tId: string; lastTime: number }>;
  /** BuffData.name → 所有同名行（兜底要求恰好 1 行）。 */
  byName: Map<string, BuffRow[]>;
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
}

const SEP = '\u0060';

const cells = (line: string): string[] => line.replace(/\r$/, '').split(SEP);

/** 解析 `BuffData.txt` 全文 → 索引。表头按列名定位（不写死列序）。 */
export function buildBuffIndex(text: string): BuffTableIndex {
  const bySkillId = new Map<string, { tId: string; lastTime: number }>();
  const byName = new Map<string, BuffRow[]>();
  const lines = text.split('\n');
  if (lines.length < 2) return { bySkillId, byName };
  const hdr = cells(lines[0]);
  const iId = hdr.indexOf('id'), iName = hdr.indexOf('name');
  const iSk = hdr.indexOf('skillId'), iLast = hdr.indexOf('lastTime');
  for (let i = 2; i < lines.length; i++) {
    const c = cells(lines[i] ?? '');
    const tId = String(c[iId] ?? '').trim();
    if (!tId) continue;
    const row: BuffRow = {
      tId,
      name: String(c[iName] ?? '').trim(),
      skillId: String(c[iSk] ?? '').trim(),
      lastTime: Number(c[iLast]) || 0,
    };
    // 旧实现：`if (sk && tid && !has(sk)) set(...)` ⇒ 同一 skillId 多行时首行优先。
    if (row.skillId && !bySkillId.has(row.skillId)) bySkillId.set(row.skillId, { tId: row.tId, lastTime: row.lastTime });
    if (row.name) {
      const list = byName.get(row.name);
      if (list) list.push(row);
      else byName.set(row.name, [row]);
    }
  }
  return { bySkillId, byName };
}

/** 解析 `SkillData.txt` 全文 → 索引。表头按列名定位（不写死列序）。 */
export function buildSkillIndex(text: string): SkillTableIndex {
  const byRealId = new Map<string, SkillRow>();
  const lines = text.split('\n');
  if (lines.length < 2) return { byRealId };
  const hdr = cells(lines[0]);
  const iReal = hdr.indexOf('realId'), iName = hdr.indexOf('name');
  const iId = hdr.indexOf('id'), iDur = hdr.indexOf('duration'), iOnly = hdr.indexOf('onlySpell');
  for (let i = 2; i < lines.length; i++) {
    const c = cells(lines[i] ?? '');
    const realId = String(c[iReal] ?? '').trim();
    if (!realId) continue;
    byRealId.set(realId, {
      realId,
      name: String(c[iName] ?? '').trim(),
      baseId: String(c[iId] ?? '').trim(),
      duration: Number(c[iDur]) || 0,
      onlySpell: String(c[iOnly] ?? '').trim() === '1',
    });
  }
  return { byRealId };
}

/**
 * 解析「这次施法该不该带自身 buff」。
 *
 * 查表顺序（第一步与旧实现逐字等价，只有 miss 后才多走一步）：
 *   ① `BuffData.skillId == baseId`（官服 18 个已登记技能，行为不变）；
 *   ② 兜底：`SkillData.name` → `BuffData.name` 唯一同名，且该 buff 行 `skillId` 为空；
 *   ③ 都没有 ⇒ null（保持现状，不臆造 buff）。
 */
export function resolveSkillBuff(castSkillId: string, buff: BuffTableIndex, skill: SkillTableIndex): SkillBuffInfo | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  const sd = skill.byRealId.get(key);
  const baseId = sd?.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  if (!baseId) return null;
  const durationOf = (fallback: number): number => ((sd?.duration ?? 0) > 0 ? sd!.duration : fallback);
  // ① 官服已登记：行为与 19Q 之前逐字一致。
  const direct = buff.bySkillId.get(baseId);
  if (direct) return { tId: direct.tId, baseSkillId: baseId, durationMs: durationOf(direct.lastTime) };
  // ② 同名兜底：只对「自身增益型」技能生效，且同名行必须唯一、未被别的技能登记。
  if (!sd || !sd.onlySpell || !(sd.duration > 0) || !sd.name) return null;
  const hits = buff.byName.get(sd.name) ?? [];
  if (hits.length !== 1) return null;
  const hit = hits[0];
  if (hit.skillId) return null;
  return { tId: hit.tId, baseSkillId: baseId, durationMs: durationOf(hit.lastTime) };
}
