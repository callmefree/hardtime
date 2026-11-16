# 烤肉（KaoRou）— 第 97 轮落地说明

烤肉是 `kr4001` 上的三块篝火（大肉 / 中肉 / 小肉），玩家带 2 名伙伴 + 自己出征占位，
占位后 30 分钟产出一次收益，队员收益按 `shouYiRate` 折算。本轮把 `1901–1924` 这一族
（除 1904：msgmap 有类型但 **client-hot 里零引用**）一次落地，共 20 个号。

## 消息表

| 号 | 请求 → 响应 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- |
| 1901 | IdMsg → GrillMeatInfo | KaoRouManager.initDatas / KaoRouMainDlg.refresh（`{str:myId}`）、点烤位 / 点邻居 | 目标玩家**所在烤位**的完整视图：`playerName` 必须形如 `kr.<名字>`（客户端 `split(".")[1]`）、`state` 三条对应三个烤位 |
| 1902 | GrillTeam → 无 resp | KaoRouFormationDlg.BianDui | 存队伍（intValue=技能方案序号，strValue=玩家/佣兵 id），去重 + `teamMemberLimit` 上限；只回空 ack |
| 1903 | 无 req → Partners | KaoRouFormationDlg 打开时 | 伙伴列表 = `rooms.partnerPlayers()`，`skillPrograms` 与 `players` 同长同序 |
| 1905 | Int3Str2Msg → LinJuList | KaoRouFriendDlg.refresh / 左右翻页 | 邻居列表：`lv >= grillMeatUnlockLv(25)`、战力降序、每页 `KR_PAGE=10`；页码越界夹紧到 [1,maxPage] |
| 1906 | IdMsg → CrossFightResult | KaoRouBattleView.onFinish（`{str:logId}`） | 战报回放；未知 logId 回 `code=-1` + 空壳（客户端 0 才关战场开结算） |
| 1907 | GrillTiaoZhanTeam → CrossArenaRankInfo | 布阵页「占领」（跨服） | 出征：扣 1 体力、按双方阵容战力判胜负、赢了占位并写战报，成功后**追加推送 S2C_1906** |
| 1909 | GrillTiaoZhanTeam → 无 resp | 布阵页「占领」（本服 / 自己的烤位） | 同 1907 但 `local=true`（不回排名，只 ack + 推 1906） |
| 1910 | 无 req → CrossChallengeLog | KaoRouRiZhiDlg.initView | 最近 40 条战报（`timestamp` 是**秒**字符串） |
| 1911 | 无 req → GrillSuiCongTeam | KaoRouHarvestDlg.refresh | 随从队伍：**恒空**，见「诚实边界」 |
| 1912 | 无 req → GrillMeatItemInfo | KaoRouManager.initDatas / KaoRouBagDlg | 烤肉背包（待入包的 `ItemInfo`） |
| 1913 | （msgmap 无类型） | KaoRouBagDlg.getReward | 背包一键入包：全部写进玩家背包后只回空 ack |
| 1914 | IdMsg → 无 | KaoRouHarvestDlg.tiRen | 团长踢队员（非团长 `code=-1`） |
| 1915 | GrillTiaoZhanTeam → 无 | 布阵页「驻战」 | 存防守阵容；只回空 ack |
| 1916 | IdMsg → 无 | KaoRouHarvestDlg.kaorou_btn_06 | 领某队员的收益进背包（采集未结束 `code=-1`），成功后推 1912 + 1920 |
| 1917 | IdMsg → GrillMeatItemInfo | KaoRouHarvestDlg 行内奖励图标 | 预览该队员在我烤位上的收益 |
| 1918 | IdMsg → IdMsg | KaoRouRiZhiDlg 回放 | 战报回放开关：`{str:logId}`，未知 logId 回 `str=''` + `code=-1` |
| 1920 | 无 req → IdsMsg | KaoRouManager.initDatas / 领取后 | 我队伍里还有收益可领的 playerId 列表（客户端 filter 非空才亮红点） |
| 1921 | IdMsg → GrillMeatInfo | KaoRouDlg（点占位者） | 带 `zhuZhanPlayer`（驻战阵容）的视图 |
| 1922 | 无 req → IntMsg | KaoRouBuyTLDlg.refresh | 今日已买体力次数（`{it}`） |
| 1923 | IdMsg → 无 | KaoRouBuyTLDlg.okBtn | 买体力：按 `tiLiBuy`「第 N 次:单价」收费、`tiLiBuyhuifu` 恢复，成功后推 1922 |
| 1924 | Int2StrMsg → GrillMeatInfo | KaoRouMainDlg 邻居左右翻页 | 取该页第一个邻居的视图（缺参数 `code=-1`） |

