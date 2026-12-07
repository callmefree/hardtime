// MonsterData.txt 解析：怪物模板（等级/血量/经验/移速/攻速/攻击力）
// 客户端手里有同一份表，服务端只用它算数值，不重复下发。
import { readFileSync } from 'node:fs';

const FILE = new URL('../../data/config/MonsterData.txt', import.meta.url).pathname;

export interface MonsterDef {
  id: string;
  name: string;
  lv: number;
  maxHp: number;
  exp: number;
  alertDistance: number;
  moveSpeed: number;
  attackSpeed: number;
  minAttack: number;
  maxAttack: number;
  lootId: string;
  dropCreateRule: number;
  /** 官方声望掉落列 shengWang：`type,amount,chance`（分号分隔多条），空串表示不掉声望 */
  shengWang: string;
  /** 第 201 轮：官方怪物大类 mainType（10001..10005）——团本战备 F_KillMonsterMType 的计数口径 */
  mainType: string;
  /** 第 269 轮：官方小类 subType —— 任务条件 F_KillMonsterSType 的计数口径 */
  subType: string;
  /** 第 269 轮：官方品质 quality —— 任务条件 F_KillMonsterByQuality 的计数口径 */
  quality: string;
  /** r294：官方闪避率（shanBi 列，0.02=2%）—— 111 战斗判定链 DODGE 概率 */
  shanBi: number;
  /** r294：官方招架率（zhaoJia 列，0.1=10%）—— 111 战斗判定链 ZHAOJIA 概率 */
  zhaoJia: number;
  /** r311：官方暴击率（baoJi 列，如 Mb1003001 为 0） */
  baoJi: number;
  /** r383 Batch 20B：官方 mapId 列（怪物所属图）—— C2S_210 空 transferId + bossId 的悬赏「前往」按它定位。 */
  mapId: string;
  /** r383 Batch 20B：官方 referPoints 列 = `x,y` 参考点（悬赏 boss / 任务怪）—— 同上。 */
  referX: number;
  referY: number;
}

let cache: Map<string, MonsterDef> | null = null;

/** 第 269 轮：按官方列（subType / mainType / quality）挑贴近玩家等级的野外怪 tid。
 *  任务条件 F_KillMonsterSType / F_KillMonsterMType / F_KillMonsterByQuality 只给了属性，
 *  没有具体怪 id —— 靠这个函数把「属性条件」翻译成「野外能刷出来的怪」，
 *  否则接了这类任务后 AOI 池里永远没有目标怪，进度只能靠 GM。
 *  只取 Mb* 前缀（普通野外/副本怪），排除 Bs*（首领）与 Xy*（活动）避免刷出秒人的怪。
 *  选怪两条硬约束（真机血泪）：
 *    1) lv <= 玩家等级 —— 曾经按「最接近玩家等级」选，110 级角色接个属性任务后野外立刻刷
 *       同等级怪，2 秒被咬死一轮（死亡循环）；
 *    2) 单次最大攻击 <= maxHp/40 —— 光看等级不够，官方 100 级怪 minAttack 已到 2596，
 *       而 110 级裸装角色只有 2280 血，一级之差就是秒杀。按「挨 40 下才死」筛，
 *       玩家挂机打得动、也不会被一刀带走。
 *  选怪分四档，逐档放宽（先保证「打得过」，再保证「有怪可打」）：
 *    ① Mb* 且 lv<=玩家 且 atk<=上限   ② Mb* 且 lv<=玩家
 *    ③ 任意前缀 且 lv<=玩家 且 atk<=上限   ④ 任意前缀 且 lv<=玩家
 *  伤害测试木桩（Mb6001*，hp 9999999）永远排除——刷出来只会让玩家对着打不动的靶子砍。 */
