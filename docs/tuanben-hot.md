# 团本活动 TuanBen（TB）——HOT 表 1201–1216

> 第 88 轮（goal_round 15）交付。服务端实现 `server/src/tuanben.ts`（550 行）+ `server/src/index.ts` 14 个 handler；
> 探针 `tools/check-tuanben.mjs`（unit 97 断言 + e2e 70 断言）。客户端消费者全部来自 client-hot bundle 实测。

## 一、消息表

| C2S | 请求体 | S2C | 响应体 | 服务端语义 |
| --- | --- | --- | --- | --- |
| 1201 | 无 | 1201 | `QDInfo` | 签到面板：`awards[].qdIndex = TbSignData.day`、`leiJiAwards[].id = TbSignRewardData.id` |
| 1202 | `IntStrMsg{strValue:TbSignData.id, intValue:1 普通 / 2 补签}` | 1202 | `IdsMsg{strs}` | 领每日签到；`strs` 必须回签到表 id（客户端拿它查 `item` 拼奖励面板） |
| 1203 | `IdMsg{str:TbSignRewardData.id}` | 1203 | `IdsMsg{strs}` | 领累计签到；`strs` 必须回累计表 id |
| 1205 | `IntStrMsg{strValue:道具 id, intValue:持有总数}` | 1205 | `Int2Msg{it1:新等级, it2:捐献值}` | 捐献；成功后**补推 1206** 刷新面板 |
| 1206 | `IntMsg{it:1 嘉奖 / 2 劫境}` | 1206 | `JuanXianPanel` | 战令 + 任务面板 |
| 1207 | `Int2Msg{it1:面板 type, it2:TbTaskData.ID}` | 1207 | `JuanXianPanel` | 领任务奖励（回刷新后的面板） |
| 1208 | `IntMsg{it:面板 type}` | — | 无响应类型 | 领战令等级奖励；`ack` + 推 1206 |
| 1209 | 无 | 1209 | `TuanBenRankResp` | 排行榜 |
| 1210 | 无 | 1210 | `IntMsg{it:领取后状态, 3=已领}` | 领排行奖励 |
| 1211 | `IntMsg{it:1 充值档 / 2 货币档}` | 1211 | `TuanBenGiftResp` | 礼包列表 |
| 1212 | `IdMsg{str:礼包 id}` | 1212 | `TuanBenGiftResp` | 领货币免费礼包 |
| 1213 | `IdMsg{str:礼包 id}` | 1213 | `TuanBenGiftResp` | 领充值免费礼包（付费档走客户端 `sendRechargeById`，服务端不碰） |
| 1215 | 无 | 1215 | `TuanBenRankResp` | 排行榜刷新（与 1209 完全同参） |
| 1216 | 无 | 1216 | `TbCopyMapStatus` | 团本开放状态（**客户端靠它决定是否自动拉全部数据**） |

## 二、载荷不变量（破坏了客户端直接崩或面板空白）

1. **`QDInfo.awards[].qdIndex` 是 `TbSignData.day`，不是 `TbSignData.id`**——`TBSignItem` 按 day 渲染，
   `TBActivityManager.dealMsg_1201` 用 `qdIndex` 反查 `_signInfoMap`。state 用 `TBSignState`：
   0 NoSign / 1 UnClaimable / 2 Claimable / 3 Claimed / 4 ClaimableAgain / 5 ClaimedAgain / 6 MakeupSign。
2. **`JuanXianPanel.infos[].status` 用 `RewardState`（0 未完成 / 1 可领 / 2 已领），不是 `TBSignState`**。
   战令那三档状态是客户端自己按 `level / jinduValue / conditionPara` 算的，服务端只发这三个数。
3. **`endTime` 是绝对秒**：`JuanXianPanel` / `TuanBenRankResp` / `TuanBenGiftResp` 都是 int64 绝对秒，
   客户端做 `startTimer(endTime - svrCurTime)`；而 `TbCopyMapStatus` 的
   `huodongTime / leftTime / tbcLeftTime / zhanqianTime` 是**字符串秒**（客户端 `1e3*Number(x)`）。
