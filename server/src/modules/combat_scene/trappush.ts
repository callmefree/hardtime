/**
 * 第 194 轮 M1-a：31 AroundTrap 的陷阱运行期台账。
 *
 * 真实数据源：
 *   TrapData.id 的命名约定 = 'trap' + 技能 realId（例如 trap70008001 ↔ 闪电图腾 70008001），
 *   客户端 SkillNetworkManager.handleTrapSource 也按 'trap'+skillId 取表。
 *   152 行模板中 102 行能命中 SkillData.realId；命中不了的一律不下发（客户端 addTraps 会静默 continue）。
 *
 * 口径：
 *   陷阱只是「在真实施法点出现」的可见实体，本轮不做周期性伤害结算（需要子技能 action/attr 周期驱动）。
 *   台账按地图保存、按 TrapData.delayTime 过期；delayTime<=0 视为不过期（与客户端 lefttime=0 一致）。
 *   同一张图最多保留 64 个，防止长时间挂机累积。
 */
import { wvTrapDelayOf, type WvTrapSpawn } from '../shared/combat/worldview.ts';

export interface TrapRec {
  id: string;
  mapId: string;
  templateId: string;
  ownerId: string;
  skillid: string;
  x: number;
  y: number;
  dir: number;
  /** 0 = 不过期；否则为绝对毫秒时间戳 */
  expireAt: number;
}

const byMap = new Map<string, TrapRec[]>();
let seq = 0;
const MAX_PER_MAP = 64;
/**
 * batch50：官服模板名与 'trap'+skillId 不一致的特例（逐帧实证）。
 * 20022001 暴风雪在官服 f1012 录制里 7 次施法全部下发 S2C_31 templateId='trap2002201'
 * （101.68/235.97/272.46/282.70/299.55/309.77/318.99，skillid=20022001，lefttime='6000'）；
 * TrapData 只有 trap2002200..trap2002210，没有 trap20022001，直接拼名会被 tpAdd 静默丢弃。
 */
const TRAP_TEMPLATE_ALIAS: Record<string, string> = { '20022001': 'trap2002201' };
/** 官服 S2C_31 实测 lefttime（ms）：暴风雪 6000（desc1「6 秒内」6 波）；TrapData.delayTime=0 不携带时长。 */
const TRAP_LIFETIME_MS: Record<string, number> = { '20022001': 6000 };

function mapOf(mapId: unknown): string {
  return String(mapId ?? '').trim();
}

function prune(mapId: string, now = Date.now()): TrapRec[] {
  const arr = byMap.get(mapId) ?? [];
  const live = arr.filter((r) => r.expireAt <= 0 || r.expireAt > now);
  if (live.length !== arr.length) byMap.set(mapId, live);
  return live;
}

/** 模板是否真实存在（'trap'+skillId 命中 TrapData）；不存在返回 null。 */
export function tpTemplateOf(skillId: unknown): string | null {
  const sid = String(skillId ?? '').trim();
  if (!sid) return null;
  const direct = 'trap' + sid;
  if (wvTrapDelayOf(direct) !== null) return direct;
  const alias = TRAP_TEMPLATE_ALIAS[sid];
  return alias && wvTrapDelayOf(alias) !== null ? alias : null;
}

/**
 * 记录一次真实施法产生的陷阱。返回可直接交给 wvAroundTrap 的行；非陷阱技能返回 null。
 * id 每次唯一：客户端 addTraps 对已存在的 id 会直接 continue，只有新 id 才会真正落图。
 */
export function tpAdd(
  mapId: unknown,
  ownerId: unknown,
  skillId: unknown,
  x: unknown,
  y: unknown,
  dir: unknown = 0,
  now = Date.now(),
): WvTrapSpawn | null {
  const map = mapOf(mapId);
  const sid = String(skillId ?? '').trim();
  if (!map || !sid) return null;
  const templateId = tpTemplateOf(sid);
  if (!templateId) return null;
  const delay = wvTrapDelayOf(templateId);
  if (delay === null) return null;
  // batch50：表内 delayTime=0 的技能按官服 S2C_31 实测 lefttime 兜底（20022001=6000ms）。
  const lifetime = TRAP_LIFETIME_MS[sid] ?? (delay > 0 ? delay : 0);
  const arr = prune(map, now);
  const rec: TrapRec = {
    id: 'tr' + (++seq) + '-' + map,
    mapId: map,
    templateId,
    ownerId: String(ownerId ?? ''),
    skillid: sid,
    x: Math.trunc(Number(x) || 0),
    y: Math.trunc(Number(y) || 0),
    dir: Math.trunc(Number(dir) || 0),
    expireAt: lifetime > 0 ? now + Math.trunc(lifetime) : 0,
  };
  arr.push(rec);
  while (arr.length > MAX_PER_MAP) arr.shift();
  byMap.set(map, arr);
  return {
    id: rec.id,
    templateId,
    ownerId: rec.ownerId,
    skillid: sid,
    x: rec.x,
    y: rec.y,
    dir: rec.dir,
    lefttime: Math.max(0, Math.trunc(lifetime)),
  };
}

/** 当前地图还活着的陷阱快照（进图补发用）。 */
export function tpList(mapId: unknown, now = Date.now()): WvTrapSpawn[] {
  const map = mapOf(mapId);
  if (!map) return [];
  return prune(map, now).map((r) => ({
    id: r.id,
    templateId: r.templateId,
    ownerId: r.ownerId,
    skillid: r.skillid,
    x: r.x,
    y: r.y,
    dir: r.dir,
    lefttime: r.expireAt > 0 ? Math.max(0, r.expireAt - now) : 0,
  }));
}

export function tpCount(mapId: unknown, now = Date.now()): number {
  return prune(mapOf(mapId), now).length;
}

/** 只给单测用：清空台账与序号。 */
export function tpResetForTest(): void {
  byMap.clear();
  seq = 0;
}
