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

/** 强化数值表：StrenLvData 的 `partN` 形如 `3;3` = **攻击强度;法术强度**（该强化等级下的加成值） */
let lvCache: Map<string, string[]> | null = null;

function loadStrenLv(): Map<string, string[]> {
  if (lvCache) return lvCache;
  const text = readFileSync(
    new URL('../data/config/StrenLvData.txt', import.meta.url).pathname,
    'utf8',
  );
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<string, string[]>();
  for (const line of rows.slice(2)) {
    const r = line.split('`');
    const lv = Number(r[1]);
    const weidu = Number(r[2]);
    if (!Number.isFinite(lv) || !Number.isFinite(weidu)) continue;
    // 同一 (Lv, weiDu) 也有两行，verNum=1 那条是 needLv 1001+ 的强化线，取值更高，跳过
    if ((r[r.length - 2] ?? '0') !== '0') continue;
    map.set(`${weidu}:${lv}`, r.slice(3, 3 + STREN_PARTS));
  }
  lvCache = map;
  return map;
}

/** 某个部位在指定强化等级下的加成（StrenLvData.partN = 攻击强度;法术强度） */
export function strenPairOf(weidu: number, lv: number, part: number): { atk: number; mag: number } {
  const raw = loadStrenLv().get(`${weidu}:${lv}`)?.[part] ?? '';
  const [a, b] = raw.split(';');
  return { atk: Number(a) || 0, mag: Number(b) || 0 };
}

/** 已穿部位的强化总加成（只算 2 冒险 / 3 挑战 两套装备栏） */
export function strenBonus(levels: Record<string, number> | undefined): { atk: number; mag: number } {
  let atk = 0;
  let mag = 0;
  for (const weidu of [2, 3]) {
    for (let part = 0; part < STREN_PARTS; part++) {
      const lv = levels?.[`${weidu}:${part}`] ?? 0;
      if (lv <= 0) continue;
      const p = strenPairOf(weidu, lv, part);
      atk += p.atk;
      mag += p.mag;
    }
  }
  return { atk, mag };
}
