// batch36：功能开放门禁核心（SystemOpenData 权威，客户端 SysOpenManager.checkCfgCondition 同口径）。
// 依据：client-hot-486/SysOpenManager.ts checkCfgCondition + server/data/config/SystemOpenData.txt（119 行）。
// openType：1=等级 2=等级+开服天数 3=等级+opentime窗 4=开服天数窗 5=等级+创角天数 6=任务已完成 7=任务已接/已完成 9=外域等级。8 无 case 恒 false（so_lierenbuji，后续批次按任务锚处理）。
import { configRows } from './configtable.ts';

export interface SysOpenRow { openType: number; openPars: string[]; opentime: string[]; }

const DAY = 864e5;

/** 开服天数（客户端 getOpenServerDay = ceil((svrNow-openServerTime)/864e5)）。 */
export function openServerDayOf(openServerTime: number, now = Date.now()): number {
  const t = Number(openServerTime) || 0;
  if (!t) return 1;
  return Math.max(1, Math.ceil((now - t) / DAY));
}

/** 创角天数（客户端 getDaysNum(roleCreateTime) = ceil((svrNow-createdAt)/864e5)）。 */
export function roleAgeDaysOf(createdAt: number, now = Date.now()): number {
  const t = Number(createdAt) || 0;
  if (!t) return 1;
  return Math.max(1, Math.ceil((now - t) / DAY));
}

/** 开服时间归一：已有则用已有；缺失时以最早角色创建时间初始化；无角色回落 now。 */
export function resolveOpenServerTime(existing: unknown, players: Array<{ createdAt?: unknown }>, now = Date.now()): number {
  const e = Number(existing);
  if (Number.isFinite(e) && e > 0) return e;
  let best = 0;
  for (const p of players ?? []) { const c = Number(p?.createdAt); if (Number.isFinite(c) && c > 0 && (!best || c < best)) best = c; }
  return best || now;
}

let cache: Map<string, SysOpenRow> | null = null;
/** SystemOpenData 按 id 索引（懒加载；缺表/缺行返回 undefined ⇒ 门禁放行，CI 干净树不误杀）。 */
export function sysOpenRow(soId: string): SysOpenRow | undefined {
  if (!cache) {
    cache = new Map();
    for (const r of configRows('SystemOpenData')) {
      const split = (s: string) => String(s ?? '').split(';').map((x) => x.trim()).filter((x) => x.length > 0);
      cache.set(String(r.id), { openType: Number(r.openType) || 0, openPars: split(r.openPars), opentime: split(r.opentime) });
    }
  }
  return cache.get(soId);
}

/** 任务态：已接（tasks[].id）或已完成（doneTasks[]）。 */
function taskAccepted(p: any, id: string): boolean { return Array.isArray(p?.tasks) && p.tasks.some((t: any) => String(t?.id) === id); }
function taskDone(p: any, id: string): boolean { return Array.isArray(p?.doneTasks) && p.doneTasks.map(String).includes(id); }

/** 统一判定：与客户端 checkCfgCondition 同口径（pids/活动特判不在此批，见 batch36 报告）。 */
export function checkSysOpen(p: any, soId: string, openServerTime?: number, now = Date.now()): boolean {
  const row = sysOpenRow(soId);
  if (!row) return true;
  const lv = Number(p?.lv) || 0;
  const pars = row.openPars;
  const n = (i: number) => Number(pars[i]) || 0;
  switch (row.openType) {
    case 1: return lv >= n(0);
    case 2: return lv >= n(0) && openServerDayOf(openServerTime ?? resolveOpenServerTime((p as any)?.__openServerTime, [], now), now) >= n(1);
    case 3: {
      const c = Number(row.opentime[0]) || 0; const d = Number(row.opentime[1]) || 0;
      const sec = Math.ceil(now / 1000);
      if (!(lv >= n(0) && sec >= c && sec <= d)) return false;
      const g = n(1);
      if (g > 0) { const t = Number(openServerTime ?? resolveOpenServerTime((p as any)?.__openServerTime, [], now)); return t / 1000 + 24 * g * 3600 <= c; }
      return true;
    }
    case 4: { const day = openServerDayOf(openServerTime ?? resolveOpenServerTime((p as any)?.__openServerTime, [], now), now); return day >= n(0) && day <= n(1); }
    case 5: return lv >= n(0) && roleAgeDaysOf(Number(p?.createdAt) || 0, now) >= n(1);
    case 6: return taskDone(p, String(pars[1] ?? ''));
    case 7: return taskAccepted(p, String(pars[1] ?? '')) || taskDone(p, String(pars[1] ?? ''));
    case 9: return (Number(p?.tbcLv) || 0) >= n(0);
    default: return false;
  }
}

