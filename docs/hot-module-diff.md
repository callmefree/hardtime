# 热更包模块级 diff（静态分析）

> 生成命令：`python3 tools/extract_modules.py --input backups/cache-20261114-after/update_res/assets/script/index.js --outdir client-hot --diff client-js/_index.json --report docs/hot-module-diff.md`
> 结论性质：**纯静态拆分与集合比对**。未运行客户端、未联网、未改动任何官方文件；「热更包是否真被客户端加载」属第 3 项，需真机验证。

## 1. 两份 bundle 的身份

| 项 | APK 内（旧逆向对象） | 热更包 1.0.482（新） |
|---|---|---|
| 源文件 | `/workspace/hardtime/input/script-index.js` | `/workspace/hardtime/backups/cache-20261114-after/update_res/assets/script/index.js` |
| 字节数 | 3,346,243 | 9,827,756 |
| 具名模块 | 591 | 1423 |
| System.register 总数 | ? | 1424 |
| 匿名尾部注册 | ? | 1 |
| reqProtoMap.set | 226 | 727 |
| respProtoMap.set | 303 | 1064 |

## 2. 模块级 diff 总览

| 类别 | 数量 | 含义 |
|---|---|---|
| 新增 added | 858 | 热更包有、APK 无（新系统/新 UI/新第三方库） |
| 删除 removed | 26 | APK 有、热更包无（已下线或改名） |
| 共有 common | 565 | 两版同名模块 |
| 　└ 内容变化 changed | 458 | 同名但正文 sha 不同 |
| 　└ 完全相同 identical | 107 | 同名且正文逐字节一致 |

新增模块正文合计 4,404,592 字符；变化模块平均字符增量 +4,468。

## 3. 删除的模块（APK 有、热更包无）

| 模块 | APK 字符数 |
|---|---|
| `AreaSkillEff.ts` | 579 |
| `AuctionItemCell.ts` | 2,841 |
| `NoPlayDlg.ts` | 739 |
| `RealNameDlg.ts` | 1,839 |
| `RealNameTipsDlg.ts` | 687 |
| `SkillMapLineEffect.ts` | 1,496 |
| `baoKuDlg.ts` | 9,214 |
| `g.dc.config.ts` | 1,591 |
| `g.dc.data.back.ts` | 406 |
| `g.dc.data.count.ts` | 645 |
| `g.dc.data.diff.key.ts` | 569 |
| `g.dc.data.diff.ts` | 1,053 |
| `g.dc.data.diff.type.ts` | 870 |
| `g.dc.data.node.ts` | 788 |
| `g.dc.manager.ts` | 3,358 |
| `g.dc.rect.ts` | 419 |
| `g.dc.run.classify.ts` | 2,167 |
| `g.dc.run.setup.ts` | 1,385 |
| `g.dc.run.sort.ts` | 3,079 |
| `g.dc.run.ts` | 4,724 |
| `g.dc.tool.ts` | 3,337 |
| `g.dc.type.ts` | 1,516 |
| `g.dc.unit.config.ts` | 671 |
| `g.dc.unit.sort.setup.ts` | 2,361 |
| `g.dc.unit.sort.ts` | 2,293 |
| `g.dc.unit.ts` | 6,866 |

> 其中 `g.dc.*` 一族（约 19 个）为旧的数据配置/分流模块，整体下线；`RealNameDlg*`、`AreaSkillEff`、`AuctionItemCell`、`SkillMapLineEffect`、`baoKuDlg`、`NoPlayDlg` 为散落的 UI/特效模块。

## 4. 内容变化的模块（同名 sha 不同，chars 旧→新）

