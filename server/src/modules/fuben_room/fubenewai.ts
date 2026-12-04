/**
 * 第 168 轮：副本奖励 FubenReward 半族（331 / 332 / 318）。
 *
 * 覆盖消息（HOT 热更表 vs 旧表 proto/msgmap.json 逐号实测）：
 *   C2S_331 IdMsg{str:itemid}  → S2C_331 TeamOtherReward   团本额外奖励面板（旧表无 req，resp 仅 1-3 字段）
 *   C2S_332 IntStrMsg{intValue 1 领取 / 0 放弃, strValue itemId}  无 resp 类型（旧表同型）
 *   S2C_318 CopyMapResultResp   副本结算面板（两表都有，旧表仅 1-5 字段）
 *
 * 客户端硬约束（逐条实测 client-hot）：
 *   ① 331 的 items 是 IntStrMsg 列表，TeamOtherRewardDlg.refreshPanel 只用 bossId 查配置、
 *      用 itemId 回发 332；items 只要非空即可（空 repeated 在 defaults:false 下会被省略）。
 *   ② 331 的 endTime 必须是「未来毫秒」字符串 —— showPanel 用 Number(endTime)-svrCurTime>0 判活，
 *      否则面板打开即关。
 *   ③ 331 的 bossId 必须能在 TuanBenBossCengData[bossId_ceng] 或 FubenBossConfig[bossId] 查到，
 *      两处都 miss 时客户端 list.setData(undefined) 崩 ⇒ 这里只取 FubenConfig.boss 里真实存在的 boss
 *      且 ceng 固定 0（走 FubenBossConfig 回退，避开层级表的 firstDrops 特殊语法）。
 *   ④ 331 handler 绝不能回推 202/216/799 —— 客户端每次收到这些号都会再发一次 331，会形成无限回环。
 *   ⑤ C2S_332 无 resp 类型：只能 ack（同 id 空帧）；该空帧正好让 TeamFubenManager 的 S2C_332 监听器
 *      把 ewaiReward 置空并 emit end，等于「关面板」。
 *   ⑥ 318 的 FubenManager 监听没有 e 守卫 ⇒ body 不能是 0 字节；CopyMapResultResp 在 hot 表里
 *      四个 int32 显式写 0 即 8 字节，天然安全；四个 repeated（items/teamItems/itemsVip/youQingItems）
 *      客户端全部裸解引用，blank 之后 decode 也会是数组，故只要 body 非空即可。
 *
 * 诚实边界：
 *   - FubenConfig.reward/clearanceReward/vipReward/lootId 全是「掉落组 id」，全库无定义表 ⇒ 通关物品
 *     用 FubenBossConfig.firstDrops（itemId,count 形态）聚合，没有则回退 boss drops 前 3 条按 count 1。
 *   - 331 面板的 drops 直接透传 FubenBossConfig.drops（客户端读同一份配置，属官方表拟合）。
 *   - 332 领取按 (mapId|itemId) 记账，同一 key 只发一次；放弃（intValue 0）只回 code。
 *   - 318 结算挂在 C2S_214「退出副本」路径上（团本图不是 isCopyMap，maybeFubenClear 到不了），
 *     不等于「Boss 全灭实时结算」；rlt 恒 0、retry/retryStatus 恒 0。
 */
import { readFileSync } from 'node:fs';
import { fubenRowOf } from '../shared/fuben/copyscene.ts';
import { tfbIsTeamMap } from './teamfb.ts';
import { tbItems } from './tuanben.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface FwBossRow {
  id: string;
  mapId: string;
  drops: string[];
  firstDrops: string;
}

let _boss: Map<string, FwBossRow> | null = null;

