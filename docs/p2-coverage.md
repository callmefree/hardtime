# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 32 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**116** 条
- 客户端实测发过：**102** 条，其中已实现 99 条、未实现 3 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9436 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1480 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 449 |
| 3 | `IdMsg` | `LoginPlayerRes` | 434 |
| 734 | `IntMsg` | `IntStrMsgList` | 367 |
| 151 | `IntMsg` | `YJListInfo` | 235 |
| 731 | `（无请求体）` | `QDInfo` | 226 |
| 684 | `（无请求体）` | `StablesResp` | 199 |
| 682 | `IntMsg` | `StablesInfoResp` | 199 |
| 736 | `（无请求体）` | `FundInfo` | 189 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 188 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 188 |
| 743 | `（无请求体）` | `NewYearInfo` | 188 |
| 746 | `（无请求体）` | `NianShouInfo` | 188 |
| 621 | `（无请求体）` | `MingRenTangRes` | 179 |
| 494 | `IntMsg` | `ZunxiangInfo` | 134 |
| 221 | `（无请求体）` | `SCInfoList` | 130 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 129 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 128 |
| 377 | `（无请求体）` | `HaoYouListResp` | 127 |
| 223 | `（无请求体）` | `SCInfoList` | 125 |
| 356 | `（无请求体）` | `PushMessageResps` | 124 |
| 401 | `IntMsg` | `BossPanelResp` | 124 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 124 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 122 |
| 495 | `（无请求体）` | `IntStrList` | 120 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 118 |
| 7 | `（无请求体）` | `—` | 117 |
| 23 | `（无请求体）` | `—` | 117 |
| 696 | `（无请求体）` | `HuanHuaResp` | 117 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 113 |
| 35 | `LoginAuthReq` | `—` | 84 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 51 |
| 732 | `IntStrMsg` | `IntStrs` | 35 |
| 321 | `IdMsg` | `CopyMapMonster` | 27 |
| 222 | `SImap` | `Int4StrMsg` | 23 |
| 323 | `IdMsg` | `MapBossInfo` | 22 |
| 737 | `Int2Msg` | `IntStrs` | 22 |
| 53 | `StrengthReq` | `StrengthResp` | 21 |
| 492 | `Int3Msg` | `Int2Strs` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 421 | `IdMsg` | `IntStr2Msg` | 18 |
| 422 | `IdMsg` | `IdStrs` | 18 |
| 52 | `EquipPutOnReq` | `—` | 18 |
| 681 | `（无请求体）` | `IntMsg` | 14 |
| 163 | `PMSearch` | `PaiMaiList` | 14 |
| 81 | `IdMsg` | `—` | 13 |
| 683 | `IntStrMsg` | `—` | 13 |
| 224 | `SImap` | `Int3StrMsg` | 13 |
| 51 | `EquipTakeOffReq` | `—` | 12 |
| 451 | `（无请求体）` | `QDInfo` | 12 |
| 491 | `IntMsg` | `FundInfo` | 12 |
| 170 | `IdMsg` | `SJShowReq` | 12 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 12 |
| 166 | `IntMsg` | `PaiMaiList` | 12 |
| 162 | `AuctionBuyReq` | `—` | 12 |
| 22 | `ReliveReq` | `ReliveResp` | 11 |
| 6 | `UseItemReq` | `—` | 11 |
| 82 | `IdMsg` | `—` | 11 |
| 209 | `IdMsg` | `—` | 11 |
| 735 | `IntStrMsg` | `IntMsg` | 11 |
| 750 | `IntMsg` | `FundInfo` | 11 |
| 161 | `IdMsg` | `PaiMaiList` | 11 |
| 102 | `IdMsg` | `BoxOpenResp` | 10 |
| 155 | `IntStrMsg` | `YJInfo2` | 10 |
| 152 | `IntStrMsg` | `ItemsResp` | 10 |
| 226 | `Int2Msg` | `SMshopInfo` | 10 |
| 227 | `SImap` | `Int4StrMsg` | 10 |
| 452 | `IntStrMsg` | `IdsMsg` | 10 |
| 453 | `IdMsg` | `IdsMsg` | 10 |
| 182 | `IdMsg` | `—` | 9 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 8 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 8 |
| 301 | `RoomConditions` | `RoomList` | 7 |
| 351 | `LiaotianReq` | `IntStrs` | 6 |
| 371 | `IntStrs` | `AddHaoYouResp` | 5 |
| 375 | `IntStrs` | `HaoYouDealResp` | 5 |
| 373 | `IntStrMsg` | `IntStrMsg` | 5 |
| 240 | `IntStrMsg` | `MemberListResp` | 5 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 5 |
| 214 | `IdMsg` | `—` | 3 |
| 302 | `CreateRoom` | `Room` | 3 |
| 303 | `IdMsg` | `Room` | 3 |
| 305 | `JoinRoom` | `—` | 3 |
| 309 | `StartGame` | `—` | 3 |
| 311 | `（无请求体）` | `Room` | 3 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 237 | `Str2Msg` | `—` | 2 |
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
| 263 | `IntMsg` | `GuildLogInfo` | 2 |
| 264 | `（无请求体）` | `PushMessageResps` | 1 |
| 259 | `（无请求体）` | `Str2MsgList` | 1 |

## 完全没实现也没见过的

共 139 条，见 `proto/msgmap.json` 的 `req` 键。
