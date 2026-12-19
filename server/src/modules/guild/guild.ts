/**
 * 帮派（公会）。单机模式下帮派由玩家自己创建，成员只有自己 + 一个演示申请者。
 *
 * 协议（client-js/GuildManager.ts）：
 *   233（无请求体）→ ShowBangPaiInfoResp  帮派信息（没帮派时回「未加入」占位）
 *   234（服务端推送）→ BangPaiInfoChangeResp 等级/公告/资金变化
 *   237 Str2Msg{strValue:帮派名, strValue2:公告} → 无响应，成功后推 233 + 234
 *   240 IntStrMsg{intValue:页码} → MemberListResp{time, list[BangPaiMemberBuilder], Information[]}
 *   250（无请求体）→ BangPaiApplyResp{list[BangPaiApplyList]}
 *   274（无请求体）→ BangPaiBossListResp{bossInfo[BangPaiBossInfo]}
 */
import { readFileSync } from 'node:fs';
import type { ItemRecord, PlayerRecord } from '../../core/store.ts';
import { zhanliOf } from '../../core/playerview.ts';
import { gsFamilyConst } from './guildskill.ts';
// r349 Batch 11C：273 周资金增量台账的周键与帮派矿/公会 boss 同一套周历。
import { gmWeekOf } from './guildmine.ts';

export interface GuildMember {
  id: string;
  name: string;
  lv: number;
  vocation: number;
  rank: number;
  zhanli: number;
  weekCount: number;
  tatalContributor: number;
  /** 第 189 轮 Batch-B5：可用帮派贡献（net_guild_gongxian=20001）。捐献累加，262 学技能扣减；
   *  与 tatalContributor（历史总量，240 列表里的 allCount）分开记，扣减不会让成员贡献总量倒退。 */
  gongXian?: number;
}

export interface GuildState {
  id: string;
  name: string;
  lv: number;
  money: number;
  notice: string;
  members: GuildMember[];
  /** 自动收人开关（249 设置） */
  auto?: number;
  /** 入会等级门槛（249 设置） */
  limitLv?: number;
  /** 待审批的入会申请 */
  applies?: { id: string; name: string; lv: number; zhanli: number; vocation: number; touxiang: string }[];
  /** 历史捐献次数（绑金 / 绑钻；240/258 的 moneyJXNum/goldJXNum 仍读它，保持老语义） */
  donate?: { money: number; gold: number };
  /** r349 Batch 11C：本周捐献次数（273 awardsCondition=10/15 门槛口径，周键 gmWeekOf().key；money 字段名沿用历史结构） */
  donateWeek?: { key: string; money: number };
  /** r318 Stage 2a：**当日**捐献次数台账（键 = Familydonateitem.id）。
   *  向后兼容：老 world.json 里没有这个字段 ⇒ 读时惰性按「今日 0 次」重建（不升版本号、不迁移老档）。 */
  donateDay?: { dayKey: string; counts: Record<string, number> };
  /** 帮派仓库 */
  store?: ItemRecord[];
  /** 帮派技能等级（266：strValue=技能id, intValue=已学等级） */
  skills?: Record<string, number>;
  /** 第 189 轮 Batch-B5：技能品阶（266 的 intValue2 / 283 的 intValue），按技能 id 记 */
  skillGrades?: Record<string, number>;
  /** 帮派动态（263），eventParam = 13 位时间戳 + "," + 参数串 */
  log?: { eventId: string; eventParam: string }[];
  /** 第 77 轮：别人收到的入会邀请（256 写入，被邀请人在线时推 S2C_235 邀请数） */
  invites?: { id: string; name: string; lv: number; vocation: number; zhanli: number }[];
  /** 第 77 轮：弹劾会长投票（247 写入，votes 是发起者的 playerId） */
  impeach?: { votes: string[]; startAt?: number };
}

/** 第 221 轮：删除 DEMO_APPLY（g-apply-1 伪造申请者）。它会写脏真台账——251 能把这条假申请批成
 * lv8/战力1200 的伪成员并 world.save()；而真链路（232 applyToGuild / 267 / 251 approveIntoGuild）全在仓库，
 * 伪造行没有存在理由（踩 R5）。空申请列表改由「250 整帧不发 + 233 的 list 字段承载空数组」处理。 */

