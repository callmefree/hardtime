# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 43 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**156** 条
- 客户端实测发过：**114** 条，其中已实现 114 条、未实现 0 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9703 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1528 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 918 |
| 3 | `IdMsg` | `LoginPlayerRes` | 902 |
| 13 | `MoveReq` | `MoveReq` | 537 |
| 734 | `IntMsg` | `IntStrMsgList` | 392 |
| 731 | `（无请求体）` | `QDInfo` | 284 |
| 151 | `IntMsg` | `YJListInfo` | 254 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 232 |
| 684 | `（无请求体）` | `StablesResp` | 231 |
| 682 | `IntMsg` | `StablesInfoResp` | 231 |
| 736 | `（无请求体）` | `FundInfo` | 208 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 207 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 207 |
| 743 | `（无请求体）` | `NewYearInfo` | 207 |
| 746 | `（无请求体）` | `NianShouInfo` | 207 |
| 621 | `（无请求体）` | `MingRenTangRes` | 185 |
| 377 | `（无请求体）` | `HaoYouListResp` | 169 |
| 494 | `IntMsg` | `ZunxiangInfo` | 150 |
| 221 | `（无请求体）` | `SCInfoList` | 146 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 145 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 143 |
| 223 | `（无请求体）` | `SCInfoList` | 141 |
| 356 | `（无请求体）` | `PushMessageResps` | 140 |
| 401 | `IntMsg` | `BossPanelResp` | 140 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 140 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 138 |
| 7 | `（无请求体）` | `—` | 133 |
| 23 | `（无请求体）` | `—` | 133 |
| 696 | `（无请求体）` | `HuanHuaResp` | 133 |
| 495 | `（无请求体）` | `IntStrList` | 123 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 116 |
| 35 | `LoginAuthReq` | `—` | 87 |
| 732 | `IntStrMsg` | `IntStrs` | 74 |
| 493 | `IntMsg` | `IntStrList` | 67 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 64 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 737 | `Int2Msg` | `IntStrs` | 48 |
| 492 | `Int3Msg` | `Int2Strs` | 46 |
| 321 | `IdMsg` | `CopyMapMonster` | 45 |
| 222 | `SImap` | `Int4StrMsg` | 36 |
| 52 | `EquipPutOnReq` | `—` | 35 |
| 53 | `StrengthReq` | `StrengthResp` | 34 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 34 |
| 301 | `RoomConditions` | `RoomList` | 33 |
| 421 | `IdMsg` | `IntStr2Msg` | 31 |
| 422 | `IdMsg` | `IdStrs` | 31 |
| 6 | `UseItemReq` | `—` | 31 |
| 22 | `ReliveReq` | `ReliveResp` | 28 |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 28 |
| 323 | `IdMsg` | `MapBossInfo` | 27 |
| 681 | `（无请求体）` | `IntMsg` | 27 |
| 163 | `PMSearch` | `PaiMaiList` | 27 |
| 240 | `IntStrMsg` | `MemberListResp` | 27 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 27 |
| 81 | `IdMsg` | `—` | 26 |
| 683 | `IntStrMsg` | `—` | 26 |
| 224 | `SImap` | `Int3StrMsg` | 26 |
| 51 | `EquipTakeOffReq` | `—` | 25 |
| 451 | `（无请求体）` | `QDInfo` | 25 |
| 491 | `IntMsg` | `FundInfo` | 25 |
| 170 | `IdMsg` | `SJShowReq` | 25 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 25 |
| 166 | `IntMsg` | `PaiMaiList` | 25 |
| 162 | `AuctionBuyReq` | `—` | 25 |
| 82 | `IdMsg` | `—` | 24 |
| 209 | `IdMsg` | `—` | 24 |
| 735 | `IntStrMsg` | `IntMsg` | 24 |
| 750 | `IntMsg` | `FundInfo` | 24 |
| 161 | `IdMsg` | `PaiMaiList` | 24 |
| 263 | `IntMsg` | `GuildLogInfo` | 24 |
| 102 | `IdMsg` | `BoxOpenResp` | 23 |
| 155 | `IntStrMsg` | `YJInfo2` | 23 |
| 152 | `IntStrMsg` | `ItemsResp` | 23 |
| 226 | `Int2Msg` | `SMshopInfo` | 23 |
| 227 | `SImap` | `Int4StrMsg` | 23 |
| 452 | `IntStrMsg` | `IdsMsg` | 23 |
| 453 | `IdMsg` | `IdsMsg` | 23 |
| 259 | `（无请求体）` | `Str2MsgList` | 23 |
| 182 | `IdMsg` | `—` | 22 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 21 |
| 258 | `（无请求体）` | `JuanxianResp` | 21 |
| 264 | `（无请求体）` | `PushMessageResps` | 20 |
| 239 | `IntMsg` | `—` | 20 |
| 249 | `Int2Msg` | `Int2Msg` | 20 |
| 251 | `IntStrs` | `—` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 351 | `LiaotianReq` | `IntStrs` | 19 |
| 371 | `IntStrs` | `AddHaoYouResp` | 18 |
| 375 | `IntStrs` | `HaoYouDealResp` | 18 |
| 373 | `IntStrMsg` | `IntStrMsg` | 18 |
| 237 | `Str2Msg` | `—` | 17 |
| 302 | `CreateRoom` | `Room` | 16 |
| 303 | `IdMsg` | `Room` | 16 |
| 305 | `JoinRoom` | `—` | 16 |
| 309 | `StartGame` | `—` | 16 |
| 311 | `（无请求体）` | `Room` | 16 |
| 248 | `（无请求体）` | `—` | 16 |
| 265 | `（无请求体）` | `—` | 15 |
| 266 | `IdMsg` | `IntStrMsgList` | 14 |
| 270 | `（无请求体）` | `ItemsResp` | 14 |
| 271 | `IntStrMsg` | `IntStrMsg` | 14 |
| 273 | `IdMsg` | `IdMsg` | 14 |
| 275 | `IdMsg` | `ArenaRankInfo` | 13 |
| 214 | `IdMsg` | `—` | 5 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 39 | `IdMsg` | `IdMsg` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 63 | `IntStrMsg` | `UpgradeResp` | 1 |
| 54 | `IntMsg` | `Int2Msg` | 1 |
| 171 | `PMSearch` | `PaiMaiList` | 1 |
| 169 | `（无请求体）` | `RecordsList` | 1 |

