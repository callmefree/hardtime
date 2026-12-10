/**
 * 第 147 轮：国庆活动 Eleven 族 1432 / 1434 / 1435 / 1437 / 1439。
 *
 * 五个号在 HOT 表有 req/resp、OLD 表整段没有条目（HOT-only），handler 先判 isHot()，
 * 旧表只回 code 帧。所有 payload 都遵循 protobufjs defaults:false 的非空纪律：
 *  - 1432 IntStrs：strs 必须 >=1 且是 ElevenSignedData / ElevenSignedAwardData 的真实 id，
 *    否则 ElevenSignedDlg.getPanelReward 里 m.getData(...).item[0][0] 会读到 undefined。
 *  - 1434 IntStrs：客户端只判 code，但 1433 的 FundInfo.list 必非空（由 actFundPayload 保证）。
 *  - 1435 FundInfo：复用 actFundPayload(eve)，list 12 行、it2 全 0。
 *  - 1437 IntMsg：客户端 callback 只读 code。
 *  - 1439 无 resp：ctx.push 空帧（不是 ctx.ack，coverage 认 push 不认 ack）。
 */
import { readFileSync } from 'node:fs';
import { actFundPayload } from '../shared/activity/activities.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

function idsOf(name: string): string[] {
  return readTable(name).map((r) => String(r.id ?? '')).filter((x) => x !== '');
}

/** 1432 签到/累计奖励领取：id 选配置表（0=ElevenSignedData，非 0=AwardData），strs 是命中行 id。 */
export function elevenSignedRewardPayload(d?: { intValue?: number; strValue?: string } | null) {
  const req = String(d?.strValue ?? '');
  const signed = idsOf('ElevenSignedData');
  const award = idsOf('ElevenSignedAwardData');
  // ElevenSignedData 的 id 1..13 覆盖所有请求 id；只有「只出现在 AwardData」的 id 才切到 Award 表。
  const useAward = award.includes(req) && !signed.includes(req);
  const pool = useAward ? award : signed;
  const hit = pool.includes(req) ? req : (pool[0] ?? '1');
  return { id: useAward ? 1 : 0, strs: [hit] };
}

function parseElevenItems(raw: string | undefined): [string, number][] {
  const items: [string, number][] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',');
    const tid = (parts[0] ?? '').trim();
    const cnt = Math.floor(Number(parts[1] ?? 0) || 0);
    if (tid && cnt > 0) items.push([tid, cnt]);
  }
  return items;
}

/** 1432 国庆签到/累签真实领取：intValue=1 走 ElevenSignedAwardData，否则走 ElevenSignedData。 */
export function elevenSignedClaim(
  p: Record<string, unknown> | null | undefined,
  d?: { intValue?: number; strValue?: string } | null
): { ok: boolean; reason?: string; items: [string, number][]; payload: { id: number; strs: string[] } } {
  const id = String(d?.strValue ?? '').trim();
  const isAward = Number(d?.intValue) === 1;
  if (!p || !id) return { ok: false, reason: 'bad-args', items: [], payload: { id: isAward ? 1 : 0, strs: [] } };
  const el = (p.eleven ??= {}) as { signClaimed?: string[]; awardClaimed?: string[] };
  el.signClaimed ??= [];
  el.awardClaimed ??= [];

  if (isAward) {
    const row = readTable('ElevenSignedAwardData').find((r) => String(r.id ?? '') === id);
    if (!row) return { ok: false, reason: 'no-config', items: [], payload: { id: 1, strs: [] } };
    const needDays = Math.floor(Number(row.day ?? 0) || 0);
    if (el.signClaimed.length < needDays) return { ok: false, reason: 'not-enough-days', items: [], payload: { id: 1, strs: [] } };
    if (el.awardClaimed.includes(id)) return { ok: false, reason: 'already-claimed', items: [], payload: { id: 1, strs: [] } };
    const items = parseElevenItems(row.item);
    if (!items.length) return { ok: false, reason: 'bad-config', items: [], payload: { id: 1, strs: [] } };
    el.awardClaimed.push(id);
    return { ok: true, items, payload: { id: 1, strs: [id] } };
  }

  const row = readTable('ElevenSignedData').find((r) => String(r.id ?? '') === id);
  if (!row) return { ok: false, reason: 'no-config', items: [], payload: { id: 0, strs: [] } };
  if (el.signClaimed.includes(id)) return { ok: false, reason: 'already-claimed', items: [], payload: { id: 0, strs: [] } };
  const items = parseElevenItems(row.item);
  if (!items.length) return { ok: false, reason: 'bad-config', items: [], payload: { id: 0, strs: [] } };
  el.signClaimed.push(id);
  return { ok: true, items, payload: { id: 0, strs: [id] } };
}

/** 1434 通行证领奖：客户端只读 code，body 给一条合法 IntStrs。 */
export function elevenPassRewardPayload() {
  return { id: 0, strs: ['1'] };
}

/** 1435 活跃度购买：FundInfo.list 必非空（ElevenPassDlg.updatePanel 无条件 sort）。 */
export function elevenFundPayload() {
  return actFundPayload('eve');
}

/** 1437 礼包领取：IntMsg，客户端 callback 只读 code。 */
export function elevenGiftAckPayload() {
  return { it: 0 };
}
