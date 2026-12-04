// 第 151 轮：TbcLunZhiManager 轮制活动族（纯 HOT）。
// C2S_1652 bodyless -> LunZhiHuoDongInfo（主面板）；同时推送 12 个 S2C 号，
// 对应客户端 TbcLunZhiManager.addEvent 的 12 个真消费者。
// 配置：lunzhiTbcData / LbConstTbcData / LbBuJiTbcData / LbTeHuiTbcData /
// LbLeijiTbcData / LbLaoDaiXinTbcData / LbXiaoFeiTbcData / LbMbZeroTbcData /
// LbMbSecondTbcData / LbFishTbcData。旧表整段无 1652-1668，handler 层 isHot gate。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CACHE = new Map<string, string[][]>();
function rows(name: string): string[][] {
  let r = CACHE.get(name);
  if (r) return r;
  try {
    r = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(NL).slice(2).filter((l) => l.trim().length > 0)
      .map((l) => l.replace(CR, '').split(SEP));
  } catch { r = []; }
  CACHE.set(name, r);
  return r;
}
const intOf = (v: string | number | undefined, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
const firstOf = (v: string | undefined, d = 1) => { const n = Number(String(v ?? '').split(',')[0]); return Number.isFinite(n) && n > 0 ? n : d; };

/** 当前活动（首行的 id 列）与结束时间字符串（毫秒）。 */
export function lzActive(): { zhuHdId: string; endMs: number } {
  const r = rows('lunzhiTbcData');
  const row = r[0] ?? [];
  // 客户端 getMainId 用配置缓存键（第 0 列 onlyId）查表，取第 2 列会导致 mainCfg 为 null、弹 SCRIPTFANYI002250。
  const zhuHdId = String(row[0] ?? row[2] ?? 'lzhdTbc_laobing_003');
  const days = Math.max(1, intOf(row[6], 1));
  return { zhuHdId, endMs: Date.now() + days * 86400e3 };
}

/** 累签/目标型（Accepttask）：status 2=可领红点 / 1=进行中 / 3=已完成。 */
export function lzAcceptRows(table: string): { list: { it1: number; it2: number }[]; status: number; id: string }[] {
  const rs = rows(table);
  const out = rs.slice(0, 10).map((r, i) => {
    const pars = String(r[4] ?? '').split(',');
    return {
      list: [{ it1: firstOf(pars[0], 1), it2: intOf(pars[1], 1) }],
      status: i === 0 ? 2 : 1,
      id: String(r[0] ?? ''),
    };
  });
  return out.length > 0 ? out : [{ list: [{ it1: 1, it2: 1 }], status: 2, id: table }];
}

/** 礼包/补给型（IntStrMsg）：intValue=已购数（0），strValue=配置 id。 */
export function lzIntStrRows(table: string): { intValue: number; strValue: string }[] {
  const rs = rows(table);
  const out = rs.slice(0, 10).map((r) => ({ intValue: 0, strValue: String(r[0] ?? '') }));
  return out.length > 0 ? out : [{ intValue: 0, strValue: table }];
}

/** 老带新商城（IntStrMsg）：列 id/currPrice/buyNum。 */
export function lzShopRows(): { intValue: number; strValue: string }[] {
  const rs = rows('LbLaoDaiXinTbcData');
  const out = rs.slice(0, 10).map((r) => ({ intValue: 0, strValue: String(r[0] ?? '') }));
  return out.length > 0 ? out : [{ intValue: 0, strValue: '101301' }];
}

/** 钓鱼场（IntStrMsg）：fishId -> intValue。 */
export function lzFishShopRows(): { intValue: number; strValue: string }[] {
  const rs = rows('LbFishTbcData');
  const out = rs.slice(0, 10).map((r) => ({ intValue: 0, strValue: String(r[0] ?? '') }));
  return out.length > 0 ? out : [{ intValue: 0, strValue: '1' }];
}

/** 主面板 1652 载荷。hdView 必须为 1，否则客户端不装载。 */
export function lzInfoPayload() {
  const a = lzActive();
  return {
    hdView: 1,
    zhuHdId: a.zhuHdId,
    lzhdEndTime: String(a.endMs),
    lzhdreward1Info: lzAcceptRows('LbMbZeroTbcData'),
    lzhdreward2Info: lzAcceptRows('LbMbSecondTbcData'),
    lzhdSupplyInfo: lzIntStrRows('LbBuJiTbcData'),
    lzhdGiftInfo: lzIntStrRows('LbTeHuiTbcData'),
    lzhdConsumeInfo: lzAcceptRows('LbXiaoFeiTbcData'),
    lzhdSponsorInfo: lzAcceptRows('LbLeijiTbcData'),
    laobingbi: 0,
    lzhdShopInfo: lzShopRows(),
    todayLaobingbi: 0,
    lzGuiNaData: { intValue: 1, intValue2: 0, intValue3: 1, intValue4: 5, strValue: '' },
    lzfishInfo: {
      lzdy: 1,
      lzhdDyShop: lzFishShopRows(),
      lzhdDyCost: {
        lzhdDyStatus: [{ strValue: '1', intValue: 0, intValue2: 0 }],
        lzhdDyItemCount: [{ intValue: 0, strValue: '10043' }],
      },
    },
  };
}

/** 1660 老兵币变动。 */
export function lzCoinPayload(total = 0, today = 0) { return { it1: total, it2: today }; }

/** 1661 整理/渔获面板。 */
export function lzGuiNaPayload() { return { intValue: 1, intValue2: 0, intValue3: 1, intValue4: 5, strValue: '' }; }

/** 1667 单个钓场刷新（strValue=fishId，intValue=已兑换数）。 */
export function lzFishShopPayload(fishId = '1', count = 0) { return { intValue: count, strValue: fishId }; }

/** 1668 钓鱼状态/计数。 */
export function lzFishCountPayload() {
  return {
    lzhdDyStatus: [{ strValue: '1', intValue: 0, intValue2: 0 }],
    lzhdDyItemCount: [{ intValue: 0, strValue: '10043' }],
  };
}
