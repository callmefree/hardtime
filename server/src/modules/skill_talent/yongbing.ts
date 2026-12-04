// 第 128 轮：佣兵 Yongbing 族（1001 / 1002 / 1003 / 1004 / 1005 / 1006 / 1007 / 1009 / 1010）
//
// 客户端契约（client-hot，逐条实读，行号恒为 1 的压缩包，用符号名检索）：
//   YongbingManager.ts
//     netFun[S2C_1001] -> 0==e 时 soldierInfo=t，读 t.recruitNum / t.friendCoin / t.friendCoinMax；
//       cacheRecruitNum = GuyongbingCfgData.weekRecruitTimes(20) - t.recruitNum；
//       并在首帧到达后补发 C2S_1003 + C2S_1007（_initMsg 闩，故服务端登录必须主动推 1001）。
//     netFun[S2C_1002] -> 0==e 时同样写 soldierInfo（建队成功的回执），并关建队面板回主面板。
//     netFun[S2C_1003] -> 0==e 时 soldierDengjiList=t，t.list.forEach 写 _teamInfoMap（key = 地图 id）。
//     netFun[S2C_1005] -> 0==e 时直接把 t.list 再塞一遍 _teamInfoMap，然后关 YongbingRegDlg。
//     netFun[S2C_1007] -> 0==e 时 soldierRewardInfoList=t。
//     getGroupStatusInfo(g) = soldierDengjiList.tuanbenGroupStatus.find(x => x.intValue == g)，**未判空**。
//   YongbingTeamFubenDlg.ts：initEvent 发 C2S_1003，refresh 发 C2S_1001；
//     updateView 用 soldierInfo.friendCoin / ybFriendCoinMax（ybFriendCoinMax 只由 1001/1002 的
//     friendCoinMax 写入，若登录不推 1001 会恒为 0）；
//     btn_shenqing 只在「有队伍且 playerInfo.length>0 && hireTime<=0」时可点，点开是 YongbingRegDlg。
//   YongbingGroupItem.ts：init(t) 用 t[0].FuWuQiJieDuan 取分组态；
//     0==intValue2 表示未解锁（strValue=="-1" 显示未开放，否则按秒开倒计时），
//     intValue2!=0 才可点开 ⇒ tuanbenGroupStatus 必须覆盖全部 6 个分组（0/1/2/3/4/1001）。
//   YongbingMapItem.ts：用 getTeamInfoMap(t.id)（id 就是地图 id，形如 T_f1001）；
//     hireTime>0 走倒计时，<=0 表示可申请（hireTime 单位是**秒**，TimerComp.startTimer 按秒算）。
//   YongbingRegisterDlg.ts：refresh 发 C2S_1006{str:地图 id}；
//     S2C_1006 里 players.concat() / skillPrograms.concat() 并按下标一一对应重排
//     （skillPrograms 必须与 players 等长，否则 undefined.concat 抛错）；
//     确认出战发 sendMsgCallBack(C2S_1004, {mapId, partnerIds:[{intValue:方案序号, strValue:伙伴 id}]})，
//     人数必须恰 5（teamNumRequire）；回调 0==e 才算成功。
//   YongbingRegDlg.ts（注意与上一个不是同一个面板）：refresh 汇总「已配好阵容但当前不可出战」的地图
//     （playerInfo.length>0 && hireTime<=0）的 loginGold 消耗；点确认发 **C2S_1005 且不带包体**。
//   YongbingRewardDlg.ts：changeInfo 无守卫读 canReceiveFriendCoin / canReceiveBindCoin /
//     canReceiveBindGold / logCount；列表项 YongbingRewardItem 用 new Date(Number(logTime)) ⇒ 毫秒字符串，
//     且 mapId 必须在 YongbingData 里（否则 e.mapName 抛错）。
//   YongbingRankDlg.ts：C2S_1009 空包；YongbingRankItem 读 rank/collectNum/soldierNum/friendCoin，
//     playerInfo[0] 有守卫但要真 DreamPlayerInfo（touxiangId/touxiangKuangId）。
//   YongbingRecruitDlg.ts：C2S_1010{strValue:地图 id, intValue:页码(0 起), intValue2:min, intValue3:max}；
//     S2C_1010 -> recruitDatas=i.list、filterZhanLimin=i.leftZhanli、filterZhanliMax=i.rightZhanli、
//     countList=i.countList、maxPage=ceil(i.totalNum/7)。
//   YongbingTeamFilterDlg.ts：countList 的每一行按 **strValue == 区间下界字符串** 匹配
//     （zhanliqujian 的 "0,30;30,35;…;70,-1"），客户自己再 unshift 一条 strValue="-1" 的合计行；
//     服务端只需下发 10 条区间行，intValue 为该区间数量。
//   YongbingRecruitItem.ts：硬解引用 playerInfo[0].playerMsg.touxiangId ⇒ 必须是真 ViewPlayer。
//   YongbingHuobanItem.ts：initData 读 playerMsg.{id,name,lv,vocation,zhanli,equiplv} 并 userModel.showPlayer(v)，
//     所以 1006 的伙伴必须走 playerview.viewPlayerOf 产出的完整 ViewPlayer。
//
// 配置：server/data/config/GuyongbingCfgData.txt（key/value 两列）与 GuyongbingData.txt（21 列 18 行）。
// 诚实边界：1008（领好友币）在热更表与旧表都没有 req/resp 条目＝死号，本轮不做，
// 因此 1007 的 canReceive* 一律 0（没有到账通道），好友币只能靠出战到期结算累积。
import { readFileSync } from 'node:fs';
import { viewPlayerOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);

