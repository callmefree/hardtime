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

// ---- handler -> so_ 映射注册表（batch36 首批域；后续按域续补） ----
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
  // 副本进入 so_fuben=10（集合石入口级；每副本 checkLv 在建房/匹配入口另校）
  302: 'so_fuben', 309: 'so_fuben', 310: 'so_fuben', 702: 'so_fuben', 710: 'so_fuben', 782: 'so_fuben', 797: 'so_fuben',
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
