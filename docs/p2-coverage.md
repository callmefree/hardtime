# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 18 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**79** 条
- 客户端实测发过：**83** 条，其中已实现 72 条、未实现 11 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 6503 |
| 14 | `MoveReq` | `MoveReq` | 3435 |
| 8 | `IntMsg` | `ItemsResp` | 1392 |
| 13 | `MoveReq` | `MoveReq` | 474 |
| 734 | `IntMsg` | `IntStrMsgList` | 340 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 284 |
| 3 | `IdMsg` | `LoginPlayerRes` | 273 |
| 151 | `IntMsg` | `YJListInfo` | 218 |
| 731 | `（无请求体）` | `QDInfo` | 195 |
| 684 | `（无请求体）` | `StablesResp` | 175 |
| 682 | `IntMsg` | `StablesInfoResp` | 175 |
| 736 | `（无请求体）` | `FundInfo` | 173 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 172 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 172 |
| 743 | `（无请求体）` | `NewYearInfo` | 172 |
| 746 | `（无请求体）` | `NianShouInfo` | 172 |
| 621 | `（无请求体）` | `MingRenTangRes` | 168 |
| 494 | `IntMsg` | `ZunxiangInfo` | 123 |
| 221 | `（无请求体）` | `SCInfoList` | 119 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 118 |
| 495 | `（无请求体）` | `IntStrList` | 114 |
| 223 | `（无请求体）` | `SCInfoList` | 114 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 111 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 108 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 107 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 107 |
| 35 | `LoginAuthReq` | `—` | 79 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 53 |
| 732 | `IntStrMsg` | `IntStrs` | 20 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 222 | `SImap` | `Int4StrMsg` | 18 |
| 323 | `IdMsg` | `MapBossInfo` | 17 |
| 53 | `StrengthReq` | `StrengthResp` | 16 |
| 421 | `IdMsg` | `IntStr2Msg` | 13 |
| 422 | `IdMsg` | `IdStrs` | 13 |
| 52 | `EquipPutOnReq` | `—` | 13 |
| 737 | `Int2Msg` | `IntStrs` | 12 |
| 492 | `Int3Msg` | `Int2Strs` | 10 |
| 681 | `（无请求体）` | `IntMsg` | 9 |
| 81 | `IdMsg` | `—` | 8 |
| 683 | `IntStrMsg` | `—` | 8 |
| 224 | `SImap` | `Int3StrMsg` | 8 |
| 51 | `EquipTakeOffReq` | `—` | 7 |
| 451 | `（无请求体）` | `QDInfo` | 7 |
| 491 | `IntMsg` | `FundInfo` | 7 |
| 22 | `ReliveReq` | `ReliveResp` | 6 |
| 6 | `UseItemReq` | `—` | 6 |
| 82 | `IdMsg` | `—` | 6 |
| 209 | `IdMsg` | `—` | 6 |
| 735 | `IntStrMsg` | `IntMsg` | 6 |
| 750 | `IntMsg` | `FundInfo` | 6 |
| 102 | `IdMsg` | `BoxOpenResp` | 5 |
| 155 | `IntStrMsg` | `YJInfo2` | 5 |
| 152 | `IntStrMsg` | `ItemsResp` | 5 |
| 226 | `Int2Msg` | `SMshopInfo` | 5 |
| 227 | `SImap` | `Int4StrMsg` | 5 |
| 452 | `IntStrMsg` | `IdsMsg` | 5 |
| 453 | `IdMsg` | `IdsMsg` | 5 |
| 163 | `PMSearch` | `PaiMaiList` | 5 |
| 170 | `IdMsg` | `SJShowReq` | 5 |
| 164 | `AuctionShelvesReq` | `PaiMaiList` | 5 |
| 166 | `IntMsg` | `PaiMaiList` | 5 |
| 162 | `AuctionBuyReq` | `—` | 5 |
| 161 | `IdMsg` | `PaiMaiList` | 4 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 214 | `IdMsg` | `—` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 39 | `IdMsg` | `IdMsg` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 63 | `IntStrMsg` | `UpgradeResp` | 1 |
| 54 | `IntMsg` | `Int2Msg` | 1 |

### 已实现但客户端本次没发过

- 38 `IdMsg` → `—`
- 64 `IntStrMsg` → `RefineResp`
- 83 `IdMsg` → `—`
- 101 `IntMsg` → `Boxjf`
- 153 `IntStrMsg` → `IntMsg`
- 169 `—` → `RecordsList`
- 171 `PMSearch` → `PaiMaiList`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 356 | `（无请求体）` | `PushMessageResps` | 113 |
| 401 | `IntMsg` | `BossPanelResp` | 113 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 113 |
| 377 | `（无请求体）` | `HaoYouListResp` | 106 |
| 7 | `（无请求体）` | `—` | 106 |
| 23 | `（无请求体）` | `—` | 106 |
| 696 | `（无请求体）` | `HuanHuaResp` | 106 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 321 | `IdMsg` | `CopyMapMonster` | 17 |
| 182 | `IdMsg` | `—` | 4 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |

## 完全没实现也没见过的

共 154 条，见 `proto/msgmap.json` 的 `req` 键。
