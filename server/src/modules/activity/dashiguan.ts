// 第 150 轮起：大使馆 DaShiGuan 481/482/483；第 20N 轮按官服 482 与客户端表真实化。
//
// ── 为什么改（20N 现场）──────────────────────────────────────────────────────────────────
// v01 玩家「白菜」09:28 连点 C2S_481 ×116（日志全部 ok=1），存档 dashiguan['0'] = {lv:116, domate:2047860}；
// 客户端「下一级: domate / need」仍可无限点。根因三处：
//   ① 旧 dgDomate 用玩家等级凭空造名望（lv*100），没有捐献来源；
//   ② 旧 dgUpgrade 不看 type/ItemId，点贡献道具（type=0）与点升级（type=1）走同一条路，道具永不消耗；
//   ③ 升级成功把 need **加上去**（domate + need）而不是扣掉，每升一级恰好又攒够下一级 ⇒ 自给自足无限升级。
//
// ── 证据（优先级：官服抓包 > 客户端表/代码；官服无 481 样本处标注 inferred）──────────────
// 1) 客户端 client-hot/DaShiGuanUpLvDlg.ts（打包单行，见 report 的原文摘录）：
//    · 点贡献道具 sendBagItemMsg → C2S_481 {id, type:0, ItemId, verNum}（tab0 冒险团）/ C2S_483 +playerId（tab1 英雄）；
//    · 点「快捷升级」button_up → C2S_481 {id, type:1, ItemId:null, verNum}（tab0）/ C2S_483（tab1）；
//    · 进度条与「下一级 a/b」= domate / calNeed(getShengWangData(id, lv).need)：
//      getShengWangData 在 tab0 读 **MaoXianShengWangData**、tab1 读 **HeroShengWangData**（key = `${id}${lv}`），
//      即门槛取**当前等级那一行**的 need（不是下一级）。
//    · NetClient S2C_481 把回包 playerId 强写成自己后 setDashiGuanLv(t, 2)；ChenyiManager.initDshiGuanData
//      对 type=2 行也强写 playerId=selfId ⇒ 481 回包的 playerId 客户端不依赖。
// 2) 官服抓包 captures/official（482 共两份）：
//    · type=2 行（冒险团声望）：playerId 恒空、vocation=0、typeLv=lv（1902 样本 lv2 / newbie 样本 lv1）；
//    · type=3 行（英雄名望）：每个 playerId 每 id 一行、带 vocation，同一玩家 type3 lv 与 type2 lv 不同
//      （1902：self type3 lv0 / type2 lv2）⇒ 冒险团=同服共享、英雄名望=角色级，两份进度分开；
//    · 官服样本**没有任何 C2S_481**（没人捐过/升过）⇒ 捐献与升级的扣减口径取客户端+表，标 inferred。
// 3) 表：DaShiGuanUpLvData 与 MaoXianShengWangData 从 lv80 起分叉（lv116 need 44940 vs 62916）。
//    用户截图「下一级 2047860 / 62916」正是 MaoXian 的 62916 ⇒ 旧服务端读错了表（少 40%）。
import { readFileSync } from 'node:fs';

const SEP = String.fromCharCode(96);
const CACHE = new Map<string, string[][]>();
function rows(name: string): string[][] {
  let r = CACHE.get(name);
  if (r) return r;
  try {
    r = readFileSync(new URL('../../../data/config/' + name + '.txt', import.meta.url), 'utf8')
      .split(String.fromCharCode(10)).slice(2)
      .filter((l) => l.trim().length > 0)
      .map((l) => l.replace(String.fromCharCode(13), '').split(SEP));
  } catch { r = []; }
  CACHE.set(name, r);
  return r;
}
const intOf = (v: string | number | undefined, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };

export interface DgState { lv: number; domate: number }

/** 门槛表：type=2 冒险团 → MaoXianShengWangData；type=3 英雄 → HeroShengWangData（与客户端 getShengWangData 同口径）。 */
function tableName(type: number): string {
  return intOf(type, 2) === 3 ? 'HeroShengWangData' : 'MaoXianShengWangData';
}

/** 整张门槛表（按 lv 升序）；id = DaShiGuanOpenData.id：'1' 星辉城 / '2' 沙特斯。 */
export function dgLvRows(type: number, id: string): { lv: number; need: number }[] {
  return rows(tableName(type))
    .filter((p) => p[1] === String(id) && p[2] !== '' && p[2] !== undefined)
    .map((p) => ({ lv: intOf(p[2]), need: intOf(p[3]) }))
    .sort((a, b) => a.lv - b.lv);
}

