// 英雄圣痕（ShengHen）：C2S_566 列表 / C2S_567 升阶 / C2S_568 重置预览 / C2S_569 重置确认。
// 客户端入口：ChenyiDlg「沉山·圣痕」页签 + ShengHenUpDlg；数据表 ShengHenData.txt（lv 1..125 一条阶梯）。
// 等级只存在玩家记录上（p.shenghen.level），因为 PlayerMsg 里没有圣痕字段。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const url = (name: string) => new URL(`../../../data/config/${name}`, import.meta.url).pathname;

export interface ShenHenDef {
  id: string;
  name: string;
  lv: number;
  quality: number;
  costItems: Array<{ tempId: string; count: number }>;
  currencies: Array<{ id: number; count: number }>;
  iconId: string;
  needLv: number;
  color: number;
  chenshanLv: number;
}

let _rows: ShenHenDef[] | null = null;

/** 读 ShengHenData.txt：跳过 2 行表头，按 lv 升序返回（客户端 getShengHenDataByLv 取首个匹配行，这里同序） */
export function shengHenRows(): ShenHenDef[] {
  if (_rows) return _rows;
  const out: ShenHenDef[] = [];
  try {
    const lines = readFileSync(url('ShengHenData.txt'), 'utf8').split('\n');
    const cols = new Map<string, number>();
    (lines[0] ?? '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    const at = (f: string[], k: string) => f[cols.get(k) ?? -1] ?? '';
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].split(SEP);
      if (!f[0]) continue;
      out.push({
        id: at(f, 'id'),
        name: at(f, 'name'),
        lv: Number(at(f, 'lv')) || 0,
        quality: Number(at(f, 'quality')) || 0,
        costItems: parseItems(at(f, 'costItem')),
        currencies: parseCurrencies(at(f, 'costCurrency')),
        iconId: at(f, 'iconId'),
        needLv: Number(at(f, 'needLv')) || 0,
        color: Number(at(f, 'color')) || 0,
        chenshanLv: Number(at(f, 'chenshanLv')) || 0,
      });
    }
  } catch {
    // 表缺失时退化成 1 级空表，避免登录链路 500
  }
  _rows = out.filter((r) => r.lv > 0).sort((a, b) => a.lv - b.lv);
  return _rows;
}

/** "I0030010,20;I0030011,20" -> [{tempId,count}] */
export function parseItems(raw: string): Array<{ tempId: string; count: number }> {
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [tempId, c] = s.split(',');
      return { tempId: (tempId ?? '').trim(), count: Number(c) || 0 };
    })
    .filter((x) => x.tempId && x.count > 0);
}

/** "10002,2000" -> [{id:10002,count:2000}] */
export function parseCurrencies(raw: string): Array<{ id: number; count: number }> {
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, c] = s.split(',');
      return { id: Number(id) || 0, count: Number(c) || 0 };
    })
    .filter((x) => x.id > 0 && x.count > 0);
}

let _consts: Map<string, string> | null = null;
function constVal(key: string, fallback: string): string {
  if (!_consts) {
    _consts = new Map();
    try {
      const lines = readFileSync(url('ConstantData.txt'), 'utf8').split('\n');
      for (let i = 2; i < lines.length; i++) {
        const f = lines[i].split(SEP);
        if (f[0]) _consts.set(f[0].trim(), (f[1] ?? '').trim());
      }
    } catch {
      // 忽略：走 fallback
    }
  }
  return _consts.get(key) ?? fallback;
}

export function shengHenMaxLv(): number {
  const rows = shengHenRows();
  return rows.length ? rows[rows.length - 1].lv : 1;
}

/** 面板开启门槛：ConstantData.heroShengHenOpen = "needLv,needTypeLv" */
export function shengHenOpenGate(): { lv: number; typeLv: number } {
  const raw = constVal('heroShengHenOpen', '40,180');
  const [a, b] = raw.split(',');
  return { lv: Number(a) || 0, typeLv: Number(b) || 0 };
}

/** 当前圣痕等级（未初始化视为 1 级，钳制在 1..maxLv） */
export function shengHenLevelOf(p: PlayerRecord): number {
  const lv = Number(p.shenghen?.level ?? 1) || 1;
  const max = shengHenMaxLv();
  return Math.min(Math.max(lv, 1), max);
}

/** 圣痕信息行（ShengHenInfo）：typeLv 必须 >= 门槛的 typeLv，否则客户端不显示页签 */
export function shengHenInfo(p: PlayerRecord) {
  const gate = shengHenOpenGate();
  const def = shengHenDefOfLv(shengHenLevelOf(p));
  const typeLv = Math.max(gate.typeLv, def?.chenshanLv ?? 0);
  return {
    id: p.id,
    vocation: Number(p.vocation) || 0,
    level: shengHenLevelOf(p),
    typeLv,
  };
}

export function shengHenListPayload(p: PlayerRecord) {
  return { list: [shengHenInfo(p)] };
}

export function shengHenDefOfLv(lv: number): ShenHenDef | null {
  const rows = shengHenRows();
  for (const r of rows) if (r.lv === lv) return r;
  return null;
}

/** 升阶消耗：客户端用「当前等级那一行」的 costItem/costCurrency */
export function shengHenUpCost(p: PlayerRecord): ShenHenDef | null {
  const lv = shengHenLevelOf(p);
  if (lv >= shengHenMaxLv()) return null;
  return shengHenDefOfLv(lv);
}

/** 重置退还：1..(level-1) 各等级的 costItem 累加 */
export function shengHenResetRefund(p: PlayerRecord): Array<{ tempId: string; count: number }> {
  const cur = shengHenLevelOf(p);
  const acc = new Map<string, number>();
  for (const r of shengHenRows()) {
    if (r.lv >= cur) break;
    for (const c of r.costItems) acc.set(c.tempId, (acc.get(c.tempId) ?? 0) + c.count);
  }
  return [...acc.entries()].map(([tempId, count]) => ({ tempId, count })).filter((x) => x.count > 0);
}

/** 重置消耗：ConstantData.chenyi_chongzhi = "I0020125,1" */
export function shengHenResetCost(): Array<{ tempId: string; count: number }> {
  return parseItems(constVal('chenyi_chongzhi', 'I0020125,1'));
}

/** 重置解锁等级：ConstantData.chenyi_chongzhi2（玩家等级门槛） */
export function shengHenResetUnlockLv(): number {
  return Number(constVal('chenyi_chongzhi2', '45')) || 0;
}
