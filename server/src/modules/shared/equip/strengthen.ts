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

/** 强化口径（= 客户端 `ConfigManager.getCostByLv(type, Lv, verNum)` 的第一参数，client-hot/ConfigManager.ts:30585）：
 *  `RoleQiangHuaView.advStrength = 2`（装备强化）走 StrenExpendLvData；
 *  `RoleQiangHuaView.heroStrength = 3`（英雄强化）走 HeroStrenExpendLvData。两张表同构，只差行数。 */
export const STREN_TYPE_EQUIP = 2;
export const STREN_TYPE_HERO = 3;

const STREN_TABLES: Record<number, string> = {
  [STREN_TYPE_EQUIP]: 'StrenExpendLvData.txt',
  [STREN_TYPE_HERO]: 'HeroStrenExpendLvData.txt',
};
const TAO_TABLES: Record<number, string> = {
  [STREN_TYPE_EQUIP]: 'StrenTaoZhuangData.txt',
  [STREN_TYPE_HERO]: 'HeroStrenTaoZhuangData.txt',
};
const LV_TABLES: Record<number, string> = {
  [STREN_TYPE_EQUIP]: 'StrenLvData.txt',
  [STREN_TYPE_HERO]: 'HeroStrenLvData.txt',
};
const PLACE_TABLES: Record<number, string> = {
  [STREN_TYPE_EQUIP]: 'StrenPlaceData.txt',
  [STREN_TYPE_HERO]: 'HeroStrenPlaceData.txt',
};

/** 归一化强化口径：只有 3 走英雄表，其余（含老客户端缺省 0/2）一律按装备表。 */
export function strenTypeOf(type: number): number {
  return Number(type) === STREN_TYPE_HERO ? STREN_TYPE_HERO : STREN_TYPE_EQUIP;
}

const caches = new Map<number, Map<string, StrenCost>>();
const maxLvOf = new Map<number, number>();
const key = (ver: number, lv: number) => `${ver}:${lv}`;

/**
 * r393 Batch 20R（P0）：主键从 `(ver, weiDu, Lv)` 改成 `(ver, Lv)` —— 客户端 `getCostByLv` 的行命中
 * 条件是 `t==n.Lv && e==n.verNum`，**只看 Lv 与 verNum，不看 weiDu**（两张表 weiDu 列恒为 2）。
 * 改前用 weidu 入键 ⇒ 挑战页（type 仍是 2，只有 weiDu 列差异）与英雄页（weidu=3）全部命中不了。
 */
export function loadStren(type = STREN_TYPE_EQUIP): Map<string, StrenCost> {
  const t = strenTypeOf(type);
  const hit = caches.get(t);
  if (hit) return hit;
  const text = readFileSync(
    new URL(`../../../../data/config/${STREN_TABLES[t]}`, import.meta.url).pathname,
    'utf8',
  );
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<string, StrenCost>();
  let maxLv = 0;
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
    // 同一 Lv 有两行，靠 verNum(0/1) 区分：verNum=1 是 TBC 线（needLv 1001+，材料 I0020013）
    map.set(key(Number(r[21]) || 0, lv), {
      ver: Number(r[21]) || 0,
      weidu,
      lv,
      gold: Number(r[19]) || 0,
      needLv: Number(r[20]) || 0,
      parts,
    });
    if (Number(r[21]) === 0 && lv > maxLv) maxLv = lv;
  }
  caches.set(t, map);
  maxLvOf.set(t, maxLv);
  return map;
}

/** 某强化口径的满级哨兵（= 表里 verNum=0 的最大 Lv：装备 600 / 英雄 300）。 */
export function maxStrenLvOf(type = STREN_TYPE_EQUIP): number {
  const t = strenTypeOf(type);
  if (!maxLvOf.has(t)) loadStren(t);
  return maxLvOf.get(t) ?? MAX_STREN_LV;
}

