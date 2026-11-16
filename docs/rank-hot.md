# 排行榜（PeakRank / HuoDongRank）HOT 表实现 — 第 98 轮

两族共用同一套 `DianFeng*` 载荷，代码全部在 `server/src/rank.ts`（456 行），
`server/src/index.ts` 只做请求分发（16 个 handler，段注释「排行榜（PeakRank / HuoDongRank…）第 98 轮」）。

## 一、消息表（HOT 表 1.0.482）

| 号 | 请求类型 | 响应类型 | 客户端调用点 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1866 | 无 | IntStr2Msg | `PeakRankManager.initData` | 巅峰活动状态：`intValue:1=开启`、`strValue`=当前榜、`strValue2`=本期结束毫秒 |
| 1867 | 无 | DianFengRankList | `PeakRankDlg.refresh` | 页签列表，`intValue:1` = 该榜有可领任务（页签红点） |
| 1868 | IdMsg{str=榜单 id} | DianFengRankInfo | `PeakRankDlg -> rankingListReq` | 榜单详情（rankList/topData/myRank/taskStatus/closeTime） |
| 1869 | IdMsg{str} | 无 | `PeakRankSubView` 刷新按钮 | 空 ack，客户端 `code=0` 弹「已刷新」提示 |
| 1870 | IdMsg{str=任务 id} | 无 | `PeakRankSubView` 领任务 | 领任务奖（`newServerHuodongTaskData.awards`），空 ack |
| 1871 | 无 | DianFengRankNoticeInfo | 服务端推送（客户端只监听） | 上榜公告：每期前三名 |
| 1872 | 无 | IntStrList | `PeakRankManager.initData` | 礼包状态：`intValue:0`=可领、`1`=已领 |
| 1873 | IdMsg{str=榜单 id} | 无 | `PeakRankSubView` 领礼包 | 发 `newServerHuodongData.dailyGift`，空 ack |
| 2121 | 无 | IntStrMsg | `HuoDongRankManager.initData` | 活动排行状态：`intValue:0`=开启（**与 1866 相反**） |
| 2122 | 无 | DianFengRankList | `HuoDongRankManager.dealMsg_2121` | 期次：`list[0].strValue2` = **剩余秒数** |
| 2123 | IdMsg{str} | DianFengRankInfo | `HuoDongRankSubView.refresh` | 榜单详情（同 1868 结构） |
| 2124 | IdMsg{str} | 无 | `HuoDongRankSubView` 刷新按钮 | 空 ack，客户端 `code=0` 重发 2121 |
| 2125 | IdMsg{str=任务 id} | 无 | `HuoDongRankSubView` 领任务 | 领任务奖，空 ack，客户端 `code=0` 重发 2121 |
| 2126 | 无 | DianFengRankNoticeInfo | 服务端推送（客户端只监听） | 上榜公告 |
| 2127 | 无 | IntStrList | `HuoDongRankManager` / `HuoDongRankDlg.refresh` | 礼包状态 |
| 2128 | IdMsg{str=榜单 id} | 无 | `HuoDongRankSubView` 领礼包 | 发礼包，空 ack，客户端 `code=0` 重发 2127 |

> 1871 / 2126 在 client-hot 里**没有任何 `C2S_1871` / `C2S_2126` 引用**（客户端只收推送），所以它们不计入 C2S 覆盖率，
> 覆盖率棘轮因此只 +14。handler 仍然保留：真机若显式请求也能拿到同一份载荷。

## 二、三条载荷不变量

1. **`closeTime` 是毫秒时间戳字符串，`2122.strValue2` 是剩余秒数**。
   两种口径在同一天里被两族客户端分别消费（`PeakRankSubView` 用 `Number(closeTime) - 1000*svrSec`；
   `HuoDongRankSubView` 用 `startTimer(1000*Number(strValue2))`），混用会让倒计时要么归零要么显示十几万天。
2. **榜行数据（rankList）的名次来自客户端配置，服务端只补单名次行**。
   `newServerHuodongRankData` 的 `rank` 列是区间（`a,b`），只有 `a==b` 的行客户端才会画玩家名/头像；
   服务端对每个名次段都发一行 `{rank}`，仅当该名次段是单名次且名次在榜内时补 `name/score/id`。
3. **`serverId` 一律裸字符串 `'1'`、名字一律裸名字（不带 `.` 与服务器后缀）**。
   `HuoDongRankSubView` 会对 `myUpRankName` 做 `split('.')` 取第二段再 `getRealName`；
   `PeakRankSubView` 里 `getRealName` 遇到不带点的名字原样返回，两边都不会崩。

## 三、配置表与周期模型

- `newServerHuodongData`（8 行）：`id/type/openSerDay/day/name/nextId/ruletxt/display/describe/dailyGift`。
  `type` 1=充值（积分按绑金）、2=消费（按金币）、3=玩法（按等级+背包件数）。
  窗口是「开服第 `openSerDay` 天起持续 `day` 天」：nshd_01 `1,6` / nshd_02 `7,6` / nshd_03 `1,6` / nshd_04 `7,6` /
  nshd_05 `1,3` / nshd_06 `4,3` / nshd_07 `7,3` / nshd_08 `10,3`。
- `newServerHuodongConstData`：`duration=12`（天，周期长度）、`openTime=1769788800000`（周期起点，毫秒）。
  周期天 `rkCycleDay(now) = (floor((now-openTime)/86400000) % 12) + 1`；`rkOpenIds(now)` 取所有满足
  `openSerDay <= day < openSerDay+day` 的榜（按 id 升序）；本期结束 `rkEndMs` = `openTime + (整周期数*12 + openSerDay+day-1) 天`。
- `newServerHuodongRankData`（105 行）：`hdId/rank(a,b)/num/rewards`，`num` 是该名次段的积分阈值。
- `newServerHuodongTaskData`（81 行）：`id/hdId/finishCondition/finishConditionPars/awards/describe/cmd`。

## 四、积分与名次（确定性合成）

`rkScoreOf(p, rankId)` = 基数 + `hash32(p.id + ':' + rankId) % 37`（保底抖动，保证同一玩家同一榜稳定、不同玩家能拉开）：

- type 1：`floor(p.gold / 10)`；type 2：`floor(p.money / 10)`；type 3：`p.lv*20 + items.length*3`。

名次池 = 5 个合成对手（`烽火·甲..戊`，分数按首段阈值 `num` 的 92%/81%/70%/59%/48% 递减）
+ 世界里全部真实玩家（含自己），按分数降序；名次越界（超过最后名次段）时 `myRank = -1`。

## 五、诚实边界

- 榜是**每进程内存态 + 存档只记已领**：`p.rank = { claimed: string[], gifts: string[] }`，重启后名次仍按同一公式算，但对手池会随在线玩家变化。
- 没有真实充值/消费流水，type 1/2 用现有钱包字段近似；没有跨服，`serverId` 恒 `'1'`。
- 客户端 `HuoDongPaiHangData` / `HuoDongPaiHangRewardData` 在服务端配置里**不存在**（客户端自带），所以 2123 的 rankList 行数由客户端配置决定，服务端只保证不崩、可点。
- 未做：榜单结算发奖（按名次段 rewards 发放）、`myUpRankName` 的真实「上一名」玩家名（当前是名次池里的真实上一名，非延迟快照）。

## 六、复现

    node tools/check-rank.mjs --unit                       # 76/76
    PORT=9108 WORLD_FILE=/workspace/.tmp/r30/world.json node tools/check-rank.mjs   # e2e 48/48
    node tools/check-coverage-hot.mjs                      # COVERAGE_GATE_GREEN
