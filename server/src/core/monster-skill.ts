// r385 Batch 20L：副本 Boss 技能表（SkillData 的 24001/24002 蓄力攻击族，官方按「副本简称+老N」逐 Boss 标注）。
//
// 证据（SkillData.txt 原文）：
//   24001002 蓄力攻击扇形（怒焰老1） / 24002002 蓄力攻击圆形（怒焰老2） / 24002003（怒焰老3） / 24002031（怒焰老4）
//   24002004..24001006（哀嚎老1..老8）、24002009..24002012（矿井老1..老7）、24001010..24002018（影牙老1..老7）、
//   24001012..24002019（侏儒老1..老4）、24002020..24002032（沼泽老1..老6）、24002023/24002024/24001017（血色老2..4）、
//   24001020/24002033（大教堂老2/3）。
//
// 副本简称 ↔ 地图 id 的对应依据：FubenConfig.boss 数量与 TuiJianGuaJiData f 图条数逐一相等（4/8/7/7/4/6/4/3），
//   且等级序（10/15/20/25/30/35/40/40）与官方副本线一致：f1001 怒焰、f1002 哀嚎、f1003 矿井、f1004 影牙、
//   f1005 侏儒、f1006 沼泽、f1007 血色、f1008 大教堂。
//   「老N」↔ Boss id 的数字序号（Bs<resId>NNN）：每个 N 都能在 1..bossCount 内一一对应，故按 id 尾号取，不按列顺序。
//   未标注的 Boss（沼泽老5、血色老1、大教堂老1）没有技能行 ⇒ 保持只会普攻，标「待定」。
//
// batch46E：监狱 f1012（MapConfig.resId=2020）官服录制（/workspace/.tmp/prison1215/frames.jsonl）实证：
//   Bs2020001→24001010（扇形）、Bs2020002→24002014（圆形目标）、Bs2020004→24002016（圆形目标）；
//   Bs2020003 全程仅 23001001 普攻（无 24001/24002 技能帧）⇒ 保持只会普攻。
//   三个技能行与影牙 f1004 老1/老2/老4 共用同一 SkillData 行（参数仍按行读取，不另造数值）。
import { readFileSync } from 'node:fs';
import { getMap } from './maps.ts';

const SEP = String.fromCharCode(96);

/** 副本简称（SkillData 注释里的叫法）→ 地图 id。 */
export const DUNGEON_NICK: Record<string, string> = {
  怒焰: 'f1001', 哀嚎: 'f1002', 矿井: 'f1003', 影牙: 'f1004',
  侏儒: 'f1005', 沼泽: 'f1006', 血色: 'f1007', 大教堂: 'f1008',
};

/** batch46E：f1012（resId 2020）Boss 序号 → 官服录制实测 skillId（未列出的 Boss 无技能，保持普攻）。 */
export const F1012_BOSS_SKILL: Record<number, string> = {
  1: '24001010',
  2: '24002014',
  4: '24002016',
};

/** 22E-2：客户端 1 码 = 10px（SkillBossYuJingEffect/SkillControl/SkillManager），1 格 = 60px（GlobalConfig/ThingUtils）⇒ 1 格 = 6 码。 */
export const YARDS_PER_CELL = 6;

export type SkillShape = 'sector' | 'circle';

export interface BossSkill {
  /** SkillData.realId（帧里的 skillId） */
  skillId: string;
  name: string;
  /** 释放点：self=施法者脚下（扇形/圆形自身），target=当前仇恨目标（releaseRule=1） */
  releaseAt: 'self' | 'target';
  shape: SkillShape;
  /** 作用半径（格）：mainAttrScopePars 第 3 段（码）÷ YARDS_PER_CELL(6)（24001=20/6≈3.33 / 24002=12/6=2） */
  radius: number;
  /** 扇形半角（度）——sx2 的角度参数未在表里展开，按 60° 本地设计值（inferred） */
  halfAngle: number;
  /** 施法读条（ms）：SkillData.castingTime（2400x = 3000） */
  castMs: number;
  /** 两次释放间隔（ms）：desc1「每隔 N 秒」优先，缺省用 SkillData.cd */
  cdMs: number;
  /** 施法距离（格）：SkillData.distance（码）÷ YARDS_PER_CELL(6)（10/6≈1.67 / 25/6≈4.17） */
  distance: number;
  /** 伤害倍率（%）：desc1「造成攻击力 N% 的伤害」 */
  damagePct: number;
  /** SkillData.txt 行号（证据锚点） */
  line: number;
  desc1: string;
}

let cache: Map<string, BossSkill> | null = null;
let cacheById: Map<string, BossSkill> | null = null;