/** batch38：活动绝对窗（activityOpenTimeData.txt 权威）。等级取 SystemOpenData openPars[0]；
 *  serverDay=开服天偏移（与客户端 checkCfgCondition case3 的 g 段同义：开服时间+g天 <= 窗起）。
 *  活动号只走 checkActWindow（等级+窗），不再叠加 checkSysOpen 的 SystemOpenData opentime 段 ⇒ 不双重拦截。 */
export const ACT_WINDOWS: Record<string, { openSec: number; endSec: number; serverDay: number }> = {
  so_mtone: { openSec: 1791907200, endSec: 1792339199, serverDay: 0 },
  so_mttwo: { openSec: 1792339200, endSec: 1793116799, serverDay: 0 },
  so_mtthree: { openSec: 1793116800, endSec: 1793807999, serverDay: 0 },
  so_zhaohui: { openSec: 1762531200, endSec: 1764431999, serverDay: 0 },
  so_banzhounianhuodong: { openSec: 1793462400, endSec: 1794067199, serverDay: 0 },
  so_guoqinghuodong: { openSec: 1759075200, endSec: 1760198399, serverDay: 8 },
  so_mochaoruqin: { openSec: 1762531200, endSec: 1764431999, serverDay: 0 },
  so_mtjijie: { openSec: 1791907200, endSec: 1793807999, serverDay: 0 },
  so_qrduihuan: { openSec: 1794499200, endSec: 1794844799, serverDay: 8 },
  so_qrqiandao: { openSec: 1794499200, endSec: 1794758399, serverDay: 0 },
  so_shenmibaozang: { openSec: 1795104000, endSec: 1795363199, serverDay: 8 },
  so_spring: { openSec: 1777392000, endSec: 1777996799, serverDay: 0 },
  so_tianzairuqin: { openSec: 1795449600, endSec: 1797350399, serverDay: 0 },
  so_wuyihuodong: { openSec: 1759075200, endSec: 1760198399, serverDay: 8 },
  so_ydqiandao: { openSec: 1735660800, endSec: 1735919999, serverDay: 0 },
  so_yuandan: { openSec: 1735660800, endSec: 1736006399, serverDay: 0 },
  so_yurenjie: { openSec: 1790784000, endSec: 1791647999, serverDay: 8 },
  so_fubenkuanghuan: { openSec: 1790784000, endSec: 1791647999, serverDay: 0 },
};

/** 活动窗判定：缺表/缺行回落等级判定（CI 干净树不误杀）。 */
export function checkActWindow(soId: string, p: any, now = Date.now(), openServerTime?: number): boolean {
  const row = sysOpenRow(soId);
  if (!row) return true;
  const lv = Number(p?.lv) || 0;
  const needLv = Number(row.openPars[0]) || 0;
  const win = ACT_WINDOWS[soId];
  if (!win) return lv >= needLv;
  const sec = Math.ceil(now / 1000);
  if (!(lv >= needLv && sec >= win.openSec && sec <= win.endSec)) return false;
  if (win.serverDay > 0) {
    const t = Number(openServerTime ?? resolveOpenServerTime((p as any)?.__openServerTime, [], now));
    return t / 1000 + 24 * win.serverDay * 3600 <= win.openSec;
  }
  return true;
}

