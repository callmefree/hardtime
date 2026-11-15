# 纷争魔塔（热更表）：GuildMoTa 家族

热更表 `PROTO_DIR=hot` 下，纷争魔塔走的是 **1401/1402/1403/1418/1420/1422/1424/1426/1427/1164** 这一族。落地前这一族在 `server/src/index.ts` 里同样一条 handler 都没有（全部落到 `GENERIC_RESP` 反射空包），客户端表现是：面板永远停在报名期、报名按钮点了没反应、进战场没有 Boss/资源点、广播 `e.guildMoTaBroadcast.length` 直接抛错。

数据面分三层：
- `server/src/guild.ts` / `guildsync.ts`：公会本体，魔塔只读 `p.guild` 拿 id/name/members；
- `server/src/mota.ts`（560 行）：配置表 + 阶段机 + 全部载荷构造函数；
- `server/src/index.ts:1980-2097`：10 个 handler + `broadcastMota(guildId, trigger)` 扇出（helper 在 `server/src/index.ts:365-402`）。

## 消息表（`proto/hot/msgmap.json` + `proto/hot/gamepb.proto`）

| msgId | 请求 → 响应 | 客户端调用点 | 服务端语义 |
|---|---|---|---|
| 1401 | `IdMsg{str:guildId}` → `GuildMoTaInfo` | `GuildMoTaItem.refresh`、`GuildMoTaManager.dealMsg_1401`、`GuildBossDlg` 魔塔 tab | `phase` 必须落在 `GuildMoTaStage` 枚举（0 sign/1 preMatch/2 mainMatch/3 rest/4 mainReady）；`closeTime` 是**剩余毫秒**（客户端 `+(30-closeTime/6e4).toFixed(2)` 做进度，必须 < 30 分钟）；`guildRank` 是 1..8 的字符串；`isGuildSignUp/isPlayerSignUp/signUpCount` 驱动报名按钮与红点 |
| 1402 | `IntMsg{it}` → `SignUpGuildMoTaInfo` | `GuildMoTaItem.button_guild_signup`(`it:0`) / `button_signup`(`it:1`) | `it:0` = 公会报名（会长/副会长，顺带把自己入列）；`it:1` = 玩家报名（需公会已报名）；非会长发 `it:0`、重复报名都回 `code=-1` |
| 1403 | `IntMsg{it}` → `GuildMoTaPlayerInfo` | `GuildMoTaApplyDlg.refresh`(`it:1`) / `preClose`(`it:0`) | `it:1` 才是申请列表（`infoType=1` 且 `players` 非空，客户端按 3 个一组切页）；`bonusBeilv` 三条（参数来自 `MoTaConstData.bonusAttribute/battlePowerBonus`）|
| 1418 | 无请求体 → `GuildMoTaBossInfo` | `GuildMoTaMainView` 进场自动发；`GuildMoTaManager.dealMsg_1418` 存 `resList` | 战场数据：`bossInfo`（当前层 `MoTaBossData`，坐标取该层 `*RandomBirth`）、`ResInfo`（同层 `MoTaCollectData` 且 `showType!=1`）、`playerInfo`（同会在线的 `x/y`）、`leftime` **剩余秒**、`moTaCeng` 1..3、`guildMoTaHarmList`（每 Boss 一条 `guildHarmInfo`）|
| 1420 | 无请求体 → `GuildMoTaBroadcastInfo` | `GuildMoTaMainView` 进场自动发；`showBroadcast` 直接读 `.length` | 广播数组：ready 期一条 `type=1`（准备倒计时）、match 期一条 `type=2`（战局开始）、每个在线同伴 `type=3`（玩家进场）。**永远返回数组字段**，否则客户端 `.length` 崩 |
| 1422 | `IdMsg{str:mapId}` → `TeamFuBenPlayer` | 魔塔队伍查看框 | 一车最多 5 人（`teamGroup` 11 字段），`leaderId` = 自己；`daoshi` 恒空数组 |
| 1424 | 无请求体 → `GuildMoTaSettleInfo` | `GuildMoTaDataDlg.refresh` | 公会内排名 `guildHramRank`（`id/name/serverId/score/rank/ceng`，分数降序、名次连续）+ `playerScoreFirst/Second/Third` + `curCeng` |
| 1426 | 无请求体 → `Str2Msg` | `GuildMoTaManager.updatePlayerPos` | 自己的坐标：`strValue=x` / `strValue2=y`（都是字符串）|
| 1427 | `IntStrMsg{intValue:1 开始/2 结束, strValue:playerId}` → `Int2StrMsg` | `GuildMoTaMainView.onUpdateTargetPos` | 目标追踪：`intValue/intValue2` 是**数字**坐标，`strValue` 回显目标 id；找不到目标时回自己的坐标 |
| 1164 | 无请求体 → `PVPKillRankList` | `GuildMoTaMainView` / `BattlefrontView` / `HJZCView` 的 `showKillPlayerInfo` | 同场击杀榜 `rankInfo[{playerId,name,killCount}]`，按 killCount 降序 |

