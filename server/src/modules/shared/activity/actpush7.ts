/**
 * 第 189 轮 Batch-A7：14 个「服务端从不下发 / 客户端有真实消费者」的 S2C 缺口。
 *
 *   572 篝火掉率             BonfireManager.updateBonFireData      Int2StrMsg(HOT) / IntStrMsg(旧表)
 *   573 篝火经验             BonfireManager.updateBonFireData      Int2Msg(HOT)    / IntMsg(旧表)
 *   1419 纷争魔塔踢人        GuildMoTaManager                      IdMsg
 *   1144 战场公告            BattlefrontView.showTeamWin           BattlefrontNotice
 *   1158 战场匹配失败        BattlefrontManager.dealMsg_1158       IntMsg
 *   952 幻境通关结算         HuanJingSettlementDlg.refresh         Int3StrMsg
 *   1640 / 1820 公会伤害飘字 GuildManager.dealMsg_1640（两号共用同一函数） Int2StrMsg
 *   928 五一寻宝十连         LabourDayXunBaoView.showTenReward     TanBaoInfo
 *   753 / 915 / 925 活动已关闭通知  MainHuoDongBtnView（载荷被忽略）   IntMsg
 *   1796 副本结束时间        FubenView（Number(str) - 1000*svrSec） IdMsg
 *   1342 回归任务进度        ReturnActivityManager.updateTask       Accepttask
 *
 * 本模块只做载荷构造与真实数据源取数：不写玩家存档、不改任何既有模块、不启动服务。
 * 依赖只有 node:fs 与纯逻辑模块（miscact / battlefront / huanjing），不 import ./index.ts。
 *
 * ---------------------------------------------------------------------------
 * 载荷不变量（每条都对应客户端一行真实代码，写错必崩或必静默丢失）
 * ---------------------------------------------------------------------------
 * (1) 572 的 intValue、573 的 it1 都是【绝对值赋值】，不是增量。
 *     client-hot/BonfireManager.ts updateBonFireData(e,t,n):
 *       if(e.it1) o.gouHuoExp = e.it1;                       // 573
 *       else ... for(...) { n.skillId == e.strValue && (n.loot = e.intValue) }   // 572
 *     传增量会把掉率覆盖成增量值、把经验重置成增量值。另外 e.it1 == 0 是 falsy，
 *     573 想「加 0 经验」客户端整支跳过，所以这里不对 0 做特殊处理。
 *     server/src/miscact.ts:247 的原注释写成「掉率增量」，与客户端实测矛盾，本模块按绝对值语义标注。
 *
 * (2) 572/573 必须在 HOT 表下才发：旧表 proto/msgmap.json 里 572=IntStrMsg（无 intValue2）、
 *     573=IntMsg（无 it1/it2），旧表下客户端读 e.it1 / e.intValue2 全是 undefined，
 *     573 更会因 it1 缺失整支不执行。接线时这两个号必须 isHot() 守卫（见 impl-a7-wiring.md）。
 *
 * (3) 1419 只推给当事人：客户端 0==t && e.str==selfId 才弹 SCRIPTFANYI000963
 *     「您已被移出纷争魔塔参赛队伍」。
 *
 * (4) 1144 的 type 3/4 会 getData(CollectData, e.tempId) 后直接读 .name；
 *     tempId 不在表里必崩，所以这里先查 CollectData 校验，查不到就返回 unknown-temp-id，宁可不发。
 *
 * (5) 1158 只认 it=1(匹配超时) / 2(准备超时,无法开始游戏) / 3(静默收匹配窗，不弹提示)。
 *
 * (6) 952 的 (intValue=type, intValue2=ceng) 必须能在 HuanjingPassRewardData 查到同一对，
 *     否则 getHuanjingFirstClearReward / getHuanjingSpeedArr 返回 undefined，previewList.setData(undefined) 崩。
 *
 * (7) 1640/1820 共用一个 builder：客户端 GuildManager 把两个 id 都注册到 dealMsg_1640，
 *     GuildLongPopDlg 只读 strValue 当伤害数字（formatNum）。当前服务端【没有】公会长的真实伤害台账
 *     （server/src/guildlong.ts 的 GlRoom 没有 dmg/harm 字段），所以本 builder 只接受调用方给的真实值，
 *     拿不到真实结算伤害时必须不推（返回 no-damage），不要拿战力/排行榜合成值冒充。
 *
 * (8) 928 的 items 必须至少 1 行：客户端 showTenReward 直接 showDlg(LabourDayShowRewardView, e.items)，
 *     连抽队列还会 rewardList.push(t.items[0])；空 repeated 在 defaults:false 下解成 undefined，
 *     客户端 .length / [0] 直接崩。tanBaoJiangChi[].intValue 也必须是 LabourDayJackpotData 真实 id
 *     （客户端 findIndex 后不判 -1 就写 .nowCount）。
 *
 * (9) 1796 的 str 是【毫秒】：客户端 Number(i.str) - 1000*getSvrTimeSecond() 起倒计时。
 *     给秒会放大 1000 倍，给 0/负数是负倒计时。本模块拒绝任何小于 1e12 的值（不是 13 位毫秒就别发）。
 *
 * (10) 1342 的 list[0] 必须存在：ReturnActivityRWView.renderItem 用 r.list[0].it2 当当前进度显示
 *      （分母取配置表 maxCount），status 1=进行中 / 2=可领 / 3=已领；id 必须是 HuiGuiActRWData 真实 ID
 *      （客户端 msg1342 会 getData(HuiGuiActRWData, id).type 分组）。
 *
 * ---------------------------------------------------------------------------
 * 返回值约定
 * ---------------------------------------------------------------------------
 * 每个 builder 返回 A7Result：
 *   { ok: true,  body }    body 已可直接 ctx.send(<id>, body, 0, uuid)
 *   { ok: false, reason }  数据源缺失 / 取值非法 —— 调用方必须不发送，绝不补假数据
 * reason 词表：no-table / no-data / unknown-id / unknown-round / unknown-jackpot / unknown-floor /
 *              unknown-temp-id / no-reward / no-damage / not-ms / bad-type / bad-it /
 *              empty-skill / empty-player / no-progress
 *
 * 配置表读取：首行表头、第二行类型行、其余数据行；分隔符是反引号（charCode 96）而不是竖线；
 * 行尾可能是 \r\n（Windows 导出），先归一化再切行。
 */
