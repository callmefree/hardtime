// 第 162 轮：TbcLunZhi 精造整理/钓鱼小游戏 + 公会旗帜编辑。
// 1663/1664/1669/1670 在 HOT 表 req 有类型、resp=None —— 必须同 uuid ack。
// 285 同样 resp=None；284 resp=IdMsg。纯 HOT，旧表 handler 空 ack。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CACHE = new Map<string, string[][]>();
function rows(name: string): string[][] {
  const hit = CACHE.get(name);
  if (hit) return hit;
  let out: string[][] = [];
  try {
    out = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(NL).slice(2).filter((l) => l.trim().length > 0)
      .map((l) => l.replace(CR, '').split(SEP));
  } catch { out = []; }
  CACHE.set(name, out);
  return out;
}
const intOf = (v: string | number | undefined, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
const arrOf = (v: string | undefined): string[] => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export interface FishCfg { fishId: string; feedId: string; feedCount: number; bag: [string, number][]; freeTimes: number }
export function lmFishCfgs(): FishCfg[] {
  return rows('LbFishTbcData').map((r) => ({
    fishId: String(r[0] ?? ''),
    feedId: arrOf(r[2])[0] ?? '',
    feedCount: intOf(arrOf(r[2])[1], 1),
    bag: String(r[3] ?? '').split(';').map((s) => s.split(',')).map((p) => [String(p[0] ?? '').trim(), Math.max(1, intOf(p[1], 1))] as [string, number]).filter((x) => x[0].length > 0 && !x[0].includes(',')),
    freeTimes: intOf(r[6], 0),
  })).filter((x) => x.fishId.length > 0);
}
export function lmFishCfg(fishId: string): FishCfg | undefined {
  return lmFishCfgs().find((x) => x.fishId === String(fishId));
}
export function lmConst(key: string, fallback = ''): string {
  const r = rows('LbConstTbcData').find((x) => String(x[0]) === key);
  return r ? String(r[1] ?? fallback) : fallback;
}
/** 解析形如 I0020014,10;10043,5 的奖励串。 */
export function lmRewards(raw: string): [string, number][] {
  return String(raw || '').split(';').map((s) => s.trim()).filter(Boolean).map((s) => {
    const p = s.split(',').map((v) => v.trim());
    return [p[0] ?? '', intOf(p[1], 0)] as [string, number];
  }).filter((x) => x[0].length > 0 && x[1] > 0);
}
export function lmFishReward(fishId: string, seq: number): [string, number] {
  const cfg = lmFishCfg(fishId);
  const bag = cfg?.bag ?? [];
  if (bag.length === 0) return ['10044', 1];
  const idx = Math.abs(seq) % bag.length;
  return [bag[idx][0], bag[idx][1]];
}

export interface LmFishRow { startAt: number; freeUsed: number; caught: number }
export interface LmMiniStore {
  day: string;
  guiNaUsed: number; guiNaFreeUsed: number; guiNaStartAt: number; guiNaWins: number;
  guiNaBestS?: number;
  fish: Record<string, LmFishRow>;
}
const dayKey = (now: number) => new Date(now).toISOString().slice(0, 10);
function blank(now: number): LmMiniStore {
  return { day: dayKey(now), guiNaUsed: 0, guiNaFreeUsed: 0, guiNaStartAt: 0, guiNaWins: 0, fish: {} };
}
/** 取玩家台账（跨日自动重置）；无 player 时返回内存中的一次性对象。 */
export function lmStateOf(p: PlayerRecord | undefined, now = Date.now()): LmMiniStore {
  const s = (p?.lunzhiMini && p.lunzhiMini.day === dayKey(now)) ? p.lunzhiMini : blank(now);
  if (p) p.lunzhiMini = s;
  return s;
}
export function lmGuiNaFreeLimit(): number { return Math.max(1, intOf(lmConst('costSpeed', '1'), 1) * 5); }
export function lmGuiNaStatus(p: PlayerRecord | undefined, now = Date.now()) {
  const s = lmStateOf(p, now);
  const free = Math.max(0, lmGuiNaFreeLimit() - s.guiNaFreeUsed);
  return { intValue: s.guiNaWins > 0 ? 1 : 1, intValue2: s.guiNaUsed, intValue3: 1, intValue4: free, strValue: '' };
}
export function lmFishStatus(p: PlayerRecord | undefined, now = Date.now()) {
  const s = lmStateOf(p, now);
  const cfgs = lmFishCfgs();
  const ids = cfgs.length > 0 ? cfgs.map((x) => x.fishId) : ['1'];
  const lzhdDyStatus = ids.map((id) => {
    const cfg = cfgs.find((x) => x.fishId === id);
    const row = s.fish[id];
    return {
      strValue: id,
      intValue: Math.max(0, row?.caught ?? 0),
      intValue2: (cfg ? row?.freeUsed ?? 0 : 0) < (cfg?.freeTimes ?? 0) ? 1 : 0,
    };
  });
  const feedIds = [...new Set(cfgs.map((x) => x.feedId).filter(Boolean))];
  const lzhdDyItemCount = (feedIds.length > 0 ? feedIds : ['10043']).map((id) => ({ intValue: 0, strValue: id }));
  return { lzhdDyStatus, lzhdDyItemCount };
}
export function lmGuiNaStart(p: PlayerRecord | undefined, quick: number, now = Date.now()) {
  const s = lmStateOf(p, now);
  s.guiNaStartAt = now;
  if (s.guiNaFreeUsed < lmGuiNaFreeLimit()) s.guiNaFreeUsed += 1;
  else s.guiNaUsed += 1;
  return { ok: true, quick: quick === 1 };
}
export function lmGuiNaFinish(p: PlayerRecord | undefined, secsRaw: unknown, now = Date.now()) {
  const s = lmStateOf(p, now);
  if (s.guiNaStartAt <= 0) return { ok: false, rewards: [] as [string, number][] };
  s.guiNaStartAt = 0;
  const secs = Math.max(0, intOf(secsRaw as string | number, 999));
  const fast = secs > 0 && secs <= 30;
  const rewards = lmRewards(lmConst(fast ? 'speedReward1' : 'tieJiangRewards', 'I0020014,10'));
  s.guiNaWins += 1;
  if (secs > 0) s.guiNaBestS = s.guiNaBestS && s.guiNaBestS > 0 ? Math.min(s.guiNaBestS, secs) : secs;
  return { ok: true, rewards };
}
export function lmFishStart(p: PlayerRecord | undefined, fishIdRaw: unknown, now = Date.now()) {
  const fishId = String(fishIdRaw ?? '');
  const cfg = lmFishCfg(fishId);
  if (!cfg) return { ok: false, reason: 'unknown-fish' };
  const s = lmStateOf(p, now);
  const row = s.fish[fishId] ?? { startAt: 0, freeUsed: 0, caught: 0 };
  row.startAt = now;
  if (row.freeUsed < cfg.freeTimes) row.freeUsed += 1;
  s.fish[fishId] = row;
  return { ok: true, fishId };
}
export function lmFishFinish(p: PlayerRecord | undefined, fishIdRaw: unknown, now = Date.now()) {
  const fishId = String(fishIdRaw ?? '');
  const s = lmStateOf(p, now);
  const row = s.fish[fishId];
  if (!row || row.startAt <= 0) return { ok: false, rewards: [] as [string, number][] };
  row.startAt = 0;
  row.caught += 1;
  return { ok: true, rewards: [lmFishReward(fishId, row.caught)] as [string, number][] };
}

export interface FlagCfg { id: string; color: string[]; moRen: string[]; fromWho: number }
export function lmFlagCfgs(): FlagCfg[] {
  return rows('GuildFlagData').map((r) => ({
    id: String(r[0] ?? ''),
    color: arrOf(r[6]),
    moRen: arrOf(r[7]),
    fromWho: intOf(r[2], 0),
  })).filter((x) => x.id.length > 0);
}
export function lmFlagDefault(): string {
  const all = lmFlagCfgs();
  const bg = all.find((x) => x.fromWho === 1 && x.moRen[0] === '1') ?? all.find((x) => x.fromWho === 1);
  const icon = all.find((x) => x.fromWho === 2 && x.moRen[0] === '1') ?? all.find((x) => x.fromWho === 2);
  if (!bg || !icon) return '';
  return [bg.id, bg.moRen[1] ?? bg.color[0] ?? '', icon.id, icon.moRen[1] ?? icon.color[0] ?? ''].join(',');
}
/** 严格校验客户端提交的 bg,bgColor,icon,iconColor。 */
export function lmFlagValidate(raw: unknown): string | undefined {
  const p = String(raw ?? '').split(',');
  if (p.length !== 4) return undefined;
  const all = lmFlagCfgs();
  const bg = all.find((x) => x.fromWho === 1 && x.id === p[0]);
  const icon = all.find((x) => x.fromWho === 2 && x.id === p[2]);
  const colorOk = (v: string) => /^[0-9A-Fa-f]{6}$/.test(v);
  if (!bg || !icon || !colorOk(p[1]) || !colorOk(p[3])) return undefined;
  return p.join(',');
}
