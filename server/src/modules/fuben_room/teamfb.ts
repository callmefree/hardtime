/**
 * 第 144 轮：组队副本 TeamFuben 族（710 / 715 / 718 / 723 / 730）。
 *
 * 覆盖消息（HOT 热更表 vs 旧表 proto/msgmap.json 逐号实测）：
 *   C2S_710 RoomMatch{mapId, types[], type}   开始 / 取消组队副本匹配（旧表同型，无 resp）
 *   C2S_715 空包 → IntMsg{it}                 准备倒计时毫秒（旧表同型）
 *   C2S_718 IntStrMsg{strValue 队员id,intValue 方案序号}  伙伴方案设定（旧表是 IdMsg{str}，必须分流）
 *   C2S_723 IntStrMsg{strValue 队员id,intValue 方案序号}  伙伴方案切换（旧表无此号）
 *   C2S_730 空包 → Id2Msg{str1,str2}          副本状态（开服 / 压阵时间串，旧表无此号）
 *
 * 客户端硬约束（逐条实测，见 docs 第 144 轮段）：
 *   ① 710 的 types 是匹配面板勾选索引（0 基数字），type 0 开始 / 1 取消；回调只判 code ⇒ ctx.ack。
 *   ② 715 的字段名是 it（IntMsg），单位毫秒：TeamFubenEnterDlg 用 progBar.progress = leftTime / FubenReadyTime
 *      并每秒 leftTime -= 1000；it<=0 会立刻关面板并弹 SCRIPTFANYI000936 ⇒ 必须 >0。
 *   ③ 718/723 的 strValue 是队员 playerMsg.id（sN 形态），intValue 是方案序号（0 基，索引
 *      customProgramsCfg = SkillOrderData.txt 的行序）；客户端 723 回调三元签名第三参恒 undefined，
 *      只判 code，不要设计载荷。
 *   ④ 730 的 str1/str2 必须是字符串（TeamFubenCreateRoomDlg 用模板串拼进 oneMaxLvTime / onePLv20Time）。
 *
 * 诚实边界：
 *   - 没有跨玩家撮合引擎：710 开始匹配即在本地建单人大厅（与已实现的 C2S_310 同口径），
 *     匹配成功后仍走 709 开局；多真人排队撮合未建模。
 *   - 730 的时间串来自 TeamYaZhiData（本仓该表 0 数据行，压阵未开放）⇒ 两个字段给空串。
 *   - 724 / 725（祝福技能）受 fubenZhuFuData.txt 空表阻塞；726 客户端 S2C 回调是空函数，均不在本轮。
 */
import { readFileSync } from 'node:fs';
import { fubenRowOf } from '../shared/fuben/copyscene.ts';
import { programIndexOf, setProgramIndex } from './fubenroom.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

interface Table {
  head: string[];
  rows: string[][];
}

