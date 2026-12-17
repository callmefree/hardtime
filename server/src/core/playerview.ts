// 第 77 轮：C2S_25（查看他人角色）→ S2C_25 ViewPlayer 的拼装。
//
// 客户端语义（client-hot/PlayerMenuManager.ts）：
//   lookOtherPlayer(serverId, playerId) → sendMsgCallBack(C2S_25, {strValue:serverId, strValue2:playerId})
//   回调里必须 code==0 且 resp 非空，才 showDlg(OtherRoleInfo, resp)。
// ViewPlayer 里客户端真正读的字段（grep otherPlayer\. 统计）：
//   playerMsg（11 次）、isLook、equipList、cpEquipList、currEquipUse 各 1 次
//   （OtherRoleEquipInfoUI 用 currEquipUse/weidu 在 equipList 与 cpEquipList 之间切换）。
// 其余字段按「有值就发、没有就 0」补齐，避免客户端解引用 undefined。
import { attrsOf, fourDimOf, maxExpOf, maxHpOf, statsOf } from './progress.ts';
import { fameAttrOf } from './bonus.ts';
import { getEquip } from '../modules/shared/equip/equips.ts';
import { fgEnsureInitialForge } from '../modules/shared/equip/forgeinitial.ts';
import { P } from './proto-adapter.ts';
import { csState } from '../modules/blacksmith/chenshan.ts';
import type { PlayerRecord } from './store.ts';

/** 战力：与 621 名人堂/好友列表保持同一条曲线（index.ts:1110 处的 1000 + lv*20）。
 *
 * r322 Stage 1（D4）：在基础斜率上**加装备实例战力**（`ItemRecord.random.zhanli`，掉落/洗练时掷好的
 * 实例折算值）。基础斜率本身留到 C5 标定，不在这里动 —— `check-social`/`check-lookup`/`check-fwdsp`
 * 的字面量夹具都是 `{lv}` 形状（无 items），故本改动对那三处断言零影响。
 * 只算**当前装备页**（`p.equipUse`，C2S_58 落库；缺省两页都算，兼容老存档）。
 */
/** 当前生效的装备页（C2S_58 落库的 `p.equipUse`：2=冒险套装 / 3=挑战套装）。
 *
 * r322 Stage 1（P0-5）：客户端 `RoleZhuangBeiView.reqUseEquip()` 发 `{it: selectIndex+2}` 切页，
 * 之后自己只把**那一页**的装备发给面板（`2==t ? {equipList} : {cpEquipList}`）。
 * 老存档没有 equipUse ⇒ 回两页都算（等价旧行为，避免老号属性凭空消失）。
 */
export function equipUseBags(p: PlayerRecord): number[] {
  const use = Number((p as { equipUse?: number }).equipUse);
  return use === 2 || use === 3 ? [use] : [2, 3];
}

export function equipZhanliOf(p: PlayerRecord): number {
  const bags = equipUseBags(p);
  let sum = 0;
  for (const it of p.items ?? []) {
    if (!bags.includes(Number(it.bag))) continue;
    sum += Number(it.random?.zhanli ?? 0) || 0;
  }
  return sum;
}

export function zhanliOf(p: PlayerRecord): number {
  return 1000 + Number(p.lv ?? 0) * 20 + equipZhanliOf(p);
}

/** 装等：已穿装备（bag 2/3）的 itemLv 均值，无装备为 0（与面板 3016/3017 同口径）。 */
export function equipLvOf(p: PlayerRecord): number {
  const worn = (p.items ?? []).filter((it) => (it.bag ?? 0) === 2 || (it.bag ?? 0) === 3);
  if (!worn.length) return 0;
  let sum = 0;
  for (const it of worn) sum += getEquip(it.tempId)?.itemLv || 1;
  return Math.floor(sum / worn.length);
}

