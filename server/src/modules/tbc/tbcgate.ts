/**
 * 第 263 轮：TBC 传送门（S2C_1503）与 542 召唤首领。
 *
 * 为什么需要这个模块：客户端 `FubenView` 对 S2C_1503 只做一件事 ——
 *   `0==t&&(this.menId=i.str,this.menNode.active=!0)`（client-hot/FubenView.ts offset 4786），
 * 即「把 str 记成待采集 id 并点亮门图标」；玩家点门后走 C2S_541 → CollectDlg（3 秒）→
 * `SkillControl.collectFinish` 发 C2S_542{str:thingId}。服务端此前对 541/542 都只回显，
 * 于是「门不存在、采了也没东西」。
 *
 * 数据真源与口径（**逐项标注官方 / 本地设计值**）：
 *   1. 门集合 = `CollectData.txt` 里 `resId` 以 `chuansongmen` 开头的行（**官方**，共 3 行）：
 *        Cj50050270 resId=chuansongmen02   name=入侵传送门
 *        Cj50050271 resId=chuansongmen02   name=乱入传送门
 *        Cj50050275 resId=chuansongmen_red name=S2入侵传送门
 *   2. 首领模板 = `TBCConstData.txt` 的 `huodongCopyMapBossId = Hd_tbc0000501`（**官方**键值），
 *      但 `MonsterData.txt` **没有** Hd_tbc0000501，只有 `Hd_tbc00005`（恐怖之影 lv99 / maxHP=1e8）。
 *      去掉末两位才命中 —— 样本仅 2 个（huodongCopyMapBossId / huodongDmjMapBossId，2/2 成立），
 *      无第三方证据 ⇒ 定性「官方锚点 + 本地推导」。命中不了就返回空串、不召唤，绝不硬编码。
 *   3. 召唤坐标 = `MapConfig.inPoints`（**官方**进图落点，如 "12,115"）+ `GATE_BOSS_OFFSET_Y`（**本地设计值**）。
 *   4. `GATE_BOSS_RESPAWN_SEC = 30`（**本地设计值**）：不能给 0 —— index.ts 的重生定时器对
 *      respawnSec===0 会立即重生，形成「打死→秒复活」死循环。
 *   5. 多门同图时取表内首行（**本地设计值**）：客户端只有一个 menNode/menId。
 *   6. **「何时开门」在官方配置里没有依据**（CollectData 的 mapId/referPoints/mapPoints/mapPointsicon
 *      87 行全空；全仓 `grep -rn huodongCopyMapBossId` 服务端与客户端命中 0 处消费）。
 *      本实现取「进 TBC 活动图后随 spawnForMap 推送」= **本地设计值·非官方还原**。
 */
import { readFileSync } from 'node:fs';
import { isActFuBen } from '../shared/activity/actfuben.ts';

const SEP = String.fromCharCode(96);
const CONFIG = (name: string): URL => new URL('../../../data/config/' + name, import.meta.url);

/** 第 0 行字段名、第 1 行类型、第 2 行起数据（与全仓其它配置表口径一致）。 */
function rows(name: string): string[][] {
  let text = '';
  try {
    text = readFileSync(CONFIG(name), 'utf8');
  } catch {
    return [];
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 3) return [];
  return lines.slice(2).map((l) => l.split(SEP));
}

/** 按表头取列名（表头行是第 0 行）。 */
function table(name: string): Array<Record<string, string>> {
  let text = '';
  try {
    text = readFileSync(CONFIG(name), 'utf8');
  } catch {
    return [];
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 2) return [];
  const head = lines[0].split(SEP).map((h) => h.trim());
  return lines.slice(2).map((l) => {
    const cols = l.split(SEP);
    const o: Record<string, string> = {};
    for (let i = 0; i < head.length; i++) o[head[i]] = String(cols[i] ?? '');
    return o;
  });
}

/** 门的资源名前缀（官方数据：chuansongmen02 / chuansongmen_red）。 */
export const GATE_RES_PREFIX = 'chuansongmen';
/** 召唤首领相对进图落点的纵向偏移（**本地设计值·非官方还原**）。 */
export const GATE_BOSS_OFFSET_Y = 4;
/** 召唤首领重生秒数（**本地设计值**；必须 >0，见文件头第 4 条）。 */
export const GATE_BOSS_RESPAWN_SEC = 30;

export interface GateDef {
  id: string;
  name: string;
  resId: string;
  chantTime: string;
}

export interface GateSpawn {
  tId: string;
  x: number;
  y: number;
  respawnSec: number;
}

