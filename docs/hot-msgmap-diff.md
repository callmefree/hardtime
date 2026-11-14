# 热更包 1.0.482 消息号表比对（APK 226/303 → 热更 727/1064）

> 由 `python3 tools/extract_msgmap.py` 生成。机器可读产物：`proto/hot/msgmap.json`（热更新表）、`proto/hot/msgmap-diff.json`（完整差异与断言）。
> 配套 schema：`proto/hot/gamepb.proto` / `proto/hot/schema.json` 由 `tools/gen_proto.mjs` 指向热更 bundle 反生成。
> `proto/msgmap.json` 与 `proto/gamepb.proto`（APK 版）**未改动**：`server/src/proto.ts`、`tools/coverage.mjs` 与 30+ 个 `probe-*.mjs` 直接读它们。

## 0. 结论速览

| 方向 | APK 旧表 | 热更新表 | 新增 | 删除 | 重命名 | 未变 |
| --- | --- | --- | --- | --- | --- | --- |
| C2S / req | 226 | 727 | **501** | 0 | 16 | 210 |
| S2C / resp | 303 | 1064 | **761** | 0 | 17 | 286 |

- 旧表是热更新表的**严格子集**（`removed = 0`）：APK 的 226/303 条消息号与类型全部保留，热更只是往后追加并改了少数语义。
- 新增 501 + 761 = **1262** 个编号，其中绝大多数是**通用消息复用旧类型**：req 480/501、resp 423/761。
- 真正引入新消息类型（旧 `gamepb.proto` 的 237 个 message 里没有）的只有 req 21 / resp 338，共 **359** 条——这才是 P2 需要逐条定字段语义的新面。
- 另有 req 16 / resp 17 个**同号改类型**（如 `41 Int3Str3Msg -> CrossLoginMsg`），属协议语义变更，不能按旧表解码。
- id 范围从旧的 1..753 扩到 **1..2149**（含 `2e3` = 2000 这类科学计数法字面量）。

## 1. 数据来源与复现

| 角色 | 路径 | 字节 | sha256（前 16） |
| --- | --- | --- | --- |
| 新表来源 | `client-hot/MessageProto.ts` | 134658 | `79682a53d4cee656` |
| 旧表基线 | `proto/msgmap.json` | 11453 | `e19c9fa64bebd668` |
| 防呆对照 | `client-js/MessageProto.ts` | 36671 | `e107e9d552cf44fa` |

```bash
cd /workspace/hardtime
# 1) 先用现有 tools/gen_proto.mjs 反生成热更 schema（不覆盖 APK 版）
GAME_BUNDLE=backups/cache-20261114-after/update_res/assets/script/index.js node tools/gen_proto.mjs proto/hot
# 2) 抽取新 msgmap + 差异 + 本报告
python3 tools/extract_msgmap.py
```

## 2. 抽取口径与双向防呆

- 正则：`(req|resp)ProtoMap\.set\(\s*([^,]+?)\s*,\s*C\.([A-Za-z0-9_]+)\s*\)`；用同一份 `SET_ANY` 计数，断言 `总 set() 调用数 == 成功解析数`，故无漏抽/误抽。
- id 字面量：`dec / hex / float / sci` 四类，全部断言为整数；本包实测 `{'dec': 1789, 'sci': 2}`，`unparsed = 0`。
- `Map.set` 是 last-wins：按源码顺序覆盖；断言 `同一 id 被以两个不同类型名注册 = 0`（实测 0），避免静默选边。
- **双向防呆**：用同一抽取器处理 `client-js/MessageProto.ts`，重建出的表必须与 `proto/msgmap.json` 逐键相同。

| 防呆项 | 重建条数 | 与基线一致 |
| --- | --- | --- |
| req | 226 | `True` |
| resp | 303 | `True` |

两者均为 `True`，因此下面所有差异都是**真实版本差异**，不是解析误差。

## 3. 总体差异

| 方向 | 旧 | 新 | 新增 | 删除 | 重命名 | 未变 | 新增-通用 | 新增-新系统 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C2S | 226 | 727 | 501 | 0 | 16 | 210 | 480 | 21 |
| S2C | 303 | 1064 | 761 | 0 | 17 | 286 | 423 | 338 |

- `removed = 0`：旧表 226/303 条全部保留，新增是纯追加。
- 分类口径：某编号的**类型名在旧 `proto/gamepb.proto` 的 message 集合中**即为 `generic`（通用消息换了个新号），否则为 `new-system`。

## 4. 重命名（同号改类型）

### 4.1 C2S / req（16 条）

| id | 旧类型 | 新类型 |
| --- | --- | --- |
| 41 | `Int3Str3Msg` | `CrossLoginMsg` |
| 53 | `StrengthReq` | `StrengthReqVer` |
| 54 | `IntMsg` | `StrengSuitInfo` |
| 81 | `IdMsg` | `IdMsgVer` |
| 82 | `IdMsg` | `IdMsgVer` |
| 83 | `IdMsg` | `IdMsgVer` |
| 85 | `IdMsg` | `IdMsgVer` |
| 191 | `IdMsg` | `IntStrMsg` |
| 192 | `IntMsg` | `Int2Msg` |
| 328 | `IdMsg` | `IntStrMsg` |
| 471 | `IntMsg` | `Int2Msg` |
| 472 | `IntStrMsg` | `IntStr2Msg` |
| 476 | `Int2Str2Msg` | `Int3Str2Msg` |
| 622 | `IdMsg` | `IntStrMsgVer` |
| 683 | `IntStrMsg` | `Int2StrMsg` |
| 718 | `IdMsg` | `IntStrMsg` |

