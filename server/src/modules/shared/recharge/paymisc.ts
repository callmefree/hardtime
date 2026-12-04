/**
 * 第 189 轮 Batch-B6：剩余 C2S 小族纯逻辑（41 / 474 / 476 / 739 / 775 / 821 / 822 / 825）。
 *
 * 本模块只做「请求形状校验 / 回包载荷 / 回执 / 台账键」，不 import index.ts、不碰 store、
 * 不写库、不发包：落库与推送由 index.ts 的 handler 执行（与 b4misc.ts / platad.ts 同惯例）。
 * 唯一的 IO 是首次调用时读 server/data/config/<Table>.txt 并缓存；表缺失返回 null，
 * 调用方得到 { ok:false, reason:'no-table' }，绝不伪造玩家进度或奖励。
 *
 * 两表类型矩阵（proto/msgmap.json = OLD，proto/hot/msgmap.json = HOT；均已实测）：
 *   41   OLD Int3Str3Msg / 无 resp      HOT CrossLoginMsg / 无 resp
 *   474  OLD Int3Str3Msg / IdMsg        HOT Int3Str3Msg / IdMsg
 *   476  OLD Int2Str2Msg / IdMsg        HOT Int3Str2Msg / IdMsg（多 intValue3）
 *   739  OLD 无 req      / IntStrMsgList HOT 无 req / IntStrMsgList（多 hdEndTime: string）
 *   775  OLD 无 req / 无 resp            HOT WXEncryptedData / IdMsg
 *   821  OLD 无 req / 无 resp            HOT Id2Msg / IdMsg
 *   822  OLD 无 req / 无 resp            HOT Id2Msg / IntMsg
 *   825  OLD 无 req / 无 resp            HOT IdMsg / 无 resp
 *
 * 因此：41 / 825 两表都没有 resp ⇒ 只能 ackCode(ctx, id, code, uuid)（code 0 空 ack，
 * 非 0 走 ctx.push(id, null, code, uuid)），绝对不能 ctx.send；其余号 resp 存在，
 * 但 775 / 821 没有真实平台 SDK 数据时也必须返回 ok:false（handler 走 ackCode -1），
 * 不允许发空载荷冒充成功。
 *
 * 客户端契约（client-hot 单行压缩包逐条实测；行号会漂移，一律按字符串 grep）：
 *  41  NetClient.ts：跨服登录握手。CrossLoginMsg.create() 后依次写 id=playerData.id、
 *      accId=accountId、token、svrId=serverId、pid=svrPid，再 rt.sendPbMsg(C2S_41, e)。
 *      无回调、无 S2C 消费者，服务端只记「谁来过」。
 *  474 RechargeManager.ts sendRechargeMsg：sendMsgCallBack(C2S_474, s, cb)，
 *      s={intValue:rechargeId, intValue2:giftId, strValue:rechargeInfo.id,
 *         strValue2:rechargeInfo.subid, strValue3:平台版本号/pfKey}；
 *      回调读 o.str 后 a.split(",") 拆成 orderId/subId/pf，再交给真实支付 SDK
 *      （Steam / 华为 / 小米 / GameAPI.BuyBox…）—— str 为空会在 a.split 处当场抛错。
 *  476 RechargePopDlg.onRecharge / YuanjingRechargePopDlg.onRecharge：本地先写冷却
 *      setRuntimeConfig(lastItem2Recharge)，再 sendMsg(C2S_476, t) 且无回调；
 *      NetClient.ts 的 netFun[S2C_476] 只判断 t 真值就 emit(RECHARGE_SUCCESS)
 *      ⇒ 回包体必须非空（IdMsg.str 给一个非空回执串），但客户端不读具体字段。
 *  739 SpringSelBigPrizeDlg.refresh：sendMsg(C2S_739, null)；S2C_739 回调
 *      onShowGrandPrize(code,data)：0==code 时 onSetPrizes(data.list) 并对 data.list
 *      直接 for...of 建 Map(strValue→intValue) ⇒ list 必须是非空数组，
 *      否则 for...of undefined 当场崩。
 *  775 WXManager.getGameClubData：sendMsgCallBack(C2S_775, {encryptedData,iv,sessionKey}, cb)，
 *      回调 JSON.parse(a.str).dataList 写 wxClubData ⇒ str 必须可解析且 dataList 非空。
 *  821 WXManager.addGameCenterAuthorizationEvent：minigameCenter 的 authorize 回调里
 *      sendMsgCallBack(C2S_821, {}, cb)，0==code 时 minigameCenter.setChatSignature(t.str)
 *      ⇒ 请求体可以是空对象，但回包 str 必须是非空签名。
 *  822 PlatformManager.checkHWPaySign：sendMsgCallBack(C2S_822, {str1:sign,str2:inAppPurchaseData}, cb)，
 *      回调是空函数 ((e,t,o)=>{}) ⇒ 只做回执 + 台账，不做真实华为验签。
 *  825 AlipayManager.getGameClubData：sendMsgCallBack(C2S_825, {str:JSON.stringify(t)}, cb)，
 *      回调是空函数；两表都无 resp ⇒ 只能 ack，不能 ctx.send。
 *
 * 支付类（474 / 476 / 775 / 821 / 822 / 825）一律「形状校验 + 回执 + 台账」，不发放任何
 * 真实货币 / 道具：真实订单号、微信加密数据解密、微信聊天签名、华为支付验签、支付宝
 * 游戏圈数据都依赖平台 SDK 或平台回调，本轮没有接入，也不伪造。474 的 IdMsg.str 只有在
 * 调用方提供真实订单串（opts.order）时才回包；没有订单源就返回 no-table，接线处
 * ackCode(-1)，这样客户端的真实支付 SDK 不会被一个假订单号触发。
 *
 * ConstantData 事实（2026-11-19 实测 server/data/config/ConstantData.txt 共 122 行）：
 *   jingbiRate / jingPoRate / moNengJingPoRate / jingPoNum / jinbiNum / jingbiExchangeMax
 *   六个键全部缺失 ⇒ 任何依赖它们的金币/精魄兑换面板（历史上面板必崩）本轮不能接；
 *   474 / 476 走的是 RechargeData.txt（496 行，列 id/rmb/gold/money/...），不依赖这六个键。
 */
