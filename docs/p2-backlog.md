# P2 待办清单（未实现的 C2S，按客户端模块归类）

> 由 `node tools/backlog.mjs` 生成。`seen` = 抓包里该消息出现次数；`空包` = 响应只有 repeated 字段，全空编码为 0 字节（客户端会当 null，所以要么给至少一条真实数据，要么干脆不回）。
>
> ⚠️ **本表为 71-handler 时代历史快照**（未实现 245 条）。M2（2026-11-15）复核当前 `handlers=145 / 客户端实测 C2S 114 全实现 / seenTodo=0`；表中「空包」9 条 + `321` 均已有专属 handler。原文保留供溯源，见 `docs/config-fit-m2.md` 第 6 节。

- 未实现：**245** 条（其中客户端实测发过 **7** 条）
- 涉及客户端模块：**82** 个

## ChatManager（4 条，seen 108）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 356 | `（无请求体）` | `PushMessageResps` | 108 | 是 |  |
| 264 | `（无请求体）` | `PushMessageResps` | 0 | 是 |  |
| 351 | `LiaotianReq` | `IntStrs` | 0 |  |  |
| 379 | `IdMsg` | `HaoYouLiaoTianLog` | 0 |  |  |

## BossManager（1 条，seen 108）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 401 | `IntMsg` | `BossPanelResp` | 108 | 是 |  |

## TeamFubenManager（2 条，seen 108）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 721 | `（无请求体）` | `TeamFuBenStatus` | 108 | 是 |  |
| 703 | `IdMsg` | `Room` | 0 |  |  |

## SocialManager（1 条，seen 101）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 377 | `（无请求体）` | `HaoYouListResp` | 101 | 是 |  |

## HuanhuaManager（1 条，seen 101）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 696 | `（无请求体）` | `HuanHuaResp` | 101 |  | MainManager |

## QuickBarManager（1 条，seen 46）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 | 是 |  |

## FubenMeetingView（3 条，seen 3）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 | 是 | FubenQingJiaoDlg |
| 301 | `RoomConditions` | `RoomList` | 0 |  |  |
| 701 | `RoomConditions` | `RoomList` | 0 |  |  |

