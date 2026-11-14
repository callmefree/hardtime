# P2 覆盖度：C2S 消息实现进度

> 由 `tools/` 下的统计脚本生成（handler 表扫 `server/src/index.ts`，实测次数扫 `captures/traffic-*.jsonl`）。

- `proto/msgmap.json` 里带请求体的 C2S 编号：**226** 条
- 服务端已写 handler：**38** 条（新增 681/682/683/684 坐骑）
- 客户端实测发过：**60** 条，其中已实现 34 条、未实现 26 条

## 已实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 1 | `LoginAuthReq` | `LoginAuthRes` | 128 |
| 2 | `CreatePlayerReq` | `LoginAuthRes` | 2 |
| 3 | `IdMsg` | `LoginPlayerRes` | 118 |
| 5 | `IdMsg` | `IdMsg` | 5095 |
| 6 | `UseItemReq` | `—` | 2 |
| 8 | `IntMsg` | `ItemsResp` | 1008 |
| 13 | `MoveReq` | `MoveReq` | 457 |
| 14 | `MoveReq` | `MoveReq` | 3420 |
| 22 | `ReliveReq` | `ReliveResp` | 1 |
| 35 | `LoginAuthReq` | `—` | 56 |
| 38 | `IdMsg` | `—` | 0 |
| 51 | `EquipTakeOffReq` | `—` | 3 |
| 52 | `EquipPutOnReq` | `—` | 6 |
| 53 | `StrengthReq` | `StrengthResp` | 8 |
| 55 | `PickMsg` | `PickMsg` | 15 |
| 81 | `IdMsg` | `—` | 4 |
| 82 | `IdMsg` | `—` | 2 |
| 83 | `IdMsg` | `—` | 0 |
| 101 | `IntMsg` | `Boxjf` | 0 |
| 102 | `IdMsg` | `BoxOpenResp` | 1 |
| 111 | `ReleaseSkill` | `ReleaseSkillResp` | 52 |
| 151 | `IntMsg` | `YJListInfo` | 164 |
| 152 | `IntStrMsg` | `ItemsResp` | 1 |
| 153 | `IntStrMsg` | `IntMsg` | 0 |
| 154 | `IntMsg` | `ItemsResp` | 1 |
| 155 | `IntStrMsg` | `YJInfo2` | 1 |
| 201 | `Int2StrMsg` | `MapChangeRes` | 2 |
| 209 | `IdMsg` | `—` | 1 |
| 214 | `IdMsg` | `—` | 2 |
| 221 | `（无请求体）` | `SCInfoList` | 90 |
| 222 | `SImap` | `Int4StrMsg` | 11 |
| 323 | `IdMsg` | `MapBossInfo` | 6 |
| 421 | `IdMsg` | `IntStr2Msg` | 3 |
| 422 | `IdMsg` | `IdStrs` | 3 |

## 客户端在发、尚未实现

| msgId | 请求 | 响应 | 实测次数 |
|---|---|---|---|
| 734 | `IntMsg` | `IntStrMsgList` | 238 |
| 621 | `（无请求体）` | `MingRenTangRes` | 119 |
| 631 | `（无请求体）` | `ArenaRankInfo` | 119 |
| 652 | `（无请求体）` | `LunZhiHuoDongInfo` | 119 |
| 684 | `（无请求体）` | `StablesResp` | 119 |
| 682 | `IntMsg` | `StablesInfoResp` | 119 |
| 731 | `（无请求体）` | `QDInfo` | 119 |
| 736 | `（无请求体）` | `FundInfo` | 119 |
| 743 | `（无请求体）` | `NewYearInfo` | 119 |
| 746 | `（无请求体）` | `NianShouInfo` | 119 |
| 356 | `（无请求体）` | `PushMessageResps` | 88 |
| 494 | `IntMsg` | `ZunxiangInfo` | 88 |
| 495 | `（无请求体）` | `IntStrList` | 88 |
| 401 | `IntMsg` | `BossPanelResp` | 88 |
| 424 | `（无请求体）` | `MeiRiRenWuPanel` | 88 |
| 721 | `（无请求体）` | `TeamFuBenStatus` | 88 |
| 404 | `（无请求体）` | `GuaJiInfoResp` | 81 |
| 377 | `（无请求体）` | `HaoYouListResp` | 81 |
| 7 | `（无请求体）` | `（无响应体）` | 81 |
| 23 | `（无请求体）` | `（无响应体）` | 81 |
| 426 | `（无请求体）` | `ZhanLingPanel` | 81 |
| 233 | `（无请求体）` | `ShowBangPaiInfoResp` | 81 |
| 223 | `（无请求体）` | `SCInfoList` | 81 |
| 696 | `（无请求体）` | `HuanHuaResp` | 81 |
| 461 | `IdMsg` | `IdMsg` | 62 |
| 188 | `QuickMoveResp` | `QuickMoveResp` | 46 |
| 493 | `IntMsg` | `IntStrList` | 14 |
| 321 | `IdMsg` | `CopyMapMonster` | 5 |
| 326 | `（无请求体）` | `QinJiaoInfo` | 3 |
| 39 | `IdMsg` | `IdMsg` | 1 |

其中 `494/721/221/188/326` 这类响应只有 repeated 字段的，空包编码后是 0 字节，
客户端 `SocketManager.onMessage` 会把载荷判成 `null` —— 通用兜底对它们直接整帧不发（`generic skip(empty)`）。

## 其余（客户端还没走到）

9, 12, 25, 27, 29, 30, 39, 40, 41, 54, 56, 57, 58, 59, 60, 61, 62, 63, 64, 85, 161, 162, 163, 164, 166, 170, 171, 182, 183, 184, 185, 186, 187, 188, 189, 190, 191, 192, 194, 196, 198, 203, 204, 207, 210, 211, 215, 224, 226, 227, 231, 232, 237, 239, 240, 241, 243, 245, 246, 249, 251, 253, 254, 256, 262, 263, 266, 267, 268, 269, 271, 272, 273, 275, 276, 279, 281, 301, 302, 303, 304, 305, 306, 307, 309, 310, 312, 313, 314, 316, 319, 320, 321, 322, 324, 325, 328, 329, 330, 332, 351, 355, 371, 373, 375, 378, 379, 391, 401, 402, 403, 409, 425, 427, 452, 453, 454, 461, 471, 472, 474, 476, 477, 481, 491, 492, 493, 494, 496, 497, 498, 500, 501, 502, 503, 521, 522, 523, 525, 541, 542, 543, 551, 591, 611, 622, 634, 635, 638, 639, 641, 642, 644, 651, 663, 664, 666, 669, 670, 672, 673, 682, 683, 691, 692, 693, 694, 695, 701, 702, 703, 704, 705, 706, 707, 709, 710, 712, 713, 714, 716, 718, 719, 720, 732, 734, 735, 737, 740, 742, 744, 748, 750
