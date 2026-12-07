/**
 * r381 Batch 19Y：地面陷阱类技能的**周期伤害**参数解析（首个消费者 = 圣骑士 60004x 圣焰）。
 *
 * 为什么需要这个文件（19U 诊断 /workspace/.tmp/19u/report.md §B）：
 *   19U 之前 `trappush.ts` 只是台账（"本轮不做周期性伤害结算"），圣焰 60004x 放出去只有施法瞬间
 *   那一次主目标伤害（隔离服实测 +80ms 一帧 S2C_111，此后 5s 零帧），而 SkillData.desc1 写的是
 *   "每秒造成 s1攻击强度+s2 点神圣伤害，持续 3 秒"。
 *
 * 表侧事实（不是猜测，逐列核对过）：
 *   · SkillData 的 `duration` / `interval` 两列在 60004x 全段是**空**的 —— 周期参数只写在 `desc1` 文案里
 *     （"每秒" / "持续3秒"），所以本解析器只能从文案反解，两个值都标 **inferred**；
 *   · 半径/目标数在 TrapData.mainAttrScopePars = `0,1,4,5;yx;15;2;8`（第 3 段 = 半径参数、第 5 段 = 目标上限）；
 *   · 伤害系数在 SkillData.Parameter = `3%;2`（s1 = 攻击强度百分比、s2 = 固定值），与 desc1 的 s1/s2 对应。
 *
 * 半径单位（客户端为准）：client-hot/ThingManager.ts `getAroundThings` 里 `const r=(10*i)**2`，
 *   即半径像素 = 10 × 参数值；而服务端 m.x/m.y 是逻辑格（1 格 = 60px，client-hot/GlobalConfig CELL_WIDTH=60）
 *   ⇒ 服务端半径格 = 10 × 参数 / 60 = 参数 / 6。圣焰 15 ⇒ 2.5 格。
 *
 * 纯函数 + 表缓存，无副作用：可在单测里直接喂表文本。
 */
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);

/** client-hot/GlobalConfig.ts CELL_WIDTH/CELL_HEIGHT = 60（逻辑格 → 像素）。 */
export const CELL_PX = 60;

/**
 * r383 Batch 20C：**线上 C2S_111 的 selfX/releaseX/targetX 是像素，不是逻辑格**。
 *   客户端 SkillNetworkManager.doRequestSkill：`selfX:m.x, selfY:-m.y, releaseX:N.x, releaseY:-N.y`，
 *   m = player.node.position（像素，Y 轴向上为正 ⇒ 取负后服务端见到的 Y 为正像素）。
 *   像素 → 逻辑格 与客户端 ThingUtils.pixesPos2LogicPos 逐字同口径：x=floor(px/60)、y=floor(|py|/60)。
 *   19Y 把像素原样当逻辑格去和怪物 m.x/m.y（格）比距离 ⇒ 6289,1150 vs 怪 105,22 恒不在 2.5 格内（hit=0），
 *   且 S2C_31 的 x/y（ThingTrap.init → setLogicPos，客户端当逻辑格）也是像素 ⇒ 火圈画到 (7890,4050) 格外，永远看不见。
 */
export function pxToCell(px: unknown, py: unknown): { x: number; y: number } {
  return {
    x: Math.floor((Number(px) || 0) / CELL_PX),
    y: Math.floor(Math.abs(Number(py) || 0) / CELL_PX),
  };
}

/** 逻辑格 → 格心像素（client ThingUtils.logicPos2PixesPos：(c+0.5)*60；服务端 Y 取正）。 */
export function cellCenterPx(cx: unknown, cy: unknown): { x: number; y: number } {
  return { x: Math.round(((Number(cx) || 0) + 0.5) * CELL_PX), y: Math.round(((Number(cy) || 0) + 0.5) * CELL_PX) };
}

export interface TrapDotInfo {
  /** 技能 realId（60004001） */
  realId: string;
  /** 基础技能 id（60004），S2C_111 的 skillId 用 realId、客户端按基础 id 查表 */
  baseId: string;
  /** 一跳间隔（ms）。来自 desc1「每秒」⇒ 1000（inferred） */
  intervalMs: number;
  /** 总时长（ms）。来自 desc1「持续N秒」（inferred） */
  durationMs: number;
  /** 半径（逻辑格）。TrapData.mainAttrScopePars 第 3 段 / 6 */
  radiusCells: number;
  /** 半径（像素）= 10 × 第 3 段（client ThingManager.getAroundThings `(10*i)**2`）；判定一律用像素口径 */
  radiusPx: number;
  /** 单跳最多命中目标数（TrapData.mainAttrScopePars 第 5 段） */
  maxTargets: number;
  /** 攻击强度百分比（SkillData.Parameter 的 s1，形如 "3%"） */
  pct: number;
  /** 固定加值（SkillData.Parameter 的 s2） */
  flat: number;
  /** 是否有任何一项来自文案推断（本实现恒 true：interval/duration 表列为空） */
  inferred: boolean;
}

interface Row {
  realId: string;
  id: string;
  desc: string;
  parameter: string;
  interval: string;
  duration: string;
}

let skillRows: Map<string, Row> | null = null;
let trapPars: Map<string, string> | null = null;

