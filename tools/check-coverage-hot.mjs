#!/usr/bin/env node
// 全协议覆盖度门禁：把「覆盖度测绘」变成可红可绿的健康检查，防止后续轮次把已实现面改回去。
// 断言（任一失败即 exit 1）：
//   1. 热更表规模自检 727 / 1064（表被误改会立刻暴露）
//   2. DEAD_SENDS = 0：所有 ctx.send(<id>) 的号必须在热更表 req ∪ resp 里（防拼错号）
//   3. captures 里真机发过的 C2S 号必须全部有 handler（真实回归闸门）
//   4. 棘轮：C2S 已实现 / S2C 已下发不得低于基线（只能涨不能跌）
//   5. handler 表里的「表外号」必须仍是我们已知的无请求体号（7/23/248/265），出现新号要人工确认
// 只读：不启动服务、不写仓库。
import { execFileSync } from 'child_process';
import fs from 'fs';
import { StringDecoder } from 'string_decoder';
import os from 'os';
import path from 'path';
import { scanHandlerIds } from './lib/server-src.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
// 中间产物写持久卷 /workspace/.tmp（容器 /tmp 在 overlay 根层，AGENTS.md 磁盘边界要求），没有则退回系统临时目录
const tmpBase = fs.existsSync('/workspace/.tmp') ? '/workspace/.tmp' : os.tmpdir();
const tmp = path.join(tmpBase, 'coverage-hot-' + process.pid + '.json');

