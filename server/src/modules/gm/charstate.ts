// 第 189 轮 Batch-A2：角色状态 / 技能状态推送（15 个 id）的载荷构造。
// 46  AroundMonster       召唤物（眼位宠物）视野列表
// 50  IdMsg               团本分层输出日志
// 72  StrengthVerList     强化等级总表（装备强化 type=2 / 英雄强化 type=3，verNum 0/1）
// 85  CardSjResp          藏品收集进度单行
// 86  AttrStatisticsResp  藏品属性汇总
// 90  IntStrList          藏品持有数量（cardItemInfo 增量）
// 113 IdsMsg              可释放条件技能池
// 114 Int2Str2Msg         单次属性变化技能
// 115 IdsMsg              待重置 CD 的技能
// 116 IntStrMsg           消耗变化技能
// 117 Int2StrMsg          CD 变化技能
// 118 PathReq             龙技能路径特效
// 119 IntStrMsg           无视条件判定技能
// 120 IntStrMsg           当前 CD 推送
// 122 IntStrMsg           无视血量判定技能
//
// 纯映射层：只把存档 / 世界状态 / 配置表变成协议对象，不发包、不写存档、不碰 ctx。
// 值的合法性在这里就卡死而不是留给客户端：凡是客户端会「裸解引用配置表结果」的字段
// （46 的 tId、85 的 id、86 的 attrName、106/113-122 的技能 id），查表失败一律抛错；
// index.ts 的 dispatch 会 catch 住 handler 异常只记日志（进程不退出），所以抛错 = 这一帧不发，
// 比下发一帧客户端必崩的包更安全。空 repeated 在 protobufjs defaults:false 下会被省略成
// undefined，所以客户端有裸读的 repeated（46 monsterMsgList、72 zbStrengLvs）恒 >= 1 行。
//
// 表口径：server/data/config/<表>.txt，反引号分隔，第 0 行列名、第 1 行类型、数据从第 2 行起。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const NL = String.fromCharCode(10);
const CR = String.fromCharCode(13);
interface Tbl { cols: Map<string, number>; rows: string[][]; }
const CACHE = new Map<string, Tbl>();

