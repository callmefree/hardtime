import { addDiamondSpent, addItemGain } from './core/spend.ts';
// Hardtime local server — P1 (single player, local save).
// Speaks the client's WebSocket + protobuf protocol (see docs/p1-login-flow.md).
import { WebSocketServer } from 'ws';
import { type Ctx, type SpawnPoint } from './core/types.ts';
import { resolveHandler, routerIds } from './core/router.ts';
import { type ServerDeps } from './core/deps.ts';
import { ATT } from './core/attrs.ts';
import { AI_TICK, AGGRO_MAX, AGGRO_MAX_HOSTILE, AGGRO_MIN, AGGRO_VISION, AOI_AGGRO_R, AOI_KEEP, AOI_NEAR, AOI_RING_MAX, AOI_RING_MIN, ATTACK_RANGE, CRIT_MUL, CRIT_RATE, CRIT_RATE_MONSTER, HATE_MS, MONSTER_HIT, MONSTER_SKILL, MONSTER_SPEED_WIRE, MONSTER_SPEED_WIRE_OFFICIAL, monsterAttackCdMs, PATROL_RADIUS, OFFICIAL_PACK, SPAWN_CLEARANCE, TIME_SCALE, PROVOKED_MS, MIN_PAIR_DIST } from './core/combat-consts.ts';
import { expandOfficialPack } from './core/spawn-pack.ts';
import { QUEST_VISIBLE_HALF, expandQuestClusters, parseKillDocmd, questClustersFor, type QuestTaskRow } from './core/quest-spawn.ts';
import { CellClaims, chaseCell, holdCell, patrolDelayMs, patrolStep, pickFreeCell } from './core/monster-move.ts';
import { focusStillLive, hostileAllowed } from './core/hostile-cap.ts';
import { OFFICIAL_AOI_RADIUS, OFFICIAL_POINTS, OFFICIAL_RESPAWN_SEC, OFFICIAL_SPAWNS } from './core/spawn-official.ts';
import { dedupeInstanceSpawns, dedupePointSpawns, pointCountFor } from './core/monster-class.ts';
import { dungeonBossPoints } from './core/dungeon-spawn.ts';
import { dungeonMobPlan } from './core/dungeon-mobs.ts';
import { bossSkillFor, skillTargets } from './core/monster-skill.ts';
import { registerGm } from './modules/gm/index.ts';
import { registerSocial } from './modules/social/index.ts';
import { registerMisc } from './modules/misc/index.ts';
import { registerShop } from './modules/shop/index.ts';
import { registerBlacksmith, strengthLvOf, strengthVerPayload } from './modules/blacksmith/index.ts';
import { registerSkillTalent, loginSkillList } from './modules/skill_talent/index.ts';
import { registerBagEquip, broadcastDropRemoval, pushCardItemCount, refreshStateTasks } from './modules/bag_equip/index.ts';
import { registerGuildHandlers } from './modules/guild/index.ts';
import { registerRechargeGift, fundRows } from './modules/recharge_gift/index.ts';
import { registerActivity, pushHgReady } from './modules/activity/index.ts';
import { registerTask, acceptTaskCore, autoAcceptMainlineTasks } from './modules/task/index.ts';
import { registerFubenRoom, broadcastRoom, copyViewOptsOf, fbAllocBattleKey, fbAllocStateFresh, fbPlayerOf, maybeLaunchRoom, roomPushId } from './modules/fuben_room/index.ts';
import { bossListFromBossTable, bossListOf } from './modules/fuben_room/fubenconfig.ts';
import { registerCombatScene, aoiEnabledFor, aoiRingPos, clearGuaJiInfo, clearGuaJiStop, companionCastSkill, guaJiInfoBody, monsterMsg, onMonsterDead, plotPushOnHp, pushCompanionAttrs, pushProgressTasks, resyncBossInfoIfPending } from './modules/combat_scene/index.ts';
import { dotReleaseOwner } from './modules/combat_scene/trapdotrun.ts';
// r381 Batch 19Y（P0 修复）：19X 提交 9ced3ee 误删了下面两行 import，但 tpAdd/tpList 仍在用
//   （index.ts:2588 tpList 扫陷阱、combat_scene/index.ts:2569 tpAdd 放陷阱）。实测 origin/master 上
//   施放任何带 trap 模板的技能都会抛 ReferenceError: tpAdd is not defined（111 handler 整段失效，
//   圣焰/图腾/陷阱类全废）。此处按 8bdf32a 原样恢复。
import { tpAdd, tpList } from './modules/combat_scene/trappush.ts';
import { registerAuth, clearLoginTimers, socialBroadcastOnline } from './modules/auth/index.ts';
import { registerLoginBatch, loginBatch } from './modules/shared/auth/loginbatch.ts';
import { broadcastCopyView, broadcastCopyViewAt, isCopyMap, leaveRoomInstanceOnExit, registerCopyView } from './modules/shared/fuben/copyview.ts';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { blankResp, decodeReq, encodePush, encodeResp, reqName, respName, respOnly } from './core/proto.ts';
import { P } from './core/proto-adapter.ts';
import { upgradeRow } from './modules/blacksmith/upgrade.ts';
import { allShop, getShop, purseOf, isVirtualItem, allSwShop, getSwShop, allSmShop, getSmShop } from './modules/shared/shop/shop.ts';
import { getMap, getTransfer, isDungeonMap } from './core/maps.ts';
import { parseC2S, buildS2C } from './core/frame.ts';
import { applyExp, applyLevelCaps, attrsOf, expGain, fourDimOf, fullParamAttrsOf, maxExpOf, statsOf } from './core/progress.ts';
import { mpRegenStep } from './core/mpregen.ts';
import { viewPlayerOf, zhanliOf, skillListOf, equipListOf, equipUseBags, equipLvOf as pvEquipLvOf } from './core/playerview.ts';
import { pushPlayerStyle } from './core/playerstyle.ts';
import { World, type ItemRecord, type PlayerRecord, type TaskState, type MailRecord } from './core/store.ts';
import { getEquip, isEquipId } from './modules/shared/equip/equips.ts';
import { fgEnsureInitialForge } from './modules/shared/equip/forgeinitial.ts';
import { decAggregate, decCommit, decGuardReason } from './modules/blacksmith/decompose.ts';
import {
  talentAdd, talentDefaultIndex, talentListOf, talentOpenAscriptions, talentReset,
  talentRow, talentUnlockLevel,
} from './modules/skill_talent/talent.ts';
import { skillUpPlan } from './modules/skill_talent/skillup.ts';
import {
  BANK_BAG, bankIconIds, bankPages, bankStateOf, bankTabList, clearBankPage,
  depositToBank, moveFrame, setBankState, withdrawFromBank,
} from './modules/bag_equip/bank.ts';
import { getMonster, pickMonstersBy, rollAttack, type MonsterDef } from './core/monsters.ts';
import { ts } from './core/time.ts';
import { getTask, goalOf, loadTasks, stateProgressOf, TASK_ACCEPTED, TASK_COMPLETE, TASK_PASSED } from './modules/shared/task/tasks.ts';
import { taskEnvOf } from './modules/shared/task/taskenv.ts';
import { blankCardsj } from './modules/bag_equip/cang.ts';
import {
  bindSocial, blacklistIds, buildBuilder, friendApplyIds, friendPayloadOf, onlineIds,
  pushFriendApply, takeFriendApply,
} from './modules/social/logic.ts';
import { loadBossPoints, loadTbcBossPoints } from './modules/combat_scene/boss.ts';
import {
  fcClaimFirstClear, fcQingJiaoClaim, fcQingJiaoClaimAll, fcQingJiaoList, fcYiJianQingJiaoPayload,
} from './modules/fuben_room/fubenclaim.ts';
import { lkChatTarget, lkRank, lkSearchFriends } from './modules/social/lookup.ts';
import type { LookupPlayer } from './modules/social/lookup.ts';
import {
  teApplySet, teBagItems, teBZuanExchange, teClueEcho, teClueKnown, teConstantNum, teCostRows,
  teDianJinFree, teDianJinReq, teShouChongReq,
} from './modules/tuoguan/tuoguanex.ts';
// r315：S2C_404 托管三态状态机（纯逻辑层；本文件只做接线 / 持久化 / 推送时序）
import {
  gjCapDefaultMs, gjLeftMs, gjNoteKill, gjRunOf, gjSettle, gjStart, gjState, gjStatsBody,
} from './modules/tuoguan/tuoguanstate.ts';
import {
  applicantsOf, applyToRoom, createRoom, dealApplies, disconnectFromRoom, getRoom, groupPlayers, isAllReady, isMember,
  kickFromRoom, leaveRoom, memberOf, partnerCatalog, partnerPlayers, removeRoom, removeRobotFromRoom,
  addRobotToRoom, roomPayload, setFollow, setReadyOf, setRoomDetailResolver, setPartnerPoolProvider, type RoomPlayerDetail, type RoomState,
} from './modules/shared/room/rooms.ts';
import {
  ff203Kind, ffAllocApply, ffKuafuExpPayload, ffAllocStateOf, ffFollowTarget, ffMapVerNum, ffMinRoom, ffParse342,
  ff348Plan, ffParse347, ffParse348, ffReadyTeamPayload, ffStartRoomCheck, ffSweepReward, ffZhanlingRedList,
  teamFubenStatusRowsFor,
} from './modules/fuben_room/fubenflow.ts';
import {
  mjMaxCeng, mzAdd, mzEnd, mzRemove, mzStart, mzTeamPayload, partnersPayload, setProgramIndex,
  skillYuShePayload,
} from './modules/fuben_room/fubenroom.ts';
// 第 171 轮：伙伴技能/魔核方案上场（199 / 1300）
import { psPayload, psSet } from './modules/shared/partner/partnerslot.ts';
import {
  tfbMatchCancel, tfbMatchStart, tfbProgramOf, tfbReadyMs, tfbSetProgram, tfbStatusPayload,
} from './modules/fuben_room/teamfb.ts';
import {
  boxListBody, copyViewBody, curSeason, daMiJingBody, fubenRowOf, isBigMiJingMap,
  miJingFubenIds, seasonBody, teamFubenBody,
  type ScenePeer,
} from './modules/shared/fuben/copyscene.ts';
import {
  SCENE_DROP_TTL_MS, attackersOf, sceneAddTimer, sceneCount, sceneDestroy, sceneEnsure, sceneExpireDrops,
  sceneGet, sceneKeys, sceneMonster, sceneReset,
  type MonsterState, type SceneDrop, type SceneInstance, type SceneTier,
} from './core/scene.ts';
import { rollDrops } from './core/drops.ts';
import { addGuildLog, donateDayOf, donateRowOf, guildDonate, guildInfoPayload, guildUpLv, memberBuilder, newGuild } from './modules/guild/guild.ts';
import { guildLogPayload, guildLongInfoPayload, guildLongReadyPayload, guildWarDetailPayload } from './modules/guild/guildinfo.ts';
import { cardsPayload, getCard, lvCostOf } from './modules/bag_equip/cards.ts';
// 第 226 轮 / Batch 7B：充值钱包落账与充值成功推送搬进 modules/shared/recharge/wallet.ts（零行为）。
import { setWalletPushAttrs } from './modules/shared/recharge/wallet.ts';
import { springGifts, passRows } from './modules/recharge_gift/springgift.ts';
import { signDaily, signTotal, dailyState, totalState, maxSignDay, qdDailyRows, qdTotalRows } from './modules/activity/signin.ts';
import { getBox, rollBox } from './modules/shop/boxes.ts';
import { getItem, healOf, buffHealOf } from './core/items.ts';
import { costOf, MAX_STREN_LV, STREN_PARTS, strenBonus, strenBonusSplit, suitLvOf, nextSuitThreshold } from './modules/shared/equip/strengthen.ts';
// 第 267 轮：装备参与攻防 + 面板 net_minAttack/net_maxAttack/net_defense
import { combatAttrsOf, combatStatsOf, fullCombatAttrsOf, mitigate, mitigateWithReduction, rollPlayerAttack, ryhjCritRate } from './modules/shared/combat/combatstat.ts';
import { activeBuffBonusOf, applyBuffStack, buildBuffIndex, buildSkillIndex, computeActiveBuffBonus, disperseBuffs, setBuffBonusHook, type ActiveBuffEntry, type BuffTableIndex, type SkillTableIndex } from './core/skillbuff.ts';
import { fameActive, fameAttrOf, setFameAttrHook, setTalentBonusHook, talentBonusOf } from './core/bonus.ts';
import { dgFameAttrOf } from './modules/activity/dashiguan.ts';
import { computeTalentBonus } from './modules/skill_talent/talent.ts';
import { absorbLhzqDamage } from './modules/skill_talent/lhzq.ts';
import { getMount, loadMaJiuLv } from './modules/shared/mount/mounts.ts';
import { hcCheck, hcCostIds, hcCurrencyField, hcMaxCount, hcSpend } from './modules/shop/hecheng.ts';
import { mountActivate, mountInfoPayload, mountSetRiding, mountUpgrade } from './modules/shared/mount/mountride.ts';
import { auctionInfo, auctionItemName, loadAuctionSeeds, listingInfo, type Listing } from './modules/shop/auction.ts';
import { AOI_RADIUS, mpClamp, mpJoin, mpLeave, mpRoster, mpSetEmit, mpSetKeyResolver, mpTargets, mpTargetsOf } from './core/multiplayer.ts';
// 第 189 轮 Batch-A1：世界视图与角色状态推送载荷（14/16/19/21/24/28/31/32/33/34/37）
import { wvAroundPlayer, wvAroundTrap, wvIdsMsg, wvItemsResp, wvMapChangeRes, wvMoveReq, wvParamChangeResp, wvPlayerStyle, wvPositionResp } from './modules/shared/combat/worldview.ts';
import { companionApplyHurt, companionDefenseOf, companionDefsOf, companionDir, companionPlayerPosAt, companionHasBasicAttack, companionSkillCooldownMs, companionSkillListOf, companionSkillMetasOf, companionSkillQuickOf, companionStep, COMPANION_ATTACK_OBSERVED_MS, COMPANION_COMBAT_GRACE_MS, COMPANION_FOLLOW_MS, COMPANION_SKILL_GCD_MS, spawnCompanions, type CompanionState } from './modules/shared/fuben/companions.ts';
import { chatRecipients, CHAT } from './modules/social/chat.ts';
import { chatHistKeyOf, chatHistPush, chatHistRows } from './modules/social/chathist.ts';
import { ltAppend, ltDelete, ltListPayload, ltMarkRead, ltNowSec, ltPushPayload, ltResPayload, ltThreadOf } from './modules/social/liaotian.ts';
import { roomPeers } from './modules/shared/room/roomsync.ts';
import { auctionPeers } from './modules/shop/auctionsync.ts';
import { arenaRankBody, arenaRankOfficialBody, arenaRankPeers } from './modules/arena/arenarank.ts';
import { rechainGuilds, sanitizeLegacyGuilds, registerGuild, findGuild, allGuilds, dropGuild, guildPeers, guildListBody, applyToGuild, cancelApply, approveIntoGuild, quitGuild } from './modules/guild/guildsync.ts';
import { gsCreateGate, gsGradePayload, gsGradePlan, gsInviteAnswer, gsOneKeyPick, gsOneKeyThresholdOf, gsNameCheck, gsSkillKnown, gsSkillUpPayload, gsSkillUpgradePlan } from './modules/guild/guildskill.ts';
import { setChallenge, takeChallenge, peekChallenge, pvpPreviewWin, pvpScoreOf, resolveDuel, challengeLogFor, arenaStatusFor, shengyaFor, claimMilestone, claimShengya, buyChallenge, arenaRewardList, duelArchiveOf, pvpSignUp } from './modules/arena/arenapvp.ts';
import {
  gwAccPayload, gwActivityPayload, gwAssignLane, gwAutoAllocate, gwBattleFieldPayload, gwBattleLogPayload,
  gwBoxPayload, gwChallenge, gwCombatLogListOf, gwCrossRankPayload, gwDatePayload, gwEmptyState, gwFightResultPayload,
  gwGuildRankPayload, gwJoinPayload, gwLaneSlots, gwLeaderArrayPayload, gwMaybeStartBattle, gwOpenBox,
  gwPartnersPayload, gwPlayerArrayPayload, gwRankOfScore, gwRankPayload, gwRemoveFromTeam, gwResultPayload,
  gwRoster, gwServerPayload, gwSetTeamSlot, gwSign, gwStateOf, gwTeamsOf, gwTick, gwUnassignLane,
} from './modules/guild/guildwar.ts';
import {
  ga1119Apply, ga1123Apply, ga1123Resp, ga187Check, ga187NormalizeReq, ga187Resp,
} from './modules/guild/guildact.ts';
import {
  motaActivityPayload, motaBossPayload, motaBroadcastPayload, motaEmptyState, motaKillRankPayload,
  motaApply, motaApplyIds, motaMemberView, motaPlayerInfoPayload, motaPosPayload, motaSettlePayload,
  motaSign, motaStateOf, motaTargetPayload, motaTeamPayload, motaTick, motaNoticePayload,
  MOTA_NOTICE_JOIN_OK, MOTA_NOTICE_JOIN_REJECT, MOTA_NOTICE_JOIN_REMOVE, MOTA_NOTICE_REMIND, MOTA_NOTICE_SIGN_OPEN,
  MOTA_REST, MOTA_SIGN, MOTA_MATCH, motaRankOf, motaPromotePayload, type MotaState,
  isMoTaMap, motaPreHurtAdd, motaPreHurtPayload, motaPreHurtTouch, mtGateFubenMapId,
} from './modules/shared/guild/mota.ts';
import { motaHarmGuildRankPayload, motaHarmPlayerRankPayload } from './modules/guild/guildmotarank.ts';
// 第 170 轮：木桩伤害统计 1080（MzHarmInfo，复用 fubenroom 的木桩队态）
import { mzStatPayload, vocationSkillIds, vocationSkillUnlocks } from './modules/fuben_room/mzstat.ts';
import { pmAlipayClub825, pmCrossLogin41, pmHwPaySign822, pmRechargeOrder474, pmSpringBigPrize739, pmWxClub775, pmWxSignature821 } from './modules/shared/recharge/paymisc.ts';
import { RC_GIFT_VER, rcApply, rcClaimSlot, rcGiftBuy, rcGiftListPayload, rcSignClaim, rcSignPayload, rcStateOf, rcTotalClaim, rcTotalPayload } from './modules/shared/recharge/recharge.ts';
// 第 145 轮：帮派 Boss 伤害榜/战报/详情（276 / 281，275 复用同一合成器）+ 活动小游戏与广告回执
import { gbAccBody, gbLogBody, gbMapIdOf, gbRankBody } from './modules/guild/guildbossharm.ts';
import { gbAddDamage, gbAward, gbBox, gbDamage, gbEnterGate, gbFund, gbJx, gbListBody, gbMapState, gbReset, gbRowOfMap, gbRungsUnlocked, gbSummon } from './modules/guild/guildboss.ts';
import { actFubenSpawns, isActFuBen } from './modules/shared/activity/actfuben.ts';
// 第 260 轮：主线剧情战斗（jq1001 诺克蒂丝）——血线对白纯函数 + 剧本刷怪点
import { PLOT_MAP, PLOT_SCRIPT, plotBossOf, plotCrossed, plotSpawns } from './modules/shared/task/plot.ts';
// 第 261 轮：TBC 阵亡面板（1501/1502 活动副本、1791/1792 世界 Boss），见 server/src/tbcrelive.ts
import { TB_RELIVE_IDS, tbReliveBody, tbReliveKindOf } from './modules/tbc/tbcrelive.ts';
// 第 262 轮：弹珠小游戏 1852/1853 真账本（TanTanView 的抽奖 + 累计档），见 server/src/tantan.ts
import { tanBody, tanDrawApply, tanDrawPlan, tanLJClaim, tanReset, tanSetSum } from './modules/shared/activity/tantan.ts';
// 第 264 轮：源晶累充礼包（1446/1447 十一活动 ElevenGift3Data、1864/1865 愚人节 AprilFoolsYuanJingData）。
import { yjClaim, yjReset, yjSnapshot, yjTaskRowOf } from './modules/shared/recharge/yuanjing.ts';
// 第 263 轮：TBC 传送门（S2C_1503）+ 542 采集完成召唤首领，见 server/src/tbcgate.ts
import { collectExists, gateForMap, gateSpawn, isGateCollect } from './modules/tbc/tbcgate.ts';
import { adFinished, adPlayStatus, fishFinish, fishStart, guiNaFinish, guiNaStart } from './modules/shared/activity/actplay.ts';
import { adClaim, adRemaining, adRowsForLevel } from './modules/shared/activity/adlw.ts';
import { guildMoTaLogPayload } from './modules/guild/guildmotamore.ts';
import { glSceneOfMap } from './modules/guild/guildlong.ts';
import { scaleGoldMoney, scaleGold } from './core/rates.ts';
import { grantKindOf } from './core/grant.ts';
import {
  ultBossInfoPayload, ultBuffPayload, ultBuffRecordPayload, ultBuffUp, ultClaim, ultLeftMs,
  ultRankPayload, ultReady, ultRoomListPayload, ultSkillProgram,
} from './modules/guild/guildult.ts';
import {
  zlClaim, zlHunStarUp, zlHunUp, zlInfoPayload, zlLoginCardsj, zlPayload, zlRewards,
  zlShengHua, zlSjListPayload, zlSkillInfoPayload, zlSkillSlotsPayload, zlSkillUp, zlSkillWear,
  zlWuHunUp,
} from './modules/skill_talent/zhanlu.ts';
import {
  xtApplyUp, xtAttrsPayload, xtCanReset, xtInitPayload, xtLitCount, xtMaxLv, xtPlanUp,
  xtResetCost, xtResetPayload, xtUpPayload,
} from './modules/skill_talent/xingtu.ts';
import {
  scClaim, scGrant, scLoginRows, scMenuVersion, scRewards, scStarLvOf, scStatsPayload,
  scTalentPayload, scTaskPayload, scUpgradeStar,
} from './modules/skill_talent/sandclock.ts';
import {
  dmjAchClaim, dmjAchPayload, dmjAddClear, dmjBossInfoPayload, dmjBossRows, dmjKillPayload,
  dmjLootPayload, dmjParseRewards, dmjPassPayload, dmjRankPayload, dmjReadyMs, dmjWeekPayload,
} from './modules/fuben_room/damijing.ts';
// 第 159 轮：幻境副本 HuanJingFubenView 950 / 951 面板
import { hjFloorOf, hjMonsterPayload, hjRows } from './modules/fuben_room/huanjing.ts';
import { hjBoxClaim, hjChallengeRow, hjRankPayload, tfClaim, tfShouTongRows } from './modules/shared/activity/hjx.ts';
// 第 167 轮：托管加时间 TuoGuan 410/412 + 一键助手 yiJianZhuShou 1771/1772/413
import { tgClaim, tgKillNote, tgPayload, tgRowOf, tgRows, tgTaskBody } from './modules/tuoguan/tuoguan.ts';
import { zsClaim, zsPayload, zsPreviewPayload } from './modules/social/zhushou.ts';
// 第 168 轮：副本奖励 FubenReward 半族（331 团本额外奖励面板 / 332 领取 / 318 结算面板）
import { fwClaimKey, fwClaimed, fwDay, fwIsTeamMap, fwMarkClaimed, fwOtherRewardPayload, fwRewardItems, fwSettlePayload } from './modules/fuben_room/fubenewai.ts';
// 第 189 轮 Batch-A5：副本战利品分配 / 帮派 Boss 结算 / 团本大厅的纯 S2C 推送构造器（见 server/src/fubenpush.ts）
import {
  fpAllocView, fpAllocationLog, fpAllocationRst, fpAllocationItem, fpAllocationRewards,
  fpHeroDWLoot, fpGuildBossEnd, fpCopyMapSettle, fpRoom, fpTeamFubenStatus,
  fpIsGuildBossMap,
} from './modules/fuben_room/fubenpush.ts';
// 第 189 轮 Batch-A7：篝火增量 / 魔塔踢人 / 战场公告 / 幻境结算 / 活动关闭 / 副本计时 / 回归任务（见 server/src/actpush7.ts）
import {
  a7GouLootPayload, a7GouExpPayload, a7MotaKickPayload, a7BfNoticePayload, a7BfMatchEndPayload,
  a7HjSettleRowPayload, a7ActivityClosedPayload, a7ActivityClosedGate,
  a7ActivityWindow, a7GuildLongPopPayload,
} from './modules/shared/activity/actpush7.ts';
// 第 192 轮：副本次数（FubenConfig.freeTimes + GM 授予；登录 fbFreeEnterCount / S2C_315 / C2S_209 消费）
import { fbFreeConsume, fbFreeGate, fbFreeGrant, fbFreeRows } from './modules/shared/fuben/fbfree.ts';
import { rpBody } from './modules/activity/redpoint.ts';
// 第 193 轮：声望（MonsterData.shengWang 击杀掉落 + ShengWangData 等级阈值；登录 shengWangLv / S2C_225）
import { swAdd, swApplyKill, swPointsOf, swReset, swRows } from './modules/gm/shengwang.ts';
// 第 194 轮 M1-a：31 陷阱台账 / 120 技能 CD 台账 / 429 猎人补给横幅
import { scOnCast, scRemaining, scReset, scSet } from './modules/skill_talent/skillcd.ts';
import { htBanner } from './modules/activity/hunter.ts';
// 第 169 轮：战团 ZhanTuan 族（1561 角色列表 / 1562 卡片加成 / 1563 领卡 / 1564 机器人任务 / 1565 领任务）
import { ztClaimCard, ztClaimTask, ztJiachengPayload, ztRewardPayload, ztRoleListPayload, ztSummary } from './modules/guild/zhantuan.ts';
import {
  hhApply,
  hhClaimBox,
  hhInfoPayload,
  hhRenamePlan,
  hhSavePlan,
  hhUnlock,
} from './modules/bag_equip/huanhua.ts';
// 第 143 轮：全身幻化 WholeHuanHua 族（697 / 698 / 700 + 699 实化）
import { qsRowById, qsUnlock, qsUse, qsCancel, qsUseCost } from './modules/bag_equip/qshuanhua.ts';
import { actFundPayload, actIntPayload, actPayload } from './modules/shared/activity/activities.ts';
import {
  hgCJDrawPayload,
  hgCJExchangeWindow,
  hgCJRewardItemsPayload,
  hgDhApply,
  hgDhCurrency,
  hgDrawPayload,
  hgGiftClaim,
  hgGiftPayload,
  hgInvitePayload,
  hgNewYearPayload,
  hgSeverListPayload,
  hgStartType,
  hgStatePayload,
} from './modules/shared/activity/returnactivity.ts';
import { zqClaim, zqPassBuy, zqPassClaim, zqPassPayload, zqReset, zqSignPayload, zqtClaim, zqtGiftBuy, zqtGiftList, zqtHydTick, zqtOnKill, zqtPanel, zqtReset } from './modules/shared/activity/zhanqian.ts';
// 第208轮：半周年任务 1887/1888/1889（HalfYearTaskData 54 行真配置 + 事件台账）
import { hytAdd, hytClaim, hytHydTick, hytOnAdvert, hytOnCopy, hytOnCost, hytOnGet, hytOnKill, hytOnSign, hytPanel, hytReadyRows, hytReset, hytRow } from './modules/shared/task/hytask.ts';
// 第209轮：回归活动 HuiGui 任务 1351 + 签到 1332/1333 + 领取 1335（HuiGuiActRWData 162 行真配置）
import { hgAdd, hgClaim, hgHydTick, hgLoginPanel, hgOnCopy, hgPanel, hgSign, hgSignPanel, parseAwards } from './modules/shared/activity/hgact.ts';
// 第210轮：宝石系统 1961–1977（BaoShi* 14 张表；HOT-only，旧表全部空 ack）
import { bsActivate, bsDuoForceUnlock, bsDuoPanel, bsDuoRemold, bsDuoRemoldSave, bsDuoUnlock, bsDuoUpgrade, bsGemRefine, bsGrant, bsInlay, bsPanel, bsPartActivate, bsPartRoll, bsPartSave, bsRemove, bsSlotOfGem } from './modules/shared/equip/baoshi.ts';
import { fsBody, fsDie, fsHit, fsReset } from './modules/fuben_room/fubenstat.ts';
import { alipayActivitiesPayload, alipayPcRewardPayload, dxActivitiesPayload, wxActivitiesPayload } from './modules/activity/platformactivities.ts';
import { adReceiptPayload, alipayClaim, alipayPcClaim, dxDesktopClaim, wxClubClaim, wxInviteBind, zunxiangPayload as zunxiangListPayload } from './modules/shop/platad.ts';
import { dspAwardsOf, dspBindInvite, dspChooseVocation, dspDaoshiClaim, dspDaoshiPayload, dspDaoshiProgressPushes, dspDaoshiRowPayload, dspFuliClaim, dspFuliPayload, dspInviteCode, dspInviteCodeValid, dspInvitePayload, dspInvitedCountOf, dspResolveCode } from './modules/shared/misc/fwdsp.ts';
import { prizeIdPayload, zhuanPanPayload, zhuanPanResetPayload } from './modules/activity/springprize.ts';
import { dreamPanelPayload, qqAwardPayload, qqWanKaPayload, sanduanPayload } from './modules/gm/mainmanager.ts';
import { corraActivatePayload, corraCarryPayload, corraListPayload } from './modules/activity/qqhall.ts';
import { afBody, afDrawApply, afDrawPlan, afLeijiClaim, afReset, afStarApply, afStarPlan, afStateOf } from './modules/activity/aprilfools.ts';
import { xunBaoPayload as elevenXunBaoPayload } from './modules/activity/elevenxunbao.ts';
// 第 147 轮：国庆活动 Eleven 族 1432 / 1434 / 1435 / 1437 / 1439（HOT-only 动作帧 + payload）
import {
  elevenFundPayload,
  elevenGiftAckPayload,
  elevenPassRewardPayload,
  elevenSignedRewardPayload,
} from './modules/activity/elevenactivity.ts';
// 第 148 轮：元旦/新春活动族 672/673/675/676/666/1666/995（面板 + 领取 + 购买回执，见 server/src/newyearactivity.ts）
import {
  nyClaim,
  nyCoinId,
  nyFishBuy,
  nyFishCostIds,
  nyFishValid,
  nyFuwenPayload,
  nyPanelPayload,
} from './modules/recharge_gift/newyearactivity.ts';
// 第 149 轮：愚人节活动剩余族 902/904/906/908/911/1862/1863/1865（只读回执，见 server/src/aprilremain.ts）
import {
  afSignedStrs,
  afPassStrs,
  afGiftAck,
  afExchangeValid,
  afExchangeBuy,
  afExchangeCoinId,
  afEggsDraw,
  afEggsRecord,
  afYuanJingGift,
} from './modules/shared/activity/aprilremain.ts';
import { dgMingWangList } from './modules/activity/dashiguan.ts';
import { qdClaim, qdInfoPayload } from './modules/activity/qiriqiandao.ts';
// 第 154 轮：SMshopInfo 商店信息族 228/994/2031 + QDInfo 2131
import { payload228, payload994, payload2031, fuwenRedPayload } from './modules/shop/smshopinfo.ts';
import { zlShopApply } from './modules/shop/zhanlingshop.ts';
import { npcStatusPayload } from './modules/fuben_room/fubennpc.ts';
// 第 155 轮：职业基金 CareerStation 931/932 + 累充 LeiChong 1091/1092/1093
import { cfEndNotice, cfInfoPayload, cfClaim, cfReset } from './modules/shared/recharge/careerfund.ts';
import { lcInfoPayload, lcClaimDay, lcClaimSum } from './modules/shop/leichong.ts';
// 第 156/183 轮：神器 ShenQi 族（纯 HOT）。第 183 轮补器灵穿戴/合成/继承/分解/锁定/天赋点。
import { sqInfoPayload, sqOperate, sqTalentReset, sqTalentUpgrade, sqCorePayload, sqPifuPayload,
  sqCoreEquip, sqCoreLock, sqCoreDecompose, sqHeCheng, sqJiCheng, sqTalentPointPayload,
  sqCoreNewPayload, sqSlotList } from './modules/bag_equip/shenqi.ts';
// 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（纯 HOT）
import { shoutongPayload, haiWaiStatusOf, haiWaiEnsure, haiWaiClaim } from './modules/activity/haiwaiactive.ts';
import {
  lzAcceptRows, lzCoinPayload, lzFishShopPayload,
  lzInfoPayload, lzIntStrRows, lzShopRows,
} from './modules/tbc/tbclunzhi.ts';
// 第 162 轮：轮制小游戏（1663/1664/1669/1670 无 resp 类型）+ 公会旗帜（284/285）
import {
  lmFishStatus, lmFishStart, lmFishFinish, lmGuiNaStatus, lmGuiNaStart,
  lmGuiNaFinish, lmFlagValidate,
} from './modules/tbc/tbcminigame.ts';
import {
  zhBind, zhBindPayload, zhClaim, zhInfoPayload, zhReward,
} from './modules/shared/activity/zhaohui.ts';
import { springPeakTaskClaim, springRankPayload } from './modules/activity/springpeak.ts';
import { sfAccepttask, sfCjbCostOf, sfCjbResp, sfCjbUnlock, sfDonateApply, sfDonateQuote, sfExchangeApply, sfExchangeCurrency, sfGiftClaim756, sfGrantKind, sfNewYearInfo, sfQuestList757, sfRechargeOf } from './modules/shared/activity/springfest.ts';
import { hyAddHyd, hyAddTask, hyClaim, hyPanel } from './modules/shared/activity/springdaily.ts';
// 第 290 轮（Slice 5）：每日任务（TaskData.type=3）台账，独立于 p.tasks，见 server/src/dailytask.ts。
import { dailyClaim, dailyOnEvent, dailyOnKill } from './modules/shared/task/dailytask.ts';
// 第 195 轮：追赶助力 2061–2064（TbJiaSuTaskData 35 行 + TbMeiRiGiftData 7 档，仅 HOT 有 resp）
import { zgClaim, zgClaimGift, zgOnKill, zgOnSignin, zgPanel, zgReset, zgVisible } from './modules/shared/activity/zgzl.ts';
// 第 188 轮：战令（活跃度战令）426 面板 / 427 领取 / 430 买活跃度
import {
  zlAddPoints as zhanLingAddPoints, zlApplyBuy as zhanLingApplyBuy, zlBuyCheck as zhanLingBuyCheck,
  zlClaim as zhanLingClaim,
} from './modules/recharge_gift/zhanling.ts';