/** PlayerMsg：跨连接展示用的最小角色快照（不含钱/物品等私有状态）。 */
export function playerMsgOf(p: PlayerRecord) {
  const s = statsOf(p.lv);
  const zhanli = zhanliOf(p);
  // r292 官服对拍补齐（captures/official/20261124-s1 的 631/621/1471 playerMsg 实测）：
  //   cyLv/cyStar = 衬衣（chenshan）等级/星级；shenqipifuId = 神器皮肤（shenqiPifu 任一已选）；
  //   currSkillIndex 0..2（客户端查头像图集）；maxZhanli 官服与 zhanli 同源；junXianId 官服样本为空串；
  //   tbcLv 本地无 TBC 等级台账，0；ascriptionSerId 官服是区服名，本地单区固定 'hardtime_s1'；
  //   daoshiPost 官服是导师列表串，本地无导师系统，空串。
  const chosenPifu = Object.values(p.shenqiPifu ?? {})[0] ?? '';
  const cs = csState(p);
  return {
    lv: p.lv,
    race: p.race,
    vocation: p.vocation,
    sex: p.sex,
    id: p.id,
    name: p.name,
    x: p.mapX ?? 0,
    y: p.mapY ?? 0,
    px: 0,
    py: 0,
    speed: 0,
    currHp: p.hp ?? s.maxHp,
    maxHp: s.maxHp,
    currMp: p.mp ?? s.maxMp,
    maxMp: s.maxMp,
    death: 0,
    group: '',
    zhanli,
    // r292：官服 631 playerMsg 字段级对齐（此前缺失导致 621/631/1471 三面板形状与官服不符）
    currSkillIndex: 0,
    cyLv: cs.lv,
    cyStar: cs.star,
    daoshiPost: '',
    maxZhanli: zhanli,
    junXianId: '',
    tbcLv: 0,
    ascriptionSerId: 'hardtime_s1',
    shenqipifuId: chosenPifu,
    gonghuiName: p.guild?.name ?? '',
    gonghuiId: p.guild?.id ?? '',
    serverId: '1',
    mountId: p.mountShowId ?? '',
    mountLevel: p.maJiuLv ?? 0,
    equiplv: equipLvOf(p),
    // 第 129 轮：外观穿戴 id，别人看我时头像/称号/皮肤/头像框/气泡才对得上
    touxiangId: p.waiGuan?.using?.['0'] ?? '',
    chenghaoId: p.waiGuan?.using?.['1'] ?? '',
    pifuId: p.waiGuan?.using?.['2'] ?? '',
    touxiangKuangId: p.waiGuan?.using?.['3'] ?? '',
    chatQiPaoId: p.waiGuan?.using?.['4'] ?? '',
    // 第 143 轮：全身幻化外观（PlayerMsg.qsHuanHuaId = 37），别人看我要能对上幻化模型
    qsHuanHuaId: p.qsHuanHua?.using ?? '',
  };
}

/** 传给 itemInfoOf 的装备记录（PlayerRecord.items 的元素） */
interface ItemLike {
  uuid: string;
  tempId: string;
  count: number;
  slot?: number;
  huanHEquipId?: string;
  itemLv?: number;
  upLv?: number;
  leapEquipLv?: number;
  lucky?: number;
  stone?: number;
  reForgeCount?: number;
  refineJieji?: number;
  star?: number;
  starProgress?: number;
  /** 第 189 轮 Batch-B1：装备锁（C2S_56） */
  lock?: number;
  forgeAttr?: Array<{ attrName: string; attrParam: string; quality: number }>;
  forgeScore?: number[];
  appAttr?: Array<{ strValue: string; strValue2: string }>;
  /** 第 214 轮：随机属性装备实例（见 store.ts ItemRecord.random） */
  random?: {
    mainAttr: Array<{ strValue: string; strValue2: string }>;
    specificAttr: Array<{ strValue: string; strValue2: string }>;
    appAttr: Array<{ strValue: string; strValue2: string }>;
  };
  /** 第 214 轮：魔盒腐化结果（1293 写入，1304 清除） */
  fuhua?: { type: number; attr: Array<{ attrName: string; attrParam: string; quality: number }> };
}

