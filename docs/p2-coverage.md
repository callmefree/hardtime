# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 38 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**134** 条
- 客户端实测发过：**114** 条，其中已实现 114 条、未实现 0 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9671 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1520 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 696 |
| 3 | `IdMsg` | `LoginPlayerRes` | 681 |
| 13 | `MoveReq` | `MoveReq` | 505 |
| 734 | `IntMsg` | `IntStrMsgList` | 384 |
| 731 | `（无请求体）` | `QDInfo` | 259 |
| 151 | `IntMsg` | `YJListInfo` | 246 |
| 684 | `（无请求体）` | `StablesResp` | 218 |
| 682 | `IntMsg` | `StablesInfoResp` | 218 |
| 736 | `（无请求体）` | `FundInfo` | 201 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 200 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 200 |
| 743 | `（无请求体）` | `NewYearInfo` | 200 |
| 746 | `（无请求体）` | `NianShouInfo` | 200 |
| 621 | `（无请求体）` | `MingRenTangRes` | 184 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 175 |
| 377 | `（无请求体）` | `HaoYouListResp` | 150 |
| 494 | `IntMsg` | `ZunxiangInfo` | 143 |
| 221 | `（无请求体）` | `SCInfoList` | 139 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 138 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 136 |
| 223 | `（无请求体）` | `SCInfoList` | 134 |
| 356 | `（无请求体）` | `PushMessageResps` | 133 |
| 401 | `IntMsg` | `BossPanelResp` | 133 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 133 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 131 |
| 7 | `（无请求体）` | `—` | 126 |
| 23 | `（无请求体）` | `—` | 126 |
| 696 | `（无请求体）` | `HuanHuaResp` | 126 |
| 495 | `（无请求体）` | `IntStrList` | 122 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 115 |
| 35 | `LoginAuthReq` | `—` | 87 |
| 493 | `IntMsg` | `IntStrList` | 66 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 58 |
| 732 | `IntStrMsg` | `IntStrs` | 56 |
| 321 | `IdMsg` | `CopyMapMonster` | 38 |
| 737 | `Int2Msg` | `IntStrs` | 36 |
| 492 | `Int3Msg` | `Int2Strs` | 34 |
| 222 | `SImap` | `Int4StrMsg` | 30 |
| 53 | `StrengthReq` | `StrengthResp` | 28 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 28 |
| 323 | `IdMsg` | `MapBossInfo` | 26 |
| 421 | `IdMsg` | `IntStr2Msg` | 25 |
| 422 | `IdMsg` | `IdStrs` | 25 |
| 52 | `EquipPutOnReq` | `—` | 25 |
| 681 | `（无请求体）` | `IntMsg` | 21 |
| 163 | `PMSearch` | `PaiMaiList` | 21 |
| 301 | `RoomConditions` | `RoomList` | 21 |
| 240 | `IntStrMsg` | `MemberListResp` | 21 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 21 |
| 81 | `IdMsg` | `—` | 20 |
| 683 | `IntStrMsg` | `—` | 20 |
| 224 | `SImap` | `Int3StrMsg` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 51 | `EquipTakeOffReq` | `—` | 19 |
| 451 | `（无请求体）` | `QDInfo` | 19 |
| 491 | `IntMsg` | `FundInfo` | 19 |
| 170 | `IdMsg` | `SJShowReq` | 19 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 19 |
| 166 | `IntMsg` | `PaiMaiList` | 19 |
| 162 | `AuctionBuyReq` | `—` | 19 |
| 22 | `ReliveReq` | `ReliveResp` | 18 |
| 6 | `UseItemReq` | `—` | 18 |
| 82 | `IdMsg` | `—` | 18 |
| 209 | `IdMsg` | `—` | 18 |
| 735 | `IntStrMsg` | `IntMsg` | 18 |
| 750 | `IntMsg` | `FundInfo` | 18 |
| 161 | `IdMsg` | `PaiMaiList` | 18 |
| 263 | `IntMsg` | `GuildLogInfo` | 18 |
| 102 | `IdMsg` | `BoxOpenResp` | 17 |
| 155 | `IntStrMsg` | `YJInfo2` | 17 |
| 152 | `IntStrMsg` | `ItemsResp` | 17 |
| 226 | `Int2Msg` | `SMshopInfo` | 17 |
| 227 | `SImap` | `Int4StrMsg` | 17 |
| 452 | `IntStrMsg` | `IdsMsg` | 17 |
| 453 | `IdMsg` | `IdsMsg` | 17 |
| 259 | `（无请求体）` | `Str2MsgList` | 17 |
| 182 | `IdMsg` | `—` | 16 |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 16 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 15 |
| 258 | `（无请求体）` | `JuanxianResp` | 15 |
| 264 | `（无请求体）` | `PushMessageResps` | 14 |
| 239 | `IntMsg` | `—` | 14 |
| 249 | `Int2Msg` | `Int2Msg` | 14 |
| 251 | `IntStrs` | `—` | 14 |
| 351 | `LiaotianReq` | `IntStrs` | 13 |
| 371 | `IntStrs` | `AddHaoYouResp` | 12 |
| 375 | `IntStrs` | `HaoYouDealResp` | 12 |
| 373 | `IntStrMsg` | `IntStrMsg` | 12 |
| 237 | `Str2Msg` | `—` | 11 |
| 302 | `CreateRoom` | `Room` | 10 |
| 303 | `IdMsg` | `Room` | 10 |
| 305 | `JoinRoom` | `—` | 10 |
| 309 | `StartGame` | `—` | 10 |
| 311 | `（无请求体）` | `Room` | 10 |
| 248 | `（无请求体）` | `—` | 10 |
| 265 | `（无请求体）` | `—` | 9 |
| 266 | `IdMsg` | `IntStrMsgList` | 8 |
| 270 | `（无请求体）` | `ItemsResp` | 8 |
| 271 | `IntStrMsg` | `IntStrMsg` | 8 |
| 273 | `IdMsg` | `IdMsg` | 8 |
| 275 | `IdMsg` | `ArenaRankInfo` | 7 |
| 214 | `IdMsg` | `—` | 4 |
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
- 701 `RoomConditions` → `RoomList`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|

## 完全没实现也没见过的

共 130 条，见 `proto/msgmap.json` 的 `req` 键。
