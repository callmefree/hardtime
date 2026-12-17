// 广告福利（GuangGaoFuLiView / advertData）白送化。
//
// 背景（实测 client-hot + proto 两表）：
//   ① 495 / 496 / 497 在两表都没有 req/resp 类型（proto/msgmap.json 与 proto/hot/msgmap.json 全空），
//      因此任何 ctx.send(495, …) 都会在 encodeResp 抛「no response type for msgId」，帧根本发不出去；
//      原 index.ts 的 495 恒返回 {list:[],str:'0'} 属于「一定抛错」的死代码。客户端 AdManager 的
//      S2C_495 监听器只判 code，所以正确做法是只回空 ack。
//   ② 客户端 GuangGaoFuLiView 的广告列表来自本地资源表 advertData（按角色等级过滤），
//      剩余次数读 AdManager.getShowAdNum(id)，拿不到 495 数据时默认 0 ⇒ 显示 timstimes（满次数、可点）。
//   ③ 奖励发放只能由服务端做：客户端看完广告只发 C2S_497{str: 广告位id}，没有第二条领取协议。
//
// 于是本模块负责「按 advertData.times 封顶的 per-id 台账 + 发奖」：
//   497 落一次使用，未超上限就把 awardPars 的物品/货币发进背包；超上限回 code -1（不发奖）。
// 本文件不 import index.ts，发奖由调用侧用既有的 grantFwItem 完成（10002=money 钻石、10004=gold 绑钻、I*=背包）。
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../../core/store.ts';

// 配置表分隔符是反引号 U+0060（与 gmisc.ts / decompose.ts 一致），行尾 CRLF。
const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface AdRow {
  /** 广告位 id：GGFL10001 … */
  id: string;
  /** 次数上限（advertData.times） */
  times: number;
  /** 奖励类型，实测 16 行全是 addItem */
  award: string;
  /** 奖励明细 [tempId, count][] */
  items: [string, number][];
  /** 等级下限 / 上限（上限 -1 表示不限） */
  lvMin: number;
  lvMax: number;
  name: string;
  /** advertData.isWatchAll：一键广告一次观看即结算的奖励位（addItem 档均为 1） */
  isWatchAll: boolean;
}

function readTable(name: string): { head: string[]; data: string[][] } {
  const txt = readFileSync(new URL(name, CONFIG_DIR), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const data: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    data.push(line.split(SEP).map((c) => c.trim()));
  }
  return { head, data };
}

function col(head: string[], name: string): number {
  return head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
}

/** 奖励串 "10004,20" / "10004,20;I0020001,5" → [["10004",20],["I0020001",5]] */
export function adParseItems(spec: string): [string, number][] {
  const out: [string, number][] = [];
  for (const part of String(spec ?? '').split(/[;|]/)) {
    const c = part.split(',');
    if (c.length < 2) continue;
    const tempId = (c[0] ?? '').trim();
    const count = Math.floor(Number((c[1] ?? '').trim()) || 0);
    if (!tempId || count <= 0) continue;
    out.push([tempId, count]);
  }
  return out;
}

let _rows: AdRow[] | null = null;

/** advertData 全表（16 行）。首行表头、次行类型、数据从第 3 行起。 */
export function adRows(): AdRow[] {
  if (_rows) return _rows;
  const t = readTable('advertData.txt');
  const iId = col(t.head, 'id');
  const iTimes = col(t.head, 'times');
  const iAward = col(t.head, 'award');
  const iPars = col(t.head, 'awardPars');
  const iLv = col(t.head, 'roleLv');
  const iName = col(t.head, 'name');
  const iWatchAll = col(t.head, 'isWatchAll');
  const rows: AdRow[] = [];
  for (const r of t.data) {
    const id = (r[iId] ?? '').trim();
    if (!id) continue;
    const lv = (r[iLv] ?? '').split(',').map((x) => Math.trunc(Number(x.trim())));
    rows.push({
      id,
      // times<0 在 advertData 里是「不限次」（GGFL10017 签到补签）；旧实现对 -1 取 max(0) 变 0，
      // 于是第一次 497 就判 exhausted（第 20Q 轮实测 04:46 日志 used=0/0 left=0 的来源）。
      times: (() => { const n = Math.trunc(Number(r[iTimes] ?? 0)); return Number.isFinite(n) ? n : 0; })(),
      award: (r[iAward] ?? '').trim(),
      items: adParseItems(r[iPars] ?? ''),
      lvMin: Number.isFinite(lv[0]) ? (lv[0] as number) : 1,
      lvMax: Number.isFinite(lv[1]) ? (lv[1] as number) : -1,
      name: (r[iName] ?? '').trim(),
      isWatchAll: iWatchAll >= 0 && (r[iWatchAll] ?? '').trim() === '1',
    });
  }
  _rows = rows;
  return rows;
}

