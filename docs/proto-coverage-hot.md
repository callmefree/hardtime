# 热更表全协议覆盖度（C2S 727 / S2C 1064）

> 由 `node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md` 生成，勿手改表格数字。
> 机器可读：`node tools/coverage-hot.mjs --json /workspace/.tmp/coverage-hot.json`；门禁：`node tools/check-coverage-hot.mjs`。

## 0. 结论速览

| 维度 | 数值 | 口径 |
|---|---|---|
| 热更表消息号 | req 727 / resp 1064 / 并集 1298 | `proto/hot/msgmap.json` |
| 服务端 handler | **204** | `server/src/index.ts` handler 表 |
| 服务端字面量下发号 | **167** | `ctx.send(<id>)` / `sendAs(<id>)` |
| C2S 客户端可达 | **1007**（有请求体 696 + 无请求体 311） | client-hot 源码引用 ∩ 热更表 |
| C2S 已实现 / 缺口 | **189 / 818**（18.8%） | 可达 ∩ handler |
| S2C 客户端有消费者 | **846** | client-hot 源码引用 ∩ 热更表 |
| S2C 已下发 / 缺口 | **127 / 719**（15.0%） | 消费者 ∩ 字面量下发 |
| 表外死号 | handler 5 / send 0 | 号不在 req ∪ resp |

## 1. 为什么不是「727 条全写 handler」

- 727 是**热更表里注册了请求类型的 C2S 号**，不等于客户端会发的号：客户端实际可达 1007 个（含 311 个无请求体、客户端发空包的号）。
- 727 个里有 696 个客户端真的会发（另有 311 个无请求体号同样会发）；剩下 31 个在 client-hot 里没有任何发送点，属官方保留/服务端专用；给它们写 handler 只会增加死代码，5 个表外死号已由门禁守住。
- S2C 同理：1064 个号里客户端只有 846 个消费者（`netFun` / `addEvent` / `RECEIVE_MSG` 三机制并集），剩下的是服务端侧或弃用号。

## 2. C2S 缺口按客户端模块归组（前 25）

| 模块 | 缺口号数 | 号列表（前 12） |
|---|---|---|
| `FubenView.ts` | 12 | 277, 320, 343, 346, 752, 789, 1417, 1496, 1642, 1786, 1822, 1843 |
| `FubenRoomDlg.ts` | 11 | 322, 327, 329, 783, 784, 785, 791, 797, 1072, 1074, 1075 |
| `LikeDaoYingMapManager.ts` | 8 | 1491, 1498, 1499, 1500, 1782, 1788, 1789, 1790 |
| `SpringBuyVitDlg.ts` | 7 | 911, 920, 1328, 1435, 1485, 1578, 2149 |
| `ArenaSignUpDlg.ts` | 6 | 200, 645, 962, 963, 973, 974 |
| `HuanJingHuobanItem.ts` | 6 | 946, 947, 948, 1839, 1840, 1841 |
| `GuildManager.ts` | 6 | 1403, 1622, 1802, 1817, 1951, 1954 |
| `ElevenActManager.ts` | 6 | 1431, 1433, 1436, 1438, 1448, 1450 |
| `MTManager.ts` | 6 | 1681, 1683, 1687, 1692, 1702, 1705 |
| `ActManager.ts` | 5 | 773, 777, 824, 828, 1793 |
| `BattlefrontMainView.ts` | 5 | 1141, 1146, 1152, 1153, 1191 |
| `XinShouActManager.ts` | 5 | 1171, 1173, 1175, 1184, 1187 |
| `TBActivityManager.ts` | 5 | 1201, 1206, 1209, 1211, 1215 |
| `GuildBossDlg.ts` | 5 | 1401, 1621, 1801, 1981, 2017 |
| `GuildLongTeamInfoDlg.ts` | 5 | 1623, 1625, 1628, 1629, 1631 |
| `GuildUltBossTeamInfoDlg.ts` | 5 | 1803, 1805, 1808, 1809, 1811 |
| `KaoRouFormationDlg.ts` | 5 | 1902, 1903, 1907, 1909, 1915 |
| `HJZCRoomDlg.ts` | 5 | 2094, 2096, 2098, 2099, 2104 |
| `BattlefrontView.ts` | 4 | 124, 1156, 1164, 1427 |
| `FubenHuobanItem.ts` | 4 | 328, 334, 1073, 1081 |
| `FubenMeetingView.ts` | 4 | 337, 338, 787, 803 |
| `ChenYiUpDlg.ts` | 4 | 561, 562, 564, 565 |
| `NewYearBuyCount.ts` | 4 | 673, 676, 995, 1666 |
| `SpringPrizeDrawDlg.ts` | 4 | 738, 740, 741, 742 |
| `AprilFoolsGiftView.ts` | 4 | 905, 906, 1856, 1865 |