## （客户端未引用）（115 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 4 | `（无请求体）` | `LoginPlayerExtendRes` | 0 |  |  |
| 10 | `（无请求体）` | `ItemsChangeResp` | 0 |  |  |
| 11 | `（无请求体）` | `AttributeChangeResp` | 0 |  |  |
| 15 | `（无请求体）` | `CurrencyChangeResp` | 0 |  |  |
| 16 | `（无请求体）` | `AroundPlayer` | 0 | 是 |  |
| 17 | `（无请求体）` | `AroundMonster` | 0 | 是 |  |
| 18 | `（无请求体）` | `AroundItem` | 0 |  |  |
| 19 | `（无请求体）` | `PositionResp` | 0 |  |  |
| 20 | `（无请求体）` | `ErrorMsg` | 0 |  |  |
| 21 | `（无请求体）` | `IdsMsg` | 0 | 是 |  |
| 24 | `（无请求体）` | `ParamChangeResp` | 0 |  |  |
| 26 | `（无请求体）` | `AroundTrap` | 0 | 是 |  |
| 28 | `（无请求体）` | `IdMsg` | 0 |  |  |
| 31 | `（无请求体）` | `AroundTrap` | 0 | 是 |  |
| 32 | `（无请求体）` | `ItemsResp` | 0 |  |  |
| 33 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 34 | `（无请求体）` | `PlayerStyle` | 0 |  |  |
| 36 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 37 | `（无请求体）` | `MapChangeRes` | 0 |  |  |
| 42 | `（无请求体）` | `CrossRequest` | 0 |  |  |
| 44 | `（无请求体）` | `ItemsResp` | 0 |  |  |
| 65 | `（无请求体）` | `DecomposeSet` | 0 |  |  |
| 84 | `（无请求体）` | `CardInfo` | 0 |  |  |
| 86 | `（无请求体）` | `AttrStatisticsResp` | 0 | 是 |  |
| 112 | `（无请求体）` | `BuffResp` | 0 |  |  |
| 113 | `（无请求体）` | `IdsMsg` | 0 | 是 |  |
| 114 | `（无请求体）` | `Id2Msg` | 0 |  |  |
| 115 | `（无请求体）` | `IdsMsg` | 0 | 是 |  |
| 116 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 117 | `（无请求体）` | `Int2StrMsg` | 0 |  |  |
| 156 | `（无请求体）` | `YJListInfo` | 0 |  |  |
| 181 | `（无请求体）` | `SkillMsg` | 0 |  |  |
| 183 | `IdMsg` | `TalentMsg` | 0 |  |  |
| 185 | `IdMsg` | `IntMsg` | 0 |  |  |
| 186 | `SkillQuick` | `SkillQuick` | 0 |  |  |
| 187 | `SkillQuick` | `SkillQuick` | 0 |  |  |
| 193 | `（无请求体）` | `SkillsMsg` | 0 | 是 |  |
| 194 | `IdMsg` | `Id2Msg` | 0 |  |  |
| 197 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 202 | `（无请求体）` | `LootAllocationList` | 0 |  |  |
| 205 | `（无请求体）` | `AllocationLog` | 0 |  |  |
| 206 | `（无请求体）` | `AllocationRst` | 0 |  |  |
| 208 | `（无请求体）` | `LAItemInfo` | 0 |  |  |
| 213 | `（无请求体）` | `AllocationRewardsResp` | 0 | 是 |  |
| 225 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 234 | `（无请求体）` | `BangPaiInfoChangeResp` | 0 |  |  |
| 235 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 236 | `（无请求体）` | `MemberInfoChangeResp` | 0 |  |  |
| 242 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 244 | `（无请求体）` | `IdMsg` | 0 |  |  |
| 252 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 255 | `（无请求体）` | `BangPaiListResp` | 0 | 是 |  |
| 278 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 280 | `（无请求体）` | `GuildBossMapEndMsg` | 0 |  |  |
| 308 | `（无请求体）` | `KickRoom` | 0 |  |  |
| 311 | `（无请求体）` | `Room` | 0 |  |  |
| 315 | `（无请求体）` | `SImap` | 0 |  |  |
| 318 | `（无请求体）` | `CopyMapResultResp` | 0 |  |  |
| 331 | `（无请求体）` | `TeamOtherReward` | 0 |  |  |
| 352 | `（无请求体）` | `LiaotianRes` | 0 |  |  |
| 353 | `（无请求体）` | `IntStrs` | 0 |  |  |
| 354 | `（无请求体）` | `IdMsg` | 0 |  |  |
| 372 | `（无请求体）` | `NoticeHaoYouResp` | 0 |  |  |
| 374 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 376 | `（无请求体）` | `HaoYouDealResp` | 0 |  |  |
| 380 | `（无请求体）` | `Int2StrMsg` | 0 |  |  |
| 405 | `（无请求体）` | `Int2StrMsg` | 0 |  |  |
| 406 | `（无请求体）` | `GuaJiLog` | 0 |  |  |
| 407 | `（无请求体）` | `GuJiStatistics` | 0 |  |  |
| 408 | `（无请求体）` | `ItemInfo` | 0 |  |  |
| 423 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 428 | `（无请求体）` | `IdMsg` | 0 |  |  |
| 475 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 478 | `（无请求体）` | `Int2StrMsg` | 0 |  |  |
| 479 | `（无请求体）` | `IdsMsg` | 0 | 是 |  |
| 480 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 499 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 524 | `（无请求体）` | `WaiGuans` | 0 |  |  |
| 531 | `（无请求体）` | `RedPoint` | 0 | 是 |  |
| 563 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 572 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 573 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 574 | `（无请求体）` | `SkillInfo` | 0 |  |  |
| 592 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 593 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 594 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 595 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 596 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 597 | `（无请求体）` | `XinBingInfo` | 0 |  |  |
| 601 | `（无请求体）` | `TimeGiftInfo` | 0 | 是 |  |
| 602 | `（无请求体）` | `TimeGiftInfo` | 0 | 是 |  |
| 612 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 623 | `（无请求体）` | `MingRenTangInfo` | 0 |  |  |
| 637 | `（无请求体）` | `CombatLogList` | 0 | 是 |  |
| 640 | `（无请求体）` | `ArenaRankStatus` | 0 |  |  |
| 643 | `（无请求体）` | `ArenaShengYaStatus` | 0 |  |  |
| 653 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 654 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 655 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 656 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 657 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 658 | `（无请求体）` | `Accepttask` | 0 |  |  |
| 659 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 660 | `（无请求体）` | `Int2Msg` | 0 |  |  |
| 661 | `（无请求体）` | `Int4StrMsg` | 0 |  |  |
| 667 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 668 | `（无请求体）` | `FishCountInfo` | 0 | 是 |  |
| 671 | `（无请求体）` | `Int4StrMsg` | 0 |  |  |
| 695 | `Str2Msg` | `Str2Msg` | 0 |  |  |
| 708 | `（无请求体）` | `KickRoom` | 0 |  |  |
| 711 | `（无请求体）` | `Room` | 0 |  |  |
| 722 | `（无请求体）` | `Int4StrMsg` | 0 |  |  |
| 733 | `（无请求体）` | `IntStrMsg` | 0 |  |  |
| 751 | `（无请求体）` | `NianShouSettleMsg` | 0 |  |  |
| 753 | `（无请求体）` | `IntMsg` | 0 |  |  |

