/** 等级与成长曲线。
 *
 * 客户端只管展示：`net_lv / net_exp / net_maxExp / net_maxHp / net_maxMp`
 * 都是服务端发的属性，所以升级完全由这里决定。官方服的经验表没有出现在
 * 519 张配置表里（只有强化、坐骑、声望这些子系统的 lv 表），说明是服务端
 * 内置公式，这里按手感自拟一条。
 */
import type { PlayerRecord } from './store.ts';
import { configConst } from './configtable.ts';
import { scaleExp } from './rates.ts';
import { talentPointsTotal } from '../modules/skill_talent/talent.ts';
import { fourDimBaseOf, hpBaseOf, equippedSpecificOf, type FourDim } from './attrmodel.ts';
// 20T：名望属性（冒险团同服共享 + 英雄角色级）与强化阶奖励
import { fameAttrOf, fameHpOf, fameActive, talentBonusOf, talentBonusActive, talentHpOf, type FameAttr, type TalentBonus } from './bonus.ts';
import { STREN_TYPE_EQUIP, strenAllBonus } from '../modules/shared/equip/strengthen.ts';
import { equipSetBonusOf, gongmingBonusOf, suitGongmingHpOf } from '../modules/shared/equip/suitgongming.ts';
import { bsCitaoBonusOf, bsCitaoHpOf } from '../modules/shared/equip/baoshi.ts';
import { forgeBonusOf, forgeHpOf, type ForgeBonus } from '../modules/shared/equip/forgebonus.ts';
import { ztTalentTotalOf } from '../modules/guild/zhantuan.ts';

/** 升到下一级需要的经验。 */
export function maxExpOf(lv: number): number {
  return Math.floor(50 * Math.pow(lv, 1.35));
}

/** 版本满级（ConstantData.versionMaxLv）。**读表，不写死**；表缺失才回落 60（官服表值，属异常态兜底）。 */
const MAXLV_FALLBACK = 60;
export function maxLvOf(): number {
  const n = Number(configConst('ConstantData', 'versionMaxLv'));
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : MAXLV_FALLBACK;
}

/** 满级后的灵力经验上限（ConstantData.spiritMaxExp，官服 250000）。 */
export function spiritMaxExpOf(): number {
  const n = Number(configConst('ConstantData', 'spiritMaxExp'));
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 250000;
}