import { readFileSync } from 'node:fs';

// 配置表分隔符是反引号 U+0060，不是竖线；行尾可能是 CRLF（与 b4misc.ts / guildskill.ts 一致）。
const SEP = String.fromCharCode(96);
const CONFIG_DIR = new URL('../../../../data/config/', import.meta.url);

export interface PmTable {
  head: string[];
  rows: string[][];
}

const tableCache = new Map<string, PmTable | null>();

/** 惰性读表：行 0 表头、行 1 类型、数据从行 2 起；文件缺失/不可读缓存 null（调用方返回 no-table）。 */
function readTable(name: string): PmTable | null {
  const hit = tableCache.get(name);
  if (hit !== undefined) return hit;
  let txt: string;
  try {
    txt = readFileSync(new URL(name, CONFIG_DIR), 'utf8');
  } catch {
    tableCache.set(name, null);
    return null;
  }
  const lines = txt.replace(/\r\n/g, '\n').split('\n');
  const head = (lines[0] ?? '').split(SEP).map((h) => h.trim());
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line.trim()) continue;
    rows.push(line.split(SEP).map((c) => c.trim()));
  }
  const t: PmTable = { head, rows };
  tableCache.set(name, t);
  return t;
}

/** 按表头名取列下标（大小写不敏感）；表头缺失时返回 -1。 */
function colIndex(t: PmTable, name: string): number {
  for (let i = 0; i < t.head.length; i++) {
    if (t.head[i].toLowerCase() === name.toLowerCase()) return i;
  }
  return -1;
}

/** 按表头名取单元格；无该列返回 default。 */
function cell(t: PmTable, row: string[], name: string, dft = ''): string {
  const i = colIndex(t, name);
  if (i < 0) return dft;
  const v = row[i];
  return v === undefined || v === null ? dft : String(v).trim();
}

