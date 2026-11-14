# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 30 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**112** 条
- 客户端实测发过：**95** 条，其中已实现 95 条、未实现 0 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9285 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1472 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 385 |
| 3 | `IdMsg` | `LoginPlayerRes` | 371 |
| 734 | `IntMsg` | `IntStrMsgList` | 363 |
| 151 | `IntMsg` | `YJListInfo` | 231 |
| 731 | `（无请求体）` | `QDInfo` | 217 |
| 684 | `（无请求体）` | `StablesResp` | 194 |
| 682 | `IntMsg` | `StablesInfoResp` | 194 |
| 736 | `（无请求体）` | `FundInfo` | 186 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 185 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 185 |
| 743 | `（无请求体）` | `NewYearInfo` | 185 |
| 746 | `（无请求体）` | `NianShouInfo` | 185 |
| 621 | `（无请求体）` | `MingRenTangRes` | 178 |
| 494 | `IntMsg` | `ZunxiangInfo` | 131 |
| 221 | `（无请求体）` | `SCInfoList` | 127 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 126 |
| 223 | `（无请求体）` | `SCInfoList` | 122 |
| 356 | `（无请求体）` | `PushMessageResps` | 121 |
| 401 | `IntMsg` | `BossPanelResp` | 121 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 121 |
| 377 | `（无请求体）` | `HaoYouListResp` | 120 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 120 |
| 495 | `（无请求体）` | `IntStrList` | 119 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 119 |
| 7 | `（无请求体）` | `—` | 114 |
| 23 | `（无请求体）` | `—` | 114 |
| 696 | `（无请求体）` | `HuanHuaResp` | 114 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 112 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 112 |
| 35 | `LoginAuthReq` | `—` | 84 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 61 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 49 |
| 732 | `IntStrMsg` | `IntStrs` | 29 |
| 321 | `IdMsg` | `CopyMapMonster` | 24 |
| 222 | `SImap` | `Int4StrMsg` | 21 |
| 323 | `IdMsg` | `MapBossInfo` | 21 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 53 | `StrengthReq` | `StrengthResp` | 19 |
| 737 | `Int2Msg` | `IntStrs` | 18 |
| 421 | `IdMsg` | `IntStr2Msg` | 16 |
| 422 | `IdMsg` | `IdStrs` | 16 |
| 52 | `EquipPutOnReq` | `—` | 16 |
| 492 | `Int3Msg` | `Int2Strs` | 16 |
| 681 | `（无请求体）` | `IntMsg` | 12 |
| 163 | `PMSearch` | `PaiMaiList` | 12 |
| 81 | `IdMsg` | `—` | 11 |
| 683 | `IntStrMsg` | `—` | 11 |
| 224 | `SImap` | `Int3StrMsg` | 11 |
| 51 | `EquipTakeOffReq` | `—` | 10 |
| 451 | `（无请求体）` | `QDInfo` | 10 |
| 491 | `IntMsg` | `FundInfo` | 10 |
| 170 | `IdMsg` | `SJShowReq` | 10 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 10 |
| 166 | `IntMsg` | `PaiMaiList` | 10 |
| 162 | `AuctionBuyReq` | `—` | 10 |
| 22 | `ReliveReq` | `ReliveResp` | 9 |
| 6 | `UseItemReq` | `—` | 9 |
| 82 | `IdMsg` | `—` | 9 |
| 209 | `IdMsg` | `—` | 9 |
| 735 | `IntStrMsg` | `IntMsg` | 9 |
| 750 | `IntMsg` | `FundInfo` | 9 |
| 161 | `IdMsg` | `PaiMaiList` | 9 |
| 102 | `IdMsg` | `BoxOpenResp` | 8 |
| 155 | `IntStrMsg` | `YJInfo2` | 8 |
| 152 | `IntStrMsg` | `ItemsResp` | 8 |
| 226 | `Int2Msg` | `SMshopInfo` | 8 |
| 227 | `SImap` | `Int4StrMsg` | 8 |
| 452 | `IntStrMsg` | `IdsMsg` | 8 |
| 453 | `IdMsg` | `IdsMsg` | 8 |
| 182 | `IdMsg` | `—` | 7 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 6 |
| 351 | `LiaotianReq` | `IntStrs` | 4 |
| 371 | `IntStrs` | `AddHaoYouResp` | 3 |
| 375 | `IntStrs` | `HaoYouDealResp` | 3 |
| 373 | `IntStrMsg` | `IntStrMsg` | 3 |
| 301 | `RoomConditions` | `RoomList` | 3 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 214 | `IdMsg` | `—` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 39 | `IdMsg` | `IdMsg` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 63 | `IntStrMsg` | `UpgradeResp` | 1 |
| 54 | `IntMsg` | `Int2Msg` | 1 |
| 171 | `PMSearch` | `PaiMaiList` | 1 |
| 169 | `（无请求体）` | `RecordsList` | 1 |
| 302 | `CreateRoom` | `Room` | 1 |
| 303 | `IdMsg` | `Room` | 1 |
| 305 | `JoinRoom` | `—` | 1 |
| 309 | `StartGame` | `—` | 1 |
| 311 | `（无请求体）` | `Room` | 1 |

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

## 完全没实现也没见过的

共 144 条，见 `proto/msgmap.json` 的 `req` 键。
