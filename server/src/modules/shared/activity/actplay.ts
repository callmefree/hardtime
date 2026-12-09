// 第 145 轮：活动小游戏与广告回执（663 / 664 归纳、669 / 670 钓鱼、496 / 497 广告）。
//
// 客户端契约（逐条实测 client-hot）：
//   ① GuiNaActiveView：点开始按钮时若「快速」开关勾着，发 sendMsgCallBack(C2S_663,{it:1}) 且回调体是空函数
//      （快进分支不看返回值）；否则发 {it:0}，回调要求 code==0 才把 node_start 关掉并开本地计时器；
//      结束（拼图完成）时发 sendMsgCallBack(C2S_664,{str: ceil(gamePlayTime) 秒})，回调 code==0 才恢复开始面板。
//   ② FishActiveView：点开始发 C2S_669{strValue:fishId, strValue2:isRandomFishId, intValue: 0|1}
//      （intValue=1 是「一键/托管」分支，回调体同样不看值）；钓到鱼后发 C2S_670{strValue:fishId, strValue2:isRandomFishId}。
//   ③ AdManager：看广告前发 C2S_496{it: curPlayStatus}，回调 code==0 才继续发 C2S_497{str: adId}，
//      第二次回调 code==0 才 requestAdData()。两号都没有响应类型（msgmap resp 为空），只能回 code 0 的空 ack。
//
// 诚实边界：663/664/669/670/496/497 在两表都没有响应类型，服务端只做「受理 + 记账 + 回 code 0」，
// 不发奖励、不改活动积分、不驱动客户端计时器（计时器是客户端本地的）；钓鱼与归纳的产出自
// LbFishData / lunzhiData 驱动的其他协议负责，本轮不涉及。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

export interface ActPlayRecord {
  /** 归纳小游戏：开始次数、最好成绩（秒）、最后一次开始时间 */
  guiNa?: { plays: number; bestS: number; lastAt: number };
  /** 钓鱼小游戏：抛竿次数、最近一次鱼 id、各池已用免费次数 */
  fish?: { casts: number; lastFishId: string; freeUsed?: Record<string, number> };
}

interface FishCfgRow {
  fishId: string;
  feedId: string;
  feedCount: number;
  freeTimes: number;
}
let fishCfgCache: Map<string, FishCfgRow> | null = null;
function fishCfgOf(fishId: string): FishCfgRow | undefined {
  if (!fishCfgCache) {
    fishCfgCache = new Map();
    for (const file of ['LbFishData.txt', 'LbFishTbcData.txt']) {
      try {
        const raw = readFileSync(new URL(`../../../../data/config/${file}`, import.meta.url).pathname, 'utf8');
        const lines = raw.replace(/\r/g, '').split('\n').filter((l) => l.trim());
        const head = (lines[0] ?? '').split('`');
        const idCol = head.indexOf('fishId');
        const feedCol = head.indexOf('fishFeed');
        const freeCol = head.indexOf('freeTimes');
        for (const l of lines.slice(2)) {
          const c = l.split('`');
          const id = String(c[idCol] ?? '').trim();
          if (!id || fishCfgCache.has(id)) continue;
          const [feedId = '', feedN = '0'] = String(c[feedCol] ?? '').split(',');
          fishCfgCache.set(id, {
            fishId: id,
            feedId: feedId.trim(),
            feedCount: Number(feedN) || 0,
            freeTimes: Number(c[freeCol]) || 0,
          });
        }
      } catch { /* ignore in data-less CI */ }
    }
  }
  return fishCfgCache.get(fishId);
}

export function actPlayOf(p: PlayerRecord): ActPlayRecord {
  const s = p.actPlay;
  if (!s) return {};
  return s;
}

function ensure(p: PlayerRecord): ActPlayRecord {
  if (!p.actPlay) p.actPlay = {};
  return p.actPlay;
}

/** 663：it=0 正常开始 / it=1 快速开始（客户端两分支都只判 code）。 */
export function guiNaStart(p: PlayerRecord, itRaw: unknown, now = Date.now()): ActPlayRecord {
  const st = ensure(p);
  const quick = Number(itRaw ?? 0) === 1;
  const g = st.guiNa ?? { plays: 0, bestS: 0, lastAt: 0 };
  st.guiNa = { ...g, plays: g.plays + 1, lastAt: now };
  return st;
}