/** 安全整数：空串/null/undefined 必须落到 default（Number('') 是 0，会把「缺失」误判成合法 0）。 */
function toInt(v: unknown, dft = 0): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : dft;
  if (v === null || v === undefined) return dft;
  const s = String(v).trim();
  if (s === '') return dft;
  const n = Number(s);
  return Number.isFinite(n) ? Math.trunc(n) : dft;
}

/** 安全字符串：非字符串/非有限数字一律空串，并做 trim。 */
function text(v: unknown): string {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/** 只接受「普通对象」，null / 数组 / 标量都算非法请求（客户端 decode 后一定是对象）。 */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export interface PmSpend {
  /** 'money' / 'gold' 是钱包保留标记（与 b4misc.ts 同名，接线层 b4Commit 可直接吃）。 */
  tempId: string;
  count: number;
}

export interface PmGrant {
  tempId: string;
  count: number;
  uuid: string;
}

/**
 * 统一结果结构：与 b4misc.ts 的 B4Result 同形（少一个 pushes），
 * 接线层可以把 pm 结果直接交给现成的 b4Commit(ctx, p, r) 落账。
 * payload 只在「协议表里有 resp 且本模块确实有真实数据」时给；否则 handler 走 ackCode。
 */
export interface PmResult {
  ok: boolean;
  /** 回执码：0 成功，-1 失败（接线时 ackCode(ctx, id, code, uuid)）。 */
  code: number;
  /** 失败原因，只用于日志与单测，不进回包。 */
  reason?: string;
  /** 回包 body；无 resp 的号（41 / 825）与所有失败分支都不给。 */
  payload?: Record<string, unknown>;
  /** 需要写进 p.* 台账的键值（接线层用 b4Commit 累进 p.b4Ledger）。 */
  ledger?: Record<string, number>;
  /** 需要扣掉的量；本模块所有号都不扣费（支付/平台数据均未接）。 */
  spend?: PmSpend[];
  /** 需要发放的奖励；本模块所有号都不发奖（绝不伪造货币）。 */
  grants?: PmGrant[];
  /** 需要覆盖到 p.* 的结构化字段（如 41 的跨服握手快照）。 */
  state?: Record<string, unknown>;
  /** 需要从 p.* 删除的字段名（本模块暂不使用）。 */
  clear?: string[];
  /** 便于单测/日志的布尔标记。 */
  flags?: Record<string, boolean>;
}

function pmOk(extra: Partial<PmResult> = {}): PmResult {
  return { ok: true, code: 0, ...extra };
}

function pmFail(reason: string, extra: Partial<PmResult> = {}): PmResult {
  return { ok: false, code: -1, reason, ...extra };
}

/* ─────────────────────────────── 41 跨服登录握手 ─────────────────────────────── */

/**
 * 41：NetClient 跨服连接建立后上报本服身份（不是心跳；心跳走 WS ping）。
 * OLD 侧类型是 Int3Str3Msg（strValue/strValue2/strValue3 + intValue*），
 * HOT 侧是 CrossLoginMsg{accId,token,svrId,pid,id}，两表都没有 resp。
 *
 * 为什么只回 ack：没有 resp 类型，ctx.send(41,…) 会被 encodeResp 拒绝/发不出；
 * 而且本轮没有第二台服务器可跳转，不能伪造「已切服」状态。这里只记一份握手快照，
 * 供接线层决定是否做跨服路由（当前不路由）。
 *
 * 安全：token 只用于本次校验，绝不写进 state / ledger（存档会被导出、日志会落盘，
 * 跨服 token 泄露等于把账号交给别人）；单测里显式断言 state.crossLogin 不含 token。
 *
 * @param d     decodeReq(41, payload) 的结果
 * @param hot   isHot()：决定按 CrossLoginMsg 还是 Int3Str3Msg 校验字段
 * @param now   单测注入时间戳（毫秒；state.crossLogin.at 用毫秒）
 */
export function pmCrossLogin41(d: unknown, hot: boolean, now = Date.now()): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const accId = text(hot ? d.accId : d.strValue);
  const token = text(hot ? d.token : d.strValue2);
  if (!accId) return pmFail('missing-accId');
  if (!token) return pmFail('missing-token');
  if (accId.length > 128) return pmFail('accId-too-long');
  if (token.length > 4096) return pmFail('token-too-long');

  let svrId = '';
  let pid = '';
  let playerId = '';
  if (hot) {
    svrId = text(d.svrId);
    pid = text(d.pid);
    playerId = text(d.id);
    // 客户端 CrossLoginMsg.create() 后逐个赋值这五个字段；缺任意一个都说明不是正常握手。
    if (!svrId) return pmFail('missing-svrId');
    if (!pid) return pmFail('missing-pid');
    if (!playerId) return pmFail('missing-playerId');
    if (svrId.length > 64) return pmFail('svrId-too-long');
    if (pid.length > 64) return pmFail('pid-too-long');
    if (playerId.length > 64) return pmFail('playerId-too-long');
  } else {
    // OLD Int3Str3Msg：第三个串在老客户端里可能是空串，不强制。
    svrId = text(d.strValue3);
    if (svrId.length > 64) return pmFail('svrId-too-long');
  }

  return pmOk({
    ledger: { '41|cross-login': 1 },
    state: {
      crossLogin: { accId, svrId, pid, playerId, hot, at: now },
    },
    flags: { hot },
  });
}

