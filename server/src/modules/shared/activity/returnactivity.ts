import { addDiamondSpent } from '../../../core/spend.ts';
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
    const txt = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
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

/**
 * 活动「真实」窗口（配置原值，**不做顺延**）：只用于判定活动是否真的开着。
 * 与 windowMs 的区别：windowMs 为了让面板倒计时恒有效会把过期窗口顺延到 now+7d，
 * 那是「展示可用性」口径，不能当作「活动开启」的证据。
 */
export function hgRealWindow(): { startMs: number; endMs: number; configured: boolean } {
  const startSec = intOf(cl('huiguiStartDate'), 0);
  const endSec = intOf(cl('huiguiEndDate'), 0);
  const configured = startSec > 0 && endSec > startSec;
  return { startMs: startSec * 1000, endMs: endSec * 1000, configured };
}

/**
 * 回归活动开关（r314 Stage 5）。三态判定，优先级从高到低：
 *  1. 显式打开：`HG_ACT_OPEN=1` 环境变量，或 HuiGuiActCLData 里 `huiguiForceOpen=1`（配置表驱动，线上可开）；
 *  2. 配置窗口真的有效（now ∈ [huiguiStartDate, huiguiEndDate]）；
 *  3. 否则关闭。
 *
 * 为什么需要它：官服四样本 22 帧 S2C_504 / 8 帧 S2C_1336 实测，活动**关闭态**是
 *   `1336 -> {type, endTime:0}` 且 gift 为空；配置快照窗口（2025-09-29~10-11）在当前时钟下已过期，
 *   按真实口径就是关闭。而 windowMs 的顺延只解决倒计时展示，不应被当成「活动开着」的证据，
 *   否则 1336 会永远带 gift、永远对不上官服。显式开关让「开启态」仍可一键复现（探针/运营）。
 */
export function hgActOpen(now = Date.now(), forceOpen = false): boolean {
  if (forceOpen) return true;
  if (process.env.HG_ACT_OPEN === '1') return true;
  if (intOf(cl('huiguiForceOpen'), 0) === 1) return true;
  const w = hgRealWindow();
  return w.configured && now >= w.startMs && now <= w.endMs;
}

/**
 * 回归礼包已购台账 `p.hgAct.gift{1,2}{配置id: 已购次数}`（type1=货币档 / type2=充值档）。
 * 与 `hgDhBoughtMap`（1340/1341 兑换）分开存，互不影响。
 */
export function hgGiftBoughtMap(p: any, type: number): Record<string, number> {
  if (!p || typeof p !== 'object') return {};
  const st = (p.hgAct ?? (p.hgAct = {})) as { gift1?: Record<string, number>; gift2?: Record<string, number> };
  if (type === 2) st.gift2 = st.gift2 ?? {};
  else st.gift1 = st.gift1 ?? {};
  return (type === 2 ? st.gift2 : st.gift1) as Record<string, number>;
}

export function hgGiftBought(p: any, type: number, idRaw: unknown): number {
  const map = hgGiftBoughtMap(p, type);
  return Math.max(0, Math.floor(Number(map[String(idRaw ?? '')]) || 0));
}

/**
 * 1337/1338 领取结算（r314 Stage 5 新增）：只结算**免费档**（currPrice == 0）；
 * 付费档客户端走 sendRechargeById，服务端不碰（与 tuanben.ts tbGiftClaim 同口径）。
 * 返回 ok + 本次应发的 award 行；购买次数写台账、不重复发。
 */
export function hgGiftClaim(p: any, typeRaw: unknown, idRaw: unknown): {
  ok: boolean;
  type: number;
  reason?: string;
  grants: Array<{ tempId: string; count: number }>;
} {
  const type = intOf(typeRaw as string | undefined, 1) === 2 ? 2 : 1;
  const empty = { ok: false, type, grants: [] as Array<{ tempId: string; count: number }> };
  if (!p) return { ...empty, reason: 'no-player' };
  const id = String(idRaw ?? '').trim();
  const rows = readTable(type === 2 ? 'HuiGuiActRYData' : 'HuiGuiActCQData');
  const row = rows.find((r) => String(r.id ?? '').trim() === id);
  if (!row) return { ...empty, reason: 'unknown-id' };
  if (intOf(row.currPrice, 0) > 0) return { ...empty, reason: 'paid-tier' };
  const buyNum = intOf(row.buyNum, -1);
  const map = hgGiftBoughtMap(p, type);
  const have = Math.max(0, Math.floor(Number(map[id]) || 0));
  if (buyNum >= 0 && have >= buyNum) return { ...empty, reason: 'maxed' };
  map[id] = have + 1;
  // awards 列形如 "I0120020,2;10004,20"（复用 hgact.parseAwards 的解析口径）
  const grants: Array<{ tempId: string; count: number }> = [];
  for (const part of String(row.awards ?? '').split(';')) {
    const cols = part.split(',');
    const tempId = String(cols[0] ?? '').trim();
    const count = Math.floor(Number(cols[1] ?? 0) || 0);
    if (tempId && count > 0) grants.push({ tempId, count });
  }
  return { ok: true, type, grants };
}

