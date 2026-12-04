// 训练营（XunlianYing，客户端 XunlianDlg / XunlianItem / XunlianUpDlg）两号族：
//   C2S_581 IntMsg{it:verNum} -> 热更表 S2C_581 Int2Msg{it1:新营地等级, it2:当前阶级}；旧表 S2C_581 IntMsg{it:新营地等级}
//   C2S_582 IntMsg{it:verNum} -> 热更表 S2C_582 Int2Msg{it1:新阶级, it2:新营地等级}；旧表 S2C_582 IntMsg{it:新阶级}
// 数据表：XunlianData1.txt（按 verNum 分组：ver0 lv 1..375、ver1 lv 1..300，一级一行）、
//        XunlianData2.txt（ver0 rankLv 1..70、ver1 rankLv 1..45）。
// 状态：p.xunlian[verNum] = {lv, rankLv}；lv = 已解锁营地等级、rankLv = 已购买阶级数，
//       与客户端 XunlianUpDlg.updateView 的「cfg.lv == it1+1 / cfg.rankLv == it2+1」口径一致。
// 登录下发：S2C_49 -> verDataInfo.xunLianYingInfo（PlayerData.xunlianYingMap，按 verNum 分键）。
// 诚实边界：
//   1) 营地等级行的 campfireLevel（篝火等级门槛）不校验——篝火玩法未建模，gouHuoLv 恒 0；
//   2) magicAttrs 训练属性不参与角色面板计算（这里只做等级/阶级台账）；
//   3) ver1（TBC 页）的强化/藏品进度不建模，S2C_49 里由 index.ts 下发全 0 占位壳，仅 xunLianYingInfo 是真实台账。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const tableUrl = (name: string) => new URL('../../../data/config/' + name, import.meta.url).pathname;

export const XY_DEFAULT_VER = 0;
export const XY_TBC_VER = 1;

export interface XyItemCost {
  tempId: string;
  count: number;
}

export interface XyLvRow {
  id: string;
  lv: number;
  showLv: number;
  campfireLevel: number;
  iconId: string;
  row: number;
  col: number;
  verNum: number;
  attrs: string[];
  attrVals: number[];
  items: XyItemCost[];
}

export interface XyRankRow {
  id: string;
  rankLv: number;
  trainingLevel: number;
  iconId: string;
  sIndex: number;
  verNum: number;
  items: XyItemCost[];
}

interface RawTable {
  cols: Map<string, number>;
  rows: string[][];
}

function readTable(name: string): RawTable {
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(tableUrl(name), 'utf8').replace(/\r\n/g, '\n').split('\n');
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch {
    // 表缺失时退化成空表：面板拿到 0 进度而不是 500
  }
  return { cols, rows };
}

function at(t: RawTable, f: string[], k: string): string {
  return String(f[t.cols.get(k) ?? -1] ?? '').trim();
}

/** "I0030012,1" / "I0030012,1;I0030013,2" -> [{tempId,count}] */
export function xyParseItems(raw: string): XyItemCost[] {
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [tempId, c] = s.split(',');
      return { tempId: String(tempId ?? '').trim(), count: Number(c) || 0 };
    })
    .filter((x) => x.tempId && x.count > 0);
}

function numList(raw: string): number[] {
  return raw
    .split(';')
    .map((s) => Number(String(s).trim()) || 0);
}

let _lv: XyLvRow[] | null = null;
let _rank: XyRankRow[] | null = null;

/** XunlianData1.txt：按 verNum 分组后按 lv 升序（客户端 groupByVerNum + buildShowGradeData 用同序） */
export function xyLvRows(verNum: number): XyLvRow[] {
  if (!_lv) {
    const t = readTable('XunlianData1.txt');
    _lv = t.rows
      .map((f) => ({
        id: at(t, f, 'index'),
        lv: Number(at(t, f, 'lv')) || 0,
        showLv: Number(at(t, f, 'showLv')) || 0,
        campfireLevel: Number(at(t, f, 'campfireLevel')) || 0,
        iconId: at(t, f, 'iconId'),
        row: Number(at(t, f, 'row')) || 0,
        col: Number(at(t, f, 'col')) || 0,
        verNum: Number(at(t, f, 'verNum')) || 0,
        attrs: at(t, f, 'magicAttrs1').split(';').filter(Boolean),
        attrVals: numList(at(t, f, 'magicAttrsPars1')),
        items: xyParseItems(at(t, f, 'cost')),
      }))
      .filter((r) => r.lv > 0)
      .sort((a, b) => a.verNum - b.verNum || a.lv - b.lv);
  }
  return _lv.filter((r) => r.verNum === verNum);
}

