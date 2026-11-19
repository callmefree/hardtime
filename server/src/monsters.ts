// MonsterData.txt 解析：怪物模板（等级/血量/经验/移速/攻速/攻击力）
// 客户端手里有同一份表，服务端只用它算数值，不重复下发。
import { readFileSync } from 'node:fs';

const FILE = new URL('../data/config/MonsterData.txt', import.meta.url).pathname;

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
}

let cache: Map<string, MonsterDef> | null = null;

export function loadMonsters(): Map<string, MonsterDef> {
  if (cache) return cache;
  const lines = readFileSync(FILE, 'utf8').split('\n');
  const header = lines[0].split('`');
  const col = (n: string) => header.indexOf(n);
  const iId = col('id');
  const iName = col('name');
  const iMainType = col('mainType');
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