import { springHarmBody, springPeakGiftGrant, springPeakGiftPayload } from './modules/activity/springharm.ts';
// 第 175 轮：名人堂 Hof 621 / 622 / 624
import { hofClaim, hofInfoPayload, hofPayload, hofViewPayload } from './modules/social/hof.ts';
// 第 182 轮：技能方案（SkillOrderData typeValue=2 / Custom）切换 196 + 改名 198 + 登录 skillTalentSet
import { spRename, spSelect, spTalentSet } from './modules/skill_talent/skillpreset.ts';
// 第 176 轮：限时礼包 TimeGift 601 / 602 / 603 / 604
import { tgLoginPayloads, tgNormalPayload, tgSpecialPayload, tgVotClaim, tgVotInfo, tgVotRowFor } from './modules/recharge_gift/timegift.ts';
import { xbAction, xbInfoPayload, xbLoginPayloads } from './modules/gm/xbtrain.ts';
// 第 178 轮：装备升星 71 / 符文属性统计 990 / 集结远征开放态 1461（三个号都只在热更表里）
import { attrStatPayload } from './modules/gm/attrstat.ts';
import { jhzPayload } from './modules/activity/jiheyuanzheng.ts';
import { STAR_MAX, starCostOf, starNext } from './modules/gm/starup.ts';
import {
  advClaimPayload,
  dailyClaimPayload,
  dailyPayload,
  dailyWeekPayload,
  giftBuyPayload,
  giftListPayload,
  passBuyPayload,
  passClaimPayload,
  passPayload,
  signAllPayload,
  signClaimPayload,
  signPayload,
  zunBuyPayload,
  zunxiangPayload,
} from './modules/shared/activity/wyhd.ts';
import { missRewardsPayload, updateTreasurePayload } from './modules/shop/treasure.ts';
import { jinTieListPayload, myJinTieListPayload, jtInfoPayload, jtRowOf, jtSend } from './modules/guild/guildjintie.ts';
import { introPayload, loginPushes, markConfirm, panelPush } from './modules/skill_talent/jobskin.ts';
// 第 189 轮 Batch-A6：活动/充值方向纯 S2C（1575/1580/1584/1586 已接；475/478/479/1612/1703/1761/1864/1889/1908 只留构造器不接假事件）
import {
  apShouChongLogin,
  apWyhdOpenPush,
  apWyhdAdvSnapshot,
  apWyhdAdvRowPush,
  apWyhdDailyRedPush,
} from './modules/shared/activity/actpush.ts';
import { tbcGuiNaRankPayload } from './modules/tbc/tbcrank.ts';
// 第 160 轮：轮制活动 XunHuan 非 TBC 族（651/652/662/665 + 653-661/667/668 推送）。
// 注意：lzInfoPayload / lzGuiNaPayload / lzFishCountPayload 在 tbclunzhi.ts（第 151 轮 TBC 换皮）里已有同名导出，这里必须用别名避免重复声明（node 语法检查查不出，只有真启动才报 SyntaxError）。
import {
  lzClaim, lzFishCountPayload as lzXhFishCount, lzFishShopList,
  lzGuiNaPayload as lzXhGuiNa, lzInfoPayload as lzhPanelPayload, lzLoginTaskPushes,
} from './modules/activity/lunzhi.ts';
import {
  gmBuildCtx, gmCancelSign, gmClaimHof, gmHofPayload, gmInfoPayload, gmMonthActive, gmMonthMapId,
  gmPlayerRankPayload, gmRankPayload, gmSchedulePayload, gmSeasons, gmSeasonListPayload, gmSign,
  gmSignupPlayersPayload, gmSkillsPayload, gmWeekMapId,
} from './modules/guild/guildmine.ts';
import { gmBattleLogPayload, gmEndPayload } from './modules/guild/guildminehex.ts';
import {
  hexAction,
  hexBattleStart,
  hexChangeSkill,
  hexCommonInfoPayload,
  hexMapInfoPayload,
  hexMarkListPayload,
  hexMarkOp,
  hexSelectSkill,
  hexSkillPayload,
} from './modules/hex/hexfield.ts';
import {
  hexBattleLogPayload,
  hexBuzhenSave,
  hexMoveStart,
  hexPartnersPayload,
  hexSpeedUp,
} from './modules/hex/hexmove.ts';
import {
  hexArrivalPayload,
  hexBombPayload,
  hexBuildingPayload,
  hexDamagedBuildingPayload,
  hexEnterFrames,
  hexLeavePayload,
  hexLogPayload,
  hexMarqueePayload,
  hexPlayerInfoPayload,
} from './modules/hex/hexpush.ts';
import {
  WG_TYPES, wgAllPayloads, wgPayload, wgStateOf, wgUnlockPlan, wgUnlockApply,
  wgWear, wgUpgradePlan, wgUpgradeApply, wgUnequip,
} from './modules/bag_equip/waiguan.ts';
import { acBattleStartPayload, acResultPayload, acOwnResult, acQuickChallenge, acLogPayload, acReplayPayload, acClaimReward, acParseRewards, acTakePending } from './modules/arena/arenacross.ts';
import { clCombatLogListOf } from './modules/shared/combat/combatlog.ts';
import {
  ybApply, ybPartnersPayload, ybRankPayload,
  ybRecruitPayload, ybReRegAll, ybStateOf,
} from './modules/skill_talent/yongbing.ts';
import {
  shengHenInfo,
  shengHenLevelOf,
  shengHenResetCost,
  shengHenResetRefund,
  shengHenResetUnlockLv,
  shengHenUpCost,
} from './modules/bag_equip/shenghen.ts';
import {
  hzAdCap, hzCheckSubmit, hzCostOf, hzFinishLimit, hzFindSlot, hzInfoPayload, hzItemInfos,
  hzNeedOf, hzRegen, hzRewardOf, hzState, hzStr3Of,
} from './modules/blacksmith/huozhan.ts';
import {
  fwActivate, fwBreak, fwDraw, fwEnable, fwInfoOf, fwInfoPayload, fwListPayload, fwRankUp, fwRow, fwStateOf, fwUpgrade,
} from './modules/bag_equip/fuwen.ts';
import {
  KR_MAP, krBagPayload, krBuy, krBuyInfo, krChallenge, krClaim, krCombatLogOf, krDefenseOf, krFightPayload,
  krHarvestIds, krHarvestPayload, krInfoPayload, krKick, krLogPayload, krNeighbors,
  krPartnerPayload, krPreviewPayload, krReplayRankOf, krSetDefense, krSetTeam, krSpotOfPlayer, krSpots,
  krStamina, krTakeItems, krTeamOf,
} from './modules/misc/kaorou.ts';
import {
  rkCurrentId,
  rkGiftClaim,
  rkGiftPayload,
  rkHdClosePayload,
  rkHdState,
  rkInfoPayload,
  rkNoticePayload,
  rkPeakState,
  rkTabList,
  rkTaskClaim,
} from './modules/social/rank.ts';
import {
  hjyActStatePayload,
  hjyDrawCost,
  hjyEggAdd,
  hjyEggClaim,
  hjyEggClaimCommit,
  hjyEggCollectPayload,
  hjyEggDraw,
  hjyExchangeBuy,
  hjyExchangeCommit,
  hjyExchangePayload,
  hjyGiftBuyPayload,
  hjyGiftPayload,
  hjyGoldPayload,
  hjyRankPayload,
  hjyShopBuyPayload,
  hjyShopPayload,
  hjySignedPayload,
  hjySignedRewardPayload,
  hjyTaskClaimPayload,
  hjyTokenItem,
} from './modules/misc/herojiyuan.ts';
import {
  fateActStatePayload, fateGiftBuy, fateGiftPayload, fateMibaoOpen, fateMibaoPayload, fateMibaoPick,
  fateMibaoReset, fateQipanDice, fateQipanMove, fateQipanPayload, fateQipanSurprise, fateShopBuy,
  fateShopPayload, fateSigninClaim, fateSigninPayload, fateTaskClaim, fateTaskPayload, fateTaskPush, fateTaskPushes,
} from './modules/shared/activity/fate.ts';
import {
  tbCostItems, tbDonate, tbGiftClaim, tbGiftPayload, tbOpenPayload, tbPanelPayload, tbRankClaim,
  tbRankPayload, tbSignAwardClaim, tbSignClaim, tbSignPayload, tbTaskClaim, tbZhanlingClaim,
} from './modules/fuben_room/tuanben.ts';
import {
  tbcExchangeBuy, tbcExchangePayload, tbcGiftBuy, tbcGiftPayload, tbcNianDonate, tbcNianEnter,
  tbcNianPayload, tbcPassBuy, tbcPassClaim, tbcPassPayload, tbcRankPayload, tbcSignClaim,
  tbcSignPayload,
} from './modules/tbc/tbc.ts';
import {
  smbzCoinId, smbzExchangeBuy, smbzExchangePayload, smbzGiftClaim, smbzGiftPayload,
  smbzOpenPayload, smbzSignClaim, smbzSignPayload, smbzVerListPayload, smbzVerPayload,
} from './modules/shop/smbz.ts';
import {
  mtClaimFavor, mtCoinId, mtDraw, mtDrawAwardClaim, mtDrawCost, mtDrawPayload, mtEnterGame,
  mtExchangeBuy, mtExchangePayload, mtFavorRank, mtFindClue, mtFinishGame, mtGift3Claim, mtGift3Payload,
  mtGiftBuy, mtGiftPayload, mtGiveFavor, mtHgdPayload, mtOpenPayload, mtPassClaim, mtPassPayload,
  mtSearchPayload, mtSignClaim, mtSignPayload, mtSmallGamePayload, mtTaskClaim, mtTaskOne, mtTaskPayload,
  mtUnlockRole, mtVerPayload, mtVitalityBuy, mtVitalityCost,
} from './modules/shared/activity/mt.ts';
import {
  labourEndMs, labourExchangeBuy, labourExchangePayload, labourFuId, labourGift3Claim, labourGift3Payload,
  labourGiftBuy, labourGiftPayload, labourHydBuy, labourPassClaim, labourPassPayload, labourSign,
  labourSignedPayload, labourXunBaoCost, labourXunBaoDraw, labourXunBaoPayload,
} from './modules/activity/labourday.ts';
import {
  xsBigPrizePayload, xsChooseBigPrize, xsClaimTask, xsEndMs, xsExchangeBuy, xsExchangePayload,
  xsFlip, xsFlipCost, xsGiftClaim, xsGiftPayload, xsOpenPayload, xsPrizePayload, xsResetRound,
  xsSign, xsSignedPayload, xsTaskPayload, xsTaskRedPayload,
} from './modules/task/xinshou.ts';
import {
  hyCangPinTaskPayload, hyChooseBig, hyExchangeBuy, hyExchangePayload, hyFlip, hyFlipCost,
  hyGiftClaim, hyGiftPayload, hyOpenPayload, hyPassClaim, hyPassPayload, hyPrizeListPayload,
  hyQdPayload, hyResetRound, hySign, hyZhuanPayload,
} from './modules/activity/halfyear.ts';
import {
  hcBlankInfo, hcClaim, hcDraw, hcInfoPayload,
} from './modules/activity/halfyearcangpin.ts';
import {
  csApplyReset,
  csCanAfford,
  csLvUpPlan,
  csOpenLv,
  csPay,
  csRefundMoney,
  csResetCost,
  csResetPreview,
  csResetUnlockLv,
  csStarUpPlan,
  csState,
} from './modules/blacksmith/chenshan.ts';
import { xyCanAfford, xyInfo, xyLvPlan, xyRankPlan, xyState } from './modules/activity/xunlianying.ts';
import {
  mbActivate, mbAttrsPayload, mbClear, mbCuiShengItem, mbCuiShengPayload, mbFangAnPayload, mbRename, mbSchemePayload,
  mbSetSlot, mbSetUse, mbSlotOf, mbUpgrade,
} from './modules/shop/magicbox.ts';
import {
  sjGiftBuy, sjGiftPayload, sjInfoPayload, sjJoin, sjRankPayload, wb1781Notice,
  wbBuyApply, wbBuyCost, wbChallenge, wbInfoPayload, wbListPayload, wbLogPayload,
  wbOpenRow, wbRankPayload, wbRedPayload, wbTeamPayload, wbTicketId,
} from './modules/shared/combat/worldboss.ts';
import {
  bfCancel, bfClaimTask, bfCloseMatch, bfHonorPayload, bfInfoPayload, bfJunXianPayload,
  bfJunXianRewardPayload, bfKillFlagPayload, bfLogPayload, bfMatchPayload, bfPartnersPayload,
  bfRankPayload, bfReady, bfSetTeam, bfSettleOne, bfSign, bfSignedIds, bfStatePayload,
  bfTaskPayload, bfTeamPayload,
} from './modules/shared/activity/battlefront.ts';
import {
  mhClaimPre, mhCleanPayload, mhMotaPayload, mhPreOnePayload, mhPrePayload, mhWordBossPayload,
} from './modules/shared/misc/mainuihand.ts';
import {
  bfBattleDataPayload, bfEnterScene, bfKillPayload, bfPosEntry, bfPosPayload,
  bfSceneActorOf, bfSceneKeyOf, bfSceneMove, bfSceneSa, bfStrongholdPayload,
} from './modules/shared/activity/bfscene.ts';
import {
  hjEnter, hjHarvest, hjInfoPayload, hjIsSceneMap, hjMapName, hjPlayerMap, hjPosPayload, hjPowerPayload,
  hjOpenNow, hjSceneLeft, hjSetScene, hjTaskClaim, hjTaskOnePayload, hjTaskPayload, hjTasks, hjTeamDrop,
  hjTeamJoin, hjTeamOf, hjXianPayload,
  hjToggleGuildAtt,
} from './modules/fuben_room/hjzc.ts';
import {
  PK_MAX_HJ, PK_MAX_WB, PK_SCENE_HJ, PK_SCENE_WB, PK_WB_KEY,
  pkHjKey, pkJoin, pkRemove, pkRosterPayload, pkTeamPayload, pkUseProgram, pkUsedPayload,
} from './modules/skill_talent/partner.ts';
import { asProgram, asSignUp, asUsedPayload } from './modules/arena/arenasignup.ts';
// 第 189 轮 Batch-A4：纯 S2C 推送批（红点/器灵/大厅/圣痕/名人堂/春节版本号）
// 第 189 轮 Batch-C3：组队招募收藏 / HJZC 伙伴方案 / 篝火 / 冒险任务 / 打断采集 纯逻辑
import { bcParse, gouExpPayload, gouLootPayload, gouParseUpgrade, gouPayload, gouSkillPayload, gouStateOf, gouUpgrade, hjParseJoin, hjParseProgram, hjValidMap, mxAwardList, mxClaim, mxConfigRows, mxBuLuoConfigRows, mxSnapshotPayload, mxStateOf, mxTaskPayload, trIsCollected, trParse, trPayload, trRosterSize, trSetCollect } from './modules/shared/activity/miscact.ts';
// 第 189 轮 Batch-B1：13 个 C2S 缺口号的纯逻辑（归一化 / 校验 / 载荷形状 / 表访问）
import { gmParseCommand, gmCommandAllow, gmKnownCommands, gmAllowed, gmEquipTabValid, gmNameCheck, gmNameTypeValid, gmGiftCodeCheck, gmFeedbackCheck, gmFeedbackTypeValid, gmLockToggleReq, gmMoveParse, gmMoveApply, gmCardCollectState, gmDecomposeItems, gmDeathSnapshot, gmAuctionServerIds, gmBossStatus, gmSweepCheck } from './modules/shared/misc/gmisc.ts';
// 第 189 轮 Batch-A2：15 个角色状态 / 技能状态构造器（本轮接 46/72/86/90/113）
import { csAttrStatistics, csCardAttrEntries, csCardItemList, csCardSj, csEyePets, csReleaseCondSkill, csStrengthVerList } from './modules/gm/charstate.ts';
// 21G：玩家召唤物（术士 5 技能）——纯逻辑/表读取在模块里，实体与帧留在本文件（覆盖率门禁口径）。
import { rollSummonHit, spawnSummon, summonDir, summonSpecOf, summonStep, summonStepPoints, type SummonState } from './modules/combat_scene/summon.ts';
// 第 189 轮 Batch-A3：13 个「客户端有消费者但服务端不发」的 S2C 缺口载荷构造器
import { ssBossRefresh, ssChatDelete, ssFriendApplyOf, ssFriendChatHistory, ssGuildBossRefresh, ssGuildInvitesOf, ssGuildJoinResult, ssGuildPostSignal, ssGuaJiLog, ssGuaJiStatistics, ssMemberRankChange, ssTvBroadcast } from './modules/shared/social/socialstate.ts';
import { savefixStartup } from './core/savefix.ts';
import { attachResourceProxy, setApiHandler } from './core/resproxy.ts';
import { accountApiHandler, logAccountSummary } from './core/accountapi.ts';
import { effectiveBag, firstFreeSlot, grantBagOf, itemEntry, slotViewOf } from './core/bagslot.ts';
// 第 189 轮 Batch-B4：14 个 HOT-only 号的纯逻辑（校验 / 回包形状 / 台账键 / 花费与发放计划），见 server/src/b4misc.ts
import {
  b4CorssServerIdsRes, b4RaceChange, b4PlatQqDaTing, b4PlatQqWanKa, b4SanDuanClaim, b4PlotBattleEnter,
  b4MotaPreHurtQuit, b4ElevenGiftClaim, b4TbcFirstCharge, b4TbcLunZhi, b4MotaLuanRuAmount,
  b4TanBaoDraw, b4DiJingBuy, type B4Result,
} from './modules/shared/misc/b4misc.ts';
const GENERIC_RESP = process.env.GENERIC_RESP !== '0';
const genericLogged = new Set<number>();
// 部分响应体是「嵌套单体」而不是数组/标量（如 377 联系人、696 幻化），
// 客户端 handler 直接解引用 nested 对象，blank 版会抛 TypeError → 这些 id 不自动应答。
// 321：客户端要读 bossInfo[0].tId，空列表必抛 TypeError；FubenConfig 的 boss 列全空，
//      造不出合法条目 → 直接不发。
const GENERIC_SKIP = new Set([321, 401, 621, 696, 734]);

const PORT = Number(process.env.PORT ?? 9100);
const ROOT = '/workspace/hardtime';
const TRAFFIC_LOG_RAW = String(process.env.TRAFFIC_LOG ?? '').trim();
/** v0.1：off / none / 0 / /dev/null 视为关闭 —— record() 直接返回，不序列化、不写盘。 */
const TRAFFIC_OFF = ['off', 'none', '0', '/dev/null'].includes(TRAFFIC_LOG_RAW.toLowerCase());
const LOGFILE = TRAFFIC_OFF ? '' : (TRAFFIC_LOG_RAW || join(ROOT, 'captures', `traffic-${Date.now()}.jsonl`));
const WORLDFILE = process.env.WORLD_FILE ?? join(ROOT, 'server', 'data', 'world.json');
if (LOGFILE) mkdirSync(dirname(LOGFILE), { recursive: true });

let nextConnId = 1;




// 第 189 轮 覆盖修复：把多人场景的进出场帧（S2C_16 视野内出现 / S2C_21 离场）
// 的实际发送收回到本文件，协议号在此以字面量出现 —— 之前写在 multiplayer.ts 里，
// tools/coverage-hot.mjs 扫不到，这两个号长期被算作「服务端不发」的假缺口。
mpSetEmit((t, id, body) => {
  if (id === 16) t.send(16, body as Record<string, unknown>, 0, 0);
  else if (id === 21) t.send(21, body as Record<string, unknown>, 0, 0);
  // 第 226 轮：36 顶号通知（multiplayer.ts kickSameRole 发 it=2）。此处写字面量，覆盖率门禁才看得见下发点。
  else if (id === 36) t.send(36, body as Record<string, unknown>, 0, 0);
  else t.send(id, body as Record<string, unknown>, 0, 0);
});

// r320：AOI 分组与场景实体表共用同一套场景键（否则会出现「实体共享但视野不共享」的错位）。
// 注意 resolver 在模块加载后立即注册，但真正生效要等 ctx.player 就位（enterMapAt / enterRole 之后）。
mpSetKeyResolver((peer) => sceneKeyFor(peer as unknown as Ctx));

/** r318 Stage 2a：日常事件 → S2C_423 逐行进度推送（客户端 MeiRiRenWuDlg 靠它刷新进度）。
 *  统一成一个函数是因为 6 类事件（含已有的强化/购买/竞技场/捐献）此前各写一遍同样的 4 行；
 *  将来加事件只加 `dailyPush(ctx, '<key>')` 一行，判据与日志格式不会漂。 */
function dailyPush(ctx: Ctx, key: string): number {
  if (!ctx.player) return 0;
  let n = 0;
  for (const drow of dailyOnEvent(ctx.player, key, Date.now())) {
    n++;
    ctx.send(423, { id: drow.id, status: drow.status, list: drow.list }, 0, 0);
    ctx.log('DAILY PROGRESS ' + drow.id + ' ' + drow.list[0].it2 + (drow.status === TASK_COMPLETE ? ' COMPLETE' : ''));
  }
  return n;
}

const world = new World(WORLDFILE);
// 20T：名望属性钩子（core/bonus 不 import 模块；这里绑定同服共享台账 world.embassy）。
// 冒险团名望同服共享 + 英雄名望角色级 ⇒ 登录/升级/捐献都按当前台账实时重算，不需要另存快照。
setFameAttrHook((p) => dgFameAttrOf(p, world.embassy()));
setTalentBonusHook((p) => computeTalentBonus(p));
let buffSkillIdxCache: SkillTableIndex | null = null;
function buffSkillIndex(): SkillTableIndex {
  if (buffSkillIdxCache) return buffSkillIdxCache;
  try { buffSkillIdxCache = buildSkillIndex(readFileSync(new URL('../data/config/SkillData.txt', import.meta.url).pathname, 'utf8')); }
  catch { buffSkillIdxCache = { byRealId: new Map() }; }
  return buffSkillIdxCache;
}
let buffTableIdxCache: BuffTableIndex | null = null;
function buffTableIndex(): BuffTableIndex {
  if (buffTableIdxCache) return buffTableIdxCache;
  try { buffTableIdxCache = buildBuffIndex(readFileSync(new URL('../data/config/BuffData.txt', import.meta.url).pathname, 'utf8')); }
  catch { buffTableIdxCache = { byId: new Map(), bySkillId: new Map(), byName: new Map(), byEffect: new Map(), byIcon: new Map() }; }
  return buffTableIdxCache;
}
setBuffBonusHook((ctx) => {
  const c = ctx as Ctx | undefined;
  const m = c ? playerBuffs.get(c) : undefined;
  if (!m || !c?.player) return { jianShangRate: 0, zengShangRate: 0, baoJiRate: 0, critDamagePromote: 0, jiSuRate: 0, geDangRate: 0, shanDuoRate: 0, mingZhongRate: 0, jingZhunRate: 0, defenseRate: 0, defenseFlat: 0, attackStrenRate: 0, magicStrenRate: 0 };
  return computeActiveBuffBonus(m.values(), talentBonusOf(c.player), buffSkillIndex());
});
/** 第 189 轮 Batch-B1：C2S_89（无 req 类型）从原始帧捞出的 uuid 列表，供 89 handler 消费。 */
let lastRawIds: string[] = [];
// 第 71 轮：把各玩家存档里各自一份的 guild 对象收敛到进程内唯一 canon 引用，
// 使跨连接看到同一份公会状态（成员/申请/资金/公告实时一致）。
rechainGuilds(world.allPlayers());
// 第 221 轮：清历史存档里的 DEMO_APPLY 伪申请/伪成员（g-apply-1），清过就落盘一次
const legacyGuildsCleaned = sanitizeLegacyGuilds(world.allPlayers());
if (legacyGuildsCleaned > 0) { world.save(); console.log(`GUILD SANITIZE legacy demo applies cleaned=${legacyGuildsCleaned}`); }
// 第 225 轮：world.json 一致性自愈（默认只审计并打 SAVEFIX audit 日志；SAVEFIX=1 才备份+修复+落盘）
savefixStartup(world, WORLDFILE);
// r344 Batch 9G：ts() 下沉到 core/time.ts（blacksmith 的强化日志要用它，模块不得 import index.ts）。

/** Batch 16B：把 C2S_1/C2S_35 的登录票据从抓包 payload 里抹掉（同长度替换成 *），红线：日志/抓包不得出现票据。 */
function redactTicket(payload: Buffer, ticket: string): Buffer {
  const needle = Buffer.from(ticket, 'utf8');
  const at = payload.indexOf(needle);
  if (at < 0) return payload;
  const copy = Buffer.from(payload);
  copy.fill(0x2a, at, at + needle.length);
  return copy;
}

function record(kind: string, msgId: number, uuid: number, code: number | null, payload: Buffer, data: unknown) {
  if (TRAFFIC_OFF || !LOGFILE) return;
  appendFileSync(LOGFILE, JSON.stringify({
    t: new Date().toISOString(), kind, msgId, uuid, code,
    name: kind === 'c2s' ? reqName(msgId) : respName(msgId),
    hex: payload.toString('hex'), data,
  }) + '\n');
}





// r320：MonsterState 已迁到 server/src/scene.ts（场景级实体表），并新增 attackers/hateTargetId。

const STREN_WEIDUS = [1, 2, 3, 4, 5, 6, 7];

/** 背包里某 tempId 的总数量（跨所有背包维度） */
function countItem(p: PlayerRecord, tempId: string): number {
  return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}



/** 扣掉若干道具，返回是否成功（成功时才真的扣） */
function consumeItems(p: PlayerRecord, need: Array<{ tempId: string; count: number }>): boolean {
  for (const n of need) if (countItem(p, n.tempId) < n.count) return false;
  for (const n of need) {
    let left = n.count;
    for (const it of p.items ?? []) {
      if (left <= 0) break;
      if (it.tempId !== n.tempId) continue;
      const take = Math.min(it.count, left);
      it.count -= take;
      left -= take;
    }
    p.items = (p.items ?? []).filter((i) => i.count > 0);
  }
  // 第208轮：半周年 F_CostItem 台账（按 tempId 计真实消耗，失败时不记）
  for (const n of need) hytOnCost(p, n.tempId, n.count);
  return true;
}

/** 第 142 轮：682 坐骑面板推送（热更表 mountIds 是 repeated IntStrMsg，旧表是 IdsMsg） */
function pushMountInfo(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  ctx.send(682, mountInfoPayload(p), 0, uuid);
}




function auctionAll(): Listing[] {
  const list = world.auction() as Listing[];
  // NPC 寄售是「市场补货」而不是真实卖家：任一 NPC 挂牌被买走后，按 auction.json 把缺失的种子补回来。
  // 旧规则只在列表整体为空时补货，长期运行的存档会累积大量玩家挂牌、买空 NPC 种子却永不补，
  // probe-auction 买 au-seed-3 就会恒失败（第 146 轮 regress 实测触发）。
  if (!list.some((l) => (l as any).sellerId === 'npc')) {
    const seeds = loadAuctionSeeds();
    let added = 0;
    for (const s of seeds) {
      if (list.some((l) => (l as any).id === s.id)) continue;
      list.push({ ...s });
      added += 1;
    }
    if (added) world.save();
  }
  return list;
}



/** 163/171：浏览。客户端只用 pmList（成交/在售混排）与 totalCount */
function auctionPage(ctx: Ctx, d: any) {
  const me = ctx.player?.id ?? '';
  let list = auctionAll().filter((l) => l.sellerId !== me);
  const itemId = String(d?.itemId ?? '');
  if (itemId) list = list.filter((l) => l.tempId === itemId);
  const page = Math.max(0, Number(d?.currentPage ?? 0));
  const per = 6;
  const slice = list.slice(page * per, page * per + per);
  // 163 的「购买」页读的是 pmUnionList（按物品聚合），不是 pmList：
  //   AuctionManager.buyInfoListUpdate(t){ this.buyInfoList = t.pmUnionList }
  // pmList 只给 171 的单件详情弹窗用。
  const groups = new Map<string, any>();
  for (const l of list) {
    const g = groups.get(l.tempId);
    if (!g) {
      groups.set(l.tempId, {
        id: l.tempId,
        name: auctionItemName(l.tempId),
        level: 1,
        lessCost: l.price,
        totalNum: l.count,
        type: l.currency,
        itemId: l.tempId,
        item: { tempId: l.tempId, uuid: `au-${l.id}`, count: l.count, isBind: 1, itemLv: 1 },
      });
    } else {
      g.lessCost = Math.min(g.lessCost, l.price);
      g.totalNum += l.count;
    }
  }
  return { pmList: slice.map(auctionInfo), totalCount: list.length, pmUnionList: [...groups.values()] };
}



/** 把一次市场状态变更（164 上架 / 161 下架 / 162 购买）扇出 S2C_163 给其他在线连接。
 * 旧实现只把结果回给触发动作的单连接，其他玩家的市场页（163 buyInfoListUpdate）不刷新。
 * 每个收件人的载荷按各自 player.id 单独算（auctionPage 会过滤自己挂牌），不能共用一个。 */
function broadcastAuction(trigger: Ctx): void {
  const peers = auctionPeers(trigger, liveCtxs);
  for (const c of peers) c.send(163, auctionPage(c, {}), 0, 0);
  trigger.log(`AUCTION SYNC -> ${peers.length} peer(s)`);
}

/** roster（进游戏 / 离场）变化后，把最新 631 榜单扇出给所有在线已进游戏的连接。
 * 第 277 轮起走官服口径：榜源是世界观（离线也在榜），myRank/myScore/maxRank 恒 -1，
 * body 与视角无关 ⇒ 只构造一份再扇出。 */
function broadcastArenaRank(): void {
  const peers = arenaRankPeers(liveCtxs);
  if (!peers.length) return;
  // 第 277 轮：官服口径下 myRank/myScore/maxRank 恒 -1（官服三帧实测），body 与视角无关，
  // 所以 200 行 × ≈6.4KB 的 body 只构造/编码一次，再逐个连接发，避免 O(N²) 字节。
  const body = arenaRankOfficialBody(world.allPlayers(), true, pvpScoreOf);
  for (const c of peers) c.send(631, body, 0, 0);
  peers[0].log('ARENA RANK SYNC -> ' + peers.length + ' peer(s)');
}


/** 第 71 轮：公会状态变化（入会申请/审批/退出/改公告/捐献）后把 233/250/240
 * 扇出给同 guild 的其他在线成员；触发连接自己已有 handler 响应，不重复推。
 * 每帧 guildInfoPayload 按各自 c.player 算，共享 canon 保证内容一致。 */
function broadcastGuildState(guildId: string, trigger: Ctx): void {
  const g = findGuild(guildId) ?? trigger.player?.guild;
  if (!g) return;
  const peers = guildPeers(liveCtxs, guildId).filter((c) => c.connId !== trigger.connId);
  for (const c of peers) {
    c.send(233, guildInfoPayload(c.player!), 0, 0);
    // 第 221 轮：申请列表为空时整帧不发（空 repeated 编码 0 字节 ⇒ 客户端 body=null，dealMsg_250 读 e.list 抛 TypeError）
    if (g.applies?.length) c.send(250, { list: g.applies }, 0, 0);
    c.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
  }
  if (peers.length) trigger.log(`GUILD SYNC -> ${peers.length} peer(s) guild=${guildId}`);
}



/** 同公会在线成员的 ViewPlayer 列表（含自己）。第 83 轮魔塔名册（1403/1422/1424）与
 * 第 84 轮公会长队（1622/1633/1634/1802/1813/1814）共用。 */
function guildViews(ctx: Ctx): Record<string, unknown>[] {
  const gid = ctx.player?.guild?.id ?? '';
  const peers = gid ? guildPeers(liveCtxs, gid, [ctx]) : [ctx];
  const out: Record<string, unknown>[] = [];
  for (const c of peers) {
    if (c.player) out.push(viewPlayerOf(c.player) as unknown as Record<string, unknown>);
  }
  return out;
}



/** 第 198 轮：1416 纷争魔塔跑马灯（五类事件全部来自真实阶段跃迁与审批结果）。
 *  type=1 的 strValue 必须是毫秒串（客户端 /1e3/60 取整成分钟），空串会变 NaN 分钟。 */
function motaNoticeAll(guildId: string, kind: number, leftMs: number, trigger: Ctx): void {
  if (!guildId) return;
  const body = motaNoticePayload(kind, leftMs);
  let n = 0;
  for (const c of guildPeers(liveCtxs, guildId)) {
    if (!c.player) continue;
    c.push(1416, body, 0, 0);
    n++;
  }
  if (n) trigger.log('MOTA NOTICE 1416 kind=' + kind + ' left=' + leftMs + ' -> ' + n);
}


/** 推进魔塔阶段，并按真实跃迁发 1416：进 SIGN 发「报名开启」，进 REST 发「X 分钟后开启报名」。 */
function motaTickNotice(st: MotaState, trigger: Ctx): boolean {
  const before = st.phase;
  const changed = motaTick(st);
  if (!changed) return false;
  if (st.phase === MOTA_SIGN) motaNoticeAll(st.guildId, MOTA_NOTICE_SIGN_OPEN, 0, trigger);
  else if (st.phase === MOTA_REST) motaNoticeAll(st.guildId, MOTA_NOTICE_REMIND, Math.max(0, st.phaseEndsAt - Date.now()), trigger);
  // 第 199 轮：1421 晋级弹窗 = 一场打完（MATCH→REST）且层数递增。3→1 是新周期回绕，不算晋级，不弹。
  if (before === MOTA_MATCH && st.phase === MOTA_REST && st.ceng >= 2) {
    const body = motaPromotePayload(motaRankOf(st), st.ceng);
    let n = 0;
    for (const c of guildPeers(liveCtxs, st.guildId)) if (c.player) { c.push(1421, body, 0, 0); n++; }
    trigger.log('MOTA 1421 promote ceng=' + body.strValue + ' rank=' + body.intValue + ' -> ' + n);
  }
  // 第 263 轮：1697 = 魔塔活动副本「传送门开启」广播（payload 里的 str 就是门要挂的图 id）。
  //   客户端两处消费：client-hot/FubenView.ts 的 S2C_1697 handler 直接把 str 赋给 this.menId 并点亮 menNode；
  //   client-hot/MTManager.ts 的 dealMsg_1697 只把 mt_chuansongmen 播成 TOP_BROADCAST toast。
  //   触发条件 = 一场打完（MATCH→REST）**但不要求 ceng>=2**：3→1 回绕同样是「新一场可开门」，1421 才排它。
  //   图 id 读 MTConstData.huodongfuben（= S_f1022），非空才推 —— encodePush 对「有载荷 + 无类型」会抛错。
  if (before === MOTA_MATCH && st.phase === MOTA_REST) {
    const gateMap = mtGateFubenMapId();
    if (gateMap) {
      let gn = 0;
      for (const c of guildPeers(liveCtxs, st.guildId)) if (c.player) { c.push(1697, { str: gateMap }, 0, 0); gn++; }
      trigger.log('MOTA 1697 gate ' + gateMap + ' ceng=' + st.ceng + ' -> ' + gn);
    } else {
      trigger.log('MOTA 1697 skip(no huodongfuben) ceng=' + st.ceng);
    }
  }
  trigger.log('MOTA PHASE ' + st.guildId + ' ' + before + '->' + st.phase);
  return true;
}









/** 消耗/变动后按 S2C_10 把某 tempId 的存量同步给客户端（count<=0 的走 delList）。 */
function pushItemStock(ctx: Ctx, p: PlayerRecord, tempId: string) {
  const addList: Record<string, unknown>[] = [];
  const delList: Record<string, unknown>[] = [];
  const uptList: Record<string, unknown>[] = [];
  for (const it of p.items) {
    if (it.tempId !== tempId) continue;
    // 第 225 轮：tar 必须等于 curr，否则客户端把「数量更新」当成移动到 (0,0) 并清空原格。
    const entry = itemEntry(it);
    if (it.count <= 0) delList.push(entry);
    else uptList.push(entry);
  }
  if (!addList.length && !delList.length && !uptList.length) return;
  ctx.send(10, { addList, delList, uptList, operate: 2 }, 0, 0);
}

/** Batch-B3a：消耗类协议（744/761）扣道具前的 0 号背包快照，扣完拿它推 S2C_10 增量 */
function springBag0Snapshot(p: PlayerRecord, tempId: string): Array<{ uuid: string; count: number; slot?: number }> {
  if (!tempId) return [];
  return p.items
    .filter((i) => i.tempId === tempId && (i.bag ?? 0) === 0)
    .map((i) => ({ uuid: i.uuid, count: i.count, slot: i.slot }));
}

/** Batch-B3a：与快照比对——消失的进 delList，数量变了的进 uptList（同一次只发一帧 S2C_10） */
function springPushBag0Spend(ctx: Ctx, tempId: string, snap: Array<{ uuid: string; count: number; slot?: number }>): void {
  const p = ctx.player;
  if (!p || !tempId || !snap.length) return;
  const now = new Map(
    p.items.filter((i) => i.tempId === tempId && (i.bag ?? 0) === 0).map((i) => [i.uuid, i.count] as [string, number]),
  );
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  for (const s of snap) {
    const c = now.get(s.uuid);
    if (c === undefined) delList.push({ uuid: s.uuid, tempId, count: s.count, currIndexX: 0, currIndexY: s.slot ?? 0 });
    else if (c !== s.count) uptList.push({ uuid: s.uuid, tempId, count: c, currIndexX: 0, currIndexY: s.slot ?? 0, tarIndexX: 0, tarIndexY: s.slot ?? 0 });
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
}

/** Batch-B3a：发货口径复刻 grantReward —— 10010→经验、10001/10002/10011→绑金、10003/10004→绑钻、
 *  10023→幻化币、I/E/SC→0 号背包（pushBag0）。返回给日志用的 tempIdxN 列表。 */
function springGrantAwards(ctx: Ctx, list: Array<{ tempId: string; count: number }>): string[] {
  const p = ctx.player;
  if (!p) return [];
  const got: string[] = [];
  let money = false;
  let gold = false;
  let huan = false;
  let exp = false;
  const attrs: Array<{ key: number; value: string }> = [];
  for (const a of list) {
    const n = Math.max(0, Math.floor(Number(a.count) || 0));
    if (n <= 0) continue;
    const k = grantKindOf(a.tempId);
    if (k === 'exp') {
      applyExp(p, n); // 21B：经验过上限闸门
      exp = true;
    } else if (k === 'money') {
      p.money += scaleGoldMoney(n);
      money = true;
    } else if (k === 'gold') {
      p.gold += scaleGold(n);
      gold = true;
    } else if (k === 'huan') {
      p.huanCoin = (p.huanCoin ?? 0) + n;
      huan = true;
    } else if (k === 'rep') {
      const r = swAdd(p, Number(a.tempId), n);
      if (r.ok) attrs.push({ key: Number(a.tempId), value: String(r.points) });
      else continue;
    } else if (k === 'contrib' || k === 'wallet') {
      if (!grantFwItem(ctx, a.tempId, n)) continue;
    } else if (k === 'item') {
      if (!addItemToBag(ctx, a.tempId, n)) continue;
    } else {
      continue;
    }
    got.push(a.tempId + 'x' + n);
  }
  if (money) attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });
  if (gold) attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });
  if (huan) attrs.push({ key: 10023, value: String(p.huanCoin ?? 0) });
  if (exp) attrs.push(...attrsOf(applyExp(p, 0)));
  if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
  return got;
}

/** 第 189 轮 Batch-B4：把 b4misc.B4Result 落成真实副作用。
 *  spend：tempId 'money'/'gold' 是保留标记（b4misc 不 import store），其余走 consumeItems；
 *  grants：数字 id 走 pushBag0，其余走 addItemToBag；ledger→p.b4Ledger；state/clear→p 字段；pushes→原样发。
 *  调用方负责 world.save() 与成功回执，本函数不发回执。 */
function b4Commit(ctx: Ctx, p: PlayerRecord, r: B4Result): void {
  for (const s of r.spend ?? []) {
    if (s.tempId === 'money') { p.money = Math.max(0, p.money - s.count); pushMoneyAll(ctx, p, 0); }
    else if (s.tempId === 'gold') { p.gold = Math.max(0, p.gold - s.count); addDiamondSpent(p, s.count); pushGoldAll(ctx, p, 0); }
    else if (s.tempId.startsWith('wallet:')) {
      const cid = s.tempId.slice(7);
      p.wallets = p.wallets ?? {};
      const next = Math.max(0, Number(p.wallets[cid] ?? 0) - s.count);
      p.wallets[cid] = next;
      pushAttrs(ctx, p.id, [{ key: Number(cid), value: String(next) }], 0);
    }
    else consumeItems(p, [{ tempId: s.tempId, count: s.count }]);
  }
  for (const g of r.grants ?? []) {
    grantFwItem(ctx, g.tempId, g.count);
  }
  if (r.ledger) {
    const cur = (p.b4Ledger ?? {}) as Record<string, number>;
    for (const k of Object.keys(r.ledger)) cur[k] = r.ledger[k];
    p.b4Ledger = cur;
  }
  for (const k of Object.keys(r.state ?? {})) (p as unknown as Record<string, unknown>)[k] = (r.state as Record<string, unknown>)[k];
  for (const k of r.clear ?? []) delete (p as unknown as Record<string, unknown>)[k];
  for (const pu of r.pushes ?? []) ctx.send(pu.id, pu.body, 0, 0);
}

/** 第 226 轮：登录 S2C_4 的首充三行三槽必须带玩家台账（否则重启后所有槽回到 -1，已买的又变未购）。 */
function rcLoginLedger(p: PlayerRecord): { slots: Record<string, number[]>; tbcSlots: Record<string, number[]> } {
  const st = rcStateOf(p.recharge);
  return { slots: (st.gifts ?? {}) as Record<string, number[]>, tbcSlots: (st.tbcGifts ?? {}) as Record<string, number[]> };
}








/**
 * 第 286 轮：补齐该职业真实可用的 1 级技能（SkillData.txt 的 vocation 列驱动）。
 *
 * 为什么必须补：客户端 SkillControl.getBaseAtkId 的职业基础攻击表 `pt` 只登记了
 * WARRIOR/ROGUE/HUNTER/PALADIN/SHAMAN/DEMON_HUNTER/DRUID（WARRIOR=10000 起，每职业间隔 1e4），
 * 缺 MAGE/PRIEST/WARLOCK；并且 PlayerControl.checkVocation() 对这三个法系职业直接 `return false`。
 * ⇒ 法系角色没有任何普攻通道，只能靠「已学 + 在快捷栏 + 可释放」的技能出手。
 * 本仓库旧存档（含验收种子）只学过 10004「勇武挥击」（SkillData.vocation=1 的战士技能），
 * 法系角色既不能普攻、也没有本职业技能，自动战斗一帧不出手（r285 真机 60 秒零 C2S_111）。
 */