/**
 * ItemInfo：客户端读 tempId/uuid/count/currIndexX/currIndexY/isBind/itemLv/zhanli/isRandomAttr/mainAttr，
 * 铁匠铺还要 forgeAttr / forgeScore / lucky / stone / appAttr（第 165 轮），
 * 其中 reForgeCount / leapEquipLv 只有热更表有字段，旧表发出去会被 coerce 丢掉（记 SEND_KEY_DROP_OLD），故按 isHot() 拆分。
 *
 * 注意：appAttr 不能为空（客户端裸下标读长度）；forgeAttr 只在已有精造属性时下发 ——
 * 199 轮旧注释称 forgeAttr 不能为空，但官服 42412 件装备样本 0 条 forgeAttr，且工具提示
 * 只在 forgeAttr 非空时显示精造区/锤子入口；未精造装备按官服口径省略。
 */
function itemInfoOf(it: ItemLike) {
  const cfg = it.tempId ? getEquip(it.tempId) : null;
  // batch55：挑战装备（jingZao=1）下发时补齐首次精造属性，已有 forgeAttr 不覆盖。
  fgEnsureInitialForge(it);
  // batch53：未精造装备不下发 forgeAttr/forgeScore（官服 42412 件装备样本 0 条）；
  // 不再按 uuid 伪造 4 条属性，否则工具提示会显示假精造属性与假评分。
  const forgeAttr = it.forgeAttr && it.forgeAttr.length ? it.forgeAttr : undefined;
  const forgeScore = it.forgeScore && it.forgeScore.length ? it.forgeScore : undefined;
  const appAttr = it.appAttr && it.appAttr.length ? it.appAttr : (cfg?.appAttr ?? []);
  // v0.1：装备页(bag 2/3)必须带 currEquip/currIndexX=bag，客户端才会把物品挂到
  // 角色装备槽并渲染模型；旧实现恒 0 ⇒ 服务端算得出攻防、客户端却是裸模、装备栏全空。
  const isEquipBag = it.bag === 2 || it.bag === 3;
  const base = {
    tempId: it.tempId,
    uuid: it.uuid,
    count: it.count,
    currIndexX: isEquipBag ? it.bag : 0,
    currIndexY: it.slot ?? 0,
    currEquip: isEquipBag ? (it.slot ?? 0) : 0,
    isBind: 0,
    // 第 189 轮 Batch-B1：装备锁状态（EquipTipsBodyView 的锁图标读这个字段）
    isLock: it.lock ?? 0,
    itemLv: it.itemLv ?? cfg?.itemLv ?? 1,
    // r322 Stage 1（P0-7）：实例战力优先（掉落/洗练掷出的 random.zhanli），缺省才回表值。
    // 改前只读表 —— `EquipsData` 里随机属性的行 zhanli 列为空 ⇒ 背包/穿戴回包战力恒 0，
    // 客户端「装备详情」与铁匠铺面板都显示 0，穿装备战力不涨。
    zhanli: Number(it.random?.zhanli ?? 0) || (cfg?.zhanli ?? 0),
    isRandomAttr: 1,
    // 第 214 轮：优先用「这件装备实例」洗出的随机属性；老存档没有实例数据时回落到配置表固定值（等价旧行为）。
    mainAttr: it.random?.mainAttr?.length ? it.random.mainAttr : (cfg?.mainAttr ?? []),
    specificAttr: it.random?.specificAttr?.length ? it.random.specificAttr : (cfg?.specificAttr ?? []),
    appAttr: it.random?.appAttr?.length ? it.random.appAttr : appAttr,
    ...(forgeAttr ? { forgeAttr } : {}),
    ...(forgeScore ? { forgeScore } : {}),
    lucky: it.lucky ?? 0,
    stone: it.stone ?? 0,
    // 第 141 轮：幻化外观（客户端 HuanhuaManager._playCurrentHuanHuaEffects 读装备上的 huanHEquipId）
    huanHEquipId: it.huanHEquipId ?? '',
  };
  return {
    ...base,
    upgradeJieji: it.upLv ?? 0,
    refineJieji: it.refineJieji ?? 0,
    needLv: cfg?.needLv ?? 1,
    source: 0,
    reForgeCount: it.reForgeCount ?? 0,
    leapEquipLv: it.leapEquipLv ?? 0,
    // 第 178 轮：升星状态（ItemInfo.start = Int2Msg，旧表没有这个字段，所以只走热更表分支）。
    // 客户端 EquipUpgradeView.onShowNextStarUp 裸读 itemInfo.start.it1 / .it2，缺了直接 TypeError。
    start: { it1: it.star ?? 0, it2: it.starProgress ?? 0 },
    // 第 214 轮：魔盒腐化结果（EquipTipsBodyView 读 fuhuaType>0 时遍历 fuhuaAttr，空数组要显式发）。
    fuhuaType: it.fuhua?.type ?? 0,
    fuhuaAttr: it.fuhua?.attr ?? [],
  };
}