/** 当前 lv 升到下一级所需的贡献度 = 表里 lv 那一行的 need；找不到行返回 -1（非法档位，不许升级）。 */
export function dgNeedAt(type: number, id: string, lv: number): number {
  const r = dgLvRows(type, id).find((x) => x.lv === intOf(lv));
  return r ? r.need : -1;
}

/** 等级上限（MaoXian/Hero 表均为 lv 0..300）。 */
export function dgMaxLv(type: number, id: string): number {
  const l = dgLvRows(type, id);
  return l.length ? l[l.length - 1].lv : 0;
}

/** DaShiGuanItemData：贡献道具 → 贡献度（0 = 不是本 verNum 的贡献道具）。 */
export function dgItemContribution(itemId: string, verNum = 0): number {
  const p = rows('DaShiGuanItemData').find((p) => p[0] === itemId && intOf(p[3], 0) === intOf(verNum));
  return p ? intOf(p[2]) : 0;
}

/** 冒险团声望台账（**同服共享**）：world.embassy() 里 key = verNum 字符串（'0' 星辉城 / '1' 沙特斯）。 */
export function dgState(store: Record<string, DgState>, verNum = 0): DgState {
  const k = String(intOf(verNum));
  if (!store[k]) store[k] = { lv: 0, domate: 0 };
  return store[k];
}

/** 英雄名望台账只读取值（482 用；缺省返回 0，不往存档里建键）。 */
export function dgHeroStateOf(p: { dashiguanHero?: Record<string, DgState> }, verNum = 0): DgState {
  const st = p.dashiguanHero?.[String(intOf(verNum))];
  return st ? { lv: intOf(st.lv), domate: Math.max(0, intOf(st.domate)) } : { lv: 0, domate: 0 };
}

/** 英雄名望台账（角色级，483 写用）：p.dashiguanHero，key 同上。 */
export function dgHeroState(p: { dashiguanHero?: Record<string, DgState> }, verNum = 0): DgState {
  const all = p.dashiguanHero ?? (p.dashiguanHero = {});
  const k = String(intOf(verNum));
  if (!all[k]) all[k] = { lv: 0, domate: 0 };
  return all[k];
}

/** 481/483 的 verNum（客户端 Embassy.verNum；缺省 0）。 */
export function dgVerNum(d: { verNum?: number } | undefined): number {
  return intOf(d?.verNum, 0);
}

/** 481/483 的使馆 id（客户端 Embassy.id = DaShiGuanOpenData.id；缺省按 verNum 反推 1/2）。 */
export function dgEmbassyId(d: { id?: string } | undefined, verNum: number): string {
  const raw = String(d?.id ?? '').trim();
  return raw || (intOf(verNum) === 1 ? '2' : '1');
}

/** 481/483 type=0：捐一次（只加贡献度，不动等级）。返回增加的贡献度，0 = 非法道具（调用方不扣道具）。 */
export function dgDonate(st: DgState, verNum: number, itemId: string): number {
  const add = dgItemContribution(itemId, verNum);
  if (add <= 0) return 0;
  st.domate = Math.max(0, intOf(st.domate)) + add;
  return add;
}

/**
 * 481/483 type=1：达线才升级，并**扣掉**当前等级门槛（inferred：官服无 481 样本；口径=客户端进度条 domate/need[lv]）。
 * 失败 reason：max（lv 已 300）/ need（贡献度不足）/ bad（表里没有该 id 或该等级行）。
 */
export function dgUpgrade(st: DgState, verNum: number, id: string, type: number): { ok: boolean; reason?: 'max' | 'need' | 'bad' } {
  const table = dgLvRows(type, id);
  const lv = intOf(st.lv);
  const cur = table.find((r) => r.lv === lv);
  if (!cur) return { ok: false, reason: 'bad' };
  if (!table.some((r) => r.lv === lv + 1)) return { ok: false, reason: 'max' };
  if (intOf(st.domate) < cur.need) return { ok: false, reason: 'need' };
  st.domate = intOf(st.domate) - cur.need;
  st.lv = lv + 1;
  return { ok: true };
}

