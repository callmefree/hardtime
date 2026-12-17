// 第 160 轮：轮制活动 XunHuan（Lunzhi）非 TBC 族实现。
// C2S_651 领取/购买（IntStrMsg{intValue:类型, strValue:配置id}）→ IntStrMsg 回包；
// C2S_652 bodyless → LunZhiHuoDongInfo 主面板；C2S_662/665 bodyless → GuiNaRankInfo 排行榜。
// 其余 653-661 / 667 / 668 全部是 651/652 流程后的推送号。
// 配置：lunzhiData / LbConstData / LbBuJiData / LbTeHuiData / LbMbZeroData / LbMbSecondData /
// LbXiaoFeiData / LbLeijiData / LbLaoDaiXinData / LbFishData / LbFishShopData。
// 与第 151 轮 TBC 版的差异：表名无 Tbc 后缀，且子表必须按 huoDongType 过滤（同一张表跨多个活动）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';
import { addDiamondSpent, diamondSpentOf } from '../../core/spend.ts';
import { fishFreeLeft, fishLedgerOf } from '../shared/activity/actplay.ts';
import { rcStateOf } from '../shared/recharge/recharge.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
const CACHE = new Map<string, string[][]>();

function rows(name: string): string[][] {
  const hit = CACHE.get(name);
  if (hit) return hit;
  let r: string[][] = [];
  try {
    r = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(NL).slice(2).filter((l) => l.trim().length > 0)
      .map((l) => l.replace(CR, '').split(SEP));
  } catch { r = []; }
  CACHE.set(name, r);
  return r;
}

const intOf = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
/** 只认纯数字（配置的 finishConditionPars 可能是 I0030001,100 这种道具串）。 */
const numOf = (v: unknown) => { const s = String(v === undefined || v === null ? '' : v).trim(); return /^[0-9]+$/.test(s) ? Number(s) : 0; };

/** 老兵币（LbConstData.laobingbiId = 10021）与每日上限（maxLbCoins）。 */
export const LZ_COIN_ID = '10021';
const CONST = new Map<string, string>();
function constVal(key: string, d = '0'): string {
  if (CONST.size === 0) for (const r of rows('LbConstData')) CONST.set(String(r[0] ?? ''), String(r[1] ?? ''));
  return CONST.get(key) ?? d;
}
export function lzMaxCoins(): number { return Math.max(1, intOf(constVal('maxLbCoins', '30'), 30)); }

export interface LzAct { onlyId: string; id: string; days: number }
/** lunzhiData 首行。zhuHdId 必须取第 0 列 onlyId：客户端 getMainId 用配置缓存键（第 0 列）查表。 */
export function lzAct(): LzAct {
  const r = rows('lunzhiData')[0] ?? [];
  return {
    onlyId: String(r[0] ?? 'lzhd_laobing_001'),
    id: String(r[2] ?? 'laobing_01'),
    days: Math.max(1, intOf(r[6], 1)),
  };
}

/** 按 huoDongType 过滤子表（第 2 列）。 */
function sub(table: string): string[][] {
  const a = lzAct();
  return rows(table).filter((r) => String(r[2] ?? '') === a.id);
}

export interface LzState {
  act: string;
  claims: Record<string, number>;
  buys: Record<string, number>;
  coins: number;
  today: number;
  day: string;
}

function todayKey(): string { return new Date().toISOString().slice(0, 10); }

/** 台账：活动切换清账，跨天重置当日老兵币上限。 */
export function lzStateOf(p: PlayerRecord | null | undefined): LzState {
  const blank: LzState = { act: '', claims: {}, buys: {}, coins: 0, today: 0, day: '' };
  if (!p) return blank;
  const a = lzAct();
  if (!p.lunzhi) p.lunzhi = {};
  const raw = p.lunzhi;
  if (raw.act !== a.id) {
    raw.act = a.id;
    raw.claims = {};
    raw.buys = {};
    raw.coins = 0;
    raw.today = 0;
    raw.day = '';
  }
  if (!raw.claims) raw.claims = {};
  if (!raw.buys) raw.buys = {};
  const d = todayKey();
  if (raw.day !== d) { raw.day = d; raw.today = 0; }
  raw.coins = Math.max(0, intOf(raw.coins, 0));
  raw.today = Math.max(0, intOf(raw.today, 0));
  return raw as LzState;
}