export interface YbHire { mapId: string; endAt: number; partners: string[] }
export interface YbLog { mapId: string; name: string; touxiangId: string; touxiangKuangId: string; logTime: string }
export interface YbState {
  teamId: string;
  name: string;
  friendCoin: number;
  recruitNum: number;
  week: number;
  hires: YbHire[];
  logs: YbLog[];
}

/** YongbingGroupItem 对每个分组都要一条 tuanbenGroupStatus，缺一条就 TypeError。 */
export const YB_GROUPS = [0, 1, 2, 3, 4, 1001];

/** 一周的毫秒数：好友币/招募次数按自然周（epoch 周）重置。 */
const WEEK_MS = 604800000;
/** 出战窗口：配置里唯一与时长相关的数值是 massageLeaveTime（259200000 = 3 天）。 */
const HIRE_MS_DEFAULT = 259200000;
/** 好友币单次到期结算的折算率：配置没给单价，按 GuyongbingData.Coefficient * 100 折算。 */
const LOG_KEEP = 30;

function readRows(name: string): string[][] {
  const txt = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8');
  return txt
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0)
    .map((l) => l.split(SEP));
}

let cfgCache: Map<string, string> | null = null;

/** GuyongbingCfgData：key/value 两列（第 1 行表头、第 2 行类型）。 */
function cfgMap(): Map<string, string> {
  if (cfgCache) return cfgCache;
  const m = new Map<string, string>();
  for (const r of readRows('GuyongbingCfgData').slice(2)) {
    const k = String(r[0] ?? '').trim();
    if (k) m.set(k, String(r[1] ?? '').trim());
  }
  cfgCache = m;
  return m;
}

export function ybConst(key: string): string {
  return cfgMap().get(String(key ?? '')) ?? '';
}

export function ybConstNum(key: string, dflt: number): number {
  const n = Number(ybConst(key));
  return Number.isFinite(n) ? n : dflt;
}

export interface YbMapRow {
  id: string;
  group: number;
  mapName: string;
  combatRequire: number;
  loginGold: string;
  loginMoney: number;
  mapLvRequire: number;
  mapEquipeLvRequire: number;
  teamNumRequire: number;
  fuwuqi: number;
  mainPic: string;
  subPic: string;
  coefficient: number;
}

/** GuyongbingData 列序（表头：id/group/groupName/mapName/combatRequire/loginGold/...）。 */
const COL = {
  id: 0, group: 1, mapName: 3, combatRequire: 4, loginGold: 5, coefficient: 8,
  mainPic: 9, subPic: 10, mapLvRequire: 12, mapEquipeLvRequire: 13, teamNumRequire: 14, fuwuqi: 16,
};

let mapCache: Map<string, YbMapRow> | null = null;