// 棘轮基线（随每轮推进上调；只增不减）
// 第 77 轮：+7 个玩家菜单 handler（25/241/243/245/247/256/362）→ c2sHandled 149；
// s2cSent 109→111：coverage-hot.mjs 新增「广播式 c.send(<id>)」扫描后补上 235(邀请数)/303(房间广播)。
// 第 78 轮：银行/仓库 551/552/553/554/555 五个 handler → c2sHandled 154；
// s2cSent 111→112：coverage-hot.mjs 扫描 needle 增加 ctx.push(<id>)，补上 554（改名成功推送）。
// 第 80 轮：公会战 20 个号（279/1101–1122 中的 20 个）→ c2sHandled 189；
// s2cSent 115→127：1101 广播（broadcastGuildWar）+ 1103/1105/1108/1110/1111/1114/1115/1116/1118/1120/1121/1122。
// 第 14 轮：命运序章 Fate 16 个号（1521/1522/1523/1524/1525/1526/1527/1528/1529/1530/1531/1532/1533/1534/1535/1536/1537/1538）→ c2sHandled 320；
// s2cSent 182→193：1521/1522/1523/1524/1525/1526/1527/1529/1530/1531/1532/1533/1534/1535/1536/1537/1538 的回包与推送。
// 第 101 轮：半周年 HalfYear 20 个号（1311–1330）→ c2sHandled 495；
// s2cSent 311→319：1311/1312/1313/1314/1315/1316/1317/1320/1321/1322/1323/1324/1325/1326/1328/1329 的回包。
// 第 102 轮：前线战场 Battlefront 21 个号（1141/1142/1143/1144/1145/1146/1147/1148/1149/1150/1151/1152/1153/1154/
// 1158/1160/1161/1162/1191/1192/1193）→ c2sHandled 495→506；
// s2cSent 319→326：1146/1141/1143/1147/1149/1152/1153/1191/1192/1193 的回包 + 1142/1145/1150/1154/1158/1160/1162 的推送。
// 第 103 轮：前线战场「场景内」6 个号（1155/1156/1159/1163/1164 + 1157 结算推送）→ c2sHandled 506→509；
// s2cSent 326→330：1155/1156/1159/1163 的回包 + 1157/1163 的推送（1164 沿用既有下发号）。
// 第 104 轮：幻境战场 HJZC 9 个号（2091/2094/2096/2098/2099/2100/2101/2102/2104）→
// c2sHandled 509→518、s2cSent 330→336
// 第 105 轮：伙伴（助战）名单 8 号（944/945/946/947/948 + 1839/1840/1841）
// 第 106 轮：ArenaSignUpDlg 族 645/962/963/973/974 五个 C2S handler + 199/1300/962 三个 S2C 下发。
// c2sHandled 526→531、s2cSent 337→340。
// 第 107 轮：ReturnActivity/HuiGui 族 1331/1336/1340/1344/1349 五个只读 C2S handler +
// 四个 S2C 回包（IntStr2Msg/TuanBenGiftResp/NewYearInfo/Int3Msg）+ 1344 IntMsg 是 C2S-only
// 查询帧（客户端回调读响应，无 S2C_1344 引用，故不计入「已下发」口径）。
// c2sHandled 531→536、s2cSent 340→344。
// 第 108 轮：TeamFbActivityManager 族 2141/2143/2145/2147 四个只读红点查询 handler。
// S2C 侧 +3（2141 QDInfo / 2143 RobotAccepttask / 2147 FundInfo 走 addEvent 消费）；
// 2145 IntStrMsgList 只走 sendMsgCallBack 回调，client-hot 里仅 MessageProto.ts 有 S2C_2145
// 引用（scanner 排除该枚举表），故不计入「已下发」口径，与第 107 轮 1344 同理。
// c2sHandled 536→540、s2cSent 344→347。
// 第 109 轮：ActManager 平台活动族 773/777/824/828 四个只读查询 handler。
// 四号均由 client-hot/ActManager.ts addEvent 消费（S2C_773/777/824/828 都在 ActManager.ts），
// 故 C2S +4、S2C +4。
// c2sHandled 540→544、s2cSent 347→351。
// 第 110 轮：MainManager 登录态查询族 699/941/1364/1366/1368 五个只读查询 handler。
// 五号均由 client-hot/NetClient.ts / HuanjingManager.ts / RedPointManager.ts 真实消费 S2C，
// 故 C2S +5、S2C +5。
// c2sHandled 544→549、s2cSent 351→356。
// 第 113 轮：春节转盘 SpringPrizeDrawDlg 族 738/740/741/742 四个只读 handler。
// S2C 侧 +2（738 ZhuanPanInfo / 741 IntMsg 由 SpringPrizeDrawDlg.ts addEvent 消费）；
// 740/742 的 resp 只在 MessageProto 枚举出现，client-hot 无业务 S2C_ 引用，不计入「已下发」，
// 与第 107 轮 1344、第 108 轮 2145 同理。
// c2sHandled 562→567、s2cSent 367→372（第 114 轮 Eleven 寻宝 1441/1445 bodyless 但 S2C 五号均有 addEvent 消费）。
// 第 116 轮：WYHD 1571/1576/1579/1587 四个纯读查询，四个都是真 S2C 消费，
// c2sHandled 570→574、s2cSent 375→379。
// 第 117 轮：Treasure 1381/1382 两个纯读查询，S2C 均由 TreasureManager.ts addEvent 消费，
// c2sHandled 574→576、s2cSent 379→381。
// 第 118 轮：GuildJinTie 1951/1952 两个纯读查询，S2C 由 GuildShangHuiDlg / GuildMyJinTieListDlg addEvent 消费，
// c2sHandled 576→578、s2cSent 381→383。
// 第 119 轮：TBC 轮制排行榜 1662/1665 两个 bodyless 查询，S2C 由 TbcGuiNaRankDlg / TbcFishRankDlg addEvent 消费，
// c2sHandled 578→580、s2cSent 383→385。
// 第 120 轮：跨服公会战伤害榜 1405/1406/1407/1408 四个 bodyless 查询，S2C 由 GuildMoTaJinJiDlg / GuildMoTaRankDlg addEvent 消费，
// c2sHandled 580→584、s2cSent 385→389。
// 第 121 轮：GuildMoTa 后续族 1410/1425 两个 bodyless 查询 + 1423 结算 S2C，S2C 由 GuildMoTaRiZhiDlg / GuildMoTaDataDlg / GuildMoTaManager addEvent 消费，
// c2sHandled 584→586、s2cSent 389→392。
// 第 122 轮：GuildMine Hex 后半族 2002/2012/2013/2014 四个 bodyless 查询，S2C 由 HexRiZhiDlg / HexRankDlg / HexJieSuanDlg addEvent 消费，
// c2sHandled 586→590、s2cSent 392→396。
// 第 123 轮：英雄圣痕 ShengHen 族 566/567/568/569 四个带 body 的 C2S，S2C 由 ChenyiManager（566/567/569）消费；
// 568 ChenyiResetItems 是回调式响应（S2C_568 只在 MessageProto 里出现，ShengHenUpDlg 用 await 取 body），
// 覆盖度只计 566/567/569，故 c2sHandled 590→594、s2cSent 396→399。
// 第 124 轮：火战/货栈 Huozhan 族 501/502/503/504（+ S2C_505 奖励推送）。501/502/503/504 都是带 body 的 C2S；
// S2C 侧 501/502/503/504 都下发（旧表 503 无 resp 走 ack），505 为纯推送（NetClient 直接 showDlg），
// 覆盖度计数只认 ctx.send/push 里的字面 msgId：c2sHandled 594→598、s2cSent 399→402。
// 第 125 轮：半周年集卡（藏品）抽奖 1881/1882/1886。三号请求都带结构（1881 空包体），
// 回包 1881/1882 被 HalfYearCollectionDlg + HalfYearManager 消费；1886 在 client-hot 里零消费点
// （只在 SpriteSplash 的回调里出现），因此 c2sHandled 598→601、s2cSent 402→404。
// 第 126 轮：沉山·衬衣 ChenShan 五号（561/562/563/564/565 加登录补推 563）→ c2sHandled 601→605；
// s2cSent 404→407：只计 561/562/563（564/565 是 sendMsgCallBack 的回调式响应，客户端没有 netFun/addEvent 消费者，扫描不计）。
// 第 127 轮：跨服三人竞技场 ArenaCrossServerView 族 961/964/965/966/968/969/972 七个 handler → c2sHandled 605→612；
// s2cSent 407→414：961/964/965/966/968/972 的回包与推送（970 早已在 640 族计入；969 是回调式领奖无 resp 类型，不计）。
// 第 128 轮：佣兵 Yongbing 族 1001/1002/1003/1004/1005/1006/1007/1009/1010 九个 handler → c2sHandled 612→621；
// s2cSent 414→422：1001/1002/1003/1005/1006/1007/1009/1010 的 S2C 均有 netFun/addEvent 消费者，至于 1004
// （ApplyMercenary 的回包）在 client-hot 只出现在 MessageProto.ts 枚举里，客户端走 sendMsgCallBack 读回调，
// 属回调式响应，按既有口径不计入「已下发」（同 1344/2145/740/742）。1008 是死号（req/resp 皆无），不写 handler。
// 第 129 轮：外观 WaiGuan 族 521/523/525/526 四个 handler + 登录/S2C_524 整桶推送 → c2sHandled 621→625；
// s2cSent 422→423：只有 524（WaiGuanManager 有 S2C_524 消费者）计入，521/523/525/526 在 msgmap 里 resp=null，
// 客户端也走 ackCode 式回码，没有独立响应类型可按。
// 第 130 轮：回归活动 ReturnActivity 补 13 号（1332/1333/1335/1337/1338/1339/1341/1343/1345/1346/1347/1348/1350）
// 十三个 handler → c2sHandled 625→637（1348 在 hot 表 req/resp 都没有类型，只回 code 帧，按 bodyless 计一遍，
// 由 BODYLESS_KNOWN 白名单放行，不进 c2s 计数）；s2cSent 423→431：1332/1333/1335/1337/1338/1339/1343/1346/1350
// 的回包在 client-hot 有 netFun/addEvent 消费者，1341/1347 是 sendMsgCallBack 的空 ack（回调式响应），
// 1348 表外号只回 code 帧，按既有口径不计入「已下发」（同 1344/2145/740/742）。
// 第 131 轮：外域活动 WYHD 剩余 10 号（1572/1573/1574/1577/1578/1581/1582/1583/1585/1588）→ C2S +10。
// S2C 只 +6：1574 / 1583 / 1585 / 1588 在 client-hot 里没有 S2C_<号> 字面量（走 sendMsgCallBack 的
// 回调 uuid），s2cSent 是「客户端字面量 ∩ 已下发」，因此这四个号不进 S2C ratchet；1581 的 HOT 表
// 没有 resp 类型，用 ctx.push 回空帧（客户端监听器只判 code）。
// 第 132 轮：私聊 Liaotian 族（C2S_359 列表 / C2S_360 历史 / C2S_363 删除会话）→ C2S +3。
// S2C +3：359 LiaotianPlayerListRes、360 PlayerLiaotianRes、361 私聊增量推送（c.send(361) 字面量）。
// 363 在热更表没有 resp 类型，只能回空 ack，不计入 s2cSent。
// 第 133 轮：跨服矿场 Hex 战场本体 9 号（1994 / 2000 / 2009 / 2010 / 2019 / 2020 / 2021 / 2025 / 2026）→ C2S +9。
// S2C +8：1994 GuildMinePlayerCommonInfo、2000 同号双向、2010 GuildMineMapInfo、2019/2020 GuildMineSkill、
// 2025 MineWarMarkList 都是正式回包；2009 与 2021 在热更表里没有 resp 类型，用 ctx.push 回空帧
// （客户端 HexGameManager 不监听 2009、HexSkillSelectDlg 收到 2021 只重发 2019），不计入 s2cSent；
// 2026 的 S2C 是 HexMarkDlg 关窗用的空帧，同样不计。整段 1985–2030 在旧表 proto/msgmap.json 完全不存在，
// 所以九个 handler 都先判 isHot()，旧表只回空 ack。
// 第 134 轮：跨服矿场 Hex 行军 / 布阵 / 战报族 5 号（1993 行军 / 1995 布阵伙伴 / 1996 保存布阵 /
// 1997 加速 / 2006 战报详情）→ C2S +5（659→664）。S2C 只 +3（448→451）：1993 MineTeamMoveReq、
// 1995 Partners、1997 TeamMsg 是正式回包；1996 在热更表没有 resp 类型（客户端 sendMsgCallBack 只判 code），
// 2006 的 MineWarCombatLog 虽在表里，但 client-hot 里没有 S2C_2006 字面量（HexRiZhiManager 走回调），
// 两者都不进 s2cSent ratchet。同段 1985–2030 在旧表 proto/msgmap.json 不存在，五个 handler 都先判 isHot()。
// 第 135 轮：跨服矿场 Hex 进场与推送族（C2S_1992 进场 → 1988 建筑 / 1991 队伍 / 1998 到达 /
// 1999 横幅 / 2003 建筑变化 / 2004 战报通知 / 2008 离场 / 2011 单人刷新 / 2022 调试日志 /
// 2023 炸弹特效 / 2024 技能次数）→ C2S 棘轮不动（仍 664）：1992 在两张 msgmap 里都没有 req/resp
// 类型，客户端 HexGameManager.initMsg 发的是空包，只算 bodyless handler（进 BODYLESS_KNOWN 与
// OFF_TABLE_SENDS 白名单放行），按既有口径不计入 c2sHandled（同第 130 轮 1348）。
// S2C +6（451→457）：1988 GuildmineBuilding、1991 GuildMinePlayers、1999 IntStrs、2004
// GuildMineBattleNoticeList、2008 IdMsg、2011 GuildminePlayerInfo 在 client-hot 有 S2C_<号> 字面量；
// 1992 是表外空帧、1998 的 TeamMsg 走 HexPlayerDataManager 回调、2003 的 reuse 帧只在 onChangeBuildingMsg
// 内部订阅、2022/2023 都是 D.error / 特效通道（无字面量），五个号不进 s2cSent ratchet。
// 第 136 轮：跨服公会战终极 Boss GuildUltBoss 剩余 9 号（1801 信息 / 1806 日志 / 1810 开始 /
// 1812 房间 / 1818 buff 升级 / 1819 排行 / 1821 倒计时 / 1823 战报 / 1824 领奖）→ C2S +9（664→673）。
// S2C +7（457→464）：1801 GuildUltBossInfo、1810 空帧、1812 GuildLongRoomList、1817 GuildUltBuffInfo
// （1818 升级成功后补推）、1819 GuildLongRank、1821 倒计时、1823 GuildUltBuffRecord 在 client-hot 都有
// S2C_<号> 字面量。1806 / 1818 在热更表里没有 resp 类型（客户端 sendMsgCallBack 只判 code），
// 只能走 ackCode 回空 code 帧，因此不进 s2cSent ratchet。1801.status 只允许 1/2/3（客户端拿它当
// preRewards 下标），本仓库默认回 2、1824 领取后置 3，属有意为之。
// 第 137 轮：ZhanLu「圣主」整族 10 号（1261 属性 / 1262 圣器升级 / 1263 战魂升级 / 1264 战魂升星 /
// 1265 纪念列表 / 1267 圣技升级 / 1268 圣技装配 / 1269 圣技信息 / 1271 纪念领取 / 1272 升华）→
// C2S +9（673→682）：1261/1262/1269/1272 是热更表里的无包体请求，1263/1264/1265/1267 是 IdMsg，
// 1268 是 IntStrMsg，1271 是 Int2Msg，九个号都在 proto/hot/msgmap.json 的 req 侧。
// S2C +10（464→474）：ZhanLuInfo / IntMsg / Int2StrMsg / ZhanHunSjList / ZhanHunSkillPush /
// ZhanHunSkillRes / ZhanLuDataPush 在 client-hot 都有 S2C_<号> 字面量；1265 与 1271 同回
// ZhanHunSjList，1270 是 1262/1263/1264/1271/1272 变更后的状态推送。整段 1259–1273 在旧表
// proto/msgmap.json 完全不存在，十个 handler 都先判 isHot()，旧表只回空 ack。
// 第 138 轮：星图 XingTu（1591 升级 / 1592 重置 / 1593 属性 / 1594 初始化）+ 时空沙漏 SandClock
// （1601 领奖 / 1602 任务推送 / 1603 星级点数 / 1604 天赋总览 / 1605 任务进度 / 1606 升星）→
// C2S +9（682→691）：1591 IntStrMsg、1601 Int2StrMsg、1604 IdMsg、1605 Int2StrMsg 在 req 侧，
// 1592/1593/1594/1603/1606 是热更表里的无包体请求；1602 是纯推送，没有 C2S。
// S2C +2（474→476）：只有 S2C_1591（XingTuUpgradeDlg.onXingTuUpgrade）与 S2C_1602
// （SandClockManager.dealMsg_1602）在 client-hot 里有 S2C_<号> 字面量。1592/1594/1601/1603/1604/1605/1606
// 客户端全走 sendMsgCallBack 回调（XingTuDlg / SandClockDlg / SandClockTaskView / SandClockTianFuView），
// 没有 netFun 消费者，按既有口径不进 s2cSent ratchet（帧照发，只是不计数）。
// 整段 1591–1606 在旧表 proto/msgmap.json 完全不存在，十个 handler 都先判 isHot()，旧表只回空 ack。
// 第 139 轮：公会长队 GuildLong 剩余 5 号（1626 伙伴方案 / 1630 准备 / 1632 房间列表 / 1638 Buff 升级 /
// 1639 三榜）→ C2S +5（691→696）：1626 IntStrMsg、1630 JoinRoom、1632 RoomConditions、1638 IdMsg、
// 1639 IdMsg 全在 proto/hot/msgmap.json 的 req 侧，且旧表 proto/msgmap.json 里 1626–1641 整段不存在，
// 五个 handler 都先判 isHot()、旧表只回空 ack。
// S2C +2（476→478）：只有 S2C_1632（GuildLongRommListDlg.onShowRoomList）与 S2C_1639
// （GuildLongRankDlg.onShowRankInfo）在 client-hot 有字面量。1638 成功后补推的是 S2C_1637（早已计入），
// 1626/1630 在热更表里没有 resp 类型（客户端 sendMsgCallBack 只判 code），只能走 ackCode → 不进 ratchet。
// 第 140 轮：大秘境 DamiJing 十三号族（317/795 准备倒计时、790 房间、792/793 空帧、798 BOSS 血量、
// 801 成就面板 / 802 领奖、804 排行榜、805 周榜，外加 799/800/806 三个纯推送）→
// C2S +10（696→706）：317/792/795/801/804 在热更表是无包体请求，790 IdMsg、793 JoinRoom、
// 798 IdMsg、802 IdMsg、805 IntMsg 都有 req 类型；整段在旧表 proto/msgmap.json 里都不存在，
// 十个 handler 一律先判 isHot()、旧表只回空 ack。
// S2C +10（478→488）：317/795（FubenEnterDlg）、798（FubenView bossInfo）、799（FubenReward1Dlg）、
// 800（FubenMJPassInfoDlg）、801（MiJingChengJiuView）、804（FubenRankDlg）、805（FubenWeekRankDlg）、
// 806（FubenView.onUpdateMiJingKillCOunt）在 client-hot 都有字面量；792 在热更表没有 resp 类型，
// 服务端只能 ctx.push 空帧，但客户端有 S2C_792 字面量，按口径计入 sends。793 的成功分支同理只回空帧，
// 因为客户端 sendMsgCallBack 只判 code、没有 netFun 消费者，故不进 ratchet。
// 第 141 轮：幻化 HuanHua 族（691 解锁 / 692 应用外观 / 693 领宝箱 / 694 存方案 / 695 方案改名 +
// 696 面板载荷实化：原来 696 只回空壳 huanHua:[]，客户端 HuanhuaManager.initHuanhuaInfos 只能渲染空面板）→
// C2S +5（706→711）：691 HuanHuaUnlock{huanHuaId,isEquip,itemId}、692 HViewPlayer{weidu,equipList}、
// 693 IdMsg、694 IntStrList、695 Str2Msg。这五个号在旧表 proto/msgmap.json 里同样存在（不是热更专属），
// 所以不判 isHot()；697/698/699 仍是纯热更（WholeHuanHuaResp），不在本轮范围。
// S2C +2（488→490）：691（IdMsg）与 693（IdMsg）在 client-hot 有 S2C_691 / S2C_693 字面量故计入；
// 692 在热更表没有 resp 类型（服务端 ctx.ack 空帧）、694/695 是 sendMsgCallBack 回调式且无 netFun 消费者，
// 按既有口径不计入。696 面板推送走 ctx.push，原本就已计入。
// 第 142 轮：坐骑骑乘族 685 / 686 / 687 / 688 + 682 载荷修正 →
// C2S +4（711→715）：685 IdMsg{str:坐骑道具 tempId}、686 无包体、687 无包体、688 IdMsg{str:坐骑 id}。
// 这四个号在旧表 proto/msgmap.json 里都不存在（连请求类型都没有，旧表送来的 685/688 包体会被丢弃），
// 所以 handler 一律先判 isHot()：旧表只回空 ack、不改状态。
// S2C +3（490→493）：686（IdsMsg，NetClient netFun[686] 遍历 strs 让 Thing 上骑）、687（同）、
// 688（IntStrMsg，MountTipDlg.onUpGradeMount 读 intValue）在 client-hot 都有 S2C_ 字面量故计入；
// 685 在热更表没有 resp 类型，客户端 onActiveMount 只判 code，按既有口径不计入 sends。
// 682 原来两表都发 mountIds 的 IdsMsg 对象，但热更表 proto/hot/gamepb.proto:2368 的 mountIds 是
// repeated IntStrMsg（编码 repeated 对象 = 循环 0 次 → 客户端拿到空数组），本轮改为按表分流。
// 第 143 轮：全身幻化 WholeHuanHua 族 697 / 698 / 700 + 699 列表实化 →
// C2S +3（715→718）：697 IdMsg{str: huanHuaId}（解锁）、698 IdMsg{str: 全身幻化 id}（使用）、
// 700 IdMsg{str: id}（取消）。这三个号在旧表 proto/msgmap.json 里连请求类型都没有，
// 所以 handler 一律先判 isHot()：旧表只回空 ack、不改状态。
// S2C +2（493→495）：698（WholeHuanHuaResp，HuanhuaManager 的 EventProxy 回调里刷新全表）、
// 700（同）在 client-hot 都有 S2C_ 字面量故计入；697 没有 netFun 消费者（面板发完即关），
// 列表刷新靠服务端补推 699（ctx.push，原本不计入 sends；699 在旧表连 resp 类型都没有，
// 服务端只在热更表推），按既有口径不计入 sends。
// 第 144 轮：组队副本 TeamFuben 族 710 / 715 / 718 / 723 / 730 →
// C2S +5（718→723）：710 RoomMatch{mapId,types[],type}（匹配/取消，msgmap 无 resp ⇒ ack）、
// 715 空包（准备倒计时毫秒）、718 IntStrMsg{strValue 队员id, intValue 方案序号}（旧表是 IdMsg{str}，handler 内分流）、
// 723 IntStrMsg（方案切换，旧表无此号 ⇒ ack 早退）、730 空包（副本状态 Id2Msg）。
// S2C +2（495→497）：715（IntMsg{it 毫秒}，TeamFubenEnterDlg 的 addEvent 读 e.it）、
// 730（Id2Msg{str1,str2}，TeamFuBenView 的 sendMsgCallBack 与 TeamFubenManager 的 addEvent 都读）；
// 710 / 718 / 723 在两表都没有 resp 类型（客户端只判 code），按既有口径不计入 sends。
// 顺带修掉旧表登录噪声：enterRole 里 961/970/1001/1003/1007 五帧热更专属推送原先无条件发，
// 旧表没有对应 resp 类型会打「!! encode S2C_xxx failed」，现按 isHot() 分流（不影响热更表行为）。
// 第 145 轮：帮派 Boss 伤害榜战报/详情 276 / 281（275 复用同一合成器 gbRankBody）+ 活动小游戏与广告回执
// 663 / 664（归纳）、669 / 670（钓鱼）、496 / 497（广告）→
// C2S +8（723→731）：276 IdMsg{str:mapId}（BangPaiBossLog）、281 Id2Msg{str1:mapId,str2:playerId}（AccPlayerInfo）、
// 663 IntMsg{it}、664 IdMsg{str:秒}、669 Int2Str2Msg{strValue,strValue2,intValue}、670 Int2Str2Msg，
// 496 IntMsg{it:播放状态}、497 IdMsg{str:广告位 id}；后六个号在两表都没有 resp 类型，客户端只判 code ⇒ 统一 ctx.ack。
// S2C +1（497→498）：276（BangPaiBossLog{logs[{name,intValue,int2Value}]}）计入；281 AccPlayerInfo 与 275 的
// ArenaRankInfo 沿用既有 275 计数口径（同一 handler 家族不重复计），故本轮只抬 1。
// 第 146 轮：训练营 XunlianYing 581/582（C2S +2、S2C +2）→ 731/498 抬到 733/500。
// 说明：581/582 的 S2C 载荷在热更表是 Int2Msg{it1,it2}、旧表是 IntMsg{it}（旧表连 req 类型都没有，bodyless 按 ver=0）。
// S2C_49 追加 verNum=1 的 TBC 占位条目（xunLianYingInfo + 空壳强化/藏品/篝火），属既有下发的载荷扩充，不新增 msgId。
// 第 147 轮：国庆活动 Eleven 族 1432/1434/1435/1437/1439（C2S +5、S2C +3）→ 733/500 抬到 738/503。
// 说明：1432/1434/1435 有 resp 类型走 ctx.send 计入 S2C；1437 的 IntMsg 与 1439 的无 resp 空帧 push
// 属于既有下发号（IntMsg 已在他号计过、1439 无 resp 不在 s2cConsumed 集合），故 S2C 只 +3。
// 第 148 轮：元旦/新春活动 NewYear + Special 镜像族 7 号（672/673/675/676/666/1666/995，C2S +7、S2C +0）→ 738/503 抬到 745/503。
// 说明：这 7 个号的 S2C（NewYearInfo / IntMsg / Int4StrMsg 回包）在 client-hot 只出现在 MessageProto.ts，
// 属于 sendMsgCallBack 回调式响应、无 netFun/addEvent/RECEIVE_MSG 消费者，按既有口径不进 s2cConsumed；
// 666/1666 两侧表都没有 resp 类型，走 ackCode 空帧。
// 第 149 轮：愚人节剩余族 902/904/906/908/911/1862/1863/1865（C2S +8、S2C +4：906/908/1865 回调式不计，902/904/911/1862 有 netFun 消费者）→ 745/503 抬到 753/507。
// 第 150 轮：大使馆 DaShiGuan 481/482/483（C2S +3、S2C +3：三个 S2C 都有 netFun/addEvent 消费者）→ 753/507 抬到 756/510。
// 第 151 轮：七日签到 1941/1942 + TbcLunZhi 轮制活动 1652 + 12 推送号 → C2S +3（756→759）、S2C +14（510→524）。
// 1942 为 sendMsgCallBack 回调只判 code，无 netFun 消费者不计 S2C；TbcLunZhi 的 1653-1661/1667/1668 均在 client-hot/TbcLunZhiManager.addEvent 真消费。
// 第 152 轮回流/召回 ZhaoHui：C2S 1751/1752/1753/1754（1755 callback-only 不计）+ S2C 1751/1753 真消费。
// 第 153 轮 LikeDaoYing 世界 Boss 伙伴钩子：1788/1789/1790/1500 四个纯 HOT-only mirror（C2S +4），
// 1788/1789 的 MzTeam 回包在 client-hot/FubenRoomDlg.addEvent 真消费（S2C +2）；1790/1500 无 resp 仅 ack。
// 第 154 轮：SMshopInfo 商店信息族 228/994/2031 + QDInfo 2131（四个纯 HOT-only mirror）。
// 228 的 SMshopInfo 在 ZhanlingShopView.addEvent、994 在 FuWenFuliDlg.addEvent、2031 在 ZuanShiHuiKuiView.addEvent、
// 2131 的 QDInfo 在 RechargeQianDaoView/ChongZhiManager.addEvent 真消费 → C2S +4 / S2C +4。
// 第 155 轮：职业基金 CareerStation 931/932 + 累充 LeiChong 1091/1092/1093（五个纯 HOT-only mirror）。
// 931 FundInfo 在 CareerStationOrderDlg.stationInfo、1091 LeichongInfoMsg 在 LeiChongDlg/LeiChongManager
// addEvent/updateData 真消费 → S2C +2；932/1092/1093 是 callback-only（客户端 sendMsgCallBack 只判 code 后重拉）
// 不计 S2C，但其 C2S sent 注册给客户端 → C2S +5 / S2C +2。实际 s2c 扫描 +3（多一帧 931 重拉制造的 send 字面量）。
// 第 156 轮：神器 ShenQi 族 2071/2072/2077/2078/2079/2085/2086（七个纯 HOT-only mirror）。
// 2071/2072 的 ShenQiInfoList 在 client-hot/ShenQiManager.dealMsg_2071/2072 真消费（S2C +2）；
// 2079 DaoLingQiList 在 dealMsg_2079 真消费（S2C +1）；2085/2086 ShenQiPiFuList 在 dealMsg_2085/2086
// 真消费（S2C +2）；2077/2078 是 sendMsgCallBack 回显只判 code 不计 S2C → C2S +7 / S2C +5。
// 实际 s2c 扫描 +7（多次回包/推送的 send 字面量）。
// 第 157 轮：海外首通/首杀 ShouTongJingZhu 1471/1472/1473（三个纯 HOT-only mirror）。
// 1473 Str2Msg 在 client-hot/HaiWaiActive.addEvent 真消费；1471/1472 的 ShoutongRes 在
// HaiWaiActive.addEvent + JingzhuDlg 真消费 → C2S +3 / S2C +3。
// 第 158 轮：TeamFubenMuZhuang 1076/1077/1078 接入（1076/1077 纯 ack，1078 MzTeam 回包）。
// 第 159 轮：幻境副本 HuanJingFubenView 950 / 951（无包体请求，HOT resp=CopyMapViewPlayer / CopyMapMonster）→ C2S +2 (789→791)、S2C +2 (546→548)。
// 两个号在 HOT 表都有响应类型且在 client-hot/HuanJingFubenView.ts 有 addEvent 消费者（非表外号），不进 BODYLESS_KNOWN / OFF_TABLE_SENDS；
// 旧表 proto/msgmap.json 950/951 全无注册，handler 用 isHot() 三元空 ack。
// 第 160 轮：轮制活动 XunHuan 非 TBC 族 651 / 652 / 662 / 665 + 推送 653-661 / 667 / 668（旧表同号段已注册，无需 isHot 分流）。
// 651 IntStrMsg → IntStrMsg、662/665 无包体 → GuiNaRankInfo（复用 tbcrank.tbcGuiNaRankPayload）、652 原空壳改为真面板载荷。
// C2S +3（791→794）；S2C 实测 +5（548→553）：653-660 走 lzClaim 返回的 pushes 循环 ctx.send(pu.id, ...)，属动态 id 不下发字面量，
// 只有 651/661/667/668 以字面量出现并计入「客户端字面量 ∩ 已下发」口径；这些推送本身都在 e2e 里逐帧断言过。
// 第 161 轮：主界面初始化握手族 338 / 1051 / 1052 / 1053 / 1054 / 1145 / 1428 / 1833（旧表 proto/msgmap.json 整段缺失 → 全部 isHot() 空 ack）。
// C2S +8（794→799 实测）：338 副本清扫红点、1051 功能预告列表、1052 领奖、1053 单条状态、1054 合成（只 ack，HOT 表无响应类型）、
// 1145 战场状态、1428 跨服矿场图标、1833 世界 Boss 红点。S2C 实测只 +4（553→557：338/1051/1428/1833）——
// 1145 早在前几轮已有 push 字面量、1053 也已有发送点，故本轮不重复计入；1052 是 sendMsgCallBack 回调式、1054 无响应类型，都不进 s2cSent。
// 第 162 轮：轮制小游戏 1663/1664/1669/1670（resp=None，全部同 uuid ack）+ 公会旗帜 284/285。
// C2S +6（799→805 实测）：1663 整理开局、1664 整理收工、1669 钓鱼开局、1670 钓鱼收杆、284 读旗帜、285 存旗帜。
// S2C 只 +1（557→558：284 有 GuildFlagEditDlg.msg_284 消费者）；1661/1668 早有发送点，1663/1664/1669/1670/285 无 resp 类型不进 s2cSent。
// 第 163 轮：210 界面传送 / 211 踩点传送（均无 resp 类型，只 ack）与 103 装备信息显隐（IntMsg 响应）。
// C2S +3（805→808 实测）；S2C +1（558→559：103 有 RoleZhuangBeiView 的 addEvent 消费者，201 早已有发送点，210/211 无 resp 类型不进 s2cSent）。
// 第 164 轮：C2S_70 装备对比（EquipTipsBodyView 的 sendMsgCallBack 回调式，无 netFun 消费者）+ 装备分解 59 / 60 / 66。
// C2S +4（808→812 实测）：70 IdMsg{str:tempId}、59 DecomposeReq{repeated string items}、
// 60 DecomposeSet{qualityInfo[],四个 flag}、66 DecomposeReq（旧表 66 连 req 类型都没有，isHot() 空 ack）。
// S2C 不增（仍 559）：70 与 66 都走 sendMsgCallBack 回调式且没有 netFun 消费者，59/60 两表都没有 resp 类型，
// 成功走 ctx.ack、失败走 ackCode 的同号 code=-1，不入 s2cSent 口径。
// 第 165 轮：铁匠铺 61 精造 / 69 精造重置 / 67 重铸 / 68 突魄 + 60 保存后推 S2C_65。
// C2S +4（812→816 实测）：61 ForgeReq{type,lockIndex[],equipUUID}（两表通用）、
// 69 IdMsg{str:uuid}、67 ReforgeReq{type,equipUUID}、68 Int2StrMsg{strValue:uuid,intValue:动作}（后三号纯热更表，旧表空 ack）。
// S2C +4（559→563 实测）：65 DecomposeSet（NetClient + DecomposeDlg 真消费）、67 ReforgeResp（EquipChonZhuView/JingzaoDlg/EquipUpgradeDlg）、
// 68 LeapResp（EquipTuPoView）、69 ForgeResp（JingzaoResetDlg）；61 的 ForgeResp 在 client-hot 只出现在 MessageProto.ts，
// 属 sendMsgCallBack 回调式、无 netFun 消费者，按既有口径不计入。
// 第 166 轮：幻境 / 团本分层延续族 942 / 943 / 949 / 1513 / 1514（纯热更表号，旧表空 ack）。
// C2S +5（816→821 实测）：942 IntMsg{rankType}、943 空包领宝箱、949 Int2StrMsg 下一层挑战、
// 1513 空包拉首通列表、1514 IntStrMsg 领首通；五个号客户端都有真实 sendMsg/sendMsgCallBack 调用点。
// S2C +3（563→566 实测）：942 DreamRankResp、943 IntStrMsgList、1513/1514 共用的 DaMiJingList；
// 949 无 resp 类型只回 code，故不计入 s2cSent。
// 第 167 轮：托管加时间 TuoGuan 410/412 + 一键助手 1771/1772/413 实装。
// 六号只存在于热更表，旧表 req/resp 全缺（handler 先 isHot() 空 ack）。
// C2S +5（821→826）：410 MainGuaJiBtnView/TuoGuanAddTimeDlg.refresh、412 TuoGuanAddTimeDlg 领取按钮、
// 1771 MainBottom/DaTingMainBottom/yiJianZhuShouDlg、1772 yiJianZhuShouDlg.onGetArward、413 FubenQingJiaoBagDlg。
// S2C +5（566→571）：410 RobotAccepttask、412 IdMsg、1771 IntStrList、1772 IntMsg、413 ItemsResp；
// 411 Accepttask 是 412 成功后的服务端推送（客户端 NetClient.ts 注册了 S2C_411），不占 C2S 增量。
// 第 168 轮：副本奖励 FubenReward 半族 331 / 332 + S2C_318 结算。
// C2S +2（826→828）：331 IdMsg{itemid}（TeamOtherRewardDlg 面板触发）、332 IntStrMsg（领取/放弃回调）；
// 两号旧表 req 缺失，handler 先做团本图判定，旧表回空 ack。
// S2C +2（571→573）：331 TeamOtherReward、318 CopyMapResultResp（214 退出团本时推）。
// 332 无 resp 类型只回 code，不占 s2c 增量。
// 第 169 轮：战团 ZhanTuan 1561 / 1562 / 1563 / 1564 / 1565（纯热更表号，旧表 req/resp 全缺 -> isHot 空 ack）。
// C2S +4（828→832 实测）：1561 空包（ZhanTuanListView.initEvents 的 sendMsgCallBack）、1563 IdMsg{str:卡片 uuid}
// （ZhanTuanAttrsView 领取）、1564 IntMsg{it:职业} 与 1565 IdMsg{str:任务 id}（ZhanTuanRewardView）；
// 1562 在 client-hot 里只有 MessageProto.ts 的枚举引用、没有 sendMsg 调用点，按口径不计入 c2sHandled
// （handler 仍实装：面板打开时 1562 可用于刷新卡片加成）。
// S2C +3（573→576 实测）：1562 ZhanTuanJiachengInfo / 1564 ZhanTuanRewardInfo / 1565 IdMsg（ZhanTuanManager 三处 addEvent 真消费）；
// 1561 ZhanTuanRoleList 只出现在 sendMsgCallBack 回调里，按口径不计入。
// 第 170 轮：魔塔入队审批 1404 / 自动同意 1413 + 名册修正 1403 + 木桩伤害统计 1080。
// C2S +3（832→835 实测）：1404 IntStrMsg{intValue:kind,strValue:playerId}（GuildMoTaApplyDlg 同意/拒绝、
// GuildMoTaTeamInfoDlg 拉队员）、1413 IntMsg{it:开关}（GuildMoTaApplyDlg.onBtnEvent）、
// 1080 无包体（HurtTongMuZhuangJi.btnClick / HurtMuZhuangDetailedDlg.refresh）。
// S2C +2（576→578 实测）：1404 MzHarmInfo 之外的 GuildMoTaPlayerInfo? 不——1404 无 resp 类型只 push 空帧，
// 但客户端 GuildMoTaApplyDlg/GuildMoTaTeamInfoDlg 有 addEvent(S2C_1404) 真消费，按口径计入；
// 1080 MzHarmInfo 被 HurtMuZhuangDetailedDlg / HurtTongMuZhuangJi / HurtMuZhuangRecordDlg 三处消费。
// 1413 在 client-hot 里没有 S2C_1413 消费点，回显走 1403.isAutoAgree，故不计入 s2cSent。
// 第 171 轮：伙伴方案上场 199（技能）/ 1300（魔核），两号在热更表都是 Int2StrMsg{strValue2 未用}，
// 旧表 proto/msgmap.json 的 req/resp 都没有它们（HOT-only），handler 用 isHot 分流空 ack。
// C2S +2（835→837 实测）：199 SkillPartnerOptionsView 的按钮、1300 MagicPartnerOptionsView 的按钮。
// S2C 不增：199 / 1300 的响应分别已在第 106 轮 645 / 973 的发送点里计过（同一 msgId 不重复计数），
// 本轮只把回显载荷补齐（intValue 方案号 / intValue2 场景 / strValue 伙伴 id）并扇出给同场景连接。
// 第 172 轮：每日 / 每周活跃度奖励 425 + 424 面板活跃度实化。
// C2S +1（837→838 实测）：425 MeiRiRenWuDlg 日/周领奖按钮（{it:1}/{it:2}），两表都有 req/resp 类型。
// S2C +1（578→579 实测）：425 IdsMsg 消费点（MeiRiRenWuDlg.getPanelReward + SpringManager.onTaskComplete），
// 424 原本已有发送点与 S2C 消费者，本轮只把载荷从全 0 换成真实台账，不重复计数。
// 第 173 轮：春节伤害榜 749（SpringHarmDlg / SpringNianShouDlg）与春节巅峰榜礼包态 2046（SpringManager）。
// 749 req/resp 两表都有 resp=ArenaRankInfo（HOT 多 maxRank），客户端在 client-hot/SpringHarmDlg.ts 与
// SpringNianShouDlg.ts 有真实 addEvent 消费者 → C2S +1 / S2C +1。helper 在 server/src/springharm.ts，
// 每行 playerInfo 必须完整 viewPlayerOf 或省略（发 {} 会让 UserModelComp.showPlayer 解 playerMsg.race 崩），
// rank 夹紧 1..100（SpringHarmDlg.onGetAward 查 SpringRankData rank>100 返回 null 后 .length 崩）。
// 2046 只有 HOT 表 resp=IntStrList，OLD resp undefined 且无客户端监听、handler isHot() 空返回 → C2S +1 / S2C +1。
// 第 174 轮：幻境战场 HJZC 收口 —— 2093 任务领奖 + 2105 选服列表，另外修正「只认 send 不认 push」的统计口径。
// C2S +2（840→842 实测）：2093 HJZCMuBiaoDlg 领奖按钮、2105 HuiJinZhanChangDlg 选服（两号在两表都有 req 类型，
// 但 OLD resp 缺失 → handler 用 isHot() 分流空 ack）。
// S2C +10（581→591 实测）分两块：① 2093 必须 ctx.send（客户端收到只重拉 2091，ackCode 不触发刷新）→ +1；
// ② 同轮修正扫描口径 —— 708/1150/1157/1160/1162/2092 这六条真实下发只以 `c.push(<字面量 id>)` 形式出现
// （广播扇出），旧扫描只匹配 <x>.send( 于是被误算成缺口；现在 <x>.push(<热更表存在的协议号>) 同样计入。
// 2091 的推送（2093 成功后补推）原本已由 2091 的 send 点计过，不重复计数。
// 第 175 轮：名人堂 Hof 端口 —— 621 载荷修正（info.id 必须回配置表 mingRenTangData.id，
// 否则客户端 initHofMsg 的所有行都匹配不到 info、永远停在 state=1）、622 一键领取真实落库、
// 624 查看名人堂玩家。C2S +2（842→844 实测）：622 HofDlg 的领取按钮、624 的行点击。
// S2C 不增（591→591）：624 是 sendMsgCallBack 回调式响应，client-hot 没有 S2C_624 字面量消费者；
// 622 在 msgmap 里 resp 为空；621 早已有发送点。
// 第 176 轮：限时礼包 TimeGift 601/602/603/604。
// C2S +2（844→846 实测）：603 LimitGiftDlg 的领取按钮、604 部分小游戏平台的初始化请求；
// 两号在旧表 proto/msgmap.json 都没有 req/resp，handler 先 isHot() 分流空 ack。
// S2C +3（591→594 实测）：601 / 602 的登录补推（LimitTimeGiftManager 监听）与 604 的回包；
// 603 是 sendMsgCallBack 回调式响应，client-hot 没有 S2C_603 字面量消费者，按既有口径不计。
// 第 177 轮：新兵训练营 XbTrain 591 -> 592/593/594/595/596/597（server/src/modules/gm/xbtrain.ts）。
// C2S +1（846→847 实测）：591 是 XbTrainDlgUI 唯一的写操作入口（类型 1..5 同号分流）。
// S2C +6（594→600 实测）：592-596 是五类行的写回推（必须是字面量 ctx.send，不能转发 r.pushId），
// 597 是登录后 1200ms 的全量补推；两表都定义了这六个 resp，客户端 XbTrainManager 全部有 addEvent。
// 第 178 轮：铁匠铺升星 71 + 符文属性统计 990 + 集结远征开放态 1461（三个 HOT-only 号，
// 旧表 proto/msgmap.json 的 req/resp 全无，handler 一律先 isHot() 分流空 ack）。
// C2S +3（847→850 实测）：71 EquipUpgradeView.onEquipStartUp 的升星按钮、
// 990 RoleSkillView（so_fuwen 页签打开 / FUWEN_STATUS_UPDATE）、1461 JiheyuanzhengDlg 唯一的请求。
// S2C +3（600→603 实测）：71 回 {it1:星, it2:进度}（EquipUpgradeView.onStartUpdate）、
// 990 回 AttrStatisticsResp{attrs[],verNum}（RoleSkillWxmjView.showFuwenAdd 读 body.attrs.length）、
// 1461 回 IntStrMsg{intValue:是否开启, strValue:结束时间秒}（MainUI.updateJiheyuanzheng 用它决定按钮与倒计时，
// 必须按绝对秒时间戳下发，否则 timer.startTimer(Number(strValue)-svrCurTime) 会算出负数）。
// 第 179 轮：公会津贴赠送 GuildJinTie 1953/1954/1955/1956（server/src/guildjintie.ts 台账重写）。
// C2S +3（850→853 实测）：1953 GuildMyJinTieListDlg 单个/一键赠送、1954 ChatItem 与 GuildManager.onGetJinTieInfo
// 的详情请求、1955 ChatItem 点击聊天津贴链接。五号（1951–1956）在旧表 proto/msgmap.json 的 req/resp 全无类型，
// 所以 handler 一律先 isHot() 分流空 ack（否则 encode 打 no response type for msgId）。
// S2C +2（603→605 实测）：1953 回 IdsMsg{strs:本次送出的类型 id}（GuildMyJinTieListDlg.onSendSuccess 遍历
// e.strs 发公会弹幕）、1956 是同一批 strs 的广播推送（GuildManager.dealMsg_1956 打开 GuildJinTieRewardDlg）；
// 1954 回的 GuildJinTieInfo 属于 request/response 且客户端只有 sendMsgCallBack 回调、无 S2C_1954 字面量消费者，
// 1955 在热更表里没有 resp 类型，两者都不计入 s2cSent。
// 第 180 轮：职业皮肤引导 934/935/936（server/src/jobskin.ts，HOT-only）。
// C2S +3（853→856 实测）：934 DemonHunterDlg/DemonHunterPiFuDlg 勾选（it1/it2）、935 DruidPiFuDlg、936 WarlockPiFuDlg。
// S2C +3（605→608 实测）：934 回 Int3Msg 零帧（MainDaTing/MainUI showDemonHunterDlg 会再次消费同一个 934 帧，
// 必须回 {it1:0,it2:0,it3:0} 防抖窗；真正弹面板靠登录后主动 push）、935/936 回 IntMsg{it:0}（NetClient.netFun 只在 it=1 时 showDlg）。
// 第 181 轮：公会房间详情 / 踢人推送（server/src/index.ts 的 broadcastGuildRoomDetail，纯 S2C）。
// S2C +4（608→612 实测）：1635/1815 GuildManager.dealMsg_1635 / dealMsg_1815（在房成员才推，避免全公会弹面板）、
// 1636/1816 dealMsg_1636 / dealMsg_1816（只推给被踢/退出者，playerId==selfId 时客户端 closeDlg）。
// C2S 不变：1627/1628/1629/1630/1631/1624 等发送点第 84/139 轮已计入。
// 1640/1820（GuildLongPopDlg 把 strValue 当伤害数字）本轮不推，等有真实战斗结算的轮次。
// 第 182 轮：技能方案 SkillPreset 196 / 198 + 登录 skillTalentSet（server/src/skillpreset.ts）。
// C2S +2（856→858 实测）：196 Int2Msg{it1:1 按页签序号 / it1:0 按 SkillOrderData.id}（SkillPresetView.onItemClick /
// SkillPreSetItem.onBtnUseClick）、198 IntStrMsg{intValue:idx,strValue:新名}（SkillPreSetItem.onEditEndCb 的 sendMsgCallBack）。
// S2C 不变（612）：SkillUseRes 的发送点早就被 pushSkills 的 S2C_196 稀疏帧计入（客户端 netFun[S2C_196] 同一个消费者），
// 198 是回调式响应（客户端只读回调参数，无 S2C_198 字面量消费者）。
// 第 183 轮：神器器灵续族 2073/2074/2075/2081/2087/2088 增加 6 个 C2S handler；
// 2074/2075/2087 用 ctx.push(字面量) 回 code-only，加 3 个 S2C；2089 为新增字面量 send 加 1 个 S2C。
// 第 184 轮：24 个已实现但门禁不可见的 S2C 推送号字面量化（行为不变，仅让门禁如实记账）。
// 752/1417/1496/1642/1786/1822/1843（年兽共用 body）、653-660（轮制活动 pushes）、
// 1988/1991/1999/2004/2024（矿战进场帧）、301/701（房间列表）、1633/1813（公会长队房态）。
// C2S 不变（864）；S2C 616→640。
// 第 185 轮：竞技场里程碑领奖 639 / 购买挑战次数 641·971 / 生涯奖励 644（server/src/arenapvp.ts 台账）。
// C2S +4（864→868 实测）：639 IntMsg{it:count}、641 IntMsg{it:k}、644 IdMsg{str:生涯档 id} 双表都有 req，
// 971 IntMsg{it:k} 仅热更表有 req（旧表 isHot 门控空 ack）；四号都无 resp 类型，回调式只回 code。
// S2C 不变（640）：成功后补推的 640 / 643 发送点早已存在；arenaReward 由 arenaChallengeData 里程碑真实驱动，
// 643.shengyaList 改为 arenaShengYaData 奖励档（客户端 renderSyItem 直接 getData 该表，旧载荷会导致解引用崩溃）。
  // 第 186 轮：帮派升级 238 / 符文福利红点 996 / 三人竞技伙伴方案 975 / 副本 NPC 2051·2052。
  // C2S +5（868→873 实测）：238 FamilyUpLv 扣公会资金升等级（双表）、996 红点查询（HOT-only）、
  // 975 伙伴技能方案切换（HOT-only，回调式无 resp）、2051/2052 副本 NPC 面板（HOT-only）。
  // S2C +2（640→642 实测）：238 IntStrMsg 升级回包有 GuildUpLvUI/GuildInfoView 消费者；2051 IntStrMsg 有 FubenNpcDlg 消费者；
  // 996 的 S2C_996 字面量只在 RedPointManager.addEvent 出现（netFun 走监听器而非业务消费者），975/2052 无 resp 类型，不计入。
  // 第 187 轮：公会信息四面板 1621 / 1641 / 1773 / 1112（server/src/guildinfo.ts）。
  // C2S +4（873→877 实测）：1621 GuildBossDlg.onShowGuildLong、1641 GuildLongEnterDlg、1773 zhuShouRiZhiDlg、
  // 1112 GuildBattleRiZhiDlg 详情按钮，四号都有真实发送点；双表里只有热更表注册了 resp，旧表 isHot 空 ack。
  // S2C +4（642→646 实测）：1621 GuildLongInfo 有 GuildLongItem/GuildBossDlg 消费者；1641 IntMsg 有 GuildLongEnterDlg；
  // 1773 GuildLogInfo 有 zhuShouRiZhiDlg.refreshDiary；1112 GuildWarFightDetailList 有 GuildPKResultInfoDlg.renderItem。
  // 四号载荷都必须非空行（客户端直接遍历），空数据时补占位行而不是空数组。
  // 第 188 轮：战令 426 面板 / 427 领取 / 430 买活跃度（server/src/zhanling.ts）。
  // C2S +2（877→879 实测）：427 ZhanLingDlg.getReward（免费轨/付费轨按钮）、430 ZhanLingBuyCountDlg.onViewBtnClick
  // 买活跃度（HOT-only，ackCode 字面量）；426 的 ctx.send 字面量本来就在（原空桩），只把载荷实化，不涨计数。
  // S2C +1（646→647 实测）：427 IntStrs 回包是新增字面量；426 ZhanLingPanel 回包字面量早已存在。
  // OLD 表 ZhanLingPanel 没有 period 字段（1.0.482 才加），故 426 回包体按 isHot 裁 period，避免 SEND_KEY_DROP_OLD。