## PlayerMenuManager（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 25 | `Str2Msg` | `ViewPlayer` | 0 |  |  |
| 247 | `（无请求体）` | `IdMsg` | 0 |  |  |
| 373 | `IntStrMsg` | `IntStrMsg` | 0 |  | SocialManager |

## HomeEnterDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 27 | `IdMsg` | `PlayersRes` | 0 | 是 |  |

## BugDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 40 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## QiangHuaLianSuoDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 54 | `IntMsg` | `Int2Msg` | 0 |  |  |

## EquipTipsBodyBigView（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 56 | `Int2StrMsg` | `IntMsg` | 0 |  | EquipTipsBodyView |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 0 |  | EquipTipsBodyView, GuildEquipDlg |
| 269 | `IdMsg` | `IdMsg` | 0 |  | EquipTipsBodyView, GuildEquipDlg |

## ItemManager（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 57 | `MoveItemReq` | `MoveItemReq` | 0 |  |  |

## RoleZhuangBeiView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 58 | `IntMsg` | `IntMsg` | 0 |  |  |

## JingzaoDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 61 | `ForgeReq` | `ForgeResp` | 0 |  | JingzaoView |
| 62 | `Id2Msg` | `Id2Msg` | 0 |  | JingzaoView |

## EquipUpgradeDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 63 | `IntStrMsg` | `UpgradeResp` | 0 |  | EquipUpgradeView |
| 64 | `IntStrMsg` | `RefineResp` | 0 |  | EquipUpgradeView |

## CangPingShouJiView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 85 | `IdMsg` | `CardSjResp` | 0 |  |  |

## AuctionManager（7 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 161 | `IdMsg` | `PaiMaiList` | 0 |  |  |
| 163 | `PMSearch` | `PaiMaiList` | 0 |  |  |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 0 |  |  |
| 166 | `IntMsg` | `PaiMaiList` | 0 |  |  |
| 169 | `（无请求体）` | `RecordsList` | 0 | 是 |  |
| 170 | `IdMsg` | `SJShowReq` | 0 |  |  |
| 171 | `PMSearch` | `PaiMaiList` | 0 |  |  |

## SkillInfoDlgUI（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 189 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## MapManager（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 190 | `IntMsg` | `IntMsg` | 0 |  | VocationTalentView |
| 191 | `IdMsg` | `IdMsg` | 0 |  | VocationTalentDlgUI |
| 192 | `IntMsg` | `IntMsg` | 0 |  | VocationTalentView |

## SkillPreSetItem（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 196 | `Int2Msg` | `SkillUseRes` | 0 |  | SkillPresetView |
| 198 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## XiYouBossDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 215 | `IdMsg` | `IntMsg` | 0 |  |  |

## GuildUpLvUI（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 238 | `（无请求体）` | `IntStrMsg` | 0 |  |  |

## GuildInfoView（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 240 | `IntStrMsg` | `MemberListResp` | 0 |  | GuildJuanXianUI, GuildOtherInfoDlg |
| 259 | `（无请求体）` | `Str2MsgList` | 0 | 是 | GuildJuanXianUI |
| 279 | `IdMsg` | `AccPlayerInfo` | 0 |  | GuildOtherInfoDlg, SpringHarmDlg |

## GuildApplyListDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 249 | `Int2Msg` | `Int2Msg` | 0 |  |  |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 0 | 是 | GuildInfoView, GuildManager |

## GuildListView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 253 | `IntStrMsg` | `BangPaiListResp` | 0 | 是 |  |

## GuildJuanXianUI（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 258 | `（无请求体）` | `JuanxianResp` | 0 |  |  |