## 必须守住的三条载荷不变量

1. **`closeTime` 是「剩余毫秒」，`leftime` 是「剩余秒」——两个号不一样**。1401 的 `closeTime` 进 `GuildMoTaItem.onShowDate` 的 `30-closeTime/6e4`，发秒数会让进度直接变负；1418 的 `leftime` 进 `startTimer(Number(leftime))`，发毫秒会显示成几十万小时。
2. **`phase` 必须是客户端枚举值**：0/1/2/3/4。这个枚举不是顺序的（`rest=3` 在 `mainMatch=2` 之后、`mainReady=4` 在最后），自造序号会让 `setData` 的 switch 走进 `default`，面板整块不刷新。
3. **1420 必须永远带 `guildMoTaBroadcast` 数组**。客户端 `showBroadcast` 没有任何判空，直接 `e.guildMoTaBroadcast.length`。

## 服务端实现要点

- **压缩周期而不是真实时间窗**：官方是周六 10:00–21:06 的四段式（`MoTaData.openTime/signTime/preliminaryTime/mainEventTime`），本地用阶段机压缩成 sign(10min) → preMatch(10min) → mainReady(3min) → mainMatch(20min) → rest(5min) → sign，长度由环境变量 `MOTA_SIGN_MS/MOTA_PRE_MS/MOTA_READY_MS/MOTA_MATCH_MS/MOTA_REST_MS` 覆盖。`motaTick(st)` 在 1401/1403/1418/1420/1424 读前推进，返回 true 时 `world.save()`。
- **层循环**：每离开一次 match 期 `matchCount+1`、`ceng` 1→2→3→1、`collected` 清空；回到 sign 期清空报名（`guildSign/signPlayers`），`guildRank` 用 `min(8, 1+matchCount)` 保证永远查得到行。
- **报名积分**：`motaSign()` 公会报名与玩家报名各 +100 `guildScore`（对应 `MoTaMainRankData` 的名次口径，本轮只做展示）。
- **跨连接扇出**：`broadcastMota(guildId, trigger)` 用 `guildPeers(liveCtxs, guildId)` 逐连接算 1401 载荷后 `uuid=0` 推送——报名会立刻让同会其他人的红点/按钮态变化。
- **无公会兜底**：1401/1418/1420/1422/1424/1426/1427/1164 在未登录/无公会时**也回结构合法载荷**（`motaEmptyState()` ；1422 例外：无登录回 `code=-1`），因为客户端这些界面都不判空。

## 诚实边界（本轮没做的）

- 魔塔状态是**进程内内存态**（`states: Map<guildId, MotaState>`），重启即回到 sign 期、积分归零。
- **没有真实跨服匹配**：`moTaCeng` 只是层号循环，`playerInfo` 只含同公会在线连接（单机通常 1–2 人），官方 5;25 人的预选赛/正赛分组未做。
- **Boss 伤害与资源点采集未结算**：1418 的 `guildMoTaHarmList/playerHarm` 是确定性占位值，`MoTaBuffData` 的 9 种 Buff 未生效，`deathInvincible/复活无敌` 未做。
- **1405–1410/1412/1413/1415/1416/1419/1421/1423/1425/1428 仍是空包**：伤害榜、战报、结算奖励、机器人玩家、掠夺/回放等都留给下一轮。
- 1424 的 `awards` 恒空数组（`MoTaMainRankData/MoTaPreRankData` 的奖励未发进背包）。
