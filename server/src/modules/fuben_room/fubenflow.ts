/**
 * 第 189 轮 Batch-C2：副本流转 FubenFlow 半族（203 / 217 / 218 / 342 / 347 / 348 / 431）。
 *
 * 覆盖消息（逐号实测 proto/msgmap.json 与 proto/hot/msgmap.json）：
 *   C2S_203 AllocationChoose{currIndex,itemIndex,num}   战利品竞价 / 放弃 / 掷点（两表都无 resp → 只能 ack）
 *   C2S_217 无 req → S2C_217 Int2Str2Msg                小地图跨服经验加成提示（HOT-only）
 *   C2S_218 无 req → S2C_218 GrillTeam                  某分配行的「已落定玩家」名单（HOT-only）
 *   C2S_342 Id2Msg{str1:mapId,str2:leaderId} → Int3Msg  跟随队长寻路（HOT-only）
 *   C2S_347 StartGame{mapId,roomId} → Room              回放 / 再来一次进准备房（HOT-only）
 *   C2S_348 JoinRoom{mapId,roomId,pwd,type,...}         准备(type 0) / 拒绝(type 1)（两表都无 resp → ack）
 *   C2S_431 无 req → S2C_431 IntStrMsgList              组队副本战令红点列表（HOT-only）
 *
 * 设计约束（与交付要求一致）：
 *   - 本模块只做「读配表 + 校验 + 算花费/奖励 + 拼回包载荷」，不 import index.ts，
 *     不碰 ws / world / store，不注册 handler。
 *   - 配表读取走 lazy cache；缺表 / 缺列一律返回 null 或空数组，不抛异常。
 *   - 所有金额、等级、坐标等判定都来自 server/data/config/*.txt（反引号分隔，前 2 行表头）。
 *
 * 客户端硬约束（逐条实测 client-hot，接线时必须遵守）：
 *   ① 203 的三个发送点语义只靠 num 区分：num=-1 放弃、num∈{10,100,1e3,1e4} 竞价、num∈{0,1,2} 掷点选择。
 *      回调只在 code==0 时锁面板，不回包 = 面板卡死，所以 handler 必须 ack。
 *   ② 217 客户端按 Number(strValue)<=0 决定显示「普通提示」，所以无加成时必须显式给 0，不能省字段。
 *   ③ 218 的 teamInfo 是 repeated，protobufjs defaults:false 下空数组整段省略 → 客户端拿到 undefined，
 *      其 refreshPersonReward 里 t.teamInfo.length 会直接抛异常 ⇒ 载荷至少 1 行占位。
 *   ④ 342 的 it3==0 会被客户端当成「跟随失败」（弹错并 stopFollowing），成功必须是 it3!=0 且 it1/it2 可走格坐标。
 *   ⑤ 347 回包是完整 Room：客户端拿它直接开准备房面板（读 roomId / mapId / leaderId / allocationType /
 *      playerInfo / ready / ginfoList / reject），缺字段会崩，不能只回 roomId。
 *   ⑥ 348 两表都无 resp ⇒ 只能 ack；type 0=准备、1=拒绝（客户端 handleReady/handleRefuse 写死）。
 *   ⑦ 431 的 list 里 strValue 既可能是 mainType（"2".."7"）也可能是团本战令组 id（"3001".."4002"），
 *      客户端 redCheckObject 两种键都登记过 ⇒ 两种都要能命中。intValue==1 才点亮红点。
 *
 * 诚实边界：
 *   - 203 的战利品分配只有在服务端维护分配台账时才谈得上「算奖励」；本模块只提供台账应用与校验，
 *     真实发奖仍应复用既有 202（LootAllocationList）链路，不在此重复实现背包写入。
 *   - 217 的 kuafuExpear / kuafuExpout 两个 ConstantData 键在客户端全仓库无消费者，
 *     其语义（内 / 外区经验加成）只能按「首值即加成倍率」解释，故仅用于给出提示数值，不做结算。
 *   - 342 全仓库没有寻路 / 可走格体系（grep walkable|canWalk|passable 零命中），
 *     「可走格坐标」退化为「队长当前格 → MapConfig.inPoints → 失败」三级回退。
 */
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CONFIG_DIR = new URL('../../../data/config/', import.meta.url);

/* ------------------------------------------------------------------ 配表层 */

interface Table {
  head: string[];
  rows: string[][];
}

const tableCache = new Map<string, Table | null>();

function parseTable(raw: string): Table {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const head = (lines[0] ?? '').split(SEP);
  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || !line.trim()) continue;
    rows.push(line.split(SEP));
  }
  return { head, rows };
}

/** 测试钩子：注入某张表原始文本；raw=null 模拟「表文件缺失 / 空表」。 */
export function ffPrimeTable(name: string, raw: string | null): void {
  tableCache.set(name, raw === null ? null : parseTable(raw));
}

/** 测试钩子：清空全部缓存，恢复真实读盘。 */
export function ffClearTables(): void {
  tableCache.clear();
}

function readTable(name: string): Table | null {
  if (tableCache.has(name)) return tableCache.get(name) ?? null;
  let table: Table | null = null;
  try {
    table = parseTable(readFileSync(new URL(name, CONFIG_DIR), 'utf8'));
  } catch {
    table = null;
  }
  tableCache.set(name, table);
  return table;
}

function field(row: string[], head: string[], name: string): string {
  const i = head.indexOf(name);
  if (i < 0) return '';
  return String(row[i] ?? '');
}

/** ConstantData 单值；缺表 / 缺键返回 null。 */
function constantOf(key: string): string | null {
  const t = readTable('ConstantData.txt');
  if (!t) return null;
  const i = t.head.indexOf('key');
  const v = t.head.indexOf('value');
  if (i < 0 || v < 0) return null;
  for (const row of t.rows) {
    if (String(row[i] ?? '').trim() === key) return String(row[v] ?? '');
  }
  return null;
}

