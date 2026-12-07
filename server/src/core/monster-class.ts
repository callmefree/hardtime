/**
 * r383 Batch 20B（P0）：怪物「同屏只数」分类 —— 官方口径来自客户端 HeadMonster。
 *
 * 问题（用户 01:00 真机 + Muse 核代码）：m1003 (136,49) 督察卡德斯 Xy1003101 刷了一群（8 只）。
 *   根因不在 18U 的 questCluster，而在**官方实例表本身**：server/data/spawns-official.json 的
 *   instances[m1003] 里 Xy1003101@136,49 有 8 条记录（M630366/M632036/M632452/M632828/M633182/
 *   M633312/M633502/M633944）—— 官服跨 4 个抓包会话、每次重登 boss 都发一个新 uid，
 *   tools/extract-official-spawns.mjs 按实例 id 归并（这是回放命中 targetId 的要求），
 *   spawnForMap 又「一条记录一只怪」⇒ 同一格摆了 8 只。
 *   旁证：官方抓包 S2C_17 全量普查，**所有非普通怪同帧最大只数恒为 1**（7 个 tid / 0 例外，
 *   见 /workspace/.tmp/20b/report.md §2）；而我方 18A 的「每点一簇 OFFICIAL_PACK(5) 只」也
 *   一律套给了非普通怪 ⇒ m1006~m1011 的 Xy* 悬赏点会各刷 5 只。
 *
 * 官方类型口径（client-hot/HeadMonster.ts updateByDataSource 原文）：
 *   · mainType == 10001 → 无头标 ⇒ **普通怪**
 *   · mainType == 10002 → pub_thingHeadIcon_jingying ⇒ **精英**
 *   · mainType == 10003 → pub_thingHeadIcon_xiyou   ⇒ **悬赏/稀有（西游）**
 *   · mainType >= 10004 → pub_thingHeadIcon_boss    ⇒ **BOSS**
 * 客户端就是拿这几个值决定头像/血条样式，所以它是最硬的官方分类证据（不自己另编一套）。
 *
 * 规则：普通怪每点位按 18A 一簇 N 只；其余（精英/悬赏/BOSS/未知）每点位**恒 1 只**。
 */
import { getMonster } from './monsters.ts';

export type MonsterClass = 'normal' | 'elite' | 'bounty' | 'boss' | 'other';

/** 官方 mainType → 分类（未知 tid 归 'other'，按非普通处理）。 */
export function monsterClassOf(id: string): MonsterClass {
  const def = getMonster(String(id));
  if (!def) return 'other';
  const mt = Number(def.mainType);
  if (!Number.isFinite(mt)) return 'other';
  if (mt === 10001) return 'normal';
  if (mt === 10002) return 'elite';
  if (mt === 10003) return 'bounty';
  if (mt >= 10004) return 'boss';
  return 'other';
}

/** 非普通怪（精英/悬赏/BOSS/未知）：官方同屏恒 1 只，**不得成簇**。 */
export function isNonNormal(id: string): boolean {
  return monsterClassOf(id) !== 'normal';
}

/** 单个点位上应该摆几只：普通怪 pack（默认 18A 的 5），其余恒 1。 */
export function pointCountFor(id: string, pack: number): number {
  const p = Math.max(1, Math.floor(Number(pack) || 1));
  return monsterClassOf(id) === 'normal' ? p : 1;
}

export interface InstanceRow { id: string; tId: string; x: number; y: number; obs?: number }

/** tid 的数字段是否属于该图（Mb1003017 ↔ m1003）：抓包归因串图时的择优判据。 */
function tidMatchesMap(tId: string, mapId: string): boolean {
  const m = /^[A-Za-z]*(\d{3,})/.exec(String(mapId));
  if (!m) return false;
  return String(tId).includes(m[1]);
}

/** 官方点位去重：TuiJianGuaJiData 等四张表里有 110 处 (map,x,y) 重复行（同一格被两行描述），
 *  不合并就会一格两只。全表 0 例「同格不同 tid」⇒ 按 (x,y) 保留首行即可（顺序稳定）。 */
export function dedupePointSpawns<T extends { tId: string; x: number; y: number }>(list: ReadonlyArray<T>): { kept: T[]; dropped: T[] } {
  const seen = new Set<string>();
  const kept: T[] = [];
  const dropped: T[] = [];
  for (const r of list) {
    const k = String(r.x) + ',' + String(r.y);
    if (seen.has(k)) { dropped.push(r); continue; }
    seen.add(k);
    kept.push(r);
  }
  return { kept, dropped };
}

/**
 * 官方实例表去重：同一格 (x,y) 上只能站一只怪（官服抓包 0 例外），
 * 跨会话重复观测到的是**同一个刷怪点**，不是多只怪。
 * 保留 obs 最大的那条（观测最多 ⇒ 最可能是官服主线会话里的原 id，回放命中率最高），
 * 平局按 id 字典序升序，保证多次调用结果稳定。
 */
export function dedupeInstanceSpawns<T extends InstanceRow>(list: ReadonlyArray<T>, mapId = ''): { kept: T[]; dropped: T[] } {
  const best = new Map<string, T>();
  const order: string[] = [];
  for (const r of list) {
    const k = String(r.x) + ',' + String(r.y);
    const cur = best.get(k);
    if (!cur) { best.set(k, r); order.push(k); continue; }
    const a = Number(r.obs ?? 0);
    const b = Number(cur.obs ?? 0);
    // r383：同一格上抓到**不同 tid** 时（instances 里 3 例，如 m1003 41,63 的 Mb1003017/Mb1005018），
    //   先按「tid 数字段属于本图」择优 —— 那是抓包 curMap 归因串到邻图造成的错配，不是两只怪。
    if (mapId) {
      const rm = tidMatchesMap(r.tId, mapId);
      const cm = tidMatchesMap(cur.tId, mapId);
      if (rm !== cm) { if (rm) best.set(k, r); continue; }
    }
    if (a > b || (a === b && String(r.id) < String(cur.id))) best.set(k, r);
  }
  const kept: T[] = [];
  const dropped: T[] = [];
  const keepSet = new Set<T>();
  for (const k of order) keepSet.add(best.get(k)!);
  for (const r of list) (keepSet.has(r) ? kept : dropped).push(r);
  return { kept, dropped };
}