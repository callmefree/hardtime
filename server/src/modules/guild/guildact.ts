/**
 * 第 189 轮 Batch-B3d/C1：公会召集(187) / 公会伙伴方案(1119) / 公会对决难度(1123) 纯逻辑模块。
 *
 * 双表实测（proto/msgmap.json 与 proto/hot/msgmap.json，2026-11-19 复核）：
 *   187  OLD req=SkillQuick{index,skillId} resp=SkillQuick   HOT req=SkillQuick{index,skillId,auto} resp=SkillQuick
 *   1119 OLD req=— resp=—                                  HOT req=IntStrMsg{intValue,strValue} resp=—
 *   1123 OLD req=— resp=—                                  HOT req=IntStr2Msg{intValue,strValue,strValue2} resp=IntMsg{it}
 * 1119/1123 在 OLD 表两侧连类型都没有 → 旧表只能 ackCode（index.ts:13549），不能 ctx.send。
 *
 * 客户端契约（client-hot，行号为单文件 bundle 内命中位置）：
 *  - GuildZhaoJiUI.ts onBtnClickGo()：sendPbMsg(G.C2S_187, {strValue:transferId,
 *    strValue2:playerData.curMapId, strValue3:transferXY})。但 MessageProto.ts 的
 *    reqProtoMap.set(187,C.SkillQuick) 只有 index/skillId(/auto) 字段 → 这三个键全部被
 *    protobufjs 丢弃，实测 encode 后长度为 0、decode 得到 {}。所以线上服务端收到的
 *    d 恒为 null（proto.ts decodeReq 空包返回 null）。本模块同时接受「客户端形状」
 *    （供单测/未来热更修正）与「线形状」；wireEmpty=true 即线上真实情况。
 *    S2C_187 在 client-hot 没有任何消费者（PeakRankManager 里的 S2C_1870..1873 是
 *    另外的协议号），所以回包只保证类型合法，不做业务假设。
 *  - GuildHuobanItem.ts onSkillProgramsClick(t)：sendMsgCallBack(C2S_1119,
 *    {strValue:伙伴id, intValue:方案序号}, cb, t)。NetClient 的 extra 参数先入栈，
 *    payload/code 后追加 → cb(t, payload, code)，回调只看 code==0，方案序号取自第一个
 *    extra 参数 t，因此 S2C 无类型/null 载荷是安全的；方案序号来自 customProgramsCfg
 *    的 0 基索引，与 SkillOrderData.txt 的 24 行 skillOrderTxt 对齐。
 *  - GuildDuiJueDlg.ts 难度下拉：sendMsgCallBack(C2S_1123,
 *    {intValue:this.battleLevels[t], strValue:对方id, strValue2:对方serverId}, ()=>{})。
 *    battleLevels=[80,100,120,150]，回调两个参数全忽略。难度档位与
 *    GongHuiZhanConstData.diffPercentLv="0.8,1,1.2,1.5" 一一对应（×100），
 *    所以服务端从配置表派生合法值，不硬编码。S2C_1123 IntMsg 回显难度仅作留痕。
 *
 * 配置表（server/data/config/*.txt，反引号分隔，首行表头 / 次行类型 / 第 3 行起数据）：
 *   SkillOrderData.txt     skillOrderTxt 非空 24 行 → 1119 方案序号上限 0..23
 *   MapConfig.txt          id|name|... 166 行 → 187 的 strValue2(当前地图) 校验
 *   GongHuiZhanConstData   diffPercentLv 4 档 → 1123 难度合法集
 * 表/列缺失时不抛异常：gaCol()/gaRows() 返回 []，gaMapName()/gaDuelLevels() 返回 ''/客户端兜底档位。
 *
 * 载荷不变量：187/1123 的响应类型（SkillQuick / IntMsg）都只有标量字段，没有 repeated，
 * 因此「至少 1 条占位行」规则不适用；defaults:false 下 0/'' 会被整键丢掉，空包本身合法。
 * 1119 无响应类型，只能 ackCode。
 *
 * 诚实边界：
 *  - 187 线上恒空包，服务端无法知道 transferId/地图/坐标；ga187Check 对 wireEmpty
 *    返回 ok+reason='empty-wire'（只登记点击，不伪造数据），接线处 log 后 ack 即可。
 *  - 1119 不校验伙伴 id 是否属于目录（模块只依赖 node:fs，不 import rooms.ts）；
 *    调用方可传 partnerIds 做严格校验，不传时只验非空 + 方案序号范围。
 *  - 1123 只记录玩家选择，不改 gwState 的布阵/战报；真正开战仍走 1104/1109。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = "`";
/** 表名可带可不带 .txt（调用方习惯写全名），这里统一去掉后缀再拼路径。 */
function tblPath(name: string): URL {
  const base = String(name ?? '').replace(/\.txt$/i, '');
  return new URL('../../../data/config/' + base + '.txt', import.meta.url);
}
type Row = Record<string, string>;
const rowsCache = new Map<string, Row[]>();
const headCache = new Map<string, string[]>();