function ensureVocationSkills(p: PlayerRecord): string[] {
  if (!Array.isArray(p.skills)) p.skills = [];
  const have = new Set(p.skills.map((s) => String(s?.id ?? '')));
  const added: string[] = [];
  // r358 Batch 15C：学会集合按 SkillData.roleLv 与角色等级过滤。
  //   旧实现只取「该职业 id 排序前 3」并不看等级 ⇒ 1 级圣骑士直接带上 2 级才学的神圣祝福，
  //   之后升级又不会再补学（S2C_193 只在登录发一次），技能栏与官服录屏「随升级逐个多出」不符。
  //   客户端没有任何「学技能」C2S（proto/hot/msgmap.json 的技能 req 只有 111/186/187），
  //   学会集合完全由服务端 S2C_193 下发 ⇒ 门槛只能由服务端按表算。
  const unlocks = vocationSkillUnlocks(Number(p.vocation ?? 0));
  const lv = Math.max(1, Number(p.lv ?? 1));
  for (const u of unlocks) {
    if (u.roleLv > lv) continue;
    if (!have.has(u.id)) {
      p.skills.push({ id: u.id, lv: 1 });
      have.add(u.id);
      added.push(u.id);
    }
  }
  // 通用普通攻击行保留（客户端 defaultSkillId=1e4，法系虽不走普攻，但快捷栏/引导仍会读它）。
  // 第 286 轮：**追加到末尾**而不是 unshift 到队首。客户端 SkillControl.getAutoUseSkillId 开头就是
  // `if (i<=0 || V.isDefaultSkill(i)) return;`，队首若是默认技能 10000，自动技能链当场中断；
  // 且 S2C_193 的第一行必须仍是玩家原有技能（rd_items 4.1 用 list[0].cdTime 验 CD 台账）。
  if (!have.has('10000')) p.skills.push({ id: '10000', lv: 1 });
  // 老存档（被上一版 unshift 过的）会把 10000 排在队首，登录时挪到末尾一次，保证载荷顺序稳定。
  const at = p.skills.findIndex((s) => String(s?.id) === '10000');
  if (at >= 0 && at !== p.skills.length - 1) p.skills.push(p.skills.splice(at, 1)[0]);
  return added;
}

/** 学会 1 级技能并把技能放进快捷栏。必须在 S2C_4 建好主界面之后推，否则 UI 读到的是空表。 */
function pushSkills(ctx: Ctx) {
  const p = ctx.player;
  // 注意：S2C_193 必须每次登录都发——客户端靠 initSkillUp 注册技能，
  // 跳过它会让快捷栏变空（只剩 +）。代价是每次都弹「新技能」横幅。
  // 第 286 轮：原来这里写死 `p.skills = [{ id: '10004', lv: 1 }]`，把登录载荷刚补齐的
  // 10000 与本职业技能全部冲掉，客户端 skillInfo 里就只剩一个战士技能 ⇒ 法系永不出手。
  if (p) ensureVocationSkills(p);
  {
    const list = p ? loginSkillList(p) : [];
    ctx.send(193, { skillList: list }, 0, 0);
    ctx.log('SKILL PUSH n=' + list.length);
  }
  // 第 286 轮：196 的 skillQuick[].auto 会被客户端 SkillManager.skillOrderUseResp **直接写进**
  // skillInfo[skillId].type（`C.playerData.skillInfo[e.skillQuick[t].skillId].type = e.skillQuick[t].auto`），
  // 而 checkSKillIsAuto 只认 type==1 ⇒ 照抄官服 S2C_4 的 auto=0 会把刚写好的 type=1 刷回 0，
  // autoSkillList 变空、getAutoUseSkillId() 恒 0、自动战斗一帧不出手（r286 真机注桩实测 asl=[]）。
  // 官服 20261124-s1 抓包登录全程 0 条 196（proto 逐帧核对），官方靠 S2C_4.skills[].type=1 撑住自动施放；
  // 我们仍下发 196 是因为本地验收契约（quickbar U8b/U8c）要求登录 196 回灌真台账，
  // 差别只在 auto 语义：非默认技能一律 1（=可自动施放），默认技能 10000 留 0（走普攻通道）。
  // r362 Batch 18B（P0，setskill 引导不触发的真根因）：**存档栏位为空时不再发 196**。
  // 旧实现在这里兜底一格 [{index:0,skillId:'10004'}]，而客户端 SkillManager.skillOrderUseResp 会把它
  // 交给 QuickBarManager.initSkillQuickData → `skillQuickMap.clear()` 后重新灌入 ⇒ 首登 0.8s 后栏位
  // 就从「空」变成 size=1。而 setskill 引导的唯一入口条件是
  //   client-hot/PlayerControl.ts onFrame: `if(0==D.playerData.skillQuickMap.size){...manualTriggerGuide("setskill",!1)}`
  // ⇒ 引导永远不触发（真机 54–66s 栏位 1/2 格只有物品角标、技能面板红点无人引导，见 b17b §B）。
  // 隔离服协议取证（/workspace/.tmp/b18b/probe-19118.json）：S2C_4.skillQuick=[] 之后 0.8s 收到
  // S2C_196 skillQuick=[{index:0,skillId:'10004'}] —— 就是这一帧把空栏填满的。
  // 官服登录全程 0 条 196（proto 逐帧核对，见第 286 轮注释），所以「空栏不发」同时也更贴官服；
  // 非空栏仍照常回灌真台账（本地验收契约 quickbar U8b/U8c 保住的正是这条路径）。
  {
    const quick = Array.isArray(p?.skillQuick)
      ? p.skillQuick.map((s) => ({
        index: Number(s.index ?? 0),
        skillId: String(s.skillId ?? ''),
        auto: String(s.skillId ?? '') === '10000' ? 0 : 1,
      }))
      : [];
    if (quick.length === 0) {
      ctx.log('SKILLQUICK PUSH 196 skip-empty (guide teaches first skill)');
    } else {
      const tIdx = p ? talentDefaultIndex(p) : 0;
      const tList = p ? [{ currIndex: tIdx, talents: talentListOf(p) }] : [];
      ctx.send(196, {
        index: 0, currSkillIndex: tIdx, indexName: '',
        talentList: tList,
        skillQuick: quick,
      }, 0, 0);
      ctx.log('SKILLQUICK PUSH 196 n=' + quick.length);
    }
  }
  // 第 189 轮 Batch-A2：可释放条件技能池 S2C_113（IdsMsg，两表同形）。服务端没有「条件释放」判定，
  // 所以池子 = 当前已学技能；客户端 onReleaseCondSkill 是「只增不减」的补池语义。
  ctx.send(113, csReleaseCondSkill((p?.skills ?? []).map((s) => s.id)), 0, 0);
}

/** 发任务奖励：finishResult 是类型串，finishResultPars 是对应参数，两者用 ; 对齐。 */
/**
 * 把一件物品放进背包并推 S2C_10。材料按 tempId 堆叠，装备独占格子（进「装备包」维度 4）。
 * 返回是否加入成功。
 */
/** 签到类奖励发放（虚拟货币直接进钱包，物品走背包） */
function grantSignItems(ctx: Ctx, p: PlayerRecord, row: { items: [string, number][] }) {
  // 第 228 轮：这个函数有 60+ 调用点，原来改完钱包一声不响（只有经验走 applyExp 会自己推）。
  // 现在累计是否动过钱袋，末尾统一补一次四键推送（同值多推无害，漏推会让 HUD 停在旧值）。
  //
  // batch23j：原来是 `if (isVirtualItem(tid))`（= /^\d+$/）就把 id 当虚拟货币塞钱包，
  // 于是 11006 柯尼斯甲壳 / 11007 柯尼斯结晶 这类**真背包道具**落到 else 分支变成
  // `p.money += scaleGoldMoney(n)`：1202 签到、1203 累计签到、1207 团员任务奖励全线
  // 「code=0 但背包 0 个」（结晶之证 panels 持有 0）。现按 core/grant.ts 的白名单分流：
  //   经验/金币/钻石/公会贡献/帕拉里特 → 钱包；其余 id → 背包（pushBag0/S2C_10）；
  //   纯数字但 ItemData 查不到 → 打 GRANT DROP，不再静默折成银币。
  let touched = false;
  for (const [tid, n] of row.items) {
    const cnt = Math.max(0, Math.floor(Number(n) || 0));
    if (!cnt) continue;
    switch (grantKindOf(tid)) {
      case 'exp':
        applyExp(p, cnt); // 21B：经验过上限闸门
        break;
      case 'gold':
        p.gold += scaleGold(cnt);
        touched = true;
        break;
      case 'money':
        p.money += scaleGoldMoney(cnt);
        touched = true;
        break;
      case 'huan':
      case 'rep':
      case 'contrib':
      case 'wallet':
        // 幻化币 / 声望 / 公会贡献 / 帕拉里特：统一委托 grantFwItem 落账并推送
        grantFwItem(ctx, tid, cnt);
        break;
      case 'item':
        addItemToBag(ctx, tid, cnt);
        break;
      default:
        ctx.log('GRANT DROP ' + (p?.name ?? '-') + ' item=' + tid + ' n=' + cnt);
        break;
    }
  }
  if (touched) pushWalletAll(ctx, p);
}

/** 离线替代：没有充值通道，玩家等级达到该基金最低档要求即视为已购买 */
function boughtFund(p: PlayerRecord, type: number): boolean {
  if (p.funds?.[type]) return true;
  const rows = fundRows(type);
  const minLv = rows.length ? Math.min(...rows.map((r) => r.conditionPara)) : 0;
  return p.lv >= minLv;
}

/** r313：统一的背包/增量 ItemInfo 序列化（S2C_8 不带 tarIndexX/Y 且非装备仅基础字段；S2C_10 不带 createTime 且带 tar==curr） */
function bagItemInfoOf(
  it: ItemRecord,
  bag: number,
  slot: number,
  createdAt: number | string,
  opts?: { forList?: boolean; withTar?: boolean },
): Record<string, unknown> {
  const equipInfo = isEquipId(it.tempId) ? getEquip(it.tempId) : null;
  const base: Record<string, unknown> = {
    tempId: it.tempId,
    uuid: it.uuid,
    count: it.count,
    ...(opts?.forList ? { createTime: String(createdAt) } : {}),
    currIndexX: bag,
    currIndexY: slot,
    ...(opts?.withTar ? { tarIndexX: bag, tarIndexY: slot } : {}),
    isBind: equipInfo ? 1 : 1,
    isLock: Number(it.lock ?? 0),
  };
  if (!equipInfo) return base;
  // batch55：挑战装备（jingZao=1）首次下发/存量补齐自带精造属性（官服口径=掉落自带；已有属性不覆盖）。
  fgEnsureInitialForge(it);
  const mainAttr = it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : (equipInfo.mainAttr ?? []));
  const specificAttr = it.random?.specificAttr?.length ? it.random.specificAttr : (equipInfo.specificAttr ?? []);
  const appAttr = it.random?.appAttr?.length ? it.random.appAttr : (it.appAttr?.length ? it.appAttr : (equipInfo.appAttr ?? []));
  // batch53：S2C_8 / S2C_10 装备帧补齐精造字段（与 playerview.itemInfoOf 同口径）。
  // 改前这里不写 forgeAttr/forgeScore/lucky/stone ⇒ 背包/挑战装备页工具提示看不到精造属性，
  // EquipTipsBodyView 的「精造区 + 锤子入口 btnJing」只在 forgeAttr 非空时显示，导致入口整体缺失。
  // 未精造装备按官服 42412 件样本口径省略 forgeAttr/forgeScore（默认 0 阶/无属性）。
  const forgeAttr = it.forgeAttr && it.forgeAttr.length ? it.forgeAttr : undefined;
  const forgeScore = it.forgeScore && it.forgeScore.length ? it.forgeScore : undefined;
  return {
    ...base,
    mainAttr,
    specificAttr,
    appAttr,
    ...(forgeAttr ? { forgeAttr } : {}),
    ...(forgeScore ? { forgeScore } : {}),
    ...(Number(it.lucky ?? 0) ? { lucky: Number(it.lucky) } : {}),
    ...(Number(it.stone ?? 0) ? { stone: Number(it.stone) } : {}),
    itemLv: it.itemLv ?? equipInfo.itemLv ?? equipInfo.needLv ?? 1,
    // r316 Stage 2：随机实例的 zhanli 随装备一起掷（官服 lv9 实例 29~51），优先于配置表（表列对 random=1 恒空）。
    zhanli: it.random?.zhanli ?? equipInfo.zhanli ?? 0,
    isRandomAttr: equipInfo.random ? 1 : 0,
    upgradeJieji: it.upLv ?? 0,
    refineJieji: it.refineJieji ?? 0,
    upgradeEquipLv: 0,
    huanHEquipId: it.huanHEquipId ?? '',
    reForgeCount: it.reForgeCount ?? 0,
    needLv: equipInfo.needLv ?? 1,
    leapEquipLv: it.leapEquipLv ?? 0,
    source: 0,
    start: { it1: it.star ?? 0, it2: it.starProgress ?? 0 },
    fuhuaType: it.fuhua?.type ?? 0,
    ...(it.fuhua?.attr?.length ? { fuhuaAttr: it.fuhua.attr } : {}),
  };
}

/** 0 号背包入包 + S2C_10 回执（I 前缀物品与 SC 前缀藏品共用）。
 *  Batch29D BG-015：按 ItemData.packageType 一处收口分流——符文（packageType=9）落 9 号包、
 *  食物（packageType=5）落 5 号包，其余落 0 号包。抽奖/邮件附件/任务奖励/活动发奖都经
 *  addItemToBag→pushBag0，故在此一处收口即可全入口归位。存量 bag=0 的同种符文行经
 *  effectiveBag 命中同一维度并就地叠加 count（行 bag 值不动，element 归一下发）。 */
function pushBag0(ctx: Ctx, tempId: string, count: number): void {
  const p = ctx.player;
  if (!p) return;
  const x = grantBagOf(tempId);
  const rec = p.items.find((it) => it.tempId === tempId && effectiveBag(it) === x);
  if (rec) {
    rec.count += count;
    // 第 225 轮：加 tar==curr，客户端走原地 count 分支（原来会被当成移动到 (0,0)）。
    ctx.send(10, { uptList: [itemEntry(rec, { isBind: 1, isLock: Number(rec.lock ?? 0), isRandomAttr: 0 })], addList: [], delList: [], operate: 1 }, 0, 0);
  } else {
    const slot = firstFreeSlot(p.items, x);
    const uuid = `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const itemRec: ItemRecord = { uuid, tempId, count, bag: x, slot };
    p.items.push(itemRec);
    ctx.send(10, { addList: [bagItemInfoOf(itemRec, x, slot, p.createdAt, { withTar: true })], delList: [], uptList: [], operate: 1 }, 0, 0);
  }
  addItemGain(p, tempId, count);
  // 第 189 轮：获得道具提示 S2C_33（客户端只判 it2 > 0 并拼文案，it1 不读）。
  // r381 Batch 19Y（A）：**删掉这里的 S2C_33**。19U §A.5 坐实 S2C_33 不是「获得道具」提示：
  //   客户端 NetClient @19617 的文案是 SCRIPTFANYI000036 = 「经验X」（ScriptFanYiData.txt:39），
  //   官服两份抓包逐帧对齐也证明 it2 == 本次击杀的 MonsterData.exp（1902 全部 7 / s1 全部 13，
  //   帧数 1391 == 发经验的击杀数 1391）。入包提示改由击杀结算发，见 combat_scene.onMonsterDead。
  pushCardItemCount(ctx, p, tempId);
}



/** 第 168 轮：团本奖励发货。10002 → 钱、10004 → 金（与 943 幻境宝箱同口径），其余数字 id 跳过，
 *  I 前缀入 0 号包、装备入 4 号包（addItemToBag 自己分流）。 */
function grantFwItem(ctx: Ctx, tempId: string, count: number): boolean {
  const p = ctx.player;
  if (!p) return false;
  const id = String(tempId ?? '').trim();
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!id || n <= 0) return false;
  switch (grantKindOf(id)) {
    case 'exp': {
      const r = applyExp(p, n);
      if (r.leveled) applyLevelCaps(ctx, p, r);
      pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
      return true;
    }
    case 'money':
      p.money += scaleGoldMoney(n);
      pushMoneyAll(ctx, p, 0);
      return true;
    case 'gold':
      p.gold += scaleGold(n);
      pushGoldAll(ctx, p, 0);
      return true;
    case 'huan':
      p.huanCoin = (p.huanCoin ?? 0) + n;
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin) }], 0);
      return true;
    case 'rep': {
      const r = swAdd(p, Number(id), n);
      if (!r.ok) return false;
      pushAttrs(ctx, p.id, [{ key: Number(id), value: String(r.points) }], 0);
      return true;
    }
    case 'contrib': {
      const me = p.guild?.members?.find((m) => m.id === p.id);
      if (!me) return false;
      me.gongXian = (me.gongXian ?? 0) + n;
      me.tatalContributor += n;
      pushAttrs(ctx, p.id, [{ key: 20001, value: String(me.gongXian) }], 0);
      return true;
    }
    case 'wallet': {
      const key = Number(id);
      p.wallets = p.wallets ?? {};
      p.wallets[id] = (p.wallets[id] ?? 0) + n;
      pushAttrs(ctx, p.id, [{ key, value: String(p.wallets[id]) }], 0);
      return true;
    }
    case 'item':
      return addItemToBag(ctx, id, n);
    default:
      ctx.log('GRANT DROP ' + (p.name ?? '-') + ' item=' + id + ' n=' + n);
      return false;
  }
}

/** 第208轮：入包成功后累加半周年 F_GetItem 台账，并把新可领任务单行推给客户端。 */
function addItemToBag(ctx: Ctx, tempId: string, count: number): boolean {
  const ok = addItemToBag0(ctx, tempId, count);
  if (!ok || !ctx.player) return ok;
  for (const rid of hytOnGet(ctx.player, tempId, count)) {
    const body = hytRow(ctx.player, rid);
    if (body) ctx.push(1889, body, 0, 0);
  }
  return ok;
}

function addItemToBag0(ctx: Ctx, tempId: string, count: number): boolean {
  const p = ctx.player;
  if (!p) return false;
  if (tempId.startsWith('I') || tempId.startsWith('SC')) {
    pushBag0(ctx, tempId, count);
    return true;
  }
  // batch23j：纯数字 id 也可能是真背包道具（ItemData 里 11006 柯尼斯甲壳 / 11007 柯尼斯结晶 /
  // 10063 金票 / 10023 幻化币 … 都 isinBag=1，实测玩家存档 items 里就是这些数字 tempId）。
  // 原来只放行 I 前缀，数字 id 到这里恒 false，于是调用方不是丢弃就是把奖励折成银币。
  if (/^\d+$/.test(tempId) && getItem(tempId)) {
    pushBag0(ctx, tempId, count);
    return true;
  }
  if (isEquipId(tempId)) {
    const bag = 4;
    const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const slot = firstFreeSlot(p.items, bag);
    const rec: ItemRecord = { uuid, tempId, count, bag, slot };
    fgEnsureInitialForge(rec);
    p.items.push(rec);
    const info = getEquip(tempId);
    ctx.send(10, {
      addList: [bagItemInfoOf(rec, bag, slot, p.createdAt, { withTar: true })],
      delList: [], uptList: [], operate: 1,
    }, 0, 0);
    ctx.log(`ADD EQUIP ${tempId} ${info?.name ?? '?'} -> bag4#${slot}`);
    return true;
  }
  return false;
}

/**
 * 藏品（SC 前缀）入包：SC0000069 之类既不是 I 物品也不是装备，addItemToBag 会返回 false。
 * 第 125 轮集卡抽奖的档位奖励只用 SC 前缀，因此单独走 0 号包。
 */
function addCangPinItem(ctx: Ctx, tempId: string, count: number): boolean {
  if (addItemToBag(ctx, tempId, count)) return true;
  if (!tempId.startsWith('SC')) return false;
  pushBag0(ctx, tempId, count);
  return true;
}







/** 怪物 AI：索敌（3 格内）→ 靠近（一格一跳）→ 相邻就砍。客户端只管播动作。 */

/** 属性变化按原版通道分发：货币走 S2C_15，其余走 S2C_11（客户端两者都是 setPlayerAttr） */
// r309 官服 S2C_15 实测（20261124-s1 全量 x2041 帧）：货币通道承载的是**28 键全包**
// （10011..10066 声望/活动币 + 10002/10004 钱包绑定币 + 10201/10202 + 11004/11005），
// 旧集合只有 5 个键 ⇒ pushCurrencyPack 里 10011..10066 被当成普通属性塞进 S2C_11（官服 11 里没有这些键）。
const CURRENCY_KEYS = new Set([
  10001, 10002, 10003, 10004, 10017, 10023,
  10011, 10012, 10013, 10014, 10015, 10018, 10019, 10020, 10024, 10043,
  10034, 10036, 10037, 10039, 10040,
  10054, 10055, 10056, 10057,
  10060, 10061, 10062, 10063, 10065, 10066,
  10201, 10202, 10203, 11004, 11005,
]);
// 第 226 轮（货币口径方案 A：一袋双键镜像）：store 只有 money/gold 两袋，客户端是四个独立字段
// 10001 钻石 / 10002 绑钻 / 10003 金币 / 10004 绑金。历史上扣费别名被复用到显示键，
// 出现过「扣金币只推绑金键(10004)」「扣钻石只推绑钻键(10002)」⇒ HUD 半边不刷新。
// 这里统一成「同值双键」，扣费与存档一律不动（经济零变化），只改显示键的选择。
/**
 * r322 Stage 2：房间成员装备/外观明细（rooms.ts `RoomPlayerDetail` 的实现侧）。
 *
 * 为什么必须补：房间条目点「查看」→ `FubenRoomDlg` → `UserModelComp.showPlayer` 裸解 `equipList/cpEquipList`
 * 并按 modelId 拼 `uiplayer/*_L|_R` Spine；旧载荷这两张表是空 repeated（0 字节 ⇒ 客户端 undefined）+
 * `currEquipUse=0` ⇒ 模型 id 落空，双 MuMu 100% 原生 SIGSEGV。这里按玩家真实穿戴页下发，
 * 与 playerview.viewPlayerOf（「查看玩家」面板同源）保持同一口径：equipList=bag2、cpEquipList=bag3、currEquipUse=当前页。
 */
function roomMemberDetail(id: string): RoomPlayerDetail | null {
  const who = world.byId(id);
  if (!who) return null;
  // 房间是**热路径**（309/709 开本、303 广播都走它）：一条 throw 就会让整帧消失，
  // 表现为「309 收不到 / 201 不切图」（r322 Stage 2 实测过：成员 items 缺字段时就是这样）。
  // 所以这里逐项兜底，任何一项取不到就退回空表，绝不让异常冒到 handler 外面。
  // batch62：房间成员/伙伴与 playerview.viewPlayerOf 同源（真实战力/装等/16 槽装备/外观字段）。
  try {
    return { view: viewPlayerOf(who) as unknown as Record<string, unknown> };
  } catch {
    const rowsOf = (bag: number) => {
      if (!Array.isArray(who.items) || !who.items.length) return [];
      try { return equipListOf(who, bag); } catch { return []; }
    };
    const use = Number((who as { equipUse?: number }).equipUse);
    return {
      equipList: rowsOf(2),
      cpEquipList: rowsOf(3),
      currEquipUse: use === 3 ? 3 : 2,
    };
  }
}

// 启动即注入：房间载荷（302/303/310/311/702/703 + fubenpush 的团队房间）统一带成员装备/外观明细。
setRoomDetailResolver(roomMemberDetail);

// batch62：伙伴池 = 同一账号内其他角色（真实等级/装等/战力/装备）；无可用角色时为空。
setPartnerPoolProvider((ownerId) => {
  const all = world.allPlayers();
  if (!ownerId) return all.slice();
  const owner = world.byId(ownerId) ?? all.find((p) => String(p.accountId ?? '') === String(ownerId));
  if (!owner) return [];
  return all.filter((p) => String(p.accountId ?? '') === String(owner.accountId ?? '') && p.id !== owner.id);
});

function pushMoneyAll(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [{ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) }], uuid);
}



function pushGoldAll(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [{ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) }], uuid);
}
function pushWalletAll(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [
    { key: 10001, value: String(p.money) },
    { key: 10002, value: String(p.money) },
    { key: 10003, value: String(p.gold) },
    { key: 10004, value: String(p.gold) },
  ], uuid);
}
function pushAttrs(ctx: Ctx, id: string, attrs: { key: number; value: string }[], _uuid = 0) {
  const cur = attrs.filter((a) => CURRENCY_KEYS.has(a.key));
  const rest = attrs.filter((a) => !CURRENCY_KEYS.has(a.key));
  // r301 官服通道分流（20261124-s1 全量普查）：
  //   · S2C_24 ParamChangeResp：官服 x2569 帧、每帧 27 键，键集全部是 20000..20092 家族
  //     （lv 20000 / exp 20006 / maxExp 20007 / zhanli 20024·20071 / 20049 计数…），随经验变化推送；
  //   · S2C_11 AttributeChangeResp：官服键集 1..33（战斗属性）+ 3016/3017/3023/3024/100026 + 24/25（HP/MP 战斗流）；
  //   · S2C_15 CurrencyChangeResp：10001..10066 货币族。
  // 旧实现把 20000 家族全塞进 11、且 24 只发给同场景别人（自己不收）——两处都与官服不符，这里按 key 分流。
  const param = rest.filter((a) => a.key >= 20000);
  const stat = rest.filter((a) => a.key < 20000);
  if (stat.length) ctx.send(11, { id, attrs: stat }, 0, 0);
  if (param.length) {
    const b24 = wvParamChangeResp(id, param);
    ctx.send(24, b24, 0, 0); // 官服同样把 24 发给自己（id = 玩家 19 位 id）
    // 第 189 轮：同场景别人也要看到这次参数变化（S2C_24 可带他人 id）
    if (ctx.player && id === ctx.player.id) for (const q of mpTargetsOf(id)) q.send(24, b24, 0, 0);
  }
  // 第 19Z 轮（P0）：S2C_15 **恒 uuid=0**，绝不继承请求 uuid。
  //
  // 根因（19S 诊断 + 19Z 复核）：客户端 client-hot/NetClient.ts 的 onDealMessage 里
  //   `_msgCallBackMap` 只按 uuid 单次消费、**不校验回包 msgId**：
  //     if(t>0&&this._msgCallBackMap.has(t)){ let n=this._msgCallBackMap.get(t); this._msgCallBackMap.delete(t); … }
  // 于是 15 只要带请求 uuid 且先到，就把本该由「应答帧」消费的回调抢走。C2S_53 强化就是被这一行抢的：
  //   回调拿到 CurrencyChangeResp 当 StrengthResps 用 ⇒ t.list 为 undefined ⇒ TypeError（RoleQiangHuaView.ts:16861）
  //   ⇒ 本地等级永不写回、is_continuous 卡 true、自动强化 0.1s 续跑排不上（19S §3 已用真 JS 复现）。
  //
  // 官服口径（1305 份抓包、3287 帧 S2C_15 全量普查，脚本 /workspace/.tmp/19z/{g15b,amap}.mjs）：
  //   · 3147/3287 帧 uuid=0（95.7%），其中就包括 53/61/67/68/54/472/71/943 这些强化锻造兑换的全部路径；
  //   · 余下 140 帧确实带请求 uuid，分两类：① 排在应答帧**之后**的货币补充推送（61/67/68/472/71/54/943，
  //     idx15 恒为 1）；② 官服自己也会「15 先于应答」的 10 帧（691×4 / 698×2 / 697 / 1514 / 1052 / 53×1），
  //     那正是本 bug 的官服实例（同一类错误，不能照抄）。
  // 结论：15 是纯推送，永远不需要 uuid；需要回调的请求一律由它自己的应答帧（或 ackCode）消费。
  // 实测 1095 个 handler 里没有一个是「只靠 15 送回调」的（tools/check-answer-uuid.mjs 静态断言）。
  if (cur.length) ctx.send(15, { id, attrs: cur }, 0, 0);
}

// 第 226 轮 / Batch 7B：wallet.ts 的 rcWalletCommit 走同一条属性下发通道；
// 这里在模块求值期注入一次（等价于原先的闭包捕获，任何 handler 之前完成）。
setWalletPushAttrs(pushAttrs);


// ── 玩家 buff：S2C_112 BuffResp（type 0 添加 / 1 移除），客户端 BuffManager.updateBuff 直接吃
const playerBuffs = new WeakMap<Ctx, Map<string, ActiveBuffEntry>>();

function pushFullPlayerSnapshot(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const r = applyExp(p, 0);
  const zhanli = zhanliOf(p);
  const bb = activeBuffBonusOf(ctx);
  const buffBaoJi = bb.baoJiRate || (hasBuff(ctx, 'ryhj') ? ryhjCritRate() : 0);
  ctx.send(11, {
    id: p.id,
    attrs: fullCombatAttrsOf(p, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, equipLvOf(p), strenBonus(p.strengLvs), buffBaoJi, { ...bb, baoJiRate: 0 }),
  }, 0, 0);
  ctx.send(24, wvParamChangeResp(p.id, fullParamAttrsOf(p, r, zhanli)), 0, 0);
  pushProgressTasks(ctx);
}


function hasBuff(ctx: Ctx, tId: string) {
  const m = playerBuffs.get(ctx);
  if (!m) return false;
  const now = Date.now();
  for (const b of m.values()) if (b.tId === tId && b.until > now) return true;
  return false;
}
function clearBuffClientEffects(ctx: Ctx, tId: string): void {
  const bRow = buffTableIndex().byId.get(tId);
  if (tId === 'emzh' && bRow?.buffSkill) {
    ctx.send(114, { intValue: 0, intValue2: 0, strValue: bRow.buffSkill, strValue2: '1' }, 0, 0);
  }
  const faliMap = ctx.player ? talentBonusOf(ctx.player).buffSkillFaliWeaken?.[tId] : undefined;
  if (faliMap) {
    for (const sid of Object.keys(faliMap)) {
      ctx.send(116, { intValue: 1, strValue: sid }, 0, 0);
    }
  }
}
function removeBuff(ctx: Ctx, tId: string): boolean {
  const m = playerBuffs.get(ctx);
  if (!m) return false;
  const pid = ctx.player?.id ?? '';
  let removed = false;
  for (const [oldUuid, old] of m) {
    if (old.tId !== tId) continue;
    m.delete(oldUuid);
    ctx.send(112, {
      id: pid,
      buffs: [{ layer: 1, uuid: oldUuid, tId: old.tId, type: 1, skillId: old.baseSkillId ?? '', releaserId: old.releaserId ?? pid, skillUUID: old.skillUUID ?? '', skillEffectId: '' }],
    }, 0, 0);
    removed = true;
  }
  return removed;
}
/** 26K TC-027：通用驱散 —— 按 BuffData.disperseIndex+causeType 移除并逐条推 S2C_112 移除帧。 */
function disperseBuffsFor(ctx: Ctx, causeType: 0 | 1, level: number): number {
  const m = playerBuffs.get(ctx);
  if (!m) return 0;
  const bIdx = typeof buffTableIndex === 'function' ? buffTableIndex() : null;
  const now = Date.now();
  const live = [...m.values()].filter((b) => b.until > now);
  const hit = disperseBuffs(live, (t) => bIdx?.byId.get(t), causeType, level);
  const pid = ctx.player?.id ?? '';
  let n = 0;
  for (const h of hit) {
    let hitUuid = '';
    for (const [u, b] of m) { if (b === h) { hitUuid = u; m.delete(u); break; } }
    ctx.send(112, { id: pid, buffs: [{ layer: h.layers ?? 1, uuid: hitUuid, tId: h.tId, type: 1, skillId: h.baseSkillId ?? '', releaserId: h.releaserId ?? pid, skillUUID: h.skillUUID ?? '', skillEffectId: '' }] }, 0, 0);
    if (typeof clearBuffClientEffects === 'function') clearBuffClientEffects(ctx, h.tId);
    n += 1;
  }
  if (n > 0 && typeof pushFullPlayerSnapshot === 'function') pushFullPlayerSnapshot(ctx);
  return n;
}

/** 26K TC-027：pars 控制位查询（move/attack/skill/freeze 非 0 的有效 buff；cBuffType 仅影响客户端钳制上限 ∞，服务端只判存在）。 */
function hasControlBuff(ctx: Ctx, kind: 'move' | 'attack' | 'skill' | 'freeze'): boolean {
  const m = playerBuffs.get(ctx);
  if (!m) return false;
  const bIdx = typeof buffTableIndex === 'function' ? buffTableIndex() : null;
  if (!bIdx) return false;
  const now = Date.now();
  for (const b of m.values()) {
    if (b.until <= now) continue;
    const pars = bIdx.byId.get(b.tId)?.pars;
    if (pars && (pars[kind] ?? 0) > 0) return true;
  }
  return false;
}

function pushBuff(ctx: Ctx, tId: string, wireMs: number, skillId = '', skillUUID = '', timerMs = wireMs, releaserId = '') {
  const pid = ctx.player?.id ?? '';
  const relId = String(releaserId || pid);
  const m = playerBuffs.get(ctx) ?? new Map<string, ActiveBuffEntry>();
  playerBuffs.set(ctx, m);
  const bIdx = typeof buffTableIndex === 'function' ? buffTableIndex() : null;
  const ch = bIdx?.byId.get(tId)?.channel || '';
  const bRow = bIdx?.byId.get(tId);
  const existing = [...m.values()].find((old) => old.tId === tId);
  const stack = applyBuffStack(bRow?.counter ?? 0, existing?.layers ?? 0, bRow?.count ?? 1);
  // 同一 tId 续放时先覆盖旧计时器；同 channel 互斥姿态（如 sqsPose 下 zynhPose/ssyzPose）移除旧条目并通知客户端
  for (const [oldUuid, old] of m) {
    if (old.tId === tId) {
      m.delete(oldUuid);
      if ((bRow?.deleteMode ?? 0) !== 0 && !stack.refresh) { ctx.send(112, { id: pid, buffs: [{ layer: stack.layers, uuid: oldUuid, tId: old.tId, type: 1, skillId: old.baseSkillId ?? '', releaserId: old.releaserId ?? pid, skillUUID: old.skillUUID ?? '', skillEffectId: '' }] }, 0, 0); }
    } else if (ch && bIdx?.byId.get(old.tId)?.channel === ch) {
      m.delete(oldUuid);
      ctx.send(112, {
        id: pid,
        buffs: [{ layer: 1, uuid: oldUuid, tId: old.tId, type: 1, skillId: old.baseSkillId ?? '', releaserId: old.releaserId ?? pid, skillUUID: old.skillUUID ?? '', skillEffectId: '' }],
      }, 0, 0);
    }
  }
  const uuid = `b-${tId}-${Date.now().toString(36)}`;
  m.set(uuid, { tId, baseSkillId: skillId, skillUUID, releaserId: relId, until: timerMs > 0 ? Date.now() + timerMs : Number.MAX_SAFE_INTEGER, layers: stack.layers });
  ctx.send(112, {
    id: pid,
    buffs: [{ layer: stack.layers, uuid, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: relId, skillUUID, skillEffectId: '' }],
  }, 0, 0);
  ctx.log(`BUFF ADD ${tId} ${wireMs}ms`);
  if (timerMs > 0) {
    setTimeout(() => {
      if (!m.has(uuid)) return;
      m.delete(uuid);
      ctx.send(112, {
        id: pid,
        buffs: [{ layer: 1, uuid, tId, type: 1, skillId, releaserId: relId, skillUUID, skillEffectId: '' }],
      }, 0, 0);
      if (typeof clearBuffClientEffects === 'function') clearBuffClientEffects(ctx, tId);
      if (typeof pushFullPlayerSnapshot === 'function' && tId !== 'combatState' && tId !== 'itemRecoveryHp' && tId !== 'pvp_jianshang') pushFullPlayerSnapshot(ctx);
      ctx.log(`BUFF EXPIRE ${tId}`);
    }, timerMs);
  }
}

let aoiSeq = 0;

/** r320：玩家自身 Tick（回蓝/进食/回血/任务/剧情/红点/AOI 补怪/视野增量）。与怪物 AI 解耦。 */
function startPlayerTick(ctx: Ctx) {
  if (ctx.playerTimer) return;
  let busy = false;
  const tickMs = Math.max(100, Math.round(AI_TICK / TIME_SCALE));
  ctx.playerTimer = setInterval(() => {
    if (busy || !ctx.player) return;
    busy = true;
    try { playerTick(ctx); } catch (e) { ctx.log('AI ERROR', (e as Error).message); } finally { busy = false; }
  }, tickMs);
  // batch47：伙伴跟随帧单独 200ms 节奏（playerTick 是 1000ms，跟不上玩家 5 格/秒的步频）。
  // 只做归队走点，出手/技能仍在 playerTick → companionTick 里。
  if (ctx.companionTimer) clearInterval(ctx.companionTimer);
  ctx.companionTimer = setInterval(() => {
    if (!ctx.player) return;
    try { companionFollowTick(ctx); } catch (e) { ctx.log('COMPANION FOLLOW ERROR ' + (e as Error).message); }
  }, Math.max(50, Math.round(COMPANION_FOLLOW_MS / TIME_SCALE)));
}

/**
 * r320：场景怪物 AI Tick。每场景一个定时器（不再每连接一个），驱动该场景内**全部**怪物。
 * 单连接时 peers 恰为 {ctx}，行为与 r319 的 aiStep 逐字节等价。
 */
function startSceneAI(scene: SceneInstance) {
  if (scene.aiTimer) return;
  let busy = false;
  const tickMs = Math.max(100, Math.round(AI_TICK / TIME_SCALE));
  scene.aiTimer = setInterval(() => {
    if (busy) return;
    busy = true;
    try { sceneStep(scene); } catch (e) {
      const any = [...scene.peers][0];
      if (any) any.log('SCENE AI ERROR', (e as Error).message);
    } finally { busy = false; }
  }, tickMs);
}

/** 场景内可见该坐标的连接（AOI 半径内；单连接时恒为自己）。 */
function sceneAudience(scene: SceneInstance, x: number, y: number, except?: Ctx): Ctx[] {
  const out: Ctx[] = [];
  for (const q of scene.peers as unknown as Set<Ctx>) {
    if (q === except || !q.player) continue;
    if (Math.hypot(q.px - x, q.py - y) > AOI_RADIUS) continue;
    out.push(q);
  }
  return out;
}

/** r320：场景内除自己以外的可见连接（S2C_111 扇出用；施法者自己由调用方单独发一帧）。 */
function sceneOthers(ctx: Ctx, x: number, y: number): Ctx[] {
  const sc = ctx.scene;
  return sc ? sceneAudience(sc, x, y, ctx) : [];
}

function aggroOf(mdef: MonsterDef | undefined): number {
  const v = mdef && mdef.alertDistance ? mdef.alertDistance : 0;
  if (!v) return 3.5;
  // 配置里单位比格子大（lv1 是 10），按 /2 折算后夹在 2.5~5 格
  return Math.min(AGGRO_MAX, Math.max(AGGRO_MIN, v / 2));
}