### 4.2 S2C / resp（17 条）

| id | 旧类型 | 新类型 |
| --- | --- | --- |
| 53 | `StrengthResp` | `StrengthResps` |
| 54 | `Int2Msg` | `StrengSuitInfo` |
| 114 | `Id2Msg` | `Int2Str2Msg` |
| 191 | `IdMsg` | `IntStrMsg` |
| 192 | `IntMsg` | `Int2Msg` |
| 197 | `Int2Msg` | `Int3Msg` |
| 266 | `IntStrMsgList` | `BattlefrontTeam` |
| 327 | `AroundPlayer` | `Partners` |
| 493 | `IntStrList` | `GiftList` |
| 501 | `Str2Msg` | `Str3Msg` |
| 502 | `Str2Msg` | `Str3Msg` |
| 572 | `IntStrMsg` | `Int2StrMsg` |
| 573 | `IntMsg` | `Int2Msg` |
| 581 | `IntMsg` | `Int2Msg` |
| 582 | `IntMsg` | `Int2Msg` |
| 621 | `MingRenTangRes` | `MingRenTangData` |
| 717 | `AroundPlayer` | `Partners` |

## 5. 新增编号清单（完整，按类型分组）

> 每个新增编号都出现在下表某一行的「编号」列；连续号写成 `a-b` 区间。逐 id 的 `class` 标记见 `proto/hot/msgmap-diff.json` 的 `diff.<方向>.added_entries`。

### 5.1 C2S / req 新增 501 条

| 分类 | 类型 | 条数 | 编号 |
| --- | --- | --- | --- |
| 新系统 | `ApplyMercenary` | 1 | 1004 |
| 新系统 | `BattlefrontTeam` | 1 | 1147 |
| 新系统 | `CreateMjRoom` | 1 | 782 |
| 新系统 | `GrillTeam` | 1 | 1902 |
| 新系统 | `GrillTiaoZhanTeam` | 3 | 1907, 1909, 1915 |
| 新系统 | `Id2MsgVer` | 1 | 624 |
| 新系统 | `IdMsgVer` | 1 | 87 |
| 新系统 | `Int2StrList` | 1 | 1996 |
| 新系统 | `Int3Str2Msg` | 2 | 1905, 2075 |
| 新系统 | `IntStr3Msg` | 3 | 1011-1012, 1726 |
| 新系统 | `IntStr4Msg` | 2 | 2020, 2026 |
| 新系统 | `IntsStrsMsg` | 1 | 1536 |
| 新系统 | `ReforgeReq` | 1 | 67 |
| 新系统 | `Str3Msg` | 1 | 965 |
| 新系统 | `WXEncryptedData` | 1 | 775 |
| 通用 | `DecomposeReq` | 1 | 66 |
| 通用 | `Embassy` | 1 | 483 |
| 通用 | `Id2Msg` | 13 | 342, 788, 821-822, 1295, 1634, 1724, 1727, 1814, 1962, 1964, 2021, 2096 |
| 通用 | `IdMsg` | 168 | 48, 69-70, 219, 283, 285, 331, 341, 344, 412, 526, 567-569, 603, 685, 688, 697-698, 700, 724-725, 761, 772, 774, 778, 785-786, 789-790, 792, 798, 802, 804, 825, 829, 910, 945, 968, 972, 974, 983-984, 986, 988, 993, 1002, 1005-1006, 1052, 1061, 1075-1077, 1101, 1103, 1110, 1112, 1132, 1143, 1180, 1193, 1203, 1212-1213, 1263-1265, 1267, 1288, 1291-1292, 1303-1304, 1322, 1335, 1337-1338, 1347, 1363, 1367, 1372-1373, 1391, 1401, 1415, 1422, 1442, 1472, 1551, 1556, 1563, 1565, 1581, 1583, 1604, 1622, 1625, 1627, 1633, 1638-1639, 1664, 1694-1695, 1711, 1722-1723, 1725, 1754, 1794, 1802, 1805, 1807, 1813, 1818-1819, 1831, 1835, 1837, 1841, 1853, 1868-1870, 1873, 1886, 1901, 1906, 1914, 1916-1918, 1921, 1923, 1942, 1954-1955, 1963, 1967, 1973, 1976, 1984-1985, 1987, 2006, 2015-2016, 2019, 2042-2044, 2047, 2051-2053, 2063, 2076-2077, 2081, 2093-2094, 2099, 2105, 2123-2125, 2128 |
| 通用 | `IdsMsg` | 1 | 1961 |
| 通用 | `Int2Msg` | 21 | 103, 555, 904, 912, 919, 944, 964, 1207, 1214, 1271, 1314, 1365, 1434, 1443, 1484, 1526, 1538, 1577, 1684, 1859, 2148 |
| 通用 | `Int2Str2Msg` | 3 | 946, 1669-1670 |
| 通用 | `Int2StrMsg` | 20 | 68, 199, 676, 948-949, 975, 982, 1073, 1299-1300, 1498, 1601, 1605, 1666, 1696, 1788, 1882, 1924, 1970, 1993 |
| 通用 | `Int3Msg` | 3 | 932, 1525, 1995 |
| 通用 | `Int3Str3Msg` | 3 | 357, 963, 1109 |
| 通用 | `Int3StrMsg` | 3 | 1010, 1104, 1106 |
| 通用 | `Int4StrMsg` | 1 | 2087 |
| 通用 | `IntMsg` | 93 | 86, 124, 200, 228, 282, 326, 337-339, 413, 430, 571, 581-582, 675, 781, 803, 805, 905, 911, 913, 920-921, 927, 931, 934-936, 942, 969, 971, 1071, 1078, 1092-1093, 1102, 1111, 1117, 1173, 1182, 1194, 1206, 1208, 1211, 1287, 1296, 1298, 1315, 1324, 1328, 1336, 1339, 1361, 1368-1369, 1402-1403, 1413, 1435-1436, 1444, 1471, 1485-1486, 1493, 1497, 1524, 1529, 1537, 1543, 1549-1550, 1564, 1573, 1578, 1582, 1587-1588, 1663, 1685, 1690, 1752, 1787, 1842, 1852, 1862, 1884, 1982, 2009, 2104, 2133, 2145, 2149 |
| 通用 | `IntStr2Msg` | 5 | 554, 1123, 1728, 2000, 2095 |
| 通用 | `IntStrMsg` | 112 | 71, 317, 334, 553, 645, 723, 756, 771, 794-796, 823, 902, 906, 908, 917, 922, 924, 947, 973, 985, 987, 991-992, 994, 1054, 1074, 1081, 1119, 1172, 1174, 1176, 1185, 1188, 1202, 1204-1205, 1268, 1282, 1284, 1294, 1301, 1312, 1316, 1318, 1326, 1333-1334, 1341, 1382, 1404, 1427, 1432, 1437, 1439, 1447, 1482, 1487, 1489, 1499-1500, 1514, 1522, 1528, 1530, 1534, 1542, 1544, 1546, 1553, 1572, 1574, 1591, 1611, 1624, 1626, 1651, 1682, 1686, 1688, 1704, 1762, 1772, 1789-1790, 1804, 1806, 1839-1840, 1865, 1888, 1904, 1953, 1965, 1968, 1971-1972, 1974-1975, 1997, 2072-2074, 2088, 2097-2098, 2132, 2134, 2137, 2142, 2144, 2146 |
| 通用 | `JoinRoom` | 6 | 348, 783, 793, 1151, 1630, 1810 |
| 通用 | `KickRoom` | 6 | 784, 791, 1628-1629, 1808-1809 |
| 通用 | `MoveReq` | 1 | 1163 |
| 通用 | `RoomConditions` | 3 | 787, 1632, 1812 |
| 通用 | `SImap` | 3 | 229, 995, 2032 |
| 通用 | `StartGame` | 4 | 347, 797, 1631, 1811 |
| 通用 | `Str2Msg` | 9 | 358, 360, 362-363, 1013, 1712, 2078, 2085-2086 |

