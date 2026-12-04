// 第 189 轮 Batch-A1：世界视图与角色状态 11 个 S2C 推送的载荷构造。
// 14 MoveReq / 16 AroundPlayer / 19 PositionResp / 21 IdsMsg / 24 ParamChangeResp /
// 28 IdMsg / 31 AroundTrap / 32 ItemsResp / 33 Int2Msg / 34 PlayerStyle / 37 MapChangeRes
//
// 纯映射层：只把存档 / 世界快照 / 配置表变成协议对象，不发包、不写存档、不碰 ctx。
// 两表并存：以上 11 个 resp 类型在 proto/gamepb.proto（OLD）与 proto/hot/gamepb.proto（HOT）里都存在，
// 差别只是字段多少 —— 34 少 chongwu / qsHuanHuaId，31 少 lefttime / dir / skillEffectId，
// ItemInfo 少 reForgeCount / leapEquipLv / start，PlayerMsg 少 chongwu 之后的若干外观字段。
// 多给的字段在 OLD 表下由 protobufjs 丢掉（不抛错），所以载荷一律按 HOT 全量给，handler 不用分支。
//
// 客户端对空 repeated 很脆（protobufjs defaults:false 下空 repeated 直接省略 = undefined，
// 客户端裸 .length / [0] 就 TypeError），所以反复出现的字段一律是真实数组，
// 语义上「没有内容」时返回空数组，由调用方决定不发这一帧（见 tools/check-worldview.mjs 与 wiring 文档）。
import { readFileSync } from 'node:fs';
import { isEquipId } from '../equip/equips.ts';
import { viewPlayerOf } from '../../../core/playerview.ts';
import type { PlayerRecord } from '../../../core/store.ts';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
interface Tbl { cols: Map<string, number>; rows: string[][]; }
const CACHE = new Map<string, Tbl>();

/** 读 server/data/config/<name>.txt：第 0 行是列名，第 1 行是类型，数据从第 2 行起（同 smshopinfo.ts）。 */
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
  } catch { /* 缺表退化为 0 行 */ }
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

/** uint32 字段（PlayerMsg.x/y、MoveReq PointMsg.x/y、19 的 x/y）：负值会被 protobufjs 拒，先夹住。 */
function u32(v: unknown, d = 0): number {
  const n = intOf(v, d);
  return n <= 0 ? 0 : n > 4294967295 ? 4294967295 : n;
}

function strOf(v: unknown): string {
  return v == null ? '' : String(v);
}

/** 本服编号：客户端按 String(serverId).match(/s(\d+)/)[1] 取服号，裸数字 1 会抛 TypeError（docs/HANDOVER-20261116.md:130）。 */
export const WV_SERVER_NO = 1;

/** PlayerMsg.serverId 必须是 sN 形态；21 的 strs 走的是 thing id，不要拿这个填。 */
export function wvServerId(no: number = WV_SERVER_NO): string {
  return 's' + Math.max(0, intOf(no));
}

export interface WvPoint { x?: number; y?: number; px?: number; py?: number }

/** PointMsg：x/y 是 uint32（格子坐标），px/py 是 int32（像素内的偏移，朝向修正用）。 */
export function wvPoint(p?: WvPoint): { x: number; y: number; px: number; py: number } {
  return { x: u32(p?.x), y: u32(p?.y), px: intOf(p?.px), py: intOf(p?.py) };
}

/**
 * 14 MoveReq：把某角色「走到这里」告诉同地图的其它连接。
 * 客户端 S2C_14 只读 points[0] → thing.notifyForceStopMove(x, y, px, py)，并且 id == selfId 时直接 return，
 * 所以只对别人扇出；points 至少 1 行，全空时退回 from（上一帧坐标），等价于「原地停住」而不是把人拽到 (0,0)。
 */
export function wvMoveReq(id: string, mapId: string, points: WvPoint[], from?: WvPoint) {
  const pts = (points ?? []).map((p) => wvPoint(p));
  return { id: strOf(id), mapId: strOf(mapId), points: pts.length ? pts : [wvPoint(from)] };
}

/**
 * 16 的单行：ViewPlayer 全量快照（playerview.ts 是唯一权威构造器，这里只覆盖当前位置与 serverId）。
 * 客户端 addUsers 先跳过 playerMsg.id == selfId 的行，再 createByEyeUser(e) 读 playerMsg + attrs + 各子列表。
 */
export function wvViewPlayer(p: PlayerRecord, pos?: WvPoint, isLook = false) {
  const v = viewPlayerOf(p, { isLook });
  return {
    ...v,
    playerMsg: {
      ...v.playerMsg,
      x: u32(pos?.x ?? p.mapX ?? 0),
      y: u32(pos?.y ?? p.mapY ?? 0),
      px: intOf(pos?.px),
      py: intOf(pos?.py),
      serverId: wvServerId(),
    },
  };
}

/**
 * 16 AroundPlayer：进视野时批量下发。客户端 addUsers 直接 e.players.forEach，
 * players 必须是真数组；没有 playerMsg.id 的行会让 addThing(undefined) 出错，先剔掉。
 */
