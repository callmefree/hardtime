# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 28 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**97** 条
- 客户端实测发过：**89** 条，其中已实现 89 条、未实现 0 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 9213 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1472 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 734 | `IntMsg` | `IntStrMsgList` | 362 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 354 |
| 3 | `IdMsg` | `LoginPlayerRes` | 341 |
| 151 | `IntMsg` | `YJListInfo` | 230 |
| 731 | `（无请求体）` | `QDInfo` | 213 |
| 684 | `（无请求体）` | `StablesResp` | 192 |
| 682 | `IntMsg` | `StablesInfoResp` | 192 |
| 736 | `（无请求体）` | `FundInfo` | 185 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 184 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 184 |
| 743 | `（无请求体）` | `NewYearInfo` | 184 |
| 746 | `（无请求体）` | `NianShouInfo` | 184 |
| 621 | `（无请求体）` | `MingRenTangRes` | 178 |
| 494 | `IntMsg` | `ZunxiangInfo` | 130 |
| 221 | `（无请求体）` | `SCInfoList` | 126 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 125 |
| 223 | `（无请求体）` | `SCInfoList` | 121 |
| 356 | `（无请求体）` | `PushMessageResps` | 120 |
| 401 | `IntMsg` | `BossPanelResp` | 120 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 120 |
| 495 | `（无请求体）` | `IntStrList` | 119 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 118 |
| 377 | `（无请求体）` | `HaoYouListResp` | 117 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 116 |
| 7 | `（无请求体）` | `—` | 113 |
| 23 | `（无请求体）` | `—` | 113 |
| 696 | `（无请求体）` | `HuanHuaResp` | 113 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 112 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 112 |
| 35 | `LoginAuthReq` | `—` | 84 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 61 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 48 |
| 732 | `IntStrMsg` | `IntStrs` | 26 |
| 321 | `IdMsg` | `CopyMapMonster` | 23 |
| 323 | `IdMsg` | `MapBossInfo` | 21 |
| 222 | `SImap` | `Int4StrMsg` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 53 | `StrengthReq` | `StrengthResp` | 18 |
| 737 | `Int2Msg` | `IntStrs` | 16 |
| 421 | `IdMsg` | `IntStr2Msg` | 15 |
| 422 | `IdMsg` | `IdStrs` | 15 |
| 52 | `EquipPutOnReq` | `—` | 15 |
| 492 | `Int3Msg` | `Int2Strs` | 14 |
| 681 | `（无请求体）` | `IntMsg` | 11 |
| 163 | `PMSearch` | `PaiMaiList` | 11 |
| 81 | `IdMsg` | `—` | 10 |
| 683 | `IntStrMsg` | `—` | 10 |
| 224 | `SImap` | `Int3StrMsg` | 10 |
| 51 | `EquipTakeOffReq` | `—` | 9 |
| 451 | `（无请求体）` | `QDInfo` | 9 |
| 491 | `IntMsg` | `FundInfo` | 9 |
| 170 | `IdMsg` | `SJShowReq` | 9 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 9 |
| 166 | `IntMsg` | `PaiMaiList` | 9 |
| 162 | `AuctionBuyReq` | `—` | 9 |
| 22 | `ReliveReq` | `ReliveResp` | 8 |
| 6 | `UseItemReq` | `—` | 8 |
| 82 | `IdMsg` | `—` | 8 |
| 209 | `IdMsg` | `—` | 8 |
| 735 | `IntStrMsg` | `IntMsg` | 8 |
| 750 | `IntMsg` | `FundInfo` | 8 |
| 161 | `IdMsg` | `PaiMaiList` | 8 |
| 102 | `IdMsg` | `BoxOpenResp` | 7 |
| 155 | `IntStrMsg` | `YJInfo2` | 7 |
| 152 | `IntStrMsg` | `ItemsResp` | 7 |
| 226 | `Int2Msg` | `SMshopInfo` | 7 |
| 227 | `SImap` | `Int4StrMsg` | 7 |
| 452 | `IntStrMsg` | `IdsMsg` | 7 |
| 453 | `IdMsg` | `IdsMsg` | 7 |
| 182 | `IdMsg` | `—` | 6 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 5 |
| 351 | `LiaotianReq` | `IntStrs` | 3 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 214 | `IdMsg` | `—` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 371 | `IntStrs` | `AddHaoYouResp` | 2 |
| 375 | `IntStrs` | `HaoYouDealResp` | 2 |
| 373 | `IntStrMsg` | `IntStrMsg` | 2 |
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
- 374 `—` → `IntStrMsg`
- 376 `—` → `HaoYouDealResp`
- 380 `—` → `Int2StrMsg`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|

## 完全没实现也没见过的

共 157 条，见 `proto/msgmap.json` 的 `req` 键。