/** 指定背包里的装备（bag 2 = bodyEquip1，bag 3 = bodyEquip2，见 store.ts ItemRecord）。 */
export function equipListOf(p: PlayerRecord, bag: number) {
  // r348：佣兵/机器人条目（partnerCatalog）没有 items 字段 —— 旧表分支删掉前靠 isHot 提前 return 挡住这条路径。
  return (p.items ?? []).filter((x) => (x.bag ?? 0) === bag).map(itemInfoOf);
}

/** 客户端装备槽位数 = BodyEquipParts 的长度（client-hot/ItemConst.ts：ZHUSHOU 0 … SHIPIN2 15）。 */
export const EQUIP_SLOT_COUNT = 16;

/** 当前「已穿页」的背包号 —— AuthPlayer.items 只发这一页。
 *
 * r364 Batch 18K：官服 S2C_1 AuthPlayer.items 是**按槽位下标的定长数组**（captures/official/
 * 20261206-0015-newbie-pal：16 项，第 i 项就是 BodyEquipParts 槽位 i，空槽发空 ItemInfo、currIndexX=3）。
 * 客户端 client-hot/HomeEnterDlg.ts selectLeftCallBack 把 s.items 直接当 equipList 并**硬编码
 * currEquipUse:2**，UserModelComp.showPlayer 于是恒走 equipList 分支、按 v[YIFU]=v[5] /
 * v[KUZI]=v[10] 裸下标取模型 ⇒ 旧实现发「bag2+bag3 稀疏拼接」时 v[5]/v[10] 落空、选角页裸上身。
 * 因此这里只发已穿页、并按槽位展开：官服就是这么发的，客户端不需要改。
 *
 * 页号口径：equipUse 落库值优先；老档没有 equipUse 时按 20029=3（progress.fullParamAttrsOf）取 3，
 * 但 bag3 空而 bag2 有货时回 2 —— 老档不迁移也要能正确显示，不能把「其实穿在冒险页」的装备发成空。
 */
export function wornEquipBag(p: PlayerRecord): number {
  const use = Number((p as PlayerRecord & { equipUse?: number }).equipUse);
  if (use === 2 || use === 3) return use;
  const has = (bag: number) => (p.items ?? []).some((x) => (x.bag ?? 0) === bag);
  return has(3) || !has(2) ? 3 : 2;
}
/** C2S_52 穿装备的**目标页**：永远跟「当前装备页」（`p.equipUse`），绝不看配表 pType。
 *
 * r397 Batch 21A（P0，v01 现场 2026-12-08 10:55:35 UTC）：穿洞穴蛇行者肩甲时服务端把目标页取成
 * `EquipsData.pType`（=2），而同一段 20 秒里另外 5 件 F 系列（pType=3）都进了 bag=3 ⇒ 同一套装备被
 * 劈成两页：客户端装备页只剩 bag2 那 3 件、其它 13 件在界面上全没了，肩甲的防御也一分没进战斗属性。
 *
 * 三条证据说明 pType 不是页选择器、目标页只能由服务端按当前页决定：
 *  ① 配表分布：5272 行里 pType=2 有 3399 行、=3 有 1873 行，同一部位（如 place=0 的武器）两种取值都有；
 *     客户端只用它做角标与同容器查表（ItemCell.ts:7385 weidu 角标、ItemManager.ts:10480 主副手查表）。
 *  ② 客户端两条穿装路径都发 tarIndexX/Y=-1：`ItemManager.putOnEquip(item, target=null)` 组帧时
 *     `tarIndexX: e ? e.currIndexX : -1`（ItemManager.ts:20046/20120）；tips 穿戴 = EquipTipsBodyView.ts:25087
 *     的 btn0、装备包拖到已穿栏 = DragCell.ts:3449 的 putOnEquip(dataSource) —— 都不带落点；
 *     唯一显式传 tar 的是 NewItemView.ts:3950 的一键穿戴，传的正是 pType。
 *  ③ 反向它也决定客户端页签：S2C_10 的 upt 条目 u = currIndexX(2/3)，否则 tarIndexX(2/3)（ItemManager.ts:7787），
 *     RoleZhuangBeiView.onItemChange 收到 2/3 就 equipTab.selectIndexWithNotify(u-2)（RoleZhuangBeiView.ts:8566）
 *     ⇒ 穿到**非当前页**会把页签直接切走，那一页之外的装备在界面上全部消失（本 bug 的可见症状）。
 *
 * 口径：装备已在身上（bag 2/3）时留在它当前的页；否则取 equipUse；老档没有 equipUse 时用
 * `wornEquipBag`（与登录 S2C_1 items、20029=3 同源）。 */