import { readFileSync } from 'node:fs';
import { gouLootPayload, gouExpPayload } from './miscact.ts';
import { bfNoticePayload } from './battlefront.ts';
import { hjRows } from '../../fuben_room/huanjing.ts';

const SEP = String.fromCharCode(96);

export type A7Row = Record<string, string>;

/** 本模块负责的 14 个 S2C 号（供探针与接线核对）。 */
export const A7_IDS = [572, 573, 1419, 1144, 1158, 952, 1640, 1820, 928, 753, 915, 925, 1796, 1342] as const;

export type A7Result<T> = { ok: true; body: T } | { ok: false; reason: string };

const ok = <T>(body: T): A7Result<T> => ({ ok: true, body });
const bad = <T>(reason: string): A7Result<T> => ({ ok: false, reason });

const tableCache = new Map<string, A7Row[] | null>();

/** 读 server/data/config/<name>.txt：返回数据行；表缺失/读失败返回 null（不是空数组）。 */
function readTable(name: string): A7Row[] | null {
  const hit = tableCache.get(name);
  if (hit !== undefined) return hit;
  let rows: A7Row[] | null = null;
  try {
    const text = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n');
    const lines = text.split('\n').filter((l) => l.length > 0);
    const head = (lines[0] ?? '').split(SEP);
    rows = lines.slice(2).map((line) => {
      const cells = line.split(SEP);
      const row: A7Row = {};
      for (let i = 0; i < head.length; i += 1) row[head[i]] = cells[i] === undefined ? '' : cells[i];
      return row;
    });
  } catch {
    rows = null;
  }
  tableCache.set(name, rows);
  return rows;
}

/** 取单元格字符串（列不存在时返回空串）。 */
function cell(row: A7Row | null | undefined, name: string): string {
  if (!row) return '';
  const v = row[name];
  return v === undefined ? '' : String(v);
}