/**
 * 1331 IntStr2Msg：活动总状态。
 *
 * 与 `hgActOpen()` 同口径（r314 真机热修统一）：**只要活动算开着**——`HG_ACT_OPEN=1`、配置
 * `huiguiForceOpen=1`、或配置窗口真的覆盖 now，三条路径一律下发开启态
 * `{intValue: 2, strValue: 活动结束毫秒, strValue2: 兑换结束毫秒}`。
 *
 * 为什么必须三条路径统一（不再只看 env）：`ReturnActivityDlg.refresh(t)` 的判据是
 *   `tab.node.active = (2 == t)` / `1 == t ? YJView : ...`，即 **intValue=1 只渲染引荐单页**，
 *   只有 2 才出 5 页签（签到/任务/抽奖/礼包/兑换）。历史上这里额外卡了 `env === '1'`，
 *   结果「按真实时间窗口开启（人工改 huiguiStartDate/EndDate 或 huiguiForceOpen=1）」时
 *   1336/1337/1338 是开启态（`hgActOpen` 真）而 1331 退回 1 —— 礼包能领但面板只剩单页，
 *   属于同一状态机里的自相矛盾，已随本次热修消除。
 *
 * 关闭态仍沿用既有基线 `{intValue: 1, strValue: 配置开始毫秒, strValue2: 配置结束毫秒}`：
 *   - 官服关闭态实测是**全 0**（`S2C_1331` hex `08001201301a0130` = intValue 0 / "0" / "0"），
 *     我们没照抄是因为 0 会让客户端走 `ACT_endTimer - now <= 0` 分支只留兑换页、其余页签全隐藏；
 *     保留 1/毫秒值的口径让「关闭态也有可用面板」且不破坏既有 17/31 项基线（关闭态 e2e 17 项 + unit 31 项）。
 *   - 这是**已知的、有意的官服偏差**，与 1336 关闭态 `{type,endTime:0}` 的严格照抄不同；
 *     若后续要严格对齐官方 0 值，需连带改 `ReturnActivityDlg` 关闭态的可达性验收。
 */
/** 回归活动的新号门槛：lv<5 视为新号（与礼包门槛同口径，见 timegift.ts tgNewRole）。 */
function isNewRole(p: any): boolean {
  const lv = Number(p?.lv);
  return Number.isFinite(lv) && lv < 5;
}

export function hgStatePayload(now = Date.now(), forceOpen = false, p: any = null) {
  const { startMs, endMs } = windowMs(now);
  // r362 Batch 18B：**新号不显示回归活动入口**（b17b §A 第 4 条：我方 lv1 右侧常驻「回归活动」，
  // 官服同期没有）。客户端 MainUI.updateOpenStatus 的判据是 `HG_Act_btn.active = 0 != startActType`，
  // 而 startActType 直接取 1331 的 intValue ⇒ 下发 0 即隐藏入口；这也是官服关闭态的真实载荷
  // （S2C_1331 hex `08001201301a0130` = intValue 0 / "0" / "0"，见本文件 :185 的注释）。
  // 非新号仍走原有 1/2 双态基线，不改变已通过验收的关闭态口径。
  if (isNewRole(p)) return { intValue: 0, strValue: '0', strValue2: '0' };
  if (hgActOpen(now, forceOpen)) {
    const exDay = Math.max(1, intOf(cl('exChangeDay'), 8));
    return { intValue: 2, strValue: String(endMs), strValue2: String(endMs + exDay * 86400000) };
  }
  return { intValue: 1, strValue: String(startMs), strValue2: String(endMs) };
}