/**
 * 由等级推导基础属性。
 *
 * r357 Batch 15A（P0）：换成**按官服样本标定**的曲线。旧实现是「按手感自拟」的
 * `hp=100+(lv-1)*20 / mp=50+(lv-1)*10 / atk=10+(lv-1)*3 / def=2+(lv-1)`，
 * 在官服 lv16 上四舍五入差了 2~9 倍（真机反馈「属性与官服有出入」）。
 *
 * 标定依据（**全部来自 4 段官服录像**，配置表里没有玩家等级属性表 —— 601 张表逐表扫过，
 * 唯一含 liLiangVal/naiLiVal 的是 ZhaoHuanWuData（召唤物）与 ZhanTuanAttrData（lv10 起的团本增量））：
 *   captures/official/20261124-s1 S2C_3.attrs 实测
 *     lv16: 18(maxHp)=1488  23(maxMp)=1000  2(defense)=418  1(minAtk)=58  3(maxAtk)=90
 *     lv17: 18=1550         23=1000         2=423          1=58          3=90
 *   同录像 S2C_1 里该角色的 8 件已穿装备实例值合计：defenseVal 257、minAttackVal 53、maxAttackVal 80。
 *
 * 于是（基础 = 总值 − 装备）：
 *   · maxHp：1488 → 1550，斜率 **+62/级**。截距由官服**新号录屏**（2026-12-05 圣骑士 1.0.489，
 *     /workspace/.tmp/b15a-ref/official-paladin-001.mp4）逐级实测坐实。
 *     角色名牌（`当前/上限`）逐级读数：lv1 176/176、lv2 243/243、lv3 313/313、lv4 386/386、lv5 460/460、lv6 649/649。
 *     ⚠ 红球大数字是**当前血量**不是上限（72s 帧：红球 `93% 234`、名牌 `234/251`），上限只认名牌。
 *     与 lv16 1488 / lv17 1550 联立，解出 **基础 = 62·lv + 114**，且
 *     基础 + 装备 逐级闭合：176+0 / 238+5 / 300+13 / 362+24 / 424+36 / 1106+382 / 1168+382，
 *     **七级全中**（lv16/17 的装备贡献同为 382 —— 同一套 8 件，这是该截距最硬的证据）。
 *     装备侧亦有独立佐证：lv5 对话里「生命：+62」（含强化），与我方装备链同量级。
 *     旧截距 496 是从 lv16 单点反推、默认装备零生命，导致 lv1 虚高到 558（真机反馈「属性不符」）。
 *     更早一版把红球读数 235 当成 lv2 上限，实际名牌是 243 —— 红球是当前血量，已按名牌修正。
 *   · defense：418−257 = 161 → 423−257 = 166，斜率 **+5/级**；截距 81 ⇒ lv1 = 86。
 *     （交叉验证：81+5*16 + 257 = 418，与官服 lv16 逐位相等。）
 *   · maxMp：lv16 与 lv17 **都是 1000**（平段）。我方 lv149 实测 1530 ⇒ 保留旧斜率、加 1000 下限，
 *     低等级取官服平台值、高等级不回归。
 *   · attack：lv16/lv17 的基础都是 58−53 = 5（不随等级成长），取 5。
 *
 * 口径声明：lv1 的数字是**两点线性外推**（官方样本只有 lv16/17 且是法师），标 **inferred**；
 * 要坐实需要一段官服「1 级新号（最好圣骑士）创角到进图」的 S2C_3/S2C_11 全帧。
 * 回放四样本不受影响：它们用 GM setstat 把 18/23/2 钉在官服真值（见 progress.ts 的 statOverride 分支）。
 */
/** batch40（attrmodel1215）：官服 HP 模型。
 *
 * 官服 5 个观测点零残差：maxHp = 62·lv + 2·naiLi_total + C(职业)。
 *   · lv7 圣骑士 875 = 62*7 + 2*167 + 107；lv16/17 法师 1488/1550 = 62*lv + 2*199 + 98；
 *     活着不累 lv4/5 1546/1608 同装升级斜率恰 +62（C 同角色跨级恒定，见报告 §2.2）。
 *   · 耐力系数 = 2（RuleData 属性描述）；ItemAttData 的 ×5 与官方帧冲突（会算成 1383/2101），已否决。
 *   · LOW_HP_RAMP 已删除：它是把录屏号当时装备/养成差写进等级曲线，实测同装升级恰好 +62。
 *   · 其余 8 职业无四维/HP 样本，C 占位沿用旧截距 114（不按角色拍数）。
 *
 * 纯等级基线 statsOf(lv).maxHp 保留 114 + 62·lv（无 ramp），供通用/召唤物等只依赖等级的场景；
 * 玩家总上限走 maxHpOf（叠加职业基础四维、装备 specificAttr、强化/名望/套装/宝石等既有通道）。
 */
export function statsOf(lv: number) {
  const l = Math.max(1, Number(lv) || 1);
  return {
    maxHp: 114 + l * 62,
    maxMp: Math.max(1000, 50 + (l - 1) * 10),
    attack: 5,
    /** 官服 lv16 maxAtk 90 − 武器实例 maxAtk 80 = 10（min 侧 58−53=5）。
     *
     *  r369 Batch 19E（19B 根因④）：**低段**官服证据把常数 10 修正成随等级走 ——
     *  20261206-0015-newbie-pal 的 lv7 圣骑士 S2C_3 是 1(minAtk)=46 / 3(maxAtk)=81，
     *  同角色武器实例 41/76 ⇒ base = 5/5（旧实现恒 10 ⇒ maxAtk 高 5，19B §5.4/§6.2 的 46/86 vs 官服 46/81）。
     *  两点拟合 floor(lv/2)+2：lv7 → 5、lv16 → 10，与两条官服样本逐位闭合。
     *  **inferred**：n=2，无法排除职业差异（lv7 圣骑士 / lv16 法师）；要坐实需要「官服高等级圣骑士」
     *  或「官服低等级法师」的 S2C_3。回放四样本走 statOverride 把总值钉在官服真值，不受本条影响。
     */
    attackMax: Math.floor(l / 2) + 2,
    defense: 81 + l * 5,
  };
}