/** 把 `lv` 强化到 `lv+1` 的消耗行（按表 + (Lv, verNum) 命中；找不到 = 已满级/未配置）。 */
export function costOfType(type: number, lv: number, verNum = 0): StrenCost | undefined {
  const map = loadStren(strenTypeOf(type));
  const v = Number(verNum) || 0;
  const hit = map.get(key(v, lv));
  if (hit) return hit;
  // 客户端只会发 verNum 0/1（RoleQiangHuaView: getMapVerNumType()==DEFAULT ? 0 : 1）。真实线之外的值
  // （适配器探针的 verNum:7 这类噪声）回落 ver0，避免把「表里根本没有的线」当成已满级而整段拒绝。
  return v === 0 ? undefined : map.get(key(0, lv));
}

/**
 * 兼容入口：老签名 `costOf(weidu, lv, ver)`。**weiDu 不再参与查表**（与客户端同源，见 loadStren 注释），
 * 一律按装备表口径；新增代码请用 `costOfType(type, lv, verNum)`。
 */
export function costOf(_weidu: number, lv: number, ver = 0): StrenCost | undefined {
  return costOfType(STREN_TYPE_EQUIP, lv, ver);
}

/**
 * 等级门槛（与客户端 `RoleQiangHuaView.checkStrengthenRed` 同源）：
 *  verNum=0 → 角色等级；verNum=1（TBC 线，needLv 1001+）→ `needLv - 1000 <= TBC 等级`。
 * 改前一律拿 `needLv > p.lv` 比，verNum=1 的行（needLv 1001）永远「等级不够」，而 ver0 的扣费又照扣。
 */
export function strenNeedLvOk(row: StrenCost, charLv: number, tbcLv = 0): boolean {
  if (row.ver > 0) return row.needLv - 1000 <= Number(tbcLv || 0);
  return row.needLv <= charLv;
}

/** 强化数值表：StrenLvData / HeroStrenLvData 的 `partN` 形如 `3;3`（该强化等级下的加成值） */
const lvCaches = new Map<number, Map<string, string[]>>();

