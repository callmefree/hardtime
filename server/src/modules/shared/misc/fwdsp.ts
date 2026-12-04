/**
 * 第 189 轮 Batch-B3c：HOT 专有 991 / 992 / 1061 / 1131 / 1132 的纯逻辑模块
 *
 * 两张 msgmap 的实测差异（2026-11-19 复查 proto/msgmap.json 与 proto/hot/msgmap.json）：
 *   991  OLD 无 req / 无 resp   HOT req IntStrMsg{intValue,strValue}    → resp 无
 *   992  OLD 无 req / 无 resp   HOT req IntStrMsg                       → resp RobotAccepttask
 *   1061 OLD 无 req / 无 resp   HOT req IdMsg{str}                      → resp IdMsg{str}
 *   1131 OLD 无 req / 无 resp   HOT req 空包（ClientReq 无字段）        → resp IntStrMsgList
 *   1132 OLD 无 req / 无 resp   HOT req IdMsg{str}                      → resp 无
 * 五个 id 在两个 OLD 表里连类型都没有，所以接线必须先判 isHot()（proto.ts:16），
 * 否则 encodeResp 找不到类型会直接抛（991/1132 无 resp 类型，只能走 ackCode：
 * index.ts:12917 ackCode(ctx, msgId, code, uuid) → code===0 ? ctx.ack : ctx.push(id,null,code)）。
 *
 * 客户端契约（全部来自 client-hot，行号为 grep 命中位置附近）：
 *  - 991 FuWenChooseSureDlg.ts: 确认框发 {strValue:奖池id, intValue:职业(0..9)}，
 *    回调只判 code==0 → 关框 + 重发 C2S_981（FuwenCallDlg.refresh 拿 jcVocationType）。无 S2C_991 消费者。
 *  - 992 FuWenFuliDlg.ts: 福利页发 {strValue:奖池id, intValue:职业}，S2C_992 走 getRewardFuli(code,e)：
 *    code==0 && e 才 onSortArray(e.robotTask)+setData(e.robotTask)；排序键 status {2:1,1:2,3:3} 再 id 升序。
 *    renderDrawItem 读 FuWenFuliData[id] 的 describe/awards/finishConditionPars，进度取 list[0].it2，
 *    status 1=进行中(btn_wwc) / 2=可领取(btn_get) / 3=已领取(huodong_ysq)，领取走 C2S_997{str:id}。
 *  - 1061 DaoShiDlgUI.ts: 三个发送点都用 DaoShiRenWuData.id（CJ000xx），每次都是"某一行"而不是开关：
 *    身份按钮发 filterByAffiliation(rows,1)[0].id（group=1 身份行，sendMsgCallBack，code==0 弹 DaoShiRewardDlg）、
 *    称号按钮发 filterByAffiliation(rows,2)[0].id（group=2 奖励行）、任务行"可领取"按钮发该行 id（group=3 任务行）。
 *    进度显示读 task.status 与 task.list[0].it2（DaoShiDlgUI renderItem）。
 *  - 1131 SetDlg.ts: 邀请按钮发空包 C2S_1131，回调 code==0 把 IntStrMsgList 存进 YaoQingManager.infoData 再弹 YaoQingDlg。
 *    YaoQingDlg.msgMap 直接读 infoData.list（**必须是数组**，null/undefined 会抛），逐行按序号取
 *    ConstantData.yaoqingmaRecharnge[序号] 当金额；YaoQingItem.init 用 intValue 切三态
 *    （0=未开始 type_1 / 1=进行中 type_2 且只有这一态显示复制按钮 / 2=已完成 type_3），txt_yqm 显示 strValue。
 *  - 1132 CreateRoleDlg.ts: 创角页发 {str:邀请码}，回调 0=成功收框、-4=SCRIPTFANYI001357、10600=SCRIPTFANYI001358
 *    （ErrorData e_yaoqingma=10600「邀请码已失效」）。无 S2C_1132 消费者 → ackCode。
 *
 * 载荷不变量（defaults:false，见 proto.ts:95 toObject，0/undefined 字段会被整键丢弃）：
 *  1. 992 每行的 list 必须**至少 1 个元素**：客户端写的是 i.list.length>0 ? i.list[0].it2 : 0，
 *     但 renderDrawItem 里 d.finishConditionPars 比较用的就是它，空 repeated 解成 undefined 会抛。
 *  2. 进度为 0 时 it2 会被丢弃，客户端把 undefined 拼进 describe（显示 "undefined/10"）——纯文案瑕疵，
 *     换成空 list 会直接抛，所以这里宁可发 it2=0 让它被丢。
 *  3. 1131 的 list 同理不能是 null；行数按 ConstantData.yaoqingmaRecharnge 的档位数（当前 5 档）。
 *  4. 整型字段一律 number（IntStrMsg.intValue / Int2Msg.it1,it2 / Accepttask.status 都是 int32）。
 *
 * 与客户端一致的规则：
 *  - 991 只接受 open=='1' 的奖池（FuWenChouQuData 第 4 行是福利池，open/chouType 都为空），
 *    且所选职业必须落在该池的 vocation 列表里（池 2 是 1;2;3 → 只有战士/法师/牧师可选）。
 *  - 992 的累计进度取 p.fuwen.total（fuwen.ts 在 fwDraw 里累加），阈值取 FuWenFuliData.finishConditionPars
 *    （10001..10041 = 10,20,...,800 步长 20），奖励是 I0120014 抽奖卷 10/20。
 *  - 1061 的任务条件真实可算的只有 F_PlayerLv（p.lv）与 F_PlayerFight（zhanliOf，playerview.ts:17）；
 *    F_CopyMapSucc / F_CopyMapSuccByLeader / F_CopyMapSuccByDmjLeader 需要副本通关台账，
 *    服务端还没有这份进度源 → 返回 needsState=true + code=-4，绝不编造"已完成"。
 *  - 1131 的邀请码由 playerId 派生（YQ + 6 位大写 base36），确定性、稳定、无需全局分配器，
 *    别人输入时用 dspResolveCode(players, code) 反查。
 *
 * 诚实边界（不接的部分写在这里，接线文档里同样标注）：
 *  - 1061 的 group=1（身份行）只在"该 affiliation 下全部 group=3 任务都已领取"时才放行；
 *    而 group=3 里 64 行有 51 行是副本条件，所以身份解锁实际上要等副本台账接进来，当前 status 恒为 1/未达成。
 *  - 1132 的码表校验需要一个"全体玩家"视图（world 里的玩家表），模块只提供纯函数 dspResolveCode，
 *    没传 players 时返回 needsState=true，不假装绑定成功。
 *  - 邀请档位与人数按 1:1 对齐（第 i 档 = 邀请 i+1 人）。官方真值不在任何配置表里，属标注过的假设。
 *  - 992 的"职业天赋池累计抽取次数"用的是全局累计抽数 p.fuwen.total（fuwen.ts 只维护这一个计数器，
 *    不分池）；要做成严格"职业池"口径，需要在 fwDraw 里按 pool.chouType 分别累计。
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import type { PlayerRecord } from '../../../core/store.ts';
import { zhanliOf } from '../../../core/playerview.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列（与 fuwen.ts 同款）。 */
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