/**
 * 已穿装备对 HP 的贡献（诊断/兼容入口）：2 × 已穿 specificAttr.naiLiVal 合计。
 *
 * batch40 评估：旧实现累加的 mainAttr.hpVal 通道在官服 EquipsData/EquipRandomData 与 3 份
 * S2C_8 已穿样本里全部为 0（全表不存在 hpVal 列），属于无证据死分支，已从 HP 模型移除；
 * 函数名保留但语义改为新模型里装备耐力的 2×生命折算，便于对账（pal lv7=216、mage lv16=248）。
 */
export function equipHpOf(p: PlayerRecord): number {
  return equippedSpecificOf(p).naiLi * 2;
}

/** 四维（键 5/6/7/8）：职业基础 + 已穿装备 specificAttr + 强化/名望/套装/宝石洗练既有通道。 */
export function fourDimOf(p: PlayerRecord): FourDim {
  const base = fourDimBaseOf(p.vocation, p.lv);
  const eq = equippedSpecificOf(p);
  // batch43：强化加成固定按装备强化维度 weidu=2 统计，不再随 equipUse 装备页过滤
  // （客户端强化面板/存档都固定用 2:<部位>；旧实现 equipUse=3 会把 2:* 全部漏算）。
  const sb = strenAllBonus(p.strengLvs, [STREN_TYPE_EQUIP]);
  const fam = fameAttrOf(p);
  const famOn = fameActive(fam);
  const suit = equipSetBonusOf(p);
  const citao = bsCitaoBonusOf(p);
  const forge = forgeBonusOf(p);
  const num = (x: unknown): number => (Number.isFinite(Number(x)) ? Number(x) : 0);
  const raw = citao.raw ?? {};
  const citaoLi = citao.liLiangVal + num(raw.liLiangMinJieZhiLiVal) + num(raw.liLiangMinJieVal) + num(raw.liLiangZhiLiVal);
  const citaoMin = citao.minJieVal + num(raw.liLiangMinJieZhiLiVal) + num(raw.liLiangMinJieVal) + num(raw.minJieZhiLiVal);
  const citaoZhi = citao.zhiLiVal + num(raw.liLiangMinJieZhiLiVal) + num(raw.liLiangZhiLiVal) + num(raw.minJieZhiLiVal);
  const rate = num(citao.liLiangMinJieZhiLiRate);
  return {
    naiLi: Math.round(base.naiLi + eq.naiLi + sb.naiLi + (famOn ? fam.naiLi : 0) + suit.naiLiVal + citao.naiLiVal + forge.naiLiVal),
    liLiang: Math.round(base.liLiang + eq.liLiang + suit.liLiangVal + suit.liLiangMinJieZhiLiVal + suit.liLiangMinJieVal + num(suit.liLiangZhiLiVal) + citaoLi + forge.liLiangVal) + Math.round(base.liLiang * rate),
    minJie: Math.round(base.minJie + eq.minJie + suit.minJieVal + suit.liLiangMinJieZhiLiVal + suit.liLiangMinJieVal + num(suit.minJieZhiLiVal) + citaoMin + forge.minJieVal) + Math.round(base.minJie * rate),
    zhiLi: Math.round(base.zhiLi + eq.zhiLi + suit.zhiLiVal + suit.liLiangMinJieZhiLiVal + num(suit.liLiangZhiLiVal) + num(suit.minJieZhiLiVal) + citaoZhi + forge.zhiLiVal) + Math.round(base.zhiLi * rate),
  };
}

