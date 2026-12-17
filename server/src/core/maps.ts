/**
 * MapConfig.txt 解析：地图 id → 名称/资源 id/等级/出生点。
 * 客户端用同一份表做 `getData(MapConfig, mapId)`，缺行会直接崩在 `o.resId`。
 */
import { readFileSync } from 'node:fs';

export interface MapDef {
  id: string;
  name: string;
  resId: number;
  lv: number;
  /** inPoints 的第一组坐标（逻辑格） */
  x: number;
  y: number;
  special: number;
  /** allTime 列（副本限时，分钟，如 30）：S2C_321 leftime = allTime*60000 - 已停留（batch33）。 */
  allTime: number;
  /** lvRequest 列（进入地图的等级要求，0/空 = 无）。 */
  lvRequest: number;
  /** partnerLvRequest 列（角色伙伴等级要求，0/空 = 无）。 */
  partnerLvRequest: number;
}

let cache: Map<string, MapDef> | null = null;

export function loadMaps(): Map<string, MapDef> {
  if (cache) return cache;
  const lines = readFileSync(new URL('../../data/config/MapConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
  const header = lines[0].split('`');
  const col = (n: string) => header.indexOf(n);
  const map = new Map<string, MapDef>();
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const c = line.split('`');
    const id = c[col('id')];
    if (!id) continue;
    const pts = (c[col('inPoints')] ?? '').split(';')[0].split(',');
    // partnerLvRequest 列有的行留空但 conditionMagicList 带 checkPartnerLv（如 T_f1007/fhjzc10001），
    // 两处取较大值作为该图伙伴等级要求。
    const condList = (c[col('conditionMagicList')] ?? '').split(';');
    const condPars = (c[col('conditionMagicPars')] ?? '').split(';');
    let condPartnerLv = 0;
    for (let k = 0; k < condList.length; k++) {
      if (String(condList[k]).startsWith('checkPartnerLv')) condPartnerLv = Math.max(condPartnerLv, Number(condPars[k]) || 0);
    }
    map.set(id, {
      id,
      name: c[col('name')] ?? '',
      resId: Number(c[col('resId')]) || 0,
      lv: Number(c[col('lv')]) || 1,
      x: Number(pts[0]) || 0,
      y: Number(pts[1]) || 0,
      special: Number(c[col('special')]) || 0,
      allTime: Number(c[col('allTime')]) || 0,
      lvRequest: Number(c[col('lvRequest')]) || 0,
      partnerLvRequest: Math.max(Number(c[col('partnerLvRequest')]) || 0, condPartnerLv),
    });
  }
  cache = map;
  return map;
}

export function getMap(id: string): MapDef | undefined {
  return loadMaps().get(id);
}

/** 角色伙伴等级要求（MapConfig.partnerLvRequest）：0/缺行/CI 无配置表 = 无限制。 */
export function partnerLevelRequirementOf(mapId: string): number {
  try {
    const v = Number(getMap(String(mapId ?? ''))?.partnerLvRequest ?? 0);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    return 0;
  }
}

export interface MapTransfer {
  mapId: string;
  id: string;
  currX: number;
  currY: number;
  targetId: string;
  targetX: number;
  targetY: number;
  type: number;
}

let transferCache: Map<string, MapTransfer> | null = null;

/** MapTransferData.txt：踩点（211）/界面传送（210）共用的 46 行表，键 = mapId + "|" + id。 */
export function loadMapTransfers(): Map<string, MapTransfer> {
  if (transferCache) return transferCache;
  const out = new Map<string, MapTransfer>();
  try {
    const lines = readFileSync(new URL('../../data/config/MapTransferData.txt', import.meta.url).pathname, 'utf8').split('\n');
    const header = lines[0].split(String.fromCharCode(96));
    const col = (n: string) => header.indexOf(n);
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const c = line.split(String.fromCharCode(96));
      const mapId = c[col('mapId')] ?? '';
      const id = c[col('id')] ?? '';
      if (!mapId || !id) continue;
      out.set(mapId + '|' + id, {
        mapId,
        id,
        currX: Number(c[col('currX')]) || 0,
        currY: Number(c[col('currY')]) || 0,
        targetId: c[col('targetId')] ?? '',
        targetX: Number(c[col('targetX')]) || 0,
        targetY: Number(c[col('targetY')]) || 0,
        type: Number(c[col('type')]) || 0,
      });
    }
  } catch { /* 缺表时返回空表，handler 会静默 ack */ }
  transferCache = out;
  return out;
}

export function getTransfer(mapId: string, id: string): MapTransfer | undefined {
  return loadMapTransfers().get(String(mapId) + '|' + String(id));
}


/** 副本 id 形如 f1001；主城/野外 m1001；跨服/活动另有前缀 */
export function isDungeonMap(id: string): boolean {
  return /^f\d+/.test(id);
}
