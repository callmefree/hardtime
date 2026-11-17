// 第 77 轮：C2S_25（查看他人角色）→ S2C_25 ViewPlayer 的拼装。
//
// 客户端语义（client-hot/PlayerMenuManager.ts）：
//   lookOtherPlayer(serverId, playerId) → sendMsgCallBack(C2S_25, {strValue:serverId, strValue2:playerId})
//   回调里必须 code==0 且 resp 非空，才 showDlg(OtherRoleInfo, resp)。
// ViewPlayer 里客户端真正读的字段（grep otherPlayer\. 统计）：
//   playerMsg（11 次）、isLook、equipList、cpEquipList、currEquipUse 各 1 次
//   （OtherRoleEquipInfoUI 用 currEquipUse/weidu 在 equipList 与 cpEquipList 之间切换）。
// 其余字段按「有值就发、没有就 0」补齐，避免客户端解引用 undefined。
import { attrsOf, maxExpOf, statsOf } from './progress.ts';
import type { PlayerRecord } from './store.ts';

/** 战力：与 621 名人堂/好友列表保持同一条曲线（index.ts:1110 处的 1000 + lv*20）。 */
export function zhanliOf(p: PlayerRecord): number {
  return 1000 + p.lv * 20;
}

/** PlayerMsg：跨连接展示用的最小角色快照（不含钱/物品等私有状态）。 */
export function playerMsgOf(p: PlayerRecord) {
  const s = statsOf(p.lv);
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
    zhanli: zhanliOf(p),
    gonghuiName: p.guild?.name ?? '',
    gonghuiId: p.guild?.id ?? '',
    serverId: '1',
    mountId: p.mountShowId ?? '',
    mountLevel: p.maJiuLv ?? 0,
    equiplv: 0,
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

/** ItemInfo：客户端只认 tempId/uuid/count/currIndexX/currIndexY/isBind/itemLv/zhanli/isRandomAttr/mainAttr。 */
function itemInfoOf(it: { uuid: string; tempId: string; count: number; slot?: number; huanHEquipId?: string }) {
  return {
    tempId: it.tempId,
    uuid: it.uuid,
    count: it.count,
    currIndexX: 0,
    currIndexY: it.slot ?? 0,
    isBind: 0,
    itemLv: 1,
    zhanli: 0,
    isRandomAttr: 1,
    mainAttr: [],
    // 第 141 轮：幻化外观（客户端 HuanhuaManager._playCurrentHuanHuaEffects 读装备上的 huanHEquipId）
    huanHEquipId: it.huanHEquipId ?? '',
  };
}

/** 指定背包里的装备（bag 2 = bodyEquip1，bag 3 = bodyEquip2，见 store.ts ItemRecord）。 */
export function equipListOf(p: PlayerRecord, bag: number) {
  return p.items.filter((x) => (x.bag ?? 0) === bag).map(itemInfoOf);
}

/** SkillMsg：id 是字符串技能 id，exp/cdTime/releaseNum 客户端只做展示。 */
export function skillListOf(p: PlayerRecord) {
  return (p.skills ?? []).map((s) => ({
    id: String(s.id),
    lv: s.lv,
    // int64 字段：protobufjs verify 只接受 number/Long，字符串会被拒
    exp: 0,
    talentPoint: 0,
    type: 0,
    cdTime: 0,
    releaseNum: 0,
  }));
}

/** 只读的 ExpResult：绝不调用 applyExp（那会改等级/经验存档）。 */
function expViewOf(p: PlayerRecord) {
  const s = statsOf(p.lv);
  return { leveled: false, lv: p.lv, exp: p.exp, maxExp: maxExpOf(p.lv), maxHp: s.maxHp, maxMp: s.maxMp };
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
    attrs: attrsOf(expViewOf(p), { hp: p.hp ?? s.maxHp, mp: p.mp ?? s.maxMp, zhanli: zhanliOf(p) }),
    // bag 2 = bodyEquip1（冒险）、bag 3 = bodyEquip2（挑战）；client-hot/UserModelComp.showPlayer
    // 用 currEquipUse == bodyEquip1(2) 决定读 equipList，否则读 cpEquipList。
    equipList: equipListOf(p, 2),
    skillList: skillListOf(p),
    cpEquipList: equipListOf(p, 3),
    // 服务端不维护「当前装备页」状态，按默认冒险页（bodyEquip1 = 2）下发，与 equipList 对齐
    currEquipUse: 2,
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
    gouHuoLv: 0,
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
