// 第 189 轮 Batch-B4：14 个 HOT-only C2S 号的纯逻辑模块
//   （1194 / 1361 / 1365 / 1367 / 1369 / 1391 / 1415 / 1447 / 1611 / 1651 / 1698 / 1884 / 1888 / 2032）。
// 本文件只做「请求归一化 / 合法性判定 / 回包形状 / 台账键 / 花费与发放计划」，
// 不碰 store 运行态、不 import index.ts、不写库：真正的落库与推送由 index.ts 的 handler 依计划执行。
// 唯一的 IO 是首次调用时读 server/data/config/<Table>.txt 并缓存（与 gmisc.ts / decompose.ts 同惯例），
// 表缺失时返回 null 而不是抛错（HalfYearTaskData.txt 在本版本货里确实不存在）。
// 每个函数上方的注释写明「客户端发送点 / 客户端读取点」，接线细则见 /workspace/.tmp/r189/impl-b4-wiring.md。
import { readFileSync } from 'node:fs';
import { gmAuctionServerIds, gmParseRewards } from './gmisc.ts';
import { isVirtualItem, purseOf } from '../shop/shop.ts';

// 第 189 轮 Batch-B4：配置表分隔符是反引号 U+0060，行尾 CRLF（与 gmisc.ts / decompose.ts 一致）。
const SEP = '\u0060';
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface B4Table {
  head: string[];
  data: string[][];
}

/** 行 0 表头、行 1 类型、数据从行 2 起，空行丢弃。 */
function readTable(name: string): B4Table {
  const txt = readFileSync(new URL(name, CONFIG_DIR), 'utf8').replace(/\r\n/g, '\n');
  const lines = txt.split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const data: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    data.push(line.split(SEP));
  }
  return { head, data };
}

function colIndex(head: string[], name: string): number {
  return head.findIndex((h) => h.toLowerCase() === name.toLowerCase());
}

/** 按表头名取列；表头里没有该列时返回 default。 */
function cell(t: B4Table, row: string[], name: string, dft = ''): string {
  const i = t.head.length ? colIndex(t.head, name) : -1;
  if (i < 0) return dft;
  const v = row[i];
  return v === undefined || v === null ? dft : String(v).trim();
}

function toInt(v: unknown, dft = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : dft;
  // 第 189 轮 Batch-B4：null/undefined/空串必须落到 dft（Number('') 是 0，会把「缺失」误判成合法 0）。
  if (v === null || v === undefined) return dft;
  const s = String(v).trim();
  if (s === '') return dft;
  const n = Number(s);
  return Number.isFinite(n) ? Math.trunc(n) : dft;
}

