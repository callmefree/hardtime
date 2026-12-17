/**
 * 第 188 轮：战令（活跃度战令）426 面板 / 427 领取 / 430 买活跃度
 *
 * 号位与表：
 *   426 双表 req=-        resp=ZhanLingPanel{status,time,zlHyd,list[],period}  MainManager -> ZhanLingDlg.updatePanel
 *   427 双表 req=Int2Msg{r1,r2} resp=IntStrs{id,strs}                          ZhanLingDlg.getReward(track)
 *   430 仅热更表 req=IntMsg{it=缺多少活跃度} resp=-                            ZhanLingBuyCountDlg.onViewBtnClick
 *
 * 客户端硬约束（client-hot 实测）：
 *  1. NetClient netFun[S2C_426]：Number(t.time)<=0 会直接 zhanlingOver=1 并 sysClose("so_zhanling")；
 *     ZhanLingDlg 把 t.time 直接交给 txt_timereset.startTimer(Number(t.time))（TimerComp 语义=剩余毫秒，
 *     内部用 _totalTime - 已过时间），batch61 起下发「距赛季结束的剩余毫秒」而不是绝对时间戳
 *     （旧实现下绝对时间戳 ~1.8e12 被当毫秒 ⇒ 20823 天）。
 *  2. updatePanel：periodsNum=t.period -> ConfigManager.getHuoYueDuByPeriod(period) 取 ZhanLingData 里
 *     type==period 的行按 id 升序；setTips 在 list.length != 行数 时亮 richgoto，故 list 必须覆盖整期 26 档。
 *  3. getStatus(id) 用 it1==数据行 id 命中并返回 [it2,it3]：2=已领、1=可领、0=未达成；
 *     renderRewardItem 直接把 e.rewards[0] 与全部 e.superRewards 铺成道具格，空数组会崩，故不可省。
 *  4. getReward(track) 发 {it1:-1,it2:track}：0=免费轨、1=付费轨，**只传轨不传档**，
 *     所以「领取」语义是「一次领完该轨当前所有可领档」。
 *  5. ZhanLingBuyCountDlg：buyNeedMoney = 下一档 hyd − 当前 zlHyd，价格 = buyNeedMoney ×
 *     ZhanLingCLData.buyHuoYueDu(=3)，货币 COST_MONEY_TYPE.GOLD_B = 10004（服务端即 p.gold）。
 *  6. 付费轨（status==1）由真实充值 activty_zhanling 解锁；本仓库没有充值发货链路，
 *     故 passBought 只作为存档位保留、默认 false（诚实边界见 docs）。免费轨领取与之无关，照常可用。
 *
 * 活跃度来源：与 425 每日/每周活跃度同口径，完成任务 +ZL_TASK_HYD；首次访问按 doneTasks 完成数种子化。
 */
import fs from 'node:fs';

const SEP = '\u0060';
const tableCache: Record<string, string[][]> = {};

function readTable(name: string): string[][] {
  if (tableCache[name]) return tableCache[name];
  try {
    const url = new URL('../../../data/config/' + name + '.txt', import.meta.url);
    const text = fs.readFileSync(url, 'utf8').replace(/\r\n/g, '\n');
    tableCache[name] = text.split('\n').filter((l) => l.length > 0).slice(2).map((l) => l.split(SEP));
  } catch {
    tableCache[name] = [];
  }
  return tableCache[name];
}

export type ItemPair = [string, number];

function parsePairs(raw: string): ItemPair[] {
  const out: ItemPair[] = [];
  for (const seg of String(raw ?? '').split(';')) {
    const parts = seg.split(',').map((x) => x.trim());
    if (parts.length < 2 || !parts[0]) continue;
    const n = Number(parts[1]);
    if (!Number.isFinite(n) || n <= 0) continue;
    out.push([parts[0], Math.floor(n)]);
  }
  return out;
}

/** ZhanLingData：id`type`hyd`rewards`superRewards；type 1..7 各 26 档，hyd 50..2400。 */
export interface ZlRow { id: number; type: number; hyd: number; rewards: ItemPair[]; superRewards: ItemPair[]; }

let rowCache: ZlRow[] | null = null;

export function zlRows(): ZlRow[] {
  if (rowCache) return rowCache;
  const out: ZlRow[] = [];
  for (const r of readTable('ZhanLingData')) {
    const id = Number(r[0]);
    const type = Number(r[1]);
    const hyd = Number(r[2]);
    if (!Number.isInteger(id) || !Number.isInteger(type) || !Number.isFinite(hyd)) continue;
    out.push({
      id,
      type,
      hyd,
      rewards: parsePairs(String(r[3] ?? '')),
      superRewards: parsePairs(String(r[4] ?? '')),
    });
  }
  rowCache = out;
  return out;
}