// 第 189 轮：战令商店 228 面板余量 / 229 购买（server/src/zhanlingshop.ts，台账 p.zhanlingShop）。
// C2S +1（879→880 实测）：229 SImap{key=shopId,value=count,verNum}（ZhanlingShopBuyDlg.onBuy），HOT-only，OLD 表 req/resp 全无 -> isHot 空 ack。
// S2C 不涨（仍 647）：客户端 229 只认回调 code（无 addEvent(S2C_229) 消费者），回包体是 Int4StrMsg 占位；
// 228 的 SMshopInfo 字面量原本就在，只把 payload 改成带玩家余量（type=终身剩余、currentPeriodLimit=本期剩余），不涨计数。
// 第 189 轮 Batch-A1：世界视野族 11 号接线（server/src/modules/shared/combat/worldview.ts + index.ts 字面量下发）。
// S2C +8（647→655 实测）：14 MoveReq / 19 PositionResp（mpTargets 扇出）、24 ParamChangeResp（pushAttrs 旁路）、
// 28 IdMsg（登录毫秒串）、32 ItemsResp（grantReward 奖励面板）、33 Int2Msg（pushBag0 入包提示）、
// 34 PlayerStyle（pushWaiGuan 外貌扇出）、37 MapChangeRes（同角色二次登录顶号提示）。
// 16/21 的帧在 multiplayer.ts 里下发（mpJoin/announceLeave），工具只扫 index.ts 故不计入；31 未接（TrapData 无 mapId/skillid 列）。
// 另修 grantReward 的 I 前缀分支：原来手改存档不推帧，客户端要等下次背包刷新才看得到任务奖励，现改走 pushBag0。
// 第 189 轮 Batch-B1：15 个 C2S 缺口号 + 5 个 A2 号（server/src/modules/shared/misc/gmisc.ts / charstate.ts 纯逻辑，handler 在 index.ts 字面量下发）。
// C2S +15（880→895 实测）：9/12/29/30/40/56/57/72/86/87/89/123/172/215/314。
// S2C +6（655→661 实测）：72 AttrStatisticsResp / 86 AttrStatisticsResp / 87 CardSjResp / 89 IntStrMsgList / 123 DeathInfo / 172 StrengthVerList；
// 46 AroundMonster（登录空召唤物）是 isHot 推送，OLD 表无该 resp 类型故不计入 OLD；90 IntMsg 只在 87 有卡片时才推，属条件推送不计入静态计数。
// 89 两表都没有 req 类型（decodeReq 恒 null），改成从原始帧 wire 里捞 field1 字符串，落 lastRawIds 供 handler 消费。
// 第 189 轮 Batch-A3：13 个「客户端有消费者但服务端不发」的 S2C 缺口，实测 S2C +13（661→674）。
// 156 YJListInfo（登录邮件）/ 236 MemberInfoChangeResp（入会审批）/ 242 IntMsg（公会岗位信号）/
// 252 IntStrMsg（入会结果）/ 255 BangPaiListResp（邀请列表）/ 272 IdMsg（公会 BOSS 刷新）/
// 353 IntStrs（电视广播，已修 id 回填——客户端 MsgManager.showTvMsg 按 e.id 查 MsgData）/
// 354 IdMsg（删好友）/ 372 NoticeHaoYouResp（好友申请）/ 379 HaoYouLiaoTianLog（好友聊天历史）/
// 405 Int2StrMsg（Boss 刷新）/ 406 GuaJiLog（挂机日志）/ 407 GuJiStatistics（挂机统计）。
// 197 天赋点变更与 225 声望等级无真实台账/事件源，如实不接。
// 第 189 轮 Batch-B2：18 号接线（fubenclaim.ts 324/325/326/337/339、lookup.ts 355/378/391、tuoguanex.ts 403/404/409/471/472/477/542）。
// C2S +12（895→907 实测）：324 首杀 / 325 亲交 / 326 亲交列表 / 337 一键结果 / 339 一键领取 /
// 355 私聊对象 / 378 查找好友 / 391 排行榜 / 403 挂机设置 / 409 托管背包 / 471 匕钻兑换 / 472 点金 / 477 首充 / 542 线索。
// S2C +3（674→677 实测）：403 GuaJiSet（保存回显）/ 409 ItemsResp（托管背包）/ 542 IdMsg（线索 echo）；
// 404 GuaJiInfoResp 原本就有字面量发送，只把 guajiSet 从 {} 换成 teGuaJiInfoResp 的完整 6 字段（原写法让客户端 AIManager .sort() 崩）。
// 471/477 两侧都没有 resp 类型，只走 ackCode；472 HOT resp=BindMoneyInfo 7 字段、OLD 只有 1..5，按 isHot 分支。
// 第 189 轮 Batch-B3+B4：春季余项/平台回执/符文道士邀请码/杂项 30 号接线。
// C2S +30（907→937 实测）：744 春节兑换 / 756 礼物三页 / 757 礼物清单 / 761 传家宝 / 771 微信俱乐部 /
// 772 微信邀请绑定 / 778 端游礼包 / 811 尊享 / 812 广告回执 / 823 支付宝 / 829 支付宝PC / 991 符文福利 /
// 992 符文抽奖 / 997 符文福利领取 / 1061 道士任务 / 1131 邀请码 / 1132 创角邀请码 / 1194 跨服大厅 /
// 1361 转职提示 / 1365 QQ 大厅 / 1367 QQ 万卡 / 1369 平台回执 / 1391 剧情 / 1415 秘境前置伤害退出 /
// 1447 十一礼包 / 1611 TBC 首充 / 1651 TBC 轮值 / 1698 秘境乱入 / 1884 半周年探查 / 1888 半周年任务 / 2032 地晶购买。
// S2C +7（677→684 实测）：772/829 IntMsg 回执（绝不能空 ack，客户端读 t.it）/ 811 ZunxiangInfo 列表 /
// 812 IntStrList / 1062 IdMsg（道士任务按 id 覆盖行）/ 1194 IntStrMsg 跨服 id 串 / 1884 TanBaoInfo（TanBao 探宝面板）。
// 744/778/991/1131/1132/1361/1365/1367/1369/1391/1415/1447/1611/1611/1651/1698/1888/2032 等两表无 resp 或不发字面量包的号只走 ackCode。
// 第 189 轮 Batch-B5：帮派 231 建会 / 254 接受邀请 / 262 技能升级 / 282 仓库一键取回 / 283 技能升阶（server/src/guildskill.ts）。
// C2S +5（937→942 实测）：231 GuildCreateDlg.createGuild、254 GuildInviteListDlg 同意/拒绝、262 GuildSkillsViewUI.onUpLvBtn、
// 282 GuildCangKuView 一键取回、283 GuildSkillUpGradeDlg.onUpJie。231/254 两表 resp 都没有 → 只 ack；
// 282/283 是热更新增号（OLD 表 req/resp 全无）→ isHot 空 ack。
// S2C 不涨（仍 684）：262/283 的回包是 IntStrMsg，客户端只走 sendMsgCallBack 回调、无 addEvent 消费者，故不计入 s2c.sent。
// 另修两处真实缺陷：gsCreateGate 原来读 ConstantData 的 createLv/createCost（实际在 FamilyConstData）→ 门槛恒 0；
// 239 捐献原来只累加 weekCount/tatalContributor，现在同时写 member.gongXian 并推 net_guild_gongxian(20001)，262 才有贡献可扣。
// 第 189 轮 Batch-C1+C3：C1 公会 187 召集 / 1119 伙伴方案 / 1123 对决不难度（server/src/guildact.ts），
// C3 招募/篝火/冒险/采集 1011/2095/2097/571/611/543 + 612 登录快照（server/src/miscact.ts）。
// C2S +9（942→951 实测）：187 GuildZhaoJiUI、1119 GuildHuobanItem.onSkillProgramsClick、
// 1123 GuildDuiJueDlg 难度下拉、1011 TeamRecruitDlg、2095 HJZCHuoBanItem.onBtnJoinClick、
// 2097 伙伴方案上场、571 BonFireDlg、611 MaoXainDlgUI、543 SkillControl。
// 双表差异：187 两表 req/resp 都有（唯一能在 OLD 正常回包的）；1119/1123/2095/2097/1011/571 均 HOT-only → isHot 空 ack；
// 611/543 两表同形。1119/2095/2097 的 hot resp 为 undefined → 只 ackCode。
// S2C +4（684→688 实测）：187 SkillQuick、1123 IntMsg{it}、199 伙伴方案回显、574 篝火技能、612 冒险全量快照。
// 第 189 轮 Batch-C2：副本分配/跨服经验/跟随/准备房/战令红点 203/217/218/342/347/348/431（server/src/fubenflow.ts）。
// C2S +7（951→958 实测）：203 战利品竞价（只 ack + 进程内台账，218 读）、217 跨服经验文案数值、
// 218 分配行已落定名单、342 跟随队长寻路、347 再来一次进准备房、348 准备/拒绝、431 团本战令红点。
// 双表差异：203/348 两表无 resp → 只 ackCode；217/218/342/347/431 HOT-only → isHot() 守卫 + OLD 空 ack。
// S2C +3（688→691 实测）：217/218/342/347/431 五号中 literal send 的 217/218/342/347/431 均计入；
// （实际本批新增 3 个独立 S2C 号 217/218/347，342/431 此前已由其它路径计入）。
// 第 189 轮 Batch-A4：纯 S2C 推送批 1362/1885/2082/2083/570/623/671/674/754（server/src/modules/activity/a4push.ts + shenqi/hof 补构造器）。
// 这批全部「客户端有真实消费者、但没有 C2S 请求」→ C2S 计数不变（958），S2C +9（691→700 实测）：
// 1362 大厅奖励态（DaTingManager 与 1363 共用 handler）、1885 十连寻宝面板（HalfYearXunBaoDlg.showTenReward）、
// 2082 新器灵展示、2083 插槽表、570 圣痕列表（与 566 共用 dealMsg）、623 名人堂单行状态、
// 671/674 春节·情人四红点（Int4StrMsg）、754 春节内容版本号。
// 双表差异：671/623 两表都有 resp（671 无条件推、623 领取后逐行推）；其余 7 号 HOT-only → isHot() 守卫，
// 旧表收到同一 C2S 只回空 ack。671/674 的四个红点严格由 NewYear/QingRen 台账（buyNum 与已用次数）推出，不伪造。
// 第 350 轮（Batch 13A）起协议表升到官方 1.0.486：req 727→748、resp 1064→1099（+21/+35，0 删除 0 改号）。
// 注意口径：C2S_REACHABLE / S2C_CONSUMED 由 client-hot/（仍是 1.0.482 热更脚本，未随表升级）的源码引用决定，
// 所以分母 1007 / 846 不变；新增号的「可达」要等 client-hot 升 1.0.486 才计入。
// handler / 字面量下发总数会随新增号实现上涨（见 STATUS §1 实测）。
// 第 351 轮（Batch 13A）：抬到 1.0.486 实测 1002 / 822（旧基线 998/807 是 1.0.482 时代的保守值）。
const BASELINE = { c2sHandled: 1002, s2cSent: 822 }; // 第237轮权威实测抬基线（原 958/700 会吞掉 40/107 个回归；audit-gates 2026-11-21）
// 客户端发空包、但在热更表里没有注册类型的 C2S 号（服务端可以合法地写 handler）
// 1107 = GuildBuZhenDlg.button_Allocation（一键布阵），HOT 表 req/resp 都没有它，只回空 ack。
// 1154 = BattlefrontMainView.cancelSignUpBtn（取消报名）、1161 = BattlefrontMainView.signUpBtn（报名）：
// 两个号在 HOT 表里 req/resp 都没有类型，客户端用 sendMsg 发、服务端只回 code 帧（空 ack / 失败 code=-1）。
// 1348 = ReturnActivitySelectSeverDlg pub_btn_11（关闭/返回）：sendMsgCallBack(C2S_1348,null) 只判 0==e 后关面板，
// HOT/OLD 表都没有注册类型，服务端只回 code 帧。
// 997 = FuwenCallDlg 的符文福利领取：两表都没有 req 类型，客户端发 `repeated string` 的自定义包，
// 服务端与 89 同一套 raw wire 解析（index.ts 的 lastRawIds）后消费，故按无包体白名单放行。
// 1969 = BaoShiGIDlg.onLiHeClick 的宝石礼盒领取：两表都没有 req/resp 类型，客户端发 bodyless 包，
// 服务端只回 code 帧（礼盒奖励配置与台账在本仓库都不存在，见 server/src/index.ts 1969 handler）。
// 1393 / 1394 = 第 260 轮主线剧情战斗收尾：msgmap 里连 req/resp 类型都没有（1393 是 PlotMainUI.plotOver 的
//   sendMsgCallBack(C2S_1393,null)，1394 是客户端误把 S2C_1394 当 C2S 发的号），服务端只能回 code 帧。
// 1502 / 1792 = 第 261 轮 TBC 阵亡复活面板的「离开」号：LikeDaoYingMapManager.getFuBenDieExitMsgId
//   按面板 id 发 C2S_1502（tbceve）/ C2S_1792（worldboss），两表 req/resp 都没有类型，
//   服务端只能复活 + enterMapAt，靠 S2C_201 带 uuid 回包。
// 633 = ArenaSignUpDlg.nBtnClick 的报名：`u.sendMsgCallBack(d.C2S_633,null,...)` 发空体包，
//   两表（proto/hot 与旧表）的 req/resp 都没有该号，服务端只能回 code 帧 + 补推 640/643。
//   第 290 轮补上 handler 后本号从「客户端发但服务端不回」变成「客户端发、服务端只回 code 帧」。
// 2162 = 1.0.486 万圣夜入侵「加入」按钮（WYWEveRuQinDlg.ts button_join 的 sendMsgCallBack），
//   req/resp 都没有该号，服务端只回 code 帧（空 ack）；客户端按 code 关面板，进本另走 2167。
// 第 20D 轮 +2：350 / 455。两号在 proto/hot/msgmap.json 的 req 与 resp 都没有类型，
//   客户端只按回调 uuid 判 code（QianDaoView.yiJianQinJiao 的 C2S_455 空体 + 回调、
//   FubenView 的 C2S_350 后等 S2C_350 刷按钮），因此服务端只能回空 ack 帧 ——
//   正是本白名单的语义（bodyless 请求、无 resp 类型可编码）。
// batch26i TC-023 新增 1783/2005/2080：HOT msgmap req/resp 皆无（2053 有 req 类型故不在此列）。
// 1783=LikeDaoYingMapManager.getEnterFuBenMsgId 的 worldboss 支（FubenRoomDlg.btn3 sendMsgCallBack 只判 code，
//   与 1787 共用 sjJoin，成功后推 1782）；2005=HexMiningBattleGameUI.quitMinigBattle 只发不听、后自发 1981；
// 2080=ShenQiBagDlg.button_sort 只发不听、刷新靠补推 2079。三者均只能回空 ack code 帧，按既有 bodyless 口径登记。
const BODYLESS_KNOWN = [7, 23, 248, 265, 345, 350, 455, 633, 729, 997, 1107, 1154, 1161, 1348, 1393, 1394, 1492, 1502, 1699, 1755, 1783, 1792, 1836, 1913, 1969, 1992, 2005, 2080, 2162];
// 表外下发号：这些 id 在 req ∪ resp 里都没有类型，但必须回 code 帧（客户端按 msgId 派发），
// 所以 ctx.push(<id>) 的字面量是合法的 —— 白名单要人工确认后才加。
// 1992 = HexGameManager.initMsg 的进场空包：客户端发它、服务端只能回 code 帧（req/resp 都没有类型）。
// 1392 = 第 260 轮剧情 BOSS 死亡（客户端 showOverDlg 弹结局框）：纯 S2C，两表都没有该类型，
//   服务端用 ctx.push(1392, null) 发空载荷帧，客户端只看 code。
const OFF_TABLE_SENDS = [1154, 1161, 1392, 1992];

