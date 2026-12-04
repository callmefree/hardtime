// 第 176 轮：限时礼包 TimeGift 601 / 602 / 603 / 604。
//
// 客户端 client-hot/LimitTimeGiftManager.ts：
//   S2C_601 / S2C_602 -> updateNormalGiftData / updateSpecialGiftData，载荷 TimeGiftInfo{repeated Gift gift}，
//   Gift{id,leftTime,status}；leftTime 是「剩余秒数」，status 0 生效 / 1 结束（getShortTimeGift 只收 leftTime>0 && status==0）。
//   登录时 initLimitTimeGiftData(t) 还会从 S2C_4 的 normalGiftInfo.gift / specialGiftInfo.gift 直接读一遍。
//   client-hot/LimitGiftDlg.ts：btnGet 发 C2S_603{str:配置 id}，回调把返回赋给 votLimitGiftInfo；
//   intValue 0=可买 / 1=可领 / 2=无按钮，strValue 是到期时间戳（秒），客户端用 Number(strValue)-svrCurTime 起倒计时。
//   C2S_604 只在部分小游戏平台发，回同样的 votLimitGiftInfo。
//
// 配置表：
//   limitNormalGifData.txt  id|triggerCondition|triggerConditionPars|name|awards|price|bottonTxt|maxTime|giftId|icon01|share
//   limitSpecialGifData.txt id|triggerCondition|triggerConditionPars|groupId|name|type|giftId|oldPrice|currPrice|awards|bottonTxt|icon01|icon02|icon03|maxTime|group
//   VotLimitGiftData.txt    id|triggerCondition|triggerConditionPars|mainType|type|zhiye|name|awards|price|bottonTxt|maxTime|giftId|icon01
//
// 诚实边界：没有充值/购买链路，普通/特殊礼包只下发倒计时（status 恒 0 直到过期）；
// 603 的 1 元特惠礼包按「可直接领取」建模（intValue=1），领取后置 2，不校验真实支付。

import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface TgRow {
  id: string;
  cond: string;
  pars: number[];
  groupId: number;
  name: string;
  awards: [string, number][];
  maxTime: number;
  giftId: string;
  zhiye?: string;
}

export interface TgGift {
  id: string;
  leftTime: number;
  status: number;
}

export interface TgStore {
  start?: Record<string, number>;
  claimed?: Record<string, number>;
  votStart?: number;
  votClaimed?: number;
  votId?: string;
}

function intOf(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : 0;
}

function parseAwards(raw: string): [string, number][] {
  const out: [string, number][] = [];
  for (const part of String(raw ?? '').split(';')) {
    const bits = part.split(',');
    if (bits.length < 2) continue;
    const id = bits[0].trim();
    const n = intOf(bits[1]);
    if (id && n > 0) out.push([id, n]);
  }
  return out;
}

function loadTable(name: string): string[][] {
  try {
    const text = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8');
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim() && !l.startsWith('//'));
    return lines.slice(2).map((l) => l.split(SEP));
  } catch {
    return [];
  }
}

let normalCache: TgRow[] | null = null;
let specialCache: TgRow[] | null = null;
let votCache: TgRow[] | null = null;

export function tgNormalRows(): TgRow[] {
  if (normalCache) return normalCache;
  const out: TgRow[] = [];
  for (const c of loadTable('limitNormalGifData.txt')) {
    if (c.length < 9 || !c[0].trim()) continue;
    out.push({
      id: c[0].trim(), cond: c[1].trim(), pars: String(c[2] ?? '').split(',').map(intOf),
      groupId: 0, name: c[3], awards: parseAwards(c[4]), maxTime: intOf(c[7]), giftId: c[8].trim(),
    });
  }
  normalCache = out;
  return out;
}

export function tgSpecialRows(): TgRow[] {
  if (specialCache) return specialCache;
  const out: TgRow[] = [];
  for (const c of loadTable('limitSpecialGifData.txt')) {
    if (c.length < 15 || !c[0].trim()) continue;
    out.push({
      id: c[0].trim(), cond: c[1].trim(), pars: String(c[2] ?? '').split(',').map(intOf),
      groupId: intOf(c[3]), name: c[4], awards: parseAwards(c[9]), maxTime: intOf(c[14]), giftId: c[6].trim(),
    });
  }
  specialCache = out;
  return out;
}

export function tgVotRows(): TgRow[] {
  if (votCache) return votCache;
  const out: TgRow[] = [];
  for (const c of loadTable('VotLimitGiftData.txt')) {
    if (c.length < 12 || !c[0].trim()) continue;
    out.push({
      id: c[0].trim(), cond: c[1].trim(), pars: String(c[2] ?? '').split(',').map(intOf),
      groupId: 0, name: c[6], awards: parseAwards(c[7]), maxTime: intOf(c[10]), giftId: c[11].trim(),
      zhiye: String(c[5] ?? ''),
    });
  }
  votCache = out;
  return out;
}

export function tgStateOf(p: PlayerRecord): TgStore {
  const anyP = p as unknown as { timeGift?: TgStore };
  if (!anyP.timeGift) anyP.timeGift = {};
  const st = anyP.timeGift;
  if (!st.start) st.start = {};
  if (!st.claimed) st.claimed = {};
  return st;
}

function leftOf(st: TgStore, row: TgRow, now: number): number {
  if (!row.maxTime) return 0;
  const start = st.start?.[row.id];
  if (!start) {
    if (st.start) st.start[row.id] = now;
    return row.maxTime;
  }
  const left = Math.floor((start + row.maxTime * 1000 - now) / 1000);
  return left > 0 ? left : 0;
}