/* ─────────────────────────────── 474 充值下单 ─────────────────────────────── */

export const PM_CONST_KEYS: readonly string[] = [
  'jingbiRate',
  'jingPoRate',
  'moNengJingPoRate',
  'jingPoNum',
  'jinbiNum',
  'jingbiExchangeMax',
];

/** RechargeData 里是否存在该充值档 id（id 或 id1 命中都算；表缺失返回 false）。 */
export function pmRechargeKnown(id: unknown): boolean {
  const t = readTable('RechargeData.txt');
  if (!t) return false;
  const want = text(id);
  if (!want) return false;
  for (const row of t.rows) {
    if (cell(t, row, 'id') === want) return true;
    if (cell(t, row, 'id1') === want) return true;
  }
  return false;
}

export interface PmOrderOpts {
  /**
   * 真实订单串（由支付 SDK / 平台下单接口返回）；本模块不会自己生成订单号。
   * 为空 ⇒ no-table（handler 应 ackCode(-1)），避免用假订单触发客户端真实支付。
   */
  order?: string | null;
  /** 可选的合法充值档白名单（接线层可传 RechargeData 的 id 集合做严格校验）。 */
  knownIds?: Iterable<string> | null;
}

/**
 * 474：RechargeManager 走真实支付前先向服务端要订单串。
 * 请求 Int3Str3Msg，两表 resp 都是 IdMsg；客户端把 resp.str 按逗号拆成三段：
 *   [0] orderId  [1] 透传子单号  [2] 平台附加串。
 * str 为空 ⇒ 客户端 a.split(",") 抛错 ⇒ 必须非空。
 *
 * 本模块不接真实支付：没有 opts.order 就返回 no-table，不写台账、不发货币。
 * 给了订单串也只做「回执 + 台账」，grants 恒为空（真实到账由支付回调另行核销）。
 */
export function pmRechargeOrder474(d: unknown, hot: boolean, opts: PmOrderOpts = {}): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const rechargeId = toInt(d.intValue, -1);
  const giftId = toInt(d.intValue2, 0);
  const infoId = text(d.strValue);
  const subId = text(d.strValue2);
  const pf = text(d.strValue3);
  if (rechargeId <= 0) return pmFail('bad-recharge-id');
  if (giftId < 0) return pmFail('bad-gift-id');
  if (infoId.length > 128) return pmFail('infoId-too-long');
  if (subId.length > 128) return pmFail('subId-too-long');
  if (pf.length > 256) return pmFail('pf-too-long');
  if (opts.knownIds) {
    const set: Set<string> = opts.knownIds instanceof Set
      ? opts.knownIds
      : new Set(Array.from(opts.knownIds, (x) => text(x)));
    if (!set.has(String(rechargeId))) return pmFail('unknown-recharge-id');
  }
  const order = text(opts.order);
  if (!order) return pmFail('no-table', { flags: { rechargeRowKnown: pmRechargeKnown(rechargeId) } });
  if (order.length > 512) return pmFail('bad-order');
  if (order.includes('\n') || order.includes('\r')) return pmFail('bad-order');
  // 客户端只读 str（orderId,subId,pf 三段），这里把真实子单号/平台串原样带上。
  return pmOk({
    payload: { str: [order, subId, pf].join(',') },
    ledger: { '474|order': 1 },
    flags: { hot, receiptOnly: true, rechargeRowKnown: pmRechargeKnown(rechargeId) },
  });
}