export function memberBuilder(m: GuildMember) {
  return {
    id: m.id, name: m.name, lv: m.lv, vocation: m.vocation, rank: m.rank,
    zhanDouLi: m.zhanli, allCount: m.tatalContributor, status: 1,
    tatalContributor: m.tatalContributor, touxiangId: '', weekCount: m.weekCount,
  };
}

export function memberOfPlayer(p: PlayerRecord): GuildMember {
  return {
    id: p.id, name: p.name, lv: p.lv, vocation: p.vocation, rank: 1,
    // batch63：公会成员列表战力迁到 zhanliOf（含已穿装备实例战力），与角色面板/组队同源；
    // 旧值 1000+lv*20 漏装备，是「假战力」。真玩家总有 items 字段，zhanliOf 对其安全。
    zhanli: zhanliOf(p), weekCount: 0, tatalContributor: 0, gongXian: 0,
  };
}

/** ShowBangPaiInfoResp：没帮派时也要发（客户端 setGuildInfo 直接吃） */
export function guildInfoPayload(p: PlayerRecord) {
  const g = p.guild;
  if (!g) {
    return {
      lv: 0, bangpaiName: '', name: '', count: 0, rank: 0, auto: 1, limitLv: 10,
      money: '0', info: '单机模式未加入帮派，可在帮派界面自建', otherCount: 0, guildId: '',
      list: [], moneyJXNum: 0, goldJXNum: 0, weekJXNum: 0,
    };
  }
  // 第 189 轮 Batch-A3：rank 原来硬编码 1（会长），新成员入会拿到 S2C_236 rank=4 后，
  // 紧随其后的 S2C_233 广播又把人刷回会长视图（见 251 审批后 broadcastGuildState）。
  // 按成员表真实 rank 取值，查不到（离线/占位成员）才退回 1 保持旧行为。
  const me = (g.members ?? []).find((m) => m.id === p.id);
  return {
    lv: g.lv,
    bangpaiName: g.name,
    name: g.name,
    count: g.members.length,
    rank: me?.rank ?? 1,
    auto: 1,
    limitLv: 10,
    money: String(g.money),
    info: g.notice,
    otherCount: 0,
    guildId: g.id,
    list: g.applies ?? [],
    // r349 Batch 11C：客户端 GuildManager.dealMsg_248 用 erveryJuanXianCount - moneyJXNum 判捐献红点 ⇒
    // moneyJXNum/goldJXNum 是「今日已捐次数」（Familydonateitem 行 id 1/2 的当日计数），不是历史次数。
    // weekJXNum 是「本周捐献次数」（273 门槛 awardsCondition=10/15，随 gmWeekOf 重置；原名沿用客户端字段）。
    moneyJXNum: Number(donateDayOf(g, Date.now()).counts['1'] ?? 0),
    goldJXNum: Number(donateDayOf(g, Date.now()).counts['2'] ?? 0),
    weekJXNum: weekDonateMoneyOf(g, Date.now()),
  };
}

export function newGuild(p: PlayerRecord, name: string, notice: string): GuildState {
  return {
    id: `g${Date.now().toString(36).slice(-6)}`,
    name: name || `${p.name}的帮派`,
    lv: 1,
    money: 0,
    notice: notice || '欢迎加入本帮派',
    members: [memberOfPlayer(p)],
    auto: 1,
    limitLv: 10,
    applies: [],
    donate: { money: 0, gold: 0 },
    log: [],
  };
}

/** 捐献配置行：`Familydonateitem.txt` = id`type`count`contribute`money`everyCount。
 *  type = 消耗货币 id（10002 绑金 / 10004 绑钻）；count=扣多少；contribute=贡献；
 *  money=帮派资金增量；everyCount=每日次数上限。
 *
 *  r318 Stage 2a（r290 §5 P0-3）：此前这里是写死的 DONATE_COST{10002:1000,10004:100} /
 *  DONATE_CONTRIB{10002:100,10004:200}，与表里「捐 500 / 贡献 +50 / 资金 +100 / 每日 10 次」不符，
 *  且没有每日次数与资金上限 ⇒ 帮派资金可无限刷；客户端 GuildJuanXianUI 按表显示「捐 500/+50」，
 *  前后端也就一直对不上（P1-10）。现在数值、上限、次数全部只从表里取。 */