4. **`TbCopyMapStatus.status[].strValue` 必须是 `FubenConfig.mapId`**（客户端 `getData(FubenConfig, strValue)`
   取 `mainType / isTuanBenSy`）；`huodongTime` 必须晚于服务器当前时间，否则客户端`不会`自动 `initActivityMsg()`，
   整个活动面板看起来就是空的。
5. **`TuanBenRankResp.rankPlayer[0].playerInfo` 必须是完整 `ViewPlayer`**——活动结束后客户端直接拿它画冠军立绘。
6. **`TuanBenGiftResp.gift[].it1/it2/it3` = 礼包 id / 状态 / 已购次数**；`isMaxCount` 由客户端用
   `buyNum` 与 `buyCount` 自己算，`it2` 只用来置灰。

## 三、与客户端一致的规则

- 捐献单价取 `TbConstData.juanXianCost`（`11006,1;11007,5`）；一次捐献把**持有全部**换成分（客户端把背包全部数量发上来）。
- 等级 = 满足 `conditionPara <= 捐献值` 的最大 `level`；**顶级档也满足后**，每 `juanXianValue`（200）点再加一级
  （与客户端 `getNewProgressValue` 的越界分支同式）。
- 战令领取：`level <= 当前等级 && conditionPara <= 捐献值 && level > receivedLevel` 的全部档一次领完。
- 排行奖励门槛 `TbConstData.lankNeedCoin`（1000）= 两档捐献值之和；奖励档按 `TbRankData.rank` 区间匹配。
- 礼包只结算 `currPrice == 0` 的免费档；`buyNum < 0` 表示不限次。
- 活动周期 = `TbConstData.activeCloseTime`（7 天）**固定锚点滚动窗口**（`TB_ANCHOR_MS = Date.UTC(2025,0,1)`），
  周期变了整份存档重置（`TbState.anchor`）。

## 四、客户端调用点

| 客户端 | 行为 |
| --- | --- |
| `TBActivityManager` | `initActivityMsg()` 连发 1201 / 1211{it:1} / 1206{it:1} / 1206{it:2} / 1209；`getMsgInfo()` 发 1216 |
| `TBSignView` | 面板 1201；每日签 1202{strValue:id,intValue:1}；累计签 1203{str:id}；两者回包后自己重发 1201 |
| `TBJiaKeView / TBJieJingView` | 面板 1206{it}；捐献 1205{strValue:道具,intValue:持有数}，回调只读 `it1` 播动画 |
| `TBTaskItem` | 可领时 1207{it1:type,it2:任务 id}，`0==code` 才弹奖励 |
| `TBZhanlingItem` | 可领时 1208{it:type}（不等回包，靠 1206 推送刷新） |
| `TBLiBaoView / TBGiftItem` | 列表 1211{it:giftType}；免费档 1212（货币）/ 1213（充值） |
| `TBMingLuoView / TBMainDlg` | 排行 1209；刷新 1215；领奖 1210（随后自己发 1215） |

## 五、诚实边界

- 活动周期是固定锚点滚动的 7 天窗口，**没有真实开服日历**（`activityOpenTimeData` 里没有 tuanben 键）。
- 任务进度只实现 `F_TbSign`（签到次数）与 `F_CostItem`（捐献过的道具数）；消灭 / 通关 / 活跃度这些条件恒 0，
  等战斗与任务系统回填。
- 排行榜是**确定性合成榜**：自己固定第 7 名，另外 9 行是假玩家（`rankPlayer` 的 `playerInfo` 复用自己）。
- 1216 的 `severPhase / otherSeverIndex` 是常量，没有真实跨服阶段机。
- 捐献只认 `juanXianCost` 里的两种道具；其他道具服务端直接拒绝（`code=-1`）。
- 团本图只做「开放状态」（18 张 `T_syf*`），副本内的波次 / 掉落仍归 `docs/copy-scene-hot.md` 那条线。

## 六、复现

`~
node tools/check-tuanben.mjs --unit                    # 97/97
PORT=9109 PROTO_DIR=hot WORLD_FILE=/tmp/world.json node tools/check-tuanben.mjs   # 70/70（连跑两遍幂等）
`~