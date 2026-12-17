import { addDiamondSpent } from '../../core/spend.ts';
/**
 * 第 96 轮：符文（FuWen）八号——抽奖 / 列表 / 激活 / 升级 / 升阶 / 突破 / 启停
 *
 *   981  -                          -> FuWenChouJiangInfo  抽奖总览（免费/广告次数 + 每个奖池的计数）
 *   982  Int2StrMsg                 -> FuWenChouJiangRes   抽奖 {strValue:奖池id, intValue:十连?, intValue2:0免费/1道具/2广告/3绑金}
 *   983  IdMsg{str:skillId}         -> FuWenInfoList       某个技能下的全部符文状态
 *   984  IdMsg{str:fuwenId}         -> FuWenInfo           激活（吃掉背包里 1 个该符文本体）
 *   985  IntStrMsg{intValue:0/1}    -> FuWenInfo           升级（0 单件 strValue=fuwenId；1 一键 strValue=skillId）
 *   986  IdMsg{str:fuwenId}         -> FuWenInfo           升阶（jieji+1）
 *   987  IntStrMsg{intValue:0/1}    -> FuWenInfo           启用/卸下（0 启用、1 卸下）
 *   988  IdMsg{str:fuwenId}         -> FuWenInfo           突破（吃同 type 更高品质的符文本体，quality+1）
 *
 * 载荷不变量（client-hot 的消费者都不判空）：
 *  1. FuWenInfo.status 的枚举由客户端点击分派反推：0/1 = 未激活（1 = 材料够可激活，走 FuwenActivateDlg）、
 *     2/3 = 已激活（2 未启用 / 3 启用，走 FuwenItemInfoDlg）、4 = 可突破、5 = 可升阶（4/5 走 FuwenItemUpDlg）。
 *     SkillManager.checkFuWenUpgradeRed 用 1/4/5 与 canUpgrade===1 亮红点，所以这四项必须算准。
 *  2. 984/985/986/987/988 的回包都是**该符文最新的完整 FuWenInfo**：SkillManager.updateSkillFuWenInfo 只覆盖
 *     status/canUpgrade/qiYong 三个字段，找不到同 id 时按 FuWenData.type 换槽位，字段缺失会留下脏状态。
 *  3. 983 回 {list: []} 而不是 null：SkillInfoDlgUI.onGetFuWenInfo 里 e.list.length==0 会隐藏整块符文面板，
 *     e 为 null/undefined 会直接抛。
 *  4. FuWenInfo 的整型字段必须是 number：proto 里 status/lv/jieji/canUpgrade/qiYong 都是 int32，
 *     传字符串会 verify 失败（第 89 轮 IntStrs.id 的教训），整帧被 PROTO_DROP 丢掉。
 *  5. 982 的 itemList 只有长度决定单抽/十连动画（==10 播十连），且每项 fuwenId 是**符文 id**（IFW...）。
 *
 * 与客户端一致的规则：
 *  - 激活后等级从 **1** 起（不是 0）：FuwenItemInfoDlg 用 FuWenUpgradeData[info.lv] 查升级消耗，lv=0 查不到行。
 *  - 符文的"本体"就是背包物品：激活吃 1 个 tempId == fuwenId 的道具（FuwenActivateDlg.itemConsume.init(t.id,1)），
 *    突破吃 1 个同 type、quality+1 的符文本体（FuwenItemUpDlg 的 itemCell2.init({tempId: 高一级那个 id})）。
 *  - 升级材料 = FuWenData.costItem[0] × FuWenUpgradeData[当前 lv].costCount[0]；满级 = FuWenUpgradeData 最后一行的 lv（100）。
 *  - 升阶材料 = FuWenData.costItem[0] × FuWenRankUpData[id+jieji].costCount[0]，且 id+(jieji+1) 行必须存在、fuWenRank>0。
 *  - 抽奖两级加权：先按 FuWenChouQuData.assembly（FuWenAwardData.jiangChiType 列表）配 proportion 权重选池，
 *    再按该 jiangChiType 下 FuWenAwardData.weight 选具体符文。
 *  - 免费次数（freeCount）/广告次数（adCount）每日重置；道具抽奖吃符文券 I0020009
 *    （Batch27E BG-010：客户端 ItemConst FuWenJuan=I0020009 + FuwenCallDlg 卷显示/消耗，
 *    FuWenChouQuData.rewardCost 各行同记 I0020009；FuWenConstData.exchangeItem=I0120014 是兑换石非抽奖卷），
 *    单抽 singleCall、十连 tenCalls；绑金抽奖单抽 singleGoldCall、十连 tenGoldCalls。
 *
 * 故意偏差（单机双开人数/材料有限，官方是满级后才引导升阶与突破）：
 *  - 986 升阶与 988 突破**不设满级门禁**，只看材料与品质链是否成立，否则本地要先把一个符文练到 100 级才能验证。
 *  - 抽奖不做职业过滤（pool.vocation 只回显在 PrizeInfo.jcVocationType 上），本地所有职业都能抽所有池。
 *  - bindGoldCount 是「今日剩余绑钻召唤次数」（batch61）：上限 FuWenConstData.goldCount(20)，按日重置；
 *    客户端 FuwenCallDlg 直接渲染 bindGoldCount/goldCount 并以其 >0 判定绑钻召唤入口可用，
 *    旧实现误把 p.gold 余额下发 ⇒ 显示「今日剩余召唤 48015/20次」。bindDrillCount 恒 0。
 *
 * 诚实边界：
 *  - 符文加成不进战力/属性面板：skillEffect 的累加只在客户端算（SkillManager.getFuwenAttrChangeValue），
 *    服务端只维护符文状态，不参与战斗数值。
 *  - 989（登录时的 SkillFuWenInfoList 批量下发）没有接，983 按技能逐个查；客户端进技能界面本来就会发 983。
 *  - FuWenDuihuanData（兑换）/ FuWenChooseData（职业池选择 991）不是本轮的号，991 是既有号，别动。
 */
