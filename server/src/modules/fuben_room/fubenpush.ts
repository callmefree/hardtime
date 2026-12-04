/**
 * 第 189 轮 Batch-A5：副本/团队副本纯 S2C 推送族（205/206/208/213/216/280/309/349/711/722/726/728/751）。
 *
 * 设计约定（接线方必读）：
 *  - 本模块只做「配表 + 调用方给的账本/快照 → payload / 发送决策」的纯运算。
 *    不 import index.ts，不碰网络、不写盘、不改玩家状态；唯一的副作用是首次读 server/data/config/*.txt 并进程内缓存。
 *  - 时间单位（客户端实测，不可混淆）：
 *      AllocationRst.leftime（206）        = 毫秒（FubenReward1Dlg.bidLeftTime=e.leftime/1e3 且 tipsTimerComp.startTimer(e.leftime)）。
 *      AllocationMsg.leftime（216）        = 秒 （FubenReward6Dlg 显式 1e3*Number(e.leftime) - svrCurTime(ms)）。
 *      GuildBossMapEndMsg.int2Value（280） = 毫秒（FubenReward4Dlg.timerComp.startTimer(t.int2Value)）。
 *      NianShouSettleMsg.closeTime（751）  = 毫秒（FubenReward5Dlg.timerComp.startTimer(t.closeTime)）。
 *      CopyMapResultResp.leftTime          = 毫秒（fubenewai.ts:194 注释，FubenReward3Dlg 直接喂 TimerComp）。
 *  - protobufjs 解码用 {defaults:false}：空 repeated 编码成 0 字节 ⇒ 客户端 decode 得 undefined。
 *    凡客户端裸读 .length / 下标的 repeated 必须 ≥1 行：
 *      213.reward 及每行 items、specialItemIds.strs；216.msg、216.msg[i].item、216.playerMsg；349/728.items；711.ginfoList。
 *    （LAItemInfo.winner 是单条 Pmap，不是 repeated；AllocationMsg.item 是 repeated LAItemInfo。）
 *  - 诚实边界：
 *      726 玩家祝福等级（fubenZhuFuData.txt 实测 0 数据行）无真实数据源 ⇒ 恒 no-data。
 *      751 年兽结算（无 NianShouData.txt、无结算事件源）⇒ 构造器只接受调用方从真实结算事件拿到的 damage/items。
 *      213 无真实归属（无 winner）⇒ no-data，绝不伪造赢家行。
 *      205/206/208/216 的物品行只从 FubenConfig.boss → FubenBossConfig.firstDrops 取，且 tempId 必须 ItemData 查得到。
 *      280 的 longValue = gbHarmOf(p,mapId)，是 275/276/281 同源的「模型合成伤害」，不是真实战报事件（接线文档必须注明）。
 *  - 309 两表 resp=null ⇒ 只能 ctx.ack/ackCode；本模块只回 ack 决策，不构造 payload。
 */
import { readFileSync } from 'node:fs';
import { ffPicksOfRow, teamFubenIds, type FfAllocState, type FfAllocPick } from './fubenflow.ts';
import { fwIsTeamMap, fwRewardItems, fwSettlePayload } from './fubenewai.ts';
import { getItem } from '../../core/items.ts';
import { fubenRowOf } from '../shared/fuben/copyscene.ts';
import { gbHarmOf } from '../guild/guildbossharm.ts';
import { P } from '../../core/proto-adapter.ts';
import { groupInfoOf, roomPayload, type RoomState } from '../shared/room/rooms.ts';
import { playerMsgOf, viewPlayerOf } from '../../core/playerview.ts';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = String.fromCharCode(96);
const CONFIG_DIR = new URL('../../../data/config/', import.meta.url);
const DATA_DIR = new URL('../../../data/', import.meta.url);

export type FpReason =
  | 'no-table' | 'no-player' | 'no-room' | 'unknown-map' | 'no-data'
  | 'no-payload' | 'bad-index' | 'bad-item' | 'bad-type' | 'no-item' | 'no-team-map';