| 模块 | 旧 | 新 | Δ |
|---|---|---|---|
| `AIManager.ts` | 10,589 | 11,377 | +788 |
| `ActManager.ts` | 803 | 3,450 | +2,647 |
| `ActionData.ts` | 667 | 707 | +40 |
| `AdManager.ts` | 3,298 | 8,779 | +5,481 |
| `ArenaBattleView.ts` | 12,963 | 13,637 | +674 |
| `ArenaBuyCountDlg.ts` | 2,706 | 3,077 | +371 |
| `ArenaDlg.ts` | 8,722 | 3,466 | -5,256 |
| `ArenaFightDlg.ts` | 4,927 | 5,757 | +830 |
| `ArenaManager.ts` | 2,765 | 2,988 | +223 |
| `ArenaPkManager.ts` | 7,090 | 11,025 | +3,935 |
| `ArenaRankRewardDlg.ts` | 6,180 | 6,165 | -15 |
| `ArenaResultDlg.ts` | 4,291 | 4,648 | +357 |
| `ArenaRiZhiDlg.ts` | 4,477 | 4,911 | +434 |
| `ArenaSignUpDlg.ts` | 3,201 | 11,242 | +8,041 |
| `ArrayUtils.ts` | 647 | 796 | +149 |
| `AttrDlg.ts` | 5,074 | 6,830 | +1,756 |
| `AttribItem.ts` | 1,754 | 1,823 | +69 |
| `AuctionBuyDlgUI.ts` | 3,603 | 3,503 | -100 |
| `AuctionBuyInfoItem.ts` | 2,822 | 3,388 | +566 |
| `AuctionBuyInfoView.ts` | 5,526 | 8,008 | +2,482 |
| `AuctionBuyItem.ts` | 2,867 | 3,495 | +628 |
| `AuctionBuyUnionItem.ts` | 4,869 | 4,819 | -50 |
| `AuctionDlgUI.ts` | 1,374 | 1,618 | +244 |
| `AuctionFilterDlgUI.ts` | 9,162 | 14,921 | +5,759 |
| `AuctionManager.ts` | 3,241 | 4,218 | +977 |
| `AuctionSellConfirmDlgUI.ts` | 4,686 | 4,819 | +133 |
| `AuctionSellDlgUI.ts` | 2,115 | 2,224 | +109 |
| `AuctionSellInfoItem.ts` | 2,348 | 2,431 | +83 |
| `AuctionSellItem.ts` | 1,393 | 1,488 | +95 |
| `AudioManager.ts` | 3,642 | 7,355 | +3,713 |
| `BZuanExchangeDlg.ts` | 2,538 | 4,267 | +1,729 |
| `BankDlg.ts` | 2,339 | 6,642 | +4,303 |
| `BaseDialog.ts` | 2,652 | 2,934 | +282 |
| `BaseView.ts` | 4,710 | 3,482 | -1,228 |
| `BianQiangDlg.ts` | 2,315 | 2,432 | +117 |
| `BianqiangGuideItem.ts` | 5,892 | 5,671 | -221 |
| `BlacksmithDlg.ts` | 4,102 | 7,791 | +3,689 |
| `BloodComp.ts` | 4,198 | 4,420 | +222 |
| `BonFireDlg.ts` | 4,439 | 7,347 | +2,908 |
| `BonFireSkillInfoDlgUI.ts` | 2,384 | 4,286 | +1,902 |
| `BonFireSkillItem.ts` | 1,309 | 1,585 | +276 |
| `BonFireUpdateDlgUI.ts` | 2,919 | 3,403 | +484 |
| `BonfireManager.ts` | 2,059 | 3,493 | +1,434 |
| `BossManager.ts` | 3,080 | 3,800 | +720 |
| `BuffDlg.ts` | 2,720 | 2,832 | +112 |
| `BuffEditView.ts` | 4,798 | 4,886 | +88 |
| `BuffItemComp.ts` | 1,776 | 1,788 | +12 |
| `BuffManager.ts` | 4,167 | 10,816 | +6,649 |
| `BuffSelfEffect.ts` | 3,728 | 3,486 | -242 |
| `BuffTips.ts` | 2,198 | 2,281 | +83 |
| `BugDlg.ts` | 3,299 | 3,476 | +177 |
| `CangManager.ts` | 7,273 | 9,620 | +2,347 |
| `CangPinICell.ts` | 3,059 | 3,539 | +480 |
| `CangPinJihuoDlg.ts` | 7,405 | 8,959 | +1,554 |
| `CangPinListView.ts` | 2,691 | 5,658 | +2,967 |
| `CangPinPreviewDlg.ts` | 2,903 | 2,972 | +69 |
| `CangPinShengJiDlg.ts` | 10,369 | 10,583 | +214 |
| `CangPinSuitView.ts` | 3,698 | 3,775 | +77 |
| `CangPinUpLvView.ts` | 4,288 | 8,340 | +4,052 |
| `CangPinView.ts` | 1,182 | 2,971 | +1,789 |
| `CangPingShouJiView.ts` | 4,107 | 3,596 | -511 |
| `CangkuDlg.ts` | 1,596 | 2,126 | +530 |
| `CdMask.ts` | 2,864 | 3,177 | +313 |
| `ChangeNameDlg.ts` | 2,062 | 2,150 | +88 |
| `ChargMask.ts` | 2,196 | 2,788 | +592 |
| `ChatDlg.ts` | 9,201 | 17,883 | +8,682 |
| `ChatItem.ts` | 3,875 | 5,914 | +2,039 |
| `ChatItem_M.ts` | 9,195 | 11,271 | +2,076 |
| `ChatManager.ts` | 7,978 | 14,203 | +6,225 |
| `ChenYiAttrItem.ts` | 1,980 | 2,232 | +252 |
| `ChenYiCell.ts` | 2,900 | 3,097 | +197 |
| `ChenYiDlg.ts` | 11,251 | 11,725 | +474 |
| `ChengHaoView.ts` | 12,088 | 14,715 | +2,627 |
| `ChenyiManager.ts` | 2,381 | 6,848 | +4,467 |
| `ChooseEquipDlg.ts` | 2,009 | 2,877 | +868 |
| `ChuanShuoPiFuDlg.ts` | 8,640 | 8,626 | -14 |
| `ChuanshuoPifuBoxDlg.ts` | 2,275 | 2,563 | +288 |
| `CmdUtils.ts` | 4,790 | 5,536 | +746 |
| `CollectDlg.ts` | 1,737 | 1,803 | +66 |
| `CommonPopDlg.ts` | 6,147 | 7,358 | +1,211 |
| `ConfigManager.ts` | 16,237 | 38,656 | +22,419 |
| `Const.ts` | 7,680 | 15,144 | +7,464 |
| `CreateRoleDlg.ts` | 9,004 | 13,517 | +4,513 |
| `DRewardDlg.ts` | 2,085 | 2,150 | +65 |
| `DaShiGuanDlg.ts` | 2,112 | 2,554 | +442 |
| `DaShiGuanUpLvDlg.ts` | 6,412 | 13,023 | +6,611 |
| `DataItemLayout.ts` | 36,787 | 36,879 | +92 |
| `DateUtils.ts` | 3,674 | 7,044 | +3,370 |
| `DecomposeDlg.ts` | 6,598 | 7,327 | +729 |
| `DecomposeGoodsPreDlg.ts` | 1,778 | 3,035 | +1,257 |
| `DialogConst.ts` | 8,536 | 30,739 | +22,203 |
| `DianJinDlg.ts` | 3,497 | 9,829 | +6,332 |
| `DownLoadManager.ts` | 3,799 | 5,036 | +1,237 |
| `DragBase.ts` | 2,306 | 2,323 | +17 |
| `DragCell.ts` | 4,328 | 4,361 | +33 |
| `DressComponent.ts` | 3,774 | 3,860 | +86 |
| `EffectComponent.ts` | 2,067 | 2,127 | +60 |
| `EffectConst.ts` | 775 | 1,036 | +261 |
| `EffectSpineComponent.ts` | 923 | 969 | +46 |
| `EquipTips.ts` | 2,843 | 3,977 | +1,134 |
| `EquipTipsBodyBigView.ts` | 18,697 | 28,254 | +9,557 |
| `EquipTipsBodyView.ts` | 21,779 | 31,172 | +9,393 |
| `EquipUpgradeDlg.ts` | 16,458 | 33,059 | +16,601 |
| `EquipUpgradeView.ts` | 17,912 | 27,131 | +9,219 |
| `EventCenter.ts` | 9,212 | 18,619 | +9,407 |
| `EventProxy.ts` | 1,057 | 1,351 | +294 |
| `ExchangeGiftCodeDlg.ts` | 1,457 | 1,540 | +83 |
| `FishActiveView.ts` | 9,225 | 9,353 | +128 |
| `FishRankDlg.ts` | 4,788 | 5,011 | +223 |
| `FishShopDlg.ts` | 3,566 | 3,684 | +118 |
| `FloatingBtn.ts` | 3,842 | 4,449 | +607 |
| `FloatingNode.ts` | 3,403 | 3,823 | +420 |
| `FloatingView.ts` | 3,242 | 3,334 | +92 |
| `FlutTextComp.ts` | 4,476 | 5,311 | +835 |
| `FriendItem.ts` | 4,420 | 4,686 | +266 |
| `FriendView.ts` | 5,120 | 5,371 | +251 |
| `FriendsDlgUI.ts` | 1,550 | 2,044 | +494 |
| `FubenApplyDlg.ts` | 5,543 | 6,397 | +854 |
| `FubenBossTreasureDlg.ts` | 3,566 | 3,661 | +95 |
| `FubenCreateRoom2Dlg.ts` | 3,825 | 8,054 | +4,229 |
| `FubenCreateRoomDlg.ts` | 3,574 | 3,687 | +113 |
| `FubenDropsDlg.ts` | 6,143 | 6,489 | +346 |
| `FubenEnterDlg.ts` | 3,410 | 4,000 | +590 |
| `FubenHuobanItem.ts` | 3,635 | 9,403 | +5,768 |
| `FubenHuobanView.ts` | 1,819 | 3,145 | +1,326 |
| `FubenMJContrastDlg.ts` | 1,457 | 1,691 | +234 |
| `FubenMJTQDlg.ts` | 410 | 573 | +163 |
| `FubenManager.ts` | 5,270 | 10,492 | +5,222 |
| `FubenMatchDlg.ts` | 4,434 | 4,783 | +349 |
| `FubenMeetingView.ts` | 15,829 | 31,290 | +15,461 |
| `FubenQingJiaoDlg.ts` | 3,002 | 3,002 | +0 |
| `FubenReward1Dlg.ts` | 13,363 | 15,494 | +2,131 |
| `FubenReward2Dlg.ts` | 2,384 | 3,095 | +711 |
| `FubenReward3Dlg.ts` | 3,330 | 4,449 | +1,119 |
| `FubenReward4Dlg.ts` | 3,490 | 3,705 | +215 |
| `FubenReward5Dlg.ts` | 3,193 | 3,255 | +62 |
| `FubenRewardDlg.ts` | 15,618 | 22,983 | +7,365 |
| `FubenRoomDlg.ts` | 11,403 | 18,463 | +7,060 |
| `FubenRoomListItem.ts` | 3,048 | 8,943 | +5,895 |
| `FubenView.ts` | 9,436 | 20,310 | +10,874 |
| `GameUtils.ts` | 7,455 | 13,437 | +5,982 |
| `GlobalConfig.ts` | 1,316 | 1,736 | +420 |
| `GlobalData.ts` | 837 | 1,106 | +269 |
| `GmDlg.ts` | 3,173 | 4,441 | +1,268 |
| `GuangGaoFuLiView.ts` | 3,469 | 5,152 | +1,683 |
| `GuiNaActiveView.ts` | 9,678 | 9,780 | +102 |
| `GuiNaRankDlg.ts` | 2,338 | 2,387 | +49 |
| `GuideManager.ts` | 5,976 | 10,059 | +4,083 |
| `GuideView.ts` | 13,331 | 19,321 | +5,990 |
| `GuildApplyListDlg.ts` | 5,549 | 5,524 | -25 |
| `GuildBossDlg.ts` | 8,038 | 17,044 | +9,006 |
| `GuildBossHarmDlg.ts` | 3,469 | 3,549 | +80 |
| `GuildCangKuView.ts` | 4,101 | 7,168 | +3,067 |
| `GuildCreateDlg.ts` | 3,229 | 3,632 | +403 |
| `GuildDlg.ts` | 2,591 | 3,221 | +630 |
| `GuildDongTaiDlg.ts` | 3,881 | 4,053 | +172 |
| `GuildEquipDlg.ts` | 6,154 | 6,442 | +288 |
| `GuildInfoView.ts` | 11,268 | 16,625 | +5,357 |
| `GuildInviteListDlg.ts` | 2,129 | 2,148 | +19 |
| `GuildJuanXianUI.ts` | 6,400 | 6,784 | +384 |
| `GuildListView.ts` | 6,304 | 6,618 | +314 |
| `GuildManager.ts` | 4,082 | 21,908 | +17,826 |
| `GuildOtherInfoDlg.ts` | 4,147 | 4,194 | +47 |
| `GuildRoleDlg.ts` | 2,141 | 2,226 | +85 |
| `GuildSkillsViewUI.ts` | 6,920 | 9,508 | +2,588 |
| `GuildUpLvUI.ts` | 5,354 | 5,373 | +19 |
| `GuildZhaoJiUI.ts` | 4,754 | 4,869 | +115 |
| `HeadMonster.ts` | 6,897 | 8,528 | +1,631 |
| `HeadNpc.ts` | 2,303 | 2,858 | +555 |
| `HeadPlayer.ts` | 9,515 | 23,063 | +13,548 |
| `HofDlg.ts` | 7,884 | 10,544 | +2,660 |
| `HofManager.ts` | 5,191 | 7,689 | +2,498 |
| `HofTipsDlg.ts` | 2,247 | 2,471 | +224 |
| `HomeEnterDlg.ts` | 4,392 | 7,900 | +3,508 |
| `HotUpdate.ts` | 4,163 | 4,193 | +30 |
| `HotUpdateView.ts` | 5,807 | 5,993 | +186 |
| `HtmlUtils.ts` | 1,280 | 1,656 | +376 |
| `HttpUtils.ts` | 1,945 | 3,003 | +1,058 |
| `HuanCollectRewardDlg.ts` | 2,500 | 2,564 | +64 |
| `HuanhuaDlg.ts` | 9,667 | 2,976 | -6,691 |
| `HuanhuaEquip.ts` | 6,806 | 8,119 | +1,313 |
| `HuanhuaManager.ts` | 6,086 | 8,693 | +2,607 |
| `HuanhuaPlan.ts` | 5,315 | 5,485 | +170 |
| `HuoDongDlg.ts` | 2,766 | 3,434 | +668 |
| `HuozhanDlg.ts` | 10,760 | 18,043 | +7,283 |
| `ItemCell.ts` | 10,870 | 13,996 | +3,126 |
| `ItemConst.ts` | 3,076 | 3,812 | +736 |
| `ItemConsume.ts` | 3,345 | 4,182 | +837 |
| `ItemManager.ts` | 19,690 | 24,026 | +4,336 |
| `ItemNotEnoughTipsUI.ts` | 7,417 | 7,788 | +371 |
| `ItemSplitDlg.ts` | 1,622 | 1,686 | +64 |
| `ItemTips.ts` | 4,615 | 8,052 | +3,437 |
| `JiJinView.ts` | 8,038 | 8,521 | +483 |
| `JingzaoAttrsDlg.ts` | 1,643 | 1,696 | +53 |
| `JingzaoDlg.ts` | 17,706 | 28,534 | +10,828 |
| `JingzaoView.ts` | 17,306 | 19,778 | +2,472 |
| `KeycodeComp.ts` | 1,033 | 1,029 | -4 |
| `LabelCustomComp.ts` | 799 | 2,087 | +1,288 |
| `LabelScrollComp.ts` | 1,801 | 2,297 | +496 |
| `LanguageConst.ts` | 21,866 | 44,619 | +22,753 |
| `LayerManager.ts` | 22,513 | 64,673 | +42,160 |
| `LiBaoView.ts` | 5,867 | 6,199 | +332 |
| `LimitTimeGiftManager.ts` | 5,611 | 6,435 | +824 |
| `LinkList.ts` | 2,517 | 2,502 | -15 |
| `List.ts` | 39,705 | 40,720 | +1,015 |
| `ListItem.ts` | 3,675 | 3,693 | +18 |
| `LoadingUI.ts` | 5,562 | 6,766 | +1,204 |
| `LoginManager.ts` | 2,304 | 2,547 | +243 |
| `LoginTest.ts` | 3,611 | 4,576 | +965 |
| `MagicManager.ts` | 4,300 | 6,682 | +2,382 |
| `MailComDlg.ts` | 4,322 | 5,193 | +871 |
| `MailDlg.ts` | 4,617 | 4,763 | +146 |
| `Main.ts` | 1,212 | 1,166 | -46 |
| `MainAutoFightView.ts` | 2,728 | 3,059 | +331 |
| `MainBottom.ts` | 4,447 | 7,794 | +3,347 |
| `MainBtnActivityView.ts` | 6,454 | 12,611 | +6,157 |
| `MainBuffsView.ts` | 1,813 | 1,851 | +38 |
| `MainCity.ts` | 5,739 | 6,205 | +466 |
| `MainCityShopDlg.ts` | 1,614 | 5,097 | +3,483 |
| `MainGuaJiBtnView.ts` | 3,482 | 4,698 | +1,216 |
| `MainHuoDongBtnView.ts` | 5,607 | 31,095 | +25,488 |
| `MainManager.ts` | 3,920 | 6,037 | +2,117 |
| `MainMiniMap.ts` | 5,886 | 12,594 | +6,708 |
| `MainQuickCellUI.ts` | 7,599 | 9,260 | +1,661 |
| `MainScene.ts` | 6,215 | 6,759 | +544 |
| `MainShowMsg.ts` | 1,798 | 1,888 | +90 |
| `MainTaskUI.ts` | 8,421 | 9,880 | +1,459 |
| `MainTopView.ts` | 796 | 706 | -90 |
| `MainUI.ts` | 8,474 | 21,766 | +13,292 |
| `MaoXainDlgUI.ts` | 6,596 | 6,882 | +286 |
| `MaoXianManger.ts` | 2,780 | 3,006 | +226 |
| `MapBgLayer.ts` | 6,642 | 8,046 | +1,404 |
| `MapManager.ts` | 14,375 | 19,424 | +5,049 |
| `MapShowDlg.ts` | 10,482 | 18,619 | +8,137 |
| `MapSpineEffComp.ts` | 702 | 709 | +7 |
| `MapTile.ts` | 3,884 | 3,935 | +51 |
| `MapWorldDlg.ts` | 4,429 | 6,005 | +1,576 |
| `MaxLvDlg.ts` | 4,825 | 4,973 | +148 |
| `MeiRiRenWuDlg.ts` | 7,775 | 7,385 | -390 |
| `MenuBtn.ts` | 2,315 | 2,569 | +254 |
| `MessageProto.ts` | 36,671 | 134,658 | +97,987 |
| `MoneyConsume.ts` | 2,635 | 2,922 | +287 |
| `MoneyTopView.ts` | 10,059 | 23,362 | +13,303 |
| `MountLegendDlg.ts` | 4,596 | 4,838 | +242 |
| `MountManager.ts` | 3,662 | 6,016 | +2,354 |
| `MountSystemDlg.ts` | 12,372 | 13,248 | +876 |
| `MountTipDlg.ts` | 3,858 | 10,842 | +6,984 |
| `MouseComp.ts` | 3,451 | 3,316 | -135 |
| `MovingGhost.ts` | 4,278 | 3,746 | -532 |
| `MsgAttComp.ts` | 3,233 | 3,700 | +467 |
| `MsgManager.ts` | 4,912 | 5,422 | +510 |
| `MsgTopComp.ts` | 3,822 | 3,885 | +63 |
| `MyComponent.ts` | 692 | 3,094 | +2,402 |
| `MyLog.ts` | 893 | 907 | +14 |
| `MyUtils.ts` | 5,609 | 7,000 | +1,391 |
| `NativeLogin.ts` | 6,056 | 7,040 | +984 |
| `NativeManager.ts` | 5,707 | 7,545 | +1,838 |
| `NetAttConst.ts` | 4,368 | 6,463 | +2,095 |
| `NetClient.ts` | 20,482 | 33,349 | +12,867 |
| `NetDataManager.ts` | 3,186 | 4,061 | +875 |
| `NewItemView.ts` | 4,017 | 4,938 | +921 |
| `NewSkillDlg.ts` | 1,421 | 1,577 | +156 |
| `NewYearBuyCount.ts` | 3,669 | 4,853 | +1,184 |
| `NewYearDuiHuanView.ts` | 4,991 | 5,777 | +786 |
| `NewYearLiBaoView.ts` | 7,647 | 7,776 | +129 |
| `NewYearQianDaoView.ts` | 4,027 | 4,325 | +298 |
| `NodeActionConst.ts` | 830 | 902 | +72 |
| `NormalTips.ts` | 2,387 | 4,235 | +1,848 |
| `NpcDlg.ts` | 2,736 | 4,197 | +1,461 |
| `NumberStepper.ts` | 3,391 | 3,415 | +24 |
| `OtherRoleInfoDlg.ts` | 6,555 | 2,113 | -4,442 |
| `PKPlayerItem.ts` | 4,768 | 5,601 | +833 |
| `PageComponent.ts` | 1,690 | 1,656 | -34 |
| `PageItem.ts` | 2,531 | 2,605 | +74 |
| `PickManager.ts` | 2,249 | 2,311 | +62 |
| `PlatformConfig.ts` | 5,519 | 26,855 | +21,336 |
| `PlatformManager.ts` | 10,330 | 32,014 | +21,684 |
| `PlayerAttrChangeManager.ts` | 4,698 | 6,939 | +2,241 |
| `PlayerChuansong.ts` | 2,500 | 2,588 | +88 |
| `PlayerControl.ts` | 13,140 | 15,511 | +2,371 |
| `PlayerData.ts` | 7,336 | 11,552 | +4,216 |
| `PlayerMenuManager.ts` | 5,712 | 5,805 | +93 |
| `PlayerMenuTips.ts` | 5,099 | 5,154 | +55 |
| `PoolManager.ts` | 6,418 | 6,951 | +533 |
| `PopManager.ts` | 2,507 | 3,144 | +637 |
| `PreLoading.ts` | 1,199 | 2,943 | +1,744 |
| `ProtoUtil.ts` | 646 | 806 | +160 |
| `QianDaoView.ts` | 5,504 | 6,431 | +927 |
| `QiangHuaLianSuoDlg.ts` | 5,591 | 6,087 | +496 |
| `QipaoDlg.ts` | 1,206 | 1,207 | +1 |
| `QuickCell.ts` | 9,864 | 12,456 | +2,592 |
| `RankDlgUI.ts` | 5,236 | 4,287 | -949 |
| `RankStrengthItem.ts` | 2,976 | 3,445 | +469 |
| `ReLoginManager.ts` | 4,823 | 5,091 | +268 |
| `RechargeManager.ts` | 4,108 | 8,033 | +3,925 |
| `RechargePopDlg.ts` | 2,987 | 3,061 | +74 |
| `RedPointComp.ts` | 3,312 | 5,918 | +2,606 |
| `RedPointManager.ts` | 31,807 | 98,196 | +66,389 |
| `ReliveBianQiangDlg.ts` | 8,972 | 12,993 | +4,021 |
| `ReliveWaitEff.ts` | 1,676 | 1,856 | +180 |
| `ResourceCom.ts` | 1,013 | 1,305 | +292 |
| `ResourceManager.ts` | 1,101 | 1,161 | +60 |
| `Rocker.ts` | 6,079 | 9,631 | +3,552 |
| `RoleInfoView.ts` | 2,232 | 3,227 | +995 |
| `RoleQiangHuaView.ts` | 17,280 | 23,508 | +6,228 |
| `RoleSkillItem.ts` | 2,316 | 4,138 | +1,822 |
| `RoleSkillView.ts` | 5,974 | 9,065 | +3,091 |
| `RoleZhuangBeiView.ts` | 14,298 | 19,169 | +4,871 |
| `RuleDlg.ts` | 1,489 | 1,247 | -242 |
| `RunInBackground.ts` | 2,604 | 3,753 | +1,149 |
| `SafeAreaAdapterComp.ts` | 1,586 | 2,699 | +1,113 |
| `ScrollPage.ts` | 6,120 | 6,198 | +78 |
| `SelExtendEquipDlg.ts` | 6,105 | 8,416 | +2,311 |
| `SelectItemCell.ts` | 3,154 | 3,278 | +124 |
| `SetDlg.ts` | 3,553 | 9,999 | +6,446 |
| `SetManager.ts` | 3,064 | 3,627 | +563 |
| `ShareBtn.ts` | 2,635 | 2,869 | +234 |
| `ShenMiShopView.ts` | 5,321 | 8,954 | +3,633 |
| `ShengWangShopBuyDlg.ts` | 5,471 | 5,505 | +34 |
| `ShengWangShopDlg.ts` | 7,560 | 8,342 | +782 |
| `ShengWangShopManager.ts` | 3,519 | 3,553 | +34 |
| `ShopBuyDlg.ts` | 5,753 | 5,991 | +238 |
| `ShopDlg.ts` | 6,811 | 8,786 | +1,975 |
| `ShopManager.ts` | 2,663 | 2,954 | +291 |
| `ShouChongDlg.ts` | 6,049 | 6,544 | +495 |
| `ShowRewardDlg.ts` | 3,202 | 3,773 | +571 |
| `ShowRewardMountDlg.ts` | 2,887 | 2,969 | +82 |
| `SkillBossRoundEffect.ts` | 2,275 | 2,519 | +244 |
| `SkillBossSectorEffect.ts` | 2,827 | 3,032 | +205 |
| `SkillBossYuJingEffect.ts` | 2,485 | 2,574 | +89 |
| `SkillBulletsEffect.ts` | 3,560 | 4,190 | +630 |
| `SkillCell.ts` | 2,158 | 3,179 | +1,021 |
| `SkillChargBar.ts` | 3,459 | 3,740 | +281 |
| `SkillChargEffect.ts` | 1,029 | 989 | -40 |
| `SkillConst.ts` | 288 | 288 | +0 |
| `SkillControl.ts` | 28,992 | 24,220 | -4,772 |
| `SkillDragEffect.ts` | 4,827 | 4,958 | +131 |
| `SkillEditView.ts` | 4,468 | 4,520 | +52 |
| `SkillEffect.ts` | 547 | 1,199 | +652 |
| `SkillFollowBulletsEffect.ts` | 3,912 | 3,794 | -118 |
| `SkillInfoDlgUI.ts` | 12,611 | 22,128 | +9,517 |
| `SkillManager.ts` | 11,030 | 18,290 | +7,260 |
| `SkillMulBulletsEffect.ts` | 3,082 | 2,983 | -99 |
| `SkillMulSelfEff.ts` | 1,698 | 1,371 | -327 |
| `SkillPreSetCell.ts` | 1,270 | 1,509 | +239 |
| `SkillPreSetDlg.ts` | 4,291 | 4,222 | -69 |
| `SkillPreSetItem.ts` | 7,926 | 10,619 | +2,693 |
| `SkillPresetView.ts` | 3,275 | 4,005 | +730 |
| `SkillSelfEff.ts` | 4,353 | 4,296 | -57 |
| `SkillSetCell.ts` | 4,937 | 4,869 | -68 |
| `SkillTrailEffect.ts` | 1,002 | 1,035 | +33 |
| `SkillTrapEffect.ts` | 3,103 | 5,516 | +2,413 |
| `SkinItem.ts` | 4,327 | 4,419 | +92 |
| `SkinView.ts` | 11,610 | 13,120 | +1,510 |
| `SocialManager.ts` | 8,491 | 8,654 | +163 |
| `SpineComponent.ts` | 6,879 | 9,507 | +2,628 |
| `SpineDataManager.ts` | 2,923 | 4,043 | +1,120 |
| `SpringBuyCountDlg.ts` | 2,773 | 3,031 | +258 |
| `SpringBuyVitDlg.ts` | 3,194 | 4,720 | +1,526 |
| `SpringDlg.ts` | 2,001 | 2,520 | +519 |
| `SpringExchangeDlg.ts` | 5,816 | 7,123 | +1,307 |
| `SpringGiftDlg.ts` | 7,486 | 7,797 | +311 |
| `SpringHarmDlg.ts` | 3,738 | 3,933 | +195 |
| `SpringManager.ts` | 4,452 | 7,785 | +3,333 |
| `SpringNianShouDlg.ts` | 9,446 | 9,851 | +405 |
| `SpringPassDlg.ts` | 7,300 | 9,020 | +1,720 |
| `SpringPrizeChanceDlg.ts` | 1,345 | 1,449 | +104 |
| `SpringPrizeDrawDlg.ts` | 8,613 | 12,320 | +3,707 |
| `SpringSelBigPrizeDlg.ts` | 3,027 | 3,192 | +165 |
| `SpringSignedDlg.ts` | 5,699 | 6,429 | +730 |
| `StringUtils.ts` | 1,493 | 1,625 | +132 |
| `SvrTimeUtils.ts` | 1,893 | 2,137 | +244 |
| `SysOpenManager.ts` | 6,298 | 7,936 | +1,638 |
| `Tab.ts` | 3,193 | 3,659 | +466 |
| `TalentManager.ts` | 6,824 | 7,710 | +886 |
| `TargetHeadView.ts` | 10,798 | 17,806 | +7,008 |
| `TaskDlg.ts` | 8,623 | 9,739 | +1,116 |
| `TaskInfoDlg.ts` | 6,803 | 8,606 | +1,803 |
| `TaskManager.ts` | 13,753 | 20,893 | +7,140 |
| `TaskNpcDlg.ts` | 4,603 | 5,749 | +1,146 |
| `TeamFuBenBuyDlg.ts` | 1,755 | 1,754 | -1 |
| `TeamFuBenLookPlayer.ts` | 2,421 | 2,746 | +325 |
| `TeamFuBenTeQuanDlg.ts` | 2,159 | 2,260 | +101 |
| `TeamFuBenView.ts` | 8,491 | 13,556 | +5,065 |
| `TeamFubenApplyDlg.ts` | 5,559 | 5,664 | +105 |
| `TeamFubenBossShowDlg.ts` | 2,891 | 4,003 | +1,112 |
| `TeamFubenCreateRoomDlg.ts` | 3,887 | 11,104 | +7,217 |
| `TeamFubenEnterDlg.ts` | 5,189 | 5,522 | +333 |
| `TeamFubenHuobanItem.ts` | 3,623 | 6,655 | +3,032 |
| `TeamFubenHuobanView.ts` | 1,657 | 2,850 | +1,193 |
| `TeamFubenManager.ts` | 6,767 | 12,835 | +6,068 |
| `TeamFubenRoomDlg.ts` | 15,111 | 26,525 | +11,414 |
| `TeamFubenRoomListItem.ts` | 3,087 | 5,646 | +2,559 |
| `TeamMapFubenView.ts` | 9,723 | 19,087 | +9,364 |
| `TeamOtherRewardDlg.ts` | 3,731 | 3,437 | -294 |
| `TextureCache.ts` | 3,594 | 4,149 | +555 |
| `Thing.ts` | 20,212 | 31,463 | +11,251 |
| `ThingBase.ts` | 2,333 | 2,361 | +28 |
| `ThingConst.ts` | 2,443 | 3,042 | +599 |
| `ThingFollower.ts` | 1,220 | 2,297 | +1,077 |
| `ThingItem.ts` | 4,701 | 4,774 | +73 |
| `ThingManager.ts` | 9,163 | 12,888 | +3,725 |
| `ThingMonster.ts` | 3,672 | 4,878 | +1,206 |
| `ThingPlayer.ts` | 13,861 | 10,402 | -3,459 |
| `ThingPlayerUI.ts` | 10,269 | 9,324 | -945 |
| `ThingTrap.ts` | 3,418 | 5,086 | +1,668 |
| `ThingUtils.ts` | 3,331 | 4,785 | +1,454 |
| `TimerComp.ts` | 2,716 | 2,709 | -7 |
| `TipsComp.ts` | 4,042 | 3,416 | -626 |
| `TipsConst.ts` | 882 | 960 | +78 |
| `TouXiangView.ts` | 11,410 | 14,254 | +2,844 |
| `TransferSceneDlg.ts` | 1,790 | 1,913 | +123 |
| `TuiJianGuajiDlg.ts` | 3,308 | 3,747 | +439 |
| `TuijianGuajiManager.ts` | 1,407 | 1,689 | +282 |
| `TuoGuanBagDlg.ts` | 2,851 | 3,053 | +202 |
| `TuoGuanGuaJiDlg.ts` | 5,735 | 8,676 | +2,941 |
| `TuoGuanInfoDlg.ts` | 6,138 | 8,123 | +1,985 |
| `UIMapTile.ts` | 3,867 | 3,880 | +13 |
| `UIPlayerHead.ts` | 1,153 | 2,605 | +1,452 |
| `UISpineComp.ts` | 1,395 | 1,245 | -150 |
| `UISpineEffectComp.ts` | 1,655 | 1,745 | +90 |
| `UiUtils.ts` | 2,128 | 2,708 | +580 |
| `UnlockHuanDlg.ts` | 4,655 | 4,767 | +112 |
| `UserCombatPanelView.ts` | 1,270 | 1,339 | +69 |
| `UserConfigConst.ts` | 1,381 | 2,591 | +1,210 |
| `UserModelComp.ts` | 13,311 | 17,239 | +3,928 |
| `ViewResize.ts` | 1,487 | 1,537 | +50 |
| `VipManager.ts` | 1,036 | 1,943 | +907 |
| `VocationSkillItem.ts` | 1,764 | 1,973 | +209 |
| `VocationTalentDlgUI.ts` | 5,086 | 5,755 | +669 |
| `VocationTalentItem.ts` | 5,016 | 5,258 | +242 |
| `VocationTalentItem1.ts` | 5,008 | 5,429 | +421 |
| `VocationTalentSubView.ts` | 4,409 | 4,787 | +378 |
| `VocationTalentSubView1.ts` | 4,361 | 4,704 | +343 |
| `VocationTalentView.ts` | 8,208 | 9,831 | +1,623 |
| `WaiGuanComp.ts` | 2,334 | 1,469 | -865 |
| `WaiGuanManager.ts` | 6,379 | 9,950 | +3,571 |
| `XbTrainDlgUI.ts` | 12,068 | 12,279 | +211 |
| `XbTrainManager.ts` | 6,939 | 7,017 | +78 |
| `XiYouBossDlg.ts` | 4,302 | 4,727 | +425 |
| `XiYouFuHuoPopDlg.ts` | 4,903 | 4,903 | +0 |
| `XunHuanDlg.ts` | 15,032 | 15,243 | +211 |
| `XunlianDlg.ts` | 3,285 | 6,307 | +3,022 |
| `XunlianItem.ts` | 4,126 | 4,519 | +393 |
| `XunlianUpDlg.ts` | 3,441 | 3,553 | +112 |
| `ZhanLingDlg.ts` | 6,456 | 8,675 | +2,219 |
| `ZiDongJinShiBtnView.ts` | 4,823 | 5,382 | +559 |
| `ZiDongShopDlg.ts` | 2,720 | 2,864 | +144 |
| `ZixuanTipsDlg.ts` | 6,872 | 7,131 | +259 |
| `ZoneServer.ts` | 17,771 | 31,089 | +13,318 |
| `ZuanRechargeDlg.ts` | 2,622 | 3,769 | +1,147 |
| `ZunXiangView.ts` | 7,926 | 8,700 | +774 |
| `baoKuRewardDlg.ts` | 2,712 | 2,829 | +117 |
| `chuanshuoMountDlg.ts` | 6,239 | 6,365 | +126 |
| `gamepb.js` | 582,567 | 1,519,975 | +937,408 |
| `limitNormalGiftUI.ts` | 3,378 | 3,517 | +139 |
| `limitSpecialGiftUI.ts` | 6,619 | 7,090 | +471 |
| `script` | 15,381 | 39,318 | +23,937 |

