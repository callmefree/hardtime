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

/** 基金领取：一次请求领取该档位层级（0 普通 / 1 超级）所有达标未领档。
 *  客户端 JiJinView/CareerStationOrderDlg 的 it2 恒为 -1（不传档位 id），点任一可领图标即
 *  一次收完该层级全部可领档；it2>0 仅保留给探针/旧客户端显式指定单档。
 *  返回本次新领的档位行、配置 id 与展平后的奖励 items（调用侧负责真发奖并落盘）。 */
export interface FundClaimPick {
  ok: boolean;
  reason?: 'no-player' | 'no-row' | 'locked' | 'not-bought' | 'claimed' | 'none';
  rows: FundRow[];
  ids: string[];
  items: [string, number][];
}

export function fundClaimPick(
  p: { lv: number; fundClaimed?: string[] } | null | undefined,
  typeRaw: unknown,
  wantIdRaw: unknown,
  tierRaw: unknown,
  bought: boolean,
): FundClaimPick {
  const fail = (reason: FundClaimPick['reason']): FundClaimPick => ({ ok: false, reason, rows: [], ids: [], items: [] });
  if (!p) return fail('no-player');
  const type = Number(typeRaw ?? 1) || 1;
  const wantId = Math.trunc(Number(wantIdRaw ?? -1));
  const tier = Number(tierRaw ?? 0) === 1 ? 1 : 0;
  const rows = loadFundData().filter((r) => r.type === type).sort((a, b) => a.id - b.id);
  const claimed = p.fundClaimed ?? [];
  const keyOf = (r: FundRow) => `${type}:${r.id}${tier === 1 ? ':1' : ''}`;
  const explicit = wantId > 0 ? rows.find((r) => r.id === wantId) : undefined;
  if (wantId > 0 && !explicit) return fail('no-row');
  if (!bought) return fail('not-bought');
  const picked: FundRow[] = [];
  if (explicit) {
    if (p.lv < explicit.conditionPara) return fail('locked');
    if (claimed.includes(keyOf(explicit))) return fail('claimed');
    picked.push(explicit);
  } else {
    for (const r of rows) {
      if (p.lv < r.conditionPara) continue;
      if (claimed.includes(keyOf(r))) continue;
      picked.push(r);
    }
    if (!picked.length) return fail('none');
  }
  p.fundClaimed = [...claimed, ...picked.map(keyOf)];
  return {
    ok: true,
    rows: picked,
    ids: picked.map((r) => String(r.id)),
    items: picked.flatMap((r) => (tier === 1 ? r.superRewards : r.rewards)),
  };
}
