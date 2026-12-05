// 配置表读取（1.0.486 P6-2）——官方 `.txt` 表统一入口。
//
// 表格式（docs/refs、scripts/tables.py 同口径）：UTF-8、\n 分行、反引号分隔；
// 第 1 行列名、第 2 行类型、第 3 行起数据。缺表时返回 []（干净树 CI / 单测无 server/data 时不抛）。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);

export interface ConfigRow {
  [key: string]: string;
}

const cache = new Map<string, ConfigRow[]>();

/** 读取 server/data/config/<name>.txt（name 不带 .txt），按列名取值。 */
export function configRows(name: string): ConfigRow[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: ConfigRow[] = [];
  try {
    const url = new URL(`../../data/config/${name}.txt`, import.meta.url);
    const text = readFileSync(url.pathname, 'utf8').replace(/\r/g, '');
    const lines = text.split('\n');
    const head = (lines[0] ?? '').split(SEP).map((s) => s.trim());
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !line.trim()) continue;
      const cols = line.split(SEP);
      const row: ConfigRow = {};
      for (let c = 0; c < head.length; c++) row[head[c]] = cols[c] ?? '';
      rows.push(row);
    }
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

/** 按 key/value 两列表取常量值（缺表/缺键返回空串）。 */
export function configConst(name: string, key: string): string {
  return configRows(name).find((r) => r.key === key)?.value ?? '';
}

export function cfgInt(row: ConfigRow | undefined, key: string, def = 0): number {
  if (!row) return def;
  const n = Number(row[key]);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

export function cfgStr(row: ConfigRow | undefined, key: string, def = ''): string {
  const v = row?.[key];
  return typeof v === 'string' && v.length > 0 ? v : def;
}

/** 拆表内数组串（默认 `,`；调用方可传 /[;,]/ 之类）。 */
export function cfgList(raw: string, sep = /[,;]/): string[] {
  return (raw || '').split(sep).map((s) => s.trim()).filter((s) => s.length > 0);
}