/** HP 公式核心（不含百分比/固定值既有通道）：62·lv + C(职业) + 2·naiLi_total + 强化 hpVal。 */
export function maxHpBaseOf(p: PlayerRecord): number {
  const l = Math.max(1, Number(p.lv) || 1);
  const fd = fourDimOf(p);
  // batch43：强化加成固定按装备强化维度 weidu=2 统计，不再随 equipUse 装备页过滤
  // （客户端强化面板/存档都固定用 2:<部位>；旧实现 equipUse=3 会把 2:* 全部漏算）。
  const sb = strenAllBonus(p.strengLvs, [STREN_TYPE_EQUIP]);
  return l * 62 + hpBaseOf(p.vocation) + fd.naiLi * 2 + sb.hp;
}

/** 总血上限 = 62·lv + 2·naiLi_total + C(职业) + 强化 hpVal + 名望/天赋/套装/洗练百分比与 hpVal 既有通道。 */
export function maxHpOf(p: PlayerRecord): number {
  const raw = maxHpBaseOf(p);
  return raw + fameHpOf(p, raw) + talentHpOf(p, raw) + suitGongmingHpOf(p, raw) + bsCitaoHpOf(p, raw) + forgeHpOf(p, raw);
}

export interface ExpResult {
  leveled: boolean;
  /** 本轮实际升了几级（连续升级可能 >1）。篝火经验按「每升 1 级给 ConstantData.fireExp」发放要用它。 */
  gained: number;
  lv: number;
  exp: number;
  maxExp: number;
  maxHp: number;
  maxMp: number;
  /** 20T：本次重算时的名望加成快照（attrsOf 据此下发 net 5/13/14/16/17）。 */
  fame?: FameAttr;
  /** 20V：本次重算时的职业天赋加成快照。 */
  talent?: TalentBonus;
  /** batch40：本次重算时的四维快照（attrsOf 的 net_naiLi(5) 不再写死 199）。 */
  fourDim?: FourDim;
  /** batch53：本次重算时的装备精造加成快照（attrsOf 的 key16/17 据此并入）。 */
  forge?: ForgeBonus;
  /** 21B：是否已达版本满级（ConstantData.versionMaxLv）。 */
  atMaxLv?: boolean;
  /** 21B：满级后的灵力经验（客户端 lv>=60 的经验条数据源 net_spiritExp=20053）。 */
  spiritExp?: number;
}

