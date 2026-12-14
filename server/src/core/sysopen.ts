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
};

/** 查某协议号的门禁 so_id（无映射返回 undefined）。 */
export function sysOpenGateFor(msgId: number): string | undefined { return SYSOPEN_GATES[msgId]; }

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