function maps(): Map<string, YbMapRow> {
  if (mapCache) return mapCache;
  const m = new Map<string, YbMapRow>();
  for (const r of readRows('GuyongbingData').slice(2)) {
    const id = String(r[COL.id] ?? '').trim();
    if (!id) continue;
    const gold = String(r[COL.loginGold] ?? '').split(',');
    m.set(id, {
      id,
      group: Number(r[COL.group] ?? 0) || 0,
      mapName: String(r[COL.mapName] ?? id),
      combatRequire: Number(r[COL.combatRequire] ?? 0) || 0,
      loginGold: String(r[COL.loginGold] ?? ''),
      // loginGold 形如 "10002,1000"：10002 按既有口径记 money（见 server/src/shop.ts 注释）。
      loginMoney: Number(gold[1] ?? 0) || 0,
      mapLvRequire: Number(r[COL.mapLvRequire] ?? 0) || 0,
      mapEquipeLvRequire: Number(r[COL.mapEquipeLvRequire] ?? 0) || 0,
      teamNumRequire: Number(r[COL.teamNumRequire] ?? 5) || 5,
      fuwuqi: Number(r[COL.fuwuqi] ?? 0) || 0,
      mainPic: String(r[COL.mainPic] ?? ''),
      subPic: String(r[COL.subPic] ?? ''),
      coefficient: Number(r[COL.coefficient] ?? 0) || 0,
    });
  }
  mapCache = m;
  return m;
}

export function ybMapRow(mapId: string): YbMapRow | null {
  return maps().get(String(mapId ?? '').trim()) ?? null;
}

export function ybMapRows(): YbMapRow[] {
  return Array.from(maps().values());
}

/** zhanliqujian "0,30;30,35;…;70,-1" -> 区间表（够 10 段，客户端只按左界字符串匹配）。 */
export function ybZhanliIntervals(): Array<{ min: number; max: number }> {
  const out: Array<{ min: number; max: number }> = [];
  for (const seg of ybConst('zhanliqujian').split(';')) {
    const p = seg.split(',');
    if (p.length < 2) continue;
    out.push({ min: Number(p[0]) || 0, max: Number(p[1]) });
  }
  return out;
}

/** 可入队的佣兵伙伴：队员数取 teamNumRequire=5（rooms.partnerCatalog 只有 3 个，这里补齐到 5）。 */
const YB_PARTNERS = [
  { id: 'rb-tf-1', name: '佣兵·铁卫', lv: 8, vocation: 1, zhanli: 300 },
  { id: 'rb-tf-2', name: '佣兵·游侠', lv: 8, vocation: 2, zhanli: 280 },
  { id: 'rb-tf-3', name: '佣兵·术士', lv: 8, vocation: 3, zhanli: 260 },
  { id: 'rb-tf-4', name: '佣兵·祭司', lv: 8, vocation: 1, zhanli: 240 },
  { id: 'rb-tf-5', name: '佣兵·刺客', lv: 8, vocation: 3, zhanli: 220 },
];

export function ybPartnerRoster(): Array<{ id: string; name: string; lv: number; vocation: number; zhanli: number }> {
  return YB_PARTNERS.map((x) => ({ ...x }));
}

/** 假 PlayerRecord 走 playerview.viewPlayerOf：产出完整 ViewPlayer（userModel.showPlayer 要用）。 */
function partnerView(x: { id: string; name: string; lv: number; vocation: number }) {
  return viewPlayerOf({
    id: x.id, name: x.name, lv: x.lv, exp: 0, race: 1, vocation: x.vocation, sex: 1,
    items: [], skills: [],
  } as unknown as PlayerRecord);
}

function partnerViewOfId(id: string) {
  const x = YB_PARTNERS.find((e) => e.id === String(id ?? '').trim());
  return x ? partnerView(x) : null;
}

/** 伙伴技能方案（每人与 players 一一对应；客户端按下标取 skillPrograms[n].list）。 */
function ybProgramList() {
  return { list: [
    { intValue: 1, strValue: '方案一' },
    { intValue: 2, strValue: '方案二' },
  ] };
}

export function ybPartnersPayload(mapId: string) {
  const row = ybMapRow(mapId);
  const need = row ? row.teamNumRequire : 5;
  const roster = YB_PARTNERS.slice(0, Math.max(1, need));
  return {
    players: roster.map((x) => partnerView(x)),
    skillPrograms: roster.map(() => ybProgramList()),
    skillDefPrograms: [],
    moNengDefPrograms: [],
  };
}

function weekOf(now: number): number {
  return Math.floor(now / WEEK_MS);
}

