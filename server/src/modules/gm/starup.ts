// 第 178 轮：装备升星（铁匠铺第三个页签，C2S_71 -> S2C_71）。
//
// 协议（proto/hot/msgmap.json）：71 req=IntStrMsg resp=Int2Msg；旧表 proto/msgmap.json
// 里这个号 req/resp 都不存在，所以 handler 必须 isHot() 门控成空 ack。
//
// 客户端契约（client-hot/EquipUpgradeView.ts）：
//   onEquipStartUp() 发 C2S_71 {strValue:uuid, intValue:currIndexX}，star >= 5 直接提示满星不开包；
//   onStartUpdate(code, body) 读 body.it1(星 0..5) 与 body.it2(进度 0..9)，进度 9 之后 getNextStar 进下一星；
//   onShowStartUpCostItem() 用 EquipsStarUpData.find(star==it1 && starProgress==it2) 取
//   starCostBindMoney（货币 10002，purseOf 里映射到 p.money）与 starCost（道具数量，
//   道具 id 取 ConstantData.tbcStarUpgrade 的第二段 I0030082），mainType==1 时两者都 ×2。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);

/** 升星上限（客户端 itemCfg.maxStarUpgrade 在本版本表里恒为 5） */
export const STAR_MAX = 5;
/** 每星内的进度上限，进度到 9 之后进入下一星（客户端 getNextStar: 9==i ? t+1 : t） */
export const PROGRESS_MAX = 9;
/** ConstantData.tbcStarUpgrade = '10002;I0030082'，升星道具取第二段 */
export const STAR_ITEM = 'I0030082';

export interface StarRow {
  star: number;
  progress: number;
  money: number;
  itemCount: number;
}

let cache: StarRow[] | null = null;

function rows(): StarRow[] {
  if (cache) return cache;
  const out: StarRow[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/EquipsStarUpData.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    const col = (k: string) => head.indexOf(k);
    const num = (parts: string[], k: string) => {
      const n = Number((parts[col(k)] ?? '').trim());
      return Number.isFinite(n) ? n : 0;
    };
    for (const line of lines.slice(2)) {
      const parts = line.split(SEP);
      out.push({
        star: num(parts, 'star'),
        progress: num(parts, 'starProgress'),
        money: num(parts, 'starCostBindMoney'),
        itemCount: num(parts, 'starCost'),
      });
    }
  } catch {
    // 缺表时留空表：handler 视作「无此行」回失败码，绝不抛异常
  }
  cache = out;
  return out;
}

/** 升星表总行数（探针用） */
export function starRowCount(): number {
  return rows().length;
}

/** 按 (星, 进度) 取配置行 */
export function starRow(star: number, progress: number): StarRow | undefined {
  return rows().find((r) => r.star === star && r.progress === progress);
}

/** 本次升星的成本；weapon=true 表示 mainType==1（客户端对武器双倍） */
export function starCostOf(star: number, progress: number, weapon: boolean): { money: string; item: string; count: number } | null {
  const row = starRow(star, progress);
  if (!row) return null;
  // 表里 51 行 = 0..4 星各 10 档（50 行，成本均 > 0）+ 1 行 5 星 0 进度的终局哨兵（成本 0/0）。
  // 终局行不是可升星档位，按「无此行」处理，避免 0 成本无限升星。
  if (row.money <= 0 && row.itemCount <= 0) return null;
  const mul = weapon ? 2 : 1;
  return { money: row.money * mul, item: STAR_ITEM, count: row.itemCount * mul };
}

/** 下一档 (星, 进度)：进度满 9 进下一星的 0 */
export function starNext(star: number, progress: number): { star: number; progress: number } {
  if (progress >= PROGRESS_MAX) return { star: star + 1, progress: 0 };
  return { star, progress: progress + 1 };
}