function sendMonsterStep(ctx: Ctx, m: MonsterState, nx: number, ny: number) {
  const fr = m.x;
  const fy = m.y;
  // r296：官服 13 帧一帧多步（点数 2~5）。从起点到终点按 Bresenham 式直线插步，
  // 每步一个点（含起点），帧形与官服「75,35→74,35→73,35」一致。
  const steps = Math.max(1, Math.max(Math.abs(nx - fr), Math.abs(ny - fy)));
  m.x = nx; m.y = ny;
  // 客户端要求 points 至少 2 个点：Thing.addWalkPath 只读 points[1] 当终点，单点帧会让
  // 目标节点位移到 NaN ⇒ 怪物从画面上消失（真机实测：怪走一步就看不见）。
  // px/py 与 combatlog.ts 的 clPos2Pt 同口径：px 右正、py 上负，各 +0.5 格居中。
  // px/py 必须与客户端自己发出的 C2S_13 同口径（实测：x=171,y=16 → px≈10316, py≈1011，
  // 即 px≈x*60、py≈y*60 且 py 为正）；写反号会让怪被插值到画面外。
  // 客户端 Thing.addWalkPath 取 points[1]，并把线上下发值转成 Cocos 坐标时对 py 取负：
  //   notifyWalk(dir, {x,y}, {x: e.px, y: -e.py})
  // 而 ThingUtils.logicPos2PixesPos(x,y) = { x:(x+.5)*CELL_WIDTH, y:-(y+.5)*CELL_HEIGHT }
  // ⇒ 线上 px/py 必须是「格心 × 60 的正数」，py 写负号会把怪插到画面另一侧（看不见但能打人）。
  const pt = (x: number, y: number) => ({ x: Math.trunc(x), y: Math.trunc(y), px: Math.round((x + 0.5) * 60), py: Math.round((y + 0.5) * 60) });
  // r296：官服多点路径（点数 2~5）。把起终点直线插步：points[i] = 起点 + i/steps × 位移，
  // 末点必为 (nx,ny)。官服「86,39→85,38→84,37」即 2 步直线。
  const pts: ReturnType<typeof pt>[] = [pt(fr, fy)];
  for (let s = 1; s <= steps; s++) {
    const ix = Math.round(fr + ((nx - fr) * s) / steps);
    const iy = Math.round(fy + ((ny - fy) * s) / steps);
    pts.push(pt(ix, iy));
  }
  // r320：怪物移动帧扇给同场景 AOI 内所有人（单连接时集合恰为 {ctx}，帧与 r319 完全一致）。
  const body = {
    ...(blankResp(13) ?? {}),
    id: m.id,
    mapId: String(ctx.player!.mapId),
    points: pts,
  };
  ctx.send(13, body, 0, 0);
  for (const q of sceneOthers(ctx, m.x, m.y)) q.send(13, body, 0, 0);
}

/**
 * r320：场景怪物 AI。r319 的 aiStep 怪物段原样搬来，只把「唯一玩家 ctx」换成「按仇恨/距离选出的目标 tc」，
 * 并把单播帧（S2C_13 移动 / S2C_111 出招）改成「同场景 AOI 内扇出」。
 *
 * 单连接等价性（零回归的关键）：
 *   · 场景里只有一个存活 peer 时，目标恒为它，dist/aggroR/provoked/hostiles 全部与原逻辑同值；
 *   · 无存活 peer（原 r319 的 `ctx.dead` 早退）时整只怪 `continue`，连巡逻都不跑 —— 与旧行为逐帧一致；
 *   · 扇出集合在单连接下恰为 `{ctx}`，帧内容与顺序不变。
 */
function sceneStep(scene: SceneInstance) {
  const now = Date.now();
  const alive: Ctx[] = [];
  for (const q of scene.peers as unknown as Set<Ctx>) if (q.player && !q.dead) alive.push(q);
  // batch46D3：怪物目标候选 = 存活玩家 + 其存活伙伴（官服 f1012：怪/Boss 的 S2C_111 actors 含两名伙伴）。
  // 嘲讽（tauntUntil）优先于仇恨目标（hateTargetId），二者都不命中时选最近候选（玩家/伙伴同口径）。
  type MobTarget =
    | { kind: 'player'; id: string; ctx: Ctx }
    | { kind: 'companion'; id: string; owner: Ctx; cp: CompanionState };
  const targetXOf = (t: MobTarget): number => t.kind === 'player' ? (Number(t.ctx.px) || 0) : (Number(t.cp.x) || 0);
  const targetYOf = (t: MobTarget): number => t.kind === 'player' ? (Number(t.ctx.py) || 0) : (Number(t.cp.y) || 0);
  const targetCtxOf = (t: MobTarget): Ctx => t.kind === 'player' ? t.ctx : t.owner;
  const targetNameOf = (t: MobTarget): string => t.kind === 'player' ? String(t.ctx.player?.name ?? '') : String(t.cp.def?.name ?? '');
  const mobTargets: MobTarget[] = [];
  for (const q of alive) mobTargets.push({ kind: 'player', id: String(q.player!.id), ctx: q });
  for (const q of alive) {
    for (const cp of q.companions ?? []) {
      if (Number(cp.hp) > 0) mobTargets.push({ kind: 'companion', id: String(cp.id), owner: q, cp });
    }
  }
  const findMobTarget = (id: string | undefined): MobTarget | null =>
    id ? (mobTargets.find((t) => t.id === String(id)) ?? null) : null;
  // r320 Stage 2（拍板 3）：120s 过期掉落每 5 秒扫一次（用任意在线 peer 的 ctx 广播 S2C_21）。
  // 没有在线 peer 的场景由 sceneDestroy 直接清表，不需要跑过期。
  if (now - scene.lastDropScanAt >= 5000) {
    scene.lastDropScanAt = now;
    const expired = sceneExpireDrops(scene, now);
    if (expired.length && alive.length) broadcastDropRemoval(alive[0], expired);
  }
  // r319 的 `if (ctx.dead) return`：没有可攻击目标时怪物完全静止（不巡逻、不出招）
  if (!alive.length) return;
  const mapId = String(scene.mapId ?? '');
  const officialMap = !!OFFICIAL_SPAWNS.instances[mapId]?.length;
  const aoi = !officialMap && aoiEnabledFor(mapId);
  const vision = officialMap ? OFFICIAL_AOI_RADIUS : AGGRO_VISION;
  // r362 Batch 18F（P0）：野外图口径 = AOI 环图 ∪ 官方点位图 ∪ 官方实例图。
  // 18E 诊断 §1.2：封顶原先写成 `aoi &&`，而官方点位图/官方实例图都是 aoi=false ⇒ AGGRO_MAX_HOSTILE
  // 对 m1001（6 点 ×5 只）与 m1003/m1005（官方实例）是**死代码**，一簇 5 只同时扑上来（实测 5/5 全仇恨）。
  // 副本/活动/剧情/公会龙/魔塔仍是「首领必须能全部一起上手」，不进这个口径（否则 S2C_1501 链路断）。
  // r385 Batch 20L：副本/团本里的怪**不吃野外同屏出手封顶**。旧判据只看 aoi/official/官方点位，
  //   而 20A 起 f1001/fmj1001 等副本也有 OFFICIAL_POINTS（Boss 点）⇒ 被误判成野外图，
  //   只有 2 只怪能 hostile，Boss 排在队尾永远不出手（隔离服实测 fmj1001 22s 零技能）。
  //   与本文件下方「副本首领仍不设上限」的原注释一致：副本图 wildMap 恒 false，只保留牵引绳等通用逻辑。
  const wildMap = !isCopyMap(mapId) && !fwIsTeamMap(mapId) && (aoi || officialMap || !!OFFICIAL_POINTS[mapId]?.length);
  // AGGRO_MAX_HOSTILE 按「目标玩家」分别计数（单连接时与全局计数等价）
  const hostiles = new Map<number, number>();
  const hostileOf = (c: Ctx) => hostiles.get(c.connId) ?? 0;
  // r367 Batch 18L（P0）：封顶数的是**非目标**怪；玩家当前目标额外占一个名额（总出手 ≤ cap+1）。
  const nonFocus = new Map<number, number>();
  const nonFocusOf = (c: Ctx) => nonFocus.get(c.connId) ?? 0;
  // r367 Batch 18L（P0）：玩家当前目标 = 最近一次**直接攻击**的那只怪（lastTargetId/At 由 C2S_111 写）。
  // 只有它可以突破 AGGRO_MAX_HOSTILE；其余被波及（provoked）的怪一律排队原地。
  const focusOf = (c: Ctx): { id: string; live: boolean } | null => {
    const id = String(c.player?.lastTargetId ?? '');
    if (!id) return null;
    return { id, live: focusStillLive(c.player?.lastTargetAt, now, PROVOKED_MS) };
  };
  // r362 Batch 18F（P0）：占格表（每 tick 重建）。18E §1.2：追击落点原先是 round(怪+单位向量×step)，
  // 无任何占用检查 ⇒ 5 只从同一簇算出的落点收敛到同一格（实测 (28,10)×3 + (29,10)×2）。
  // 这里按场景记「本 tick 已被哪只怪占住」，后处理的怪必须顺延到次近空格。
  const claims = new CellClaims();
  const claimScope = scene.key;
  // 先一次性登记「所有活怪当前站哪格」，再逐只跑 AI：否则先处理的怪会以为后处理怪的格子是空的，
  // 直接走上去（刷怪几何本来不重叠，但重生/巡逻回位后可能短暂同格）。
  for (const m0 of scene.monsters.values()) if (!m0.dead) claims.claim(claimScope, m0.x, m0.y, m0.id);
  // r362 Batch 18F：封顶名额先留给「已经在打」的怪（否则每 tick 按 Map 插入序抢名额，
  // 会出现 A 打两下、B 顶掉 A、A 再顶回 B 的抖屏）。provoked（被玩家打过）本来就不占名额。
  // 这里只预留给「已仇恨且仍在索敌圈内」的非 provoked 怪，最多 AGGRO_MAX_HOSTILE 个。
  const reserved = new Set<string>();
  if (wildMap) {
    for (const m0 of scene.monsters.values()) {
      if (m0.dead || reserved.size >= AGGRO_MAX_HOSTILE) continue;
      if ((m0.provokedUntil ?? 0) > now) continue;
      if ((m0.hateUntil ?? 0) <= now) continue;
      const reservedId = (m0.tauntUntil ?? 0) > now && m0.tauntTargetId ? m0.tauntTargetId : m0.hateTargetId;
      const tgt = findMobTarget(reservedId);
      if (!tgt) continue;
      if (Math.hypot(targetXOf(tgt) - m0.x, targetYOf(tgt) - m0.y) > AOI_AGGRO_R) continue;
      reserved.add(m0.id);
    }
  }
  // r367 Batch 18L（P1）：贴身落点最小中心距（MIN_PAIR_DIST=1.5 格，官服 lv1 段实测 1.78）。
  // 占格表（claims）只能保证「不同整数格」，相邻格中心距恒 1.0 ⇒ 必须再按浮点格心过滤一次。
  // placed 随每步/每次重生增量维护（见 stepMonster），本 tick 开始时先把所有活怪当前格心登记进去。
  const placed: Array<{ x: number; y: number }> = [];
  const placedAt = new Map<string, { x: number; y: number }>();
  for (const m0 of scene.monsters.values()) {
    if (m0.dead) continue;
    const rec = { x: m0.x, y: m0.y };
    placed.push(rec);
    placedAt.set(m0.id, rec);
  }
  // 传进 pickFreeCell 的占位表要排除自己（否则自己的当前位置会把自己拦住）。
  const occupiedFor = (id: string): Array<{ x: number; y: number }> => {
    const self = placedAt.get(id);
    return self ? placed.filter((c) => c !== self) : placed;
  };
  // 走一步并把占格迁移到新格（旧格腾出、新格先占先得）。占格是 AI 状态，帧推送仍是 sendMonsterStep。
  const stepMonster = (tc: Ctx, m: MonsterState, nx: number, ny: number): void => {
    claims.release(claimScope, m.x, m.y, m.id);
    sendMonsterStep(tc, m, nx, ny);
    claims.claim(claimScope, m.x, m.y, m.id);
    // r367 Batch 18L（P1）：贴身落点的最小中心距按「浮点格心」判，所以每步都把新位置记进占位表。
    // 先删旧位置（同一只怪只留一条），否则它自己的历史位置会把自己拦住。
    const prev = placedAt.get(m.id);
    if (prev) { const i = placed.indexOf(prev); if (i >= 0) placed.splice(i, 1); }
    const rec = { x: nx, y: ny };
    placed.push(rec);
    placedAt.set(m.id, rec);
  };

  // r385 Batch 20L：怪物伤害结算（普攻与 Boss 技能共用）。原为普攻分支内联代码，逐字搬出、行为不变；
  //   只多两个可选参数 skillId/skillName（Boss 技能帧与死亡快照用真实技能 id，普攻仍 23001001）。
  const applyMonsterHit = (tc: Ctx, m: MonsterState, mdef: MonsterDef | undefined, hit: number, monCrit: boolean, skillId = MONSTER_SKILL, skillName = ''): void => {
    const p = tc.player!;
    const { remainingHit } = absorbLhzqDamage(tc, hit);
    tc.hp = Math.max(0, tc.hp - remainingHit);
    p.lastHurtAt = now; // 脱战回血计时（见 playerTick 开头）
    if (tc.hp === 0 && !tc.dead) {
      // 进入死亡：血量归零 + net_dead=1，客户端会弹复活面板（ReliveBianQiangDlg）
      tc.dead = true;
      p.hp = 0;
      // 第 197 轮：S2C_340 死亡次数（只统计当前副本图）。
      fsDie(p, String(p.mapId ?? ''));
      // 第 189 轮 Batch-B1：落下最后一次死亡快照，C2S_123（复活变强面板）从这里取值。
      // damageInfo 必须至少 1 行（客户端 showDieInfo 裸读 [length-1].targetId）。
      p.lastDeath = {
        totalDamage: hit,
        overDamage: 0,
        skillId,
        skillName: skillName || String(mdef?.name ?? ''),
        damageInfo: [{ time: String(Date.now()), targetId: m.id, hurtHPNum: hit, targetName: String(mdef?.name ?? m.id), curHp: 0, type: 0, attackResult: monCrit ? 2 : 1, skillId }],
      };
      world.save();
      tc.log('PLAYER DEAD');
      // r320：倒地状态要扇给同场景其他人（他们头顶血条 + ReliveWaitEff 依赖这条）。
      // 但 953/1501/1791 三条死亡弹窗**绝不扇出**：它们无条件把收到者的 net_dead 置 true 并弹复活框。
      const deathBody = { id: p.id, attrs: [{ key: ATT.currHp, value: '0' }, { key: ATT.dead, value: '1' }] };
      tc.send(11, deathBody, 0, 0);
      for (const q of sceneAudience(scene, tc.px, tc.py, tc)) q.send(11, deathBody, 0, 0);
      if (isCopyMap(String(p.mapId ?? '')) || fwIsTeamMap(String(p.mapId ?? ''))) broadcastCopyView(tc);
      // 第 191 轮：953 复活变强弹窗（通用）。客户端 showDlg(ReliveBianQiangDlg, t) 只把 t 当 data 透传，
      // 真正的死亡快照走已在实现的 C2S_123；OLD 表没有 953 resp ⇒ 仅 HOT 下发。
      // 第 261 轮：TBC 活动图（S_f1019/20/21）与世界 Boss 图（shiJieBossData.mapId=fns005）改弹
      //   TBCEveReliveDlg 族（1501 / 1791）——两种面板互斥，否则客户端会同时弹两个复活面板。
      //   击杀者名取 MonsterData.name、伤害取本次 hit；老表没有 1501/1791 的 resp ⇒ isHot() 门控，
      //   老表下既不弹 TBC 面板也不弹 953（953 老表同样没有 resp），只留日志。
      // 第 261 轮记账：推送点写成字面量（1501/1791）而不是 ids.push 变量 ——
      //   覆盖率门禁 check-coverage-hot.mjs 是按字面量 msgId 静态扫描 send/push 的，
      //   写成变量会被算成「未下发」，S2C 缺口数字就不会跟着真实现下降。
      const tbKind = tbReliveKindOf(String(p.mapId ?? ''));
      if (tbKind) {
        const tbBody = tbReliveBody(String(p.mapId ?? ''), String(mdef?.name ?? m.id), hit);
        if (tbKind === 'tbceve') {
          tc.push(1501, tbBody, 0, 0);
          tc.log(`TB RELIVE 1501 kind=${tbKind} map=${String(p.mapId ?? '')} killer=${String(mdef?.name ?? m.id)} dmg=${hit}`);
        } else if (tbKind === 'worldboss') {
          tc.push(1791, tbBody, 0, 0);
          tc.log(`TB RELIVE 1791 kind=${tbKind} map=${String(p.mapId ?? '')} killer=${String(mdef?.name ?? m.id)} dmg=${hit}`);
        } else {
          tc.log(`TB RELIVE skip(old proto) kind=${tbKind} map=${String(p.mapId ?? '')} exitIds=${TB_RELIVE_IDS[tbKind].exit}`);
        }
      } else {
        // 第 285 轮：客户端 `buildDisplayText(t)` 对「对象体」走
        //   `E.getText('SCRIPTFANYI001209', t.strValue, t.intValue2)`，模板是 `%s[%s级] 击杀了您` ⇒
        //   strValue 必须是击杀者名、intValue2 必须是击杀者等级。此前填 mapId + 0，真机渲染成
        //   「m1003[0级] 击杀了您」（同弹窗的「伤害来源」用的是 lastDeath.damageInfo，所以是对的）。
        //   intValue 是复活等待秒数（客户端 getReviveConfig 按 1e3*t.intValue 取），留 0 表示走表配置。
        tc.push(953, { intValue: 0, intValue2: Number(mdef?.lv ?? 0), strValue: String(mdef?.name ?? m.id) }, 0, 0);
      }
      // 兜底：没收到 C2S_22 就自动复活，避免卡在死亡面板。
      // 第 269 轮：客户端面板的「安全复活」倒计时是 60 秒，服务端 12 秒就复活会造成
      // 「面板还在倒计时、人已经站起来再被打死」的观感；副本内超时按安全复活处理（回城），
      // 野外图仍 12 秒原地复活。
      // r320：定时器登记进场景，场景销毁（断线/切图/无人）时统一取消，避免向已关闭连接写状态。
      sceneAddTimer(scene, setTimeout(() => {
        if (!tc.dead) return;
        const m2 = String(tc.player?.mapId ?? '');
        if (isCopyMap(m2) || isActFuBen(m2)) {
          revivePlayer(tc, 'auto-timeout exit');
          const back = getMap(String(tc.player?.returnMapId ?? '')) ? String(tc.player?.returnMapId) : 'm1001';
          tc.roomId = undefined;
          enterMapAt(tc, back, NaN, NaN, 0);
          tc.log(`RELIVE AUTO EXIT ${m2} -> ${back}`);
        } else {
          revivePlayer(tc, 'auto-timeout');
        }
      }, 60000));
    } else {
      p.hp = tc.hp;
    }
  };
  // batch46D3：伙伴承伤（怪物普攻 / Boss 技能共用）。防御取 S2C_16 attrs key2，沿用既有护甲减伤公式；
  // 官服 f1012 伙伴受击 hurt 1~3、HP 经 111 actor.curHp 与随后 S2C_11 key24 同步；全程无死亡样本 ⇒ 1 血保底不死亡。
  const applyCompanionHit = (owner: Ctx, cp: CompanionState, rawHit: number, skillId: string, skillName: string, m: MonsterState): { hurt: number; hp: number } => {
    const dmg = mitigateWithReduction(rawHit, companionDefenseOf(cp.def), 0);
    const res = companionApplyHurt(cp.hp, dmg);
    cp.hp = res.hp;
    // batch49：挨打即进入交战态（官服挨打后会继续治疗 +5~10s，之后彻底静默）。
    cp.combatAt = Date.now();
    owner.log('MOB HIT COMPANION ' + m.id + ' -> ' + cp.id + ' skill=' + skillId + (skillName ? '(' + skillName + ')' : '')
      + ' hurt=' + res.hurt + ' hp=' + cp.hp + '/' + cp.maxHp);
    return res;
  };
  for (const m of scene.monsters.values()) {
    if (m.dead) continue;
    const mdef = getMonster(m.tId);
    // r385 Batch 20L：Boss 技能结算。官服帧序（captures/official/20261123-1902，稀有 Xy1005102 的 24001018）：
    //   11:05:02.218 S2C_111{skillId:24001018, startSing:1, actors:[{hurt:0,attackResult:0}]}
    //   11:05:05.442 S2C_111{skillId:24001018, startSing:0, actors:[{hurt:1427,attackResult:1,death:1}]}
    // 即「读条起手帧 → castingTime 后同一 skillId 的伤害帧」；这里到点后的第一个 tick 结算。
    if (m.casting) {
      if (now < m.casting.endsAt) continue;
      const cast = m.casting;
      m.casting = undefined;
      const mdefC = getMonster(m.tId);
      const sxPx = Math.round((m.x + 0.5) * 60);
      const syPx = Math.round((m.y + 0.5) * 60);
      const rxPx = Math.round((cast.releaseX + 0.5) * 60);
      const ryPx = Math.round((cast.releaseY + 0.5) * 60);
      // 22E-2：读条结束那一刻按玩家当前位置、起手锁定的释放点与朝向重新筛选；范围内没人就谁也不打。
      const hitObjs = skillTargets(
        cast.shape, cast.radius, cast.halfAngle,
        { x: cast.releaseX, y: cast.releaseY }, cast.dirRad,
        mobTargets.map((t) => ({ t, x: targetXOf(t), y: targetYOf(t) })),
      );
      const actors: Record<string, unknown>[] = [];
      const hitComps: Array<{ owner: Ctx; cp: CompanionState }> = [];
      for (const { t } of hitObjs) {
        if (t.kind === 'player') {
          const q = t.ctx;
          if (!q.player || q.dead) continue;
          const raw = (mdefC ? rollAttack(mdefC) : MONSTER_HIT) * (cast.damagePct / 100);
          const dmg = mitigateWithReduction(raw, combatStatsOf(q.player).defense, activeBuffBonusOf(q).jianShangRate + talentBonusOf(q.player).jianShangRate);
          applyMonsterHit(q, m, mdefC, dmg, false, cast.skillId, cast.name);
          actors.push({ id: q.player.id, curHp: q.hp, hurt: dmg, attackResult: 1, status: 1, death: q.hp === 0 ? 1 : 0, hatredName: '', monsterExp: 0 });
        } else {
          const cp = t.cp;
          if (!(Number(cp.hp) > 0)) continue;
          const raw = (mdefC ? rollAttack(mdefC) : MONSTER_HIT) * (cast.damagePct / 100);
          const res = applyCompanionHit(t.owner, cp, raw, cast.skillId, cast.name, m);
          hitComps.push({ owner: t.owner, cp });
          actors.push({ id: cp.id, curHp: res.hp, hurt: res.hurt, attackResult: 1, status: 1, death: 0, hatredName: '', monsterExp: 0 });
        }
      }
      const body = {
        id: m.id, skillId: cast.skillId, time: Date.now(), dir: cast.dir,
        startSing: 0, transient: 0, attackType: 0, needChong: 0,
        targetPixesX: 0, targetPixesY: 0, castingTime: 0,
        selfX: sxPx, selfY: syPx, releaseX: rxPx, releaseY: ryPx,
        targetId: '', targetX: rxPx, targetY: ryPx, actors,
      };
      for (const q of scene.peers as unknown as Set<Ctx>) if (q.player) q.send(111, body, 0, 0);
      for (const h of hitComps) pushCompanionAttrs(h.owner, h.owner, h.cp, ['hp', 'mp']);
      [...(scene.peers as unknown as Set<Ctx>)][0]?.log('BOSS SKILL HIT ' + m.id + ' ' + cast.skillId + ' targets=' + actors.length
        + ' hits=' + actors.map((a) => String(a.id) + ':' + a.hurt).join(','));
      continue;
    }
    // ── 目标选择：嘲讽目标 > 仇恨目标 > 最近候选（存活玩家/伙伴同口径，batch46D3）──
    let tt: MobTarget | null = null;
    if ((m.tauntUntil ?? 0) > now && m.tauntTargetId) {
      tt = findMobTarget(m.tauntTargetId);
      if (!tt) m.tauntTargetId = undefined;
    }
    if (!tt && m.hateTargetId) {
      tt = findMobTarget(m.hateTargetId);
      // 仇恨目标已离场/倒地：清掉，回落最近目标
      if (!tt) m.hateTargetId = undefined;
    }
    let best = Infinity;
    if (!tt) {
      for (const t of mobTargets) {
        const d = Math.hypot(targetXOf(t) - m.x, targetYOf(t) - m.y);
        if (d < best) { best = d; tt = t; }
      }
    }
    if (!tt) continue;
    const ownerCtx0 = targetCtxOf(tt);
    const tId = tt.id;
    const tX = targetXOf(tt);
    const tY = targetYOf(tt);
    const dx = tX - m.x;
    const dy = tY - m.y;
    const dist = Math.hypot(dx, dy);
    // 第 267 轮：未被打过的怪只在贴身（AGGRO_MIN=2.5 格）才主动咬人；
    // 只有被玩家打过（hateUntil 续期）的怪才按 aggroOf() 的 3.5~5 格追人。
    // r362 Batch 18F：provoked = 「被**玩家**打过」（豁免封顶）；hateUntil 只是「正在战斗」（含自己出手）。
    // 18F 首跑实测：旧实现把怪物自己出手也算 provoked ⇒ 2 只咬人后变豁免、名额腾空、第 3 只又扑上来
    //（22s 内 engaged=3）。官服口径是「被玩家打到的怪照常反击」，怪物主动咬人不该豁免封顶。
    const hateActive = (m.hateUntil ?? 0) > now;
    let provoked = (m.provokedUntil ?? 0) > now;
    // batch34（2026-12-13，batch31 报告 §4.2/§4.5）：废除 r362 的 6 格牵引绳硬脱战。官服证据：
    //   Boss4 从出生点追出 14.14 格后一帧 S2C_13 连续寻路走回出生点（seq31424，归巢点=出生点）；
    //   普通怪最大位移 11.4 格；脱战不回血（S2C_17 curHp 全程单调不增，§4.5）。
    // 新脱战口径（仇恨保持时长沿用 HATE_MS=30s 不变）：仇恨消退后若离家 > PATROL_RADIUS 则置回巢标记
    //   （leashUntil，下方 returning 分支走回家路径；到点后恢复巡逻）。回巢途中**不回血**、不主动索敌；
    //   途中被打（combat_scene 伤害路径重写 hateUntil/provokedUntil）即重新进战 —— 回巢标记在下方
    //   受击续期处清除，不在此处误杀。无距离硬闸：怪可追出 10+ 格，但玩家脱离仇恨窗口后它必走回出生点。
    //   （r362 的追击预算 chaseGain 与「追不动脱战」chaseStuck 一并废除：其判据建立在野外「未仇恨怪
    //    持续追击样本 0」的旧拟合上，与 batch31 副本证据（怪持续追击可达 14 格、无硬 leash）冲突，故不再触发脱战；
    //    chaseGain/chaseStuck 字段保留兼容探针，回巢卡死兜底另用 returnStuck 计数，见 returning 分支。）
    const home = { x: m.homeX ?? m.x, y: m.homeY ?? m.y };
    const distHome = Math.hypot(m.x - home.x, m.y - home.y);
    const chaseLimit = wildMap ? Math.min(aggroOf(mdef), AOI_AGGRO_R) : aggroOf(mdef);
    if (dist <= ATTACK_RANGE) { m.chaseGain = 0; m.chaseStuck = 0; }
    const hateGone = !hateActive && !provoked;
    if (hateGone && distHome > PATROL_RADIUS && (m.leashUntil ?? 0) <= now) {
      // 回巢截止 = 一个足以走完的预算（回巢按追击节拍 2s/帧、每帧 1~3 格，14 格约 7 帧 ≈ 14s）。
      // 留 90s 余量主要兜「寻路失败」：到点清标记走普通巡逻位移（见下方兜底），标记本身不决定回血——
      // 怪物路径上本就无任何回血代码（batch31 §4.5：官服无脱战回血，我方同样没有）。
      m.leashUntil = now + Math.round(90000 / TIME_SCALE);
      if (process.env.AI_DEBUG) ownerCtx0.log(`RETURN ${m.id} ${m.x},${m.y} home=${home.x},${home.y} d=${distHome.toFixed(1)} hp=${m.hp}`);
    } else if (distHome <= PATROL_RADIUS && (m.leashUntil ?? 0) > 0) {
      m.leashUntil = 0; // 已回巢，恢复正常游走/索敌（回位点即出生点，与官服 seq31424 一致）
    }
    const returning = (m.leashUntil ?? 0) > now;
    // 索敌半径：野外图（AOI / 官方点位 / 官方实例）统一 min(aggroOf, AOI_AGGRO_R=2.5)。
    // 18E §1.2 原实现里官方点位图/实例图走的是 aggroOf()=5 格（alertDistance 20 ⇒ 10 ⇒ 夹到 5），
    // 比 AOI 图宽一倍，是「玩家没出手 5 只全进战斗」的直接原因。官服同口径：主动索敌 ≈ 0，
    // 走近才打（18E §2.3「玩家站桩 20s+ 的窗口里从 >2.5 格主动走进贴身圈的只有 1 只」）。
    // 副本/活动/剧情/公会龙/魔塔不受影响，仍按 MonsterData 配置射程（否则 Boss 永远不出手）。
    const aggroR = chaseLimit;
    // 回巢中的怪不索敌（否则玩家站在家门口时它会在 2.5 格边界上来回抽搐）
    // batch34：仇恨（hateUntil/provokedUntil）与「本 tick 是否允许出手」拆开 ——
    // 官服口径（batch31 §4.6）：同时出手上限 5 只只限出手节拍，不限仇恨/追击人数。
    // 本地形态：`chasing` = 有仇恨或在索敌圈内（决定追击移动）；`canHit` = chasing 且占到出手名额
    // （决定本 tick 能否站定出招/放技能）。排队怪（被封顶挡下）照常追人、不出招、不续仇恨，
    // 与官服「被围在外圈的怪仍仇恨玩家」一致。回巢中的怪不索敌（玩家站在家门口时它会在边界抽搐）。
    const chasing = !returning && (provoked || dist <= aggroR);
    let canHit = chasing;
    // r367 18L（P0）：**provoked 不再整体豁免封顶**。18I 诊断 §2.1/§2.2：玩家每 3.05s 自动普攻一次就把一只怪
    //   写进 provokedUntil（旧值 30s），豁免集合稳定 3~8 只 ⇒ 真机同时出手 4.0 只、47s 挨 282 伤害（243 血）
    //   ⇒ lv1 被围死。现在只有「玩家当前目标」（最近一次直接攻击的那只 + PROVOKED_MS 窗口）可以突破封顶。
    // batch34：cap 2→4 ⇒ 野外图同时出手 ≤ AGGRO_MAX_HOSTILE(4) + 目标 1 = 5（batch31 §4.6 副本实测上限 5、野外旧样本 6）。
    // 副本首领仍不设上限（wildMap=false），否则 S2C_1501 阵亡复活链路断。
    // 名额先给「已在本 tick 预留表里的、正在打的怪」：它续战不消耗新名额（见上方 reserved 的注释）。
    let isFocus = false;
    if (canHit && wildMap) {
      const focus = focusOf(ownerCtx0);
      isFocus = !!focus && focus.live && focus.id === m.id;
      if (!reserved.has(m.id) && !hostileAllowed({ wildMap, used: nonFocusOf(ownerCtx0), isFocus, cap: AGGRO_MAX_HOSTILE })) {
        canHit = false;
        // 排队不脱战：仇恨照常保留（hateUntil 不清、追击照常），仅本 tick 不出招。记一次 QUEUE 便于探针取证。
        if (process.env.AI_DEBUG) ownerCtx0.log(`QUEUE ${m.id} used=${nonFocusOf(ownerCtx0)} focus=${isFocus ? m.id : (focus?.id ?? '-')} provoked=${provoked}`);
      }
    }
    if (canHit) {
      hostiles.set(ownerCtx0.connId, hostileOf(ownerCtx0) + 1);
      if (!isFocus) nonFocus.set(ownerCtx0.connId, nonFocusOf(ownerCtx0) + 1);
    }
    // 续仇恨只给「能出手」的怪：排队怪的 hateUntil 不续（它靠已有的 provoked/hate 窗口继续追，窗口耗尽自然回巢），
    // 避免排队怪因每 tick 续期永远追人、也避免它被自己的封顶踢出战斗（reserved 认的是「已仇恨且圈内」）。
    // 与「自己出招」同口径续期，但**不**写 provokedUntil（只有玩家造成伤害才写，见 combat_scene）。
    if (canHit && dist <= aggroR) m.hateUntil = Math.max(m.hateUntil ?? 0, now + Math.round(HATE_MS / TIME_SCALE));
    // r385 Batch 20L：副本 Boss 技能起手。技能表来自 SkillData 24001/24002 的官方逐 Boss 标注
    //   （core/monster-skill.ts 文件头有全套 file:line 依据）；未标注的 Boss（沼泽老5/血色老1/大教堂老1）
    //   保持只会普攻，属官方表缺失（待定）。
    //   释放条件按 desc1：「每隔 12 秒，对当前仇恨目标释放…」⇒ 进战斗 5s 宽限后，每 cdMs 一次，距离 SkillData.distance。
    {
      const bsk = canHit ? bossSkillFor(mapId, m.tId) : null;
      if (process.env.B20L_DEBUG && /Bs/.test(String(m.tId))) ownerCtx0.log('BSK ' + m.id + ' tid=' + m.tId + ' map=' + mapId + ' bsk=' + (bsk ? bsk.skillId : 'null') + ' hostile=' + canHit + ' next=' + m.nextSkillAt + ' dist=' + dist.toFixed(1));
      if (bsk) {
        if (m.nextSkillAt === undefined) {
          m.nextSkillAt = now + Math.round(5000 / TIME_SCALE);
        } else if (now >= m.nextSkillAt && dist <= bsk.distance) {
          const rel = bsk.releaseAt === 'target' ? { x: tX, y: tY } : { x: m.x, y: m.y };
          const dirRad = Math.atan2(tY - rel.y, tX - rel.x);
          const startHitTargets = skillTargets(bsk.shape, bsk.radius, bsk.halfAngle, rel, dirRad,
            mobTargets.map((t) => ({ t, x: targetXOf(t), y: targetYOf(t) }))).map((o) => o.t);
          const deg = (Math.atan2(tX - m.x, -(tY - m.y)) * 180) / Math.PI;
          const monDir = ((Math.round(deg / 45) % 8) + 8) % 8;
          // 22E-2：起手只锁释放点、朝向与技能参数，不锁命中名单；结算延后到读条结束那一刻。
          m.casting = {
            skillId: bsk.skillId, name: bsk.name,
            endsAt: now + Math.max(100, Math.round(bsk.castMs / TIME_SCALE)),
            releaseX: rel.x, releaseY: rel.y, dir: monDir, dirRad,
            shape: bsk.shape, radius: bsk.radius, halfAngle: bsk.halfAngle, damagePct: bsk.damagePct,
          };
          m.nextSkillAt = now + Math.max(1000, Math.round(bsk.cdMs / TIME_SCALE));
          // batch46E：f1012 官服起手帧 actors 形如
          //   {hurt:0, attackResult:0, status:0, hatredName:<当前仇恨目标名>}，预警表现由客户端按 skillId + selfX/Y 播放。
          const hateName = targetNameOf(tt);
          const startActors = startHitTargets.map((t) => ({
            id: t.kind === 'player' ? t.ctx.player!.id : t.cp.id,
            curHp: t.kind === 'player' ? t.ctx.hp : t.cp.hp,
            hurt: 0, attackResult: 0, status: 0, death: 0,
            hatredName: hateName, monsterExp: 0,
          }));
          const startBody = {
            id: m.id, skillId: bsk.skillId, time: Date.now(), dir: monDir,
            startSing: 1, transient: 0, attackType: 0, needChong: 0,
            targetPixesX: 0, targetPixesY: 0, castingTime: 0,
            selfX: Math.round((m.x + 0.5) * 60), selfY: Math.round((m.y + 0.5) * 60),
            releaseX: Math.round((rel.x + 0.5) * 60), releaseY: Math.round((rel.y + 0.5) * 60),
            targetId: '', targetX: Math.round((rel.x + 0.5) * 60), targetY: Math.round((rel.y + 0.5) * 60),
            actors: startActors,
          };
          for (const q of scene.peers as unknown as Set<Ctx>) if (q.player) q.send(111, startBody, 0, 0);
          ownerCtx0.log('BOSS SKILL CAST ' + m.id + ' ' + bsk.skillId + ' ' + bsk.name + ' release=' + rel.x + ',' + rel.y
            + ' targets=' + startActors.length + ' cd=' + bsk.cdMs + ' cast=' + bsk.castMs + ' line=' + bsk.line);
          continue;
        }
      }
    }

    if (!chasing) {
      // 未索敌：远离出生点就走回去，否则小范围巡逻（只在玩家视野内推送，避免刷屏）。
      // r362 18F（P2 脱战回位）：原实现 `if (dist > vision) continue` 会让「被牵引绳拉脱战、
      // 现在离家 6+ 格」的怪在玩家走远后**永远卡在半路**（既不在家也不游走）。改为：
      // 离家 > PATROL_RADIUS 的怪即使玩家在视野外也照常走回家（节流仍是 8s 一帧，刷屏可忽略）；
      // 只有「已在家附近」的怪才按视野静默。这也是 18E §4 P2 点名的「脱战回位」。
      const hx = m.homeX ?? m.x;
      const hy = m.homeY ?? m.y;
      // batch34：回巢走「追击节拍」（2s/帧、moveSpeed 折算步长，独立 nextChaseAt），不走巡逻的 8s 节拍——
      // 官服 Boss4 回巢是一帧整段路径（seq31424，15 点），与追击同节拍连续寻路，不是游走的 8s 一帧。
      // 回巢不回血（batch31 §4.5）、不贴脸退让、不索敌；途中被打由伤害路径重写仇恨 → 下一 tick chasing=true
      // 而 returning 仍为真时，下方先清回巢标记再走追击（受击重战）。
      if (returning) {
        if (m.hateUntil && m.hateUntil > now) { m.leashUntil = 0; } // 已被打 → 退出回巢，落下方追击（本 tick returning 仍为真值，仅标记清零）
        else {
          if (now < (m.nextChaseAt ?? 0)) continue;
          m.nextChaseAt = now + Math.round(2000 / TIME_SCALE);
          const stepsR = Math.min(3, Math.max(1, Math.round(((mdef?.moveSpeed ?? 0.25) * 8) || 1)));
          const dH = Math.hypot(m.x - hx, m.y - hy) || 1;
          const back = Math.min(stepsR, Math.ceil(dH));
          const spotR = pickFreeCell({
            want: { x: Math.round(m.x + ((hx - m.x) / dH) * back), y: Math.round(m.y + ((hy - m.y) / dH) * back) },
            player: { x: tX, y: tY },
            minDist: 0, maxDist: Infinity, claims, scope: claimScope, owner: m.id,
            scan: { x: m.x, y: m.y },
            minSep: MIN_PAIR_DIST, occupied: occupiedFor(m.id),
          });
          if (spotR && (spotR.x !== m.x || spotR.y !== m.y)) { stepMonster(ownerCtx0, m, spotR.x, spotR.y); m.returnStuck = 0; }
          else {
            // 寻路失败兜底（墙卡/全被占）：连续 3 次原地不动 ⇒ 瞬移回出生点并清回巢标记 + 打日志计数，
            //   避免怪卡在墙里永不归位。瞬移也走 stepMonster 发 S2C_13（客户端按路径插值，与官服回巢帧同形）。
            m.returnStuck = (m.returnStuck ?? 0) + 1;
            if (m.returnStuck >= 3) {
              ownerCtx0.log('RETURN STUCK TELEPORT ' + m.id + ' ' + m.x + ',' + m.y + ' -> ' + hx + ',' + hy + ' count=' + m.returnStuck + ' hp=' + m.hp);
              stepMonster(ownerCtx0, m, hx, hy);
              m.returnStuck = 0; m.leashUntil = 0;
            }
          }
          continue;
        }
      }
      if (dist > vision && Math.hypot(m.x - hx, m.y - hy) <= PATROL_RADIUS) continue;
      if (now < (m.nextPatrolAt ?? 0)) continue;
      // r311 官服同怪移动帧间隔实测：p25=7051 / med=8368 / p75=9406ms；点数分布 2:88 / 3:86 / 4:58 / 5:14（1~4 步）。
      // r362 18F：改走 core/monster-move 的 patrolDelayMs（8000±1500ms，中位 8.0s ≈ 官服 8.4s）
      // 与 patrolStep（1~3 格、众数 2 ≈ 官服单次位移中位 2.24 格）。旧值 6500+rand(3500) 中位 8.25s
      // 其实已接近官服，但步长分布 1:36%/2:35%/3:23%/4:6% 偏「大步」；改成 1:30%/2:50%/3:20% 更贴 p90=4。
      m.nextPatrolAt = now + Math.round(patrolDelayMs() / TIME_SCALE);
      const patrolSteps = patrolStep();
      // 不主动贴脸：靠得太近就往反方向退一格，避免一堆怪叠在玩家身上挡视线。
      // r362 18F：退让落点同样要过占格检查（否则「退一格」会把 5 只退到同一格）。
      if (dist < 2.0 && dist > 0.01) {
        const back = pickFreeCell({
          want: { x: Math.round(m.x + (-dx / dist) * 1), y: Math.round(m.y + (-dy / dist) * 1) },
          player: { x: tX, y: tY },
          minDist: 0, maxDist: Infinity, claims, scope: claimScope, owner: m.id,
          scan: { x: m.x, y: m.y },
          minSep: MIN_PAIR_DIST, occupied: occupiedFor(m.id),
        });
        if (back && (back.x !== m.x || back.y !== m.y)) stepMonster(ownerCtx0, m, back.x, back.y);
        continue;
      }
      const offX = m.x - hx;
      const offY = m.y - hy;
      let tx = m.x;
      let ty = m.y;
      if (Math.hypot(offX, offY) > PATROL_RADIUS) {
        const dHome = Math.hypot(offX, offY);
        const back = Math.min(patrolSteps, Math.ceil(dHome));
        tx = Math.round(m.x + (-offX / dHome) * back);
        ty = Math.round(m.y + (-offY / dHome) * back);
      } else {
        const ang = Math.random() * Math.PI * 2;
        const cx = Math.round(m.x + Math.cos(ang) * patrolSteps);
        const cy = Math.round(m.y + Math.sin(ang) * patrolSteps);
        if (Math.hypot(cx - hx, cy - hy) <= PATROL_RADIUS) {
          tx = cx; ty = cy;
        } else {
          // 朝出生点附近挑一个半径内的落点，保持 1~4 步
          const hang = Math.random() * Math.PI * 2;
          const hrad = 1 + Math.random() * (PATROL_RADIUS - 1);
          tx = Math.round(hx + Math.cos(hang) * hrad);
          ty = Math.round(hy + Math.sin(hang) * hrad);
        }
      }
      if (Math.max(Math.abs(tx - m.x), Math.abs(ty - m.y)) > 4) {
        tx = m.x + Math.max(-4, Math.min(4, tx - m.x));
        ty = m.y + Math.max(-4, Math.min(4, ty - m.y));
      }
      // r362 18F：巡逻落点也要占格（先占先得，被占就顺延到次近空格；全占则原地不动）。
      const spot = pickFreeCell({
        want: { x: tx, y: ty }, player: { x: tX, y: tY },
        minDist: 0, maxDist: Infinity, claims, scope: claimScope, owner: m.id,
        scan: { x: tx, y: ty },
        minSep: MIN_PAIR_DIST, occupied: occupiedFor(m.id),
      });
      if (spot && (spot.x !== m.x || spot.y !== m.y)) stepMonster(ownerCtx0, m, spot.x, spot.y);
      continue;
    }

    // batch34：贴身出招段只给「占到名额」的怪（canHit）。排队怪（同 tick 封顶外）不在此结算，落下方追击移动继续凑近，
    // 本 tick 不出手 —— 封顶只拦出手节拍，不拦仇恨/追击（与官服一致）。副本图 wildMap=false 时 canHit 恒 = chasing。
    if (dist <= ATTACK_RANGE && canHit) {
      // r362 Batch 18F（P0）：贴身站定前先解决「叠格」。
      const cellOccupied = claims.takenByOther(claimScope, m.x, m.y, m.id);
      if (cellOccupied) {
        const spot = holdCell({
          from: { x: m.x, y: m.y }, player: { x: tX, y: tY },
          claims, scope: claimScope, owner: m.id, maxDist: ATTACK_RANGE,
          minSep: MIN_PAIR_DIST, occupied: occupiedFor(m.id),
        });
        if (spot && (spot.x !== m.x || spot.y !== m.y)) {
          if (process.env.AI_DEBUG) ownerCtx0.log(`HOLD ${m.id} ${m.x},${m.y} -> ${spot.x},${spot.y} d=${dist.toFixed(2)} occ=${cellOccupied}`);
          stepMonster(ownerCtx0, m, spot.x, spot.y);
          continue;
        }
      }
      // 相邻：按 MonsterData.attackSpeed 决定出手间隔（按 TIME_SCALE 缩放）
      // batch34：走 monsterAttackCdMs —— 表 1.5 官服实测中位 1602ms（batch31 §4.3），执行口径改为 1600ms。
      const cd = monsterAttackCdMs(mdef?.attackSpeed) / TIME_SCALE;
      if (now < (m.nextAttackAt ?? 0)) continue;
      m.nextAttackAt = now + cd;
      // 进入战斗状态：怪出手后同样续仇恨，玩家跑开一段距离不会立刻脱战
      m.hateUntil = now + Math.round(HATE_MS / TIME_SCALE);
      m.hateTargetId = tId;
      const monCrit = false;
      // 目标所在格心 px（与 DIR 计算共用；玩家/伙伴同一口径）
      const mpx = Math.round((m.x + 0.5) * 60);
      const mpy = Math.round((m.y + 0.5) * 60);
      const ppx = Math.round(((Number(tX) || 0) + 0.5) * 60);
      const ppy = Math.round(((Number(tY) || 0) + 0.5) * 60);
      // DIR: 0=上 1=右上 2=右 3=右下 4=下 5=左下 6=左 7=左上，顺时针从「上」起算。
      const monDir = (() => {
        const ddx = Number(tX) - m.x;
        const ddy = Number(tY) - m.y;
        const deg = (Math.atan2(ddx, -ddy) * 180) / Math.PI;
        return ((Math.round(deg / 45) % 8) + 8) % 8;
      })();
      if (tt.kind === 'player') {
        const tc = tt.ctx;
        const p = tc.player!;
        // 被打进战斗状态：给玩家挂 combatState（BuffData 里 5 秒），客户端会显示战斗图标
        if (!hasBuff(tc, 'combatState')) pushBuff(tc, 'combatState', Math.max(400, Math.round(5000 / TIME_SCALE)));
        // 22E：官服 5,437 次怪打人 0 次暴击，去掉怪物对玩家的暴击判定。
        // 伤害取 MonsterData 的 minAttack~maxAttack；玩家护甲参与减伤（mitigate：def/(def+300)）
        const rawHit = mdef ? rollAttack(mdef) : MONSTER_HIT;
        let hit = mitigateWithReduction(rawHit, combatStatsOf(p).defense, activeBuffBonusOf(tc).jianShangRate + talentBonusOf(p).jianShangRate);
        // v0.1 新手保护（仅 beta 环境变量开启）：1-3 级受伤压到 25%，避免裸装/低装新号
        // 在出生点被 2-3 只 1 级怪连续围死（MuMu 2026-12-03 实测）。
        if (process.env.NEWBIE_SHIELD === '1' && Number(p.lv) <= 3) {
          hit = Math.max(1, Math.round(hit * 0.25));
        }
        // 第 282 轮：剧情图护体（本地设计值·非官方还原）。
        if (String(p.mapId ?? '') === PLOT_MAP) {
          const floorKeep = Math.max(0, tc.hp - 1);
          if (hit > floorKeep) {
            tc.log(`PLOT GUARD dmg ${hit} -> ${floorKeep} hp=${tc.hp}`);
            hit = floorKeep;
          }
        }
        applyMonsterHit(tc, m, mdef, hit, monCrit);
        const atkBody = {
          id: m.id,
          skillId: MONSTER_SKILL,
          time: Date.now(),
          dir: monDir,
          startSing: -1,
          transient: 0,
          attackType: 0,
          needChong: 0,
          targetPixesX: 0,
          targetPixesY: 0,
          // SkillData 23001001「近身攻击」castingTime 为空、actionTime=1000ms：瞬发，给 0。
          castingTime: 0,
          selfX: mpx, selfY: mpy, releaseX: mpx, releaseY: mpy,
          targetId: p.id,
          targetX: ppx, targetY: ppy,
          actors: [{
            id: p.id, curHp: tc.hp, hurt: hit,
            attackResult: monCrit ? 2 : 1, status: 1, death: 0,
            // r294 官服契约：hatredName 显式空串、无 disp、monsterExp 只在死亡帧
            hatredName: '', monsterExp: 0,
          }],
        };
        // 目标自己必收（驱动掉血飘字 + 头顶血条），旁观者同收（看怪物出招与队友掉血）
        tc.send(111, atkBody, 0, 0);
        for (const q of sceneAudience(scene, tc.px, tc.py, tc)) q.send(111, atkBody, 0, 0);
      } else {
        // batch46D3：怪物普攻伙伴（f1012 证据：23001001 actors 含伙伴 id、hurt 1~3、curHp 下降）
        const cp = tt.cp;
        const rawHit = mdef ? rollAttack(mdef) : MONSTER_HIT;
        const res = applyCompanionHit(tt.owner, cp, rawHit, MONSTER_SKILL, '', m);
        const atkBody = {
          id: m.id,
          skillId: MONSTER_SKILL,
          time: Date.now(),
          dir: monDir,
          startSing: -1,
          transient: 0,
          attackType: 0,
          needChong: 0,
          targetPixesX: 0,
          targetPixesY: 0,
          castingTime: 0,
          selfX: mpx, selfY: mpy, releaseX: mpx, releaseY: mpy,
          targetId: String(cp.id),
          targetX: ppx, targetY: ppy,
          actors: [{
            id: cp.id, curHp: res.hp, hurt: res.hurt,
            attackResult: monCrit ? 2 : 1, status: 1, death: 0,
            hatredName: '', monsterExp: 0,
          }],
        };
        tt.owner.send(111, atkBody, 0, 0);
        for (const q of sceneAudience(scene, cp.x, cp.y, tt.owner)) q.send(111, atkBody, 0, 0);
        // 46D1 HP 状态 + S2C_11（官服 f1012 伙伴 S2C_11 固定同时带 key24/key25）
        pushCompanionAttrs(tt.owner, tt.owner, cp, ['hp', 'mp']);
      }
      continue;
    }
    // 靠近：moveSpeed 快的怪一步走两格（r311：独立 nextChaseAt 节流，不受 AI_TICK=1000 加速瞬移）
    if (now < (m.nextChaseAt ?? 0)) continue;
    m.nextChaseAt = now + Math.round(2000 / TIME_SCALE);
    const stepLen = Math.min(3, Math.max(1, Math.round((mdef?.moveSpeed ?? 0.25) * 8)));
    // r362 Batch 18F（P0）：落点必须过占格检查（18E §1.2 的「收敛到同一格」就是这里没有检查）。
    // 节流/步长不动，只把 `round(怪 + 单位向量×step)` 换成 chaseCell（目标格被占 ⇒ 顺延到最近空格）。
    // batch34：去掉牵引绳落点约束（home/maxHomeDist）—— 怪可追出 10+ 格（batch31 §4.2 Boss4 实测 14.14 格），
    // 脱战改由仇恨消退后回巢（见上方 returning 分支），不再用距离硬闸拦落点。占格与最小中心距约束保留。
    const spot = chaseCell({
      from: { x: m.x, y: m.y }, player: { x: tX, y: tY },
      stepLen, claims, scope: claimScope, owner: m.id,
      // r367 18L（P1）：追击落点同样保持 ≥MIN_PAIR_DIST 中心距（否则贴身圈会被一路挤成一格）
      minSep: MIN_PAIR_DIST, occupied: occupiedFor(m.id),
    });
    // batch34：追击无预算/脱战计数（chaseGain/chaseStuck 已废除，字段保留兼容）；全被占/原地时直接跳过本 tick。
    if (!spot || (spot.x === m.x && spot.y === m.y)) { continue; }
    // 追击时不受巡逻节流限制，但每只怪每 tick 最多一步
    if (process.env.AI_DEBUG) ownerCtx0.log(`CHASE ${m.id} ${m.x},${m.y} -> ${spot.x},${spot.y} dist=${dist.toFixed(1)} px=${tX},${tY}`);
    stepMonster(ownerCtx0, m, spot.x, spot.y);
  }
}

