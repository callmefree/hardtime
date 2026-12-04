/**
 * 第 189 轮 Batch-B3b：平台推广族 7 号（771 / 772 / 778 / 811 / 812 / 823 / 829）
 *
 * 七个 id 全部是 hot-only 协议（proto/msgmap.json 里 req/resp 皆缺失，旧表一律走空 ack）：
 *
 *   771  IntStrMsg -> IdMsg         微信小游戏「加入圈子 / 游戏圈任务 / 邀请 / 邀请等级」领取
 *   772  IdMsg     -> IntMsg        微信小游戏邀请码绑定（it: 1=绑定成功 / 0=失败）
 *   778  IdMsg     -> 无 resp       华为/OPPO/vivo/荣耀/小米/美团 加桌面 + 抖音侧边栏/桌面奖励
 *   811  无 req    -> ZunxiangInfo  尊享特权状态（VipManager._init 主动拉，与 494 同构）
 *   812  无 req    -> IntStrList    广告福利面板「看完广告」回执（客户端无消费者）
 *   823  IntStrMsg -> IdMsg         支付宝小游戏「设首 / 复访 / 加圈 / 游戏圈任务」领取
 *   829  IdMsg     -> IntMsg        支付宝 PC 端奖励领取（it 回显 1 成功 / 0 失败）
 *
 * 客户端契约（client-hot 单行压缩包实测）：
 *  771 三处发送点：WXJoinGameClubView.btnGet {intValue:0,strValue:'jiaRuReward'}；
 *      WXGameClubView.onGet {intValue:1,strValue:taskId}；WXInviteView.onReceiveClick
 *      {intValue:3|4,strValue:inviteId|levelId}。回调只判 code==0，IdMsg.str 无人读。
 *  772 回调判 `0==code && t.it==1` 才提示绑定成功 —— it 必须显式 1，否则面板报失败。
 *  778 sendMsg 无回调，且全仓无 S2C_778 消费者 —— 成功只需 ack(0)，**不能**带包体。
 *  811 走 EventProxy.addEvent(S2C_811)：list[i].intValue 必须是 zunXiangData 真实 id
 *      （VipManager.getCountByTypeName 拿它 getData(zunXiangData,id) 查配置，取不到就
 *      undefined.addDjCount 崩），intValue2=0 表示已激活（getVipStatus 返回它）。
 *  812 A.sendMsg 无回调、无消费者 —— 只作「今日已领广告档」回执，回 IntStrList（可空 list）。
 *  823 四处回调都只判 code==0，成功后各自 sendMsg(C2S_824) 刷新；回 IdMsg 即可。
 *  829 回调 0==code 后 sendMsg(C2S_828)；it 不读，但按契约回显 1/0。
 *
 * 载荷不变量 / 崩溃陷阱（protobufjs defaults:false）：
 *  1. 778 与 812 之外，回包体字段全为非 repeated 标量，0 值会被编码器按默认值省略，
 *     客户端回调里 d.list.length 之类必须给足数组（811 至少 1 行、812 至少空数组）。
 *  2. 811 的 list 元素是 Int2StrMsg{strValue,intValue2,intValue}（**不是** IntMsg），
 *     与既有 494 handler（server/src/index.ts 约 :8628）保持同一 id 空间与同一状态值。
 *  3. 778 的奖励表是 DyRewardsData（id 是语义键：CeBianLanJiangLi / ZhuoMianJiangLi /
 *     HuaWeiZhuoMianJiangLi），**不是** advertData（GGFL100xx 是广告档，走 S2C_495）；
 *     用错表会取不到行 -> 台账不进 -> 客户端可无限点。
 *  4. 771/823 的 id 语义混杂：0/2 查 WXClubConst（type 0=加圈 1=公众号），1 查 WXClubTask，
 *     3 查 WXInviteReward，4 查 WXLevelReward；823 的 0/1/2 查 AlipayActivitiesData1 且
 *     Number(type) 必须等于 intValue，3 查 AlipayActivitiesData2。配置行的 item 列格式为
 *     "tempId,count;tempId,count"（分号分隔、逗号切分），解析失败一律不发奖。
 *
 * 台账（写玩家存档，接线处需 world.save()）：
 *   p.platAd = { dayKey:'YYYY-MM-DD'(UTC), daily:string[], once:string[] }
 *   p.wxBind = { code:string, at:number }
 *   key 形如 '771:join' / '771:task:1' / '772' 不记账（存 wxBind）/ '778:ZhuoMianJiangLi'
 *   / '823:fufang:FuFangJiangLi' / '823:task:1' / '829:pc'；daily 桶按 UTC 自然日跨日重置。
 *
 * 明确「不接」（不得伪造进度，接线文档 impl-b3b-wiring.md §1.7 / §5 已逐条写明）：
 *  - 任务类行（771 kind 1/3/4、823 kind 3）的进度不在服务端（分享/点赞次数、邀请好友数、
 *    好友等级都没有台账）：不传 gate 一律 code=1 / note='needs_state:<id>'，不发奖、不落台账。
 *    接线处要真的放行，必须传 ClaimGate.done 的真实判定；绝不能为了让按钮「看着能用」删掉 gate
 *    （那等于让任意玩家一次领走 15 档等级奖励 + 5 档邀请奖励）。
 *  - 不校验邀请码归属（无全局注册表），772 只做格式校验 + 记录，不因此发放邀请进度奖励。
 *  - 不接真实广告/支付回调：812 不发放任何物品（渠道回调验签不接），829/823 不校验真实订单。
 *  - 尊享状态无充值/权益台账，811 沿用 494 的「全档位 intValue2=0」既有约定。
 */