const fails = [];
const ok = (cond, label, detail) => {
  if (cond) console.log('PASS ' + label + (detail ? ' :: ' + detail : ''));
  else { console.log('FAIL ' + label + (detail ? ' :: ' + detail : '')); fails.push(label); }
};

execFileSync(process.execPath, [path.join(ROOT, 'tools/coverage-hot.mjs'), '--json', tmp], { cwd: ROOT, stdio: 'pipe' });
const cov = JSON.parse(fs.readFileSync(tmp, 'utf8'));
fs.unlinkSync(tmp);

// 1.0.486 官方热更表规模（Batch 13A 从 727/1064 抬上来；表被误改会立刻暴露）
ok(cov.hotReqTotal === 748 && cov.hotRespTotal === 1099, 'TABLE_SIZE',
  'req=' + cov.hotReqTotal + ' resp=' + cov.hotRespTotal);
const deadSends = cov.deadSends.filter((id) => !OFF_TABLE_SENDS.includes(id));
ok(deadSends.length === 0, 'DEAD_SENDS', deadSends.join(',') || '0');
ok(cov.c2s.handled >= BASELINE.c2sHandled, 'C2S_RATCHET',
  cov.c2s.handled + ' >= ' + BASELINE.c2sHandled);
ok(cov.s2c.sent >= BASELINE.s2cSent, 'S2C_RATCHET',
  cov.s2c.sent + ' >= ' + BASELINE.s2cSent);

