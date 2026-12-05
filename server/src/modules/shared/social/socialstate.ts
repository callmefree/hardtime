// 第 189 轮 Batch-A3：社交/邮件/聊天 + 公会 + 成长/Boss/挂机 共 15 个 S2C 的载荷构造。
//    社交/邮件/聊天：156 YJListInfo（邮件列表）/ 353 IntStrs（电视跑马灯）/ 354 IdMsg（删聊天）/
//                    372 NoticeHaoYouResp（好友申请）/ 379 HaoYouLiaoTianLog（好友聊天历史）
//    公会：          236 MemberInfoChangeResp / 242 IntMsg / 252 IntStrMsg / 255 BangPaiListResp / 272 IdMsg
//    成长/Boss/挂机：197 Int3Msg / 225 Int2Msg / 405 Int2StrMsg / 406 GuaJiLog / 407 GuJiStatistics
// 
//  纯映射层：只把存档 / 配置表变成协议对象，不发包、不写存档、不碰 ctx；字段名与类型全部照抄
//  proto/hot/gamepb.proto 对应 message（两表逐字段比对过，差异见下）。
// 
//  双表差异（其余 14 个号两表同形）：
//    197：HOT resp = Int3Msg{it1,it2,it3}，OLD resp = Int2Msg{it1,it2} —— 本模块只按 HOT 形状给 it3=0（天赋分支），
//         OLD 表下 it3 由 protobufjs 丢掉，不需要 handler 分支。
//    407：GuJiStatistics 的 expString(7)/expRateString(8) 是 HOT-only 键，OLD 表下被 proto.ts 的 coerce() 静默丢弃；
//         OLD 客户端读 exp/expRate 整数，HOT 客户端读 expString/expRateString，所以 8 个字段一律填满。
//    405：Int2StrMsg 两表都只有 strValue/intValue2/intValue，没有 intValue3 —— 客户端 i.refreshTimes 恒 undefined，
//         从不被渲染（client-hot 里只赋值不读），属既有差异，构造器不补。
// 
//  空 repeated 会变成 undefined（protobufjs defaults:false）：有内容的字段一律给真数组；语义上空的时候返回空数组，
//  由调用方决定这一帧不发（见 /workspace/.tmp/r189/impl-a3-wiring.md）。
import { readFileSync } from 'node:fs';
import { loadBossPoints } from '../../combat_scene/boss.ts';
import { getMonster } from '../../../core/monsters.ts';
import { zhanliOf } from '../../../core/playerview.ts';
import type { LtMsg } from '../../social/liaotian.ts';
import type { MailRecord, PlayerRecord } from '../../../core/store.ts';

/** 构造器入参不合法（缺 id / 时间不是秒 / 配置表没有该行）。index.ts 分发处已 try/catch，只会记日志不断连接。 */
export class SocialStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SocialStateError';
  }
}

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);

interface Tbl { cols: Map<string, number>; rows: string[][] }
const CACHE = new Map<string, Tbl>();

