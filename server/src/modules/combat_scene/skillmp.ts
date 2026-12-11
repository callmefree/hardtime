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

/** 26D (TC-007): 按静态天赋与活跃 buff 减耗比例折算最终蓝耗，最低为 0。 */
export function effectiveSkillMpCost(rawCost: number, consumFaliRate = 0, buffWeakenRate = 0): number {
  const base = Number(rawCost) || 0;
  if (base <= 0) return 0;
  const factor = Math.max(0, 1 + (Number(consumFaliRate) || 0) - Math.max(0, Number(buffWeakenRate) || 0));
  return Math.max(0, Math.round(base * factor));
}