function txt(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/**
 * 归一化「表参数」：
 *   undefined -> 读真实配置文件（失败返回 null）
 *   null      -> 显式表示「表不存在」
 *   B4Table / string[][] -> 直接使用（单测注入用；string[][] 需自带 head 才可按列名取字段）
 */
function asTable(rows: unknown, name: string): B4Table | null {
  if (rows === null) return null;
  if (Array.isArray(rows)) return { head: [], data: rows as string[][] };
  if (rows && typeof rows === 'object') {
    const t = rows as B4Table;
    if (Array.isArray(t.data)) return { head: Array.isArray(t.head) ? t.head : [], data: t.data };
  }
  if (rows !== undefined) return null;
  try {
    return readTable(name);
  } catch {
    return null;
  }
}

// ── 计划结果：接线层照着执行，本模块不直接动 store ─────────────────────────
export interface B4Spend {
  /** 道具 tempId；'money' / 'gold' 是本模块对两种货币钱包的保留标记。 */
  tempId: string;
  count: number;
}

export interface B4Grant {
  tempId: string;
  count: number;
  uuid: string;
}

export interface B4Result {
  ok: boolean;
  /** 回执码：0 成功，-1 失败（接线时直接 ackCode(ctx, id, code, uuid)）。 */
  code: number;
  /** 失败原因，只用于日志与单测，不进回包。 */
  reason?: string;
  /** 回包 body（IntMsg / IdMsg / IntStrMsg / Int2Msg / TanBaoInfo / Int4StrMsg …）；无 resp 的号不给。 */
  payload?: any;
  /** 需要写进 p.* 台账的键值（字符串键，值为计数或标记）。 */
  ledger?: Record<string, number>;
  /** 需要从背包/钱包扣掉的量。 */
  spend?: B4Spend[];
  /** 需要发放的奖励。 */
  grants?: B4Grant[];
  /** 需要直接覆盖到 p.* 的结构化字段（如 tbcFirstCharge / tanbao 状态）。 */
  state?: Record<string, unknown>;
  /** 需要从 p.* 上删除的字段名（如 preHurt 标记）。 */
  clear?: string[];
  /** 附带布尔标记，便于单测与日志。 */
  flags?: Record<string, boolean>;
  /** 需要原样转发出去的推送（1651 复用 lunzhi 的 65x）。 */
  pushes?: Array<{ id: number; body: unknown }>;
}

function okRes(extra: Partial<B4Result> = {}): B4Result {
  return { ok: true, code: 0, ...extra };
}

function failRes(reason: string, extra: Partial<B4Result> = {}): B4Result {
  return { ok: false, code: -1, reason, ...extra };
}

export interface B4BagItem {
  tempId: string;
  count: number;
}

export interface B4PlayerView {
  items?: B4BagItem[];
  money?: number;
  gold?: number;
}

/** 背包里某 tempId 的总数量（与 index.ts 的 countItem 同语义，这里不 import index.ts）。 */
export function b4CountItem(p: B4PlayerView | null | undefined, tempId: string): number {
  const list = Array.isArray(p?.items) ? (p as any).items as B4BagItem[] : [];
  return list.filter((i) => i && i.tempId === tempId).reduce((n, i) => n + toInt(i.count, 0), 0);
}

// ── 1194 IntMsg{it} -> CorssServerIdsRes{serverIds:IdsMsg{strs}, type} ─────
// 客户端发送点：client-hot/ShowKFServerDlg.ts refresh(t) -> sendMsgCallBack(C2S_1194, {it:t})，
//   调用者传入的 it：0 拍卖行 / 1 竞技场 / 3 公会魔塔·终极 BOSS / 4 前线排行 / 5 聊天 / 6 公会矿洞。
// 客户端读取点：回调里 `t.serverIds.strs` 逐条 `s.match(/s(\d+)/)` 排序，再 `onGetServerName(r)`
//   ⇒ strs 必须非空、且每条都形如 sN，否则 parseInt(null) 当场抛 TypeError。
export const B4_KF_TYPES: readonly number[] = [0, 1, 3, 4, 5, 6];

export function b4KfTypeValid(it: unknown): boolean {
  return B4_KF_TYPES.includes(toInt(it, -1));
}

export function b4CorssServerIdsRes(serverInfo: unknown, it: unknown): B4Result {
  // serverInfo 既接受 guildwar.gwServerPayload().serverInfo（[{serverId:'s1'},…]），
  // 也接受整包 {serverInfo:[…]} 或裸的 ['s1','s2']，方便接线层与单测共用。
  let list: unknown = serverInfo;
  if (list && typeof list === 'object' && !Array.isArray(list)) list = (list as any).serverInfo;
  const ids: string[] = [];
  for (const v of Array.isArray(list) ? list : []) {
    if (typeof v === 'string') ids.push(v);
    else if (v && typeof v === 'object') ids.push(txt((v as any).serverId));
  }
  return okRes({
    payload: { serverIds: { strs: gmAuctionServerIds(ids) }, type: toInt(it, 0) },
    flags: { knownType: b4KfTypeValid(it) },
  });
}

// ── 1361 IntMsg{it=race} -> IntMsg{it} ────────────────────────────────────
// 客户端发送点：client-hot/RaceChangeTipDlg.ts -> sendMsgCallBack(C2S_1361, {it:this.changeRace})，
//   回调只看 code：0 就 showText(SCRIPTFANYI001824) + closeDlg + 切场景；
//   花费用的是本地 checkItemEnough(RACE_CHANGE='I0020109')，所以服务端不重复扣道具，只记台账。
export const B4_RACE_MAX = 999;

export function b4RaceChange(it: unknown, used: Record<string, number> | null = null): B4Result {
  const race = toInt(it, 0);
  if (race <= 0 || race > B4_RACE_MAX) return failRes('bad-race');
  const key = '1361|' + race;
  return okRes({
    payload: { it: race },
    ledger: { [key]: (used?.[key] ?? 0) + 1 },
  });
}

// ── 1365 Int2Msg{it1,it2} -> Int2Msg{it1,it2} ─────────────────────────────
// 客户端发送点：client-hot/PlatQqDaTingDlgUI.ts 两处
//   `{it1:this.data.type}` 与 `{it1:this.data.type, it2:i.completeConditionPar}`；
//   回调 (code, …) 只看 0==code 就 sendPbMsg(C2S_1364) ⇒ 回包载荷不被读取，回显只为保守一致。
export function b4PlatQqDaTing(d: any): B4Result {
  const it1 = toInt(d?.it1, 0);
  const it2 = toInt(d?.it2, 0);
  if (it1 <= 0 || it1 > B4_RACE_MAX) return failRes('bad-it1');
  if (it2 < 0 || it2 > 999999) return failRes('bad-it2');
  return okRes({ payload: { it1, it2 }, ledger: { ['1365|' + it1 + '|' + it2]: 1 } });
}

// ── 1367 IdMsg{str} -> IdMsg{str} ─────────────────────────────────────────
// 客户端发送点：client-hot/PlatQqWanKaDlgUI.ts `sendMsgCallBack(C2S_1367, {str:i.id})`，
//   条件 1==i.btnstatus，回调只看 code：0 就 sendPbMsg(C2S_1366) 刷列表。
export function b4PlatQqWanKa(d: any): B4Result {
  const id = txt(d?.str);
  if (!id) return failRes('no-id');
  if (id.length > 64) return failRes('id-too-long');
  return okRes({ payload: { str: id }, ledger: { ['1367|' + id]: 1 } });
}

// ── 1369 IntMsg{it} -> IntMsg{it} ─────────────────────────────────────────
// 客户端发送点：client-hot/DaTingSanDuan.ts `let t=w.isMobileGame?1:0; 1!=t && sendMsgCallBack(C2S_1369,{it:t})`
//   ⇒ 桌面端发 it=0（手机端按钮不可达）。
// 客户端读取点：回调 `0==code && (D.playerData.sanduan_status = t.it)`，updatePanel 里
//   `2!=sanduan_status` 才可点、`1==sanduan_status` 显示红点、label 用 SCRIPTFANYI000518(=已领)；
//   登录帧 S2C_1368 写同一字段 ⇒ 领取成功必须回 it=2（不是回显入参 0）。
export const B4_SANDUAN_DONE = 2;

export function b4SanDuanClaim(d: any, done = false): B4Result {
  const it = toInt(d?.it, -1);
  if (it !== 0 && it !== 1) return failRes('bad-it');
  if (done) return failRes('claimed');
  return okRes({ payload: { it: B4_SANDUAN_DONE }, ledger: { '1369|claim': 1 } });
}

// ── 1391 IdMsg{str} -> （无 resp） ────────────────────────────────────────
// 客户端发送点：client-hot/PlotMainUI.ts `sendMsgCallBack(C2S_1391, {str:'jq1001'})`，
//   回调 `0==code && (this.isBattle=!0, player.getData().setValue(net_dead,false), …)` ⇒ 纯 code 驱动。
// 注：PoltData.txt 共 19 行、id 从 10000 起，没有 jq1001 行 ⇒ 不做表校验，只校验非空。
export function b4PlotBattleEnter(d: any): B4Result {
  const str = txt(d?.str);
  if (!str) return failRes('no-str');
  if (str.length > 64) return failRes('str-too-long');
  return okRes({ ledger: { ['1391|' + str]: 1 } });
}

// ── 1415 IdMsg{str=mapId} -> （无 resp） ──────────────────────────────────
// 客户端发送点：client-hot/GuildMoTaPreHurtDlg.ts onQuit 发 `{str:playerData.curMapId}` 后关面板；
//   该面板由 S2C_1412 打开（GuildMoTaManager.dealMsg_1412(code,data) 里 `0==code && showDlg(...)`）。
// 服务端现状：index.ts / mota.ts / guild.ts / store.ts 里既没有 1412 handler 也没有 preHurt 字段
//   ⇒ 只能「有标记就清、没标记也 ack 0」，不做伤害结算。
export function b4MotaPreHurtQuit(mark: unknown): B4Result {
  const cleared = !!mark;
  return okRes({
    clear: cleared ? ['preHurt'] : [],
    ledger: { '1415|quit': 1 },
    flags: { cleared },
  });
}

// ── 1447 IntStrMsg{intValue=循环标记, strValue=礼包 id} -> IntStrMsg ──────
// 客户端发送点：client-hot/ElevenGiftDlg.ts `2==this.type` 分支
//   `let t = null==a.whetherCirculate ? 0 : 1; sendMsg(T.C2S_1447, {intValue:t, strValue:i.id})`
//   （sendMsg 无回调 ⇒ 载荷不被消费，但 proto 里 1447 有 IntStrMsg resp，按回显最保守）。
// 表：ElevenGift3Data.txt 17 行，列 id|finishCondition|finishConditionPars|whetherCirculate|awards|describe，
//   awards 形如 `I0030056,1;I0020102,20;10004,10`，由 gmisc.gmParseRewards 解析。
export interface B4ElevenGift {
  id: string;
  awards: string;
  circulate: boolean;
  grants: B4Grant[];
}

export function b4ElevenGiftRow(id: unknown, rows?: unknown): B4ElevenGift | null {
  const t = asTable(rows, 'ElevenGift3Data.txt');
  if (!t) return null;
  const want = txt(id);
  if (!want) return null;
  const row = t.data.find((r) => cell(t, r, 'id') === want);
  if (!row) return null;
  const awards = cell(t, row, 'awards');
  return {
    id: want,
    awards,
    circulate: cell(t, row, 'whetherCirculate') !== '',
    grants: gmParseRewards(awards).map((g) => ({ tempId: g.tempId, count: g.count, uuid: '' })),
  };
}

export function b4ElevenGiftClaim(d: any, rows?: unknown, claimed = false): B4Result {
  const id = txt(d?.strValue);
  if (!id) return failRes('no-id');
  const intValue = toInt(d?.intValue, 0);
  if (intValue !== 0 && intValue !== 1) return failRes('bad-flag');
  const row = b4ElevenGiftRow(id, rows);
  if (!row) return failRes('no-row');
  if (claimed) return failRes('claimed');
  return okRes({
    payload: { intValue, strValue: id },
    grants: row.grants,
    ledger: { ['1447|' + id]: 1 },
    flags: { circulate: row.circulate },
  });
}

// ── 1611 IntStrMsg -> （无 resp） ─────────────────────────────────────────
// 客户端发送点：client-hot/TbcShouChongDlg.ts
//   `sendMsgCallBack(C2S_1611, {intValue:e, strValue:i.str}, ((t,n,a,o)=>{0==o&&(onSetTbcShouChongStatus(e,i.str), showRewardPanel(n), refresh())}), e, d)`
//   —— sendMsgCallBack 把 args 前置，所以 n 是本地奖励串 d、o 才是 code ⇒ 服务端只需 ack。
// msgmap 里 1611 无 resp（hot 也没有），因此本函数不给 payload，只落「首充已领」标记。
export function b4TbcFirstCharge(d: any, now = Date.now()): B4Result {
  const intValue = toInt(d?.intValue, -1);
  const key = txt(d?.strValue);
  if (!key) return failRes('no-key');
  if (intValue < 0) return failRes('bad-intValue');
  return okRes({
    ledger: { ['1611|' + intValue + '|' + key]: 1 },
    state: { tbcFirstCharge: { key, at: now } },
  });
}

// ── 1651 IntStrMsg{intValue=kind 1..7, strValue=id} -> IntStrMsg ─────────
// 客户端发送点：client-hot/TbcLunZhiDlg.ts 实测 kind 用到 1..7：
//   1 FULI_BUJI / 2 FULI_LIBAO（currPrice>0 时走充值，不走这里）/ 3 MUBIAO_ZERO / 4 MUBIAO_SECOND /
//   5 LEIJI_XIAOFEI / 6 LEIJI_ZANZHU / 7 LAODAIXIN；3-6 还要求 2==i.status。
//   全部 sendMsg 无回调 ⇒ 载荷不被消费，回显 intValue/strValue 即可。
// 真正的判定/扣费/发奖由接线层调 lunzhi.lzClaim(p, kind, id)（第 184 轮已实现，含 65x 推送）。
export const B4_LZ_KINDS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

export function b4TbcLunZhi(d: any): B4Result {
  const kind = toInt(d?.intValue, 0);
  const id = txt(d?.strValue);
  if (!B4_LZ_KINDS.includes(kind)) return failRes('bad-kind');
  if (!id) return failRes('no-id');
  return okRes({ payload: { intValue: kind, strValue: id } });
}

// ── 1698 （无 req）-> IntMsg{it} ──────────────────────────────────────────
// 客户端发送点：client-hot/MTLuanRuDlg.ts `sendMsgCallBack(C2S_1698, null, (t,n)=>{…})`
//   —— bodyless，回调把 **回包** 当 t 直读 `t.it`，与本地阈值
//   `MotaManager.onGetCostValue('luanRuJiangLi')`（=MTConstData.luanRuJiangLi，表内 50）比较上色。
// 语义：it = 本公会当前已累计的乱入奖励量（封顶阈值）。服务端没有「乱入奖励」独立字段，
//   最接近的真实状态是 mota 的 kills（MotaState.kills: Map<monsterId, 击杀数>）之和，
//   因此 it = min(50, Σkills)；拿不到公会对局状态（motaStateOf 返回 null）时 it=0。
export function b4MotaLuanRuKills(st: unknown): number {
  const kills = (st as any)?.kills;
  let sum = 0;
  if (kills instanceof Map) for (const v of kills.values()) sum += toInt(v, 0);
  else if (kills && typeof kills === 'object') for (const k of Object.keys(kills)) sum += toInt((kills as any)[k], 0);
  return Math.max(0, sum);
}

let _mtConst: B4Table | null | undefined;
function mtConstTable(): B4Table | null {
  if (_mtConst === undefined) _mtConst = asTable(undefined, 'MTConstData.txt');
  return _mtConst;
}

export function b4MtConstStr(key: string, dft = ''): string {
  const t = mtConstTable();
  if (!t) return dft;
  const row = t.data.find((r) => String(r[0] ?? '').trim() === key);
  return row ? String(row[1] ?? '').trim() : dft;
}

/** MTConstData.luanRuJiangLi（全项目唯一 luanRu 常量；缺表时按 50）。 */
export function b4MotaLuanRuCap(): number {
  return toInt(b4MtConstStr('luanRuJiangLi', '50'), 50);
}

export function b4MotaLuanRuAmount(st: unknown, capRaw?: unknown): B4Result {
  const cap = Math.max(0, capRaw === undefined ? b4MotaLuanRuCap() : toInt(capRaw, 0));
  const kills = b4MotaLuanRuKills(st);
  const it = Math.min(cap, kills);
  return okRes({ payload: { it }, flags: { hasState: !!st } });
}

// ── 1884 IntMsg{it=1|10} -> TanBaoInfo ───────────────────────────────────
// 客户端发送点：client-hot/HalfYearXunBaoDlg.ts button_one -> onSendXunBaoMsg(1)、button_ten -> (10)，
//   函数体 `B.sendMsg(C2S_1884, {it:t})`（无回调）；面板刷新走 C2S_1883。
// 客户端读取点：S2C_1884 监听 showRewadr(code,data)：`nodeSkip.active && (showDlg(LabourDayShowRewardView, e.items), sendMsg(C2S_1883))`
//   ⇒ items 就是本次抽到的奖励；S2C_1883 走 updateView：tanBaoLunCi / tanBaoCount /
//   tanBaoJiangChi（每项 intValue=HalfYearXunBaoData.id、strValue=nowCount）/ tanBaoSumCount，
//   并且 HalfYearTBItem.initInfo 里 `e.treasureType` 未判空 ⇒ tanBaoLunCi 必须命中
//   HalfYearJackpotData.roundNum，否则客户端当场 TypeError。
// 表：HalfYearXunBaoData.txt 91 行（id|treasureType|reward|changeCount|weight|chanceTxt|verNum，
//   treasureType∈{1,2}、verNum∈{0,1}、reward 形如 `I0030025,10`、weight 即权重）；
//   HalfYearJackpotData.txt 101 行（roundNum 连续 1..99|treasureType|changeDrawNum|specificReward）；
//   HalfYearConstData.txt 的 xunBaoCost=`I0120046,1` / xunBaoCost10=`I0120046,10`。
// 未定的语义（接线说明里标 pending，不硬造）：轮次推进（lunCi 何时 +1）、nowCount 何时消费归零、
//   chanceTxt 的作用 —— 本模块只按 weight 抽、nowCount 只累加、lunCi 保持当前值。
export interface B4TanBaoState {
  lunCi: number;
  count: number;
  sumCount: number;
  nowCount: Record<string, number>;
}

export function b4TanBaoStateOf(raw: unknown): B4TanBaoState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as any;
  const nowCount: Record<string, number> = {};
  if (r.nowCount && typeof r.nowCount === 'object') {
    for (const k of Object.keys(r.nowCount)) nowCount[String(k)] = Math.max(0, toInt(r.nowCount[k], 0));
  }
  return {
    lunCi: Math.max(1, toInt(r.lunCi, 1)),
    count: Math.max(0, toInt(r.count, 0)),
    sumCount: Math.max(0, toInt(r.sumCount, 0)),
    nowCount,
  };
}