/** 读 server/data/config/<name>.txt：第 0 行列名、第 1 行类型、第 2 行起数据（同 worldview.ts / smshopinfo.ts）。 */
function table(name: string): Tbl {
  let t = CACHE.get(name);
  if (t) return t;
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const lines = readFileSync(new URL('../../../../data/config/' + name + '.txt', import.meta.url), 'utf8').split(NL);
    (lines[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < lines.length; i++) {
      const f = lines[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为 0 行，调用方按「配置缺失」抛错 */ }
  t = { cols, rows };
  CACHE.set(name, t);
  return t;
}

function at(t: Tbl, f: string[], k: string): string {
  const i = t.cols.get(k);
  return i === undefined ? '' : String(f[i] ?? '').trim();
}

function intOf(v: unknown, d = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
}

function strOf(v: unknown, d = ''): string {
  if (v === undefined || v === null) return d;
  const s = String(v).trim();
  return s === '' ? d : s;
}

/** 配置行按第一列 id 精确查找（各表 id 都是字符串键）。 */
function rowById(name: string, id: string): string[] | undefined {
  const t = table(name);
  const key = String(id ?? '').trim();
  if (!key) return undefined;
  return t.rows.find((r) => at(t, r, 'id') === key);
}

/** MsgData.msg 里的占位是 p{0}/zslv{p{1}} 这种 {n} 形式，返回需要的参数个数（max(n)+1）。 */
function braceCount(s: string): number {
  let max = -1;
  for (const m of String(s).matchAll(/\{(\d+)\}/g)) max = Math.max(max, Number(m[1]));
  return max + 1;
}

/** TuoGuanNoticeData.des 里用的是 %s（客户端 StringUtils.formatStr 只认 {n}，属客户端既有缺陷，我们只对齐下标）。 */
function percentCount(s: string): number {
  return (String(s).match(/%s/g) || []).length;
}

function hhmmss(ms: number): string {
  const d = new Date(ms);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return p2(d.getHours()) + ':' + p2(d.getMinutes()) + ':' + p2(d.getSeconds());
}

/* 第 189 轮 Batch-A3：============================= 社交 / 邮件 / 聊天 ============================== */

/** YJInfo（156 的一行）。time 必须是毫秒：客户端 MailDlg 用 DateUtils.formatTime2Date(Number(time)) -> new Date(ms)。 */
export interface SsMailOpt {
  /** 剩余有效时间文案（客户端原样拼在「剩余时间」+residueTime+「后过期」之间）；本项目邮件不过期，默认空串。 */
  residueTime?: string;
}

export function ssMailRow(rec: MailRecord, opt: SsMailOpt = {}) {
  const id = strOf(rec?.id);
  if (!id) throw new SocialStateError('156 邮件行缺 id');
  const title = strOf(rec?.title);
  if (!title) throw new SocialStateError('156 邮件 ' + id + ' 缺 title（客户端查不到配置就渲染空标题）');
  const time = Number(rec?.createdAt);
  if (!Number.isFinite(time) || time < 0) throw new SocialStateError('156 邮件 ' + id + ' 的 createdAt 必须是毫秒时间戳');
  const items = Array.isArray(rec?.items) ? rec.items : [];
  const status = intOf(rec?.status, 0);
  return {
    id,
    status,
    isHaveAttach: items.length > 0 && !rec?.claimed ? 1 : 0,
    type: intOf(rec?.type, 0),
    title,
    time: String(Math.trunc(time)),
    residueTime: strOf(opt.residueTime, ''),
    // 第 189 轮 Batch-A3：  客户端只用 fuJianType 选邮件图标（1 -> chengzhen_youxiang_icon_02，否则 _01）：有附件就给 1
    fuJianType: items.length > 0 ? 1 : 0,
  };
}


/** 客户端 MailDlg.updateView 固定显示 `count/100`（txtShu = getMailCount()+"/100"）⇒ 每个邮箱分页上限 100。
 *  系统邮件(type=1)与个人邮件(type=0)各自计数，超出时丢最旧的一封（拍卖行原有 slice(-100) 口径的收敛）。 */
export const MAIL_BOX_CAP = 100;

/** 追加一封邮件并按 type 维持 100 上限（不改入参数组）。 */
export function mailboxAppend(mails: MailRecord[], mail: MailRecord): MailRecord[] {
  const t = intOf(mail?.type, 0);
  const next = [...(mails ?? []), mail];
  const countOfType = () => next.filter((m) => intOf(m?.type, 0) === t).length;
  while (countOfType() > MAIL_BOX_CAP) {
    const i = next.findIndex((m) => intOf(m?.type, 0) === t);
    if (i < 0) break;
    next.splice(i, 1);
  }
  return next;
}

/** 156 YJListInfo：整包推送一个邮件箱。list 恒为真数组（可空，客户端会 concat）。 */
export function ssMailList(mailType: number, mails: MailRecord[], opt: SsMailOpt = {}) {
  const t = intOf(mailType, -1);
  if (t < 0) throw new SocialStateError('156 mailType 必须是非负整数');
  const list = (mails ?? []).map((r) => ssMailRow(r, opt));
  return {
    mailType: t,
    count: list.length,
    unreadCount: list.filter((r) => r.status !== 1).length,
    list,
  };
}

/** 邮件箱为空时的占位行：标题取真实配置 id（MailTitleAndBodyData.GuildJoin_Title「加入公会」），不编造文案。 */
export function ssMailPlaceholder(now = Date.now()): MailRecord {
  const t = table('MailTitleAndBodyData');
  const id = at(t, t.rows.find((r) => at(t, r, 'id') === 'GuildJoin_Title') ?? [], 'id');
  if (!id) throw new SocialStateError('156 MailTitleAndBodyData 缺 GuildJoin_Title（配置缺失，不可做）');
  return { id: 'sys-welcome', type: 0, status: 0, title: id, msg: '', items: [], createdAt: now };
}

/** 353 IntStrs：电视/跑马灯广播。msgId 必须命中 MsgData（客户端 showTvMsg 查不到直接 return）。 */
export function ssTvBroadcast(msgId: number | string, strs: string[] = []) {
  const t = table('MsgData');
  const row = rowById('MsgData', String(msgId));
  if (!row) throw new SocialStateError('353 MsgData 没有 id=' + msgId + ' 的行，客户端 showTvMsg 会直接 return');
  const need = braceCount(at(t, row, 'msg'));
  const arr = (strs ?? []).map((s) => strOf(s));
  // 第 189 轮 Batch-A3：  允许空数组（纯公告模板），但一旦给参数就必须够：缺参时客户端会把 p{n} 原样显示出来
  if (arr.length > 0 && arr.length < need)
    throw new SocialStateError('353 MsgData id=' + msgId + ' 需要 ' + need + ' 个 strs，只给了 ' + arr.length);
  // 第 189 轮 Batch-A3：客户端 MsgManager.showTvMsg(e) 用 e.id 去查 MsgData（t=S.getData(MsgData, e.id+'')），
  // 不回填 id 的话 id=0 查不到模板直接 return，广播永远不显示。
  return { id: intOf(msgId, 0), strs: arr };
}

/** 353 的配套信息：这条广播客户端的等级门槛/延迟/频道（lv 超过玩家等级时客户端不显示，别白推）。 */
export function ssTvMeta(msgId: number | string) {
  const t = table('MsgData');
  const row = rowById('MsgData', String(msgId));
  if (!row) throw new SocialStateError('353 MsgData 没有 id=' + msgId + ' 的行');
  return {
    id: intOf(at(t, row, 'id'), 0),
    needLv: intOf(at(t, row, 'lv'), 0),
    delayMs: intOf(at(t, row, 'delay'), 0),
    channel: intOf(at(t, row, 'channel'), 0),
    needStrs: braceCount(at(t, row, 'msg')),
  };
}

/** 354 IdMsg：删除某个玩家（senderId）在本地的全部聊天行；客户端按 item.senderId 过滤，不是聊天记录 id。 */
export function ssChatDelete(senderId: string) {
  const id = strOf(senderId);
  if (!id) throw new SocialStateError('354 str 必须是玩家 id（客户端拿它跟 senderId 比）');
  return { str: id };
}

/** 372 NoticeHaoYouResp 的入参：只声明这份载荷真正读到的字段，避免和 store.ts 的结构耦合。 */
export interface SsApplyInput {
  id: string;
  name: string;
  sex?: number;
  lv?: number;
  vip?: number;
  vocation?: number;
  guildName?: string;
  currSkillIndex?: number;
  zhanli?: number;
  touxiang?: string;
  guild?: { name?: string };
}

/** 372 好友申请通知：id 必须是真实玩家 id（客户端 friendApplyMap 以它做键，同意时回发 C2S_375{strs:[id]}）。 */
export function ssFriendApply(p: SsApplyInput) {
  const id = strOf(p?.id);
  if (!id) throw new SocialStateError('372 好友申请必须是真实玩家 id');
  const name = strOf(p?.name);
  if (!name) throw new SocialStateError('372 好友申请 ' + id + ' 缺 name');
  return {
    id,
    name,
    sex: intOf(p?.sex, 0),
    lv: intOf(p?.lv, 1),
    vip: intOf(p?.vip, 0),
    vocation: intOf(p?.vocation, 0),
    guildName: strOf(p?.guildName, strOf(p?.guild?.name, '')),
    currSkillIndex: intOf(p?.currSkillIndex, 0),
    zhanli: intOf(p?.zhanli, 0),
    touxiang: strOf(p?.touxiang, ''),
  };
}

/** 372 便利版：从 PlayerRecord 直接取（zhanli 用 playerview.zhanliOf 算，和 371 好友列表同口径）。 */
export function ssFriendApplyOf(p: PlayerRecord, opt: { vip?: number; touxiang?: string; currSkillIndex?: number } = {}) {
  return ssFriendApply({
    id: p?.id,
    name: p?.name,
    sex: p?.sex,
    lv: p?.lv,
    vocation: p?.vocation,
    guildName: p?.guild?.name ?? '',
    zhanli: zhanliOf(p),
    vip: opt.vip,
    touxiang: opt.touxiang,
    currSkillIndex: opt.currSkillIndex,
  });
}

/** 379 HaoYouLiaoTianLog：好友聊天历史。playerId 必须是已存在好友（客户端 getFriendById 为 null 时 f.name 直接崩）。 */
export function ssFriendChatHistory(playerId: string, msgs: LtMsg[]) {
  const peer = strOf(playerId);
  if (!peer) throw new SocialStateError('379 playerId 不能为空（客户端拿它查 SocialManager.getFriendById）');
  const list = (msgs ?? []).map((m) => {
    const from = strOf(m?.from);
    const msg = strOf(m?.msg);
    const time = Number(m?.time);
    if (!from) throw new SocialStateError('379 每一行的 id 是发送者 id，不能为空');
    if (!msg) throw new SocialStateError('379 第 ' + from + ' 行 msg 不能为空');
    if (!Number.isFinite(time) || time <= 0) throw new SocialStateError('379 time 必须是秒级时间戳');
    // 第 189 轮 Batch-A3：  客户端 ChatManager.formatChatTime 是 new Date(1e3*t)：给毫秒会画成 55000 年
    if (time > 1e11) throw new SocialStateError('379 time 超过 1e11，疑似毫秒，必须给秒：' + time);
    return { status: intOf(m?.status, 0), id: from, time: String(Math.trunc(time)), msg };
  });
  list.sort((a, b) => Number(a.time) - Number(b.time));
  return { playerId: peer, list };
}

/* 第 189 轮 Batch-A3：============================= 公会 ============================== */

/** 236 MemberInfoChangeResp：某成员职位变更。rank 1 会长 / 2 副会长 / 3 官员 / 4 普通成员（客户端用 >3 判普通）。 */
export function ssMemberRankChange(id: string, rank: number) {
  const who = strOf(id);
  if (!who) throw new SocialStateError('236 id 必须是玩家 id');
  const r = intOf(rank, 0);
  if (r < 1 || r > 4) throw new SocialStateError('236 rank 只允许 1..4，收到 ' + rank);
  return { id: who, rank: r };
}

/** 242 IntMsg：公会职位（FamilyJob）变更信号，客户端只要非 null 就刷新。 */
export function ssGuildPostSignal(it = 1) {
  return { it: intOf(it, 1) };
}

/** 252 IntStrMsg：入会/邀请结果。intValue=0 表示成功（客户端 0==intValue 才弹 GuildDlg），非 0 是失败码。 */
export function ssGuildJoinResult(ok: boolean, strValue = '') {
  return { intValue: ok ? 0 : 1, strValue: strOf(strValue, '') };
}

/** 255 BangPaiList 的一行（语义是「邀请我入帮的帮派」：id=帮派 id、bangPaiName=帮派名、name=会长名）。 */
export interface SsGuildInviteRow {
  guildId: string;
  guildName: string;
  leaderName: string;
  /** 邀请人名字（客户端 txtName）；store 的 g.invites 只记受邀人，没有邀请人字段，缺省用会长名兜底 */
  inviterName?: string;
  leaderVocation?: number;
  lv?: number;
  count?: number;
  limitLv?: number;
  auto?: number;
}

/** 255 BangPaiListResp：list 恒为真数组（客户端 this.datas=e.list 后直接遍历）。 */
export function ssGuildInviteList(rows: SsGuildInviteRow[]) {
  const list = (rows ?? []).map((r) => {
    const id = strOf(r?.guildId);
    const bangPaiName = strOf(r?.guildName);
    if (!id) throw new SocialStateError('255 每行都要 guildId（客户端同意时回发 C2S_254{strValue:id}）');
    if (!bangPaiName) throw new SocialStateError('255 帮派 ' + id + ' 缺 guildName');
    const leaderName = strOf(r?.leaderName);
    return {
      id,
      name: leaderName,
      lv: intOf(r?.lv, 1),
      bangPaiName,
      count: intOf(r?.count, 0),
      status: 0,
      lastTime: '',
      limitLv: intOf(r?.limitLv, 0),
      invitername: strOf(r?.inviterName, leaderName),
      auto: intOf(r?.auto, 0),
      vocation: intOf(r?.leaderVocation, 0),
    };
  });
  return { list };
}

/** 255 的便利版：扫描进程内所有公会，挑出 invites 里有我这个玩家的那些（g.invites 记的是受邀人）。 */
export interface SsGuildLike {
  id: string;
  name: string;
  lv?: number;
  limitLv?: number;
  auto?: number;
  members?: { id: string; name: string; rank: number; vocation?: number }[];
  invites?: { id: string; name: string }[];
}

export function ssGuildInvitesOf(meId: string, guilds: Iterable<SsGuildLike>, opt: { inviterOf?: (g: SsGuildLike) => string } = {}) {
  const me = strOf(meId);
  if (!me) throw new SocialStateError('255 需要当前玩家 id');
  const rows: SsGuildInviteRow[] = [];
  for (const g of guilds) {
    const gid = strOf(g?.id);
    const gname = strOf(g?.name);
    if (!gid || !gname) continue;
    if (!(g.invites ?? []).some((iv) => strOf(iv?.id) === me)) continue;
    const members = g.members ?? [];
    const leader = members.find((m) => m.rank === 1) ?? members[0];
    rows.push({
      guildId: gid,
      guildName: gname,
      leaderName: strOf(leader?.name, ''),
      leaderVocation: intOf(leader?.vocation, 0),
      inviterName: strOf(opt.inviterOf ? opt.inviterOf(g) : '', strOf(leader?.name, '')),
      lv: intOf(g.lv, 1),
      count: members.length,
      limitLv: intOf(g.limitLv, 0),
      auto: intOf(g.auto, 0),
    });
  }
  rows.sort((a, b) => a.guildId.localeCompare(b.guildId));
  return ssGuildInviteList(rows);
}

/** 272 IdMsg：帮派 BOSS 挑战刷新信号，str 是地图 id（C2S_272 的请求体也是 {str:mapId}）。 */
export function ssGuildBossRefresh(mapId: string) {
  const id = strOf(mapId);
  if (!id) throw new SocialStateError('272 str 必须是地图 id');
  const maps = new Set(loadBossPoints().map((b) => b.mapId));
  if (!maps.has(id)) throw new SocialStateError('272 ' + id + ' 不是 MonsterPointData 里的地图（可选 ' + [...maps].join('/') + '）');
  return { str: id };
}

/* 第 189 轮 Batch-A3：============================= 成长 / Boss / 挂机 ============================== */

/** 197 Int3Msg：天赋/技能点变更（HOT 形状；it3=0 走客户端的天赋分支，it3!=0 是 TBC 分支）。 */
export function ssTalentChange(it1: number, it2: number, it3 = 0) {
  const a = intOf(it1, -1);
  const b = intOf(it2, -1);
  if (a < 0 || b < 0) throw new SocialStateError('197 it1/it2 必须是非负整数');
  return { it1: a, it2: b, it3: intOf(it3, 0) };
}

/** 225 Int2Msg：声望等级。it1 = ShengWangData.type（10011 这种），it2 = 该 type 下的 lv（1..5）。 */
export function ssShengWangLevel(type: number, lv: number) {
  const t = table('ShengWangData');
  const ty = intOf(type, -1);
  const l = intOf(lv, -1);
  const hit = t.rows.find((r) => intOf(at(t, r, 'type'), -1) === ty && intOf(at(t, r, 'lv'), -1) === l);
  if (!hit) throw new SocialStateError('225 ShengWangData 没有 type=' + type + ' lv=' + lv + ' 的行');
  return { it1: ty, it2: l };
}

/** 405 Int2StrMsg：稀有精英刷新。strValue=MonsterPointData.id，intValue 0=存活，intValue2 是「秒」（客户端 ×1000）。 */
export function ssBossRefresh(pointId: string, alive: boolean, refreshSec: number) {
  const id = strOf(pointId);
  if (!id) throw new SocialStateError('405 strValue 必须是 MonsterPointData.id');
  if (!loadBossPoints().some((b) => b.id === id))
    throw new SocialStateError('405 ' + id + ' 不在 MonsterPointData（客户端 getAllXiYouBoss 按 config.index 排序会崩）');
  if (!getMonster(id))
    throw new SocialStateError('405 ' + id + ' 不在 MonsterData（客户端 showXiYouBossNotice 要查名字）');
  const sec = intOf(refreshSec, 0);
  if (sec < 0) throw new SocialStateError('405 intValue2 是刷新剩余秒数，不能为负');
  return { strValue: id, intValue: alive ? 0 : 1, intValue2: sec };
}

/** 406 GuaJiLog：挂机日志一条。type 必须命中 TuoGuanNoticeData（否则客户端 s.des 直接崩），log 用 @ 分隔。 */
export interface SsGuaJiRow {
  id: number;
  monsterId: string;
  mapId: string;
  x: number;
  y: number;
  lv: number;
  stamina: number;
  armor: number;
}

/** 推荐挂机怪（TuijianGuajiMonster，61 行）：取等级最接近的一行，平手取更小的 id。 */
export function ssGuaJiRecommend(lv: number): SsGuaJiRow {
  const t = table('TuijianGuajiMonster');
  const want = intOf(lv, 1);
  if (!t.rows.length) throw new SocialStateError('406 TuijianGuajiMonster 缺表，不可做');
  let best: SsGuaJiRow | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const r of t.rows) {
    const row: SsGuaJiRow = {
      id: intOf(at(t, r, 'id'), 0),
      monsterId: at(t, r, 'monsterId'),
      mapId: at(t, r, 'zuobiao').split(',')[0] || '',
      x: intOf(at(t, r, 'zuobiao').split(',')[1], 0),
      y: intOf(at(t, r, 'zuobiao').split(',')[2], 0),
      lv: intOf(at(t, r, 'lv'), 0),
      stamina: intOf(at(t, r, 'stamina'), 0),
      armor: intOf(at(t, r, 'armor'), 0),
    };
    if (!row.mapId || !row.monsterId) continue;
    const d = Math.abs(row.lv - want);
    if (d < bestD || (d === bestD && best && row.id < best.id)) { best = row; bestD = d; }
  }
  if (!best) throw new SocialStateError('406 TuijianGuajiMonster 没有合法行（缺 zuobiao/monsterId）');
  return best;
}

/** 第 189 轮 Batch-A3：
 *  406 GuaJiLog{time,type,log}。parts 是「时间之后」的参数：客户端把 log 按 @ 切开得到 a，
 *  再 formatStr(des, ...a) 顺序填 %s —— 所以 des 的第一个 %s 吃的是时间本身，parts 只能给剩余 %s 的个数。
 *  个数必须正好等于 percentCount(des) - 1：客户端 tbFormat 按 type 直接下标 a[1]、a[2]，
 *  少了会 TypeError，多了会错位。
 */
export function ssGuaJiLog(type: number, parts: string[], atMs = Date.now()) {
  const t = table('TuoGuanNoticeData');
  const ty = intOf(type, -1);
  const row = rowById('TuoGuanNoticeData', String(ty));
  if (!row) throw new SocialStateError('406 TuoGuanNoticeData 没有 id=' + type + ' 的行');
  const des = at(t, row, 'des');
  const need = percentCount(des);
  if (need < 1) throw new SocialStateError('406 type=' + ty + ' 的文案没有时间占位（首个 %s 会被时间吃掉）：' + des);
  const want = need - 1;
  const arr = (parts ?? []).map((s) => strOf(s));
  if (arr.length !== want)
    throw new SocialStateError('406 type=' + ty + ' 的文案要 ' + want + ' 个参数（不含时间），收到 ' + arr.length + '：' + des.replace(/<[^>]*>/g, ''));
  if (arr.some((s) => s === '') && want > 0)
    throw new SocialStateError('406 type=' + ty + ' 的参数不能有空串（tbFormat 会取名字/拼坐标）');
  // r314 Stage 4：官服 406 帧从不发 time 字段（20261123-1902 全段 5934 条 type=15 实测 fields 只有
  // type,log）—— 时间在 log 首段里，客户端 tbFormat 的 des 首个 %s 吃的是 log[0]。多发的 time 是
  // 字段级失真，去掉后官我 406 字段集完全一致。
  return { type: ty, log: [hhmmss(atMs), ...arr].join('@') };
}

/** 406 便利版：按玩家等级取推荐挂机点，产出一条 23「跑图前往挂机点：<mapId>」（客户端 tbFormat 会把 mapId 换成地图名）。 */
export function ssGuaJiGoLog(lv: number, atMs = Date.now()) {
  const r = ssGuaJiRecommend(lv);
  return ssGuaJiLog(23, [r.mapId], atMs);
}

/** 407 GuJiStatistics 的入参：8 个字段全给（HOT 读 expString/expRateString，OLD 读 exp/expRate）。 */
export interface SsGuJiStats {
  money?: number;
  moneyRate?: number;
  exp?: number;
  expRate?: number;
  monsterNum?: number;
  bossNum?: number;
  /** 客户端 MyUtils.formatNum2 先 Number() 再按 1e4/1e8 转万/亿，必须是可转数字的字符串 */
  expString?: string | number;
  expRateString?: string | number;
}

export function ssGuaJiStatistics(s: SsGuJiStats = {}) {
  const numStr = (v: unknown, d = '0') => {
    const raw = v === undefined || v === null || v === '' ? d : String(v);
    if (!Number.isFinite(Number(raw))) throw new SocialStateError('407 expString/expRateString 必须是数字字符串，收到 ' + String(v));
    return raw;
  };
  return {
    money: intOf(s?.money, 0),
    moneyRate: Number.isFinite(Number(s?.moneyRate)) ? Number(s?.moneyRate) : 0,
    exp: intOf(s?.exp, 0),
    expRate: intOf(s?.expRate, 0),
    monsterNum: intOf(s?.monsterNum, 0),
    bossNum: intOf(s?.bossNum, 0),
    expString: numStr(s?.expString, String(intOf(s?.exp, 0))),
    expRateString: numStr(s?.expRateString, String(intOf(s?.expRate, 0))),
  };
}