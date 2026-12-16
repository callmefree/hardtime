// 第 155 轮：职业基金 CareerStationOrder 931/932 载荷构造（HOT-only，OLD 表无 req/resp）。
// 协议形状与已实现的 491/492 逐字段同构，配置同为 fundData.txt（fund.ts loadFundData）。
// 客户端 CareerStationOrderDlg：931->{it: fundType} -> FundInfo；932->{it1: fundType, it2:-1, it3:tier} -> Int2Strs。
// 注意客户端 it2 恒为 -1（不传档位 id），故 932 领取时按「第一个可领档」自动推进。
import { loadFundData } from './fund.ts';

export interface CfPlayer { lv: number; funds?: Record<string, boolean>; fundClaimed?: string[]; }

export interface CfRow {
  id: number; cfgId: string; conditionPara: number;
  items: [string, number][]; superItems: [string, number][];
}

export function cfRows(type: number): CfRow[] {
  return loadFundData()
    .filter((r) => r.type === type)
    .sort((a, b) => a.id - b.id)
    .map((r) => ({
      id: r.id, cfgId: String(r.id), conditionPara: r.conditionPara,
      items: r.rewards, superItems: r.superRewards,
    }));
}

function claimedKey(type: number, id: number, tier: number): string {
  return tier === 1 ? type + ':' + id + ':1' : type + ':' + id;
}

function isBought(p: CfPlayer, rows: CfRow[]): boolean {
  if (p.funds && p.funds[String(rows.length ? rows[0].type : 0)]) return true;
  const minLv = rows.length ? Math.min(...rows.map((r) => r.conditionPara)) : 0;
  return p.lv >= minLv;
}

/** 931 FundInfo：list 至少 1 行（type 17 空表时给兜底行，客户端 getStatus 有 length 守卫但 setData 仍需数组）。 */
export function cfInfoPayload(p: CfPlayer, typeRaw: unknown) {
  const type = Number(typeRaw ?? 0) || 0;
  const rows = cfRows(type);
  const bought = isBought(p, rows);
  const claimed = p.fundClaimed ?? [];
  const list = rows.map((r) => {
    const open = p.lv >= r.conditionPara ? 1 : 0;
    return {
      it1: r.id,
      it2: claimed.includes(claimedKey(type, r.id, 0)) ? 2 : open,
      it3: bought ? (claimed.includes(claimedKey(type, r.id, 1)) ? 2 : open) : 0,
    };
  });
  return {
    type,
    status: bought ? 1 : 0,
    count: rows.filter((r) => p.lv >= r.conditionPara && !claimed.includes(claimedKey(type, r.id, 0))).length,
    list: list.length ? list : [{ it1: 0, it2: 0, it3: 0 }],
  };
}

export interface CfClaim {
  ok: boolean;
  /** 本次新领的第一档配置 id（兼容旧单档调用方） */
  cfgId: string;
  /** 本次新领的全部档位配置 id（客户端点一下即收完该层级全部可领档） */
  cfgIds: string[];
  items: [string, number][];
  tier: number;
}

/**
 * 932 领奖。batch57：client it2=-1 表示「一键收取该层级全部可领档」（官服点一下全部收取）；
 * 若给出具体档 id 则只按该 id 领取（探针/旧客户端兼容）。
 * 无充值通道，沿用 boughtFund 口径：玩家等级达到该基金最低档即视为已购买。
 */
export function cfClaim(p: CfPlayer, typeRaw: unknown, rowRaw: unknown, tierRaw: unknown): CfClaim {
  const type = Number(typeRaw ?? 0) || 0;
  const tier = Number(tierRaw ?? 0) === 1 ? 1 : 0;
  const rowId = Number(rowRaw ?? -1);
  const rows = cfRows(type);
  const bought = isBought(p, rows);
  const claimed = p.fundClaimed ?? [];
  const picked: CfRow[] = [];
  if (Number.isFinite(rowId) && rowId > 0) {
    const row = rows.find((r) => r.id === rowId);
    if (row && p.lv >= row.conditionPara && !(tier === 1 && !bought) && !claimed.includes(claimedKey(type, row.id, tier))) {
      picked.push(row);
    }
  } else {
    if (!(tier === 1 && !bought)) {
      for (const r of rows) {
        if (p.lv < r.conditionPara) continue;
        if (claimed.includes(claimedKey(type, r.id, tier))) continue;
        picked.push(r);
      }
    }
  }
  if (!picked.length) {
    return { ok: false, cfgId: String(Math.max(0, rowId)), cfgIds: [], items: [], tier };
  }
  p.fundClaimed = [...claimed, ...picked.map((r) => claimedKey(type, r.id, tier))];
  const items = picked.flatMap((r) => (tier === 1 ? r.superItems : r.items));
  return { ok: true, cfgId: picked[0].cfgId, cfgIds: picked.map((r) => r.cfgId), items, tier };
}

/**
 * 第 232 轮：清空 931/932 的领取台账（重测用，仅内网 GM 口调用）。
 * 验收探针必须能回到「有档可领」的初值——历轮验收会把 type=8 的 30 档全部领空，
 * 之后 932 只能回 S2C_20 errorNum=-1，「真扣真发」这条断言就永久失去被测对象（F13② 夹具纪律）。
 * 只清 fundClaimed，不动 funds（购买态）与玩家其它字段。返回清掉的条数。
 */
export function cfReset(p: CfPlayer): number {
  const n = (p.fundClaimed ?? []).length;
  p.fundClaimed = [];
  return n;
}

/**
 * 933 IntStrMsg：职业战令（CareerStationOrder）开启/结束通知。
 * 客户端 NetClient 的 S2C_933：intValue==1 ⇒ zhiyeZhanlingOver=false 且 sysClose('so_zhiyezhanling')（=已结束、隐藏系统）；
 * 其它值 ⇒ zhiyeZhanlingOver=true、zhiyeZhanlingEndTime=strValue，并 triggerByLv(SystemOpenData.openPars=10)。
 * SysOpenManager.checkCfgCondition 中 `"so_zhiyezhanling"==h.id && !playerData.zhiyeZhanlingOver` 直接返回 false，
 * 而 PlayerData 该字段默认 false ⇒ 不发 933 时职业基金/战令面板永远不可达（931/932 虽有 handler 但没有入口）。
 * 本仓库没有任何职业战令赛季窗口配置（activityOpenTimeData 无对应行、fundData 无日期列），
 * 因此 strValue 给空串：客户端 `if(endTime)` 不成立，不启动倒计时，也不编造赛季时间。
 */
export function cfEndNotice(): { intValue: number; strValue: string } {
  return { intValue: 0, strValue: '' };
}