export function adRowOf(id: string): AdRow | null {
  const key = String(id ?? '').trim();
  if (!key) return null;
  return adRows().find((r) => r.id === key) ?? null;
}

/** 该等级能看到的广告位（客户端 getAdvertDataByRoleLv 同口径）。 */
export function adRowsForLevel(lv: number): AdRow[] {
  const n = Math.trunc(Number(lv) || 1);
  return adRows().filter((r) => n >= r.lvMin && (r.lvMax < 0 || n <= r.lvMax));
}

export interface AdWelfare {
  /** 广告位 id → 已用次数 */
  used: Record<string, number>;
  /** 累计看过次数（审计用） */
  total: number;
  at: number;
}

export function adWelfareOf(p: PlayerRecord | null): AdWelfare {
  const s = p?.adWelfare;
  if (!s || typeof s !== 'object') return { used: {}, total: 0, at: 0 };
  return {
    used: s.used && typeof s.used === 'object' ? s.used : {},
    total: Math.max(0, Math.trunc(Number(s.total) || 0)),
    at: Math.max(0, Math.trunc(Number(s.at) || 0)),
  };
}

/** 剩余次数（负值夹 0；未登记的广告位按 0）。 */
export function adRemaining(p: PlayerRecord | null, id: string): number {
  const row = adRowOf(id);
  if (!row) return 0;
  // times<0 = 不限次（advertData 里 GGFL10017「签到」补签广告位就是 -1）
  if (row.times < 0) return 0;
  const used = Math.max(0, Math.trunc(Number(adWelfareOf(p).used[row.id]) || 0));
  return Math.max(0, row.times - used);
}

/**
 * batch60：495 的 intValue 语义是「已看次数」，不是「剩余次数」。
 * 证据 client-hot/GuangGaoFuLiView.ts renderRewardItem：
 *   let f=getShowAdNum(i.id);  let t=i.times-f; t<0&&(t=0); h.string=t+"/"+i.times
 *   点击守卫：i.times-f<=0 ? showText("今日观看次数已满") : showAd(...)
 * 若 f=剩余次数：满次时 f=times ⇒ 显示 0/times、点击恒「次数已满」（旧 bug）。
 * 若 f=已看次数：f=0 时显示 times/times、点一次后 (times-1)/times，达上限才拒绝——正是官服交互。
 * 故这里必须返回已用次数（adRemaining 只用于红点/快照，不能用于 495）。 */
export function adUsed(p: PlayerRecord | null, id: string): number {
  const row = adRowOf(id);
  if (!row) return 0;
  return Math.max(0, Math.trunc(Number(adWelfareOf(p).used[row.id]) || 0));
}

export interface AdClaimResult {
  ok: boolean;
  reason?: 'no-player' | 'unknown-id' | 'level' | 'no-reward' | 'exhausted';
  /** 本次要发的奖励（调用侧负责 grantFwItem） */
  items: [string, number][];
  row: AdRow | null;
  remaining: number;
  used: number;
  times: number;
  /** 本次结算的广告位明细（一键广告批量结算时 >1 行） */
  claims: Array<{ id: string; items: [string, number][]; used: number; remaining: number; times: number }>;
}

/**
 * 497 落一次广告使用并返回应发奖励。
 * 语义：广告是白送，但每档广告位一辈子只能领 times 次；超了就不发奖（调用侧回 code -1）。
 * 只有 award=addItem 的广告位由这里发奖；award=dianJin / refHuoZhan / qianDao 的广告位
 * 消耗由各自系统（点金 / 火战 502 刷新 / 签到）记账，这里不重复计数，直接回 no-reward。
 */
