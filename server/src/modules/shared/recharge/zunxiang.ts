// 尊享特权（ZunXiangView / HuoDongDlg 第 1 tab）服务端账本：激活 + 每日领取。
//
// 客户端证据（逐字）：
//   client-hot/ZunXiangView.ts addEvent(S2C_498 → getPanelReward)；buyBtn 点击
//     statu==-1||statu==1 ? sendRechargeById(cfg.rechargeId) : statu==0 && sendMsg(C2S_498,{it:Number(cfg.id)})
//     ⇒ statu(-1)=未激活(显示价格) / 0=已激活且今日可领(显示领取) / 1=今日已领。
//   getPanelReward 用 cfg.dayGold→tempId 10003、cfg.copyMapVouchers→I0020001、
//     cfg.copyLuckyCoin→I0020006 组面板 ⇒ 服务端必须真发这三样，否则「面板弹了但数值不动」。
//   配置 server/data/config/zunXiangData.txt：id/name/buff/rechargeId/gold/dayGold/copyMapVouchers/copyLuckyCoin；
//   RechargeData 同档 magic='zunXiangBuy'、magicPars=档位 id（4001→1 / 4002→2 / 4003→3 / 4115→4），
//   故激活只认充值表 magic，不自拟触发条件。
//
// 存档：p.zunxiang = { [id]: { since: 激活ms, last: 'YYYY-MM-DD' 最后领取日 } }（新增字段，老档缺省=未激活）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface ZxRow {
  id: number;
  name: string;
  buff: string;
  rechargeId: number;
  /** 激活时一次性发放（10003 钻石；10004 才是绑钻） */
  gold: number;
  /** 每日可领（10003 钻石） */
  dayGold: number;
  /** 每日可领（副本券 I0020001） */
  copyMapVouchers: number;
  /** 每日可领（团本幸运币 I0020006） */
  copyLuckyCoin: number;
}

let _rows: ZxRow[] | null = null;

/** 读 zunXiangData 全表（首行表头、次行类型、数据从第 3 行起）。 */
export function zxRows(): ZxRow[] {
  if (_rows) return _rows;
  let txt = '';
  try { txt = readFileSync(new URL('zunXiangData.txt', CONFIG_DIR).pathname, 'utf8').replace(/\r\n/g, '\n'); } catch { txt = ''; }
  const lines = txt.split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const col = (n: string) => head.findIndex((h) => h.toLowerCase() === n.toLowerCase());
  const iId = col('id'); const iName = col('name'); const iBuff = col('buff'); const iRc = col('rechargeId');
  const iGold = col('gold'); const iDay = col('dayGold'); const iVou = col('copyMapVouchers'); const iCoin = col('copyLuckyCoin');
  const num = (c: string[] | undefined, i: number) => (i >= 0 ? Math.max(0, Math.trunc(Number((c ?? [])[i] ?? 0) || 0)) : 0);
  const rows: ZxRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    const c = line.split(SEP);
    const id = Math.trunc(Number((c[iId] ?? '').trim()));
    if (!Number.isFinite(id) || id <= 0) continue;
    rows.push({
      id,
      name: String(c[iName] ?? '').trim(),
      buff: String(c[iBuff] ?? '').trim(),
      rechargeId: num(c, iRc),
      gold: num(c, iGold),
      dayGold: num(c, iDay),
      copyMapVouchers: num(c, iVou),
      copyLuckyCoin: num(c, iCoin),
    });
  }
  _rows = rows.sort((a, b) => a.id - b.id);
  return _rows;
}

export function zxRowOf(idRaw: unknown): ZxRow | null {
  const id = Math.trunc(Number(idRaw));
  if (!Number.isFinite(id)) return null;
  return zxRows().find((r) => r.id === id) ?? null;
}

export function zxIds(): number[] {
  const ids = zxRows().map((r) => r.id);
  return ids.length ? ids : [1];
}

/**
 * ZunxiangInfo（494/811）载荷：**只下发已拥有的档**（官服 811 对未购买号是 14 字节空包、list=[]）。
 * 未购档不下发 = 客户端 statu 保持 -1（显示价格），红点不亮；
 * 反过来发 intValue2:-1 会进 VipManager 的 map（updateVipStatus 不看状态），免费传送/团队副本页/秘境币
 * 等特权仍会被白送（zx 调查 §9 第 2 条）。
 */