/** 读 server/data/config/<name>.txt：首行表头、次行类型、第 3 行起按反引号切列。表缺则 []。 */
function readTable(name: string): Row[] {
  const hit = rowsCache.get(name);
  if (hit) return hit;
  let rows: Row[] = [];
  try {
    const txt = readFileSync(tblPath(name), 'utf8').replace(/\r\n/g, '\n');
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
  rowsCache.set(name, rows);
  return rows;
}

function headOf(name: string): string[] {
  const hit = headCache.get(name);
  if (hit) return hit;
  let head: string[] = [];
  try {
    const txt = readFileSync(tblPath(name), 'utf8').replace(/\r\n/g, '\n');
    head = (txt.split('\n')[0] ?? '').split(SEP);
  } catch {
    head = [];
  }
  headCache.set(name, head);
  return head;
}

/** 取一列；表缺或列名不存在都是 []（配置缺列）。 */
function colOf(name: string, key: string): string[] {
  const head = headOf(name);
  const i = head.indexOf(key);
  if (i < 0) return []; // 配置缺列
  return readTable(name).map((r) => r[key] ?? '');
}

function intOf(s: string | undefined, def = 0): number {
  const n = Number((s ?? '').trim());
  return Number.isFinite(n) ? n : def;
}

function objOf(d: unknown): Record<string, unknown> {
  return d && typeof d === 'object' ? d as Record<string, unknown> : {};
}

/* ---------------- 接线元数据：探针与接线文档共用一张表 ---------------- */
export const GUILDACT_IDS: readonly number[] = [187, 1119, 1123];

export interface GaSide { req: string; resp: string }
export interface GaIdMeta {
  id: number;
  client: string;
  old: GaSide;
  hot: GaSide;
  /** resp 侧没有类型，只能 ackCode */
  ackOnly: boolean;
  source: string;
}

export function guildactMeta(): GaIdMeta[] {
  return [
    {
      id: 187,
      client: 'GuildZhaoJiUI.onBtnClickGo (sendPbMsg)',
      old: { req: 'SkillQuick', resp: 'SkillQuick' },
      hot: { req: 'SkillQuick', resp: 'SkillQuick' },
      ackOnly: false,
      source: '客户端三个 strValue* 被 SkillQuick 丢掉→线上空包；无 S2C_187 消费者，回包只保类型合法',
    },
    {
      id: 1119,
      client: 'GuildHuobanItem.onSkillProgramsClick (sendMsgCallBack)',
      old: { req: '', resp: '' },
      hot: { req: 'IntStrMsg', resp: '' },
      ackOnly: true,
      source: 'SkillOrderData.skillOrderTxt 24 行校验方案序号；无 resp 类型 → ackCode',
    },
    {
      id: 1123,
      client: 'GuildDuiJueDlg.diff.bindSelectHandler (sendMsgCallBack)',
      old: { req: '', resp: '' },
      hot: { req: 'IntStr2Msg', resp: 'IntMsg' },
      ackOnly: false,
      source: 'GongHuiZhanConstData.diffPercentLv 4 档派生 [80,100,120,150]；IntMsg.it 回显难度',
    },
  ];
}

/* ---------------- 配置读取（惰性缓存） ---------------- */
/** SkillOrderData 中有 skillOrderTxt 的行数（客户端 customProgramsCfg 长度）。 */
export function gaSkillOrderCount(): number {
  let n = 0;
  for (const v of colOf('SkillOrderData.txt', 'skillOrderTxt')) if (String(v).trim()) n++;
  return n; // 配置缺列时为 0 → 所有序号都判非法，不假装成功
}

export function gaSkillOrderNames(): string[] {
  return colOf('SkillOrderData.txt', 'skillOrderTxt').filter((v) => String(v).trim());
}

export function gaMapName(mapId: string): string {
  const ids = colOf('MapConfig.txt', 'id');
  const names = colOf('MapConfig.txt', 'name');
  const i = ids.indexOf(String(mapId ?? '').trim());
  return i >= 0 ? (names[i] ?? '') : ''; // 配置缺列或查不到都返回 ''
}

/** 从 diffPercentLv="0.8,1,1.2,1.5" 派生客户端 battleLevels；缺列时用客户端硬编码兜底。 */
export function gaDuelLevels(): number[] {
  const raw = colOf('GongHuiZhanConstData.txt', 'diffPercentLv').find((v) => String(v).trim()) ?? '';
  if (!raw) return [80, 100, 120, 150]; // 配置缺列
  const out = String(raw).split(',').map((x) => Math.round(Number(x.trim()) * 100))
    .filter((n) => Number.isFinite(n) && n > 0);
  return out.length ? out : [80, 100, 120, 150];
}

export function guildactTableSizes() {
  return {
    skillOrder: gaSkillOrderCount(),
    map: readTable('MapConfig.txt').length,
    guildWarConst: readTable('GongHuiZhanConstData.txt').length,
    duelLevels: gaDuelLevels(),
  };
}

/* ---------------- 玩家存档挂件（不动 store.ts，沿用 fwdsp.ts 的 holder 模式） ---------------- */
export interface GaSave {
  /** 1119：伙伴 id → 方案序号（0..SkillOrderData 行数-1） */
  huoBanPrograms?: Record<string, number>;
  /** 1123：最近一次对决难度选择（留痕，不驱动开战） */
  duelPick?: { level: number; targetId: string; serverId: string; at: number };
}
type GaHolder = PlayerRecord & { ga?: GaSave };

export function gaStateOf(p: PlayerRecord): GaSave {
  const h = p as GaHolder;
  if (!h.ga) h.ga = {};
  return h.ga;
}

export function gaReset(p: PlayerRecord): void {
  delete (p as GaHolder).ga;
}

/* ---------------- 187 公会召集（SkillQuick → SkillQuick） ---------------- */
export interface Ga187Req {
  /** 线形状：SkillQuick.index */
  index: number;
  /** 线形状：SkillQuick.skillId */
  skillId: string;
  /** 线形状：hot 表才有 auto */
  auto: number;
  /** 客户端形状：strValue（召集 id，线上丢失） */
  transferId: string;
  /** 客户端形状：strValue2（当前地图 id，线上丢失） */
  mapId: string;
  /** 客户端形状：strValue3（坐标，线上丢失） */
  xy: string;
  /** true = 没有任何 SkillQuick 字段，即线上真实空包 */
  wireEmpty: boolean;
}

export function ga187NormalizeReq(d: unknown): Ga187Req {
  const o = objOf(d);
  const hasWire = ['index', 'skillId', 'auto'].some((k) => k in o);
  return {
    index: intOf(String(o.index ?? ''), 0),
    skillId: String(o.skillId ?? ''),
    auto: intOf(String(o.auto ?? ''), 0),
    transferId: String(o.strValue ?? ''),
    mapId: String(o.strValue2 ?? ''),
    xy: String(o.strValue3 ?? ''),
    wireEmpty: !hasWire,
  };
}

export interface Ga187Check { ok: boolean; code: number; reason: string; mapName: string }

export function ga187Check(req: Ga187Req): Ga187Check {
  // 地图校验先于「空包」判定：客户端形状的 strValue2 即便线上被丢掉，也仍然是可校验语义。
  const mapName = req.mapId ? gaMapName(req.mapId) : '';
  if (req.mapId && !mapName) return { ok: false, code: -4, reason: 'unknown-map', mapName: '' };
  if (req.wireEmpty) return { ok: true, code: 0, reason: 'empty-wire', mapName };
  if (!Number.isInteger(req.index) || req.index < 0) return { ok: false, code: -2, reason: 'bad-index', mapName };
  if (!req.skillId) return { ok: false, code: -3, reason: 'no-skill-id', mapName };
  return { ok: true, code: 0, reason: 'ok', mapName };
}

/** SkillQuick 响应体；OLD 表没有 auto 字段，hot=true 才带（否则会被 coerce 静默丢掉）。 */
export function ga187Resp(req: Ga187Req, hot: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = { index: req.index, skillId: req.skillId };
  if (hot) body.auto = req.auto;
  return body;
}

/* ---------------- 1119 公会伙伴方案（IntStrMsg → 无 resp） ---------------- */
export interface Ga1119Check { ok: boolean; code: number; reason: string; partnerId: string; idx: number }

export function ga1119Check(
  d: unknown,
  planCount: number = gaSkillOrderCount(),
  partnerIds?: readonly string[],
): Ga1119Check {
  const o = objOf(d);
  const partnerId = String(o.strValue ?? '').trim();
  const idx = Number(o.intValue);
  if (!partnerId) return { ok: false, code: -1, reason: 'no-partner', partnerId: '', idx: -1 };
  if (partnerIds && partnerIds.length && !partnerIds.includes(partnerId)) {
    return { ok: false, code: -2, reason: 'unknown-partner', partnerId, idx: -1 };
  }
  if (!Number.isInteger(idx) || idx < 0 || idx >= planCount) {
    return { ok: false, code: -3, reason: 'bad-index', partnerId, idx: Number.isFinite(idx) ? idx : -1 };
  }
  return { ok: true, code: 0, reason: 'ok', partnerId, idx };
}

export function ga1119Apply(
  p: PlayerRecord,
  d: unknown,
  planCount: number = gaSkillOrderCount(),
  partnerIds?: readonly string[],
): Ga1119Check {
  const r = ga1119Check(d, planCount, partnerIds);
  if (r.ok) {
    const s = gaStateOf(p);
    (s.huoBanPrograms ??= {})[r.partnerId] = r.idx;
  }
  return r;
}

export function ga1119ProgramOf(p: PlayerRecord, partnerId: string): number {
  const v = (p as GaHolder).ga?.huoBanPrograms?.[String(partnerId ?? '')];
  return typeof v === 'number' ? v : -1;
}

/* ---------------- 1123 公会对决难度（IntStr2Msg → IntMsg） ---------------- */
export interface Ga1123Check {
  ok: boolean;
  code: number;
  reason: string;
  level: number;
  levelIndex: number;
  targetId: string;
  serverId: string;
}

export function ga1123Check(d: unknown, levels: readonly number[] = gaDuelLevels()): Ga1123Check {
  const o = objOf(d);
  const level = Number(o.intValue);
  const targetId = String(o.strValue ?? '').trim();
  const serverId = String(o.strValue2 ?? '').trim();
  const levelIndex = levels.indexOf(level);
  if (levelIndex < 0) return { ok: false, code: -1, reason: 'bad-level', level, levelIndex: -1, targetId, serverId };
  if (!targetId) return { ok: false, code: -2, reason: 'no-target', level, levelIndex, targetId, serverId };
  if (!/^s\d+$/.test(serverId)) return { ok: false, code: -3, reason: 'bad-server', level, levelIndex, targetId, serverId };
  return { ok: true, code: 0, reason: 'ok', level, levelIndex, targetId, serverId };
}

/** IntMsg{it}；客户端回调忽略此帧，回显难度只为日志/探针可观测。 */
export function ga1123Resp(r: Ga1123Check): Record<string, unknown> {
  return { it: r.ok ? r.level : 0 };
}

export function ga1123Apply(p: PlayerRecord, d: unknown, levels: readonly number[] = gaDuelLevels()): Ga1123Check {
  const r = ga1123Check(d, levels);
  if (r.ok) {
    gaStateOf(p).duelPick = { level: r.level, targetId: r.targetId, serverId: r.serverId, at: Date.now() };
  }
  return r;
}