function table(name: string): Tbl {
  let t = CACHE.get(name);
  if (t) return t;
  const cols = new Map<string, number>();
  const rows: string[][] = [];
  try {
    const text = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8');
    const all = text.split(NL);
    (all[0] || '').split(SEP).forEach((h, i) => cols.set(h.trim(), i));
    for (let i = 2; i < all.length; i++) {
      const f = all[i].replace(CR, '').split(SEP);
      if (f[0] && f[0].trim()) rows.push(f);
    }
  } catch { /* 缺表退化为 0 行，交给调用方按空处理 */ }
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

/** int32：protobufjs 对越界 int32 是直接 encode 越界而不是拒绝，这里先夹。 */
function i32(v: unknown, d = 0): number {
  const n = intOf(v, d);
  return n < -2147483648 ? -2147483648 : n > 2147483647 ? 2147483647 : n;
}

/** uint32（PathReq.pathTime / type、PointMsg.x/y）：负值会被 protobufjs 拒，先夹住。 */
function u32(v: unknown, d = 0): number {
  const n = intOf(v, d);
  return n <= 0 ? 0 : n > 4294967295 ? 4294967295 : n;
}

function strOf(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

/** 数值转协议里的十进制字符串：最多 4 位小数，去掉尾随 0（同 attrstat.ts 口径）。 */
function numStr(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  const s = n.toFixed(4).replace(/\.?0+$/, '');
  return s === '' || s === '-' ? '0' : s;
}

function fail(what: string): never {
  throw new Error('第 189 轮 Batch-A2 ' + what);
}

/* ---------------- 配置表索引（懒加载，只读） ---------------- */

/** ZhaoHuanWuData：召唤物（宠物）模板表。46 的 tId 必须命中这里。 */
let zhaoHuan: Map<string, { hpVal: number; moveSpeed: number; lv: number }> | null = null;
function zhaoHuanById(id: string): { hpVal: number; moveSpeed: number; lv: number } | null {
  if (!zhaoHuan) {
    zhaoHuan = new Map();
    const t = table('ZhaoHuanWuData');
    for (const f of t.rows) {
      const key = at(t, f, 'id');
      if (!key) continue;
      zhaoHuan.set(key, {
        hpVal: intOf(at(t, f, 'hpVal')),
        moveSpeed: intOf(at(t, f, 'moveSpeed')),
        lv: intOf(at(t, f, 'lv')),
      });
    }
  }
  return zhaoHuan.get(id) ?? null;
}

/** SkillData：客户端 getSkillConfig 用 realId，CD 表用 Number(id)。两套 id 都要能查。 */
let skillIdx: { realIds: Set<string>; ids: Set<string> } | null = null;
function skillIndex(): { realIds: Set<string>; ids: Set<string> } {
  if (!skillIdx) {
    const realIds = new Set<string>();
    const ids = new Set<string>();
    const t = table('SkillData');
    for (const f of t.rows) {
      const r = at(t, f, 'realId');
      const i = at(t, f, 'id');
      if (r) realIds.add(r);
      if (i) ids.add(String(intOf(i)));
    }
    skillIdx = { realIds, ids };
  }
  return skillIdx;
}

/** 技能 id 归一成十进制字符串（客户端 117/120 会用 Number(strValue) 当 key）。 */
function skillIdStr(v: unknown, allowRealId: boolean): string {
  const raw = strOf(v).trim();
  if (!raw) fail('技能 id 为空');
  const idx = skillIndex();
  const num = String(intOf(raw));
  if (idx.ids.has(num)) return num;
  if (allowRealId && idx.realIds.has(raw)) return raw;
  if (allowRealId && idx.realIds.has(num)) return num;
  fail('技能 id 不在 SkillData：' + raw);
}

/** CangPinShouJiData：藏品收集条目（85 的 id 必须命中，客户端裸读 getData(...).type）。 */
let shouJi: Map<string, { count: number; verNum: number; type: number }> | null = null;
function shouJiById(id: string): { count: number; verNum: number; type: number } | null {
  if (!shouJi) {
    shouJi = new Map();
    const t = table('CangPinShouJiData');
    for (const f of t.rows) {
      const key = at(t, f, 'id');
      if (!key) continue;
      shouJi.set(key, {
        count: intOf(at(t, f, 'count')),
        verNum: intOf(at(t, f, 'verNum')),
        type: intOf(at(t, f, 'type')),
      });
    }
  }
  return shouJi.get(id) ?? null;
}

/** CangPinData：藏品卡模板（90 的 strValue 用它的 id，86 的 attrName 用它配置的词条名）。
 * attrsById 保留「这张卡的主词条顺序」，因为 CangPinLvData.mainMagic 实测 11408 行全空，
 * 级别的词条名只能从卡表拿，数值在 CangPinLvData.mainMagicVal 里（两者行数实测完全对齐）。 */
let cardIdx: { ids: Set<string>; attrs: Set<string>; attrsById: Map<string, string[]> } | null = null;
function cardIndex(): { ids: Set<string>; attrs: Set<string>; attrsById: Map<string, string[]> } {
  if (!cardIdx) {
    const ids = new Set<string>();
    const attrs = new Set<string>();
    const attrsById = new Map<string, string[]>();
    const t = table('CangPinData');
    for (const f of t.rows) {
      const key = at(t, f, 'id');
      if (key) ids.add(key);
      const main = at(t, f, 'magicAttrs1').split(';').map((x) => x.trim()).filter(Boolean);
      if (key && main.length) attrsById.set(key, main);
      for (const k of ['magicAttrs1', 'seniorAttr_0']) {
        for (const a of at(t, f, k).split(';')) {
          const name = a.trim();
          if (name) attrs.add(name);
        }
      }
    }
    cardIdx = { ids, attrs, attrsById };
  }
  return cardIdx;
}

/** CangPinLvData：(id@lv) -> 主属性词条与数值，86 的求和口径。 */
let cardLvIdx: Map<string, { attrs: { name: string; value: number }[] }> | null = null;
function cardLvAttrs(cardId: string, lv: number): { name: string; value: number }[] {
  if (!cardLvIdx) {
    cardLvIdx = new Map();
    const t = table('CangPinLvData');
    for (const f of t.rows) {
      const key = at(t, f, 'id') + '@' + intOf(at(t, f, 'lv'));
      const vals = at(t, f, 'mainMagicVal').split(';').map((x) => Number(x) || 0);
      const main = at(t, f, 'mainMagic').split(';').filter(Boolean);
      const names = main.length ? main : (cardIndex().attrsById.get(at(t, f, 'id')) ?? []);
      cardLvIdx.set(key, { attrs: names.map((n, i) => ({ name: n.trim(), value: vals[i] || 0 })) });
    }
  }
  return cardLvIdx.get(cardId + '@' + intOf(lv))?.attrs ?? [];
}

/** 表规模自查（wiring/单元测试用）：每张表的行数，缺表就是 0。 */
export function csTableSizes(): Record<string, number> {
  return {
    ZhaoHuanWuData: table('ZhaoHuanWuData').rows.length,
    SkillData: table('SkillData').rows.length,
    CangPinShouJiData: table('CangPinShouJiData').rows.length,
    CangPinData: table('CangPinData').rows.length,
    CangPinLvData: table('CangPinLvData').rows.length,
    cangPinAttrNames: cardIndex().attrs.size,
  };
}

/* ---------------- 46 AroundMonster ---------------- */

/** 46 的一行召唤物。id 是场上 thing id（客户端 ThingManager 按它建 follower），tId 是模板 id。 */
export interface CsEyePetRow {
  tId: string;
  id: string;
  x?: number;
  y?: number;
  dir?: number;
  /** 客户端按 0.01 * moveSpeed 解释速度，传 100 = 1 格/秒 */
  moveSpeed?: number;
  curHp?: number | string;
  maxHp?: number | string;
  curEnergy?: number;
  maxEnergy?: number;
  death?: number;
  belongTo?: string;
  lv?: number;
  group?: string;
  /** 客户端只在 length > 0 时调 addWalkPath，不给就不会有寻路队列 */
  points?: { x?: number; y?: number; px?: number; py?: number }[];
}

/** 第 189 轮 Batch-A2：46 AroundMonster 召唤物视野。
 * 客户端 MapManager.addEyePets(e) 逐行 getData(ZhaoHuanWuData, t.tId)，查不到直接 return ——
 * 一个脏 tId 会让整帧宠物都不显示，所以这里先查表，脏 id 抛错（handler 层 catch 掉不发这一帧）。
 * 顺序保持入参顺序；空数组照样返回 { monsterMsgList: [] }，由调用方决定不发。 */
export function csEyePets(rows: CsEyePetRow[]): { monsterMsgList: Record<string, unknown>[] } {
  const out: Record<string, unknown>[] = [];
  for (const r of rows) {
    const tId = strOf(r && r.tId).trim();
    if (!tId) fail('46 tId 为空');
    const def = zhaoHuanById(tId);
    if (!def) fail('46 tId 不在 ZhaoHuanWuData：' + tId + '（客户端 addEyePets 会后整帧 return）');
    const id = strOf(r.id).trim();
    if (!id) fail('46 thing id 为空（tId=' + tId + '）');
    const maxHp = r.maxHp === undefined || r.maxHp === null || r.maxHp === '' ? (def.hpVal || 1) : intOf(r.maxHp);
    const curHp = r.curHp === undefined || r.curHp === null || r.curHp === '' ? maxHp : intOf(r.curHp);
    const msg: Record<string, unknown> = {
      id,
      tId,
      x: u32(r.x),
      y: u32(r.y),
      dir: i32(r.dir),
      moveSpeed: i32(r.moveSpeed === undefined || r.moveSpeed === null ? 100 : r.moveSpeed),
      lv: i32(r.lv === undefined || r.lv === null ? def.lv : r.lv),
      death: i32(r.death),
      curHp: String(curHp),
      maxHp: String(maxHp),
      curEnergy: i32(r.curEnergy),
      maxEnergy: i32(r.maxEnergy),
      belongTo: strOf(r.belongTo),
      points: (r.points ?? []).map((p) => ({ x: u32(p.x), y: u32(p.y), px: i32(p.px), py: i32(p.py) })),
    };
    if (r.group) msg.group = strOf(r.group);
    out.push(msg);
  }
  return { monsterMsgList: out };
}

/** 第 189 轮 Batch-A2：50 IdMsg（TeamFubenManager 只取 e.str 打一行 '团本分层输出'+str）。 */
export function csTeamFubenLog(str: unknown): { str: string } {
  return { str: strOf(str) };
}

/* ---------------- 72 StrengthVerList ---------------- */

/** 强化的「维度」：官服 S2C_72 只发 **1 组 weidu=2**。
 *
 * r378 Batch 19P（按 19N 诊断 P0-1）：客户端 `RoleQiangHuaView.findSuitNum` / `findSuitNumRed` /
 * `PlayerData.setEquipStrengthLv` 全部**裸取第 0 组**（`zbStrengLvs[0].lvs` / `typeLvs[0].lvs`），
 * 所以「第 0 组是哪个 weidu」直接决定界面对不对。
 * 旧实现按 `CS_STREN_WEIDUS=[1..7]` 发 7 组，第 0 组是 weidu=1（恒全 0），而存档里的等级键是
 * `2:<部位>`（StrenExpendLvData 的 weiDu 列去重后只有 2）⇒ 客户端读到的永远是 0 级、显示 (0/16)。
 *
 * 官服证据：`captures/official/20261124-s1` line 143（msgId=72, 16516B）实测
 * `zbStrengLvs` 与 `typeLvs` **都只有 1 组 weidu=2、16 条**；6 个官方 run 全一致。
 * 表口径：`StrenExpendLvData`/`StrenLvData`/`StrenPlaceData`/`StrenTaoZhuangData` 与 4 张 Hero 表
 * 的 weiDu 列去重值 = ["2"]，**表里根本没有 weidu=1..7 这些维度**。 */
export const CS_STREN_WEIDU = 2;
export const CS_STREN_PARTS = 16;
/** RoleQiangHuaView: advStrength=2（装备强化走 StrenExpendLvData）/ heroStrength=3（走 HeroStrenExpendLvData） */
export const CS_STRENGTH_ADV = 2;
export const CS_STRENGTH_HERO = 3;

/** 存档里的强化等级：key 'weidu:part' -> lv（store.ts:70）。 */
export interface CsStrengthInput {
  playerId: string;
  strengLvs?: Record<string, number>;
  /** 已穿装备的 ItemInfo 行（currIndexX=已穿页、currIndexY=槽位、itemsN=已穿件数）。 */
  equips?: Record<string, unknown>[];
  /** 已穿页（2 冒险 / 3 挑战）→ StrengthInfo.usingEquipIndex。 */
  usingEquipIndex?: number;
  /** ViewPlayer 快照（官服每个 entry 恒下发，见下）。 */
  playerInfo?: Record<string, unknown>;
}

function strenLevel(p: CsStrengthInput, part: number): number {
  const v = p.strengLvs?.[String(CS_STREN_WEIDU) + ':' + part];
  return v === undefined ? 0 : Math.max(0, intOf(v));
}

/** 16 条 Int2Msg（it1=部位、it2=等级）。 */
function strenLvs(p: CsStrengthInput | null): Record<string, unknown>[] {
  return Array.from({ length: CS_STREN_PARTS }, (_, i) => ({
    it1: i,
    it2: p ? strenLevel(p, i) : 0,
  }));
}

/** 1 组 LvMsg（weidu=2 + 16 条），官服 zbStrengLvs / typeLvs 同形。 */
function strenGroups(p: CsStrengthInput | null): Record<string, unknown>[] {
  return [{ weidu: CS_STREN_WEIDU, lvs: strenLvs(p) }];
}

/** 72 StrengthVerList 强化等级总表（形状对齐官服 20261124-s1 line 143）。
 *
 * 客户端 `ChenyiManager.initStrengData` 按 `verNum → type → playerId` 三层建图，
 * 之后 `RoleQiangHuaView` / `PlayerData` 的读取路径**全都不判空**：
 *   · `findSuitNum` / `findSuitNumRed` → `zbStrengLvs[0].lvs`
 *   · `isCheckTabOpen` → `typeLvs[0].lvs.every(...)`
 *   · `setEquipStrengthLv`（C2S_53 回包回调）→ `zbStrengLvs[0].lvs` 且 selfId+type==2 时写 `typeLvs[0].lvs`
 *   · `updateEquipCell` → `curStrengthInfo.ItemsResp.items`
 *   · `selectJobCallBack` → `curStrengthInfo.playerInfo.playerMsg.chenghaoId`
 * 任一缺失就是 TypeError，回调中断（花费区/属性区停在占位 `00/000`、部位格不刷新）。
 *
 * 官服帧形（6 个 run 逐字段核对）：
 *   · 每 (verNum, type) 单独成组，内层 list 恒 1 条 ⇒ 4 组：v0t2 / v1t2 / v0t3 / v1t3；
 *   · `zbStrengLvs` **只有 (verNum=0, type=2) 带真实等级**，其余三组全 0；
 *   · `typeLvs` **恒 1 组 weidu=2 / 16 条**，四组 entry 内容相同；
 *   · `ItemsResp.items` **两 type、两 verNum 都填已穿装备**（itemsN=8 = 已穿件数）；
 *   · `suitLv` 恒 0；`usingEquipIndex` = 已穿页；`playerInfo` 恒存在（isLook=1）。
 * suitLv 交 0：套装件数由客户端 `findSuitNum` 自己按 lvs 数（StrenTaoZhuangData 阈值），服务端不猜它的口径。 */
export function csStrengthVerList(p: CsStrengthInput, opts?: { verNums?: number[]; hero?: boolean }): { list: Record<string, unknown>[] } {
  const playerId = strOf(p && p.playerId).trim();
  if (!playerId) fail('72 playerId 为空');
  const verNums = opts && opts.verNums ? opts.verNums : [0, 1];
  const hero = !(opts && opts.hero === false);
  // 官服 ItemsResp.items 按槽位升序（官方样本 0,5,6,7,8,9,10,11）；客户端按 currIndexY 找件，
  // 顺序不影响功能，但排序后与官服帧逐字段可比。
  const items = (Array.isArray(p.equips) ? p.equips : [])
    .slice()
    .sort((a, b) => intOf(a.currIndexY) - intOf(b.currIndexY));
  const usingEquipIndex = i32(p.usingEquipIndex ?? 0);
  const playerInfo = p.playerInfo;
  const entry = (verNum: number, type: number): Record<string, unknown> => {
    // 官服口径：只有 (verNum=0, type=2) 带真实强化等级，其余三组 zbStrengLvs 全 0。
    const real = verNum === 0 && type === CS_STRENGTH_ADV;
    return {
      type,
      playerId,
      zbStrengLvs: real ? strenGroups(p) : strenGroups(null),
      suitLv: 0,
      ItemsResp: { items },
      usingEquipIndex,
      ...(playerInfo ? { playerInfo } : {}),
      typeLvs: strenGroups(p),
    };
  };
  // 分组顺序照官服逐帧核对：**每个 (verNum, type) 单独成组、内层 list 恒 1 条**，
  // 且 type 在外、verNum 在内（官方 6 个 run 的签名都是 `v0[t2] v1[t2] v0[t3] v1[t3]`）。
  // 客户端 initStrengData 是「按 verNum 建外层图、按 type 建内层图」，两种排法功能等价，
  // 但形状要与官服一致，方便回放门禁按签名比对。
  const types = hero ? [CS_STRENGTH_ADV, CS_STRENGTH_HERO] : [CS_STRENGTH_ADV];
  const list: Record<string, unknown>[] = [];
  for (const type of types) {
    for (const verNum of verNums) list.push({ verNum: i32(verNum), list: [entry(verNum, type)] });
  }
  return { list };
}

/* ---------------- 85 CardSjResp ---------------- */

/** 第 189 轮 Batch-A2：85 CardSjResp 藏品收集进度一行。
 * 客户端 CangManager 收到后 if(!id)return; getData(CangPinShouJiData, id).type —— 不判空，
 * 所以 id 必须是 CangPinShouJiData 里的真 id；num 是进度，客户端按 num/count 画进度条，
 * 超了会画出 >1 的进度，故夹在 0..count；status 0 未达成 / 1 可领取 / 2 已领取（按钮态）。
 * verNum 默认跟配置表行一致（该条目属于哪一版藏品线），调用方可覆盖。 */
export function csCardSj(id: unknown, num: unknown, status: unknown, verNum?: unknown): { id: string; num: number; status: number; verNum: number } {
  const key = strOf(id).trim();
  if (!key) fail('85 藏品收集 id 为空');
  const def = shouJiById(key);
  if (!def) fail('85 藏品收集 id 不在 CangPinShouJiData：' + key + '（客户端裸读 .type 会崩）');
  const n = Math.max(0, Math.min(intOf(num), def.count > 0 ? def.count : intOf(num)));
  const st = intOf(status);
  if (st !== 0 && st !== 1 && st !== 2) fail('85 status 只能是 0/1/2，收到 ' + st);
  const ver = verNum === undefined || verNum === null ? def.verNum : intOf(verNum);
  return { id: key, num: n, status: st, verNum: i32(ver) };
}

/* ---------------- 90 IntStrList ---------------- */

/** 第 189 轮 Batch-A2：90 IntStrList 藏品持有数量（cardItemInfo 的增量推送）。
 * 客户端 netFun[S2C_90] 直接 cardItemInfo.set(strValue, intValue)，ItemManager 再用
 * cardItemInfo.get(卡 id) 取数量，所以 strValue 必须是 CangPinData.id；重复 id 后者覆盖前者。
 * 空列表是安全的（客户端只 forEach），语义 = 本月没有数量变化。str 字段客户端不读，恒空串。 */
export function csCardItemList(entries: { id: unknown; count: unknown }[]): { list: { strValue: string; intValue: number }[]; str: string } {
  const order: string[] = [];
  const vals = new Map<string, number>();
  for (const e of entries ?? []) {
    const key = strOf(e && e.id).trim();
    if (!key) fail('90 藏品卡 id 为空');
    if (!cardIndex().ids.has(key)) fail('90 藏品卡 id 不在 CangPinData：' + key);
    const n = Math.max(0, intOf(e.count));
    if (!vals.has(key)) order.push(key);
    vals.set(key, n);
  }
  return { list: order.map((k) => ({ strValue: k, intValue: ints(vals.get(k)) })), str: '' };
}

function ints(v: number | undefined): number {
  return v === undefined ? 0 : intOf(v);
}

/* ---------------- 86 AttrStatisticsResp ---------------- */

/** 第 189 轮 Batch-A2：86 AttrStatisticsResp 藏品属性汇总。
 * 客户端 CangPinListView.onRefreshAtt 把 attrs 分「基础 6 项」与「进阶 13 项」两栏，
 * 每项显示 '+' + Number(attrNum)，percent 类词条由客户端自己的 getMagicAttrTxt 按表加 %；
 * 所以 attrNum 给纯数字字符串（不要带 % 或 +），attrName 必须是 CangPinData 里配置过的词条名，
 * 否则客户端会打 'wupinShuxing表里没有配置'+name 并显示空行。
 * 同名条目在这里求和合并；空输入返回空 attrs（客户端 if(e.attrs && e.attrs.length>0) 有判空，
 * 与 attrstat.ts 的 178 号不同，178 客户端裸读所以必须凑够 1 行，这里不必）。 */
export function csAttrStatistics(entries: { name: unknown; value: unknown }[], verNum?: unknown): { attrs: { attrName: string; attrNum: string }[]; verNum: number } {
  const names = cardIndex().attrs;
  const order: string[] = [];
  const sums = new Map<string, number>();
  for (const e of entries ?? []) {
    const name = strOf(e && e.name).trim();
    if (!name) fail('86 属性名为空');
    if (!names.has(name)) fail('86 属性名不在 CangPinData 词条里：' + name);
    const v = Number(e.value);
    if (!Number.isFinite(v)) fail('86 属性值不是数：' + strOf(e.value) + '（' + name + '）');
    if (!sums.has(name)) order.push(name);
    sums.set(name, (sums.get(name) ?? 0) + v);
  }
  return {
    attrs: order.map((n) => ({ attrName: n, attrNum: numStr(sums.get(n)) })),
    verNum: i32(verNum),
  };
}

/** 第 189 轮 Batch-A2：86 的求和口径 —— 按玩家持有的藏品卡（CangPinData.id + 当前 lv）累加
 * CangPinLvData 该级的 mainMagic/mainMagicVal。
 * 边界如实说明：CangPinXingData 的星级倍率与 CangPinTaoZhuangData 的套装加成都是配置里的
 * 抽样数值，没有可静态证明的公式，这里不臆造，只叠等级成长（与 attrstat.ts 对 178 的处理一致）。 */
export function csCardAttrEntries(cards: { id: unknown; lv?: unknown }[]): { name: string; value: number }[] {
  const out: { name: string; value: number }[] = [];
  for (const c of cards ?? []) {
    const key = strOf(c && c.id).trim();
    if (!key) fail('86 藏品卡 id 为空');
    if (!cardIndex().ids.has(key)) fail('86 藏品卡 id 不在 CangPinData：' + key);
    for (const a of cardLvAttrs(key, intOf(c.lv))) out.push({ name: a.name, value: a.value });
  }
  return out;
}

/* ---------------- 113-122 技能族 ---------------- */

function dedup(ids: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}

/** 第 189 轮 Batch-A2：113 IdsMsg 可释放条件技能池。
 * 客户端 onReleaseCondSkill 把 strs 逐条 push 进 releasableSkillIds（indexOf 去重），
 * releaseConditionSkill 再按 toString() 查；所以给技能 id 字符串即可，重复无害，这里顺手去重。 */
export function csReleaseCondSkill(ids: unknown[]): { strs: string[] } {
  return { strs: dedup((ids ?? []).map((x) => skillIdStr(x, true))) };
}

/** 第 189 轮 Batch-A2：114 Int2Str2Msg 单次属性变化技能。
 * 客户端 onSingAttrChanged：strValue 是技能 id，strValue2='1' 表示移除，其它非空串表示设置，
 * intValue=次数，intValue2=剩余时长(ms)；strValue2 为空串会被当「不处理」，所以设置态给 '0'。
 * 注意 114 的 intValue/intValue2 都是 int32：剩余时长超 24.8 天请自己确认（本函数夹在 int32 内）。 */
export function csSingAttrChanged(skillId: unknown, count: unknown, leftTime: unknown, remove?: boolean): { strValue: string; strValue2: string; intValue: number; intValue2: number } {
  const id = skillIdStr(skillId, true);
  if (remove) return { strValue: id, strValue2: '1', intValue: 0, intValue2: 0 };
  return { strValue: id, strValue2: '0', intValue: i32(count), intValue2: i32(leftTime) };
}

/** 第 189 轮 Batch-A2：115 IdsMsg 待重置 CD 的技能。
 * 客户端 CDManager.resetCd 逐条 Number(e[t]) 后 push+发事件，所以只收数字型技能 id。 */
export function csResetCds(ids: unknown[]): { strs: string[] } {
  return { strs: dedup((ids ?? []).map((x) => skillIdStr(x, false))) };
}

/** 第 189 轮 Batch-A2：116 IntStrMsg 消耗变化技能。
 * 客户端 onExpendChanged：intValue 为 0（缺省/假值）时把 strValue 加进 expend 列表，
 * 非 0 时把它从列表里删掉 —— 语义是「消耗基准变了」标记，不是数值本身。 */
export function csExpendChanged(skillId: unknown, removed?: boolean): { strValue: string; intValue: number } {
  return { strValue: skillIdStr(skillId, true), intValue: removed ? 1 : 0 };
}

/** 第 189 轮 Batch-A2：117 Int2StrMsg CD 变化技能。
 * 客户端 onCDChanged：intValue2 === 0 -> cdChangedSkill2（一次性，取完即删）/ === 1 -> cdChangedSkill（常驻）；
 * strValue 会被 Number() 成技能 id 当 Map key，故只能给数字 id；intValue 是 cd 值。
 * 陷阱：若 intValue2 缺席（undefined），0==undefined 与 1==undefined 都不成立，客户端两条分支都不走，
 * 所以两个字段都必须显式写入（本题构造的对象恒带 intValue2）。 */
export function csCDChanged(skillId: unknown, cd: unknown, persist?: boolean): { strValue: string; intValue: number; intValue2: number } {
  return { strValue: skillIdStr(skillId, false), intValue: i32(cd), intValue2: persist ? 1 : 0 };
}

/** 第 189 轮 Batch-A2：118 PathReq 龙技能路径特效。
 * 客户端 SkillControl.onDragonSkillPath：getSkillConfig(realId) 与 getThing(id) 任一取不到就直接 return；
 * points 按 for(e=0; e<points.length; e+=2) 两两成对，奇尾会切出长度 1 的数组再读 a[1].px 抛错，
 * 所以这里强制偶数长度且 >= 2；每点 px/py 是像素（客户端对 py 取负）、x/y 是格子坐标；
 * pathTime 是特效时长(ms)，type=0 走直线 RECTANGE，其它值按技能 effectType 分支。
 * mapId 客户端这条路径不读，仍照协议填，便于抓包对账。 */
export interface CsDragonPathInput {
  id: unknown;
  realId: unknown;
  pathTime?: unknown;
  mapId?: unknown;
  type?: unknown;
  points: { x?: number; y?: number; px?: number; py?: number }[];
}
export function csDragonSkillPath(input: CsDragonPathInput): { id: string; realId: string; pathTime: number; mapId: string; type: number; points: { x: number; y: number; px: number; py: number }[] } {
  const thingId = strOf(input && input.id).trim();
  if (!thingId) fail('118 施法者 thing id 为空');
  const realId = strOf(input.realId).trim();
  if (!realId) fail('118 realId 为空');
  if (!skillIndex().realIds.has(realId)) fail('118 realId 不在 SkillData：' + realId + '（客户端 getSkillConfig 取不到会直接 return）');
  const points = (input.points ?? []).map((p) => ({ x: u32(p.x), y: u32(p.y), px: i32(p.px), py: i32(p.py) }));
  if (points.length < 2 || points.length % 2 !== 0) fail('118 points 必须是 >=2 的偶数个（两两成段），收到 ' + points.length);
  return { id: thingId, realId, pathTime: u32(input.pathTime), mapId: strOf(input.mapId), type: u32(input.type), points };
}

/** 第 189 轮 Batch-A2：119 IntStrMsg 无视条件判定技能。
 * 客户端 noNeedCheckCon(skill) 判 IgnoreConSkill.get(skill) > 0，每消耗一次 refreshConSkill 减 1，
 * 所以 intValue 是「还能免判几次」，必须 >= 1 才有意义（给 0 等于没下发）。 */
export function csIgnoreCondition(skillId: unknown, times: unknown): { strValue: string; intValue: number } {
  const n = intOf(times);
  if (n < 1) fail('119 次数必须 >= 1（0 次等于没下发），收到 ' + n);
  return { strValue: skillIdStr(skillId, true), intValue: i32(n) };
}

/** 第 189 轮 Batch-A2：120 IntStrMsg 当前 CD 推送。
 * 客户端 onCurCdChanged 直接发 SKILL_CDCHNAGE(Number(strValue), intValue) 给 UI，
 * 不改内部表；strValue 用 Number() 当 key，只给数字技能 id。 */
export function csCurCdChanged(skillId: unknown, cd: unknown): { strValue: string; intValue: number } {
  return { strValue: skillIdStr(skillId, false), intValue: i32(cd) };
}

/** 第 189 轮 Batch-A2：122 IntStrMsg 无视血量判定技能。
 * 客户端 noNeedCheckHp(skill) 判 IgnoreHpSkill.get(skill) > 0，用一次减 1，语义同 119。 */
export function csIgnoreHP(skillId: unknown, times: unknown): { strValue: string; intValue: number } {
  const n = intOf(times);
  if (n < 1) fail('122 次数必须 >= 1（0 次等于没下发），收到 ' + n);
  return { strValue: skillIdStr(skillId, true), intValue: i32(n) };
}
