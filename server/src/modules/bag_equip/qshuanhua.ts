/**
 * 第 143 轮：全身幻化 WholeHuanHua 族 697 / 698 / 700 + 699 实化
 *
 * 客户端契约（逐条读过 client-hot）：
 *   697  IdMsg{str: huanHuaId} -> WholeHuanHuaResp   UnlockQSHuanDlg.onClick btnUnlock
 *        （先判 SpecialHuanhuaData.itemId 非空，否则 showText(SCRIPTFANYI001826) 不上报；
 *         上报即关闭弹窗，且客户端**没有 netFun[697]** —— 列表刷新只能靠服务端补推 S2C_699）
 *   698  IdMsg{str: id}        -> WholeHuanHuaResp   QuanShenHuanhua.onBtnHuanhuaClick（使用）
 *        HuanhuaManager._init 里 EventProxy.addEvent(S2C_698, (code, resp) => code===0 && initQSHuanhuaInfos(resp))
 *   699  bodyless              -> WholeHuanHuaResp   HuanhuaManager 在 ITEM_CHANGE 命中 qs 锁道具时发
 *        NetClient.netFun[699] => initQSHuanhuaInfos(resp)
 *   700  IdMsg{str: id}        -> WholeHuanHuaResp   QuanShenHuanhua.onBtnCancelClick（取消使用）
 *        EventProxy.addEvent(S2C_700, ... initQSHuanhuaInfos)
 *
 * 状态机（client-hot/HuanhuaManager.ts:1084 HuanHuaStatus）：
 *   Locked=0 未解锁且材料不足 / UnLocked=1 已解锁未使用 / CanUnlock=2 未解锁但材料够
 *   NoUse=3（客户端仅用于装备幻化的"不可用"）/ Using=4 正在使用
 *   面板按钮：btnHuanhua 仅 state==1 显示、btnCancel 仅 state==4、btnUnlock 见 0 或 2、
 *   "ban" 遮罩仅 state==0、红点仅 state==2 —— 所以四态必须给准，不能像第 110 轮那样一律 Locked。
 *
 * 数据（server/data/config/SpecialHuanhuaData.txt，13 列 14 行，place 全 99 = WholeBodyIdx）：
 *   huanHuaId / modelId / vocation(ints,) / place(ints,) / tempIds / itemId / unlockCost(int)
 *   / getWayDesc / showEquipId / suitName / canShow2(int) / isRaceSkin(int) / race(int)
 *   解锁消耗 = 1 件 itemId 道具 + unlockCost 点幻化币（COST_MONEY_TYPE.HUAN = net_huanCoin = 10023）
 *   使用消耗 = max(0, 等级 - 25) * huanHuaCostBase，base 取 HuanhuaCostData 的 99 行（=200，
 *   与客户端 QuanShenHuanhua.updateHuanCost 读 HuanhuaCostData[WholeBodyIdx] 完全同源）
 *
 * 诚实边界：本模块只维护 `p.qsHuanHua` 的解锁表与穿戴 id，不发外观特效包体；
 * 别人看我时的 qsHuanHuaId 由 playerview.ts 的 playerMsgOf 带出（PlayerMsg.qsHuanHuaId = 37）。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { hhCostBase } from './huanhua.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：首行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const parts = line.split(SEP);
      const o: Row = {};
      for (let i = 0; i < head.length; i++) o[head[i]] = parts[i] ?? '';
      return o;
    });
  } catch {
    rows = [];
  }
  cache.set(name, rows);
  return rows;
}

const num = (s: string | undefined): number => {
  const v = Number(String(s ?? '').trim());
  return Number.isFinite(v) ? v : 0;
};
const numList = (s: string | undefined): number[] =>
  String(s ?? '')
    .split(/[,;|]/)
    .map((x) => Number(x.trim()))
    .filter((x) => Number.isFinite(x));
const strList = (s: string | undefined): string[] =>
  String(s ?? '')
    .split(/[,;|]/)
    .map((x) => x.trim())
    .filter((x) => x !== '');

export interface QsRow {
  id: string;
  modelId: string;
  vocation: number[];
  place: number[];
  tempIds: string[];
  itemId: string;
  unlockCost: number;
  getWayDesc: string;
  suitName: string;
  showEquipId: string;
  isRaceSkin: number;
  race: number;
}

/** HuanHuaStatus（client-hot/HuanhuaManager.ts） */
export const QS_LOCKED = 0;
export const QS_UNLOCKED = 1;
export const QS_CAN_UNLOCK = 2;
export const QS_USING = 4;
/** WholeBodyIdx：全身幻化在 SpecialHuanhuaData.place 里的固定标记 */
export const QS_WHOLE_BODY_PLACE = 99;