export function wvAroundPlayer(views: Array<{ playerMsg?: { id?: string } }>) {
  const players = (views ?? []).filter((v) => v && v.playerMsg && strOf(v.playerMsg.id) !== '');
  return { players };
}

/**
 * 19 PositionResp：位置校正。客户端 getThing(id) && recorrectPos(dir, x, y)，
 * id 查不到就静默跳过 —— 所以 id 必须是 thing id（= PlayerMsg.id，形如 pNxxx），不是账号/connId。
 */
export function wvPositionResp(id: string, x: number, y: number, dir = 0) {
  return { id: strOf(id), x: u32(x), y: u32(y), dir: intOf(dir) };
}

/**
 * 21 IdsMsg：把这些人从客户端场景里移除。
 * 客户端 removeThings → ThingManager.getThing(strs[i])，键是 thing id（PlayerMsg.id），不是 sN 服号；
 * 空串会误删/白跑，重复会重复 removeThing，先去重剔空。返回空 strs 时不要发（等于空包）。
 */
export function wvIdsMsg(ids: string[]) {
  const seen = new Set<string>();
  const strs: string[] = [];
  for (const raw of ids ?? []) {
    const s = strOf(raw).trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    strs.push(s);
  }
  return { strs };
}

/**
 * 24 ParamChangeResp：属性增量包（11 / 15 / 24 共用同一个客户端入口）。
 * 客户端 PlayerAttrChangeManager.setPlayerAttr：id === '' 或 === 自己 时当自己的属性，否则 getThing(id)
 * （查不到静默 return）；然后逐条读 attrs，key <= 0 的行直接丢，value 一律 Number() 解析（net_speed 还会 /100），
 * 所以 key 必须是正整数、value 统一字符串。attrs 的行可以直接用 progress.ts attrsOf() 的输出。
 */
export function wvParamChangeResp(id: string, attrs: Array<{ key?: number | string; value?: unknown }>) {
  const out: Array<{ key: number; value: string }> = [];
  for (const a of attrs ?? []) {
    const k = intOf(a?.key);
    if (k <= 0) continue;
    out.push({ key: k, value: strOf(a?.value) });
  }
  return { id: strOf(id), attrs: out };
}

/**
 * 28 IdMsg：服务器时间同步。客户端 Number(t.str) 直接当毫秒时间戳（syncServerTime + 开服天数/时间区间判定），
 * 给秒级会被算成 1970 年，所以固定 Math.trunc 毫秒。
 */
export function wvIdMsg(nowMs: number = Date.now()) {
  const n = Number(nowMs);
  return { str: String(Number.isFinite(n) ? Math.trunc(n) : Date.now()) };
}

export interface WvTrapSpawn {
  templateId: string;
  x?: number;
  y?: number;
  id?: string;
  ownerId?: string;
  skillid?: string;
  skillEffectId?: string;
  dir?: number;
  lefttime?: number;
}

const TRAP_DEF = new Map<string, number>();

/** TrapData.id -> delayTime（秒）。152 行，主键列 id，形如 trap2002100；表里没有 skillid 列。 */
function trapDelay(templateId: string): number | null {
  if (!TRAP_DEF.size) {
    const t = table('TrapData');
    for (const f of t.rows) {
      const id = at(t, f, 'id');
      if (id) TRAP_DEF.set(id, intOf(at(t, f, 'delayTime')));
    }
  }
  return TRAP_DEF.has(templateId) ? TRAP_DEF.get(templateId) as number : null;
}

/** 配置表某列是否存在某个值（外观类 id 校验：客户端查不到会 TypeError，这里提前挡掉）。 */
function hasId(name: string, col: string, id: string): boolean {
  if (!id) return false;
  const t = table(name);
  for (const f of t.rows) if (at(t, f, col) === id) return true;
  return false;
}

/** TrapData 行数（探针/文档核对用；0 表示缺表）。 */
export function wvTrapTemplateCount(): number {
  trapDelay('__probe__');
  return TRAP_DEF.size;
}

/** TrapData.id 的 delayTime 原值；模板不存在返回 null（31 的接线侧必须先过这一关）。 */
export function wvTrapDelayOf(templateId: string): number | null {
  const id = String(templateId ?? '').trim();
  return id ? trapDelay(id) : null;
}

/**
 * 31 AroundTrap：在视野内布一批陷阱。
 * 客户端 addTraps 对每行先 getData(TrapData, templateId)，查不到直接 continue（静默丢弃），
 * 所以模板不存在的行在这里就剔掉；lefttime 是字符串（客户端 Number(a.lefttime)），缺省取模板 delayTime 秒；
 * dir 缺省 0 = DIR_UP（client-hot/ThingConst.ts 的 DIR：DIR_UP=0，客户端那句是 a.dir || DIR_UP）；
 * x/y 是 int32；id 缺省用 templateId#x,y 保证同图唯一。
 */
