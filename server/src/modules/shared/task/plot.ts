/**
 * 第 260 轮：主线剧情战斗（jq1001「剧情诺克蒂丝」）。
 *
 * 起因（第 259 轮取证）：文档长期写「1395 缺主线对白表 ⇒ 条件在仓库外」，实测不成立 ——
 *   - `PoltData.txt` 有 18 行主线对白（id 10000–10017，列 id|headIcon|name|stage|text|sound|bgImg|playTime|isSkip）；
 *   - `PoltConstantData.txt` 有血线→对白映射（列 eventId|blood|dialogueId|skillId）：
 *       10003 0.6 → 10009 / 10004 0.4 → 10010 / 10005 0.2 → 10011;10012；
 *   - 客户端 `client-hot/PlotMainUI.ts` 的 `showFightDialogue2(str)` 只认 10009/10010/10011 三个**字符串**，
 *     而它的 stage1→stage2 分支走的是客户端本地 `showFightDialogue`（switch 已把 10009–10011 排除），
 *     所以这三档血线对白**只能由服务端 S2C_1395 推**；
 *   - 真正的第一道门是 `S2C_3.lookPlot`（`gamepb.proto:75 int32 lookPlot = 19`）：客户端 LoadingUI/MainManager
 *     判 `lookPlot != 1` 才进 PlotMainUI，服务端从没下发过该字段 ⇒ 剧情 UI 永不打开。
 *
 * 本模块只做「配置真读 + 纯函数判定」，不含任何下发逻辑，便于单测：
 *   1. `plotSteps()`   —— PoltConstantData 的血线阶梯（按 blood 降序，blood<1）；
 *   2. `plotCrossed()` —— 从 prev 血线掉到 cur 血线时，应当推哪些对白（左开右闭，避免重复/漏推）；
 *   3. `plotBossOf()`  —— FubenConfig 的 `boss` 列（jq1001 → Xs_Bs000001，官方数据）；
 *   4. `plotSpawns()`  —— jq1001 的刷怪点。**坐标属本地设计值·非官方还原**：仓库里没有任何 jq1001 的
 *      刷怪点配置（`TuiJianGuaJiData.txt` / `MonsterPointData.txt` 都不含 jq1001，`FubenBossConfig.txt`
 *      也没有 jq1001 行），所以只能取 `MapConfig.inPoints`（官方落点 88,43）沿 +y 偏移一个格距放剧本 BOSS；
 *      依据 = MapConfig 的官方落点 + FubenConfig 的官方 BOSS id，偏移量是自设计值。
 */
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CONFIG = (name: string): URL => new URL('../../../../data/config/' + name, import.meta.url);

/** 剧本 BOSS 地图（MapConfig.txt:157 / FubenConfig.txt:130 都存在）。 */
export const PLOT_MAP = 'jq1001';
/** 本地设计值·非官方还原：剧本 BOSS 相对 MapConfig.inPoints 的 y 偏移（格）。 */
export const PLOT_BOSS_OFFSET_Y = 4;
export const PLOT_BOSS_RESPAWN_SEC = 0;

function rows(name: string): string[][] {
  let text = '';
  try {
    text = readFileSync(CONFIG(name), 'utf8');
  } catch {
    return [];
  }
  return text
    .split(/\r?\n/)
    .filter((l) => l.length > 0)
    .map((l) => l.split(SEP));
}

function table(name: string): Array<Record<string, string>> {
  const rs = rows(name);
  if (rs.length < 3) return [];
  const head = rs[0];
  return rs.slice(2).map((cols) => {
    const o: Record<string, string> = {};
    head.forEach((h, i) => (o[h] = cols[i] ?? ''));
    return o;
  });
}

export interface PlotLine {
  eventId: string;
  blood: number;
  /** PoltConstantData.dialogueId 是 array; 列，形如 "10011;10012" ⇒ 逐条拆开，保持原顺序。 */
  dialogues: string[];
  skill: string;
}

export interface PlotStep {
  blood: number;
  dialogues: string[];
  skill: string;
}

let lineCache: PlotLine[] | null = null;