const ROWS: QsRow[] = (() => {
  const t = readTable('SpecialHuanhuaData');
  const out: QsRow[] = [];
  for (const r of t) {
    const id = String(r['huanHuaId'] ?? '').trim();
    if (!id) continue;
    out.push({
      id,
      modelId: String(r['modelId'] ?? '').trim(),
      vocation: numList(r['vocation']),
      place: numList(r['place']),
      tempIds: strList(r['tempIds']),
      itemId: String(r['itemId'] ?? '').trim(),
      unlockCost: num(r['unlockCost']),
      getWayDesc: String(r['getWayDesc'] ?? '').trim(),
      suitName: String(r['suitName'] ?? '').trim(),
      showEquipId: String(r['showEquipId'] ?? '').trim(),
      isRaceSkin: num(r['isRaceSkin']),
      race: num(r['race']),
    });
  }
  return out;
})();

export function qsRows(): QsRow[] {
  return ROWS;
}
export function qsRowById(id: string): QsRow | undefined {
  return ROWS.find((r) => r.id === id);
}

export interface QsState {
  unlocked: Record<string, number>;
  using: string;
}

/** 懒初始化（老存档没有这个字段，首次访问补上） */
export function qsStateOf(p: PlayerRecord): QsState {
  p.qsHuanHua ??= {};
  p.qsHuanHua.unlocked ??= {};
  p.qsHuanHua.using ??= '';
  return p.qsHuanHua as QsState;
}

function bagCount(p: PlayerRecord, tempId: string): number {
  if (!tempId) return 0;
  let n = 0;
  for (const it of p.items ?? []) if (it.tempId === tempId) n += it.count ?? 0;
  return n;
}

/** 消耗 n 件 tempId；库存不足返回 false（不做半扣） */
function consume(p: PlayerRecord, tempId: string, n: number): boolean {
  if (n <= 0) return true;
  if (bagCount(p, tempId) < n) return false;
  let left = n;
  for (const it of p.items ?? []) {
    if (left <= 0) break;
    if (it.tempId !== tempId) continue;
    const take = Math.min(it.count ?? 0, left);
    it.count -= take;
    left -= take;
  }
  p.items = (p.items ?? []).filter((i) => (i.count ?? 0) > 0);
  return true;
}

/** 解锁材料是否够：itemId（道具型）或 tempIds（装备型，任一）至少 1 件 */
export function qsOwns(p: PlayerRecord, row: QsRow): boolean {
  if (row.itemId && bagCount(p, row.itemId) > 0) return true;
  return row.tempIds.some((t) => bagCount(p, t) > 0);
}

/** 使用消耗：max(0, lv-25) * huanHuaCostBase(99)，与客户端 updateHuanCost 同源 */
export function qsUseCost(level: number): number {
  return Math.max(0, (level ?? 1) - 25) * hhCostBase(QS_WHOLE_BODY_PLACE);
}

/** 面板状态：Using(4) > UnLocked(1) > CanUnlock(2) > Locked(0) */
export function qsState(p: PlayerRecord, row: QsRow): number {
  const st = qsStateOf(p);
  if (st.using === row.id) return QS_USING;
  if (st.unlocked[row.id]) return QS_UNLOCKED;
  const coinOk = (p.huanCoin ?? 0) >= row.unlockCost;
  return qsOwns(p, row) && coinOk ? QS_CAN_UNLOCK : QS_LOCKED;
}

export function qsUnlockedCount(p: PlayerRecord): number {
  return Object.keys(qsStateOf(p).unlocked).length;
}