/* ─────────────────────────────── 476 充值确认 ─────────────────────────────── */

/**
 * 476：充值弹窗点「确定」后的服务端回执（本地已先扣冷却）。
 * OLD Int2Str2Msg{intValue,intValue2,strValue,strValue2}；
 * HOT Int3Str2Msg{intValue,intValue2,intValue3,strValue,strValue2}（intValue3: 0 普通 / 1 元晶）。
 * 两表 resp 都是 IdMsg，但客户端只判 t 真值就 emit RECHARGE_SUCCESS（不读字段），
 * 所以这里给一个非空回执串；依然不发放任何货币（真实到账必须由支付回调核销）。
 */
export function pmRechargeConfirm476(d: unknown, hot: boolean): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const rechargeId = toInt(d.intValue, -1);
  const giftId = toInt(d.intValue2, 0);
  const infoId = text(d.strValue);
  const subId = text(d.strValue2);
  if (rechargeId <= 0) return pmFail('bad-recharge-id');
  if (giftId < 0) return pmFail('bad-gift-id');
  if (infoId.length > 128) return pmFail('infoId-too-long');
  if (subId.length > 128) return pmFail('subId-too-long');
  if (hot) {
    const v3 = toInt(d.intValue3, -1);
    // 客户端两个发送点分别固定写 0（普通）与 1（元晶），其它值都是脏包。
    if (v3 !== 0 && v3 !== 1) return pmFail('bad-intValue3');
  }
  const receipt = '476:' + rechargeId + (giftId > 0 ? ':' + giftId : '') + (infoId ? ':' + infoId : '');
  return pmOk({
    payload: { str: receipt },
    ledger: { '476|confirm': 1 },
    flags: { hot, receiptOnly: true },
  });
}

/* ─────────────────────────────── 739 春节大转盘大奖 ─────────────────────────────── */

export interface PmSpringOpts {
  /** 玩家已获得的各奖池计数（id → count）；缺省一律 0，表示「没有可确认的进度」。 */
  counts?: Record<string, number> | null;
  /** HOT 侧 IntStrMsgList 多出的 hdEndTime 字段（活动结束时间串）；OLD 侧不传。 */
  hdEndTime?: string | null;
  /** 注入表（单测）；undefined = 读真实 SpringZhuanPanPrizeData.txt，null = 显式缺表。 */
  table?: PmTable | string[][] | null;
}

/**
 * 739：SpringSelBigPrizeDlg 打开大奖选择面板时拉「每个大奖已选多少次」。
 * 请求体为 null（两表都没有 req），resp 是 IntStrMsgList{list:[{intValue,strValue}]}。
 * 客户端直接 for (const i of data.list) 建 Map(strValue→intValue)，再按
 * SpringZhuanPanPrizeData.id 匹配 ⇒ list 非空、每行 strValue 非空是硬约束。
 *
 * 数据来源只有真实配置表 SpringZhuanPanPrizeData.txt（22 行，列 id/lun/changeCount/
 * minCount/weight/award/verNum）与调用方传进来的 counts；不存在玩家选择台账时
 * counts 为空 ⇒ 每行 intValue=0（如实表示「未记录」，不是编造进度）。
 * 表缺失/无有效行 ⇒ no-table，handler 必须 ackCode(-1)，不能发空 list。
 */
