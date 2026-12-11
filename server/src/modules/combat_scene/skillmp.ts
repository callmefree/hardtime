// P5-3 / §22.3：SkillData.expend 的懒加载缓存（原 index.ts 顶层，逐字下沉）。
// 初始化时机不变：首次调用 skillMpCost() 时读表；读表失败按 0 蓝耗并缓存，与迁移前一致。
import { readFileSync } from 'node:fs';

/** r310：技能蓝耗。SkillData.expend 形如「1;150」（类型1=法力;数量），空串=不耗。 */
const SKILL_MP_CACHE = new Map<string, number>();
export function skillMpCost(skillId: string): number {
  const key = String(skillId ?? '').trim();
  if (!key) return 0;
  const hit = SKILL_MP_CACHE.get(key);
  if (hit !== undefined) return hit;
  let cost = 0;
  try {
    const txt = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n');
    const head = (lines[0] ?? '').split('\u0060').map((x) => x.trim());
    const iId = head.indexOf('realId');
    const iExp = head.indexOf('expend');
    if (iId >= 0 && iExp >= 0) {
      for (let i = 2; i < lines.length; i++) {
        const c = (lines[i] ?? '').split('\u0060');
        if (c[iId] !== key) continue;
        const raw = String(c[iExp] ?? '').trim();
        if (raw) {
          const [type, n] = raw.split(';');
          if (String(type) === '1') cost = Math.max(0, Math.trunc(Number(n) || 0));
        }
        break;
      }
    }
  } catch { cost = 0; }
  SKILL_MP_CACHE.set(key, cost);
  return cost;
}

/** skillExpendOf: SkillData.expend 的类型码（0=怒气/1=法力）与数量。空/未解析按类型1数量0。
 * 26G regress 修复：整表解析结果按 realId 缓存（原实现每次施法全量读 1.27MB SkillData.txt，
 * act_fuben 单探针数千次 111 施法即把事件循环拖死、214 退出帧超时）。 */
const SKILL_EXPEND_CACHE = new Map<string, { type: number; amount: number }>();
export function skillExpendOf(skillId: string): { type: number; amount: number } {
  const key = String(skillId ?? '').trim();
  if (!key) return { type: 1, amount: 0 };
  const hit = SKILL_EXPEND_CACHE.get(key);
  if (hit !== undefined) return hit;
  let parsed: { type: number; amount: number } = { type: 1, amount: 0 };
  try {
    const txt = readFileSync(new URL('../../../data/config/SkillData.txt', import.meta.url).pathname, 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n');
    const head = (lines[0] ?? '').split('\u0060').map((x) => x.trim());
    const iId = head.indexOf('realId');
    const iExp = head.indexOf('expend');
    if (iId >= 0 && iExp >= 0) {
      for (let i = 2; i < lines.length; i++) {
        const c = (lines[i] ?? '').split('\u0060');
        if (c[iId] !== key) continue;
        const raw = String(c[iExp] ?? '').trim();
        if (raw) {
          const [type, n] = raw.split(';');
          parsed = { type: Number(type) || 0, amount: Math.max(0, Math.trunc(Number(n) || 0)) };
        }
        break;
      }
    }
  } catch { parsed = { type: 1, amount: 0 }; }
  SKILL_EXPEND_CACHE.set(key, parsed);
  return parsed;
}

/** 26D (TC-007): 按静态天赋与活跃 buff 减耗比例折算最终蓝耗，最低为 0。 */
export function effectiveSkillMpCost(rawCost: number, consumFaliRate = 0, buffWeakenRate = 0): number {
  const base = Number(rawCost) || 0;
  if (base <= 0) return 0;
  const factor = Math.max(0, 1 + (Number(consumFaliRate) || 0) - Math.max(0, Number(buffWeakenRate) || 0));
  return Math.max(0, Math.round(base * factor));
}

/**
 * 26G (TC-010): 怒气消耗 = max(0, round(amount * (1+consumNuqiRate)) + consumNuqi)。
 * 客户端证据 SkillConditionChecker.checkExpend: expend[1]*(1+consumNuqiRate+consumFaliRate)(比例);
 * 1010 consumNuqi=-5/-10 为 desc 绝对点数(客户端尚无独立读取, 按 desc 口径同公式叠加)。
 */
export function skillSpendOf(skillId: string, mods: { consumNuqiRate?: number; consumNuqi?: number; consumFaliRate?: number }): number {
  const { type, amount } = skillExpendOf(skillId);
  if (type === 0) {
    const rate = Number(mods.consumNuqiRate) || 0;
    const flat = Math.trunc(Number(mods.consumNuqi) || 0);
    return Math.max(0, Math.round(amount * (1 + rate)) + flat);
  }
  return effectiveSkillMpCost(amount, mods.consumFaliRate ?? 0, 0);
}