/** S2C_697 / 698 / 699 / 700 的统一载荷 WholeHuanHuaResp{huanHua:[{id,state}]}（全表 14 行全给，锁定也显示） */
export function qsPayload(p: PlayerRecord | undefined) {
  // 空表兜底：repeated 空会被 protobufjs 省略成 undefined，客户端 qsHuanhuaInfos 变空面板
  if (!ROWS.length) return { huanHua: [{ id: '1000100', state: QS_LOCKED }] };
  if (!p) return { huanHua: ROWS.map((r) => ({ id: r.id, state: QS_LOCKED })) };
  return { huanHua: ROWS.map((r) => ({ id: r.id, state: qsState(p, r) })) };
}

/** 职业 / 种族门槛（客户端 onBtnHuanhuaClick 的 i 与 isRaceSkin 判定） */
export function qsCanWear(p: PlayerRecord, row: QsRow): boolean {
  const vocOk = row.vocation.length === 0 || row.vocation.includes(0) || row.vocation.includes(p.vocation);
  if (!vocOk) return false;
  if (row.isRaceSkin === 1 && row.race !== p.race) return false;
  return true;
}

export interface QsResult {
  ok: boolean;
  reason?: 'no-cfg' | 'no-item' | 'no-coin' | 'locked' | 'vocation' | 'race';
  cost?: number;
  consumed?: { tempId: string; count: number };
  id?: string;
  changed?: boolean;
}

/** 697 解锁：既已解锁则幂等成功（不重复扣费） */
export function qsUnlock(p: PlayerRecord, idRaw: string): QsResult {
  const row = qsRowById(String(idRaw ?? '').trim());
  if (!row) return { ok: false, reason: 'no-cfg' };
  const st = qsStateOf(p);
  if (st.unlocked[row.id]) return { ok: true, id: row.id, cost: 0, changed: false };
  const cost = row.unlockCost;
  const tempId = row.itemId && bagCount(p, row.itemId) > 0 ? row.itemId : row.tempIds.find((t) => bagCount(p, t) > 0) ?? '';
  if (!tempId) return { ok: false, reason: 'no-item', cost };
  if ((p.huanCoin ?? 0) < cost) return { ok: false, reason: 'no-coin', cost };
  if (!consume(p, tempId, 1)) return { ok: false, reason: 'no-item', cost };
  p.huanCoin = (p.huanCoin ?? 0) - cost;
  st.unlocked[row.id] = 1;
  return { ok: true, id: row.id, cost, consumed: { tempId, count: 1 }, changed: true };
}

/** 698 使用：已解锁 + 职业/种族匹配；重复使用同一 id 幂等（不再扣费） */
export function qsUse(p: PlayerRecord, idRaw: string): QsResult {
  const row = qsRowById(String(idRaw ?? '').trim());
  if (!row) return { ok: false, reason: 'no-cfg' };
  const st = qsStateOf(p);
  if (st.using === row.id) return { ok: true, id: row.id, cost: 0, changed: false };
  if (!st.unlocked[row.id]) return { ok: false, reason: 'locked' };
  if (!row.vocation.includes(0) && row.vocation.length > 0 && !row.vocation.includes(p.vocation)) {
    return { ok: false, reason: 'vocation' };
  }
  if (row.isRaceSkin === 1 && row.race !== p.race) return { ok: false, reason: 'race' };
  const cost = qsUseCost(p.lv ?? 1);
  if ((p.huanCoin ?? 0) < cost) return { ok: false, reason: 'no-coin', cost };
  p.huanCoin = (p.huanCoin ?? 0) - cost;
  st.using = row.id;
  return { ok: true, id: row.id, cost, changed: true };
}

/** 700 取消使用：没在使用该 id 时幂等成功 */
export function qsCancel(p: PlayerRecord, idRaw: string): QsResult {
  const id = String(idRaw ?? '').trim();
  const st = qsStateOf(p);
  if (!id || st.using !== id) return { ok: true, id: st.using, cost: 0, changed: false };
  st.using = '';
  return { ok: true, id, cost: 0, changed: true };
}

/** 登录/查看其他玩家用：当前穿戴的全身幻化 id */
export function qsUsingOf(p: PlayerRecord): string {
  return qsStateOf(p).using ?? '';
}