export const SYSOPEN_ACT_GATES: Record<number, string> = {
  1311: 'so_banzhounianhuodong', 1312: 'so_banzhounianhuodong', 1313: 'so_banzhounianhuodong', 1314: 'so_banzhounianhuodong', 1315: 'so_banzhounianhuodong', 1316: 'so_banzhounianhuodong', 1317: 'so_banzhounianhuodong', 1318: 'so_banzhounianhuodong', 1320: 'so_banzhounianhuodong', 1321: 'so_banzhounianhuodong', 1322: 'so_banzhounianhuodong', 1323: 'so_banzhounianhuodong', 1324: 'so_banzhounianhuodong', 1327: 'so_banzhounianhuodong', 1328: 'so_banzhounianhuodong', 1329: 'so_banzhounianhuodong', 1330: 'so_banzhounianhuodong',
  1431: 'so_guoqinghuodong', 1432: 'so_guoqinghuodong', 1433: 'so_guoqinghuodong', 1434: 'so_guoqinghuodong', 1435: 'so_guoqinghuodong', 1437: 'so_guoqinghuodong', 1439: 'so_guoqinghuodong',
  1481: 'so_mochaoruqin', 1482: 'so_mochaoruqin', 1483: 'so_mochaoruqin', 1484: 'so_mochaoruqin', 1485: 'so_mochaoruqin', 1486: 'so_mochaoruqin', 1487: 'so_mochaoruqin', 1488: 'so_mochaoruqin', 1489: 'so_mochaoruqin', 1491: 'so_mochaoruqin', 1493: 'so_mochaoruqin', 1494: 'so_mochaoruqin', 1497: 'so_mochaoruqin',
  1681: 'so_mtone', 1682: 'so_mtone', 1683: 'so_mtone', 1684: 'so_mtone', 1685: 'so_mtone', 1686: 'so_mtone', 1687: 'so_mtone', 1688: 'so_mtone', 1690: 'so_mtone', 1692: 'so_mtone', 1694: 'so_mtone', 1695: 'so_mtone', 1696: 'so_mtone', 1699: 'so_mtone', 1702: 'so_mtone', 1704: 'so_mtone', 1705: 'so_mtone',
  1461: 'so_mtjijie', 1721: 'so_mtjijie', 1722: 'so_mtjijie', 1724: 'so_mtjijie', 1725: 'so_mtjijie', 1726: 'so_mtjijie', 1727: 'so_mtjijie', 1728: 'so_mtjijie',
  1751: 'so_zhaohui', 1752: 'so_zhaohui', 1753: 'so_zhaohui', 1754: 'so_zhaohui', 1755: 'so_zhaohui',
  1281: 'so_shenmibaozang', 1282: 'so_shenmibaozang', 1283: 'so_shenmibaozang', 1284: 'so_shenmibaozang', 1285: 'so_shenmibaozang', 1286: 'so_shenmibaozang', 1287: 'so_shenmibaozang', 1288: 'so_shenmibaozang', 1289: 'so_shenmibaozang',
  731: 'so_spring', 732: 'so_spring', 738: 'so_spring', 740: 'so_spring', 742: 'so_spring', 743: 'so_spring', 744: 'so_spring', 749: 'so_spring', 756: 'so_spring', 757: 'so_spring', 761: 'so_spring', 2042: 'so_spring', 2044: 'so_spring', 2046: 'so_spring', 2047: 'so_spring',
  916: 'so_wuyihuodong', 917: 'so_wuyihuodong', 918: 'so_wuyihuodong', 919: 'so_wuyihuodong', 920: 'so_wuyihuodong', 921: 'so_wuyihuodong', 922: 'so_wuyihuodong', 923: 'so_wuyihuodong', 924: 'so_wuyihuodong', 926: 'so_wuyihuodong', 927: 'so_wuyihuodong', 1762: 'so_wuyihuodong', 1763: 'so_wuyihuodong',
  2151: 'so_tianzairuqin', 2152: 'so_tianzairuqin', 2153: 'so_tianzairuqin', 2154: 'so_tianzairuqin', 2155: 'so_tianzairuqin', 2156: 'so_tianzairuqin', 2157: 'so_tianzairuqin', 2158: 'so_tianzairuqin', 2159: 'so_tianzairuqin', 2161: 'so_tianzairuqin', 2162: 'so_tianzairuqin', 2163: 'so_tianzairuqin', 2181: 'so_tianzairuqin',
  901: 'so_yurenjie', 902: 'so_yurenjie', 903: 'so_yurenjie', 904: 'so_yurenjie', 905: 'so_yurenjie', 906: 'so_yurenjie', 911: 'so_yurenjie', 907: 'so_yurenjie', 908: 'so_yurenjie', 909: 'so_yurenjie', 910: 'so_yurenjie', 912: 'so_yurenjie', 913: 'so_yurenjie', 914: 'so_yurenjie', 1851: 'so_yurenjie', 1852: 'so_yurenjie', 1853: 'so_yurenjie', 1856: 'so_yurenjie', 1857: 'so_yurenjie', 1858: 'so_yurenjie', 1859: 'so_yurenjie', 1861: 'so_yurenjie', 1862: 'so_yurenjie', 1863: 'so_yurenjie', 1865: 'so_yurenjie',
  672: 'so_yuandan', 673: 'so_yuandan', 675: 'so_qrduihuan', 676: 'so_qrduihuan',
};