let _hyConst: B4Table | null | undefined;
function hyConstTable(): B4Table | null {
  if (_hyConst === undefined) _hyConst = asTable(undefined, 'HalfYearConstData.txt');
  return _hyConst;
}

/** HalfYearConstData 是 key/value 两列（xunBaoCost / xunBaoCost10 / mostMaximum …）。 */
export function b4HyConstStr(key: string, dft = ''): string {
  const t = hyConstTable();
  if (!t) return dft;
  const row = t.data.find((r) => String(r[0] ?? '').trim() === key);
  return row ? String(row[1] ?? '').trim() : dft;
}

export function b4TanBaoRows(rows?: unknown): B4Table | null {
  return asTable(rows, 'HalfYearXunBaoData.txt');
}

export function b4JackpotRows(rows?: unknown): B4Table | null {
  return asTable(rows, 'HalfYearJackpotData.txt');
}

/** TanBaoInfo 快照：tanBaoJiangChi 覆盖全表行（客户端按 id 找下标写 nowCount，找不到会跳过）。 */
export function b4TanBaoInfo(st: B4TanBaoState, grants: B4Grant[] = [], rows?: unknown): Record<string, unknown> {
  const t = b4TanBaoRows(rows);
  // intValue 必须是数字：proto 是 int32，客户端 `intValue==HalfYearXunBaoData.id`（宽松比较）也能命中。
  const jiangChi: Array<{ intValue: number; strValue: string }> = [];
  if (t) {
    for (const r of t.data) {
      const id = cell(t, r, 'id');
      const numId = Number(id);
      if (!id || !Number.isFinite(numId)) continue;
      jiangChi.push({ intValue: numId, strValue: String(st.nowCount[id] ?? 0) });
    }
  }
  return {
    tanBaoLunCi: st.lunCi,
    tanBaoCount: st.count,
    tanBaoSumCount: st.sumCount,
    tanBaoJiangChi: jiangChi,
    items: grants.map((g) => ({ tempId: g.tempId, uuid: g.uuid ?? '', count: g.count })),
  };
}