export const ZL_PERIODS = 7;

/** 某一期（type）的全部档位，按 id 升序（与 ConfigManager.getHuoYueDuByPeriod 一致）。 */
export function zlRowsOf(type: number): ZlRow[] {
  return zlRows().filter((x) => x.type === type).sort((a, b) => a.id - b.id);
}

/** 单期最大活跃度（最后一档的 hyd）；全表一致，取第一期即可。 */
export function zlMaxHyd(): number {
  const rows = zlRowsOf(1);
  return rows.length > 0 ? rows[rows.length - 1].hyd : 0;
}

/** ZhanLingCLData 是 key`value 两列表：buyHuoYueDu=3、lastDays=5。 */
export function zlConst(key: string, dflt: number): number {
  for (const r of readTable('ZhanLingCLData')) {
    if (String(r[0] ?? '').trim() === key) {
      const n = Number(r[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return dflt;
}

export const ZL_TASK_HYD = 20;
export const ZL_SEASON_MS = 30 * 86400000;

export interface ZlState {
  seasonEnd: number;
  points: number;
  claimedFree: string[];
  claimedPaid: string[];
  passBought: boolean;
}

function clampInt(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, Math.floor(n)));
}

/** 当前期号：一期容纳 span（=2400）点活跃度，第 span 点仍算本期最后一档，超出才进下一期，最多第 7 期。
 *  这样最后一档 hyd=2400 可达（客户端 renderRewardItem 会用 e.hyd 做进度条端点）。 */
export function zlPeriodOf(points: number): number {
  const span = zlMaxHyd() || 2400;
  const pts = Math.max(0, Math.floor(Number(points) || 0));
  if (pts <= 0) return 1;
  return clampInt(Math.floor((pts - 1) / span) + 1, 1, ZL_PERIODS);
}

/** 当前期内的活跃度（面板 zlHyd）。 */
export function zlHydOf(points: number): number {
  const span = zlMaxHyd() || 2400;
  const period = zlPeriodOf(points);
  return clampInt((Number(points) || 0) - (period - 1) * span, 0, span);
}

/** 取（必要时创建 / 赛季滚动重置）战令台账，并回写 player。 */
export function zlStateOf(p: any, now: number): ZlState {
  const cur = (p && p.zhanling) || {};
  const st: ZlState = {
    seasonEnd: Number(cur.seasonEnd) || 0,
    points: Number.isFinite(Number(cur.points)) ? Math.max(0, Math.floor(Number(cur.points))) : 0,
    claimedFree: Array.isArray(cur.claimedFree) ? cur.claimedFree.slice() : [],
    claimedPaid: Array.isArray(cur.claimedPaid) ? cur.claimedPaid.slice() : [],
    passBought: !!cur.passBought,
  };
  if (!st.seasonEnd) {
    // 首次访问：赛季窗口本地滚动 30 天，并按历史完成任务数种子化活跃度（与 425 活跃度同口径）。
    st.seasonEnd = now + ZL_SEASON_MS;
    st.points = Math.max(0, ((p && p.doneTasks) || []).length * ZL_TASK_HYD);
  } else if (st.seasonEnd <= now) {
    // 赛季结束：清活跃度与领取台账并顺延窗口（本地建模，官方赛季表不在仓库内）。
    st.seasonEnd = now + ZL_SEASON_MS;
    st.points = 0;
    st.claimedFree = [];
    st.claimedPaid = [];
  }
  if (p) p.zhanling = st;
  return st;
}


/** batch60：活跃度战令进阶礼包充值 id —— RechargeActiveData.activty_zhanling.giftid
 *  （客户端 ZhanLingDlg.rechargeId='activty_zhanling' → gData=RechargeData[giftid] → 点击 sendRechargeById(gData.id)）。 */
export function zlPassRechargeId(): number {
  const rows = readTable('RechargeActiveData');
  const row = rows.find((r) => String(r[0] ?? '').trim() === 'activty_zhanling');
  return row ? Math.max(0, Math.trunc(Number(String(row[1] ?? '').trim()) || 0)) : 0;
}

/** batch60：购买进阶礼包成功后一次性解锁付费轨（旧实现无充值钩子 ⇒ passBought 恒 false、进阶奖励未解锁）。
 *  已购再买返回 false（配合购买入口限购拦截，避免 128 元连买 3 次）。 */
export function zlMarkPassBought(p: any, now: number): boolean {
  if (!p) return false;
  const st = zlStateOf(p, now);
  if (st.passBought) return false;
  st.passBought = true;
  p.zhanling = st;
  return true;
}
/** 完成任务加战令活跃度（挂在 422 提交任务处，与 hyAddTask 并列）。 */
export function zlAddPoints(p: any, now: number, amount = ZL_TASK_HYD): ZlState {
  const st = zlStateOf(p, now);
  const add = Number.isFinite(amount) && amount > 0 ? Math.floor(amount) : ZL_TASK_HYD;
  st.points += add;
  if (p) p.zhanling = st;
  return st;
}

function claimKey(period: number, id: number): string {
  return period + ':' + id;
}

function stateOfTier(hyd: number, need: number, claimed: boolean): number {
  if (claimed) return 2;
  return hyd >= need ? 1 : 0;
}

/** 426 ZhanLingPanel：整期 26 档 + 当前活跃度 + 赛季剩余时间。 */
export function zlPanel(p: any, now: number) {
  const st = zlStateOf(p, now);
  const period = zlPeriodOf(st.points);
  const hyd = zlHydOf(st.points);
  const list = zlRowsOf(period).map((r) => ({
    it1: r.id,
    it2: stateOfTier(hyd, r.hyd, st.claimedFree.includes(claimKey(period, r.id))),
    it3: stateOfTier(hyd, r.hyd, st.claimedPaid.includes(claimKey(period, r.id))),
  }));
  return {
    status: st.passBought ? 1 : 0,
    time: String(Math.max(0, st.seasonEnd - now)),
    zlHyd: hyd,
    list,
    period,
  };
}

export interface ZlClaimResult {
  ok: boolean;
  reason: string;
  track: number;
  ids: string[];
  granted: ItemPair[];
}

/** 427：按轨领取该轨当前全部可领档。track 0=免费轨（rewards），1=付费轨（superRewards）。 */
export function zlClaim(p: any, trackRaw: unknown, now: number): ZlClaimResult {
  const track = Number(trackRaw) === 1 ? 1 : 0;
  const fail = (reason: string): ZlClaimResult => ({ ok: false, reason, track, ids: [], granted: [] });
  if (!p) return fail('no-player');
  const st = zlStateOf(p, now);
  if (track === 1 && !st.passBought) return fail('no-pass');
  const period = zlPeriodOf(st.points);
  const hyd = zlHydOf(st.points);
  const ledger = track === 1 ? st.claimedPaid : st.claimedFree;
  const rows = zlRowsOf(period).filter((r) => hyd >= r.hyd && !ledger.includes(claimKey(period, r.id)));
  if (rows.length === 0) return fail('none');
  const ids: string[] = [];
  const granted: ItemPair[] = [];
  for (const r of rows) {
    ledger.push(claimKey(period, r.id));
    ids.push(String(r.id));
    const pairs = track === 1 ? r.superRewards : r.rewards;
    for (const pr of pairs) granted.push([pr[0], pr[1]]);
  }
  p.zhanling = st;
  return { ok: true, reason: '', track, ids, granted };
}

/** 430：把「缺多少活跃度」换成价格校验（真正扣钱与入账在 index.ts，便于复用 money/gold 口径）。 */
export function zlBuyCheck(p: any, needRaw: unknown, now: number) {
  const need = clampInt(Number(needRaw), 0, 1000000);
  if (!p) return { ok: false, reason: 'no-player', points: 0, cost: 0 };
  if (need <= 0) return { ok: false, reason: 'bad-need', points: 0, cost: 0 };
  const st = zlStateOf(p, now);
  const room = (zlMaxHyd() || 2400) - zlHydOf(st.points);
  if (room <= 0) return { ok: false, reason: 'full', points: 0, cost: 0 };
  const points = Math.min(need, room);
  const cost = points * Math.max(1, Math.floor(zlConst('buyHuoYueDu', 3)));
  return { ok: true, reason: '', points, cost };
}

/** 430 成功后入账（只加活跃度，钱在 handler 里扣）。 */
export function zlApplyBuy(p: any, points: number, now: number): ZlState {
  const st = zlStateOf(p, now);
  const add = clampInt(points, 0, 1000000);
  st.points += add;
  if (p) p.zhanling = st;
  return st;
}
