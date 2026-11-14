# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 38 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**134** 条
- 客户端实测发过：**114** 条，其中已实现 114 条、未实现 0 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9652 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1520 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 519 |
| 3 | `IdMsg` | `LoginPlayerRes` | 504 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 734 | `IntMsg` | `IntStrMsgList` | 379 |
| 151 | `IntMsg` | `YJListInfo` | 241 |
| 731 | `（无请求体）` | `QDInfo` | 239 |
| 684 | `（无请求体）` | `StablesResp` | 208 |
| 682 | `IntMsg` | `StablesInfoResp` | 208 |
| 736 | `（无请求体）` | `FundInfo` | 196 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 195 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 195 |
| 743 | `（无请求体）` | `NewYearInfo` | 195 |
| 746 | `（无请求体）` | `NianShouInfo` | 195 |
| 621 | `（无请求体）` | `MingRenTangRes` | 184 |
| 494 | `IntMsg` | `ZunxiangInfo` | 138 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 136 |
| 377 | `（无请求体）` | `HaoYouListResp` | 135 |
| 221 | `（无请求体）` | `SCInfoList` | 134 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 133 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 131 |
| 223 | `（无请求体）` | `SCInfoList` | 129 |
| 356 | `（无请求体）` | `PushMessageResps` | 128 |
| 401 | `IntMsg` | `BossPanelResp` | 128 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 128 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 126 |
| 495 | `（无请求体）` | `IntStrList` | 122 |
| 7 | `（无请求体）` | `—` | 121 |
| 23 | `（无请求体）` | `—` | 121 |
| 696 | `（无请求体）` | `HuanHuaResp` | 121 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 115 |
| 35 | `LoginAuthReq` | `—` | 87 |
| 493 | `IntMsg` | `IntStrList` | 66 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 53 |
| 732 | `IntStrMsg` | `IntStrs` | 41 |
| 321 | `IdMsg` | `CopyMapMonster` | 33 |
| 323 | `IdMsg` | `MapBossInfo` | 26 |
| 737 | `Int2Msg` | `IntStrs` | 26 |
| 222 | `SImap` | `Int4StrMsg` | 25 |
| 492 | `Int3Msg` | `Int2Strs` | 24 |
| 53 | `StrengthReq` | `StrengthResp` | 23 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 23 |
| 421 | `IdMsg` | `IntStr2Msg` | 20 |
| 422 | `IdMsg` | `IdStrs` | 20 |
| 52 | `EquipPutOnReq` | `—` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 681 | `（无请求体）` | `IntMsg` | 16 |
| 163 | `PMSearch` | `PaiMaiList` | 16 |
| 240 | `IntStrMsg` | `MemberListResp` | 16 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 16 |
| 81 | `IdMsg` | `—` | 15 |
| 683 | `IntStrMsg` | `—` | 15 |
| 224 | `SImap` | `Int3StrMsg` | 15 |
| 51 | `EquipTakeOffReq` | `—` | 14 |
| 451 | `（无请求体）` | `QDInfo` | 14 |
| 491 | `IntMsg` | `FundInfo` | 14 |
| 170 | `IdMsg` | `SJShowReq` | 14 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 14 |
| 166 | `IntMsg` | `PaiMaiList` | 14 |
| 162 | `AuctionBuyReq` | `—` | 14 |
| 22 | `ReliveReq` | `ReliveResp` | 13 |
| 6 | `UseItemReq` | `—` | 13 |
| 82 | `IdMsg` | `—` | 13 |
| 209 | `IdMsg` | `—` | 13 |
| 735 | `IntStrMsg` | `IntMsg` | 13 |
| 750 | `IntMsg` | `FundInfo` | 13 |
| 161 | `IdMsg` | `PaiMaiList` | 13 |
| 263 | `IntMsg` | `GuildLogInfo` | 13 |
| 102 | `IdMsg` | `BoxOpenResp` | 12 |
| 155 | `IntStrMsg` | `YJInfo2` | 12 |
| 152 | `IntStrMsg` | `ItemsResp` | 12 |
| 226 | `Int2Msg` | `SMshopInfo` | 12 |
| 227 | `SImap` | `Int4StrMsg` | 12 |
| 452 | `IntStrMsg` | `IdsMsg` | 12 |
| 453 | `IdMsg` | `IdsMsg` | 12 |
| 259 | `（无请求体）` | `Str2MsgList` | 12 |
| 182 | `IdMsg` | `—` | 11 |
| 301 | `RoomConditions` | `RoomList` | 11 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 10 |
| 258 | `（无请求体）` | `JuanxianResp` | 10 |
| 264 | `（无请求体）` | `PushMessageResps` | 9 |
| 239 | `IntMsg` | `—` | 9 |
| 249 | `Int2Msg` | `Int2Msg` | 9 |
| 251 | `IntStrs` | `—` | 9 |
| 351 | `LiaotianReq` | `IntStrs` | 8 |
| 371 | `IntStrs` | `AddHaoYouResp` | 7 |
| 375 | `IntStrs` | `HaoYouDealResp` | 7 |
| 373 | `IntStrMsg` | `IntStrMsg` | 7 |
| 237 | `Str2Msg` | `—` | 6 |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 6 |
| 302 | `CreateRoom` | `Room` | 5 |
| 303 | `IdMsg` | `Room` | 5 |
| 305 | `JoinRoom` | `—` | 5 |
| 309 | `StartGame` | `—` | 5 |
| 311 | `（无请求体）` | `Room` | 5 |
| 248 | `（无请求体）` | `—` | 5 |
| 214 | `IdMsg` | `—` | 4 |
| 265 | `（无请求体）` | `—` | 4 |
| 266 | `IdMsg` | `IntStrMsgList` | 3 |
| 270 | `（无请求体）` | `ItemsResp` | 3 |
| 271 | `IntStrMsg` | `IntStrMsg` | 3 |
| 273 | `IdMsg` | `IdMsg` | 3 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 275 | `IdMsg` | `ArenaRankInfo` | 2 |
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