/** 481/483 回包 DomateReturn（字段序与 proto/hot/gamepb.proto 一致；typeLv 的 >=80 保底见 482 注释）。 */
export function dgReturn(
  p: { id?: string; vocation?: number },
  st: DgState,
  d: { id?: string; type?: number; playerId?: string } | undefined,
) {
  return {
    id: String(d?.id ?? '1'),
    lv: intOf(st.lv),
    domate: Math.max(0, intOf(st.domate)),
    playerId: String(d?.playerId ?? p.id ?? ''),
    vocation: intOf(p.vocation, 1),
    type: intOf(d?.type, 2),
    // typeLv 是客户端 isCheckHeroOpen('heroShengWangOpen', 玩家等级, typeLv) 的第二参（常量 40,80）。
    // 官服 482 实测 typeLv=lv（1902 样本 lv2 ⇒ typeLv2），本地保 >=80 只是为了让「英雄名望」页签在低等级可试玩；
    // 本轮不改这条本地设计值（与 20N 的无限点无关），保持原行为。
    typeLv: Math.max(80, intOf(st.lv)),
  };
}

/**
 * 482：MingWangList（顺序=官服：type3 两行在前、type2 两行在后）。
 *  · type=3 英雄名望（角色级）：id '1'/'2' 用 p.dashiguanHero；
 *  · type=2 冒险团声望（同服共享）：id '1'/'2' 用 world.embassy()，playerId 空、vocation 0（官服两份样本同形）。
 */
export function dgMingWangList(
  p: { id: string; vocation?: number; dashiguanHero?: Record<string, DgState> },
  shared: Record<string, DgState>,
) {
  const voc = intOf(p.vocation, 1);
  const pid = String(p.id ?? '');
  const hero = (id: string, ver: number) => {
    const st = dgHeroStateOf(p, ver);
    return { id, lv: intOf(st.lv), domate: Math.max(0, intOf(st.domate)), playerId: pid, vocation: voc, type: 3, typeLv: Math.max(80, intOf(st.lv)) };
  };
  const self = (id: string, ver: number) => {
    const st = dgState(shared, ver);
    return { id, lv: intOf(st.lv), domate: Math.max(0, intOf(st.domate)), playerId: '', vocation: 0, type: 2, typeLv: Math.max(80, intOf(st.lv)) };
  };
  return { mingwang: [hero('1', 0), hero('2', 1), self('1', 0), self('2', 1)] };
}
/** 20T：名望等级属性（冒险团 + 英雄）—— 供 core/bonus 的钩子与面板/战斗共用。
 *
 * 表口径：每行是该等级的总值（MaoXian/Hero 行 lv0 全 0；lv1 起按等级递增），
 * 冒险团取 world.embassy()[ver]，英雄取 p.dashiguanHero[ver]，两者叠加。
 * id 映射与 dgEmbassyId 一致：ver 0 → '1'（星辉城）/ ver 1 → '2'（沙特斯）。
 * 数值换算见 core/bonus.ts 头注释（耐力 ×5 生命、hpRate 百分比、攻击强度进伤害）。
 */
export function dgFameAttrOf(
  p: { verNum?: number; dashiguanHero?: Record<string, DgState> },
  embassy: Record<string, DgState> | undefined,
): { adventureLv: number; heroLv: number; naiLi: number; shanDuo: number; mingZhong: number; attackStren: number; magicStren: number; hpRate: number } {
  const ver = intOf(p?.verNum, 0);
  const id = ver === 1 ? '2' : '1';
  const out = {
    adventureLv: intOf(embassy?.[String(ver)]?.lv, 0),
    heroLv: intOf(dgHeroStateOf(p, ver).lv, 0),
    naiLi: 0, shanDuo: 0, mingZhong: 0, attackStren: 0, magicStren: 0, hpRate: 0,
  };
  const sources: Array<[string, number]> = [
    ['MaoXianShengWangData', out.adventureLv],
    ['HeroShengWangData', out.heroLv],
  ];
  for (const [tbl, lv] of sources) {
    if (lv <= 0) continue;
    const r = rows(tbl).find((row) => row[1] === id && intOf(row[2]) === lv);
    if (!r) continue;
    const names = String(r[4] ?? '').split(';').map((s) => s.trim()).filter(Boolean);
    const pars = String(r[5] ?? '').split(';').map((x) => Number(x) || 0);
    for (let i = 0; i < names.length; i++) {
      const v = pars[i] ?? 0;
      switch (names[i]) {
        case 'naiLiVal': out.naiLi += v; break;
        case 'shanDuoVal': out.shanDuo += v; break;
        case 'mingZhongVal': out.mingZhong += v; break;
        case 'attackStrenVal': out.attackStren += v; break;
        case 'magicStrenVal': out.magicStren += v; break;
        case 'hpRate': out.hpRate += v; break;
        default: break;
      }
    }
  }
  return out;
}