/**
 * r358 Batch 15C（P0）：任务目标怪按 **TaskData.docmd 的官方点位**补刷。
 * r369 Batch 18U（P0）：判据从「**全图任意位置**已有同 tid」收紧为「**docmd 点屏内**已有同 tid」。
 *
 * 15C 的问题（用户 08:32 真机截图 + Muse 核代码）：主线 TM1001007「盗贼兄弟会」目标 Mb1001006×3、
 *   寻路 docmd = `killmonster,m1001,70,13`，玩家到了 (70,13) **一只盗贼都没有**。原因是判据写成
 *   「全图任意位置有同 tid 的怪就不补」—— Mb1001006 在官方挂机点 (82,33) 有 5 只（TuiJianGuaJiData:100106，
 *   距 (70,13) 23.3 格，屏外），于是 (70,13) 永远不补。15C 当年对 Mb1001007 生效只是因为它全图无点位。
 * 现在：只补「docmd 点 QUEST_VISIBLE_HALF(6) 格内没有该 tid」的那些，且按 18A 一簇 OFFICIAL_PACK 只补，
 *   簇内落点过 CellClaims 占格（与 18F/18L 同一套：占格顺延 + 重生回 homeX/homeY）。挂机点那簇保留。
 */
let questSpawnSeq = 0;
/** TaskData 行投影（questClustersFor 用；loadTasks 自带缓存，这里只做形状转换）。 */
let questTaskRowsCache: QuestTaskRow[] | null = null;
function questTaskRows(): QuestTaskRow[] {
  if (questTaskRowsCache) return questTaskRowsCache;
  const out: QuestTaskRow[] = [];
  for (const def of loadTasks().values()) {
    out.push({ id: def.id, cond: def.finishCondition, pars: def.finishConditionPars, docmd: String(def.raw?.docmd ?? '') });
  }
  questTaskRowsCache = out;
  return out;
}

/**
 * 18U：把「docmd 点屏内没有目标怪」的任务补成一簇（spawnForMap 的官方点位分支用）。
 * 落点先由 18A expandOfficialPack 展开，再按 CellClaims 占格：与已有点位/簇冲突时顺延到最近空格。
 */
function questClusterPoints(
  mapId: string, base: ReadonlyArray<{ x: number; y: number }>, kept: ReadonlyArray<{ tId: string; x: number; y: number }>,
  clear: number, sx: number, sy: number,
): SpawnPoint[] {
  if (String(process.env.QUEST_CLUSTER ?? '1') === '0') return [];
  const clusters = questClustersFor(mapId, kept, questTaskRows())
    .map((c) => ({ ...c, tids: c.tids.filter((tid) => !!getMonster(tid)) }))
    .filter((c) => c.tids.length > 0);
  if (!clusters.length) return [];
  const raw = expandQuestClusters(clusters, {
    pack: OFFICIAL_PACK, clearance: clear, spawnX: sx, spawnY: sy, respawnSec: OFFICIAL_RESPAWN_SEC,
    // r383 Batch 20B：任务目标是 boss/精英/悬赏时也只补 1 只（18U 一律 5 只 ⇒「补一簇 boss」）。
    countOf: (tid) => pointCountFor(tid, OFFICIAL_PACK),
  });
  const claims = new CellClaims();
  const scope = 'quest-cluster:' + mapId;
  for (const b of base) claims.claim(scope, Math.round(Number(b.x)), Math.round(Number(b.y)), 'base');
  const out: SpawnPoint[] = [];
  for (const pt of raw) {
    const owner = 'q:' + pt.tId + ':' + out.length;
    if (claims.claim(scope, pt.x, pt.y, owner)) { out.push(pt); continue; }
    const spot = pickFreeCell({
      want: { x: pt.x, y: pt.y }, player: { x: pt.x, y: pt.y },
      minDist: 0, maxDist: Infinity, claims, scope, owner, scan: { x: pt.x, y: pt.y },
    });
    if (!spot) continue;
    claims.claim(scope, spot.x, spot.y, owner);
    out.push({ ...pt, x: spot.x, y: spot.y });
  }
  return out;
}

function ensureQuestTargets(ctx: Ctx): number {
  const p = ctx.player;
  if (!p) return 0;
  const mapId = String(p.mapId ?? '');
  if (!getMap(mapId)) return 0;
  if (isCopyMap(mapId) || isActFuBen(mapId) || fwIsTeamMap(mapId) || mapId === PLOT_MAP
    || glSceneOfMap(mapId) || isMoTaMap(mapId) || gbRowOfMap(mapId)) return 0;
  let n = 0;
  for (const t of p.tasks ?? []) {
    const def = getTask(t.id);
    if (!def) continue;
    const goal = goalOf(def);
    if (goal.kind !== 'kill') continue;
    const at = parseKillDocmd(String(def.raw?.docmd ?? ''));
    if (!at || at.mapId !== mapId) continue;
    const { x, y } = at;
    // 18U：只认 docmd 点屏内的同 tid（含已死等重生的怪），全图别处的怪不再豁免这一处。
    //   判据按**任务**（与 core/quest-spawn.ts 的 questClustersFor 同一口径）：多目标任务只要屏内能见到
    //   其中一种就能推进进度 ⇒ 不补；否则把这几种缺的 tid 各补一簇。
    const official = !!OFFICIAL_SPAWNS.instances[mapId]?.length;
    const here = [...ctx.monsters.values()].filter((mm) => Math.hypot(mm.x - x, mm.y - y) <= QUEST_VISIBLE_HALF);
    const inView = Math.hypot(ctx.px - x, ctx.py - y) <= OFFICIAL_AOI_RADIUS;
    // 19AA：在官方实例图且玩家就在任务点视野内时，判据改为「客户端已知（announced）」而非「服务端存在」，
    // 避免同图重进/切图清实体后服务端有怪但客户端看不到时兜底不生效。
    const knownHere = (official && inView)
      ? here.filter((mm) => Boolean(ctx.announced?.has(String(mm.id))))
      : here;
    if (goal.tids.some((tid) => knownHere.some((mm) => String(mm.tId) === tid))) continue;
    const unannouncedAlive = (official && inView)
      ? here.filter((mm) => !mm.dead && goal.tids.includes(String(mm.tId)) && !ctx.announced?.has(String(mm.id)))
      : [];
    if (unannouncedAlive.length) {
      if (!ctx.announced) ctx.announced = new Set<string>();
      for (const mm of unannouncedAlive) {
        ctx.send(17, { monsterMsgList: [monsterMsg(mm, true)] }, 0, 0);
        ctx.announced.add(String(mm.id));
      }
      continue;
    }
    const need = goal.tids.filter((tid) => !!getMonster(tid));
    if (!need.length) continue;
    const scope = ctx.scene?.key ?? ('quest:' + mapId);
    const claims = new CellClaims();
    for (const mm of ctx.monsters.values()) claims.claim(scope, mm.x, mm.y, mm.id);
    const pack = expandOfficialPack(need.map((tid) => ({ tId: tid, x, y })), {
      pack: OFFICIAL_PACK, respawnSec: OFFICIAL_RESPAWN_SEC,
      // r383 Batch 20B：任务兜底补怪同样只对普通怪成簇（15C/18U 的 5 只曾把悬赏目标补成一群）。
      countOf: (tid) => pointCountFor(tid, OFFICIAL_PACK),
    });
    for (const pt of pack) {
      const md = getMonster(pt.tId);
      if (!md) continue;
      const id = pt.tId + '-q' + (++questSpawnSeq);
      if (!claims.claim(scope, pt.x, pt.y, id)) {
        const spot = pickFreeCell({
          want: { x: pt.x, y: pt.y }, player: { x: ctx.px, y: ctx.py },
          minDist: 0, maxDist: Infinity, claims, scope, owner: id, scan: { x, y },
        });
        if (!spot) continue;
        pt.x = spot.x; pt.y = spot.y;
        claims.claim(scope, pt.x, pt.y, id);
      }
      const mst: MonsterState = sceneMonster({
        id, tId: pt.tId, lv: md.lv, hp: md.maxHp, maxHp: md.maxHp,
        x: pt.x, y: pt.y, dead: false, respawnSec: OFFICIAL_RESPAWN_SEC, homeX: pt.x, homeY: pt.y,
      });
      ctx.monsters.set(mst.id, mst);
      const msg = monsterMsg(mst);
      ctx.send(17, { monsterMsgList: [msg] }, 0, 0);
      if (official) {
        if (!ctx.announced) ctx.announced = new Set<string>();
        ctx.announced.add(String(mst.id));
      }
      for (const q of sceneOthers(ctx, pt.x, pt.y)) {
        q.send(17, { monsterMsgList: [msg] }, 0, 0);
        if (official) {
          if (!q.announced) q.announced = new Set<string>();
          q.announced.add(String(mst.id));
        }
      }
      n += 1;
      ctx.log('QUEST SPAWN ' + t.id + ' ' + pt.tId + ' @' + pt.x + ',' + pt.y + ' id=' + mst.id);
    }
  }
  return n;
}

/**
 * r320：玩家自身 Tick。r319 的 aiStep 里「玩家相关」的部分原样搬过来，怪物 AI 部分移到 sceneStep。
 *
 * `ctx.dead` 早退与 r319 完全一致（r319 的 aiStep 首行就是它）。怪物侧不受影响：
 * sceneStep 的 `alive` 只收 `!dead` 的 peer，全场都倒地时 `alive.length === 0` 直接 return，
 * 与 r319「死亡期间怪不再追打」是同一效果。
 */