/** ConstantData 里的数值串：kuafuExpInv=59,19 用逗号，kuafuExpear=0.5;0;3 用分号，两种都切。缺键返回 null。 */
function constantNums(key: string): number[] | null {
  const raw = constantOf(key);
  if (raw === null) return null;
  return String(raw)
    .split(/[,;]/)
    .map((x) => Number(x.trim()))
    .filter((x) => Number.isFinite(x));
}

/** "I0020002,1;10002,200" → [['I0020002',1],['10002',200]]；非法项直接丢弃。 */
export function ffParsePairs(raw: unknown): [string, number][] {
  const text = String(raw ?? '')
    .replace(/[；│丨]/g, ';')
    .replace(/[，]/g, ','); // 兼容全角
  const out: [string, number][] = [];
  for (const chunk of text.split(';')) {
    const cell = chunk.trim();
    if (!cell) continue;
    const parts = cell.split(/[,:|\s]+/).filter((x) => x.length > 0);
    if (parts.length < 2) continue;
    const id = parts[0].trim();
    const n = Math.floor(Number(parts[1]));
    if (!id || !Number.isFinite(n) || n <= 0) continue;
    out.push([id, n]);
  }
  return out;
}

function intOf(v: unknown, dflt: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : dflt;
}

/* ------------------------------------------------------------------ 203 战利品竞价 / 放弃 / 掷点 */

/** 客户端 jjCost 四档（client-hot/FubenRewardDlg.ts constructor：this.jjCost=[10,100,1e3,1e4]）。 */
export const FF_BID_TIERS: number[] = [10, 100, 1000, 10000];

/** 掷点 / 分配按钮只有 0/1/2 三个（需求 / 贪婪 / 放弃需求）取值。 */
export const FF_ROLL_CHOICES: number[] = [0, 1, 2];

export type Ff203Kind = 'bid' | 'giveup' | 'roll';

export interface Ff203Req {
  ok: boolean;
  currIndex: number;
  itemIndex: number;
  num: number;
  kind: Ff203Kind | null;
  reason?: Ff203Reason;
}

export type Ff203Reason = 'bad_index' | 'bad_num' | 'bad_item_index';

/** num → 语义。-1 放弃；四档竞价；0/1/2 掷点；其余非法（返回 null）。 */
export function ff203Kind(num: number, tiers: number[] = FF_BID_TIERS): Ff203Kind | null {
  const n = intOf(num, NaN);
  if (!Number.isFinite(n)) return null;
  if (n === -1) return 'giveup';
  if (tiers.includes(n)) return 'bid';
  if (FF_ROLL_CHOICES.includes(n)) return 'roll';
  return null;
}

/**
 * 校验 C2S_203。itemIndex 的合法上界依赖当前分配行的物品数，由调用方通过 itemCount 给出；
 * 不给 itemCount 时只做「非负」校验。
 */
export function ffParse203(d: unknown, itemCount?: number): Ff203Req {
  const body = (d ?? {}) as Record<string, unknown>;
  const currIndex = intOf(body.currIndex, -1);
  const itemIndex = intOf(body.itemIndex, -1);
  const num = intOf(body.num, NaN);
  const kind = ff203Kind(num);
  const bad = (reason: Ff203Reason): Ff203Req => ({ ok: false, currIndex, itemIndex, num, kind, reason });
  if (kind === null) return bad('bad_num');
  if (currIndex < 0) return bad('bad_index');
  if (itemIndex < 0) return bad('bad_item_index');
  if (itemCount !== undefined && Number.isFinite(itemCount) && itemIndex >= itemCount) {
    return bad('bad_item_index');
  }
  // 客户端放弃时 itemIndex 恒为 0（waiveBtnClick 写死），其它值视为脏包
  if (kind === 'giveup' && itemIndex !== 0) return bad('bad_item_index');
  return { ok: true, currIndex, itemIndex, num, kind };
}

/** 竞价的单价 = num 本身（客户端把档位值直接当 num 发） */
export function ffBidCost(num: number): number | null {
  return FF_BID_TIERS.includes(intOf(num, NaN)) ? intOf(num, 0) : null;
}

/** 一次 203 选择在台账里的唯一键（同一玩家同一行同一物品只保留最后一次）。 */
export function ffAllocKey(currIndex: number, itemIndex: number): string {
  return String(intOf(currIndex, 0)) + '|' + String(intOf(itemIndex, 0));
}

export interface FfAllocPick {
  currIndex: number;
  itemIndex: number;
  num: number;
  kind: Ff203Kind;
  playerId: string;
  at: number;
}

export interface FfAllocState {
  picks: FfAllocPick[];
}

/** 台账反序列化：脏数据一律丢弃，返回可用结构。 */
export function ffAllocStateOf(raw: unknown): FfAllocState {
  const src = (raw ?? {}) as Record<string, unknown>;
  const list = Array.isArray(src.picks) ? src.picks : [];
  const picks: FfAllocPick[] = [];
  for (const it of list) {
    const r = (it ?? {}) as Record<string, unknown>;
    const kind = ff203Kind(intOf(r.num, NaN));
    const playerId = String(r.playerId ?? '');
    if (!kind || !playerId) continue;
    picks.push({
      currIndex: intOf(r.currIndex, 0),
      itemIndex: intOf(r.itemIndex, 0),
      num: intOf(r.num, 0),
      kind,
      playerId,
      at: intOf(r.at, 0),
    });
  }
  return { picks };
}

export interface FfAllocApplyOpts {
  playerId: string;
  /** 当前分配行的物品数；不给视为不校验上界 */
  itemCount?: number;
  now?: number;
}

export interface FfAllocApplyResult {
  ok: boolean;
  reason?: Ff203Reason | 'no_player';
  state: FfAllocState;
  kind: Ff203Kind | null;
  /** 竞价时应扣的金额（放弃 / 掷点为 0） */
  cost: number;
  key: string;
}

/**
 * 把一次 203 选择写进台账（纯函数：返回新 state，不改入参）。
 * 同一 (currIndex,itemIndex,playerId) 只保留最后一次选择 —— 客户端允许多次改档竞价。
 */