/** PoltConstantData 全部行（含 0.99/0.9/0.8 三档；这些 id 客户端只走本地 showFightDialogue，服务端推了也会被静默丢弃）。 */
export function plotLines(): PlotLine[] {
  if (lineCache) return lineCache;
  lineCache = table('PoltConstantData.txt').map((r) => ({
    eventId: String(r.eventId ?? ''),
    blood: Number(r.blood ?? 1),
    dialogues: String(r.dialogueId ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean),
    skill: String(r.skillId ?? '').trim(),
  }));
  return lineCache;
}

/** 血线阶梯：按 blood 降序，剔除 blood>=1 的无效行（0.99/0.9/0.8 保留，它们也是真实血线）。 */
export function plotSteps(): PlotStep[] {
  return plotLines()
    .filter((l) => Number.isFinite(l.blood) && l.blood > 0 && l.blood < 1)
    .sort((a, b) => b.blood - a.blood)
    .map((l) => ({ blood: l.blood, dialogues: l.dialogues.slice(), skill: l.skill }));
}

/**
 * 从 prev 血线掉到 cur 血线，需要下发的对白（左开右闭：cur <= blood < prev）。
 * 用严格不等式是为了「同一血线只推一次」——服务端只需记住上次推到的血线。
 */
export function plotCrossed(prev: number, cur: number): string[] {
  const out: string[] = [];
  for (const s of plotSteps()) {
    if (s.blood < prev && s.blood >= cur) out.push(...s.dialogues);
  }
  return out;
}

/** 首次进入战斗（prev 视为 1.0）时，只要 cur<1 就该推的对白。 */
export function plotCrossedFromFull(cur: number): string[] {
  return plotCrossed(1, cur);
}

/** FubenConfig 的 boss 列（官方剧本 BOSS；找不到返回空串）。 */
export function plotBossOf(mapId: string): string {
  const r = table('FubenConfig.txt').find((x) => String(x.id ?? '') === mapId);
  return String(r?.boss ?? '').trim();
}

/** MapConfig 的 inPoints 列（"88,43"）。 */
export function plotInPoint(mapId: string): { x: number; y: number } | null {
  const r = table('MapConfig.txt').find((x) => String(x.id ?? '') === mapId);
  const pts = String(r?.inPoints ?? '').trim();
  if (!pts) return null;
  const [xs, ys] = pts.split(',');
  const x = Number(xs);
  const y = Number(ys);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

export interface PlotSpawn {
  tId: string;
  x: number;
  y: number;
  respawnSec: number;
}

/**
 * jq1001 的刷怪点：只放 FubenConfig.boss 这一个剧本 BOSS，坐标 = MapConfig.inPoints + (0, PLOT_BOSS_OFFSET_Y)。
 * 仓库里没有 jq1001 的官方刷怪点，故坐标是本地设计值·非官方还原（BOSS id 与落点是官方数据）。
 */
export function plotSpawns(mapId: string): PlotSpawn[] {
  if (mapId !== PLOT_MAP) return [];
  const boss = plotBossOf(mapId);
  const at = plotInPoint(mapId);
  if (!boss || !at) return [];
  return [{ tId: boss, x: at.x, y: at.y + PLOT_BOSS_OFFSET_Y, respawnSec: PLOT_BOSS_RESPAWN_SEC }];
}

/**
 * 剧本战斗时间轴（本地设计值·非官方还原）。
 *
 * 官方开场剧情 `jq1001` 的 BOSS 诺克蒂丝（Xs_Bs000001）是 MonsterData 的真实行：lv75 / maxHP 90000 /
 * minAttack 1367，而刚建号的玩家只有约 100 HP、攻击力两位数 —— 用真实数值对打，玩家 1 秒内必死，
 * 血线对白（0.6/0.4/0.2 → 10009/10010/10011）永远走不到，S2C_1392（结局框）也就永远不触发。
 * 仓库里没有任何「剧情模式战力修正」的配置（PoltConstantData 只有 eventId|blood|dialogueId|skillId），
 * 故这里采用「剧本血线驱动」：玩家真实攻击照常扣血，但每隔一段时间服务端把 BOSS 血量压到下一档剧本血线，
 * 保证过场必然推进到结局。时间点与档位是自设计值，BOSS/地图/血线对白全部来自官方配置。
 */
export const PLOT_SCRIPT: Array<{ atSec: number; hpRate: number }> = [
  { atSec: 6, hpRate: 0.6 },
  { atSec: 12, hpRate: 0.4 },
  { atSec: 18, hpRate: 0.2 },
  { atSec: 26, hpRate: 0 },
];