/** XunlianData2.txt：按 verNum 分组后按 rankLv 升序（客户端 cfg2[it2] 用同序索引） */
export function xyRankRows(verNum: number): XyRankRow[] {
  if (!_rank) {
    const t = readTable('XunlianData2.txt');
    _rank = t.rows
      .map((f) => ({
        id: at(t, f, 'index'),
        rankLv: Number(at(t, f, 'rankLv')) || 0,
        trainingLevel: Number(at(t, f, 'trainingLevel')) || 0,
        iconId: at(t, f, 'iconId'),
        sIndex: Number(at(t, f, 'sIndex')) || 0,
        verNum: Number(at(t, f, 'verNum')) || 0,
        items: xyParseItems(at(t, f, 'cost')),
      }))
      .filter((r) => r.rankLv > 0)
      .sort((a, b) => a.verNum - b.verNum || a.rankLv - b.rankLv);
  }
  return _rank.filter((r) => r.verNum === verNum);
}

export function xyVers(): number[] {
  return [XY_DEFAULT_VER, XY_TBC_VER];
}

export function xyMaxLv(verNum: number): number {
  const rows = xyLvRows(verNum);
  return rows.length ? rows[rows.length - 1].lv : 0;
}

export function xyMaxRank(verNum: number): number {
  const rows = xyRankRows(verNum);
  return rows.length ? rows[rows.length - 1].rankLv : 0;
}

export interface XyState {
  lv: number;
  rankLv: number;
}

/** 取（并按需建）某版本的训练营台账；缺省 0/0 = 一行都没解锁 */
export function xyState(p: PlayerRecord, verNum: number): XyState {
  const key = String(verNum);
  if (!p.xunlian) p.xunlian = {};
  const cur = p.xunlian[key] ?? { lv: 0, rankLv: 0 };
  p.xunlian[key] = cur;
  return cur;
}

/** S2C_49 与 581/582 共用的荷载：it1 = 营地等级、it2 = 阶级（客户端 xunlianData.it1/it2） */
export function xyInfo(p: PlayerRecord, verNum: number): { it1: number; it2: number } {
  const st = xyState(p, verNum);
  return { it1: st.lv, it2: st.rankLv };
}

export interface XyPlan {
  ok: boolean;
  reason?: string;
  items: XyItemCost[];
  next: number;
}

/** 581：下一级营地等级 = lv+1 那一行（成本取该行 cost） */
export function xyLvPlan(p: PlayerRecord, verNum: number): XyPlan {
  const st = xyState(p, verNum);
  const next = st.lv + 1;
  const row = xyLvRows(verNum).find((r) => r.lv === next);
  if (!row) return { ok: false, reason: 'max', items: [], next: st.lv };
  return { ok: true, items: row.items, next };
}

/** 582：下一阶级 = rankLv+1 那一行；该行 trainingLevel 是营地等级门槛（客户端 checkClassRed 同口径） */
export function xyRankPlan(p: PlayerRecord, verNum: number): XyPlan {
  const st = xyState(p, verNum);
  const next = st.rankLv + 1;
  const row = xyRankRows(verNum).find((r) => r.rankLv === next);
  if (!row) return { ok: false, reason: 'max', items: [], next: st.rankLv };
  if (row.trainingLevel > st.lv) return { ok: false, reason: 'train-level', items: row.items, next: st.rankLv };
  return { ok: true, items: row.items, next };
}

export function xyCanAfford(p: PlayerRecord, items: XyItemCost[], countOf: (p: PlayerRecord, tempId: string) => number): boolean {
  return items.every((it) => countOf(p, it.tempId) >= it.count);
}