function intOf(s: string | undefined, def = 0): number {
  const n = Number((s ?? '').trim());
  return Number.isFinite(n) ? n : def;
}

// ---- 模块元数据（探针断言 + 接线文档共用一张表） ----
export const FWDSP_IDS: readonly number[] = [991, 992, 1061, 1131, 1132];

export interface DspIdMeta {
  id: number;
  /** 热更表里的（req, resp）类型名；'' 表示该表没有这一侧 */
  req: string;
  resp: string;
  /** 只能 ackCode（resp 侧没有类型） */
  ack: boolean;
  /** 回包/状态的数据来源 */
  source: string;
}

/** 五个 id 的接线表；req/resp 与 proto/hot/msgmap.json 一致（OLD 表五个都是空）。 */
export function fwdspMeta(): DspIdMeta[] {
  return [
    { id: 991, req: 'IntStrMsg', resp: '', ack: true, source: 'FuWenChouQuData + FuWenChooseData（校验职业归属），落 p.dsp.poolJob' },
    { id: 992, req: 'IntStrMsg', resp: 'RobotAccepttask', ack: false, source: 'FuWenFuliData × p.fuwen.total（累计抽数）→ Accepttask{id,status,list}' },
    { id: 1061, req: 'IdMsg', resp: 'IdMsg', ack: false, source: 'DaoShiRenWuData + p.lv/zhanliOf（副本条件缺台账 → needsState）' },
    { id: 1131, req: '', resp: 'IntStrMsgList', ack: false, source: 'ConstantData.yaoqingmaRecharnge 档位 + p.dsp.invite' },
    { id: 1132, req: 'IdMsg', resp: '', ack: true, source: 'dspResolveCode(players, code) 反查邀请人' },
  ];
}