/** 佣兵存档（缺省自动建队；跨周重置好友币与招募次数）。 */
export function ybStateOf(p: PlayerRecord): YbState {
  const now = Date.now();
  let st = p.yongbing as YbState | undefined;
  if (!st || typeof st !== 'object') {
    st = {
      teamId: 'yb-' + String(p.id ?? 'p'),
      name: String(p.name ?? '冒险者') + '的佣兵团',
      friendCoin: 0, recruitNum: 0, week: weekOf(now), hires: [], logs: [],
    };
    p.yongbing = st;
  }
  if (!Array.isArray(st.hires)) st.hires = [];
  if (!Array.isArray(st.logs)) st.logs = [];
  const w = weekOf(now);
  if (st.week !== w) {
    st.week = w;
    st.friendCoin = 0;
    st.recruitNum = 0;
  }
  sweep(st, now);
  return st;
}

/** 出战到期结算：累积好友币（周上限 friendWeekGold）+ 记一条出战日志，然后置 endAt=0（可再次申请）。 */
function sweep(st: YbState, now: number): number {
  let gained = 0;
  const cap = ybConstNum('friendWeekGold', 400);
  for (const h of st.hires) {
    if (!(h.endAt > 0) || h.endAt > now) continue;
    const row = ybMapRow(h.mapId);
    const gain = Math.max(1, Math.round((row ? row.coefficient : 0.2) * 100));
    const add = Math.min(Math.max(0, cap - st.friendCoin), gain);
    st.friendCoin += add;
    gained += add;
    st.logs.push({ mapId: h.mapId, name: st.name, touxiangId: '', touxiangKuangId: '', logTime: String(now) });
    h.endAt = 0;
  }
  if (st.logs.length > LOG_KEEP) st.logs = st.logs.slice(-LOG_KEEP);
  return gained;
}

function remainOf(h: YbHire, now: number): number {
  // hireTime 单位是秒（TimerComp.startTimer 按秒格式化）
  if (!(h.endAt > now)) return 0;
  return Math.max(1, Math.round((h.endAt - now) / 1000));
}

/** 1001 / 1002 -> SoldierInfo */
export function ybInfoPayload(p: PlayerRecord) {
  const st = ybStateOf(p);
  return {
    teamId: st.teamId,
    name: st.name,
    friendCoin: st.friendCoin,
    recruitNum: st.recruitNum,
    friendCoinMax: ybConstNum('friendWeekGold', 400),
  };
}

/** 1003 / 1004 / 1005 的 tuanbenGroupStatus：6 个分组全部已解锁（intValue2!=0 才可点开）。 */
export function ybGroupStatusPayload() {
  return YB_GROUPS.map((g) => ({ intValue: g, intValue2: 1, strValue: '0' }));
}

/** 1003 / 1004 / 1005 -> TeamDungeonMercenaryInfoList */
export function ybListPayload(p: PlayerRecord) {
  const now = Date.now();
  const st = ybStateOf(p);
  const list = st.hires.map((h) => {
    const partners = (h.partners ?? [])
      .map((id) => partnerViewOfId(id))
      .filter((v) => v !== null) as Array<ReturnType<typeof partnerView>>;
    return {
      id: h.mapId,
      status: 1,
      hireTime: remainOf(h, now),
      serverId: 's1',
      playerInfo: partners,
    };
  });
  return { list, tuanbenGroupStatus: ybGroupStatusPayload() };
}

export interface YbApplyResult { ok: boolean; reason: string; cost: number; body: ReturnType<typeof ybListPayload> }