## 5. 新增模块：体积最大的 40 个

| 模块 | 字符数 |
|---|---|
| `gravityengine.mg.cocoscreator.min.js` | 166,853 |
| `XieYiConst.ts` | 49,302 |
| `GuildMoTaMainView.ts` | 26,008 |
| `HexEditor.ts` | 24,836 |
| `HexGameManager.ts` | 20,302 |
| `ShenQiManager.ts` | 20,009 |
| `RoleQiangHuaWxmjView.ts` | 19,276 |
| `FuwenCallDlg.ts` | 18,201 |
| `DaTingTopBtnView.ts` | 17,857 |
| `DaTingChatView.ts` | 17,636 |
| `FbChat.ts` | 17,466 |
| `XuanJiView.ts` | 17,062 |
| `MagicEquipTipDlg.ts` | 16,415 |
| `RoleZhuangBeiWxmjView.ts` | 15,820 |
| `ShenQiDlg.ts` | 15,656 |
| `TeamFuBenSoloRewardDlg.ts` | 15,542 |
| `FubenReward6Dlg.ts` | 15,235 |
| `TbcLunZhiDlg.ts` | 15,226 |
| `GuildBattleView.ts` | 15,198 |
| `AuctionFilterTbcDlgUI.ts` | 14,727 |
| `ShenQiTalentDlg.ts` | 14,503 |
| `HexBattleView.ts` | 14,465 |
| `ArenaThreeBattleView.ts` | 14,427 |
| `TeamFuBenCengDlg.ts` | 14,290 |
| `KaoRouBattleView.ts` | 14,277 |
| `GuildMineContDlg.ts` | 13,738 |
| `ReturnActivityCJView.ts` | 13,621 |
| `ChuanJiaBaoView.ts` | 13,547 |
| `MagicZhuanHuaView.ts` | 13,522 |
| `SpringPeakRankSubView.ts` | 13,224 |
| `ChenYiUpDlg.ts` | 13,220 |
| `GuildUltBossTeamInfoDlg.ts` | 13,060 |
| `GuildBattleItem.ts` | 12,900 |
| `HuoDongRankSubView.ts` | 12,883 |
| `GuildMoTaItem.ts` | 12,879 |
| `HalfYearCollectionDlg.ts` | 12,844 |
| `SkillNetworkManager.ts` | 12,791 |
| `CreateRoleWxmjDlg.ts` | 12,750 |
| `EquipTuPoView.ts` | 12,654 |
| `TouXiangKuangView.ts` | 12,611 |

