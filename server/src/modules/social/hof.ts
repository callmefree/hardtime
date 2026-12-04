// 第 175 轮：名人堂 Hof 621 / 622 / 624。
//
// 客户端 client-hot/HofManager.ts：
//   onGetHofMsg -> C2S_621 -> 遍历 t.list，每项 initHofMsg(s.list, s.verNum)，
//   initHofMsg 以 info.id 为键（即配置表 mingRenTangData.id，例如 MRT0001），
//   因此服务端必须按配置 id 下发 info，不能再用玩家 id 冒充。
//   HOF 面板的 state：1 未达成 / 2 可领取 / 3 已领取；只有 2 会显示领取按钮。
//   C2S_622 是一键领取（strValue=页签 type1 的序号），客户端回调 0 后只改本地 state，
//   所以服务端必须真实落库并在下一次 621 回 state=3。
//   C2S_624 查看名人堂玩家 -> AccPlayerInfo{playerInfo,id,longValue}，
//   空 playerInfo 会让 GuildRoleDlgUI 解引用崩溃，必须给完整 viewPlayerOf。
//
// 配置表 mingRenTangData.txt 共 255 数据行，列：
//   id|verNum|dec|finishCondition|finishConditionPars|type1|type2|jobLimit|awards|pic|sort
// 本地只拟合 F_PlayerVocLevel（等级 + 职业）；F_CopyMapSucc / F_CopyMapSuccVoc
// 需要真实副本通关记录，服务端没有官方通关日志，一律按未达成处理（诚实边界）。

import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { viewPlayerOf, zhanliOf } from '../../core/playerview.ts';

const SEP = String.fromCharCode(96);
const TABLE = 'mingRenTangData.txt';

export interface HofRow {
  id: string;
  verNum: number;
  dec: string;
  finishCondition: string;
  pars: number[];
  type1: number;
  type2: number;
  jobLimit: number;
  awards: [string, number][];
  pic: string;
  sort: number;
}

let cache: HofRow[] | null = null;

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

export function hofRows(): HofRow[] {
  if (cache) return cache;
  const out: HofRow[] = [];
  try {
    const text = readFileSync(new URL('../../../data/config/' + TABLE, import.meta.url), 'utf8');
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter((l) => l.trim() && !l.startsWith('//'));
    for (const line of lines.slice(2)) {
      const c = line.split(SEP);
      if (c.length < 11) continue;
      out.push({
        id: c[0].trim(),
        verNum: intOf(c[1]),
        dec: c[2],
        finishCondition: c[3].trim(),
        pars: String(c[4] ?? '').split(',').map(intOf),
        type1: intOf(c[5]),
        type2: intOf(c[6]),
        jobLimit: intOf(c[7]),
        awards: parseAwards(c[8]),
        pic: c[9],
        sort: intOf(c[10]),
      });
    }
  } catch {
    // 缺表时保持空列表，不阻塞登录
  }
  cache = out;
  return out;
}

export function hofRowById(idRaw: string): HofRow | null {
  const id = String(idRaw ?? '').trim();
  return hofRows().find((r) => r.id === id) ?? null;
}

/** 只拟合等级类条件；副本类条件没有官方通关日志，一律未达成。 */
export function hofQualified(p: PlayerRecord | null | undefined, row: HofRow): boolean {
  if (!p) return false;
  if (row.finishCondition === 'F_PlayerVocLevel') {
    const needLv = intOf(row.pars[0]);
    const needVoc = row.pars.length > 1 ? intOf(row.pars[1]) : 0;
    if (needLv > 0 && p.lv < needLv) return false;
    if (needVoc > 0 && intOf(p.vocation) !== needVoc) return false;
    if (row.jobLimit > 0 && needVoc === 0 && intOf(p.vocation) !== row.jobLimit) return false;
    return true;
  }
  return false;
}

export function hofStateOf(p: PlayerRecord | null | undefined, row: HofRow): number {
  if (!p) return 1;
  const claimed = p.hofClaimed ?? {};
  if (intOf(claimed[row.id]) > 0) return 3;
  return hofQualified(p, row) ? 2 : 1;
}

function infoOf(p: PlayerRecord, row: HofRow, state: number) {
  return {
    time: Math.floor(Date.now() / 1000),
    id: row.id,
    playerInfo: [viewPlayerOf(p)],
    state,
    leaderId: p.id,
    verNum: row.verNum,
    isMyFinish: state >= 2 ? 1 : 0,
  };
}

/** 621 载荷：只发「已达成/已领取」的行，未达成行由客户端默认 state=1；
 *  若一行都没有，至少发第一行 state=1，保证 list 非空（HOT 适配探针与客户端都读 list[0]）。 */
export function hofPayload(p: PlayerRecord | null | undefined, hot: boolean): Record<string, unknown> {
  const raw: Record<string, unknown>[] = [];
  if (p) {
    for (const row of hofRows()) {
      const state = hofStateOf(p, row);
      if (state >= 2) raw.push(infoOf(p, row, state));
    }
    if (raw.length === 0 && hofRows().length > 0) raw.push(infoOf(p, hofRows()[0], 1));
  }
  if (hot) return { list: [{ list: raw, verNum: 0 }] };
  return { list: raw };
}

/** 623：单行名人堂状态推送。客户端 HofManager.updateHofData(e) 用 e.id 找配置行，必须给真 id。 */
export function hofInfoPayload(p: PlayerRecord | null | undefined, idRaw: unknown) {
  if (!p) return null;
  const row = hofRowById(String(idRaw ?? ''));
  if (!row) return null;
  return infoOf(p, row, hofStateOf(p, row));
}

export interface HofClaimResult {
  ok: boolean;
  type1: number;
  rows: string[];
  awards: [string, number][];
  reason?: string;
}

/** 一键领取：strValue 是客户端 bottomTab.selectIndex+1，对应配置 type1。 */
export function hofClaim(p: PlayerRecord | null | undefined, typeRaw: unknown): HofClaimResult {
  const type1 = intOf(typeRaw);
  if (!p) return { ok: false, type1, rows: [], awards: [], reason: 'no-player' };
  if (type1 < 1 || type1 > 4) return { ok: false, type1, rows: [], awards: [], reason: 'bad-tab' };
  const claimed = (p.hofClaimed ??= {});
  const rows: string[] = [];
  const awards: [string, number][] = [];
  for (const row of hofRows()) {
    if (row.type1 !== type1) continue;
    if (hofStateOf(p, row) !== 2) continue;
    claimed[row.id] = 1;
    rows.push(row.id);
    awards.push(...row.awards);
  }
  return { ok: true, type1, rows, awards };
}

/** 624：查看名人堂玩家。HOT 请求是 Id2MsgVer{str1=页签, str2=玩家 id}。 */
export function hofViewPayload(p: PlayerRecord | null | undefined, target: PlayerRecord | null | undefined) {
  const who = target ?? p;
  if (!who) return null;
  return {
    playerInfo: [viewPlayerOf(who, { isLook: 1 })],
    id: who.id,
    longValue: [zhanliOf(who)],
  };
}
