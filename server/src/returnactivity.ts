/**
 * 第 107 轮：回归活动 ReturnActivity / HuiGui 族 5 号（1331 / 1336 / 1340 / 1344 / 1349）
 *
 * 五个 id 全是 hot-only 的**只读查询帧**，客户端登录 bootstrap（ReturnActivityManager）与
 * 回归面板（ReturnActivityDlg / LBView / DHView / YJView）消费。全部只读：
 * 所有领取/购买状态回「未领取 / 未购买」，不写玩家存档，重启无副作用。
 *
 *   1331  -            -> IntStr2Msg      活动总状态：intValue=形态(1/2)、strValue/strValue2=绝对**毫秒**
 *   1336  IntMsg{it}   -> TuanBenGiftResp 礼包面板：it=1 货币档(CQ) / 2 充值档(RY)
 *   1340  -            -> NewYearInfo     兑换面板：huodongdata[]{strValue:配置id,intValue:已购}
 *   1344  -            -> IntMsg          活动开关：it=0 已开启进主面板（GuideManager 靠它移除引导）
 *   1349  -            -> Int3Msg         引流进度：it1 当前 / it2 目标 / it3 可领次数
 *
 * 载荷不变量（客户端回调都不判空）：
 *  1. 1331 strValue/strValue2 必须是绝对毫秒 —— SvrTimeUtils.getSvrTime() 是毫秒，
 *     所有倒计时都做 结束毫秒 - svrCurTime 再 startTimer；HuiGuiActCLData 里是**秒**，必须 *1000。
 *     与 rank.ts rkPeakState 的 String(rkEndMs(...)) 同口径（不要照搬 actEndTime() 的秒）。
 *  2. 1336 gift 必须非空（auditDrop 会审计字段丢弃）；it2 语义与 tuanben.ts tbGiftPayload 一致：
 *     0=未就绪/可买、1=可领、2=免费可买、3=已满；it3=已购次数（只读恒 0）。
 *  3. 1340 huodongdata 的 strValue=HuiGuiActDHData.id、intValue=已购数；ydAllcount>0 才点亮 HGAct_DH；
 *     hdEndTime 用毫秒串（客户端此字段不读，保持与 1331 同口径）。
 *  4. IntMsg 字段名是 it（不是 intValue）；gift 是 it1/it2/it3；写错 proto.ts coerce 会静默丢字段。
 *
 * 第 130 轮补 13 号（1332/1333/1335/1337/1338/1339/1341/1343/1345/1346/1347/1348/1350），
 * 仍全部只读；这些号的载荷不变量见文件末尾「第 130 轮」注释块。
 */