import { readFileSync } from 'node:fs';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：首行表头、第二行类型、其余按反引号切列（体例同 platformactivities.ts）。 */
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

export type ItemPair = [string, number];

/** 配置 item 列 -> [tempId, count][]；'10004,300;I0020001,50' -> [['10004',300],['I0020001',50]]。 */
export function parseItems(s: string | null | undefined): ItemPair[] {
  const out: ItemPair[] = [];
  for (const part of String(s ?? '').split(';')) {
    const seg = part.trim();
    if (!seg) continue;
    const cut = seg.split(',');
    const tempId = (cut[0] ?? '').trim();
    if (!tempId) continue;
    const n = Number((cut[1] ?? '').trim());
    out.push([tempId, Number.isFinite(n) && n > 0 ? Math.floor(n) : 1]);
  }
  return out;
}

/** 玩家存档里的领取台账（store.ts 未改，字段为运行时挂在 PlayerRecord 上的普通对象）。 */
export interface PlatAdState {
  /** UTC 自然日 'YYYY-MM-DD'，跨日时清空 daily */
  dayKey: string;
  /** 当日已领 key */
  daily: string[];
  /** 终身已领 key */
  once: string[];
}

export interface WxBindState {
  /** 玩家填写的邀请码原文 */
  code: string;
  /** 绑定时刻（ms） */
  at: number;
}

/** 发奖回调：接线为 (t, c) => addItemToBag(ctx, t, c)，返回 false 视为发奖失败（不记台账）。 */
export type Grant = (tempId: string, count: number) => boolean;

/**
 * 进度闸门。任务类奖励行（WXClubTask / WXInviteReward / WXLevelReward / AlipayActivitiesData2）
 * 的 taskNeed / countCondition 是「分享 N 次」「邀请 N 位好友到 Lv20」这类**社交进度**，
 * 服务端没有任何真实数据源（既不记分享，也不记邀请关系）。按「不得伪造玩家进度」的约定：
 *   - 没传 gate 或 gate.done 返回 false  -> 一律 needs_state，不发奖、不落台账（玩家状态不变，异常可查）；
 *   - 后续轮次真接上进度源（好友表 / 分享台账）时，只需在接线处传 { done: (id, need) => bool }，
 *     本文件与探针都不用改。
 */
export type ClaimGate = {
  /** id = 配置行 id，need = taskNeed / countCondition 原值；返回 true 表示进度已满足。 */
  done?: (id: string, need: number) => boolean;
};

/** handler 回包约定：code 直接喂 ctx.send/ackCode，body 为 undefined 时走 ack。 */
export interface ClaimResult {
  /** 0 成功 / 1 参数或发奖失败 / 2 已领取（重复点） */
  code: number;
  /** 结构化原因，便于探针与日志定位 */
  note: string;
  /** 本次实际发放的物品（发奖失败时只含已发部分，不回滚） */
  items: ItemPair[];
  /** 需要回给客户端的包体；undefined = 该号无 resp，只能 ack */
  body?: Record<string, unknown>;
}