/**
 * 1336 / 1337 / 1338 TuanBenGiftResp：type=1 货币档(HuiGuiActCQData) / 2 充值档(HuiGuiActRYData)。
 *
 * 双态（r314 Stage 5，官服四样本实证）：
 *  - **关闭态**：`{type, endTime: 0}`，**不带 gift**（官服 8 帧 S2C_1336 全部长这样）。
 *    客户端安全：gamepb 的 `TuanBenGiftResp` 生成 decoder 把 `gift` 初始化为 `[]`，
 *    缺字段解出来是空数组，`showPanelData` 的 `for` 与 `onSetGift1Red/2Red` 的 `for` 都不会抛。
 *  - **开启态**：带 gift 全量行 + endTime 真值（毫秒，顺延后保证倒计时可用）。
 *
 * it2 语义（r314 Stage 5 修正，与 `tuanben.ts tbGiftPayload` 的 0/1/2/3 口径对齐）：
 *   0 = 付费档（客户端走 sendRechargeById）
 *   1 = 免费**可领**（客户端 `onSetGift1Red/2Red` 的判据是 `currPrice==0 && it2==1`，只有这里会点亮红点）
 *   2 = 免费且**已领满**
 *   3 = 付费且已领满
 * 修正原因：旧实现对免费行恒给 `it2=2`，红点永不点亮，与「开启态红点链路照常工作」的验收要求不符；
 * 现在红点点亮后玩家点「领取」会走 C2S_1338/C2S_1337 → `hgGiftClaim` 真发奖励并写台账
 * （`p.hgAct.gift1/gift2`），领满后该行转 it2=2、红点自然熄灭，不会出现「亮了却领不到」。
 */