import { readFileSync } from 'node:fs';
import type { PlayerRecord } from '../../core/store.ts';

const SEP = '\u0060';
type Row = Record<string, string>;
const cache = new Map<string, Row[]>();

/** 读 server/data/config/<name>.txt：第一行表头、第二行类型、其余按反引号切列。 */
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

/** 玩家背包查询（由 index.ts 注入，避免和那边的 countItem 重复实现） */
export type FwCount = (tempId: string) => number;

/** 一条成本（道具 id + 数量） */
export interface FwCost {
  id: string;
  n: number;
}

/** FuWenInfo 的 JS 形态（整型字段必须是 number，见文件头不变量 4） */
export interface FwInfoBody {
  id: string;
  status: number;
  lv: number;
  jieji: number;
  canUpgrade: number;
  qiYong: number;
  skillId: string;
}

export interface FwRuneSave {
  lv?: number;
  jieji?: number;
  qi?: number;
}

export interface FwSave {
  runes?: Record<string, FwRuneSave>;
  day?: string;
  free?: number;
  ad?: number;
  total?: number;
  today?: number;
  /** batch61：今日已用绑钻召唤次数（剩余 = goldCount - goldUsed） */
  goldUsed?: number;
}

// ---- 配置表访问 ----
const fwRows = () => readTable('FuWenData');
const fwUpRows = () => readTable('FuWenUpgradeData');
const fwRankRows = () => readTable('FuWenRankUpData');
const fwAwardRows = () => readTable('FuWenAwardData');
const fwPoolRows = () => readTable('FuWenChouQuData');
const fwFuliRows = () => readTable('FuWenFuliData');

/** 按 id 取 FuWenData 行 */
export function fwRow(id: string): Row | undefined {
  return fwRows().find((r) => r.id === id);
}

/** 按等级取 FuWenUpgradeData 行 */
export function fwUpRow(lv: number): Row | undefined {
  return fwUpRows().find((r) => Number(r.lv) === lv);
}

/** 满级（FuWenUpgradeData 最后一行的 lv，100） */
export function fwMaxLv(): number {
  const rows = fwUpRows();
  return Number(rows[rows.length - 1]?.lv ?? 1) || 1;
}

/** FuWenRankUpData 的键是 id + jieji 字符串拼接（如 IFW010101014 + 0） */
export function fwRankRow(index: string): Row | undefined {
  return fwRankRows().find((r) => r.index === index);
}

