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
| 1 | `LoginAuthReq` | `LoginAuthRes` | 551 |
| 3 | `IdMsg` | `LoginPlayerRes` | 536 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 734 | `IntMsg` | `IntStrMsgList` | 380 |
| 731 | `（无请求体）` | `QDInfo` | 243 |
| 151 | `IntMsg` | `YJListInfo` | 242 |
| 684 | `（无请求体）` | `StablesResp` | 210 |
| 682 | `IntMsg` | `StablesInfoResp` | 210 |
| 736 | `（无请求体）` | `FundInfo` | 197 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 196 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 196 |
| 743 | `（无请求体）` | `NewYearInfo` | 196 |
| 746 | `（无请求体）` | `NianShouInfo` | 196 |
| 621 | `（无请求体）` | `MingRenTangRes` | 184 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 142 |
| 494 | `IntMsg` | `ZunxiangInfo` | 139 |
| 377 | `（无请求体）` | `HaoYouListResp` | 138 |
| 221 | `（无请求体）` | `SCInfoList` | 135 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 134 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 132 |
| 223 | `（无请求体）` | `SCInfoList` | 130 |
| 356 | `（无请求体）` | `PushMessageResps` | 129 |
| 401 | `IntMsg` | `BossPanelResp` | 129 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 129 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 127 |
| 495 | `（无请求体）` | `IntStrList` | 122 |
| 7 | `（无请求体）` | `—` | 122 |
| 23 | `（无请求体）` | `—` | 122 |
| 696 | `（无请求体）` | `HuanHuaResp` | 122 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 115 |
| 35 | `LoginAuthReq` | `—` | 87 |
| 493 | `IntMsg` | `IntStrList` | 66 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 54 |
| 732 | `IntStrMsg` | `IntStrs` | 44 |
| 321 | `IdMsg` | `CopyMapMonster` | 34 |
| 737 | `Int2Msg` | `IntStrs` | 28 |
| 222 | `SImap` | `Int4StrMsg` | 26 |
| 323 | `IdMsg` | `MapBossInfo` | 26 |
| 492 | `Int3Msg` | `Int2Strs` | 26 |
| 53 | `StrengthReq` | `StrengthResp` | 24 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 24 |
| 421 | `IdMsg` | `IntStr2Msg` | 21 |
| 422 | `IdMsg` | `IdStrs` | 21 |
| 52 | `EquipPutOnReq` | `—` | 21 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 681 | `（无请求体）` | `IntMsg` | 17 |
| 163 | `PMSearch` | `PaiMaiList` | 17 |
| 240 | `IntStrMsg` | `MemberListResp` | 17 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 17 |
| 81 | `IdMsg` | `—` | 16 |
| 683 | `IntStrMsg` | `—` | 16 |
| 224 | `SImap` | `Int3StrMsg` | 16 |
| 51 | `EquipTakeOffReq` | `—` | 15 |
| 451 | `（无请求体）` | `QDInfo` | 15 |
| 491 | `IntMsg` | `FundInfo` | 15 |
| 170 | `IdMsg` | `SJShowReq` | 15 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 15 |
| 166 | `IntMsg` | `PaiMaiList` | 15 |
| 162 | `AuctionBuyReq` | `—` | 15 |
| 22 | `ReliveReq` | `ReliveResp` | 14 |
| 6 | `UseItemReq` | `—` | 14 |
| 82 | `IdMsg` | `—` | 14 |
| 209 | `IdMsg` | `—` | 14 |
| 735 | `IntStrMsg` | `IntMsg` | 14 |
| 750 | `IntMsg` | `FundInfo` | 14 |
| 161 | `IdMsg` | `PaiMaiList` | 14 |
| 263 | `IntMsg` | `GuildLogInfo` | 14 |
| 102 | `IdMsg` | `BoxOpenResp` | 13 |
| 155 | `IntStrMsg` | `YJInfo2` | 13 |
| 152 | `IntStrMsg` | `ItemsResp` | 13 |
| 226 | `Int2Msg` | `SMshopInfo` | 13 |
| 227 | `SImap` | `Int4StrMsg` | 13 |
| 452 | `IntStrMsg` | `IdsMsg` | 13 |
| 453 | `IdMsg` | `IdsMsg` | 13 |
| 301 | `RoomConditions` | `RoomList` | 13 |
| 259 | `（无请求体）` | `Str2MsgList` | 13 |
| 182 | `IdMsg` | `—` | 12 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 11 |
| 258 | `（无请求体）` | `JuanxianResp` | 11 |
| 264 | `（无请求体）` | `PushMessageResps` | 10 |
| 239 | `IntMsg` | `—` | 10 |
| 249 | `Int2Msg` | `Int2Msg` | 10 |
| 251 | `IntStrs` | `—` | 10 |
| 351 | `LiaotianReq` | `IntStrs` | 9 |
| 371 | `IntStrs` | `AddHaoYouResp` | 8 |
| 375 | `IntStrs` | `HaoYouDealResp` | 8 |
| 373 | `IntStrMsg` | `IntStrMsg` | 8 |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 8 |
| 237 | `Str2Msg` | `—` | 7 |
| 302 | `CreateRoom` | `Room` | 6 |
| 303 | `IdMsg` | `Room` | 6 |
| 305 | `JoinRoom` | `—` | 6 |
| 309 | `StartGame` | `—` | 6 |
| 311 | `（无请求体）` | `Room` | 6 |
| 248 | `（无请求体）` | `—` | 6 |
| 265 | `（无请求体）` | `—` | 5 |
| 214 | `IdMsg` | `—` | 4 |
| 266 | `IdMsg` | `IntStrMsgList` | 4 |
| 270 | `（无请求体）` | `ItemsResp` | 4 |
| 271 | `IntStrMsg` | `IntStrMsg` | 4 |
| 273 | `IdMsg` | `IdMsg` | 4 |
| 275 | `IdMsg` | `ArenaRankInfo` | 3 |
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