function pickWeighted<T extends { weight: number }>(pool: T[], rng: () => number): T | null {
  if (!pool.length) return null;
  let total = 0;
  for (const p of pool) total += Math.max(1, p.weight);
  let roll = rng() * total;
  for (const p of pool) {
    roll -= Math.max(1, p.weight);
    if (roll < 0) return p;
  }
  return pool[pool.length - 1] ?? null;
}

export interface B4XunBaoRow {
  id: string;
  treasureType: number;
  reward: string;
  changeCount: number;
  weight: number;
  verNum: number;
}

export function b4XunBaoRowList(rows?: unknown): B4XunBaoRow[] {
  const t = b4TanBaoRows(rows);
  if (!t) return [];
  const out: B4XunBaoRow[] = [];
  for (const r of t.data) {
    const id = cell(t, r, 'id');
    if (!id) continue;
    out.push({
      id,
      treasureType: toInt(cell(t, r, 'treasureType', '0'), 0),
      reward: cell(t, r, 'reward'),
      changeCount: toInt(cell(t, r, 'changeCount', '-1'), -1),
      weight: Math.max(1, toInt(cell(t, r, 'weight', '1'), 1)),
      verNum: toInt(cell(t, r, 'verNum', '0'), 0),
    });
  }
  return out;
}