export function equipTargetPage(p: PlayerRecord, it: { bag?: number }): number {
  const own = Number(it?.bag);
  if (own === 2 || own === 3) return own;
  const use = Number((p as PlayerRecord & { equipUse?: number }).equipUse);
  if (use === 2 || use === 3) return use;
  return wornEquipBag(p);
}

/** 某装备页的**槽位展开**装备数组（官服形状：定长 16、下标 = 槽位）。
 *
 * 空槽发 {}：protobufjs 编码成 3a 00（tag + 长度 0 的空 ItemInfo 子消息），
 * 与官服抓包逐字节同形（该样本 16 项里 15 个空槽全是 3a00）；客户端 v[5]?.tempId 因此不会取到别人的装备。
 * 同一槽位出现多件时保留第一件（官服已穿页槽位唯一，见 createplayer.WORN_BAG 注释）。
 *
 * r369 Batch 19E（P0，19A 次因）：`ViewPlayer.equipList/cpEquipList` 以前发的是**稀疏数组**
 * （`equipListOf` 只 filter+map，按存档顺序排），而官服是 16 项定长、下标 = 槽位
 * （19A §6 实测 `cpSlots=[F01000001:0,-,-,-,-,F01000022:5,...]`）。
 * 客户端 `UserModelComp.showPlayer` / `EquipCompareManager.getRoleItemInfo` 都按下标裸取
 * `cpEquipList[ZHUSHOU=0]` ⇒ 稀疏数组把胸甲当武器（v01 日志 5 次 404 `images/weapon/E01010022.png`）。
 */
export function equipSlotsOf(p: PlayerRecord, bag: number): Array<Record<string, unknown>> {
  const slots: Array<Record<string, unknown>> = Array.from({ length: EQUIP_SLOT_COUNT }, () => ({}));
  for (const info of equipListOf(p, bag)) {
    const slot = Number(info.currIndexY);
    if (!Number.isInteger(slot) || slot < 0 || slot >= EQUIP_SLOT_COUNT) continue;
    if (slots[slot].tempId) continue;
    slots[slot] = info;
  }
  return slots;
}

/** 已穿页的槽位展开（S2C_1 AuthPlayer.items / S2C_34 取武器的同一口径）。 */
export function wornEquipSlots(p: PlayerRecord): Array<Record<string, unknown>> {
  return equipSlotsOf(p, wornEquipBag(p));
}

/** SkillMsg：id 是字符串技能 id，exp/cdTime/releaseNum 客户端只做展示。 */
export function skillListOf(p: PlayerRecord) {
  return (p.skills ?? []).map((s) => ({
    id: String(s.id),
    lv: s.lv,
    // int64 字段：protobufjs verify 只接受 number/Long，字符串会被拒
    exp: 0,
    talentPoint: 0,
    // 第 285 轮：`type` 是「自动施放」标记（1=自动）。客户端 SkillManager.updateAutoSkillList 遍历
    // 快捷栏时走 checkSKillIsAuto(id)，其判据是 `skillInfo[id].type == 1`；skillInfo.type 只从登录载荷
    // skills[].type（以及 196/189 回包）写入。官服 20261124-s1 的 S2C_4 实测 10 个已学技能全是
    // `type:1`（Len=36196），而本仓库一直写 0 ⇒ autoSkillList 恒空 ⇒ 自动战斗一帧都不出手
    // （真机 r285：30 秒内只发 C2S_123/22，怪血量恒 128/128）。
    type: Number((s as { type?: number }).type ?? 1),
    cdTime: 0,
    releaseNum: 0,
  }));
}

