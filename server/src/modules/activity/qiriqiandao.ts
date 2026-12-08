// 第 151 轮：七日签到（so_qiriqiandao）1941 / 1942 载荷构造。
// 1941 bodyless -> QDInfo（SevenDaySignedManager.addEvent(S2C_1941) 红点源 + sevenDaySignedDlg.onShowView）
// 1942 IdMsg{str:配置 id} -> IntStrs（sevenDaySignedDlg.showAward 迭代 strs 取奖励，再回发 1941）
// 配置：sevenDaySignedData.txt（id/day/item/desc，7 行）、LeiJiRewardData.txt（id/day/item/ress，5 行）。
// 全部 HOT-only（旧表 msgmap 无 1941/1942），handler 层 isHot gate。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CACHE = new Map<string, string[][]>();
function rows(name: string): string[][] {
  let r = CACHE.get(name);
  if (r) return r;
  try {
    r = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(String.fromCharCode(10)).slice(2)
      .filter((l) => l.trim().length > 0)
      .map((l) => l.replace(String.fromCharCode(13), '').split(SEP));
  } catch { r = []; }
  CACHE.set(name, r);
  return r;
}
const intOf = (v: string | number | undefined, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };

export interface QdState { loginDays: number; claimed: string[]; }

/** 登录天数上限按签到配置行数（7），默认第 1 天可领。 */
export const QD_MAX_DAYS = 7;

export function qdState(p: { qiriqiandao?: QdState }): QdState {
  const all = (p.qiriqiandao ??= { loginDays: 1, claimed: [] });
  if (!Number.isFinite(all.loginDays) || all.loginDays < 1) all.loginDays = 1;
  if (all.loginDays > QD_MAX_DAYS) all.loginDays = QD_MAX_DAYS;
  if (!Array.isArray(all.claimed)) all.claimed = [];
  return all;
}

/**
 * 第 20O 轮：「今天是第几天」只认真实累计登录天数（p.loginDays，由 auth 按自然日 +1）。
 * 旧实现把 loginDays 反过来用 claimed.length 自抬（1 + st.claimed.length），于是连点 7 次
 * C2S_1942 就能把 7 档全部置成已领（用户「签到可以不受限制直接领取完成」）。
 * 官服 1941 抓包（captures/official/20261123-1902：loginDays=3，awards 3/2/2/1…）证明真门槛是登录天数：
 * day <= loginDays 的档可以同时是 2（补领），已领才是 3。
 */
export function qdDaysOf(p: { qiriqiandao?: QdState; loginDays?: number }): number {
  const st = qdState(p);
  const real = intOf(p.loginDays, 0);
  const days = real > 0 ? real : st.loginDays;
  return Math.max(1, Math.min(QD_MAX_DAYS, days));
}

/** 第 20O 轮：配置行 item 列（I0080098,1 或 I0080098,1;10002,880000）拆成 [tempId, count][]。 */
export function qdItems(row: string[]): [string, number][] {
  const out: [string, number][] = [];
  for (const seg of String(row[2] ?? '').split(';')) {
    const [tid, n] = seg.split(',');
    const id = String(tid ?? '').trim();
    const cnt = intOf(n, 0);
    if (id.length > 0 && cnt > 0) out.push([id, cnt]);
  }
  return out;
}

export function qdRows(): string[][] { return rows('sevenDaySignedData'); }
export function qdLeiRows(): string[][] { return rows('LeiJiRewardData'); }

/** 1941 QDInfo：awards/leiJiAwards 必 >=1 行（protobufjs defaults:false 下空 repeated = undefined，客户端 .filter/.length 会炸）。 */
export function qdInfoPayload(p: { qiriqiandao?: QdState }, now = Date.now()) {
  const st = qdState(p);
  const days = qdDaysOf(p as { qiriqiandao?: QdState; loginDays?: number });
  const dayRows = qdRows();
  const awards = dayRows.map((r) => {
    const day = intOf(r[1], intOf(r[0]));
    const claimed = st.claimed.includes(r[0]);
    const state = claimed ? 3 : day <= days ? 2 : 1;
    return { qdIndex: intOf(r[0]), state };
  });
  const leiJiAwards = qdLeiRows().map((r) => ({ id: String(r[0]), state: intOf(r[1]) <= days ? 1 : 0 }));
  return {
    loginDays: days,
    difday: 0,
    awards: awards.length ? awards : [{ qdIndex: 1, state: 2 }],
    leiJiAwards: leiJiAwards.length ? leiJiAwards : [{ id: '1', state: 0 }],
    // 客户端把所有活动结束时间当毫秒字符串；本地顺延 7 天，避免过期后页签全隐藏。
    hdEndTime: String(now + 7 * 86400e3),
  };
}

/**
 * 1942：按配置 id 领取。第 20O 轮修「一次领完全部 7 天」：
 *   - 新增天数闸门 day > days ⇒ 拒绝（days = 真实登录天数）；
 *   - loginDays 不再由 claimed 条数自抬（旧实现 1 + st.claimed.length）；
 *   - 返回 items，供 handler 走 grantSignItems 真发奖（旧实现一件都不发）。
 */
export function qdClaim(p: { qiriqiandao?: QdState; loginDays?: number }, idRaw: unknown): { ok: boolean; reason?: string; payload: { id: number; strs: string[] }; items: [string, number][] } {
  const key = String(idRaw ?? '');
  const row = qdRows().find((r) => r[0] === key || r[1] === key);
  if (!row) return { ok: false, reason: 'no-row', payload: { id: intOf(key, 0), strs: [] }, items: [] };
  const st = qdState(p);
  const day = intOf(row[1], intOf(row[0]));
  const days = qdDaysOf(p);
  if (st.claimed.includes(row[0])) return { ok: false, reason: 'claimed', payload: { id: intOf(row[0]), strs: [] }, items: [] };
  if (day > days) return { ok: false, reason: 'too-early', payload: { id: intOf(row[0]), strs: [] }, items: [] };
  st.claimed.push(row[0]);
  return { ok: true, payload: { id: intOf(row[0]), strs: [row[0]] }, items: qdItems(row) };
}
