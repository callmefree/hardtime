// 全局收益倍率（expRate / goldRate）。
//
// 本批要求：倍率不许写死在业务代码里，必须可由「环境变量」或「配置文件」调整，默认 1.0（= 原行为逐字不变）。
// 优先级：环境变量 > server/data/rates.json > 1.0。
//
// 为什么倍率放在 core/rates.ts 而不是塞进 ConstantData：ConstantData 是**官服原表**，
// 往里加我们自己造的 key 会让后续表对比/覆盖失去基线（且 client-hot 也会读这张表）。自拟值单独放文件。
import { readFileSync } from 'node:fs';

export interface Rates { expRate: number; goldRate: number; goldMoneyRate: number; source: string }

const DEFAULTS: Rates = { expRate: 1, goldRate: 1, goldMoneyRate: 1, source: 'default' };

let cached: Rates | null = null;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

/** 读 server/data/rates.json（缺文件/坏 JSON 一律回落默认 1.0，不抛）。 */
function fromFile(): Partial<Rates> {
  try {
    const url = new URL('../../data/rates.json', import.meta.url);
    const raw = JSON.parse(readFileSync(url.pathname, 'utf8'));
    const out: Partial<Rates> = {};
    const e = num(raw?.expRate); if (Number.isFinite(e)) out.expRate = e;
    const g = num(raw?.goldRate); if (Number.isFinite(g)) out.goldRate = g;
    const m = num(raw?.goldMoneyRate); if (Number.isFinite(m)) out.goldMoneyRate = m;
    return out;
  } catch { return {}; }
}

/** 当前生效倍率（首次调用时解析并缓存）。 */
export function rates(): Rates {
  if (cached) return cached;
  const file = fromFile();
  let source = Object.keys(file).length ? 'file' : 'default';
  const envExp = num(process.env.HARDTIME_EXP_RATE);
  const envGold = num(process.env.HARDTIME_GOLD_RATE);
  const envMoney = num(process.env.HARDTIME_GOLD_MONEY_RATE);
  const pick = (env: number, fileV: number | undefined, def: number): number => {
    if (Number.isFinite(env)) { source = 'env'; return env; }
    return fileV != null ? fileV : def;
  };
  cached = {
    expRate: pick(envExp, file.expRate, DEFAULTS.expRate),
    goldRate: pick(envGold, file.goldRate, DEFAULTS.goldRate),
    goldMoneyRate: pick(envMoney, file.goldMoneyRate, DEFAULTS.goldMoneyRate),
    source,
  };
  return cached;
}

/** 测试用：清缓存重新解析（生产不调用）。 */
export function reloadRates(): void { cached = null; }

/** 经验倍率缩放。rate=1 时**原值返回**（含小数），保证默认行为逐字不变。 */
export function scaleExp(base: number): number {
  const r = rates().expRate;
  if (r === 1) return base;
  return Math.floor(base * r);
}

/** 金币（money，含绑金）倍率缩放；rate=1 原值返回。 */
export function scaleGoldMoney(base: number): number {
  const r = rates().goldMoneyRate;
  if (r === 1) return base;
  return Math.floor(base * r);
}

/** 金币（gold / 绑钻 10003/10004）倍率缩放；rate=1 原值返回。 */
export function scaleGold(base: number): number {
  const r = rates().goldRate;
  if (r === 1) return base;
  return Math.floor(base * r);
}