/** 只读的 ExpResult：绝不调用 applyExp（那会改等级/经验存档）。 */
function expViewOf(p: PlayerRecord) {
  const s = statsOf(p.lv);
  // batch40：他人视角上限与 maxHpOf 完全同源（职业基础四维/装备 specificAttr/强化/名望/套装/洗练/天赋）。
  return { leveled: false, lv: p.lv, exp: p.exp, maxExp: maxExpOf(p.lv), maxHp: maxHpOf(p), maxMp: s.maxMp, fame: fameAttrOf(p), fourDim: fourDimOf(p) };
}

/**
 * ViewPlayer：别人看我的完整快照。
 * options.isLook=1 表示这次查询来自「查看」菜单（客户端用它决定是否隐藏部分页签）。
 */
export function viewPlayerOf(p: PlayerRecord, options: { isLook?: boolean } = {}) {
  const s = statsOf(p.lv);
  return {
    playerMsg: playerMsgOf(p),
    // 跨玩家可见的属性：只要成长项与战力，不发钱/物品计数
    attrs: attrsOf(expViewOf(p), { hp: p.hp ?? maxHpOf(p), mp: p.mp ?? s.maxMp, zhanli: zhanliOf(p) }),
    // bag 2 = bodyEquip1（冒险）、bag 3 = bodyEquip2（挑战）；client-hot/UserModelComp.showPlayer
    // 用 currEquipUse == bodyEquip1(2) 决定读 equipList，否则读 cpEquipList。
    // r369 Batch 19E（P0，19A 次因）：两张装备页都按**槽位展开成定长 16 项**（官服 ViewPlayer 同形）。
    //   旧实现发稀疏数组 ⇒ 客户端 cpEquipList[0] 取到的是「存档里第一件」而不是主手槽，
    //   于是把胸甲当武器（v01 日志 images/weapon/E01010022.png 404 ×5，而 E01010001 一次没请求）。
    equipList: equipSlotsOf(p, 2),
    skillList: skillListOf(p),
    cpEquipList: equipSlotsOf(p, 3),
    // r363 Batch 18D：官服 S2C_24 恒发 {20029:'3'}，新号的已穿页就是 bag=3（createplayer.WORN_BAG）。
    // 这里旧实现硬编码 2 ⇒ 别人看我时客户端读 equipList(bag 2) 是空的，模型会掉成裸模（b17c §2.5 风险点 2）。
    // 与 authPlayer 同源：equipUse=3 就发 3。
    currEquipUse: Number((p as { equipUse?: number }).equipUse) === 3 ? 3 : 2,
    masterName: '',
    iszhuzhan: 0,
    reliveTime: 0,
    skillQuick: [],
    currSkillIndex: 0,
    vTalents: [],
    cardJhCount: Object.values(p.cards ?? {}).filter((c) => c.status === 2).length,
    chenhaoSjCount: 0,
    mountHaveCount: (p.mounts ?? []).length,
    fuwenList: [],
    cardStar: 0,
    cardLv: 0,
    piFuCount: 0,
    touXiangCount: 0,
    chuanJiaBaoCount: 0,
    huanHuaCount: 0,
    // AC-011：篝火等级读真台账经典页（原恒 0；老档回填口径见 miscact.gouStateOf，core 不反向依赖 modules 故直读 store）。
    gouHuoLv: Math.max(0, Math.floor(Number((p as { gouHuo?: Record<string, { lv?: number }> }).gouHuo?.['0']?.lv) || 0)),
    xunLianYingLv: 0,
    isLook: options.isLook ? 1 : 0,
    isClone: 0,
    isCanChoose: 0,
    zhwResId: '',
    isHaveTeamWish: 0,
    addZhanli: 0,
    zhwYhlIsBig: '',
    buffIds: [],
    miJingSeason: 0,
    gmFlag: 0,
    baoShiSoltCount: 0,
    artifactSkinIds: [],
  };
}