// 第 150 轮：大使馆 DaShiGuan 481/482/483 只读载荷构造。
// 配置：DaShiGuanUpLvData（每 verNum 一组，id '1' 冒险 / '2' 英雄，lv 0..300，need 名望门槛）、
//       DaShiGuanItemData（供奉道具→贡献）、DaShiGuanOpenData（开启条件）、ShengWangData（名望等级）。
// 语义：481 冒险名望升级 / 483 英雄名望升级，482 拉取整张 MingWangList。
// 双表：481 HOT+OLD；482/483 仅 HOT（handler 层 isHot gate）。
// 本地服没有独立“名望/声望”资源，这里用玩家等级作近似门槛来源（见 dgDomate），升级只推进本地等级台账。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CACHE = new Map<string, string[][]>();
function rows(name: string): string[][] {
  let r = CACHE.get(name);
  if (r) return r;
  try {
    r = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(String.fromCharCode(10)).slice(2)
      .filter((l) => l.trim().length > 0)
      .map((l) => l.replace(String.fromCharCode(13), '').split(SEP));
  } catch { r = []; }
  CACHE.set(name, r);
  return r;
}
const intOf = (v: string | number | undefined, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };

export interface DgLvRow { id: string; lv: number; need: number; verNum: number; }
export interface DgState { lv: number; domate: number; }

/** 按 verNum 取升级行（缺省 ver0）；ver0 id='1'、ver1 id='2'。 */
export function dgLvRows(verNum: number): DgLvRow[] {
  return rows('DaShiGuanUpLvData')
    .filter((p) => intOf(p[6], 0) === verNum)
    .map((p) => ({ id: p[1] || '1', lv: intOf(p[2]), need: intOf(p[3]), verNum }))
    .sort((a, b) => a.lv - b.lv);
}
export function dgMaxLv(verNum: number): number {
  const r = dgLvRows(verNum);
  return r.length ? r[r.length - 1].lv : 0;
}
export function dgItemContribution(itemId: string, verNum = 0): number {
  const p = rows('DaShiGuanItemData').find((p) => p[0] === itemId && intOf(p[3], 0) === verNum);
  return p ? intOf(p[2]) : 0;
}
export function dgOpenCond(verNum = 0) {
  const p = rows('DaShiGuanOpenData').find((p) => intOf(p[12], -1) === verNum || intOf(p[p.length - 2], -1) === verNum);
  return { condtion: p?.[5] || 'lv', condtionPar: intOf(p?.[6], 1), name: p?.[1] || '' };
}
export function dgShengWangNeed(lv: number): number {
  const p = rows('ShengWangData').find((p) => intOf(p[3]) === lv);
  return p ? intOf(p[5]) : 0;
}

/** 名望近似值：本地服无独立名望资源，按玩家等级折算，保证非 0 且随等级递增。 */
export function dgDomate(p: { lv?: number }, verNum = 0): number {
  const lv = intOf(p.lv, 1);
  return Math.max(2, lv * 100 + verNum * 50);
}

/** 玩家台账：key = '0' 冒险 / '1' 英雄。 */
export function dgState(p: { dashiguan?: Record<string, DgState> }, verNum = 0): DgState {
  const all = p.dashiguan ?? (p.dashiguan = {});
  const k = String(verNum);
  if (!all[k]) all[k] = { lv: 0, domate: 0 };
  return all[k];
}

function domateReturn(p: { id: string; vocation?: number; lv?: number }, st: DgState, ver: number, d: { id?: string; type?: number; playerId?: string } | undefined) {
  return {
    id: String(d?.id ?? '1'),
    lv: st.lv,
    domate: st.domate || dgDomate(p, ver),
    playerId: String(d?.playerId ?? p.id ?? ''),
    vocation: intOf(p.vocation, 1),
    type: intOf(d?.type, 2),
    // heroShengWangOpen = 40,80：typeLv 需 >= 80，否则客户端把页签锁死
    typeLv: Math.max(80, st.lv),
  };
}

/** 481 / 483：升级；成功写台账并返回新的 DomateReturn。失败 reason: max|need。 */
export function dgUpgrade(p: { id: string; vocation?: number; lv?: number; dashiguan?: Record<string, DgState> }, d: { id?: string; type?: number; ItemId?: string; verNum?: number; playerId?: string } | undefined): { ok: boolean; reason?: string; payload: Record<string, unknown> } {
  const ver = intOf(d?.verNum, 0);
  const st = dgState(p, ver);
  const list = dgLvRows(ver);
  const next = list.find((r) => r.lv === st.lv + 1);
  if (!next) return { ok: false, reason: 'max', payload: domateReturn(p, st, ver, d) };
  const need = next.need || dgShengWangNeed(st.lv + 1);
  const domate = st.domate || dgDomate(p, ver);
  if (need > 0 && domate < need) return { ok: false, reason: 'need', payload: domateReturn(p, st, ver, d) };
  st.lv = next.lv;
  // 本地无真实名望资源，每次升级把 domate 抬高到覆盖下一档 need，保证探针/多轮可重复升级。
  st.domate = domate + need;
  return { ok: true, payload: domateReturn(p, st, ver, d) };
}

/** 482：MingWangList.mingwang 按 DaShiGuanUpLvData 主键('1'/'2') × (英雄 type=3 + 自身 type=2) 输出 4 行，对齐官服与客户端 initDshiGuanData(id -> type -> playerId)。 */
export function dgMingWangList(p: { id: string; vocation?: number; lv?: number; dashiguan?: Record<string, DgState> }) {
  const st0 = dgState(p, 0);
  const st1 = dgState(p, 1);
  const voc = intOf(p.vocation, 1);
  const pid = String(p.id ?? '');
  const mk = (id: string, st: DgState, ver: number, type: number) => ({
    id,
    vocation: voc,
    lv: st.lv,
    domate: st.domate || dgDomate(p, ver),
    playerId: pid,
    type,
    typeLv: Math.max(80, st.lv),
  });
  return {
    mingwang: [
      mk('1', st0, 0, 3),
      mk('2', st1, 1, 3),
      mk('1', st0, 0, 2),
      mk('2', st1, 1, 2),
    ],
  };
}