export function sysOpenActGateFor(msgId: number): string | undefined { return SYSOPEN_ACT_GATES[msgId]; }
/** batch37：圣铸页签第二层（client-hot-486/ZhanLuManager.ts:isShengZhuOpen）。 */
export function checkShengZhuOpen(p: { lv?: unknown }, peers: Array<{ lv?: unknown }> = []): boolean {
  const lv = Number(p?.lv) || 0;
  if (lv >= 60) return true;
  return lv >= 55 && (peers ?? []).some((x) => Number(x?.lv) >= 60);
}

/** batch37：TalentOpenData 某职业某方案(ascription)开启等级（缺行/缺档回 0）。 */
export function talentOpenLvOf(vocation: number, ascription: number): number {
  const row = configRows('TalentOpenData').find((r) => Number(r.vocation) === Number(vocation));
  if (!row) return 0;
  const sorts = String(row.sort ?? '').split(';').map((s) => Number(s) || 0);
  const opens = String(row.openLv ?? '').split(';').map((s) => Number(s) || 0);
  const i = sorts.indexOf(Number(ascription));
  return i >= 0 ? (Number(opens[i]) || 0) : 0;
}

/** batch37：大秘境图判定（FubenConfig.isShow=4，与客户端 fubenCfg3 同口径）。 */
export function isDamijingMap(mapId: string): boolean {
  const row = configRows('FubenConfig').find((r) => String(r.id) === String(mapId));
  return String(row?.isShow ?? '').trim() === '4';
}

/** batch37：大秘境商店子类型（MainType=2，MiJingShopView）。 */
export function isDamijingShopType(mainType: unknown): boolean { return Number(mainType) === 2; }