export function adClaim(p: PlayerRecord | null, idRaw: unknown, now = Date.now()): AdClaimResult {
  const id = String(idRaw ?? '').trim();
  const row = adRowOf(id);
  const empty = { items: [] as [string, number][], row, remaining: 0, used: 0, times: row?.times ?? 0, claims: [] as AdClaimResult['claims'] };
  if (!p) return { ok: false, reason: 'no-player', ...empty };
  if (!row) return { ok: false, reason: 'unknown-id', ...empty };
  const lv = Math.trunc(Number(p.lv) || 1);
  if (lv < row.lvMin || (row.lvMax >= 0 && lv > row.lvMax)) return { ok: false, reason: 'level', ...empty };
  const cur = adWelfareOf(p);
  const used = Math.max(0, Math.trunc(Number(cur.used[row.id]) || 0));
  // 第 20Q 轮：times<0 = 不限次（旧实现 Math.max(0,-1)=0 ⇒ 第一次就 exhausted，
  //   签到补签广告位 GGFL10017 的 C2S_497 永远 code -1、客户端回调不发 C2S_452）。
  const unlimited = row.times < 0;
  if (!unlimited && used >= row.times) {
    return { ok: false, reason: 'exhausted', items: [], row, remaining: 0, used, times: row.times, claims: [] };
  }
  // 第 20Q 轮：advertData 里 award=dianJin / refHuoZhan / qianDao 的广告位由各自系统发奖
  //   （点金 C2S_472 / 火战 C2S_502 / 签到补签 C2S_452，见 client-hot DianJinDlg/HuozhanDlg/QianDaoView），
  //   497 只负责记一次「看过」并回 code 0 —— 否则客户端 `0==e && showAdCb()` 不成立，
  //   后续 472/502/452 一帧都不会发（v01 04:46 实测 497 GGFL10007 code -1 ⇒ 点金没反应）。
  const selfManaged = row.award !== 'addItem';
  if (!row.items.length && !selfManaged) {
    return { ok: false, reason: 'no-reward', items: [], row, remaining: Math.max(0, row.times - used), used, times: row.times, claims: [] };
  }
  // 非 addItem 档（dianJin/refHuoZhan/qianDao）只是放行闸门：发奖台账在各自系统（472/502/452），
  // 这里不写 p.adWelfare，避免把点金/火战自己的次数上限重复计一次（顾问核实 hzAdCap 双计风险）。
  if (selfManaged) {
    return { ok: true, items: [], row, remaining: Math.max(0, row.times - used), used, times: row.times, claims: [] };
  }
  // batch57：官服「一键广告」点一次即结算全部可领广告位。advertData.isWatchAll=1 的 addItem 位
  // （GGFL10001…10006）随一次 497 各自消耗 1 次并发放对应奖励；某行到 times 上限就跳过。
  // 客户端 GuangGaoFuLiView 每次只发当前点击位的 C2S_497{str:adId}，没有批量协议，
  // 所以「一键全收」只能在服务端把这一次 497 解释为结算全部 watchAll 档。
  const candidateRows = row.isWatchAll
    ? adRows().filter((r) => r.award === 'addItem' && r.isWatchAll && lv >= r.lvMin && (r.lvMax < 0 || lv <= r.lvMax))
    : [row];
  const usedMap: Record<string, number> = { ...cur.used };
  const claims: AdClaimResult['claims'] = [];
  const items: [string, number][] = [];
  for (const r of candidateRows) {
    if (r.id === row.id && used >= r.times && r.times >= 0) continue;
    const before = Math.max(0, Math.trunc(Number(usedMap[r.id]) || 0));
    if (r.times >= 0 && before >= r.times) continue;
    const next = before + 1;
    usedMap[r.id] = next;
    claims.push({ id: r.id, items: r.items, used: next, remaining: r.times < 0 ? 0 : Math.max(0, r.times - next), times: r.times });
    items.push(...r.items);
  }
  if (!claims.length) {
    return { ok: false, reason: 'exhausted', items: [], row, remaining: 0, used, times: row.times, claims: [] };
  }
  p.adWelfare = {
    used: usedMap,
    total: cur.total + 1,
    at: now,
  };
  const mine = claims.find((c) => c.id === row.id);
  return {
    ok: true,
    items,
    row,
    remaining: mine ? mine.remaining : Math.max(0, row.times - used),
    used: mine ? mine.used : used,
    times: row.times,
    claims,
  };
}

/** 台账快照（日志/探针用）：[{id, times, used, remaining}] */
export function adSnapshot(p: PlayerRecord | null): Array<{ id: string; times: number; used: number; remaining: number }> {
  const cur = adWelfareOf(p);
  return adRows().map((r) => {
    const used = Math.max(0, Math.trunc(Number(cur.used[r.id]) || 0));
    return { id: r.id, times: r.times, used, remaining: Math.max(0, r.times - used) };
  });
}