export interface FpResult<T = Record<string, unknown>> {
  ok: boolean;
  reason?: FpReason;
  body?: T;
}

/* ------------------------------------------------------------------ 配表读取（lazy + cache + 测试钩子） */

const tableCache = new Map<string, string[][] | null>();

function splitRaw(raw: string): string[][] {
  const rows: string[][] = [];
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  // 表头两行（第 1 行列名、第 2 行类型）之后才是数据
  for (let i = 2; i < lines.length; i++) if (lines[i] && lines[i].trim()) rows.push(lines[i].split(SEP));
  return rows;
}

/** 测试钩子：注入某张表的原始文本；raw=null 表示模拟缺表/空表。 */
export function fpPrimeTable(name: string, raw: string | null): void {
  tableCache.set(name, raw === null ? null : splitRaw(raw));
}

/** 测试钩子：清空所有配表缓存，恢复真实读盘。 */
export function fpClearTables(): void {
  tableCache.clear();
}

function readTable(name: string): string[][] {
  if (tableCache.has(name)) return tableCache.get(name) ?? [];
  let rows: string[][] = [];
  try {
    rows = splitRaw(readFileSync(new URL(name, CONFIG_DIR), 'utf8'));
  } catch {
    rows = [];
  }
  tableCache.set(name, rows);
  return rows;
}

function readJsonKeys(name: string): string[] {
  if (tableCache.has(name)) return (tableCache.get(name) ?? []).map((r) => String(r[0] ?? ''));
  let keys: string[] = [];
  try {
    keys = Object.keys(JSON.parse(readFileSync(new URL(name, DATA_DIR), 'utf8')) ?? {});
  } catch {
    keys = [];
  }
  tableCache.set(name, keys.map((k) => [k]));
  return keys;
}

/** 探针用：实测配表规模（数据行数），不伪造。 */
export function fpTableSizes() {
  return {
    fubenBossRows: readTable('FubenBossConfig.txt').length,
    itemRows: readTable('ItemData.txt').length,
    fubenConfigRows: readTable('FubenConfig.txt').length,
    fubenZhuFuRows: readTable('fubenZhuFuData.txt').length,
    fubenJsonKeys: readJsonKeys('fuben.json').length,
  };
}

/* ------------------------------------------------------------------ 205/206/208/213/216 分配面板族 */

/** 客户端 AllocationChooseInfo 的形状：playerMsg + type + bidNum。 */
export interface FpBidRow {
  playerMsg: Record<string, unknown>;
  type: number;
  bidNum: number;
}

export interface FpAllocRow {
  itemId: string;
  /** firstDrops 里配的需求数量（客户端 ItemNeedCount / needNum） */
  needNum: number;
  type: number;
  playerBid: FpBidRow[];
  /** Pmap：key = 赢家点数/出价，value = 赢家 playerId（客户端拿 value 与玩家 id 比对） */
  winner: { key: number; value: string };
  chooose: number;
  index: number;
}

export interface FpAllocView {
  state: FfAllocState;
  mapId: string;
  /** FubenConfig.boss：本图 BOSS id 列表（真实配表值） */
  bossIds: string[];
  /** AllocationMsg.monsterId 等的取值：本图第一个 BOSS（无则空串） */
  monsterId: string;
  itemCount: number;
  items: FpAllocRow[];
}

