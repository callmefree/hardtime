/**
 * 第 197 轮：副本伤害统计（S2C_340 HurtTongjiResp）。
 *
 * 客户端契约（实测 client-hot/HurtTongJi.ts / HurtTongjiItem.ts）：
 *   - 每个 DspInfo 必须恰好有一行 isZhujiao=1，客户端用 playerList.find(isZhujiao) 取主角，
 *     找不到会直接读 undefined.id 崩；本服没有伙伴战斗模型，因此一个玩家一组、组内一行。
 *   - DspPlayerInfo.name 必须是 "服务器序号.玩家名"，客户端 name.split(".")[1] 显示名字。
 *   - isZhuzhan 决定是否显示「驻战」标识，副本内恒 0。
 *   - 340 仅 HOT 表有 resp（HurtTongjiResp），OLD 表 req/resp 全缺，不能下发。
 *
 * 统计口径：只统计 FubenConfig 里登记的副本图；伤害来自 C2S_111 服务端实际扣血的 hurt 值，
 * 死亡来自玩家 HP 归零，全部是真实事件，不做战力合成。
 */
import type { PlayerRecord } from '../../core/store.ts';
import { fubenRowOf } from '../shared/fuben/copyscene.ts';

export interface FsState {
  mapId?: string;
  hurt?: number;
  cure?: number;
  boss?: number;
  die?: number;
  at?: number;
}

export interface FsPlayerView {
  id: string;
  name: string;
  type: number;
  job: number;
  hurtCount: number;
  cureCount: number;
  isZhuzhan: number;
  isZhujiao: number;
  bossHarmCount: number;
  dieCount: number;
}

export interface FsInfoView {
  playerList: FsPlayerView[];
  totalCount: number;
}

export interface FsBody {
  hurt: FsInfoView[];
}

const MAX_STAT = 1e15;

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) && x > 0 ? Math.min(MAX_STAT, Math.floor(x)) : 0;
}

function isFubenMap(mapId: string): boolean {
  return !!mapId && !!fubenRowOf(mapId);
}

/** 进入副本时复位该玩家的本轮统计；非副本图忽略。 */
export function fsReset(p: PlayerRecord | null | undefined, mapIdRaw: unknown, now = Date.now()): boolean {
  const mapId = String(mapIdRaw ?? '').trim();
  if (!p || !isFubenMap(mapId)) return false;
  p.fubenStat = { mapId, hurt: 0, cure: 0, boss: 0, die: 0, at: now };
  return true;
}

/** 记一次真实伤害；同一张副本图内累加。非副本图/非法数值忽略。 */
export function fsHit(
  p: PlayerRecord | null | undefined,
  mapIdRaw: unknown,
  hurtRaw: unknown,
  boss = false,
  now = Date.now(),
): boolean {
  const mapId = String(mapIdRaw ?? '').trim();
  const amount = n(hurtRaw);
  if (!p || !isFubenMap(mapId) || amount <= 0) return false;
  let st = p.fubenStat;
  if (!st || st.mapId !== mapId) {
    fsReset(p, mapId, now);
    st = p.fubenStat;
  }
  if (!st) return false;
  st.hurt = n(Number(st.hurt ?? 0) + amount);
  if (boss) st.boss = n(Number(st.boss ?? 0) + amount);
  st.at = now;
  return true;
}

/** 记一次玩家死亡；只记当前副本图。 */
export function fsDie(p: PlayerRecord | null | undefined, mapIdRaw: unknown, now = Date.now()): boolean {
  const mapId = String(mapIdRaw ?? '').trim();
  if (!p || !isFubenMap(mapId)) return false;
  let st = p.fubenStat;
  if (!st || st.mapId !== mapId) {
    fsReset(p, mapId, now);
    st = p.fubenStat;
  }
  if (!st) return false;
  st.die = n(Number(st.die ?? 0) + 1);
  st.at = now;
  return true;
}

/** 是否有可展示的统计（任一计数 > 0）。 */
export function fsHas(p: PlayerRecord | null | undefined, mapIdRaw: unknown): boolean {
  const mapId = String(mapIdRaw ?? '').trim();
  const st = p?.fubenStat;
  if (!p || !st || st.mapId !== mapId) return false;
  return n(st.hurt) + n(st.cure) + n(st.boss) + n(st.die) > 0;
}

/**
 * 组一帧 S2C_340。只收同一张副本图、且至少有一项统计 > 0 的玩家；
 * 没有任何可展示行时返回 null（绝不下发空帧，客户端会打开空面板）。
 */
export function fsBody(mapIdRaw: unknown, players: PlayerRecord[]): FsBody | null {
  const mapId = String(mapIdRaw ?? '').trim();
  if (!isFubenMap(mapId)) return null;
  const hurt: FsInfoView[] = [];
  for (const p of players ?? []) {
    if (!p || !fsHas(p, mapId)) continue;
    const st = p.fubenStat!;
    const hurtCount = n(st.hurt);
    const cureCount = n(st.cure);
    const bossHarmCount = n(st.boss);
    const dieCount = n(st.die);
    hurt.push({
      playerList: [{
        id: String(p.id ?? ''),
        name: '1.' + String(p.name ?? ''),
        type: 0,
        job: Number(p.vocation) || 0,
        hurtCount,
        cureCount,
        isZhuzhan: 0,
        isZhujiao: 1,
        bossHarmCount,
        dieCount,
      }],
      // 客户端 refresh 会按当前页签重算 totalCount；这里的初值对应默认页签（伤害）。
      totalCount: hurtCount,
    });
  }
  if (!hurt.length) return null;
  // 客户端会再按页签排序；先按伤害降序，减少首帧跳动。
  hurt.sort((a, b) => b.playerList[0].hurtCount - a.playerList[0].hurtCount);
  return { hurt };
}

/** 测试辅助：清空某玩家统计。 */
export function fsClear(p: PlayerRecord | null | undefined): boolean {
  if (!p || !p.fubenStat) return false;
  delete p.fubenStat;
  return true;
}
