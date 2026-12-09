/** 坐骑系统：MountSystemData.txt（65 匹）+ maJiuLvData.txt（坐骑等级成长）。
 *
 * 客户端 `MountManager.initData()` 只发两条：
 *   `C2S_684`（无载荷）→ `S2C_684 StablesResp{mountIds, haveCount, stablesLv}`
 *   `C2S_682{it:0}`    → `S2C_682 StablesInfoResp{typeAttrs, mountIds, showId}`
 * 坐骑的**外观与属性全在配置里**，服务端只需要告诉客户端「拥有哪些 id」和「正在展示哪匹」。
 * 骑乘/取消骑乘是 `C2S_683{strValue:mountId, intValue:1|0}`（`MountTipDlg` 的 button_show/button_cancel）。
 */
import { readFileSync } from 'node:fs';

export interface MountDef {
  id: string;
  tempId: string;
  name: string;
  quality: number;
  isLegend: number;
  resId: string;
  iconId: string;
  acquireType: number;
  acquireDesc: string;
  /** zuoQiAttrs / zuoQiAttrsPars 对齐后的属性对（key 是客户端的 attr 短名，如 hpVal） */
  attrs: Array<{ key: string; value: string }>;
  /** 第 142 轮：能否骑乘（MountSystemData.isRide，1 = 可骑） */
  isRide: number;
  /** 第 142 轮：有效期限（天），-1 = 永久拥有；>0 = 体验坐骑（685 激活时记到期时间戳） */
  term: number;
  /** 第 142 轮：重复获得返还（zuoQiRepGet，形如 "10004,300"；10004 = 绑钻，本仓库用 p.gold 顶替） */
  repGet: { tempId: string; count: number } | null;
}

function readTable(name: string): string[][] {
  const text = readFileSync(new URL(`../../../../data/config/${name}`, import.meta.url).pathname, 'utf8');
  const rows = text.split('\n').filter((l) => l.trim());
  return rows.slice(2).map((l) => l.split('`'));
}

let cache: Map<string, MountDef> | null = null;

export function loadMounts(): Map<string, MountDef> {
  if (cache) return cache;
  const map = new Map<string, MountDef>();
  for (const r of readTable('MountSystemData.txt')) {
    const id = r[0];
    if (!id) continue;
    const keys = (r[3] ?? '').split(';').filter(Boolean);
    const vals = (r[4] ?? '').split(';').filter(Boolean);
    // 20T：表头实测 29 列（0..28）：21 zuoQiRepGet 22 speedBonus? 25 speedBonus 26 isRide 27 sectionRes 28 term。
    // 旧实现按「28 列、term 落 27」取值整体右移一位 ⇒ repGet 恒空、isRide 读到 speedBonus(0.5) 恒不等于 1、
    // term 读到资源串变 NaN（scan-b 实测：686 永远 not-rideable，体验坐骑 30 天期限失效）。
    const repRaw = (r[21] ?? '').split(',').filter(Boolean);
    const termRaw = Number(r[28]);
    map.set(id, {
      id,
      tempId: r[1] ?? '',
      name: r[2] ?? '',
      // 列序：0 id 1 tempId 2 name 3 zuoQiAttrs 4 zuoQiAttrsPars 5 highAttr 6 highAttrPars
      // 7 specialAttr 8 specialAttrShow 9 specialAttrPars 10 specialAttrParsShow 11 specialAttrDesc
      // 12 huoQuType 13 huoQuDesc 14 resId 15 iconId 16 quality 17 zuoQiDescribe 18 isLegend
      quality: Number(r[16]) || 1,
      isLegend: Number(r[18]) || 0,
      resId: r[14] ?? '',
      iconId: r[15] ?? '',
      acquireType: Number(r[12]) || 0,
      acquireDesc: r[13] ?? '',
      attrs: keys.map((k, i) => ({ key: k, value: vals[i] ?? '0' })),
      isRide: Number(r[26]) || 0,
      term: Number.isFinite(termRaw) && String(r[28] ?? '') !== '' ? termRaw : -1,
      repGet: repRaw.length >= 2 ? { tempId: repRaw[0], count: Number(repRaw[1]) || 0 } : null,
    });
  }
  cache = map;
  return map;
}

export function getMount(id: string): MountDef | undefined {
  return loadMounts().get(String(id));
}

export function allMounts(): MountDef[] {
  return [...loadMounts().values()];
}

/** 坐骑等级成长（maJiuLvData）：lv 行的消耗与属性 */
export interface MaJiuLvDef {
  lv: number;
  attrs: Array<{ key: string; value: string }>;
  bindMoney: number;
  cost: Array<{ tempId: string; count: number }>;
  trainingLevel: number;
}

let lvCache: Map<number, MaJiuLvDef> | null = null;

export function loadMaJiuLv(): Map<number, MaJiuLvDef> {
  if (lvCache) return lvCache;
  const map = new Map<number, MaJiuLvDef>();
  for (const r of readTable('maJiuLvData.txt')) {
    const lv = Number(r[0]);
    if (!Number.isFinite(lv)) continue;
    const keys = (r[1] ?? '').split(';').filter(Boolean);
    const vals = (r[2] ?? '').split(';').filter(Boolean);
    map.set(lv, {
      lv,
      attrs: keys.map((k, i) => ({ key: k, value: vals[i] ?? '0' })),
      bindMoney: Number(r[3]) || 0,
      cost: (r[4] ?? '').split(',').length >= 2
        ? [{ tempId: r[4].split(',')[0], count: Number(r[4].split(',')[1]) || 0 }]
        : [],
      trainingLevel: Number(r[5]) || 1,
    });
  }
  lvCache = map;
  return map;
}