function loadSkills(): Map<string, Row> {
  if (skillRows) return skillRows;
  const out = new Map<string, Row>();
  try {
    const lines = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8')
      .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    const head = (lines[0] ?? '').split(SEP).map((x) => x.trim());
    const iReal = head.indexOf('realId');
    const iId = head.indexOf('id');
    const iDesc = head.indexOf('desc1');
    const iDesc0 = head.indexOf('desc');
    const iPar = head.indexOf('Parameter');
    const iIv = head.indexOf('interval');
    const iDu = head.indexOf('duration');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const realId = String(c[iReal] ?? '').trim();
      if (!realId) continue;
      out.set(realId, {
        realId,
        id: String(c[iId] ?? '').trim(),
        desc: String(c[iDesc] ?? '') || String(c[iDesc0] ?? ''),
        parameter: String(c[iPar] ?? '').trim(),
        interval: String(c[iIv] ?? '').trim(),
        duration: String(c[iDu] ?? '').trim(),
      });
    }
  } catch { /* 缺表 ⇒ 空索引，解析恒 null（与 trappush 同口径） */ }
  skillRows = out;
  return out;
}

function loadTrapPars(): Map<string, string> {
  if (trapPars) return trapPars;
  const out = new Map<string, string>();
  try {
    const lines = readFileSync(new URL('../../../data/config/TrapData.txt', import.meta.url).pathname, 'utf8')
      .replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    const head = (lines[0] ?? '').split(SEP).map((x) => x.trim());
    const iId = head.indexOf('id');
    const iPars = head.indexOf('mainAttrScopePars');
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      const id = String(c[iId] ?? '').trim();
      if (!id) continue;
      out.set(id, String(c[iPars] ?? '').trim());
    }
  } catch { /* 缺表 ⇒ 空索引 */ }
  trapPars = out;
  return out;
}

/** 解析 `3%;2` / `0.4%;3` 这类 Parameter 列 → { pct, flat }。 */
export function parseDotParameter(raw: string): { pct: number; flat: number } {
  const parts = String(raw ?? '').split(';');
  const pctRaw = String(parts[0] ?? '').replace('%', '').trim();
  const pct = Number(pctRaw);
  const flat = Number(String(parts[1] ?? '').trim());
  return { pct: Number.isFinite(pct) ? pct : 0, flat: Number.isFinite(flat) ? flat : 0 };
}

/**
 * 从技能文案里反解周期参数（inferred）。返回 null = 不是「每秒 / 持续N秒」型地面伤害。
 * 只在表列 interval/duration 为空时使用；若将来官方补列，优先用列值（见 trapDotInfoOf）。
 */
export function parseDotTiming(desc: string): { intervalMs: number; durationMs: number } | null {
  const s = String(desc ?? '');
  if (!s) return null;
  const perSec = /每秒/.test(s);
  const m = /持续(\d+(?:\.\d+)?)秒/.exec(s);
  if (!perSec || !m) return null;
  const sec = Number(m[1]);
  if (!Number.isFinite(sec) || sec <= 0) return null;
  return { intervalMs: 1000, durationMs: Math.round(sec * 1000) };
}

/**
 * 某次施法的周期伤害参数；不是「地面周期伤害」技能返回 null。
 * 命中条件（三条全中，任一不中就不猜）：① 有 trap+realId 模板；② 文案是「每秒…持续N秒」型；③ Parameter 有 s1/s2。
 */
export function trapDotInfoOf(realId: unknown): TrapDotInfo | null {
  const rid = String(realId ?? '').trim();
  if (!rid) return null;
  const pars = loadTrapPars().get('trap' + rid);
  if (pars === undefined) return null;
  const row = loadSkills().get(rid);
  if (!row) return null;
  // 官方补列优先；两列都空才走文案推断（60004x 现状）
  let intervalMs = 0;
  let durationMs = 0;
  let inferred = false;
  const ivCol = Number(row.interval);
  const duCol = Number(row.duration);
  if (Number.isFinite(ivCol) && ivCol > 0) intervalMs = Math.trunc(ivCol);
  if (Number.isFinite(duCol) && duCol > 0) durationMs = Math.trunc(duCol);
  if (!intervalMs || !durationMs) {
    const t = parseDotTiming(row.desc);
    if (!t) return null;
    intervalMs = intervalMs || t.intervalMs;
    durationMs = durationMs || t.durationMs;
    inferred = true;
  }
  const seg = pars.split(';').map((x) => x.trim());
  const radiusParam = Number(seg[2] ?? 0);
  const maxTargets = Number(seg[4] ?? 0);
  const { pct, flat } = parseDotParameter(row.parameter);
  if (!(radiusParam > 0) || !(maxTargets > 0)) return null;
  return {
    realId: rid,
    baseId: row.id || rid.slice(0, 5),
    intervalMs,
    durationMs,
    radiusCells: radiusParam / 6, // 10×参数 px ÷ 60px/格（client getAroundThings 口径）
    radiusPx: radiusParam * 10,
    maxTargets,
    pct,
    flat,
    inferred,
  };
}

/** 单跳伤害：攻击强度 × s1% + s2（最少 1）。atk 由调用方用真实攻击掷值传入。 */
export function dotTickDamage(atk: number, pct: number, flat: number): number {
  const base = Math.max(0, Number(atk) || 0);
  const dmg = Math.round(base * (Math.max(0, Number(pct) || 0) / 100)) + Math.max(0, Math.round(Number(flat) || 0));
  return Math.max(1, dmg);
}

/** 只给单测用：清掉表缓存。 */
export function dotResetForTest(): void {
  skillRows = null;
  trapPars = null;
}