export function wvAroundTrap(spawns: WvTrapSpawn[], ownerId = '') {
  const trapList: Array<Record<string, unknown>> = [];
  for (const s of spawns ?? []) {
    const tid = strOf(s?.templateId).trim();
    const delay = tid ? trapDelay(tid) : null;
    if (delay === null) continue;
    const x = intOf(s?.x);
    const y = intOf(s?.y);
    const lt = s?.lefttime === undefined ? delay : intOf(s.lefttime, delay);
    trapList.push({
      pkValue: 0,
      x,
      y,
      id: strOf(s?.id) || tid + '#' + x + ',' + y,
      ownerId: strOf(s?.ownerId) || strOf(ownerId),
      templateId: tid,
      skillid: strOf(s?.skillid),
      visibleList: [],
      lefttime: String(lt < 0 ? 0 : lt),
      dir: intOf(s?.dir, 0),
      skillEffectId: strOf(s?.skillEffectId),
    });
  }
  return { trapList };
}

/**
 * 32 ItemsResp：奖励面板。客户端 showRewardPanel(t.items) 只按 tempId 取图标/名字与 count 显示，
 * 不看背包位，所以 currIndexX/Y 给 0、isRandomAttr=1 与背包下发口径一致。
 * 注意：8 号背包 ItemsResp 已由 index.ts 既有行构造负责（带 bag 维度与槽位），不要用这个替换；
 * items 为空时返回空数组（空奖励面板没有意义，调用方别发）。
 */
export function wvItemsResp(items: Array<{ tempId?: string; count?: number; uuid?: string }>, weidu = 0) {
  const rows = (items ?? [])
    .filter((x) => strOf(x?.tempId) !== '')
    .map((x) => ({
      tempId: strOf(x.tempId),
      uuid: strOf(x.uuid),
      count: intOf(x.count, 1) || 1,
      currIndexX: 0,
      currIndexY: 0,
      isBind: 0,
      isLock: 0,
      itemLv: 1,
      zhanli: 0,
      isRandomAttr: 1,
      mainAttr: [],
    }));
  return { weidu: intOf(weidu), items: rows };
}

/**
 * 33 Int2Msg：一条「获得道具 xN」系统提示。实测客户端只判 (t.it2) > 0 并用 it2 拼文案，
 * it1 一个字节都不读（脚本里直接 addColor(文案 + t.it2)），所以 it1 传 0 即可，别指望它带道具 id。
 */
export function wvInt2Msg(it1: number | string, it2: number) {
  return { it1: intOf(it1), it2: intOf(it2) };
}

/**
 * 34 PlayerStyle：某人换了外观，同地图扇出。
 * 客户端 ThingManager.updatePlayerStyle(t) 全部字段都读：
 *   zhuWeapon/fuWeapon → updateWeaponType → getEquipConfigById(id)（假 id 直接 TypeError，空串安全）
 *   piFuId → updateUserSkin（PlotManager 再查 PiFuAdvenData 换 spine）
 *   ChengHaoId → updateChenghao；chongwu → updatePetSkin（查 ZhaoHuanWuData，假 id 同样 TypeError）；hide → updateOpacity
 * 所以武器/宠物 id 必须真实：这里按 EquipsData / ZhaoHuanWuData 主键校验，脏 id 退空串（客户端会当成没换）。
 * piFuId 与 playerMsg 同源（waiGuan.using['2']），不另做校验，免得与 16/3 里那份不一致。
 * 外观穿戴位：waiGuan.using['0'..'4'] = 头像/称号/皮肤/头像框/气泡；HOT 才有的 chongwu/qsHuanHuaId 在 OLD 表编码时被丢弃。
 */
export function wvPlayerStyle(p: PlayerRecord, opt?: { zhuWeapon?: string; fuWeapon?: string; chongwu?: string; hide?: number }) {
  const w = p.waiGuan?.using ?? {};
  const wid = (v: unknown) => {
    const s = strOf(v).trim();
    return s && isEquipId(s) ? s : '';
  };
  const chong = strOf(opt?.chongwu).trim();
  return {
    id: strOf(p.id),
    zhuWeapon: wid(opt?.zhuWeapon),
    fuWeapon: wid(opt?.fuWeapon),
    piFuId: strOf(w['2']),
    ChengHaoId: strOf(w['1']),
    hide: intOf(opt?.hide, 0),
    chongwu: chong && hasId('ZhaoHuanWuData', 'id', chong) ? chong : '',
    qsHuanHuaId: strOf(p.qsHuanHua?.using),
  };
}

/**
 * 37 MapChangeRes：重连/换线的「数据重置」信号。
 * 客户端 netFun 里没有它，heat 端由 ReLoginManager 订阅 S2C_37：code == 0 → requestResetData()（再发 C2S_38 回放），
 * code == -10 → 重试，其它 → reconnectFail。包体字段客户端一个都不读，所以恒发空对象，语义全在 code 上。
 */
export function wvMapChangeRes() {
  return {};
}