export function b4TanBaoDraw(
  d: any,
  stateRaw: unknown,
  opts: { player?: B4PlayerView | null; rng?: () => number; xunBao?: unknown; jackpot?: unknown } = {},
): B4Result {
  const st = b4TanBaoStateOf(stateRaw);
  const it = toInt(d?.it, 1);
  const draws = it === 10 ? 10 : 1;

  const jt = b4JackpotRows(opts.jackpot);
  const rounds: Array<{ roundNum: number; treasureType: number; changeDrawNum: number }> = [];
  if (jt) {
    for (const r of jt.data) {
      const roundNum = toInt(cell(jt, r, 'roundNum', '0'), 0);
      if (roundNum <= 0) continue;
      rounds.push({
        roundNum,
        treasureType: toInt(cell(jt, r, 'treasureType', '1'), 1),
        changeDrawNum: toInt(cell(jt, r, 'changeDrawNum', '1'), 1),
      });
    }
  }
  const cur = rounds.find((x) => x.roundNum === st.lunCi) ?? rounds[0] ?? { roundNum: 1, treasureType: 1, changeDrawNum: 1 };

  const all = b4XunBaoRowList(opts.xunBao);
  if (!all.length) return failRes('no-pool');
  const tt = cur.treasureType || 1;
  let pool = all.filter((r) => r.treasureType === tt);
  if (!pool.length) pool = all;

  const costRaw = b4HyConstStr(draws === 10 ? 'xunBaoCost10' : 'xunBaoCost');
  const cost: B4Spend[] = gmParseRewards(costRaw).map((g) => ({ tempId: g.tempId, count: g.count }));
  if (opts.player !== undefined) {
    for (const c of cost) {
      if (b4CountItem(opts.player, c.tempId) < c.count) return failRes('no-cost');
    }
  }

  const rng = opts.rng ?? Math.random;
  const grants: B4Grant[] = [];
  const nowCount: Record<string, number> = { ...st.nowCount };
  for (let i = 0; i < draws; i++) {
    const row = pickWeighted(pool, rng);
    if (!row) return failRes('no-pool');
    for (const g of gmParseRewards(row.reward)) grants.push({ tempId: g.tempId, count: g.count, uuid: '' });
    nowCount[row.id] = (nowCount[row.id] ?? 0) + 1;
  }
  const next: B4TanBaoState = { lunCi: cur.roundNum, count: st.count + draws, sumCount: st.sumCount + draws, nowCount };
  const ledger: Record<string, number> = {
    '1884|lunCi': next.lunCi,
    '1884|count': next.count,
    '1884|sumCount': next.sumCount,
  };
  for (const id of Object.keys(nowCount)) ledger['1884|nowCount|' + id] = nowCount[id];

  return okRes({
    payload: b4TanBaoInfo(next, grants, opts.xunBao),
    spend: cost,
    grants,
    ledger,
    state: { tanbao: next },
    flags: { ten: draws === 10 },
  });
}

