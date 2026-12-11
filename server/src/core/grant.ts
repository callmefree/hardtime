// 奖励发放口径（batch23j）。
//
// 背景（v01 2026-12-10 18:37 实玩）：结晶之证「捐献200个柯尼斯结晶」任务领了 code=0，
// 背包里 11007 一颗不到账。根因是 index.ts 的 grantSignItems 用 isVirtualItem（/^\d+$/）
// 把**所有纯数字 id** 当成虚拟货币塞进钱包：11007（柯尼斯结晶，ItemData mainType=1 虚拟道具、
// isinBag=1 可入包）落进 else 分支 `p.money += scaleGoldMoney(n)`，奖励被静默折成银币。
// 同一 bug 覆盖 1202 签到（11006 甲壳）、1203 累计签到（11007）、1207 团员任务（11006/11007）。
//
// 现口径：**只有显式货币白名单进钱包**，其余 id 一律按道具入包；纯数字且 ItemData 里查不到的 id
// 记 GRANT DROP 日志（不再偷偷折成银币，避免「钱多了但东西没有」这种既丢奖励又污染经济的行为）。
import { getItem } from './items.ts';

/** 钱包/经验/声望类显式白名单。
 *  10010 经验、10001/10002 金币与绑金、10003/10004 钻石与绑钻、10023 幻化币、
 *  10011..10057 声望（ItemData mainType=2 B_ShengWang, isinBag=0）、
 *  11002 公会贡献、10201/10202 帕拉里特。 */
export type GrantKind = 'exp' | 'money' | 'gold' | 'huan' | 'rep' | 'contrib' | 'wallet' | 'item' | 'drop';

const KIND: Readonly<Record<string, GrantKind>> = {
  '10010': 'exp',
  '10001': 'money',
  '10002': 'money',
  '10003': 'gold',
  '10004': 'gold',
  '10023': 'huan', // 幻化币 → p.huanCoin + S2C_15(10023)
  '10011': 'rep', // 金砂乡声望（及以下 11 个 ShengWangData 声望类型）
  '10012': 'rep',
  '10013': 'rep',
  '10014': 'rep',
  '10015': 'rep',
  '10018': 'rep',
  '10019': 'rep',
  '10020': 'rep',
  '10054': 'rep',
  '10055': 'rep',
  '10056': 'rep',
  '10057': 'rep',
  '11002': 'contrib', // 公会贡献 → members[].gongXian（net_guild_gongxian=20001 回读）
  '10201': 'wallet', // 帕拉里特（无独立钱包字段，落 p.wallets + S2C_15）
  '10202': 'wallet', // 帕拉里特·绑定
  // batch25k RW-005：官服 S2C_15 (CurrencyChangeResp) 实证走钱包属性的 13 个数字资源
  '10017': 'wallet', // 公会装备积分
  '10034': 'wallet', // 勇气纹章
  '10036': 'wallet', // 黑龙纹章
  '10037': 'wallet', // 秘境币
  '10039': 'wallet', // 柯尼斯领主徽记
  '10040': 'wallet', // 灾厄徽记
  '10060': 'wallet', // 先知纹章
  '10061': 'wallet', // 试炼纹章
  '10062': 'wallet', // 蛇风纹章
  '10065': 'wallet', // 圣战纹章
  '10066': 'wallet', // 太阳井纹章
  '11004': 'wallet', // 征服点
  '11005': 'wallet', // 战场荣誉
};

/** 判定一个奖励 id 的发放路径。非数字 id（I/SC/装备前缀）恒为道具。 */
export function grantKindOf(tempId: string): GrantKind {
  const id = String(tempId ?? '').trim();
  if (!id) return 'drop';
  const hit = KIND[id];
  if (hit) return hit;
  if (/^\d+$/.test(id)) return getItem(id) ? 'item' : 'drop';
  return 'item';
}

/** 同名 id 合并计数（1208 延伸奖励 / 多档一次领完时用），保留首次出现顺序。 */
export function mergeGrantItems(items: [string, number][]): [string, number][] {
  const order: string[] = [];
  const sum = new Map<string, number>();
  for (const [tid, n] of items) {
    const cnt = Math.max(0, Math.floor(Number(n) || 0));
    if (!cnt) continue;
    if (!sum.has(tid)) order.push(tid);
    sum.set(tid, (sum.get(tid) ?? 0) + cnt);
  }
  return order.map((tid) => [tid, sum.get(tid) ?? 0] as [string, number]);
}
