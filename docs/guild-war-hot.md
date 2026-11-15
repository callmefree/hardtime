# 公会战（热更表）：GuildWar 二十号协议

热更表 `PROTO_DIR=hot` 下，公会战（跨服公会 PK）走的是 **279 + 1101–1122** 这一族。服务端落地前这一族**一条 handler 都没有**，全部落到 `GENERIC_RESP` 反射空包——客户端表现是：报名按钮点了没反应、布阵面板永远空、宝库红点不亮、结算弹窗永不出现。

数据面分三层：
- `server/src/guild.ts` / `guildsync.ts`：公会本体（成员、公告、申请），公会战只读它拿 `p.guild`；
- `server/src/guildwar.ts`（820 行）：公会战内存态 + 全部载荷构造函数；
- `server/src/index.ts:1232–1470`：20 个 handler + `broadcastGuildWar(guildId, trigger)` 扇出。

## 消息表（`proto/hot/msgmap.json` + `proto/hot/gamepb.proto`）

| msgId | 请求 → 响应 | 客户端调用点 | 服务端语义 |
|---|---|---|---|
| 279 | `IdMsg{str:playerId}` → `AccPlayerInfo{playerInfo:ViewPlayer[]}` | `GuildPlayerBuZhenDlg.onShowPlayerRoles`、`GuildMoTaItem`（roleInfo 为空时主动拉） | **名册**：`gwRoster(p)` = 自己 + 两个确定性伙伴（id 形如 `<pid>-hb1/-hb2`）。客户端 `GuildManager.dealMsg_279` 把它写进 `playerData.roleInfo`，1103 槽里的 playerId 必须在这份名册内，否则 `getPlayerInfo()` 里 `roleInfo.find()` 返回 undefined → 读 `playerMsg.zhanli` 抛 TypeError |
| 1101 | `IdMsg{str:guildId}` → `GuildActivityInfo` | `GuildBattleItem.refresh`、`GuildManager.updateSignRed`、`GuildBossDlg`、`GuildBattleView.onReqResultInfo` | 活动总览：`activityPhase`(0 报名/1 战斗/2 休战)、`closeTime`/`nextJoinTime` **是剩余秒数不是时间戳**（客户端 `startTimer(1e3*Number(x))`）、`isApplyGuildBattle`/`isLeaderJoinActivity`/`guildJoinCount`/`guildStar`/`guildRankScore`/`guildRank`（**字符串行号**，客户端 `getData(GongHuiZhanData, t.guildRank)` 不判空） |
| 1102 | `IntMsg{it}` → `JoinGuildWarInfo` | `GuildBattleItem.button_signup`(`it:1`) / `button_guild_signup`(`it:0`) | `it:0` = 公会报名（会长/副会长，顺带把会长自己入列）；`it:1` = 玩家个人报名（需先公会报名）；非会长发 `it:0` 回 `code=-1` |
| 1103 | `IdMsg{str:playerId}` → `GuildPlayerArray` | `GuildBattleItem.button_buzhen`、`GuildPlayerBuZhenDlg` 刷新、`GuildHuobanItem.onJoinedSucc` | 我的队伍：3 条 lane × 3 槽，空槽必须下发 `playerId:''`（客户端据此画 add 按钮） |
| 1104 | `Int3StrMsg{intValue:1 加/0 删,intValue2:teamId,intValue3:slot,strValue:playerId}` → 无 resp | `GuildPlayerBuZhenDlg.btn4`、`GuildHuobanItem` 加入按钮 | 加/删一个槽位，成功 `code=0`、失败 `code=-1`，成功后**再推 1103** 让面板刷新 |
| 1105 | 无请求体 → `GuildLeaderArray` | `GuildBattleItem.button_guild_buzhen`、`GuildBuZhenDlg` 刷新、`GuildBuZhenDlg.button_Allocation` 后 | 公会布阵（会长视角）：4 条 lane（槽位数来自 `GongHuiZhanData.guildPKJobCount`）+ `guildActivityTeamInfo`（报名玩家列表） |
| 1106 | `Int3StrMsg` → 无 resp | `GuildBuZhenDlg` add/remove | 会长把玩家放进/移出公会 lane；非会长 `ackCode(-1)` 且**不刷新 1105** |
| 1107 | 无请求体、无 resp 类型（HOT 表里不存在） | `GuildBuZhenDlg.button_Allocation` | 一键布阵；只回空 ack，随后客户端自己发 1105 刷新 |
| 1108 | 无请求体 → `EnterBattleFieldInfo` | `GuildBattleItem.button_joinBattle`、`GuildBossDlg`/`GuildMoTaItem` | 战场对手：`myServerId`/`serverId` **必须形如 `s1`**（客户端 `match(/s(\d+)/)[1]` 不判空）、`teamInfoList` 每人带 `playerInfo`/`zZhanLi`/`choseNd`(80/100/120/150)、`count`=`challengeCount`(10) |
| 1109 | `Int3Str3Msg` → `GuildCrossRankList` | `GuildDuiJueDlg` 挑战按钮 | 打一场：计数 +1，到 `challengeCount`(10) 或战斗期结束即结算；回 4 条 lane 对抗榜（`crossArenaRankInfo.logId`） |
| 1110 | `IdMsg{str:logId}` → `GuildWarFightResult` | `GuildBattleView.onReqResultInfo` | 单场战果详情，`detail` 至少 1 轮 |
| 1111 | `IntMsg{it:0 攻/1 守}` → `GuildWarBattleLog` | `GuildBattleRiZhiDlg` tab0/tab1、`GuildBattleItem.button_rizhi` | 战报：`logInfoList` 按 `battleType` 过滤，`pkTime` 是秒 |
| 1114 | 无请求体 → `GuildWarPlayerRankInfo` | `GuildBattleItem.button_rank` | 个人榜：`guildWarRankPlayer`(`curTouxinag`/`curChenghao`/`curTouXiangKuang` **都是 string**)、`myRank`(>100 不显示)、`myIntVlRank`(百分比字符串) |
| 1115 | 无请求体 → `GuildWarRankInfo` | 公会榜入口 | 公会段位榜（11 段位，`myDuanWei`/`myServerId`） |
| 1116 | 无请求体 → `GuildWarBoxList` | `GuildBattleItem.button_baoku`、`GuildManager.isCheckGuildPkBaoKuRed` | 宝库：`boxList` 每页 40 格、`isBoxOpen==1 && surplusOpenTime>0` 才亮红点/解锁、`openTime` 是秒 |
| 1117 | `IntMsg{it:格子下标}` → 无 resp | `GuildPKBaokuDlg` 点击开箱 | 开一格，成功后**主动推 1116** |
| 1118 | 无请求体 → `GuildWarPartners{players[]}` | `GuildPlayerBuZhenDlg.onShowPlayerRoles` | 可选伙伴，必须与 279 名册同源（同 id 集合） |
| 1120 | 无请求体 → `GuildWarDateList` | `GuildBattleItem.onShowDate` | 赛程日历：必须 3 条 `guildWarDateInfo`（phase 0/1/0），`activityDate` 是毫秒时间戳；客户端 `findPhaseIndex(list,currentDate)` 的下标会写进 Label，条数不足会写 undefined |
| 1121 | 无请求体 → `GuildServerList` | `GuildBattleItem.button_server` | 跨服列表（`s1/s2/s3`） |
| 1122 | 无请求体 → `GuildPKResultInfo` | `GuildBattleItem.onStageResult`（自动发） | 上届结算：**`serverId` 留空**才不弹 `GuildPKResultDlg`（客户端只有 `if (t.serverId)` 为真才弹）；本地没有真跨服结果，所以恒空 |