function loadStrenLv(type = STREN_TYPE_EQUIP): Map<string, string[]> {
  const ty = strenTypeOf(type);
  const cached = lvCaches.get(ty);
  if (cached) return cached;
  const text = readFileSync(
    new URL(`../../../../data/config/${LV_TABLES[ty]}`, import.meta.url).pathname,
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
  lvCaches.set(ty, map);
  return map;
}

/** 某个部位在指定强化等级下的加成（StrenLvData / HeroStrenLvData） */
export function strenPairOf(weidu: number, lv: number, part: number, type?: number): { atk: number; mag: number } {
  const ty = strenTypeOf(type ?? (weidu === 3 ? STREN_TYPE_HERO : STREN_TYPE_EQUIP));
  const map = loadStrenLv(ty);
  const raw = (map.get(`${weidu}:${lv}`) ?? (ty === STREN_TYPE_HERO ? map.get(`2:${lv}`) : undefined))?.[part] ?? '';
  const [a, b] = raw.split(';');
  return { atk: Number(a) || 0, mag: Number(b) || 0 };
}

/**
 * StrenPlaceData：每个 (weiDu, 部位) 的两条属性名（`attributeId` 形如 `attackStrenVal;magicStrenVal`）。
 *
 * r322 Stage 1（D6）：`StrenLvData.partN` 的两个值**不是恒定的「攻击;法术」** —— 部位属性由本表决定：
 *   0/1/3/6/12/13/14/15 → attackStrenVal;magicStrenVal
 *   2/4/5/10           → naiLiVal;defenseVal
 *   7/8/9/11           → hpVal;defenseVal
 * 旧实现把第二个值一律加进「法术强度」、第一个一律加进「攻击」，等于把耐力/生命/护甲全算成攻击
 * （16 部位满级时攻击被虚增近一倍）。本表 32 行 = 16 部位 × 2 个 verNum(0/1)，verNum=1 那套是
 * needLv 1001+ 的线（玩家够不到），取值用 verNum=0。
 */
const placeCaches = new Map<number, Map<string, string[]>>();

function loadPlace(type = STREN_TYPE_EQUIP): Map<string, string[]> {
  const ty = strenTypeOf(type);
  const cached = placeCaches.get(ty);
  if (cached) return cached;
  const text = readFileSync(
    new URL(`../../../../data/config/${PLACE_TABLES[ty]}`, import.meta.url).pathname,
    'utf8',
  );
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<string, string[]>();
  for (const line of rows.slice(2)) {
    const r = line.split('`');
    const part = Number(r[1]);
    const weidu = Number(r[2]);
    if (!Number.isFinite(part) || !Number.isFinite(weidu)) continue;
    if (Number(r[4]) !== 0) continue; // verNum=1 是 1001+ 那条线
    const names = String(r[3] ?? '').split(';').map((s) => s.trim()).filter(Boolean);
    map.set(`${weidu}:${part}`, names);
  }
  placeCaches.set(ty, map);
  return map;
}

/** 某部位的两条属性名（缺表 → 回落旧的「攻击;法术」口径，保持老行为不崩）。 */
export function strenAttrNames(weidu: number, part: number, type?: number): string[] {
  const ty = strenTypeOf(type ?? (weidu === 3 ? STREN_TYPE_HERO : STREN_TYPE_EQUIP));
  const map = loadPlace(ty);
  const hit = map.get(`${weidu}:${part}`) ?? (ty === STREN_TYPE_HERO ? map.get(`2:${part}`) : undefined);
  if (hit && hit.length >= 2) return hit;
  return ['attackStrenVal', 'magicStrenVal'];
}

/** 强化加成的分流结果（键 = StrenPlaceData.attributeId 的属性名）。 */
export interface StrenBonus {
  /** net_attackStren(16)：attackStrenVal 之和 */
  atk: number;
  /** net_magicStren(17)：magicStrenVal 之和 */
  mag: number;
  /** defenseVal 之和（本轮只做面板，**不进战斗**，见 docs/r322-plan.md D2/D6） */
  def: number;
  /** hpVal 之和（同上） */
  hp: number;
  /** naiLiVal 之和（同上） */
  naiLi: number;
  /** 逐属性名的完整求和（面板/调试用） */
  byName: Record<string, number>;
}

/**
 * 已穿部位的强化总加成，**按 StrenPlaceData.attributeId 分流**。
 *
 * `weiduFilter` 是强化维度过滤：2=装备强化（`STREN_TYPE_EQUIP`，客户端/存档固定 `2:<部位>`），
 * 3=英雄强化。batch43 起装备属性统计固定传 [2]，不再用 `p.equipUse` 装备页过滤（那是 bug）。
 */
export function strenBonusSplit(
  levels: Record<string, number> | undefined,
  weiduFilter?: number[],
): StrenBonus {
  const out: StrenBonus = { atk: 0, mag: 0, def: 0, hp: 0, naiLi: 0, byName: {} };
  const wand = weiduFilter && weiduFilter.length ? weiduFilter : [2, 3];
  for (const weidu of wand) {
    for (let part = 0; part < STREN_PARTS; part++) {
      const lv = levels?.[`${weidu}:${part}`] ?? 0;
      if (lv <= 0) continue;
      const pair = strenPairOf(weidu, lv, part);
      const names = strenAttrNames(weidu, part);
      const vals = [pair.atk, pair.mag];
      for (let i = 0; i < 2; i++) {
        const name = names[i] ?? '';
        const v = vals[i] ?? 0;
        if (!name || !v) continue;
        out.byName[name] = (out.byName[name] ?? 0) + v;
      }
    }
  }
  out.atk = out.byName.attackStrenVal ?? 0;
  out.mag = out.byName.magicStrenVal ?? 0;
  out.def = out.byName.defenseVal ?? 0;
  out.hp = out.byName.hpVal ?? 0;
  out.naiLi = out.byName.naiLiVal ?? 0;
  return out;
}

/** 兼容入口：只回 net_attackStren(16)/net_magicStren(17) 两个面板键（D6 后口径已按部位属性分流）。 */
export function strenBonus(levels: Record<string, number> | undefined, weiduFilter?: number[]): { atk: number; mag: number } {
  const b = strenBonusSplit(levels, weiduFilter);
  return { atk: b.atk, mag: b.mag };
}

/** 20T：全身强化阶奖励（StrenTaoZhuangData / HeroStrenTaoZhuangData 的 magics/magicsPars）。
 *
 * 此前 `loadTao()` 把 magics/magicsPars 解析进 StrenTaoZhuangRow 后**无人读取**，
 * 注释写死「面板展示用，本轮不进战斗」⇒ 全身强化阶的属性加成从来没生效。
 * 阶口径沿用 suitLvOf 的保守判定（16 部位最低等级达标的最高阶）。
 * inferred：官服没有「阶奖励是否叠加/只取最高阶」的样本，按只取当前最高阶实现。 */
export function strenTaoBonus(levels: Record<string, number> | undefined, weiduFilter?: number[]): StrenBonus {
  const out: StrenBonus = { atk: 0, mag: 0, def: 0, hp: 0, naiLi: 0, byName: {} };
  // CI 干净树没有 server/data：无强化等级时不要读 StrenTaoZhuangData ——
  // 否则 applyExp → maxHpOf 会让所有无关单测在 node:test 里 ENOENT。
  if (!levels || !Object.keys(levels).length) return out;
  const wand = weiduFilter && weiduFilter.length ? weiduFilter : [2, 3];
  try {
    for (const weidu of wand) {
      const ty = weidu === 3 ? STREN_TYPE_HERO : STREN_TYPE_EQUIP;
      const sl = suitLvOf(levels, weidu, ty);
      if (sl <= 0) continue;
      const row = taoZhuangRows(weidu, ty).find((r) => r.suitLv === sl);
      if (!row) continue;
      for (let i = 0; i < row.magics.length; i++) {
        const name = row.magics[i] ?? '';
        const v = row.magicsPars[i] ?? 0;
        if (!name || !v) continue;
        out.byName[name] = (out.byName[name] ?? 0) + v;
      }
    }
  } catch {
    return { atk: 0, mag: 0, def: 0, hp: 0, naiLi: 0, byName: {} };
  }
  out.atk = out.byName.attackStrenVal ?? 0;
  out.mag = out.byName.magicStrenVal ?? 0;
  out.def = out.byName.defenseVal ?? 0;
  out.hp = out.byName.hpVal ?? 0;
  out.naiLi = out.byName.naiLiVal ?? 0;
  return out;
}

/** 20T：逐级强化 + 全身阶奖励的合并值（战斗/血上限统一入口）。 */
export function strenAllBonus(levels: Record<string, number> | undefined, weiduFilter?: number[]): StrenBonus {
  const a = strenBonusSplit(levels, weiduFilter);
  const b = strenTaoBonus(levels, weiduFilter);
  const out: StrenBonus = { atk: a.atk, mag: a.mag, def: a.def, hp: a.hp, naiLi: a.naiLi, byName: { ...a.byName } };
  for (const k of Object.keys(b.byName)) out.byName[k] = (out.byName[k] ?? 0) + b.byName[k];
  out.atk = out.byName.attackStrenVal ?? 0;
  out.mag = out.byName.magicStrenVal ?? 0;
  out.def = out.byName.defenseVal ?? 0;
  out.hp = out.byName.hpVal ?? 0;
  out.naiLi = out.byName.naiLiVal ?? 0;
  return out;
}

/* ------------------------------------------------- r322 Stage 1（D5）：一键强化的阶阈值 */

export interface StrenTaoZhuangRow {
  /** 阶（1..30） */
  suitLv: number;
  /** 该阶要求的最低强化等级（= suitLv × 20） */
  strengLv: number;
  /** 该阶奖励的属性名与数值（面板展示用，本轮不进战斗） */
  magics: string[];
  magicsPars: number[];
  /** 每多 1 级强化的额外系数（0.01 = 每级 +1%） */
  strengVal: number;
}

const taoCaches = new Map<number, Map<number, StrenTaoZhuangRow[]>>();

/** 阶阈值表按强化口径分表：装备 `StrenTaoZhuangData`(30 阶/600 级) / 英雄 `HeroStrenTaoZhuangData`(15 阶/300 级)。 */
function loadTao(type = STREN_TYPE_EQUIP): Map<number, StrenTaoZhuangRow[]> {
  const ty = strenTypeOf(type);
  const hit = taoCaches.get(ty);
  if (hit) return hit;
  const text = readFileSync(
    new URL(`../../../../data/config/${TAO_TABLES[ty]}`, import.meta.url).pathname,
    'utf8',
  );
  const rows = text.split('\n').filter((l) => l.trim());
  const map = new Map<number, StrenTaoZhuangRow[]>();
  for (const line of rows.slice(2)) {
    const r = line.split('`');
    const suitLv = Number(r[0]);
    const strengLv = Number(r[1]);
    const weidu = Number(r[2]);
    if (!Number.isFinite(suitLv) || !Number.isFinite(strengLv) || !Number.isFinite(weidu)) continue;
    if (Number(r[6]) !== 0) continue; // verNum=1 那条 1001+ 线
    const list = map.get(weidu) ?? [];
    list.push({
      suitLv,
      strengLv,
      magics: String(r[3] ?? '').split(';').map((s) => s.trim()).filter(Boolean),
      magicsPars: String(r[4] ?? '').split(';').map((s) => Number(s) || 0),
      strengVal: Number(r[5]) || 0,
    });
    map.set(weidu, list);
  }
  for (const list of map.values()) list.sort((a, b) => a.strengLv - b.strengLv);
  taoCaches.set(ty, map);
  return map;
}

/** 某维度（+强化口径）的阶阈值表（按 strengLv 升序）。 */
export function taoZhuangRows(weidu: number, type = STREN_TYPE_EQUIP): StrenTaoZhuangRow[] {
  const ty = strenTypeOf(type);
  const map = loadTao(ty);
  return map.get(weidu) ?? (ty === STREN_TYPE_HERO ? map.get(2) ?? [] : []);
}

/**
 * 当前已达的套装阶数（**inferred**）：取 16 部位里的**最低**强化等级，找 `strengLv <= 该值` 的最大阶。
 * 客户端 `QiangHuaLianSuoDlg` 只用回包 `level` 显示当前阶，真实口径（是否看最低级还是看平均）无官服样本，
 * 本地按「全套都达标才算这一阶」的保守口径实现。
 */
export function suitLvOf(levels: Record<string, number> | undefined, weidu: number, type = STREN_TYPE_EQUIP): number {
  let min = Infinity;
  for (let part = 0; part < STREN_PARTS; part++) min = Math.min(min, levels?.[`${weidu}:${part}`] ?? 0);
  if (!Number.isFinite(min)) min = 0;
  let hit = 0;
  for (const row of taoZhuangRows(weidu, type)) if (row.strengLv <= min) hit = row.suitLv;
  return hit;
}

/** 下一阶的门槛等级（已到顶 → null）。一键强化只推到这一档，绝不越阶白送。 */
export function nextSuitThreshold(levels: Record<string, number> | undefined, weidu: number, type = STREN_TYPE_EQUIP): number | null {
  let min = Infinity;
  for (let part = 0; part < STREN_PARTS; part++) min = Math.min(min, levels?.[`${weidu}:${part}`] ?? 0);
  if (!Number.isFinite(min)) min = 0;
  const cap = maxStrenLvOf(type);
  for (const row of taoZhuangRows(weidu, type)) {
    if (row.strengLv > min) return Math.min(row.strengLv, cap);
  }
  return null;
}
