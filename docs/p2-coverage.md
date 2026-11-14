# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 35 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**123** 条
- 客户端实测发过：**107** 条，其中已实现 106 条、未实现 1 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9551 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1496 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 485 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 3 | `IdMsg` | `LoginPlayerRes` | 470 |
| 734 | `IntMsg` | `IntStrMsgList` | 372 |
| 151 | `IntMsg` | `YJListInfo` | 238 |
| 731 | `（无请求体）` | `QDInfo` | 232 |
| 684 | `（无请求体）` | `StablesResp` | 203 |
| 682 | `IntMsg` | `StablesInfoResp` | 203 |
| 736 | `（无请求体）` | `FundInfo` | 192 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 191 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 191 |
| 743 | `（无请求体）` | `NewYearInfo` | 191 |
| 746 | `（无请求体）` | `NianShouInfo` | 191 |
| 621 | `（无请求体）` | `MingRenTangRes` | 181 |
| 494 | `IntMsg` | `ZunxiangInfo` | 136 |
| 221 | `（无请求体）` | `SCInfoList` | 132 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 132 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 131 |
| 377 | `（无请求体）` | `HaoYouListResp` | 131 |
| 223 | `（无请求体）` | `SCInfoList` | 127 |
| 356 | `（无请求体）` | `PushMessageResps` | 126 |
| 401 | `IntMsg` | `BossPanelResp` | 126 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 126 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 126 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 124 |
| 495 | `（无请求体）` | `IntStrList` | 121 |
| 7 | `（无请求体）` | `—` | 119 |
| 23 | `（无请求体）` | `—` | 119 |
| 696 | `（无请求体）` | `HuanHuaResp` | 119 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 114 |
| 35 | `LoginAuthReq` | `—` | 85 |
| 493 | `IntMsg` | `IntStrList` | 65 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 52 |
| 732 | `IntStrMsg` | `IntStrs` | 38 |
| 321 | `IdMsg` | `CopyMapMonster` | 30 |
| 222 | `SImap` | `Int4StrMsg` | 24 |
| 323 | `IdMsg` | `MapBossInfo` | 24 |
| 737 | `Int2Msg` | `IntStrs` | 24 |
| 53 | `StrengthReq` | `StrengthResp` | 22 |
| 492 | `Int3Msg` | `Int2Strs` | 22 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 421 | `IdMsg` | `IntStr2Msg` | 19 |
| 422 | `IdMsg` | `IdStrs` | 19 |
| 52 | `EquipPutOnReq` | `—` | 19 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 18 |
| 681 | `（无请求体）` | `IntMsg` | 15 |
| 163 | `PMSearch` | `PaiMaiList` | 15 |
| 81 | `IdMsg` | `—` | 14 |
| 683 | `IntStrMsg` | `—` | 14 |
| 224 | `SImap` | `Int3StrMsg` | 14 |
| 51 | `EquipTakeOffReq` | `—` | 13 |
| 451 | `（无请求体）` | `QDInfo` | 13 |
| 491 | `IntMsg` | `FundInfo` | 13 |
| 170 | `IdMsg` | `SJShowReq` | 13 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 13 |
| 166 | `IntMsg` | `PaiMaiList` | 13 |
| 162 | `AuctionBuyReq` | `—` | 13 |
| 22 | `ReliveReq` | `ReliveResp` | 12 |
| 6 | `UseItemReq` | `—` | 12 |
| 82 | `IdMsg` | `—` | 12 |
| 209 | `IdMsg` | `—` | 12 |
| 735 | `IntStrMsg` | `IntMsg` | 12 |
| 750 | `IntMsg` | `FundInfo` | 12 |
| 161 | `IdMsg` | `PaiMaiList` | 12 |
| 240 | `IntStrMsg` | `MemberListResp` | 12 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 12 |
| 102 | `IdMsg` | `BoxOpenResp` | 11 |
| 155 | `IntStrMsg` | `YJInfo2` | 11 |
| 152 | `IntStrMsg` | `ItemsResp` | 11 |
| 226 | `Int2Msg` | `SMshopInfo` | 11 |
| 227 | `SImap` | `Int4StrMsg` | 11 |
| 452 | `IntStrMsg` | `IdsMsg` | 11 |
| 453 | `IdMsg` | `IdsMsg` | 11 |
| 182 | `IdMsg` | `—` | 10 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 9 |
| 301 | `RoomConditions` | `RoomList` | 9 |
| 263 | `IntMsg` | `GuildLogInfo` | 9 |
| 259 | `（无请求体）` | `Str2MsgList` | 8 |
| 351 | `LiaotianReq` | `IntStrs` | 7 |
| 371 | `IntStrs` | `AddHaoYouResp` | 6 |
| 375 | `IntStrs` | `HaoYouDealResp` | 6 |
| 373 | `IntStrMsg` | `IntStrMsg` | 6 |
| 258 | `（无请求体）` | `JuanxianResp` | 6 |
| 237 | `Str2Msg` | `—` | 5 |
| 239 | `IntMsg` | `—` | 5 |
| 249 | `Int2Msg` | `Int2Msg` | 5 |
| 251 | `IntStrs` | `—` | 5 |
| 214 | `IdMsg` | `—` | 4 |
| 302 | `CreateRoom` | `Room` | 4 |
| 303 | `IdMsg` | `Room` | 4 |
| 305 | `JoinRoom` | `—` | 4 |
| 309 | `StartGame` | `—` | 4 |
| 311 | `（无请求体）` | `Room` | 4 |
| 248 | `（无请求体）` | `—` | 4 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 39 | `IdMsg` | `IdMsg` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 63 | `IntStrMsg` | `UpgradeResp` | 1 |
| 54 | `IntMsg` | `Int2Msg` | 1 |
| 171 | `PMSearch` | `PaiMaiList` | 1 |
| 169 | `（无请求体）` | `RecordsList` | 1 |

### 已实现但客户端本次没发过

- 38 `IdMsg` → `—`
- 64 `IntStrMsg` → `RefineResp`
- 83 `IdMsg` → `—`
- 101 `IntMsg` → `Boxjf`
- 153 `IntStrMsg` → `IntMsg`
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
- 701 `RoomConditions` → `RoomList`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 264 | `（无请求体）` | `PushMessageResps` | 3 |

## 完全没实现也没见过的

共 137 条，见 `proto/msgmap.json` 的 `req` 键。