/** 加经验并处理连续升级。返回升级后的状态，调用方负责发属性变更。 */
export function applyExp(p: PlayerRecord, gain: number): ExpResult {
  // 21B（等级上限 + 经验倍率）：本函数是**全仓唯一的加经验闸门**——
  //   ① 倍率：gain 先过 core/rates.ts 的 expRate（默认 1.0 时原值直通，逐字不变）；
  //   ② 上限：maxLvOf() 读 ConstantData.versionMaxLv(60)，**满级不再升级**；
  //   ③ 溢出：满级后 net_exp 冻结在 maxExpOf(60)（经验停在满条、不再累加），
  //      多出来的经验进**灵力经验** net_spiritExp(20053) —— 客户端 lv>=60 时经验条
  //      改成 spiritExp/ConstantData.spiritMaxExp 的蓝条（client-hot/MainBottom.ts:3650，
  //      `u=t/e,i||b.playerData.level>=60?(u=i/Number(a),...mainui_lantiao)`）。
  //      未拿到官服满级录像，满级「溢出转灵力」按客户端显示语义实现，标 **inferred**；
  //      最保守口径（只冻结、不转灵力）只需删掉下面 else 分支里的 p.exp += scaled 之外的灵力累加块。
  const capLv = maxLvOf();
  // AC-011：玩家专属经验倍率钩子（篝火 10000 技能，模块启动时注入；未注入/回 1 时与旧行为逐字一致）。
  let scaled = gain > 0 ? scaleExp(gain) : 0;
  if (gain > 0) {
    const er = expRateOfHook?.(p) ?? 1;
    if (er !== 1 && Number.isFinite(er) && er > 0) scaled = Math.floor(scaled * er);
  }
  if (scaled > 0) {
    if (p.lv >= capLv) {
      const smax = spiritMaxExpOf();
      const cur = Math.max(0, Math.trunc(Number((p as { spiritExp?: number }).spiritExp) || 0));
      const add = Math.min(Math.max(0, smax - cur), Math.floor(scaled));
      if (add > 0) (p as { spiritExp?: number }).spiritExp = cur + add;
    } else {
      p.exp += scaled;
    }
  }
  let leveled = false;
  let gained = 0;
  let guard = 0;
  while (p.lv < capLv && p.exp >= maxExpOf(p.lv) && guard++ < 200) {
    p.exp -= maxExpOf(p.lv);
    p.lv += 1;
    leveled = true;
    gained += 1;
  }
  // 满级（或历史存档已超上限）经验封顶在满条：既不丢 exp 字段，也不让它无限涨。
  if (p.lv >= capLv && p.exp > maxExpOf(capLv)) p.exp = maxExpOf(capLv);
  const s = statsOf(p.lv);
  // r310 回放态钩子：官服 lv16 实测 maxHp=1488 / maxMp=1000（lv17 → 1550/1000），我方成长公式给的是
  // 400/200 —— 官方成长曲线缺样本（只有 lv16/17 两点），不拿单点去猜公式；改用 GM setstat 在**回放/测试**
  // 里把上限钉到官服真值，产品公式保持不动（未调用该 GM 时行为完全不变）。
  const ov = (p as { statOverride?: { maxHp?: number; maxMp?: number } }).statOverride;
  // 20T：强化（逐级 + 全身阶）与名望都计入血上限；statOverride（回放 GM setstat）仍然钉死总值。
  // batch40：rawHp = 62·lv + C(职业) + 2·naiLi_total + 强化 hpVal（见 maxHpBaseOf）。
  const rawHp = maxHpBaseOf(p);
  const maxHp = Number(ov?.maxHp) > 0 ? Number(ov?.maxHp) : rawHp + fameHpOf(p, rawHp) + talentHpOf(p, rawHp) + suitGongmingHpOf(p, rawHp) + bsCitaoHpOf(p, rawHp) + forgeHpOf(p, rawHp);
  const maxMp = Number(ov?.maxMp) > 0 ? Number(ov?.maxMp) : s.maxMp;
  return { leveled, gained, lv: p.lv, exp: p.exp, maxExp: maxExpOf(p.lv), maxHp, maxMp, fame: fameAttrOf(p), talent: talentBonusOf(p), fourDim: fourDimOf(p), forge: forgeBonusOf(p),
    atMaxLv: p.lv >= capLv, spiritExp: Math.max(0, Math.trunc(Number((p as { spiritExp?: number }).spiritExp) || 0)) };
}

/** 升级后把新的血蓝上限同步进 ctx **与存档**（所有升级路径必须走这里）。
 *
 * r369 Batch 19E（P0，19D 根因之一）：任务奖励升级（modules/task）只 `pushAttrs(attrsOf(r))`，
 * 于是客户端拿到新的 net_maxHp(460/486)，服务端 `ctx.maxHp` 仍停在登录时的 313：
 *   · 客户端血量百分比 = 313/460 = 68% < ConstantData.jinshiBloodPercent(0.8) ⇒ 自动进食条件恒真；
 *   · 服务端日志 1163 条 ITEM USE 全是 `hp=313/313`（19D §1.3），4 分半吃掉 1163 个硬肉干。
 * 存档侧同一根因：击杀升级分支（combat_scene）只改 ctx 不改 `p.hp`，退出重登时 `p.hp` 还是旧上限值，
 * 客户端一上线就落在 80% 以下（19D §2 的「重登先吃两个」）。因此 ctx 与 p 必须一起写。
 */
export function applyLevelCaps(
  ctx: { maxHp: number; hp: number; maxMp: number; mp: number },
  p: PlayerRecord,
  r: ExpResult,
): void {
  ctx.maxHp = r.maxHp;
  ctx.hp = r.maxHp;
  ctx.maxMp = r.maxMp;
  ctx.mp = r.maxMp;
  p.hp = ctx.hp;
  p.mp = ctx.mp;
  // 第 20D 轮：升级钩子（篝火经验）。core 不许 import modules（依赖方向 modules -> core），
  // 所以由模块在启动时 setLevelUpHook 注入；未注入时行为与旧版完全一致。
  if (r.gained > 0) levelUpHook?.(ctx as unknown as LevelUpCtx, p, r.gained);
}