// ---- handler -> so_ 映射注册表（batch36 首批域；batch37 高等级域续补） ----
export const SYSOPEN_GATES: Record<number, string> = {
  // 符文 so_fuwen=35（981/982/983/985/986/987/988/990；984 已有行级 playerLv 校验保留）
  981: 'so_fuwen', 982: 'so_fuwen', 983: 'so_fuwen', 985: 'so_fuwen', 986: 'so_fuwen', 987: 'so_fuwen', 988: 'so_fuwen', 990: 'so_fuwen',
  // 宝石 so_baoshi=20
  1961: 'so_baoshi', 1962: 'so_baoshi', 1963: 'so_baoshi', 1964: 'so_baoshi', 1965: 'so_baoshi', 1966: 'so_baoshi', 1967: 'so_baoshi', 1968: 'so_baoshi',
  1970: 'so_baoshi', 1971: 'so_baoshi', 1972: 'so_baoshi', 1973: 'so_baoshi', 1974: 'so_baoshi', 1975: 'so_baoshi', 1976: 'so_baoshi', 1977: 'so_baoshi',
  // 拍卖行 so_paimai=20
  161: 'so_paimai', 162: 'so_paimai', 163: 'so_paimai', 164: 'so_paimai', 166: 'so_paimai', 169: 'so_paimai', 170: 'so_paimai', 171: 'so_paimai',
  // 公会 so_family=14（建会修正 createLv=1 错位；申请一并以 14 为准）
  231: 'so_family', 232: 'so_family',
  // 副本进入 so_fuben=10（集合石入口级；每副本 checkLv 在建房/匹配入口另校；702/710 改挂团本域见下，普通副本走 302/309/310/782/797）
  302: 'so_fuben', 309: 'so_fuben', 310: 'so_fuben', 782: 'so_fuben', 797: 'so_fuben',
  // batch37：大秘境 so_damijing=60（781/803 信息 + 790/792/798 房态Boss + 801/802 成就 + 804/805 排行 + 795 倒计时；317/793 为通用房链不挂，226 商店子类型在 router 内分流）
  781: 'so_damijing', 803: 'so_damijing', 790: 'so_damijing', 792: 'so_damijing', 798: 'so_damijing', 801: 'so_damijing', 802: 'so_damijing', 804: 'so_damijing', 805: 'so_damijing', 795: 'so_damijing',
  // batch37：竞技场 so_arena(type2，40级+开服3天) 本服族（跨服 961-975+971 冻结不挂；645 伙伴方案走通关后不挂）
  631: 'so_arena', 632: 'so_arena', 633: 'so_arena', 634: 'so_arena', 635: 'so_arena', 636: 'so_arena', 637: 'so_arena', 638: 'so_arena', 639: 'so_arena', 640: 'so_arena', 641: 'so_arena', 642: 'so_arena', 643: 'so_arena', 644: 'so_arena',
  // batch37：神器 so_artifact=45（2071-2089 全族）
  2071: 'so_artifact', 2072: 'so_artifact', 2073: 'so_artifact', 2074: 'so_artifact', 2075: 'so_artifact', 2077: 'so_artifact', 2078: 'so_artifact', 2079: 'so_artifact', 2080: 'so_artifact', 2081: 'so_artifact', 2085: 'so_artifact', 2086: 'so_artifact', 2087: 'so_artifact', 2088: 'so_artifact', 2089: 'so_artifact',
  // batch37：合成 so_hecheng=50
  1054: 'so_hecheng',
  // batch37：圣铸 so_shengzhu=50（openPars 权威，1261-1272 战录/圣铸族；desc 60 矛盾见 FU-007）
  1261: 'so_shengzhu', 1262: 'so_shengzhu', 1263: 'so_shengzhu', 1264: 'so_shengzhu', 1265: 'so_shengzhu', 1267: 'so_shengzhu', 1268: 'so_shengzhu', 1269: 'so_shengzhu', 1271: 'so_shengzhu', 1272: 'so_shengzhu',
  // batch37：坐骑 so_mountsystem=30（681 升级另有 trainingLevel 行级保留）
  681: 'so_mountsystem', 682: 'so_mountsystem', 683: 'so_mountsystem', 684: 'so_mountsystem', 685: 'so_mountsystem', 686: 'so_mountsystem', 687: 'so_mountsystem', 688: 'so_mountsystem',
  // batch37：天赋 so_tianfu=9（190/191/192 硬拒绝由 router so 级 + 190 页签级双拦；182 行级 roleLv 保留不挂）
  190: 'so_tianfu', 191: 'so_tianfu', 192: 'so_tianfu',
  // batch37：团本 so_teamfuben=40（702 建房/710 匹配入口 + 1201-1216 团本活动；房间内链不挂，跨服冻结只加门禁不解冻）
  702: 'so_teamfuben', 710: 'so_teamfuben',
  1201: 'so_teamfuben', 1202: 'so_teamfuben', 1203: 'so_teamfuben', 1205: 'so_teamfuben', 1206: 'so_teamfuben', 1207: 'so_teamfuben', 1208: 'so_teamfuben', 1209: 'so_teamfuben', 1210: 'so_teamfuben', 1211: 'so_teamfuben', 1212: 'so_teamfuben', 1213: 'so_teamfuben', 1215: 'so_teamfuben', 1216: 'so_teamfuben',
  481: 'so_dashiguan', 482: 'so_dashiguan', 483: 'so_dashiguan',
  471: 'so_dianjin', 472: 'so_dianjin',
  59: 'so_fenjie', 60: 'so_fenjie', 66: 'so_fenjie',
  1941: 'so_qiriqiandao', 1942: 'so_qiriqiandao',
  224: 'so_shengwang',
  571: 'so_bonfire',
  403: 'so_tuoguan', 404: 'so_tuoguan', 409: 'so_tuoguan', 410: 'so_tuoguan',
  1071: 'so_xunlianying', 1072: 'so_xunlianying', 1073: 'so_xunlianying', 1074: 'so_xunlianying', 1075: 'so_xunlianying',
  // batch39：51/52/58 是装备面板协议（脱装/穿装/切页，官服 lv4 即正常收 C2S_52 logcat seq837→860），不是铁匠铺功能；
  // 只保留锻造/强化族 54/61-64/67-69 走 so_blacksmith=10。
  54: 'so_blacksmith', 61: 'so_blacksmith', 62: 'so_blacksmith', 63: 'so_blacksmith', 64: 'so_blacksmith', 67: 'so_blacksmith', 68: 'so_blacksmith', 69: 'so_blacksmith',
  493: 'so_libao', 500: 'so_libao',
  422: 'so_meirirenwu', 424: 'so_meirirenwu', 425: 'so_meirirenwu',
  451: 'so_qiandao', 452: 'so_qiandao', 453: 'so_qiandao', 455: 'so_qiandao',
  1369: 'so_datingsanduan', 1367: 'so_dawanka', 1361: 'so_zhuanzhongzu',
  931: 'so_zhiyezhanling', 932: 'so_zhiyezhanling',
  1061: 'so_daoshi', 1063: 'so_daoshi',
  501: 'so_huozhan', 502: 'so_huozhan', 503: 'so_huozhan',
  1601: 'so_shikongshalou', 1603: 'so_shikongshalou', 1604: 'so_shikongshalou', 1605: 'so_shikongshalou', 1606: 'so_shikongshalou',
  651: 'so_lunzhihuodong', 652: 'so_lunzhihuodong',
  426: 'so_zhanling', 427: 'so_zhanling',
  941: 'so_huanjing', 943: 'so_huanjing', 944: 'so_huanjing', 945: 'so_huanjing', 949: 'so_huanjing', 950: 'so_huanjing', 951: 'so_huanjing',
  1001: 'so_guyongbing', 1002: 'so_guyongbing', 1003: 'so_guyongbing', 1004: 'so_guyongbing', 1005: 'so_guyongbing', 1006: 'so_guyongbing', 1007: 'so_guyongbing', 1009: 'so_guyongbing', 1010: 'so_guyongbing',
  566: 'so_yxshenghen', 567: 'so_yxshenghen',
  1772: 'so_zhushou',
  2091: 'so_huijinzhanchang', 2099: 'so_huijinzhanchang', 2100: 'so_huijinzhanchang', 2101: 'so_huijinzhanchang', 2102: 'so_huijinzhanchang', 2105: 'so_huijinzhanchang',
  1901: 'so_kaorou', 1902: 'so_kaorou', 1903: 'so_kaorou', 1905: 'so_kaorou', 1906: 'so_kaorou', 1907: 'so_kaorou', 1909: 'so_kaorou', 1910: 'so_kaorou', 1911: 'so_kaorou', 1912: 'so_kaorou', 1913: 'so_kaorou', 1914: 'so_kaorou', 1915: 'so_kaorou', 1916: 'so_kaorou', 1917: 'so_kaorou', 1918: 'so_kaorou', 1920: 'so_kaorou', 1921: 'so_kaorou', 1922: 'so_kaorou', 1923: 'so_kaorou', 1924: 'so_kaorou',
  1831: 'so_worldboss', 1832: 'so_worldboss', 1834: 'so_worldboss', 1835: 'so_worldboss', 1836: 'so_worldboss', 1837: 'so_worldboss', 1838: 'so_worldboss', 1839: 'so_worldboss', 1840: 'so_worldboss', 1841: 'so_worldboss', 1842: 'so_worldboss', 1843: 'so_worldboss',
  1561: 'so_ztchuancheng', 1562: 'so_ztchuancheng', 1563: 'so_ztchuancheng', 1564: 'so_ztchuancheng', 1567: 'so_ztchuancheng', 1568: 'so_ztchuancheng', 1569: 'so_ztchuancheng', 1570: 'so_ztchuancheng', 2191: 'so_ztchuancheng', 2192: 'so_ztchuancheng', 2193: 'so_ztchuancheng',
  1076: 'so_muzhuang', 1077: 'so_muzhuang', 1078: 'so_muzhuang', 1080: 'so_muzhuang',
  1293: 'so_magicbox', 1294: 'so_magicbox', 1295: 'so_magicbox', 1296: 'so_magicbox', 1297: 'so_magicbox', 1298: 'so_magicbox', 1299: 'so_magicbox', 1301: 'so_magicbox', 1302: 'so_magicbox', 1304: 'so_magicbox',
  1141: 'so_moxizhanchang', 1143: 'so_moxizhanchang', 1145: 'so_moxizhanchang', 1146: 'so_moxizhanchang', 1147: 'so_moxizhanchang', 1148: 'so_moxizhanchang', 1151: 'so_moxizhanchang', 1152: 'so_moxizhanchang', 1153: 'so_moxizhanchang', 1154: 'so_moxizhanchang', 1155: 'so_moxizhanchang', 1156: 'so_moxizhanchang', 1161: 'so_moxizhanchang', 1191: 'so_moxizhanchang', 1192: 'so_moxizhanchang', 1193: 'so_moxizhanchang',
  1591: 'so_xingtu', 1592: 'so_xingtu', 1593: 'so_xingtu', 1594: 'so_xingtu',
  1651: 'so_tbclunzhihuodong', 1652: 'so_tbclunzhihuodong', 1653: 'so_tbclunzhihuodong', 1654: 'so_tbclunzhihuodong', 1655: 'so_tbclunzhihuodong', 1656: 'so_tbclunzhihuodong', 1657: 'so_tbclunzhihuodong', 1658: 'so_tbclunzhihuodong', 1659: 'so_tbclunzhihuodong',
  1782: 'so_anyingzhizhan', 1784: 'so_anyingzhizhan', 1787: 'so_anyingzhizhan', 1793: 'so_anyingzhizhan', 1794: 'so_anyingzhizhan',
};