/** 配置表规模（探针用；纯常量，不依赖玩家存档）。 */
export function fwdspTableSizes(): { chouQu: number; choose: number; fuli: number; renWu: number; leiXing: number; inviteTiers: number } {
  return {
    chouQu: readTable('FuWenChouQuData').length,
    choose: readTable('FuWenChooseData').length,
    fuli: readTable('FuWenFuliData').length,
    renWu: readTable('DaoShiRenWuData').length,
    leiXing: readTable('DaoShiLeiXingData').length,
    inviteTiers: dspInviteTiers().length,
  };
}

// ---- 玩家存档（store.ts 里需要主 agent 追加：dsp?: DspSave） ----
export interface DspInviteSave {
  /** 自己对外展示的邀请码（缺省由 playerId 派生，写入后固定） */
  code?: string;
  /** 我的邀请人 playerId（1132 绑定成功才写） */
  invitedBy?: string;
  /** 已邀请人数（1131 用；由绑定关系反推或 index.ts 侧回填） */
  invited?: number;
  /** 邀请码有效期（毫秒时间戳，缺省 now+7d） */
  until?: number;
}

export interface DspSave {
  /** 991 每个奖池确认过的职业：FuWenChouQuData.id -> FuWenChooseData.jobs */
  poolJob?: Record<string, number>;
  /** 992 已领取的 FuWenFuliData.id（997 接线后由 dspFuliClaim 写入） */
  fuliClaimed?: string[];
  /** 1061 已领取的 DaoShiRenWuData.id */
  dsClaimed?: string[];
  /** 1061 已激活导师身份的道士类型：DaoShiLeiXingData.id -> 1 */
  dsMentor?: Record<string, number>;
  /** 1131 / 1132 邀请 */
  invite?: DspInviteSave;
}

type DspHolder = PlayerRecord & { dsp?: DspSave };

/** 取（必要时初始化）本模块存档。不做日切：五个 id 里没有每日重置语义。 */
export function dspStateOf(p: PlayerRecord): DspSave {
  const h = p as DspHolder;
  if (!h.dsp) h.dsp = {};
  const s = h.dsp;
  if (!s.poolJob) s.poolJob = {};
  if (!s.fuliClaimed) s.fuliClaimed = [];
  if (!s.dsClaimed) s.dsClaimed = [];
  if (!s.dsMentor) s.dsMentor = {};
  if (!s.invite) s.invite = {};
  return s;
}

/** 清空本模块存档（测试用）。 */
export function dspReset(p: PlayerRecord): void {
  delete (p as DspHolder).dsp;
}

// =====================================================================
// 991：符文奖池确认职业（IntStrMsg → 无 resp，只能 ackCode）
// =====================================================================
export interface DspChooseResult {
  ok: boolean;
  /** 0 成功；-1 奖池不存在；-2 该池不可选职业（福利池）；-3 职业不在 FuWenChooseData；-4 与该池职业不符 */
  code: number;
  prizeId: string;
  job: number;
  /** 该职业允许的装配池（FuWenChooseData.jobsAssembly），供日志/后续抽奖过滤用 */
  assembly: number[];
  reason?: string;
}

/** 按 jobs 键取 FuWenChooseData 行（jobs 列是 0..9 的数字串）。 */
function chooseRowOf(job: number): Row | undefined {
  return readTable('FuWenChooseData').find((r) => intOf(r.jobs, -1) === job);
}