export interface DonateRow { id: number; type: number; count: number; contribute: number; money: number; everyCount: number }
const DN_SEP = String.fromCharCode(96);
let DN_ROWS: DonateRow[] | null = null;
export function donateRows(): DonateRow[] {
  if (DN_ROWS) return DN_ROWS;
  let txt = '';
  try { txt = readFileSync(new URL('../../../data/config/Familydonateitem.txt', import.meta.url), 'utf8'); } catch { DN_ROWS = []; return DN_ROWS; }
  DN_ROWS = txt.replace(/\r\n/g, '\n').split('\n').filter((x) => x.length).slice(2)
    .map((line) => {
      const c = line.split(DN_SEP);
      return {
        id: Number(c[0] ?? 0) || 0, type: Number(c[1] ?? 0) || 0, count: Number(c[2] ?? 0) || 0,
        contribute: Number(c[3] ?? 0) || 0, money: Number(c[4] ?? 0) || 0, everyCount: Number(c[5] ?? 0) || 0,
      };
    })
    .filter((r) => r.id > 0 && r.type > 0);
  return DN_ROWS;
}
export function donateRowOf(type: number): DonateRow | null {
  return donateRows().find((r) => r.type === Number(type)) ?? null;
}
/** 货币 id → 玩家字段（10002 绑金 / 10004 绑钻）。 */
export const DONATE_CURRENCY: Record<number, 'money' | 'gold'> = { 10002: 'money', 10004: 'gold' };
/** 本地日键（与 dailytask 的 dailyDayKey 同口径：服务器本地 00:00 重置）。 */
function donateDayKeyOf(now: number): string {
  const d = new Date(now);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
/** 当日捐献台账（缺失/跨日 ⇒ 按今日 0 次重建；老档无该字段也不会报错）。 */
export function donateDayOf(g: GuildState, now: number): { dayKey: string; counts: Record<string, number> } {
  const dk = donateDayKeyOf(now);
  const cur = g.donateDay;
  if (!cur || cur.dayKey !== dk || typeof cur.counts !== 'object' || !cur.counts) {
    g.donateDay = { dayKey: dk, counts: {} };
  }
  return g.donateDay!;
}
/** 帮派资金上限 FamilyConstData.maxMoney（缺表 ⇒ 0 表示不夹）。 */
export function familyMaxMoney(): number {
  const raw = Number(gsFamilyConst('maxMoney'));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

export interface GuildDonateResult {
  ok: boolean; reason?: string; row?: DonateRow;
  used?: number; limit?: number; currency?: 'money' | 'gold';
  money?: number; gold?: number; gongXian?: number; guildMoney?: number;
}

/** C2S_239 捐献：读表 → 校验每日次数 → 扣货币 → 加资金（夹上限）→ 加贡献与当日次数。
 *  r318 Stage 2a：`inferred` —— 「每日次数」用的是自然日（服务器本地 00:00），
 *  官服样本里没有跨日捐献反例，重置口径按本地日推断（与日常/活跃度同口径）。 */
export function guildDonate(p: PlayerRecord, typeRaw: unknown, now: number): GuildDonateResult {
  const g = p.guild;
  if (!g) return { ok: false, reason: 'no-guild' };
  const row = donateRowOf(Number(typeRaw));
  if (!row) return { ok: false, reason: 'bad-type' };
  const currency: 'money' | 'gold' = DONATE_CURRENCY[row.type] ?? 'money';
  const day = donateDayOf(g, now);
  const used = Number(day.counts[String(row.id)] ?? 0);
  if (row.everyCount > 0 && used >= row.everyCount) return { ok: false, reason: 'day-limit', row, used, limit: row.everyCount, currency };
  const cur = Number((p as unknown as Record<string, unknown>)[currency] ?? 0);
  if (cur < row.count) return { ok: false, reason: 'currency', row, used, limit: row.everyCount, currency };
  (p as unknown as Record<string, number>)[currency] = cur - row.count;
  const cap = familyMaxMoney();
  const next = Number(g.money ?? 0) + row.money;
  g.money = cap > 0 ? Math.min(cap, next) : next;
  g.donate ??= { money: 0, gold: 0 };
  if (currency === 'money') g.donate.money += 1; else g.donate.gold += 1;
  // r349 Batch 11C：weekJXNum 语义修正为「**本周**捐献次数」（awardsCondition=10/15，GuildBossData 第 13 列）。
  // 原实现累加的是历史总数（永不重置）⇒ 第二周起 273 门槛恒真（登记 11A 的「单位错」实为周界缺失）。
  const wk = gmWeekOf(now);
  g.donateWeek ??= { key: wk.key, money: 0 };
  if (g.donateWeek.key !== wk.key) g.donateWeek = { key: wk.key, money: 0 };
  g.donateWeek.money += 1;
  day.counts[String(row.id)] = used + 1;
  const me = g.members.find((m) => m.id === p.id);
  if (me) {
    me.weekCount += row.contribute;
    me.tatalContributor += row.contribute;
    me.gongXian = (me.gongXian ?? 0) + row.contribute;
  }
  return {
    ok: true, row, used: used + 1, limit: row.everyCount, currency,
    money: Number((p as unknown as Record<string, number>).money ?? 0),
    gold: Number((p as unknown as Record<string, number>).gold ?? 0),
    gongXian: me?.gongXian ?? 0, guildMoney: g.money,
  };
}

/** r349 Batch 11C：本周公会捐献次数（273 awardsCondition 门槛）。老档无 donateWeek ⇒ 0（当周从 0 起算）。 */
export function weekDonateMoneyOf(g: GuildState, now = Date.now()): number {
  const wk = gmWeekOf(now).key;
  const w = g.donateWeek;
  return w && w.key === wk ? Number(w.money ?? 0) : 0;
}

export function addGuildLog(g: GuildState, eventId: string, params: string) {
  g.log ??= [];
  g.log.unshift({ eventId, eventParam: `${Date.now()}${''}`.slice(0, 13) + ',' + params });
  if (g.log.length > 50) g.log.length = 50;
}

/** 第 186 轮：帮派升级配置 FamilyUpLv.txt（lv / cost / magicAttrs ...；cost 为空 = 满级）。 */
export interface FamilyUpLvRow { lv: number; cost: number }
let FUL_ROWS: FamilyUpLvRow[] | null = null;
export function familyUpRows(): FamilyUpLvRow[] {
  if (FUL_ROWS) return FUL_ROWS;
  const SEP = String.fromCharCode(96);
  let txt = '';
  try { txt = readFileSync(new URL('../../../data/config/FamilyUpLv.txt', import.meta.url), 'utf8'); } catch { FUL_ROWS = []; return FUL_ROWS; }
  FUL_ROWS = txt.split(/\r?\n/)
    .filter((x) => x.length)
    .slice(2)
    .map((line) => { const c = line.split(SEP); return { lv: Number(c[0] ?? 0) || 0, cost: Number(c[1] ?? '') || 0 }; })
    .filter((r) => r.lv > 0);
  return FUL_ROWS;
}
export function familyUpMaxLv(): number {
  const rows = familyUpRows();
  return rows.length ? Math.max(...rows.map((r) => r.lv)) : 1;
}
/** C2S_238（无包体）：帮派升级，扣 guild.money（FamilyUpLv.cost），成功后 lv+1。 */
export function guildUpLv(p: PlayerRecord): { ok: boolean; reason?: string; lv?: number; money?: number } {
  const g = p.guild;
  if (!g) return { ok: false, reason: 'no-guild' };
  const maxLv = familyUpMaxLv();
  if (g.lv >= maxLv) return { ok: false, reason: 'max-lv' };
  const row = familyUpRows().find((r) => r.lv === g.lv);
  const cost = row?.cost ?? 0;
  if (cost <= 0) return { ok: false, reason: 'max-lv' };
  if (g.money < cost) return { ok: false, reason: 'no-money', lv: g.lv, money: g.money };
  g.money -= cost;
  g.lv += 1;
  addGuildLog(g, 'bangpai_e171', `${g.lv},${cost}`);
  return { ok: true, lv: g.lv, money: g.money };
}
