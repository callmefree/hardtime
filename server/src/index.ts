// Hardtime local server — P1 (single player, local save).
// Speaks the client's WebSocket + protobuf protocol (see docs/p1-login-flow.md).
import { WebSocketServer, WebSocket } from 'ws';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { blankResp, decodeReq, encodePush, encodeResp, reqName, respName, respOnly, isHot } from './proto.ts';
import { upgradeRow } from './upgrade.ts';
import { allShop, getShop, purseOf, isVirtualItem, allSwShop, getSwShop, allSmShop, getSmShop } from './shop.ts';
import { getMap, getTransfer, isDungeonMap } from './maps.ts';
import { parseC2S, buildS2C } from './frame.ts';
import { applyExp, attrsOf, expGain, fullParamAttrsOf, maxExpOf, statsOf } from './progress.ts';
import { viewPlayerOf, zhanliOf, skillListOf, equipListOf, equipUseBags } from './playerview.ts';
import { World, type PlayerRecord, type TaskState, type MailRecord } from './store.ts';
import { getEquip, isEquipId } from './equips.ts';
import { decAggregate, decCommit, decGuardReason } from './decompose.ts';
import {
  talentAdd, talentDefaultIndex, talentListOf, talentOpenAscriptions, talentPointsTotal, talentReset,
  talentRow, talentUnlockLevel,
} from './talent.ts';
import { skillUpPlan } from './skillup.ts';
import { fgChongZhuCost, fgDefaultForge, fgInheritCost, fgItemLv, fgLeapCost, fgLeapMax, fgPlan, fgReforgeRoll, fgResetCost, fgRoll, fgScoreOf, fgSwapForge, fgZeroScore } from './forge.ts';
import {
  BANK_BAG, bankIconIds, bankPages, bankStateOf, bankTabList, clearBankPage,
  depositToBank, moveFrame, setBankState, withdrawFromBank,
} from './bank.ts';
import { getMonster, pickMonstersBy, rollAttack } from './monsters.ts';
import { getTask, goalOf, stateProgressOf, TASK_ACCEPTED, TASK_COMPLETE, TASK_PASSED, type TaskEnv } from './tasks.ts';
import { blankCardsj } from './cang.ts';
import {
  bindSocial, blacklistIds, buildBuilder, cleanupSocial, friendApplyIds, friendIds, friendPayloadOf, onlineIds,
  pushFriendApply, takeFriendApply,
} from './social.ts';
import { loadBossPoints, loadTbcBossPoints } from './boss.ts';
import {
  fcClaimFirstClear, fcQingJiaoClaim, fcQingJiaoClaimAll, fcQingJiaoList, fcYiJianQingJiaoPayload,
} from './fubenclaim.ts';
import { lkChatTarget, lkRank, lkSearchFriends } from './lookup.ts';
import type { LookupPlayer } from './lookup.ts';
import {
  teApplySet, teBagItems, teBZuanExchange, teClueEcho, teClueKnown, teConstantNum, teCostRows,
  teDianJinFree, teDianJinReq, teGuaJiInfoResp, teShouChongReq,
} from './tuoguanex.ts';
// r315：S2C_404 托管三态状态机（纯逻辑层；本文件只做接线 / 持久化 / 推送时序）
import {
  gjBlankSetMapId, gjCapDefaultMs, gjInfoFields, gjLeftMs, gjNoteKill, gjRunOf, gjSettle, gjSettleExpired, gjStart, gjState, gjStatsBody,
} from './tuoguanstate.ts';
import {
  allRooms, applicantsOf, applyToRoom, createRoom, dealApplies, disconnectFromRoom, getRoom, groupPlayers, isAllReady, isMember,
  kickFromRoom, leaveRoom, memberOf, partnerCatalog, partnerPlayers, removeRoom, removeRobotFromRoom,
  addRobotToRoom, roomPayload, setFollow, setReadyOf, setRoomDetailResolver, type RoomPlayerDetail, type RoomState,
} from './rooms.ts';
import {
  ff203Kind, ffAllocApply, ffKuafuExpPayload, ffAllocStateOf, ffFollowTarget, ffMapVerNum, ffMinRoom, ffParse342,
  ff348Plan, ffParse347, ffParse348, ffReadyTeamPayload, ffStartRoomCheck, ffSweepReward, ffZhanlingRedList,
  teamFubenStatusRowsFor, type FfAllocState,
} from './fubenflow.ts';
import {
  mjMaxCeng, mzAdd, mzEnd, mzRemove, mzStart, mzTeamPayload, partnersPayload, setProgramIndex,
  skillYuShePayload,
} from './fubenroom.ts';
// 第 171 轮：伙伴技能/魔核方案上场（199 / 1300）
import { psPayload, psSet } from './partnerslot.ts';
import {
  tfbMatchCancel, tfbMatchStart, tfbProgramOf, tfbReadyMs, tfbSetProgram, tfbStatusPayload,
} from './teamfb.ts';
import {
  boxListBody, copyViewBody, curSeason, daMiJingBody, fubenRowOf, isBigMiJingMap,
  miJingFubenIds, nianShouBody, seasonBody, teamFubenBody,
  type CopyViewBody, type CopyViewOpts, type ScenePeer,
} from './copyscene.ts';
import {
  SCENE_DROP_TTL_MS, attackersOf, sceneAddTimer, sceneCount, sceneDestroy, sceneEnsure, sceneExpireDrops,
  sceneGet, sceneKeys, sceneMonster, sceneReset,
  type MonsterState, type SceneDrop, type SceneInstance, type SceneTier,
} from './scene.ts';
import { rollDrops } from './drops.ts';
import { addGuildLog, donateDayOf, donateRowOf, guildDonate, guildInfoPayload, guildUpLv, memberBuilder, newGuild } from './guild.ts';
import { guildLogPayload, guildLongInfoPayload, guildLongReadyPayload, guildWarDetailPayload } from './guildinfo.ts';
import { cardsPayload, getCard, lvCostOf } from './cards.ts';
import { loadFundData } from './fund.ts';
import { springGifts, passRows } from './springgift.ts';
import { signDaily, signTotal, dailyState, totalState, maxSignDay, today, qdDailyRows, qdTotalRows } from './signin.ts';
import { getBox, rollBox } from './boxes.ts';
import { getItem, healOf, buffHealOf } from './items.ts';
import { costOf, MAX_STREN_LV, STREN_PARTS, strenBonus, strenBonusSplit, suitLvOf, nextSuitThreshold } from './strengthen.ts';
// 第 267 轮：装备参与攻防 + 面板 net_minAttack/net_maxAttack/net_defense
import { combatAttrsOf, combatStatsOf, fullCombatAttrsOf, mitigate, rollPlayerAttack } from './combatstat.ts';
import { getMount, loadMaJiuLv } from './mounts.ts';
import { hcCheck, hcCostIds, hcCurrencyField, hcMaxCount, hcSpend } from './hecheng.ts';
import { mountActivate, mountInfoPayload, mountSetRiding, mountUpgrade } from './mountride.ts';
import { loadAuctionSeeds, listingInfo, type Listing } from './auction.ts';
import { AOI_RADIUS, mpClamp, mpJoin, mpLeave, mpRoster, mpSetEmit, mpSetKeyResolver, mpTargets, mpTargetsOf } from './multiplayer.ts';
// 第 189 轮 Batch-A1：世界视图与角色状态推送载荷（14/16/19/21/24/28/31/32/33/34/37）
import { wvAroundTrap, wvIdMsg, wvInt2Msg, wvItemsResp, wvMapChangeRes, wvMoveReq, wvParamChangeResp, wvPlayerStyle, wvPositionResp } from './worldview.ts';
import { chatRecipients, CHAT } from './chat.ts';
import { chatHistKeyOf, chatHistPush, chatHistRows } from './chathist.ts';
import { ltAppend, ltDelete, ltListPayload, ltMarkRead, ltNowSec, ltPushPayload, ltResPayload, ltThreadOf } from './liaotian.ts';
import { roomPeers } from './roomsync.ts';
import { auctionPeers } from './auctionsync.ts';
import { arenaRankBody, arenaRankOfficialBody, arenaRankPeers } from './arenarank.ts';
import { rechainGuilds, sanitizeLegacyGuilds, registerGuild, findGuild, allGuilds, dropGuild, guildPeers, guildListBody, applyToGuild, cancelApply, approveIntoGuild, quitGuild } from './guildsync.ts';
import { gsCreateGate, gsGradePayload, gsGradePlan, gsInviteAnswer, gsOneKeyPick, gsOneKeyThresholdOf, gsNameCheck, gsSkillKnown, gsSkillUpPayload, gsSkillUpgradePlan } from './guildskill.ts';
import { setChallenge, takeChallenge, peekChallenge, pvpPreviewWin, resolveDuel, challengeLogFor, arenaStatusFor, shengyaFor, claimMilestone, claimShengya, buyChallenge, arenaRewardList, duelArchiveOf, pvpSignUp } from './arenapvp.ts';
import {
  gwAccPayload, gwActivityPayload, gwAssignLane, gwAutoAllocate, gwBattleFieldPayload, gwBattleLogPayload,
  gwBoxPayload, gwChallenge, gwCombatLogListOf, gwCrossRankPayload, gwDatePayload, gwEmptyState, gwFightResultPayload,
  gwGuildRankPayload, gwJoinPayload, gwLaneSlots, gwLeaderArrayPayload, gwMaybeStartBattle, gwOpenBox,
  gwPartnersPayload, gwPlayerArrayPayload, gwRankOfScore, gwRankPayload, gwRemoveFromTeam, gwResultPayload,
  gwRoster, gwServerPayload, gwSetTeamSlot, gwSign, gwStateOf, gwTeamsOf, gwTick, gwUnassignLane,
} from './guildwar.ts';
import {
  ga1119Apply, ga1123Apply, ga1123Resp, ga187Check, ga187NormalizeReq, ga187Resp,
} from './guildact.ts';
import {
  motaActivityPayload, motaBossPayload, motaBroadcastPayload, motaEmptyState, motaKillRankPayload,
  motaApply, motaApplyIds, motaMemberView, motaPlayerInfoPayload, motaPosPayload, motaSettlePayload,
  motaSign, motaStateOf, motaTargetPayload, motaTeamPayload, motaTick, motaNoticePayload,
  MOTA_NOTICE_JOIN_OK, MOTA_NOTICE_JOIN_REJECT, MOTA_NOTICE_JOIN_REMOVE, MOTA_NOTICE_REMIND, MOTA_NOTICE_SIGN_OPEN,
  MOTA_REST, MOTA_SIGN, MOTA_MATCH, motaRankOf, motaPromotePayload, type MotaPeer, type MotaState,
  isMoTaMap, motaPreHurtAdd, motaPreHurtPayload, motaPreHurtTouch, mtGateFubenMapId,
} from './mota.ts';
import { motaHarmGuildRankPayload, motaHarmPlayerRankPayload } from './guildmotarank.ts';
// 第 170 轮：木桩伤害统计 1080（MzHarmInfo，复用 fubenroom 的木桩队态）
import { mzStatPayload, vocationSkillIds } from './mzstat.ts';
import { pmAlipayClub825, pmCrossLogin41, pmHwPaySign822, pmRechargeOrder474, pmSpringBigPrize739, pmWxClub775, pmWxSignature821 } from './paymisc.ts';
import { RC_GIFT_VER, rcApply, rcClaimSlot, rcGiftBuy, rcGiftListPayload, rcGiftRow, rcSignClaim, rcSignPayload, rcSlotsOf, rcStateOf, rcTotalClaim, rcTotalPayload, rcUsedIds } from './recharge.ts';
// 第 145 轮：帮派 Boss 伤害榜/战报/详情（276 / 281，275 复用同一合成器）+ 活动小游戏与广告回执
import { gbAccBody, gbLogBody, gbMapIdOf, gbRankBody } from './guildbossharm.ts';
import { gbAddDamage, gbAward, gbBox, gbDamage, gbEnterGate, gbFund, gbJx, gbListBody, gbMapState, gbReset, gbRowOfMap, gbRungsUnlocked, gbSummon } from './guildboss.ts';
import { actFubenSpawns, isActFuBen } from './actfuben.ts';
// 第 260 轮：主线剧情战斗（jq1001 诺克蒂丝）——血线对白纯函数 + 剧本刷怪点
import { PLOT_MAP, PLOT_SCRIPT, plotBossOf, plotCrossed, plotSpawns } from './plot.ts';
// 第 261 轮：TBC 阵亡面板（1501/1502 活动副本、1791/1792 世界 Boss），见 server/src/tbcrelive.ts
import { TB_RELIVE_IDS, tbReliveBody, tbReliveKindOf } from './tbcrelive.ts';
// 第 262 轮：弹珠小游戏 1852/1853 真账本（TanTanView 的抽奖 + 累计档），见 server/src/tantan.ts
import { tanBody, tanDrawApply, tanDrawPlan, tanLJClaim, tanReset, tanSetSum } from './tantan.ts';
// 第 264 轮：源晶累充礼包（1446/1447 十一活动 ElevenGift3Data、1864/1865 愚人节 AprilFoolsYuanJingData）。
import { yjClaim, yjReset, yjSnapshot, yjTaskRowOf } from './yuanjing.ts';
// 第 263 轮：TBC 传送门（S2C_1503）+ 542 采集完成召唤首领，见 server/src/tbcgate.ts
import { collectExists, gateForMap, gateSpawn, isGateCollect } from './tbcgate.ts';
import { adFinished, adPlayStatus, fishFinish, fishStart, guiNaFinish, guiNaStart } from './actplay.ts';
import { adClaim, adRemaining, adRowsForLevel } from './adlw.ts';
import { guildMoTaLogPayload } from './guildmotamore.ts';
import {
  glAddPartner, glBuffInfoPayload, glBuffPayload, glBuffUp, glCfg, glEmptyRoom, glEnsureRoom, glKick,
  glKickPartner, glJoin, glQuit, glRankPayload, glReady, glRoomId, glRoomListPayload, glRoomOf, glRoomPayload,
  glSetPartnerProgram, glStart, glTeamPlayers, type GlScene,
  glDmgAdd, glDmgOf, glDmgReset, glSceneOfMap,
} from './guildlong.ts';
import {
  ultBossInfoPayload, ultBuffPayload, ultBuffRecordPayload, ultBuffUp, ultClaim, ultLeftMs,
  ultRankPayload, ultReady, ultRoomListPayload, ultSkillProgram,
} from './guildult.ts';
import {
  zlClaim, zlHunStarUp, zlHunUp, zlInfoPayload, zlLoginCardsj, zlPayload, zlRewards,
  zlShengHua, zlSjListPayload, zlSkillInfoPayload, zlSkillSlotsPayload, zlSkillUp, zlSkillWear,
  zlWuHunUp,
} from './zhanlu.ts';
import {
  xtApplyUp, xtAttrsPayload, xtCanReset, xtInitPayload, xtLitCount, xtMaxLv, xtPlanUp,
  xtResetCost, xtResetPayload, xtUpPayload,
} from './xingtu.ts';
import {
  scClaim, scGrant, scLoginRows, scMenuVersion, scRewards, scStarLvOf, scStatsPayload,
  scTalentPayload, scTaskPayload, scUpgradeStar,
} from './sandclock.ts';
import {
  dmjAchClaim, dmjAchPayload, dmjAddClear, dmjBossInfoPayload, dmjBossRows, dmjKillPayload,
  dmjLootPayload, dmjParseRewards, dmjPassPayload, dmjRankPayload, dmjReadyMs, dmjWeekPayload,
} from './damijing.ts';
// 第 159 轮：幻境副本 HuanJingFubenView 950 / 951 面板
import { hjFloorOf, hjMonsterPayload, hjRows } from './huanjing.ts';
import { hjBoxClaim, hjChallengeRow, hjRankPayload, tfClaim, tfShouTongRows } from './hjx.ts';
// 第 167 轮：托管加时间 TuoGuan 410/412 + 一键助手 yiJianZhuShou 1771/1772/413
import { tgClaim, tgKillNote, tgPayload, tgRowOf, tgRows, tgTaskBody } from './tuoguan.ts';
import { zsClaim, zsPayload, zsPreviewPayload } from './zhushou.ts';
// 第 168 轮：副本奖励 FubenReward 半族（331 团本额外奖励面板 / 332 领取 / 318 结算面板）
import { fwClaimKey, fwClaimed, fwDay, fwIsTeamMap, fwMarkClaimed, fwOtherRewardPayload, fwRewardItems, fwSettlePayload } from './fubenewai.ts';
// 第 189 轮 Batch-A5：副本战利品分配 / 帮派 Boss 结算 / 团本大厅的纯 S2C 推送构造器（见 server/src/fubenpush.ts）
import {
  fpAllocView, fpAllocationLog, fpAllocationRst, fpAllocationItem, fpAllocationRewards,
  fpHeroDWLoot, fpGuildBossEnd, fpCopyMapSettle, fpRoom, fpTeamFubenStatus,
  fpIsGuildBossMap,
} from './fubenpush.ts';
// 第 189 轮 Batch-A7：篝火增量 / 魔塔踢人 / 战场公告 / 幻境结算 / 活动关闭 / 副本计时 / 回归任务（见 server/src/actpush7.ts）
import {
  a7GouLootPayload, a7GouExpPayload, a7MotaKickPayload, a7BfNoticePayload, a7BfMatchEndPayload,
  a7HjSettleRowPayload, a7ActivityClosedPayload, a7ActivityClosedGate, a7FubenEndTimePayload,
  a7ActivityWindow, a7GuildLongPopPayload,
} from './actpush7.ts';
// 第 192 轮：副本次数（FubenConfig.freeTimes + GM 授予；登录 fbFreeEnterCount / S2C_315 / C2S_209 消费）
import { fbFreeConsume, fbFreeGate, fbFreeGrant, fbFreeRows } from './fbfree.ts';
import { rpBody } from './redpoint.ts';
// 第 193 轮：声望（MonsterData.shengWang 击杀掉落 + ShengWangData 等级阈值；登录 shengWangLv / S2C_225）
import { swAdd, swApplyKill, swAttrs, swPointsOf, swReset, swRows } from './shengwang.ts';
// 第 194 轮 M1-a：31 陷阱台账 / 120 技能 CD 台账 / 429 猎人补给横幅
import { tpAdd, tpList } from './trappush.ts';
import { scOnCast, scRemaining, scReset, scSet } from './skillcd.ts';
import { htBanner } from './hunter.ts';
// 第 169 轮：战团 ZhanTuan 族（1561 角色列表 / 1562 卡片加成 / 1563 领卡 / 1564 机器人任务 / 1565 领任务）
import { ztClaimCard, ztClaimTask, ztJiachengPayload, ztRewardPayload, ztRoleListPayload, ztSummary } from './zhantuan.ts';
import {
  hhApply,
  hhClaimBox,
  hhInfoPayload,
  hhRenamePlan,
  hhSavePlan,
  hhUnlock,
} from './huanhua.ts';
// 第 143 轮：全身幻化 WholeHuanHua 族（697 / 698 / 700 + 699 实化）
import { qsPayload, qsRowById, qsUnlock, qsUse, qsCancel, qsUseCost } from './qshuanhua.ts';
import { actFundPayload, actIntPayload, actPayload } from './activities.ts';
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
} from './returnactivity.ts';
import { zqClaim, zqPassBuy, zqPassClaim, zqPassPayload, zqReset, zqSignPayload, zqtClaim, zqtGiftBuy, zqtGiftList, zqtHydTick, zqtOnKill, zqtPanel, zqtReset } from './zhanqian.ts';
// 第208轮：半周年任务 1887/1888/1889（HalfYearTaskData 54 行真配置 + 事件台账）
import { hytAdd, hytClaim, hytHydTick, hytOnAdvert, hytOnCopy, hytOnCost, hytOnGet, hytOnKill, hytOnSign, hytPanel, hytReadyRows, hytReset, hytRow } from './hytask.ts';
// 第209轮：回归活动 HuiGui 任务 1351 + 签到 1332/1333 + 领取 1335（HuiGuiActRWData 162 行真配置）
import { hgAdd, hgClaim, hgHydTick, hgLoginPanel, hgOnCopy, hgPanel, hgRowBody, hgRowOf, hgSign, hgSignPanel, parseAwards } from './hgact.ts';
// 第210轮：宝石系统 1961–1977（BaoShi* 14 张表；HOT-only，旧表全部空 ack）
import { bsActivate, bsDuoForceUnlock, bsDuoPanel, bsDuoRemold, bsDuoRemoldSave, bsDuoUnlock, bsDuoUpgrade, bsGemRefine, bsGrant, bsInlay, bsPanel, bsPartActivate, bsPartRoll, bsPartSave, bsRemove, bsSlotOfGem } from './baoshi.ts';
import { fsBody, fsDie, fsHit, fsReset } from './fubenstat.ts';
import { alipayActivitiesPayload, alipayPcRewardPayload, dxActivitiesPayload, wxActivitiesPayload } from './platformactivities.ts';
import { adReceiptPayload, alipayClaim, alipayPcClaim, dxDesktopClaim, wxClubClaim, wxInviteBind, zunxiangPayload as zunxiangListPayload } from './platad.ts';
import { dspAwardsOf, dspBindInvite, dspChooseVocation, dspDaoshiClaim, dspDaoshiPayload, dspDaoshiProgressPushes, dspDaoshiRowPayload, dspFuliClaim, dspFuliPayload, dspInviteCode, dspInviteCodeValid, dspInvitePayload, dspInvitedCountOf, dspResolveCode } from './fwdsp.ts';
import { prizeIdPayload, zhuanPanPayload, zhuanPanResetPayload } from './springprize.ts';
import { dreamPanelPayload, qqAwardPayload, qqWanKaPayload, sanduanPayload } from './mainmanager.ts';
import { corraActivatePayload, corraCarryPayload, corraListPayload, daTingRolePayload } from './qqhall.ts';
import { afBody, afDrawApply, afDrawPlan, afLeijiClaim, afReset, afStarApply, afStarPlan, afStateOf } from './aprilfools.ts';
import { xunBaoPayload as elevenXunBaoPayload } from './elevenxunbao.ts';
// 第 147 轮：国庆活动 Eleven 族 1432 / 1434 / 1435 / 1437 / 1439（HOT-only 动作帧 + payload）
import {
  elevenFundPayload,
  elevenGiftAckPayload,
  elevenPassRewardPayload,
  elevenSignedRewardPayload,
} from './elevenactivity.ts';
// 第 148 轮：元旦/新春活动族 672/673/675/676/666/1666/995（面板 + 领取 + 购买回执，见 server/src/newyearactivity.ts）
import {
  nyClaim,
  nyCoinId,
  nyFishBuy,
  nyFishCostIds,
  nyFishValid,
  nyFuwenPayload,
  nyPanelPayload,
} from './newyearactivity.ts';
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
} from './aprilremain.ts';
import { dgDomate, dgMaxLv, dgMingWangList, dgState, dgUpgrade } from './dashiguan.ts';
import { qdClaim, qdInfoPayload } from './qiriqiandao.ts';
// 第 154 轮：SMshopInfo 商店信息族 228/994/2031 + QDInfo 2131
import { payload228, payload994, payload2031, fuwenRedPayload } from './smshopinfo.ts';
import { zlShopApply } from './zhanlingshop.ts';
import { npcStatusPayload } from './fubennpc.ts';
// 第 155 轮：职业基金 CareerStation 931/932 + 累充 LeiChong 1091/1092/1093
import { cfEndNotice, cfInfoPayload, cfClaim, cfReset } from './careerfund.ts';
import { lcInfoPayload, lcClaimDay, lcClaimSum } from './leichong.ts';
// 第 156/183 轮：神器 ShenQi 族（纯 HOT）。第 183 轮补器灵穿戴/合成/继承/分解/锁定/天赋点。
import { sqInfoPayload, sqOperate, sqTalentReset, sqTalentUpgrade, sqCorePayload, sqPifuPayload,
  sqCoreEquip, sqCoreLock, sqCoreDecompose, sqHeCheng, sqJiCheng, sqTalentPointPayload,
  sqCoreNewPayload, sqSlotList } from './shenqi.ts';
// 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（纯 HOT）
import { shoutongPayload, haiWaiStatusOf, haiWaiEnsure, haiWaiClaim } from './haiwaiactive.ts';
import {
  lzAcceptRows, lzCoinPayload, lzFishShopPayload,
  lzInfoPayload, lzIntStrRows, lzShopRows,
} from './tbclunzhi.ts';
// 第 162 轮：轮制小游戏（1663/1664/1669/1670 无 resp 类型）+ 公会旗帜（284/285）
import {
  lmFishStatus, lmFishStart, lmFishFinish, lmGuiNaStatus, lmGuiNaStart,
  lmGuiNaFinish, lmFlagValidate,
} from './tbcminigame.ts';
import {
  zhBind, zhBindPayload, zhClaim, zhInfoPayload, zhReward,
} from './zhaohui.ts';
import { springPeakTaskClaim, springRankPayload } from './springpeak.ts';
import { sfAccepttask, sfCjbCostOf, sfCjbResp, sfCjbUnlock, sfDonateApply, sfDonateQuote, sfExchangeApply, sfExchangeCurrency, sfGiftClaim756, sfGrantKind, sfNewYearInfo, sfQuestList757, sfRechargeOf } from './springfest.ts';
import { hyAddHyd, hyAddTask, hyClaim, hyPanel } from './springdaily.ts';
// 第 290 轮（Slice 5）：每日任务（TaskData.type=3）台账，独立于 p.tasks，见 server/src/dailytask.ts。
import { dailyClaim, dailyOnEvent, dailyOnKill } from './dailytask.ts';
// 第 195 轮：追赶助力 2061–2064（TbJiaSuTaskData 35 行 + TbMeiRiGiftData 7 档，仅 HOT 有 resp）
import { zgClaim, zgClaimGift, zgOnKill, zgOnSignin, zgPanel, zgReset, zgVisible } from './zgzl.ts';
// 第 188 轮：战令（活跃度战令）426 面板 / 427 领取 / 430 买活跃度
import {
  zlAddPoints as zhanLingAddPoints, zlApplyBuy as zhanLingApplyBuy, zlBuyCheck as zhanLingBuyCheck,
  zlClaim as zhanLingClaim, zlPanel as zhanLingPanel,
} from './zhanling.ts';

/** 第 188 轮：426 回包体。period 是热更表新增字段（APK 表 ZhanLingPanel 只有 status/time/zlHyd/list），
 *  老表按 isHot 裁掉，避免 SEND_KEY_DROP_OLD 静默丢键。 */
function zhanLingBody(p: any) {
  const body = zhanLingPanel(p, Date.now()) as Record<string, unknown>;
  if (!isHot()) delete body.period;
  return body;
}
import { springHarmBody, springPeakGiftGrant, springPeakGiftPayload } from './springharm.ts';
// 第 175 轮：名人堂 Hof 621 / 622 / 624
import { hofClaim, hofInfoPayload, hofPayload, hofViewPayload } from './hof.ts';
// 第 182 轮：技能方案（SkillOrderData typeValue=2 / Custom）切换 196 + 改名 198 + 登录 skillTalentSet
import { spRename, spSelect, spTalentSet } from './skillpreset.ts';
// 第 176 轮：限时礼包 TimeGift 601 / 602 / 603 / 604
import { tgLoginPayloads, tgNormalPayload, tgSpecialPayload, tgVotClaim, tgVotInfo, tgVotRowFor } from './timegift.ts';
import { xbAction, xbInfoPayload, xbLoginPayloads } from './xbtrain.ts';
// 第 178 轮：装备升星 71 / 符文属性统计 990 / 集结远征开放态 1461（三个号都只在热更表里）
import { attrStatPayload } from './attrstat.ts';
import { jhzPayload } from './jiheyuanzheng.ts';
import { STAR_MAX, starCostOf, starNext } from './starup.ts';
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
} from './wyhd.ts';
import { missRewardsPayload, updateTreasurePayload } from './treasure.ts';
import { jinTieListPayload, myJinTieListPayload, jtInfoPayload, jtRowOf, jtSend } from './guildjintie.ts';
import { introPayload, loginPushes, markConfirm, panelPush } from './jobskin.ts';
// 第 189 轮 Batch-A6：活动/充值方向纯 S2C（1575/1580/1584/1586 已接；475/478/479/1612/1703/1761/1864/1889/1908 只留构造器不接假事件）
import {
  apRechargeGiftStatePush,
  apRechargeOkPush,
  apShouChongLogin,
  apShouChongSlotPush,
  apWyhdOpenPush,
  apWyhdAdvSnapshot,
  apWyhdAdvRowPush,
  apWyhdDailyRedPush,
} from './actpush.ts';
import { tbcGuiNaRankPayload } from './tbcrank.ts';
// 第 160 轮：轮制活动 XunHuan 非 TBC 族（651/652/662/665 + 653-661/667/668 推送）。
// 注意：lzInfoPayload / lzGuiNaPayload / lzFishCountPayload 在 tbclunzhi.ts（第 151 轮 TBC 换皮）里已有同名导出，这里必须用别名避免重复声明（node 语法检查查不出，只有真启动才报 SyntaxError）。
import {
  lzClaim, lzFishCountPayload as lzXhFishCount, lzFishShopList,
  lzGuiNaPayload as lzXhGuiNa, lzInfoPayload as lzhPanelPayload, lzLoginTaskPushes,
} from './lunzhi.ts';
import {
  gmBuildCtx, gmCancelSign, gmClaimHof, gmHofPayload, gmInfoPayload, gmMonthActive, gmMonthMapId,
  gmPlayerRankPayload, gmRankPayload, gmSchedulePayload, gmSeasons, gmSeasonListPayload, gmSign,
  gmSignupPlayersPayload, gmSkillsPayload, gmWeekMapId,
} from './guildmine.ts';
import { gmBattleLogPayload, gmEndPayload } from './guildminehex.ts';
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
} from './hexfield.ts';
import {
  hexBattleLogPayload,
  hexBuzhenSave,
  hexMoveStart,
  hexPartnersPayload,
  hexSpeedUp,
} from './hexmove.ts';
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
} from './hexpush.ts';
import {
  WG_TYPES, wgAllPayloads, wgPayload, wgStateOf, wgUnlockPlan, wgUnlockApply,
  wgWear, wgUpgradePlan, wgUpgradeApply, wgUnequip,
} from './waiguan.ts';
import { acRankPayload, acStatusPayload, acBattleStartPayload, acResultPayload, acOwnResult, acQuickChallenge, acLogPayload, acReplayPayload, acClaimReward, acParseRewards, acTakePending } from './arenacross.ts';
import { clCombatLogListOf } from './combatlog.ts';
import {
  ybApply, ybInfoPayload, ybListPayload, ybPartnersPayload, ybRankPayload,
  ybRecruitPayload, ybReRegAll, ybRewardPayload, ybStateOf,
} from './yongbing.ts';
import {
  shengHenInfo,
  shengHenLevelOf,
  shengHenListPayload,
  shengHenResetCost,
  shengHenResetRefund,
  shengHenResetUnlockLv,
  shengHenUpCost,
} from './shenghen.ts';
import {
  hzAdCap, hzCheckSubmit, hzCostOf, hzFinishLimit, hzFindSlot, hzInfoPayload, hzItemInfos,
  hzNeedOf, hzRegen, hzRewardOf, hzState, hzStr3Of,
} from './huozhan.ts';
import {
  fwActivate, fwBreak, fwDraw, fwEnable, fwInfoOf, fwInfoPayload, fwListPayload, fwRankUp, fwRow, fwStateOf, fwUpgrade,
} from './fuwen.ts';
import {
  KR_MAP, krBagPayload, krBuy, krBuyInfo, krChallenge, krClaim, krCombatLogOf, krDefenseOf, krFightPayload,
  krHarvestIds, krHarvestPayload, krInfoPayload, krKick, krLogPayload, krNeighbors,
  krPartnerPayload, krPreviewPayload, krReplayRankOf, krSetDefense, krSetTeam, krSpotOfPlayer, krSpots,
  krStamina, krTakeItems, krTeamOf,
} from './kaorou.ts';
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
} from './rank.ts';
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
} from './herojiyuan.ts';
import {
  fateActStatePayload, fateGiftBuy, fateGiftPayload, fateMibaoOpen, fateMibaoPayload, fateMibaoPick,
  fateMibaoReset, fateQipanDice, fateQipanMove, fateQipanPayload, fateQipanSurprise, fateShopBuy,
  fateShopPayload, fateSigninClaim, fateSigninPayload, fateTaskClaim, fateTaskPayload, fateTaskPush, fateTaskPushes,
} from './fate.ts';
import {
  tbCostItems, tbDonate, tbGiftClaim, tbGiftPayload, tbOpenPayload, tbPanelPayload, tbRankClaim,
  tbRankPayload, tbSignAwardClaim, tbSignClaim, tbSignPayload, tbTaskClaim, tbZhanlingClaim,
} from './tuanben.ts';
import {
  tbcExchangeBuy, tbcExchangePayload, tbcGiftBuy, tbcGiftPayload, tbcNianDonate, tbcNianEnter,
  tbcNianPayload, tbcPassBuy, tbcPassClaim, tbcPassPayload, tbcRankPayload, tbcSignClaim,
  tbcSignPayload,
} from './tbc.ts';
import {
  smbzCoinId, smbzExchangeBuy, smbzExchangePayload, smbzGiftClaim, smbzGiftPayload,
  smbzOpenPayload, smbzSignClaim, smbzSignPayload, smbzVerListPayload, smbzVerPayload,
} from './smbz.ts';
import {
  mtClaimFavor, mtCoinId, mtDraw, mtDrawAwardClaim, mtDrawCost, mtDrawPayload, mtEnterGame,
  mtExchangeBuy, mtExchangePayload, mtFavorRank, mtFindClue, mtFinishGame, mtGift3Claim, mtGift3Payload,
  mtGiftBuy, mtGiftPayload, mtGiveFavor, mtHgdPayload, mtOpenPayload, mtPassClaim, mtPassPayload,
  mtSearchPayload, mtSignClaim, mtSignPayload, mtSmallGamePayload, mtTaskClaim, mtTaskOne, mtTaskPayload,
  mtUnlockRole, mtVerPayload, mtVitalityBuy, mtVitalityCost,
} from './mt.ts';
import {
  labourEndMs, labourExchangeBuy, labourExchangePayload, labourFuId, labourGift3Claim, labourGift3Payload,
  labourGiftBuy, labourGiftPayload, labourHydBuy, labourPassClaim, labourPassPayload, labourSign,
  labourSignedPayload, labourXunBaoCost, labourXunBaoDraw, labourXunBaoPayload,
} from './labourday.ts';
import {
  xsBigPrizePayload, xsChooseBigPrize, xsClaimTask, xsEndMs, xsExchangeBuy, xsExchangePayload,
  xsFlip, xsFlipCost, xsGiftClaim, xsGiftPayload, xsOpenPayload, xsPrizePayload, xsResetRound,
  xsSign, xsSignedPayload, xsTaskPayload, xsTaskRedPayload,
} from './xinshou.ts';
import {
  hyCangPinTaskPayload, hyChooseBig, hyExchangeBuy, hyExchangePayload, hyFlip, hyFlipCost,
  hyGiftClaim, hyGiftPayload, hyOpenPayload, hyPassClaim, hyPassPayload, hyPrizeListPayload,
  hyQdPayload, hyResetRound, hySign, hyZhuanPayload,
} from './halfyear.ts';
import {
  hcBlankInfo, hcClaim, hcDraw, hcInfoPayload,
} from './halfyearcangpin.ts';
import {
  csApplyReset,
  csCanAfford,
  csInfo,
  csLvUpPlan,
  csOpenLv,
  csPay,
  csRefundMoney,
  csResetCost,
  csResetPreview,
  csResetUnlockLv,
  csStarUpPlan,
  csState,
} from './chenshan.ts';
import { xyCanAfford, xyInfo, xyLvPlan, xyRankPlan, xyState } from './xunlianying.ts';
import {
  mbActivate, mbAttrsPayload, mbClear, mbCuiShengItem, mbCuiShengPayload, mbFangAnPayload, mbRename, mbSchemePayload,
  mbSetSlot, mbSetUse, mbSlotOf, mbUpgrade,
} from './magicbox.ts';
import {
  sjGiftBuy, sjGiftPayload, sjInfoPayload, sjJoin, sjRankPayload, wb1781Notice,
  wbBuyApply, wbBuyCost, wbChallenge, wbInfoPayload, wbListPayload, wbLogPayload,
  wbOpenRow, wbRankPayload, wbRedPayload, wbTeamPayload, wbTicketId,
} from './worldboss.ts';
import {
  bfCancel, bfClaimTask, bfCloseMatch, bfHonorPayload, bfInfoPayload, bfJunXianPayload,
  bfJunXianRewardPayload, bfKillFlagPayload, bfLogPayload, bfMatchPayload, bfPartnersPayload,
  bfRankPayload, bfReady, bfSetTeam, bfSettleOne, bfSign, bfSignedIds, bfStatePayload,
  bfTaskPayload, bfTeamPayload,
} from './battlefront.ts';
import {
  mhClaimPre, mhCleanPayload, mhMotaPayload, mhPreOnePayload, mhPrePayload, mhWordBossPayload,
} from './mainuihand.ts';
import {
  bfBattleDataPayload, bfEnterScene, bfKillPayload, bfPosEntry, bfPosPayload,
  bfSceneActorOf, bfSceneKeyOf, bfSceneMove, bfSceneSa, bfStrongholdPayload,
} from './bfscene.ts';
import {
  hjEnter, hjHarvest, hjInfoPayload, hjIsSceneMap, hjMapName, hjPlayerMap, hjPosPayload, hjPowerPayload,
  hjOpenNow, hjSceneLeft, hjSetScene, hjTaskClaim, hjTaskOnePayload, hjTaskPayload, hjTasks, hjTeamDrop,
  hjTeamJoin, hjTeamOf, hjXianPayload,
  hjToggleGuildAtt,
} from './hjzc.ts';
import {
  PK_MAX_HJ, PK_MAX_WB, PK_SCENE_HJ, PK_SCENE_WB, PK_WB_KEY,
  pkHjKey, pkJoin, pkRemove, pkRosterPayload, pkTeamPayload, pkUseProgram, pkUsedPayload,
} from './partner.ts';
import { asProgram, asSignUp, asUsedPayload } from './arenasignup.ts';
// 第 189 轮 Batch-A4：纯 S2C 推送批（红点/器灵/大厅/圣痕/名人堂/春节版本号）
import { a4RedInt4, a4SpringVer } from './a4push.ts';
// 第 189 轮 Batch-C3：组队招募收藏 / HJZC 伙伴方案 / 篝火 / 冒险任务 / 打断采集 纯逻辑
import { bcParse, gouExpPayload, gouLootPayload, gouParseUpgrade, gouPayload, gouSkillPayload, gouStateOf, gouUpgrade, hjParseJoin, hjParseProgram, hjValidMap, mxAwardList, mxClaim, mxConfigRows, mxBuLuoConfigRows, mxSnapshotPayload, mxStateOf, mxTaskPayload, trIsCollected, trParse, trPayload, trRosterSize, trSetCollect } from './miscact.ts';
// 第 189 轮 Batch-B1：13 个 C2S 缺口号的纯逻辑（归一化 / 校验 / 载荷形状 / 表访问）
import { gmParseCommand, gmCommandAllow, gmKnownCommands, gmAllowed, gmEquipTabValid, gmNameCheck, gmNameTypeValid, gmGiftCodeCheck, gmFeedbackCheck, gmFeedbackTypeValid, gmLockToggleReq, gmMoveParse, gmMoveApply, gmCardCollectState, gmDecomposeItems, gmDeathSnapshot, gmAuctionServerIds, gmBossStatus, gmSweepCheck } from './gmisc.ts';
// 第 189 轮 Batch-A2：15 个角色状态 / 技能状态构造器（本轮接 46/72/86/90/113）
import { csAttrStatistics, csCardAttrEntries, csCardItemList, csCardSj, csEyePets, csReleaseCondSkill, csStrengthVerList } from './charstate.ts';
// 第 189 轮 Batch-A3：13 个「客户端有消费者但服务端不发」的 S2C 缺口载荷构造器
import { ssBossRefresh, ssChatDelete, ssFriendApplyOf, ssFriendChatHistory, ssGuildBossRefresh, ssGuildInvitesOf, ssGuildJoinResult, ssGuildPostSignal, ssGuaJiLog, ssGuaJiStatistics, ssMailList, ssMemberRankChange, ssTvBroadcast } from './socialstate.ts';
import { savefixStartup } from './savefix.ts';
import { attachResourceProxy } from './resproxy.ts';
import { effectiveBag, firstFreeSlot, itemEntry, slotViewOf } from './bagslot.ts';
// 第 189 轮 Batch-B4：14 个 HOT-only 号的纯逻辑（校验 / 回包形状 / 台账键 / 花费与发放计划），见 server/src/b4misc.ts
import {
  b4CorssServerIdsRes, b4RaceChange, b4PlatQqDaTing, b4PlatQqWanKa, b4SanDuanClaim, b4PlotBattleEnter,
  b4MotaPreHurtQuit, b4ElevenGiftClaim, b4TbcFirstCharge, b4TbcLunZhi, b4MotaLuanRuAmount,
  b4TanBaoDraw, b4DiJingBuy, type B4Result,
} from './b4misc.ts';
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
/** 领取邮件附件：写入背包并返回 ItemsResp.items 用的 ItemInfo 列表。 */
function mailClaimItems(ctx: Ctx, m: MailRecord): any[] {
  const p = ctx.player!;
  const out: any[] = [];
  for (const r of m.items) {
    const isEquip = /^[EF]/.test(r.tempId);
    // 第 287 轮（Slice 3，P1）：装备附件必须落装备包（weidu 4），和 addItemToBag0 一致。
    // 客户端 ItemManager.getItemsByType 按 isEquipment(tempId) 分流：装备页签只读装备包那一行，
    // 道具页签只收非装备。装备塞进 0 号包 = 两个页签都不显示 ⇒ 邮件领到的装备在 UI 里不存在。
    const bag = isEquip ? 4 : 0;
    const exist = isEquip ? undefined : p.items.find((x) => x.tempId === r.tempId && (x.bag ?? 0) === 0);
    if (exist) {
      exist.count += r.count;
      out.push({ tempId: r.tempId, uuid: exist.uuid, count: r.count, currIndexX: 0, currIndexY: exist.slot ?? 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
    } else {
      const slot = firstFreeSlot(p.items, bag);
      const it = { uuid: `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, tempId: r.tempId, count: r.count, bag, slot };
      p.items.push(it);
      out.push({ tempId: r.tempId, uuid: it.uuid, count: r.count, currIndexX: bag, currIndexY: slot, isBind: isEquip ? 1 : 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
    }
  }
  m.claimed = true;
  ctx.log(`MAIL CLAIM ${m.id} ${m.title} -> ${m.items.map((i) => `${i.tempId}x${i.count}`).join(',')}`);
  world.save();
  return out;
}

function claimMail(ctx: Ctx, id: string, uuid: number, msgId: number) {
  const p = ctx.player;
  if (!p) return;
  const m = (p.mails ?? []).find((x) => x.id === id);
  if (!m || m.claimed) return ctx.send(msgId, { weidu: 0, items: [] }, 0, uuid);
  const items = mailClaimItems(ctx, m);
  // 第 287 轮（Slice 3，P1）：领附件原来只回 ItemsResp（那是奖励弹窗的载荷），
  // 背包行不会刷新 —— 客户端背包只认 S2C_8 建行 + S2C_10 增量（client-hot/ItemsManager
  // 的 changeItemInfo），所以必须在回包前把每件附件作为 addList 推一帧 S2C_10，
  // 否则「领了邮件背包里看不到」，只有重登（重拉 S2C_8）才出现。
  if (items.length) {
    ctx.send(10, {
      addList: items.map((x) => ({ ...x, tarIndexX: x.currIndexX, tarIndexY: x.currIndexY })),
      delList: [], uptList: [], operate: 1,
    }, 0, 0);
  }
  ctx.send(msgId, { weidu: 0, items }, 0, uuid);
}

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
const ts = () => new Date().toISOString().slice(11, 23);

function record(kind: string, msgId: number, uuid: number, code: number | null, payload: Buffer, data: unknown) {
  if (TRAFFIC_OFF || !LOGFILE) return;
  appendFileSync(LOGFILE, JSON.stringify({
    t: new Date().toISOString(), kind, msgId, uuid, code,
    name: kind === 'c2s' ? reqName(msgId) : respName(msgId),
    hex: payload.toString('hex'), data,
  }) + '\n');
}

/** Attribute ids understood by PlayerData.updateAttr (client-js/NetAttConst.ts). */
const ATT = {
  lv: 20000, exp: 20006, maxExp: 20007,
  money: 10001, gold: 10003,
  maxHp: 18, maxMp: 23, currHp: 24, currMp: 25,
  // 战士的蓝球读的是「怒气上限」net_nuQi=19，分子仍是 currMp=25；不发 19 就除 0 → Infinity%
  nuQi: 19,
  speed: 32, name: 5013, x: 5001, y: 5002,
  // net_dead：客户端靠它播死亡/复活（NetAttConst: net_dead=5011）
  dead: 5011,
} as const;

/** Bags the client asks for right after S2C_3; we answer each with an empty bag. */
const BAG_IDS = [1, 2, 3, 4, 5, 6, 7, 8];

interface Ctx {
  ws: WebSocket;
  connId: number;
  /** 第 190 轮：连接对端地址（GM 指令只对内网/本机开放，判定见 server/src/gmisc.ts 的 gmIsLocalAddr） */
  peer?: string;
  accountId: string;
  player: PlayerRecord | null;
  bagsAnswered: Set<number>;
  extPushed: boolean;
  /** 第 75 轮：S2C_49 VersionInfo 是否已推（HOT 表专用，pushVersionInfo 幂等用） */
  versionInfoPushed?: boolean;
  /** r314 Stage 1：本连接出现过 C2S_1344（客户端冷启动标记）⇒ enterRole 后推 S2C_49；重连连接恒 false */
  coldStartSeen?: boolean;
  /** r314：本次 enterRole 来自 C2S_38 重连握手（ReLoginManager）⇒ 永不推 S2C_49，也不接受 lookPlot 兜底 */
  viaReconnect?: boolean;
  /** r314：C2S_35 校验通过的角色 id（新 WS 重连上紧跟 C2S_38 若未带 str 的兜底） */
  reconnectRoleId?: string;
  /** r314 Stage 1：最近一次 C2S_1344 到达时刻（1344→49 短窗守卫基准） */
  coldStartAt?: number;
  /** r314 Stage 1：本次 enterRole 排定的 S2C_49 延时推送（重入 enterRole/断线时清理，防泄漏/串帧） */
  pendingVerInfo?: ReturnType<typeof setTimeout>;
  /** r314 Stage 3：本次 enterRole 排定的登录批推送定时器（同上清理） */
  pendingBatch?: ReturnType<typeof setTimeout>[];
  /** r314 Stage 3：本次 enterRole 登录批已覆盖的号——连接内已请求过的号走请求回包，批跳过（防双推） */
  loginBatchDone?: Set<number>;
  /**
   * r314 Stage 5：`1336` 的去重粒度细化为「协议号:type」。客户端 type=1（货币档 HuiGuiActCQData）与
   * type=2（充值档 HuiGuiActRYData）是两个独立页签，`ReturnActivityManager` 分别用
   * `onSetGift1Red` / `onSetGift2Red` 消费、各自发 `C2S_1336{it:1}` / `{it:2}`，互不依赖。
   * 因此只回了 it:1 的请求不该把批里的 it:2 也一起压掉（旧按协议号去重会压掉两帧）。
   */
  loginBatchGiftType?: Set<number>;
  /** r314 Stage 1：本次 enterRole 时刻（1344 短窗守卫基准） */
  lastEnterRoleAt?: number;
  /**
   * r320：**当前所在场景实例**。`ctx.monsters` / `ctx.drops` 不再是每连接一份，
   * 而是与同场景所有人共享（scene.monsters / scene.drops）。保留 `ctx.monsters` 作为
   * 只读转发属性（见文件末尾 defineProperties），让 r319 的 14 处调用点零改动即可编译，
   * 语义从「我的怪」变成「我们场景的怪」——这正是本轮的修复目标。
   */
  scene?: SceneInstance;
  monsters: Map<string, MonsterState>;
  /** r301：官方实例图「已下发实体描述」的怪 id 集（官服 17 是增量流：进入视野才推一次）。 */
  announced?: Set<string>;
  /** r301：进图批已推过的地图（同一次进图 spawnForMap 会重复触发，17 要去重）。 */
  announcedMap?: string;
  /** r310：上次法力结算时刻（回蓝按经过秒数连续结算）。 */
  mpAt?: number;
  /** r311：上次脱战回血结算时刻（解耦 AI_TICK 后仍保持 5s 节流）。 */
  hpAt?: number;
  /** r311：自动进食持续回复（ItemRecoveryHpBuff，jinshiBloodPercent=0.8）。 */
  foodHeal?: { perTick: number; intervalMs: number; until: number; nextAt: number };
  /** r320 Stage 2：地面掉落上提到场景，与同场景所有人共享（先到先得，120s TTL） */
  drops: Map<string, SceneDrop>;
  /** 玩家当前位置（逻辑格），由 C2S_13 MoveReq 更新 */
  px: number;
  py: number;
  hp: number;
  mp: number;
  maxHp: number;
  /** 第 269 轮：state 类任务上次复核时间（aiStep 里 2 秒一次） */
  taskTickAt?: number;
  /** r313：上次定期下发 S2C_531 活动红点时间 */
  redAt?: number;
  /**
   * 托管是否运行中（C2S_402 it=0 开 / it=1 关 + 上限到点自动停）。**只是加速缓存**：
   * r315 起状态真相在存档 `p.tuoguan.run`（见 server/src/tuoguanstate.ts），406/407 记账前仍要复核 state。
   */
  tuoGuanOn?: boolean;
  /** r315：本连接已经回过一次 C2S_404（客户端主动请求）⇒ enterRole 后那帧主动推取消，避免双帧 */
  guaJiInfoServed?: boolean;
  /** r315：enterRole 后 +8.5s 的 S2C_404 主动推（重入 enterRole / 断线时清理） */
  pendingGuaJiInfo?: NodeJS.Timeout;
  /** r315：托管上限到点定时器（先落盘 state=2，再主动推 S2C_402{it:1}） */
  pendingGuaJiStop?: NodeJS.Timeout;
  /** r313：上次任务进度推送时的等级/战力（变更才推 1062/1532/1867） */
  lastTaskLv?: number;
  lastTaskZhanli?: number;
  /** 玩家是否处于死亡状态（死亡时不再被怪追打） */
  dead?: boolean;
  /** 第 267 轮：上一次下发的战斗属性指纹（minAtk/maxAtk/defense），变了才补推 1/3/2 三键 */
  combatSig?: string;
  /** 第 267 轮：进图后重播 S2C_17 的截止时间（加载幕期间的怪物帧会被客户端丢弃） */
  bcastUntil?: number;
  /** 第 267 轮：上一次重播 S2C_17 的时间 */
  bcastAt?: number;
  /** 第 267 轮：任务怪池指纹（变了才打日志，否则每 2 秒刷一行） */
  questPoolSig?: string;
  /** 当前副本是否已结算过（防止重复发奖） */
  fubenCleared?: boolean;
  /** 第 260 轮：剧情战斗已推到的血线（1 = 满血；进 jq1001 时复位）。用严格不等式去重，保证同一血线只推一次。 */
  plotRate?: number;
  /** 第 260 轮：剧情 BOSS 的 S2C_1392（结局框）是否已推过。BOSS 的 respawnSec=0 会重生，
   *  不去重就会二次弹结局框；进/出 jq1001 时复位。 */
  plotOverPushed?: boolean;
  /** 第 282 轮：剧本战斗时间轴（见 plot.ts PLOT_SCRIPT）。玩家在剧情图里点「攻击」后才起跑。 */
  plotScript?: { startedAt: number; step: number; bossId: string };
  /** 本次进副本的时间戳（用于结算展示耗时） */
  fubenEnterAt?: number;
  /** 第 140 轮：大秘境本次进图后的击杀计数（806 用；BOSS 由 FubenConfig.boss 判定） */
  dmjKills?: { boss: number; mob: number };
  /** 第 140 轮：大秘境当前层数（进图时取自房间 ceng，单人无房间记 1） */
  dmjCeng?: number;
  /** 第 166 轮：幻境当前挑战层数（949 选层后写入，950/951 面板读取） */
  hjCeng?: number;
  /** 当前所在组队房间 id（多连接广播按它筛选同房间成员） */
  roomId?: string;
  /** 最近一条收到的 msgId（少数共享结构的响应要据此决定回哪个 id） */
  lastMsgId?: number;
  /** 怪物 AI 定时器 */
  /** r320：玩家自身 Tick（回蓝/进食/回血/任务/剧情/红点）。怪物 AI 已上提到 scene.aiTimer。 */
  playerTimer: NodeJS.Timeout | null;
  send(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  /**
   * 服务端主动推送：msgId 在 msgmap 里只有请求类型时（如 S2C_554）回退用请求类型编码。
   * 与 send 的唯一区别是编码调用 encodePush；有响应类型的 id 走 push 也等价。
   */
  push(msgId: number, body: Record<string, unknown> | null, code?: number, uuid?: number): void;
  /** 只回一个空载荷的 ack 帧（msgId 在 msgmap 里没有响应类型时用，客户端只需 code=0 触发回调） */
  ack(msgId: number, uuid?: number): void;
  log(...args: unknown[]): void;
}

// r320：MonsterState 已迁到 server/src/scene.ts（场景级实体表），并新增 attackers/hateTargetId。

interface SpawnPoint { tId: string; x: number; y: number; respawnSec: number; /** r292：官服实例 id（M787388 等），回放对拍用 */ instId?: string }

type Handler = (data: Record<string, unknown> | null, ctx: Ctx, uuid: number) => void;

const authPlayer = (p: PlayerRecord) => ({
  lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex, id: p.id, name: p.name,
  // r298 官服对齐（20261124-s1 S2C_1 实测）：官服 players[0].items[] 带全部已穿装备明细
  //（bag 2/3，ItemInfo 完整形状：tempId/uuid/count/createTime/currIndex/currEquip/mainAttr/
  // specificAttr 等，实例洗练值即官方真值），客户端登录时直接建 NetData 装备表。
  // currEquipUse 官服未发（undefined→0）；piFuId 官服有（PFID00067，角色皮肤）；
  // tbcLv=0、qsHuanHuaId 空串。
  items: [...equipListOf(p, 2), ...equipListOf(p, 3)],
  currEquipUse: 2,
  piFuId: p.waiGuan?.using?.['2'] ?? '',
  tbcLv: 0,
  qsHuanHuaId: p.qsHuanHua?.using ?? '',
});

const STREN_WEIDUS = [1, 2, 3, 4, 5, 6, 7];

function strengthLvOf(p: PlayerRecord, weidu: number, part: number): number {
  return p.strengLvs?.[`${weidu}:${part}`] ?? 0;
}

/** 背包里某 tempId 的总数量（跨所有背包维度） */
function countItem(p: PlayerRecord, tempId: string): number {
  return (p.items ?? []).filter((i) => i.tempId === tempId).reduce((n, i) => n + (i.count ?? 0), 0);
}

/** 第 191 轮：989 FuWenInfo 单行推送（HOT only）。激活/升级/登录后按 skillId 分桶同步客户端。 */
function pushFw989(ctx: Ctx, p: PlayerRecord, runeId: string): void {
  if (!isHot()) return;
  const row = fwRow(runeId);
  if (!row) return;
  ctx.send(989, fwInfoOf(p, row, (id) => countItem(p, id)), 0, 0);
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
  if (isHot()) {
    ctx.send(682, mountInfoPayload(p), 0, uuid);
    return;
  }
  ctx.send(682, { typeAttrs: [], mountIds: { strs: p.mounts ?? [] }, showId: p.mountShowId ?? '' }, 0, uuid);
}

let _zunXiangIds: string[] | null = null;
/** zunXiangData 配置里的尊享档位 id（客户端会按 id 回查该表） */
function zunXiangIds(): string[] {
  if (_zunXiangIds) return _zunXiangIds;
  try {
    const raw = readFileSync(new URL('../data/config/zunXiangData.txt', import.meta.url).pathname, 'utf8');
    _zunXiangIds = raw.split('\n').filter((l) => l.trim()).slice(2).map((l) => l.split('`')[0].trim()).filter(Boolean);
  } catch {
    _zunXiangIds = ['1'];
  }
  return _zunXiangIds;
}


// ---------------- 拍卖行 ----------------
// 官方行情/成交表拿不到：市场挂牌来自 `server/data/auction.json`（可编辑），
// 玩家上下架直接增删 `world.auction()`。金额单位沿用客户端约定：currency 0=金币 1=钻石。
function auctionItemName(tid: string): string {
  return getItem(tid)?.name ?? getEquip(tid)?.name ?? tid;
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

function auctionInfo(l: Listing) {
  return listingInfo(l, auctionItemName(l.tempId));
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

/** 166/161/164：我的出售 */
function auctionMine(ctx: Ctx) {
  const me = ctx.player?.id ?? '';
  const list = auctionAll().filter((l) => l.sellerId === me);
  return { pmList: list.map(auctionInfo), totalCount: list.length, pmUnionList: [] };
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
  const body = arenaRankOfficialBody(world.allPlayers(), isHot());
  for (const c of peers) c.send(631, body, 0, 0);
  peers[0].log('ARENA RANK SYNC -> ' + peers.length + ' peer(s)');
}


/**
 * 第 229 轮（P7 / R4 本服化）：本服 1v1 的逐帧战斗载荷（S2C_637 CombatLogList）。
 * 客户端 netFun[S2C_637] = initCombatLit(body) 然后立刻 onQuickChallenge() 发 C2S_638，
 * 而 635 的 netFun onTZSuccess 会打开 ArenaBattleView 并 playBattle —— playBattle 读的是
 * 此前 initCombatLit 写下的 CombatList，为空就 closeDlg。所以 637 必须先于 635 下发。
 * 胜方用 pvpPreviewWin（与 resolveDuel 同规则），保证播放出的胜负与 638 结算一致。
 * 逐帧数值是本地设计值·非官方还原（血线按 statsOf 的 maxHp 线性下降）；
 * 未命中存档的对手（机器人陪练）按 lv 合成快照。
 */
/**
 * 第 256 轮：642 回放用的逐帧载荷——出场名单来自结算留档（FightResult 里没有双方 id），
 * 胜负用留档的 aWins，保证「回放看到的胜负」与「当年那场结算」一致，不会重算。
 */
function pvpReplayCombat(arc: { a: { id: string; name: string; lv: number; vocation: number }; b: { id: string; name: string; lv: number; vocation: number }; aWins: boolean; id: string }): Record<string, unknown> {
  const log = {
    id: arc.id,
    res: arc.aWins ? 1 : 2,
    playerInfo: [arc.a],
    playerInfotarget: [arc.b],
  };
  return clCombatLogListOf(log, { resolve: (id: string) => world.byId(id), winner: arc.aWins ? 1 : 2 });
}

function pvpCombatPreview(p: PlayerRecord, targetId: string): Record<string, unknown> {
  const def = targetId ? world.byId(targetId) : undefined;
  const self = { id: String(p.id), name: String(p.name ?? ''), lv: Number(p.lv ?? 1), vocation: Number(p.vocation ?? 1) };
  const other = def ? { id: String(def.id), name: String(def.name ?? ''), lv: Number(def.lv ?? 1), vocation: Number(def.vocation ?? 1) } : null;
  const win = pvpPreviewWin(self, other);
  const log = {
    id: 'pvp-preview-' + self.id,
    res: win ? 1 : 2,
    playerInfo: [self],
    playerInfotarget: [other ?? { id: 'pvp-robot', name: '竞技场陪练', lv: 5, vocation: 1 }],
  };
  return clCombatLogListOf(log, { resolve: (id: string) => world.byId(id) });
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

/** 第 80 轮：公会战状态变化（报名/布阵/结算）后把 1101 扇出给同公会其他在线成员。
 * 每个收件人各自算一份载荷（客户端按连接缓存 phase/star），触发连接自己已有 handler 响应。 */
function broadcastGuildWar(guildId: string, trigger: Ctx): void {
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const st = gwStateOf(q);
    if (!st) continue;
    c.send(1101, gwActivityPayload(q, st, q.guild?.members.length ?? 1), 0, 0);
    n++;
  }
  if (n) trigger.log('GUILD WAR SYNC -> ' + n + ' peer(s) guild=' + guildId);
}


/** 第 83 轮：魔塔同会在线成员（含自己）——1403/1418/1422/1424/1164 的名册与位置来源 */
function motaPeerList(ctx: Ctx): MotaPeer[] {
  const gid = ctx.player?.guild?.id ?? '';
  const peers = gid ? guildPeers(liveCtxs, gid, [ctx]) : [ctx];
  const out: MotaPeer[] = [];
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    out.push({ player: q as unknown as MotaPeer['player'], x: Number(c.px ?? 0), y: Number(c.py ?? 0), itemFlag: 0 });
  }
  return out;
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

/** 第 170 轮：按 id 取 ViewPlayer——在线用真实视图，离线名册成员用公会成员记录拼最小视图。
 *  1403{it:1} 只发待审申请人、{it:0} 只发名册，不再把整个在线公会成员都当申请列表
 *  （旧实现在 >=2 人同时在线时申请红点恒亮）。 */
function motaViewsByIds(ctx: Ctx, ids: string[]): Record<string, unknown>[] {
  const want = ids.map(String).filter((x) => x !== '');
  if (!want.length) return [];
  const online = guildViews(ctx);
  const members = ctx.player?.guild?.members ?? [];
  const out: Record<string, unknown>[] = [];
  for (const id of want) {
    const v = online.find((x) => String((x as any)?.playerMsg?.id ?? '') === id);
    if (v) {
      out.push(v);
      continue;
    }
    const m = members.find((x) => x.id === id);
    if (m) out.push(motaMemberView(m) as unknown as Record<string, unknown>);
  }
  return out;
}

/** 第 83 轮：魔塔报名/阶段变化后按公会扇出 1401（GuildMoTaManager.dealMsg_1401 只吃 code=0） */
function broadcastMota(guildId: string, trigger: Ctx): void {
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const st = motaStateOf(q);
    if (!st) continue;
    c.send(1401, motaActivityPayload(q, st, q.guild?.members.length ?? 1), 0, 0);
    n++;
  }
  if (n) trigger.log('MOTA SYNC -> ' + n + ' peer(s) guild=' + guildId);
}

/** 第 198 轮：1416 纷争魔塔跑马灯（五类事件全部来自真实阶段跃迁与审批结果）。
 *  type=1 的 strValue 必须是毫秒串（客户端 /1e3/60 取整成分钟），空串会变 NaN 分钟。 */
function motaNoticeAll(guildId: string, kind: number, leftMs: number, trigger: Ctx): void {
  if (!isHot() || !guildId) return;
  const body = motaNoticePayload(kind, leftMs);
  let n = 0;
  for (const c of guildPeers(liveCtxs, guildId)) {
    if (!c.player) continue;
    c.push(1416, body, 0, 0);
    n++;
  }
  if (n) trigger.log('MOTA NOTICE 1416 kind=' + kind + ' left=' + leftMs + ' -> ' + n);
}

/** 1416 只发给当事人（入队成功 / 被拒 / 被移出三类走这里）。 */
function motaNoticeOne(playerId: string, kind: number, trigger?: Ctx): void {
  const sid = String(playerId ?? '');
  if (!isHot() || !sid) return;
  const body = motaNoticePayload(kind, 0);
  let n = 0;
  for (const c of ctxsOfPlayer(sid)) if (c.player) { c.push(1416, body, 0, 0); n++; }
  if (trigger) trigger.log('MOTA NOTICE 1416 one kind=' + kind + ' pid=' + sid + ' -> ' + n);
}

/** 推进魔塔阶段，并按真实跃迁发 1416：进 SIGN 发「报名开启」，进 REST 发「X 分钟后开启报名」。 */
function motaTickNotice(st: MotaState, trigger: Ctx): boolean {
  const before = st.phase;
  const changed = motaTick(st);
  if (!changed) return false;
  if (st.phase === MOTA_SIGN) motaNoticeAll(st.guildId, MOTA_NOTICE_SIGN_OPEN, 0, trigger);
  else if (st.phase === MOTA_REST) motaNoticeAll(st.guildId, MOTA_NOTICE_REMIND, Math.max(0, st.phaseEndsAt - Date.now()), trigger);
  // 第 199 轮：1421 晋级弹窗 = 一场打完（MATCH→REST）且层数递增。3→1 是新周期回绕，不算晋级，不弹。
  if (isHot() && before === MOTA_MATCH && st.phase === MOTA_REST && st.ceng >= 2) {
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
  if (isHot() && before === MOTA_MATCH && st.phase === MOTA_REST) {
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

/** 第 84 轮：公会长队/公会长队终极 Boss 房态变化后按公会扇出 S2C_1633 / S2C_1813。
 * 面板（GuildLongTeamInfoDlg / GuildUltBossTeamInfoDlg）initEvent 只监听这一条，且只在
 * viewType==1（自己已在房内）时才处理——所以对全公会推，由客户端自己决定要不要用。 */
function broadcastGuildLong(guildId: string, scene: GlScene, trigger: Ctx): void {
  if (!guildId) return;
  const peers = guildPeers(liveCtxs, guildId);
  const views = guildViews(trigger);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const body = glRoomPayload(q, glRoomOf(scene, q), views);
    // 第 184 轮：房态推送号字面量化，避免变量 msgId 被覆盖率门禁漏计。
    if (scene === 'ult') c.push(1813, body, 0, 0);
    else c.push(1633, body, 0, 0);
    n++;
  }
  if (n) trigger.log('GUILD LONG SYNC -> ' + n + ' peer(s) scene=' + scene + ' guild=' + guildId);
}


/** 第 181 轮：公会房间详情 / 踢人推送（热更表独有 S2C_1635·1636 / S2C_1815·1816）。
 * GuildManager.dealMsg_1635 会直接 showDlg(GuildLongTeamInfoDlg) 并置 longRoomData，所以只推给
 * 当前在房内的成员；dealMsg_1636 在 e.playerId == selfId 时收起面板并弹 000951，故只推给当事人。
 * 1640/1820（GuildLongPopDlg 把 strValue 当伤害数字）没有真实战斗结算，留到有结算的轮次。 */
function broadcastGuildRoomDetail(guildId: string, scene: GlScene, kind: 'room' | 'kick', trigger: Ctx, kickedId = ''): void {
  if (!guildId || !isHot()) return;
  const peers = guildPeers(liveCtxs, guildId);
  const views = guildViews(trigger);
  const cfgMap = glCfg(scene).mapId;
  const cfgRoom = glRoomId(scene, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    const room = glRoomOf(scene, q);
    if (kind === 'room') {
      if (!room) continue;
      // 只给队位里有自己的成员：面板会直接弹出来
      if (!room.teams.some((t) => t.members.includes(q.id))) continue;
      // 消息号写字面量：tools/check-coverage-hot.mjs 只统计 send/push 后的数字字面量
      if (scene === 'ult') c.push(1815, glRoomPayload(q, room, views), 0, 0);
      else c.push(1635, glRoomPayload(q, room, views), 0, 0);
      n++;
    } else {
      if (!kickedId || q.id !== kickedId) continue;
      const kickBody = { mapId: room?.mapId ?? cfgMap, roomId: room?.roomId ?? cfgRoom, playerId: kickedId };
      if (scene === 'ult') c.push(1816, kickBody, 0, 0);
      else c.push(1636, kickBody, 0, 0);
      n++;
    }
  }
  if (n) trigger.log('GUILD ROOM DETAIL -> ' + n + ' peer(s) kind=' + kind + ' scene=' + scene + ' target=' + (kickedId || '-'));
}

/** 第 95 轮：公会矿场报名状态变化后按公会扇出 S2C_1981。
 * GuildMineContDlg.refreshData 只在 code=0 且载荷为真时刷新，故每条连接各自算载荷。 */
function broadcastGuildMine(guildId: string, trigger: Ctx): void {
  if (!guildId) return;
  const all = world.allPlayers();
  const peers = guildPeers(liveCtxs, guildId);
  let n = 0;
  for (const c of peers) {
    const q = c.player;
    if (!q) continue;
    c.send(1981, gmInfoPayload(gmBuildCtx(q, all)), 0, 0);
    n++;
  }
  if (n) trigger.log('GUILDMINE SYNC -> ' + n + ' peer(s) guild=' + guildId);
}

type ReqBody = Record<string, unknown> | null;

/** 1622/1802（以及同号的 1633/1813 拉取）打开组队面板：把公会房间物化出来并回当前房态。 */
function glRoomReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  // 第 181 轮：旧表 proto/msgmap.json 里 1622/1802/1633/1813 连 resp 类型都没有，
  // 原实现直接 ctx.send 会打 "encode S2C_1622 failed: no response type for msgId 1622"（客户端永远等不到回包），
  // 故旧表只回空 ack。
  if (!isHot()) return ackCode(ctx, msgId, 0, uuid);
  const p = ctx.player;
  if (!p?.guild) {
    ctx.send(msgId, glEmptyRoom(String(d?.str ?? '')), 0, uuid);
    ctx.log('GUILD LONG ROOM no-guild scene=' + scene + ' msg=' + msgId + ' map=' + String(d?.str ?? '-'));
    return;
  }
  const room = glEnsureRoom(scene, p);
  ctx.send(msgId, glRoomPayload(p, room, guildViews(ctx)), 0, uuid);
  ctx.log('GUILD LONG ROOM ' + p.name + ' scene=' + scene + ' room=' + (room?.roomId ?? '-') + ' teams=' + (room?.teams.length ?? 0));
}

/** 1627/1807 加入房间（无 resp 类型 → 只回空 ack；成功后扇 1633/1813）。 */
function glJoinReq(scene: GlScene, msgId: number, _d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const r = glJoin(scene, p);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    broadcastGuildLong(String(p.guild?.id ?? ''), scene, ctx);
    broadcastGuildRoomDetail(String(p.guild?.id ?? ''), scene, 'room', ctx);
  }
  ctx.log('GUILD LONG JOIN ' + p.name + ' scene=' + scene + ' ok=' + r.ok + ' reason=' + r.reason + ' teams=' + (r.room?.teams.length ?? 0));
}

/** 1628/1808 退出自己的队位（KickRoom{playerId=selfId}）：队长退出 = 整队消失。 */
function glQuitReq(scene: GlScene, msgId: number, _d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const ok = glQuit(scene, p);
  ackCode(ctx, msgId, ok ? 0 : -1, uuid);
  if (ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 退出者自己的队伍面板要收起来（playerId==selfId 时客户端 closeDlg）
    broadcastGuildRoomDetail(gid, scene, 'kick', ctx, String(p.id));
  }
  ctx.log('GUILD LONG QUIT ' + p.name + ' scene=' + scene + ' ok=' + ok);
}

/** 1629/1809 踢人（带 playerId）或解散（playerId 为空串）。 */
function glKickReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const target = String(d?.playerId ?? '');
  const r = glKick(scene, p, target);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 解散（target 为空）没有具体当事人，客户端靠下次拉取刷新
    if (target && !r.disbanded) broadcastGuildRoomDetail(gid, scene, 'kick', ctx, target);
  }
  ctx.log('GUILD LONG ' + (r.disbanded ? 'DISBAND' : 'KICK ' + (target || '-')) + ' by=' + p.name + ' scene=' + scene + ' ok=' + r.ok);
}

/** 1631/1811 开始（StartGame）：只有 leaderId（公会会长）能开，非会长回 -1。 */
function glStartReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const r = glStart(scene, p);
  ackCode(ctx, msgId, r.ok ? 0 : -1, uuid);
  if (r.ok) {
    const gid = String(p.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
    // 第 207 轮：客户端 btnEnter 发的就是 1631/1811（自带宽 mapId），开始成功后把发起者送进 Boss 图，
    //   并复位本场伤害台账 —— 1640/1820 的「本次造成伤害」从这里起算，数值只来自 C2S_111 的真实扣血。
    const glMid = String((d as any)?.mapId ?? '').trim() || String(glRoomOf(scene, p)?.mapId ?? '');
    if (glSceneOfMap(glMid)) {
      glDmgReset(scene, p);
      enterMapAt(ctx, glMid, NaN, NaN, 0);
      ctx.log('GUILD LONG ENTER ' + glMid + ' scene=' + scene + ' by=' + p.name);
    }
    // 第 136 轮：终极 Boss 开始后向全公会推 S2C_1821（GuildUltBossEnterDlg 靠它进倒计时条）
    if (scene === 'ult' && gid) {
      const it = ultLeftMs(p);
      let n = 0;
      for (const c of guildPeers(liveCtxs, gid)) {
        c.push(1821, { it }, 0, 0);
        n++;
      }
      if (n) ctx.log('GUILD ULT COUNTDOWN PUSH -> ' + n + ' peer(s) it=' + it);
    }
  }
  ctx.log('GUILD LONG START ' + p.name + ' scene=' + scene + ' ok=' + r.ok + ' reason=' + r.reason);
}

/** 1624/1804 把伙伴放进自己队位；1625/1805 踢出（两条都没有 resp 类型）。 */
function glPartnerReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number, add: boolean): void {
  const p = ctx.player;
  // 1624/1804 是 IntStrMsg（伙伴 id 在 strValue），1625/1805 是 IdMsg（在 str）
  const partnerId = String(add ? d?.strValue ?? '' : d?.str ?? '');
  const ok = p ? (add ? glAddPartner(scene, p, partnerId) : glKickPartner(scene, p, partnerId)) : false;
  ackCode(ctx, msgId, ok ? 0 : -1, uuid);
  if (ok) {
    const gid = String(p?.guild?.id ?? '');
    broadcastGuildLong(gid, scene, ctx);
    broadcastGuildRoomDetail(gid, scene, 'room', ctx);
  }
  ctx.log('GUILD LONG PARTNER ' + (add ? 'ADD ' : 'KICK ') + partnerId + ' by=' + (p?.name ?? '-') + ' scene=' + scene + ' ok=' + ok);
}

/** 1634/1814 AroundPlayer：某队（str1 = 队长 playerId）的 5 个队位。 */
function glAroundReq(scene: GlScene, msgId: number, d: ReqBody, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  const gid = String(d?.str1 ?? '');
  const body = glTeamPlayers(scene, p, guildViews(ctx), gid);
  ctx.send(msgId, body, 0, uuid);
  ctx.log('GUILD LONG AROUND ' + (p?.name ?? '-') + ' scene=' + scene + ' gid=' + (gid || '-') + ' n=' + body.players.length);
}

/** 第 77 轮：241/245 的公会职位调整（client-hot/PlayerMenuManager.changeGuildPos/doMenu）。
 * 241 的 intValue 是客户端按钮映射后的真实 rank：会长项(14)→1、副会长(15)→2、长老(16)→3、成员(17)→4；
 * 245 是「转让会长」按钮(20) 的分支——G.showPop 后调 changeGuildPos(id) 不带职位，故无 intValue。
 * 因此 rank 1 与 245 都按转让处理（目标升会长、自己降为成员）。
 * 只有会长（rank 1）能改，改完给自己推 240 并扇出给其他在线成员。 */
function changeGuildRank(ctx: Ctx, msgId: number, uuid: number, targetId: string, posRaw: number): void {
  const p = ctx.player;
  const g = p?.guild;
  if (!p || !g) {
    ctx.log(`GUILD RANK ${msgId} reject no-guild`);
    return ctx.send(msgId, null, -1, uuid);
  }
  const me = g.members.find((m) => m.id === p.id);
  if (!me || me.rank !== 1) {
    ctx.log(`GUILD RANK ${msgId} reject not-leader ${p.name} rank=${me?.rank ?? '-'}`);
    return ctx.send(msgId, null, -1, uuid);
  }
  const tgt = g.members.find((m) => m.id === targetId);
  if (!tgt || tgt.id === p.id) {
    ctx.log(`GUILD RANK ${msgId} reject target ${targetId || '(empty)'}`);
    return ctx.send(msgId, null, -1, uuid);
  }
  // 客户端 doMenu 的真实取值：会长(14)→241 pos=1、副会长(15)→2、长老(16)→3、成员(17)→4；
  // 转让会长(20) 走 changeGuildPos(id) 无第二参 → C2S_245。所以 1 与 245 都是「转让会长」。
  const transfer = msgId === 245 || posRaw === 1 || posRaw >= 20;
  const pos = transfer ? 1 : posRaw >= 2 && posRaw <= 4 ? posRaw : 4;
  const before = tgt.rank;
  tgt.rank = pos;
  if (transfer) me.rank = 4;
  addGuildLog(g, 'bangpai_126', `${p.name}${transfer ? '转让会长给' : '调整职位'}${tgt.name}`);
  world.save();
  ctx.ack(msgId, uuid);
  ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
  broadcastGuildState(g.id, ctx);
  ctx.log(`GUILD RANK ${tgt.name} ${before} -> ${pos} by ${p.name}${transfer ? ' (TRANSFER)' : ''}`);
}

/** 第 81 轮：副本房间家族的共用动作（784/791/797 在 msgmap 里都没有响应类型，客户端只看 code）。
 * FubenRoomDlg 监听 S2C_308/309/797 的 0==code 关界面，所以当事人一律补推 S2C_308。 */
function fubenDissolve(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  if (ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  for (const c of peers) {
    c.roomId = '';
    c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
  }
  removeRoom(room.roomId);
  ctx.roomId = '';
  mpLeave(ctx);
  ctx.log("FUBEN ROOM DISSOLVE " + room.roomId + " by " + (ctx.player?.name ?? '?') + " peers=" + peers.length);
}

/** 退出房间（自己）或踢人（房主）：离开者收 S2C_308 关界面，房主离队则整房解散。 */
function fubenExit(ctx: Ctx, room: RoomState, targetId: string, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  const target = String(targetId || meId);
  if (!target) return ackCode(ctx, msgId, -1, uuid);
  if (target !== meId && ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  const { dissolved } = leaveRoom(room, target);
  for (const c of ctxsOfPlayer(target)) {
    c.roomId = '';
    c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: target }, 0, 0);
  }
  if (dissolved) {
    for (const c of peers) {
      c.roomId = '';
      c.push(308, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
    }
    removeRoom(room.roomId);
    ctx.roomId = '';
    mpLeave(ctx);
    ctx.log("FUBEN ROOM DISSOLVE " + room.roomId + " (leader left) peers=" + peers.length);
    return;
  }
  if (target === meId) {
    ctx.roomId = '';
    mpLeave(ctx);
  }
  broadcastRoom(room, ctx);
  maybeLaunchRoom(room, ctx);
  ctx.log("FUBEN ROOM " + msgId + " LEAVE " + room.roomId + " " + target + " (" + room.members.length + "/" + room.playersNum + ")");
}

/** 房内全员准备就绪后统一切入 `${mapId}#r:${roomId}`（保留 c.roomId）。 */
function maybeLaunchRoom(room: RoomState, trigger?: Ctx): boolean {
  if (!room.startedAt || room.launchedAt) return false;
  const def = getMap(room.mapId);
  if (!def) return false;
  if (!isAllReady(room, onlineIds())) return false;
  room.launchedAt = Date.now();
  const peers = roomPeers(liveCtxs, room.roomId, trigger ? [trigger] : []);
  for (const c of peers) {
    c.roomId = room.roomId;
    enterMapAt(c, room.mapId, def.x, def.y, 0);
  }
  trigger?.log(`ROOM LAUNCH ${room.roomId} map=${room.mapId} peers=${peers.length}`);
  return true;
}

/** 退出副本场景时清理房态：全部成员离开后回收房间，避免幽灵房残留。 */
function leaveRoomInstanceOnExit(ctx: Ctx, oldRoomId: string): void {
  const rid = String(oldRoomId ?? '').trim();
  if (!rid) return;
  const room = getRoom(rid);
  if (!room) return;
  const p = ctx.player;
  if (p) leaveRoom(room, p.id);
  const stillIn = roomPeers(liveCtxs, rid);
  if (!stillIn.length || !room.members.length) {
    removeRoom(rid);
    ctx.log(`ROOM CLEANUP ${rid} (all exited)`);
  } else {
    if (p && room.leaderId === p.id) room.leaderId = room.members[0].id;
    broadcastRoom(room);
  }
}

/** 开始副本（309/709/797 StartGame）：清准备列表并置 startedAt + join=1，扇通知后刷房态，等全员点准备切图。 */
function fubenStart(ctx: Ctx, room: RoomState, msgId: number, uuid: number): void {
  const meId = String(ctx.player?.id ?? '');
  if (ctx.player && room.leaderId !== meId) return ackCode(ctx, msgId, -1, uuid);
  room.startedAt = Date.now();
  room.launchedAt = 0;
  room.join = 1;
  room.ready = [];
  ackCode(ctx, msgId, 0, uuid);
  const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
  if (msgId === 309) {
    for (const c of peers) c.push(309, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  } else if (msgId === 709) {
    for (const c of peers) c.push(709, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  } else {
    for (const c of peers) c.push(797, { mapId: room.mapId, roomId: room.roomId }, 0, 0);
  }
  broadcastRoom(room, ctx);
  ctx.log("FUBEN ROOM START " + room.roomId + " msg=" + msgId + " map=" + room.mapId + " ceng=" + Number(room.ceng ?? 0) + " peers=" + peers.length);
}

/** 申请/加入（783 带密码加入、785 大秘境申请、322 普通房申请共用）：走 applyToRoom 的统一校验链。
 * 客户端这三个号都不带响应类型，只判 code；成功后再靠 S2C_303（myApplyStatus）刷按钮态。 */
function fubenJoin(ctx: Ctx, room: RoomState, d: Record<string, unknown> | null, msgId: number, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const res = applyToRoom(room, p, {
    pwd: String(d?.pwd ?? ''),
    iszhuzhan: Number(d?.iszhuzhan ?? 0),
    magnificationCount: Number(d?.magnificationCount ?? 0),
  });
  if (res.code !== 0) {
    ctx.log("FUBEN ROOM " + msgId + " DENY " + room.roomId + " " + p.name + " reason=" + res.reason);
    return ackCode(ctx, msgId, res.code, uuid);
  }
  if (res.joined) {
    ctx.roomId = room.roomId;
    mpJoin(ctx);
  }
  ackCode(ctx, msgId, 0, uuid);
  broadcastRoom(room, ctx);
  if (!res.joined) pushFubenApply(room);
  ctx.log("FUBEN ROOM " + msgId + " " + room.roomId + " " + p.name + " -> " + res.reason);
}

/** 大秘境/普通副本的申请红点走 S2C_786（FubenApplyDlg 只听 786；713 是组队副本那条线）。 */
function pushFubenApply(room: RoomState): void {
  const body = { playerInfo: applicantsOf(room) };
  for (const c of ctxsOfPlayer(room.leaderId)) c.push(786, body, 0, 0);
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

/** 第 97 轮：1907/1909/1915 共用 —— 把 GrillTiaoZhanTeam 的 teamInfo 拆成布阵成员（intValue=技能方案序号，strValue=玩家/佣兵 id） */
function krChallengeReqOf(d: any) {
  const list = (d?.teamInfo ?? []) as Array<{ intValue?: number; strValue?: string }>;
  return {
    team: list
      .map((x) => ({ playerId: String(x.strValue ?? ''), skillIdx: Number(x.intValue ?? 0) }))
      .filter((x) => x.playerId.length > 0),
    id: String(d?.id ?? ''),
    type: Number(d?.type ?? 0),
    // HOT proto 里是大写 D（string yingDiId = 4），写成 yingdiId 会被 protobufjs 静默丢掉
    yingdiId: String(d?.yingDiId ?? d?.yingdiId ?? ''),
  };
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
  for (const a of list) {
    const n = Math.max(0, Math.floor(Number(a.count) || 0));
    if (n <= 0) continue;
    const k = sfGrantKind(a.tempId);
    if (k === 'exp') {
      p.exp += n;
      exp = true;
    } else if (k === 'money') {
      p.money += n;
      money = true;
    } else if (k === 'gold') {
      p.gold += n;
      gold = true;
    } else if (k === 'huan') {
      p.huanCoin = (p.huanCoin ?? 0) + n;
      huan = true;
    } else if (k === 'item') {
      pushBag0(ctx, a.tempId, n);
    } else {
      continue;
    }
    got.push(a.tempId + 'x' + n);
  }
  const attrs: Array<{ key: number; value: string }> = [];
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
    else if (s.tempId === 'gold') { p.gold = Math.max(0, p.gold - s.count); pushGoldAll(ctx, p, 0); }
    else consumeItems(p, [{ tempId: s.tempId, count: s.count }]);
  }
  for (const g of r.grants ?? []) {
    if (isVirtualItem(g.tempId)) pushBag0(ctx, g.tempId, g.count);
    else addItemToBag(ctx, g.tempId, g.count);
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

/** 第 226 轮：充值钱包落账。p.money/p.gold 真实加值，并四键同推（10001/10002 同值、10003/10004 同值）。
 *  客户端 MoneyTopView 有 4 个独立显示位（NetAttConst 10001..10004），服务端只有一袋 money/gold；
 *  只推 10001/10003 会让 44 行绑定价商店（ShopData moneyType 10002/10004）与 JingzaoDlg 的 MONEY_B 持有额恒 0 ⇒
 *  双键镜像是唯一零显示回退的本地方案（HUD 会出现同值的绑金/绑钻，已记入 docs/status.md 的诚实边界）。 */
function rcWalletCommit(ctx: Ctx, p: PlayerRecord, w?: { money?: number; gold?: number }): void {
  const attrs: Array<{ key: number; value: string }> = [];
  const mv = w?.money ?? 0;
  const gv = w?.gold ?? 0;
  if (mv) {
    p.money = Math.max(0, p.money + mv);
    attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });
  }
  if (gv) {
    p.gold = Math.max(0, p.gold + gv);
    attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });
  }
  if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
}

/** 第 226 轮：玩家某 tempId 的现存量（给 recharge.ts 的 countOf 注入用）。 */
function rcCountOf(p: PlayerRecord, tempId: string): number {
  let n = 0;
  for (const it of p.items ?? []) if (it.tempId === tempId) n += it.count;
  return n;
}

/** 第 226 轮：本地模拟充值成功后的同步推送：475 充值成功 → 478/1612 槽位迁移 → 479 折扣角标已用列表。
 *  帧序与客户端消费点对应（ShouChongDlg 的 -1/1/2 三态、TbcShouChongDlg 的 1612 分支）。 */
function rcPushRechargeOk(ctx: Ctx, p: PlayerRecord, giftId: number): void {
  const ok = apRechargeOkPush(giftId);
  // giftId=0 时 apRechargeOkPush 给出的 {intValue:0,strValue:''} 编码成 0 字节 ⇒ 客户端
  // dealRechargeOkMsg 直接读 e.intValue 抛 TypeError，所以空载荷一律不发。
  if (ok.ok && ok.payload.intValue > 0) ctx.send(475, ok.payload, 0, 0);
  const g = rcGiftRow(giftId);
  if (!g) return;
  const tbc = g.type === 38;
  if (!(tbc && !isHot())) {
    const st = rcStateOf(p.recharge);
    const slots = rcSlotsOf(st, giftId, tbc);
    for (let i = 0; i < slots.length; i++) {
      const push = apShouChongSlotPush(giftId, i, slots[i], tbc);
      if (!push.ok) continue;
      if (tbc) ctx.send(1612, push.payload, 0, 0);
      else ctx.send(478, push.payload, 0, 0);
    }
    const used = apRechargeGiftStatePush(rcUsedIds(rcStateOf(p.recharge)));
    // 479 的 handler 是 `0==t&&(rechargeGiftStatus=e.strs)`，没有 e 判空 ⇒ 空列表不能发（0 字节帧）。
    if (used.ok && used.payload.strs.length > 0) ctx.send(479, used.payload, 0, 0);
  }
}
/** 第 226 轮：登录 S2C_4 的首充三行三槽必须带玩家台账（否则重启后所有槽回到 -1，已买的又变未购）。 */
function rcLoginLedger(p: PlayerRecord): { slots: Record<string, number[]>; tbcSlots: Record<string, number[]> } {
  const st = rcStateOf(p.recharge);
  return { slots: (st.gifts ?? {}) as Record<string, number[]>, tbcSlots: (st.tbcGifts ?? {}) as Record<string, number[]> };
}
/** 第210轮：宝石支付通道。10002=绑金(p.money)、10004=金币(p.gold)，wallets 里已存在的数字 id 走钱包，
 *  其余（50001 宝石之尘、I0000001/I0000002/I0030108/I0030109 等）按背包 tempId 扣。
 *  不能用 grantFwItem：它对纯数字 id 只认 10002/10004/10201/10202，会把 50001 静默吞掉。 */
function bsCurrencyOf(p: PlayerRecord, id: string): number {
  if (id === '10002') return Number(p.money ?? 0);
  if (id === '10004') return Number(p.gold ?? 0);
  if (/^[0-9]+$/.test(id)) {
    const w = (p as any).wallets?.[id];
    if (typeof w === 'number') return w;
  }
  return -1;
}

function bsPushMoney(ctx: Ctx, p: PlayerRecord, id: string, value: number): void {
  if (id === '10002') pushAttrs(ctx, p.id, [{ key: 10001, value: String(value) }, { key: 10002, value: String(value) }], 0);
  else if (id === '10004') pushAttrs(ctx, p.id, [{ key: 10003, value: String(value) }, { key: 10004, value: String(value) }], 0);
  else pushAttrs(ctx, p.id, [{ key: Number(id), value: String(value) }], 0);
}

/** 先按 id 聚合全量校验，全部够才逐项扣；货币走 pushAttrs，道具走 consumeItems + pushItemStock。 */
function bsSpend(ctx: Ctx, p: PlayerRecord, costs: Array<{ tempId: string; count: number }> = []): boolean {
  const agg = new Map<string, number>();
  for (const c of costs) {
    const id = String(c?.tempId ?? '').trim();
    const n = Math.max(0, Math.trunc(Number(c?.count) || 0));
    if (!id || n <= 0) continue;
    agg.set(id, (agg.get(id) ?? 0) + n);
  }
  for (const [id, n] of agg) {
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) { if (cur < n) return false; }
    else if (countItem(p, id) < n) return false;
  }
  for (const [id, n] of agg) {
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) {
      const left = cur - n;
      if (id === '10002') p.money = left;
      else if (id === '10004') p.gold = left;
      else (p as any).wallets[id] = left;
      bsPushMoney(ctx, p, id, left);
    } else {
      consumeItems(p, [{ tempId: id, count: n }]);
      pushItemStock(ctx, p, id);
    }
  }
  return true;
}

function bsRefund(ctx: Ctx, p: PlayerRecord, refunds: Array<{ tempId: string; count: number }> = []): void {
  for (const c of refunds) {
    const id = String(c?.tempId ?? '').trim();
    const n = Math.max(0, Math.trunc(Number(c?.count) || 0));
    if (!id || n <= 0) continue;
    const cur = bsCurrencyOf(p, id);
    if (cur >= 0) {
      const left = cur + n;
      if (id === '10002') p.money = left;
      else if (id === '10004') p.gold = left;
      else (p as any).wallets[id] = left;
      bsPushMoney(ctx, p, id, left);
    } else pushBag0(ctx, id, n);
  }
}

function bsSnap(p: PlayerRecord): any { return p.baoshi ? JSON.parse(JSON.stringify(p.baoshi)) : undefined; }
function bsRestore(p: PlayerRecord, snap: any): void { p.baoshi = snap; }

// ── 第 241 轮：666/1666 鱼店购买真实化（F67 帧序：扣材料 S2C_10 增量 → 发奖 → world.save → ack → push 667/1667） ──
function fishShopBuy(d: any, ctx: Ctx, uuid: number, qingRen: boolean): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, qingRen ? 1666 : 666, -1, uuid);
  const id = qingRen ? 1666 : 666;
  const idRaw = d?.strValue;
  const qty = Math.max(1, Math.floor(Number(d?.intValue2 ?? 1) || 1));
  // 扣前快照：材料摞的 uuid -> 数量/槽位，扣完只发变化项（与 1054 hcSpend 同口径）
  const snap = new Map<string, Map<string, { count: number; bag: number; slot: number }>>();
  for (const tid of nyFishCostIds(idRaw, qingRen)) {
    const m = new Map<string, { count: number; bag: number; slot: number }>();
    for (const it of p.items) {
      if (it.tempId !== tid) continue;
      m.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
    }
    snap.set(tid, m);
  }
  const r = nyFishBuy(p, idRaw, qingRen, qty);
  if (!r.ok) {
    ctx.log('FISH ' + id + ' reject id=' + String(idRaw ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, id, -1, uuid);
  }
  // 1) 材料扣减增量：整摞消失进 delList、数量变化进 uptList
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
  for (const [tid, m] of snap) {
    for (const [u, s] of m) {
      const c = alive.get(u);
      if (c === undefined) delList.push({ uuid: u, tempId: tid, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
      else if (c !== s.count) uptList.push({ uuid: u, tempId: tid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
    }
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
  // 2) 产物：10002→money、10023→幻化币属性、其余 I/SC→背包（grantFwItem 全口径）
  for (const a of r.awards) grantFwItem(ctx, a.tempId, a.count);
  world.save();
  ackCode(ctx, id, 0, uuid);
  // 3) 无 resp 号：push 667/1667 让客户端刷新鱼店（复用已下发号，覆盖率零漂移）
  const payload = lzFishShopPayload(String(idRaw ?? ''), r.used); // 667/1667 同构 {intValue,strValue}
  ctx.send(qingRen ? 1667 : 667, payload, 0, 0);
  ctx.log('FISH ' + id + ' ok id=' + String(idRaw ?? '-') + ' qty=' + qty + ' used=' + r.used
    + ' cost=' + r.cost.map((c) => c.tempId + 'x' + c.count).join(',') + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
}

// ── 第 241 轮：908 愚人节兑换真实化 ──
function afExchangeBuyHandler(d: any, ctx: Ctx, uuid: number): void {
  if (!isHot()) return ackCode(ctx, 908, 0, uuid);
  const p = ctx.player;
  if (!p) return ackCode(ctx, 908, -1, uuid);
  const payId = afExchangeCoinId();
  // 扣前快照：支付币摞的 uuid -> 数量/槽位（1054 同口径，扣完只发变化项）
  const snap = new Map<string, { count: number; bag: number; slot: number }>();
  for (const it of p.items) {
    if (it.tempId !== payId) continue;
    snap.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
  }
  const r = afExchangeBuy(p, d?.strValue, d?.intValue); // 客户端只发 {intValue:数量, strValue:id}
  if (!r.ok) {
    ctx.log('APRIL 908 reject id=' + String(d?.strValue ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, 908, -1, uuid);
  }
  // 1) 支付币扣减增量：整摞消失进 delList、数量变化进 uptList
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
  for (const [u, s] of snap) {
    const c = alive.get(u);
    if (c === undefined) delList.push({ uuid: u, tempId: payId, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
    else if (c !== s.count) uptList.push({ uuid: u, tempId: payId, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
  // 2) 产物发放：10002→money、10023→幻化币属性、10001/10004→对应钱包，其余 I/SC→背包
  for (const a of r.awards) {
    if (a.tempId === '10023') {
      p.huanCoin = (p.huanCoin ?? 0) + a.count;
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin) }], 0);
    } else {
      grantFwItem(ctx, a.tempId, a.count);
    }
  }
  world.save();
  ackCode(ctx, 908, 0, uuid);
  ctx.log('APRIL 908 ok id=' + String(d?.strValue ?? '-') + ' cost=' + r.cost + ' pay=' + payId
    + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(',') + ' used=' + r.used);
}


// ── 第 242 轮：673/676 元旦/新春领取真实化（扣费由 nyClaim 完成，这里补快照扣减增量 + 发奖 + 落盘）──
function nyClaimReward(d: any, ctx: Ctx, uuid: number, qingRen: boolean): void {
  const id = qingRen ? 676 : 673;
  const p = ctx.player;
  if (!p) return ackCode(ctx, id, -1, uuid);
  const kind = Number(d?.intValue ?? 1);
  const coin = nyCoinId(qingRen);
  // 扣前快照：活动币摞 uuid -> 数量/槽位（1054/fishShopBuy 同口径，扣完只发变化项）
  const snap = new Map<string, { count: number; bag: number; slot: number }>();
  for (const it of p.items) {
    if (it.tempId !== coin) continue;
    snap.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
  }
  const beforeMoney = p.money ?? 0;
  const beforeGold = p.gold ?? 0;
  const r = nyClaim(p, kind, qingRen, d?.strValue, d?.intValue2);
  if (!r.ok) {
    ctx.log('NEWYEAR ' + id + ' reject kind=' + kind + ' id=' + String(d?.strValue ?? '-') + ' reason=' + r.reason);
    return ackCode(ctx, id, -1, uuid);
  }
  // 1) 活动币扣减增量：整摞消失进 delList、数量变化进 uptList
  const delList: Array<Record<string, unknown>> = [];
  const uptList: Array<Record<string, unknown>> = [];
  const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
  for (const [u, s] of snap) {
    const c = alive.get(u);
    if (c === undefined) delList.push({ uuid: u, tempId: coin, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
    else if (c !== s.count) uptList.push({ uuid: u, tempId: coin, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
  }
  if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
  // 2) 产物发放：10002→money、10003/10004→gold、10023→幻化币、10201/10202→wallets、其余 I/SC→背包
  for (const a of r.awards ?? []) {
    if (a.tempId === '10003') { p.gold = (p.gold ?? 0) + a.count; }
    else if (a.tempId === '10023') {
      p.huanCoin = (p.huanCoin ?? 0) + a.count;
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin) }], 0);
    } else {
      grantFwItem(ctx, a.tempId, a.count);
    }
  }
  // 3) 货币变化补推送（nyClaim 直接改 p.money/p.gold，需显式推让 HUD 刷新）
  if ((p.money ?? 0) !== beforeMoney) pushMoneyAll(ctx, p, 0);
  if ((p.gold ?? 0) !== beforeGold) pushGoldAll(ctx, p, 0);
  world.save();
  ctx.send(id, { it: r.used }, 0, uuid);
  ctx.log('NEWYEAR ' + id + ' ok kind=' + kind + ' id=' + String(d?.strValue ?? '-') + ' used=' + r.used
    + ' awards=' + (r.awards ?? []).map((a) => a.tempId + 'x' + a.count).join(','));
}

const handlers: Record<number, Handler> = {
  // ---- 聊天（CHANNEL_TAG: 0 当前/1 世界/2 分组/3 公会/4 私聊/5 全部/6 市场）----
  // C2S_351 LiaotianReq 用 sendMsgCallBack，必须回显 uuid；世界频道广播给所有在线连接。
  351: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.type ?? 1);
    const msg = String(d?.msg ?? '');
    if (!msg) return ctx.send(20, { errorNum: -1, param: ['消息为空'] }, 0, uuid);
    const targetId = String(d?.playerId ?? '');
    const body: Record<string, unknown> = {
      type,
      idx: Number(d?.idx ?? 0),
      status: 0,
      time: String(Date.now()),
      msg,
      senderGm: p.gm ?? 0,
      senderVip: 0,
      senderLv: p.lv,
      senderVoc: p.vocation,
      senderSex: p.sex,
      senderId: p.id,
      senderName: p.name,
      senderSvr: '1',
      targetId,
      targetName: String(d?.name ?? ''),
      senderTouxiang: '',
    };
    // 热更表（1.0.482）LiaotianRes 新增字段：客户端 ChatManager.parsePrivate
    // 读 senderPid / pfLv 调 P.getPlatLogoName，senderRace 供头像与种族展示。
    // 这些都是本地拟合值，不是官方平台数据（见 docs/chat-routing-m4.md 诚实边界）。
    // OLD 表路径不加任何字段，逐字节保持旧行为。
    if (isHot()) {
      Object.assign(body, {
        senderPid: String(p.accountId || 'local'),
        senderRace: Number(p.race ?? 0),
        pfLv: 1,
        senderJunXian: '',
        targetJunXian: '',
        senderTouXiangKuang: '',
        gmFlag: 0,
      });
    }
    ctx.log('CHAT type=' + type + ' ' + p.name + ': ' + msg);
    // 第 228 轮：把**真实广播出去的**这一条记进历史环（帮派按 guildId 分桶、世界单桶），
    // 供 264/356 回真实历史；没有历史时那两个 handler 回 code=-1，不再伪造系统欢迎语。
    {
      const hk = chatHistKeyOf(type, String(p.guild?.id ?? ''));
      if (hk) chatHistPush(hk, body);
    }
    for (const c of chatRecipients(ctx, liveCtxs, type, targetId)) {
      c.send(352, body, 0, c === ctx ? uuid : 0);
    }
    // 第 132 轮：私聊还要落「双向台账」，并给在线的收件人推 S2C_361（私聊会话增量）。
    // 客户端 ChatManager._handlePrivateChatData 只读单条 liaotianInfo + playerInfo（发件人快照），
    // 收到后把消息塞进 privateChatMap 并亮红点；历史靠 C2S_360 回放。
    if (type === CHAT.PRIVATE && targetId) {
      const target = world.byId(targetId);
      if (target && target.id !== p.id) {
        const m = { from: p.id, msg, time: ltNowSec(), status: 0 };
        ltAppend(p, target, m, false);
        ltAppend(target, p, m, true);
        world.save();
        // 361 只在热更表存在（旧表没有 357-363），旧表下只记账不推送。
        if (isHot()) {
          const senderView = viewPlayerOf(p);
          for (const c of liveCtxs) {
            if (!c.player || c.player.id !== target.id) continue;
            c.send(361, ltPushPayload(senderView, m), 0, 0);
          }
          ctx.log(`LIAOTIAN 361 push to ${target.name} from ${p.name}`);
        }
      }
    }
  },
  // ---- 第 132 轮：私聊 Liaotian 族（server/src/liaotian.ts）----
  // C2S_359（空包）→ LiaotianPlayerListRes：私聊可选人列表。
  // 客户端 ChatManager 初始化时用 sendMsgCallBack 拉一次，所以必须回显 uuid；
  // read=0 表示有未读（聊天下方私聊页签的红点），onLine=0 只是把名字画灰（离线也能翻历史）。
  359: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(359, uuid);
    const online = new Set<string>();
    for (const c of liveCtxs) if (c.player) online.add(c.player.id);
    const body = ltListPayload(p, world.allPlayers(), online);
    // OLD 表（proto/msgmap.json）里 357-363 整段都不存在，下发 359 会因为「没有 resp 类型」编码失败，
    // 所以旧表只回空 ack（旧客户端本来也没有私聊列表的消费者）。
    if (!isHot()) return ctx.ack(359, uuid);
    ctx.send(359, body, 0, uuid);
    ctx.log(`LIAOTIAN 359 list n=${body.LiaotianPlayerList.length} online=${online.size}`);
  },
  // C2S_360 Str2Msg{strValue:对方 id, strValue2:对方 serverId} → PlayerLiaotianRes 历史。
  // 客户端 _storePrivateMsg 只读 liaotianInfoList（逐条 Int3Str3Msg）+ playerInfo，
  // 时间单位是**秒**（formatChatTime 里是 new Date(1e3*e)）。
  360: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(360, uuid);
    const peerId = String(d?.strValue ?? '').trim();
    if (!peerId) return ctx.send(20, { errorNum: -1, param: ['缺少对方 id'] }, 0, uuid);
    const peer = world.byId(peerId);
    if (!peer && !ltThreadOf(p, peerId)) return ctx.send(20, { errorNum: -1, param: ['对方不存在'] }, 0, uuid);
    const body = ltResPayload(p, peer, peerId);
    ltMarkRead(p, peerId);
    world.save();
    if (!isHot()) return ctx.ack(360, uuid);
    if (!body.liaotianInfoList.length) {
      // 客户端 ChatManager._storePrivateMsg 里是 `const t=e.liaotianInfoList; t.length`，
      // 没有空值保护：空 repeated 在 protobufjs defaults:false 下解成 undefined，会直接 TypeError。
      // 所以「还没有历史」时回 code=-1 空包——客户端 _handlePlayerChatData 的 if(0!=e)return 正好跳过，
      // 用户看到的就是空会话（符合预期），也不会崩。
      ctx.log(`LIAOTIAN 360 history peer=${peerId} empty -> code -1`);
      return ctx.send(360, null, -1, uuid);
    }
    ctx.send(360, body, 0, uuid);
    // 第 189 轮 Batch-A3：S2C_379 HaoYouLiaoTianLog —— 好友会话的同一份历史。
    // ChatManager._handleFriendChatHistroy 用 getFriendById(t.playerId) 查好友，非好友会直接
    // 读 undefined.name 崩，所以只在好友关系下补发；time 必须是秒（客户端 new Date(1e3*t)）。
    if (friendIds(p).includes(peerId)) {
      const th = ltThreadOf(p, peerId);
      const rows = (th?.msgs ?? []).filter((m) => m.from && m.msg && Number(m.time) > 0);
      if (rows.length) ctx.send(379, ssFriendChatHistory(peerId, rows), 0, 0);
    }
    ctx.log(`LIAOTIAN 360 history peer=${peerId} n=${body.liaotianInfoList.length}`);
  },
  // C2S_363 Str2Msg{strValue:对方 id}：删除与某人的私聊会话。
  // 热更表里 363 没有 resp 类型，只能回空 ack；客户端 sendMsgCallBack 只判 code，成功后自己重发 359。
  363: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(363, uuid);
    const peerId = String(d?.strValue ?? '').trim();
    const ok = ltDelete(p, peerId);
    if (ok) world.save();
    ctx.ack(363, uuid);
    ctx.log(`LIAOTIAN 363 delete peer=${peerId} ok=${ok}`);
  },
  // C2S_356（空包）：登录后的世界频道历史（原「离线推送队列」）。
  // 第 228 轮去伪造：原来这里硬编码一条 senderId:'sys' 的「欢迎回来，…世界频道已开启。」，
  // 客户端 ChatManager 会把它当真消息 addChatMsg 写进玩家聊天历史 —— 那是凭空生成的内容（R5）。
  // 现在只回本进程真实发生过的世界频道消息；一条都没有时回 code=-1 空帧，
  // 客户端 `sendMsgCallBack(C2S_356,null,(e,t)=>{if(0==t){…}})` 在 code!=0 时整段跳过，
  // 也不能回 code=0+0 字节（body=null 会让 t.pushMessage 解引用崩）。
  356: (_d, ctx, uuid) => {
    const rows = chatHistRows('world');
    if (!rows.length) return ackCode(ctx, 356, -1, uuid);
    ctx.send(356, { pushMessage: rows }, 0, uuid);
  },

  // ---- 帮派（server/src/guild.ts）----
  // 第 71 轮：232 申请/取消入会、253 公会列表发现（共享 registry）
  232: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(232, uuid);
    const gid = String(d?.strValue ?? '');
    const apply = Number(d?.intValue ?? 0) === 1;
    const g = findGuild(gid);
    if (!g) return ctx.ack(232, uuid);
    if (apply) applyToGuild(g, p); else cancelApply(g, p.id);
    world.save();
    ctx.ack(232, uuid);
    broadcastGuildState(gid, ctx);
    ctx.log(`GUILD ${apply ? 'APPLY' : 'CANCEL'} ${p.name} -> ${gid}`);
  },
  // 253 IntStrMsg{intValue:autoOnly, strValue:名字} → BangPaiListResp{list}
  253: (d, ctx, uuid) => {
    const body = guildListBody(allGuilds(), String(d?.strValue ?? ''), Number(d?.intValue ?? 0) === 1);
    ctx.send(253, body, 0, uuid);
    ctx.log(`GUILD LIST n=${body.list.length} filter=${String(d?.strValue ?? '')}`);
  },
  // 233 帮派信息
  233: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    ctx.send(233, guildInfoPayload(p), 0, uuid);
    ctx.log(`GUILD INFO ${p.guild ? p.guild.name : '(无帮派)'}`);
  },
  // 237 Str2Msg：没帮派时是「创建」（strValue=帮派名, strValue2=公告）；
  //     已有帮派时 GuildInfoView.onSave 发的是「改公告」（strValue=公告, strValue2=guildId）
  237: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const a = String(d?.strValue ?? '');
    const b = String(d?.strValue2 ?? '');
    if (p.guild) {
      p.guild.notice = a;
      addGuildLog(p.guild, 'bangpai_126', `${p.name}`);
      world.save();
      ctx.send(233, guildInfoPayload(p), 0, uuid);
      ctx.send(234, { otherCount: 0, lv: p.guild.lv, info: p.guild.notice, money: String(p.guild.money) }, 0, 0);
      ctx.log(`GUILD NOTICE ${a}`);
      broadcastGuildState(p.guild.id, ctx);
      return;
    }
    p.guild = newGuild(p, a, b);
    registerGuild(p.guild);
    world.save();
    ctx.send(233, guildInfoPayload(p), 0, uuid);
    ctx.send(234, { otherCount: 0, lv: p.guild.lv, info: p.guild.notice, money: String(p.guild.money) }, 0, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }] }, 0, 0);
    ctx.log(`GUILD CREATE ${p.guild.name} id=${p.guild.id}`);
  },
  // 240 成员列表（intValue = 贡献类型，0 周 / 1 总，客户端自己按类型读 weekCount/allCount）
  240: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const g = p.guild;
    const list = g ? g.members.map(memberBuilder) : [];
    ctx.send(240, {
      time: String(Math.floor(Date.now() / 1000)),
      list,
      Information: [],
    }, 0, uuid);
    ctx.log(`GUILD MEMBERS n=${list.length} type=${Number(d?.intValue ?? 0)}`);
  },
  // 250 申请列表（第 221 轮：列表为空时整帧不发——空 repeated 编码 0 字节 ⇒ 客户端 body=null，
  // dealMsg_250 的 0==t 分支里 e.list 会抛 TypeError；空列表由 S2C_233 的 list 字段承载，那里 0 字节字段解码为 []）
  250: (_d, ctx, _uuid) => {
    const list = ctx.player?.guild?.applies ?? [];
    if (!list.length) { ctx.log('GUILD APPLY LIST empty (no frame)'); return; }
    ctx.send(250, { list }, 0, _uuid);
  },
  // 251 IntStrs{id:0 同意 / 1 拒绝, strs:[申请者id]}
  251: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const ids = Array.isArray(d?.strs) ? d.strs.map(String) : [];
    const approve = Number(d?.id ?? 0) === 0;
    g.applies = (g.applies ?? []).filter((a) => !ids.includes(a.id));
    const approved: string[] = [];
    if (approve) {
      for (const id of ids) {
        const real = world.byId(id);
        if (real && !real.guild) {
          // 真玩家：把 world 里的 PlayerRecord.guild 指向 canon，另一条连接立即共享
          approveIntoGuild(g, real);
          addGuildLog(g, 'bangpai_126', real.name);
          approved.push(id);
        } else {
          // 第 221 轮：查不到真玩家（离线 / 伪造 id）一律不建占位成员——原 DEMO_APPLY 分支会写脏台账
          ctx.log(`GUILD APPLY skip id=${id} (no real player)`);
        }
      }
    }
    world.save();
    // 251 无响应类型（msgmap resp=None），旧 ctx.send 会被 encodeResp 抛错吞掉 → 改 ack 回 uuid 触发回调
    ctx.ack(251, uuid);
    // 第 189 轮 Batch-A3：审批结果三帧。242 = 公会岗位/申请信号（GuildManager 收到后重拉 250），
    // 252 = 入会结果弹窗（IntStrMsg：intValue=1 通过 / 0 拒绝，strValue=拒绝理由），
    // 236 = 被通过者的职位变更（MemberInfoChangeResp，rank 4 = 普通成员，客户端 >3 判普通）。
    ctx.send(242, ssGuildPostSignal(1), 0, 0);
    ctx.send(252, ssGuildJoinResult(approve, approve ? '' : '会长拒绝了你的申请'), 0, 0);
    if (approve) {
      const nmOf = (id: string) => String(world.byId(id)?.name ?? id);
      for (const id of approved) {
        ctx.send(236, ssMemberRankChange(id, 4), 0, 0);
        // 353 电视广播：MsgData 29 =「<player{p0}>通过了<player{p1}>的入会申请」，两个参数正好是审批人与申请人
        ctx.send(353, ssTvBroadcast(29, [p.name, nmOf(id)]), 0, 0);
      }
    }
    if (g.applies.length) ctx.send(250, { list: g.applies }, 0, 0);
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD APPLY ${approve ? 'agree' : 'refuse'} n=${ids.length} members=${g.members.length}`);
  },
  // 249 Int2Msg{it1:auto, it2:limitLv} 入会设置
  249: (d, ctx, uuid) => {
    const g = ctx.player?.guild;
    if (!g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    g.auto = Number(d?.it1 ?? 0);
    g.limitLv = Number(d?.it2 ?? 10);
    world.save();
    ctx.send(249, { it1: g.auto, it2: g.limitLv }, 0, uuid);
    ctx.log(`GUILD SET auto=${g.auto} limitLv=${g.limitLv}`);
  },
  // 239 IntMsg{it:10002 绑金 / 10004 绑钻} 捐献
  // r318 Stage 2a（r290 §5 P0-3）：数值/每日次数/资金上限全部改由 Familydonateitem + FamilyConstData.maxMoney 驱动，
  //   写死的 DONATE_COST{1000,100} / DONATE_CONTRIB{100,200} 与「无每日次数、无资金上限」已删。
  //   顺手修掉 P1-10：客户端 GuildJuanXianUI 按表显示「捐 500 / +50」，此前服务端扣 1000 / 给 100。
  //   TH008（公会捐献 1 次）在这里推进 —— 与 P0-3 同一条链路，一起验。
  239: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const r = guildDonate(p, d?.it, Date.now());
    if (!r.ok) {
      const why = r.reason === 'day-limit' ? '今日捐献次数已用完' : r.reason === 'currency' ? '货币不足' : '参数错误';
      ctx.log(`GUILD 239 reject reason=${r.reason} used=${r.used ?? '-'}/${r.limit ?? '-'} player=${p.name}`);
      return ctx.send(20, { errorNum: -1, param: [why] }, 0, uuid);
    }
    const row = r.row!;
    addGuildLog(g, 'bangpai_e170', `${p.name},${row.count},${row.type},${g.money}`);
    // r318 Stage 2a：TH008 日常进度（Familydonateitem 捐献成功 = 1 次）
    dailyPush(ctx, 'donate');
    world.save();
    ctx.ack(239, uuid);
    ctx.send(234, { otherCount: 0, lv: g.lv, info: g.notice, money: String(g.money) }, 0, 0);
    ctx.send(11, {
      id: p.id,
      attrs: [{ key: 20002, value: g.id }, { key: 20003, value: g.name }, { key: 20001, value: String(r.gongXian ?? 0) }, { key: ATT.money, value: String(p.money) }, { key: ATT.gold, value: String(p.gold) }],
    }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD DONATE ${row.type} cost=${row.count} contribute=${row.contribute} money=${p.money} gold=${p.gold} guildMoney=${g.money} used=${r.used}/${r.limit}`);
  },
  // 第 186 轮：238（无包体）帮派升级 —— 扣帮派资金（FamilyUpLv.cost）、lv+1，成功后回 IntStrMsg{intValue:1, strValue:新资金}
  // 并给同帮在线成员各推一帧 238（客户端 GuildInfoView / GuildUpLvUI 的 refreshLv 只认 code=0 且 intValue==1）。
  238: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p || !p.guild) return ackCode(ctx, 238, -1, uuid);
    const r = guildUpLv(p);
    if (!r.ok) {
      ackCode(ctx, 238, -1, uuid);
      ctx.log('GUILD 238 up-lv reject reason=' + String(r.reason ?? '') + ' lv=' + String(p.guild.lv) + ' money=' + String(p.guild.money));
      return;
    }
    world.save();
    const body = { intValue: 1, strValue: String(r.money ?? 0) };
    ctx.send(238, body, 0, uuid);
    for (const c of guildPeers(liveCtxs, p.guild.id, [ctx])) c.push(238, body, 0, 0);
    ctx.log('GUILD 238 up-lv lv=' + String(r.lv) + ' money=' + String(r.money));
  },
  // 258 捐献日志 JuanxianResp{money, count[Int2Msg], list[Int2StrMsg]}
  258: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!g) return ctx.send(258, { money: '0', count: [{ it1: 10002, it2: 0 }, { it1: 10004, it2: 0 }], list: [{ strValue: p?.name ?? '冒险者', intValue: 0, intValue2: 10002 }] }, 0, uuid);
    const don = g.donate ?? { money: 0, gold: 0 };
    // r318 Stage 2a：剩余次数 = Familydonateitem.everyCount - 当日已捐（此前写死 MAX=5，与表的 10/8 不符）
    const day = donateDayOf(g, Date.now());
    const left = (type: number) => {
      const row = donateRowOf(type);
      if (!row) return 0;
      const used = Number(day.counts[String(row.id)] ?? 0);
      return Math.max(0, row.everyCount - used);
    };
    ctx.send(258, {
      money: String(g.money),
      count: [{ it1: 10002, it2: left(10002) }, { it1: 10004, it2: left(10004) }],
      list: [{ strValue: p?.name ?? '冒险者', intValue: don.money * 1000, intValue2: 10002 }],
    }, 0, uuid);
    ctx.log(`GUILD DONATE LOG money=${don.money} gold=${don.gold} left=${left(10002)}/${left(10004)}`);
  },
  // 259 捐献排行 Str2MsgList{list:[{strValue:名字, strValue2:贡献}]}
  259: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const list = g
      ? g.members.map((m) => ({ strValue: m.name, strValue2: String(m.tatalContributor) }))
      : [{ strValue: p?.name ?? '冒险者', strValue2: '0' }];
    ctx.send(259, { list: list.length ? list : [{ strValue: '冒险者', strValue2: '0' }] }, 0, uuid);
  },
  // 263 IntMsg{it:0 全部} 帮派动态 GuildLogInfo{list[GuildLog]}
  263: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const list = (g?.log ?? []).slice(0, 30);
    ctx.send(263, { list: list.length ? list : [{ eventId: 'bangpai_126', eventParam: `${Date.now()}`.slice(0, 13) + ',帮派已创建' }] }, 0, uuid);
    ctx.log(`GUILD LOG n=${list.length}`);
  },
  // 248 退出帮派（无响应体，成功后推 233 + 属性清空）
  248: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p?.guild) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const g = p.guild;
    const gid = g.id;
    const name = g.name;
    const empty = quitGuild(g, p);
    if (empty) dropGuild(gid);
    world.save();
    if (!empty) broadcastGuildState(gid, ctx);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: '' }, { key: 20003, value: '' }] }, 0, 0);
    ctx.log(`GUILD QUIT ${name} empty=${empty}`);
  },
  // 264 推送消息（与 356 共用形状，客户端登录后拉取，空 repeated 会编码 0 字节）
  // 264 帮派频道历史（客户端 ChatManager 进游戏且 hasGuild 时发 C2S_264，guild 变化时也发）。
  // 第 228 轮去伪造：原实现硬编码一条 senderId:'sys' 的「欢迎回来，帮派频道已开启。」，
  // 会被 _handleGuildChatHistroy 当真消息写进玩家聊天历史。现在只回本进程真实发生过的该帮派消息，
  // 没有就回 code=-1（客户端回调 if(0==e) 直接跳过）。
  264: (_d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(p?.guild?.id ?? '');
    const rows = gid ? chatHistRows('guild:' + gid) : [];
    if (!rows.length) return ackCode(ctx, 264, -1, uuid);
    ctx.send(264, { pushMessage: rows }, 0, uuid);
  },
  // 265 入会申请/邀请列表 Str2MsgList{list:[{strValue:id, strValue2:name}]}
  265: (_d, ctx, uuid) => {
    const p = ctx.player;
    // 第 189 轮 Batch-A3：S2C_255 BangPaiListResp「邀请我入会的帮派列表」。
    // GuildInviteListDlg 只从这里取数据（同意时回 C2S_254{intValue:1,strValue:id}），
    // 而邀请记录挂在公会对象上（guild.ts:48 的 g.invites 存被邀请人 id），故扫全量公会。
    // 没有邀请时不发：空 repeated 在 defaults:false 下解成 undefined，客户端遍历直接崩。
    if (p) {
      try {
        const inv = ssGuildInvitesOf(p.id, allGuilds());
        if (inv.list.length) ctx.send(255, inv, 0, uuid);
      } catch (e) {
        ctx.log('GUILD 255 fail ' + String(e));
      }
    }
    // 客户端 respProtoMap 里没有 265，任何载荷都解不出来；回 ack 让回调结束即可
    ctx.ack(265, uuid);
  },
  // 266 帮派技能：OLD IntStrMsgList{list:[IntStrMsg{intValue,strValue}]}；
  // HOT 1.0.482 BattlefrontTeam{partnerIds:[Int2StrMsg{strValue,intValue,intValue2}]}。
  // GuildSkillsViewUI.onShowSkillInfo / GuildManager.onGetSkillRed 都读 t.partnerIds，
  // 以 strValue 作技能 id、intValue 作等级、intValue2 作品阶；默认 OLD 路径逐字节不变。
  266: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const sk = g?.skills ?? {};
    const gr = g?.skillGrades ?? {};
    const list = Object.entries(sk).map(([id, lv]) => ({ intValue: lv, strValue: id }));
    const rows = list.length ? list : [{ intValue: 0, strValue: '1' }];
    // 第 189 轮 Batch-B5：intValue2 是技能品阶（283 升阶写 g.skillGrades），客户端存进 listGrade；
    // 恒发 0 会让升阶后重开面板又显示 0 阶。
    ctx.send(266, isHot()
      ? { partnerIds: rows.map((r) => ({ strValue: r.strValue, intValue: r.intValue, intValue2: Number(gr[r.strValue] ?? 0) || 0 })) }
      : { list: rows }, 0, uuid);
    ctx.log(`GUILD SKILLS n=${list.length}`);
  },
  // 267 一键申请入会（无响应体，GuildListView.autoGo）
  267: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (p && !p.guild) {
      const g = allGuilds().find((x) => (x.auto ?? 1) === 1 && !x.members.some((m) => m.id === p.id));
      if (g && applyToGuild(g, p)) {
        world.save();
        broadcastGuildState(g.id, ctx);
      }
    }
    ctx.ack(267, uuid);
    ctx.log('GUILD AUTO APPLY');
  },
  // 268 帮派仓库存取 MoveEquipReq{Id:装备uuid, type:0 存入 / 1 取出}
  268: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    g.store ??= [];
    const id = String(d?.Id ?? '');
    const type = Number(d?.type ?? 0);
    if (type === 0) {
      const it = p.items.find((x) => x.uuid === id);
      if (!it) return ctx.send(20, { errorNum: -1, param: ['背包里没有这件装备'] }, 0, uuid);
      p.items = p.items.filter((x) => x.uuid !== id);
      g.store.push({ ...it, bag: 8, slot: g.store.length });
      world.save();
      ctx.send(268, { Id: id, type }, 0, uuid);
      ctx.send(10, { addList: [], delList: [{ uuid: id, currIndexX: 0, currIndexY: it.slot ?? 0 }], uptList: [], operate: 1 }, 0, 0);
      ctx.log(`GUILD STORE IN ${it.tempId} n=${g.store.length}`);
    } else {
      const it = g.store.find((x) => x.uuid === id);
      if (!it) return ctx.send(20, { errorNum: -1, param: ['仓库里没有这件装备'] }, 0, uuid);
      g.store = g.store.filter((x) => x.uuid !== id);
      const slot = firstFreeSlot(p.items, 0);
      p.items.push({ ...it, bag: 0, slot });
      world.save();
      ctx.send(268, { Id: id, type }, 0, uuid);
      ctx.send(10, {
        addList: [{ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: 0, currIndexY: slot, isBind: 1 }],
        delList: [], uptList: [], operate: 1,
      }, 0, 0);
      ctx.log(`GUILD STORE OUT ${it.tempId} n=${g.store.length}`);
    }
    ctx.send(270, { weidu: 0, items: g.store.map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i })) }, 0, 0);
  },
  // 269 摧毁装备 IdMsg{str:uuid}
  269: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return;
    const g = p.guild;
    const src = g?.store?.find((x) => x.uuid === id) ? 'store' : 'bag';
    const it = src === 'store' ? g!.store!.find((x) => x.uuid === id) : p.items.find((x) => x.uuid === id);
    if (!it) return ctx.send(20, { errorNum: -1, param: ['物品不存在'] }, 0, uuid);
    if (src === 'store') g!.store = g!.store!.filter((x) => x.uuid !== id);
    else p.items = p.items.filter((x) => x.uuid !== id);
    world.save();
    ctx.ack(269, uuid);
    ctx.send(10, { addList: [], delList: [{ uuid: id, currIndexX: src === 'store' ? 0 : 0, currIndexY: it.slot ?? 0 }], uptList: [], operate: 1 }, 0, 0);
    ctx.log(`DESTROY ${it.tempId} from ${src}`);
  },
  // 270 帮派仓库列表 ItemsResp{weidu, items[]}
  270: (_d, ctx, uuid) => {
    const g = ctx.player?.guild;
    const items = (g?.store ?? []).map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i }));
    ctx.send(270, { weidu: 0, items }, 0, uuid);
    ctx.log(`GUILD STORE LIST n=${items.length}`);
  },
  // 271 召唤帮派 Boss IntStrMsg{intValue:1 帮派资金 / 0 绑钻, strValue:mapId}
  //     第 257 轮：从纯回显改成真扣费 + 真状态（见 server/src/guildboss.ts 头部诚实边界）。
  //     成功推 274 让客户端重画列表；失败只回 code=-1 并记 reason（客户端只判 code）。
  271: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 271, -1, uuid);
    // kind 必须先归一：guildboss.gbSummon 里 `intOf(payKind,0)===1 ? 1 : 0`，若这里用原始值判分支，
    // 客户端传 intValue=2 就会「扣绑钻却推 233（帮派资金）」。
    const kind = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const r = gbSummon(p, kind, d?.strValue);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 271 reject ${r.reason} map=${String(d?.strValue ?? '-')} pay=${kind}`);
      return ackCode(ctx, 271, -1, uuid);
    }
    world.save();
    if ((r.cost ?? 0) > 0) {
      // 帮派资金走 231/283 的 S2C_233 口径；绑钻是玩家货币，走 10003/10004（CURRENCY_KEYS ⇒ S2C_15）
      if (kind === 1) ctx.send(233, guildInfoPayload(p), 0, 0);
      else pushAttrs(ctx, p.id, [{ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) }], 0);
    }
    ctx.send(271, { intValue: kind, strValue: r.id ?? '' }, 0, uuid);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 271 summon ${r.id} pay=${kind} cost=${r.cost ?? 0} money=${p.guild?.money ?? 0} gold=${p.gold}`);
  },
  // 272 开帮派宝箱 IdMsg{str:mapId}
  //     第 257 轮：从「回显一张刷新帧」改成真扣帮派资金 + 真发 box 阶梯奖励
  //     （GuildBossData.box 第 n 项的 cost 从 guild.money 扣，itemId 入包，最多 maxChest 个）。
  272: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 272, -1, uuid);
    const r = gbBox(p, d?.str);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 272 reject ${r.reason} map=${String(d?.str ?? '-')} need=${r.cost ?? 0} money=${p.guild?.money ?? 0}`);
      return ackCode(ctx, 272, -1, uuid);
    }
    if (r.boxItem) grantFwItem(ctx, r.boxItem, 1);
    world.save();
    ctx.send(272, { str: r.id ?? '' }, 0, uuid);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 272 box ${r.id} cost=${r.cost ?? 0} item=${r.boxItem ?? '-'} money=${p.guild?.money ?? 0}`);
  },
  // ===== 第 189 轮 Batch-B5：建会 / 接受邀请 / 技能升级 / 仓库一键取回 / 技能升阶 =====
  // 231 IdMsg{str:帮派名}：建会。两表 req 都有、resp 都没有 → 只 ack（客户端 code==0 后自己再发 233）。
  // 门槛取 FamilyConstData：createLv(等级) / createCost(非绑钻石，走 p.gold=10003) / rollFreeCount(名字字数)。
  231: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 231, -1, uuid);
    if (p.guild) return ackCode(ctx, 231, -1, uuid);
    const gate = gsCreateGate(p.lv, p.gold ?? 0);
    const nm = gsNameCheck(String(d?.str ?? ''), gate.maxChars);
    if (!nm.ok) { ctx.log('GUILD CREATE reject name ' + nm.reason); return ackCode(ctx, 231, -1, uuid); }
    if (!gate.ok) { ctx.log('GUILD CREATE reject gate ' + gate.reason + ' lv=' + p.lv + ' gold=' + (p.gold ?? 0)); return ackCode(ctx, 231, -1, uuid); }
    if (allGuilds().some((g) => g.name === nm.name)) { ctx.log('GUILD CREATE reject dup ' + nm.name); return ackCode(ctx, 231, -1, uuid); }
    p.gold = Math.max(0, (p.gold ?? 0) - gate.cost);
    p.guild = newGuild(p, nm.name, '');
    p.guild.skills = {};
    p.guild.skillGrades = {};
    const me0 = p.guild.members.find((m) => m.id === p.id);
    if (me0) me0.gongXian = 0;
    registerGuild(p.guild);
    world.save();
    ackCode(ctx, 231, 0, uuid);
    pushGoldAll(ctx, p, 0);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }, { key: 20001, value: '0' }] }, 0, 0);
    addGuildLog(p.guild, 'bangpai_126', p.name);
    ctx.log('GUILD CREATE ' + p.guild.name + ' id=' + p.guild.id + ' cost=' + gate.cost);
  },
  // 254 IntStrMsg{intValue:1 同意 / 0 拒绝, strValue:帮派 id}：两表 resp 都没有 → 只 ack。
  254: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 254, -1, uuid);
    const gid = String(d?.strValue ?? '');
    const act = gsInviteAnswer(d?.intValue);
    if (!act || !gid) return ackCode(ctx, 254, -1, uuid);
    const g = allGuilds().find((x) => x.id === gid);
    if (!g || !(g.invites ?? []).some((iv) => iv.id === p.id)) {
      ctx.log('GUILD INVITE ANSWER reject ' + gid + ' ' + String(act) + ' (无邀请)');
      return ackCode(ctx, 254, -1, uuid);
    }
    g.invites = (g.invites ?? []).filter((iv) => iv.id !== p.id);
    if (act === 'reject') {
      world.save();
      ctx.log('GUILD INVITE ANSWER reject ' + g.name);
      return ackCode(ctx, 254, 0, uuid);
    }
    if (p.guild) return ackCode(ctx, 254, -1, uuid);
    approveIntoGuild(g, p);
    p.guild.skills ??= {};
    p.guild.skillGrades ??= {};
    const me1 = p.guild.members.find((m) => m.id === p.id);
    if (me1 && me1.gongXian === undefined) me1.gongXian = 0;
    world.save();
    ackCode(ctx, 254, 0, uuid);
    ctx.send(11, { id: p.id, attrs: [{ key: 20002, value: p.guild.id }, { key: 20003, value: p.guild.name }, { key: 20001, value: String(me1?.gongXian ?? 0) }] }, 0, 0);
    ctx.send(233, guildInfoPayload(p), 0, 0);
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: p.guild.members.map(memberBuilder), Information: [] }, 0, 0);
    addGuildLog(p.guild, 'bangpai_e169', p.name);
    broadcastGuildState(p.guild.id, ctx);
    ctx.log('GUILD INVITE ANSWER accept ' + p.guild.name + ' by ' + p.name);
  },
  // 262 IdMsg{str:技能 id} → IntStrMsg{strValue:技能 id, intValue:新等级}。
  // 花费取 FamilySkillCfg「当前等级那一行」：costContribute 扣可用贡献（20001），costItem 扣道具。
  262: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 262, -1, uuid);
    const sid = String(d?.str ?? '');
    if (!gsSkillKnown(sid)) return ackCode(ctx, 262, -1, uuid);
    g.skills ??= {};
    const cur = Number(g.skills[sid] ?? 0) || 0;
    const plan = gsSkillUpgradePlan(sid, cur, g.lv);
    const me2 = g.members.find((m) => m.id === p.id);
    if (me2 && me2.gongXian === undefined) me2.gongXian = 0;
    if (!plan.ok) { ctx.log('GUILD SKILL 262 reject ' + sid + ' ' + String(plan.reason) + ' lv=' + cur + ' guildLv=' + g.lv); return ackCode(ctx, 262, -1, uuid); }
    const have = Number(me2?.gongXian ?? 0) || 0;
    if (plan.contribute > 0 && have < plan.contribute) { ctx.log('GUILD SKILL 262 reject contrib have=' + have + ' need=' + plan.contribute); return ackCode(ctx, 262, -1, uuid); }
    if (plan.items.length && !consumeItems(p, plan.items)) { ctx.log('GUILD SKILL 262 reject items'); return ackCode(ctx, 262, -1, uuid); }
    if (plan.contribute > 0 && me2) me2.gongXian = have - plan.contribute;
    g.skills[sid] = plan.nextLv;
    world.save();
    ctx.send(262, gsSkillUpPayload(sid, plan.nextLv), 0, uuid);
    if (me2) pushAttrs(ctx, p.id, [{ key: 20001, value: String(me2.gongXian ?? 0) }], 0);
    if (plan.items.length) ctx.send(10, { addList: [], delList: [], uptList: [], operate: 1 }, 0, 0);
    ctx.log('GUILD SKILL UP ' + sid + ' ' + cur + '->' + plan.nextLv + ' contrib=' + plan.contribute + ' gongXian=' + String(me2?.gongXian ?? '-'));
  },
  // 282 IntMsg{it:筛选下标}：帮派仓库一键取回（HOT-only，旧表连映射都没有 → 空 ack）。
  // 下标按 ConstantData.oneKeyGuildFliter=20,40,60,80,100,120,140,-1，-1 表示不限。
  282: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 282, 0, uuid);
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 282, -1, uuid);
    g.store ??= [];
    const threshold = gsOneKeyThresholdOf(Number(d?.it ?? 0));
    const r = gsOneKeyPick(g.store, threshold);
    if (!r.pick.length) { ctx.log('GUILD STORE 282 nothing threshold=' + threshold); return ackCode(ctx, 282, 0, uuid); }
    const addList: Array<Record<string, unknown>> = [];
    for (const it of r.pick) {
      const slot = firstFreeSlot(p.items, 0);
      p.items.push({ ...it, bag: 0, slot } as never);
      addList.push({ tempId: it.tempId, uuid: it.uuid, count: it.count ?? 1, currIndexX: 0, currIndexY: slot, isBind: 1 });
    }
    g.store = r.keep;
    world.save();
    ackCode(ctx, 282, 0, uuid);
    ctx.send(10, { addList, delList: [], uptList: [], operate: 1 }, 0, 0);
    ctx.send(270, { weidu: 0, items: g.store.map((x, i) => ({ tempId: x.tempId, uuid: x.uuid, count: x.count, currIndexX: 0, currIndexY: i })) }, 0, 0);
    ctx.log('GUILD STORE 282 take=' + r.pick.length + ' keep=' + r.keep.length + ' threshold=' + threshold);
  },
  // 283 IdMsg{str:技能 id} → IntStrMsg{strValue:技能 id, intValue:新品阶}（HOT-only）。
  // 门槛与花费取 GuildSkillUpGradeData[grade+1]：skillLv 是当前技能等级下限，cost=I0030097,100;10002,1000。
  283: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 283, 0, uuid);
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ackCode(ctx, 283, -1, uuid);
    const sid = String(d?.str ?? '');
    if (!gsSkillKnown(sid)) return ackCode(ctx, 283, -1, uuid);
    g.skills ??= {};
    g.skillGrades ??= {};
    const curLv = Number(g.skills[sid] ?? 0) || 0;
    const curGrade = Number(g.skillGrades[sid] ?? 0) || 0;
    const plan = gsGradePlan(curGrade, curLv);
    if (!plan.ok) { ctx.log('GUILD GRADE 283 reject ' + sid + ' ' + String(plan.reason) + ' grade=' + curGrade + ' lv=' + curLv); return ackCode(ctx, 283, -1, uuid); }
    const items = plan.items.filter((x) => /^[A-Za-z]/.test(x.tempId));
    let needMoney = 0;
    let needGold = 0;
    for (const x of plan.items) {
      if (/^[A-Za-z]/.test(x.tempId)) continue;
      if (x.tempId === '10001' || x.tempId === '10002') needMoney += x.count;
      else if (x.tempId === '10003' || x.tempId === '10004') needGold += x.count;
    }
    if (needMoney > (p.money ?? 0)) { ctx.log('GUILD GRADE 283 reject money need=' + needMoney + ' have=' + p.money); return ackCode(ctx, 283, -1, uuid); }
    if (needGold > (p.gold ?? 0)) { ctx.log('GUILD GRADE 283 reject gold need=' + needGold + ' have=' + p.gold); return ackCode(ctx, 283, -1, uuid); }
    if (items.length && !consumeItems(p, items)) { ctx.log('GUILD GRADE 283 reject items'); return ackCode(ctx, 283, -1, uuid); }
    if (needMoney > 0) p.money -= needMoney;
    if (needGold > 0) p.gold -= needGold;
    g.skillGrades[sid] = plan.nextGrade;
    world.save();
    ctx.send(283, gsGradePayload(sid, plan.nextGrade), 0, uuid);
    const attrs: Array<{ key: number; value: string }> = [];
    if (needMoney > 0) attrs.push({ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) });
    if (needGold > 0) attrs.push({ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) });
    if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
    ctx.log('GUILD GRADE UP ' + sid + ' ' + curGrade + '->' + plan.nextGrade + ' money=' + needMoney + ' gold=' + needGold);
  },
  // 273 帮派 Boss 伤害奖励领取 IdMsg{str:mapId}（客户端 respProtoMap[273]=IdMsg，不是 ArenaRankInfo）
  //     第 257 轮：从纯回显改成真结算 —— 击杀 + 本周未领 + 周贡献达 awardsCondition 才发 GuildBossData.awards，
  //     发完把该 Boss 复位成未召唤（guild.boss[id] 只留 claim 周键）。失败一律 code=-1，客户端只判 code。
  273: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 273, -1, uuid);
    const r = gbAward(p, d?.str);
    if (!r.ok) {
      ctx.log(`GUILD BOSS 273 reject ${r.reason} map=${String(d?.str ?? '-')} short=${r.cost ?? 0}`);
      return ackCode(ctx, 273, -1, uuid);
    }
    let granted = 0;
    for (const [itemId, n] of r.items ?? []) if (grantFwItem(ctx, itemId, n)) granted += 1;
    world.save();
    // 273 的响应体只有 IdMsg.str；客户端拿到 code==0 会重发 274 重画（宝箱/战报状态一起翻新）。
    ctx.send(273, { str: r.id ?? '' }, 0, uuid);
    ctx.send(274, gbListBody(p), 0, 0);
    ctx.log(`GUILD BOSS 273 award ${r.id} items=${granted}/${(r.items ?? []).length} gongXian=${p.guild?.members?.find((m) => m.id === p.id)?.gongXian ?? 0}`);
  },
  // 275 帮派 Boss 伤害排行 ArenaRankInfo{arenaRankPlayer[], myRank, myScore}
  //     第 145 轮：榜单改由 server/src/guildbossharm.ts 统一合成（自己 + 两个伙伴，行内带伤害分与完整
  //     ViewPlayer），让 GuildBossHarmDlg 的伤害列、276 战报、281 详情三处数值一致且可反查。
  275: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str);
    // 未登录兜底不带 maxRank（旧表 ArenaRankInfo 无该字段）
    if (!p) return ctx.send(275, { arenaRankPlayer: [], myRank: 1, myScore: 0 }, -1, uuid);
    const body = gbRankBody(p, mapId);
    // 旧表 ArenaRankInfo 没有 maxRank 字段（proto/gamepb.proto 只到 myScore=3），按 isHot 分流避免写丢键
    ctx.send(275, isHot()
      ? body
      : { arenaRankPlayer: body.arenaRankPlayer, myRank: body.myRank, myScore: body.myScore }, 0, uuid);
    ctx.log(`GUILD BOSS RANK ${mapId} n=${body.arenaRankPlayer.length} my=${body.myScore}`);
  },
  // 276 帮派 Boss 战报 BangPaiBossLog{logs[{name,intValue,int2Value}]}：客户端 logs.reverse()，必须 >= 1 行
  276: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str);
    if (!p) return ctx.send(276, null, -1, uuid);
    const body = gbLogBody(p, mapId);
    ctx.send(276, body, 0, uuid);
    ctx.log(`GUILD BOSS HARM LOG ${mapId} n=${body.logs.length}`);
  },
  // 281 帮派 Boss 角色伤害详情 AccPlayerInfo{playerInfo[], id, longValue[]}：
  //     longValue 与 playerInfo 等长（GuildRoleDlg 在 isShowHurt 时无条件读 i.hurt.toString()）
  281: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = gbMapIdOf(d?.str1);
    const want = String(d?.str2 ?? '');
    if (!p) return ctx.send(281, { playerInfo: [], id: want, longValue: [] }, -1, uuid);
    const body = gbAccBody(p, mapId, want);
    ctx.send(281, body, 0, uuid);
    ctx.log(`GUILD BOSS HARM ROLE ${mapId} want=${want || '-'} id=${body.id} hurt=${body.longValue[0]}`);
  },
  // ---- 活动小游戏与广告回执（第 145 轮：663 / 664 归纳，669 / 670 钓鱼，496 / 497 广告）----
  // 六个号在 HOT 与旧表都没有响应类型（msgmap resp 为空），客户端 sendMsgCallBack 只判 code==0，
  // 因此统一 ctx.ack（同 msgId 空帧 code 0），只记账不改活动积分、不发奖励。
  663: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(663, uuid);
    const st = guiNaStart(p, d?.it);
    world.save();
    ctx.ack(663, uuid);
    ctx.send(661, lzXhGuiNa(), 0, 0);
    ctx.log(`ACT GUINA START it=${Number(d?.it ?? 0)} plays=${st.guiNa?.plays ?? 0}`);
  },
  664: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(664, uuid);
    const r = guiNaFinish(p, d?.str);
    world.save();
    ctx.ack(664, uuid);
    ctx.send(661, lzXhGuiNa(), 0, 0);
    ctx.log(`ACT GUINA FINISH s=${r.seconds} best=${p.actPlay?.guiNa?.bestS ?? 0}`);
  },
  669: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(669, uuid);
    const r = fishStart(p, d?.strValue, d?.strValue2, d?.intValue);
    world.save();
    ctx.ack(669, uuid);
    ctx.send(668, lzXhFishCount(), 0, 0);
    ctx.log(`ACT FISH START fish=${r.fishId || '-'} random=${r.random ? 1 : 0} quick=${r.quick ? 1 : 0} casts=${p.actPlay?.fish?.casts ?? 0}`);
  },
  670: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(670, uuid);
    const r = fishFinish(p, d?.strValue, d?.strValue2);
    world.save();
    ctx.ack(670, uuid);
    ctx.send(668, lzXhFishCount(), 0, 0);
    ctx.log(`ACT FISH DONE fish=${r.fishId || '-'} random=${r.random ? 1 : 0}`);
  },
  496: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(496, uuid);
    const r = adPlayStatus(p, d?.it);
    world.save();
    ctx.ack(496, uuid);
    ctx.log(`AD PLAY STATUS ${r.status}`);
  },
  497: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(497, uuid);
    const r = adFinished(p, d?.str);
    // 广告福利白送（server/src/adlw.ts）：本次广告落一次 per-id 使用，未超 advertData.times 就发奖。
    // 超上限 / 未登记广告位 / 等级不符 ⇒ code -1（客户端只判 code，不会误解为成功）。
    const c = adClaim(p, r.adId);
    let granted = 0;
    if (c.ok) for (const [tid, cnt] of c.items) if (grantFwItem(ctx, tid, cnt)) granted++;
    world.save();
    if (c.ok) ctx.ack(497, uuid);
    else ackCode(ctx, 497, -1, uuid);
    if (c.ok) pushRedPoint(ctx);
    // 第208轮：半周年 F_Advert 台账（只有真实发奖成功才记），新可领任务补推 1889。
    if (c.ok) for (const rid of hytOnAdvert(p)) {
      const body = hytRow(p, rid);
      if (body && isHot()) ctx.push(1889, body, 0, 0);
    }
    ctx.log(`AD DONE id=${r.adId || '-'} plays=${r.plays} grant=${c.ok ? 'ok' : c.reason} items=${granted} used=${c.used}/${c.times} left=${c.remaining}`);
  },
  // 274 帮派 Boss 列表 BangPaiBossListResp{bossInfo[]}
  //     第 257 轮：旧实现返回一条写死的 {mapId:'m1003'}，而客户端 renderBossItem 用 N.getData(GuildBossData,
  //     i.mapId) 反查配置行、再读 s.needDamage 算进度条 ⇒ getData 拿不到 'm1003' 直接抛
  //     「Cannot read properties of undefined (reading 'needDamage')」。现在逐 GuildBossData 行出真状态，
  //     mapId = 配置 id（fbp001…），与 271/272/273 的入参完全同一套键。
  274: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(274, { bossInfo: [] }, -1, uuid);
    const body = gbListBody(p);
    ctx.send(274, body, 0, uuid);
    ctx.log(`GUILD BOSS LIST n=${body.bossInfo.length} on=${body.bossInfo.filter((x) => x.enable === 1).length} money=${p.guild?.money ?? 0}`);
  },
  // ---- 玩家菜单（第 77 轮，client-hot/PlayerMenuManager.ts）----
  // 25 Str2Msg{strValue:serverId, strValue2:playerId} → ViewPlayer：
  //    客户端 lookOtherPlayer 的 sendMsgCallBack 要求 code==0 且载荷非空，才弹 OtherRoleInfo。
  25: (d, ctx, uuid) => {
    const want = String(d?.strValue2 ?? d?.strValue ?? '');
    const target = want ? world.byId(want) ?? world.allPlayers().find((x) => x.name === want) : undefined;
    if (!target) {
      // 没有对应角色：回同名 id 的 code=-1 空帧，客户端回调直接放弃（不会弹面板）
      ctx.log(`PLAYER VIEW reject ${want || '(empty)'}`);
      return ctx.send(25, null, -1, uuid);
    }
    const body = viewPlayerOf(target, { isLook: true });
    ctx.send(25, body, 0, uuid);
    ctx.log(`PLAYER VIEW ${target.name} lv=${target.lv} zhanli=${zhanliOf(target)} equip=${body.equipList.length} cp=${body.cpEquipList.length} skills=${body.skillList.length}`);
  },
  // 362 Str2Msg{strValue:对方id, strValue2:serverId} 打开私聊窗口：
  //     msgmap 无响应体，但客户端回调要 code==0 → ack；真正的消息走 351/352 的私聊频道(4)。
  362: (d, ctx, uuid) => {
    const id = String(d?.strValue ?? '');
    const target = id ? world.byId(id) : undefined;
    ctx.ack(362, uuid);
    ctx.log(`PRIVATE CHAT ${ctx.player?.name ?? '-'} -> ${(target?.name ?? id) || '(empty)'}`);
  },
  // 241 IntStr2Msg{intValue:职位, strValue:目标id, strValue2:帮派id} 调整职位 / 转让会长
  241: (d, ctx, uuid) => changeGuildRank(ctx, 241, uuid, String(d?.strValue ?? ''), Number(d?.intValue ?? 0)),
  // 245 Id2Msg{str1:目标id, str2:帮派id} 转让会长（doMenu 按钮 20 → changeGuildPos(id) 不带职位 → 走 245）
  245: (d, ctx, uuid) => changeGuildRank(ctx, 245, uuid, String(d?.str1 ?? d?.strValue ?? ''), 4),
  // 243 Str2Msg{strValue:目标id, strValue2:帮派id} 踢人（PlayerMenuManager.outGuild，会长确认后发）
  243: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const id = String(d?.strValue ?? '');
    if (!p || !g || !id) return ctx.ack(243, uuid);
    const me = g.members.find((m) => m.id === p.id);
    const tgt = g.members.find((m) => m.id === id);
    if (!me || me.rank !== 1 || !tgt || tgt.id === p.id) {
      ctx.log(`GUILD KICK reject ${id || '(empty)'} by ${p.name} rank=${me?.rank ?? '-'}`);
      return ctx.ack(243, uuid);
    }
    const name = tgt.name;
    g.members = g.members.filter((m) => m.id !== id);
    g.applies = (g.applies ?? []).filter((a) => a.id !== id);
    g.invites = (g.invites ?? []).filter((x) => x.id !== id);
    const rec = world.byId(id);
    if (rec) rec.guild = undefined;
    addGuildLog(g, 'bangpai_126', `踢出成员${name}`);
    world.save();
    ctx.ack(243, uuid);
    // 被踢的人若在线上：清掉他自己的帮派引用，刷一次 233（空帮派）+ 属性清空
    for (const c of liveCtxs) {
      if (c.player?.id !== id) continue;
      c.player.guild = undefined;
      c.send(233, guildInfoPayload(c.player), 0, 0);
      c.send(11, { id: c.player.id, attrs: [{ key: 20002, value: '' }, { key: 20003, value: '' }] }, 0, 0);
    }
    ctx.send(240, { time: String(Math.floor(Date.now() / 1000)), list: g.members.map(memberBuilder), Information: [] }, 0, 0);
    broadcastGuildState(g.id, ctx);
    ctx.log(`GUILD KICK ${name} by ${p.name} members=${g.members.length}`);
  },
  // 256 IdMsg{str:目标玩家id} 邀请入会（PlayerMenuManager.inviteJoinGuild）
  //     受邀人收到的是 S2C_235 IntMsg{it}＝邀请数（GuildManager.dealMsg_235 写 familyApply 亮红点）
  256: (d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    const id = String(d?.str ?? '');
    if (!p || !g || !id) return ctx.ack(256, uuid);
    const me = g.members.find((m) => m.id === p.id);
    const tgt = world.byId(id);
    if (!me || me.rank > 3 || !tgt || tgt.guild || tgt.id === p.id) {
      ctx.log(`GUILD INVITE reject ${id} by ${p.name} rank=${me?.rank ?? '-'} targetGuild=${tgt?.guild?.id ?? '-'}`);
      return ctx.ack(256, uuid);
    }
    g.invites ??= [];
    if (!g.invites.some((x) => x.id === id)) {
      g.invites.push({ id: tgt.id, name: tgt.name, lv: tgt.lv, vocation: tgt.vocation, zhanli: zhanliOf(tgt) });
    }
    world.save();
    ctx.ack(256, uuid);
    for (const c of liveCtxs) if (c.player?.id === id) c.send(235, { it: g.invites.length }, 0, 0);
    ctx.log(`GUILD INVITE ${tgt.name} -> ${g.name} n=${g.invites.length}`);
  },
  // 247 弹劾会长（PlayerMenuManager.tanhe，空请求体）→ IdMsg{str:帮派id}
  //     会长自己点会失败（code!=-1）；其他成员每人一票，记在 g.impeach.votes
  247: (_d, ctx, uuid) => {
    const p = ctx.player;
    const g = p?.guild;
    if (!p || !g) return ctx.send(20, { errorNum: -1, param: ['未加入帮派'] }, 0, uuid);
    const me = g.members.find((m) => m.id === p.id);
    if (me && me.rank === 1) {
      ctx.log(`GUILD TANHE reject self-leader ${p.name}`);
      return ctx.send(247, null, -1, uuid);
    }
    g.impeach ??= { votes: [], startAt: Date.now() };
    g.impeach.startAt ??= Date.now();
    if (!g.impeach.votes.includes(p.id)) g.impeach.votes.push(p.id);
    addGuildLog(g, 'bangpai_126', `${p.name}发起弹劾投票`);
    world.save();
    ctx.send(247, { str: g.id }, 0, uuid);
    ctx.log(`GUILD TANHE ${g.name} votes=${g.impeach.votes.length}/${g.members.length}`);
  },
  // ---- 组队副本房间（server/src/rooms.ts）----
  // 301/701 房间列表（RoomList{mapId, room[]}；客户端用 sendMsg 发，靠 S2C 事件渲染）
  301: (d, ctx, uuid) => sendRoomList(ctx, uuid, String(d?.mapId ?? '')),
  701: (d, ctx, uuid) => sendRoomList(ctx, uuid, String(d?.mapId ?? '')),
  // 302 建房（sendMsgCallBack，必须回显 uuid）
  302: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = createRoom(String(d?.mapId ?? p.mapId), memberOf(p), {
      pwd: d?.pwd, allocationType: d?.allocationType, join: d?.join,
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(302, roomPayload(room), 0, uuid);
    ctx.log(`ROOM CREATE ${room.roomId} map=${room.mapId} leader=${p.name}`);
  },
  // 303 查房间
  303: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(303, null, -1, uuid);
    ctx.send(303, roomPayload(room), 0, uuid);
  },
  // 304 加入房间（无配对响应 → 推 S2C_303 给申请者与房主）
  304: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return;
    if (!room.members.some((m) => m.id === p.id)) room.members.push(memberOf(p));
    room.applies.set(p.id, 1);
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    broadcastRoom(room, ctx);
    ctx.log(`ROOM JOIN ${room.roomId} ${p.name}（${room.members.length}/${room.playersNum}）`);
  },
  // 305 准备/取消准备（JoinRoom{mapId,roomId,type}；1.0.486 语义 0=准备 / 1=取消；proto3 省略 0）
  305: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 305, -1, uuid);
    // 两表的 305 请求类型都是 JoinRoom{mapId,roomId,pwd,type}：只读 roomId/type，
    // 没带 roomId 时按本连接当前房兜底（客户端正常路径一定带）。
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room || !isMember(room, p.id)) return ackCode(ctx, 305, -1, uuid);
    const rawType = d?.type !== undefined ? Number(d.type) : 0;
    const ready = setReadyOf(room, p.id, rawType);
    ackCode(ctx, 305, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`ROOM READY ${room.roomId} ${p.name} -> ${ready}`);
    maybeLaunchRoom(room, ctx);
  },
  // 306/307 退出/踢人/解散（与 791 共用 fubenExit / fubenDissolve）
  306: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 306, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 306, uuid);
    else fubenExit(ctx, room, target, 306, uuid);
  },
  307: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 307, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 307, uuid);
    else fubenExit(ctx, room, target, 307, uuid);
  },
  // 308 是服务端推送（被踢通知），客户端不会发；保留空实现避免落进通用兜底
  308: (_d, ctx, uuid) => ctx.send(308, { mapId: '', roomId: '', playerId: '' }, 0, uuid),
  // 309 开始副本 → 清准备并置 join=1，扇 S2C_309 给全房打开准备确认框
  309: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 309, -1, uuid);
    fubenStart(ctx, room, 309, uuid);
  },
  // 310 匹配（单机：直接建一个房间当成匹配成功）
  310: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const mapId = String(d?.mapId ?? p.mapId);
    const room = createRoom(mapId, memberOf(p), { join: 0 });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(310, roomPayload(room), 0, uuid);
    ctx.log(`ROOM MATCH ${mapId} -> ${room.roomId}`);
  },
  // 311 当前房间
  311: (_d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ctx.send(311, null, -1, uuid);
    ctx.send(311, roomPayload(room), 0, uuid);
  },
  // 312 申请/取消申请（intValue 0 申请 / 1 取消；带 strValue 时操作指定玩家）
  312: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room) {
      const target = String(d?.strValue ?? p.id);
      room.applies.set(target, Number(d?.intValue ?? 0) === 1 ? 2 : 0);
      ctx.log(`ROOM APPLY ${room.roomId} ${target} -> ${room.applies.get(target)}`);
    }
    if (uuid) ctx.send(312, { intValue: 0, strValue: String(d?.strValue ?? '') }, 0, uuid);
  },
  // 313 房主看申请列表 → ApplyRoom{playerInfo[]}
  313: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    const list = room ? room.members.filter((m) => room.applies.has(m.id)).map((m) => ({
      playerMsg: { lv: m.lv, race: 1, vocation: m.vocation, sex: m.sex, id: m.id, name: m.name, zhanli: m.zhanli, serverId: m.serverId, group: '' },
      attrs: [], equipList: [], skillList: [], cpEquipList: [], currEquipUse: 0, masterName: '',
    })) : [];
    ctx.send(313, { playerInfo: list }, 0, uuid);
  },
  // 316 同意/拒绝申请 → IntStrMsg（intValue 回写 join 状态）
  316: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room) {
      const target = String(d?.strValue ?? '');
      room.applies.set(target, Number(d?.intValue ?? 0));
      ctx.log(`ROOM APPLY DEAL ${room.roomId} ${target} -> ${d?.intValue}`);
    }
    ctx.send(316, { intValue: Number(d?.intValue ?? 0), strValue: String(d?.strValue ?? '') }, 0, uuid);
  },

  // ---- 组队副本（HOT 表 TeamFuben 家族：702/703/704/705/706/707/709/712/713/714/716/717/719/720/1012/1013）----
  // 客户端消费者：client-hot/TeamFubenCreateRoomDlg.ts（702）、TeamFubenManager.ts（703/721 与 S2C_703 事件）、
  // TeamFubenRoomDlg.ts（704/705/706/707/709/716/717/719/720/1012/1013）、TeamFubenApplyDlg.ts（712/713/714）。
  // 702 建房（CreateRoom → Room）：客户端拿回包写 myRoomData 并开 TeamFubenRoomDlg（viewType=1）
  702: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = createRoom(String(d?.mapId ?? p.mapId), memberOf(p), {
      pwd: String(d?.pwd ?? ''),
      allocationType: Number(d?.allocationType ?? 0),
      join: Number(d?.join ?? 0),
      teamMode: Number(d?.teamMode ?? 0),
      magnificationCount: Number(d?.Magnification ?? 0), // HOT CreateRoom 的字段名就是 Magnification（大写）
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(702, roomPayload(room, p.id), 0, uuid);
    ctx.log(`TEAM ROOM CREATE ${room.roomId} map=${room.mapId} teamMode=${room.teamMode} join=${room.join} pwd=${room.pwd.length}`);
  },
  // 703 查房（IdMsg → Room）：TeamFubenManager.openFBRoom 用它决定 viewType（自己房=1 / 观战=0）
  703: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(703, null, -1, uuid);
    ctx.send(703, roomPayload(room, String(ctx.player?.id ?? '')), 0, uuid);
  },
  // 704 申请/加入（JoinRoom）：join==0 或自动同意 → 直接入队；否则进申请列表等房主 712
  704: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return ackCode(ctx, 704, -1, uuid);
    const res = applyToRoom(room, p, {
      pwd: String(d?.pwd ?? ''),
      iszhuzhan: Number(d?.iszhuzhan ?? 0),
      magnificationCount: Number(d?.magnificationCount ?? 0),
    });
    if (res.code !== 0) {
      ctx.log(`TEAM ROOM APPLY DENY ${room.roomId} ${p.name} reason=${res.reason}`);
      return ackCode(ctx, 704, res.code, uuid);
    }
    ctx.roomId = room.roomId;
    if (res.joined) mpJoin(ctx);
    ackCode(ctx, 704, 0, uuid);
    // 申请者本人也要收 703（myApplyStatus=1 才显示「取消申请」）
    broadcastRoom(room, ctx);
    if (!res.joined) pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY ${room.roomId} ${p.name} -> ${res.reason}（${room.members.length}/${room.playersNum}）`);
  },
  // 705 准备/取消准备（JoinRoom{type 0 准备 / 1 取消准备}；proto3 省略 type=0 为 undefined）
  705: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room || !isMember(room, p.id)) return ackCode(ctx, 705, -1, uuid);
    const ready = setReadyOf(room, p.id, d?.type === undefined ? 0 : Number(d.type));
    ackCode(ctx, 705, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM READY ${room.roomId} ${p.name} -> ${ready}`);
    maybeLaunchRoom(room, ctx);
  },
  // 706 退出房间（KickRoom{playerId}）：当事人收 S2C_708 关界面
  706: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 706, -1, uuid);
    const target = String(d?.playerId ?? p?.id ?? '');
    ackCode(ctx, 706, 0, uuid);
    const { dissolved } = leaveRoom(room, target);
    for (const c of ctxsOfPlayer(target)) {
      c.roomId = '';
      c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: target }, 0, 0);
    }
    if (dissolved) {
      const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
      for (const c of peers) {
        c.roomId = '';
        c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
      }
      removeRoom(room.roomId);
      ctx.log(`TEAM ROOM DISSOLVE ${room.roomId}（房主离队）peers=${peers.length}`);
    } else {
      broadcastRoom(room, ctx);
      maybeLaunchRoom(room, ctx);
      ctx.log(`TEAM ROOM LEAVE ${room.roomId} ${target}（${room.members.length}/${room.playersNum}）`);
    }
  },
  // 707 解散（无 playerId）或踢人（带 playerId，仅房主）
  707: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 707, -1, uuid);
    const meId = String(p?.id ?? '');
    if (meId && room.leaderId !== meId) {
      ctx.log(`TEAM ROOM 707 DENY ${room.roomId} ${meId}（非房主）`);
      return ackCode(ctx, 707, -1, uuid);
    }
    const targetId = String(d?.playerId ?? '');
    ackCode(ctx, 707, 0, uuid);
    if (!targetId) {
      const peers = roomPeers(liveCtxs, room.roomId, [ctx]);
      for (const c of peers) {
        c.roomId = '';
        c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: '' }, 0, 0);
      }
      ctx.roomId = '';
      mpLeave(ctx);
      removeRoom(room.roomId);
      ctx.log(`TEAM ROOM DISSOLVE ${room.roomId} by ${p?.name ?? '?'} peers=${peers.length}`);
      return;
    }
    const ok = kickFromRoom(room, targetId);
    for (const c of ctxsOfPlayer(targetId)) {
      c.roomId = '';
      c.push(708, { mapId: room.mapId, roomId: room.roomId, playerId: targetId }, 0, 0);
    }
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM KICK ${room.roomId} ${targetId} ok=${ok}`);
  },
  // 709 开始副本（StartGame → 无响应类型，S2C_709 通知全房，客户端 0==code 打开准备倒计时框）
  709: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 709, -1, uuid);
    fubenStart(ctx, room, 709, uuid);
  },
  // 710 组队副本匹配 / 取消（RoomMatch{mapId, types[], type}；msgmap 无 resp 类型 ⇒ ack）
  //   type 0 开始：登记匹配态 + 本地建单人大厅（本服无跨玩家撮合引擎，与已实现的 C2S_310 同口径）
  //   type 1 取消：清匹配态；若自己独占临时大厅则解散并推 S2C_308 关面板
  710: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 710, -1, uuid);
    if (Number(d?.type ?? 0) === 1) {
      const had = tfbMatchCancel(p);
      const room = getRoom(String(ctx.roomId ?? ''));
      const solo = !!room && room.leaderId === p.id && room.members.length <= 1 && room.robots.length === 0;
      ctx.log(`TEAM FUBEN CANCEL ${p.name} had=${had} solo=${solo}`);
      if (solo && room) return fubenDissolve(ctx, room, 710, uuid);
      return ackCode(ctx, 710, 0, uuid);
    }
    const res = tfbMatchStart(p, String(d?.mapId ?? ''), Array.isArray(d?.types) ? (d?.types as number[]) : []);
    if (!res.ok || !res.state) {
      ctx.log(`TEAM FUBEN MATCH DENY ${p.name} map=${String(d?.mapId ?? '')} reason=${res.reason}`);
      return ackCode(ctx, 710, -1, uuid);
    }
    ackCode(ctx, 710, 0, uuid);
    const cur = getRoom(String(ctx.roomId ?? ''));
    if (!cur || cur.leaderId !== p.id) {
      const room = createRoom(res.state.mapId, memberOf(p), { join: 0 });
      ctx.roomId = room.roomId;
      mpJoin(ctx);
      ctx.push(roomPushId(), roomPayload(room, p.id), 0, 0);
      ctx.log(`TEAM FUBEN MATCH ${res.state.mapId} types=[${res.state.types.join(',')}] -> ${room.roomId}`);
    } else {
      ctx.log(`TEAM FUBEN MATCH ${res.state.mapId} types=[${res.state.types.join(',')}] keep ${cur.roomId}`);
    }
    // 第 189 轮 Batch-A5：建/留房间后推 711 Room，让客户端大厅拿到真实 ginfoList（不再只靠 roomPushId 的私有帧）。
    const lobby = getRoom(String(ctx.roomId ?? ''));
    const r711 = fpRoom(lobby, String(p.id));
    if (r711.ok && r711.body) ctx.push(711, r711.body, 0, 0);
  },
  // 715 组队副本准备倒计时（空包 → IntMsg{it 毫秒}；客户端 progBar = it / FubenReadyTime，it<=0 立刻关面板）
  715: (_d, ctx, uuid) => {
    const ms = tfbReadyMs();
    ctx.send(715, { it: ms }, 0, uuid);
    ctx.log(`TEAM FUBEN READY ${ms}ms`);
  },
  // 712 处理申请（IntStrMsg{strValue playerId?, intValue 0 同意 / 1 拒绝}；无 strValue = 全部）
  712: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 712, -1, uuid);
    if (p && room.leaderId !== p.id) return ackCode(ctx, 712, -1, uuid);
    const agree = Number(d?.intValue ?? 0) === 0;
    const targetId = String(d?.strValue ?? '');
    const n = dealApplies(room, targetId, agree);
    ackCode(ctx, 712, 0, uuid);
    if (agree) {
      for (const [id, st] of room.applies) {
        if (st !== 1) continue;
        if (isMember(room, id)) for (const c of ctxsOfPlayer(id)) { c.roomId = room.roomId; mpJoin(c); }
      }
    } else {
      for (const c of ctxsOfPlayer(targetId)) c.roomId = '';
    }
    broadcastRoom(room, ctx);
    pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY DEAL ${room.roomId} ${agree ? 'agree' : 'reject'} ${targetId || '*'} n=${n}`);
  },
  // 713 申请列表（IdMsg → ApplyRoom{playerInfo}）：TeamFubenApplyDlg 每次刷新都发
  713: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(713, null, -1, uuid);
    ctx.send(713, { playerInfo: applicantsOf(room) }, 0, uuid);
    ctx.log(`TEAM ROOM APPLY LIST ${room.roomId} n=${applicantsOf(room).length}`);
  },
  // 714 切换加入方式（IntStrMsg{strValue roomId, intValue 0 自由加入/1 申请加入} → IntStrMsg{intValue}）
  714: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(714, { strValue: '', intValue: 0 }, -1, uuid);
    const v = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    room.join = v;
    room.autoAgree = v === 1 ? 0 : 1;
    ctx.send(714, { strValue: room.roomId, intValue: room.join }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM JOIN MODE ${room.roomId} join=${room.join} autoAgree=${room.autoAgree}`);
  },
  // 716 取消申请（IdMsg）：客户端只判 code，随后本地恢复「申请」按钮
  716: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 716, -1, uuid);
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 716, -1, uuid);
    const had = room.applies.delete(p.id);
    ackCode(ctx, 716, 0, uuid);
    ctx.roomId = '';
    broadcastRoom(room, ctx);
    pushApplyList(room);
    ctx.log(`TEAM ROOM APPLY CANCEL ${room.roomId} ${p.name} had=${had}`);
  },
  // 717 伙伴/佣兵列表（无请求载荷 → Partners{players[]}）：FubenHuobanView 用 players 渲染可入队佣兵
  717: (_d, ctx, uuid) => {
    ctx.send(717, { players: partnerPlayers(), skillPrograms: [], skillDefPrograms: [], moNengDefPrograms: [] }, 0, uuid);
    ctx.log(`TEAM ROOM PARTNERS n=${partnerCatalog().length}`);
  },
  // 718 队员伙伴方案设定（HOT IntStrMsg{strValue 队员id, intValue 方案序号}；旧表是 IdMsg{str} ⇒ 必须分流）
  718: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 718, -1, uuid);
    const target = String((isHot() ? d?.strValue : d?.str) ?? '');
    const idx = Number(isHot() ? (d?.intValue ?? 0) : 0) || 0;
    const r = tfbSetProgram(p, target, idx);
    ackCode(ctx, 718, r.ok ? 0 : -1, uuid);
    ctx.log(`TEAM FUBEN PROGRAM SET ${p.name} target=${target} idx=${idx} ok=${r.ok} reason=${r.reason}`);
  },
  // 719 邀请玩家（IdMsg{str playerId}）：记录邀请并把房间推给对方（客户端只判 code）
  719: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.str ?? '');
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room || !target) return ackCode(ctx, 719, -1, uuid);
    if (!room.invites.includes(target)) room.invites.push(target);
    ackCode(ctx, 719, 0, uuid);
    for (const c of ctxsOfPlayer(target)) c.push(roomPushId(), roomPayload(room, target), 0, 0);
    ctx.log(`TEAM ROOM INVITE ${room.roomId} ${target} by ${p?.name ?? '?'}`);
  },
  // 720 组内玩家（Str2Msg{strValue gid, strValue2 roomId} → AroundPlayer{players}）
  720: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue2 ?? ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    if (!room) return ctx.send(720, null, -1, uuid);
    const players = groupPlayers(room, gid);
    ctx.send(720, { players }, 0, uuid);
    ctx.log(`TEAM ROOM GROUP ${room.roomId} gid=${gid} n=${players.length}`);
  },
  // 723 队员伙伴方案切换（IntStrMsg{strValue 队员id, intValue 方案序号}；旧表无此号 ⇒ ack 早退）
  //   客户端回调是三元签名但 NetClient 只传 (payload, code)，第三参恒 undefined ⇒ 只判 code，不设计载荷
  723: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(723, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 723, -1, uuid);
    const target = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0) || 0;
    const r = tfbSetProgram(p, target, idx);
    ackCode(ctx, 723, r.ok ? 0 : -1, uuid);
    ctx.log(`TEAM FUBEN PROGRAM SWITCH ${p.name} target=${target} idx=${idx} ok=${r.ok} reason=${r.reason} was=${tfbProgramOf(p, target)}`);
  },
  // 730 组队副本状态（空包 → Id2Msg{str1, str2} 两个时间串；旧表无此号 ⇒ ack 早退）
  //   诚实边界：TeamYaZhiData.txt 本仓 0 数据行（压阵未开放）⇒ 两个字段为空串，客户端只做字符串拼接
  730: (_d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(730, uuid);
    const body = tfbStatusPayload();
    ctx.send(730, body, 0, uuid);
    ctx.log(`TEAM FUBEN STATUS str1='${body.str1}' str2='${body.str2}'`);
  },
  // 1011 收藏/取消收藏招募队（IntStr3Msg{intValue 1 收藏 / 0 取消, strValue teamId, strValue2 serverId, strValue3 佣兵id}
  //   → IntStr3Msg 回写{strValue teamId, intValue isCollect}）。客户端 YongbingRecruitDlg.updateCollectData
  //   只认 code==0，然后按 strValue 找到行改 isCollect；旧表无此号 → ack 早退。
  1011: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1011, 0, uuid);
    const p = ctx.player;
    const r = trParse(d);
    if (!p || !r.ok) { ackCode(ctx, 1011, -1, uuid); ctx.log('YB 1011 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    trSetCollect(r.teamId, String(p.id), r.collect);
    const body = trPayload(r.teamId, r.collect, r.serverId, r.yongbingId);
    ctx.send(1011, body, 0, uuid);
    ctx.log('YB 1011 ' + p.name + ' team=' + r.teamId + ' collect=' + r.collect + ' n=' + trRosterSize(r.teamId));
  },
  // 1012 佣兵入队/离队（IntStr3Msg{strValue gid, intValue 1 离队 / 0 入队} → IdMsg{str gid}）
  1012: (d, ctx, uuid) => {
    const gid = String(d?.strValue ?? '');
    const leave = Number(d?.intValue ?? 0) === 1;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room || !gid) return ctx.send(1012, { str: gid }, -1, uuid);
    if (ctx.player && room.leaderId !== ctx.player.id) return ctx.send(1012, { str: gid }, -1, uuid);
    const ok = leave ? removeRobotFromRoom(room, gid) : addRobotToRoom(room, gid);
    if (!ok) {
      ctx.log(`TEAM ROOM ROBOT ${leave ? 'LEAVE' : 'JOIN'} MISS ${room.roomId} ${gid}`);
      return ctx.send(1012, { str: gid }, -1, uuid);
    }
    ctx.send(1012, { str: gid }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM ROBOT ${leave ? 'LEAVE' : 'JOIN'} ${room.roomId} ${gid}（${room.members.length}+${room.robots.length}/${room.playersNum}）`);
  },
  // 342 跟随队长寻路（Id2Msg{str1=mapId, str2=队长 id} → Int3Msg{it1,it2,it3}，HOT-only）
  // 客户端 it3==0 → 弹 team_follow_err_tip + stopFollowing()；it3!=0 → startAutoMove(mapId, it1, it2)。
  // 全仓库没有可走格/碰撞体系，只能三级回退：队长当前格 → MapConfig.inPoints 出生点 → 失败。
  342: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(342, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(342, { it1: 0, it2: 0, it3: 0 }, -1, uuid);
    const req = ffParse342(d, String(p.id));
    if (!req.ok) {
      ctx.send(342, { it1: 0, it2: 0, it3: 0 }, -1, uuid);
      ctx.log("FUBEN FOLLOW 342 " + p.name + " reject=" + (req.reason ?? "-") + " map=" + req.mapId + " lead=" + req.leaderId);
      return;
    }
    const lead = world.byId(req.leaderId);
    const res = ffFollowTarget({
      selfMapId: req.mapId,
      leader: lead
        ? { id: String(lead.id), mapId: String(lead.mapId ?? ""), x: Number(lead.mapX ?? 0), y: Number(lead.mapY ?? 0) }
        : null,
    });
    ctx.send(342, { it1: res.it1, it2: res.it2, it3: res.it3 }, 0, uuid);
    ctx.log("FUBEN FOLLOW 342 " + p.name + " -> lead=" + req.leaderId + " src=" + res.source + " (" + res.it1 + "," + res.it2 + ") err=" + (res.reason ?? "-"));
  },
  // 1013 设置跟随（Str2Msg{strValue gid, strValue2 followGid}）：客户端只判 code
  1013: (d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    const followGid = String(d?.strValue2 ?? '');
    if (!room || !gid) return ackCode(ctx, 1013, -1, uuid);
    const ok = setFollow(room, gid, followGid);
    ackCode(ctx, 1013, ok ? 0 : -1, uuid);
    if (ok) broadcastRoom(room, ctx);
    ctx.log(`TEAM ROOM FOLLOW ${room.roomId} ${gid} -> ${followGid || '-'} ok=${ok}`);
  },
  // ---- 副本房间（第 81 轮，HOT 表大秘境/木桩/伙伴家族：782–797 / 200 / 322–341 / 1071–1081）----
  // 契约见 docs/fuben-room-hot.md。三条客户端硬约束：
  //  ①782 回包必须是完整 Room 且带 ceng/isChallenge（FubenRoomDlg title 按 isChallenge 二选一文案）；
  //  ②1071 的 MzTeam 就是木桩「房间」（XunlianDlg 拿它当 roomData，本地写 mapId='fxlc1001' 后再开 FubenRoomDlg）；
  //  ③327/1072 的 Partners.skillPrograms 与 players 同长、按下标对应，每项是 IntStrMsgList（客户端读 .list）。
  // 782 建房（CreateMjRoom → Room）：ceng 上限取 FubenConfig.maxCeng，非大秘境图强制 0。
  782: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const mapId = String(d?.mapId ?? p.mapId ?? '');
    const maxCeng = mjMaxCeng(mapId);
    const want = Number(d?.ceng ?? 0);
    const ceng = maxCeng > 0 ? Math.min(Math.max(1, want || 1), maxCeng) : 0;
    const room = createRoom(mapId, memberOf(p), {
      pwd: String(d?.pwd ?? ''),
      allocationType: Number(d?.allocationType ?? 0),
      join: Number(d?.join ?? 0),
      teamMode: Number(d?.teamMode ?? 0),
      ceng,
      isChallenge: Number(d?.isChallenge ?? 0),
      // FubenRoomDlg（大秘境/普通副本）只监听 S2C_303，与组队副本的 703 分开
      pushId: 303,
    });
    ctx.roomId = room.roomId;
    mpJoin(ctx);
    ctx.send(782, roomPayload(room, p.id), 0, uuid);
    ctx.log("FUBEN MJ CREATE " + room.roomId + " map=" + mapId + " ceng=" + ceng + "/" + maxCeng + " challenge=" + Number(room.isChallenge ?? 0) + " join=" + room.join);
  },
  // 783 加入房间（JoinRoom{mapId,roomId,pwd}）：带密码房必须 pwd 相符，无响应类型只判 code。
  783: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ''));
    if (!room) return ackCode(ctx, 783, -1, uuid);
    fubenJoin(ctx, room, d, 783, uuid);
  },
  // 784 退出房间（KickRoom{playerId=selfId}）：回调 0 后客户端 onDissRoom 自己关界面。
  784: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 784, -1, uuid);
    fubenExit(ctx, room, String(d?.playerId ?? ''), 784, uuid);
  },
  // 785 申请加入大秘境房（IdMsg{str roomId}）：成功进申请列表，房主收 S2C_786 红点。
  785: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ''));
    if (!room) return ackCode(ctx, 785, -1, uuid);
    fubenJoin(ctx, room, d, 785, uuid);
  },
  // 786 申请列表（IdMsg{str roomId} → ApplyRoom）：FubenApplyDlg 用 playerInfo.length 决定红点与按钮。
  786: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(786, null, -1, uuid);
    ctx.send(786, { playerInfo: applicantsOf(room) }, 0, uuid);
    ctx.log("FUBEN APPLY LIST " + room.roomId + " n=" + applicantsOf(room).length);
  },
  // 787 集结列表（RoomConditions{mapId} → RoomList）：FubenMeetingView tab3 与 301/701 同时发。
  787: (d, ctx, uuid) => {
    const mapId = String(d?.mapId ?? '');
    const room = allRooms().filter((r) => !mapId || r.mapId === mapId).map((r) => roomPayload(r));
    ctx.send(787, { mapId, room }, 0, uuid);
    ctx.log("FUBEN MEETING LIST 787 map=" + (mapId || '*') + " n=" + room.length);
  },
  // 791 解散（无 playerId）/ 退出 / 踢人（KickRoom{playerId}）：三个按钮共用这一个号。
  791: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 791, -1, uuid);
    const target = String(d?.playerId ?? '');
    if (!target) fubenDissolve(ctx, room, 791, uuid);
    else fubenExit(ctx, room, target, 791, uuid);
  },
  // 797 开始副本（StartGame）：S2C_797 扇全房，客户端 0==code 关界面并进战斗加载。
  797: (d, ctx, uuid) => {
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 797, -1, uuid);
    fubenStart(ctx, room, 797, uuid);
  },
  // 322 普通副本房申请加入（IdMsg{str roomId}）：与 785 同一条申请链，只是客户端走 else 分支。
  322: (d, ctx, uuid) => {
    const room = getRoom(String(d?.str ?? ''));
    if (!room) return ackCode(ctx, 322, -1, uuid);
    fubenJoin(ctx, room, d, 322, uuid);
  },
  // 794 大秘境房 同意/拒绝申请（IntStrMsg{strValue playerId, intValue 0 同意/1 拒绝}）：无 resp → 空 ack。
  // 客户端 FubenApplyDlg.onCheckApply/onCheckAllApply 走 794（普通房走 312），回包后自己再发 786 刷新列表。
  794: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    if (!room) return ackCode(ctx, 794, -1, uuid);
    if (p && room.leaderId !== p.id) return ackCode(ctx, 794, -1, uuid);
    const agree = Number(d?.intValue ?? 0) === 0;
    const targetId = String(d?.strValue ?? '');
    const n = dealApplies(room, targetId, agree);
    ackCode(ctx, 794, 0, uuid);
    if (agree) {
      for (const [id, st] of room.applies) {
        if (st !== 1) continue;
        if (isMember(room, id)) for (const c of ctxsOfPlayer(id)) { c.roomId = room.roomId; mpJoin(c); }
      }
    } else {
      for (const c of ctxsOfPlayer(targetId)) c.roomId = '';
    }
    broadcastRoom(room, ctx);
    pushFubenApply(room);
    ctx.log("FUBEN APPLY DEAL " + room.roomId + " " + (agree ? "agree" : "reject") + " " + (targetId || "*") + " n=" + n);
  },
  // 796 大秘境房 切换加入方式（IntStrMsg{strValue roomId, intValue 0 自由加入/1 申请加入} → IntStrMsg{strValue, intValue}）。
  // 客户端 onToggleEvent 用回包 intValue 写 roomData.join，所以必须回显。
  796: (d, ctx, uuid) => {
    const room = getRoom(String(d?.strValue ?? ctx.roomId ?? ''));
    if (!room) return ctx.send(796, null, -1, uuid);
    const v = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    room.join = v;
    room.autoAgree = v === 1 ? 0 : 1;
    ctx.send(796, { strValue: room.roomId, intValue: room.join }, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("FUBEN JOIN MODE " + room.roomId + " join=" + room.join);
  },
  // 327 / 1072 伙伴列表（无 req → Partners）：普通房与木桩房各用一号，载荷完全一样。
  // 1072 是木桩（XunlianDlg 打开的木桩房间），客户端 FubenRoomDlg.refresh 里按 roomData.mapId 选号。
  327: (d, ctx, uuid) => {
    ctx.send(327, partnersPayload(), 0, uuid);
    ctx.log("FUBEN PARTNERS 327 " + (ctx.player?.name ?? '?') + " n=" + partnerCatalog().length);
  },
  1072: (d, ctx, uuid) => {
    ctx.send(1072, partnersPayload(), 0, uuid);
    ctx.log("FUBEN PARTNERS 1072 " + (ctx.player?.name ?? '?') + " n=" + partnerCatalog().length);
  },
  // 200 伙伴技能预设（IntMsg{it scene} → SkillYuSheList）：id = 伙伴 playerId，客户端按 id 反查列表项。
  200: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(200, null, -1, uuid);
    const scene = Number(d?.it ?? 1);
    const room = getRoom(String(ctx.roomId ?? ''));
    const ids = room && room.robots.length ? room.robots.map((g) => g.gid) : partnerCatalog().map((r) => r.gid);
    ctx.send(200, skillYuShePayload(p.id, ids, scene || 1), 0, uuid);
    ctx.log("FUBEN SKILL PRESET " + p.name + " scene=" + scene + " n=" + ids.length);
  },
  // 2097 切换伙伴出战方案（IntStrMsg{intValue 方案序号, strValue 伙伴id}，HOT 无 resp → 只回 code）。
  //   客户端回调判额外参数而非 code，真正生效靠随后补推的 S2C_199。
  2097: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2097, 0, uuid);
    const p = ctx.player;
    const r = hjParseProgram(d);
    if (!p || !r.ok) { ackCode(ctx, 2097, -1, uuid); ctx.log('HJZC 2097 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    if (!psSet(p, 'skill', 0, r.partnerId, r.idx)) {
      ackCode(ctx, 2097, -1, uuid);
      ctx.log('HJZC 2097 miss ' + p.name + ' id=' + r.partnerId + ' idx=' + r.idx);
      return;
    }
    world.save();
    ackCode(ctx, 2097, 0, uuid);
    ctx.send(199, psPayload(r.idx, 0, r.partnerId), 0, 0);
    ctx.log('HJZC 2097 ' + p.name + ' id=' + r.partnerId + ' idx=' + r.idx);
  },
  // 199 / 1300 伙伴方案上场（Int2StrMsg{intValue 方案序号, intValue2 scene, strValue 伙伴id}）。
  // 客户端 SkillPartnerOptionsView / MagicPartnerOptionsView 选方案后发；S2C_199/1300 回显同 scene+伙伴id
  // 即被 onSkillSetUsed / onMoNengUsed 认作成功，队友视图（FubenHuobanView / ArenaSignUpDlg / WorldBossSubView）
  // 也靠这条推送更新 skillIdx。旧表没有 199/1300 类型 → 空 ack。
  199: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 199, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(199, null, -1, uuid);
    const id = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const scene = Number(d?.intValue2 ?? 0);
    if (!psSet(p, 'skill', scene, id, idx)) {
      ctx.log('PARTNER SLOT 199 miss ' + p.name + ' id=' + (id || '-') + ' idx=' + idx + ' scene=' + scene);
      return ctx.send(199, null, -1, uuid);
    }
    world.save();
    const body = psPayload(idx, scene, id);
    ctx.send(199, body, 0, uuid);
    for (const c of scenePeersOf(ctx)) if (c !== ctx) c.send(199, body, 0, 0);
    ctx.log('PARTNER SLOT 199 ' + p.name + ' id=' + id + ' idx=' + idx + ' scene=' + scene);
  },
  1300: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1300, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1300, null, -1, uuid);
    const id = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const scene = Number(d?.intValue2 ?? 0);
    if (!psSet(p, 'moneng', scene, id, idx)) {
      ctx.log('PARTNER SLOT 1300 miss ' + p.name + ' id=' + (id || '-') + ' idx=' + idx + ' scene=' + scene);
      return ctx.send(1300, null, -1, uuid);
    }
    world.save();
    const body = psPayload(idx, scene, id);
    ctx.send(1300, body, 0, uuid);
    for (const c of scenePeersOf(ctx)) if (c !== ctx) c.send(1300, body, 0, 0);
    ctx.log('PARTNER SLOT 1300 ' + p.name + ' id=' + id + ' idx=' + idx + ' scene=' + scene);
  },
  // 328 伙伴入队（IntStrMsg{strValue 伙伴id, intValue 方案序号}）：回调 0 后客户端 onJoinedSucc 刷房态。
  328: (d, ctx, uuid) => {
    const p = ctx.player;
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.strValue ?? '');
    const prog = Number(d?.intValue ?? 0);
    if (!p || !room || !gid) return ackCode(ctx, 328, -1, uuid);
    if (!addRobotToRoom(room, gid)) {
      ctx.log("FUBEN HUOBAN JOIN MISS " + room.roomId + " " + gid);
      return ackCode(ctx, 328, -1, uuid);
    }
    if (prog) setProgramIndex(p.id, gid, prog);
    ackCode(ctx, 328, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("FUBEN HUOBAN JOIN " + room.roomId + " " + gid + " prog=" + prog + " (" + room.members.length + "+" + room.robots.length + "/" + room.playersNum + ")");
  },
  // 329 伙伴离队（IdMsg{str 伙伴id}）：FubenRoomDlg 移除按钮。
  329: (d, ctx, uuid) => {
    const room = getRoom(String(ctx.roomId ?? ''));
    const gid = String(d?.str ?? '');
    if (!room || !gid) return ackCode(ctx, 329, -1, uuid);
    const ok = removeRobotFromRoom(room, gid);
    ackCode(ctx, 329, ok ? 0 : -1, uuid);
    if (ok) broadcastRoom(room, ctx);
    ctx.log("FUBEN HUOBAN LEAVE " + room.roomId + " " + gid + " ok=" + ok);
  },
  // 334 / 1081 切换伙伴技能方案（IntStrMsg{strValue 伙伴id, intValue 方案}）：普通房 / 木桩各一号。
  334: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 334, -1, uuid);
    const idx = setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 334, 0, uuid);
    ctx.log("FUBEN SKILL SWITCH 334 " + p.name + " " + gid + " -> " + idx);
  },
  1081: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1081, -1, uuid);
    const idx = setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1081, 0, uuid);
    ctx.log("FUBEN SKILL SWITCH 1081 " + p.name + " " + gid + " -> " + idx);
  },
  // 341 组队入口开关（IdMsg{str mapId} → Int2Msg{it1}）：it1 = 该图我房当前人数。
  // 客户端 FubenCreateRoom2Dlg 里 btnNotChoose.active = it1 < 5，且 label 显示「还需 5-it1 人」；
  // 单机满不了 5 人，回 5 会让「去组队」按钮常亮提示缺人 → 这里按真实人数回。
  341: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? '');
    const room = allRooms().find((r) => r.leaderId === String(ctx.player?.id ?? '') && (!mapId || r.mapId === mapId));
    const it1 = room ? room.members.length + room.robots.length : 0;
    ctx.send(341, { it1, it2: 0 }, 0, uuid);
    ctx.log("FUBEN TEAM MODE 341 map=" + (mapId || '*') + " players=" + it1);
  },
  // 1071 木桩队伍（IntMsg{it 5} → MzTeam）：木桩没有独立房态，这条 MzTeam 就是客户端眼里的「房间」。
  1071: (d, ctx, uuid) => {
    // 第 191 轮：OLD 表 msgmap resp[1071]=undefined ⇒ ctx.send 会抛「no response type for msgId 1071」
    // 并丢帧（服务端实测 2 次 encode 失败）。旧表客户端只能收到 14 字节空 ack，如实返回 code=0。
    if (!isHot()) {
      ctx.log('FUBEN MUZHUANG TEAM OLD 表无 1071 resp 类型，仅 ack');
      return ackCode(ctx, 1071, 0, uuid);
    }
    const p = ctx.player;
    if (!p) return ctx.send(1071, null, -1, uuid);
    const body = mzTeamPayload(p);
    ctx.send(1071, body, 0, uuid);
    // 第 191 轮：1079 木桩队伍成员（MzTeam）。客户端 TeamFubenManager.teamFubenMuZhuangPlayerArr(t)
    // 直接吃 MzTeam 载荷，与 1071 同源；OLD 无 1079 resp ⇒ 仅 HOT 下发。
    if (isHot()) ctx.push(1079, body, 0, 0);
    ctx.log("FUBEN MUZHUANG TEAM " + p.name + " n=" + body.playerInfo.length + " mzId=" + (body.mzId || '-') + " it=" + Number(d?.it ?? 0));
  },
  // 1073 木桩加伙伴（Int2StrMsg{strValue 伙伴id, intValue2 方案} → MzTeam）：入队成功后回最新队伍。
  1073: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1073, null, -1, uuid);
    const ok = mzAdd(p, gid);
    if (ok && Number(d?.intValue2 ?? 0)) setProgramIndex(p.id, gid, Number(d.intValue2));
    ctx.send(1073, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("FUBEN MUZHUANG JOIN " + p.name + " " + gid + " ok=" + ok);
  },
  // 1074 木桩移除伙伴（IntStrMsg{strValue 伙伴id} → MzTeam）。
  1074: (d, ctx, uuid) => {
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1074, null, -1, uuid);
    const ok = mzRemove(p, gid);
    ctx.send(1074, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("FUBEN MUZHUANG LEAVE " + p.name + " " + gid + " ok=" + ok);
  },
  // 1075 木桩开打（IdMsg{str mapId}）：置 startedAt 后推 S2C_1075（客户端 0==code 关界面进战斗）。
  1075: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1075, -1, uuid);
    const mapId = String(d?.str ?? 'fxlc1001');
    mzStart(p, mapId);
    ackCode(ctx, 1075, 0, uuid);
    // S2C_1075 是 IdMsg（客户端只读 code，回包即关界面进战斗），正文按 IdMsg 结构给 str
    for (const c of ctxsOfPlayer(p.id)) c.push(1075, { str: mapId }, 0, 0);
    ctx.log("FUBEN MUZHUANG START " + p.name + " map=" + mapId);
  },
  // 1076/1077 木桩选关开始/结束（IdMsg{str muzhuangID}，客户端只判 code，无 resp 类型 → 纯 ack）。
  // 1078 木桩队伍面板（IntMsg{it:5} → MzTeam）：与 1071 同一队态，热更表专用通道。
  1076: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1076, -1, uuid);
    const mapId = String(d?.str ?? '');
    mzStart(p, mapId);
    ackCode(ctx, 1076, 0, uuid);
    ctx.log("FUBEN MUZHUANG START 1076 " + p.name + " map=" + mapId);
  },
  1077: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1077, -1, uuid);
    mzEnd(p);
    ackCode(ctx, 1077, 0, uuid);
    ctx.log("FUBEN MUZHUANG END 1077 " + p.name);
  },
  1078: (d, ctx, uuid) => {
    // 老表没有 1078 的 resp 类型（连 msgmap 项都不存在），只回空 ack，避免 encode 失败。
    if (!isHot()) return ackCode(ctx, 1078, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1078, null, -1, uuid);
    const body = mzTeamPayload(p);
    ctx.send(1078, body, 0, uuid);
    ctx.log("FUBEN MUZHUANG TEAM 1078 " + p.name + " n=" + body.playerInfo.length + " mzId=" + (body.mzId || '-'));
  },
  // 1080 木桩伤害统计（无 req → MzHarmInfo）。客户端 HurtTongMuZhuangJi.btnClick 发无包体 C2S_1080，
  // HurtMuZhuangDetailedDlg 用 _listIndex 选行、HurtMuZhuangRecordDlg 直接铺 mzHarmList；
  // 老表没有 1080 的 resp 类型，isHot 关门回空 ack。
  1080: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1080, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1080, -1, uuid);
    const body = mzStatPayload(p);
    ctx.send(1080, body, 0, uuid);
    const rows = (body.mzHarmList as unknown[]) ?? [];
    ctx.log("MUZHUANG STAT 1080 " + p.name + " rows=" + rows.length);
  },
  // ---- 公会战（第 80 轮，HOT 表 GuildWar 家族 1101–1122；契约见 docs/guild-war-hot.md）----
  // 三处客户端硬约束：①1101.guildRank 必须是 GongHuiZhanData 的行号（GuildBattleItem.setData
  // 立刻 getData(GongHuiZhanData, guildRank).rankName，不判空）；②1108/1111 的 myServerId 必须形如
  // s1（GuildDuiJueDlg.onShowGuildInfo 走 match(/s(\d+)/)[1]）；③1103 槽位里的玩家必须在 279
  // 名册内（GuildPlayerBuZhenDlg → GuildManager.getPlayerInfo 只查 roleInfo，唯一写入点是 279）。
  279: (d, ctx, uuid) => {
    const p = ctx.player;
    const reqId = String(d?.str ?? "");
    if (!p) return ctx.send(279, { playerInfo: [], id: reqId, longValue: [] }, -1, uuid);
    ctx.send(279, gwAccPayload(p, reqId), 0, uuid);
    ctx.log("GUILD WAR ROSTER " + p.name + " req=" + (reqId || "-") + " n=" + gwRoster(p).length);
  },
  // 1101 活动信息（IdMsg{str guildId} → GuildActivityInfo）：顺带推进阶段（报名够人转战斗、超时/次数用尽结算）
  1101: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      ctx.send(1101, gwActivityPayload(null, gwEmptyState(), 0), 0, uuid);
      return ctx.log("GUILD WAR ACTIVITY no-guild id=" + String(d?.str ?? "-"));
    }
    let changed = gwTick(p, st);
    if (gwMaybeStartBattle(st, p.guild?.members.length ?? 0)) changed = true;
    if (changed) world.save();
    ctx.send(1101, gwActivityPayload(p, st, p.guild?.members.length ?? 1), 0, uuid);
    ctx.log("GUILD WAR ACTIVITY " + st.guildId + " phase=" + st.phase + " sign=" + st.signPlayers.length + " star=" + st.star + " score=" + st.rankScore);
  },
  // 1102 报名（IntMsg{it} → JoinGuildWarInfo）：it=0 公会报名（会长/副会长，自己同时入列）、it=1 玩家报名
  1102: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1102, gwJoinPayload(null, gwEmptyState()), -1, uuid);
    const isGuildSign = Number(d?.it ?? 0) === 0;
    const me = p.guild?.members.find((m) => m.id === p.id);
    const isLeader = me?.rank === 1 || me?.rank === 2;
    if (isGuildSign && !isLeader) {
      ctx.send(1102, gwJoinPayload(p, st), -1, uuid);
      return ctx.log("GUILD WAR SIGN reject guild-sign not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
    }
    if (!gwSign(p, st, isGuildSign)) {
      ctx.send(1102, gwJoinPayload(p, st), -1, uuid);
      return ctx.log("GUILD WAR SIGN reject " + p.name + " guildSign=" + isGuildSign + " phase=" + st.phase + " settled=" + st.settled);
    }
    const started = gwMaybeStartBattle(st, p.guild?.members.length ?? 0);
    world.save();
    ctx.send(1102, gwJoinPayload(p, st), 0, uuid);
    broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR SIGN " + p.name + " guildSign=" + isGuildSign + " n=" + st.signPlayers.length + " phase=" + st.phase + (started ? " BATTLE-STARTED" : ""));
  },
  // 1103 我的队伍（IdMsg{str playerId} → GuildPlayerArray）：3 lane × 3 slot，空槽必须发 playerId:""
  1103: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1103, null, -1, uuid);
    const teams = gwTeamsOf(p);
    ctx.send(1103, gwPlayerArrayPayload(p, teams), 0, uuid);
    ctx.log("GUILD WAR MY TEAM " + p.name + " req=" + String(d?.str ?? "-") + " filled=" + teams.flat().filter(Boolean).length);
  },
  // 1104 我方队伍增删（Int3StrMsg{intValue 1 放/0 删, intValue2 lane, intValue3 slot, strValue playerId}；无 resp → 空 ack）
  1104: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(1104, uuid);
    const add = Number(d?.intValue ?? 0) === 1;
    const pid = String(d?.strValue ?? "");
    const lane = Math.min(2, Math.max(0, Number(d?.intValue2 ?? 0)));
    const slot = Math.min(2, Math.max(0, Number(d?.intValue3 ?? 0)));
    const ok = add ? gwSetTeamSlot(p, lane, slot, pid) : gwRemoveFromTeam(p, pid);
    if (ok) world.save();
    ackCode(ctx, 1104, ok ? 0 : -1, uuid);
    ctx.send(1103, gwPlayerArrayPayload(p, gwTeamsOf(p)), 0, 0);
    ctx.log("GUILD WAR TEAM " + (add ? "SET" : "DEL") + " " + p.name + " pid=" + (pid || "-") + " lane=" + lane + " slot=" + slot + " ok=" + ok);
  },
  // 1105 会长布阵（无 req → GuildLeaderArray）：4 条 lane 的槽位数来自 GongHuiZhanData.guildPKJobCount
  1105: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1105, null, -1, uuid);
    ctx.send(1105, gwLeaderArrayPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR LEADER ARRAY " + st.guildId + " lanes=" + gwLaneSlots(gwRankOfScore(st.rankScore)).join(",") + " sign=" + st.signPlayers.length);
  },
  // 1106 会长布阵增删（Int3StrMsg；无 resp → 空 ack + 1105 刷新）
  1106: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.ack(1106, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (!(me?.rank === 1 || me?.rank === 2)) {
      ackCode(ctx, 1106, -1, uuid);
      return ctx.log("GUILD WAR LANE reject not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
    }
    const add = Number(d?.intValue ?? 0) === 1;
    const pid = String(d?.strValue ?? "");
    const teamId = Number(d?.intValue2 ?? 0);
    const slot = Number(d?.intValue3 ?? 0);
    const ok = add ? gwAssignLane(p, st, teamId, slot, pid) : gwUnassignLane(st, pid);
    if (ok) world.save();
    ackCode(ctx, 1106, ok ? 0 : -1, uuid);
    ctx.send(1105, gwLeaderArrayPayload(p, st), 0, 0);
    broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR LANE " + (add ? "SET" : "DEL") + " " + p.name + " pid=" + (pid || "-") + " lane=" + teamId + " slot=" + slot + " ok=" + ok);
  },
  // 1107 一键布阵（req/resp 都没有 → 空 ack + 1105 刷新）
  1107: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ackCode(ctx, 1107, -1, uuid);
    if (p && st) {
      const me = p.guild?.members.find((m) => m.id === p.id);
      if (me?.rank === 1 || me?.rank === 2) {
        const n = gwAutoAllocate(p, st);
        world.save();
        ctx.send(1105, gwLeaderArrayPayload(p, st), 0, 0);
        ctx.log("GUILD WAR AUTO-ALLOCATE " + p.name + " placed=" + n);
      } else {
        ctx.log("GUILD WAR AUTO-ALLOCATE reject not-leader " + p.name + " rank=" + (me?.rank ?? "-"));
      }
    }
    ctx.ack(1107, uuid);
  },
  // 1108 进入战场（无 req → EnterBattleFieldInfo）：只读视图，结算由 1109 挑战次数/超时驱动
  1108: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1108, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    ctx.send(1108, gwBattleFieldPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR BATTLEFIELD " + st.guildId + " phase=" + st.phase + " teams=" + st.signPlayers.length + " myStar=" + st.star);
  },
  // 1109 发起挑战（Int3Str3Msg → GuildCrossRankList）：战斗期计一次挑战，次数用尽立即结算整轮
  1109: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1109, null, -1, uuid);
    const target = String(d?.strValue ?? "");
    const r = gwChallenge(p, st);
    if (r.ok) world.save();
    // 1113 与 1109 的先后不能换：客户端 dealMsg_1109 → onGuildTZSuccess 会立刻 showDlg(GuildBattleView)
    // 并播放 guildPKComList（只由 dealMsg_1113 写入），晚到就播空。
    if (r.ok && st.logs.length > 0) {
      const payload = gwCombatLogListOf(st, (id) => world.byId(id));
      for (const c of ctxsOfPlayer(p.id)) c.push(1113, payload, 0, 0);
      ctx.log('GUILD WAR 1113 push ' + p.name + ' logs=' + payload.logInfo.length);
    }
    ctx.send(1109, gwCrossRankPayload(p, st), r.ok ? 0 : -1, uuid);
    if (r.settled) broadcastGuildWar(st.guildId, ctx);
    ctx.log("GUILD WAR CHALLENGE " + p.name + " target=" + (target || "-") + " ok=" + r.ok + " n=" + st.challenges + " settled=" + st.settled + " star=" + st.star);
  },
  // 1110 单场战果详情（IdMsg{str logId} → GuildWarFightResult）
  1110: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    const logId = String(d?.str ?? "");
    if (!p || !st) {
      return ctx.send(1110, { battleType: 0, resultType: 0, itemList: [], id: logId, pkTime: 0, detail: [] }, -1, uuid);
    }
    ctx.send(1110, gwFightResultPayload(p, st, logId), 0, uuid);
    ctx.log("GUILD WAR FIGHT RESULT " + (logId || "-") + " logs=" + st.logs.length);
  },
  // 1111 战报（IntMsg{it} 0 进攻 / 1 防守 → GuildWarBattleLog）
  1111: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    const tab = Number(d?.it ?? 0) === 1 ? 1 : 0;
    if (!p || !st) return ctx.send(1111, null, -1, uuid);
    ctx.send(1111, gwBattleLogPayload(p, st, tab), 0, uuid);
    ctx.log("GUILD WAR BATTLE LOG " + st.guildId + " tab=" + tab + " n=" + st.logs.filter((l) => l.battleType === tab).length);
  },
  // 1114 个人战功榜（无 req → GuildWarPlayerRankInfo）
  1114: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      // 第253轮补漏：个人战功榜拒绝帧空壳 body→null（与 1103/1105/1109/1111/1115 同构）；探针与客户端均只在 code=0 读 body
      return ctx.send(1114, null, -1, uuid);
    }
    const body = gwRankPayload(p, st);
    ctx.send(1114, body, 0, uuid);
    ctx.log("GUILD WAR PLAYER RANK " + st.guildId + " n=" + body.guildWarRankPlayer.length + " myRank=" + body.myRank);
  },
  // 1115 公会段位榜（无 req → GuildWarRankInfo）
  1115: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) return ctx.send(1115, null, -1, uuid);
    const body = gwGuildRankPayload(p, st);
    ctx.send(1115, body, 0, uuid);
    ctx.log("GUILD WAR GUILD RANK " + st.guildId + " myRank=" + body.myRank + " star=" + st.star);
  },
  // 1116 宝库（无 req → GuildWarBoxList）：休战期（已结算）才 isBoxOpen=1
  1116: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1116, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    ctx.send(1116, gwBoxPayload(p, st), 0, uuid);
    ctx.log("GUILD WAR BOX " + st.guildId + " opened=" + st.boxesOpened + " isBoxOpen=" + (st.settled ? 1 : 0));
  },
  // 1117 开宝库（IntMsg{it 格子下标}；无 resp → 空 ack + 1116 刷新）
  1117: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (p && st) {
      const got = gwOpenBox(p, st, Number(d?.it ?? 0));
      if (got) {
        world.save();
        ctx.send(1116, gwBoxPayload(p, st), 0, 0);
        ctx.log("GUILD WAR BOX OPEN " + p.name + " idx=" + got.index + " tempId=" + got.itemInfo.tempId + " x" + got.itemInfo.count);
      } else {
        ctx.log("GUILD WAR BOX OPEN reject " + p.name + " idx=" + Number(d?.it ?? 0) + " opened=" + st.boxesOpened + " settled=" + st.settled);
      }
    }
    ctx.ack(1117, uuid);
  },
  // 第 187 轮：1112 公会战战报详情（IdMsg{str:战报 id} → GuildWarFightDetailList）
  // 数据源是 gwState.logs（1104 挑战结算时写入的 attacker/defender/Zhanli/pkTime），不是凭空造行；
  // 旧表 resp=undefined，故 isHot 门控空 ack。
  1112: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1112, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1112, -1, uuid);
    const body = guildWarDetailPayload(p, d?.str);
    ctx.send(1112, body, 0, uuid);
    ctx.log("GUILD WAR 1112 detail " + p.name + " req=" + String(d?.str ?? "-") + " n=" + body.detail.length);
  },
  // 1118 伙伴选择（无 req → GuildWarPartners）：与 279 同源，选中即可塞进 1104 的槽位
  1118: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1118, null, -1, uuid);
    const body = gwPartnersPayload(p);
    ctx.send(1118, body, 0, uuid);
    ctx.log("GUILD WAR PARTNERS " + p.name + " n=" + body.players.length);
  },
    // 1119 公会伙伴技能方案（IntStrMsg{strValue:伙伴id, intValue:方案序号} → hot 表无 resp）
  // 客户端回调是 (extra, payload, code)，只用 code==0，所以只能 ackCode。
  // OLD 表连 req 类型都没有 → decodeReq 恒 null，必须 isHot() 门后走空回执。
  // 伙伴 id 目录取 gwRoster(p)（1118 下发的就是自己 + 两个 '-hbN' 伙伴）。
  1119: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1119, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1119, -1, uuid);
    const roster = gwRoster(p).map((v) => v.playerMsg.id);
    const r = ga1119Apply(p, d, undefined, roster);
    if (!r.ok) {
      ctx.log("GUILD HUOBAN 1119 reject " + r.code + " " + r.reason + " partner=" + (r.partnerId || '-') + " idx=" + r.idx);
      return ackCode(ctx, 1119, r.code, uuid);
    }
    world.save();
    ackCode(ctx, 1119, 0, uuid);
    ctx.log("GUILD HUOBAN 1119 " + p.name + " " + r.partnerId + " -> " + r.idx);
  },
// 1120 活动日历（无 req → GuildWarDateList）：3 条，保证 findPhaseIndex 恒落在 0/1
  1120: (_d, ctx, uuid) => {
    const body = gwDatePayload();
    ctx.send(1120, body, 0, uuid);
    ctx.log("GUILD WAR DATE phase=" + body.currentPhase + " n=" + body.guildWarDateInfo.length);
  },
  // 1121 跨服列表（无 req → GuildServerList）
  1121: (_d, ctx, uuid) => {
    const body = gwServerPayload();
    ctx.send(1121, body, 0, uuid);
    ctx.log("GUILD WAR SERVER n=" + body.serverInfo.length);
  },
    // 1123 公会对决难度（IntStr2Msg{intValue:等级, strValue:对方id, strValue2:对方serverId} → IntMsg{it}）
  // intValue 是实际等级(80/100/120/150)，合法集由 GongHuiZhanConstData.diffPercentLv 派生。
  // 客户端回调是空函数，回执只作留痕；OLD 表无 req/resp 类型 → isHot 门 + 空 ack。
  1123: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1123, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1123, -1, uuid);
    const r = ga1123Apply(p, d);
    if (!r.ok) {
      ctx.log("GUILD DUIJUE 1123 reject " + r.code + " " + r.reason + " lv=" + r.level + " target=" + (r.targetId || '-') + " svr=" + (r.serverId || '-'));
      return ctx.send(1123, ga1123Resp(r), r.code, uuid);
    }
    world.save();
    ctx.send(1123, ga1123Resp(r), 0, uuid);
    ctx.log("GUILD DUIJUE 1123 " + p.name + " lv=" + r.level + " idx=" + r.levelIndex + " target=" + r.targetId + "@" + r.serverId);
  },
// 1122 上届战果（无 req → GuildPKResultInfo）：本服不跨服 → serverId 恒空，客户端据此不弹结算框
  1122: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? gwStateOf(p) : null;
    if (!p || !st) {
      return ctx.send(1122, null, -1, uuid);
    }
    if (gwTick(p, st)) world.save();
    const body = gwResultPayload(p, st);
    ctx.send(1122, body, 0, uuid);
    ctx.log("GUILD WAR RESULT " + st.guildId + " settled=" + st.settled + " star=" + st.star + " score=" + st.rankScore);
  },
  // ---- 第 82 轮：副本内视野与宝箱（server/src/copyscene.ts）----
  // 319 寻路坐标（IdMsg{str: 怪/采集点 tId} → Int2Msg{it1,it2}）：先查本连接活怪，再查刷怪表
  319: (d, ctx, uuid) => {
    const p = ctx.player;
    const tId = String(d?.str ?? '');
    const mapId = String(p?.mapId ?? '');
    const live = [...ctx.monsters.values()].find((m) => String(m.tId) === tId);
    const hit = live ?? (SPAWNS[mapId] ?? []).find((s) => String(s.tId) === tId);
    // 第 260 轮：剧情 BOSS 的跨图寻路。客户端 showSecondStage 是**在主城**发起
    //   sendMsgCallBack(C2S_319,{str:'Xs_Bs000001'})，拿到 it1/it2 后才 startAutoMoveToMap('jq1001',…)；
    //   若这里回主城坐标，玩家走不到剧情图。所以本图查不到该 tId 时用 plotSpawns 的落点兜底。
    const pt = hit ?? (tId === plotBossOf(PLOT_MAP) ? plotSpawns(PLOT_MAP)[0] : undefined);
    // 第 282 轮：客户端点「攻击」（skipBtn2 确认）后发 C2S_319 —— 这是剧本战斗的起跑信号，
    //   随后 startAutoMoveToMap 把玩家送到 BOSS 脚下自动战斗。
    if (mapId === PLOT_MAP && tId === plotBossOf(PLOT_MAP) && !ctx.plotScript) {
      const boss = [...ctx.monsters.values()].find((mm) => String(mm.tId) === tId && !mm.dead);
      ctx.plotScript = { startedAt: Date.now(), step: 0, bossId: String(boss?.id ?? '') };
      ctx.log('PLOT SCRIPT start boss=' + (boss?.id ?? '-') + ' steps=' + PLOT_SCRIPT.map((s) => s.atSec + 's/' + s.hpRate).join(','));
    }
    const m = getMap(mapId);
    const x = Math.round(Number(pt?.x ?? m?.x ?? 0)) || 0;
    const y = Math.round(Number(pt?.y ?? m?.y ?? 0)) || 0;
    ctx.send(319, { it1: x, it2: y }, 0, uuid);
    ctx.log("COPY GOTO " + (tId || "-") + " -> " + x + "," + y);
  },
  // 320 / 789 副本内视野（IdMsg{str: mapId} → CopyMapViewPlayer）：789 是大秘境版，额外带楼层与挑战标记
  320: (d, ctx, uuid) => {
    const body = copyViewPayloadFor(ctx);
    ctx.send(320, body, 0, uuid);
    ctx.log("COPY VIEW 320 req=" + String(d?.str ?? "") + " n=" + body.players.length);
  },
  789: (d, ctx, uuid) => {
    const body = copyViewPayloadFor(ctx);
    ctx.send(789, body, 0, uuid);
    ctx.log("COPY VIEW 789 req=" + String(d?.str ?? "") + " n=" + body.players.length + " challenge=" + Number(body.ischallenge ?? 0));
  },
  // 330 团本分车（IdMsg{str: mapId} → TeamFuBenPlayer）：一车 5 人、iszhuzhan 标主战
  330: (d, ctx, uuid) => {
    const p = ctx.player;
    const peers = scenePeersOf(ctx);
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const body = teamFubenBody(ctx as unknown as ScenePeer, peers as unknown as ScenePeer[], String(room?.leaderId ?? p?.id ?? ""));
    ctx.send(330, body, 0, uuid);
    ctx.log("TEAM FUBEN PLAYERS req=" + String(d?.str ?? "") + " n=" + body.players.length);
  },
  // 336 自己的死亡次数（无请求体 → IntMsg{it}）：客户端 selfDeadCount 用它决定复活弹窗
  336: (_d, ctx, uuid) => {
    const n = Number(ctx.player?.fubenDeaths ?? 0) || 0;
    ctx.send(336, { it: n }, 0, uuid);
    ctx.log("FUBEN SELF DEAD n=" + n);
  },
  // 189 一键亲交：C2S_339 IntMsg{it: verNum} —— HOT 才有 req；OLD 两表 resp 均为 null。
  // 客户端按钮只在 337 列表非空时可点；点完自己回灌 326/337/338，这里只负责发奖 + ack。
  339: (d, ctx, uuid) => {
    if (!isHot()) { ctx.ack(339, uuid); return; }
    const p = ctx.player;
    if (!p) { ctx.ack(339, uuid); return; }
    const ver = Number(d?.it ?? 0) || 0;
    const r = fcQingJiaoClaimAll(claimStateOf(p), String(p.id), fubenIds());
    if (r.ok) {
      p.fubenClaim = r.state;
      for (const row of r.rows) for (const b of row.resultList) grantDropRows(ctx, b.items);
      world.save();
    }
    ctx.ack(339, uuid);
    ctx.log(`QINJIAO ALL 339 ver=${ver} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} maps=${r.rows.length}`);
  },
  // 337 一键亲交（IntMsg{it: verNumTab} → YiJianQinJiaoResult）：189 起按账本出真实结果行
  // OLD 表 resp=null（send 会抛 no response type）→ 必须 ack；HOT 才回 YiJianQinJiaoResult。
  337: (d, ctx, uuid) => {
    if (!isHot()) { ctx.ack(337, uuid); return; }
    const p = ctx.player;
    const body = fcYiJianQingJiaoPayload(p ? claimStateOf(p) : {}, p ? String(p.id) : '', fubenIds());
    ctx.send(337, body, 0, uuid);
    ctx.log(`QINJIAO ALL 337 ver=${Number(d?.it ?? 0)} rows=${body.qinjiaoResult.length}`);
  },
  // ⚠ 338 在本 handler 表里重复定义：index.ts 后段的主界面握手版（MAINUI 338 mhCleanPayload）覆盖了本处，
  //   所以这里的亲交红点语义**当前不可达**（JS 对象字面量同键后写生效）。要让 338 回亲交红点必须合并进
  //   主界面那个块（会把可清理红点与亲交可交数取大者，改变主界面语义），本轮按「不猜产品意图」保留原样。
  //   亲交入口的可见性本来就由 326 的 isSatisfy 控制，不缺 338。
  // // 338 一键亲交红点（IntMsg{it} → IntMsg{it}）：0 = 没有可交
  // 338: (d, ctx, uuid) => {
  //   ctx.send(338, { it: 0 }, 0, uuid);
  //   ctx.log("QINJIAO RED ver=" + Number(d?.it ?? 0));
  // },
  // 203 战利品分配选择（AllocationChoose{currIndex,itemIndex,num}，两表均无 resp → 只能 ack）
  // 客户端三语义：num∈{10,100,1000,10000} 竞价；num==-1 放弃；num∈{0,1,2} 掷点。
  // 这里只落「谁在哪一行选了什么」，真发奖仍走既有 202（maybeFubenClear），218 从这本台账取「已落定的人」。
  203: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 203, -1, uuid);
    const key = fbAllocBattleKey(ctx, p);
    const r = ffAllocApply(fbAllocStateFresh(key), d, { playerId: String(p.id) });
    if (!r.ok) {
      ctx.log("FUBEN ALLOC 203 reject " + p.name + " reason=" + (r.reason ?? "-") + " cur=" + r.key);
      return ackCode(ctx, 203, -1, uuid);
    }
    fbAllocLedger.set(key, r.state);
    ctx.ack(203, uuid);
    ctx.log("FUBEN ALLOC 203 " + p.name + " kind=" + r.kind + " key=" + r.key + " cost=" + r.cost + " n=" + r.state.picks.length);
    // 第 189 轮 Batch-A5：203 落定后按同一本台账推 205 竞价日志 / 206 结果 / 208 行信息 / 216（HOT）英雄副战利品。
    // 客户端 FubenReward1Dlg 从不主动请求这四帧，只监听 —— 所以不再注册 keyed handler，全部走这里的真实事件点。
    const view = fpAllocView(r.state, String(p.mapId ?? ''), fbPlayerOf);
    const a5i = view.items.findIndex((it) => it.winner.value !== '' || it.playerBid.length > 0);
    if (a5i >= 0) {
      const lg = fpAllocationLog(view, a5i, 0, fbPlayerOf);
      if (lg.ok && lg.body) ctx.push(205, lg.body, 0, 0);
      // leftimeMs=0 ⇒ type=1（已出结果），不伪造倒计时；倒计时由 204 已有的真实窗口负责。
      const rs = fpAllocationRst(view, a5i, 0, fbPlayerOf);
      if (rs.ok && rs.body) ctx.push(206, rs.body, 0, 0);
      const li = fpAllocationItem(view, a5i);
      if (li.ok && li.body) ctx.push(208, li.body, 0, 0);
    }
    if (isHot()) {
      const room = getRoom(String(ctx.roomId ?? ''));
      const at = Math.min(2, Math.max(0, Number(room?.allocationType ?? 0) || 0));
      const dw = fpHeroDWLoot(view, 0, at, fbPlayerOf, true);
      if (dw.ok && dw.body) ctx.push(216, dw.body, 0, 0);
      // 第 191 轮：1511 英雄副本「独狼模式」战利品分配（客户端 TeamFubenManager 收到后开
      // TeamFuBenSoloRewardDlg 并关掉 TeamOtherRewardDlg）。同一份 HeroDWLootList 台账，
      // 仅在房间确实独占时补一帧；216 照旧发，双通道互不覆盖。OLD 表无 1511 resp ⇒ 仅 HOT。
      if (dw.ok && dw.body && room) {
        const solo = room.leaderId === p.id && room.members.length <= 1 && room.robots.length === 0;
        if (solo) ctx.push(1511, dw.body, 0, 0);
      }
    }
  },
  // 218 分配行已落定名单（无请求体 → GrillTeam{teamInfo}，HOT-only）
  // 客户端 refreshPersonReward 只读 teamInfo[i].strValue（== 玩家 id），且 teamInfo.length 无守卫
  // ⇒ 空数组在 defaults:false 下被整段省略 → 客户端收到 undefined 直接抛，必须至少 1 行（ffReadyTeamPayload 已兜底）。
  218: (_d, ctx, uuid) => {
    if (!isHot()) { ctx.ack(218, uuid); return; }
    const p = ctx.player;
    if (!p) { ctx.ack(218, uuid); return; }
    const st = fbAllocStateFresh(fbAllocBattleKey(ctx, p));
    const ids = Array.from(new Set(st.picks.map((x) => x.playerId)));
    ctx.send(218, ffReadyTeamPayload(ids), 0, uuid);
    ctx.log("FUBEN ALLOC 218 " + p.name + " ready=" + ids.length);
  },
  // 343 英雄副本宝箱（无请求体 → CopyBoxList）
  343: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(343, null, -1, uuid);
    const body = boxListBody(String(p.mapId ?? ""), p.fubenBoxes ?? [], {
      playerId: String(p.id), teamMode: 0, allocationType: 4,
    });
    ctx.send(343, body, 0, uuid);
    ctx.log("COPY BOX 343 " + String(p.mapId ?? "") + " n=" + body.boxes.length + " opened=" + (p.fubenBoxes ?? []).length);
  },
  // 727 团本宝箱（无请求体 → CopyBoxList）：teamMode=1 走团队红点，分配方式沿用房间
  727: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(727, null, -1, uuid);
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const body = boxListBody(String(p.mapId ?? ""), p.fubenBoxes ?? [], {
      playerId: String(p.id),
      teamMode: 1,
      allocationType: Number(room?.allocationType ?? 0) || 0,
      magnification: Number(room?.magnificationCount ?? 0) || 0,
    });
    ctx.send(727, body, 0, uuid);
    ctx.log("COPY BOX 727 " + String(p.mapId ?? "") + " n=" + body.boxes.length);
  },
  // 347 回放 / 再来一次 → 打开准备房（StartGame{mapId,roomId} → Room，HOT-only）
  // 客户端只发 {roomId}（无 mapId、无回调）⇒ mapId 只能从房间 / 当前所在图兜底。
  347: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(347, uuid);
    const p = ctx.player;
    if (!p) return ctx.ack(347, uuid);
    const req = ffParse347(d);
    let room = getRoom(req.roomId || String(ctx.roomId ?? ""));
    const mapId = String(room?.mapId || req.mapId || p.mapId || "");
    if (!mapId) return ctx.send(347, ffMinRoom({ mapId: "", leaderId: String(p.id) }), -1, uuid);
    if (!room) {
      room = createRoom(mapId, memberOf(p), {
        allocationType: 3,
        teamMode: ffMapVerNum(mapId) ? 1 : 0,
        join: 1,
        pushId: roomPushId(),
      });
      ctx.roomId = room.roomId;
      mpJoin(ctx);
      ctx.log("FUBEN REPLAY 347 create " + room.roomId + " map=" + mapId);
    }
    const chk = ffStartRoomCheck(fbRoomSlim(room), String(p.id));
    if (!chk.ok) {
      ctx.send(347, ffMinRoom({ roomId: room.roomId, mapId, leaderId: String(p.id) }), -1, uuid);
      ctx.log("FUBEN REPLAY 347 " + p.name + " reject=" + (chk.reason ?? "-") + " room=" + room.roomId);
      return;
    }
    if (room.launchedAt && chk.action === "enter") {
      room.launchedAt = 0;
      room.ready = [];
    }
    ctx.send(347, roomPayload(room, String(p.id)), 0, uuid);
    ctx.log("FUBEN REPLAY 347 " + p.name + " room=" + room.roomId + " action=" + chk.action + " alloc=" + room.allocationType);
  },
  // 348 准备 / 拒绝（JoinRoom{type 0 准备 / 1 拒绝, roomId}，两表均无 resp → 只能 ack）
  348: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 348, -1, uuid);
    const req = ffParse348(d);
    const room = getRoom(req.roomId || String(ctx.roomId ?? ""));
    const plan = ff348Plan(req, fbRoomSlim(room), String(p.id));
    if (!room || plan.code !== 0) return ackCode(ctx, 348, -1, uuid);
    let dissolved = false;
    if (plan.action === "ready") {
      // r321：与 705/305/793 统一为 0=准备 / 1=拒绝
      setReadyOf(room, String(p.id), 0);
    } else if (plan.leave) {
      if (!room.rejects.includes(String(p.id))) room.rejects.push(String(p.id));
      dissolved = leaveRoom(room, String(p.id)).dissolved;
      ctx.roomId = "";
      mpLeave(ctx);
      if (dissolved) removeRoom(room.roomId);
    }
    ackCode(ctx, 348, 0, uuid);
    if (plan.broadcast && !dissolved) {
      broadcastRoom(room, ctx);
      maybeLaunchRoom(room, ctx);
    }
    ctx.log("FUBEN READY 348 " + p.name + " " + (plan.action ?? "-") + " room=" + room.roomId + " ready=" + room.ready.length + " dissolved=" + (dissolved ? 1 : 0));
  },
  // 346 再来一次 / 战斗回放（无请求体 → Room）：有房回房态，单刷回最小可用 Room
  346: (_d, ctx, uuid) => {
    const p = ctx.player;
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    if (room) return ctx.send(346, roomPayload(room, String(p?.id ?? "")), 0, uuid);
    ctx.send(346, {
      roomId: "", leaderId: String(p?.id ?? ""), allocationType: 4, teamMode: 0,
      reject: [], daoshi: [], ceng: 0, isChallenge: 0, miJingSeason: 0,
    }, 0, uuid);
    ctx.log("FUBEN REPLAY solo " + String(p?.id ?? "-"));
  },
  // 541 采集（IdMsg{str: menId} → IntStrMsg{intValue: 成功, strValue: menId}）
  541: (d, ctx, uuid) => {
    const menId = String(d?.str ?? "");
    // 第 263 轮收紧：intValue=1 要求 id 真实存在于 CollectData（官方采集物表），不再「非空即成功」。
    //   CollectData 的 mapId 列 87 行全空 ⇒ 只能做到「id 存在」这一层判据（不绑定地图）；
    //   客户端 collectResp() 不读回包 ⇒ 零客户端回归。
    const ok = collectExists(menId);
    ctx.send(541, { intValue: ok ? 1 : 0, strValue: menId }, 0, uuid);
    ctx.log("COPY COLLECT " + (menId || "-") + (ok ? " known=1" : " unknown=0"));
  },
  // 571 篝火升级（IntMsg{it: verNum 0 经典 / 1 TBC} → GouHuoMsg 全量）。
  //   客户端 BonFireDlg.onClickUpgrade 只发 {it: version}；gouhuoSkill 恒非空避免 refreshList 崩。
  571: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 571, -1, uuid);
    const r = gouParseUpgrade(d);
    if (!r.ok) { ackCode(ctx, 571, -1, uuid); ctx.log('BONFIRE 571 bad-ver ' + p.name); return; }
    const up = gouUpgrade(String(p.id), r.ver);
    if (!up.ok) {
      ackCode(ctx, 571, -1, uuid);
      ctx.log('BONFIRE 571 reject ' + p.name + ' ver=' + r.ver + ' ' + up.reason);
      return;
    }
    ctx.send(571, gouPayload(String(p.id), r.ver), 0, uuid);
    for (const s of up.unlocked) ctx.send(574, gouSkillPayload(s.skillId, s.skillLv, s.loot, r.ver), 0, 0);
    // 第 189 轮 Batch-A7：572 掉率 / 573 经验 —— 客户端是覆盖赋值，必须传绝对值（up.unlocked[].loot 与 574 同源）
    if (isHot()) {
      for (const s of up.unlocked) {
        const loot = a7GouLootPayload(s.skillId, s.loot, r.ver);
        if (!loot.ok) { ctx.log('A7 572 skip ' + s.skillId + ' ' + loot.reason); continue; }
        ctx.push(572, loot.body, 0, 0);
      }
      const ex = a7GouExpPayload(up.state.exp, r.ver);
      if (ex.ok) ctx.push(573, ex.body, 0, 0);
      else ctx.log('A7 573 skip ' + ex.reason);
    }
    ctx.log('BONFIRE 571 ' + p.name + ' ver=' + r.ver + ' lv=' + up.state.lv + ' exp=' + up.state.exp + ' unlock=' + up.unlocked.length);
  },
  // 752/1417/1496/1642/1786/1822/1843 特殊副本倒计时（NianShouMapMsg{hpRate, closeTime 秒}）
  752: (_d, ctx, uuid) => replyNianShou(ctx, 752, uuid),
  1417: (_d, ctx, uuid) => replyNianShou(ctx, 1417, uuid),
  1496: (_d, ctx, uuid) => replyNianShou(ctx, 1496, uuid),
  1642: (_d, ctx, uuid) => replyNianShou(ctx, 1642, uuid),
  1786: (_d, ctx, uuid) => replyNianShou(ctx, 1786, uuid),
  1822: (_d, ctx, uuid) => replyNianShou(ctx, 1822, uuid),
  1843: (_d, ctx, uuid) => replyNianShou(ctx, 1843, uuid),
  // 277 帮派 Boss 地图页（无请求体 → BangPaiBossMap）：currHp 按公会等级取 GuildBossData 行
  // r320 Stage 1（拍板 4）：277 改读该公会自己的真实台账 —— 旧实现用 guildBossMapBody(lv)
  // 恒返回满血/满宝箱，且倒计时走 copyscene 的全局 eventDeadlines['gboss:<rowId>']，
  // 公会 A 的场次窗口会被公会 B 复用（跨公会串扰）。现在 currHp = bossHp - slot.dmg、
  // surplusBoxNum = maxChest - slot.box、lefttime 按 `guildId:rowId` 独立记账。
  277: (_d, ctx, uuid) => {
    const p = ctx.player;
    const lv = Number(p?.guild?.lv ?? 0) || 0;
    const mapId = String(p?.mapId ?? '') || undefined;
    // 未进 Boss 图时按「当前图 → 兜底第一行」取；进了 fbp00X 就精确到那张图
    const body = gbMapState(p, mapId);
    ctx.send(277, body, 0, uuid);
    ctx.log("GUILD BOSS MAP lv=" + lv + " hp=" + body.currHp + " box=" + body.boxNum
      + " surplus=" + body.surplusBoxNum + " left=" + body.lefttime);
  },
  // 781 大秘境面板（IntMsg{it: verNumTab} → DaMiJingInfo）
  781: (d, ctx, uuid) => {
    const body = daMiJingBody(Number(d?.it ?? 0));
    ctx.send(781, body, 0, uuid);
    ctx.log("DAMIJING INFO ver=" + Number(d?.it ?? 0) + " season=" + curSeason() + " maps=" + body.damijinglist.length);
  },
  // 803 赛季号（IntMsg{it: 客户端版本号} → IntStrMsg{intValue: 赛季}）
  803: (d, ctx, uuid) => {
    const body = seasonBody();
    ctx.send(803, body, 0, uuid);
    ctx.log("DAMIJING SEASON ver=" + Number(d?.it ?? 0) + " -> " + body.intValue);
  },
  // ── 第 140 轮：大秘境 DamiJing 十三号族 ─────────────────────────────────
  // 317/795 开局准备倒计时（无请求体 → IntMsg{it: 毫秒}）：FubenEnterDlg.initTime 用
  // progBar.progress = leftTime / ConstLeftTime（ConstantData FubenReadyTime = 20000）并每秒减 1000；
  // it 为 0 会立刻 onClickCloseBtn + SCRIPTFANYI000936（准备超时）→ 必须给正毫秒。
  317: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 317, 0, uuid);
    ctx.send(317, { it: dmjReadyMs() }, 0, uuid);
    ctx.log("DAMIJING READY 317 ms=" + dmjReadyMs());
  },
  795: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 795, 0, uuid);
    ctx.send(795, { it: dmjReadyMs() }, 0, uuid);
    ctx.log("DAMIJING READY 795 ms=" + dmjReadyMs());
  },
  // 790 打开大秘境房间（IdMsg{str: roomId} → Room）：客户端 0==code 才开 FubenRoomDlg，
  // 回包必须是完整 Room（playersNum 与 playerInfo 长度一致）
  790: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 790, 0, uuid);
    const room = getRoom(String(d?.str ?? ctx.roomId ?? ""));
    if (!room) return ackCode(ctx, 790, -1, uuid);
    ctx.send(790, roomPayload(room, String(ctx.player?.id ?? "")), 0, uuid);
    ctx.log("DAMIJING ROOM 790 " + room.roomId + " map=" + room.mapId + " n=" + room.members.length);
  },
  // 792 BOSS 信息（IdMsg{str: mapId}）：hot 表没有响应类型 → 空帧推送（ProtoUtil.decode 恒 null）
  792: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 792, 0, uuid);
    ctx.push(792, null, 0, uuid);
    ctx.log("DAMIJING BOSS 792 ack");
  },
  // 793 准备/取消准备（JoinRoom{mapId,roomId,type}；0=准备 / 1=取消；proto3 省略 0）：无响应类型 → 空帧 + 全房广播
  793: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 793, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 793, -1, uuid);
    const room = getRoom(String(d?.roomId ?? ctx.roomId ?? ""));
    if (!room || !isMember(room, pl.id)) return ackCode(ctx, 793, -1, uuid);
    const ready = setReadyOf(room, pl.id, d?.type === undefined ? 0 : Number(d.type));
    ctx.push(793, null, 0, uuid);
    broadcastRoom(room, ctx);
    ctx.log("DAMIJING READY 793 " + room.roomId + " " + pl.name + " -> " + ready);
    maybeLaunchRoom(room, ctx);
  },
  // 798 BOSS 实时血量（IdMsg{str: mapId} → DmjCopyMapMonster）：bossInfo 必须 >= 1 行
  // （FubenView 直接读 bossInfo[0].death），leftime 必须是能 Number 的字符串
  798: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 798, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 798, -1, uuid);
    const mapId = String(d?.str ?? pl.mapId ?? "");
    const body = dmjBossInfoPayload(mapId, [...ctx.monsters.values()], { allocationType: 4, teamMode: 0 });
    ctx.send(798, body, 0, uuid);
    ctx.log("DAMIJING BOSS 798 " + mapId + " n=" + body.bossInfo.length + " box=" + body.boxCount);
  },
  // 801 成就面板（无请求体 → IntStrList{str: 进度, list: [{strValue: 成就id, intValue: 0/1/2}]}）
  801: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 801, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 801, -1, uuid);
    const body = dmjAchPayload(pl, String(pl.mapId ?? ""));
    ctx.send(801, body, 0, uuid);
    ctx.log("DAMIJING ACH 801 points=" + body.str + " n=" + body.list.length);
  },
  // 802 领成就奖励（IdMsg{str: 成就id}）：无响应类型 → 空帧；领完客户端会重发 801
  802: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 802, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 802, -1, uuid);
    const res = dmjAchClaim(pl, String(d?.str ?? ""), String(pl.mapId ?? ""));
    if (res.ok && res.row) {
      for (const rw of dmjParseRewards(res.row.rewards)) {
        if (rw.tempId === "10004") pl.gold += rw.count;
        else if (rw.tempId === "10002") pl.money += rw.count;
        else { addItemToBag(ctx, rw.tempId, rw.count); pushItemStock(ctx, pl, rw.tempId); }
      }
      world.save();
    }
    ctx.push(802, null, res.ok ? 0 : -1, uuid);
    ctx.log("DAMIJING ACH CLAIM " + String(d?.str ?? "-") + " -> " + res.reason);
  },
  // 804 排行榜（无请求体 → DreamRankResp）：DreamRankPlayer 为空时客户端显示未上榜
  804: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 804, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 804, -1, uuid);
    const body = dmjRankPayload(pl, String(pl.mapId ?? ""));
    ctx.send(804, body, 0, uuid);
    ctx.log("DAMIJING RANK 804 rows=" + body.DreamRankPlayer.length + " my=" + body.myRank);
  },
  // 805 周榜（IntMsg{it: 赛季 verNum} → DmjWeekRank）：mapId 必须命中 FubenConfig
  805: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 805, 0, uuid);
    const pl = ctx.player;
    if (!pl) return ackCode(ctx, 805, -1, uuid);
    const body = dmjWeekPayload(pl, Number(d?.it ?? 0));
    ctx.send(805, body, 0, uuid);
    ctx.log("DAMIJING WEEK 805 " + body.mapId + " ceng=" + body.curWeekCeng);
  },
  // 1063 团本在场刷新（无请求体 → Int2Msg）：客户端收到 330 后必发，回当前人数
  1063: (_d, ctx, uuid) => {
    const n = scenePeersOf(ctx).length;
    ctx.send(1063, { it1: n, it2: 0 }, 0, uuid);
    ctx.log("TEAM FUBEN REFRESH n=" + n);
  },
  // ---- 第 189 轮 Batch-B3c：道士 1061 任务/身份/称号（IdMsg{str=DaoShiRenWuData.id} → IdMsg）----
  // 三个发送点（身份/称号/任务领取）都发该表的行 id；成功后推 S2C_1062 让客户端按 id 覆盖行状态。
  // 副本通关三族没有服务端台账 → 这些行返回 needsState(-4)，不伪造进度。
  1061: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1061, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1061, -1, uuid);
    const r = dspDaoshiClaim(p, d?.str);
    if (!r.ok) {
      ctx.log('Daoshi 1061 reject ' + String(r.code) + ' id=' + String(r.id ?? '') + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 1061, r.code, uuid);
    }
    for (const a of r.awards) addItemToBag(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1061, dspDaoshiPayload(0, r.id), 0, uuid);
    const row = dspDaoshiRowPayload(p, r.id);
    if (row) ctx.push(1062, row, 0, 0);
    ctx.log('Daoshi 1061 ' + p.name + ' id=' + r.id + ' -> ' + (r.awards.map((a) => a.tempId + 'x' + a.count).join(',') || '(无奖励)'));
  },
  // 1131 邀请面板（空包 → IntStrMsgList）：list 至少 1 行（客户端直接 forEach，null 会抛），
  // hdEndTime 是毫秒字符串；人数按 invite.invitedBy 反推。
  1131: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1131, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1131, -1, uuid);
    const invited = dspInvitedCountOf(world.allPlayers(), p.id);
    const body = dspInvitePayload(p, Date.now(), undefined, invited);
    ctx.send(1131, body, 0, uuid);
    ctx.log('Invite 1131 ' + p.name + ' code=' + String(body.list[0]?.strValue ?? '-') + ' invited=' + invited + ' tiers=' + body.list.length);
  },

  // 124 激活开关（IntMsg{it: 当前值} → IntMsg{it}）：客户端把回包取反存成新状态（1==it?0:1）
  124: (d, ctx, uuid) => {
    const p = ctx.player;
    const sent = Number(d?.it ?? 0) ? 1 : 0;
    if (p) { p.fubenJiHuo = sent ? 0 : 1; world.save(); }
    ctx.send(124, { it: sent ? 1 : 0 }, 0, uuid);
    ctx.log("FUBEN JIHUO sent=" + sent + " -> " + (sent ? 0 : 1));
  },
  // 1512 团本援战按钮（无请求体 → IdMsg）：客户端只判 code，str 恒空
  1512: (_d, ctx, uuid) => ctx.send(1512, { str: "" }, 0, uuid),
  // 2053 投掷道具（IdMsg{str: tempId}，无响应类型）：只回空 ack
  2053: (d, ctx, uuid) => {
    ctx.ack(2053, uuid);
    ctx.log("COPY THROW " + String(d?.str ?? "-"));
  },
  // ==== 第 83 轮：纷争魔塔（GuildMoTa 1401/1402/1403/1418/1420/1422/1424/1426/1427/1164）====
  // 客户端语义与硬约束全部写在 server/src/mota.ts 顶部注释里。阶段机与公会战一致是「压缩周期」，
  // 由 MOTA_SIGN_MS / MOTA_PRE_MS / MOTA_READY_MS / MOTA_MATCH_MS / MOTA_REST_MS 控制（默认 10/10/3/20/5 分钟）。
  // 1401 活动信息（IdMsg{str guildId} → GuildMoTaInfo）：顺带推进阶段
  1401: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) {
      ctx.send(1401, motaActivityPayload(null, motaEmptyState(), 0), 0, uuid);
      return ctx.log('MOTA ACTIVITY no-guild id=' + String(d?.str ?? '-'));
    }
    if (motaTickNotice(st, ctx)) world.save();
    ctx.send(1401, motaActivityPayload(p, st, p.guild?.members.length ?? 1), 0, uuid);
    ctx.log('MOTA ACTIVITY ' + st.guildId + ' phase=' + st.phase + ' sign=' + st.signPlayers.length + ' ceng=' + st.ceng + ' score=' + st.guildScore);
  },
  // 1402 报名（IntMsg{it}：it=1 玩家报名 / it=0 公会报名 → SignUpGuildMoTaInfo）
  1402: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const body = (q: typeof p, s: typeof st) => ({
      isGuildSignUp: s?.guildSign ? 1 : 0,
      isPlayerSignUp: q && s && s.signPlayers.includes(String(q.id)) ? 1 : 0,
      signUpCount: s ? s.signPlayers.length : 0,
      closeTime: s ? String(Math.max(0, s.phaseEndsAt - Date.now())) : '0',
    });
    if (!p || !st) return ctx.send(1402, body(null, null), -1, uuid);
    const isGuildSign = Number(d?.it ?? 0) === 0;
    const me = p.guild?.members.find((m) => m.id === p.id);
    const isLeader = me?.rank === 1 || me?.rank === 2;
    if (isGuildSign && !isLeader) {
      ctx.send(1402, body(p, st), -1, uuid);
      return ctx.log('MOTA SIGN reject guild-sign not-leader ' + p.name + ' rank=' + (me?.rank ?? '-'));
    }
    if (!motaSign(p, st, isGuildSign)) {
      ctx.send(1402, body(p, st), -1, uuid);
      return ctx.log('MOTA SIGN reject ' + p.name + ' guildSign=' + isGuildSign + ' phase=' + st.phase + ' n=' + st.signPlayers.length);
    }
    world.save();
    ctx.send(1402, body(p, st), 0, uuid);
    broadcastMota(st.guildId, ctx);
    ctx.log('MOTA SIGN ' + p.name + ' guildSign=' + isGuildSign + ' n=' + st.signPlayers.length + ' phase=' + st.phase);
  },
  // 1403 名册/申请列表（IntMsg{it}：it=1 申请列表 / it=0 关闭面板 → GuildMoTaPlayerInfo）
  1403: (d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const infoType = Number(d?.it ?? 1);
    if (!p || !st) return ctx.send(1403, motaPlayerInfoPayload(null, motaEmptyState(), [], infoType), 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const views = motaViewsByIds(ctx, infoType === 1 ? motaApplyIds(st) : st.roster);
    ctx.send(1403, motaPlayerInfoPayload(p, st, views, infoType), 0, uuid);
    ctx.log('MOTA PLAYER INFO ' + p.name + ' type=' + infoType + ' n=' + views.length
      + ' apply=' + motaApplyIds(st).length + ' roster=' + st.roster.length + ' auto=' + st.autoAgree);
  },
  // 1404 入队审批（IntStrMsg{intValue:kind, strValue:playerId}，两表都没有 resp 类型）
  // 客户端 GuildMoTaApplyDlg / GuildMoTaTeamInfoDlg 的 addEvent(S2C_1404) 只判 code==0，然后重发 1403；
  // 所以成功路径必须 push 空帧（ctx.send 会抛 "no response type for msgId 1404"）。
  1404: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1404, 0, uuid);
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.push(1404, null, -1, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (!(me?.rank === 1 || me?.rank === 2)) {
      ctx.push(1404, null, -1, uuid);
      return ctx.log('MOTA APPLY reject not-leader ' + p.name + ' rank=' + (me?.rank ?? '-'));
    }
    if (motaTickNotice(st, ctx)) world.save();
    const kind = Number(d?.intValue ?? 0);
    const target = String(d?.strValue ?? '');
    const members = (p.guild?.members ?? []).map((m) => m.id);
    // 第 189 轮 Batch-A7：kind=5 的剔除集 = 调用前的「已报名但不在名册」= motaApplyIds（调用后这些人已消失）
    const drop5 = kind === 5 ? motaApplyIds(st).slice() : [];
    // 第 198 轮：kind=4「全部同意」只通知本次真正新增进名册的人
    const rosterBefore = st.roster.slice();
    const changed = motaApply(st, kind, target, members);
    if (changed) world.save();
    ctx.push(1404, null, changed || kind === 4 || kind === 5 ? 0 : -1, uuid);
    ctx.log('MOTA APPLY ' + p.name + ' kind=' + kind + ' target=' + (target || '-')
      + ' changed=' + (changed ? 1 : 0) + ' apply=' + motaApplyIds(st).length + ' roster=' + st.roster.length);
    if (changed) broadcastMota(st.guildId, ctx);
    // 第 198 轮：1416 三/四/五类 = 审批结果本身（入队成功 / 报名被拒 / 被移出）
    if (changed && isHot()) {
      if (kind === 1 || kind === 3) motaNoticeOne(target, MOTA_NOTICE_JOIN_OK, ctx);
      else if (kind === 2) motaNoticeOne(target, MOTA_NOTICE_JOIN_REJECT, ctx);
      else if (kind === 4) {
        for (const id of st.roster) if (!rosterBefore.includes(id)) motaNoticeOne(id, MOTA_NOTICE_JOIN_OK, ctx);
      } else if (kind === 5) {
        for (const id of drop5) motaNoticeOne(id, MOTA_NOTICE_JOIN_REMOVE, ctx);
      }
      ctx.log('MOTA NOTICE 1416 apply kind=' + kind + ' target=' + (target || '-'));
    }
    // 第 189 轮 Batch-A7：1419 只推当事人（客户端判 e.str==selfId 才弹「您已被移出纷争魔塔参赛队伍」）
    if (isHot() && changed) {
      const kicked = kind === 2 ? [target] : kind === 5 ? drop5 : [];
      for (const kid of kicked) {
        const one = a7MotaKickPayload(kid);
        if (!one.ok) continue;
        for (const kc of ctxsOfPlayer(kid)) if (kc.player) kc.push(1419, one.body, 0, 0);
      }
      if (kicked.length) ctx.log('A7 1419 kick ' + kicked.join(',') + ' kind=' + kind);
    }
  },
  // 1413 自动同意开关（IntMsg{it:0|1}；无 resp 类型 → 空 ack，回显走 1403.isAutoAgree）
  1413: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1413, 0, uuid);
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.ack(1413, uuid);
    const me = p.guild?.members.find((m) => m.id === p.id);
    if (me?.rank === 1 || me?.rank === 2) {
      if (motaTickNotice(st, ctx)) world.save();
      st.autoAgree = Number(d?.it ?? 0) === 1 ? 1 : 0;
      world.save();
      ctx.log('MOTA AUTO ' + p.name + ' auto=' + st.autoAgree);
    }
    ctx.ack(1413, uuid);
  },
  // 1418 战场信息（无 req → GuildMoTaBossInfo）：Boss / 资源点 / 在场玩家 / 剩余秒数 / 积分
  1418: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1418, motaBossPayload(null, motaEmptyState(), []), 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const peers = motaPeerList(ctx);
    ctx.send(1418, motaBossPayload(p, st, peers), 0, uuid);
    ctx.log('MOTA BOSS INFO ' + p.name + ' ceng=' + st.ceng + ' peers=' + peers.length);
  },
  // 1420 战场广播（无 req → GuildMoTaBroadcastInfo）：客户端直接读 .length，空也必须发数组
  1420: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1420, { guildMoTaBroadcast: [] }, 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const peers = motaPeerList(ctx);
    ctx.send(1420, motaBroadcastPayload(p, st, peers), 0, uuid);
    ctx.log('MOTA BROADCAST ' + p.name + ' phase=' + st.phase + ' peers=' + peers.length);
  },
  // 1422 队伍查看（IdMsg{str mapId} → TeamFuBenPlayer）：GuildMoTaTeamLookDlg
  1422: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1422, null, -1, uuid);
    const views = guildViews(ctx);
    ctx.send(1422, motaTeamPayload(p, views), 0, uuid);
    ctx.log('MOTA TEAM LOOK ' + p.name + ' map=' + String(d?.str ?? '-') + ' n=' + views.length);
  },
  // 1424 公会榜（无 req → GuildMoTaSettleInfo）：GuildMoTaDataDlg 读 guildHramRank
  1424: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p || !st) return ctx.send(1424, { guildHramRank: [], playerScoreThird: 0, curCeng: 1, awards: [], playerScoreFirst: 0, playerScoreSecond: 0 }, 0, uuid);
    if (motaTickNotice(st, ctx)) world.save();
    const views = guildViews(ctx);
    ctx.send(1424, motaSettlePayload(p, st, views), 0, uuid);
    ctx.log('MOTA SETTLE ' + p.name + ' ceng=' + st.ceng + ' rows=' + views.length);
  },
  // 第 120 轮：1405/1407 个人伤害榜 — GuildMoTaJinJiDlg / GuildMoTaRankDlg onShowPersonRank
  1405: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1405, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  1407: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1407, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  // 第 120 轮：1406/1408 公会伤害榜 — onShowGuildRank（players 必须真 ViewPlayer）
  1406: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1406, motaHarmGuildRankPayload(ctx.player, views), 0, uuid); },
  1408: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1408, motaHarmGuildRankPayload(ctx.player, views), 0, uuid); },
  // 第 121 轮：1410 公会战日志（RiZhiDlg，本公会行 id 必须等于客户端 guildInfo.guildId）
  1410: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1410, guildMoTaLogPayload(ctx.player, views), 0, uuid); },
  // 第 121 轮：1425 个人伤害详情（GuildMoTaDataDlg，复用 R120 个人榜 builder）
  1425: (_d, ctx, uuid) => { const views = guildViews(ctx); ctx.send(1425, motaHarmPlayerRankPayload(ctx.player, views), 0, uuid); },
  // 第 121 轮：1423 结算推送（Manager→SettlementDlg，复用 R120 结算 builder；带非空 awards 供 ItemCell 初始化）
  1423: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    const views = guildViews(ctx);
    const payload = st ? motaSettlePayload(p, st, views) : { guildHramRank: [{ id: String(p?.guild?.id ?? 'g1'), name: String(p?.guild?.name ?? '魔塔公会'), serverId: 's1', score: 8000, rank: 1, ceng: 1 }], playerScoreThird: 0, curCeng: 1, awards: [], playerScoreFirst: 8000, playerScoreSecond: 0 };
    payload.awards = [{ tempId: 'I0010007', uuid: 'mota-award-1', count: 30, createTime: String(Date.now()), itemLv: 1 }];
    ctx.send(1423, payload, 0, uuid);
  },
  // 1426 我的坐标（无 req → Str2Msg{strValue=x, strValue2=y}）：GuildMoTaManager.updatePlayerPos
  1426: (_d, ctx, uuid) => {
    ctx.send(1426, motaPosPayload(ctx.px, ctx.py), 0, uuid);
    ctx.log('MOTA POS ' + (ctx.player?.name ?? '-') + ' ' + ctx.px + ',' + ctx.py);
  },
  // 1427 目标追踪（IntStrMsg{intValue 1 开始/2 结束, strValue playerId} → Int2StrMsg{intValue=x, intValue2=y}）
  1427: (d, ctx, uuid) => {
    const p = ctx.player;
    const targetId = String(d?.strValue ?? '');
    const mode = Number(d?.intValue ?? 1);
    let x = ctx.px;
    let y = ctx.py;
    let fromScene = false;
    if (mode === 1 && targetId) {
      // 第 103 轮：先认「有活连接的同一目标」（魔塔 / 公会队友，坐标以连接上的实时位置为准），
      // 没有活连接（例如战场里的合成佣兵）才落到前线战场场景坐标。
      // 反过来写会让魔塔队友被战场里的同名残留 actor 抢走坐标（第 103 轮验收 mota 就是这样红的）。
      const live = guildPeers(liveCtxs, p?.guild?.id ?? '', [ctx]).find((c) => String(c.player?.id ?? '') === targetId);
      if (live) {
        // 用存档坐标（mapX/mapY）而不是连接上的 px/py：战场里 1163 只更新 mapX/mapY 与场景 actor，
        // 连接上的 px/py 会停留在登录时的位置（第 103 轮全量验收 bfscene 的「1427 坐标与 1159 一致」就是这样红的）。
        const lp = (live.player ?? {}) as { mapX?: number; mapY?: number };
        x = Number.isFinite(lp.mapX) ? Number(lp.mapX) : live.px;
        y = Number.isFinite(lp.mapY) ? Number(lp.mapY) : live.py;
      } else {
        const sceneHit = p ? bfSceneActorOf(p, targetId) : null;
        if (sceneHit) {
          x = sceneHit.x;
          y = sceneHit.y;
          fromScene = true;
        }
      }
    }
    ctx.send(1427, motaTargetPayload(x, y, targetId), 0, uuid);
    ctx.log('MOTA TARGET ' + (p?.name ?? '-') + ' mode=' + mode + ' target=' + (targetId || '-') + ' -> ' + x + ',' + y + (fromScene ? ' bf' : ''));
  },
  // 1164 击杀榜（无 req → PVPKillRankList）：PVPKillMostView 显示同场击杀数
  1164: (_d, ctx, uuid) => {
    const p = ctx.player;
    const st = p ? motaStateOf(p) : null;
    if (!p) return ctx.send(1164, { rankInfo: [] }, 0, uuid);
    if (st) {
      const peers = motaPeerList(ctx);
      ctx.send(1164, motaKillRankPayload(st, peers), 0, uuid);
      ctx.log('MOTA KILL RANK ' + p.name + ' rows=' + peers.length);
      return;
    }
    // 第 103 轮：不在魔塔房间里时同一个号被前线战场复用（BattlefrontView.showKillPlayerInfo）
    const sc = bfEnterScene(p);
    ctx.send(1164, bfKillPayload(sc), 0, uuid);
    ctx.log('BFSCENE 1164 ' + p.name + ' actors=' + sc.actors.size);
  },
  // ==== 第 84 轮：公会长队（1622–1638）与公会终极 Boss（1802–1818，编号 +800 同构）====
  // 语义与客户端硬约束见 server/src/guildlong.ts 顶部；房态变化统一由 glXxxReq 里的
  // broadcastGuildLong(guildId, scene, ctx) 扇出 S2C_1633 / S2C_1813。
  1622: (d, ctx, uuid) => glRoomReq('long', 1622, d, ctx, uuid),
  1623: (_d, ctx, uuid) => ctx.send(1623, partnersPayload(), 0, uuid),
  1624: (d, ctx, uuid) => glPartnerReq('long', 1624, d, ctx, uuid, true),
  1625: (d, ctx, uuid) => glPartnerReq('long', 1625, d, ctx, uuid, false),
  1627: (d, ctx, uuid) => glJoinReq('long', 1627, d, ctx, uuid),
  1628: (d, ctx, uuid) => glQuitReq('long', 1628, d, ctx, uuid),
  1629: (d, ctx, uuid) => glKickReq('long', 1629, d, ctx, uuid),
  1631: (d, ctx, uuid) => glStartReq('long', 1631, d, ctx, uuid),
  1633: (d, ctx, uuid) => glRoomReq('long', 1633, d, ctx, uuid),
  1634: (d, ctx, uuid) => glAroundReq('long', 1634, d, ctx, uuid),
  1637: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1637, -1, uuid);
    const p = ctx.player;
    // 未登录连接没有 player → count 必须兜底 0，否则 countItem 读 null.items 抛错、整帧发不出去
    ctx.send(1637, glBuffInfoPayload('long', p, (t) => (p ? countItem(p, t) : 0)), 0, uuid);
  },
  // ==== 第 139 轮：长队剩余 5 号（1626 伙伴方案 / 1630 准备 / 1632 房间列表 / 1638 Buff 升级 / 1639 排行榜）====
  // 五个号在旧表 proto/msgmap.json 里整段不存在 → 一律先判 isHot() 走 ackCode。
  1626: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1626, -1, uuid);
    const pid = String(d?.strValue ?? '');
    const idx = Number(d?.intValue ?? 0);
    const ok = glSetPartnerProgram('long', ctx.player, pid, idx);
    ackCode(ctx, 1626, ok ? 0 : -1, uuid);
    ctx.log('GUILD LONG PARTNER PROGRAM ' + (ctx.player?.name ?? '-') + ' partner=' + (pid || '-') + ' idx=' + idx + ' ok=' + ok);
  },
  1630: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1630, -1, uuid);
    const p = ctx.player;
    const r = glReady('long', p);
    ackCode(ctx, 1630, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      broadcastGuildLong(String(p?.guild?.id ?? ''), 'long', ctx);
      broadcastGuildRoomDetail(String(p?.guild?.id ?? ''), 'long', 'room', ctx);
    }
    ctx.log('GUILD LONG READY ' + (p?.name ?? '-') + ' room=' + String(d?.roomId ?? '-') + ' ok=' + r.ok + ' reason=' + r.reason + ' ready=' + (r.room?.ready.length ?? 0));
  },
  1632: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1632, -1, uuid);
    const p = ctx.player;
    const room = p ? glRoomOf('long', p) ?? glEnsureRoom('long', p) : null;
    const body = glRoomListPayload(p, room, guildViews(ctx));
    ctx.send(1632, body, 0, uuid);
    ctx.log('GUILD LONG ROOM LIST ' + (p?.name ?? '-') + ' rooms=' + body.room.length + ' map=' + String(d?.mapId ?? '-'));
  },
  1638: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1638, -1, uuid);
    const p = ctx.player;
    const r = glBuffUp('long', p, String(d?.str ?? ''), (t) => countItem(p as PlayerRecord, t), (need) => consumeItems(p as PlayerRecord, need));
    ackCode(ctx, 1638, r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(1637, glBuffInfoPayload('long', p, (t) => countItem(p as PlayerRecord, t)), 0, 0);
    ctx.log('GUILD LONG BUFF ' + (p?.name ?? '-') + ' ' + (r.from || '-') + '->' + (r.to || '-') + ' ok=' + r.ok + ' reason=' + r.reason + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : '-'));
  },
  1639: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1639, -1, uuid);
    const p = ctx.player;
    ctx.send(1639, glRankPayload(p, guildViews(ctx)), 0, uuid);
    ctx.log('GUILD LONG RANK ' + (p?.name ?? '-') + ' guild=' + (p?.guild?.name ?? '-') + ' lv=' + (p?.guild?.lv ?? 0));
  },
  // 第 187 轮：公会信息三号 1621 长队信息 / 1641 准备倒计时 / 1773 助守日志（server/src/guildinfo.ts）
  // 1621 GuildLongInfo{status,endTime,rank[]}：GuildBossDlg.onShowGuildLong → GuildLongItem.setData，
  // endTime 必须毫秒时间戳、rank[] 不能为空（客户端 rankPage.setData 直接遍历）。
  1621: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1621, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1621, -1, uuid);
    const views = guildViews(ctx);
    // guildViews 不含请求者自身（内部排除 [ctx]），榜单要能看到自己，这里补一条。
    if (!views.some((v) => String((v.playerMsg as Record<string, unknown> | undefined)?.id ?? '') === String(p.id))) {
      views.push(viewPlayerOf(p) as unknown as Record<string, unknown>);
    }
    const body = guildLongInfoPayload(p, views);
    ctx.send(1621, body, 0, uuid);
    ctx.log("GUILD 1621 long-info " + p.name + " status=" + body.status + " rank=" + body.rank.length);
  },
  // 1641 IntMsg{it 毫秒倒计时}：it<=0 时客户端立刻关房并清 ready，准备期必须回正数。
  1641: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1641, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1641, -1, uuid);
    const body = guildLongReadyPayload(p);
    ctx.send(1641, body, 0, uuid);
    ctx.log("GUILD 1641 long-ready " + p.name + " it=" + body.it);
  },
  // 1773 GuildLogInfo：如实透出公会日志（客户端按 zhushou_diarys 白名单自行过滤）。
  1773: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1773, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1773, -1, uuid);
    const body = guildLogPayload(p);
    ctx.send(1773, body, 0, uuid);
    ctx.log("GUILD 1773 zhu-shou-log " + p.name + " n=" + body.list.length);
  },
  1802: (d, ctx, uuid) => glRoomReq('ult', 1802, d, ctx, uuid),
  1803: (_d, ctx, uuid) => ctx.send(1803, partnersPayload(), 0, uuid),
  1804: (d, ctx, uuid) => glPartnerReq('ult', 1804, d, ctx, uuid, true),
  1805: (d, ctx, uuid) => glPartnerReq('ult', 1805, d, ctx, uuid, false),
  1807: (d, ctx, uuid) => glJoinReq('ult', 1807, d, ctx, uuid),
  1808: (d, ctx, uuid) => glQuitReq('ult', 1808, d, ctx, uuid),
  1809: (d, ctx, uuid) => glKickReq('ult', 1809, d, ctx, uuid),
  1811: (d, ctx, uuid) => glStartReq('ult', 1811, d, ctx, uuid),
  1813: (d, ctx, uuid) => glRoomReq('ult', 1813, d, ctx, uuid),
  1814: (d, ctx, uuid) => glAroundReq('ult', 1814, d, ctx, uuid),
  1817: (_d, ctx, uuid) => ctx.send(1817, ultBuffPayload(ctx.player), 0, uuid),
  // ==== 第 136 轮：公会终极 Boss 剩余 9 号（1801 / 1806 / 1810 / 1812 / 1818 / 1819 / 1821 / 1823 / 1824）====
  // 整段 hot-only（旧表 proto/msgmap.json 无这 9 个号）→ 每个 handler 先判 isHot()，旧表只回空 ack。
  // 载荷不变量与客户端硬约束见 server/src/guildult.ts 文件头（尤其 1801.status 默认 2 的理由）。
  // 1806/1818 在 hot 表没有 resp 类型 → 只能用 ackCode（写字面量 ctx.send 会让 deadSends 门禁红）；
  // 1810 相反必须 ctx.send(1810, null, …)（空载荷不查类型且能计 s2cSent）。
  1801: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1801, 0, uuid);
    const body = ultBossInfoPayload(ctx.player);
    ctx.send(1801, body, 0, uuid);
    ctx.log('GUILD ULT BOSS INFO ' + (ctx.player?.name ?? '-') + ' status=' + body.status + ' free=' + body.freeCount + ' boss=' + body.bossId);
  },
  1806: (d, ctx, uuid) => {
    const ok = ultSkillProgram(ctx.player, d);
    ackCode(ctx, 1806, ok ? 0 : -1, uuid);
    ctx.log('GUILD ULT SKILL PROGRAM ' + (ctx.player?.name ?? '-') + ' partner=' + String(d?.strValue ?? '-') + ' idx=' + String(d?.intValue ?? '-') + ' ok=' + ok);
  },
  1810: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1810, -1, uuid);
    const r = ultReady(ctx.player, d);
    if (!r.ok) return ackCode(ctx, 1810, -1, uuid);
    ctx.send(1810, null, 0, uuid);
    broadcastGuildLong(String(ctx.player?.guild?.id ?? ''), 'ult', ctx);
    ctx.log('GUILD ULT READY ' + (ctx.player?.name ?? '-') + ' ready=' + (r.room?.ready.length ?? 0));
  },
  1812: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1812, 0, uuid);
    const body = ultRoomListPayload(ctx.player, guildViews(ctx));
    ctx.send(1812, body, 0, uuid);
    ctx.log('GUILD ULT ROOM LIST ' + (ctx.player?.name ?? '-') + ' map=' + body.mapId + ' players=' + (body.room[0]?.playersNum ?? 0));
  },
  1818: (d, ctx, uuid) => {
    const r = ultBuffUp(ctx.player, String(d?.str ?? ''));
    ackCode(ctx, 1818, r.ok ? 0 : -1, uuid);
    if (r.ok && ctx.player) ctx.push(1817, ultBuffPayload(ctx.player), 0, 0);
    ctx.log('GUILD ULT BUFF UP ' + (ctx.player?.name ?? '-') + ' target=' + String(d?.str ?? '-') + ' ok=' + r.ok + ' reason=' + r.reason + (r.ok ? ' lv=' + r.lv : ''));
  },
  1819: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1819, 0, uuid);
    const body = ultRankPayload(ctx.player, guildViews(ctx));
    ctx.send(1819, body, 0, uuid);
    ctx.log('GUILD ULT RANK ' + (ctx.player?.name ?? '-') + ' guildRows=' + body.guildRank.rankList.length + ' personRows=' + body.personRank.arenaRankPlayer.length);
  },
  1821: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1821, 0, uuid);
    const it = ultLeftMs(ctx.player);
    // 未开始不发帧：it=0 会让客户端立刻关面板并弹 SCRIPTFANYI000936（见 guildult.ts 文件头 ⑤）
    if (it > 0) ctx.send(1821, { it }, 0, uuid);
    ctx.log('GUILD ULT COUNTDOWN ' + (ctx.player?.name ?? '-') + ' it=' + it);
  },
  1823: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1823, 0, uuid);
    const body = ultBuffRecordPayload(ctx.player);
    ctx.send(1823, body, 0, uuid);
    ctx.log('GUILD ULT BUFF RECORD ' + (ctx.player?.name ?? '-') + ' rows=' + body.bosslist.length);
  },
  1824: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1824, 0, uuid);
    const it = ultClaim(ctx.player);
    ctx.send(1824, { it }, 0, uuid);
    ctx.log('GUILD ULT CLAIM ' + (ctx.player?.name ?? '-') + ' it=' + it);
  },
  // ==== 第 137 轮：ZhanLu「圣主」整族（1261 / 1262 / 1263 / 1264 / 1265 / 1267 / 1268 / 1269 / 1271 / 1272）====
  // 整族 hot-only（旧表 req 侧没有这些号）→ 每个 handler 先判 isHot()，默认表只回空 ack。
  // 载荷不变量、客户端硬约束与本轮诚实边界见 server/src/zhanlu.ts 文件头（①-⑩）。
  // 1263/1264 的 resp 是 Int2StrMsg，必须同时给 intValue(等级) 与 intValue2(星级)，否则客户端图标崩。
  1261: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1261, 0, uuid);
    const body = zlInfoPayload(ctx.player);
    ctx.send(1261, body, 0, uuid);
    world.save();
    ctx.log('ZHANLU INFO ' + (ctx.player?.name ?? '-') + ' groups=' + body.attrs.length + ' base=' + (body.attrs[0]?.attrs.length ?? 0) + ' adv=' + (body.attrs[1]?.attrs.length ?? 0));
  },
  1262: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1262, 0, uuid);
    const r = zlWuHunUp(ctx.player);
    if (!r.ok) return ackCode(ctx, 1262, -1, uuid);
    ctx.send(1262, { it: r.it }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU WUHUN UP ' + (ctx.player?.name ?? '-') + ' lv=' + r.it + ' ' + r.reason);
  },
  1263: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1263, 0, uuid);
    const r = zlHunUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1263, -1, uuid);
    ctx.send(1263, { strValue: String(d?.str ?? ''), intValue2: r.star, intValue: r.lv }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU HUN UP ' + (ctx.player?.name ?? '-') + ' id=' + String(d?.str ?? '-') + ' lv=' + r.lv + ' star=' + r.star + ' ' + r.reason);
  },
  1264: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1264, 0, uuid);
    const r = zlHunStarUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1264, -1, uuid);
    ctx.send(1264, { strValue: String(d?.str ?? ''), intValue2: r.star, intValue: r.lv }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU HUN STAR ' + (ctx.player?.name ?? '-') + ' id=' + String(d?.str ?? '-') + ' lv=' + r.lv + ' star=' + r.star + ' ' + r.reason);
  },
  1265: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1265, 0, uuid);
    const body = zlSjListPayload(ctx.player);
    ctx.send(1265, body, 0, uuid);
    ctx.log('ZHANLU SJ LIST ' + (ctx.player?.name ?? '-') + ' rows=' + body.list.length);
  },
  1267: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1267, 0, uuid);
    const r = zlSkillUp(ctx.player, String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 1267, -1, uuid);
    ctx.send(1267, { it: r.it }, 0, uuid);
    world.save();
    ctx.log('ZHANLU SKILL UP ' + (ctx.player?.name ?? '-') + ' tid=' + String(d?.str ?? '-') + ' lv=' + r.it + ' ' + r.reason);
  },
  1268: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1268, 0, uuid);
    const str = String(d?.strValue ?? '');
    const r = zlSkillWear(ctx.player, str, Number(d?.intValue ?? -1));
    if (!r.ok) return ackCode(ctx, 1268, -1, uuid);
    ctx.send(1268, zlSkillSlotsPayload(ctx.player), 0, uuid);
    world.save();
    ctx.log('ZHANLU SKILL WEAR ' + (ctx.player?.name ?? '-') + ' tid=' + str + ' idx=' + String(d?.intValue ?? '-'));
  },
  1269: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1269, 0, uuid);
    const body = zlSkillInfoPayload(ctx.player);
    ctx.send(1269, body, 0, uuid);
    ctx.log('ZHANLU SKILL INFO ' + (ctx.player?.name ?? '-') + ' rows=' + body.skillList.length);
  },
  1271: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1271, 0, uuid);
    const r = zlClaim(ctx.player, Number(d?.it1 ?? 0), Number(d?.it2 ?? 0));
    if (!r.ok) {
      // 失败也带列表（客户端回调直接读 t.list，空体易踩 undefined），只把 code 置 -1。
      ctx.send(1271, zlSjListPayload(ctx.player), -1, uuid);
      ctx.log('ZHANLU SJ CLAIM ' + (ctx.player?.name ?? '-') + ' type=' + String(d?.it1 ?? '-') + '/' + String(d?.it2 ?? '-') + ' ok=false reason=' + r.reason);
      return;
    }
    if (r.ok && ctx.player) {
      for (const rw of zlRewards(r.rowId)) {
        if (rw.id === '10004') ctx.player.gold = (ctx.player.gold ?? 0) + rw.n;
        else if (rw.id === '10002') ctx.player.money = (ctx.player.money ?? 0) + rw.n;
        else { addItemToBag(ctx, rw.id, rw.n); pushItemStock(ctx, ctx.player, rw.id); }
      }
    }
    ctx.send(1271, zlSjListPayload(ctx.player), 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU SJ CLAIM ' + (ctx.player?.name ?? '-') + ' type=' + String(d?.it1 ?? '-') + '/' + String(d?.it2 ?? '-') + ' ok=' + r.ok + ' row=' + r.rowId + ' reason=' + r.reason);
  },
  1272: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1272, 0, uuid);
    const r = zlShengHua(ctx.player);
    if (!r.ok) return ackCode(ctx, 1272, -1, uuid);
    ctx.send(1272, { it: r.it }, 0, uuid);
    if (ctx.player) ctx.push(1270, zlPayload(ctx.player), 0, 0);
    world.save();
    ctx.log('ZHANLU SHENGHUA ' + (ctx.player?.name ?? '-') + ' lv=' + r.it);
  },
  // ==== 第 138 轮：星图 XingTu（1591 / 1592 / 1593 / 1594）+ 时空沙漏 SandClock（1601 / 1602 / 1603 / 1604 / 1605 / 1606）====
  // 两组都是 hot-only（旧表 proto/msgmap.json 里 1591-1606 整段不存在）→ 每个 handler 先判 isHot()。
  // 载荷不变量、客户端硬约束与诚实边界见 server/src/xingtu.ts / server/src/sandclock.ts 文件头。
  1591: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1591, 0, uuid);
    const p = ctx.player;
    const nodeId = String(d?.strValue ?? '');
    const quick = Number(d?.intValue ?? 0) === 1;
    const plan = xtPlanUp(p, nodeId, quick, (id) => (p ? countItem(p, id) : 0));
    if (!p || !plan.ok) {
      ctx.log('XINGTU UP ' + (p?.name ?? '-') + ' node=' + (nodeId || '-') + ' ok=false reason=' + plan.reason + ' lv=' + plan.from + '/' + plan.maxLv);
      return ackCode(ctx, 1591, -1, uuid);
    }
    if (plan.costs.length > 0 && !consumeItems(p, plan.costs)) return ackCode(ctx, 1591, -1, uuid);
    const lv = xtApplyUp(p, plan);
    ctx.send(1591, xtUpPayload(plan.nodeId, lv), 0, uuid);
    world.save();
    ctx.log('XINGTU UP ' + p.name + ' node=' + plan.nodeId + ' ' + plan.from + '->' + lv + '/' + plan.maxLv + ' quick=' + quick + ' cost=' + plan.costs.map((c) => c.tempId + 'x' + c.count).join(','));
  },
  1592: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1592, 0, uuid);
    const p = ctx.player;
    if (!p || !xtCanReset(p)) return ackCode(ctx, 1592, -1, uuid);
    const cost = xtResetCost();
    const body = xtResetPayload(p);
    if (cost.tempId === '10004' || cost.tempId === '10002') {
      const key = cost.tempId === '10004' ? 'gold' : 'money';
      if ((p[key] ?? 0) < cost.count) return ackCode(ctx, 1592, -1, uuid);
      p[key] = (p[key] ?? 0) - cost.count;
    } else if (cost.count > 0 && !consumeItems(p, [cost])) {
      return ackCode(ctx, 1592, -1, uuid);
    }
    for (const k of Object.keys(p.xingTu?.lv ?? {})) (p.xingTu as { lv: Record<string, number> }).lv[k] = 0;
    ctx.send(1592, body, 0, uuid);
    world.save();
    ctx.log('XINGTU RESET ' + p.name + ' nodes=' + body.strs.length + ' cost=' + cost.tempId + 'x' + cost.count);
  },
  1593: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1593, 0, uuid);
    const body = xtAttrsPayload(ctx.player);
    ctx.send(1593, body, 0, uuid);
    ctx.log('XINGTU ATTRS ' + (ctx.player?.name ?? '-') + ' lit=' + body.dianLiangCount + ' groups=' + body.attrs.length + ' base=' + body.attrs[0].attrs.length);
  },
  1594: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1594, 0, uuid);
    const body = xtInitPayload(ctx.player);
    ctx.send(1594, body, 0, uuid);
    ctx.log('XINGTU INIT ' + (ctx.player?.name ?? '-') + ' nodes=' + body.strs.length + ' lit=' + xtLitCount(ctx.player));
  },
  1601: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1601, 0, uuid);
    const p = ctx.player;
    const menuId = String(d?.intValue2 ?? '');
    const r = scClaim(p, menuId);
    if (!p || !r.ok) {
      ctx.log('SANDCLOCK CLAIM ' + (p?.name ?? '-') + ' menu=' + (menuId || '-') + ' ok=false reason=' + r.reason);
      return ackCode(ctx, 1601, -1, uuid);
    }
    const granted = scGrant(p, scRewards(r.taskId), scMenuVersion(menuId));
    ctx.send(1601, { strValue: r.taskId, intValue: 0 }, 0, uuid);
    if (r.row) ctx.push(1602, r.row, 0, 0);
    world.save();
    ctx.log('SANDCLOCK CLAIM ' + p.name + ' menu=' + menuId + ' task=' + r.taskId + ' grant=' + granted.map((g) => g.id + 'x' + g.n + '@' + g.via).join(','));
  },
  1603: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1603, 0, uuid);
    const body = scStatsPayload(ctx.player);
    ctx.send(1603, body, 0, uuid);
    ctx.log('SANDCLOCK STATS ' + (ctx.player?.name ?? '-') + ' star=' + body.str + ' buckets=' + body.list.length + ' points=' + body.list.map((l) => l.intValue).join('/'));
  },
  1604: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1604, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1604, -1, uuid);
    const body = scTalentPayload(hjViewPlayer(p));
    ctx.send(1604, body, 0, uuid);
    ctx.log('SANDCLOCK TALENT ' + p.name + ' ver=' + String(d?.str ?? '-') + ' rows=' + body.viewPlayer.length);
  },
  1605: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1605, 0, uuid);
    const body = scTaskPayload(ctx.player, String(d?.intValue2 ?? ''));
    ctx.send(1605, body, 0, uuid);
    ctx.log('SANDCLOCK TASKS ' + (ctx.player?.name ?? '-') + ' menu=' + String(d?.intValue2 ?? '-') + ' rows=' + body.taskData.length);
  },
  1606: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1606, 0, uuid);
    const p = ctx.player;
    const r = scUpgradeStar(p);
    if (!p || !r.ok) {
      ctx.log('SANDCLOCK STAR ' + (p?.name ?? '-') + ' ok=false reason=' + r.reason + ' lv=' + r.from + ' need=' + r.need);
      return ackCode(ctx, 1606, -1, uuid);
    }
    ctx.send(1606, { it1: r.from, it2: r.to }, 0, uuid);
    ctx.push(1603, scStatsPayload(p), 0, 0);
    world.save();
    ctx.log('SANDCLOCK STAR ' + p.name + ' ' + r.from + '->' + r.to + ' need=' + r.need + ' left=' + (scStarLvOf(p)));
  },
  // ==== 第 85 轮：活动中心（愚人节 901/903/905/907/1851/1856/1861、半周年 1311–1330/1883/1887、十一活动 1431–1450）====
  // 三套活动在客户端是换皮镜像（消息骨架一致，只有寻宝/探宝各一号专属），载荷与四条不变量
  // 见 server/src/activities.ts 顶部。全部只读：所有领取状态回「未领取/未购买」，不写玩家存档。
  901: (_d, ctx, uuid) => ctx.send(901, actPayload('apr', 'qd'), 0, uuid),
  // ---- 第 149 轮：愚人节签到/战令/礼包/兑换/砸蛋剩余族 902/904/906/908/911/1862/1863/1865 ----
  // 全部 HOT-only；载荷按真实配置表组装，重复字段 >=1 行；不写存档、不直接发奖。
  902: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 902, 0, uuid);
    ctx.send(902, afSignedStrs(d?.strValue), 0, uuid);
    ctx.log('APRIL 902 sign id=' + String(d?.strValue ?? '-'));
  },
  904: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 904, 0, uuid);
    ctx.send(904, afPassStrs(d?.it1, d?.it2), 0, uuid);
    ctx.log('APRIL 904 pass it1=' + String(d?.it1 ?? '-') + ' it2=' + String(d?.it2 ?? '-'));
  },
  906: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 906, 0, uuid);
    ctx.send(906, afGiftAck(d?.intValue, d?.strValue), 0, uuid);
    ctx.log('APRIL 906 gift type=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  908: (d, ctx, uuid) => afExchangeBuyHandler(d, ctx, uuid),
  911: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 911, 0, uuid);
    ctx.send(911, actFundPayload('apr'), 0, uuid);
    ctx.log('APRIL 911 fund refresh');
  },
  1862: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1862, 0, uuid);
    ctx.send(1862, afEggsDraw(d?.it), 0, uuid);
    ctx.log('APRIL 1862 eggs it=' + String(d?.it ?? '-'));
  },
  1863: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1863, 0, uuid);
    ctx.send(1863, afEggsRecord(), 0, uuid);
    ctx.log('APRIL 1863 eggs record');
  },
  // 第 264 轮：1865 从 aprilremain 的纯回显改成真判定（AprilFoolsYuanJingData 与 ElevenGift3Data 同构，同一个 yjClaim）。
  1865: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1865, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1865, -1, uuid);
    const r = yjClaim('apr', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1865 reject ' + String(r.reason) + ' id=' + r.id + ' total=' + String(rcStateOf(p.recharge).total));
      return ackCode(ctx, 1865, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1865, r.payload, 0, uuid);
    const row = yjTaskRowOf('apr', p, r.id);
    if (row) ctx.push(1864, row, 0, 0);
    ctx.log('GIFT3 1865 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 151 轮：七日签到 1941/1942（HOT-only，载荷见 server/src/qiriqiandao.ts）----
  1941: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1941, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1941, -1, uuid);
    ctx.send(1941, qdInfoPayload(p), 0, uuid);
    ctx.log('QIRIQIANDao 1941 info');
  },
  1942: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1942, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1942, -1, uuid);
    const r = qdClaim(p, d?.str);
    if (!r.ok) return ackCode(ctx, 1942, -1, uuid);
    // 第 195 轮：七日签到也计入追赶助力 F_EverydaySignin。
    zgOnSignin(p);
    world.save();
    ctx.send(1942, r.payload, 0, uuid);
    ctx.log('QIRIQIANDao 1942 claim id=' + String(d?.str ?? '-'));
  },
  // ---- 第 154 轮：SMshopInfo 商店信息族 228/994/2031 + QDInfo 2131（纯 HOT）----
  228: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 228, 0, uuid);
    ctx.send(228, payload228(d?.it, Date.now(), ctx.player), 0, uuid);
    ctx.log('SMSHOP 228 zhanling ver=' + String(d?.it ?? '-'));
  },
  /** 第 189 轮：战令商店购买 229（SImap{key=shopId,value=count,verNum} → Int4StrMsg）。
   * 客户端只认回调 code==0；扣款走背包账（战令币 I0030041），发货 addItemToBag + pushItemStock。
   * OLD 表 req/resp 全无 → isHot gate 走空 ack，绝不 literal send。 */
  229: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 229, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 229, -1, uuid);
    const r = zlShopApply(p, d?.key, d?.value, Date.now());
    if (!r.ok || !r.row || !r.grantItem) return ackCode(ctx, 229, -1, uuid);
    if (r.spendItem) pushItemStock(ctx, p, r.spendItem);
    // 奖励可能是 I 道具 / SC 藏品 / IE 装备，addCangPinItem 逐类分流（装备分支自己推 S2C_10 addList）。
    addCangPinItem(ctx, r.grantItem, r.grantCount ?? 1);
    pushItemStock(ctx, p, r.grantItem);
    world.save();
    ctx.send(229, {
      intValue: r.count ?? 1,
      intValue2: 0,
      intValue3: r.remain?.period ?? -1,
      intValue4: 0,
      strValue: r.row.shopId,
    }, 0, uuid);
    ctx.log('ZLSHOP 229 buy ' + r.row.shopId + ' x' + r.count + ' cost ' + r.spendCount + ' ' + r.spendItem);
  },
  994: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 994, 0, uuid);
    ctx.send(994, payload994(d?.intValue), 0, uuid);
    ctx.log('SMSHOP 994 fuwen job=' + String(d?.intValue ?? '-'));
  },
  2031: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2031, 0, uuid);
    ctx.send(2031, payload2031(), 0, uuid);
    ctx.log('SMSHOP 2031 dijing');
  },
  // 第 226 轮：2131 从「复用七日签到载荷」改为充值签到真表（ChongZhiSignData，verNum 分组）。
  // 客户端 RechargeQianDaoView.getStatus(day) 按 qdIndex 取 state：0 未达成 / 1 可领 / 3 已领。
  2131: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2131, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2131, -1, uuid);
    ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, uuid);
    ctx.log('RECHARGEQD 2131 sign info');
  },
  // 第 227 轮：2133 充值礼包列表（第一/二页）。载荷 IntStrMsgList{list[{intValue=已购次数, strValue=配置 id 原文}], hdEndTime=''}。
  // 第三页 tab2 在仓库里没有表，且客户端 renderItem 对 type=2 读 i.id（proto 的 IntStrMsg 没有 id 字段）
  // 再对 undefined 取 .awards 必崩 ⇒ 恒回空 list（空数组 truthy，setData([]) 不触发 renderItem）。
  2133: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2133, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2133, -1, uuid);
    const tab = Number(d?.it ?? 0);
    ctx.send(2133, rcGiftListPayload(rcStateOf(p.recharge), tab), 0, uuid);
    ctx.log('RECHARGE 2133 gift list tab=' + tab);
  },
  // 2134 购买一行礼包（IntStrMsg{intValue=tab, strValue=配置 id 原文} → IntMsg{it=已购次数}）。
  // 限购 buyNum（>=1）就是幂等闸门，重复点击天然被 limit 挡住，不需要 3 秒去重窗口；
  // Gift2 付费行的入口是客户端 IAP（sendRechargeById），这里一律 iap-only，绝不生成支付订单。
  2134: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2134, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2134, -1, uuid);
    const tab = Number(d?.intValue ?? 0);
    const id = String(d?.strValue ?? '');
    const r = rcGiftBuy({
      playerId: String(p.id),
      state: p.recharge,
      currencyOf: (cur) => (cur === '10004' || cur === '10003' ? p.gold : cur === '10002' || cur === '10001' ? p.money : -1),
    }, { tab, id });
    if (!r.ok) {
      ctx.log('RECHARGE 2134 reject ' + String(r.reason) + ' tab=' + tab + ' id=' + id);
      return ackCode(ctx, 2134, -1, uuid);
    }
    b4Commit(ctx, p, r);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2134, r.payload, 0, uuid);
    ctx.send(2133, rcGiftListPayload(rcStateOf(p.recharge), tab), 0, 0);
    ctx.log('RECHARGE 2134 gift buy tab=' + tab + ' id=' + id + ' bought=' + r.bought);
  },
  // 2132 IntStrMsg{strValue=ChongZhiSignData.id} → IntStrs{id, strs=已领 id 串}；客户端拿 strs 回查表再弹奖励面板。
  2132: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2132, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2132, -1, uuid);
    const id = Number(d?.strValue ?? 0);
    const r = rcSignClaim({ state: p.recharge }, { id });
    if (!r.ok) { ctx.log('RECHARGE 2132 reject ' + String(r.reason) + ' id=' + id); return ackCode(ctx, 2132, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2132, r.payload, 0, uuid);
    ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, 0);
    ctx.log('RECHARGE 2132 sign claim id=' + id + ' grants=' + (r.grants ?? []).length);
  },
  // 2137 IntStrMsg{intValue:0 awards/1 tbcAwards, strValue=ChongZhiTotalData.id} → IntStrMsg 回执。
  2137: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2137, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2137, -1, uuid);
    const id = String(d?.strValue ?? '');
    const tbc = Number(d?.intValue ?? 0) === 1;
    const r = rcTotalClaim({ state: p.recharge }, { id, tbc });
    if (!r.ok) { ctx.log('RECHARGE 2137 reject ' + String(r.reason) + ' id=' + id); return ackCode(ctx, 2137, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(2137, r.payload, 0, uuid);
    ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);
    ctx.log('RECHARGE 2137 total claim id=' + id + ' tbc=' + (tbc ? 1 : 0));
  },
  // 2138 累计充值全量（客户端 initData 用 sendMsgCallBack(C2S_2138) 拉，resp 是 RobotAccepttask）。
  2138: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2138, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2138, -1, uuid);
    ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, uuid);
    ctx.log('RECHARGEQD 2138 total info');
  },
  // ---- 第 156 轮：神器 ShenQi 族 2071/2072/2077/2078/2079/2085/2086（纯 HOT）----
  2071: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2071, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2071, -1, uuid);
    ctx.send(2071, sqInfoPayload(p), 0, uuid);
    ctx.log('SHENQI 2071 info');
  },
  2072: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2072, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2072, -1, uuid);
    const r = sqOperate(p, d?.strValue, d?.intValue);
    if (!r.ok) return ackCode(ctx, 2072, -1, uuid);
    world.save();
    ctx.send(2072, r.payload, 0, uuid);
    ctx.log('SHENQI 2072 op=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  2077: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2077, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2077, -1, uuid);
    const r = sqTalentReset(p, d?.str);
    world.save();
    ctx.send(2077, r, 0, uuid);
    ctx.log('SHENQI 2077 reset type=' + String(d?.str ?? '-'));
  },
  2078: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2078, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2078, -1, uuid);
    const r = sqTalentUpgrade(p, d?.strValue, d?.strValue2);
    world.save();
    ctx.send(2078, r, 0, uuid);
    ctx.log('SHENQI 2078 talent ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  2079: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2079, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2079, -1, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    // 2083 插槽表：客户端 updateSlotData(t,e) 按 id 写 _shenqiSlotData，2071/2069 面板从这里取插槽。
    for (const s of sqSlotList(p)) ctx.send(2083, s, 0, 0);
    ctx.log('SHENQI 2079 cores');
  },
  2085: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2085, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2085, -1, uuid);
    ctx.send(2085, sqPifuPayload(p, d?.strValue, d?.strValue2), 0, uuid);
    world.save();
    ctx.log('SHENQI 2085 pifu ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  2086: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2086, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2086, -1, uuid);
    ctx.send(2086, sqPifuPayload(p, d?.strValue, d?.strValue2), 0, uuid);
    world.save();
    ctx.log('SHENQI 2086 pifu ' + String(d?.strValue ?? '-') + '/' + String(d?.strValue2 ?? '-'));
  },
  // ---- 第 183 轮：神器 ShenQi 器灵续族 2073/2074/2075/2081/2087/2088 + S2C 2089（纯 HOT）----
  // 2074/2075/2087 的 HOT msgmap 无 resp 类型：只能 ctx.push(字面量 id,null,0,uuid) 回 code-only，
  // 不能用 ackCode（其 msgId 是变量，覆盖率扫描器看不见），也不能 ctx.send（会触发 no response type）。
  2073: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2073, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2073, -1, uuid);
    const r = sqCoreEquip(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2073, -1, uuid);
    world.save();
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2073 equip slot=' + String(d?.intValue ?? '-') + ' uuid=' + String(d?.strValue ?? '-'));
  },
  2074: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2074, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2074, -1, uuid);
    const r = sqHeCheng(p, d?.intValue, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2074, -1, uuid);
    const ok = consumeItems(p, r.materials);
    if (!ok) return ackCode(ctx, 2074, -1, uuid);
    for (const m of r.materials) pushItemStock(ctx, p, m.tempId);
    world.save();
    ctx.push(2074, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    // 2082 新器灵展示：客户端 ShenQiCoreRewardDlg 读 coreData.list 与 items（两者都必须非空）。
    if (r.uuid) ctx.send(2082, sqCoreNewPayload(p, r.uuid), 0, 0);
    ctx.log('SHENQI 2074 hecheng recipe=' + String(d?.strValue ?? '-') + ' n=' + String(d?.intValue ?? '-'));
  },
  2075: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2075, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2075, -1, uuid);
    const r = sqJiCheng(p, d?.strValue, d?.strValue2);
    if (!r.ok) return ackCode(ctx, 2075, -1, uuid);
    world.save();
    ctx.push(2075, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    if (r.uuid) ctx.send(2082, sqCoreNewPayload(p, r.uuid), 0, 0);
    ctx.log('SHENQI 2075 jicheng a=' + String(d?.strValue ?? '-') + ' b=' + String(d?.strValue2 ?? '-'));
  },
  2081: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2081, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2081, -1, uuid);
    const r = sqCoreDecompose(p, d?.str);
    if (!r.ok) return ackCode(ctx, 2081, -1, uuid);
    for (const it of r.items) grantFwItem(ctx, it.tempId, it.count);
    world.save();
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2081 dec uuid=' + String(d?.str ?? '-'));
  },
  2087: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2087, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2087, -1, uuid);
    const toggles = [d?.intValue, d?.intValue2, d?.intValue3, d?.intValue4].map((x) => Number(x ?? 0));
    const r = sqCoreDecompose(p, d?.strValue, toggles);
    if (!r.ok) return ackCode(ctx, 2087, -1, uuid);
    for (const it of r.items) grantFwItem(ctx, it.tempId, it.count);
    world.save();
    ctx.push(2087, null, 0, uuid);
    ctx.send(2079, sqCorePayload(p), 0, uuid);
    ctx.log('SHENQI 2087 dec uuid=' + String(d?.strValue ?? '-'));
  },
  2088: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2088, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2088, -1, uuid);
    const r = sqCoreLock(p, d?.strValue, d?.intValue);
    ctx.send(2088, { intValue: r.val, strValue: r.uuid }, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log('SHENQI 2088 lock uuid=' + String(d?.strValue ?? '-') + ' val=' + String(r.val));
  },
  2089: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2089, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2089, -1, uuid);
    ctx.send(2089, sqTalentPointPayload(p, d?.str), 0, uuid);
    ctx.log('SHENQI 2089 talent point');
  },
  // ---- 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（纯 HOT）----
  1473: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1473, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1473, -1, uuid);
    haiWaiEnsure(p);
    ctx.send(1473, haiWaiStatusOf(p), 0, uuid);
    ctx.log('HAIWAI 1473 status');
  },
  1471: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1471, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1471, -1, uuid);
    ctx.send(1471, shoutongPayload(p), 0, uuid);
    ctx.log('HAIWAI 1471 list');
  },
  1472: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1472, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1472, -1, uuid);
    if (!haiWaiClaim(p, d?.str)) return ackCode(ctx, 1472, -1, uuid);
    world.save();
    ctx.send(1472, shoutongPayload(p), 0, uuid);
    ctx.log('HAIWAI 1472 claim ' + String(d?.str ?? '-'));
  },
  // ---- 第 151 轮：TbcLunZhiManager 轮制活动族 1652 + 推送 1653-1661/1667/1668（纯 HOT）----
  1652: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1652, 0, uuid);
    ctx.send(1652, lzInfoPayload(), 0, uuid);
    ctx.log('TBCLZ 1652 info');
  },
  1653: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1653, 0, uuid);
    const r = lzAcceptRows('LbMbZeroTbcData');
    ctx.send(1653, r[0], 0, uuid);
  },
  1654: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1654, 0, uuid);
    const r = lzAcceptRows('LbMbSecondTbcData');
    ctx.send(1654, r[0], 0, uuid);
  },
  1655: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1655, 0, uuid);
    ctx.send(1655, lzIntStrRows('LbBuJiTbcData')[0], 0, uuid);
  },
  1656: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1656, 0, uuid);
    ctx.send(1656, lzIntStrRows('LbTeHuiTbcData')[0], 0, uuid);
  },
  1657: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1657, 0, uuid);
    ctx.send(1657, lzAcceptRows('LbXiaoFeiTbcData')[0], 0, uuid);
  },
  1658: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1658, 0, uuid);
    ctx.send(1658, lzAcceptRows('LbLeijiTbcData')[0], 0, uuid);
  },
  1659: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1659, 0, uuid);
    ctx.send(1659, lzShopRows()[0], 0, uuid);
  },
  1660: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1660, 0, uuid);
    ctx.send(1660, lzCoinPayload(), 0, uuid);
  },
  1661: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1661, 0, uuid);
    ctx.send(1661, lmGuiNaStatus(ctx.player), 0, uuid);
  },
  1663: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1663, 0, uuid);
    const r = lmGuiNaStart(ctx.player, Number(d?.it ?? 0));
    if (!r.ok) return ackCode(ctx, 1663, -1, uuid);
    ctx.push(1661, lmGuiNaStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1663, 0, uuid);
  },
  1664: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1664, 0, uuid);
    const r = lmGuiNaFinish(ctx.player, d?.str);
    if (!r.ok) return ackCode(ctx, 1664, -1, uuid);
    for (const [tid, n] of r.rewards) { if (/^\d+$/.test(tid)) pushBag0(ctx, tid, n); else addItemToBag(ctx, tid, n); }
    world.save();
    ctx.push(1661, lmGuiNaStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1664, 0, uuid);
  },
  1667: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1667, 0, uuid);
    ctx.send(1667, lzFishShopPayload(String(d?.strValue ?? '1')), 0, uuid);
  },
  1668: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1668, 0, uuid);
    ctx.send(1668, lmFishStatus(ctx.player), 0, uuid);
  },
  1669: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1669, 0, uuid);
    const r = lmFishStart(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 1669, -1, uuid);
    ctx.push(1668, lmFishStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1669, 0, uuid);
  },
  1670: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1670, 0, uuid);
    const r = lmFishFinish(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 1670, -1, uuid);
    for (const [tid, n] of r.rewards) { if (/^\d+$/.test(tid)) pushBag0(ctx, tid, n); else addItemToBag(ctx, tid, n); }
    world.save();
    ctx.push(1668, lmFishStatus(ctx.player), 0, 0);
    return ackCode(ctx, 1670, 0, uuid);
  },
  // ---- 第 162 轮：公会旗帜 284/285（285 无 resp 类型，只 ack）----
  284: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 284, 0, uuid);
    ctx.send(284, { str: String(ctx.player?.guild?.flag ?? '') }, 0, uuid);
  },
  285: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 285, 0, uuid);
    const p = ctx.player;
    if (!p?.guild) return ackCode(ctx, 285, -1, uuid);
    const flag = lmFlagValidate(d?.str);
    if (!flag) return ackCode(ctx, 285, -1, uuid);
    p.guild.flag = flag;
    world.save();
    return ackCode(ctx, 285, 0, uuid);
  },
  // ---- 第 152 轮：回流/召回活动 ZhaoHui 族 1751-1755（HOT-only；1752/1754/1755 无 resp 走 ack）----
  1751: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1751, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1751, { recallID: '', isRecall: 0, rewardData: [{ it1: 0, it2: 0, it3: 0 }] }, 0, uuid);
    ctx.send(1751, zhInfoPayload(p), 0, uuid);
    ctx.log('ZHAOHUI 1751 info');
  },
  1752: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1752, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1752, -1, uuid);
    const r = zhClaim(p, d?.it);
    if (!r.ok) return ackCode(ctx, 1752, -1, uuid);
    for (const [tid, n] of r.items) {
      if (tid === '10004') p.gold = (p.gold ?? 0) + n;
      else addItemToBag(ctx, tid, n);
    }
    world.save();
    ackCode(ctx, 1752, 0, uuid);
    ctx.log('ZHAOHUI 1752 claim id=' + r.id);
  },
  1753: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1753, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1753, { isBindPlayer: 0, isReward: 0 }, 0, uuid);
    ctx.send(1753, zhBindPayload(p), 0, uuid);
    ctx.log('ZHAOHUI 1753 bind info');
  },
  1754: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1754, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1754, -1, uuid);
    const r = zhBind(p, d?.str);
    if (!r.ok) return ackCode(ctx, 1754, -1, uuid);
    world.save();
    ackCode(ctx, 1754, 0, uuid);
    ctx.log('ZHAOHUI 1754 bind code=' + String(d?.str ?? ''));
  },
  1755: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1755, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1755, -1, uuid);
    const r = zhReward(p);
    if (!r.ok) return ackCode(ctx, 1755, -1, uuid);
    for (const [tid, n] of r.items) {
      if (tid === '10004') p.gold = (p.gold ?? 0) + n;
      else addItemToBag(ctx, tid, n);
    }
    world.save();
    ackCode(ctx, 1755, 0, uuid);
    ctx.log('ZHAOHUI 1755 reward');
  },
  903: (_d, ctx, uuid) => ctx.send(903, actPayload('apr', 'fund'), 0, uuid),
  905: (d, ctx, uuid) => ctx.send(905, actPayload('apr', 'gift', d), 0, uuid),
  907: (_d, ctx, uuid) => ctx.send(907, actPayload('apr', 'newyear'), 0, uuid),
  // 1851：弹珠面板（第 262 轮从 activities.ts 静态桩换成 tantan.ts 真台账；与 1853 同构）。
  1851: (_d, ctx, uuid) => ctx.send(1851, tanBody(ctx.player), 0, uuid),
  // 1852：弹珠抽取（it=0 免费 / 1 单抽 / 10 十连；两表都没有 req 以外的东西，HOT-only）。
  //   回包 IntStrList 逐抽一条（strValue=AprilFoolsDanZhuData.id，intValue>1=双倍）；
  //   发奖走 S2C_44 ItemsResp，顺序必须与 list 逐条对应（TantanRewardDlg 用 5*n+t 配对）。
  1852: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1852, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1852, -1, uuid);
    const plan = tanDrawPlan(p, d?.it);
    if (!plan.ok) {
      ctx.log('TANTAN 1852 reject it=' + String(d?.it ?? '-') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1852, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('TANTAN 1852 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1852, -1, uuid);
    }
    const r = tanDrawApply(p, d?.it);
    if (!r.ok) {
      ctx.log('TANTAN 1852 apply-fail ' + String(r.reason ?? ''));
      return ackCode(ctx, 1852, -1, uuid);
    }
    world.save();
    ctx.send(1852, { list: r.list, str: '' }, 0, uuid);
    ctx.send(44, { weidu: 0, items: r.items.map((it) => ({ tempId: it.tempId, count: it.count })) }, 0, uuid);
    for (const it of r.items) addItemToBag(ctx, it.tempId, it.count);
    // 客户端 freeCount / 进度条只由 Msg_1851 更新 ⇒ 抽完必须补推整面板，否则免费按钮长亮可反复点。
    ctx.push(1851, tanBody(p), 0, 0);
    ctx.log('TANTAN 1852 draw it=' + r.count + ' sum=' + r.state.sum + ' free=' + r.state.free);
  },
  // 1853：弹珠累计档领取（str=AprilFoolsDanZhuLJData.id，门槛 60/120/180/240/300），回整面板 XunBaoInfo。
  1853: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1853, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1853, -1, uuid);
    const c = tanLJClaim(p, d?.str);
    if (!c.ok) {
      ctx.log('TANTAN 1853 reject id=' + String(d?.str ?? '-') + ' ' + String(c.reason ?? ''));
      return ackCode(ctx, 1853, -1, uuid);
    }
    if (c.row && c.row.item) addItemToBag(ctx, c.row.item[0], c.row.item[1]);
    world.save();
    ctx.send(1853, tanBody(p), 0, uuid);
    ctx.log('TANTAN 1853 claim id=' + String(c.row?.id ?? '-') + ' sum=' + c.state.sum);
  },
  // 第 264 轮：1856 从 actRobotPayload 桩（id 'apr-task-1..3'）换成源晶累充礼包真台账（id 逐字是 AprilFoolsYuanJingData 行）。
  1856: (_d, ctx, uuid) => ctx.send(1856, yjSnapshot('apr', ctx.player), 0, uuid),
  1861: (_d, ctx, uuid) => ctx.send(1861, actPayload('apr', 'int'), 0, uuid),
  // 1311/1313/1315/1317 与 1312/1314/1316/1318/1319/1320–1326/1328/1329 已由第 101 轮的真实实现接管
  // （见下方「半周年活动（HalfYear…）」段）；1327/1887 已由第208轮 hytask 真面板接管，1330/1883 仍是结构桩。
  1327: (_d, ctx, uuid) => {
    // 第208轮：1327 与 1887 同源（HalfYearManager.yuanJingInfo=e.robotTask），改用真配置面板。
    if (!isHot()) return ackCode(ctx, 1327, 0, uuid);
    ctx.send(1327, hytPanel(ctx.player), 0, uuid);
  },
  1330: (_d, ctx, uuid) => ctx.send(1330, actPayload('hy', 'int'), 0, uuid),
  1883: (_d, ctx, uuid) => ctx.send(1883, actPayload('hy', 'tanbao'), 0, uuid),
  1887: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1887, 0, uuid);
    const body = hytPanel(ctx.player);
    ctx.send(1887, body, 0, uuid);
    ctx.log('HYT 1887 panel rows=' + body.robotTask.length);
  },
  1431: (_d, ctx, uuid) => ctx.send(1431, actPayload('eve', 'qd'), 0, uuid),
  1433: (_d, ctx, uuid) => ctx.send(1433, actPayload('eve', 'fund'), 0, uuid),
  1436: (d, ctx, uuid) => ctx.send(1436, actPayload('eve', 'gift', d), 0, uuid),
  1438: (_d, ctx, uuid) => ctx.send(1438, actPayload('eve', 'newyear'), 0, uuid),
  // 第 264 轮：1448 从 actRobotPayload 桩（id 'eve-task-1..3'，客户端 showToggleType 不判空会崩）换成真台账。
  1448: (_d, ctx, uuid) => ctx.send(1448, yjSnapshot('eve', ctx.player), 0, uuid),
  1450: (_d, ctx, uuid) => ctx.send(1450, actPayload('eve', 'int'), 0, uuid),
  // ---- 第 147 轮：国庆活动 Eleven 签到/通行证/礼包/兑换 1432/1434/1435/1437/1439（HOT-only）----
  1432: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1432, 0, uuid);
    ctx.send(1432, elevenSignedRewardPayload(d), 0, uuid);
    ctx.log('ELEVEN 1432 signed reward id=' + String(d?.strValue ?? '-'));
  },
  1434: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1434, 0, uuid);
    ctx.send(1434, elevenPassRewardPayload(), 0, uuid);
    ctx.log('ELEVEN 1434 pass reward');
  },
  1435: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1435, 0, uuid);
    ctx.send(1435, elevenFundPayload(), 0, uuid);
    ctx.log('ELEVEN 1435 buy vit it=' + String(d?.it ?? '-'));
  },
  1437: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1437, 0, uuid);
    ctx.send(1437, elevenGiftAckPayload(), 0, uuid);
    ctx.log('ELEVEN 1437 gift type=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  1439: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1439, 0, uuid);
    // 无 resp 类型：push 空帧（code=0），客户端 sendMsgCallBack 只读 code
    ctx.push(1439, null, 0, uuid);
    ctx.log('ELEVEN 1439 exchange count=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-'));
  },
  // ---- 第 148 轮：元旦/新春活动族 672/673（元旦）+ 675/676（新春）+ 666/1666（鱼店）+ 995（符文福利）----
  672: (d, ctx, uuid) => ctx.send(672, nyPanelPayload(ctx.player, Number(d?.it ?? 1), false), 0, uuid),
  673: (d, ctx, uuid) => {
    // OLD 客户端维持历史行为（校验后回执 it，不补发奖）；真实化只在 HOT 生效。
    if (!isHot()) {
      const r = nyClaim(ctx.player, Number(d?.intValue ?? 1), false, d?.strValue, d?.intValue2);
      if (!r.ok) return ackCode(ctx, 673, -1, uuid);
      ctx.send(673, { it: r.used }, 0, uuid);
      ctx.log('NEWYEAR 673 OLD claim type=' + String(d?.intValue ?? '-') + ' id=' + String(d?.strValue ?? '-') + ' used=' + r.used);
      return;
    }
    return nyClaimReward(d, ctx, uuid, false);
  },
  675: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 675, 0, uuid);
    ctx.send(675, nyPanelPayload(ctx.player, Number(d?.it ?? 1), true), 0, uuid);
  },
  676: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 676, 0, uuid);
    return nyClaimReward(d, ctx, uuid, true);
  },
  666: (d, ctx, uuid) => {
    // OLD 客户端维持历史行为（校验配置存在即 ack0，不扣不发）；真实化只在 HOT 付费路径生效。
    if (!isHot()) {
      if (!nyFishValid(d?.strValue, false)) return ackCode(ctx, 666, -1, uuid);
      return ackCode(ctx, 666, 0, uuid);
    }
    return fishShopBuy(d, ctx, uuid, false);
  },
  1666: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1666, 0, uuid);
    return fishShopBuy(d, ctx, uuid, true);
  },
  995: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 995, 0, uuid);
    ctx.send(995, nyFuwenPayload(d), 0, uuid);
    ctx.log('NEWYEAR 995 fuwen key=' + String(d?.key ?? '-'));
  },
  // 第 186 轮：996（无包体）符文福利红点 -> IntMsg{it:1 有买得起的兑换行 / 0 无}（RedPointManager.deal996 只读 it）
  996: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 996, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 996, -1, uuid);
    const body = fuwenRedPayload(p);
    ctx.send(996, body, 0, uuid);
    ctx.log('FUWEN 996 red=' + String(body.it));
  },
  // ---- 第 107 轮：回归活动 ReturnActivity / HuiGui 族 1331/1336/1340/1344/1349（只读查询，见 server/src/returnactivity.ts）----
  1331: (_d, ctx, uuid) => {
    // 第 189 轮 Batch-A7：旧表 proto/msgmap.json 里 1331 的 req/resp 全缺（HOT 侧才是 IntStr2Msg），
    // ctx.send 会打 "no response type for msgId 1331" 并丢帧 ⇒ 旧表只回空 ack（客户端监听器只判 code）。
    if (!isHot()) return ackCode(ctx, 1331, 0, uuid);
    ctx.send(1331, hgStatePayload(), 0, uuid);
    const p = ctx.player;
    if (!p) return;
    const now = Date.now();
    // 1351 全量任务快照（162 行真配置）；顺手刷一次活跃度高水位，保证 F_HydCount 进度不滞后。
    hgHydTick(p, now);
    const panel = hgPanel(p, now);
    ctx.push(1351, panel, 0, 0);
    world.save();
    ctx.log('HG 1351 rows=' + panel.taskData.length + ' stage=' + panel.serProgress);
  },
  1336: (d, ctx, uuid) => {
    // r314 Stage 3+5：请求回包按 **type 粒度** 计入登录批去重。客户端冷启动 _init 会发 it:1/it:2 两次
    // ⇒ 两帧回包（与官服冷启动 1336×2 一致）；type=1/2 是两个独立页签（onSetGift1Red/2Red 各管一个），
    // 所以只把「本次请求的那个 type」标记为已覆盖，批里另一个 type 仍然补推（见 scheduleLoginBatch）。
    const ty = Number(d?.it ?? 1) === 2 ? 2 : 1;
    ctx.loginBatchGiftType?.add(ty);
    ctx.send(1336, hgGiftPayload(ty, Date.now(), false, ctx.player), 0, uuid);
  },
  1340: (_d, ctx, uuid) => ctx.send(1340, hgNewYearPayload(ctx.player), 0, uuid),
  1344: (_d, ctx, uuid) => {
    // r314 Stage 1：C2S_1344 是客户端「冷启动」标记 —— 全客户端只有 ReturnActivityManager._init→initEvent
    // 与 GuideManager._init 两个发送点（单例首次 getInstance 时无条件发，重连不重建单例 ⇒ 重连不发；
    // 回归活动面板开合走 1331/1336/1340/1349，不会误发 1344）。官服 32 连接闭环（去重后口径）：
    // 49>0 ⟺ 出现过 1344，且冷启动 1344 在 enterRole 后 +0.4~0.7s 到达。这里只记账不回推 49：
    // 49 的排定在 enterRole 批（见 enterRole 尾部的 Stage 1 块），锚定 1344 到达后 +500ms
    // （官服实测 1344 → 49 = +0.47~0.51s）。
    noteColdStart(ctx, '1344');
    ctx.send(1344, { it: hgStartType() }, 0, uuid);
  },
  1349: (_d, ctx, uuid) => ctx.send(1349, hgInvitePayload(), 0, uuid),
  // ---- 第 130 轮：回归活动 ReturnActivity 剩余 13 号（1332/1333/1335/1337/1338/1339/1341/1343/1345/1346/1347/1348/1350，只读）----
  // 1337/1338 复用 hgGiftPayload（2=充值档 HuiGuiActRYData / 1=货币档 HuiGuiActCQData），1350 复用 hgInvitePayload；
  // 1339 同时 push 一份 S2C_44（客户端预览分支读 this.reward.items）；1341/1347/1348 在 msgmap 里没有 resp
  // 类型（1348 连 req 都没登记），只能 ctx.ack —— 用 ctx.send 会 encode 失败丢帧，客户端回调面板卡死。
  1332: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1332, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1332, -1, uuid);
    const now = Date.now();
    hgHydTick(p, now);
    world.save();
    ctx.send(1332, hgSignPanel(p, now), 0, uuid);
  },
  1333: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1333, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1333, -1, uuid);
    const now = Date.now();
    const r = hgSign(p, d?.strValue, d?.intValue, now);
    if (!r.ok) {
      ctx.log('HG 1333 reject id=' + String(d?.strValue ?? '') + ' mode=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '-'));
      return ackCode(ctx, 1333, -1, uuid);
    }
    for (const a of parseAwards(r.item ?? '')) grantFwItem(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1333, { strs: [String(r.id ?? '')] }, 0, uuid);
    ctx.push(1332, hgSignPanel(p, now), 0, 0);
    pushHgReady(ctx, hgHydTick(p, now), now);
    ctx.log('HG 1333 sign id=' + r.id + ' mode=' + String(d?.intValue ?? ''));
  },
  1335: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1335, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1335, -1, uuid);
    const now = Date.now();
    const r = hgClaim(p, d?.str, now);
    if (!r.ok) {
      ctx.log('HG 1335 reject id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '-'));
      return ackCode(ctx, 1335, -1, uuid);
    }
    for (const a of r.awards ?? []) grantFwItem(ctx, a.tempId, a.count);
    world.save();
    ctx.send(1335, { str: String(r.id ?? '') }, 0, uuid);
    // 客户端领完后不主动刷新，必须把本次已领行推 1342（status=3），否则按钮仍停在可领。
    if (r.row) ctx.push(1342, hgRowBody(p, r.row, now), 0, 0);
    pushHgReady(ctx, hgHydTick(p, now), now);
    ctx.log('HG 1335 claim id=' + r.id + ' awards=' + String(r.awards?.length ?? 0));
  },
  // r314 Stage 5：1337/1338 从「只读回整包」升级为**真领取**（否则 1336 开启态点亮红点后点领取领不到东西）。
  // 客户端 ReturnActivityLBView 点「领取」：货币档(it=1) 发 C2S_1338{str:id}、充值档(it=2) 发 C2S_1337{str:id}，
  // 两者回包都是整包 TuanBenGiftResp（客户端拿回包直接 showPanelData 刷新面板），所以结算后回最新整包。
  // 只结算免费档（currPrice==0），付费档由 sendRechargeById 走充值链路，这里拒绝并回 -1。
  1337: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1337, 0, uuid);
    const r = hgGiftClaim(p, 2, d?.str);
    if (!p || !r.ok) {
      ctx.log('HG 1337 reject ' + (p?.name ?? '-') + ' id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '?'));
      return ctx.send(1337, hgGiftPayload(2, Date.now(), false, p), -1, uuid);
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants.map((g) => [g.tempId, g.count] as [string, number]) });
    world.save();
    ctx.send(1337, hgGiftPayload(2, Date.now(), false, p), 0, uuid);
    ctx.log('HG 1337 claim ' + p.name + ' id=' + String(d?.str ?? '') + ' grants=' + JSON.stringify(r.grants));
  },
  1338: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1338, 0, uuid);
    const r = hgGiftClaim(p, 1, d?.str);
    if (!p || !r.ok) {
      ctx.log('HG 1338 reject ' + (p?.name ?? '-') + ' id=' + String(d?.str ?? '') + ' reason=' + (r.reason ?? '?'));
      return ctx.send(1338, hgGiftPayload(1, Date.now(), false, p), -1, uuid);
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants.map((g) => [g.tempId, g.count] as [string, number]) });
    world.save();
    ctx.send(1338, hgGiftPayload(1, Date.now(), false, p), 0, uuid);
    ctx.log('HG 1338 claim ' + p.name + ' id=' + String(d?.str ?? '') + ' grants=' + JSON.stringify(r.grants));
  },
  1339: (d, ctx, uuid) => {
    ctx.send(1339, hgCJDrawPayload(d?.it), 0, uuid);
    ctx.push(44, hgCJRewardItemsPayload(), 0, 0);
  },
  // 1341 兑换购买：req IntStrMsg{intValue=份数, strValue=行 id}，无 resp 类型（只能 ack）。
  // 客户端 code==0 才重发 1340 + 关面板 ⇒ 必须先真扣真发再回 0。
  1341: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p || !isHot()) return ackCode(ctx, 1341, -1, uuid);
    const id = String(d?.strValue ?? '');
    const cur = hgDhCurrency();
    const snap = springBag0Snapshot(p, cur);
    const r = hgDhApply(p, id, d?.intValue);
    if (!r.ok) {
      ctx.log('HG 1341 fail id=' + id + ' n=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '?') +
        ' bag=' + String(r.bag ?? 0) + ' remain=' + String(r.remain ?? -1));
      return ackCode(ctx, 1341, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    springPushBag0Spend(ctx, cur, snap);
    world.save();
    ctx.log('HG 1341 ok id=' + id + ' n=' + r.count + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : '-') +
      ' remain=' + r.remain + ' bag=' + String(r.bag ?? 0) + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 1341, 0, uuid);
  },
  1343: (_d, ctx, uuid) => ctx.send(1343, hgDrawPayload(), 0, uuid),
  1345: (_d, ctx, uuid) => ctx.send(1345, hgCJExchangeWindow(), 0, uuid),
  1346: (_d, ctx, uuid) => ctx.send(1346, hgSeverListPayload(), 0, uuid),
  1347: (_d, ctx, uuid) => ctx.ack(1347, uuid),
  1348: (_d, ctx, uuid) => ctx.ack(1348, uuid),
  1350: (_d, ctx, uuid) => ctx.send(1350, hgInvitePayload(), 0, uuid),
  // ---- 第 210 轮：宝石系统 1961–1977（BaoShi* 14 张表；HOT-only，旧表全部空 ack）----
  1961: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1961, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1961, -1, uuid);
    const snap = bsSnap(p);
    const r = bsActivate(p, d?.strs);
    if (!r.ok) { ctx.log('BAOSHI 1961 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1961, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1961, -1, uuid); }
    world.save();
    ctx.send(1961, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1961 slots=' + JSON.stringify(d?.strs ?? []) + ' cost=' + JSON.stringify(r.costs ?? []));
  },
  1962: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1962, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1962, -1, uuid);
    const snap = bsSnap(p);
    const r = bsInlay(p, d?.str1, d?.str2, 'inlay');
    if (!r.ok) { ctx.log('BAOSHI 1962 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1962, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1962, -1, uuid); }
    world.save();
    ctx.send(1962, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1962 inlay slot=' + String(d?.str1 ?? '-') + ' gem=' + String(d?.str2 ?? '-'));
  },
  1963: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1963, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1963, -1, uuid);
    const slot = bsSlotOfGem(p, d?.str);
    if (!slot) { ctx.log('BAOSHI 1963 no-slot gem=' + String(d?.str ?? '-')); return ackCode(ctx, 1963, -1, uuid); }
    const snap = bsSnap(p);
    const r = bsInlay(p, slot, d?.str, 'upgrade');
    if (!r.ok) { ctx.log('BAOSHI 1963 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1963, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1963, -1, uuid); }
    world.save();
    ctx.send(1963, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1963 upgrade slot=' + slot + ' gem=' + String(d?.str ?? '-'));
  },
  1964: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1964, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1964, -1, uuid);
    const snap = bsSnap(p);
    const r = bsInlay(p, d?.str1, d?.str2, 'replace');
    if (!r.ok) { ctx.log('BAOSHI 1964 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1964, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1964, -1, uuid); }
    bsRefund(ctx, p, r.refunds);
    world.save();
    ctx.send(1964, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1964 replace slot=' + String(d?.str1 ?? '-') + ' gem=' + String(d?.str2 ?? '-'));
  },
  1965: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1965, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1965, -1, uuid);
    const snap = bsSnap(p);
    const r = bsGemRefine(p, d?.strValue, false);
    if (!r.ok) { ctx.log('BAOSHI 1965 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1965, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1965, -1, uuid); }
    world.save();
    ctx.send(1965, r.body, 0, uuid);
    ctx.log('BAOSHI 1965 preview slot=' + String(d?.strValue ?? '-'));
  },
  1966: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1966, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1966, -1, uuid);
    ctx.send(1966, bsPanel(p), 0, uuid);
  },
  1967: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1967, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1967, -1, uuid);
    const r = bsRemove(p, d?.str);
    if (!r.ok) { ctx.log('BAOSHI 1967 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1967, -1, uuid); }
    world.save();
    ctx.ack(1967, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1967 remove slot=' + String(d?.str ?? '-'));
  },
  1968: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1968, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1968, -1, uuid);
    const r = bsGemRefine(p, d?.strValue, true);
    if (!r.ok) { ctx.log('BAOSHI 1968 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1968, -1, uuid); }
    world.save();
    ctx.send(1968, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1968 save slot=' + String(d?.strValue ?? '-'));
  },
  // 1969 礼盒：仓库没有任何宝箱奖励配置与台账，只回空 ack（客户端收到后自己重发 1966）。
  1969: (_d, ctx, uuid) => ackCode(ctx, 1969, 0, uuid),
  1970: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1970, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1970, -1, uuid);
    const snap = bsSnap(p);
    const r = bsPartRoll(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1970 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1970, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1970, -1, uuid); }
    world.save();
    ctx.send(1970, r.body, 0, uuid);
    ctx.log('BAOSHI 1970 roll part=' + String(d?.strValue ?? '-') + ' skip=' + String(d?.intValue2 ?? 0) + ' cost=' + JSON.stringify(r.costs ?? []));
  },
  1971: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1971, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1971, -1, uuid);
    const r = bsPartSave(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1971 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1971, -1, uuid); }
    world.save();
    ctx.send(1971, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1971 save part=' + String(d?.strValue ?? '-'));
  },
  1972: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1972, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1972, -1, uuid);
    const snap = bsSnap(p);
    const r = bsPartActivate(p, d?.strValue);
    if (!r.ok) { ctx.log('BAOSHI 1972 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1972, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1972, -1, uuid); }
    world.save();
    ctx.send(1972, r.body, 0, uuid);
    ctx.push(1966, bsPanel(p), 0, 0);
    ctx.log('BAOSHI 1972 activate part=' + String(d?.strValue ?? '-'));
  },
  1973: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1973, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1973, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoUnlock(p, d?.str);
    if (!r.ok) { ctx.log('BAOSHI 1973 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1973, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1973, -1, uuid); }
    world.save();
    ctx.send(1973, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1973 unlock duo=' + String(d?.str ?? '-'));
  },
  1974: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1974, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1974, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoUpgrade(p, d?.strValue, Number(d?.intValue) === 1);
    if (!r.ok) { ctx.log('BAOSHI 1974 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1974, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1974, -1, uuid); }
    world.save();
    ctx.send(1974, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1974 upgrade duo=' + String(d?.strValue ?? '-') + ' keep=' + String(d?.intValue ?? 0));
  },
  1975: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1975, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1975, -1, uuid);
    const snap = bsSnap(p);
    const r = bsDuoRemold(p, d?.strValue, Number(d?.intValue ?? -1));
    if (!r.ok) { ctx.log('BAOSHI 1975 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1975, -1, uuid); }
    if (!bsSpend(ctx, p, r.costs)) { bsRestore(p, snap); return ackCode(ctx, 1975, -1, uuid); }
    world.save();
    ctx.send(1975, r.body, 0, uuid);
    // 这里不能推 1977：客户端 BaoShiGaiZaoDlg 正在用 S2C_1975 的 tempAttr 做预览，全量面板会把它冲掉。
    ctx.log('BAOSHI 1975 remold duo=' + String(d?.strValue ?? '-') + ' lock=' + String(d?.intValue ?? -1) + ' lucky=' + String(r.guaranteed ? 'hit' : '-'));
  },
  1976: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1976, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1976, -1, uuid);
    const r = bsDuoRemoldSave(p, d?.str);
    if (!r.ok) { ctx.log('BAOSHI 1976 reject ' + String(r.reason ?? '-')); return ackCode(ctx, 1976, -1, uuid); }
    world.save();
    ctx.send(1976, r.body, 0, uuid);
    ctx.push(1977, bsDuoPanel(p), 0, 0);
    ctx.log('BAOSHI 1976 save duo=' + String(d?.str ?? '-'));
  },
  1977: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1977, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1977, -1, uuid);
    ctx.send(1977, bsDuoPanel(p), 0, uuid);
  },
  // ---- 第 108 轮：跨服活动/战前红点 TeamFbActivityManager 族 2141/2143/2145/2147（只读红点，见 server/src/teamfbactivity.ts）----
  // 由 S2C_1216（tbOpenPayload，已有 handler）getActivityOpen() 门槛拉起，四个号只推导布尔红点、不写存档。
  2141: (_d, ctx, uuid) => {
    // 第 196 轮：旧表 proto/msgmap.json 连 QDInfo 都没登记（HOT 才有），ctx.send 会打
    // "no response type for msgId 2141" 并丢帧；旧表只回 14 字节空 ack。
    if (!isHot()) return ackCode(ctx, 2141, 0, uuid);
    ctx.send(2141, zqSignPayload(ctx.player), 0, uuid);
  },
  2142: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{strValue:id,intValue:0 补签}，resp=IdsMsg{strs:[id]}；旧表全缺 ⇒ ack。
    if (!isHot()) return ackCode(ctx, 2142, 0, uuid);
    // 第三个参数是 now，绝不能把 intValue 传进去：普通领取的 intValue 缺省为 0 会让窗口
    // 锚点回落到 1970 附近，2141 的 state 全错（补签也会被当作 1969 年窗口）。
    const r = zqClaim(ctx.player, d?.strValue);
    if (!r.ok) return ackCode(ctx, 2142, -1, uuid);
    for (const [tid, n] of r.grants) grantFwItem(ctx, tid, n);
    world.save();
    ctx.send(2142, { strs: r.strs }, 0, uuid);
    ctx.log('ZHANQIAN 2142 claim id=' + r.id + ' grants=' + r.grants.length);
  },
  // 第 201 轮：2143/2145 由占位红点改成真表实现（ZhanQianTaskData 13 条 / Gift2 5 条 + Gift1 7 条）。
  2143: (_d, ctx, uuid) => {
    // HOT resp=RobotAccepttask；旧表全缺 ⇒ 14 字节空 ack（不能 send，会抛 no response type）。
    if (!isHot()) return ackCode(ctx, 2143, 0, uuid);
    const panel = zqtPanel(ctx.player);
    ctx.send(2143, panel, 0, uuid);
    ctx.log('ZHANQIAN 2143 tasks=' + panel.robotTask.length);
  },
  2144: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{intValue:type,strValue:id} resp=RobotAccepttask（全量面板）。
    if (!isHot()) return ackCode(ctx, 2144, 0, uuid);
    const r = zqtClaim(ctx.player, d?.strValue, d?.intValue);
    if (!r.ok || !r.panel) return ackCode(ctx, 2144, -1, uuid);
    let granted = 0;
    for (const [tid, n] of r.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(2144, r.panel, 0, uuid);
    ctx.log('ZHANQIAN 2144 claim id=' + r.id + ' grants=' + granted + '/' + r.awards.length);
  },
  2145: (d, ctx, uuid) => {
    // HOT req=IntMsg{it:tab} resp=IntStrMsgList；tab0=军备礼包(Gift2)/tab1=战备礼包(Gift1)/其它回空列表。
    if (!isHot()) return ackCode(ctx, 2145, 0, uuid);
    const list = zqtGiftList(ctx.player, d?.it);
    ctx.send(2145, { ...list, hdEndTime: '' }, 0, uuid);
    ctx.log('ZHANQIAN 2145 gifts tab=' + String(d?.it ?? '-') + ' rows=' + list.list.length);
  },
  2146: (d, ctx, uuid) => {
    // HOT req=IntStrMsg{intValue:tab,strValue:giftId} resp=IntMsg{it:已购次数}。
    if (!isHot()) return ackCode(ctx, 2146, 0, uuid);
    const b = zqtGiftBuy(ctx.player, d?.intValue, d?.strValue);
    if (!b.ok) {
      ctx.log('ZHANQIAN 2146 reject ' + String(d?.strValue ?? '-') + ' ' + String(b.reason ?? 'unknown'));
      return ackCode(ctx, 2146, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of b.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    // 货币礼包（tab0 的 10202）扣款后必须回读余额，否则客户端商店余额不动。
    if (b.cost > 0 && b.costCur.length > 0) {
      const left = Math.max(0, Number((ctx.player?.wallets ?? {})[b.costCur] ?? 0) || 0);
      // key 必须是整数（AttributeChangeResp.attrs.key 是 int32，传字符串会 verify 失败丢帧）。
      pushAttrs(ctx, String(ctx.player?.id ?? ''), [{ key: Number(b.costCur) || 0, value: String(left) }], 0);
    }
    ctx.send(2146, { it: b.count }, 0, uuid);
    ctx.log('ZHANQIAN 2146 buy ' + b.id + ' tab=' + String(d?.intValue ?? '-') + ' cost=' + b.cost + ' grants=' + granted + '/' + b.awards.length + ' count=' + b.count);
  },
  // 第 256 轮：2147/2148/2149 由占位回包改成 ZhanQianPassData 真表实现（20 档 · 双轨）。
  // 诚实边界：客户端 TeamFbPassView.rechargeId='4184' 在 RechargeData.txt 496 行里 0 命中 ⇒ 本仓没有
  // 「购买通行证」通道，高级轨一律未购（status=0 / it3=0 / 2148 track=1 回 -1），见 zhanqian.ts 顶部注释。
  2147: (_d, ctx, uuid) => {
    // HOT resp=FundInfo；count 与战备任务族（F_Hyd）同源，取 zqtHydTick 的累计活跃度 + 已买点数。
    if (!isHot()) return ackCode(ctx, 2147, 0, uuid);
    const body = zqPassPayload(ctx.player);
    ctx.send(2147, body, 0, uuid);
    ctx.log('ZHANQIAN 2147 pass status=' + body.status + ' count=' + body.count + ' tiers=' + body.list.length);
  },
  2148: (d, ctx, uuid) => {
    // HOT req=Int2Msg{it1:-1,it2:track} resp=IntStrs{id,strs}；客户端 it1 恒 -1（档位 id 丢弃）⇒ 整轨一次领完。
    if (!isHot()) return ackCode(ctx, 2148, 0, uuid);
    const r = zqPassClaim(ctx.player, d?.it1, d?.it2);
    if (!r.ok) {
      ctx.log('ZHANQIAN 2148 reject ' + String(r.reason ?? 'unknown') + ' track=' + String(d?.it2 ?? '-') + (r.superTrack ? ' no-recharge' : ''));
      return ackCode(ctx, 2148, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of r.items) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(2148, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log('ZHANQIAN 2148 claim tiers=' + r.strs.join(',') + ' grants=' + granted + '/' + r.items.length);
  },
  2149: (d, ctx, uuid) => {
    // HOT req=IntMsg{it:点数} resp=FundInfo；1 点 = ZhanQianConstData.buyHuoYueDu 首位（实测 5）绑金，扣 p.gold。
    if (!isHot()) return ackCode(ctx, 2149, 0, uuid);
    const pl = ctx.player;
    const r = zqPassBuy(pl, d?.it);
    if (!r.ok) {
      ctx.log('ZHANQIAN 2149 reject ' + String(r.reason ?? 'unknown') + ' want=' + String(d?.it ?? '-'));
      return ackCode(ctx, 2149, -1, uuid);
    }
    world.save();
    if (r.cost > 0 && pl) {
      // 10003/10004 都映射 p.gold（index.ts:1449 同口径），扣款后必须回读余额，否则 HUD 不动。
      pushAttrs(ctx, String(pl.id ?? ''), [
        { key: 10003, value: String(pl.gold ?? 0) },
        { key: 10004, value: String(pl.gold ?? 0) },
      ], 0);
    }
    const body = zqPassPayload(pl);
    ctx.send(2149, body, 0, uuid);
    ctx.log('ZHANQIAN 2149 buy points=' + r.points + ' cost=' + r.cost + ' count=' + body.count + ' cap=' + r.max);
  },
  // ---- 第 109 轮：平台活动数据 ActManager / WX-Alipay-DX 族 773/777/824/828（只读，见 server/src/platformactivities.ts）----
  // ActManager._init 按 platform/pcPlatform 互斥分支拉起；四号均无请求体，只读状态不写存档。
  773: (_d, ctx, uuid) => ctx.send(773, wxActivitiesPayload(), 0, uuid),
  777: (_d, ctx, uuid) => ctx.send(777, dxActivitiesPayload(), 0, uuid),
  824: (_d, ctx, uuid) => ctx.send(824, alipayActivitiesPayload(), 0, uuid),
  828: (_d, ctx, uuid) => ctx.send(828, alipayPcRewardPayload(), 0, uuid),
  // ---- 第 189 轮 Batch-B3b：平台推广族 771 微信圈 / 772 邀请码 / 778 桌面 / 811 尊享 / 812 广告回执 / 823 支付宝 / 829 PC ----
  // 全部 hot-only（OLD 两侧都没有类型），首行 isHot 分流；778 无 resp 类型只能 ack。
  771: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(771, uuid);
    const r = wxClubClaim(ctx.player, Number(d?.intValue ?? 0), String(d?.strValue ?? ''),
      (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    if (r.body) ctx.send(771, r.body, r.code, uuid);
    else ackCode(ctx, 771, r.code, uuid);
  },
  // 772 绝不能 ack：空载荷解成 null 后客户端读 t.it 直接抛异常，成功失败都必须带 { it }。
  772: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(772, uuid);
    const r = wxInviteBind(ctx.player, String(d?.str ?? ''), Date.now());
    if (r.code === 0) world.save();
    ctx.send(772, r.body ?? { it: 0 }, r.code, uuid);
  },
  778: (d, ctx, uuid) => {
    // 该号在 msgmap 里没有 resp 类型：ctx.send 会 encode 失败丢帧，只能 ack。
    if (!isHot()) return ctx.ack(778, uuid);
    const r = dxDesktopClaim(ctx.player, String(d?.str ?? ''), (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    ctx.ack(778, uuid);
  },
  811: (_d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(811, uuid);
    ctx.send(811, zunxiangListPayload(), 0, uuid);
  },
  812: (_d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(812, uuid);
    ctx.send(812, adReceiptPayload(ctx.player, Date.now()), 0, uuid);
  },
  823: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(823, uuid);
    const r = alipayClaim(ctx.player, Number(d?.intValue ?? 0), String(d?.strValue ?? ''),
      (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    if (r.body) ctx.send(823, r.body, r.code, uuid);
    else ackCode(ctx, 823, r.code, uuid);
  },
  829: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(829, uuid);
    const r = alipayPcClaim(ctx.player, String(d?.str ?? ''), (t, c) => addItemToBag(ctx, t, c), Date.now());
    if (r.code === 0) world.save();
    ctx.send(829, r.body ?? { it: 0 }, r.code, uuid);
  },

  // ---- 第 110 轮：MainManager 登录态查询族 699/941/1364/1366/1368（只读，见 server/src/mainmanager.ts）----
  // EnterGameSuc 登录帧拉起；699/941 全渠道，1364/1366/1368 仅 QQ 渠道。五号全无请求体（1368 带 IntMsg.it 回显）。
  // 699 全身幻化列表（第 143 轮实化）：bodyless -> WholeHuanHuaResp{huanHua:[{id,state}]}
  // 客户端 HuanhuaManager 在 ITEM_CHANGE 命中 qs 锁道具时补发，面板靠它初始化 qsHuanhuaInfos。
  // 旧表 msgmap 连 699 的 resp 类型都没有（proto/gamepb.proto 里没有 WholeHuanHuaResp），
  // 带包体会撞 "no response type for msgId 699"，所以旧表只回空 ack。
  699: (_d, ctx, uuid) => (isHot() ? ctx.send(699, qsPayload(ctx.player), 0, uuid) : ctx.ack(699, uuid)),
  941: (_d, ctx, uuid) => ctx.send(941, dreamPanelPayload(), 0, uuid),
  1364: (_d, ctx, uuid) => ctx.send(1364, qqAwardPayload(), 0, uuid),
  1366: (_d, ctx, uuid) => ctx.send(1366, qqWanKaPayload(), 0, uuid),
  1368: (d, ctx, uuid) => ctx.send(1368, sanduanPayload(d?.it), 0, uuid),
  // ---- 第 111 轮：QQ 大厅·坐骑/宠物状态查询族 1363/1371/1372/1373（只读，见 server/src/qqhall.ts）----
  // 1363 由大厅角色奖励面板拉起；1371 坐骑面板 refresh（bodyless）；1372/1373 激活/骑乘按钮。
  // 四号全为只读占位帧：列表取真实配置表，carry 三态在回包里推导，不写存档。
  1363: (d, ctx, uuid) => ctx.send(1363, daTingRolePayload(), 0, uuid),
  1371: (_d, ctx, uuid) => ctx.send(1371, corraListPayload(), 0, uuid),
  1372: (d, ctx, uuid) => ctx.send(1372, corraActivatePayload(d?.str), 0, uuid),
  1373: (d, ctx, uuid) => ctx.send(1373, corraCarryPayload(d?.str), 0, uuid),
  // ---- 第 203 轮：愚人节星耀寻宝 1857/1858/1859 + 909 族实化（真实台账 server/src/aprilfools.ts）----
  // 九号共用 XunBaoInfo；两表 msgmap 里旧表全无 req/resp ⇒ 非 HOT 一律空 ack，绝不 ctx.send。
  // starLv/starNum/leijiReward 来自 p.af 台账；九宫格与宝箱仍是占位（见模块头注释）。
  909: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 909, 0, uuid);
    ctx.send(909, afBody(ctx.player), 0, uuid);
  },
  910: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 910, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 910, -1, uuid);
    const c = afLeijiClaim(p, d?.str);
    if (!c.ok) {
      ctx.log('APRILFOOLS 910 reject ' + String(d?.str ?? '') + ' ' + String(c.reason ?? ''));
      return ackCode(ctx, 910, -1, uuid);
    }
    let granted = 0;
    if (c.row?.item && grantFwItem(ctx, c.row.item[0], c.row.item[1])) granted++;
    world.save();
    ctx.send(910, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 910 claim id=' + String(c.row?.id ?? '') + ' grants=' + granted + ' sum=' + c.state.sum);
  },
  912: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 912, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 912, -1, uuid);
    const plan = afDrawPlan(d?.it1);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 912 reject count=' + String(d?.it1 ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 912, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 912 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 912, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(912, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 912 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum + ' starNum=' + dr.state.starNum);
  },
  913: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 913, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 913, -1, uuid);
    const plan = afDrawPlan(d?.it);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 913 reject count=' + String(d?.it ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 913, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 913 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 913, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(913, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 913 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum);
  },
  914: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 914, 0, uuid);
    ctx.send(914, afBody(ctx.player), 0, uuid);
  },
  // 1857 升星（星满后 confirm）；1858 拉状态；1859 星耀寻宝抽取 Int2Msg{it1:1|10,it2:skip}
  1857: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1857, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1857, -1, uuid);
    const plan = afStarPlan(p);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 1857 reject lv=' + plan.lv + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1857, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 1857 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1857, -1, uuid);
    }
    const up = afStarApply(p);
    world.save();
    ctx.send(1857, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 1857 starup ' + plan.lv + '->' + up.state.starLv + ' left=' + up.state.starNum);
  },
  1858: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1858, 0, uuid);
    ctx.send(1858, afBody(ctx.player), 0, uuid);
  },
  1859: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1859, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1859, -1, uuid);
    const plan = afDrawPlan(d?.it1);
    if (!plan.ok) {
      ctx.log('APRILFOOLS 1859 reject count=' + String(d?.it1 ?? '') + ' ' + String(plan.reason ?? ''));
      return ackCode(ctx, 1859, -1, uuid);
    }
    if (plan.pay && !consumeItems(p, [{ tempId: plan.pay[0], count: plan.pay[1] }])) {
      ctx.log('APRILFOOLS 1859 no-item ' + plan.pay[0] + 'x' + plan.pay[1]);
      return ackCode(ctx, 1859, -1, uuid);
    }
    const dr = afDrawApply(p, plan.count);
    world.save();
    ctx.send(1859, afBody(p), 0, uuid);
    ctx.log('APRILFOOLS 1859 draw n=' + plan.count + ' gain=' + dr.gain + ' sum=' + dr.state.sum + ' starNum=' + dr.state.starNum);
  },
  // ---- 第 113 轮：春节转盘 SpringPrizeDrawDlg 族 738/740/741/742（只读，见 server/src/springprize.ts）----
  // 738/741 是 bodyless；742 回调读 IdMsg.str；740 换大奖无回调。740/742 的 resp 仅在
  // MessageProto 枚举出现、client-hot 无 S2C_740/S2C_742 业务引用，不计入「已下发」口径。
  738: (_d, ctx, uuid) => ctx.send(738, zhuanPanPayload(), 0, uuid),
  740: (d, ctx, uuid) => ctx.send(740, prizeIdPayload(d), 0, uuid),
  741: (_d, ctx, uuid) => ctx.send(741, zhuanPanResetPayload(), 0, uuid),
  742: (d, ctx, uuid) => ctx.send(742, prizeIdPayload(d), 0, uuid),
  // ---- 第 114 轮：国庆寻宝 ElevenXunBaoView 族 1441/1442/1443/1444/1445（只读，见 server/src/elevenxunbao.ts）----
  // 1441/1445 bodyless；1442/1443/1444 带请求体但回包 XunBaoInfo 有标量字段，
  // 统一 ctx.send(id,payload,0,uuid)，不用 ackCode（ackCode 会丢回包体）。
  1441: (_d, ctx, uuid) => ctx.send(1441, elevenXunBaoPayload(), 0, uuid),
  1442: (_d, ctx, uuid) => ctx.send(1442, elevenXunBaoPayload(), 0, uuid),
  1443: (_d, ctx, uuid) => ctx.send(1443, elevenXunBaoPayload(), 0, uuid),
  1444: (_d, ctx, uuid) => ctx.send(1444, elevenXunBaoPayload(), 0, uuid),
  1445: (_d, ctx, uuid) => ctx.send(1445, elevenXunBaoPayload(), 0, uuid),
  // ---- 第 115 轮 / 第 228 轮：春节巅峰榜 SpringPeakRankSubView 族 2042/2044/2047（见 server/src/springpeak.ts）----
  // 2044/2047 的 HOT 表只有 req(IdMsg) 没有 resp ⇒ 结果只能靠帧头 code（ackCode(0/-1)），正文恒空。
  // 2042 的 taskId/taskScore/taskStatus 现在取真台账：hd_chongqian 用 476 累计充值 rmb，
  // hd_costgold 因仓库无「累计消耗货币」台账恒 0（标 unwired，不编造）。
  2042: (d, ctx, uuid) => ctx.send(2042, springRankPayload(d?.str, Date.now(), ctx.player), 0, uuid),
  2044: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2044, -1, uuid);
    const id = String(d?.str ?? '');
    const r = springPeakTaskClaim(p, id);
    if (!r.ok) {
      ctx.log('SPRING 2044 fail id=' + id + ' reason=' + (r.reason ?? '?') + ' need=' + String(r.row?.need ?? 0) +
        ' progress=' + String(r.progress ?? 0) + ' source=' + String(r.source ?? '?'));
      return ackCode(ctx, 2044, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    ctx.log('SPRING 2044 ok id=' + (r.row?.id ?? '') + ' need=' + String(r.row?.need ?? 0) +
      ' progress=' + String(r.progress ?? 0) + ' source=' + String(r.source ?? '?') + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 2044, 0, uuid);
  },
  2047: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2047, -1, uuid);
    if (!isHot()) return ackCode(ctx, 2047, 0, uuid);
    const rank = String(d?.str ?? '');
    const r = springPeakGiftGrant(p, rank);
    if (!r.ok) {
      ctx.log('SPRING 2047 fail rank=' + rank + ' reason=' + (r.reason ?? '?'));
      return ackCode(ctx, 2047, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    ctx.log('SPRING 2047 ok rank=' + rank + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 2047, 0, uuid);
  },
  // ---- 第 173 轮：春节伤害榜 749 + 巅峰榜礼包态 2046（见 server/src/springharm.ts）----
  // 749 双表都要回真榜：SpringHarmDlg 裸 .sort() 且 rank>100 点奖会崩，helper 保证非空、rank 1..100，
  // 真人 playerInfo 走 viewPlayerOf，机器人整字段省略（{} 会让 UserModelComp.showPlayer 解 playerMsg.race 崩）。
  749: (_d, ctx, uuid) => {
    ctx.send(749, springHarmBody(ctx, liveCtxs, isHot()), 0, uuid);
  },
  // 2046 只存在于 HOT 响应表且旧表客户端无监听：OLD 直接 return，不回空包也不记覆盖。
  2046: (_d, ctx, uuid) => {
    if (!isHot()) return;
    ctx.send(2046, springPeakGiftPayload(ctx.player), 0, uuid);
  },
  // ---- 第 116 轮：外域活动 WYHD 族 1571/1576/1579/1587（纯读状态查询，见 server/src/wyhd.ts）----
  // 1571/1576/1579 无请求体；1587 带 IntMsg{it:配置id}（客户端传 1）。四个都回完整 payload，
  // 用 ctx.send（不是 ackCode）。time/endTime/hdEndTime 一律绝对毫秒（登录 serverTime=Date.now()）。
  1571: (_d, ctx, uuid) => ctx.send(1571, signPayload(ctx.player), 0, uuid),
  1576: (_d, ctx, uuid) => ctx.send(1576, passPayload(ctx.player), 0, uuid),
  1579: (_d, ctx, uuid) => ctx.send(1579, dailyPayload(ctx.player), 0, uuid),
  1587: (d, ctx, uuid) => ctx.send(1587, zunxiangPayload(d?.it), 0, uuid),
  // ---- 第 131 轮：外域活动 WYHD 剩余 10 号（1572/1573/1574/1577/1578/1581/1582/1583/1585/1588）----
  // 语义：只做协议 + 领取台账（p.wyhd），奖励不发包；面板的已领标记/次数/战令档位因此自洽。
  // 回调式接口（客户端 sendMsgCallBack）：1572/1573/1574/1581/1582/1583/1585 必须带请求 uuid 回。
  // 1577/1588 走 sendMsg + addEvent，但也照常带 uuid（sendMsgCallBack 兼容）。
  1572: (d, ctx, uuid) => {
    const r = signClaimPayload(ctx.player, d?.strValue, d?.intValue);
    world.save();
    ctx.send(1572, { id: r.id, strs: r.strs }, 0, uuid);
  },
  1573: (_d, ctx, uuid) => ctx.send(1573, giftListPayload(ctx.player, _d?.it), 0, uuid),
  // 1574 买满/未知礼包也回 code 0：客户端回调只判 code，真正的可买状态由 1573 的 list 推，
  // 回 -1 只会弹一条无意义的错误提示。
  1574: (d, ctx, uuid) => {
    const r = giftBuyPayload(ctx.player, d?.intValue, d?.strValue);
    if (r.ok) world.save();
    ctx.send(1574, { it: r.it }, 0, uuid);
  },
  1577: (d, ctx, uuid) => {
    const r = passClaimPayload(ctx.player, d?.it2);
    if (r.strs.length) world.save();
    ctx.send(1577, { strs: r.strs }, 0, uuid);
  },
  1578: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = passBuyPayload(p, d?.it);
    if (!r.ok && r.reason === 'money') return ctx.send(20, { errorNum: -1, param: ['货币不足'] }, 0, uuid);
    if (r.ok) {
      pushMoneyAll(ctx, p, uuid);
      world.save();
    }
    ctx.send(1578, r.body, 0, uuid);
  },
  // 1581 的 HOT 表没有 resp 类型（msgmap.resp 为 undefined），带包体会 encode 失败：
  // 客户端 S2C_1581 监听器只判 code、不读 body，因此用 ctx.push 回空帧。
  1581: (d, ctx, uuid) => {
    const r = dailyClaimPayload(ctx.player, d?.str);
    if (r.strs.length) world.save();
    ctx.push(1581, null, 0, uuid);
    // 第 189 轮 Batch-A6：领取后台账（p.wyhd.daily）变化 ⇒ 重算每日红点；全领完 status=0（客户端不点亮）。
    if (isHot() && r.strs.length) {
      const wyhdRed = apWyhdDailyRedPush(ctx.player);
      if (wyhdRed.ok) ctx.send(1580, wyhdRed.payload, 0, 0);
    }
  },
  1582: (_d, ctx, uuid) => {
    const r = dailyWeekPayload(ctx.player);
    world.save();
    ctx.send(1582, { strs: r.strs }, 0, uuid);
  },
  1583: (d, ctx, uuid) => {
    const r = advClaimPayload(ctx.player, d?.str);
    world.save();
    // 第 189 轮 Batch-A6：旧表没有 1583 的 req/resp 类型（HOT 侧是 IdMsg/IdMsg），
    // ctx.send 会打 "no response type for msgId 1583" 并丢帧 ⇒ 旧表只回空 ack，台账照常落盘。
    if (!isHot()) return ackCode(ctx, 1583, 0, uuid);
    ctx.send(1583, { str: r.str }, 0, uuid);
    // 第 189 轮 Batch-A6：领取后该探险行 status 由 1 变 3，必须单独推 1584
    //（1583 的回调客户端只判 code，不会自己改行状态；行状态唯一来源是 1586 全量 / 1584 单行）。
    // 前置：id 已在 maoxianInfo 里 = 登录时 1586 已到，否则这一帧被静默丢弃（无害）。
    if (isHot()) {
      const advRow = apWyhdAdvRowPush(ctx.player, r.str);
      if (advRow.ok) ctx.send(1584, advRow.payload, 0, 0);
    }
  },
  1585: (_d, ctx, uuid) => {
    const r = signAllPayload(ctx.player);
    if (r.count > 0) world.save();
    ctx.send(1585, { it: r.it }, 0, uuid);
  },
  1588: (d, ctx, uuid) => {
    const r = zunBuyPayload(ctx.player, d?.it);
    world.save();
    ctx.send(1588, { it: r.it }, 0, uuid);
  },
  // ---- 第 117 轮：遗失的宝藏 Treasure 族 1381/1382（纯读占位，见 server/src/treasure.ts）----
  // 1381 bodyless 回 MissRewardsList（day/week 各 1 行有效占位）；1382 伪领取回空 IdMsg，
  // 客户端收到 code 0 只重发 1381，无存档无发物。
  1381: (_d, ctx, uuid) => ctx.send(1381, missRewardsPayload(), 0, uuid),
  1382: (d, ctx, uuid) => ctx.send(1382, updateTreasurePayload(d), 0, uuid),
  // ---- 第 118 轮：公会津贴 GuildJinTie 族（1951/1952 列表 + 第 179 轮 1953/1954/1955 赠送，见 server/src/guildjintie.ts）----
  // 1951/1952 均 bodyless，回真实台账渲染的 payload；items 各 >=1 行，time 毫秒，reCount=剩余可送总数。
  // 1953 赠送（模式 1 单类型 / 模式 2 一键全送），消耗 1 个 wuPinId 道具并发 S2C_1956 推送；
  // 1954 津贴详情（GuildJinTieInfo，getInfo >=1 行）；1955 HOT 表无 resp 类型只回 code 帧。
  // 五号均为热更表独有（旧表 proto/msgmap.json 的 1951–1956 req/resp 全无类型，encode 会打
  // "no response type for msgId"），旧表一律走空 ack。
  1951: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1951, 0, uuid);
    return ctx.send(1951, jinTieListPayload(Date.now(), ctx.player), 0, uuid);
  },
  1952: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1952, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1952, myJinTieListPayload(), 0, uuid);
    return ctx.send(1952, myJinTieListPayload(p, (t) => countItem(p, t)), 0, uuid);
  },
  1953: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1953, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1953, { strs: [String(d?.strValue ?? '')] }, -1, uuid);
    const mode = d?.intValue;
    const typeId = String(d?.strValue ?? '');
    const r = jtSend(p, mode, typeId, (t) => countItem(p, t), (need) => consumeItems(p, need), Date.now(), (pp) => ({ id: String(pp.id ?? ''), name: String(pp.name ?? '') }));
    if (!r.ok) {
      console.log('GUILDJINTIE 1953 reject mode=' + String(mode) + ' type=' + typeId + ' reason=' + r.reason);
      return ctx.send(1953, { strs: [typeId || 'JinTie011'] }, -1, uuid);
    }
    world.save();
    for (const id of r.strs) {
      const row = jtRowOf(id);
      if (row?.wuPinId) pushItemStock(ctx, p, row.wuPinId);
    }
    ctx.send(1953, { strs: r.strs }, 0, uuid);
    ctx.push(1956, { strs: r.strs }, 0, 0);
    console.log('GUILDJINTIE 1953 send mode=' + String(mode) + ' strs=' + r.strs.join(','));
  },
  1954: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1954, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(1954, jtInfoPayload(p, d?.str, Date.now()), 0, uuid);
    return ctx.send(1954, jtInfoPayload(p, d?.str, Date.now(), (pp) => ({ id: String(pp.id ?? ''), name: String(pp.name ?? '') })), 0, uuid);
  },
  1955: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1955, 0, uuid);
    return ackCode(ctx, 1955, 0, uuid);
  },
  // ---- 第 180 轮：职业皮肤引导 934/935/936（热更表独有；回包零帧防二次弹窗）----
  // 934 it=1 恶魔猎手职业引导 / it=2 皮肤引导；935/936 it=0 勾选、1 取消。
  // 展示只在登录后按职业 push；客户端回包也进同一处理器，所以响应一律 it*(全 0)。
  934: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 934, 0, uuid);
    const it = Number(d?.it ?? 0);
    if (it !== 1 && it !== 2) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (markConfirm(ctx.player, it === 1 ? '934:1' : '934:2')) world.save();
    ctx.send(934, introPayload(0), 0, uuid);
    console.log('JOBSKIN 934 confirm it=' + String(it));
  },
  935: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 935, 0, uuid);
    if (Number(d?.it ?? -1) === 0 && markConfirm(ctx.player, '935')) world.save();
    ctx.send(935, panelPush(false), 0, uuid);
    console.log('JOBSKIN 935 it=' + String(d?.it ?? -1));
  },
  936: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 936, 0, uuid);
    if (Number(d?.it ?? -1) === 0 && markConfirm(ctx.player, '936')) world.save();
    ctx.send(936, panelPush(false), 0, uuid);
    console.log('JOBSKIN 936 it=' + String(d?.it ?? -1));
  },
  // ---- 第 119 轮：TBC 轮制排行榜 1662/1665（bodyless，共用 GuiNaRankInfo，复用 mtFavorRank）----
  1662: (_d, ctx, uuid) => ctx.send(1662, tbcGuiNaRankPayload(ctx.player), 0, uuid),
  1665: (_d, ctx, uuid) => ctx.send(1665, tbcGuiNaRankPayload(ctx.player), 0, uuid),
  // ---- 半周年活动（HalfYear，server/src/halfyear.ts）第 101 轮：1311–1330 二十号 ----
  // 三套换皮活动里只有半周年带真实领取：签到/累计签到/战令/礼包/兑换/翻牌全部落 p.halfyear。
  // 1319/1325/1326/1328/1329 是结构桩（客户端没有 1319/1325/1326 的调用点，1328 只借它刷新 1313）。
  1311: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1311, -1, uuid);
    ctx.send(1311, hyQdPayload(p), 0, uuid);
  },
  // 1312 领签到 {strValue:HalfYearSignedData.id, intValue:0 每日档 / 1 累计档}
  //      -> IntStrs{id:档位(0/1), strs:已领 id}；客户端用 id 决定去哪个表查奖励
  1312: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1312, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = hySign(p, id, lane);
    if (!r.ok) {
      ctx.send(1312, { id: r.lane, strs: r.strs }, -1, uuid);
      ctx.log("HALFYEAR SIGN REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    // 第208轮：只有 lane 0 真实签到计入 F_HdSign；签到积分进入 F_Hyd，并补推新可领任务。
    if (lane === 0) hytOnSign(p);
    hytHydTick(p);
    for (const rid of hytReadyRows(p)) {
      const body = hytRow(p, rid);
      if (body && isHot()) ctx.push(1889, body, 0, 0);
    }
    world.save();
    ctx.send(1312, { id: r.lane, strs: r.strs }, 0, uuid);
    ctx.log("HALFYEAR SIGN " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1313 战令面板 FundInfo（HalfYearPassData 12 档；it2 免费档 / it3 付费档：0 未达 1 可领 2 已领）
  1313: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1313, -1, uuid);
    ctx.send(1313, hyPassPayload(p), 0, uuid);
  },
  // 1314 领战令 {it1:-1（客户端不传档位）, it2:0 免费档 / 1 付费档} -> IntStrs{id:lane, strs:[档位 id]}
  1314: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1314, -1, uuid);
    const lane = Number(d?.it2) === 1 ? 1 : 0;
    const r = hyPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(1314, { id: lane, strs: [] }, -1, uuid);
      ctx.log("HALFYEAR PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1314, { id: lane, strs: [r.rowId] }, 0, uuid);
    ctx.log("HALFYEAR PASS " + p.name + " lane=" + lane + " row=" + r.rowId);
  },
  // 1315 礼包已购次数 IntStrMsgList（it:0 Gift1Data / 1 Gift2Data）
  1315: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1315, -1, uuid);
    ctx.send(1315, hyGiftPayload(Number(d?.it) === 1 ? 1 : 0, p), 0, uuid);
  },
  // 1316 领免费礼包 {intValue:组, strValue:礼包 id} -> IntMsg{it:领取后已购次数}
  1316: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1316, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = hyGiftClaim(lane, p, id);
    if (!r.ok) {
      ctx.send(1316, { it: r.bought }, -1, uuid);
      ctx.log("HALFYEAR GIFT REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1316, { it: r.bought }, 0, uuid);
    ctx.log("HALFYEAR GIFT " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1317 兑换面板 NewYearInfo（HalfYearExchangeData + 庆典币 exChangeItemId）
  1317: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1317, -1, uuid);
    ctx.send(1317, hyExchangePayload(p), 0, uuid);
  },
  // 1318 兑换 {intValue:数量, strValue:兑换 id}（msgmap 没有 resp 类型，只回空 ack 帧）
  1318: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1318, -1, uuid);
    const id = String(d?.strValue ?? '');
    const qty = Number(d?.intValue) || 1;
    const r = hyExchangeBuy(p, id, qty);
    if (!r.ok) {
      ackCode(ctx, 1318, -1, uuid);
      ctx.log("HALFYEAR EXCHANGE REJECT " + p.name + " id=" + id + " qty=" + qty);
      return;
    }
    if (r.cost.length && !consumeItems(p, r.cost)) {
      ackCode(ctx, 1318, -1, uuid);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1318, 0, uuid);
    ctx.log("HALFYEAR EXCHANGE " + p.name + " id=" + id + " qty=" + qty);
  },
  // 1319 版本号兜底（客户端没有调用点，与 1330 同口径回 999）
  1319: (_d, ctx, uuid) => ctx.send(1319, actIntPayload(), 0, uuid),
  // 1320 翻牌面板 ZhuanPanInfo（35 格 + 大奖格 18）
  1320: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1320, -1, uuid);
    ctx.send(1320, hyZhuanPayload(p), 0, uuid);
  },
  // 1321 大奖列表 IntStrMsgList（HalfYearZhuanPanPrizeData 15 档 + 已获得次数）
  1321: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1321, -1, uuid);
    ctx.send(1321, hyPrizeListPayload(p), 0, uuid);
  },
  // 1322 选大奖 {str:大奖 id} -> IdMsg{str}
  1322: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1322, -1, uuid);
    const id = String(d?.str ?? '');
    const r = hyChooseBig(p, id);
    if (r.ok) world.save();
    ctx.send(1322, { str: r.ok ? id : '' }, r.ok ? 0 : -1, uuid);
    ctx.log("HALFYEAR BIG PRIZE " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  // 1323 重置一轮 -> IntMsg{it:新一轮轮次}
  1323: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1323, -1, uuid);
    const r = hyResetRound(p);
    world.save();
    ctx.send(1323, { it: r.lun }, 0, uuid);
    ctx.log("HALFYEAR RESET ROUND " + p.name + " lun=" + r.lun);
  },
  // 1324 翻一格 {it:pos} -> IdMsg{str:奖励 id}（'18' = 大奖格）；命中时同时推 S2C_44 奖励弹窗
  1324: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1324, -1, uuid);
    const pos = Number(d?.it) || 0;
    if (pos <= 0) return ctx.send(1324, null, -1, uuid);
    const cost = hyFlipCost();
    const drawn = p.halfyear?.flipped?.[String(pos)];
    if (!drawn && countItem(p, cost.tempId) < cost.count) {
      ctx.send(1324, null, -1, uuid);
      ctx.log("HALFYEAR FLIP REJECT " + p.name + " pos=" + pos + " cost=" + cost.tempId);
      return;
    }
    const r = hyFlip(p, pos);
    if (!r.ok) return ctx.send(1324, null, -1, uuid);
    if (!r.already) {
      consumeItems(p, [cost]);
      grantSignItems(ctx, p, { items: r.items });
      if (r.items.length) ctx.push(44, { weidu: 0, items: r.items.map(([tempId, count]) => ({ tempId, uuid: '', count })) });
      world.save();
    }
    ctx.send(1324, { str: r.awardId }, 0, uuid);
    ctx.log("HALFYEAR FLIP " + p.name + " pos=" + pos + " award=" + r.awardId);
  },
  // 1325 藏品任务 Accepttask（结构桩：客户端没有调用点）
  1325: (_d, ctx, uuid) => ctx.send(1325, hyCangPinTaskPayload(), 0, uuid),
  // 1326 任务奖励回显 IntStrMsg（结构桩）
  1326: (d, ctx, uuid) => ctx.send(1326, { intValue: Number(d?.intValue) || 0, strValue: String(d?.strValue ?? '') }, 0, uuid),
  // 1328 战令刷新 FundInfo（客户端只用它触发 1313 重取）
  1328: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1328, -1, uuid);
    ctx.send(1328, hyPassPayload(p), 0, uuid);
  },
  // 1329 活动开关 IntMsg{it:1}
  1329: (_d, ctx, uuid) => ctx.send(1329, hyOpenPayload(), 0, uuid),
  // ==== 第 125 轮：半周年集卡（藏品）抽奖 1881 / 1882 / 1886 ====
  // 语义、权重归一化与诚实边界见 server/src/halfyearcangpin.ts 顶部。
  // 1881 面板（HalfYearManager.initData 主动拉取，请求无包体）-> FuWenChouJiangInfo
  //   prizeList 至少一条：客户端 setSplash 直接读 prizeList[0].totalCount，无判空。
  1881: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1881, hcBlankInfo(), -1, uuid);
    ctx.send(1881, hcInfoPayload(p), 0, uuid);
    ctx.log('HYCANP 1881 ' + p.name);
  },
  // 1882 抽奖 Int2StrMsg{strValue:奖池 id, intValue:1=十连, intValue2:0 免费/1 广告/2 绑金/3 绑钻}
  //   -> FuWenChouJiangRes；成功时 itemList 必须非空，否则客户端动画不播且按钮停在禁用态。
  1882: (d, ctx, uuid) => {
    const p = ctx.player;
    const poolId = String(d?.strValue ?? '1');
    const ten = Number(d?.intValue ?? 0) === 1;
    const kind = Number(d?.intValue2 ?? 0);
    if (!p) {
      return ctx.send(1882, {
        zhjCount: 0, zhaoHuanCount: 0, freeCount: 0, adCount: 0, prizeId: poolId,
        itemList: [], bindGoldCount: 0, csCount: 0, totalCount: 0, todayCount: 0,
      }, -1, uuid);
    }
    const r = hcDraw(p, poolId, ten, kind);
    if (!r.ok) {
      ctx.send(1882, r.body, -1, uuid);
      ctx.log('HYCANP 1882 REJECT ' + p.name + ' kind=' + kind + ' ten=' + (ten ? 1 : 0) + ' why=' + r.reason);
      return;
    }
    for (const [tid, n] of r.awards) addCangPinItem(ctx, tid, n);
    world.save();
    ctx.send(1882, r.body, 0, uuid);
    ctx.log('HYCANP 1882 ' + p.name + ' kind=' + kind + ' times=' + r.times
      + ' total=' + Number((r.body as any).totalCount ?? 0) + ' money=' + r.costMoney + ' gold=' + r.costGold);
  },
  // 1886 领取累计档位 IdMsg{str:HalfYearCangPinRewardData.id} -> FuWenChouJiangInfo。
  //   已领视为成功（幂等，不再发奖）；未达标/非法 id 回 -1，客户端只判 code。
  1886: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ctx.send(1886, hcBlankInfo(), -1, uuid);
    const r = hcClaim(p, id);
    if (!r.ok) {
      ctx.send(1886, hcInfoPayload(p), -1, uuid);
      ctx.log('HYCANP 1886 REJECT ' + p.name + ' id=' + id + ' why=' + r.reason);
      return;
    }
    if (!r.already) {
      for (const [tid, n] of r.items) addCangPinItem(ctx, tid, n);
      world.save();
    }
    ctx.send(1886, hcInfoPayload(p), 0, uuid);
    ctx.log('HYCANP 1886 ' + p.name + ' id=' + id + (r.already ? ' already' : ' ok'));
  },
  // ==== 第 86 轮：英雄纪元 heroJiYuan（14 号 C2S + 1554/1555 两条只推号）====
  // 语义、六条载荷不变量与诚实边界见 server/src/herojiyuan.ts 顶部。
  // 第 228 轮：1549/1550/1551/1552/1553 走真存档（p.hjy），扭蛋与兑换真扣真发；
  // 1542/1544/1546/1556 仍是只回 code 的既存缺口（见 herojiyuan.ts 文件头「既存缺口」）。
  1541: (_d, ctx, uuid) => {
    ctx.send(1541, hjySignedPayload(), 0, uuid);
    ctx.log("HJY SIGNED " + (ctx.player?.name ?? "-"));
  },
  // 1542 IntStrMsg{strValue:签到表 id} -> IntStrs{id, strs}；strs 必须是签到表 id 字符串，
  // 客户端拿每个 s 去 getData(HeroJiYuanSignedData, s) 再取 item 拼奖励面板。
  1542: (d, ctx, uuid) => ctx.send(1542, hjySignedRewardPayload(d?.strValue), 0, uuid),
  // 1543 IntMsg{it:0 每日礼包 / 1 充值礼包} -> IntStrMsgList
  1543: (d, ctx, uuid) => ctx.send(1543, hjyGiftPayload(d?.it), 0, uuid),
  // 1544 的**响应类型是 IntMsg（只有 it），不是 IntStrMsg** —— msgmap.resp["1544"] = IntMsg，
  // 回 strValue/intValue 会被编码期丢掉（PROTO_DROP resp msgId=1544 keys=...）。客户端只判 0==code
  // 后重发 1543，所以正文用 it=1 表示「这一件买到了」。
  1544: (d, ctx, uuid) => {
    const body = hjyGiftBuyPayload(d?.intValue, d?.strValue);
    ctx.send(1544, { it: body.intValue }, 0, uuid);
    ctx.log("HJY GIFT BUY " + (ctx.player?.name ?? "-") + " type=" + Number(d?.intValue ?? 0) + " id=" + body.strValue + " num=" + body.intValue);
  },
  1545: (_d, ctx, uuid) => ctx.send(1545, hjyShopPayload(), 0, uuid),
  1546: (d, ctx, uuid) => {
    const body = hjyShopBuyPayload(d?.strValue, d?.intValue);
    ctx.send(1546, body, 0, uuid);
    ctx.log("HJY SHOP BUY " + (ctx.player?.name ?? "-") + " shop=" + body.strValue + " n=" + body.intValue);
  },
  // 1547 奖池/任务面板：同时补推 1554（活动/兑换页签开关），客户端 dealMsg_1554 才把兑换页放开。
  1547: (_d, ctx, uuid) => {
    ctx.send(1547, hjyGoldPayload(), 0, uuid);
    ctx.push(1554, hjyActStatePayload(), 0, 0);
  },
  1548: (_d, ctx, uuid) => ctx.send(1548, hjyRankPayload(ctx.player), 0, uuid),
  // 1549 IntMsg{it:抽几次(1/5/10)} -> IdsMsg{strs:抽到的 HeroEggData id，长度恒等于 it}
  // 客户端拿 strs.length 去 aniList[] 取动画名，长度不对会把 undefined 传给 spine.play。
  1549: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyEggDraw(p, d?.it);
    if (!p || !r.ok) {
      ctx.send(1549, null, -1, uuid);
      const [costId] = hjyDrawCost();
      ctx.log('HJY EGG DRAW ' + (p?.name ?? '-') + ' it=' + Number(d?.it ?? 0) + ' REJECT' +
        (p ? ' need=' + (r.cost[0]?.count ?? 0) + ' have=' + countItem(p, costId) : ' no-player'));
      return;
    }
    let paid = false;
    if (!r.cost.length) paid = true;
    else {
      paid = consumeItems(p, r.cost);
      if (paid) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    if (!paid) { ctx.send(1549, null, -1, uuid); ctx.log('HJY EGG DRAW ' + p.name + ' REJECT pay-fail'); return; }
    if (r.grants.length) springGrantAwards(ctx, r.grants.map(([tempId, count]) => ({ tempId, count })));
    hjyEggAdd(p, r.eggIds);
    world.save();
    ctx.send(1549, { strs: r.strs }, 0, uuid);
    ctx.log('HJY EGG DRAW ' + p.name + ' it=' + r.n + ' eggs=' + (r.eggIds.join(',') || '-') +
      ' pay=' + (r.cost[0] ? r.cost[0].tempId + 'x' + r.cost[0].count : '-') +
      ' bonus=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  // 1550 IntMsg{it:1/2 箱子} -> HeroJiYuanCollectInfo；status 1 = 红点源（客户端 onSetGoldEgg1Red）。
  1550: (d, ctx, uuid) => ctx.send(1550, hjyEggCollectPayload(ctx.player, d?.it), 0, uuid),
  // 1551 IdMsg{str:组 id}：msgmap 只有 req 类型 → 用帧头 code 表示结果（0 成功 / -1 拒绝），正文恒空。
  // 客户端 sendMsgCallBack(C2S_1551, …, (t, e) => { 0 == e && this.getNewData(this.selectIndex) })。
  1551: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyEggClaim(p, d?.str);
    if (!p || !r.ok) {
      ackCode(ctx, 1551, -1, uuid);
      ctx.log('HJY EGG CLAIM ' + (p?.name ?? '-') + ' group=' + r.id + ' REJECT ' + r.reason);
      return;
    }
    const grants = r.grants.map(([tempId, count]) => ({ tempId, count }));
    if (grants.length) springGrantAwards(ctx, grants);
    const times = hjyEggClaimCommit(p, r.id);
    world.save();
    ackCode(ctx, 1551, 0, uuid);
    ctx.log('HJY EGG CLAIM ' + p.name + ' group=' + r.id + ' times=' + times +
      ' rewards=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-'));
  },
  // 1552 NewYearInfo：huodongdata[].intValue = 已购数、ydAllcount = 手上英魂、ydcount = 累计兑换数。
  1552: (_d, ctx, uuid) => ctx.send(1552, hjyExchangePayload(ctx.player), 0, uuid),
  // 1553 IntStrMsg{intValue:数量, strValue:兑换 id}：只有 req 类型 → code 0 成功 / -1 拒绝。
  // 客户端成功后只 emit(HERO_EXCHANGE_REFRESH) + 关界面，不弹奖励面板 ⇒ 服务端必须真扣真发。
  1553: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = hjyExchangeBuy(p, d?.strValue, d?.intValue);
    if (!p || !r.ok) {
      ackCode(ctx, 1553, -1, uuid);
      ctx.log('HJY EXCH BUY ' + (p?.name ?? '-') + ' id=' + r.id + ' n=' + r.n + ' REJECT ' + r.reason +
        (p ? ' have=' + countItem(p, hjyTokenItem()) : ''));
      return;
    }
    let paid = false;
    if (!r.cost.length) paid = true;
    else {
      paid = consumeItems(p, r.cost);
      if (paid) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    }
    if (!paid) { ackCode(ctx, 1553, -1, uuid); ctx.log('HJY EXCH BUY ' + p.name + ' REJECT pay-fail id=' + r.id); return; }
    if (r.grants.length) springGrantAwards(ctx, r.grants.map(([tempId, count]) => ({ tempId, count })));
    const total = hjyExchangeCommit(p, r.id, r.n);
    world.save();
    ackCode(ctx, 1553, 0, uuid);
    ctx.log('HJY EXCH BUY ' + p.name + ' id=' + r.id + ' n=' + r.n +
      ' pay=' + (r.cost[0] ? r.cost[0].tempId + 'x' + r.cost[0].count : '-') +
      ' got=' + (r.grants.map((g) => g[0] + 'x' + g[1]).join(',') || '-') +
      ' total=' + total + ' left=' + countItem(p, hjyTokenItem()));
  },
  // 1556 IdMsg{str:任务 id} -> 空 ack；顺手推 1555（status 3 = 已领取，客户端只在 2 时亮红点）。
  1556: (d, ctx, uuid) => {
    ctx.ack(1556, uuid);
    const body = hjyTaskClaimPayload(d?.str);
    ctx.push(1555, body, 0, 0);
    ctx.log("HJY TASK CLAIM " + (ctx.player?.name ?? "-") + " task=" + body.id);
  },
  // ==== 第 14 轮：命运序章 Fate（16 号 C2S + 1531 / 1532 两条只推号）====
  // 语义、七条载荷不变量与诚实边界见 server/src/fate.ts 顶部。本家族**写存档**：
  // 签到 / 棋盘落点 / 兑换 / 礼包 / 任务 / 秘宝都落 p.fate，奖励真发货（grantSignItems → S2C_10 帧）。
  1521: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1521, fateSigninPayload(p), 0, uuid);
    // 1531 是「活动页 / 兑换页开关」，客户端只在推送里收（FateActManager 监听 S2C_1531）
    ctx.push(1531, fateActStatePayload(p), 0, 0);
  },
  // 1522 IntStrMsg{strValue:签到表 id, intValue:0 = 看广告补签} -> IntStrs{id, strs}
  // 客户端 getPanelReward 先判 0==code，再用 strs 里每个 id 查 FateSingInData.item 拼奖励面板，
  // 所以 strs 必须是**签到表 id**；失败回 code=-1（不会弹空奖励面板）。
  1522: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateSigninClaim(p, d?.strValue, Number(d?.intValue ?? -1) === 0);
    if (!p || !r.ok) {
      ctx.send(1522, { id: r.id, strs: [] }, -1, uuid);
      return;
    }
    grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1522, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("FATE SIGNIN " + p.name + " id=" + r.id + " nextDay=" + (p.fate?.signinDay ?? 0));
  },
  1523: (_d, ctx, uuid) => ctx.send(1523, fateQipanPayload(ctx.player), 0, uuid),
  // 1524 IntMsg{it:1 普通骰 / 2 定制骰} -> IntMsg{it}
  // 客户端 onDiceBackBtn 只在 0==code 时把 it 存成 diceType 并播动画，落点由客户端算完走 1525 上报，
  // 所以这里**永远回 code 0**：材料够就扣（扣完推 S2C_10），不够也放行，不卡单机进度。
  1524: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanDice(p, d?.it);
    if (p && r.ok && r.cost.length && consumeItems(p, r.cost)) {
      for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
      world.save();
    }
    ctx.send(1524, { it: r.it }, 0, uuid);
  },
  // 1525 Int3Msg{it1:diceType, it2:落点(1 基), it3:是否绕圈}：只有 req 类型，落点记账后推 1525。
  // （FateActManager 的 dealMsg_1523 不带参数，只重算棋盘红点，所以推什么载荷都安全。）
  1525: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanMove(p, d?.it1, d?.it2, d?.it3);
    if (p) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
    }
    ctx.push(1525, { it1: r.dice, it2: r.pos + 1, it3: r.loops > 0 ? 1 : 0 }, 0, 0);
    ctx.log("FATE QIPAN MOVE " + (p?.name ?? "-") + " -> " + (r.pos + 1) + " loops=" + r.loops
      + " got=" + r.grants.map((g) => g[0] + "x" + g[1]).join(","));
  },
  // 1526 Int2Msg{it1:惊喜格(1 基), it2:额外步数}：同样只有 req 类型，只回空 ack。
  1526: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateQipanSurprise(p, d?.it1, d?.it2);
    if (p) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
    }
    ctx.ack(1526, uuid);
    ctx.log("FATE QIPAN SURPRISE " + (p?.name ?? "-") + " -> " + (r.pos + 1) + " +" + r.steps);
  },
  1527: (_d, ctx, uuid) => ctx.send(1527, fateShopPayload(ctx.player), 0, uuid),
  // 1528 IntStrMsg{intValue:数量, strValue:兑换 id}：只有 req 类型 → 空 ack 当成功、带 code=-1 当失败。
  1528: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateShopBuy(p, d?.strValue, d?.intValue);
    if (!p || !r.ok) {
      ackCode(ctx, 1528, -1, uuid);
      return;
    }
    if (r.cost.length && consumeItems(p, r.cost)) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ackCode(ctx, 1528, 0, uuid);
    ctx.log("FATE SHOP BUY " + p.name + " id=" + String(d?.strValue ?? "") + " n=" + r.grants.length);
  },
  1529: (d, ctx, uuid) => ctx.send(1529, fateGiftPayload(ctx.player, d?.it), 0, uuid),
  // 1530 IntStrMsg{intValue:type, strValue:礼包 id} -> IntMsg{it:1 买到}：只结算 currPrice == 0 的免费档。
  1530: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateGiftBuy(p, d?.intValue, d?.strValue);
    if (p && r.ok) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
      ctx.log("FATE GIFT BUY " + p.name + " type=" + Number(d?.intValue ?? 0) + " id=" + String(d?.strValue ?? ""));
    }
    ctx.send(1530, { it: r.it }, r.ok ? 0 : -1, uuid);
  },
  1533: (_d, ctx, uuid) => ctx.send(1533, fateTaskPayload(ctx.player), 0, uuid),
  // 1534 IntStrMsg{strValue:任务 id} -> IntStrMsg{strValue, intValue:status}；成功推 1532（3 = 已领取）。
  1534: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateTaskClaim(p, d?.strValue);
    if (p && r.ok) {
      if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
      world.save();
      ctx.push(1532, fateTaskPush(r.id, r.status), 0, 0);
      ctx.log("FATE TASK CLAIM " + p.name + " task=" + r.id);
    }
    ctx.send(1534, { strValue: r.id, intValue: r.status }, r.ok ? 0 : -1, uuid);
  },
  1535: (_d, ctx, uuid) => ctx.send(1535, fateMibaoPayload(ctx.player), 0, uuid),
  // 1536 IntsStrsMsg{strValue1..4, intValue1:轮次}：只有 req 类型。**成功必须推 1536**
  // （客户端监听 S2C_1536：0==code 时清空 selectIdArr 并重发 1535 切到开箱界面）。
  1536: (d, ctx, uuid) => {
    const ids = [d?.strValue1, d?.strValue2, d?.strValue3, d?.strValue4].map((x) => String(x ?? ''));
    const lunci = Number(d?.intValue1 ?? 1);
    const r = fateMibaoPick(ctx.player, ids, lunci);
    if (!r.ok) {
      ackCode(ctx, 1536, -1, uuid);
      ctx.log("FATE MIBAO PICK REJECT " + (ctx.player?.name ?? "-") + " code=" + r.code + " ids=" + ids.join(","));
      return;
    }
    world.save();
    ctx.push(1536, { strValue1: '', strValue2: '', strValue3: '', strValue4: '', intValue1: lunci }, 0, 0);
    ctx.log("FATE MIBAO PICK " + (ctx.player?.name ?? "-") + " sel=" + r.sel.join(","));
  },
  1537: (d, ctx, uuid) => {
    const r = fateMibaoReset(ctx.player, d?.it);
    if (r.ok) world.save();
    ackCode(ctx, 1537, r.ok ? 0 : -1, uuid);
  },
  // 1538 Int2Msg{it1:轮次, it2:箱号} -> IdMsg{str:奖励道具 id}
  // 客户端回调签名是 (t, e)：t = 正文（读 t.str）、e = code，所以正文必须带 str。
  1538: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = fateMibaoOpen(p, d?.it1, d?.it2);
    if (!p || !r.ok) {
      ctx.send(1538, { str: '' }, -1, uuid);
      ctx.log("FATE MIBAO OPEN REJECT " + (p?.name ?? "-") + " code=" + r.code);
      return;
    }
    if (r.cost.length && consumeItems(p, r.cost)) for (const c of r.cost) pushItemStock(ctx, p, c.tempId);
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1538, { str: r.itemId }, 0, uuid);
    ctx.log("FATE MIBAO OPEN " + p.name + " box=" + Number(d?.it2 ?? 0) + " item=" + r.itemId);
  },
  // ---- 团本活动 TuanBen（第 88 轮：TBActivity 家族 1201–1216，服务端语义见 server/src/tuanben.ts）----
  // 1201 签到面板 QDInfo：awards[].qdIndex 是 TbSignData.day，leiJiAwards[].id 是 TbSignRewardData.id。
  1201: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1201, tbSignPayload(p), 0, uuid);
    ctx.log("TB SIGN PANEL " + (p?.name ?? "-"));
  },
  // 1202 领每日签到：{strValue:TbSignData.id, intValue:1 普通 / 2 补签} -> IdsMsg{strs}
  // 客户端拿 strs 的每个 id 回查 TbSignData.item 拼奖励面板，回包后自己重发 1201。
  1202: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbSignClaim(p, String(d?.strValue ?? ''));
    if (!p || !r.ok) {
      ctx.send(1202, null, -1, uuid);
      ctx.log("TB SIGN CLAIM REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1202, { strs: r.strs }, 0, uuid);
    ctx.log("TB SIGN CLAIM " + p.name + " id=" + r.id);
  },
  // 1203 领累计签到：{str:TbSignRewardData.id} -> IdsMsg{strs}（同样回 id，客户端查 TbSignRewardData.item）
  1203: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbSignAwardClaim(p, String(d?.str ?? ''));
    if (!p || !r.ok) {
      ctx.send(1203, null, -1, uuid);
      ctx.log("TB SIGN AWARD REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1203, { strs: r.strs }, 0, uuid);
    ctx.log("TB SIGN AWARD " + p.name + " id=" + r.id);
  },
  // 1205 捐献：{strValue:道具 id, intValue:客户端持有的总数} -> Int2Msg{it1:新等级, it2:捐献值}
  // 客户端只读 it1 播升级动画，进度条用本地值，所以必须同时推 1206 刷新 juanxianMap。
  1205: (d, ctx, uuid) => {
    const p = ctx.player;
    const itemId = String(d?.strValue ?? '');
    if (!p) { ctx.send(1205, { it1: 1, it2: 0 }, -1, uuid); return; }
    const want = Math.max(0, Math.floor(Number(d?.intValue ?? 0) || 0));
    const have = countItem(p, itemId);
    const n = Math.min(want || have, have);
    const r = tbDonate(p, itemId, n);
    if (!r.ok) {
      ctx.send(1205, { it1: tbPanelPayload(p, 1).level, it2: tbPanelPayload(p, 1).jinduValue }, -1, uuid);
      ctx.log("TB DONATE REJECT " + p.name + " item=" + itemId + " want=" + want + " have=" + have);
      return;
    }
    if (n > 0 && consumeItems(p, [{ tempId: itemId, count: n }])) pushItemStock(ctx, p, itemId);
    world.save();
    ctx.send(1205, { it1: r.it1, it2: r.it2 }, 0, uuid);
    ctx.push(1206, tbPanelPayload(p, 1), 0, 0);
    ctx.log("TB DONATE " + p.name + " item=" + itemId + " n=" + n + " jindu=" + r.it2 + " lv=" + r.it1);
  },
  // 1206 嘉奖 / 劫境面板：{it:1 嘉奖(Jiake) / 2 劫境(JieJing)} -> JuanXianPanel
  // infos[].status 用 RewardState（0 未完成 / 1 可领 / 2 已领），不是 TBSignState。
  1206: (d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1206, tbPanelPayload(p, d?.it), 0, uuid);
  },
  // 1207 领任务奖励：{it1:面板 type, it2:TbTaskData.ID} -> JuanXianPanel（同 1206 载荷）
  1207: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbTaskClaim(p, d?.it1, d?.it2);
    if (!p || !r.ok) {
      ctx.send(1207, tbPanelPayload(p, d?.it1), -1, uuid);
      ctx.log("TB TASK CLAIM REJECT " + (p?.name ?? "-") + " type=" + Number(d?.it1 ?? 0) + " id=" + Number(d?.it2 ?? 0));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1207, tbPanelPayload(p, d?.it1), 0, uuid);
    ctx.log("TB TASK CLAIM " + p.name + " id=" + r.id);
  },
  // 1208 领战令等级奖励：{it:面板 type}，没有响应类型 -> 空 ack + 推 1206 刷新
  1208: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.it ?? 1) === 2 ? 2 : 1;
    const r = tbZhanlingClaim(p, type);
    if (!p || !r.ok) {
      ackCode(ctx, 1208, -1, uuid);
      ctx.log("TB ZHANLING REJECT " + (p?.name ?? "-") + " type=" + type);
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ackCode(ctx, 1208, 0, uuid);
    ctx.push(1206, tbPanelPayload(p, type), 0, 0);
    ctx.log("TB ZHANLING CLAIM " + p.name + " type=" + type + " lv=" + r.level);
  },
  // 1209 / 1215 排行榜 TuanBenRankResp（同参）。count 是百分比，endTime 是绝对秒。
  1209: (_d, ctx, uuid) => {
    ctx.send(1209, tbRankPayload(ctx.player), 0, uuid);
  },
  // 1210 领排行奖励（无载荷）-> IntMsg{it:领取后的状态，3 = 已领}，客户端随后自己发 1215。
  1210: (_d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbRankClaim(p);
    if (!p || !r.ok) {
      // 第243轮：失败帧必须 0 字节。客户端 onDealMessage 在 code<0 时
      // 无条件按 S2C_20=ErrorMsg 解码 body，若这里发 IntMsg{it:1}=0801，
      // protobufjs 用 repeated string param(=1,wire2) 读 varint tag 0x08
      // 会把 0x01 当长度读越界，抛 RangeError: index out of range 2+1>2。
      // 空 body 触发 a.length>0 守卫跳过解码（与 F81 code=0 空帧 TypeError 不同分支）。
      ctx.send(1210, null, -1, uuid);
      ctx.log("TB RANK CLAIM REJECT " + (p?.name ?? "-") + " it=" + r.it);
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1210, { it: r.it }, 0, uuid);
    ctx.log("TB RANK CLAIM " + p.name);
  },
  // 1211 礼包列表：{it:1 充值档 / 2 货币档} -> TuanBenGiftResp{type, gift[{it1:id,it2:状态,it3:已购}], endTime}
  1211: (d, ctx, uuid) => {
    ctx.send(1211, tbGiftPayload(ctx.player, d?.it), 0, uuid);
  },
  // 1212 领货币免费礼包 {str:id} -> TuanBenGiftResp（回刷新后的列表）
  1212: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbGiftClaim(p, 2, d?.str);
    if (!p || !r.ok) {
      ctx.send(1212, tbGiftPayload(p, 2), -1, uuid);
      ctx.log("TB GIFT MONEY REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1212, tbGiftPayload(p, 2), 0, uuid);
    ctx.log("TB GIFT MONEY " + p.name + " id=" + String(d?.str ?? ''));
  },
  // 1213 领充值免费礼包 {str:id} -> TuanBenGiftResp（付费档客户端走 sendRechargeById，服务端不碰）
  1213: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbGiftClaim(p, 1, d?.str);
    if (!p || !r.ok) {
      ctx.send(1213, tbGiftPayload(p, 1), -1, uuid);
      ctx.log("TB GIFT RECHARGE REJECT " + (p?.name ?? "-") + " id=" + String(d?.str ?? ''));
      return;
    }
    if (r.grants.length) grantSignItems(ctx, p, { items: r.grants });
    world.save();
    ctx.send(1213, tbGiftPayload(p, 1), 0, uuid);
    ctx.log("TB GIFT RECHARGE " + p.name + " id=" + String(d?.str ?? ''));
  },
  // 1215 排行榜刷新（与 1209 完全同参，客户端从 TBMingLuoView 单独发）
  1215: (_d, ctx, uuid) => {
    ctx.send(1215, tbRankPayload(ctx.player), 0, uuid);
  },
  // 1216 团本开放状态 TbCopyMapStatus：status[].strValue 必须是 FubenConfig.mapId，
  // 且 huodongTime（字符串秒）必须晚于服务器当前时间 —— 客户端只有活动未结束才会自动 initActivityMsg。
  1216: (_d, ctx, uuid) => {
    ctx.send(1216, tbOpenPayload(), 0, uuid);
  },
  // ---- TBC 前夕活动（server/src/tbc.ts，第 89 轮）：签到 / 通行证 / 礼包 / 兑换 / 年兽 / 排行 ----
  // 1481 签到面板 QDInfo：awards[].qdIndex = TBCSignedData.day，state 用 TBSignState（1/2/3）。
  1481: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1481, -1, uuid);
    ctx.send(1481, tbcSignPayload(p), 0, uuid);
  },
  // 1482 领签到：{strValue:id, intValue:0 每日档 / 1 累计档} -> IdStrs{id, strs}（id '0' = 每日档）
  1482: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcSignClaim(p, String(d?.strValue ?? ''), Number(d?.intValue ?? 0));
    if (!p || !r.ok) {
      ctx.send(1482, { id: 0, strs: [] }, -1, uuid);
      ctx.log("TBC SIGN REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1482, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("TBC SIGN " + p.name + " id=" + r.id);
  },
  // 1483 通行证面板 FundInfo：list[].it1 = TBCPassData.id，it2 普通档 / it3 高级档（0 未达成 / 1 可领 / 2 已领）
  1483: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1483, -1, uuid);
    ctx.send(1483, tbcPassPayload(p), 0, uuid);
  },
  // 1484 领通行证奖励：{it1:-1, it2:0 普通 / 1 高级} -> IdStrs（一次领完该档所有可领档位）
  1484: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcPassClaim(p, Number(d?.it2 ?? 0));
    if (!p || !r.ok) {
      ctx.send(1484, { id: 0, strs: [] }, -1, uuid);
      ctx.log("TBC PASS CLAIM REJECT " + (p?.name ?? "-"));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1484, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.log("TBC PASS CLAIM " + p.name + " n=" + r.strs.length + " type=" + r.id);
  },
  // 1485 买活跃度：{it:要补的点数} -> FundInfo（客户端只判 code 后重发 1483）
  1485: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcPassBuy(p, Number(d?.it ?? 0));
    if (!p || !r.ok) return ackCode(ctx, 1485, -1, uuid);
    world.save();
    ctx.send(1485, tbcPassPayload(p), 0, uuid);
    ctx.log("TBC PASS BUY " + p.name + " cost=" + r.cost + " count=" + r.count);
  },
  // 1486 礼包列表：{it:0 TBCGift1Data / 1 TBCGift2Data} -> IntStrMsgList（strValue=礼包 id、intValue=已购次数）
  1486: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1486, -1, uuid);
    ctx.send(1486, tbcGiftPayload(p, Number(d?.it ?? 0)), 0, uuid);
  },
  // 1487 领免费礼包：{intValue:type, strValue:giftId} -> IntMsg{it:已购次数}
  1487: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcGiftBuy(p, Number(d?.intValue ?? 0), String(d?.strValue ?? ''));
    if (!p || !r.ok) {
      ctx.send(1487, { it: 0 }, -1, uuid);
      ctx.log("TBC GIFT REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1487, { it: r.count }, 0, uuid);
    ctx.log("TBC GIFT " + p.name + " id=" + String(d?.strValue ?? '') + " n=" + r.count);
  },
  // 1488 兑换面板 NewYearInfo：ydAllcount = 背包庆典币数量，ydcount = 今日已兑换次数
  1488: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1488, -1, uuid);
    ctx.send(1488, tbcExchangePayload(p), 0, uuid);
  },
  // 1489 兑换：{intValue:数量, strValue:TBCExchangeData.id} ->（无 resp 类型，只回 code）
  1489: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcExchangeBuy(p, String(d?.strValue ?? ''), Number(d?.intValue ?? 0));
    if (!p || !r.ok) {
      ackCode(ctx, 1489, -1, uuid);
      ctx.log("TBC EX REJECT " + (p?.name ?? "-") + " id=" + String(d?.strValue ?? '') + " why=" + (r.reason ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1489, 0, uuid);
    ctx.log("TBC EX " + p.name + " id=" + String(d?.strValue ?? '') + " cost=" + r.cost + " today=" + r.today);
  },
  // 1490 年兽结算（只推号，客户端申请时给一帧空壳避免 null）
  1490: (_d, ctx, uuid) => {
    ctx.send(1490, { it: 0 }, 0, uuid);
  },
  // 1491 年兽入侵面板 NianShouInfo：donate / nianshouHp 是百分比，remainingTime 是毫秒
  1491: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1491, -1, uuid);
    ctx.send(1491, tbcNianPayload(p), 0, uuid);
  },
  // 1492 进年兽副本：无 req / 无 resp，只回空 ack（客户端判 code 后关界面）
  1492: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (p) {
      tbcNianEnter(p);
      world.save();
    }
    ctx.ack(1492, uuid);
  },
  // 1493 捐献：{it:道具个数} -> IntMsg{it:新的捐献百分比}
  1493: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = tbcNianDonate(p, Number(d?.it ?? 0));
    if (!p || !r.ok) {
      ctx.send(1493, { it: Math.round(p ? (p.tbc?.donate ?? 0) : 0) }, -1, uuid);
      ctx.log("TBC DONATE REJECT " + (p?.name ?? "-") + " why=" + (r.reason ?? ''));
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1493, { it: r.donate }, 0, uuid);
    ctx.log("TBC DONATE " + p.name + " percent=" + r.donate + " gained=" + r.gained);
  },
  // 1494 年兽排行 ArenaRankInfo
  1494: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1494, -1, uuid);
    ctx.send(1494, tbcRankPayload(p), 0, uuid);
  },
  // 1497 打开年兽木桩房（MzTeam，复用 fubenroom 的木桩队伍）
  1497: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1497, -1, uuid);
    ctx.send(1497, mzTeamPayload(p), 0, uuid);
    ctx.log("TBC MZ OPEN " + p.name);
  },
  // 1498 木桩加伙伴：Int2StrMsg{strValue:伙伴 id, intValue:3, intValue2:技能序号} -> MzTeam
  1498: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1498, -1, uuid);
    const ok = mzAdd(p, String(d?.strValue ?? ''));
    ctx.send(1498, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("TBC MZ ADD " + p.name + " hb=" + String(d?.strValue ?? ''));
  },
  // 1499 木桩移除伙伴：IntStrMsg{intValue:3, strValue:伙伴 id} -> MzTeam
  1499: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1499, -1, uuid);
    const ok = mzRemove(p, String(d?.strValue ?? ''));
    ctx.send(1499, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("TBC MZ DEL " + p.name + " hb=" + String(d?.strValue ?? ''));
  },

  // ---- 神秘宝藏（shenmibaozang，server/src/smbz.ts）----
  // 1288 取活动内容版本号 IdMsg{str} -> IntMsg{it}（客户端 ShenMiBaoZangManager 首次进界面就发）
  1288: (d, ctx, uuid) => {
    ctx.send(1288, smbzVerPayload(), 0, uuid);
    ctx.log("SMBZ VER " + String(d?.str ?? ''));
  },
  // 1289 批量版本号 HuodongVerNumRes{verNums:[{strValue:key,intValue:verNum}]}（客户端无消费者，只保证非空）
  1289: (_d, ctx, uuid) => ctx.send(1289, smbzVerListPayload(), 0, uuid),
  // 1281 签到面板 QDInfo，同时补推 1285（活动/兑换开关，客户端只监听这个号）
  1281: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1281, -1, uuid);
    ctx.send(1281, smbzSignPayload(p), 0, uuid);
    ctx.push(1285, smbzOpenPayload());
  },
  // 1282 领签到 IntStrMsg{strValue:SMBZSignedData.id} -> IntStrs{strs:[id]}（客户端拿 strs 反查 item）
  1282: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1282, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = smbzSignClaim(p, id);
    if (!r.ok) {
      ctx.send(1282, { id: 0, strs: [] }, -1, uuid);
      ctx.log("SMBZ SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1282, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(1281, smbzSignPayload(p));
    ctx.log("SMBZ SIGN " + p.name + " id=" + id + " items=" + r.items.length);
  },
  // 1283 兑换面板 NewYearInfo（ydAllcount = 背包里兑换币的实时数量）
  1283: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1283, -1, uuid);
    ctx.send(1283, smbzExchangePayload(p, countItem(p, smbzCoinId())), 0, uuid);
  },
  // 1284 兑换 IntStrMsg{intValue:数量,strValue:SMBZExchangeData.id}；HOT 表没有 resp 类型 → 只回空 ack
  1284: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1284, -1, uuid);
    const coin = smbzCoinId();
    const has = countItem(p, coin);
    const id = String(d?.strValue ?? '');
    const r = smbzExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 1284, -1, uuid);
      ctx.log("SMBZ EX REJECT " + p.name + " id=" + id + " reason=" + String(r.reason ?? '') + " coin=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: coin, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1284, 0, uuid);
    ctx.push(1283, smbzExchangePayload(p, countItem(p, coin)));
    ctx.log("SMBZ EX " + p.name + " id=" + id + " cost=" + r.cost + " count=" + r.count);
  },
  // 1285 活动/兑换开关 Int2Msg{it1:活动, it2:兑换}
  1285: (_d, ctx, uuid) => ctx.send(1285, smbzOpenPayload(), 0, uuid),
  // 1286 礼包列表 Accepttask{list:[{it1:SMBZGiftData.id,it2:状态}]}
  1286: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1286, -1, uuid);
    ctx.send(1286, smbzGiftPayload(p), 0, uuid);
  },
  // 1287 领免费礼包 IntMsg{it:SMBZGiftData.id} -> IntMsg{it}（付费档客户端走充值，不发这个号）
  1287: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1287, -1, uuid);
    const id = Number(d?.it ?? 0);
    const r = smbzGiftClaim(p, id);
    if (!r.ok) {
      ctx.send(1287, { it: id }, -1, uuid);
      ctx.log("SMBZ GIFT REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1287, { it: r.it }, 0, uuid);
    ctx.push(1286, smbzGiftPayload(p));
    ctx.log("SMBZ GIFT " + p.name + " id=" + id + " items=" + r.items.length);
  },

  // ---- 魔塔联动（MT，server/src/mt.ts）第 92 轮：1681–1725 二十一号 ----
  // 1681 签到面板 QDInfo（无请求体，客户端 MTManager 进界面就发）
  1681: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1681, -1, uuid);
    ctx.send(1681, mtSignPayload(p), 0, uuid);
  },
  // 1682 领签到 IntStrMsg{intValue:0 每日/1 累计, strValue:表 id} -> IntStrs{id, strs}（客户端拿 strs 反查 item）
  1682: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1682, -1, uuid);
    const id = String(d?.strValue ?? '');
    const total = Number(d?.intValue ?? 0) === 1;
    const r = mtSignClaim(p, id, total);
    if (!r.ok) {
      ctx.send(1682, { id: total ? 1 : 0, strs: [] }, -1, uuid);
      ctx.log("MT SIGN REJECT " + p.name + " id=" + id + " total=" + (total ? 1 : 0));
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1682, { id: total ? 1 : 0, strs: r.strs }, 0, uuid);
    ctx.push(1681, mtSignPayload(p));
    ctx.log("MT SIGN " + p.name + " id=" + id + " total=" + (total ? 1 : 0) + " n=" + r.strs.length);
  },
  // 1683 战令面板 ZhanLingPanel（无请求体）
  1683: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1683, -1, uuid);
    ctx.send(1683, mtPassPayload(p), 0, uuid);
  },
  // 1684 领战令 Int2Msg{it1:-1, it2:0 免费档/1 超级档} -> IntStrs（客户端不传档位 id，服务端自选第一个可领档）
  1684: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1684, -1, uuid);
    const lane = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const r = mtPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(1684, null, -1, uuid);
      ctx.log("MT PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1684, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(1683, mtPassPayload(p));
    ctx.log("MT PASS " + p.name + " lane=" + lane + " id=" + r.id);
  },
  // 1685 礼包红点 IntMsg{it:0 礼包1/1 礼包2} -> IntStrMsgList{list:[{strValue:id,intValue:已购次数}]}
  1685: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1685, -1, uuid);
    ctx.send(1685, mtGiftPayload(p, Number(d?.it ?? 0) === 1 ? 1 : 0), 0, uuid);
  },
  // 1686 领免费礼包 IntStrMsg{intValue:组 0/1, strValue:礼包 id} -> IntMsg{it}
  1686: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1686, -1, uuid);
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = mtGiftBuy(p, type, id);
    if (!r.ok) {
      ctx.send(1686, { it: r.it }, -1, uuid);
      ctx.log("MT GIFT REJECT " + p.name + " type=" + type + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1686, { it: r.it }, 0, uuid);
    ctx.push(1685, mtGiftPayload(p, type));
    ctx.log("MT GIFT " + p.name + " type=" + type + " id=" + id);
  },
  // 1687 兑换面板 MtGayDuiHuanInfo（ydAllcount = 背包兑换币实时数量，客户端 MTBuyCountDlg 用它算上限）
  1687: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1687, -1, uuid);
    ctx.send(1687, mtExchangePayload(p, countItem(p, mtCoinId())), 0, uuid);
  },
  // 1688 兑换 IntStrMsg{intValue:数量, strValue:兑换 id}；HOT 表没有 resp 类型 → 只回空 ack
  1688: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1688, -1, uuid);
    const coin = mtCoinId();
    const has = countItem(p, coin);
    const id = String(d?.strValue ?? '');
    const r = mtExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 1688, -1, uuid);
      ctx.log("MT EX REJECT " + p.name + " id=" + id + " coin=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: coin, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1688, 0, uuid);
    ctx.push(1687, mtExchangePayload(p, countItem(p, coin)));
    ctx.log("MT EX " + p.name + " id=" + id + " cost=" + r.cost);
  },
  // 1689 客户端无消费者（空转刷新信号）
  1689: (_d, ctx, uuid) => ctx.send(1689, { it: 0 }, 0, uuid),
  // 1690 买活跃度 IntMsg{it:缺口} -> ZhanLingPanel（单价取 MTConstData.buyHuoYueDu 第一段）
  1690: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1690, -1, uuid);
    const gap = Number(d?.it ?? 0);
    const cost = mtVitalityCost(gap);
    // 10004 是绑钻（虚拟货币，存 p.gold），不是背包里的一格
    const virtual = cost.itemId === '10004';
    const has = virtual ? p.gold : countItem(p, cost.itemId);
    const r = mtVitalityBuy(p, gap, has);
    if (r.ok && r.cost > 0) {
      if (virtual) p.gold = Math.max(0, p.gold - r.cost);
      else consumeItems(p, [{ tempId: cost.itemId, count: r.cost }]);
    }
    if (r.ok) world.save();
    ctx.send(1690, mtPassPayload(p), r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(1683, mtPassPayload(p));
    ctx.log("MT VIT " + p.name + " gap=" + gap + " ok=" + (r.ok ? 1 : 0) + " cost=" + r.cost);
  },
  // 1692 任务列表 RobotAccepttask（无请求体）
  1692: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1692, -1, uuid);
    ctx.send(1692, mtTaskPayload(p), 0, uuid);
  },
  // 1694 领任务奖 IdMsg{str:任务 id}；HOT 表没有 resp 类型 → 只回空 ack
  1694: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1694, -1, uuid);
    const id = String(d?.str ?? '');
    const r = mtTaskClaim(p, id);
    if (!r.ok) {
      ackCode(ctx, 1694, -1, uuid);
      ctx.log("MT TASK REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1694, 0, uuid);
    ctx.push(1693, mtTaskOne(p, id));
    ctx.log("MT TASK " + p.name + " id=" + id);
  },
  // 1695 抽奖面板 IdMsg{str:池 id} -> MtDayChouJiangInfo
  1695: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1695, -1, uuid);
    const pool = String(d?.str ?? '') || "1";
    ctx.send(1695, mtDrawPayload(p, pool), 0, uuid);
  },
  // 1696 抽奖 Int2StrMsg{strValue:池, intValue:0 单抽/1 十连, intValue2:1} -> FuWenChouJiangRes
  1696: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1696, -1, uuid);
    const pool = String(d?.strValue ?? '') || "1";
    const ten = Number(d?.intValue ?? 0) === 1;
    const cost = mtDrawCost(ten);
    const need = cost.reduce((a, [, n]) => a + n, 0);
    const has = cost.length ? countItem(p, cost[0][0]) : 0;
    const r = mtDraw(p, pool, ten, has);
    if (!r.ok || has < need) {
      ctx.send(1696, null, -1, uuid);
      ctx.log("MT DRAW REJECT " + p.name + " pool=" + pool + " ten=" + (ten ? 1 : 0) + " has=" + has + " need=" + need);
      return;
    }
    for (const [tid, n] of r.need) consumeItems(p, [{ tempId: tid, count: n }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    const itemList = r.items.map(([tid, n]) => ({ fuwenId: tid, fuwenCount: n, spId: "", spCount: 0 }));
    const draws = mtDrawPayload(p, pool).drawNum;
    ctx.send(1696, { prizeId: r.prizeId, itemList, totalCount: draws, todayCount: r.prizes.length }, 0, uuid);
    ctx.push(1695, mtDrawPayload(p, pool));
    ctx.log("MT DRAW " + p.name + " pool=" + pool + " ten=" + (ten ? 1 : 0) + " prize=" + r.prizeId + " n=" + r.prizes.length);
  },
  // 1699 领累抽大奖（drawCount 门槛）；HOT 表没有 resp 类型 → 只回空 ack
  1699: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1699, -1, uuid);
    const pool = String(d?.str ?? '') || "1";
    const r = mtDrawAwardClaim(p, pool);
    if (!r.ok) {
      ackCode(ctx, 1699, -1, uuid);
      ctx.log("MT DRAW AWARD REJECT " + p.name + " pool=" + pool + " draws=" + r.draws + " need=" + r.drawCount);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1699, 0, uuid);
    ctx.push(1695, mtDrawPayload(p, pool));
    ctx.log("MT DRAW AWARD " + p.name + " pool=" + pool);
  },
  // 1700 活动版本号 IntMsg{it:openVerNum}（客户端从不请求，服务端主动推；这里同时留一个可直接取的入口）
  1700: (_d, ctx, uuid) => ctx.send(1700, mtVerPayload(), 0, uuid),
  // 1702 活动开启 IntMsg{it:1}（回 1 客户端才会批量拉 1681/1683/1687/1692/1721/1695/1685）
  1702: (_d, ctx, uuid) => {
    ctx.send(1702, mtOpenPayload(), 0, uuid);
    ctx.push(1700, mtVerPayload());
    ctx.log("MT OPEN -> " + (ctx.player ? ctx.player.name : "-"));
  },
  // 1704 累充礼包领取 IntStrMsg{intValue:whetherCirculate, strValue:MTLeiChongData.id} -> IntStrMsg
  // 第 265 轮：与 1447 同模板走 yuanjing 真台账（累计充值真源 = recharge 台账 RcState.total）
  1704: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1704, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1704, -1, uuid);
    const r = yjClaim('mt', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1704 reject ' + String(r.reason) + ' id=' + r.id + ' str=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 1704, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1704, r.payload, 0, uuid);
    const row = yjTaskRowOf('mt', p, r.id);
    if (row) ctx.push(1703, row, 0, 0);
    ctx.log('GIFT3 1704 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // 1705 累充礼包列表 RobotAccepttask（无请求体）
  1705: (_d, ctx, uuid) => ctx.send(1705, mtGift3Payload(ctx.player), 0, uuid),
  // 1711 进入小游戏 IdMsg{str:MTGameMainData.id} -> Str2Msg{strValue:主玩法 id, strValue2:当前该打的子关 id}
  1711: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1711, -1, uuid);
    const r = mtEnterGame(p, String(d?.str ?? ''));
    ctx.send(1711, { strValue: r.mainId, strValue2: r.subId }, r.ok ? 0 : -1, uuid);
    ctx.log("MT GAME ENTER " + p.name + " main=" + r.mainId + " sub=" + r.subId + " ok=" + (r.ok ? 1 : 0));
  },
  // 1712 小游戏通关 Str2Msg{strValue:主玩法 id, strValue2:子关 id}（无 resp 类型，只回空 ack；重复上报幂等）
  1712: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1712, -1, uuid);
    const mainId = String(d?.strValue ?? '');
    const subId = String(d?.strValue2 ?? '');
    const r = mtFinishGame(p, mainId, subId);
    if (!r.ok) return ackCode(ctx, 1712, -1, uuid);
    world.save();
    ackCode(ctx, 1712, 0, uuid);
    ctx.push(1713, mtSmallGamePayload(p));
    ctx.log("MT GAME CLEAR " + p.name + " main=" + mainId + " sub=" + subId + " cleared=" + String(r.cleared));
  },
  // 1713 小游戏列表（无请求体）-> MTSmallGameInfo{gameInfo:[3 条 Int3StrMsg]}
  1713: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1713, -1, uuid);
    ctx.send(1713, mtSmallGamePayload(p), 0, uuid);
  },
  // 1721 机缘角色列表 MTSearchForData{mTRoleData:[3 条]}（isSearchFor 直接来自存档，MTFubenView 会读 payload）
  1721: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(1721, mtSearchPayload(p), 0, uuid);
  },
  // 1722 解锁机缘角色 IdMsg{str:roleID}（无 resp 类型，code 0 客户端才弹机缘面板）
  1722: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1722, -1, uuid);
    const roleID = String(d?.str ?? '');
    const r = mtUnlockRole(p, roleID);
    if (!r.ok) return ackCode(ctx, 1722, -1, uuid);
    world.save();
    ackCode(ctx, 1722, 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR UNLOCK " + p.name + " role=" + roleID + " state=" + String(r.state));
  },
  // 1724 找线索 Id2Msg{str1:roleID, str2:sta}（无 resp 类型，code 0 客户端关窗；2 -> 3）
  1724: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1724, -1, uuid);
    const roleID = String(d?.str1 ?? '');
    const r = mtFindClue(p, roleID);
    if (!r.ok) return ackCode(ctx, 1724, -1, uuid);
    world.save();
    ackCode(ctx, 1724, 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR CLUE " + p.name + " role=" + roleID + " state=" + String(r.state));
  },
  // 1725 机缘面板 IdMsg{str:roleID} -> MTHgdInfo{haogandu, xiansuoId, awards[3 档 state]}
  1725: (d, ctx, uuid) => {
    const p = ctx.player;
    const roleID = String(d?.str ?? '');
    ctx.send(1725, mtHgdPayload(p, roleID), 0, uuid);
  },
  // 1726 赠送好感度道具 IntStr3Msg{strValue:roleID, strValue2:sta, strValue3:道具 id, intValue:数量} -> MTHgdInfo
  1726: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1726, -1, uuid);
    const roleID = String(d?.strValue ?? '');
    const itemId = String(d?.strValue3 ?? '');
    const qty = Math.max(1, Math.floor(Number(d?.intValue ?? 1) || 1));
    const r = mtGiveFavor(p, roleID, itemId, qty, countItem(p, itemId));
    if (!r.ok) {
      ctx.send(1726, mtHgdPayload(p, roleID), -1, uuid);
      ctx.log("MT FAVOR GIVE REJECT " + p.name + " role=" + roleID + " item=" + itemId + " qty=" + String(qty) + " need=" + String(r.need));
      return;
    }
    consumeItems(p, [{ tempId: itemId, count: r.need }]);
    pushItemStock(ctx, p, itemId);
    world.save();
    ctx.send(1726, mtHgdPayload(p, roleID), 0, uuid);
    ctx.log("MT FAVOR GIVE " + p.name + " role=" + roleID + " item=" + itemId + " qty=" + String(r.need) + " add=" + String(r.add));
  },
  // 1727 好感度排行 Id2Msg{str1:roleID, str2:sta} -> GuiNaRankInfo{rankplayer[], diaoyuRank, diaoyuSorce}
  1727: (d, ctx, uuid) => {
    const p = ctx.player;
    const roleID = String(d?.str1 ?? '');
    const sta = String(d?.str2 ?? '');
    if (!p) return ctx.send(1727, { rankplayer: [], diaoyuRank: 0, diaoyuSorce: 0 }, 0, uuid);
    ctx.send(1727, mtFavorRank(p, roleID, sta), 0, uuid);
  },
  // 1728 领取好感度档位 IntStr2Msg{strValue:roleID, strValue2:sta, intValue:档位 id} -> MTHgdInfo
  1728: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1728, -1, uuid);
    const roleID = String(d?.strValue ?? '');
    const sta = String(d?.strValue2 ?? '');
    const tier = Number(d?.intValue ?? 0) || 0;
    const r = mtClaimFavor(p, roleID, sta, tier);
    if (!r.ok) {
      ctx.send(1728, mtHgdPayload(p, roleID), -1, uuid);
      ctx.log("MT FAVOR CLAIM REJECT " + p.name + " role=" + roleID + " tier=" + String(tier));
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1728, mtHgdPayload(p, roleID), 0, uuid);
    ctx.push(1721, mtSearchPayload(p));
    ctx.log("MT FAVOR CLAIM " + p.name + " role=" + roleID + " tier=" + String(tier) + " items=" + String(r.items.length));
  },

  // ---- 五一活动（LabourDay，server/src/labourday.ts）第 94 轮：916–927 / 1762 / 1763 十三号 ----
  // 916 签到面板 QDInfo（LabourDaySignedData 14 天，无累计档 → leiJiAwards 恒空）
  916: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 916, -1, uuid);
    ctx.send(916, labourSignedPayload(p), 0, uuid);
  },
  // 917 领签到 IntStrMsg{strValue:id} -> IntStrs{id, strs}（客户端拿 strs 反查 LabourDaySignedData.item）
  917: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 917, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = labourSign(p, id);
    if (!r.ok) {
      ctx.send(917, null, -1, uuid);
      ctx.log("LABOUR SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(917, { id: 1, strs: r.strs }, 0, uuid);
    ctx.push(916, labourSignedPayload(p));
    ctx.log("LABOUR SIGN " + p.name + " id=" + id);
  },
  // 918 战令面板 FundInfo（status 0 未购 / 1 已购；count 是当前活跃度）
  918: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 918, -1, uuid);
    ctx.send(918, labourPassPayload(p), 0, uuid);
  },
  // 919 领战令 Int2Msg{it1:-1, it2:0 普通档 / 1 超级档} -> IntStrs（客户端不传档位 id，服务端自选第一个可领档）
  919: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 919, -1, uuid);
    const lane = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const r = labourPassClaim(p, lane);
    if (!r.ok) {
      ctx.send(919, null, -1, uuid);
      ctx.log("LABOUR PASS REJECT " + p.name + " lane=" + lane);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(919, { id: r.id, strs: r.strs }, 0, uuid);
    ctx.push(918, labourPassPayload(p));
    ctx.log("LABOUR PASS " + p.name + " lane=" + lane + " id=" + r.id);
  },
  // 920 买活跃度 IntMsg{it:缺口点数} -> FundInfo（客户端 1 点 = 1 绑钻，p.gold 就是 10004）
  920: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 920, -1, uuid);
    const gap = Number(d?.it ?? 0);
    const r = labourHydBuy(p, gap, p.gold ?? 0);
    if (r.ok && r.cost > 0) p.gold = Math.max(0, (p.gold ?? 0) - r.cost);
    if (r.ok) world.save();
    ctx.send(920, labourPassPayload(p), r.ok ? 0 : -1, uuid);
    if (r.ok) ctx.push(918, labourPassPayload(p));
    ctx.log("LABOUR VIT " + p.name + " gap=" + gap + " ok=" + (r.ok ? 1 : 0) + " cost=" + r.cost);
  },
  // 921 礼包已购次数 IntMsg{it:0 LabourDayGiftData / 1 LabourDayHonorGiftData} -> IntStrMsgList
  921: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 921, -1, uuid);
    ctx.send(921, labourGiftPayload(p, Number(d?.it ?? 0) === 1 ? 1 : 0), 0, uuid);
  },
  // 922 买礼包 IntStrMsg{intValue:组, strValue:礼包 id} -> IntMsg{it:已购次数}（免费档 / 10004 绑钻档）
  922: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 922, -1, uuid);
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = labourGiftBuy(p, type, id, p.gold ?? 0);
    if (!r.ok) {
      ctx.send(922, { it: r.it }, -1, uuid);
      ctx.log("LABOUR GIFT REJECT " + p.name + " type=" + type + " id=" + id);
      return;
    }
    if (r.price > 0) p.gold = Math.max(0, (p.gold ?? 0) - r.price);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(922, { it: r.it }, 0, uuid);
    ctx.push(921, labourGiftPayload(p, type));
    ctx.log("LABOUR GIFT " + p.name + " type=" + type + " id=" + id + " price=" + r.price);
  },
  // 923 兑换面板 NewYearInfo（ydAllcount = 背包福字实时数量，LabourDayBuyView 用它算最大可买数）
  923: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 923, -1, uuid);
    ctx.send(923, labourExchangePayload(p, countItem(p, labourFuId())), 0, uuid);
  },
  // 924 兑换 IntStrMsg{intValue:数量, strValue:兑换 id}；HOT 表没有 resp 类型 → 只回空 ack
  924: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 924, -1, uuid);
    const fu = labourFuId();
    const has = countItem(p, fu);
    const id = String(d?.strValue ?? '');
    const r = labourExchangeBuy(p, id, Number(d?.intValue ?? 0), has);
    if (!r.ok) {
      ackCode(ctx, 924, -1, uuid);
      ctx.log("LABOUR EX REJECT " + p.name + " id=" + id + " fu=" + has);
      return;
    }
    if (r.cost > 0) consumeItems(p, [{ tempId: fu, count: r.cost }]);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 924, 0, uuid);
    ctx.push(923, labourExchangePayload(p, countItem(p, fu)));
    ctx.log("LABOUR EX " + p.name + " id=" + id + " cost=" + r.cost);
  },
  // 926 寻宝面板 TanBaoInfo（tanBaoJiangChi 覆盖当前轮 treasureType 的每一行奖池）
  926: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 926, -1, uuid);
    ctx.send(926, labourXunBaoPayload(p), 0, uuid);
  },
  // 927 寻宝 IntMsg{it:1 单抽 / 10 十连} -> TanBaoInfo（items 回本次奖励，客户端 showRewadr 直接弹）
  927: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 927, -1, uuid);
    const times = Number(d?.it ?? 0) >= 10 ? 10 : 1;
    const cost = labourXunBaoCost(times >= 10);
    const need = cost.reduce((a, [, n]) => a + n, 0);
    const has = cost.length ? countItem(p, cost[0][0]) : 0;
    const r = labourXunBaoDraw(p, times, has);
    if (!r.ok || has < need) {
      ctx.send(927, labourXunBaoPayload(p), -1, uuid);
      ctx.log("LABOUR XB REJECT " + p.name + " times=" + times + " has=" + has + " need=" + need);
      return;
    }
    for (const [tid, n] of r.need) consumeItems(p, [{ tempId: tid, count: n }]);
    grantSignItems(ctx, p, { items: r.items.map((i) => [i.tempId, i.count] as [string, number]) });
    world.save();
    ctx.send(927, r.payload, 0, uuid);
    ctx.push(926, r.payload);
    // 第 189 轮 Batch-A7：928 十连结果（客户端 items[0] / 轮次 / 奖池 id 都是硬读，直接复用真实抽奖载荷）
    if (isHot() && times >= 10) ctx.push(928, r.payload, 0, 0);
    ctx.log("LABOUR XB " + p.name + " times=" + times + " items=" + r.items.length);
  },
  // 1762 循环礼包领取 IntStrMsg{intValue:0/1, strValue:LabourDayGift3Data.id} -> IntStrMsg
  // 第 265 轮：与 1447 同模板走 yuanjing 真台账（family 'ld'，循环档 pars 带 wuYi_huodong）
  1762: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1762, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1762, -1, uuid);
    const r = yjClaim('ld', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1762 reject ' + String(r.reason) + ' id=' + r.id + ' str=' + String(d?.strValue ?? ''));
      return ackCode(ctx, 1762, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1762, r.payload, 0, uuid);
    const row = yjTaskRowOf('ld', p, r.id);
    if (row) ctx.push(1761, row, 0, 0);
    ctx.log('GIFT3 1762 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // 1763 循环礼包列表 RobotAccepttask（LabourDayGift3Data）
  1763: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1763, -1, uuid);
    ctx.send(1763, labourGift3Payload(p), 0, uuid);
  },
  // ---- 新手活动（XinShou，server/src/xinshou.ts）第 100 轮：1171–1188 十八号 ----
  // 1171 签到面板 QDInfo（XinShouSignedData 5 天；客户端进界面就发，无请求体）
  1171: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1171, -1, uuid);
    ctx.send(1171, xsSignedPayload(p), 0, uuid);
  },
  // 1172 领签到 {strValue:XinShouSignedData.id, intValue:0 走广告档} -> IntStrs{id, strs:已领 id}
  1172: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1172, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsSign(p, id);
    if (!r.ok) {
      ctx.send(1172, { id: 0, strs: r.strs }, -1, uuid);
      ctx.log("XINSHOU SIGN REJECT " + p.name + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1172, { id: 1, strs: r.strs }, 0, uuid);
    ctx.log("XINSHOU SIGN " + p.name + " id=" + id);
  },
  // 1173 礼包已购次数 IntStrMsgList（it:0 XinShouGift1Data / 1 XinShouGift2Data）
  1173: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1173, -1, uuid);
    ctx.send(1173, xsGiftPayload(Number(d?.it) === 1 ? 1 : 0, p), 0, uuid);
  },
  // 1174 领免费礼包 {intValue:组, strValue:礼包 id} -> IntMsg{it:领取后已购次数}
  1174: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1174, -1, uuid);
    const lane = Number(d?.intValue) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const r = xsGiftClaim(lane, p, id);
    if (!r.ok) {
      ctx.send(1174, { it: r.bought }, -1, uuid);
      ctx.log("XINSHOU GIFT REJECT " + p.name + " lane=" + lane + " id=" + id);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ctx.send(1174, { it: r.bought }, 0, uuid);
    ctx.log("XINSHOU GIFT " + p.name + " lane=" + lane + " id=" + id);
  },
  // 1175 兑换面板 NewYearInfo（XinShouExchangeData + 兑换币 exChangeItemId）
  1175: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1175, -1, uuid);
    ctx.send(1175, xsExchangePayload(p), 0, uuid);
  },
  // 1176 兑换 {intValue:数量, strValue:兑换 id}（无 resp 类型，只回空 ack）
  1176: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1176, -1, uuid);
    const id = String(d?.strValue ?? '');
    const qty = Number(d?.intValue) || 1;
    const r = xsExchangeBuy(p, id, qty);
    if (!r.ok) {
      ackCode(ctx, 1176, -1, uuid);
      ctx.log("XINSHOU EXCHANGE REJECT " + p.name + " id=" + id + " qty=" + qty);
      return;
    }
    if (r.cost.length) consumeItems(p, r.cost);
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1176, 0, uuid);
    ctx.log("XINSHOU EXCHANGE " + p.name + " id=" + id + " qty=" + qty);
  },
  // 1177 活动开关 Int2Msg{it1:签到活动 1 开, it2:兑换 1 开}
  1177: (_d, ctx, uuid) => {
    if (!ctx.player) return ackCode(ctx, 1177, -1, uuid);
    ctx.send(1177, xsOpenPayload(), 0, uuid);
  },
  // 1178 翻牌面板 ZhuanPanInfo（35 位 + 大奖；本轮已翻的牌回 pos -> 奖励 id）
  1178: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1178, -1, uuid);
    ctx.send(1178, xsPrizePayload(p), 0, uuid);
  },
  // 1179 大奖列表 IntStrMsgList（XinShouBigPrizeData 10 档 + 累计翻牌进度）
  1179: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1179, -1, uuid);
    ctx.send(1179, xsBigPrizePayload(p), 0, uuid);
  },
  // 1180 选大奖 {str:大奖 id} -> IdMsg{str}（回选中的大奖 id）
  1180: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1180, -1, uuid);
    const id = String(d?.str ?? '');
    const r = xsChooseBigPrize(p, id);
    if (r.ok) world.save();
    ctx.send(1180, { str: r.ok ? id : '' }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU BIG PRIZE " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  // 1181 重置一轮（35 位翻完 / 换大奖后）-> IntMsg{it:新一轮轮次}
  1181: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1181, -1, uuid);
    const r = xsResetRound(p);
    world.save();
    ctx.send(1181, { it: r.lun }, 0, uuid);
    ctx.log("XINSHOU RESET ROUND " + p.name + " lun=" + r.lun);
  },
  // 1182 翻一张牌 {it:pos} -> IdMsg{str:XinShouPrizeData.id}（'18' = 大奖格）
  1182: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1182, -1, uuid);
    const pos = Number(d?.it) || 0;
    if (pos <= 0) return ctx.send(1182, null, -1, uuid);
    const r = xsFlip(p, pos);
    if (!r.ok) return ctx.send(1182, null, -1, uuid);
    if (!r.already) {
      const cost = xsFlipCost();
      if (!consumeItems(p, [cost])) {
        // 没有票就不该翻：把刚记下的牌面回滚
        const st = p.xinshou ?? {};
        if (st.flipped) delete st.flipped[String(pos)];
        world.save();
        ctx.send(1182, null, -1, uuid);
        ctx.log("XINSHOU FLIP REJECT " + p.name + " pos=" + pos + " cost=" + cost.tempId);
        return;
      }
      grantSignItems(ctx, p, { items: r.items });
      if (r.items.length) ctx.push(44, { weidu: 0, items: r.items.map(([tempId, count]) => ({ tempId, uuid: '', count })) });
      world.save();
    }
    ctx.send(1182, { str: r.awardId }, 0, uuid);
    ctx.log("XINSHOU FLIP " + p.name + " pos=" + pos + " award=" + r.awardId);
  },
  // 1183 / 1186 任务红点 Accepttask{status:2 有可领}
  1183: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1183, -1, uuid);
    ctx.send(1183, xsTaskRedPayload(1, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1184 任务 1 列表 RobotAccepttask（XinShouTask1Data）
  1184: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1184, -1, uuid);
    ctx.send(1184, xsTaskPayload(1, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1185 领任务 1 奖励 {strValue:任务 id} -> IntStrMsg{intValue:1 成功, strValue:id}
  1185: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1185, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsClaimTask(1, p, world.listByAccount(p.accountId), id);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.items });
      world.save();
    }
    ctx.send(1185, { intValue: r.ok ? 1 : 0, strValue: id }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU TASK1 CLAIM " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  1186: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1186, -1, uuid);
    ctx.send(1186, xsTaskRedPayload(2, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1187 任务 2 列表 RobotAccepttask（XinShouTask2Data）
  1187: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1187, -1, uuid);
    ctx.send(1187, xsTaskPayload(2, p, world.listByAccount(p.accountId)), 0, uuid);
  },
  // 1188 领任务 2 奖励
  1188: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1188, -1, uuid);
    const id = String(d?.strValue ?? '');
    const r = xsClaimTask(2, p, world.listByAccount(p.accountId), id);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.items });
      world.save();
    }
    ctx.send(1188, { intValue: r.ok ? 1 : 0, strValue: id }, r.ok ? 0 : -1, uuid);
    ctx.log("XINSHOU TASK2 CLAIM " + p.name + " id=" + id + " ok=" + (r.ok ? 1 : 0));
  },
  // ---- 魔盒（MagicBox，server/src/magicbox.ts）第 91 轮：1293–1302 九号 ----
  // 1293 淬升列表 -> MoHeCuiShengInfo{list:[CuiShengItemInfo]}（客户端进界面就发，无请求体）
  1293: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1293, -1, uuid);
    ctx.send(1293, mbCuiShengPayload(p), 0, uuid);
  },
  // 1294 升级 IntStrMsg{intValue:1 升一级 / 2 一键升满, strValue:monengId} -> CuiShengItemInfo
  1294: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1294, -1, uuid);
    const id = String(d?.strValue ?? '');
    const all = Number(d?.intValue ?? 1) === 2;
    const r = mbUpgrade(p, id, all);
    if (!r.ok || !r.item) {
      // 失败也回**真值**（客户端拿回包重绘详情，回 lv=1 会让界面把已升级的魔能显示成 1 级）
      ctx.send(1294, mbCuiShengItem(p, id) ?? { monengId: id, lv: 1, status: 1, enable: 0, list: [], suitlist: [] }, -1, uuid);
      ctx.log("MAGICBOX UP REJECT " + p.name + " id=" + id + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1294, r.item, 0, uuid);
    ctx.log("MAGICBOX UP " + p.name + " id=" + id + " lv=" + String(r.lv ?? 0) + " all=" + String(all));
  },
  // 1295 激活 Id2Msg{str1:monengId, str2:套装部件 id（仅 monengType 4）} -> CuiShengItemInfo
  1295: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1295, -1, uuid);
    const id = String(d?.str1 ?? '');
    const r = mbActivate(p, id, String(d?.str2 ?? ''));
    if (!r.ok || !r.item) {
      ctx.send(1295, mbCuiShengItem(p, id) ?? { monengId: id, lv: 1, status: 1, enable: 0, list: [], suitlist: [] }, -1, uuid);
      ctx.log("MAGICBOX ACT REJECT " + p.name + " id=" + id + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1295, r.item, 0, uuid);
    ctx.log("MAGICBOX ACT " + p.name + " id=" + id + " suit=" + String(d?.str2 ?? ''));
  },
  // 1296 取方案 IntMsg{it:方案序号} -> MoHeMoNengInfo{id:使用中序号, list:该方案 4 槽, name}
  1296: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1296, -1, uuid);
    ctx.send(1296, mbSchemePayload(p, Number(d?.it ?? 0)), 0, uuid);
  },
  // 1297 属性总览 -> AttrStatisticsResp{attrs:[{attrName,attrNum}], verNum}（使用中方案 4 槽累加）
  1297: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1297, -1, uuid);
    ctx.send(1297, mbAttrsPayload(p), 0, uuid);
  },
  // 1298 切换使用方案 IntMsg{it} -> IntMsg{it}（客户端 code==0 时用回包的 it 当 useIndex）
  1298: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1298, -1, uuid);
    const page = Number(d?.it ?? 0);
    if (!mbSetUse(p, page)) {
      ctx.send(1298, { it: Number(mbFangAnPayload(p).curFangAn ?? 0) }, -1, uuid);
      ctx.log("MAGICBOX USE REJECT " + p.name + " page=" + String(page));
      return;
    }
    world.save();
    ctx.send(1298, { it: page }, 0, uuid);
    ctx.log("MAGICBOX USE " + p.name + " page=" + String(page));
  },
  // 1299 设置方案槽位 Int2StrMsg{intValue:方案, intValue2:monengType, strValue:monengId|空串清空} -> IdMsg{str}
  // 回包必须回显该槽当前值（客户端直接 setId = e.str）；失败也回显，避免界面停在非法值
  1299: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1299, -1, uuid);
    const page = Number(d?.intValue ?? 0);
    const type = Number(d?.intValue2 ?? 0);
    const r = mbSetSlot(p, page, type, String(d?.strValue ?? ''));
    if (!r.ok) {
      ctx.send(1299, { str: mbSlotOf(p, page, type) }, -1, uuid);
      ctx.log("MAGICBOX SLOT REJECT " + p.name + " page=" + String(page) + " type=" + String(type) + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1299, { str: String(r.slot ?? '') }, 0, uuid);
    ctx.log("MAGICBOX SLOT " + p.name + " page=" + String(page) + " type=" + String(type) + " id=" + String(r.slot ?? ''));
  },
  // 1301 方案改名 IntStrMsg{intValue:方案, strValue:名字} -> IntStrMsg{intValue, strValue}
  1301: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1301, -1, uuid);
    const r = mbRename(p, Number(d?.intValue ?? 0), String(d?.strValue ?? ''));
    if (!r.ok) {
      ctx.send(1301, { intValue: Number(d?.intValue ?? 0), strValue: '' }, -1, uuid);
      ctx.log("MAGICBOX RENAME REJECT " + p.name + " reason=" + String(r.msg ?? ''));
      return;
    }
    world.save();
    ctx.send(1301, { intValue: Number(r.page ?? 0), strValue: String(r.name ?? '') }, 0, uuid);
    ctx.log("MAGICBOX RENAME " + p.name + " page=" + String(r.page ?? 0) + " name=" + String(r.name ?? ''));
  },
  // 1302 方案列表 -> MoHeFangAnInfo{curFangAn, fangAnList:[{intValue:序号, strValue:名字}]}
  // 客户端 dealMsg_1302 直接 e.fangAnList.forEach，必须回真载荷
  1302: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1302, -1, uuid);
    ctx.send(1302, mbFangAnPayload(p), 0, uuid);
  },

  // 1304 清腐化 IdMsg{str:装备 uuid} -> 两版 msgmap 都无 resp 类型，成功只能空 ack（客户端只读 code，不读 body）。
  // 消耗取自 EquipsStageData.jinghua 列（客户端 mohe_btn_03 确认弹窗显示的就是这笔）：先校验 → 再扣费 → 再删 fuhua → 落盘 → ack。
  1304: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1304, -1, uuid);
    const id = String(d?.str ?? '');
    const r = mbClear(p, id);
    if (!r.ok) {
      ackCode(ctx, 1304, -1, uuid);
      ctx.log('MAGICBOX CLEAR REJECT ' + p.name + ' uuid=' + id + ' reason=' + String(r.msg ?? ''));
      return;
    }
    world.save();
    ackCode(ctx, 1304, 0, uuid);
    ctx.log('MAGICBOX CLEAR ' + p.name + ' uuid=' + id + ' cost=' + String(r.cost?.tempId ?? 'none') + 'x' + String(r.cost?.count ?? 0));
  },
  // ---- 公会矿场（GuildMine，server/src/guildmine.ts）第 95 轮：1981–1987 / 2015–2018 十一号 ----
  // 契约见 docs/guildmine-hot.md。三条载荷不变量：
  //   ①timeList[].time 与 closeTime 都是「秒」（客户端 new Date(1e3*t) 与 startTimer(1e3*x)）；
  //   ②guildList[].serverId 必须 sN 形态（GuildMineContDlg 走 match(/s(\d+)/)[1] 不判空）；
  //   ③1985 的名次表必须包含自己（GuildMineRecordDlg 对 rankList.find(selfId) 不判空）。
  // 1981 GuildMineInfo：主面板，无请求体。phase 1 报名 / 2 待开战 / 3 战斗中 / 4 已结束。
  1981: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1981, gmInfoPayload(c), 0, uuid);
  },
  // 1982 IntMsg{it:0 报名 / it:1 取消报名} -> 无 resp 类型，只回 code；成功后扇出 1981。
  // 报名奖励（KuangChangConst.weekSignupReward）每周只发一次，用存档 awardWeek 去重。
  1982: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1982, -1, uuid);
    const it = Number(d?.it ?? 0);
    const r = it === 1 ? gmCancelSign(p) : gmSign(p);
    if (!r.ok) {
      ackCode(ctx, 1982, -1, uuid);
      ctx.log('GUILDMINE SIGN REJECT ' + p.name + ' it=' + String(it) + ' reason=' + r.reason);
      return;
    }
    if (r.items.length) grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 1982, 0, uuid);
    broadcastGuildMine(p.guild?.id ?? '', ctx);
    ctx.log('GUILDMINE SIGN ' + p.name + ' it=' + String(it) + ' items=' + String(r.items.length));
  },
  // 1983 GuildMineScheduleInfo{list:[{week, list:GuildMineRankInfo}]}：4 个周赛各一份公会榜
  1983: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1983, gmSchedulePayload(c), 0, uuid);
  },
  // 1984 GuildMineRankList：str 是日期槽毫秒串（客户端 time+'000'），只做回显，榜按当前周期算
  1984: (d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(1984, gmRankPayload(c), 0, uuid);
    ctx.log('GUILDMINE GUILD RANK slot=' + String(d?.str ?? ''));
  },
  // 1985 GuildMinePlayerRankList：带 myRank，且自己必在 rankList 内
  1985: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmPlayerRankPayload(c);
    ctx.send(1985, body, 0, uuid);
    ctx.log('GUILDMINE PLAYER RANK my=' + String(body.myRank) + ' n=' + String(body.rankList.length));
  },
  // 第 122 轮：Hex 战报/公会榜/个人榜/结算四个只读面板（2002/2012/2013/2014）。
  // 2002 GuildMineBattleList：战报按 battleTime 倒序，teamData 首行对齐当前角色。
  2002: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmBattleLogPayload(c);
    ctx.send(2002, body, 0, uuid);
    ctx.log('GUILDMINE HEX BATTLE LOG n=' + String(body.battleLogs.length));
  },
  // 2012 GuildMineRankList / 2013 GuildMinePlayerRankList 复用 1984/1985 的榜体，客户端面板单独订阅这两个号。
  2012: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    ctx.send(2012, gmRankPayload(c), 0, uuid);
  },
  2013: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmPlayerRankPayload(c);
    ctx.send(2013, body, 0, uuid);
    ctx.log('GUILDMINE HEX PLAYER RANK my=' + String(body.myRank));
  },
  // 2014 GuildMineEndInfo：结算 guildInfo.serverId 必须 sN（客户端 match(/s(\d+)/) 无判空）。
  2014: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmEndPayload(c);
    ctx.send(2014, body, 0, uuid);
    ctx.log('GUILDMINE HEX END guild=' + String(body.guildInfo.name));
  },
  // ---- 第 133 轮：Hex 战场核心族（1994 / 2000 / 2009 / 2010 / 2019 / 2020 / 2021 / 2025 / 2026）----
  // 1985–2030 整段只存在于热更表（旧表 proto/msgmap.json 完全没有这些号），所以每个 handler 先判 isHot()，
  // 旧表只回 code，不给旧客户端塞未知帧。九条载荷不变量（详见 server/src/hexfield.ts 顶部注释）：
  //   ①1994.reliveEndTime 与 2010.stageRemainTime 都是「毫秒时间戳」（客户端 SvrTimeUtils.svrCurTime 同单位）；
  //   ②2010.stage 取 1 Preview / 2 Safe / 3 Battle / 4 End，只有 End 客户端才弹结算（2014 已实现）；
  //   ③2019.mySkills.strs 与 2025.marks 都必须存在（客户端无条件取 .length）；
  //   ④2026/2021/2009 没有 resp 类型 → 只回 code，联动帧用 push。
  // 1994 GuildMinePlayerCommonInfo：order 非 0 时客户端弹淘汰台，reliveEndTime>0 时弹复活倒计时。
  1994: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1994, 0, uuid);
    const body = hexCommonInfoPayload(ctx.player ?? null);
    ctx.send(1994, body, 0, uuid);
    ctx.log('HEX 1994 tili=' + String(body.curTili) + ' order=' + String(body.order) + ' relive=' + String(body.reliveEndTime));
  },
  // 2000 IntStr2Msg 双向：intValue 0 攻城 / 1 打队伍，成功回 {intValue,strValue,strValue2=endTime 毫秒串}
  2000: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 2000, 0, uuid);
    if (!p) return ctx.send(2000, null, -1, uuid);
    const r = hexBattleStart(p, d?.intValue ?? 0, d?.strValue ?? '', d?.strValue2 ?? '');
    if (!r.ok || !r.payload) {
      ctx.send(2000, null, -1, uuid);
      ctx.log('HEX 2000 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(2000, r.payload, 0, uuid);
    if (r.payload.intValue === 0) {
      // 攻城：建筑掉血（2003，客户端按 belongTo 与 ownerId 比较后重刷边界）+ 炸弹特效（2023，HexMarquee.showHexBomb）
      ctx.push(2003, hexDamagedBuildingPayload(p, r.payload.strValue), 0, 0);
      ctx.push(2023, hexBombPayload(1), 0, 0);
    }
    ctx.log('HEX 2000 battle type=' + String(r.payload.intValue) + ' build=' + r.payload.strValue + ' end=' + r.payload.strValue2);
  },
  // 2009 IntMsg{it:0 撤退 / 1 复活}：无 resp 类型，只回 code；成功后推 1994 刷新个人通用信息。
  2009: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 2009, 0, uuid);
    if (!p) return ackCode(ctx, 2009, -1, uuid);
    const r = hexAction(p, d?.it ?? 0);
    if (!r.ok) {
      ackCode(ctx, 2009, -1, uuid);
      ctx.log('HEX 2009 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 2009, 0, uuid);
    ctx.push(1994, hexCommonInfoPayload(p), 0, 0);
    // 撤退 = 离开战场：2008 让客户端把本单位从行军表里摘掉（removeUnit 的键是玩家 id，不是队伍 id）
    if (r.reason === 'retreat') ctx.push(2008, hexLeavePayload(p.id), 0, 0);
    ctx.log('HEX 2009 ' + p.name + ' ' + r.reason + ' exit=' + String(p.hexfield?.exitCount ?? 0));
  },
  // 2010 GuildMineMapInfo：HexTopTxt 每 60 秒拉一次阶段与剩余时间。
  2010: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2010, 0, uuid);
    const body = hexMapInfoPayload(ctx.player ?? null);
    ctx.send(2010, body, 0, uuid);
    ctx.log('HEX 2010 stage=' + String(body.stage) + ' remainTo=' + body.stageRemainTime);
  },
  // 2019 IdMsg{str:specialSkillId} -> GuildMineSkill（客户端 refresh 读 mySkills.strs 不判空）
  2019: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2019, 0, uuid);
    const body = hexSkillPayload(ctx.player ?? null);
    ctx.send(2019, body, 0, uuid);
    ctx.log('HEX 2019 skill=' + String(d?.str ?? '') + ' mine=' + String(body.mySkills.strs.length));
  },
  // 2020 IntStr4Msg{intValue 槽位, strValue2..4 当前三个技能} 换（重掷）技能 -> 回同样的 GuildMineSkill
  2020: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 2020, 0, uuid);
    if (!p) return ctx.send(2020, null, -1, uuid);
    const r = hexChangeSkill(p, d?.intValue ?? -1, [d?.strValue2 ?? '', d?.strValue3 ?? '', d?.strValue4 ?? '']);
    if (!r.ok) {
      ctx.send(2020, null, -1, uuid);
      ctx.log('HEX 2020 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(2020, hexSkillPayload(p), 0, uuid);
    ctx.log('HEX 2020 change idx=' + String(d?.intValue ?? -1) + ' -> ' + String(r.skillId ?? '') + ' ' + r.reason);
  },
  // 2021 Id2Msg{str1 specialSkillId, str2 skillId}：无 resp 类型，只回 code + 空帧；客户端收到后自己重发 2019。
  2021: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 2021, 0, uuid);
    if (!p) return ackCode(ctx, 2021, -1, uuid);
    const r = hexSelectSkill(p, d?.str2 ?? d?.str1 ?? '');
    if (!r.ok) {
      ackCode(ctx, 2021, -1, uuid);
      ctx.log('HEX 2021 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.push(2021, null, 0, uuid);
    ctx.log('HEX 2021 select=' + String(d?.str2 ?? '') + ' mine=' + String(p.hexfield?.mySkills?.length ?? 0) + ' ' + r.reason);
  },
  // 2025 MineWarMarkList：marks 必须 >=1 行才下发。
  // 客户端 HexGameManager.onUpdateMarkInfo 在 code 0 分支里无条件 for 循环 i.marks.length
  // （markCount 那行虽有判空，循环没有），空 repeated 会被 protobuf 省略成 undefined 直接抛 TypeError，
  // 所以没有标记时不下发任何帧（HexMarkListDlg 收到的是空的既有列表，不崩）。
  2025: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2025, 0, uuid);
    const body = hexMarkListPayload(ctx.player ?? null);
    if (!body.marks.length) {
      ctx.log('HEX 2025 marks=0 (skip empty frame)');
      return;
    }
    ctx.send(2025, body, 0, uuid);
    ctx.log('HEX 2025 marks=' + String(body.marks.length));
  },
  // 2026 IntStr4Msg 标记操作：无 resp 类型 → 只回 code，随后推 2026（HexMarkDlg 收到即关窗）与 2025 刷新标记列表。
  2026: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 2026, 0, uuid);
    if (!p) return ackCode(ctx, 2026, -1, uuid);
    const r = hexMarkOp(p, d?.intValue ?? 0, d?.strValue ?? '', d?.strValue2 ?? '', d?.strValue3 ?? '', d?.strValue4 ?? '');
    if (!r.ok) {
      ackCode(ctx, 2026, -1, uuid);
      ctx.log('HEX 2026 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.push(2026, null, 0, uuid);
    const marks = hexMarkListPayload(p).marks;
    if (marks.length) ctx.push(2025, hexMarkListPayload(p), 0, 0);
    // 2022 调试日志通道：标记操作留痕（客户端 D.error 逐条打印，不影响 UI）
    ctx.push(2022, hexLogPayload(['hex mark ' + r.reason + ' by ' + p.name + ' marks=' + String(marks.length)]), 0, 0);
    ctx.log('HEX 2026 ' + p.name + ' ' + r.reason + ' marks=' + String(marks.length));
  },
  // ---- 第 134 轮：Hex 战场行军 / 布阵 / 战报族（1993 / 1995 / 1996 / 1997 / 2006）----
  // 1991 GuildMinePlayers（队伍同步）仍未实现（诚实边界见 server/src/hexmove.ts 文件头），所以 1993/1997
  // 的 teamId 允许是空串：客户端拿不到 team.id 时会原样发空，服务端按「自己的队伍」处理并把 id 回灌。
  // 1993 Int2StrMsg{strValue teamId, intValue2 r, intValue q} -> S2C_1993 MineTeamMoveReq{id,points,speed}
  1993: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1993, 0, uuid);
    if (!p) return ctx.send(1993, null, -1, uuid);
    const r = hexMoveStart(p, d?.strValue ?? '', d?.intValue ?? 0, d?.intValue2 ?? 0);
    if (!r.ok || !r.payload) {
      ctx.send(1993, null, -1, uuid);
      ctx.log('HEX 1993 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(1993, r.payload, 0, uuid);
    const pts = r.payload.points;
    const lastPt = pts[pts.length - 1];
    ctx.log('HEX 1993 move ' + p.name + ' team=' + r.payload.id + ' to=' + String(lastPt.x) + ',' + String(lastPt.y) + ' pts=' + String(pts.length));
    // 到达推送（1998 TeamMsg + 2011 单人刷新）：按「格子数 / 速度」估一个 600ms~8s 的本地延时，
    // 没有服务端时钟同步（诚实边界见 server/src/hexpush.ts）；连接已经关掉就跳过这次推送。
    const prev = pts[pts.length - 2] ?? lastPt;
    const dist = Math.max(1, Math.abs(lastPt.x - prev.x) + Math.abs(lastPt.y - prev.y));
    const delay = Math.min(8000, Math.max(600, Math.round((dist * 1000) / Math.max(1, r.payload.speed))));
    const ws = ctx.ws;
    setTimeout(() => {
      if (ws.readyState !== 1) return;
      try {
        const team = hexArrivalPayload(p);
        if (team) ctx.push(1998, team, 0, 0);
        const one = hexPlayerInfoPayload(p);
        if (one) ctx.push(2011, one, 0, 0);
        ctx.log('HEX 1998 arrived ' + p.name + ' delay=' + String(delay) + 'ms');
      } catch (e) {
        ctx.log('!! HEX 1998 push failed:', (e as Error).message);
      }
    }, delay);
  },
  // 1995 无 body -> Partners：HexBuzhenDlg 的 huobanView.refresh(players, skillPrograms) 直接吃这个包
  1995: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1995, 0, uuid);
    const body = hexPartnersPayload();
    ctx.send(1995, body, 0, uuid);
    ctx.log('HEX 1995 partners=' + String(body.players.length));
  },
  // 1996 Int2StrList{partnerIds:[{strValue 伙伴id, intValue 技能序号, intValue2 魔能序号}]}
  // 热更表 1996 没有 resp 类型 -> 只回 code，成功后推 1994 让客户端刷新布阵列表。
  1996: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1996, 0, uuid);
    if (!p) return ackCode(ctx, 1996, -1, uuid);
    const rows = ((d?.partnerIds ?? []) as { strValue?: unknown; intValue?: unknown; intValue2?: unknown }[]).map((x) => ({
      playerId: x?.strValue ?? '',
      skillIdx: x?.intValue ?? 0,
      nomengIdx: x?.intValue2 ?? 0,
    }));
    const r = hexBuzhenSave(p, rows);
    if (!r.ok) {
      ackCode(ctx, 1996, -1, uuid);
      ctx.log('HEX 1996 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 1996, 0, uuid);
    ctx.push(1994, hexCommonInfoPayload(p), 0, 0);
    ctx.log('HEX 1996 buzhen ' + p.name + ' n=' + String(r.count));
  },
  // 1997 IntStrMsg{strValue teamId} -> S2C_1997 TeamMsg：speedUpCD 是毫秒时间戳（HexSpeedView 减 svrCurTime）
  1997: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1997, 0, uuid);
    if (!p) return ctx.send(1997, null, -1, uuid);
    const r = hexSpeedUp(p, d?.strValue ?? '');
    if (!r.ok || !r.payload) {
      ctx.send(1997, null, -1, uuid);
      ctx.log('HEX 1997 REJECT ' + p.name + ' reason=' + r.reason);
      return;
    }
    world.save();
    ctx.send(1997, r.payload, 0, uuid);
    ctx.log('HEX 1997 speedup ' + p.name + ' cd=' + String(r.payload.speedUpCD) + ' speed=' + String(r.payload.moveSpeed));
  },
  // 2006 IdMsg{str logId} -> MineWarCombatLog：HexRiZhiXiangQingDlg 的 btn_hf（回放）
  2006: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2006, 0, uuid);
    const body = hexBattleLogPayload(ctx.player ?? null, d?.str ?? '');
    if (!body) return ctx.send(2006, null, -1, uuid);
    ctx.send(2006, body, 0, uuid);
    ctx.log('HEX 2006 log=' + body.battleLogs.id + ' teams=' + String(body.battleLogs.teamData.length));
  },
  // ---- 第 135 轮：Hex 进场与推送族（C2S_1992 → 1988/1991/1994/2010/2025/2024/1999/2004）----
  // 1992 在两张 msgmap 里都没有 req/resp 类型（客户端 HexGameManager.initMsg 发的三个空包里第一个），
  // 所以只能回一个 code=0 的空帧，再把整套战场状态推下去；帧顺序见 server/src/hexpush.ts:hexEnterFrames。
  1992: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!isHot()) return ackCode(ctx, 1992, 0, uuid);
    if (!p) return ackCode(ctx, 1992, -1, uuid);
    const frames = hexEnterFrames(p, world.allPlayers());
    ctx.push(1992, null, 0, uuid);
    // 第 184 轮：矿战进场帧按号字面量化（1994/2010/2025 已在别处计过，走 default）。
    for (const f of frames) {
      switch (f.id) {
        case 1988: ctx.push(1988, f.body, 0, 0); break;
        case 1991: ctx.push(1991, f.body, 0, 0); break;
        case 1999: ctx.push(1999, f.body, 0, 0); break;
        case 2004: ctx.push(2004, f.body, 0, 0); break;
        case 2024: ctx.push(2024, f.body, 0, 0); break;
        default: ctx.push(f.id, f.body, 0, 0); break;
      }
    }
    world.save();
    ctx.log('HEX 1992 enter ' + p.name + ' frames=' + frames.map((f) => String(f.id)).join(','));
  },
  // C2S_566 英雄圣痕列表（无 body）-> S2C_566 ShengHenList{list[ShengHenInfo]}。
  // typeLv 必须 >= ConstantData.heroShengHenOpen 的第二列（180），否则 ChenyiDlg 不显示圣痕页签。
  566: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(566, null, -1, uuid);
      return;
    }
    ctx.send(566, shengHenListPayload(p), 0, uuid);
    ctx.log('SHENGHEN 566 list lv=' + String(shengHenLevelOf(p)));
  },
  // C2S_567 IdMsg{str:playerId} -> S2C_567 ShengHenInfo：升 1 级，扣「当前等级那一行」的 costItem/costCurrency。
  567: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const id = String(d?.str ?? '');
    if (id && id !== p.id) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const cur = shengHenLevelOf(p);
    const cost = shengHenUpCost(p);
    if (!cost) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const lackItem = cost.costItems.find((c) => countItem(p, c.tempId) < c.count);
    const lackCur = cost.currencies.find((c) => (c.id === 10003 ? p.gold : p.money) < c.count);
    if (lackItem || lackCur) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (cost.costItems.length) consumeItems(p, cost.costItems);
    for (const c of cost.currencies) {
      if (c.id === 10003) p.gold -= c.count;
      else p.money -= c.count;
    }
    p.shenghen = { level: cur + 1 };
    world.save();
    const body = shengHenInfo(p);
    ctx.send(567, body, 0, uuid);
    ctx.log('SHENGHEN 567 uplv ' + p.name + ' ' + cur + '->' + String(body.level) + ' cost=' + JSON.stringify(cost.costItems) + JSON.stringify(cost.currencies));
  },
  // C2S_568 IdMsg{str:playerId} -> S2C_568 ChenyiResetItems：重置预览，退还 1..(level-1) 的升阶材料。
  // 客户端只有在 playerData.level > chenyi_chongzhi2(45) 时才显示重置按钮，服务端同口径校验。
  568: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(568, null, -1, uuid);
      return;
    }
    const id = String(d?.str ?? '');
    if ((id && id !== p.id) || p.lv <= shengHenResetUnlockLv()) {
      ctx.send(568, null, -1, uuid);
      return;
    }
    const items = shengHenResetRefund(p).map((it, i) => ({
      tempId: it.tempId,
      uuid: 'shenghen-reset-' + String(i + 1),
      count: it.count,
      createTime: String(Date.now()),
    }));
    ctx.send(568, { items }, 0, uuid);
    ctx.log('SHENGHEN 568 reset preview ' + p.name + ' items=' + String(items.length));
  },
  // C2S_569 IdMsg{str:playerId} -> S2C_569 ShengHenInfo：重置确认，扣 ConstantData.chenyi_chongzhi 后等级回 1 级并退材料。
  569: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const id = String(d?.str ?? '');
    if ((id && id !== p.id) || p.lv <= shengHenResetUnlockLv()) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const fee = shengHenResetCost();
    if (!fee.length || !consumeItems(p, fee)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const refund = shengHenResetRefund(p);
    for (const it of refund) addItemToBag(ctx, it.tempId, it.count);
    const before = shengHenLevelOf(p);
    p.shenghen = { level: 1 };
    world.save();
    const body = shengHenInfo(p);
    ctx.send(569, body, 0, uuid);
    ctx.log('SHENGHEN 569 reset ' + p.name + ' ' + before + '->1 refund=' + JSON.stringify(refund) + ' fee=' + JSON.stringify(fee));
  },
  // 第 146 轮：训练营（XunlianDlg / XunlianItem / XunlianUpDlg）两号族。
  // 客户端口径（client-hot/XunlianUpDlg.ts sendActive）：组 {it: verNum} 发 581（等级页）或 582（阶级页），
  // 回调里一律读响应的 it1 写回 xunliandata.it1 / .it2 —— 所以 582 也必须把「新阶级」放在 it1。
  // 旧表（proto/msgmap.json）581/582 的响应只有 IntMsg{it}，故按 isHot() 分支。
  // C2S_581 IntMsg{it:verNum} -> S2C_581 it1=新营地等级、it2=当前阶级（成本取 XunlianData1 下一等级行）
  581: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const ver = Number(d?.it ?? 0) || 0;
    const plan = xyLvPlan(p, ver);
    if (!plan.ok || !xyCanAfford(p, plan.items, countItem) || !consumeItems(p, plan.items)) {
      ctx.log('XUNLIAN 581 REJECT ' + p.name + ' ver=' + String(ver) + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items));
      return ackCode(ctx, 581, -1, uuid);
    }
    const st = xyState(p, ver);
    st.lv = plan.next;
    world.save();
    if (isHot()) ctx.send(581, xyInfo(p, ver), 0, uuid);
    else ctx.send(581, { it: st.lv }, 0, uuid);
    ctx.log('XUNLIAN 581 LV ' + p.name + ' ver=' + String(ver) + ' ->' + String(st.lv) + ' cost=' + JSON.stringify(plan.items));
  },
  // C2S_582 IntMsg{it:verNum} -> S2C_582 it1=新阶级、it2=当前营地等级（成本取 XunlianData2 下一阶级行）
  582: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const ver = Number(d?.it ?? 0) || 0;
    const plan = xyRankPlan(p, ver);
    if (!plan.ok || !xyCanAfford(p, plan.items, countItem) || !consumeItems(p, plan.items)) {
      ctx.log('XUNLIAN 582 REJECT ' + p.name + ' ver=' + String(ver) + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items));
      return ackCode(ctx, 582, -1, uuid);
    }
    const st = xyState(p, ver);
    st.rankLv = plan.next;
    world.save();
    if (isHot()) ctx.send(582, { it1: st.rankLv, it2: st.lv }, 0, uuid);
    else ctx.send(582, { it: st.rankLv }, 0, uuid);
    ctx.log('XUNLIAN 582 RANK ' + p.name + ' ver=' + String(ver) + ' ->' + String(st.rankLv) + ' lv=' + String(st.lv) + ' cost=' + JSON.stringify(plan.items));
  },
  // 第 126 轮：沉山·衬衣（ChenYiDlg「衬衣」页 / ChenYiUpDlg）四号族 561/562/565/564。
  // 客户端口径：升级与升星只发裸请求，数值全靠 S2C_561/562 的 IntMsg.it（NetClient 直接 emit CHENYI_LV_UP/STARLV_UP）；
  // 重置分两步——C2S_565 拿返还清单（ChenyiResetItems.items 里出现 count<=0 客户端会弹 chenyi_fanhuan_tip 并中断），
  // 确认弹窗后 C2S_564 扣 ConstantData.chenyi_chongzhi(I0020125,1)，回 Int2Msg{it1:新等级,it2:新星级}。
  // C2S_561（无包体）-> S2C_561 IntMsg{it:升级后的等级}
  561: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 561, -1, uuid);
    if (Number(p.lv ?? 0) < csOpenLv()) {
      ctx.log('CHENSHAN 561 REJECT ' + p.name + ' why=not-open lv=' + String(p.lv));
      return ackCode(ctx, 561, -1, uuid);
    }
    const plan = csLvUpPlan(p);
    if (!plan.ok || !csCanAfford(p, plan, countItem)) {
      ctx.log('CHENSHAN 561 REJECT ' + p.name + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
      return ackCode(ctx, 561, -1, uuid);
    }
    if (plan.items.length) consumeItems(p, plan.items);
    csPay(p, plan);
    const st = csState(p);
    st.lv = Number(plan.next ?? st.lv);
    world.save();
    ctx.send(561, { it: st.lv }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 561 LV ' + p.name + ' ->' + String(st.lv) + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
  },
  // C2S_562（无包体）-> S2C_562 IntMsg{it:升星后的星级}（ChenShanStarData：star 1..25，star25 的 cost 为空=满星）
  562: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 562, -1, uuid);
    if (Number(p.lv ?? 0) < csOpenLv()) {
      ctx.log('CHENSHAN 562 REJECT ' + p.name + ' why=not-open lv=' + String(p.lv));
      return ackCode(ctx, 562, -1, uuid);
    }
    const plan = csStarUpPlan(p);
    if (!plan.ok || !csCanAfford(p, plan, countItem)) {
      ctx.log('CHENSHAN 562 REJECT ' + p.name + ' why=' + String(plan.reason ?? 'poor') + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
      return ackCode(ctx, 562, -1, uuid);
    }
    if (plan.items.length) consumeItems(p, plan.items);
    csPay(p, plan);
    const st = csState(p);
    st.star = Number(plan.next ?? st.star);
    world.save();
    ctx.send(562, { it: st.star }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 562 STAR ' + p.name + ' ->' + String(st.star) + ' cost=' + JSON.stringify(plan.items) + JSON.stringify(plan.currencies));
  },
  // C2S_565（无包体）-> S2C_565 ChenyiResetItems{items}：重置预览（旧表没有该 resp 类型，只能 ack）
  565: (_d, ctx, uuid) => {
    const p = ctx.player;
    const hot = isHot();
    const fail = (why: string) => {
      ctx.log('CHENSHAN 565 REJECT ' + (p ? p.name : '?') + ' why=' + why);
      if (hot) ctx.send(565, null, -1, uuid);
      else ackCode(ctx, 565, -1, uuid);
    };
    if (!p) return fail('no-player');
    const pre = csResetPreview(p);
    if (!pre.ok) return fail(String(pre.reason ?? 'blocked'));
    const items = pre.items.map((it, i) => ({
      tempId: it.tempId,
      uuid: 'chenshan-reset-' + String(i + 1),
      count: it.count,
      createTime: String(Date.now()),
    }));
    if (hot) ctx.send(565, { items }, 0, uuid);
    else ackCode(ctx, 565, 0, uuid);
    ctx.log('CHENSHAN 565 PREVIEW ' + p.name + ' lv=' + String(csState(p).lv) + ' star=' + String(csState(p).star) + ' items=' + JSON.stringify(pre.items));
  },
  // C2S_564（无包体）-> S2C_564 Int2Msg{it1:1,it2:1}：重置确认（扣 chenyi_chongzhi，材料回包、货币返账）
  564: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 564, -1, uuid);
    if (Number(p.lv ?? 0) <= csResetUnlockLv()) {
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=level-gate lv=' + String(p.lv));
      return ackCode(ctx, 564, -1, uuid);
    }
    const fee = csResetCost();
    if (!fee.length || !consumeItems(p, fee)) {
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=no-fee need=' + JSON.stringify(fee));
      return ackCode(ctx, 564, -1, uuid);
    }
    const r = csApplyReset(p);
    if (!r.ok) {
      // 前置条件不满足：把刚扣的重置券退回，保持存档一致
      for (const it of fee) addItemToBag(ctx, it.tempId, it.count);
      ctx.log('CHENSHAN 564 REJECT ' + p.name + ' why=' + String(r.reason ?? 'blocked'));
      return ackCode(ctx, 564, -1, uuid);
    }
    for (const it of r.items) addItemToBag(ctx, it.tempId, it.count);
    csRefundMoney(p, r.money, r.gold);
    world.save();
    const st = csState(p);
    ctx.send(564, { it1: st.lv, it2: st.star }, 0, uuid);
    ctx.send(563, { it1: st.lv, it2: st.star });
    ctx.log('CHENSHAN 564 RESET ' + p.name + ' ->lv1/star1 refund=' + JSON.stringify(r.items) + ' money=' + String(r.money) + ' gold=' + String(r.gold) + ' fee=' + JSON.stringify(fee));
  },
  // C2S_504（无请求体）-> S2C_504 HuoZhanInfo：三页签 × 三格的货栈订单板快照。
  // HuozhanDlg.onShowHuoZhanInfo 与 HuoZhanManager.dealMsg_504 都监听；leftRefreshCount 必须恒定 3 条
  // （HuozhanDlg.renderListItem 直接 leftRefreshCount[tab.selectIndex].it1，无判空）。
  504: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(504, null, -1, uuid);
      return;
    }
    const body = hzInfoPayload(p);
    ctx.send(504, body, 0, uuid);
    const st = hzState(p);
    ctx.log('HUOZHAN 504 board ' + p.name + ' finish=' + JSON.stringify(st.finish));
  },
  // C2S_501 Int2Msg{it1:页签1..3, it2:槽位0..2} -> S2C_501 Str3Msg：换单。
  // 扣次数顺序与客户端 searchOrder 一致：先 it1（免费/广告），再 it2（付费）。
  501: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { strValue1: '', strValue2: '', strValue3: '' };
    if (!p) return ctx.send(501, empty, -1, uuid);
    const tab = Number(d?.it1 ?? 0);
    const slot = Number(d?.it2 ?? -1);
    if (!(tab >= 1 && tab <= 3) || !(slot >= 0 && slot < 3)) return ctx.send(501, empty, -1, uuid);
    const st = hzState(p);
    const r = st.refresh[tab - 1];
    if (r.free > 0) r.free -= 1;
    else if (r.paid > 0) r.paid -= 1;
    else return ctx.send(501, empty, -1, uuid);
    const next = hzRegen(p, st, tab, slot);
    world.save();
    ctx.send(501, hzStr3Of(next), 0, uuid);
    ctx.log('HUOZHAN 501 search tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
      + ' free=' + String(r.free) + ' paid=' + String(r.paid));
  },
  // C2S_502 IntStr2Msg{intValue:0 广告刷新 / 1 付费刷新 / 2 放弃订单, strValue:订单实例 id, strValue2:广告标记}
  //   -> S2C_502 Str3Msg（新订单；放弃订单只回 code=0）。消耗口径见 hzCostOf（与客户端展示同源）。
  502: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { strValue1: '', strValue2: '', strValue3: '' };
    if (!p) return ctx.send(502, empty, -1, uuid);
    const mode = Number(d?.intValue ?? -1);
    const uidS = String(d?.strValue ?? '');
    const st = hzState(p);
    const hit = hzFindSlot(st, uidS);
    if (!hit) return ctx.send(502, empty, -1, uuid);
    const { tab, slot } = hit;
    // 2 = 放弃订单：清空该格，不扣次数、不退款（客户端 onGiveUpOrder 只判 code）
    if (mode === 2) {
      st.slots[tab - 1][slot] = null;
      st.ads[tab - 1][slot] = 0;
      world.save();
      ctx.send(502, empty, 0, uuid);
      ctx.log('HUOZHAN 502 giveup tab=' + String(tab) + ' slot=' + String(slot) + ' ' + uidS);
      return;
    }
    const r = st.refresh[tab - 1];
    if (mode === 0) {
      // 广告刷新：服务端只能信任客户端 SDK 回调，按 advertData.times 封顶
      if ((st.ads[tab - 1][slot] ?? 0) >= hzAdCap(tab)) return ctx.send(502, empty, -1, uuid);
      if (r.free <= 0) return ctx.send(502, empty, -1, uuid);
      r.free -= 1;
      st.ads[tab - 1][slot] = (st.ads[tab - 1][slot] ?? 0) + 1;
      const next = hzRegen(p, st, tab, slot);
      world.save();
      ctx.send(502, hzStr3Of(next), 0, uuid);
      ctx.log('HUOZHAN 502 ad tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
        + ' ads=' + String(st.ads[tab - 1][slot]) + ' free=' + String(r.free));
      return;
    }
    if (mode === 1) {
      const cost = hzCostOf(tab, r.paid);
      const have = cost.currency === 'gold' ? p.gold : p.money;
      if (have < cost.amount) return ctx.send(502, empty, -1, uuid);
      if (cost.currency === 'gold') p.gold -= cost.amount;
      else p.money -= cost.amount;
      if (r.paid > 0) r.paid -= 1;
      st.ads[tab - 1][slot] = 0;
      const next = hzRegen(p, st, tab, slot);
      world.save();
      ctx.send(502, hzStr3Of(next), 0, uuid);
      ctx.log('HUOZHAN 502 paid tab=' + String(tab) + ' slot=' + String(slot) + ' -> ' + String(next?.cfgId ?? '-')
        + ' cost=' + cost.currency + 'x' + String(cost.amount) + ' paid=' + String(r.paid));
      return;
    }
    return ctx.send(502, empty, -1, uuid);
  },
  // C2S_503 IdStrs{id:订单实例 id, strs:物品 uuid[]} -> S2C_503 Int2Msg{it1:页签, it2:成交后累计数}。
  // 旧表（proto/msgmap.json）里 503 没有响应类型，encodeResp 会抛「no response type for msgId 503」，
  // 所以旧表只回 ack 帧（客户端回调只看 code）。
  503: (d, ctx, uuid) => {
    const p = ctx.player;
    const empty = { it1: 0, it2: 0 };
    const fail = (why: string) => {
      ctx.log('HUOZHAN 503 reject ' + (p?.name ?? '?') + ' why=' + why);
      return ctx.send(503, empty, -1, uuid);
    };
    if (!p) return fail('no-player');
    const uidS = String(d?.id ?? '');
    const raw = (d as { strs?: unknown } | null)?.strs;
    const uuids = Array.isArray(raw) ? raw.map((x) => String(x)) : [];
    const st = hzState(p);
    const hit = hzFindSlot(st, uidS);
    if (!hit) return fail('order-not-found');
    const { tab, slot, def } = hit;
    if ((st.finish[tab - 1] ?? 0) >= hzFinishLimit(tab)) return fail('finish-limit ' + String(st.finish[tab - 1]));
    const recs: Array<{ uuid: string; tempId: string; count: number }> = [];
    for (const u of uuids) {
      const rec = (p.items ?? []).find((it) => it.uuid === u);
      if (!rec || recs.some((x) => x.uuid === u)) return fail('item ' + u);
      recs.push(rec as { uuid: string; tempId: string; count: number });
    }
    const why = hzCheckSubmit(def, recs);
    if (why) return fail('check ' + why);
    const need = hzNeedOf(def);
    let left = need.count;
    for (const rec of recs) {
      if (left <= 0) break;
      const take = Math.min(rec.count ?? 0, left);
      rec.count -= take;
      left -= take;
    }
    p.items = (p.items ?? []).filter((it) => (it.count ?? 0) > 0);
    const reward = hzRewardOf(def);
    for (const it of reward.items) addItemToBag(ctx, it.tempId, it.count);
    for (const it of reward.surpriseItems) addItemToBag(ctx, it.tempId, it.count);
    st.finish[tab - 1] = (st.finish[tab - 1] ?? 0) + 1;
    st.slots[tab - 1][slot] = null;
    st.ads[tab - 1][slot] = 0;
    // r318 Stage 2a：TH012（完成 1 次货栈订单）—— 只在成交成功（已扣料、已发奖）路径推进。
    dailyPush(ctx, 'huozhan');
    world.save();
    const body = { it1: tab, it2: st.finish[tab - 1] };
    if (isHot()) ctx.send(503, body, 0, uuid);
    else ctx.ack(503, uuid);
    // S2C_505 HuoZhanReward：纯推送（NetClient.netFun 直接 showDlg(HuozhanRewardDlg)），旧表无此类型
    if (isHot()) {
      ctx.push(505, {
        items: hzItemInfos(reward.items, 'order' + String(tab)),
        surpriseItems: hzItemInfos(reward.surpriseItems, 'star' + String(tab)),
      }, 0, 0);
    }
    ctx.log('HUOZHAN 503 finish ' + p.name + ' tab=' + String(tab) + ' cfg=' + def.id + ' order=' + uidS
      + ' reward=' + JSON.stringify(reward.items) + ' count=' + String(st.finish[tab - 1]));
  },
  // 1986 GuildmineSignUpPlayerInfo{playersList[ViewPlayer]}：本周已报名成员
  1986: (_d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const body = gmSignupPlayersPayload(c);
    ctx.send(1986, body, 0, uuid);
    ctx.log('GUILDMINE SIGNUP PLAYERS n=' + String(body.playersList.length));
  },
  // 1987 IdMsg{str:mapUuid} -> IdMsg{str:地图 id}：code 0 后客户端 HexGameManager.showDlg(str) 进战场。
  // 本轮 Hex 战场（1988–1990 / 2012–2014 / 2019–2022 + 六边形地图数据）未实现，这里只做入口回显。
  1987: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1987, -1, uuid);
    const mapId = gmMonthActive() ? gmMonthMapId() : gmWeekMapId();
    ctx.send(1987, { str: mapId }, 0, uuid);
    ctx.log('GUILDMINE ENTER ' + p.name + ' map=' + mapId + ' req=' + String(d?.str ?? ''));
  },
  // 2015 GuildMineHofInfo{eventName, awardStatus, guildList}：赛季名人堂，无请求体；
  // awardStatus 0 未达成 / 1 可领 / 2 已领（客户端据此决定按钮态）。
  2015: (d, ctx, uuid) => {
    const c = gmBuildCtx(ctx.player ?? null, world.allPlayers());
    const season = String(d?.str ?? '') || gmSeasons(c.now)[0];
    const body = gmHofPayload(c, season);
    ctx.send(2015, body, 0, uuid);
    ctx.log('GUILDMINE HOF ' + season + ' status=' + String(body.awardStatus));
  },
  // 2016 IdMsg{str:赛季} -> 无 resp 类型，只回 code；客户端收到 code 0 后自己重发 2015 刷新
  2016: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2016, -1, uuid);
    const season = String(d?.str ?? '') || gmSeasons()[0];
    const r = gmClaimHof(p, season);
    if (!r.ok) {
      ackCode(ctx, 2016, -1, uuid);
      ctx.log('GUILDMINE HOF REJECT ' + p.name + ' season=' + season + ' reason=' + r.reason);
      return;
    }
    grantSignItems(ctx, p, { items: r.items });
    world.save();
    ackCode(ctx, 2016, 0, uuid);
    ctx.log('GUILDMINE HOF CLAIM ' + p.name + ' season=' + season);
  },
  // 2017 IdsMsg{strs:赛季列表}：GuildManager 存 kuangSeasonList，getKuangSeasonList() 再 reverse
  2017: (_d, ctx, uuid) => {
    ctx.send(2017, gmSeasonListPayload(), 0, uuid);
  },
  // 2018 IdsListMsg{ids:[{strs}]}：与 1981.timeList 同长同序，第 i 项 = 第 i 个日期槽可选技能
  2018: (_d, ctx, uuid) => {
    ctx.send(2018, gmSkillsPayload(), 0, uuid);
  },

  // ---- 符文（FuWen，server/src/fuwen.ts）第 96 轮：981–988 八号 ----
  // 981 -> FuWenChouJiangInfo：免费/广告次数 + 每个奖池的累计/今日计数（FuwenCallDlg.refresh 一进来就发）
  981: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(981, null, -1, uuid);
      return;
    }
    ctx.send(981, fwInfoPayload(p, (id) => countItem(p, id)), 0, uuid);
    ctx.log('Fuwen 981 ' + p.name);
  },
  // 982 Int2StrMsg{strValue:奖池id, intValue:十连?, intValue2:0免费/1道具/2广告/3绑金} -> FuWenChouJiangRes
  982: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(982, { zhjCount: 0, zhaoHuanCount: 0, freeCount: 0, adCount: 0, prizeId: '1', itemList: [], bindGoldCount: 0, csCount: 0, totalCount: 0, todayCount: 0 }, -1, uuid);
      return;
    }
    const ten = Number(d?.intValue ?? 0) === 1;
    const kind = Number(d?.intValue2 ?? 1);
    const r = fwDraw(p, String(d?.strValue ?? '1'), ten, kind, (id) => countItem(p, id));
    if (!r.ok) {
      ctx.send(982, r.body, -1, uuid);
      ctx.log('Fuwen 982 REJECT ' + p.name + ' prize=' + r.body.prizeId + ' kind=' + kind + ' ten=' + (ten ? 1 : 0));
      return;
    }
    if (r.scroll) {
      consumeItems(p, [{ tempId: r.scroll.id, count: r.scroll.n }]);
      pushItemStock(ctx, p, r.scroll.id);
    }
    for (const g of r.gained) addItemToBag(ctx, g, 1);
    world.save();
    ctx.send(982, r.body, 0, uuid);
    ctx.log('Fuwen 982 ' + p.name + ' prize=' + r.body.prizeId + ' n=' + r.body.itemList.length + ' total=' + r.body.totalCount);
  },
  // 983 IdMsg{str:skillId} -> FuWenInfoList（skillId = FuWenData.skill 列，如 10008；空 list 让客户端隐藏整块）
  983: (d, ctx, uuid) => {
    const p = ctx.player;
    const skillId = String(d?.str ?? '');
    if (!p) {
      ctx.send(983, { list: [] }, -1, uuid);
      return;
    }
    const body = fwListPayload(p, skillId, (id) => countItem(p, id));
    // 空 repeated 编码 0 字节 ⇒ 客户端 body=null；SkillInfoDlgUI.onGetFuWenInfo 的 `e && 0==e.list.length` 短路失效后会读 e.list 抛 TypeError ⇒ 该技能没有符文时回 code=-1。
    if (body.list.length === 0) {
      ctx.send(983, { list: [] }, -1, uuid);
      ctx.log('Fuwen 983 ' + p.name + ' skill=' + skillId + ' empty');
      return;
    }
    ctx.send(983, body, 0, uuid);
    ctx.log('Fuwen 983 ' + p.name + ' skill=' + skillId + ' n=' + body.list.length);
  },
  // 984 IdMsg{str:fuwenId} -> FuWenInfo：激活吃掉背包里 1 个该符文本体
  984: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 984, -1, uuid);
    const r = fwActivate(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(984, r.info, -1, uuid);
      else ackCode(ctx, 984, -1, uuid);
      ctx.log('Fuwen 984 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(984, r.info, 0, uuid);
    pushFw989(ctx, p, id);
    ctx.log('Fuwen 984 ACTIVATE ' + p.name + ' id=' + id);
  },
  // 985 IntStrMsg{intValue:0 单件(strValue=fuwenId) / 1 一键(strValue=skillId)} -> FuWenInfo
  985: (d, ctx, uuid) => {
    const p = ctx.player;
    const str = String(d?.strValue ?? '');
    const all = Number(d?.intValue ?? 0) === 1;
    if (!p) return ackCode(ctx, 985, -1, uuid);
    const r = fwUpgrade(p, str, all, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(985, r.info, -1, uuid);
      else ackCode(ctx, 985, -1, uuid);
      ctx.log('Fuwen 985 REJECT ' + p.name + ' key=' + str + ' all=' + (all ? 1 : 0));
      return;
    }
    for (const c of r.costs ?? (r.cost ? [r.cost] : [])) {
      consumeItems(p, [{ tempId: c.id, count: c.n }]);
      pushItemStock(ctx, p, c.id);
    }
    world.save();
    ctx.send(985, r.info, 0, uuid);
    pushFw989(ctx, p, String(r.info.id ?? ''));
    ctx.log('Fuwen 985 UPGRADE ' + p.name + ' id=' + r.info.id + ' lv=' + r.info.lv);
  },
  // 986 IdMsg{str:fuwenId} -> FuWenInfo：升阶（jieji+1）
  986: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 986, -1, uuid);
    const r = fwRankUp(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(986, r.info, -1, uuid);
      else ackCode(ctx, 986, -1, uuid);
      ctx.log('Fuwen 986 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(986, r.info, 0, uuid);
    ctx.log('Fuwen 986 RANKUP ' + p.name + ' id=' + id + ' jieji=' + r.info.jieji);
  },
  // 987 IntStrMsg{strValue:fuwenId, intValue:0 启用 / 1 卸下} -> FuWenInfo
  987: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.strValue ?? '');
    const off = Number(d?.intValue ?? 0) === 1;
    if (!p) return ackCode(ctx, 987, -1, uuid);
    const r = fwEnable(p, id, off, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(987, r.info, -1, uuid);
      else ackCode(ctx, 987, -1, uuid);
      ctx.log('Fuwen 987 REJECT ' + p.name + ' id=' + id);
      return;
    }
    world.save();
    ctx.send(987, r.info, 0, uuid);
    ctx.log('Fuwen 987 ENABLE ' + p.name + ' id=' + id + ' off=' + (off ? 1 : 0));
  },
  // 988 IdMsg{str:fuwenId} -> FuWenInfo：突破（吃同 type quality+1 的符文本体）
  988: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    if (!p) return ackCode(ctx, 988, -1, uuid);
    const r = fwBreak(p, id, (x) => countItem(p, x));
    if (!r.ok || !r.info) {
      if (r.info) ctx.send(988, r.info, -1, uuid);
      else ackCode(ctx, 988, -1, uuid);
      ctx.log('Fuwen 988 REJECT ' + p.name + ' id=' + id);
      return;
    }
    if (r.cost) {
      consumeItems(p, [{ tempId: r.cost.id, count: r.cost.n }]);
      pushItemStock(ctx, p, r.cost.id);
    }
    world.save();
    ctx.send(988, r.info, 0, uuid);
    ctx.log('Fuwen 988 BREAK ' + p.name + ' id=' + id + ' -> ' + r.info.id);
  },
  // ---- 第 189 轮 Batch-B3c：符文 991 选职业 / 992 福利列表 / 997 福利领取（配套）----
  // 991 两表都没有 resp 类型 ⇒ 只能 ackCode；992 只有 HOT 有 resp ⇒ isHot 门；997 两表都没有 req/resp，
  // 请求体靠 index.ts 的 raw wire 解析（与 C2S_89 同一段，field1 string）。
  991: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 991, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 991, -1, uuid);
    const r = dspChooseVocation(p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('Fuwen 991 reject ' + String(r.code) + ' pool=' + String(r.prizeId ?? '') + ' job=' + String(r.job ?? '') + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 991, r.code, uuid);
    }
    world.save();
    ackCode(ctx, 991, 0, uuid);
    ctx.log('Fuwen 991 ' + p.name + ' pool=' + r.prizeId + ' job=' + r.job + ' assembly=' + (r.assembly ?? []).join(';'));
  },
  992: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 992, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 992, -1, uuid);
    ctx.send(992, dspFuliPayload(p), 0, uuid);
    ctx.log('Fuwen 992 ' + p.name + ' total=' + String(p.fuwen?.total ?? 0));
  },
  // 997 领取：请求体只有 field1 string = FuWenFuliData.id；成功 ack，失败 ackCode 带码。
  997: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 997, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 997, -1, uuid);
    const id = lastRawIds[0] ?? '';
    lastRawIds = [];
    if (!id) return ackCode(ctx, 997, -1, uuid);
    const r = dspFuliClaim(p, id);
    if (!r.ok) {
      ctx.log('Fuwen 997 reject ' + String(r.code) + ' id=' + id + ' ' + String(r.reason ?? ''));
      return ackCode(ctx, 997, r.code, uuid);
    }
    for (const a of r.awards) addItemToBag(ctx, a.tempId, a.count);
    world.save();
    ctx.ack(997, uuid);
    ctx.log('Fuwen 997 ' + p.name + ' id=' + id + ' -> ' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
  },
// ---- 烤肉（KaoRou，server/src/kaorou.ts）第 97 轮：1901–1924 二十号 ----
  // 1901 IdMsg{str:目标玩家id} -> GrillMeatInfo（主界面/布阵/详情三处都会发，回的是「该玩家所在烤位」）
  1901: (d, ctx, uuid) => {
    const all = world.allPlayers();
    const p = ctx.player;
    const target = String(d?.str ?? '').trim() || (p ? p.id : '');
    if (!p) return ctx.send(1901, krInfoPayload(null, target, all), 0, uuid);
    ctx.send(1901, krInfoPayload(p, target, all), 0, uuid);
    ctx.log("KAOROU 1901 info " + p.name + " target=" + target);
  },
  // 1902 GrillTeam{teamInfo:[{intValue:技能方案序号, strValue:玩家id}]} -> 布阵保存（无 resp，只回空 ack）
  1902: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1902, -1, uuid);
    const list = (d?.teamInfo ?? []) as Array<{ intValue?: number; strValue?: string }>;
    const ok = krSetTeam(p, list.map((x) => ({ playerId: String(x.strValue ?? ''), skillIdx: Number(x.intValue ?? 0) })));
    world.save();
    ackCode(ctx, 1902, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1902 team " + p.name + " n=" + list.length + " ok=" + (ok ? 1 : 0));
  },
  // 1903 -> Partners：可入队的佣兵/伙伴（KaoRouFormationDlg 用 players + skillPrograms 渲染伙伴列表）
  1903: (_d, ctx, uuid) => {
    ctx.send(1903, krPartnerPayload(), 0, uuid);
  },
  // 1905 Int3Str2Msg{intValue:页签, intValue2:页码, intValue3:列表类型, strValue:方向('0'/'1'/'-1')} -> LinJuList
  1905: (d, ctx, uuid) => {
    const p = ctx.player;
    const page = Number(d?.intValue2 ?? 1);
    const listType = Number(d?.intValue3 ?? 1);
    const tab = Number(d?.intValue ?? 0);
    if (!p) return ctx.send(1905, null, -1, uuid);
    const body = krNeighbors(p, tab, page, listType, world.allPlayers());
    ctx.send(1905, body, 0, uuid);
    ctx.log("KAOROU 1905 neighbor " + p.name + " page=" + page + "/" + body.maxPage + " n=" + body.linJuInfo.length);
  },
  // 1906 IdMsg{str:logId} -> CrossFightResult（KaoRouBattleView.onFinish 打完发，推 0 才关战场开结算）
  1906: (d, ctx, uuid) => {
    const p = ctx.player;
    const logId = String(d?.str ?? '');
    if (!p) return ctx.send(1906, { id: logId, res: 0, itemList: [], playerInfo: [], playerInfotarget: [] }, -1, uuid);
    const body = krFightPayload(p, logId);
    if (!body) return ctx.send(1906, { id: logId, res: 0, itemList: [], playerInfo: [], playerInfotarget: [] }, -1, uuid);
    world.save();
    ctx.send(1906, body, 0, uuid);
    ctx.log("KAOROU 1906 replay " + p.name + " log=" + logId + " res=" + body.res);
  },
  // 1907 GrillTiaoZhanTeam{teamInfo, id, type, yingdiId} -> CrossArenaRankInfo（跨服出征：先推 1908 战斗日志，再回排名）
  // 第 256 轮：1908 从「只做形状校验、调用点 0」接成真帧。顺序不可换——客户端 S2C_1907 处理器
  // （KaoRouManager.onCrossTZSuccess）无条件 showDlg(KaoRouBattleView)，视图 start() 立刻按
  // ArenaPkManager.CombatList 开播，日志晚到就是空播。同理**不能**再在开播前推 1906：
  // S2C_1906 的处理器是 closeDlg(KaoRouBattleView)+showDlg(KaoRouResultDlg)，会把战场关掉；
  // 有真回放时结算由客户端播完自己发 C2S_1906{str:logId} 取（KaoRouBattleView.onFinish）。
  1907: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1907, null, -1, uuid);
    const req = krChallengeReqOf(d);
    const r = krChallenge(p, req, world.allPlayers(), false);
    if (!r.ok) {
      ctx.send(1907, null, -1, uuid);
      ctx.log("KAOROU 1907 REJECT " + p.name + " reason=" + r.reason);
      return;
    }
    world.save();
    const cl = krCombatLogOf(r.logId, (id) => world.byId(id));
    if (cl) ctx.push(1908, cl, 0, 0);
    ctx.send(1907, r.rankPayload, 0, uuid);
    if (!cl) {
      const fight = krFightPayload(p, r.logId);
      if (fight) ctx.push(1906, fight);
    }
    ctx.log("KAOROU 1907 fight " + p.name + " spot=" + r.spotId + " win=" + (r.won ? 1 : 0) + " log=" + r.logId + " combat=" + (cl ? "1908" : "none"));
  },
  // 1909 GrillTiaoZhanTeam -> 本服擂台出征（无 resp 类型：回空 ack + 推 1906）
  1909: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1909, -1, uuid);
    const r = krChallenge(p, krChallengeReqOf(d), world.allPlayers(), true);
    if (!r.ok) {
      ackCode(ctx, 1909, -1, uuid);
      ctx.log("KAOROU 1909 REJECT " + p.name + " reason=" + r.reason);
      return;
    }
    world.save();
    ackCode(ctx, 1909, 0, uuid);
    const fight = krFightPayload(p, r.logId);
    if (fight) ctx.push(1906, fight);
    ctx.log("KAOROU 1909 fight " + p.name + " spot=" + r.spotId + " win=" + (r.won ? 1 : 0));
  },
  // 1910 -> CrossChallengeLog{singleLog:CrossFightResult[]}（战报页，按时间倒序最多 40 条）
  1910: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1910, null, -1, uuid);
    const body = krLogPayload(p);
    ctx.send(1910, body, 0, uuid);
    ctx.log("KAOROU 1910 logs " + p.name + " n=" + body.singleLog.length);
  },
  // 1911 -> GrillSuiCongTeam（随从队伍：行渲染依赖 guishuPlayer.pifuId，本轮恒空，见 docs/kaorou-hot.md）
  // 恒空 repeated 编码 0 字节 ⇒ 客户端 body=null，KaoRouHarvestDlg.updateView 读 t.SuiCongTeamInfo 抛 TypeError ⇒ 没有随从队伍时回 code=-1（客户端只在 code==0 时动 UI）。
  1911: (_d, ctx, uuid) => {
    const body = krHarvestPayload();
    const has = Array.isArray(body.SuiCongTeamInfo) && body.SuiCongTeamInfo.length > 0;
    ctx.send(1911, body, has ? 0 : -1, uuid);
  },
  // 1912 -> GrillMeatItemInfo{items}（烤肉背包）
  1912: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1912, null, -1, uuid);
    ctx.send(1912, krBagPayload(p), 0, uuid);
  },
  // 1913（msgmap 无 req/resp 类型）-> 领取烤肉背包：全部入包后只回空 ack 帧
  1913: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1913, -1, uuid);
    const items = krTakeItems(p);
    let moved = 0;
    for (const it of items) {
      if (addItemToBag(ctx, it.tempId, it.count)) moved += 1;
      pushItemStock(ctx, p, it.tempId);
    }
    world.save();
    ackCode(ctx, 1913, items.length > 0 ? 0 : -1, uuid);
    ctx.log("KAOROU 1913 take-bag " + p.name + " n=" + moved);
  },
  // 1914 IdMsg{str:playerId} -> 踢出队员（无 resp：只回空 ack）
  1914: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1914, -1, uuid);
    const ok = krKick(p, String(d?.str ?? ''));
    world.save();
    ackCode(ctx, 1914, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1914 kick " + p.name + " id=" + String(d?.str ?? '') + " ok=" + (ok ? 1 : 0));
  },
  // 1915 GrillTiaoZhanTeam -> 保存驻战（保护）阵容（无 resp：只回空 ack）
  1915: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1915, -1, uuid);
    const req = krChallengeReqOf(d);
    const ok = krSetDefense(p, req.team);
    world.save();
    ackCode(ctx, 1915, ok ? 0 : -1, uuid);
    ctx.log("KAOROU 1915 defense " + p.name + " n=" + req.team.length);
  },
  // 1916 IdMsg{str:playerId} -> 领取该队员在「我的烤位」上的收益，推 1912 + 1920 刷新背包与红点
  1916: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1916, -1, uuid);
    const r = krClaim(p, String(d?.str ?? ''), world.allPlayers());
    world.save();
    ackCode(ctx, 1916, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      ctx.push(1912, krBagPayload(p));
      const hids = krHarvestIds(p);
      ctx.push(1920, { strs: hids }, hids.length > 0 ? 0 : -1);
    }
    ctx.log("KAOROU 1916 claim " + p.name + " id=" + String(d?.str ?? '') + " ok=" + (r.ok ? 1 : 0));
  },
  // 1917 IdMsg{str:playerId} -> GrillMeatItemInfo 预览（行内点奖励图标）
  1917: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1917, null, -1, uuid);
    ctx.send(1917, krPreviewPayload(p, String(d?.str ?? ''), world.allPlayers()), 0, uuid);
  },
  // 1918 IdMsg{str:logId} -> IdMsg{str:logId}（战报回放；第 256 轮起真的推回放内容）
  // 客户端 KaoRouRiZhiDlg 的 btn_hf：lookRiZhi=!0 + C2S_1918{str:logId}，回包只是开关，
  // 真正开战场靠服务端推 1907（onCrossTZSuccess），播放靠先到的 1908（initCombatLit）。
  1918: (d, ctx, uuid) => {
    const logId = String(d?.str ?? '');
    const p = ctx.player;
    if (!p) return ctx.send(1918, null, -1, uuid);
    const body = krFightPayload(p, logId);
    world.save();
    const cl = krCombatLogOf(logId, (id) => world.byId(id));
    const rank = krReplayRankOf(logId);
    if (cl) ctx.push(1908, cl, 0, 0);
    if (rank) ctx.push(1907, rank, 0, 0);
    ctx.send(1918, { str: body ? logId : '' }, body ? 0 : -1, uuid);
    ctx.log("KAOROU 1918 replay " + p.name + " log=" + logId + " combat=" + (cl ? "1908" : "none") + " rank=" + (rank ? 1 : 0));
  },
  // 1920 -> IdsMsg{strs}：我队伍里还有收益可领的 playerId（客户端 filter 非空后判红点）
  1920: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1920, { strs: [] }, -1, uuid);
    // 空 strs 编码 0 字节 ⇒ 客户端 body=null，KaoRouManager 的 e.strs.filter 抛 TypeError ⇒ 没有可领收益时回 code=-1。
    const ids = krHarvestIds(p);
    ctx.send(1920, { strs: ids }, ids.length > 0 ? 0 : -1, uuid);
  },
  // 1921 IdMsg{str:占领者} -> GrillMeatInfo（KaoRouDlg 用 zhuZhanPlayer 画驻战阵容）
  1921: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.str ?? '').trim();
    if (!p) return ctx.send(1921, krInfoPayload(null, target, world.allPlayers()), 0, uuid);
    ctx.send(1921, krInfoPayload(p, target, world.allPlayers()), 0, uuid);
  },
  // 1922 -> IntMsg{it:今日已买体力次数}
  1922: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1922, { it: 0 }, -1, uuid);
    const buy = krBuyInfo(p);
    ctx.send(1922, buy, buy.it > 0 ? 0 : -1, uuid);
  },
  // 1923 IdMsg{str:货币道具id} -> 买体力（无 resp：ack + 推 1922 刷新次数）
  1923: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1923, -1, uuid);
    const r = krBuy(p, String(d?.str ?? ''), (id) => countItem(p, id));
    if (!r.ok) {
      ackCode(ctx, 1923, -1, uuid);
      ctx.log("KAOROU 1923 REJECT " + p.name + " pay=" + r.cost.tempId + " cost=" + r.cost.count + " it=" + r.it);
      return;
    }
    consumeItems(p, [{ tempId: r.cost.tempId, count: r.cost.count }]);
    pushItemStock(ctx, p, r.cost.tempId);
    world.save();
    ackCode(ctx, 1923, 0, uuid);
    // 首次购买（buys=0）时 IntMsg{it:0} 编码 0 字节 ⇒ 客户端 body=null，KaoRouBuyTLDlg.updateView 读 e.it 抛 TypeError ⇒ it=0 时回 code=-1（客户端 tiLiBuy 第一档就是 0 次的价格，表现正确）。
    const buy = krBuyInfo(p);
    ctx.push(1922, buy, buy.it > 0 ? 0 : -1);
    ctx.log("KAOROU 1923 buy-stamina " + p.name + " add=" + r.add + " it=" + r.it);
  },
  // 1924 Int2StrMsg{intValue:列表类型, intValue2:页码, strValue:目标玩家id} -> GrillMeatInfo（邻居左右翻页）
  1924: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.strValue ?? '').trim();
    if (!p) return ctx.send(1924, krInfoPayload(null, target, world.allPlayers()), -1, uuid);
    const page = Number(d?.intValue2 ?? 1);
    const listType = Number(d?.intValue ?? 1);
    if (!target || page <= 0) {
      ctx.send(1924, krInfoPayload(p, p.id, world.allPlayers()), -1, uuid);
      ctx.log("KAOROU 1924 REJECT " + p.name + " page=" + page + " target=" + target);
      return;
    }
    const nb = krNeighbors(p, 0, page, listType, world.allPlayers());
    const pick = nb.linJuInfo.find((x) => x.id !== p.id) ?? nb.linJuInfo[0] ?? null;
    const body = pick ? krInfoPayload(p, pick.id, world.allPlayers()) : krInfoPayload(p, p.id, world.allPlayers());
    ctx.send(1924, body, 0, uuid);
    ctx.log("KAOROU 1924 switch " + p.name + " page=" + page + " pick=" + (pick ? pick.id : '-'));
  },

  // ---- 排行榜（PeakRank / HuoDongRank，server/src/rank.ts）第 98 轮：1866–1873 + 2121–2128 十六号 ----
  // 两族共用 DianFeng* 载荷：1866–1873 是「巅峰排行」，2121–2128 是「活动排行」。
  // 唯一的口径差异：1866 的 intValue 1=开启，2121 的 intValue 0=开启（客户端 isOpen 判断相反）。
  // 1866 -> IntStr2Msg{intValue:1=开启, strValue:当前榜, strValue2:本期结束毫秒}
  1866: (_d, ctx, uuid) => {
    ctx.send(1866, rkPeakState(), 0, uuid);
  },
  // 1867 -> DianFengRankList：页签（intValue=1 表示该榜有可领任务，页面红点）
  1867: (_d, ctx, uuid) => {
    // r314 Stage 3：请求回包计入登录批去重（官服冷启动 1867 恰 1 帧）。
    ctx.loginBatchDone?.add(1867);
    ctx.send(1867, rkTabList(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 1868 IdMsg{str:榜单 id} -> DianFengRankInfo
  1868: (d, ctx, uuid) => {
    const id = String(d?.str ?? '').trim() || rkCurrentId();
    ctx.send(1868, rkInfoPayload(ctx.player, id, world.allPlayers()), 0, uuid);
    ctx.log("RANK 1868 peak " + id + " me=" + (ctx.player ? ctx.player.name : "-"));
  },
  // 1869 IdMsg{str:榜单 id} -> 无 resp：刷新（客户端收到 code=0 弹「已刷新」提示）
  1869: (_d, ctx, uuid) => {
    ackCode(ctx, 1869, 0, uuid);
  },
  // 1870 IdMsg{str:任务 id} -> 领任务奖励（无 resp，只回空 ack）
  1870: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '').trim();
    if (!p || !taskId) return ackCode(ctx, 1870, -1, uuid);
    const r = rkTaskClaim(p, taskId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1870, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 1870 task " + p.name + " " + taskId + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },
  // 1871 -> DianFengRankNoticeInfo：上榜公告（每期前三名）
  1871: (_d, ctx, uuid) => {
    ctx.send(1871, rkNoticePayload(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 1872 -> IntStrList：礼包领取状态（intValue 0=可领 1=已领）
  1872: (_d, ctx, uuid) => {
    ctx.send(1872, rkGiftPayload(ctx.player), 0, uuid);
  },
  // 1873 IdMsg{str:榜单 id} -> 领礼包（配置 newServerHuodongData.dailyGift）
  1873: (d, ctx, uuid) => {
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (!p || !rankId) return ackCode(ctx, 1873, -1, uuid);
    const r = rkGiftClaim(p, rankId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1873, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 1873 gift " + p.name + " " + rankId + " ok=" + (r.ok ? 1 : 0));
  },
  // 2121 -> IntStrMsg：活动排行状态（intValue **0=开启**，与 1866 相反）
  2121: (_d, ctx, uuid) => {
    ctx.send(2121, rkHdState(), 0, uuid);
  },
  // 2122 -> DianFengRankList：本期（strValue2 是**剩余秒数**，客户端直接 1000*它 当倒计时长度）
  2122: (_d, ctx, uuid) => {
    ctx.send(2122, rkHdClosePayload(), 0, uuid);
  },
  // 2123 IdMsg{str:榜单 id} -> DianFengRankInfo
  2123: (d, ctx, uuid) => {
    const id = String(d?.str ?? '').trim() || rkCurrentId();
    ctx.send(2123, rkInfoPayload(ctx.player, id, world.allPlayers()), 0, uuid);
  },
  // 2124 IdMsg{str:榜单 id} -> 无 resp：刷新（客户端 code=0 后重发 2121）
  2124: (_d, ctx, uuid) => {
    ackCode(ctx, 2124, 0, uuid);
  },
  // 2125 IdMsg{str:任务 id} -> 领任务奖励
  2125: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '').trim();
    if (!p || !taskId) return ackCode(ctx, 2125, -1, uuid);
    const r = rkTaskClaim(p, taskId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 2125, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 2125 task " + p.name + " " + taskId + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },
  // 2126 -> DianFengRankNoticeInfo
  2126: (_d, ctx, uuid) => {
    ctx.send(2126, rkNoticePayload(ctx.player, world.allPlayers()), 0, uuid);
  },
  // 2127 -> IntStrList：礼包状态
  2127: (_d, ctx, uuid) => {
    ctx.send(2127, rkGiftPayload(ctx.player), 0, uuid);
  },
  // 2128 IdMsg{str:榜单 id} -> 领礼包
  2128: (d, ctx, uuid) => {
    const p = ctx.player;
    const rankId = String(d?.str ?? '').trim();
    if (!p || !rankId) return ackCode(ctx, 2128, -1, uuid);
    const r = rkGiftClaim(p, rankId);
    if (r.ok) {
      grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 2128, r.ok ? 0 : -1, uuid);
    ctx.log("RANK 2128 gift " + p.name + " " + rankId + " ok=" + (r.ok ? 1 : 0));
  },

  // ---- 世界 Boss 双族（试炼 WorldBoss 1831–1844 / TBC 世界 Boss 1782–1794）第 99 轮 ----
  // 1834 -> TrialFieldListInfo{bosslist}：试炼首领列表（strValue=行首怪 id、strValue3=倒计时秒、intValue=是否开放）
  1834: (_d, ctx, uuid) => {
    ctx.send(1834, wbListPayload(), 0, uuid);
    ctx.log("WORLDBOSS 1834 list");
  },
  // 1835 IdMsg{str:首领 key 或怪 id} -> TrialFieldInfo（难度/排行/伤害/奖励状态）
  1835: (d, ctx, uuid) => {
    const p = ctx.player;
    const key = String(d?.str ?? '').trim();
    if (!p) {
      ctx.send(1835, { bossId: "SL_BS1000001", isOpen: 0, time: "0", rank: 0, range: "100%", maxHurt: 0, maxHurtRange: "0.0000", awardStatus: [], nandu: 1, challengeNum: 0, buyNum: 0, listValue: [] }, 0, uuid);
      return;
    }
    const body = wbInfoPayload(p, key, world.allPlayers());
    ctx.send(1835, body, 0, uuid);
    ctx.log("WORLDBOSS 1835 " + p.name + " boss=" + body.bossId + " nandu=" + body.nandu + " rank=" + body.rank + " hurt=" + body.maxHurt);
  },
  // 1836 -> 无 resp：挑战本周开放的首领（空 ack；成功后补推 1844 战果与 1833 红点）
  1836: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1836, -1, uuid);
    const row = wbOpenRow();
    const r = wbChallenge(p, row.id, countItem(p, wbTicketId()));
    if (!r.ok) {
      ackCode(ctx, 1836, -1, uuid);
      ctx.log("WORLDBOSS 1836 fail " + p.name + " " + r.reason);
      return;
    }
    if (r.useTicket) consumeItems(p, [{ tempId: wbTicketId(), count: 1 }]);
    if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ackCode(ctx, 1836, 0, uuid);
    ctx.push(1844, { intValue: r.hurt, strValue: String(r.hurt) });
    ctx.push(1833, wbRedPayload(p));
    world.save();
    ctx.log("WORLDBOSS 1836 " + p.name + " boss=" + r.monsterId + " stage=" + r.stage + " hurt=" + r.hurt + " clear=" + (r.cleared ? 1 : 0) + " award=" + r.awards.length);
  },
  // 1837 IdMsg{str:怪 id} -> Partners：助战队伍（人数取 worldBossRoleNum[难度]）
  1837: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1837, { players: [] }, 0, uuid);
    ctx.send(1837, wbTeamPayload(p, String(d?.str ?? ''), false), 0, uuid);
  },
  // 1838 -> Partners：助战候选列表（客户端 code=0 后刷新助战面板）
  1838: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1838, { players: [] }, 0, uuid);
    ctx.send(1838, wbTeamPayload(p, "", true), 0, uuid);
    ctx.log("WORLDBOSS 1838 partner " + p.name);
  },
  // 1832 -> TrialFieldChallengeLog：我的挑战日志
  1832: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1832, { singleLog: [] }, 0, uuid);
    const body = wbLogPayload(p);
    ctx.send(1832, body, 0, uuid);
    ctx.log("WORLDBOSS 1832 log " + p.name + " n=" + body.singleLog.length);
  },
  // 1833 -> Int3Msg 红点三元组（客户端只负责刷新，服务端推 S2C_1833）
  1833: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.push(1833, { it1: 1, it2: 0, it3: 0 });
    ctx.push(1833, wbRedPayload(p));
    ctx.log("WORLDBOSS 1833 red " + p.name);
  },
  // 1831 IdMsg{str:怪 id} -> DreamRankResp：试炼单日伤害榜
  1831: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1831, { rankType: 1, myRank: 0, DreamRankPlayer: [], bossId: "", sllyRank: "0", sllyNanDu: "1", sllyHurt: "0" }, 0, uuid);
      return;
    }
    const body = wbRankPayload(p, world.allPlayers(), String(d?.str ?? ''));
    ctx.send(1831, body, 0, uuid);
    ctx.log("WORLDBOSS 1831 rank " + p.name + " my=" + body.myRank + " n=" + body.DreamRankPlayer.length);
  },
  // 1842 IntMsg{it:步数} -> 无 resp：买挑战次数（扣 costItem）
  1842: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1842, -1, uuid);
    const step = Math.max(1, Math.floor(Number(d?.it ?? 1) || 1));
    const q = wbBuyCost(p, step);
    if (!q.ok) {
      ackCode(ctx, 1842, -1, uuid);
      ctx.log("WORLDBOSS 1842 fail " + p.name + " " + q.reason);
      return;
    }
    const virtual = q.item === "10004" || q.item === "10003";
    if (virtual) {
      if (p.gold < q.cost) {
        ackCode(ctx, 1842, -1, uuid);
        ctx.log("WORLDBOSS 1842 poor " + p.name + " need=" + q.cost + " gold=" + p.gold);
        return;
      }
      p.gold -= q.cost;
    } else if (!consumeItems(p, [{ tempId: q.item, count: q.cost }])) {
      ackCode(ctx, 1842, -1, uuid);
      ctx.log("WORLDBOSS 1842 noitem " + p.name + " need=" + q.cost + " " + q.item);
      return;
    }
    wbBuyApply(p, step);
    ackCode(ctx, 1842, 0, uuid);
    pushGoldAll(ctx, p, uuid);
    world.save();
    ctx.log("WORLDBOSS 1842 buy " + p.name + " step=" + step + " cost=" + q.cost);
  },

  // 1782 -> Int4StrMsg：TBC 世界 Boss 面板（HP 百分比 / 状态 / 剩余次数）
  1782: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1782, { intValue: 100, intValue2: 0, intValue3: 5, intValue4: 0, strValue: "Hd_tbc00002" }, 0, uuid);
      return;
    }
    const body = sjInfoPayload(p);
    ctx.send(1782, body, 0, uuid);
    ctx.log("SJBOSS 1782 " + p.name + " hp=" + body.intValue + "% state=" + body.intValue4 + " left=" + body.intValue3);
  },
  // 1784 -> ArenaRankInfo：世界 Boss 伤害排行
  1784: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1784, { arenaRankPlayer: [], myRank: 0, myScore: 0, maxRank: 0 }, 0, uuid);
      return;
    }
    const body = sjRankPayload(p, world.allPlayers());
    ctx.send(1784, body, 0, uuid);
    ctx.log("SJBOSS 1784 rank " + p.name + " my=" + body.myRank + " score=" + body.myScore);
  },
  // 1787 IntMsg{it:3} -> MzTeam：参加世界 Boss（扣入场名额 + 对共享血量造成伤害）
  1787: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1787, -1, uuid);
    const r = sjJoin(p);
    if (!r.ok) {
      ackCode(ctx, 1787, -1, uuid);
      ctx.log("SJBOSS 1787 fail " + p.name + " " + r.reason);
      return;
    }
    if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ctx.send(1787, { playerInfo: r.players, leaderId: p.id, time: "300", mzId: "sb-" + p.id }, 0, uuid);
    world.save();
    ctx.log("SJBOSS 1787 join " + p.name + " it=" + Number(d?.it ?? 0) + " hurt=" + r.hurt + " map=" + r.mapId);
  },
  // 1793 -> IntStrMsgList：世界 Boss 商店（strValue=giftId、intValue=剩余可买）
  1793: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(1793, { list: [] }, 0, uuid);
    const body = sjGiftPayload(p);
    ctx.send(1793, body, 0, uuid);
    ctx.log("SJBOSS 1793 shop " + p.name + " n=" + body.list.length);
  },
  // 1794 IdMsg{str:giftId} -> 无 resp：买礼包（客户端收到后重发 1793）
  1794: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1794, -1, uuid);
    const r = sjGiftBuy(p, String(d?.str ?? ''));
    if (r.ok) {
      if (r.awards.length) grantSignItems(ctx, p, { items: r.awards });
      world.save();
    }
    ackCode(ctx, 1794, r.ok ? 0 : -1, uuid);
    ctx.log("SJBOSS 1794 gift " + p.name + " gift=" + r.giftId + " price=" + r.price + " ok=" + (r.ok ? 1 : 0) + " " + r.reason);
  },

  // ---- 世界 Boss / 年兽伙伴钩子（LikeDaoYing 1788/1789/1790 + tbceve 1500）第 153 轮 ----
  // 四个号在 OLD 表 req/resp 全无（纯 HOT-only）：OLD 统一回 -1 空帧，避免 encodeResp 找不到类型。
  // 1788 世界 Boss 加伙伴：Int2StrMsg{strValue:伙伴 id, intValue:3, intValue2:方案} -> MzTeam
  1788: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1788, -1, uuid);
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1788, { playerInfo: [], leaderId: '', time: '0', mzId: '' }, -1, uuid);
    const ok = mzAdd(p, gid);
    if (ok && Number(d?.intValue2 ?? 0)) setProgramIndex(p.id, gid, Number(d.intValue2));
    ctx.send(1788, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("LIKEDAO 1788 add " + p.name + " hb=" + gid + " ok=" + (ok ? 1 : 0));
  },
  // 1789 世界 Boss 移除伙伴：IntStrMsg{intValue:5, strValue:伙伴 id} -> MzTeam
  1789: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1789, -1, uuid);
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ctx.send(1789, null, -1, uuid);
    const ok = mzRemove(p, gid);
    ctx.send(1789, mzTeamPayload(p), ok ? 0 : -1, uuid);
    ctx.log("LIKEDAO 1789 del " + p.name + " hb=" + gid + " ok=" + (ok ? 1 : 0));
  },
  // 1790 世界 Boss 切伙伴方案：IntStrMsg{strValue:伙伴 id, intValue:方案} -> 无 resp（ack-only）
  1790: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1790, -1, uuid);
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1790, -1, uuid);
    setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1790, 0, uuid);
    ctx.log("LIKEDAO 1790 skill " + p.name + " " + gid);
  },
  // 1500 年兽/tbceve 切伙伴方案：IntStrMsg{strValue:伙伴 id, intValue:方案} -> 无 resp（ack-only）
  1500: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1500, -1, uuid);
    const p = ctx.player;
    const gid = String(d?.strValue ?? '');
    if (!p || !gid) return ackCode(ctx, 1500, -1, uuid);
    setProgramIndex(p.id, gid, Number(d?.intValue ?? 1));
    ackCode(ctx, 1500, 0, uuid);
    ctx.log("LIKEDAO 1500 skill " + p.name + " " + gid);
  },

  // ---- 前线战场（魔墟战场 Battlefront 1141–1193）第 102 轮 ----
  // 1141 -> RobotAccepttask：战场任务列表（3 条：参战 3 场 / 击杀 1 人 / 胜利 1 场）
  1141: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1141, { robotTask: [] }, 0, uuid);
      return;
    }
    ctx.send(1141, bfTaskPayload(p), 0, uuid);
    ctx.log("BATTLEFRONT 1141 " + p.name);
  },
  // 1143 IdMsg{str:任务 id} -> IdMsg：领任务奖励（status 必须为 2 才可领；成功后补推 1142 status=3）
  1143: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    if (!p) {
      ctx.send(1143, { str: id }, -1, uuid);
      return;
    }
    const r = bfClaimTask(p, id);
    if (!r.ok) {
      ctx.send(1143, { str: id }, -1, uuid);
      ctx.log("BATTLEFRONT 1143 fail " + p.name + " id=" + id);
      return;
    }
    if (r.awards && r.awards.length) grantSignItems(ctx, p, { items: r.awards });
    ctx.send(1143, { str: id }, 0, uuid);
    ctx.push(1142, { id, status: 3, list: [] }, 0, 0);
    world.save();
    ctx.log("BATTLEFRONT 1143 " + p.name + " id=" + id + " awards=" + (r.awards ? r.awards.length : 0));
  },
  // 1146 -> BattlefrontInfo：大厅信息（currJunXian 必须是 junXianCfgData 行 id）
  1146: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1146, { currJunXian: "junxian_lb", honorValue: 0, match: 0, weekHonor: 0, score: 0, lastWeekHonor: 0 }, 0, uuid);
      return;
    }
    const body = bfInfoPayload(p);
    ctx.send(1146, body, 0, uuid);
    ctx.log("BATTLEFRONT 1146 " + p.name + " junxian=" + String(body.currJunXian) + " honor=" + String(body.honorValue) + " match=" + String(body.match));
  },
  // 1147 BattlefrontTeam -> 无 resp：设置出战伙伴（客户端靠 S2C_1147 关报名弹窗并发 SIGN_UP）
  1147: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1147, -1, uuid);
    const list = Array.isArray(d?.partnerIds) ? d.partnerIds : [];
    bfSetTeam(p, list);
    world.save();
    ackCode(ctx, 1147, 0, uuid);
    ctx.push(1147, bfTeamPayload(p), 0, 0);
    ctx.log("BATTLEFRONT 1147 " + p.name + " partners=" + JSON.stringify(list));
  },
  // 1148 -> BattlefrontPartners：出战伙伴候选（players[0] 是自己，其余是佣兵；skillPrograms 与 players 同长同序）
  1148: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1148, { players: [], skillPrograms: [] }, 0, uuid);
      return;
    }
    ctx.send(1148, bfPartnersPayload(p), 0, uuid);
  },
  // 1149 -> BattlefrontTeam：我的出战伙伴（无 req 类型，客户端只看响应体）
  1149: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1149, { partnerIds: [] }, 0, uuid);
      return;
    }
    ctx.send(1149, bfTeamPayload(p), 0, uuid);
  },
  // 1151 JoinRoom -> IdsMsg：战场准备（strs = 已准备玩家 id；全员准备即结算并推 1152/1162/1160/1145）
  1151: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1151, -1, uuid);
    const roomId = String(d?.roomId ?? "");
    const r = bfReady(p, roomId);
    if (!r.ok) {
      ackCode(ctx, 1151, -1, uuid);
      ctx.log("BATTLEFRONT 1151 fail " + p.name + " room=" + roomId);
      return;
    }
    ctx.send(1151, { strs: r.ready }, 0, uuid);
    ctx.log("BATTLEFRONT 1151 " + p.name + " ready=" + r.ready.join(",") + " all=" + (r.allReady ? 1 : 0));
    if (!r.allReady) return;
    const ids = bfSignedIds();
    let top = "";
    for (let i = 0; i < ids.length; i++) {
      const c = ctxsOfPlayer(ids[i])[0];
      if (!c || !c.player) continue;
      const win = i === 0;
      const s = bfSettleOne(c.player, win);
      if (win) top = ids[i];
      c.push(1152, bfLogPayload(c.player), 0, 0);
      // 第 103 轮：结算同时下发战场内结算单 S2C_1157（BattlefieldSA），客户端弹 BattlefrontRiZhiInfoDlg
      c.push(1157, bfSceneSa(c.player, win), 0, 0);
      c.push(1162, bfHonorPayload(s.honor), 0, 0);
      c.push(1160, bfKillFlagPayload(top, 1), 0, 0);
      c.push(1145, bfStatePayload(), 0, 0);
      // 第 189 轮 Batch-A7：1144 阵营提示（type 1 红 / 2 蓝；本服无 CollectData 据点台账，type 3/4 一律不推）
      if (isHot()) {
        const nt = a7BfNoticePayload(win ? 1 : 2, '', 0);
        if (nt.ok) c.push(1144, nt.body, 0, 0);
        else c.log('A7 1144 skip ' + nt.reason);
        // 第 189 轮 Batch-A7：1158 it=3 静默收匹配窗（it=1/2 需 matchState.closeAt，暂无只读 accessor）
        const me158 = a7BfMatchEndPayload(3);
        if (me158.ok) c.push(1158, me158.body, 0, 0);
      }
      c.log("BATTLEFRONT settle " + c.player.name + " win=" + (win ? 1 : 0) + " honor=+" + s.honor + " score=" + s.points);
    }
    bfCloseMatch();
    world.save();
  },
  // 1152 -> BattlefrontLog：战报（logInfoList 至少 1 条，空 repeated 不落键会让客户端读到 undefined）
  1152: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1152, { logInfoList: [] }, 0, uuid);
      return;
    }
    ctx.send(1152, bfLogPayload(p), 0, uuid);
  },
  // 1153 -> BattlefrontRankInfo：战场榜（rankPlayerInfo >= 3 条，plane 必须是可 replace 的字符串）
  1153: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1153, { rankPlayerInfo: [], myRank: 0, myScore: 0, myRankPercent: "0", plane: "1" }, 0, uuid);
      return;
    }
    const body = bfRankPayload(p);
    ctx.send(1153, body, 0, uuid);
    ctx.log("BATTLEFRONT 1153 " + p.name + " rank=" + String(body.myRank) + " score=" + String(body.myScore));
  },
  // 1154 -> 无 resp：取消报名（空 ack + 推 1154 code0 让大厅恢复报名按钮，并推 1146 刷新 match 标记）
  1154: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.push(1154, null, -1, uuid);
      return;
    }
    const r = bfCancel(p);
    world.save();
    ctx.push(1154, null, 0, uuid);
    ctx.push(1146, bfInfoPayload(p), 0, 0);
    ctx.log("BATTLEFRONT 1154 " + p.name + " cancelled=" + (r.cancelled ? 1 : 0));
  },
  // 1161 -> 无 resp：报名（空 ack + 推 1146；两人以上报名即开房，向所有报名者推 1150 匹配成功）
  1161: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.push(1161, null, -1, uuid);
      return;
    }
    const r = bfSign(p, String(d?.mapId ?? ""));
    world.save();
    ctx.push(1161, null, 0, uuid);
    ctx.push(1146, bfInfoPayload(p), 0, 0);
    if (r.started) {
      // 每个报名者的每个活连接各推一份匹配成功；按 connId 去重，且把请求本体 ctx 放进目标集合 ——
      // 验收在同一 world 上反复跑时会留下同一玩家的多条连接，重复推会让客户端连弹两次匹配框。
      const sent = new Set<number>();
      const targets: Ctx[] = [ctx];
      for (const id of bfSignedIds()) targets.push(...ctxsOfPlayer(id));
      for (const c of targets) {
        if (!c.player || sent.has(c.connId)) continue;
        sent.add(c.connId);
        c.push(1150, bfMatchPayload(c.player), 0, 0);
      }
    }
    ctx.log("BATTLEFRONT 1161 " + p.name + " signed started=" + (r.started ? 1 : 0));
  },
  // 1191 -> JunXianReq：军衔详情（currJunXian/maxJunXian 都是 junXianCfgData 行 id；endTime 是毫秒时间戳）
  1191: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1191, { playerInfo: null, currJunXian: "junxian_lb", currKillCount: 0, currRank: "", sqKillCount: 0, sqJunXian: "junxian_lb", totalKillCount: 0, maxJunXian: "junxian_lb", buluoOrLianmeng: 1, endTime: Date.now() + 86400000 }, 0, uuid);
      return;
    }
    ctx.send(1191, bfJunXianPayload(p), 0, uuid);
  },
  // 1192 -> Int2StrMsg：军衔升变（strValue = 新军衔行 id、intValue = 升/平/降 0/1/2、intValue2 = 阵营 1 联盟 0 部落）
  1192: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1192, { strValue: "junxian_lb", intValue: 1, intValue2: 1 }, 0, uuid);
      return;
    }
    ctx.send(1192, bfJunXianRewardPayload(p), 0, uuid);
    ctx.log("BATTLEFRONT 1192 " + p.name);
  },
  // 1193 IdMsg{str:玩家 id} -> AccPlayerInfo：查看玩家（军衔弹窗点自己头像）
  1193: (d, ctx, uuid) => {
    const targetId = String(d?.str ?? "");
    const peer = ctxsOfPlayer(targetId)[0];
    if (peer && peer.player) {
      ctx.send(1193, { playerInfo: [viewPlayerOf(peer.player)], id: targetId, longValue: [] }, 0, uuid);
      return;
    }
    const p = ctx.player;
    if (p) {
      ctx.send(1193, { playerInfo: [viewPlayerOf(p)], id: targetId || p.id, longValue: [] }, 0, uuid);
      return;
    }
    ctx.send(1193, { playerInfo: [], id: targetId, longValue: [] }, 0, uuid);
  },
  // ==== 第 103 轮：前线战场「场景内」（fmxzc10001 的 AOI 视野 / 强据点 / 击杀播报 / 结算 SA）====
  // 场景语义与客户端硬约束见 server/src/bfscene.ts 顶部；同场景的其它连接在每一次进场 / 移动时都会收到
  // uuid=0 的推送，这就是真实的跨连接 AOI：两个客户端在 fmxzc10001 里互见并互收移动广播。
  // 1155 战场数据（无 req → BattlefieldData）：BattlefrontRiZhiInfoDlg 的「战场数据」tab
  1155: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1155, { battlefieldInfoList: [] }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1155, bfBattleDataPayload(sc, p), 0, uuid);
    ctx.log("BFSCENE 1155 " + p.name + " map=" + sc.mapId);
  },
  // 1156 强据点 + 双方资源（无 req → BattlefieldStrongholdInfo，leftime 是剩余秒数字符串）
  1156: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1156, { redFarm: 0, blueFarm: 0, logging: 0, smithy: 0, mine: 0, score: { it1: 0, it2: 0 }, leftime: "0" }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1156, bfStrongholdPayload(sc), 0, uuid);
    ctx.log("BFSCENE 1156 " + p.name + " holds=" + sc.holds.join(",") + " score=" + sc.scoreRed + "/" + sc.scoreBlue);
  },
  // 1159 场景位置（无 req → BattlefieldPosInfo）：进场注册 + 回全场位置 + 向同场景其它连接广播自己进场
  1159: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      ctx.send(1159, { battlefieldPosInfoList: [] }, 0, uuid);
      return;
    }
    const sc = bfEnterScene(p);
    ctx.send(1159, bfPosPayload(sc, p), 0, uuid);
    const self = sc.actors.get(p.id);
    if (self) {
      for (const c of bfScenePeers(sc.mapId, ctx)) c.push(1159, { battlefieldPosInfoList: [bfPosEntry(sc, self)] }, 0, 0);
    }
    ctx.log("BFSCENE 1159 " + p.name + " map=" + sc.mapId + " actors=" + sc.actors.size);
  },
  // 1163 移动（MoveReq → MoveReq）：记录坐标并广播给同场景其它连接（客户端对 id==selfId 的推送直接 return）
  1163: (d, ctx, uuid) => {
    const p = ctx.player;
    const body = d && typeof d === "object" ? (d as Record<string, unknown>) : null;
    if (!p) {
      ctx.send(1163, { id: "", mapId: "", points: [] }, 0, uuid);
      return;
    }
    const r = bfSceneMove(p, body);
    // 第 103 轮：bfSceneMove 写的是存档坐标（mapX/mapY），连接坐标要同步，不然 1426 与 1427 会不一致。
    ctx.px = Number(p.mapX ?? ctx.px);
    ctx.py = Number(p.mapY ?? ctx.py);
    ctx.send(1163, r.body, 0, uuid);
    const sceneMapId = String(r.body.mapId ?? bfSceneKeyOf(p));
    for (const c of bfScenePeers(sceneMapId, ctx)) c.push(1163, r.body, 0, 0);
    ctx.log("BFSCENE 1163 " + p.name + " pts=" + ((r.body.points as unknown[]) ?? []).length);
  },
  // ==== 第 104 轮：幻境战场 HJZC（fhjzc10001–10003 的据点 / 采集 / 队伍 / 战场能量）====
  // 客户端调用点见 server/src/hjzc.ts 顶部；三条硬约束：
  // ① 2100 只发 CollectData 里存在的 Cj* 节点（MonsterData 没有 Hjzc* 行，发 boss 会让 MapShowDlg 的
  //    getData(MonsterData,tid).quality 取空崩），据点用 Cj50050105 段、矿石 503 段、宝箱 501 段；
  // ② 2101 的 leftime/boxRefTime/jyRefTime/oreRefTime 与 2099 的 time 都是剩余秒数（客户端 startTimer 直接吃）；
  // ③ 2091 的 status=2 表示「已达标」（HuiJinBattleManager.dealMsg_2091 用它点亮 taskRed）。
  // 2091 任务进度（无 req → RobotAccepttask{robotTask[{id,status,list[{it1,it2}]}]}）
  2091: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2091, { robotTask: [] }, 0, uuid); return; }
    ctx.send(2091, hjTaskPayload(p), 0, uuid);
    ctx.log('HJZC 2091 ' + p.name + ' tasks=' + hjTasks().length);
  },
  // 2094 同场景玩家（IdMsg{str:mapId} → Partners）：players 不含自己，skillPrograms 与 players 同长
  2094: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    const others = [...liveCtxs].filter((c) => c !== ctx && c.player && hjPlayerMap(c.player) === mapId);
    const players = others.map((c) => hjViewPlayer(c.player as PlayerRecord));
    ctx.send(2094, {
      players,
      skillPrograms: players.map(() => ({ list: [] })),
      skillDefPrograms: [],
      moNengDefPrograms: [],
    }, 0, uuid);
    ctx.log('HJZC 2094 ' + (p ? p.name : '-') + ' map=' + mapId + ' others=' + players.length);
  },
  // 2096 队主踢人（Id2Msg{str1:mapId,str2:targetId}，无 resp → 只回 code）
  2096: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str1 ?? (p ? hjPlayerMap(p) : ''));
    const targetId = String(d?.str2 ?? '');
    if (!p || !targetId || targetId === p.id || hjTeamOf(mapId)[0] !== p.id) { ackCode(ctx, 2096, -1, uuid); return; }
    const r = hjTeamDrop(mapId, targetId);
    ackCode(ctx, 2096, r.ok ? 0 : -1, uuid);
    if (r.ok) for (const c of ctxsOfPlayer(targetId)) c.push(2099, hjTeamBody(mapId, c.player), 0, 0);
    ctx.log('HJZC 2096 kick ' + targetId + ' by ' + p.name + ' ok=' + r.ok);
  },
  // 2098 进入战场（IntStrMsg{intValue:战场序号,strValue:mapId}，无 resp）：登记队伍 + 计当日进场次数
  2098: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.strValue ?? (p ? hjPlayerMap(p) : ''));
    if (!p || !hjIsSceneMap(mapId)) { ackCode(ctx, 2098, -1, uuid); return; }
    // 已在本场 → 恒回 0（每日进场次数只做计数，本地不拦重复进场，否则反复进场会把自己锁死）
    const sameMap = hjPlayerMap(p) === mapId;
    const enter = hjEnter(p);
    // 只记战场场景标记，不改 p.mapId：fhjzc* 不在 MapConfig，改了会污染 returnMapId（见 hjzc.hjPlayerMap 注释）
    hjSetScene(p, mapId);
    hjTeamJoin(p, mapId);
    ackCode(ctx, 2098, enter.ok || sameMap ? 0 : -1, uuid);
    for (const c of ctxsOfPlayer(p.id)) c.push(2102, hjPowerPayload(p), 0, 0);
    // 第 191 轮：532 跑马灯（MarqueeData 10002「%s进入了%s(%s线)战场」）。客户端取
    // strs[1].split('.')[1] 当区服名、strs[2] 查 HJZCMapData.mapname、strs[3]+1 当线号；
    // 区服名沿用仓库统一 serverId 's1'，本服单线 ⇒ 线号恒 1（strs[3]='0'）。OLD 无 532 resp ⇒ 仅 HOT。
    if (isHot()) {
      for (const other of world.allPlayers()) {
        for (const c of ctxsOfPlayer(other.id)) c.push(532, { strs: ['10002', 's1.s1', mapId, '0'] }, 0, 0);
      }
    }
    ctx.log('HJZC 2098 ' + p.name + ' map=' + mapId + ' enter=' + enter.used + '/' + enter.max + ' ok=' + enter.ok);
  },
  // 2099 队伍（IdMsg{str:mapId} → MzTeam）
  2099: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    if (p && hjIsSceneMap(mapId)) hjTeamJoin(p, mapId);
    ctx.send(2099, hjTeamBody(mapId, p), 0, uuid);
    ctx.log('HJZC 2099 ' + (p ? p.name : '-') + ' map=' + mapId + ' team=' + hjTeamOf(mapId).length);
  },
  // 2100 战场节点（无 req → MapObjPositionInfo）：回全部节点（MapShowDlg.showHuiJinZCInfo 画采集物/据点）
  2100: (d, ctx, uuid) => {
    const p = ctx.player;
    const raw = d && typeof d === 'object' ? (d as Record<string, unknown>).str : undefined;
    const mapId = String(raw ?? (p ? hjPlayerMap(p) : ''));
    ctx.send(2100, hjPosPayload(mapId), 0, uuid);
    ctx.log('HJZC 2100 ' + (p ? p.name : '-') + ' map=' + mapId);
  },
  // 2101 战场信息（无 req → HuiJinInfo）：剩余秒 + 三类节点冷却 + 五个任务当前计数
  2101: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2101, { targetData: [], leftime: 0, boxRefTime: 0, jyRefTime: 0, oreRefTime: 0 }, 0, uuid); return; }
    ctx.send(2101, hjInfoPayload(p, Date.now(), hjPlayerMap(p)), 0, uuid);
    ctx.log('HJZC 2101 ' + p.name + ' map=' + p.mapId);
  },
  // 2102 战场能量（无 req → Int3Msg{it1:能量,it2:今日进场次数,it3:关闭标记 0 开放 / 1 已结束}）
  // 客户端 HuiJinZhanChangDlg 用 isOpen = (0 == e.it3) 决定开始按钮，所以这里不是人数上限。
  2102: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(2102, { it1: 0, it2: 0, it3: hjOpenNow() ? 0 : 1 }, 0, uuid); return; }
    ctx.send(2102, hjPowerPayload(p), 0, uuid);
  },
  // 2104 公会属性开关（IntMsg{it}，无 resp → 只回 code；it 是「取反指令」）
  2104: (d, ctx, uuid) => {
    const p = ctx.player;
    const v = d ? d.it : undefined;
    if (!p || typeof v !== 'number') { ackCode(ctx, 2104, -1, uuid); return; }
    const next = hjToggleGuildAtt(p);
    ackCode(ctx, 2104, 0, uuid);
    ctx.log('HJZC 2104 ' + p.name + ' guildAtt=' + next);
  },
  // 2093 任务领奖（IdMsg{str:taskId} → IdMsg{str:taskId}）。客户端 HJZCMuBiaoDlg 收到 S2C_2093
  // 只做一次「重新拉 2091」，所以必须用 ctx.send 发（ackCode 既不计数也不会触发刷新）；
  // 奖励按 HJZCTaskData.awards 真实入包（数字 id 走 pushBag0，I 前缀走 addItemToBag）。
  // ---- 第 195 轮：追赶助力 2061–2064（HOT-only；2061 由登录链推送，无 handler）----
  2062: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2062, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2062, -1, uuid);
    const panel = zgPanel(p);
    ctx.send(2062, panel, 0, uuid);
    ctx.log('ZGZL 2062 stage task=' + panel.taskInfo.strValue + ' status=' + panel.taskInfo.intValue2 +
      ' progress=' + panel.taskInfo.intValue + ' dayReward=' + panel.dayReward);
  },
  2063: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2063, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2063, -1, uuid);
    const id = String(d?.str ?? '');
    const r = zgClaim(p, id);
    if (!r.ok || !r.panel) {
      ackCode(ctx, 2063, -1, uuid);
      ctx.log('ZGZL 2063 reject ' + id + ' ' + String(r.reason ?? 'unknown'));
      return;
    }
    let granted = 0;
    for (const [tid, cnt] of r.awards) if (grantFwItem(ctx, tid, cnt)) granted += 1;
    world.save();
    ctx.send(2063, r.panel.taskInfo, 0, uuid);
    ctx.push(2062, r.panel, 0, 0);
    if (r.done) ctx.push(2061, { it: 0 }, 0, 0);
    ctx.log('ZGZL 2063 claim ' + id + ' next=' + r.panel.taskInfo.strValue + ' grants=' + granted + '/' + r.awards.length + (r.done ? ' DONE' : ''));
  },
  2064: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2064, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2064, -1, uuid);
    const r = zgClaimGift(p);
    if (!r.ok || !r.panel || !r.gift) {
      ackCode(ctx, 2064, -1, uuid);
      ctx.log('ZGZL 2064 reject ' + String(r.reason ?? 'unknown'));
      return;
    }
    let granted = 0;
    for (const [tid, cnt] of r.awards) if (grantFwItem(ctx, tid, cnt)) granted += 1;
    world.save();
    ctx.send(2064, { str: r.gift.id }, 0, uuid);
    ctx.push(2062, r.panel, 0, 0);
    ctx.log('ZGZL 2064 gift ' + r.gift.id + ' grants=' + granted + '/' + r.awards.length);
  },
  2093: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2093, 0, uuid);
    const p = ctx.player;
    const taskId = String(d?.str ?? '');
    if (!p) { ctx.send(2093, { str: taskId }, -1, uuid); return; }
    const r = hjTaskClaim(p, taskId);
    if (!r.ok) {
      ctx.send(2093, { str: taskId }, r.code, uuid);
      ctx.log('HJZC 2093 reject ' + p.name + ' ' + taskId + ' code=' + r.code);
      return;
    }
    for (const [tempId, count] of r.awards) {
      if (isVirtualItem(tempId)) pushBag0(ctx, tempId, count);
      else addItemToBag(ctx, tempId, count);
    }
    world.save();
    ctx.send(2093, { str: taskId }, 0, uuid);
    // 客户端会自己再拉一次 2091，这里顺手推一份，让「已领」状态立刻可见（多一帧无害）
    ctx.send(2091, hjTaskPayload(p), 0, uuid);
    ctx.log('HJZC 2093 claim ' + p.name + ' ' + taskId + ' awards=' + r.awards.map((a) => a[0] + 'x' + a[1]).join(','));
  },
  // 2095 伙伴方案入队（IntStr2Msg{intValue 方案序号, strValue 伙伴id, strValue2 副本id}，HOT 无 resp → 只回 code）。
  2095: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2095, 0, uuid);
    const p = ctx.player;
    const r = hjParseJoin(d);
    if (!p || !r.ok) { ackCode(ctx, 2095, -1, uuid); ctx.log('HJZC 2095 reject ' + (p ? p.name : '-') + ' ' + r.reason); return; }
    // 客户端 _fubenId 只会是 HJZCMapData 里的真实战场 id（HJZCRoomDlg.refresh 用
    // getAllData(HJZCMapData)[_selectId].mapId），前缀校验不足以拦住脏值；用表名反查兜底，
    // 否则会凭空生成一个不存在的战场场景。
    if (!hjMapName(r.mapId)) { ackCode(ctx, 2095, -1, uuid); ctx.log('HJZC 2095 unknown-map ' + r.mapId); return; }
    const room = getRoom(String(ctx.roomId ?? ''));
    if (room && hjValidMap(r.mapId)) {
      if (!addRobotToRoom(room, r.partnerId)) {
        ackCode(ctx, 2095, -1, uuid);
        ctx.log('HJZC 2095 join miss ' + room.roomId + ' ' + r.partnerId);
        return;
      }
    }
    psSet(p, 'skill', 0, r.partnerId, r.idx);
    world.save();
    ackCode(ctx, 2095, 0, uuid);
    if (room) broadcastRoom(room, ctx);
    ctx.log('HJZC 2095 ' + p.name + ' id=' + r.partnerId + ' map=' + r.mapId + ' idx=' + r.idx);
  },
  // 2105 选服列表（IdMsg{str:mapId} → IntStrList{list:[{intValue:该场在线人数,strValue:分线号}], str:mapId}）。
  // 客户端 getXianData 直接对 t.list 做 unshift，空 repeated 在 defaults:false 下会被省略成 undefined
  // → TypeError，所以这里恒给 1 行（未知图给 intValue 0，面板显示 0 人在线而不是崩）。
  2105: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2105, 0, uuid);
    const p = ctx.player;
    const mapId = String(d?.str ?? (p ? hjPlayerMap(p) : ''));
    if (!hjIsSceneMap(mapId)) { ctx.send(2105, hjXianPayload(mapId, 0), 0, uuid); ctx.log('HJZC 2105 unknown map=' + mapId); return; }
    const online = [...liveCtxs].filter((c) => c.player && hjPlayerMap(c.player) === mapId).length;
    ctx.send(2105, hjXianPayload(mapId, online), 0, uuid);
    ctx.log('HJZC 2105 ' + (p ? p.name : '-') + ' map=' + mapId + ' online=' + online);
  },
  // ==== 第 105 轮：伙伴（助战）名单 —— 幻境 944/945/946/947/948 + 世界 Boss 战灵 1839/1840/1841 ====
  // 三条不变量见 server/src/partner.ts 顶部：skillPrograms 与 players 同长同序、伙伴 id 必须在
  // partnerCatalog() 里（否则客户端反查不到会崩）、方案序号 1 基。948/1839 成功后推 199 让两个面板
  // （HuanJingTiaoZhanDlg / WorldBossSubView）各自刷新标签，不依赖 ack 的正文。
  // 944 幻境当前队伍（Int2Msg{it1:类型,it2:层} → Partners）
  944: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(944, { players: [] }, -1, uuid); return; }
    const type = Number(d?.it1 ?? 1);
    // 第 222 轮：空队伍时 pkTeamPayload 的四个 repeated 全空 ⇒ 载荷 0 字节 ⇒ 客户端 body=null，
    // HuanJingTiaoZhanDlg.updateTeamData 里 "0==t && (this.teamDatas = e.players)" 会解引用 null。
    // 与 983/1911/1920/1922 同口径：编码成 0 字节时改回 code=-1（客户端不再进入 0==t 分支）。
    const body944 = pkTeamPayload(p, pkHjKey(type));
    ctx.send(944, body944, body944.players.length > 0 ? 0 : -1, uuid);
    ctx.log("PARTNER 944 " + p.name + " type=" + type);
  },
  // 945 幻境候选名单（IdMsg{str:mapId} → Partners）：任何 mapId 都回同一份佣兵表
  945: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(945, null, -1, uuid); return; }
    ctx.send(945, pkRosterPayload(), 0, uuid);
    ctx.log("PARTNER 945 " + (p ? p.name : "-") + " map=" + String(d?.str ?? ""));
  },
  // 946 幻境伙伴入队（Int2Str2Msg{strValue:伙伴id,intValue:方案,intValue2:类型,strValue2:mapId} → Partners）
  946: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(946, null, -1, uuid); return; }
    const type = Number(d?.intValue2 ?? 1);
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 1);
    const r = pkJoin(p, pkHjKey(type), id, idx, PK_MAX_HJ);
    ctx.send(946, pkTeamPayload(p, pkHjKey(type)), r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log("PARTNER 946 " + p.name + " type=" + type + " id=" + id + " idx=" + idx + " ok=" + r.ok + (r.full ? " full" : ""));
  },
  // 947 幻境伙伴移出（IntStrMsg{strValue:伙伴id,intValue:类型} → Partners）
  947: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(947, { players: [] }, -1, uuid); return; }
    const type = Number(d?.intValue ?? 1);
    const id = String(d?.strValue ?? "");
    const ok = pkRemove(p, pkHjKey(type), id);
    // 第 222 轮：同 944 —— 移出最后一人后 repeated 全空，code=0 会发 0 字节帧让客户端解引用 null。
    const body947 = pkTeamPayload(p, pkHjKey(type));
    ctx.send(947, body947, ok && body947.players.length > 0 ? 0 : -1, uuid);
    if (ok) world.save();
    ctx.log("PARTNER 947 " + p.name + " type=" + type + " id=" + id + " ok=" + ok);
  },
  // 948 幻境伙伴技能方案（IntStrMsg{strValue:伙伴id,intValue2:方案,intValue:类型}，无 resp → 只回 code + 推 199）
  948: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 948, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue2 ?? 0);
    const ok = pkUseProgram(p, id, idx);
    ackCode(ctx, 948, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) c.push(199, pkUsedPayload(id, idx, PK_SCENE_HJ), 0, 0);
    ctx.log("PARTNER 948 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 1839 战灵技能方案（IntStrMsg{strValue:伙伴id,intValue:方案}，无 resp → 只回 code + 推 199）
  1839: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1839, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = pkUseProgram(p, id, idx);
    ackCode(ctx, 1839, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) c.push(199, pkUsedPayload(id, idx, PK_SCENE_WB), 0, 0);
    ctx.log("PARTNER 1839 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 1840 战灵入队（IntStrMsg{strValue:伙伴id,intValue:方案}，无 resp）
  1840: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1840, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 1);
    const r = pkJoin(p, PK_WB_KEY, id, idx, PK_MAX_WB);
    ackCode(ctx, 1840, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log("PARTNER 1840 " + p.name + " id=" + id + " idx=" + idx + " ok=" + r.ok + (r.full ? " full" : ""));
  },
  // 1841 战灵移出（IdMsg{str:伙伴id}，无 resp）
  1841: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1841, -1, uuid); return; }
    const id = String(d?.str ?? "");
    const ok = pkRemove(p, PK_WB_KEY, id);
    ackCode(ctx, 1841, ok ? 0 : -1, uuid);
    if (ok) world.save();
    ctx.log("PARTNER 1841 " + p.name + " id=" + id + " ok=" + ok);
  },
  // ---- 收尾：最后几条「客户端会发」的消息 ----
  // 401 稀有 Boss 面板 BossPanelResp{list:Int3StrMsg{intValue=状态(0 存活),intValue2=刷新秒,intValue3=次数,strValue=点位 id}, type=页签}
  401: (_d, ctx, uuid) => {
    const tabType = Number((_d as { it?: number } | undefined)?.it ?? 0);
    const pts = tabType === 1 ? loadTbcBossPoints() : loadBossPoints();
    const list = pts.map((b) => ({ strValue: b.id, intValue: 0, intValue2: 0, intValue3: 1 }));
    ctx.send(401, { list, ...(isHot() ? { type: tabType } : {}) }, 0, uuid);
    // 第 189 轮 Batch-A3：S2C_405 稀有精英刷新（Int2StrMsg）。客户端 BossManager.refreshBoss
    // 按 strValue=MonsterPointData.id 更新存活状态（intValue 0=存活）、intValue2 是**秒**（自己 ×1000）。
    // 服务端没有 BOSS 重生计时器，就按面板同一份事实（全部存活、剩余 0 秒）逐点同步一帧；
    // 只在 it=0 的那次请求发（客户端初始化会连发 it=0 / it=1 两次，避免重复 16 帧）。
    if (tabType === 0) {
      for (const b of loadBossPoints()) ctx.send(405, ssBossRefresh(b.id, true, 0), 0, 0);
    }
    ctx.log(`BOSS PANEL type=${tabType} n=${list.length}`);
  },
  // 217 跨服经验加成提示（无请求体 → Int2Str2Msg，HOT-only）
  // 客户端 MainMiniMap.btnexpkf：默认区读 intValue/strValue，TBC 区读 intValue2/strValue2；
  // strValue<=0 → 显示「无加成」，否则把两个数格式化成「加成 xx%」。strValue 必须是字符串数字。
  217: (_d, ctx, uuid) => {
    if (!isHot()) { ctx.ack(217, uuid); return; }
    const p = ctx.player;
    if (!p) { ctx.ack(217, uuid); return; }
    const mapId = String(p.mapId ?? "");
    const body = ffKuafuExpPayload({ mapId, level: Number(p.lv ?? 0), tbcLv: 0 });
    ctx.send(217, body, 0, uuid);
    ctx.log("KUAFU EXP 217 " + p.name + " map=" + mapId + " lv=" + p.lv + " -> " + body.intValue + "/" + body.strValue + " " + body.intValue2 + "/" + body.strValue2);
  },
  // 721 组队副本状态 TeamFuBenStatus{teamFubenlist:Int4StrMsg}（strValue=副本 id）
  // ⚠️ 绝不能用 fubenIds()：那是 server/data/fuben.json 的单人副本命名空间（f1001..f1033 裸前缀），
  // 而客户端 TeamFubenManager.getSingFuBenStatus() 按 strValue==配置 id 匹配，组队行全是 `T_f1001..T_f1031`
  // 与 `T_syf1001..T_syf1031` ⇒ 两套命名空间零重叠，getSingFuBenStatus() 恒返回 null，
  // TeamFuBenView / TeamFubenAgainDlg / TeamFubenCengDlg 裸读 `.intValue` 抛 TypeError，
  // cc.EventTarget.emit 不 try/catch ⇒ showSubView 链断掉，真机点「团本」页签直接关面板（r316 Stage 0 实证 P0）。
  // 行集与 4 个 int 全由 FubenConfig / TuanBenCengData 驱动，见 fubenflow.teamFubenStatusRows()。
  //
  // r322 Stage 0（D1 + D8）：**只有 intValue2 按玩家解锁态覆写**，行集与另外 3 个 int 仍是纯配置投影
  // （`teamFubenStatusRows()` 一行不改 ⇒ `tools/check-teamfuben721.mjs` 的官服逐字段对拍继续成立）。
  // 客户端 `TeamFuBenView.refreshSingleItem` 里 `at = 0 == Q.intValue2`：at 为真 ⇒ 按钮整片置灰
  // （`setAllGray`）+ `rt()` 走未解锁分支弹 SCRIPTFANYI002273..002280；intValue2 != 0 才放行建房。
  // 官服 50 行恒 0 是「样本号都没达标」，不是「恒 0 的配置投影」。解锁口径见 fubenflow.teamFubenUnlocked()。
  721: (_d, ctx, uuid) => {
    const p = ctx.player;
    const rows = teamFubenStatusRowsFor({
      lv: Number(p?.lv ?? 0),
      tbcLv: Number((p as { tbcLv?: number } | null)?.tbcLv ?? 0),
      equipLv: p ? equipLvOf(p) : 0,
      clears: p?.fubenClears ?? {},
    });
    ctx.send(721, { teamFubenlist: rows }, 0, uuid);
    // 第 189 轮 Batch-A5：721 之后按同一份行逐行推 722。客户端 S2C_722 按 strValue 命中后**整行替换**
    // teamFubenStatus[i]，所以 722 必须带与 721 相同的 4 个 int；给 {} 会把刚设的 intValue 覆盖成 0。
    for (const row of rows) {
      const st = fpTeamFubenStatus(row.strValue, row, isHot());
      if (st.ok && st.body) ctx.push(722, st.body, 0, 0);
    }
    ctx.log("TEAM FUBEN LIST 721 " + rows.length + " rows -> 722");
  },
  // 726 团本许愿列表（C2S_726 无请求体；HOT 才有 IntStrMsgList resp）。
  // 本服无许愿台账（TeamFubenWishList 恒 no-data）⇒ 只回空 ack，绝不发 {list:[]}（OLD 无 resp 会抛）。
  726: (_d, ctx, uuid) => ctx.ack(726, uuid),
  // 431 团本战令红点（无请求体 → IntStrMsgList{list,hdEndTime}，HOT-only）
  // 客户端 redCheckObject 同时登记 mainType 与 teamZhanling[0] 两种键 ⇒ 每组发两行（ffZhanlingRedList 已处理）。
  // 口径与 491/492 共用一本账（p.funds 已购 / p.fundClaimed 已领），领完自动消失；claim key 必须与 492 逐字一致。
  431: (_d, ctx, uuid) => {
    if (!isHot()) { ctx.ack(431, uuid); return; }
    const p = ctx.player;
    const claimedSet = new Set(p?.fundClaimed ?? []);
    const res = ffZhanlingRedList({
      level: Number(p?.lv ?? 0),
      bought: (g) => (p ? boughtFund(p, Number(g)) : false),
      claimed: (k) => claimedSet.has(k),
    });
    ctx.send(431, { list: res.list, hdEndTime: res.hdEndTime }, 0, uuid);
    ctx.log("TEAM ZHANLING 431 " + (p?.name ?? "-") + " red=" + (res.detail.filter((x) => x.red).map((x) => x.group).join(",") || "-") + " n=" + res.list.length);
  },
  // ---- 第 141 轮：幻化 HuanHua 族 691/692/693/694/695 + 696 面板同步（语义见 server/src/huanhua.ts）----
  // 幻化币走属性通道 10023（CURRENCY_KEYS 已收录 → S2C_15），面板与按钮状态都读它。
  // 696 面板同步：huanHua 全表 1430 行（state 0 未解锁 / 1 已解锁 / 2 可解锁）+ 44 个宝箱状态 + 8 个自定义方案。
  696: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) {
      return ctx.send(696, {
        huanHua: [],
        lockNum: 0,
        rewardState: [{ strValue: '1', intValue: 0 }],
        huanHuaSuit: [{ id: '1', name: '方案1', suit: [{ intValue: 0, strValue: '' }] }],
        gatherState: [],
      }, 0, uuid);
    }
    ctx.send(696, hhInfoPayload(p), 0, uuid);
  },
  // 691 解锁：扣 1 件解锁材料（HuanhuaData.itemId 或 tempIds 之一）+ unlockCost 幻化币 -> S2C_691 IdMsg{str}
  691: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(691, uuid);
    const want = String(d?.huanHuaId ?? '');
    const r = hhUnlock(p, want);
    if (!r.ok) {
      ctx.log(`HUANHUA 691 fail ${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], uuid);
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 691 unlock ${want} cost=${r.cost ?? 0} item=${r.consumed?.tempId ?? '-'} coin=${p.huanCoin ?? 0}`);
    ctx.send(691, { str: want }, 0, uuid);
  },
  // 692 应用外观：equipList[{uuid,huanhuaId,huanHEquipId}] 写到装备记录上（ItemInfo.huanHEquipId），
  // 只在映射变化时按 max(0,lv-25)*huanHuaCostBase 收费（重复下发同一次外观不扣费）
  692: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(692, uuid);
    const raw = Array.isArray(d?.equipList) ? (d?.equipList as Array<Record<string, unknown>>) : [];
    const list = raw.map((x) => ({
      uuid: String(x?.uuid ?? ''),
      huanhuaId: String(x?.huanhuaId ?? ''),
      huanHEquipId: String(x?.huanHEquipId ?? ''),
    }));
    const r = hhApply(p, list);
    if (!r.ok) {
      ctx.log(`HUANHUA 692 fail cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: ['幻化币不足'] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      const upt = list
        .map((x) => p.items.find((it) => it.uuid === x.uuid))
        .filter((it): it is NonNullable<typeof it> => !!it)
        // 第 225 轮：原来不带 curr/tar 坐标 → 客户端按 (0,0) 处理并清空原格。
        .map((it) => itemEntry(it, {
          isBind: 0, isLock: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [],
          huanHEquipId: it.huanHEquipId ?? '',
        }));
      if (upt.length) ctx.send(10, { addList: [], delList: [], uptList: upt, operate: 1 }, 0, 0);
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], uuid);
    }
    ctx.log(`HUANHUA 692 apply parts=${list.length} changed=${r.changed ?? 0} cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
    ctx.ack(692, uuid);
  },
  // 693 领宝箱：门槛 = 已解锁幻化数量 >= HuanhuaBoxData.unlockNum -> 发奖（10004 绑钻 / 10023 幻化币 / 其余入包）
  693: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(693, uuid);
    const boxId = String(d?.str ?? '');
    const r = hhClaimBox(p, boxId);
    if (!r.ok) {
      ctx.log(`HUANHUA 693 fail box=${boxId} reason=${r.reason} unlocked=${Object.keys(p.huanhua?.unlocked ?? {}).length}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const got: string[] = [];
    for (const rw of r.rewards ?? []) {
      if (rw.tempId === '10023') p.huanCoin = (p.huanCoin ?? 0) + rw.count;
      else if (rw.tempId === '10004') p.gold = (p.gold ?? 0) + rw.count;
      else if (rw.tempId === '10002') p.money = (p.money ?? 0) + rw.count;
      else addCangPinItem(ctx, rw.tempId, rw.count);
      got.push(`${rw.tempId}x${rw.count}`);
    }
    world.save();
    pushAttrs(ctx, p.id, [
      { key: 10001, value: String(p.money ?? 0) },
      { key: 10002, value: String(p.money ?? 0) },
      { key: 10003, value: String(p.gold ?? 0) },
      { key: 10004, value: String(p.gold ?? 0) },
      { key: 10023, value: String(p.huanCoin ?? 0) },
    ], uuid);
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 693 claim box=${boxId} rewards=${got.join(',') || '-'} coin=${p.huanCoin ?? 0}`);
    ctx.send(693, { str: boxId }, 0, uuid);
  },
  // 694 保存方案：IntStrList{str:planId, list:[{intValue:部位,strValue:幻化装备id}]} -> S2C_694 IdMsg{str:planId}
  694: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(694, uuid);
    const planId = String(d?.str ?? '');
    const raw = Array.isArray(d?.list) ? (d?.list as Array<Record<string, unknown>>) : [];
    const list = raw.map((x) => ({ intValue: Number(x?.intValue ?? 0) || 0, strValue: String(x?.strValue ?? '') }));
    const r = hhSavePlan(p, planId, list);
    if (!r.ok) {
      ctx.log(`HUANHUA 694 fail plan=${planId} reason=${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    ctx.push(696, hhInfoPayload(p), 0, 0);
    ctx.log(`HUANHUA 694 save plan=${planId} parts=${list.length}`);
    ctx.send(694, { str: planId }, 0, uuid);
  },
  // 695 方案改名：Str2Msg{strValue:planId, strValue2:新名字} -> 回显 Str2Msg（客户端 sendPbMsgCallBack 直接取 strValue2）
  695: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(695, uuid);
    const planId = String(d?.strValue ?? '');
    const r = hhRenamePlan(p, planId, String(d?.strValue2 ?? ''));
    if (!r.ok) {
      ctx.log(`HUANHUA 695 fail plan=${planId} reason=${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    world.save();
    ctx.log(`HUANHUA 695 rename plan=${planId} name=${r.name ?? ''}`);
    ctx.send(695, { strValue: planId, strValue2: r.name ?? '' }, 0, uuid);
  },
  // ---- 第 143 轮：全身幻化 WholeHuanHua 族 697 / 698 / 700（hot-only；旧表 msgmap 连请求类型都没有，只回空 ack）----
  // 697 解锁：IdMsg{str: huanHuaId}。扣 1 件 SpecialHuanhuaData.itemId 材料 + unlockCost 点幻化币(10023)。
  //   客户端 UnlockQSHuanDlg.onClick 上报后立刻关窗，且 client-hot/NetClient.ts **没有 netFun[697]**，
  //   列表刷新只能靠服务端补推 S2C_699（netFun[699] => initQSHuanhuaInfos），否则解锁后条目还是 Locked。
  697: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(697, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsUnlock(p, want);
    if (!r.ok) {
      ctx.log(`QSHUANHUA 697 fail id=${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      if (r.consumed) pushItemStock(ctx, p, r.consumed.tempId);
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], uuid);
    }
    ctx.push(699, qsPayload(p), 0, 0);
    ctx.log(`QSHUANHUA 697 unlock id=${want} cost=${r.cost ?? 0} item=${r.consumed?.tempId ?? '-'} coin=${p.huanCoin ?? 0} changed=${r.changed ? 1 : 0}`);
    ctx.send(697, qsPayload(p), 0, uuid);
  },
  // 698 使用全身幻化：IdMsg{str: id}。要求已解锁 + 职业/种族匹配，扣 max(0, lv-25)*huanHuaCostBase(99) 幻化币。
  //   客户端 EventProxy.addEvent(S2C_698) => HuanhuaManager.initQSHuanhuaInfos(resp)，所以回包就是全量列表。
  698: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(698, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsUse(p, want);
    if (!r.ok) {
      ctx.log(`QSHUANHUA 698 fail id=${want} reason=${r.reason} need=${r.cost ?? 0} coin=${p.huanCoin ?? 0} lv=${p.lv}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (r.changed) {
      world.save();
      pushAttrs(ctx, p.id, [{ key: 10023, value: String(p.huanCoin ?? 0) }], uuid);
    }
    const row = qsRowById(want);
    ctx.log(`QSHUANHUA 698 use id=${want} model=${row?.modelId ?? '-'} cost=${r.cost ?? 0} coin=${p.huanCoin ?? 0} changed=${r.changed ? 1 : 0}`);
    ctx.send(698, qsPayload(p), 0, uuid);
  },
  // 700 取消使用：IdMsg{str: id}。客户端 showPop(qsHuanhua_cancel_tip) 确认后上报，回包同样全量列表。
  700: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(700, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const want = String(d?.str ?? '').trim();
    const r = qsCancel(p, want);
    if (r.changed) world.save();
    ctx.log(`QSHUANHUA 700 cancel id=${want} changed=${r.changed ? 1 : 0}`);
    ctx.send(700, qsPayload(p), 0, uuid);
  },
    // 187 公会召集（SkillQuick → SkillQuick）：客户端 onBtnClickGo 发的是
  // {strValue:召集id,strValue2:当前地图,strValue3:坐标}，但 reqProtoMap 是 SkillQuick
  // → 三个 str* 全被 protobufjs 丢掉，服务端恒定收到空包（d=null）。
  // 因此这里只登记「玩家点了前往」，不伪造召集数据；回包只保证类型合法
  // （client-hot/NetClient.ts 的 netFun 表里根本没有 S2C_187 消费者）。
  187: (d, ctx, uuid) => {
    const p = ctx.player;
    const req = ga187NormalizeReq(d);
    const r = ga187Check(req);
    if (!p) return ackCode(ctx, 187, -1, uuid);
    if (!r.ok) {
      ctx.log("GUILD ZHAOJI 187 reject " + r.code + " " + r.reason + " map=" + req.mapId);
      return ackCode(ctx, 187, r.code, uuid);
    }
    ctx.send(187, ga187Resp(req, isHot()), 0, uuid);
    ctx.log("GUILD ZHAOJI 187 " + p.name + " wire=" + (req.wireEmpty ? 'empty' : req.skillId) + " map=" + (req.mapId || '-') + " at=" + (req.xy || '-'));
  },
// 188 快捷技能 QuickMoveResp{skillQuick:[{index,skillId,auto}]}：第228轮改成真台账。
  // 客户端 PlayerData 用登录载荷 skillQuick 建栏位，QuickBarManager 每次改动上传全量，
  // 回包又会被 initSkillQuickData 覆盖 ⇒ 服务端必须存下来原样回显，否则玩家每次重登丢栏位、
  // 且任何一次上传都会被旧的硬编码 [{index:0,skillId:'10004'}] 顶掉第 0 格。
  // 本地取舍：index 收 0..15、skillId 只收 1..8 位数字、同 index 后者覆盖、最多 16 条；
  // 空列表回 code=-1（客户端只处理 code==0，本地已清空；同时避免 code=0 + 0 字节空帧）。
  188: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 188, -1, uuid);
    const raw = Array.isArray(d?.skillQuick) ? d.skillQuick : [];
    const byIndex = new Map<number, { index: number; skillId: string; auto: number }>();
    for (const x of raw) {
      const idx = Math.trunc(Number(x?.index) || 0);
      const sid = String(x?.skillId ?? '').trim();
      if (!(idx >= 0 && idx <= 15)) continue;
      if (!/^[0-9]{1,8}$/.test(sid)) continue;
      byIndex.set(idx, { index: idx, skillId: sid, auto: Math.trunc(Number(x?.auto) || 0) });
    }
    const rows = Array.from(byIndex.values()).sort((a, b) => a.index - b.index).slice(0, 16);
    // 第 228 轮复核修正：空栏必须「先拒绝后写盘」——旧顺序是先 p.skillQuick = rows 再 world.save()
    // 才判空，等于被拒的请求把玩家已有栏位清空并落盘（失败分支半写入）。
    if (rows.length === 0) { ctx.log('SKILLQUICK 188 reject empty'); return ackCode(ctx, 188, -1, uuid); }
    p.skillQuick = rows;
    world.save();
    ctx.log('SKILLQUICK 188 n=' + rows.length);
    ctx.send(188, { skillQuick: rows }, 0, uuid);
  },
  // 189 副本 BOSS 首杀奖励：C2S_324 Id2Msg{str1:mapId, str2:bossId}
  // 两套表 resp 都是 null（OLD/HOT 同）→ 只能 ack；发奖在服务端内部按 FubenBossConfig.firstDrops 完成。
  // 客户端 FubenDropsDlg 只关心 code==0，重复领取也回 ack，避免点了没反应。
  324: (d, ctx, uuid) => {
    const p = ctx.player;
    const bossId = String(d?.str2 ?? '').trim();
    const mapId = String(d?.str1 ?? '').trim();
    if (!p) { ctx.ack(324, uuid); return; }
    const r = fcClaimFirstClear(claimStateOf(p), String(p.id), bossId);
    if (r.ok) {
      p.fubenClaim = r.state;
      grantDropRows(ctx, r.rows);
      world.save();
    }
    ctx.ack(324, uuid);
    ctx.log(`FUBEN FIRSTCLEAR 324 map=${mapId} boss=${bossId} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} drops=${r.rows.length}`);
  },
  // 189 副本亲交：C2S_325 IdMsg{str: mapId}。两套表 resp 都是 null → 只 ack。
  // 真实效果靠 326 的账本体现（客户端 FubenQingJiaoDlg 点完立刻再发 326 刷新按钮）。
  325: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? '').trim();
    if (!p) { ctx.ack(325, uuid); return; }
    const r = fcQingJiaoClaim(claimStateOf(p), String(p.id), mapId);
    if (r.ok) {
      p.fubenClaim = r.state;
      grantDropRows(ctx, r.rows);
      world.save();
    }
    ctx.ack(325, uuid);
    ctx.log(`QINJIAO 325 map=${mapId} ok=${r.ok ? 1 : 0} reason=${r.reason ?? '-'} boss=${r.bossId || '-'} drops=${r.rows.length}`);
  },
  // 326 亲交/秘境信息 QinJiaoInfo{list:QinJiao{mapId,isFree,isSatisfy,count}} —— 每个副本一条
  // 189：不再回固定值，按玩家账本出 count/isFree/isSatisfy。OLD req=null、HOT req=IntMsg → 用 _d 通吃。
  326: (_d, ctx, uuid) => {
    const p = ctx.player;
    const list = fcQingJiaoList(p ? claimStateOf(p) : {}, p ? String(p.id) : '', fubenIds());
    ctx.send(326, { list }, 0, uuid);
  },
  // 321 副本 Boss 信息 CopyMapMonster{bossInfo:MonsterMsg[],leftime,boxCount}
  // 用当前地图的怪实例代替 Boss；没有怪时不发（客户端读 bossInfo[0].tId 会崩）
  321: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? ctx.player?.mapId ?? '');
    let list = [...ctx.monsters.values()].filter((m) => !m.dead).map(monsterMsg);
    if (!list.length) {
      // 客户端进副本后立刻要 321，但刷怪是 1.5 s 后才做 → 没实例时按刷怪表临时造一份
      const pts = SPAWNS[mapId] ?? [];
      list = pts.map((s, i) => {
        const def = getMonster(s.tId);
        return monsterMsg({
          id: `${s.tId}-p${i}`, tId: s.tId, lv: def?.lv ?? 1,
          hp: def?.maxHp ?? 30, maxHp: def?.maxHp ?? 30, x: s.x, y: s.y, dead: false,
        } as MonsterState);
      });
    }
    if (list.length === 0) { ctx.log(`321 skip: ${mapId} 没有刷怪配置`); return; }
    ctx.send(321, { bossInfo: list, leftime: '600000', boxCount: 1 }, 0, uuid);
    ctx.log(`COPY MAP MONSTER ${mapId} n=${list.length}`);
  },
  // 7 / 23 / 182：没有配对响应类型，仅记录（客户端发了不等回包）
  7: (_d, ctx) => ctx.log('C2S_7 (无响应类型)'),
  23: (_d, ctx) => ctx.log('C2S_23 (无响应类型)'),
  // C2S_182 IdMsg{str: 技能id}（req 无 resp 字段）—— r322 Stage 2：真扣费升级 + 推 S2C_193。
  // 客户端 SkillInfoDlgUI.onSkillUpBtnClick 先按 `playerData.level < model.roleLv` 拦一次（roleLv 取**当前等级行**），
  // 花费在 SkillData 的「每技能 × 每级一行」里（lvUpCostPars = "10002,250"；lv 行描述「升到 lv+1」）。
  // 回包只发 S2C_193 全量技能表（客户端 initSkillUp 就地更新技能等级），不带别的帧。
  182: (d, ctx, uuid) => {
    const sid = String((d as any)?.str ?? (d as any)?.strValue ?? '').trim();
    const p = ctx.player;
    if (!p || !sid) { ctx.log(`C2S_182 ${JSON.stringify(d ?? {})} (no player/skill)`); return; }
    const sk = (p.skills ?? []).find((s) => String(s?.id) === sid);
    if (!sk) { ctx.log(`SKILL UP 182 reject not-learned id=${sid}`); return; }
    const cur = Number(sk.lv ?? 1);
    const plan = skillUpPlan(sid, cur, Number(p.lv));
    if (!plan.ok) { ctx.log(`SKILL UP 182 reject ${plan.reason} id=${sid} lv=${cur} playerLv=${p.lv}`); return; }
    if (plan.currency === 10002) {
      if (Number(p.money) < plan.amount) { ctx.log(`SKILL UP 182 reject no-money id=${sid} need=${plan.amount} money=${p.money}`); return; }
      p.money = Number(p.money) - plan.amount;
      pushMoneyAll(ctx, p, 0);
    } else if (plan.currency === 10003 || plan.currency === 10004) {
      if (Number(p.gold) < plan.amount) { ctx.log(`SKILL UP 182 reject no-gold id=${sid} need=${plan.amount} gold=${p.gold}`); return; }
      p.gold = Number(p.gold) - plan.amount;
      pushAttrs(ctx, p.id, [{ key: 10003, value: String(p.gold) }, { key: 10004, value: String(p.gold) }], 0);
    } else {
      ctx.log(`SKILL UP 182 reject unsupported-currency id=${sid} cur=${plan.currency}`);
      return;
    }
    sk.lv = plan.nextLv;
    world.save();
    ctx.send(193, { skillList: loginSkillList(p) }, 0, uuid);
    ctx.log(`SKILL UP 182 id=${sid} lv=${cur}->${plan.nextLv} cost=${plan.amount}@${plan.currency} money=${p.money}`);
  },

  // ---- 社交：好友（client-hot/SocialManager.ts）；第 223 轮起只存真实玩家 id ----
  // 377 好友列表 HaoYouListResp{blacklist,friendlist,LianxiRen}
  377: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const online = onlineIds();
    const friends = friendIds(p).flatMap((id) => {
      const b = buildBuilder(id, online);
      return b ? [b] : [];
    });
    const black = blacklistIds(p).flatMap((id) => {
      const b = buildBuilder(id, online);
      return b ? [b] : [];
    });
    // 最近联系人本轮先与好友同源：没有真实会话台账时不编造非好友条目。
    const recent = friends;
    // 第 224 轮：待处理申请走 HOT 的 friendShenhelist（客户端 SocialManager 循环塞进 friendApplyMap，
    // 申请页与红点都只认它）。OLD 表没有这三个字段，写进去会被 coerce() 静默丢掉 ⇒ 用 isHot 守卫。
    const incoming = isHot()
      ? friendApplyIds(p).flatMap((id) => {
        const b = buildBuilder(id, online);
        return b ? [b] : [];
      })
      : [];
    if (!friends.length && !black.length && !recent.length && !incoming.length) {
      ctx.log('FRIEND LIST empty -> code -1');
      return ctx.send(377, null, -1, uuid);
    }
    const body: Record<string, unknown> = {
      ...(blankResp(377) ?? {}), blacklist: black, friendlist: friends, LianxiRen: recent,
    };
    if (isHot()) body.friendShenhelist = incoming;
    ctx.send(377, body, 0, uuid);
    ctx.log('FRIEND LIST n=' + friends.length + ' black=' + black.length + ' apply=' + incoming.length);
  },
  // 371 加好友/拉黑 {strs:[id], id:0 拉黑 / 1 加好友} → AddHaoYouResp{id,type,info}
  // type 0 = 已进黑名单（客户端推进 Blacklist）；type 1 = 申请已发送（客户端只提示，不建好友）
  371: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strs?.[0] ?? '').trim();
    if (!id || id === p.id) return ctx.send(371, null, -1, uuid);
    const target = world.byId(id);
    if (!target) {
      ctx.log('FRIEND ADD unknown ' + id);
      return ctx.send(371, null, -1, uuid);
    }
    const online = onlineIds();
    const info = friendPayloadOf(target, online);
    if (Number(d?.id) === 0) {
      const list = blacklistIds(p);
      if (list.includes(id)) {
        // 幂等：客户端 0==type 且带 info 时会往 Blacklist 桶里再 push 一行，重复拉黑会出现重复行
        ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 0 }, 0, uuid);
        ctx.log('FRIEND BLACK already ' + id);
        return;
      }
      list.push(id);
      p.blacklist = list;
      world.save();
      ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 0, info }, 0, uuid);
      ctx.log('FRIEND BLACK ' + id);
      return;
    }
    if (friendIds(p).includes(id)) {
      ctx.log('FRIEND ADD already ' + id);
      return ctx.send(371, null, -1, uuid);
    }
    // 第 224 轮：申请落到被加方的存档台账（friendApplyIn），重启后 377 仍能看到待处理行。
    if (pushFriendApply(target, p.id)) world.save();
    ctx.send(371, { ...(blankResp(371) ?? {}), id, type: 1, info }, 0, uuid);
    // S2C_372：被加的一方在线时收到申请人的真实资料（handleNoticeAddFriend 建待处理条目）。
    for (const c of liveCtxs) {
      if (c.player?.id !== id) continue;
      c.send(372, ssFriendApplyOf(p), 0, 0);
    }
    ctx.log('FRIEND ADD ' + id + ' pending');
  },
  // 373 删好友/移出黑名单 {strValue:id,intValue:1 好友 / 0 黑名单} → IntStrMsg
  373: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '').trim();
    if (!id) return ctx.send(373, null, -1, uuid);
    const bucket = Number(d?.intValue) === 0 ? 0 : 1;
    let removed = false;
    if (bucket === 0) {
      const list = blacklistIds(p);
      const i = list.indexOf(id);
      if (i >= 0) { list.splice(i, 1); p.blacklist = list; removed = true; }
    } else {
      const list = friendIds(p);
      const i = list.indexOf(id);
      if (i >= 0) { list.splice(i, 1); p.friends = list; removed = true; }
    }
    if (removed) world.save();
    ctx.send(373, { intValue: bucket, strValue: id }, 0, uuid);
    // S2C_354 让客户端清掉该好友的全部聊天行（按 senderId 过滤）；只有真删掉才发。
    if (removed && bucket === 1) ctx.send(354, ssChatDelete(id), 0, 0);
    ctx.log('FRIEND DEL ' + id + ' bucket=' + bucket + ' removed=' + removed);
  },
  // 374 移出黑名单：两套协议表都没有 C2S_374 请求类型，客户端实际发 C2S_373 intValue=0；
  // 因此这里只留字面量回 -1，不伪造成功（S2C_374 仅存在于消息枚举里）。
  374: (_d, ctx, uuid) => ctx.send(374, null, -1, uuid),
  // 375 处理申请 {strs:[id...], id:1 同意 / 2 拒绝} → HaoYouDealResp{type:1 已成为好友}
  // 第 224 轮：客户端 onAgreeBtnClick/onRejecBtnClick 是批量发（curList 全塞进 strs），旧实现只读 strs[0]，
  // 其余行永久卡在 friendApplyMap（reqFriendList 只 set 不 clear，刷新不自愈，红点不灭）。
  // 现在按去重后的每个 id 各回一帧；只有台账里真有该申请才建好友，其余回 code=0+type=0 让客户端删行
  // （客户端只在 code==0 时 delete，type 0 不会进 MyFriend），顺带堵住「任意 id 发 375 强制加好友」。
  375: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const raw = Array.isArray(d?.strs) ? d.strs : [];
    const ids = [...new Set(raw.map((x: unknown) => String(x ?? '').trim()))]
      .filter((id: string) => id && id !== p.id);
    if (!ids.length) return ctx.send(375, null, -1, uuid);
    const act = Number(d?.id ?? 1);
    const online = onlineIds();
    let dirty = false;
    for (const id of ids) {
      const who = world.byId(id);
      const hadPending = takeFriendApply(p, id);
      if (hadPending) dirty = true;
      if (act !== 1 || !who || !hadPending) {
        ctx.send(375, { ...(blankResp(375) ?? {}), id, type: 0 }, 0, uuid);
        ctx.log(`FRIEND DEAL ${id} skip act=${act} pending=${hadPending ? 1 : 0} who=${who ? 1 : 0}`);
        continue;
      }
      // 双向写入：申请人重启后 377 也能立刻看到，不依赖 372 的内存待处理表。
      const mine = friendIds(p);
      if (!mine.includes(id)) mine.push(id);
      p.friends = mine;
      const theirs = friendIds(who);
      if (!theirs.includes(p.id)) theirs.push(p.id);
      who.friends = theirs;
      dirty = true;
      ctx.send(375, {
        ...(blankResp(375) ?? {}),
        ...friendPayloadOf(who, online),
        id: who.id,
        sex: who.sex ?? 0,
        vip: 0,
        type: 1,
      }, 0, uuid);
      // 376 通知申请人：同意方是 p，客户端 handleReplyAddFriendData2 会把 p 加进 MyFriend。
      for (const c of liveCtxs) {
        if (c.player?.id !== id) continue;
        c.send(376, {
          ...(blankResp(376) ?? {}),
          ...friendPayloadOf(p, online),
          id: p.id,
          sex: p.sex ?? 0,
          vip: 0,
          type: 1,
        }, 0, 0);
      }
      ctx.log('FRIEND DEAL ' + id + ' accept');
    }
    if (dirty) world.save();
  },
  // 376 对方同意（服务端推送）→ 没有客户端 C2S 发送点；保留字面量，回 code=-1 不伪造
  376: (_d, ctx, uuid) => ctx.send(376, null, -1, uuid),
  // 380 上下线通知 → 没有客户端 C2S 发送点；保留字面量，回 code=-1 不伪造
  380: (_d, ctx, uuid) => ctx.send(380, null, -1, uuid),
  // ---- 189 Batch-B2：查找/排行三号（客户端真实发送点 + 真实消费者，见 server/src/lookup.ts 头注释）----
  // 355 私聊对象定位 ChatTargetDlg → Str2Msg{strValue:玩家 id, strValue2:serverId}；找不到回 code=-1（客户端不 emit 目标）
  355: (d, ctx, uuid) => {
    const r = lkChatTarget(lookupRows(), String(d?.str ?? ''));
    if (!r.ok) return ackCode(ctx, 355, -1, uuid);
    ctx.send(355, r.body, 0, uuid);
  },
  // 378 查找好友 FriendView → SearchHaoYouResp{list,type:1}；空结果不报错（客户端 setData([]) + emptyTips）
  378: (d, ctx, uuid) => {
    ctx.send(378, lkSearchFriends(lookupRows(), String(d?.strValue ?? '')), 0, uuid);
  },
  // 391 排行榜 RankManager → RankResp{vocation,myRank,rankPlayer}
  // 客户端 RankDlgUI.refreshView 直接读 e.rankPlayer.length（不判空），空 repeated 会被 defaults:false 解成
  // undefined → 崩。所以没有可比行时只回空 ack，让客户端停在上一次的榜单。
  391: (d, ctx, uuid) => {
    const me = String(ctx.player?.id ?? '');
    const body = lkRank(Number(d?.it ?? 1) || 1, lookupRows().map((r) => ({ ...r, isSelf: String(r.id) === me })));
    if (!body.rankPlayer.length) return ctx.ack(391, uuid);
    ctx.send(391, body, 0, uuid);
  },

  // ---- 拍卖行：163 浏览 / 171 单件 / 164 上架 / 166 我的出售 / 161 下架 / 162 购买 / 169 记录 / 170 建议价 ----
  163: (d, ctx, uuid) => ctx.send(163, auctionPage(ctx, d), 0, uuid),
  171: (d, ctx, uuid) => ctx.send(171, auctionPage(ctx, d), 0, uuid),
  166: (d, ctx, uuid) => ctx.send(166, auctionMine(ctx), 0, uuid),
  169: (d, ctx, uuid) => ctx.send(169, { recordsList: [] }, 0, uuid),
  170: (d, ctx, uuid) => ctx.send(170, { moneyPrice: 1000, goldPrice: 100, GSdate: 0 }, 0, uuid),
  164: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    // AuctionShelvesReq：itemX/itemY 是背包格子坐标，itemName 是名字（客户端填的）
    const x = Number(d?.itemX ?? 0);
    const y = Number(d?.itemY ?? 0);
    const uuidStr = String(d?.id ?? '');
    const rec = p.items.find((it) => it.uuid === uuidStr)
      ?? p.items.find((it) => (it.bag ?? 0) === x && (it.slot ?? 0) === y);
    if (!rec) return ctx.send(20, { errorNum: -1, param: ['物品不存在'] }, 0, uuid);
    const count = Math.min(Math.max(1, Number(d?.count ?? 1)), rec.count);
    const price = Math.max(1, Number(d?.ykPrice ?? 1));
    const listing: Listing = {
      id: `au-${p.id}-${Date.now().toString(36)}`,
      sellerId: p.id,
      tempId: rec.tempId,
      count,
      price,
      currency: Number(d?.type ?? 0) === 1 ? 1 : 0,
      date: Date.now(),
    };
    rec.count -= count;
    const delList = rec.count <= 0 ? [{ tempId: rec.tempId, uuid: rec.uuid, count: 0, currIndexX: rec.bag ?? 0, currIndexY: rec.slot ?? 0 }] : [];
    if (rec.count <= 0) p.items = p.items.filter((it) => it.uuid !== rec.uuid);
    auctionAll().push(listing);
    p.auctions = [...(p.auctions ?? []), listing.id];
    world.save();
    if (delList.length) ctx.send(10, { addList: [], delList, uptList: [], operate: 1 }, 0, 0);
    ctx.log(`AUCTION SHELF ${rec.tempId} x${count} price=${price} currency=${listing.currency}`);
    ctx.send(164, auctionMine(ctx), 0, uuid);
    broadcastAuction(ctx);
  },
  161: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const list = auctionAll();
    const idx = list.findIndex((l) => l.id === id);
    if (p && idx >= 0) {
      const l = list[idx];
      list.splice(idx, 1);
      p.auctions = (p.auctions ?? []).filter((x) => x !== id);
      addItemToBag(ctx, l.tempId, l.count);
      world.save();
      ctx.log(`AUCTION DOWN ${l.tempId} x${l.count}`);
      // 只在状态真的变了才扇出：无效下架（id 不存在）不应误推给其他连接
      broadcastAuction(ctx);
    }
    ctx.send(161, auctionMine(ctx), 0, uuid);
  },
  162: (d, ctx, uuid) => {
    // AuctionBuyReq{str:挂牌id, price, ly}：没有配对响应，客户端靠 S2C_10 与重拉列表刷新
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const list = auctionAll();
    const idx = list.findIndex((l) => l.id === id);
    if (idx < 0) return ctx.send(20, { errorNum: -1, param: ['该商品已售出'] }, 0, uuid);
    const l = list[idx];
    const cost = l.price * l.count;
    const purse = l.currency === 1 ? 'gold' : 'money';
    const have = Number((p as any)[purse] ?? 0);
    if (have < cost) return ctx.send(20, { errorNum: -1, param: ['货币不足'] }, 0, uuid);
    (p as any)[purse] = have - cost;
    list.splice(idx, 1);
    addItemToBag(ctx, l.tempId, l.count);
    world.save();
    ctx.log(`AUCTION BUY ${l.tempId} x${l.count} cost=${cost}${purse}`);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), { money: p.money, gold: p.gold, equipLv: 0 }));
    ctx.send(163, auctionPage(ctx, {}), 0, 0);
    broadcastAuction(ctx);
  },

  // ---- 春节活动余项：743 NewYearInfo / 746 NianShouInfo（客户端登录即发，无请求体）----
  // 743 是 SpringExchangeDlg 的面板（SpringExchangeData 51 行）：huodongdata[{intValue=已买次数, strValue=行 id}]
  // 必须逐行覆盖，缺一行客户端就少一行货；ydcount=今日已兑换件数、ydAllcount=背包里 I0120058 的余额。
  // 672 是新年版 NewYearDuiHuanView 的独立面板（nyPanelPayload → NewYearDuiHuanData 12 行），两条互不干扰。
  743: (_d, ctx, uuid) => {
    const p = ctx.player;
    ctx.send(743, p ? sfNewYearInfo(p) : { huodongdata: [], ydcount: 0, ydAllcount: 0 }, 0, uuid);
  },
  746: (d, ctx, uuid) => {
    // 第 228 轮：donate 不再是硬编码 0，读 748 真扣真发写下的 p.spring.nianDonate（0..100 百分比）。
    // nianshouHp 仍是 100：本仓库没有年兽血量/击杀事件源（746 的 enterCount 同理无台账）。
    const p = ctx.player;
    const donate = Math.max(0, Math.min(100, Number(p?.spring?.nianDonate ?? 0) || 0));
    ctx.send(746, {
      ranklist: { arenaRankPlayer: [], myRank: 0, myScore: 0 },
      myRank: 0,
      timeType: 0,
      time: 0,
      nianshouHp: 100,
      donate,
      enterCount: 0,
    }, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B3a：春节余项 744 兑换 / 756 礼物三页 / 757 礼物清单 / 761 传家宝 ----
  // 全部语义在 server/src/springfest.ts（纯逻辑，探针 tools/check-springfest.mjs 84 条断言）。
  // 744 两表都没有 resp 类型 ⇒ 只能 ack；756/757/761 只有 HOT 表有类型 ⇒ isHot() 分流。
  744: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 744, -1, uuid);
    const id = String(d?.strValue ?? '');
    const cur = sfExchangeCurrency();
    const snap = springBag0Snapshot(p, cur);
    const r = sfExchangeApply(p, id, d?.intValue);
    if (!r.ok) {
      ctx.log('SPRING 744 fail id=' + id + ' n=' + String(d?.intValue ?? '') + ' reason=' + (r.reason ?? '?') + ' day=' + (p.spring?.dayCount ?? 0));
      return ackCode(ctx, 744, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    springPushBag0Spend(ctx, cur, snap);
    world.save();
    ctx.log('SPRING 744 ok id=' + id + ' n=' + r.count + ' cost=' + (r.cost?.count ?? 0) + ' remain=' + r.remain + ' day=' + (p.spring?.dayCount ?? 0) + ' got=' + (got.join(',') || '-'));
    ackCode(ctx, 744, 0, uuid);
  },
  // 756 领取礼物三页的档：客户端用 T.sendMsg 发（无回调、不读响应），刷新只认 S2C_755 单行回推。
  // intValue 是客户端算的 whetherCirculate?1:0（只用于客户端自己分页），服务端以 strValue=行 id 为准。
  756: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(756, uuid);
    const id = String(d?.strValue ?? '');
    if (!isHot()) return ctx.ack(756, uuid);
    const r = sfGiftClaim756(p, id);
    if (!r.ok) {
      ctx.log('SPRING 756 fail id=' + id + ' reason=' + (r.reason ?? '?') + ' recharge=' + String(sfRechargeOf(p) ?? 'unwired'));
      return ctx.send(756, { intValue: 0, strValue: id }, -1, uuid);
    }
    const got = springGrantAwards(ctx, r.grants ?? []);
    world.save();
    if (r.view) ctx.push(755, sfAccepttask(r.view), 0, 0);
    ctx.log('SPRING 756 ok id=' + id + ' times=' + r.times + ' got=' + (got.join(',') || '-'));
    ctx.send(756, { intValue: 1, strValue: id }, 0, uuid);
  },
  // 757 礼物三页全量：无 req 类型（客户端发的 {it:type} 到不了这里，decodeReq 恒 null）。
  // 结构照发（16 行、每行 list[0] 必填），充值流水未接时 status 恒 1 并打一条日志说明现状。
  757: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 757, -1, uuid);
    if (!isHot()) return ackCode(ctx, 757, 0, uuid);
    const r = sfQuestList757(p);
    ctx.send(757, { robotTask: r.robotTask }, 0, uuid);
    if (r.needsState) ctx.log('SPRING 757 needsState: p.spring.recharge 未接（本仓库无充值流水）→ 一次性 15 档 status 恒 1');
  },
  // 761 传家宝解锁/升级：req IdMsg{str=place}、resp IntStrMsg{intValue=等级, strValue=place}。
  // 客户端 code==0 才写 chuanJiaBaoData[place]=intValue，所以只能回真实落库等级。
  761: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 761, -1, uuid);
    const place = String(d?.str ?? '');
    if (!isHot()) return ackCode(ctx, 761, 0, uuid);
    const curLv = p.spring?.cjb?.[place] ?? 0;
    const cost = sfCjbCostOf(place, curLv + 1);
    const snap = cost ? springBag0Snapshot(p, cost.tempId) : [];
    const r = sfCjbUnlock(p, place);
    if (!r.ok) {
      ctx.log('SPRING 761 fail place=' + place + ' reason=' + (r.reason ?? '?') + ' lv=' + String(r.lv ?? curLv));
      return ctx.send(761, sfCjbResp(place, r.lv ?? curLv), -1, uuid);
    }
    if (r.cost) springPushBag0Spend(ctx, r.cost.tempId, snap);
    world.save();
    ctx.log('SPRING 761 ok place=' + place + ' lv=' + r.lv + ' cost=' + (r.cost ? r.cost.tempId + 'x' + r.cost.count : 'free'));
    ctx.send(761, sfCjbResp(place, Number(r.lv ?? 0)), 0, uuid);
  },
  // 54 强化连锁升阶：OLD C2S IntMsg{it} → S2C Int2Msg{it1,it2}；
  // HOT 1.0.482 C2S/S2C 均为 StrengSuitInfo{type,verNum,playerId,level}。
  // QiangHuaLianSuoDlg.onUpJie 回调用 t.level 作阶数，并原样带 t.type/verNum/playerId
  // 回查 strengthenMap；level 取服务端真实 state（该维度 10 部位最小等级），不伪造官方数值。
  //
  // r322 Stage 1（D5，P0-4）：改前是「10 个部位各 +1、**不扣任何费用**、回包 level = 最小等级」——
  //   ① 只覆盖 10 个部位（客户端面板是 16 部位，6 个部位永远练不上去）；
  //   ② 白送：`StrenExpendLvData` 的绑金与部位材料一分不扣，等于无限免费强化；
  //   ③ 回包 level 不是「阶」而是最小等级，`QiangHuaLianSuoDlg` 拿它去比 `StrenTaoZhuangData.suitLv` 永远对不上。
  // 现口径：**逐阶推进 + 全 16 部位逐级真扣费**，只推到下一个阶阈值（`StrenTaoZhuangData.strengLv`），
  // 回包 level = 真实 suitLv（`suitLvOf`，取 16 部位最低级判阶，inferred）。钱/材料不够就停在当前阶，不白送。
  54: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // C2S 54：OLD 表是 IntMsg{it}，HOT 表 1.0.482 换成 StrengSuitInfo{type,verNum,playerId,level}，
    // 维度在 type 里（此前只读 it，热更客户端点任何维度都回落成 2）。
    const weidu = Number(d?.it ?? d?.type ?? 2);
    p.strengLvs = p.strengLvs ?? {};
    const lvOf = (part: number) => p.strengLvs?.[`${weidu}:${part}`] ?? 0;
    const minLv = () => {
      let m = Infinity;
      for (let i = 0; i < STREN_PARTS; i++) m = Math.min(m, lvOf(i));
      return Number.isFinite(m) ? m : 0;
    };
    const target = nextSuitThreshold(p.strengLvs, weidu) ?? MAX_STREN_LV;
    let goldSpent = 0;
    let steps = 0;
    let stop = '';
    // 一级一级地推：**同一级的所有部位全付得起才一起升**（避免出现半级台阶、也避免阶判定被单个部位卡住）
    while (minLv() < target) {
      const cur = minLv();
      if (cur >= MAX_STREN_LV) { stop = '强化已满级'; break; }
      const row = costOf(weidu, cur);
      if (!row) { stop = '强化已满级'; break; }
      if (row.needLv > p.lv) { stop = `需要等级 ${row.needLv}`; break; }
      const todo = [];
      for (let part = 0; part < STREN_PARTS; part++) if (lvOf(part) === cur) todo.push(part);
      // 预检：金币与 16 部位材料是否都够（不够就整级不动，绝不半扣）
      let goldNeed = 0;
      const mats = new Map<string, number>();
      for (const part of todo) {
        goldNeed += row.gold;
        const need = row.parts[part];
        if (need) mats.set(need.tempId, (mats.get(need.tempId) ?? 0) + need.count);
      }
      if (goldNeed > p.money) { stop = '绑金不足'; break; }
      let short = '';
      for (const [tempId, count] of mats) {
        if (countItem(p, tempId) < count) { short = `${tempId} x${count}`; break; }
      }
      if (short) { stop = `材料不足（需要 ${short}）`; break; }
      p.money -= goldNeed;
      goldSpent += goldNeed;
      for (const [tempId, count] of mats) { consumeItems(p, [{ tempId, count }]); pushItemStock(ctx, p, tempId); }
      for (const part of todo) p.strengLvs[`${weidu}:${part}`] = cur + 1;
      steps += 1;
    }
    const level = suitLvOf(p.strengLvs, weidu);
    world.save();
    ctx.log(`STRENGTH LINK weidu=${weidu} min=${minLv()} target=${target} steps=${steps} gold=${goldSpent} suitLv=${level}${stop ? ' stop=' + stop : ''}`);
    if (isHot()) {
      ctx.send(54, {
        type: Number(d?.type ?? 0),
        verNum: Number(d?.verNum ?? 0),
        playerId: String(d?.playerId ?? ''),
        level,
      }, 0, uuid);
    } else {
      ctx.send(54, { it1: weidu, it2: level }, 0, uuid);
    }
    // P1-3：一件装备都没变（部位等级是玩家状态），但属性/装等/战力必须回推，否则面板停在旧值。
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, equipUseBags(p)),
    }), uuid);
  },
  // ---- 第 164 轮：装备分解 Decompose 族 59 / 60 / 66（铁匠铺 DecomposeDlg / DecomposeGoodsPreDlg）----
  // 59 确认分解（两表都有 req 类型、都无 resp）：删装备 + 入材料，回执走 ack。
  59: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 59, -1, uuid);
    const raw = d && Array.isArray(d.items) ? d.items : [];
    // r322 Stage 1（P0-6）：**分解守卫**。客户端只按「自动分解设置」离线筛一遍，
    // 任意被改包/旧版客户端都能把身上装备、锁着的、镶宝石的、精造过的装备一起发过来；
    // 服务端不挡 = 直接销毁玩家资产（不可恢复）。四类一律跳过（不是整单失败，其余照分解）。
    //   ① 已穿（bag 2/3）；② 上锁（it.lock）；③ 镶过宝石（p.baoshi 台账里出现过该 uuid）；
    //   ④ 精造/升星过（stone>0 或 star>0，或 forgeAttr 与默认不同）。
    const gemLedger = JSON.stringify(p.baoshi ?? {});
    const guarded: string[] = [];
    const uuids = raw.map((x) => String(x)).filter((id) => {
      const it = p.items.find((y) => y.uuid === id);
      if (!it) return false;
      const why = decGuardReason(it, gemLedger);
      if (why) { guarded.push(id + ':' + why); return false; }
      return true;
    });
    const r = decCommit(p.items, uuids);
    if (!r.ok) return ackCode(ctx, 59, -1, uuid);
    // r322 Stage 1（P0-6）：回包补 delList —— 改前只 ack，客户端的分解列表靠本地删，
    // 重开面板时又会从 S2C_4 的背包快照里把已分解的格子画回来（「分解无幽灵格」的根因）。
    const gone = p.items.filter((x) => r.removed.includes(x.uuid));
    p.items = p.items.filter((x) => !r.removed.includes(x.uuid));
    for (const m of r.materials) {
      if (m.strValue.startsWith('I')) pushBag0(ctx, m.strValue, m.intValue);
    }
    world.save();
    ctx.send(10, {
      addList: [],
      delList: gone.map((it) => ({
        tempId: it.tempId, uuid: it.uuid, count: it.count,
        currIndexX: Number(it.bag ?? 0), currIndexY: Number(it.slot ?? 0),
      })),
      uptList: [], operate: 1,
    }, 0, uuid);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, equipUseBags(p)),
    }), uuid);
    ctx.log(`DECOMPOSE 59 items=${r.removed.length} mats=${r.materials.length} guarded=${guarded.length}${guarded.length ? ' (' + guarded.join(',') + ')' : ''}`);
    ackCode(ctx, 59, 0, uuid);
  },
  // 60 自动分解设置（DecomposeSet 原样落档，无 resp）：客户端拿 0 码后把同一对象写回 playerData.decomposeSetData。
  60: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 60, -1, uuid);
    const q = d && Array.isArray(d.qualityInfo) ? d.qualityInfo : [];
    p.decomposeSet = {
      qualityInfo: q.map((x) => ({ it1: Number(x?.it1 ?? 0) || 0, it2: Number(x?.it2 ?? 0) || 0, it3: Number(x?.it3 ?? 0) || 0 })),
      isHigtScore: Number(d?.isHigtScore ?? 0) || 0,
      isBind: Number(d?.isBind ?? 0) || 0,
      isUnlockedHuanhuaEquip: Number(d?.isUnlockedHuanhuaEquip ?? 0) || 0,
      isMonengEquip: Number(d?.isMonengEquip ?? 0) || 0,
    };
    // 第 165 轮：保存后按协议回推 S2C_65 DecomposeSet（客户端 NetClient 会写入 playerData.decomposeSetData）；
    // DecomposeDlg.initAutoSet 对 qualityInfo 裸下标 [0..3]，所以必须恰好 4 行。旧表无 isMonengEquip 字段。
    while (p.decomposeSet.qualityInfo.length < 4) p.decomposeSet.qualityInfo.push({ it1: 0, it2: 0, it3: 0 });
    p.decomposeSet.qualityInfo.length = 4;
    world.save();
    const ds = p.decomposeSet;
    const body65: Record<string, unknown> = {
      qualityInfo: ds.qualityInfo.map((x) => ({ it1: x.it1, it2: x.it2, it3: x.it3 })),
      isHigtScore: ds.isHigtScore, isBind: ds.isBind, isUnlockedHuanhuaEquip: ds.isUnlockedHuanhuaEquip,
    };
    if (isHot()) body65.isMonengEquip = ds.isMonengEquip;
    ctx.push(65, body65, 0, 0);
    ctx.log(`DECOMPOSE 60 set quality=${ds.qualityInfo.length}`);
    ackCode(ctx, 60, 0, uuid);
  },
  // 66 分解材料预览（仅热更表有 resp=IntStrMsgList；旧表无 req/resp，客户端不发）：list 至少 1 行，空则 -1。
  66: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(66, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 66, -1, uuid);
    const raw = d && Array.isArray(d.items) ? d.items : [];
    const tempIds: string[] = [];
    for (const x of raw) {
      const it = p.items.find((y) => y.uuid === String(x));
      if (it) tempIds.push(it.tempId);
    }
    const list = decAggregate(tempIds);
    if (list.length === 0) return ackCode(ctx, 66, -1, uuid);
    ctx.send(66, { list, hdEndTime: '' }, 0, uuid);
    ctx.log(`DECOMPOSE 66 preview items=${tempIds.length} mats=${list.length}`);
  },
  // ---- 第 165 轮：铁匠铺 精造 61 / 精造重置 69 / 重铸 67 / 突魄 68 ----
  // 61 精造：type=0 扣费并重掷（结果存 pendingForge），type=1 才算落库（客户端不发属性，只能靠服务端缓存）。
  // 两表都有 ForgeReq/ForgeResp，所以不 gate isHot。
  61: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 61, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.equipUUID ?? ''));
    if (!it) return ackCode(ctx, 61, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 61, -1, uuid);
    const type = Number(d?.type ?? 0) || 0;
    const locks = Array.isArray(d?.lockIndex)
      ? (d!.lockIndex as unknown[]).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0)
      : [];
    const stored = it.forgeAttr && it.forgeAttr.length ? it.forgeAttr : fgDefaultForge(it.tempId, it.uuid);
    if (type === 1) {
      const committed = it.pendingForge && it.pendingForge.length ? it.pendingForge : stored;
      it.forgeAttr = committed.map((a) => ({ attrName: a.attrName, attrParam: a.attrParam, quality: a.quality }));
      it.forgeScore = fgScoreOf(it.forgeAttr, it.tempId);
      delete it.pendingForge;
      // r318 Stage 2a：TH013（完成 3 次装备精造）—— **只挂 type=1 落库分支**。
      //   type=0 是「扣费重掷」，结果只进 pendingForge，玩家可以重掷 N 次再落库一次，
      //   挂在重掷上会把次数刷成 N；官服「完成 3 次精造」语义是 3 次真正被采纳的精造。
      dailyPush(ctx, 'forge');
      world.save();
      ctx.send(61, { type: 1, forgeAttr: it.forgeAttr, lucky: it.lucky ?? 0, stone: it.stone ?? 0, equipUUID: it.uuid, score: it.forgeScore }, 0, uuid);
      // r322 Stage 1（P1-3）：落库后回推这一件 + 属性（改前只回 61，背包/面板要等重登才刷新）
      pushForgeEcho(ctx, p, it, uuid);
      ctx.log('FORGE 61 save ' + it.tempId + ' attrs=' + it.forgeAttr.length + ' lucky=' + (it.lucky ?? 0));
      return;
    }
    const plan = fgPlan(cfg, it, locks.length, stored.length);
    if (p.money < plan.moneyNeed) return ackCode(ctx, 61, -1, uuid);
    if (plan.stoneNeed > 0 && countItem(p, plan.stoneItem) < plan.stoneNeed) return ackCode(ctx, 61, -1, uuid);
    p.money -= plan.moneyNeed;
    if (plan.stoneNeed > 0) {
      consumeItems(p, [{ tempId: plan.stoneItem, count: plan.stoneNeed }]);
      pushItemStock(ctx, p, plan.stoneItem);
    }
    const roll = fgRoll(it, cfg, locks, stored);
    it.pendingForge = roll.attrs;
    it.lucky = roll.lucky;
    it.stone = (it.stone ?? 0) + plan.stoneNeed;
    world.save();
    ctx.send(61, { type: 0, forgeAttr: roll.attrs, lucky: roll.lucky, stone: it.stone, equipUUID: it.uuid, score: roll.score }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('FORGE 61 roll ' + it.tempId + ' locks=' + locks.length + ' money=' + plan.moneyNeed + ' stone=' + plan.stoneNeed + ' lucky=' + roll.lucky + (roll.hitLucky ? ' HIT' : ''));
  },
  // 69 精造重置：清空精造并回初始 4 条，消耗档位对应的重塑之锤（品质 3/4/5）。仅热更表有该号。
  69: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(69, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 69, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.str ?? ''));
    if (!it) return ackCode(ctx, 69, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 69, -1, uuid);
    if ((it.stone ?? 0) <= 0 || cfg.quality <= 2) return ackCode(ctx, 69, -1, uuid);
    const cost = fgResetCost(cfg.quality, fgItemLv(it, cfg));
    if (!cost) return ackCode(ctx, 69, -1, uuid);
    if (countItem(p, cost.tempId) < cost.count) return ackCode(ctx, 69, -1, uuid);
    consumeItems(p, [{ tempId: cost.tempId, count: cost.count }]);
    pushItemStock(ctx, p, cost.tempId);
    it.forgeAttr = fgDefaultForge(it.tempId, it.uuid);
    it.forgeScore = fgScoreOf(it.forgeAttr, it.tempId);
    it.lucky = 0;
    it.stone = 0;
    delete it.pendingForge;
    world.save();
    ctx.send(69, { type: 0, forgeAttr: it.forgeAttr, score: it.forgeScore, lucky: 0, stone: 0, equipUUID: it.uuid }, 0, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('FORGE 69 reset ' + it.tempId + ' cost=' + cost.tempId + 'x' + cost.count);
  },
  // 67 重铸：type=0 扣费重掷（存 pendingAppAttr 并回次数），type=1 落库。仅热更表有 ReforgeReq/ReforgeResp。
  67: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(67, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 67, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.equipUUID ?? ''));
    if (!it) return ackCode(ctx, 67, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 67, -1, uuid);
    // 客户端门槛是 quality>=3 && random==1 && refineJieji<=0，但 EquipsData 里 random=1 的行 appAttr 全空，
    // 固定属性装备反而带 appAttr_0..2；重铸本来就是重掷附加属性，所以按「有可重掷的 appAttr 行」放行。
    if (cfg.quality < 3 || (it.refineJieji ?? 0) > 0) return ackCode(ctx, 67, -1, uuid);
    const prev = it.appAttr && it.appAttr.length ? it.appAttr : cfg.appAttr;
    if (!prev.length) return ackCode(ctx, 67, -1, uuid);
    const type = Number(d?.type ?? 0) || 0;
    if (type === 1) {
      const committed = it.pendingAppAttr && it.pendingAppAttr.length ? it.pendingAppAttr : prev;
      it.appAttr = committed.map((a) => ({ strValue: a.strValue, strValue2: a.strValue2 }));
      delete it.pendingAppAttr;
      world.save();
      ctx.send(67, { type: 1, appAttr: it.appAttr, count: it.reForgeCount ?? 0, equipUUID: it.uuid }, 0, uuid);
      pushForgeEcho(ctx, p, it, uuid);
      ctx.log('REFORGE 67 save ' + it.tempId + ' count=' + (it.reForgeCount ?? 0));
      return;
    }
    const count = it.reForgeCount ?? 0;
    const row = fgChongZhuCost(cfg.quality, count);
    if (!row) return ackCode(ctx, 67, -1, uuid);
    if (count >= row.max) return ackCode(ctx, 67, -1, uuid);
    const multiples = cfg.mainType === 1 || cfg.mainType === 5 ? 2 : 1;
    const moneyNeed = row.money * multiples;
    const itemNeed = row.item.count * multiples;
    if (p.money < moneyNeed) return ackCode(ctx, 67, -1, uuid);
    if (itemNeed > 0 && row.item.tempId && countItem(p, row.item.tempId) < itemNeed) return ackCode(ctx, 67, -1, uuid);
    p.money -= moneyNeed;
    if (itemNeed > 0 && row.item.tempId) {
      consumeItems(p, [{ tempId: row.item.tempId, count: itemNeed }]);
      pushItemStock(ctx, p, row.item.tempId);
    }
    const rolled = fgReforgeRoll(prev);
    it.pendingAppAttr = rolled;
    it.reForgeCount = count + 1;
    world.save();
    ctx.send(67, { type: 0, appAttr: rolled, count: it.reForgeCount, equipUUID: it.uuid }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('REFORGE 67 roll ' + it.tempId + ' count=' + it.reForgeCount + ' money=' + moneyNeed + ' item=' + row.item.tempId + 'x' + itemNeed);
  },
  // 68 突魄：0 预览 / 1 真突魄。客户端 updateNextBaseAttrs 是裸下标读 itemInfo.mainAttr，
  // 而 itemInfoOf 的 mainAttr 来自 EquipsData 配置，故这里只回空数组（安全版），只把等级推上去。
  68: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(68, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 68, -1, uuid);
    const it = p.items.find((x) => x.uuid === String(d?.strValue ?? ''));
    if (!it) return ackCode(ctx, 68, -1, uuid);
    const cfg = getEquip(it.tempId);
    if (!cfg) return ackCode(ctx, 68, -1, uuid);
    const cur = it.leapEquipLv ?? 0;
    const max = fgLeapMax(cfg);
    const type = Number(d?.intValue ?? 0) || 0;
    // r322 Stage 1（P1-2）：**预览给真值**。改前 mainAttr/appAttr/specificAttr 一律回空数组
    // （理由是「客户端 updateNextBaseAttrs 裸下标读 mainAttr，空数组会崩」），但空数组同样让面板显示
    // 「突魄后无变化」，而客户端本来就只按行渲染。这里回**这件装备实例的真实属性**（实例 → 存档 → 配表），
    // 至少「当前→下一级」面板不会骗人。
    // ⚠ 诚实边界：没有 `EquipsTuPoData`（逐级突魄加成表，仓库只有 `EquipsTuPoCostData` 花费表），
    // 因此下一级属性无法真算，这里回的是当前实例值（**inferred**），不编造增量。
    const realAttrs = () => ({
      mainAttr: (it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : (cfg.mainAttr ?? [])))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
      specificAttr: (it.random?.specificAttr?.length ? it.random.specificAttr : (cfg.specificAttr ?? []))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
      appAttr: (it.appAttr?.length ? it.appAttr : (it.random?.appAttr?.length ? it.random.appAttr : (cfg.appAttr ?? [])))
        .map((a) => ({ strValue: String(a.strValue ?? ''), strValue2: String(a.strValue2 ?? '') })),
    });
    if (max <= 0 || cur >= max) {
      ctx.send(68, { ...realAttrs(), leapEquipLv: cur, isMaxLv: 1 }, 0, uuid);
      ctx.log('LEAP 68 max ' + it.tempId + ' cur=' + cur + ' max=' + max);
      return;
    }
    if (type === 0) {
      ctx.send(68, { ...realAttrs(), leapEquipLv: cur + 1, isMaxLv: 0 }, 0, uuid);
      ctx.log('LEAP 68 preview ' + it.tempId + ' -> ' + (cur + 1));
      return;
    }
    const cost = fgLeapCost(fgItemLv(it, cfg));
    if (!cost) return ackCode(ctx, 68, -1, uuid);
    if (p.money < cost.money) return ackCode(ctx, 68, -1, uuid);
    if (cost.item.count > 0 && countItem(p, cost.item.tempId) < cost.item.count) return ackCode(ctx, 68, -1, uuid);
    p.money -= cost.money;
    if (cost.item.count > 0) {
      consumeItems(p, [{ tempId: cost.item.tempId, count: cost.item.count }]);
      pushItemStock(ctx, p, cost.item.tempId);
    }
    it.leapEquipLv = cur + 1;
    world.save();
    ctx.send(68, { ...realAttrs(), leapEquipLv: it.leapEquipLv, isMaxLv: it.leapEquipLv >= max ? 1 : 0 }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    pushForgeEcho(ctx, p, it, uuid);
    ctx.log('LEAP 68 up ' + it.tempId + ' -> ' + it.leapEquipLv + ' money=' + cost.money + ' item=' + cost.item.tempId + 'x' + cost.item.count);
  },
  // ---- 63 装备升级 / 64 装备洗练（铁匠铺 EquipUpgradeDlg）----
  63: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return ctx.send(20, { errorNum: -1, param: ['未找到装备'] }, 0, uuid);
    const next = (target.upLv ?? 0) + 1;
    const row = upgradeRow(next);
    if (!row) return ctx.send(20, { errorNum: -1, param: ['已达最高强化等级'] }, 0, uuid);
    if (p.money < row.costMoney) return ctx.send(20, { errorNum: -1, param: ['金币不足'] }, 0, uuid);
    p.money -= row.costMoney;
    target.upLv = next;
    world.save();
    ctx.log(`EQUIP UPGRADE ${target.tempId} -> +${next} cost=${row.costMoney}`);
    ctx.send(63, { mainAttr: [], specificAttr: [], spirit: row.costSpirit, jieji: 1, equipUUID: target.uuid, upgradeEquipLv: next }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
  },
  64: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return;
    ctx.send(64, { appAttr: [], jieji: 1, equipUUID: target.uuid, refine: [] }, 0, uuid);
  },
  // ---- 第 178 轮：装备升星 71 / 符文属性统计 990 / 集结远征开放态 1461（三个号旧表都没有）----
  // 71：IntStrMsg{strValue:uuid} -> Int2Msg{it1:星, it2:进度}；成本取 EquipsStarUpData 当前 (星,进度) 行。
  71: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 71, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 71, -1, uuid);
    const target = p.items.find((it) => it.uuid === String(d?.strValue ?? ''));
    if (!target) return ctx.send(71, null, -1, uuid);
    const cur = { star: target.star ?? 0, progress: target.starProgress ?? 0 };
    if (cur.star >= STAR_MAX) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    const weapon = getEquip(target.tempId)?.mainType === 1;
    const cost = starCostOf(cur.star, cur.progress, weapon);
    if (!cost) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    if (p.money < cost.money) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    if (cost.count > 0 && countItem(p, cost.item) < cost.count) return ctx.send(71, { it1: cur.star, it2: cur.progress }, -1, uuid);
    p.money -= cost.money;
    if (cost.count > 0) {
      consumeItems(p, [{ tempId: cost.item, count: cost.count }]);
      pushItemStock(ctx, p, cost.item);
    }
    const nx = starNext(cur.star, cur.progress);
    target.star = Math.min(nx.star, STAR_MAX);
    target.starProgress = nx.progress;
    world.save();
    ctx.send(71, { it1: target.star, it2: target.starProgress }, 0, uuid);
    pushMoneyAll(ctx, p, uuid);
    ctx.log('EQUIP STAR ' + target.tempId + ' -> ' + target.star + '-' + target.starProgress + ' money=' + cost.money + ' item=' + cost.item + 'x' + cost.count);
  },
  // 990：无包体 -> AttrStatisticsResp（符文页打开的属性统计）
  990: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 990, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 990, -1, uuid);
    const body = attrStatPayload(p);
    ctx.send(990, body, 0, uuid);
    ctx.log('ATTRSTAT 990 attrs=' + body.attrs.length);
  },
  // 1461：无包体 -> IntStrMsg{intValue:1 开启/0 关闭, strValue:结束时间戳秒}
  1461: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1461, 0, uuid);
    const body = jhzPayload();
    ctx.send(1461, body, 0, uuid);
    ctx.log('JIHZ 1461 open=' + body.intValue + ' end=' + body.strValue);
  },
  // ---- 461 自动进食道具选择：第 220 轮真实化（落库，重登不丢）----
  461: (d, ctx, uuid) => {
    // 合法候选来自 ShopData type=4 的普通商城行（buylv 第一段 0 = SHANGCHENG_NOMAL，
    // 第二段 = needLv），与客户端 ZiDongJinShiBtnView.autoSetFood() 的筛选口径一致。
    // 选中 id 必须落库，否则重登时 S2C_4 写死 I0050001 会把选择打回默认
    // （第 218 轮 62 同形态假完成）。非法值仍回零值非空帧（addEvent 回调读 e.str）但 code=-1。
    const want = String(d?.str ?? '');
    const p = ctx.player;
    const legal = want && p && [...allShop().values()].some((r) => {
      if (r.type !== 4) return false;
      const seg = String(r.raw[12] ?? '').split(',');
      return Number(seg[0]) === 0 && r.needLv <= (p.lv ?? 1) && r.itemId === want;
    });
    if (!legal) { ctx.send(461, { str: '' }, -1, uuid); return; }
    p.zidongjinshiId = want;
    world.save();
    ctx.send(461, { str: want }, 0, uuid);
    ctx.log('ZIDONGJINSHI 461 set ' + want);
  },
  39: (d, ctx, uuid) => ctx.send(39, { str: String(d?.str ?? '') }, 0, uuid),
  // ---- 第 150 轮：大使馆 DaShiGuan 481/482/483（481 双表、482/483 仅 HOT）----
  481: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 481, -1, uuid);
    const r = dgUpgrade(p, d);
    // r318 Stage 2a：TH011（大使馆处升级 1 次名望）。
    // inferred：条件是 F_EmbassyTypeVer（pars=1,2,1），官服样本里没有这条日常的进度轨迹，
    //   这里按「本人 481 升级成功 = 1 次」计；483（带 playerId，帮他人/英雄升级）不计。
    //   若将来对拍发现官方按 (type,ver) 分档计数，只改这一处判据。
    if (r.ok) dailyPush(ctx, 'embassy');
    if (r.ok) world.save();
    // 旧表 DomateReturn 只有 id/lv/domate 三字段，多余键会被 check-proto-compat-full 记 SEND_KEY_DROP_OLD。
    const body = isHot() ? r.payload : { id: r.payload.id, lv: r.payload.lv, domate: r.payload.domate };
    ctx.send(481, body, r.ok ? 0 : -1, uuid);
    ctx.log('DASHIGUAN 481 upgrade id=' + String(d?.id ?? '-') + ' ok=' + (r.ok ? 1 : 0));
  },
  482: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 482, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 482, -1, uuid);
    // r314 Stage 3：请求回包计入登录批去重（官服冷启动 482 恰 1 帧）。
    ctx.loginBatchDone?.add(482);
    if (Number(p.plotDone) !== 2) noteColdStart(ctx, 'lookPlot');
    ctx.send(482, dgMingWangList(p), 0, uuid);
    ctx.log('DASHIGUAN 482 mingwang list');
  },
  483: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 483, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 483, -1, uuid);
    const r = dgUpgrade(p, d);
    if (r.ok) world.save();
    ctx.send(483, r.payload, r.ok ? 0 : -1, uuid);
    ctx.log('DASHIGUAN 483 hero upgrade playerId=' + String(d?.playerId ?? '-') + ' ok=' + (r.ok ? 1 : 0));
  },
  // ---- 493/495 IntStrList：特权限购类列表（给出空列表 + 非空 str 保证编码非空）----
  493: (d, ctx, uuid) => ctx.send(493, { list: [], str: String(d?.it ?? 0) }, 0, uuid),
  // 495 广告数据（AdManager.requestAdData）：两表都没有 req 但都有 resp=IntStrList，
  // 客户端把 list 灌进 adDataMap（strValue=广告位 id、intValue=剩余次数），GuangGaoFuLiView 据此显示「剩余/上限」。
  // 白送口径：剩余次数 = advertData.times − 该玩家已用（server/src/adlw.ts 的 per-id 台账），用完就显示 0。
  495: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(495, { list: [], str: '0' }, 0, uuid);
    const lv = Math.trunc(Number(p.lv) || 1);
    const list = adRowsForLevel(lv).map((r) => ({ intValue: adRemaining(p, r.id), strValue: r.id }));
    ctx.send(495, { list, str: '0' }, 0, uuid);
    ctx.log('AD DATA slots=' + list.length + ' left=' + list.map((x) => x.intValue).join(','));
  },
  // ---- 404 挂机面板 GuaJiInfoResp ----
  // r315：状态真相在存档 `p.tuoguan.run`（0 未托管 / 1 托管中 / 2 已结束待结算），不再读连接内存。
  //   `status` 由 run 直接映射；`state=0` 时保留 r313 的老载荷（teGuaJiInfoResp 默认值），
  //   保证「从未托管 / 老 world.json」的 404 与 r314 逐字节一致。
  // 406/407 严格门控（r313 实证）：官服 20261124-s1（全段没发过 C2S_402/403）里 406/407 恒 0 帧；
  //   20261123-1902（有 402 开托管）里 406 x5935 / 407 x6694。所以只在 `state=1` 补这两帧。
  // 应答延迟：官服对 C2S_404 的应答迟到 7.5~9.6s（s1 三次登录实测），我们默认**立即回**
  //   （真机 8s 白屏不可接受，客户端对早到/晚到无状态依赖）；GUAJI_REPLY_DELAY_MS 可复现官服时序。
  404: (_d, ctx, uuid) => {
    const p = ctx.player;
    const now = Date.now();
    const run = gjRunOf(p, now);
    const body = guaJiInfoBody(ctx, run, now);
    if (run.state === 1) {
      // 官方打开面板时会补一条「开始托管」日志（type=1，文案只有时间一个占位）。
      ctx.send(406, ssGuaJiLog(1, []), 0, 0);
      ctx.send(407, ssGuaJiStatistics(gjStatsBody(run, now)), 0, 0);
    }
    // 本连接已经拿到过面板 ⇒ 取消 enterRole 后那次主动推，避免「请求回包 + 主动推」双帧。
    ctx.guaJiInfoServed = true;
    clearGuaJiInfo(ctx);
    const replyDelay = Number(process.env.GUAJI_REPLY_DELAY_MS ?? 0) || 0;
    if (replyDelay > 0) setTimeout(() => ctx.send(404, body, 0, uuid), replyDelay);
    else ctx.send(404, body, 0, uuid);
    ctx.log(`TUOGUAN 404 status=${run.state} logs=${(run.logs ?? []).length} loot=${Object.keys(run.loot ?? {}).length} left=${gjLeftMs(run, now)}`);
  },
  // 321 副本 Boss 面板：客户端要读 bossInfo[0].tId，空数组会抛 TypeError
  // ([PAT]dispatch 321 Cannot read properties of undefined (reading 'tId'))。
  // 现已由 C2S_321 handler（本文件 :707）用 ctx.monsters 活怪或 SPAWNS[mapId] 临时造
  // bossInfo 下发，不再走通用兜底空包跳过；M2 拟合刷怪表已覆盖全部副本图。
  // ---- 494 尊享特权 ZunxiangInfo / 424 每日任务面板 / 426 战令面板 / 652 轮值活动 ----
  494: (d, ctx, uuid) => {
    // list[].intValue 必须是 zunXiangData 配置里真实存在的 id（客户端 VipManager.getCountByTypeName
    // 会拿它去 getData(zunXiangData, id)，查不到就 undefined.addDjCount 崩），intValue2 = 状态（0 未激活）
    const ids = zunXiangIds();
    ctx.send(494, { list: ids.map((id) => ({ intValue: Number(id), intValue2: 0 })) }, 0, uuid);
  },
  // 第 172 轮：424 的 dayHyd / weekHyd / dayIndex / weekIndex 改由活跃度台账（server/src/springdaily.ts）
  // 推导——客户端只认 424 的 index 判「已领」，若仍恒 0 则 425 发过的档位无法回显、可被无限重复领取。
  424: (d, ctx, uuid) => {
    ctx.send(424, hyPanel(ctx.player, Date.now()), 0, uuid);
  },
  // 425 IdsMsg：领取日档（it=1）/ 周档（it=2）中已达标且本周期未领的档位，
  // 回包 strs 必须是 HuoYueDuData 第一列原文（客户端用 getData(HuoYueDuData, strs[i]) 查 rewards）。
  425: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const r = hyClaim(p, d?.it, Date.now());
    if (!r.ok) return ctx.send(20, { errorNum: -1, param: ['参数错误'] }, -1, 0);
    // 第 222 轮：无可领档位时绝不能回 {strs: []}——空 repeated 在 proto3 下编码 0 字节，frame 的 len 写 0，
    // 客户端 SocketManager 见 len=0 就把 body 置 null，而 MeiRiRenWuDlg.getPanelReward 在 code=0 时才读
    // e.strs.length ⇒ TypeError。这里按「无可领」回拒绝帧（客户端 0!=code 直接 return，不再崩）。
    if (r.granted.length === 0) {
      ctx.log('SPRING DAILY 425 it=' + r.type + ' nothing-claimable');
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    for (const rw of r.rewards) grantFwItem(ctx, rw.id, rw.count);
    world.save();
    ctx.send(425, { strs: r.granted }, 0, uuid);
    // r318 Stage 2a：领完必须回推 424 —— 面板的「已领」形态（档位图标/进度条）只认 424 的 dayIndex/weekIndex，
    // 而 425 回包本身不带这两个字段。422 领取日常已经是「回包 + 推 424」的同一套做法，425 此前漏了这一步：
    // 领完不重开面板就仍显示「可领」，玩家会以为没领到（真机上表现为可重复点）。
    ctx.send(424, hyPanel(p, Date.now()), 0, 0);
    ctx.log('SPRING DAILY 425 it=' + r.type + ' granted=[' + r.granted.join(',') + '] rewards=' + r.rewards.length);
    pushRedPoint(ctx);
  },
  // 第 188 轮：426 面板实化（原来的空桩 status:0/time:now/list:[] 会让面板恒按「未购买 + 全未达成」渲染）。
  // ZhanLingPanel{status,time,zlHyd,list[],period} 语义见 server/src/zhanling.ts 顶部。
  426: (d, ctx, uuid) => {
    ctx.send(426, zhanLingBody(ctx.player), 0, uuid);
  },
  // 427 Int2Msg{it1:-1,it2:track}：客户端只传轨，一次领完该轨全部可领档；回包 IntStrs{id:track,strs:[档位 id]}。
  427: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const r = zhanLingClaim(p, d?.it2, Date.now());
    if (!r.ok) {
      ctx.log('ZHANLING 427 reject reason=' + r.reason + ' track=' + String(r.track));
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    for (const g of r.granted) grantFwItem(ctx, g[0], g[1]);
    world.save();
    ctx.send(427, { id: r.track, strs: r.ids }, 0, uuid);
    // 领完立刻刷新面板，让 426 的 it2/it3 从 1（可领）变 2（已领）。
    ctx.send(426, zhanLingBody(p), 0, 0);
    ctx.log('ZHANLING 427 track=' + String(r.track) + ' claimed=[' + r.ids.join(',') + '] items=' + String(r.granted.length));
    pushRedPoint(ctx);
  },
  // 430 仅热更表：IntMsg{it:缺多少活跃度}，价格 = it × ZhanLingCLData.buyHuoYueDu(3)，货币 COST_MONEY_TYPE.GOLD_B=10004（=p.gold）。
  430: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 430, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 430, -1, uuid);
    const chk = zhanLingBuyCheck(p, d?.it, Date.now());
    if (!chk.ok || Number(p.gold ?? 0) < chk.cost) {
      ackCode(ctx, 430, -1, uuid);
      ctx.log('ZHANLING 430 reject reason=' + chk.reason + ' cost=' + String(chk.cost) + ' gold=' + String(p.gold ?? 0));
      return;
    }
    p.gold = Math.max(0, Number(p.gold ?? 0) - chk.cost);
    zhanLingApplyBuy(p, chk.points, Date.now());
    pushGoldAll(ctx, p, 0);
    world.save();
    ackCode(ctx, 430, 0, uuid);
    ctx.send(426, zhanLingBody(p), 0, 0);
    ctx.log('ZHANLING 430 buy=' + String(chk.points) + ' cost=' + String(chk.cost) + ' gold=' + String(p.gold));
  },
  // ---- 第 160 轮：轮制活动 XunHuan 非 TBC 族（651 领取/购买 + 652 主面板 + 662/665 排行榜）----
  651: (d, ctx, uuid) => {
    const p = ctx.player;
    const kind = d?.intValue ?? 0;
    const id = String(d?.strValue ?? '');
    const r = lzClaim(p, kind, id);
    if (!r.ok) return ctx.send(651, { intValue: r.kind, strValue: r.id }, -1, uuid);
    world.save();
    // 第 184 轮：轮制活动八条推送按号字面量化（lunzhi.ts 只产出这八个号）。
    for (const pu of r.pushes) {
      switch (pu.id) {
        case 653: ctx.send(653, pu.body, 0, 0); break;
        case 654: ctx.send(654, pu.body, 0, 0); break;
        case 655: ctx.send(655, pu.body, 0, 0); break;
        case 656: ctx.send(656, pu.body, 0, 0); break;
        case 657: ctx.send(657, pu.body, 0, 0); break;
        case 658: ctx.send(658, pu.body, 0, 0); break;
        case 659: ctx.send(659, pu.body, 0, 0); break;
        case 660: ctx.send(660, pu.body, 0, 0); break;
        default: ctx.send(pu.id, pu.body, 0, 0); break;
      }
    }
    ctx.send(651, { intValue: r.kind, strValue: r.id }, 0, uuid);
    ctx.log('LUNZHI 651 kind=' + r.kind + ' id=' + r.id + ' pushes=' + r.pushes.length);
  },
  652: (_d, ctx, uuid) => {
    ctx.send(652, lzhPanelPayload(ctx.player), 0, uuid);
    // 667 是 S2C 单行刷新：客户端处理器直接读 lzhdFishShopInfo（无判空），必须在 652 之后发。
    for (const row of lzFishShopList(ctx.player).slice(0, 3)) ctx.send(667, row, 0, 0);
  },
  662: (_d, ctx, uuid) => {
    ctx.send(662, tbcGuiNaRankPayload(ctx.player), 0, uuid);
  },
  665: (_d, ctx, uuid) => {
    ctx.send(665, tbcGuiNaRankPayload(ctx.player), 0, uuid);
  },
  // ---- 第 176 轮：限时礼包 TimeGift 603 领取 / 604 查询（601/602 是登录与补推的 S2C）----
  // 603：HOT IdMsg{str:配置 id} -> IntStrMsg{intValue:0 可买/1 可领/2 无按钮, strValue:到期时间戳秒}；
  // 客户端 LimitGiftDlg.btnGet 用 sendMsgCallBack，只判 code==0 后把回包赋给 votLimitGiftInfo。
  // 604：HOT 无请求体 -> IntStrMsg，同 votLimitGiftInfo；两号在旧表都没有 req/resp，isHot() 空 ack。
  603: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 603, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 603, -1, uuid);
    const id = String(d?.str ?? d?.strValue ?? '');
    const row = tgVotRowFor(p);
    const now = Date.now();
    if (!row || id !== row.id) {
      ctx.log('TIMEGIFT 603 reject id=' + id + ' expect=' + (row?.id ?? 'none'));
      return ctx.send(603, tgVotInfo(p, now), -1, uuid);
    }
    const r = tgVotClaim(p, now);
    if (r.ok) {
      for (const [tid, n] of r.awards) {
        if (tid === '10003' || tid === '10004') {
          p.gold += n;
          pushAttrs(ctx, p.id, [{ key: Number(tid), value: String(p.gold) }], 0);
        } else {
          grantFwItem(ctx, tid, n);
        }
      }
      world.save();
    }
    ctx.log('TIMEGIFT 603 id=' + id + ' ok=' + r.ok + ' reason=' + (r.reason ?? '') + ' int=' + r.info.intValue);
    return ctx.send(603, r.info, r.ok ? 0 : -1, uuid);
  },
  604: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 604, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 604, -1, uuid);
    return ctx.send(604, tgVotInfo(p), 0, uuid);
  },
  // ---- 第 177 轮：新兵训练营 XbTrain 591 -> 592/593/594/595/596/597（见 server/src/xbtrain.ts）----
  // 591 IntStrMsg{intValue:1..5, strValue:行 id}：1 目标 / 2 补给 / 3 免费礼包 / 4 赞助 / 5 消耗。
  // 客户端是 fire-and-forget（无回调），所有刷新都靠 592-596 的推送；失败也要回 code 帧。
  591: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 591, -1, uuid);
    const type = Number(d?.intValue ?? 0);
    const id = String(d?.strValue ?? '');
    const r = xbAction(p, type, id, (key) => purseOf(Number(key)));
    if (!r.ok) {
      ctx.log('XBTRAIN 591 reject type=' + type + ' id=' + id + ' reason=' + (r.reason ?? ''));
      return ackCode(ctx, 591, -1, uuid);
    }
    for (const [tid, n] of r.awards) grantFwItem(ctx, tid, n);
    world.save();
    ctx.send(591, { intValue: type, strValue: id }, 0, uuid);
    ctx.log('XBTRAIN 591 ok type=' + type + ' id=' + id + ' push=' + r.pushId + ' awards=' + r.awards.length);
    // 覆盖率扫描器只认字面量号，这里按 pushId 分流写死，别改成 ctx.send(r.pushId, ...)。
    switch (r.pushId) {
      case 592: return ctx.send(592, r.payload, 0, 0);
      case 593: return ctx.send(593, r.payload, 0, 0);
      case 594: return ctx.send(594, r.payload, 0, 0);
      case 595: return ctx.send(595, r.payload, 0, 0);
      case 596: return ctx.send(596, r.payload, 0, 0);
      default: return;
    }
  },
  // ---- 第 182 轮：技能方案 196 切换 / 198 改名（见 server/src/skillpreset.ts）----
  // 196 两表都有 req=Int2Msg / resp=SkillUseRes：it1=1 走页签序号、it1=0 走 SkillOrderData.id；
  // 回包直接喂 SkillManager.skillOrderUseResp（读 index/talentList/skillQuick/currSkillIndex/indexName/equipUse）。
  196: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = spSelect(p, d?.it1, d?.it2);
    if (!r.ok || !r.body) {
      ctx.send(196, null, -1, uuid);
      ctx.log('SKILL PRESET 196 reject ' + (p?.name ?? '-') + ' it1=' + Number(d?.it1 ?? -1) + ' it2=' + String(d?.it2 ?? '-') + ' reason=' + (r.reason ?? '-'));
      return;
    }
    // 第 286 轮：auto 语义＝「该格自动施放」。客户端把它**直接写成 skillInfo[].type**，
    // 0 会让 checkSKillIsAuto 判非自动 ⇒ 自动战斗整条链断。默认技能 10000 留 0（走普攻通道）。
    const body = {
      ...r.body,
      skillQuick: (r.body.skillQuick ?? []).map((s) => ({
        ...s,
        auto: String(s?.skillId ?? '') === '10000' ? 0 : 1,
      })),
    };
    ctx.send(196, body, 0, uuid);
    if (p) world.save();
    ctx.log('SKILL PRESET 196 use ' + (p?.name ?? '-') + ' idx=' + r.body.index + ' name=' + r.body.indexName + ' quick=' + r.body.skillQuick.length);
  },
  // 198 两表都有 req/resp=IntStrMsg：intValue=页签序号、strValue=新名；客户端只取回包 strValue 作为最终名
  198: (d, ctx, uuid) => {
    const r = spRename(ctx.player, d?.intValue, d?.strValue);
    ctx.send(198, { strValue: r.name || String(d?.strValue ?? '') }, r.ok ? 0 : -1, uuid);
    if (r.ok) world.save();
    ctx.log('SKILL PRESET 198 rename ' + (ctx.player?.name ?? '-') + ' idx=' + r.idx + ' name=' + (r.name || '-') + ' ok=' + r.ok + ' reason=' + (r.reason ?? '-'));
  },
  // ---- 第 175 轮：名人堂 Hof 621 / 622 / 624（见 server/src/hof.ts）----
  // OLD MingRenTangRes{list:[MingRenTangInfo]}；HOT MingRenTangData{list:[MingRenTangRes{list,verNum}]}。
  // info.id 必须是配置表 mingRenTangData.id（MRT0001...），客户端 initHofMsg 以此建 Map；
  // 旧实现用玩家 id 冒充，导致名人堂每一行都匹配不到 info、永远 state=1。
  621: (_d, ctx, uuid) => {
    ctx.send(621, hofPayload(ctx.player, isHot()), 0, uuid);
  },
  // 622 一键领取：客户端 {intValue:1,strValue:页签序号}；服务端按 type1 扫可领行、发货并落台账。
  // 622 无响应体类型，成功/失败都走 ackCode（code=0/-1），客户端回调只看 code 后本地改 state。
  622: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 622, -1, uuid);
    const tab = String(d?.strValue ?? d?.str ?? d?.intValue ?? '');
    const r = hofClaim(p, tab);
    if (r.rows.length > 0) {
      for (const [id, n] of r.awards) grantFwItem(ctx, id, n);
      world.save();
    }
    // 623 单行名人堂状态：客户端 HofManager.updateHofData(e) 用 e.id 找配置行改 state，
    // 领取后逐行补推，否则面板要等重新拉 621 才变灰。
    for (const id of r.rows) {
      const info = hofInfoPayload(p, id);
      if (info) ctx.send(623, info, 0, 0);
    }
    ctx.log('HOF 622 tab=' + tab + ' rows=' + r.rows.length + ' awards=' + r.awards.length + ' reason=' + (r.reason ?? ''));
    return ackCode(ctx, 622, r.ok ? 0 : -1, uuid);
  },
  // 624 查看名人堂玩家：HOT Id2MsgVer{str1:页签, str2:玩家 id} -> AccPlayerInfo；
  // OLD 没有 624 的 req/resp，必须空 ack。离线/未知 id 回退到请求者自己，保证 playerInfo 非空。
  624: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 624, 0, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(624, null, -1, uuid);
    const targetId = String(d?.str2 ?? d?.str ?? '');
    const target = targetId ? [...liveCtxs].map((c) => c.player).find((x) => x && x.id === targetId) ?? p : p;
    const body = hofViewPayload(p, target);
    if (!body) return ctx.send(624, null, -1, uuid);
    ctx.log('HOF 624 target=' + targetId + ' resolved=' + target.id);
    ctx.send(624, body, 0, uuid);
  },
  // ---- 竞技场排名 631 ArenaRankInfo（M3 排行榜：聚合在线真人 + roster 变化扇出）----
  // 旧实现写死「自己 + 2 机器人」、myRank 恒 1；改为按 liveCtxs 在线真实玩家聚合榜单，
  // 每个连接视角的 myRank/myScore 单独算（见 server/src/arenarank.ts）。
  631: (_d, ctx, uuid) => {
    ctx.send(631, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, uuid);
    // 第 290 轮：与官服一致，631 之后主动补推 640/643（uuid 用 0，别吃掉 631 自己的回调 uuid）。
    if (ctx.player) {
      ctx.push(640, arenaStatusFor(ctx.player.id, isHot()), 0, 0);
      ctx.push(643, shengyaFor(ctx.player.id), 0, 0);
    }
  },
  // ---- 第 72 轮：竞技场实时 PvP 长尾（632-643）----
  // client-hot 闭环：ArenaFightDlg C2S_635{str1:对手id} 挑战 -> netFun[S2C_635] onTZSuccess 开战斗界面；
  // ArenaBattleView.finish 发 C2S_638{str:huifangId} -> 双端收 S2C_638 FightResult（ArenaResultDlg）；
  // ArenaRiZhiDlg 发 C2S_636 取 S2C_636 ChallengeLog、C2S_642 回放触发 S2C_637 CombatLogList；
  // ArenaManager 监听 S2C_640 ArenaRankStatus / S2C_643 ArenaShengYaStatus。
  //  GAP（修复前）：632/634/635/636/637/638/640/643 无 handler，blankResp 编码 0 字节被
  //  GENERIC 兜底 skip 不发，客户端 sendMsgCallBack 一直转圈，且无任何跨连接对战结算。
  //  纯逻辑见 server/src/arenapvp.ts；OLD/默认路径逐字节不变（HOT 追加字段靠 coerce 静默丢）。
  // 632 ArenaRankInfo：报名/刷新榜单（ArenaSignUpDlg.onRefreshView 要求 >=3 行）。
  632: (_d, ctx, uuid) => {
    ctx.send(632, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, uuid);
    // 第 290 轮（Slice 5）：官服实测 C2S_631 → 服务端主动推 640(60B)+643(233B) 再回 631；
    //   客户端从不发 640/643，挑战次数/报名态/生涯页全靠这两帧。以前只在 639/641 成功后补推。
    if (ctx.player) {
      ctx.push(640, arenaStatusFor(ctx.player.id, isHot()), 0, 0);
      ctx.push(643, shengyaFor(ctx.player.id), 0, 0);
    }
  },
  // 第 290 轮（Slice 5）：633 报名（ArenaSignUpDlg 报名按钮）。
  //   客户端 ArenaSignUpDlg 报名走 sendMsgCallBack(C2S_633,null,cb)，回调里只做 toast + 632/631 刷新，
  //   **服务端必须回 code=0 的空帧**（不回包 uuid 回调永远转圈），且 isBaoMing 的唯一写入口是 S2C_640
  //   ⇒ 报名成功后补推 640（arenaStatusFor 读签名态）。修复前 server/src 全文 633 零出现，1v1 报名死锁。
  633: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 633, -1, uuid); return; }
    const st = pvpSignUp(p.id);
    ctx.send(640, arenaStatusFor(p.id, isHot()), 0, 0);
    ctx.send(643, shengyaFor(p.id), 0, 0);
    ackCode(ctx, 633, 0, uuid);
    ctx.log('ARENA 633 signup player=' + p.id + ' ok=' + String(st));
  },
  // ---- 第 106 轮：ArenaSignUpDlg 族 645 / 962 / 963 / 973 / 974 ----
  // 974 IdMsg{str} -> Partners：伙伴候选名单（showHuoban 用 players / renderListItem 读 skillPrograms）。
  974: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.send(974, null, -1, uuid); return; }
    ctx.send(974, pkRosterPayload(), 0, uuid);
    ctx.log("ARENASIGNUP 974 " + p.name + " map=" + String(d?.str ?? ""));
  },
  // 645 / 973 IntStrMsg{intValue:方案, strValue:伙伴id}：普通/跨服两条路的技能方案选择。
  // 两者都只回 code + 推 199（技能标签）/1300（魔能标签）给本玩家所有连接（带 Arena scene=6）。
  645: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 645, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = asProgram(p.id, id, idx, 0);
    ackCode(ctx, 645, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      // 199/1300 都有响应类型（Int2StrMsg），send(uuid=0) 与 push 出帧字节一致；
      // 用 send 让 coverage 的 <var>.send(<id>) 扫描能计入这两个 S2C 下发号。
      c.send(199, asUsedPayload(id, idx), 0, 0);
      c.send(1300, asUsedPayload(id, idx), 0, 0);
    }
    ctx.log("ARENASIGNUP 645 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  973: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 973, -1, uuid); return; }
    const id = String(d?.strValue ?? "");
    const idx = Number(d?.intValue ?? 0);
    const ok = asProgram(p.id, id, idx, 1);
    ackCode(ctx, 973, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      // 199/1300 都有响应类型（Int2StrMsg），send(uuid=0) 与 push 出帧字节一致；
      // 用 send 让 coverage 的 <var>.send(<id>) 扫描能计入这两个 S2C 下发号。
      c.send(199, asUsedPayload(id, idx), 0, 0);
      c.send(1300, asUsedPayload(id, idx), 0, 0);
    }
    ctx.log("ARENASIGNUP 973 " + p.name + " id=" + id + " idx=" + idx + " ok=" + ok);
  },
  // 963 Int3Str3Msg{strValue/strValue2/strValue3=三人id, intValue/intValue2/intValue3=各人方案}:
  // 跨服三人报名：校验三人互异且都在佣兵表、方案 1..9，成功后推 S2C_962 刷榜。
  963: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 963, -1, uuid); return; }
    const entries = [
      { id: String(d?.strValue ?? ""), program: Number(d?.intValue ?? 0) },
      { id: String(d?.strValue2 ?? ""), program: Number(d?.intValue2 ?? 0) },
      { id: String(d?.strValue3 ?? ""), program: Number(d?.intValue3 ?? 0) },
    ];
    const ok = asSignUp(p.id, 1, entries);
    ackCode(ctx, 963, ok ? 0 : -1, uuid);
    if (ok) for (const c of ctxsOfPlayer(p.id)) {
      c.push(962, arenaRankBody(c, liveCtxs, isHot(), world.allPlayers()), 0, 0);
      // 报名态变化必须立刻同步 970：跨服面板的 button_challenge 依赖 isBaoMing/baomingCount，
      // 停在旧值会让玩家反复被弹回报名面板或报「未满 3 人」。
      c.send(970, acStatusPayload(p.id, isHot()), 0, 0);
    }
    ctx.log("ARENASIGNUP 963 " + p.name + " ids=" + entries.map((e) => e.id).join(',') + " ok=" + ok);
  },
  // ---- 第 161 轮：主界面初始化握手族 338 / 1051 / 1052 / 1053 / 1054 / 1145 / 1428 / 1833 ----
  // MainUI.start() / MainDaTing.start() 每次进主城都会连发这 8 个号；旧表 proto/msgmap.json 里整段缺失，
  // 因此一律 isHot() 分流为空 ack（否则旧表 encode 会打 no response type）。
  338: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 338, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 338, -1, uuid); return; }
    const body = mhCleanPayload(p);
    ctx.send(338, body, 0, uuid);
    ctx.log("MAINUI 338 mapVer=" + String(d?.it ?? -1) + " cleanRed=" + body.it);
  },
  1051: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1051, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1051, -1, uuid); return; }
    const body = mhPrePayload(p);
    ctx.send(1051, body, 0, uuid);
    ctx.log("MAINUI 1051 preRows=" + body.robotTask.length + " claimable=" + body.robotTask.filter((r) => r.status === 2).length);
  },
  1052: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1052, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1052, -1, uuid); return; }
    const res = mhClaimPre(p, String(d?.str ?? ''));
    if (!res.ok) {
      ctx.log("MAINUI 1052 claim " + String(d?.str ?? '') + " rejected=" + String(res.reason));
      ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
      return;
    }
    // 奖励：数字 id 进货币（10001/10002 绑金、10003/10004 绑钻），I/E 前缀进背包
    for (const rw of res.rewards ?? []) {
      if (/^[0-9]+$/.test(rw.tempId)) {
        if (rw.tempId === '10001' || rw.tempId === '10002') {
          p.money += rw.count;
          pushMoneyAll(ctx, p, uuid);
        } else {
          p.gold = (p.gold ?? 0) + rw.count;
          pushGoldAll(ctx, p, uuid);
        }
      } else {
        addItemToBag(ctx, rw.tempId, rw.count);
      }
    }
    world.save();
    ctx.send(1052, { str: res.id ?? '' }, 0, uuid);
    const one = mhPreOnePayload(p, String(res.id ?? ''));
    if (one) ctx.push(1053, one, 0, 0);
    ctx.log("MAINUI 1052 claim " + String(res.id ?? '') + " rewards=" + (res.rewards ?? []).map((r) => r.tempId + 'x' + r.count).join(','));
  },
  1053: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1053, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1053, -1, uuid); return; }
    // 单条状态：优先还没领的那条（status 2），没有就退回第一条（面板必须拿到真实 SystemOpenData id）
    const rows = mhPrePayload(p).robotTask;
    const one = rows.find((r) => r.status === 2) ?? rows[0];
    ctx.send(1053, one, 0, uuid);
    ctx.log("MAINUI 1053 preOne=" + String(one?.id ?? '-') + " status=" + String(one?.status ?? -1));
  },
  // 第 216 轮：1054 装备合成——按 HechengData 真扣材料、真发产物。
  // 此前只回空 ack，客户端 updateView 只判 code==0 就刷新材料，等于告诉玩家合成成功而背包没变。
  // 帧序：货币属性帧 -> 材料 delList/uptList -> 产物 addList -> 回 code 0（客户端收 0 后才重画）。
  1054: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1054, -1, uuid);
    const tempId = String(d?.strValue ?? '');
    const chk = hcCheck(p, tempId, d?.intValue);
    if (!chk.ok) {
      ctx.log('HECHENG 1054 reject id=' + tempId + ' want=' + String(d?.intValue ?? -1) + ' reason=' + chk.reason);
      return ackCode(ctx, 1054, -1, uuid);
    }
    const row = chk.row;
    const n = chk.count;
    // 扣前快照（uuid -> 数量/槽位/背包），扣完只发变化项
    const snap = new Map<string, Map<string, { count: number; bag: number; slot: number }>>();
    for (const tid of hcCostIds(row)) {
      if (hcCurrencyField(tid)) continue;
      const m = new Map<string, { count: number; bag: number; slot: number }>();
      for (const it of p.items) {
        if (it.tempId !== tid) continue;
        m.set(it.uuid, { count: Number(it.count) || 0, bag: Number(it.bag ?? 0) || 0, slot: Number(it.slot ?? 0) || 0 });
      }
      snap.set(tid, m);
    }
    const money0 = Number(p.money ?? 0);
    const gold0 = Number(p.gold ?? 0);
    if (!hcSpend(p, row, n)) {
      ctx.log('HECHENG 1054 reject id=' + tempId + ' reason=spend-race');
      return ackCode(ctx, 1054, -1, uuid);
    }
    // 1) 货币：10001/10002 -> money，10003/10004 -> gold（与 grantFwItem / mhClaimPre 同口径）
    const attrs: Array<{ key: number; value: string }> = [];
    if (Number(p.money ?? 0) !== money0) attrs.push({ key: 10001, value: String(p.money ?? 0) }, { key: 10002, value: String(p.money ?? 0) });
    if (Number(p.gold ?? 0) !== gold0) attrs.push({ key: 10003, value: String(p.gold ?? 0) }, { key: 10004, value: String(p.gold ?? 0) });
    if (attrs.length) pushAttrs(ctx, p.id, attrs, 0);
    // 2) 材料扣减：整摞消失进 delList、数量变化进 uptList（与 springPushBag0Spend 同口径）
    const delList: Array<Record<string, unknown>> = [];
    const uptList: Array<Record<string, unknown>> = [];
    const alive = new Map(p.items.map((it) => [it.uuid, Number(it.count) || 0] as [string, number]));
    for (const [tid, m] of snap) {
      for (const [u, s] of m) {
        const c = alive.get(u);
        if (c === undefined) delList.push({ uuid: u, tempId: tid, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
        else if (c !== s.count) uptList.push({ uuid: u, tempId: tid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot });
      }
    }
    if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
    // 3) 产物：I 前缀走 0 号包，pushBag0 自带 S2C_10 增量与 S2C_33 获得提示
    addItemToBag(ctx, tempId, n);
    world.save();
    ackCode(ctx, 1054, 0, uuid);
    ctx.log('HECHENG 1054 ok id=' + tempId + ' count=' + n + ' max=' + hcMaxCount(p, row) + ' ceiling=' + row.ceiling
      + ' needLv=' + row.needLv + ' cost=' + row.cost.map((c) => c.tempId + 'x' + c.count * n).join(','));
  },
  1145: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1145, 0, uuid);
    const body = bfStatePayload();
    ctx.send(1145, body, 0, uuid);
    ctx.log("MAINUI 1145 bf phase=" + String(body.phase) + " left=" + String(body.leftTime));
  },
  1428: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1428, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1428, -1, uuid); return; }
    const body = mhMotaPayload(p);
    ctx.send(1428, body, 0, uuid);
    ctx.log("MAINUI 1428 mota stage=" + body.intValue + " end=" + body.strValue);
  },
  1833: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1833, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 1833, -1, uuid); return; }
    const body = mhWordBossPayload(p);
    ctx.send(1833, body, 0, uuid);
    ctx.log("MAINUI 1833 wbRed=" + body.it1 + "/" + body.it2 + "/" + body.it3);
  },
  // ---- 第 159 轮：幻境副本 HuanJingFubenView 950 / 951（无包体，旧表无 resp 类型只回空 ack）----
  // 950 与 320/789 同构：copyViewBody 保证 players/dis 非空同长同序、头像字段为字符串；
  // floor 优先取房间 ceng，房间没有 ceng 时按地图配置给最小层。
  950: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 950, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 950, -1, uuid); return; }
    const opts = copyViewOptsOf(ctx);
    // 第 166 轮：949 选层后写 ctx.hjCeng，面板层数以它为准（房间 ceng / 地图最小层依次兜底）
    const floor = Number(ctx.hjCeng ?? 0) >= 1
      ? Number(ctx.hjCeng)
      : Number(opts.floor) >= 1 ? Number(opts.floor) : hjFloorOf(String(p.mapId ?? ''));
    const body = copyViewBody(ctx as unknown as ScenePeer, scenePeersOf(ctx) as unknown as ScenePeer[], { ...opts, floor });
    ctx.send(950, body, 0, uuid);
    ctx.log("HUANJING VIEW 950 map=" + String(p.mapId ?? '') + " floor=" + floor + " n=" + body.players.length);
  },
  // 951 boss 面板：leftime 必须 Number-able、boxCount 必须存在、bossInfo 至少 1 行。
  951: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 951, 0, uuid);
    const p = ctx.player;
    if (!p) { ackCode(ctx, 951, -1, uuid); return; }
    const room = ctx.roomId ? getRoom(ctx.roomId) : null;
    const ceng = Number(ctx.hjCeng ?? 0) >= 1
      ? Number(ctx.hjCeng)
      : Number(room?.ceng ?? 0) >= 1 ? Number(room.ceng) : hjFloorOf(String(p.mapId ?? ''));
    const body = hjMonsterPayload(String(p.mapId ?? ''), ceng, String(room?.leaderId ?? p.id));
    ctx.send(951, body, 0, uuid);
    ctx.log("HUANJING VIEW 951 map=" + String(p.mapId ?? '') + " ceng=" + ceng + " boss=" + (Array.isArray(body.bossInfo) ? body.bossInfo.length : 0));
  },
  // ---- 第 166 轮：幻境 / 团本分层延续族 —— 942 幻境排行 / 943 幻境宝箱 / 949 下一层挑战 ----
  // 五号（942/943/949/1513/1514）只存在于热更表，旧表 req/resp 全缺：先 isHot() 判空 ack，
  // 绝不 ctx.send（否则撞 "no response type for msgId"，帧发不出去）。
  // 942 的 rankType 必须原样回显请求值 —— 客户端 rankMap 以 rankType 为键，三个页签各取一份。
  942: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 942, 0, uuid);
    const body = hjRankPayload(ctx.player, d?.it);
    ctx.send(942, body, 0, uuid);
    ctx.log("HUANJING RANK 942 type=" + String(body.rankType) + " rows=" + (body.DreamRankPlayer as unknown[]).length + " my=" + String(body.myRank));
  },
  // 943 幻境宝箱：领离线收益（HuanjingConst.offlineItem × 累积时长 / offlineTime），真实入包并落档
  943: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 943, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 943, -1, uuid);
    const res = hjBoxClaim(p, Date.now());
    if (!res.ok) {
      ctx.send(943, { list: [], hdEndTime: res.hdEndTime }, -1, uuid);
      ctx.log("HUANJING BOX 943 -> " + res.reason);
      return;
    }
    for (const it of res.items) {
      if (it.tempId === "10004") p.gold += it.count;
      else if (it.tempId === "10002") p.money += it.count;
      else { addItemToBag(ctx, it.tempId, it.count); pushItemStock(ctx, p, it.tempId); }
    }
    world.save();
    ctx.send(943, { list: res.items.map((it) => ({ intValue: it.count, strValue: it.tempId })), hdEndTime: res.hdEndTime }, 0, uuid);
    pushWalletAll(ctx, p, uuid);
    ctx.log("HUANJING BOX 943 claim " + res.items.map((it) => it.tempId + "x" + it.count).join(","));
  },
  // 949 幻境下一层挑战：Int2StrMsg{intValue:type,intValue2:层,strValue:mapId}，无 resp → 只回 code；
  // 校验命中 HuanjingPassRewardData 且地图存在后真的换图（否则面板停在旧层），层数写 ctx.hjCeng 给 950/951。
  949: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 949, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 949, -1, uuid);
    const mapId = String(d?.strValue ?? "").trim();
    const type = Number(d?.intValue ?? 0) || 0;
    const ceng = Number(d?.intValue2 ?? 0) || 0;
    const row = hjChallengeRow(mapId, type, ceng);
    if (!row || !getMap(row.mapId)) {
      ackCode(ctx, 949, -1, uuid);
      ctx.log("HUANJING CHALLENGE 949 reject map=" + mapId + " type=" + type + " ceng=" + ceng);
      return;
    }
    ctx.hjCeng = row.ceng;
    enterMapAt(ctx, row.mapId, 0, 0);
    ackCode(ctx, 949, 0, uuid);
    ctx.log("HUANJING CHALLENGE 949 " + p.name + " map=" + row.mapId + " type=" + row.type + " ceng=" + row.ceng);
  },
  // ---- 第 166 轮：团本分层首通 1513（列表）/ 1514（领取），载荷 DaMiJingList{list[Int2Str2Msg]} ----
  // 行语义：strValue=mapId、intValue=层数、intValue2 0 未开放 / 1 可领 / 2 已领、strValue2=层名。
  // 首通进度按「同图低层已领才开放本层」单调链近似（TuanBenCengData.needPreLayer 同语义）。
  1513: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1513, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1513, -1, uuid);
    const list = tfShouTongRows(p);
    ctx.send(1513, { list }, 0, uuid);
    ctx.log("TF SHOUTONG 1513 rows=" + list.length + " open=" + list.filter((r) => r.intValue2 === 1).length);
  },
  1514: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1514, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1514, -1, uuid);
    const r = tfClaim(p, d?.strValue, d?.intValue);
    const gain: string[] = [];
    if (r.ok) {
      for (const it of r.items) {
        // 首通奖励 TuanBenCengData.reward 形如 "10203,400"：数字 id 落钱包（无对应钱包时按惯例落 money），
        // I 前缀走背包 + pushItemStock（同 802 领奖的既有发货惯例）。
        if (isVirtualItem(it.tempId)) {
          const purse = purseOf(Number(it.tempId)) ?? 'money';
          p[purse] = (p[purse] ?? 0) + it.count;
        } else {
          addItemToBag(ctx, it.tempId, it.count);
          pushItemStock(ctx, p, it.tempId);
        }
        gain.push(it.tempId + 'x' + it.count);
      }
      world.save();
      if (gain.length) pushWalletAll(ctx, p, uuid);
    }
    const list = tfShouTongRows(p);
    ctx.send(1514, { list }, r.ok ? 0 : -1, uuid);
    ctx.log("TF SHOUTONG 1514 " + p.name + " " + String(d?.strValue ?? "-") + "#" + String(d?.intValue ?? "-") + " -> " + r.reason + (gain.length ? " gain=" + gain.join(",") : "") + " open=" + list.filter((x) => x.intValue2 === 1).length);
  },
  // ---- 第 167 轮：托管加时间 TuoGuan 410 / 411 / 412 + 一键助手 yiJianZhuShou 1771 / 1772 / 413 ----
  // 六号只存在于热更表（proto/hot/msgmap.json）：410 resp=RobotAccepttask、411 resp=Accepttask（服务端推送）、
  // 412 IdMsg→IdMsg、413 IntMsg→ItemsResp、1771 无 req/resp=IntStrList、1772 IntStrMsg→IntMsg。
  // 旧表（proto/msgmap.json）这六号的 req/resp 全缺 ⇒ 每个 handler 先 isHot() 判空 ack，
  // 绝不 ctx.send（否则撞 "no response type for msgId"，编码只打日志、帧发不出去）。
  410: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 410, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 410, -1, uuid);
    const body = tgPayload(p);
    ctx.send(410, body, 0, uuid);
    // 官服 C2S_410 后同步推未完成托管加时间任务 S2C_411（1/2/5/6）
    for (const r of tgRows()) {
      const tb = tgTaskBody(p, r);
      if (tb.status !== 3) ctx.push(411, tb, 0, 0);
    }
    ctx.log("TUOGUAN 410 tasks=" + body.robotTask.length + " claimable=" + body.robotTask.filter((t) => t.status === 2).length);
  },
  // 412 领取加时间档：先落档再回 IdMsg{str:id}（客户端 onUpdateTask 用 i.str 回定位并置 status=3），
  // 随后推 411 Accepttask 让 MainGuaJiBtnView 刷新单条。条件未满时只回 code=-1，不改状态。
  412: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 412, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 412, -1, uuid);
    const r = tgClaim(p, d?.str);
    if (!r.ok || !r.row) {
      ackCode(ctx, 412, -1, uuid);
      ctx.log("TUOGUAN 412 reject " + String(d?.str ?? "-") + " -> " + r.reason);
      return;
    }
    world.save();
    ctx.send(412, { str: r.row.id }, 0, uuid);
    ctx.push(411, tgTaskBody(p, r.row), 0, 0);
    ctx.log("TUOGUAN 412 claim " + p.name + " id=" + r.row.id + " +" + r.addMs + "ms total=" + String(p.tuoguan?.addMs ?? 0));
  },
  // 1771 一键助手列表：intValue 是状态码（客户端按 [1,3,4,6,5,2] 排序），strValue 是 ziDongRiChang 行 id。
  1771: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1771, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1771, -1, uuid);
    const body = zsPayload(p);
    ctx.send(1771, body, 0, uuid);
    ctx.log("ZHUSHOU 1771 rows=" + body.list.length + " ready=" + body.list.filter((x) => x.intValue === 1).length);
  },
  // 1772 领取：0 = 成功（客户端 getNewData 刷新），非 0 = 未开启（客户端 doCmdOption(notOpenCmd)）。
  // 成功一律回推 1771（RedPointManager.deal1771 靠它刷红点），清剿(id1) 再推 413 收益面板。
  1772: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1772, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1772, -1, uuid);
    const r = zsClaim(p, d?.strValue);
    world.save();
    ctx.send(1772, { it: r.it }, 0, uuid);
    if (r.ok) {
      ctx.push(1771, zsPayload(p), 0, 0);
      if (r.items.length) {
        ctx.push(413, { weidu: 1, items: r.items.map((it) => ({ tempId: it.tempId, uuid: '', count: it.count })) }, 0, 0);
      }
    }
    ctx.log("ZHUSHOU 1772 " + String(d?.strValue ?? "-") + " -> " + r.reason + (r.items.length ? " items=" + r.items.length : ""));
  },
  // 413 清剿收益预览（FubenQingJiaoBagDlg.getAllItems / yiJianZhuShouDlg 共用）：
  // it=1 时只回可分解装备，否则回 fuben.json 全部副本 reward 的聚合。
  413: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 413, 0, uuid);
    const body = zsPreviewPayload(d?.it);
    ctx.send(413, body, 0, uuid);
    ctx.log("ZHUSHOU 413 preview filter=" + String(d?.it ?? 0) + " items=" + body.items.length);
  },
  // ---- 第 189 轮 Batch-B2：托管/兑换/点金/首充/线索 六号（403 / 409 / 471 / 472 / 477 / 542）----
  // 构造器与客户端契约见 server/src/tuoguanex.ts 头注释；404 的 guajiSet 修正在上面 404 handler 里。
  // 403 保存挂机设置：响应必须是完整 6 字段 GuaJiSet（客户端整包覆盖 playerData.tuoGuanSet）。
  403: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 403, -1, uuid);
    const r = teApplySet(p, d);
    if (!r.ok) {
      ackCode(ctx, 403, -1, uuid);
      ctx.log("TUOGUAN 403 reject " + r.reason + " player=" + p.name);
      return;
    }
    p.tuoGuanSet = r.set;
    world.save();
    ctx.send(403, r.set, 0, uuid);
    ctx.log("TUOGUAN 403 save " + p.name + " map=" + r.set.mapId + " mons=" + r.set.monsterId.length + " jump=" + r.set.jumpBossId.length);
  },
  // 409 托管背包列表：只取 bag=7，空包回 {weidu:0, items:[]}（客户端只判 items.length，安全）。
  409: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 409, -1, uuid);
    const it = Math.trunc(Number(d?.it ?? 0)) || 0;
    const body = teBagItems(p, p, it);
    ctx.send(409, body, 0, uuid);
    ctx.log("TUOGUAN 409 bag it=" + it + " weidu=" + body.weidu + " n=" + body.items.length);
  },
  // 471 匕钻兑换：HOT req=Int2Msg{it1=tab,it2=数量}；OLD req=IntMsg 只有一位、无法表达 tab+数量 ⇒ 如实拒绝。
  // 两侧都没有 resp 类型，成功失败都只用 ackCode；客户端只判 code，余额靠 pushAttrs 刷新。
  471: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 471, -1, uuid);
    if (!isHot()) {
      ackCode(ctx, 471, -1, uuid);
      ctx.log("BZUAN 471 OLD req=IntMsg 无法表达 tab+数量，如实拒绝 player=" + p.name);
      return;
    }
    const r = teBZuanExchange(p, Number(d?.it1 ?? -1), Number(d?.it2 ?? 0));
    if (!r.ok) {
      ackCode(ctx, 471, -1, uuid);
      ctx.log("BZUAN 471 reject " + r.reason + " player=" + p.name + " tab=" + String(d?.it1 ?? "-") + " amt=" + String(d?.it2 ?? "-"));
      return;
    }
    p.money = r.state.money;
    p.gold = r.state.gold;
    p.wallets = r.state.wallets;
    world.save();
    for (const a of r.attrs) pushAttrs(ctx, p.id, [a], uuid);
    ackCode(ctx, 471, 0, uuid);
    ctx.log("BZUAN 471 ok " + p.name + " tab=" + r.tab + " " + r.from + "->" + r.to + " amt=" + r.amount + " fromLeft=" + r.fromLeft + " toLeft=" + r.toLeft + " collapsed=" + (r.collapsed ? 1 : 0));
  },
  // 472 点金：只做 tab0（免费优先、其次按 DianjinCostData 扣金币）。HOT resp=BindMoneyInfo 7 字段，OLD 只有 1..5。
  // 广告分支（intValue=0 + adToken）服务端无签名链路校验 ⇒ 拒绝；tab2/tab3 依赖六个缺失的 ConstantData 键 ⇒ 不做。
  472: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 472, -1, uuid);
    const req = teDianJinReq(d);
    if (!req.ok) {
      ackCode(ctx, 472, -1, uuid);
      ctx.log("DIANJIN 472 reject " + req.reason + " player=" + p.name);
      return;
    }
    const dayKey = new Date().toISOString().slice(0, 10);
    const r = teDianJinFree(p, dayKey, teCostRows(), teConstantNum("DJFreeNum", 0), teConstantNum("DJMaxNum", 0), {
      daySpiritCount: 0,
      dayMoneyCount: 0,
    });
    if (!r.ok) {
      ackCode(ctx, 472, -1, uuid);
      ctx.log("DIANJIN 472 reject " + r.reason + " player=" + p.name + " free=" + r.freeUsed + " paid=" + r.paidUsed);
      return;
    }
    p.money = r.state.money;
    p.gold = r.state.gold;
    p.dianjin = r.state.dianjin;
    // r318 Stage 2a：TH009（点石成金 5 次）—— 只在真扣费成功路径推进，拒绝路径不记。
    dailyPush(ctx, 'dianjin');
    world.save();
    const m = r.bindMoneyInfo;
    if (isHot()) ctx.send(472, m, 0, uuid);
    else ctx.send(472, { count: m.count, beiLv: m.beiLv, djAdCount: m.djAdCount, djCount: m.djCount, smDjCount: m.smDjCount }, 0, uuid);
    pushWalletAll(ctx, p, uuid);
    // 第 191 轮：480 点金面板顶部金币数（客户端 DianJinDlg.updateTotalJB 读 playerData.dianJinMin），
    // 真实来源就是 p.gold（ATT 10003）；两侧都有 IntMsg resp，不需要 isHot 守卫。
    ctx.push(480, { it: p.gold }, 0, 0);
    ctx.log("DIANJIN 472 " + (r.free ? "free" : "paid") + " " + p.name + " count=" + r.count + " cost=" + r.cost + " level=" + r.level + " freeUsed=" + r.freeUsed + " paidUsed=" + r.paidUsed);
  },
  // 477 首充回调：两侧都无 resp 类型 ⇒ 只能 ackCode；奖励来自客户端本地 GiftData 预览，
  // 第 226 轮：477 按 GiftData 真发首充奖励（P7 解禁）。请求 IntStrMsg{intValue=槽位 0..2, strValue=GiftData.id}；
  // 两表 477 都没有 resp 类型（proto/msgmap.json resp=-）⇒ 成功只 ackCode(477,0)（与真实服务端同形），
  // 槽位迁移改由 S2C_478 推送，物品由 S2C_10 下发，客户端 showRewardPanel 为空时会自行回落。
  477: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 477, -1, uuid);
    const giftId = Number(d?.strValue ?? 0);
    const slot = Number(d?.intValue ?? -1);
    const r = rcClaimSlot({ state: p.recharge }, { giftId, slot, tbc: false });
    if (!r.ok) { ctx.log('RECHARGE 477 reject ' + String(r.reason) + ' gift=' + giftId + ' slot=' + slot); return ackCode(ctx, 477, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ackCode(ctx, 477, 0, uuid);
    const push = apShouChongSlotPush(giftId, slot, 2, false);
    if (push.ok) ctx.send(478, push.payload, 0, 0);
    ctx.log('RECHARGE 477 claim gift=' + giftId + ' slot=' + slot + ' grants=' + (r.grants ?? []).length);
  },
  // 611 冒险领奖（IdMsg{str 任务配置 id} → IdMsg{str 同 id}）；客户端靠随后 S2C_612 刷新行状态。
  611: (d, ctx, uuid) => {
    const p = ctx.player;
    const taskId = String(d?.str ?? '');
    if (!p) return ctx.send(611, { str: taskId }, -1, uuid);
    const r = mxClaim(String(p.id), taskId);
    if (!r.ok) {
      ctx.send(611, { str: taskId }, r.code, uuid);
      ctx.log('MAOXIAN 611 reject ' + p.name + ' ' + taskId + ' code=' + r.code);
      return;
    }
    for (const a of r.awards) {
      if (isVirtualItem(a.tempId)) pushBag0(ctx, a.tempId, a.count);
      else addItemToBag(ctx, a.tempId, a.count);
    }
    world.save();
    ctx.send(611, { str: taskId }, 0, uuid);
    const st = mxStateOf(String(p.id), taskId);
    ctx.send(612, mxTaskPayload(taskId, st.status, st.progress), 0, 0);
    ctx.log('MAOXIAN 611 claim ' + p.name + ' ' + taskId + ' awards=' + r.awards.map((a) => a.tempId + 'x' + a.count).join(','));
  },
  // 543 打断采集（IdMsg{str thingId}，两表都无 resp → 只回 code）。客户端不等回调，
  //   这里的价值是服务端感知中断；本模块不持有采集态，只做载荷校验与日志。
  543: (d, ctx, uuid) => {
    const p = ctx.player;
    const r = bcParse(d);
    if (!p || !r.ok) { ackCode(ctx, 543, -1, uuid); ctx.log('COPY BREAK reject ' + (p ? p.name : '-')); return; }
    ackCode(ctx, 543, 0, uuid);
    ctx.log('COPY BREAK ' + p.name + ' thing=' + r.thingId);
  },
  // 542 线索对话：req/resp 同形 IdMsg{str}，只 echo，不推进剧情（客户端没有 S2C_542 消费者）。
  542: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 542, -1, uuid);
    const r = teClueEcho(d);
    if (!r.ok) {
      ackCode(ctx, 542, r.code, uuid);
      ctx.log("CLUE 542 reject " + r.reason + " player=" + p.name + " str=" + r.str);
      return;
    }
    ctx.send(542, { str: r.str }, 0, uuid);
    ctx.log("CLUE 542 echo " + p.name + " id=" + r.str + " known=" + (teClueKnown(r.str) ? 1 : 0));
    // 第 263 轮：542 的第二义 —— CollectData 采集完成（CollectDlg → SkillControl.collectFinish 发来的 str=thingId）。
    //   只有「str 是传送门 id」才召唤首领；MT 线索对白（Cj50050272/3/4）与其它采集物一律只 echo（回归断言依赖这一条）。
    if (isGateCollect(r.str)) {
      ctx.log("GATE COLLECT " + r.str + " map=" + String(p.mapId ?? ""));
      gateSummon(ctx);
    }
  },
  // 962 ArenaRankInfo：跨服榜单刷新（ArenaSignUpDlg.onRefreshView 监听 632/962 同一回调）；
  // 该号只有响应类型（bodyless），直接回一份与 632 同构的榜单即可。
  962: (_d, ctx, uuid) => {
    ctx.send(962, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, uuid);
  },
  // ---- 第 127 轮：跨服三人竞技场 ArenaCrossServerView 族 961 / 964 / 965 / 966 / 968 / 969 / 972 + 推送 970 ----
  // 框架在 server/src/arenacross.ts；客户端逐条契约见该文件头注释。
  // 961 无包体：跨服榜首刷（>=3 行、每行 3 人），同时补推 970（报名/次数/奖励态）。
  961: (_d, ctx, uuid) => {
    const body = acRankPayload(ctx, liveCtxs);
    ctx.send(961, body, 0, uuid);
    const p = ctx.player;
    if (p) for (const c of ctxsOfPlayer(p.id)) c.send(970, acStatusPayload(p.id, isHot()), 0, 0);
    ctx.log("ACROSS 961 " + String(p?.name ?? "?") + " myRank=" + String(body.myRank) + " rows=" + String((body.crossArenaRankPlayer as unknown[]).length));
  },
  // 964 Int2Msg{it1:0 初始化 / 1 刷新}：同一份榜单，刷新只换对手列表。
  964: (d, ctx, uuid) => {
    const body = acRankPayload(ctx, liveCtxs);
    ctx.send(964, body, 0, uuid);
    ctx.log("ACROSS 964 " + String(ctx.player?.name ?? "?") + " it1=" + String(d?.it1 ?? 0) + " zhanliSum=" + String(body.zhanliSum));
  },
  // 965 Str3Msg{accountId, serverId, ascriptSerId} -> CrossArenaRankInfo（语义=开战双方）：
  // group 1 我方 / group 2 对手，各恰 3 人；同时结算。
  // 帧序（第 229 轮 P7/R4 修正）：965 开战名单 -> 967 逐帧战斗载荷 -> 播放器播完由 onFinish 发
  // C2S_968{str:""} -> 968 handler 用 acTakePending 幂等回放同一场 -> 结算框。
  // **这里不主动推 968**：客户端 S2C_968 会立刻 showDlg(ArenaThreeResultDlg)，结算框会盖在
  // ArenaThreeBattleView 之上（第 229 轮复核 P1-1），并与 onFinish 的 968 请求叠加。
  965: (d, ctx, uuid) => {
    const p = ctx.player;
    const target = String(d?.strValue1 ?? "");
    const out = acBattleStartPayload(ctx, target, liveCtxs);
    ctx.send(965, out.body, 0, uuid);
    // 第 229 轮（P7 / R4 本服化）：补推 967 CombatLogList（逐帧战斗载荷）+ 970 状态刷新。
    if (p) {
      for (const c of ctxsOfPlayer(p.id)) {
        c.push(967, clCombatLogListOf(out.log, { resolve: (id: string) => world.byId(id) }), 0, 0);
        c.send(970, acStatusPayload(p.id, isHot()), 0, 0);
      }
    }
    ctx.log("ACROSS 965 " + String(p?.name ?? "?") + " target=" + target + " log=" + out.log.id + " res=" + String(out.log.res) + " score=" + String(out.log.score));
  },
  // 966 无包体 -> CrossChallengeLog：最近 5 场倒序，每行 playerInfo/playerInfotarget 各 3 人。
  966: (_d, ctx, uuid) => {
    ctx.send(966, acLogPayload(String(ctx.player?.id ?? "")), 0, uuid);
    ctx.log("ACROSS 966 " + String(ctx.player?.name ?? "?"));
  },
  // 968 IdMsg{str}：str 非空且命中已存结算 -> 幂等回放该场；str 空（快速挑战）/未命中 -> 重新结算一场。
  968: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    // 第 229 轮：967 下发后，客户端播完战斗会发 C2S_968{str:""} 来要这一场的结果。
    // 直接走快速挑战会再结算一场（积分二次变动），所以先用 965/637 结算时记下的 pending 幂等回放；
    // 没有 pending（例如探针直接发 968{str:""}）才真结算一场，保留既有语义。
    const pend = p && !id ? acTakePending(p.id) : null;
    // 非空 id 只在自己的 logs 里找（byId 是全局表，越过它会看到别人的战报）；查不到就退最近一场，绝不新结算。
    const stored = pend ? acResultPayload(p.id, pend) : (p && id ? (acOwnResult(p.id, id) ?? acResultPayload(p.id)) : null);
    const body = stored ?? acQuickChallenge(ctx, liveCtxs);
    ctx.send(968, body, 0, uuid);
    if (p) for (const c of ctxsOfPlayer(p.id)) {
      c.send(970, acStatusPayload(p.id, isHot()), 0, 0);
      c.push(961, acRankPayload(c, liveCtxs), 0, 0);
    }
    ctx.log("ACROSS 968 " + String(p?.name ?? "?") + " id=" + id + (stored ? " replay" : " quick") + " score=" + String(body.score));
  },
  // 969 IntMsg{it:count} 领取胜场里程碑奖励（回调式、无 resp 类型 -> 只回 code）。
  969: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ackCode(ctx, 969, -1, uuid); return; }
    const count = Number(d?.it ?? 0);
    const r = acClaimReward(p.id, count);
    ackCode(ctx, 969, r.ok ? 0 : -1, uuid);
    if (r.ok) {
      for (const e of acParseRewards(r.rewards)) {
        // 货币按既有口径：10002=money、10003/10004=gold；I 前缀走背包。
        // 11001 / 11004 这类数字 id 的货币道具没有建模（全库无对应入包通道），只在日志里留痕。
        if (e.id.startsWith("I")) addItemToBag(ctx, e.id, e.count);
        else if (e.id === "10002") { p.money += e.count; pushMoneyAll(ctx, p, uuid); }
        else if (e.id === "10003" || e.id === "10004") { p.gold += e.count; pushGoldAll(ctx, p, uuid); }
      }
      world.save();
      for (const c of ctxsOfPlayer(p.id)) c.send(970, acStatusPayload(p.id, isHot()), 0, 0);
    }
    ctx.log("ACROSS 969 " + p.name + " count=" + count + " ok=" + r.ok + " rewards=" + r.rewards);
  },
  // 972 IdMsg{str:logId} -> IdMsg{str:回放 id}：必须非空（空串会清掉客户端 huifangId，与 968{str:""} 撞车）。
  // 诚实边界：回放重演依赖 967 CombatLogList（未实现），本轮只回传 id。
  972: (d, ctx, uuid) => {
    const id = String(d?.str ?? "");
    ctx.send(972, acReplayPayload(id), 0, uuid);
    ctx.log("ACROSS 972 " + String(ctx.player?.name ?? "?") + " huifang=" + id);
  },
  // ---- 第 129 轮：外观 WaiGuan 族 521 解锁 / 523 穿戴 / 525 升级 / 526 卸下 + 推送 524 ----
  // 框架在 server/src/waiguan.ts；客户端逐条契约（S2C_524 与登录扩展都是整桶替换、头像必须常穿、
  // 面板可见行 = 配置行 与 下发条目 的交集）见该文件头注释。
  // 三个改状态号在 msgmap 里都没有 resp 类型，成功失败都只回 code，随后按 type 推一份 S2C_524。
  521: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 521, -1, uuid); return; }
    const plan = wgUnlockPlan(p, type, id);
    if (!plan.ok || (plan.cost && !consumeItems(p, [plan.cost]))) {
      ackCode(ctx, 521, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 521 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + (plan.ok ? "no-item:" + String(plan.cost?.tempId) : plan.reason));
      pushWaiGuan(p, type);
      return;
    }
    wgUnlockApply(p, type, id);
    world.save();
    ackCode(ctx, 521, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 521 " + String(p.name) + " unlock type=" + String(type) + " id=" + id + " cost=" + (plan.cost ? plan.cost.tempId + "x" + String(plan.cost.count) : "-"));
  },
  523: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 523, -1, uuid); return; }
    const plan = wgWear(p, type, id);
    if (!plan.ok) {
      ackCode(ctx, 523, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 523 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + plan.reason);
      pushWaiGuan(p, type);
      return;
    }
    world.save();
    ackCode(ctx, 523, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 523 " + String(p.name) + " wear type=" + String(type) + " id=" + id);
  },
  525: (d, ctx, uuid) => {
    const p = ctx.player;
    const type = Number(d?.intValue ?? -1);
    const id = String(d?.strValue ?? "");
    if (!p) { ackCode(ctx, 525, -1, uuid); return; }
    const plan = wgUpgradePlan(p, type, id);
    if (!plan.ok || !plan.cost || !consumeItems(p, [plan.cost])) {
      ackCode(ctx, 525, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 525 " + String(p.name) + " type=" + String(type) + " id=" + id + " reject=" + (plan.ok ? "no-item:" + String(plan.cost?.tempId) : plan.reason));
      pushWaiGuan(p, type);
      return;
    }
    wgUpgradeApply(p, type, id);
    world.save();
    ackCode(ctx, 525, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 525 " + String(p.name) + " up type=" + String(type) + " id=" + id + " cost=" + plan.cost.tempId + "x" + String(plan.cost.count) + " lv=" + String(wgStateOf(p).items[id]?.lv ?? -1));
  },
  // 526 IdMsg{str:id} 卸下：头像拒绝（ChatManager 与 MTClueDialogueDlg 对 getUseingCfgByType(0) 无守卫）。
  526: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? "");
    if (!p) { ackCode(ctx, 526, -1, uuid); return; }
    const type = wgStateOf(p).items[id]?.type ?? -1;
    const plan = wgUnequip(p, id);
    if (!plan.ok) {
      ackCode(ctx, 526, -1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("WG 526 " + String(p.name) + " id=" + id + " reject=" + plan.reason);
      pushWaiGuan(p, type);
      return;
    }
    world.save();
    ackCode(ctx, 526, 0, uuid);
    pushWaiGuan(p, type);
    ctx.log("WG 526 " + String(p.name) + " unequip type=" + String(type) + " id=" + id);
  },
  // ---- 第 128 轮：佣兵 Yongbing 族 1001 / 1002 / 1003 / 1004 / 1005 / 1006 / 1007 / 1009 / 1010 ----
  // 框架在 server/src/yongbing.ts；客户端逐条契约见该文件头注释。
  // 1001 无包体 -> SoldierInfo：好友币/招募次数/队伍名（面板顶部、cacheRecruitNum 都吃这一帧）。
  1001: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const info = ybInfoPayload(p);
    ctx.send(1001, info, 0, uuid);
    ctx.log("YB 1001 " + String(p.name) + " coin=" + String(info.friendCoin) + "/" + String(info.friendCoinMax) + " num=" + String(info.recruitNum));
  },
  // 1002 IdMsg{str:队名} -> SoldierInfo：建队/改名（客户端 S2C_1002 code=0 时关建队面板回主面板）。
  1002: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const name = String(d?.str ?? "").trim();
    const st = ybStateOf(p);
    if (!name || name.length > 12) {
      ctx.send(1002, ybInfoPayload(p), 1, uuid);
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      ctx.log("YB 1002 " + String(p.name) + " bad-name=" + name);
      return;
    }
    st.name = name;
    world.save();
    ctx.send(1002, ybInfoPayload(p), 0, uuid);
    ctx.log("YB 1002 " + String(p.name) + " team=" + name);
  },
  // 1003 无包体 -> TeamDungeonMercenaryInfoList：出战列表（id = 地图 id）+ 6 个分组解锁态。
  1003: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybListPayload(p);
    ctx.send(1003, body, 0, uuid);
    ctx.log("YB 1003 " + String(p.name) + " teams=" + String(body.list.length));
  },
  // 1004 ApplyMercenary{mapId, partnerIds[5]} -> 列表：扣该图 loginGold（10002=money）并开出战窗口。
  1004: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const mapId = String(d?.mapId ?? "");
    const ids = Array.isArray(d?.partnerIds) ? d.partnerIds : [];
    const r = ybApply(p, mapId, ids);
    ctx.send(1004, r.body, r.ok ? 0 : 1, uuid);
    if (r.ok) {
      world.save();
      pushMoneyAll(ctx, p, uuid);
      ctx.send(1001, ybInfoPayload(p), 0, 0);
    } else {
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    ctx.log("YB 1004 " + String(p.name) + " map=" + mapId + " n=" + String(ids.length) + " ok=" + String(r.ok) + (r.ok ? " cost=" + String(r.cost) : " reason=" + r.reason));
  },
  // 1005 无包体（客户端发空包）-> 列表：把「已配阵容且当前不出战」的地图一键重新出战。
  1005: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = ybReRegAll(p);
    ctx.send(1005, r.body, r.ok ? 0 : 1, uuid);
    if (r.ok) {
      world.save();
      pushMoneyAll(ctx, p, uuid);
      ctx.send(1001, ybInfoPayload(p), 0, 0);
    } else {
      ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    ctx.log("YB 1005 " + String(p.name) + " ok=" + String(r.ok) + " count=" + String(r.count) + " cost=" + String(r.cost) + (r.ok ? "" : " reason=" + r.reason));
  },
  // 1006 IdMsg{str:地图 id} -> Partners：5 个伙伴 + 等长的技能方案（不足 5 人客户端无法出战）。
  1006: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? "");
    const body = ybPartnersPayload(mapId);
    ctx.send(1006, body, 0, uuid);
    ctx.log("YB 1006 " + String(ctx.player?.name ?? "?") + " map=" + mapId + " partners=" + String(body.players.length));
  },
  // 1007 无包体 -> SoldierRewardInfoList：出战日志（logTime 毫秒字符串），canReceive* 恒 0（1008 死号）。
  1007: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybRewardPayload(p);
    ctx.send(1007, body, 0, uuid);
    ctx.log("YB 1007 " + String(p.name) + " logs=" + String(body.logCount));
  },
  // 1009 无包体 -> SoldierTeamRankInfoList：佣兵榜（>=1 行，rank 连续）。
  1009: (_d, ctx, uuid) => {
    const p = ctx.player;
    const body = ybRankPayload(p as NonNullable<typeof p>);
    ctx.send(1009, body, 0, uuid);
    ctx.log("YB 1009 " + String(ctx.player?.name ?? "?") + " rows=" + String(body.list.length));
  },
  // 1010 Int3StrMsg{strValue:地图 id, intValue:页码, intValue2:min, intValue3:max} -> SoldierRecruitInfoList。
  1010: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const body = ybRecruitPayload(p, String(d?.strValue ?? ""), Number(d?.intValue ?? 0), Number(d?.intValue2 ?? 0), Number(d?.intValue3 ?? 0));
    // 第 189 轮 Batch-C3：收藏态按当前玩家回填（ybRecruitPayload 里 isCollect 写死 0）。
    for (const it of body.list) it.isCollect = trIsCollected(String(it.teamId), String(p.id)) ? 1 : 0;
    ctx.send(1010, body, 0, uuid);
    ctx.log("YB 1010 " + String(p.name) + " map=" + String(d?.strValue ?? "") + " page=" + String(d?.intValue ?? 0) + " total=" + String(body.totalNum));
  },
  // 634 ArenaRankInfo：ArenaFightDlg 刷新对手 / ArenaBattleView 战后刷新。
  634: (_d, ctx, uuid) => {
    ctx.send(634, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, uuid);
  },
  // 635 ArenaRankInfo：记录挑战关系，回合法非空帧触发 netFun onTZSuccess -> 战斗界面。
  635: (d, ctx, uuid) => {
    const p = ctx.player;
    const targetId = String(d?.str1 ?? '');
    if (p) {
      setChallenge(p.id, targetId);
      // 第 229 轮：先下发 637 逐帧载荷，再回 635 开战名单（顺序反了客户端 playBattle 拿不到 CombatList 会立刻关界面）。
      for (const c of ctxsOfPlayer(p.id)) c.push(637, pvpCombatPreview(p, targetId), 0, 0);
    }
    ctx.send(635, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, uuid);
    if (p) ctx.log('ARENA 635 ' + String(p.name) + ' target=' + (targetId || '-') + ' preview=637');
  },
  // 636 ChallengeLog：共享战报（无战报下发系统占位保非空帧）。
  636: (_d, ctx, uuid) => {
    ctx.send(636, challengeLogFor(ctx.player?.id), 0, uuid);
  },
  // 637 CombatLogList：netFun initCombatLit(e) 读 e.list，必须非空。
  637: (_d, ctx, uuid) => {
    const p = ctx.player;
    // 第 229 轮：回该玩家当前挑战关系对应的逐帧载荷（只读 peek，不消费 pending）。
    // 无挑战关系/无玩家时退化为单人空时间线，保持非空帧（客户端 initCombatLit 读 e.list）。
    if (p) ctx.send(637, pvpCombatPreview(p, peekChallenge(p.id) ?? ''), 0, uuid);
    else ctx.send(637, { list: [ { playerId: '', list: [] } ] }, 0, uuid);
  },
  // 638 FightResult：核心——结算一次挑战，攻击方 + 被挑战方（在线）各收一份双视角结果。
  638: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) { ctx.ack(638, uuid); return; }
    // 第 256 轮：642 回放播完后客户端 onFinish 会带 huifangId 发 638{str:duelId}。
    // 命中留档就回当年那份结果（按本人视角），**不再结算**：否则「反复看回放」= 反复刷积分/次数。
    // 正常挑战路径的 str 是空串（ArenaBattleView 里 huifangId 初始为 ''），不会走到这里。
    const replayId = String(d?.str ?? '').trim();
    const arc = replayId ? duelArchiveOf(replayId) : null;
    if (arc) {
      const mine = String(p.id) === String(arc.a.id) ? arc.attackerBody : arc.defenderBody;
      ctx.send(638, mine, 0, uuid);
      ctx.log('ARENA 638 replay ' + replayId + ' viewer=' + p.id + ' (no-settle)');
      return;
    }
    const targetId = takeChallenge(p.id);
    let defenderCtx: Ctx | undefined;
    let defenderRec: { id: string; name: string; lv: number; vocation: number } | null = null;
    if (targetId) {
      for (const c of liveCtxs) {
        if (c !== ctx && c.player && c.player.id === targetId) { defenderCtx = c; break; }
      }
      defenderRec = defenderCtx?.player ?? world.allPlayers().find((x) => x.id === targetId) ?? null;
    }
    const r = resolveDuel(p, defenderRec, isHot());
    ctx.send(638, r.attackerBody, 0, uuid);
    if (defenderCtx) {
      defenderCtx.send(638, r.defenderBody, 0, 0);
      defenderCtx.send(640, arenaStatusFor(defenderCtx.player?.id, isHot()), 0, 0);
      defenderCtx.send(643, shengyaFor(defenderCtx.player?.id), 0, 0);
    }
    ctx.send(640, arenaStatusFor(p.id, isHot()), 0, 0);
    ctx.send(643, shengyaFor(p.id), 0, 0);
    broadcastArenaRank();
    ctx.log('ARENA PVP duel ' + p.id + ' vs ' + r.defenderId + ' winner=' + r.winnerId);
    // 第 290 轮：每日任务 F_ArenaChallengeNum（TH016，3 次竞技场挑战）推进。
    // r318 Stage 2a：这条路径本身不落盘（pvpState 是进程级），日常进度必须自己 save，否则强退即丢。
    if (dailyPush(ctx, 'arena') > 0) world.save();
  },
  // 640 ArenaRankStatus：挑战次数/胜场读共享 pvpState。
  640: (_d, ctx, uuid) => {
    ctx.send(640, arenaStatusFor(ctx.player?.id, isHot()), 0, uuid);
  },
  // 643 ArenaShengYaStatus：生涯分/胜场读共享 pvpState。
  643: (_d, ctx, uuid) => {
    ctx.send(643, shengyaFor(ctx.player?.id), 0, uuid);
  },
  // 第 185 轮：本服竞技场里程碑领奖 639 / 购买挑战次数 641 / 生涯奖励领奖 644 / 跨服购买次数 971。
  // 三者都是回调式（无 resp 类型），只回 code；成功后按需补推 640 / 643 让客户端状态即时刷新。
  // 639 IntMsg{it:count}：winCount 达到 arenaChallengeData.count 才可领，奖励按表发放。
  639: (d, ctx, uuid) => {
    const p = ctx.player;
    const count = Number(d?.it ?? 0);
    const r = claimMilestone(p?.id, count);
    if (r.ok && p) {
      for (const rw of arenaRewardList(r.rewards)) grantFwItem(ctx, rw.id, rw.count);
      world.save();
      ctx.send(640, arenaStatusFor(p.id, isHot()), 0, 0);
    }
    ackCode(ctx, 639, r.ok ? 0 : -1, uuid);
    ctx.log('ARENA 639 milestone=' + String(count) + ' ok=' + String(r.ok) + ' reason=' + String(r.reason ?? ''));
  },
  // 641 IntMsg{it:购买次数}：本服补买挑战次数，价格取 arenaConstData.tiaoZhanBuy（货币 10004 绑钻）。
  641: (d, ctx, uuid) => {
    const p = ctx.player;
    const k = Number(d?.it ?? 0);
    const r = buyChallenge(p?.id, false, k, Number(p?.gold ?? 0));
    if (!r.ok || !p) {
      ackCode(ctx, 641, -1, uuid);
      ctx.log('ARENA 641 buy k=' + String(k) + ' reject=' + String(r.reason ?? '') + ' cost=' + String(r.cost));
    } else {
      p.gold = Math.max(0, Number(p.gold ?? 0) - r.cost);
      pushGoldAll(ctx, p, 0);
      world.save();
      ctx.send(640, arenaStatusFor(p.id, isHot()), 0, 0);
      ackCode(ctx, 641, 0, uuid);
      ctx.log('ARENA 641 buy k=' + String(r.count) + ' cost=' + String(r.cost) + ' canBuy=' + String(r.canBuyCount) + ' left=' + String(r.tiaozhanCount));
    }
  },
  // 644 IdMsg{str:arenaShengYaData.id}：生涯分达标才可领（客户端 tab4 的领取按钮）。
  644: (d, ctx, uuid) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const r = claimShengya(p?.id, id);
    if (r.ok && p) {
      for (const rw of arenaRewardList(r.rewards)) grantFwItem(ctx, rw.id, rw.count);
      world.save();
      ctx.send(643, shengyaFor(p.id), 0, 0);
    }
    ackCode(ctx, 644, r.ok ? 0 : -1, uuid);
    ctx.log('ARENA 644 shengya=' + id + ' ok=' + String(r.ok) + ' reason=' + String(r.reason ?? ''));
  },
  // 971 IntMsg{it:购买次数}：跨服补买挑战次数，价格取 crossTiaoZhanBuy；旧表无此号，空 ack。
  971: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 971, 0, uuid);
    const p = ctx.player;
    const k = Number(d?.it ?? 0);
    const r = buyChallenge(p?.id, true, k, Number(p?.gold ?? 0));
    if (!r.ok || !p) {
      ackCode(ctx, 971, -1, uuid);
      ctx.log('ARENA 971 buy k=' + String(k) + ' reject=' + String(r.reason ?? '') + ' cost=' + String(r.cost));
    } else {
      p.gold = Math.max(0, Number(p.gold ?? 0) - r.cost);
      pushGoldAll(ctx, p, 0);
      world.save();
      ctx.send(640, arenaStatusFor(p.id, isHot()), 0, 0);
      ackCode(ctx, 971, 0, uuid);
      ctx.log('ARENA 971 buy k=' + String(r.count) + ' cost=' + String(r.cost) + ' canBuy=' + String(r.canBuyCount) + ' left=' + String(r.tiaozhanCount));
    }
  },
  // 第 186 轮：975 Int2StrMsg{strValue:伙伴 playerMsg.id, intValue2:方案序号, intValue:0} 三人竞技伙伴技能方案（HOT-only，无 resp）
  975: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 975, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 975, -1, uuid);
    const partnerId = String(d?.strValue ?? '');
    const idx = Number(d?.intValue2 ?? 0) || 0;
    if (!partnerId) return ackCode(ctx, 975, -1, uuid);
    p.arenaPartnerProgram = { ...(p.arenaPartnerProgram ?? {}), [partnerId]: idx };
    world.save();
    ackCode(ctx, 975, 0, uuid);
    ctx.log('ARENA 975 program partner=' + partnerId + ' idx=' + String(idx));
  },
  // 第 186 轮：2051 IdMsg{str:npcId} -> IntStrMsg{strValue:npcId, intValue:功能组}（HOT-only）
  2051: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2051, 0, uuid);
    const body = npcStatusPayload(d?.str);
    ctx.send(2051, body, 0, uuid);
    ctx.log('FUBENNPC 2051 ' + body.strValue + ' status=' + String(body.intValue));
  },
  // 第 186 轮：2052 IdMsg{str:npcId} 「requestBoss」，无 resp（客户端点完直接关闭面板）
  2052: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2052, 0, uuid);
    ackCode(ctx, 2052, 0, uuid);
    ctx.log('FUBENNPC 2052 requestBoss ' + String(d?.str ?? ''));
  },
  // C2S_1 LoginAuthReq -> S2C_1 LoginAuthRes {openTime, serverTime, players[]}
  1: (d, ctx, uuid) => {
    const accountId = String(d?.accId ?? '');
    // v0.1 D3：ALLOW_ACC 留空=局域网自由建号；非空=仅放行白名单 accId。
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (allowAcc.length && !allowAcc.includes(accountId)) {
      ctx.log(`auth deny account=${accountId || '-'} (ALLOW_ACC)`);
      return ctx.send(1, null, -4, uuid);
    }
    ctx.accountId = accountId;
    const players = world.listByAccount(accountId);
    // 第 282 轮：兜底救出卡在剧情图的存档。剧情看完（plotDone=2）却仍停在 jq1001 的档
    //   （上次在过场里直接杀进程/断线）在登录时按官方落点拉回出生图，否则那块图没有瓦片，永远黑屏。
    for (const pl of players) {
      if (Number(pl.plotDone) === 2 && String(pl.mapId ?? '') === PLOT_MAP) {
        const home = getMap(PLOT_HOME_MAP);
        pl.mapId = PLOT_HOME_MAP;
        pl.x = Number(home?.x ?? pl.x ?? 0);
        pl.y = Number(home?.y ?? pl.y ?? 0);
        world.save();
        ctx.log(`PLOT FIX stuck plot map player=${pl.id} -> ${PLOT_HOME_MAP} at ${pl.x},${pl.y}`);
      }
    }
    const now = Date.now();
    ctx.log(`auth account=${accountId} players=${players.length}`);
    ctx.send(1, { openTime: now, serverTime: now, players: players.map(authPlayer) }, 0, uuid);
  },

  // C2S_5 ping (IdMsg{str}) -> S2C_5 IdMsg{str: server time}; uuid must echo
  5: (_d, ctx, uuid) => ctx.send(5, { str: String(Date.now()) }, 0, uuid),

  // C2S_2 CreatePlayerReq -> S2C_2 LoginAuthRes with the new role list
  2: (d, ctx, uuid) => {
    if (!ctx.accountId) return ctx.send(2, null, -4, uuid);
    const p = world.create({
      accountId: ctx.accountId,
      name: String(d?.name ?? 'hero'),
      race: Number(d?.race ?? 1),
      vocation: Number(d?.vocation ?? 1),
      sex: Number(d?.sex ?? 1),
    });
    // v0.1 D4：新号默认跳过主线剧情（plotDone=2），S2C_3.lookPlot 直接给 2。
    if (process.env.NEW_ROLE_SKIP_PLOT === '1') {
      p.plotDone = 2;
      world.save();
      ctx.log(`NEW ROLE skip plot ${p.id}`);
    }
    // v0.1：1 级新号出生即穿训练用剑 + 小盾牌，否则裸装攻击 10 打不过出生点外的 1 级怪
    //（MuMu 实测 2026-12-03：裸装 100HP 被 3 只鼠人围死）。只在 beta 环境变量开启，不碰 189 门禁。
    if (process.env.NEW_ROLE_STARTER_KIT === '1') {
      p.items.push(
        // 客户端装备背包维度是 pteEquipBag=4（不是 2/3；2/3 是 bodyEquip1/2 已穿页）。
        // 放 bag 4 才会被 C2S_8 it=4 取到并在角色面板「装备」页显示，玩家再点穿。
        { uuid: `kit-w-${p.id}`, tempId: 'E01000001', count: 1, bag: 4, slot: 0 },
        { uuid: `kit-s-${p.id}`, tempId: 'E00000004', count: 1, bag: 4, slot: 1 },
      );
      (p as PlayerRecord & { equipUse?: number }).equipUse = 2;
      world.save();
      ctx.log(`NEW ROLE starter kit ${p.id} weapon=E01000001 shield=E00000004`);
    }
    ctx.log(`created ${p.id} ${p.name} race=${p.race} voc=${p.vocation}`);
    // 第 189 轮 Batch-B3c：创角请求自带邀请码（CreatePlayerReq.yqm），角色建好后落绑定。
    const yqmCode = String((d as { yqm?: unknown })?.yqm ?? '').trim().toUpperCase();
    if (isHot() && yqmCode) {
      const inv = dspBindInvite(p, yqmCode, { players: world.allPlayers() });
      ctx.log(`Invite bind ${p.id} code=${yqmCode} -> ${inv.ok ? 'ok:' + String(inv.invitedBy ?? '') : 'reject ' + String(inv.code ?? '') + ' ' + String(inv.reason ?? '')}`);
    }
    const now = Date.now();
    ctx.send(2, {
      openTime: now, serverTime: now,
      players: world.listByAccount(ctx.accountId).map(authPlayer),
    }, 0, uuid);
  },

  // ---- 第 189 轮 Batch-B3c：1132 创角邀请码校验（IdMsg{str} → 无 resp，只能 ackCode）----
  // 发生在创角页，ctx.player 基本恒为 null；真正的绑定落在 2: 创建角色的 yqm 字段。
  1132: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1132, 0, uuid);
    const code = String((d as { str?: unknown })?.str ?? '').trim().toUpperCase();
    if (!dspInviteCodeValid(code)) return ackCode(ctx, 1132, -4, uuid);
    const p = ctx.player;
    if (p && code === dspInviteCode(p)) return ackCode(ctx, 1132, 10600, uuid);
    if (!dspResolveCode(world.allPlayers(), code)) return ackCode(ctx, 1132, 10600, uuid);
    ackCode(ctx, 1132, 0, uuid);
    ctx.log('Invite 1132 validate ok code=' + code);
  },
  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  // C2S_3 IdMsg{str: roleId} -> S2C_3 LoginPlayerRes, then the 8 bag replies + S2C_4
  3: (d, ctx, uuid) => {
    const rid = String(d?.str ?? '');
    // 第 189 轮：同一角色还有别的在线连接 → 先发 S2C_37（重连握手，客户端回 C2S_38 全量回放）。
    // 只在登录这条路上发；38 再发 37 会 37→38→37 死循环。
    if (rid && ctxsOfPlayer(rid).some((c) => c !== ctx)) ctx.send(37, wvMapChangeRes(), 0, 0);
    return enterRole(ctx, rid, uuid);
  },
  // C2S_35：断线/切后台恢复握手（ReLoginManager 订阅 S2C_37 code==0 后才发 C2S_38 全量恢复）。
  // 先回 S2C_37 并在新 WS 上补齐 ctx.accountId，不提前 enterRole（避免与紧随其后的 C2S_38 双重进入）。
  35: (d, ctx, uuid) => {
    const rid = String(d?.reconnetUseId || ctx.player?.id || '');
    const p = rid ? world.byId(rid) : undefined;
    if (!p) {
      ctx.log(`RELOGIN 35 reject unknown role=${rid}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    // v0.1 D3：重连握手必须与存档归属一致，且同样受 ALLOW_ACC 约束；
    // 客户端 d.accId 只用于一致性校验，绝不作为新的身份来源。
    const owner = String(p.accountId ?? '');
    const claim = String(d?.accId ?? '');
    const allowAcc = String(process.env.ALLOW_ACC ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (claim && claim !== owner) {
      ctx.log(`RELOGIN 35 reject account mismatch claim=${claim} owner=${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (allowAcc.length && !allowAcc.includes(owner)) {
      ctx.log(`RELOGIN 35 reject account=${owner} (ALLOW_ACC)`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (ctx.accountId && ctx.accountId !== owner) {
      ctx.log(`RELOGIN 35 reject cross-account ${ctx.accountId} -> ${owner}`);
      return ctx.send(37, wvMapChangeRes(), -4, uuid);
    }
    if (!ctx.accountId) ctx.accountId = owner;
    ctx.reconnectRoleId = p.id;
    ctx.log(`RELOGIN 35 ok role=${p.id} ${p.name} conn=#${ctx.connId} -> S2C_37`);
    ctx.send(37, wvMapChangeRes(), 0, 0);
  },
  // C2S_38：ReLoginManager.requestResetData() 回调帧；重放 enterRole(viaReconnect=true，不推 S2C_49) 后再回 ack。
  38: (d, ctx, uuid) => {
    const rid = String(d?.str || ctx.player?.id || ctx.reconnectRoleId || '');
    enterRole(ctx, rid, 0, { viaReconnect: true });
    ackCode(ctx, 38, ctx.player ? 0 : -4, uuid);
  },

  // C2S_8 IntMsg{it: bagId} -> S2C_8 ItemsResp
  8: (d, ctx, uuid) => {
    const it = Number(d?.it ?? 0);
    // v0.1：登录首批 C2S_8 在 ItemManager._init() 之前到达会被清空（装备/背包全空）。
    // 首批延迟 1.2s 再回，保证 initItemInfo 落在 _init 之后；后续翻包/变更立即回。
    const first = !ctx.bagsAnswered.has(it);
    ctx.bagsAnswered.add(it);
    const reply = () => {
      const bagItems = ctx.player ? ctx.player.items.filter((it2) => effectiveBag(it2) === it) : [];
      const bagView = it === 5
        ? bagItems.map((it2) => (typeof it2.slot === 'number' && it2.slot >= 0 ? it2.slot : 0))
        : slotViewOf(bagItems, it);
      const items = ctx.player
        ? bagItems.map((it2, i) => bagItemInfoOf(it2, effectiveBag(it2), bagView[i], ctx.player!.createdAt, { forList: true }))
        : [];
      ctx.send(8, { weidu: it, items }, 0, uuid);
      if (ctx.bagsAnswered.size >= BAG_IDS.length && !ctx.extPushed) pushExtend(ctx);
    };
    if (first) setTimeout(reply, 1200);
    else reply();
  },

  // C2S_22 ReliveReq{type}：客户端复活面板按钮（0=原地复活 / 其他=付费/回城）
  // 客户端 ReliveBianQiangDlg.sendRelive 用 sendMsgCallBack 发，回调按 uuid 匹配，
  // 所以响应必须回显请求 uuid，否则面板不会关闭。
  22: (d, ctx, uuid) => {
    if (!ctx.player) return;
    const type = Number(d?.type ?? 0);
    const p = ctx.player;
    const mapId = String(p.mapId ?? '');
    // 第 269 轮：安全复活（type!=0）在副本里必须「复活 + 离开副本」，否则回到首领堆里 2 秒再死，
    // 形成死亡循环（真机实测：暗熔之国 f1011 原地复活 3 次全部秒死）。原地复活（type==0）保持原地。
    if (type !== 0 && (isCopyMap(mapId) || isActFuBen(mapId) || fwIsTeamMap(mapId))) {
      revivePlayer(ctx, `client type=${type} exit`, undefined);
      const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
      const oldRoom = String(ctx.roomId ?? '');
      ctx.roomId = undefined;
      enterMapAt(ctx, back, NaN, NaN, uuid);
      leaveRoomInstanceOnExit(ctx, oldRoom);
      if (oldRoom && mapId !== back) broadcastCopyViewAt(mapId, oldRoom, String(p.id), String(p.guild?.id ?? ''));
      ctx.log(`RELIVE EXIT ${mapId} -> ${back}`);
      return;
    }
    revivePlayer(ctx, `client type=${type}`, uuid);
  },

  // C2S_52 EquipPutOnReq{uuid, currIndexX/Y(来源格), tarIndexX/Y(目标格)}：穿装备
  // 客户端装备包维度是 4，身上是 2(bodyEquip1)/3(bodyEquip2)；这里只改 bag 字段并回 S2C_10
  52: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => x.uuid === uuid);
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const info = isEquipId(it.tempId) ? getEquip(it.tempId) : null;
    const cx = Number(d?.currIndexX ?? it.bag ?? 0);
    const cy = Number(d?.currIndexY ?? 0);
    // 从物品 tips 直接点「穿戴」时客户端发 tarIndexX/tarIndexY = -1/-1，
    // 目标槽要靠装备表解：pType 是装备页（2=bodyEquip1 / 3=bodyEquip2），place 是格子序号。
    let tx = Number(d?.tarIndexX ?? 2);
    let ty = Number(d?.tarIndexY ?? 0);
    if (tx < 0 || ty < 0) {
      tx = info?.pType ?? 2;
      ty = info?.place?.[0] ?? 0;
    }
    // 目标格若已有装备，先换下来回装备包
    // 第 225 轮 P0：换下的装备原来只改 bag=4 不改 slot（还留着身上 0..15 的格号），
    // 帧里又写死 currIndexY: 0，既覆盖装备包第 0 格又和存档坐标分叉。改为显式分配空位。
    const occupied = p.items.find((x) => x !== it && x.bag === tx && (x.slot ?? -1) === ty);
    it.bag = tx;
    it.slot = ty;
    let occupiedSlot = -1;
    if (occupied) {
      occupiedSlot = firstFreeSlot(p.items.filter((x) => x !== occupied), 4);
      occupied.bag = 4;
      occupied.slot = occupiedSlot;
    }
    world.save();
    ctx.log(`EQUIP PUTON ${it.tempId} ${info?.name ?? ''} bag ${cx}#${cy} -> ${tx}#${ty}`);
    // r317：回包必须带**这件装备**的实例属性，不能只发表值。改前这里取 info.needLv/zhanli/mainAttr，
    // 而 random=1 的 4088 行表里 needLv=1、zhanli 空、mainAttr 空 ⇒ 一件 lv9/战力 40 的掉落实例，
    // 客户端收到的 S2C_10 会把它刷成「Lv.1 / 战力 0 / 无属性」空壳（真机详情页回退）。
    // 统一走 bagItemInfoOf（r313 就有的正确优先级：random → ItemRecord.mainAttr → 表）。
    const infoOut = bagItemInfoOf(it, tx, ty, p.createdAt, { forList: true, withTar: true });
    const delList = [{ uuid: it.uuid, tempId: it.tempId, count: it.count, currIndexX: cx, currIndexY: cy }];
    const addList: Record<string, unknown>[] = [infoOut];
    // 换下的旧件同样要带实例属性（改前只有 mainAttr: []，旧件在装备包里会显示成无属性）
    if (occupied) addList.push(bagItemInfoOf(occupied, 4, occupiedSlot, p.createdAt, { withTar: true }));
    ctx.send(10, { addList, delList, uptList: [], operate: 1 }, 0, 0);
    // 战力/属性回流（客户端会用 S2C_11 刷新 HUD）
    const r = applyExp(p, 0);
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
  },

  // C2S_51 EquipTakeOffReq{uuid, currIndexX/Y}：脱装备，回到装备包维度 4
  51: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => x.uuid === uuid);
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const cx = Number(d?.currIndexX ?? it.bag ?? 0);
    const cy = Number(d?.currIndexY ?? it.slot ?? 0);
    // 第 225 轮 P0：原来硬编码 slot=0，每脱一件都塞装备包第 0 格（客户端 addList 直接覆盖）。
    const slot4 = firstFreeSlot(p.items.filter((x) => x !== it), 4);
    it.bag = 4;
    it.slot = slot4;
    world.save();
    ctx.log(`EQUIP TAKEOFF ${it.tempId} bag ${cx}#${cy} -> 4#${slot4}`);
    // r317：脱装回包同样要带实例属性（改前 mainAttr: [] ⇒ 脱下的实例在装备包里变空壳）
    ctx.send(10, {
      addList: [bagItemInfoOf(it, 4, slot4, p.createdAt, { withTar: true })],
      delList: [{ uuid: it.uuid, tempId: it.tempId, count: it.count, currIndexX: cx, currIndexY: cy }],
      uptList: [], operate: 1,
    }, 0, 0);
    // 第 287 轮（Slice 3）：脱装后必须补 S2C_11。客户端 PlayerAttrChangeManager 只消费
    // S2C_11，不在本地重算（client-hot/PlayerAttrChangeManager.ts 的 updateAttr），
    // 原来只有 52 穿上时推属性、51 脱下不推，属性面板会一直显示穿着的加成。
    const r = applyExp(p, 0);
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
  },

  // ── 银行/仓库（第 78 轮）──────────────────────────────────────────────
  // 551 bankCQ{type:1 存入 / 0 取出, id:itemUuid, tabIndex:页}：银行只收装备，位移走 S2C_10。
  551: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(551, uuid);
    const id = String(d?.id ?? '');
    const deposit = Number(d?.type ?? 1) === 1;
    const page = Number(d?.tabIndex ?? 0);
    const r = deposit ? depositToBank(p, id, page) : withdrawFromBank(p, id);
    if (!r.ok) {
      ctx.log(`BANK 551 ${deposit ? '存入' : '取出'} 拒绝: ${r.reason}`);
      return ctx.ack(551, uuid);
    }
    world.save();
    ctx.send(10, moveFrame(r.item, r.fromBag, r.fromSlot), 0, 0);
    ctx.log(`BANK ${deposit ? '存入' : '取出'} ${r.item.tempId} ${r.fromBag}#${r.fromSlot} -> ${r.toBag}#${r.toSlot} (页 ${page})`);
    ctx.ack(551, uuid);
  },
  // 552（无载荷）→ BankTabList{list:IntStr2Msg[]}：只回已解锁页，客户端自己补「锁着的那一页」占位
  552: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(552, { list: [] }, 0, uuid);
    const list = bankTabList(p);
    ctx.send(552, { list }, 0, uuid);
    ctx.log(`BANK 页列表 ${list.length} 页: ${list.map((x) => `${x.intValue}=${x.strValue}/${x.strValue2}`).join(' ')}`);
  },
  // 553 IntStrMsg{intValue:页}：解锁下一页，代价取 yinHangData（type 0 绑钻 10004 / type 1 储物契约）
  553: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(553, uuid);
    const st = bankStateOf(p);
    const defs = bankPages();
    const page = Number(d?.intValue ?? st.unlocked);
    if (page !== st.unlocked || page >= defs.length) {
      ctx.log(`BANK 553 解锁拒绝: 请求页 ${page}，下一未解锁页 ${st.unlocked}，总页数 ${defs.length}`);
      return ctx.ack(553, uuid);
    }
    const def = defs[page];
    if (def.costGold > 0) {
      if (p.gold < def.costGold) {
        ctx.log(`BANK 553 解锁拒绝: 绑钻不足 ${p.gold} < ${def.costGold}`);
        ctx.send(20, { errorNum: -1, param: ['绑钻不足'] }, 0, 0);
        return ctx.ack(553, uuid);
      }
      p.gold -= def.costGold;
      pushAttrs(ctx, p.id, [{ key: ATT.gold, value: String(p.gold) }]);
    }
    if (def.costItemId && def.costItemCount > 0) {
      if (!consumeItems(p, [{ tempId: def.costItemId, count: def.costItemCount }])) {
        ctx.log(`BANK 553 解锁拒绝: 道具不足 ${def.costItemId} x${def.costItemCount}`);
        ctx.send(20, { errorNum: -1, param: ['储物契约不足'] }, 0, 0);
        return ctx.ack(553, uuid);
      }
      pushItemStock(ctx, p, def.costItemId);
    }
    st.unlocked = page + 1;
    setBankState(p, st);
    world.save();
    ctx.log(`BANK 解锁第 ${page} 页「${def.name}」 -> 已解锁 ${st.unlocked} 页（花费 绑钻${def.costGold} / ${def.costItemId || '-'}x${def.costItemCount}）`);
    ctx.ack(553, uuid);
  },
  // 554 IntStr2Msg{intValue:页, strValue:新页名, strValue2:图标id}：改名/改图标。
  // 同一 id 也用于服务端 → 客户端的「刷新页列表」通知（S2C_554{intValue:0}），
  // msgmap 里 554 没有响应类型，所以推送走 ctx.push（encodePush 回退请求类型）。
  554: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(554, uuid);
    const st = bankStateOf(p);
    const page = Number(d?.intValue ?? 0);
    const name = String(d?.strValue ?? '').trim();
    const iconId = String(d?.strValue2 ?? '').trim();
    if (!Number.isFinite(page) || page < 0 || page >= st.unlocked) {
      ctx.log(`BANK 554 改名拒绝: 页 ${page} 未解锁（已解锁 ${st.unlocked}）`);
      ctx.send(20, { errorNum: -1, param: ['该页未解锁'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    if (!name || name.length > 12) {
      ctx.log(`BANK 554 改名拒绝: 页名长度 ${name.length}（要求 1..12）`);
      ctx.send(20, { errorNum: -1, param: ['页名需 1-12 个字'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    if (!bankIconIds().has(iconId)) {
      ctx.log(`BANK 554 改名拒绝: 图标 id ${iconId} 不在 yinHangIconData`);
      ctx.send(20, { errorNum: -1, param: ['图标不存在'] }, 0, 0);
      return ctx.ack(554, uuid);
    }
    st.pages[page] = { name, iconId };
    setBankState(p, st);
    world.save();
    ctx.log(`BANK 改名 页${page} -> 「${name}」 图标 ${iconId}`);
    ctx.ack(554, uuid);
    // 通知同一个 BankDlg 刷新页列表（客户端 S2C_554 处理器：0==intValue → getPageData()）
    ctx.push(554, { intValue: 0, strValue: '', strValue2: '' });
  },
  // 555 Int2Msg{it1:bank(6), it2:页}：一键清空该页（全部搬回装备包/背包）
  555: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.ack(555, uuid);
    const page = Number(d?.it2 ?? 0);
    const bankBag = Number(d?.it1 ?? BANK_BAG);
    if (bankBag !== BANK_BAG) ctx.log(`BANK 555 注意: it1=${bankBag}（客户端传${BANK_BAG}）`);
    const { moved, blocked } = clearBankPage(p, page);
    if (!moved.length) {
      ctx.log(`BANK 555 清空页${page}: 该页没有可搬走的道具（受阻 ${blocked.length}）`);
      return ctx.ack(555, uuid);
    }
    world.save();
    ctx.send(10, {
      addList: moved.map(({ item: it }) => ({
        tempId: it.tempId, uuid: it.uuid, count: it.count, createTime: String(Date.now()),
        currIndexX: it.bag ?? 0, currIndexY: it.slot ?? 0,
        tarIndexX: it.bag ?? 0, tarIndexY: it.slot ?? 0, isBind: 1, isLock: 0,
      })),
      delList: moved.map(({ item: it, fromSlot }) => ({ tempId: it.tempId, uuid: it.uuid, count: it.count, currIndexX: BANK_BAG, currIndexY: fromSlot })),
      uptList: [], operate: 1,
    }, 0, 0);
    ctx.log(`BANK 555 清空页${page}: 搬回 ${moved.length} 件${blocked.length ? `，背包满留下 ${blocked.length} 件` : ''}`);
    ctx.ack(555, uuid);
  },

  // C2S_421 IdMsg{str:taskId}：在 NPC 那里接任务（手动接支线/重复任务；主线由服务端自动接，见 autoAcceptMainlineTasks）
  421: (d, ctx) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const def = getTask(id);
    if (!p || !def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if ((p.doneTasks ?? []).includes(id)) return ctx.send(20, { errorNum: -1, param: ['该任务已完成'] }, 0, 0);
    acceptTaskCore(ctx, p, id, 'C2S_421');
  },

  // C2S_422 IdMsg{str:taskId}：提交已完成的任务
  422: (d, ctx) => {
    const p = ctx.player;
    const id = String(d?.str ?? '');
    const def = getTask(id);
    // 第 290 轮（Slice 5）：每日任务（type=3，TH*）走独立台账，不占 p.tasks 列表 ——
    //   客户端 MeiRiRenWuDlg 的 btnLingQu 发的就是 C2S_422{str:'THxxx'}（源码逐字：
    //   bindNodeClick(w,()=>{h.sendMsg(_.C2S_422,{str:i.config.id})})），而它们从不在 p.tasks 里。
    //   领取只发活跃度（finishResultPars），不 grantReward；领完置 status=3 让客户端显示「已完成」。
    if (p) {
      const dres = dailyClaim(p, id, Date.now());
      if (dres.reason !== 'not-daily') {
        if (!dres.ok) {
          ctx.send(20, { errorNum: -1, param: [] }, 0, 0);
          ctx.log('DAILY CLAIM REJECT ' + id + ' ' + dres.reason);
          return;
        }
        const now = Date.now();
        const hyd = hyAddHyd(p, dres.hyd, now);
        world.save();
        ctx.send(422, { id, strs: [] }, 0, 0);
        // 客户端 btnLingQu 用的是 sendMsg（无回调），不会自己再拉 424；这里主动补一帧面板，
        // 让「已完成」状态、活跃度条、可领红点当帧刷新。
        ctx.send(424, hyPanel(p, now), 0, 0);
        ctx.log('DAILY CLAIM ' + id + ' hyd+' + dres.hyd + ' => day=' + hyd.day + ' week=' + hyd.week);
        pushRedPoint(ctx);
        return;
      }
    }
    if (!p || !def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const t = (p.tasks ?? []).find((x) => x.id === id);
    if (!t) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    // 第 288 轮（Slice 4）：提交必须真的「可提交」。以前无条件放行 —— 客户端一个过期包、
    //   或者 423 还没到就点了提交按钮，服务端照样发奖，等于跳过整条任务进度。
    //   现在按服务端状态机拒绝，并回 S2C_20 让客户端弹提示（客户端 submitTaskCallBack 只认 code==0）。
    const gsub = goalOf(def);
    const subCount = Array.isArray(t.count) ? Number(t.count[0] ?? 0) : 0;
    if (t.status !== TASK_COMPLETE) {
      ctx.send(20, { errorNum: -1, param: ['任务尚未完成'] }, 0, 0);
      ctx.log('TASK SUBMIT REJECT ' + id + ' status=' + t.status + ' count=' + subCount + '/' + gsub.need + ' kind=' + gsub.kind);
      return;
    }
    // 第 288 轮：F_SubmitItem（交物品，69 行）在提交时真的扣道具。
    //   finishConditionPars 形如 `I0050001,3`（tempId,count），goalOf 已解析成 state:'item'/arg/need。
    //   扣完要推 S2C_10 增量：剩余堆走 uptList（curr==tar），扣空的格走 delList，否则客户端数量停在旧值。
    if (gsub.kind === 'state' && gsub.state === 'item') {
      const tempId = String(gsub.arg ?? '');
      const needN = Math.max(1, Number(gsub.need) || 1);
      const snap = (p.items ?? []).filter((it) => it.tempId === tempId)
        .map((it) => ({ uuid: String(it.uuid ?? ''), count: Number(it.count ?? 0), bag: Number(it.bag ?? 0), slot: Number(it.slot ?? 0) }));
      if (!consumeItems(p, [{ tempId, count: needN }])) {
        ctx.send(20, { errorNum: -1, param: ['道具不足'] }, 0, 0);
        ctx.log('TASK SUBMIT REJECT ' + id + ' items ' + tempId + ' need=' + needN + ' have=' + countItem(p, tempId));
        return;
      }
      const left = new Map((p.items ?? []).filter((it) => it.tempId === tempId).map((it) => [String(it.uuid ?? ''), Number(it.count ?? 0)]));
      const delList: Record<string, unknown>[] = [];
      const uptList: Record<string, unknown>[] = [];
      for (const s of snap) {
        const c = left.get(s.uuid);
        if (c == null || c <= 0) delList.push({ tempId, uuid: s.uuid, count: s.count, currIndexX: s.bag, currIndexY: s.slot });
        else if (c !== s.count) uptList.push({ tempId, uuid: s.uuid, count: c, currIndexX: s.bag, currIndexY: s.slot, tarIndexX: s.bag, tarIndexY: s.slot, isBind: 1, isLock: 0 });
      }
      if (delList.length || uptList.length) ctx.send(10, { addList: [], delList, uptList, operate: 1 }, 0, 0);
      ctx.log('TASK SUBMIT CONSUME ' + id + ' ' + tempId + ' x' + needN + ' del=' + delList.length + ' upt=' + uptList.length);
    }
    t.status = TASK_PASSED;
    p.tasks = p.tasks!.filter((x) => x.id !== id);
    if (!(p.doneTasks ?? []).includes(id)) p.doneTasks = [...(p.doneTasks ?? []), id];
    // 第 172 轮：完成任务给每日 / 每周活跃度（425 的数据来源之一，封顶见 springdaily.ts）
    hyAddTask(p, Date.now());
    // 第 188 轮：同一任务也给战令活跃度（426 zlHyd 的来源）
    zhanLingAddPoints(p, Date.now());
    grantReward(ctx, def);
    world.save();
    ctx.log(`TASK SUBMIT ${id} ${def.name}`);
    ctx.send(422, { id, strs: [] }, 0, 0);
    // 下一环直接变可接
    const next = def.nextTask;
    if (next && getTask(next)) {
      if (!(p.acceptable ?? []).includes(next) && !(p.doneTasks ?? []).includes(next)) {
        p.acceptable = [...(p.acceptable ?? []), next];
      }
      world.save();
      ctx.send(428, { str: next }, 0, 0);
      // 第 288 轮（Slice 4）：主线链自动续接 —— 官服玩家提交完任务后，下一环直接出现在「进行中」，
      //   而不是停在「可接任务」等玩家去点 NPC（抓包里 C2S_421 恒 0 帧）。
      autoAcceptMainlineTasks(ctx, p);
    }
  },

  // C2S_55 PickMsg{uuid[]}：拾取地面掉落。回包 uuid 是「还没捡起来的」，空数组表示全捡完。
  53: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const weidu = Number(d?.weidu) || 2;
    const buwei = Number(d?.buwei) || 0;
    const cur = strengthLvOf(p, weidu, buwei);
    // 53 是「刷新」号，不只是「成功」号：客户端 RoleQiangHuaView.onClickQianghua 的回包里遍历
    // t.list 读 buwei/lv，只有回包才会把界面刷成服务端真实等级。所以失败分支也必须回 53（带当前 lv），
    // 否则材料/等级/金币不足时该号整族无回包 —— 界面上强化等级停在旧值，探针也只能看到一条错误帧。
    const replyLv = (lv: number) =>
      ctx.send(
        53,
        isHot()
          ? {
              list: [{
                weidu, buwei, lv,
                verNum: Number(d?.verNum ?? 0),
                playerId: String(d?.playerId ?? ''),
                type: Number(d?.type ?? 0),
              }],
            }
          : { weidu, buwei, lv },
        0,
        uuid,
      );
    const fail = (msg: string) => {
      ctx.send(20, { errorNum: -1, param: [msg] }, 0, uuid);
      replyLv(cur);
    };
    // r322 Stage 1（P0-3）：**按 d.count 连升**（客户端「强化 N 次」一次发 count，改前只升 1 级且照扣一次费），
    // 并显式用 MAX_STREN_LV 卡顶（改前只靠 costOf 未命中兜底，表里 Lv600 是满级哨兵，命中不了就静默返回）。
    const want = Math.max(1, Math.min(100, Math.trunc(Number(d?.count ?? 1)) || 1));
    p.strengLvs = p.strengLvs ?? {};
    let lv = cur;
    let spentGold = 0;
    let spentPart = 0;
    let lastErr = '';
    for (let n = 0; n < want; n++) {
      if (lv >= MAX_STREN_LV) { lastErr = '强化已满级'; break; }
      const row = costOf(weidu, lv);
      if (!row) { lastErr = '强化已满级'; break; }
      if (row.needLv > p.lv) { lastErr = `需要等级 ${row.needLv}`; break; }
      if (row.gold > p.money) { lastErr = '绑金不足'; break; }
      const part = row.parts[buwei];
      const need = part ? [{ tempId: part.tempId, count: part.count }] : [];
      if (!consumeItems(p, need)) { lastErr = `材料不足（需要 ${part?.tempId} x${part?.count}）`; break; }
      p.money -= row.gold;
      spentGold += row.gold;
      if (part) spentPart += 1;
      lv += 1;
      // 第 290 轮：每日任务 F_EquipStreng（TH005，5 次装备强化）推进（每成功 1 级算 1 次）。
      dailyPush(ctx, 'strengthen');
    }
    if (lv === cur) return fail(lastErr || '强化失败');
    p.strengLvs[`${weidu}:${buwei}`] = lv;
    // r318 Stage 2a：dailyPush 挂在上面的成功分支里，world.save 之前 —— 进度不会等下轮存档。
    world.save();
    // 强化改的是「部位等级」，没有单件回包可推；属性侧必须带 zhanli（D4）与按部位分流的强化加成（D6）。
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, equipUseBags(p)),
    }), uuid);
    ctx.send(10, { addList: [], delList: [], uptList: [], operate: 1 }, 0, 0);
    // OLD StrengthResp{weidu,buwei,lv}；HOT 1.0.482 StrengthResps{list:[StrengthRespVer]}，
    // RoleQiangHuaView.onClickQianghua 回调遍历 t.list 读 i.buwei/i.lv，verNum/playerId/type 原样回显请求。
    replyLv(lv);
    console.log(`${ts()} [#${ctx.connId}] STREN ${weidu}:${buwei} ${cur} -> ${lv} (+${lv - cur}) gold=${spentGold} parts=${spentPart}${lastErr ? ' stop=' + lastErr : ''}`);
  },

  55: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const want = (Array.isArray(d?.uuid) ? d.uuid : []) as string[];
    const addList: Record<string, unknown>[] = [];
    const uptList: Record<string, unknown>[] = [];
    const removed: string[] = [];
    let gotMoney = 0;
    for (const id of want) {
      // r320 Stage 2（拍板 3）：单线程同步 get + delete 原子摘除。
      // 两连接并发拾同一 uuid 时，只有先到者能拿到 drop，后到者 get 落空直接 continue —— 从根上杜绝复制。
      const drop = ctx.drops.get(id);
      if (!drop) continue;
      ctx.drops.delete(id);
      removed.push(id);
      // r309 官服：钱是可拾取掉落物（tId 10002 绑钻 / 10003 金币），拾取时才入账
      if (drop.tId === '10002' || drop.tId === '10003') {
        if (drop.tId === '10002') p.money += drop.count; else p.gold += drop.count;
        gotMoney += drop.count;
        continue;
      }
      if (isEquipId(drop.tId)) {
        const slot = firstFreeSlot(p.items, 4);
        // r316 Stage 2：把击杀时掷出的装备实例属性落进存档（random/ itemLv/ zhanli），
        // bagItemInfoOf 优先读实例属性；没有实例（GM addDrop 回放夹具）时仍回落配置表。
        const rec: ItemRecord = { uuid: id, tempId: drop.tId, count: drop.count, bag: 4, slot, itemLv: drop.itemLv, random: drop.random };
        p.items.push(rec);
        addList.push(bagItemInfoOf(rec, 4, slot, p.createdAt, { withTar: true }));
        continue;
      }
      let rec = p.items.find((it) => it.tempId === drop.tId && (it.bag ?? 0) === 0);
      if (rec) {
        rec.count += drop.count;
        uptList.push(itemEntry(rec, { isBind: 1, isLock: Number(rec.lock ?? 0), isRandomAttr: 0 }));
      } else {
        const slot = firstFreeSlot(p.items, 0);
        rec = { uuid: id, tempId: drop.tId, count: drop.count, bag: 0, slot };
        p.items.push(rec);
        addList.push(bagItemInfoOf(rec, effectiveBag(rec), slot, p.createdAt, { withTar: true }));
      }
    }
    world.save();
    // 官服拾取四连帧顺序（20261124-s1 三次拾取实测）：21（移除地上实体）→ 10（入包）→ 15（货币）→ 55（回执）。
    // r320 Stage 2：地面掉落场景共享 —— 移除帧要广播给同场景所有人，否则别人屏幕上还留着已捡走的掉落物。
    // 拾取者本人仍在最前面收到 21，四连帧顺序不变。
    if (removed.length) broadcastDropRemoval(ctx, removed);
    if (addList.length || uptList.length) {
      ctx.send(10, { addList, delList: [], uptList, operate: 0 }, 0, 0);
      const cardIds = new Set<string>();
      for (const e of [...addList, ...uptList]) {
        const tid = String(e.tempId ?? '');
        if (tid && !cardIds.has(tid)) { cardIds.add(tid); pushCardItemCount(ctx, p, tid); }
      }
    }
    if (gotMoney > 0) {
      pushCurrencyPack(ctx, p);
      ctx.send(33, wvInt2Msg(0, 13), 0, 0);
    }
    if ((removed.length || addList.length || uptList.length || gotMoney > 0) && isHot()) {
      const row6 = tgRowOf('6');
      if (row6) ctx.push(411, tgTaskBody(p, row6), 0, 0);
      pushFullPlayerSnapshot(ctx);
    }
    ctx.send(55, { uuid: [] }, 0, uuid);
    // 第 289 轮：「交物品」类任务（F_SubmitItem）以前只能等 aiStep 的 2 秒节流 tick 复核，
    //   拾取后进度条要延迟 0~2s 才动。这里拾到东西立刻复核一次（没变化的不会推帧）。
    if (addList.length || uptList.length) refreshStateTasks(ctx, 'pickup');
  },

  // C2S_6 UseItemReq{tid, count, uuid, indexNum}：使用道具（无配对响应，
  // 结果靠 S2C_10 改数量 + S2C_11 改属性回流）。
  6: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const tid = String(d?.tid ?? '');
    const want = Math.max(1, Number(d?.count ?? 1));
    const uuid = String(d?.uuid ?? '');
    const it = p.items.find((x) => (uuid ? x.uuid === uuid : x.tempId === tid));
    if (!it) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const def = getItem(it.tempId);
    if (!def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (def.needLv > p.lv) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const n = Math.min(want, it.count);
    it.count -= n;
    const slot = typeof it.slot === 'number' ? it.slot : firstFreeSlot(p.items, it.bag ?? 0);
    const removed = it.count <= 0;
    if (removed) p.items = p.items.filter((x) => x !== it);

    // 效果：治疗药水立即回血，食物按持续时间折算成即时回血（暂不实现 buff 条）
    const heal = healOf(def) + buffHealOf(def);
    const isBuff = buffHealOf(def) > 0;
    if (heal > 0) {
      ctx.hp = Math.min(ctx.maxHp, ctx.hp + heal);
      p.hp = ctx.hp;
    }
    // 持续恢复类食物（ItemRecoveryHpBuff）挂上 recoveryHpMp buff（BuffData 里「定时回血回蓝」，6 秒）
    if (isBuff) pushBuff(ctx, 'recoveryHpMp', 6000);
    world.save();
    ctx.log(`ITEM USE ${it.tempId} ${def.name} x${n} heal=${heal} hp=${ctx.hp}/${ctx.maxHp}`);

    if (heal > 0) {
      const r = applyExp(p, 0);
      ctx.send(11, { id: p.id, attrs: [
        ...attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
    }
    ctx.send(10, {
      addList: [],
      delList: removed
        ? [{ uuid: it.uuid, tempId: it.tempId, count: 1, currIndexX: effectiveBag(it), currIndexY: slot }]
        : [],
      uptList: removed
        ? []
        : [itemEntry(it, { isBind: 1, isLock: Number(it.lock ?? 0), isRandomAttr: 0 })],
      operate: 1,
    }, 0, 0);
  },

  // C2S_81 IdMsg{str: cardId} 激活藏品：无配对响应，结果靠 S2C_84(CardInfo) 回流。
  81: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const def = getCard(id);
    if (!def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (def.playerLv > p.lv) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (p.cards?.[id]?.status === 2) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    // 激活需要背包里有对应藏品道具（ItemData 里 mainType 13「藏品」，id 形如 IE…），激活即消耗
    const src = p.items.find((x) => x.tempId === def.equipId);
    if (!src) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    src.count -= 1;
    const removed = src.count <= 0;
    if (removed) p.items = p.items.filter((x) => x !== src);
    p.cards = p.cards ?? {};
    p.cards[id] = { status: 2, lv: p.cards[id]?.lv ?? 0, star: p.cards[id]?.star ?? 0, num: p.cards[id]?.num ?? 0 };
    world.save();
    ctx.log(`CARD ACTIVATE ${id} ${def.name} type=${def.type} consume=${def.equipId}`);
    if (removed) {
      ctx.send(10, {
        addList: [], uptList: [], operate: 1,
        delList: [{ uuid: src.uuid, tempId: src.tempId, count: 1, currIndexX: 0, currIndexY: src.slot ?? 0 }],
      }, 0, 0);
    }
    ctx.send(84, { uuid: id, status: 2, lv: p.cards[id].lv, star: p.cards[id].star, num: String(p.cards[id].num), sum: '1' }, 0, 0);
  },
  // C2S_82 升级 / C2S_83 升星
  82: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const st = p.cards?.[id];
    if (!st || st.status !== 2) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    // 消耗校验：CangPinLvData 的 (id, lv) 行给出升级材料与货币
    const cost = lvCostOf(id, st.lv);
    if (cost) {
      const lackItem = cost.items.find((c) => (p.items.find((x) => x.tempId === c.tempId)?.count ?? 0) < c.count);
      const lackCur = cost.currencies.find((c) => (c.id === 10003 ? p.gold : p.money) < c.count);
      if (lackItem || lackCur) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      for (const c of cost.items) {
        const it = p.items.find((x) => x.tempId === c.tempId)!;
        it.count -= c.count;
        if (it.count <= 0) p.items = p.items.filter((x) => x !== it);
      }
      for (const c of cost.currencies) {
        if (c.id === 10003) p.gold -= c.count;
        else p.money -= c.count;
      }
    }
    st.lv += 1;
    world.save();
    ctx.log(`CARD UPLV ${id} -> lv ${st.lv} cost=${cost ? JSON.stringify(cost.items) + JSON.stringify(cost.currencies) : 'none'}`);
    ctx.send(84, { uuid: id, status: st.status, lv: st.lv, star: st.star, num: String(st.num), sum: '1' }, 0, 0);
  },
  83: (d, ctx) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const st = p.cards?.[id];
    if (!st || st.status !== 2) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    st.star += 1;
    world.save();
    ctx.log(`CARD UPSTAR ${id} -> star ${st.star}`);
    ctx.send(84, { uuid: id, status: st.status, lv: st.lv, star: st.star, num: String(st.num), sum: '1' }, 0, 0);
  },

  // C2S_151 邮件列表：{it: mailType} -> S2C_151 YJListInfo
  151: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const list = (p.mails ?? []).filter((m) => m.type === type);
    ctx.send(151, {
      count: list.length,
      unreadCount: list.filter((m) => m.status === 0).length,
      mailType: type,
      list: list.map((m) => ({
        id: m.id,
        status: m.status,
        isHaveAttach: m.items.length > 0 && !m.claimed ? 1 : 0,
        type: m.type,
        title: m.title,
        time: String(m.createdAt),
        residueTime: '30',
        fuJianType: m.items.length > 0 ? 1 : 0,
      })),
    }, 0, uuid);
  },
  // C2S_155 邮件详情：{intValue: mailType, strValue: id} -> S2C_155 YJInfo2（顺带置已读）
  155: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const m = (p.mails ?? []).find((x) => x.id === id);
    if (!m) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    m.status = 1;
    world.save();
    ctx.send(155, {
      id: m.id,
      status: m.status,
      isHaveAttach: m.items.length > 0 && !m.claimed ? 1 : 0,
      type: m.type,
      title: m.title,
      msg: m.msg,
      resList: [],
      itemList: m.claimed ? [] : m.items.map((i, n) => ({ tempId: i.tempId, uuid: `mail-${m.id}-${n}`, count: i.count, currIndexX: 0, currIndexY: 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] })),
    }, 0, uuid);
  },
  // C2S_152 领取单封附件 / C2S_154 一键领取：都回 S2C_15x ItemsResp（领到的物品）
  152: (d, ctx, uuid) => claimMail(ctx, String(d?.strValue ?? ''), uuid, 152),
  154: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const all: any[] = [];
    for (const m of (p.mails ?? []).filter((x) => x.type === type && !x.claimed && x.items.length > 0)) {
      all.push(...mailClaimItems(ctx, m));
    }
    // 第 287 轮（Slice 3）：一键领取同样要推背包增量，见 claimMail 的注释。
    if (all.length) {
      ctx.send(10, {
        addList: all.map((x) => ({ ...x, tarIndexX: x.currIndexX, tarIndexY: x.currIndexY })),
        delList: [], uptList: [], operate: 1,
      }, 0, 0);
    }
    ctx.send(154, { weidu: 0, items: all }, 0, uuid);
  },
  // C2S_153 删除邮件：{intValue: mailType, strValue: id}
  153: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    p.mails = (p.mails ?? []).filter((m) => m.id !== id);
    world.save();
    // 响应类型是 IntMsg{it}（两表一致），此前写的 intValue 每次都被 coerce 静默丢掉，
    // 等于一直发空帧（客户端两侧都没有 S2C_153 处理器，纯属把废键改对）。
    ctx.send(153, { it: 1 }, 0, uuid);
  },

  // C2S_102 开宝箱：str = boxId（baoXiangData.id），奖励池见 server/data/boxes.json
  102: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const def = getBox(id);
    if (!def) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.boxes = p.boxes ?? {};
    const left = (p.boxes[id] ?? 0) - 1;
    if (left < 0) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.boxes[id] = left;
    const rewards = rollBox(def);
    // 入包：按 tempId 堆叠，装备（F/E 前缀）单独占格
    const addList: any[] = [];
    for (const r of rewards) {
      const isEquip = /^[EF]/.test(r.tempId);
      const exist = isEquip ? undefined : p.items.find((x) => x.tempId === r.tempId && (x.bag ?? 0) === 0);
      if (exist) {
        exist.count += r.count;
        addList.push({ tempId: r.tempId, uuid: exist.uuid, count: exist.count, currIndexX: 0, currIndexY: exist.slot ?? 0, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
      } else {
        const slot = firstFreeSlot(p.items, 0);
        const it = { uuid: `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`, tempId: r.tempId, count: r.count, bag: 0, slot };
        p.items.push(it);
        addList.push({ tempId: r.tempId, uuid: it.uuid, count: r.count, currIndexX: 0, currIndexY: slot, isBind: 0, itemLv: 1, zhanli: 0, isRandomAttr: 1, mainAttr: [] });
      }
    }
    world.save();
    ctx.log(`BOX OPEN ${id} ${def.name} -> ${rewards.map((r) => `${r.tempId}x${r.count}`).join(',')} left=${left}`);
    ctx.send(102, { id, count: left, boxRewards: rewards.map((r) => ({ key: r.tempId, value: r.count })) }, 0, uuid);
    ctx.send(10, { addList, delList: [], uptList: [], operate: 1 }, 0, 0);
    if (left === 0) ctx.send(102, { id, count: 0, boxRewards: [] }, 0, uuid);
  },
  101: (_d, ctx, uuid) => ctx.send(101, { uuid: 0, status: 0, num: 0, index: 0 }, 0, uuid),

  // C2S_209 IdMsg{str:dungeonId}：副本大厅「免费进入」
  209: (d, ctx, uuid) => {
    ctx.roomId = undefined;
    const p = ctx.player;
    const mapId = String(d?.str ?? '');
    // r318 Stage 2b（P0-2）：帮派 BOSS 图（GuildBossData.mapId）进图前必须校验召唤态。
    //   此前 209 只做免费次数 + enterMapAt ⇒ 没召唤也能进「空图」，且图内根本没刷 Boss。
    {
      const gate = gbEnterGate(p, mapId);
      if (gate.row) {
        if (!gate.ok) {
          const why = gate.reason === 'not-summoned' ? '帮派 BOSS 尚未召唤' : gate.reason === 'already-killed' ? '本周 BOSS 已击杀' : '不可进入';
          ctx.log(`GUILD BOSS 209 reject reason=${gate.reason} map=${mapId} hp=${gate.hp} dmg=${gate.dmg}`);
          return ctx.send(20, { errorNum: -1, param: [why] }, -1, uuid);
        }
      }
    }
    // 第 192 轮：只对 getMap 认识的图扣免费次数；无效地图仍交给 enterMapAt 回 S2C_20，不白扣。
    if (p && mapId && getMap(mapId)) {
      const left = fbFreeConsume(p, mapId);
      if (left >= 0) {
        world.save();
        ctx.push(315, { key: mapId, value: left }, 0, uuid);
        ctx.log(`FUBEN FREE ${mapId} left=${left}`);
      }
    }
    enterMapAt(ctx, mapId, NaN, NaN, uuid);
  },
  // C2S_214 IdMsg{str:mapId}：副本「退出」（无配对响应，靠服务端推 S2C_201 换图）
  214: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 第 168 轮：团本图（FubenConfig.mainType 非 0）不是 isCopyMap，maybeFubenClear 永远到不了，
    // 因此在「退出副本」这条唯一出口上补一次 S2C_318 结算面板；同一张图同一自然日只发一次物品。
    const from = String(p.mapId ?? '');
    if (fwIsTeamMap(from)) {
      const alreadySettled = !!ctx.scene?.clearedBy.has(String(p.id));
      const inRoom = !!String(ctx.roomId ?? '').trim();
      if (!alreadySettled && !inRoom) {
        const day = fwDay();
        const st = (p.fubenSettle ??= {});
        const fresh = String(st[from] ?? '') !== day;
        const granted: string[] = [];
        if (fresh) {
          for (const it of fwRewardItems(from)) if (grantFwItem(ctx, it.tempId, it.count)) granted.push(it.tempId + 'x' + it.count);
          st[from] = day;
          world.save();
        }
        const settle = fwSettlePayload(from, isHot(), fresh);
        ctx.send(318, settle, 0, 0);
        ctx.log(`FUBEN SETTLE 318 ${from} fresh=${fresh ? 1 : 0} items=${granted.join(',')}`);
        if (isHot()) {
          const cs = fpCopyMapSettle(from, true);
          if (cs.ok && cs.body) ctx.push(728, cs.body, 0, 0);
        }
      }
    } else if (isCopyMap(from) && isHot()) {
      // 非团队普通/英雄副本离开 → 349（同一份结算模型的 OLD 侧副本）——无奖励行时构造器返回 no-data，整帧不发。
      const cs = fpCopyMapSettle(from, true);
      if (cs.ok && cs.body) ctx.push(349, cs.body, 0, 0);
    }
    // 第 197 轮：副本离开 → 340 伤害统计（HurtTongjiResp，HOT-only；无有效行时不发空帧）。
    // 第 207 轮：公会龙 / 终极 Boss 图不算「副本伤害榜」（它们有自己的 1640/1820 飘字），避免两个弹窗互抢。
    if (isHot() && fubenRowOf(from) && !glSceneOfMap(from)) {
      const fbStat = fsBody(from, world.allPlayers());
      if (fbStat) {
        ctx.push(340, fbStat, 0, 0);
        ctx.log("FUBEN STAT 340 " + from + " rows=" + fbStat.hurt.length);
      }
    }
    // 帮派 Boss 图离开（唯一真实出口；客户端没有「结算」请求）→ 280 GuildBossMapEndMsg。
    if (fpIsGuildBossMap(from)) {
      const gb = fpGuildBossEnd(p, from, 0, 0, 0);
      if (gb.ok && gb.body) {
        ctx.push(280, gb.body, 0, 0);
        ctx.log("GUILD BOSS END 280 " + from + " harm=" + Number(gb.body.longValue ?? 0));
      }
    }
    // 第 207 轮：公会龙 / 终极 Boss 图离开 → 1640 / 1820 伤害飘字（HOT-only：旧表没有这两个号的 resp 类型）。
    //   strValue = 该玩家在本图累计的真实扣血（C2S_111 的实际 hurt，进图时复位）；没打过就不飘字，避免空图也弹窗。
    //   不能靠 Boss 死亡触发：Mt_Bs5003001 的 maxHP 是 6000 万，20 分钟场次打不死。
    {
      const gsc = glSceneOfMap(from);
      if (gsc && isHot()) {
        let n = 0;
        for (const c of liveCtxs) {
          const cp = c.player;
          if (!cp || String(cp.mapId ?? '') !== from) continue;
          const dmg = glDmgOf(gsc, cp);
          if (dmg <= 0) continue;
          const pop = a7GuildLongPopPayload(dmg);
          if (!pop.ok) continue;
          if (gsc === 'long') c.push(1640, pop.body, 0, 0);
          else c.push(1820, pop.body, 0, 0);
          n += 1;
        }
        if (n) ctx.log('GUILD LONG POP ' + gsc + ' map=' + from + ' -> ' + n);
      }
    }
    // returnMapId 可能是历史遗留的未知地图（例如活动图未登记进 MapConfig）→ 回主城兜底
    const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
    ctx.log(`FUBEN LEAVE ${String(d?.str ?? '')} -> ${back}`);
    const oldRoom = String(ctx.roomId ?? '');
    ctx.roomId = undefined;
    enterMapAt(ctx, back, NaN, NaN, uuid);
    leaveRoomInstanceOnExit(ctx, oldRoom);
    if (oldRoom && from !== back) broadcastCopyViewAt(from, oldRoom, String(p.id), String(p.guild?.id ?? ''));
  },
  // C2S_331 IdMsg{str:itemid}：团本额外奖励面板（客户端收到 202/216/799 且当前图是团本时自动发一次）
  // 注意：绝不能在这里回推 202/216/799 —— 客户端会再发 331，形成无限回环。
  331: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 331, -1, uuid);
    const mapId = String(p.mapId ?? '');
    if (!fwIsTeamMap(mapId)) return ackCode(ctx, 331, 0, uuid);
    const itemId = String(d?.str ?? '');
    ctx.send(331, fwOtherRewardPayload(mapId, itemId, isHot()), 0, uuid);
    ctx.log(`FUBEN EWAI 331 ${mapId} itemid=${itemId}`);
  },
  // C2S_332 IntStrMsg{intValue 1 领取 / 0 放弃, strValue itemId}：无 resp 类型，ack 空帧即关面板
  332: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 332, -1, uuid);
    const mapId = String(p.mapId ?? '');
    if (!fwIsTeamMap(mapId)) return ackCode(ctx, 332, 0, uuid);
    const take = Number(d?.intValue ?? 0) === 1;
    const itemId = String(d?.strValue ?? '');
    const key = fwClaimKey(mapId, itemId);
    const granted: string[] = [];
    if (take && !fwClaimed(p, key)) {
      for (const it of fwRewardItems(mapId)) if (grantFwItem(ctx, it.tempId, it.count)) granted.push(it.tempId + 'x' + it.count);
      fwMarkClaimed(p, key);
      world.save();
    }
    ackCode(ctx, 332, 0, uuid);
    ctx.log(`FUBEN EWAI 332 ${mapId} take=${take ? 1 : 0} granted=${granted.join(',')}`);
  },
  // ---- 第 169 轮：战团 ZhanTuan 族 1561 / 1562 / 1563 / 1564 / 1565（热更表独有，旧表整段缺失 -> 空 ack）
  // C2S_1561 无包体：战团角色列表 -> S2C_1561 ZhanTuanRoleList（客户端 sendMsgCallBack，roleInfos 必须 >= 1 行）
  1561: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1561, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1561, -1, uuid);
    const sum = ztSummary(p);
    ctx.send(1561, ztRoleListPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1561 map=${sum.mapId} status=${sum.status} elapsed=${sum.elapsedMs}`);
  },
  // C2S_1562 无包体：卡片加成 -> S2C_1562 ZhanTuanJiachengInfo（jiacheng 恒 >= 1 行，可领卡片置 status 1 出红点）
  1562: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1562, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1562, -1, uuid);
    const sum = ztSummary(p);
    ctx.send(1562, ztJiachengPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1562 claimable=${sum.cardClaimable} claimed=${sum.cardClaimed}`);
  },
  // C2S_1563 IdMsg{str:卡片 uuid}：领取卡片加成（无 resp 类型，ack 空帧；成功后推一次 1562 刷新红点）
  1563: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1563, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1563, -1, uuid);
    const cardId = String(d?.str ?? '');
    if (!ztClaimCard(p, cardId)) return ackCode(ctx, 1563, -1, uuid);
    world.save();
    ackCode(ctx, 1563, 0, uuid);
    ctx.push(1562, ztJiachengPayload(p), 0, 0);
    ctx.log(`ZHANTUAN 1563 claim ${cardId}`);
  },
  // C2S_1564 IntMsg{it:职业}：机器人任务 -> S2C_1564 ZhanTuanRewardInfo（robotTask.list 必须 >= 1 行）
  1564: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1564, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1564, -1, uuid);
    ctx.send(1564, ztRewardPayload(p), 0, uuid);
    ctx.log(`ZHANTUAN 1564 vocation=${Number(d?.it ?? 0)} claimed=${ztSummary(p).taskClaimed}`);
  },
  // C2S_1565 IdMsg{str:任务 id}：领取机器人任务（resp IdMsg，回发任务 id 让 Manager 置 CLAIMED）
  1565: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1565, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1565, -1, uuid);
    const taskId = String(d?.str ?? '');
    if (!ztClaimTask(p, taskId)) return ackCode(ctx, 1565, -1, uuid);
    world.save();
    ctx.send(1565, { str: taskId }, 0, uuid);
    ctx.log(`ZHANTUAN 1565 claim ${taskId}`);
  },
  // C2S_323 IdMsg{str:mapId}：副本首领信息 -> S2C_323 MapBossInfo
  323: (d, ctx, uuid) => {
    const mapId = String(d?.str ?? '');
    const bosses = bossListOf(mapId);
    ctx.send(323, {
      mapId,
      bossInfo: bosses.map((id) => ({ bossId: id, firstKill: 0, free: 0 })),
    }, 0, uuid);
    ctx.log(`BOSS INFO ${mapId} ${bosses.length} bosses`);
  },
  // C2S_201 Int2StrMsg{intValue:x, intValue2:y, strValue:mapId}：传送 / fly2Pos
  201: (d, ctx, uuid) =>
    enterMapAt(ctx, String(d?.strValue ?? ''), Number(d?.intValue ?? 0), Number(d?.intValue2 ?? 0), uuid),

  // C2S_211 Str2Msg{strValue:当前图, strValue2:transferId}：踩点传送（无 resp 类型 → 只 ack）
  211: (d, ctx, uuid) =>
    doTransfer(ctx, 211, d?.strValue, d?.strValue2, '', uuid),
  // C2S_210 TransferResp{currMapId, transferId, bossId}：界面/NPC 传送（无 resp 类型 → 只 ack）
  210: (d, ctx, uuid) =>
    doTransfer(ctx, 210, d?.currMapId, d?.transferId, d?.bossId, uuid),
  // C2S_103 Int2Msg{it1,it2}：装备信息显隐开关（热更表独有；it2=-1 是读，it1=1 是写）
  103: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(103, uuid);
    const p = ctx.player;
    if (!p) return;
    const it1 = Number(d?.it1 ?? 0);
    const it2 = Number(d?.it2 ?? -1);
    if (it1 === 1 && (it2 === 0 || it2 === 1)) {
      p.showViewInfo = it2;
      world.save();
    }
    const it = Number(p.showViewInfo ?? 0) ? 1 : 0;
    ctx.send(103, { it }, 0, uuid);
    ctx.log(`VIEW INFO it1=${it1} it2=${it2} -> ${it}`);
  },

  // C2S_70 IdMsg{str:装备 tempId}：装备对比（热更表独有，返回"谁穿着/穿过这件装备"的候选角色）
  70: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(70, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 70, -1, uuid);
    const tempId = String(d?.str ?? '');
    const seen = new Set<string>();
    const viewPlayer: ReturnType<typeof viewPlayerOf>[] = [];
    const add = (pp: typeof p | null | undefined) => {
      if (!pp || seen.has(pp.id)) return;
      seen.add(pp.id);
      const v = viewPlayerOf(pp);
      // 客户端 EquipCompareManager.getRoleItemInfo 直接读 equipList/cpEquipList 的 .length，
      // defaults:false 下空 repeated 会被编码成 undefined —— 两个列表都必须至少 1 行。
      if (!v.equipList.length) v.equipList = [EQUIP_COMPARE_PLACEHOLDER] as unknown as typeof v.equipList;
      if (!v.cpEquipList.length) v.cpEquipList = [EQUIP_COMPARE_PLACEHOLDER] as unknown as typeof v.cpEquipList;
      viewPlayer.push(v);
    };
    // 本人必须在列表里（roleSelector 会给本人职业补一条 roleId=自己，找不到就直接空白）
    add(p);
    for (const c of liveCtxs) add(c.player);
    ctx.send(70, { viewPlayer }, 0, uuid);
    ctx.log(`EQUIP COMPARE ${tempId} candidates=${viewPlayer.length}`);
  },

  // C2S_221（空包）：商店限购刷新 -> S2C_221 SCInfoList.limitlist（key 是 shopId）
  221: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    p.shopBought = p.shopBought ?? {};
    const limitlist = allShop().map((r) => {
      const bought = p.shopBought![r.shopId] ?? 0;
      return {
        itemId: r.shopId,
        count: r.personLimit < 0 ? -1 : Math.max(0, r.personLimit - bought),
        // counter/type 对应客户端 serverLimitCount/lifeCount：ShopDlg 里三者有一个为 0 就显示「已售罄」
        counter: -1,
        type: r.lifeLimit < 0 ? -1 : Math.max(0, r.lifeLimit - bought),
        countweek: r.weekLimit < 0 ? -1 : Math.max(0, r.weekLimit - bought),
        openStatus: 0,
      };
    });
    ctx.send(221, { itemlist: [], limitlist }, 0, uuid);
  },

  // C2S_226 Int2Msg{it1:Maintype, it2:subtype}：神秘商店列表 -> S2C_226 SMshopInfo
  226: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const main = Number(d?.it1 ?? 1);
    const sub = Number(d?.it2 ?? 1);
    p.shopBought = p.shopBought ?? {};
    const rows = allSmShop().filter((r) => r.mainType === main && r.subType === sub);
    let rest = 0;
    let total = 0;
    const limitlist = rows.map((r) => {
      const bought = p.shopBought![r.shopId] ?? 0;
      const lim = r.weekLimit >= 0 ? r.weekLimit : r.personLimit;
      const left = lim < 0 ? r.maxBuyCount : Math.max(0, lim - bought);
      rest += left;
      total += lim < 0 ? r.maxBuyCount : lim;
      return { itemId: r.shopId, count: left, counter: r.maxBuyCount, type: -1, countweek: left, openStatus: 0 };
    });
    ctx.log(`SM LIST ${main}/${sub} rows=${rows.length} rest=${rest}/${total}`);
    ctx.send(226, { buyCount: rest, buyCount2: total, limitlist }, 0, uuid);
  },

  // C2S_227 SImap{key:shopId, value:1}：神秘商店购买 -> S2C_227 Int4StrMsg
  227: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const shopId = String(d?.key ?? '');
    const count = Math.max(1, Number(d?.value ?? 1) || 1);
    const row = getSmShop(shopId);
    if (!row) {
      ctx.log(`SM BUY unknown shopId=${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p.shopBought = p.shopBought ?? {};
    const bought = p.shopBought[shopId] ?? 0;
    const lim = row.weekLimit >= 0 ? row.weekLimit : row.personLimit;
    if (lim >= 0 && bought + count > lim) {
      ctx.log(`SM LIMIT ${shopId} bought=${bought} lim=${lim}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    // 神秘商店的货币是 10203/10037 之类的专用代币，配置里没有对应钱包；统一落到金币上
    const purse = purseOf(row.moneyType) ?? 'money';
    const total = row.price * count;
    if ((p[purse] ?? 0) < total) {
      ctx.log(`SM NO MONEY ${purse}=${p[purse]} need=${total}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p[purse] -= total;
    p.shopBought[shopId] = bought + count;
    if (!isVirtualItem(row.itemShowId)) addItemToBag(ctx, row.itemShowId, row.itemCount * count);
    world.save();
    ctx.log(`SM BUY ${shopId} ${row.itemName} x${count} cost=${total}${purse} (moneyType=${row.moneyType})`);
    pushWalletAll(ctx, p);
    const after = p.shopBought[shopId];
    ctx.send(227, {
      strValue: shopId,
      intValue: lim < 0 ? row.maxBuyCount : Math.max(0, lim - after),
      intValue2: row.maxBuyCount,
      intValue3: -1,
      intValue4: 0,
    }, 0, uuid);
  },

  // C2S_223（无请求体）：声望商店限购 -> S2C_223 SCInfoList
  734: (d, ctx, uuid) => {
    // 春节礼包列表：it 0/1 两套；intValue = 已购买次数（客户端据此算红点）
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 0) === 1 ? 1 : 0;
    const rows = springGifts(type === 1 ? 2 : 1);
    const bought = p.springGift ?? {};
    ctx.send(734, { list: rows.map((r) => ({ intValue: bought[`${type}:${r.id}`] ?? 0, strValue: r.id })) }, 0, uuid);
    ctx.log(`SPRING GIFT LIST type=${type} rows=${rows.length}`);
  },

  735: (d, ctx, uuid) => {
    // 购买春节礼包：intValue=type(0/1)，strValue=礼包 id
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.intValue ?? 0) === 1 ? 1 : 0;
    const id = String(d?.strValue ?? '');
    const row = springGifts(type === 1 ? 2 : 1).find((r) => r.id === id);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const key = `${type}:${id}`;
    const bought = p.springGift ?? {};
    const n = bought[key] ?? 0;
    if (row.buyNum >= 0 && n >= row.buyNum) {
      ctx.log(`SPRING GIFT sold out ${key} buyNum=${row.buyNum}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (row.currPrice > 0) {
      if (p.gold < row.currPrice) {
        ctx.log(`SPRING GIFT no money ${key} need=${row.currPrice} have=${p.gold}`);
        return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
      }
      p.gold -= row.currPrice;
    }
    for (const [tid, cnt] of row.awards) grantSignItems(ctx, p, { items: [[tid, cnt]] });
    p.springGift = { ...bought, [key]: n + 1 };
    world.save();
    ctx.send(735, { it: 0 }, 0, uuid);
    ctx.send(734, { list: springGifts(type === 1 ? 2 : 1).map((r) => ({ intValue: p.springGift?.[`${type}:${r.id}`] ?? 0, strValue: r.id })) }, 0, 0);
    ctx.log(`SPRING GIFT BUY ${key} price=${row.currPrice} items=${row.awards.map(([t, c]) => `${t}x${c}`).join(',')}`);
  },

  736: (d, ctx, uuid) => {
    // 春节战令信息（FundInfo：status 0 未购买 / 1 已购买）
    const p = ctx.player;
    if (!p) return;
    const rows = passRows();
    const claimed = p.springPassClaimed ?? [];
    const bought = !!p.springPass;
    ctx.send(736, {
      ...(blankResp(736) ?? {}),
      type: 1,
      status: bought ? 1 : 0,
      count: rows.filter((r) => p.lv >= r.conditionPara && !claimed.includes(`${r.id}`)).length,
      list: rows.map((r) => {
        const open = p.lv >= r.conditionPara ? 1 : 0;
        return {
          it1: r.id,
          it2: claimed.includes(`${r.id}`) ? 2 : open,
          it3: bought ? (claimed.includes(`${r.id}:1`) ? 2 : open) : 0,
        };
      }),
    }, 0, uuid);
    ctx.log(`SPRING PASS INFO bought=${bought} rows=${rows.length} claimable=${rows.filter((r) => p.lv >= r.conditionPara).length}`);
  },

  737: (d, ctx, uuid) => {
    // 领取战令奖励：it1=SpringPassData.id，it2=0 基础 / 1 进阶
    const p = ctx.player;
    if (!p) return;
    const id = Number(d?.it1 ?? 0);
    const tier = Number(d?.it2 ?? 0) === 1 ? 1 : 0;
    const row = passRows().find((r) => r.id === id);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (p.lv < row.conditionPara) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (tier === 1 && !p.springPass) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const key = tier === 1 ? `${id}:1` : `${id}`;
    const claimed = p.springPassClaimed ?? [];
    if (claimed.includes(key)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = tier === 1 ? row.superRewards : row.rewards;
    for (const [tid, n] of items) grantSignItems(ctx, p, { items: [[tid, n]] });
    p.springPassClaimed = [...claimed, key];
    world.save();
    ctx.send(737, { id: tier, strs: [String(id)] }, 0, uuid);
    ctx.log(`SPRING PASS CLAIM id=${id} tier=${tier} items=${items.map(([t, n]) => `${t}x${n}`).join(',')}`);
  },

  750: (d, ctx, uuid) => {
    // 购买春节战令
    const p = ctx.player;
    if (!p) return;
    if (!p.springPass) {
      p.springPass = true;
      world.save();
      ctx.log('SPRING PASS BUY');
    }
    ctx.send(750, { ...(blankResp(750) ?? {}), type: 1, status: 1 }, 0, uuid);
  },

  491: (d, ctx, uuid) => {
    // 基金（HuoDongDlg→JiJinView）：it = 基金类型（1/2/3，对应 fundData.type）
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it ?? 1);
    const rows = fundRows(type);
    const bought = boughtFund(p, type);
    const claimed = p.fundClaimed ?? [];
    ctx.send(491, {
      ...(blankResp(491) ?? {}),
      type,
      status: bought ? 1 : 0,
      count: rows.filter((r) => p.lv >= r.conditionPara && !claimed.includes(`${type}:${r.id}`)).length,
      list: rows.map((r) => {
        const open = p.lv >= r.conditionPara ? 1 : 0;
        return {
          it1: r.id,
          it2: claimed.includes(`${type}:${r.id}`) ? 2 : open,
          it3: bought ? (claimed.includes(`${type}:${r.id}:1`) ? 2 : open) : 0,
        };
      }),
    }, 0, uuid);
    ctx.log(`FUND INFO type=${type} bought=${bought} rows=${rows.length} claimable=${rows.filter((r) => p.lv >= r.conditionPara).length}`);
  },

  492: (d, ctx, uuid) => {
    // 领取基金奖励：it1=类型, it2=档位序号, it3=0 普通 / 1 超级
    const p = ctx.player;
    if (!p) return;
    const type = Number(d?.it1 ?? 1);
    const cfgId = Number(d?.it2 ?? 0);
    const tier = Number(d?.it3 ?? 0) === 1 ? 1 : 0;
    const row = fundRows(type).find((r) => r.id === cfgId);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (p.lv < row.conditionPara) {
      ctx.log(`FUND CLAIM locked type=${type} id=${cfgId} needLv=${row.conditionPara} lv=${p.lv}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if (!boughtFund(p, type)) {
      ctx.log(`FUND CLAIM not bought type=${type}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const key = `${type}:${cfgId}${tier === 1 ? ':1' : ''}`;
    const claimed = p.fundClaimed ?? [];
    if (claimed.includes(key)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const items = tier === 1 ? row.superItems : row.items;
    for (const [tid, n] of items) grantSignItems(ctx, p, { items: [[tid, n]] });
    p.fundClaimed = [...claimed, key];
    world.save();
    ctx.send(492, { id: tier, type, strs: [row.cfgId] }, 0, uuid);
    ctx.log(`FUND CLAIM type=${type} id=${cfgId} tier=${tier} items=${items.map(([t, n]) => `${t}x${n}`).join(',')}`);
  },

  // 第 155 轮：职业基金 CareerStationOrder 931/932（HOT-only，old 表 -/- 空 ack）
  931: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(931, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const type = Number(d?.it ?? 0);
    const info = cfInfoPayload(p, type);
    ctx.send(931, { ...(blankResp(931) ?? {}), ...info }, 0, uuid);
    ctx.log(`CAREER FUND INFO type=${type} status=${info.status} rows=${info.list.length}`);
  },

  932: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(932, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const type = Number(d?.it1 ?? 0);
    const rowRaw = d?.it2;
    const tier = Number(d?.it3 ?? 0) === 1 ? 1 : 0;
    const res = cfClaim(p, type, rowRaw, tier);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    for (const [tid, n] of res.items) grantSignItems(ctx, p, { items: [[tid, n]] });
    world.save();
    ctx.send(932, { id: res.tier, type, strs: [res.cfgId] }, 0, uuid);
    ctx.log(`CAREER FUND CLAIM type=${type} tier=${tier} id=${res.cfgId} items=${res.items.map(([t, n]) => t + 'x' + n).join(',')}`);
    pushRedPoint(ctx);
  },

  // 第 155 轮：累充 LeiChong 1091/1092/1093（HOT-only，old 表 -/- 空 ack）
  1091: (_d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(1091, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    ctx.send(1091, lcInfoPayload(p), 0, uuid);
    ctx.log('LEICHONG INFO ' + p.name);
  },

  1092: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(1092, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const day = Number(d?.it ?? 0);
    const res = lcClaimDay(p, day);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    world.save();
    ctx.send(1092, { it: day }, 0, uuid);
    ctx.log('LEICHONG CLAIM DAY ' + p.name + ' day=' + day);
  },

  1093: (d, ctx, uuid) => {
    if (!isHot()) return ctx.ack(1093, uuid);
    const p = ctx.player;
    if (!p) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const it = Number(d?.it ?? 0);
    const res = lcClaimSum(p, it);
    if (!res.ok) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    world.save();
    ctx.send(1093, { it }, 0, uuid);
    ctx.log('LEICHONG CLAIM SUM ' + p.name + ' it=' + it);
  },

  451: (_d, ctx, uuid) => {
    // 福利→签到（QianDaoView，31 天周期，qdIndex 用的是 day）
    const p = ctx.player;
    if (!p) return;
    const days = p.loginDays ?? 0;
    const claimed = p.qdClaimed ?? [];
    const claimedT = p.qdTotalClaimed ?? [];
    const info = {
      ...(blankResp(451) ?? {}),
      loginDays: days,
      difday: Math.max(0, 31 - days),
      awards: qdDailyRows().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, claimed) })),
      leiJiAwards: qdTotalRows().map((r) => ({ id: r.id, state: totalState(r, days, claimedT) })),
    };
    ctx.send(451, info, 0, uuid);
    ctx.log(`QD INFO days=${days} daily=${info.awards.filter((a) => a.state === 2).length} total=${info.leiJiAwards.filter((a) => a.state === 2).length}`);
  },

  452: (d, ctx, uuid) => {
    // 领取每日签到：strValue=QianDaoDayRewardData.id，intValue 1=补签
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const row = qdDailyRows().find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const claimed = p.qdClaimed ?? [];
    if (claimed.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const makeup = Number(d?.intValue ?? 0) === 1;
    // 第 232 轮：makeup 只表示「补领过去漏签的一天」这一语义，不是跳过天数门槛的通行证。
    // 原实现 `if (!makeup && row.day > days)` 让 intValue=1 能直接领取任意未来档（31 档全部提前领完），
    // 属越权路径；仓库内没有补签卡/补签消耗配置，故不做扣除（本地设计值·非官方还原）。
    if (row.day > days) {
      ctx.log(`QD CLAIM too early id=${id} day=${row.day} login=${days} makeup=${makeup ? 1 : 0}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    grantSignItems(ctx, p, row);
    p.qdClaimed = [...claimed, id];
    // 第 195 轮：任意一次签到领取计入追赶助力 F_EverydaySignin（当日只记 1 次）。
    zgOnSignin(p);
    // r318 Stage 2a：TH001（每日签到 1 次）。与追赶助力 2061 的 F_EverydaySignin 是同一事件源，各自记一份。
    dailyPush(ctx, 'signin');
    world.save();
    ctx.send(452, { strs: [id] }, 0, uuid);
    ctx.log(`QD CLAIM ${makeup ? '(makeup) ' : ''}id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    pushQdInfo(ctx);
    pushRedPoint(ctx);
  },

  453: (d, ctx, uuid) => {
    // 领取累计签到奖励：str=LeiJiRewardData.id
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.str ?? '');
    const row = qdTotalRows().find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    const claimedT = p.qdTotalClaimed ?? [];
    if (claimedT.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (row.day > days) {
      ctx.log(`QD TOTAL too early id=${id} day=${row.day} login=${days}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    grantSignItems(ctx, p, row);
    p.qdTotalClaimed = [...claimedT, id];
    world.save();
    ctx.send(453, { strs: [id] }, 0, uuid);
    ctx.log(`QD TOTAL id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    pushQdInfo(ctx);
  },

  731: (_d, ctx, uuid) => {
    // 签到信息：awards=每日，leiJiAwards=累计。state 3 已领 / 2 可领 / 1 未到
    const p = ctx.player;
    if (!p) return;
    const days = p.loginDays ?? 0;
    const claimed = p.signClaimed ?? [];
    const claimedT = p.signTotalClaimed ?? [];
    const info = {
      ...(blankResp(731) ?? {}),
      loginDays: days,
      difday: Math.max(0, maxSignDay() - days),
      awards: signDaily().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, claimed) })),
      leiJiAwards: signTotal().map((r) => ({ id: r.id, state: totalState(r, days, claimedT) })),
    };
    ctx.send(731, info, 0, uuid);
    ctx.log(`SIGN INFO days=${days} daily=${info.awards.filter((a) => a.state === 2).length} total=${info.leiJiAwards.filter((a) => a.state === 2).length}`);
  },

  732: (d, ctx, uuid) => {
    // 领取：intValue 0=每日，1=累计；strValue=配置 id
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const kind = Number(d?.intValue ?? 0);
    const rows = kind === 1 ? signTotal() : signDaily();
    const row = rows.find((r) => r.id === id);
    const days = p.loginDays ?? 0;
    if (!row) {
      ctx.log(`SIGN CLAIM unknown id=${id} kind=${kind}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const listKey = kind === 1 ? 'signTotalClaimed' : 'signClaimed';
    const claimed = p[listKey] ?? [];
    if (claimed.includes(id)) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    if (row.day > days) {
      ctx.log(`SIGN CLAIM too early id=${id} day=${row.day} login=${days}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    // 第 228 轮修资金口径：SpringSignedData 第 3-9 行七天全发 `10004,20/20/30/…`（绑钻），
    // 原实现在这里只认 10003，10004 落进 `p.money += n`（金币袋）⇒ 绑钻记成金币且重登也改不回来。
    // 口径与服务端 canonical 一致：10001/10002 归 money，10003/10004 归 gold（progress.ts:74 起同口径）。
    let walletTouched = false;
    for (const [tid, n] of row.items) {
      if (isVirtualItem(tid)) {
        if (tid === '10010') p.exp += n;
        else if (tid === '10003' || tid === '10004') { p.gold += n; walletTouched = true; }
        else { p.money += n; walletTouched = true; }
      } else {
        addItemToBag(ctx, tid, n);
      }
    }
    p[listKey] = [...claimed, id];
    // 第 195 轮：福利签到/累计签到都算「领取 1 次签到奖励」（F_EverydaySignin）。
    zgOnSignin(p);
    world.save();
    // 第 228 轮：签到发的是真钱，落库后必须推一次四键钱包（原来只发 732/731，HUD 不刷新）
    if (walletTouched) pushWalletAll(ctx, p);
    ctx.send(732, { id: kind, strs: [id] }, 0, uuid);
    ctx.log(`SIGN CLAIM kind=${kind} id=${id} day=${row.day} items=${row.items.map(([t, n]) => `${t}x${n}`).join(',')}`);
    // 顺手刷新一次信息，红点/按钮状态立刻变
    const d2 = { ...(blankResp(731) ?? {}), loginDays: days, difday: Math.max(0, maxSignDay() - days),
      awards: signDaily().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, p.signClaimed ?? []) })),
      leiJiAwards: signTotal().map((r) => ({ id: r.id, state: totalState(r, days, p.signTotalClaimed ?? []) })) };
    ctx.send(731, d2, 0, 0);
  },

  223: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    p.shopBought = p.shopBought ?? {};
    const limitlist = allSwShop().map((r) => {
      const bought = p.shopBought![r.shopId] ?? 0;
      return {
        itemId: r.shopId,
        count: r.personLimit < 0 ? -1 : Math.max(0, r.personLimit - bought),
        counter: r.maxBuyCount > 0 ? r.maxBuyCount : -1,
        type: r.lifeLimit < 0 ? -1 : Math.max(0, r.lifeLimit - bought),
        countweek: -1,
        openStatus: 0,
      };
    });
    ctx.send(223, { itemlist: [], limitlist }, 0, uuid);
  },

  // C2S_224 SImap{key:count, value:shopId}：声望商店购买 -> S2C_224 Int3StrMsg
  224: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // `SImap{string key=1; int32 value=2}`：官方客户端 `ShengWangShopManager.quickBuy`
    // 写的是 `{key:count, value:shopId}`，可 shopId 是字符串、value 是 int32 → **编码后变 0**。
    // 所以这里两种顺序都认：value 能当 shopId 就用 value，否则把 key 当 shopId。
    let shopId = String(d?.value ?? '');
    let count = Math.max(1, Number(d?.key ?? 1) || 1);
    if (!getSwShop(shopId) && getSwShop(String(d?.key ?? ''))) {
      shopId = String(d?.key ?? '');
      count = Math.max(1, Number(d?.value ?? 1) || 1);
    }
    const row = getSwShop(shopId);
    if (!row) {
      ctx.log(`SW BUY unknown shopId=${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p.shopBought = p.shopBought ?? {};
    const bought = p.shopBought[shopId] ?? 0;
    if (row.lifeLimit >= 0 && bought + count > row.lifeLimit) {
      ctx.log(`SW LIMIT ${shopId} bought=${bought} life=${row.lifeLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const purse = purseOf(row.moneyType);
    if (!purse) {
      ctx.log(`SW UNSUPPORTED moneyType=${row.moneyType} ${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const total = row.price * count;
    if ((p[purse] ?? 0) < total) {
      ctx.log(`SW NO MONEY ${purse}=${p[purse]} need=${total}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p[purse] -= total;
    p.shopBought[shopId] = bought + count;
    if (!isVirtualItem(row.itemId)) addItemToBag(ctx, row.itemId, row.itemCount * count);
    world.save();
    ctx.log(`SW BUY ${shopId} ${row.itemName} x${count} cost=${total}${purse}`);
    ctx.send(11, {
      id: p.id,
      attrs: [
        { key: 10001, value: String(p.money) },
        { key: 10002, value: String(p.money) },
        { key: 10003, value: String(p.gold) },
        { key: 10004, value: String(p.gold) },
      ],
    }, 0, 0);
    const after = p.shopBought[shopId];
    ctx.send(224, {
      strValue: shopId,
      intValue: row.personLimit < 0 ? -1 : Math.max(0, row.personLimit - after),
      intValue2: row.maxBuyCount > 0 ? row.maxBuyCount : -1,
      intValue3: row.lifeLimit < 0 ? -1 : Math.max(0, row.lifeLimit - after),
    }, 0, uuid);
  },

  // C2S_222 SImap{key:count, value:shopId}：购买 -> S2C_222 Int4StrMsg + S2C_10/S2C_11
  222: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // SImap{string key=1; int32 value=2}：客户端把 shopId 放在 key、购买数量放在 value
    const shopId = String(d?.key ?? '');
    const count = Math.max(1, Number(d?.value ?? 1) || 1);
    const row = getShop(shopId);
    if (!row) return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    p.shopBought = p.shopBought ?? {};
    const bought = p.shopBought[shopId] ?? 0;
    if (row.personLimit >= 0 && bought + count > row.personLimit) {
      ctx.log(`SHOP LIMIT ${shopId} bought=${bought} lim=${row.personLimit}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    const unit = row.price;
    const total = unit * count;
    const purse = purseOf(row.moneyType);
    if (!purse) {
      ctx.log(`SHOP UNSUPPORTED moneyType=${row.moneyType} ${shopId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    if ((p[purse] ?? 0) < total) {
      ctx.log(`SHOP NO MONEY ${purse}=${p[purse]} need=${total}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, 0);
    }
    p[purse] -= total;
    p.shopBought[shopId] = bought + count;
    const got = isVirtualItem(row.itemId) ? false : addItemToBag(ctx, row.itemId, row.itemCount * count);
    if (!got) ctx.log(`SHOP virtual item ${row.itemId} (${row.itemName}) x${row.itemCount * count} — 未入包`);
    // 第 290 轮：每日任务 F_ShopItem（TH006，1 次商店购买）推进。
    dailyPush(ctx, 'shop');
    world.save();
    ctx.log(`SHOP BUY ${shopId} ${row.itemName} x${count} cost=${total}${purse}`);
    const left = row.personLimit < 0 ? -1 : Math.max(0, row.personLimit - p.shopBought[shopId]);
    ctx.send(11, {
      attrs: [
        { key: 10001, value: String(p.money ?? 0) },
        { key: 10002, value: String(p.money ?? 0) },
        { key: 10003, value: String(p.gold ?? 0) },
        { key: 10004, value: String(p.gold ?? 0) },
      ],
    }, 0, 0);
    ctx.send(222, {
      strValue: shopId,
      intValue: left,
      intValue2: -1,
      intValue3: row.lifeLimit < 0 ? -1 : Math.max(0, row.lifeLimit - p.shopBought[shopId]),
      intValue4: left,
    }, 0, uuid);
  },

  // C2S_13/14 MoveReq：客户端权威移动，这里只记录坐标给怪物 AI 用
  // 第 103 轮：同时写存档坐标（mapX/mapY），否则 1426（连接坐标）与 1427（目标坐标）会漂成两套值。
  13: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; if (ctx.player) { ctx.player.mapX = last.x; ctx.player.mapY = last.y; } }
    // 第 189 轮：先 S2C_14（客户端只读 points[0] 落地）再 S2C_19（校正到批次终点）。
    // 顺序不能反，否则对手会被拽回本批路点起点；客户端 S2C_14 自带 selfId 跳过，扇出必须排除自己。
    if (ctx.player) {
      const mx = mpClamp(ctx.px);
      const my = mpClamp(ctx.py);
      const b14 = wvMoveReq(ctx.player.id, String(ctx.player.mapId ?? ''), pts, { x: mx, y: my });
      const b19 = wvPositionResp(ctx.player.id, mx, my, 0);
      for (const q of mpTargets(ctx)) {
        q.send(14, b14, 0, 0);
        q.send(19, b19, 0, 0);
      }
    }
    // 第 104 轮：幻境战场走到宝箱/矿石旁即采集（节点 60 秒冷却）
    hjHarvestTick(ctx, String(d?.mapId ?? ''));
  },
  14: (d, ctx) => {
    const pts = (d?.points ?? []) as any[];
    const last = pts[pts.length - 1];
    if (last && typeof last.x === 'number') { ctx.px = last.x; ctx.py = last.y; if (ctx.player) { ctx.player.mapX = last.x; ctx.player.mapY = last.y; } }
    if (ctx.player) {
      const mx = mpClamp(ctx.px);
      const my = mpClamp(ctx.py);
      const b14 = wvMoveReq(ctx.player.id, String(ctx.player.mapId ?? ''), pts, { x: mx, y: my });
      const b19 = wvPositionResp(ctx.player.id, mx, my, 0);
      for (const q of mpTargets(ctx)) {
        q.send(14, b14, 0, 0);
        q.send(19, b19, 0, 0);
      }
    }
    hjHarvestTick(ctx, String(d?.mapId ?? ''));
  },

  // C2S_27 IdMsg -> S2C_27 PlayersRes：同场景在线玩家名册（M3 AOI 视野）
  27: (_d, ctx, uuid) => {
    const r = mpRoster(ctx);
    if (!r.length) return ctx.ack(27, uuid);
    ctx.send(27, { players: r }, 0, uuid);
  },

  // C2S_190/191/192：天赋三件套（r322 Stage 2 起带真校验与落库），请求与响应同号。
  // 实证链路（client-hot）：190 = VocationTalentView.onUseBtnClick {it:ascription}、191 =
  // VocationTalentDlgUI.onUpgradeBtnClick {strValue:talentId,intValue:0}、192 = onResetBtnClick
  // {it1:ascription,it2:0}。回包必须原样回显合法值，TalentManager 的 talentUse / talentUpgrade /
  // talentReset 才会真刷新面板；此前无 handler → generic 兜底回 {it:0} / {str:''}（各 2 字节），
  // 其中 191 的 {str:''} 会让 this.talentGameData[''].lv+=1 抛 TypeError。
  // 另一路 MapManager.enterMap / leaveMap / onAreaChange 发的是 {strValue}/{intValue}，
  // 被 protobufjs fromObject 丢键后载荷为 0 字节，decodeReq 返回 null；
  // 此时只回空 ack（ack 不写 traffic log，客户端 t&& 守卫安全跳过），不误触发天赋逻辑。
  190: (d, ctx, uuid) => {
    const v = d ? d.it : undefined;
    if (typeof v !== 'number') { ctx.ack(190, uuid); return; }
    // 天赋方案切换：it = ascription（TalentOpenData.sort 的档位），只对「本职业 + 等级已开启」的档位落库。
    // 不合法仍原样回显（历史契约：190 在 OLD 表也是 MapManager 入口，回显不影响天赋状态）。
    const p = ctx.player;
    if (p) {
      const open = talentOpenAscriptions(Number(p.vocation));
      const hit = open.find((a) => a.ascription === v);
      if (!hit) ctx.log(`TALENT 190 ignore ascription=${v} voc=${p.vocation}`);
      else if (Number(p.lv) < talentUnlockLevel()) ctx.log(`TALENT 190 locked lv=${p.lv} < ${talentUnlockLevel()}`);
      else if (Number(p.lv) < hit.openLv) ctx.log(`TALENT 190 ascription=${v} openLv=${hit.openLv} lv=${p.lv}`);
      else {
        p.talentIndex = v;
        world.save();
        ctx.log(`TALENT USE 190 ascription=${v} player=${p.id}`);
      }
    }
    ctx.send(190, { it: v }, 0, uuid);
  },
  // M4 hot table: S2C_191 is IdMsg{str} in the APK table but IntStrMsg
  // {intValue,strValue} in 1.0.482; S2C_192 is IntMsg{it} vs Int2Msg{it1,it2}.
  // Under PROTO_DIR=hot decodeReq yields the new field names, so read both and
  // build the reply with the names the active table expects. Default (APK) path
  // is byte-identical to the pre-M4 behaviour (isHot() false, same objects).
  191: (d, ctx, uuid) => {
    const v = d ? (d.str ?? d.strValue) : undefined;
    if (typeof v !== 'string' || !v) { ctx.ack(191, uuid); return; }
    // r322 Stage 2：191 是**天赋唯一加点入口**（不是只有 leaveMap）。strValue 命中本职业
    // VocationTalentData.id 时走真加点；否则保持原样回显（leaveMap 的 strValue=mapId 走这条）。
    // 加点失败也回显同 id：客户端 talentUpgrade 只做 lv+1，服务器不落库时下轮 S2C_4 会纠正，
    // 但不回包会让 VocationTalentDlgUI 的 upgradeBtn 卡在按下态。
    const p = ctx.player;
    const tid = Number(v);
    const trow = Number.isFinite(tid) && tid > 0 ? talentRow(tid, 1) : undefined;
    if (p && trow && trow.profession === Number(p.vocation)) {
      const r = talentAdd(p, tid);
      if (r.ok) {
        world.save();
        ctx.log(`TALENT UP 191 id=${tid} lv=${r.lv}/${r.maxLv} player=${p.id}`);
      } else {
        ctx.log(`TALENT 191 reject ${r.reason} id=${tid} lv=${r.lv}/${r.maxLv} player=${p.id}`);
      }
    }
    ctx.send(191, isHot() ? { intValue: 0, strValue: v } : { str: v }, 0, uuid);
  },
  192: (d, ctx, uuid) => {
    const v = d ? (d.it ?? d.it1) : undefined;
    if (typeof v !== 'number') { ctx.ack(192, uuid); return; }
    // 重置：按客户端公式扣绑金（2 × max(spent−20,0)，上限 resetTianfu_Cost），把该方案所有节点归零。
    // `nothing-to-reset` 仍回显（spent=0 ⇒ 客户端本来就没有可归零的状态，无漂移风险，且保住历史回显契约）；
    // 扣不起钱等真失败回空 ack，避免「客户端清了、服务端还留着」的错位。
    const p = ctx.player;
    if (p) {
      const r = talentReset(p, v);
      if (r.ok) {
        world.save();
        pushMoneyAll(ctx, p, 0);
        ctx.log(`TALENT RESET 192 ascription=${v} spent=${r.spent} cost=${r.cost} money=${p.money}`);
      } else if (r.reason !== 'nothing-to-reset') {
        ctx.log(`TALENT 192 reject ${r.reason} ascription=${v} cost=${r.cost} money=${p.money}`);
        ctx.ack(192, uuid);
        return;
      } else {
        ctx.log(`TALENT 192 nothing-to-reset ascription=${v}`);
      }
    }
    ctx.send(192, isHot() ? { it1: v, it2: 0 } : { it: v }, 0, uuid);
  },

  // C2S_58 / C2S_189：装备方案切换、技能自动/手动切换（1.0.482 热更客户端测绘）。
  // 请求与响应同号且同型：58 = IntMsg{it} / 189 = IntStrMsg{intValue,strValue}；
  // proto/msgmap.json 与 proto/hot/msgmap.json 两表对这两个号完全一致，无需适配。
  // 此前无 handler → generic 兜底回全零包且都非空帧会真下发：58 是 {it:0}(0800,2B)、
  // 189 是 {intValue:0,strValue:''}(08001200,4B)。客户端 netFun[S2C_58] 把 t.it 写进
  // skillPresetPlan.equipUse（本应是 selectIndex+2>=2，收到 0 会错位）；netFun[S2C_189]
  // 交给 SkillManager.skillAutoOrHandChange(t)，后者用 strValue 索引 skillInfo、
  // 把 type 设为 intValue —— strValue='' 永不命中、intValue 恒 0 让「手动」按钮失效。
  // 与 190/191/192 同构：generic 全零包会把错值喂给消费者，故必须原样回显合法请求值；
  // 拿不到值只回空 ack（ack 不写 traffic log，客户端 0==n&&t 守卫会安全跳过），
  // 不回空字符串帧以免 skillInfo[''] 误命中。
  // 实测 protobufjs 的 fromObject+encode 会显式写出 0 值字段（0800），
  // decodeReq(defaults:false) 能拿到 intValue:0；客户端 189 自动按钮发 intValue:0
  // 也是合法值，必须原样回显（校验用 typeof==='number'，不能用 truthy 把 0 挡掉）。
  // 58 切换装备页（`RoleZhuangBeiView.reqUseEquip()` 发 `{it: equipTab.selectIndex+2}` ⇒ 2 冒险 / 3 挑战）。
  // r322 Stage 1（P0-5）：改前是**纯回显**，服务端不留状态 ⇒
  //   ① 客户端切页后重登又回到第 2 页；② 切页只是「视觉操作」（两页装备同时计入攻防，护甲翻倍）。
  // 现落库 `p.equipUse`，`combatstat.combatStatsOf` / `playerview.zhanliOf` 只算当前页。
  // 取不到合法值时回 0 号帧不写库（客户端 0 码守卫会忽略本地切换，避免把面板打成 undefined）。
  58: (d, ctx, uuid) => {
    const v = d ? d.it : undefined;
    if (typeof v !== 'number' || (v !== 2 && v !== 3)) { ctx.ack(58, uuid); return; }
    const p = ctx.player;
    if (!p) { ctx.send(58, { it: v }, 0, uuid); return; }
    p.equipUse = v;
    world.save();
    ctx.send(58, { it: v }, 0, uuid);
    pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
      money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
      stren: strenBonusSplit(p.strengLvs, equipUseBags(p)),
    }), uuid);
    ctx.log(`EQUIP USE 58 -> page ${v} (zhanli=${zhanliOf(p)})`);
  },
  189: (d, ctx, uuid) => {
    const iv = d ? d.intValue : undefined;
    const sv = d ? d.strValue : undefined;
    if (typeof iv !== 'number' || typeof sv !== 'string' || !sv) { ctx.ack(189, uuid); return; }
    ctx.send(189, { intValue: iv, strValue: sv }, 0, uuid);
  },

  // C2S_62 / C2S_402 / C2S_498 / C2S_500 / C2S_642 / C2S_748：EventCenter.emit 回退层消费者。
  // 1.0.482 热更客户端 NetClient.onDealMessage 分发：netFun[n] 存在则走 netFun，
  // 否则 c.instance.emit(n, e, o, l)（c = EventCenter）；这 6 个号都不在 netFun 121 注册表，
  // 而是 UI 经 EventProxy.addEvent(S2C_N, cb) 订阅（事件名 = 数字 msgId，与 emit(n,...) 对齐）。
  // req/resp 四表同名（proto/msgmap.json 与 proto/hot/msgmap.json 对这 6 号完全一致）：
  //   62 = Id2Msg{str1,str2}、402 / 498 / 748 = IntMsg{it}、500 / 642 = IdMsg{str}。
  // → 合法请求值原样回显，让真实 UI 流程（继承 / 托管 / 副本领奖 / 礼包 / 战报回放 / 年兽）
  //   拿到自己发出去的值（500 getGiftRewardById(e.str)、642 huifangId=n.str、748 e.it/100）。
  // 与 58/189（netFun 层、回调有 0==n&&t 守卫、缺值回空 ack）行为不同：addEvent 层回调
  // 402 / 500 / 642 / 748 直接解引用 body 字段且无 body 守卫，而 S2C len=0 时空 ack 会让
  // onDealMessage 的 a=null → o=null → 回调拿到 body=null 触发 TypeError。故缺值路径回
  // 「零值非空帧」（IntMsg{it:0}=0800、IdMsg{str:''}=0a00、Id2Msg 空=0a001200），与改前
  // GENERIC_RESP 兜底一致、body 非 null、监听器解引用安全；合法值路径仍原样回显。
  // 实测 protobufjs encodeResp 对零值对象编码为非空帧（见 docs/hot-s2c-consumers.md）。
  // 62 精造继承（第 218 轮起不再是纯回显）：str1 目标装备、str2 被继承装备，互换已消耗精造石与精造属性。
  // 口径：ScriptFanYiData SCRIPTFANYI001258「继承成功后两件装备消耗的精造石和精造属性会互换」+
  // client-hot/JingzaoView.ts 的 S2C_62 处理器（本地互换 stone/lucky/forgeAttr/forgeScore 四项）。
  // 失败仍回「零值非空帧」（addEvent 层回调要求 body 非 null），但 code=-1，客户端 0==t 守卫不会本地互换。
  62: (d, ctx, uuid) => {
    const a = d ? d.str1 : undefined;
    const b = d ? d.str2 : undefined;
    const zeros = () => ctx.send(62, { str1: '', str2: '' }, -1, uuid);
    const p = ctx.player;
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b || a === b || !p) return zeros();
    const ia = p.items.find((x) => x.uuid === a);
    const ib = p.items.find((x) => x.uuid === b);
    if (!ia || !ib || !getEquip(ia.tempId) || !getEquip(ib.tempId)) return zeros();
    // 花费：ConstantData.InheritanceCostBM（客户端 JingzaoDlg 用 MONEY_B=10002 显示，本仓库 10002 即 p.money）
    const cost = fgInheritCost();
    if (p.money < cost) return zeros();
    fgSwapForge(ia, ib);
    if (cost > 0) p.money -= cost;
    world.save();
    ctx.send(62, { str1: a, str2: b }, 0, uuid);
    if (cost > 0) pushMoneyAll(ctx, p, uuid);
    ctx.log(`FORGE 62 jicheng ${ia.tempId}(${a}) <-> ${ib.tempId}(${b}) stone=${ia.stone ?? 0}/${ib.stone ?? 0}`);
  },
  402: (d, ctx, uuid) => {
    // 第 219 轮定性：托管开关确认，不是状态查询。
    // 客户端契约（client-hot/AIManager.ts 的 S2C_402 消费点，逐字）：
    //   if (1==e.it) { playerData.tuoGuanStatus=0; … resetData(); }
    //   else        { playerData.tuoGuanStatus=1; 记录 mapId/gjPoint; startGuaJi(); }
    // 所以 it=0 是**开启托管**、it=1 是**停止托管**。r313（Stage 3b）把这条状态真正落到 session 上：
    // 官方 20261123-1902 / 1920-relogin 的实录里 C2S_402{it:0} 之前 406/407 一帧都没有，之后
    // 406 随每次击杀一条、407 每刀一条地喷出来（x5935 / x6694）；而没开过托管的 20261124-s1
    // 全段 406/407 恒 0 帧。⇒ 406/407 必须严格由本开关门控，否则「未开托管多喷帧」。
    //
    // r315：状态落存档（`p.tuoguan.run`），三态转移见 server/src/tuoguanstate.ts：
    //   it=0 ⇒ 0→1（全量清零重开：stats/loot/logs 全空，不并入上一轮；官服 1902 stop→start 口径）
    //   it=1 ⇒ 1→2（结算：endMs=now 且夹到 startMs+capMs；mapId 置空，官服 status=2 帧省略该字段）
    // `2` 本轮**没有**回 0 的入口（无官服 C2S_409 实录 + 不动 bag7），只能被 it=0 覆盖成 1。
    const v = d ? d.it : undefined;
    const cancel = v === 1 ? 1 : 0;
    const p = ctx.player;
    const now = Date.now();
    if (p) {
      if (cancel) {
        const run = gjSettle(p, { now });
        if (run.state === 2) {
          // r315 收尾：状态切换点必须「立刻落盘」，不能只 markDirty 等 1s debounce ——
          // 实测 SIGKILL 打在切换点后 120ms 时，存档里还是旧的 state=1（见 tools/check-tuoguanpersist.mjs
          // P2 的失败基线）。停托管是低频人工动作，多一次原子写没有成本。
          world.save();
          world.flushNow();
          ctx.log(`TUOGUAN 402 stop -> state=2 endMs=${run.endMs} stats=${JSON.stringify(run.stats ?? {})}`);
        } else {
          ctx.log('TUOGUAN 402 stop (no active run)');
        }
        ctx.tuoGuanOn = false;
        clearGuaJiStop(ctx);
      } else {
        const run = gjStart(p, { now, mapId: String(p.mapId ?? ''), x: ctx.px, y: ctx.py });
        world.save();
        world.flushNow(); // r315 收尾：0→1 是切换点，立刻落盘（理由同上面的 it=1 分支）
        ctx.tuoGuanOn = true;
        armGuaJiStop(ctx, run);
        ctx.log(`TUOGUAN 402 start -> state=1 capMs=${run.capMs} map=${run.mapId} at ${run.beforeMap?.x},${run.beforeMap?.y}`);
      }
    }
    ctx.send(402, { it: cancel }, 0, uuid);
  },
  498: (d, ctx, uuid) => {
    const v = d ? d.it : undefined;
    if (typeof v !== 'number') { ctx.send(498, { it: 0 }, 0, uuid); return; }
    ctx.send(498, { it: v }, 0, uuid);
  },
  // 748 年兽捐献：客户端 button_juanxian 发 {it: togSel.isChecked ? juanXianCostMax : 1}，
  // 回 IntMsg{it: 捐献进度百分比}（客户端 onShowJuanXianPro 用 e.it 直接当百分比画进度条与 "N%"）。
  // 第 228 轮去回显：原来把请求值原样回传（捐 20 就显示 20%，实际什么都没扣没发）。
  // 现在走 SpringConstData 真值：juanXianCost='I0120051,1' 扣料、juanXianReward='I0090165,1' 发奖、
  // 进度落 p.spring.nianDonate（sfDonateApply），746 的 donate 字段同口径读它。
  748: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ctx.send(748, { it: 0 }, 0, uuid);
    const snap = springBag0Snapshot(p, sfDonateQuote(p, 1).costTempId);
    const q = sfDonateApply(p, d ? d.it : undefined);
    if (!q.ok) {
      ctx.log('SPRING 748 reject reason=' + (q.reason ?? '?') + ' want=' + q.want + ' cost=' + q.costCount);
      // 失败也回当前真实进度（code=0 让客户端画面与服务端一致，绝不回一个假百分比）。
      // 注意：不能拿 q.percent - q.want 反推——满进度时 q.percent 已被 clamp 到 100，减 want 会算出比真实进度更小的值。
      const cur = Math.max(0, Math.min(100, Number(p.spring?.nianDonate ?? 0) || 0));
      return ctx.send(748, { it: cur }, 0, uuid);
    }
    springPushBag0Spend(ctx, q.costTempId, snap);
    const got = springGrantAwards(ctx, q.grants);
    world.save();
    ctx.log('SPRING 748 ok want=' + q.want + ' cost=' + q.costCount + ' percent=' + q.percent + ' got=' + (got.join(',') || '-'));
    ctx.send(748, { it: q.percent }, 0, uuid);
  },
  500: (d, ctx, uuid) => {
    const v = d ? d.str : undefined;
    if (typeof v !== 'string') { ctx.send(500, { str: '' }, 0, uuid); return; }
    ctx.send(500, { str: v }, 0, uuid);
  },
  // 642 竞技场战报回放：client-hot ArenaRiZhiDlg 的 btn_hf 先 lookRiZhi=true 再发 IdMsg{str:battleId}，
  // S2C_642 的回调只有 `0==e && (huifangId = n.str, closeDlg(ArenaRiZhiDlg))` —— 它**不开**战斗界面。
  // 开战界面唯一入口是 ArenaPkManager.onTZSuccess（由 S2C_635 驱动，lookRiZhi=true 时无条件 showDlg），
  // 所以回放必须按「637(CombatLogList) -> 635(ArenaRankInfo) -> 642{str:duelId} code=0」三帧下发，
  // 少任何一帧客户端都只会关掉战报弹窗、永远不播。
  // 第 256 轮：战斗内核 v0 上线后，出场名单/胜负来自 arenapvp 的结算留档（duelArchiveOf）。
  // 无档案（进程重启后旧战报、伪造 id）才回到诚实拒绝：code=-1 + 空串（非 0 字节帧）。
  642: (d, ctx, uuid) => {
    const p = ctx.player;
    const rid = String(d?.str ?? '').trim();
    const arc = rid ? duelArchiveOf(rid) : null;
    if (!p || !arc) {
      ctx.log('ARENA 642 reject no-combat-log id=' + (rid || '-'));
      ctx.send(642, { str: '' }, -1, uuid);
      return;
    }
    // 顺序硬约束：637 必须先到（客户端 playBattle 读 initCombatLit 写下的 CombatList）
    for (const c of ctxsOfPlayer(p.id)) c.push(637, pvpReplayCombat(arc), 0, 0);
    ctx.send(635, arenaRankBody(ctx, liveCtxs, isHot(), world.allPlayers()), 0, 0);
    ctx.send(642, { str: rid }, 0, uuid);
    ctx.log('ARENA 642 replay ' + rid + ' viewer=' + p.id);
  },

  // C2S_682 IntMsg{it}：坐骑列表（MountManager.initData 每次进游戏都发）
  682: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 第 142 轮：热更表 StablesInfoResp.mountIds 是 repeated IntStrMsg{strValue,intValue}，
    // 旧表（proto/gamepb.proto:1609）还是 IdsMsg{strs}，所以按表分流。
    if (isHot()) return ctx.send(682, mountInfoPayload(p), 0, uuid);
    ctx.send(682, {
      typeAttrs: [],
      mountIds: { strs: p.mounts ?? [] },
      showId: p.mountShowId ?? '',
    }, 0, uuid);
  },

  // C2S_684（无载荷）：坐骑栏位信息，stablesLv 就是坐骑等级
  684: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const ids = p.mounts ?? [];
    ctx.send(684, { mountIds: { strs: ids }, haveCount: ids.length, stablesLv: p.maJiuLv ?? 0 }, 0, uuid);
  },

  // C2S_683 IntStrMsg{strValue:mountId, intValue:1 展示 / 0 取消}
  683: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const id = String(d?.strValue ?? '');
    const show = Number(d?.intValue ?? 0) === 1;
    if (show) {
      if (!getMount(id)) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
      p.mounts = p.mounts ?? [];
      if (!p.mounts.includes(id)) p.mounts.push(id);
      p.mountShowId = id;
    } else if (p.mountShowId === id) {
      p.mountShowId = '';
    }
    world.save();
    ctx.log(`MOUNT ${show ? 'SHOW' : 'HIDE'} ${id} ${getMount(id)?.name ?? ''}`);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
    pushMountInfo(ctx, p);
    // 第 215 轮：补 S2C_683 空帧。客户端 MountTipDlg.onUpdateMountShow(t,e) 只读 code（e 未用），
    //   服务端此前完整处理了展示/取消却不回包，回调永远等不到 → 界面卡在 showTag 状态。
    //   该号两表均无 resp 类型，只能走 ctx.ack（无 body）。
    ctx.ack(683, uuid);
  },

  // C2S_681（无载荷）：坐骑升级，消耗 maJiuLvData 的绑金 + 材料
  681: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const cur = p.maJiuLv ?? 0;
    const def = loadMaJiuLv().get(cur + 1);
    if (!def) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    if (p.lv < def.trainingLevel) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    if (p.money < def.bindMoney) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    for (const c of def.cost) {
      if (countItem(p, c.tempId) < c.count) return ctx.send(20, { errorNum: 0, param: [] }, 0, uuid);
    }
    p.money -= def.bindMoney;
    consumeItems(p, def.cost);
    p.maJiuLv = cur + 1;
    world.save();
    ctx.log(`MOUNT LEVEL ${cur} -> ${p.maJiuLv} cost=${def.bindMoney}money + ${def.cost.map((c) => c.tempId + 'x' + c.count).join(',')}`);
    ctx.send(681, { it: p.maJiuLv }, 0, uuid);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
  },

  // ---- 第 142 轮：坐骑骑乘族（server/src/mountride.ts）----
  // C2S_685 IdMsg{str: 坐骑道具的 tempId}：用道具激活坐骑。热更表没有 resp 类型 → 空 ack 只回 code，
  // 客户端 MountTipDlg.onActiveMount 只判 code，成功后 emit MOUNT_NEW_UPDATE 刷面板。
  685: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 旧表（proto/msgmap.json）没有 685 的请求类型，包体会被丢弃（日志 <- C2S_685 ?? bytes=0），
    // 因此旧表只回空 ack，不做任何状态变更。
    if (!isHot()) return ctx.ack(685, uuid);
    const tempId = String(d?.str ?? '');
    const r = mountActivate(p, tempId);
    if (!r.ok) {
      ctx.log(`MOUNT 685 activate fail ${r.reason} temp=${tempId}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 685 activate ${r.def?.id} ${r.def?.name} term=${r.def?.term} refund=${r.refund ?? 0}`);
    ctx.ack(685, uuid);
    if (r.refund) {
      ctx.send(11, {
        id: p.id,
        attrs: attrsOf(applyExp(p, 0), {
          money: p.money, gold: p.gold, equipLv: equipLvOf(p),
          stren: strenBonus(p.strengLvs),
          extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
        }),
      }, 0, 0);
    }
    pushMountInfo(ctx, p);
  },

  // C2S_686（无包体）：上骑。S2C_686 IdsMsg{strs:[实体 id]}，NetClient 遍历 strs 让对应 Thing 播上骑。
  686: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = mountSetRiding(p, true);
    if (!r.ok) {
      ctx.log(`MOUNT 686 ride fail ${r.reason}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 686 ride ${r.id} ${getMount(r.id)?.name ?? ''}`);
    if (!isHot()) return ctx.ack(686, uuid);
    const body = { strs: [p.id] };
    ctx.send(686, body, 0, uuid);
    // 同图其它连接也要看到这匹马（无 AOI 精算，按 mapId 全量广播，见 mountride.ts 诚实边界 ③）
    for (const c of liveCtxs) {
      if (c.connId === ctx.connId) continue;
      if (!c.player || c.player.mapId !== p.mapId) continue;
      c.send(686, body, 0, 0);
    }
  },

  // C2S_687（无包体）：下骑，回包同 686。
  687: (_d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    const r = mountSetRiding(p, false);
    world.save();
    ctx.log(`MOUNT 687 unride was=${r.id}`);
    if (!isHot()) return ctx.ack(687, uuid);
    const body = { strs: [p.id] };
    ctx.send(687, body, 0, uuid);
    for (const c of liveCtxs) {
      if (c.connId === ctx.connId) continue;
      if (!c.player || c.player.mapId !== p.mapId) continue;
      c.send(687, body, 0, 0);
    }
  },

  // C2S_688 IdMsg{str: 坐骑 id}：坐骑进阶。回 IntStrMsg{strValue: 坐骑 id, intValue: 新等级}
  // （客户端 onUpGradeMount 读 e.intValue 写 mountItem.level，e.strValue 与 net_mountId 相等时再发 686 常驻骑乘）。
  688: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return;
    // 旧表没有 688 的请求类型（包体同样被丢弃），只回空 ack。
    if (!isHot()) return ctx.ack(688, uuid);
    const id = String(d?.str ?? '');
    const r = mountUpgrade(p, id);
    if (!r.ok) {
      ctx.log(`MOUNT 688 upgrade fail ${r.reason} id=${id} lv=${r.level}`);
      return ctx.send(20, { errorNum: -1, param: [] }, -1, uuid);
    }
    world.save();
    ctx.log(`MOUNT 688 upgrade ${id} ${getMount(id)?.name ?? ''} -> ${r.level} cost=${r.cost?.gold ?? 0}gold`);
    ctx.send(688, { strValue: id, intValue: r.level }, 0, uuid);
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(applyExp(p, 0), {
        money: p.money, gold: p.gold, equipLv: equipLvOf(p),
        stren: strenBonus(p.strengLvs),
        extraAttrs: [{ key: 20054, value: p.mountShowId ?? '' }],
      }),
    }, 0, 0);
  },

  // C2S_111 ReleaseSkill -> S2C_111 ReleaseSkillResp（伤害与死亡都走 actors）
  111: (d, ctx, uuid) => {
    if (!ctx.player || !d) return;
    // 第 194 轮 M1-a：客户端传的 skillId 就是 realId（formatStr('%s%s', id, pad3(lv))）。
    // 先落 CD 台账，再把 120 推给同一请求；不拦截施法（服务端原本不校验 CD）。
    const castSkillId = String((d as any).skillId ?? '').trim();
    const sing = Number((d as any).startSing ?? -1);
    // r311 官服吟唱起手（20261124-s1 20015001/20017001 43/43 样本实测）：
    //   startSing=1 是客户端起手读条请求，官服仅回显 S2C_111（actors=[]、不扣蓝、不结算伤害、不入 CD）；
    //   读条结束发 startSing=0（或瞬发 startSing=-1）才真正扣蓝、算伤、触发 CD。
    if (sing === 1) {
      ctx.send(111, {
        ...(respOnly(111, d) ?? {}),
        id: ctx.player.id,
        startSing: 1,
        transient: Number((d as any).transient ?? 1),
        needChong: Number((d as any).needChong ?? 0),
        targetPixesX: Number((d as any).targetPixesX ?? 0),
        targetPixesY: Number((d as any).targetPixesY ?? 0),
        skillEffectId: '',
        time: Date.now(),
        actors: [],
      }, 0, uuid);
      return;
    }
    const castCdMs = scOnCast(ctx.player, castSkillId);
    // r310 官服蓝耗（20261124-s1 实测 S2C_11 的 currMp 轨迹）：官服 lv16 maxMp=1000，每次施法扣
    // SkillData.expend 的「类型1;数量」（奥术风暴 150 / 烈焰冲击 100 / 火球 50 / 炎爆 150），
    // 扣完立刻推 S2C_11{currMp}——官服 11 帧 298 条里 245 条就是这条蓝流。我方此前完全不扣蓝。
    const mpCost = skillMpCost(castSkillId);
    if (mpCost > 0) {
      ctx.mp = Math.max(0, ctx.mp - mpCost);
      ctx.player.mp = ctx.mp;
      ctx.send(11, { id: ctx.player.id, attrs: [{ key: ATT.currMp, value: String(ctx.mp) }] }, 0, 0);
    }
    // r292 官服对齐：官服 S2C_111 单帧 actors 分布 1x6023/0x789/2x128...（平均 1.07）——
    // 官服只结算 targetId 主目标（targetList 是广播范围，不是结算清单）。此前按 targetList
    // 全结算会把 AoE 5 目标全扣血，与官服节奏错位。改为：主目标 targetId 必结（活怪扣血/death），
    // targetList 其余目标按官服 2~5 actor 的少量出现保留结算但排在主目标之后。
    const primary = d?.targetId ? String(d.targetId) : '';
    const targets = (Array.isArray(d.targetList) && d.targetList.length
      ? d.targetList.map(String)
      : primary ? [primary] : []).filter((x) => !!x);
    if (primary && !targets.includes(primary)) targets.unshift(primary);
    const actors = targets.map((id) => {
      if (id === ctx.player!.id) {
        return {
          id: ctx.player!.id,
          death: 0,
          attackResult: 0,
          curHp: ctx.hp,
          hurt: 0,
          hatredName: '',
          status: 1,
          monsterExp: 0,
        };
      }
      const m = ctx.monsters.get(id);
      if (!m || m.dead) return null;
      const p2 = ctx.player!;
      // 第 267 轮：攻击力 = 等级基础 + 强化加成 + 已穿装备（EquipsData.mainAttr / 本地设计值兜底），
      // 并在 minAtk~maxAtk 区间内掷值。MonsterData 没有防御列，怪物侧不做减伤。
      const cs = combatStatsOf(p2);
      const atk = rollPlayerAttack(cs);
      const mdef111 = getMonster(m.tId);
      // r294 官方战斗判定链（三证：客户端 Attack_Result 枚举 + 官服 7398 actor 分布 + MonsterData 列）：
      //   MISS(0)/DODGE(3) hurt=0 —— 官服 0.7%/2.1%，怪 shanBi=0.02 对上 DODGE；
      //   ZHAOJIA(6) 减伤后 hurt（官服 85~134 vs SUCCESS 151~404 ≈ -45%）—— 怪 zhaoJia=0.1；
      //   CRIT(2) 官服 0.65%（48/7398），倍率 279/151≈1.8；SUCCESS(1) 其余。
      const mdice = Math.random();
      let attackResult = 1; // SUCCESS
      let hurtMul = 1;
      if (mdice < Number(mdef111?.shanBi ?? 0)) { attackResult = 3; hurtMul = 0; } // DODGE
      else if (mdice < Number(mdef111?.shanBi ?? 0) + Number(mdef111?.zhaoJia ?? 0) * 0.45) { attackResult = 6; hurtMul = 0.55; } // ZHAOJIA（官服有效招架率≈表值 45%，20261124-s1 实测 4.5% vs 表 0.1）
      const crit = attackResult === 1 && Math.random() < CRIT_RATE;
      if (crit) { attackResult = 2; hurtMul = CRIT_MUL; }
      // r301 官服技能系数：官服四个技能中位 152/206/226/405 差异全部来自技能本身，
      // 不乘系数时我方所有技能都是 72（攻击掷值）。表见 server/data/skill-damage-coef.json。
      const skillCoef = SKILL_DMG_COEF[castSkillId] ?? 1;
      const hurt = Math.round(atk * hurtMul * skillCoef);
      m.hp = Math.max(0, m.hp - hurt);
      // r318 Stage 2b（P0-1）：帮派 BOSS 的真实扣血进公会台账 —— 判死/进度条/宝箱解锁的唯一数据源。
      //   血量以服务端台账为准（m.hp 由「单只血量 - 本轮累计伤害」重算），避免客户端本地扣血与台账漂移。
      {
        const gbRowHit = gbRowOfMap(String(p2.mapId ?? ''));
        if (gbRowHit && String(gbRowHit.bossTid) === String(m.tId)) {
          const hr = gbAddDamage(p2, gbRowHit, hurt);
          if (hr.ok) {
            const prevDmg = Math.max(0, hr.dmg - Math.min(hurt, hr.dmg));
            const prevUnlocked = gbRungsUnlocked(gbRowHit, prevDmg);
            m.hp = Math.max(0, hr.hp - hr.dmg);
            m.maxHp = hr.hp;
            // 274 只在「打过一档血条」或「击杀」时推，避免每刀一帧把面板刷爆（60 档 ⇒ 最多 60 帧/轮）
            // r320（拍板 4）：274 是**同公会共享**进度条，跨档/击杀时向同公会在线成员广播，
            // 而不是只回给击杀者自己 —— 否则队友面板上的血条与宝箱解锁数不会跟着动。
            if (hr.unlocked > prevUnlocked || hr.killed) {
              const gid = String(p2.guild?.id ?? '');
              let pushed = 0;
              for (const c of liveCtxs) {
                if (!c.player || String(c.player.guild?.id ?? '') !== gid) continue;
                c.send(274, gbListBody(c.player), 0, 0);
                pushed += 1;
              }
              if (!pushed) ctx.send(274, gbListBody(p2), 0, 0);
            }
            if (hr.killed) ctx.log(`GUILD BOSS KILLED ${gbRowHit.id} dmg=${hr.dmg}/${hr.hp} week=${hr.weekDmg}`);
          }
        }
      }
      // r301 官服战斗流锚点：官服每刀必推 S2C_11{currHp/currMp}（20261124-s1 全量 attrs[24]x3449 /
      // attrs[25]x4415，窗口 42888 行内 111 x6498 同量级）—— 我方此前只在脱战回血/死亡/GM 改档时推 11，
      // 挂机 HP/MP 流整段缺失（S2C_11 官服 x4755 vs 我方 x384）。攻击结算处同步补推。
      ctx.send(11, { id: ctx.player.id, attrs: [
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
      // 第 197 轮：S2C_340 副本伤害统计。只记 FubenConfig 登记副本图，值为服务端真实扣血。
      fsHit(p2, String(p2.mapId ?? ''), hurt, fubenRowOf(String(p2.mapId ?? ''))?.boss.includes(m.tId) === true);
      // 第 204 轮：魔塔层图内的真实扣血进 1412 预伤害台账（离开层图后不再累加，阶段推进时整份重置）
      if (isMoTaMap(String(p2.mapId ?? '')) && p2.preHurt) motaPreHurtAdd(p2, hurt);
      // 第 207 轮：公会龙 / 终极 Boss 图内的真实扣血进 1640/1820 台账（进图复位，C2S_214 离图时发帧）
      {
        const glm = glSceneOfMap(String(p2.mapId ?? ''));
        if (glm) glDmgAdd(glm, p2, hurt);
      }
      // 被打就记仇恨：15 秒内即使跑出索敌半径也会继续追
      m.hateUntil = Date.now() + HATE_MS;
      // r320（拍板 2）：记仇恨目标与伤害贡献者。attackers 只增不清，重生时清空。
      m.hateTargetId = String(p2.id);
      attackersOf(m).add(String(p2.id));
      if (process.env.AI_DEBUG) ctx.log(`HIT ${m.id} hp=${m.hp} hate=${m.hateUntil}`);
      // 第 260 轮：主线剧情战斗血线对白（PoltConstantData 的 0.6/0.4/0.2 → 10009/10010/10011，只推客户端认的三条）。
      if (String(p2.mapId ?? '') === PLOT_MAP && m.maxHp > 0) plotPushOnHp(ctx, p2, m.hp / m.maxHp);
      const death = m.hp === 0 ? 1 : 0;
      if (death) {
        m.dead = true;
        // 第 167 轮：杀怪台账（TuoGuan 410 的 F_KillMonsterByTid 条件），5 秒节流落档
        tgKillNote(ctx.player!, m.tId);
        if (Date.now() - tgKillSaveAt >= 5000) {
          tgKillSaveAt = Date.now();
          world.save();
        }
      }
      // r294 官服 Actor 契约（300 帧 wire 级实测，20261124-s1）：
      //   官服恒发 id/death/attackResult/curHp/status/hatredName/monsterExp(93%)/hurt；
      //   hatredName 显式空串（wire 0x52 00）；monsterExp 死亡帧=MonsterData.exp（实测恒 13 对 Mb1003001）、
      //   存活帧 0 省略；官服从不发 dispX/dispY —— 官服没有击退表现，我方 CRIT 击退移除（官服为准）。
      return {
        id: m.id,
        death,
        attackResult,
        curHp: m.hp,
        hurt,
        hatredName: '',
        status: 1,
        monsterExp: death ? (mdef111?.exp ?? 0) : 0,
      };
    }).filter(Boolean);
    const castBody = {
      // r301 官服 wire 形状（7292 帧全量字段普查）：官服 111 只写
      //   id/skillId/actors/selfX/selfY/releaseX/releaseY/targetX/targetY/dir/time/attackType/
      //   startSing/transient/targetId/castingTime/needChong/targetPixesX/targetPixesY/skillEffectId，
      //   从不写 source/isTrigger/buffCount（field 4/18/19 wire 全无）。blankResp 的全 0 预填会把
      //   这三个 0 显式写上 wire（protobufjs 对显式 0 也编码），与官服字节形状不符 → 改为
      //   「官服出现过的字段 ⊕ 请求回显(respOnly) ⊕ 结算结果」构造，不再用 blankResp 展开。
      ...(respOnly(111, d) ?? {}),
      id: ctx.player.id,
      // 官服 111 每一帧都带 startSing（7292/7292，值域 -1/0/1）；请求没带时默认 -1（Normal），
      // 否则客户端 SkillControl.useSkillResp 首行 setValue(net_skill_status, undefined) 会把动作整包丢掉。
      startSing: Number(d?.startSing ?? -1),
      transient: Number((d as any).transient ?? 0),
      needChong: Number((d as any).needChong ?? 0),
      targetPixesX: Number((d as any).targetPixesX ?? 0),
      targetPixesY: Number((d as any).targetPixesY ?? 0),
      skillEffectId: '',
      ...(actors.length ? { attackType: targets.some((id) => ctx.monsters.has(id)) ? 1 : 0 } : {}),
      time: Date.now(),
      actors,
    };
    // r320：施法者**只收一帧**（客户端 doRequestSkill 不本地预播动作，重复帧会重播 VFX/CD/音效）。
    // 同场景旁观者收同一份 body（uuid=0），他们靠这一帧播对手技能 + 刷怪物血条。
    ctx.send(111, castBody, 0, uuid);
    for (const q of sceneOthers(ctx, ctx.px, ctx.py)) q.send(111, castBody, 0, 0);
    // 技能增益 buff（如 20005001 aszh / 20007001 ryhj）：无怪物目标的增益释放推 S2C_112 + 属性快照
    if (!targets.some((id) => ctx.monsters.has(id))) {
      const sbf = skillBuffInfo(castSkillId);
      if (sbf) {
        const wireMs = sbf.durationMs > 0 ? sbf.durationMs + 100 : 120100;
        const timerMs = Math.max(200, Math.round(wireMs / TIME_SCALE));
        pushBuff(ctx, sbf.tId, wireMs, sbf.baseSkillId, castSkillId, timerMs);
        pushFullPlayerSnapshot(ctx);
      }
    }
    // 第 194 轮 M1-a：120 当前剩余 CD（旧表没有 resp，只能 HOT 下发）
    if (isHot() && castCdMs > 0) {
      ctx.push(120, { strValue: castSkillId, intValue: castCdMs }, 0, uuid);
    }
    // 第 194 轮 M1-a：31 陷阱实体。模板 = 'trap'+realId，命中 TrapData 才发；
    // 台账按地图保存，同一张图的其他在线玩家也收一帧（客户端 addTraps 按 id 去重）。
    {
      const mapId = String(ctx.player.mapId ?? '');
      const tx = Number((d as any).releaseX ?? (d as any).selfX ?? 0);
      const ty = Number((d as any).releaseY ?? (d as any).selfY ?? 0);
      const trap = tpAdd(mapId, ctx.player.id, castSkillId, tx, ty, Number((d as any).dir ?? 0));
      if (trap) {
        const trapBody = wvAroundTrap([trap]);
        ctx.send(31, trapBody, 0, uuid);
        for (const c of liveCtxs) {
          if (c.connId === ctx.connId) continue;
          if (!c.player || c.player.mapId !== mapId) continue;
          c.send(31, trapBody, 0, 0);
        }
        ctx.log('TRAP 31 ' + trap.templateId + ' id=' + trap.id + ' at ' + tx + ',' + ty);
      }
    }
    for (const a of actors as any[]) {
      if (!a.death) continue;
      onMonsterDead(ctx, a.id);
    }
  },

  // ══ 第 189 轮 Batch-B1：13 个 C2S 缺口号 ══════════════════════════════
  // 9/12/29/30/40/56/57/87/89/123/172/215/314；72/86 是 Batch-A2 的两个读请求，一并挂在这里。
  // 纯逻辑在 server/src/gmisc.ts（校验/归一化/载荷形状），本块只做取字段 + 回执 + 落库。
  9: (d, ctx, uuid) => {
    // 客户端 GmDlg 只上行、不读回执 ⇒ 恒 ack。
    // 第 190 轮：私服给朋友玩，充值链路不可用，改成 GM 指令发货币；只实现「发放」这一小撮，
    // 其余命令仍按原样只记日志（没有 GM 权限模型，不做危险操作）。
    const cmd = gmParseCommand(d?.str);
    const p = ctx.player;
    const known = gmKnownCommands().includes(cmd.cmd) ? 1 : 0;
    // 第 190 轮：发令口只对内网/本机开放（用户口径）。非内网连接一律只记日志、不执行、不回错帧
    //（GmDlg 只上行不读回执，回 -1 也没有意义）。act=deny#<peer> 便于事后审计。
    // v0.1 D2：ALLOW_GM=0 关网段放行；GM_ACCS 命中的 accId 例外放行（Docker NAT 后仍可自测）。
    const local = gmAllowed(ctx.peer, ctx.accountId);
    let act = local ? 'log' : 'deny#' + (ctx.peer || '-');
    if (p && local) {
      const n = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1] ?? cmd.args[0]) || 0)));
      if (cmd.cmd === 'addItem' || cmd.cmd === 'giveItem') {
        // addItem,<tempId>,<count>：10002=钻石、10004=绑钻、I*/装备=进背包（与 grantFwItem 同口径）
        const tempId = String(cmd.args[0] ?? '').trim();
        const cnt = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        // 第 232 轮：代金券 99999 / 源晶 11003 是 ItemData 里真实存在的数字道具，但 grantFwItem
        // 把「纯数字且非 10002/10004/10201/10202」一律当非法 id 丢弃，导致充值族（476）没有前置造数
        // 通道、真机验收卡死。这里只放宽 GM 发放口：凡 ItemData 里确有其行的数字 id 走 0 号包
        //（与 I 前缀同一条 pushBag0 路径），unknown 数字 id 仍然拒绝；生产奖励路径不变。
        let okItem = grantFwItem(ctx, tempId, cnt);
        if (!okItem && /^[0-9]+$/.test(tempId) && getItem(tempId)) {
          pushBag0(ctx, tempId, cnt);
          okItem = true;
        }
        act = okItem ? `give ${tempId}x${cnt}` : `fail ${tempId}x${cnt}`;
      } else if (cmd.cmd === 'addDiamond' || cmd.cmd === 'giveDiamond') {
        // 快捷别名：addDiamond,<count> → 钻石（money, key 10002）
        act = n > 0 && grantFwItem(ctx, '10002', n) ? `diamond+${n}` : 'fail diamond';
      } else if (cmd.cmd === 'addGold' || cmd.cmd === 'giveGold') {
        // 快捷别名：addGold,<count> → 绑钻（gold, key 10004）
        act = n > 0 && grantFwItem(ctx, '10004', n) ? `gold+${n}` : 'fail gold';
      } else if (cmd.cmd === 'adReset') {
        // 清空广告白送台账（重测用）
        p.adWelfare = { used: {}, total: 0, at: Date.now() };
        world.save();
        act = 'ad-reset';
      } else if (cmd.cmd === 'fbFree') {
        // fbFree,<mapId>,<n>：给当日副本免费次数加 n（仅内网；用于 315 联调）
        const mapId = String(cmd.args[0] ?? '').trim();
        const cnt = Math.max(0, Math.min(1_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        const g = fbFreeGrant(p, mapId, cnt);
        if (g.ok) {
          world.save();
          ctx.push(315, { key: mapId, value: g.left }, 0, 0);
          act = `fbFree ${mapId}+${cnt} left=${g.left}`;
        } else {
          act = `fail fbFree ${mapId} ${g.reason ?? 'unknown'}`;
        }
      } else if (cmd.cmd === 'swAdd') {
        // swAdd,<type>,<n>：给某个声望类型加 n 点（仅内网；用于 225 联调）。
        // 回包只推被改的那一行属性 + 等级，避免把 12 行全刷一遍。
        const type = Number(cmd.args[0]);
        const n = Math.max(0, Math.min(1_000_000_000, Math.trunc(Number(cmd.args[1]) || 0)));
        const sw = swAdd(p, type, n);
        if (sw.ok) {
          world.save();
          pushAttrs(ctx, p.id, [{ key: Number(sw.type), value: String(sw.points) }], 0);
          ctx.push(225, { it1: sw.type, it2: sw.level }, 0, 0);
          act = `swAdd ${sw.type}+${n} points=${sw.points} lv=${sw.level}`;
        } else {
          act = `fail swAdd ${cmd.args[0] ?? '-'} ${sw.reason ?? 'unknown'}`;
        }
      } else if (cmd.cmd === 'swReset') {
        // swReset：清空声望点数（重测用）。客户端要等下次登录或收到 225 才看到回到 lv1。
        act = swReset(p) ? 'sw-reset' : 'fail sw-reset';
        if (act === 'sw-reset') world.save();
      } else if (cmd.cmd === 'cdReset') {
        // cdReset：清空技能 CD 台账（重测用）。登录 S2C_193 的 cdTime 随之为 0。
        const cleared = scReset(p);
        world.save();
        act = 'cd-reset ' + cleared;
      } else if (cmd.cmd === 'cdSet') {
        // cdSet,<技能id>,<毫秒>：把剩余 CD 设成指定值（重测用）。技能 id 走 scRealId 规则。
        const set = scSet(p, cmd.args[0] ?? '10004', 1, Number(cmd.args[1] ?? 0));
        if (set) {
          world.save();
          act = 'cd-set ' + set.realId + ' left=' + Math.max(0, set.until - Date.now());
        } else {
          act = 'fail cd-set ' + (cmd.args.join('|') || '-');
        }
      } else if (cmd.cmd === 'zgzlSignin') {
        // zgzlSignin：模拟一次签到领取，把当日 F_EverydaySignin 置 1（仅内网，用于 2061–2064 联调）。
        act = zgOnSignin(p) ? 'zgzl-signin' : 'zgzl-signin already';
        if (act === 'zgzl-signin') world.save();
      } else if (cmd.cmd === 'zgzlKill') {
        // zgzlKill,<tid>,<n>：给当日击杀台账加 n 次（仅内网；F_KillMonsterByTid 用）。
        const tid = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const total = zgOnKill(p, tid, n);
        if (total > 0) {
          world.save();
          act = 'zgzl-kill ' + tid + ' day=' + total;
        } else {
          act = 'fail zgzl-kill ' + (tid || '-');
        }
      } else if (cmd.cmd === 'zgzlHyd') {
        // zgzlHyd,<n>：给当日活跃度加 n（仅内网；F_HydCount 用 hyStateOf(p).day）。
        const n = Math.max(0, Math.min(100, Math.trunc(Number(cmd.args[0]) || 0)));
        const hy = hyAddTask(p, Date.now(), n);
        world.save();
        act = 'zgzl-hyd day=' + hy.day;
      } else if (cmd.cmd === 'zgzlReset') {
        // zgzlReset：清空追赶助力台账（重测用）。
        act = zgReset(p) ? 'zgzl-reset' : 'fail zgzl-reset';
        if (act === 'zgzl-reset') world.save();
      } else if (cmd.cmd === 'gbFund') {
        // gbFund,<n>：给帮派资金加 n（联调帮派 Boss 召唤/宝箱扣费，正式玩法不经过这里）。
        const v = gbFund(p, cmd.args[0]);
        if (v >= 0) { world.save(); act = 'gb-fund money=' + v; }
        else act = 'fail gb-fund no-guild';
      } else if (cmd.cmd === 'gbDamage') {
        // gbDamage,<mapId>,<n>：直接给某帮派 Boss 记 n 点伤害（不召唤也能记，冲 needDamage 用）。
        const d = gbDamage(p, cmd.args[0], cmd.args[1]);
        if (d >= 0) { world.save(); act = 'gb-damage ' + String(cmd.args[0] ?? '-') + '=' + d; }
        else act = 'fail gb-damage';
      } else if (cmd.cmd === 'gbJx') {
        // gbJx,<n>：把本周捐献次数置成 n（274/233 的 weekJXNum 来源），273 门槛验收用。
        const n = gbJx(p, cmd.args[0]);
        if (n >= 0) { world.save(); act = 'gb-jx ' + n; }
        else act = 'fail gb-jx no-guild';
      } else if (cmd.cmd === 'plotDone') {
        // plotDone：把主线剧情标成已看完（登录 S2C_3.lookPlot=2，重测 PlotMainUI 前先打 plotReset）。
        p.plotDone = 2;
        world.save();
        act = 'plot-done ' + p.id;
      } else if (cmd.cmd === 'plotReset') {
        // plotReset：把主线剧情标成未看 + 清本连接的血线台账（重测 1395/1392/1393 用）。
        p.plotDone = 0;
        delete ctx.plotRate;
        world.save();
        act = 'plot-reset ' + p.id;
      } else if (cmd.cmd === 'hp') {
        // hp,<n>：把当前血量置成 n（重测 TBC 阵亡面板 1501/1791 用：hp,1 后让怪一击打死）。
        // 只动本连接的血量快照（ctx.hp 是战斗真源），并推 11 让客户端血条同步。
        const n0 = Math.max(0, Math.min(999999999, Math.trunc(Number(cmd.args[0]) || 0)));
        ctx.hp = n0;
        p.hp = n0;
        ctx.send(11, { id: p.id, attrs: [{ key: ATT.currHp, value: String(n0) }] }, 0, 0);
        act = 'hp ' + n0;
      } else if (cmd.cmd === 'tp') {
        // tp,<x>,<y>：把服务端的玩家坐标挪过去（重测阵亡/进场类链路用，配合 hp 让最近的怪一击打死）。
        // 只改本连接的服务端坐标（ctx.px/py 是怪物 AI 的判断真源）；客户端自身位置由后续进图帧纠正。
        const tx0 = Math.trunc(Number(cmd.args[0]) || 0);
        const ty0 = Math.trunc(Number(cmd.args[1]) || 0);
        ctx.px = tx0;
        ctx.py = ty0;
        act = 'tp ' + tx0 + ',' + ty0;
      } else if (cmd.cmd === 'setstren') {
        // setstren,<weidu>,<buwei>,<lv>（r322 Stage 1 新增）：直接置某部位强化等级。
        // 用途：门禁要把某部位顶到 MAX_STREN_LV-2 验证「满级拦截」，也方便真机把面板推到指定阶；
        // 只写 p.strengLvs 一个键 + 回推属性，不动钱/材料（那是被测链路自己该扣的）。
        const wd = Math.max(0, Math.trunc(Number(cmd.args[0]) || 0));
        const bw = Math.max(0, Math.min(STREN_PARTS - 1, Math.trunc(Number(cmd.args[1]) || 0)));
        const lv = Math.max(0, Math.min(MAX_STREN_LV, Math.trunc(Number(cmd.args[2]) || 0)));
        p.strengLvs = p.strengLvs ?? {};
        p.strengLvs[`${wd}:${bw}`] = lv;
        world.save();
        pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
          money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
          stren: strenBonusSplit(p.strengLvs, equipUseBags(p)),
        }), 0);
        act = `setstren ${wd}:${bw} = ${lv}`;
      } else if (cmd.cmd === 'addtalent') {
        // addtalent,<n>（r322 Stage 2 新增）：追加天赋点。默认曲线是「等级 × 1（inferred）」，
        // 这个 GM 只动 p.talentExtra（总点数 = 等级 × 1 + extra），不碰已加点数，
        // 用来验证「点数够就能加、加到上限 / needPoint 门槛会拒」。
        const n0 = Math.max(0, Math.min(999, Math.trunc(Number(cmd.args[0]) || 0)));
        p.talentExtra = Math.max(0, Math.trunc(Number(p.talentExtra) || 0)) + n0;
        world.save();
        pushAttrs(ctx, p.id, [{ key: 20013, value: String(talentPointsTotal(p)) }]);
        act = `addtalent +${n0} total=${talentPointsTotal(p)}`;
      } else if (cmd.cmd === 'setlv') {
        // setlv,<n>（r292 新增，GM_WRITE 白名单外补登记）：把等级直接置成 n（官服回放对拍用——
        // 官服样本是 lv16/17，镜像角色 lv110 一刀秒怪 ⇒ 111 targetId 永远打在 dead 怪上，
        // 与官服「数刀杀一只」节奏完全对不上）。只动 p.lv 与经验归零，血量按新等级重算。
        const n0 = Math.max(1, Math.min(300, Math.trunc(Number(cmd.args[0]) || 0)));
        p.lv = n0;
        p.exp = 0;
        const s0 = statsOf(p.lv);
        ctx.maxHp = s0.maxHp;
        ctx.hp = s0.maxHp;
        p.hp = s0.maxHp;
        ctx.maxMp = s0.maxMp;
        ctx.mp = s0.maxMp;
        p.mp = s0.maxMp;
        pushAttrs(ctx, p.id, [{ key: ATT.lv, value: String(n0) }, { key: ATT.currHp, value: String(s0.maxHp) }]);
        world.save();
        act = 'setlv ' + n0;
      } else if (cmd.cmd === 'tanSum') {
        // tanSum,<n>：把弹珠累计抽取次数置成 n（1853 累计档门槛 60/120/180/240/300 验收用）。
        const n = tanSetSum(p, cmd.args[0]);
        world.save();
        act = 'tantan-sum ' + n;
      } else if (cmd.cmd === 'tanReset') {
        // tanReset：清空弹珠台账（累计次数/免费次数/已领累计档/最近抽中）。
        tanReset(p);
        world.save();
        act = 'tantan-reset ' + p.id;
      } else if (cmd.cmd === 'yjReset') {
        // yjReset：清空两族源晶累充礼包台账（1446/1447、1864/1865 验收与复位用）。
        act = 'gift3-reset n=' + yjReset(p);
        world.save();
      } else if (cmd.cmd === 'yjTotal') {
        // yjTotal：只读回显当前累计充值元数（充值台账 RcState.total 是礼包条件的唯一真源，排障用）。
        act = 'gift3-total ' + String(rcStateOf(p.recharge).total);
      } else if (cmd.cmd === 'gbReset') {
        // gbReset：清空本公会全部帮派 Boss 台账（重测 271–274 用）。
        const n = gbReset(p);
        if (n >= 0) { world.save(); act = 'gb-reset ' + n; }
        else act = 'fail gb-reset no-guild';
      } else if (cmd.cmd === 'zqReset') {
        // zqReset：清空战前签到台账（重测用，仅内网闸门内）。
        zqReset(p);
        world.save();
        act = 'zq-reset';
      } else if (cmd.cmd === 'zqtReset') {
        // zqtReset：只清团本战备任务/礼包台账（保留战前签到，重测 2143–2146 用）。
        zqtReset(p);
        world.save();
        act = 'zqt-reset';
      } else if (cmd.cmd === 'hytReset') {
        // hytReset：清空半周年任务台账（重测 1887/1888/1889 用）。
        const n = hytReset(p);
        world.save();
        act = 'hyt-reset ' + n;
      } else if (cmd.cmd === 'hytAdd') {
        // hytAdd,<任务id>,<n>：给半周年任务进度加 n（按该任务的进度桶；F_HdSign/F_Hyd/F_CopyMapSucc/F_Advert 也支持）。
        const id = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const cur = hytAdd(p, id, n);
        if (cur > 0) {
          world.save();
          act = 'hyt-add ' + id + '=' + cur;
        } else {
          act = 'fail hyt-add ' + (id || '-');
        }
      } else if (cmd.cmd === 'hgReset') {
        // hgReset：清空回归活动台账（重测 1332/1333/1335/1351 用）。
        p.hgAct = undefined;
        world.save();
        act = 'hg-reset';
      } else if (cmd.cmd === 'hgAdd') {
        // hgAdd,<sign|copytype|map|hyd>,<key>,<n>：给回归任务进度加 n（sign 的 key 传 - 即可）。
        const kind = String(cmd.args[0] ?? '').trim();
        const key = String(cmd.args[1] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[2]) || 1)));
        const ready = hgAdd(p, kind, key, n, Date.now());
        world.save();
        act = 'hg-add ' + kind + ',' + key + ',' + n + ' ready=' + ready.length;
      } else if (cmd.cmd === 'bsReset') {
        // bsReset：清空宝石台账（插槽/部位洗练/多彩），重测 1961–1977 用。
        p.baoshi = undefined;
        world.save();
        act = 'bs-reset';
      } else if (cmd.cmd === 'wearEquip') {
        // wearEquip,<tempId>[,<bag>[,<itemLv>[,<minAtk>[,<maxAtk>[,<def>]]]]]（r295 新增）：
        // 直接把装备放进「已穿戴」bag（默认 3=bodyEquip2，官服 lv16 玩家的 8 件全在 bag=3，
        // 20261124-s1 的 S2C_1 实测）。combatStatsOf 只认 bag 2/3，GM addItem 的 bag=4 是背包
        // 不参与攻防。minAtk/maxAtk/def 是装备实例洗练值（官服 S2C_1 items[].mainAttr 直接给了
        // 真值：法杖 minAttackVal=53/maxAttackVal=80、防具 defenseVal=35~41）——random=1 模板
        // 静态表全空，实例属性只能这样带进来。
        const eqId = String(cmd.args[0] ?? '').trim();
        const bagW = Math.max(2, Math.min(3, Math.trunc(Number(cmd.args[1]) || 3)));
        const itemLvW = Math.max(1, Math.min(300, Math.trunc(Number(cmd.args[2]) || 0)));
        const minAtkW = Math.max(0, Math.trunc(Number(cmd.args[3]) || 0));
        const maxAtkW = Math.max(0, Math.trunc(Number(cmd.args[4]) || 0));
        const defW = Math.max(0, Math.trunc(Number(cmd.args[5]) || 0));
        if (isEquipId(eqId) && getEquip(eqId)) {
          const slot = firstFreeSlot(p.items, bagW);
          const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
          const mainAttrW: Array<{ strValue: string; strValue2: string }> = [];
          if (minAtkW > 0) mainAttrW.push({ strValue: 'minAttackVal', strValue2: String(minAtkW) });
          if (maxAtkW > 0) mainAttrW.push({ strValue: 'maxAttackVal', strValue2: String(maxAtkW) });
          if (defW > 0) mainAttrW.push({ strValue: 'defenseVal', strValue2: String(defW) });
          const rec: ItemRecord = { uuid, tempId: eqId, count: 1, bag: bagW, slot, itemLv: itemLvW || undefined, mainAttr: mainAttrW.length ? mainAttrW : undefined };
          p.items.push(rec);
          ctx.send(10, {
            addList: [bagItemInfoOf(rec, bagW, slot, p.createdAt, { withTar: true })],
            delList: [], uptList: [], operate: 1,
          }, 0, 0);
          world.save();
          act = `wear ${eqId} bag${bagW}#${slot} lv${itemLvW} atk${minAtkW}~${maxAtkW} def${defW}`;
        } else act = `fail wear ${eqId}`;
      } else if (cmd.cmd === 'tuoguanSeed') {
        // tuoguanSeed,<ageSec>[,<money>,<exp>,<mons>,<boss>]（r314 Stage 4）：回放态预置「托管已挂秒数 + 累计基线」，
        // 让 407 的 moneyRate/expRate 分母与官服一致（官服 20261123-1902 窗口起点反解已挂 ≈2376s ≈ 40min，跨会话累计）。
        // r317 订正：原注释写 ≈158905s≈44h，那是 r315 之前 per-hour 公式下的凑值；速率口径改 per-minute 后
        // 旧值会让速率塌成 0/4（docs/r315-plan.md §11.1），数值口径由 tools/check-tuoguan407.mjs --unit 锁定。
        // ⚠ 测试钩子边界：只在 REPLAY_HOSTING_SEED=1 时生效（默认关）。只预置 ctx 态（断线即清），不置
        // tuoGuanOn —— 开托管仍只认产品路径 C2S_402{it:0}（它会把起点清零），所以夹具顺序是 402 → 本命令覆盖分母/基线。
        // 线上开托管永远从 0 起算，不调本命令时 402/403/406/407 行为完全不变。
        if (process.env.REPLAY_HOSTING_SEED !== '1') {
          act = 'deny#tuoguanSeed-not-enabled';
        } else {
          const seedAge = Math.max(0, Math.trunc(Number(cmd.args[0]) || 0));
          const num = (i: number) => Math.max(0, Math.trunc(Number(cmd.args[i]) || 0));
          // r315：状态真相已搬到存档 run ⇒ 夹具必须写 run（把 startMs 回拨 seedAge、stats 预置官服基线），
          // 否则 407 的速率分母仍按「刚开托管」算、404 也会回 status=0。
          const seedRun = gjStart(p, { now: Date.now() - seedAge * 1000, mapId: String(p.mapId ?? ''), x: ctx.px, y: ctx.py });
          seedRun.stats = { money: num(1), exp: num(2), monsterNum: num(3), bossNum: num(4) };
          // 回拨 startMs 会立刻越过 2h 上限 ⇒ 上限到点定时器会 0ms 开火把 run 结算成 state=2
          //（实测：不扩 capMs 时 406/407 一帧都不发）。夹具必须同时把 capMs 撑到「回拨 + 一个完整上限」。
          seedRun.capMs = Math.max(Number(seedRun.capMs) || 0, seedAge * 1000 + gjCapDefaultMs());
          ctx.tuoGuanOn = true;
          armGuaJiStop(ctx, seedRun);
          act = `tuoguanSeed age=${seedAge} stats=${JSON.stringify(seedRun.stats)}`;
        }
      } else if (cmd.cmd === 'setstat') {
        // setstat,<maxHp>,<maxMp>[,<defense>]（r310/r311）：回放态把血蓝上限与护甲钉到官服真值（官服 lv16 = 1488/1000/418）。
        // 产品成长公式不动；不调本命令时行为完全不变。
        const mh = Math.trunc(Number(cmd.args[0]) || 0);
        const mm2 = Math.trunc(Number(cmd.args[1]) || 0);
        const df = Math.trunc(Number(cmd.args[2]) || 0);
        if (mh > 0 || mm2 > 0 || df > 0) {
          p.statOverride = {
            ...(mh > 0 ? { maxHp: mh } : {}),
            ...(mm2 > 0 ? { maxMp: mm2 } : {}),
            ...(df > 0 ? { defense: df } : {}),
          };
          const r0 = applyExp(p, 0);
          if (mh > 0) { if (ctx.dead) revivePlayer(ctx, 'gm setstat'); ctx.maxHp = mh; ctx.hp = mh; p.hp = mh; delete ctx.foodHeal; }
          if (mm2 > 0) { ctx.maxMp = mm2; ctx.mp = mm2; p.mp = mm2; ctx.mpAt = Date.now(); }
          pushAttrs(ctx, p.id, attrsOf(r0, { money: p.money, gold: p.gold, equipLv: equipLvOf(p) }));
          if (df > 0) {
            ctx.combatSig = undefined;
            pushAttrs(ctx, p.id, combatAttrsOf(p));
          }
          act = `setstat hp=${mh || '-'} mp=${mm2 || '-'} def=${df || '-'}`;
        } else act = 'fail setstat';
      } else if (cmd.cmd === 'setatk') {
        // setatk,<n>（r321）：把玩家攻击钉到 n（仅内网闸门内）。多 Boss 副本/团本验收要一刀秒，
        // 否则 400 万血首领要打上百刀。只写 statOverride.attack，不碰等级/装备/成长公式。
        const n0 = Math.max(0, Math.min(999999999, Math.trunc(Number(cmd.args[0]) || 0)));
        if (n0 > 0) {
          p.statOverride = { ...(p.statOverride ?? {}), attack: n0 };
          ctx.combatSig = undefined;
          world.save();
          act = 'setatk ' + n0;
        } else act = 'fail setatk';
      } else if (cmd.cmd === 'addDrop') {
        // addDrop,<uuId>,<tId>,<count>,<x>,<y>（r309）：把「官服 S2C_18 公告过的掉落物」按官服原 uuid/坐标
        // 注入我方世界。回放器只重放 C2S，官服 C2S_55 拾取的 uuid 在我方世界里本不存在 ⇒ 拾取链
        // （21 移除 / 10 入包 / 15 货币 / 33 提示）整段对不出来。这是回放态的补齐，不改产品行为。
        const [du, dt, dc, dx, dy] = cmd.args;
        if (du && dt) {
          ctx.drops.set(String(du), {
            tId: String(dt),
            count: Math.max(1, Math.trunc(Number(dc) || 1)),
            x: Math.trunc(Number(dx) || 0),
            y: Math.trunc(Number(dy) || 0),
            expireAt: Date.now() + SCENE_DROP_TTL_MS,
          });
          act = `addDrop ${du} ${dt}x${dc || 1}@${dx},${dy}`;
        } else act = 'fail addDrop';
      } else if (cmd.cmd === 'bsAdd') {
        // bsAdd,<tempId>,<n>：发宝石之尘 50001 / 多彩材料 I0000001 等（纯数字与 I 前缀都进 0 号包）。
        const id = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        if (id) {
          bsGrant(p, id, n);
          pushBag0(ctx, id, n);
          world.save();
          act = 'bs-add ' + id + '=' + n;
        } else act = 'fail bs-add';
      } else if (cmd.cmd === 'bsUnlock') {
        // bsUnlock,<id>：GM 测试钩子，跳过 60 级门槛直接解锁多彩槽（e2e 覆盖 1974–1976 用）。
        const id = String(cmd.args[0] ?? '').trim();
        if (id && bsDuoForceUnlock(p, id)) act = 'bs-unlock ' + id;
        else act = 'fail bs-unlock';
        world.save();
      } else if (cmd.cmd === 'zqtKill') {
        // zqtKill,<tid>,<n>：给团本战备击杀台账加 n 次（mainType 按 MonsterData 现查，缺失记空串）。
        const tid = String(cmd.args[0] ?? '').trim();
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const mdef = tid ? getMonster(tid) : undefined;
        const add = zqtOnKill(p, tid, mdef?.mainType ?? '', Date.now());
        if (add > 0) {
          world.save();
          act = 'zqt-kill ' + tid + ' mainType=' + (mdef?.mainType ?? '-') + ' n=' + n;
        } else {
          act = 'fail zqt-kill ' + (tid || '-');
        }
      } else if (cmd.cmd === 'zqtHyd') {
        // zqtHyd,<n>：给当日活跃度加 n 并同步团本战备累计（F_Hyd 用）。
        const n = Math.max(0, Math.min(100, Math.trunc(Number(cmd.args[0]) || 0)));
        const hy = hyAddTask(p, Date.now(), n);
        zqtHydTick(p, Date.now());
        world.save();
        act = 'zqt-hyd day=' + hy.day;
      } else if (cmd.cmd === 'afReset') {
        // afReset：清空愚人节寻宝台账（次数/星耀/累计档），仅内网 gmIsLocalAddr 闸门内。
        const cleared = afReset(p);
        world.save();
        act = 'af-reset leiji=' + cleared;
      } else if (cmd.cmd === 'afGive') {
        // afGive,<tempId>,<n>：发道具（默认 I0120055 寻宝券），用于本地验证 1859/912 的抽取链。
        const tid = String(cmd.args[0] ?? '').trim() || 'I0120055';
        const n = Math.max(1, Math.min(100000, Math.trunc(Number(cmd.args[1]) || 1)));
        const okGive = grantFwItem(ctx, tid, n);
        void okGive;
        world.save();
        act = 'af-give ' + tid + 'x' + n;
      } else if (cmd.cmd === 'afStar') {
        // afStar,<n>：直接设定星耀值（不动等级），用于本地验证 1857 升星。
        const n = Math.max(0, Math.min(1000000, Math.trunc(Number(cmd.args[0]) || 0)));
        const st = afStateOf(p);
        st.starNum = n;
        p.af = { sum: st.sum, starLv: st.starLv, starNum: st.starNum, leiji: st.leiji.slice() };
        world.save();
        act = 'af-star lv=' + st.starLv + ' num=' + n;
      } else if (cmd.cmd === 'cfReset') {
        // cfReset：清空 931/932 职业基金领取台账（重测用）。历轮验收会把 type=8 的 30 档领空，
        // 清空后 932 才又能走「真扣真发」路径；不动 tasks/superTier 之外任何字段。
        const n = cfReset(p);
        world.save();
        act = 'cf-reset ' + n;
      } else if (cmd.cmd === 'motaNext') {
        // motaNext：把当前魔塔阶段立刻推进一格（仅内网；用于本地验证 1416 的两类阶段事件）。
        const mst = motaStateOf(p);
        if (mst) {
          mst.phaseEndsAt = Date.now() - 1;
          const moved = motaTickNotice(mst, ctx);
          if (moved) world.save();
          act = 'mota-next phase=' + mst.phase + ' left=' + Math.max(0, mst.phaseEndsAt - Date.now());
        } else {
          act = 'mota-next no-guild';
        }
      }
    }
    // 第 232 轮：addItem 族原先不落盘（重启即丢），真机验收第三证「存档回读」因此取不到。
    // 其余 22 条 GM 子命令本来都 world.save()，这里让成功的发放也落盘，口径一致。
    if (act.startsWith('give ')) world.save();
    ctx.log('GM ' + (p?.name ?? '-') + ' level=' + gmCommandAllow(cmd.cmd) + ' known=' + known + ' cmd=' + cmd.cmd + ' args=' + cmd.args.join('|') + ' act=' + act);
    ctx.ack(9, uuid);
  },
  12: (d, ctx, uuid) => {
    // 装备页签（0 背包 / 4 宠物装备）：只做页签合法性门禁，不做整理排序。
    if (!gmEquipTabValid(Number(d?.it))) return ackCode(ctx, 12, -1, uuid);
    ctx.ack(12, uuid);
  },
  29: (d, ctx, uuid) => {
    // 改名：客户端 0==e 才关窗并提示成功 ⇒ 校验失败必须走 ackCode(-1)，否则玩家看到「成功」但名字没变。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 29, -1, uuid);
    const strValue = String(d?.strValue ?? '');
    const intValue = Number(d?.intValue);
    if (!gmNameTypeValid(intValue)) return ackCode(ctx, 29, -1, uuid);
    // 第 189 轮 Batch-B1：重名快照直接扫 world.players（store 没有按名索引，角色量级很小）。
    const others = world.allPlayers().filter((x) => x.id !== p.id).map((x) => String(x.name ?? ''));
    const chk = gmNameCheck(strValue, others);
    if (!chk.ok) return ackCode(ctx, 29, -1, uuid);
    p.name = strValue;
    world.save();
    ctx.ack(29, uuid);
  },
  30: (d, ctx, uuid) => {
    // 礼包兑换码：GiftData.txt 432 行没有任何码列 ⇒ gmGiftCodeCheck 恒 no_code_table，绝不回假成功。
    const r = gmGiftCodeCheck(d?.str);
    if (!r.ok) return ackCode(ctx, 30, -1, uuid);
    ctx.ack(30, uuid);
  },
  40: (d, ctx, uuid) => {
    // BUG(0)/建议(1) 反馈：响应类型就是 IntStrMsg，回显类型位 + trim 后的正文。
    const intValue = Number(d?.intValue);
    if (!gmFeedbackTypeValid(intValue)) return ackCode(ctx, 40, -1, uuid);
    const f = gmFeedbackCheck(d?.strValue);
    if (!f.ok) return ackCode(ctx, 40, -1, uuid);
    ctx.send(40, { intValue, strValue: f.text }, 0, uuid);
  },
  56: (d, ctx, uuid) => {
    // 装备锁切换：响应 IntMsg{it} = 切换后的 0/1。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 56, -1, uuid);
    const req = gmLockToggleReq(d);
    if (!req.ok) return ackCode(ctx, 56, -1, uuid);
    const it = p.items.find((x) => x.uuid === req.uuid);
    if (!it) return ackCode(ctx, 56, -1, uuid);
    const next = (it.lock ?? 0) === 1 ? 0 : 1;
    it.lock = next;
    world.save();
    ctx.log('ITEM LOCK ' + it.tempId + ' -> ' + next);
    ctx.send(56, { it: next }, 0, uuid);
  },
  57: (d, ctx, uuid) => {
    // 背包两格交换：MoveItemReq → MoveItemReq + S2C_10 位移帧（客户端靠 10 号刷新格子）。
    const p = ctx.player;
    if (!p) return ackCode(ctx, 57, -1, uuid);
    const parsed = gmMoveParse(d);
    if (!parsed.ok || !parsed.req) return ackCode(ctx, 57, -1, uuid);
    const req = parsed.req;
    const before: Array<{ uuid: string; tempId: string; count: number; bag: number; slot: number }> = [];
    for (const c of req.uuid ? [req.uuid] : []) {
      const x = p.items.find((v) => v.uuid === c);
      if (x) before.push({ uuid: x.uuid, tempId: x.tempId, count: x.count, bag: x.bag ?? 0, slot: x.slot ?? -1 });
    }
    const occupantProbe = p.items.find((x) => x.uuid !== req.uuid && (x.bag ?? 0) === req.to.x && (x.slot ?? -1) === req.to.y);
    if (occupantProbe) before.push({ uuid: occupantProbe.uuid, tempId: occupantProbe.tempId, count: occupantProbe.count, bag: occupantProbe.bag ?? 0, slot: occupantProbe.slot ?? -1 });
    const res = gmMoveApply(p.items, req);
    if (!res.moved) return ackCode(ctx, 57, -1, uuid);
    // gmMoveApply 返回的是浅拷贝（...it），落库必须按 changed 把 bag/slot 写回真实记录。
    for (const c of res.changed) {
      const live = p.items.find((x) => x.uuid === c.uuid);
      const next = res.items.find((x) => x.uuid === c.uuid);
      if (!live || !next) continue;
      live.bag = next.bag;
      live.slot = next.slot;
    }
    world.save();
    const mover = p.items.find((x) => x.uuid === req.uuid);
    if (mover) ctx.send(57, { Id: mover.uuid, currIndexX: mover.bag ?? 0, currIndexY: mover.slot ?? -1, tarIndexX: req.to.x, tarIndexY: req.to.y }, 0, uuid);
    const addList = res.changed.map((c) => {
      const live = p.items.find((x) => x.uuid === c.uuid)!;
      const b = before.find((x) => x.uuid === c.uuid);
      return { tempId: live.tempId, uuid: live.uuid, count: live.count, createTime: String(p.createdAt), currIndexX: live.bag ?? 0, currIndexY: live.slot ?? -1, tarIndexX: live.bag ?? 0, tarIndexY: live.slot ?? -1, isBind: 1, isLock: live.lock ?? 0, mainAttr: [], fromIndexX: b ? b.bag : 0, fromIndexY: b ? b.slot : -1 };
    });
    const delList = before.map((b) => ({ uuid: b.uuid, tempId: b.tempId, count: b.count, currIndexX: b.bag, currIndexY: b.slot }));
    ctx.send(10, { addList, delList, uptList: [], operate: 1 }, 0, 0);
  },
  72: (_d, ctx, uuid) => {
    // Batch-A2：强化等级总表（StrengthVerList）；OLD 表连 message 都没有 ⇒ 必须 isHot 拦。
    const p = ctx.player;
    if (!p) return;
    if (!isHot()) return ackCode(ctx, 72, 0, uuid);
    // r314 Stage 3：请求回包计入本次 enterRole 的登录批去重（官服冷启动 72 恰 1 帧，批不再补推）。
    ctx.loginBatchDone?.add(72);
    if (Number(p.plotDone) !== 2) noteColdStart(ctx, 'lookPlot');
    ctx.send(72, strengthVerPayload(p), 0, uuid);
  },
  86: (d, ctx, uuid) => {
    // Batch-A2：藏品属性汇总（AttrStatisticsResp），只算已激活卡（status=2）的等级成长。
    const p = ctx.player;
    if (!p) return;
    const verNum = Number(d?.it ?? 0);
    const cards = Object.entries(p.cards ?? {})
      .filter(([, v]) => (v?.status ?? 0) === 2)
      .map(([id, v]) => ({ id, lv: v?.lv ?? 0 }));
    ctx.send(86, csAttrStatistics(csCardAttrEntries(cards), verNum), 0, uuid);
  },
  87: (d, ctx, uuid) => {
    // 藏品卡片状态：只有 hot 表有这个号的 req/resp（旧表两栏都没有）。
    if (!isHot()) return ackCode(ctx, 87, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 87, -1, uuid);
    const typeStr = String(d?.str ?? '').trim();
    if (!/^-?\d+$/.test(typeStr)) return ackCode(ctx, 87, -1, uuid);
    const st = gmCardCollectState(undefined, typeStr);
    if (!st) return ackCode(ctx, 87, -1, uuid);
    const verNum = Number(d?.verNum ?? 0);
    const has = p.cards?.[String(st.id)];
    ctx.send(87, { id: String(st.id), num: has ? has.num : st.num, status: has ? has.status : st.status, verNum }, 0, uuid);
    // Batch-A2：S2C_90 卡数量增量（cardItemInfo），id 必须是 CangPinData 的卡 id（p.cards 的 key 就是）。
    const rows = Object.entries(p.cards ?? {}).map(([id, v]) => ({ id, count: v?.num ?? 0 }));
    const cl = csCardItemList(rows);
    if (cl.list.length) ctx.send(90, cl, 0, 0);
  },
  89: (d, ctx, uuid) => {
    // 分解预览：客户端列表空就关窗 ⇒ 空输入直接 -1；只预览，不扣不加。
    if (!isHot()) return ackCode(ctx, 89, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 89, -1, uuid);
    // HOT/OLD 表里 89 都没有 req 类型 ⇒ decodeReq(89) 恒 null，客户端实际把 uuid 列表塞在
    // 一个通用 IdMsg{str} 里上行（check-batch189b 探针照此模拟）；这里从 raw C2S 帧兜底取值。
    const rawIds = lastRawIds;
    lastRawIds = [];
    const rows: Array<{ tempId: string; count: number }> = [];
    for (const u of rawIds) {
      const x = p.items.find((v) => v.uuid === String(u));
      if (x) rows.push({ tempId: x.tempId, count: x.count });
    }
    const out = gmDecomposeItems({ items: rows });
    if (out.empty) return ackCode(ctx, 89, -1, uuid);
    ctx.send(89, { list: out.rows, hdEndTime: '' }, 0, uuid);
  },
  123: (d, ctx, uuid) => {
    // 复活变强面板：数据源是 p.lastDeath（死亡分支写入），damageInfo 至少 1 行否则客户端裸读崩溃。
    if (!isHot()) return ackCode(ctx, 123, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 123, -1, uuid);
    const snap = gmDeathSnapshot(p.lastDeath);
    if (!snap) return ackCode(ctx, 123, -1, uuid);
    ctx.send(123, snap, 0, uuid);
  },
  172: (_d, ctx, uuid) => {
    // 拍卖服务器类型：空 strs 会让客户端 canBuyReq 抛错 ⇒ 必须有兜底行。
    if (!isHot()) return ackCode(ctx, 172, 0, uuid);
    ctx.send(172, { strs: gmAuctionServerIds(['s1']) }, 0, uuid);
  },
  215: (d, ctx, uuid) => {
    // 西游 BOSS 挑战状态：响应只有 IntMsg，用 it 承载 BOSS 数字 id。
    const st = gmBossStatus(undefined, d?.str);
    if (!st.found) return ackCode(ctx, 215, -1, uuid);
    ctx.send(215, { it: st.id }, 0, uuid);
  },
  // C2S_314 IdMsg{str:mapId}：副本扫荡。第228轮：真结算（fuben.json 真表 + 315 次数账本）。
  // 次数不足 / 未知图 / 无奖励表 ⇒ code=-1，不扣次数、不发奖、不推 202。
  // 诚实边界：client-hot 里 FubenSweepDlg 无任何打开点（refresh 调用者为 0 ⇒ mapId 恒 ""），
  // 本号目前只能由协议层直接触发，属协议补全而非可玩功能；两版 msgmap 均无 314 的 resp 类型 ⇒ 只回帧头 code。
  314: (d, ctx, uuid) => {
    const p = ctx.player;
    const mapId = String(d?.str ?? '');
    const chk = gmSweepCheck(mapId);
    if (!chk.ok || !p) return ackCode(ctx, 314, -1, uuid);
    const gate = fbFreeGate(p, mapId);
    if (!gate.ok) { ctx.log('SWEEP REJECT ' + mapId + ' ' + String(gate.reason ?? '')); return ackCode(ctx, 314, -1, uuid); }
    const cfg = ffSweepReward(mapId);
    if (!cfg) { ctx.log('SWEEP REJECT ' + mapId + ' no-reward-table'); return ackCode(ctx, 314, -1, uuid); }
    // 有物品或有钱才值得发 202；两者皆空说明该行没有可用奖励，按拒绝处理（不发空奖励帧）。
    if (cfg.rewards.length === 0 && cfg.money <= 0) { ctx.log('SWEEP REJECT ' + mapId + ' empty-reward'); return ackCode(ctx, 314, -1, uuid); }
    const left = fbFreeConsume(p, mapId);
    if (left < 0) { ctx.log('SWEEP REJECT ' + mapId + ' race'); return ackCode(ctx, 314, -1, uuid); }
    const items: Record<string, unknown>[] = [];
    const r = applyExp(p, cfg.exp);
    p.money += cfg.money;
    ctx.send(11, {
      id: p.id,
      attrs: attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
    }, 0, 0);
    if (r.leveled) { ctx.maxHp = r.maxHp; ctx.hp = r.maxHp; }
    for (const pair of cfg.rewards) {
      const tId = pair[0];
      const count = pair[1];
      // 第 228 轮复核修正：奖励表里可能是 SC 前缀藏品（f1013 的 SC0000044/SC0000045），addItemToBag 对 SC 返回 false
      // 会被 continue 静默丢弃，而此时 fbFreeConsume 已经扣了次数 ⇒ 必须用 addCangPinItem（对 I/E/F 行为完全一致）。
      if (!addCangPinItem(ctx, tId, count)) { ctx.log('SWEEP DROP-SKIP ' + mapId + ' ' + tId + 'x' + count); continue; }
      items.push({ tempId: tId, count, uuid: 'fb-' + mapId + '-' + tId, isBind: 1, itemLv: 1 });
    }
    if (cfg.money > 0) items.push({ tempId: '10001', count: cfg.money, uuid: 'fb-money-' + Date.now(), isBind: 1, itemLv: 1 });
    world.save();
    ctx.push(315, { key: mapId, value: Math.max(0, left) }, 0, uuid);
    ctx.log('SWEEP ' + mapId + ' exp=' + cfg.exp + ' money=' + cfg.money + ' items=' + cfg.rewards.map((x) => x[0] + 'x' + x[1]).join(',') + ' left=' + left);
    ctx.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
    ctx.ack(314, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1194 客服跨服列表（HOT-only，只读） ----
  1194: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1194, 0, uuid);
    const r = b4CorssServerIdsRes(gwServerPayload(), d?.it);
    ctx.send(1194, r.payload, 0, uuid);
    ctx.log('B4 1194 kf it=' + String(d?.it ?? '-') + ' strs=' + r.payload.serverIds.strs.length);
  },
  // ---- 第 189 轮 Batch-B4：1361 转职确认（费用客户端本地判，服务端只记账） ----
  1361: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1361, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1361, -1, uuid);
    const r = b4RaceChange(d?.it, p.b4Ledger ?? null);
    if (!r.ok) return ackCode(ctx, 1361, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1361, r.payload, 0, uuid);
    ctx.log('B4 1361 race change it=' + String(d?.it ?? '-'));
  },
  // ---- 第 189 轮 Batch-B4：1365 QQ 大厅页签（只回显，客户端只看 code 后拉 1364） ----
  1365: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1365, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1365, -1, uuid);
    const r = b4PlatQqDaTing(d);
    if (!r.ok) return ackCode(ctx, 1365, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1365, r.payload, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1367 QQ 玩卡领取 ----
  1367: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1367, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1367, -1, uuid);
    const r = b4PlatQqWanKa(d);
    if (!r.ok) return ackCode(ctx, 1367, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1367, r.payload, 0, uuid);
  },
  // ---- 第 189 轮 Batch-B4：1369 大厅三段领取（成功必须回 it=2，客户端 2=已领/按钮禁用） ----
  1369: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1369, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1369, -1, uuid);
    const r = b4SanDuanClaim(d, !!(p.b4Ledger && p.b4Ledger['1369|claim']));
    if (!r.ok) return ackCode(ctx, 1369, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1369, r.payload, 0, uuid);
    ctx.log('B4 1369 sanduan claim it=' + r.payload.it);
  },
  // ---- 第 189 轮 Batch-B4：1391 剧情战斗进场（PoltData 无 jq1001 行，只做形状校验） ----
  1391: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1391, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1391, -1, uuid);
    const r = b4PlotBattleEnter(d);
    if (!r.ok) return ackCode(ctx, 1391, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ackCode(ctx, 1391, 0, uuid);
    // 第 283 轮：剧情进场必须真的把玩家切进 jq1001，否则客户端停在自己的 stage2 覆盖层上——
    //   实测症状＝HUD 已出（MainUI 起）但背景是剧情模糊底图、地图永不渲染、摇杆也没有任何 C2S_14。
    //   客户端 PlotMainUI.showSecondStage() 拿到 code=0 后只做「isBattle=true + 播 10005 对白」，
    //   切图是**服务端责任**：后续 skipBtn2 发 C2S_319(Xs_Bs000001) → startAutoMoveToMap('jq1001',…)，
    //   _doAutoMove 只有在 curMapId 已是 jq1001 才会走「同图寻路」，否则去 searchCrossMapPath(m1001→jq1001)
    //   必然为空 ⇒ 只弹一句 SCRIPTFANYI000453 然后静默卡死。
    const toMap = String(d?.str ?? '') || PLOT_MAP;
    if (getMap(toMap) && String(p.mapId ?? '') !== toMap) enterMapAt(ctx, toMap, NaN, NaN, 0);
    ctx.log('B4 1391 plot enter str=' + toMap + ' map=' + String(p.mapId ?? ''));
  },
  // ---- 第 260 轮：主线剧情战斗收尾（1393 plotOver / 1394 切换自动战斗） ----
  // 客户端 plotOver(): sendMsgCallBack(C2S_1393, null, cb => { Msg.lookPlot=2; closeDlg('PlotMainUI'); showDlg('MainUI'); ... })
  // 回调只在 code==0 时执行；msgmap 里 1393/1394 连 resp 类型都没有 ⇒ 只能发 code=0 的空载荷帧（ctx.ack）。
  1393: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1393, -1, uuid);
    // 记成「已看完」⇒ 之后登录 S2C_3.lookPlot=2，客户端不再进 PlotMainUI。
    p.plotDone = 2;
    // 第 282 轮：剧情收尾必须把玩家送回出生图。客户端 plotOver() 只做
    //   Msg.lookPlot=2; INIT_MANAGER; closeDlg('PlotMainUI'); showDlg('MainUI')，**不发切图**，
    //   而剧情 BOSS 图 jq1001 没有地图瓦片（resId 5006 官方资源里就是空的），留在原地就是一块黑图。
    //   出生图取 LoginMap 的官方落点（m1001 = 新手森林），坐标走 MapConfig.inPoints。
    const from = String(p.mapId ?? '');
    if (from === PLOT_MAP) {
      ctx.hp = Math.max(1, Number(ctx.maxHp ?? 100));
      p.hp = ctx.hp;
      ctx.dead = false;
      if (p) p.lastHurtAt = 0;
    }
    ackCode(ctx, 1393, 0, uuid);
    if (from === PLOT_MAP) {
      const home = PLOT_HOME_MAP;
      enterMapAt(ctx, home, NaN, NaN, 0);
      ctx.log('PLOT 1393 return home ' + home + ' hp=' + ctx.hp);
    }
    ctx.log('PLOT 1393 over lv=' + p.lv + ' map=' + String(p.mapId ?? ''));
  },
  1394: (d, ctx, uuid) => {
    // 客户端用 sendMsgCallBack(D.S2C_1394, ...) 发这个号（自身的 bug 用法），不回 ack 它的回调会一直挂着。
    ackCode(ctx, 1394, 0, uuid);
  },
  // ---- 第 261 轮：TBC 阵亡面板的两个出口（roadmap 族 tbc-relive）----
  // 1502：活动副本（S_f1019/20/21）阵亡面板的「离开」；1792：世界 Boss（fns005）阵亡面板的「离开」。
  // 两号在 hot/old 两表都没有 req/resp 类型 ⇒ 只能靠 enterMapAt 的 S2C_201 带 uuid 回包（同 214 口径）。
  1502: (_d, ctx, uuid) => tbReliveExit(1502, ctx, uuid),
  1792: (_d, ctx, uuid) => tbReliveExit(1792, ctx, uuid),
  // ---- 第 189 轮 Batch-B4：1415 魔塔预伤害退出（降级：无 1412 生产者，只清标记） ----
  1415: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1415, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1415, -1, uuid);
    const r = b4MotaPreHurtQuit(p.preHurt);
    b4Commit(ctx, p, r);
    world.save();
    ackCode(ctx, 1415, 0, uuid);
    ctx.log('B4 1415 mota quit map=' + String(d?.str ?? '-') + ' cleared=' + (r.flags?.cleared ? 1 : 0));
  },
  // ---- 第 264 轮：1447 十一活动源晶累充礼包领取（条件判定真做，见 server/src/yuanjing.ts） ----
  // 客户端 sendMsg(C2S_1447, {intValue: whetherCirculate?1:0, strValue: id}) 无回调 ⇒ 成功后必须推 1446 单行，
  // 否则面板进度/红点不刷新（ElevenGiftDlg 只在 Msg_1446 / Msg_1448 里更新）。
  1447: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1447, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1447, -1, uuid);
    const r = yjClaim('eve', p, d?.strValue, d?.intValue);
    if (!r.ok) {
      ctx.log('GIFT3 1447 reject ' + String(r.reason) + ' id=' + r.id + ' total=' + String(rcStateOf(p.recharge).total));
      return ackCode(ctx, 1447, -1, uuid);
    }
    b4Commit(ctx, p, { ok: true, code: 0, ledger: r.ledger, grants: r.grants, state: r.state } as B4Result);
    world.save();
    ctx.send(1447, r.payload, 0, uuid);
    const row = yjTaskRowOf('eve', p, r.id);
    if (row) ctx.push(1446, row, 0, 0);
    ctx.log('GIFT3 1447 claim id=' + r.id + ' loop=' + (r.flags?.loop ? 1 : 0) + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 189 轮 Batch-B4：1611 TBC 首充（msgmap 无 resp，只能 ack） ----
  // 第 226 轮：1611 按 GiftData type=38 真发 TBC 首充奖励（与 477 同构，只是表分支不同）。
  1611: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1611, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1611, -1, uuid);
    const giftId = Number(d?.strValue ?? 0);
    const slot = Number(d?.intValue ?? -1);
    const r = rcClaimSlot({ state: p.recharge }, { giftId, slot, tbc: true });
    if (!r.ok) { ctx.log('RECHARGE 1611 reject ' + String(r.reason) + ' gift=' + giftId + ' slot=' + slot); return ackCode(ctx, 1611, -1, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ackCode(ctx, 1611, 0, uuid);
    const push = apShouChongSlotPush(giftId, slot, 2, true);
    if (push.ok) ctx.send(1612, push.payload, 0, 0);
    ctx.log('RECHARGE 1611 claim gift=' + giftId + ' slot=' + slot + ' grants=' + (r.grants ?? []).length);
  },
  // ---- 第 189 轮 Batch-B4：1651 TBC 轮制领取（降级：复用 lunzhi.lzClaim 650 族结算链路） ----
  1651: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1651, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1651, -1, uuid);
    const shape = b4TbcLunZhi(d);
    if (!shape.ok) return ackCode(ctx, 1651, -1, uuid);
    const r = lzClaim(p, shape.payload.intValue, shape.payload.strValue);
    if (!r.ok) {
      ctx.send(1651, { intValue: r.kind, strValue: r.id }, -1, uuid);
      ctx.log('B4 1651 fail kind=' + shape.payload.intValue + ' id=' + shape.payload.strValue + ' ' + String(r.reason ?? ''));
      return;
    }
    world.save();
    for (const pu of r.pushes) ctx.send(pu.id, pu.body, 0, 0);
    ctx.send(1651, { intValue: r.kind, strValue: r.id }, 0, uuid);
    ctx.log('B4 1651 kind=' + r.kind + ' id=' + r.id + ' pushes=' + r.pushes.length);
  },
  // ---- 第 189 轮 Batch-B4：1698 乱入奖励量（只读，近似：min(50, ΣMotaState.kills)） ----
  1698: (_d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1698, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1698, -1, uuid);
    const st = motaStateOf(p);
    const r = b4MotaLuanRuAmount(st);
    ctx.send(1698, r.payload, 0, uuid);
    ctx.log('B4 1698 luanru it=' + r.payload.it + ' guild=' + (st ? st.guildId : '-'));
  },
  // ---- 第 189 轮 Batch-B4：1884 半周年寻宝单抽/十连（三张真表齐全） ----
  1884: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1884, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1884, -1, uuid);
    const r = b4TanBaoDraw(d, p.tanbao, { player: { items: p.items, money: p.money, gold: p.gold } });
    if (!r.ok) return ackCode(ctx, 1884, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(1884, r.payload, 0, uuid);
    // 1885 十连寻宝结果面板：客户端 HalfYearXunBaoDlg.showTenReward(e) 读 e.items 弹 LabourDayShowRewardView，
    // 只在十连时补一帧 TanBaoInfo（与 1884 同一份真实抽取结果，不重复发奖）。
    if (r.flags?.ten) ctx.send(1885, r.payload, 0, uuid);
    ctx.log('B4 1884 tanbao draws=' + String(d?.it ?? 1) + ' sum=' + (p.tanbao ? p.tanbao.sumCount : 0));
  },
  // ---- 第208轮：1888 半周年任务领取（HalfYearTaskData 54 行真配置；hytClaim 校验 id/type/进度/重复） ----
  1888: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 1888, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 1888, -1, uuid);
    const id = String(d?.strValue ?? '');
    const type = Number(d?.intValue ?? 0);
    const r = hytClaim(p, id, type);
    if (!r.ok) {
      ctx.log('HYT 1888 reject id=' + (id || '-') + ' type=' + String(type) + ' reason=' + r.reason);
      return ackCode(ctx, 1888, -1, uuid);
    }
    let granted = 0;
    for (const [tid, n] of r.awards) if (grantFwItem(ctx, tid, n)) granted++;
    world.save();
    ctx.send(1888, r.panel, 0, uuid);
    if (r.row) ctx.push(1889, r.row, 0, 0);
    ctx.log('HYT 1888 claim id=' + r.id + ' type=' + type + ' grants=' + granted + '/' + r.awards.length);
  },
  // ---- 第 189 轮 Batch-B4：2032 地晶商店购买（DiJingShopData 36 行真表） ----
  2032: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 2032, 0, uuid);
    const p = ctx.player;
    if (!p) return ackCode(ctx, 2032, -1, uuid);
    const shopId = String(d?.key ?? '');
    const bought: Record<string, number> = {};
    bought[shopId] = (p.b4Ledger && p.b4Ledger['dijingshop|' + shopId]) || 0;
    const r = b4DiJingBuy(d, { items: p.items, money: p.money, gold: p.gold }, bought);
    if (!r.ok) return ackCode(ctx, 2032, -1, uuid);
    b4Commit(ctx, p, r);
    world.save();
    ctx.send(2032, r.payload, 0, uuid);
    ctx.log('B4 2032 dijing shop=' + shopId + ' n=' + String(r.payload.intValue));
  },
  // ---- 第 189 轮 Batch-B6：跨服握手 / 充值下单确认 / 春节大奖 / 微信支付宝平台（8 号）----
  // 41 与 825 两表都没有 resp 类型，只能 ack；474/476/739/775/821/822 有 resp，回包走字面量 ctx.send。
  41: (d, ctx, uuid) => {
    const r = pmCrossLogin41(d, isHot());
    if (!r.ok) { ctx.log('B6 41 reject ' + String(r.reason)); return ackCode(ctx, 41, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ackCode(ctx, 41, 0, uuid);
    ctx.log('B6 41 cross-login ok hot=' + String(isHot()));
  },
  474: (d, ctx, uuid) => {
    if (!d) return ackCode(ctx, 474, -1, uuid);
    // 真实订单号只能来自支付平台下单接口；没有接入时保持 undefined ⇒ 模块回 no-table ⇒ 客户端不会进支付路径。
    const order: string | undefined = undefined;
    const r = pmRechargeOrder474(d, isHot(), { order });
    if (!r.ok) { ctx.log('B6 474 reject ' + String(r.reason)); return ackCode(ctx, 474, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(474, r.payload, 0, uuid);
  },
  // 第 226 轮：476 从「只回执」改为本地模拟充值真实到账（P7 解禁：充值族按本地模拟充值实现）。
  // 客户端只在两个充值弹窗里发这一帧：RechargePopDlg 固定 intValue3=0（弹窗本地显示代金券 99999 × rmb），
  // YuanjingRechargePopDlg 固定 intValue3=1（本地显示源晶 11003 × rmb）；没有支付平台 ⇒ 服务端按 RechargeData.rmb
  // 真扣对应道具、按 gold/money 真发、写 recharge 台账（每单 sim=1 标记非官方还原）。
  476: (d, ctx, uuid) => {
    const p = ctx.player;
    if (!p) return ackCode(ctx, 476, -1, uuid);
    const rechargeId = Number(d?.intValue ?? 0);
    const giftId = Number(d?.intValue2 ?? 0);
    const v3 = Number(d?.intValue3 ?? 0);
    if (isHot() && v3 !== 0 && v3 !== 1) { ctx.log('RECHARGE 476 bad intValue3=' + v3); return ackCode(ctx, 476, -1, uuid); }
    const via: 'rmb_item' | 'yuanjing' = isHot() && v3 === 1 ? 'yuanjing' : 'rmb_item';
    const r = rcApply(
      { playerId: String(p.id), state: p.recharge, countOf: (tempId: string) => rcCountOf(p, tempId) },
      { rechargeId, giftId, via },
    );
    if (!r.ok) { ctx.log('RECHARGE 476 reject ' + String(r.reason) + ' id=' + rechargeId + ' gift=' + giftId + ' via=' + via); return ackCode(ctx, 476, -1, uuid); }
    if (!r.applied) { ctx.log('RECHARGE 476 duplicate ' + r.orderId); return ctx.send(476, r.payload, 0, uuid); }
    b4Commit(ctx, p, r as B4Result);
    rcWalletCommit(ctx, p, r.wallet);
    world.save();
    ctx.send(476, r.payload, 0, uuid);
    rcPushRechargeOk(ctx, p, giftId);
    if (isHot()) {
      ctx.send(2131, rcSignPayload(rcStateOf(p.recharge)), 0, 0);
      ctx.send(2138, rcTotalPayload(rcStateOf(p.recharge)), 0, 0);
      // 第 264/265 轮：充值到账后推累充礼包四族全量快照（进度值与红点都只由全量帧刷新：
      // 1448 十一活动 / 1856 愚人节 / 1705 魔塔联动 / 1763 五一循环礼包）。
      ctx.push(1448, yjSnapshot('eve', p), 0, 0);
      ctx.push(1856, yjSnapshot('apr', p), 0, 0);
      ctx.push(1705, yjSnapshot('mt', p), 0, 0);
      ctx.push(1763, yjSnapshot('ld', p), 0, 0);
    }
    ctx.log('RECHARGE 476 ok ' + r.orderId + ' total=' + r.total + ' via=' + via);
  },
  739: (d, ctx, uuid) => {
    const p = ctx.player;
    const counts: Record<string, number> = {};
    if (p && p.b4Ledger) for (const k of Object.keys(p.b4Ledger)) if (k.startsWith('739|')) counts[k.slice(4)] = p.b4Ledger[k];
    const r = pmSpringBigPrize739({ counts, hdEndTime: undefined });
    if (!r.ok) { ctx.log('B6 739 reject ' + String(r.reason)); return ackCode(ctx, 739, -1, uuid); }
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(739, r.payload, 0, uuid);
  },
  775: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 775, 0, uuid);
    if (!d) return ackCode(ctx, 775, -1, uuid);
    // 微信 session_key 解密器属于平台侧能力，服务端没有 ⇒ 恒 no-table，绝不回空 str 让客户端 JSON.parse 抛错。
    const decode: ((e: string, i: string, k: string) => string) | undefined = undefined;
    const r = pmWxClub775(d, decode);
    if (!r.ok) { ctx.log('B6 775 reject ' + String(r.reason)); return ackCode(ctx, 775, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(775, r.payload, 0, uuid);
  },
  821: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 821, 0, uuid);
    const signature: string | undefined = undefined;
    const r = pmWxSignature821(d, signature);
    if (!r.ok) { ctx.log('B6 821 reject ' + String(r.reason)); return ackCode(ctx, 821, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(821, r.payload, 0, uuid);
  },
  822: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 822, 0, uuid);
    if (!d) return ackCode(ctx, 822, -1, uuid);
    const r = pmHwPaySign822(d);
    if (!r.ok) { ctx.log('B6 822 reject ' + String(r.reason)); return ackCode(ctx, 822, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    ctx.send(822, r.payload, 0, uuid);
  },
  825: (d, ctx, uuid) => {
    if (!isHot()) return ackCode(ctx, 825, 0, uuid);
    const r = pmAlipayClub825(d);
    if (!r.ok) { ctx.log('B6 825 reject ' + String(r.reason)); return ackCode(ctx, 825, -1, uuid); }
    const p = ctx.player;
    if (p) { b4Commit(ctx, p, r as B4Result); world.save(); }
    // 两表 resp 都是空 ⇒ 只 ack，不能 ctx.send(825, …)。
    ackCode(ctx, 825, 0, uuid);
  },
};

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
function ensureVocationSkills(p: PlayerRecord): void {
  if (!Array.isArray(p.skills)) p.skills = [];
  const have = new Set(p.skills.map((s) => String(s?.id ?? '')));
  for (const id of vocationSkillIds(Number(p.vocation ?? 0))) {
    if (!have.has(id)) {
      p.skills.push({ id, lv: 1 });
      have.add(id);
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
}

/**
 * S2C_193 `SkillsMsg` 的技能行（登录 pushSkills 与 r322 Stage 2 的 C2S_182 升级回包共用一份）。
 * `type=1` 是客户端的「可自动施放」标记（SkillManager.checkSKillIsAuto 判 type==1）；
 * `cdTime` 按 skillcd 台账填真实剩余毫秒（客户端 initSkill 直接加到 cdEndTime）。
 */
function loginSkillList(p: PlayerRecord) {
  return (p.skills ?? []).map((s) => ({
    id: String(s.id),
    lv: Number(s.lv ?? 1),
    exp: 0,
    talentPoint: 0,
    type: 1,
    cdTime: scRemaining(p, String(s.id), Number(s.lv ?? 1)),
    releaseNum: 1,
  }));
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
  {
    const quick = Array.isArray(p?.skillQuick) && p.skillQuick.length
      ? p.skillQuick.map((s) => ({
        index: Number(s.index ?? 0),
        skillId: String(s.skillId ?? ''),
        auto: String(s.skillId ?? '') === '10000' ? 0 : 1,
      }))
      : [{ index: 0, skillId: '10004' }];
    ctx.send(196, {
      index: 0, currSkillIndex: 0, indexName: '',
      talentList: [],
      skillQuick: quick,
    }, 0, 0);
    ctx.log('SKILLQUICK PUSH 196 n=' + quick.length);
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
  let touched = false;
  for (const [tid, n] of row.items) {
    if (isVirtualItem(tid)) {
      if (tid === '10010') p.exp += n;
      else if (tid === '10003') { p.gold += n; touched = true; }
      else if (tid === '10004') { p.gold += n; touched = true; }
      else { p.money += n; touched = true; }
    } else {
      addItemToBag(ctx, tid, n);
    }
  }
  if (touched) pushWalletAll(ctx, p);
}

/** 领完奖励推一帧最新的 451，红点/按钮立刻刷新 */
function pushQdInfo(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const days = p.loginDays ?? 0;
  ctx.send(451, {
    ...(blankResp(451) ?? {}),
    loginDays: days,
    difday: Math.max(0, 31 - days),
    awards: qdDailyRows().map((r) => ({ qdIndex: r.day, state: dailyState(r, days, p.qdClaimed ?? []) })),
    leiJiAwards: qdTotalRows().map((r) => ({ id: r.id, state: totalState(r, days, p.qdTotalClaimed ?? []) })),
  }, 0, 0);
}

/** 离线替代：没有充值通道，玩家等级达到该基金最低档要求即视为已购买 */
function boughtFund(p: PlayerRecord, type: number): boolean {
  if (p.funds?.[type]) return true;
  const rows = fundRows(type);
  const minLv = rows.length ? Math.min(...rows.map((r) => r.conditionPara)) : 0;
  return p.lv >= minLv;
}

/** 基金（fundData）：type 分组，id 升序给出档位序号 */
function fundRows(type: number) {
  const rows = loadFundData().filter((r) => r.type === type).sort((a, b) => a.id - b.id);
  return rows.map((r, i) => ({
    idx: i,
    id: r.id,
    cfgId: String(r.id),
    conditionPara: r.conditionPara,
    items: r.rewards,
    superItems: r.superRewards,
    // 用 conditionPara（需充值额）判断档位是否解锁：0 视为无条件
    state: r.conditionPara <= 0 ? 1 : 0,
  }));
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
  const mainAttr = it.random?.mainAttr?.length ? it.random.mainAttr : (it.mainAttr?.length ? it.mainAttr : (equipInfo.mainAttr ?? []));
  const specificAttr = it.random?.specificAttr?.length ? it.random.specificAttr : (equipInfo.specificAttr ?? []);
  const appAttr = it.random?.appAttr?.length ? it.random.appAttr : (it.appAttr?.length ? it.appAttr : (equipInfo.appAttr ?? []));
  return {
    ...base,
    mainAttr,
    specificAttr,
    appAttr,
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
  };
}

/** 0 号背包入包 + S2C_10 回执（I 前缀物品与 SC 前缀藏品共用） */
function pushBag0(ctx: Ctx, tempId: string, count: number): void {
  const p = ctx.player;
  if (!p) return;
  const x = effectiveBag({ tempId, bag: 0 });
  const rec = p.items.find((it) => it.tempId === tempId && effectiveBag(it) === x);
  if (rec) {
    rec.count += count;
    // 第 225 轮：加 tar==curr，客户端走原地 count 分支（原来会被当成移动到 (0,0)）。
    ctx.send(10, { uptList: [itemEntry(rec, { isBind: 1, isLock: Number(rec.lock ?? 0), isRandomAttr: 0 })], addList: [], delList: [], operate: 1 }, 0, 0);
  } else {
    const slot = firstFreeSlot(p.items, 0);
    const uuid = `it-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const itemRec: ItemRecord = { uuid, tempId, count, bag: 0, slot };
    p.items.push(itemRec);
    ctx.send(10, { addList: [bagItemInfoOf(itemRec, x, slot, p.createdAt, { withTar: true })], delList: [], uptList: [], operate: 1 }, 0, 0);
  }
  // 第 189 轮：获得道具提示 S2C_33（客户端只判 it2 > 0 并拼文案，it1 不读）。
  ctx.send(33, wvInt2Msg(0, count), 0, 0);
  pushCardItemCount(ctx, p, tempId);
}

/** r313：藏品道具（ItemData.mainType===13，如 I0110108）入包/变更时推 S2C_90 数量增量 */
function pushCardItemCount(ctx: Ctx, p: PlayerRecord, tempId: string): void {
  if (!isHot()) return;
  const def = getItem(tempId);
  if (!def || def.mainType !== 13) return;
  ctx.send(90, { list: [{ intValue: countItem(p, tempId), strValue: tempId }] }, 0, 0);
}

/** 第 168 轮：团本奖励发货。10002 → 钱、10004 → 金（与 943 幻境宝箱同口径），其余数字 id 跳过，
 *  I 前缀入 0 号包、装备入 4 号包（addItemToBag 自己分流）。 */
function grantFwItem(ctx: Ctx, tempId: string, count: number): boolean {
  const p = ctx.player;
  if (!p) return false;
  const id = String(tempId ?? '');
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!id || n <= 0) return false;
  if (id === '10002') {
    p.money += n;
    pushMoneyAll(ctx, p, 0);
    return true;
  }
  if (id === '10004') {
    p.gold += n;
    pushGoldAll(ctx, p, 0);
    return true;
  }
  // 第 196 轮：10201/10202 是无独立钱包字段的数字代币（tuoguanex.ts 口径），
  // 之前落到下面被当非法 id 丢弃；战前签到奖励含 10202,30，必须进 p.wallets 并由 S2C_11 回读。
  if (id === '10201' || id === '10202') {
    const key = Number(id);
    p.wallets = p.wallets ?? {};
    p.wallets[id] = (p.wallets[id] ?? 0) + n;
    pushAttrs(ctx, p.id, [{ key, value: String(p.wallets[id]) }], 0);
    return true;
  }
  // 第 257 轮：11002 = ItemData「公会贡献」（虚拟道具 B_GuildGongXian）。GuildBossData.awards 首位
  //   就是 11002,500，之前落到下面的纯数字分支被静默丢弃（奖励少一半且没有任何日志）。
  //   口径与 239 捐献一致：进 members[].gongXian，并由 net_guild_gongxian=20001 回读。
  if (id === '11002') {
    const me = p.guild?.members?.find((m) => m.id === p.id);
    if (!me) return false;
    me.gongXian = (me.gongXian ?? 0) + n;
    me.tatalContributor += n;
    pushAttrs(ctx, p.id, [{ key: 20001, value: String(me.gongXian) }], 0);
    return true;
  }
  if (/^[0-9]+$/.test(id)) return false;
  return addItemToBag(ctx, id, n);
}

/** 第208轮：入包成功后累加半周年 F_GetItem 台账，并把新可领任务单行推给客户端。 */
function addItemToBag(ctx: Ctx, tempId: string, count: number): boolean {
  const ok = addItemToBag0(ctx, tempId, count);
  if (!ok || !ctx.player) return ok;
  for (const rid of hytOnGet(ctx.player, tempId, count)) {
    const body = hytRow(ctx.player, rid);
    if (body && isHot()) ctx.push(1889, body, 0, 0);
  }
  return ok;
}

function addItemToBag0(ctx: Ctx, tempId: string, count: number): boolean {
  const p = ctx.player;
  if (!p) return false;
  if (tempId.startsWith('I')) {
    pushBag0(ctx, tempId, count);
    return true;
  }
  if (isEquipId(tempId)) {
    const bag = 4;
    const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const slot = firstFreeSlot(p.items, bag);
    const rec: ItemRecord = { uuid, tempId, count, bag, slot };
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

function grantReward(ctx: Ctx, def: ReturnType<typeof getTask>) {
  const p = ctx.player;
  if (!p || !def) return;
  // 第 189 轮：真正入库的行收进 S2C_32 奖励面板（10010/10011/10002/10003 是伪 tempId，不进面板）。
  const granted: Array<{ tempId: string; count: number }> = [];
  // 第 288 轮（Slice 4）：任务奖励里的经验/货币以前只改存档不推帧、更不走 applyExp
  //   ⇒ 交完「剿灭鼠人」经验条不动、10010 经验堆在 p.exp 里永远不升级（客户端只认 net_lv/net_exp/net_maxExp）。
  //   这里改成和击杀经验同一条通道：先记账，函数结尾统一 applyExp + pushAttrs（顺带补 10001/10002/10003/10004 镜像键）。
  let rewardExp = 0;
  let walletDirty = false;
  const kinds = (def.finishResult || '').split(';');
  const pars = (def.finishResultPars || '').split(';');
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i].trim();
    const par = (pars[i] ?? '').trim();
    if (!kind || !par) continue;
    const cols = par.split(',');
    if (kind === 'addItem' || kind === 'addItem_Vocation' || kind === 'addVocationItem') {
      let tempId = cols[0];
      if (kind !== 'addItem') {
        const arr = tempId.split(kind === 'addItem_Vocation' ? '&' : '#');
        tempId = arr[(p.vocation || 1) - 1] ?? arr[0];
      }
      const count = Number(cols[1] || 1) || 1;
      if (tempId.startsWith('I')) {
        // 第 189 轮：统一走 pushBag0 入包（它会推 S2C_10 增量 + S2C_33 获得提示）。
        // 原先这里手工改档不推帧，客户端要等下一次背包刷新才看得到任务奖励。
        pushBag0(ctx, tempId, count);
        granted.push({ tempId, count });
      } else if (isEquipId(tempId)) {
        // 装备进「装备包」（维度 4），带 mainAttr 让客户端能算属性
        const bag = 4;
        const uuid = `eq-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
        const slot = firstFreeSlot(p.items, bag);
        p.items.push({ uuid, tempId, count, bag, slot });
        const info = getEquip(tempId);
        ctx.send(10, {
          addList: [{
            tempId, uuid, count, createTime: String(Date.now()),
            currIndexX: bag, currIndexY: slot, tarIndexX: bag, tarIndexY: slot,
            isBind: 1, isLock: 0,
            itemLv: info?.needLv || 1, zhanli: info?.zhanli || 0,
      isRandomAttr: 1,
            mainAttr: info?.mainAttr ?? [],
          }],
          delList: [], uptList: [], operate: 1,
        }, 0, 0);
        granted.push({ tempId, count });
        ctx.log(`GRANT EQUIP ${tempId} ${info?.name ?? '?'} -> bag4#${slot}`);
      } else if (tempId === '10010') {
        rewardExp += count; // 经验：函数结尾统一 applyExp
      } else if (tempId === '10011' || tempId === '10002') {
        p.money += count;
        walletDirty = true;
      } else if (tempId === '10003' || tempId === '10004') {
        p.gold += count;
        walletDirty = true;
      }
    } else if (kind === 'gold') {
      p.gold += Number(cols[0] || 0);
      walletDirty = true;
    } else if (kind === 'money' || kind === 'addBindMoney') {
      p.money += Number(cols[0] || 0);
      walletDirty = true;
    }
  }
  // 第 288 轮：经验走 applyExp（连续升级 + 升级回满血蓝），属性一帧推给客户端。
  if (rewardExp > 0 || walletDirty) {
    const r = applyExp(p, rewardExp);
    pushAttrs(ctx, p.id, attrsOf(r, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }));
    ctx.log('TASK REWARD ' + def.id + ' exp+' + rewardExp + ' -> lv=' + r.lv + ' exp=' + r.exp + '/' + r.maxExp + ' money=' + p.money + ' gold=' + p.gold + (r.leveled ? ' LEVELUP' : ''));
  }
  // 第 189 轮：奖励面板 S2C_32（只含真正入包/入装备包的行）。
  const panel = wvItemsResp(granted);
  if (panel.items.length) ctx.send(32, panel, 0, 0);
}

/** 接取一条任务并把状态机初值推给客户端。C2S_421 与「主线自动接取」共用同一段逻辑，
 *  避免两条入口的状态机漂移。返回 false 表示这条任务当前不可接（id 无效 / 已做过 / 已在列表）。
 *
 *  r288（Slice 4）新增的第二条调用链见 autoAcceptMainlineTasks：官服 4 份抓包里 C2S_421 是 0 帧，
 *  但玩家始终有主线任务 —— 主线是服务端接好后用 Accepttask 家族推下来，不是玩家点出来的。
 */
function acceptTaskCore(ctx: Ctx, p: PlayerRecord, id: string, why = 'C2S_421'): boolean {
  const def = getTask(id);
  if (!def) return false;
  // 已完成的任务不能再接一次（否则 doneTasks 会堆重复项，实测出现过 TM1001003 ×3）
  if ((p.doneTasks ?? []).includes(id)) return false;
  p.acceptable = (p.acceptable ?? []).filter((x) => x !== id);
  if (!p.tasks) p.tasks = [];
  // 第 288 轮：重复接取要回包。以前直接 return，客户端 addTask 回调永远等不到 → 接取按钮转圈。
  const ex = p.tasks.find((t) => t.id === id);
  if (ex) {
    ctx.send(421, { intValue: ex.status, strValue: id, strValue2: '' }, 0, 0);
    ctx.log('TASK ACCEPT dup ' + id + ' status=' + ex.status);
    return false;
  }
  const goal = goalOf(def);
  const t: TaskState = { id, status: TASK_ACCEPTED, count: new Array(Math.max(1, goal.tids.length)).fill(0) };
  p.tasks.push(t);
  world.save();
  ctx.log(`TASK ACCEPT ${id} ${def.name} via=${why}`);
  // 客户端 addTask 吃 IntStr2Msg：strValue=任务 id，intValue=状态
  ctx.send(421, { intValue: t.status, strValue: id, strValue2: '' }, 0, 0);
  // 第 269 轮：接任务时按条件类型决定初值。
  //   talk  —— 无条件，接了就算可提交（单机版没有 NPC 对话链路，客户端靠 S2C_423 切可提交态）；
  //   state —— 立刻用服务端状态算一次（交物品 / 等级 / 副本通关 / 活跃度），够了直接可提交；
  //   auto  —— 条件在仓库里没有可复算数据源：兜底置可提交，但日志留 TASK READY(auto) 审计行。
  if (goal.kind === 'state') {
    const env = taskEnvOf(ctx);
    const cur = stateProgressOf(goal, env);
    t.count = [cur];
    if (goal.need > 0 && cur >= goal.need) t.status = TASK_COMPLETE;
    world.save();
    ctx.send(423, { id, status: t.status, list: [{ it1: 0, it2: cur }] }, 0, 0);
    ctx.log(`TASK READY(state) ${id} ${cur}/${goal.need} ${goal.state}=${goal.arg ?? ''}`);
  } else if (goal.kind === 'talk' || goal.kind === 'auto') {
    t.status = TASK_COMPLETE;
    t.count = [1];
    world.save();
    ctx.send(423, { id, status: TASK_COMPLETE, list: [{ it1: 0, it2: 1 }] }, 0, 0);
    ctx.log(goal.kind === 'talk'
      ? `TASK READY(talk) ${id}`
      : `TASK READY(auto) ${id} cond=${def.finishCondition} pars=${def.finishConditionPars}`);
  }
  return true;
}

/** 主线任务（TaskData.type=1）服务端自动接取并推 S2C_421。
 *
 *  依据：官服 4 份抓包（20261123-1902 / 20261124-s1 等）里 **C2S_421 = 0 帧**，但主线任务一直在玩家列表里，
 *  推送走的是 Accepttask 家族（respProtoMap 411/423）；客户端 TaskDlg 的「可接任务」页签只是给
 *  NPC 手动接支线用的。r288 真机实证：canAcceptTasks 有 1 条（TM1001002）、客户端 playerData 里也读到了，
 *  但「已接任务」页为空、HUD 追踪条空白 —— 因为服务端从来没替玩家接。
 *  这里在登录载荷之后、以及每次提交任务之后跑一遍，只吃 type=1 的主线；支线/重复任务仍由 C2S_421 手动接。
 */
function autoAcceptMainlineTasks(ctx: Ctx, p: PlayerRecord): void {
  let n = 0;
  for (const id of [...(p.acceptable ?? [])]) {
    const def = getTask(id);
    if (!def) continue;
    if (String(def.type) !== '1') continue;
    if (acceptTaskCore(ctx, p, id, 'mainline-auto')) n++;
  }
  if (n > 0) {
    world.save();
    ctx.log(`TASK AUTOTAKE mainline n=${n} left=${(p.acceptable ?? []).join(',') || '-'}`);
  }
}

/** 怪物 AI：索敌（3 格内）→ 靠近（一格一跳）→ 相邻就砍。客户端只管播动作。 */

/** 属性变化按原版通道分发：货币走 S2C_15，其余走 S2C_11（客户端两者都是 setPlayerAttr） */
// r309 官服 S2C_15 实测（20261124-s1 全量 x2041 帧）：货币通道承载的是**28 键全包**
// （10011..10066 声望/活动币 + 10002/10004 钱包绑定币 + 10201/10202 + 11004/11005），
// 旧集合只有 5 个键 ⇒ pushCurrencyPack 里 10011..10066 被当成普通属性塞进 S2C_11（官服 11 里没有这些键）。
const CURRENCY_KEYS = new Set([
  10001, 10002, 10003, 10004, 10023,
  10011, 10012, 10013, 10014, 10015, 10018, 10019, 10020,
  10034, 10036, 10037, 10039, 10040,
  10054, 10055, 10056, 10057,
  10060, 10061, 10062, 10065, 10066,
  10201, 10202, 11004, 11005,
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

// 启动即注入：房间载荷（302/303/310/311/702/703 + fubenpush 的团队房间）统一带成员装备/外观明细。
setRoomDetailResolver(roomMemberDetail);

function pushMoneyAll(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [{ key: 10001, value: String(p.money) }, { key: 10002, value: String(p.money) }], uuid);
}

/**
 * r322 Stage 1（P1-3）：铁匠铺 54/61/67/68/69 改完统一「回推这一件 + 回推属性」。
 *
 * 改前这些号只回业务帧（54 StrengSuitInfo / 61 ForgeResp / 67 ReforgeResp / 68 LeapResp / 69）：
 *   · 不推 S2C_10 ⇒ 背包/穿戴格里的 itemLv/zhanli/mainAttr 仍是改前的旧快照，要等下次登录才对；
 *   · 不推属性 ⇒ 角色面板的 20024 战力与 3016 装等停在旧值（真机表现为「强化了战力不涨」）。
 * 这里统一一份：`addList` 带 `withTar` 的实例真值 + `attrsOf`（含 streng/equipLv/zhanli）。
 */
function pushForgeEcho(ctx: Ctx, p: PlayerRecord, it: ItemRecord, uuid = 0): void {
  const bag = Number(it.bag ?? 3);
  const slot = Number(it.slot ?? 0);
  ctx.send(10, {
    addList: [bagItemInfoOf(it, bag, slot, p.createdAt, { withTar: true })],
    delList: [], uptList: [], operate: 1,
  }, 0, uuid);
  pushAttrs(ctx, p.id, attrsOf(applyExp(p, 0), {
    money: p.money, gold: p.gold, equipLv: equipLvOf(p), zhanli: zhanliOf(p),
    stren: strenBonus(p.strengLvs, equipUseBags(p)),
  }), uuid);
}
// r301 官服货币包锚点：官服杀怪掉钱推的 S2C_15 是「28 键全包」（20261124-s1 段1 x2041 帧、
// 每键 x2041 同序 = S2C_3 currencies 键序），不是单键增量。杀怪掉钱路径用它对齐帧形状。
function pushCurrencyPack(ctx: Ctx, p: PlayerRecord, uuid = 0): void {
  pushAttrs(ctx, p.id, [
    { key: 10011, value: String(swPointsOf(p, 10011)) },
    { key: 10013, value: String(swPointsOf(p, 10013)) },
    { key: 10056, value: '0' },
    { key: 10012, value: String(swPointsOf(p, 10012)) },
    { key: 10018, value: String(swPointsOf(p, 10018)) },
    { key: 10057, value: '0' },
    { key: 10015, value: String(swPointsOf(p, 10015)) },
    { key: 10019, value: String(swPointsOf(p, 10019)) },
    { key: 10055, value: '0' },
    { key: 10020, value: String(swPointsOf(p, 10020)) },
    { key: 10014, value: String(swPointsOf(p, 10014)) },
    { key: 10054, value: '0' },
    { key: 11005, value: '0' },
    { key: 10061, value: '0' },
    { key: 10060, value: '0' },
    { key: 11004, value: '0' },
    { key: 10039, value: '0' },
    { key: 10062, value: '0' },
    { key: 10034, value: '0' },
    { key: ATT.money, value: String(p.money) },
    { key: ATT.gold, value: String(p.gold) },
    { key: 10201, value: String(p.wallets?.[10201] ?? 0) },
    { key: 10040, value: '0' },
    { key: 10065, value: '0' },
    { key: 10036, value: '0' },
    { key: 10037, value: '0' },
    { key: 10202, value: String(p.wallets?.[10202] ?? 0) },
    { key: 10066, value: '0' },
  ], uuid);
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
/** r310：技能蓝耗。SkillData.expend 形如「1;150」（类型1=法力;数量），空串=不耗。 */
const SKILL_MP_CACHE = new Map<string, number>();
function skillMpCost(skillId: string): number {
  const key = String(skillId ?? '').trim();
  if (!key) return 0;
  const hit = SKILL_MP_CACHE.get(key);
  if (hit !== undefined) return hit;
  let cost = 0;
  try {
    const txt = readFileSync(new URL('../data/config/SkillData.txt', import.meta.url).pathname, 'utf8').replace(/\r\n/g, '\n');
    const lines = txt.split('\n');
    const head = (lines[0] ?? '').split('\u0060').map((x) => x.trim());
    const iId = head.indexOf('realId');
    const iExp = head.indexOf('expend');
    if (iId >= 0 && iExp >= 0) {
      for (let i = 2; i < lines.length; i++) {
        const c = (lines[i] ?? '').split('\u0060');
        if (c[iId] !== key) continue;
        const raw = String(c[iExp] ?? '').trim();
        if (raw) {
          const [type, n] = raw.split(';');
          if (String(type) === '1') cost = Math.max(0, Math.trunc(Number(n) || 0));
        }
        break;
      }
    }
  } catch { cost = 0; }
  SKILL_MP_CACHE.set(key, cost);
  return cost;
}

function pushAttrs(ctx: Ctx, id: string, attrs: { key: number; value: string }[], uuid = 0) {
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
  if (cur.length) ctx.send(15, { id, attrs: cur }, 0, uuid);
}


// ── 玩家 buff：S2C_112 BuffResp（type 0 添加 / 1 移除），客户端 BuffManager.updateBuff 直接吃
const playerBuffs = new WeakMap<Ctx, Map<string, { tId: string; until: number }>>();
const SKILL_BUFF_CACHE = new Map<string, { tId: string; baseSkillId: string; durationMs: number } | null>();
let buffBySkillCache: Map<string, { tId: string; lastTime: number }> | null = null;
let skillDurCache: Map<string, { baseId: string; duration: number }> | null = null;

function skillBuffInfo(castSkillId: string): { tId: string; baseSkillId: string; durationMs: number } | null {
  const key = String(castSkillId ?? '').trim();
  if (!key) return null;
  if (SKILL_BUFF_CACHE.has(key)) return SKILL_BUFF_CACHE.get(key) ?? null;
  if (!buffBySkillCache) {
    buffBySkillCache = new Map();
    try {
      const lines = readFileSync(new URL('../data/config/BuffData.txt', import.meta.url).pathname, 'utf8').split('\n');
      const hdr = (lines[0] ?? '').replace(/\r$/, '').split('\u0060');
      const iId = hdr.indexOf('id'), iSk = hdr.indexOf('skillId'), iLast = hdr.indexOf('lastTime');
      for (let i = 2; i < lines.length; i++) {
        const c = (lines[i] ?? '').replace(/\r$/, '').split('\u0060');
        const sk = String(c[iSk] ?? '').trim();
        const tid = String(c[iId] ?? '').trim();
        if (sk && tid && !buffBySkillCache.has(sk)) buffBySkillCache.set(sk, { tId: tid, lastTime: Number(c[iLast]) || 0 });
      }
    } catch { /* ignore */ }
  }
  if (!skillDurCache) {
    skillDurCache = new Map();
    try {
      const lines = readFileSync(new URL('../data/config/SkillData.txt', import.meta.url).pathname, 'utf8').split('\n');
      const hdr = (lines[0] ?? '').replace(/\r$/, '').split('\u0060');
      const iReal = hdr.indexOf('realId'), iId = hdr.indexOf('id'), iDur = hdr.indexOf('duration');
      for (let i = 2; i < lines.length; i++) {
        const c = (lines[i] ?? '').replace(/\r$/, '').split('\u0060');
        const real = String(c[iReal] ?? '').trim();
        if (real) skillDurCache.set(real, { baseId: String(c[iId] ?? '').trim(), duration: Number(c[iDur]) || 0 });
      }
    } catch { /* ignore */ }
  }
  const sd = skillDurCache.get(key);
  const baseId = sd?.baseId || (key.length > 3 ? key.slice(0, -3) : key);
  const bf = buffBySkillCache.get(baseId);
  const res = bf ? { tId: bf.tId, baseSkillId: baseId, durationMs: (sd?.duration ?? 0) > 0 ? sd!.duration : bf.lastTime } : null;
  SKILL_BUFF_CACHE.set(key, res);
  return res;
}

function pushFullPlayerSnapshot(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const r = applyExp(p, 0);
  const zhanli = zhanliOf(p);
  ctx.send(11, {
    id: p.id,
    attrs: fullCombatAttrsOf(p, ctx.hp, ctx.mp, ctx.maxHp, ctx.maxMp, equipLvOf(p), strenBonus(p.strengLvs)),
  }, 0, 0);
  ctx.send(24, wvParamChangeResp(p.id, fullParamAttrsOf(p, r, zhanli)), 0, 0);
  pushProgressTasks(ctx);
}

/** r313：由配置表与玩家进度驱动推送 1062（道士）/ 657·658（轮值）/ 1532（命运序章）/ 1867（巅峰榜） */
function pushProgressTasks(ctx: Ctx, forceLogin = false): void {
  const p = ctx.player;
  if (!p) return;
  const lv = Number(p.lv ?? 1);
  const zl = zhanliOf(p);
  const lvChanged = forceLogin || (ctx.lastTaskLv !== undefined && ctx.lastTaskLv !== lv);
  const zlChanged = forceLogin || (ctx.lastTaskZhanli !== undefined && ctx.lastTaskZhanli !== zl);
  ctx.lastTaskLv = lv;
  ctx.lastTaskZhanli = zl;
  if (forceLogin) {
    for (const pu of lzLoginTaskPushes(p)) ctx.send(pu.id, pu.body as Record<string, unknown>, 0, 0);
    if (isHot()) {
      for (const row of fateTaskPushes(p, ['F_YuanjingRechargeReward', 'F_EverydaySignin'])) {
        ctx.push(1532, row, 0, 0);
      }
    }
  }
  if (lvChanged && isHot()) {
    for (const row of dspDaoshiProgressPushes(p, ['F_PlayerLv'])) ctx.push(1062, row, 0, 0);
    if (!forceLogin) ctx.send(1867, rkTabList(p, world.allPlayers()), 0, 0);
  }
  if (zlChanged && isHot()) {
    for (const row of dspDaoshiProgressPushes(p, ['F_PlayerFight'])) ctx.push(1062, row, 0, 0);
    for (const row of fateTaskPushes(p, ['F_PlayerFight'])) ctx.push(1532, row, 0, 0);
  }
}

function hasBuff(ctx: Ctx, tId: string) {
  const m = playerBuffs.get(ctx);
  if (!m) return false;
  const now = Date.now();
  for (const b of m.values()) if (b.tId === tId && b.until > now) return true;
  return false;
}
function pushBuff(ctx: Ctx, tId: string, wireMs: number, skillId = '', skillUUID = '', timerMs = wireMs) {
  const pid = ctx.player?.id ?? '';
  const m = playerBuffs.get(ctx) ?? new Map<string, { tId: string; until: number }>();
  playerBuffs.set(ctx, m);
  // 同一 tId 续放时先覆盖旧计时器（仅保留最新条目）
  for (const [oldUuid, old] of m) {
    if (old.tId === tId) m.delete(oldUuid);
  }
  const uuid = `b-${tId}-${Date.now().toString(36)}`;
  m.set(uuid, { tId, until: timerMs > 0 ? Date.now() + timerMs : Number.MAX_SAFE_INTEGER });
  ctx.send(112, {
    id: pid,
    buffs: [{ layer: 1, uuid, tId, letfTime: String(wireMs), type: 0, skillId, releaserId: pid, skillUUID, skillEffectId: '' }],
  }, 0, 0);
  ctx.log(`BUFF ADD ${tId} ${wireMs}ms`);
  if (timerMs > 0) {
    setTimeout(() => {
      if (!m.has(uuid)) return;
      m.delete(uuid);
      ctx.send(112, {
        id: pid,
        buffs: [{ layer: 1, uuid, tId, type: 1, skillId, releaserId: pid, skillUUID, skillEffectId: '' }],
      }, 0, 0);
      ctx.log(`BUFF EXPIRE ${tId}`);
    }, timerMs);
  }
}

const TIME_SCALE = Math.max(0.1, Number(process.env.TIME_SCALE ?? 1));
const AI_TICK = Number(process.env.AI_TICK ?? 1000);
// 索敌半径取 MonsterData.alertDistance，但夹在 2.5~5 格：官方表里 lv1 怪 alertDistance=10（单位应比格子大），
// 直接照搬会让一进图的怪全部冲过来。视觉距离用 AGGRO_VISION 控制「多远的怪才会被推送移动」。
const AGGRO_MIN = 2.5;
const AGGRO_MAX = 5;
const AGGRO_VISION = 12;
const PATROL_RADIUS = 4;
const ATTACK_RANGE = 1.6;
// 战斗状态维持时间：打人或被打都续期，期间跑出索敌半径仍会追
const HATE_MS = 30000;
// 战斗手感：暴击倍率/概率与击退像素
// r294：官服实测 CRIT 率 0.65%（48/7398 actor，20261124-s1）；旧值 0.2 是本地设计值。CRIT_RATE=1 仍可强制暴击自测
const CRIT_RATE = Number(process.env.CRIT_RATE ?? 0.007);
const CRIT_RATE_MONSTER = Number(process.env.CRIT_RATE_MONSTER ?? 0.1);
const CRIT_MUL = 1.5;
// KNOCK_DISP 已废弃（r294 官服对拍：官服 Actor 从不发 dispX/dispY，击退表现官服不存在）
const MONSTER_SKILL = '23001001'; // SkillData 里「近身攻击（怪物近身攻击）」
const MONSTER_HIT = 4;
// r292：官服风格怪实例 id 序号（M900001 起，避开官服抓包见过的 787388 等）
// MON_SEQ 已废弃（r292：合成怪 id 改为点位稳定序号 M<300000+i>，见 spawnForMap）

/* ================= 第 266 轮：AOI 刷怪（可玩性硬伤） =================
 * 问题（真机实测）：server/data/spawns.json 的坐标是自拟的（MonsterPointData 没有坐标列），
 *   与玩家真实落点相差 20~40 格；屏幕半宽只有 ~7.5 格、半高 ~13 格 ⇒ 进图看不到任何野怪，
 *   而那些怪在远处照常索敌追打，玩家只看到自己莫名掉血。
 * 改法：野外图（spawns.json 有键、且不是副本/活动/剧情/公会龙/魔塔）不再按固定点位摆怪，
 *   改成围绕玩家环形刷新 + 每 AI tick 按需补怪 + 杀完在玩家附近重生，保证「屏幕里始终有怪」。
 * 所有半径单位为逻辑格（1 格 = 60px，见 client-js/GlobalConfig 的 CELL_WIDTH）。
 */
const AOI_KEEP = 3;         // 玩家周围要维持的活怪数量（3 只够打，不再一进图被 5 只围死）
const AOI_NEAR = 9;         // 计入「附近」的判定半径（≈ 可见范围）
// 环半径按「真机相机可视范围」定：玩家精灵在屏幕上偏上，可视约 ±5.5 格（横）/±6.5 格（纵）。
// 5.5~8.5 时怪的坐标落在可视边界外（日志 AOI MON … d=6.1 却看不到），所以收到 3.0~5.0；
// 主动索敌已改成「贴身 2.5 格或被打过」才追人（见 aiStep），3 格环不会再一进图被围死。
const AOI_RING_MIN = 3.0;   // 刷新环内半径（别刷在脸上）
const AOI_RING_MAX = 5.0;   // 刷新环外半径（保证在屏幕内可见）
// 同时索敌的怪物上限：超过这个数量的怪保持巡逻，不一起扑上来
const AGGRO_MAX_HOSTILE = 2;
// 第 267 轮修正：AOI 野外图的「贴身索敌」半径（格）。怪已经被刷在 3~5 格、屏内可见，
// 走到 2.5 格内就会被咬——这是「看得见的怪才会咬人」的可玩口径；非 AOI 图（副本/活动/
// 剧情/公会龙/魔塔）仍按 MonsterData 的配置射程索敌，否则 Boss 永远不出手。
const AOI_AGGRO_R = 2.5;
const AOI_RECYCLE = 22;     // 更远的怪直接搬到玩家身边复用，不新增实体
// 客户端量纲（client-js/MapManager.ts addMonster：setValue(net_speed, moveSpeed/100)；
// Thing.ts doAction：时长 = 像素距离 / net_speed）⇒ 线上值 100 = 1 格/60ms 级别，
// 之前写死 100 让怪像瞬移；服务端 AI 每 2s 走 1 格（60px）⇒ 线上值 3 才与 AI 步长同步。
const MONSTER_SPEED_WIRE = 3;
// r301 官服实测：官方实例图怪 moveSpeed=25（MonsterData.moveSpeed 0.25 × 100，17/22 帧全部 25/32 样本）。
//   AOI 合成图怪走 AOI 环节流（AI 步长同步口径）保持 3；官方实例图的 17/22 帧按官服值发。
const MONSTER_SPEED_WIRE_OFFICIAL = 25;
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
  // AGGRO_MAX_HOSTILE 按「目标玩家」分别计数（单连接时与全局计数等价）
  const hostiles = new Map<number, number>();
  const hostileOf = (c: Ctx) => hostiles.get(c.connId) ?? 0;

  for (const m of scene.monsters.values()) {
    if (m.dead) continue;
    const mdef = getMonster(m.tId);
    // ── 目标选择：仇恨目标优先，其次最近的可攻击玩家 ──
    let tc: Ctx | null = null;
    if (m.hateTargetId) {
      tc = alive.find((q) => String(q.player!.id) === m.hateTargetId) ?? null;
      // 仇恨目标已离场/倒地：清掉，回落最近目标
      if (!tc) m.hateTargetId = undefined;
    }
    let best = Infinity;
    if (!tc) {
      for (const q of alive) {
        const d = Math.hypot(q.px - m.x, q.py - m.y);
        if (d < best) { best = d; tc = q; }
      }
    }
    if (!tc) continue;
    const p = tc.player!;
    const dx = tc.px - m.x;
    const dy = tc.py - m.y;
    const dist = Math.hypot(dx, dy);
    // 第 267 轮：未被打过的怪只在贴身（AGGRO_MIN=2.5 格）才主动咬人；
    // 只有被玩家打过（hateUntil 续期）的怪才按 aggroOf() 的 3.5~5 格追人。
    const provoked = (m.hateUntil ?? 0) > now;
    const aggroR = officialMap ? aggroOf(mdef) : aoi ? Math.min(aggroOf(mdef), AOI_AGGRO_R) : aggroOf(mdef);
    let hostile = provoked || dist <= aggroR;
    // 同时索敌上限：超出的怪留在原地巡逻（第 266 轮一进图被整圈怪围死的主因）。
    // 只在 AOI 野外图限制；副本首领必须能全部一起上手，否则 S2C_1501 阵亡复活链路断。
    if (hostile && aoi && !provoked && hostileOf(tc) >= AGGRO_MAX_HOSTILE) hostile = false;
    if (hostile) hostiles.set(tc.connId, hostileOf(tc) + 1);

    if (!hostile) {
      // 未索敌：远离出生点就走回去，否则小范围巡逻（只在玩家视野内推送，避免刷屏）
      if (dist > vision) continue;
      const hx = m.homeX ?? m.x;
      const hy = m.homeY ?? m.y;
      if (now < (m.nextPatrolAt ?? 0)) continue;
      // r311 官服同怪移动帧间隔实测：p25=7051 / med=8368 / p75=9406ms；点数分布 2:88 / 3:86 / 4:58 / 5:14（1~4 步）。
      m.nextPatrolAt = now + Math.round((6500 + Math.floor(Math.random() * 3500)) / TIME_SCALE);
      // 不主动贴脸：靠得太近就往反方向退一格，避免一堆怪叠在玩家身上挡视线
      if (dist < 2.0 && dist > 0.01) {
        const ax = Math.round(m.x + (-dx / dist) * 1);
        const ay = Math.round(m.y + (-dy / dist) * 1);
        if (ax !== m.x || ay !== m.y) sendMonsterStep(tc, m, ax, ay);
        continue;
      }
      const offX = m.x - hx;
      const offY = m.y - hy;
      const rStep = Math.random();
      const patrolSteps = rStep < 0.36 ? 1 : rStep < 0.71 ? 2 : rStep < 0.94 ? 3 : 4;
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
      if (tx !== m.x || ty !== m.y) sendMonsterStep(tc, m, tx, ty);
      continue;
    }

    if (dist <= ATTACK_RANGE) {
      // 相邻：按 MonsterData.attackSpeed 决定出手间隔（按 TIME_SCALE 缩放）
      const cd = Math.max(600, (mdef?.attackSpeed ?? 2) * 1000) / TIME_SCALE;
      if (now < (m.nextAttackAt ?? 0)) continue;
      m.nextAttackAt = now + cd;
      // 进入战斗状态：怪出手后同样续仇恨，玩家跑开一段距离不会立刻脱战
      m.hateUntil = now + Math.round(HATE_MS / TIME_SCALE);
      m.hateTargetId = String(p.id);
      // 被打进战斗状态：给玩家挂 combatState（BuffData 里 5 秒），客户端会显示战斗图标
      if (!hasBuff(tc, 'combatState')) pushBuff(tc, 'combatState', Math.max(400, Math.round(5000 / TIME_SCALE)));
      const monCritRate = mdef ? mdef.baoJi : CRIT_RATE_MONSTER;
      const monCrit = Math.random() < monCritRate;
      // 伤害取 MonsterData 的 minAttack~maxAttack
      // 第 267 轮：玩家护甲参与减伤（mitigate：def/(def+300)），否则穿防具毫无意义
      const rawHit = mdef ? rollAttack(mdef) : MONSTER_HIT;
      let hit = mitigate(rawHit, combatStatsOf(p).defense);
      // v0.1 新手保护（仅 beta 环境变量开启）：1-3 级受伤压到 25%，避免裸装/低装新号
      // 在出生点被 2-3 只 1 级怪连续围死（MuMu 2026-12-03 实测）。
      if (process.env.NEWBIE_SHIELD === '1' && Number(p.lv) <= 3) {
        hit = Math.max(1, Math.round(hit * 0.25));
      }
      // 第 282 轮：剧情图护体（本地设计值·非官方还原）。jq1001 是过场战斗，客户端 showSecondStage
      //   会强写 net_dead=false，服务端真把玩家打死只会弹 953 复活面板、把过场卡死；这里把每击伤害
      //   压到「最多掉到 1 点」，玩家不会死亡，过场照常推进。
      if (String(p.mapId ?? '') === PLOT_MAP) {
        const floorKeep = Math.max(0, tc.hp - 1);
        if (hit > floorKeep) {
          tc.log(`PLOT GUARD dmg ${hit} -> ${floorKeep} hp=${tc.hp}`);
          hit = floorKeep;
        }
      }
      tc.hp = Math.max(0, tc.hp - hit);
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
          skillId: MONSTER_SKILL,
          skillName: String(mdef?.name ?? ''),
          damageInfo: [{ time: String(Date.now()), targetId: m.id, hurtHPNum: hit, targetName: String(mdef?.name ?? m.id), curHp: 0, type: 0, attackResult: monCrit ? 2 : 1, skillId: MONSTER_SKILL }],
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
          if (isHot() && tbKind === 'tbceve') {
            tc.push(1501, tbBody, 0, 0);
            tc.log(`TB RELIVE 1501 kind=${tbKind} map=${String(p.mapId ?? '')} killer=${String(mdef?.name ?? m.id)} dmg=${hit}`);
          } else if (isHot() && tbKind === 'worldboss') {
            tc.push(1791, tbBody, 0, 0);
            tc.log(`TB RELIVE 1791 kind=${tbKind} map=${String(p.mapId ?? '')} killer=${String(mdef?.name ?? m.id)} dmg=${hit}`);
          } else {
            tc.log(`TB RELIVE skip(old proto) kind=${tbKind} map=${String(p.mapId ?? '')} exitIds=${TB_RELIVE_IDS[tbKind].exit}`);
          }
        } else if (isHot()) {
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
      // 第 271 轮（真机取证根因）：客户端 SkillControl.useSkillResp 第一行就是
      //   r.getData().setValue(net_skill_status, e.startSing)
      // 而 Thing.doMulAction 开头是
      //   let n=getAttValue(net_skill_status); if(n==EndSing(0)||n==Interrupted(2)) return;
      // ⇒ 以前这里不写 startSing，protobuf 默认 0=EndSing，怪物每一刀都在「播动作」这一步被整包丢掉：
      // 血照掉、双方全程站桩（真机 [DMA] status=0 已实证）。官方近身攻击是瞬发动作，
      // 必须 startSing=Normal(-1)，并按玩家所在方向给 dir、给 targetX/Y 格心 px，怪物才会转身出招。
      const mpx = Math.round((m.x + 0.5) * 60);
      const mpy = Math.round((m.y + 0.5) * 60);
      const ppx = Math.round(((Number(tc.px) || 0) + 0.5) * 60);
      const ppy = Math.round(((Number(tc.py) || 0) + 0.5) * 60);
      // DIR: 0=上 1=右上 2=右 3=右下 4=下 5=左下 6=左 7=左上，顺时针从「上」起算。
      // 线上 py 越大＝屏幕越靠下（客户端 logicPos2PixesPos 把世界 y 取负成 Cocos y），
      // 所以方向角要从「下」算起再回绕：deg = atan2(dx, -dy)，dy>0（目标在下方）⇒ 180° ⇒ dir=4。
      const monDir = (() => {
        const ddx = Number(tc.px) - m.x;
        const ddy = Number(tc.py) - m.y;
        const deg = (Math.atan2(ddx, -ddy) * 180) / Math.PI;
        return ((Math.round(deg / 45) % 8) + 8) % 8;
      })();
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
      continue;
    }
    // 靠近：moveSpeed 快的怪一步走两格（r311：独立 nextChaseAt 节流，不受 AI_TICK=1000 加速瞬移）
    if (now < (m.nextChaseAt ?? 0)) continue;
    m.nextChaseAt = now + Math.round(2000 / TIME_SCALE);
    const stepLen = Math.min(3, Math.max(1, Math.round((mdef?.moveSpeed ?? 0.25) * 8)));
    const step = Math.min(stepLen, Math.ceil(dist));
    const nx = Math.round(m.x + (dx / dist) * step);
    const ny = Math.round(m.y + (dy / dist) * step);
    if (nx === m.x && ny === m.y) continue;
    // 追击时不受巡逻节流限制，但每只怪每 tick 最多一步
    if (process.env.AI_DEBUG) tc.log(`CHASE ${m.id} ${m.x},${m.y} -> ${nx},${ny} dist=${dist.toFixed(1)} px=${tc.px},${tc.py}`);
    sendMonsterStep(tc, m, nx, ny);
  }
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
  if (ctx.dead) return;
  const now = Date.now();
  // 第 269 轮：state 类任务（交物品 / 等级 / 活跃度）每 2 秒复核一次，进度变了才推 S2C_423。
  if (now - (ctx.taskTickAt ?? 0) > 2000) {
    ctx.taskTickAt = now;
    refreshStateTasks(ctx, 'tick');
  }
  // r310/r311 官服回蓝（20261124-s1 lv16 maxMp=1000，138 样本实测：每 ~1000ms 回 +75 = 7.5%/s）：
  //   官服战斗中也在回蓝，不依赖脱战状态；按游戏经过整秒数（dtMs * TIME_SCALE）步进结算。
  if (!ctx.dead && ctx.mp < ctx.maxMp) {
    const baseAt = ctx.mpAt ?? now;
    const dtMs = (now - baseAt) * TIME_SCALE;
    const steps = Math.floor(dtMs / 1000);
    if (steps > 0) {
      const perSec = Math.max(1, Math.round(ctx.maxMp * 0.075));
      ctx.mp = Math.min(ctx.maxMp, ctx.mp + steps * perSec);
      p.mp = ctx.mp;
      ctx.mpAt = baseAt + Math.round((steps * 1000) / TIME_SCALE);
      ctx.send(11, { id: p.id, attrs: [
        { key: ATT.currHp, value: String(ctx.hp) },
        { key: ATT.currMp, value: String(ctx.mp) },
      ] }, 0, 0);
    }
  } else if (ctx.mp >= ctx.maxMp) {
    ctx.mpAt = now;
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

/** 怪物死亡结算：掉钱 + 给经验 + 8 秒后原地重生。 */
/**
 * r320：击杀贡献者（拍板 2）。返回「同场景内、仍然在线且存活、对这只怪造成过伤害」的连接；
 * 击杀者自己一定在内（`C2S_111` 命中时会写 attackers）。单人场景恒为 `[ctx]`，与 r319 等价。
 */
function killContributors(ctx: Ctx, m: MonsterState): Ctx[] {
  const killer = String(ctx.player?.id ?? '');
  const skey = String(ctx.scene?.key ?? '');
  const out: Ctx[] = [];
  // 用 liveCtxs（活跃连接的真源）而不是 sc.peers（可能残留顶号/重连的旧 Ctx 实例）：
  // 击杀者必须用当前 ctx 本身，否则 applyExp 会写到失效的旧 player 对象上。
  for (const q of liveCtxs) {
    if (!q.player || String(q.scene?.key ?? '') !== skey) continue;
    const qid = String(q.player.id ?? '');
    if (qid === killer) {
      // r319：击杀者死亡时 onMonsterDead 仍照常结算（不判 ctx.dead）—— 保持逐帧同构，
      // 所以击杀者无条件入列，且用当前 ctx（不是 peers 里的旧实例）。
      if (!out.includes(ctx)) out.push(ctx);
      continue;
    }
    // 其余贡献者按拍板 2「同场景存活的伤害贡献者」筛选
    if (q.dead) continue;
    if (attackersOf(m).has(qid)) out.push(q);
  }
  if (!out.includes(ctx) && ctx.player) out.push(ctx);
  return out;
}

function onMonsterDead(ctx: Ctx, id: string) {
  const m = ctx.monsters.get(id);
  const p = ctx.player;
  if (!m || !p) return;
  // r320 幂等：多人同帧命中同一只怪时 C2S_111 会对每个 death actor 调一次本函数。
  // 没有这道闸，掉落/经验/任务会被结算 N 次（装备直接复制）。重生时清回 false。
  if (m.settled) {
    ctx.log(`KILL skip(dup) ${m.id} by ${p.id}`);
    return;
  }
  m.settled = true;
  // 第 260 轮：剧情战斗 BOSS 死亡 → S2C_1392（客户端 showOverDlg，2 tick 后弹结局框，随后才发 C2S_1393）。
  //   1392 在 msgmap 里没有 resp 类型 ⇒ 只能发空载荷帧；只认 FubenConfig.boss 那一只，避免杂怪误触。
  if (String(p.mapId ?? '') === PLOT_MAP && m.tId === plotBossOf(PLOT_MAP)) {
    if (ctx.plotOverPushed) {
      ctx.log('PLOT 1392 skip(dup) map=' + PLOT_MAP + ' tId=' + m.tId);
    } else {
      ctx.plotOverPushed = true;
      ctx.push(1392, null, 0, 0);
      ctx.log('PLOT 1392 boss dead map=' + PLOT_MAP + ' tId=' + m.tId);
    }
  }
  // r321 Stage 2：大秘境击杀进度上提至场景级 sc.dmjKills，击杀时向同场景全员推送 S2C_806。
  const dmjMap = String(p.mapId ?? '');
  if (isBigMiJingMap(dmjMap)) {
    const sc = ctx.scene;
    const kills = sc ? (sc.dmjKills ??= { boss: 0, mob: 0 }) : (ctx.dmjKills ??= { boss: 0, mob: 0 });
    if (fubenRowOf(dmjMap)?.boss.includes(m.tId)) kills.boss += 1;
    else kills.mob += 1;
    ctx.dmjKills = { ...kills };
    const kBody = dmjKillPayload(kills.boss, kills.mob);
    if (sc) {
      for (const qc of sc.peers) {
        const q = qc as unknown as Ctx;
        if (liveCtxs.has(q)) q.push(806, kBody, 0, 0);
      }
    } else {
      ctx.push(806, kBody, 0, 0);
    }
  }
  // r320（拍板 2）：击杀奖励对「同场景存活且造成过伤害」的每个连接各结算一次。
  //   单人场景下 contributors 恰为 [ctx]，逐行与 r319 等价（含 pushAttrs / S2C_423 / 1889 的收件人）。
  //   注意：掉落（rollDrops/S2C_18）与托管 406/407 不进这个循环 —— 掉落实体是场景级的、只能掷一次，
  //   托管统计只认击杀连接（否则旁观者的托管台账会被别人的击杀污染）。
  // 怪定义只取一次（掉落 rollDrops 要用）。`gain` 保存击杀者那份经验给托管 406/407 ——
  // 托管统计只认击杀连接，所以必须在循环里单独记住 ctx 自己的结果，不能用别人的。
  // 保持 expGain 全文件只调用一次（check-killreward 的静态门禁：禁止两套经验口径）。
  const def = getMonster(m.tId);
  let gain = 0;
  const contributors = killContributors(ctx, m);
  for (const qc of contributors) {
    const qp = qc.player!;
    // 任务进度：同 tid 的击杀任务累加
    // 第 269 轮：kill-filter（F_KillMonsterSType/MType/ByQuality）按怪物表列比对，
    //   这类条件只有一个计数器（count[0]），与 kill 的多目标并列不冲突。
    for (const t of qp.tasks ?? []) {
      const def = getTask(t.id);
      if (!def) continue;
      const goal = goalOf(def);
      let idx = -1;
      if (goal.kind === 'kill') {
        idx = goal.tids.indexOf(m.tId);
        if (idx < 0) continue;
      } else if (goal.kind === 'kill-filter' && goal.filter) {
        const md = getMonster(m.tId) as unknown as Record<string, string> | undefined;
        const v = String(md?.[goal.filter.field] ?? '').trim();
        if (!v || v !== goal.filter.value) continue;
        idx = 0;
      } else continue;
      if (!Array.isArray(t.count) || t.count.length <= idx) t.count = new Array(Math.max(1, idx + 1)).fill(0);
      // 第 269 轮：计数夹到 need。原来会一路涨到 99/10、15/1，客户端任务栏显示成 99/10 很奇怪。
      const before = t.count[idx] ?? 0;
      if (before >= goal.need && t.status === TASK_COMPLETE) continue; // 已满且已置可提交：不再累加也不再推
      t.count[idx] = Math.min(goal.need, before + 1);
      const done = t.count[idx] >= goal.need;
      if (done) t.status = TASK_COMPLETE;
      qc.send(423, {
        id: t.id,
        status: t.status,
        list: t.count.map((v, i) => ({ it1: i, it2: v })),
      }, 0, 0);
      qc.log(`TASK PROGRESS ${t.id} ${t.count[idx]}/${goal.need}${done ? ' COMPLETE' : ''}${goal.kind === 'kill-filter' ? ` [${goal.filter?.field}=${goal.filter?.value}]` : ''}`);
    }
    // 第 290 轮（Slice 5）：每日任务击杀推进（TH002 普通怪 1200 / TH003 稀有 8）。
    //   每日任务不在 qp.tasks 里（由 dailytask.ts 台账管理），所以单独推 S2C_423；官服也是普通 Accepttask。
    for (const row of dailyOnKill(qp, m.tId, Date.now())) {
      qc.send(423, { id: row.id, status: row.status, list: row.list }, 0, 0);
      qc.log('DAILY PROGRESS ' + row.id + ' ' + row.list[0].it2 + (row.status === TASK_COMPLETE ? ' COMPLETE' : ''));
    }

    // 经验（服务端权威，等级/经验写回本地存档）——数值取 MonsterData.exp。
    // r320：按各自等级独立结算（`inferred`：官服无多人合击样本，沿用单人公式）。
    const qg = expGain(qp.lv, def?.lv ?? qp.lv, def?.exp ?? 1);
    // 击杀者自己那份经验留给托管 406/407。用 playerId 判定而不是 qc === ctx：
    // 场景 peers 里可能残留同玩家的旧 Ctx 实例（顶号/重连），引用相等不可靠。
    if (String(qp.id) === String(p.id)) gain = qg;
    const qr = applyExp(qp, qg);
    pushAttrs(qc, qp.id, [
      ...attrsOf(qr, { money: qp.money, gold: qp.gold, equipLv: equipLvOf(qp), stren: strenBonus(qp.strengLvs) }),
      ...fullParamAttrsOf(qp, qr, zhanliOf(qp)),
    ]);
    // 第 193 轮：声望。MonsterData.shengWang 是官方列（`type,amount,chance`），chance 为百分比；
    // 只有真的掉了点才推 S2C_11（10011.. 不在 pushAttrs 的货币白名单里，会走通用属性通道），
    // 升级时再补 S2C_225 单行（客户端 netFun[S2C_225] 按 it1 替换行并触发 SHENGWANG_LV_CHANGE）。
    const swKill = swApplyKill(qp, m.tId);
    if (swKill.ok) {
      if (swKill.attrs.length) pushAttrs(qc, qp.id, swKill.attrs, 0);
      for (const row of swKill.levelUps) qc.push(225, row, 0, 0);
      qc.log(`SHENGWANG ${m.tId} ` + swKill.gains.map((g) => `${g.type}+${g.amount}`).join(',') +
        (swKill.levelUps.length ? ` levelup=${swKill.levelUps.map((u) => `${u.it1}->${u.it2}`).join(',')}` : ''));
    }
    // 第 195 轮：追赶助力击杀进度（F_KillMonsterByTid）。只记当日 tid 次数，不重复发奖；
    // 进度在 C2S_2062 时按 TbJiaSuTaskData 的 finishConditionPars 汇总。
    zgOnKill(qp, m.tId);
    // 第 201 轮：团本战备击杀台账（F_KillMonsterByTid 按 tid、F_KillMonsterMType 按 MonsterData.mainType）。
    zqtOnKill(qp, m.tId, m.mainType);
    // 第208轮：半周年 F_KillMonsterMType 台账（按 mainType），新可领任务补推 1889。
    for (const rid of hytOnKill(qp, m.tId, m.mainType)) {
      const body = hytRow(qp, rid);
      if (body && isHot()) qc.push(1889, body, 0, 0);
    }
    if (qr.leveled) {
      qc.maxHp = qr.maxHp;
      qc.hp = qr.maxHp;
      qc.log(`LEVEL UP -> lv ${qr.lv} maxHp ${qr.maxHp}`);
      // 第 289 轮：F_PlayerLevel 类任务（TaskData 里只有 TH015「分享1次游戏」，pars=34）
      //   以前升级后要等 2 秒 tick 才复核；升级当帧立刻算一次。
      refreshStateTasks(qc, 'levelup');
      pushProgressTasks(qc);
    }
  }
  // 掉落：按 server/data/drops.json 的怪物分级表掷（官方 lootId 在客户端配置里无表可查）
  // r316 Stage 2：传入怪等级 monLv —— 装备实例 itemLv = 怪等级（官服拾取帧实测 8~9，模板恒 1）。
  const roll = rollDrops(m.tId, Number(def?.lv) || 1);
  // 第 267 轮的护栏，r316 Stage 1 后仍**保留但已不触发**：drops.json 的 money 现在是官服口径恒 1/杀
  //（四样本实测 1.009~1.0139，与怪物等级无关，见 docs/r316-plan.md §2.5/§2.9.4），
  // 而 moneyCap = 10+lv*3 最小也是 13 ⇒ 正常情况下永远不会 clamp。
  // 留着它的理由：drops.json 由 tools/fit-config.py 自动生成，一旦有人把某个怪写成高额固定值，
  // 这里就是最后一道「单只怪别灌爆经济」的护栏。真触发时会打 `DROP money clamp` 日志。
  const moneyCap = 10 + (def?.lv ?? 1) * 3;
  if (roll.money > moneyCap) {
    ctx.log(`DROP money clamp ${roll.money} -> ${moneyCap} (monLv=${def?.lv ?? 1})`);
    roll.money = moneyCap;
  }
  // r309 官服掉落口径（20261124-s1 实测）：钱不是杀怪直接入账，而是作为**地上掉落物**下发
  //   S2C_18{itemList:[{uuId,tId:'10002',count,x,y,canPickup:0,owner:'',protectedTime:'0'}]}（官方 190 帧全是这形状），
  //   客户端靠近后发 C2S_55 拾取，服务端才回 S2C_21（移除实体）+ S2C_10（入包）+ S2C_15（货币）+ S2C_55（回执）。
  //   我方此前「杀怪即加钱」既没有地上实体也没有 21/15 链，官服对拍里 18/10/15/33 四个号都缺帧。
  const droppedItems: Array<{ uuId: string; tId: string; count: number; x: number; y: number; canPickup: number; owner: string; protectedTime: string }> = [];
  if (roll.money > 0) {
    const moneyDropId = `money-${id}-${Date.now().toString(36)}`;
    ctx.drops.set(moneyDropId, { tId: '10002', count: roll.money, x: m.x, y: m.y, expireAt: Date.now() + SCENE_DROP_TTL_MS });
    // r320 Stage 2（拍板 3）：先到先得 —— canPickup=1 / owner=''，不设保护期
    droppedItems.push({ uuId: moneyDropId, tId: '10002', count: roll.money, x: m.x, y: m.y, canPickup: 1, owner: '', protectedTime: '0' });
  }
  for (let i = 0; i < roll.items.length; i++) {
    const d = roll.items[i];
    const dropId = `drop-${id}-${i}-${Date.now().toString(36)}`;
    const x = m.x + (i === 0 ? 0 : i);
    // r316 Stage 2：装备实例属性随掉落物一起进 ctx.drops（地面帧 S2C_18 只有基本字段，
    // 属性在拾取时才写进 ItemRecord 并下发 S2C_10，与官服拾取链一致）。
    ctx.drops.set(dropId, { tId: d.tempId, count: d.count, x, y: m.y, itemLv: d.itemLv, random: d.random, expireAt: Date.now() + SCENE_DROP_TTL_MS });
    // r320 Stage 2（拍板 3）：同上，先到先得
    droppedItems.push({ uuId: dropId, tId: d.tempId, count: d.count, x, y: m.y, canPickup: 1, owner: '', protectedTime: '0' });
  }
  if (droppedItems.length) {
    const dropBody = { mapId: String(p.mapId), itemList: droppedItems };
    ctx.send(18, dropBody, 0, 0);
    // r320 Stage 2：地面掉落是场景共享实体 —— 击杀者收到帧还不够，
    // 同场景其他人也要看到这批掉落物，否则他们看不见、也拾不到（拍板 3 先到先得）。
    for (const q of sceneOthers(ctx, m.x, m.y)) q.send(18, dropBody, 0, 0);
    ctx.log(`DROP ${m.tId} money=${roll.money} items=${roll.items.map((d) => `${d.tempId}x${d.count}`).join(',') || '(none)'} drops=${droppedItems.length}`);
    // r312：官服野外杀怪掉落触发篝火每日计数推送 S2C_572（20000 绑金 / 30000 黑铁残片 / 40000 精造石 / 50000 蓝水晶 / 60000 丝线）
    if (isHot() && !isCopyMap(dmjMap) && !isActFuBen(dmjMap) && dmjMap !== PLOT_MAP) {
      const WILD_BONFIRE_DROP_SKILLS: Record<string, string> = {
        '10002': '20000', I0020004: '30000', I0020005: '40000', I0030012: '50000', I0030010: '60000',
      };
      const st = gouStateOf(String(p.id)).get(0)!;
      const bumped = new Set<string>();
      for (const di of droppedItems) {
        const sk = WILD_BONFIRE_DROP_SKILLS[di.tId];
        if (!sk || bumped.has(sk)) continue;
        bumped.add(sk);
        st.loot[sk] = (st.loot[sk] ?? 0) + 1;
        ctx.push(572, gouLootPayload(sk, st.loot[sk], 0), 0, 0);
      }
    }
  } else {
    ctx.log(`DROP ${m.tId} money=0 items=(none)`);
  }
  // r313（Stage 3b）：托管运行中逐刀推 406(type=15)/407。开关关闭时本函数首行直接 return，
  // 所以未开托管的回放（20261124-s1）这两号仍是 0 帧 —— 与官服实录一致。
  tuoguanKillReport(ctx, m.tId, gain, roll.money, roll.items);
  world.save();
  // 副本：清光当前地图所有怪就结算
  maybeFubenClear(ctx);
  // r321 Stage 2：副本 / 团本图内怪物一经击杀不重生（含 spawns.json 配了 respawnSec 的 f1001），并同步视野击杀计数。
  if (isCopyMap(dmjMap) || fwIsTeamMap(dmjMap)) {
    broadcastCopyView(ctx);
    return;
  }
  if ((gbRowOfMap(dmjMap) || glSceneOfMap(dmjMap)) && m.respawnSec === 0) return;
  // 重生（用新 id：客户端移除过的实体 id 不会被重新添加）
  const respawnTimer = setTimeout(() => {
    if (!ctx.monsters.has(id)) return;
    // 副本已结算就不再重生，避免通关后场上又冒出怪
    if ((ctx.fubenCleared || !!ctx.scene?.clearedBy.size) && (isCopyMap(String(ctx.player?.mapId ?? '')) || isActFuBen(String(ctx.player?.mapId ?? '')))) return;
    // r292：官服实例怪（instId 记录在 homeKey）重生保留官服原 id —— 官服同实例重现中位 5.45s
    //（20261124-s1 实测），即官服死后就是同一个 id 复活；换合成 id 会让回放 targetId 永远命不中。
    // 非官方实例怪仍走 tId-rXXXX 合成 id（客户端对移除过的 id 不重加的语义由 S2C_17 重播兜底）。
    const nid = m.homeKey ? m.homeKey : `${m.tId}-r${(Date.now() % 1000000).toString(36)}`;
    ctx.monsters.delete(id);
    m.id = nid;
    m.hp = m.maxHp;
    m.dead = false;
    // 回到出生点，避免死在被引走的地方后重生在那儿
    if (m.homeX !== undefined) m.x = m.homeX;
    if (m.homeY !== undefined) m.y = m.homeY;
    // r292：官方实例图不走 AOI 环重生（aoiEnabledFor 已放行 OFFICIAL_SPAWNS.instances 图，此分支不会进），
    // 保险起见仍按 homeKey 区分：官方实例原地复活，保持官服「同点位同 id」节奏
    if (!m.homeKey && ctx.player && aoiEnabledFor(String(ctx.player.mapId ?? ''))) {
      const pos = aoiRingPos(ctx);
      m.x = pos.x; m.y = pos.y; m.homeX = pos.x; m.homeY = pos.y;
    }
    m.nextAttackAt = 0;
    m.nextPatrolAt = 0;
    m.nextChaseAt = 0;
    // r320：重生即新的一轮生命周期 —— 清死亡结算标记与伤害贡献者（拍板 2 要求「重生清空」）。
    m.settled = false;
    attackersOf(m).clear();
    m.hateTargetId = undefined;
    m.hateUntil = 0;
    ctx.monsters.set(nid, m);
    // r301 官服重生帧形实测（20261124-s1 全量）：怪重生**不走 S2C_17**（进图段行 290 之后 17 帧恒 0），
    //   同 id 复活直接发 S2C_19 PositionResp{id,x,y,dir}（6 个死亡样本 100% 一致，重生帧 599/738/919/…）。
    //   17 的 monsterMsg 大对象会让客户端重新走 addMonster 全量建实体，官服语义是「位置更新」。
    //   AOI 合成图（非官方实例）仍走 17：那些 id 每次重生都换新，客户端需要完整实体描述。
    if (m.homeKey) {
      // r301 官服复活双帧序（20261124-s1 行 599/600 实测）：先 S2C_19 PositionResp{id,x,y,dir} 纠位，
      //   紧跟 S2C_22 ReliveResp{id,death:0,x,y,curHp,maxHp,group,curMp,maxMp,moveSpeed} 主复活帧
      //   （客户端 thingReliveResp 走 addMonster 重建实体；官服段1 x1233 全部 monster/death=0）。
      const dx = Number(ctx.px) - m.x;
      const dy = Number(ctx.py) - m.y;
      const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
      const rdir = ((Math.round(deg / 45) % 8) + 8) % 8;
      // r320：重生帧同样扇给同场景（否则队友那边这只怪永远躺在地上）。
      const r19 = { id: m.id, x: m.x, y: m.y, dir: rdir };
      // ReliveResp 的 curHp/maxHp/curMp/maxMp 是 int64（官服 wire 是 varint），必须传数字：
      // 传字符串会被 verify 拒（实测 !! encode S2C_22 failed: curHp: integer|Long expected）。
      const r22 = {
        id: m.id, death: 0, x: m.x, y: m.y,
        curHp: Number(m.hp), maxHp: Number(m.maxHp),
        group: 'm', curMp: 0, maxMp: Number(m.maxHp),
        moveSpeed: MONSTER_SPEED_WIRE_OFFICIAL,
      };
      ctx.send(19, r19, 0, 0);
      ctx.send(22, r22, 0, 0);
      for (const q of sceneOthers(ctx, m.x, m.y)) {
        q.send(19, r19, 0, 0);
        q.send(22, r22, 0, 0);
        // 旁观者的 S2C_17 视野去重集合要放行这个 id，否则下一次增量推送会漏掉它
        if (q.announced) q.announced.delete(String(m.id));
      }
    } else {
      const r17 = {
        monsterMsgList: [{
          id: m.id, tId: m.tId, x: m.x, y: m.y, dir: 4, moveSpeed: MONSTER_SPEED_WIRE, lv: m.lv,
          death: 0, canRelive: 0, curHp: String(m.hp), maxHp: String(m.maxHp),
          reliveTime: 0, monsterName: '', group: '', belongTo: '',
          buffs: [], canSeenPlayerIds: [], points: [],
        }],
      };
      ctx.send(17, r17, 0, 0);
      for (const q of sceneOthers(ctx, m.x, m.y)) q.send(17, r17, 0, 0);
    }
  }, Math.max(200, Math.round(((m.respawnSec ?? 8) * 1000) / TIME_SCALE)));
  if (ctx.scene) sceneAddTimer(ctx.scene, respawnTimer);
}

// 刷怪点从 server/data/spawns.json 读（官方刷怪表在服务端，客户端配置里没有）
const SPAWNS: Record<string, SpawnPoint[]> = JSON.parse(
  readFileSync(new URL('../data/spawns.json', import.meta.url).pathname, 'utf8'),
);

// r292：官方刷怪表（官服抓包 S2C_17 提取，tools/extract-official-spawns.mjs 生成）。
//   maps[mapId] = { tId: [{x,y}...] }；instances[mapId] = [{id,tId,x,y,obs}]——官服真实例，
//   怪 id 用官服原值（M787388 等），保证回放官服 C2S_111 targetId 98.4% 直接命中我方世界。
const OFFICIAL_SPAWNS: { maps: Record<string, Record<string, { x: number; y: number }[]>>; instances: Record<string, Array<{ id: string; tId: string; x: number; y: number }>> } = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../data/spawns-official.json', import.meta.url).pathname, 'utf8'));
    return { maps: j.maps ?? {}, instances: j.instances ?? {} };
  } catch {
    return { maps: {}, instances: {} };
  }
})();

// r301：官服技能伤害系数（tools/extract-skill-coef.mjs 从官服实录反解，勿手改）。
//   官服同一把法杖、同一等级，四个技能对怪 SUCCESS 伤害中位分别是 152 / 206 / 226 / 405，
//   而我方 r300 之前 hurt = 攻击掷值 × 状态倍率（中位 72）—— 技能系数根本没进公式，差 2~5 倍。
//   系数表 = 官服该技能中位伤害 / 官服攻击面板中值（net_minAttack 58 / net_maxAttack 90 ⇒ 74）。
//   表里没有的技能按 1 处理（官服实录未出现 ⇒ 无可反解样本，宁可不猜）。
const SKILL_DMG_COEF: Record<string, number> = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../data/skill-damage-coef.json', import.meta.url).pathname, 'utf8')) as {
      skills?: Record<string, { coef?: number }>;
    };
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(j.skills ?? {})) {
      const c = Number(v?.coef);
      if (Number.isFinite(c) && c > 0) out[k] = c;
    }
    return out;
  } catch {
    return {};
  }
})();

// 第 272 轮：官方点位库。客户端 4 张带坐标的表（TuiJianGuaJiData / TuijianGuajiMonster[BuLuo] /
//   TbcTuijianGuajiMonster）合计 1205 条 map,x,y,monsterId 真值，由 tools/gen-points.mjs 生成。
// 野外图有点位就走这里（静态点 + 固定重生），不再围绕玩家凭空刷。
const OFFICIAL_POINTS: Record<string, { tId: string; x: number; y: number; src: string }[]> = (() => {
  try {
    const j = JSON.parse(readFileSync(new URL('../data/official-points.json', import.meta.url).pathname, 'utf8')) as {
      maps?: Record<string, { tId: string; x: number; y: number; src: string }[]>;
    };
    return j.maps ?? {};
  } catch {
    return {};
  }
})();
// r292：官服实测同实例重现间隔中位 5.45s（captures/official/20261124-s1 的 78 个样本），
// 原 60s 与官服节奏不符（加速回放时怪长期 dead ⇒ C2S_111 targetId 命不中）。
const OFFICIAL_RESPAWN_SEC = Number(process.env.OFFICIAL_RESPAWN_SEC ?? 6);
// r292：官服 AOI 推怪半径（20261124-s1 实测怪距玩家中位 11.4 / p90 15.3 / max 41.4，取 p90 上取整）
const OFFICIAL_AOI_RADIUS = Number(process.env.OFFICIAL_AOI_RADIUS ?? 16);

/** 第 266 轮：这张图是否走 AOI 环形刷怪（只有配了怪表的野外图）。 */
function aoiEnabledFor(mapId: string): boolean {
  // 第 272 轮：官方点位库覆盖的图不再走 AOI 环（那是临时补丁，会刷在玩家脸上）
  if (OFFICIAL_POINTS[mapId]?.length) return false;
  // r292：官方实例刷怪表覆盖的图同样走真点位（AOI 环会用合成 id 顶掉官服实例）
  if (OFFICIAL_SPAWNS.instances[mapId]?.length) return false;
  if (!(SPAWNS[mapId]?.length)) return false;
  if (isCopyMap(mapId) || isActFuBen(mapId)) return false;
  if (mapId === PLOT_MAP) return false;
  if (glSceneOfMap(mapId) || isMoTaMap(mapId)) return false;
  // r318 Stage 2b：帮派 BOSS 图必须走自己那唯一的 Boss 点位，被 AOI 环清掉就变「进图无怪」。
  if (gbRowOfMap(mapId)) return false;
  return true;
}

/** 玩家身边一环的随机落点（逻辑格）。 */
function aoiRingPos(ctx: Ctx): { x: number; y: number } {
  const ang = Math.random() * Math.PI * 2;
  const rad = AOI_RING_MIN + Math.random() * (AOI_RING_MAX - AOI_RING_MIN);
  let x = Math.round(ctx.px + Math.cos(ang) * rad);
  let y = Math.round(ctx.py + Math.sin(ang) * rad);
  if (x === ctx.px && y === ctx.py) x += 1;
  if (x < 1) x = 1;
  if (y < 1) y = 1;
  return { x, y };
}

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
    const tId = questTids.length && Math.random() < 0.6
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

/** 组装一条 S2C_17 用的 MonsterMsg */
function monsterMsg(m: MonsterState, officialMap = false) {
  return {
    id: m.id,
    tId: m.tId,
    x: m.x,
    y: m.y,
    dir: 4,
    // 第 266 轮：原来是写死的 100 ⇒ 客户端 net_speed=1px/s，怪走一格要 60s，实际表现为「瞬移/滑行」。
    // r301：官方实例图按官服实测 25（MonsterData.moveSpeed 0.25×100，官服 17 帧 32/32 样本全 25）。
    moveSpeed: officialMap ? MONSTER_SPEED_WIRE_OFFICIAL : MONSTER_SPEED_WIRE,
    lv: m.lv,
    death: 0,
    // r309 官服 S2C_17 逐字段实测（20261124-s1 全部 32 个 monsterMsg 样本）：
    //   canRelive=1（不是 0）、group='3'、reliveTime=0、maxMp=maxHp、currMp=0、curEnergy=maxEnergy=0。
    //   我方此前 canRelive=0/group=''/maxMp=0 三处与官服不同；energy 官服本身就是 0（MonsterData.energy 列
    //   在官方表里也是空值），所以「能量待接表」这条其实是伪缺口，按实测写 0 即可。
    canRelive: 1,
    curHp: String(m.hp),
    maxHp: String(m.maxHp),
    reliveTime: 0,
    monsterName: '',
    group: '3',
    belongTo: '',
    buffs: [],
    canSeenPlayerIds: [],
    points: [],
    curEnergy: 0,
    maxEnergy: 0,
    currMp: 0,
    maxMp: Number(m.maxHp),
  };
}

/** 进图刷怪：按 spawns.json 里该地图的点位生成，数值取 MonsterData.txt */
/**
 * 换地图（副本进入 / 传送 / fly）。
 * 客户端侧由 `S2C_201 {mapId,x,y}` 触发 `MapManager.doEnterMap`；MapConfig 缺行会崩在 `o.resId`。
 */
let fubenCache: Map<string, string[]> | null = null;

/** FubenConfig.txt 的 boss 列（`;` 分隔的 Bs… id） */
function bossListOf(mapId: string): string[] {
  if (!fubenCache) {
    fubenCache = new Map();
    const lines = readFileSync(new URL('../data/config/FubenConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
    const header = lines[0].split('`');
    const iId = header.indexOf('id');
    const iBoss = header.indexOf('boss');
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const c = line.split('`');
      if (!c[iId]) continue;
      fubenCache.set(c[iId], (c[iBoss] ?? '').split(';').filter(Boolean));
    }
  }
  return fubenCache.get(mapId) ?? [];
}

/**
 * 第 207 轮：`FubenBossConfig.txt` 里某张图的真实 boss id（按 mapId 列聚合，保持表内顺序）。
 * 公会龙（fns003/fns004）与终极 Boss（fbp006）在 `FubenConfig.boss` 列全空，只能走这张表刷怪；
 * 客户端 `GuildLongManager` / `GuildUltBossManager` 也按 `FubenBossConfig.mapId` 查 boss，属同一份官方配置。
 */
let fubenBossCache: Map<string, string[]> | null = null;
function bossListFromBossTable(mapId: string): string[] {
  if (!fubenBossCache) {
    fubenBossCache = new Map();
    const lines = readFileSync(new URL('../data/config/FubenBossConfig.txt', import.meta.url).pathname, 'utf8').split('\n');
    const header = lines[0].split('`');
    const iId = header.indexOf('id');
    const iMap = header.indexOf('mapId');
    for (let i = 2; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const c = line.split('`');
      const id = (c[iId] ?? '').trim();
      const mp = (c[iMap] ?? '').trim();
      if (!id || !mp) continue;
      const arr = fubenBossCache.get(mp) ?? [];
      arr.push(id);
      fubenBossCache.set(mp, arr);
    }
  }
  return fubenBossCache.get(mapId) ?? [];
}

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
  leaveScene(ctx);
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
function leaveScene(ctx: Ctx): void {
  const sc = ctx.scene;
  if (!sc) return;
  sc.peers.delete(ctx);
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
  const px = Number.isFinite(x) && x > 0 ? x : def.x;
  const py = Number.isFinite(y) && y > 0 ? y : def.y;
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
  // 第 204 轮：魔塔层图（fzmtzs_00N，regex /^f\d+/ 不匹配，故 spawnForMap 无自动刷怪）由 FubenConfig.boss 真实配置刷怪，
  //   C2S_111 对这里的怪实际扣血才能累计 1412 伤害；不凭战力合成。
  if (/^fzmtzs_/i.test(mapId) && !Object.prototype.hasOwnProperty.call(SPAWNS, mapId)) {
    const bosses = bossListOf(mapId);
    if (bosses.length) {
      const def0 = getMap(mapId);
      SPAWNS[mapId] = bosses.map((tId, i) => ({
        tId, x: (def0?.x ?? 24) + (i % 3) * 3, y: (def0?.y ?? 53) - 3 - Math.floor(i / 3) * 3, respawnSec: 30,
      }));
      ctx.log('MOTA SPAWN ' + mapId + ' tids=' + bosses.join(','));
    }
  }
  // 第 204 轮：1412 魔塔预伤害弹窗（HOT-only，resp=IntStrMsg）。
  //   strValue = 本阶段在魔塔层图里累计的真实扣血（C2S_111 实际 hurt），intValue = 当前魔塔阶段剩余秒数。
  //   两者都是服务端自有事实：伤害来自真实战斗事件，倒计时来自 MotaState.phaseEndsAt，不引入任何自拟阈值。
  if (isHot() && isMoTaMap(mapId) && /^fzmtzs/i.test(mapId)) {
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
  const spawnT = setTimeout(() => spawnForMap(ctx), 1600);
  if (ctx.scene) sceneAddTimer(ctx.scene, spawnT);
}


/** 第 163 轮：210（界面/飞行传送）与 211（踩点传送）共用。MapTransferData 以 (mapId,id) 为键，
 *  换图效果只能靠 S2C_201 推（两个号都没有 resp 类型，ctx.send(210/211) 会 encode 失败）。 */
function doTransfer(ctx: Ctx, msgId: number, mapIdRaw: unknown, transferIdRaw: unknown, bossIdRaw: unknown, uuid: number): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(mapIdRaw ?? '');
  const transferId = String(transferIdRaw ?? '');
  const bossId = String(bossIdRaw ?? '');
  if (!transferId) {
    ctx.log(`TRANSFER ${msgId} skip empty transferId map=${mapId} boss=${bossId}`);
    return ctx.ack(msgId, uuid);
  }
  const row = getTransfer(mapId, transferId);
  if (!row) {
    // r321 Stage 0：世界地图 MapWorldDlg.sendMapFly 直接传 transferId=目标 mapId。
    // 仅放行 C2S_210 且目标在 MapConfig 存在并属于常规公共图（special=2，禁止直传副本/公会Boss/活动受限图）。
    const direct = msgId === 210 ? getMap(transferId) : undefined;
    const isPublicTarget = !!direct && direct.special === 2
      && !isDungeonMap(direct.id) && !isActFuBen(direct.id) && !fwIsTeamMap(direct.id) && !gbRowOfMap(direct.id);
    if (!isPublicTarget) {
      ctx.log(`TRANSFER ${msgId} unknown map=${mapId} id=${transferId}`);
      return ctx.ack(msgId, uuid);
    }
    if (String(p.mapId) === direct.id && Number(p.mapX) === direct.x && Number(p.mapY) === direct.y) {
      ctx.log(`TRANSFER ${msgId} skip already at ${direct.id} ${direct.x},${direct.y}`);
      return ctx.ack(msgId, uuid);
    }
    ctx.log(`TRANSFER ${msgId} world ${mapId} -> ${direct.id} ${direct.x},${direct.y}${bossId ? ' boss=' + bossId : ''}`);
    enterMapAt(ctx, direct.id, direct.x, direct.y, uuid);
    return ctx.ack(msgId, uuid);
  }
  const target = getMap(row.targetId);
  if (!target) {
    ctx.log(`TRANSFER ${msgId} target map missing ${row.targetId}`);
    return ctx.ack(msgId, uuid);
  }
  if (bossId && !getMonster(bossId)) ctx.log(`TRANSFER ${msgId} unknown bossId=${bossId} (仅记录，不建房间)`);
  // 防回环：已在目标格上就不要再发 201，否则 PlayerControl 每步都会重复触发
  if (String(p.mapId) === row.targetId && Number(p.mapX) === row.targetX && Number(p.mapY) === row.targetY) {
    ctx.log(`TRANSFER ${msgId} skip already at ${row.targetId} ${row.targetX},${row.targetY}`);
    return ctx.ack(msgId, uuid);
  }
  ctx.log(`TRANSFER ${msgId} ${mapId}#${transferId} -> ${row.targetId} ${row.targetX},${row.targetY}${bossId ? ' boss=' + bossId : ''}`);
  enterMapAt(ctx, row.targetId, row.targetX, row.targetY, uuid);
  ctx.ack(msgId, uuid);
}

/*** 第 263 轮：采集完成落在传送门上时召唤 TBC 首领（S2C_17）。幂等按 tId 扫 ctx.monsters
 * （键是实例 id，不是 tId），坐标与重生秒数见 server/src/tbcgate.ts 头注释（本地设计值）。 */
function gateSummon(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(p.mapId ?? '');
  const sp = gateSpawn(mapId);
  if (!sp) {
    ctx.log('GATE SUMMON skip(not-gate-map) ' + mapId);
    return;
  }
  if ([...ctx.monsters.values()].some((m) => String(m.tId) === sp.tId)) {
    ctx.log('GATE SUMMON skip(dup) ' + mapId + ' ' + sp.tId);
    return;
  }
  const def = getMonster(sp.tId);
  if (!def) {
    ctx.log('GATE SUMMON skip(no MonsterData) ' + sp.tId);
    return;
  }
  const id = sp.tId + '-g0';
  const m: MonsterState = sceneMonster({
    id, tId: sp.tId, lv: def.lv, hp: def.maxHp, maxHp: def.maxHp,
    x: sp.x, y: sp.y, dead: false, respawnSec: sp.respawnSec,
    homeX: sp.x, homeY: sp.y,
  });
  ctx.monsters.set(id, m);
  ctx.send(17, { monsterMsgList: [monsterMsg(m)] }, 0, 0);
  ctx.log('GATE SUMMON ' + mapId + ' ' + sp.tId + '@' + sp.x + ',' + sp.y + ' hp=' + def.maxHp + ' def=' + id);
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
  if (official) for (const m of fresh) ctx.announced!.add(String(m.id));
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

/** r320 Stage 2：S2C_21 地面掉落移除广播（拾取者已在 C2S_55 自己发过，这里只扇给其他人）。 */
function broadcastDropRemoval(picker: Ctx, ids: string[]): void {
  if (!ids.length) return;
  const body = { strs: ids };
  picker.send(21, body, 0, 0);
  for (const q of sceneOthers(picker, picker.px, picker.py)) q.send(21, body, 0, 0);
}

function spawnForMap(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  // r320：刷怪是**场景级**动作。场景里已经刷过就不再重复刷（后进玩家只补快照）——
  // 否则第二个玩家进野外会把第一个人正在打的怪全部清空重刷（残血白打、仇恨丢失）。
  // 单人副本/剧情图的场景键带 `#p:<playerId>`，每次进图都是新实例 ⇒ 仍然每次清表重刷，与 r319 等价。
  const sc = ctx.scene;
  if (sc?.spawned) {
    ctx.log(`SPAWN ${String(p.mapId)} skip(already spawned) scene=${sc.key}`);
    resyncSceneTo(ctx);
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
    pts = bosses.map((tId, i) => ({
      tId, x: (def?.x ?? 20) + (i % 2) * 4, y: (def?.y ?? 20) - 4 - Math.floor(i / 2) * 4, respawnSec: 0,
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
  if (!pts.length && (isCopyMap(String(p.mapId)) || fwIsTeamMap(String(p.mapId)))) {
    // 副本没手工配刷怪点时，用 FubenConfig 的首领列表按行列自动摆位
    const def = getMap(String(p.mapId));
    const bosses = bossListOf(String(p.mapId));
    const bx = def?.x ?? 20;
    const by = def?.y ?? 20;
    pts = bosses.map((tId, i) => ({
      tId,
      x: bx + (i % 3) * 3,
      y: by - 3 - Math.floor(i / 3) * 3,
      respawnSec: 0,
    }));
  }
  // r292：官方刷怪表（官服抓包 S2C_17 提取，tools/extract-official-spawns.mjs 生成）。
  //   instances[mapId] = [{id,tId,x,y,obs}]——官服真实例：怪 id 用官服原值（M787388 等），
  //   保证回放官服 C2S_111 targetId 98.4% 直接命中我方世界；maps[mapId] 作点位补充。
  {
    const mid = String(p.mapId);
    const inst = OFFICIAL_SPAWNS.instances[mid];
    const fieldLike = !isCopyMap(mid) && !isActFuBen(mid) && !fwIsTeamMap(mid) && mid !== PLOT_MAP && !glMapScene && !isMoTaMap(mid);
    if (fieldLike && inst?.length) {
      pts = inst
        .filter((r) => getMonster(r.tId))
        .map((r) => ({ tId: r.tId, x: r.x, y: r.y, respawnSec: OFFICIAL_RESPAWN_SEC, instId: r.id }));
      if (pts.length) ctx.log('OFFICIAL SPAWNS ' + mid + ' n=' + pts.length + ' (official instances) respawn=' + OFFICIAL_RESPAWN_SEC);
    }
  }
  // 第 272 轮：野外图优先吃官方点位库（真实坐标 + 真实怪种），静态铺点、按 respawnSec 重生。
  {
    const mid = String(p.mapId);
    const op = pts.length ? [] : (OFFICIAL_POINTS[mid] ?? []);
    const fieldLike = !isCopyMap(mid) && !isActFuBen(mid) && !fwIsTeamMap(mid) && mid !== PLOT_MAP && !glMapScene && !isMoTaMap(mid);
    if (fieldLike && op.length) {
      pts = op.map((r) => ({ tId: r.tId, x: r.x, y: r.y, respawnSec: OFFICIAL_RESPAWN_SEC }));
      ctx.log('OFFICIAL POINTS ' + mid + ' n=' + pts.length + ' respawn=' + OFFICIAL_RESPAWN_SEC);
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
    if (isHot()) {
      ctx.send(1503, { str: gateId }, 0, 0);
      ctx.log('GATE 1503 ' + String(p.mapId) + ' id=' + gateId);
    } else {
      ctx.log('GATE 1503 skip(old proto) ' + String(p.mapId) + ' id=' + gateId);
    }
  }
}

function enterRole(ctx: Ctx, id: string, uuid: number, opts?: { viaReconnect?: boolean }) {
    const p = world.byId(id);
    if (!p) {
      ctx.log(`login for unknown role ${id}`);
      return ctx.send(3, null, -4, uuid);
    }
    // v0.1 D3：角色归属校验 —— 当前连接必须先用 C2S_1/C2S_35 建立 accountId，
    // 且只能进入该 accountId 名下的角色（防同进程内跨号enterRole）。
    if (!ctx.accountId) {
      ctx.log(`enter role ${id} denied: no account`);
      return ctx.send(3, null, -4, uuid);
    }
    if (String(p.accountId ?? '') !== String(ctx.accountId)) {
      ctx.log(`enter role ${id} denied: account ${ctx.accountId} != owner ${String(p.accountId ?? '-')}`);
      return ctx.send(3, null, -4, uuid);
    }
    clearLoginTimers(ctx);
    const sameRole = ctx.player?.id === p.id;
    ctx.player = p;
    ctx.viaReconnect = !!opts?.viaReconnect;
    ctx.guaJiInfoServed = false;
    if (ctx.viaReconnect) ctx.coldStartSeen = false;
    // r315：离线到期先结算再继续登录（state=1 且已过 startMs+capMs ⇒ state=2，endMs=startMs+capMs）。
    // 不做这步，`leftTime` 会算成负数、面板把「早已到点的托管」当成还在挂，且永远等不到停止定时器
    //（定时器只在连接内存在，进程早退时已经没了）。
    const gjExpire = gjSettleExpired(p, { now: Date.now() });
    if (gjExpire.settled) {
      world.save();
      world.flushNow(); // r315 收尾：1→2（离线到期）同样是切换点，进服即落盘，别留 1s 窗口
      ctx.log(`TUOGUAN offline settle endMs=${gjExpire.run.endMs} stats=${JSON.stringify(gjExpire.run.stats ?? {})} role=${p.id}`);
    }
    ctx.tuoGuanOn = gjExpire.run.state === 1;
    // 第 223 轮：惰性清洗旧存档里的假好友/已删玩家 id（幂等，changed 才写盘）
    const socialClean = cleanupSocial(p);
    if (socialClean.changed) {
      world.save();
      ctx.log('SOCIAL CLEAN removed=' + socialClean.removed.join(','));
    }
    // 第 103 轮：连接坐标从存档坐标起算，保证 1426（我的位置）与 1427（目标坐标）同源；
    // 客户端正常流程登录后立刻发 209 进图，此后以 201 下发的坐标为准。同连接重连（doResumeGame）保留实时坐标。
    if (!sameRole || !Number.isFinite(ctx.px) || ctx.px <= 0) {
      if (Number.isFinite(p.mapX) && Number(p.mapX) > 0) ctx.px = Number(p.mapX);
      if (Number.isFinite(p.mapY) && Number(p.mapY) > 0) ctx.py = Number(p.mapY);
    }
    ctx.bagsAnswered.clear();
    ctx.log(`enter role ${p.id} ${p.name}`);
    // 签到：每天第一次登录 +1 天（同一天重连不重复计）
    const tday = today();
    if (p.lastLoginDay !== tday) {
      p.loginDays = (p.loginDays ?? 0) + 1;
      p.lastLoginDay = tday;
      world.save();
      ctx.log(`SIGN LOGIN day=${p.loginDays} (${tday})`);
    }
    ctx.send(3, {
      ...(blankResp(3) ?? {}),
      lv: p.lv, race: p.race, vocation: p.vocation, sex: p.sex,
      vipLv: undefined, // r297 官服对齐：官服 S2C_3 wire 无 field7（vipLv），blankResp 显式 0 会被编码
      // PlayerData.init 用 name.split(".") 取 [1] 作为显示名，所以必须带前缀段
      id: p.id, name: `.${p.name}`,
      // 第 260 轮：主线剧情战斗开关（gamepb.proto:75 int32 lookPlot = 19）。
      // 客户端 LoadingUI/MainManager 判 lookPlot != 1 才进 PlotMainUI ⇒ 不下发就永远看不到剧情（第 259 轮取证：
      // 全仓 grep lookPlot 命中 0）。1=播剧情、2=已看完（客户端 plotOver 自己也会把 Msg.lookPlot 本地置 2）。
      lookPlot: Number(p.plotDone) === 2 ? 2 : 1,
      // 属性必须按等级算（之前硬编码 100/50，导致 lv3 还显示 x/100）
      attrs: (() => {
        const r0 = applyExp(p, 0);
        ctx.maxHp = r0.maxHp;
        ctx.hp = Math.min(p.hp ?? r0.maxHp, r0.maxHp) || r0.maxHp;
        // r310 官服口径：maxMp 是 lv 相关值（官服 lv16 = 1000；我方 lv149 = 1530），
        // 旧代码把 currMp 硬夹到 100 ⇒ 开局蓝条只有 maxMp 的 6%，且技能消耗永远打不出去（官服 currMp=maxMp）。
        ctx.mp = Math.min(p.mp ?? r0.maxMp, r0.maxMp) || r0.maxMp;
        return [
          ...attrsOf(r0, { money: p.money, gold: p.gold, equipLv: equipLvOf(p), stren: strenBonus(p.strengLvs) }),
          // 第 193 轮：12 个声望点数（net key 10011..10057）。登录 S2C_3 是客户端建 NetData 的
          // 唯一入口，缺这组 key 时 ShengWangShopDlg 的进度条会一直显示 0，直到打怪掉声望才被 S2C_11 补上。
          ...swAttrs(p),
          { key: ATT.currHp, value: String(ctx.hp) },
          { key: ATT.nuQi, value: '100' },
          { key: ATT.currMp, value: String(ctx.mp) },
          // 第 267 轮：net_speed 的量纲按客户端真实代码校准（client-js/NetDataManager 里 u/=100，
          //   Thing.doAction 用「像素距离 / net_speed」当移动时长）⇒ 线上值 100 已经是「1 格/60ms」量级。
          //   第 266 轮写的 6000/3000 等于瞬移（差两个数量级），这里降到 40（≈0.4 格/100ms，走得动但不飞）。
          { key: ATT.speed, value: '40' },
          // 第 267 轮：角色面板「伤害 x-y / 护甲 z」读的三键，装备真参与后才不是 0-0
          ...combatAttrsOf(p),
          { key: ATT.name, value: p.name },
          // net_mountId(20054)：正在展示的坐骑，缺了角色就不会骑上去
          { key: 20054, value: p.mountShowId ?? '' },
          // 帮派：hasGuild() 就是判 net_guild_id(20002) 是否非空，缺了会当成没帮派
          { key: 20002, value: p.guild?.id ?? '' },
          { key: 20003, value: p.guild?.name ?? '' },
          // 第 189 轮 Batch-B5：可用帮派贡献（262 学技能的花费判定读 net_guild_gongxian）。
          { key: 20001, value: String(p.guild?.members?.find((m) => m.id === p.id)?.gongXian ?? 0) },
          // 第 141 轮：幻化币（NetAttConst net_huanCoin=10023），HuanhuaView 的解锁/幻化消耗读它
          { key: 10023, value: String(p.huanCoin ?? 0) },
          // r322 Stage 2：天赋总点数（net_talent_point=20013）。S2C_3 是客户端建 NetData 的唯一入口，
          // TalentManager.initTalentData 读 netData.getNumber(20013) 当 TotalTalentPointNum，
          // 缺键/恒 0 ⇒ getAllTalentPNum()-spent() <= 0 ⇒ 加点按钮永久灰（天赋界面能开但点不动）。
          { key: 20013, value: String(talentPointsTotal(p)) },
        ];
      })(),
      backageNum: 60,
      // r297 官服对齐：currencies 按官服键序全键下发（28 键，20261124-s1 S2C_3 实测）——
      // 声望系键值走 swPointsOf 真台账；钱包 10002/10004/10201/10202；其余官服占位键补 0。
      currencies: [
        { key: 10011, value: String(swPointsOf(p, 10011)) },
        { key: 10013, value: String(swPointsOf(p, 10013)) },
        { key: 10056, value: '0' },
        { key: 10012, value: String(swPointsOf(p, 10012)) },
        { key: 10018, value: String(swPointsOf(p, 10018)) },
        { key: 10057, value: '0' },
        { key: 10015, value: String(swPointsOf(p, 10015)) },
        { key: 10019, value: String(swPointsOf(p, 10019)) },
        { key: 10055, value: '0' },
        { key: 10020, value: String(swPointsOf(p, 10020)) },
        { key: 10014, value: String(swPointsOf(p, 10014)) },
        { key: 10054, value: '0' },
        { key: 11005, value: '0' },
        { key: 10061, value: '0' },
        { key: 10060, value: '0' },
        { key: 11004, value: '0' },
        { key: 10039, value: '0' },
        { key: 10062, value: '0' },
        { key: 10034, value: '0' },
        { key: ATT.money, value: String(p.money) },
        { key: ATT.gold, value: String(p.gold) },
        { key: 10201, value: String(p.wallets?.[10201] ?? 0) },
        { key: 10040, value: '0' },
        { key: 10065, value: '0' },
        { key: 10036, value: '0' },
        { key: 10037, value: '0' },
        { key: 10202, value: String(p.wallets?.[10202] ?? 0) },
        { key: 10066, value: '0' },
      ],
      mapId: String(p.mapId), mapX: p.mapX, mapY: p.mapY,
      group: '', gm: process.env.RD_GM === "1" ? 1 : 0, buffs: [],
      roleCreateTime: String(p.createdAt), serverId: 1,
    }, 0, uuid);
    // 第 189 轮：服务器时间同步 S2C_28（毫秒串）。客户端收到即 triggerByOpenDay/triggerByTimeQuJian，
    // 开服天数、时段活动、限时商店都靠它，缺帧就得等别的推送才刷新。
    ctx.send(28, wvIdMsg(), 0, 0);
    // 第 189 轮 Batch-A2：召唤物（眼位宠物）视野 S2C_46。服务端目前没有召唤物实体，如实推一帧空列表
    // （客户端 addEyePets 对 monsterMsgList for 0 次，是合法空态）。OLD 表连映射都没有，必须 isHot 拦。
    if (isHot()) ctx.push(46, csEyePets([]), 0, 0);
    // 第 189 轮 Batch-A3：邮件列表 S2C_156 YJListInfo。客户端 SocialManager.handleNewMailData 按 mailType
    // 存 mailInfoMap（MailDlg 只从这里取数），登录补一帧，否则「新邮件」红点要等玩家手动打开邮件面板才出现。
    // 两表同形；空箱不发（空 repeated 被 defaults:false 解成 undefined，客户端 concat 会崩）。
    // 156：空邮箱不发（空 repeated 被 defaults:false 解成 undefined，客户端 concat 会崩）
    if ((p.mails ?? []).length) ctx.send(156, ssMailList(1, p.mails ?? []), 0, 0);
    // 沉山·衬衣等级/星级：S2C_3 的类型是 LoginPlayerRes，里面没有 chenyiLvStar 字段（客户端 initChenyi(t.chenyiLvStar)
    // 在登录这一步恒为 undefined），真正生效的是 S2C_563 —— NetClient netFun[563] 调 ChenyiManager.updateChenyi(t)
    // 并 emit CHENYI_ACTIVE，面板与红点都靠它。所以登录后补一帧 563。
    {
      const cs = csInfo(p);
      ctx.send(563, { it1: cs.it1, it2: cs.it2 });
    }
    // ---- 第 189 轮 Batch-A4：登录补推的纯状态帧（红点/大厅/圣痕/春节版本号）----
    // 1362 大厅角色奖励态：客户端 DaTingManager 对 S2C_1362 与 S2C_1363 共用同一 handler，
    // getIsShowRed/getSingDataStatus 都靠 rewardData.list（空表会让 .find 返回 undefined 后取 .intValue 崩）。
    if (isHot()) ctx.send(1362, daTingRolePayload(), 0, 0);
    // 570 圣痕列表：客户端 ChenyiManager S2C_570 与 S2C_566 共用 dealMsg_566（e.list 必须有）。
    if (isHot()) ctx.send(570, shengHenListPayload(p), 0, 0);
    // 671/674 春节·情人签到红点：Int4StrMsg 四位分别对应签到/惊喜/祝福/兑换，数值取自真实台账
    // （NewYearQianDao/NewYearDuiHuan 等的 buyNum 与已领次数），不造假红点。674 旧表无 resp，仅热更推。
    ctx.send(671, a4RedInt4(p, false), 0, 0);
    if (isHot()) ctx.send(674, a4RedInt4(p, true), 0, 0);
    // 754 春节内容版本号：客户端 SpringManager.dealMsg_754 写 openVerNum=N.it，未推则活动面板全锁。
    if (isHot()) ctx.send(754, a4SpringVer(), 0, 0);
      // 跨服三人竞技场（第 127 轮）：登录补 961 榜 + 970 报名/次数/奖励态。
      // ArenaCrossServerManager.isBaoMing 初值是 -1，ArenaCrossServerView 的 challenge 按钮据此判定
      // 「未报名」，不推 970 会让已报名玩家永远被弹回报名面板。
      // 旧表 proto/msgmap.json 里 961 / 970 / 1001 / 1003 / 1007 连 resp 类型都没有，
      // 无条件推送会打 「!! encode S2C_xxx failed: no response type」（第 144 轮旧表冒烟抓到的噪声），故按表分流。
    if (isHot()) {
      ctx.send(961, acRankPayload(ctx, liveCtxs), 0, 0);
      ctx.send(970, acStatusPayload(p.id, isHot()), 0, 0);
      // 佣兵（第 128 轮）：面板顶部好友币/招募次数只由 S2C_1001 写入（ybFriendCoinMax 初值 0），
      // 且 YongbingManager 的 _initMsg 闩要靠首帧 1001 触发客户端补发 1003/1007；
      // 服务端登录就推 1001 + 1003 + 1007，进面板时数据已就位。
      ctx.send(1001, ybInfoPayload(p), 0, 0);
      ctx.send(1003, ybListPayload(p), 0, 0);
      ctx.send(1007, ybRewardPayload(p), 0, 0);
    }
    // 全身幻化（第 143 轮）：客户端只在 ITEM_CHANGE 时发 C2S_699，打开面板本身不发请求，
    // 所以登录必须补推一帧列表，否则 QuanShenHuanhua 的 qsHuanhuaInfos 是空 Map、面板全空。
    // 旧表没有 WholeHuanHuaResp 类型（热更专属），只有热更表才推。
    if (isHot()) ctx.send(699, qsPayload(p), 0, 0);
    // 真实服在角色登录后立刻下发扩展数据；客户端收到 S2C_3 后马上发 8 次 C2S_8，
    // 若 S2C_4 排在背包之后，背包初始化路径会因外观/技能数据缺失而崩溃。
    // 运行时属性只能靠 S2C_11 写进客户端的 playerData.netData：
    // 登录包 S2C_3.attrs 走的是 updateAttrData（只刷新数值字段），
    // 而 setMount()/setDead() 读的是 netData，所以进图前补一帧。
    // 顺序很关键：必须在 S2C_4（doEnterMap → 创建角色节点 → UserModelComp.setMount）之前送达。
    ctx.send(11, {
      id: p.id,
      attrs: [
        { key: 20054, value: p.mountShowId ?? '' }, // net_mountId：坐骑外观
        { key: 5011, value: '0' },                  // net_dead
        { key: 24, value: String(ctx.hp) },         // net_currHp
        { key: 25, value: String(ctx.mp) },         // net_currMp
      ],
    }, 0, 0);
    ctx.bagsAnswered.clear();
    ctx.extPushed = false;
    ctx.versionInfoPushed = false;
    ctx.redAt = Date.now();
    delete ctx.foodHeal;
    pushFullPlayerSnapshot(ctx);
    pushBuff(ctx, 'pvp_jianshang', -1);
    pushExtend(ctx);
    pushRedPoint(ctx);
    if (opts?.viaReconnect && !ctx.roomId) {
      const activeRoom = allRooms().find(
        (r) => (r.launchedAt ?? 0) > 0 && r.mapId === String(p.mapId ?? '') && r.members.some((m) => m.id === p.id),
      );
      if (activeRoom) {
        ctx.roomId = activeRoom.roomId;
        ctx.log(`RECONNECT ROOM RESTORE ${activeRoom.roomId} map=${activeRoom.mapId} player=${p.id}`);
      }
    }
    mpJoin(ctx);
    broadcastArenaRank();
    socialBroadcastOnline(p, true);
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

/**
 * 第 261 轮：TBC 阵亡面板的「离开」出口（C2S_1502 / C2S_1792，两表都无 req/resp 类型）。
 * 客户端 TBCEveReliveDlg.onExitClick 在 code==0 时把 net_dead 置回 0 并关面板，所以出口必须
 * 带 uuid 回一帧（这里复用 enterMapAt 的 S2C_201，与 C2S_214「退出副本」同一条路径）；
 * 复活本身不带 uuid，避免 22 帧抢走 1502 的回调。
 */
function tbReliveExit(msgId: number, ctx: Ctx, uuid: number): void {
  const p = ctx.player;
  if (!p) return ackCode(ctx, msgId, -1, uuid);
  const from = String(p.mapId ?? '');
  if (ctx.dead) revivePlayer(ctx, 'tb-relive ' + msgId);
  const back = getMap(String(p.returnMapId ?? '')) ? String(p.returnMapId) : 'm1001';
  const oldRoom = String(ctx.roomId ?? '');
  ctx.roomId = undefined;
  enterMapAt(ctx, back, NaN, NaN, uuid);
  leaveRoomInstanceOnExit(ctx, oldRoom);
  if (oldRoom && from !== back) broadcastCopyViewAt(from, oldRoom, String(p.id), String(p.guild?.id ?? ''));
  ctx.log(`TB RELIVE EXIT ${msgId} from=${from} -> ${back}`);
}

/** Server-initiated S2C_4 LoginPlayerExtendRes: the client enters the map on this. */
/** 第 167 轮：杀怪台账（TuoGuan 的 F_KillMonsterByTid）落档节流时间戳，避免每只怪都写 world.json。 */
let tgKillSaveAt = 0;

/** 装等(3016)：角色面板「装等: X」。按已穿装备（bag 2/3）的 itemLv 取平均，无装备为 0。 */
function equipLvOf(p: PlayerRecord): number {
  const worn = p.items.filter((it) => (it.bag ?? 0) === 2 || (it.bag ?? 0) === 3);
  if (!worn.length) return 0;
  let sum = 0;
  for (const it of worn) sum += getEquip(it.tempId)?.itemLv || 1;
  return Math.floor(sum / worn.length);
}

// ---- r314 Stage 1 / Stage 3：冷启动 49 门控与登录批推送（口径见 docs/official-login-bootstrap.md）----

/** r314 Stage 3：StrengthVerList 载荷（72 请求回包与登录批共用，单一事实源）。 */
function strengthVerPayload(p: PlayerRecord) {
  const equips = p.items
    .filter((it) => it.bag === 2 || it.bag === 3)
    .map((it) => bagItemInfoOf(it, it.bag ?? 3, it.slot ?? 0, p.createdAt, { forList: true }));
  return csStrengthVerList({ playerId: p.id, strengLvs: p.strengLvs, equips });
}

/**
 * r314：清掉本次 enterRole 的 Stage 1/3 定时器（重入 enterRole / 断线时调用，防泄漏与串帧）。
 * r315：一并清托管相关的两个定时器（`enterRole+8.5s` 的 404 主动推、上限到点自动停）。
 * 注意**不**清 `guaJiInfoServed`：那是「本连接是否已回包」的事实，由 enterRole 显式复位。
 */
function clearLoginTimers(ctx: Ctx) {
  if (ctx.pendingVerInfo) { clearTimeout(ctx.pendingVerInfo); ctx.pendingVerInfo = undefined; }
  for (const t of ctx.pendingBatch ?? []) clearTimeout(t);
  ctx.pendingBatch = undefined;
  clearGuaJiInfo(ctx);
  clearGuaJiStop(ctx);
}

/**
 * r314 Stage 1：冷启动（本连接出现过 C2S_1344）时排定 S2C_49 VersionInfo。
 * 幂等三重门：isHot / versionInfoPushed（已推即跳）/ coldStartSeen（重连连接恒 false ⇒ 永不排）。
 * 不设任何时间兜底：官服 32 连接里重连段（有 enterRole 无 1344，1902 #7-#13 等 10 条）一个 49 都不发，
 * 时间兜底会让局中重连误推 49 触发客户端 ENTER_GAME 抢走重连流程（r314-plan Stage 1 裁定）。
 * VERINFO_DELAY_MS 保留为真机延迟标定入口；官服实测 1344 → 49 = +0.47~0.51s。
 */
function scheduleVersionInfo(ctx: Ctx, delayMs = Number(process.env.VERINFO_DELAY_MS ?? 500) || 500) {
  if (!isHot() || ctx.versionInfoPushed || ctx.viaReconnect || !ctx.coldStartSeen) return;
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
 * r314 Stage 3：登录批 72/482/1336/1867。官服 relogin #7-#12 纯重连无请求仍在 enterRole 后
 * +0.9~2.9s 主动推这四号（冷启动有请求时被请求回包覆盖，每号每登录恰 1 帧，1336 是 it:1/it:2 两帧）。
 * 延迟 1200ms 取官服窗下沿：TIME_SCALE=3 回放里 ≈ 官服 +3.6s，冷启动/重连两态都能落在
 * e2e 尾部 4s 静默窗内；LOGIN_BATCH_DELAY_MS 可调。去重按单次 enterRole 生命周期：
 * scheduleLoginBatch 重置 loginBatchDone —— 连接内已请求过的号走请求回包、批跳过（防冷启动双推），
 * 玩家进游戏后主动打开面板的请求不受影响（下次 enterRole 才重置）。
 */
function scheduleLoginBatch(ctx: Ctx) {
  const BATCH_DELAY_MS = Number(process.env.LOGIN_BATCH_DELAY_MS ?? 1200) || 1200;
  const p = ctx.player;
  if (!p) return;
  ctx.loginBatchDone = new Set();
  ctx.loginBatchGiftType = new Set();
  for (const t of ctx.pendingBatch ?? []) clearTimeout(t);
  ctx.pendingBatch = [
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(72) || !ctx.player) return;
      ctx.loginBatchDone.add(72);
      ctx.send(72, strengthVerPayload(ctx.player), 0, 0);
      ctx.log('BATCH S2C_72');
    }, BATCH_DELAY_MS),
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(482) || !ctx.player) return;
      ctx.loginBatchDone.add(482);
      ctx.send(482, dgMingWangList(ctx.player), 0, 0);
      ctx.log('BATCH S2C_482');
    }, BATCH_DELAY_MS + 200),
    setTimeout(() => {
      // r314 Stage 5：1336 按 type 粒度去重 —— 冷启动只请求了 it:1 时，批里仍补推 it:2（反之亦然），
      // 两个 type 都请求过则两帧都不补（官服冷启动恰 2 帧、无重复）。
      if (!ctx.player) return;
      for (const ty of [1, 2]) {
        if (ctx.loginBatchGiftType?.has(ty)) continue;
        ctx.loginBatchGiftType?.add(ty);
        ctx.send(1336, hgGiftPayload(ty, Date.now(), false, ctx.player), 0, 0);
        ctx.log('BATCH S2C_1336 type=' + String(ty));
      }
    }, BATCH_DELAY_MS + 600),
    setTimeout(() => {
      if (ctx.loginBatchDone?.has(1867) || !ctx.player) return;
      ctx.loginBatchDone.add(1867);
      ctx.send(1867, rkTabList(ctx.player, world.allPlayers()), 0, 0);
      ctx.log('BATCH S2C_1867');
    }, BATCH_DELAY_MS + 600),
  ];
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
  if (!p || !isHot() || ctx.versionInfoPushed) return;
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
      gouHuoInfo: gouPayload(String(p.id), verNum),
      currOneTalents: [],
      // 训练营台账：客户端 PlayerData.initVersionInfo 里 n && xunlianYingMap.set(verNum, n)，按版本分键。
      xunLianYingInfo: xyInfo(p, verNum),
    },
  });
  ctx.send(49, { versionDataList: [verEntry(0, false), verEntry(1, true)] }, 0, 0);
  // 第 189 轮 Batch-A7：活动窗口已过期的关闭通知（客户端回调只判 code，载荷 IntMsg{it:0}）。
  // 闸门 closed = now >= endtime*1000 且 now >= opentime：开播前/进行中一律不推，避免把入口掐掉。
  if (isHot()) {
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
  for (const body of mxSnapshotPayload(String(p.id), ids)) ctx.send(612, body, 0, 0);
  ctx.log('PUSH S2C_612 MaoXian tasks=' + ids.length);
}
/** 第 176 轮：限时礼包 601/602 补推（S2C_4 之后 900ms）。两表都有 resp 类型。 */
function pushTimeGift(ctx: Ctx) {
  const p = ctx.player;
  if (!p) return;
  const nu = tgNormalPayload(p);
  const sp = tgSpecialPayload(p);
  ctx.send(601, nu, 0, 0);
  ctx.send(602, sp, 0, 0);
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

/**
 * r315：`S2C_404` 载荷（`GuaJiInfoResp`）的唯一构造点 —— 请求回包与 enterRole 后主动推共用。
 *
 * `state=0`：完全走 `teGuaJiInfoResp` 的默认值（r313 口径），与 r314 逐字节一致；
 * `state=1/2`：用 `gjInfoFields` 覆盖 status/items/logs/startTime/logtj/mapId/leftTime/beforeMap，
 *   `status=2` 时还把 `guajiSet.mapId` 清空（官服该帧确实省略，`p.tuoGuanSet` 本体不动）。
 */
function guaJiInfoBody(ctx: Ctx, run: ReturnType<typeof gjRunOf>, now: number) {
  const p = ctx.player;
  // 第 189 轮 Batch-B2：guajiSet 必须是完整 6 字段 GuaJiSet（原 {} 会让客户端 AIManager 的
  // .sort()/.indexOf/.push 直接崩），统一由 tuoguanex.ts 的 teGuaJiInfoResp 兜默认值。
  const base = teGuaJiInfoResp(p?.tuoGuanSet, {
    player: p,
    now: run.startMs || now,
    mapId: String(p?.mapId ?? ''),
    status: 0,
  });
  const extra = gjInfoFields(run, { now });
  if (!extra) return base;
  return {
    ...base,
    ...extra,
    ...(gjBlankSetMapId(run) ? { guajiSet: { ...base.guajiSet, mapId: '' } } : {}),
  };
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

/** r315：清掉 enterRole 后那次 404 主动推（重入 enterRole / 已请求过 404 / 断线时调）。 */
function clearGuaJiInfo(ctx: Ctx): void {
  if (ctx.pendingGuaJiInfo) {
    clearTimeout(ctx.pendingGuaJiInfo);
    ctx.pendingGuaJiInfo = undefined;
  }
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
  if (!isHot() || !ctx.player || gjState(ctx.player) === 0) return;
  ctx.pendingGuaJiInfo = setTimeout(() => {
    ctx.pendingGuaJiInfo = undefined;
    if (ctx.guaJiInfoServed || !ctx.player || !liveCtxs.has(ctx)) return;
    ctx.guaJiInfoServed = true;
    pushGuaJiInfo(ctx);
  }, Math.max(0, delayMs));
}

/** r315：清掉托管上限定时器（手动停止 / 重入 enterRole / 断线时调）。 */
function clearGuaJiStop(ctx: Ctx): void {
  if (ctx.pendingGuaJiStop) {
    clearTimeout(ctx.pendingGuaJiStop);
    ctx.pendingGuaJiStop = undefined;
  }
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
  if (!isHot() || !ctx.player || run.state !== 1) return;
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

/**
 * r313（Stage 3b）：托管运行中的击杀战报 —— 官方 406(type=15) + 407 逐刀下发。
 * 官服实录 `19:04:04@Mb1003025@10010,13;10002,1;F02000009,1` 的形状是
 *   时间 @ 怪物 tId @ 收益串，收益串第一项固定 `10010,{经验}`（ItemData.10010 = 经验），
 *   随后是 `10002,{绑金}` 与每件掉落 `{tempId},{count}`。
 * 全部数字取自本次击杀的真实结算（expGain / rollDrops），不补零不编造。
 *
 * r315：累计与 `logtj` 的计算搬到 `tuoguanstate.gjNoteKill/gjStatsBody`（与 404 结算同源），
 * 这里只负责「拼 406 文案 → 记账 → 下发 406/407」；`state≠1` 时既不记账也不喷帧。
 */
function tuoguanKillReport(ctx: Ctx, tId: string, expGain: number, money: number, items: { tempId: string; count: number }[]): void {
  const p = ctx.player;
  if (!ctx.tuoGuanOn || !p) return;
  const now = Date.now();
  const gains: string[] = [`10010,${Math.max(0, expGain)}`];
  if (money > 0) gains.push(`10002,${money}`);
  for (const it of items) gains.push(`${it.tempId},${it.count}`);
  try {
    const lg = ssGuaJiLog(15, [tId, gains.join(';')], now);
    const rec = gjNoteKill(p, { now, type: lg.type, log: lg.log, money, exp: expGain, items });
    if (!rec) return;
    ctx.send(406, lg, 0, 0);
    ctx.send(407, ssGuaJiStatistics(gjStatsBody(rec.run, now)), 0, 0);
    if (rec.droppedLoot) ctx.log('TUOGUAN loot full, dropped=' + rec.droppedLoot + ' (cap 60)');
  } catch (e) {
    ctx.log('TUOGUAN 406/407 skip: ' + (e instanceof Error ? e.message : String(e)));
  }
}

/** 第 269 轮：任务进度需要的服务器状态快照（state 类条件用）。
 *  数值全部取自服务端权威数据：背包/身上的道具、等级、副本通关记录、战备活跃度。 */
function taskEnvOf(ctx: Ctx): TaskEnv {
  const p = ctx.player;
  const bag = new Map<string, number>();
  for (const it of p?.items ?? []) {
    const k = String(it.tempId);
    bag.set(k, (bag.get(k) ?? 0) + Number(it.count ?? 1));
  }
  return {
    bagCountOf: (tempId) => bag.get(String(tempId)) ?? 0,
    level: Number(p?.lv ?? 0),
    fubenClearCount: (mapId) => Number(p?.fubenClears?.[String(mapId)] ?? 0),
    hydCount: zqtHydTick(p, Date.now()),
  };
}

/** 第 269 轮：state 类任务的进度刷新——只有 status/count 真变了才推 S2C_423。 */
function refreshStateTasks(ctx: Ctx, why: string): void {
  const p = ctx.player;
  if (!p || !p.tasks?.length) return;
  const env = taskEnvOf(ctx);
  for (const t of p.tasks) {
    if (t.status === TASK_PASSED) continue;
    const def = getTask(t.id);
    if (!def) continue;
    const g = goalOf(def);
    if (g.kind !== 'state') continue;
    const cur = stateProgressOf(g, env);
    const prevStatus = t.status;
    const prevCount = JSON.stringify(t.count ?? []);
    if (!Array.isArray(t.count) || !t.count.length) t.count = [0];
    t.count[0] = cur;
    if (g.need > 0 && cur >= g.need) t.status = TASK_COMPLETE;
    else if (t.status === TASK_COMPLETE) t.status = TASK_ACCEPTED;
    if (t.status === prevStatus && JSON.stringify(t.count) === prevCount) continue;
    world.save();
    ctx.send(423, { id: t.id, status: t.status, list: [{ it1: 0, it2: cur }] }, 0, 0);
    ctx.log(`TASK STATE ${t.id} ${cur}/${g.need} ${t.status === TASK_COMPLETE ? 'COMPLETE' : 'progress'} (${why})`);
  }
}

function pushExtend(ctx: Ctx) {
  const p = ctx.player;
  if (!p || ctx.extPushed) return;
  ctx.extPushed = true;
  // 第 189 轮 Batch-A6：首充三行三槽（GiftData type=4 → 201/202/203；type=38 → 303000..303002）
  const apShouChong = apShouChongLogin(rcLoginLedger(p));
  // 第 209 轮：回归活动登录载荷（HOT tag3 hgHuoDongTask / tag4 hgSerProgress）。
  // 客户端 ReturnActivityManager.initReturnActivityTask 在 S2C_4 时直接读这两个字段；
  // 缺字段会让 taskData=undefined，之后任何 1342 单行推送 updateTask 都会取 .length 崩掉。
  const hgLogin = isHot() ? hgLoginPanel(p, Date.now()) : null;
  // 第 194 轮 M1-a：429 猎人补给横幅（旧表没有 resp ⇒ 仅 HOT；当前配置窗口 2025-02-20 已过期，
  // 所以生产表现是 intValue=1 隐藏，strValue 仍给结束毫秒供客户端复用）。
  if (isHot()) ctx.send(429, htBanner(p), 0, 0);
  // 第 211 轮：933 职业战令开启通知（IntStrMsg）。客户端 SysOpenManager 对 so_zhiyezhanling
  // 要求 playerData.zhiyeZhanlingOver 为真才显示系统，而该字段默认 false，且只由 S2C_933 写入
  // ⇒ 不发 933 时职业基金 931/932 面板永远没有入口。intValue!=1 表示「开启中」（=1 表示结束并关面板）；
  // 本仓库没有职业战令赛季窗口配置，strValue 给空串（客户端 if(endTime) 不成立 ⇒ 无倒计时）。
  if (isHot()) ctx.send(933, cfEndNotice(), 0, 0);
  // 第 211 轮：1781 TBC 世界 Boss 开闭播报（Int2StrMsg）。服务端原本零 push 站点，
  // 客户端 ActManager 只在收到 1781 且 intValue=1 && (intValue2=1|2) 时才把 so_anyingzhizhan
  // 置为开放并发 C2S_1793 拉商店；状态源取 worldboss.ts 的 sjPhase（真实当日开闭窗口）。
  if (isHot()) ctx.send(1781, wb1781Notice(), 0, 0);
  // 第 266 轮：登录必须下发已学技能（LoginPlayerExtendRes tag9 repeated SkillMsg）。
  // 客户端 SkillManager.initSkill(t) 用 t.skills 建 playerData.skillInfo[key=SkillData.id]，
  // 而 SkillControl 的公共技能 defaultSkillId=1e4（普通攻击 SkillData id=10000）——skillInfo 空
  // 就等于 getSkill(10000) 取不到，checkUseBaseAttack→useDefaultSkill 每次都在第二行 return false，
  // 玩家永远不出手（真机 [ATKSK] no-skill 10000 实证）。这里保证每个角色至少学会普通攻击。
  if (!Array.isArray(p.skills)) p.skills = [];
  // 老存档（以及只被 GM 授过 10004 的角色）没有普通攻击行，必须补：客户端 skillInfo 用
  // SkillData.id 作键，缺 10000 就永远普攻不出来（不是客户端 bug，是登录载荷缺行）。
  if (!p.skills.some((s) => String(s?.id) === '10000')) p.skills.unshift({ id: '10000', lv: 1 });
  // 第 286 轮：先补齐该职业真实可用的技能（见 ensureVocationSkills 注释），再排快捷栏。
  ensureVocationSkills(p);
  // 第 285 轮：快捷技能栏在存档里为空时**落盘**预置一版（须在载荷之前，不能在对象字面量里写语句）。
  // 官方该栏位由客户端首登后自己上传（C2S_188），我们按已学技能顺序预置 ⇒ 本地设计值·非官方还原。
  // 客户端 SkillManager.updateAutoSkillList 只遍历栏位、再用 skills[].type==1 判自动施放，栏位空 ⇒ 自动战斗零出手。
  // 第 286 轮：① 排序时把非默认技能放最前——客户端 SkillControl.getAutoUseSkillId 取 autoSkillList
  // 第一个「可释放」技能，但它开头就是 `if (i<=0 || V.isDefaultSkill(i)) return;`，第 0 格若是默认技
  // 能 10000（defaultSkillId=1e4），整条自动技能链当场中断；② 栏位里没有任何「已学且非默认」的技能时
  // 视为陈旧栏位重建（老存档被写死成 [10000, 10004]，法系角色永远轮不到自己的技能）。
  {
    const bar = Array.isArray(p.skillQuick) ? p.skillQuick : [];
    const vocIds = new Set(vocationSkillIds(Number(p.vocation ?? 0)));
    // 第 286 轮修正：**不再**用「栏位里有没有本职业技能」当重建判据。
    // 玩家上传的栏位是权威快照（C2S_188 整体替换语义），只要非空就必须原样保留，
    // 哪怕里面是别的职业技能/未学技能（官服同样不校验，客户端只按 auto 决定是否自动施放）。
    // 之前的 !usable 分支会把验收夹具里刚上传的 [10004,10005] 直接冲成按职业重排的种子栏
    // ⇒ quickbar e6/e9/e10 与 rd_items 3A.7「重登后 S2C_4.skillQuick 与保存值不一致」全红。
    // 第 286 轮真机注桩定论（client-hot/SkillManager.ts skillOrderUseResp）：
    //   e.skillQuick 里每格的 auto 会被**直接写进** skillInfo[skillId].type
    //   （`C.playerData.skillInfo[e.skillQuick[t].skillId].type = e.skillQuick[t].auto`），
    //   而 checkSKillIsAuto 只认 type==1 ⇒ auto=0 的栏位让 autoSkillList 整张表为空，
    //   getAutoUseSkillId() 恒返回 0，自动战斗一帧不出手（r286 注桩实测 asl=[]）。
    // 因此栏位的 auto 语义＝「这一格是否自动施放」，默认技能 10000（普攻通道）留 0。
    const skillAuto = (id: string) => (id === '10000' ? 0 : 1);
    // 旧存档/上一版预置的 auto 全是 0（客户端 SkillManager 会把它原样回传，永远自锁），
    // 一旦发现整栏 auto 全 0 就按上面的语义迁移一次。
    const migrateAuto = bar.length > 0 && bar.every((s) => Number(s?.auto ?? 0) === 0);
    if (bar.length === 0 || migrateAuto) {
      if (bar.length === 0) {
        const voc = vocIds;
        const rank = (id: string) => (voc.has(id) ? 0 : id === '10000' ? 2 : 1);
        const ordered = [...(p.skills ?? [])].sort((a, b) => rank(String(a.id)) - rank(String(b.id)));
        p.skillQuick = ordered.slice(0, 8).map((s, i) => ({ index: i, skillId: String(s.id), auto: skillAuto(String(s.id)) }));
        ctx.log('SKILLQUICK seed quick=' + p.skillQuick.length + ' first=' + String(p.skillQuick[0]?.skillId ?? '-') + ' player=' + (p.id ?? '-'));
      } else {
        p.skillQuick = bar.map((s) => ({
          index: Number(s?.index ?? 0),
          skillId: String(s?.skillId ?? ''),
          auto: skillAuto(String(s?.skillId ?? '')),
        }));
        ctx.log('SKILLQUICK migrate auto n=' + p.skillQuick.length + ' player=' + (p.id ?? '-'));
      }
      try { world.save(); } catch { /* 落盘失败不阻塞登录 */ }
    }
  }
  ctx.send(4, {
    ...(blankResp(4) ?? {}),
    skills: skillListOf(p),
    // r322 Stage 2：职业天赋（tag14 currSkillIndex / tag15 vTalents，两表同形）。
    // 客户端 `TalentManager.initTalentData(res)` 直接用 `res.currSkillIndex` 当当前方案、
    // 用 `res.vTalents`（TalentMsg{id, exp=等级, itemId}）回填每个节点的 lv ⇒ **发空 = 重登后已学天赋全丢**。
    // TBC 天赋走另一条链路（TBCTalentManager 读 S2C_49 的 currOneTalents），与本字段无关。
    currSkillIndex: talentDefaultIndex(p),
    vTalents: talentListOf(p),
    // 第 192 轮：副本免费次数（repeated SImap，两表 tag 16）。当前 FubenConfig.freeTimes 全 0，
    // 普通玩家拿到空数组就是真实状态；GM fbFree 授予后这里会带 {key:mapId,value:left}。
    fbFreeEnterCount: fbFreeRows(p),
    // 第228轮：快捷技能栏（LoginPlayerExtendRes tag11 repeated SkillQuick）——客户端 initSkillQuick 用它建栏位；
    // 不下发等于每次登录清空玩家的技能栏。
    // 第 285 轮：p.skillQuick 只有收到 C2S_188（客户端上传栏位）后才有值 ⇒ 新号/老存档登录时是空数组，
    // 而官服 20261124-s1 的 S2C_4 顶层 skillQuick 是 7 格真栏位（index 0..6 + skillId，auto 省略=0）。
    // 客户端 SkillManager.updateAutoSkillList 只遍历栏位、再用 skills[].type==1 判是否自动施放；
    // 栏位为空 ⇒ 自动战斗一帧不出手（r285 真机 30s 零攻击包实证）。
    skillQuick: p.skillQuick ?? [],
    // 第 193 轮：12 个声望类型的当前等级（repeated Int2Msg，OLD tag31 / HOT tag30）。
    // 客户端 PlayerData.initOther 只做 `t.shengWangLv && (...)`，缺字段会让 ShengWangShopDlg
    // 的 getShengWangLvByType 永远走默认 1；这里按 ShengWangData 的 12 类全量下发，未获得也是 lv1。
    shengWangLv: swRows(p),
    bagNum: 60,
    storeNum: 60,
    day: 1,
    crossStatus: 0,
    // 第 75 轮：热更表（proto/hot）的 LoginPlayerExtendRes 已删掉这四个字段，
    // 数据改由 S2C_49 VersionInfo 下发（见 pushVersionInfo）。按表分支既保住
    // OLD 表 S2C_4 的字节不变，也让 HOT 表下没有「算了却被 coerce 静默丢掉」的字段。
    ...(isHot() ? {} : {
      // 强化红点：RedPointManager.checkStrengthen 直接 zbStrengLvMap.get(bodyEquip1).length，
      // 缺 weidu 条目就是 undefined.length → 每次属性变更都报一次 TypeError。
      // 强化等级：客户端 getEquipStrengthLv 依赖 lvs 数组存在，且每个部位都要有条目
      zbStrengLvs: STREN_WEIDUS.map((w) => ({
        weidu: w,
        lvs: Array.from({ length: STREN_PARTS }, (_, i) => ({ it1: i, it2: strengthLvOf(p, w, i) })),
      })),
      zbStrengSuits: STREN_WEIDUS.map((w) => ({ it1: w, it2: 0 })),
      // 藏品收集：缺任一条 → CangManager.sortCardjItem 抛 undefined.status
      cardsj: blankCardsj(),
      cards: cardsPayload(p.cards ?? {}, new Set(p.items.map((i) => i.tempId))),
    }),
    // 第 137 轮：ZhanLu 圣主初始状态走登录载荷（HOT 表 LoginPlayerExtendRes tag56 zhanluData /
    // tag57 sjList）：client-hot 的 NetClient[S2C_4] 里 initData(t.zhanluData)，PlayerData.initOther
    // 按 CardSj.uuid 建 zhCardsj 索引 —— 两个字段缺任一个，圣主面板与纪念红点都起不来。
    ...(isHot() ? { zhanluData: zlPayload(p), sjList: zlLoginCardsj(p) } : {}),
    // 第 138 轮：星图 + 时空沙漏初始状态（HOT 表 LoginPlayerExtendRes tag5 IdsMsg xingTuInfo /
    // tag6 repeated Accepttask shiKongShaLouInfo）：NetClient 里 initXingTuInfo(t.xingTuInfo) 建星图节点图
    // （缺 strs 则整张星图空白），xn.initData(t.shiKongShaLouInfo) 建任务进度表后自己再发 C2S_1603。
    ...(isHot() ? { xingTuInfo: xtInitPayload(p), shiKongShaLouInfo: scLoginRows(p) } : {}),
    boxs: Object.entries(p.boxes ?? {}).map(([key, value]) => ({ key, value })),
    boxjf: [{ uuid: 0, status: 0, num: 0, index: 0 }],
    // 自动进食：空串会让 ZiDongJinShiBtnView 调 getCfgById('') 后读 packageType 报错
    zidongjinshiId: p.zidongjinshiId || 'I0050001',
    // 首充状态：客户端 MainBtnActivityView.isShowChongTip 直接读 shouChongStatus[0].ints，
    // 空数组会让玩家死亡时抛 TypeError 并中断死亡面板的初始化（按钮点不动）。
    // 第 189 轮 Batch-A6：原值 { ints:[0], str:'' } × 2 行有三处硬伤 ——
    //   ① str 空串 ⇒ ShouChongDlg.onShowGift 里 getData(GiftData,'') 得 undefined 后读 .price 立刻 TypeError；
    //   ② 行数 2 ≠ 3 个页签（onShowTabTxt 遍历 3 个 tab）；
    //   ③ ints 长度 1 ≠ 3 槽（onShowGift 里 getChild(dayTab.node.children[t]) 不判空）。
    // apShouChongLogin() 按 GiftData 真实出 3 行 3 槽；未购买时 ints 全 -1 = 「无按钮」的干净态。
    ...(apShouChong.ok ? { shouChongStatus: apShouChong.payload.shouChongStatus } : {}),
    // TBC 首充页（tag 59，仅 HOT 表有）：1612 的槽位回包作用在 playerData.tbcShouChongStatus 上，
    // 这份行不存在则 1612 无处可写（onUpdateTbcShouChongGiftStatus 遍历空数组）。
    ...(isHot() && apShouChong.ok ? { tbcShouChongStatus: apShouChong.payload.tbcShouChongStatus } : {}),
    // 外观管理器按 type 分桶，缺桶会让 getWaiGuanInfoByType 返回 null 并在
    // getShowCfgByType 里对 null 取 length 崩掉；第 129 轮起六个 type 全下发，
    // 面板可见行 = 配置行 与 下发条目 的交集，所以这里必须是该 type 的全部条目（未拥有 status=0）。
    waiGuans: wgAllPayloads(p),
    // updateSkillPreset 直接取 [0].index，缺元素会 undefined.index
    // 第 182 轮：按 SkillOrderData 的 Custom 行生成（skillTalentSet[0].index=当前方案，
    // skillTalent[i]=第 i 个方案的 talentList/skillQuick/indexName/equipUse，客户端据此建 skillPresetPlan）
    skillTalentSet: spTalentSet(p),
    // 任务三件套：可接 / 进行中 / 已完成
    canAcceptTasks: p.acceptable ?? [],
    acceptTasks: (p.tasks ?? []).map((t) => ({
      id: t.id,
      status: t.status,
      list: t.count.map((v, i) => ({ it1: i, it2: v })),
    })),
    finishTasks: p.doneTasks ?? [],
    // 第 235 轮：冒险/部落任务全量快照走登录载荷（LoginPlayerExtendRes.maoxianInfo，HOT tag45 / OLD tag46）。
    // 只推 612 不够：客户端 MaoXianManger.updateData 只更新 maoxianInfo 里已存在的 id，登录时 Map 为空
    // ⇒ NetClient 之后 WaiYuHuoDongManager.onUpdateRed 把 maoxianInfo.get(id) 的 undefined 塞进数组，
    // isRedPoint 的 t.some(t=>2===t.status) 立刻 TypeError（真机 index.js:1547:2461）。
    // 222 行覆盖客户端两个 mapId 列表（1003/1005..1011 + m1017..m1020），约 4.4KB。
    maoxianInfo: mxSnapshotPayload(String(p.id), [...mxConfigRows(), ...mxBuLuoConfigRows()].map((r) => r.id)),
    // 第 176 轮：限时礼包登录载荷（客户端 LimitTimeGiftManager.initLimitTimeGiftData 直接读这两个字段）。
    ...tgLoginPayloads(p),
    // 第 177 轮：新兵训练营登录载荷（LoginPlayerExtendRes tag39-43，两表都定义；day 由上面的 day:1 提供）。
    ...xbLoginPayloads(p),
    ...(hgLogin ? { hgHuoDongTask: hgLogin.taskData, hgSerProgress: hgLogin.serProgress } : {}),
  }, 0, 0);
  // 第 288 轮（Slice 4）：主线任务由服务端接好再推（官服口径 C2S_421 恒 0 帧，主线走 Accepttask 家族下发）。
  // 必须排在 S2C_4 之后：客户端 TaskManager.addTask 要靠 initTask 建好的 config/Map 才能落列表。
  setTimeout(() => autoAcceptMainlineTasks(ctx, p), 1200);
  setTimeout(() => pushProgressTasks(ctx, true), 900);
  // 客户端要等 S2C_4 处理完才建场景，怪物必须晚一点推
  setTimeout(() => pushSkills(ctx), 800);
  setTimeout(() => pushMaoXian(ctx), 1500);   // 第 189 轮 Batch-C3：612 全量快照
  // 第 176 轮：限时礼包 601/602 在 S2C_4 之后补推一次（客户端 LimitTimeGiftManager 监听 601/602，
  // 登录载荷只覆盖首次 init；补推保证热更/重连后面板还有倒计时）。
  setTimeout(() => pushTimeGift(ctx), 900);
  setTimeout(() => pushXbTrain(ctx), 1200);
  // 第 227 轮：充值礼包页版本标记（客户端 RechargeHuoDongDlg 读 S2C_2135 的 it；该号没有请求帧 ⇒ 必须服务端推。
  // 0 字节帧会让 dealMsg_1861 直接读 e.it 抛 TypeError，所以必须带非空 body）。
  if (isHot()) setTimeout(() => ctx.send(2135, { it: RC_GIFT_VER }, 0, 0), 850);
  // 第 178 轮：集结远征开放态（客户端 MainUI.updateJiheyuanzheng 靠 S2C_1461 的 intValue 决定入口显示，
  // 不推就得等玩家自己打开一次弹窗；1461 只在热更表存在，旧表推送会 encode 失败）。
  setTimeout(() => { if (isHot()) ctx.send(1461, jhzPayload(), 0, 0); }, 1000);
  if (isHot()) {
    for (const pu of loginPushes(p)) ctx.send(pu.id, pu.body, 0, 0);
    // 第 195 轮：追赶助力入口。客户端 S2C_2061 收到 it=1 会显示主界面 ZG 按钮并自动拉 C2S_2062；
    // 全部 7 个 Stage 领完后推 0 隐藏入口。
    ctx.push(2061, { it: zgVisible(p) }, 0, 0);
  }
  // 第 277 轮（对齐官服）：这里原本对每个 CangPinShouJiData id 刷一条 S2C_85（实测 313 帧/登录、
  // 30 次登录 9390 帧），官服流量里 **85 = 0 帧**（18,559 帧逐包统计 + 全帧字面量扫 `03005500` 均 0 命中）。
  // 客户端也不存在按需拉取：C2S_85 在 9.9MB 客户端里只有枚举常量、零发送点（NetClient.ts cangPinSJMap
  // 只由 85 与 49 两个写入点填充），而 49 已用 blankCardsj() 把同 313 行同值灌进 verNum 0/1 两个桶
  // （见 :16526 与 verEntry），缺行等价 num0/status0，CangManager 全 `?.` 守卫不崩。
  // 所以这里整段删除：与官服一致，且省 313 帧/7.9KB/登录 + 313 次桶内 sortCardjItem 重绘。
  // 将来真做收藏玩法时按 docs/p2-cangpin.md:23 的契约，状态变化单行 ctx.send(85, csCardSj(id,num,status))。
  // 第 191 轮：989 符文（HOT only：OLD 表没有 FuWenInfo resp）。客户端 netFun[S2C_989] →
  // SkillManager.updateSkillFuWenInfo(t.skillId, t) 按 skillId 分桶，所以每帧只带一个符文行；
  // 只推玩家真正拥有过的符文（p.fuwen.runes 台账），不虚构未获得的符文。
  if (isHot()) {
    const fwSt = fwStateOf(p);
    for (const runeId of Object.keys(fwSt.runes ?? {})) {
      const fwOwned = fwRow(runeId);
      if (fwOwned) ctx.send(989, fwInfoOf(p, fwOwned, (id) => countItem(p, id)), 0, 0);
    }
  }
  // 第 191 轮：733 春节大红包弹窗。客户端只判 code（showDlg(SpringRedDlg)），不读 payload；
  // 开不开由 activityOpenTimeData 的 chunjie_bigHongBao 真实窗口决定（当前 2026-11 已过期 ⇒ 不推）。
  {
    const hbWin = a7ActivityWindow('chunjie_bigHongBao');
    if (hbWin.ok) {
      const nowMs = Date.now();
      if (nowMs >= hbWin.body.openMs && nowMs < hbWin.body.endMs) ctx.send(733, { intValue: 0, strValue: '' }, 0, 0);
    }
  }
  // 第 189 轮 Batch-A6：外域活动登录补推（1575 入口 → 1586 探险全量 → 1580 每日红点，顺序敏感）。
  // 1575 的 it1 由 activityOpenTimeData 的 yuanzhengwaiyu_huodong 窗口真实推出（opentime/endtime 是 Unix 秒）；
  // 当前 2026-11 在窗口外 ⇒ it1=0 是真实关闭态，此时 1586/1580 一律不发（客户端 initMaoXian 要求 list 非空）。
  if (isHot()) {
    const wyhdWin = apWyhdOpenPush();
    if (wyhdWin.ok) {
      ctx.send(1575, wyhdWin.payload, 0, 0);
      if (wyhdWin.payload.it1 === 1) {
        // 1586 必须早于任何 1584：客户端 initMaoXian 会 maoxianInfo.clear() 后重灌，晚到会把已更新的行冲掉。
        const advSnap = apWyhdAdvSnapshot(p);
        if (advSnap.ok) ctx.send(1586, advSnap.payload, 0, 0);
        const wyhdRed = apWyhdDailyRedPush(p);
        if (wyhdRed.ok) ctx.send(1580, wyhdRed.payload, 0, 0);
      }
      ctx.log('PUSH S2C_1575 WYHD it1=' + wyhdWin.payload.it1);
    }
  }
  ctx.bcastUntil = Date.now() + 40000;
  ctx.bcastAt = 0;
  // r320：进图后切场景（enterRole 也可能先于 209 进图；joinScene 幂等，同 key 只刷新引用）。
  joinScene(ctx);
  // 这两个定时器登记进场景，断线/切图时统一取消（r319 是裸 setTimeout，会向旧场景写状态）。
  const spawnT = setTimeout(() => spawnForMap(ctx), 1500);
  const tickT = setTimeout(() => startPlayerTick(ctx), 2000);
  if (ctx.scene) { sceneAddTimer(ctx.scene, spawnT); sceneAddTimer(ctx.scene, tickT); }
  // 热更表：S2C_49 必须在 S2C_4 之后（客户端要靠它的尾部 emit 关加载界面/开 MainUI），
  // 但又要在 pushSkills(800) 之前，避免 MainUI 起来时技能数据还没到。
  //
  // 第 230 轮真机取证（/workspace/.tmp/r230/loading-audit.md）：49 到得太早会炸。
  // 客户端 netFun[S2C_49] 末尾 emit(ENTER_GAME)，而 AIManager 在 onLoad 里注册了该事件的
  // 监听器并直接读 p.player.node（HexPlayerDataManager.player 是「按 selfId 取地图实体」的
  // 派生值），此刻地图还没初始化 ⇒ p.player 为 null ⇒ TypeError；cc.EventTarget.emit 同步
  // 逐个调回调且不 try/catch，排在 AIManager 之后的 LoginManager.enterCallBack 因此永不执行，
  // LoadingUI 不销毁、MainUI 不 showDlg，玩家永久停在加载页（且客户端日志全静音，零报错）。
  // 先把它做成可配延迟，便于真机标定；正式值见 VERINFO_DELAY_MS 的实测结论。
  const verDelayMs = Number(process.env.VERINFO_DELAY_MS ?? 700) || 700;
  // r314 Stage 1（冷启动门控）：enterRole 不再固定延时推 49。官服口径（32 连接，去重后）：
  // 49>0 ⟺ 该连接出现过 C2S_1344（冷启动单例标记），重连连接（1902 #7-#13 等 10 条有 enterRole
  // 无 1344 的连接）官服一个 49 都不发 —— 固定延时会在重连时多推，触发 ENTER_GAME 抢走重连流程。
  // 冷启动时 1344 在 enterRole 后 +0.4~0.7s 到达（早于 49 的 +0.5~1.0s），见 1344 handler 的
  // scheduleVersionInfo；真机兜底标定仍保留 VERINFO_DELAY_MS（当前语义见 scheduleVersionInfo）。
  ctx.lastEnterRoleAt = Date.now();
  // r314 Stage 1（冷启动门控）：enterRole 不再固定延时推 49。官服口径（32 连接，去重后）：
  // 49>0 ⟺ 该连接出现过 C2S_1344（冷启动单例标记），重连连接（1902 #7-#13 等 10 条有 enterRole
  // 无 1344 的连接）官服一个 49 都不发 —— 固定延时会在重连时多推，触发 ENTER_GAME 抢走重连流程。
  // 常规冷启动的 49 由 1344 handler（1344 在 enterRole 后 +0.4~0.7s 到达）排定；这里只兜
  // 「1344 先于 enterRole 到达」的异常顺序（15s 窗内才认），且冷连接二次 enterRole 因
  // coldStartAt 已超窗不会误排 —— 不设任何时间兜底。
  if (!ctx.viaReconnect && ctx.coldStartSeen && ctx.coldStartAt && Date.now() - ctx.coldStartAt <= 15000) {
    scheduleVersionInfo(ctx, verDelayMs);
  }
  // r314 Stage 3：登录批 72/482/1336/1867（官服 relogin #7-#12 无请求仍在 enterRole 后 +0.9~2.9s
  // 主动推；冷启动有请求时被请求回包覆盖，每号每登录恰 1 帧）。连接内已请求过的号走请求回包，
  // 批跳过（防冷启动双推）；玩家进游戏后主动打开面板的请求不受影响（去重按 enterRole 生命周期重置）。
  if (isHot()) {
    scheduleLoginBatch(ctx);
    // r315：托管会话在 enterRole 后 +8.5s 补一帧 404（官服 7.8~10.2s 实测）；上限到点自动停。
    scheduleGuaJiInfo(ctx);
    armGuaJiStop(ctx);
  }
}

const wss = new WebSocketServer({ port: PORT, host: '0.0.0.0' });
// 第 269 轮：真机只能连宿主 9100 这一个口（9200/9280/9327 从设备侧 SYN 都到不了），
// 所以把客户端要的 /remote_data、/remote_res 静态资源就地接在同一个端口上。
attachResourceProxy(wss as unknown as { _server?: import('node:http').Server });

/** 第 164 轮：装备对比的占位 ItemInfo —— 只为让 equipList/cpEquipList 不是 undefined，tempId 空字符串时客户端 getRoleItemInfo 返回 null。 */
const EQUIP_COMPARE_PLACEHOLDER = {
  tempId: '', uuid: '', count: 0, currIndexX: 0, currIndexY: 0,
  isBind: 0, itemLv: 0, zhanli: 0, isRandomAttr: 0, mainAttr: [],
};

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

// 第 224 轮：371 的待处理申请从内存 Map 改为存档台账 PlayerRecord.friendApplyIn（social.ts 统一读写），
// 重启后 377 的 friendShenhelist 仍能看到待处理行；出向申请不重复落库，由对方台账反查避免双写漂移。
/** 380 上下线：只发给把 p 当好友且当前在线的连接；intValue=FriendType.MyFriend=1。 */
function socialBroadcastOnline(p: { id: string }, online: boolean): void {
  for (const c of liveCtxs) {
    if (!c.player || !friendIds(c.player).includes(p.id)) continue;
    c.send(380, { ...(blankResp(380) ?? {}), strValue: p.id, intValue: 1, intValue2: online ? 1 : 0 }, 0, 0);
  }
}
/** 203 战利品分配台账（第 189 轮 Batch-C2）：一次副本战斗一个 key。
 *  团队 → room:<roomId>；单刷 → solo:<playerId>:<mapId>。
 *  只服务 218 的「谁已落定」；真发奖走既有 202，不持久化、重启即清。 */
const fbAllocLedger = new Map<string, FfAllocState>();
const FB_ALLOC_TTL_MS = 30 * 60 * 1000;

/** RoomState.members 是 RoomMember[]，而 fubenflow 的 FfRoomSlim 要 string[]（成员 id）—— 必须适配，
 *  否则 includes(playerId) 恒 false，347 永远回 not_member、348 永远 code=-1。 */
function fbRoomSlim(room: RoomState | null | undefined) {
  if (!room) return null;
  return {
    roomId: room.roomId,
    mapId: room.mapId,
    leaderId: room.leaderId,
    members: room.members.map((m) => String(m.id)),
    rejects: room.rejects,
    startedAt: room.startedAt,
  };
}

function fbAllocBattleKey(ctx: Ctx, p: PlayerRecord): string {
  const roomId = String(ctx.roomId ?? "");
  return roomId ? "room:" + roomId : "solo:" + String(p.id) + ":" + String(p.mapId ?? "");
}

/** 最后一次选择超过 30 分钟就当新战斗（避免上一局残留把 218 点亮）。 */
function fbAllocStateFresh(key: string): FfAllocState {
  const st = ffAllocStateOf(fbAllocLedger.get(key));
  const last = st.picks.reduce((m, x) => (x.at > m ? x.at : m), 0);
  if (last && Date.now() - last > FB_ALLOC_TTL_MS) {
    fbAllocLedger.delete(key);
    return { picks: [] };
  }
  return st;
}

/** A5 接线用：分配面板里的 playerMsg 要走真实玩家档案（world 只有 byId，没有 players Map）。 */
const fbPlayerOf = (id: string): PlayerRecord | null => world.byId(String(id)) ?? null;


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


wss.on('connection', (ws, req) => {
  const ctx: Ctx = {
    ws, connId: nextConnId++, accountId: '', player: null, bagsAnswered: new Set(),
    peer: String(req.socket.remoteAddress ?? ''),
    // r320：monsters/drops 不再每连接一份 —— 由 scene 提供（见 joinScene）。这里占位为空表，
    // 真正生效前 joinScene 一定会先调一次（enterMapAt / enterRole 都走它）。
    monsters: new Map(),
    drops: new Map<string, SceneDrop>(),
    px: 50, py: 29, hp: 100, mp: 100, maxHp: 100,
    playerTimer: null,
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
      record('s2c', msgId, uuid, code, payload, body);
      this.log(`-> push S2C_${msgId} ${respName(msgId) ?? reqName(msgId) ?? '??'} code=${code} uuid=${uuid} bytes=${payload.length}`);
      ws.send(buildS2C(msgId, uuid, code, payload));
    },
    ack(msgId: number, uuid = 0) {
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
    record('c2s', f.msgId, f.uuid, null, f.payload, data);
    // heartbeats are noisy: log them compactly
    if (f.msgId !== 5) {
      ctx.log(`<- C2S_${f.msgId} ${reqName(f.msgId) ?? '??'} uuid=${f.uuid} bytes=${f.payload.length}`,
        data ? JSON.stringify(data) : '');
    }

    ctx.lastMsgId = f.msgId;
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
    const h = handlers[f.msgId];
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
    // r320：离开场景（引用计数 -1；场景无人时停 AI 并销毁，拍板 1）
    leaveScene(ctx);
    ctx.log('CLOSE');
  });
  ws.on('error', (e) => ctx.log('ERR', e.message));
});


/**
 * 副本通关结算（m1001 等野外图不触发）。
 *
 * 触发条件：当前地图是副本（MapConfig 里 f 开头），且场上没有活着的怪。
 * 奖励表在 `server/data/fuben.json`（官方 FubenConfig 的 `reward`/`clearanceReward`
 * 指向服务端私有掉落表 `nuyanliegu_js_0`，客户端配置里没有）。
 * 结算走 `S2C_202 LootAllocationList`：客户端 `FubenManager` 收到后
 * `items.length>0` 就弹「恭喜获得」面板，否则弹 `FubenNotRewardDlg`/`FubenRewardDlg`。
 */
/** 189：把存档玩家转成 lookup.ts 需要的行，并带上真实在线标记（liveCtxs 里存在连接即在线）。 */
function lookupRows(): LookupPlayer[] {
  const online = new Set<string>();
  for (const c of liveCtxs) { const id = String(c.player?.id ?? ''); if (id) online.add(id); }
  return world.allPlayers().map((p) => ({
    ...(p as unknown as Record<string, unknown>),
    isOnLine: online.has(String(p.id)) ? 1 : 0,
  }) as unknown as LookupPlayer);
}

/** 189：玩家级副本领取账本（324 首杀 + 325/339 亲交）。老档没有该字段 → 惰性建空对象。 */
function claimStateOf(p: PlayerRecord): {
  claimed?: Record<string, true>;
  qingjiao?: Record<string, { count: number; done: boolean }>;
} {
  if (!p.fubenClaim) p.fubenClaim = {};
  return p.fubenClaim;
}

/** 189：把 fc* 得到的 {tempId,count} 行真正入库。口径与 grantReward 一致：
 *  I 前缀 / 装备 → addItemToBag（自动推 S2C_10 增量，I 还带 S2C_33 获得提示）；
 *  10010 → 经验；10011/10002 → 钱；10003 → 金；其余数字 id 跳过（10009 之类是伪 id，塞进背包会变砖）。 */
function grantDropRows(ctx: Ctx, rows: Array<{ tempId: string; count: number }>): void {
  const p = ctx.player;
  if (!p) return;
  let touched = false;
  for (const row of rows) {
    const tempId = String(row.tempId ?? '');
    const count = Math.max(1, Math.floor(Number(row.count) || 0));
    if (!tempId) continue;
    if (addItemToBag(ctx, tempId, count)) continue;
    if (tempId === '10010') p.exp += count;
    else if (tempId === '10011' || tempId === '10002') { p.money += count; touched = true; }
    else if (tempId === '10003' || tempId === '10004') { p.gold += count; touched = true; }
  }
  // 第 228 轮：原实现改完钱袋不推送（调用方 324/325/339 只回 ack），首杀/亲交领到 `10002,100` 时 HUD 不动。
  if (touched) pushWalletAll(ctx, p);
}

/** 本地已配置的副本 id 列表（server/data/fuben.json 的键） */
function fubenIds(): string[] {
  try {
    const raw = JSON.parse(readFileSync(new URL('../data/fuben.json', import.meta.url).pathname, 'utf8'));
    return Object.keys(raw ?? {});
  } catch {
    return [];
  }
}

/** 房间状态推送用的 msgId：OLD 表是 S2C_303，HOT 表（TeamFuben 家族）是 S2C_703。
 * 客户端两套监听不同（TeamFubenManager 只听 703），所以不能混发。 */
function roomPushId(): number {
  return isHot() ? 703 : 303;
}

/** 某个玩家 id 当前在线的所有连接（同一账号可能多开，全部要通知） */
/** r321 Stage 1：同场景在线连接，改走四层 sceneKeyFor（修复 fmj* 跨房串人与 T_f* 不互通）。 */
function scenePeersOf(ctx: Ctx): Ctx[] {
  const key = sceneKeyFor(ctx);
  return [...liveCtxs].filter((c) => !!c.player && sceneKeyFor(c) === key);
}

/** 视野载荷的上下文参数：楼层/队长/挑战标记来自房间态，击杀数取自场景共享怪表。 */
function copyViewOptsOf(ctx: Ctx): CopyViewOpts {
  const room = ctx.roomId ? getRoom(ctx.roomId) : null;
  const mapId = String(ctx.player?.mapId ?? '');
  const bossSet = new Set(fubenRowOf(mapId)?.boss ?? []);
  const dead = [...ctx.monsters.values()].filter((m) => m.dead);
  return {
    floor: Number(room?.ceng ?? 0) || 0,
    leaderId: String(room?.leaderId ?? ctx.player?.id ?? ''),
    isChallenge: Number(room?.isChallenge ?? 0) || 0,
    bossKill: dead.filter((m) => (bossSet.size ? bossSet.has(String(m.tId ?? '')) : /^Bs/.test(String(m.tId ?? '')))).length,
    monsterKill: dead.length,
  };
}

function copyViewPayloadFor(ctx: Ctx): CopyViewBody {
  return copyViewBody(ctx as unknown as ScenePeer, scenePeersOf(ctx) as unknown as ScenePeer[], copyViewOptsOf(ctx));
}

/** 副本图判定：普通副本（f1001）或大秘境（fmj1001，MapConfig.special=8）。
 * 注意 maps.isDungeonMap 只认 /^f\d+/，fmj 前缀的秘境图不在其中。 */
function isCopyMap(mapId: string): boolean {
  const id = String(mapId ?? '');
  return isDungeonMap(id) || isBigMiJingMap(id);
}

/** 按四层场景键扇出副本视野：普通图推 S2C_320，大秘境推 S2C_789，团本推 S2C_330。 */
function broadcastCopyViewAt(mapId: string, roomId: string, playerId = '', guildId = ''): void {
  const isTeam = fwIsTeamMap(mapId);
  if (!isCopyMap(mapId) && !isTeam) return;
  const rid = String(roomId ?? '').trim();
  if (!rid && !playerId) return;
  const key = sceneTierOf(mapId, rid, playerId, guildId).key;
  const peers = [...liveCtxs].filter((c) => !!c.player && sceneKeyFor(c) === key);
  if (!peers.length) return;
  if (isTeam) {
    const leaderId = String(getRoom(rid)?.leaderId ?? peers[0].player?.id ?? '');
    for (const c of peers) c.push(330, teamFubenBody(c as unknown as ScenePeer, peers as unknown as ScenePeer[], leaderId), 0, 0);
    peers[0].log("COPY VIEW SYNC 330 map=" + mapId + " peers=" + peers.length);
    return;
  }
  const msgId = isBigMiJingMap(mapId) ? 789 : 320;
  for (const c of peers) c.push(msgId, copyViewBody(c as unknown as ScenePeer, peers as unknown as ScenePeer[], copyViewOptsOf(c)), 0, 0);
  peers[0].log("COPY VIEW SYNC " + msgId + " map=" + mapId + " peers=" + peers.length);
}

function broadcastCopyView(trigger: Ctx): void {
  const p = trigger.player;
  if (!p) return;
  broadcastCopyViewAt(String(p.mapId ?? ''), String(trigger.roomId ?? ''), String(p.id ?? ''), String(p.guild?.id ?? ''));
}

/** 年兽/特殊副本倒计时族（752/1417/1496/1642/1786/1822/1843）：载荷同构，只是 msgId 不同。 */
function replyNianShou(ctx: Ctx, msgId: number, uuid: number): void {
  const mapId = String(ctx.player?.mapId ?? '');
  const body = nianShouBody(mapId);
  // 第 184 轮：七个年兽/特殊副本号共用同一 body，但必须写字面量发送点，
  // 否则覆盖率门禁看不到（变量 msgId 不计入 s2cSent）。
  switch (msgId) {
    case 752: ctx.send(752, body, 0, uuid); break;
    case 1417: ctx.send(1417, body, 0, uuid); break;
    case 1496: ctx.send(1496, body, 0, uuid); break;
    case 1642: ctx.send(1642, body, 0, uuid); break;
    case 1786: ctx.send(1786, body, 0, uuid); break;
    case 1822: ctx.send(1822, body, 0, uuid); break;
    case 1843: ctx.send(1843, body, 0, uuid); break;
    default: ctx.send(msgId, body, 0, uuid); break;
  }
  // 第 189 轮 Batch-A7：1796 副本结束时间（客户端 Number(str) - 1e3*svrSec，str 必须 13 位毫秒）。
  // nianShouBody.closeTime 是「剩余秒数」，这里换算成绝对毫秒；取不到正数就不发（不编倒计时）。
  if (isHot()) {
    const closeSec = Number((body as { closeTime?: unknown }).closeTime ?? 0);
    if (Number.isFinite(closeSec) && closeSec > 0) {
      const end = a7FubenEndTimePayload(Date.now() + closeSec * 1000);
      if (end.ok) ctx.push(1796, end.body, 0, 0);
      else ctx.log('A7 1796 skip map=' + mapId + ' ' + end.reason);
    } else ctx.log('A7 1796 skip map=' + mapId + ' no-close-time');
  }
  ctx.log("NIANSHOU " + msgId + " map=" + mapId);
}

/** 同一个战场场景里的其它连接（AOI 广播用；不含触发者自己）。 */
function bfScenePeers(mapId: string, except?: Ctx): Ctx[] {
  const key = String(mapId ?? "");
  const out: Ctx[] = [];
  for (const c of liveCtxs) {
    if (c === except) continue;
    const p = c.player;
    if (!p) continue;
    if (bfSceneKeyOf(p) !== key) continue;
    out.push(c);
  }
  return out;
}

/** 跨服展示用 ViewPlayer：serverId 统一成 sN（playerview.playerMsgOf 给的是裸 '1'，
 * 而客户端多处写 serverId.match(/s?(\d+)/) 的形态判断，幻境战场与公会战统一走 sN）。 */
function hjViewPlayer(p: PlayerRecord) {
  const v = viewPlayerOf(p);
  const raw = String(v.playerMsg?.serverId ?? '1').replace(/^s/, '');
  return { ...v, playerMsg: { ...v.playerMsg, serverId: 's' + raw } };
}

/** 幻境战场队伍载荷（S2C_2099 MzTeam）：playerInfo 按队伍顺序取在线成员的 ViewPlayer，
 * leaderId 恒为队首，time 是本场剩余秒数（客户端 showTeam 直接 setTeamPlayer(e.playerInfo)），mzId = 战场 mapId。 */
function hjTeamBody(mapId: string, self: PlayerRecord | null | undefined): Record<string, unknown> {
  const team = hjTeamOf(mapId);
  const info: unknown[] = [];
  for (const id of team) {
    const c = ctxsOfPlayer(id)[0];
    if (c && c.player) info.push(hjViewPlayer(c.player));
  }
  if (!info.length && self) info.push(hjViewPlayer(self));
  return {
    playerInfo: info,
    leaderId: String(team[0] ?? (self ? self.id : '')),
    time: String(hjSceneLeft(mapId)),
    mzId: mapId,
  };
}

/** 幻境战场采集钩子（C2S_13/14 写入新坐标后调用）：走到宝箱/矿石节点 2 格内即采集（每节点 60 秒冷却），
 * 命中则推进当日任务进度并补推 2092（单条任务，客户端 updateTaskData 按 id 覆盖）、
 * 2102（能量）、2100（节点刷新，MapShowDlg 的采集物消失/倒计时重来）。 */
function hjHarvestTick(ctx: Ctx, reqMapId = ''): void {
  const p = ctx.player;
  if (!p) return;
  // 场景图以「请求里的 mapId」为准（C2S_13/14 的载荷带 mapId），其次取登记的场景标记；
  // 不用 p.mapId：客户端在幻境战场里走动时服务端并未做真实换图（fhjzc* 不在 MapConfig）。
  const mapId = hjIsSceneMap(reqMapId) ? reqMapId : hjPlayerMap(p);
  if (!hjIsSceneMap(mapId)) return;
  const hs = hjHarvest(p, Date.now(), mapId);
  if (!hs.ok) return;
  const one = hjTaskOnePayload(p, String(hs.taskId ?? ''));
  for (const c of ctxsOfPlayer(p.id)) {
    if (one) c.push(2092, one, 0, 0);
    c.push(2102, hjPowerPayload(p), 0, 0);
  }
  for (const c of [...liveCtxs]) {
    if (c === ctx || !c.player || hjPlayerMap(c.player) !== mapId) continue;
    c.push(2100, hjPosPayload(mapId), 0, 0);
  }
  ctx.log('HJZC harvest ' + p.name + ' ' + String(hs.tid) + ' ' + String(hs.cond) + '=' + String(hs.count));
}

function ctxsOfPlayer(playerId: string): Ctx[] {
  const pid = String(playerId ?? '');
  if (!pid) return [];
  return [...liveCtxs].filter((c) => String(c.player?.id ?? '') === pid);
}

/** 第 129 轮：外观状态变更后按 type 推 S2C_524 WaiGuans（客户端 waiGuanChange 是整桶替换）。 */
function pushWaiGuan(p: PlayerRecord, type: number): void {
  if (!WG_TYPES.includes(type)) return;
  const body = wgPayload(p, type);
  for (const c of ctxsOfPlayer(p.id)) c.send(524, body, 0, 0);
  // 第 189 轮：524 只刷新自己面板；别人眼里的模型要 S2C_34 PlayerStyle 扇出（武器/宠物 id 已按真表校验）。
  if (p.mapId) {
    const b34 = wvPlayerStyle(p);
    for (const q of mpTargetsOf(p.id)) q.send(34, b34, 0, 0);
  }
}

/** 客户端 PlotMainUI.showFightDialogue2 只认这三条（其它 PoltConstantData 行由客户端本地 showFightDialogue 渲染，
 *  服务端推了也会被 switch 静默丢弃）⇒ 血线只推这三条，避免往链路上灌无效帧。 */
const PLOT_CLIENT_DIALOGUES = new Set(['10009', '10010', '10011']);

/** 剧情结束回落的出生图（m1001 = 新手术士森林，MapConfig 有官方 inPoints 落点）。 */
const PLOT_HOME_MAP = 'm1001';

/** 第 260 轮：剧情战斗血线对白。prev = 上次推到的血线（1=满血），cur = 本次实时血量比。
 *  用严格不等式（cur <= blood < prev）保证「同一血线只推一次」，不需要额外的去重表。 */
function plotPushOnHp(ctx: Ctx, p: PlayerRecord, cur: number): void {
  const prev = Number(ctx.plotRate ?? 1);
  const rate = Math.max(0, Math.min(1, Number.isFinite(cur) ? cur : 1));
  if (!(rate < prev)) return;
  const ids = plotCrossed(prev, rate).filter((id) => PLOT_CLIENT_DIALOGUES.has(id));
  ctx.plotRate = rate;
  // 1395 只有热更表有 resp 类型（proto/hot/gamepb.proto），旧表 encodePush 会抛错再被吞。
  //   台账照常推进（血线语义与表无关），只是旧表不下发无效帧。
  if (!isHot()) {
    if (ids.length) ctx.log('PLOT 1395 skip(old proto) ids=' + ids.join(',') + ' hpRate=' + rate.toFixed(3));
    return;
  }
  for (const id of ids) {
    ctx.push(1395, { str: id }, 0, 0);
    ctx.log('PLOT 1395 ' + id + ' hpRate=' + rate.toFixed(3) + ' map=' + String(p.mapId ?? ''));
  }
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

/** 申请列表红点：S2C_713 ApplyRoom 的 playerInfo 非空 → 客户端亮 fubenApply 红点 */
function pushApplyList(room: RoomState): void {
  const body = { playerInfo: applicantsOf(room) };
  for (const c of ctxsOfPlayer(room.leaderId)) c.push(713, body, 0, 0);
}

/** 把一次房间状态变更扇出给同房间的所有在线连接（外加触发者，例如还没入队的申请人）。
 * 每个连接拿到的载荷是「按自己算的」——myApplyStatus 只有申请者本人是 1。 */
function broadcastRoom(room: RoomState, trigger?: Ctx): void {
  const peers = roomPeers(liveCtxs, room.roomId, trigger ? [trigger] : []);
  // 房态推送号：大秘境/普通副本房（782 建的）写死 303，其余按协议表选（HOT 703 / OLD 303）
  const msgId = room.pushId ?? roomPushId();
  for (const c of peers) c.push(msgId, roomPayload(room, String(c.player?.id ?? '')), 0, 0);
  trigger?.log(`ROOM SYNC ${room.roomId} -> ${peers.length} peer(s) via S2C_${msgId}`);
}

function sendRoomList(ctx: Ctx, uuid: number, mapId: string): void {
  const list = allRooms()
    .filter((r) => !mapId || r.mapId === mapId)
    .map((r) => roomPayload(r));
  // 301 与 701 共用 RoomList 结构，按调用方 msgId 字面量回（第 184 轮门禁字面量化）。
  const body = { mapId, room: list };
  const msgId = ctx.lastMsgId === 701 ? 701 : 301;
  if (msgId === 701) ctx.send(701, body, 0, uuid);
  else ctx.send(301, body, 0, uuid);
  ctx.log(`ROOM LIST ${msgId} map=${mapId || '*'} n=${list.length}`);
}

function fubenRewards(mapId: string): { exp: number; money: number; rewards: { tId: string; count: number }[] } {
  try {
    const raw = JSON.parse(readFileSync(new URL('../data/fuben.json', import.meta.url).pathname, 'utf8'));
    const row = raw?.[mapId];
    if (row) return { exp: Number(row.exp ?? 0), money: Number(row.money ?? 0), rewards: Array.isArray(row.rewards) ? row.rewards : [] };
  } catch { /* 表缺失时走兜底 */ }
  return { exp: 50, money: 200, rewards: [{ tId: 'I0050001', count: 3 }] };
}

/** 第209轮：把回归任务新增可领行推 1342（客户端 updateTask 只按 id 替换）。 */
function pushHgReady(ctx: Ctx, ids: string[], now: number): void {
  const p = ctx.player;
  if (!p || !isHot() || !ids.length) return;
  for (const id of ids) {
    const row = hgRowOf(id);
    if (row) ctx.push(1342, hgRowBody(p, row, now), 0, 0);
  }
}

function maybeFubenClear(ctx: Ctx): void {
  const p = ctx.player;
  if (!p) return;
  const mapId = String(p.mapId ?? '');
  const teamMap = fwIsTeamMap(mapId);
  // 第 140 轮：大秘境（isBigMiJingMap）也走同一套通关结算；r321 Stage 2 纳入团本（fwIsTeamMap）。
  if (!isCopyMap(mapId) && !isActFuBen(mapId) && !teamMap) return;
  const sc = ctx.scene;
  const mons = sc ? sc.monsters : ctx.monsters;
  for (const m of mons.values()) if (!m.dead) return;

  // r321 Stage 2：同场景全员独立结算（sc.clearedBy 严格幂等防重复领取，掉线队友不卡死其余人）。
  const peers = sc ? ([...liveCtxs].filter((q) => !!q.player && q.scene === sc)) : [ctx];
  const fubenCfg = fubenRowOf(mapId);
  let settledAny = false;

  for (const qc of peers) {
    const qp = qc.player;
    if (!qp || String(qp.mapId ?? '') !== mapId) continue;
    const pid = String(qp.id);
    if (qc.fubenCleared || (sc && sc.clearedBy.has(pid))) continue;

    qc.fubenCleared = true;
    if (sc) sc.clearedBy.add(pid);
    settledAny = true;

    // 第269轮：副本通关次数台账（任务条件 F_CopyMapSucc 的真实数据源，按 mapId 计数）。
    if (!qp.fubenClears) qp.fubenClears = {};
    qp.fubenClears[mapId] = (qp.fubenClears[mapId] ?? 0) + 1;
    // 第208轮：半周年 F_CopyMapSucc 台账（真实首通），新可领任务补推 1889。
    for (const rid of hytOnCopy(qp)) {
      const body = hytRow(qp, rid);
      if (body && isHot()) qc.push(1889, body, 0, 0);
    }
    // 第209轮：回归活动 F_CopyMapSuccType / F_CopyMapSucc（mainType 2=英雄副本、4=大秘境）。
    pushHgReady(qc, hgOnCopy(qp, mapId, fubenCfg?.mainType ?? 0, Date.now()), Date.now());

    if (teamMap) {
      const day = fwDay();
      const st = (qp.fubenSettle ??= {});
      const fresh = String(st[mapId] ?? '') !== day;
      const items: Record<string, unknown>[] = [];
      const granted: string[] = [];
      if (fresh) {
        for (const it of fwRewardItems(mapId)) {
          if (grantFwItem(qc, it.tempId, it.count)) {
            granted.push(it.tempId + 'x' + it.count);
            items.push({ tempId: it.tempId, count: it.count, uuid: `fb-${mapId}-${it.tempId}`, isBind: 1, itemLv: 1 });
          }
        }
        st[mapId] = day;
      }
      refreshStateTasks(qc, 'fuben-clear');
      qc.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
      const settle = fwSettlePayload(mapId, isHot(), fresh);
      qc.send(318, settle, 0, 0);
      qc.log(`TEAM FUBEN CLEAR ${mapId} fresh=${fresh ? 1 : 0} items=${granted.join(',')} clears=${qp.fubenClears[mapId]}`);
      if (isHot()) {
        const cs = fpCopyMapSettle(mapId, true);
        if (cs.ok && cs.body) qc.push(728, cs.body, 0, 0);
      }
      continue;
    }

    const bigMj = isBigMiJingMap(mapId);
    const enterAt = qc.fubenEnterAt || ctx.fubenEnterAt || 0;
    const clearSecs = enterAt ? Math.round((Date.now() - enterAt) / 1000) : 0;
    const ceng = Number(qc.dmjCeng ?? ctx.dmjCeng ?? 1) || 1;
    // 大秘境：层数取自进图时记的 dmjCeng（房间 ceng 或单人 1），击杀数落成成就进度
    if (bigMj) dmjAddClear(qp, mapId, ceng, clearSecs, 0);
    const cfg = fubenRewards(mapId);
    const items: Record<string, unknown>[] = [];

    const r = applyExp(qp, cfg.exp);
    qp.money += cfg.money;
    qc.send(11, {
      id: qp.id,
      attrs: attrsOf(r, { money: qp.money, gold: qp.gold, equipLv: equipLvOf(qp), stren: strenBonus(qp.strengLvs) }),
    }, 0, 0);
    if (r.leveled) { qc.maxHp = r.maxHp; qc.hp = r.maxHp; }

    for (const rw of cfg.rewards) {
      if (!addItemToBag(qc, rw.tId, rw.count)) continue;
      items.push({ tempId: rw.tId, count: rw.count, uuid: `fb-${mapId}-${rw.tId}`, isBind: 1, itemLv: 1 });
    }
    items.push({ tempId: '10001', count: cfg.money, uuid: `fb-money-${Date.now()}`, isBind: 1, itemLv: 1 });

    qc.log(`FUBEN CLEAR ${mapId} exp=${cfg.exp} money=${cfg.money} items=${cfg.rewards.map((x) => `${x.tId}x${x.count}`).join(',')} time=${clearSecs}s clears=${qp.fubenClears[mapId]}`);
    // 第269轮：通关后立刻刷一次 state 类任务（F_CopyMapSucc 这类进度要即时可见）。
    refreshStateTasks(qc, 'fuben-clear');
    qc.send(202, { items, type: 1, curIndex: 0, monsterId: '', msg: [], playerMsg: [] }, 0, 0);
    // 第 189 轮 Batch-A5：通关后的 213 分配汇总（AllocationRewardsResp）——无赢家时构造器返回 no-data，整帧不发。
    {
      const av = fpAllocView(fbAllocStateFresh(fbAllocBattleKey(qc, qp)), mapId, fbPlayerOf);
      const rw = fpAllocationRewards(av, fbPlayerOf, isHot());
      if (rw.ok && rw.body) {
        qc.push(213, rw.body, 0, 0);
        qc.log("FUBEN ALLOC 213 " + mapId + " rows=" + av.items.length + " winner=" + av.items.filter((x) => x.winner.value !== "").length);
      }
    }
    // 第 189 轮 Batch-A7：952 幻境通关结算（(type,ceng) 必须命中 HuanjingPassRewardData 真实行，否则客户端 previewList 崩）
    if (isHot()) {
      const hceng = Number(qc.hjCeng ?? 0) >= 1 ? Number(qc.hjCeng) : hjFloorOf(mapId);
      const hrow = hjRows().find((x) => x.mapId === mapId && x.ceng === hceng) ?? null;
      const st952 = a7HjSettleRowPayload(hrow, true, false);
      if (st952.ok) qc.push(952, st952.body, 0, 0);
      else qc.log('A7 952 skip map=' + mapId + ' ceng=' + hceng + ' ' + st952.reason);
    }
    // 第 140 轮：大秘境结算三连 —— 800 通关信息（MjPassInfo）/ 799 奖励待领（HeroDWLootList）/
    // 806 击杀进度末帧（取场景级 dmjKills）。客户端 FubenMJPassInfoDlg、FubenReward1Dlg 分别监听 800/799。
    if (bigMj) {
      const kills = sc?.dmjKills ?? qc.dmjKills ?? { boss: 0, mob: 0 };
      qc.push(800, dmjPassPayload(qp, { mapId, ceng, timeMs: clearSecs * 1000, deaths: 0, isChallenge: 0 }), 0, 0);
      qc.push(799, dmjLootPayload(qp, cfg.rewards), 0, 0);
      qc.push(806, dmjKillPayload(kills.boss, kills.mob), 0, 0);
      qc.log('DAMIJING CLEAR ' + mapId + ' ceng=' + ceng + ' kills=' + kills.boss + '/' + kills.mob + ' time=' + clearSecs + 's');
    }
  }
  if (settledAny) world.save();
}