/** 1004 ApplyMercenary{mapId, partnerIds}：配阵容出战（扣该图 loginGold，开出战窗口）。 */
export function ybApply(p: PlayerRecord, mapId: string, partnerIds: Array<{ intValue?: number; strValue?: string }>): YbApplyResult {
  const now = Date.now();
  const st = ybStateOf(p);
  const fail = (reason: string): YbApplyResult => ({ ok: false, reason, cost: 0, body: ybListPayload(p) });
  const row = ybMapRow(mapId);
  if (!row) return fail('未知地图 ' + String(mapId));
  const ids = (partnerIds ?? []).map((x) => String(x?.strValue ?? '').trim()).filter((s) => s.length > 0);
  if (ids.length !== row.teamNumRequire) return fail('阵容人数必须是 ' + String(row.teamNumRequire));
  if (ids.some((id) => !YB_PARTNERS.some((x) => x.id === id))) return fail('阵容包含未知伙伴');
  if (new Set(ids).size !== ids.length) return fail('阵容有重复伙伴');
  if (Number(p.lv ?? 0) < row.mapLvRequire) return fail('等级不足 ' + String(row.mapLvRequire));
  const cur = st.hires.find((h) => h.mapId === row.id);
  if (cur && cur.endAt > now) return fail('该地图正在出战中');
  if (st.recruitNum >= ybConstNum('weekRecruitTimes', 20)) return fail('本周出战次数已用完');
  if (Number(p.money ?? 0) < row.loginMoney) return fail('绑金不足 ' + String(row.loginMoney));
  p.money = Number(p.money ?? 0) - row.loginMoney;
  const hireMs = ybConstNum('massageLeaveTime', HIRE_MS_DEFAULT) || HIRE_MS_DEFAULT;
  if (cur) {
    cur.endAt = now + hireMs;
    cur.partners = ids;
  } else {
    st.hires.push({ mapId: row.id, endAt: now + hireMs, partners: ids });
  }
  st.recruitNum += 1;
  return { ok: true, reason: '', cost: row.loginMoney, body: ybListPayload(p) };
}

/** 1005（无包体）：把「已配好阵容且当前不出战」的地图一键重新出战，扣总消耗。 */
export function ybReRegAll(p: PlayerRecord) {
  const now = Date.now();
  const st = ybStateOf(p);
  const idle = st.hires.filter((h) => !(h.endAt > now) && (h.partners ?? []).length > 0);
  const costs = idle.map((h) => (ybMapRow(h.mapId)?.loginMoney ?? 0));
  const total = costs.reduce((a, b) => a + b, 0);
  const fail = (reason: string) => ({ ok: false, reason, cost: 0, count: 0, body: ybListPayload(p) });
  if (!idle.length) return fail('没有可重新出战的地图');
  if (Number(p.money ?? 0) < total) return fail('绑金不足 ' + String(total));
  p.money = Number(p.money ?? 0) - total;
  const hireMs = ybConstNum('massageLeaveTime', HIRE_MS_DEFAULT) || HIRE_MS_DEFAULT;
  let n = 0;
  for (const h of idle) {
    if (st.recruitNum >= ybConstNum('weekRecruitTimes', 20)) break;
    h.endAt = now + hireMs;
    st.recruitNum += 1;
    n += 1;
  }
  return { ok: n > 0, reason: n > 0 ? '' : '本周出战次数已用完', cost: total, count: n, body: ybListPayload(p) };
}

/** 1007 -> SoldierRewardInfoList（logTime 必须是毫秒数值字符串，客户端 new Date(Number(v))）。 */
export function ybRewardPayload(p: PlayerRecord) {
  const st = ybStateOf(p);
  const list = st.logs.slice(-15).map((e) => ({
    mapId: e.mapId,
    name: e.name,
    touxiangId: e.touxiangId,
    touxiangKuangId: e.touxiangKuangId,
    logTime: e.logTime,
  }));
  return {
    list,
    // 1008（领好友币）是死号，没有到账通道，所以可领标记恒为 0（见文件头诚实边界）。
    canReceiveFriendCoin: 0,
    canReceiveBindCoin: 0,
    canReceiveBindGold: 0,
    logCount: list.length,
  };
}

const RANK_ROBOTS = [
  { id: 'yb-rk-1', name: '铁血佣兵团', friendCoin: 380, collectNum: 26, soldierNum: 41, lv: 62, zhanli: 5240, vocation: 1 },
  { id: 'yb-rk-2', name: '烈焰远征队', friendCoin: 322, collectNum: 19, soldierNum: 33, lv: 58, zhanli: 4860, vocation: 3 },
  { id: 'yb-rk-3', name: '幽夜巡林队', friendCoin: 268, collectNum: 14, soldierNum: 27, lv: 55, zhanli: 4420, vocation: 2 },
  { id: 'yb-rk-4', name: '苍狼护卫团', friendCoin: 201, collectNum: 11, soldierNum: 21, lv: 52, zhanli: 3980, vocation: 1 },
  { id: 'yb-rk-5', name: '流沙商队', friendCoin: 150, collectNum: 7, soldierNum: 15, lv: 49, zhanli: 3420, vocation: 3 },
];

