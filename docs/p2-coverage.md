# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 23 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**88** 条
- 客户端实测发过：**89** 条，其中已实现 80 条、未实现 9 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9113 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1448 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 734 | `IntMsg` | `IntStrMsgList` | 355 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 324 |
| 3 | `IdMsg` | `LoginPlayerRes` | 311 |
| 151 | `IntMsg` | `YJListInfo` | 227 |
| 731 | `（无请求体）` | `QDInfo` | 206 |
| 684 | `（无请求体）` | `StablesResp` | 187 |
| 682 | `IntMsg` | `StablesInfoResp` | 187 |
| 736 | `（无请求体）` | `FundInfo` | 181 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 180 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 180 |
| 743 | `（无请求体）` | `NewYearInfo` | 180 |
| 746 | `（无请求体）` | `NianShouInfo` | 180 |
| 621 | `（无请求体）` | `MingRenTangRes` | 175 |
| 494 | `IntMsg` | `ZunxiangInfo` | 128 |
| 221 | `（无请求体）` | `SCInfoList` | 124 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 123 |
| 223 | `（无请求体）` | `SCInfoList` | 119 |
| 356 | `（无请求体）` | `PushMessageResps` | 118 |
| 495 | `（无请求体）` | `IntStrList` | 118 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 116 |
| 377 | `（无请求体）` | `HaoYouListResp` | 113 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 112 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 111 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 111 |
| 35 | `LoginAuthReq` | `—` | 82 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 61 |
| 732 | `IntStrMsg` | `IntStrs` | 23 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 222 | `SImap` | `Int4StrMsg` | 19 |
| 323 | `IdMsg` | `MapBossInfo` | 18 |
| 53 | `StrengthReq` | `StrengthResp` | 17 |
| 421 | `IdMsg` | `IntStr2Msg` | 14 |
| 422 | `IdMsg` | `IdStrs` | 14 |
| 52 | `EquipPutOnReq` | `—` | 14 |
| 737 | `Int2Msg` | `IntStrs` | 14 |
| 492 | `Int3Msg` | `Int2Strs` | 12 |
| 681 | `（无请求体）` | `IntMsg` | 10 |
| 163 | `PMSearch` | `PaiMaiList` | 10 |
| 81 | `IdMsg` | `—` | 9 |
| 683 | `IntStrMsg` | `—` | 9 |
| 224 | `SImap` | `Int3StrMsg` | 9 |
| 51 | `EquipTakeOffReq` | `—` | 8 |
| 451 | `（无请求体）` | `QDInfo` | 8 |
| 491 | `IntMsg` | `FundInfo` | 8 |
| 170 | `IdMsg` | `SJShowReq` | 8 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 8 |
| 166 | `IntMsg` | `PaiMaiList` | 8 |
| 162 | `AuctionBuyReq` | `—` | 8 |
| 22 | `ReliveReq` | `ReliveResp` | 7 |
| 6 | `UseItemReq` | `—` | 7 |
| 82 | `IdMsg` | `—` | 7 |
| 209 | `IdMsg` | `—` | 7 |
| 735 | `IntStrMsg` | `IntMsg` | 7 |
| 750 | `IntMsg` | `FundInfo` | 7 |
| 161 | `IdMsg` | `PaiMaiList` | 7 |
| 102 | `IdMsg` | `BoxOpenResp` | 6 |
| 155 | `IntStrMsg` | `YJInfo2` | 6 |
| 152 | `IntStrMsg` | `ItemsResp` | 6 |
| 226 | `Int2Msg` | `SMshopInfo` | 6 |
| 227 | `SImap` | `Int4StrMsg` | 6 |
| 452 | `IntStrMsg` | `IdsMsg` | 6 |
| 453 | `IdMsg` | `IdsMsg` | 6 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 214 | `IdMsg` | `—` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 351 | `LiaotianReq` | `IntStrs` | 2 |
| 39 | `IdMsg` | `IdMsg` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 63 | `IntStrMsg` | `UpgradeResp` | 1 |
| 54 | `IntMsg` | `Int2Msg` | 1 |
| 171 | `PMSearch` | `PaiMaiList` | 1 |
| 169 | `（无请求体）` | `RecordsList` | 1 |
| 371 | `IntStrs` | `AddHaoYouResp` | 1 |
| 375 | `IntStrs` | `HaoYouDealResp` | 1 |
| 373 | `IntStrMsg` | `IntStrMsg` | 1 |

### 已实现但客户端本次没发过

- 38 `IdMsg` → `—`
- 64 `IntStrMsg` → `RefineResp`
- 83 `IdMsg` → `—`
- 101 `IntMsg` → `Boxjf`
- 153 `IntStrMsg` → `IntMsg`
- 374 `—` → `IntStrMsg`
- 376 `—` → `HaoYouDealResp`
- 380 `—` → `Int2StrMsg`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 401 | `IntMsg` | `BossPanelResp` | 117 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 117 |
| 7 | `（无请求体）` | `—` | 110 |
| 23 | `（无请求体）` | `—` | 110 |
| 696 | `（无请求体）` | `HuanHuaResp` | 110 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 321 | `IdMsg` | `CopyMapMonster` | 18 |
| 182 | `IdMsg` | `—` | 4 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |

## 完全没实现也没见过的

共 152 条，见 `proto/msgmap.json` 的 `req` 键。