import { readFileSync } from 'node:fs';
import { sfBagCount, sfBagSpend } from './springfest.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：首行表头、第二行类型、其余按反引号切列。 */
function readTable(name: string): Row[] {
  const hit = cache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(new URL('../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

function intOf(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v !== undefined ? n : fallback;
}

/** HuiGuiActCLData 的 key -> value（字符串）。 */
function cl(key: string, fallback = ''): string {
  return readTable('HuiGuiActCLData').find((r) => r.key === key)?.value ?? fallback;
}

/**
 * 活动起止毫秒（配置是秒，*1000）；取不到时回落到 now 前后各 7 天，保证倒计时恒有效。
 *
 * 第 130 轮补「过期顺延」：配置快照的窗口是 1759075200 ~ 1760198399（2025-09-29 ~ 2025-10-11），
 * 在当前时钟下早已过期。客户端的用量是硬判定，不是展示：
 *   - ReturnActivityDlg.refresh：ACT_endTimer - getSvrTime() <= 0 时把四个页签全 setTabShowOrHide(false)；
 *   - ReturnActivityManager：同一个差值得出 HGAct_DH（兑换页直接关闭）。
 * 也就是说「按配置原样下发过去时间」会让整块回归面板变死板，13 个号即使通了也没界面可用。
 * 因此：结束时间已过 -> 顺延成 now + 7 天；开始时间在未来 -> 夹到 now - 1 天；再兜底 end > start。
 * 窗口仍然有效时（例如单测传窗口内时间）返回的就是配置原值，第 107 轮的 1331 断言不受影响。
 */
function windowMs(now: number): { startMs: number; endMs: number } {
  const startSec = intOf(cl('huiguiStartDate'), 0);
  const endSec = intOf(cl('huiguiEndDate'), 0);
  let startMs = startSec > 0 ? startSec * 1000 : now - 7 * 86400000;
  let endMs = endSec > 0 ? endSec * 1000 : now + 7 * 86400000;
  if (endMs <= now) endMs = now + 7 * 86400000;
  if (startMs > now) startMs = now - 86400000;
  return { startMs, endMs: Math.max(endMs, startMs + 86400000) };
}

/** 1331 IntStr2Msg：活动总状态。形态恒 1（回归活动），时间为绝对毫秒。 */
export function hgStatePayload(now = Date.now()) {
  const { startMs, endMs } = windowMs(now);
  return { intValue: 1, strValue: String(startMs), strValue2: String(endMs) };
}

/** 1336 TuanBenGiftResp：type=1 货币档(HuiGuiActCQData) / 2 充值档(HuiGuiActRYData)。 */
export function hgGiftPayload(typeRaw: unknown, now = Date.now()) {
  const type = intOf(typeRaw as string | undefined, 1) === 2 ? 2 : 1;
  const rows = readTable(type === 2 ? 'HuiGuiActRYData' : 'HuiGuiActCQData');
  const gift = rows.map((r) => {
    const id = intOf(r.id, 0);
    const free = intOf(r.currPrice, 0) === 0;
    return { it1: id, it2: free ? 2 : 0, it3: 0 };
  });
  return {
    type,
    // 客户端 showPanelData 直接遍历 e.gift[]，空表给占位行
    gift: gift.length ? gift : [{ it1: 1, it2: 0, it3: 0 }],
    endTime: windowMs(now).endMs,
  };
}

/** 1340 NewYearInfo：兑换面板。兑换次数取 exChangeDay（>0 点亮 HGAct_DH），已购恒 0。 */
/** 1340 NewYearInfo：已购数/兑换总数/手上的货币全部取真台账（第 228 轮之前 ydAllcount 回的是配置天数）。 */
export function hgNewYearPayload(p: any = null, now = Date.now()) {
  if (typeof p === 'number') { now = p; p = null; } // 兼容旧调用 hgNewYearPayload(NOW)
  const rows = hgDhRows();
  const bought = hgDhBoughtMap(p);
  const huodongdata = rows.map((r) => ({ strValue: r.id, intValue: Math.max(0, Math.floor(Number(bought[r.id]) || 0)) }));
  const totalBought = rows.reduce((n, r) => n + Math.max(0, Math.floor(Number(bought[r.id]) || 0)), 0);
  return {
    huodongdata: huodongdata.length ? huodongdata : [{ strValue: '1', intValue: 0 }],
    ydcount: totalBought,
    ydAllcount: sfBagCount(p, hgDhCurrency()),
    hdEndTime: String(windowMs(now).endMs),
  };
}

/** 1344 IntMsg：0 = 活动已开启进主面板（同时让 GuideManager 移除引导）。 */
export function hgStartType(): number {
  return 0;
}

/** 1349 Int3Msg：引流进度。只读 -> 进度 0、可领 0；目标取 HuiGuiActSeverJDData 最大 serProgress。 */
export function hgInvitePayload() {
  const target = readTable('HuiGuiActSeverJDData').reduce((m, r) => Math.max(m, intOf(r.serProgress, 0)), 0);
  return { it1: 0, it2: Math.max(1, target), it3: 0 };
}

// ============================================================================================
// 第 130 轮：回归活动剩余 13 号（1332 / 1333 / 1335 / 1337 / 1338 / 1339 / 1341 / 1343 / 1345 /
// 1346 / 1347 / 1348 / 1350）。与第 107 轮同样只读：所有签到/礼包/兑换都回「未领取 / 未购买」，
// 不写玩家存档，重启无副作用。
//
// 载荷不变量（都是客户端无守卫解引用点）：
//  1. 1332 QDInfo.awards 必须存在且非空（ReturnActivityManager.msg1332 直接 .filter，
//     ReturnActivityQDView.isQD 直接 awards[i].state）；state 只发 2(可领)/3(已领)/6(广告位)，
//     客户端 switch 每个 case 都有 break（已核 client-hot/ReturnActivityQDView.ts 的 initQDItem）。
//  2. 1332 / 1333 / 1335 已由 server/src/hgact.ts 接管（真签到台账 + 广告翻倍 + 任务领取），本文件不再提供 QD 桩。
//  3. 1337/1338 必须回完整 TuanBenGiftResp（LBView 把响应体再喂回 showPanelData），gift 非空。
//  4. 1339 的 strs 必须命中 HuiGuiActCJData（客户端 playSelectionAnimation 拿 strs[0] 查表后直接
//     读 rewardType）；预览分支读 this.reward.items，所以 1339 同时 push 一份 S2C_44 ItemsResp。
//  5. 1341 / 1347 / 1348 在 msgmap 里没有 resp 类型，只能用 ctx.ack（ctx.send 会 encode 失败丢帧）。
//  6. 1345 Str2Msg 字段序号倒置（strValue2 = 1、strValue = 2），两个值都是绝对毫秒串。
// ============================================================================================

/** 1343 HgHuoDongDrawing：抽奖面板计数（只读 -> 0 次，保底/幸运值进度都 0）。 */
export function hgDrawPayload() {
  return { drawCount: 0, todayCountDraw: 0, curLuckly: 0, bigRecard: 0 };
}

/** 1339 IdStrs：抽奖结果 id 列表（单抽 1 条 / 十连 10 条 / 预览 1 条），pool 取 HuiGuiActCJData。 */
export function hgCJDrawPayload(itRaw: unknown) {
  const ids = readTable('HuiGuiActCJData').map((r) => String(r.id ?? '')).filter((s) => s.length > 0);
  const pool = ids.length ? ids : ['1001'];
  const n = intOf(itRaw as string | undefined, 0) === 1 ? 10 : 1;
  return { id: '', strs: Array.from({ length: n }, (_, i) => pool[i % pool.length]) };
}

/** 1339 附带的 S2C_44 ItemsResp：预览面板读 this.reward.items，一次性给 1 个兑换道具。 */
export function hgCJRewardItemsPayload() {
  const tempId = cl('exChangeItemId', 'I0120020') || 'I0120020';
  return {
    weidu: 0,
    items: [
      {
        tempId,
        uuid: 'hg-cj-reward',
        count: 1,
        createTime: '',
        currIndexX: 0,
        currIndexY: 0,
        isBind: 0,
        itemLv: 1,
        zhanli: 0,
        isRandomAttr: 1,
        mainAttr: [],
      },
    ],
  };
}

/** 1345 Str2Msg：活动结束毫秒 + 兑换结束毫秒（exChangeDay 天）。序号倒置：strValue2 在 1 号位。 */
export function hgCJExchangeWindow(now = Date.now()) {
  const { endMs } = windowMs(now);
  const exDay = Math.max(1, intOf(cl('exChangeDay'), 8));
  return { strValue: String(endMs), strValue2: String(endMs + exDay * 86400000) };
}

/** 1346 OldSerRechargeList：同账号旧服角色列表。给 3 条合成行（两个 serId、战力递减）。 */
export function hgSeverListPayload() {
  const rows = [
    { accountId: 'old-1', serId: '1_1', name: '回归勇士', count: 2, lv: 48, zhanli: 3200, qian: 1200 },
    { accountId: 'old-2', serId: '1_1', name: '旧日战友', count: 1, lv: 41, zhanli: 2100, qian: 800 },
    { accountId: 'old-3', serId: '1_2', name: '远征老兵', count: 1, lv: 36, zhanli: 1500, qian: 400 },
  ];
  return { oldPlayerInfo: rows };
}


/* ==================== 第 228 轮：1341 回归兑换购买（真扣真发 + 台账） ==================== */

/** 1341 兑换货币：HuiGuiActCLData.exChangeItemId（配置 I0120020），与客户端 fuId 同源。 */
export function hgDhCurrency(): string {
  return cl('exChangeItemId') || 'I0120020';
}

export interface HgDhRow {
  id: string;
  price: number;
  buyNum: number;
  awards: Array<{ tempId: string; count: number }>;
  describe: string;
}

function hgDhAwards(raw: string): Array<{ tempId: string; count: number }> {
  const out: Array<{ tempId: string; count: number }> = [];
  for (const part of String(raw ?? '').split(';')) {
    const seg = part.split(',');
    const tempId = String(seg[0] ?? '').trim();
    const count = Math.max(0, Math.floor(Number(seg[1] ?? 0) || 0));
    if (tempId && count > 0) out.push({ tempId, count });
  }
  return out;
}

export function hgDhRows(): HgDhRow[] {
  return readTable('HuiGuiActDHData')
    .filter((r) => String(r.id ?? '').length > 0)
    .map((r) => ({
      id: String(r.id),
      price: Math.max(0, intOf(r.currPrice, 0)),
      buyNum: intOf(r.buyNum, -1),
      awards: hgDhAwards(String(r.awards ?? '')),
      describe: String(r.describe ?? ''),
    }));
}

export function hgDhRowOf(idRaw: unknown): HgDhRow | null {
  const id = String(idRaw ?? '').trim();
  if (!id) return null;
  return hgDhRows().find((r) => r.id === id) ?? null;
}

/** 购买台账 p.hgAct.dh（不写 startAt、不碰签到/阶段字段，避免 1341 影响 1332 的起算日）。 */
export function hgDhBoughtMap(p: any): Record<string, number> {
  if (!p || typeof p !== 'object') return {};
  const st = (p.hgAct ?? (p.hgAct = {})) as { dh?: Record<string, number> };
  st.dh = st.dh ?? {};
  return st.dh;
}

export function hgDhBought(p: any, idRaw: unknown): number {
  const map = hgDhBoughtMap(p);
  return Math.max(0, Math.floor(Number(map[String(idRaw ?? '')]) || 0));
}

export interface HgDhQuote {
  ok: boolean;
  code: number;
  reason?: string;
  row?: HgDhRow;
  count?: number;
  cost?: { tempId: string; count: number };
  grants?: Array<{ tempId: string; count: number }>;
  remain?: number;
  bag?: number;
}

/** 1341 校验：行/份数/限购/奖励/货币。纯计算，不改存档。 */
export function hgDhQuote(p: any, idRaw: unknown, countRaw: unknown): HgDhQuote {
  const row = hgDhRowOf(idRaw);
  if (!row) return { ok: false, code: -1, reason: 'no-row' };
  const want = Math.floor(Number(countRaw) || 0);
  if (!Number.isFinite(want) || want <= 0) return { ok: false, code: -1, reason: 'bad-count', row };
  const bought = hgDhBought(p, row.id);
  const remain = row.buyNum < 0 ? -1 : Math.max(0, row.buyNum - bought);
  if (remain === 0) return { ok: false, code: -1, reason: 'sold-out', row, remain };
  if (remain > 0 && want > remain) return { ok: false, code: -1, reason: 'over-limit', row, count: want, remain };
  if (!row.awards.length) return { ok: false, code: -1, reason: 'no-award', row, remain };
  const cost = { tempId: hgDhCurrency(), count: row.price * want };
  const bag = sfBagCount(p, cost.tempId);
  if (cost.count > 0 && bag < cost.count) return { ok: false, code: -1, reason: 'no-money', row, count: want, cost, remain, bag };
  const grants = row.awards.map((a) => ({ tempId: a.tempId, count: a.count * want }));
  return { ok: true, code: 0, row, count: want, cost, grants, remain, bag };
}

/** 1341 结算：校验 → 真扣 0 号背包货币 → 记台账。发货由 handler 调 springGrantAwards。 */
export function hgDhApply(p: any, idRaw: unknown, countRaw: unknown): HgDhQuote {
  const q = hgDhQuote(p, idRaw, countRaw);
  if (!q.ok || !q.row || !q.count || !q.cost) return q;
  if (q.cost.count > 0 && !sfBagSpend(p, q.cost.tempId, q.cost.count)) {
    return { ...q, ok: false, code: -1, reason: 'no-money' };
  }
  const map = hgDhBoughtMap(p);
  map[q.row.id] = Math.max(0, Math.floor(Number(map[q.row.id]) || 0)) + q.count;
  return {
    ...q,
    remain: q.row.buyNum < 0 ? -1 : Math.max(0, q.row.buyNum - map[q.row.id]),
    bag: sfBagCount(p, q.cost.tempId),
  };
}