// ── 1888 IntStrMsg{intValue=type 1..3, strValue=taskId} -> RobotAccepttask ─
// 客户端发送点：client-hot/HalfYearTaskItem.ts onClickHandler，仅 `2==this._data.status` 时
//   `sendMsgCallBack(C2S_1888, {intValue:tempData.type, strValue:this._data.id})`；
//   回调只看 code：0 就用本地 tempData.awards 弹奖励面板并 `sendMsg(C2S_1887)` 刷列表 ⇒ 回包载荷不被消费。
// 表缺：client ConfigManager 有 `HalfYearTaskData` 映射，但 server/data/config 里没有
//   HalfYearTaskData.txt（本版本货里 HalfYear* 只有 Banner/CangPin/CangPinReward/Const/Exchange/Gift1/
//   Gift2/Gift3/Jackpot/Pass/PrizeChance/SignedAward/Signed/XunBao/ZhuanPan/ZhuanPanPrize/ZuoJi）
//   ⇒ 只能在「表存在时」校验 id 与发奖，缺表时只做形状校验 + 台账，不硬造奖励。
export function b4HalfYearTaskTable(rows?: unknown): B4Table | null {
  return asTable(rows, 'HalfYearTaskData.txt');
}

export const B4_HY_TASK_DONE = 3;

