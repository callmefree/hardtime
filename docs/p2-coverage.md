# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 14 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**62** 条
- 客户端实测发过：**74** 条，其中已实现 58 条、未实现 16 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 6070 |
| 14 | `MoveReq` | `MoveReq` | 3426 |
| 8 | `IntMsg` | `ItemsResp` | 1288 |
| 13 | `MoveReq` | `MoveReq` | 461 |
| 734 | `IntMsg` | `IntStrMsgList` | 310 |
| 151 | `IntMsg` | `YJListInfo` | 202 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 173 |
| 731 | `（无请求体）` | `QDInfo` | 166 |
| 3 | `IdMsg` | `LoginPlayerRes` | 163 |
| 684 | `（无请求体）` | `StablesResp` | 158 |
| 682 | `IntMsg` | `StablesInfoResp` | 158 |
| 736 | `（无请求体）` | `FundInfo` | 156 |
| 621 | `（无请求体）` | `MingRenTangRes` | 155 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 155 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 155 |
| 743 | `（无请求体）` | `NewYearInfo` | 155 |
| 746 | `（无请求体）` | `NianShouInfo` | 155 |
| 494 | `IntMsg` | `ZunxiangInfo` | 113 |
| 221 | `（无请求体）` | `SCInfoList` | 109 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 108 |
| 223 | `（无请求体）` | `SCInfoList` | 104 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 101 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 92 |
| 35 | `LoginAuthReq` | `—` | 72 |
| 55 | `PickMsg` | `PickMsg` | 19 |
| 222 | `SImap` | `Int4StrMsg` | 11 |
| 323 | `IdMsg` | `MapBossInfo` | 11 |
| 53 | `StrengthReq` | `StrengthResp` | 10 |
| 732 | `IntStrMsg` | `IntStrs` | 8 |
| 52 | `EquipPutOnReq` | `—` | 6 |
| 681 | `（无请求体）` | `IntMsg` | 5 |
| 81 | `IdMsg` | `—` | 4 |
| 683 | `IntStrMsg` | `—` | 4 |
| 224 | `SImap` | `Int3StrMsg` | 4 |
| 737 | `Int2Msg` | `IntStrs` | 4 |
| 421 | `IdMsg` | `IntStr2Msg` | 3 |
| 422 | `IdMsg` | `IdStrs` | 3 |
| 51 | `EquipTakeOffReq` | `—` | 3 |
| 451 | `（无请求体）` | `QDInfo` | 3 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 22 | `ReliveReq` | `ReliveResp` | 2 |
| 6 | `UseItemReq` | `—` | 2 |
| 82 | `IdMsg` | `—` | 2 |
| 209 | `IdMsg` | `—` | 2 |
| 214 | `IdMsg` | `—` | 2 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 491 | `IntMsg` | `FundInfo` | 2 |
| 492 | `Int3Msg` | `Int2Strs` | 2 |
| 735 | `IntStrMsg` | `IntMsg` | 2 |
| 750 | `IntMsg` | `FundInfo` | 2 |
| 102 | `IdMsg` | `BoxOpenResp` | 1 |
| 155 | `IntStrMsg` | `YJInfo2` | 1 |
| 152 | `IntStrMsg` | `ItemsResp` | 1 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 226 | `Int2Msg` | `SMshopInfo` | 1 |
| 227 | `SImap` | `Int4StrMsg` | 1 |
| 452 | `IntStrMsg` | `IdsMsg` | 1 |
| 453 | `IdMsg` | `IdsMsg` | 1 |

### 已实现但客户端本次没发过

- 38 `IdMsg` → `—`
- 83 `IdMsg` → `—`
- 101 `IntMsg` → `Boxjf`
- 153 `IntStrMsg` → `IntMsg`

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 356 | `（无请求体）` | `PushMessageResps` | 107 |
| 495 | `（无请求体）` | `IntStrList` | 107 |
| 401 | `IntMsg` | `BossPanelResp` | 107 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 107 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 100 |
| 377 | `（无请求体）` | `HaoYouListResp` | 100 |
| 7 | `（无请求体）` | `—` | 100 |
| 23 | `（无请求体）` | `—` | 100 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 100 |
| 696 | `（无请求体）` | `HuanHuaResp` | 100 |
| 461 | `IdMsg` | `IdMsg` | 62 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 493 | `IntMsg` | `IntStrList` | 45 |
| 321 | `IdMsg` | `CopyMapMonster` | 10 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |
| 39 | `IdMsg` | `IdMsg` | 1 |

## 完全没实现也没见过的

共 162 条，见 `proto/msgmap.json` 的 `req` 键。
