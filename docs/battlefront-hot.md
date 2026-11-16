# 前线战场（魔墟战场 Battlefront）协议语义 — 第 102 轮

服务端实现：`server/src/battlefront.ts`（配置解析 + 存档 + 载荷 + 匹配/结算）与 `server/src/index.ts` 的 14 个 handler（注释段「前线战场（魔墟战场 Battlefront 1141–1193）第 102 轮」）。
探针：`tools/check-battlefront.mjs`（`--unit` 114 断言 + 端到端 69 断言）。

## 一号一表（21 个号）

| id | 请求类型 | 响应类型 | 服务端语义 | 客户端调用点 |
| --- | --- | --- | --- | --- |
| 1141 | - | RobotAccepttask | 3 条战场任务：参战 3 场 / 击杀 1 人 / 胜利 1 场；`status` 1 进行中 2 可领 3 已领 | BattlefrontTaskDlg.refresh / BattlefrontManager.initData（点亮 moxi_task_red） |
| 1142 | - | Accepttask | 领奖后推送单条任务 `{id,status:3}` | BattlefrontManager / BattlefrontTaskDlg.onUpdateTask |
| 1143 | IdMsg | IdMsg | 领任务奖励：`status!=2` 回 -1；成功发奖并补推 1142 | BattlefrontTaskDlg.button_lingqu |
| 1144 | - | BattlefrontNotice | 战场公告推送（`{type,tempId,team}`） | BattlefrontView.onLoad |
| 1145 | - | BattlefrontStateInfo | 阶段推送：`phase` 1 报名期 / 2 战斗期，`leftTime` 是**剩余秒数** | BattlefrontManager（phase==1 广播 mxzc_hint1、2 广播 mxzc_hint2） |
| 1146 | - | BattlefrontInfo | 大厅信息：军衔 id / 荣誉 / 是否已报名 / 周荣誉 / 积分 | BattlefrontMainView.refresh（进界面就发） |
| 1147 | BattlefrontTeam | - | 设置出战伙伴：先回空 ack，再推 1147 让报名弹窗关窗并发 SIGN_UP | BattlefrontSignDlg.btn3 |
| 1148 | - | BattlefrontPartners | 出战伙伴候选：players[0] 是自己 + 3 个佣兵，skillPrograms 与 players **同长同序** | BattlefrontSignDlg.refresh |
| 1149 | - | BattlefrontTeam | 我的出战伙伴（我的队伍面板） | BattlefrontSignDlg 重进时复用 |
| 1150 | - | BattlefrontMatch | 匹配成功推送：roomId / closeTime（毫秒时间戳）/ 红蓝各 3 人 / readyPlayers | BattlefrontManager -> BattlefrontMatchDlg |
| 1151 | JoinRoom | IdsMsg | 准备：strs 回已准备 id；全员准备当帧结算并推 1152/1162/1160/1145 | BattlefrontMatchDlg.btnReady |
| 1152 | - | BattlefrontLog | 战报：logInfoList **至少 1 条**（未参战也给占位记录） | BattlefrontMainView.logBtn -> BattlefrontRiZhiDlg |
| 1153 | - | BattlefrontRankInfo | 战场榜：rankPlayerInfo >= 3 条、plane 是可 replace 的字符串 | BattlefrontMainView.tankListBtn -> BattlefrontRankDlg |
| 1154 | - | - | 取消报名：只回 code 帧（空 ack code=0）+ 推 1146 刷新 match 标记 | BattlefrontMainView.cancelSignUpBtn |
| 1158 | - | IntMsg | 开战提示：`it` 1/2 弹文案、3 让客户端重发 1146 | BattlefrontManager |
| 1160 | - | IntStrMsg | 击杀最多旗标：strValue=playerId、intValue=是否开启 | BattlefrontManager -> BATTLEFRONT_OPENFLAG |
| 1161 | - | - | 报名：只回 code 帧；两人以上报名即开房并推 1150 | BattlefrontMainView.signUpBtn |
| 1162 | - | IntStrMsg | 荣誉值提示：正文落 **intValue**（客户端读 e.intValue） | BattlefrontManager -> SCRIPTFANYI000937 |
| 1191 | - | JunXianReq | 军衔详情：currJunXian/maxJunXian 是 junXianCfgData 行 id、endTime 毫秒时间戳 | BattlefrontMilitaryRankDlg |
| 1192 | - | Int2StrMsg | 军衔升变：strValue=军衔行 id、intValue=0 升/1 平/2 降、intValue2=阵营 | BattlefrontMilitaryRankDlg.initView -> BattlefrontDlg |
| 1193 | IdMsg | AccPlayerInfo | 查看玩家（军衔面板点自己头像 -> GuildRoleDlgUI） | BattlefrontMilitaryRankDlg |

## 三条载荷不变量（都是踩出来的）