/** 991 处理：确认某个奖池用哪个职业。 */
export function dspChooseVocation(p: PlayerRecord, strValue: unknown, intValue: unknown): DspChooseResult {
  const prizeId = String(strValue ?? '').trim();
  const job = intOf(String(intValue ?? ''), -1);
  const empty: DspChooseResult = { ok: false, code: -1, prizeId, job, assembly: [], reason: '奖池不存在' };
  const pool = readTable('FuWenChouQuData').find((r) => r.id === prizeId);
  if (!pool) return empty;
  if ((pool.open ?? '') !== '1') return { ok: false, code: -2, prizeId, job, assembly: [], reason: '福利池不可选职业' };
  const choose = chooseRowOf(job);
  if (!choose) return { ok: false, code: -3, prizeId, job, assembly: [], reason: '职业不在 FuWenChooseData' };
  const allowed = (pool.vocation ?? '').split(';').map((x) => x.trim()).filter((x) => x.length > 0);
  if (!allowed.includes((choose.vocation ?? '').trim())) {
    return { ok: false, code: -4, prizeId, job, assembly: [], reason: '职业与该奖池不符（vocation=' + pool.vocation + '）' };
  }
  const s = dspStateOf(p);
  s.poolJob![prizeId] = job;
  const assembly = (choose.jobsAssembly ?? '').split(';').map((x) => intOf(x, 0)).filter((n) => n > 0);
  return { ok: true, code: 0, prizeId, job, assembly };
}

/** 991 已确认的职业（没有返回 -1）。 */
export function dspChosenVocation(p: PlayerRecord, prizeId: string): number {
  return dspStateOf(p).poolJob?.[String(prizeId)] ?? -1;
}

// =====================================================================
// 992：符文福利（IntStrMsg → RobotAccepttask）
// =====================================================================
export interface DspFuliRow {
  /** FuWenFuliData.id（10001..10041，客户端用 Number(id) 排序） */
  id: string;
  /** 1 进行中 / 2 可领取 / 3 已领取（YaoQing/FuWenFuli 两处消费者同一套枚举） */
  status: number;
  /** 至少 1 个元素：it1=目标值，it2=当前进度（客户端读 it2） */
  list: Array<{ it1: number; it2: number }>;
}

/** 累计抽数：FuWenFuliData.finishCondition 全是 F_CqTianfuCount，服务端口径 = p.fuwen.total。 */
export function dspFuliProgress(p: PlayerRecord): number {
  return intOf(String(p.fuwen?.total ?? 0), 0);
}

/** 992 的全部福利行（FuWenFuliData 41 行一一对应）。 */
export function dspFuliRows(p: PlayerRecord): DspFuliRow[] {
  const s = dspStateOf(p);
  const claimed = new Set(s.fuliClaimed ?? []);
  const progress = dspFuliProgress(p);
  return readTable('FuWenFuliData').map((r) => {
    const id = r.id ?? '';
    const need = intOf(r.finishConditionPars, 0);
    const status = claimed.has(id) ? 3 : progress >= need ? 2 : 1;
    return { id, status, list: [{ it1: need, it2: progress }] };
  });
}

/** 992 回包体：RobotAccepttask{robotTask:[Accepttask]}。 */
export function dspFuliPayload(p: PlayerRecord): { robotTask: DspFuliRow[] } {
  return { robotTask: dspFuliRows(p) };
}

export interface DspFuliClaimResult {
  ok: boolean;
  /** 0 成功；-1 配置不存在；-2 已领取；-3 进度不足 */
  code: number;
  id: string;
  awards: Array<{ tempId: string; count: number }>;
  row?: DspFuliRow;
  reason?: string;
}