let gateCache: Map<string, GateDef> | null = null;

/** CollectData 里的传送门行（惰性加载 + 模块级缓存）。 */
export function gateDefs(): Map<string, GateDef> {
  if (gateCache) return gateCache;
  const map = new Map<string, GateDef>();
  for (const r of table('CollectData.txt')) {
    const id = String(r.id ?? '').trim();
    const resId = String(r.resId ?? '').trim();
    if (!id || !resId.startsWith(GATE_RES_PREFIX)) continue;
    map.set(id, { id, name: String(r.name ?? ''), resId, chantTime: String(r.chantTime ?? '') });
  }
  gateCache = map;
  return map;
}

/** 这个 id 是不是传送门（542 两义切割的关键判据）。 */
export function isGateCollect(id: string): boolean {
  const v = String(id ?? '').trim();
  if (!v) return false;
  return gateDefs().has(v);
}

let collectCache: Set<string> | null = null;

/** CollectData 的 id 集合（541 判「采集成功」用：官方采集物表里真有这一行才回 1）。 */
export function collectIds(): Set<string> {
  if (collectCache) return collectCache;
  const set = new Set<string>();
  for (const r of table('CollectData.txt')) {
    const id = String(r.id ?? '').trim();
    if (id) set.add(id);
  }
  collectCache = set;
  return set;
}

/** 该采集 id 是否真实存在（不绑定地图：CollectData 的 mapId 列 87 行全空，绑不了）。 */
export function collectExists(id: string): boolean {
  const v = String(id ?? '').trim();
  if (!v) return false;
  return collectIds().has(v);
}

/** TBCConstData 的原始键值（两列 key/value 表）。 */
function tbcConst(key: string): string {
  for (const r of rows('TBCConstData.txt')) {
    if (String(r[0] ?? '').trim() === key) return String(r[1] ?? '').trim();
  }
  return '';
}

/** `TBCConstData.huodongCopyMapBossId` 的原值（官方锚点，"Hd_tbc0000501"）。 */
export function gateBossIdRaw(): string {
  return tbcConst('huodongCopyMapBossId');
}

/** MonsterData 是否有这条模板行（召唤前必须命中，否则客户端 addMonster 会丢弃并 console.error）。 */
export function monsterExists(tId: string): boolean {
  const v = String(tId ?? '').trim();
  if (!v) return false;
  return table('MonsterData.txt').some((r) => String(r.id ?? '').trim() === v);
}

/** 门召唤的首领模板 id：先试官方原值，再试去末两位的推导值；都不命中返回空串。 */
export function gateBossTId(): string {
  const raw = gateBossIdRaw();
  if (!raw) return '';
  const cands = [raw, raw.length > 2 ? raw.slice(0, -2) : ''].filter((x) => x.length > 0);
  for (const c of cands) if (monsterExists(c)) return c;
  return '';
}

/** 门 → 首领模板：只有门 id 才给值。 */
export function gateBossOf(gateId: string): string {
  return isGateCollect(gateId) ? gateBossTId() : '';
}

/** MapConfig 的 inPoints 列（官方进图落点）。 */
export function inPointOf(mapId: string): { x: number; y: number } | null {
  const r = table('MapConfig.txt').find((x) => String(x.id ?? '').trim() === String(mapId ?? '').trim());
  const pts = String(r?.inPoints ?? '').trim();
  if (!pts) return null;
  const parts = pts.split(',');
  const x = Number(parts[0]);
  const y = Number(parts[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/** 该图是否允许门召唤（= TBC 活动副本三图，复用 actfuben 的官方集合）。 */
export function isGateMap(mapId: string): boolean {
  return isActFuBen(String(mapId ?? '').trim());
}

/** 这张图该推哪扇门（客户端只有一个 menId；多门同图取表内首行 = 本地设计值）。 */
export function gateForMap(mapId: string): string {
  if (!isGateMap(mapId)) return '';
  const first = gateDefs().keys().next();
  return first.done ? '' : String(first.value);
}

/** 该图的召唤点（坐标 = 官方 inPoints + 本地纵向偏移）。 */
export function gateSpawn(mapId: string): GateSpawn | null {
  if (!isGateMap(mapId)) return null;
  const tId = gateBossTId();
  if (!tId) return null;
  const at = inPointOf(mapId);
  if (!at) return null;
  return { tId, x: at.x, y: at.y + GATE_BOSS_OFFSET_Y, respawnSec: GATE_BOSS_RESPAWN_SEC };
}