/** 升级钩子的 ctx 只需要发帧能力（真 ctx 多出来的字段不参与）。 */
export interface LevelUpCtx {
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
}
let levelUpHook: ((ctx: LevelUpCtx, p: PlayerRecord, gained: number) => void) | null = null;
/** 注册「玩家升级」钩子（目前只有篝火经验用）。传 null 可卸下（单测隔离用）。 */
/** AC-011：玩家专属经验倍率钩子（篝火经验技能）。返回倍率（1=不放大）；未注入时恒 1。 */
let expRateOfHook: ((p: PlayerRecord) => number) | null = null;
export function setExpRateOfHook(fn: ((p: PlayerRecord) => number) | null): void { expRateOfHook = fn; }

export function setLevelUpHook(fn: ((ctx: LevelUpCtx, p: PlayerRecord, gained: number) => void) | null): void {
  levelUpHook = fn;
}

/** 组装一条属性变更用的 Pmap 列表。 */
export function attrsOf(r: ExpResult, extra: { hp?: number; mp?: number; money?: number; gold?: number; zhanli?: number; equipLv?: number; extraAttrs?: Array<{ key: number; value: string }>; stren?: { atk: number; mag: number } } = {}) {
  const a = [
    { key: 20000, value: String(r.lv) },            // net_lv
    { key: 20006, value: String(r.exp) },           // net_exp
    { key: 20007, value: String(r.maxExp) },        // net_maxExp
    { key: 18, value: String(r.maxHp) },            // net_maxHp
    { key: 23, value: String(r.maxMp) },            // net_maxMp
    // net_zhanli(20024) 战力
    // r322 Stage 1（D4）：**缺省不许刷成 0** —— 旧实现 `extra.zhanli ?? 0` 让所有没显式传值的
    // 属性通道（升级 / 杀怪 / Buff / 拾取…）把客户端面板战力打成 0，而 zhanliOf 的基线是
    // `1000 + lv*20`。这里缺省按同一斜率给，显式传值仍优先（装备/铁匠铺面板传的是含实例战力的真值）。
    { key: 20024, value: String(extra.zhanli ?? (1000 + r.lv * 20)) },
    // net_EquipLv(3016)：RoleZhuangBeiView.showEquipLv 用 GetPreciseDecimal(getNetValue(3016))
    // 直接格式化，缺这个 key 就是 undefined → NaN（角色面板「装备: NaN」的真凶）
    { key: 3016, value: String(extra.equipLv ?? 0) },
  ];
  // 21B：满级经验条。客户端 lv>=60 时不看 net_exp，改看 net_spiritExp(20053)/ConstantData.spiritMaxExp
  // （client-hot/MainBottom.ts:3650）。**只在满级下发**：否则 lv<60 的角色也会被切成蓝条（同一行 `i||` 的短路口）。
  if (r.atMaxLv) a.push({ key: 20053, value: String(r.spiritExp ?? 0) } as never);
  if (r.leveled) {
    // 升级回满血蓝，否则血条上限涨了但当前值没动，HUD 会显示 100/120 这种
    a.push({ key: 24, value: String(r.maxHp) } as never); // net_currHp
    a.push({ key: 25, value: String(r.maxMp) } as never); // net_currMp
  }
  // 20T：名望属性（耐力/命中/闪躲）。名望为 0 时不新增键 ⇒ 旧档/回放帧逐字不变。
  const fam = r.fame;
  const tb = r.talent;
  const tbOn = talentBonusActive(tb);
  if (fam && fameActive(fam)) {
    // batch40：net_naiLi = 四维总耐力（职业基础 + 已穿 specificAttr + 强化/名望/套装/洗练）
    const naiLi = r.fourDim ? r.fourDim.naiLi : fam.naiLi;
    a.push({ key: 5, value: String(naiLi) } as never);                  // net_naiLi
    a.push({ key: 13, value: String(fam.mingZhong / 100) } as never);   // net_mingZhong
    a.push({ key: 14, value: String(fam.shanDuo / 100) } as never);     // net_shanDuo
  }
  if (tbOn && tb) {
    if (tb.mingZhongRate) a.push({ key: 13, value: String((fam && fameActive(fam) ? fam.mingZhong / 100 : 0) + tb.mingZhongRate) } as never);
    if (tb.shanDuoRate) a.push({ key: 14, value: String((fam && fameActive(fam) ? fam.shanDuo / 100 : 0) + tb.shanDuoRate) } as never);
  }
  if (tbOn && tb) {
    if (tb.geDangRate) a.push({ key: 4, value: String(tb.geDangRate) } as never);
    if (tb.baoJiRate) a.push({ key: 9, value: String(tb.baoJiRate) } as never);
    if (tb.zhaoJiaRate) a.push({ key: 10, value: String(tb.zhaoJiaRate) } as never);
    if (tb.jingZhunRate) a.push({ key: 11, value: String(tb.jingZhunRate) } as never);
    if (tb.jiSuRate) a.push({ key: 12, value: String(tb.jiSuRate) } as never);
    if (tb.renXingRate) a.push({ key: 20, value: String(tb.renXingRate) } as never);
  }
  // 装备强化的加成：net_attackStren(16) / net_magicStren(17)（名望+天赋+精造攻击强度并入同一键）
  const fgAtk = r.forge?.attackStrenVal ?? 0;
  const fgMag = r.forge?.magicStrenVal ?? 0;
  const fgAtkRate = 1 + (r.forge?.attackStrenRate ?? 0);
  const fgMagRate = 1 + (r.forge?.magicStrenRate ?? 0);
  if (extra.stren) {
    const fAtk = fam && fameActive(fam) ? fam.attackStren : 0;
    const fMag = fam && fameActive(fam) ? fam.magicStren : 0;
    a.push({ key: 16, value: String(Math.round((extra.stren.atk + fAtk + (tb?.attackStren ?? 0) + fgAtk) * fgAtkRate)) } as never);
    a.push({ key: 17, value: String(Math.round((extra.stren.mag + fMag + (tb?.magicStren ?? 0) + fgMag) * fgMagRate)) } as never);
  } else if ((tbOn && tb) || fgAtk || fgMag) {
    if (tb?.attackStren || fgAtk) a.push({ key: 16, value: String(Math.round(((tb?.attackStren ?? 0) + fgAtk) * fgAtkRate)) } as never);
    if (tb?.magicStren || fgMag) a.push({ key: 17, value: String(Math.round(((tb?.magicStren ?? 0) + fgMag) * fgMagRate)) } as never);
  }
  // 其它子系统的加成
  if (extra.extraAttrs) for (const kv of extra.extraAttrs) a.push({ key: kv.key, value: kv.value } as never);
  // 第 226 轮（货币口径方案 A）：store 只有 money/gold 两袋，客户端 10002/10004 是独立显示字段。
  // 这里补镜像键（同值），一次覆盖登录 S2C_3、升级、以及所有走 attrsOf 的属性通道。
  if (extra.money != null) a.push({ key: 10001, value: String(extra.money) } as never, { key: 10002, value: String(extra.money) } as never);
  if (extra.gold != null) a.push({ key: 10003, value: String(extra.gold) } as never, { key: 10004, value: String(extra.gold) } as never);
  return a;
}