function numOf(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** 203 台账的 kind → AllocationChooseInfo.type：0=放弃 1=竞价 2=点数（客户端只判 0 与非 0 两套文案） */
function kindNum(kind: string): number {
  return kind === 'giveup' ? 0 : kind === 'bid' ? 1 : 2;
}

function pickName(pick: FfAllocPick, playerOf?: (id: string) => PlayerRecord | null): string {
  const who = playerOf ? playerOf(pick.playerId) : null;
  return who ? String(playerMsgOf(who).name ?? '') : String(pick.playerId ?? '');
}

function pickMsg(pick: FfAllocPick, playerOf?: (id: string) => PlayerRecord | null): Record<string, unknown> {
  const who = playerOf ? playerOf(pick.playerId) : null;
  return who ? playerMsgOf(who) : { id: pick.playerId, name: pick.playerId, lv: 1, race: 1, vocation: 1, sex: 1 };
}

/**
 * 把 fbAllocLedger（203 台账）+ FubenConfig.boss + FubenBossConfig.firstDrops 拼成分配面板行。
 * 不凭空造奖励：物品只取该图 BOSS 的 firstDrops 里 ItemData 查得到的条目。
 */
export function fpAllocView(state: FfAllocState, mapId: string, playerOf?: (id: string) => PlayerRecord | null): FpAllocView {
  const id = String(mapId ?? '');
  const bossIds = (fubenRowOf(id)?.boss ?? []).map((b) => String(b));
  const items: FpAllocRow[] = [];
  for (const bossId of bossIds) {
    const row = readTable('FubenBossConfig.txt').find((c) => String(c[0] ?? '').trim() === bossId);
    if (!row) continue;
    for (const spec of String(row[6] ?? '').split(';')) {
      const [tempId, count] = String(spec).split(',').map((s) => String(s ?? '').trim());
      if (!tempId || !getItem(tempId)) continue;
      items.push({
        itemId: tempId, needNum: Math.max(1, numOf(count, 1)), type: 0,
        playerBid: [], winner: { key: 0, value: '' }, chooose: 0, index: items.length,
      });
    }
  }
  for (let i = 0; i < items.length; i++) {
    const picks = ffPicksOfRow(state, i);
    items[i].playerBid = picks.map((pick) => ({ playerMsg: pickMsg(pick, playerOf), type: kindNum(pick.kind), bidNum: Math.max(0, numOf(pick.num, 0)) }));
    if (picks.length) {
      const win = [...picks].sort((a, b) => numOf(b.num, 0) - numOf(a.num, 0) || a.playerId.localeCompare(b.playerId))[0];
      items[i].winner = { key: Math.max(0, numOf(win.num, 0)), value: String(win.playerId ?? '') };
      items[i].chooose = kindNum(win.kind);
    }
  }
  return { state, mapId: id, bossIds, monsterId: bossIds[0] ?? '', itemCount: items.length, items };
}

/** LAItemInfo 单体（208 与 216.msg[i].item[] 共用）。index 用面板行号，客户端据此回写 dataList。 */
function laItemInfo(row: FpAllocRow, index: number): Record<string, unknown> {
  return {
    item: { tempId: row.itemId, count: row.needNum, isBind: 1, itemLv: 1 },
    needNum: row.needNum,
    type: row.type,
    playerBid: row.playerBid,
    winner: row.winner,
    chooose: row.chooose,
    index,
  };
}

/**
 * S2C_205 AllocationLog（单体，分配/log 行）。
 * 客户端 FubenReward1Dlg.addLog：P.getCfgById(t.itemId).name + C[n.quality] 直读 ⇒ itemId 必须 ItemData 存在；
 * 文案 SCRIPTFANYI001480 用 getType 选 需求(0)/贪婪(1)（SCRIPTFANYI002470/002471），本仓库没有「需求/贪婪」投票台账，
 * 故 getType 只能由调用方给（缺省 0=需求）。
 */
export function fpAllocationLog(view: FpAllocView, index: number, getType = 0, playerOf?: (id: string) => PlayerRecord | null): FpResult {
  const row = view.items[index];
  if (!row) return { ok: false, reason: 'bad-index' };
  if (!getItem(row.itemId)) return { ok: false, reason: 'no-item' };
  const pick = row.winner.value ? null : ffPicksOfRow(view.state, index)[0];
  const name = pick ? pickName(pick, playerOf) : pickNameFromId(row.winner.value, playerOf);
  return { ok: true, body: {
    itemId: row.itemId,
    bidNum: row.winner.value ? row.winner.key : pick ? Math.max(0, numOf(pick.num, 0)) : 0,
    playerName: name,
    getType: numOf(getType, 0) === 1 ? 1 : 0,
  } };
}

function pickNameFromId(playerId: string, playerOf?: (id: string) => PlayerRecord | null): string {
  const id = String(playerId ?? '');
  if (!id) return '';
  const who = playerOf ? playerOf(id) : null;
  return who ? String(playerMsgOf(who).name ?? '') : id;
}

/**
 * S2C_206 AllocationRst。
 * leftime 单位 = 毫秒（FubenReward1Dlg：bidLeftTime=e.leftime/1e3，且 type==0 时 tipsTimerComp.startTimer(e.leftime)）。
 * type 语义（客户端实测）：0 = 竞价进行中，需要倒计时（文案 001466/001469）；非 0 = 已出结果（文案 001468/001470）。
 * 本仓库没有竞拍计时器 ⇒ 由「调用方给的剩余毫秒」判定：leftimeMs>0 ⇒ 0（进行中），否则 1（出结果）。
 */
export function fpAllocationRst(view: FpAllocView, index: number, leftimeMs = 0, playerOf?: (id: string) => PlayerRecord | null): FpResult {
  const row = view.items[index];
  if (!row) return { ok: false, reason: 'bad-index' };
  const def = getItem(row.itemId);
  if (!def) return { ok: false, reason: 'no-item' };
  const ms = Math.max(0, Math.floor(numOf(leftimeMs, 0)));
  const pick = row.winner.value ? null : ffPicksOfRow(view.state, index)[0];
  return { ok: true, body: {
    itemName: String(def.name ?? ''),
    bidNum: row.winner.value ? row.winner.key : pick ? Math.max(0, numOf(pick.num, 0)) : 0,
    playerName: row.winner.value ? pickNameFromId(row.winner.value, playerOf) : pick ? pickName(pick, playerOf) : '',
    type: ms > 0 ? 0 : 1,
    leftime: ms,
    quality: numOf(def.quality, 0),
    index,
  } };
}

/** S2C_208 LAItemInfo（单体）。index 必须 0-based 且落在客户端 list2.dataList 范围内，越界即 TypeError。 */
export function fpAllocationItem(view: FpAllocView, index: number): FpResult {
  const row = view.items[index];
  if (!row) return { ok: false, reason: 'bad-index' };
  if (!getItem(row.itemId)) return { ok: false, reason: 'no-item' };
  return { ok: true, body: laItemInfo(row, index) };
}

/**
 * S2C_213 AllocationRewardsResp（结算：每个赢家一行的 items + ViewPlayer + specialItemIds）。
 * 客户端 FubenReward2Dlg/7Dlg.updatePlayers 裸读 e.length、r.player.playerMsg.name、r.items.length，
 * 且 getTagType 里 t[i].strs.indexOf(...) ⇒ reward ≥1、每行 items ≥1、specialItemIds ≥1 且 strs ≥1。
 * specialItemIds 的真实语义（分组/专属标签）本仓库没有数据源：这里只给 id=0（客户端 tagSp.active = a>0 ⇒ 不显示标签）
 * 且 strs = 该行首个物品 tempId，仅用于满足「不能是 undefined」的解码约束，不冒充任何分类。
 */
export function fpAllocationRewards(view: FpAllocView, playerOf?: (id: string) => PlayerRecord | null, hot = P.isHot()): FpResult {
  if (!view.items.length) return { ok: false, reason: 'no-data' };
  const order: string[] = [];
  const byPlayer = new Map<string, { items: Record<string, unknown>[]; first: string }>();
  for (let i = 0; i < view.items.length; i++) {
    const row = view.items[i];
    const pid = row.winner.value;
    if (!pid) continue;
    let rec = byPlayer.get(pid);
    if (!rec) {
      rec = { items: [], first: row.itemId };
      byPlayer.set(pid, rec);
      order.push(pid);
    }
    rec.items.push({ tempId: row.itemId, uuid: 'fp-alloc-' + String(i) + '-' + row.itemId, count: row.needNum, isBind: 1, itemLv: 1 });
  }
  if (!order.length) return { ok: false, reason: 'no-data' };
  const rows: Record<string, unknown>[] = [];
  for (const pid of order) {
    const rec = byPlayer.get(pid)!;
    const who = playerOf ? playerOf(pid) : null;
    const playerMsg = who ? playerMsgOf(who) : { id: pid, name: pid, lv: 1, race: 1, vocation: 1, sex: 1 };
    const player = who
      ? viewPlayerOf(who)
      : { playerMsg, attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 0, masterName: '' };
    const reward: Record<string, unknown> = { items: rec.items, player };
    // OLD 表没有 specialItemIds 字段（proto/gamepb.proto:1060 只有 items/player），只有 HOT 才发。
    if (hot) reward.specialItemIds = [{ id: 0, strs: [rec.first] }];
    rows.push(reward);
  }
  return { ok: true, body: { reward: rows, myItems: [] } };
}

/**
 * S2C_216 HeroDWLootList（HOT-only：proto/hot/msgmap.json resp=HeroDWLootList，OLD 无 resp）。
 * 客户端 FubenReward6Dlg.refresh：lootAllData=t.msg；lootAllData[bidIndex].leftime 是「秒」（1e3*leftime - svrCurTime）；
 * renderList1Item 用 status 索引 tagsName[3]（0 等待/1 进行/2 结束）；renderList2Item 读 i.item.tempId 查 ItemData 且
 * list2.setData(s.item) ⇒ AllocationMsg.item（repeated LAItemInfo）必须 ≥1；playerMsg 循环 .length ⇒ ≥1；
 * type 是分配模式（0 分配 / 1 金币竞拍 / 2 钻石竞拍，见 addLog 的 0/1/2 分支）⇒ 必须由调用方给 Room.allocationType。
 * itemid 只对 team map 有用（客户端 H.isTeamFuBenMap(mapId) 时回 C2S_331{str:itemid} 拉「额外战利品」），
 * 本模块没有额外战利品数据源 ⇒ 传空串并由接线层对 team map 自行决定是否发 216。
 */
export function fpHeroDWLoot(view: FpAllocView, leftimeSec = 0, allocType = 0, playerOf?: (id: string) => PlayerRecord | null, hot = P.isHot()): FpResult {
  if (!hot) return { ok: false, reason: 'no-payload' };
  if (!view.items.length) return { ok: false, reason: 'no-data' };
  const type = numOf(allocType, 0);
  if (type !== 0 && type !== 1 && type !== 2) return { ok: false, reason: 'bad-type' };
  const sec = Math.max(0, Math.floor(numOf(leftimeSec, 0)));
  const msg = view.items.map((row, i) => {
    const status = row.winner.value ? 2 : row.playerBid.length ? 1 : 0;
    return { index: i, item: [laItemInfo(row, i)], status, leftime: status === 1 ? sec : 0 };
  });
  const people: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const row of view.items) for (const bid of row.playerBid) {
    const id = String((bid.playerMsg as Record<string, unknown>).id ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    people.push(bid.playerMsg);
  }
  if (!people.length) {
    // 没有任何真实投标人时，客户端 showTeamPerson 仍会 for(0..length)：用一行空占位满足解码，不代表任何玩家。
    people.push({ id: '', name: '', lv: 1, race: 1, vocation: 1, sex: 1 });
  }
  const cur = msg.findIndex((m) => m.status === 1);
  return { ok: true, body: {
    msg,
    type,
    curIndex: cur >= 0 ? cur : 0,
    monsterId: view.monsterId,
    playerMsg: people,
    fubenType: 0,
    itemid: '',
  } };
}

/* ------------------------------------------------------------------ 280 / 349 / 711 / 722 / 726 / 728 / 751 */

/**
 * S2C_280 GuildBossMapEndMsg。
 * longValue = gbHarmOf(p,mapId)：275/276/281 同源的模型合成伤害，不是真实战报事件（接线文档必须注明）。
 * int2Value 单位 = 毫秒（FubenReward4Dlg：int2Value>0 && int3Value==0 时 timerComp.startTimer(int2Value)）。
 * intValue 在 boxAward==1 时是宝箱数量（客户端 awardItem.init({tempId:'I0040025',count:intValue})）。
 */
export function fpGuildBossEnd(p: PlayerRecord | null, mapId: string, boxAward = 0, leftimeMs = 0, boxCount = 0): FpResult {
  if (!p) return { ok: false, reason: 'no-player' };
  const award = numOf(boxAward, 0) === 1 ? 1 : 0;
  return { ok: true, body: {
    intValue: award === 1 ? Math.max(0, Math.floor(numOf(boxCount, 0))) : 0,
    longValue: gbHarmOf(p, String(mapId ?? '')),
    int2Value: Math.max(0, Math.floor(numOf(leftimeMs, 0))),
    int3Value: 0,
    boxAward: award,
  } };
}

/**
 * S2C_349 / S2C_728 CopyMapResultResp：直接复用 fubenewai.fwSettlePayload（leftTime 毫秒，items 来自真实 firstDrops）。
 * 客户端 e.items.length 裸读 ⇒ items 必须 ≥1；无真实掉落时如实 no-data，不伪造奖励。
 * 728 是 HOT-only（OLD resp 无该号），349 也是 HOT-only；OLD 表调用一律 no-payload。
 */
export function fpCopyMapSettle(mapId: string, hot = P.isHot()): FpResult {
  if (!hot) return { ok: false, reason: 'no-payload' };
  const id = String(mapId ?? '');
  if (!fubenRowOf(id)) return { ok: false, reason: 'unknown-map' };
  if (!fwRewardItems(id).length) return { ok: false, reason: 'no-data' };
  const body = fwSettlePayload(id, hot, true) as Record<string, unknown>;
  const items = (body.items ?? []) as Record<string, unknown>[];
  if (!items.length) return { ok: false, reason: 'no-data' };
  return { ok: true, body };
}

/**
 * S2C_711 Room（组队副本房间全量）。
 * 复用 rooms.roomPayload 的全形状（coerce 按 OLD/HOT 表裁字段）；调用方必须传真实 RoomState。
 * 客户端 S2C_711 回调裸读 FubenConfig[e.mapId].name ⇒ mapId 必须是副本配置里的真实图；
 * myRoomData setter 与 TeamFubenRoomDlg 都裸读 ginfoList.length ⇒ ginfoList ≥1。
 */
export function fpRoom(room: RoomState | null, viewerId?: string): FpResult {
  if (!room) return { ok: false, reason: 'no-room' };
  if (!fubenRowOf(String(room.mapId ?? ''))) return { ok: false, reason: 'unknown-map' };
  const body = roomPayload(room, viewerId) as Record<string, unknown>;
  if (!Array.isArray(body.ginfoList) || body.ginfoList.length === 0) {
    const m = room.members[0];
    // 空房（没成员也没佣兵）时用一条 0 值 GroupInfo 占位，只为满足客户端 .length 裸读，不代表任何真实玩家。
    body.ginfoList = [m ? groupInfoOf(m) : {
      gid: '', vocations: [''], zhanli: 0, iszhuzhan: 0, isrobot: 0, followGid: '',
      zhanliMax: 0, index: 0, daoshiZhanliMax: 0, daoshiLv: 0, addZhanli: 0, equipLv: 0,
    }];
  }
  return { ok: true, body };
}

/**
 * S2C_722 Int4StrMsg：strValue 必须是 721 已下发的行之一（客户端按 strValue 命中后**整行替换** teamFubenStatus
 * 行，未命中即静默丢弃）。校验源必须与 721 同源 ⇒ 用 `fubenflow.teamFubenStatusRows()` 的 id 集，
 * **不能**再用 `server/data/fuben.json` 的键：那是单人副本命名空间（`f1001..f1033` 裸前缀），
 * 与客户端组队/双倍行（`T_f1001..T_f1031` / `T_syf1001..T_syf1031`）零重叠，会让 722 全被 no-data 拒发。
 * intValue5/intValue6 是 HOT 独有字段；OLD 表传了会被 coerce 丢弃，故按 hot 条件省略。
 */
export function fpTeamFubenStatus(
  fbId: string,
  value: { intValue?: number; intValue2?: number; intValue3?: number; intValue4?: number; intValue5?: number; intValue6?: number } = {},
  hot = P.isHot(),
): FpResult {
  const id = String(fbId ?? '');
  if (!teamFubenIds().includes(id)) return { ok: false, reason: 'no-data' };
  const body: Record<string, unknown> = {
    intValue2: numOf(value.intValue2, 0), intValue3: numOf(value.intValue3, 0),
    intValue: numOf(value.intValue, 0), strValue: id,
    intValue4: numOf(value.intValue4, 0),
  };
  if (hot) { body.intValue5 = numOf(value.intValue5, 0); body.intValue6 = numOf(value.intValue6, 0); }
  return { ok: true, body };
}

/**
 * S2C_726 IntStrMsgList（HOT-only）。
 * 客户端 TeamFubenManager 里唯一消费者是空函数 addEvent(S2C_726,((t,e)=>{})，帧本身只是 725 之后的「刷新」应答；
 * 而 fubenZhuFuData.txt 实测 0 数据行 ⇒ 没有真实祝福等级可发。诚实返回 no-data，接线层可用 ctx.ack(726,uuid) 收口。
 */
export function fpTeamFubenWishList(): FpResult {
  return { ok: false, reason: 'no-data' };
}

/** S2C_309：两表 req=StartGame、resp=null ⇒ 只能 ack/ackCode，绝不构造 payload（encodeResp 会抛 no response type）。 */
export function fpStartGameAck(): { ok: true; ack: true; msgId: 309 } {
  return { ok: true, ack: true, msgId: 309 };
}

/**
 * S2C_751 NianShouSettleMsg（两表都有）。
 * 本仓库既无年兽副本结算事件，也无 NianShouData.txt ⇒ 构造器只校验并转发调用方从真实结算拿到的 damage/items：
 * damage 必须有限非负、每个 item.tempId 必须 ItemData 查得到（FubenReward5Dlg 的 ItemCell.init 会查配置）、items ≥1。
 */
export function fpNianShouSettle(damage: number, items: Record<string, unknown>[], closeTimeMs = 0): FpResult {
  if (!Array.isArray(items) || !items.length) return { ok: false, reason: 'no-data' };
  if (!Number.isFinite(damage) || Number(damage) < 0) return { ok: false, reason: 'no-data' };
  if (!items.every((it) => it && typeof it.tempId === 'string' && getItem(String(it.tempId)))) {
    return { ok: false, reason: 'no-item' };
  }
  return { ok: true, body: {
    damage: Math.floor(Number(damage)),
    items: items.slice(0, 12).map((it) => ({ ...it })),
    closeTime: Math.max(0, Math.floor(numOf(closeTimeMs, 0))),
  } };
}

/** 接线守卫：本图是不是组队副本图（216 的 itemid/331 额外战利品只对 team map 有意义）。 */
export function fpIsTeamMap(mapId: string): boolean {
  return fwIsTeamMap(String(mapId ?? ''));
}

/**
 * 接线守卫：本图是不是帮派 Boss 图（280 GuildBossMapEndMsg 只该在真正的 Boss 图出口发）。
 * 不能拿 gbMapIdOf 兜底值判断 —— 它对未知地图永远返回 'm1003'，会把主城当成 Boss 图。
 * GuildBossData.txt 第 4 列 = mapId（fbp001..fbp005），readTable 已跳过两行表头。
 */
export function fpIsGuildBossMap(mapId: string): boolean {
  const id = String(mapId ?? '').trim();
  if (!id) return false;
  return readTable('GuildBossData.txt').some((r) => String(r[3] ?? '').trim() === id);
}