export interface LzAccept { list: { it1: number; it2: number }[]; status: number; id: string }

/** 奖励串 "I0020001,2;10002,1000;10004,20" → [tempId,count][]。 */
export function lzParseAwards(raw: unknown): [string, number][] {
  const out: [string, number][] = [];
  for (const part of String(raw ?? '').split(';')) {
    const c = part.split(',');
    const tid = String(c[0] ?? '').trim();
    const n = intOf(c[1], 0);
    if (tid && n > 0) out.push([tid, n]);
  }
  return out;
}

/**
 * batch60：活动目标真实进度（修「进度全满却未完成」根因：旧 acceptRow 按行序 idx===0 判可领、
 * 并把 finishConditionPars 的目标值直接当进度（恒满），与完成标记/真实进度脱钩）。
 * 复用既有全服台账，不新增存储与钩子：
 *   F_CopyMapSuccType          → 副本通关 mainType 计数（p.hgAct.mtype，combat_scene 通关时 hgOnCopy 记）
 *   F_CostItem                 → 道具累计消耗（p.hyTask.costAll[tempId]，consumeItems 的 hytOnCost 记）
 *   F_LunZhiWeekRechargeLimit  → 累计充值元数（p.recharge.total，rcSettle 每单 +row.rmb）
 *   F_CostGold                 → 累计消费钻石（batch61 p.diamondSpent，各 p.gold 扣减点记账）
 * 其余未识别条件 known=false，保留旧静态口径。
 */
export function lzProgress(p: PlayerRecord | null | undefined, r: string[]): { cur: number; target: number; known: boolean } {
  const cond = String(r[3] ?? '').trim();
  const pars = String(r[4] ?? '').split(',').map((s) => s.trim());
  if (cond === 'F_CopyMapSuccType') {
    const mainType = pars[0] ?? '';
    const target = Math.max(1, intOf(pars[1], 1));
    const cur = Math.max(0, intOf((p as { hgAct?: { mtype?: Record<string, number> } } | null)?.hgAct?.mtype?.[mainType], 0));
    return { cur, target, known: true };
  }
  if (cond === 'F_CostItem') {
    const tid = pars[0] ?? '';
    const target = Math.max(1, intOf(pars[1], 1));
    const cur = Math.max(0, intOf((p as { hyTask?: { costAll?: Record<string, number> } } | null)?.hyTask?.costAll?.[tid], 0));
    return { cur, target, known: true };
  }
  if (cond === 'F_LunZhiWeekRechargeLimit') {
    const target = Math.max(1, intOf(pars[pars.length - 1], 1));
    const cur = Math.max(0, intOf(rcStateOf((p as PlayerRecord | null | undefined)?.recharge).total, 0));
    return { cur, target, known: true };
  }
  if (cond === 'F_CostGold') {
    const target = Math.max(0, intOf(pars[pars.length - 1], 0));
    return { cur: diamondSpentOf(p as PlayerRecord | null | undefined), target, known: true };
  }
  return { cur: 0, target: 1, known: false };
}

/** 目标/累计型单行：status 3=已领 / 2=满进度可领 / 1=进行中。已知条件族按真实进度判定；
 *  未知条件族保留旧静态近似（首行可领）；F_CostGold 自 batch61 起走真实消费台账。 */
function acceptRow(r: string[], st: LzState, table: string, idx: number, p?: PlayerRecord | null): LzAccept {
  const id = String(r[0] ?? '');
  const pars = String(r[4] ?? '').split(',');
  const claimed = (st.claims[table + '|' + id] ?? 0) > 0;
  const pr = lzProgress(p, r);
  if (pr.known) {
    return {
      list: [{ it1: pr.target, it2: Math.min(pr.cur, pr.target) }],
      status: claimed ? 3 : (pr.cur >= pr.target ? 2 : 1),
      id,
    };
  }
  return {
    list: [{ it1: numOf(pars[0]) || 1, it2: numOf(pars[1]) || 1 }],
    status: claimed ? 3 : (idx === 0 ? 2 : 1),
    id,
  };
}