const unexpected = cov.deadHandlers.filter((id) => !BODYLESS_KNOWN.includes(id));
ok(unexpected.length === 0, 'BODYLESS_HANDLERS', unexpected.join(',') || 'only ' + BODYLESS_KNOWN.join('/'));

// 真机抓包里出现过的 C2S 号必须有 handler
// Stage 0：handler 表已可能分布在 server/src/modules/*.ts，统一用 server-src 扫描器（index+modules）。
const handledIds = scanHandlerIds();
const capDir = path.join(ROOT, 'captures');
const seen = new Set();
let files = 0;
// msgId 0/NaN 的 c2s 帧是帧头损坏或空 hex 的解码噪声（2026-11-25 在一份 168MB 运行期审计日志里实测到 1 行），
// 它不代表「客户端发过但没有 handler 的号」，单独计数打印，不参与 CAPTURED_C2S_HANDLED 判定。
let skippedNoise = 0;
// captures/ 是运行期审计产物（gitignore），长时间热更服会把它写成几百 MB。
// 以前整文件 readFileSync 会撞 Node 的 0x1fffffe8 字符串上限把整个门禁打挂；现在按 4MB 分块、
// 用 StringDecoder 处理跨块的多字节字符，全量扫完且内存有界（不跳过任何文件，审计不降级）。
function scanCapture(file) {
  const fd = fs.openSync(file, 'r');
  const CH = 4 * 1024 * 1024;
  const buf = Buffer.allocUnsafe(CH);
  const dec = new StringDecoder('utf8');
  let rest = '';
  const eat = (ln) => {
    if (ln.indexOf('"c2s"') < 0) return;
    let o;
    try { o = JSON.parse(ln); } catch { return; }
    if (o.kind !== 'c2s') return;
    const id = Number(o.msgId);
    if (Number.isInteger(id) && id > 0) seen.add(id);
    else skippedNoise++;
  };
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, CH, null);
      if (n <= 0) break;
      const parts = (rest + dec.write(buf.subarray(0, n))).split(String.fromCharCode(10));
      rest = parts.pop() ?? '';
      for (const ln of parts) eat(ln);
    }
    const tail = rest + dec.end();
    if (tail) eat(tail);
  } finally {
    fs.closeSync(fd);
  }
}
if (fs.existsSync(capDir)) {
  for (const f of fs.readdirSync(capDir)) {
    if (!f.endsWith('.jsonl')) continue;
    files++;
    scanCapture(path.join(capDir, f));
  }
}
// batch26j TC-024：1149 豁免——captures/traffic-*.jsonl 是本服自产流量（含 check-battlefront 探针发 1149），
// 官服 frames-decoded 与 client-hot-486 双零发送/零监听（仅 MessageProto 枚举+resp 登记），handler 已删（死帧）。
const CAPTURED_EXEMPT = [1149];
const capUnhandled = [...seen].filter((id) => !handledIds.has(id) && !CAPTURED_EXEMPT.includes(id)).sort((a, b) => a - b);
ok(capUnhandled.length === 0, 'CAPTURED_C2S_HANDLED',
  'files=' + files + ' distinct=' + seen.size + ' unhandled=' + (capUnhandled.join(',') || '0') +
  (skippedNoise ? ' noise=' + skippedNoise : ''));

console.log('');
console.log('COVERAGE c2s=' + cov.c2s.handled + '/' + cov.c2s.reachable + ' gap=' + cov.c2s.gap +
  ' s2c=' + cov.s2c.sent + '/' + cov.s2c.consumed + ' gap=' + cov.s2c.gap +
  ' handlers=' + cov.handlers + ' sends=' + cov.sentLiteralTotal);
console.log('VERDICT=' + (fails.length ? 'COVERAGE_GATE_RED fails=' + fails.join('/') : 'COVERAGE_GATE_GREEN'));
process.exit(fails.length ? 1 : 0);