// 客户端不变量（第 234 轮，真机世界层空白根因）：
//   client-hot/LimitTimeGiftManager.ts 的 onSetGiftData 在 _isUpdate=false（登录首帧）时按
//   `t.leftTime||t[0].leftTime` 取排序键。普通礼包是对象，leftTime===0 时 `||` 回落到 t[0]
//   （undefined）⇒ 抛 TypeError。该异常发生在 S2C_4 的逗号表达式里（initLimitTimeGiftData 之后
//   还有 doEnterMap / GlobalData.player 赋值），一旦抛出就整条链中断 ⇒ 地图层永不创建、世界区空白。
//   所以过期条目不能带 leftTime<=0 发出去；但也不能整条砍掉——客户端 UI 靠 status==1 过滤
//   （LimitTimeGiftDlgUI 的 `if(!e.every((t=>1==t.status)))` / `else if(1!=e.status)`），
//   不发会让面板少页且丢「已结束」态。结论：过期条目保留、status=1、leftTime 抬到最小正值 1 秒
//   （calculateRemainingTime 立刻归零 ⇒ 倒计时显示 0，不撒谎）。
//   兜底写在 giftOf 本身，任何新增发送点都自动带上，不依赖调用方记得包一层。
//   同理空列表整帧不发：specialGiftInfo 若编码成 {}，客户端 onGetSpecialData(undefined) 会
//   `t.reduce` 崩（与 F37 空载荷同源）。
const EXPIRED_LEFT = 1;

function giftOf(st: TgStore, row: TgRow, now: number): TgGift {
  const left = leftOf(st, row, now);
  return left > 0
    ? { id: row.id, leftTime: left, status: 0 }
    : { id: row.id, leftTime: EXPIRED_LEFT, status: 1 };
}

export function tgNormalPayload(p: PlayerRecord, now = Date.now()): { gift: TgGift[] } {
  const st = tgStateOf(p);
  return { gift: tgNormalRows().map((r) => giftOf(st, r, now)) };
}

export function tgSpecialPayload(p: PlayerRecord, now = Date.now()): { gift: TgGift[] } {
  const st = tgStateOf(p);
  return { gift: tgSpecialRows().map((r) => giftOf(st, r, now)) };
}

export function tgLoginPayloads(p: PlayerRecord, now = Date.now()): Record<string, { gift: TgGift[] }> {
  const out: Record<string, { gift: TgGift[] }> = {};
  // 空列表整帧不发（客户端 initLimitTimeGiftData 两处都是 t.normalGiftInfo && / t.specialGiftInfo && 守卫，
  // 缺字段安全；而发 {} 或不带 gift 的对象会让 onGetSpecialData(undefined) 走 reduce/undefined.length）。
  // 注意判 length 不判数组真值：[] 在真值判断里为真，写 if (nu.gift) 是恒真分支（本轮自查时修掉）。
  const nu = tgNormalPayload(p, now);
  if (nu.gift.length) out.normalGiftInfo = nu;
  const sp = tgSpecialPayload(p, now);
  if (sp.gift.length) out.specialGiftInfo = sp;
  return out;
}

/** 与 client-hot/LimitGiftDlg.onLoad 的筛选完全一致：F_PlayerLv + pars[0]==1 + zhiye 包含职业。 */
export function tgVotRowFor(p: PlayerRecord | null | undefined): TgRow | null {
  const rows = tgVotRows();
  if (!rows.length) return null;
  const voc = String(p?.vocation ?? '');
  for (const r of rows) {
    if (r.cond === 'F_PlayerLv' && r.pars.length === 1 && r.pars[0] === 1) {
      const zhiye = String(r.zhiye ?? '');
      if (!zhiye || zhiye.split(';').includes(voc)) return r;
    }
  }
  return rows[0];
}

export function tgVotInfo(p: PlayerRecord, now = Date.now()): { intValue: number; strValue: string } {
  const st = tgStateOf(p);
  const row = tgVotRowFor(p);
  if (!row) return { intValue: 2, strValue: String(Math.floor(now / 1000)) };
  if (st.votId !== row.id) {
    st.votId = row.id;
    st.votStart = now;
    st.votClaimed = 0;
  }
  if (!st.votStart) st.votStart = now;
  const expire = Math.floor((st.votStart + row.maxTime * 1000) / 1000);
  const alive = st.votStart + row.maxTime * 1000 > now;
  const intValue = st.votClaimed ? 2 : alive ? 1 : 2;
  return { intValue, strValue: String(expire) };
}

export function tgVotClaim(p: PlayerRecord, now = Date.now()): { ok: boolean; info: { intValue: number; strValue: string }; awards: [string, number][]; reason?: string } {
  const st = tgStateOf(p);
  const row = tgVotRowFor(p);
  if (!row) return { ok: false, info: { intValue: 2, strValue: String(Math.floor(now / 1000)) }, awards: [], reason: 'no-row' };
  const before = tgVotInfo(p, now);
  if (st.votClaimed) return { ok: false, info: before, awards: [], reason: 'claimed' };
  if (before.intValue !== 1) return { ok: false, info: before, awards: [], reason: 'closed' };
  st.votClaimed = 1;
  st.claimed![row.id] = 1;
  return { ok: true, info: tgVotInfo(p, now), awards: row.awards };
}