function bossMap(): Map<string, FwBossRow> {
  if (_boss) return _boss;
  _boss = new Map();
  try {
    const lines = readFileSync(new URL('../../../data/config/FubenBossConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
    const head = (lines[0] ?? '').split(SEP).map((s) => s.trim());
    const iId = head.indexOf('id');
    const iMap = head.indexOf('mapId');
    const iDrops = head.indexOf('drops');
    const iFirst = head.indexOf('firstDrops');
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      const c = line.split(SEP);
      const id = String(c[iId] ?? '').trim();
      if (!id) continue;
      _boss.set(id, {
        id,
        mapId: String(c[iMap] ?? '').trim(),
        drops: String(c[iDrops] ?? '').split(';').map((s) => s.trim()).filter((s) => s.length > 0),
        firstDrops: String(c[iFirst] ?? '').trim(),
      });
    }
  } catch {
    // 缺表时保持空表，payload 走兜底
  }
  return _boss;
}

/** 团本判定：与客户端 TeamFubenManager.isTeamFuBenMap 同口径。 */
export function fwIsTeamMap(mapId: string): boolean {
  return tfbIsTeamMap(String(mapId ?? ''));
}

/** 某张图配置里的 boss id 列表（FubenConfig.boss 顺序）。 */
export function fwBossIdsOf(mapId: string): string[] {
  return (fubenRowOf(String(mapId))?.boss ?? []).filter((x) => String(x).length > 0);
}

/** 只保留 FubenBossConfig 里真实存在的 boss（客户端两级查表都要命中）。 */
export function fwKnownBossIdsOf(mapId: string): string[] {
  const m = bossMap();
  return fwBossIdsOf(mapId).filter((id) => m.has(id));
}

/** 331 的 bossId：优先配置 boss 列表里查得到的第一条，其次任意 mapId 匹配的行，最后空串。 */
export function fwPickBoss(mapId: string): FwBossRow | null {
  const known = fwKnownBossIdsOf(mapId);
  if (known.length) return bossMap().get(known[0]) ?? null;
  for (const row of bossMap().values()) if (row.mapId === String(mapId)) return row;
  return null;
}

/** 331 面板的 drops：直接透传 FubenBossConfig.drops（客户端读同表）；空则回退 firstDrops 的 itemId。 */
export function fwDropsOf(row: FwBossRow | null): string[] {
  if (!row) return [];
  if (row.drops.length) return row.drops.slice();
  return tbItems(row.firstDrops).map((x) => x[0]);
}

export interface FwOtherRewardBody {
  bossId: string;
  items: { intValue: number; strValue: string }[];
  endTime: string;
  itemId?: string;
  ceng?: number;
}

/** S2C_331 TeamOtherReward。hot 给全 5 字段；旧表只有 1-3，多给会被 coerce 丢弃并记审计 ⇒ 分流。 */
export function fwOtherRewardPayload(mapId: string, itemId: string, hot: boolean, nowMs = Date.now()): FwOtherRewardBody {
  const row = fwPickBoss(mapId);
  const drops = fwDropsOf(row);
  const body: FwOtherRewardBody = {
    bossId: String(row?.id ?? ''),
    items: drops.map((id) => ({ intValue: 0, strValue: id })),
    endTime: String(nowMs + 300000),
  };
  if (hot) {
    body.itemId = String(itemId ?? '');
    body.ceng = 0;
  }
  return body;
}

export interface FwItem {
  tempId: string;
  count: number;
}

function mergeItems(list: FwItem[]): FwItem[] {
  const m = new Map<string, number>();
  for (const it of list) m.set(it.tempId, (m.get(it.tempId) ?? 0) + it.count);
  return [...m.entries()].map(([tempId, count]) => ({ tempId, count }));
}

/** 332 领取 / 318 结算的物品源：配置 firstDrops（itemId,count）优先，否则 boss drops 前 3 条 count 1。 */
export function fwRewardItems(mapId: string, max = 6): FwItem[] {
  const known = fwKnownBossIdsOf(mapId);
  const rows: FwBossRow[] = known.length
    ? known.map((id) => bossMap().get(id)!).filter(Boolean)
    : [...bossMap().values()].filter((r) => r.mapId === String(mapId));
  const out: FwItem[] = [];
  for (const row of rows) {
    for (const [tempId, count] of tbItems(row.firstDrops)) out.push({ tempId, count });
  }
  if (!out.length) {
    for (const row of rows) for (const tempId of row.drops.slice(0, 3)) out.push({ tempId, count: 1 });
  }
  return mergeItems(out).slice(0, max);
}

/** 332 领取台账 key。 */
export function fwClaimKey(mapId: string, itemId: string): string {
  return String(mapId ?? '') + '|' + String(itemId ?? '');
}

/** 332 是否已领过（同一 key 只发一次，避免刷奖励）。 */
export function fwClaimed(p: PlayerRecord, key: string): boolean {
  return Number(p.fubenEwai?.[key] ?? 0) > 0;
}

/** 记一笔已领（调用方负责 world.save()）。 */
export function fwMarkClaimed(p: PlayerRecord, key: string): void {
  p.fubenEwai = p.fubenEwai ?? {};
  p.fubenEwai[key] = 1;
}

/** 结算台账的自然日键（与 zhushou 同口径，本地时区）。 */
export function fwDay(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const p2 = (n: number): string => (n < 10 ? '0' + n : String(n));
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
}

export interface FwSettleBody {
  rlt: number;
  items: Record<string, unknown>[];
  teamItems: Record<string, unknown>[];
  itemsVip: Record<string, unknown>[];
  leftTime: number;
  youQingItems?: Record<string, unknown>[];
  retry?: number;
  retryStatus?: number;
}

/** S2C_318 CopyMapResultResp。leftTime 是毫秒（FubenReward3Dlg 直接喂 TimerComp），给 0 表示不倒计时。 */
export function fwSettlePayload(mapId: string, hot: boolean, withItems = true): FwSettleBody {
  const items = (withItems ? fwRewardItems(mapId) : []).map((it, n) => ({
    tempId: it.tempId,
    uuid: 'fw-' + String(mapId) + '-' + String(n) + '-' + it.tempId,
    count: it.count,
    isBind: 1,
    itemLv: 1,
  }));
  const body: FwSettleBody = { rlt: 0, items, teamItems: [], itemsVip: [], leftTime: 0 };
  if (hot) {
    body.youQingItems = [];
    body.retry = 0;
    body.retryStatus = 0;
  }
  return body;
}