function acceptRows(table: string, st: LzState, p?: PlayerRecord | null): LzAccept[] {
  const rs = sub(table);
  const out = rs.map((r, i) => acceptRow(r, st, table, i, p));
  return out.length > 0 ? out : [{ list: [{ it1: 1, it2: 1 }], status: 2, id: '0' }];
}

export interface LzIntStr { intValue: number; strValue: string }
function intStrRows(rs: string[][], table: string, st: LzState): LzIntStr[] {
  const out = rs.map((r) => {
    const id = String(r[0] ?? '');
    return { intValue: st.buys[table + '|' + id] ?? 0, strValue: id };
  });
  return out.length > 0 ? out : [{ intValue: 0, strValue: '0' }];
}

/** 钓场商店属于采风族（LbFishShopData.huoDongType = caifeng_NN），按活动序号对齐。 */
export function lzFishShopTable(): string[][] {
  const a = lzAct();
  const idx = a.id.slice(a.id.lastIndexOf('_') + 1);
  const want = 'caifeng_' + idx;
  const hit = rows('LbFishShopData').filter((r) => String(r[2] ?? '') === want);
  if (hit.length > 0) return hit;
  return rows('LbFishShopData').filter((r) => String(r[2] ?? '') === 'caifeng_01');
}

export function lzFishShopRows(st: LzState): LzIntStr[] {
  return intStrRows(lzFishShopTable(), 'LbFishShopData', st);
}

/** 667 推送用的钓场商店行（必须在 652 之后发：客户端 667 消费者直接读 lzhdFishShopInfo，无判空）。 */
export function lzFishShopList(p: PlayerRecord | null | undefined): LzIntStr[] {
  return lzFishShopRows(lzStateOf(p));
}

/** 661 整理/归纳面板（战场数据无配置来源，按 1/0/1/5 静态下发，与第 151 轮口径一致）。 */
export function lzGuiNaPayload() {
  return { intValue: 1, intValue2: 0, intValue3: 1, intValue4: Math.max(1, intOf(constVal('freeChance', '5'), 5)), strValue: '' };
}

/** 668 钓鱼状态/计数（AC-010 真台账）。
 *  lzhdDyStatus（Int2StrMsg{strValue:fishId,intValue2,intValue}，客户端 getFishStatus 按 fishId 取行）：
    intValue=今日剩余免费次数(freeTimes-freeUsed，跨天重置)、intValue2=该池是否已开过托管(历史 casts 语义无配置源，恒 0——客户端 intValue2==1 才显示一键托管行，登记见台账)。
 *  lzhdDyItemCount（IntStrMsg{strValue:渔获id,intValue:持有量}，客户端 getFishItemCount(e) 按 id 取行、
    FishShopDlg 以此判断兑换材料是否足够）：取背包 bag0 真实持有量（670 真入包后非 0）。
 *  p 为空（无玩家查询）时回全 0 占位行（与旧行为兼容）。 */
export function lzFishCountPayload(p?: PlayerRecord | null) {
  const fishes = rows('LbFishData');
  const bagCount = (tid: string) => (p?.items ?? []).filter((it) => it && it.tempId === tid && Number(it.bag ?? 0) === 0).reduce((n, it) => n + Math.max(0, Math.floor(Number(it.count) || 0)), 0);
  const status = fishes.map((r, i) => {
    const fid = String(r[0] ?? String(i + 1));
    return { strValue: fid, intValue: p ? fishFreeLeft(p, fid) : Number(r[6] ?? 0) || 0, intValue2: 0 };
  });
  // 持有量按渔获 id 去重全表（fishBag 并集）下发，保证 getFishItemCount 命中。
  const seen = new Set<string>();
  const items: Array<{ intValue: number; strValue: string }> = [];
  for (const r of fishes) {
    for (const part of String(r[3] ?? '').split(';')) {
      const tid = String(part.split(',')[0] ?? '').trim();
      if (!tid || seen.has(tid)) continue;
      seen.add(tid);
      items.push({ intValue: p ? bagCount(tid) : 0, strValue: tid });
    }
  }
  void fishLedgerOf; // 台账读取口径见 actplay（防 668 与 670 脱钩的回归引用）
  return {
    lzhdDyStatus: status.length > 0 ? status : [{ strValue: '1', intValue: 0, intValue2: 0 }],
    lzhdDyItemCount: items.length > 0 ? items : [{ intValue: 0, strValue: '10025' }],
  };
}