## GuildSkillsViewUI（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 262 | `IdMsg` | `IntStrMsg` | 0 |  |  |
| 266 | `IdMsg` | `IntStrMsgList` | 0 | 是 |  |

## GuildDongTaiDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 263 | `IntMsg` | `GuildLogInfo` | 0 | 是 | GuildInfoView |

## GuildCangKuView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 270 | `（无请求体）` | `ItemsResp` | 0 |  |  |

## GuildBossDlg（5 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 271 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |
| 272 | `IdMsg` | `IdMsg` | 0 |  |  |
| 273 | `IdMsg` | `IdMsg` | 0 |  |  |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 0 | 是 | GuildManager |
| 275 | `IdMsg` | `ArenaRankInfo` | 0 |  |  |

## GuildBossHarmDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 276 | `IdMsg` | `BangPaiBossLog` | 0 | 是 |  |
| 281 | `Id2Msg` | `AccPlayerInfo` | 0 |  |  |

## FubenView（4 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 277 | `（无请求体）` | `BangPaiBossMap` | 0 |  |  |
| 319 | `IdMsg` | `Int2Msg` | 0 |  | TeamMapFubenView |
| 320 | `IdMsg` | `CopyMapViewPlayer` | 0 |  |  |
| 752 | `（无请求体）` | `NianShouMapMsg` | 0 |  |  |

## FubenCreateRoom2Dlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 302 | `CreateRoom` | `Room` | 0 |  | FubenCreateRoomDlg |

## FubenManager（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 303 | `IdMsg` | `Room` | 0 |  |  |

## FubenApplyDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 313 | `IdMsg` | `ApplyRoom` | 0 | 是 | FubenRoomDlg |
| 316 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## FubenEnterDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 317 | `（无请求体）` | `IntMsg` | 0 |  |  |

## FubenRoomDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 327 | `（无请求体）` | `AroundPlayer` | 0 | 是 |  |

## TeamFuBenLookPlayer（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 330 | `IdMsg` | `TeamFuBenPlayer` | 0 |  | TeamMapFubenView |

## ChatTargetDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 355 | `IdMsg` | `Str2Msg` | 0 |  |  |

## FriendItem（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 371 | `IntStrs` | `AddHaoYouResp` | 0 |  | PlayerMenuManager, SocialManager |
| 375 | `IntStrs` | `HaoYouDealResp` | 0 |  | FriendView, SocialManager |

## FriendView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 378 | `IntStrMsg` | `SearchHaoYouResp` | 0 |  |  |

## RankManager（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 391 | `IntMsg` | `RankResp` | 0 |  |  |

## TuoGuanGuaJiDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 402 | `IntMsg` | `IntMsg` | 0 |  | TuoGuanInfoDlg |
| 403 | `GuaJiSet` | `GuaJiSet` | 0 |  |  |

## TuoGuanBagDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 409 | `IntMsg` | `ItemsResp` | 0 |  |  |

## MeiRiRenWuDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 425 | `IntMsg` | `IdsMsg` | 0 | 是 |  |

## ZhanLingDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 427 | `Int2Msg` | `IntStrs` | 0 |  |  |

## DianJinDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 472 | `IntStrMsg` | `BindMoneyInfo` | 0 |  |  |

## RechargeManager（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 474 | `Int3Str3Msg` | `IdMsg` | 0 |  |  |

## RechargePopDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 476 | `Int2Str2Msg` | `IdMsg` | 0 |  |  |

## DaShiGuanUpLvDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 481 | `Embassy` | `DomateReturn` | 0 |  | EquipTipsBodyBigView, EquipTipsBodyView |

## ZunXiangView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 498 | `IntMsg` | `IntMsg` | 0 |  |  |

## LiBaoView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 500 | `IdMsg` | `IdMsg` | 0 |  |  |

## HuozhanDlg（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 501 | `Int2Msg` | `Str2Msg` | 0 |  |  |
| 502 | `IntStr2Msg` | `Str2Msg` | 0 |  |  |
| 504 | `（无请求体）` | `HuoZhanInfo` | 0 | 是 |  |

## FubenBossTreasureDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 541 | `IdMsg` | `IntStrMsg` | 0 |  | SkillControl |

## SkillControl（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 542 | `IdMsg` | `IdMsg` | 0 |  |  |
| 543 | `IdMsg` | `IdMsg` | 0 |  |  |

## ChenYiDlg（3 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 561 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 562 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 564 | `（无请求体）` | `Int2Msg` | 0 |  |  |

## BonFireDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 571 | `（无请求体）` | `GouHuoMsg` | 0 |  |  |

## XunlianUpDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 581 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 582 | `（无请求体）` | `IntMsg` | 0 |  |  |

## XbTrainDlgUI（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 591 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## MaoXainDlgUI（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 611 | `IdMsg` | `IdMsg` | 0 |  |  |

## ArenaSignUpDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 632 | `（无请求体）` | `ArenaRankInfo` | 0 |  |  |

## ArenaBattleView（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 634 | `Int2Msg` | `ArenaRankInfo` | 0 |  | ArenaFightDlg |
| 638 | `IdMsg` | `FightResult` | 0 |  |  |

## ArenaFightDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 635 | `Id2Msg` | `ArenaRankInfo` | 0 |  |  |

## ArenaRiZhiDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 636 | `（无请求体）` | `ChallengeLog` | 0 | 是 |  |
| 642 | `IdMsg` | `IdMsg` | 0 |  |  |

## XunHuanDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 651 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## GuiNaRankDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 662 | `（无请求体）` | `GuiNaRankInfo` | 0 |  |  |

## FishRankDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 665 | `（无请求体）` | `GuiNaRankInfo` | 0 |  |  |

## NewYearDuiHuanView（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 672 | `IntMsg` | `NewYearInfo` | 0 |  | NewYearLiBaoView, NewYearQianDaoView |

## NewYearBuyCount（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 673 | `Int2StrMsg` | `IntMsg` | 0 |  | NewYearDuiHuanView, NewYearLiBaoView, NewYearQianDaoView |

## UnlockHuanDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 691 | `HuanHuaUnlock` | `IdMsg` | 0 |  |  |

## HuanCollectRewardDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 693 | `IdMsg` | `IdMsg` | 0 |  |  |

## HuanhuaPlan（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 694 | `IntStrList` | `IdMsg` | 0 |  |  |

## TeamFubenCreateRoomDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 702 | `CreateRoom` | `Room` | 0 |  |  |

## TeamFubenApplyDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 713 | `IdMsg` | `ApplyRoom` | 0 | 是 | TeamFubenRoomDlg |
| 714 | `IntStrMsg` | `IntStrMsg` | 0 |  |  |

## TeamFubenEnterDlg（2 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 715 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 720 | `Str2Msg` | `AroundPlayer` | 0 | 是 | TeamFubenRoomDlg |

## TeamFubenRoomDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 717 | `（无请求体）` | `AroundPlayer` | 0 | 是 |  |

## SpringPrizeDrawDlg（4 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 738 | `（无请求体）` | `ZhuanPanInfo` | 0 |  |  |
| 740 | `IdMsg` | `IdMsg` | 0 |  |  |
| 741 | `（无请求体）` | `IntMsg` | 0 |  |  |
| 742 | `IntMsg` | `IdMsg` | 0 |  |  |

## SpringSelBigPrizeDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 739 | `（无请求体）` | `IntStrMsgList` | 0 | 是 |  |

## SpringNianShouDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 748 | `IntMsg` | `IntMsg` | 0 |  |  |

## SpringHarmDlg（1 条，seen 0）

| msgId | 请求 | 响应 | seen | 空包 | 其它调用方 |
|---|---|---|---|---|---|
| 749 | `（无请求体）` | `ArenaRankInfo` | 0 |  | SpringNianShouDlg |

---

## 建议的推进顺序

1. **装备深化**：`JingzaoDlg`(精造) / `EquipUpgradeDlg`(升级) / `QiangHuaLianSuoDlg`(强化连锁) / `ItemManager` —— 直接挂在已有背包与装备穿上，配置表（`EquipUpgradeData` 等）已经在 `server/data/config/`。
2. **拍卖行**：`AuctionManager` 7 条 —— 主城建筑已定位 `(360,1070)`，单机可以给一个「只有自己的挂单」的极简实现。
3. **聊天/好友**：`ChatManager`(4) + `SocialManager`(1) + `HomeEnterDlg` —— 单机可做本地频道与假好友列表。
4. **组队副本**：`TeamFubenManager`(2) + `FubenMeetingView`(3) —— 单机退化成「单人房间」，协议照发。
5. **幻化**：`HuanhuaManager`(1)，依赖外观配置，优先级低。
6. **115 条「客户端未引用」**：这些只有响应类型、客户端从不发对应请求，属于服务端主动推送或弃用消息，等前面系统铺开后再按需补。