export const PLATAD_CODE = { ok: 0, bad: 1, dup: 2 } as const;

export function platAdDayKey(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** 取（必要时新建）玩家台账；跨 UTC 自然日时清空 daily 并回写 dayKey。 */
export function platAdStateOf(p: object, now: number = Date.now()): PlatAdState {
  const holder = p as { platAd?: Partial<PlatAdState> | null };
  let st = holder.platAd;
  if (!st || typeof st !== 'object') {
    st = { dayKey: '', daily: [], once: [] };
    holder.platAd = st;
  }
  const s = st as PlatAdState;
  if (!Array.isArray(s.daily)) s.daily = [];
  if (!Array.isArray(s.once)) s.once = [];
  const today = platAdDayKey(now);
  if (s.dayKey !== today) {
    s.dayKey = today;
    s.daily = [];
  }
  return s;
}

/** 台账里是否已有该 key（会顺带做跨日重置）。 */
export function platAdClaimed(p: object | null | undefined, key: string, now: number = Date.now()): boolean {
  if (!p || typeof p !== 'object') return false;
  const st = platAdStateOf(p, now);
  return st.once.includes(key) || st.daily.includes(key);
}

function err(note: string, body?: Record<string, unknown>): ClaimResult {
  return body ? { code: PLATAD_CODE.bad, note, items: [], body } : { code: PLATAD_CODE.bad, note, items: [] };
}

/**
 * 任务类奖励行的进度闸门：need <= 0 视为无需进度；否则要求 gate.done 明确返回 true。
 * 返回 null 表示放行，返回 ClaimResult 表示直接回给客户端（needs_state）。
 */
function gateCheck(
  key: string,
  need: number,
  gate: ClaimGate | undefined,
  body?: Record<string, unknown>,
): ClaimResult | null {
  const n = Number(need);
  if (!(n > 0)) return null;
  if (gate && typeof gate.done === 'function' && gate.done(key, n)) return null;
  return err('needs_state:' + key, body);
}

/** 通用领取：校验台账 -> 逐件发奖 -> 全部成功才落台账（失败不回滚已发部分）。 */
function doClaim(
  p: object | null | undefined,
  key: string,
  once: boolean,
  items: ItemPair[],
  grant: Grant,
  now: number,
): ClaimResult {
  if (!p || typeof p !== 'object') return err('no_player');
  if (typeof grant !== 'function') return err('no_grant_fn');
  if (!items.length) return err('no_reward_items');
  const st = platAdStateOf(p, now);
  const bucket = once ? st.once : st.daily;
  if (bucket.includes(key)) return { code: PLATAD_CODE.dup, note: 'already_claimed', items: [] };
  const granted: ItemPair[] = [];
  for (const [tempId, count] of items) {
    if (!grant(tempId, count)) return { code: PLATAD_CODE.bad, note: 'grant_failed:' + tempId, items: granted };
    granted.push([tempId, count]);
  }
  bucket.push(key);
  return { code: PLATAD_CODE.ok, note: 'ok', items: granted };
}

/**
 * 771 微信小游戏领取。kind 取客户端 IntStrMsg.intValue：
 *   0 加圈奖励（WXClubConst jiaRuReward，终身一次）
 *   1 游戏圈任务（WXClubTask，每日一次，key 带 taskId；taskNeed=分享/点赞次数）
 *   2 公众号奖励（WXClubConst gongZhongHaoReward，终身一次）
 *   3 邀请奖励（WXInviteReward，终身一次；taskNeed=邀请好友数）
 *   4 邀请等级奖励（WXLevelReward，终身一次；countCondition=达标好友数，lvCondition=好友等级）
 * 1/3/4 是**任务类**行，进度不在服务端：没传 gate 一律 needs_state（见 ClaimGate）。
 * 回包 IdMsg{str}：客户端只判 code，str 原样回 id 便于抓包对账。
 */
export function wxClubClaim(
  p: object | null | undefined,
  kind: number,
  id: string,
  grant: Grant,
  now: number = Date.now(),
  gate?: ClaimGate,
): ClaimResult {
  const key = String(id ?? '').trim();
  const k = Number(kind);
  if (!key) return err('empty_id');
  if (k === 0 || k === 2) {
    const row = readTable('WXClubConst').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    if ((row.type ?? '') !== (k === 0 ? '0' : '1')) return err('kind_mismatch:' + key);
    const r = doClaim(p, k === 0 ? '771:join' : '771:gz', true, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  if (k === 1) {
    const row = readTable('WXClubTask').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    // taskNeed = 每日分享/点赞次数，服务端无计数源 -> 必须由 gate 明确放行
    const ns = gateCheck(key, Number(row.taskNeed ?? 0), gate, { str: key });
    if (ns) return ns;
    const r = doClaim(p, '771:task:' + key, false, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  if (k === 3) {
    const row = readTable('WXInviteReward').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    // taskNeed = 邀请好友数，服务端无邀请关系台账 -> gate 放行才发奖
    const ns = gateCheck(key, Number(row.taskNeed ?? 0), gate, { str: key });
    if (ns) return ns;
    const r = doClaim(p, '771:inv:' + key, true, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  if (k === 4) {
    const row = readTable('WXLevelReward').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    // countCondition = 达标好友数（lvCondition 是**好友**等级，不是玩家等级），无源 -> gate 放行
    const ns = gateCheck(key, Number(row.countCondition ?? 0), gate, { str: key });
    if (ns) return ns;
    const r = doClaim(p, '771:lvl:' + key, true, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  return err('unknown_kind:' + String(kind));
}

/**
 * 772 邀请码绑定。客户端回调判 `0==code && t.it==1` 才提示成功，所以失败也必须回 it=0
 * （不能用空包体，否则 t.it 是 undefined -> 面板永远报绑定失败）。
 * 只做格式校验（4~10 位数字）+ 落 p.wxBind；**不校验归属**（无全局注册表），也不发奖励。
 */
export function wxInviteBind(p: object | null | undefined, code: string, now: number = Date.now()): ClaimResult {
  if (!p || typeof p !== 'object') return err('no_player', { it: 0 });
  const holder = p as { wxBind?: WxBindState | null };
  const c = String(code ?? '').trim();
  if (!/^[0-9]{4,10}$/.test(c)) return err('bad_code', { it: 0 });
  const bound = holder.wxBind;
  if (bound && typeof bound === 'object' && bound.code) return err('already_bound', { it: 0 });
  holder.wxBind = { code: c, at: now };
  return { code: PLATAD_CODE.ok, note: 'ok', items: [], body: { it: 1 } };
}

/**
 * 778 加桌面 / 侧边栏奖励。奖励表是 DyRewardsData（语义 id），每档终身一次。
 * 客户端 sendMsg 无回调且无 S2C_778 消费者，接线处成功只 ack(0)，不要 ctx.send。
 */
export function dxDesktopClaim(
  p: object | null | undefined,
  id: string,
  grant: Grant,
  now: number = Date.now(),
): ClaimResult {
  const key = String(id ?? '').trim();
  if (!key) return err('empty_id');
  const row = readTable('DyRewardsData').find((r) => r.id === key);
  if (!row) return err('unknown_id:' + key);
  return doClaim(p, '778:' + key, true, parseItems(row.item), grant, now);
}

let _zxIds: string[] | null = null;

/** zunXiangData 里的尊享档位 id（必须是纯数字，客户端拿它当 getData 的键）。 */
export function zunxiangIds(): string[] {
  if (_zxIds) return _zxIds;
  const ids = readTable('zunXiangData')
    .map((r) => (r.id ?? '').trim())
    .filter((id) => /^[0-9]+$/.test(id));
  _zxIds = ids.length ? ids : ['1'];
  return _zxIds;
}

/**
 * 811 尊享特权状态（ZunxiangInfo）。与既有 494 handler 同构、同 id 空间、同状态值：
 * intValue=配置 id、intValue2=0（已激活；getVipStatus 直接返回它，0 是客户端认的「有」）。
 * 客户端读 e.list.length，绝不能给 undefined；配置读不到时兜底 1 行 id=1。
 */
export function zunxiangPayload(): { list: Array<{ intValue: number; intValue2: number }> } {
  const ids = zunxiangIds();
  const list = ids.map((id) => ({ intValue: Number(id), intValue2: 0 }));
  return { list: list.length ? list : [{ intValue: 1, intValue2: 0 }] };
}

/**
 * 812 广告福利回执（IntStrList）。客户端无消费者，面板渲染靠 S2C_495 + advertData 配置，
 * 所以这里只回「今日已领的广告档」按状态机；不发放任何物品、不写台账（渠道回调验签不接）。
 */
export function adReceiptPayload(p?: object | null, now: number = Date.now()): {
  list: Array<{ intValue: number; strValue: string }>;
  str: string;
} {
  const list: Array<{ intValue: number; strValue: string }> = [];
  const st = p && typeof p === 'object' ? (p as { platAd?: Partial<PlatAdState> | null }).platAd : null;
  if (st && Array.isArray(st.daily)) {
    const today = platAdDayKey(now);
    if (st.dayKey === today) {
      for (const k of st.daily) if (k.startsWith('812:')) list.push({ intValue: 1, strValue: k.slice(4) });
    }
  }
  return { list, str: '' };
}

/**
 * 823 支付宝小游戏领取。kind 取客户端 IntStrMsg.intValue：
 *   0 设首奖励 SheShouJiangLi（终身一次）
 *   1 复访奖励 FuFangJiangLi（每日一次；配置 reTimes=7 = 活动 7 天各一次）
 *   2 加圈奖励 JiaQuanJiangLi（终身一次）
 *   3 游戏圈任务（AlipayActivitiesData2，每日一次，key 带 taskId；taskNeed=点赞次数）
 * 0/1/2 要求 AlipayActivitiesData1 行的 Number(type) == kind，否则视为脏请求。
 * 3 是**任务类**行，进度不在服务端：没传 gate 一律 needs_state（见 ClaimGate）。
 * 回包 IdMsg{str}：客户端只判 code，str 原样回 id。
 */
export function alipayClaim(
  p: object | null | undefined,
  kind: number,
  id: string,
  grant: Grant,
  now: number = Date.now(),
  gate?: ClaimGate,
): ClaimResult {
  const key = String(id ?? '').trim();
  const k = Number(kind);
  if (!key) return err('empty_id');
  if (k === 0 || k === 1 || k === 2) {
    const row = readTable('AlipayActivitiesData1').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    if (Number(row.type ?? -1) !== k) return err('kind_mismatch:' + key);
    const tag = k === 0 ? 'shou' : k === 1 ? 'fufang' : 'quan';
    const r = doClaim(p, '823:' + tag + ':' + key, k !== 1, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  if (k === 3) {
    const row = readTable('AlipayActivitiesData2').find((r) => r.id === key);
    if (!row) return err('unknown_id:' + key);
    // taskNeed = 每日点赞次数，服务端无计数源 -> gate 放行才发奖
    const ns = gateCheck(key, Number(row.taskNeed ?? 0), gate, { str: key });
    if (ns) return ns;
    const r = doClaim(p, '823:task:' + key, false, parseItems(row.item), grant, now);
    return { ...r, body: { str: key } };
  }
  return err('unknown_kind:' + String(kind));
}

/**
 * 829 支付宝 PC 端奖励（AlipayActivitiesData1 里 type=3 的 ZhiFuBaoPcJiangLi），终身一次。
 * 回包 IntMsg{it}：客户端只判 code，it 按契约回显 1 成功 / 0 失败。
 */
export function alipayPcClaim(
  p: object | null | undefined,
  id: string,
  grant: Grant,
  now: number = Date.now(),
): ClaimResult {
  const key = String(id ?? '').trim();
  if (!key) return err('empty_id', { it: 0 });
  const row = readTable('AlipayActivitiesData1').find((r) => r.id === key && Number(r.type ?? -1) === 3);
  if (!row) return err('unknown_id:' + key, { it: 0 });
  const r = doClaim(p, '829:pc', true, parseItems(row.item), grant, now);
  return { code: r.code, note: r.note, items: r.items, body: { it: r.code === PLATAD_CODE.ok ? 1 : 0 } };
}