## 必须守住的三条载荷不变量

1. **`serverId` 一律 `sN` 形态**。`playerview.ts` 的 `playerMsgOf()` 写的是裸 `'1'`，而 `GuildDuiJueDlg.onShowGuildInfo` / `GuildPKResultDlg` 都做 `t.serverId.match(/s(\d+)/)[1]`，裸数字直接抛 TypeError。`guildwar.ts` 的 `normView()` 在 `gwRoster`/`laneViewOf`/`activityTeamOf` 三处统一转 `serverTag()`。
2. **倒计时字段全是「剩余秒数」**：`closeTime`、`nextJoinTime`、`openTime`、`allOpenTime`。客户端统一 `startTimer(1e3*Number(x), -1, true)`，发时间戳会显示成几十万天。
3. **`guildRank` 是 `GongHuiZhanData` 的字符串行号，且必须能查到**。`GuildBattleItem.setData()` 拿到 1101 立刻 `getData(GongHuiZhanData, t.guildRank)` 再读 `.rankName`，行号越界就是空指针。

## 服务端实现要点

- **阶段模型**（`guildwar.ts`）：`GW_SIGN=0`（7 天）/ `GW_BATTLE=1`（2 小时）/ `GW_TRUCE=2`（24 小时）。`gwTick(p, st)` 在每次读活动信息前推进：战斗期到点或挑战数满 → `gwSettle()` 结算进休战；休战到点 → `gwNewRound()` 开新一轮（保留 `star`/`rankScore`/`logs`/`result`）。
- **开战阈值做了本地化偏差**：官方是 `guildJoinCount=5` 人报名才开战，本地双开永远凑不齐。`gwMaybeStartBattle(st, memberCount)` 用 `Math.min(guildJoinCount, memberCount)`，即「全公会都报名也开战」。这是**故意偏离官方**，否则单机/双开永远走不到战斗期、结算、宝库。
- **结算确定性**：`gwSettle()` 按报名顺序偶胜奇负，每人写 2 条日志（`battleType` 0 攻 / 1 守），`star += attackWinStar` 或 `attackFailStar`（取 `GuildPKJobData` 的 job 行），`rankScore += star * starToScore`。
- **段位**：`gwRankOfScore(score)` = 1 + #{前面行且 `upgradeNeed>0` 且 `score >= upgradeNeed`}，`GongHuiZhanData` 共 11 行（1 青铜 1200 … 10 绝世 3000 … 11 冠绝 0）。
- **无公会兜底**：1101/1102/1108/1110/1116/1122 在没有公会/未登录时**也要回结构合法载荷**（`gwEmptyState()`），因为客户端这些界面都不判空。
- **跨连接扇出**：`broadcastGuildWar(guildId)` 用 `guildPeers(liveCtxs, guildId)` 逐连接算 1101 载荷后 `uuid=0` 推送——报名/布阵/开战/结算都会扇出，所以第二个客户端能立刻看到红点变化。
- **权限**：`rank 1/2` = 会长/副会长才可 1102{`it:0`}、1106、1107；普通成员（`rank 4`）只能 1102{`it:1`}、1103/1104 管自己的队伍。`guildsync.approveIntoGuild()` 从第 80 轮起把新成员写成 `rank:4`（此前 `memberOfPlayer()` 一律写 1，导致全员都是会长）。

## 诚实边界

- 房间/公会战状态全在**进程内内存**（`Map<string, GwState>`），重启即回到报名期第一天。
- `1109` 的对手是**合成数据**（`s2`/`龙骧军` 风格），不是真的跨服；`1114` 榜单只含本公会报名玩家。
- 宝库奖励（`GuildPKBaokuData`）只落到 `boxList[].itemInfo` 展示，**没有真的发进背包**。
- `1112`（`GuildWarFightDetailList`）/`1113`（`GuildCombatLogList`）/`1119`（`IntStrMsg`）/`1123`（`IntStr2Msg`，选挑战等级）仍是空包，留待下一轮。
- 真机双开（客户端 `GuildBattleItem` 界面实际点一遍）仍是唯一需要人工验收的环节。
