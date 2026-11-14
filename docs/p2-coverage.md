# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 17 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**71** 条
- 客户端实测发过：**76** 条，其中已实现 66 条、未实现 10 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 6262 |
| 14 | `MoveReq` | `MoveReq` | 3426 |
| 8 | `IntMsg` | `ItemsResp` | 1368 |
| 13 | `MoveReq` | `MoveReq` | 461 |
| 734 | `IntMsg` | `IntStrMsgList` | 333 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 255 |
| 3 | `IdMsg` | `LoginPlayerRes` | 245 |
| 151 | `IntMsg` | `YJListInfo` | 215 |
| 731 | `（无请求体）` | `QDInfo` | 188 |
| 684 | `（无请求体）` | `StablesResp` | 171 |
| 682 | `IntMsg` | `StablesInfoResp` | 171 |
| 736 | `（无请求体）` | `FundInfo` | 169 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 168 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 168 |
| 743 | `（无请求体）` | `NewYearInfo` | 168 |
| 746 | `（无请求体）` | `NianShouInfo` | 168 |
| 621 | `（无请求体）` | `MingRenTangRes` | 165 |
| 494 | `IntMsg` | `ZunxiangInfo` | 121 |
| 221 | `（无请求体）` | `SCInfoList` | 117 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 116 |
| 495 | `（无请求体）` | `IntStrList` | 113 |
| 223 | `（无请求体）` | `SCInfoList` | 112 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 109 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 106 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 106 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 104 |
| 35 | `LoginAuthReq` | `—` | 77 |
| 461 | `IdMsg` | `IdMsg` | 63 |
| 493 | `IntMsg` | `IntStrList` | 53 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 732 | `IntStrMsg` | `IntStrs` | 17 |
| 53 | `StrengthReq` | `StrengthResp` | 15 |
| 222 | `SImap` | `Int4StrMsg` | 14 |
| 323 | `IdMsg` | `MapBossInfo` | 14 |
| 421 | `IdMsg` | `IntStr2Msg` | 12 |
| 422 | `IdMsg` | `IdStrs` | 12 |
| 737 | `Int2Msg` | `IntStrs` | 10 |
| 52 | `EquipPutOnReq` | `—` | 9 |
| 681 | `（无请求体）` | `IntMsg` | 8 |
| 492 | `Int3Msg` | `Int2Strs` | 8 |
| 81 | `IdMsg` | `—` | 7 |
| 683 | `IntStrMsg` | `—` | 7 |
| 224 | `SImap` | `Int3StrMsg` | 7 |
| 51 | `EquipTakeOffReq` | `—` | 6 |
| 451 | `（无请求体）` | `QDInfo` | 6 |
| 491 | `IntMsg` | `FundInfo` | 6 |
| 22 | `ReliveReq` | `ReliveResp` | 5 |
| 6 | `UseItemReq` | `—` | 5 |
| 82 | `IdMsg` | `—` | 5 |
| 209 | `IdMsg` | `—` | 5 |
| 735 | `IntStrMsg` | `IntMsg` | 5 |
| 750 | `IntMsg` | `FundInfo` | 5 |
| 102 | `IdMsg` | `BoxOpenResp` | 4 |
| 155 | `IntStrMsg` | `YJInfo2` | 4 |
| 152 | `IntStrMsg` | `ItemsResp` | 4 |
| 226 | `Int2Msg` | `SMshopInfo` | 4 |
| 227 | `SImap` | `Int4StrMsg` | 4 |
| 452 | `IntStrMsg` | `IdsMsg` | 4 |
| 453 | `IdMsg` | `IdsMsg` | 4 |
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

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 356 | `（无请求体）` | `PushMessageResps` | 112 |
| 401 | `IntMsg` | `BossPanelResp` | 112 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 112 |
| 377 | `（无请求体）` | `HaoYouListResp` | 105 |
| 7 | `（无请求体）` | `—` | 105 |
| 23 | `（无请求体）` | `—` | 105 |
| 696 | `（无请求体）` | `HuanHuaResp` | 105 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 321 | `IdMsg` | `CopyMapMonster` | 14 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |

## 完全没实现也没见过的

共 162 条，见 `proto/msgmap.json` 的 `req` 键。
