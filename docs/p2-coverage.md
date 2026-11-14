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
| 1 | `LoginAuthReq` | `LoginAuthRes` | 844 |
| 3 | `IdMsg` | `LoginPlayerRes` | 829 |
| 13 | `MoveReq` | `MoveReq` | 527 |
| 734 | `IntMsg` | `IntStrMsgList` | 388 |
| 731 | `（无请求体）` | `QDInfo` | 275 |
| 151 | `IntMsg` | `YJListInfo` | 250 |
| 684 | `（无请求体）` | `StablesResp` | 226 |
| 682 | `IntMsg` | `StablesInfoResp` | 226 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 212 |
| 736 | `（无请求体）` | `FundInfo` | 205 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 204 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 204 |
| 743 | `（无请求体）` | `NewYearInfo` | 204 |
| 746 | `（无请求体）` | `NianShouInfo` | 204 |
| 621 | `（无请求体）` | `MingRenTangRes` | 184 |
| 377 | `（无请求体）` | `HaoYouListResp` | 162 |
| 494 | `IntMsg` | `ZunxiangInfo` | 147 |
| 221 | `（无请求体）` | `SCInfoList` | 143 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 142 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 140 |
| 223 | `（无请求体）` | `SCInfoList` | 138 |
| 356 | `（无请求体）` | `PushMessageResps` | 137 |
| 401 | `IntMsg` | `BossPanelResp` | 137 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 137 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 135 |
| 7 | `（无请求体）` | `—` | 130 |
| 23 | `（无请求体）` | `—` | 130 |
| 696 | `（无请求体）` | `HuanHuaResp` | 130 |
| 495 | `（无请求体）` | `IntStrList` | 122 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 115 |
| 35 | `LoginAuthReq` | `—` | 87 |
| 732 | `IntStrMsg` | `IntStrs` | 68 |
| 493 | `IntMsg` | `IntStrList` | 66 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 62 |
| 737 | `Int2Msg` | `IntStrs` | 44 |
| 321 | `IdMsg` | `CopyMapMonster` | 42 |
| 492 | `Int3Msg` | `Int2Strs` | 42 |
| 222 | `SImap` | `Int4StrMsg` | 34 |
| 53 | `StrengthReq` | `StrengthResp` | 32 |
| 274 | `（无请求体）` | `BangPaiBossListResp` | 32 |
| 421 | `IdMsg` | `IntStr2Msg` | 29 |
| 422 | `IdMsg` | `IdStrs` | 29 |
| 52 | `EquipPutOnReq` | `—` | 29 |
| 301 | `RoomConditions` | `RoomList` | 29 |
| 6 | `UseItemReq` | `—` | 27 |
| 323 | `IdMsg` | `MapBossInfo` | 26 |
| 681 | `（无请求体）` | `IntMsg` | 25 |
| 163 | `PMSearch` | `PaiMaiList` | 25 |
| 240 | `IntStrMsg` | `MemberListResp` | 25 |
| 250 | `（无请求体）` | `BangPaiApplyResp` | 25 |
| 22 | `ReliveReq` | `ReliveResp` | 24 |
| 81 | `IdMsg` | `—` | 24 |
| 683 | `IntStrMsg` | `—` | 24 |
| 224 | `SImap` | `Int3StrMsg` | 24 |
| 268 | `MoveEquipReq` | `MoveEquipReq` | 24 |
| 51 | `EquipTakeOffReq` | `—` | 23 |
| 451 | `（无请求体）` | `QDInfo` | 23 |
| 491 | `IntMsg` | `FundInfo` | 23 |
| 170 | `IdMsg` | `SJShowReq` | 23 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 23 |
| 166 | `IntMsg` | `PaiMaiList` | 23 |
| 162 | `AuctionBuyReq` | `—` | 23 |
| 82 | `IdMsg` | `—` | 22 |
| 209 | `IdMsg` | `—` | 22 |
| 735 | `IntStrMsg` | `IntMsg` | 22 |
| 750 | `IntMsg` | `FundInfo` | 22 |
| 161 | `IdMsg` | `PaiMaiList` | 22 |
| 263 | `IntMsg` | `GuildLogInfo` | 22 |
| 102 | `IdMsg` | `BoxOpenResp` | 21 |
| 155 | `IntStrMsg` | `YJInfo2` | 21 |
| 152 | `IntStrMsg` | `ItemsResp` | 21 |
| 226 | `Int2Msg` | `SMshopInfo` | 21 |
| 227 | `SImap` | `Int4StrMsg` | 21 |
| 452 | `IntStrMsg` | `IdsMsg` | 21 |
| 453 | `IdMsg` | `IdsMsg` | 21 |
| 259 | `（无请求体）` | `Str2MsgList` | 21 |
| 182 | `IdMsg` | `—` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 19 |
| 258 | `（无请求体）` | `JuanxianResp` | 19 |
| 264 | `（无请求体）` | `PushMessageResps` | 18 |
| 239 | `IntMsg` | `—` | 18 |
| 249 | `Int2Msg` | `Int2Msg` | 18 |
| 251 | `IntStrs` | `—` | 18 |
| 351 | `LiaotianReq` | `IntStrs` | 17 |
| 371 | `IntStrs` | `AddHaoYouResp` | 16 |
| 375 | `IntStrs` | `HaoYouDealResp` | 16 |
| 373 | `IntStrMsg` | `IntStrMsg` | 16 |
| 237 | `Str2Msg` | `—` | 15 |
| 302 | `CreateRoom` | `Room` | 14 |
| 303 | `IdMsg` | `Room` | 14 |
| 305 | `JoinRoom` | `—` | 14 |
| 309 | `StartGame` | `—` | 14 |
| 311 | `（无请求体）` | `Room` | 14 |
| 248 | `（无请求体）` | `—` | 14 |
| 265 | `（无请求体）` | `—` | 13 |
| 266 | `IdMsg` | `IntStrMsgList` | 12 |
| 270 | `（无请求体）` | `ItemsResp` | 12 |
| 271 | `IntStrMsg` | `IntStrMsg` | 12 |
| 273 | `IdMsg` | `IdMsg` | 12 |
| 275 | `IdMsg` | `ArenaRankInfo` | 11 |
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