## 3. S2C 缺口按响应类型归组（前 20）

| 响应类型 | 缺口号数 | 号列表（前 10） |
|---|---|---|
| `IdMsg` | 114 | 28, 50, 69, 183, 185, 194, 272, 276, 284, 320 … |
| `IntMsg` | 89 | 36, 86, 124, 200, 228, 239, 242, 336, 337, 338 … |
| `IntStrMsg` | 72 | 71, 116, 119, 120, 122, 238, 252, 317, 332, 378 … |
| `Accepttask` | 35 | 411, 592, 595, 596, 612, 653, 654, 657, 658, 755 … |
| `Int2Msg` | 30 | 33, 103, 225, 427, 563, 573, 660, 806, 904, 912 … |
| `Int2StrMsg` | 22 | 68, 117, 199, 405, 478, 572, 683, 953, 982, 1073 … |
| `RobotAccepttask` | 16 | 410, 757, 1051, 1184, 1187, 1327, 1448, 1533, 1692, 1705 … |
| `QDInfo` | 16 | 901, 916, 1171, 1201, 1281, 1311, 1332, 1431, 1481, 1521 … |
| `IdsMsg` | 12 | 21, 113, 115, 479, 532, 686, 687, 1920, 1956, 1961 … |
| `NewYearInfo` | 10 | 907, 923, 1175, 1283, 1317, 1340, 1438, 1488, 1527, 1552 |
| `Int3Msg` | 8 | 197, 777, 932, 1349, 1350, 1525, 1833, 2102 |
| `IntStrList` | 7 | 90, 801, 1362, 1771, 1872, 2046, 2127 |
| `IntStrMsgList` | 7 | 431, 726, 739, 1179, 1321, 1366, 1793 |
| `Int4StrMsg` | 7 | 661, 671, 674, 722, 1661, 1782, 2087 |
| `NianShouMapMsg` | 7 | 752, 1417, 1496, 1642, 1786, 1822, 1843 |
| `XunBaoInfo` | 7 | 909, 914, 1441, 1445, 1851, 1857, 1858 |
| `StartGame` | 6 | 309, 347, 709, 797, 1631, 1811 |
| `Str2Msg` | 6 | 360, 1426, 1473, 2078, 2085, 2086 |
| `FundInfo` | 6 | 903, 918, 1313, 1433, 1483, 2147 |
| `RoomConditions` | 5 | 301, 701, 787, 1632, 1812 |

## 4. 复现与门禁

```bash
cd /workspace/hardtime
node tools/coverage-hot.mjs                    # 摘要 + 数字
node tools/check-coverage-hot.mjs              # 门禁（死号=0 / 真机发过的号全有 handler / 棘轮不回退）
node tools/coverage-hot.mjs --md docs/proto-coverage-hot.md   # 重生成本文
```

> 诚实边界：本文只统计「可达面 / 已实现面」，不代表语义正确。已实现 handler 的字段级正确性由 `tools/check-proto-compat-full.mjs`（读键/写键比对）与各系统探针保证；缺口号当前的客户端行为是`GENERIC_RESP` 兜底（回全零合法包或跳过空包），不会让 UI 卡死，但面板是空的。