function playerTick(ctx: Ctx) {
  const p = ctx.player!;
  const now = Date.now();
  // 21G：召唤物跟随/出手/限时清理。放在 dead 早退之前：主人死亡时要把召唤物一并收回（否则尸体旁站桩）。
  try { summonTick(ctx, now); } catch (err) { ctx.log('SUMMON ERROR ' + (err as Error).message); }
  if (ctx.dead) return;
  // 21F：副本援助小伙伴的跟随/参战（f1012）。没有实体时是一次空数组判断，开销可忽略。
  try { companionTick(ctx, now); } catch (err) { ctx.log('COMPANION ERROR ' + (err as Error).message); }
  // 第 269 轮：state 类任务（交物品 / 等级 / 活跃度）每 2 秒复核一次，进度变了才推 S2C_423。
  if (now - (ctx.taskTickAt ?? 0) > 2000) {
    ctx.taskTickAt = now;
    refreshStateTasks(ctx, 'tick');
    // r358 Batch 15C：主线击杀任务的目标怪若本图没有点位（如 TM1001011 的 Mb1001007），按任务表 docmd 补刷。
    ensureQuestTargets(ctx);
  }
  // r358 Batch 15C：技能按等级解锁（SkillData.roleLv）。
  //   客户端没有「学技能」C2S（proto/hot/msgmap.json 技能 req 只有 111/186/187），学会集合只认 S2C_193；
  //   旧实现只在登录补一次「前 3 个」技能，升级后永远不涨 ⇒ 官服录屏里「随升级逐个多出」在本服不可见。
  //   这里只在等级变化时比对一次，补学后推 193（客户端 initSkillUp 注册新技能）。
  if (ctx.skillLvAt !== p.lv) {
    ctx.skillLvAt = p.lv;
    const learned = ensureVocationSkills(p);
    if (learned.length) {
      world.save();
      ctx.send(193, { skillList: loginSkillList(p) }, 0, 0);
      ctx.log('SKILL LEARN lv=' + p.lv + ' n=' + learned.length + ' [' + learned.join(',') + '] ' + p.name);
    }
  }
  // r310/r311 官服回蓝（20261124-s1 lv16 maxMp=1000，138 样本实测：每 ~1000ms 回 +75 = 7.5%/s）：
  //   官服战斗中也在回蓝，不依赖脱战状态；按游戏经过整秒数（dtMs * TIME_SCALE）步进结算。
  // r369 Batch 19E（P0，19C 根因）：回蓝基线必须**在首帧就落下来**。
  //   旧实现 `const baseAt = ctx.mpAt ?? now` 只读不写 ⇒ 「登录后 2s 内施法把蓝打空」的连接
  //   （玩家 tick 在登录 +2s 才起，v01 实测 0.71s 就放了第一个技能）每帧都拿 baseAt===now 去算
  //   steps=0，而唯一会写 mpAt 的 else-if 又要求满蓝 ⇒ 死锁：4 分钟 70 帧普攻、currMp 恒 0。
  //   现在 mpRegenStep 的返回值**一定带 mpAt**（无基线时 = now），这里无条件回写。
  if (!ctx.dead) {
    const hadBaseline = Number.isFinite(Number(ctx.mpAt));
    const reg = mpRegenStep({ mp: ctx.mp, maxMp: ctx.maxMp, mpAt: ctx.mpAt }, now, TIME_SCALE);
    ctx.mpAt = reg.mpAt;
    if (!hadBaseline && reg.steps === 0 && ctx.mp < ctx.maxMp) {
      ctx.log(`MP REGEN INIT mp=${ctx.mp}/${ctx.maxMp} perSec=${reg.perSec}`);
    }
    if (reg.steps > 0) {
      ctx.mp = reg.mp;
      p.mp = ctx.mp;
      ctx.send(11, { id: p.id, attrs: [
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
    }
  }
  // r311 官服自动进食（ConstantData.jinshiBloodPercent=0.8 + ItemData ItemRecoveryHpBuff 6000,1000,0,25）：
  //   HP < 80% 时自动消耗 zidongjinshiId（缺省 I0050001），推 S2C_10 uptList + S2C_112 itemRecoveryHp，每秒回血。
  if (!ctx.dead && ctx.hp > 0 && ctx.foodHeal) {
    const stepMs = Math.max(100, Math.round(ctx.foodHeal.intervalMs / TIME_SCALE));
    let healed = false;
    while (ctx.foodHeal && now >= ctx.foodHeal.nextAt && ctx.foodHeal.nextAt <= ctx.foodHeal.until + 50) {
      ctx.hp = Math.min(ctx.maxHp, ctx.hp + ctx.foodHeal.perTick);
      p.hp = ctx.hp;
      ctx.foodHeal.nextAt += stepMs;
      healed = true;
    }
    if (healed) ctx.send(11, { id: p.id, attrs: [{ key: ATT.currHp, value: String(ctx.hp) }] }, 0, 0);
    if (ctx.foodHeal && now > ctx.foodHeal.until) delete ctx.foodHeal;
  }
  if (!ctx.dead && ctx.hp > 0 && ctx.hp < ctx.maxHp * 0.8 && !ctx.foodHeal && !hasBuff(ctx, 'itemRecoveryHp')) {
    const foodTid = p.zidongjinshiId || 'I0050001';
    const fit = p.items.find((x) => x.tempId === foodTid && x.count > 0 && (x.bag ?? 0) === 0);
    const fdef = fit ? getItem(fit.tempId) : null;
    if (fit && fdef && fdef.cmd === 'ItemRecoveryHpBuff' && fdef.par) {
      const [dur, iv, , per] = fdef.par.split(',').map((x) => Number(x));
      if (dur > 0 && iv > 0 && per > 0) {
        fit.count -= 1;
        const slot = typeof fit.slot === 'number' ? fit.slot : firstFreeSlot(p.items, fit.bag ?? 0);
        const removed = fit.count <= 0;
        if (removed) p.items = p.items.filter((x) => x !== fit);
        world.save();
        const durScaled = Math.max(200, Math.round(dur / TIME_SCALE));
        const ivScaled = Math.max(100, Math.round(iv / TIME_SCALE));
        pushBuff(ctx, 'itemRecoveryHp', dur + 100, '', '', durScaled);
        ctx.foodHeal = { perTick: per, intervalMs: iv, until: now + durScaled, nextAt: now + ivScaled };
        ctx.send(10, {
          addList: [],
          delList: removed ? [{ uuid: fit.uuid, tempId: fit.tempId, count: 1, currIndexX: effectiveBag(fit), currIndexY: slot }] : [],
          uptList: removed ? [] : [itemEntry(fit, { isBind: 1, isLock: Number(fit.lock ?? 0), isRandomAttr: 0 })],
          operate: 0,
        }, 0, 0);
      }
    }
  }
  // 第 268 轮：脱战自然回血。5 秒没挨打就每 5 秒按上限 2% 回血（r311：独立 hpAt 节流，不受 AI_TICK 影响）。
  if (!ctx.dead && ctx.hp > 0 && ctx.hp < ctx.maxHp && (now - (p.lastHurtAt ?? 0)) * TIME_SCALE > 5000) {
    if ((now - (ctx.hpAt ?? 0)) * TIME_SCALE >= 5000) {
      ctx.hpAt = now;
      ctx.hp = Math.min(ctx.maxHp, ctx.hp + Math.ceil(ctx.maxHp * 0.02));
      p.hp = ctx.hp;
      ctx.send(11, { id: p.id, attrs: [
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
    }
  } else {
    ctx.hpAt = now;
  }
  // 第 282 轮：剧本战斗时间轴（血线驱动，见 plot.ts PLOT_SCRIPT）
  plotScriptStep(ctx, now);
  // r313：官服 ~22s 周期推 S2C_531 活动红点快照（按 TIME_SCALE 缩放）
  if ((now - (ctx.redAt ?? 0)) * TIME_SCALE >= 22000) {
    ctx.redAt = now;
    pushRedPoint(ctx);
  }
  // r320：怪物 AI 已移到 sceneStep（每场景一个定时器），玩家 Tick 不再遍历怪物。
  // 第 267 轮：装备/等级/强化任一变化后补发面板三键（net_minAttack=1 / net_defense=2 / net_maxAttack=3），
  // 客户端 RoleMainView 的「伤害 x-y / 护甲 z」读的就是这三个键，缺了就显示 0-0。
  try {
    const cs = combatStatsOf(p);
    const sig = `${cs.minAtk}/${cs.maxAtk}/${cs.defense}`;
    if (sig !== ctx.combatSig) {
      ctx.combatSig = sig;
      pushAttrs(ctx, p.id, combatAttrsOf(p));
      ctx.log(`COMBAT ATTR min=${cs.minAtk} max=${cs.maxAtk} def=${cs.defense} equips=${cs.equips} eqAtk=${cs.eqAtkMin}~${cs.eqAtkMax} eqDef=${cs.eqDef}`);
    }
  } catch (e) { ctx.log('COMBAT ATTR ERROR', (e as Error).message); }
  // 第 266 轮：玩家走动/清怪之后，把身边的怪补回 AOI_KEEP 只（否则走两步就空场，看不到野怪）
  try { aoiTopUp(ctx); } catch (e) { ctx.log('AOI ERROR', (e as Error).message); }
  // 第 267 轮：加载幕期间下发的 S2C_17 会被客户端丢弃（真机实测：进图只渲染出 1 只怪，其余 4 只
  //   在服务器里真实存在、贴身围殴，玩家却看不见也打不到）。进图后 40 秒内每 4 秒重播一次存活怪，
  //   客户端 MapManager.addMonster 对已存在 id 只更新坐标 ⇒ 重播是幂等的。
  // r292 官服对齐：官服 17 帧实测 46 帧/70.5s 间隔、单帧 1~5 只 —— 官服是「进入视野才推」的增量流。
  // 官服怪距玩家实测：中位 11.4 格 / p90 15.3 / max 41.4 ⇒ AOI 半径取 16（p90 覆盖，max 是走图残留）。
  // 我方改为：官方实例图（OFFICIAL_SPAWNS.instances 覆盖）重播只推「半径 16 格内」的怪，
  // 其余图保持全量重播（AOI 图怪在身边，全量≈增量）。
  // r301 官服 17 帧形重做（20261124-s1 实测：官服进图段 21 帧 17，之后 42800 行内恒 0）：
  //   官服 17 是**增量流**——只在怪物「进入视野」时推一次（进图逐只 ×15 + 加载幕补一轮 ×16），
  //   后续移动走 13、位置纠偏走 19、复活走 19+22，从不重播整屏。我方旧实现每 4s 全量重播
  //   （66s 窗口 145 帧 vs 官服 21 帧）既不是官服形状、也让客户端反复 addMonster。
  //   现在：进图批（spawnForMap）+3s 补一轮已由 spawn 负责；这里只补「新进入视野」的怪。
  {
    const mapId = String(p.mapId ?? '');
    const official = !!OFFICIAL_SPAWNS.instances[mapId]?.length;
    if (official) {
      if (!ctx.announced) ctx.announced = new Set<string>();
      const fresh = [...ctx.monsters.values()]
        .filter((m) => !m.dead)
        .filter((m) => Math.hypot(m.x - ctx.px, m.y - ctx.py) <= OFFICIAL_AOI_RADIUS)
        .filter((m) => !ctx.announced!.has(String(m.id)));
      for (const m of fresh) {
        ctx.send(17, { monsterMsgList: [monsterMsg(m, true)] }, 0, 0);
        ctx.announced!.add(String(m.id));
      }
      if (fresh.length) ctx.log(`AOI NEW-IN-VIEW ${fresh.length}`);
    } else if ((ctx.bcastUntil ?? 0) > Date.now() && Date.now() - (ctx.bcastAt ?? 0) >= 4000) {
      ctx.bcastAt = Date.now();
      const list = [...ctx.monsters.values()].filter((m) => !m.dead).map((m) => monsterMsg(m, false));
      if (list.length) {
        ctx.send(17, { monsterMsgList: list }, 0, 0);
        ctx.log(`AOI REBROADCAST ${list.length}`);
      }
    }
  }
}



// 刷怪点从 server/data/spawns.json 读（官方刷怪表在服务端，客户端配置里没有）
const SPAWNS: Record<string, SpawnPoint[]> = JSON.parse(
  readFileSync(new URL('../data/spawns.json', import.meta.url).pathname, 'utf8'),
);




/**
 * 第 266 轮：把玩家周围补到 AOI_KEEP 只活怪，返回本次下发的怪物条数。
 * 优先「搬」离得最远的怪（复用 id，客户端 addMonster 对已存在 id 只更新坐标 ⇒ 不留幽灵实体），
 * 只有实在没有可搬的（首次进图 / 怪被清空）才新建实体。
 */
function aoiTopUp(ctx: Ctx): number {
  const p = ctx.player;
  if (!p) return 0;
  const mapId = String(p.mapId ?? '');
  if (!aoiEnabledFor(mapId)) return 0;
  const tids = (SPAWNS[mapId] ?? []).map((s) => s.tId).filter((t) => !!getMonster(t));
  // 第 267 轮：把「进行中击杀任务」的目标怪并进刷怪池。
  // 背景（审计量化）：spawns.json 只覆盖 69 个 tid，而主线 190 环里有 95 环的目标怪全表没有刷点
  // （MonsterData.mapId 2381/2413 行是空的，官方刷怪坐标不在客户端配置里）⇒ 这些任务永久 0/N。
  // 并进池子后，接了什么击杀任务，野怪里就会出现对应目标怪，主线能真正往下推。
  const questTids: string[] = [];
  for (const t of p.tasks ?? []) {
    const def = getTask(t.id);
    if (!def) continue;
    const goal = goalOf(def);
    if (goal.kind === 'kill') {
      for (const tid of goal.tids) if (getMonster(tid) && !questTids.includes(tid)) questTids.push(tid);
    } else if (goal.kind === 'kill-filter' && goal.filter) {
      // 第 269 轮：属性类击杀任务（F_KillMonsterSType/MType/ByQuality）只给了属性值，
      //   把属性翻译成贴近玩家等级的两只野外怪塞进 AOI 池，否则这类任务永远打不出进度。
      const maxAtk = Math.max(5, Math.ceil((ctx.maxHp || 100) / 40));
      for (const tid of pickMonstersBy(goal.filter.field, goal.filter.value, p.lv, 2, maxAtk)) {
        if (!questTids.includes(tid)) questTids.push(tid);
      }
    }
  }
  // r320：任务怪池要合并**同场景所有人**的进行中击杀任务（单连接时集合恰为 {ctx}，池子不变）。
  // 不合并的话，第二个玩家的任务目标怪不会出现在场景里 —— 他会一直打不到自己的任务怪。
  {
    const seen = new Set(questTids);
    for (const q of (ctx.scene?.peers ?? new Set<Ctx>()) as unknown as Set<Ctx>) {
      if (q === ctx || !q.player) continue;
      for (const t of q.player.tasks ?? []) {
        const qd = getTask(t.id);
        if (!qd) continue;
        const qg = goalOf(qd);
        if (qg.kind === 'kill') {
          for (const tid of qg.tids) if (getMonster(tid) && !seen.has(tid)) { seen.add(tid); questTids.push(tid); }
        } else if (qg.kind === 'kill-filter' && qg.filter) {
          const qmax = Math.max(5, Math.ceil((q.maxHp || 100) / 40));
          for (const tid of pickMonstersBy(qg.filter.field, qg.filter.value, q.player.lv, 2, qmax)) {
            if (!seen.has(tid)) { seen.add(tid); questTids.push(tid); }
          }
        }
      }
    }
  }
  const pool = [...new Set([...tids, ...questTids])];
  if (!pool.length) return 0;
  const qSig = mapId + ':' + questTids.join(',');
  if (ctx.questPoolSig !== qSig) {
    ctx.questPoolSig = qSig;
    if (questTids.length) ctx.log(`AOI QUEST POOL ${mapId} +${questTids.length} ${questTids.join(',')}`);
  }
  const alive: { m: MonsterState; d: number }[] = [];
  for (const m of ctx.monsters.values()) {
    if (m.dead) continue;
    alive.push({ m, d: Math.hypot(ctx.px - m.x, ctx.py - m.y) });
  }
  alive.sort((a, b) => b.d - a.d);
  const near = alive.filter((o) => o.d <= AOI_NEAR).length;
  let need = AOI_KEEP - near;
  const out: ReturnType<typeof monsterMsg>[] = [];
  if (need > 0) {
    for (const o of alive) {
      if (need <= 0) break;
      // 近处的怪不搬（离玩家 >= AOI_RING_MAX 才值得挪）
      if (o.d <= AOI_RING_MAX) break;
      const pos = aoiRingPos(ctx);
      const m = o.m;
      m.x = pos.x; m.y = pos.y;
      m.homeX = pos.x; m.homeY = pos.y;
      m.hp = m.maxHp; m.dead = false;
      m.nextAttackAt = 0; m.hateUntil = 0;
      out.push(monsterMsg(m));
      need -= 1;
    }
  }
  while (need > 0) {
    // 任务目标怪优先：否则 AOI 里全是 spawns.json 的杂怪，任务永远打不到
    // r357 Batch 15A：官服录屏里同屏的怪**全是当前主线目标怪**（72s 三只青毛幼狼 / 82s 六只年长鼠人），
    //   没有随机杂怪混入。旧实现按 60% 概率掺 pool 里的非任务怪，任务区因此看着杂。
    //   改为：只要有进行中的击杀任务目标，就只刷目标怪；没有任务时才退回全池。
    const tId = questTids.length
      ? questTids[Math.floor(Math.random() * questTids.length)]
      : pool[Math.floor(Math.random() * pool.length)];
    const def = getMonster(tId)!;
    const pos = aoiRingPos(ctx);
    const id = `${tId}-a${++aoiSeq}`;
    const m: MonsterState = sceneMonster({
      id, tId, lv: def.lv, hp: def.maxHp, maxHp: def.maxHp,
      x: pos.x, y: pos.y, dead: false, respawnSec: 30,
      homeX: pos.x, homeY: pos.y,
    });
    ctx.monsters.set(id, m);
    out.push(monsterMsg(m));
    need -= 1;
  }
  if (out.length) {
    ctx.send(17, { monsterMsgList: out }, 0, 0);
    ctx.log(`AOI SPAWN ${mapId} +${out.length} near=${near} total=${ctx.monsters.size} at ${ctx.px},${ctx.py}`);
    for (const m of out) ctx.log(`AOI MON ${m.id} ${m.tId} @${m.x},${m.y} d=${Math.hypot(ctx.px - m.x, ctx.py - m.y).toFixed(1)}`);
  }
  return out.length;
}


/** 进图刷怪：按 spawns.json 里该地图的点位生成，数值取 MonsterData.txt */
/**
 * 换地图（副本进入 / 传送 / fly）。
 * 客户端侧由 `S2C_201 {mapId,x,y}` 触发 `MapManager.doEnterMap`；MapConfig 缺行会崩在 `o.resId`。
 */
/**
 * r320：场景键分层（docs/r320-plan.md §3.2）。
 *
 *   public —— 主城/野外，键 = mapId（进程内共享，无人即销毁）
 *   guild  —— 帮派 Boss（GuildBossData.mapId）/ 公会龙 fns003,fns004 / 终极 Boss fbp006
 *             键 = `mapId#g:<guildId>`；无公会退化成 `#p:<playerId>`（与单人副本同构）
 *   room   —— 有 roomId 的副本/活动本/魔塔，键 = `mapId#r:<roomId>`
 *   solo   —— 无 roomId 的副本/活动本/剧情图/魔塔，键 = `mapId#p:<playerId>`
 *
 * 为什么 solo 必须按玩家拆：r319 的 sceneKeyOf 只对 `/^f\d+/` 且 roomId 非空的图拼 `#roomId`，
 * 于是两个各自用 C2S_209 进 f1001 的玩家会落在同一个 `byMap['f1001']` 里互相可见（S2C_16/320），
 * 抢怪、串剧情进度。本轮把它们彻底隔开。
 */
function sceneTierOf(mapId: string, roomId: string, playerId: string, guildId: string): { tier: SceneTier; key: string } {
  const mid = String(mapId ?? 'm1001');
  const rid = String(roomId ?? '').trim();
  const pid = String(playerId ?? '');
  const gid = String(guildId ?? '').trim();
  const copyLike = isCopyMap(mid) || isActFuBen(mid) || isMoTaMap(mid) || fwIsTeamMap(mid) || mid === PLOT_MAP;
  if (copyLike) {
    if (rid) return { tier: 'room', key: `${mid}#r:${rid}` };
    return { tier: 'solo', key: `${mid}#p:${pid}` };
  }
  // 帮派 Boss / 公会龙 / 终极 Boss：同公会共享同一只 Boss 实体
  if (gbRowOfMap(mid) || glSceneOfMap(mid)) {
    if (gid) return { tier: 'guild', key: `${mid}#g:${gid}` };
    return { tier: 'solo', key: `${mid}#p:${pid}` };
  }
  return { tier: 'public', key: mid };
}

/** 本连接的场景键（对外唯一入口；multiplayer.ts 的 AOI 分组也注入它）。 */
function sceneKeyFor(ctx: Ctx): string {
  return sceneTierOf(
    String(ctx.player?.mapId ?? 'm1001'),
    String(ctx.roomId ?? ''),
    String(ctx.player?.id ?? ''),
    String(ctx.player?.guild?.id ?? ''),
  ).key;
}

/** 进入场景（引用计数 +1）。已经在同一场景则只刷新引用，不重复登记。 */
function joinScene(ctx: Ctx): SceneInstance | null {
  const p = ctx.player;
  if (!p) return null;
  const { tier, key } = sceneTierOf(String(p.mapId ?? 'm1001'), String(ctx.roomId ?? ''), String(p.id ?? ''), String(p.guild?.id ?? ''));
  if (ctx.scene && ctx.scene.key === key) {
    ctx.scene.peers.add(ctx);
    ctx.monsters = ctx.scene.monsters;
    ctx.drops = ctx.scene.drops;
    return ctx.scene;
  }
  // 30C：切场景 ≠ 离场——召唤物台账保留（由新图 1600ms 点重推 46）；真断线走 ws close 的 leaveScene(ctx) 全清。
  leaveScene(ctx, true);
  const sc = sceneEnsure(key, String(p.mapId ?? 'm1001'), tier);
  sc.peers.add(ctx);
  ctx.scene = sc;
  ctx.monsters = sc.monsters;
  ctx.drops = sc.drops;
  startSceneAI(sc);
  return sc;
}

/**
 * 离开场景（引用计数 -1）。拍板 1：`peers.size === 0` 时**立即**停 AI 定时器并销毁实例，
 * 保证单连接官服回放/断线重连（relogin 样本）与重构前逐帧同构，也不留僵尸内存。
 */
function leaveScene(ctx: Ctx, keepSummons = false): void {
  const sc = ctx.scene;
  if (!sc) return;
  // 21G：断线/离场先收回召唤物（帧发不出去也无妨，状态必须清，避免 WeakMap 里留悬空 id）。
  // 30C：joinScene 切场景传 keepSummons=true 只拆场景引用、保留台账待新图重推；ws close 默认 false 全清。
  if (!keepSummons) clearSummons(ctx, 'leave scene');
  sc.peers.delete(ctx);
  // r381 Batch 19Y：玩家离场（换图/断线/副本结束）必须注销他自己在这张图上的地面周期伤害
  //   （圣焰等）。定时器挂模块级注册表而不是 scene.timers（19J 教训），所以清理责任在这里。
  {
    const pid0 = String(ctx.player?.id ?? '');
    const n = pid0 ? dotReleaseOwner(pid0, sc.key) : 0;
    if (n) ctx.log('DOT RELEASE ' + n + ' on leave ' + sc.key);
  }
  //   （圣焰等）。定时器挂模块级注册表而不是 scene.timers（19J 教训），所以清理责任在这里。
  {
    const pid0 = String(ctx.player?.id ?? '');
  }
  // 清掉指向该玩家的仇恨，避免怪继续追一个已离场的人
  const pid = String(ctx.player?.id ?? '');
  if (pid) {
    for (const m of sc.monsters.values()) if (m.hateTargetId === pid) m.hateTargetId = undefined;
  }
  ctx.scene = undefined;
  ctx.monsters = new Map();
  ctx.drops = new Map();
  ctx.log(`SCENE LEAVE ${sc.key} peers=${sc.peers.size}`);
  if (!sc.peers.size) sceneDestroy(sc.key);
}

/**
 * 21F：副本「援助小伙伴」——官服录像实证的友方随行单位（f1012 监狱 = 洛瑞安 / 塞勒纳斯）。
 *
 * 完整取证见 docs/21F-f1012-companions.md。一句话结论：
 *   官服进监狱后玩家身边跟着两名**玩家形态**友军（S2C_16 AroundPlayer → THING_USER），
 *   名字/血量/读条全部来自服务端 playerMsg，因此不需要任何客户端表行；我方此前完全没有刷出。
 *
 * 这里只做四件事：刷出（16）、跟随（13 多点路径 + 掉队兜底 19）、参战（111 + 真实扣血）、离开清理（21）。
 * 数值来自 server/data/config/FubenCompanionData.txt（血量取录像画面；伤害列无官服样本，
 * 属本地设计值·非官方还原，见模块头注释）。
 */
function companionView(c: CompanionState, x: number, y: number) {
  const px = Math.round((x + 0.5) * 60);
  const py = Math.round((y + 0.5) * 60);
  const zhanli = c.def.zhanli || (1000 + c.def.lv * 20);
  // batch46D1：面板 18/24/23/25 与实体状态同源（官服 f1012 S2C_16 attrs 的 hp/mp 上下限与当前值）。
  const attrs = (c.def.attrs ?? []).map((a) => ({ ...a }));
  const setAttr = (key: number, value: number | string) => {
    const row = attrs.find((a) => Number(a.key) === key);
    if (row) row.value = String(value);
    else attrs.push({ key, value: String(value) });
  };
  setAttr(18, c.maxHp);
  setAttr(24, c.hp);
  setAttr(23, c.maxMp);
  setAttr(25, c.mp);
  return {
    playerMsg: {
      lv: c.def.lv,
      race: 1,
      vocation: c.def.vocation,
      sex: c.def.sex,
      id: c.id,
      name: c.def.name,
      x,
      y,
      px,
      py,
      speed: 30,
      currHp: c.hp,
      maxHp: c.maxHp,
      currMp: c.mp,
      maxMp: c.maxMp,
      death: 0,
      group: '1',
      zhanli,
      maxZhanli: zhanli,
      serverId: 's1',
      mountId: '',
      mountLevel: 0,
      junXianId: '',
      pifuId: c.def.pifuId ?? '',
      touxiangId: c.def.touxiangId ?? '',
      touxiangKuangId: c.def.touxiangId ? 'TXKID0001' : '',
      chenghaoId: c.def.chenghaoId ?? '',
      gonghuiName: '',
      gonghuiId: '',
      equiplv: 0,
      currSkillIndex: 0,
      platformLv: 0,
    },
    attrs: attrs as unknown[],
    equipList: [] as unknown[],
    cpEquipList: [] as unknown[],
    skillList: companionSkillListOf(c.def) as unknown[],
    skillQuick: companionSkillQuickOf(c.def) as unknown[],
    currEquipUse: 0,
    buffIds: [] as unknown[],
    reliveTime: 0,
    masterName: '',
    // proto 里 isLook 是 int32（不是 bool）：给 false 会被 protobufjs verify 拒（encode S2C_16 failed）。
    isLook: 0,
  };
}

/** 进图/登录后补刷援助单位（幂等：已有实体就不重复发 16）。 */
function spawnFubenCompanions(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(p.mapId ?? '');
  const defs = companionDefsOf(mapId);
  if (!defs.length) return;
  if (ctx.companions?.length) return;
  ctx.companions = spawnCompanions(String(p.id), defs, ctx.px, ctx.py) as CompanionState[];
  const views = ctx.companions.map((c) => companionView(c, c.x, c.y));
  ctx.send(16, wvAroundPlayer(views), 0, 0);
  ctx.log('FUBEN COMPANION spawn ' + mapId + ' n=' + views.length
    + ' [' + ctx.companions.map((c) => c.id).join(',') + ']');
}

/** 离开副本/换图时清场（S2C_21 IdsMsg；客户端 removeThings 删除实体，不留残影）。 */
function clearFubenCompanions(ctx: Ctx, reason: string): void {
  const list = ctx.companions;
  if (!list?.length) return;
  ctx.companions = undefined;
  ctx.send(21, wvIdsMsg(list.map((c) => c.id)), 0, 0);
  ctx.log('FUBEN COMPANION clear ' + reason + ' n=' + list.length);
}

/** batch46D2：伙伴轮转候选友方（主人玩家 + 主人伙伴；不猜未验证的队伍/其他玩家范围）。 */
function companionAlliesOf(ctx: Ctx): Array<{ id: string; x: number; y: number; hp: number; maxHp: number }> {
  const p = ctx.player;
  if (!p) return [];
  const out = [{ id: String(p.id), x: Number(ctx.px) || 0, y: Number(ctx.py) || 0, hp: Number(ctx.hp) || 0, maxHp: Number(ctx.maxHp) || 0 }];
  for (const cp of ctx.companions ?? []) {
    out.push({ id: cp.id, x: Number(cp.x) || 0, y: Number(cp.y) || 0, hp: Number(cp.hp) || 0, maxHp: Number(cp.maxHp) || 0 });
  }
  return out;
}

/**
 * batch46D2：按官方 skillQuick 顺序取第一个可用技能（CD 就绪 / 蓝够 / 有合法目标）并施放。
 * 官服 f1012 证据：技能顺序 = S2C_16 skillQuick 顺序；每次施法扣 SkillData.expend 蓝；
 * 增益按 duration 到期再放（20005/20007/60003 约 120s）；目标死亡/无怪时攻击技能跳过（脱战停止）。
 */
function companionTryCast(ctx: Ctx, c: CompanionState, now: number): boolean {
  if (now < Number(c.nextSkillAt ?? 0)) return false;
  const metas = companionSkillMetasOf(c.def);
  if (!metas.length) return false;
  const monsters = [...(ctx.monsters?.values() ?? [])].filter((m) => !m.dead && Number(m.hp) > 0);
  const allies = companionAlliesOf(ctx);
  // batch49：脱战口径。官服 400s 录制里伙伴脱战只有「120s 增益到期刷新」（塞勒纳斯 0.4/min）
  // 与「打完最后 5~10s 的治疗尾」（洛瑞安 1.1/min）；私服旧实现脱战后仍按 5.8s CD 继续刷神光术，
  // 玩家在赶路时一眼看到的就是「伙伴一直在放技能」。⇒ 治疗只在交战宽限期内施放。
  const inCombat = now - Number(c.combatAt ?? 0) <= COMPANION_COMBAT_GRACE_MS;
  for (const meta of metas) {
    if (now < Number(c.skillReadyAt?.[meta.realId] ?? 0)) continue;
    if (Number(c.mp) < meta.mpCost) continue;
    let targetIds: string[] = [];
    let primaryId = '';
    if (meta.isHeal) {
      if (!inCombat) continue;
      const range = meta.distanceYards > 0 ? meta.distanceYards / 6 : (meta.radiusCells || 10);
      const cands = allies
        .filter((a) => a.hp > 0 && a.hp < a.maxHp && Math.hypot(a.x - c.x, a.y - c.y) <= range + 1e-9)
        .sort((a, b) => a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp) || a.hp - b.hp);
      if (!cands.length) continue;
      targetIds = [cands[0].id];
      primaryId = cands[0].id;
    } else if (meta.isBuff) {
      if (meta.scope === 'T3') {
        const radius = meta.radiusCells || (meta.distanceYards > 0 ? meta.distanceYards / 6 : 0) || 5;
        const rec = allies.filter((a) => Math.hypot(a.x - c.x, a.y - c.y) <= radius + 1e-9);
        if (!rec.length) continue;
        const maxT = meta.maxTargets > 0 ? meta.maxTargets : rec.length;
        const sel = rec.slice(0, maxT);
        targetIds = sel.map((a) => a.id);
        primaryId = sel.some((a) => a.id === c.id) ? c.id : sel[0].id;
      } else {
        targetIds = [c.id];
        primaryId = c.id;
      }
    } else {
      const pass = (m: { hp: number; maxHp?: number }) => meta.requireLowHpPct == null
        || (Number(m.hp) / Math.max(1, Number(m.maxHp ?? m.hp)) * 100 < meta.requireLowHpPct);
      const dist = (m: { x: number; y: number }, x: number, y: number) => Math.hypot(m.x - x, m.y - y);
      let cands = [];
      if (meta.scope === 'T2') {
        const radius = meta.radiusCells > 0 ? meta.radiusCells : (meta.distanceYards > 0 ? meta.distanceYards / 6 : 3.2);
        cands = monsters.filter(pass).filter((m) => dist(m, c.x, c.y) <= radius + 1e-9).sort((a, b) => dist(a, c.x, c.y) - dist(b, c.x, c.y));
      } else {
        const range = meta.distanceYards > 0 ? meta.distanceYards / 6 : 3.2;
        cands = monsters.filter(pass).filter((m) => dist(m, c.x, c.y) <= range + 1e-9).sort((a, b) => dist(a, c.x, c.y) - dist(b, c.x, c.y));
      }
      if (!cands.length) continue;
      const primary = cands[0];
      if (meta.scope === 'T1' && meta.aoeRadiusCells > 0) {
        const aoe = monsters
          .filter(pass)
          .filter((m) => dist(m, primary.x, primary.y) <= meta.aoeRadiusCells + 1e-9)
          .sort((a, b) => dist(a, primary.x, primary.y) - dist(b, primary.x, primary.y));
        const maxT = meta.maxTargets > 0 ? meta.maxTargets : 8;
        const sel = aoe.slice(0, maxT);
        if (!sel.some((m) => m.id === primary.id)) sel.unshift(primary);
        targetIds = sel.map((m) => m.id);
        primaryId = primary.id;
      } else {
        const maxT = (meta.scope === 'T2' && meta.maxTargets > 0) ? meta.maxTargets : 1;
        targetIds = cands.slice(0, maxT).map((m) => m.id);
        primaryId = primary.id;
      }
    }
    const res = companionCastSkill(ctx, c, meta.realId, targetIds, primaryId, now);
    if (!res.ok) continue;
    // batch49：放出进攻技能即视为交战（治疗/后续技能共享同一条宽限期）。
    if (!meta.isBuff) c.combatAt = now;
    c.skillReadyAt = c.skillReadyAt ?? {};
    const cd = companionSkillCooldownMs(meta);
    const ready = Number.isFinite(cd) ? now + cd : Number.MAX_SAFE_INTEGER;
    c.skillReadyAt[meta.realId] = ready;
    // batch48：读条期间不能再接一发（官服神光术 3s/寒冰箭 2s/暴风雪 1.5s 都是读完才起下一发）；
    // 另外两名伙伴错峰 300ms，避免每个 1s tick 同时甩两个特效（v01 日志里两人同一毫秒施法）。
    const castBlock = Math.max(COMPANION_SKILL_GCD_MS, meta.castingTimeMs);
    const staggerMs = /_2$/.test(String(c.def.id)) ? 300 : 0;
    c.nextSkillAt = now + castBlock + staggerMs;
    ctx.log('FUBEN COMPANION SKILL ' + c.id + ' ' + meta.realId + '(' + meta.name + ') targets=' + targetIds.length
      + ' mp=' + c.mp + '/' + c.maxMp + ' cd=' + (Number.isFinite(cd) ? cd : 'inf'));
    return true;
  }
  return false;
}

/**
 * batch47：伙伴走点帧下发（跟随帧与 1s tick 共用）。
 *
 * 官服 f1012 伙伴移动是 S2C_13 路径帧（32 条，全部两点 [起点,终点]），不发 S2C_14 单点；
 * 客户端 NetClient S2C_13 对 THING_USER 走 Thing.addWalkPath，只读 points[1] 作终点并直接
 * notifyWalk→move2Pos（tween 重放即改目标，无队列），因此高频重发不会排队，只会连续跟随。
 * S2C_19 只在 >COMPANION_WARP_DIST(24 格) 的跨层/脚本大跳时兜底。
 */
function sendCompanionMove(ctx: Ctx, a: { kind: 'move' | 'warp'; id: string; fromX: number; fromY: number; x: number; y: number }, mapId: string): void {
  const path = summonStepPoints(a.fromX, a.fromY, a.x, a.y);
  const pts = path.length > 2 ? [path[0], path[path.length - 1]] : path;
  if (a.kind === 'warp') {
    ctx.send(19, wvPositionResp(a.id, a.x, a.y, 0), 0, 0);
    ctx.log('FUBEN COMPANION WARP ' + a.id + ' (' + a.fromX + ',' + a.fromY + ') -> (' + a.x + ',' + a.y + ')');
  }
  ctx.send(13, wvMoveReq(a.id, mapId, pts), 0, 0);
  // batch47：跟随帧 200ms 一条，全打会刷爆日志；每 2s 记一条即可定位「帧有没有断档」。
  const c = ctx.companions?.find((x) => x.id === a.id);
  if (c && a.kind === 'move') {
    const t = Date.now();
    if (t - Number(c.moveLogAt ?? 0) < 2000) return;
    c.moveLogAt = t;
  }
  ctx.log('FUBEN COMPANION MOVE ' + a.id + ' ' + a.kind + ' (' + a.fromX + ',' + a.fromY + ') -> (' + a.x + ',' + a.y + ') points=' + pts.length);
}

/**
 * batch48：伙伴跟随用的「玩家当前格」。
 *
 * 根因（v01 2026-12-16 09:26 实测）：客户端自动寻路/上下楼会发一条 C2S_13 长路径
 * （如 (90,15)->(68,36) 共 30 格），服务端把 ctx.px 直接设成终点；伙伴看到 30 格差距，
 * 超过 COMPANION_WARP_DIST=24 就 S2C_19 瞬移。玩家实际是 200ms/格 走过去，伙伴只要
 * 按同一节奏沿路径插值跟随即可，不需要瞬移。路径走完后自动回落到 ctx.px。
 */
function companionFollowPos(ctx: Ctx, now: number): { x: number; y: number } {
  const r = companionPlayerPosAt(ctx.playerPath, now, { x: ctx.px, y: ctx.py });
  if (r.done) ctx.playerPath = undefined;
  return { x: r.x, y: r.y };
}

/**
 * batch47：伙伴跟随帧（200ms，与玩家自身 C2S_13 的 200ms/格 同频）。
 *
 * 为什么单独一个定时器：playerTick 是 1000ms（AI_TICK），旧实现每帧最多补 5 格，
 * 客户端看到的是「停 1 秒 → 滑 5 格」；真机反馈「不跟随、只会瞬移」的直接原因还有
 * companionStep 的「走到 followDistance 就停」，两者叠加让伙伴每秒只前进 2~3 格，
 * 玩家 5 格/秒 ⇒ 1~2 秒就掉出 7 格触发 S2C_19。本帧只做归队（attack:false），
 * 出手/技能仍在 1s tick 里。
 */
function companionFollowTick(ctx: Ctx): void {
  const list = ctx.companions;
  const p = ctx.player;
  if (!list?.length || !p || ctx.dead) return;
  const mapId = String(p.mapId ?? '');
  if (!companionDefsOf(mapId).length) return;
  // batch48：按玩家实际路径插值（长路径不再被当成瞬移）。
  const pos = companionFollowPos(ctx, Date.now());
  const acts = companionStep(list, pos, [], Date.now(), { attack: false });
  for (const a of acts) {
    if (a.kind === 'move' || a.kind === 'warp') sendCompanionMove(ctx, a, mapId);
  }
}

/** 每帧：归队（13 多点路径）/瞬移兜底（19+13）/出手（111，真实扣血 + 击杀结算）/技能轮转（46D2）。 */
function companionTick(ctx: Ctx, now: number): void {
  const list = ctx.companions;
  const p = ctx.player;
  if (!list?.length || !p) return;
  const mapId = String(p.mapId ?? '');
  const defs = companionDefsOf(mapId);
  if (!defs.length) {
    clearFubenCompanions(ctx, 'left ' + mapId);
    return;
  }
  // batch46D2：伙伴回蓝（官方 f1012 MP 帧逐秒 +75；复用玩家 7.5%/s 口径）。有变化推 S2C_11 key25。
  for (const c of list) {
    const reg = mpRegenStep({ mp: Number(c.mp), maxMp: Number(c.maxMp), mpAt: c.mpAt }, now, TIME_SCALE);
    c.mpAt = reg.mpAt;
    if (reg.mp > Number(c.mp)) {
      c.mp = reg.mp;
      pushCompanionAttrs(ctx, ctx, c, ['mp']);
    }
  }
  const monsters = [...ctx.monsters.values()].map((m) => ({ id: m.id, x: m.x, y: m.y, hp: m.hp, dead: m.dead }));
  // batch47：走点/瞬移改由 200ms 跟随帧（companionFollowTick）负责，本 1s tick 只管出手与技能轮转
  // （move:false ⇒ companionStep 不会产出 move/warp，也就不会与跟随帧抢同一份位置）。
  // batch48：按玩家实际路径插值；长路径走完前伙伴沿路径追，不触发 warp。
  const pos = companionFollowPos(ctx, now);
  const acts = companionStep(list, pos, monsters, now, { move: false });
  for (const a of acts) {
    const c = list.find((x) => x.id === a.id);
    const m = ctx.monsters.get(a.targetId);
    if (!c || !m || m.dead) continue;
    if (!companionHasBasicAttack(c.def)) continue;
    // batch49：普攻节奏下限取官服实测最小间隔（2.2s），表内 1.6~1.7s 偏快。
    c.combatAt = now;
    const dmg = Math.max(1, Math.round(c.def.attack * (0.9 + Math.random() * 0.2)));
    m.hp = Math.max(0, m.hp - dmg);
    const death = m.hp === 0 ? 1 : 0;
    if (death) m.dead = true;
    // batch46D3：伙伴普攻也写入怪物仇恨（官服 f1012：被伙伴打过的怪会反击伙伴）
    m.hateTargetId = String(c.id);
    m.hateUntil = Math.max(m.hateUntil ?? 0, now + HATE_MS);
    const mdef = getMonster(m.tId);
    const sx = Math.round((c.x + 0.5) * 60);
    const sy = Math.round((c.y + 0.5) * 60);
    const tx = Math.round((m.x + 0.5) * 60);
    const ty = Math.round((m.y + 0.5) * 60);
    ctx.send(111, {
      id: c.id,
      skillId: c.def.skillId || '10000001',
      time: Date.now(),
      dir: companionDir(c.x, c.y, m.x, m.y),
      startSing: -1,
      transient: 0,
      attackType: 1,
      needChong: 0,
      targetPixesX: 0,
      targetPixesY: 0,
      castingTime: 0,
      selfX: sx,
      selfY: sy,
      releaseX: sx,
      releaseY: sy,
      targetId: m.id,
      targetX: tx,
      targetY: ty,
      actors: [{
        id: m.id,
        death,
        attackResult: 1,
        curHp: m.hp,
        hurt: dmg,
        hatredName: '',
        status: 1,
        monsterExp: death ? Number(mdef?.exp ?? 0) : 0,
      }],
    }, 0, 0);
    ctx.log('FUBEN COMPANION HIT ' + c.id + ' -> ' + m.id + ' dmg=' + dmg + ' hp=' + m.hp + '/' + m.maxHp);
    if (death) onMonsterDead(ctx, m.id);
  }
  // batch46D2：技能轮转放在基础攻击之后（互不阻塞）；每伙伴每 tick 最多放一个技能。
  for (const c of list) {
    if (Number(c.hp) <= 0) continue;
    companionTryCast(ctx, c, now);
  }
}

/* ── 21G：玩家召唤物（术士 100005/6/7/17/18）────────────────────────────────
 * 取证见 modules/combat_scene/summon.ts 文件头：客户端 S2C_46 建 THING_FOLLOWER，
 * ThingFollower 全类无 AI ⇒ 跟随/索敌/出手/死亡全在服务端；帧序 46 必须先于 111
 * （SkillControl.playPetsAction 按 petAction='appear' 找已存在的 follower）。
 * 帧：46 刷/更新、13 走点、19 瞬移、111 出手与挨打、21 移除。
 */
const summonStates = new WeakMap<Ctx, SummonState[]>();

function summonsOf(ctx: Ctx): SummonState[] {
  return summonStates.get(ctx) ?? [];
}

/** 一行的 S2C_46 载荷（tId 必须命中 ZhaoHuanWuData，csEyePets 会校验并抛错）。 */
function summonRow(s: SummonState, death = 0) {
  return {
    tId: s.tId, id: s.id, x: s.x, y: s.y, dir: 0,
    moveSpeed: Math.max(1, Math.round(s.moveSpeed * 100)),
    lv: s.lv, death, curHp: Math.max(0, s.hp), maxHp: s.maxHp,
    belongTo: s.ownerId,
  };
}

function pushSummonRow(ctx: Ctx, s: SummonState, death = 0): void {
  try { ctx.send(46, csEyePets([summonRow(s, death)]), 0, 0); }
  catch (e) { ctx.log('SUMMON 46 ERROR ' + (e as Error).message); }
}

/** 46F：召唤物回血推 S2C_11 key24（客户端靠 S2C_11 的 updateAttValue 刷血条；46 更新不触发 HP UI）。 */
function pushSummonHp(ctx: Ctx, s: SummonState): void {
  ctx.send(11, { id: s.id, attrs: [{ key: ATT.currHp, value: String(Math.max(0, Math.trunc(Number(s.hp) || 0))) }] }, 0, 0);
}

/**
 * 30C：进图后重推存活召唤物（由 spawnForMap 1600ms 点调用，与 21F 小伙伴同槽位）。
 * 换图时 enterMapAt 不再删台账，只在此把位置重置到玩家落点（px+1,py，与 spawnSummon 同式）
 * 后重推 46 恢复客户端实体。限时型保留 expiresAt：已到期/血量≤0 者不重推（由 summonTick
 * 的 expire 路径发 46 death+21 正常收尾）；玩家已死/离场同样不推（状态已由那两条清场路径删除）。
 */
function repushSummonsForMap(ctx: Ctx, changedMap = true): void {
  // 30C：同图转场（prevMap==mapId）客户端实体未被清，行为与修复前一致——不重推、不动位置。
  if (!changedMap) return;
  const list = summonStates.get(ctx);
  const p = ctx.player;
  if (!list?.length || !p || ctx.dead) return;
  const now = Date.now();
  for (const s of list) {
    if (s.hp <= 0 || (s.expiresAt > 0 && now >= s.expiresAt)) continue;
    s.x = Math.max(0, Math.round(ctx.px) + 1);
    s.y = Math.max(0, Math.round(ctx.py));
    s.nextAttackAt = 0;
    pushSummonRow(ctx, s);
    ctx.log('SUMMON REPUSH ' + s.id + ' map=' + String(p.mapId ?? '') + ' at ' + s.x + ',' + s.y);
  }
}

/** 清场：先发 21（客户端 removeThings 删除实体），再清本地状态（幂等）。 */
function clearSummons(ctx: Ctx, reason: string): void {
  const list = summonStates.get(ctx);
  if (!list?.length) return;
  summonStates.delete(ctx);
  try { ctx.send(21, wvIdsMsg(list.map((s) => s.id)), 0, 0); } catch { /* 连接已关：状态照样清 */ }
  ctx.log('SUMMON CLEAR ' + reason + ' n=' + list.length);
}

/** 召唤技能落地（C2S_111 → deps.onSummonCast）：同类互斥，先删旧再刷新的。 */
function summonOnCast(ctx: Ctx, realId: string): void {
  const p = ctx.player;
  if (!p) return;
  const spec = summonSpecOf(realId);
  if (!spec) return;
  const now = Date.now();
  const had = summonsOf(ctx).length;
  if (had) clearSummons(ctx, 'replace');
  const cs = combatStatsOf(p);
  const fam = fameAttrOf(p);
  const famOn = Boolean(fam && fameActive(fam));
  const tb = talentBonusOf(p);
  const st = spawnSummon(String(p.id), spec, Number(p.lv) || 1, ctx.px, ctx.py, now, {
    maxHp: Number(ctx.maxHp || p.maxHp || 0),
    defense: cs.defense,
    stamina: fourDimOf(p).naiLi,
    magicStren: (famOn && fam ? fam.magicStren : 0) + tb.magicStren,
  }, tb);
  if (!st) { ctx.log('SUMMON SKIP no template ' + spec.model + ' lv=' + p.lv); return; }
  summonStates.set(ctx, [st]);
  pushSummonRow(ctx, st);
  ctx.log('SUMMON SPAWN ' + st.id + ' tId=' + st.tId + ' hp=' + st.hp + ' atk=' + st.minAtk + '-' + st.maxAtk
    + ' skill=' + realId + (had ? ' replace' : '') + (spec.fallback ? ' FALLBACK ' + spec.fallback : ''));
}

/** 每帧：跟随（13）/瞬移（19+13）/出手（111 + 真实扣血）/限时与死亡清理（46+21）。 */
function summonTick(ctx: Ctx, now: number): void {
  const list = summonStates.get(ctx);
  const p = ctx.player;
  if (!list?.length || !p) return;
  if (ctx.dead) { clearSummons(ctx, 'player dead'); return; }
  const monsters = [...ctx.monsters.values()].map((m) => ({ id: m.id, x: m.x, y: m.y, hp: m.hp, dead: m.dead }));
  const acts = summonStep(list, { x: ctx.px, y: ctx.py, lastTargetId: String(p.lastTargetId ?? '') }, monsters, now);
  for (const a of acts) {
    if (a.kind === 'expire') {
      const s = list.find((x) => x.id === a.id);
      if (s) pushSummonRow(ctx, s, 1);
      summonStates.set(ctx, list.filter((x) => x.id !== a.id));
      try { ctx.send(21, wvIdsMsg([a.id]), 0, 0); } catch { /* 连接已关 */ }
      ctx.log('SUMMON EXPIRE ' + a.id + ' reason=' + a.reason);
      continue;
    }
    if (a.kind === 'regen') {
      const s = list.find((x) => x.id === a.id);
      if (s) pushSummonHp(ctx, s);
      ctx.log('SUMMON REGEN ' + a.id + ' +' + a.heal + ' hp=' + a.hp + '/' + a.maxHp);
      continue;
    }
    if (a.kind === 'move') {
      // 29B P0：与 sendMonsterStep 同形多点帧（points≥2、格心 px/py），禁止单点无 px/py（客户端朝原点走）。
      ctx.send(13, wvMoveReq(a.id, String(p.mapId ?? ''), summonStepPoints(a.fromX, a.fromY, a.x, a.y)), 0, 0);
      continue;
    }
    if (a.kind === 'warp') {
      // 46F：客户端 S2C_19 对 THING_FOLLOWER 走 recorrectPos（setLogicPos 默认同步像素位置并停步）；
      // 若再发 13 [旧格→新格]，ThingFollower.addWalkPath 会全量入队，从新格先走回旧格再走回来。
      // warp 只发 19 即到位。
      ctx.send(19, wvPositionResp(a.id, a.x, a.y, 0), 0, 0);
      continue;
    }
    const s = list.find((x) => x.id === a.id);
    const m = ctx.monsters.get(a.targetId);
    if (!s || !m || m.dead) continue;
    // 出手伤害：ZhaoHuanWuData minAttackVal~maxAttackVal 掷值（desc1 的「继承法强/耐力」无表可依，标 inferred）。
    const sumHit = rollSummonHit(s, Math.random(), Math.random());
    const dmg = sumHit.hurt;
    m.hp = Math.max(0, m.hp - dmg);
    const death = m.hp === 0 ? 1 : 0;
    if (death) m.dead = true;
    const mdef = getMonster(m.tId);
    const sx = Math.round((s.x + 0.5) * 60);
    const sy = Math.round((s.y + 0.5) * 60);
    const tx = Math.round((m.x + 0.5) * 60);
    const ty = Math.round((m.y + 0.5) * 60);
    ctx.send(111, {
      id: s.id,
      skillId: s.spec.attackSkill,
      time: Date.now(),
      dir: summonDir(s.x, s.y, m.x, m.y),
      startSing: -1,
      transient: 0,
      attackType: 1,
      needChong: 0,
      // source=0：客户端 useSkillResp 只认 source 0/2/3 才走 handleSkillSource（播施法动作）。
      source: 0,
      targetPixesX: 0,
      targetPixesY: 0,
      castingTime: 0,
      selfX: sx, selfY: sy, releaseX: sx, releaseY: sy,
      targetId: m.id,
      targetX: tx, targetY: ty,
      actors: [{
        id: m.id, death, attackResult: sumHit.attackResult, curHp: m.hp, hurt: dmg,
        hatredName: '', status: 1, monsterExp: death ? Number(mdef?.exp ?? 0) : 0,
      }],
    }, 0, 0);
    ctx.log('SUMMON HIT ' + s.id + ' -> ' + m.id + ' dmg=' + dmg + ' hp=' + m.hp + '/' + m.maxHp);
    if (death) onMonsterDead(ctx, m.id);
    // 怪物反击（本地设计值·inferred）：贴身的怪按 MonsterData 攻击力回手，召唤物会被打死。
    //   不改怪物 AI 的仇恨字段（免得抢玩家仇恨/触发野外封顶），只在召唤物侧记账。
    if (Math.hypot(m.x - s.x, m.y - s.y) <= 2.2 && now >= (s.nextHurtAt ?? 0)) {
      s.nextHurtAt = now + 2000;
      const raw = mdef ? rollAttack(mdef) : MONSTER_HIT;
      const hit = Math.max(1, mitigate(raw, s.defense));
      s.hp = Math.max(0, s.hp - hit);
      ctx.send(111, {
        id: m.id,
        skillId: MONSTER_SKILL,
        time: Date.now(),
        dir: summonDir(m.x, m.y, s.x, s.y),
        startSing: -1, transient: 0, attackType: 0, needChong: 0,
        castingTime: 0,
        selfX: tx, selfY: ty, releaseX: tx, releaseY: ty,
        targetId: s.id,
        targetX: sx, targetY: sy,
        actors: [{ id: s.id, curHp: s.hp, hurt: hit, attackResult: 1, status: 1, death: 0, hatredName: '', monsterExp: 0 }],
      }, 0, 0);
      if (s.hp <= 0) {
        pushSummonRow(ctx, s, 1);
        summonStates.set(ctx, list.filter((x) => x.id !== s.id));
        ctx.send(21, wvIdsMsg([s.id]), 0, 0);
        ctx.log('SUMMON DEAD ' + s.id + ' by ' + m.id + ' hit=' + hit);
      }
    }
  }
}
function enterMapAt(ctx: Ctx, mapId: string, x: number, y: number, uuid = 0): void {
  const p = ctx.player;
  if (!p) return;
  const def = getMap(mapId);
  if (!def) {
    ctx.log(`MAP NOT FOUND ${mapId}`);
    return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
  }
  // 旧场景（换图前）记下来：换图后要通知原副本里剩下的人刷新在场名单
  const prevMap = String(p.mapId ?? '');
  const prevRoom = String(ctx.roomId ?? '');
  // 21F：离开援助单位所在图（f1012）时先清场，避免残影留在客户端场景里。
  if (prevMap && prevMap !== mapId) clearFubenCompanions(ctx, prevMap + '->' + mapId);
  // 30C：换图保留召唤物台账（hp/模板/到期不变）。客户端换图 removeAllThing 只清实体视图，
  //   服务端状态须留存并在 1600ms spawnForMap 点重推 46（与 21F 小伙伴同槽位，避开当帧删除窗口）。
  //   断线离场（leaveScene）/玩家死亡（summonTick）仍清场，不在此豁免。
  // 第 197 轮：进 FubenConfig 登记图（含团本 T_ 图）复位本轮伤害统计（S2C_340）。
  if (fubenRowOf(mapId)) fsReset(p, mapId);
  // 第 207 轮：公会龙 / 终极 Boss 图同样要记住回城图（它们不是 isCopyMap）
  if (glSceneOfMap(mapId) && !glSceneOfMap(prevMap)) p.returnMapId = prevMap || 'm1001';
  // 第 259 轮：TBC 活动副本（S_f1019/20/21）与团本（T_f*/T_syf*）不是 isCopyMap（前缀不匹配 /^f\d+/），
  //   但同样要记回城图、复位通关标记与计时，否则打完不结算、退出回不去。
  if (isCopyMap(mapId) || isActFuBen(mapId) || fwIsTeamMap(mapId)) {
    if (!isCopyMap(prevMap) && !isActFuBen(prevMap) && !fwIsTeamMap(prevMap)) p.returnMapId = prevMap || 'm1001';
    // r320：fubenCleared 仍是「本连接已领过本次进图奖励」的缓存，真源在 scene.clearedBy
    //（同房间两人各领一次、同一实例不重复领）。
    ctx.fubenCleared = false;
    ctx.fubenEnterAt = Date.now();
    // 第 140 轮：大秘境进图复位本轮击杀计数与层数（806 击杀进度 / 800 结算层数用）
    if (isBigMiJingMap(mapId)) {
      ctx.dmjKills = { boss: 0, mob: 0 };
      ctx.dmjCeng = Number(getRoom(String(ctx.roomId ?? ''))?.ceng ?? 0) || 1;
    }
  }
  const px = Number.isFinite(x) && x >= 0 ? x : def.x; // batch26j TC-024: 0 是合法坐标（网页/传送点可落在原点），NaN/负数才回落图默认点
  const py = Number.isFinite(y) && y >= 0 ? y : def.y;
  p.mapId = mapId;
  p.mapX = px;
  p.mapY = py;
  // 第 260 轮：剧情血线台账与「结局框已推」标记跟着进/出剧情图复位。
  //   不能在 spawnForMap 的 plot 分支里复位——一旦 spawns.json 补了 jq1001 键，第一分支就命中、plot 分支不再执行。
  if (mapId === PLOT_MAP) {
    ctx.plotRate = 1;
    ctx.plotOverPushed = false;
  } else if (prevMap === PLOT_MAP) {
    delete ctx.plotRate;
    delete ctx.plotOverPushed;
  }
  world.save();
  ctx.px = px;
  ctx.py = py;
  // r320：进图即切场景（先离旧场景再进新场景，引用计数归零时旧场景立刻销毁）。
  // 注意：这里不再 `ctx.monsters.clear()` —— 清表语义改为「换一个场景实例」，
  // 同场景其他人（同房间副本/同公会 Boss/野外）的怪不能被单个玩家进图清掉。
  // 单人副本/剧情图因为键带 `#p:<playerId>`，每次进图必然是全新实例，等价于旧 clear()。
  const prevSceneKey = ctx.scene?.key;
  const sc = joinScene(ctx);
  ctx.log(`SCENE ${sc ? sc.key + ' tier=' + sc.tier + ' peers=' + sc.peers.size : '(none)'}`
    + (prevSceneKey && prevSceneKey !== sc?.key ? ` from=${prevSceneKey}` : ''));
  ctx.send(201, { mapId, x: px, y: py }, 0, uuid);
  // 19AA：客户端 S2C_201 → doEnterMap → changeMap 会调 removeAllThing(THING_NPC)/removeAllThing() 清掉全部怪物实体。
  // 服务端必须同步重置 announced/announcedMap，否则同图重进或跨图回切后会被「17 suppressed」/announced.has 永久拦截。
  ctx.announced?.clear();
  ctx.announcedMap = '';
  // r369 Batch 19E（P0，19A）：进图后补发自己的 S2C_34（官服「登录进图后必发」口径）。
  //   必须排在 201 之后：客户端 updateWeaponType 先 getThing(id) 再写 net_weapon，场景实体没建好时
  //   那一帧会被静默丢弃；进图是玩家模型一定存在的第一个时刻。
  pushPlayerStyle(ctx, p);
  // 第 204 轮：魔塔层图（fzmtzs_00N，regex /^f\d+/ 不匹配，故 spawnForMap 无自动刷怪）由 FubenConfig.boss 真实配置刷怪，
  //   C2S_111 对这里的怪实际扣血才能累计 1412 伤害；不凭战力合成。
  if (/^fzmtzs_/i.test(mapId) && !Object.prototype.hasOwnProperty.call(SPAWNS, mapId)) {
    const bosses = bossListOf(mapId);
    if (bosses.length) {
      const placed = dungeonBossPoints(mapId, bosses, OFFICIAL_POINTS[mapId]);
      SPAWNS[mapId] = placed.map((b) => ({
        tId: b.tId, x: b.x, y: b.y, respawnSec: 30,
      }));
      ctx.log('MOTA SPAWN ' + mapId + ' tids=' + bosses.join(','));
    }
  }
  // 第 204 轮：1412 魔塔预伤害弹窗（HOT-only，resp=IntStrMsg）。
  //   strValue = 本阶段在魔塔层图里累计的真实扣血（C2S_111 实际 hurt），intValue = 当前魔塔阶段剩余秒数。
  //   两者都是服务端自有事实：伤害来自真实战斗事件，倒计时来自 MotaState.phaseEndsAt，不引入任何自拟阈值。
  if (isMoTaMap(mapId) && /^fzmtzs/i.test(mapId)) {
    const mst = motaStateOf(p);
    if (mst) {
      const nowMs = Date.now();
      if (mst.phaseEndsAt <= nowMs && motaTickNotice(mst, ctx)) world.save();
      const leftSec = motaPreHurtTouch(p, mapId, nowMs, mst.phaseEndsAt);
      world.save();
      const body = motaPreHurtPayload(p.preHurt?.damage, leftSec);
      ctx.push(1412, body, 0, 0);
      ctx.log('MOTA 1412 pre-hurt map=' + mapId + ' dmg=' + body.strValue + ' left=' + body.intValue);
    }
  }
  // 第 194 轮 M1-a：进图补发该图还活着的陷阱（31 是纯 S2C，两表都有 AroundTrap）。
  {
    const trapsNow = tpList(mapId);
    if (trapsNow.length) {
      ctx.send(31, wvAroundTrap(trapsNow), 0, 0);
      ctx.log('TRAP 31 snapshot ' + trapsNow.length + ' map=' + mapId);
    }
  }
  mpJoin(ctx);
  ctx.log(`ENTER MAP ${mapId} ${def.name} res=${def.resId} at ${px},${py}`);
  // 第 82 轮：进副本立刻把在场名单扇给同实例的伙伴（普通图 320 / 大秘境 789 / 团本 330）；
  // 若上一张图也是副本，再扇一次旧场景，让留下的人看到自己离开
  if (isCopyMap(mapId) || fwIsTeamMap(mapId)) broadcastCopyView(ctx);
  if (prevMap && prevMap !== mapId) broadcastCopyViewAt(prevMap, prevRoom, String(p.id), String(p.guild?.id ?? ''));
  ctx.bcastUntil = Date.now() + 40000;
  ctx.bcastAt = 0;
  const spawnT = setTimeout(() => spawnForMap(ctx, prevMap !== mapId), 1600);
  if (ctx.scene) sceneAddTimer(ctx.scene, spawnT);
}




/**
 * r320：把玩家接进一个**已经刷过怪**的场景（后进场/重连）。
 *
 * 官服 17 是增量流（进入视野才推一次），所以我方也按 `ctx.announced` 去重补发：
 *   · 官方实例图（OFFICIAL_SPAWNS.instances）——只推视野半径内的怪，与 spawnForMap 的进图批同口径；
 *   · 其余图（副本/活动/公会 Boss/剧情）——全量补发，官服副本也是全量进场景。
 * 不重刷、不动场景里的怪，只补客户端实体。
 */
function resyncSceneTo(ctx: Ctx): void {
  const p = ctx.player;
  const sc = ctx.scene;
  if (!p || !sc) return;
  const mapId = String(p.mapId ?? '');
  const official = !!OFFICIAL_SPAWNS.instances[mapId]?.length;
  if (!ctx.announced) ctx.announced = new Set<string>();
  const alive = [...sc.monsters.values()].filter((m) => !m.dead);
  const vis = official
    ? alive.filter((m) => Math.hypot(m.x - ctx.px, m.y - ctx.py) <= OFFICIAL_AOI_RADIUS)
    : alive;
  const fresh = official ? vis.filter((m) => !ctx.announced!.has(String(m.id))) : vis;
  for (const m of fresh) ctx.send(17, { monsterMsgList: [monsterMsg(m, official)] }, 0, 0);
  if (official) {
    for (const m of fresh) ctx.announced!.add(String(m.id));
    if (fresh.length) ctx.announcedMap = mapId;
  }
  // r320 Stage 2：后进场玩家也要看到场上还没被捡走的掉落物（否则永远拾不到）。
  // 先清掉已过期的，再按 S2C_18 原形状补发一份全量快照。
  const expiredHere = sceneExpireDrops(sc);
  if (expiredHere.length) broadcastDropRemoval(ctx, expiredHere);
  if (sc.drops.size) {
    const itemList = [...sc.drops.entries()].map(([uuId, d]) => ({
      uuId, tId: d.tId, count: d.count, x: d.x, y: d.y, canPickup: 1, owner: '', protectedTime: '0',
    }));
    ctx.send(18, { mapId, itemList }, 0, 0);
  }
  ctx.log(`SCENE RESYNC ${sc.key} peers=${sc.peers.size} monsters=${alive.length} sent=${fresh.length} drops=${sc.drops.size}`);
}



function onClientSceneReady(ctx: Ctx): void {
  if (!ctx.player) return;
  // 19AA：客户端 NetClient.ts:16927 在 m1003<->m1004 / m1002<->m1003 切图时先弹 1s 遮罩，
  // 1s 后才调 doEnterMap→changeMap→removeAllThing 并随后发 C2S_7；此处重置 announced 并立即补发可见怪。
  ctx.announced?.clear();
  ctx.announcedMap = '';
  if (ctx.scene?.spawned) resyncSceneTo(ctx);
}

function spawnForMap(ctx: Ctx, changedMap = true) {
  const p = ctx.player;
  if (!p) return;
  // r320：刷怪是**场景级**动作。场景里已经刷过就不再重复刷（后进玩家只补快照）——
  // 否则第二个玩家进野外会把第一个人正在打的怪全部清空重刷（残血白打、仇恨丢失）。
  // 单人副本/剧情图的场景键带 `#p:<playerId>`，每次进图都是新实例 ⇒ 仍然每次清表重刷，与 r319 等价。
  const sc = ctx.scene;
  if (sc?.spawned) {
    ctx.log(`SPAWN ${String(p.mapId)} skip(already spawned) scene=${sc.key}`);
    resyncSceneTo(ctx);
    // 21F：场景已刷过时登录/重进仍要补刷援助小伙伴（spawnFubenCompanions 幂等）。
    spawnFubenCompanions(ctx);
    // 30C：同图重进/已刷场景同样不清召唤物实体（changeMap 同图只清 NPC、召唤物实体仍在）；
    //   但换图进入已刷场景时实体已被 removeAllThing 清掉，须在此重推（与下方正常路径同一 1600ms 点）。
    repushSummonsForMap(ctx, changedMap);
    return;
  }
  ctx.monsters.clear();
  let pts = SPAWNS[String(p.mapId)] ?? [];
  // 第 207 轮：公会龙 / 终极 Boss 图（fns003/fns004/fbp006，`/^f\d+/` 不匹配 ⇒ 不是 isCopyMap）
  //   用 `FubenBossConfig.mapId` 的真实 boss 行刷怪；`FubenConfig.boss` 这三行全空，走原来的分支只会刷出 0 只。
  const glMapScene = glSceneOfMap(String(p.mapId ?? ''));
  if (!pts.length && glMapScene) {
    const def = getMap(String(p.mapId));
    const bosses = bossListFromBossTable(String(p.mapId));
    const bx = def?.x ?? 20;
    const by = def?.y ?? 20;
    pts = bosses.map((tId, i) => ({
      tId, x: bx + (i % 2) * 4, y: by >= 12 ? by - 8 - Math.floor(i / 2) * 4 : by + 8 + Math.floor(i / 2) * 4, respawnSec: 0,
    }));
    if (pts.length) ctx.log('GUILD LONG SPAWN ' + String(p.mapId) + ' scene=' + glMapScene + ' tids=' + bosses.join(','));
  }
  // 第 259 轮：TBC 活动副本（S_f1019/20/21）。坐标不自己摆位，直接取 TuiJianGuaJiData 的官方推荐挂机点
  //   （zuobiao="S_f1019,83,88"，monsterID 与 FubenConfig.boss 的四个首领逐一对应）。
  if (!pts.length && isActFuBen(String(p.mapId))) {
    const actRows = actFubenSpawns(String(p.mapId));
    pts = actRows.map((r) => ({ tId: r.tId, x: r.x, y: r.y, respawnSec: 30 }));
    if (pts.length) ctx.log('ACT FUBEN SPAWN ' + String(p.mapId) + ' n=' + pts.length + ' tids=' + actRows.map((r) => r.tId).join(','));
  }
  // 第 260 轮：主线剧情战斗图 jq1001（诺克蒂丝）。前缀是 jq 不是 f ⇒ 既不是 isCopyMap 也不是 isActFuBen，
  //   仓库里也没有它的刷怪点（TuiJianGuaJiData / MonsterPointData / FubenBossConfig 都无 jq1001 行），
  //   所以取 FubenConfig.boss 的官方 BOSS id + MapConfig.inPoints 的官方落点，再沿 +y 偏移放一只（偏移是本地设计值）。
  if (!pts.length && String(p.mapId) === PLOT_MAP) {
    const plotRows = plotSpawns(PLOT_MAP);
    pts = plotRows.map((r) => ({ tId: r.tId, x: r.x, y: r.y, respawnSec: r.respawnSec }));
    ctx.plotRate = 1;
    if (pts.length) ctx.log('PLOT SPAWN ' + PLOT_MAP + ' n=' + pts.length + ' tids=' + plotRows.map((r) => r.tId + '@' + r.x + ',' + r.y).join(','));
    else ctx.log('PLOT SPAWN ' + PLOT_MAP + ' n=0 (FubenConfig.boss / MapConfig.inPoints 缺行)');
  }
  // r318 Stage 2b（P0-2）：帮派 BOSS 图 —— 用 GuildBossData.bossTid 刷一只真 Boss，血量取 bossHp（不是 needDamage）。
  //   落点取 MapConfig 的 x/y（与公会龙/剧情图同一套做法），坐标偏移属本地设计值。
  if (!pts.length && gbRowOfMap(String(p.mapId))) {
    const row = gbRowOfMap(String(p.mapId))!;
    const gate = gbEnterGate(p, String(p.mapId));
    if (gate.ok) {
      const def = getMap(String(p.mapId));
      pts = [{ tId: row.bossTid, x: def?.x ?? 20, y: def?.y ?? 20, respawnSec: 0 }];
      ctx.log('GUILD BOSS SPAWN ' + row.id + ' tid=' + row.bossTid + ' hp=' + gate.hp + ' dmg=' + gate.dmg
        + '/' + gate.hp + ' scale=' + String(process.env.GUILD_BOSS_HP_SCALE ?? 1));
    } else {
      ctx.log('GUILD BOSS SPAWN SKIP ' + String(p.mapId) + ' reason=' + gate.reason);
    }
  }
  // 第 19X 轮（P0）：副本图 boss 落点改为「官方点位优先，旧自动摆位兜底」。
  //   触发条件保持旧的 `!pts.length`：spawns.json 已配点位的图（f1001/f1002）继续按配表刷，
  //   本批**不**覆盖它们 —— f1001 的 spawns.json 是 3 只鼠人（Mb1001003/4），coop_fuben 门禁
  //   （13 条 e2e，含「B 击杀最后一只怪后双方均收到 S2C_202」「B 掉线不卡死 A」）就建立在这批
  //   小怪上；改成 4 只高血量 boss 会让那两条判据超时变红（实测 11/13）。
  //   有官方点位但没配 spawns.json 的图（f1012 等 15 张）才走下面的官方点位分支。
  if (isCopyMap(String(p.mapId)) || fwIsTeamMap(String(p.mapId))) {
    // 19X（P0）：官方点位优先、旧自动摆位兜底，详见 core/dungeon-spawn.ts 文件头。
    //   旧实现只用 MapConfig.inPoints 按 3 格行列铺开（f1012 全落入口 94,11 一带）。
    const mid0 = String(p.mapId);
    const bosses = bossListOf(mid0);
    const placed = dungeonBossPoints(mid0, bosses, OFFICIAL_POINTS[mid0]);
    const bossPts = placed.map((b) => ({
      tId: b.tId, x: b.x, y: b.y, respawnSec: 0,
    }));
    // r385 Batch 20L（P0 根因）：20A 把这里写成无条件 `pts = bossPts`，把 spawns.json/其他分支已经排好的
    //   小怪一起覆盖掉了（f1001 的 Mb1001003/4、f1002 的 Mb1002002 全被删）—— 20A 提交说明还写着
    //   「触发条件保持旧的 !pts.length」，代码却已去掉该守卫。现在改回**合并**：已有条目保留，Boss 去重追加。
    const have = new Set(pts.map((q) => String(q.tId)));
    const mergedBoss = bossPts.filter((b) => !have.has(String(b.tId)));
    pts = pts.concat(mergedBoss);
    if (bossPts.length) {
      const off = placed.filter((b) => b.src === 'official').length;
      ctx.log('COPY BOSS PLACEMENT ' + mid0 + ' n=' + bossPts.length + ' official=' + off + '/' + bossPts.length
        + ' pts=' + bossPts.map((q) => q.tId + '@' + q.x + ',' + q.y).join(';'));
    }
    // r398 Batch 20Z：副本小怪「每 Boss 成群」的密度依据（20L 把怪组条目数当整图只数 ⇒ 每 Boss 1 只）。
    //   依据三层见 core/dungeon-mobs.ts 文件头：秘境吃 FubenConfig.monsterCount；同 resId 的普通/英雄本吃该秘境表值；
    //   其余取表推导的每 Boss 平均密度。日志把 tier + 每 Boss 只数写出来，便于真机核对。
    const def0 = getMap(mid0);
    const mobPlan = dungeonMobPlan(mid0, bossPts, { x: Number(def0?.x ?? ctx.px), y: Number(def0?.y ?? ctx.py) });
    const mobPts = mobPlan.points;
    if (mobPts.length) {
      pts = pts.concat(mobPts);
      const byTid = new Map<string, number>();
      for (const q of mobPts) byTid.set(q.tId, (byTid.get(q.tId) ?? 0) + 1);
      ctx.log('COPY MOBS ' + mid0 + ' n=' + mobPts.length + ' types=' + byTid.size
        + ' perBoss=' + mobPlan.basis.perBoss.join('/') + ' basis=' + mobPlan.basis.tier + '(' + mobPlan.basis.source + ')'
        + ' respawn=0' + (mobPlan.pathPoints.length ? ' path=' + mobPlan.pathPoints.length : '')
        + ' [' + [...byTid.entries()].map(([k, n]) => k + 'x' + n).join(' ') + ']');
    }
  }
  // r292：官方刷怪表（官服抓包 S2C_17 提取，tools/extract-official-spawns.mjs 生成）。
  //   instances[mapId] = [{id,tId,x,y,obs}]——官服真实例：怪 id 用官服原值（M787388 等），
  //   保证回放官服 C2S_111 targetId 98.4% 直接命中我方世界；maps[mapId] 作点位补充。
  let officialInstances = false;
  {
    const mid = String(p.mapId);
    const inst = OFFICIAL_SPAWNS.instances[mid];
    const fieldLike = !isCopyMap(mid) && !isActFuBen(mid) && !fwIsTeamMap(mid) && mid !== PLOT_MAP && !glMapScene && !isMoTaMap(mid);
    if (fieldLike && inst?.length) {
      pts = inst
      // r383 Batch 20B（P0）：**同一格只摆一只**。instances 是 4 个抓包会话的并集，官服每次重登
      //   都会给同一只 boss 换新 uid（Xy1003101@m1003 136,49 在表里有 8 条记录），旧实现
      //   「一条记录一只怪」⇒ 一格 8 只督察卡德斯（用户 01:00 真机截图）。官服抓包 S2C_17 全量普查
      //   里**任何非普通怪同帧最大只数都是 1**，同一格出现多条记录只可能是跨会话重复观测 ⇒ 按
      //   (x,y) 去重、留 obs 最大的那条（最可能是官服主线会话的原 id，回放 targetId 命中率最高）。
      const dedup = dedupeInstanceSpawns(inst.filter((r) => getMonster(r.tId)), mid);
      if (dedup.dropped.length) {
        const byTid = new Map<string, number>();
        for (const d of dedup.dropped) {
          const k = d.tId + '@' + d.x + ',' + d.y;
          byTid.set(k, (byTid.get(k) ?? 0) + 1);
        }
        ctx.log('OFFICIAL INSTANCE DEDUPE ' + mid + ' drop=' + dedup.dropped.length + '/' + inst.length
          + ' [' + [...byTid.entries()].map(([k, n]) => k + 'x' + (n + 1)).join(' ') + ']');
      }
      pts = dedup.kept
        .map((r) => ({ tId: r.tId, x: r.x, y: r.y, respawnSec: OFFICIAL_RESPAWN_SEC, instId: r.id }));
      if (pts.length) {
        officialInstances = true;
        ctx.log('OFFICIAL SPAWNS ' + mid + ' n=' + pts.length + ' (official instances) respawn=' + OFFICIAL_RESPAWN_SEC);
      }
    }
  }
  // 第 272 轮：野外图优先吃官方点位库（真实坐标 + 真实怪种），静态铺点、按 respawnSec 重生。
  //
  // r357 Batch 15A（P0）：**官方点位优先于 spawns.json**。旧实现是
  //   `const op = pts.length ? [] : (OFFICIAL_POINTS[mid] ?? [])` —— 只要 spawns.json 里有这个图，
  //   官方点位整张被丢弃，而 spawns.json 的野外点位是 tools/gen_spawns.mjs 自拟的「等级 ±4 抽 6 只」，
  //   于是 17 张野外图从官方 6~67 个点位塌成 6 个（真机反馈「地图怪物比官服稀疏」）。
  //   证据：TuiJianGuaJiData.txt 等四张表合计 1128 条官方 (map,x,y,monsterId) 真值（tools/gen-points.mjs 生成
  //   official-points.json），任务表 324 条 monsterPoint 全部能在其中解析；spawns.json 只覆盖 23 图。
  //   现在：官方点位有就用官方，spawns.json 降级成「官方没覆盖的图」的兜底。
  //   ⚠ 但**官方实例点位优先于官方推荐点位**：OFFICIAL_SPAWNS.instances 带官服真实怪 id（M787388 等），
  //     回放官服 C2S_111 的 targetId 靠它命中（s1/1902 的 actors 比例门禁 0.6）。若在这里覆盖，
  //     id 会变成合成值 M300000+i ⇒ 回放 targetId 全落空、actors=0（本批首跑实测 1902 FAIL）。
  {
    const mid = String(p.mapId);
    const op = officialInstances ? [] : (OFFICIAL_POINTS[mid] ?? []);
    const fieldLike = !isCopyMap(mid) && !isActFuBen(mid) && !fwIsTeamMap(mid) && mid !== PLOT_MAP && !glMapScene && !isMoTaMap(mid);
    if (fieldLike && op.length) {
      // 出生点保护：官方点位是「推荐挂机点」，最近的一只离 MapConfig.inPoints 也有 8.9 格（m1001 实测
      // 21~41 格）。但个别图会有贴脸点位，1 级新号出生即被围殴（tools/release/patch-m1001-spawns.py 的
      // 由来）。这里统一按「出生点 N 格内不放怪」过滤，N 是**本地设计值·非官方还原**（沿用该脚本实测的 7 格）。
      const def0 = getMap(mid);
      const sx = Number(def0?.x ?? p.mapX ?? 50);
      const sy = Number(def0?.y ?? p.mapY ?? 29);
      const clear = SPAWN_CLEARANCE;
      // r383 Batch 20B：官方推荐点位表里 110 处 (map,x,y) 是**重复行**（同一格被两行描述，全表 0 例同格不同 tid），
      //   不合并就是一格两只。按 (x,y) 保留首行，顺序稳定 ⇒ 合成 id 不漂。
      const opDedup = dedupePointSpawns(op);
      if (opDedup.dropped.length) {
        ctx.log('OFFICIAL POINTS DEDUPE ' + mid + ' drop=' + opDedup.dropped.length + '/' + op.length);
      }
      const kept = opDedup.kept.filter((r) => Math.hypot(Number(r.x) - sx, Number(r.y) - sy) >= clear);
      if (kept.length) {
        // r361 Batch 18A（P0-a）：**每点一簇 OFFICIAL_PACK 只**，不再「一个点位一只怪」。
        //   17A 诊断：m1001 6 个点位 × 1 只、点距 ≥12.37 格 > 屏宽 11 格 ⇒ 同屏恒 1 只（42 个采样点
        //   min=max=1）；官服 m1003 单波同种怪众数 5（P90 6）、同簇最近邻中位 1.0 格、占地约 4×2 格。
        //   展开是纯函数、偏移固定 ⇒ 坐标与 pts 序号（`M<300000+i>`）在多次 spawnForMap 调用间稳定。
        //   ⚠ 只作用于本分支（官方推荐点位）。官方实例表图（m1003/m1005）在上面已 officialInstances=true
        //     把 op 清空 ⇒ 走不到这里，行为不变（回放 4/4 依赖官方原 id 与原坐标）。
        pts = expandOfficialPack(kept, {
          pack: OFFICIAL_PACK, clearance: clear, spawnX: sx, spawnY: sy, respawnSec: OFFICIAL_RESPAWN_SEC,
          // r383 Batch 20B（P0）：**非普通怪每点恒 1 只**。18A 的「一簇 5 只」只对普通怪成立；
          //   悬赏点（m1006~m1011 的 Xy*：TuiJianGuaJiData 一行一个点位）在官服就是一格一只。
          countOf: (tid) => pointCountFor(tid, OFFICIAL_PACK),
        });
        ctx.log('OFFICIAL POINTS ' + mid + ' n=' + kept.length + ' pack=' + OFFICIAL_PACK + ' monsters=' + pts.length
          + ' respawn=' + OFFICIAL_RESPAWN_SEC
          // r383 Batch 20B：去重已单独记 `OFFICIAL POINTS DEDUPE`，这里的 dropped 只算「出生点净空」丢掉的。
          + (kept.length !== opDedup.kept.length ? ' (clearance ' + clear + ' dropped ' + (opDedup.kept.length - kept.length) + ')' : ''));
        // r369 Batch 18U（P0）：**任务 docmd 点位补一簇**。15C 只补「全图没有该 tid」的怪，于是
        //   m1001 的 Mb1001006（挂机点 (82,33) 已有 5 只）在任务点 (70,13) 永远补不出来 ——
        //   用户真机到了 (70,13) 一只盗贼都没有。这里按 TaskData 全表（不只是进行中的任务）在
        //   「docmd 点 6 格内没有任何目标 tid 点位」时补一簇，挂机点那簇保留；簇内落点过占格表。
        const extra = questClusterPoints(mid, pts, kept, clear, sx, sy);
        if (extra.length) {
          pts = pts.concat(extra);
          ctx.log('QUEST CLUSTERS ' + mid + ' +' + extra.length + ' monsters=' + pts.length
            + ' [' + [...new Set(extra.map((e) => e.tId))].join(',') + ']');
        }
      }
    }
    if (fieldLike && officialInstances && pts.length) {
      const def0 = getMap(mid);
      const sx = Number(def0?.x ?? p.mapX ?? 50);
      const sy = Number(def0?.y ?? p.mapY ?? 29);
      const extra = questClusterPoints(mid, pts, pts, SPAWN_CLEARANCE, sx, sy);
      if (extra.length) {
        pts = pts.concat(extra);
        ctx.log('QUEST CLUSTERS ' + mid + ' +' + extra.length + ' monsters=' + pts.length
          + ' [' + [...new Set(extra.map((e) => e.tId))].join(',') + ']');
      }
    }
  }
  // 第 266 轮：野外图不再按固定点位摆怪（坐标是自拟的、离玩家 20~40 格 ⇒ 进图看不到怪），
  //   交给 aoiTopUp 围绕玩家刷新；副本/活动/剧情/公会龙/魔塔仍走各自的真实点位分支。
  const aoiMode = aoiEnabledFor(String(p.mapId));
  if (aoiMode) pts = [];
  const list: ReturnType<typeof monsterMsg>[] = [];
  pts.forEach((pt, i) => {
    const def = getMonster(pt.tId);
    if (!def) return;
    // r292：官服实例 id 优先（spawn-monster 官服原值 M787388 等，回放 C2S_111 直接命中）。
    // 其余点位怪 id 用「点位序号」稳定生成（M<300000+i>）：spawnForMap 一次进图链路会触发
    // 2~3 次（status.md 踩坑记录），MON_SEQ 自增会让每批 id 漂移 ⇒ 探针/客户端引用旧 id 失效。
    const id = pt.instId ?? (/^M\d+$/.test(pt.tId) ? pt.tId : `M${300000 + i}`);
    // r318 Stage 2b：帮派 BOSS 的血量以 GuildBossData.bossHp（×scale）为准，不用 MonsterData.maxHp；
    //   本轮已打掉的伤害要续上（中途退出再进图，血条接着掉，不是满血重来）。
    const gbSpawn = gbRowOfMap(String(p.mapId));
    const gbSpawnOn = !!gbSpawn && String(gbSpawn.bossTid) === String(pt.tId);
    const gbGate = gbSpawnOn ? gbEnterGate(p, String(p.mapId)) : null;
    const mHp = gbSpawnOn && gbGate?.ok ? Math.max(0, gbGate.hp - gbGate.dmg) : def.maxHp;
    const mMaxHp = gbSpawnOn && gbGate?.ok ? gbGate.hp : def.maxHp;
    const m: MonsterState = sceneMonster({
      id, tId: pt.tId, lv: def.lv, hp: mHp, maxHp: mMaxHp,
      x: pt.x, y: pt.y, dead: false, respawnSec: pt.respawnSec,
      homeX: pt.x, homeY: pt.y,
      // r292：官服实例怪重生时恢复原 id（onMonsterDead 的 nid 逻辑读这个键）
      homeKey: pt.instId,
    });
    ctx.monsters.set(id, m);
    list.push(monsterMsg(m, true));
  });
  if (aoiMode) {
    const n = aoiTopUp(ctx);
    ctx.bcastAt = Date.now();
    // 维护脚本 rd-enter-game.sh 等的是 `SPAWN <mapId> ` 前缀，格式保持不变
    ctx.log(`SPAWN ${p.mapId} ${n} monsters aoi=1`);
  } else {
    // r292 官服对齐：官方实例图首帧也只推可视半径内（官服进图实测单帧 1~5 只增量流，
    // 338 只全量是官服从不发的形态）；怪仍全部注册进 ctx.monsters（走到近处由 AI step 的
    // REBROADCAST 推进视野）。其余图（副本/活动）保持全量——官服副本也是全量进场景。
    const mapId0 = String(p.mapId ?? '');
    if (OFFICIAL_SPAWNS.instances[mapId0]?.length) {
      // r292 官服形状：官服进图逐帧 1 只连发（实测 11:49:50 起 8 连帧 n=1），不做大帧全量
      const vis = list.filter((m) => Math.hypot(Number(m.x) - ctx.px, Number(m.y) - ctx.py) <= OFFICIAL_AOI_RADIUS);
      // 同一次进图 spawnForMap 会被触发 2~3 次（201 切图 + 209 链路），官服进图只推一批——
      // 用 announcedMap 去重，避免 17 帧数翻倍（实测 156 → 78 的一半会到官服 21 量级）。
      if (String(ctx.announcedMap ?? '') === String(p.mapId) && (ctx.announced?.size ?? 0) > 0) {
        ctx.log(`SPAWN ${p.mapId} ${list.length} monsters (official re-entry, 17 suppressed)`);
        return;
      }
      ctx.announcedMap = String(p.mapId);
      for (const msg of vis) ctx.send(17, { monsterMsgList: [msg] }, 0, 0);
      // r301 订正：官服进图的两批 17（行 205-219 逐只 ×15 + 行 286-290 的 5/3/2/5/1）合计 **31 只**，
      //   正是该视野内的全部怪 —— 官服每只怪只公告一次（15+16=31，不是同一批重播两次）。
      //   所以我方也不再「3s 后整批重播」，改为公告一次 + 后续增量（see aiStep 的 NEW-IN-VIEW）。
      ctx.announced = new Set(vis.map((v) => String(v.id)));
      ctx.log(`SPAWN ${p.mapId} ${list.length} monsters (visible ${vis.length} framed)`);
    } else if (list.length) {
      ctx.send(17, { monsterMsgList: list }, 0, 0);
      ctx.bcastAt = Date.now();
      ctx.log(`SPAWN ${p.mapId} ${list.length} monsters`);
    }
  }
  // r320：刷怪帧只发给了触发者；同场景其他人（同房间副本/同公会 Boss/野外）也要拿到这批实体。
  // 用 resyncSceneTo 而不是重发同一份 list：官方实例图按各自坐标算视野，别人该看到的是他那一段。
  // r320：`spawned` 只在**真的刷出了怪**时置位。以前无条件置位会踩到一个真实缺陷：
  // 玩家上次下线时停在帮派 Boss 图 → 登录时 enterRole 先 joinScene + spawnForMap，
  // 此刻 Boss 还没召唤（gate=not-summoned）⇒ 刷出 0 只却把场景标成「已刷」，
  // 之后再召唤并 209 进图就会走 skip 分支，永远看不到 Boss（实测复现）。
  if (sc) sc.spawned = sc.monsters.size > 0;
  if (ctx.scene) {
    for (const q of ctx.scene.peers as unknown as Set<Ctx>) {
      if (q === ctx || !q.player) continue;
      resyncSceneTo(q);
    }
  }
  // 第 263 轮：TBC 活动副本的传送门（S2C_1503，热更表独占号）。
  //   时序要求：必须在 201 → MAP_ENTER → MainUI.updateView → FubenView.refresh 之后推 ——
  //   refresh 内会 menNode.active=!1（client-hot/FubenView.ts offset 13592），且首次 showSubView 是
  //   异步 loadRes（BaseView.ts offset 1746），当帧推必丢。本函数由 enterMapAt 的 1600ms 定时器触发，天然晚于上述链路。
  //   1503 只有热更表有 resp 类型 ⇒ 旧表跳过（对齐 plotPushOnHp 的 isHot 守卫）。
  const gateId = gateForMap(String(p.mapId));
  if (gateId) {
    ctx.send(1503, { str: gateId }, 0, 0);
    ctx.log('GATE 1503 ' + String(p.mapId) + ' id=' + gateId);
  }
  // 第 19X 轮（P0）：补推 S2C_321。
  //   客户端进本 +0.7s 就发 C2S_321（早于本函数的 1600ms 定时器），那一帧只能按配置预演；
  //   真怪此刻才进场景。19T 实证：刷怪后**没有任何补推点**（全仓 send(321) 只此一处），
  //   于是「副本目标」列表里的坐标/血量永远停在预演值，boss 死了也不会变灰。
  //   这里对「已请求过 321 且当时没有实体」的连接补一帧真实值（bossInfo 来自 ctx.monsters，
  //   字段与 FubenView.renderItem / updateBossDieInfo 读的完全一致）。只补一次，补完清标记。
  //   实现在 combat_scene 模块内（resyncBossInfoIfPending），与 321 handler 共用同一份帧形。
  resyncBossInfoIfPending(ctx, String(p.mapId));
  // 21F：刷怪（进图 1600ms、加载幕之后）再刷援助小伙伴——201 当帧发 16 会被 changeMap 的
  //   removeAllThing 清掉，官服录像里两名友军是随场景一起出现的，故挂在这里而不是 enterMapAt。
  spawnFubenCompanions(ctx);
  // 30C：同理在 1600ms 点重推召唤物 46（换图保留、限时保留到期；同图重进时客户端实体未清，
  //   重复 46 为同 id 原地更新，幂等无害）。
  repushSummonsForMap(ctx, changedMap);
}

/** 复活：回满血蓝 + net_dead=0。客户端 ReliveBianQiangDlg 靠 S2C_22 回调关面板，
 *  其它路径（超时自动复活）靠 S2C_11 的 net_dead=0 触发 notifyRelive。 */
function revivePlayer(ctx: Ctx, reason: string, uuid?: number) {
  const p = ctx.player;
  if (!p) return;
  const r = applyExp(p, 0);
  ctx.hp = r.maxHp;
  ctx.dead = false;
  p.hp = r.maxHp;
  p.mp = r.maxMp;
  // 第 269 轮：复活时清掉全图仇恨。否则刚站起来就被上一轮追着打的怪接着咬，
  //   60 秒的复活面板还没走完人又死了（真机实测的死亡循环）。
  for (const m of ctx.monsters.values()) m.hateUntil = 0;
  world.save();
  if (uuid !== undefined) {
    ctx.send(22, {
      id: p.id, death: 0, x: ctx.px, y: ctx.py,
      curHp: ctx.hp, maxHp: r.maxHp, curMp: r.maxMp, maxMp: r.maxMp,
      moveSpeed: 100,
    }, 0, uuid);
  }
  const reliveAttrs = {
    id: p.id,
    attrs: [
      { key: ATT.currHp, value: String(ctx.hp) },
      { key: ATT.currMp, value: String(r.maxMp) },
      { key: ATT.dead, value: '0' },
    ],
  };
  ctx.send(11, reliveAttrs, 0, 0);
  // r320：复活同样要扇给同场景旁观者 —— 客户端 thingReliveResp / notifyRelive 靠它清掉
  // 别人头顶的 ReliveWaitEff 并恢复站立（只发自己会让队友一直显示「等待复活」）。
  for (const q of sceneOthers(ctx, ctx.px, ctx.py)) q.send(11, reliveAttrs, 0, 0);
  if (isCopyMap(String(p.mapId ?? '')) || fwIsTeamMap(String(p.mapId ?? ''))) broadcastCopyView(ctx);
  ctx.log(`PLAYER RELIVE (${reason}) at ${ctx.px},${ctx.py}`);
}


/** Server-initiated S2C_4 LoginPlayerExtendRes: the client enters the map on this. */
/** 装等(3016)：角色面板「装等: X」。按已穿装备（bag 2/3）的 itemLv 取平均，无装备为 0。 */
function equipLvOf(p: PlayerRecord): number {
  return pvEquipLvOf(p);
}

// ---- r314 Stage 1 / Stage 3：冷启动 49 门控与登录批推送（口径见 docs/official-login-bootstrap.md）----



/**
 * r314 Stage 1：冷启动（本连接出现过 C2S_1344）时排定 S2C_49 VersionInfo。
 * 幂等三重门：isHot / versionInfoPushed（已推即跳）/ coldStartSeen（重连连接恒 false ⇒ 永不排）。
 * 不设任何时间兜底：官服 32 连接里重连段（有 enterRole 无 1344，1902 #7-#13 等 10 条）一个 49 都不发，
 * 时间兜底会让局中重连误推 49 触发客户端 ENTER_GAME 抢走重连流程（r314-plan Stage 1 裁定）。
 * VERINFO_DELAY_MS 保留为真机延迟标定入口；官服实测 1344 → 49 = +0.47~0.51s。
 */
function scheduleVersionInfo(ctx: Ctx, delayMs = Number(process.env.VERINFO_DELAY_MS ?? 500) || 500) {
  if (ctx.versionInfoPushed || ctx.viaReconnect || !ctx.coldStartSeen) return;
  if (ctx.pendingVerInfo) clearTimeout(ctx.pendingVerInfo);
  ctx.pendingVerInfo = setTimeout(() => {
    ctx.pendingVerInfo = undefined;
    pushVersionInfo(ctx);
  }, delayMs);
}

/** 标记冷启动门控并在 ≤15s 登录窗内排定 S2C_49（C2S_1344 主路径 + lookPlot=1 首进图兜底）。 */
function noteColdStart(ctx: Ctx, source: '1344' | 'lookPlot') {
  if (ctx.viaReconnect) return;
  if (source === 'lookPlot' && ctx.coldStartSeen) return;
  ctx.coldStartSeen = true;
  ctx.coldStartAt = Date.now();
  if (ctx.lastEnterRoleAt && Date.now() - ctx.lastEnterRoleAt <= 15000) {
    if (source === 'lookPlot') ctx.log('PLOT COLD-START GATE -> schedule 49 (lookPlot=1)');
    scheduleVersionInfo(ctx);
  }
}

/**
 * HOT 1.0.482 的 S2C_49 VersionInfo：热更表把强化/藏品/篝火/天赋数据从 S2C_4 挪到了
 * VersionInfo{versionDataList:[{verDataInfo, verNum}]}，本服下发的等价内容为强化等级
 * （zbStrengLvs / zbStrengSuits）、藏品（cards / cardsj）与空天赋表。
 * 语义要点：客户端 netFun[S2C_49] 尾部是全库唯一的 ENTER_GAME 触发点
 * （LoadingUI.enterGameCallBack 关加载界面 + showDlg("MainUI")），所以必须在 S2C_4 之后
 * 才发 —— 早了会在 doEnterMap 之前把加载界面拆掉，晚了/不发则热更客户端一直停在加载页。
 * 与 OLD 通道对齐：gouHuoInfo(篝火) / xunLianYingInfo 旧表也从未下发，这里同样留默认。
 */
function pushVersionInfo(ctx: Ctx) {
  const p = ctx.player;
  if (!p || ctx.versionInfoPushed) return;
  ctx.versionInfoPushed = true;
  // verNum 0 = 经典服，verNum 1 = TBC 页（客户端 XunlianDlg.tabVer 的两个页签，tabVer 自己按角色等级上锁）。
  // 两个条目都是必须的：NetClient 的 S2C_49 handler 对每个条目都依次跑
  // initVersionInfo / initBurnZheng / initBonfireData / initTalentData，而 initVersionInfo 里的
  // a(t) 解引用 cards.length、initBurnZheng 解引用 zbStrengLvs.length —— 空 repeated 解码即 undefined，
  // TBC 页（xunlianYingMap.get(1)）就绪却缺这些字段时面板会 TypeError。
  // 故 ver1 条目是「全 0 占位壳」：强化 7x16 全 0、藏品 status/lv/star 全 0、篝火空壳，
  // 只有 xunLianYingInfo 取真实台账（第 146 轮训练营）。
  const verEntry = (verNum: number, shell: boolean) => ({
    verNum,
    verDataInfo: {
      zbStrengLvs: STREN_WEIDUS.map((w) => ({
        weidu: w,
        lvs: Array.from({ length: STREN_PARTS }, (_, i) => ({ it1: i, it2: shell ? 0 : strengthLvOf(p, w, i) })),
      })),
      zbStrengSuits: STREN_WEIDUS.map((w) => ({ it1: w, it2: 0 })),
      cards: shell ? cardsPayload({}, new Set<string>()) : cardsPayload(p.cards ?? {}, new Set(p.items.map((i) => i.tempId))),
      cardsj: blankCardsj(),
      // 篝火（GouHuoMsg）：客户端 XunlianItem.checkActiveRed 直接
      // playerData.bonfireData.get(verNum).gouhuoLv，缺条目就是 undefined.gouhuoLv。
      // 我们还没有篝火业务，发一个空壳（0 级 / 无技能 / 无成员）让读取路径安全返回假值。
      // gouhuoSkill 必须留一个空条目：空 repeated 字段不上线（解码即 undefined），而客户端
      // BonFireDlg.refreshList / BonfireManager.getBonfireChenYiData 都无守卫读 gouhuoSkill.length；
      // 空条目 {} 的 skillId/skillLv 为 undefined，config 查表必然落空 → UI 列表为空，零可见副作用。
      // 第 189 轮 Batch-C3：真实篝火台账（gouPayload 保证 players/gouhuoSkill 均非空）。
      gouHuoInfo: gouPayload(p, verNum),
      currOneTalents: [],
      // 训练营台账：客户端 PlayerData.initVersionInfo 里 n && xunlianYingMap.set(verNum, n)，按版本分键。
      xunLianYingInfo: xyInfo(p, verNum),
    },
  });
  ctx.send(49, { versionDataList: [verEntry(0, false), verEntry(1, true)] }, 0, 0);
  // 第 189 轮 Batch-A7：活动窗口已过期的关闭通知（客户端回调只判 code，载荷 IntMsg{it:0}）。
  // 闸门 closed = now >= endtime*1000 且 now >= opentime：开播前/进行中一律不推，避免把入口掐掉。
  {
    const zero = a7ActivityClosedPayload();
    if (zero.ok) {
      const g753 = a7ActivityClosedGate(753);
      if (g753.ok && g753.body.closed) ctx.push(753, zero.body, 0, 0);
      const g915 = a7ActivityClosedGate(915);
      if (g915.ok && g915.body.closed) ctx.push(915, zero.body, 0, 0);
      const g925 = a7ActivityClosedGate(925);
      if (g925.ok && g925.body.closed) ctx.push(925, zero.body, 0, 0);
    }
  }
  ctx.log('PUSH S2C_49 VersionInfo verNum=0 xunlian=' + JSON.stringify(xyInfo(p, 0)) + ' verNum=1 shell');

}

/** 第 189 轮 Batch-C3：冒险 612 登录全量快照（两表都只有 resp → 纯推送）。
 *  客户端 MaoXianManger.updateData 只更新已存在 id，登录必须先灌全部任务再显示。 */
function pushMaoXian(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const ids = [...mxConfigRows(), ...mxBuLuoConfigRows()].map((r) => r.id);
  if (ids.length === 0) return;
  for (const body of mxSnapshotPayload(p, ids)) ctx.send(612, body, 0, 0);
  ctx.log('PUSH S2C_612 MaoXian tasks=' + ids.length);
}
/** 第 176 轮：限时礼包 601/602 补推（S2C_4 之后 900ms）。两表都有 resp 类型。 */
function pushTimeGift(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const nu = tgNormalPayload(p);
  const sp = tgSpecialPayload(p);
  // r362 Batch 18B：空列表整帧不发（与 tgLoginPayloads 同口径）。新号 lv<5 时两条都为空 ⇒
  // 不再补推 601/602；客户端 LimitTimeGiftManager 对缺帧安全（normalGiftInfo 保持 null，
  // getShortTimeGift 里 `null==(t=this.normalGiftInfo)?void 0:t.length` 得 0 ⇒ isShow=false）。
  if (nu.gift.length) ctx.send(601, nu, 0, 0);
  if (sp.gift.length) ctx.send(602, sp, 0, 0);
  ctx.log('PUSH S2C_601/602 TimeGift normal=' + nu.gift.length + ' special=' + sp.gift.length);
}

/** 第 177 轮：新兵训练营 597 全量补推（S2C_4 之后 1200ms，让面板拿到 day 与五张表）。 */
function pushXbTrain(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  ctx.send(597, xbInfoPayload(p), 0, 0);
  ctx.log('PUSH S2C_597 XbTrain day=' + xbInfoPayload(p).day);
}

/** 第 200 轮：531 活动红点聚合。客户端 deal531 的 type==1 是「全量 18 格快照」，
 *  收到就先把 activityStatus 清 0 再逐格写，所以每次都必须给全 18 格（不能只发亮的格子）。 */
function pushRedPoint(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  ctx.push(531, rpBody(p), 0, 0);
}

/** r315：主动推的 `S2C_404`（uuid=0；与客户端 `C2S_404` 回包同构）。 */
function pushGuaJiInfo(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const now = Date.now();
  const run = gjRunOf(p, now);
  if (run.state === 0) return;
  const body = guaJiInfoBody(ctx, run, now);
  ctx.send(404, body, 0, 0);
  ctx.log(`TUOGUAN push 404 status=${(body as { status?: number }).status} logs=${(run.logs ?? []).length} left=${gjLeftMs(run, now)}`);
}

/**
 * r315：`enterRole` 后 +8.5s 主动推一帧 `S2C_404`。
 *
 * 官服实证（docs/r315-plan.md §2.2）：1902 #13 在 enterRole **+8.38s** 主动推（此前无 `C2S_404`）；
 * s1 三次登录是客户端先问（+0.30~0.60s）、应答迟到到 **+7.78~10.17s**。两者落点同区间，
 * 所以这里统一成「一次登录恰一帧，落点 +8.5s」；客户端若已主动问到（`guaJiInfoServed`）则取消，
 * 保证不会「请求回包 + 主动推」双帧。重连也照推（1902 #13 就是重连连接）。
 */
function scheduleGuaJiInfo(ctx: Ctx, delayMs = Number(process.env.GUAJI_INFO_DELAY_MS ?? 8500) || 8500): void {
  clearGuaJiInfo(ctx);
  if (!ctx.player || gjState(ctx.player) === 0) return;
  ctx.pendingGuaJiInfo = setTimeout(() => {
    ctx.pendingGuaJiInfo = undefined;
    if (ctx.guaJiInfoServed || !ctx.player || !liveCtxs.has(ctx)) return;
    ctx.guaJiInfoServed = true;
    pushGuaJiInfo(ctx);
  }, Math.max(0, delayMs));
}

/**
 * r315：按 run 的剩余时长排定「上限到点 → 自动停止托管」。
 *
 * 官服实证：`startTime=1795431844407`，`S2C_402{it:1}` 出现在 `start+7,199,613ms`（2h 预算到点），
 * 且**客户端没有发过 `C2S_402{it:1}`** ⇒ 这是服务端主动推。
 * 顺序必须是「先落盘 `state=2`，再推 `S2C_402{it:1}`」：客户端一收到 402 就立刻发 `C2S_404`，
 * 反序会让它拿到一份 `status=1` 的旧快照。
 */
function armGuaJiStop(ctx: Ctx, run: ReturnType<typeof gjRunOf> = gjRunOf(ctx.player)): void {
  clearGuaJiStop(ctx);
  if (!ctx.player || run.state !== 1) return;
  const left = gjLeftMs(run, Date.now());
  ctx.pendingGuaJiStop = setTimeout(() => {
    ctx.pendingGuaJiStop = undefined;
    const p = ctx.player;
    if (!p || !liveCtxs.has(ctx)) return;
    const settled = gjSettle(p, { now: Date.now() });
    if (settled.state !== 2) return;
    world.save();
    world.flushNow(); // r315 收尾：1→2（上限到点）也是切换点，先落盘再推 402（见下方顺序说明）
    ctx.tuoGuanOn = false;
    ctx.log(`TUOGUAN cap reached -> state=2 endMs=${settled.endMs} stats=${JSON.stringify(settled.stats ?? {})}`);
    ctx.send(402, { it: 1 }, 0, 0);
  }, Math.max(0, left));
}

const wss = new WebSocketServer({ port: PORT, host: '0.0.0.0' });
// 第 269 轮：真机只能连宿主 9100 这一个口（9200/9280/9327 从设备侧 SYN 都到不了），
// 所以把客户端要的 /remote_data、/remote_res 静态资源就地接在同一个端口上。
// Batch 16A：账号接口（注册/登录校验）挂在同一个 9100 上，先于资源代理匹配。
setApiHandler(accountApiHandler(world));
logAccountSummary(world);
attachResourceProxy(wss as unknown as { _server?: import('node:http').Server });

/** 在线连接表：聊天广播要走它（单机里通常只有 1 个连接，探针会开 2 个） */
const liveCtxs = new Set<Ctx>();
// 第 223 轮：社交层只存真实玩家 id，这里把「玩家是否存在」与「谁在线」注入 social.ts。
bindSocial(
  (id) => world.byId(id),
  () => {
    const ids = new Set<string>();
    for (const c of liveCtxs) if (c.player) ids.add(c.player.id);
    return ids;
  },
);





// 第 222 轮：code=0 且载荷 0 字节的 S2C 帧，客户端拿不到 body（frame 的 len 写 0 ⇒ SocketManager 置 null）。
// proto3 下「整体取默认值」（全空 repeated / 空串 / 0）正好编码 0 字节，显式 handler 会踩到：
// 425「无可领档位」就是这样让 MeiRiRenWuDlg.getPanelReward 在 e.strs 上抛 TypeError（docs/empty-payload-audit.md）。
// 这里只做两件事：①同一 msgId 首次出现时记一行 EMPTY0，便于逐号定位；②EMPTY0_GUARD=1 时把 code 降级成 -1，
// 让客户端按「失败」提前 return。默认不降级，避免把「成功但无体」的既有号（如 169 空记录）改成失败。
const EMPTY0_SEEN = new Set<number>();
function noteEmpty0(msgId: number, via: string, log: (s: string) => void): number {
  if (!EMPTY0_SEEN.has(msgId)) {
    EMPTY0_SEEN.add(msgId);
    log(`EMPTY0 S2C_${msgId} via=${via} code=0 bytes=0 (client body=null)`);
  }
  return process.env.EMPTY0_GUARD === '1' ? -1 : 0;
}

wss.on('listening', () => console.log(`${ts()} listening 0.0.0.0:${PORT}  world=${WORLDFILE}`));

// P0-1 存盘改造（2026-11-29）：save() 已改 markDirty+1s debounce 异步写，
// 退出时必须把 debounce 窗口内的脏数据同步落盘，否则 SIGTERM/崩溃丢最多 1s 存档。
// kill -9 无钩子可救（验收判据：最多丢 10s 由 debounce 上限保证），SIGTERM/SIGINT/beforeExit 在此收敛。
let flushOnExit = () => {
  try { world.flushSync(); } catch (e) { console.error(`${ts()} FLUSH_ON_EXIT failed`, e); }
};
process.on('SIGTERM', () => { flushOnExit(); process.exit(0); });
process.on('SIGINT', () => { flushOnExit(); process.exit(0); });
process.on('beforeExit', () => flushOnExit());


// Stage 1 / Batch 1：modules/*.ts 的共享能力注入点。这里只做转发，不改任何语义；
// 新增字段必须先扩 core/deps.ts 的 ServerDeps（禁止 any）。
/** 剧情结束回落的出生图（m1001 = 新手术士森林，MapConfig 有官方 inPoints 落点）。
 *  r325：随 task 模块上移到 deps 构造之前（serverDeps 要在启动时就取到它，const 在下方会落 TDZ）。 */
const PLOT_HOME_MAP = 'm1001';

// P5-4 S6：副本视野扇出/副本图判定/房间清理住 modules/shared/fuben/copyview.ts，
// 这里把 index 私有能力（liveCtxs / 四层场景键 / 视野选项 / 房态扇出）注入进去。
registerCopyView({
  liveCtxs,
  sceneKeyFor,
  sceneTierOf,
  copyViewOptsOf,
  broadcastRoom,
});

registerLoginBatch({
  world,
  STREN_WEIDUS,
  countItem,
  rcLoginLedger,
  ensureVocationSkills,
  pushProgressTasks,
  pushSkills,
  pushMaoXian,
  pushTimeGift,
  pushXbTrain,
  scheduleVersionInfo,
  scheduleGuaJiInfo,
  armGuaJiStop,
  joinScene,
  spawnForMap,
  startPlayerTick,
  autoAcceptMainlineTasks,
  strengthVerPayload,
  dgMingWangList,
  hgGiftPayload,
  rkTabList,
});

const serverDeps: ServerDeps = {
  world,
  liveCtxs,
  pushAttrs,
  enterMapAt,
  onClientSceneReady,
  ackCode,
  countItem,
  consumeItems,
  pushItemStock,
  bagItemInfoOf,
  pushBag0,
  grantFwItem,
  addItemToBag,
  pushMoneyAll,
  pushGoldAll,
  equipLvOf,
  revivePlayer,
  armGuaJiStop,
  motaTickNotice,
  grantSignItems,
  springGrantAwards,
  broadcastGuildState,
  ctxsOfPlayer,
  // ── Batch 2 / shop：商城/拍卖/仓库/日常/累充钱包 ──
  addCangPinItem,
  auctionAll,
  auctionPage,
  broadcastAuction,
  b4Commit,
  dailyPush,
  pushRedPoint,
  pushWalletAll,
  takeLastRawIds: () => { const v = lastRawIds; lastRawIds = []; return v; },
  // ── Batch 2 / blacksmith：强化/锻造/分解/坐骑信息 ──
  noteColdStart,
  // ── Batch 4B / auth：登录/创角/断线重登 ──
  pushMountInfo,
  // ── Batch 2 / skill_talent：技能行与场景扇出 ──
  hjViewPlayer,
  scenePeersOf,
  // ── Batch 3A / bag_equip：背包维度/外观/掉落/任务/宝石回滚 ──
  pushBuff,
  hasBuff,
  removeBuff,
  disperseBuffs: disperseBuffsFor,
  hasControlBuff,
  loginBatch,
  pushFullPlayerSnapshot,
  // ── Batch 3A / guild：公会扇出、公会龙房间、官职 ──
  guildViews,
  // ── Batch 3B / recharge_gift：基金档位、战令面板体、春节/新年版面 ──
  boughtFund,
  springBag0Snapshot,
  springPushBag0Spend,
  // ── Batch 3B / activity：活动兑换购买、HG 红点、签到信息推送 ──
  // ── Batch 4A / task：刷怪表、剧情家园图、任务奖励/接取 ──
  SPAWNS,
  PLOT_HOME_MAP,
  // ── Batch 4A / fuben_room：房间生命周期、副本视图扇出、魔塔/年兽/战利品台账 ──
  // ── Batch 4B / combat_scene：战斗结算常量、场景同屏扇出、托管/挂机、PK 回放 ──
  broadcastArenaRank,
  sceneOthers,
  // 21G：术士召唤技能落地（实体/帧见本文件 summonOnCast）
  onSummonCast: summonOnCast,
};
// 模块注册表（顺序即启动注册顺序，与迁移前逐模块调用等价）。
const MODULE_REGISTRY: Array<[string, (deps: ServerDeps) => void]> = [
  ['gm', registerGm],
  ['social', registerSocial],
  ['misc', registerMisc],
  ['shop', registerShop],
  ['blacksmith', registerBlacksmith],
  ['skill_talent', registerSkillTalent],
  ['bag_equip', registerBagEquip],
  ['guild', registerGuildHandlers],
  ['recharge_gift', registerRechargeGift],
  ['activity', registerActivity],
  ['task', registerTask],
  ['fuben_room', registerFubenRoom],
  ['combat_scene', registerCombatScene],
  ['auth', registerAuth],
];
// 模块开关：DISABLED_MODULES=gm,shop（逗号分隔模块名）时跳过对应模块的注册。
// 默认留空 ⇒ 14 个模块全注册，行为与迁移前 100% 一致；用于线上快速摘除单个模块做二分定位。
const DISABLED_MODULES = new Set(
  String(process.env.DISABLED_MODULES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
);
for (const [name, register] of MODULE_REGISTRY) {
  if (DISABLED_MODULES.has(name)) {
    console.log(`${ts()} module disabled by DISABLED_MODULES: ${name}`);
    continue;
  }
  register(serverDeps);
}
// 路由收口：index.ts 旧 handlers 表已移除，全部 C2S 由 modules/*.ts 注册进 router。
console.log(`${ts()} modules registered: ${MODULE_REGISTRY.length - DISABLED_MODULES.size} modules, ${routerIds().length} handlers`);


// ── 第 19Z 轮：运行时帧序门禁（ANSWER_UUID_GATE）──────────────────────────────
//
// 静态门禁（tools/check-answer-uuid.mjs）只能看「同一个 handler 字面量作用域内」的调用顺序，
// 看不见闭包：例如 blacksmith 的 53 handler 里 `replyLv` 定义在 pushAttrs 之前、却在之后被调用，
// 静态扫描会误判为「应答在先」。所以这里再加一层**运行期**断言，直接看真实发出的帧序。
//
// 规则（与静态门禁同口径，官服实证见 /workspace/.tmp/19z/amap.mjs）：
//   同一次 C2S 处理期间，一旦某个非应答 msgId 带上了本次请求的 uuid，
//   则后续同 uuid 的帧里**必须**存在应答帧（handler 自身号，或 SUBSTITUTE 里的官服实证替代号）；
//   若应答帧缺席、而应答帧之前已发出带 uuid 的非应答帧 ⇒ 该帧会抢走客户端回调，记 VIOLATION。
//
// 开关：ANSWER_UUID_GATE=1 打开（隔离服跑 189 验收/回放时开），默认关闭以免影响线上性能与日志量。
const ANSWER_UUID_GATE = process.env.ANSWER_UUID_GATE === '1';
const ANSWER_SUBSTITUTE: Record<number, number[]> = {
  162: [20], 209: [201, 315], 210: [201], 211: [201], 214: [201, 315],
  237: [233], 239: [20], 248: [20], 265: [255], 351: [352],
  685: [20], 691: [15], 692: [15], 698: [15], 1502: [201], 1792: [201], 2081: [2079],
};
/** 每次 C2S 处理期间的帧序台账：reqMsgId -> 已发出的带该 uuid 的 msgId 序列 */
const answerGateLedger = new WeakMap<Ctx, { reqId: number; uuid: number; frames: number[] }>();

function answerGateBegin(ctx: Ctx, reqId: number, uuid: number): void {
  if (!ANSWER_UUID_GATE || uuid <= 0) return;
  answerGateLedger.set(ctx, { reqId, uuid, frames: [] });
}

/** 记录一帧；返回 true 表示这一帧违规（已被日志标记）。 */
function answerGateNote(ctx: Ctx, msgId: number, uuid: number): boolean {
  if (!ANSWER_UUID_GATE || uuid <= 0) return false;
  const led = answerGateLedger.get(ctx);
  if (!led || led.uuid !== uuid) return false;
  const isAnswer = msgId === led.reqId || (ANSWER_SUBSTITUTE[led.reqId] ?? []).includes(msgId);
  // 错误帧（20）是终止态：客户端拿 code<0 就结束回调，不算抢。
  if (!isAnswer && msgId !== 20) {
    const alreadyAnswered = led.frames.some((m) => m === led.reqId || (ANSWER_SUBSTITUTE[led.reqId] ?? []).includes(m));
    if (!alreadyAnswered) {
      ctx.log(`!! ANSWER_UUID_GATE VIOLATION req=C2S_${led.reqId} uuid=${uuid} 非应答帧 S2C_${msgId} 先于应答帧发出（会抢走客户端回调）`);
      return true;
    }
  }
  led.frames.push(msgId);
  return false;
}
wss.on('connection', (ws, req) => {
  const ctx: Ctx = {
    ws, connId: nextConnId++, accountId: '', world, player: null, bagsAnswered: new Set(),
    peer: String(req.socket.remoteAddress ?? ''),
    // r320：monsters/drops 不再每连接一份 —— 由 scene 提供（见 joinScene）。这里占位为空表，
    // 真正生效前 joinScene 一定会先调一次（enterMapAt / enterRole 都走它）。
    monsters: new Map(),
    drops: new Map<string, SceneDrop>(),
    px: 50, py: 29, hp: 100, mp: 100, maxHp: 100, maxMp: 100,
    playerTimer: null,
    companionTimer: null,
    announced: new Set<string>(),
    log: (...a) => console.log(ts(), `[#${nextConnId - 1}]`, ...a),
    send(msgId, body, code = 0, uuid = 0) {
      let payload: Buffer;
      try {
        payload = encodeResp(msgId, body);
      } catch (e) {
        // 编码失败不能让进程挂掉：打日志、跳过这一帧
        this.log(`!! encode S2C_${msgId} failed:`, (e as Error).message);
        return;
      }
      if (code === 0 && payload.length === 0) code = noteEmpty0(msgId, 'send', this.log);
      answerGateNote(this, msgId, uuid);
      record('s2c', msgId, uuid, code, payload, body);
      this.log(`-> S2C_${msgId} ${respName(msgId)} code=${code} uuid=${uuid} bytes=${payload.length}`);
      ws.send(buildS2C(msgId, uuid, code, payload));
    },
    push(msgId, body, code = 0, uuid = 0) {
      let payload: Buffer;
      try {
        payload = encodePush(msgId, body);
      } catch (e) {
        this.log(`!! encode push S2C_${msgId} failed:`, (e as Error).message);
        return;
      }
      if (code === 0 && payload.length === 0) code = noteEmpty0(msgId, 'push', this.log);
      answerGateNote(this, msgId, uuid);
      record('s2c', msgId, uuid, code, payload, body);
      this.log(`-> push S2C_${msgId} ${respName(msgId) ?? reqName(msgId) ?? '??'} code=${code} uuid=${uuid} bytes=${payload.length}`);
      ws.send(buildS2C(msgId, uuid, code, payload));
    },
    ack(msgId: number, uuid = 0) {
      answerGateNote(this, msgId, uuid);
      this.log(`-> ack S2C_${msgId} (empty) uuid=${uuid}`);
      ws.send(buildS2C(msgId, uuid, 0, Buffer.alloc(0)));
    },
  };
  ctx.log('CONNECT', req.url, req.socket.remoteAddress);

  liveCtxs.add(ctx);
  ws.on('close', () => {
    const wasPlayer = !!ctx.player;
    const gone = ctx.player;
    liveCtxs.delete(ctx);
    // r314 Stage 1/3：断线必须清掉排定的 49/登录批定时器，避免向已关闭的 ws 写帧（泄漏/串帧）。
    clearLoginTimers(ctx);
    // 第 284 轮：断线即落档。此前 close 只清 AI 定时器 + 踢出 liveCtxs，玩家在内存里的
    // 最新坐标/背包/任务进度全丢；实测「走到 68,47 后强杀进程」重登回到 68,43（save 只发生在
    // 特定业务回执里）⇒ 违反「退出重登后状态变更 100% 保留」的切片 DoD。
    // 只在真玩家连接断开时写一次，量级 = 一次 world.json 序列化（约 500KB）。
    if (gone) {
      try {
        world.save();
        ctx.log(`SAVE on close player=${gone.id} map=${gone.mapId} at ${gone.mapX},${gone.mapY}`);
      } catch (e) {
        ctx.log('SAVE on close failed', (e as Error).message);
      }
    }
    mpLeave(ctx);
    // r321 Stage 1：断线按房态分流 —— 未进本的大厅/准备窗踢出离线者并移交房主/复检准备；
    // 已进本时若尚有在线队友则保留占位供重连，全员均离线则回收房间。
    if (gone && ctx.roomId) {
      const rid = String(ctx.roomId).trim();
      const room = getRoom(rid);
      if (room) {
        const res = disconnectFromRoom(room, gone.id, onlineIds());
        if (!res.launched) ctx.roomId = '';
        if (res.empty) {
          removeRoom(rid);
          ctx.log(`ROOM CLOSE CLEANUP ${rid} gone=${gone.id} launched=${res.launched ? 1 : 0}`);
        } else {
          broadcastRoom(room);
          if (!res.launched && room.startedAt > 0) maybeLaunchRoom(room);
          ctx.log(`ROOM CLOSE HANDOFF ${rid} gone=${gone.id} leader=${room.leaderId} members=${room.members.length}`);
        }
      }
    }
    // 第 82 轮：退出副本后让留下的伙伴刷新在场名单（ctx 已出 liveCtxs，不会算进 peers）
    broadcastCopyView(ctx);
    if (wasPlayer) broadcastArenaRank();
    // 第 223 轮：同一账号还有别的连接时不发下线，避免把仍在线的人标灰
    if (gone && !onlineIds().has(gone.id)) socialBroadcastOnline(gone, false);
  });

  ws.on('message', (raw) => {
    const buf = Buffer.from(raw as Buffer);
    let f;
    try {
      f = parseC2S(buf);
    } catch (e) {
      return ctx.log('bad frame', (e as Error).message);
    }
    let data: Record<string, unknown> | null = null;
    try {
      data = decodeReq(f.msgId, f.payload);
    } catch (e) {
      ctx.log(`decode failed msg=${f.msgId}`, (e as Error).message);
    }
    // Batch 16B：C2S_1/C2S_35 的 LoginAuthReq 第 2 字段是登录票据。日志与 traffic.jsonl 只留脱敏副本
    //（data 打码 + payload 同长度替换），处理器拿到的 data 原样不动。
    const ticketRaw = (f.msgId === 1 || f.msgId === 35) && data
      ? String((data as Record<string, unknown>)['token'] ?? '')
      : '';
    const logData = ticketRaw && data ? { ...data, ['token']: '<redacted>' } : data;
    record('c2s', f.msgId, f.uuid, null, ticketRaw ? redactTicket(f.payload, ticketRaw) : f.payload, logData);
    // heartbeats are noisy: log them compactly
    if (f.msgId !== 5) {
      ctx.log(`<- C2S_${f.msgId} ${reqName(f.msgId) ?? '??'} uuid=${f.uuid} bytes=${f.payload.length}`,
        logData ? JSON.stringify(logData) : '');
    }

    ctx.lastMsgId = f.msgId;
    // 第 19Z 轮：本次请求的帧序台账（ANSWER_UUID_GATE=1 时生效）
    answerGateBegin(ctx, f.msgId, f.uuid);
    // 第 189 轮 Batch-B1：C2S_89 两表都没有 req 类型，decodeReq 恒 null；从原始帧的 protobuf wire
    // 里捞 string 字段（field 1, wire type 2），让分解预览能拿到真实 uuid 列表。
    // 第 189 轮 Batch-B3c：997（符文福利领取）与 89 同样两表都没有 req 类型，wire 布局同为 field1 string。
    if (f.msgId === 89 || f.msgId === 997) {
      lastRawIds = [];
      for (let o = 0; o + 1 < f.payload.length;) {
        const tag = f.payload.readUInt8(o++);
        if (tag !== 0x0a) { o += 1; continue; }
        let n = 0; let sh = 0; let b = 0;
        do { b = f.payload.readUInt8(o++); n |= (b & 0x7f) << sh; sh += 7; } while (b & 0x80 && o < f.payload.length);
        if (n > 0 && o + n <= f.payload.length) { lastRawIds.push(f.payload.toString('utf8', o, o + n)); o += n; }
      }
    }
    // 路由收口：全部 handler 已迁到 modules/*.ts，统一由 router 分发（index.ts 旧 handlers 表已移除）。
    const h = resolveHandler(f.msgId);
    if (!h) {
      ctx.log(`no handler for C2S_${f.msgId} ${reqName(f.msgId) ?? '??'}`);
      // 通用兜底（P2 铺开用）：只要该请求在 msgmap 里有配对响应，就用反射生成一份
      // 「全零/空数组」的合法包回过去，uuid 原样回显。比静默不回好得多——大量
      // sendMsgCallBack 的请求在等回调，没回调会让对应 UI 一直转圈/不刷新。
      if (!GENERIC_RESP || GENERIC_SKIP.has(f.msgId)) return;
      const rt = respName(f.msgId);
      if (!rt) return;
      const blank = blankResp(f.msgId);
      if (!blank) return;
      // 全零包编码后可能是 0 字节（例如只有 repeated 字段的消息）——客户端会把空载荷
      // 当成 null，handler 里 `t.list` 之类直接抛异常（S2C_326 QinJiaoInfo 就是这么炸的）。
      try {
        if (encodeResp(f.msgId, blank).length === 0) {
          if (!genericLogged.has(f.msgId)) {
            genericLogged.add(f.msgId);
            ctx.log(`generic skip(empty) C2S_${f.msgId} -> S2C_${f.msgId} ${rt}`);
          }
          return;
        }
      } catch {
        return;
      }
      if (!genericLogged.has(f.msgId)) {
        genericLogged.add(f.msgId);
        ctx.log(`generic resp C2S_${f.msgId} -> S2C_${f.msgId} ${rt}`);
      }
      ctx.send(f.msgId, blank, 0, f.uuid);
      return;
    }
    try {
      h(data, ctx, f.uuid);
    } catch (e) {
      ctx.log(`handler C2S_${f.msgId} threw`, (e as Error).stack);
    }
  });

  ws.on('close', () => {
    if (ctx.playerTimer) { clearInterval(ctx.playerTimer); ctx.playerTimer = null; }
    if (ctx.companionTimer) { clearInterval(ctx.companionTimer); ctx.companionTimer = null; }
    // r320：离开场景（引用计数 -1；场景无人时停 AI 并销毁，拍板 1）
    leaveScene(ctx);
    ctx.log('CLOSE');
  });
  ws.on('error', (e) => ctx.log('ERR', e.message));
});




/** 某个玩家 id 当前在线的所有连接（同一账号可能多开，全部要通知） */
/** r321 Stage 1：同场景在线连接，改走四层 sceneKeyFor（修复 fmj* 跨房串人与 T_f* 不互通）。 */
function scenePeersOf(ctx: Ctx): Ctx[] {
  const key = sceneKeyFor(ctx);
  return [...liveCtxs].filter((c) => !!c.player && sceneKeyFor(c) === key);
}






/** 跨服展示用 ViewPlayer：serverId 统一成 sN（playerview.playerMsgOf 给的是裸 '1'，
 * 而客户端多处写 serverId.match(/s?(\d+)/) 的形态判断，幻境战场与公会战统一走 sN）。 */
function hjViewPlayer(p: PlayerRecord) {
  const v = viewPlayerOf(p);
  const raw = String(v.playerMsg?.serverId ?? '1').replace(/^s/, '');
  return { ...v, playerMsg: { ...v.playerMsg, serverId: 's' + raw } };
}



function ctxsOfPlayer(playerId: string): Ctx[] {
  const pid = String(playerId ?? '');
  if (!pid) return [];
  return [...liveCtxs].filter((c) => String(c.player?.id ?? '') === pid);
}





/** 第 282 轮：剧本战斗时间轴推进（PLOT_SCRIPT）。到点把 BOSS 血量压到剧本档位（只降不升），
 *  逐档调用 plotPushOnHp 触发 S2C_1395 血线对白；最后一档 hpRate=0 直接判死 → onMonsterDead → S2C_1392 结局框。
 *  玩家真实攻击仍在同一 tick 里扣血（见 14133 行），所以血条下降是真实数值，不是假动画。 */
function plotScriptStep(ctx: Ctx, now: number): void {
  const sc = ctx.plotScript;
  if (!sc) return;
  const p = ctx.player;
  if (!p || String(p.mapId ?? '') !== PLOT_MAP) { delete ctx.plotScript; return; }
  const m = ctx.monsters.get(sc.bossId) ?? [...ctx.monsters.values()].find((mm) => String(mm.tId) === plotBossOf(PLOT_MAP));
  if (!m || m.dead) return;
  if (!sc.bossId) sc.bossId = m.id;
  const elapsed = (now - sc.startedAt) / 1000;
  while (sc.step < PLOT_SCRIPT.length && elapsed >= PLOT_SCRIPT[sc.step].atSec) {
    const st = PLOT_SCRIPT[sc.step];
    sc.step += 1;
    if (st.hpRate <= 0) {
      m.hp = 0;
      m.dead = true;
      ctx.send(11, { id: m.id, attrs: [{ key: ATT.currHp, value: '0' }, { key: ATT.dead, value: '1' }] }, 0, 0);
      ctx.log('PLOT SCRIPT boss defeat tId=' + m.tId + ' -> 1392');
      onMonsterDead(ctx, m.id);
      return;
    }
    const target = Math.max(1, Math.round(m.maxHp * st.hpRate));
    if (m.hp <= target) {
      ctx.log('PLOT SCRIPT step=' + sc.step + ' skip (hp=' + m.hp + ' <= target=' + target + ')');
      continue;
    }
    m.hp = target;
    ctx.send(11, { id: m.id, attrs: [{ key: ATT.currHp, value: String(m.hp) }, { key: ATT.maxHp, value: String(m.maxHp) }] }, 0, 0);
    ctx.log('PLOT SCRIPT step=' + sc.step + ' hp=' + m.hp + '/' + m.maxHp + ' rate=' + st.hpRate);
    plotPushOnHp(ctx, p, m.hp / m.maxHp);
  }
}
/** 没有响应类型的 id（704/705/706/707/709/712/716/1013）：只回 code，不带载荷。
 * 客户端这些回调只看 code，ack 帧（空载荷）就够；失败时推同 id 带 code=-1。 */
function ackCode(ctx: Ctx, msgId: number, code: number, uuid = 0): void {
  if (code === 0) return ctx.ack(msgId, uuid);
  ctx.push(msgId, null, code, uuid);
}