function readTable(name: string): Table {
  const raw = readFileSync(new URL('../../../data/config/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const head = (lines[0] ?? '').split(SEP);
  const rows = lines.slice(2).filter((l) => l.trim().length > 0).map((l) => l.split(SEP));
  return { head, rows };
}

function field(row: string[], head: string[], name: string): string {
  const i = head.indexOf(name);
  return i >= 0 ? String(row[i] ?? '') : '';
}

let _const: Map<string, string> | null = null;

function constMap(): Map<string, string> {
  if (_const) return _const;
  const m = new Map<string, string>();
  try {
    const lines = readFileSync(new URL('../../../data/config/ConstantData.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n');
    for (const line of lines) {
      const f = line.split(SEP);
      if (f.length >= 2 && f[0] && f[0].trim()) m.set(f[0].trim(), String(f[1] ?? '').trim());
    }
  } catch {
    // 缺表时走 fallback
  }
  _const = m;
  return _const;
}

export function tfbConst(key: string, fallback: string): string {
  return constMap().get(key) ?? fallback;
}

/** 710 的团本判定：与客户端 TeamFubenManager.isTeamFuBenMap 同口径（FubenConfig 命中且 mainType 非 0）。 */
export function tfbIsTeamMap(mapId: string): boolean {
  return (fubenRowOf(String(mapId))?.mainType ?? 0) > 0;
}

/** 715 的准备倒计时毫秒：ConstantData.FubenReadyTime（与客户端 ConstLeftTime 同源，默认 20000）。 */
export function tfbReadyMs(): number {
  const n = Number(tfbConst('FubenReadyTime', '20000'));
  return Number.isFinite(n) && n > 0 ? n : 20000;
}

let _planCount: number | null = null;

/** 伙伴方案条数（SkillOrderData.txt 行数 = 客户端 customProgramsCfg 的长度）。 */
export function tfbProgramCount(): number {
  if (_planCount === null) {
    let n = 0;
    try {
      const { head, rows } = readTable('SkillOrderData.txt');
      for (const row of rows) if (field(row, head, 'skillOrderTxt')) n++;
    } catch {
      n = 0;
    }
    _planCount = n > 0 ? n : 1;
  }
  return _planCount;
}

export interface TfbProgramResult {
  ok: boolean;
  idx: number;
  reason: string;
}

/** 718 / 723：给某个队员记伙伴方案序号（落档 + 同步 fubenroom 的内存表，200 SkillYuSheList 也吃它）。 */
export function tfbSetProgram(p: PlayerRecord, targetId: string, idxRaw: number): TfbProgramResult {
  const target = String(targetId ?? '').trim();
  if (!target) return { ok: false, idx: 0, reason: 'no-target' };
  const n = Number(idxRaw);
  if (!Number.isFinite(n)) return { ok: false, idx: 0, reason: 'bad-idx' };
  const idx = Math.trunc(n);
  if (idx < 0 || idx >= tfbProgramCount()) return { ok: false, idx, reason: 'out-of-range' };
  if (!p.tfbPrograms) p.tfbPrograms = {};
  p.tfbPrograms[target] = idx;
  setProgramIndex(p.id, target, idx);
  return { ok: true, idx, reason: 'ok' };
}

/** 读出某队员当前方案序号（落档优先，回落到 fubenroom 内存表，默认 1）。 */
export function tfbProgramOf(p: PlayerRecord, targetId: string): number {
  const v = p.tfbPrograms?.[String(targetId ?? '')];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return programIndexOf(p.id, String(targetId ?? ''));
}

/** 730：副本状态两个时间串（空 TeamYaZhiData ⇒ 压阵未开放，给空串，客户端只做字符串拼接）。 */
export function tfbStatusPayload(): { str1: string; str2: string } {
  const t = tfbConst('TeamYaZhiOpenTime', '');
  return { str1: String(t), str2: String(t) };
}

export interface TfbMatchState {
  mapId: string;
  types: number[];
  at: number;
}

/** 710 type=0：登记匹配态（本地无撮合引擎，由 handler 建单人大厅）。 */
export function tfbMatchStart(
  p: PlayerRecord,
  mapIdRaw: string,
  typesRaw: number[],
): { ok: boolean; reason: string; state: TfbMatchState | null } {
  const mapId = String(mapIdRaw ?? '').trim();
  if (!mapId) return { ok: false, reason: 'no-map', state: null };
  if (!tfbIsTeamMap(mapId)) return { ok: false, reason: 'not-team', state: null };
  const types = (Array.isArray(typesRaw) ? typesRaw : []).map((v) => Math.trunc(Number(v))).filter((v) => Number.isFinite(v) && v >= 0);
  const state: TfbMatchState = { mapId, types, at: Date.now() };
  p.tfbMatch = state;
  return { ok: true, reason: 'ok', state };
}

/** 710 type=1：取消匹配。 */
export function tfbMatchCancel(p: PlayerRecord): boolean {
  const had = !!p.tfbMatch;
  p.tfbMatch = undefined;
  return had;
}

export function tfbMatchState(p: PlayerRecord): TfbMatchState | null {
  return p.tfbMatch ?? null;
}