/** '10004,10;I0020001,20' -> [{tempId,count}]（awards 列在所有表里都是这个形状）。 */
export function dspAwardsOf(text: string | undefined): Array<{ tempId: string; count: number }> {
  return (text ?? '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.length > 0)
    .map((x) => {
      const a = x.split(',');
      return { tempId: (a[0] ?? '').trim(), count: intOf(a[1], 0) };
    })
    .filter((a) => a.tempId.length > 0 && a.count > 0);
}

/**
 * 992 的领取动作（真正接线在 997，本模块只提供状态机）：
 * 只做「校验 + 记账 + 返回发放清单」，背包由调用方 addItemToBag 处理。
 */
export function dspFuliClaim(p: PlayerRecord, id: unknown): DspFuliClaimResult {
  const fid = String(id ?? '').trim();
  const row = readTable('FuWenFuliData').find((r) => r.id === fid);
  if (!row) return { ok: false, code: -1, id: fid, awards: [], reason: 'FuWenFuliData 无此行' };
  const s = dspStateOf(p);
  if ((s.fuliClaimed ?? []).includes(fid)) return { ok: false, code: -2, id: fid, awards: [], reason: '已领取' };
  const need = intOf(row.finishConditionPars, 0);
  if (dspFuliProgress(p) < need) {
    return { ok: false, code: -3, id: fid, awards: [], reason: '累计抽数不足 ' + need };
  }
  s.fuliClaimed!.push(fid);
  const rows = dspFuliRows(p);
  return { ok: true, code: 0, id: fid, awards: dspAwardsOf(row.awards), row: rows.find((x) => x.id === fid) };
}

// =====================================================================
// 1061：道士（导师）任务/身份/奖励领取（IdMsg → IdMsg）
// =====================================================================
/** 1061 外部进度源：服务端目前只缺副本通关台账，其余条件都能自己算。 */
export interface DspDaoshiFacts {
  /** 副本通关次数台账：key = 条件 pars 的第一段（如 'S_f1001' / 'T_f1007' / '-1'），value = 次数 */
  copySucc?: Record<string, number>;
}

export interface DspDaoshiCond {
  /** 条件名（DaoShiRenWuData.finishCondition），'' 表示该行没有条件 */
  cond: string;
  met: boolean;
  progress: number;
  need: number;
  /** 缺少进度源（当前只可能是副本三族） */
  needsState: boolean;
  reason?: string;
}

export interface DspDaoshiClaimResult {
  ok: boolean;
  /** 0 成功；-1 id 不存在；-2 已领取；-3 条件未达成；-4 缺副本进度源（needsState） */
  code: number;
  id: string;
  /** 客户端 renderItem 用的 status：1 进行中 / 2 可领取 / 3 已领取 */
  status: number;
  needsState: boolean;
  awards: Array<{ tempId: string; count: number }>;
  cond: DspDaoshiCond;
  reason?: string;
}

/** 按 id 取 DaoShiRenWuData 行。 */
export function dspDaoshiRow(id: string): Row | undefined {
  return readTable('DaoShiRenWuData').find((r) => r.id === id);
}

/** 某道士类型（ds0X）下的行，可按 group 过滤（1 身份 / 2 奖励 / 3 任务）。 */
export function dspDaoshiRows(affiliation: string, group?: number): Row[] {
  return readTable('DaoShiRenWuData')
    .filter((r) => (r.affiliation ?? '') === affiliation)
    .filter((r) => group === undefined || intOf(r.group, 0) === group);
}

/** 算一道任务行的完成条件。 */
export function dspDaoshiCondOf(p: PlayerRecord, row: Row, facts?: DspDaoshiFacts): DspDaoshiCond {
  const cond = (row.finishCondition ?? '').trim();
  const pars = (row.finishConditionPars ?? '').split(',').map((x) => x.trim());
  if (cond.length === 0) return { cond: '', met: true, progress: 0, need: 0, needsState: false };
  if (cond === 'F_PlayerLv') {
    const need = intOf(pars[0], 0);
    const progress = intOf(String(p.lv ?? 0), 0);
    return { cond, met: progress >= need, progress, need, needsState: false };
  }
  if (cond === 'F_PlayerFight') {
    const need = intOf(pars[0], 0);
    const progress = zhanliOf(p);
    return { cond, met: progress >= need, progress, need, needsState: false };
  }
  if (cond === 'F_CopyMapSucc' || cond === 'F_CopyMapSuccByLeader' || cond === 'F_CopyMapSuccByDmjLeader') {
    const key = pars[0] ?? '';
    const need = intOf(pars[1], 0);
    const ledger = facts?.copySucc;
    if (!ledger) {
      return { cond, met: false, progress: 0, need, needsState: true, reason: '缺副本通关台账（' + key + '）' };
    }
    const progress = intOf(String(ledger[key] ?? 0), 0);
    return { cond, met: progress >= need, progress, need, needsState: false };
  }
  return { cond, met: false, progress: 0, need: 0, needsState: true, reason: '未识别的条件 ' + cond };
}

/** 一行 DaoShiRenWuData 的 status：3 已领取 / 2 可领取 / 1 进行中。 */
export function dspDaoshiStatusOf(p: PlayerRecord, row: Row, facts?: DspDaoshiFacts): number {
  const s = dspStateOf(p);
  const id = row.id ?? '';
  if ((s.dsClaimed ?? []).includes(id)) return 3;
  const group = intOf(row.group, 0);
  if (group === 1) return s.dsMentor?.[row.affiliation ?? ''] ? 2 : 1;
  if (group === 2) return s.dsMentor?.[row.affiliation ?? ''] ? 2 : 1;
  return dspDaoshiCondOf(p, row, facts).met ? 2 : 1;
}

/** 1061 回包体（IdMsg{str}）：把请求的 id 原样回给客户端，obody 内容客户端不读。 */
export function dspDaoshiPayload(code: number, id: string): { str: string } | null {
  return code === 0 ? { str: id } : null;
}

/**
 * 1061 处理：领取某一行（身份 / 奖励 / 任务）。
 * 只做校验、记账、返回发放清单；背包与 S2C_1062 推送由调用方负责。
 */
export function dspDaoshiClaim(p: PlayerRecord, id: unknown, facts?: DspDaoshiFacts): DspDaoshiClaimResult {
  const rid = String(id ?? '').trim();
  const row = dspDaoshiRow(rid);
  const s = dspStateOf(p);
  if (!row) {
    return {
      ok: false, code: -1, id: rid, status: 1, needsState: false, awards: [],
      cond: { cond: '', met: false, progress: 0, need: 0, needsState: false }, reason: 'DaoShiRenWuData 无此行',
    };
  }
  const status = dspDaoshiStatusOf(p, row, facts);
  const group = intOf(row.group, 0);
  const aff = row.affiliation ?? '';
  if (status === 3) {
    return {
      ok: false, code: -2, id: rid, status, needsState: false, awards: [],
      cond: dspDaoshiCondOf(p, row, facts), reason: '已领取',
    };
  }
  // group=1 身份行：条件是"该类型下全部 group=3 任务都已领取"（DaoShiData.IdentityUnlockTips）
  if (group === 1) {
    const tasks = dspDaoshiRows(aff, 3).filter((r) => (r.finishCondition ?? '').trim().length > 0);
    const claimed = new Set(s.dsClaimed ?? []);
    const left = tasks.filter((r) => !claimed.has(r.id ?? ''));
    if (left.length > 0) {
      const stuck = left.filter((r) => dspDaoshiCondOf(p, r, facts).needsState);
      const cond: DspDaoshiCond = {
        cond: left[0].finishCondition ?? '', met: false, progress: 0, need: 0,
        needsState: stuck.length === left.length || stuck.length > 0,
        reason: '身份需先完成 ' + left.length + ' 条导师任务' + (stuck.length > 0 ? '（其中 ' + stuck.length + ' 条缺副本台账）' : ''),
      };
      return { ok: false, code: cond.needsState ? -4 : -3, id: rid, status, needsState: cond.needsState, awards: [], cond, reason: cond.reason };
    }
    s.dsMentor![aff] = 1;
    s.dsClaimed!.push(rid);
    return {
      ok: true, code: 0, id: rid, status: 3, needsState: false, awards: dspAwardsOf(row.awards),
      cond: { cond: '', met: true, progress: 0, need: 0, needsState: false },
    };
  }
  // group=2 奖励行：前置是身份已激活
  if (group === 2 && !s.dsMentor?.[aff]) {
    const cond: DspDaoshiCond = {
      cond: '', met: false, progress: 0, need: 0, needsState: false,
      reason: '需先激活导师身份（' + aff + ' 的 group=1 行）',
    };
    return { ok: false, code: -3, id: rid, status, needsState: false, awards: [], cond, reason: cond.reason };
  }
  // group=3 任务行 / group=2 已激活：看真实条件
  const cond = dspDaoshiCondOf(p, row, facts);
  if (!cond.met) {
    return {
      ok: false, code: cond.needsState ? -4 : -3, id: rid, status, needsState: cond.needsState, awards: [], cond,
      reason: cond.reason ?? ('条件未达成 ' + cond.cond + ' ' + cond.progress + '/' + cond.need),
    };
  }
  s.dsClaimed!.push(rid);
  return { ok: true, code: 0, id: rid, status: 3, needsState: false, awards: dspAwardsOf(row.awards), cond };
}

/** 1061 成功后要推给客户端的 S2C_1062 行（Accepttask，DaoShiDlgUI renderItem 读 list[0].it2 当进度）。 */
export function dspDaoshiRowPayload(p: PlayerRecord, id: string, facts?: DspDaoshiFacts): { id: string; status: number; list: Array<{ it1: number; it2: number }> } | null {
  const row = dspDaoshiRow(id);
  if (!row) return null;
  const cond = dspDaoshiCondOf(p, row, facts);
  return { id, status: dspDaoshiStatusOf(p, row, facts), list: [{ it1: cond.need, it2: cond.progress }] };
}

/** 依 DaoShiRenWuData 配置驱动生成未领进度推送（F_PlayerLv / F_PlayerFight 等）。 */
export function dspDaoshiProgressPushes(
  p: PlayerRecord,
  condFilter?: string[],
  facts?: DspDaoshiFacts,
): Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> {
  const out: Array<{ id: string; status: number; list: Array<{ it1: number; it2: number }> }> = [];
  for (const row of readTable('DaoShiRenWuData')) {
    if (intOf(row.group, 0) !== 3) continue;
    const cond = (row.finishCondition ?? '').trim();
    if (!cond || (condFilter && !condFilter.includes(cond))) continue;
    if (dspDaoshiStatusOf(p, row, facts) === 3) continue;
    const body = dspDaoshiRowPayload(p, row.id ?? '', facts);
    if (body) out.push(body);
  }
  return out;
}

// =====================================================================
// 1131 / 1132：邀请码（1131 IntStrMsgList；1132 IdMsg → 无 resp）
// =====================================================================
/** 邀请档位金额（ConstantData.yaoqingmaRecharnge = 1000,2000,3000,5000,8000）。 */
export function dspInviteAmounts(): number[] {
  const row = readTable('ConstantData').find((r) => r.key === 'yaoqingmaRecharnge');
  return (row?.value ?? '')
    .split(',')
    .map((x) => intOf(x, 0))
    .filter((n) => n > 0);
}

/** 邀请档位数量（= 1131 的行数）。 */
export function dspInviteTiers(): number[] {
  return dspInviteAmounts();
}

/** 由 playerId 派生稳定邀请码：YQ + 6 位大写 base36（sha1 前 6 字节）。 */
export function dspInviteCodeOf(playerId: string): string {
  const h = createHash('sha1').update(String(playerId)).digest('hex');
  let n = BigInt('0x' + h.slice(0, 12));
  const alpha = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out = alpha[Number(n % 36n)] + out;
    n = n / 36n;
  }
  return 'YQ' + out;
}