### 5.2 S2C / resp 新增 761 条

| 分类 | 类型 | 条数 | 编号 |
| --- | --- | --- | --- |
| 新系统 | `AttrTypeReq` | 1 | 1291 |
| 新系统 | `BankTabList` | 1 | 552 |
| 新系统 | `BaoShiChaCaoList` | 1 | 1966 |
| 新系统 | `BaoShiInfo` | 5 | 1962-1965, 1968 |
| 新系统 | `BattlefieldData` | 1 | 1155 |
| 新系统 | `BattlefieldPosInfo` | 1 | 1159 |
| 新系统 | `BattlefieldSA` | 1 | 1157 |
| 新系统 | `BattlefieldStrongholdInfo` | 1 | 1156 |
| 新系统 | `BattlefrontInfo` | 1 | 1146 |
| 新系统 | `BattlefrontLog` | 1 | 1152 |
| 新系统 | `BattlefrontMatch` | 1 | 1150 |
| 新系统 | `BattlefrontNotice` | 1 | 1144 |
| 新系统 | `BattlefrontPartners` | 1 | 1148 |
| 新系统 | `BattlefrontRankInfo` | 1 | 1153 |
| 新系统 | `BattlefrontStateInfo` | 1 | 1145 |
| 新系统 | `BattlefrontTeam` | 1 | 1149 |
| 新系统 | `ChaCaoAttrInfo` | 3 | 1970-1972 |
| 新系统 | `ChenyiResetItems` | 2 | 565, 568 |
| 新系统 | `CopyBoxList` | 2 | 343, 727 |
| 新系统 | `CorraInfoList` | 3 | 1371-1373 |
| 新系统 | `CorssServerIdsRes` | 1 | 1194 |
| 新系统 | `CrossArenaRankInfo` | 4 | 961, 964-965, 1907 |
| 新系统 | `CrossChallengeLog` | 2 | 966, 1910 |
| 新系统 | `CrossFightResult` | 2 | 968, 1906 |
| 新系统 | `CuiShengItemInfo` | 2 | 1294-1295 |
| 新系统 | `DaMiJingInfo` | 1 | 781 |
| 新系统 | `DaMiJingList` | 2 | 1513-1514 |
| 新系统 | `DaoLingQiList` | 1 | 2079 |
| 新系统 | `DeathInfo` | 1 | 123 |
| 新系统 | `DianFengRankInfo` | 3 | 1868, 2042, 2123 |
| 新系统 | `DianFengRankList` | 3 | 1867, 2041, 2122 |
| 新系统 | `DianFengRankNoticeInfo` | 3 | 1871, 2045, 2126 |
| 新系统 | `DmjCopyMapMonster` | 1 | 798 |
| 新系统 | `DmjWeekRank` | 1 | 805 |
| 新系统 | `DreamPanelInfo` | 1 | 941 |
| 新系统 | `DreamRankResp` | 3 | 804, 942, 1831 |
| 新系统 | `DuoCaiBaoShi` | 4 | 1973-1976 |
| 新系统 | `DuoCaiBaoShiList` | 1 | 1977 |
| 新系统 | `EnterBattleFieldInfo` | 1 | 1108 |
| 新系统 | `EquipCompareRole` | 1 | 70 |
| 新系统 | `FuWenChouJiangInfo` | 3 | 981, 1881, 1886 |
| 新系统 | `FuWenChouJiangRes` | 3 | 982, 1696, 1882 |
| 新系统 | `FuWenInfo` | 6 | 984-989 |
| 新系统 | `FuWenInfoList` | 1 | 983 |
| 新系统 | `FuhuaResp` | 1 | 1303 |
| 新系统 | `GiftList` | 1 | 1573 |
| 新系统 | `GrillMeatInfo` | 3 | 1901, 1921, 1924 |
| 新系统 | `GrillMeatItemInfo` | 2 | 1912, 1917 |
| 新系统 | `GrillSuiCongTeam` | 1 | 1911 |
| 新系统 | `GrillTeam` | 1 | 218 |
| 新系统 | `GuildActivityInfo` | 1 | 1101 |
| 新系统 | `GuildCombatLogList` | 1 | 1113 |
| 新系统 | `GuildCrossRankList` | 1 | 1109 |
| 新系统 | `GuildJinTieInfo` | 1 | 1954 |
| 新系统 | `GuildJinTieList` | 1 | 1951 |
| 新系统 | `GuildLeaderArray` | 1 | 1105 |
| 新系统 | `GuildLongBuff` | 2 | 1637, 1817 |
| 新系统 | `GuildLongInfo` | 1 | 1621 |
| 新系统 | `GuildLongRank` | 2 | 1639, 1819 |
| 新系统 | `GuildLongRoomInfo` | 6 | 1622, 1633, 1635, 1802, 1813, 1815 |
| 新系统 | `GuildLongRoomList` | 2 | 1632, 1812 |
| 新系统 | `GuildMineBattleList` | 1 | 2002 |
| 新系统 | `GuildMineBattleNoticeList` | 1 | 2004 |
| 新系统 | `GuildMineEndInfo` | 1 | 2014 |
| 新系统 | `GuildMineHofInfo` | 1 | 2015 |
| 新系统 | `GuildMineInfo` | 1 | 1981 |
| 新系统 | `GuildMineMapInfo` | 1 | 2010 |
| 新系统 | `GuildMineMapTypeMsg` | 1 | 1989 |
| 新系统 | `GuildMinePlayerCommonInfo` | 1 | 1994 |
| 新系统 | `GuildMinePlayerRankList` | 2 | 1985, 2013 |
| 新系统 | `GuildMinePlayers` | 1 | 1991 |
| 新系统 | `GuildMineRankList` | 2 | 1984, 2012 |
| 新系统 | `GuildMineScheduleInfo` | 1 | 1983 |
| 新系统 | `GuildMineSkill` | 2 | 2019-2020 |
| 新系统 | `GuildMoTaBossInfo` | 1 | 1418 |
| 新系统 | `GuildMoTaBroadcastInfo` | 1 | 1420 |
| 新系统 | `GuildMoTaHarmPlayerRankInfo` | 3 | 1405, 1407, 1425 |
| 新系统 | `GuildMoTaHarmRankInfo` | 2 | 1406, 1408 |
| 新系统 | `GuildMoTaInfo` | 1 | 1401 |
| 新系统 | `GuildMoTaLog` | 1 | 1410 |
| 新系统 | `GuildMoTaPlayerInfo` | 1 | 1403 |
| 新系统 | `GuildMoTaSettleInfo` | 2 | 1423-1424 |
| 新系统 | `GuildMoTaSettlementInfo` | 1 | 1409 |
| 新系统 | `GuildPKResultInfo` | 1 | 1122 |
| 新系统 | `GuildPlayerArray` | 1 | 1103 |
| 新系统 | `GuildServerList` | 1 | 1121 |
| 新系统 | `GuildUltBossInfo` | 1 | 1801 |
| 新系统 | `GuildWarBattleLog` | 1 | 1111 |
| 新系统 | `GuildWarBoxList` | 1 | 1116 |
| 新系统 | `GuildWarDateList` | 1 | 1120 |
| 新系统 | `GuildWarFightDetailList` | 1 | 1112 |
| 新系统 | `GuildWarFightResult` | 1 | 1110 |
| 新系统 | `GuildWarPartners` | 1 | 1118 |
| 新系统 | `GuildWarPlayerRankInfo` | 1 | 1114 |
| 新系统 | `GuildWarRankInfo` | 1 | 1115 |
| 新系统 | `GuildmineBuilding` | 2 | 1988, 2003 |
| 新系统 | `GuildminePlayerInfo` | 1 | 2011 |
| 新系统 | `GuildmineSignUpPlayerInfo` | 1 | 1986 |
| 新系统 | `HaredInfo` | 1 | 45 |
| 新系统 | `HeroDWLootList` | 3 | 216, 799, 1511 |
| 新系统 | `HeroJiYuanCollectInfo` | 1 | 1550 |
| 新系统 | `HeroJiYuanGoldInfo` | 1 | 1547 |
| 新系统 | `HeroJiYuanRankInfo` | 1 | 1548 |
| 新系统 | `HgHuoDongDrawing` | 1 | 1343 |
| 新系统 | `HuiJinInfo` | 1 | 2101 |
| 新系统 | `HuoZhanReward` | 1 | 505 |
| 新系统 | `HuodongVerNumRes` | 1 | 1289 |
| 新系统 | `HurtTongjiResp` | 1 | 340 |
| 新系统 | `IdsListMsg` | 1 | 2018 |
| 新系统 | `IntStr3Msg` | 1 | 1011 |
| 新系统 | `JoinGuildWarInfo` | 1 | 1102 |
| 新系统 | `JuanXianPanel` | 2 | 1206-1207 |
| 新系统 | `JunXianReq` | 1 | 1191 |
| 新系统 | `LeapResp` | 1 | 68 |
| 新系统 | `LeichongInfoMsg` | 1 | 1091 |
| 新系统 | `LiaotianPlayerListRes` | 1 | 359 |
| 新系统 | `LiaotianRoleInfoRes` | 1 | 358 |
| 新系统 | `LinJuList` | 1 | 1905 |
| 新系统 | `MTHgdInfo` | 3 | 1725-1726, 1728 |
| 新系统 | `MTRecallData` | 1 | 1751 |
| 新系统 | `MTRecallInfo` | 1 | 1753 |
| 新系统 | `MTSearchForData` | 1 | 1721 |
| 新系统 | `MTSmallGameInfo` | 1 | 1713 |
| 新系统 | `MapObjPositionInfo` | 1 | 2100 |
| 新系统 | `MibaoInfo` | 1 | 1535 |
| 新系统 | `MineTeamMoveReq` | 1 | 1993 |
| 新系统 | `MineWarCombatLog` | 1 | 2006 |
| 新系统 | `MineWarMarkList` | 1 | 2025 |
| 新系统 | `MingWangList` | 1 | 482 |
| 新系统 | `MissRewardsList` | 1 | 1381 |
| 新系统 | `MjPassInfo` | 1 | 800 |
| 新系统 | `MoHeCuiShengInfo` | 1 | 1293 |
| 新系统 | `MoHeFangAnInfo` | 1 | 1302 |
| 新系统 | `MoHeMoNengInfo` | 1 | 1296 |
| 新系统 | `MtDayChouJiangInfo` | 1 | 1695 |
| 新系统 | `MtGayDuiHuanInfo` | 1 | 1687 |
| 新系统 | `MyGuildJinTieList` | 1 | 1952 |
| 新系统 | `MzHarmInfo` | 1 | 1080 |
| 新系统 | `MzTeam` | 12 | 1071, 1073-1074, 1078-1079, 1497-1499, 1787-1789, 2099 |
| 新系统 | `NewSQCoreResult` | 1 | 2082 |
| 新系统 | `OldSerRechargeList` | 1 | 1346 |
| 新系统 | `PVPKillRankList` | 1 | 1164 |
| 新系统 | `Partners` | 14 | 944-947, 974, 1006, 1072, 1623, 1803, 1837-1838, 1903, 1995, 2094 |
| 新系统 | `PathReq` | 1 | 118 |
| 新系统 | `PlayerLiaotianRes` | 2 | 360-361 |
| 新系统 | `QQgameAward` | 1 | 1364 |
| 新系统 | `QipanInfo` | 1 | 1523 |
| 新系统 | `ReforgeResp` | 1 | 67 |
| 新系统 | `RobotAccepttask` | 20 | 410, 757, 992, 1051, 1141, 1184, 1187, 1327, 1448, 1533, 1692, 1705, 1763, 1856, 1887-1888, 2091, 2138, 2143-2144 |
| 新系统 | `SQSlotList` | 1 | 2083 |
| 新系统 | `ShenQiInfoList` | 2 | 2071-2072 |
| 新系统 | `ShenQiPiFuList` | 2 | 2085-2086 |
| 新系统 | `ShengHenInfo` | 2 | 567, 569 |
| 新系统 | `ShengHenList` | 2 | 566, 570 |
| 新系统 | `ShoutongRes` | 2 | 1471-1472 |
| 新系统 | `SignUpGuildMoTaInfo` | 1 | 1402 |
| 新系统 | `SkillYuSheList` | 1 | 200 |
| 新系统 | `SoldierInfo` | 2 | 1001-1002 |
| 新系统 | `SoldierRecruitInfoList` | 1 | 1010 |
| 新系统 | `SoldierRewardInfoList` | 1 | 1007 |
| 新系统 | `SoldierTeamRankInfoList` | 1 | 1009 |
| 新系统 | `Str3Msg` | 2 | 1501, 1791 |
| 新系统 | `StrengthVerList` | 1 | 72 |
| 新系统 | `TanBaoInfo` | 6 | 926-928, 1883-1885 |
| 新系统 | `TaskDataAndSerProgress` | 2 | 1351, 1605 |
| 新系统 | `TbCopyMapStatus` | 1 | 1216 |
| 新系统 | `TbcJobTalentMsg` | 1 | 1604 |
| 新系统 | `TeamDungeonMercenaryInfoList` | 3 | 1003-1005 |
| 新系统 | `TeamMsg` | 2 | 1997-1998 |
| 新系统 | `TrialFieldChallengeLog` | 1 | 1832 |
| 新系统 | `TrialFieldInfo` | 1 | 1835 |
| 新系统 | `TrialFieldListInfo` | 2 | 1823, 1834 |
| 新系统 | `TuanBenGiftResp` | 6 | 1211-1213, 1336-1338 |
| 新系统 | `TuanBenRankResp` | 2 | 1209, 1215 |
| 新系统 | `VersionInfo` | 1 | 49 |
| 新系统 | `WXActivitiesResp` | 1 | 773 |
| 新系统 | `WholeHuanHuaResp` | 4 | 697-700 |
| 新系统 | `XingTuAttrsInfo` | 1 | 1593 |
| 新系统 | `XunBaoInfo` | 15 | 909-910, 912-914, 1441-1445, 1851, 1853, 1857-1859 |
| 新系统 | `YiJianQinJiaoResult` | 1 | 337 |
| 新系统 | `YzwyDayShiLianInfo` | 2 | 1579, 1586 |
| 新系统 | `ZFBActivitiesResp` | 1 | 824 |
| 新系统 | `ZhanHunSjList` | 2 | 1265, 1271 |
| 新系统 | `ZhanHunSkillPush` | 1 | 1268 |
| 新系统 | `ZhanHunSkillRes` | 1 | 1269 |
| 新系统 | `ZhanLuDataPush` | 1 | 1270 |
| 新系统 | `ZhanLuInfo` | 1 | 1261 |
| 新系统 | `ZhanTuanJiachengInfo` | 1 | 1562 |
| 新系统 | `ZhanTuanRewardInfo` | 1 | 1564 |
| 新系统 | `ZhanTuanRoleList` | 1 | 1561 |
| 新系统 | `ZhuiGanZhuLiInfo` | 1 | 2062 |
| 通用 | `AccPlayerInfo` | 2 | 624, 1193 |
| 通用 | `Accepttask` | 27 | 411, 755, 1053, 1062, 1142, 1183, 1186, 1286, 1325, 1342, 1446, 1532, 1555, 1580, 1584, 1602, 1653-1654, 1657-1658, 1693, 1703, 1761, 1864, 1889, 2092, 2136 |
| 通用 | `ApplyRoom` | 1 | 786 |
| 通用 | `ArenaRankInfo` | 3 | 962, 1494, 1784 |
| 通用 | `ArenaRankStatus` | 1 | 970 |
| 通用 | `AroundMonster` | 1 | 46 |
| 通用 | `AroundPlayer` | 2 | 1634, 1814 |
| 通用 | `AttrStatisticsResp` | 2 | 990, 1297 |
| 通用 | `CardSjResp` | 1 | 87 |
| 通用 | `CombatLogList` | 2 | 967, 1908 |
| 通用 | `CopyMapMonster` | 1 | 951 |
| 通用 | `CopyMapResultResp` | 2 | 349, 728 |
| 通用 | `CopyMapViewPlayer` | 2 | 789, 950 |
| 通用 | `DomateReturn` | 1 | 483 |
| 通用 | `FishCountInfo` | 1 | 1668 |
| 通用 | `ForgeResp` | 1 | 69 |
| 通用 | `FundInfo` | 13 | 903, 911, 918, 920, 931, 1313, 1328, 1433, 1435, 1483, 1485, 2147, 2149 |
| 通用 | `GuiNaRankInfo` | 3 | 1662, 1665, 1727 |
| 通用 | `GuildLogInfo` | 1 | 1773 |
| 通用 | `Id2Msg` | 1 | 730 |
| 通用 | `IdMsg` | 42 | 48, 50, 284, 412, 771, 775, 779, 802, 821, 823, 972, 1012, 1052, 1061, 1143, 1180, 1182, 1292, 1299, 1322, 1324, 1335, 1367, 1382, 1395, 1419, 1475, 1503, 1512, 1538, 1565, 1583, 1697, 1795-1796, 1918, 1987, 2008, 2024, 2064, 2077, 2093 |
| 通用 | `IdStrs` | 1 | 1339 |
| 通用 | `IdsMsg` | 21 | 172, 532, 686-687, 1151, 1202-1203, 1333, 1549, 1582, 1592, 1594, 1613, 1862, 1920, 1953, 1956, 2001, 2017, 2022, 2142 |
| 通用 | `Int2Msg` | 17 | 71, 341, 503, 806, 1063, 1177, 1205, 1214, 1285, 1365, 1531, 1554, 1575, 1606, 1660, 1723, 2089 |
| 通用 | `Int2Str2Msg` | 1 | 217 |
| 通用 | `Int2StrMsg` | 13 | 199, 953, 1192, 1263-1264, 1300, 1427, 1601, 1612, 1640, 1781, 1820, 2063 |
| 通用 | `Int2Strs` | 1 | 932 |
| 通用 | `Int3Msg` | 7 | 342, 777, 934, 1349-1350, 1833, 2102 |
| 通用 | `Int3StrMsg` | 1 | 952 |
| 通用 | `Int4StrMsg` | 7 | 229, 674, 995, 1546, 1661, 1782, 2032 |
| 通用 | `IntMsg` | 73 | 103, 124, 336, 338, 676, 754, 772, 774, 795, 822, 828-829, 906, 915, 922, 925, 935-936, 996, 1092-1093, 1123, 1158, 1174, 1181, 1210, 1262, 1267, 1272, 1287-1288, 1298, 1316, 1319, 1323, 1329-1330, 1344, 1361, 1368-1369, 1437, 1440, 1450, 1478-1479, 1487, 1490, 1493, 1504-1505, 1524, 1530, 1544, 1574, 1585, 1588, 1641, 1686, 1689, 1698, 1700, 1702, 1772, 1821, 1824, 1861, 1922, 2023, 2061, 2134-2135, 2146 |
| 通用 | `IntStr2Msg` | 3 | 1331, 1866, 2000 |
| 通用 | `IntStrList` | 14 | 90, 801, 812, 1362-1363, 1603, 1771, 1852, 1863, 1872, 1961, 2046, 2105, 2127 |
| 通用 | `IntStrMsg` | 44 | 119-122, 219, 283, 429, 603-604, 688, 725, 756, 761, 796, 803, 933, 1160, 1162, 1185, 1188, 1301, 1326, 1412, 1416, 1421, 1428, 1447, 1461, 1534, 1591, 1651, 1655-1656, 1659, 1667, 1704, 1762, 1844, 1865, 2051, 2084, 2088, 2121, 2137 |
| 通用 | `IntStrMsgList` | 22 | 66, 89, 431, 724, 726, 905, 921, 943, 1131, 1173, 1179, 1315, 1321, 1366, 1436, 1486, 1529, 1543, 1685, 1793, 2133, 2145 |
| 通用 | `IntStrs` | 22 | 902, 904, 917, 919, 1172, 1282, 1312, 1314, 1432, 1434, 1482, 1484, 1522, 1542, 1572, 1577, 1682, 1684, 1942, 1999, 2132, 2148 |
| 通用 | `ItemsResp` | 1 | 413 |
| 通用 | `KickRoom` | 2 | 1636, 1816 |
| 通用 | `LunZhiHuoDongInfo` | 1 | 1652 |
| 通用 | `MoveReq` | 1 | 1163 |
| 通用 | `NewYearInfo` | 11 | 675, 907, 923, 1175, 1283, 1317, 1340, 1438, 1488, 1527, 1552 |
| 通用 | `NianShouInfo` | 1 | 1491 |
| 通用 | `NianShouMapMsg` | 6 | 1417, 1496, 1642, 1786, 1822, 1843 |
| 通用 | `NianShouSettleMsg` | 2 | 1495, 1785 |
| 通用 | `QDInfo` | 16 | 901, 916, 1171, 1201, 1281, 1311, 1332, 1431, 1481, 1521, 1541, 1571, 1681, 1941, 2131, 2141 |
| 通用 | `Room` | 4 | 346-347, 782, 790 |
| 通用 | `RoomList` | 1 | 787 |
| 通用 | `SCInfoList` | 1 | 1545 |
| 通用 | `SMshopInfo` | 3 | 228, 994, 2031 |
| 通用 | `Str2Msg` | 5 | 1345, 1426, 1473, 1711, 2078 |
| 通用 | `Str2MsgList` | 1 | 2103 |
| 通用 | `TeamFuBenPlayer` | 1 | 1422 |
| 通用 | `ViewPlayer` | 1 | 976 |
| 通用 | `ZhanLingPanel` | 4 | 1576, 1578, 1683, 1690 |
| 通用 | `ZhuanPanInfo` | 2 | 1178, 1320 |
| 通用 | `ZunxiangInfo` | 2 | 811, 1587 |