/** 667 单个钓场刷新（客户端按 strValue 匹配 lzhdFishShopInfo 后覆盖 intValue）。 */
export function lzFishShopPayload(fishId = '1', count = 0) { return { intValue: count, strValue: fishId }; }

/** 660 老兵币变动。 */
export function lzCoinPayload(st: LzState) { return { it1: st.coins, it2: st.today }; }

/** 652 主面板。hdView 必须为 1，否则客户端 sysClose(so_lunzhihuodong) 直接关面板。 */
export function lzInfoPayload(p: PlayerRecord | null | undefined) {
  const a = lzAct();
  const st = lzStateOf(p);
  return {
    hdView: 1,
    zhuHdId: a.onlyId,
    lzhdEndTime: String(Date.now() + a.days * 86400e3),
    lzhdreward1Info: acceptRows('LbMbZeroData', st, p),
    lzhdreward2Info: acceptRows('LbMbSecondData', st, p),
    lzhdSupplyInfo: intStrRows(sub('LbBuJiData'), 'LbBuJiData', st),
    lzhdGiftInfo: intStrRows(sub('LbTeHuiData'), 'LbTeHuiData', st),
    lzhdConsumeInfo: acceptRows('LbXiaoFeiData', st, p),
    lzhdSponsorInfo: acceptRows('LbLeijiData', st, p),
    laobingbi: st.coins,
    lzhdShopInfo: intStrRows(sub('LbLaoDaiXinData'), 'LbLaoDaiXinData', st),
    todayLaobingbi: st.today,
    lzGuiNaData: lzGuiNaPayload(),
    lzfishInfo: { lzdy: 1, lzhdDyShop: lzFishShopRows(st), lzhdDyCost: lzFishCountPayload(p ?? undefined) },
  };
}

/** 扣货币：10001/10002 记 sp.money（银币/金币），10003/10004 记 p.gold（绑钻）。与既有号段映射一致。 */
function payCurrency(p: PlayerRecord, key: string, amount: number): 'ok' | 'no-money' | 'bad-currency' {
  if (amount <= 0) return 'ok';
  if (key === '10001' || key === '10002') {
    if (intOf(p.money, 0) < amount) return 'no-money';
    p.money = intOf(p.money, 0) - amount;
    return 'ok';
  }
  if (key === '10003' || key === '10004') {
    if (intOf(p.gold, 0) < amount) return 'no-money';
    p.gold = intOf(p.gold, 0) - amount;
    addDiamondSpent(p, amount);
    return 'ok';
  }
  return 'bad-currency';
}

export interface LzPush { id: number; body: unknown }
export interface LzResult { ok: boolean; kind: number; id: string; reason?: string; pushes: LzPush[]; awards: [string, number][] }

/** 从 awards 串（I0020001,10;10021,1）里抽老兵币，受每日上限约束。 */
function grantCoins(st: LzState, awards: unknown): number {
  let want = 0;
  for (const part of String(awards === undefined || awards === null ? '' : awards).split(';')) {
    const f = part.split(',');
    if (f.length < 2) continue;
    if (String(f[0]).trim() !== LZ_COIN_ID) continue;
    want += Math.max(0, intOf(f[1], 0));
  }
  if (want <= 0) return 0;
  const room = Math.max(0, lzMaxCoins() - st.today);
  const gained = Math.min(want, room);
  st.coins += gained;
  st.today += gained;
  return gained;
}

/**
 * C2S_651：kind 1 福利补给(FULI_BUJI) / 2 福利礼包(FULI_LIBAO) / 3 目标一 / 4 目标二 /
 * 5 累计消费 / 6 累计赞助 / 7 老带新商城。成功后就地推送对应 65x，客户端只靠推送刷新。
 */