/** 取单元格整数（缺失/空串/非数时返回 fallback）。 */
function intCell(row: A7Row | null | undefined, name: string, fallback: number): number {
  const raw = cell(row, name).trim();
  if (raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function intArg(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(String(v === undefined || v === null ? '' : v).trim());
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

// ===========================================================================
// 572 / 573 —— 篝火（BonfireManager）
// ===========================================================================

/**
 * 572 篝火掉率 Int2StrMsg{strValue: 技能id, intValue2: verNum, intValue: 绝对值掉率}。
 *
 * 客户端按 strValue 找 gouhuoSkill 行后直接 n.loot = e.intValue，是覆盖赋值，
 * 所以 lootAbs 必须是该技能累计后的掉率，而不是本次增量：调用方先算 old + delta 再传进来
 * （本模块不写存档、也不做累加，避免双写口径）。
 */
export function a7GouLootPayload(skillId: string, lootAbs: number, ver: number): A7Result<Record<string, unknown>> {
  const id = String(skillId === undefined || skillId === null ? '' : skillId).trim();
  if (id === '') return bad('empty-skill');
  // 复用 miscact.ts:248 的实现（字段名与 verNum 归一化已对齐 HOT 表），语义在这里按绝对值使用。
  return ok(gouLootPayload(id, lootAbs, ver));
}

/**
 * 573 篝火经验 Int2Msg{it1: 绝对值经验, it2: verNum}。
 *
 * 客户端 if(e.it1) o.gouHuoExp = e.it1 是覆盖赋值，所以 expAbs 必须是累计后的经验总量。
 * it1 传 0 时客户端整支跳过（falsy），等价于不发；本函数不拦 0，只保证类型是整数。
 */
export function a7GouExpPayload(expAbs: number, ver: number): A7Result<Record<string, unknown>> {
  return ok(gouExpPayload(expAbs, ver));
}

// ===========================================================================
// 1419 —— 纷争魔塔踢人（GuildMoTaManager）
// ===========================================================================

/**
 * 1419 IdMsg{str: 被踢玩家 playerId}。
 *
 * 客户端 0==t && e.str==selfId 才弹 SCRIPTFANYI000963「您已被移出纷争魔塔参赛队伍」。
 * 剔除点在 server/src/mota.ts:393 motaApply(kind=2 拒绝单人 / kind=5 全部拒绝)，
 * 接线时对每个被剔除的 playerId 单独发一帧（只推当事人，不要广播全场）。
 */
export function a7MotaKickPayload(playerId: string): A7Result<{ str: string }> {
  const id = String(playerId === undefined || playerId === null ? '' : playerId).trim();
  if (id === '') return bad('empty-player');
  return ok({ str: id });
}

// ===========================================================================
// 1144 —— 战场公告（BattlefrontView.showTeamWin）
// ===========================================================================

/**
 * 1144 BattlefrontNotice{type, tempId, team}。
 *
 *   type=1 红方阵营即将获得胜利（只读 type）
 *   type=2 蓝方阵营即将获得胜利（只读 type）
 *   type=3 据点被占领：getData(CollectData, tempId).name + team(1 红 / 2 蓝)
 *   type=4 据点失去：getData(CollectData, tempId).name
 *
 * type 3/4 的 tempId 必须先命中 CollectData.txt，否则客户端读 .name 直接崩。
 * 复用 server/src/battlefront.ts:295 bfNoticePayload 保证字段名与既有实现一致。
 */
export function a7BfNoticePayload(type: number, tempId: string, team: number): A7Result<Record<string, unknown>> {
  const t = intArg(type, -1);
  if (t === 1 || t === 2) return ok(bfNoticePayload(t, '', 0));
  if (t !== 3 && t !== 4) return bad('bad-type');
  const id = String(tempId === undefined || tempId === null ? '' : tempId).trim();
  if (id === '') return bad('unknown-temp-id');
  const rows = readTable('CollectData');
  if (!rows) return bad('no-table');
  if (!rows.some((r) => cell(r, 'id') === id)) return bad('unknown-temp-id');
  return ok(bfNoticePayload(t, id, intArg(team, 0)));
}

// ===========================================================================
// 1158 —— 战场匹配失败（BattlefrontManager.dealMsg_1158）
// ===========================================================================

/**
 * 1158 IntMsg{it}，客户端实测：
 *   it=1 弹 SCRIPTFANYI000935「匹配超时」
 *   it=2 弹 SCRIPTFANYI000936「准备超时,无法开始游戏」
 *   it=3 不弹提示，只静默收匹配窗（正常取消/结束走这条）
 * 三条分支都会立刻补发 C2S_1146，服务端只需给出 it，不要附带其他字段。
 */
export function a7BfMatchEndPayload(it: number): A7Result<{ it: number }> {
  const v = intArg(it, 0);
  if (v !== 1 && v !== 2 && v !== 3) return bad('bad-it');
  return ok({ it: v });
}

// ===========================================================================
// 952 —— 幻境通关结算（HuanJingSettlementDlg.refresh）
// ===========================================================================

export interface A7HjSettleBody {
  intValue2: number;
  intValue3: number;
  intValue: number;
  strValue: string;
}

/**
 * 952 Int3StrMsg{intValue2: ceng, intValue3: 1 胜利/0 失败, intValue: type, strValue: '1' 满层/'0' 未满}。
 *
 * 客户端 refresh 用 (intValue, intValue2) 当键查 HuanjingPassRewardData（建表键是 type + '_' + ceng），
 * 这一对必须真实存在，否则 previewList.setData(undefined) 崩。失败分支(intValue3=0)会在 2s 后
 * 自动 onClickHandler(2) 退出，属正常表现，不需要额外字段。
 */
export function a7HjSettlePayload(type: number, ceng: number, win: boolean, maxed = false): A7Result<A7HjSettleBody> {
  const t = intArg(type, 0);
  const c = intArg(ceng, 0);
  if (t <= 0 || c <= 0) return bad('unknown-floor');
  const rows = hjRows();
  if (!rows.length) return bad('no-table');
  if (!rows.some((r) => r.type === t && r.ceng === c)) return bad('unknown-floor');
  return ok({ intValue2: c, intValue3: win ? 1 : 0, intValue: t, strValue: maxed ? '1' : '0' });
}

/** 952 便捷入口：直接吃 hjRows() 的一行（type/ceng 都来自真实配置行，天然配不错）。 */
export function a7HjSettleRowPayload(
  row: { type: number; ceng: number } | null | undefined,
  win: boolean,
  maxed = false,
): A7Result<A7HjSettleBody> {
  if (!row) return bad('unknown-floor');
  return a7HjSettlePayload(row.type, row.ceng, win, maxed);
}

// ===========================================================================
// 1640 / 1820 —— 公会（长 / 终极 Boss）伤害飘字弹窗
// ===========================================================================

/** 1640 与 1820 在客户端共用 dealMsg_1640（GuildManager 注册了两次），必须同一份载荷。 */
export const A7_GUILD_LONG_POP_IDS = [1640, 1820] as const;

/**
 * 1640 / 1820 Int2StrMsg{strValue: 伤害数字}。
 *
 * 客户端 GuildLongPopDlg.refresh 只读 strValue：this.lbHarm.string = formatNum(t.strValue)，
 * 随后 5s 倒计时自动退出并补发 C2S_214；type 等字段没有消费者。
 *
 * 真实伤害来源：server/src/guildlong.ts 的 GlRoom 目前没有 dmg/harm 字段（只有 teams/ready/starts），
 * 也没有任何一次真实战斗结算写台账，所以本 builder 不接受估算值：调用方拿不到真实结算伤害时
 * 必须放弃发送（no-damage），不要拿战力/排行榜合成值冒充玩家伤害。
 * 接线建议（需主代理新增 store 字段）：在 GlRoom 旁挂 dmg: Record<playerId, number> 台账，
 * 每次结算后对本房间成员各发一帧 1640/1820（strValue = 该玩家本场总伤害）。
 */
export function a7GuildLongPopPayload(damage: number | string | null | undefined): A7Result<{ strValue: string }> {
  let n = NaN;
  if (typeof damage === 'number') n = damage;
  else if (typeof damage === 'string') n = Number(damage.trim());
  if (!Number.isFinite(n) || n < 0) return bad('no-damage');
  return ok({ strValue: String(Math.trunc(n)) });
}

// ===========================================================================
// 928 —— 五一寻宝十连（LabourDayXunBaoView.showTenReward）
// ===========================================================================

export interface A7TanBaoOpts {
  /** 轮次 = LabourDayXunBaoData.roundNum；缺省取表里第一行。必须是表里真实存在的轮次。 */
  roundNum?: number;
  /** 抽中的奖池 id = LabourDayJackpotData.id；缺省取与轮次同 treasureType 的第一行。 */
  jackpotId?: string | number;
  /** 当前轮内已抽次数（客户端 +1 后与 changeDrawNum 比较；从 0 开始给）。 */
  count?: number;
  /** 活动期间累计抽数（客户端只拿去拼文本）。 */
  sumCount?: number;
  /** 各奖池已抽计数（键是奖池 id 字符串）；缺省全 0，即真实零进度，不编造。 */
  nowCountOf?: (jackpotId: string) => number | null;
}

function parseRewardPair(raw: string): { tempId: string; count: number } | null {
  const parts = String(raw === undefined || raw === null ? '' : raw).split(',');
  const tempId = String(parts[0] === undefined ? '' : parts[0]).trim();
  if (tempId === '') return null;
  const rawCount = String(parts[1] === undefined ? '' : parts[1]).trim();
  const n = rawCount === '' ? 1 : Number(rawCount);
  const count = Number.isFinite(n) && n > 0 ? Math.trunc(n) : 1;
  return { tempId, count };
}

/** ItemInfo 的最小合法行（客户端读 tempId / count，其余字段只是避免 undefined）。 */
function itemInfoOf(pair: { tempId: string; count: number }, uuid: string): Record<string, unknown> {
  return {
    tempId: pair.tempId,
    uuid,
    count: pair.count,
    createTime: '',
    currIndexX: 0,
    currIndexY: 0,
    isBind: 0,
    itemLv: 1,
    zhanli: 0,
    isRandomAttr: 1,
    mainAttr: [],
  };
}

/**
 * 928 TanBaoInfo{tanBaoLunCi, tanBaoCount, tanBaoJiangChi[], items[], tanBaoSumCount}。
 *
 * 客户端硬约束（client-hot/LabourDayXunBaoView.ts）：
 *   a) items 至少 1 行：showTenReward 直接 showDlg(LabourDayShowRewardView, e.items)，
 *      连抽队列还会 rewardList.push(t.items[0])，空数组必崩。
 *   b) tanBaoLunCi 必须命中 LabourDayXunBaoData.roundNum：客户端 find 之后直接读
 *      .treasureType / .changeDrawNum，找不到就是 undefined 崩。
 *   c) tanBaoJiangChi[].intValue 必须是 LabourDayJackpotData 真实 id：客户端 findIndex 后
 *      不判 -1 就 [n].nowCount = Number(strValue)。
 * items 取真实奖池 reward（LabourDayJackpotData.reward 形如 I0120041,3）；
 * LabourDayXunBaoData.specificReward 实测 101 行全空，不能当 items 来源。
 */
export function a7TanBaoPayload(opts: A7TanBaoOpts = {}): A7Result<Record<string, unknown>> {
  const rounds = readTable('LabourDayXunBaoData');
  if (!rounds) return bad('no-table');
  if (!rounds.length) return bad('no-data');
  const wantRound = opts.roundNum === undefined ? null : intArg(opts.roundNum, -1);
  const round = wantRound === null ? rounds[0] : rounds.find((r) => intCell(r, 'roundNum', -1) === wantRound);
  if (!round) return bad('unknown-round');

  const jackpots = readTable('LabourDayJackpotData');
  if (!jackpots) return bad('no-table');
  if (!jackpots.length) return bad('no-data');

  const treasureType = intCell(round, 'treasureType', 1);
  const sameType = jackpots.filter((r) => intCell(r, 'treasureType', 1) === treasureType);
  const pool = sameType.length ? sameType : jackpots;

  const wantJackpot = opts.jackpotId === undefined ? '' : String(opts.jackpotId).trim();
  const jackpot = wantJackpot === '' ? pool[0] : pool.find((r) => cell(r, 'id').trim() === wantJackpot);
  if (!jackpot) return bad('unknown-jackpot');

  const pair = parseRewardPair(cell(jackpot, 'reward'));
  if (!pair) return bad('no-reward');

  const jiangChi: { intValue: number; strValue: string }[] = [];
  for (const r of pool) {
    const id = intCell(r, 'id', -1);
    if (id < 0) continue;
    const raw = opts.nowCountOf ? opts.nowCountOf(String(id)) : 0;
    const now = raw === null || !Number.isFinite(raw) ? 0 : Math.max(0, Math.trunc(raw));
    jiangChi.push({ intValue: id, strValue: String(now) });
  }
  if (!jiangChi.length) return bad('no-data');

  return ok({
    tanBaoLunCi: intCell(round, 'roundNum', 1),
    tanBaoCount: Math.max(0, intArg(opts.count === undefined ? 0 : opts.count, 0)),
    tanBaoJiangChi: jiangChi,
    items: [itemInfoOf(pair, 'a7-tanbao-0')],
    tanBaoSumCount: Math.max(0, intArg(opts.sumCount === undefined ? 0 : opts.sumCount, 0)),
  });
}

// ===========================================================================
// 753 / 915 / 925 —— 活动已关闭通知（MainHuoDongBtnView）
// ===========================================================================

/**
 * 三个号与活动窗口的对应关系（客户端按钮 / 弹窗已实测）：
 *   753 → SpringDlg      ，窗口 id = chunjie_huodong
 *   915 → AprilFoolsDlg  ，窗口 id = aprilFools_huodong
 *   925 → LabourDayDlg   ，窗口 id = wuYi_huodong（928 的 refresh 也读这一行）
 */
export const A7_ACTIVITY_CLOSED_IDS: Record<number, string> = {
  753: 'chunjie_huodong',
  915: 'aprilFools_huodong',
  925: 'wuYi_huodong',
};

/**
 * 753 / 915 / 925 的载荷：客户端回调是 (t,e) => { 0 == t && (...) }，完全不读 e，
 * 只把对应按钮 active=false 并关掉已打开的活动弹窗，所以统一给 IntMsg{it:0}
 * （753 在旧表也是 IntMsg，三号同形）。
 */
export function a7ActivityClosedPayload(): A7Result<{ it: number }> {
  return ok({ it: 0 });
}

export interface A7ActivityGate {
  closed: boolean;
  openMs: number;
  endMs: number;
}

/**
 * 推送闸门：只有活动窗口已经结束才允许推「已关闭」，否则会把正在进行的活动按钮搞反。
 * 数据源 server/data/config/activityOpenTimeData.txt，
 * 列为 id / name / opentime / endtime / serverDay，时间为 Unix 秒。
 * 返回 openMs / endMs（毫秒）便于接线方打日志与单测。
 * 未开场（now 小于 openMs）时 closed=false：不要在开播前误推关闭把入口掐掉。
 */
export function a7ActivityClosedGate(msgId: number, now = Date.now()): A7Result<A7ActivityGate> {
  const actId = A7_ACTIVITY_CLOSED_IDS[intArg(msgId, -1)];
  if (!actId) return bad('unknown-id');
  const rows = readTable('activityOpenTimeData');
  if (!rows) return bad('no-table');
  const row = rows.find((r) => cell(r, 'id').trim() === actId);
  if (!row) return bad('no-table');
  const openSec = intCell(row, 'opentime', 0);
  const endSec = intCell(row, 'endtime', 0);
  if (endSec <= 0) return bad('no-data');
  return ok({ closed: now >= endSec * 1000, openMs: openSec * 1000, endMs: endSec * 1000 });
}

/**
 * 通用活动窗口（733 春节大红包等「窗口开着才推」的号复用）。
 * 与 a7ActivityClosedGate 同源（activityOpenTimeData），但按活动 id 直接查、不绑 msgId。
 * 返回 openMs / endMs 毫秒边界；closed 只表示「已结束」，是否在窗口内由接线方 judge：
 * openMs <= now < endMs。
 */
export function a7ActivityWindow(actIdRaw: unknown, now = Date.now()): A7Result<A7ActivityGate> {
  const actId = String(actIdRaw ?? '').trim();
  if (!actId) return bad('unknown-id');
  const rows = readTable('activityOpenTimeData');
  if (!rows) return bad('no-table');
  const row = rows.find((r) => cell(r, 'id').trim() === actId);
  if (!row) return bad('no-table');
  const openSec = intCell(row, 'opentime', 0);
  const endSec = intCell(row, 'endtime', 0);
  if (endSec <= 0) return bad('no-data');
  return ok({ closed: now >= endSec * 1000, openMs: openSec * 1000, endMs: endSec * 1000 });
}

// ===========================================================================
// 1796 —— 副本活动结束时间（FubenView 的结束计时器）
// ===========================================================================

/**
 * 1796 IdMsg{str: 结束时间}，字段是 str（不是 strValue）。
 *
 * 客户端 const n = Number(i.str) - 1e3 * getSvrTimeSecond(); startTimer(n, -1, true)
 * 所以 str 必须是 13 位毫秒串：给秒会放大 1000 倍，给 0 / 负数是负倒计时。
 * 本函数拒绝小于 1e12 的值（不做秒转毫秒的隐式换算，避免把上游单位 bug 藏起来）。
 * 上游真实取值点：server/src/fubenflow.ts:795 的 endTime。
 */
export function a7FubenEndTimePayload(endMs: number | string | null | undefined): A7Result<{ str: string }> {
  let n = NaN;
  if (typeof endMs === 'number') n = endMs;
  else if (typeof endMs === 'string') n = Number(endMs.trim());
  if (!Number.isFinite(n)) return bad('no-data');
  const ms = Math.trunc(n);
  if (ms < 1e12) return bad('not-ms');
  return ok({ str: String(ms) });
}

// ===========================================================================
// 1342 —— 回归活动任务进度（ReturnActivityManager.updateTask）
// ===========================================================================

export interface A7HgTaskBody {
  id: string;
  status: number;
  list: { it1: number; it2: number }[];
}

/**
 * 1342 Accepttask{id: 任务id, status: 1 进行中 / 2 可领 / 3 已领, list: [{it1, it2}]}。
 *
 * 客户端硬约束（ReturnActivityManager.updateTask / ReturnActivityRWView.renderItem）：
 *   a) taskData.findIndex(e => e.id == t.id)，所以 id 必须是 HuiGuiActRWData 的 ID 字符串。
 *   b) r.list[0].it2 当当前进度显示（分母取配置表 maxCount），list 为空直接崩。
 *   c) msg1342 会 getData(HuiGuiActRWData, t.id).type 分组红点，所以 id 必须在表里。
 *   进度取值：progressOf 返回 null 表示本服没有该任务进度台账，整体返回 no-progress 不发送；
 *   不传 progressOf 时按真实零进度构造（it2=0, status=1），因为本服目前没有任何回归进度落库。
 * it1 客户端不读（只有 it2 当进度），保留 0 作为扩展位，避免 repeated 行里出现 undefined。
 */
export function a7HgTaskPayload(
  taskId?: string | number,
  progressOf?: (row: A7Row) => number | null,
): A7Result<A7HgTaskBody> {
  const rows = readTable('HuiGuiActRWData');
  if (!rows) return bad('no-table');
  if (!rows.length) return bad('no-data');
  const want = taskId === undefined || taskId === null ? '' : String(taskId).trim();
  const row = want === '' ? rows[0] : rows.find((r) => cell(r, 'ID').trim() === want);
  if (!row) return bad('unknown-id');
  const target = Math.max(1, intCell(row, 'maxCount', 1));
  let cur = 0;
  if (progressOf) {
    const raw = progressOf(row);
    if (raw === null || !Number.isFinite(raw)) return bad('no-progress');
    cur = Math.max(0, Math.min(target, Math.trunc(raw)));
  }
  return ok({ id: cell(row, 'ID').trim(), status: cur >= target ? 2 : 1, list: [{ it1: 0, it2: cur }] });
}

/** 全量回归任务的 1342 体（接线方按行各推一帧；任何一行取不到进度就整体 no-progress）。 */
export function a7HgTaskPayloads(progressOf?: (row: A7Row) => number | null): A7Result<A7HgTaskBody[]> {
  const rows = readTable('HuiGuiActRWData');
  if (!rows) return bad('no-table');
  if (!rows.length) return bad('no-data');
  const out: A7HgTaskBody[] = [];
  for (const row of rows) {
    const id = cell(row, 'ID').trim();
    if (id === '') continue;
    const one = a7HgTaskPayload(id, progressOf);
    if (!one.ok) return bad(one.reason);
    out.push(one.body);
  }
  if (!out.length) return bad('no-data');
  return ok(out);
}