export function zxOwnedPayload(p: PlayerRecord | null, now: number = Date.now()): { list: Array<{ intValue: number; intValue2: number }> } {
  const owned = zxStore(p);
  const list: Array<{ intValue: number; intValue2: number }> = [];
  for (const id of zxIds()) {
    if (!owned[String(id)]) continue;
    list.push({ intValue: id, intValue2: zxStateOf(p, id, now) });
  }
  return { list };
}

export function zxDayKey(now: number = Date.now()): string {
  const d = new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

/** 领取周期键：id=4（神秘殿堂）客户端按钮文案是「领取每周奖励」⇒ 按 ISO 周；其余档每日。 */
export function zxPeriodKey(id: number, now: number = Date.now()): string {
  if (Math.trunc(Number(id)) !== 4) return zxDayKey(now);
  const t = new Date(now);
  // ISO 周：以周四所在年 + 周序号为准（跨年安全）
  const u = new Date(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()));
  const day = u.getUTCDay() || 7;
  u.setUTCDate(u.getUTCDate() + 4 - day);
  const year = u.getUTCFullYear();
  const week = Math.ceil(((u.getTime() - Date.UTC(year, 0, 1)) / 86400000 + 1) / 7);
  return year + '-W' + String(week).padStart(2, '0');
}

type ZxStore = Record<string, { since?: number; last?: string }>;

function zxStore(p: PlayerRecord | null): ZxStore {
  const raw = (p as unknown as { zunxiang?: unknown } | null)?.zunxiang;
  return raw && typeof raw === 'object' ? (raw as ZxStore) : {};
}

/** 客户端 statu：-1 未激活 / 0 已激活今日可领 / 1 已激活今日已领。 */
export function zxStateOf(p: PlayerRecord | null, idRaw: unknown, now: number = Date.now()): number {
  const row = zxRowOf(idRaw);
  if (!row) return -1;
  const st = zxStore(p)[String(row.id)];
  if (!st) return -1;
  return st.last === zxPeriodKey(row.id, now) ? 1 : 0;
}

/** 激活（充值表 magic=zunXiangBuy 结算成功后调用）。返回本次是否首次激活与该给的绑钻。 */
export function zxActivate(p: PlayerRecord, idRaw: unknown, now: number = Date.now()): { activated: boolean; first: boolean; gold: number; row: ZxRow | null } {
  const row = zxRowOf(idRaw);
  if (!row || !p) return { activated: false, first: false, gold: 0, row: null };
  const all: ZxStore = { ...zxStore(p) };
  const prev = all[String(row.id)];
  const first = !prev;
  all[String(row.id)] = { since: prev?.since ?? now, last: prev?.last };
  (p as unknown as { zunxiang?: unknown }).zunxiang = all;
  return { activated: true, first, gold: first ? row.gold : 0, row };
}

export interface ZxClaim {
  ok: boolean;
  reason?: 'no-player' | 'unknown-id' | 'not-active' | 'claimed';
  items: [string, number][];
  row: ZxRow | null;
}

/** 每日领取：同一档一天一次；返回应发物品（10003/I0020001/I0020006）。 */
export function zxClaimDaily(p: PlayerRecord | null, idRaw: unknown, now: number = Date.now()): ZxClaim {
  const row = zxRowOf(idRaw);
  if (!p) return { ok: false, reason: 'no-player', items: [], row };
  if (!row) return { ok: false, reason: 'unknown-id', items: [], row };
  const all: ZxStore = { ...zxStore(p) };
  const st = all[String(row.id)];
  if (!st) return { ok: false, reason: 'not-active', items: [], row };
  const day = zxPeriodKey(row.id, now);
  if (st.last === day) return { ok: false, reason: 'claimed', items: [], row };
  const items: [string, number][] = [];
  if (row.dayGold > 0) items.push(['10003', row.dayGold]);
  if (row.copyMapVouchers > 0) items.push(['I0020001', row.copyMapVouchers]);
  if (row.copyLuckyCoin > 0) items.push(['I0020006', row.copyLuckyCoin]);
  all[String(row.id)] = { since: st.since, last: day };
  (p as unknown as { zunxiang?: unknown }).zunxiang = all;
  return { ok: true, items, row };
}