export function b4HalfYearTaskClaim(d: any, rows?: unknown, claimed = false): B4Result {
  const type = toInt(d?.intValue, 0);
  const id = txt(d?.strValue);
  if (type < 1 || type > 3) return failRes('bad-type');
  if (!id) return failRes('no-id');
  if (claimed) return failRes('claimed');
  const t = b4HalfYearTaskTable(rows);
  let grants: B4Grant[] = [];
  if (t) {
    const row = t.data.find((r) => cell(t, r, 'id') === id);
    if (!row) return failRes('no-row');
    grants = gmParseRewards(cell(t, row, 'awards')).map((g) => ({ tempId: g.tempId, count: g.count, uuid: '' }));
  }
  return okRes({
    payload: { robotTask: [{ id, status: B4_HY_TASK_DONE, list: [] }] },
    grants,
    ledger: { ['1888|' + type + '|' + id]: 1 },
    flags: { tablePresent: !!t },
  });
}

// ── 2032 SImap{key=shopId, value=count} -> Int4StrMsg ────────────────────
// 客户端发送点：client-hot/DiJingBuyDlg.ts btnBuy
//   `sendMsgCallBack(C2S_2032, {key:this.shopId, value:Math.max(this.count,1)}, (t,i)=>{0==i && …})`；
//   回调只用本地 `getData(DiJingShopData, this.shopId)` 拼 {tempId:itemShowId, count:itemCount*count}
//   弹奖励面板 ⇒ 回包载荷不被读取，但 shopId 必须是表里的行，否则客户端取 undefined 崩。
// 表：DiJingShopData.txt 37 行，列 shopId|itemId|itemShowId|itemCount|itemName|moneyType|currPrice|
//   maxBuyCount|index|personLimitMaxCount|monthLimitMaxCount|WeekLimitMaxCount|lifeMaxCount|buylv|isShare2|verNum；
//   moneyType 分布 10063×35 / 10003×1（10001/10002 钻石、10003/10004 金币走 purseOf，其余数字 id 按道具结算）。
export interface B4DiJingRow {
  shopId: string;
  itemId: string;
  itemShowId: string;
  itemCount: number;
  moneyType: number;
  currPrice: number;
  maxBuyCount: number;
  personLimitMaxCount: number;
  monthLimitMaxCount: number;
  weekLimitMaxCount: number;
  lifeMaxCount: number;
}