/** 一个技能（FuWenData.skill 列，如 10008）下的全部符文行：仅按 skill 列取行（BG-017 收口），
 *  按 (type, quality) 排序成两组连续块（每技能 2 组 type × 4 品质）。客户端 983/985 一键均只传数字 skillId，
 *  旧 type== 兼容分支永不触发；排序变化不影响 985 一键升级（逐行独立升级）。 */
export function fwRowsOfSkill(skillId: string): Row[] {
  return fwRows()
    .filter((r) => (r.skill ?? '') === skillId)
    .sort((a, b) => ((a.type ?? '') < (b.type ?? '') ? -1 : (a.type ?? '') > (b.type ?? '') ? 1 : 0) || (Number(a.quality ?? 0) - Number(b.quality ?? 0)) || (a.id < b.id ? -1 : 1));
}

/** FuWenConstData 取值（key/value 两列表） */
export function fwConst(key: string, def = ''): string {
  const row = readTable('FuWenConstData').find((r) => r.key === key);
  return row?.value ?? def;
}

export function fwConstInt(key: string, def: number): number {
  const n = Number(fwConst(key, String(def)));
  return Number.isFinite(n) ? n : def;
}

/** 'I0120014,5;I0120015,2' -> [{id,n}] */
function pairs(s: string): FwCost[] {
  return (s ?? '')
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
    .map((p) => {
      const a = p.split(',');
      return { id: (a[0] ?? '').trim(), n: Number(a[1] ?? 0) || 0 };
    })
    .filter((c) => c.id.length > 0 && c.n > 0);
}

/** FuWenData.costItem 是 'Array,'（逗号分隔的 id 列表），升级/升阶只用第一个 */
function fwCostItem(row: Row): string {
  return (row.costItem ?? '').split(',')[0]?.trim() ?? '';
}