export function lzClaim(p: PlayerRecord | null | undefined, kindRaw: unknown, idRaw: unknown): LzResult {
  const kind = intOf(kindRaw, 0);
  const id = String(idRaw === undefined || idRaw === null ? '' : idRaw);
  const st = lzStateOf(p);
  const fail = (reason: string): LzResult => ({ ok: false, kind, id, reason, pushes: [], awards: [] });
  if (!p) return fail('no-player');
  const pushes: LzPush[] = [];
  const awards: [string, number][] = [];

  if (kind === 1 || kind === 2) {
    const table = kind === 1 ? 'LbBuJiData' : 'LbTeHuiData';
    const row = sub(table).find((r) => String(r[0] ?? '') === id);
    if (!row) return fail('no-row');
    const price = intOf(row[5], 0);
    const buyNum = intOf(row[6], 0);
    const key = table + '|' + id;
    const bought = st.buys[key] ?? 0;
    if (buyNum > 0 && bought >= buyNum) return fail('sold-out');
    if (kind === 2 && price !== 0) return fail('not-free');
    if (kind === 1 && price > 0) {
      const moneyType = String(row[3] ?? '').trim();
      if (moneyType === '') return fail('no-currency');
      const paid = payCurrency(p, moneyType, price);
      if (paid !== 'ok') return fail(paid);
    }
    st.buys[key] = bought + 1;
    grantCoins(st, row[7]);
    pushes.push({ id: kind === 1 ? 655 : 656, body: { intValue: bought + 1, strValue: id } });
  } else if (kind >= 3 && kind <= 6) {
    const table = ['', '', '', 'LbMbZeroData', 'LbMbSecondData', 'LbXiaoFeiData', 'LbLeijiData'][kind];
    const pushId = [0, 0, 0, 653, 654, 657, 658][kind];
    const list = sub(table);
    const idx = list.findIndex((r) => String(r[0] ?? '') === id);
    if (idx < 0) return fail('no-row');
    const key = table + '|' + id;
    if ((st.claims[key] ?? 0) > 0) return fail('claimed');
    // batch60：满进度才可领（真实进度 < 目标 ⇒ not-ready），防重复由上面的 claimed 闸门保证。
    const pr = lzProgress(p, list[idx]);
    if (pr.known && pr.cur < pr.target) return fail('not-ready');
    st.claims[key] = 1;
    awards.push(...lzParseAwards(list[idx][5]));
    pushes.push({ id: pushId, body: acceptRow(list[idx], st, table, idx, p) });
  } else if (kind === 7) {
    const row = sub('LbLaoDaiXinData').find((r) => String(r[0] ?? '') === id);
    if (!row) return fail('no-row');
    const cost = Math.max(0, intOf(row[3], 0));
    const buyNum = intOf(row[4], 0);
    const key = 'LbLaoDaiXinData|' + id;
    const bought = st.buys[key] ?? 0;
    if (buyNum > 0 && bought >= buyNum) return fail('sold-out');
    if (st.coins < cost) return fail('no-coin');
    st.coins -= cost;
    st.buys[key] = bought + 1;
    pushes.push({ id: 659, body: { intValue: bought + 1, strValue: id } });
  } else {
    return fail('bad-kind');
  }

  pushes.push({ id: 660, body: lzCoinPayload(st) });
  return { ok: true, kind, id, pushes, awards };
}

/** 登录态轮值累计消费(657)/累计赞助(658)未领任务进度推送，由 LbXiaoFeiData/LbLeijiData 真实配置驱动。 */
export function lzLoginTaskPushes(p: PlayerRecord | null | undefined): LzPush[] {
  if (!p) return [];
  const st = lzStateOf(p);
  const out: LzPush[] = [];
  for (const [table, pushId] of [['LbXiaoFeiData', 657], ['LbLeijiData', 658]] as const) {
    const rs = sub(table);
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i] as string[];
      const id = String(r[0] ?? '');
      if (!id || numOf(r[4]) <= 0) continue;
      if ((st.claims[table + '|' + id] ?? 0) > 0) continue;
      out.push({ id: pushId, body: acceptRow(r, st, table, i, p) });
    }
  }
  return out;
}