/** batch38: 761 dual gate - level via so_chuanjiabaogift here, window via SYSOPEN_ACT_GATES so_spring in router. */
export function sysOpenGateFor(msgId: number): string | undefined {
  if (msgId === 761) return 'so_chuanjiabaogift';
  return SYSOPEN_GATES[msgId];
}

/** FubenConfig 每副本等级线：conditionMagicList=checkLv 时取 conditionMagicPars[0]。 */
export function fubenCheckLvOf(mapId: string): number {
  const row = configRows('FubenConfig').find((r) => String(r.id) === String(mapId));
  if (!row) return 0;
  if (String(row.conditionMagicList).trim() !== 'checkLv') return 0;
  return Number(String(row.conditionMagicPars ?? '').split(';')[0]) || 0;
}

/** 副本进入双拦：so_fuben 入口级 + 本副本 checkLv（纯判定，供建房/匹配入口在 sink 前调用）。 */
export function checkFubenEnter(p: any, mapId: string, openServerTime?: number): boolean {
  if (!checkSysOpen(p, 'so_fuben', openServerTime)) return false;
  const need = fubenCheckLvOf(mapId);
  return Number(p?.lv) >= need;
}

/** 门禁拒绝文案（SystemOpenData.desc 同口径由调用方按域取；分发层统一回负码空体，不扣费不写档）。 */
export function sysOpenDescOf(soId: string): string {
  const row = configRows('SystemOpenData').find((r) => String(r.id) === soId);
  return String(row?.desc ?? '');
}