## 6. 真·新系统类型聚类（按命名）

新增编号共涉及 **202** 个新系统类型名（均在热更 `gamepb.js` 有定义，但不在 APK 版 237 message 中）。按关键字聚类（一个类型可命中多组）：

| 关键字 | 命中类型数 | 样例 |
| --- | --- | --- |
| `Guild` | 51 | `GuildActivityInfo, GuildCombatLogList, GuildCrossRankList, GuildJinTieInfo, GuildJinTieList, GuildLeaderArray, GuildLongBuff, GuildLongInfo, GuildLongRank, GuildLongRoomInfo` |
| `Rank` | 19 | `BattlefrontRankInfo, CrossArenaRankInfo, DianFengRankInfo, DianFengRankList, DianFengRankNoticeInfo, DmjWeekRank, DreamRankResp, GuildCrossRankList, GuildLongRank, GuildMinePlayerRankList` |
| `Battlefront` | 8 | `BattlefrontInfo, BattlefrontLog, BattlefrontMatch, BattlefrontNotice, BattlefrontPartners, BattlefrontRankInfo, BattlefrontStateInfo, BattlefrontTeam` |
| `Battlefield` | 5 | `BattlefieldData, BattlefieldPosInfo, BattlefieldSA, BattlefieldStrongholdInfo, EnterBattleFieldInfo` |
| `Team` | 9 | `BattlefrontTeam, GrillSuiCongTeam, GrillTeam, GrillTiaoZhanTeam, MineTeamMoveReq, MzTeam, SoldierTeamRankInfoList, TeamDungeonMercenaryInfoList, TeamMsg` |
| `Room` | 3 | `CreateMjRoom, GuildLongRoomInfo, GuildLongRoomList` |
| `Mercenary` | 2 | `ApplyMercenary, TeamDungeonMercenaryInfoList` |
| `Cross` | 4 | `CrossArenaRankInfo, CrossChallengeLog, CrossFightResult, GuildCrossRankList` |
| `BaoShi` | 4 | `BaoShiChaCaoList, BaoShiInfo, DuoCaiBaoShi, DuoCaiBaoShiList` |
| `Bank` | 1 | `BankTabList` |
| `Map` | 5 | `DmjCopyMapMonster, GuildMineMapInfo, GuildMineMapTypeMsg, MapObjPositionInfo, TbCopyMapStatus` |
| `Boss` | 2 | `GuildMoTaBossInfo, GuildUltBossInfo` |
| `Skill` | 4 | `GuildMineSkill, SkillYuSheList, ZhanHunSkillPush, ZhanHunSkillRes` |
| `Talent` | 1 | `TbcJobTalentMsg` |
| `Forge` | 2 | `ReforgeReq, ReforgeResp` |
| `Streng` | 1 | `StrengthVerList` |
| `XunBao` | 1 | `XunBaoInfo` |
| `TanBao` | 1 | `TanBaoInfo` |
| `FuWen` | 4 | `FuWenChouJiangInfo, FuWenChouJiangRes, FuWenInfo, FuWenInfoList` |
| `HuanHua` | 1 | `WholeHuanHuaResp` |
| `ZhanHun` | 3 | `ZhanHunSjList, ZhanHunSkillPush, ZhanHunSkillRes` |
| `Robot` | 1 | `RobotAccepttask` |
| `Task` | 2 | `RobotAccepttask, TaskDataAndSerProgress` |
| `Sign` | 2 | `GuildmineSignUpPlayerInfo, SignUpGuildMoTaInfo` |
| `Recharge` | 1 | `OldSerRechargeList` |
| `Charge` | 1 | `OldSerRechargeList` |
| `Draw` | 1 | `HgHuoDongDrawing` |
| `Dream` | 2 | `DreamPanelInfo, DreamRankResp` |
| `Mz` | 2 | `MzHarmInfo, MzTeam` |
| `Grill` | 5 | `GrillMeatInfo, GrillMeatItemInfo, GrillSuiCongTeam, GrillTeam, GrillTiaoZhanTeam` |
| `Arena` | 1 | `CrossArenaRankInfo` |
| `Pvp` | 1 | `PVPKillRankList` |
| `Tbc` | 2 | `TbCopyMapStatus, TbcJobTalentMsg` |
| `Whole` | 1 | `WholeHuanHuaResp` |
| `DuoCai` | 2 | `DuoCaiBaoShi, DuoCaiBaoShiList` |
| `Reforge` | 2 | `ReforgeReq, ReforgeResp` |