export function b4DiJingRows(rows?: unknown): B4Table | null {
  return asTable(rows, 'DiJingShopData.txt');
}

export function b4DiJingRow(shopId: unknown, rows?: unknown): B4DiJingRow | null {
  const t = b4DiJingRows(rows);
  if (!t) return null;
  const want = txt(shopId);
  if (!want) return null;
  const r = t.data.find((x) => cell(t, x, 'shopId') === want);
  if (!r) return null;
  return {
    shopId: want,
    itemId: cell(t, r, 'itemId'),
    itemShowId: cell(t, r, 'itemShowId'),
    itemCount: toInt(cell(t, r, 'itemCount', '1'), 1),
    moneyType: toInt(cell(t, r, 'moneyType', '0'), 0),
    currPrice: toInt(cell(t, r, 'currPrice', '0'), 0),
    maxBuyCount: toInt(cell(t, r, 'maxBuyCount', '-1'), -1),
    personLimitMaxCount: toInt(cell(t, r, 'personLimitMaxCount', '-1'), -1),
    monthLimitMaxCount: toInt(cell(t, r, 'monthLimitMaxCount', '-1'), -1),
    weekLimitMaxCount: toInt(cell(t, r, 'WeekLimitMaxCount', '-1'), -1),
    lifeMaxCount: toInt(cell(t, r, 'lifeMaxCount', '-1'), -1),
  };
}

export function b4DiJingBuy(
  d: any,
  player: B4PlayerView | null | undefined = undefined,
  bought: Record<string, number> | null = null,
  rows?: unknown,
): B4Result {
  const shopId = txt(d?.key);
  if (!shopId) return failRes('no-shop');
  const want = Math.max(1, toInt(d?.value, 1));
  if (want > 999) return failRes('bad-count');
  const row = b4DiJingRow(shopId, rows);
  if (!row) return failRes('no-row');

  const boughtN = Math.max(0, toInt(bought?.[shopId], 0));
  const limits = [row.maxBuyCount, row.personLimitMaxCount, row.lifeMaxCount, row.weekLimitMaxCount].filter((n) => n >= 0);
  const remain = limits.length ? Math.min(...limits.map((l) => l - boughtN)) : -1;
  if (remain >= 0 && remain < want) return failRes('over-limit');

  const total = row.currPrice * want;
  const spend: B4Spend[] = [];
  const purse = purseOf(row.moneyType);
  if (purse) {
    const have = purse === 'gold' ? toInt(player?.gold, 0) : toInt(player?.money, 0);
    if (have < total) return failRes('no-money');
    spend.push({ tempId: purse, count: total });
  } else if (isVirtualItem(String(row.moneyType))) {
    const have = b4CountItem(player, String(row.moneyType));
    if (have < total) return failRes('no-money');
    spend.push({ tempId: String(row.moneyType), count: total });
  } else {
    return failRes('bad-currency');
  }

  const grants: B4Grant[] = [];
  const tempId = row.itemShowId || row.itemId;
  if (tempId) grants.push({ tempId, count: row.itemCount * want, uuid: '' });

  return okRes({
    payload: {
      intValue: want,
      intValue2: remain < 0 ? -1 : remain - want,
      intValue3: 0,
      intValue4: 0,
      strValue: shopId,
    },
    spend,
    grants,
    ledger: { ['dijingshop|' + shopId]: boughtN + want },
  });
}