export function ffAllocApply(state: FfAllocState, d: unknown, opts: FfAllocApplyOpts): FfAllocApplyResult {
  const req = ffParse203(d, opts.itemCount);
  const playerId = String(opts.playerId ?? '');
  const key = ffAllocKey(req.currIndex, req.itemIndex);
  const base: FfAllocApplyResult = {
    ok: false,
    state,
    kind: req.kind,
    cost: 0,
    key,
  };
  if (!playerId) return { ...base, reason: 'no_player' };
  if (!req.ok || !req.kind) return { ...base, reason: req.reason ?? 'bad_num' };
  const now = Number.isFinite(opts.now) ? Number(opts.now) : Date.now();
  const kept = state.picks.filter(
    (p) => !(p.currIndex === req.currIndex && p.itemIndex === req.itemIndex && p.playerId === playerId),
  );
  kept.push({
    currIndex: req.currIndex,
    itemIndex: req.itemIndex,
    num: req.num,
    kind: req.kind,
    playerId,
    at: now,
  });
  return {
    ok: true,
    state: { picks: kept },
    kind: req.kind,
    cost: req.kind === 'bid' ? (ffBidCost(req.num) ?? 0) : 0,
    key,
  };
}

/** 某分配行里已经落定的玩家（供 218 GrillTeam 使用，顺序稳定按 playerId 升序）。 */
export function ffPicksOfRow(state: FfAllocState, currIndex: number): FfAllocPick[] {
  const out = state.picks.filter((p) => p.currIndex === intOf(currIndex, 0));
  out.sort((a, b) => (a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0));
  return out;
}

/* ------------------------------------------------------------------ 217 跨服经验加成提示 */

/** MapConfig.verNum > 0 时就是跨服版本号；0 = 默认区。与客户端 GameUtils.getMapVerNumType 同口径。 */
export const FF_VER_DEFAULT = 0;

/** 读 MapConfig.verNum；缺表 / 缺列返回 null（调用方按 DEFAULT 处理）。 */
export function ffMapVerNum(mapId: string): number | null {
  const t = readTable('MapConfig.txt');
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf('verNum') < 0) return null;
  const idCol = t.head.indexOf('id');
  for (const row of t.rows) {
    if (String(row[idCol] ?? '').trim() === String(mapId ?? '')) {
      return intOf(field(row, t.head, 'verNum'), FF_VER_DEFAULT);
    }
  }
  return null;
}

export function ffMapVerNumType(verNum: number): number {
  const v = intOf(verNum, 0);
  return v > 0 ? v : FF_VER_DEFAULT;
}

export interface FfKuafuGates {
  /** DEFAULT 区最低等级（ConstantData kuafuExpInv[0]，实测 59） */
  defaultLv: number;
  /** TBC 区最低 tbc_lv（kuafuExpInv[1]，实测 19） */
  tbcLv: number;
}

/** ConstantData kuafuExpInv=59,19；缺键回退 {59,19}（与线上表一致的兜底值）。 */
export function ffKuafuExpGates(): FfKuafuGates {
  const v = constantNums('kuafuExpInv');
  return {
    defaultLv: v && v.length > 0 ? v[0] : 59,
    tbcLv: v && v.length > 1 ? v[1] : 19,
  };
}

/** kuafuExpear / kuafuExpout 首值（倍率）→ 百分点整数；缺键返回 0。 */
export function ffKuafuExpRates(): { inner: number; outer: number } {
  const inner = constantNums('kuafuExpear');
  const outer = constantNums('kuafuExpout');
  return {
    inner: inner && inner.length > 0 ? Math.round(inner[0] * 100) : 0,
    outer: outer && outer.length > 0 ? Math.round(outer[0] * 100) : 0,
  };
}

export interface Ff217Opts {
  /** 玩家当前地图（用于取 verNum） */
  mapId?: string;
  /** 已算好的 verNum；mapId 与 verNum 同时给时 verNum 优先 */
  verNum?: number;
  level: number;
  tbcLv?: number;
}

export interface Ff217Hint {
  /** 0 = DEFAULT 区，>0 = 跨服版本号 */
  type: number;
  /** 客户端 showKfExpBtn 的隐藏条件命中时为 true（等级达标 → 按钮隐藏） */
  gateReached: boolean;
  intValue: number;
  strValue: number;
  intValue2: number;
  strValue2: number;
}

/**
 * 算 217 的 Int2Str2Msg 数值对。
 * DEFAULT 区：intValue=等级、strValue=经验加成百分点（0 表示无加成 → 客户端显示普通提示）。
 * TBC 区：intValue2=tbc_lv、strValue2=加成百分点，DEFAULT 对同时保留（客户端只读对应那对）。
 */
export function ffKuafuExpHint(o: Ff217Opts): Ff217Hint {
  const gates = ffKuafuExpGates();
  const rates = ffKuafuExpRates();
  const verNum = o.verNum !== undefined ? intOf(o.verNum, FF_VER_DEFAULT) : (o.mapId ? ffMapVerNum(o.mapId) ?? FF_VER_DEFAULT : FF_VER_DEFAULT);
  const type = ffMapVerNumType(verNum);
  const level = intOf(o.level, 0);
  const tbcLv = intOf(o.tbcLv, 0);
  const isTbc = type !== FF_VER_DEFAULT;
  const gateReached = isTbc ? tbcLv >= gates.tbcLv : level >= gates.defaultLv;
  return {
    type,
    gateReached,
    intValue: level,
    strValue: gateReached ? 0 : rates.inner,
    intValue2: isTbc ? tbcLv : 0,
    strValue2: isTbc && !gateReached ? rates.outer : 0,
  };
}

/** S2C_217 回包体（Int2Str2Msg 四字段；HOT-only，OLD 表无该 resp 类型）。 */
export function ffKuafuExpPayload(o: Ff217Opts): {
  intValue: number;
  intValue2: number;
  strValue: string;
  strValue2: string;
} {
  const h = ffKuafuExpHint(o);
  // 客户端判的是 Number(strValue)<=0，所以必须发字符串数字而不是省略字段
  return {
    intValue: h.intValue,
    intValue2: h.intValue2,
    strValue: String(h.strValue),
    strValue2: String(h.strValue2),
  };
}

