# P2 覆盖度：C2S 消息实现进度

> 由 `node tools/coverage.mjs` 生成（扫 handler 表 / `captures/traffic-*.jsonl` / `proto/msgmap.json`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条（另有 6 条无请求体的 C2S，客户端直接发空包）
- 服务端已写 handler：**49** 条
- 客户端实测发过：**71** 条，其中已实现 45 条、未实现 26 条

## 已实现（按实测次数排序）

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 5 | `IdMsg` | `IdMsg` | 5900 |
| 14 | `MoveReq` | `MoveReq` | 3426 |
| 8 | `IntMsg` | `ItemsResp` | 1208 |
| 13 | `MoveReq` | `MoveReq` | 461 |
| 151 | `IntMsg` | `YJListInfo` | 192 |
| 1 | `LoginAuthReq` | `LoginAuthRes` | 163 |
| 731 | `（无请求体）` | `QDInfo` | 156 |
| 3 | `IdMsg` | `LoginPlayerRes` | 153 |
| 684 | `（无请求体）` | `StablesResp` | 148 |
| 682 | `IntMsg` | `StablesInfoResp` | 148 |
| 221 | `（无请求体）` | `SCInfoList` | 104 |
| 223 | `（无请求体）` | `SCInfoList` | 99 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 92 |
| 35 | `LoginAuthReq` | `—` | 67 |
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
| 734 | `IntMsg` | `IntStrMsgList` | 288 |
| 621 | `（无请求体）` | `MingRenTangRes` | 144 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 144 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 144 |
| 736 | `（无请求体）` | `FundInfo` | 144 |
| 743 | `（无请求体）` | `NewYearInfo` | 144 |
| 746 | `（无请求体）` | `NianShouInfo` | 144 |
| 494 | `IntMsg` | `ZunxiangInfo` | 105 |
| 356 | `（无请求体）` | `PushMessageResps` | 102 |
| 495 | `（无请求体）` | `IntStrList` | 102 |
| 401 | `IntMsg` | `BossPanelResp` | 102 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 102 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 102 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 95 |
| 377 | `（无请求体）` | `HaoYouListResp` | 95 |
| 7 | `（无请求体）` | `—` | 95 |
| 23 | `（无请求体）` | `—` | 95 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 95 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 95 |
| 696 | `（无请求体）` | `HuanHuaResp` | 95 |
| 461 | `IdMsg` | `IdMsg` | 62 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 493 | `IntMsg` | `IntStrList` | 35 |
| 321 | `IdMsg` | `CopyMapMonster` | 10 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |
| 39 | `IdMsg` | `IdMsg` | 1 |

## 完全没实现也没见过的

共 157 条，见 `proto/msgmap.json` 的 `req` 键。