/** 自己的邀请码（存档里的优先，首次调用时落盘）。 */
export function dspInviteCode(p: PlayerRecord): string {
  const s = dspStateOf(p);
  if (!s.invite!.code) s.invite!.code = dspInviteCodeOf(String(p.id ?? ''));
  return s.invite!.code;
}

/** 格式化校验：YQ + 6 位大写字母数字。 */
export function dspInviteCodeValid(code: string): boolean {
  return /^YQ[0-9A-Z]{6}$/.test(String(code ?? '').toUpperCase());
}

/** 在全体玩家表里反查邀请码归属（1132 真正需要的那一步）。 */
export function dspResolveCode(players: Array<{ id: string }>, code: string): string | null {
  const want = String(code ?? '').toUpperCase();
  if (!dspInviteCodeValid(want)) return null;
  for (const p of players) {
    if (dspInviteCodeOf(String(p.id ?? '')) === want) return String(p.id ?? '');
  }
  return null;
}

export interface DspInviteRow { intValue: number; strValue: string }

/**
 * 1131 回包体：IntStrMsgList{list, hdEndTime}。
 * 行数 = 档位数；每行 strValue 是自己的邀请码，intValue：2 已完成 / 1 进行中（可复制）/ 0 未开始。
 * 档位与人数按 1:1 对齐（第 i 档 = 邀请 i+1 人），属标注过的假设。
 */
