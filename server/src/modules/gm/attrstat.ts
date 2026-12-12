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
// 数据源：玩家已启用的符文（p.fuwen.runes，qi==1）按 FuWenData.mainMagic 的键归并，
// 数值取 FuWenUpgradeData.mainMagicVal 对应等级的一列（两列数组顺序一一对应），
// 再叠加当前升阶行 FuWenRankUpData[id+jieji] 的 mainMagicPars（Batch27E BG-010：
// 客户端 FuwenItemInfoDlg.onShowCurJieAdd / SkillInfoDlgUI 读该行 mainMagic[0]/mainMagicPars[0]
// 展示「X 阶」附加，且 SkillManager.getFuwenAttrChangeValue 只累加 qiYong==1 的启用符文）。
//
// 诚实边界：升阶行 pars 直接相加（同 key 与等级列同键合并），不乘任何系数；未启用符文不进统计；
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
const fwRankRows = () => readTable('FuWenRankUpData');

function parts(s: string): string[] {
  return (s ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.length > 0);
}

/** 单件符文在某等级/升阶下的加成：[{key, value}]（等级列 + 当前 jieji 行 pars 同键合并） */
export function attrStatOfRune(fuwenId: string, lv: number, jieji = 0): Array<{ key: string; value: number }> {
  if (!Number.isFinite(lv) || lv < 1) return [];
  const row = fwRows().find((r) => r.id === fuwenId);
  if (!row) return [];
  const keys = parts(row.mainMagic ?? '');
  if (keys.length === 0) return [];
  const up = fwUpRows().find((r) => Number(r.lv) === lv);
  const vals = parts(up?.mainMagicVal ?? '');
  const byKey = new Map<string, number>();
  for (let i = 0; i < keys.length; i++) {
    const v = Number(vals[i] ?? 0);
    if (!Number.isFinite(v) || v === 0) continue;
    byKey.set(keys[i], (byKey.get(keys[i]) ?? 0) + v);
  }
  // Batch27E BG-010：升阶附加 = FuWenRankUpData[id+jieji].mainMagicPars（主词条首键，
  // 客户端 onShowCurJieAdd 只读 [0]；jieji=0 行 pars=0 天然不加）。多键行只取首键与展示口径一致。
  const jj = Number.isFinite(jieji) && jieji > 0 ? Math.trunc(jieji) : 0;
  if (jj > 0) {
    const rank = fwRankRows().find((r) => r.index === fuwenId + String(jj));
    const rKey = parts(rank?.mainMagic ?? '')[0];
    const rVal = Number(parts(rank?.mainMagicPars ?? '')[0] ?? 0);
    if (rKey && Number.isFinite(rVal) && rVal !== 0) byKey.set(rKey, (byKey.get(rKey) ?? 0) + rVal);
  }
  return [...byKey.entries()].map(([key, value]) => ({ key, value }));
}

/** AttrStatisticsResp：归并全部已启用符文的等级+升阶加成（未启用不计，与客户端 getFuwenAttrChangeValue 同口径） */
export function attrStatPayload(p: PlayerRecord): { attrs: Array<{ attrName: string; attrNum: string }>; verNum: number } {
  const runes = (p.fuwen?.runes ?? {}) as Record<string, { lv?: number; jieji?: number; qi?: number } | undefined>;
  const sum = new Map<string, number>();
  for (const id of Object.keys(runes)) {
    if (!runes[id]?.qi) continue;
    const lv = Number(runes[id]?.lv ?? 0);
    for (const a of attrStatOfRune(id, lv, Number(runes[id]?.jieji ?? 0))) {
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
