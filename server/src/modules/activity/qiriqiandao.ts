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

export function qdRows(): string[][] { return rows('sevenDaySignedData'); }
export function qdLeiRows(): string[][] { return rows('LeiJiRewardData'); }

/** 1941 QDInfo：awards/leiJiAwards 必 >=1 行（protobufjs defaults:false 下空 repeated = undefined，客户端 .filter/.length 会炸）。 */
export function qdInfoPayload(p: { qiriqiandao?: QdState }, now = Date.now()) {
  const st = qdState(p);
  const dayRows = qdRows();
  const awards = dayRows.map((r) => {
    const day = intOf(r[1], intOf(r[0]));
    const claimed = st.claimed.includes(r[0]);
    const state = claimed || day < st.loginDays ? 3 : day === st.loginDays ? 2 : 1;
    return { qdIndex: intOf(r[0]), state };
  });
  const leiJiAwards = qdLeiRows().map((r) => ({ id: String(r[0]), state: intOf(r[1]) <= st.loginDays ? 1 : 0 }));
  return {
    loginDays: st.loginDays,
    difday: 0,
    awards: awards.length ? awards : [{ qdIndex: 1, state: 2 }],
    leiJiAwards: leiJiAwards.length ? leiJiAwards : [{ id: '1', state: 0 }],
    // 客户端把所有活动结束时间当毫秒字符串；本地顺延 7 天，避免过期后页签全隐藏。
    hdEndTime: String(now + 7 * 86400e3),
  };
}

/** 1942：按配置 id 领取；成功把该天记入 claimed 并推进 loginDays，strs 返回命中的配置 id（>=1 行）。 */
export function qdClaim(p: { qiriqiandao?: QdState }, idRaw: unknown): { ok: boolean; payload: { id: number; strs: string[] } } {
  const key = String(idRaw ?? '');
  const row = qdRows().find((r) => r[0] === key || r[1] === key);
  if (!row) return { ok: false, payload: { id: intOf(key, 0), strs: [] } };
  const st = qdState(p);
  if (!st.claimed.includes(row[0])) st.claimed.push(row[0]);
  st.loginDays = Math.min(QD_MAX_DAYS, Math.max(st.loginDays, 1 + st.claimed.length));
  return { ok: true, payload: { id: intOf(row[0]), strs: [row[0]] } };
}