function todayKey(): string {
  const d = new Date();
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// ---- 玩家存档 ----
/** 取（必要时初始化 / 每日重置）符文存档 */
export function fwStateOf(p: PlayerRecord): FwSave {
  if (!p.fuwen) p.fuwen = {};
  const s = p.fuwen;
  if (!s.runes) s.runes = {};
  const day = todayKey();
  if (s.day !== day) {
    s.day = day;
    s.free = fwConstInt('freeCount', 1);
    s.ad = fwConstInt('adCount', 2);
    s.today = 0;
    s.goldUsed = 0;
  }
  if (typeof s.free !== 'number') s.free = fwConstInt('freeCount', 1);
  if (typeof s.ad !== 'number') s.ad = fwConstInt('adCount', 2);
  if (typeof s.total !== 'number') s.total = 0;
  if (typeof s.today !== 'number') s.today = 0;
  if (typeof s.goldUsed !== 'number') s.goldUsed = 0;
  return s;
}

/** 清空符文学档（测试用） */
export function fwReset(p: PlayerRecord): void {
  delete p.fuwen;
}

/** 突破目标：同 type、quality+1、背包里至少有 1 件的符文中 id 最小的那个 */
export function fwBreakTarget(row: Row, cnt: FwCount): Row | null {
  const quality = Number(row.quality ?? 1);
  const tp = (row.tpQuality ?? '').split(';').map((x) => Number(x)).filter((n) => Number.isFinite(n));
  if (!tp.includes(quality + 1)) return null;
  const list = fwRows()
    .filter((r) => (r.type ?? '') === (row.type ?? '') && Number(r.quality ?? 0) === quality + 1 && cnt(r.id) > 0)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return list[0] ?? null;
}

/** 状态推导（见文件头不变量 1） */
export function fwStatusOf(p: PlayerRecord, row: Row, cnt: FwCount): { status: number; canUpgrade: number } {
  const s = fwStateOf(p);
  const own = s.runes?.[row.id];
  const maxLv = fwMaxLv();
  if (!own) {
    const shard = pairs(row.shard ?? '');
    const enough = shard.length > 0 && shard.every((c) => cnt(c.id) >= c.n);
    return { status: enough ? 1 : 0, canUpgrade: 0 };
  }
  const lv = own.lv ?? 0;
  const jieji = own.jieji ?? 0;
  const mat = fwCostItem(row);
  const up = fwUpRow(lv);
  const upNeed = Number(up?.costCount ?? 0) || 0;
  const canUpgrade = lv < maxLv && mat.length > 0 && upNeed > 0 && cnt(mat) >= upNeed ? 1 : 0;
  const quality = Number(row.quality ?? 1);
  if (quality < 4 && fwBreakTarget(row, cnt)) return { status: 4, canUpgrade };
  const cur = fwRankRow(row.id + String(jieji));
  const next = fwRankRow(row.id + String(jieji + 1));
  if (next && Number(next.fuWenRank ?? 0) > 0 && cur && mat.length > 0 && cnt(mat) >= (Number(cur.costCount ?? 0) || 0)) {
    return { status: 5, canUpgrade };
  }
  return { status: own.qi ? 3 : 2, canUpgrade };
}

/** 单个符文的 FuWenInfo */
export function fwInfoOf(p: PlayerRecord, row: Row, cnt: FwCount): FwInfoBody {
  const st = fwStatusOf(p, row, cnt);
  const own = fwStateOf(p).runes?.[row.id];
  return {
    id: row.id,
    status: st.status,
    lv: own?.lv ?? 0,
    jieji: own?.jieji ?? 0,
    canUpgrade: st.canUpgrade,
    qiYong: own?.qi ? 1 : 0,
    skillId: row.skill ?? '',
  };
}

// ---- 981 / 983 ----
/** Batch29D BG-016：四计数语义（客户端 client-hot/FuwenCallDlg.ts onUpdateView 反推）。
 *  - zhaoHuanCount = 距下一次史诗/传说保底剩余 = 100 - (total % 100)，偏 0 时为 100
 *    （客户端 totalCountValue：t=0→0 显示 hint1、t=100..199→1 显示 hint2）。
 *  - csCount = 距下一次传说保底剩余 = 200 - (total % 200)，偏 0 时为 200。
 *  - zhjCount = 当前券余额 cnt(I0020009)（客户端红点判 zhjCount>=singleCall(1)）。
 *  - totalCount = 累计抽数（保留，客户端只做奇偶分段）；todayCount = 今日已抽（保留）。
 *  保底抽取本身（到点必出史诗+/传说）本批不做：rollOne 仍纯权重，safetyTip/safetyTip2
 *  仅在此作周期常量消费，待官服抓包取证后另批立项。 */
/** batch61：今日剩余绑钻召唤次数（上限 FuWenConstData.goldCount）。 */
export function fwGoldLeft(s: FwSave): number {
  const cap = Math.max(0, fwConstInt('goldCount', 20));
  return Math.max(0, cap - Math.max(0, Number(s.goldUsed ?? 0) || 0));
}

export function fwCountsOf(sTotal: number, sToday: number, cnt: FwCount) {
  const total = Number(sTotal ?? 0) || 0;
  const today = Number(sToday ?? 0) || 0;
  const tip = fwConstInt('safetyTip', 100) || 100;
  const tip2 = fwConstInt('safetyTip2', 200) || 200;
  const zhaoHuan = tip - (total % tip);
  const cs = tip2 - (total % tip2);
  return {
    zhjCount: cnt('I0020009'),
    zhaoHuanCount: zhaoHuan === 0 ? tip : zhaoHuan,
    csCount: cs === 0 ? tip2 : cs,
    totalCount: total,
    todayCount: today,
  };
}

/** 981 FuWenChouJiangInfo */
export function fwInfoPayload(p: PlayerRecord, cnt: FwCount) {
  const s = fwStateOf(p);
  // open 列只有 '1' 是开放池：FuWenChouQuData 第 4 行（chouType/open 都为空）是福利池，不进 prizeList
  const pools = fwPoolRows().filter((r) => r.open === '1');
  const counts = fwCountsOf(s.total ?? 0, s.today ?? 0, cnt);
  const prizeList = pools.map((r) => {
    const voc = (r.vocation ?? '0').split(';')[0];
    return {
      startTime: 0,
      endTime: 0,
      prizeId: r.id ?? '',
      ...counts,
      jcVocationType: Number(voc) || 0,
    };
  });
  const leiJiAwards = {
    list: fwFuliRows().map((r) => ({ intValue: Number(r.finishConditionPars ?? 0) || 0, strValue: r.awards ?? '' })),
    str: '',
  };
  return {
    freeCount: s.free ?? 0,
    adCount: s.ad ?? 0,
    prizeList,
    bindGoldCount: fwGoldLeft(s),
    leiJiAwards,
    bindDrillCount: 0,
  };
}

/** 983 FuWenInfoList（str 是 FuWenData.skill 数字技能 id；BG-017 起仅按 skill 列取行） */
export function fwListPayload(p: PlayerRecord, skillId: string, cnt: FwCount) {
  return { list: fwRowsOfSkill(skillId).map((r) => fwInfoOf(p, r, cnt)) };
}

// ---- 982 抽奖 ----
function nextRand(seed: number): { r: number; seed: number } {
  const s = (seed * 1103515245 + 12345) % 2147483647;
  return { r: s / 2147483647, seed: s };
}

/** 两级加权：assembly/proportion 选池，再按 weight 选符文 */
function rollOne(pool: Row, seed: number): { row: Row | null; seed: number } {
  const asm = (pool.assembly ?? '').split(';').map((x) => x.trim()).filter((x) => x.length > 0);
  const props = (pool.proportion ?? '').split(';');
  if (!asm.length) return { row: null, seed };
  const weights = asm.map((_, i) => Number(props[i] ?? 100) || 100);
  const tot = weights.reduce((a, b) => a + b, 0) || asm.length;
  const x = nextRand(seed);
  seed = x.seed;
  const target = x.r * tot;
  let acc = 0;
  let pick = asm[asm.length - 1];
  for (let i = 0; i < asm.length; i++) {
    acc += weights[i];
    if (target < acc) {
      pick = asm[i];
      break;
    }
  }
  const list = fwAwardRows().filter((a) => a.jiangChiType === pick);
  if (!list.length) return { row: null, seed };
  const w2 = list.map((a) => Number(a.weight ?? 0) || 1);
  const tot2 = w2.reduce((a, b) => a + b, 0);
  const y = nextRand(seed);
  seed = y.seed;
  const t2 = y.r * tot2;
  let acc2 = 0;
  let hit = list[list.length - 1];
  for (let i = 0; i < list.length; i++) {
    acc2 += w2[i];
    if (t2 < acc2) {
      hit = list[i];
      break;
    }
  }
  return { row: hit, seed };
}

export interface FwDrawResult {
  ok: boolean;
  body: {
    zhjCount: number;
    zhaoHuanCount: number;
    freeCount: number;
    adCount: number;
    prizeId: string;
    itemList: { fuwenId: string; fuwenCount: number; spId: string; spCount: number }[];
    bindGoldCount: number;
    csCount: number;
    totalCount: number;
    todayCount: number;
  };
  /** 需要落进背包的符文 id（调用方用 addItemToBag 发 S2C_10） */
  gained: string[];
  /** 消耗的抽奖卷（调用方扣道具并发 S2C_10） */
  scroll: FwCost | null;
  goldSpent: number;
}

/**
 * 982 抽奖。kind: 0 免费单抽 / 1 道具（免费次数优先）/ 2 广告 / 3 绑金。
 * 失败（次数或货币不足）时 body 仍是当前状态（结构合法），由调用方回 code=-1。
 */
export function fwDraw(p: PlayerRecord, prizeId: string, ten: boolean, kind: number, cnt: FwCount): FwDrawResult {
  const s = fwStateOf(p);
  const pools = fwPoolRows();
  const pool = pools.find((r) => r.id === prizeId) ?? pools[0] ?? { id: '1', assembly: '', proportion: '' };
  // Batch27E BG-010：抽奖券固定符文券 I0020009（FuWenChouQuData.rewardCost + 客户端 FuWenJuan），
  // 不再读 exchangeItem（那是符文兑换石 I0120014，ItemData desc「可用于符文兑换商店」）。
  const scrollId = 'I0020009';
  const scrollN = ten ? fwConstInt('tenCalls', 10) : fwConstInt('singleCall', 1);
  const goldN = ten ? fwConstInt('tenGoldCalls', 1600) : fwConstInt('singleGoldCall', 160);
  let scroll: FwCost | null = null;
  let goldSpent = 0;
  let ok = false;
  if (kind === 2) {
    if ((s.ad ?? 0) > 0) {
      s.ad = (s.ad ?? 0) - 1;
      ok = true;
    }
  } else if (kind === 3) {
    const timesGold = ten ? 10 : 1;
    if (fwGoldLeft(s) >= timesGold && (p.gold ?? 0) >= goldN) {
      p.gold = (p.gold ?? 0) - goldN;
      addDiamondSpent(p, goldN);
      s.goldUsed = Math.max(0, Number(s.goldUsed ?? 0) || 0) + timesGold;
      goldSpent = goldN;
      ok = true;
    }
  } else if (kind === 0) {
    if ((s.free ?? 0) > 0) {
      s.free = (s.free ?? 0) - 1;
      ok = true;
    }
  } else if ((s.free ?? 0) > 0 && !ten && kind !== 1) {
    // Batch27E BG-010：道具抽(kind=1) 必须扣券，不得先吃免费次数（客户端 button_call 发
    // intValue2=1 专走券、button_gold/button_video 分路，界面三路互斥）。
    s.free = (s.free ?? 0) - 1;
    ok = true;
  } else if (cnt(scrollId) >= scrollN){
    scroll = { id: scrollId, n: scrollN };
    ok = true;
  }
  const itemList: { fuwenId: string; fuwenCount: number; spId: string; spCount: number }[] = [];
  const gained: string[] = [];
  if (ok) {
    const times = ten ? 10 : 1;
    let seed = 7919 + (s.total ?? 0) * 131 + (s.today ?? 0) * 17 + (Date.now() % 100000);
    for (let i = 0; i < times; i++) {
      const rr = rollOne(pool, seed);
      seed = rr.seed;
      const fid = rr.row?.fuWenId ?? '';
      if (!fid) continue;
      itemList.push({ fuwenId: fid, fuwenCount: 1, spId: '', spCount: 0 });
      gained.push(fid);
    }
    s.total = (s.total ?? 0) + times;
    s.today = (s.today ?? 0) + times;
  }
  return {
    ok,
    body: {
      // Batch29D BG-016：与 981 同口径四计数（zhj=券余额需在 handler 扣券后复算，见 982 handler）。
      ...fwCountsOf(s.total ?? 0, s.today ?? 0, cnt),
      freeCount: s.free ?? 0,
      adCount: s.ad ?? 0,
      prizeId: pool.id ?? prizeId,
      itemList,
      bindGoldCount: fwGoldLeft(s),
    },
    gained,
    scroll,
    goldSpent,
  };
}

// ---- 984 / 985 / 986 / 987 / 988 ----
export interface FwActionResult {
  ok: boolean;
  info: FwInfoBody | null;
  /** 需要扣掉的道具（调用方 consumeItems + pushItemStock） */
  cost: FwCost | null;
  /** 一键升级可能扣多种材料 */
  costs?: FwCost[];
}

function fail(p: PlayerRecord, row: Row | undefined, cnt: FwCount): FwActionResult {
  return { ok: false, info: row ? fwInfoOf(p, row, cnt) : null, cost: null };
}

/** 984 激活：吃 1 个 tempId == fuwenId 的背包道具 */
export function fwActivate(p: PlayerRecord, id: string, cnt: FwCount): FwActionResult {
  const row = fwRow(id);
  if (!row) return fail(p, undefined, cnt);
  const s = fwStateOf(p);
  if (s.runes?.[id]) return fail(p, row, cnt);
  if (Number(row.playerLv ?? 0) > (p.lv ?? 0)) return fail(p, row, cnt);
  if (cnt(id) < 1) return fail(p, row, cnt);
  // 激活即 1 级：客户端 FuwenItemInfoDlg 用 getData(FuWenUpgradeData, info.lv) 查升级消耗，lv=0 查不到
  s.runes![id] = { lv: 1, jieji: 0, qi: 0 };
  return { ok: true, info: fwInfoOf(p, row, cnt), cost: { id, n: 1 } };
}

/**
 * 985 升级。all=false 时 strValue 是 fuwenId（升 1 级）；all=true 时 strValue 是 skillId（该技能下每个符文尽量升满）。
 */
export function fwUpgrade(p: PlayerRecord, strValue: string, all: boolean, cnt: FwCount): FwActionResult {
  const s = fwStateOf(p);
  const maxLv = fwMaxLv();
  const targets = all
    ? fwRowsOfSkill(strValue).filter((r) => s.runes?.[r.id])
    : [fwRow(strValue)].filter((r): r is Row => !!r);
  if (!targets.length) return fail(p, undefined, cnt);
  const spent = new Map<string, number>();
  const avail = new Map<string, number>();
  const left = (tempId: string): number => {
    if (!avail.has(tempId)) avail.set(tempId, cnt(tempId));
    return (avail.get(tempId) ?? 0) - (spent.get(tempId) ?? 0);
  };
  let upgraded = 0;
  let last: Row | null = null;
  for (const row of targets) {
    const own = s.runes?.[row.id];
    if (!own) continue;
    const mat = fwCostItem(row);
    if (!mat) continue;
    const rounds = all ? maxLv : 1;
    for (let i = 0; i < rounds; i++) {
      const lv = own.lv ?? 0;
      if (lv >= maxLv) break;
      const need = Number(fwUpRow(lv)?.costCount ?? 0) || 0;
      if (need <= 0 || left(mat) < need) break;
      spent.set(mat, (spent.get(mat) ?? 0) + need);
      own.lv = lv + 1;
      upgraded += 1;
      last = row;
    }
    if (!last) last = row;
  }
  if (!upgraded || !last) return fail(p, targets[0], cnt);
  const costs = [...spent.entries()].map(([id, n]) => ({ id, n }));
  return { ok: true, info: fwInfoOf(p, last, cnt), cost: costs[0] ?? null, costs };
}

/** 986 升阶：jieji+1，材料取当前 jieji 行的 costCount[0] */
export function fwRankUp(p: PlayerRecord, id: string, cnt: FwCount): FwActionResult {
  const row = fwRow(id);
  if (!row) return fail(p, undefined, cnt);
  const own = fwStateOf(p).runes?.[id];
  if (!own) return fail(p, row, cnt);
  const jieji = own.jieji ?? 0;
  const cur = fwRankRow(row.id + String(jieji));
  const next = fwRankRow(row.id + String(jieji + 1));
  const mat = fwCostItem(row);
  const need = Number(cur?.costCount ?? 0) || 0;
  if (!next || Number(next.fuWenRank ?? 0) <= 0 || !mat || need <= 0 || cnt(mat) < need) return fail(p, row, cnt);
  own.jieji = jieji + 1;
  return { ok: true, info: fwInfoOf(p, row, cnt), cost: { id: mat, n: need } };
}

/** 988 突破：吃 1 个同 type、quality+1 的符文本体，进度搬到新符文上，jieji 归零 */
export function fwBreak(p: PlayerRecord, id: string, cnt: FwCount): FwActionResult {
  const row = fwRow(id);
  if (!row) return fail(p, undefined, cnt);
  const s = fwStateOf(p);
  const own = s.runes?.[id];
  if (!own) return fail(p, row, cnt);
  if (Number(row.quality ?? 1) >= 4) return fail(p, row, cnt);
  const target = fwBreakTarget(row, cnt);
  if (!target) return fail(p, row, cnt);
  s.runes![target.id] = { lv: own.lv ?? 0, jieji: 0, qi: own.qi ?? 0 };
  delete s.runes![id];
  return { ok: true, info: fwInfoOf(p, target, cnt), cost: { id: target.id, n: 1 } };
}

/** 987 启用/卸下：off=true 卸下（intValue 1），false 启用（intValue 0，同技能其它符文自动卸下） */
export function fwEnable(p: PlayerRecord, id: string, off: boolean, cnt: FwCount): FwActionResult {
  const row = fwRow(id);
  if (!row) return fail(p, undefined, cnt);
  const s = fwStateOf(p);
  const own = s.runes?.[id];
  if (!own) return fail(p, row, cnt);
  if (off) {
    own.qi = 0;
  } else {
    for (const [k, v] of Object.entries(s.runes ?? {})) {
      const r2 = fwRow(k);
      if (r2 && (r2.skill ?? '') === (row.skill ?? '')) v.qi = 0;
    }
    own.qi = 1;
  }
  return { ok: true, info: fwInfoOf(p, row, cnt), cost: null };
}