## 7. 类型 schema 覆盖与「为什么隔离到 proto/hot/」

| 项 | 值 |
| --- | --- |
| 新 msgmap 引用的不同类型名 | 379 |
| 旧 APK `gamepb.proto` message 数 | 237 |
| 热更 `gamepb.proto` message 数 | 562 |
| 新表中不在旧 schema 的类型 | 208 |
| 新表引用但热更 schema 未定义 | 0 |
| 同名消息**字段定义发生变化** | 75 |
| 热更 schema 相对旧版新增消息 | 325 |

字段变化的同名消息样例：`Actor, AllocationReward, ArenaRankInfo, ArenaRankPlayer, ArenaRankStatus, AttrStatisticsResp, AuthPlayer, BangPaiApplyList, BangPaiBossInfo, BangPaiInfoChangeResp, BangPaiMemberBuilder, BindMoneyInfo`。例如 `LoginAuthReq` 新增 `age`(tag 12) / `platFlg`(tag 13)、`LoginAuthRes` 新增 `openServerRegisterMaxDay`。这类变化是**向后兼容的追加**，但说明热更包不是 APK 那份协议的简单扩号。

- 新表 379 个类型名 **全部** 能在热更 `gamepb.proto` 找到定义（`loadSync` 已验证），所以热更协议可独立编解码。
- 但 **绝不能** 用热更 `gamepb.proto` 覆盖 APK 版：75 个同名消息字段已变，且 33 个脚本 / `server/src/proto.ts` 绑定的是 `proto/msgmap.json` + 旧 `gamepb.proto`。故全部热更产物另存 `proto/hot/`，旧运行时一字不动。
- 热更 `gamepb.js` 共有 562 个消息类，其中 379 个被 msgmap 引用、183 个是子结构/未被顶层消息号直接引用。