/** 664：str = 本次用时（秒，客户端向下取整后再 ceil）。 */
export function guiNaFinish(p: PlayerRecord, secondsRaw: unknown): { seconds: number } {
  const st = ensure(p);
  const n = Number(secondsRaw);
  const seconds = Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
  const g = st.guiNa ?? { plays: 0, bestS: 0, lastAt: 0 };
  const bestS = seconds > 0 ? (g.bestS > 0 ? Math.min(g.bestS, seconds) : seconds) : g.bestS;
  st.guiNa = { ...g, bestS };
  return { seconds };
}

/** 669：strValue=鱼 id、strValue2=是否随机鱼、intValue=1 走托管分支。 */
export function fishStart(
  p: PlayerRecord,
  fishIdRaw: unknown,
  randomRaw?: unknown,
  quickRaw?: unknown,
): { ok: boolean; reason?: string; fishId: string; random: boolean; quick: boolean; feedSpent?: { id: string; count: number; after: number } } {
  const st = ensure(p);
  const fishId = String(fishIdRaw ?? '').trim();
  const f = st.fish ?? { casts: 0, lastFishId: '', freeUsed: {} };
  const freeUsed = { ...(f.freeUsed ?? {}) };
  const cfg = fishCfgOf(fishId);
  let feedSpent: { id: string; count: number; after: number } | undefined;
  if (cfg && cfg.feedId && cfg.feedCount > 0) {
    const used = Number(freeUsed[fishId] ?? 0);
    if (used < cfg.freeTimes) {
      freeUsed[fishId] = used + 1;
    } else {
      const wallets = (p.wallets ?? {}) as Record<string, number>;
      const have = Number(wallets[cfg.feedId] ?? 0);
      if (have < cfg.feedCount) {
        return {
          ok: false,
          reason: 'no-feed',
          fishId,
          random: String(randomRaw ?? '') === '1' || Number(randomRaw ?? 0) === 1,
          quick: Number(quickRaw ?? 0) === 1,
        };
      }
      p.wallets = p.wallets ?? {};
      p.wallets[cfg.feedId] = have - cfg.feedCount;
      feedSpent = { id: cfg.feedId, count: cfg.feedCount, after: p.wallets[cfg.feedId] };
    }
  }
  st.fish = { casts: f.casts + 1, lastFishId: fishId || f.lastFishId, freeUsed };
  return {
    ok: true,
    fishId,
    random: String(randomRaw ?? '') === '1' || Number(randomRaw ?? 0) === 1,
    quick: Number(quickRaw ?? 0) === 1,
    feedSpent,
  };
}

/** 670：钓到鱼（客户端只判 code，服务端记一次成功收获）。 */
export function fishFinish(p: PlayerRecord, fishIdRaw: unknown, randomRaw?: unknown): { fishId: string; random: boolean } {
  const fishId = String(fishIdRaw ?? '').trim();
  return { fishId, random: String(randomRaw ?? '') === '1' || Number(randomRaw ?? 0) === 1 };
}

/** 496：广告开始播放时上报当前播放状态。 */
export function adPlayStatus(p: PlayerRecord, statusRaw: unknown, now = Date.now()): { status: number } {
  const status = Number(statusRaw ?? 0) || 0;
  p.ad = { ...(p.ad ?? { plays: 0, lastId: '', at: 0 }), status, at: now } as PlayerRecord['ad'];
  return { status };
}

/** 497：广告播放结束上报广告位 id（客户端拿到 code 0 才刷新广告数据）。 */
export function adFinished(p: PlayerRecord, adIdRaw: unknown, now = Date.now()): { adId: string; plays: number } {
  const adId = String(adIdRaw ?? '').trim();
  const prev = p.ad ?? { plays: 0, lastId: '', at: 0 };
  const plays = (Number(prev.plays ?? 0) || 0) + (adId ? 1 : 0);
  p.ad = { ...prev, plays, lastId: adId || String(prev.lastId ?? ''), at: now } as PlayerRecord['ad'];
  return { adId, plays };
}
