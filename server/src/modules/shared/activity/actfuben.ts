/**
 * 第 259 轮：TBC 活动副本（诅咒禁地 S_f1019 / S_f1020 / S_f1021）。
 *
 * 数据真源：`TBCConstData.txt` 末行 `huodongfuben` = "S_f1019,S_f1020,S_f1021"（两列 key/value 表）。
 * 这三张图在 `FubenConfig.txt:39/40/41` 与 `MapConfig.txt:45/46/47` 都有完整行，但地图 id 前缀是 `S_`，
 * 既不匹配 `maps.isDungeonMap` 的 `/^f\d+/`，也不是大秘境 ⇒ `isCopyMap()` 恒 false，
 * 结果是「进得去、没怪、打不通、不结算」（第 258 轮实测 `SPAWN S_f1019 0 monsters`）。
 *
 * 口径决定（第 259 轮，R7 授权代理自决）：
 *   1. **不发 S2C_1504**。取证结论：1504 的 it=0 会让客户端 `FubenMeetingView.checkFuBenTime`
 *      用 `[id,0,0]` 判 `(n>=0||n<0)` 恒真 ⇒ 三张图被 splice 出英雄副本列表，等于关掉功能；
 *      it=1 走的是 `activityOpenTimeData.txt:17` 的绝对窗口（2025-11-07..11-29，已过期）。不发 1504 时
 *      三图作为 isShow=2 的普通副本行本来就能显示，因此「实现 1504」与「三图可玩」互斥，本轮选可玩。
 *   2. 刷怪坐标**不自己摆位**，直接读 `TuiJianGuaJiData.txt`（官方推荐挂机点：zuobiao 形如
 *      "S_f1019,83,88"，monsterID 与 FubenConfig.boss 的四个首领逐一对应）⇒ 坐标属官方数据，非自设计值。
 *   3. 通关奖励仍走 `fubenRewards` 兜底（exp/money/道具），因为奖励内容表 `Tongguan_T_zzjd_*` /
 *      `T_zzjd_5..16` 全仓库不存在（只被 FubenConfig 引用），不得自造件数。
 */
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CONFIG = (name: string): URL => new URL('../../../../data/config/' + name, import.meta.url);

function rows(name: string): string[][] {
  let text = '';
  try {
    text = readFileSync(CONFIG(name), 'utf8');
  } catch {
    return [];
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length < 3) return [];
  // 第 0 行字段名、第 1 行类型、第 2 行起数据（与全仓其它配置表口径一致）
  return lines.slice(2).map((l) => l.split(SEP));
}

let idsCache: Set<string> | null = null;

/** `huodongfuben` 的活动图 id 集合（"S_f1019,S_f1020,S_f1021"），惰性加载并按需缓存。 */
export function actFubenIds(): Set<string> {
  if (idsCache) return idsCache;
  const set = new Set<string>();
  for (const r of rows('TBCConstData.txt')) {
    if (String(r[0] ?? '').trim() !== 'huodongfuben') continue;
    for (const id of String(r[1] ?? '').split(',')) {
      const v = id.trim();
      if (v) set.add(v);
    }
  }
  idsCache = set;
  return set;
}

/** 这张图是不是 TBC 活动副本（`S_` 前缀的诅咒禁地三图）。 */
export function isActFuBen(mapId: string): boolean {
  const id = String(mapId ?? '').trim();
  if (!id) return false;
  return actFubenIds().has(id);
}

export interface ActSpawn {
  tId: string;
  x: number;
  y: number;
}

/**
 * 活动图的官方刷怪点：`TuiJianGuaJiData.txt` 的 `zuobiao` 首段等于地图 id 的行，
 * 后两段是坐标，`monsterID` 是怪物模板 id。表里没有该图时返回空数组（调用方回落到别的分支）。
 */
export function actFubenSpawns(mapId: string): ActSpawn[] {
  const id = String(mapId ?? '').trim();
  if (!isActFuBen(id)) return [];
  const out: ActSpawn[] = [];
  for (const r of rows('TuiJianGuaJiData.txt')) {
    const zb = String(r[1] ?? '').split(',');
    if (zb[0]?.trim() !== id) continue;
    const x = Number(zb[1]);
    const y = Number(zb[2]);
    const tId = String(r[2] ?? '').trim();
    if (!tId || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({ tId, x, y });
  }
  return out;
}