## 6. 新增模块全表（字母序，共 858 个）

- `ActivitySignedView.ts` — 6,277 字符
- `AlipayActivitiesDlg.ts` — 2,277 字符
- `AlipayFufangDlg.ts` — 4,849 字符
- `AlipayGameClubView.ts` — 4,623 字符
- `AlipayJoinGameClubView.ts` — 4,253 字符
- `AlipayManager.ts` — 1,605 字符
- `AlipayPcRewardDlg.ts` — 2,724 字符
- `AlipaySheshouDlg.ts` — 4,286 字符
- `AprilFoolsAwardPreView.ts` — 1,737 字符
- `AprilFoolsBuyView.ts` — 2,996 字符
- `AprilFoolsDlg.ts` — 2,656 字符
- `AprilFoolsDoubleView.ts` — 2,049 字符
- `AprilFoolsDrawAwardView.ts` — 9,921 字符
- `AprilFoolsEggsView.ts` — 9,218 字符
- `AprilFoolsExchangeView.ts` — 6,966 字符
- `AprilFoolsGiftView.ts` — 10,908 字符
- `AprilFoolsManager.ts` — 6,123 字符
- `AprilFoolsPassView.ts` — 8,579 字符
- `AprilFoolsShowRewardView.ts` — 2,726 字符
- `AprilFoolsSignedView.ts` — 4,734 字符
- `AprilFoolsXunBaoView.ts` — 8,412 字符
- `AprilFoolsZPAwardPreView.ts` — 1,984 字符
- `AprilFoolsZhuanPanView.ts` — 8,975 字符
- `ArenaCrossServerManager.ts` — 3,533 字符
- `ArenaCrossServerView.ts` — 11,392 字符
- `ArenaThisSeverView.ts` — 10,148 字符
- `ArenaThreeBattleView.ts` — 14,427 字符
- `ArenaThreeFightDlg.ts` — 6,297 字符
- `ArenaThreeHuobanItem.ts` — 7,351 字符
- `ArenaThreeResultDlg.ts` — 4,813 字符
- `ArenaThreeRiZhiDlg.ts` — 6,456 字符
- `ArenaThreeRiZhiDlg2.ts` — 1,939 字符
- `ArenaTreeRZItem.ts` — 4,314 字符
- `ArrowPathTypes.ts` — 226 字符
- `AttackerEffectStrategies.ts` — 3,316 字符
- `AuctionFilterTbcDlgUI.ts` — 14,727 字符
- `AutoCreateAndEnter.ts` — 3,690 字符
- `AutoScrollLabel.ts` — 1,724 字符
- `BankEditDlg.ts` — 2,182 字符
- `BaoShiCCXiLianDlg.ts` — 1,006 字符
- `BaoShiChaCaoView.ts` — 8,108 字符
- `BaoShiChaCaoXiLianDlg.ts` — 10,279 字符
- `BaoShiChaCaoYLDlg.ts` — 3,280 字符
- `BaoShiDlg.ts` — 3,429 字符
- `BaoShiDuoCaiInlayDlg.ts` — 2,134 字符
- `BaoShiDuoCaiView.ts` — 6,601 字符
- `BaoShiGIDlg.ts` — 9,794 字符
- `BaoShiGaiZaoDlg.ts` — 6,360 字符
- `BaoShiGiftPackDlg.ts` — 3,206 字符
- `BaoShiManager.ts` — 11,033 字符
- `BaoShiShengJiDlg.ts` — 8,331 字符
- `BaoShiShuXingYLDlg.ts` — 2,921 字符
- `BaoShiXiLianDlg.ts` — 4,078 字符
- `BaoShiXiangQianDlg.ts` — 7,143 字符
- `BaseButton.ts` — 2,033 字符
- `BattleCollectDlg.ts` — 2,208 字符
- `BattlefrontDlg.ts` — 1,576 字符
- `BattlefrontHuobanItem.ts` — 6,740 字符
- `BattlefrontMainView.ts` — 7,516 字符
- `BattlefrontManager.ts` — 5,344 字符
- `BattlefrontMatchDlg.ts` — 4,099 字符
- `BattlefrontMilitaryRankDlg.ts` — 6,930 字符
- `BattlefrontRankAwardDlg.ts` — 3,572 字符
- `BattlefrontRankDlg.ts` — 7,171 字符
- `BattlefrontRankRewardDlg.ts` — 3,633 字符
- `BattlefrontRiZhiDlg.ts` — 4,918 字符
- `BattlefrontRiZhiInfoDlg.ts` — 11,214 字符
- `BattlefrontShopDlg.ts` — 5,340 字符
- `BattlefrontSignDlg.ts` — 6,487 字符
- `BattlefrontSignListItem.ts` — 2,352 字符
- `BattlefrontTaskDlg.ts` — 4,012 字符
- `BattlefrontView.ts` — 12,273 字符
- `BnMiniSdkAdapter.ts` — 2,107 字符
- `BrushTool.ts` — 446 字符
- `BuffDragEffect.ts` — 4,438 字符
- `BuffSelfEffParallel.ts` — 3,125 字符
- `BuildingMgr.ts` — 4,617 字符
- `BuildingTool.ts` — 629 字符
- `BulletsEffectDispatcher.ts` — 827 字符
- `ByteDanceManager.ts` — 1,343 字符
- `CangPinAttrConfig.ts` — 3,575 字符
- `CareerStationOrderDlg.ts` — 7,031 字符
- `CarrdManager.ts` — 1,036 字符
- `CdButton.ts` — 3,434 字符
- `CenterLayout.ts` — 2,840 字符
- `ChaCaoItem.ts` — 5,571 字符
- `ChatPrivate.ts` — 348 字符
- `ChatQiPaoView.ts` — 12,364 字符
- `CheckSysOpen.ts` — 2,686 字符
- `ChenYiUpDlg.ts` — 13,220 字符
- `ChengHao.ts` — 2,520 字符
- `ChongZhiManager.ts` — 4,283 字符
- `ChongZhuAttrsDlg.ts` — 1,629 字符
- `ChuanJiaBaoGiftDlg.ts` — 3,067 字符
- `ChuanJiaBaoGiftManager.ts` — 2,556 字符
- `ChuanJiaBaoLiBaoDlg.ts` — 8,619 字符
- `ChuanJiaBaoLiBaoItem.ts` — 1,819 字符
- `ChuanJiaBaoView.ts` — 13,547 字符
- `ChuanShuoSQPiFuDlg.ts` — 8,655 字符
- `ChuanShuoSQPiFuItem.ts` — 1,695 字符
- `CommonItemPopDlg.ts` — 6,527 字符
- `ControlPointEffect.ts` — 1,140 字符
- `CorraDlg.ts` — 3,329 字符
- `CorraInfoDlg.ts` — 5,412 字符
- `CorraShopDlg.ts` — 5,135 字符
- `CorraShowRewardDlg.ts` — 1,752 字符
- `CountDown3V3Anim.ts` — 3,263 字符
- `CountDown5V5Anim.ts` — 3,393 字符
- `CreateRoleWxmjDlg.ts` — 12,750 字符
- `DAG.ts` — 4,643 字符
- `DAGEdgeL.ts` — 2,503 字符
- `DAGLayoutMgr.ts` — 10,074 字符
- `DAGNodeL.ts` — 2,940 字符
- `DXActivitiesDlg.ts` — 5,484 字符
- `DaTingChatView.ts` — 17,636 字符
- `DaTingChuanSongView.ts` — 5,432 字符
- `DaTingJionQQ.ts` — 408 字符
- `DaTingMainBottom.ts` — 6,072 字符
- `DaTingManager.ts` — 1,198 字符
- `DaTingMobileBtn.ts` — 3,363 字符
- `DaTingRoleCreateDlg.ts` — 2,434 字符
- `DaTingSanDuan.ts` — 3,187 字符
- `DaTingTopBtnView.ts` — 17,857 字符
- `DaoShiDlgUI.ts` — 11,477 字符
- `DaoShiManager.ts` — 3,592 字符
- `DaoShiRewardDlg.ts` — 1,700 字符
- `DemonHunterAttrDlg.ts` — 2,485 字符
- `DemonHunterBuyDlg.ts` — 2,550 字符
- `DemonHunterDlg.ts` — 2,661 字符
- `DemonHunterPiFuDlg.ts` — 2,197 字符
- `DemonHunterPiFuInfoDlg.ts` — 4,940 字符
- `DemonHunterZhanLingDlg.ts` — 2,052 字符
- `DesignView.ts` — 4,138 字符
- `DiJingBaoZangView.ts` — 6,154 字符
- `DiJingBuyDlg.ts` — 4,472 字符
- `DiJingShopDlg.ts` — 4,055 字符
- `DiePlayBackDlg.ts` — 2,535 字符
- `DoubleEleven%E2%80%8CGiftDlg.ts` — 2,459 字符
- `DragMapMgr.ts` — 4,057 字符
- `DruidPiFuDlg.ts` — 2,216 字符
- `DruidPiFuInfoDlg.ts` — 5,733 字符
- `DynamicArrowPathManager.ts` — 8,290 字符
- `EffectDataSelector.ts` — 602 字符
- `EffectMathUtils.ts` — 470 字符
- `EffectTypes.ts` — 309 字符
- `EggsAwardPreView.ts` — 1,824 字符
- `ElevenActDlg.ts` — 1,905 字符
- `ElevenActManager.ts` — 6,081 字符
- `ElevenAwardPreView.ts` — 1,616 字符
- `ElevenBuyCountDlg.ts` — 2,776 字符
- `ElevenDrawAwardView.ts` — 9,861 字符
- `ElevenExchangeDlg.ts` — 6,566 字符
- `ElevenGiftDlg.ts` — 10,523 字符
- `ElevenPassDlg.ts` — 8,066 字符
- `ElevenRevelryDlg.ts` — 1,853 字符
- `ElevenShowRewardView.ts` — 2,714 字符
- `ElevenSignedDlg.ts` — 6,013 字符
- `ElevenXunBaoView.ts` — 7,989 字符
- `EquipChonZhuView.ts` — 10,537 字符
- `EquipCompareManager.ts` — 2,156 字符
- `EquipRoleSelector.ts` — 3,139 字符
- `EquipTuPoView.ts` — 12,654 字符
- `EquipYueShengView.ts` — 7,519 字符
- `Eyedropper.ts` — 570 字符
- `FateActDlg.ts` — 2,232 字符
- `FateActManager.ts` — 5,482 字符
- `FateBuyDlg.ts` — 2,975 字符
- `FateChessboardView.ts` — 8,777 字符
- `FateDiceRewardDlg.ts` — 2,494 字符
- `FateGiftView.ts` — 7,425 字符
- `FateShopView.ts` — 5,045 字符
- `FateSigninView.ts` — 4,559 字符
- `FateTreasureView.ts` — 8,797 字符
- `FbChat.ts` — 17,466 字符
- `FileUtils.ts` — 887 字符
- `FillTool.ts` — 794 字符
- `FiveRankView.ts` — 2,841 字符
- `FuBenAutoAI.ts` — 7,943 字符
- `FuBenSave.ts` — 792 字符
- `FuWenChooseSureDlg.ts` — 1,592 字符
- `FuWenFuliDlg.ts` — 7,605 字符
- `FubenBoxDlg.ts` — 2,906 字符
- `FubenBoxMonsterItem.ts` — 4,753 字符
- `FubenCreateRoom1Dlg.ts` — 7,994 字符
- `FubenEntryDlg.ts` — 1,335 字符
- `FubenHeroTQDlg.ts` — 5,122 字符
- `FubenLoadingDlg.ts` — 2,254 字符
- `FubenMJCengAwardDlg.ts` — 426 字符
- `FubenMJChengJiuDlg.ts` — 2,254 字符
- `FubenMJGrandAwardDlg.ts` — 2,181 字符
- `FubenMJPassInfoDlg.ts` — 3,120 字符
- `FubenNpcDlg.ts` — 3,664 字符
- `FubenQingJiaoAllDlg.ts` — 3,168 字符
- `FubenQingJiaoBagDlg.ts` — 3,039 字符
- `FubenQingJiaoItem.ts` — 3,110 字符
- `FubenRankDlg.ts` — 3,572 字符
- `FubenRankRewardDlg.ts` — 1,838 字符
- `FubenReadyDlg.ts` — 4,525 字符
- `FubenReplayDlg.ts` — 2,838 字符
- `FubenReplayPlayerItem.ts` — 2,245 字符
- `FubenReward6Dlg.ts` — 15,235 字符
- `FubenReward7Dlg.ts` — 2,570 字符
- `FubenWeekRankDlg.ts` — 4,413 字符
- `FubenWeekRankTopItem.ts` — 2,117 字符
- `FunBtnItem.ts` — 1,412 字符
- `FuwenActivateDlg.ts` — 4,141 字符
- `FuwenCallDlg.ts` — 18,201 字符
- `FuwenChanceDlg.ts` — 2,035 字符
- `FuwenGiftPackDlg.ts` — 2,762 字符
- `FuwenItemInfoDlg.ts` — 7,326 字符
- `FuwenItemUpDlg.ts` — 6,697 字符
- `FuwenJackpotView.ts` — 4,731 字符
- `FuwenPackageDlg.ts` — 3,160 字符
- `GameStageManager.ts` — 668 字符
- `GeXingHuaView.ts` — 2,118 字符
- `GoldenAutumnGiftBox.ts` — 1,528 字符
- `GongnengPreDlg.ts` — 3,781 字符
- `GuildBaoKuReardPreDlg.ts` — 2,261 字符
- `GuildBattleItem.ts` — 12,900 字符
- `GuildBattleResultDlg.ts` — 5,245 字符
- `GuildBattleRiZhiDlg.ts` — 6,761 字符
- `GuildBattleView.ts` — 15,198 字符
- `GuildBuZhenDlg.ts` — 6,929 字符
- `GuildDuiJueDlg.ts` — 7,833 字符
- `GuildFlag.ts` — 1,996 字符
- `GuildFlagEditDlg.ts` — 5,509 字符
- `GuildHuobanItem.ts` — 7,235 字符
- `GuildJinTieInfoDlg.ts` — 2,790 字符
- `GuildJinTieRewardDlg.ts` — 2,862 字符
- `GuildJinTieSourceDlg.ts` — 3,528 字符
- `GuildLongBuffDlg.ts` — 6,306 字符
- `GuildLongEnterDlg.ts` — 5,819 字符
- `GuildLongHuobanItem.ts` — 6,703 字符
- `GuildLongHuobanView.ts` — 2,931 字符
- `GuildLongItem.ts` — 4,322 字符
- `GuildLongPopDlg.ts` — 2,021 字符
- `GuildLongRankDlg.ts` — 6,909 字符
- `GuildLongRommListDlg.ts` — 2,227 字符
- `GuildLongTeamInfoDlg.ts` — 12,328 字符
- `GuildMineAllContextDlg.ts` — 1,851 字符
- `GuildMineAwardDlg.ts` — 4,340 字符
- `GuildMineBuyDlg.ts` — 3,149 字符
- `GuildMineContDlg.ts` — 13,738 字符
- `GuildMineContextDlg.ts` — 3,958 字符
- `GuildMineHofDlg.ts` — 4,624 字符
- `GuildMineInfoDlg.ts` — 3,025 字符
- `GuildMineLoginRemindDlg.ts` — 1,195 字符
- `GuildMinePersonSkillDlg.ts` — 1,090 字符
- `GuildMineRecordDlg.ts` — 4,530 字符
- `GuildMineScheduleDlg.ts` — 4,397 字符
- `GuildMineSignDlg.ts` — 2,347 字符
- `GuildMineSignMemberDlg.ts` — 1,869 字符
- `GuildMineSignSuccView.ts` — 2,532 字符
- `GuildMoTaApplyDlg.ts` — 5,121 字符
- `GuildMoTaDataDlg.ts` — 4,038 字符
- `GuildMoTaItem.ts` — 12,879 字符
- `GuildMoTaJinJiDlg.ts` — 6,643 字符
- `GuildMoTaJinJiPopDlg.ts` — 1,733 字符
- `GuildMoTaMainView.ts` — 26,008 字符
- `GuildMoTaManager.ts` — 6,309 字符
- `GuildMoTaPreHurtDlg.ts` — 2,394 字符
- `GuildMoTaRankDlg.ts` — 8,580 字符
- `GuildMoTaRankRewardDlg.ts` — 2,141 字符
- `GuildMoTaRiZhiDlg.ts` — 4,059 字符
- `GuildMoTaSettlementDlg.ts` — 4,599 字符
- `GuildMoTaTeamInfoDlg.ts` — 8,151 字符
- `GuildMoTaTeamLookDlg.ts` — 2,324 字符
- `GuildMotaBossHarmView.ts` — 2,742 字符
- `GuildMyJinTieListDlg.ts` — 4,070 字符
- `GuildPKBaokuDlg.ts` — 5,797 字符
- `GuildPKRankDlg.ts` — 7,493 字符
- `GuildPKResultDlg.ts` — 4,584 字符
- `GuildPKResultInfoDlg.ts` — 2,601 字符
- `GuildPKRewardDlg.ts` — 5,382 字符
- `GuildPKServerDlg.ts` — 1,166 字符
- `GuildPkCountDownAnim.ts` — 3,648 字符
- `GuildPlayerBuZhenDlg.ts` — 6,700 字符
- `GuildRankRewardDlg.ts` — 1,955 字符
- `GuildShangHuiDlg.ts` — 10,125 字符
- `GuildSkillUpGradeDlg.ts` — 6,456 字符
- `GuildTarInfoDlg.ts` — 3,615 字符
- `GuildUltBossBuffDlg.ts` — 7,306 字符
- `GuildUltBossBuffRecordDlg.ts` — 1,497 字符
- `GuildUltBossCreateDlg.ts` — 4,918 字符
- `GuildUltBossEnterDlg.ts` — 5,843 字符
- `GuildUltBossInfoDlg.ts` — 3,018 字符
- `GuildUltBossRankDlg.ts` — 9,161 字符
- `GuildUltBossRankRewardDlg.ts` — 2,420 字符
- `GuildUltBossRommListDlg.ts` — 2,245 字符
- `GuildUltBossTeamInfoDlg.ts` — 13,060 字符
- `GuildZhenXingInfoDlg.ts` — 2,549 字符
- `GuildlongRankRewardDlg.ts` — 2,419 字符
- `HJZCBossYLDlg.ts` — 5,064 字符
- `HJZCCollectDlg.ts` — 1,707 字符
- `HJZCHuoBanItem.ts` — 5,976 字符
- `HJZCMuBiaoDlg.ts` — 2,947 字符
- `HJZCRoomDlg.ts` — 5,404 字符
- `HJZCRoomListitem.ts` — 1,765 字符
- `HJZCTiLiDlg.ts` — 1,969 字符
- `HJZCView.ts` — 7,047 字符
- `HWAddDesktopDlg.ts` — 3,984 字符
- `HaiWaiActive.ts` — 2,180 字符
- `HalfYearAwardPreView.ts` — 1,820 字符
- `HalfYearBuyCountDlg.ts` — 3,004 字符
- `HalfYearCollectionDlg.ts` — 12,844 字符
- `HalfYearDlg.ts` — 2,704 字符
- `HalfYearExchangeDlg.ts` — 6,925 字符
- `HalfYearGiftDlg.ts` — 11,104 字符
- `HalfYearManager.ts` — 6,840 字符
- `HalfYearPassDlg.ts` — 7,814 字符
- `HalfYearPrizeChanceDlg.ts` — 1,355 字符
- `HalfYearPrizeDrawDlg.ts` — 9,363 字符
- `HalfYearRevelryView.ts` — 1,868 字符
- `HalfYearSelBigPrizeDlg.ts` — 3,150 字符
- `HalfYearSignedDlg.ts` — 6,295 字符
- `HalfYearSignedView.ts` — 4,681 字符
- `HalfYearTBItem.ts` — 5,420 字符
- `HalfYearTaskItem.ts` — 3,548 字符
- `HalfYearTaskView.ts` — 3,553 字符
- `HalfYearXunBaoDlg.ts` — 10,767 字符
- `HalfyYearChanceDlg.ts` — 1,951 字符
- `HeChengDlg.ts` — 6,197 字符
- `HeChengTargetDlg.ts` — 4,958 字符
- `HeadCollect.ts` — 2,377 字符
- `HeadFollower.ts` — 6,210 字符
- `HeadPlayerUI.ts` — 6,810 字符
- `HexBattleView.ts` — 14,465 字符
- `HexBuildBattleInfoItem.ts` — 4,314 字符
- `HexBuildDetailsInfoDlg.ts` — 3,397 字符
- `HexBuildInfoDlg.ts` — 4,995 字符
- `HexBuildPlayerItem.ts` — 3,817 字符
- `HexButtonView.ts` — 4,895 字符
- `HexBuzhenDlg.ts` — 3,217 字符
- `HexBuzhenPlayerItem.ts` — 4,374 字符
- `HexColorMgr.ts` — 1,534 字符
- `HexComponent.ts` — 12,197 字符
- `HexCoordinateConverter.ts` — 3,229 字符
- `HexDefeat.ts` — 2,066 字符
- `HexEditor.ts` — 24,836 字符
- `HexEditorExample.ts` — 692 字符
- `HexGameManager.ts` — 20,302 字符
- `HexIO.ts` — 6,715 字符
- `HexJieSuanDlg.ts` — 3,254 字符
- `HexKill.ts` — 2,200 字符
- `HexLayoutDebug.ts` — 2,844 字符
- `HexLeftTop.ts` — 3,312 字符
- `HexMainNode.ts` — 4,373 字符
- `HexMapLoader.ts` — 6,586 字符
- `HexMapModel.ts` — 4,269 字符
- `HexMarkDlg.ts` — 3,022 字符
- `HexMarkListDlg.ts` — 2,402 字符
- `HexMarquee.ts` — 3,180 字符
- `HexMarqueeManager.ts` — 1,715 字符
- `HexMath.ts` — 1,337 字符
- `HexMathTest.ts` — 1,268 字符
- `HexMiningBattleGameUI.ts` — 2,303 字符
- `HexMoney.ts` — 2,888 字符
- `HexMovement.ts` — 8,631 字符
- `HexMovementManager.ts` — 6,051 字符
- `HexOccupy.ts` — 2,191 字符
- `HexPathfinding.ts` — 2,688 字符
- `HexPlayerDataManager.ts` — 6,248 字符
- `HexPropertyEditor.ts` — 4,092 字符
- `HexRankDlg.ts` — 4,089 字符
- `HexRankGuildItem.ts` — 2,869 字符
- `HexRankPlayerItem.ts` — 3,018 字符
- `HexReliveDlg.ts` — 1,810 字符
- `HexRenderer.ts` — 10,773 字符
- `HexResultDlg.ts` — 5,162 字符
- `HexRiZhiDlg.ts` — 3,190 字符
- `HexRiZhiManager.ts` — 3,176 字符
- `HexRiZhiNode.ts` — 2,615 字符
- `HexRiZhiXiangQingDlg.ts` — 1,611 字符
- `HexSizeHelper.ts` — 771 字符
- `HexSkillMainDlg.ts` — 1,394 字符
- `HexSkillSelectDlg.ts` — 4,691 字符
- `HexSpeedTips.ts` — 2,715 字符
- `HexSpeedView.ts` — 7,774 字符
- `HexStage.ts` — 2,282 字符
- `HexTaoTaiDlg.ts` — 915 字符
- `HexTextTop.ts` — 4,191 字符
- `HexTopTxt.ts` — 3,546 字符
- `HexTypes.ts` — 780 字符
- `HotKeyShowUI.ts` — 1,077 字符
- `HuanJingBossInfo.ts` — 1,377 字符
- `HuanJingBossInfoItem.ts` — 1,929 字符
- `HuanJingBoxDlg.ts` — 4,512 字符
- `HuanJingFubenView.ts` — 5,587 字符
- `HuanJingHuobanItem.ts` — 8,398 字符
- `HuanJingRankDetailsDlg.ts` — 1,040 字符
- `HuanJingRankDlg.ts` — 1,798 字符
- `HuanJingRankHeroItem.ts` — 2,522 字符
- `HuanJingRankItem.ts` — 4,760 字符
- `HuanJingRankTopItem.ts` — 2,153 字符
- `HuanJingSettlementDlg.ts` — 4,782 字符
- `HuanJingTiaoZhanDlg.ts` — 6,477 字符
- `HuanJingZhanLingDlg.ts` — 7,529 字符
- `HuanhuaView.ts` — 10,777 字符
- `HuanjingHuobanView.ts` — 2,061 字符
- `HuanjingManager.ts` — 5,467 字符
- `HuanjingMapDlg.ts` — 6,537 字符
- `HuanjingPlayerItem.ts` — 4,370 字符
- `HuanjingSkillInfoDlg.ts` — 440 字符
- `HuiJinBattleManager.ts` — 2,396 字符
- `HuiJinZhanChangDlg.ts` — 5,551 字符
- `HunterSupplyDlg.ts` — 6,607 字符
- `HuoDongRankDlg.ts` — 1,231 字符
- `HuoDongRankManager.ts` — 3,248 字符
- `HuoDongRankNoticeView.ts` — 3,633 字符
- `HuoDongRankSubView.ts` — 12,883 字符
- `HuoZhanManager.ts` — 5,176 字符
- `HuoZhanNotarizeDlg.ts` — 2,843 字符
- `HuozhanRewardDlg.ts` — 2,217 字符
- `HurtDpsHeroItem.ts` — 2,539 字符
- `HurtMuZhuangDetailedDlg.ts` — 5,400 字符
- `HurtMuZhuangRecordDlg.ts` — 1,780 字符
- `HurtTongJi.ts` — 7,576 字符
- `HurtTongMuZhuangJi.ts` — 2,274 字符
- `HurtTongjiItem.ts` — 5,342 字符
- `HurtTongjiMuZhuangItem.ts` — 4,833 字符
- `I18nBitmapFontMgr.ts` — 2,256 字符
- `I18nMgr.ts` — 3,409 字符
- `IconDrawer.ts` — 5,120 字符
- `JianYuDialogUI.ts` — 3,115 字符
- `JiheyuanzhengDlg.ts` — 5,649 字符
- `JingzaoResetDlg.ts` — 2,246 字符
- `JingzhuDlg.ts` — 5,803 字符
- `KaoRouBagDlg.ts` — 1,803 字符
- `KaoRouBattleView.ts` — 14,277 字符
- `KaoRouBuyTLDlg.ts` — 4,376 字符
- `KaoRouDlg.ts` — 6,159 字符
- `KaoRouFormationDlg.ts` — 11,201 字符
- `KaoRouFriendDlg.ts` — 5,813 字符
- `KaoRouHarvestDlg.ts` — 5,021 字符
- `KaoRouHuoBanItem.ts` — 8,004 字符
- `KaoRouMainDlg.ts` — 11,667 字符
- `KaoRouManager.ts` — 2,851 字符
- `KaoRouResultDlg.ts` — 5,086 字符
- `KaoRouRiZhiDlg.ts` — 5,886 字符
- `KeyCodeManager.ts` — 7,447 字符
- `KuangHuanDlg.ts` — 1,742 字符
- `LabelHelper.ts` — 1,907 字符
- `LabourDayAwardPreView.ts` — 1,714 字符
- `LabourDayBuyView.ts` — 2,948 字符
- `LabourDayDlg.ts` — 2,627 字符
- `LabourDayDoubleView.ts` — 2,053 字符
- `LabourDayDrawAwardView.ts` — 9,917 字符
- `LabourDayExchangeView.ts` — 6,905 字符
- `LabourDayGiftView.ts` — 8,025 字符
- `LabourDayManager.ts` — 5,067 字符
- `LabourDayNewGiftView.ts` — 10,726 字符
- `LabourDayPassView.ts` — 8,210 字符
- `LabourDayShowRewardView.ts` — 1,696 字符
- `LabourDaySignedView.ts` — 4,633 字符
- `LabourDayXunBaoView.ts` — 10,272 字符
- `LabourNewSignedView.ts` — 6,031 字符
- `LanguageChangeView.ts` — 1,595 字符
- `LeiChongDlg.ts` — 9,994 字符
- `LeiChongManager.ts` — 2,817 字符
- `LianXiCodeDlg.ts` — 875 字符
- `LikeDaoYingMapManager.ts` — 3,395 字符
- `LimitGiftDlg.ts` — 3,469 字符
- `MTAiHaoShiLianDlg.ts` — 788 字符
- `MTAwardPreView.ts` — 2,609 字符
- `MTBuyCountDlg.ts` — 2,952 字符
- `MTBuyVitDlg.ts` — 3,646 字符
- `MTChouJiangDlg.ts` — 12,260 字符
- `MTClueDialogueDlg.ts` — 3,172 字符
- `MTDaTiDlg.ts` — 5,039 字符
- `MTDlg.ts` — 3,176 字符
- `MTFailedDlg.ts` — 1,638 字符
- `MTFoodDlg.ts` — 7,835 字符
- `MTFubenView.ts` — 6,027 字符
- `MTGiftDlg.ts` — 11,338 字符
- `MTLuanRuDlg.ts` — 1,949 字符
- `MTManager.ts` — 8,646 字符
- `MTPassDlg.ts` — 7,900 字符
- `MTPhaseOneClueDlg.ts` — 1,840 字符
- `MTPhaseOneFavorRankDlg.ts` — 7,106 字符
- `MTPhaseOneRecoverDlg.ts` — 10,644 字符
- `MTPiFuDlg.ts` — 9,185 字符
- `MTSamllGameDlg.ts` — 2,763 字符
- `MTShootDlg.ts` — 8,340 字符
- `MTShopDlg.ts` — 6,199 字符
- `MTSignedDlg.ts` — 5,745 字符
- `MTTaskDlg.ts` — 3,201 字符
- `MagicBoxDlg.ts` — 1,688 字符
- `MagicBoxEnergySelectView.ts` — 7,606 字符
- `MagicBoxManager.ts` — 2,676 字符
- `MagicCorruptionView.ts` — 7,994 字符
- `MagicCuiShengView.ts` — 7,132 字符
- `MagicEnergyView.ts` — 12,483 字符
- `MagicEquipTipDlg.ts` — 16,415 字符
- `MagicOptionsView.ts` — 3,312 字符
- `MagicPartnerOptionsView.ts` — 5,160 字符
- `MagicZhuanHuaView.ts` — 13,522 字符
- `MainBottomWxmj.ts` — 5,709 字符
- `MainCityTbc.ts` — 5,121 字符
- `MainDaTing.ts` — 11,641 字符
- `MainDrawerUI.ts` — 5,908 字符
- `MainQuickWxmjCellUI.ts` — 8,710 字符
- `MainTuanBenIcon.ts` — 3,165 字符
- `MainWxmjUI.ts` — 5,721 字符
- `MapBuLuoView.ts` — 4,717 字符
- `MapTBCView.ts` — 4,844 字符
- `MarchingItem.ts` — 7,181 字符
- `MiJingChengJiuView.ts` — 4,115 字符
- `MiJingShopView.ts` — 4,588 字符
- `MiniMapManager.ts` — 9,316 字符
- `MonkeyPatchManager.ts` — 764 字符
- `MonsterSkillBar.ts` — 2,102 字符
- `MountComponent.ts` — 4,256 字符
- `MutiTileBuildingManager.ts` — 4,516 字符
- `OtherAchievementUI.ts` — 3,909 字符
- `OtherRoleEquipInfoUI.ts` — 7,099 字符
- `PVPKillMostView.ts` — 4,743 字符
- `PageItemLiBao.ts` — 2,557 字符
- `PageItemSQ.ts` — 2,543 字符
- `Palette.ts` — 2,953 字符
- `PeakRankDlg.ts` — 2,826 字符
- `PeakRankManager.ts` — 3,365 字符
- `PeakRankNoticeView.ts` — 4,034 字符
- `PeakRankSubView.ts` — 12,347 字符
- `PlatQqDaTingDlgUI.ts` — 6,554 字符
- `PlatQqWanKaDlgUI.ts` — 6,082 字符
- `PlatServerShowConst.ts` — 1,735 字符
- `PlayerGoHome.ts` — 1,496 字符
- `PlayerMoveBugDlg.ts` — 1,037 字符
- `PlotMainUI.ts` — 12,437 字符
- `PlotManager.ts` — 3,488 字符
- `PlotTipsUI.ts` — 2,329 字符
- `PrizeBall.ts` — 2,038 字符
- `QuanShenHuanhua.ts` — 5,336 字符
- `RaceChangeDlg.ts` — 4,984 字符
- `RaceChangeTipDlg.ts` — 2,331 字符
- `RaceSkillDlg.ts` — 1,913 字符
- `RechargeDlg.ts` — 1,771 字符
- `RechargeHuoDongDlg.ts` — 1,647 字符
- `RechargeLiBaoView.ts` — 8,944 字符
- `RechargeQianDaoView.ts` — 4,732 字符
- `RechargeTotalView.ts` — 5,785 字符
- `RecruitHuobanItem.ts` — 3,068 字符
- `RedPointCheck.ts` — 764 字符
- `ResourceTool.ts` — 1,148 字符
- `ReturnActivityCJAwardPreView.ts` — 1,983 字符
- `ReturnActivityCJView.ts` — 13,621 字符
- `ReturnActivityConfirmDlg.ts` — 2,857 字符
- `ReturnActivityDHBuyView.ts` — 2,890 字符
- `ReturnActivityDHView.ts` — 4,582 字符
- `ReturnActivityDlg.ts` — 1,867 字符
- `ReturnActivityGuildRoleDlg.ts` — 1,295 字符
- `ReturnActivityLBView.ts` — 7,479 字符
- `ReturnActivityManager.ts` — 5,390 字符
- `ReturnActivityQDView.ts` — 4,529 字符
- `ReturnActivityRWView.ts` — 5,469 字符
- `ReturnActivitySelectDlg.ts` — 6,253 字符
- `ReturnActivitySelectSeverDlg.ts` — 3,631 字符
- `ReturnActivityYJView.ts` — 3,022 字符
- `RewardUtils.ts` — 1,783 字符
- `RoleEquipGongMingDlg.ts` — 2,757 字符
- `RoleInfoWxmjView.ts` — 2,475 字符
- `RoleQiangHuaWxmjView.ts` — 19,276 字符
- `RoleSkillWxmjView.ts` — 8,920 字符
- `RoleStrengAttrView.ts` — 6,218 字符
- `RoleZhanLuView.ts` — 9,513 字符
- `RoleZhuangBeiWxmjView.ts` — 15,820 字符
- `SMBZBuyView.ts` — 2,927 字符
- `SMBZExchangeView.ts` — 6,160 字符
- `SMBZGiftView.ts` — 7,446 字符
- `SMBZRevelryView.ts` — 2,026 字符
- `SMBZSignedView.ts` — 4,801 字符
- `SQTalentEdge.ts` — 2,053 字符
- `SQTalentItem.ts` — 3,002 字符
- `SandClockDlg.ts` — 7,198 字符
- `SandClockManager.ts` — 4,214 字符
- `SandClockMenuView.ts` — 3,402 字符
- `SandClockTaskView.ts` — 9,546 字符
- `SandClockTianFuView.ts` — 3,245 字符
- `ScrollPageLiBao.ts` — 6,150 字符
- `ScrollPageSQ.ts` — 6,132 字符
- `SegmentEffBase.ts` — 3,315 字符
- `SevenDaySignedManager.ts` — 1,155 字符
- `ShenMiBaoZangDlg.ts` — 2,674 字符
- `ShenMiBaoZangManager.ts` — 3,183 字符
- `ShenMiBuyDlg.ts` — 4,438 字符
- `ShenQiBagDlg.ts` — 5,922 字符
- `ShenQiCell.ts` — 3,476 字符
- `ShenQiCoreAttrsPreDlg.ts` — 3,183 字符
- `ShenQiCoreDec.ts` — 2,696 字符
- `ShenQiCoreDecDlg.ts` — 1,504 字符
- `ShenQiCoreRewardDlg.ts` — 1,892 字符
- `ShenQiCoreSelDlg.ts` — 4,144 字符
- `ShenQiDecDlg.ts` — 2,534 字符
- `ShenQiDlg.ts` — 15,656 字符
- `ShenQiDrawer.ts` — 5,090 字符
- `ShenQiGiftPackDlg.ts` — 3,518 字符
- `ShenQiGongMingDlg.ts` — 4,007 字符
- `ShenQiHeChengDlg.ts` — 8,020 字符
- `ShenQiJiChengDlg.ts` — 5,784 字符
- `ShenQiManager.ts` — 20,009 字符
- `ShenQiPiFuDlg.ts` — 7,271 字符
- `ShenQiSlot.ts` — 3,135 字符
- `ShenQiTalentDlg.ts` — 14,503 字符
- `ShenQiTipView.ts` — 6,368 字符
- `ShenQiTipsDlg.ts` — 1,009 字符
- `ShengGuangTeQuanDlg.ts` — 2,264 字符
- `ShengHenUpDlg.ts` — 6,150 字符
- `ShengWangDlg.ts` — 3,026 字符
- `ShowKFServerDlg.ts` — 1,426 字符
- `SingRankView.ts` — 3,927 字符
- `SkillAreaEffct.ts` — 3,359 字符
- `SkillAreaGuideEffect.ts` — 5,175 字符
- `SkillBombEffect.ts` — 7,875 字符
- `SkillBulletsEffect2.ts` — 5,334 字符
- `SkillConditionChecker.ts` — 7,772 字符
- `SkillDragLightEffect.ts` — 4,907 字符
- `SkillEffectExecutor.ts` — 9,355 字符
- `SkillEffectManager.ts` — 1,518 字符
- `SkillEffectRelations.ts` — 1,203 字符
- `SkillHuanHuaEff.ts` — 3,789 字符
- `SkillLightChainEffect.ts` — 4,583 字符
- `SkillMulLineEffect.ts` — 3,674 字符
- `SkillMulTarBulletEffect.ts` — 2,881 字符
- `SkillNameAnimPlayer.ts` — 1,282 字符
- `SkillNetworkManager.ts` — 12,791 字符
- `SkillPartnerOptionsView.ts` — 5,208 字符
- `SkillPathGuideEffect.ts` — 7,212 字符
- `SkillSingleEff.ts` — 1,854 字符
- `SkillTips.ts` — 1,734 字符
- `SpecialDlg.ts` — 2,233 字符
- `SpecialDoubleView.ts` — 2,064 字符
- `SpecialDuiHuanView.ts` — 6,139 字符
- `SpecialLiBaoView.ts` — 7,918 字符
- `SpecialQianDaoView.ts` — 4,320 字符
- `SpecialSkillEffectHandlers.ts` — 1,088 字符
- `SpringNewGiftDlg.ts` — 10,708 字符
- `SpringNewSignedDlg.ts` — 5,092 字符
- `SpringPeakRankSubView.ts` — 13,224 字符
- `StarPowerUpdateDlgUI.ts` — 2,209 字符
- `StartupI18nText.ts` — 4,741 字符
- `TBActivityDlg.ts` — 2,722 字符
- `TBActivityManager.ts` — 9,042 字符
- `TBCEveBuyCountDlg.ts` — 2,776 字符
- `TBCEveDlg.ts` — 2,138 字符
- `TBCEveExchangeDlg.ts` — 6,315 字符
- `TBCEveGiftDlg.ts` — 9,671 字符
- `TBCEveManager.ts` — 5,455 字符
- `TBCEvePassDlg.ts` — 8,163 字符
- `TBCEvePlotView.ts` — 3,288 字符
- `TBCEveRankDlg.ts` — 3,883 字符
- `TBCEveReliveDlg.ts` — 3,311 字符
- `TBCEveRevelryView.ts` — 5,624 字符
- `TBCEveRuQinDlg.ts` — 10,619 字符
- `TBCEveSignView.ts` — 6,014 字符
- `TBCSkillInfoDlgUI.ts` — 8,973 字符
- `TBCSkillItem.ts` — 1,808 字符
- `TBCTalentDlgUI.ts` — 5,750 字符
- `TBCTalentItem.ts` — 3,964 字符
- `TBCTalentManager.ts` — 7,336 字符
- `TBCTalentSubView.ts` — 5,166 字符
- `TBCWorldBossDlg.ts` — 5,907 字符
- `TBCWorldBossRankDlg.ts` — 4,275 字符
- `TBCWorldBossShopDlg.ts` — 3,194 字符
- `TBDescDlg.ts` — 902 字符
- `TBGiftItem.ts` — 4,172 字符
- `TBItemSript.ts` — 5,208 字符
- `TBJiaKeView.ts` — 9,414 字符
- `TBJieJingView.ts` — 9,427 字符
- `TBLiBaoView.ts` — 1,719 字符
- `TBMainDlg.ts` — 2,647 字符
- `TBMingLuoView.ts` — 7,062 字符
- `TBOpenProgressDlg.ts` — 1,417 字符
- `TBRankItem.ts` — 2,989 字符
- `TBRankRewardDlg.ts` — 3,043 字符
- `TBSignItem.ts` — 3,101 字符
- `TBSignView.ts` — 4,678 字符
- `TBTaskItem.ts` — 3,576 字符
- `TBUnlockDlg.ts` — 1,741 字符
- `TBZhanlingItem.ts` — 3,190 字符
- `Tab2.ts` — 3,623 字符
- `TabContainer.ts` — 4,149 字符
- `TanTanView.ts` — 10,409 字符
- `TantanAwardPreView.ts` — 2,162 字符
- `TantanRewardDlg.ts` — 1,762 字符
- `TbcBtnView.ts` — 2,321 字符
- `TbcFishActiveView.ts` — 9,390 字符
- `TbcFishRankDlg.ts` — 4,989 字符
- `TbcFishShopDlg.ts` — 3,712 字符
- `TbcGuiNaActiveView.ts` — 9,811 字符
- `TbcGuiNaRankDlg.ts` — 2,355 字符
- `TbcGuiNaShowReward.ts` — 2,309 字符
- `TbcLunZhiDlg.ts` — 15,226 字符
- `TbcLunZhiManager.ts` — 8,491 字符
- `TbcShouChongDlg.ts` — 5,660 字符
- `TbcYuGaoDlg.ts` — 3,161 字符
- `TeamAutoAI.ts` — 10,276 字符
- `TeamFbActivityDlg.ts` — 1,644 字符
- `TeamFbActivityManager.ts` — 4,365 字符
- `TeamFbLiBaoView.ts` — 8,839 字符
- `TeamFbPassView.ts` — 8,281 字符
- `TeamFbSignItem.ts` — 3,123 字符
- `TeamFbSignView.ts` — 4,916 字符
- `TeamFbTaskItem.ts` — 3,529 字符
- `TeamFbTaskView.ts` — 3,247 字符
- `TeamFuBenCengDlg.ts` — 14,290 字符
- `TeamFuBenSoloRewardDlg.ts` — 15,542 字符
- `TeamFubenAgainDlg.ts` — 3,389 字符
- `TeamFubenBoxDlg.ts` — 5,071 字符
- `TeamFubenBuffDlg.ts` — 2,142 字符
- `TeamFubenDeadRewardDlg.ts` — 2,079 字符
- `TeamFubenMuZhuangView.ts` — 7,111 字符
- `TeamFubenReadyDlg.ts` — 4,736 字符
- `TeamFubenWishDlg.ts` — 7,848 字符
- `TeamFubenWishPreDlg.ts` — 2,398 字符
- `TeamFubenYaZhiDlg.ts` — 2,362 字符
- `TeamRecruitDlg.ts` — 5,244 字符
- `TeamSyFuBenBuyDlg.ts` — 1,762 字符
- `TeamZhanLingDlg.ts` — 6,809 字符
- `ThingAction.ts` — 220 字符
- `ThingFollowerUI.ts` — 2,306 字符
- `ThingUser.ts` — 7,112 字符
- `ThreeRankView.ts` — 2,845 字符
- `TipsNode.ts` — 2,308 字符
- `TouXiangKuangView.ts` — 12,611 字符
- `TreasureDlg.ts` — 4,861 字符
- `TreasureManager.ts` — 2,062 字符
- `TuoGuanAddTimeDlg.ts` — 4,647 字符
- `UnlockQSHuanDlg.ts` — 3,523 字符
- `ViewGroupNesting.ts` — 1,259 字符
- `VocationTalentForOtherView.ts` — 5,028 字符
- `VocationTalentSubView2.ts` — 5,168 字符
- `VocationTalentSubView3.ts` — 5,168 字符
- `WXGameClubView.ts` — 5,244 字符
- `WXInviteView.ts` — 7,065 字符
- `WXJoinGameClubView.ts` — 4,946 字符
- `WXManager.ts` — 1,739 字符
- `WXPublicView.ts` — 3,067 字符
- `WXShareActivitiesDlg.ts` — 2,602 字符
- `WYHDAdventureDlg.ts` — 6,652 字符
- `WYHDAdventureItem.ts` — 1,943 字符
- `WYHDDailyDlg.ts` — 5,594 字符
- `WYHDDailyItem.ts` — 4,460 字符
- `WYHDFundDlg.ts` — 8,622 字符
- `WYHDGiftDlg.ts` — 10,140 字符
- `WYHDPassDlg.ts` — 8,241 字符
- `WYHDSignDlg.ts` — 6,010 字符
- `WYHDSignItem.ts` — 3,699 字符
- `WYHDSignItemBox.ts` — 1,603 字符
- `WYHDSignlineItem.ts` — 740 字符
- `WYHDZunXiangDlg.ts` — 6,291 字符
- `WaiYuHuoDongDlg.ts` — 2,281 字符
- `WaiYuHuoDongManager.ts` — 7,345 字符
- `WarlockPiFuDlg.ts` — 2,228 字符
- `WarlockPiFuInfoDlg.ts` — 5,150 字符
- `WorldBossBuyCount.ts` — 2,624 字符
- `WorldBossBuyDlg.ts` — 2,168 字符
- `WorldBossDayRankView.ts` — 5,312 字符
- `WorldBossInfoDlg.ts` — 3,051 字符
- `WorldBossManager.ts` — 3,615 字符
- `WorldBossRankDlg.ts` — 1,619 字符
- `WorldBossRankRewardDlg.ts` — 2,753 字符
- `WorldBossRiZhiDlg.ts` — 2,865 字符
- `WorldBossSubView.ts` — 10,322 字符
- `WxHelpDlg.ts` — 808 字符
- `WxPhoneBindDlg.ts` — 2,359 字符
- `XieNengShopView.ts` — 4,211 字符
- `XieYiConst.ts` — 49,302 字符
- `XinShouActDlg.ts` — 2,121 字符
- `XinShouActManager.ts` — 5,334 字符
- `XinShouBigPrizeDlg.ts` — 3,137 字符
- `XinShouBuyView.ts` — 2,942 字符
- `XinShouExchangeView.ts` — 6,083 字符
- `XinShouGiftView.ts` — 7,707 字符
- `XinShouPrizeDrawDlg.ts` — 9,598 字符
- `XinShouSignedView.ts` — 4,758 字符
- `XinShouTaskView.ts` — 5,387 字符
- `XingTuAttrDlg.ts` — 3,983 字符
- `XingTuCell.ts` — 4,109 字符
- `XingTuDlg.ts` — 6,054 字符
- `XingTuManager.ts` — 4,742 字符
- `XingTuUpgradeDlg.ts` — 7,265 字符
- `XiyouBossBtnView.ts` — 611 字符
- `XuanJiView.ts` — 17,062 字符
- `YangGuangTanTanDlg.ts` — 1,860 字符
- `YangGuangTantanManager.ts` — 2,180 字符
- `YaoQingDlg.ts` — 2,331 字符
- `YaoQingItem.ts` — 2,399 字符
- `YaoQingManager.ts` — 796 字符
- `YongbingChuzhanDlg.ts` — 1,410 字符
- `YongbingCreateTeamDlg.ts` — 1,088 字符
- `YongbingFubenStartDlg.ts` — 1,924 字符
- `YongbingGroupItem.ts` — 2,177 字符
- `YongbingHeroItem.ts` — 1,213 字符
- `YongbingHuobanItem.ts` — 7,636 字符
- `YongbingManager.ts` — 3,583 字符
- `YongbingMapItem.ts` — 3,758 字符
- `YongbingRankDlg.ts` — 1,789 字符
- `YongbingRankItem.ts` — 2,940 字符
- `YongbingRecruitDlg.ts` — 7,048 字符
- `YongbingRecruitItem.ts` — 1,934 字符
- `YongbingRegDlg.ts` — 1,808 字符
- `YongbingRegisterDlg.ts` — 5,489 字符
- `YongbingRewardDlg.ts` — 4,537 字符
- `YongbingRewardItem.ts` — 2,093 字符
- `YongbingTeamFilterDlg.ts` — 3,891 字符
- `YongbingTeamFubenDlg.ts` — 3,210 字符
- `YuanjingRechargePopDlg.ts` — 2,561 字符
- `YuanjingRechargeView.ts` — 2,654 字符
- `ZGZLManager.ts` — 1,143 字符
- `ZhanLingBuyCountDlg.ts` — 3,634 字符
- `ZhanLuAttrItem.ts` — 2,061 字符
- `ZhanLuManager.ts` — 7,302 字符
- `ZhanLuMaxDlg.ts` — 9,419 字符
- `ZhanLuMinniDlg.ts` — 5,577 字符
- `ZhanLuMinniDlgTwo.ts` — 8,682 字符
- `ZhanLuSkillDlg.ts` — 7,933 字符
- `ZhanLuSkillUpDlg.ts` — 7,263 字符
- `ZhanLujinianDlg.ts` — 1,956 字符
- `ZhanLujinianRewardDlg.ts` — 4,028 字符
- `ZhanTuanAttrsRole.ts` — 2,163 字符
- `ZhanTuanAttrsView.ts` — 6,368 字符
- `ZhanTuanDlg.ts` — 1,610 字符
- `ZhanTuanItem.ts` — 9,772 字符
- `ZhanTuanListView.ts` — 4,731 字符
- `ZhanTuanManager.ts` — 5,450 字符
- `ZhanTuanRewardRole.ts` — 1,656 字符
- `ZhanTuanRewardView.ts` — 7,000 字符
- `ZhanTuanRoleHelper.ts` — 2,778 字符
- `ZhanlingShopBuyDlg.ts` — 4,558 字符
- `ZhanlingShopView.ts` — 4,881 字符
- `ZhaoHuiActDlg.ts` — 1,783 字符
- `ZhaoHuiBindView.ts` — 4,141 字符
- `ZhaoHuiInvitationGiftView.ts` — 3,434 字符
- `ZhaoHuiManager.ts` — 1,452 字符
- `ZhuLiZhuiGanDlg.ts` — 4,979 字符
- `ZhuXiaoAccountDlg.ts` — 1,283 字符
- `ZuanShiHuiKuiView.ts` — 4,935 字符
- `gravityengine.mg.cocoscreator.min.js` — 166,853 字符
- `gravityengine.mg.cocoscreator.min.mjs_cjs=&original=.js` — 431 字符
- `heroJiYuanBuyView.ts` — 4,049 字符
- `heroJiYuanDlg.ts` — 2,477 字符
- `heroJiYuanEggsView.ts` — 9,356 字符
- `heroJiYuanExchangeView.ts` — 5,721 字符
- `heroJiYuanGiftView.ts` — 7,444 字符
- `heroJiYuanGoldView.ts` — 6,665 字符
- `heroJiYuanManager.ts` — 5,499 字符
- `heroJiYuanShopDlg.ts` — 4,838 字符
- `heroJiYuanSignedView.ts` — 4,596 字符
- `hexRiZhiItem.ts` — 1,642 字符
- `i18nRemoteImage.ts` — 1,768 字符
- `muZhuangInfoDlg.ts` — 3,916 字符
- `pile.ts` — 1,297 字符
- `sevenDaySignedDlg.ts` — 3,420 字符
- `showEggsView.ts` — 2,786 字符
- `slot.ts` — 906 字符
- `worldBossDlg.ts` — 3,867 字符
- `yiJianZhuShouDlg.ts` — 3,878 字符
- `zhuShouRiZhiDlg.ts` — 3,447 字符