/* ------------------------------------------------------------------ 218 分配行已落定名单 */

export interface FfReadyRow {
  intValue: number;
  strValue: string;
}

/**
 * 拼 S2C_218 GrillTeam。
 * 客户端 refreshPersonReward 里 t.teamInfo.length 无守卫 ⇒ 空数组会让 repeated 被整段省略
 * （protobufjs defaults:false），收到 undefined 后直接抛异常，所以这里强制至少 1 行占位。
 */
export function ffReadyTeamPayload(ids: string[]): { teamInfo: FfReadyRow[] } {
  const list: FfReadyRow[] = [];
  const seen = new Set<string>();
  for (const raw of ids ?? []) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push({ intValue: 1, strValue: id });
  }
  if (!list.length) list.push({ intValue: 0, strValue: '' });
  return { teamInfo: list };
}

/** 从 203 台账直接生成 218 载荷：该行所有落定玩家（含放弃者，客户端只看 strValue 匹配）。 */
export function ff218PayloadForRow(state: FfAllocState, currIndex: number): { teamInfo: FfReadyRow[] } {
  return ffReadyTeamPayload(ffPicksOfRow(state, currIndex).map((p) => p.playerId));
}

/* ------------------------------------------------------------------ 342 跟随队长寻路 */

export interface Ff342Req {
  ok: boolean;
  mapId: string;
  leaderId: string;
  reason?: 'bad_map' | 'bad_leader' | 'same_player';
}

/** 校验 C2S_342（Id2Msg：str1=mapId、str2=队长 id）。自己不能跟随自己。 */
export function ffParse342(d: unknown, selfId?: string): Ff342Req {
  const body = (d ?? {}) as Record<string, unknown>;
  const mapId = String(body.str1 ?? '').trim();
  const leaderId = String(body.str2 ?? '').trim();
  if (!mapId) return { ok: false, mapId, leaderId, reason: 'bad_map' };
  if (!leaderId) return { ok: false, mapId, leaderId, reason: 'bad_leader' };
  if (selfId !== undefined && String(selfId) === leaderId) {
    return { ok: false, mapId, leaderId, reason: 'same_player' };
  }
  return { ok: true, mapId, leaderId };
}

/** MapConfig.inPoints 出生点，形如 "50,29"；缺表 / 缺列 / 缺行返回 null。 */
export function ffMapInPoints(mapId: string): [number, number] | null {
  const t = readTable('MapConfig.txt');
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf('inPoints') < 0) return null;
  const idCol = t.head.indexOf('id');
  for (const row of t.rows) {
    if (String(row[idCol] ?? '').trim() !== String(mapId ?? '')) continue;
    const parts = String(field(row, t.head, 'inPoints') ?? '')
      .split(',')
      .map((x) => Number(x.trim()));
    if (parts.length < 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
    return [Math.floor(parts[0]), Math.floor(parts[1])];
  }
  return null;
}

export interface FfFollowLeader {
  id: string;
  mapId: string;
  x: number;
  y: number;
}

export interface Ff342Result {
  it1: number;
  it2: number;
  it3: number;
  /** 命中哪一级回退，仅用于日志 */
  source: 'leader' | 'inPoints' | 'fail';
  reason?: 'no_leader' | 'other_map' | 'no_coord';
}

/**
 * 算 Int3Msg：it3==0 表示失败（客户端弹 team_follow_err_tip 并 stopFollowing），
 * 成功必须 it3!=0 且 it1/it2 是目标格坐标。
 * 全仓库没有可走格 / 碰撞体系，只能三级回退：队长当前格 → MapConfig.inPoints → 失败。
 */
export function ffFollowTarget(opts: {
  selfMapId: string;
  leader?: FfFollowLeader | null;
}): Ff342Result {
  const selfMapId = String(opts.selfMapId ?? '');
  const leader = opts.leader ?? null;
  if (!leader) return { it1: 0, it2: 0, it3: 0, source: 'fail', reason: 'no_leader' };
  if (String(leader.mapId ?? '') !== selfMapId) {
    return { it1: 0, it2: 0, it3: 0, source: 'fail', reason: 'other_map' };
  }
  const x = intOf(leader.x, -1);
  const y = intOf(leader.y, -1);
  if (x > 0 && y > 0) return { it1: x, it2: y, it3: 1, source: 'leader' };
  const spawn = ffMapInPoints(selfMapId);
  if (spawn) return { it1: spawn[0], it2: spawn[1], it3: 1, source: 'inPoints' };
  return { it1: 0, it2: 0, it3: 0, source: 'fail', reason: 'no_coord' };
}

/* ------------------------------------------------------------------ 347 回放 / 再来一次进房 */

export interface Ff347Req {
  ok: boolean;
  roomId: string;
  mapId: string;
  reason?: 'bad_room' | 'bad_map';
}

/** 校验 C2S_347 StartGame{mapId,roomId}。roomId 允许为空（服务端按 ctx.roomId 兜底）。 */
export function ffParse347(d: unknown): Ff347Req {
  const body = (d ?? {}) as Record<string, unknown>;
  const roomId = String(body.roomId ?? '').trim();
  const mapId = String(body.mapId ?? '').trim();
  if (!mapId) return { ok: false, roomId, mapId, reason: 'bad_map' };
  return { ok: true, roomId, mapId };
}

export interface FfRoomSlim {
  roomId: string;
  mapId: string;
  leaderId: string;
  members: string[];
  startedAt?: number;
  rejects?: string[];
}