export function pickMonstersBy(
  field: 'subType' | 'mainType' | 'quality',
  value: string,
  lv: number,
  n = 2,
  maxAtk = Number.POSITIVE_INFINITY,
): string[] {
  const ms = loadMonsters();
  const t1: { id: string; lv: number }[] = [];
  const t2: { id: string; lv: number }[] = [];
  const t3: { id: string; lv: number }[] = [];
  const t4: { id: string; lv: number }[] = [];
  for (const m of ms.values()) {
    if (m.id.startsWith('Mb6001')) continue;
    const v = field === 'subType' ? m.subType : field === 'mainType' ? m.mainType : m.quality;
    if (String(v ?? '') !== value) continue;
    if (m.lv > lv) continue;
    const wild = m.id.startsWith('Mb');
    const safe = m.maxAttack <= maxAtk;
    const row = { id: m.id, lv: m.lv };
    if (wild && safe) t1.push(row);
    else if (wild) t2.push(row);
    else if (safe) t3.push(row);
    else t4.push(row);
  }
  const pick = [t1, t2, t3, t4].find((p) => p.length) ?? [];
  pick.sort((a, b) => b.lv - a.lv);
  return pick.slice(0, n).map((r) => r.id);
}

export function loadMonsters(): Map<string, MonsterDef> {
  if (cache) return cache;
  const lines = readFileSync(FILE, 'utf8').split('\n');
  const header = lines[0].split('`');
  const col = (n: string) => header.indexOf(n);
  const iId = col('id');
  const iName = col('name');
  const iMainType = col('mainType');
  const iSubType = col('subType');
  const iQuality = col('quality');
  const iLv = col('lv');
  const iHp = col('maxHP');
  const iExp = col('exp');
  const iAlert = col('alertDistance');
  const iMove = col('moveSpeed');
  const iAtkSpeed = col('attackSpeed');
  const iMinAtk = col('minAttack');
  const iMaxAtk = col('maxAttack');
  const iLoot = col('lootId');
  const iDropRule = col('dropCreateRule');
  const iSw = col('shengWang');
  const iShanBi = col('shanBi');
  const iZhaoJia = col('zhaoJia');
  const iBaoJi = col('baoJi');
  const iMapId = col('mapId');
  const iRefer = col('referPoints');
  const map = new Map<string, MonsterDef>();
  // 前两行是列名与类型声明
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const c = line.split('`');
    const id = c[iId];
    if (!id) continue;
    map.set(id, {
      id,
      name: c[iName] ?? '',
      lv: Number(c[iLv]) || 1,
      maxHp: Number(c[iHp]) || 1,
      exp: Number(c[iExp]) || 0,
      alertDistance: Number(c[iAlert]) || 8,
      moveSpeed: Number(c[iMove]) || 0.25,
      attackSpeed: Number(c[iAtkSpeed]) || 2,
      minAttack: Number(c[iMinAtk]) || 1,
      maxAttack: Number(c[iMaxAtk]) || 1,
      lootId: c[iLoot] ?? '',
      dropCreateRule: Number(c[iDropRule]) || 0,
      shengWang: String(c[iSw] ?? '').replace(/\r$/, '').trim(),
      mainType: String(c[iMainType] ?? '').replace(/\r$/, '').trim(),
      subType: String(c[iSubType] ?? '').replace(/\r$/, '').trim(),
      quality: String(c[iQuality] ?? '').replace(/\r$/, '').trim(),
      shanBi: Number(c[iShanBi]) || 0,
      zhaoJia: Number(c[iZhaoJia]) || 0,
      baoJi: iBaoJi >= 0 ? (Number(c[iBaoJi]) || 0) : 0,
      // r383 Batch 20B：mapId / referPoints(`x,y`) —— 悬赏 boss 的官方落点（Xy1003101 → m1003 + 136,49）。
      mapId: String(c[iMapId] ?? '').replace(/\r$/, '').trim(),
      referX: Number(String(c[iRefer] ?? '').split(',')[0]) || 0,
      referY: Number(String(c[iRefer] ?? '').split(',')[1]) || 0,
    });
  }
  cache = map;
  return map;
}

export function getMonster(id: string): MonsterDef | undefined {
  return loadMonsters().get(id);
}

/** 随机攻击力：表里是 minAttack~maxAttack 区间 */
export function rollAttack(def: MonsterDef): number {
  const lo = Math.min(def.minAttack, def.maxAttack);
  const hi = Math.max(def.minAttack, def.maxAttack);
  return lo + Math.floor(Math.random() * (hi - lo + 1));
}
