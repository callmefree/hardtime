/**
 * 第 192 轮：副本次数（FubenConfig.freeTimes + GM 授予）。
 *
 * 协议：
 *   S2C_4 LoginPlayerExtendRes.fbFreeEnterCount repeated SImap（两表 tag 16）
 *   S2C_315 SImap（两表 resp；S2C-only）
 *   C2S_209 IdMsg{str:mapId} 副本大厅「免费进入」
 *
 * 口径：
 *   left = FubenConfig.freeTimes + GM 当日授予 - 当日已用。
 *   当前表 freeTimes 全 0，所以普通玩家登录看到空列表是真实状态；
 *   GM fbFree,<mapId>,<n> 只在内网连接可用，用于测试。
 *   本模型只记账/推送，不做进入拦截：服务端原本就不校验副本门票，
 *   突然拦截会改变既有可玩性。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface FbFreeState {
  day?: string;
  used?: Record<string, number>;
  granted?: Record<string, number>;
}

export interface FbFreeRow {
  key: string;
  value: number;
}

let cfgFree: Map<string, number> | null = null;

function loadCfg(): Map<string, number> {
  const m = new Map<string, number>();
  try {
    const text = readFileSync(new URL('../../../../data/config/FubenConfig.txt', import.meta.url), 'utf8');
    const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2) return m;
    const head = lines[0].split(SEP).map((s) => s.trim());
    const col = head.indexOf('freeTimes');
    if (col < 0) return m;
    for (let i = 2; i < lines.length; i++) {
      const r = lines[i].split(SEP);
      const id = String(r[0] ?? '').trim();
      if (!id) continue;
      const n = Math.trunc(Number(r[col] ?? 0));
      m.set(id, Number.isFinite(n) && n > 0 ? n : 0);
    }
  } catch {
    // 表缺失 ⇒ 空表；登录仍下发空数组，不阻塞登录。
  }
  return m;
}

function cfg(): Map<string, number> {
  return (cfgFree ??= loadCfg());
}

export function fbFreeDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** 该图配置的每日免费次数；未知图返回 null（不是 0，便于 GM 拒绝未知 id）。 */
export function fbCfgFree(mapId: string): number | null {
  const id = String(mapId ?? '').trim();
  if (!id) return null;
  const v = cfg().get(id);
  return v === undefined ? null : v;
}

function ensure(p: PlayerRecord, now = Date.now()): FbFreeState {
  const day = fbFreeDayKey(now);
  const st = (p.fbFree ??= {});
  if (String(st.day ?? '') !== day) {
    st.day = day;
    st.used = {};
    st.granted = {};
  }
  st.used ??= {};
  st.granted ??= {};
  return st;
}

export function fbFreeLeft(p: PlayerRecord | null | undefined, mapId: string, now = Date.now()): number {
  if (!p) return 0;
  const base = fbCfgFree(mapId);
  if (base === null) return 0;
  const st = ensure(p, now);
  const id = String(mapId ?? '').trim();
  const grant = Math.max(0, Math.trunc(Number(st.granted?.[id] ?? 0)) || 0);
  const used = Math.max(0, Math.trunc(Number(st.used?.[id] ?? 0)) || 0);
  return Math.max(0, base + grant - used);
}

/** 登录/变更后的全量行；只返回 left>0 的图（客户端对 0 会 delete）。 */
export function fbFreeRows(p: PlayerRecord | null | undefined, now = Date.now()): FbFreeRow[] {
  if (!p) return [];
  const out: FbFreeRow[] = [];
  for (const id of cfg().keys()) {
    const left = fbFreeLeft(p, id, now);
    if (left > 0) out.push({ key: id, value: left });
  }
  return out;
}

/** 进入副本时消费一次；返回剩余次数，-1 = 没有可用免费次数（不扣、不拦）。 */
export function fbFreeConsume(p: PlayerRecord | null | undefined, mapId: string, now = Date.now()): number {
  if (!p) return -1;
  const id = String(mapId ?? '').trim();
  if (fbCfgFree(id) === null) return -1;
  const left = fbFreeLeft(p, id, now);
  if (left <= 0) return -1;
  const st = ensure(p, now);
  st.used![id] = Math.max(0, Math.trunc(Number(st.used?.[id] ?? 0)) || 0) + 1;
  return left - 1;
}

export interface FbFreeGrantResult {
  ok: boolean;
  left: number;
  reason?: string;
}

/** GM 授予当日次数（只加当天池，跨日随 used 一起清零）。 */
export function fbFreeGrant(p: PlayerRecord | null | undefined, mapId: string, n: number, now = Date.now()): FbFreeGrantResult {
  if (!p) return { ok: false, left: 0, reason: 'no-player' };
  const id = String(mapId ?? '').trim();
  if (fbCfgFree(id) === null) return { ok: false, left: 0, reason: 'unknown-map' };
  const cnt = Math.trunc(Number(n) || 0);
  if (!(cnt > 0)) return { ok: false, left: 0, reason: 'bad-count' };
  const st = ensure(p, now);
  st.granted![id] = Math.max(0, Math.trunc(Number(st.granted?.[id] ?? 0)) || 0) + cnt;
  return { ok: true, left: fbFreeLeft(p, id, now) };
}

/** 第228轮：C2S_314 扫荡前置门禁——只判定，不扣次数（扣次数仍走 fbFreeConsume）。 */
export function fbFreeGate(p: PlayerRecord | null | undefined, mapId: string, now = Date.now()): { ok: boolean; left: number; reason?: string } {
  if (!p) return { ok: false, left: 0, reason: 'no-player' };
  const id = String(mapId ?? '').trim();
  if (fbCfgFree(id) === null) return { ok: false, left: 0, reason: 'unknown-map' };
  const left = fbFreeLeft(p, id, now);
  if (left <= 0) return { ok: false, left: 0, reason: 'no-count' };
  return { ok: true, left };
}