export function pmSpringBigPrize739(opts: PmSpringOpts = {}): PmResult {
  let t: PmTable | null;
  if (opts.table === null) t = null;
  else if (Array.isArray(opts.table)) t = { head: [], rows: opts.table };
  else if (opts.table) t = opts.table as PmTable;
  else t = readTable('SpringZhuanPanPrizeData.txt');
  if (!t) return pmFail('no-table');

  const counts = opts.counts ?? {};
  const list: Array<{ intValue: number; strValue: string }> = [];
  for (const row of t.rows) {
    // 注入的 string[][] 没有表头，约定第 0 列是 id（与真实表首列一致）。
    const id = t.head.length ? cell(t, row, 'id') : text(row[0]);
    if (!id) continue;
    const n = toInt(counts[id], 0);
    list.push({ intValue: n > 0 ? n : 0, strValue: id });
  }
  if (list.length === 0) return pmFail('no-table');

  const payload: Record<string, unknown> = { list };
  const end = text(opts.hdEndTime);
  if (end) payload.hdEndTime = end;
  return pmOk({ payload, flags: { tablePresent: true } });
}

/* ─────────────────────────────── 775 微信游戏圈数据 ─────────────────────────────── */

/** 解密器签名：真实实现由平台 SDK / 微信 session_key 提供，本模块不内置。 */
export type PmWxDecoder = (encryptedData: string, iv: string, sessionKey: string) => string;

/**
 * 775：WXManager 把 wx.getGameClubData 的加密包转给服务端解密。
 * HOT-only：req WXEncryptedData{encryptedData,iv,sessionKey}，resp IdMsg。
 * 客户端回调 JSON.parse(a.str).dataList 写 wxClubData ⇒ str 必须能解析且 dataList 非空。
 *
 * 解密需要真实 session_key 与 AES 实现（平台侧），本轮没有接入 ⇒ 无 decode 时
 * 返回 no-table（handler ackCode(-1)），不返回空 str 让客户端 JSON.parse 抛错，
 * 更不伪造游戏圈数据（那会直接进 wxClubData 被任务/奖励逻辑消费）。
 */
export function pmWxClub775(d: unknown, decode?: PmWxDecoder | null): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const encryptedData = text(d.encryptedData);
  const iv = text(d.iv);
  const sessionKey = text(d.sessionKey);
  if (!encryptedData) return pmFail('missing-encryptedData');
  if (!iv) return pmFail('missing-iv');
  if (!sessionKey) return pmFail('missing-sessionKey');
  if (encryptedData.length > 16384) return pmFail('encryptedData-too-long');
  if (iv.length > 256) return pmFail('iv-too-long');
  if (sessionKey.length > 256) return pmFail('sessionKey-too-long');
  if (!decode) return pmFail('no-table');

  let raw = '';
  try {
    raw = decode(encryptedData, iv, sessionKey);
  } catch {
    return pmFail('decode-failed');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return pmFail('bad-json');
  }
  if (!isPlainObject(parsed)) return pmFail('bad-json');
  const dataList = parsed.dataList;
  if (!Array.isArray(dataList) || dataList.length === 0) return pmFail('empty-dataList');
  const str = JSON.stringify({ dataList });
  if (str.length > 65536) return pmFail('decoded-too-large');
  return pmOk({
    payload: { str },
    ledger: { '775|club': 1 },
    flags: { decrypted: true },
  });
}

/* ─────────────────────────────── 821 微信聊天签名 ─────────────────────────────── */

/**
 * 821：minigameCenter 的 authorize 回调后要一个聊天签名。
 * HOT-only：req Id2Msg{str1,str2}，但客户端唯一发送点传的是空对象 {}；
 * resp IdMsg，客户端 0==code 时 setChatSignature(t.str) ⇒ str 必须非空。
 *
 * 签名由平台侧生成，本轮没有接入 ⇒ 没有签名就返回 no-table（ackCode(-1)），
 * 不返回空串（setChatSignature('') 会把聊天鉴权置成空值，属于伪造）。
 */