## 7. 内容完全相同的模块（共 107 个）

`AStarPath.ts`、`ActionComponent.ts`、`ActionComponentEx.ts`、`ActivityAreaEx.ts`、`ActivityBtn.ts`、`AuctionRecordInfoItem.ts`、`AuctionRecordInfoView.ts`、`AuctionSellInfoView.ts`、`AutoReleasePool.ts`、`BaseTips.ts`、`BatchRepateItems.ts`、`BianQiangGuideDlg.ts`、`BinManager.ts`、`BonFireSkillCell.ts`、`Bresenham.ts`、`CDManager.ts`、`ChatBullet.ts`、`ChatTargetDlg.ts`、`ChatWupinDlg.ts`、`ChuanShuoPiFuItem.ts`、`CommonTimerBlockDlg.ts`、`CommonTipsDlg.ts`、`CountDownDlg.ts`、`DataItemBatchLayout.ts`、`DlgMoveComponent.ts`、`DragDropManager.ts`、`FashionTips.ts`、`FlashSpine.ts`、`FrameData.ts`、`FriendBlackListView.ts`、`FubenNotRewardDlg.ts`、`FubenPwdDlg.ts`、`FubenSweepDlg.ts`、`GonglueDlg.ts`、`GuiNaShowReward.ts`、`GuildGatherDlg.ts`、`HeadBase.ts`、`HeadItem.ts`、`HuanSuitPreviewDlg.ts`、`ITweenOpt.ts`、`ItemMenusDlg.ts`、`ItemSpecialTips.ts`、`LimitTimeGiftDlgUI.ts`、`LoaderManager.ts`、`MainUIRightMsg.ts`、`MapControl.ts`、`Md5.ts`、`MonsterDeadEff.ts`、`MountLegendItem.ts`、`MountPopDlg.ts`、`MsgBottomCenterComp.ts`、`MsgFollowMouseComp.ts`、`MyByteArray.ts`、`MyRef.ts`、`MyRichText.ts`、`MyScrollBar.ts`、`MySocket.ts`、`MyTween.ts`、`MyWebview.ts`、`NetData.ts`、`NewYearDlg.ts`、`PageComponent2.ts`、`PageComponentItem.ts`、`PageScrollPage.ts`、`ParabolaComp.ts`、`PiLiangUseItem.ts`、`PingfenItem.ts`、`QiangHuaAllAttrDlg.ts`、`QuickBarManager.ts`、`RankManager.ts`、`ReliveComDlg.ts`、`Relogin.ts`、`RichScrollComp.ts`、`SafeClick.ts`、`SelectionDlg.ts`、`SelectionHuanDlg.ts`、`ShowMonsterDropDlg.ts`、`Singleton.ts`、`SingletonManager.ts`、`SkillEditItem.ts`、`SkillEditorDlg.ts`、`SkillMapEffect.ts`、`SkillOrderTalentDlg.ts`、`SocketManager.ts`、`SpringRedDlg.ts`、`SpriteFrameComponent.ts`、`TF.ts`、`TFPos.ts`、`TalentTips.ts`、`TimeDownDlg.ts`、`TimeManager.ts`、`TipsDlg.ts`、`TipsManager.ts`、`TitleTips.ts`、`ToggleBindSubComp.ts`、`TopPopup.ts`、`TuijianGuajiBtnView.ts`、`TweenPos.ts`、`UIDressComp.ts`、`UIEffectComp.ts`、`UseAnimDlg.ts`、`WaiGuanDlg.ts`、`WheelControl.ts`、`XunHuanManager.ts`、`ZhandouPingfenManager.ts`、`ZiDongJinShiDlg.ts`、`gamepb.mjs_cjs=&original=.js`。