export function dspInvitePayload(p: PlayerRecord, now = Date.now(), untilMs?: number, invitedOverride?: number): { list: DspInviteRow[]; hdEndTime: string } {
  const s = dspStateOf(p);
  const code = dspInviteCode(p);
  // invitedOverride 由接线侧传 dspInvitedCountOf(world.allPlayers(), p.id) 的结果（比计数器更抗回档）
  const invited = invitedOverride !== undefined && Number.isFinite(invitedOverride)
    ? Math.max(0, Math.trunc(Number(invitedOverride)))
    : intOf(String(s.invite!.invited ?? 0), 0);
  // untilMs 由接线侧传活动结束时间（开服注册活动）；不传就按 7 天兜底并写回存档
  if (untilMs && Number.isFinite(untilMs)) s.invite!.until = untilMs;
  else if (!s.invite!.until) s.invite!.until = now + 7 * 24 * 3600 * 1000;
  const tiers = dspInviteTiers();
  const list: DspInviteRow[] = tiers.map((_amount, i) => {
    const intValue = i < invited ? 2 : i === invited ? 1 : 0;
    return { intValue, strValue: code };
  });
  // list 为空会让 YaoQingDlg.msgMap 的 forEach 直接跳过 → 面板空；保底一行，strValue 仍是邀请码
  if (list.length === 0) list.push({ intValue: 1, strValue: code });
  return { list, hdEndTime: String(s.invite!.until) };
}