export function pmWxSignature821(d: unknown, signature?: string | null): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const str1 = text(d.str1);
  const str2 = text(d.str2);
  if (str1.length > 2048) return pmFail('str1-too-long');
  if (str2.length > 2048) return pmFail('str2-too-long');
  const sig = text(signature);
  if (!sig) return pmFail('no-table');
  if (sig.length > 4096) return pmFail('bad-signature');
  return pmOk({
    payload: { str: sig },
    ledger: { '821|signature': 1 },
    flags: { signed: true },
  });
}

/* ─────────────────────────────── 822 华为支付验签 ─────────────────────────────── */

/**
 * 822：PlatformManager.checkHWPaySign 把华为 IAP 的 sign 与 inAppPurchaseData 发上来验签。
 * HOT-only：req Id2Msg{str1:sign,str2:inAppPurchaseData}，resp IntMsg。
 * 客户端回调是空函数 ((e,t,o)=>{})，不读任何字段 ⇒ 本号只做「形状校验 + 回执 + 台账」。
 *
 * 真实验签需要华为公钥与签名算法，本轮没有接入：flags.verified=false 明确表示
 * 「服务端没有验过签」，it=1 只是收到回执，不代表支付有效；grants/spend 恒为空。
 * 绝不能因为这个 ack 给玩家加货币——真实到账必须由平台服务端回调核销。
 */
export function pmHwPaySign822(d: unknown): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const sign = text(d.str1);
  const purchase = text(d.str2);
  if (!sign) return pmFail('no-sign');
  if (!purchase) return pmFail('no-purchase-data');
  if (sign.length > 4096) return pmFail('sign-too-long');
  if (purchase.length > 65536) return pmFail('purchase-too-long');
  return pmOk({
    // IntMsg.it 为 0 会被 protobufjs（defaults:false）省略成空包；回执固定 1。
    payload: { it: 1 },
    ledger: { '822|sign-check': 1 },
    flags: { receiptOnly: true, verified: false },
  });
}

/* ─────────────────────────────── 825 支付宝游戏圈上报 ─────────────────────────────── */

/**
 * 825：AlipayManager 把 my.getGameClubData 的结果 JSON.stringify 后上报。
 * HOT-only：req IdMsg{str}，两表都没有 resp ⇒ 只能 ackCode，不能 ctx.send。
 * 客户端回调是空函数；服务端只校验 str 是非空 JSON 并记台账，不读取内容、不发奖。
 * （没有支付宝开放平台的服务端校验能力，无法确认数据真伪，因此不据此发放任何权益。）
 */
export function pmAlipayClub825(d: unknown): PmResult {
  if (!isPlainObject(d)) return pmFail('bad-request');
  const raw = text(d.str);
  if (!raw) return pmFail('no-str');
  if (raw.length > 65536) return pmFail('str-too-long');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return pmFail('bad-json');
  }
  if (parsed === null || typeof parsed !== 'object') return pmFail('bad-json-shape');
  return pmOk({
    ledger: { '825|club': 1 },
    flags: { receiptOnly: true },
  });
}

/* ─────────────────────────────── 表规模 / 缺键自查 ─────────────────────────────── */

/** ConstantData 里六个金币/精魄兑换键的缺失清单（全缺时长度 6）。 */
export function pmMissingConstants(): string[] {
  const t = readTable('ConstantData.txt');
  if (!t) return [...PM_CONST_KEYS];
  const have = new Set<string>();
  for (const row of t.rows) {
    const k = text(row[0]);
    if (k) have.add(k);
  }
  return PM_CONST_KEYS.filter((k) => !have.has(k));
}

/** 单测/接线自查用的实测规模（不是估算值；表缺失时为 0）。 */
export function pmTableSizes(): { rechargeRows: number; springPrizeRows: number; constantMissing: string[] } {
  const r = readTable('RechargeData.txt');
  const s = readTable('SpringZhuanPanPrizeData.txt');
  return {
    rechargeRows: r ? r.rows.length : 0,
    springPrizeRows: s ? s.rows.length : 0,
    constantMissing: pmMissingConstants(),
  };
}
