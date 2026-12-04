/**
 * 第 216 轮：1054 装备合成（HechengData）真扣真发。
 *
 * 协议：1054 IntStrMsg{intValue:次数, strValue:目标 tempId} -> 无 resp 类型，只回 code 帧。
 *
 * 客户端 client-hot/HeChengDlg.ts + HeChengTargetDlg.ts：
 *  - HeChengTargetDlg.refresh 用 ConfigManager.getAllData(HechengData) 把整表铺成目标列表（按 mainType/subType 分页），
 *    选中行直接当 curHeChengItem（带 tempId + synthesisWupin），所以目标行可以不拥有；
 *  - getMaxCount：对每项 synthesisWupin 算 floor(拥有量 / 单次需求) 取最小，再被 synthesisCeiling 夹住；
 *    数字 id 走 getOwnerMoney（10001/10002 → money、10003/10004 → gold），I 前缀走 getAllItemCountById；
 *  - button_hecheng 发 C2S_1054 {intValue: count, strValue: curHeChengItem.id}；
 *  - 收 S2C_1054 后 updateView(code) 只判 code==0，然后 changeInput(1) + 按本地背包重画材料。
 *  因此服务端必须在回 0 之前把材料扣掉、产物入库并推 S2C_10，否则界面显示成功而背包没变
 *  （第 215 轮审计发现的假完成：此前 handler 只有 ackCode(ctx, 1054, 0, uuid) + log）。
 *
 * 口径（全部来自配置，不编造数值）：
 *  - 产物 = 目标 tempId × 次数（本表 60 行产物全是 I 前缀 0 号包道具）；
 *  - 单次成本 = synthesisWupin，形如 I0030035,50;10002,200（分号分隔多组「id,数量」）；
 *  - 次数上限 = synthesisCeiling（本表取值 1 / 99）；
 *  - needLv 本表取值为 -1 或 1000 以上，客户端合成面板不读它，其它表也没有同名列的语义印证，
 *    因此本模块不据此拦截，只把值带进日志（诚实边界，见 docs/status.md 第 216 轮）。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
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

export type HcCost = { tempId: string; count: number };

export type HcRow = {
  tempId: string;
  cost: HcCost[];
  ceiling: number;
  mainType: string;
  subType: string;
  subTypeName: string;
  needLv: number;
};

/** 'I0030035,50;10002,200' -> [{tempId:'I0030035',count:50},{tempId:'10002',count:200}]（坏段直接丢） */
export function hcParseCost(raw: string | undefined): HcCost[] {
  const out: HcCost[] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',');
    const tempId = (parts[0] ?? '').trim();
    const count = Math.floor(Number(parts[1] ?? 0) || 0);
    if (!tempId || count <= 0) continue;
    out.push({ tempId, count });
  }
  return out;
}

let rowList: HcRow[] | null = null;

/** HechengData 全表（表头 2 行跳过；tempId 空行丢弃）。 */
export function hcRows(): HcRow[] {
  if (rowList) return rowList;
  rowList = readTable('HechengData')
    .filter((r) => String(r.tempId ?? '').trim().length > 0)
    .map((r) => ({
      tempId: String(r.tempId).trim(),
      cost: hcParseCost(r.synthesisWupin),
      ceiling: Math.max(1, Math.floor(Number(r.synthesisCeiling ?? 1) || 1)),
      mainType: String(r.mainType ?? '').trim(),
      subType: String(r.subType ?? '').trim(),
      subTypeName: String(r.subTypeName ?? '').trim(),
      needLv: Math.floor(Number(r.needLv ?? 0) || 0),
    }));
  return rowList;
}

let rowIndex: Map<string, HcRow> | null = null;

export function hcRowOf(tempId: string): HcRow | null {
  if (!rowIndex) rowIndex = new Map(hcRows().map((r) => [r.tempId, r] as [string, HcRow]));
  return rowIndex.get(String(tempId ?? '').trim()) ?? null;
}

/** 数字 tempId 里哪些算货币：与 magicbox.ts 的 mbCurrencyField、客户端 getOwnerMoney 同口径。 */
export function hcCurrencyField(id: string): 'money' | 'gold' | '' {
  if (id === '10001' || id === '10002') return 'money';
  if (id === '10003' || id === '10004') return 'gold';
  return '';
}

/** 背包里某 tempId 的总数量（跨所有 bag）。 */
export function hcCountOf(p: any, tempId: string): number {
  return ((p?.items ?? []) as Array<{ tempId?: string; count?: number }>)
    .filter((i) => i.tempId === tempId)
    .reduce((n, i) => n + (Number(i.count) || 0), 0);
}

/** 该成本项当前拥有量：货币看 money/gold，其余看背包。 */
export function hcHave(p: any, tempId: string): number {
  const f = hcCurrencyField(tempId);
  if (f) return Math.max(0, Math.floor(Number(p?.[f] ?? 0) || 0));
  return hcCountOf(p, tempId);
}

/** 一次能做几次：min(各项 floor(拥有/需求))，再被 synthesisCeiling 夹住。 */
export function hcMaxCount(p: any, row: HcRow): number {
  if (!row || !row.cost.length) return 0;
  let max = Number.POSITIVE_INFINITY;
  for (const c of row.cost) max = Math.min(max, Math.floor(hcHave(p, c.tempId) / c.count));
  if (!Number.isFinite(max)) return 0;
  return Math.max(0, Math.min(max, row.ceiling));
}

export type HcCheck =
  | { ok: true; row: HcRow; count: number }
  | { ok: false; row: HcRow | null; reason: string };

/** 下发前的完整校验（不做任何写操作）。次数必须由客户端按 getMaxCount 夹好，服务端只做上限校验。 */
export function hcCheck(p: any, tempId: string, want: number): HcCheck {
  const row = hcRowOf(tempId);
  if (!row) return { ok: false, row: null, reason: 'no-config' };
  if (!row.cost.length) return { ok: false, row, reason: 'no-cost' };
  const n = Math.floor(Number(want) || 0);
  if (n < 1) return { ok: false, row, reason: 'bad-count' };
  const max = hcMaxCount(p, row);
  if (n > max) return { ok: false, row, reason: 'not-enough(max=' + max + ')' };
  return { ok: true, row, count: n };
}

/** 原子扣费：先全量校验，再扣货币、扣道具（不给中间态）。调用方负责推送与落盘。 */
export function hcSpend(p: any, row: HcRow, count: number): boolean {
  const n = Math.floor(Number(count) || 0);
  if (!p || !row || n < 1) return false;
  for (const c of row.cost) {
    if (hcHave(p, c.tempId) < c.count * n) return false;
  }
  for (const c of row.cost) {
    const need = c.count * n;
    const f = hcCurrencyField(c.tempId);
    if (f) {
      p[f] = Math.max(0, Math.floor(Number(p[f] ?? 0) || 0) - need);
      continue;
    }
    let left = need;
    for (const it of (p.items ?? []) as Array<{ tempId?: string; count?: number }>) {
      if (left <= 0) break;
      if (it.tempId !== c.tempId) continue;
      const take = Math.min(Number(it.count) || 0, left);
      it.count = (Number(it.count) || 0) - take;
      left -= take;
    }
  }
  p.items = ((p.items ?? []) as Array<{ count?: number }>).filter((i) => (Number(i.count) || 0) > 0);
  return true;
}

/** 本行会动的所有道具/货币 id（推 S2C_10 增量用）。 */
export function hcCostIds(row: HcRow): string[] {
  return row ? row.cost.map((c) => c.tempId) : [];
}