## 三条载荷不变量

1. `playerName` 必须含点：客户端 `KaoRouMainDlg` 与 `KaoRouHarvestDlg` 都直接
   `playerName.split(".")[1]`，裸名字会显示 `undefined`。服务端统一 `'kr.' + name`。
2. 时间字段是**秒字符串**：`collectEndTime` / `refMeatTime` 都由 `Date.now()/1000` 取整后 `String()`；
   `refMeatTime === '-1'` 表示不显示刷新倒计时（客户端 `Number(x) == -1` 才隐藏）。
3. `state` 必须恰好三条：客户端按 `state[i]` 逐烤位画按钮，`intValue2` 取 1/2/3（空闲/采集/可领），
   `strValue` 是点击后要发给 1901 的目标 playerId（空闲时为空串）。

## 配置表

| 表 | 用到的列 | 备注 |
| --- | --- | --- |
| `KaoRouConstData` | `grillMeatUnlockLv`=25、`teamMemberLimit`=4、`staminaLimit`=100、`autoRestoreStamina`=`1,30`、`battleDrop`=10、`shouYiRate`=0.2、`tiLiBuy`/`tiLiBuywupin`/`tiLiBuycishu`/`tiLiBuyhuifu` | 键值表（key/value） |
| `KaoRouRewardData` | `kid / type / drops` | type 1 大肉 / 2 中肉 / 3 小肉；drops 形如 `10004,1;I0020005,1` |

烤位奖励行按 `hash32(spotId + ':' + meatType)` 取，同一烤位永远同一行，方便断言幂等。

## 阶段与状态

`KrSpot.state`：0 空闲 / 1 布阵中 / 2 采集中（`collectEnd = now + 30min`）/ 3 采集结束待领取。
state 2 → 3 是**懒计算**：每次读烤位（`krTouch`）时若 `now >= collectEnd` 就推进，不依赖定时器。

## 诚实边界

- **@ viewPlayer / leaderPlayer / guishuPlayer 恒不下发**：客户端 `KaoRouMainDlg.setPlayerNode` 与
  `KaoRouHarvestDlg.renderItem` 都会 `getWaiGuanInfoByType(Skin).find(...).lv`（对 `find` 结果不判空），
  而登录包 `S2C_4` 的 `waiGuans` 三个桶目前都是空数组 → Skin 桶恒空 → 任何 `viewPlayer` 行都会
  `TypeError`。因此 `GrillMeatInfo.viewPlayer`、`leaderPlayer`、`guishuPlayer` 与
  `GrillSuiCongTeam.SuiCongTeamInfo` 本轮一律为空；`occupyPlayer` / `zhuZhanPlayer` 可以下发
  （`KaoRouDlg` 只读 `touxiangId / vocation / zhanli / name`）。要恢复这三块展示，需先给登录包补一条 Skin 外观行。
- 烤位状态、战报日志都在**进程内**（重启即清空）；队伍 / 驻战 / 体力 / 背包 / 已领记录走玩家存档（`PlayerRecord.kaorou`）。
- 1904 不实现：msgmap 有 `IntStrMsg` 请求类型，但 client-hot 里没有任何 `C2S_1904` 引用。
- 1908 / 1919 是纯推送号（`CombatLogList` / 无类型），服务端本轮没有生产者。
- 体力购买只按背包材料（`tiLiBuywupin`）结算，不掺 `p.gold`；真实运营的「钻石购买」通道未接。
- 采集时长固定 30 分钟（`KR_COLLECT_MS`），不消费 `grillMeatRefreshHours` 的时间窗配置。

## 复现

regress: 40 passed, 0 failed（默认表 9100 + 默认 world，`TALENT_STRICT=1 bash tools/regress.sh`）

acceptance: pass=61 fail=0 / ACCEPTANCE_ALL_GREEN（9100 HOT + 19100 OLD）

探针：`node tools/check-kaorou.mjs --unit`（84 断言，纯逻辑）；`PORT=9106 WORLD_FILE=<world> node tools/check-kaorou.mjs`（64 断言，三连接 A=test1 / B=test2 / C 未登录）。
测试数据：`node /workspace/.tmp/r29/seed.mjs` 给 test1 种 `10201` 200 个（1923 成功分支）。