## 8. 对 P2 的影响与下一步

1. **通用消息新编号（req 480 / resp 423）不是新工作**：类型就是 `IdMsg`/`IntMsg`/`IntStrMsg` 等旧通用体，旧 schema 直接能编解码，只是多了一批 msgId。
2. **真正的新面是 359 条新系统消息**（第 6 节聚类）：公会 51、排行榜 19、战场/前线 8+、组队/房间/佣兵、宝石、寻宝、符文、跨服竞技等。每条都要走「读客户端消费者 → 定字段语义 → 实现 handler/推送」的固定动作。
3. **同号改类型 33 条**优先核对：当前服务端按旧类型回包，若真机发的是新版语义（如 `C2S_53 StrengthReqVer`）可能已不兼容，属于要回归的点。
4. **进度口径不变**：`docs/p2-progress.md` 的「S2C 已下发 118/303」（先后补 190/191/192、58/189 与 62/402/498/500/642/748）仍以旧表 303 为准；热更 1064 是**目标面**，切换前需把 `proto/hot/` 整套接入服务端并重跑 38 探针回归。
5. 本报告只做静态取证，未改服务端、未做真机验证（那是「下一步」第 3、4 项）。**后记：第 3 项真机热更验证已于 2026-11-15 PASS、第 4 项已补 S2C，分别见 `docs/hotpatch-verify-result.md` 与 `docs/hot-s2c-consumers.md`；本报告结论不受影响。**