export interface DspBindResult {
  ok: boolean;
  /** 0 成功；-1 缺码表（needsState）；-4 格式非法；10600 邀请码失效/不可用（ErrorData e_yaoqingma） */
  code: number;
  needsState: boolean;
  invitedBy?: string;
  reason?: string;
}

/**
 * 1132 处理：绑定邀请码。
 * players 缺省时无法校验码是否存在 → needsState=true + code=-1（客户端对非 0 静默，不会误报成功）。
 */
export function dspBindInvite(p: PlayerRecord, str: unknown, opts?: { players?: Array<{ id: string }> }): DspBindResult {
  const code = String(str ?? '').trim().toUpperCase();
  if (!dspInviteCodeValid(code)) return { ok: false, code: -4, needsState: false, reason: '邀请码格式非法' };
  const s = dspStateOf(p);
  if (code === dspInviteCode(p)) return { ok: false, code: 10600, needsState: false, reason: '不能填自己的邀请码' };
  if (s.invite!.invitedBy) return { ok: false, code: 10600, needsState: false, reason: '已绑定过邀请人 ' + s.invite!.invitedBy };
  if (!opts?.players) return { ok: false, code: -1, needsState: true, reason: '未注入玩家码表，无法校验邀请码是否有效' };
  const target = dspResolveCode(opts.players, code);
  if (!target) return { ok: false, code: 10600, needsState: false, reason: '邀请码不存在或已失效' };
  if (target === String(p.id ?? '')) return { ok: false, code: 10600, needsState: false, reason: '不能填自己的邀请码' };
  s.invite!.invitedBy = target;
  return { ok: true, code: 0, needsState: false, invitedBy: target };
}

/** 从全体玩家表反推"我邀请了几个人"（比维护计数器更抗重复绑定/回档）。 */
export function dspInvitedCountOf(players: Array<Record<string, unknown>>, inviterId: string): number {
  const want = String(inviterId ?? '');
  if (want.length === 0) return 0;
  let n = 0;
  for (const q of players ?? []) {
    const d = (q as { dsp?: DspSave }).dsp;
    if (d?.invite?.invitedBy === want) n++;
  }
  return n;
}

/** 1132 成功后调用方要把"我给谁绑了码"记到邀请人名下（index.ts 侧回填 invited 计数）。 */
export function dspInviteCountBump(inviter: PlayerRecord): number {
  const s = dspStateOf(inviter);
  s.invite!.invited = intOf(String(s.invite!.invited ?? 0), 0) + 1;
  return s.invite!.invited;
}