export function hgGiftPayload(typeRaw: unknown, now = Date.now(), forceOpen = false, p: any = null) {
  const type = intOf(typeRaw as string | undefined, 1) === 2 ? 2 : 1;
  if (!hgActOpen(now, forceOpen)) return { type, endTime: 0 };
  const rows = readTable(type === 2 ? 'HuiGuiActRYData' : 'HuiGuiActCQData');
  const gift = rows.map((r) => {
    const id = intOf(r.id, 0);
    const free = intOf(r.currPrice, 0) === 0;
    const buyNum = intOf(r.buyNum, -1);
    const have = hgGiftBought(p, type, id);
    const maxed = buyNum >= 0 && have >= buyNum;
    // it3 = 已购次数（真台账）；it2 见函数头：免费 1=可领 / 2=已领满，付费 0=可买 / 3=已满
    if (free) return { it1: id, it2: maxed ? 2 : 1, it3: have };
    return { it1: id, it2: maxed ? 3 : 0, it3: have };
  });
  return {
    type,
    // 活动开着但配置表空：仍给一行占位，避免面板空白（客户端 showPanelData 直接遍历 gift[]）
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

// ── AC-008（batch28d）：1339/1343 回归抽奖真扣真抽真发 ──────────────────────────
// 客户端（ReturnActivityCJView.ts）：Anim 单抽发 C2S_1339{it:0}、spTen 开启发 {it:1}（十连），
// 回调 code==0 才播放 playSelectionAnimation(t.strs[0]) 并弹 S2C_44 reward.items；
// huigui_btn_02 发 {it:2} 只弹已有 reward.items（预览，不扣费）；refresh 读 xunBaoCost/xunBaoCost10
// 比 bindGold；S2C_1343 showInitView 读 drawCount/todayCountDraw/curLuckly/bigRecard 画进度。
// 奖励列按 HuiGuiActSeverJDData.serRewardType 选列（reward01..06），客户端 setItemInfo 同口径；
// 服务端无 severType 字段（全仓 0 命中），按默认取 serRewardType=reward01 档（id=1 行，与官服单服口径一致，推断·见台账）。
// 抽取按 HuiGuiActCJData.weight 加权（权重归一推断，与 batch28c AC-009 同口径；bigReward=1 行 weight=0 不参抽，专供保底）。
// 保底：luckyVal（1）=每抽幸运值增量、luckyValCount（100）=幸运值上限、baodiCount（100）=保底抽次、drawCount（9999）=总上限。
// 语义推断：curLuckly 累满 luckyValCount → bigRecard=1（大奖可领态，djBtn 显示）；领取走 1339 it=3（见 hgCJBuy）发 bigReward 行 reward01 并清零 luck/drawnSinceBig。
export interface HgCJState {
  drawn: number;
  todayDrawn: number;
  todayKey: string;
  curLuckly: number;
  sinceBig: number;
  /** live 已发奖累计次数下限（供 migrate-28d 跳过，防双发） */
  paid28dCj?: number;
}
function hgCJStateOf(p: any): HgCJState {
  const host = (p.hgAct ?? (p.hgAct = {})) as { cj28d?: HgCJState };
  // batch28d 对象恒等：必须原地归一并返回同一对象，否则 hgCJBuy 对新建游离对象的自增到不了存档（1343 恒 0）。
  const cur = (host.cj28d ?? {}) as Partial<HgCJState>;
  const today = new Date().toISOString().slice(0, 10);
  cur.drawn = Math.max(0, Math.floor(Number(cur.drawn) || 0));
  cur.todayDrawn = String(cur.todayKey ?? '') === today ? Math.max(0, Math.floor(Number(cur.todayDrawn) || 0)) : 0;
  cur.todayKey = today;
  cur.curLuckly = Math.max(0, Math.floor(Number(cur.curLuckly) || 0));
  cur.sinceBig = Math.max(0, Math.floor(Number(cur.sinceBig) || 0));
  cur.paid28dCj = Math.max(0, Math.floor(Number(cur.paid28dCj) || 0));
  host.cj28d = cur as HgCJState;
  return host.cj28d;
}
/** 扣费/奖励列 helper（CL 表 xunBaoCost/xunBaoCost10 = '10004,120'/'10004,1200'）。 */
function hgCJCost(ten: boolean): { tempId: string; count: number } {
  const raw = cl(ten ? 'xunBaoCost10' : 'xunBaoCost', ten ? '10004,1200' : '10004,120') || (ten ? '10004,1200' : '10004,120');
  const [tid, n] = String(raw).split(',');
  return { tempId: String(tid ?? '').trim() || '10004', count: Math.max(0, Math.floor(Number(n) || 0)) };
}
function hgCJRewardCol(): string {
  const rows = readTable('HuiGuiActSeverJDData');
  const r = rows.find((x) => String(x.serRewardType ?? '').trim());
  const c = String(r?.serRewardType ?? 'reward01').trim();
  return /^reward0[1-6]$/.test(c) ? c : 'reward01';
}
function hgCJWeightedDraw(p: any): { id: string; row: Row } | null {
  const rows = readTable('HuiGuiActCJData').filter((r) => intOf(r.weight, 0) > 0 && String(r.id ?? '').trim());
  if (!rows.length) return null;
  const st = hgCJStateOf(p);
  const baodi = Math.max(1, intOf(cl('baodiCount'), 100));
  // 保底强制大奖（推断·按 CL.baodiCount 语义）：自上次大奖以来抽满 baodi 次仍未出大奖行则强制命中 bigReward 行。
  if (st.sinceBig + 1 >= baodi) {
    const big = readTable('HuiGuiActCJData').find((r) => intOf(r.bigReward, 0) === 1);
    if (big) return { id: String(big.id), row: big };
  }
  const total = rows.reduce((m, r) => m + Math.max(0, intOf(r.weight, 0)), 0);
  if (total <= 0) return null;
  let roll = Math.random() * total;
  for (const r of rows) {
    roll -= Math.max(0, intOf(r.weight, 0));
    if (roll < 0) return { id: String(r.id), row: r };
  }
  const last = rows[rows.length - 1];
  return { id: String(last.id), row: last };
}
/**
 * 1339 真抽结算（纯玩家状态）：it=0 单抽/it=1 十连/it=3 领大奖；it=2 预览由 handler 短路不进本函数。
 * 扣费：xunBaoCost/xunBaoCost10（10004 绑钻走 p.gold，玩家对象字段；道具型 cost 走背包由 handler sfBagSpend 扣 —— 见 handler）。
 * 本函数只做 p.gold 扣减分支；非 10003/10004 的 cost 一律回 reason='bag-cost' 由调用方处理（当前表值恒 10004）。
 */
export function hgCJBuy(p: any, itRaw: unknown): {
  ok: boolean; reason?: string; ten: boolean; bigClaim: boolean;
  cost?: { tempId: string; count: number }; strs: string[];
  items: Array<[string, number]>; bigRecard: number;
} {
  const fail = (reason: string, ten: boolean, bigClaim: boolean) => ({ ok: false, reason, ten, bigClaim, strs: [] as string[], items: [] as Array<[string, number]>, bigRecard: 0 });
  if (!p || typeof p !== 'object') return fail('no-player', false, false);
  const it = intOf(itRaw as string | undefined, 0);
  const st = hgCJStateOf(p);
  const col = hgCJRewardCol();
  const luckyCap = Math.max(1, intOf(cl('luckyValCount'), 100));
  const luckyVal = Math.max(0, intOf(cl('luckyVal'), 1));
  if (it === 3) {
    // 领大奖（推断）：curLuckly 达上限或抽满保底才可领；发 bigReward 行奖励并清零。
    const baodi = Math.max(1, intOf(cl('baodiCount'), 100));
    if (!(st.curLuckly >= luckyCap || st.sinceBig >= baodi)) return fail('big-not-ready', false, true);
    const big = readTable('HuiGuiActCJData').find((r) => intOf(r.bigReward, 0) === 1);
    if (!big) return fail('no-big-row', false, true);
    const raw = String(big[col] ?? '').trim();
    const [tid, n] = raw.split(',');
    const items: Array<[string, number]> = tid && Number(n) > 0 ? [[tid.trim(), Math.floor(Number(n))]] : [];
    st.curLuckly = 0; st.sinceBig = 0;
    return { ok: true, ten: false, bigClaim: true, strs: [String(big.id)], items, bigRecard: 0 };
  }
  const ten = it === 1;
  const cost = hgCJCost(ten);
  if (cost.tempId !== '10003' && cost.tempId !== '10004') return fail('bag-cost', ten, false);
  const have = Math.max(0, Math.floor(Number(p.gold) || 0));
  if (have < cost.count) return fail('no-gold', ten, false);
  const cap = Math.max(1, intOf(cl('drawCount'), 9999));
  const n = ten ? 10 : 1;
  if (st.drawn + n > cap) return fail('draw-cap', ten, false);
  p.gold = have - cost.count;
  addDiamondSpent(p, cost.count);
  const strs: string[] = [];
  const items: Array<[string, number]> = [];
  for (let i = 0; i < n; i++) {
    const hit = hgCJWeightedDraw(p);
    if (!hit) { strs.push('1001'); continue; }
    strs.push(hit.id);
    const raw = String(hit.row[col] ?? '').trim();
    for (const part of raw.split(';')) {
      const [tid, c] = part.split(',');
      const t = String(tid ?? '').trim(); const cnt = Math.floor(Number(c) || 0);
      if (t && cnt > 0) items.push([t, cnt]);
    }
    st.drawn += 1; st.todayDrawn += 1;
    st.curLuckly = Math.min(luckyCap, st.curLuckly + luckyVal);
    st.sinceBig = intOf(hit.row.bigReward, 0) === 1 ? 0 : st.sinceBig + 1;
  }
  st.paid28dCj = Math.max(st.paid28dCj ?? 0, st.drawn);
  const bigRecard = st.curLuckly >= luckyCap ? 1 : 0;
  return { ok: true, ten, bigClaim: false, cost, strs, items, bigRecard };
}

/** 1343 HgHuoDongDrawing：读真台账（drawCount/todayCountDraw/curLuckly/bigRecard）。 */
export function hgDrawPayload(p?: any) {
  if (!p) return { drawCount: 0, todayCountDraw: 0, curLuckly: 0, bigRecard: 0 };
  const st = hgCJStateOf(p);
  const luckyCap = Math.max(1, intOf(cl('luckyValCount'), 100));
  const baodi = Math.max(1, intOf(cl('baodiCount'), 100));
  const bigRecard = st.curLuckly >= luckyCap || st.sinceBig >= baodi ? 1 : 0;
  return { drawCount: st.drawn, todayCountDraw: st.todayDrawn, curLuckly: st.curLuckly, bigRecard };
}

/** 1339 IdStrs：抽奖结果 id 列表（旧纯预览口径，handler 真抽后不再用；保留供单测/兼容）。 */
export function hgCJDrawPayload(itRaw: unknown) {
  const ids = readTable('HuiGuiActCJData').map((r) => String(r.id ?? '')).filter((s) => s.length > 0);
  const pool = ids.length ? ids : ['1001'];
  const n = intOf(itRaw as string | undefined, 0) === 1 ? 10 : 1;
  return { id: '', strs: Array.from({ length: n }, (_, i) => pool[i % pool.length]) };
}

/** 1339 附带的 S2C_44 ItemsResp：真发物品版（handler 按本次 grants 构造真 uuid；无参时回空表占位防崩）。 */
export function hgCJRewardItemsPayload(grants?: Array<[string, number]>) {
  const items = (grants ?? []).map(([tempId, count], i) => ({
    tempId, uuid: 'hg-cj-' + tempId + '-' + i, count,
    createTime: '', currIndexX: 0, currIndexY: 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [],
  }));
  return { weidu: 0, items };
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