function dreamOf(p: { id: string; name: string; lv: number; zhanli: number; vocation: number }) {
  return {
    id: p.id, name: p.name, lv: p.lv, zhanli: p.zhanli,
    touxiangId: '', touxiangKuangId: '', talent: 0, race: 1, vocation: p.vocation,
    chengHaoId: '', serverId: 's1', tbcLv: 0,
  };
}

/** 1009 -> SoldierTeamRankInfoList（>=1 行；rank 连续，playerInfo[0] 是 DreamPlayerInfo）。 */
export function ybRankPayload(p: PlayerRecord) {
  const st = ybStateOf(p);
  const rows: Array<Record<string, unknown>> = RANK_ROBOTS.map((r) => ({
    rank: 0,
    name: r.name,
    friendCoin: r.friendCoin,
    collectNum: r.collectNum,
    soldierNum: r.soldierNum,
    playerInfo: [dreamOf(r)],
    playerOtherInfo: [],
  }));
  rows.push({
    rank: 0,
    name: st.name,
    friendCoin: st.friendCoin,
    collectNum: 0,
    soldierNum: st.hires.length,
    playerInfo: [dreamOf({ id: String(p.id), name: String(p.name ?? ''), lv: Number(p.lv ?? 1), zhanli: 1000 + Number(p.lv ?? 1) * 20, vocation: Number(p.vocation ?? 1) })],
    playerOtherInfo: [],
  });
  rows.sort((a, b) => Number(b.friendCoin ?? 0) - Number(a.friendCoin ?? 0));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return { list: rows };
}

/** 1010 的招募池：服务器没有跨服佣兵市场的数据源，用本地机器人候选（数值按 power 递增）。 */
const RECRUIT_POOL = [
  { teamId: 'yb-mt-1', name: '青铜守卫队', power: 1180, price: 600 },
  { teamId: 'yb-mt-2', name: '白银游侠队', power: 1560, price: 750 },
  { teamId: 'yb-mt-3', name: '赤铜术士队', power: 1940, price: 900 },
  { teamId: 'yb-mt-4', name: '黑铁先锋队', power: 2320, price: 1050 },
  { teamId: 'yb-mt-5', name: '翡翠祭司队', power: 2700, price: 1200 },
  { teamId: 'yb-mt-6', name: '苍蓝刺客队', power: 3080, price: 1350 },
  { teamId: 'yb-mt-7', name: '紫电狂战团', power: 3460, price: 1500 },
  { teamId: 'yb-mt-8', name: '金辉圣殿团', power: 3840, price: 1650 },
  { teamId: 'yb-mt-9', name: '星河守望团', power: 4220, price: 1800 },
  { teamId: 'yb-mt-10', name: '烈焰远征团', power: 4600, price: 1950 },
  { teamId: 'yb-mt-11', name: '幽夜巡林团', power: 4980, price: 2100 },
  { teamId: 'yb-mt-12', name: '天灾要塞团', power: 5360, price: 2250 },
];

const PAGE_SIZE = 7;

/** 1010 -> SoldierRecruitInfoList（countList 每行 strValue = 区间下界字符串，intValue = 该区间数量）。 */
export function ybRecruitPayload(p: PlayerRecord, mapId: string, page: number, min: number, max: number) {
  const st = ybStateOf(p);
  const m = Number.isFinite(min) ? min : 0;
  const x = Number.isFinite(max) ? max : -1;
  const inRange = (power: number) => (m <= 0 || power >= m) && (x <= 0 || power <= x);
  const pool = RECRUIT_POOL.map((e, i) => {
    const mate = YB_PARTNERS[i % YB_PARTNERS.length];
    return {
      teamId: e.teamId,
      name: e.name,
      power: e.power,
      serverId: 's1',
      playerInfo: [partnerView(mate)],
      isCollect: 0,
      price: e.price,
    };
  });
  const countList = ybZhanliIntervals().map((iv) => ({
    intValue: RECRUIT_POOL.filter((e) => e.power >= iv.min && (iv.max <= 0 || e.power <= iv.max)).length,
    strValue: String(iv.min),
  }));
  const filtered = pool.filter((e) => inRange(e.power));
  const pg = Math.max(0, Number.isFinite(page) ? page : 0);
  const list = filtered.slice(pg * PAGE_SIZE, pg * PAGE_SIZE + PAGE_SIZE);
  return {
    list,
    leftZhanli: m,
    rightZhanli: x,
    countList,
    totalNum: filtered.length,
  };
}
