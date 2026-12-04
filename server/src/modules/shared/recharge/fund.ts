import { readFileSync } from 'node:fs';

/** fundData.txt：id`type`conditionPara`rewards`superRewards`titleDisplay`type1 */
export interface FundRow {
  id: number;
  type: number;
  conditionPara: number;
  rewards: [string, number][];
  superRewards: [string, number][];
}

function pairs(cell: string): [string, number][] {
  return (cell ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const [t, n] = x.split(',');
      return [t.trim(), Number(n) || 1] as [string, number];
    });
}

let cache: FundRow[] | null = null;

export function loadFundData(): FundRow[] {
  if (cache) return cache;
  const raw = readFileSync(new URL('../../../../data/config/fundData.txt', import.meta.url).pathname, 'utf8');
  const lines = raw.split('\n').filter((l) => l.trim());
  cache = lines.slice(2).map((line) => {
    const c = line.split('`');
    return {
      id: Number(c[0]) || 0,
      type: Number(c[1]) || 0,
      conditionPara: Number(c[2]) || 0,
      rewards: pairs(c[3]),
      superRewards: pairs(c[4]),
    };
  });
  return cache;
}