/** 347 进入前的准入判定：房存在 / 是成员 / 没被拒 / 没开打。 */
export function ffStartRoomCheck(
  room: FfRoomSlim | null,
  playerId: string,
): { ok: boolean; reason?: 'no_room' | 'not_member' | 'rejected' | 'started'; action: 'enter' | 'refuse' } {
  if (!room) return { ok: false, reason: 'no_room', action: 'refuse' };
  const me = String(playerId ?? '');
  if ((room.rejects ?? []).includes(me)) return { ok: false, reason: 'rejected', action: 'refuse' };
  if (!room.members.includes(me)) return { ok: false, reason: 'not_member', action: 'refuse' };
  if (intOf(room.startedAt, 0) > 0) return { ok: false, reason: 'started', action: 'enter' };
  return { ok: true, action: 'enter' };
}

/**
 * 最小合法 Room（Hot）、用于房间不存在时的兜底。
 * 客户端收到 S2C_347 后直接 new 准备房面板并读 playerInfo / ready / ginfoList / reject，
 * 所以这些 repeated 字段必须存在（空数组），leaderId 必须是自己才不会去关别人的面板。
 */
export function ffMinRoom(opts: {
  roomId?: string;
  mapId: string;
  leaderId: string;
  allocationType?: number;
  teamMode?: number;
}): Record<string, unknown> {
  return {
    roomId: String(opts.roomId ?? ''),
    roomName: '',
    zhanli: 0,
    mapId: String(opts.mapId ?? ''),
    allocationType: intOf(opts.allocationType, 4),
    join: 0,
    playerInfo: [],
    leaderId: String(opts.leaderId ?? ''),
    playersNum: 0,
    ready: [],
    pwd: 0,
    canReady: 0,
    myApplyStatus: 0,
    ginfoList: [],
    ceng: 0,
    realPwd: '',
    zzIds: [],
    teamMode: intOf(opts.teamMode, 0),
    reject: [],
    daoshi: [],
    isChallenge: 0,
    magnificationCount: 0,
    miJingSeason: 0,
  };
}

/** FubenConfig.tickets 列："I0020007,4;I0020002,4" → 两张票及数量；缺表 / 缺行返回空数组。 */
export function ffFubenTickets(mapId: string, col: 'tickets' | 'doubleTicket' = 'tickets'): [string, number][] {
  const t = readTable('FubenConfig.txt');
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf(col) < 0) return [];
  const idCol = t.head.indexOf('id');
  for (const row of t.rows) {
    if (String(row[idCol] ?? '').trim() === String(mapId ?? '')) {
      return ffParsePairs(field(row, t.head, col));
    }
  }
  return [];
}

/**
 * 校验并扣除副本门票（FubenConfig.tickets / doubleTicket）。
 * 与客户端 TeamFubenManager.isOpenSoloItemCount 同源：多张备选票按总数量求和（>= 所需数量），优先扣除有库存的票种。
 */
export function ffConsumeFubenTickets(
  p: { items?: Array<{ tempId?: string; count?: number }> } | null | undefined,
  mapId: string,
  isDouble = false,
): { ok: boolean; consumed: Array<{ tempId: string; count: number }> } {
  const pairs = isDouble ? ffFubenTickets(mapId, 'doubleTicket') : ffFubenTickets(mapId, 'tickets');
  if (!pairs.length) return { ok: true, consumed: [] };
  if (!p || !Array.isArray(p.items)) return { ok: false, consumed: [] };
  const need = Number(pairs[0]?.[1] ?? 0);
  if (need <= 0) return { ok: true, consumed: [] };
  const ids = pairs.map(([tid]) => tid);
  let total = 0;
  for (const it of p.items) {
    if (it.tempId && ids.includes(it.tempId)) total += Number(it.count ?? 0);
  }
  if (total < need) return { ok: false, consumed: [] };
  let left = need;
  const consumedMap = new Map<string, number>();
  for (const tid of ids) {
    if (left <= 0) break;
    for (const it of p.items) {
      if (it.tempId !== tid || left <= 0) continue;
      const take = Math.min(Number(it.count ?? 0), left);
      if (take <= 0) continue;
      it.count = Number(it.count ?? 0) - take;
      left -= take;
      consumedMap.set(tid, (consumedMap.get(tid) ?? 0) + take);
    }
  }
  p.items = p.items.filter((it) => Number(it.count ?? 0) > 0);
  return { ok: true, consumed: [...consumedMap.entries()].map(([tempId, count]) => ({ tempId, count })) };
}

/* ------------------------------------------------------------------ 348 准备 / 拒绝 */

export type Ff348Action = 'ready' | 'refuse';

export interface Ff348Req {
  ok: boolean;
  roomId: string;
  mapId: string;
  type: number;
  action: Ff348Action | null;
  reason?: 'bad_type' | 'bad_room';
}

/** 客户端只发 0（handleReady）与 1（handleRefuse）；其余值一律拒绝。 */
export function ff348ActionOf(type: number): Ff348Action | null {
  const t = intOf(type, -1);
  if (t === 0) return 'ready';
  if (t === 1) return 'refuse';
  return null;
}

export function ffParse348(d: unknown): Ff348Req {
  const body = (d ?? {}) as Record<string, unknown>;
  const roomId = String(body.roomId ?? '').trim();
  const mapId = String(body.mapId ?? '').trim();
  // proto3 defaults:false 下 type=0 会省略为 undefined，需按 0（准备）解析；显式传入非 0/1 仍拒。
  const type = body.type === undefined ? 0 : intOf(body.type, -1);
  const action = ff348ActionOf(type);
  if (!roomId) return { ok: false, roomId, mapId, type, action, reason: 'bad_room' };
  if (!action) return { ok: false, roomId, mapId, type, action, reason: 'bad_type' };
  return { ok: true, roomId, mapId, type, action };
}

export interface Ff348Plan {
  action: Ff348Action | null;
  /** 需要从房间移除（拒绝 = 退房并记 reject） */
  leave: boolean;
  /** 需要扇房态 */
  broadcast: boolean;
  /** ack 的 code */
  code: number;
}

/**
 * 348 的处理计划（纯决策，不动状态）。
 * 准备：复用 rooms.setReadyOf（type 0 恒为「置为已准备」）；拒绝：leaveRoom + 进 rejects。
 */