/** 官服 S2C_24 27 键参数快照（登录/杀怪经验变更/Buff 变更同步，对齐 20261124-s1）。 */
export function fullParamAttrsOf(
  p: PlayerRecord,
  r: ExpResult,
  zhanli = 0,
): Array<{ key: number; value: string }> {
  const rec = p as PlayerRecord & { tbcLv?: number; tbcExp?: number; tbcMaxExp?: number; verNum?: number };
  // batch41（equippage1215）：20008 net_guild_job / 20029 net_usingEquipIndex / 20091 net_shenqipifu_id
  // 都是「角色当前状态」属性，不能再硬编码常量（20008 旧值 0 让所有帮派成员都显示会长/可编辑公告；
  // 20091 旧值 '' 让登录后角色面板丢失已选神器皮肤）。口径与客户端真实字段同源：
  //   20008：无帮派 -1（官服样本），有帮派取 p.guild.members 中自己的 rank（1 会长/2 副会/4 成员）；
  //   20029：p.equipUse===3 ? 3 : 2（与 S2C_1 currEquipUse 同口径；老号 equipUse=2 不再显示空页 3）；
  //   20091：p.shenqiPifu 里已选皮肤 id（值为 '1' 的是「已解锁」标记，不是当前穿戴）。
  const guildJob = p.guild ? ((p.guild.members ?? []).find((m) => m.id === p.id)?.rank ?? 0) : -1;
  const equipUsePage = Number((p as { equipUse?: number }).equipUse) === 3 ? 3 : 2;
  const chosenPifu = Object.values(p.shenqiPifu ?? {}).find((v) => typeof v === 'string' && v && v !== '1') ?? '';
  return [
    { key: 20004, value: '0' },
    { key: 20005, value: '0' },
    { key: 20006, value: String(r.exp) },
    { key: 20007, value: String(r.maxExp) },
    { key: 20008, value: String(guildJob) },
    { key: 20012, value: String(p.vocation ?? 1) },
    // r322 Stage 2：20013 = **总**天赋点（等级 × 1 + GM 追加），客户端自己减 getTalentPointFromAscription()
    // 得剩余；旧值恒 0 会让 VocationTalentDlgUI 的加点按钮永久灰（getAllTalentPNum()-spent<=0）。
    { key: 20013, value: String(talentPointsTotal(p)) },
    { key: 20014, value: '0' },
    { key: 20016, value: String(r.lv) },
    { key: 20024, value: String(zhanli) },
    { key: 20026, value: '0' },
    { key: 20027, value: '0' },
    { key: 20029, value: String(equipUsePage) },
    { key: 20048, value: '1' },
    { key: 20049, value: '0' },
    { key: 20051, value: '0' },
    { key: 20052, value: '0' },
    { key: 20055, value: '' },
    { key: 20059, value: '0' },
    { key: 20063, value: '' },
    { key: 20068, value: String(rec.tbcExp ?? 0) },
    { key: 20069, value: String(rec.tbcMaxExp ?? 4200) },
    { key: 20070, value: String(rec.verNum ?? 0) },
    { key: 20071, value: String(zhanli) },
    { key: 20085, value: '0' },
    { key: 20091, value: String(chosenPifu) },
    // batch26h TC-019：net_zhantuan_talent_point=20092（旧恒 0 会让客户端 RemainTalentPoint 永久 0、加点按钮灰死）。
    { key: 20092, value: String(ztTalentTotalOf(p)) },
  ];
}