function buildCache(): Map<string, BossSkill> {
  const out = new Map<string, BossSkill>();
  if (cache) return cache;
  cache = out;
  cacheById = new Map();
  let raw = '';
  try { raw = readFileSync(new URL('../../data/config/SkillData.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); } catch { return out; }
  const lines = raw.split('\n');
  const head = (lines[0] ?? '').split(SEP);
  const col = (n: string) => head.indexOf(n);
  const iReal = col('realId');
  const iName = col('name');
  const iCast = col('castingTime');
  const iDist = col('distance');
  const iCd = col('cd');
  const iPars = col('mainAttrScopePars');
  const iDesc = col('desc1');
  for (let i = 2; i < lines.length; i++) {
    const c = lines[i].split(SEP);
    const real = String(c[iReal] ?? '').trim();
    if (!/^2400[123]/.test(real)) continue;
    const name = String(c[iName] ?? '').trim();
    const tag = name.match(/（([^）]+)）\s*$/)?.[1] ?? '';
    if (/废弃/.test(tag)) continue;
    const hit = tag.match(/^(怒焰|哀嚎|矿井|影牙|侏儒|沼泽|血色|大教堂)(?:老)?(\d+)$/);
    if (!hit) continue;
    const mapId = DUNGEON_NICK[hit[1]];
    const idx = Number(hit[2]);
    if (!mapId || !(idx >= 1)) continue;
    const desc1 = String(c[iDesc] ?? '').trim();
    const pars = String(c[iPars] ?? '').split(';');
    const radius = (Number(pars[2]) || 10) / YARDS_PER_CELL;
    const interval = Number(desc1.match(/每隔(\d+)秒/)?.[1] ?? 0);
    const pct = Number(desc1.match(/造成攻击力(\d+)%/)?.[1] ?? 0);
    const shape: SkillShape = /扇形/.test(name) ? 'sector' : 'circle';
    const releaseAt: 'self' | 'target' = /自身/.test(name) ? 'self' : (/目标/.test(name) ? 'target' : (String(c[col('releaseRule')] ?? '') === '1' ? 'target' : 'self'));
    const skill: BossSkill = {
      skillId: real,
      name,
      releaseAt,
      shape,
      radius,
      halfAngle: 60,
      castMs: Number(c[iCast]) || 3000,
      cdMs: interval > 0 ? interval * 1000 : (Number(c[iCd]) || 12000),
      distance: (Number(c[iDist]) || 10) / YARDS_PER_CELL,
      damagePct: pct > 0 ? pct : 100,
      line: i + 1,
      desc1,
    };
    out.set(mapId + '#' + idx, skill);
    cacheById!.set(real, skill);
  }
  return out;
}

/** 地图 id → 归一化副本家族 id（S_f1001/fmj1001 → f1001；团本 T_* 返回 ''，技能走 25xxx 族，本批未接）。 */
export function dungeonFamilyOf(mapId: string): string {
  const id = String(mapId ?? '');
  if (/^T_(sy)?f/i.test(id)) return '';
  const m = id.match(/^(?:S_)?(?:fmj|f)(\d{4})$/i);
  if (!m) return '';
  const fid = 'f' + m[1];
  // batch46E：f1012 监狱是单独一族（Boss 技能不按「影牙老N」名称映射，见 F1012_BOSS_SKILL）。
  if (fid === 'f1012') return fid;
  return DUNGEON_NICK ? (Object.values(DUNGEON_NICK).includes(fid) ? fid : '') : '';
}

/** Boss 是否属于该副本家族（Bs<resId>NNN ↔ MapConfig.resId），并返回序号。 */
export function bossIndexOf(mapId: string, tId: string): number {
  const fam = dungeonFamilyOf(mapId);
  if (!fam) return 0;
  const resId = Number(getMap(fam)?.resId ?? 0);
  const m = String(tId ?? '').match(/^(?:S_|Dmj_)?Bs(\d{4})(\d{3})$/);
  if (!m) return 0;
  if (Number(m[1]) !== resId) return 0;
  return Number(m[2]) || 0;
}

/** 该副本该 Boss 的官方技能；查不到返回 null（保持普攻）。 */
export function bossSkillFor(mapId: string, tId: string): BossSkill | null {
  const fam = dungeonFamilyOf(mapId);
  const idx = bossIndexOf(mapId, tId);
  if (!fam || !idx) return null;
  if (fam === 'f1012') {
    // 只认官服录制里实际出现过的 Boss/技能；未出现技能帧的 Bs2020003 返回 null。
    const sid = F1012_BOSS_SKILL[idx];
    if (!sid) return null;
    buildCache();
    return cacheById?.get(sid) ?? null;
  }
  return buildCache().get(fam + '#' + idx) ?? null;
}

/** 纯函数：扇形/圆形命中筛选（origin=释放点格坐标，dirRad=朝向弧度，0=+x）。 */
export function skillTargets<T extends { x: number; y: number }>(
  shape: SkillShape, radius: number, halfAngleDeg: number,
  origin: { x: number; y: number }, dirRad: number, candidates: T[], selfId?: string,
): T[] {
  const out: T[] = [];
  for (const c of candidates) {
    if (selfId && String((c as unknown as { id?: string }).id ?? '') === selfId) continue;
    const dx = c.x - origin.x;
    const dy = c.y - origin.y;
    const d = Math.hypot(dx, dy);
    if (d > radius) continue;
    if (shape === 'sector' && d > 0) {
      let diff = Math.abs(Math.atan2(dy, dx) - dirRad);
      while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      if (diff > (halfAngleDeg * Math.PI) / 180) continue;
    }
    out.push(c);
  }
  return out;
}