## 8. 对后续项的预告（计数参考，非补丁判定）

| 模式 | APK | 热更 | 关联 |
|---|---|---|---|
| `reqProtoMap.set` | 226 | 727 | 第 2 项：新消息清单 |
| `respProtoMap.set` | 303 | 1064 | 第 2 项：新消息清单 |
| `static initNative(){` | 1 | 1 | 第 3 项：补丁锚点 |
| `dispatch anchor` | 1 | 1 | 第 3 项：dispatch 补丁 |
| `CDN split anchor` | 1 | 0 | 第 3 项：CDN 双基址 |
| `remote_data/` | 1 | 1 | 第 3 项：双基址 |
| `remote_res/` | 1 | 1 | 第 3 项：双基址 |
| `GUIDE_ANCHOR` | 1 | 0 | 第 3 项：引导补丁 6 |
| `showGuideView("zhiyinfirstboss")` | 0 | 1 | 第 3 项：引导补丁 6 需重写 |

- 第 2 项：`reqProtoMap.set` 226→727、`respProtoMap.set` 303→1064，与 `proto/msgmap.json`（226/303）比对即为 P2 的真实剩余面。
- 第 3 项：`static initNative()`、dispatch、双基址锚点计数两版一致（仍在）；但引导补丁 6 的 `GUIDE_ANCHOR` 与字面量 `showGuideView("zhiyinfirstboss")` 已变，需按新代码重写后再验证热更加载。

## 9. 方法与口径 / 已知限制

- 拆分：以 `System.register("chunks:///_virtual/<Name>.ts")` 起点切分，每个模块体 = 起点到下一个起点（最后一个到文件末尾）。
- 末尾 1 个匿名 `System.register(mid,[cid],...)` 无源名，沿用旧工具口径并入最后一个具名模块（`ZunXiangView.ts`）；两版该尾部相同（sha `4043b663e25a1139`），不产生虚假 diff。
- 逐字节 roundtrip：所有模块体顺序拼接 == 原文件（脚本内 `assert`）。
- `sha256` 取正文 UTF-8 的前 16 个 hex 字符，仅用于相等判定；`chars` 为字符数、`bytes` 为 UTF-8 字节数。
- 「内容变化」= 同名模块 sha 不同；可能来自真实逻辑改动，也可能来自构建期注入/打包顺序，需按模块单独看。
- 全部为静态结论；`client-hot/`、`client-js/` 均为可再生产物（gitignored）。