/**
 * 击杀经验：直接取 `MonsterData.exp` 原值。
 *
 * r316 Stage 1 改掉了原来的「按等级差缩放」`Math.min(2, Math.max(0.25, 1 + diff / 15))`：
 *   那条公式两头都没有官服证据，而且**主要效果是惩罚**——玩家 lv16 打 lv9 的 `Mb1003001`
 *   算 1+(9-16)/15 = 0.533，表值 12 只发 6；官服同一只怪（3021 次击杀）恒发 13。
 *   官服四样本里单杀经验既不随玩家等级变化、也不随等级差衰减（见 docs/r316-plan.md §2.2）。
 *   越级加成的 **2 倍上限** 同样没有证据，一并去掉 ⇒ 收益只由怪本身决定（level-independent）。
 *   官服比表值恒定多 1（13/12、7/6，机制未证），按拍板**不做覆盖表**，记入边界 Δ=−1。
 * 保留 `Math.max(1, …)`：表值缺省/为 0 的怪不该发 0 经验（任务链与升级链路依赖 gain>0）。
 * 参数 `playerLv/monsterLv` 保留只为兼容调用点与日后若拿到真实衰减曲线（当前未使用）。
 */
export function expGain(_playerLv: number, _monsterLv: number, baseExp: number): number {
  return Math.max(1, Math.round(baseExp));
}