/**
 * 装备强化（StrenExpendLvData.txt 消耗表 + StrenLvData.txt 数值表）
 *
 * 客户端 `RoleQiangHuaView.onClickQianghua()` 发 `C2S_53 StrengthReq{weidu, buwei}`，
 * 回调里 `playerData.setEquipStrengthLv(resp.lv, resp.buwei)` —— **等级由服务端权威**。
 * 面板展示的当前等级来自 `S2C_4.zbStrengLvs`（`[{weidu, lvs:[{it1:部位, it2:等级}]}]`）。
 *
 * 消耗表主键是 `(weiDu, Lv)`，`part0..part15` 是 16 个部位的消耗（`I0020004;1`），
 * `gold` 是绑金（客户端 `MONEY_B = 10002`），`needLv` 是角色等级门槛，`Lv 600` 是满级哨兵。
 */
import { readFileSync } from 'node:fs';

export const MAX_STREN_LV = 600;
export const STREN_PARTS = 16;
/** 强化消耗的货币是绑金（p.money） */
export type StrenCost = {
  /** 版本线：0 = 普通（needLv 1..61），1 = 另一套（needLv 1001+，玩家等级够不到） */
  ver: number;
  weidu: number;
  lv: number;
  gold: number;
  needLv: number;
  /** 每个部位的 [道具id, 数量] */
  parts: Array<{ tempId: string; count: number } | null>;
};

let cache: Map<string, StrenCost> | null = null;
const key = (ver: number, weidu: number, lv: number) => `${ver}:${weidu}:${lv}`;

export function loadStren(): Map<string, StrenCost> {
  if (cache) return cache;
  const text = readFileSync(
    new URL('../data/config/StrenExpendLvData.txt', import.meta.url).pathname,
    'utf8',
  );
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<string, StrenCost>();
  for (const line of rows.slice(2)) {
    const r = line.split('`');
    const lv = Number(r[1]);
    const weidu = Number(r[2]);
    if (!Number.isFinite(lv) || !Number.isFinite(weidu)) continue;
    const parts: StrenCost['parts'] = [];
    for (let i = 0; i < STREN_PARTS; i++) {
      const raw = r[3 + i] ?? '';
      const [tempId, count] = raw.split(';');
      if (!tempId || tempId === '0') parts.push(null);
      else parts.push({ tempId, count: Number(count) || 1 });
    }
    // 同一 (Lv, weiDu) 有两行，靠 verNum(0/1) 区分：verNum=1 那套 needLv 1001+，玩家够不到
    map.set(key(Number(r[21]) || 0, weidu, lv), {
      ver: Number(r[21]) || 0,
      weidu,
      lv,
      gold: Number(r[19]) || 0,
      needLv: Number(r[20]) || 0,
      parts,
    });
  }
  cache = map;
  return map;
}

/** 把某个部位从 lv 强化到 lv+1 的消耗行（找不到 = 已满级/未配置） */
export function costOf(weidu: number, lv: number, ver = 0): StrenCost | undefined {
  return loadStren().get(key(ver, weidu, lv));
}

/** 强化数值表：StrenLvData 的 partN 是 `attrId;value` 形式（可能有多个，逗号分隔） */
let attrCache: Map<string, Array<{ attrId: number; value: number }> | null> | null = null;

export function attrsOfStren(
  weidu: number,
  lv: number,
  part: number,
): Array<{ attrId: number; value: number }> {
  if (!attrCache) {
    const text = readFileSync(
      new URL('../data/config/StrenLvData.txt', import.meta.url).pathname,
      'utf8',
    );
    const rows = text.split('\n').filter((l) => l.trim());
    attrCache = new Map();
    for (const line of rows.slice(2)) {
      const r = line.split('`');
      const l = Number(r[1]);
      const w = Number(r[2]);
      if (!Number.isFinite(l) || !Number.isFinite(w)) continue;
      const parts: Array<Array<{ attrId: number; value: number }> | null> = [];
      for (let i = 0; i < STREN_PARTS; i++) {
        const raw = r[3 + i] ?? '';
        if (!raw || raw === '0') {
          parts.push(null);
          continue;
        }
        const list: Array<{ attrId: number; value: number }> = [];
        for (const pair of raw.split(',')) {
          const [a, v] = pair.split(';');
          if (a && a !== '0') list.push({ attrId: Number(a), value: Number(v) || 0 });
        }
        parts.push(list.length ? list : null);
      }
      attrCache.set(key(w, l), parts as never);
    }
  }
  const row = attrCache.get(key(weidu, lv)) as unknown as
    | Array<Array<{ attrId: number; value: number }> | null>
    | undefined;
  return row?.[part] ?? [];
}
