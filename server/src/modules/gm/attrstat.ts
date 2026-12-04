// 第 178 轮：符文属性统计（C2S_990 无包体 -> AttrStatisticsResp{attrs, verNum}）。
//
// 协议（proto/hot/msgmap.json）：990 req 无类型、resp=AttrStatisticsResp；旧表整号缺失。
//
// 客户端契约：
//   client-hot/RoleSkillView.ts 在 so_fuwen 面板打开时 sendMsg(C2S_990, null)，
//   client-hot/RoleSkillWxmjView.ts 收到 S2C_990 且 code==0 后 fuwenAddlist.setData(e.attrs)，
//   notFuwenHint.active = 0==e.attrs.length；renderFuwenItem 读 attrName 与
//   parseFloat(attrNum).toFixed(4) 再交给 getMagicAttrTxt(attrName, value, ..., {split:true})。
//   因此 attrNum 必须是「数值字符串」，百分比/绝对值由 getMagicAttrTxt 按 attrName 的后缀判定。
//
// 数据源：玩家已拥有的符文（p.fuwen.runes，level>=1）按 FuWenData.mainMagic 的键归并，
// 数值取 FuWenUpgradeData.mainMagicVal 对应等级的一列（两列数组顺序一一对应）。
//
// 诚实边界：升阶(jieji)与品质加成的系数没有官方公式，这里只叠等级列，不乘任何系数；
// repeated attrs 恒给 >=1 行——protobufjs defaults:false 下空 repeated 会被编码成 undefined，
// 客户端 e.attrs.length 会直接 TypeError。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

interface Row {
  [k: string]: string;
}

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

const fwRows = () => readTable('FuWenData');
const fwUpRows = () => readTable('FuWenUpgradeData');

function parts(s: string): string[] {
  return (s ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

/** 单件符文在某等级下的加成：[{key, value}] */
export function attrStatOfRune(fuwenId: string, lv: number): Array<{ key: string; value: number }> {
  if (!Number.isFinite(lv) || lv < 1) return [];
  const row = fwRows().find((r) => r.id === fuwenId);
  if (!row) return [];
  const keys = parts(row.mainMagic ?? '');
  if (keys.length === 0) return [];
  const up = fwUpRows().find((r) => Number(r.lv) === lv);
  const vals = parts(up?.mainMagicVal ?? '');
  const out: Array<{ key: string; value: number }> = [];
  for (let i = 0; i < keys.length; i++) {
    const v = Number(vals[i] ?? 0);
    if (!Number.isFinite(v) || v === 0) continue;
    out.push({ key: keys[i], value: v });
  }
  return out;
}

/** AttrStatisticsResp：归并全部已拥有符文的等级加成 */
export function attrStatPayload(p: PlayerRecord): { attrs: Array<{ attrName: string; attrNum: string }>; verNum: number } {
  const runes = (p.fuwen?.runes ?? {}) as Record<string, { lv?: number } | undefined>;
  const sum = new Map<string, number>();
  for (const id of Object.keys(runes)) {
    const lv = Number(runes[id]?.lv ?? 0);
    for (const a of attrStatOfRune(id, lv)) {
      sum.set(a.key, (sum.get(a.key) ?? 0) + a.value);
    }
  }
  const attrs = [...sum.entries()].map(([attrName, v]) => {
    const fixed = v.toFixed(4);
    return { attrName, attrNum: fixed.indexOf('.') >= 0 ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed };
  });
  if (attrs.length === 0) attrs.push({ attrName: 'hp', attrNum: '0' });
  return { attrs, verNum: 0 };
}