### 已实现但客户端本次没发过

- 27 `IdMsg` → `PlayersRes`
- 38 `IdMsg` → `—`
- 58 `IntMsg` → `IntMsg`
- 62 `Id2Msg` → `Id2Msg`
- 64 `IntStrMsg` → `RefineResp`
- 83 `IdMsg` → `—`
- 101 `IntMsg` → `Boxjf`
- 153 `IntStrMsg` → `IntMsg`
- 189 `IntStrMsg` → `IntStrMsg`
- 190 `IntMsg` → `IntMsg`
- 191 `IdMsg` → `IdMsg`
- 192 `IntMsg` → `IntMsg`
- 232 `IntStrMsg` → `—`
- 253 `IntStrMsg` → `BangPaiListResp`
- 267 `IdsMsg` → `—`
- 269 `IdMsg` → `IdMsg`
- 272 `IdMsg` → `IdMsg`
- 304 `JoinRoom` → `—`
- 306 `KickRoom` → `—`
- 307 `KickRoom` → `—`
- 308 `—` → `KickRoom`
- 310 `RoomMatch` → `—`
- 312 `IntStrMsg` → `—`
- 313 `IdMsg` → `ApplyRoom`
- 316 `IntStrMsg` → `IntStrMsg`
- 374 `—` → `IntStrMsg`
- 376 `—` → `HaoYouDealResp`
- 380 `—` → `Int2StrMsg`
- 402 `IntMsg` → `IntMsg`
- 498 `IntMsg` → `IntMsg`
- 500 `IdMsg` → `IdMsg`
- 632 `—` → `ArenaRankInfo`
- 634 `Int2Msg` → `ArenaRankInfo`
- 635 `Id2Msg` → `ArenaRankInfo`
- 636 `—` → `ChallengeLog`
- 637 `—` → `CombatLogList`
- 638 `IdMsg` → `FightResult`
- 640 `—` → `ArenaRankStatus`
- 642 `IdMsg` → `IdMsg`
- 643 `—` → `ArenaShengYaStatus`
- 701 `RoomConditions` → `RoomList`
- 748 `IntMsg` → `IntMsg`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|

## 完全没实现也没见过的

共 113 条，见 `proto/msgmap.json` 的 `req` 键。