export function ff348Plan(req: Ff348Req, room: FfRoomSlim | null, playerId: string): Ff348Plan {
  if (!req.ok || !req.action) return { action: req.action, leave: false, broadcast: false, code: -1 };
  if (!room) return { action: req.action, leave: false, broadcast: false, code: -1 };
  if (!room.members.includes(String(playerId ?? ''))) {
    return { action: req.action, leave: false, broadcast: false, code: -1 };
  }
  if (req.action === 'refuse') return { action: 'refuse', leave: true, broadcast: true, code: 0 };
  return { action: 'ready', leave: false, broadcast: true, code: 0 };
}

/* ------------------------------------------------------------------ 431 团本战令红点 */

export interface FfZhanlingGroup {
  /** FubenConfig.teamZhanling 第一段：战令组 id，同时也是 fundData.type（3001..4002） */
  group: string;
  /** 第二段：RechargeData 的商品 id（305000..305005），客户端拿去开充值面板 */
  goods: string;
  verNum: number;
  maps: string[];
}

/** FubenConfig.teamZhanling 聚合；缺表 / 缺列返回空数组。同一组多张图合并 maps。 */
export function ffZhanlingGroups(): FfZhanlingGroup[] {
  const t = readTable('FubenConfig.txt');
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf('teamZhanling') < 0) return [];
  const byGroup = new Map<string, FfZhanlingGroup>();
  for (const row of t.rows) {
    const raw = String(field(row, t.head, 'teamZhanling') ?? '').trim();
    if (!raw) continue;
    const parts = raw.split(',').map((x) => x.trim());
    const group = parts[0] ?? '';
    if (!group) continue;
    const cur = byGroup.get(group);
    const mapId = String(row[t.head.indexOf('id')] ?? '').trim();
    if (cur) {
      cur.maps.push(mapId);
      continue;
    }
    byGroup.set(group, {
      group,
      goods: parts[1] ?? '',
      verNum: intOf(field(row, t.head, 'verNum'), 0),
      maps: [mapId],
    });
  }
  return [...byGroup.values()].sort((a, b) => (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
}

export interface FfFundRow {
  id: number;
  conditionPara: number;
  rewards: [string, number][];
  superRewards: [string, number][];
}

/** fundData 按 type 分组（id 升序）；缺表 / 缺列返回空数组。团本战令的 type 就是 FfZhanlingGroup.group。 */
export function ffFundRows(type: number): FfFundRow[] {
  const t = readTable('fundData.txt');
  if (!t) return [];
  if (t.head.indexOf('id') < 0 || t.head.indexOf('type') < 0 || t.head.indexOf('conditionPara') < 0) return [];
  const want = String(intOf(type, -1));
  const out: FfFundRow[] = [];
  for (const row of t.rows) {
    if (String(field(row, t.head, 'type') ?? '').trim() !== want) continue;
    out.push({
      id: intOf(field(row, t.head, 'id'), 0),
      conditionPara: intOf(field(row, t.head, 'conditionPara'), 0),
      rewards: ffParsePairs(field(row, t.head, 'rewards')),
      superRewards: ffParsePairs(field(row, t.head, 'superRewards')),
    });
  }
  out.sort((a, b) => a.id - b.id);
  return out;
}

/** 某档位的奖励（tier 0 = 普通档 rewards，1 = 超级档 superRewards）。 */
export function ffFundRewards(type: number, id: number, tier = 0): [string, number][] {
  const row = ffFundRows(type).find((r) => r.id === intOf(id, -1));
  if (!row) return [];
  return tier === 1 ? row.superRewards : row.rewards;
}

/** 431 的知识账本键，与 index.ts 里 492 领取用的 key 保持同构。 */
export function ffFundClaimKey(type: number, id: number, tier = 0): string {
  return String(intOf(type, 0)) + ':' + String(intOf(id, 0)) + (tier === 1 ? ':1' : '');
}

export interface Ff431Opts {
  level: number;
  /** 战令是否已购买（由调用方查 p.funds） */
  bought: (group: string) => boolean;
  /** 某 key 是否已领取（由调用方查 p.fundClaimed） */
  claimed: (key: string) => boolean;
  /** 活动结束时间（毫秒）；不给则用 now + 7 天 */
  endTime?: number;
  now?: number;
  /** 只算某一组（调试用）；不给算全部 */
  only?: string[];
}

export interface Ff431Result {
  list: FfReadyRow[];
  hdEndTime: string;
  /** 每组红点原因，方便日志与排查 */
  detail: { group: string; red: boolean; claimable: number; bought: boolean }[];
}

/**
 * 拼 S2C_431 IntStrMsgList。
 * 客户端 _checkRedPointByType 命中条件是「list 里存在 intValue==1 且 strValue==当前组的 verNum 键」，
 * 而 redCheckObject 同时登记了 mainType 与 teamZhanling[0] 两种键 ⇒ 这里两种键各发一行，值保持一致。
 * 红点条件：该组存在「等级达标且未领取」的档位（已购买时额外检查超级档）。
 */
export function ffZhanlingRedList(o: Ff431Opts): Ff431Result {
  const now = Number.isFinite(o.now) ? Number(o.now) : Date.now();
  const level = intOf(o.level, 0);
  const groups = ffZhanlingGroups().filter((g) => !o.only || o.only.includes(g.group));
  const list: FfReadyRow[] = [];
  const detail: Ff431Result['detail'] = [];
  for (const g of groups) {
    const rows = ffFundRows(intOf(g.group, -1));
    const bought = !!o.bought(g.group);
    let claimable = 0;
    for (const r of rows) {
      if (level < r.conditionPara) continue;
      if (!o.claimed(ffFundClaimKey(g.group, r.id, 0))) claimable += 1;
      if (bought && !o.claimed(ffFundClaimKey(g.group, r.id, 1))) claimable += 1;
    }
    const red = claimable > 0;
    detail.push({ group: g.group, red, claimable, bought });
    const flag = red ? 1 : 0;
    list.push({ intValue: flag, strValue: g.group });
    // mainType 键：客户端 redCheckObject 里 mainType 与组 id 都登记，两个键都要给
    for (const mapId of g.maps.slice(0, 1)) {
      const mainType = ffMainTypeOf(mapId);
      if (mainType !== null) list.push({ intValue: flag, strValue: String(mainType) });
    }
  }
  if (!list.length) list.push({ intValue: 0, strValue: '' });
  const end = Number.isFinite(o.endTime) ? Number(o.endTime) : now + 7 * 86400000;
  // 客户端 431 分支只读 list，hdEndTime 只是占位；仍按 13 位毫秒串给，避免格式不一致
  return { list, hdEndTime: String(end), detail };
}

/** FubenConfig.mainType 列；缺表 / 缺行返回 null。 */
export function ffMainTypeOf(mapId: string): number | null {
  const t = readTable('FubenConfig.txt');
  if (!t || t.head.indexOf('id') < 0 || t.head.indexOf('mainType') < 0) return null;
  const idCol = t.head.indexOf('id');
  for (const row of t.rows) {
    if (String(row[idCol] ?? '').trim() === String(mapId ?? '')) {
      return intOf(field(row, t.head, 'mainType'), 0);
    }
  }
  return null;
}

/* ------------------------------------------------- 721 / 722 组队副本状态（配表驱动） */

export interface TeamFubenStatusRow {
  /** 副本 id（FubenConfig.id：`T_f1001` 组队 / `T_syf1001` 双倍） */
  strValue: string;
  /** FubenConfig.challengeCount */
  intValue: number;
  /** FubenConfig.isTeamJdbyBuff（置信度低，见下） */
  intValue2: number;
  /** FubenConfig.mainType */
  intValue3: number;
  /** TuanBenCengData 是否有该 mapId 的层行 ⇒ 1 / 0 */
  intValue4: number;
}

/**
 * 721 `teamFubenlist` 的权威行集与 4 个 int 的取值口径（**全部由配表驱动，无任何硬编码**）。
 *
 * 口径来源：官服四样本的 S2C_721 载荷**逐字节相同**（⇒ 与玩家无关，是纯配置投影），
 * 与客户端 v115 `FubenConfig` / `TuanBenCengData` 逐行反解，50 行 × 4 字段**全部相等**：
 *   intValue  = `FubenConfig.challengeCount`
 *   intValue3 = `FubenConfig.mainType`
 *   intValue4 = `TuanBenCengData` 有该 mapId 的层行 ⇒ 1，否则 0
 *   intValue2 = `FubenConfig.isTeamJdbyBuff`
 *
 * ⚠️ intValue2 的置信度**低（inferred）**：`isTeamJdbyBuff` 在这 50 行上恒为 0（该列唯一一个全 0 的列），
 * 与「服务端恒发 0」不可区分。本实现按配表真实值发（当前也是 0，与官服一致），
 * 但**不宣称语义已证**；待拿到 `isTeamJdbyBuff=1` 的官服样本再复核。
 *
 * 行集 = `FubenConfig` 里 `mainType` 非 0 的**全部**行（官服实测 50 = 26 组队 `T_f*` + 24 双倍 `T_syf*`）。
 * 客户端 `TeamFubenManager.getAllTeamFuBen()` 两个分组（`!isTuanBenSy` 的 `typeTeam` 与 `isTuanBenSy`
 * 的 `syTypeTeam`）都会调 `getSingFuBenStatus()` 裸读 `.intValue`，两组都必须下发；
 * 只发 `T_f*` 会让双倍页签/建房面板同样抛 TypeError。
 *
 * 与 `fubenIds()`（`server/data/fuben.json` 的键，单人副本命名空间 `f1001..f1033`）**严格隔离**：
 * 亲交 326/337/339 用的是 fuben.json 那套 mapId，两者不可合并或互相替换
 * （`f1001` = 狱火裂隙，`T_f1001` = 火焰之心(一区)，是两条完全不同的配置行）。
 */
export function teamFubenStatusRows(): TeamFubenStatusRow[] {
  const fb = readTable('FubenConfig.txt');
  if (!fb || fb.head.indexOf('id') < 0 || fb.head.indexOf('mainType') < 0) return [];
  const idCol = fb.head.indexOf('id');
  // intValue4 的唯一依据：TuanBenCengData.mapId 是否出现
  const layerMaps = new Set<string>();
  const tb = readTable('TuanBenCengData.txt');
  if (tb && tb.head.indexOf('mapId') >= 0) {
    const mapCol = tb.head.indexOf('mapId');
    for (const row of tb.rows) {
      const m = String(row[mapCol] ?? '').trim();
      if (m) layerMaps.add(m);
    }
  }
  const out: TeamFubenStatusRow[] = [];
  for (const row of fb.rows) {
    const id = String(row[idCol] ?? '').trim();
    if (!id) continue;
    const mainType = intOf(field(row, fb.head, 'mainType'), 0);
    if (mainType === 0) continue;
    out.push({
      strValue: id,
      intValue: intOf(field(row, fb.head, 'challengeCount'), 0),
      intValue2: intOf(field(row, fb.head, 'isTeamJdbyBuff'), 0),
      intValue3: mainType,
      intValue4: layerMaps.has(id) ? 1 : 0,
    });
  }
  return out;
}

/** 721 已下发的副本 id 列表。722 的校验源必须与 721 同源，否则客户端按 strValue 命中不了、静默丢弃。 */
export function teamFubenIds(): string[] {
  return teamFubenStatusRows().map((r) => r.strValue);
}

/* ------------------------------------------------- r322 Stage 0：721 intValue2 解锁态（D1 + D8） */

/** 解锁判定所需的玩家侧状态（由 index.ts 接线层从 `PlayerRecord` 摊平，本模块不 import store）。 */
export interface TeamFubenUnlockState {
  /** 经典等级 p.lv */
  lv: number;
  /** TBC 等级 p.tbcLv（本地无 TBC 台账时恒 0） */
  tbcLv: number;
  /** 装等：与 S2C_11 的 3016/3017 同源（index.ts `equipLvOf`，已穿 bag 2/3 的 itemLv 均值） */
  equipLv: number;
  /** 副本通关台账 p.fubenClears（mapId -> 次数） */
  clears: Record<string, number>;
}

/**
 * r322 Stage 0（D1 + D8）：某条组队副本对当前玩家是否「已解锁」。
 *
 * **为什么需要**：客户端 `TeamFuBenView.refreshSingleItem` 里 `at = 0 == Q.intValue2`，
 * `at` 为真时按钮整片置灰（`setAllGray`）且 `rt()` 走「未解锁」分支逐项弹
 * `SCRIPTFANYI002273..002280`；`intValue2 != 0` 才允许直接进建房/层数面板。
 * 官服四样本的 721 载荷 intValue2 恒 0，是因为样本号都没达标 —— 不是「恒 0 的配置投影」。
 * 所以本函数只负责算「该号此刻解锁没」，行集与另外 3 个 int 仍由 `teamFubenStatusRows()` 给（保 721 对拍）。
 *
 * 判据逐条对齐客户端 `TeamFuBenView.rt()`（D8）：
 *   ① `MapConfig.lv`：客户端 `let [req, cur, type] = getShowVerNumLv(n.lv); if (cur < req) fail`，
 *      其中 `getShowVerNumLv(v)` 对 `v >= 1000` 取 TBC 线（req = v-1000，cur = net_tbc_lv）。
 *      **缺 MapConfig 行时跳过等级项**（`T_f1029`/`T_f1031` 就没有行，不能当 0 级要求把整族锁死）。
 *   ② `FubenConfig.equipLv`：客户端 `getNetNumber(net_historyEquipLv) < e.equipLv` 则拒。
 *      本公用 `state.equipLv`（3016/3017 同源）。官服的 historyEquipLv 可能是「历史最高」，
 *      本地无历史台账 ⇒ **标 inferred**。
 *   ③ `FubenConfig.checkMapId`：客户端只有「配置存在 ⇒ 弹错」一条判断（无通关台账），
 *      照抄会把 47/50 行永久锁死；本地用 `p.fubenClears[checkMapId] > 0` 表达「前置副本已通关」，
 *      与 r321 起团本通关按 mapId 落盘的口径同源 ⇒ **标 inferred**。
 */
export function teamFubenUnlocked(mapId: string, state: TeamFubenUnlockState): boolean {
  const id = String(mapId ?? '').trim();
  if (!id) return false;
  const fb = readTable('FubenConfig.txt');
  if (!fb || fb.head.indexOf('id') < 0) return false;
  const idCol = fb.head.indexOf('id');
  const row = fb.rows.find((r) => String(r[idCol] ?? '').trim() === id);
  if (!row) return false;

  // ① MapConfig.lv（缺行 ⇒ 无等级门槛）
  const mc = readTable('MapConfig.txt');
  if (mc && mc.head.indexOf('id') >= 0 && mc.head.indexOf('lv') >= 0) {
    const mIdCol = mc.head.indexOf('id');
    const mRow = mc.rows.find((r) => String(r[mIdCol] ?? '').trim() === id);
    if (mRow) {
      const need = intOf(field(mRow, mc.head, 'lv'), 0);
      if (need >= 1000) {
        if (intOf(state.tbcLv, 0) < need - 1000) return false;
      } else if (intOf(state.lv, 0) < need) {
        return false;
      }
    }
  }

  // ② FubenConfig.equipLv（0 / 缺列 ⇒ 无装等门槛）
  const needEq = intOf(field(row, fb.head, 'equipLv'), 0);
  if (needEq > 0 && intOf(state.equipLv, 0) < needEq) return false;

  // ③ checkMapId（前置副本必须已通关；空串 / '0' ⇒ 无前置）
  const pre = String(field(row, fb.head, 'checkMapId') ?? '').trim();
  if (pre && pre !== '0' && intOf(state.clears?.[pre], 0) <= 0) return false;

  return true;
}

/** r322 Stage 0：按玩家解锁态覆写整批行的 `intValue2`（721 与随后逐行 722 必须用同一份结果）。 */
export function teamFubenStatusRowsFor(state: TeamFubenUnlockState): TeamFubenStatusRow[] {
  return teamFubenStatusRows().map((r) => ({
    ...r,
    intValue2: teamFubenUnlocked(r.strValue, state) ? 1 : 0,
  }));
}

/* ------------------------------------------------- 第228轮：314 扫荡奖励表 */
export interface FfSweepReward { exp: number; money: number; rewards: [string, number][]; }

let sweepTable: Record<string, unknown> | null = null;

function sweepRaw(): Record<string, unknown> {
  if (sweepTable) return sweepTable;
  try {
    sweepTable = JSON.parse(readFileSync(new URL('../../../data/fuben.json', import.meta.url), 'utf8')) as Record<string, unknown>;
  } catch {
    sweepTable = {};
  }
  return sweepTable;
}

/**
 * 第228轮：server/data/fuben.json 的真奖励行（扫荡唯一合法奖励源）。
 * 缺键 / 缺表 / 解析异常一律返回 null —— 绝不走 fubenRewards() 的 I0050001x3 兜底（那是编造）。
 */
export function ffSweepReward(mapId: string): FfSweepReward | null {
  const id = String(mapId ?? '').trim();
  if (!id) return null;
  const row = sweepRaw()[id] as Record<string, unknown> | undefined;
  if (!row || typeof row !== 'object') return null;
  const list = Array.isArray((row as { rewards?: unknown }).rewards) ? ((row as { rewards: unknown[] }).rewards) : [];
  const rewards: [string, number][] = [];
  for (const x of list) {
    const o = (x ?? {}) as { tId?: unknown; count?: unknown };
    const tId = String(o.tId ?? '').trim();
    const n = Math.trunc(Number(o.count) || 0);
    if (tId && n > 0) rewards.push([tId, n]);
  }
  return {
    exp: Math.max(0, Math.trunc(Number((row as { exp?: unknown }).exp) || 0)),
    money: Math.max(0, Math.trunc(Number((row as { money?: unknown }).money) || 0)),
    rewards,
  };
}