1. **`BattlefrontInfo.currJunXian` 必须是 junXianCfgData 的行 id**（`junxian_lb` … `junxian_ts`）。客户端 `showViewInfo` 拿它 `getData(junXianCfgData, id)` 后直接读 `lianmengName/buluoName` 与 `junXianOrder`（拼图集名 `(1==zhenYing?'blue_':'red_')+junXianOrder`）；给空串只会退化成默认文案。
2. **`BattlefrontRankInfo.rankPlayerInfo` 不能少于 3 条**：`BattlefrontRankDlg.initializePage` 会取 `t[2]/t[0]/t[1]` 做翻页数据，少于 3 条直接 TypeError；`plane` 也必须能过 `replace(/[^0-9]/g)`（单服给 `'1'`）。
3. **`BattlefrontLog.logInfoList` 不能为空**：`BattlefrontRiZhiDlg.refresh` 直接读 `t.logInfoList.length`，而 proto3 + protobufjs `{defaults:false}` 下空 repeated 根本不落键 → 未参战也要下发一条数值全 0 的占位记录。

另外两个字段类型坑（会让整帧编码失败、客户端一个包都收不到）：

- `BattlefieldSA.pvpStartTime` 与 `BattlefieldRoleData.deathCount/cureCount/hurtCount` 都是 **int64**，发字符串会 `verify ...: integer|Long expected`；
- `JunXianReq.endTime` 是 int64 毫秒**数字**（客户端拿去 `startTimer`），不要发 `String(Date.now())`。

## 阶段机与开放窗

配置 `moxiZhanChangInfoData`：`openWeek=3,5`（周三/周五）、`openTime=20:00~22:00`、`duration=600`。`bfPhase()` 返回 `{phase,left}`：

- 窗内 → `phase=1`（报名与匹配），`left` = 距离关窗秒数；
- 有匹配房间 → 仍报 `phase=1`（否则报名的人会看到面板关闭）；
- 窗外 → `phase=0`，`left` = 距离下次开窗秒数。
- `BF_FORCE_OPEN=1` 恒报名期（验收环境用），`bfSetPhaseOverride(n)` 给单测强制阶段。

## 军衔模型（junXianCfgData.range 是「从高到低的百分位」）

`honorLimit=2500`。`bfJunXianOf(honor)`：`honor>=2500` 直接给顶端 `junxian_ts`；否则 `p=(2500-honor)/2500*100`，落在哪一行的 `[lo,hi)` 就是哪一级（`honor=0` → `p=100` → 最底 `junxian_lb`）。

## 匹配 / 准备 / 结算（本地的确定性简化）

- **两人报名即开房**：官方 `peopleNumber=20` 需要 20 人，本地双开永远凑不齐，故 `signedIds.size>=2` 就建房；红蓝按报名先后切分（先报名在红队），两队各补机器人到 3 人。
- **准备**：`bfReady` 记录；`ready.length >= signed.length` 视为全员准备 -> 立即结算（`bfSettleOne`：胜方 `basicHonors[1]`/`basicPoints[1]`、负方 `basicHonors[2]`/`basicPoints[2]`，先报名者判胜，保证任务链（参战/击杀/胜利）能推进），随后推 1152 战报、1162 荣誉、1160 旗标、1145 阶段，并清空匹配态。
- 结算不写背包（`victoryReward` 只用于战场内掉落，未接）；`lastWeekHonor` 恒 0（跨周结转未做）。

## 未覆盖（下一轮起点）

`1155 BattlefieldData` / `1156 BattlefieldStrongholdInfo` / `1157 BattlefieldSA（结算明细）` / `1159 BattlefieldPosInfo` / `1163 MoveReq` / `1164 击杀播报` —— 都是 `fmxzc10001` 场景内的实时战斗数据（出生点 `blueBirth=230;50` / `redBirth=23;51`、据点 `strongholdsNum=1,2;2,4`、旗帜/矿点/铁匠铺坐标），需要场景实例 + AOI 视野广播配合，不能只靠大厅内存态。

## 配置表依赖（server/data/config/，本地仓库被 .gitignore 忽略）

`moxiZhanChangConstData.txt`（honorLimit / basicHonors / basicPoints / logNumber / zhanchangReadyTime / openTimeDes 等 52 个 key）、`moxiZhanChangInfoData.txt`（单行 mxzc）、`moxiZhanChangTaskData.txt`（3 条任务）、`junXianCfgData.txt`（14 段军衔）、`moxiZhanChangRankData.txt` / `moxiZhanChangRank1Data.txt`（榜单奖励，本轮未下发）。

## 复现

```
node tools/check-battlefront.mjs --unit                                  # 114/114
PORT=9106 PROTO_DIR=hot BF_FORCE_OPEN=1 WORLD_FILE=/workspace/.tmp/r34/world.json \
  node tools/check-battlefront.mjs                                      # e2e 69/69（连跑三遍）
```
